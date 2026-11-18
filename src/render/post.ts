import {
  BlendFunction, BloomEffect, Effect, BrightnessContrastEffect, DepthOfFieldEffect, EffectComposer, EffectPass, GodRaysEffect,
  HueSaturationEffect, KernelSize, NoiseEffect, RenderPass, ToneMappingEffect, ToneMappingMode, VignetteEffect,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import {
  Color, HalfFloatType, Uniform, Mesh, MeshBasicMaterial, SphereGeometry, Vector2, type Camera, type Scene, type Vector3,
  type WebGLRenderer,
} from 'three';
import type { Quality } from './quality';

export interface Post {
  composer: EffectComposer;
  bloom: BloomEffect;
  setSize(w: number, h: number): void;
  /** Place the god-ray source at the sun; strength 0 hides the rays. */
  setSun(cameraPos: Vector3, sunDir: Vector3, color: Color, strength: number): void;
  setFocus(distance: number): void;
}

/**
 * Split-tone grade after tone mapping: the darks lean toward a dusky violet and the highlights
 * stay warm, luminance-preserving, so the practicals carry the warmth against cool shadows.
 */
class SplitToneEffect extends Effect {
  constructor(shadow: string, highlight: string, shadowAmount: number, highlightAmount: number) {
    const norm = (hex: string) => {
      const c = new Color(hex);
      const l = c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
      return c.multiplyScalar(1 / Math.max(l, 1e-4));
    };
    super('SplitToneEffect', /* glsl */ `
      uniform vec3 shadowTint;
      uniform vec3 highlightTint;
      uniform float shadowAmount;
      uniform float highlightAmount;
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        vec3 c = inputColor.rgb;
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        // Linear luminance: 0.06 is about 27% in sRGB, so only the true darks lean violet.
        float sw = (1.0 - smoothstep(0.0, 0.06, l)) * shadowAmount;
        float hw = smoothstep(0.3, 1.0, l) * highlightAmount;
        c = mix(c, l * shadowTint, sw);
        c = mix(c, l * highlightTint, hw);
        outputColor = vec4(c, inputColor.a);
      }`, {
      uniforms: new Map<string, Uniform>([
        ['shadowTint', new Uniform(norm(shadow))],
        ['highlightTint', new Uniform(norm(highlight))],
        ['shadowAmount', new Uniform(shadowAmount)],
        ['highlightAmount', new Uniform(highlightAmount)],
      ]),
    });
  }
}

/** AO → DOF → god rays + bloom → ACES → grade → vignette + grain. */
export function createPost(renderer: WebGLRenderer, scene: Scene, camera: Camera, q: Quality): Post {
  const composer = new EffectComposer(renderer, { frameBufferType: HalfFloatType, multisampling: q.msaa });
  composer.addPass(new RenderPass(scene, camera));

  let ao: N8AOPostPass | undefined;
  if (q.ao) {
    const size = renderer.getDrawingBufferSize(new Vector2());
    ao = new N8AOPostPass(scene, camera, size.x, size.y);
    ao.configuration.aoRadius = 0.12;
    ao.configuration.distanceFalloff = 1.0;
    ao.configuration.intensity = 3.1;
    ao.configuration.color = new Color('#0c0612');
    ao.configuration.halfRes = true;
    ao.configuration.gammaCorrection = false;
    ao.setQualityMode('Medium');
    composer.addPass(ao);
  }

  const bloom = new BloomEffect({
    mipmapBlur: true,
    // Soft, wide halo instead of tight stars: a gentler knee, less gain, a bigger radius.
    luminanceThreshold: 0.8,
    luminanceSmoothing: 0.45,
    intensity: q.tier === 'high' ? 1.3 : 0.9,
    radius: q.tier === 'high' ? 0.88 : 0.75,
    levels: q.tier === 'high' ? 8 : 5,
    kernelSize: KernelSize.MEDIUM,
  });
  if (q.tier !== 'high') bloom.resolution.scale = 0.5;

  // Sun stand-in for god rays: a bright disc far along the sun direction.
  const sunMat = new MeshBasicMaterial({ color: '#ffb070', transparent: true, depthWrite: false, toneMapped: false });
  const sun = new Mesh(new SphereGeometry(28, 24, 12), sunMat);
  sun.frustumCulled = false;
  sun.name = 'godray_sun';
  scene.add(sun);
  const godRays = new GodRaysEffect(camera, sun, {
    resolutionScale: q.tier === 'high' ? 0.5 : 0.35,
    samples: q.tier === 'high' ? 60 : 32,
    density: 0.94,
    decay: 0.93,
    weight: 0.55,
    exposure: 0.55,
    clampMax: 1,
    blur: true,
    kernelSize: KernelSize.SMALL,
  });

  const dof = q.tier === 'high'
    ? new DepthOfFieldEffect(camera, { focusDistance: 2.4, focusRange: 2.2, bokehScale: 1.15, resolutionScale: 0.5 })
    : undefined;

  // Violet darks (#3a1f5a), warm highs.
  const splitTone = new SplitToneEffect('#3a1f5a', '#ffc890', 0.4, 0.1);
  const grade = new HueSaturationEffect({ saturation: 0.08, hue: 0.0 });
  const contrast = new BrightnessContrastEffect({ brightness: -0.01, contrast: 0.12 });
  const toneMapping = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
  const vignette = new VignetteEffect({ offset: 0.3, darkness: 0.55 });
  const grain = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: false });
  grain.blendMode.opacity.value = 0.06;

  if (dof) composer.addPass(new EffectPass(camera, dof));
  composer.addPass(new EffectPass(camera, godRays, bloom, toneMapping, splitTone, grade, contrast, vignette, grain));

  return {
    composer,
    bloom,
    setSize(w, h) {
      composer.setSize(w, h);
      ao?.setSize(w * renderer.getPixelRatio(), h * renderer.getPixelRatio());
    },
    setSun(cameraPos, sunDir, color, strength) {
      sun.position.copy(cameraPos).addScaledVector(sunDir, 700);
      sun.visible = strength > 0.01;
      sunMat.color.copy(color).multiplyScalar(1 + strength * 2);
      godRays.blendMode.opacity.value = Math.min(1, strength);
    },
    setFocus(distance) {
      if (dof) dof.cocMaterial.focusDistance = distance;
    },
  };
}
