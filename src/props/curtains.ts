import {
  BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, CylinderGeometry, DoubleSide, Euler, Float32BufferAttribute, Group,
  LatheGeometry, Matrix4, Mesh, MeshStandardMaterial, NoColorSpace, Quaternion, RepeatWrapping, SphereGeometry, TorusGeometry,
  TubeGeometry, Vector2, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SkyState } from '../time/skyState';

export interface WindowRect { x0: number; x1: number; y0: number; y1: number }

export interface Curtains {
  group: Group;
  /** Called every frame with the sky state (e.g. for backlit translucency). */
  applySky(s: SkyState): void;
}

/*
 * Heavy oxblood cotton-velvet drapes with a champagne sateen lining, on a brass rod.
 *
 * Draw calls / shaders: every soft part (both panels, rolled hems, lining piping, the tie-back
 * band and its tassel) is merged into ONE mesh with ONE patched MeshStandardMaterial; every brass
 * part (rod, socket, finial, brackets, rings, hook) is ONE plain MeshStandardMaterial mesh. The
 * velvet shader reads a per-vertex `aFab` = (lining mix, sky translucency, baked occlusion) and
 * shows the lining on back faces, so the face cloth, lining, braid and tassel need no extra
 * materials or shader variants.
 *
 * Panel geometry: a parametric sheet, u across the fabric (outer edge → leading edge), v from the
 * heading down to the hem. At the top the fabric is gathered into stiff pinch pleats at each ring
 * (three small fingers stitched at the base of a buckram heading); below the stitching each pinch
 * releases into a deep "organ pipe" fold: broad rounded crests and tight dark valleys (a trochoid
 * cross-section). Where the span narrows at the tie-back the same fabric squeezes into a tight
 * bundle and blooms out again below. The leading edge rolls over towards the room lower down,
 * so the lining shows as a pale turned edge.
 */

const COLS = 104;
/** Texture tile size (metres of fabric per texture repeat). */
const TILE = 0.3;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const smooth = (t: number) => {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/* ------------------------------------------------------------------ textures */

/**
 * Tileable cotton-velvet pile, generated synchronously so the material compiles once with all its
 * maps: a grey albedo factor (the dye colour is applied in the shader) and a matching normal map.
 * Crushed-pile patches, soft hanging creases ("crush marks"), nap streaks and fine pile grain.
 */
function velvetTextures(): { map: CanvasTexture; normal: CanvasTexture } {
  const N = 512;
  const r = rng(11);
  const H = new Float32Array(N * N);
  const A = new Float32Array(N * N);
  const wrap = (x: number, y: number) => (((y % N) + N) % N) * N + (((x % N) + N) % N);

  // Crushed pile: low-frequency tileable noise, squashed into soft blotches.
  const waves = Array.from({ length: 10 }, (_, i) => ({
    kx: Math.round((r() - 0.5) * (4 + i)),
    ky: Math.round((r() - 0.5) * (5 + i * 1.4)) || 1,
    ph: r() * Math.PI * 2,
    a: 1 / (1 + i * 0.5),
  }));
  const aSum = waves.reduce((s, w) => s + w.a, 0);
  // Nap streaks: integer-frequency vertical stripes whose phase wanders with y (still tileable).
  const streaks = Array.from({ length: 7 }, () => ({
    f: 18 + Math.floor(r() * 70), ph: r() * Math.PI * 2, m: 1 + Math.floor(r() * 3), w: 0.4 + r() * 0.8, a: 0.4 + r() * 0.6,
  }));
  for (let y = 0; y < N; y++) {
    const ky = y / N;
    for (let x = 0; x < N; x++) {
      const kx = x / N;
      let c = 0;
      for (const w of waves) c += w.a * Math.sin((w.kx * kx + w.ky * ky) * Math.PI * 2 + w.ph);
      const patch = Math.tanh((c / aSum) * 3.4);
      let st = 0;
      for (const s of streaks) st += s.a * Math.sin(Math.PI * 2 * s.f * kx + s.ph + s.w * Math.sin(Math.PI * 2 * s.m * ky));
      const i = y * N + x;
      H[i] = patch * 0.55;
      A[i] = 1 + 0.16 * patch + 0.035 * st;
    }
  }
  // Crush marks: soft creases from hanging and handling, mostly running down the drop.
  for (let m = 0; m < 34; m++) {
    const cx = r() * N;
    const cy = r() * N;
    const ang = Math.PI / 2 + (r() - 0.5) * (r() < 0.75 ? 0.7 : 2.4);
    const len = 30 + r() * 170;
    const w = 2.5 + r() * 5;
    const amp = ((r() < 0.6 ? -1 : 1) * (0.1 + 0.22 * r())) / (1.77 * w);
    const bend = (r() - 0.5) * 0.02;
    const R = Math.ceil(w * 2.2);
    let px = cx;
    let py = cy;
    let a = ang;
    for (let s = 0; s < len; s++) {
      a += bend;
      px += Math.cos(a);
      py += Math.sin(a);
      const taper = Math.sin((Math.PI * s) / len);
      for (let dy = -R; dy <= R; dy++) {
        for (let dx = -R; dx <= R; dx++) {
          const g = Math.exp(-(dx * dx + dy * dy) / (w * w)) * taper * amp;
          const k = wrap(Math.round(px) + dx, Math.round(py) + dy);
          H[k] += g;
          A[k] += g * 0.18; // creases: pile flattened along the ridge reads a touch lighter
        }
      }
    }
  }
  // Pile grain: per-pixel noise, lightly blurred.
  const G = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) G[i] = r() - 0.5;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let s = 0;
      for (let d = -1; d <= 1; d++) s += G[wrap(x + d, y)] + G[wrap(x, y + d)];
      const i = y * N + x;
      H[i] += s * 0.025;
      A[i] += s * 0.035 + G[i] * 0.06;
    }
  }

  const mk = () => {
    const c = document.createElement('canvas');
    c.width = c.height = N;
    return c;
  };
  const mapC = mk();
  const nrmC = mk();
  const mapI = new ImageData(N, N);
  const nrmI = new ImageData(N, N);
  const strength = 2.6;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const o = i * 4;
      const v = Math.min(255, Math.max(0, 0.8 * A[i] * 255));
      mapI.data[o] = mapI.data[o + 1] = mapI.data[o + 2] = v;
      mapI.data[o + 3] = 255;
      const gx = H[wrap(x + 1, y)] - H[wrap(x - 1, y)];
      const gy = H[wrap(x, y + 1)] - H[wrap(x, y - 1)];
      let nx = -gx * strength;
      let ny = gy * strength; // canvas y is down, texture v is up
      let nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l; nz /= l;
      nrmI.data[o] = (nx * 0.5 + 0.5) * 255;
      nrmI.data[o + 1] = (ny * 0.5 + 0.5) * 255;
      nrmI.data[o + 2] = (nz * 0.5 + 0.5) * 255;
      nrmI.data[o + 3] = 255;
    }
  }
  mapC.getContext('2d')!.putImageData(mapI, 0, 0);
  nrmC.getContext('2d')!.putImageData(nrmI, 0, 0);
  const tex = (c: HTMLCanvasElement) => {
    const t = new CanvasTexture(c);
    t.colorSpace = NoColorSpace;
    t.wrapS = t.wrapT = RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  return { map: tex(mapC), normal: tex(nrmC) };
}

/* ------------------------------------------------------------------ material */

interface Velvet {
  mat: MeshStandardMaterial;
  back: Color;
}

/**
 * Cotton velvet: Lambert-ish base that goes darker where you look straight down the pile, a pale
 * rose sheen where the cloth turns away from you (the inverted-Fresnel look that sells velvet),
 * baked fold occlusion, sky glow transmitted through thin cloth, and a smooth satin lining.
 */
function velvetMaterial(): Velvet {
  const { map, normal } = velvetTextures();
  const mat = new MeshStandardMaterial({
    color: '#ffffff', map, normalMap: normal, roughness: 0.92, metalness: 0, side: DoubleSide,
  });
  mat.name = 'velvet';
  const back = new Color(0, 0, 0);
  const uniforms = {
    uFace: { value: new Color('#4e1019') },
    uLining: { value: new Color('#8f7a62') },
    uGold: { value: new Color('#a27630') },
    uSheen: { value: new Color('#d48b78').multiplyScalar(0.8) },
    uBack: { value: back },
  };
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aFab;\nvarying vec3 vFab;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFab = aFab;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uFace, uLining, uGold, uSheen, uBack;\nvarying vec3 vFab;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        // Back faces are the lining; vFab.x paints lining (1) or gold silk (2) parts on the front.
        float lining = max(min(vFab.x, 1.0), gl_FrontFacing ? 0.0 : 1.0);
        vec3 fabCol = vFab.x > 1.0 ? mix(uLining, uGold, vFab.x - 1.0) : mix(uFace, uLining, lining);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8), lining * 0.7);
        diffuseColor.rgb *= fabCol * (vFab.z * 1.25);
        // Gold silk (tassel, cord, piping): hundreds of fine plied threads, not a smooth casting. Two beat
        // frequencies so the strands don't read as a regular comb; the gaps between threads fall dark.
        float gold = clamp(vFab.x - 1.0, 0.0, 1.0);
        float thr = 0.5 + 0.5 * sin(vMapUv.x * 560.0 + sin(vMapUv.x * 61.0) * 2.0);
        diffuseColor.rgb *= mix(1.0, 0.55 + 0.6 * thr * thr, gold);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.42, lining);
        roughnessFactor = mix(roughnessFactor, 0.62, clamp(vFab.x - 1.0, 0.0, 1.0));`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(mix(normal, nonPerturbedNormal, lining * 0.75));`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          float nv = saturate(dot(normal, geometryViewDir));
          float rim = pow(1.0 - nv, 2.0);
          float pile = 1.0 - lining;
          vec3 irr = (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) / max(diffuseColor.rgb, vec3(1e-3));
          // Looking straight down the pile the light is swallowed; at grazing angles the fibre
          // sides scatter a pale sheen.
          float facing = mix(1.0, 0.58 + 0.42 * (1.0 - nv * nv), pile);
          reflectedLight.directDiffuse *= facing;
          reflectedLight.indirectDiffuse *= facing;
          reflectedLight.directDiffuse += irr * uSheen * (rim * pile * vFab.z * vFab.z);
          reflectedLight.directSpecular *= mix(0.35, 1.0, lining);
          // Sky glow through the thin cloth, strongest where it is seen edge-on.
          totalEmissiveRadiance += uBack * vFab.y * (0.3 + 0.7 * rim) * mix(1.0, 0.5, lining);
        }`);
  };
  mat.customProgramCacheKey = () => 'nd-velvet-3';
  return { mat, back };
}

/* ------------------------------------------------------------------ helpers */

/** Stamp the per-vertex fabric attribute (lining mix, sky translucency, occlusion). */
function withFab(g: BufferGeometry, lining: number, back = 0, ao = 0.9): BufferGeometry {
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    a[i * 3] = lining;
    a[i * 3 + 1] = back;
    a[i * 3 + 2] = ao;
  }
  g.setAttribute('aFab', new Float32BufferAttribute(a, 3));
  return g;
}

function tubeGeo(pts: Vector3[], radius: number, segs: number, radial = 6, closed = false): BufferGeometry {
  return new TubeGeometry(new CatmullRomCurve3(pts, closed, 'centripetal'), segs, radius, radial, closed);
}

const _m = new Matrix4();
const _q = new Quaternion();
const _one = new Vector3(1, 1, 1);
function placed(g: BufferGeometry, pos: Vector3, rot = new Euler(), scale = _one): BufferGeometry {
  return g.applyMatrix4(_m.compose(pos, _q.setFromEuler(rot), scale));
}

/** Make the geometry's front faces point along `want` on average (flip the winding otherwise). */
function orient(g: BufferGeometry, want: Vector3): void {
  g.computeVertexNormals();
  const n = g.attributes.normal;
  let s = 0;
  for (let i = 0; i < n.count; i++) s += n.getX(i) * want.x + n.getY(i) * want.y + n.getZ(i) * want.z;
  if (s >= 0) return;
  const idx = g.index!.array as Uint32Array | Uint16Array;
  for (let i = 0; i < idx.length; i += 3) {
    const t = idx[i + 1];
    idx[i + 1] = idx[i + 2];
    idx[i + 2] = t;
  }
  g.index!.needsUpdate = true;
  g.computeVertexNormals();
}

/* ------------------------------------------------------------------ panels */

interface PanelSpec {
  /** World x of the outer edge (towards the wall/rod end) and the leading edge, at the heading. */
  xOuter: number;
  xInner: number;
  pleats: number;
  /** Fabric width / heading width. */
  fullness: number;
  /** Hem height at the outer edge, and how much higher it sits at the leading edge. */
  hemY: number;
  hemLift: number;
  /** How far the leading edge flares out at the hem (metres, towards the window centre). */
  flare: number;
  /** Tie-back: at row v, gathered to `half` either side of `s` (distance from the outer edge). */
  tie?: { v: number; s: number; half: number; band: number };
  /** Hem breaks onto a sill at this height; `poolZ` is the sill's front edge. */
  poolY?: number;
  poolZ?: number;
  /** How far the leading edge rolls over (0..1) down the drop. */
  turn: (v: number) => number;
  seed: number;
}

interface PanelOut {
  geo: BufferGeometry;
  ringXs: number[];
  top: Vector3[];
  outer: Vector3[];
  inner: Vector3[];
  hem: Vector3[];
  tieRow?: Vector3[];
}

function buildPanel(p: PanelSpec, topY: number, zRod: number, wallZ: number, win: WindowRect): PanelOut {
  const r = rng(p.seed);
  const dir = Math.sign(p.xInner - p.xOuter);
  const W = Math.abs(p.xInner - p.xOuter);
  const L = W * p.fullness;
  const N = p.pleats;

  // Pinch pleats are spaced fairly evenly at the heading; the folds below vary in depth.
  const widths = Array.from({ length: N }, () => 0.88 + r() * 0.24);
  const wSum = widths.reduce((a, b) => a + b, 0);
  const cuts = [0];
  for (const w of widths) cuts.push(cuts[cuts.length - 1] + w / wSum);
  const depth = Array.from({ length: N + 1 }, () => 0.72 + r() * 0.5);
  const ph = Array.from({ length: 6 }, () => r() * Math.PI * 2);

  const cellOf = (u: number): [number, number] => {
    const uc = Math.min(0.999999, Math.max(0, u));
    let k = 0;
    while (k < N - 1 && uc >= cuts[k + 1]) k++;
    return [k, (uc - cuts[k]) / (cuts[k + 1] - cuts[k])];
  };
  const depthAt = (k: number, t: number) => lerp(depth[k], depth[k + 1], smooth(t));

  // Span of the cross-section (distance from the outer edge) for row v, plus how gathered it is.
  const span = (v: number): [number, number, number] => {
    const t = p.tie;
    if (!t) return [-0.008 * v, W + p.flare * smooth(v * 1.15), 0];
    const a = t.v - t.band;
    const b = t.v + t.band;
    if (v <= a) {
      const k = v / a;
      const eIn = Math.pow(k, 1.7); // falls nearly straight, then sweeps into the tie
      const eOut = smooth(k);
      return [lerp(0, t.s - t.half, eOut), lerp(W, t.s + t.half, eIn), Math.pow(k, 5)];
    }
    if (v <= b) return [t.s - t.half, t.s + t.half, 1];
    const k = (v - b) / (1 - b);
    const e = 1 - (1 - k) * (1 - k) * (1 - k);
    return [lerp(t.s - t.half, -0.012, e * 0.9), lerp(t.s + t.half, W * 0.66 + p.flare, e), Math.pow(1 - k, 4)];
  };

  // Rows: dense in the heading, even below, with rows pinned to the tie-back band edges.
  const HEAD = 10;
  const BODY = 62;
  let vs: number[] = [];
  for (let j = 0; j < HEAD; j++) vs.push((0.085 * j) / HEAD);
  for (let j = 0; j <= BODY; j++) vs.push(0.085 + (0.915 * j) / BODY);
  if (p.tie) {
    const t = p.tie;
    const pins = [t.v - t.band - 0.01, t.v - t.band, t.v, t.v + t.band, t.v + t.band + 0.012];
    vs = vs.filter((v) => pins.every((q) => Math.abs(v - q) > 0.006)).concat(pins).sort((a, b) => a - b);
  }
  const nV = vs.length;
  const nU = COLS + 1;
  const tieRowIndex = p.tie ? vs.indexOf(p.tie.v) : -1;

  const pos = new Float32Array(nU * nV * 3);
  const uv = new Float32Array(nU * nV * 2);
  const fab = new Float32Array(nU * nV * 3);
  const grid: Vector3[] = [];
  const zc = zRod - 0.012;
  const zMin = wallZ + 0.014;
  const nTurn = Math.max(3, Math.round((COLS * 0.032) / L));
  const iTurn = COLS - nTurn;
  const rowX = new Float32Array(nU);
  const rowZ = new Float32Array(nU);
  const rowTh = new Float32Array(nU);

  for (let j = 0; j < nV; j++) {
    const v = vs[j];
    const [s0, s1, tieK] = span(v);
    const sp = Math.max(0.02, s1 - s0);
    const P = sp / N;
    const f = Math.max(1.05, L / sp);
    const cap = Math.min(0.078, 0.36 * sp + 0.022);
    const Ab = Math.min(0.36 * P * Math.sqrt(f * f - 1), cap);
    const hb = 1 - smooth((v - 0.02) / 0.1); // heading → body blend
    const bulge = 0.03 * tieK;
    const hemW = smooth((v - 0.82) / 0.18); // weighted hem: folds hang rounder, wander less

    for (let i = 0; i < nU; i++) {
      const u = i / COLS;
      // Pleats wander a little as they fall (fixed at the rings, freer lower down).
      const drift = (0.4 / N) * v * (1 - hb) * (1 - 0.6 * hemW) * Math.sin(Math.PI * u) *
        (0.6 * Math.sin(Math.PI * 2 * (1.3 * u + 0.8 * v) + ph[0]) + 0.4 * Math.sin(Math.PI * 2 * (2.2 * u - 0.5 * v) + ph[1]));
      const [k, t] = cellOf(u + drift);
      const th = Math.PI * 2 * (k + t);
      const d = depthAt(k, t);

      // Body: trochoid cross-section, broad rounded crests at the rings, tight valleys between.
      const xs = s0 + sp * cuts[k];
      const cw = sp * (cuts[k + 1] - cuts[k]);
      const xb = xs + t * cw + 0.14 * cw * Math.sin(th);
      const fold = Math.cos(th) + 0.1 * Math.cos(2 * th + ph[2] + 1.5 * v);
      const zb = zc + Ab * d * fold * (1 + 0.15 * hemW) + bulge * Math.sin(Math.PI * u) +
        0.006 * Math.sin(Math.PI * 2 * (0.7 * v + 0.4 * u) + ph[3]) * v;

      // Heading: pinch pleats at each ring (three stitched fingers), flat spaces bowing back between.
      const side = t < 0.5 ? 0 : 1;
      const ring = k + side;
      const tau = side ? t - 1 : t;
      const edgeRing = ring === 0 || ring === N;
      const q = edgeRing ? 0.08 : 0.27;
      const wp = edgeRing ? 0.003 : 0.011;
      const ringX = W * cuts[ring];
      const halfW = (W * (cuts[k + 1] - cuts[k])) / 2;
      let xh: number;
      let zh: number;
      if (Math.abs(tau) < q) {
        const sg = tau / q;
        xh = ringX + sg * wp + 0.0035 * Math.sin(3 * Math.PI * sg);
        zh = zc + (edgeRing ? 0.004 : 0.02) * Math.pow(1 - sg * sg, 0.6) + 0.004 * Math.cos(3 * Math.PI * sg);
      } else {
        const s2 = (Math.abs(tau) - q) / (0.5 - q);
        xh = ringX + Math.sign(tau) * (wp + s2 * (halfW - wp));
        zh = zc + 0.002 - 0.012 * smooth(s2);
      }

      let x = p.xOuter + dir * lerp(xb, xh, hb);
      let z = Math.max(zMin, lerp(zb, zh, hb));
      const hem = p.hemY + p.hemLift * Math.pow(u, 1.4) + 0.012 * Math.sin(th + ph[4]) * (p.tie ? 1 : 0.5);
      let y = topY - v * (topY - hem);

      // Hem resting on the sill: the back of the folds rests on it, the crests break forward and
      // tip over the nose; the extra length spreads and bunches.
      if (p.poolY !== undefined) {
        const nose = p.poolZ ?? Infinity;
        const floor = p.poolY + 0.005 - Math.max(0, z - nose) * 0.7;
        const brk = smooth(1 - (y - floor) / 0.09);
        z += 0.012 * brk * (0.5 + 0.5 * Math.cos(th));
        if (y < floor) {
          const ex = floor - y;
          y = floor + ex * 0.12 + 0.005 * Math.max(0, Math.cos(th));
          z += Math.min(0.014, ex * 0.4);
          x += dir * ex * 0.2 * Math.max(0, u - 0.35);
        }
      }

      rowX[i] = x;
      rowZ[i] = z;
      rowTh[i] = th;
      const kk = j * nU + i;
      pos[kk * 3 + 1] = y;
      uv[kk * 2] = (u * L) / TILE;
      uv[kk * 2 + 1] = (topY - y) / TILE;

      // Baked occlusion: deep valleys, the corner by the wall and the gathered bundle go dark.
      const zn = clamp01((fold * d + 1.25) / 2.5);
      let ao = lerp(0.24 + 0.76 * Math.pow(zn, 1.1), 0.9, hb * 0.7);
      ao *= 1 - 0.3 * tieK * (1 - Math.sin(Math.PI * u));
      ao *= 0.78 + 0.22 * smooth(u * 5);
      ao *= 1 - 0.18 * Math.exp(-v * 30);
      fab[kk * 3 + 2] = ao;
      // Sky shining through: only where the fabric covers the glass, more in the thin valleys and
      // at the single-layer leading edge.
      const over = smooth((x - win.x0 + 0.01) / 0.05) * smooth((win.x1 - x + 0.01) / 0.05) *
        smooth((y - win.y0) / 0.06) * smooth((win.y1 - y) / 0.06);
      fab[kk * 3 + 1] = over * (0.5 + 0.5 * (1 - Math.cos(th)) * 0.5 + 0.6 * smooth((u - 0.94) / 0.06));
    }

    // Leading edge rolls over towards the room, turning the lining outwards.
    const amt = p.turn(v) * (1 - hb);
    if (amt > 0.01) {
      const Sx = rowX[iTurn];
      const Sz = rowZ[iTurn];
      const Ex = rowX[COLS];
      const Ez = rowZ[COLS];
      const len = Math.hypot(Ex - Sx, Ez - Sz) || 1e-4;
      const Tx = (Ex - Sx) / len;
      const Tz = (Ez - Sz) / len;
      // Normal in the xz plane pointing into the room.
      let Nx = -Tz;
      let Nz = Tx;
      if (Nz < 0) { Nx = -Nx; Nz = -Nz; }
      const phi = 2.6 * amt;
      const R = len / phi;
      for (let i = iTurn + 1; i <= COLS; i++) {
        const a = ((i - iTurn) / nTurn) * phi;
        const tx = Sx + Tx * R * Math.sin(a) + Nx * R * (1 - Math.cos(a));
        const tz = Sz + Tz * R * Math.sin(a) + Nz * R * (1 - Math.cos(a));
        rowX[i] = tx;
        rowZ[i] = tz;
      }
    }
    for (let i = 0; i < nU; i++) {
      const kk = j * nU + i;
      pos[kk * 3] = rowX[i];
      pos[kk * 3 + 2] = rowZ[i];
      grid.push(new Vector3(rowX[i], pos[kk * 3 + 1], rowZ[i]));
    }
  }

  const idx: number[] = [];
  for (let j = 0; j < nV - 1; j++) {
    for (let i = 0; i < COLS; i++) {
      const a = j * nU + i;
      const b = a + 1;
      const c = a + nU;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setAttribute('aFab', new Float32BufferAttribute(fab, 3));
  geo.setIndex(idx);
  orient(geo, new Vector3(0, 0, 1));

  const column = (i: number) => Array.from({ length: nV }, (_, j) => grid[j * nU + i]);
  return {
    geo,
    ringXs: cuts.map((c) => p.xOuter + dir * W * c),
    top: grid.slice(0, nU),
    outer: column(0),
    inner: column(COLS),
    hem: grid.slice((nV - 1) * nU),
    tieRow: tieRowIndex >= 0 ? grid.slice(tieRowIndex * nU, tieRowIndex * nU + nU) : undefined,
  };
}

/** Convex hull (xz) of a row of points, CCW. */
function hullXZ(pts: Vector3[]): Vector2[] {
  const P = pts.map((q) => new Vector2(q.x, q.z)).sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: Vector2, a: Vector2, b: Vector2) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lo: Vector2[] = [];
  for (const q of P) {
    while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
    lo.push(q);
  }
  const up: Vector2[] = [];
  for (let i = P.length - 1; i >= 0; i--) {
    const q = P[i];
    while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop();
    up.push(q);
  }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

/**
 * A velvet tie-back band round a closed loop: a flat strap with gold piping along both edges
 * (lining colour), slightly domed on the outside.
 */
function bandGeo(loop: Vector3[], height: number, thick: number): BufferGeometry {
  const M = loop.length;
  let cx = 0;
  let cz = 0;
  for (const q of loop) { cx += q.x / M; cz += q.z / M; }
  const h = height / 2;
  // [outward offset, y offset, lining]
  const prof: [number, number, number][] = [
    [0, h, 2], [thick, h, 2], [thick, h - 0.004, 2], [thick * 1.15, h - 0.0065, 0], [thick * 1.35, 0, 0],
    [thick * 1.15, -h + 0.0065, 0], [thick, -h + 0.004, 2], [thick, -h, 2], [0, -h, 2],
  ];
  const nP = prof.length;
  const pos: number[] = [];
  const uv: number[] = [];
  const fab: number[] = [];
  let acc = 0;
  for (let i = 0; i < M; i++) {
    const a = loop[(i - 1 + M) % M];
    const b = loop[(i + 1) % M];
    const q = loop[i];
    if (i > 0) acc += q.distanceTo(loop[i - 1]);
    let nx = b.z - a.z;
    let nz = -(b.x - a.x);
    const l = Math.hypot(nx, nz) || 1;
    nx /= l; nz /= l;
    if (nx * (q.x - cx) + nz * (q.z - cz) < 0) { nx = -nx; nz = -nz; }
    for (const [o, dy, lin] of prof) {
      pos.push(q.x + nx * o, q.y + dy, q.z + nz * o);
      uv.push(acc / TILE, (dy + h) / TILE);
      fab.push(lin, 0, 0.95);
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < M; i++) {
    const i2 = (i + 1) % M;
    for (let k = 0; k < nP - 1; k++) {
      const a = i * nP + k;
      const b = i2 * nP + k;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute('aFab', new Float32BufferAttribute(fab, 3));
  g.setIndex(idx);
  // Front faces outward: test against the radial direction of the middle profile vertex.
  g.computeVertexNormals();
  const n = g.attributes.normal;
  const mid = 4;
  let s = 0;
  for (let i = 0; i < M; i++) {
    const vi = i * nP + mid;
    s += n.getX(vi) * (pos[vi * 3] - cx) + n.getZ(vi) * (pos[vi * 3 + 2] - cz);
  }
  if (s < 0) {
    const ia = g.index!.array as Uint32Array | Uint16Array;
    for (let i = 0; i < ia.length; i += 3) { const t = ia[i + 1]; ia[i + 1] = ia[i + 2]; ia[i + 2] = t; }
    g.computeVertexNormals();
  }
  return g;
}

/** Gold silk tassel: a turned head and a fringed skirt with strand grooves. */
function tasselGeo(): BufferGeometry {
  const prof = [
    [0.0001, 0.0], [0.004, 0.0], [0.010, 0.005], [0.014, 0.014], [0.012, 0.024], [0.007, 0.029], [0.0068, 0.034],
    [0.010, 0.037], [0.0145, 0.048], [0.0175, 0.07], [0.020, 0.095], [0.0215, 0.112], [0.019, 0.118], [0.0001, 0.12],
  ].map(([x, y]) => new Vector2(x, -y));
  const g = new LatheGeometry(prof, 28);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y > -0.04) continue;
    const a = Math.atan2(p.getZ(i), p.getX(i));
    const k = 1 + 0.07 * Math.abs(Math.sin(a * 14)) * smooth((-y - 0.04) / 0.02);
    p.setX(i, p.getX(i) * k);
    p.setZ(i, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

/* ------------------------------------------------------------------ build */

/**
 * Curtains either side of the window. `wallZ` is the inner face of the back wall; the window
 * opening is `win` (world metres, y up, room faces +z).
 */
export function buildCurtains(win: WindowRect, wallZ: number): Curtains {
  const g = new Group();
  g.name = 'curtains';

  const velvet = velvetMaterial();
  const brass = new MeshStandardMaterial({ color: '#c99a4e', metalness: 1, roughness: 0.32 });
  brass.name = 'curtain_brass';
  const soft: BufferGeometry[] = [];
  const metal: BufferGeometry[] = [];

  // Rod: brass, from a socket on the left side wall to a finial past the right curtain.
  const rodY = win.y1 + 0.15;
  const zRod = wallZ + 0.115;
  const rodR = 0.014;
  const xL = win.x0 - 0.1; // left side wall
  const xR = win.x1 + 0.34;
  metal.push(placed(new CylinderGeometry(rodR, rodR, xR - xL, 16, 1, true), new Vector3((xL + xR) / 2, rodY, zRod), new Euler(0, 0, Math.PI / 2)));
  metal.push(placed(new CylinderGeometry(0.026, 0.03, 0.014, 20), new Vector3(xL + 0.007, rodY, zRod), new Euler(0, 0, Math.PI / 2)));
  metal.push(placed(
    new LatheGeometry([
      new Vector2(0.0001, 0), new Vector2(0.021, 0), new Vector2(0.021, 0.008), new Vector2(0.013, 0.012), new Vector2(0.011, 0.02),
      new Vector2(0.017, 0.026), new Vector2(0.026, 0.04), new Vector2(0.027, 0.05), new Vector2(0.022, 0.062), new Vector2(0.012, 0.07),
      new Vector2(0.006, 0.08), new Vector2(0.0001, 0.092),
    ], 16),
    new Vector3(xR, rodY, zRod), new Euler(0, 0, -Math.PI / 2),
  ));
  for (const bx of [xR - 0.07, (win.x0 + win.x1) / 2 - 0.08]) {
    metal.push(placed(new CylinderGeometry(0.006, 0.007, zRod - wallZ, 8), new Vector3(bx, rodY - 0.004, (zRod + wallZ) / 2), new Euler(Math.PI / 2, 0, 0)));
    metal.push(placed(new CylinderGeometry(0.022, 0.024, 0.01, 16), new Vector3(bx, rodY - 0.004, wallZ + 0.005), new Euler(Math.PI / 2, 0, 0)));
  }
  const addRings = (xs: number[]) => {
    for (const x of xs) metal.push(placed(new TorusGeometry(0.024, 0.0035, 5, 14), new Vector3(x, rodY - 0.01, zRod), new Euler(0, Math.PI / 2, 0)));
  };

  const topY = rodY - 0.042;
  // Left: hangs loose over the corner of the window and breaks onto the sill.
  const left = buildPanel({
    xOuter: xL + 0.02, xInner: win.x0 + 0.26, pleats: 4, fullness: 2.4,
    hemY: win.y0 - 0.035, hemLift: 0, flare: 0.05, poolY: win.y0, poolZ: wallZ + 0.15, seed: 3,
    turn: (v) => 0.08 + 0.62 * smooth((v - 0.3) / 0.6),
  }, topY, zRod, wallZ, win);
  // Right: tied back towards the CRT wall with a velvet band and a gold tassel.
  const tie = { v: 0.53, s: 0.1, half: 0.04, band: 0.016 };
  const right = buildPanel({
    xOuter: xR - 0.11, xInner: win.x1 - 0.2, pleats: 5, fullness: 2.3,
    hemY: win.y0 + 0.03, hemLift: 0.07, flare: 0.03, tie, seed: 9,
    turn: (v) => 0.08 + 0.3 * smooth(v / tie.v) + 0.4 * smooth((v - tie.v - 0.04) / 0.3),
  }, topY, zRod, wallZ, win);

  for (const pnl of [left, right]) {
    soft.push(pnl.geo);
    addRings(pnl.ringXs);
    // Rolled hems give the edges real thickness; the hem is weighted and a touch fatter.
    soft.push(withFab(tubeGeo(pnl.top, 0.0045, 80, 5), 0, 0, 0.85));
    soft.push(withFab(tubeGeo(pnl.outer, 0.005, 60, 5), 0, 0, 0.7));
    soft.push(withFab(tubeGeo(pnl.hem, 0.0065, 140, 6), 0, 0.2, 0.75));
    // The lining's edge, turned just past the face cloth along the leading edge.
    soft.push(withFab(tubeGeo(pnl.inner, 0.0028, 80, 5), 1, 0.4, 0.8));
  }

  // Tie-back: a velvet band hugging the gathered bundle, pulled back to a brass hook on the wall.
  if (right.tieRow) {
    const row = right.tieRow;
    const hull = hullXZ(row);
    let cx = 0, cz = 0, y = 0, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const q of hull) { cx += q.x / hull.length; cz += q.y / hull.length; }
    for (const q of row) { y += q.y / row.length; x1 = Math.max(x1, q.x); z0 = Math.min(z0, q.z); z1 = Math.max(z1, q.z); }
    const hz = Math.max(0.01, (z1 - z0) / 2);
    const hook = new Vector3(x1 + 0.01, y + 0.008, wallZ + 0.014);
    const ring: Vector3[] = hull.map((q) => {
      const ox = q.x - cx;
      const oz = q.y - cz;
      const l = Math.hypot(ox, oz) || 1;
      const px = q.x + (ox / l) * 0.004;
      const pz = q.y + (oz / l) * 0.004;
      // The back half of the band is drawn tight towards the hook.
      const back = smooth((cz - pz) / hz + 0.2) * smooth((px - cx) / 0.03 + 0.6);
      return new Vector3(lerp(px, hook.x, back * 0.85), y, lerp(pz, hook.z, back * 0.85));
    });
    const loop = new CatmullRomCurve3(ring, true, 'centripetal').getSpacedPoints(72).slice(0, -1);
    soft.push(bandGeo(loop, 0.052, 0.006));
    metal.push(placed(new TorusGeometry(0.014, 0.0035, 5, 12, Math.PI * 1.3), hook, new Euler(Math.PI / 2, 0, Math.PI * 0.3)));

    // Tassel hangs from a knot on the front-outer side of the band.
    let front = loop[0];
    for (const q of loop) if (q.z + 0.6 * (q.x - cx) > front.z + 0.6 * (front.x - cx)) front = q;
    const knot = front.clone().add(new Vector3(0.004, -0.018, 0.007));
    soft.push(withFab(placed(new SphereGeometry(0.0095, 12, 8), knot), 2, 0, 0.95));
    const end = knot.clone().add(new Vector3(0.002, -0.07, 0.006));
    soft.push(withFab(tubeGeo([knot, knot.clone().lerp(end, 0.5).add(new Vector3(0.001, 0, 0.003)), end], 0.0022, 10, 5), 2, 0, 0.9));
    soft.push(withFab(placed(tasselGeo(), end, new Euler(0.05, 0, 0.04)), 2, 0, 0.95));
  }

  const fabric = new Mesh(mergeGeometries(soft)!, velvet.mat);
  fabric.name = 'curtain_fabric';
  fabric.castShadow = true;
  fabric.receiveShadow = true;
  const fittings = new Mesh(mergeGeometries(metal)!, brass);
  fittings.name = 'curtain_brass';
  fittings.castShadow = true;
  fittings.receiveShadow = true;
  g.add(fabric, fittings);

  const tint = new Color('#ff5a3c');
  return {
    group: g,
    applySky(s) {
      // Faint sky glow through the velvet where it covers the glass, reddened by the dye.
      velvet.back.copy(s.horizon).lerp(s.glow, 0.45).multiply(tint).multiplyScalar(0.07 * (1 - s.night) + 0.008);
    },
  };
}
