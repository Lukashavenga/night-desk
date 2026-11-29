import {
  BoxGeometry, BufferGeometry, CanvasTexture, CylinderGeometry, Float32BufferAttribute, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial,
  NoColorSpace, PlaneGeometry, RepeatWrapping, SRGBColorSpace, TorusGeometry, Vector3, type Texture,
} from 'three';
import { noGlint } from '../render/glow';
import woodUrl from '../../assets/textures/wood.jpg';
import { applyPbr } from '../render/texTools';

// Real picture-frame mouldings: a cross-section profile swept round the sight edge with true
// 45-degree mitres (each profile point becomes a ring of four corners).

/** [outward offset from the sight edge, depth, shade (recess darkening via vertex colour)] */
type Profile = [number, number, number][];

const PROFILES: Record<'walnut' | 'gilt' | 'black', Profile> = {
  // Ogee with an inner bead: rabbet lip, bead, swelling round, cove, outer bead.
  walnut: [[0, 0.006, 0.55], [0, 0.013, 0.7], [0.003, 0.017, 0.9], [0.007, 0.017, 0.8], [0.01, 0.021, 0.9], [0.016, 0.027, 1], [0.024, 0.029, 1], [0.031, 0.026, 0.9], [0.035, 0.019, 0.6], [0.039, 0.021, 0.85], [0.043, 0.02, 0.9], [0.045, 0.012, 0.7], [0.045, 0, 0.5]],
  // Swept gilt: sanded slip, raised ridge, deep scoop, heavy outer roll.
  gilt: [[0, 0.008, 0.5], [0.002, 0.014, 0.75], [0.006, 0.016, 1], [0.009, 0.013, 0.55], [0.014, 0.02, 0.9], [0.018, 0.026, 1], [0.022, 0.022, 0.6], [0.03, 0.018, 0.45], [0.038, 0.026, 0.85], [0.045, 0.034, 1], [0.052, 0.032, 0.9], [0.056, 0.022, 0.6], [0.057, 0, 0.4]],
  black: [[0, 0.006, 0.6], [0, 0.016, 0.8], [0.004, 0.02, 1], [0.016, 0.02, 1], [0.02, 0.016, 0.8], [0.02, 0, 0.5]],
};

export type FrameStyle = keyof typeof PROFILES;

function mouldingRing(hw: number, hh: number, profile: Profile, scale: number, mat: MeshStandardMaterial): Mesh {
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  let arc = 0;
  const arcs = profile.map((pt, i) => (i ? (arc += Math.hypot(pt[0] - profile[i - 1][0], pt[1] - profile[i - 1][1]) * scale) : 0));
  for (let side = 0; side < 4; side++) {
    const [ax, ay] = corners[side];
    const [bx, by] = corners[(side + 1) % 4];
    const base = pos.length / 3;
    profile.forEach(([o, z, shade], k) => {
      const ox = hw + o * scale;
      const oy = hh + o * scale;
      pos.push(ax * ox, ay * oy, z * scale, bx * ox, by * oy, z * scale);
      const len = side % 2 ? 2 * oy : 2 * ox;
      // Grain runs along each side (u), across the profile is v.
      uv.push(0, arcs[k] * 6 + side * 0.25, len * 3, arcs[k] * 6 + side * 0.25);
      col.push(shade, shade, shade, shade, shade, shade);
    });
    for (let k = 0; k < profile.length - 1; k++) {
      const i0 = base + k * 2;
      idx.push(i0, i0 + 3, i0 + 1, i0, i0 + 2, i0 + 3);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const m = new Mesh(geo, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

let woodTex: Texture | undefined;
let giltTex: { map: CanvasTexture; rm: CanvasTexture } | undefined;

/**
 * Water gilding on an old frame, as a tile (u runs along the moulding, ~0.33 m per tile; v across the profile):
 * squares of gold leaf laid with slightly different tones and overlapping seams, fine craquelure, dust in the
 * pores, and red bole rubbed through in patches. G = roughness, B = metalness (the bole and grime are not metal).
 */
function giltTextures(): { map: CanvasTexture; rm: CanvasTexture } {
  if (giltTex) return giltTex;
  const S = 256;
  const h = (x: number, y: number, s: number) => {
    let n = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  };
  const vn = (x: number, y: number, p: number, s: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const c = (i: number, j: number) => h(((xi + i) % p + p) % p, ((yi + j) % p + p) % p, s);
    return (c(0, 0) * (1 - sx) + c(1, 0) * sx) * (1 - sy) + (c(0, 1) * (1 - sx) + c(1, 1) * sx) * sy;
  };
  const fbm = (u: number, v: number, f: number, s: number) => vn(u * f, v * f, f, s) * 0.55 + vn(u * f * 2, v * f * 2, f * 2, s + 1) * 0.3 + vn(u * f * 4, v * f * 4, f * 4, s + 2) * 0.15;
  const col = new ImageData(S, S);
  const rm = new ImageData(S, S);
  const LEAF = 4; // leaves per tile along u, and across
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const v = y / S;
      const lu = u * LEAF;
      const lv = v * LEAF + (Math.floor(lu) % 2) * 0.5; // staggered rows
      const leafId = h(Math.floor(lu), Math.floor(lv), 5);
      const seam = Math.max(1 - Math.min(lu % 1, 1 - (lu % 1)) / 0.012, 1 - Math.min(lv % 1, 1 - (lv % 1)) / 0.012, 0);
      const crack = Math.max(0, 1 - Math.abs(fbm(u, v, 16, 31) - 0.5) / 0.012) * 0.8;
      const bole = Math.min(1, Math.max(0, (fbm(u, v, 6, 41) - 0.75) / 0.06)) * 0.8;
      const dust = Math.min(1, Math.max(0, (fbm(u, v, 32, 51) - 0.62) / 0.3)) * 0.6;
      const tone = 0.92 + leafId * 0.08 + (fbm(u, v, 8, 61) - 0.5) * 0.08;
      let r = 212 * tone;
      let g = 166 * tone;
      let b = 86 * tone;
      // Seams: the overlap is a touch brighter, its edge a touch darker.
      const sd = 1 - seam * 0.12;
      r *= sd; g *= sd; b *= sd;
      const dk = 1 - crack * 0.45 - dust * 0.35;
      r *= dk; g *= dk; b *= dk;
      r += (118 - r) * bole; g += (56 - g) * bole; b += (36 - b) * bole;
      const i = (y * S + x) * 4;
      col.data[i] = r; col.data[i + 1] = g; col.data[i + 2] = b; col.data[i + 3] = 255;
      rm.data[i] = 0;
      rm.data[i + 1] = Math.min(255, (0.3 + leafId * 0.08 + seam * 0.12 + crack * 0.3 + dust * 0.35 + bole * 0.4) * 255);
      rm.data[i + 2] = Math.max(0, 1 - bole * 0.95 - dust * 0.5 - crack * 0.4) * 255;
      rm.data[i + 3] = 255;
    }
  }
  const tex = (d: ImageData, srgb: boolean) => {
    const c = document.createElement('canvas');
    c.width = c.height = S;
    c.getContext('2d')!.putImageData(d, 0, 0);
    const t = new CanvasTexture(c);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
    t.anisotropy = 8;
    return t;
  };
  giltTex = { map: tex(col, true), rm: tex(rm, false) };
  return giltTex;
}

function frameMaterial(style: FrameStyle): MeshStandardMaterial {
  if (style === 'gilt') {
    // Old water gilding: leaf, seams, cracks and rubbed bole from the texture, grime in the recesses (vertex shade).
    const t = giltTextures();
    return new MeshStandardMaterial({ color: '#ffffff', map: t.map, roughnessMap: t.rm, metalnessMap: t.rm, roughness: 1, metalness: 1, vertexColors: true });
  }
  if (style === 'black') return new MeshPhysicalMaterial({ color: '#1a1614', roughness: 0.35, clearcoat: 0.5, vertexColors: true });
  const m = new MeshPhysicalMaterial({ color: '#8a5634', clearcoat: 0.2, clearcoatRoughness: 0.45, specularIntensity: 0.6, vertexColors: true });
  if (!woodTex) woodTex = applyPbr(m, woodUrl, { normalStrength: 0.8, soften: 2, roughness: [0.5, 0.75] });
  else m.map = woodTex;
  woodTex.wrapS = woodTex.wrapT = RepeatWrapping;
  return m;
}

export interface FrameOptions {
  style?: FrameStyle;
  /** Width of the moulding (metres). */
  moulding?: number;
  /** Cream mat board around the art (metres), 0 for none. */
  mat?: number;
  /** Crop of the art texture: [repeatX, repeatY, offsetX, offsetY]. */
  crop?: [number, number, number, number];
  /** Distance from the frame centre up to the middle of a picture rail: hangs it from brass rail hooks and cords. */
  hangFrom?: number;
  /**
   * 'v': one rail hook, the cord running down to both top corners (default).
   * 'pair': a hook and a straight cord over each top corner, so another frame can hang between them.
   */
  cords?: 'v' | 'pair';
  /** Forward lean of the frame's top (radians). Frames hung from a rail tip out at the top; default 0.03 when hung. */
  tilt?: number;
  /** Bump strength for the art (paintings get canvas/brush relief). */
  relief?: number;
}

/** A framed picture hung on the wall. `w`/`h` are the visible art window (sight size). */
export function framedArt(url: string, w: number, h: number, o: FrameOptions = {}): Group {
  const outer = new Group();
  // The frame itself lives in `g`, which tips forward about its bottom edge; the rail hooks stay put.
  const g = new Group();
  outer.add(g);
  const style = o.style ?? 'walnut';
  const prof = PROFILES[style];
  const mw = o.moulding ?? 0.045;
  const scale = mw / prof[prof.length - 1][0];
  const matW = o.mat ?? 0;
  const hw = w / 2 + matW;
  const hh = h / 2 + matW;
  g.add(mouldingRing(hw, hh, prof, scale, frameMaterial(style)));
  const back = new Mesh(new PlaneGeometry(hw * 2 + 0.002, hh * 2 + 0.002), new MeshStandardMaterial({ color: '#1a120c', roughness: 0.9 }));
  back.position.z = 0.001;
  g.add(back);
  if (matW > 0) {
    // Bevel-cut mat: cream face, the lighter core showing on the 45-degree cut.
    const matMat = new MeshStandardMaterial({ color: '#cdbf9f', roughness: 0.95, vertexColors: true });
    g.add(mouldingRing(w / 2, h / 2, [[0, 0.0035, 1.1], [0.003, 0.0055, 0.92], [matW, 0.0055, 0.92]], 1, matMat));
  }
  const mat = new MeshStandardMaterial({ roughness: 0.7 });
  // Prints are flat paper under glass: only a hint of paper tooth. Oil paintings get soft impasto and a varnish
  // sheen; relief derived from a photo's luminance quickly reads as embossed foil, so it stays gentle and blurred.
  const painting = style === 'gilt';
  const map = applyPbr(mat, url, painting
    ? { normalStrength: o.relief ?? 0.9, soften: 1, roughness: [0.38, 0.62] }
    : { normalStrength: o.relief ?? 0.12, soften: 2, roughness: [0.72, 0.9] });
  if (o.crop) {
    map.repeat.set(o.crop[0], o.crop[1]);
    map.offset.set(o.crop[2], o.crop[3]);
  }
  const art = new Mesh(new PlaneGeometry(w + 0.004, h + 0.004), mat);
  art.position.z = 0.0032;
  art.receiveShadow = true;
  const glass = new Mesh(new PlaneGeometry(hw * 2, hh * 2), noGlint(new MeshPhysicalMaterial({
    color: '#0a0a0a', roughness: 0.04, transparent: true, opacity: 0.07, clearcoat: 1, clearcoatRoughness: 0.05, depthWrite: false,
  })));
  glass.position.z = 0.0075;
  g.add(art);
  if (style !== 'gilt') g.add(glass); // oil paintings aren't glazed
  g.name = 'framed_print';
  if (o.hangFrom) {
    // The bottom back edge rests against the wall (the rail's depth behind the origin) and the cords hold the top
    // out level with the rail's face, so the frame leans forward like a real rail-hung picture.
    const H = hh + mw;
    const depth = RAIL_DEPTH - 0.002;
    const tilt = o.tilt ?? Math.asin(depth / (2 * H));
    g.rotation.x = tilt;
    g.position.set(0, -H + H * Math.cos(tilt), -depth + H * Math.sin(tilt));
    g.updateMatrix();
    hangOnRail(outer, g, o.hangFrom, o.cords ?? 'v', hw + mw * (o.cords === 'pair' ? 0.85 : 0.55), hh + mw * 0.55);
  } else if (o.tilt) {
    g.rotation.x = o.tilt;
  }
  outer.name = 'framed_print';
  return outer;
}

/** Depth of the walnut picture rail in room.ts: a hung frame's origin sits level with its front face. */
const RAIL_DEPTH = 0.03;
let hangMats:{ brass: MeshStandardMaterial; cord: MeshStandardMaterial } | undefined;

/**
 * Picture-rail hanging. The group's origin is the frame centre with z = 0 level with the rail's front face; the rail
 * (4 cm tall, 3 cm deep) is centred `railY` above. Each hook is a bent brass strip: it sits on the rail's top, drops
 * down its front and ends in an eye the cord is knotted through. The cords run to screw eyes on the back of the
 * frame's top rail (`ax` out from the centre, `ay` up), transformed by the tilted frame's matrix.
 */
function hangOnRail(outer: Group, frame: Group, railY: number, mode: 'v' | 'pair', ax: number, ay: number): void {
  hangMats ??= {
    brass: new MeshStandardMaterial({ color: '#b48a44', metalness: 1, roughness: 0.38 }),
    cord: new MeshStandardMaterial({ color: '#8a6c44', roughness: 0.62, metalness: 0.15 }),
  };
  const { brass, cord } = hangMats;
  const top = railY + 0.02;
  const hookAt = (x: number): Vector3 => {
    const clip = new Mesh(new BoxGeometry(0.012, 0.0025, RAIL_DEPTH + 0.004), brass);
    clip.position.set(x, top + 0.00125, -RAIL_DEPTH / 2 + 0.001);
    const lip = new Mesh(new BoxGeometry(0.012, 0.03, 0.0025), brass);
    lip.position.set(x, top - 0.013, 0.0013);
    const eye = new Mesh(new TorusGeometry(0.0045, 0.0013, 6, 12), brass);
    eye.position.set(x, top - 0.031, 0.0013);
    outer.add(clip, lip, eye);
    return new Vector3(x, top - 0.034, 0.0013);
  };
  const screwEye = (sx: number) => new Vector3(sx * ax, ay, 0.003).applyMatrix4(frame.matrix);
  const strand = (a: Vector3, b: Vector3) => {
    const d = b.clone().sub(a);
    const c = new Mesh(new CylinderGeometry(0.0014, 0.0014, d.length(), 6), cord);
    c.position.copy(a).addScaledVector(d, 0.5);
    c.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), d.normalize());
    c.castShadow = true;
    outer.add(c);
  };
  if (mode === 'v') {
    const knot = hookAt(0);
    for (const sx of [-1, 1]) strand(screwEye(sx), knot);
  } else {
    for (const sx of [-1, 1]) strand(screwEye(sx), hookAt(sx * ax));
  }
}

/** Back-compat wrapper: walnut ogee frame with a mat. `w`/`h` are the outer-ish size. */
export function framedPrint(url: string, w: number, h: number, portraitCrop = false): Group {
  const a = portraitCrop ? 0.56 : 1;
  return framedArt(url, w - 0.05, h - 0.05, { style: 'walnut', mat: 0.025, crop: portraitCrop ? [a, 1, (1 - a) / 2, 0] : undefined });
}
