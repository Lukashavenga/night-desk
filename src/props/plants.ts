import {
  BoxGeometry, BufferGeometry, CanvasTexture, CatmullRomCurve3, CircleGeometry, Color, ConeGeometry, CylinderGeometry,
  DodecahedronGeometry, DoubleSide, Float32BufferAttribute, Group, IcosahedronGeometry, InstancedBufferAttribute,
  InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshDepthMaterial, MeshDistanceMaterial, MeshPhysicalMaterial,
  MeshStandardMaterial, Object3D, PlaneGeometry, RepeatWrapping, RGBADepthPacking, SphereGeometry, SRGBColorSpace,
  TorusGeometry, TubeGeometry, Vector2, Vector3, type Curve, type Material,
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
  // On the pothos the pale streaks are variegation, not relief: weigh them down and carve the
  // real venation in instead.
  const pothosRows = [Math.floor(CELL.pothos[0] / CELLS) * cs, (Math.floor(CELL.pothos[0] / CELLS) + 1) * cs];
  for (let i = 0; i < N; i++) {
    const y = Math.floor(i / S);
    h[i] = dome[i] * 1.6 + lumB[i] * (y >= pothosRows[0] && y < pothosRows[1] ? 0.25 : 0.9);
  }
  for (const c of CELL.pothos) pothosVeins(a, S, c, h);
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

/**
 * Adds pothos venation to the height field of one atlas cell: a sunken midrib following the
 * silhouette's centre line, pinnate laterals that leave it and sweep toward the tip, and the
 * blade puffing up slightly between them (the quilted look of a healthy leaf).
 */
function pothosVeins(a: Float32Array, S: number, cell: number, h: Float32Array): void {
  const cs = Math.floor(S / CELLS);
  const x0 = (cell % CELLS) * cs;
  const y0 = Math.floor(cell / CELLS) * cs;
  const mid = new Float32Array(cs);
  const half = new Float32Array(cs);
  let top = -1;
  let bot = -1;
  let halfMax = 1;
  for (let y = 0; y < cs; y++) {
    let lo = -1;
    let hi = -1;
    for (let x = 0; x < cs; x++) {
      if (a[(y0 + y) * S + x0 + x] > 0.5) {
        if (lo < 0) lo = x;
        hi = x;
      }
    }
    if (hi - lo > 3) {
      if (top < 0) top = y;
      bot = y;
      mid[y] = (lo + hi) / 2;
      half[y] = (hi - lo) / 2;
      halfMax = Math.max(halfMax, half[y]);
    }
  }
  if (top < 0 || bot - top < 20) return;
  // Midrib: the row centre, smoothed; held straight through the heart lobes at the base.
  const yl = Math.round(top + (bot - top) * 0.22);
  const sm = Float32Array.from(mid);
  for (let y = yl; y <= bot; y++) {
    let s = 0;
    let n = 0;
    for (let k = -6; k <= 6; k++) {
      const yy = y + k;
      if (yy >= yl && yy <= bot) { s += mid[yy]; n++; }
    }
    sm[y] = s / n;
  }
  for (let y = top; y < yl; y++) sm[y] = sm[yl];
  const N = 7;
  const lat = 0.042; // vein half-width in phase units (~1.3 px)
  for (let y = top; y <= bot; y++) {
    const s = (y - top) / (bot - top);
    for (let x = 0; x < cs; x++) {
      const i = (y0 + y) * S + x0 + x;
      if (a[i] < 0.05) continue;
      const dx = x - sm[y];
      const d = Math.min(1, Math.abs(dx) / halfMax);
      const edge = half[y] > 0 ? Math.abs(dx) / half[y] : 1;
      const midrib = Math.exp(-((dx / 1.7) ** 2)) * (1 - 0.65 * s);
      // Laterals: start on the midrib at s0 and drift tipward as they run out to the margin.
      const p = (s - 0.4 * Math.pow(d, 1.25)) * N + (dx > 0 ? 0.3 : 0);
      const f = p - Math.floor(p);
      const ff = f > 0.5 ? f - 1 : f;
      const on = p > 0.25 && p < N * 0.86 ? 1 : 0;
      const fade = on * Math.max(0, 1 - Math.max(0, edge - 0.6) / 0.35) * (1 - 0.45 * d) * Math.min(1, Math.abs(dx) / 3);
      const vein = Math.exp(-((ff / lat) ** 2)) * fade;
      const quilt = Math.sin(Math.PI * f) * fade * (1 - d);
      h[i] += -0.5 * midrib - 0.28 * vein + 0.07 * quilt;
    }
  }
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
  #endif
  #ifdef USE_CLEARCOAT_NORMALMAP
    vClearcoatNormalMapUv = leafUv;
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
  #ifndef LEAF_TRANS_K
    #define LEAF_TRANS_K 1.0
  #endif
  #if NUM_DIR_LIGHTS > 0
    for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
      getDirectionalLightInfo(directionalLights[i], directLight);
      reflectedLight.directDiffuse += diffuseColor.rgb * leafTrans * LEAF_TRANS_K * directLight.color * pow(saturate(-dot(geometryNormal, directLight.direction)), 1.5);
    }
  #endif
  #if NUM_POINT_LIGHTS > 0
    for (int i = 0; i < NUM_POINT_LIGHTS; i++) {
      getPointLightInfo(pointLights[i], geometryPosition, directLight);
      // Lamps and neon are close: keep their glow-through subtle so leaves don't turn into bulbs.
      reflectedLight.directDiffuse += diffuseColor.rgb * leafTrans * LEAF_TRANS_K * 0.15 * directLight.color * saturate(-dot(geometryNormal, directLight.direction));
    }
  #endif
  #include <lights_fragment_end>`;

type ShaderPatch = { key: string; patch: (shader: { vertexShader: string; fragmentShader: string }) => void };

function translucent(mat: MeshPhysicalMaterial, trans: Color, atlasUv: boolean, extra?: ShaderPatch): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.leafTrans = { value: trans };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 leafTrans;')
      .replace('#include <lights_fragment_end>', TRANSLUCENCY);
    if (atlasUv) injectAtlas(shader);
    extra?.patch(shader);
  };
  const key = (atlasUv ? 'leaf-atlas' : 'leaf-plain') + (extra ? `-${extra.key}` : '');
  mat.customProgramCacheKey = () => key;
}

/**
 * Pothos shading, driven by a per-instance aShade (occlusion, how much of the gold variegation
 * this leaf keeps, how much sun can come through it):
 * - occlusion darkens the crown and inner leaves (fully on sky/bounce light, partly on direct),
 *   and the blade base where it tucks under the petiole and the leaf above;
 * - older/younger leaves lose some of the photo's cream streaks to plain green;
 * - undersides are darker, duller and matte (the cuticle is on top);
 * - glow-through from the window is scaled by occlusion, and off for leaves hanging against the sill.
 */
const POTHOS_SHADING: ShaderPatch = {
  key: 'pothos',
  patch(shader) {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aShade;\nvarying vec4 vLeafShade;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLeafShade = vec4(aShade, uv.y);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vLeafShade;\n#define LEAF_TRANS_K leafTransK')
      .replace('#include <map_fragment>', /* glsl */ `#include <map_fragment>
        float leafOcc = vLeafShade.x;
        float leafTransK = vLeafShade.z * leafOcc * leafOcc;
        {
          float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          float cream = smoothstep(0.1, 0.38, lum);
          vec3 green = vec3(0.05, 0.12, 0.022) * (0.75 + lum);
          // The photo's cream is near white; real golden pothos streaks are a deeper butter yellow.
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.86, 0.8, 0.52), cream * 0.8);
          diffuseColor.rgb = mix(diffuseColor.rgb, green, cream * (1.0 - vLeafShade.y));
          // Card v: 0.85 at the stalk end (flipped atlas), 0 at the tip.
          float along = clamp((0.85 - vLeafShade.w) / 0.85, 0.0, 1.0);
          diffuseColor.rgb *= mix(0.6, 1.0, smoothstep(0.0, 0.38, along)) * mix(1.0, leafOcc, 0.8);
          if (!gl_FrontFacing) {
            float l2 = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
            diffuseColor.rgb = mix(diffuseColor.rgb, l2 * vec3(0.85, 1.0, 0.62), 0.5) * 0.58;
          }
        }`)
      .replace('#include <lights_physical_fragment>', /* glsl */ `#include <lights_physical_fragment>
        if (!gl_FrontFacing) {
          material.roughness = max(material.roughness, 0.74);
          #ifdef USE_CLEARCOAT
            material.clearcoat *= 0.15;
          #endif
        }`)
      .replace('#include <aomap_fragment>', /* glsl */ `
        reflectedLight.indirectDiffuse *= leafOcc;
        reflectedLight.indirectSpecular *= leafOcc;
        #ifdef USE_CLEARCOAT
          clearcoatSpecularIndirect *= leafOcc;
        #endif
        #ifdef USE_SHEEN
          sheenSpecularIndirect *= leafOcc;
        #endif
        #include <aomap_fragment>`);
  },
};

type LeafKind = 'ivy' | 'pothos';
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
  } else {
    // Waxy but not plastic: a dimmed base specular, a soft clearcoat that follows the veins.
    m = new MeshPhysicalMaterial({
      ...base, roughness: 0.56, specularIntensity: 0.55, clearcoat: 0.32, clearcoatRoughness: 0.34,
      clearcoatNormalMap: at.normal, clearcoatNormalScale: new Vector2(0.55, 0.55),
      sheen: 0.12, sheenRoughness: 0.5, sheenColor: new Color('#c8d880'), normalScale: new Vector2(1, 1),
    });
    translucent(m, new Color(0.34, 0.4, 0.13), true, POTHOS_SHADING);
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
  /** Occlusion, variegation kept, sun glow-through (only the pothos shader reads it). */
  shade?: [number, number, number];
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
    const shade = new Float32Array(list.length * 3);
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
      shade.set(l.shade ?? [1, 1, 1], i * 3);
    });
    geo.setAttribute('aLeaf', new InstancedBufferAttribute(cell, 3));
    geo.setAttribute('aShade', new InstancedBufferAttribute(shade, 3));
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
export function realIvy(
  curves: Vector3[][], leavesPerMeter = 55,
  /** strands: hanging strands per metre of garland; maxLen: longest strand (m); full: a third, outer leaf layer. */
  opts: { strands?: number; maxLen?: number; full?: boolean } = {},
): Group {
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
      // A full, overgrown garland: an outer layer of big leaves so it reads as a mass, not a beaded line.
      if (opts.full) ivyAlong(curve, { spacing: sp(0.022), size: 0.08, tipSize: 0.068, spread: 0.14, age0: 0.04, droop: 0.7 }, leaves, r);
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
    const nStrands = Math.round(len * (opts.strands ?? (garland ? 11 : 2.5)) * density);
    for (let i = 0; i < nStrands; i++) {
      const u = garland ? r() : 0.15 + r() * 0.6;
      const start = curve.getPointAt(u);
      const L = 0.06 + Math.pow(r(), 1.7) * (opts.maxLen ?? (garland ? 0.85 : 0.35));
      const lean = (r() - 0.5) * 0.6;
      const c = hangingStrand(start, L, lean, r, zMin);
      stems.push(taperTube(c, 0.0018, 0.0008, 28, 3));
      ivyAlong(c, { spacing: sp(opts.full ? 0.021 : 0.028), size: 0.068, tipSize: 0.032, spread: opts.full ? 0.02 : 0.008, age0: 0.25, droop: 1.1 }, leaves, r);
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

/**
 * Pothos leaf colour and variegation by age (0 = old, by the pot; 1 = a fresh vine tip). Near
 * neutral so the photo's golden streaks survive; old leaves go deeper green, a few yellow off,
 * young ones are lighter lime and only faintly streaked yet.
 */
function pothosLook(age: number, r: Rng): { color: Color; vari: number } {
  if (age < 0.3 && r() < 0.12) return { color: new Color(1.32, 1.08, 0.4).multiplyScalar(0.85 + r() * 0.2), vari: 0.5 };
  const k = 0.8 + r() * 0.28;
  const young = clamp01((age - 0.72) / 0.28);
  const old = clamp01((0.4 - age) / 0.4);
  const color = new Color(
    k * (0.84 - old * 0.1 + young * 0.14),
    k * (0.94 - old * 0.04 + young * 0.18),
    k * (0.6 - old * 0.06 - young * 0.08),
  );
  return { color, vari: clamp01(0.3 + r() * 0.6 - young * 0.4 - old * 0.15) };
}

/**
 * Cheap foliage occlusion for the pothos: each leaf is darkened by the leaves crowding the
 * hemisphere in front of / above it (weighted by their size and closeness), more so deep in the
 * crown by the soil. Leaves hanging in front of the sill lose most of their glow-through.
 */
function shadePothos(leaves: Leaf[]): void {
  const R = 0.1;
  const d = new Vector3();
  const n = new Vector3();
  for (const l of leaves) {
    n.copy(l.normal).normalize();
    let s = 0;
    for (const o of leaves) {
      if (o === l) continue;
      d.subVectors(o.pos, l.pos);
      const dist = d.length();
      if (dist > R || dist < 1e-5) continue;
      d.divideScalar(dist);
      const facing = Math.max(d.dot(n), d.y, 0);
      s += (1 - dist / R) ** 2 * (o.size / 0.08) ** 2 * (0.25 + 0.75 * facing);
    }
    const rxz = Math.hypot(l.pos.x, l.pos.z);
    const crown = l.pos.y > 0.09 ? clamp01(1 - rxz / 0.08) * clamp01((0.24 - l.pos.y) / 0.1) : 0;
    const occ = Math.max(0.28, 1 - 0.2 * s - 0.32 * crown);
    const trans = l.pos.y < -0.02 ? 0.22 : l.pos.y < 0.03 ? 0.6 : 1;
    l.shade = [occ, l.shade?.[1] ?? 0.8, trans];
  }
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
    const look = pothosLook(age, r);
    leaves.push({
      pos: end, normal, tip, size, width: 0.86 + r() * 0.24,
      cell: CELL.pothos[Math.floor(r() * 3)], flip: r() < 0.5, color: look.color, profile: Math.floor(r() * 3),
      shade: [1, look.vari, 1],
    });
  };

  // Crown: leaves on longer petioles rising out of the soil at many angles.
  const nCrown = 13;
  for (let i = 0; i < nCrown; i++) {
    const a = (i / nCrown) * Math.PI * 2 + r() * 0.5;
    const out = new Vector3(Math.cos(a), 0, Math.sin(a));
    const base = new Vector3(Math.cos(a) * 0.012 * r(), 0.104, Math.sin(a) * 0.012 * r());
    const reach = 0.03 + r() * 0.06;
    const rise = 0.04 + r() * 0.09;
    const end = base.clone().addScaledVector(out, reach).add(new Vector3(0, rise, 0));
    const mid = base.clone().addScaledVector(out, reach * 0.3).add(new Vector3(0, rise * 0.8, 0));
    stems.push(taperTube(new CatmullRomCurve3([base, mid, end]), 0.002, 0.0014, 50, 3));
    const normal = up.clone().multiplyScalar(0.6 + r() * 0.5).addScaledVector(out, 0.5 + r() * 0.5).add(new Vector3(0, 0, 0.3));
    const tip = out.clone().add(new Vector3((r() - 0.5) * 0.6, -0.2 - r() * 0.5, 0));
    // The tallest crown leaves are the newest.
    const look = pothosLook(clamp01(rise / 0.13) * 0.9, r);
    leaves.push({
      pos: end, normal, tip, size: 0.085 + r() * 0.035, width: 0.86 + r() * 0.2,
      cell: CELL.pothos[i % 3], flip: r() < 0.5, color: look.color, profile: Math.floor(r() * 3),
      shade: [1, look.vari, 1],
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
  shadePothos(leaves);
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

const hex = (h: string) => new Color(h);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Tube along a curve with a radius and a vertex colour per position along it (u = 0..1). */
function shapedTube(curve: Curve<Vector3>, radius: (u: number) => number, color: (u: number) => Color, perMetre = 70, radial = 6): BufferGeometry {
  const segs = Math.max(4, Math.min(160, Math.round(curve.getLength() * perMetre)));
  const g = new TubeGeometry(curve, segs, 1, radial, false);
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const p = new Vector3();
  const c = new Vector3();
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    curve.getPointAt(u, c);
    const r = radius(u);
    const cc = color(u);
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      p.fromBufferAttribute(pos, k).sub(c).multiplyScalar(r).add(c);
      pos.setXYZ(k, p.x, p.y, p.z);
      col.set([cc.r, cc.g, cc.b], k * 3);
    }
  }
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  return g;
}

/** One flat vertex colour over a whole geometry (so it can merge with vertex-coloured parts). */
function painted(g: BufferGeometry, c: Color): BufferGeometry {
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new Float32BufferAttribute(a, 3));
  return g;
}

/** Point all of a geometry's UVs at one swatch of the flower texture. */
function swatch(g: BufferGeometry, v: number): BufferGeometry {
  const uv = g.attributes.uv;
  const u = (TILE.solid + 0.5) / TILES;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u, v);
  return g;
}

// ---- flower texture

const TILES = 4;
const TILE = { petal: 0, sepal: 1, lip: 2, solid: 3 } as const;
/** v centres of the solid swatches in the last tile. */
const SWATCH = { column: 0.88, anther: 0.63, callus: 0.38, cirrus: 0.13 } as const;

let orchidTex: { map: CanvasTexture; normal: CanvasTexture } | undefined;

/**
 * Phalaenopsis colour, painted per pixel: blush-pink tepals paling to white at the margins and
 * tips with magenta veins fanning from the base (veins at constant across-fraction, so they
 * spread with the petal's width), a magenta lip whose throat is yellow with red bars, and solid
 * swatches for the column, anther cap, callus and cirri. Height from the veins (slightly sunken)
 * plus a fine velvet grain gives the normal map.
 */
function orchidTexture() {
  if (orchidTex) return orchidTex;
  const TW = 128;
  const H = 256;
  const W = TW * TILES;
  const img = new ImageData(W, H);
  const hgt = new Float32Array(W * H);
  type RGB = [number, number, number];
  const mixc = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const hash = (x: number, y: number) => {
    const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
    return s - Math.floor(s);
  };
  const veinsAt = (u: number, s: number, K: number, seed: number) => {
    let v = 0;
    for (let k = 0; k < K; k++) {
      const f = k / (K - 1) - 0.5;
      const uk = 0.5 + f * 0.9 + 0.01 * Math.sin(s * 13 + k * 2.3 + seed) * s;
      const w = 0.6 + (1 - s) * 0.9;
      v = Math.max(v, Math.exp(-((((u - uk) * TW) / w) ** 2)));
      // Fainter branch veins appear between the main ones further out.
      if (k < K - 1 && s > 0.25) {
        const ub = uk + 0.45 / (K - 1) + 0.008 * Math.sin(s * 9 + k);
        v = Math.max(v, 0.5 * smooth(0.25, 0.4, s) * Math.exp(-((((u - ub) * TW) / 0.6) ** 2)));
      }
    }
    return v;
  };
  const edge: RGB = [244, 232, 238];
  const blush: RGB = [238, 176, 206];
  const deep: RGB = [214, 104, 160];
  const veinC: RGB = [178, 36, 112];
  const lipC: RGB = [176, 28, 98];
  const lipTip: RGB = [216, 86, 150];
  const lipVein: RGB = [116, 12, 66];
  const yellow: RGB = [248, 200, 64];
  const bar: RGB = [196, 40, 52];
  for (let y = 0; y < H; y++) {
    const s = 1 - (y + 0.5) / H;
    for (let x = 0; x < W; x++) {
      const tile = Math.floor(x / TW);
      const u = (x % TW + 0.5) / TW;
      const a = Math.abs(u - 0.5) * 2;
      let c: RGB;
      let h = 0.03 * hash(x, y);
      if (tile === TILE.petal || tile === TILE.sepal) {
        const petal = tile === TILE.petal;
        const g = clamp01(s * 0.85 + a * 0.55 - (petal ? 0 : 0.08));
        c = mixc(deep, blush, smooth(0, 0.42, g));
        c = mixc(c, edge, smooth(0.32, 1, g));
        const v = veinsAt(u, s, petal ? 15 : 9, tile * 3.1) * (1 - smooth(0.05, 0.95, s)) * (petal ? 0.85 : 0.6) + 0.06;
        c = mixc(c, veinC, clamp01(v));
        h -= v * 0.5;
      } else if (tile === TILE.lip) {
        const bars = 0.5 + 0.5 * Math.sin(s * 95);
        let throat = mixc(yellow, bar, smooth(0.6, 0.95, bars) * 0.7 * (1 - smooth(0.2, 0.6, a)));
        throat = mixc(throat, lipC, smooth(0.45, 0.9, a) * 0.85);
        let body = mixc(lipC, lipTip, smooth(0.55, 1, s) * 0.8);
        const v = veinsAt(u, s, 9, 7) * 0.7;
        body = mixc(body, lipVein, v);
        c = mixc(throat, body, smooth(0.3, 0.42, s));
        h -= v * 0.4 + smooth(0.6, 0.9, bars) * (1 - smooth(0.3, 0.42, s)) * 0.3;
      } else {
        const swatches: [number, RGB][] = [
          [SWATCH.column, [250, 234, 242]],
          [SWATCH.anther, [246, 232, 196]],
          [SWATCH.callus, [248, 196, 60]],
          [SWATCH.cirrus, [236, 186, 120]],
        ];
        c = swatches.reduce((best, sw) => (Math.abs(sw[0] - s) < Math.abs(best[0] - s) ? sw : best))[1];
        h = 0;
      }
      const i = (y * W + x) * 4;
      img.data[i] = c[0];
      img.data[i + 1] = c[1];
      img.data[i + 2] = c[2];
      img.data[i + 3] = 255;
      hgt[y * W + x] = h;
    }
  }
  const nimg = new ImageData(W, H);
  const k = 2.2;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = hgt[y * W + Math.min(W - 1, x + 1)] - hgt[y * W + Math.max(0, x - 1)];
      const dy = hgt[Math.min(H - 1, y + 1) * W + x] - hgt[Math.max(0, y - 1) * W + x];
      const n = new Vector3(-dx * k, dy * k, 1).normalize();
      const i = (y * W + x) * 4;
      nimg.data[i] = (n.x * 0.5 + 0.5) * 255;
      nimg.data[i + 1] = (n.y * 0.5 + 0.5) * 255;
      nimg.data[i + 2] = (n.z * 0.5 + 0.5) * 255;
      nimg.data[i + 3] = 255;
    }
  }
  const canvas = (d: ImageData) => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    c.getContext('2d')!.putImageData(d, 0, 0);
    return c;
  };
  const map = new CanvasTexture(canvas(img));
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  const normal = new CanvasTexture(canvas(nimg));
  return (orchidTex = { map, normal });
}

// ---- flower

interface TepalOpts {
  L: number;
  W: number;
  /** Direction out from the flower centre, radians clockwise from up. */
  angle: number;
  /** Where along its length it is widest (0..1), and its base width as a fraction of W. */
  peak: number;
  claw: number;
  /** Bend toward the viewer (+z) along the length, tip bent back, edges cupped forward. */
  lift: number;
  reflex: number;
  cup: number;
  /** Distance from the centre where it starts, and depth offset (sepals sit behind petals). */
  r0: number;
  z0: number;
  tile: number;
  v0?: number;
  v1?: number;
  base?: Vector3;
}

/** One sepal/petal/lobe: a gently cupped, reflexed blade facing +z, UV'd into its texture tile. */
function tepal(o: TepalOpts): { geo: BufferGeometry; tip: Vector3 } {
  const ns = 7;
  const nt = 6;
  const e = Math.log(0.5) / Math.log(o.peak);
  const dir = new Vector3(Math.sin(o.angle), Math.cos(o.angle), 0);
  const perp = new Vector3(Math.cos(o.angle), -Math.sin(o.angle), 0);
  const base = (o.base ?? new Vector3()).clone().addScaledVector(dir, o.r0).add(new Vector3(0, 0, o.z0));
  const v0 = o.v0 ?? 0;
  const v1 = o.v1 ?? 1;
  const u0 = (o.tile + 0.03) / TILES;
  const uw = 0.94 / TILES;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const p = new Vector3();
  const tip = new Vector3();
  for (let i = 0; i <= ns; i++) {
    const s = i / ns;
    const w = o.W * Math.max(o.claw * (1 - s), Math.pow(Math.sin(Math.PI * Math.pow(s, e)), 0.62));
    const zs = o.L * (o.lift * s - o.reflex * s * s);
    for (let j = 0; j <= nt; j++) {
      const t = (j / nt) * 2 - 1;
      p.copy(base).addScaledVector(dir, s * o.L).addScaledVector(perp, (t * w) / 2);
      p.z += zs + o.cup * t * t * w * 0.5 + 0.05 * w * Math.sin(t * 4.2 + s * 5 + o.angle * 3) * t * t * s;
      pos.push(p.x, p.y, p.z);
      uv.push(u0 + (t * 0.5 + 0.5) * uw, v0 + s * (v1 - v0));
      if (i === ns && j === nt / 2) tip.copy(p);
    }
  }
  for (let i = 0; i < ns; i++) {
    for (let j = 0; j < nt; j++) {
      const a = i * (nt + 1) + j;
      const b = a + nt + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return { geo: g, tip };
}

/**
 * A Phalaenopsis flower facing +z, dorsal sepal up, ~7.5 cm across: three narrower sepals
 * behind, two broad round petals, the lip (two side lobes standing up around the column, the
 * mid-lobe thrust forward with two curled cirri), the yellow callus and the column with its
 * anther cap. `open` < 1 cups everything forward for a flower still opening.
 */
function orchidFlower(open: number): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const shut = 1 - open;
  const add = (o: TepalOpts) => {
    const t = tepal(o);
    parts.push(t.geo);
    return t.tip;
  };
  add({ L: 0.034, W: 0.019, angle: 0, peak: 0.5, claw: 0.3, lift: 0.06 + shut, reflex: 0.12, cup: 0.12, r0: 0.002, z0: -0.0016, tile: TILE.sepal });
  for (const sg of [-1, 1]) {
    add({ L: 0.033, W: 0.019, angle: sg * 2.52, peak: 0.48, claw: 0.3, lift: 0.05 + shut, reflex: 0.1, cup: 0.14, r0: 0.002, z0: -0.0019, tile: TILE.sepal });
  }
  for (const sg of [-1, 1]) {
    add({ L: 0.036, W: 0.041, angle: sg * 1.42, peak: 0.62, claw: 0.14, lift: 0.1 + shut * 1.1, reflex: 0.16, cup: 0.07, r0: 0.0015, z0: 0, tile: TILE.petal });
  }
  const lipBase = new Vector3(0, -0.0045, 0.003);
  for (const sg of [-1, 1]) {
    add({
      L: 0.011, W: 0.0085, angle: sg * 0.55, peak: 0.55, claw: 0.45, lift: 0.9, reflex: -0.15, cup: 0.25,
      r0: 0, z0: 0, tile: TILE.lip, v0: 0.26, v1: 0.62, base: lipBase.clone().add(new Vector3(sg * 0.0042, 0, 0)),
    });
  }
  const tip = add({
    L: 0.019, W: 0.015, angle: Math.PI, peak: 0.5, claw: 0.55, lift: 0.7 + shut * 0.4, reflex: -0.25, cup: 0.45,
    r0: 0.001, z0: 0, tile: TILE.lip, v0: 0.3, v1: 0.98, base: lipBase,
  });
  for (const sg of [-1, 1]) {
    const c = new CatmullRomCurve3([
      tip.clone(),
      tip.clone().add(new Vector3(sg * 0.0025, -0.0022, 0.0015)),
      tip.clone().add(new Vector3(sg * 0.0048, -0.0008, 0.0036)),
      tip.clone().add(new Vector3(sg * 0.0042, 0.0014, 0.0046)),
    ]);
    parts.push(swatch(taperTube(c, 0.00065, 0.0003, 900, 4), SWATCH.cirrus));
  }
  parts.push(swatch(new SphereGeometry(1, 7, 5).scale(0.0028, 0.0018, 0.0024).translate(0, -0.0058, 0.0062), SWATCH.callus));
  // Column: a short club over the lip, the anther cap on its tip; a boss hides where it all meets.
  const col = new CatmullRomCurve3([new Vector3(0, 0.0028, -0.0005), new Vector3(0, 0.0018, 0.0055), new Vector3(0, -0.0002, 0.0105)]);
  parts.push(swatch(taperTube(col, 0.002, 0.0027, 500, 6), SWATCH.column));
  parts.push(swatch(new SphereGeometry(1, 7, 5).scale(0.0027, 0.0024, 0.0024).translate(0, -0.0004, 0.0108), SWATCH.anther));
  parts.push(swatch(new SphereGeometry(1, 7, 5).scale(0.0042, 0.0042, 0.0024).translate(0, 0, -0.0006), SWATCH.column));
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
}

/** Teardrop flower bud with three sepal seams, green at the stalk, blushing toward the tip. */
function budGeometry(): BufferGeometry {
  const prof = [[0, 0], [0.16, 0.04], [0.33, 0.15], [0.42, 0.34], [0.42, 0.55], [0.34, 0.75], [0.2, 0.91], [0.06, 0.99], [0, 1]]
    .map(([x, y]) => new Vector2(x, y));
  const g = new LatheGeometry(prof, 18);
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const green = hex('#5a7a2c');
  const body = hex('#b8728f');
  const tipC = hex('#8e3d5e');
  const seam = hex('#98aa62');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const phi = Math.atan2(z, x);
    const lobe = Math.cos(3 * phi);
    const k = 1 + 0.06 * lobe;
    pos.setXYZ(i, x * k, y, z * k);
    const c = green.clone().lerp(body, smooth(0.04, 0.42, y)).lerp(tipC, smooth(0.6, 1, y) * 0.8);
    c.lerp(seam, (0.5 - 0.5 * lobe) ** 4 * smooth(0.15, 0.8, y) * 0.6);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

// ---- leaves

let leafVeins: CanvasTexture | undefined;
/** Normal map across a monocot leaf: fine parallel veins and the sunken midrib (u = across). */
function orchidLeafNormal(): CanvasTexture {
  if (leafVeins) return leafVeins;
  const W = 256;
  const H = 4;
  const h = (u: number) => 0.18 * Math.cos(2 * Math.PI * u * 28) + 0.06 * Math.cos(2 * Math.PI * u * 71) - 1.2 * Math.exp(-(((u - 0.5) / 0.014) ** 2));
  const img = new ImageData(W, H);
  for (let x = 0; x < W; x++) {
    const u = (x + 0.5) / W;
    const d = (h(u + 0.5 / W) - h(u - 0.5 / W)) * 0.6;
    const n = new Vector3(-d, 0, 1).normalize();
    for (let y = 0; y < H; y++) {
      const i = (y * W + x) * 4;
      img.data[i] = (n.x * 0.5 + 0.5) * 255;
      img.data[i + 1] = (n.y * 0.5 + 0.5) * 255;
      img.data[i + 2] = (n.z * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  c.getContext('2d')!.putImageData(img, 0, 0);
  return (leafVeins = new CanvasTexture(c));
}

interface OrchidLeafSpec {
  len: number;
  width: number;
  /** Starting pitch (rad) and how much it droops by the tip. */
  rise: number;
  droop: number;
  /** Direction in the xz plane: (cos psi, sin psi), +z toward the room. */
  psi: number;
  twist: number;
  thick: number;
  y0: number;
  /** 0 = newest, 1 = the oldest bottom leaf (yellowing a touch at the tip). */
  age: number;
}

/**
 * A thick, fleshy Phalaenopsis leaf as a closed shell: lens-shaped section (thickest along
 * the midrib, meeting in a crisp edge), folded tight where it clasps the crown and opening into
 * a shallow gutter, widest past the middle with a rounded tip. Glossy dark green on top, paler
 * and faintly purple-flushed underneath.
 */
function fleshyLeaf(o: OrchidLeafSpec): BufferGeometry {
  const nl = 14;
  const nw = 8;
  const row = nw + 1;
  const n = (nl + 1) * row;
  const pos = new Float32Array(n * 2 * 3);
  const col = new Float32Array(n * 2 * 3);
  const uv = new Float32Array(n * 2 * 2);
  const cx = Math.cos(o.psi);
  const cz = Math.sin(o.psi);
  const put = (k: number, lx: number, ly: number, lz: number) => {
    // Leaf frame: lx outward, ly up, lz across (right-handed with the outward direction).
    pos.set([lx * cx - lz * cz, ly + o.y0, lx * cz + lz * cx], k * 3);
  };
  const upBase = hex('#8c9c4c');
  const up = hex('#2b5320');
  const upEdge = hex('#1c3714');
  const old = hex('#9c8a3a');
  const under = hex('#62803e');
  const underBase = hex('#7d6a62');
  let h = 0.004;
  let y = 0;
  const ds = o.len / nl;
  for (let i = 0; i <= nl; i++) {
    const t = i / nl;
    const th = o.rise - o.droop * Math.pow(t, 1.4);
    if (i > 0) {
      h += Math.cos(th) * ds;
      y += Math.sin(th) * ds;
    }
    let w = o.width * (0.3 + 0.7 * Math.sqrt(Math.max(0, 1 - ((t - 0.6) / 0.6) ** 2)));
    if (t > 0.8) w *= Math.sqrt(Math.max(0, 1 - ((t - 0.8) / 0.2) ** 2));
    const nh = -Math.sin(th);
    const ny = Math.cos(th);
    const fold = lerp(0.5, 0.12, Math.min(1, t * 1.7));
    const half = o.thick * lerp(1, 0.45, t) * 0.5;
    for (let j = 0; j <= nw; j++) {
      const s = (j / nw) * 2 - 1;
      const off = Math.abs(s) * w * fold * 0.5 + o.twist * s * t * w;
      const th2 = half * Math.pow(Math.max(0, 1 - s * s), 0.4);
      const k = i * row + j;
      put(k, h + nh * (off + th2), y + ny * (off + th2), s * w * 0.5);
      put(n + k, h + nh * (off - th2), y + ny * (off - th2), s * w * 0.5);
      uv.set([(s + 1) / 2, t], k * 2);
      uv.set([(s + 1) / 2, t], (n + k) * 2);
      const ct = upBase.clone().lerp(up, smooth(0, 0.3, t)).lerp(upEdge, s * s * 0.4);
      ct.lerp(old, o.age * smooth(0.72, 1, t + Math.abs(s) * 0.08) * 0.7);
      const cb = underBase.clone().lerp(under, smooth(0, 0.28, t)).lerp(old, o.age * smooth(0.75, 1, t) * 0.5);
      col.set([ct.r, ct.g, ct.b], k * 3);
      col.set([cb.r, cb.g, cb.b], (n + k) * 3);
    }
  }
  // Wind the top so it faces up/out (checked on a mid quad), the bottom the other way.
  const P = (k: number) => new Vector3(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]);
  const m = Math.floor(nl / 2) * row + Math.floor(nw / 2);
  const outward = P(m).sub(P(n + m));
  const flip = new Vector3().crossVectors(P(m + 1).sub(P(m)), P(m + row).sub(P(m))).dot(outward) < 0;
  const idx: number[] = [];
  const tri = (a: number, b: number, c: number, f: boolean) => (f ? idx.push(a, c, b) : idx.push(a, b, c));
  for (let i = 0; i < nl; i++) {
    for (let j = 0; j < nw; j++) {
      const a = i * row + j;
      tri(a, a + 1, a + row, flip);
      tri(a + 1, a + row + 1, a + row, flip);
      tri(n + a, n + a + 1, n + a + row, !flip);
      tri(n + a + 1, n + a + row + 1, n + a + row, !flip);
    }
  }
  // Close the clasping base (both windings: it is tiny and mostly buried).
  for (let j = 0; j < nw; j++) {
    for (const f of [false, true]) {
      tri(j, n + j, j + 1, f);
      tri(j + 1, n + j, n + j + 1, f);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---- pot and bark

/** Outer pot radius at height y (for roots hugging it). */
const POT_OUTER: [number, number][] = [[0, 0.04], [0.007, 0.046], [0.018, 0.049], [0.035, 0.054], [0.06, 0.057], [0.085, 0.058], [0.1, 0.0585], [0.104, 0.06], [0.108, 0.0598], [0.11, 0.0575]];
function potR(y: number): number {
  for (let i = 1; i < POT_OUTER.length; i++) {
    const [y1, r1] = POT_OUTER[i];
    const [y0, r0] = POT_OUTER[i - 1];
    if (y <= y1) return lerp(r0, r1, clamp01((y - y0) / (y1 - y0)));
  }
  return POT_OUTER[POT_OUTER.length - 1][1];
}

function speckleTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 256, 128);
  const r = rng(7);
  // Soft mottling in the glaze, then iron speckles.
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = `rgba(${200 + r() * 40},${215 + r() * 30},${205 + r() * 30},0.25)`;
    ctx.beginPath();
    ctx.ellipse(r() * 256, r() * 128, 6 + r() * 18, 3 + r() * 8, r() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = `rgba(${70 + r() * 40},${50 + r() * 25},${30 + r() * 20},${0.5 + r() * 0.5})`;
    ctx.beginPath();
    ctx.arc(r() * 256, r() * 128, 0.4 + r() * r() * 1.4, 0, Math.PI * 2);
    ctx.fill();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(3, 4);
  t.anisotropy = 4;
  return t;
}

/**
 * Stoneware cachepot in a reactive celadon glaze: pooling darker toward a wavy drip line,
 * breaking thin and toasty over the rolled rim, an unglazed clay foot, iron speckle throughout.
 */
function orchidPot(): Mesh {
  const prof: [number, number][] = [
    [0, 0.001], [0.036, 0.001], [0.04, 0], [0.044, 0.002], [0.046, 0.007], [0.0455, 0.01], [0.0465, 0.012], [0.0475, 0.014],
    [0.0485, 0.016], [0.049, 0.018], [0.05, 0.021], [0.0515, 0.026], [0.054, 0.035], [0.0558, 0.047], [0.057, 0.06], [0.0577, 0.073],
    [0.058, 0.085], [0.0585, 0.1], [0.06, 0.104], [0.0598, 0.108], [0.0575, 0.1105], [0.0552, 0.1085], [0.0545, 0.1], [0.053, 0.09], [0, 0.088],
  ];
  const g = new LatheGeometry(prof.map(([x, y]) => new Vector2(x, y)), 40);
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const clay = hex('#a8825e');
  const glaze = hex('#a9bfa8');
  const pool = hex('#4c6c5a');
  const rimC = hex('#c8b48c');
  const rimIdx = prof.findIndex(([, y]) => y === 0.104);
  for (let i = 0; i < pos.count; i++) {
    const j = i % prof.length;
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const phi = Math.atan2(z, x);
    const drip = 0.017 + 0.0035 * Math.sin(phi * 5 + 0.7) + 0.002 * Math.sin(phi * 13 + 2.1) + 0.0015 * Math.max(0, Math.sin(phi * 9));
    let c: Color;
    if (y < drip && j < rimIdx) c = clay.clone();
    else {
      c = glaze.clone().lerp(pool, smooth(drip + 0.022, drip, y) * 0.85);
      if (j >= rimIdx && j <= rimIdx + 2) c.lerp(rimC, j === rimIdx + 1 ? 0.7 : 0.35);
      if (j > rimIdx + 2) c.multiplyScalar(0.55).lerp(pool, 0.3);
    }
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  const m = new Mesh(g, new MeshPhysicalMaterial({
    vertexColors: true, map: speckleTexture(), roughness: 0.3, clearcoat: 0.75, clearcoatRoughness: 0.12,
  }));
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function barkFibreTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e8ded4';
  ctx.fillRect(0, 0, 64, 64);
  const r = rng(13);
  for (let i = 0; i < 46; i++) {
    ctx.strokeStyle = `rgba(${90 + r() * 50},${70 + r() * 30},${55 + r() * 20},${0.3 + r() * 0.5})`;
    ctx.lineWidth = 0.6 + r() * 1.6;
    const y = r() * 64;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(20, y + (r() - 0.5) * 6, 44, y + (r() - 0.5) * 6, 64, y + (r() - 0.5) * 4);
    ctx.stroke();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** Fir-bark chunks heaped in the pot (faceted, fibrous, red-brown to weathered grey) with tufts of sphagnum. */
function barkBed(r: Rng): Group {
  const g = new Group();
  const under = new Mesh(new CircleGeometry(0.0535, 28).rotateX(-Math.PI / 2).translate(0, 0.093, 0), new MeshStandardMaterial({ color: '#1e130b', roughness: 1 }));
  under.receiveShadow = true;
  g.add(under);
  // An irregular chunk: jitter the dodecahedron's corners consistently across its faces.
  const chip = new DodecahedronGeometry(1, 0);
  const cp = chip.attributes.position;
  const jit = new Map<string, number>();
  for (let i = 0; i < cp.count; i++) {
    const key = `${cp.getX(i).toFixed(3)},${cp.getY(i).toFixed(3)},${cp.getZ(i).toFixed(3)}`;
    if (!jit.has(key)) jit.set(key, 0.75 + r() * 0.5);
    const k = jit.get(key)!;
    cp.setXYZ(i, cp.getX(i) * k, cp.getY(i) * k, cp.getZ(i) * k);
  }
  chip.computeVertexNormals();
  const n = 84;
  const chips = new InstancedMesh(chip, new MeshStandardMaterial({ map: barkFibreTexture(), roughness: 0.92 }), n);
  const o = new Object3D();
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * 0.047;
    o.position.set(Math.cos(a) * d, 0.095 + r() * 0.006 + (1 - d / 0.05) * 0.004, Math.sin(a) * d);
    o.rotation.set((r() - 0.5) * 0.9, r() * Math.PI, (r() - 0.5) * 0.9);
    o.scale.set(0.0055 + r() * 0.004, 0.0018 + r() * 0.0013, 0.0038 + r() * 0.003);
    o.updateMatrix();
    chips.setMatrixAt(i, o.matrix);
    chips.setColorAt(i, r() < 0.16
      ? new Color().setHSL(0.08, 0.1, 0.24 + r() * 0.1)
      : new Color().setHSL(0.045 + r() * 0.035, 0.42 + r() * 0.16, 0.13 + r() * 0.13));
  }
  // Sunk in the pot: receiving is enough, and keeps ~3k tris out of three shadow maps.
  chips.receiveShadow = true;
  g.add(chips);
  const tuft = new IcosahedronGeometry(1, 1);
  const tp = tuft.attributes.position;
  for (let i = 0; i < tp.count; i++) tp.setY(i, tp.getY(i) * (0.6 + 0.4 * Math.abs(Math.sin(i * 1.7))));
  tuft.computeVertexNormals();
  const moss = new InstancedMesh(tuft, new MeshStandardMaterial({ roughness: 1 }), 6);
  for (let i = 0; i < moss.count; i++) {
    const a = 0.6 + i * 1.05 + r() * 0.4;
    const d = 0.034 + r() * 0.012;
    o.position.set(Math.cos(a) * d, 0.1, Math.sin(a) * d);
    o.rotation.set(0, r() * 3, 0);
    o.scale.set(0.006 + r() * 0.004, 0.0035 + r() * 0.002, 0.005 + r() * 0.003);
    o.updateMatrix();
    moss.setMatrixAt(i, o.matrix);
    moss.setColorAt(i, new Color().setHSL(0.17 + r() * 0.06, 0.3 + r() * 0.15, 0.32 + r() * 0.12));
  }
  moss.receiveShadow = true;
  g.add(moss);
  return g;
}

// ---- assembly

/** Bamboo stake: lathe with raised nodes, straw coloured, darker at the nodes and where it was wet. */
function bambooStake(y0: number, y1: number, r: number): BufferGeometry {
  const nodes = [0.125, 0.205, 0.285];
  const pts: Vector2[] = [new Vector2(0, y0)];
  const ys: number[] = [];
  for (let y = y0; y <= y1; y += 0.0065) ys.push(y);
  for (const nd of nodes) ys.push(nd - 0.0028, nd, nd + 0.0028);
  ys.sort((a, b) => a - b);
  for (const y of ys) {
    let rr = r;
    for (const nd of nodes) rr += 0.00055 * Math.max(0, 1 - Math.abs(y - nd) / 0.003);
    pts.push(new Vector2(rr, y));
  }
  pts.push(new Vector2(r * 0.8, y1 + 0.0008), new Vector2(0, y1 + 0.0008));
  const g = new LatheGeometry(pts, 8);
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const straw = hex('#c6a86e');
  const node = hex('#86663a');
  const wet = hex('#6e5434');
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    let c = straw.clone().multiplyScalar(0.92 + 0.12 * Math.sin(Math.atan2(pos.getZ(i), pos.getX(i)) * 3 + y * 40));
    for (const nd of nodes) c = c.lerp(node, Math.max(0, 1 - Math.abs(y - nd) / 0.0025) * 0.8);
    c.lerp(wet, smooth(0.11, 0.09, y));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  return g;
}

/** Plastic orchid clip: a ring round the stake, a ring round the spike, a bridge between. */
function clip(stake: Vector3, spike: Vector3): BufferGeometry {
  const ring = (c: Vector3, R: number) => new TorusGeometry(R, 0.0011, 5, 14, Math.PI * 1.7).rotateX(Math.PI / 2).translate(c.x, c.y, c.z);
  const mid = stake.clone().lerp(spike, 0.5);
  const d = spike.clone().sub(stake);
  const bridge = new BoxGeometry(d.length(), 0.003, 0.0018).rotateY(-Math.atan2(d.z, d.x)).translate(mid.x, mid.y, mid.z);
  const parts = [ring(stake, 0.0041), ring(spike, 0.0036), bridge];
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
}

const polar = (psi: number, rho: number, y: number) => new Vector3(Math.cos(psi) * rho, y, Math.sin(psi) * rho);

/**
 * Phalaenopsis in a celadon stoneware pot of bark: thick fleshy leaves in two ranks, silver
 * aerial roots over the rim (green growing tips), a spike tied to a bamboo stake with clips
 * that arches over into a cascade of flowers and ends in buds, and a new spike just emerging.
 */
export function orchid(): Group {
  const g = new Group();
  const r = rng(41);
  g.add(orchidPot());
  g.add(barkBed(r));

  // Leaves, oldest and longest at the bottom, alternating left and right.
  const specs: OrchidLeafSpec[] = [
    { len: 0.19, width: 0.074, rise: 0.32, droop: 0.95, psi: -0.12, twist: 0.08, thick: 0.0042, y0: 0.103, age: 1 },
    { len: 0.18, width: 0.078, rise: 0.38, droop: 0.95, psi: Math.PI - 0.25, twist: -0.1, thick: 0.0042, y0: 0.107, age: 0.6 },
    { len: 0.16, width: 0.072, rise: 0.48, droop: 0.9, psi: 0.48, twist: 0.06, thick: 0.004, y0: 0.111, age: 0.3 },
    { len: 0.135, width: 0.066, rise: 0.62, droop: 0.85, psi: Math.PI + 0.38, twist: -0.05, thick: 0.0038, y0: 0.115, age: 0.1 },
    { len: 0.08, width: 0.048, rise: 1.05, droop: 0.55, psi: -1.95, twist: 0.04, thick: 0.0034, y0: 0.119, age: 0 },
  ];
  const leafM = new MeshPhysicalMaterial({
    vertexColors: true, normalMap: orchidLeafNormal(), normalScale: new Vector2(0.4, 0.4),
    roughness: 0.4, specularIntensity: 0.75, clearcoat: 0.5, clearcoatRoughness: 0.24,
    sheen: 0.15, sheenRoughness: 0.5, sheenColor: hex('#b8d090'),
  });
  translucent(leafM, new Color(0.08, 0.14, 0.04), false);
  const crown = painted(new CylinderGeometry(0.009, 0.011, 0.026, 10).translate(0, 0.104, 0), hex('#5a6a32'));
  g.add(merged([...specs.map(fleshyLeaf), crown], leafM));

  // Aerial roots: silvery velamen, a glossy green growing tip, a darker stain where they leave the bark.
  const velamen = hex('#9da496');
  const velamen2 = hex('#7e887a');
  const tipGreen = hex('#6f9a3a');
  const tipBand = hex('#c9d2b2');
  const stain = hex('#7c7a66');
  const hug = (psi: number, y: number, R: number) => polar(psi, potR(y) + R + 0.0007, y);
  const rootSpecs: { pts: Vector3[]; R: number }[] = [
    { R: 0.0034, pts: [polar(0.5, 0.012, 0.099), polar(0.52, 0.036, 0.107), polar(0.55, 0.054, 0.1155), polar(0.57, 0.0605, 0.1155), hug(0.59, 0.103, 0.0034), hug(0.62, 0.084, 0.0034), hug(0.66, 0.06, 0.0034), hug(0.68, 0.042, 0.0034)] },
    { R: 0.0037, pts: [polar(1.2, 0.012, 0.099), polar(1.25, 0.036, 0.108), polar(1.3, 0.054, 0.1162), polar(1.32, 0.0605, 0.1162), hug(1.34, 0.103, 0.0037), hug(1.36, 0.08, 0.0037), hug(1.4, 0.05, 0.0037), hug(1.43, 0.022, 0.0037), polar(1.46, 0.0575, 0.0045), polar(1.52, 0.072, 0.0037), polar(1.64, 0.086, 0.0037)] },
    { R: 0.0038, pts: [polar(2.3, 0.012, 0.102), polar(2.28, 0.034, 0.12), polar(2.25, 0.058, 0.128), polar(2.22, 0.08, 0.122), polar(2.2, 0.095, 0.106), polar(2.19, 0.101, 0.088)] },
    { R: 0.003, pts: [polar(-0.65, 0.012, 0.099), polar(-0.62, 0.036, 0.107), polar(-0.6, 0.054, 0.115), polar(-0.58, 0.0605, 0.1148), hug(-0.56, 0.1, 0.003), hug(-0.53, 0.08, 0.003), hug(-0.5, 0.065, 0.003)] },
    { R: 0.0032, pts: [polar(3.6, 0.02, 0.097), polar(3.62, 0.03, 0.112), polar(3.7, 0.034, 0.126), polar(3.86, 0.029, 0.136)] },
    { R: 0.0029, pts: [polar(0.9, 0.012, 0.1), polar(1.0, 0.028, 0.1025), polar(1.2, 0.04, 0.102), polar(1.5, 0.045, 0.1015)] },
  ];
  const roots = rootSpecs.map(({ pts, R }, ri) => {
    // A little wander so they don't look drawn with a ruler.
    const wob = pts.map((p, i) => (i === 0 || i === pts.length - 1 ? p : p.clone().add(new Vector3((r() - 0.5) * 0.002, (r() - 0.5) * 0.0015, (r() - 0.5) * 0.002))));
    const curve = new CatmullRomCurve3(wob, false, 'centripetal');
    const len = curve.getLength();
    const tipU = 1 - 0.006 / len;
    const seed = ri * 1.7;
    return shapedTube(
      curve,
      (u) => R * 0.74 * (0.88 + 0.08 * Math.sin(u * len * 90 + seed) + 0.05 * Math.sin(u * len * 270 + seed * 2)) * (u > tipU ? Math.sqrt(Math.max(0.02, 1 - ((u - tipU) / (1 - tipU)) ** 2)) : 1),
      (u) => {
        const c = velamen.clone().lerp(velamen2, clamp01(0.5 + 0.35 * Math.sin(u * len * 160 + seed) + 0.3 * Math.sin(u * len * 410 + seed * 3)));
        c.lerp(stain, smooth(0.08, 0, u) * 0.7);
        c.lerp(tipBand, smooth(tipU - 0.06, tipU - 0.01, u) * 0.5);
        return c.lerp(tipGreen, smooth(tipU - 0.02, tipU, u));
      },
      420,
      7,
    );
  });
  g.add(merged(roots, new MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.78, sheen: 0.55, sheenRoughness: 0.6, sheenColor: hex('#dfe6dc'),
  })));

  // The spike: up the stake (two clips), then arching over to the left, flowers below the arch.
  const stakeAt = new Vector3(0.0115, 0, -0.0205);
  const spike = new CatmullRomCurve3([
    new Vector3(0.004, 0.1, -0.014), new Vector3(0.006, 0.13, -0.017), new Vector3(0.0065, 0.2, -0.0175), new Vector3(0.0065, 0.27, -0.0175),
    new Vector3(0.006, 0.32, -0.015), new Vector3(-0.004, 0.36, -0.006), new Vector3(-0.04, 0.392, 0.008), new Vector3(-0.09, 0.402, 0.016),
    new Vector3(-0.14, 0.39, 0.02), new Vector3(-0.182, 0.36, 0.02), new Vector3(-0.212, 0.322, 0.017), new Vector3(-0.228, 0.282, 0.013), new Vector3(-0.232, 0.255, 0.01),
  ], false, 'centripetal');
  const stalkParts: BufferGeometry[] = [];
  const purple = hex('#4e3a34');
  const sGreen = hex('#3d5627');
  const archGreen = hex('#4f6b2c');
  const tipC = hex('#6f8238');
  stalkParts.push(shapedTube(spike, (u) => lerp(0.0027, 0.0013, u), (u) => {
    const c = purple.clone().lerp(sGreen, smooth(0.08, 0.32, u)).lerp(archGreen, smooth(0.45, 0.6, u));
    return c.lerp(tipC, smooth(0.85, 1, u));
  }, 90, 6));
  // Bracts at the lower nodes.
  const tan = new Vector3();
  for (const u of [0.07, 0.19, 0.33]) {
    const p = spike.getPointAt(u);
    spike.getTangentAt(u, tan);
    const cone = new ConeGeometry(0.0034, 0.009, 7, 1, true).translate(0, 0.0035, 0);
    cone.applyMatrix4(new Matrix4().lookAt(tan, new Vector3(), new Vector3(0, 0, 1)).multiply(new Matrix4().makeRotationX(Math.PI / 2)));
    stalkParts.push(painted(cone.translate(p.x, p.y, p.z), hex('#5d5232')));
  }
  // Stake.
  stalkParts.push(bambooStake(0.06, 0.345, 0.0028).translate(stakeAt.x, 0, stakeAt.z));

  // Flowers hang on short pedicels below the arch, overlapping like shingles, facing the room.
  const openGeo = orchidFlower(1);
  const halfGeo = orchidFlower(0.45);
  const tex = orchidTexture();
  const petalM = new MeshPhysicalMaterial({
    map: tex.map, normalMap: tex.normal, normalScale: new Vector2(0.45, 0.45), roughness: 0.55, specularIntensity: 0.5,
    sheen: 0.5, sheenRoughness: 0.4, sheenColor: hex('#fff0f6'), side: DoubleSide,
  });
  translucent(petalM, new Color(0.12, 0.075, 0.09), false);
  type Bloom = { m: Matrix4; c: Color };
  const open: Bloom[] = [];
  const half: Bloom[] = [];
  const pedGreen = hex('#8fa25a');
  const ovary = hex('#d6dcb4');
  const nF = 6;
  const z = new Vector3();
  const y = new Vector3();
  const x = new Vector3();
  for (let i = 0; i < nF; i++) {
    const u = lerp(0.5, 0.82, i / (nF - 1)) + (r() - 0.5) * 0.012;
    const p = spike.getPointAt(u);
    const alt = i % 2 ? 1 : -1;
    const head = p.clone().add(new Vector3((r() - 0.5) * 0.006, -0.022 - r() * 0.006, 0.016 + alt * 0.005));
    z.set(-0.22 + (r() - 0.5) * 0.35, -0.1 + (r() - 0.5) * 0.25, 1).normalize();
    y.set((r() - 0.5) * 0.35, 1, 0).addScaledVector(z, -z.y).normalize();
    x.crossVectors(y, z);
    const sc = (1 - (i / nF) * 0.14) * (0.95 + r() * 0.08);
    const m = new Matrix4().makeBasis(x.clone().multiplyScalar(sc), y.clone().multiplyScalar(sc), z.clone().multiplyScalar(sc)).setPosition(head);
    // Held under paper white: the lamp beside them drove pure white petals straight into the bloom.
    (i === nF - 1 ? half : open).push({ m, c: new Color(0.5, 0.45, 0.47).multiplyScalar(0.92 + r() * 0.1) });
    const back = head.clone().addScaledVector(z, -0.006 * sc);
    const ped = new CatmullRomCurve3([p, p.clone().add(new Vector3(0, -0.008, 0.005)), back], false, 'centripetal');
    stalkParts.push(shapedTube(ped, (t) => lerp(0.0011, 0.0016, t), (t) => pedGreen.clone().lerp(ovary, smooth(0.5, 1, t)), 200, 5));
  }
  for (const [list, geo] of [[open, openGeo], [half, halfGeo]] as const) {
    const im = new InstancedMesh(geo, petalM, list.length);
    list.forEach((b, i) => {
      im.setMatrixAt(i, b.m);
      im.setColorAt(i, b.c);
    });
    im.castShadow = true;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    g.add(im);
  }

  // Buds at the tip, smallest last, nodding down and forward.
  const buds = new InstancedMesh(budGeometry(), new MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.5, specularIntensity: 0.5, clearcoat: 0.2, clearcoatRoughness: 0.35, sheen: 0.2, sheenColor: hex('#f0c8d8'),
  }), 4);
  [0.875, 0.91, 0.945, 0.978].forEach((u, i) => {
    const p = spike.getPointAt(u);
    const L = [0.018, 0.015, 0.0115, 0.0075][i];
    const end = p.clone().add(new Vector3(-0.002, -0.007 - L * 0.1, 0.005));
    stalkParts.push(shapedTube(new CatmullRomCurve3([p, p.clone().lerp(end, 0.5).add(new Vector3(0, 0.001, 0)), end]), () => 0.001, () => pedGreen, 300, 4));
    y.set(-0.25, -0.75, 0.6).normalize();
    z.set(0, 0, 1).addScaledVector(y, -y.z).normalize();
    x.crossVectors(y, z);
    buds.setMatrixAt(i, new Matrix4().makeBasis(x.clone().multiplyScalar(L), y.clone().multiplyScalar(L), z.clone().multiplyScalar(L)).setPosition(end));
  });
  buds.castShadow = true;
  buds.receiveShadow = true;
  buds.computeBoundingSphere();
  g.add(buds);

  // A new spike pushing out sideways from under a lower leaf, with its pointed "mitten" tip.
  const young = new CatmullRomCurve3([new Vector3(-0.004, 0.1, 0.012), new Vector3(-0.012, 0.106, 0.03), new Vector3(-0.016, 0.116, 0.048), new Vector3(-0.014, 0.13, 0.06)], false, 'centripetal');
  stalkParts.push(shapedTube(young, (u) => lerp(0.0026, 0.0009, u * u), (u) => purple.clone().lerp(hex('#7d9440'), smooth(0.2, 1, u)), 160, 6));
  g.add(merged(stalkParts, new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.35 })));

  const clips = merged([
    clip(new Vector3(stakeAt.x, 0.18, stakeAt.z), new Vector3(0.0063, 0.18, -0.0173)),
    clip(new Vector3(stakeAt.x, 0.268, stakeAt.z), new Vector3(0.0065, 0.268, -0.0175)),
  ], new MeshPhysicalMaterial({ color: '#2f4a2a', roughness: 0.35, clearcoat: 0.4, clearcoatRoughness: 0.2 }));
  g.add(clips);
  g.name = 'orchid';
  return g;
}
