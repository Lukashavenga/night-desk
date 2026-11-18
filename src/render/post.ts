import {
  BlendFunction, BloomEffect, BrightnessContrastEffect, DepthOfFieldEffect, EffectComposer, EffectPass, GodRaysEffect,
  HueSaturationEffect, KernelSize, NoiseEffect, RenderPass, ToneMappingEffect, ToneMappingMode, VignetteEffect,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import {
  Color, HalfFloatType, Mesh, MeshBasicMaterial, SphereGeometry, Vector2, type Camera, type Scene, type Vector3,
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
    ao.configuration.intensity = 2.6;
    ao.configuration.color = new Color('#1a0c10');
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

  const grade = new HueSaturationEffect({ saturation: 0.04, hue: 0.015 });
  const contrast = new BrightnessContrastEffect({ brightness: 0.0, contrast: 0.07 });
  const toneMapping = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
  const vignette = new VignetteEffect({ offset: 0.3, darkness: 0.55 });
  const grain = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: false });
  grain.blendMode.opacity.value = 0.06;

  if (dof) composer.addPass(new EffectPass(camera, dof));
  composer.addPass(new EffectPass(camera, godRays, bloom, toneMapping, grade, contrast, vignette, grain));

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
