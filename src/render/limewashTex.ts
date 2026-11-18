import { CanvasTexture, NoColorSpace, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';

/**
 * Procedural hand-troweled limewash over lime plaster, as one seamless tile:
 * - plaster body: soft undulation, trowel passes (flattened blades with a faint ridge), sand grain;
 * - limewash: criss-cross block-brush strokes with bristle streaks, laid in several thin coats so the
 *   pigment pools darker in some places and dries chalky in others;
 * - wear: hairline cracks (branching random walks) and chips showing the pale plaster and an older ochre coat.
 * Albedo, normal and roughness are built from the same fields, so every mark is consistent across maps.
 */
export interface LimewashMaps {
  map: Texture;
  normalMap: Texture;
  roughnessMap: Texture;
}

let cached: LimewashMaps | undefined;

export function limewashMaps(anisotropy = 8, size = 1024): LimewashMaps {
  if (cached) return cached;
  const S = size;
  const N = S * S;
  const rnd = mulberry(0x5eed1e);
  const wrap = (v: number) => ((v % S) + S) % S;

  const height = new Float32Array(N); // plaster relief
  const pigment = new Float32Array(N); // limewash density, 0 = bare chalky, 1 = deep pooled
  const olive = new Float32Array(N); // warm olive cast in some coats
  const polish = new Float32Array(N); // trowel burnish (lower roughness)
  const bare = new Float32Array(N); // chips: 1 = paint gone
  const ochre = new Float32Array(N); // under-coat revealed inside chips
  const crack = new Float32Array(N);

  // --- plaster body ---------------------------------------------------------------------------------
  const undul = fbm(S, 3, 5, 0.55, rnd);
  const grain = fbm(S, 128, 2, 0.5, rnd);
  const coatA = fbm(S, 4, 5, 0.6, rnd);
  const coatB = fbm(S, 6, 4, 0.55, rnd);
  const fine = fbm(S, 48, 3, 0.55, rnd);
  for (let i = 0; i < N; i++) {
    height[i] = undul[i] * 1.6 + (grain[i] - 0.5) * 0.18 + (fine[i] - 0.5) * 0.12;
    pigment[i] = 0.42 + (coatA[i] - 0.5) * 0.9 + (coatB[i] - 0.5) * 0.35;
    olive[i] = smooth(0.52, 0.78, coatB[i]);
  }

  // Trowel passes: broad curved blades that flatten the plaster and leave a ridge at the trailing edge.
  for (let s = 0; s < 70; s++) {
    const cx = rnd() * S;
    const cy = rnd() * S;
    const ang = rnd() * Math.PI;
    const len = S * (0.08 + rnd() * 0.14);
    const wid = S * (0.035 + rnd() * 0.05);
    const bend = (rnd() - 0.5) * 0.004;
    const level = (rnd() - 0.5) * 0.2;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const r = Math.ceil(Math.hypot(len, wid) / 2) + 2;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const u = dx * ca + dy * sa;
        let v = -dx * sa + dy * ca;
        v -= bend * u * u; // curved sweep
        const au = Math.abs(u) / (len / 2);
        const av = Math.abs(v) / (wid / 2);
        if (au > 1 || av > 1.15) continue;
        const along = 1 - smooth(0.35, 1, au);
        const i = wrap(Math.round(cy + dy)) * S + wrap(Math.round(cx + dx));
        const inside = (1 - smooth(0.3, 1.1, av)) * along;
        height[i] += (level - height[i] * 0.4) * inside * 0.35;
        polish[i] = Math.max(polish[i], inside * (0.35 + 0.65 * (1 - au)) * 0.8);
        // Soft lip of squeezed plaster on one edge, broken up along its length.
        const lip = Math.exp(-(((v - wid / 2) / (wid * 0.14)) ** 2)) * along * fine[i];
        height[i] += lip * 0.12;
      }
    }
  }

  // --- limewash brush coats -------------------------------------------------------------------------
  const coats = [
    { n: 140, amt: 0.22, wMin: 0.05, wMax: 0.11 },
    { n: 120, amt: 0.18, wMin: 0.04, wMax: 0.09 },
    { n: 90, amt: -0.16, wMin: 0.035, wMax: 0.08 }, // dry-brushed chalky passes lift the colour
  ];
  const bristle = new Float32Array(512);
  for (const c of coats) {
    for (let s = 0; s < c.n; s++) {
      for (let k = 0; k < bristle.length; k++) bristle[k] = rnd();
      // Smooth bristle profile across the brush.
      for (let pass = 0; pass < 2; pass++) for (let k = 1; k < bristle.length - 1; k++) bristle[k] = (bristle[k - 1] + bristle[k] * 2 + bristle[k + 1]) / 4;
      const cx = rnd() * S;
      const cy = rnd() * S;
      // Criss-cross: strokes cluster around ±45°.
      const ang = (rnd() < 0.5 ? 1 : -1) * (Math.PI / 4 + (rnd() - 0.5) * 0.7);
      const len = S * (0.12 + rnd() * 0.22);
      const wid = S * (c.wMin + rnd() * (c.wMax - c.wMin));
      const amt = c.amt * (0.5 + rnd() * 0.7);
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const r = Math.ceil(Math.hypot(len, wid) / 2) + 1;
      const bend = (rnd() - 0.5) * 0.0025;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const u = dx * ca + dy * sa;
          const v = -dx * sa + dy * ca - bend * u * u;
          const tu = u / len + 0.5; // 0 at stroke start
          const av = Math.abs(v) / (wid / 2);
          if (tu < 0 || tu > 1 || av > 1) continue;
          const bi = Math.min(bristle.length - 1, Math.floor((v / wid + 0.5) * 120));
          const streak = 0.55 + 0.9 * (bristle[bi] - 0.5) * 2.2;
          // Loaded at the start, running dry toward the end; soft feathered edges.
          const load = (1 - smooth(0.15, 1, tu) * 0.85) * smooth(0, 0.06, tu);
          const edge = 1 - smooth(0.25, 1, av);
          const w = edge * load * Math.max(0, streak);
          const i = wrap(Math.round(cy + dy)) * S + wrap(Math.round(cx + dx));
          pigment[i] += amt * w;
          height[i] += (bristle[bi] - 0.5) * 0.05 * edge * load;
        }
      }
    }
  }

  // --- chips --------------------------------------------------------------------------------------
  const chipNoise = fbm(S, 96, 2, 0.5, rnd);
  for (let s = 0; s < 26; s++) {
    const cx = rnd() * S;
    const cy = rnd() * S;
    const rad = S * (0.0015 + rnd() ** 3 * 0.012);
    const harm = Array.from({ length: 7 }, (_, k) => ({ a: (rnd() * 0.5) / (k + 1) ** 0.6, p: rnd() * 6.28 }));
    const rot = rnd() * Math.PI;
    const asp = 1 + rnd() * 1.2; // flakes tend to be elongated
    const deep = rnd() < 0.5; // through to plaster, else only to the ochre under-coat
    const r = Math.ceil(rad * asp * 2) + 3;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const lx = (dx * Math.cos(rot) + dy * Math.sin(rot)) / asp;
        const ly = -dx * Math.sin(rot) + dy * Math.cos(rot);
        const a = Math.atan2(ly, lx);
        let wob = 1;
        for (let k = 0; k < harm.length; k++) wob += harm[k].a * Math.sin((k + 2) * a + harm[k].p);
        const i = wrap(Math.round(cy + dy)) * S + wrap(Math.round(cx + dx));
        const d = Math.hypot(lx, ly) / (rad * Math.max(0.3, wob)) + (chipNoise[i] - 0.5) * 0.6;
        if (d > 1.6) continue;
        const m = 1 - smooth(0.9, 1.0, d);
        bare[i] = Math.max(bare[i], m);
        if (!deep) ochre[i] = Math.max(ochre[i], m);
        height[i] -= m * (deep ? 0.3 : 0.12);
        // Slightly lifted paint rim.
        height[i] += Math.exp(-(((d - 1.05) / 0.1) ** 2)) * 0.06;
      }
    }
  }

  // --- hairline cracks --------------------------------------------------------------------------------
  const walk = (x: number, y: number, ang: number, steps: number, depth: number) => {
    const base = ang;
    for (let k = 0; k < steps; k++) {
      ang += (rnd() - 0.5) * 0.6 + (base - ang) * 0.08; // jagged but keeps a heading
      x += Math.cos(ang) * 1.2;
      y += Math.sin(ang) * 1.2;
      const fade = Math.min(1, k / 8, (steps - k) / 25);
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const px = Math.round(x) + ox;
          const py = Math.round(y) + oy;
          const d = Math.hypot(px - x, py - y);
          const w = Math.max(0, 1 - d / 1.1) * fade * depth;
          const i = wrap(py) * S + wrap(px);
          crack[i] = Math.max(crack[i], w);
        }
      }
      if (depth > 0.5 && rnd() < 0.012) walk(x, y, ang + (rnd() < 0.5 ? 1 : -1) * (0.5 + rnd() * 0.6), Math.floor(steps * 0.3 * rnd()) + 10, depth * 0.7);
    }
  };
  for (let s = 0; s < 9; s++) walk(rnd() * S, rnd() * S, rnd() * Math.PI * 2, Math.floor(S * (0.12 + rnd() * 0.3)), 0.6 + rnd() * 0.4);
  for (let i = 0; i < N; i++) height[i] -= crack[i] * 0.3;

  // --- compose ----------------------------------------------------------------------------------------
  // Colours in linear-ish 0..1 sRGB. Deep moss-teal pooled wash → chalky sage where thin; plaster and ochre beneath.
  const deepC = [0.085, 0.165, 0.135];
  const thinC = [0.2, 0.28, 0.235];
  const oliveC = [0.2, 0.23, 0.13];
  const plasterC = [0.34, 0.32, 0.27];
  const ochreC = [0.3, 0.25, 0.14];
  const alb = new Uint8ClampedArray(N * 4);
  const rough = new Uint8ClampedArray(N * 4);
  for (let i = 0; i < N; i++) {
    const p = clamp01(pigment[i]);
    const t = p * p * (3 - 2 * p);
    const o = olive[i] * 0.45 * (1 - t * 0.5);
    let r = thinC[0] + (deepC[0] - thinC[0]) * t;
    let g = thinC[1] + (deepC[1] - thinC[1]) * t;
    let b = thinC[2] + (deepC[2] - thinC[2]) * t;
    r += (oliveC[0] - r) * o;
    g += (oliveC[1] - g) * o;
    b += (oliveC[2] - b) * o;
    // Grain in the colour too, so it isn't a smooth airbrush.
    const gr = 0.94 + grain[i] * 0.12;
    r *= gr; g *= gr; b *= gr;
    const ch = bare[i];
    if (ch > 0) {
      const u = ochre[i];
      const cr = plasterC[0] + (ochreC[0] - plasterC[0]) * u;
      const cg = plasterC[1] + (ochreC[1] - plasterC[1]) * u;
      const cb = plasterC[2] + (ochreC[2] - plasterC[2]) * u;
      const k = ch * (0.55 + 0.25 * grain[i]);
      r += (cr - r) * k; g += (cg - g) * k; b += (cb - b) * k;
    }
    const cr = 1 - crack[i] * 0.6;
    r *= cr; g *= cr; b *= cr;
    alb[i * 4] = r * 255;
    alb[i * 4 + 1] = g * 255;
    alb[i * 4 + 2] = b * 255;
    alb[i * 4 + 3] = 255;
    // Matte chalk everywhere; trowel-burnished passes a touch smoother, bare plaster and cracks driest.
    const ro = 0.93 - polish[i] * 0.08 + (1 - t) * 0.04 + ch * 0.05 + crack[i] * 0.05 + (grain[i] - 0.5) * 0.05;
    rough[i * 4] = rough[i * 4 + 1] = rough[i * 4 + 2] = clamp01(ro) * 255;
    rough[i * 4 + 3] = 255;
  }

  // Normals from the relief (wrapping Sobel, so the tile stays seamless).
  const nrm = new Uint8ClampedArray(N * 4);
  const k = 2.2;
  const at = (x: number, y: number) => height[wrap(y) * S + wrap(x)];
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const gx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1);
      const gy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1);
      let nx = -gx * k;
      let ny = gy * k;
      const len = Math.hypot(nx, ny, 1);
      nx /= len; ny /= len;
      const i = (y * S + x) * 4;
      nrm[i] = (nx * 0.5 + 0.5) * 255;
      nrm[i + 1] = (ny * 0.5 + 0.5) * 255;
      nrm[i + 2] = (0.5 / len + 0.5) * 255;
      nrm[i + 3] = 255;
    }
  }

  const tex = (data: Uint8ClampedArray<ArrayBuffer>, srgb: boolean) => {
    const c = document.createElement('canvas');
    c.width = c.height = S;
    c.getContext('2d')!.putImageData(new ImageData(data, S, S), 0, 0);
    const t = new CanvasTexture(c);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.anisotropy = anisotropy;
    t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
    return t;
  };
  cached = { map: tex(alb, true), normalMap: tex(nrm, false), roughnessMap: tex(rough, false) };
  return cached;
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

/** Seamless fractal value noise in 0..1: `cells` lattice cells across the tile at the first octave. */
function fbm(S: number, cells: number, octaves: number, gain: number, rnd: () => number): Float32Array {
  const out = new Float32Array(S * S);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const c = Math.min(S, cells << o);
    const lat = new Float32Array(c * c);
    for (let i = 0; i < lat.length; i++) lat[i] = rnd();
    const step = c / S;
    for (let y = 0; y < S; y++) {
      const fy = y * step;
      const y0 = Math.floor(fy);
      let ty = fy - y0;
      ty = ty * ty * (3 - 2 * ty);
      const r0 = (y0 % c) * c;
      const r1 = ((y0 + 1) % c) * c;
      for (let x = 0; x < S; x++) {
        const fx = x * step;
        const x0 = Math.floor(fx);
        let tx = fx - x0;
        tx = tx * tx * (3 - 2 * tx);
        const x1 = (x0 + 1) % c;
        const xa = x0 % c;
        const a = lat[r0 + xa] + (lat[r0 + x1] - lat[r0 + xa]) * tx;
        const b = lat[r1 + xa] + (lat[r1 + x1] - lat[r1 + xa]) * tx;
        out[y * S + x] += (a + (b - a) * ty) * amp;
      }
    }
    total += amp;
    amp *= gain;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}
