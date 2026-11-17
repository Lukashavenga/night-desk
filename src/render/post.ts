import {
  BloomEffect, EffectComposer, EffectPass, RenderPass, ToneMappingEffect, ToneMappingMode, VignetteEffect,
  KernelSize,
} from 'postprocessing';
import { HalfFloatType, type Camera, type Scene, type WebGLRenderer } from 'three';
import type { Quality } from './quality';

export interface Post {
  composer: EffectComposer;
  bloom: BloomEffect;
}

/** Bloom (emissive only, via luminance threshold) → ACES tone mapping → subtle vignette. */
export function createPost(renderer: WebGLRenderer, scene: Scene, camera: Camera, q: Quality): Post {
  const composer = new EffectComposer(renderer, {
    frameBufferType: HalfFloatType,
    multisampling: q.msaa,
  });
  composer.addPass(new RenderPass(scene, camera));

  const bloom = new BloomEffect({
    mipmapBlur: true,
    luminanceThreshold: 0.7,
    luminanceSmoothing: 0.25,
    intensity: q.tier === 'high' ? 2.0 : 1.4,
    radius: q.tier === 'high' ? 0.72 : 0.6,
    levels: q.tier === 'high' ? 7 : 5,
    kernelSize: KernelSize.MEDIUM,
  });
  if (q.tier !== 'high') bloom.resolution.scale = 0.5;

  const toneMapping = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
  const vignette = new VignetteEffect({ offset: 0.32, darkness: 0.55 });

  composer.addPass(new EffectPass(camera, bloom, toneMapping, vignette));
  return { composer, bloom };
}
