import {
  CanvasTexture, DataTexture, NoColorSpace, RepeatWrapping, SRGBColorSpace, TextureLoader, Vector2, type MeshStandardMaterial, type Texture,
} from 'three';

const loader = new TextureLoader();

/** 1×1 stand-ins so materials compile with their final defines before the photos have loaded. */
const flatNormal = (() => {
  const t = new DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
})();
const whiteRough = (() => {
  const t = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
})();

export interface PbrOptions {
  /** Height-from-luminance strength for the normal map. */
  normalStrength?: number;
  /** Extra blur passes before deriving normals: >0 gives soft pores instead of embossed grain lines. */
  soften?: number;
  /** Roughness range mapped from (inverted) luminance: dark grooves rougher. */
  roughness?: [number, number];
  repeat?: [number, number];
  anisotropy?: number;
  /** Max size the derived maps are computed at (they're blurred anyway). */
  maxSize?: number;
}

/**
 * Old-school PBR from a single photo: albedo as-is, a normal map from a Sobel filter over
 * luminance (treated as height), and a roughness map from inverted luminance. Assigns the
 * maps to the material once the image has loaded.
 */
export function applyPbr(mat: MeshStandardMaterial, url: string, opts: PbrOptions = {}): Texture {
  const map = loader.load(url, (t) => {
    const img = t.image as HTMLImageElement;
    const { normal, rough } = deriveMaps(img, opts);
    for (const tex of [normal, rough]) {
      tex.wrapS = tex.wrapT = map.wrapS;
      tex.repeat.copy(map.repeat);
      tex.anisotropy = map.anisotropy;
    }
    // Swap in the real maps: same defines as the placeholders, so no shader recompile.
    mat.normalMap = normal;
    if (opts.roughness) mat.roughnessMap = rough;
  });
  mat.normalMap = flatNormal;
  mat.normalScale = new Vector2(1, 1);
  if (opts.roughness) {
    mat.roughnessMap = whiteRough;
    mat.roughness = 1;
  }
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = opts.anisotropy ?? 8;
  map.wrapS = map.wrapT = RepeatWrapping;
  if (opts.repeat) map.repeat.set(...opts.repeat);
  mat.map = map;
  mat.needsUpdate = true;
  return map;
}

function deriveMaps(img: HTMLImageElement, opts: PbrOptions): { normal: CanvasTexture; rough: CanvasTexture } {
  const max = opts.maxSize ?? 1024;
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * k));
  const h = Math.max(1, Math.round(img.naturalHeight * k));
  const src = document.createElement('canvas');
  src.width = w;
  src.height = h;
  const sctx = src.getContext('2d', { willReadFrequently: true })!;
  sctx.drawImage(img, 0, 0, w, h);
  const px = sctx.getImageData(0, 0, w, h).data;

  // Luminance, lightly blurred so the normals follow forms rather than JPEG noise.
  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) lum[i] = (px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114) / 255;
  const blur = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += lum[((y + dy + h) % h) * w + ((x + dx + w) % w)];
      blur[y * w + x] = s / 9;
    }
  }
  // Optional extra softening (box blur passes) so colour edges don't read as sharp ridges.
  for (let pass = 0; pass < (opts.soften ?? 0); pass++) {
    const tmp = blur.slice();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let s2 = 0;
        for (let d = -2; d <= 2; d++) s2 += tmp[y * w + ((x + d + w) % w)] + tmp[((y + d + h) % h) * w + x];
        blur[y * w + x] = s2 / 10;
      }
    }
  }
  let min = 1;
  let maxL = 0;
  for (const v of blur) { if (v < min) min = v; if (v > maxL) maxL = v; }
  const range = Math.max(1e-3, maxL - min);

  const strength = opts.normalStrength ?? 2;
  const [r0, r1] = opts.roughness ?? [0.5, 0.9];
  const nOut = new ImageData(w, h);
  const rOut = new ImageData(w, h);
  const at = (x: number, y: number) => blur[((y + h) % h) * w + ((x + w) % w)];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Sobel (wrapping, so tiling textures stay seamless)
      const gx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
      const gy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
      let nx = -gx * strength;
      let ny = gy * strength; // canvas y is down, texture v is up
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len; ny /= len; nz /= len;
      const i = (y * w + x) * 4;
      nOut.data[i] = (nx * 0.5 + 0.5) * 255;
      nOut.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      nOut.data[i + 2] = (nz * 0.5 + 0.5) * 255;
      nOut.data[i + 3] = 255;
      const l = (blur[y * w + x] - min) / range;
      const r = (r1 + (r0 - r1) * l) * 255; // darker → rougher (grooves, grain)
      rOut.data[i] = rOut.data[i + 1] = rOut.data[i + 2] = r;
      rOut.data[i + 3] = 255;
    }
  }
  const toTex = (d: ImageData) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d')!.putImageData(d, 0, 0);
    const t = new CanvasTexture(c);
    t.colorSpace = NoColorSpace;
    return t;
  };
  return { normal: toTex(nOut), rough: toTex(rOut) };
}

/** Soft radial blob for contact shadows (old-school "blob shadow"). */
let blobTex: CanvasTexture | undefined;
export function blobTexture(): CanvasTexture {
  if (blobTex) return blobTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,0,0,0.85)');
  g.addColorStop(0.45, 'rgba(0,0,0,0.45)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  blobTex = new CanvasTexture(c);
  return blobTex;
}

/** Linear gradient (dark at v=0 → clear at v=1) for corner/contact AO strips. */
let gradTex: CanvasTexture | undefined;
export function gradientTexture(): CanvasTexture {
  if (gradTex) return gradTex;
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 128, 0, 0);
  g.addColorStop(0, 'rgba(0,0,0,0.75)');
  g.addColorStop(0.35, 'rgba(0,0,0,0.3)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 128);
  gradTex = new CanvasTexture(c);
  return gradTex;
}
