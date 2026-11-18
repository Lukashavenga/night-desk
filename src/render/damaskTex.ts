import { CanvasTexture, NoColorSpace, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';

/**
 * Victorian flocked damask wallpaper, tone-on-tone bottle green, as one seamless tile one paper drop wide
 * (53 cm) and one pattern repeat tall (64 cm):
 * - a large damask medallion in the middle of the drop (~24 cm): a layered rosette crowned with a fan of
 *   acanthus, big frilled acanthus sweeps either side curling down, a leafy cup and a pendant flower beneath;
 * - a smaller flower spray at the half drop, on the drop edges so it matches across the seams (~16 cm);
 * - leafy scrolling vines with buds and tendrils joining them into an ogee lattice, small flower clusters in
 *   the gaps.
 * The motif is a raised velvet flock in a lighter, softer green with a satin sheen and a fuzzy, fibrous edge,
 * on a deep, cloudy, matte green paper ground.
 *
 * Maps: albedo (sRGB), tangent-space normal, and a packed texture read by the wall shader:
 * R = flock coverage, G = roughness.
 */
export interface DamaskMaps {
  map: Texture;
  normalMap: Texture;
  roughnessMap: Texture;
}

/** World size of one tile: one paper drop wide, one pattern repeat tall (metres). */
export const DAMASK_W = 0.53;
export const DAMASK_H = 0.64;

let cached: DamaskMaps | undefined;

type P = [number, number];
type Ctx = CanvasRenderingContext2D;

export function damaskMaps(anisotropy = 8, width = 1024): DamaskMaps {
  if (cached) return cached;
  const W = width;
  const H = Math.round((width * DAMASK_H) / DAMASK_W);
  const N = W * H;
  const PX = W / DAMASK_W; // pixels per metre
  const rnd = mulberry(0xda3a5c);

  // --- motif mask -------------------------------------------------------------------------------------
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  /** Draw `fn` (metres, y up) with its origin at (cx, cy) metres from the tile's top-left (y down), wrapped. */
  const place = (cx: number, cy: number, fn: (c: Ctx) => void, flip = 1) => {
    for (const ox of [-1, 0, 1]) {
      for (const oy of [-1, 0, 1]) {
        ctx.setTransform(PX * flip, 0, 0, -PX, (cx + ox * DAMASK_W) * PX, (cy + oy * DAMASK_H) * PX);
        fn(ctx);
      }
    }
  };
  const mx = DAMASK_W / 2;
  const my = 0.2;
  place(mx, my, medallion);
  place(0, my + DAMASK_H / 2, spray);
  // Vines run from the medallion out to the sprays and on to the next medallion down, mirrored about the drop centre.
  place(mx, my, vines);
  place(mx, my, vines, -1);
  place(mx, my + DAMASK_H / 2, cluster);
  place(0, my, cluster);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const px = ctx.getImageData(0, 0, W, H).data;
  const raw = new Float32Array(N);
  for (let i = 0; i < N; i++) raw[i] = px[i * 4 + 3] / 255;

  // --- surface fields ---------------------------------------------------------------------------------
  const paper = fbm(W, H, 80, 2, 0.5, rnd); // paper fibre
  const tooth = fbm(W, H, 400, 1, 0.5, rnd); // fine paper tooth, ~1 mm
  const fibre = fbm(W, H, 360, 2, 0.6, rnd); // velvet pile
  const pile = fbm(W, H, 90, 2, 0.5, rnd); // pile density
  const mottle = fbm(W, H, 14, 3, 0.55, rnd); // flock shade drift
  const cloud = fbm(W, H, 5, 4, 0.55, rnd); // cloudy ground

  // Flock: the blurred print eroded by the pile, so edges are soft and fibrous rather than cut.
  const soft = blur(raw, W, H, 1);
  const mask = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    mask[i] = smooth(0.32, 0.68, soft[i] + (fibre[i] - 0.5) * 0.45 + (pile[i] - 0.5) * 0.2);
  }
  // Height: the pile stands proud with rounded shoulders, its surface tufted; the paper nearly flat.
  const body = blur(mask, W, H, 2);
  const hgt = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    hgt[i] = body[i] * 0.85 + mask[i] * ((fibre[i] - 0.5) * 0.16 + (pile[i] - 0.5) * 0.1) + (paper[i] - 0.5) * 0.03 + (tooth[i] - 0.5) * 0.025 * (1 - mask[i]);
  }

  // --- compose ----------------------------------------------------------------------------------------
  const groundC = [0.05, 0.155, 0.09];
  const flockC = [0.13, 0.29, 0.185];
  const alb = new Uint8ClampedArray(N * 4);
  const pack = new Uint8ClampedArray(N * 4);
  const nrm = new Uint8ClampedArray(N * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const m = mask[i];
      // Ground: deep green, cloudy, with paper tooth.
      const gTone = 0.92 + (cloud[i] - 0.5) * 0.55 + (paper[i] - 0.5) * 0.1 + (tooth[i] - 0.5) * 0.06;
      // Flock: velvet pile, lighter at the tips, drifting in shade.
      const fTone = 0.9 + (mottle[i] - 0.5) * 0.3 + (fibre[i] - 0.5) * 0.35 + (pile[i] - 0.5) * 0.15 + (cloud[i] - 0.5) * 0.2;
      for (let k = 0; k < 3; k++) alb[i * 4 + k] = (groundC[k] * gTone + (flockC[k] * fTone - groundC[k] * gTone) * m) * 255;
      alb[i * 4 + 3] = 255;
      // Roughness: dull matte paper; the flock pile has a soft satin sheen.
      let rough = 0.9 + (paper[i] - 0.5) * 0.1 + (tooth[i] - 0.5) * 0.08;
      rough += (0.62 + (fibre[i] - 0.5) * 0.18 - rough) * m;
      pack[i * 4] = m * 255;
      pack[i * 4 + 1] = rough * 255;
      pack[i * 4 + 2] = 0;
      pack[i * 4 + 3] = 255;
      // Normal (OpenGL convention; canvas rows run down the wall).
      const hx = hgt[y * W + ((x + 1) % W)] - hgt[y * W + ((x - 1 + W) % W)];
      const hy = hgt[((y - 1 + H) % H) * W + x] - hgt[((y + 1) % H) * W + x];
      const kN = 2.4;
      let nx = -hx * kN;
      let ny = -hy * kN;
      const l = Math.hypot(nx, ny, 1);
      nx /= l;
      ny /= l;
      nrm[i * 4] = (nx * 0.5 + 0.5) * 255;
      nrm[i * 4 + 1] = (ny * 0.5 + 0.5) * 255;
      nrm[i * 4 + 2] = (0.5 / l + 0.5) * 255;
      nrm[i * 4 + 3] = 255;
    }
  }

  const tex = (data: Uint8ClampedArray<ArrayBuffer>, srgb: boolean) => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    c.getContext('2d')!.putImageData(new ImageData(data, W, H), 0, 0);
    const t = new CanvasTexture(c);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.anisotropy = anisotropy;
    t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
    return t;
  };
  cached = { map: tex(alb, true), normalMap: tex(nrm, false), roughnessMap: tex(pack, false) };
  return cached;
}

// --- drawing primitives (metres, y up) -------------------------------------------------------------------

/** Draw `fn` and its mirror image across x = 0. */
function sym(c: Ctx, fn: () => void): void {
  fn();
  c.save();
  c.scale(-1, 1);
  fn();
  c.restore();
}

/** Width profile peaking at `bias` along the length. */
const leaf = (w: number, bias = 0.5) => (t: number) => w * Math.pow(Math.sin(Math.PI * Math.pow(t, Math.log(0.5) / Math.log(bias))), 0.7);
const tail = (w0: number, w1: number) => (t: number) => w0 + (w1 - w0) * t;

function bez(p0: P, p1: P, p2: P, p3: P, t: number): { p: P; d: P } {
  const u = 1 - t;
  const p: P = [
    u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
    u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
  ];
  const dx = 3 * u * u * (p1[0] - p0[0]) + 6 * u * t * (p2[0] - p1[0]) + 3 * t * t * (p3[0] - p2[0]);
  const dy = 3 * u * u * (p1[1] - p0[1]) + 6 * u * t * (p2[1] - p1[1]) + 3 * t * t * (p3[1] - p2[1]);
  const l = Math.hypot(dx, dy) || 1;
  return { p, d: [dx / l, dy / l] };
}

/** Tapered ribbon along a cubic Bézier: filled outline at width w(t). */
function ribbon(c: Ctx, p0: P, p1: P, p2: P, p3: P, w: (t: number) => number, n = 40): void {
  const L: P[] = [];
  const R: P[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const { p, d } = bez(p0, p1, p2, p3, t);
    const h = w(t) / 2;
    L.push([p[0] - d[1] * h, p[1] + d[0] * h]);
    R.push([p[0] + d[1] * h, p[1] - d[0] * h]);
  }
  c.beginPath();
  c.moveTo(L[0][0], L[0][1]);
  for (const q of L) c.lineTo(q[0], q[1]);
  for (let i = R.length - 1; i >= 0; i--) c.lineTo(R[i][0], R[i][1]);
  c.closePath();
  c.fill();
}

/** Tapered spiral curl around `ctr`, from angle a0 on radius r0, winding `turns` (sign = direction) in to r1. */
function curl(c: Ctx, ctr: P, r0: number, r1: number, a0: number, turns: number, w0: number, w1: number, n = 48): void {
  const L: P[] = [];
  const R: P[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = a0 + turns * Math.PI * 2 * t;
    const r = r0 + (r1 - r0) * t;
    const h = (w0 + (w1 - w0) * t) / 2;
    L.push([ctr[0] + Math.cos(a) * (r + h), ctr[1] + Math.sin(a) * (r + h)]);
    R.push([ctr[0] + Math.cos(a) * (r - h), ctr[1] + Math.sin(a) * (r - h)]);
  }
  c.beginPath();
  c.moveTo(L[0][0], L[0][1]);
  for (const q of L) c.lineTo(q[0], q[1]);
  for (let i = R.length - 1; i >= 0; i--) c.lineTo(R[i][0], R[i][1]);
  c.closePath();
  c.fill();
  const ae = a0 + turns * Math.PI * 2;
  dot(c, ctr[0] + Math.cos(ae) * r1, ctr[1] + Math.sin(ae) * r1, w1 * 0.8);
}

function dot(c: Ctx, x: number, y: number, r: number): void {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
}

/**
 * Acanthus leaf along a Bézier spine: a tapering blade with frilled lobes off one side (`side` +1 = left of the
 * direction of travel, -1 = right), each lobe sweeping back toward the tip, and an optional curl at the tip.
 */
function acanthus(c: Ctx, p0: P, p1: P, p2: P, p3: P, w: number, lobes: number, side: 1 | -1, curlTurns = 0): void {
  ribbon(c, p0, p1, p2, p3, leaf(w, 0.35));
  for (let i = 0; i < lobes; i++) {
    const t = 0.18 + (0.68 * (i + 0.5)) / lobes;
    const { p, d } = bez(p0, p1, p2, p3, t);
    const n: P = [-d[1] * side, d[0] * side];
    const len = w * (2.2 - 1.2 * t);
    const tip: P = [p[0] + n[0] * len * 0.7 + d[0] * len * 0.9, p[1] + n[1] * len * 0.7 + d[1] * len * 0.9];
    const mid: P = [p[0] + n[0] * len * 0.95 + d[0] * len * 0.2, p[1] + n[1] * len * 0.95 + d[1] * len * 0.2];
    ribbon(c, [p[0] - d[0] * w * 0.3, p[1] - d[1] * w * 0.3], mid, mid, tip, leaf(w * (1.3 - 0.55 * t), 0.42), 24);
  }
  if (curlTurns) {
    const { p, d } = bez(p0, p1, p2, p3, 1);
    const r = w * 0.6;
    const n: P = [d[1] * Math.sign(curlTurns), -d[0] * Math.sign(curlTurns)];
    curl(c, [p[0] + n[0] * r, p[1] + n[1] * r], r, r * 0.25, Math.atan2(-n[1], -n[0]), curlTurns, w * 0.4, w * 0.18);
  }
}

/** Layered rosette: outer petals, inner petals offset, a hollow ring and a bead. */
function rosette(c: Ctx, x: number, y: number, r: number, petals: number, rot = 0): void {
  c.save();
  c.translate(x, y);
  for (let layer = 0; layer < 2; layer++) {
    const rr = layer ? r * 0.62 : r;
    const off = rot + (layer ? Math.PI / petals : 0);
    for (let k = 0; k < petals; k++) {
      const a = off + (k * Math.PI * 2) / petals;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      ribbon(c, [ca * rr * 0.15, sa * rr * 0.15], [ca * rr * 0.45 - sa * rr * 0.25, sa * rr * 0.45 + ca * rr * 0.25], [ca * rr * 0.9 - sa * rr * 0.2, sa * rr * 0.9 + ca * rr * 0.2], [ca * rr, sa * rr], leaf(rr * 0.75, 0.55), 16);
    }
  }
  c.globalCompositeOperation = 'destination-out';
  c.beginPath();
  c.arc(0, 0, r * 0.32, 0, Math.PI * 2);
  c.fill();
  c.globalCompositeOperation = 'source-over';
  dot(c, 0, 0, r * 0.2);
  c.restore();
}

/** Five-petal flower with a few leaves under it. */
function flower(c: Ctx, x: number, y: number, r: number, rot = 0): void {
  rosette(c, x, y, r, 5, rot);
}

// --- motifs ---------------------------------------------------------------------------------------------

function medallion(c: Ctx): void {
  c.scale(0.84, 0.84);
  sym(c, () => {
    // Inner flame leaves rising beside the spire and curling in at the top.
    acanthus(c, [0.012, 0.03], [0.05, 0.07], [0.06, 0.11], [0.034, 0.15], 0.026, 4, -1, 0.8);
    // Outer leaves rising and rolling over outward.
    acanthus(c, [0.035, 0.012], [0.095, 0.04], [0.12, 0.1], [0.095, 0.135], 0.024, 4, -1, 0.85);
    // Broad leaves sweeping out and down from the rosette.
    acanthus(c, [0.03, -0.012], [0.085, -0.005], [0.13, -0.045], [0.12, -0.095], 0.028, 5, 1, -0.85);
    // Drooping leaves under the rosette.
    acanthus(c, [0.012, -0.035], [0.035, -0.08], [0.025, -0.11], [0.055, -0.145], 0.02, 3, 1, -0.8);
    flower(c, 0.135, 0.03, 0.014, 0.3);
    flower(c, 0.07, -0.16, 0.011, 0.1);
  });
  // Central spire and pendant.
  ribbon(c, [0, 0.03], [0, 0.08], [0, 0.13], [0, 0.185], leaf(0.03, 0.4));
  flower(c, 0, 0.165, 0.014, Math.PI / 2);
  ribbon(c, [0, -0.04], [0, -0.09], [0, -0.13], [0, -0.17], leaf(0.03, 0.35));
  rosette(c, 0, -0.125, 0.019, 6);
  // The rosette at the heart, over everything else.
  c.globalCompositeOperation = 'destination-out';
  dot(c, 0, 0, 0.046);
  c.globalCompositeOperation = 'source-over';
  rosette(c, 0, 0, 0.04, 8, Math.PI / 8);
}

/** The half-drop motif: the medallion again, smaller. */
function spray(c: Ctx): void {
  c.scale(0.6, 0.6);
  medallion(c);
}

/** Right-hand vines from the medallion (origin) down to the half-drop spray at (0.265, -0.32) and on to the next medallion. */
function vines(c: Ctx): void {
  // Down from the medallion's side to the top of the spray.
  ribbon(c, [0.1, -0.09], [0.16, -0.12], [0.16, -0.2], [0.235, -0.235], tail(0.009, 0.006));
  acanthus(c, [0.11, -0.1], [0.17, -0.12], [0.15, -0.19], [0.215, -0.235], 0.016, 5, 1, 0);
  // Off the vine: a leaf, a bud and a curling tendril into the open ground.
  acanthus(c, [0.165, -0.17], [0.2, -0.165], [0.23, -0.14], [0.245, -0.1], 0.014, 3, -1, 0.75);
  curl(c, [0.19, -0.13], 0.016, 0.004, 3.6, 1.0, 0.005, 0.003);
  flower(c, 0.09, -0.225, 0.012, 0.4);
  ribbon(c, [0.13, -0.15], [0.11, -0.17], [0.1, -0.19], [0.095, -0.215], tail(0.004, 0.003));
  // From the spray's foot down and back in to the next medallion's crown.
  ribbon(c, [0.245, -0.39], [0.22, -0.44], [0.17, -0.47], [0.1, -0.49], tail(0.009, 0.006));
  acanthus(c, [0.23, -0.4], [0.2, -0.45], [0.16, -0.46], [0.095, -0.495], 0.016, 5, -1, 0.85);
  acanthus(c, [0.18, -0.455], [0.19, -0.49], [0.21, -0.51], [0.24, -0.525], 0.012, 2, 1, 0.7);
  // Leaf off the medallion's waist reaching toward the drop edge, with a flower at its end.
  acanthus(c, [0.13, 0.04], [0.17, 0.07], [0.2, 0.06], [0.22, 0.02], 0.015, 3, 1, -0.8);
  flower(c, 0.22, 0.1, 0.013, 0.2);
}

/** Small flower cluster for the gaps in the lattice. */
function cluster(c: Ctx): void {
  c.scale(1.5, 1.5);
  flower(c, 0, 0, 0.012, 0.2);
  sym(c, () => {
    ribbon(c, [0.008, -0.006], [0.02, -0.015], [0.035, -0.015], [0.045, -0.005], leaf(0.01, 0.45), 16);
    ribbon(c, [0.004, 0.01], [0.012, 0.025], [0.02, 0.033], [0.03, 0.036], leaf(0.008, 0.45), 16);
  });
  ribbon(c, [0, -0.012], [0, -0.02], [0, -0.028], [0, -0.04], leaf(0.009, 0.45), 16);
}

// --- helpers ------------------------------------------------------------------------------------------

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
function smooth(a: number, b: number, v: number): number {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
}

/** Wrapped separable box blur, radius r pixels. */
function blur(src: Float32Array, W: number, H: number, r: number): Float32Array {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const n = 2 * r + 1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += src[y * W + ((x + k + W) % W)];
      tmp[y * W + x] = s / n;
    }
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += tmp[((y + k + H) % H) * W + x];
      out[y * W + x] = s / n;
    }
  }
  return out;
}

/**
 * Seamless fractal value noise in 0..1 over a W x H tile: `cells` lattice cells across the width at the first
 * octave, square cells (rounded so the lattice wraps vertically too).
 */
function fbm(W: number, H: number, cells: number, octaves: number, gain: number, rnd: () => number): Float32Array {
  const out = new Float32Array(W * H);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const cx = Math.min(W, cells << o);
    const cy = Math.max(1, Math.round((cx * H) / W));
    const lat = new Float32Array(cx * cy);
    for (let i = 0; i < lat.length; i++) lat[i] = rnd();
    for (let y = 0; y < H; y++) {
      const fy = (y * cy) / H;
      const y0 = Math.floor(fy);
      let ty = fy - y0;
      ty = ty * ty * (3 - 2 * ty);
      const r0 = (y0 % cy) * cx;
      const r1 = ((y0 + 1) % cy) * cx;
      for (let x = 0; x < W; x++) {
        const fx = (x * cx) / W;
        const x0 = Math.floor(fx);
        let tx = fx - x0;
        tx = tx * tx * (3 - 2 * tx);
        const x1 = (x0 + 1) % cx;
        const xa = x0 % cx;
        const a = lat[r0 + xa] + (lat[r0 + x1] - lat[r0 + xa]) * tx;
        const b = lat[r1 + xa] + (lat[r1 + x1] - lat[r1 + xa]) * tx;
        out[y * W + x] += (a + (b - a) * ty) * amp;
      }
    }
    total += amp;
    amp *= gain;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}
