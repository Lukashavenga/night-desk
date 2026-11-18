import {
  Box3, BufferAttribute, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, CylinderGeometry, DoubleSide, Group,
  IcosahedronGeometry, LatheGeometry, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, NoColorSpace, PlaneGeometry,
  Quaternion, RepeatWrapping, SphereGeometry, SRGBColorSpace, Vector2, Vector3, type Material,
} from 'three';

/**
 * Contact shadow for a round footprint: nearly black right under the edge (the gap where no light
 * reaches), gone a centimetre or so out. A generic soft blob reads as a hovering smudge.
 */
function contactDisc(r0: number, r1: number, opacity: number, sx = 1, sz = 1): Mesh {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d')!;
  const img = x.createImageData(S, S);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const r = Math.hypot((i + 0.5) / S - 0.5, (j + 0.5) / S - 0.5) * 2 * r1;
    const a = r <= r0 ? 1 : Math.max(0, 1 - (r - r0) / (r1 - r0)) ** 2.2;
    const k = (j * S + i) * 4;
    img.data[k] = img.data[k + 1] = img.data[k + 2] = Math.round(a * 255); // alphaMap reads green
    img.data[k + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const geo = new PlaneGeometry(r1 * 2 * sx, r1 * 2 * sz).rotateX(-Math.PI / 2);
  const m = new Mesh(geo, new MeshBasicMaterial({ color: '#000000', alphaMap: new CanvasTexture(c), transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.renderOrder = 1;
  m.name = 'contact_shadow';
  return m;
}

/*
 * The two collectibles on top of the CRT wall:
 *
 *  - knightFigure(): a painted metal tabletop knight (modelled in millimetres, scaled down on a root
 *    group) in plate armour with a great helm, a flowing two-layer cape, a spear with a swallowtail
 *    pennant and a heater shield with a painted coat of arms, on a textured base with a rock and
 *    static grass. The paint job is baked into vertex colours: base coat, a dark wash pooled in the
 *    recesses (curvature + point-cloud occlusion), zenithal shading and edge highlights.
 *  - vikingHelmet(): a riveted spangenhelm with a nasal guard, a bronze brow band with knotwork,
 *    a rolled leather lining at the rim and a pair of ridged cattle horns in bronze sockets. The steel
 *    is hammered, tarnished and spotted with rust; the horns grow from ivory to amber to a dark tip.
 *
 * The sculpting and paint helpers below mirror the ones in miniatures.ts (kept private there).
 */

// ---------------------------------------------------------------------------
// Shared helpers

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

function hash3(x: number, y: number, z: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in [0, 1]. */
function noise3(x: number, y: number, z: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number) => hash3(xi + dx, yi + dy, zi + dz);
  return l(
    l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v),
    l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v),
    w,
  );
}

/** Fractal noise, roughly in [-1, 1]. */
function fbm(x: number, y: number, z: number, oct = 3): number {
  let a = 0, amp = 1, sum = 0;
  for (let i = 0; i < oct; i++) {
    a += (noise3(x, y, z) * 2 - 1) * amp;
    sum += amp;
    amp *= 0.5;
    x *= 2.03; y *= 2.03; z *= 2.03;
  }
  return a / sum;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const gauss = (x: number, c: number, w: number) => Math.exp(-(((x - c) / w) ** 2));
const V = (x: number, y: number, z: number) => new Vector3(x, y, z);

function triCount(geo: BufferGeometry): number {
  return (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
}

function indexed(geo: BufferGeometry): BufferGeometry {
  if (!geo.index) {
    const n = geo.attributes.position.count;
    const idx = new Uint32Array(n);
    for (let i = 0; i < n; i++) idx[i] = i;
    geo.setIndex(new BufferAttribute(idx, 1));
  }
  return geo;
}

/** Canonical vertex per position: welds the seams three's primitives duplicate. */
function canon(geo: BufferGeometry): Int32Array {
  const p = geo.attributes.position;
  const map = new Map<string, number>();
  const ids = new Int32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const k = `${Math.round(p.getX(i) * 2000)},${Math.round(p.getY(i) * 2000)},${Math.round(p.getZ(i) * 2000)}`;
    let id = map.get(k);
    if (id === undefined) map.set(k, (id = i));
    ids[i] = id;
  }
  return ids;
}

/** Smooth, seam-free vertex normals (area weighted). */
function weldNormals(geo: BufferGeometry): BufferGeometry {
  indexed(geo);
  const ids = canon(geo);
  const p = geo.attributes.position;
  const idx = geo.index!.array;
  const acc = new Float32Array(p.count * 3);
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  for (let f = 0; f < idx.length; f += 3) {
    const i0 = idx[f], i1 = idx[f + 1], i2 = idx[f + 2];
    a.fromBufferAttribute(p, i0);
    b.fromBufferAttribute(p, i1).sub(a);
    c.fromBufferAttribute(p, i2).sub(a);
    b.cross(c);
    for (const i of [ids[i0], ids[i1], ids[i2]]) {
      acc[i * 3] += b.x; acc[i * 3 + 1] += b.y; acc[i * 3 + 2] += b.z;
    }
  }
  const n = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const k = ids[i] * 3;
    const l = Math.hypot(acc[k], acc[k + 1], acc[k + 2]) || 1;
    n[i * 3] = acc[k] / l; n[i * 3 + 1] = acc[k + 1] / l; n[i * 3 + 2] = acc[k + 2] / l;
  }
  geo.setAttribute('normal', new BufferAttribute(n, 3));
  return geo;
}

/** Bake a transform into a geometry. */
function place(geo: BufferGeometry, pos: Vector3, rot?: Quaternion, scale?: Vector3): BufferGeometry {
  return geo.applyMatrix4(new Matrix4().compose(pos, rot ?? new Quaternion(), scale ?? V(1, 1, 1)));
}

/** Per-vertex displacement along a function of position; normals recomputed. */
function deform(geo: BufferGeometry, fn: (p: Vector3, i: number) => void): BufferGeometry {
  const p = geo.attributes.position;
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    fn(v, i);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  return weldNormals(geo);
}

/** Cross-section offset (along the frame's N and B axes) at curve parameter t and angle a. */
type Section = (t: number, a: number) => [number, number];

interface SweepOpts {
  /** Reference for the frame's N axis: a fixed vector (parallel transported) or one per t (projected). */
  ref?: Vector3 | ((t: number, c: Vector3) => Vector3);
  /** Rounded end caps: 0 = open, otherwise the cap length as a fraction of the end radius. */
  caps?: [number, number];
  capSegs?: number;
  closed?: boolean;
}

/**
 * The sculpting workhorse: a surface swept along a smooth curve with an arbitrary, t-varying cross
 * section and rounded caps. Limbs, ears, noses, straps, blades, cords and tails are all sweeps.
 * Stores (t, a) per vertex in `userData.ta` for paint functions.
 */
function sweep(points: Vector3[], section: Section, segs: number, radial: number, opts: SweepOpts = {}): BufferGeometry {
  const closed = !!opts.closed;
  const curve = new CatmullRomCurve3(points, closed, 'centripetal');
  const caps = closed ? [0, 0] : (opts.caps ?? [1, 1]);
  const capSegs = opts.capSegs ?? 4;
  const C: Vector3[] = [], T: Vector3[] = [], N: Vector3[] = [], B: Vector3[] = [];
  const ringsN = closed ? segs : segs + 1;
  for (let i = 0; i < ringsN; i++) {
    const t = i / segs;
    C.push(curve.getPointAt(t));
    T.push(curve.getTangentAt(t).normalize());
  }
  const ref = opts.ref ?? V(0, 0, 1);
  let n = new Vector3();
  for (let i = 0; i < ringsN; i++) {
    const t = i / segs;
    if (typeof ref === 'function' || i === 0) {
      const r = typeof ref === 'function' ? ref(t, C[i]) : ref;
      n.copy(r).addScaledVector(T[i], -r.dot(T[i]));
      if (n.lengthSq() < 1e-10) n.set(T[i].y, -T[i].x, 0.3).addScaledVector(T[i], -n.dot(T[i]));
    } else {
      n.addScaledVector(T[i], -n.dot(T[i]));
    }
    n.normalize();
    N.push(n.clone());
    B.push(new Vector3().crossVectors(T[i], n));
  }
  const avgR = (t: number) => {
    let m = 0;
    for (let j = 0; j < 8; j++) {
      const [u, v] = section(t, (j / 8) * Math.PI * 2);
      m += Math.hypot(u, v);
    }
    return m / 8;
  };
  type Ring = { t: number; i: number; s: number; off: number };
  const rings: Ring[] = [];
  if (caps[0] > 0) {
    const r0 = avgR(0) * caps[0];
    for (let k = capSegs; k >= 1; k--) {
      const th = (k / capSegs) * Math.PI * 0.5;
      rings.push({ t: 0, i: 0, s: Math.cos(th), off: -r0 * Math.sin(th) });
    }
  }
  for (let i = 0; i < ringsN; i++) rings.push({ t: i / segs, i, s: 1, off: 0 });
  if (caps[1] > 0) {
    const r1 = avgR(1) * caps[1];
    for (let k = 1; k <= capSegs; k++) {
      const th = (k / capSegs) * Math.PI * 0.5;
      rings.push({ t: 1, i: segs, s: Math.cos(th), off: r1 * Math.sin(th) });
    }
  }
  const R = rings.length;
  const stride = radial + 1;
  const pos = new Float32Array(R * stride * 3);
  const ta = new Float32Array(R * stride * 2);
  for (let r = 0; r < R; r++) {
    const ring = rings[r];
    const c = C[ring.i], t = T[ring.i], nn = N[ring.i], bb = B[ring.i];
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const [u, v] = section(ring.t, a);
      const k = (r * stride + j) * 3;
      pos[k] = c.x + t.x * ring.off + (nn.x * u + bb.x * v) * ring.s;
      pos[k + 1] = c.y + t.y * ring.off + (nn.y * u + bb.y * v) * ring.s;
      pos[k + 2] = c.z + t.z * ring.off + (nn.z * u + bb.z * v) * ring.s;
      ta[(r * stride + j) * 2] = ring.t;
      ta[(r * stride + j) * 2 + 1] = a;
    }
  }
  const idx: number[] = [];
  const quads = closed ? R : R - 1;
  for (let r = 0; r < quads; r++) {
    const r2 = (r + 1) % R;
    for (let j = 0; j < radial; j++) {
      const a = r * stride + j, b = r * stride + j + 1, c = r2 * stride + j + 1, d = r2 * stride + j;
      idx.push(a, b, c, a, c, d);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.userData.ta = ta;
  return weldNormals(geo);
}

/** Concatenate geometries (position, normal, optional color/uv) into one indexed geometry. */
function merge(geos: BufferGeometry[], withColor: boolean, withUv = false): BufferGeometry {
  let nv = 0, ni = 0;
  for (const g of geos) {
    indexed(g);
    nv += g.attributes.position.count;
    ni += g.index!.count;
  }
  const pos = new Float32Array(nv * 3), nrm = new Float32Array(nv * 3);
  const col = withColor ? new Float32Array(nv * 3) : null;
  const uv = withUv ? new Float32Array(nv * 2) : null;
  const idx = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const g of geos) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array as Float32Array, ov * 3);
    nrm.set(g.attributes.normal.array as Float32Array, ov * 3);
    if (col) col.set(g.attributes.color.array as Float32Array, ov * 3);
    if (uv) uv.set(g.attributes.uv.array as Float32Array, ov * 2);
    const gi = g.index!.array;
    for (let i = 0; i < gi.length; i++) idx[oi + i] = gi[i] + ov;
    ov += n;
    oi += gi.length;
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new BufferAttribute(pos, 3));
  out.setAttribute('normal', new BufferAttribute(nrm, 3));
  if (col) out.setAttribute('color', new BufferAttribute(col, 3));
  if (uv) out.setAttribute('uv', new BufferAttribute(uv, 2));
  out.setIndex(new BufferAttribute(idx, 1));
  return out;
}

/**
 * Discrete mean curvature per vertex (1/mm): umbrella Laplacian along the normal, smoothed.
 * Negative = convex ridge (edge highlight), positive = concave recess (wash pools there).
 */
function curvature(geo: BufferGeometry, smoothPasses = 2): Float32Array {
  const ids = canon(geo);
  const p = geo.attributes.position, nrm = geo.attributes.normal;
  const idx = geo.index!.array;
  const n = p.count;
  const sx = new Float32Array(n), sy = new Float32Array(n), sz = new Float32Array(n), e2 = new Float32Array(n), cnt = new Float32Array(n);
  const edge = (u: number, v: number) => {
    const dx = p.getX(v) - p.getX(u), dy = p.getY(v) - p.getY(u), dz = p.getZ(v) - p.getZ(u);
    sx[u] += dx; sy[u] += dy; sz[u] += dz; e2[u] += dx * dx + dy * dy + dz * dz; cnt[u]++;
  };
  for (let f = 0; f < idx.length; f += 3) {
    const a = ids[idx[f]], b = ids[idx[f + 1]], c = ids[idx[f + 2]];
    if (a === b || b === c || a === c) continue;
    edge(a, b); edge(b, a); edge(b, c); edge(c, b); edge(a, c); edge(c, a);
  }
  let k = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (ids[i] !== i || !cnt[i]) continue;
    const d = (sx[i] * nrm.getX(i) + sy[i] * nrm.getY(i) + sz[i] * nrm.getZ(i)) / cnt[i];
    k[i] = (2 * d) / Math.max(1e-6, e2[i] / cnt[i]);
  }
  // Neighbour lists for smoothing (canonical ids only).
  const nb: number[][] = [];
  for (let f = 0; f < idx.length; f += 3) {
    const a = ids[idx[f]], b = ids[idx[f + 1]], c = ids[idx[f + 2]];
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      (nb[u] ??= []).push(v);
      (nb[v] ??= []).push(u);
    }
  }
  for (let s = 0; s < smoothPasses; s++) {
    const k2 = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      if (ids[i] !== i) continue;
      const l = nb[i];
      if (!l) { k2[i] = k[i]; continue; }
      let sum = k[i] * 2;
      for (const j of l) sum += k[j];
      k2[i] = sum / (l.length + 2);
    }
    k = k2;
  }
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = k[ids[i]];
  return out;
}

/** Area of the triangles around each vertex (a third each). */
function vertexAreas(geo: BufferGeometry): Float32Array {
  const p = geo.attributes.position;
  const idx = geo.index!.array;
  const out = new Float32Array(p.count);
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  for (let f = 0; f < idx.length; f += 3) {
    a.fromBufferAttribute(p, idx[f]);
    b.fromBufferAttribute(p, idx[f + 1]).sub(a);
    c.fromBufferAttribute(p, idx[f + 2]).sub(a);
    const ar = b.cross(c).length() / 6;
    out[idx[f]] += ar; out[idx[f + 1]] += ar; out[idx[f + 2]] += ar;
  }
  return out;
}

/**
 * Cheap ambient occlusion from a point cloud of every surface in the figure: each nearby surface
 * sample in front of a vertex's tangent plane shadows it by its solid angle. Catches the contact
 * creases where an arm meets the torso, under the chin, between toes and around feet on the ground.
 */
function occlusion(receivers: BufferGeometry[], occluders: BufferGeometry[], radius: number): Float32Array[] {
  const pts: number[] = [], areas: number[] = [];
  for (const g of occluders) {
    const p = g.attributes.position;
    const ar = vertexAreas(indexed(g));
    for (let i = 0; i < p.count; i++) {
      pts.push(p.getX(i), p.getY(i), p.getZ(i));
      areas.push(ar[i]);
    }
  }
  const cell = radius;
  const grid = new Map<number, number[]>();
  const key = (x: number, y: number, z: number) => ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512);
  for (let i = 0; i < areas.length; i++) {
    const k = key(Math.floor(pts[i * 3] / cell), Math.floor(pts[i * 3 + 1] / cell), Math.floor(pts[i * 3 + 2] / cell));
    let l = grid.get(k);
    if (!l) grid.set(k, (l = []));
    l.push(i);
  }
  const r2 = radius * radius;
  return receivers.map((g) => {
    const p = g.attributes.position, nrm = g.attributes.normal;
    const out = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const nx = nrm.getX(i), ny = nrm.getY(i), nz = nrm.getZ(i);
      // Start just off the surface so the vertex's own neighbourhood doesn't count.
      const ox = x + nx * radius * 0.06, oy = y + ny * radius * 0.06, oz = z + nz * radius * 0.06;
      const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell);
      let sum = 0;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        const l = grid.get(key(cx + dx, cy + dy, cz + dz));
        if (!l) continue;
        for (const j of l) {
          const qx = pts[j * 3] - ox, qy = pts[j * 3 + 1] - oy, qz = pts[j * 3 + 2] - oz;
          const d2 = qx * qx + qy * qy + qz * qz;
          if (d2 > r2 || d2 < 1e-8) continue;
          const d = Math.sqrt(d2);
          const h = (qx * nx + qy * ny + qz * nz) / d;
          if (h < 0.3) continue;
          const fall = 1 - d / radius;
          sum += (areas[j] * h * fall * fall) / (d2 + r2 * 0.05);
        }
      }
      out[i] = 1 - Math.exp(-sum * 0.22);
    }
    return out;
  });
}

// ---------------------------------------------------------------------------
// Miniature paint pipeline

type ColorFn = (p: Vector3, n: Vector3, i: number, ta: Float32Array | undefined) => Color;
interface Paint {
  /** Base coat (layered colour, may vary per vertex). */
  base: Color | ColorFn;
  /** Wash tint the recesses go towards. */
  shade: Color;
  /** Edge highlight colour. */
  hi: Color;
  wash?: number;
  edge?: number;
  /** Curvature (1/mm) at which edge highlights start / are full. */
  edgeAt?: [number, number];
}
type MiniMat = 'paint' | 'metal' | 'gloss';
interface Part { geo: BufferGeometry; paint: Paint; mat: MiniMat }

const col = (hex: string) => new Color(hex);

function bakePaint(parts: Part[], occluders: BufferGeometry[], aoRadius: number): void {
  const ao = occlusion(parts.map((p) => p.geo), [...parts.map((p) => p.geo), ...occluders], aoRadius);
  const pv = new Vector3(), nv = new Vector3();
  parts.forEach((part, pi) => {
    const g = part.geo;
    // High-pass curvature: ridges and creases relative to the part's overall roundness, so a small
    // pebble isn't all highlight and a big head isn't all base coat.
    const kRaw = curvature(g, 2), kWide = curvature(g, 12);
    const k = kRaw.map((v, i) => v - kWide[i]);
    const p = g.attributes.position, n = g.attributes.normal;
    const ta = g.userData.ta as Float32Array | undefined;
    const out = new Float32Array(p.count * 3);
    const { shade, hi } = part.paint;
    const wash = part.paint.wash ?? 1, edge = part.paint.edge ?? 1;
    const [e0, e1] = part.paint.edgeAt ?? [0.25, 1.2];
    const c = new Color();
    for (let i = 0; i < p.count; i++) {
      pv.fromBufferAttribute(p, i);
      nv.fromBufferAttribute(n, i);
      const base = part.paint.base;
      c.copy(typeof base === 'function' ? base(pv, nv, i, ta) : base);
      // Wash: pooled in concave recesses and occluded creases.
      const cav = smooth(0.05, 0.6, k[i]);
      const w = clamp01((cav * 0.8 + ao[pi][i] * 0.9) * wash);
      c.lerp(shade, w * 0.85);
      // Zenithal layering: upper surfaces lighter, undersides darker.
      const z = nv.y * 0.5 + 0.5;
      c.multiplyScalar(0.62 + 0.62 * z * z);
      // Edge highlight on ridges, favouring upward-facing edges like a painter's brush.
      const ridge = smooth(e0, e1, -k[i]) * (0.55 + 0.45 * clamp01(nv.y + 0.4)) * (1 - ao[pi][i]);
      c.lerp(hi, clamp01(ridge * edge));
      out[i * 3] = c.r; out[i * 3 + 1] = c.g; out[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new BufferAttribute(out, 3));
  });
}

// ---------------------------------------------------------------------------
// Canvas helpers

function ctx2d(w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c.getContext('2d', { willReadFrequently: true })!;
}

function canvasTex(c: CanvasRenderingContext2D, srgb: boolean, wrap = false): CanvasTexture {
  const t = new CanvasTexture(c.canvas);
  t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  t.anisotropy = 8;
  if (wrap) t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

/** Tangent-space normal map from a greyscale height canvas (wraps horizontally). */
function heightToNormal(h: CanvasRenderingContext2D, strength: number): CanvasTexture {
  const { width: w, height: hh } = h.canvas;
  const src = h.getImageData(0, 0, w, hh).data;
  const out = h.createImageData(w, hh);
  const at = (x: number, y: number) => src[(Math.min(hh - 1, Math.max(0, y)) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < hh; y++) {
    for (let x = 0; x < w; x++) {
      const nx = (at(x - 1, y) - at(x + 1, y)) * strength;
      const ny = (at(x, y + 1) - at(x, y - 1)) * strength;
      const l = Math.hypot(nx, ny, 1);
      const k = (y * w + x) * 4;
      out.data[k] = (nx / l * 0.5 + 0.5) * 255;
      out.data[k + 1] = (ny / l * 0.5 + 0.5) * 255;
      out.data[k + 2] = (1 / l * 0.5 + 0.5) * 255;
      out.data[k + 3] = 255;
    }
  }
  const c = ctx2d(w, hh);
  c.putImageData(out, 0, 0);
  const t = canvasTex(c, false);
  t.wrapS = RepeatWrapping;
  return t;
}

/** Soft radial blot, repeated across the horizontal seam so wrapped textures stay seamless. */
function blot(c: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, edge = 'rgba(0,0,0,0)'): void {
  const w = c.canvas.width;
  for (const dx of [-w, 0, w]) {
    const xx = x + dx;
    if (xx + r < 0 || xx - r > w) continue;
    const g = c.createRadialGradient(xx, y, 0, xx, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, edge);
    c.fillStyle = g;
    c.fillRect(xx - r, y - r, r * 2, r * 2);
  }
}

/** Fine per-pixel grain on a canvas (signed, in 0..255 units). */
function grain(c: CanvasRenderingContext2D, amp: number, seed: number): void {
  const { width: w, height: h } = c.canvas;
  const d = c.getImageData(0, 0, w, h);
  const r = rng(seed);
  for (let i = 0; i < w * h; i++) {
    const v = (r() - 0.5) * amp;
    d.data[i * 4] += v; d.data[i * 4 + 1] += v; d.data[i * 4 + 2] += v;
  }
  c.putImageData(d, 0, 0);
}

// ---------------------------------------------------------------------------
// Knight: shield heraldry

const SHIELD_W = 9, SHIELD_TOP = 11.5, SHIELD_BOT = -11.5, SHIELD_SHOULDER = 1.5;
/** Half width of the heater shield at height y (shield mm). */
function shieldHalfW(y: number): number {
  if (y >= SHIELD_SHOULDER) return SHIELD_W;
  const k = (SHIELD_SHOULDER - y) / (SHIELD_SHOULDER - SHIELD_BOT);
  return SHIELD_W * Math.sqrt(Math.max(0, 1 - k * k));
}

function star(c: CanvasRenderingContext2D, x: number, y: number, r: number, rot = -Math.PI / 2): void {
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = rot + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.42 : r;
    c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  c.closePath();
}

/** Painted coat of arms: azure, a chevron between three mullets or, in miniature-paint style. */
function heraldry(): CanvasTexture {
  const W = 512, H = 640;
  const c = ctx2d(W, H);
  const px = (x: number) => ((x + SHIELD_W) / (2 * SHIELD_W)) * W;
  const py = (y: number) => ((SHIELD_TOP - y) / (SHIELD_TOP - SHIELD_BOT)) * H;
  const r = rng(77);
  // Field: layered blue with brush-stroke variation.
  c.fillStyle = '#1d3a82';
  c.fillRect(0, 0, W, H);
  for (let i = 0; i < 160; i++) {
    c.strokeStyle = r() < 0.5 ? 'rgba(52,94,178,0.10)' : 'rgba(10,22,60,0.12)';
    c.lineWidth = 6 + r() * 16;
    const x = r() * W, y = r() * H, a = -0.5 + r() * 0.3;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + Math.cos(a) * 120, y + Math.sin(a) * 120);
    c.stroke();
  }
  // Zenithal: lighter towards the top, dark at the point.
  const z = c.createLinearGradient(0, 0, 0, H);
  z.addColorStop(0, 'rgba(120,160,230,0.28)');
  z.addColorStop(0.45, 'rgba(0,0,0,0)');
  z.addColorStop(1, 'rgba(0,4,20,0.45)');
  c.fillStyle = z;
  c.fillRect(0, 0, W, H);

  // Gold charges with black lining, a graded gold base coat and sharp top-edge highlights.
  const goldFill = (y0: number, y1: number) => {
    const g = c.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, '#f2cf6a');
    g.addColorStop(0.5, '#c8962e');
    g.addColorStop(1, '#7a5214');
    return g;
  };
  const chev = () => {
    const ax = W / 2, ay = py(3.2), t = 74, bx = W + 30, by = py(-8.5);
    c.beginPath();
    c.moveTo(-30, by);
    c.lineTo(ax, ay);
    c.lineTo(bx, by);
    c.lineTo(bx, by + t);
    c.lineTo(ax, ay + t);
    c.lineTo(-30, by + t);
    c.closePath();
  };
  const charges: [number, number, number][] = [[px(-4.6), py(7.6), 52], [px(4.6), py(7.6), 52], [W / 2, py(-5.8), 46]];
  // Black lining (slightly larger shapes underneath).
  c.save();
  c.lineJoin = 'round';
  c.strokeStyle = '#0b0a08';
  c.lineWidth = 9;
  chev();
  c.stroke();
  for (const [x, y, rr] of charges) { star(c, x, y, rr); c.stroke(); }
  c.restore();
  c.fillStyle = goldFill(py(3.2), py(-11));
  chev();
  c.fill();
  for (const [x, y, rr] of charges) { c.fillStyle = goldFill(y - rr, y + rr); star(c, x, y, rr); c.fill(); }
  // Highlights along the upper edges.
  c.strokeStyle = 'rgba(255,244,190,0.85)';
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(0, py(-8.5) + 4);
  c.lineTo(W / 2, py(3.2) + 4);
  c.lineTo(W, py(-8.5) + 4);
  c.stroke();
  for (const [x, y, rr] of charges) {
    c.beginPath();
    c.moveTo(x - rr * 0.32, y - rr * 0.35);
    c.lineTo(x, y - rr * 0.9);
    c.lineTo(x + rr * 0.32, y - rr * 0.35);
    c.stroke();
  }
  // Pooled wash and glaze towards the rim.
  const edgeShade = c.createRadialGradient(W / 2, H * 0.35, H * 0.25, W / 2, H * 0.4, H * 0.75);
  edgeShade.addColorStop(0, 'rgba(0,0,0,0)');
  edgeShade.addColorStop(1, 'rgba(4,6,16,0.55)');
  c.fillStyle = edgeShade;
  c.fillRect(0, 0, W, H);
  // Wear: chips along the outline showing bare metal, a few scratches.
  for (let i = 0; i < 26; i++) {
    const y = SHIELD_BOT + r() * (SHIELD_TOP - SHIELD_BOT);
    const side = r() < 0.5 ? -1 : 1;
    const x = side * (shieldHalfW(y) - 0.25 - r() * 0.35);
    const cx = px(x), cy = r() < 0.2 ? py(SHIELD_TOP - 0.3) : py(y);
    const s = 2 + r() * 5;
    c.fillStyle = 'rgba(20,16,12,0.8)';
    c.beginPath();
    c.ellipse(cx, cy, s * 1.3, s, r() * 3, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = 'rgba(190,190,186,0.8)';
    c.beginPath();
    c.ellipse(cx, cy, s * 0.8, s * 0.55, r() * 3, 0, Math.PI * 2);
    c.fill();
  }
  for (let i = 0; i < 14; i++) {
    c.strokeStyle = `rgba(200,200,210,${0.15 + r() * 0.25})`;
    c.lineWidth = 0.8 + r();
    const x = r() * W, y = r() * H;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + (r() - 0.5) * 60, y + (r() - 0.3) * 40);
    c.stroke();
  }
  grain(c, 10, 5);
  return canvasTex(c, true);
}

// ---------------------------------------------------------------------------
// Knight

/** Smooth piecewise interpolation through (t, value) keys. */
function keys(t: number, k: [number, number][]): number {
  if (t <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) {
    if (t <= k[i][0]) {
      const [t0, v0] = k[i - 1], [t1, v1] = k[i];
      const u = (t - t0) / (t1 - t0);
      return v0 + (v1 - v0) * u * u * (3 - 2 * u);
    }
  }
  return k[k.length - 1][1];
}
const fract = (x: number) => x - Math.floor(x);
/** Overlapping plate lames: each band flares slightly at its lower edge. */
const lames = (x: number) => {
  const f = fract(x);
  return f * smooth(1, 0.9, f);
};
/** Superellipse-ish section for straps, plates and blades. */
const spow = (x: number, e: number) => Math.sign(x) * Math.abs(x) ** e;

/** A (u, v) grid surface with welded, smooth normals (a seam that meets itself closes). */
function gridSurface(nu: number, nv: number, at: (u: number, v: number) => Vector3): BufferGeometry {
  const pos: number[] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const p = at(i / nu, j / nv);
    pos.push(p.x, p.y, p.z);
  }
  const idx: number[] = [];
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 2, d = a + nu + 1;
    idx.push(a, b, c, a, c, d);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  return weldNormals(g);
}

/** Flip a geometry's winding when its normal at vertex `i` points against `dir`. */
function orient(g: BufferGeometry, i: number, dir: Vector3): BufferGeometry {
  const n = g.attributes.normal;
  if (n.getX(i) * dir.x + n.getY(i) * dir.y + n.getZ(i) * dir.z < 0) {
    const a = g.index!.array as Uint32Array | Uint16Array;
    for (let f = 0; f < a.length; f += 3) { const t = a[f + 1]; a[f + 1] = a[f + 2]; a[f + 2] = t; }
    weldNormals(g);
  }
  return g;
}

/** A painted metal knight miniature with a spear, pennant, heater shield and cape. */
export function knightFigure(): Group {
  const parts: Part[] = [];
  const occ: BufferGeometry[] = [];
  const add = (geo: BufferGeometry, paint: Paint, mat: MiniMat | 'cloth' = 'paint') => {
    parts.push({ geo, paint, mat: mat as MiniMat });
    return geo;
  };

  // --- Palette (base, wash, highlight).
  const steelCol = col('#7d8187');
  const steel: Paint = { base: steelCol, shade: col('#0c0d10'), hi: col('#f4f7fa'), wash: 1.15, edge: 1.35, edgeAt: [0.12, 0.7] };
  const brass: Paint = { base: col('#b0832e'), shade: col('#2a1704'), hi: col('#fff1bc'), wash: 1.1, edge: 1.2, edgeAt: [0.12, 0.7] };
  const red = col('#8e1820'), redDeep = col('#5a0c14');
  const capeOut: Paint = {
    base: (p) => new Color().copy(red).lerp(redDeep, clamp01(0.5 + fbm(p.x * 0.18, p.y * 0.12, p.z * 0.18) * 0.9)),
    shade: col('#1e0207'), hi: col('#e8705e'), wash: 1.3, edge: 1.1, edgeAt: [0.1, 0.6],
  };
  const capeIn: Paint = { base: col('#4a0a12'), shade: col('#120106'), hi: col('#a83a3c'), wash: 1.1, edgeAt: [0.1, 0.6] };
  const leather: Paint = { base: col('#4a2b16'), shade: col('#120804'), hi: col('#b07a4e'), edgeAt: [0.15, 0.9] };
  const woodCol = col('#6a4122'), woodDark = col('#3e220e');
  const wood: Paint = {
    base: (p) => new Color().copy(woodCol).lerp(woodDark, clamp01(0.5 + 0.8 * fbm(p.x * 2, p.y * 0.08, p.z * 2))),
    shade: col('#1a0d05'), hi: col('#c79a68'), wash: 0.8,
  };

  // --- Base: bevelled rim, textured earth, a rock and pebbles.
  const top = 4.0;
  const rim = new LatheGeometry([
    [0, 0], [21.4, 0], [21.9, 0.25], [22.0, 0.6], [20.9, 3.35], [20.65, 3.75], [20.3, 3.97], [19.95, top], [0, top],
  ].map(([x, y]) => new Vector2(x, y)), 64);
  add(weldNormals(rim), { base: col('#121110'), shade: col('#050505'), hi: col('#55524c'), wash: 0.4, edgeAt: [0.1, 0.6], edge: 0.8 });
  const rockC = V(10.5, top, -9.5);
  const groundH = (x: number, z: number) => {
    const r = Math.hypot(x, z);
    const fall = smooth(20, 17.5, r);
    const mound = 0.9 * gauss(Math.hypot(x - rockC.x, z - rockC.z), 0, 7);
    return top + fall * (0.4 + 0.35 * fbm(x * 0.18 + 3, 1, z * 0.18) + 0.1 * fbm(x * 1.3, 7, z * 1.3) + mound);
  };
  {
    const rings = 16, segsA = 64;
    const pos: number[] = [0, groundH(0, 0), 0];
    const idx: number[] = [];
    for (let i = 1; i <= rings; i++) {
      const r = (i / rings) * 20.0;
      for (let j = 0; j < segsA; j++) {
        const a = (j / segsA) * Math.PI * 2 + (i % 2) * (Math.PI / segsA);
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        pos.push(x, groundH(x, z), z);
      }
    }
    for (let j = 0; j < segsA; j++) idx.push(0, 1 + ((j + 1) % segsA), 1 + j);
    for (let i = 1; i < rings; i++) {
      const a0 = 1 + (i - 1) * segsA, a1 = 1 + i * segsA;
      for (let j = 0; j < segsA; j++) {
        const j1 = (j + 1) % segsA;
        if (i % 2) idx.push(a0 + j, a0 + j1, a1 + j1, a0 + j, a1 + j1, a1 + j);
        else idx.push(a0 + j, a0 + j1, a1 + j, a0 + j1, a1 + j1, a1 + j);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setIndex(idx);
    weldNormals(g);
    if (g.attributes.normal.getY(0) < 0) {
      const a = g.index!.array as Uint32Array | Uint16Array;
      for (let f = 0; f < a.length; f += 3) { const t = a[f + 1]; a[f + 1] = a[f + 2]; a[f + 2] = t; }
      weldNormals(g);
    }
    const earth = col('#5b4630'), dry = col('#8a7352');
    add(g, {
      base: (p) => new Color().copy(earth).lerp(dry, clamp01(0.5 + fbm(p.x * 0.5, 3, p.z * 0.5) * 1.2)),
      shade: col('#170f07'), hi: col('#d2bc90'), wash: 1.2, edge: 1.4, edgeAt: [0.05, 0.4],
    });
  }
  const rockPaint: Paint = { base: (p) => new Color('#6c6a64').lerp(col('#4c4a46'), clamp01(0.5 + fbm(p.x * 0.6, p.y * 0.6, p.z * 0.6))), shade: col('#141414'), hi: col('#d6d3ca'), wash: 1.2, edge: 1.4, edgeAt: [0.08, 0.5] };
  const rockGeo = (c: Vector3, rad: number, sq: number, seed: number) => {
    const g = indexed(new IcosahedronGeometry(rad, 3));
    deform(g, (p) => {
      const n = p.clone().normalize();
      const k = 1 + 0.28 * fbm(n.x * 1.6 + seed, n.y * 1.6, n.z * 1.6) + 0.1 * fbm(n.x * 5, n.y * 5 + seed, n.z * 5);
      p.multiplyScalar(k);
      // Facets: pull towards a few cleavage planes.
      p.y *= sq;
      if (p.y < -rad * 0.2) p.y = -rad * 0.2 + (p.y + rad * 0.2) * 0.15;
      p.add(c);
    });
    return g;
  };
  add(rockGeo(V(rockC.x, top + 0.9, rockC.z), 5.2, 0.72, 1.3), rockPaint);
  add(rockGeo(V(14.5, top + 0.4, -3.8), 1.6, 0.7, 4.1), rockPaint);
  add(rockGeo(V(-13.5, top + 0.4, 7.5), 1.2, 0.75, 7.7), rockPaint);

  const y0 = 4.75; // sole height

  // --- Legs and sabatons.
  for (const s of [-1, 1]) {
    const pts = [V(s * 4.0, y0 + 29, -0.2), V(s * 4.1, y0 + 25.5, 0.1), V(s * 4.35, y0 + 20, 0.6), V(s * 4.6, y0 + 14.5, 1.0), V(s * 4.85, y0 + 9.5, 0.4), V(s * 5.0, y0 + 4.5, 0.2), V(s * 5.0, y0 + 2.4, 0.1)];
    const rT = (t: number) => keys(t, [[0, 3.3], [0.12, 3.5], [0.45, 2.8], [0.55, 2.65], [0.68, 2.75], [0.85, 2.3], [1, 1.9]]);
    add(sweep(pts, (t, a) => {
      let r = rT(t);
      const front = Math.max(0, Math.cos(a));
      r += 1.05 * gauss(t, 0.555, 0.045) * (0.35 + 0.65 * front ** 2); // poleyn
      r += 0.35 * gauss(t, 0.555, 0.07) * Math.max(0, -Math.sin(a) * s) ** 2; // fan plate on the outside
      r -= 0.22 * gauss(t, 0.47, 0.01) + 0.22 * gauss(t, 0.64, 0.01) + 0.2 * gauss(t, 0.1, 0.01);
      if (t > 0.15 && t < 0.45) r += 0.16 * lames((t - 0.15) * 14);
      if (t > 0.68) r *= 1 + 0.05 * front; // greave ridge
      return [Math.cos(a) * r * (1 + 0.04 * front), Math.sin(a) * r];
    }, 56, 28, { caps: [1, 1] }), steel, 'metal');
    // Sabaton: toe-pointed, laminated.
    const foot = [V(s * 5.0, y0 + 1.7, -2.6), V(s * 5.1, y0 + 2.0, 0.6), V(s * 5.35, y0 + 1.6, 4.0), V(s * 5.6, y0 + 0.9, 7.3)];
    add(sweep(foot, (t, a) => {
      const hu = keys(t, [[0, 2.0], [0.3, 2.45], [0.7, 1.55], [1, 0.75]]);
      const hv = keys(t, [[0, 2.0], [0.35, 2.2], [0.8, 1.6], [1, 0.8]]);
      const l = t > 0.3 && t < 0.86 ? 0.08 * lames((t - 0.3) * 9) : 0;
      let u = Math.cos(a) * hu * (1 + l);
      if (u < 0) u *= 0.9;
      return [u, Math.sin(a) * hv * (1 + l)];
    }, 36, 22, { ref: V(0, 1, 0), caps: [0.8, 0.6] }), steel, 'metal');
  }

  // --- Torso: breastplate with a keel, plackart line and laminated fauld.
  const torsoPts = [V(0, y0 + 24, 0.2), V(0, y0 + 30, 0.3), V(0, y0 + 36, 0.5), V(0, y0 + 42, 0.2), V(0, y0 + 47, -0.4)];
  const tY = (t: number) => 24 + 23 * t;
  add(sweep(torsoPts, (t, a) => {
    const y = tY(t);
    let rz = keys(y, [[24, 4.4], [29, 4.8], [33, 3.95], [39.5, 5.4], [44, 5.1], [47, 3.3]]);
    let rx = keys(y, [[24, 6.0], [29, 6.4], [33, 5.25], [39.5, 7.5], [44, 7.8], [47, 5.0]]);
    const front = Math.max(0, Math.cos(a));
    if (y > 33.5) rz *= 1 + 0.09 * front ** 8 * smooth(33.5, 37, y); // keel
    if (Math.cos(a) < 0) rz *= 0.9;
    if (y < 33) {
      const l = 0.07 * lames((33 - y) / 2.1);
      rz *= 1 + l; rx *= 1 + l;
    }
    const dip = 0.22 * gauss(y, 36.3, 0.22) * front + 0.15 * gauss(y, 33.2, 0.25);
    return [Math.cos(a) * (rz - dip), Math.sin(a) * (rx - dip)];
  }, 64, 48, { caps: [1, 1] }), steel, 'metal');
  // Belt with a brass buckle.
  {
    const loop: Vector3[] = [];
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      loop.push(V(Math.sin(a) * 5.95, y0 + 32.7 - 0.5 * Math.cos(a), Math.cos(a) * (Math.cos(a) > 0 ? 4.55 : 4.0)));
    }
    add(sweep(loop, (_t, a) => [spow(Math.cos(a), 0.4) * 0.35, spow(Math.sin(a), 0.4) * 0.75], 84, 10, { closed: true, ref: (_t, c) => V(c.x, 0, c.z).normalize() }), leather);
    const bk = [V(-1.0, y0 + 31.6, 4.95), V(1.0, y0 + 31.6, 4.95), V(1.0, y0 + 33.0, 4.95), V(-1.0, y0 + 33.0, 4.95)];
    add(sweep(bk, (_t, a) => [Math.cos(a) * 0.32, Math.sin(a) * 0.32], 24, 8, { closed: true, ref: V(0, 0, 1) }), brass, 'metal');
  }
  // Surcoat: azure with a gold hem, fitted over the breastplate and split at the front below the belt.
  {
    const cz = (y: number) => keys(y, [[24, 0.2], [30, 0.3], [36, 0.5], [42, 0.2], [47, -0.4]]);
    const azure = col('#1d3a80'), azDark = col('#132a60'), gold = col('#c09032');
    const hem = (y: number, a: number, yBot: number, split: number) =>
      y < yBot + 0.9 || (split > 0 && Math.min(Math.abs(a - split), Math.abs(a - (Math.PI * 2 - split))) < 0.09);
    const chestAt = (u: number, v: number) => {
      const a = u * Math.PI * 2, y = 32.2 + 12.0 * (1 - v);
      let rz = keys(y, [[32, 3.95], [33, 3.95], [39.5, 5.4], [44, 5.1], [47, 3.3]]) + 0.38;
      const rx = keys(y, [[32, 5.25], [33, 5.25], [39.5, 7.5], [44, 7.8], [47, 5.0]]) + 0.38;
      if (Math.cos(a) < 0) rz *= 0.92;
      rz *= 1 + 0.05 * Math.max(0, Math.cos(a)) ** 8 * smooth(33.5, 37, y);
      return V(Math.sin(a) * rx, y0 + y, cz(y) + Math.cos(a) * rz);
    };
    const chest = gridSurface(64, 20, chestAt);
    orient(chest, 10 * 65, V(0, 0, 1));
    add(chest, {
      base: (p) => (p.y - y0 > 43.4 ? gold : new Color().copy(azure).lerp(azDark, clamp01(0.5 + fbm(p.x * 0.3, p.y * 0.3, p.z * 0.3)))),
      shade: col('#060c22'), hi: col('#8fb0f0'), wash: 1.2, edgeAt: [0.1, 0.6],
    }, 'cloth' as MiniMat);
    const split = 0.26;
    const skirtAt = (u: number, v: number) => {
      const a = split + u * (Math.PI * 2 - 2 * split), y = 33.4 - 13.6 * v;
      const rx = keys(y, [[19.8, 9.0], [26, 8.4], [30, 7.5], [33.4, 5.65]]);
      const rz = keys(y, [[19.8, 6.0], [26, 5.4], [30, 5.0], [33.4, 4.35]]);
      const fold = 1 + (0.035 + 0.05 * v) * Math.sin(a * 7 + 0.5) + 0.03 * v * Math.sin(a * 13);
      const yy = y + 0.5 * v * v * Math.sin(a * 7 + 0.5);
      return V(Math.sin(a) * rx * fold + 0.6 * v * v, y0 + yy, cz(y) + Math.cos(a) * rz * fold * (Math.cos(a) < 0 ? 0.95 : 1));
    };
    const skirt = gridSurface(72, 16, skirtAt);
    orient(skirt, 8 * 73 + 36, V(0, 0, -1));
    add(skirt, {
      base: (p) => {
        const y = p.y - y0, a = Math.atan2(p.x, p.z - cz(y)), aa = a < 0 ? a + Math.PI * 2 : a;
        return hem(y, aa, 19.8, split) ? gold : new Color().copy(azure).lerp(azDark, clamp01(0.5 + fbm(p.x * 0.3, p.y * 0.3, p.z * 0.3)));
      },
      shade: col('#060c22'), hi: col('#8fb0f0'), wash: 1.3, edgeAt: [0.1, 0.6],
    }, 'cloth' as MiniMat);
  }
  // Gorget.
  add(sweep([V(0, y0 + 45.2, -0.3), V(0, y0 + 47.2, -0.1), V(0, y0 + 49.4, 0.1)], (t, a) => {
    const r = keys(t, [[0, 5.0], [0.5, 4.4], [1, 3.8]]) * (1 + 0.05 * lames(t * 3));
    return [Math.cos(a) * r * 1.05, Math.sin(a) * r];
  }, 16, 40, { caps: [0, 0] }), steel, 'metal');

  // --- Pauldrons: stepped spherical shells over each shoulder.
  for (const s of [-1, 1]) {
    const c = V(s * 7.4, y0 + 44.6, -0.3);
    const dir = V(s, 0.85, 0).normalize();
    const g = indexed(new SphereGeometry(4.7, 32, 18, 0, Math.PI * 2, 0, 1.55));
    deform(g, (p) => {
      const th = Math.acos(Math.min(1, p.y / p.length()));
      const k = 1 + 0.06 * (th > 0.8 ? lames((th - 0.8) / 0.2) : 0) - 0.05 * gauss(th, 0.55, 0.03);
      p.multiplyScalar(k);
      p.z *= 0.9;
      p.applyQuaternion(new Quaternion().setFromUnitVectors(V(0, 1, 0), dir)).add(c);
    });
    add(g, steel, 'metal');
  }

  // --- Arms. Right (−x) grips the spear, left (+x) carries the shield.
  const spearX = -9.6, spearZ = 6.6;
  const armPaths: Record<number, Vector3[]> = {
    [-1]: [V(-7.4, y0 + 45.5, -0.4), V(-8.4, y0 + 42.5, -0.1), V(-9.4, y0 + 38.6, 0.4), V(-9.9, y0 + 36.2, 1.4), V(-9.9, y0 + 33.8, 3.6), V(spearX, y0 + 31.8, spearZ - 1.4)],
    [1]: [V(7.4, y0 + 45.5, -0.4), V(8.5, y0 + 42.5, -0.1), V(9.8, y0 + 38.8, 0.4), V(10.5, y0 + 36.4, 1.5), V(9.6, y0 + 34.6, 4.0), V(7.6, y0 + 33.2, 6.6)],
  };
  for (const s of [-1, 1]) {
    add(sweep(armPaths[s], (t, a) => {
      let r = keys(t, [[0, 2.5], [0.4, 2.3], [0.5, 2.15], [0.8, 1.95], [0.92, 1.7], [1, 1.75]]);
      r += 0.75 * gauss(t, 0.5, 0.06) * Math.max(0.2, -Math.cos(a)); // couter on the elbow's outside
      if (t < 0.36) r += 0.14 * lames(t * 11);
      r += 0.45 * gauss(t, 0.93, 0.035); // gauntlet cuff
      return [Math.cos(a) * r, Math.sin(a) * r];
    }, 48, 24, { ref: V(0, 0, 1), caps: [0, 0.6] }), steel, 'metal');
  }
  // Right gauntlet wrapped around the spear shaft.
  {
    const g = indexed(new IcosahedronGeometry(2.15, 3));
    deform(g, (p) => {
      p.set(p.x * 1.05, p.y * 1.25, p.z * 1.1);
      p.x += 0.25 * Math.sin(p.y * 2.6) * Math.max(0, p.z) / 2; // knuckles
      p.add(V(spearX + 0.1, y0 + 31.0, spearZ + 0.05));
    });
    add(g, steel, 'metal');
  }

  // --- Great helm with a visor slit, a brass cross and crown band, and a red horsehair crest.
  const hy0 = 48.4;
  const slitT = (55.2 - hy0) / 10.2, crownT = (58.0 - hy0) / 10.2;
  add(sweep([V(0, y0 + hy0, 0.5), V(0, y0 + hy0 + 3.4, 0.6), V(0, y0 + hy0 + 6.8, 0.55), V(0, y0 + hy0 + 10.2, 0.3)], (t, a) => {
    let rz = keys(t, [[0, 5.25], [0.3, 4.95], [0.62, 5.0], [1, 4.35]]);
    let rx = keys(t, [[0, 4.7], [0.3, 4.4], [0.62, 4.45], [1, 3.75]]);
    const front = Math.max(0, Math.cos(a));
    rz *= 1 + 0.1 * front ** 12 * (1 - smooth(0.8, 1, t));
    let d = -0.62 * gauss(t, slitT, 0.025) * smooth(0.25, 0.45, front);
    d += 0.18 * gauss(t, slitT + 0.065, 0.022) * smooth(0.2, 0.5, front);
    d += 0.16 * gauss(t, crownT, 0.022);
    d -= 0.1 * gauss(t, 0.06, 0.02);
    return [Math.cos(a) * (rz + d), Math.sin(a) * (rx + d)];
  }, 56, 56, { caps: [0, 0.5], capSegs: 6 }), {
    base: (p) => {
      const y = p.y - y0;
      if (Math.abs(y - 55.2) < 0.42 && p.z > 1.6) return col('#060606');
      if (Math.abs(y - 58.0) < 0.32) return col('#b0832e');
      if (Math.abs(p.x) < 0.62 && p.z > 3.4 && y < 54.6 && y > hy0 + 0.6) return col('#b0832e');
      return steelCol;
    },
    shade: col('#0c0d10'), hi: col('#f4f7fa'), wash: 1.2, edge: 1.35, edgeAt: [0.12, 0.7],
  }, 'metal');
  add(sweep([V(0, y0 + 58.9, 0.9), V(0, y0 + 61.6, -0.6), V(0, y0 + 61.9, -3.4), V(0, y0 + 60.4, -6.2), V(0.6, y0 + 57.6, -7.6)], (t, a) => {
    const w = keys(t, [[0, 0.75], [0.3, 0.95], [1, 0.4]]);
    const h = keys(t, [[0, 1.2], [0.3, 1.7], [0.85, 1.1], [1, 0.45]]);
    const strands = 1 + 0.08 * Math.sin(a * 11 + t * 6);
    return [Math.cos(a) * h * strands, Math.sin(a) * w * strands];
  }, 40, 22, { ref: V(0, 1, 0), caps: [0.5, 0.7] }), { ...capeOut, base: col('#9a1a22'), wash: 1.5 }, 'paint');

  // --- Spear: ash shaft, socketed leaf blade and a swallowtail pennant.
  const shaftTop = y0 + 92;
  {
    const yb = groundH(spearX, spearZ) - 0.3;
    const g = indexed(new CylinderGeometry(0.72, 0.8, shaftTop - yb, 10, 40));
    g.translate(spearX, (shaftTop + yb) / 2, spearZ);
    add(weldNormals(g), wood);
    add(sweep([V(spearX, yb - 0.2, spearZ), V(spearX, yb + 1.6, spearZ)], (t, a) => [Math.cos(a) * (0.95 - 0.1 * t), Math.sin(a) * (0.95 - 0.1 * t)], 4, 12, { caps: [0.4, 0.2] }), steel, 'metal');
    // Leather grip binding above the hand.
    add(sweep([V(spearX, y0 + 33.2, spearZ), V(spearX, y0 + 36.6, spearZ)], (t, a) => {
      const r = 0.92 + 0.1 * Math.abs(Math.sin(t * Math.PI * 7 + a * 0.16));
      return [Math.cos(a) * r, Math.sin(a) * r];
    }, 28, 12, { caps: [0.3, 0.3] }), leather);
    const st = shaftTop - 3.2;
    add(sweep([V(spearX, st, spearZ), V(spearX, shaftTop + 0.8, spearZ)], (t, a) => {
      const r = 1.05 - 0.25 * t + 0.18 * gauss(t, 0.12, 0.06) + 0.12 * gauss(t, 0.9, 0.06);
      return [Math.cos(a) * r, Math.sin(a) * r];
    }, 16, 14, { caps: [0.3, 0] }), steel, 'metal');
    add(sweep([V(spearX, shaftTop + 0.4, spearZ), V(spearX, shaftTop + 6.5, spearZ), V(spearX, shaftTop + 13.5, spearZ)], (t, a) => {
      const w = 0.25 + 2.7 * (t < 0.32 ? Math.sin((t / 0.32) * Math.PI * 0.5) : (1 - (t - 0.32) / 0.68) ** 0.9);
      const c = Math.cos(a), s2 = Math.sin(a);
      const rib = 1 + 1.2 * Math.exp(-(s2 * s2) / 0.02);
      return [c * (0.16 + 0.12 * w) * rib, spow(s2, 0.9) * w];
    }, 40, 24, { caps: [0, 0.2] }), steel, 'metal');
  }
  {
    // Two halves so the swallowtail notch has clean edges: each tail narrows towards its point.
    const NU = 28, NH = 5;
    const yA = shaftTop - 7.5, len = 15.5;
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    const notch = (u: number) => (u > 0.66 ? 0.48 * ((u - 0.66) / 0.34) ** 1.1 : 0);
    for (const half of [0, 1]) {
      const o = pos.length / 3;
      for (let j = 0; j <= NH; j++) {
        for (let i = 0; i <= NU; i++) {
          const u = i / NU, k = j / NH, n = notch(u);
          const v = half ? 0.5 + n + k * (0.5 - n) : k * (0.5 - n);
          const h = 8.0 * (1 - 0.3 * u);
          pos.push(spearX + 0.4 + u * len, yA + (v - 0.5) * h - 1.4 * u * u - 0.4 * Math.sin(u * 5) * u, spearZ - 1.8 * u + 1.25 * Math.sin(u * 7.2 - 0.5) * u ** 0.8 + 0.3 * Math.sin(v * 3 + u * 4) * u);
          uv.push(u, v);
        }
      }
      for (let j = 0; j < NH; j++) for (let i = 0; i < NU; i++) {
        const a0 = o + j * (NU + 1) + i, b0 = a0 + 1, c0 = a0 + NU + 2, d0 = a0 + NU + 1;
        idx.push(a0, b0, c0, a0, c0, d0);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setIndex(idx);
    weldNormals(g);
    const azure = col('#1e3c86'), or = col('#c8962e');
    add(g, {
      base: (_p, _n, i) => {
        const u = uv[i * 2], v = uv[i * 2 + 1];
        if (u < 0.32 && Math.hypot((u - 0.15) * 1.9, v - 0.5) < 0.17) return or; // a roundel on the hoist
        return v > 0.5 ? azure : or;
      },
      shade: col('#0a0a14'), hi: col('#f0e2b8'), wash: 1.1, edge: 0.6,
    }, 'cloth' as MiniMat);
  }

  // --- Cape: outer red and inner lining, falling from the shoulders with folds and a breeze.
  {
    const NU = 30, NV = 40;
    const capeAt = (u: number, v: number) => {
      const yt = y0 + 46.4 - 0.8 * u * u;
      const zt = -4.9 + 3.9 * u ** 4;
      const yb = y0 + 7.6;
      const fold = Math.sin(u * 10.2 + 0.7 + v * 1.4);
      const y = yt + (yb - yt) * v + 0.9 * fold * v * v;
      const x = u * (7.3 + 6.2 * v ** 1.15) + 2.8 * v * v;
      const hang = -6.1 - 2.4 * v - 1.0 * (1 - u * u) * v;
      const z = zt + (hang - zt) * smooth(0, 0.3, v) + (0.2 + 1.55 * v) * fold * smooth(0.04, 0.4, v) + 2.4 * u ** 4 * smooth(0.1, 0.7, v);
      return V(x, y, z);
    };
    const build = (flip: boolean) => {
      const pos: number[] = [];
      for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
        const p = capeAt((i / NU) * 2 - 1, j / NV);
        pos.push(p.x, p.y, p.z);
      }
      const idx: number[] = [];
      for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
        const a = j * (NU + 1) + i, b = a + 1, c = a + NU + 2, d = a + NU + 1;
        if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d);
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
      g.setIndex(idx);
      weldNormals(g);
      return g;
    };
    let outer = build(false);
    // Outer normals should face away from the body (−z at the middle of the back).
    const mid = Math.round(NV / 2) * (NU + 1) + Math.round(NU / 2);
    const flipOuter = outer.attributes.normal.getZ(mid) > 0;
    if (flipOuter) outer = build(true);
    const inner = build(!flipOuter);
    const on = outer.attributes.normal, ip = inner.attributes.position;
    for (let i = 0; i < ip.count; i++) ip.setXYZ(i, ip.getX(i) - on.getX(i) * 0.38, ip.getY(i) - on.getY(i) * 0.38, ip.getZ(i) - on.getZ(i) * 0.38);
    weldNormals(inner);
    add(outer, capeOut, 'cloth' as MiniMat);
    add(inner, capeIn, 'cloth' as MiniMat);
  }

  // --- Heater shield on the left arm.
  const shieldGroup = new Group();
  {
    const NX = 24, NY = 32, thick = 1.0;
    const bulge = (x: number) => 1.25 * (1 - (x / SHIELD_W) ** 2);
    const face = new BufferGeometry(), back = new BufferGeometry();
    const fp: number[] = [], bp: number[] = [], fuv: number[] = [];
    for (let j = 0; j <= NY; j++) {
      const y = SHIELD_TOP - (j / NY) * (SHIELD_TOP - SHIELD_BOT);
      const hw = shieldHalfW(y);
      for (let i = 0; i <= NX; i++) {
        const x = ((i / NX) * 2 - 1) * hw;
        fp.push(x, y, bulge(x));
        bp.push(x, y, bulge(x) - thick);
        fuv.push((x + SHIELD_W) / (2 * SHIELD_W), (y - SHIELD_BOT) / (SHIELD_TOP - SHIELD_BOT));
      }
    }
    const fi: number[] = [], bi: number[] = [];
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const a = j * (NX + 1) + i, b = a + 1, c = a + NX + 2, d = a + NX + 1;
      fi.push(a, d, c, a, c, b);
      bi.push(a, b, c, a, c, d);
    }
    face.setAttribute('position', new BufferAttribute(new Float32Array(fp), 3));
    face.setAttribute('uv', new BufferAttribute(new Float32Array(fuv), 2));
    face.setIndex(fi);
    face.computeVertexNormals();
    if (face.attributes.normal.getZ(Math.round(NY / 2) * (NX + 1) + NX / 2) < 0) {
      face.setIndex(fi.map((_, k) => fi[k - (k % 3) + [0, 2, 1][k % 3]]));
      face.computeVertexNormals();
    }
    back.setAttribute('position', new BufferAttribute(new Float32Array(bp), 3));
    back.setIndex(bi);
    weldNormals(back);
    if (back.attributes.normal.getZ(Math.round(NY / 2) * (NX + 1) + NX / 2) > 0) {
      back.setIndex(bi.map((_, k) => bi[k - (k % 3) + [0, 2, 1][k % 3]]));
      weldNormals(back);
    }
    const S0 = V(6.0, y0 + 30.2, 9.4);
    const qs = new Quaternion().setFromAxisAngle(V(0, 1, 0), 0.32).multiply(new Quaternion().setFromAxisAngle(V(1, 0, 0), -0.1));
    const faceMesh = new Mesh(face, new MeshPhysicalMaterial({ map: heraldry(), roughness: 0.58, specularIntensity: 0.45, sheen: 0.15, sheenColor: '#ffffff', sheenRoughness: 0.7 }));
    faceMesh.castShadow = true;
    faceMesh.receiveShadow = true;
    shieldGroup.add(faceMesh);
    shieldGroup.position.copy(S0);
    shieldGroup.quaternion.copy(qs);
    occ.push(place(face.clone(), S0, qs));
    // Painted wooden back and an iron rim binding the edge.
    add(place(back, S0, qs), { base: col('#5a3a1e'), shade: col('#160b04'), hi: col('#a77a4c'), wash: 1 });
    const outline: Vector3[] = [];
    const n = 64;
    for (let i = 0; i < n; i++) {
      // Walk the outline: top edge, right side, point, left side.
      const k = i / n;
      let x: number, y: number;
      if (k < 0.2) { x = -SHIELD_W + (k / 0.2) * 2 * SHIELD_W; y = SHIELD_TOP; }
      else if (k < 0.6) { y = SHIELD_TOP - ((k - 0.2) / 0.4) * (SHIELD_TOP - SHIELD_BOT); x = shieldHalfW(y); }
      else { y = SHIELD_BOT + ((k - 0.6) / 0.4) * (SHIELD_TOP - SHIELD_BOT); x = -shieldHalfW(y); }
      outline.push(V(x, y, bulge(x) - thick / 2).applyQuaternion(qs).add(S0));
    }
    const nz = V(0, 0, 1).applyQuaternion(qs);
    add(sweep(outline, (_t, a) => [Math.cos(a) * 0.72, Math.sin(a) * 0.55], 160, 10, { closed: true, ref: nz }), { ...steel, base: col('#5d6166') }, 'metal');
    // Rivets along the rim.
    for (let i = 0; i < 9; i++) {
      const y = SHIELD_TOP - 0.9 - (i / 8) * 18;
      for (const sd of i === 8 ? [0] : [-1, 1]) {
        const x = sd * (shieldHalfW(y) - 1.1);
        const rv = new SphereGeometry(0.34, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2);
        add(weldNormals(place(rv, V(x, y, bulge(x)).applyQuaternion(qs).add(S0), qs)), brass, 'metal');
      }
    }
  }

  // --- Paint, then merge per material.
  bakePaint(parts, occ, 2.2);
  const paintMat = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.68, specularIntensity: 0.36, sheen: 0.2, sheenRoughness: 0.75, sheenColor: '#ffffff' });
  const metalMat = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.55, specularIntensity: 0.8, side: DoubleSide });
  const clothMat = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.78, specularIntensity: 0.3, sheen: 0.35, sheenRoughness: 0.6, sheenColor: '#ffd8c8', side: DoubleSide });
  const mats: Record<string, Material> = { paint: paintMat, metal: metalMat, gloss: paintMat, cloth: clothMat };
  const root = new Group();
  root.scale.setScalar(0.00136);
  let tris = 0;
  for (const k of ['paint', 'metal', 'cloth']) {
    const geos = parts.filter((p) => (p.mat as string) === k).map((p) => p.geo);
    if (!geos.length) continue;
    const g = merge(geos, true);
    const m = new Mesh(g, mats[k]);
    m.castShadow = true;
    m.receiveShadow = true;
    tris += triCount(g);
    root.add(m);
  }
  root.add(shieldGroup);
  tris += triCount((shieldGroup.children[0] as Mesh).geometry);

  // Static grass tufts and loose flock.
  {
    const pos: number[] = [], cols: number[] = [];
    const root0 = col('#2f3a12'), midC = col('#7a8a2a'), tipC = col('#d6cc78');
    const gr = rng(41);
    const blade = (x: number, z: number, h: number, lean: Vector3, w: number) => {
      const y = groundH(x, z) - 0.05;
      const side = V(-lean.z, 0, lean.x).normalize().multiplyScalar(w);
      const p0 = V(x, y, z), p1 = V(x + lean.x * h * 0.45, y + h * 0.55, z + lean.z * h * 0.45), p2 = V(x + lean.x * h * 1.1, y + h * 0.92, z + lean.z * h * 1.1);
      const a = p0.clone().add(side), b = p0.clone().sub(side), c = p1.clone().addScaledVector(side, 0.6), d = p1.clone().addScaledVector(side, -0.6);
      const k = 0.85 + gr() * 0.3;
      const c0 = root0.clone().multiplyScalar(k), c1 = midC.clone().multiplyScalar(k), c2 = tipC.clone().multiplyScalar(k);
      const push = (v: Vector3, cc: Color) => { pos.push(v.x, v.y, v.z); cols.push(cc.r, cc.g, cc.b); };
      push(a, c0); push(b, c0); push(c, c1);
      push(b, c0); push(d, c1); push(c, c1);
      push(c, c1); push(d, c1); push(p2, c2);
    };
    const tufts: [number, number, number][] = [[-14.5, 4.5, 3.6], [15.5, 3.0, 3.2], [6.0, -13.5, 3.0], [-6.5, -12.0, 2.8], [15.2, -9.5, 2.6], [-1.0, 13.5, 2.4], [-13.0, -6.0, 3.0]];
    for (const [tx, tz, hh] of tufts) {
      for (let i = 0; i < 34; i++) {
        const a = gr() * Math.PI * 2, d = Math.sqrt(gr()) * 1.1;
        const lean = V(Math.cos(a), 0, Math.sin(a)).multiplyScalar(0.25 + d * 0.5);
        blade(tx + Math.cos(a) * d, tz + Math.sin(a) * d, hh * (0.6 + gr() * 0.5), lean, 0.1);
      }
    }
    for (let i = 0; i < 220; i++) {
      const a = gr() * Math.PI * 2, d = Math.sqrt(gr()) * 19;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (Math.hypot(x - rockC.x, z - rockC.z) < 4.6) continue;
      const la = gr() * Math.PI * 2;
      blade(x, z, 0.6 + gr() * 0.9, V(Math.cos(la), 0, Math.sin(la)).multiplyScalar(0.6), 0.07);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(cols), 3));
    g.computeVertexNormals();
    const nn = g.attributes.normal;
    for (let i = 0; i < nn.count; i++) nn.setXYZ(i, nn.getX(i) * 0.4, 1, nn.getZ(i) * 0.4);
    const grass = new Mesh(g, new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.85, side: DoubleSide, specularIntensity: 0.2 }));
    grass.receiveShadow = true;
    tris += triCount(g);
    root.add(grass);
  }

  const g = new Group();
  // Base rim radius is 22 units x 0.00136 = 3 cm.
  const shadow = contactDisc(0.0295, 0.042, 0.85);
  shadow.position.y = 0.0012;
  g.add(root, shadow);
  g.name = 'knight_figure';
  g.userData.triangles = Math.round(tris);
  return g;
}

// ---------------------------------------------------------------------------
// Viking helmet

const HR = 0.072; // dome radius at the rim (m)
const HY0 = 0.004; // dome rim height above the brow band's lower edge
/** Dome profile at elevation phi (0 = rim, π/2 = apex): a slightly peaked spangenhelm. */
function domeAt(phi: number): [number, number] {
  return [HR * Math.cos(phi), HY0 + HR * 1.03 * Math.sin(phi) + 0.008 * (phi / (Math.PI / 2)) ** 6];
}
function domePoint(phi: number, az: number, lift = 0): Vector3 {
  const [r, y] = domeAt(phi);
  const n = domeNormal(phi, az);
  return V(Math.sin(az) * r, y, Math.cos(az) * r).addScaledVector(n, lift);
}
function domeNormal(phi: number, az: number): Vector3 {
  const e = 1e-3;
  const [r0, y0] = domeAt(Math.max(0, phi - e)), [r1, y1] = domeAt(Math.min(Math.PI / 2, phi + e));
  const dr = r1 - r0, dy = y1 - y0;
  // Outward normal of the profile curve (dr, dy) rotated by −90°.
  const nr = dy, ny = -dr;
  const l = Math.hypot(nr, ny) || 1;
  return V(Math.sin(az) * nr / l, ny / l, Math.cos(az) * nr / l);
}

/** Hammered, tarnished steel with rust freckles: albedo, ORM (G rough, B metal) and normal. */
function domeTextures(): { map: CanvasTexture; orm: CanvasTexture; normal: CanvasTexture } {
  const W = 1024, H = 512;
  const a = ctx2d(W, H), o = ctx2d(W, H), h = ctx2d(W, H);
  const r = rng(91);
  a.fillStyle = '#8a8e93';
  a.fillRect(0, 0, W, H);
  o.fillStyle = 'rgb(255,124,196)';
  o.fillRect(0, 0, W, H);
  h.fillStyle = 'rgb(128,128,128)';
  h.fillRect(0, 0, W, H);
  // Large-scale mottling of the steel.
  for (let i = 0; i < 260; i++) {
    const tone = r() < 0.5 ? 'rgba(88,92,98,0.16)' : 'rgba(140,144,150,0.12)';
    blot(a, r() * W, r() * H, 20 + r() * 80, tone);
  }
  // Hammer dimples.
  for (let i = 0; i < 2400; i++) {
    const x = r() * W, y = r() * H, rad = 4 + r() * 9;
    blot(h, x, y, rad, 'rgba(70,70,70,0.55)', 'rgba(128,128,128,0)');
    if (r() < 0.25) blot(a, x, y, rad, 'rgba(160,164,170,0.10)');
  }
  // Tarnish: darker and browner towards the rim (canvas bottom) and in patches.
  const tg = a.createLinearGradient(0, H, 0, H * 0.45);
  tg.addColorStop(0, 'rgba(62,54,44,0.55)');
  tg.addColorStop(1, 'rgba(62,54,44,0)');
  a.fillStyle = tg;
  a.fillRect(0, 0, W, H);
  const tgo = o.createLinearGradient(0, H, 0, H * 0.5);
  tgo.addColorStop(0, 'rgba(255,175,200,0.7)');
  tgo.addColorStop(1, 'rgba(255,175,200,0)');
  o.fillStyle = tgo;
  o.fillRect(0, 0, W, H);
  for (let i = 0; i < 50; i++) {
    const x = r() * W, y = H * (0.3 + r() * 0.7), rad = 18 + r() * 60;
    blot(a, x, y, rad, 'rgba(70,62,50,0.32)');
    blot(o, x, y, rad, 'rgba(255,165,205,0.5)', 'rgba(255,165,205,0)');
  }
  // Rust: freckles clustered at the band seams (u = 0, ¼, ½, ¾), under the brow band and at random.
  const rust = (cx: number, cy: number, spread: number, n: number) => {
    for (let k = 0; k < n; k++) {
      const x = cx + (r() - 0.5) * spread * 2, y = cy + (r() - 0.5) * spread;
      const rad = 1 + r() * 4.5;
      const c = r() < 0.5 ? 'rgba(126,62,24,0.75)' : 'rgba(78,36,14,0.8)';
      blot(a, x, y, rad, c);
      blot(o, x, y, rad, 'rgba(255,235,30,0.9)', 'rgba(255,235,30,0)');
      blot(h, x, y, rad * 0.8, 'rgba(160,160,160,0.6)', 'rgba(128,128,128,0)');
      // Streak running down towards the rim.
      if (r() < 0.12) {
        const g = a.createLinearGradient(0, y, 0, y + 30 + r() * 50);
        g.addColorStop(0, 'rgba(110,52,20,0.35)');
        g.addColorStop(1, 'rgba(110,52,20,0)');
        a.fillStyle = g;
        a.fillRect(x - 1.2, y, 2.4, 80);
      }
    }
  };
  for (const u of [0, 0.25, 0.5, 0.75]) for (let k = 0; k < 6; k++) rust(u * W + (r() - 0.5) * 30, H * (0.35 + r() * 0.6), 18, 14);
  for (let k = 0; k < 40; k++) rust(r() * W, H * (0.88 + r() * 0.1), 14, 6);
  for (let k = 0; k < 18; k++) rust(r() * W, r() * H, 10, 5);
  // Scratches: brighter, polished lines.
  for (let i = 0; i < 90; i++) {
    const x = r() * W, y = r() * H, len = 10 + r() * 50, ang = r() * Math.PI;
    for (const [c, col2] of [[a, `rgba(205,210,215,${0.2 + r() * 0.35})`], [o, 'rgba(255,60,255,0.6)']] as const) {
      c.strokeStyle = col2;
      c.lineWidth = 0.6 + r() * 0.8;
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo(x + Math.cos(ang) * len * 0.5 + (r() - 0.5) * 6, y + Math.sin(ang) * len * 0.5, x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      c.stroke();
    }
  }
  grain(a, 10, 3);
  grain(h, 14, 4);
  const map = canvasTex(a, true, true), orm = canvasTex(o, false, true);
  return { map, orm, normal: heightToNormal(h, 2.2) };
}

/** Tileable steel/bronze grain for the bands, nasal and sockets. */
function plainGrain(base: string, light: string, dark: string, seed: number): { map: CanvasTexture; bump: CanvasTexture } {
  const S = 256;
  const a = ctx2d(S, S), h = ctx2d(S, S);
  const r = rng(seed);
  a.fillStyle = base;
  a.fillRect(0, 0, S, S);
  h.fillStyle = 'rgb(128,128,128)';
  h.fillRect(0, 0, S, S);
  for (let i = 0; i < 90; i++) blot(a, r() * S, r() * S, 8 + r() * 30, r() < 0.5 ? light : dark);
  for (let i = 0; i < 260; i++) blot(h, r() * S, r() * S, 3 + r() * 6, 'rgba(80,80,80,0.5)', 'rgba(128,128,128,0)');
  for (let i = 0; i < 30; i++) {
    a.strokeStyle = 'rgba(210,210,210,0.25)';
    a.lineWidth = 0.7;
    const x = r() * S, y = r() * S;
    a.beginPath();
    a.moveTo(x, y);
    a.lineTo(x + (r() - 0.5) * 40, y + (r() - 0.5) * 40);
    a.stroke();
  }
  grain(a, 12, seed + 1);
  return { map: canvasTex(a, true, true), bump: canvasTex(h, false, true) };
}

/** Norse interlace for the brow band: a two-strand plait between beaded borders. */
function knotworkTextures(): { map: CanvasTexture; orm: CanvasTexture; normal: CanvasTexture } {
  const W = 2048, H = 96;
  const a = ctx2d(W, H), o = ctx2d(W, H), h = ctx2d(W, H);
  const r = rng(13);
  // Recess: dark bronze with verdigris in the corners.
  a.fillStyle = '#3c2914';
  a.fillRect(0, 0, W, H);
  o.fillStyle = 'rgb(255,190,150)';
  o.fillRect(0, 0, W, H);
  h.fillStyle = 'rgb(40,40,40)';
  h.fillRect(0, 0, W, H);
  for (let i = 0; i < 500; i++) {
    const x = r() * W, y = 14 + r() * (H - 28);
    blot(a, x, y, 2 + r() * 5, r() < 0.6 ? 'rgba(76,128,104,0.55)' : 'rgba(30,20,10,0.6)');
  }
  // Raised borders with beads.
  const border = (y0: number, y1: number) => {
    for (const [c, fill] of [[a, '#a87838'], [h, 'rgb(230,230,230)'], [o, 'rgb(255,80,255)']] as const) {
      c.fillStyle = fill;
      c.fillRect(0, y0, W, y1 - y0);
    }
    const g = a.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, 'rgba(255,226,150,0.55)');
    g.addColorStop(1, 'rgba(40,24,8,0.45)');
    a.fillStyle = g;
    a.fillRect(0, y0, W, y1 - y0);
  };
  border(0, 9);
  border(H - 9, H);
  const beads = 160;
  for (let i = 0; i < beads; i++) {
    const x = ((i + 0.5) / beads) * W;
    for (const y of [12.5, H - 12.5]) {
      blot(h, x, y, 4.2, 'rgba(255,255,255,1)', 'rgba(255,255,255,0)');
      blot(a, x - 0.8, y - 0.8, 3.6, 'rgba(214,170,96,1)', 'rgba(168,120,56,0)');
      blot(o, x, y, 3.5, 'rgba(255,80,255,1)', 'rgba(255,80,255,0)');
    }
  }
  // Plait.
  const P = W / 30, mid = H / 2, A = 19;
  const strandY = (sgn: number, x: number) => mid + sgn * A * Math.sin((2 * Math.PI * x) / P);
  const stroke = (sgn: number, x0: number, x1: number) => {
    const path = (c: CanvasRenderingContext2D) => {
      c.beginPath();
      for (let x = x0; x <= x1; x += 2) {
        if (x === x0) c.moveTo(x, strandY(sgn, x)); else c.lineTo(x, strandY(sgn, x));
      }
    };
    for (const c of [a, h, o]) { c.lineCap = 'butt'; c.lineJoin = 'round'; }
    // Gap / undercut outline.
    path(h); h.strokeStyle = 'rgb(20,20,20)'; h.lineWidth = 17; h.stroke();
    path(a); a.strokeStyle = '#1e1307'; a.lineWidth = 17; a.stroke();
    path(o); o.strokeStyle = 'rgb(255,200,120)'; o.lineWidth = 17; o.stroke();
    // Strand body.
    path(h); h.strokeStyle = 'rgb(225,225,225)'; h.lineWidth = 11; h.stroke();
    path(h); h.strokeStyle = 'rgb(255,255,255)'; h.lineWidth = 5; h.stroke();
    path(a); a.strokeStyle = '#a8763a'; a.lineWidth = 11; a.stroke();
    path(a); a.strokeStyle = 'rgba(236,196,120,0.75)'; a.lineWidth = 3; a.stroke();
    path(o); o.strokeStyle = 'rgb(255,78,255)'; o.lineWidth = 11; o.stroke();
  };
  stroke(1, -P, W + P);
  stroke(-1, -P, W + P);
  for (let k = -1; k <= 60; k += 2) {
    const xc = (k * P) / 2;
    stroke(1, xc - P / 5, xc + P / 5);
  }
  for (let k = 0; k < 60; k++) {
    const x = (k * P) / 2 + P / 4;
    blot(h, x, mid, 4.5, 'rgba(255,255,255,1)', 'rgba(255,255,255,0)');
    blot(a, x - 0.6, mid - 0.6, 3.8, 'rgba(220,176,104,1)', 'rgba(168,118,58,0)');
  }
  // Wear: polished high points, dark grime ground into the plait.
  for (let i = 0; i < 300; i++) blot(a, r() * W, r() * H, 3 + r() * 10, 'rgba(24,14,6,0.22)');
  grain(a, 12, 15);
  const map = canvasTex(a, true, true), orm = canvasTex(o, false, true);
  const normal = heightToNormal(h, 3.2);
  return { map, orm, normal };
}

function leatherTexture(): CanvasTexture {
  const W = 1024, H = 64;
  const a = ctx2d(W, H);
  const r = rng(29);
  a.fillStyle = '#4e2c15';
  a.fillRect(0, 0, W, H);
  for (let i = 0; i < 500; i++) blot(a, r() * W, r() * H, 2 + r() * 8, r() < 0.5 ? 'rgba(110,66,34,0.35)' : 'rgba(24,12,4,0.35)');
  // Saddle stitches along the rolled edge.
  for (let x = 0; x < W; x += 9) {
    a.strokeStyle = 'rgba(30,16,6,0.9)';
    a.lineWidth = 2.6;
    a.beginPath(); a.moveTo(x + 1, 21); a.lineTo(x + 6, 19); a.stroke();
    a.strokeStyle = 'rgba(214,188,140,0.85)';
    a.lineWidth = 1.4;
    a.beginPath(); a.moveTo(x + 1, 20.5); a.lineTo(x + 6, 18.5); a.stroke();
  }
  // Rubbed, darker edge.
  const g = a.createLinearGradient(0, 24, 0, 40);
  g.addColorStop(0, 'rgba(14,6,2,0)');
  g.addColorStop(0.5, 'rgba(14,6,2,0.4)');
  g.addColorStop(1, 'rgba(14,6,2,0)');
  a.fillStyle = g;
  a.fillRect(0, 0, W, H);
  grain(a, 16, 30);
  return canvasTex(a, true, true);
}

/** Longitudinal keratin fibres for the horns (x along the horn, y around it). */
function hornFibre(): CanvasTexture {
  const W = 512, H = 128;
  const a = ctx2d(W, H);
  const r = rng(57);
  a.fillStyle = 'rgb(236,236,236)';
  a.fillRect(0, 0, W, H);
  for (let i = 0; i < 700; i++) {
    const y = r() * H, x = r() * W, len = 40 + r() * 260;
    const v = Math.round(190 + r() * 65);
    a.strokeStyle = `rgba(${v},${v},${v},${0.25 + r() * 0.4})`;
    a.lineWidth = 0.6 + r() * 1.6;
    for (const dy of [-H, 0, H]) for (const dx of [-W, 0, W]) {
      a.beginPath();
      a.moveTo(x + dx, y + dy);
      a.bezierCurveTo(x + dx + len * 0.33, y + dy + (r() - 0.5) * 2, x + dx + len * 0.66, y + dy + (r() - 0.5) * 2, x + dx + len, y + dy + (r() - 0.5) * 3);
      a.stroke();
    }
  }
  const t = canvasTex(a, true, true);
  return t;
}

/** A curved, ridged cattle horn: growth rings near the base, fibres, oval-to-round section. */
function hornGeo(side: 1 | -1): BufferGeometry {
  const base = domePoint(0.47, side * Math.PI / 2);
  const n = domeNormal(0.47, side * Math.PI / 2);
  const out = V(side, 0, 0), up = V(0, 1, 0), fwd = V(0, 0, 1);
  const sc = 0.88;
  const at = (o: number, u: number, f: number) => base.clone().addScaledVector(out, o * sc).addScaledVector(up, u * sc).addScaledVector(fwd, f * sc);
  const pts = [
    base.clone().addScaledVector(n, -0.008),
    base.clone().addScaledVector(n, 0.004),
    at(0.024, 0.008, 0.003),
    at(0.045, 0.024, 0.009),
    at(0.061, 0.05, 0.016),
    at(0.068, 0.081, 0.021),
    at(0.063, 0.109, 0.019),
    at(0.051, 0.13, 0.011),
    at(0.037, 0.142, 0.001),
  ];
  const curve = new CatmullRomCurve3(pts, false, 'centripetal');
  const segs = 110, radial = 40;
  const r0 = 0.0142;
  const rad = (t: number) => r0 * (1 - t) ** 0.82 + 0.0006;
  // Parallel-transported frame.
  const C: Vector3[] = [], T: Vector3[] = [], N: Vector3[] = [], B: Vector3[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    C.push(curve.getPointAt(t));
    T.push(curve.getTangentAt(t).normalize());
  }
  let nn = V(0, 1, 0).addScaledVector(T[0], -T[0].y).normalize();
  for (let i = 0; i <= segs; i++) {
    nn.addScaledVector(T[i], -nn.dot(T[i])).normalize();
    N.push(nn.clone());
    B.push(new Vector3().crossVectors(T[i], nn));
  }
  const len = curve.getLength();
  const pos: number[] = [], uv: number[] = [], colr: number[] = [];
  const ivory = col('#ece0c4'), cream = col('#e0c290'), amber = col('#c4843c'), brown = col('#6a3a18'), dark = col('#2a180c'), tip = col('#140c07');
  const ramp = (t: number) => {
    const stops: [number, Color][] = [[0, ivory], [0.3, cream], [0.55, amber], [0.76, brown], [0.9, dark], [1, tip]];
    for (let i = 1; i < stops.length; i++) {
      if (t <= stops[i][0]) return stops[i - 1][1].clone().lerp(stops[i][1], (t - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]));
    }
    return tip.clone();
  };
  const seed = side > 0 ? 3.1 : 8.7;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const r = rad(t);
      // Growth rings: stacked-cone ridges near the base, fading towards the tip, gently wavy.
      // Growth rings: irregular stacked-cone ridges near the base (each ring its own height and tilt),
      // fading out towards the smooth, polished tip.
      const phase = 19 * t ** 0.9 + 0.22 * Math.sin(a + seed) + 0.35 * fbm(t * 3, seed, Math.cos(a) * 0.7);
      const ring = Math.floor(phase), f = fract(phase);
      const ringH = 0.55 + 0.9 * hash3(ring, side + 5, 11);
      const ringAmp = (0.11 * (1 - smooth(0.08, 0.55, t)) + 0.008) * r * ringH;
      let d = ringAmp * (1 - f) ** 2.4 * smooth(0, 0.12, f);
      // Fluting along the length.
      d += 0.016 * r * Math.sin(a * 7 + t * 5 + seed) * (1 - 0.7 * t);
      const oval = 0.84 + 0.16 * smooth(0, 0.55, t);
      const u = Math.cos(a) * (r + d), v = Math.sin(a) * (r + d) * oval;
      const p = C[i].clone().addScaledVector(N[i], u).addScaledVector(B[i], v);
      pos.push(p.x, p.y, p.z);
      uv.push((t * len) / 0.06, j / radial);
      // Colour: streaky ivory → amber → dark tip; dirt in the ring grooves; grime at the socket.
      const streak = fbm(Math.cos(a) * 1.4 + seed, Math.sin(a) * 1.4, t * 3.5);
      const c = ramp(clamp01(t + 0.11 * streak + 0.04 * Math.sin(a * 3 + seed)));
      const groove = ringAmp > 0.002 * r ? smooth(0.55, 1, f) * (1 - smooth(0.1, 0.55, t)) : 0;
      c.multiplyScalar(1 - 0.16 * groove - 0.25 * (1 - smooth(0.02, 0.12, t)));
      colr.push(c.r, c.g, c.b);
    }
  }
  const stride = radial + 1;
  const idx: number[] = [];
  for (let i = 0; i < segs; i++) for (let j = 0; j < radial; j++) {
    const a0 = i * stride + j, b0 = a0 + 1, c0 = a0 + stride + 1, d0 = a0 + stride;
    idx.push(a0, d0, c0, a0, c0, b0);
  }
  // Tip cap.
  const tipI = pos.length / 3;
  const tp = C[segs].clone().addScaledVector(T[segs], 0.0012);
  pos.push(tp.x, tp.y, tp.z);
  uv.push(len / 0.06, 0.5);
  colr.push(tip.r, tip.g, tip.b);
  for (let j = 0; j < radial; j++) idx.push(segs * stride + j, tipI, segs * stride + j + 1);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('color', new BufferAttribute(new Float32Array(colr), 3));
  g.setIndex(idx);
  weldNormals(g);
  // Winding check: normals should point away from the centre line.
  const k = Math.round(segs * 0.4) * stride;
  const nrm = g.attributes.normal;
  const outward = V(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]).sub(C[Math.round(segs * 0.4)]);
  if (outward.dot(V(nrm.getX(k), nrm.getY(k), nrm.getZ(k))) < 0) {
    const ia = g.index!.array as Uint32Array | Uint16Array;
    for (let f = 0; f < ia.length; f += 3) { const tt = ia[f + 1]; ia[f + 1] = ia[f + 2]; ia[f + 2] = tt; }
    weldNormals(g);
  }
  g.userData.curve = curve;
  g.userData.rad = rad;
  return g;
}

/** Sweep with uv = (t·uScale, a/2π) for textured straps. */
function sweepUv(points: Vector3[], section: Section, segs: number, radial: number, opts: SweepOpts, uScale: number): BufferGeometry {
  const g = sweep(points, section, segs, radial, opts);
  const ta = g.userData.ta as Float32Array;
  const n = g.attributes.position.count;
  const uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { uv[i * 2] = ta[i * 2] * uScale; uv[i * 2 + 1] = ta[i * 2 + 1] / (Math.PI * 2); }
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  return g;
}

/** A horned viking helmet resting on a CRT. */
export function vikingHelmet(): Group {
  const inner = new Group();
  const add = (geo: BufferGeometry, mat: Material, shadow = true) => {
    const m = new Mesh(geo, mat);
    m.castShadow = shadow;
    m.receiveShadow = true;
    inner.add(m);
    return m;
  };

  // --- Materials.
  const dome = domeTextures();
  const steel = new MeshPhysicalMaterial({
    map: dome.map, roughnessMap: dome.orm, metalnessMap: dome.orm, roughness: 1, metalness: 1,
    normalMap: dome.normal, normalScale: new Vector2(0.8, 0.8),
  });
  const sg = plainGrain('#666a70', 'rgba(140,144,150,0.15)', 'rgba(60,52,44,0.22)', 61);
  const strapSteel = new MeshPhysicalMaterial({ map: sg.map, bumpMap: sg.bump, bumpScale: 1.5, color: '#d6d6d6', roughness: 0.4, metalness: 0.92 });
  const bg = plainGrain('#94672e', 'rgba(200,150,80,0.18)', 'rgba(60,40,16,0.25)', 71);
  const bronze = new MeshPhysicalMaterial({ map: bg.map, bumpMap: bg.bump, bumpScale: 1.5, roughness: 0.38, metalness: 1 });
  const kn = knotworkTextures();
  const band = new MeshPhysicalMaterial({ map: kn.map, roughnessMap: kn.orm, metalnessMap: kn.orm, roughness: 1, metalness: 1, normalMap: kn.normal, normalScale: new Vector2(0.9, 0.9) });
  const lining = new MeshPhysicalMaterial({ map: leatherTexture(), roughness: 0.72, sheen: 0.4, sheenColor: '#a07050', sheenRoughness: 0.6 });
  const interior = new MeshPhysicalMaterial({ color: '#2a1a10', roughness: 0.85 });
  const fibre = hornFibre();
  const horn = new MeshPhysicalMaterial({
    vertexColors: true, map: fibre, bumpMap: fibre, bumpScale: 1.2, roughness: 0.34, clearcoat: 0.45, clearcoatRoughness: 0.28,
    sheen: 0.25, sheenColor: '#fff0d8', sheenRoughness: 0.5, specularIntensity: 0.7,
  });

  // --- Dome (outer skin) and a dark inner skin.
  const N = 32;
  const outerProfile: Vector2[] = [], innerProfile: Vector2[] = [];
  for (let j = 0; j <= N; j++) {
    const [r, y] = domeAt((j / N) * (Math.PI / 2));
    outerProfile.push(new Vector2(Math.max(0, r), y));
  }
  for (let j = N; j >= 0; j--) {
    const [r, y] = domeAt((j / N) * (Math.PI / 2));
    innerProfile.push(new Vector2(Math.max(0, r - 0.0024), y - 0.0024));
  }
  add(new LatheGeometry(outerProfile, 72), steel);
  add(new LatheGeometry(innerProfile, 48), interior, false);

  // --- Riveted bands over the crown: front-back and side-side.
  for (const [az, lift] of [[0, 0.0011], [Math.PI / 2, 0.0014]] as const) {
    const pts: Vector3[] = [];
    const K = 14;
    for (let k = 0; k <= K; k++) pts.push(domePoint(0.1 + (Math.PI / 2 - 0.1) * (k / K) ** 0.9, az, lift));
    for (let k = K - 1; k >= 0; k--) pts.push(domePoint(0.1 + (Math.PI / 2 - 0.1) * (k / K) ** 0.9, az + Math.PI, lift));
    // Remove the duplicated apex.
    pts.splice(K + 1, 1);
    add(sweepUv(pts, (_t, a) => [spow(Math.cos(a), 0.3) * 0.0011, spow(Math.sin(a), 0.25) * 0.0062], 90, 16, {
      caps: [0, 0], ref: (_t, c) => V(c.x, (c.y - HY0) / 1.03, c.z).normalize(),
    }, 6), strapSteel);
  }

  // --- Bronze brow band with knotwork (UV v across the band's height).
  {
    const prof = [[HR + 0.0004, -0.0006], [HR + 0.0029, 0.0009], [HR + 0.0031, 0.0098], [HR + 0.0029, 0.0185], [HR + 0.0004, 0.0198]].map(([x, y]) => new Vector2(x, y));
    const g = new LatheGeometry(prof, 160);
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setY(i, clamp01((p.getY(i) - 0.0006) / 0.0174));
    add(g, band);
  }
  // --- Leather lining rolled over the rim.
  {
    const prof = [[HR - 0.0034, 0.017], [HR - 0.0034, 0.002], [HR - 0.0027, -0.0024], [HR - 0.0004, -0.0034], [HR + 0.0019, -0.0026], [HR + 0.0027, -0.0004]].map(([x, y]) => new Vector2(x, y));
    add(new LatheGeometry(prof, 96), lining);
  }

  // --- Nasal guard: tapered, slightly flared, with a central ridge.
  {
    const pts = [V(0, 0.0175, HR + 0.0033), V(0, 0.002, HR + 0.0037), V(0, -0.016, HR + 0.0047), V(0, -0.033, HR + 0.0068)];
    add(sweepUv(pts, (t, a) => {
      const w = 0.0082 * (1 - 0.32 * t);
      const c = Math.cos(a), s = Math.sin(a);
      const ridge = 0.0006 * Math.exp(-(s * s) / 0.04) * Math.max(0, c);
      return [spow(c, 0.3) * 0.0011 + ridge, spow(s, 0.3) * w];
    }, 30, 20, { ref: V(0, 0, 1), caps: [0, 0.25] }, 2), strapSteel);
  }

  // --- Horns in riveted bronze sockets.
  const rivetsSteel: BufferGeometry[] = [], rivetsBronze: BufferGeometry[] = [];
  const rivet = (list: BufferGeometry[], p: Vector3, nrm: Vector3, r = 0.0021) => {
    const g = new SphereGeometry(r, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    g.scale(1, 0.7, 1);
    g.applyMatrix4(new Matrix4().compose(p, new Quaternion().setFromUnitVectors(V(0, 1, 0), nrm), V(1, 1, 1)));
    list.push(g);
  };
  for (const side of [-1, 1] as const) {
    const hg = hornGeo(side);
    add(hg, horn);
    const curve = hg.userData.curve as CatmullRomCurve3;
    const rad = hg.userData.rad as (t: number) => number;
    // Socket collar around the first stretch of the horn, with a lip.
    const sp: Vector3[] = [];
    for (let k = 0; k <= 6; k++) sp.push(curve.getPointAt((k / 6) * 0.13));
    add(sweepUv(sp, (t, a) => {
      const r = rad(t * 0.13) + 0.0016 + 0.0013 * gauss(t, 0.92, 0.08) - 0.0005 * gauss(t, 0.55, 0.05);
      return [Math.cos(a) * r, Math.sin(a) * r];
    }, 24, 32, { caps: [0, 0.15] }, 2), bronze);
    // Flange plate on the dome.
    const az = side * Math.PI / 2;
    const fp = domePoint(0.47, az, 0.0016);
    const fn = domeNormal(0.47, az);
    const fl = new CylinderGeometry(0.0175, 0.0185, 0.0024, 36, 1);
    fl.applyMatrix4(new Matrix4().compose(fp, new Quaternion().setFromUnitVectors(V(0, 1, 0), fn), V(1, 1, 1)));
    add(fl, bronze);
    const t1 = new Vector3().crossVectors(fn, V(0, 0, 1)).normalize(), t2 = new Vector3().crossVectors(fn, t1);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + 0.3;
      rivet(rivetsBronze, fp.clone().addScaledVector(t1, Math.cos(a) * 0.014).addScaledVector(t2, Math.sin(a) * 0.014).addScaledVector(fn, 0.0012), fn, 0.0016);
    }
  }
  // Rivets: brow band, crown bands and the nasal.
  for (let k = 0; k < 20; k++) {
    const az = (k / 20) * Math.PI * 2 + Math.PI / 20;
    const dSock = Math.min(Math.abs(Math.sin(az) - 1), Math.abs(Math.sin(az) + 1));
    if (dSock < 0.02) continue;
    rivet(rivetsSteel, V(Math.sin(az) * (HR + 0.0031), 0.0098, Math.cos(az) * (HR + 0.0031)), V(Math.sin(az), 0, Math.cos(az)));
  }
  for (const az of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    for (const phi of [0.3, 0.75, 1.15]) {
      if (Math.abs(Math.sin(az)) > 0.5 && phi < 0.6) continue; // under the horn flange
      rivet(rivetsSteel, domePoint(phi, az, 0.0024), domeNormal(phi, az), 0.0018);
    }
  }
  rivet(rivetsSteel, domePoint(Math.PI / 2 - 0.02, 0, 0.0026), V(0, 1, 0), 0.0024);
  for (const y of [0.006, -0.02]) rivet(rivetsSteel, V(0, y, HR + 0.0055 + (y < 0 ? 0.0011 : 0)), V(0, 0, 1), 0.0017);
  const rivetMat = new MeshPhysicalMaterial({ color: '#8e9298', roughness: 0.3, metalness: 1 });
  add(merge(rivetsSteel.map((g) => indexed(g)), false), rivetMat);
  add(merge(rivetsBronze.map((g) => indexed(g)), false), new MeshPhysicalMaterial({ color: '#b48848', roughness: 0.3, metalness: 1 }));

  // Rest it tipped back on the nasal tip and the back of the rim.
  inner.rotation.x = -0.2;
  inner.updateMatrixWorld(true);
  const box = new Box3().setFromObject(inner, true);
  inner.position.y = -box.min.y;
  const g = new Group();
  // Tipped back, the rim touches at the back and the nasal sits just off the surface: a dark
  // oval under the dome, deepest toward the back where the rim rests.
  const shadow = contactDisc(HR * 0.75, HR * 1.25, 0.7, 1, 0.92);
  shadow.position.set(0, 0.0012, -0.01);
  g.add(inner, shadow);
  g.name = 'viking_helmet';
  return g;
}

export { hornGeo };
