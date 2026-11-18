import {
  BoxGeometry, BufferGeometry, CylinderGeometry, Float32BufferAttribute, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial,
  PlaneGeometry, RepeatWrapping, TorusGeometry, Vector3, type Texture,
} from 'three';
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
function frameMaterial(style: FrameStyle): MeshStandardMaterial {
  if (style === 'gilt') {
    // Old gilding: warm gold on the highs, grime in the recesses (vertex shade).
    return new MeshPhysicalMaterial({ color: '#b88c48', metalness: 0.7, roughness: 0.46, vertexColors: true, clearcoat: 0.15 });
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
  /** Distance from the frame centre up to a picture rail: hangs it on a brass hook and cords. */
  hangFrom?: number;
  /** Bump strength for the art (paintings get canvas/brush relief). */
  relief?: number;
}

/** A framed picture hung on the wall. `w`/`h` are the visible art window (sight size). */
export function framedArt(url: string, w: number, h: number, o: FrameOptions = {}): Group {
  const g = new Group();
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
  const map = applyPbr(mat, url, { normalStrength: o.relief ?? 0.9, roughness: [0.55, 0.85] });
  if (o.crop) {
    map.repeat.set(o.crop[0], o.crop[1]);
    map.offset.set(o.crop[2], o.crop[3]);
  }
  const art = new Mesh(new PlaneGeometry(w + 0.004, h + 0.004), mat);
  art.position.z = 0.0032;
  art.receiveShadow = true;
  const glass = new Mesh(new PlaneGeometry(hw * 2, hh * 2), new MeshPhysicalMaterial({
    color: '#0a0a0a', roughness: 0.04, transparent: true, opacity: 0.07, clearcoat: 1, clearcoatRoughness: 0.05, depthWrite: false,
  }));
  glass.position.z = 0.0075;
  g.add(art);
  if (style !== 'gilt') g.add(glass); // oil paintings aren't glazed
  if (o.hangFrom) {
    const brass = new MeshPhysicalMaterial({ color: '#b98a3e', metalness: 1, roughness: 0.32 });
    const cord = new MeshStandardMaterial({ color: '#9a7a4a', roughness: 0.5, metalness: 0.4 });
    const top = new Vector3(0, o.hangFrom - 0.035, -0.004);
    const hook = new Mesh(new TorusGeometry(0.008, 0.0022, 6, 14, Math.PI * 1.3), brass);
    hook.position.copy(top).add(new Vector3(0, 0.012, 0));
    hook.rotation.z = Math.PI * 0.85;
    const cap = new Mesh(new BoxGeometry(0.02, 0.016, 0.014), brass);
    cap.position.set(0, o.hangFrom - 0.01, -0.004);
    g.add(hook, cap);
    for (const sx of [-1, 1]) {
      const from = new Vector3(sx * (hw * 0.8), hh + mw * 0.6, -0.004);
      const d = top.clone().sub(from);
      const c = new Mesh(new CylinderGeometry(0.0016, 0.0016, d.length(), 6), cord);
      c.position.copy(from).addScaledVector(d, 0.5);
      c.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), d.clone().normalize());
      g.add(c);
    }
  }
  g.name = 'framed_print';
  return g;
}

/** Back-compat wrapper: walnut ogee frame with a mat. `w`/`h` are the outer-ish size. */
export function framedPrint(url: string, w: number, h: number, portraitCrop = false): Group {
  const a = portraitCrop ? 0.56 : 1;
  return framedArt(url, w - 0.05, h - 0.05, { style: 'walnut', mat: 0.025, crop: portraitCrop ? [a, 1, (1 - a) / 2, 0] : undefined });
}
