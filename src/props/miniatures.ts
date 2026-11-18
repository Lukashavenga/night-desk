import {
  BufferAttribute, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, DoubleSide, ExtrudeGeometry, Group,
  IcosahedronGeometry, LatheGeometry, Matrix4, Mesh, MeshPhysicalMaterial, PlaneGeometry, Quaternion,
  SRGBColorSpace, Shape, ShapeGeometry, SphereGeometry, SplineCurve, Vector2, Vector3, type Material,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { FloatText } from './floatText';

/*
 * Two collectibles for the desk, both modelled in millimetres (s = 1 mm) and scaled down on a root group:
 *
 *  - goblin(): a painted 32 mm-scale tabletop miniature. Every body part is a swept or deformed surface;
 *    the paint job is baked into vertex colours: base coat, a dark wash pooled by a curvature +
 *    point-cloud occlusion pass, zenithal shading, and edge highlights on convex ridges.
 *  - luckyCat(): a glazed porcelain maneki-neko with hand-painted features (canvas decal shell on the
 *    face), red ear interiors, a koban coin with characters, a red collar with a gold bell and a gold plinth.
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

/** Rotation taking +z to `dir`, keeping +y as close to `up` as possible. */
function facing(dir: Vector3, up = V(0, 1, 0)): Quaternion {
  const z = dir.clone().normalize();
  const x = new Vector3().crossVectors(up, z).normalize();
  const y = new Vector3().crossVectors(z, x);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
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
const round = (r: (t: number) => number): Section => (t, a) => {
  const R = r(t);
  return [Math.cos(a) * R, Math.sin(a) * R];
};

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
// Goblin canvas: shield face

function shieldFace(): CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  const r = rng(77);
  // Planks: weathered wood under chipped red paint.
  ctx.fillStyle = '#4a2e1a';
  ctx.fillRect(0, 0, S, S);
  const planks = 5;
  for (let i = 0; i < planks; i++) {
    const x0 = (i / planks) * S, w = S / planks;
    const g = ctx.createLinearGradient(x0, 0, x0 + w, 0);
    g.addColorStop(0, '#6a4428');
    g.addColorStop(0.5, '#7a5232');
    g.addColorStop(1, '#5a3820');
    ctx.fillStyle = g;
    ctx.fillRect(x0 + 3, 0, w - 6, S);
    ctx.strokeStyle = 'rgba(40,22,10,0.5)';
    ctx.lineWidth = 1.2;
    for (let k = 0; k < 7; k++) {
      ctx.beginPath();
      const gx = x0 + 8 + r() * (w - 16);
      ctx.moveTo(gx, 0);
      ctx.bezierCurveTo(gx + (r() - 0.5) * 14, S * 0.3, gx + (r() - 0.5) * 14, S * 0.7, gx + (r() - 0.5) * 10, S);
      ctx.stroke();
    }
  }
  // Red paint coat, worn through in chips.
  ctx.save();
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, S * 0.47, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = '#8c1d14';
  ctx.globalAlpha = 0.93;
  for (let i = 0; i < planks; i++) ctx.fillRect((i / planks) * S + 3, 0, S / planks - 6, S);
  ctx.globalAlpha = 1;
  // Layered highlight on the upper half of each plank and dark wash in the gaps.
  for (let i = 0; i < planks; i++) {
    const x0 = (i / planks) * S;
    const g = ctx.createLinearGradient(0, 0, 0, S);
    g.addColorStop(0, 'rgba(230,110,70,0.35)');
    g.addColorStop(0.5, 'rgba(230,110,70,0.05)');
    g.addColorStop(1, 'rgba(20,0,0,0.25)');
    ctx.fillStyle = g;
    ctx.fillRect(x0 + 3, 0, S / planks - 6, S);
    ctx.fillStyle = 'rgba(20,6,2,0.85)';
    ctx.fillRect(x0 - 2, 0, 5, S);
  }
  ctx.restore();
  // Chips: wood showing through with a light rim (painter's "chipping" technique).
  for (let i = 0; i < 26; i++) {
    const x = r() * S, y = r() * S, rad = 3 + r() * 9;
    if (Math.hypot(x - S / 2, y - S / 2) > S * 0.47) continue;
    ctx.fillStyle = 'rgba(210,150,110,0.7)';
    ctx.beginPath();
    ctx.ellipse(x + 1, y - 1, rad + 1.5, rad * 0.7 + 1.5, r() * 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#4a2c18';
    ctx.beginPath();
    ctx.ellipse(x, y, rad, rad * 0.7, r() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  // Emblem: a crude bone-white skull, freehand.
  ctx.save();
  ctx.translate(S / 2, S / 2 + 6);
  const skull = () => {
    ctx.beginPath();
    ctx.moveTo(-88, -10);
    ctx.bezierCurveTo(-96, -110, 96, -112, 90, -12);
    ctx.bezierCurveTo(88, 22, 70, 30, 60, 44);
    ctx.lineTo(56, 84);
    ctx.lineTo(-54, 86);
    ctx.lineTo(-60, 44);
    ctx.bezierCurveTo(-74, 30, -86, 20, -88, -10);
    ctx.closePath();
  };
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#1a0806';
  ctx.lineWidth = 14;
  skull();
  ctx.stroke();
  const bone = ctx.createLinearGradient(0, -110, 0, 90);
  bone.addColorStop(0, '#f4ecd2');
  bone.addColorStop(0.55, '#d8cba4');
  bone.addColorStop(1, '#9a8a64');
  ctx.fillStyle = bone;
  skull();
  ctx.fill();
  // Eye sockets, nose hole and teeth in dark brown wash.
  ctx.fillStyle = '#24100a';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(s * 38, 0, 27, 23, s * 0.3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.moveTo(0, 22);
  ctx.lineTo(-11, 46);
  ctx.lineTo(11, 46);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#24100a';
  ctx.lineWidth = 5;
  for (let i = -3; i <= 3; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 14, 60);
    ctx.lineTo(i * 14, 84);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(-48, 62);
  ctx.lineTo(48, 62);
  ctx.stroke();
  // Red "glowing" pupils and a highlight rim on the cranium top.
  ctx.fillStyle = '#ff5a2a';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(s * 38, 2, 6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(255,252,240,0.85)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(0, -14, 82, Math.PI * 1.15, Math.PI * 1.85);
  ctx.stroke();
  ctx.restore();
  // Darkened rim where the wash pools against the iron band.
  const rim = ctx.createRadialGradient(S / 2, S / 2, S * 0.36, S / 2, S / 2, S * 0.5);
  rim.addColorStop(0, 'rgba(0,0,0,0)');
  rim.addColorStop(1, 'rgba(15,5,0,0.75)');
  ctx.fillStyle = rim;
  ctx.fillRect(0, 0, S, S);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function shieldBack(): CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#4e321e';
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = '#1e1008';
  for (let i = 1; i < 5; i++) ctx.fillRect((i / 5) * S - 1, 0, 2, S);
  ctx.fillStyle = '#3a2416';
  ctx.fillRect(0, S * 0.3, S, 10);
  ctx.fillRect(0, S * 0.62, S, 10);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

// ---------------------------------------------------------------------------
// Goblin

/**
 * A professionally painted goblin spearman on a 32 mm round base: hunched over bandy legs, long
 * hooked nose, huge notched ears, ragged loincloth, leather baldric, a bound spear and a skull shield.
 */
export function goblin(): Group {
  const parts: Part[] = [];
  const occ: BufferGeometry[] = [];
  const add = (geo: BufferGeometry, paint: Paint, mat: MiniMat = 'paint') => {
    parts.push({ geo, paint, mat });
    return geo;
  };

  // --- Palette (base, wash, highlight).
  const skinP: Paint = {
    base: col('#64962f'), shade: col('#1d2a0c'), hi: col('#d8e88a'), wash: 1.1,
  };
  const skinFn = (tint: (p: Vector3, n: Vector3, i: number, ta?: Float32Array) => number): ColorFn => {
    const a = col('#64962f'), warm = col('#8c6a2e');
    const c = new Color();
    return (p, n, i, ta) => c.copy(a).lerp(warm, clamp01(tint(p, n, i, ta)) * 0.55).multiplyScalar(0.92 + 0.16 * noise3(p.x * 1.3, p.y * 1.3, p.z * 1.3));
  };
  const cloth: Paint = { base: col('#7c3a20'), shade: col('#220b04'), hi: col('#c8875a'), wash: 1.2, edgeAt: [0.2, 1.0] };
  const leather: Paint = { base: col('#4a2a16'), shade: col('#120804'), hi: col('#a8724a'), edgeAt: [0.2, 1.0] };
  const bone: Paint = { base: col('#d9cca2'), shade: col('#4a3a1e'), hi: col('#fbf6e4') };
  const iron: Paint = { base: col('#7c7e84'), shade: col('#16120e'), hi: col('#d8dde2'), edgeAt: [0.15, 0.8], edge: 1.3 };
  const cord: Paint = { base: col('#b4955e'), shade: col('#2e2010'), hi: col('#f0dcae'), wash: 1.4 };

  // --- Base: bevelled slotta-style rim, textured earth, rock, pebbles.
  const top = 4.0;
  const rim = new LatheGeometry([
    [0, 0], [15.55, 0], [15.95, 0.2], [16.0, 0.5], [15.2, 3.35], [15.0, 3.75], [14.75, 3.97], [14.5, top], [0, top],
  ].map(([x, y]) => new Vector2(x, y)), 48);
  add(weldNormals(rim), { base: col('#121110'), shade: col('#050505'), hi: col('#55524c'), wash: 0.4, edgeAt: [0.1, 0.6], edge: 0.8 });
  const groundH = (x: number, z: number) => {
    const r = Math.hypot(x, z);
    const fall = smooth(14.5, 12.5, r);
    return top + fall * (0.42 + 0.32 * fbm(x * 0.22 + 3, 1, z * 0.22) + 0.1 * fbm(x * 1.4, 7, z * 1.4));
  };
  {
    // Polar grid disc so the edge meets the rim exactly.
    const rings = 14, segsA = 48;
    const pos: number[] = [0, groundH(0, 0), 0];
    const idx: number[] = [];
    for (let i = 1; i <= rings; i++) {
      const r = (i / rings) * 14.55;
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
        if (i % 2) {
          idx.push(a0 + j, a0 + j1, a1 + j1, a0 + j, a1 + j1, a1 + j);
        } else {
          idx.push(a0 + j, a0 + j1, a1 + j, a0 + j1, a1 + j1, a1 + j);
        }
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setIndex(idx);
    weldNormals(g);
    // Make sure the winding faces up.
    if (g.attributes.normal.getY(0) < 0) {
      const a = g.index!.array as Uint32Array | Uint16Array;
      for (let f = 0; f < a.length; f += 3) { const t = a[f + 1]; a[f + 1] = a[f + 2]; a[f + 2] = t; }
      weldNormals(g);
    }
    const dark = col('#2a1c12'), light = col('#6e5640'), grit = col('#a8916e');
    const c = new Color();
    add(g, {
      base: (p) => {
        // Drybrushed earth: lighter on the raised grit, speckles of sand.
        const h = smooth(top + 0.2, top + 0.9, p.y);
        c.copy(dark).lerp(light, h * 0.75 + 0.15 * noise3(p.x * 2, 0, p.z * 2));
        if (hash3(Math.round(p.x * 6), 3, Math.round(p.z * 6)) > 0.86) c.lerp(grit, 0.6);
        return c;
      },
      shade: col('#140c06'), hi: col('#d8c4a0'), wash: 1.3, edgeAt: [0.2, 1.0],
    });
  }
  // A rock half sunk in the earth, faceted then softened, with a touch of moss.
  {
    const rock = new IcosahedronGeometry(1, 2);
    const rr = rng(4);
    const planes = Array.from({ length: 7 }, () => V(rr() - 0.5, rr() * 0.6, rr() - 0.5).normalize());
    deform(indexed(rock), (p) => {
      let len = 1 + 0.12 * fbm(p.x * 2.2, p.y * 2.2, p.z * 2.2);
      // Flat fracture planes for a chipped-slate look.
      for (const pl of planes) len = Math.min(len, 0.82 / Math.max(0.2, p.clone().normalize().dot(pl)));
      p.multiplyScalar(len);
      p.set(p.x * 3.3, p.y * 2.1, p.z * 2.5);
    });
    const rp = V(7.2, groundH(7.2, -5.6) - 0.25, -5.6);
    place(rock, rp, new Quaternion().setFromAxisAngle(V(0, 1, 0), 0.6));
    weldNormals(rock);
    const moss = col('#5a6a26'), stone = col('#6e6a62');
    const c = new Color();
    add(rock, {
      base: (p, n) => c.copy(stone).lerp(moss, smooth(0.75, 0.98, n.y) * smooth(0.55, 0.75, noise3(p.x * 0.9, p.y, p.z * 0.9)) * 0.7),
      shade: col('#1a1816'), hi: col('#cfcac0'), edgeAt: [0.12, 0.7], edge: 1.2,
    });
    const pr = rng(9);
    for (let i = 0; i < 7; i++) {
      const a = pr() * Math.PI * 2, d = 6 + pr() * 7;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (Math.hypot(x - 7.2, z + 5.6) < 4) continue;
      const s = 0.35 + pr() * 0.45;
      const peb = deform(indexed(new IcosahedronGeometry(1, 1)), (p) => p.multiplyScalar(s * (1 + 0.2 * fbm(p.x * 3 + i, p.y * 3, p.z * 3))).setY(p.y * 0.7));
      place(peb, V(x, groundH(x, z) + 0.05, z));
      weldNormals(peb);
      add(peb, { base: col('#7a746a'), shade: col('#1e1c1a'), hi: col('#d0cabe'), edgeAt: [0.15, 0.8] });
    }
  }

  // --- Figure. Goblin faces +z; its right side is -x.
  // Torso: a hunched spine sweep with an elliptical section, pot belly, hump and ribs.
  const spine = [V(0, 9.4, -0.9), V(0, 12.4, -0.9), V(0, 15.2, -0.1), V(0, 17.6, 1.5), V(0, 19.2, 3.4)];
  const width = (t: number) => 2.9 + 0.5 * gauss(t, 0.62, 0.25) + 0.2 * gauss(t, 0.15, 0.12) - 1.5 * smooth(0.82, 1, t);
  const depth = (t: number) => 2.45 + 0.3 * gauss(t, 0.55, 0.3) - 1.0 * smooth(0.8, 1, t);
  const torsoSec: Section = (t, a) => {
    const ca = Math.cos(a), sa = Math.sin(a);
    const belly = ca > 0 ? 1 + 0.32 * gauss(t, 0.28, 0.16) * ca * ca : 1;
    const hump = ca < 0 ? 1 + 0.18 * gauss(t, 0.72, 0.16) * ca * ca : 1;
    const ribs = 1 + 0.035 * Math.sin(t * 46) * gauss(t, 0.56, 0.12) * Math.abs(sa);
    const vert = ca < -0.9 ? 1 + 0.05 * Math.max(0, Math.sin(t * 60)) * smooth(0.4, 0.6, t) : 1;
    return [ca * depth(t) * belly * hump * vert, sa * width(t) * ribs];
  };
  const torsoGeo = sweep(spine, torsoSec, 28, 26, { ref: V(0, 0, 1), caps: [0.6, 0] });
  const torsoCurve = new CatmullRomCurve3(spine, false, 'centripetal');
  /** Point just off the torso surface at (t, a). */
  const torsoSurf = (t: number, a: number, off = 0) => {
    const c = torsoCurve.getPointAt(t);
    const T = torsoCurve.getTangentAt(t);
    const N = V(0, 0, 1).addScaledVector(T, -T.z).normalize();
    const B = new Vector3().crossVectors(T, N);
    const [u, v] = torsoSec(t, a);
    const dir = N.clone().multiplyScalar(u).addScaledVector(B, v);
    const len = dir.length();
    return c.add(dir.multiplyScalar((len + off) / len));
  };
  deform(torsoGeo, (p) => {
    const d = 0.05 * fbm(p.x * 0.9, p.y * 0.9, p.z * 0.9);
    p.multiplyScalar(1 + d * 0.02);
  });
  add(torsoGeo, { ...skinP, base: skinFn((p) => smooth(15, 10, p.y) * 0.4) });

  // Shoulders / traps.
  for (const sd of [-1, 1]) {
    const del = new SphereGeometry(1, 14, 10);
    deform(del, (p) => p.set(p.x * 1.45, p.y * 1.3, p.z * 1.35));
    place(del, V(sd * 3.15, 17.2, 1.5));
    weldNormals(del);
    add(del, skinP);
  }

  // Legs: hip -> bandy knee -> ankle, digitigrade crouch. Feet with toes and claws.
  const feet: Record<number, { x: number; z: number; yaw: number }> = { 1: { x: 3.6, z: 1.8, yaw: 0.35 }, [-1]: { x: -3.5, z: -1.2, yaw: -0.45 } };
  for (const sd of [-1, 1]) {
    const f = feet[sd];
    const gy = groundH(f.x, f.z);
    const ankle = V(f.x - sd * 0.2, gy + 1.5, f.z - 1.2);
    const leg = sweep(
      [V(sd * 2.0, 10.6, -0.7), V(sd * 3.1, 9.4, 0.9), V(sd * 3.9, 8.0, 2.4), V(sd * 3.9, 6.6, 1.4), ankle],
      round((t) => 1.85 - 0.9 * t + 0.3 * gauss(t, 0.62, 0.14) - 0.25 * gauss(t, 0.45, 0.08)),
      20, 10, { ref: V(1, 0, 0), caps: [0.8, 0.8] },
    );
    deform(leg, (p) => p.addScaledVector(V(p.x, 0, p.z).normalize(), 0.04 * fbm(p.x * 2, p.y * 2, p.z * 2)));
    add(leg, skinP);
    // Foot: long and flat, then toes fanned out with bone claws.
    const yaw = new Quaternion().setFromAxisAngle(V(0, 1, 0), f.yaw);
    const fp = (x: number, y: number, z: number) => V(x, y, z).applyQuaternion(yaw).add(V(f.x, gy, f.z));
    const foot = sweep(
      [fp(0, 1.5, -1.6), fp(0, 0.75, 0.2), fp(0, 0.55, 2.2)],
      (t, a) => [Math.cos(a) * (0.75 - 0.15 * t), Math.sin(a) * (1.05 + 0.35 * t)],
      10, 10, { ref: V(0, 1, 0), caps: [1, 0.6] },
    );
    add(foot, skinP);
    for (let k = -1; k <= 1; k++) {
      const tx = k * 0.75;
      const toe = sweep(
        [fp(tx * 0.8, 0.6, 1.8), fp(tx, 0.45, 2.9), fp(tx * 1.15, 0.28, 3.6)],
        round((t) => 0.42 - 0.12 * t), 6, 7, { ref: V(0, 1, 0), caps: [0, 0.9] },
      );
      add(toe, skinP);
      const claw = sweep(
        [fp(tx * 1.15, 0.36, 3.45), fp(tx * 1.2, 0.2, 4.05), fp(tx * 1.22, 0.02, 4.3)],
        round((t) => 0.24 * (1 - t) + 0.02), 4, 6, { ref: V(0, 1, 0), caps: [0, 0.4] },
      );
      add(claw, bone);
    }
  }

  // Head: a sculpted, deformed sphere (brow ridge, sockets, cheekbones, jutting jaw, carved grin).
  const head = {
    pos: V(0, 21.0, 5.0),
    rot: new Quaternion().setFromAxisAngle(V(1, 0, 0), -0.12).premultiply(new Quaternion().setFromAxisAngle(V(0, 1, 0), -0.28)),
  };
  const H = (geo: BufferGeometry) => weldNormals(place(geo, head.pos, head.rot));
  const mouthY = (x: number) => -0.5 + 0.42 * x * x;
  const headSurf = (d: Vector3): Vector3 => {
    const u = d.clone().normalize();
    let r = 1;
    // Brow ridge: two arches over the eyes.
    r += 0.19 * gauss(u.y, 0.38, 0.11) * smooth(0.45, 0.85, u.z) * (0.5 + 0.5 * gauss(Math.abs(u.x), 0.36, 0.2));
    // Eye sockets.
    r -= 0.17 * Math.exp(-((Math.abs(u.x) - 0.36) ** 2 + (u.y - 0.17) ** 2) / 0.02) * smooth(0.5, 0.9, u.z);
    // Cheekbones.
    r += 0.07 * Math.exp(-((Math.abs(u.x) - 0.62) ** 2 + (u.y + 0.08) ** 2) / 0.03) * smooth(0.2, 0.7, u.z);
    // Jutting lower jaw: pushes the lower face forward and wide.
    const jaw = smooth(-0.05, -0.45, u.y) * smooth(-0.2, 0.6, u.z);
    r += 0.2 * jaw;
    // Carved grin: a groove that curves up to the cheeks.
    const my = mouthY(u.x);
    r -= 0.12 * gauss(u.y, my, 0.055) * smooth(0.25, 0.65, u.z) * smooth(0.8, 0.5, Math.abs(u.x));
    // Lower lip roll under the grin.
    r += 0.05 * gauss(u.y, my - 0.11, 0.05) * smooth(0.3, 0.7, u.z) * smooth(0.7, 0.4, Math.abs(u.x));
    // Knobbly skull.
    r += 0.025 * fbm(u.x * 3 + 5, u.y * 3, u.z * 3);
    const p = u.multiplyScalar(r);
    // Elongated, sloping back of the skull; flattened top.
    if (p.z < 0) { p.z *= 1.15; p.y += -p.z * 0.18; }
    return p.set(p.x * 3.45, p.y * 3.15, p.z * 3.55);
  };
  const cranium = new SphereGeometry(1, 40, 30);
  // Mouth mask from the undeformed unit sphere (indices survive deform/place): the grin is painted
  // near-black red inside, with a lighter lip line under it.
  const mouth = new Float32Array(cranium.attributes.position.count);
  {
    const p = cranium.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      mouth[i] = gauss(y, mouthY(x), 0.055) * smooth(0.3, 0.6, z) * smooth(0.78, 0.55, Math.abs(x));
    }
  }
  deform(cranium, (p) => p.copy(headSurf(p)));
  {
    const skinC = skinFn((_p, n) => smooth(0.4, -0.6, n.y) * 0.3), gum = col('#2a0806');
    const c = new Color();
    add(H(cranium), { ...skinP, base: (p, n, i, ta) => c.copy(skinC(p, n, i, ta)).lerp(gum, smooth(0.15, 0.6, mouth[i])) });
  }
  // Nose: long, hooked, warty, with a warm tip.
  {
    const root = headSurf(V(0, 0.22, 1)).add(V(0, 0, -0.4));
    const nose = sweep(
      [root, V(0, 0.55, 4.6), V(0, 0.35, 6.2), V(0, -0.1, 7.3), V(0, -0.6, 7.8)],
      (t, a) => {
        const r = 0.95 - 0.72 * t ** 0.8 + 0.08 * gauss(t, 0.15, 0.1);
        return [Math.cos(a) * r * 1.05, Math.sin(a) * r * 0.82];
      },
      18, 12, { ref: V(0, 1, 0), caps: [0, 0.9] },
    );
    const tip = col('#8a5a2e'), base = col('#5b8a2c');
    const c = new Color();
    add(H(nose), { ...skinP, base: (_p, _n, i, ta) => c.copy(base).lerp(tip, smooth(0.5, 0.95, ta ? ta[i * 2] : 0) * 0.6) });
  }
  // Ears: huge, swept back and up, cupped forward with warm inner shading; the right one notched.
  for (const sd of [-1, 1]) {
    const base = headSurf(V(sd, 0.12, -0.15)).add(V(-sd * 0.6, 0, 0));
    const pts = [base, V(sd * 6.4, 1.3, -1.0), V(sd * 9.4, 2.6, -2.2), V(sd * 12.0, 3.8, -3.1), V(sd * 13.4, 4.6, -3.5)];
    const w = (t: number) => (1.9 + 0.9 * Math.sin(Math.min(1, t * 2.4) * Math.PI * 0.5)) * (1 - smooth(0.25, 1, t) * 0.97);
    const ear = sweep(pts, (t, a) => {
      const ca = Math.cos(a), sa = Math.sin(a);
      let ww = w(t);
      // Notch bitten out of the upper edge of the right ear.
      if (sd < 0 && ca > 0) ww *= 1 - 0.5 * Math.max(0, 1 - Math.abs(t - 0.52) / 0.06) * ca;
      const th = 0.28 * (1 - t * 0.6);
      const cup = 0.75 * ww * (1 - t * 0.5);
      return [ca * ww, th * sa + cup * ca * ca * 0.5];
    }, 24, 12, { ref: V(0, sd, 0.2 * sd), caps: [0, 0.3] });
    const inner = col('#8e4a32'), outer = col('#5b8a2c');
    const c = new Color();
    add(H(ear), {
      ...skinP, wash: 1.3,
      base: (_p, _n, i, ta) => {
        if (!ta) return outer;
        const t = ta[i * 2], a = ta[i * 2 + 1];
        const front = smooth(0.0, 0.6, Math.sin(a)) * smooth(0.95, 0.55, Math.abs(Math.cos(a))) * smooth(0.95, 0.6, t);
        return c.copy(outer).lerp(inner, front * 0.85);
      },
      edgeAt: [0.3, 1.4],
    });
  }
  // Eyes: glossy yellow with a black slit, set into the sockets.
  for (const sd of [-1, 1]) {
    const d = V(sd * 0.36, 0.17, 0.92).normalize();
    const c0 = headSurf(d).addScaledVector(d, -0.45);
    const eye = new SphereGeometry(0.72, 14, 10);
    const yellow = col('#ffcc22'), orange = col('#d0501a'), black = col('#050302');
    const c = new Color();
    const look = V(-sd * 0.1, 0.05, 1).normalize();
    parts.push({
      geo: H(place(eye, c0)),
      mat: 'gloss',
      paint: {
        base: (_p, n) => {
          const f = n.dot(look);
          const slit = Math.abs((n.x - look.x) * 4.5) < 0.35 && f > 0.75;
          return slit ? black : c.copy(orange).lerp(yellow, smooth(0.2, 0.7, f));
        },
        shade: col('#2a1000'), hi: col('#fff4c0'), wash: 0.6, edge: 0,
      },
    });
  }
  // Fangs jutting up from the underbite, and a lower lip of teeth.
  for (const sd of [-1, 1]) {
    const d = V(sd * 0.3, mouthY(0.3) - 0.07, 0.86).normalize();
    const b = headSurf(d).addScaledVector(d, -0.15);
    const fang = sweep([b, b.clone().add(V(sd * 0.1, 0.55, 0.3)), b.clone().add(V(sd * 0.05, 1.0, 0.28))], round((t) => 0.3 * (1 - t) + 0.03), 6, 8, { caps: [0, 0.5] });
    add(H(fang), bone);
  }

  // Arms. Spear arm (right, -x): elbow out and back, fist in front. Shield arm (left, +x).
  const spearButt = V(-6.4, 0, 3.4);
  spearButt.y = groundH(spearButt.x, spearButt.z) + 0.1;
  const handR = V(-5.6, 13.0, 5.0);
  const spearDir = handR.clone().sub(spearButt).normalize();
  const spearLen = 34;
  for (const sd of [-1, 1]) {
    const pts = sd < 0
      ? [V(-3.2, 17.4, 1.4), V(-4.6, 15.6, 0.6), V(-5.7, 14.0, 0.6), V(-5.9, 13.2, 2.6), V(-5.7, 13.0, 4.2)]
      : [V(3.2, 17.4, 1.4), V(4.7, 15.6, 0.9), V(5.6, 14.2, 1.4), V(5.7, 13.6, 3.2), V(5.9, 13.6, 4.4)];
    const arm = sweep(pts, round((t) => 1.12 - 0.42 * t + 0.16 * gauss(t, 0.5, 0.08) + 0.12 * gauss(t, 0.66, 0.1)), 20, 10, { ref: V(0, 0, 1), caps: [0.7, 0.7] });
    deform(arm, (p) => p.addScaledVector(V(p.x, 0, p.z - 2).normalize(), 0.035 * fbm(p.x * 2.5, p.y * 2.5, p.z * 2.5)));
    add(arm, skinP);
  }
  // Right fist wrapped around the shaft: a palm knuckle mass plus four curled fingers and a thumb.
  {
    const axis = spearDir;
    const side = V(-1, 0, -0.3).addScaledVector(axis, -V(-1, 0, -0.3).dot(axis)).normalize(); // towards the palm
    const other = new Vector3().crossVectors(axis, side);
    const palm = new SphereGeometry(1, 16, 12);
    deform(palm, (p) => p.set(p.x * 0.95, p.y * 1.2, p.z * 0.9));
    place(palm, handR.clone().addScaledVector(side, 0.75), facing(side, axis));
    add(weldNormals(palm), skinP);
    for (let k = 0; k < 4; k++) {
      const c = handR.clone().addScaledVector(axis, (k - 1.6) * 0.62);
      const fr = 0.62 + 0.28;
      const pts: Vector3[] = [];
      for (let s = 0; s <= 6; s++) {
        const ang = -0.6 + (s / 6) * 3.6;
        pts.push(c.clone().addScaledVector(side, Math.cos(ang) * fr).addScaledVector(other, Math.sin(ang) * fr));
      }
      add(sweep(pts, round((t) => 0.33 - 0.06 * t), 8, 6, { ref: axis, caps: [0.5, 0.8] }), skinP);
    }
    const tb = handR.clone().addScaledVector(axis, 1.3).addScaledVector(side, 0.7);
    add(sweep([tb, tb.clone().addScaledVector(other, 0.7).addScaledVector(axis, 0.2), tb.clone().addScaledVector(other, 0.9).addScaledVector(side, -0.6)], round(() => 0.3), 8, 8, { caps: [0.5, 0.8] }), skinP);
  }

  // Ragged loincloth: one wrapped skirt, long front and back flaps, torn hem, folds; given thickness.
  {
    const tb = 0.1;
    const NA = 48, NR = 9;
    const rr = rng(21);
    const tear = Array.from({ length: NA }, (_, j) => (j % 2 ? 0.86 : 1) - rr() * 0.12 - (rr() > 0.9 ? 0.18 : 0));
    const outer: Vector3[][] = [];
    for (let j = 0; j < NA; j++) {
      const a = (j / NA) * Math.PI * 2;
      const ca = Math.cos(a);
      const len = (1.5 + 3.4 * Math.max(0, ca) ** 6 + 4.2 * Math.max(0, -ca) ** 5) * tear[j];
      const top = torsoSurf(tb, a, 0.15);
      const outward = V(top.x, 0, top.z - torsoCurve.getPointAt(tb).z).normalize();
      const col: Vector3[] = [];
      for (let i = 0; i < NR; i++) {
        const r = i / (NR - 1);
        const p = top.clone();
        p.y -= r * len;
        // Flare out over the thighs, the front flap pushed forward over the knees.
        const flare = 1.1 * r * (1 - Math.abs(ca)) + (ca > 0 ? 1.9 * Math.sqrt(r) * ca ** 4 : 0.6 * r * ca * ca);
        p.addScaledVector(outward, flare + 0.22 * Math.sin(a * 9 + 1.3) * r);
        if (ca > 0) p.z += 0.3 * Math.sin(p.x * 2.4) * r;
        col.push(p);
      }
      outer.push(col);
    }
    // Shell: outer surface, inner surface offset inward, stitched hem and waist.
    const pos: number[] = [];
    const idx: number[] = [];
    const th = 0.28;
    const vi = (j: number, i: number, s: number) => (s * NA + j) * NR + i;
    for (let s = 0; s < 2; s++) {
      for (let j = 0; j < NA; j++) {
        for (let i = 0; i < NR; i++) {
          const p = outer[j][i];
          if (s === 0) { pos.push(p.x, p.y, p.z); continue; }
          const q = outer[j][i];
          const c = torsoCurve.getPointAt(tb);
          const inward = V(c.x - q.x, 0, c.z - q.z).normalize();
          pos.push(q.x + inward.x * th, q.y, q.z + inward.z * th);
        }
      }
    }
    for (let j = 0; j < NA; j++) {
      const j1 = (j + 1) % NA;
      for (let i = 0; i < NR - 1; i++) {
        idx.push(vi(j, i, 0), vi(j, i + 1, 0), vi(j1, i + 1, 0), vi(j, i, 0), vi(j1, i + 1, 0), vi(j1, i, 0));
        idx.push(vi(j, i, 1), vi(j1, i + 1, 1), vi(j, i + 1, 1), vi(j, i, 1), vi(j1, i, 1), vi(j1, i + 1, 1));
      }
      const b = NR - 1;
      idx.push(vi(j, b, 0), vi(j, b, 1), vi(j1, b, 1), vi(j, b, 0), vi(j1, b, 1), vi(j1, b, 0));
      idx.push(vi(j, 0, 0), vi(j1, 0, 1), vi(j, 0, 1), vi(j, 0, 0), vi(j1, 0, 0), vi(j1, 0, 1));
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setIndex(idx);
    weldNormals(g);
    // Fix winding if the outer surface came out facing inward.
    const n0 = V(g.attributes.normal.getX(0), 0, g.attributes.normal.getZ(0));
    if (n0.dot(V(outer[0][0].x, 0, outer[0][0].z - torsoCurve.getPointAt(tb).z)) < 0) {
      const a = g.index!.array as Uint32Array | Uint16Array;
      for (let f = 0; f < a.length; f += 3) { const t = a[f + 1]; a[f + 1] = a[f + 2]; a[f + 2] = t; }
      weldNormals(g);
    }
    const c = new Color(), grime = col('#3a2412');
    add(g, { ...cloth, base: (p) => c.copy(cloth.base as Color).lerp(grime, smooth(9, 4.5, p.y) * 0.55 + 0.15 * noise3(p.x * 1.5, p.y * 1.5, p.z * 1.5)) });
    // Belt over the waist with a crude bronze buckle and a pouch.
    const beltPts = Array.from({ length: 24 }, (_, j) => torsoSurf(tb + 0.03, (j / 24) * Math.PI * 2, 0.32));
    add(sweep(beltPts, (_t, a) => [Math.cos(a) * 0.32, Math.sin(a) * 0.62], 48, 6, { closed: true, ref: (_t, c) => V(c.x, 0, c.z + 0.9) }), leather);
    const bk = torsoSurf(tb + 0.03, 0.15, 0.6);
    const buckle = new RoundedBoxGeometry(1.5, 1.3, 0.35, 2, 0.12);
    add(weldNormals(place(buckle, bk, facing(V(bk.x, 0, bk.z + 0.9)))), { ...iron, base: col('#7a5a2a'), hi: col('#e8c890') }, 'metal');
    const pp = torsoSurf(tb - 0.02, 1.95, 0.9);
    const pouch = new SphereGeometry(1, 16, 12);
    deform(pouch, (p) => p.set(p.x * 1.25, p.y * (p.y > 0 ? 1.0 : 1.35), p.z * 0.85).add(V(0, 0, 0.12 * Math.max(0, p.y) * p.y)));
    add(weldNormals(place(pouch, pp, facing(V(pp.x, 0, pp.z + 0.9)))), leather);
  }

  // Leather baldric over the right shoulder to the left hip, with rivets.
  {
    const path: [number, number][] = [[0.78, -2.6], [0.97, -1.75], [0.88, -0.95], [0.66, -0.3], [0.45, 0.35], [0.27, 0.95], [0.14, 1.4], [0.11, 2.2]];
    const pts = path.map(([t, a]) => torsoSurf(t, a, 0.2));
    // Ride over the shoulder lump.
    pts[1].y += 0.5; pts[1].x -= 0.2;
    const strap = sweep(pts, (_t, a) => [Math.cos(a) * 0.18, Math.sin(a) * 0.62], 32, 6, {
      ref: (t) => {
        const c = new CatmullRomCurve3(pts, false, 'centripetal').getPointAt(t);
        const sp = torsoCurve.getPointAt(Math.min(0.95, Math.max(0.05, (c.y - 9.4) / 10)));
        return c.sub(sp);
      },
      caps: [0, 0],
    });
    add(strap, leather);
    for (const [t, a] of [[0.66, -0.3], [0.45, 0.35], [0.27, 0.95]] as [number, number][]) {
      const rv = new SphereGeometry(0.22, 8, 6);
      add(weldNormals(place(rv, torsoSurf(t, a, 0.38))), iron, 'metal');
    }
  }

  // Spear: crooked shaft with grain, leaf blade, cord binding with dangling ends.
  {
    const pts: Vector3[] = [];
    const sr = rng(3);
    for (let i = 0; i <= 6; i++) {
      const p = spearButt.clone().addScaledVector(spearDir, (i / 6) * spearLen);
      if (i > 0 && i < 6) p.add(V((sr() - 0.5) * 0.35, 0, (sr() - 0.5) * 0.35));
      pts.push(p);
    }
    const shaft = sweep(pts, round((t) => 0.5 - 0.1 * t), 24, 8, { ref: V(1, 0, 0), caps: [0.5, 0] });
    const wood = col('#6a4828'), dark = col('#3a2412');
    const c = new Color();
    add(shaft, {
      base: (_p, _n, i, ta) => c.copy(wood).lerp(dark, 0.5 * smooth(0.3, 0.9, noise3((ta ? ta[i * 2 + 1] : 0) * 1.6, (ta ? ta[i * 2] : 0) * 40, 0))),
      shade: col('#1a0c04'), hi: col('#b8885a'), edgeAt: [0.6, 1.5],
    });
    const tip = spearButt.clone().addScaledVector(spearDir, spearLen);
    const side = V(1, 0, 0).addScaledVector(spearDir, -spearDir.x).normalize();
    const socket = sweep([tip.clone().addScaledVector(spearDir, -1.8), tip.clone().addScaledVector(spearDir, 0.6)], round((t) => 0.5 - 0.12 * t), 6, 10, { ref: side, caps: [0, 0] });
    const rust = col('#7a3c18');
    const c2 = new Color();
    const rusty = (p: Vector3) => c2.copy(iron.base as Color).lerp(rust, smooth(0.5, 0.8, noise3(p.x * 2.5, p.y * 2.5, p.z * 2.5)) * 0.8);
    add(socket, { ...iron, base: rusty }, 'metal');
    const blade = sweep(
      [tip.clone().addScaledVector(spearDir, 0.3), tip.clone().addScaledVector(spearDir, 4.5), tip.clone().addScaledVector(spearDir, 10)],
      (t, a) => {
        const w = 2.1 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.95)) ** 0.75 * (1 - t * 0.25) + 0.05;
        const ca = Math.cos(a), sa = Math.sin(a);
        const lens = (1 - Math.abs(ca)) ** 1.4;
        return [ca * w, sa * (0.08 + 0.42 * lens * (1 - t * 0.6))];
      },
      18, 12, { ref: side, caps: [0, 0.2] },
    );
    add(blade, { ...iron, base: rusty, edgeAt: [0.15, 0.7] }, 'metal');
    // Cord binding: a helix wrapped below the socket.
    const hel: Vector3[] = [];
    const ax2 = new Vector3().crossVectors(spearDir, side);
    const bs = tip.clone().addScaledVector(spearDir, -1.6);
    for (let i = 0; i <= 60; i++) {
      const s = i / 60;
      const ang = s * Math.PI * 2 * 8;
      hel.push(bs.clone().addScaledVector(spearDir, -s * 2.6).addScaledVector(side, Math.cos(ang) * 0.56).addScaledVector(ax2, Math.sin(ang) * 0.56));
    }
    add(sweep(hel, round(() => 0.17), 112, 4, { ref: spearDir, caps: [0.8, 0.8] }), cord);
    // Two dangling cord ends with a knot bead.
    for (const k of [0, 1]) {
      const o = bs.clone().addScaledVector(spearDir, -2.7).addScaledVector(side, 0.55);
      const pts2 = [o, o.clone().add(V(0.3 + k * 0.2, -1.2, 0.2 - k * 0.4)), o.clone().add(V(0.35 + k * 0.4, -2.6 - k * 0.6, 0.35 - k * 0.6))];
      add(sweep(pts2, round(() => 0.15), 6, 4, { caps: [0.5, 0.8] }), cord);
      if (k === 1) {
        const bead = new SphereGeometry(0.42, 10, 8);
        add(weldNormals(place(bead, pts2[2])), bone);
      }
    }
  }

  // Shield on the left forearm: jagged plank disc, iron rim band, rivets. Textured face.
  const shieldGroup = new Group();
  {
    const S0 = V(6.9, 13.6, 5.4);
    const nf = V(0.72, 0.1, 0.68).normalize();
    const q = facing(nf, V(0, 1, 0));
    const R = 6.3;
    const shape = new Shape();
    const sr = rng(12);
    const outline: Vector2[] = [];
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      const rr = R * (1 + (sr() - 0.5) * 0.05) - (i % 8 === 3 ? 0.35 : 0);
      outline.push(new Vector2(Math.cos(a) * rr, Math.sin(a) * rr));
    }
    shape.setFromPoints(outline);
    const depth = 0.7;
    const body = new ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.12, bevelSegments: 2, curveSegments: 4 });
    body.translate(0, 0, -depth);
    // UVs for the caps are shape coordinates; remap to 0..1.
    const uvb = body.attributes.uv;
    for (let i = 0; i < uvb.count; i++) uvb.setXY(i, uvb.getX(i) / (2 * R) + 0.5, uvb.getY(i) / (2 * R) + 0.5);
    const backMat = new MeshPhysicalMaterial({ map: shieldBack(), roughness: 0.75, specularIntensity: 0.3 });
    const faceGeo = new ShapeGeometry(shape, 6);
    const uvf = faceGeo.attributes.uv;
    for (let i = 0; i < uvf.count; i++) uvf.setXY(i, uvf.getX(i) / (2 * R) + 0.5, uvf.getY(i) / (2 * R) + 0.5);
    // Slight dish to the face.
    deform(faceGeo, (p) => { p.z = 0.14 + 0.25 * (1 - (p.x * p.x + p.y * p.y) / (R * R)); });
    const m1 = new Mesh(body, backMat);
    const m2 = new Mesh(faceGeo, new MeshPhysicalMaterial({ map: shieldFace(), roughness: 0.62, specularIntensity: 0.4, sheen: 0.15, sheenColor: '#ffffff' }));
    for (const m of [m1, m2]) { m.castShadow = true; m.receiveShadow = true; shieldGroup.add(m); }
    shieldGroup.position.copy(S0);
    shieldGroup.quaternion.copy(q);
    occ.push(place(body.clone(), S0, q));
    // Iron rim band and rivets, baked into the painted metal mesh.
    const band: Vector3[] = outline.map((p) => V(p.x * 1.0, p.y * 1.0, -0.2).applyQuaternion(q).add(S0));
    add(sweep(band, (_t, a) => [Math.cos(a) * 0.36, Math.sin(a) * 0.62], 80, 6, { closed: true, ref: (_t, c) => c.clone().sub(S0) }), { ...iron, base: col('#4a4a4c') }, 'metal');
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.2;
      const rv = new SphereGeometry(0.3, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2);
      rv.rotateX(Math.PI / 2);
      const lp = V(Math.cos(a) * (R - 0.75), Math.sin(a) * (R - 0.75), 0.3);
      add(weldNormals(place(rv, lp.applyQuaternion(q).add(S0), q)), iron, 'metal');
    }
  }

  // --- Paint, then merge per material.
  bakePaint(parts, occ, 1.6);
  const paintMat = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.66, specularIntensity: 0.38, sheen: 0.2, sheenRoughness: 0.75, sheenColor: '#ffffff' });
  const metalMat = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.4, specularIntensity: 0.7 });
  const glossMat = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06 });
  const mats: Record<MiniMat, Material> = { paint: paintMat, metal: metalMat, gloss: glossMat };
  const root = new Group();
  root.scale.setScalar(0.001 * (35 / 32));
  let tris = 0;
  for (const k of ['paint', 'metal', 'gloss'] as MiniMat[]) {
    const geos = parts.filter((p) => p.mat === k).map((p) => p.geo);
    if (!geos.length) continue;
    const g = merge(geos, true);
    const m = new Mesh(g, mats[k]);
    m.castShadow = true;
    m.receiveShadow = true;
    tris += triCount(g);
    root.add(m);
  }
  root.add(shieldGroup);
  shieldGroup.traverse((o) => { if ((o as Mesh).isMesh) tris += triCount((o as Mesh).geometry); });

  // Static grass tufts and loose flock: thin bent blades, dark roots to straw tips.
  {
    const pos: number[] = [], cols: number[] = [];
    const root0 = col('#2f3a12'), mid = col('#7a8a2a'), tipC = col('#d6cc78');
    const gr = rng(31);
    const blade = (x: number, z: number, h: number, lean: Vector3, w: number) => {
      const y = groundH(x, z) - 0.05;
      const side = V(-lean.z, 0, lean.x).normalize().multiplyScalar(w);
      const p0 = V(x, y, z), p1 = V(x + lean.x * h * 0.45, y + h * 0.55, z + lean.z * h * 0.45), p2 = V(x + lean.x * h * 1.1, y + h * 0.92, z + lean.z * h * 1.1);
      const a = p0.clone().add(side), b = p0.clone().sub(side), c = p1.clone().addScaledVector(side, 0.6), d = p1.clone().addScaledVector(side, -0.6);
      const k = 0.85 + gr() * 0.3;
      const c0 = root0.clone().multiplyScalar(k), c1 = mid.clone().multiplyScalar(k), c2 = tipC.clone().multiplyScalar(k);
      const push = (v: Vector3, cc: Color) => { pos.push(v.x, v.y, v.z); cols.push(cc.r, cc.g, cc.b); };
      push(a, c0); push(b, c0); push(c, c1);
      push(b, c0); push(d, c1); push(c, c1);
      push(c, c1); push(d, c1); push(p2, c2);
    };
    const tufts: [number, number, number][] = [[-9.6, 4.8, 3.4], [9.8, 4.4, 3.0], [-4.2, -10.6, 2.8], [3.4, -2.0, 2.0], [0.4, 11.2, 2.6], [-11.4, -3.6, 2.2]];
    for (const [tx, tz, hh] of tufts) {
      for (let i = 0; i < 30; i++) {
        const a = gr() * Math.PI * 2, d = Math.sqrt(gr()) * 0.9;
        const lean = V(Math.cos(a), 0, Math.sin(a)).multiplyScalar(0.25 + d * 0.5);
        blade(tx + Math.cos(a) * d, tz + Math.sin(a) * d, hh * (0.6 + gr() * 0.5), lean, 0.09);
      }
    }
    for (let i = 0; i < 140; i++) {
      const a = gr() * Math.PI * 2, d = Math.sqrt(gr()) * 13.6;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (Math.hypot(x - 7.2, z + 5.6) < 3.2) continue;
      const la = gr() * Math.PI * 2;
      blade(x, z, 0.6 + gr() * 0.8, V(Math.cos(la), 0, Math.sin(la)).multiplyScalar(0.6), 0.06);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(cols), 3));
    g.computeVertexNormals();
    // Blades read best lit as if facing up.
    const nn = g.attributes.normal;
    for (let i = 0; i < nn.count; i++) nn.setXYZ(i, nn.getX(i) * 0.4, 1, nn.getZ(i) * 0.4);
    const grass = new Mesh(g, new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.85, side: DoubleSide, specularIntensity: 0.2 }));
    grass.receiveShadow = true;
    tris += triCount(g);
    root.add(grass);
  }

  const g = new Group();
  g.add(root);
  g.name = 'goblin_mini';
  g.userData.triangles = Math.round(tris);
  return g;
}

// ---------------------------------------------------------------------------
// Lucky cat

/** Tapered brush stroke along a quadratic curve. */
function brush(ctx: CanvasRenderingContext2D, pts: [number, number, number, number, number, number], w0: number, w1: number, steps = 24): void {
  const [x0, y0, cx, cy, x1, y1] = pts;
  const P = (t: number) => [(1 - t) ** 2 * x0 + 2 * (1 - t) * t * cx + t * t * x1, (1 - t) ** 2 * y0 + 2 * (1 - t) * t * cy + t * t * y1];
  const left: number[][] = [], right: number[][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const [x, y] = P(t);
    const [xa, ya] = P(Math.min(1, t + 0.01));
    const [xb, yb] = P(Math.max(0, t - 0.01));
    let dx = xa - xb, dy = ya - yb;
    const l = Math.hypot(dx, dy) || 1;
    dx /= l; dy /= l;
    // Swell then taper, like a loaded brush lifted off at the end.
    const w = (w0 + (w1 - w0) * t) * (0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, t * 1.2 + 0.1))) * 0.5;
    left.push([x - dy * w, y + dx * w]);
    right.push([x + dy * w, y - dx * w]);
  }
  ctx.beginPath();
  ctx.moveTo(left[0][0], left[0][1]);
  for (const p of left) ctx.lineTo(p[0], p[1]);
  for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i][0], right[i][1]);
  ctx.closePath();
  ctx.fill();
}

/** The painted face, in head-front projection: x in [-W, W] mm, y in [-Hh, Hh] mm about the head centre. */
const FACE_W = 34, FACE_H = 31;
function catFace(): CanvasTexture {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.translate(S / 2, S / 2);
  ctx.scale(S / (2 * FACE_W), -S / (2 * FACE_H));
  // Blush on the cheeks.
  for (const s of [-1, 1]) {
    const g = ctx.createRadialGradient(s * 19, -8, 0, s * 19, -8, 7);
    g.addColorStop(0, 'rgba(240,120,130,0.32)');
    g.addColorStop(1, 'rgba(240,120,130,0)');
    ctx.fillStyle = g;
    ctx.fillRect(s * 19 - 8, -16, 16, 16);
  }
  // Eyes: almond, black outline, gold iris with a green rim, slit pupil and a white catch-light.
  for (const s of [-1, 1]) {
    ctx.save();
    ctx.translate(s * 11.5, 2.5);
    ctx.rotate(s * 0.12);
    const almond = () => {
      ctx.beginPath();
      ctx.moveTo(-6, 0);
      ctx.bezierCurveTo(-3.5, 5.2, 3.5, 5.2, 6, 0.4);
      ctx.bezierCurveTo(3.5, -4.6, -3.5, -4.6, -6, 0);
      ctx.closePath();
    };
    ctx.fillStyle = '#101010';
    ctx.save();
    ctx.scale(1.16, 1.2);
    almond();
    ctx.fill();
    ctx.restore();
    const ir = ctx.createRadialGradient(0, 0, 0.5, 0, 0, 5.5);
    ir.addColorStop(0, '#f6d44a');
    ir.addColorStop(0.65, '#e2a52a');
    ir.addColorStop(1, '#5a8a3a');
    ctx.fillStyle = ir;
    almond();
    ctx.fill();
    ctx.fillStyle = '#0a0a0a';
    ctx.beginPath();
    ctx.ellipse(0, 0.2, 1.25, 3.7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.beginPath();
    ctx.arc(-s * 1.6 - 0.2, 1.6, 0.75, 0, Math.PI * 2);
    ctx.fill();
    // Upper lash flick.
    ctx.fillStyle = '#101010';
    brush(ctx, [s * 5.5, 1.2, s * 8, 3.2, s * 9.2, 4.4], 1.4, 0.2, 12);
    ctx.restore();
    // Red brows: two short dabs.
    ctx.fillStyle = '#c8202a';
    brush(ctx, [s * 7, 11.5, s * 10.5, 13.5, s * 15, 12], 1.9, 0.5, 16);
    brush(ctx, [s * 11.5, 15, s * 13.5, 16, s * 16, 15], 1.3, 0.3, 12);
  }
  // Nose and mouth.
  ctx.fillStyle = '#e0505a';
  ctx.beginPath();
  ctx.moveTo(-2.4, -5.0);
  ctx.quadraticCurveTo(0, -4.2, 2.4, -5.0);
  ctx.quadraticCurveTo(0.6, -7.6, 0, -7.8);
  ctx.quadraticCurveTo(-0.6, -7.6, -2.4, -5.0);
  ctx.fill();
  ctx.fillStyle = '#181010';
  brush(ctx, [0, -7.6, 0, -8.6, 0, -9.4], 0.7, 0.6, 6);
  for (const s of [-1, 1]) brush(ctx, [0, -9.2, s * 2.2, -11.4, s * 4.6, -9.6], 0.75, 0.35, 14);
  // Little red open mouth under the line.
  ctx.fillStyle = '#c8202a';
  ctx.beginPath();
  ctx.ellipse(0, -11.4, 1.6, 1.0, 0, 0, Math.PI * 2);
  ctx.fill();
  // Whiskers: three tapered strokes per side, flicked outward.
  ctx.fillStyle = '#141414';
  for (const s of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      const y0 = -6.2 - k * 1.8;
      brush(ctx, [s * 7.5, y0, s * 17, y0 + 1.6 - k * 1.6, s * 29, y0 + 2.2 - k * 3.4], 0.9, 0.15, 20);
    }
  }
  // Two little fur tufts painted at the crown.
  ctx.fillStyle = '#141414';
  for (const s of [-1, 1]) brush(ctx, [s * 2.2, 24.5, s * 2.8, 22.5, s * 1.9, 20.8], 0.55, 0.15, 10);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Koban face: hammered gold with characters (千萬両) and the mint marks. */
function kobanFace(): { map: CanvasTexture; bump: CanvasTexture } {
  const W = 256, H = 384;
  const draw = (bump: boolean) => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = bump ? '#808080' : '#fff4d8';
    ctx.fillRect(0, 0, W, H);
    // Hammer marks: horizontal striations.
    for (let y = 6; y < H; y += 9) {
      ctx.fillStyle = bump ? 'rgba(40,40,40,0.5)' : 'rgba(150,100,30,0.18)';
      ctx.fillRect(0, y, W, 2.5);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 74px "Yu Mincho", "MS Mincho", "Hiragino Mincho ProN", "Noto Serif JP", serif';
    const chars = ['千', '萬', '両'];
    chars.forEach((ch, i) => {
      const y = 92 + i * 92;
      if (bump) {
        ctx.fillStyle = '#ffffff';
        ctx.fillText(ch, W / 2, y);
      } else {
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.fillText(ch, W / 2 - 2, y - 2);
        ctx.fillStyle = '#6a3c08';
        ctx.fillText(ch, W / 2, y);
      }
    });
    // Mint stamps top and bottom.
    for (const y of [26, H - 26]) {
      ctx.strokeStyle = bump ? '#ffffff' : '#7a4a10';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(W / 2, y, 16, 12, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    const t = new CanvasTexture(c);
    if (!bump) t.colorSpace = SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  return { map: draw(false), bump: draw(true) };
}

/** "招福" (beckoning fortune) for the plinth front. */
function plinthText(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 50px "Yu Mincho", "MS Mincho", "Hiragino Mincho ProN", "Noto Serif JP", serif';
  ctx.fillStyle = '#8a0e12';
  ctx.fillText('招 福', 128, 34);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A glazed porcelain maneki-neko that waves; click for a burst of luck. */
export function luckyCat(fx: FloatText): { group: Group; paw: Group; click(now: number): void; update(t: number): void } {
  const g = new Group();
  const root = new Group();
  root.scale.setScalar(0.001);
  g.add(root);
  let tris = 0;
  const glaze = (color: string, extra: Partial<ConstructorParameters<typeof MeshPhysicalMaterial>[0]> = {}) => new MeshPhysicalMaterial({
    color, roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.28, specularIntensity: 0.4, ior: 1.5,
    sheen: 0.25, sheenRoughness: 0.5, sheenColor: '#fff8f0', ...extra,
  });
  const porcelain = glaze('#ffffff', { vertexColors: true });
  const redGlaze = glaze('#b4161e', { roughness: 0.3 });
  const pinkGlaze = glaze('#f3a3ad');
  const gold = new MeshPhysicalMaterial({ color: '#e9b64c', metalness: 1, roughness: 0.24, clearcoat: 0.4, clearcoatRoughness: 0.25 });
  const darkGold = new MeshPhysicalMaterial({ color: '#2a1a08', metalness: 0.6, roughness: 0.5 });
  const white = col('#f8f4ec'), red = col('#b4161e');
  const paintWhite = (geo: BufferGeometry, fn?: (p: Vector3, n: Vector3, i: number) => Color) => {
    const p = geo.attributes.position, n = geo.attributes.normal;
    const out = new Float32Array(p.count * 3);
    const pv = new Vector3(), nv = new Vector3();
    for (let i = 0; i < p.count; i++) {
      const c = fn ? fn(pv.fromBufferAttribute(p, i), nv.fromBufferAttribute(n, i), i) : white;
      out[i * 3] = c.r; out[i * 3 + 1] = c.g; out[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new BufferAttribute(out, 3));
    return geo;
  };
  const M = (geo: BufferGeometry, mat: Material, parent: Group = root) => {
    const m = new Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    tris += triCount(geo);
    return m;
  };

  // --- Gold plinth with a stepped top and "招福" on the front.
  const PH = 9, PT = 2.6;
  M(new RoundedBoxGeometry(80, PH, 66, 4, 3).translate(0, PH / 2, 0), gold);
  M(new RoundedBoxGeometry(72, PT + 1, 58, 4, 1.6).translate(0, PH + PT / 2 - 0.5, 0), gold);
  const text = new Mesh(new PlaneGeometry(34, 8.5), new MeshPhysicalMaterial({
    map: plinthText(), transparent: true, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.2, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false,
  }));
  text.position.set(0, PH / 2, 33.02);
  root.add(text);
  const y0 = PH + PT; // the cat sits here

  // --- Body: a lathe pear, flattened front-to-back, with haunches and a chest.
  const prof = new SplineCurve([
    [0, 0], [26, 0], [29.5, 1.6], [30.6, 6.5], [30, 14], [28, 24], [24.6, 33], [20, 40], [15, 45.5], [8, 49.5], [0, 51],
  ].map(([x, y]) => new Vector2(x, y))).getPoints(30);
  prof[0].set(0, 0);
  const bodyDeform = (p: Vector3) => {
    const zf = p.z > 0 ? 0.86 : 0.8;
    p.z *= zf;
    // Haunches bulge at the lower back sides.
    for (const s of [-1, 1]) {
      const d2 = ((p.x - s * 21) / 11) ** 2 + ((p.y - 11) / 10) ** 2 + ((p.z + 5) / 12) ** 2;
      const k = Math.exp(-d2) * 3.2;
      p.x += s * k * 0.8;
      p.z -= k * 0.4;
    }
    // Chest pushed forward under the chin.
    p.z += 2.2 * Math.exp(-(((p.y - 34) / 9) ** 2)) * smooth(0, 15, p.z);
  };
  const bodyR = (y: number) => {
    for (let i = 1; i < prof.length; i++) {
      if (prof[i].y >= y) {
        const a = prof[i - 1], b = prof[i];
        return a.x + ((b.x - a.x) * (y - a.y)) / Math.max(1e-6, b.y - a.y);
      }
    }
    return 0;
  };
  /** Point on the deformed body surface at height y and azimuth phi (0 = front), pushed out by off. */
  const bodySurf = (y: number, phi: number, off = 0) => {
    const r = bodyR(y);
    const p = V(Math.sin(phi) * r, y, Math.cos(phi) * r);
    bodyDeform(p);
    const o = V(p.x, 0, p.z).normalize();
    return p.addScaledVector(o, off).add(V(0, y0, 0));
  };
  const body = new LatheGeometry(prof, 48);
  deform(body, bodyDeform);
  body.translate(0, y0, 0);
  M(paintWhite(weldNormals(body)), porcelain);

  // Front feet peeking out at the bottom, with two toe grooves each.
  for (const s of [-1, 1]) {
    const f = new SphereGeometry(1, 18, 12);
    deform(f, (p) => {
      const groove = 1 - 0.07 * (gauss(p.x, -0.3, 0.08) + gauss(p.x, 0.3, 0.08)) * smooth(0.2, 0.8, p.z);
      p.set(p.x * 7.2 * groove, p.y * 5.4 * groove, p.z * 8.4);
    });
    const fp = bodySurf(4, s * 0.38, -3.5);
    M(paintWhite(weldNormals(place(f, V(fp.x, y0 + 4.4, fp.z)))), porcelain);
  }

  // Tail curled around the right side on the plinth.
  {
    const pts = [2.75, 2.4, 2.05, 1.7, 1.4].map((phi, i) => bodySurf(3.6 + i * 0.3, phi, 3.0));
    pts.push(bodySurf(6.5, 1.15, 2.4));
    M(paintWhite(sweep(pts, round((t) => 4.3 - 1.6 * t), 20, 12, { ref: V(0, 1, 0), caps: [0.6, 1] })), porcelain);
  }

  // --- Head: big, wide, fat-cheeked, a little muzzle.
  const HC = V(0, y0 + 63, 3);
  const headDeform = (u: Vector3) => {
    const d = u.clone();
    let r = 1;
    r += 0.09 * gauss(d.y, -0.38, 0.32) * smooth(0.35, 0.95, Math.abs(d.x)); // jowls
    r += 0.07 * Math.exp(-((d.x ** 2) + (d.y + 0.3) ** 2 + (d.z - 0.93) ** 2) / 0.07); // muzzle
    r -= 0.035 * smooth(0.25, 0.8, d.y) * smooth(0.2, 0.9, d.z); // flatter brow
    const p = d.multiplyScalar(r);
    if (p.y < -0.7) p.y = -0.7 + (p.y + 0.7) * 0.75;
    return p.set(p.x * 33.5, p.y * 27.5, p.z * 27);
  };
  const headGeo = new SphereGeometry(1, 56, 40);
  deform(headGeo, (p) => p.copy(headDeform(p)));
  headGeo.translate(HC.x, HC.y, HC.z);
  M(paintWhite(weldNormals(headGeo)), porcelain);
  // Hand-painted face: a shell over the front of the head with planar UVs.
  {
    const src = headGeo;
    const p = src.attributes.position, n = src.attributes.normal;
    const idx = src.index!.array;
    const pos: number[] = [], nrm: number[] = [], uv: number[] = [];
    const map = new Map<number, number>();
    const out: number[] = [];
    const use = (i: number) => {
      let k = map.get(i);
      if (k !== undefined) return k;
      k = pos.length / 3;
      map.set(i, k);
      const off = 0.06;
      pos.push(p.getX(i) + n.getX(i) * off, p.getY(i) + n.getY(i) * off, p.getZ(i) + n.getZ(i) * off);
      nrm.push(n.getX(i), n.getY(i), n.getZ(i));
      uv.push((p.getX(i) - HC.x) / (2 * FACE_W) + 0.5, (p.getY(i) - HC.y) / (2 * FACE_H) + 0.5);
      return k;
    };
    for (let f = 0; f < idx.length; f += 3) {
      const a = idx[f], b = idx[f + 1], c = idx[f + 2];
      if ([a, b, c].some((i) => p.getZ(i) - HC.z < 4 || n.getZ(i) < 0.12)) continue;
      out.push(use(a), use(b), use(c));
    }
    const shell = new BufferGeometry();
    shell.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    shell.setAttribute('normal', new BufferAttribute(new Float32Array(nrm), 3));
    shell.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    shell.setIndex(out);
    const face = M(shell, glaze('#ffffff', { map: catFace(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    face.castShadow = false;
  }
  // Ears: thick, cupped triangles with red glazed insides.
  for (const s of [-1, 1]) {
    const b = headDeform(V(s * 0.5, 0.8, 0.05).normalize()).add(HC).add(V(-s * 2, -4, 0));
    const pts = [b, b.clone().add(V(s * 3.2, 11, 0.6)), b.clone().add(V(s * 6.4, 19.5, 1.2))];
    const ear = sweep(pts, (t, a) => {
      const ca = Math.cos(a), sa = Math.sin(a);
      const w = 11.5 * (1 - t) ** 0.85 + 0.9;
      const th = 5.2 * (1 - t) + 1.1;
      let v = th * sa;
      if (sa > 0) v -= 0.75 * th * sa * sa * smooth(1, 0.55, Math.abs(ca));
      return [ca * w, v];
    }, 14, 22, { ref: V(-1, 0, 0), caps: [0, 0.6] });
    const c = new Color();
    paintWhite(ear, (_p, _n, i) => {
      const ta = ear.userData.ta as Float32Array;
      const t = ta[i * 2], a = ta[i * 2 + 1];
      const inner = smooth(0.15, 0.5, Math.sin(a)) * smooth(0.82, 0.62, Math.abs(Math.cos(a))) * smooth(0.9, 0.7, t) * smooth(0.0, 0.12, t);
      return c.copy(white).lerp(red, inner);
    });
    M(ear, porcelain);
  }

  // --- Red collar with a gold bell under the chin.
  {
    const pts: Vector3[] = [];
    for (let j = 0; j < 28; j++) {
      const phi = (j / 28) * Math.PI * 2;
      const y = 41.5 + 2.5 * Math.cos(phi); // dips at the back... rises at the front: under the chin
      pts.push(bodySurf(44 - 4.5 * (0.5 + 0.5 * Math.cos(phi)) + 0 * y, phi, 1.2));
    }
    M(sweep(pts, (_t, a) => [Math.cos(a) * 1.6, Math.sin(a) * 3.0], 56, 10, { closed: true, ref: (_t, c) => V(c.x, 0, c.z) }), redGlaze);
    const front = bodySurf(39.5, 0, 1.2);
    const bellC = front.clone().add(V(0, -5.2, 4.2));
    const bell = new SphereGeometry(5.4, 20, 14);
    deform(bell, (p) => {
      const u = p.clone().normalize();
      p.multiplyScalar(1 - 0.05 * gauss(u.y, -0.12, 0.06)); // girdle groove
      if (u.y < -0.75) p.y *= 0.95;
    });
    M(place(bell, bellC), gold);
    M(weldNormals(place(new SphereGeometry(0.9, 10, 8).scale(1.6, 3.2, 0.6), bellC.clone().add(V(0, -3.3, 4.6)), facing(V(0, -0.6, 1)))), darkGold);
    M(weldNormals(place(new SphereGeometry(1.1, 10, 8).scale(1, 1, 1), bellC.clone().add(V(0, -2.2, 5.0)))), darkGold);
    const loop = sweep(Array.from({ length: 12 }, (_, i) => bellC.clone().add(V(0, 5.6 + 1.6 * Math.sin((i / 12) * Math.PI * 2), 1.6 * Math.cos((i / 12) * Math.PI * 2)))), round(() => 0.7), 24, 8, { closed: true, ref: V(1, 0, 0) });
    M(loop, gold);
  }

  // --- Koban held against the chest by the right paw.
  {
    const center = bodySurf(16.5, -0.32, 2.4);
    const dir = V(center.x, 0, center.z).normalize().lerp(V(0, 0.32, 1), 0.5).normalize();
    const q = facing(dir);
    const rx = 12, ry = 17.5;
    const shape = new Shape();
    shape.absellipse(0, 0, rx, ry, 0, Math.PI * 2, false, 0);
    const coin = new ExtrudeGeometry(shape, { depth: 1.6, bevelEnabled: true, bevelThickness: 0.7, bevelSize: 0.9, bevelSegments: 3, curveSegments: 32 });
    coin.translate(0, 0, -0.8);
    M(weldNormals(place(coin, center, q)), gold);
    const { map, bump } = kobanFace();
    const faceGeo = new ShapeGeometry(shape, 32);
    const uv = faceGeo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) / (2 * rx)) * 0.86 + 0.5, (uv.getY(i) / (2 * ry)) * 0.94 + 0.5);
    faceGeo.translate(0, 0, 1.55);
    const fm = M(place(faceGeo, center, q), new MeshPhysicalMaterial({ color: '#e9b64c', map, bumpMap: bump, bumpScale: 1.2, metalness: 1, roughness: 0.26 }));
    fm.castShadow = false;
    // Raised rim.
    const rimPts = Array.from({ length: 40 }, (_, i) => {
      const a = (i / 40) * Math.PI * 2;
      return V(Math.cos(a) * (rx - 0.6), Math.sin(a) * (ry - 0.6), 1.6).applyQuaternion(q).add(center);
    });
    M(sweep(rimPts, round(() => 0.75), 64, 6, { closed: true, ref: (_t, c) => c.clone().sub(center) }), gold);
    // Right arm and paw curled over the coin's upper edge.
    const coinTop = V(-3, ry - 2, 3).applyQuaternion(q).add(center);
    const arm = sweep([bodySurf(42, -0.95, -5), bodySurf(36, -0.7, 0.5), coinTop.clone().add(V(-4, 4, -2)), coinTop.clone().add(V(0, 1.5, 0))],
      round((t) => 7.2 - 1.6 * t), 16, 18, { ref: V(1, 0, 0), caps: [0, 0] });
    M(paintWhite(arm), porcelain);
    const pawG = new SphereGeometry(1, 20, 14);
    deform(pawG, (p) => {
      const groove = 1 - 0.06 * (gauss(p.x, -0.3, 0.07) + gauss(p.x, 0.3, 0.07)) * smooth(0.1, 0.7, p.z + p.y * 0.5);
      p.set(p.x * 7.4 * groove, p.y * 6.2, p.z * 7.4 * groove);
    });
    M(paintWhite(weldNormals(place(pawG, coinTop.clone().add(V(0, 1.4, 1.5)), facing(dir.clone().add(V(0, -0.5, 0)))))), porcelain);
  }

  // --- Raised beckoning paw on a pivot at the left shoulder; a wrist sub-pivot curls the paw.
  // The shoulder frame is turned 90° about y, so paw.rotation.z (the existing wave) swings the arm
  // forward and back about the cat's x axis, the real beckoning motion, clear of the cheek. Geometry
  // is written in cat space relative to the shoulder and rotated into the paw's frame.
  const paw = new Group();
  const shoulderFrame = new Group();
  shoulderFrame.position.set(21, y0 + 41, 9);
  shoulderFrame.rotation.y = Math.PI / 2;
  shoulderFrame.add(paw);
  root.add(shoulderFrame);
  const toPaw = new Matrix4().makeRotationY(-Math.PI / 2);
  {
    const arm = sweep([V(-3, -6, -3), V(5, 5, 2), V(13.5, 15, 7.5), V(18, 24, 11.5)], round((t) => 7.0 - 1.6 * t), 18, 18, { ref: V(0, 0, 1), caps: [0.6, 0] });
    M(paintWhite(arm.applyMatrix4(toPaw)), porcelain, paw);
    const wrist = new Group();
    wrist.position.copy(V(18, 24, 11.5).applyMatrix4(toPaw));
    paw.add(wrist);
    wrist.userData.isWrist = true;
    const pg = new SphereGeometry(1, 22, 16);
    deform(pg, (p) => {
      const groove = 1 - 0.06 * (gauss(p.x, -0.3, 0.07) + gauss(p.x, 0.3, 0.07)) * smooth(0.2, 0.8, p.y);
      p.set(p.x * 7.6 * groove, p.y * 8.2, p.z * (p.z > 0 ? 6.0 : 6.6));
      // Fingers curl forward at the top: the beckoning gesture.
      p.z += 2.4 * smooth(2, 8, p.y);
    });
    M(paintWhite(weldNormals(place(pg, V(0.5, 6.5, 0.5)).applyMatrix4(toPaw))), porcelain, wrist);
    // Pink paw pads on the palm.
    const pad = (x: number, y: number, z: number, sx: number, sy: number) => {
      const pd = new SphereGeometry(1, 10, 8);
      deform(pd, (p) => p.set(p.x * sx, p.y * sy, p.z * 0.9));
      M(weldNormals(place(pd, V(x, y, z), facing(V(0, 0.1, 1))).applyMatrix4(toPaw)), pinkGlaze, wrist);
    };
    pad(0.5, 4.8, 6.6, 3.2, 2.6);
    for (const k of [-1, 0, 1]) pad(0.5 + k * 3.3, 9.6 - Math.abs(k) * 0.9, 6.6 + 1.2 - Math.abs(k) * 0.6, 1.25, 1.45);
  }
  const wrist = paw.children.find((o) => o.userData.isWrist) as Group;

  g.name = 'lucky_cat';
  g.userData.triangles = tris;
  let fastUntil = 0;
  return {
    group: g,
    paw,
    click(now) {
      fastUntil = now + 2.2;
      fx.spawn('lucky!', g.localToWorld(new Vector3(0, 0.15, 0)), { color: '#ffd76a', now, size: 0.04 });
    },
    update(t) {
      const fast = t < fastUntil;
      const ph = t * (fast ? 14 : 3);
      paw.rotation.z = -0.25 + Math.sin(ph) * (fast ? 0.55 : 0.35);
      // Paw-local z is the cat's x axis: positive curls the paw forward and down.
      wrist.rotation.z = 0.12 + Math.sin(ph - 0.7) * (fast ? 0.35 : 0.22);
    },
  };
}

