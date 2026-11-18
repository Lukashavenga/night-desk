import {
  BoxGeometry, BufferAttribute, CanvasTexture, Color, Matrix4, MeshPhysicalMaterial, MeshStandardMaterial, MirroredRepeatWrapping,
  NoColorSpace, RepeatWrapping, SRGBColorSpace, Vector2, type BufferGeometry, type ColorRepresentation, type Texture,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import woodUrl from '../../assets/textures/wood.jpg';

/*
 * Walnut: a tileable long-grain texture set (albedo, normal, roughness + wear mask) built from the wood.jpg photo
 * with procedural pores, a procedural end-grain set with growth rings, and an
 * "oiled wood" material whose shader adds eased (bevelled) edges and rubbed-through wear along the arrises of
 * box-built boards. Boards come from woodBoard(), which writes the attributes the shader needs.
 */

/** World size of one long-grain texture tile (along the grain, across it) and of one end-grain tile. */
export const WOOD_TILE = { u: 1.5, v: 0.9, end: 0.3 } as const;

// ---------------------------------------------------------------------------
// Periodic value noise (lattice wraps, so every texture tiles seamlessly).

function hash(i: number, j: number, s: number): number {
  let h = (i * 374761393 + j * 668265263 + s * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function vnoise(x: number, y: number, px: number, py: number, s: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const x0 = ((xi % px) + px) % px;
  const y0 = ((yi % py) + py) % py;
  const x1 = (x0 + 1) % px;
  const y1 = (y0 + 1) % py;
  const a = hash(x0, y0, s);
  const b = hash(x1, y0, s);
  const c = hash(x0, y1, s);
  const d = hash(x1, y1, s);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** fBm over u,v in [0,1) with base lattice periods px, py. */
function fbm(u: number, v: number, px: number, py: number, oct: number, s: number): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  for (let k = 0; k < oct; k++) {
    const m = 1 << k;
    sum += vnoise(u * px * m, v * py * m, px * m, py * m, s + k * 17) * amp;
    norm += amp;
    amp *= 0.5;
  }
  return sum / norm;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Normal map from a wrapping height field (Sobel). */
function heightToNormal(h: Float32Array, w: number, hh: number, strength: number, wrap = true): ImageData {
  const out = new ImageData(w, hh);
  const at = (x: number, y: number) => {
    if (wrap) return h[((y + hh) % hh) * w + ((x + w) % w)];
    return h[Math.min(hh - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  };
  for (let y = 0; y < hh; y++) {
    for (let x = 0; x < w; x++) {
      const gx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
      const gy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
      let nx = -gx * strength;
      let ny = gy * strength;
      const len = Math.sqrt(nx * nx + ny * ny + 1);
      nx /= len;
      ny /= len;
      const i = (y * w + x) * 4;
      out.data[i] = (nx * 0.5 + 0.5) * 255;
      out.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      out.data[i + 2] = (0.5 / len + 0.5) * 255;
      out.data[i + 3] = 255;
    }
  }
  return out;
}

function canvasTex(d: ImageData, srgb: boolean): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = d.width;
  c.height = d.height;
  c.getContext('2d')!.putImageData(d, 0, 0);
  const t = new CanvasTexture(c);
  t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

export interface WoodTextures {
  map: Texture;
  normal: Texture;
  /** G = roughness, R = wear mask (where edge wear breaks through). */
  rough: Texture;
  endMap: Texture;
  endNormal: Texture;
  endRough: Texture;
}

let cached: WoodTextures | undefined;

/** Walnut texture set, generated once and shared. */
export function walnutTextures(): WoodTextures {
  if (cached) return cached;
  // Long grain from the wood.jpg photo: its six plank strips with the seams cut out, restacked edge to edge
  // like a glued-up panel, then layered with fine elongated pores. u runs along the grain.
  const W = 1024;
  const H = 1024;
  const col = new ImageData(W, H);
  const rough = new ImageData(W, H);
  for (let i = 0; i < W * H; i++) {
    col.data.set([96, 58, 38, 255], i * 4);
    rough.data.set([128, 180, 0, 255], i * 4);
  }
  const flat = new ImageData(W, H);
  for (let i = 0; i < W * H; i++) flat.data.set([128, 128, 255, 255], i * 4);
  const mapT = canvasTex(col, true);
  const normalT = canvasTex(flat, false);
  const roughT = canvasTex(rough, false);
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, W, H);
    const src = ctx.getImageData(0, 0, W, H).data;
    // Strip rows (seams at ~0, 160, 340, 510, 681, 851), shuffled so neighbours differ from the photo.
    const strips: [number, number][] = [[346, 505], [5, 155], [687, 846], [166, 335], [857, 1018], [516, 676]];
    const band = H / strips.length;
    const height = new Float32Array(W * H);
    const pores = new Float32Array(W * H);
    const out = col.data;
    const gain = [0.9, 1.04, 1.18]; // pull the photo's red toward walnut chocolate
    for (let y = 0; y < H; y++) {
      const b = Math.min(strips.length - 1, Math.floor(y / band));
      const t = (y - b * band) / band;
      const sy = strips[b][0] + t * (strips[b][1] - strips[b][0]);
      const y0 = Math.floor(sy);
      const fy = sy - y0;
      const v = y / H;
      for (let x = 0; x < W; x++) {
        const u = x / W;
        const pore = smooth(0.8, 0.92, vnoise(u * 110, v * 2600, 110, 2600, 41));
        pores[y * W + x] = pore;
        const fleck = vnoise(u * 7, v * 1600, 7, 1600, 37) * 0.6 + vnoise(u * 3, v * 700, 3, 700, 39) * 0.4;
        const i = (y * W + x) * 4;
        const j0 = (y0 * W + x) * 4;
        const j1 = (Math.min(H - 1, y0 + 1) * W + x) * 4;
        let lum = 0;
        for (let k = 0; k < 3; k++) {
          const val = (src[j0 + k] * (1 - fy) + src[j1 + k] * fy) * gain[k] * (1 - pore * 0.45) * (0.9 + 0.2 * fleck);
          out[i + k] = Math.min(255, val);
          lum += val * [0.299, 0.587, 0.114][k];
        }
        out[i + 3] = 255;
        height[y * W + x] = (lum / 255) * 0.55;
        rough.data[i] = (vnoise(u * 14, v * 14, 14, 14, 71) * 0.65 + vnoise(u * 40, v * 40, 40, 40, 73) * 0.35) * 255;
        rough.data[i + 1] = Math.min(1, 0.58 + (1 - lum / 110) * 0.18 + pore * 0.16) * 255;
      }
    }
    // Blur so the photo's colour edges read as soft figure, not embossed ridges.
    for (let pass = 0; pass < 2; pass++) {
      const tmp = height.slice();
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          let sum = 0;
          for (let d = -1; d <= 1; d++) sum += tmp[y * W + ((x + d + W) % W)] * 2 + tmp[((y + d + H) % H) * W + x];
          height[y * W + x] = sum / 9;
        }
      }
    }
    // Pores go in after the blur so they stay crisp in the normal map.
    for (let i = 0; i < W * H; i++) height[i] -= pores[i] * 0.07;
    (mapT.image as HTMLCanvasElement).getContext('2d')!.putImageData(col, 0, 0);
    (normalT.image as HTMLCanvasElement).getContext('2d')!.putImageData(heightToNormal(height, W, H, 1.0), 0, 0);
    (roughT.image as HTMLCanvasElement).getContext('2d')!.putImageData(rough, 0, 0);
    mapT.needsUpdate = normalT.needsUpdate = roughT.needsUpdate = true;
  };
  img.src = woodUrl;
  const NR = 26;
  const early = [0.43, 0.27, 0.18];
  const late = [0.26, 0.15, 0.095];

  // End grain: growth rings round a pith off the board, dense pores, thirstier (darker, drier) surface.
  const E = 256;
  const ecol = new ImageData(E, E);
  const erough = new ImageData(E, E);
  const eh = new Float32Array(E * E);
  for (let y = 0; y < E; y++) {
    const v = y / E;
    for (let x = 0; x < E; x++) {
      const u = x / E;
      const d = Math.hypot(u + 0.35, v - 1.6);
      const r = d * NR + fbm(u, v, 3, 3, 2, 81) * 1.2;
      const f = r - Math.floor(r);
      const lw = smooth(0.35, 0.9, f) * (1 - smooth(0.9, 1, f));
      const pore = smooth(0.74, 0.9, vnoise(u * 110, v * 110, 110, 110, 91));
      const ray = smooth(0.8, 0.95, vnoise(Math.atan2(v - 1.6, u + 0.35) * 900, d * 6, 1e6, 1e6, 97));
      const tone = 0.85 + 0.25 * fbm(u, v, 4, 4, 2, 99);
      const i = (y * E + x) * 4;
      for (let c = 0; c < 3; c++) {
        const val = (early[c] + (late[c] - early[c]) * lw) * 0.72 * tone * (1 - pore * 0.5) * (1 + ray * 0.15);
        ecol.data[i + c] = Math.min(255, val * 255);
      }
      ecol.data[i + 3] = 255;
      eh[y * E + x] = lw * 0.4 - pore * 0.9;
      erough.data[i] = 0;
      erough.data[i + 1] = (0.8 + pore * 0.15) * 255;
      erough.data[i + 2] = 0;
      erough.data[i + 3] = 255;
    }
  }

  const endMap = canvasTex(ecol, true);
  const endNormal = canvasTex(heightToNormal(eh, E, E, 1.2, false), false);
  const endRough = canvasTex(erough, false);
  for (const t of [endMap, endNormal, endRough]) t.wrapS = t.wrapT = MirroredRepeatWrapping;
  cached = {
    map: mapT,
    normal: normalT,
    rough: roughT,
    endMap,
    endNormal,
    endRough,
  };
  return cached;
}

// ---------------------------------------------------------------------------
// Boards

export interface BoardOpts {
  /** World axis the grain runs along (default: the longest side). */
  grain?: 'x' | 'y' | 'z';
  /** Per-board tone (vertex colour multiplier). */
  tint?: ColorRepresentation;
  /** Picks which part of the texture this board shows. */
  seed?: number;
}

/**
 * A box-built board centred at the origin with world-scaled UVs, grain along `grain`, and the attributes the
 * oiled-wood shader reads: `aEdge` (face-local 0..1 coords + face size in metres, for eased and worn edges)
 * and `color` (tone). Returns long-grain faces and the two end-grain faces as separate geometries.
 */
export function woodBoard(sx: number, sy: number, sz: number, opts: BoardOpts = {}): { sides: BufferGeometry; ends: BufferGeometry } {
  const grain = opts.grain ?? (sx >= sy && sx >= sz ? 'x' : sy >= sz ? 'y' : 'z');
  // Build along local x, then turn so local x lies on the grain axis.
  const [L, A, B] = grain === 'x' ? [sx, sy, sz] : grain === 'y' ? [sy, sx, sz] : [sz, sy, sx];
  const geo = new BoxGeometry(L, A, B).toNonIndexed();
  const uv = geo.attributes.uv;
  const n = uv.count;
  const edge = new Float32Array(n * 4);
  const color = new Float32Array(n * 3);
  const tint = new Color(opts.tint ?? '#ffffff');
  const s = opts.seed ?? 0;
  const offU = hash(s, 3, 7);
  const offV = Math.floor(hash(s, 4, 7) * 6) / 6 + 0.012; // start on a strip so glue lines sit inside the board
  const dims: [number, number][] = [[B, A], [B, A], [L, B], [L, B], [L, A], [L, A]];
  for (let i = 0; i < n; i++) {
    const face = Math.floor(i / 6);
    const [du, dv] = dims[face];
    const fu = uv.getX(i);
    const fv = uv.getY(i);
    edge.set([fu, fv, du, dv], i * 4);
    color.set([tint.r, tint.g, tint.b], i * 3);
    if (face < 2) uv.setXY(i, (fu * du) / WOOD_TILE.end + offU * 0.5, (fv * dv) / WOOD_TILE.end + offV * 0.5);
    else uv.setXY(i, (fu * du) / WOOD_TILE.u + offU, (fv * dv) / WOOD_TILE.v + offV);
  }
  geo.setAttribute('aEdge', new BufferAttribute(edge, 4));
  geo.setAttribute('color', new BufferAttribute(color, 3));
  if (grain === 'y') geo.applyMatrix4(new Matrix4().makeRotationZ(Math.PI / 2));
  else if (grain === 'z') geo.applyMatrix4(new Matrix4().makeRotationY(-Math.PI / 2));
  // Non-indexed BoxGeometry: faces 0 and 1 (local ±x, the board's ends) are the first 12 vertices.
  const ends = geo.clone();
  for (const k of Object.keys(geo.attributes)) {
    const a = geo.attributes[k] as BufferAttribute;
    ends.setAttribute(k, new BufferAttribute((a.array as Float32Array).slice(0, 12 * a.itemSize), a.itemSize));
    geo.setAttribute(k, new BufferAttribute((a.array as Float32Array).slice(12 * a.itemSize), a.itemSize));
  }
  geo.clearGroups();
  ends.clearGroups();
  return { sides: geo, ends };
}

/**
 * Gives a non-box geometry the oiled-wood attributes (no edge wear, flat tint) and world-scaled UVs.
 * `uvScale` converts the geometry's own UVs to metres (e.g. [circumference, length] for a cylinder);
 * `swap` puts the grain along the geometry's v instead of u.
 */
export function woodify(geo: BufferGeometry, tint: ColorRepresentation = '#ffffff', uvScale: [number, number] = [1, 1], swap = false, darkenSlopes = 0): BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.attributes.position.count;
  const edge = new Float32Array(n * 4).fill(0.5);
  for (let i = 0; i < n; i++) edge.set([0.5, 0.5, 1, 1], i * 4);
  const c = new Color(tint);
  const color = new Float32Array(n * 3);
  const nrm = g.attributes.normal;
  for (let i = 0; i < n; i++) {
    // Optional: faces turned away from +z (bevels, sides of raised fields) take a darker stain.
    const k = darkenSlopes > 0 && nrm.getZ(i) < 0.97 ? 1 - darkenSlopes : 1;
    color.set([c.r * k, c.g * k, c.b * k], i * 3);
  }
  const uv = g.attributes.uv;
  if (uv) {
    for (let i = 0; i < n; i++) {
      const a = uv.getX(i) * uvScale[0];
      const b = uv.getY(i) * uvScale[1];
      const [mu, mv] = swap ? [b, a] : [a, b];
      uv.setXY(i, mu / WOOD_TILE.u, mv / WOOD_TILE.v);
    }
  }
  g.setAttribute('aEdge', new BufferAttribute(edge, 4));
  g.setAttribute('color', new BufferAttribute(color, 3));
  return g;
}

/** Merges geometries that share the oiled-wood attribute layout. */
export function mergeWood(geos: BufferGeometry[]): BufferGeometry {
  const keep = ['position', 'normal', 'uv', 'aEdge', 'color'];
  for (const g of geos) for (const k of Object.keys(g.attributes)) if (!keep.includes(k)) g.deleteAttribute(k);
  return mergeGeometries(geos, false)!;
}

// ---------------------------------------------------------------------------
// Material

export interface OiledWoodOpts {
  color?: ColorRepresentation;
  /** Multiplies the roughness map (≈0.62–0.9). Lower = more satin. */
  roughness?: number;
  /** Radius of the eased edge, metres. */
  bevel?: number;
  /** Width of the rubbed-through band along edges, metres. */
  wear?: number;
  /** Use the end-grain texture set. */
  endGrain?: boolean;
  specularIntensity?: number;
  envMapIntensity?: number;
}

/**
 * Oiled wood: no clearcoat, satin-to-matte roughness from the texture, plus a shader pass that eases each
 * board's arrises (normal tilted toward the edge) and rubs the finish off along them (lighter, drier wood).
 */
export function oiledWood(o: OiledWoodOpts = {}): MeshStandardMaterial {
  const t = walnutTextures();
  const mat = new MeshPhysicalMaterial({
    color: o.color ?? '#ffffff',
    map: o.endGrain ? t.endMap : t.map,
    normalMap: o.endGrain ? t.endNormal : t.normal,
    roughnessMap: o.endGrain ? t.endRough : t.rough,
    roughness: o.roughness ?? 1,
    metalness: 0,
    vertexColors: true,
    specularIntensity: o.specularIntensity ?? 0.5,
    envMapIntensity: o.envMapIntensity ?? 0.7,
  });
  mat.normalScale = new Vector2(1, 1);
  const uBevel = { value: o.bevel ?? 0.003 };
  const uWear = { value: o.wear ?? 0.004 };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uBevel = uBevel;
    sh.uniforms.uWear = uWear;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aEdge;\nvarying vec4 vEdge;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEdge = aEdge;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uBevel;\nuniform float uWear;\nvarying vec4 vEdge;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 eLo = vEdge.xy * vEdge.zw;
        vec2 eHi = (1.0 - vEdge.xy) * vEdge.zw;
        float dEdge = min(min(eLo.x, eHi.x), min(eLo.y, eHi.y));
        float wearN = texture2D(roughnessMap, vRoughnessMapUv).r;
        float wear = (1.0 - smoothstep(0.0, uWear * (0.3 + 1.4 * wearN), dEdge)) * smoothstep(0.2, 0.55, wearN);
        // Finish rubbed off: paler, slightly greyed raw walnut.
        vec3 raw = diffuseColor.rgb * 1.7 + vec3(0.025, 0.018, 0.012);
        diffuseColor.rgb = mix(diffuseColor.rgb, raw, wear * 0.75);`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, min(1.0, roughnessFactor + 0.22), wear);')
      .replace(
        '#include <normal_fragment_maps>',
        `#ifdef USE_NORMALMAP_TANGENTSPACE
          vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
          mapN.xy *= normalScale;
          // Eased arris: tilt the normal outward over the last uBevel metres of each face.
          vec2 tilt = vec2(1.0 - smoothstep(0.0, uBevel, eHi.x), 1.0 - smoothstep(0.0, uBevel, eHi.y))
                    - vec2(1.0 - smoothstep(0.0, uBevel, eLo.x), 1.0 - smoothstep(0.0, uBevel, eLo.y));
          mapN.xy += tilt * 1.1;
          normal = normalize(tbn * mapN);
        #endif`,
      );
  };
  mat.customProgramCacheKey = () => 'oiledWood1';
  return mat;
}

// ---------------------------------------------------------------------------
// Aged brass

let brassTex: { map: Texture; rough: Texture } | undefined;

/** Aged, tarnished brass: mottled dark patina with brighter metal where hands rub. */
export function agedBrass(): MeshPhysicalMaterial {
  if (!brassTex) {
    const S = 256;
    const col = new ImageData(S, S);
    const rough = new ImageData(S, S);
    const bright = [0.74, 0.55, 0.3];
    const tarn = [0.4, 0.3, 0.17];
    const verd = [0.3, 0.33, 0.22];
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const u = x / S;
        const v = y / S;
        const t = smooth(0.3, 0.72, fbm(u, v, 8, 8, 3, 201)) * 0.55 + 0.25;
        const g = smooth(0.68, 0.85, fbm(u, v, 6, 6, 3, 211)) * 0.35;
        const speck = smooth(0.8, 0.92, vnoise(u * 64, v * 64, 64, 64, 221));
        const i = (y * S + x) * 4;
        for (let c = 0; c < 3; c++) {
          let val = bright[c] + (tarn[c] - bright[c]) * t;
          val += (verd[c] - val) * g;
          val *= 1 - speck * 0.35;
          col.data[i + c] = val * 255;
        }
        col.data[i + 3] = 255;
        rough.data[i] = 0;
        rough.data[i + 1] = (0.3 + t * 0.35 + g * 0.2 + speck * 0.1) * 255;
        rough.data[i + 2] = 255;
        rough.data[i + 3] = 255;
      }
    }
    brassTex = { map: canvasTex(col, true), rough: canvasTex(rough, false) };
    brassTex.map.repeat.set(36, 36);
    brassTex.rough.repeat.set(36, 36);
  }
  return new MeshPhysicalMaterial({
    color: '#ffffff', map: brassTex.map, roughnessMap: brassTex.rough, roughness: 1, metalness: 1, vertexColors: true,
  });
}
