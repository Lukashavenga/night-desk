export interface Quality {
  tier: 'high' | 'low';
  pixelRatio: number;
  msaa: number;
  shadowMapSize: number;
  screenRes: number;
  anisotropy: number;
  reflection: { width: number; height: number };
  /** Render the water reflection every N frames. */
  reflectEvery: number;
  ao: boolean;
  particles: number;
}

/** Laptops get the full look; phones/tablets get cheaper bloom/AO/reflections and fewer particles. */
export function detectQuality(params: URLSearchParams): Quality {
  const forced = params.get('quality');
  const mobile = forced ? forced === 'low' : matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 600;
  return mobile
    ? { tier: 'low', pixelRatio: Math.min(devicePixelRatio, 1.5), msaa: 0, shadowMapSize: 1024, screenRes: 512, anisotropy: 2, reflection: { width: 384, height: 192 }, reflectEvery: 3, ao: false, particles: 0.35 }
    : { tier: 'high', pixelRatio: Math.min(devicePixelRatio, 1.75), msaa: 4, shadowMapSize: 2048, screenRes: 768, anisotropy: 8, reflection: { width: 768, height: 384 }, reflectEvery: 1, ao: true, particles: 1 };
}
