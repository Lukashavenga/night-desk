import {
  BoxGeometry, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, DoubleSide, Float32BufferAttribute, Group,
  InstancedBufferAttribute, InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshDepthMaterial, MeshDistanceMaterial,
  MeshPhysicalMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, RGBADepthPacking, SphereGeometry, SRGBColorSpace,
  TubeGeometry, Vector2, Vector3, type Curve, type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import botanicalUrl from '../../assets/textures/botanical.png';

/**
 * Plants built from a photographic botanical atlas (3x3: ivy, pothos, orchid flowers).
 *
 * The atlas is re-baked at load time into three textures: colour with the leaf colour grown
 * out past the silhouette (so filtering never pulls in the old key colour: no fringes), a
 * separate alpha cut-out, and a normal map from a soft dome plus the vein pattern. Leaves are
 * instanced, bent cards (V-folded along the midrib, tip curled) whose atlas cell and mirroring
 * are per-instance attributes, so one draw call holds every variant. A cheap translucency term
 * lets lights behind a leaf shine through it in yellow-green.
 */

// ---------------------------------------------------------------- atlas

const CELLS = 3;
const CELL = { ivy: [0, 1, 2], pothos: [3, 4, 5], flower: [6, 7, 8] } as const;

interface Atlas { map: CanvasTexture; alpha: CanvasTexture; normal: CanvasTexture }
let atlas: Atlas | undefined;

function botanicalAtlas(): Atlas {
  if (atlas) return atlas;
  const S = 768;
  const canvas = () => {
    const c = document.createElement('canvas');
    c.width = c.height = S;
    return c;
  };
  const cm = canvas();
  const ca = canvas();
  const cn = canvas();
  // Until the image arrives: everything cut away, flat normals.
  ca.getContext('2d')!.fillRect(0, 0, S, S);
  const nctx = cn.getContext('2d')!;
  nctx.fillStyle = 'rgb(128,128,255)';
  nctx.fillRect(0, 0, S, S);
  const map = new CanvasTexture(cm);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  const alpha = new CanvasTexture(ca);
  const normal = new CanvasTexture(cn);
  normal.anisotropy = 4;
  const img = new Image();
  img.onload = () => {
    bakeAtlas(img, S, cm, ca, cn);
    for (const t of [map, alpha, normal]) t.needsUpdate = true;
  };
  img.src = botanicalUrl;
  return (atlas = { map, alpha, normal });
}

function bakeAtlas(img: HTMLImageElement, S: number, cm: HTMLCanvasElement, ca: HTMLCanvasElement, cn: HTMLCanvasElement): void {
  const tmp = document.createElement('canvas');
  tmp.width = tmp.height = S;
  const tctx = tmp.getContext('2d', { willReadFrequently: true })!;
  tctx.drawImage(img, 0, 0, S, S);
  const px = tctx.getImageData(0, 0, S, S).data;
  const N = S * S;
  const a = new Float32Array(N);
  const col = new Float32Array(N * 3);
  let known = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    a[i] = px[i * 4 + 3] / 255;
    // Only trust colour well inside the silhouette; the soft edge carries the old key colour.
    if (a[i] > 0.92) {
      known[i] = 1;
      col[i * 3] = px[i * 4];
      col[i * 3 + 1] = px[i * 4 + 1];
      col[i * 3 + 2] = px[i * 4 + 2];
    }
  }
  // Per-cell mean colour, used for everything far outside a leaf.
  const cs = S / CELLS;
  const mean = new Float32Array(CELLS * CELLS * 3);
  const cnt = new Float32Array(CELLS * CELLS);
  for (let i = 0; i < N; i++) {
    if (!known[i]) continue;
    const c = Math.min(CELLS - 1, Math.floor((i % S) / cs)) + Math.min(CELLS - 1, Math.floor(Math.floor(i / S) / cs)) * CELLS;
    cnt[c]++;
    for (let k = 0; k < 3; k++) mean[c * 3 + k] += col[i * 3 + k];
  }
  for (let c = 0; c < CELLS * CELLS; c++) for (let k = 0; k < 3; k++) mean[c * 3 + k] /= Math.max(1, cnt[c]);
  // Grow the trusted colour outwards a few pixels so mip/bilinear filtering stays on-leaf.
  for (let pass = 0; pass < 10; pass++) {
    const next = known.slice();
    for (let y = 1; y < S - 1; y++) {
      for (let x = 1; x < S - 1; x++) {
        const i = y * S + x;
        if (known[i]) continue;
        let n = 0;
        let r = 0;
        let g = 0;
        let b = 0;
        const add = (j: number) => {
          if (!known[j]) return;
          n++;
          r += col[j * 3];
          g += col[j * 3 + 1];
          b += col[j * 3 + 2];
        };
        add(i - 1); add(i + 1); add(i - S); add(i + S);
        if (n) {
          col[i * 3] = r / n;
          col[i * 3 + 1] = g / n;
          col[i * 3 + 2] = b / n;
          next[i] = 1;
        }
      }
    }
    known = next;
  }
  const out = new ImageData(S, S);
  const aout = new ImageData(S, S);
  const lum = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    if (!known[i]) {
      const c = Math.min(CELLS - 1, Math.floor((i % S) / cs)) + Math.min(CELLS - 1, Math.floor(Math.floor(i / S) / cs)) * CELLS;
      for (let k = 0; k < 3; k++) col[i * 3 + k] = mean[c * 3 + k];
    }
    for (let k = 0; k < 3; k++) out.data[i * 4 + k] = col[i * 3 + k];
    out.data[i * 4 + 3] = 255;
    // Tighten the cut-out a touch so the half-transparent rim is gone.
    const t = Math.min(1, Math.max(0, (a[i] - 0.3) / 0.5));
    const av = t * t * (3 - 2 * t) * 255;
    aout.data[i * 4] = aout.data[i * 4 + 1] = aout.data[i * 4 + 2] = av;
    aout.data[i * 4 + 3] = 255;
    lum[i] = (col[i * 3] * 0.3 + col[i * 3 + 1] * 0.59 + col[i * 3 + 2] * 0.11) / 255;
  }
  cm.getContext('2d')!.putImageData(out, 0, 0);
  ca.getContext('2d')!.putImageData(aout, 0, 0);

  // Height: a soft dome from the blurred silhouette (edges roll off) plus the pale veins.
  let dome: Float32Array = Float32Array.from(a);
  for (let it = 0; it < 3; it++) dome = boxBlur(dome, S, 5);
  const lumB = boxBlur(lum, S, 1);
  const h = new Float32Array(N);
  for (let i = 0; i < N; i++) h[i] = dome[i] * 1.6 + lumB[i] * 0.9;
  const nout = new ImageData(S, S);
  const k = 3.2;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      const dx = h[y * S + Math.min(S - 1, x + 1)] - h[y * S + Math.max(0, x - 1)];
      const dy = h[Math.min(S - 1, y + 1) * S + x] - h[Math.max(0, y - 1) * S + x];
      // Image rows run down, texture v runs up.
      let nx = -dx * k;
      let ny = dy * k;
      let nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l; nz /= l;
      nout.data[i * 4] = (nx * 0.5 + 0.5) * 255;
      nout.data[i * 4 + 1] = (ny * 0.5 + 0.5) * 255;
      nout.data[i * 4 + 2] = (nz * 0.5 + 0.5) * 255;
      nout.data[i * 4 + 3] = 255;
    }
  }
  cn.getContext('2d')!.putImageData(nout, 0, 0);
}

/** Separable box blur (radius r) with clamped edges. */
function boxBlur(src: Float32Array, S: number, r: number): Float32Array {
  const tmp = new Float32Array(src.length);
  const dst = new Float32Array(src.length);
  const w = 2 * r + 1;
  for (let y = 0; y < S; y++) {
    let s = 0;
    for (let x = -r; x <= r; x++) s += src[y * S + Math.min(S - 1, Math.max(0, x))];
    for (let x = 0; x < S; x++) {
      tmp[y * S + x] = s / w;
      s += src[y * S + Math.min(S - 1, x + r + 1)] - src[y * S + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < S; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[Math.min(S - 1, Math.max(0, y)) * S + x];
    for (let y = 0; y < S; y++) {
      dst[y * S + x] = s / w;
      s += tmp[Math.min(S - 1, y + r + 1) * S + x] - tmp[Math.max(0, y - r) * S + x];
    }
  }
  return dst;
}

// ---------------------------------------------------------------- materials

/** Per-instance atlas cell (aLeaf.xy, in cells, v up) and horizontal mirroring (aLeaf.z). */
const ATLAS_VERTEX = /* glsl */ `#include <uv_vertex>
  vec2 leafUv = (aLeaf.xy + vec2(mix(uv.x, 1.0 - uv.x, aLeaf.z), uv.y)) / ${CELLS}.0;
  #ifdef USE_MAP
    vMapUv = leafUv;
  #endif
  #ifdef USE_ALPHAMAP
    vAlphaMapUv = leafUv;
  #endif
  #ifdef USE_NORMALMAP
    vNormalMapUv = leafUv;
  #endif
  #ifdef USE_EMISSIVEMAP
    vEmissiveMapUv = leafUv;
  #endif`;

function injectAtlas(shader: { vertexShader: string }): void {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec3 aLeaf;')
    .replace('#include <uv_vertex>', ATLAS_VERTEX);
}

/**
 * Light arriving at the back of a thin leaf comes through it, tinted by the leaf. No shadow
 * test: cheap, and the foliage sits in front of the window where the sun really does reach it.
 */
const TRANSLUCENCY = /* glsl */ `
  #if NUM_DIR_LIGHTS > 0
    for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
      getDirectionalLightInfo(directionalLights[i], directLight);
      reflectedLight.directDiffuse += diffuseColor.rgb * leafTrans * directLight.color * pow(saturate(-dot(geometryNormal, directLight.direction)), 1.5);
    }
  #endif
  #if NUM_POINT_LIGHTS > 0
    for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
      getPointLightInfo(pointLights[i], geometryPosition, directLight);
      // Lamps and neon are close: keep their glow-through subtle so leaves don't turn into bulbs.
      reflectedLight.directDiffuse += diffuseColor.rgb * leafTrans * 0.15 * directLight.color * saturate(-dot(geometryNormal, directLight.direction));
    }
  #endif
  #include <lights_fragment_end>`;

function translucent(mat: MeshPhysicalMaterial, trans: Color, atlasUv: boolean): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.leafTrans = { value: trans };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 leafTrans;')
      .replace('#include <lights_fragment_end>', TRANSLUCENCY);
    if (atlasUv) injectAtlas(shader);
  };
  mat.customProgramCacheKey = () => (atlasUv ? 'leaf-atlas' : 'leaf-plain');
}

type LeafKind = 'ivy' | 'pothos' | 'flower';
const leafMats: Partial<Record<LeafKind, MeshPhysicalMaterial>> = {};

function leafMaterial(kind: LeafKind): MeshPhysicalMaterial {
  const cached = leafMats[kind];
  if (cached) return cached;
  const at = botanicalAtlas();
  const base = { map: at.map, alphaMap: at.alpha, normalMap: at.normal, alphaTest: 0.5, side: DoubleSide } as const;
  let m: MeshPhysicalMaterial;
  if (kind === 'ivy') {
    // Waxy cuticle: a faint clearcoat, a green sheen at grazing angles.
    m = new MeshPhysicalMaterial({
      ...base, roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.32, sheen: 0.35, sheenRoughness: 0.45, sheenColor: new Color('#9fbf5a'),
      normalScale: new Vector2(0.9, 0.9),
    });
    translucent(m, new Color(0.3, 0.42, 0.14), true);
  } else if (kind === 'pothos') {
    m = new MeshPhysicalMaterial({
      ...base, roughness: 0.5, clearcoat: 0.22, clearcoatRoughness: 0.3, sheen: 0.15, sheenRoughness: 0.5, sheenColor: new Color('#c8d880'),
      normalScale: new Vector2(0.7, 0.7),
    });
    translucent(m, new Color(0.22, 0.28, 0.12), true);
  } else {
    // Petals: soft, velvety, light glows through them.
    m = new MeshPhysicalMaterial({
      ...base, roughness: 0.6, sheen: 0.7, sheenRoughness: 0.35, sheenColor: new Color('#ffe6f2'),
      normalScale: new Vector2(0.4, 0.4),
    });
    translucent(m, new Color(0.18, 0.14, 0.16), true);
  }
  return (leafMats[kind] = m);
}

let shadowMats: { depth: MeshDepthMaterial; distance: MeshDistanceMaterial } | undefined;
/** Shadow casters that cut out the same atlas cell as the visible leaf. */
function leafShadowMats() {
  if (shadowMats) return shadowMats;
  const at = botanicalAtlas();
  const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, alphaMap: at.alpha, alphaTest: 0.5, side: DoubleSide });
  depth.onBeforeCompile = injectAtlas;
  depth.customProgramCacheKey = () => 'leaf-depth';
  const distance = new MeshDistanceMaterial({ alphaMap: at.alpha, alphaTest: 0.5, side: DoubleSide });
  distance.onBeforeCompile = injectAtlas;
  distance.customProgramCacheKey = () => 'leaf-distance';
  return (shadowMats = { depth, distance });
}

// ---------------------------------------------------------------- leaves

/**
 * Unit card with its origin at the attach point (`attach` = height of the stalk end in card
 * space, 0..1), tip toward +y, face toward +z. `fold` lifts both halves off the midrib (V),
 * `curl` bends the tip back, `twist` warps one half forward. `flipV` samples the image upside
 * down (for atlas leaves drawn tip-down).
 */
function cardGeometry(attach: number, flipV: boolean, fold: number, curl: number, twist = 0, seg: [number, number] = [2, 4], cup = 0): BufferGeometry {
  const g = new PlaneGeometry(1, 1, seg[0], seg[1]);
  const pos = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const u = uv.getX(i);
    const v = uv.getY(i);
    const xn = (u - 0.5) * 2;
    const t = Math.max(0, (v - attach) / (1 - attach));
    const yn = (v - 0.5) * 2;
    const z = fold * Math.abs(xn) * 0.5 * Math.min(1, t * 2.5 + 0.15) - curl * t * t + twist * xn * t - cup * (xn * xn + yn * yn) * 0.5;
    pos.setXYZ(i, u - 0.5, v - attach, z);
    if (flipV) uv.setY(i, 1 - v);
  }
  g.computeVertexNormals();
  return g;
}

interface Leaf {
  pos: Vector3;
  /** Which way the leaf face points. */
  normal: Vector3;
  /** Rough direction from stalk to tip (projected onto the leaf plane). */
  tip: Vector3;
  size: number;
  /** Width / length ratio tweak. */
  width: number;
  cell: number;
  flip: boolean;
  color: Color;
  /** Index into the geometry profiles. */
  profile: number;
}

/** One instanced mesh per bend profile; the atlas cell and mirroring ride along per instance. */
function leafInstances(leaves: Leaf[], profiles: BufferGeometry[], mat: Material): Group {
  const g = new Group();
  const { depth, distance } = leafShadowMats();
  const m = new Matrix4();
  const x = new Vector3();
  const y = new Vector3();
  const z = new Vector3();
  profiles.forEach((profile, pi) => {
    const list = leaves.filter((l) => l.profile % profiles.length === pi);
    if (!list.length) return;
    const geo = profile.clone();
    const cell = new Float32Array(list.length * 3);
    const mesh = new InstancedMesh(geo, mat, list.length);
    list.forEach((l, i) => {
      z.copy(l.normal).normalize();
      y.copy(l.tip).addScaledVector(z, -l.tip.dot(z));
      if (y.lengthSq() < 1e-6) y.set(0, 1, 0).addScaledVector(z, -z.y);
      if (y.lengthSq() < 1e-6) y.set(1, 0, 0);
      y.normalize();
      x.crossVectors(y, z);
      m.makeBasis(x.multiplyScalar(l.size * l.width), y.multiplyScalar(l.size), z.multiplyScalar(l.size)).setPosition(l.pos);
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, l.color);
      cell[i * 3] = l.cell % CELLS;
      cell[i * 3 + 1] = CELLS - 1 - Math.floor(l.cell / CELLS);
      cell[i * 3 + 2] = l.flip ? 1 : 0;
    });
    geo.setAttribute('aLeaf', new InstancedBufferAttribute(cell, 3));
    mesh.customDepthMaterial = depth;
    mesh.customDistanceMaterial = distance;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    g.add(mesh);
  });
  return g;
}

// ---------------------------------------------------------------- helpers

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}
type Rng = ReturnType<typeof rng>;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Tube along a curve tapering from r0 to r1. */
function taperTube(curve: Curve<Vector3>, r0: number, r1: number, perMetre = 28, radial = 4): BufferGeometry {
  const len = curve.getLength();
  const segs = Math.max(3, Math.min(48, Math.round(len * perMetre)));
  const g = new TubeGeometry(curve, segs, 1, radial, false);
  const pos = g.attributes.position;
  const p = new Vector3();
  const c = new Vector3();
  for (let i = 0; i <= segs; i++) {
    curve.getPointAt(i / segs, c);
    const r = lerp(r0, r1, i / segs);
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      p.fromBufferAttribute(pos, k).sub(c).multiplyScalar(r).add(c);
      pos.setXYZ(k, p.x, p.y, p.z);
    }
  }
  return g;
}

function merged(geos: BufferGeometry[], mat: Material, shadow = true): Mesh {
  const mesh = new Mesh(mergeGeometries(geos), mat);
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  for (const g of geos) g.dispose();
  return mesh;
}

// ---------------------------------------------------------------- ivy

const IVY = {
  dark: new Color(0.55, 0.68, 0.6),
  mid: new Color(0.82, 0.88, 0.82),
  fresh: new Color(1.0, 1.05, 0.78),
  lime: new Color(1.22, 1.25, 0.6),
  bronze: new Color(1.4, 0.92, 0.6),
  red: new Color(1.7, 0.72, 0.52),
};

/** Leaf colour by age (0 = old growth near the base, 1 = the young tip). */
function ivyTint(age: number, r: Rng): Color {
  const x = r();
  let c: Color;
  if (age > 0.85) c = x < 0.3 ? IVY.lime : x < 0.45 ? IVY.bronze : IVY.fresh;
  else if (age < 0.3 && x < 0.13) c = IVY.red;
  else if (x < 0.05) c = IVY.bronze;
  else c = x < 0.5 ? IVY.dark : x < 0.88 ? IVY.mid : IVY.fresh;
  return c.clone().multiplyScalar(0.8 + r() * 0.32);
}

interface AlongOpts {
  spacing: number;
  size: number;
  tipSize: number;
  /** Random depth jitter (m). */
  spread: number;
  /** Age at the start of this curve (side shoots start older than a fresh tip). */
  age0: number;
  /** How strongly tips droop. */
  droop: number;
}

/** Alternate ivy leaves along a stem, shrinking toward the growing tip. */
function ivyAlong(curve: Curve<Vector3>, o: AlongOpts, leaves: Leaf[], r: Rng): void {
  const len = curve.getLength();
  let s = r() * o.spacing * 0.6;
  let side = r() < 0.5 ? 1 : -1;
  const t = new Vector3();
  while (s < len) {
    const u = s / len;
    const p = curve.getPointAt(u);
    curve.getTangentAt(u, t);
    side = -side;
    const perp = new Vector3(-t.y, t.x, 0);
    if (perp.lengthSq() < 1e-4) perp.set(1, 0, 0);
    perp.normalize().multiplyScalar(side);
    const size = lerp(o.size, o.tipSize, Math.pow(u, 1.5)) * (0.78 + r() * 0.44);
    // Mostly facing the room; a few turned edge-on or showing their pale undersides.
    const normal = new Vector3((r() - 0.5) * 1.0, (r() - 0.5) * 0.6 + 0.25, 1);
    if (r() < 0.13) normal.set((r() - 0.5) * 2.2, r() * 1.4 - 0.3, r() - 0.35);
    const tip = perp.clone().multiplyScalar(0.5 + r() * 0.6)
      .add(t.clone().multiplyScalar(0.25 + r() * 0.3))
      .add(new Vector3((r() - 0.5) * 0.4, -o.droop * (0.4 + r() * 0.7), (r() - 0.5) * 0.3));
    leaves.push({
      pos: p.addScaledVector(perp, 0.002).add(new Vector3(0, 0, (r() - 0.5) * o.spread)),
      normal,
      tip,
      size,
      width: 0.84 + r() * 0.34,
      cell: CELL.ivy[Math.floor(r() * 3)],
      flip: r() < 0.5,
      color: ivyTint(clamp01(o.age0 + u * (1 - o.age0)), r),
      profile: Math.floor(r() * 4),
    });
    s += o.spacing * (0.65 + r() * 0.7);
  }
}

/** A strand falling from `start` under its own weight, wandering a little sideways. */
function hangingStrand(start: Vector3, len: number, lean: number, r: Rng, zMin: number): CatmullRomCurve3 {
  const pts = [start.clone()];
  const n = Math.max(3, Math.round(len / 0.06));
  const step = len / n;
  // Off the support a little, then plumb: gravity wins within a step or two, with only a
  // gentle sideways wander (real hanging ivy falls straight).
  const dir = new Vector3(lean * 0.3 + (r() - 0.5) * 0.2, -0.2 - r() * 0.3, 0.25 + r() * 0.25).normalize();
  const p = start.clone();
  for (let i = 0; i < n; i++) {
    dir.y -= 0.9;
    dir.x += (r() - 0.5) * 0.1 + lean * 0.015;
    dir.z += (r() - 0.5) * 0.06 - (p.z - start.z > 0.06 ? 0.15 : 0);
    dir.normalize();
    p.addScaledVector(dir, step);
    p.z = Math.max(p.z, zMin);
    pts.push(p.clone());
  }
  return new CatmullRomCurve3(pts, false, 'centripetal');
}

/** Short shoot sticking out of a clump in any direction (mostly toward the room). */
function shoot(start: Vector3, len: number, r: Rng, zMin: number): CatmullRomCurve3 {
  const a = r() * Math.PI * 2;
  const dir = new Vector3(Math.cos(a), Math.sin(a) * 0.8 - 0.25, 0.5 + r() * 0.6).normalize();
  const mid = start.clone().addScaledVector(dir, len * 0.55);
  const end = start.clone().addScaledVector(dir, len).add(new Vector3((r() - 0.5) * 0.03, -len * 0.35, 0));
  mid.z = Math.max(mid.z, zMin);
  end.z = Math.max(end.z, zMin);
  return new CatmullRomCurve3([start.clone(), mid, end], false, 'centripetal');
}

const IVY_PROFILES = () => [
  cardGeometry(0.06, false, 0.22, 0.12, 0.0),
  cardGeometry(0.06, false, 0.38, 0.22, 0.05),
  cardGeometry(0.06, false, 0.12, 0.3, -0.08),
  cardGeometry(0.06, false, 0.3, 0.05, 0.12),
];

/**
 * Ivy along the given vines. Mostly-horizontal vines become dense garlands: extra leaves in
 * depth, short shoots poking out, and many strands falling from them. Mostly-vertical vines
 * are hanging strands with side shoots. `leavesPerMeter` scales the overall density.
 */
export function realIvy(curves: Vector3[][], leavesPerMeter = 55): Group {
  const g = new Group();
  const r = rng(17);
  const density = leavesPerMeter / 60;
  const stems: BufferGeometry[] = [];
  const leaves: Leaf[] = [];
  const sp = (s: number) => s / density;
  curves.forEach((pts) => {
    const curve = new CatmullRomCurve3(pts, false, 'centripetal');
    const len = curve.getLength();
    const span = pts[pts.length - 1].clone().sub(pts[0]);
    const garland = Math.abs(span.x) > Math.abs(span.y);
    const zMin = Math.min(...pts.map((p) => p.z)) - 0.03;
    stems.push(taperTube(curve, garland ? 0.004 : 0.0028, garland ? 0.003 : 0.0013));
    if (garland) {
      // The clump itself: two layers of leaves at different depths.
      ivyAlong(curve, { spacing: sp(0.02), size: 0.074, tipSize: 0.06, spread: 0.06, age0: 0, droop: 0.5 }, leaves, r);
      ivyAlong(curve, { spacing: sp(0.03), size: 0.064, tipSize: 0.05, spread: 0.1, age0: 0.1, droop: 0.9 }, leaves, r);
      const nShoots = Math.round(len * 16 * density);
      for (let i = 0; i < nShoots; i++) {
        const c = shoot(curve.getPointAt(r()), 0.04 + r() * 0.1, r, zMin);
        stems.push(taperTube(c, 0.0016, 0.0008, 40, 3));
        ivyAlong(c, { spacing: sp(0.022), size: 0.062, tipSize: 0.034, spread: 0.01, age0: 0.45, droop: 0.6 }, leaves, r);
      }
    } else {
      ivyAlong(curve, { spacing: sp(0.026), size: 0.07, tipSize: 0.036, spread: 0.02, age0: 0.1, droop: 1 }, leaves, r);
    }
    // Strands falling off this vine; longer ones are rarer, and the long ones branch.
    const nStrands = Math.round(len * (garland ? 11 : 2.5) * density);
    for (let i = 0; i < nStrands; i++) {
      const u = garland ? r() : 0.15 + r() * 0.6;
      const start = curve.getPointAt(u);
      const L = 0.06 + Math.pow(r(), 1.7) * (garland ? 0.85 : 0.35);
      const lean = (r() - 0.5) * 0.6;
      const c = hangingStrand(start, L, lean, r, zMin);
      stems.push(taperTube(c, 0.0018, 0.0008, 28, 3));
      ivyAlong(c, { spacing: sp(0.028), size: 0.066, tipSize: 0.03, spread: 0.008, age0: 0.25, droop: 1.1 }, leaves, r);
      if (L > 0.3) {
        const nb = 1 + Math.floor(r() * 2);
        for (let b = 0; b < nb; b++) {
          const bs = c.getPointAt(0.25 + r() * 0.5);
          const bc = hangingStrand(bs, 0.06 + r() * L * 0.4, lean + (r() - 0.5) * 1.2, r, zMin);
          stems.push(taperTube(bc, 0.0013, 0.0008, 28, 3));
          ivyAlong(bc, { spacing: sp(0.026), size: 0.05, tipSize: 0.028, spread: 0.006, age0: 0.55, droop: 1.1 }, leaves, r);
        }
      }
    }
  });
  g.add(merged(stems, new MeshStandardMaterial({ color: '#4d4a2c', roughness: 0.85 })));
  g.add(leafInstances(leaves, IVY_PROFILES(), leafMaterial('ivy')));
  g.name = 'ivy';
  return g;
}

// ---------------------------------------------------------------- pothos

const stemMat = new MeshStandardMaterial({ color: '#5f7a34', roughness: 0.6 });

/** Pothos leaf colour: near-neutral so the photo's golden variegation survives. */
function pothosTint(age: number, r: Rng): Color {
  const k = 0.82 + r() * 0.26;
  const young = Math.max(0, age - 0.7) / 0.3;
  // Pull the photo's cream streaks toward golden yellow, as on a real golden pothos.
  return new Color(k * 0.84 * (1 + young * 0.12), k * 0.94 * (1 + young * 0.15), k * 0.6 * (1 - young * 0.1));
}

/** Golden pothos in a terracotta pot: a leafy crown, vines over the rim, across the sill and down. */
export function pothos(): Group {
  const g = new Group();
  const pot = new Mesh(
    new LatheGeometry([[0, 0], [0.05, 0], [0.058, 0.004], [0.068, 0.095], [0.074, 0.1], [0.075, 0.112], [0.069, 0.114], [0.064, 0.104], [0, 0.102]].map(([x, y]) => new Vector2(x, y)), 40),
    new MeshPhysicalMaterial({ color: '#a8603e', roughness: 0.86, sheen: 0.3, sheenColor: new Color('#e0b090') }),
  );
  pot.castShadow = true;
  pot.receiveShadow = true;
  g.add(pot);
  const soil = new Mesh(
    new LatheGeometry([[0, 0.106], [0.03, 0.105], [0.064, 0.1]].map(([x, y]) => new Vector2(x, y)), 24),
    new MeshStandardMaterial({ color: '#2a1c12', roughness: 1 }),
  );
  soil.receiveShadow = true;
  g.add(soil);

  const r = rng(29);
  const stems: BufferGeometry[] = [];
  const leaves: Leaf[] = [];
  const up = new Vector3(0, 1, 0);
  const addLeaf = (at: Vector3, out: Vector3, normal: Vector3, tip: Vector3, size: number, age: number) => {
    // A short petiole from the vine out to the leaf.
    const pl = 0.012 + r() * 0.014;
    const end = at.clone().addScaledVector(out, pl).add(new Vector3(0, pl * 0.4, 0));
    stems.push(taperTube(new CatmullRomCurve3([at, at.clone().lerp(end, 0.5).add(new Vector3(0, pl * 0.2, 0)), end]), 0.0014, 0.0011, 60, 3));
    leaves.push({
      pos: end, normal, tip, size, width: 0.86 + r() * 0.24,
      cell: CELL.pothos[Math.floor(r() * 3)], flip: r() < 0.5, color: pothosTint(age, r), profile: Math.floor(r() * 3),
    });
  };

  // Crown: leaves on longer petioles rising out of the soil at many angles.
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + r() * 0.5;
    const out = new Vector3(Math.cos(a), 0, Math.sin(a));
    const base = new Vector3(Math.cos(a) * 0.012 * r(), 0.104, Math.sin(a) * 0.012 * r());
    const reach = 0.03 + r() * 0.06;
    const rise = 0.04 + r() * 0.09;
    const end = base.clone().addScaledVector(out, reach).add(new Vector3(0, rise, 0));
    const mid = base.clone().addScaledVector(out, reach * 0.3).add(new Vector3(0, rise * 0.8, 0));
    stems.push(taperTube(new CatmullRomCurve3([base, mid, end]), 0.002, 0.0014, 50, 3));
    const normal = up.clone().multiplyScalar(0.6 + r() * 0.5).addScaledVector(out, 0.5 + r() * 0.5).add(new Vector3(0, 0, 0.3));
    const tip = out.clone().add(new Vector3((r() - 0.5) * 0.6, -0.2 - r() * 0.5, 0));
    leaves.push({
      pos: end, normal, tip, size: 0.085 + r() * 0.035, width: 0.86 + r() * 0.2,
      cell: CELL.pothos[i % 3], flip: r() < 0.5, color: pothosTint(r() * 0.6, r), profile: Math.floor(r() * 3),
    });
  }

  // Trailing vines. Local frame: sill top at y = 0, its rounded nose at z ~ +0.09, the wall
  // behind at z ~ -0.06, the desk starts ~0.17 to the right (+x), so drops stay left of it.
  const vines = [
    { a: -0.15, drop: 0.5, lay: 0.0 },
    { a: 0.35, drop: 0.32, lay: 0.0 },
    { a: -0.75, drop: 0.42, lay: 0.06 },
    { a: -1.3, drop: 0.24, lay: 0.1 },
    { a: 0.9, drop: 0.12, lay: 0.05 },
    { a: -0.4, drop: 0.18, lay: 0.0 },
  ];
  for (const v of vines) {
    const d = new Vector3(Math.sin(v.a), 0, Math.cos(v.a));
    const pts = [
      new Vector3(d.x * 0.02, 0.106, d.z * 0.02),
      new Vector3(d.x * 0.06, 0.13 + r() * 0.02, d.z * 0.06),
      new Vector3(d.x * 0.085, 0.1, d.z * 0.085),
      new Vector3(d.x * 0.09, 0.04, d.z * 0.09),
    ];
    // Along the sill to the front edge, then over the nose and down.
    const sx = d.x * (0.1 + v.lay) ;
    pts.push(new Vector3(sx, 0.006, Math.max(d.z * 0.1, 0.03)));
    const fx = Math.max(-0.28, Math.min(0.1, sx + d.x * 0.05));
    pts.push(new Vector3(fx, 0.008, 0.095), new Vector3(fx + (r() - 0.5) * 0.02, -0.025, 0.118));
    const n = Math.max(1, Math.round(v.drop / 0.08));
    let x = fx;
    for (let i = 1; i <= n; i++) {
      x = Math.max(-0.3, Math.min(0.11, x + (r() - 0.5) * 0.04));
      pts.push(new Vector3(x, -0.025 - (v.drop * i) / n, 0.12 + r() * 0.025 + i * 0.004));
    }
    const curve = new CatmullRomCurve3(pts, false, 'centripetal');
    stems.push(taperTube(curve, 0.0024, 0.0014, 40, 4));
    const len = curve.getLength();
    let s = 0.05 + r() * 0.02;
    let side = 1;
    const t = new Vector3();
    while (s < len - 0.01) {
      const u = s / len;
      const p = curve.getPointAt(u);
      curve.getTangentAt(u, t);
      side = -side;
      const hanging = t.y < -0.6;
      // Leaves stand off the vine to alternate sides and turn their faces to the light.
      const lateral = new Vector3().crossVectors(t, hanging ? new Vector3(0, 0, 1) : up).normalize().multiplyScalar(side);
      const normal = hanging
        ? new Vector3(lateral.x * 0.4 + (r() - 0.5) * 0.5, 0.25 + r() * 0.3, 1)
        : new Vector3((r() - 0.5) * 0.5, 1, 0.3 + (r() - 0.5) * 0.5);
      const tip = hanging
        ? lateral.clone().multiplyScalar(0.6).add(new Vector3(0, -0.8 - r() * 0.4, 0.1))
        : lateral.clone().multiplyScalar(0.5).add(t.clone().multiplyScalar(0.6)).add(new Vector3(0, 0.1, 0.3));
      const size = lerp(0.085, 0.042, Math.pow(u, 1.2)) * (0.85 + r() * 0.3);
      addLeaf(p, lateral.clone().add(hanging ? new Vector3(0, 0, 0.6) : new Vector3(0, 0.6, 0)).normalize(), normal, tip, size, u);
      s += 0.042 + r() * 0.025;
    }
  }
  g.add(merged(stems, stemMat));
  g.add(leafInstances(leaves, [
    cardGeometry(0.15, true, 0.26, 0.14, 0.02),
    cardGeometry(0.15, true, 0.4, 0.24, -0.06),
    cardGeometry(0.15, true, 0.16, 0.06, 0.08),
  ], leafMaterial('pothos')));
  g.name = 'pothos';
  return g;
}

// ---------------------------------------------------------------- orchid

/**
 * Phalaenopsis strap leaf: narrow clasping base, widest past the middle, rounded tip,
 * folded into a shallow gutter along the midrib, arching out and over.
 */
function strapLeaf(len: number, width: number, rise: number, droop: number, azimuth: number, twist: number): BufferGeometry {
  const nl = 9;
  const nw = 4;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const base = new Color('#6f7f34');
  const mid = new Color('#28561e');
  const edge = new Color('#2a3a14');
  let h = 0;
  let y = 0;
  const ds = len / nl;
  for (let i = 0; i <= nl; i++) {
    const t = i / nl;
    const th = rise - droop * Math.pow(t, 1.4);
    if (i > 0) {
      h += Math.cos(th) * ds;
      y += Math.sin(th) * ds;
    }
    let w = width * (0.42 + 0.58 * Math.sqrt(Math.max(0, 1 - ((t - 0.62) / 0.62) ** 2)));
    if (t > 0.84) w *= Math.sqrt(Math.max(0, 1 - ((t - 0.84) / 0.16) ** 2));
    const nh = -Math.sin(th);
    const ny = Math.cos(th);
    for (let j = 0; j <= nw; j++) {
      const s = (j / nw) * 2 - 1;
      const fold = Math.abs(s) * w * 0.28;
      const tw = twist * s * t * w;
      const lx = h + nh * (fold + tw);
      const ly = y + ny * (fold + tw);
      const lz = s * w * 0.5;
      pos.push(lx * Math.cos(azimuth) - lz * Math.sin(azimuth), ly, -lx * Math.sin(azimuth) - lz * Math.cos(azimuth));
      const c = base.clone().lerp(mid, Math.min(1, t * 3)).lerp(edge, Math.abs(s) * 0.4);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < nl; i++) {
    for (let j = 0; j < nw; j++) {
      const a = i * (nw + 1) + j;
      const b = a + nw + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Phalaenopsis orchid: glazed pot of bark, glossy strap leaves, aerial roots, two arching spikes. */
export function orchid(): Group {
  const g = new Group();
  const pot = new Mesh(
    new LatheGeometry([[0, 0], [0.042, 0], [0.05, 0.01], [0.055, 0.1], [0.058, 0.108], [0.052, 0.108], [0, 0.1]].map(([x, y]) => new Vector2(x, y)), 40),
    new MeshPhysicalMaterial({ color: '#efe9e0', roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.08 }),
  );
  pot.castShadow = true;
  pot.receiveShadow = true;
  g.add(pot);
  g.add(new Mesh(new LatheGeometry([[0, 0.1], [0.052, 0.1]].map(([x, y]) => new Vector2(x, y)), 32), new MeshStandardMaterial({ color: '#3a2a18', roughness: 1 })));
  const r = rng(41);

  // Bark chips on top of the pot.
  const chips = new InstancedMesh(new BoxGeometry(0.014, 0.004, 0.009), new MeshStandardMaterial({ color: '#7a5434', roughness: 0.95 }), 28);
  const o = new Object3D();
  for (let i = 0; i < chips.count; i++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * 0.046;
    o.position.set(Math.cos(a) * d, 0.102 + r() * 0.003, Math.sin(a) * d);
    o.rotation.set((r() - 0.5) * 0.6, r() * Math.PI, (r() - 0.5) * 0.6);
    o.scale.setScalar(0.7 + r() * 0.6);
    o.updateMatrix();
    chips.setMatrixAt(i, o.matrix);
    chips.setColorAt(i, new Color().setHSL(0.07 + r() * 0.03, 0.4, 0.22 + r() * 0.14));
  }
  chips.receiveShadow = true;
  g.add(chips);

  // Leaves in two loose ranks, oldest and longest at the bottom.
  const leafGeos = [
    strapLeaf(0.165, 0.078, 0.3, 0.95, 0.15, 0.1),
    strapLeaf(0.155, 0.082, 0.38, 0.9, Math.PI + 0.25, -0.12),
    strapLeaf(0.135, 0.074, 0.5, 0.85, 0.75, 0.08),
    strapLeaf(0.12, 0.068, 0.62, 0.8, Math.PI - 0.6, -0.06),
    strapLeaf(0.075, 0.05, 0.95, 0.5, 1.2, 0.05),
  ].map((geo, i) => geo.translate(0, 0.104 + i * 0.006, 0));
  const leafM = new MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.1, side: DoubleSide,
  });
  translucent(leafM, new Color(0.12, 0.2, 0.06), false);
  g.add(merged(leafGeos, leafM));

  // Silvery aerial roots creeping out over the rim.
  const rootM = new MeshPhysicalMaterial({ color: '#b8c0ae', roughness: 0.55, sheen: 0.5, sheenColor: new Color('#e8f0e0') });
  const roots: BufferGeometry[] = [];
  // Two hug the pot over the rim, one curls up out of the bark.
  for (const [a, over] of [[0.9, true], [2.5, true], [4.3, false]] as const) {
    const d = new Vector3(Math.cos(a), 0, Math.sin(a));
    const side = new Vector3(-d.z, 0, d.x);
    const pts = over
      ? [
        d.clone().multiplyScalar(0.02).setY(0.104),
        d.clone().multiplyScalar(0.045).setY(0.118).addScaledVector(side, 0.006),
        d.clone().multiplyScalar(0.061).setY(0.111).addScaledVector(side, 0.012),
        d.clone().multiplyScalar(0.0575).setY(0.088).addScaledVector(side, 0.02),
        d.clone().multiplyScalar(0.0565).setY(0.064 - r() * 0.015).addScaledVector(side, 0.03),
      ]
      : [
        d.clone().multiplyScalar(0.02).setY(0.103),
        d.clone().multiplyScalar(0.03).setY(0.122).addScaledVector(side, 0.008),
        d.clone().multiplyScalar(0.036).setY(0.134).addScaledVector(side, 0.02),
      ];
    roots.push(taperTube(new CatmullRomCurve3(pts, false, 'centripetal'), 0.0034, 0.0024, 80, 5));
  }
  g.add(merged(roots, rootM));

  // Bamboo stake with the main spike tied to it.
  const stake = new Mesh(new TubeGeometry(new CatmullRomCurve3([new Vector3(0.012, 0.09, 0.004), new Vector3(0.012, 0.31, 0.004)]), 2, 0.0022, 5, false), new MeshStandardMaterial({ color: '#b59a62', roughness: 0.6 }));
  g.add(stake);

  // The arch heads left (local -x), across the view, so the flowers line up facing the room.
  const spikeM = new MeshStandardMaterial({ color: '#4a5a2a', roughness: 0.55 });
  const spikes = [
    {
      curve: new CatmullRomCurve3([
        new Vector3(0.006, 0.1, 0.0), new Vector3(0.01, 0.2, 0.003), new Vector3(0.008, 0.3, 0.006), new Vector3(-0.025, 0.37, 0.01),
        new Vector3(-0.08, 0.395, 0.012), new Vector3(-0.14, 0.38, 0.01), new Vector3(-0.19, 0.335, 0.006),
      ], false, 'centripetal'),
      flowers: 7, from: 0.5, to: 0.9, size: 0.066, buds: 3,
    },
    {
      curve: new CatmullRomCurve3([
        new Vector3(-0.006, 0.1, 0.006), new Vector3(-0.012, 0.17, 0.02), new Vector3(-0.03, 0.235, 0.045), new Vector3(-0.07, 0.26, 0.065), new Vector3(-0.105, 0.245, 0.075),
      ], false, 'centripetal'),
      flowers: 3, from: 0.6, to: 0.86, size: 0.058, buds: 2,
    },
  ];
  const stalks: BufferGeometry[] = [];
  const flowers: Leaf[] = [];
  const budM = new MeshPhysicalMaterial({ color: '#c890a8', roughness: 0.45, clearcoat: 0.5, sheen: 0.6, sheenColor: new Color('#ffe0ee') });
  const budGeo = new SphereGeometry(1, 10, 8);
  for (const sp of spikes) {
    stalks.push(taperTube(sp.curve, 0.0026, 0.0014, 60, 5));
    for (let i = 0; i < sp.flowers; i++) {
      const u = lerp(sp.from, sp.to, i / Math.max(1, sp.flowers - 1)) + (r() - 0.5) * 0.02;
      const p = sp.curve.getPointAt(u);
      // Each flower sits on a short pedicel, hanging just below and in front of the spike.
      const head = p.clone().add(new Vector3((r() - 0.5) * 0.01, -0.018 - r() * 0.008, 0.02 + r() * 0.008));
      stalks.push(taperTube(new CatmullRomCurve3([p, p.clone().lerp(head, 0.5).add(new Vector3(0, 0.004, 0)), head]), 0.0013, 0.0011, 80, 3));
      const roll = (r() - 0.5) * 0.7;
      flowers.push({
        pos: head.add(new Vector3(0, 0, 0.004)),
        normal: new Vector3((r() - 0.5) * 0.7 - 0.15, (r() - 0.5) * 0.4 - 0.05, 1),
        tip: new Vector3(Math.sin(roll), Math.cos(roll), 0),
        size: sp.size * (1 - (i / sp.flowers) * 0.16) * (0.94 + r() * 0.1),
        width: 0.95 + r() * 0.1,
        cell: CELL.flower[0],
        flip: r() < 0.5,
        color: new Color(1, 1, 1).multiplyScalar(0.92 + r() * 0.12),
        profile: i,
      });
    }
    for (let b = 0; b < sp.buds; b++) {
      const u = Math.min(0.995, sp.to + 0.035 + b * ((0.99 - sp.to - 0.035) / Math.max(1, sp.buds - 1)));
      const bud = new Mesh(budGeo, budM);
      const sz = 0.0085 - b * 0.0022;
      bud.position.copy(sp.curve.getPointAt(u)).add(new Vector3(0, -0.006, 0.004));
      bud.scale.set(sz, sz * 1.25, sz);
      bud.castShadow = true;
      g.add(bud);
    }
  }
  g.add(merged(stalks, spikeM));
  g.add(leafInstances(flowers, [
    cardGeometry(0.5, false, 0.0, 0.0, 0.0, [4, 4], 0.1),
    cardGeometry(0.5, false, 0.04, 0.0, 0.04, [4, 4], 0.16),
  ], leafMaterial('flower')));
  g.name = 'orchid';
  return g;
}
