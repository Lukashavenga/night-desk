import {
  BloomEffect, EffectComposer, EffectPass, KernelSize, NoiseEffect, RenderPass, ToneMappingEffect, ToneMappingMode,
  VignetteEffect, BlendFunction,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { Color, HalfFloatType, Vector2, type Camera, type Scene, type WebGLRenderer } from 'three';
import type { Quality } from './quality';

export interface Post {
  composer: EffectComposer;
  bloom: BloomEffect;
  setSize(w: number, h: number): void;
}

/** AO (desktop) → bloom on emissives → ACES → vignette + a whisper of film grain. */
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
    luminanceThreshold: 0.75,
    luminanceSmoothing: 0.3,
    intensity: q.tier === 'high' ? 1.6 : 1.1,
    radius: q.tier === 'high' ? 0.75 : 0.6,
    levels: q.tier === 'high' ? 8 : 5,
    kernelSize: KernelSize.MEDIUM,
  });
  if (q.tier !== 'high') bloom.resolution.scale = 0.5;

  const toneMapping = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
  const vignette = new VignetteEffect({ offset: 0.3, darkness: 0.55 });
  const grain = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: false });
  grain.blendMode.opacity.value = 0.06;

  composer.addPass(new EffectPass(camera, bloom, toneMapping, vignette, grain));
  return {
    composer,
    bloom,
    setSize(w, h) {
      composer.setSize(w, h);
      ao?.setSize(w * renderer.getPixelRatio(), h * renderer.getPixelRatio());
    },
  };
}
