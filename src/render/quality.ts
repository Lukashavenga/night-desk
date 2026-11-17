export interface Quality {
  tier: 'high' | 'low';
  pixelRatio: number;
  msaa: number;
  shadowMapSize: number;
  screenRes: number;
}

/** Laptops get full bloom; phones/tablets get cheaper bloom, no MSAA, smaller shadows and screens. */
export function detectQuality(params: URLSearchParams): Quality {
  const forced = params.get('quality');
  const mobile = forced ? forced === 'low' : matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 600;
  return mobile
    ? { tier: 'low', pixelRatio: Math.min(devicePixelRatio, 1.5), msaa: 0, shadowMapSize: 1024, screenRes: 512 }
    : { tier: 'high', pixelRatio: Math.min(devicePixelRatio, 1.75), msaa: 4, shadowMapSize: 2048, screenRes: 640 };
}
