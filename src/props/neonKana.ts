import {
  AdditiveBlending, BoxGeometry, CatmullRomCurve3, Color, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  MeshStandardMaterial, PointLight, TubeGeometry, Vector3, type BufferGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bendStroke, KANA, type Pt } from '../render/katakana';

/**
 * Vertical neon sign hung in the window: ナイト ("night") bent in cyan glass inside a magenta border,
 * on a clear acrylic backer with chrome stand-offs, hung from the transom on two fine chains. Each
 * glyph is its own tube so one can stutter on an old transformer; the jumpers between strokes are
 * blacked-out glass, set back toward the backer, the way a real sign is bent from one long tube.
 */

const GLYPH = 0.115;
const GAP = 0.03;
const R = 0.0042;
const CYAN = '#3ff4ff';
const PINK = '#ff3db4';

function tubeAlong(pts: Vector3[], r: number): BufferGeometry {
  const curve = new CatmullRomCurve3(pts, false, 'centripetal');
  const len = curve.getLength();
  return new TubeGeometry(curve, Math.max(4, Math.ceil(len / 0.006)), r, 8, false);
}

function toWorld(p: Pt, ox: number, oy: number, z = 0): Vector3 {
  return new Vector3(ox + (p[0] - 0.5) * GLYPH, oy - (p[1] - 0.5) * GLYPH, z);
}

export interface NeonKana {
  group: Group;
  update(t: number): void;
  buzz(now: number): void;
}

export function neonKanaSign(word = 'ナイト'): NeonKana {
  const g = new Group();
  g.name = 'neon_kana';
  const chars = [...word];
  const totalH = chars.length * GLYPH + (chars.length - 1) * GAP;
  const W = GLYPH + 0.06;
  const H = totalH + 0.07;

  const cores: { mat: MeshBasicMaterial; base: Color }[] = [];
  const haloGeos: BufferGeometry[] = [];
  const jumpers: BufferGeometry[] = [];
  const caps: BufferGeometry[] = [];

  chars.forEach((ch, i) => {
    const oy = totalH / 2 - GLYPH / 2 - i * (GLYPH + GAP);
    const strokes = (KANA[ch] ?? []).map((s) => bendStroke(s, 0.1, 5).map((p) => toWorld(p, 0, oy)));
    const geos = strokes.map((pts) => tubeAlong(pts, R));
    const mat = new MeshBasicMaterial({ color: new Color(CYAN).multiplyScalar(3.4), toneMapped: false });
    cores.push({ mat, base: mat.color.clone() });
    const core = new Mesh(mergeGeometries(geos), mat);
    g.add(core);
    strokes.forEach((pts) => haloGeos.push(tubeAlong(pts, R * 2.8)));
    // Blacked-out jumpers: from each stroke's end, back toward the backer and over to the next stroke's start.
    for (let k = 0; k < strokes.length - 1; k++) {
      const a = strokes[k][strokes[k].length - 1];
      const b = strokes[k + 1][0];
      jumpers.push(tubeAlong([a, a.clone().setZ(-0.012), b.clone().setZ(-0.012), b], R * 0.95));
    }
    // Electrode boots where the glass enters the backer, at the glyph's first and last ends.
    const first = strokes[0]?.[0];
    const last = strokes[strokes.length - 1]?.at(-1);
    for (const p of [first, last]) {
      if (!p) continue;
      caps.push(new CylinderGeometry(R * 1.6, R * 1.6, 0.014, 10).rotateX(Math.PI / 2).translate(p.x, p.y, -0.008));
    }
  });

  // Magenta border: a rounded rectangle bent from one tube.
  const bx = W / 2 - 0.012;
  const by = H / 2 - 0.012;
  // Start mid-bottom (one side of the electrode gap), run round all four bent corners, end at the other side.
  const border: Pt[] = [[0.014, -by], [bx, -by], [bx, by], [-bx, by], [-bx, -by], [-0.014, -by]];
  const borderRun = bendStroke(border, 0.022, 6).map(([x, y]) => new Vector3(x, y, 0.002));
  const borderMat = new MeshBasicMaterial({ color: new Color(PINK).multiplyScalar(3.2), toneMapped: false });
  g.add(new Mesh(tubeAlong(borderRun, R * 0.9), borderMat));

  const haloMat = new MeshBasicMaterial({
    color: new Color(CYAN).multiplyScalar(0.7), transparent: true, opacity: 0.22, depthWrite: false, blending: AdditiveBlending, toneMapped: false,
  });
  const halo = new Mesh(mergeGeometries(haloGeos), haloMat);
  halo.renderOrder = 3;
  g.add(halo);
  const borderHaloMat = new MeshBasicMaterial({
    color: new Color(PINK).multiplyScalar(0.7), transparent: true, opacity: 0.2, depthWrite: false, blending: AdditiveBlending, toneMapped: false,
  });
  const borderHalo = new Mesh(tubeAlong(borderRun, R * 2.6), borderHaloMat);
  borderHalo.renderOrder = 3;
  g.add(borderHalo);

  const blackGlass = new MeshStandardMaterial({ color: '#0b0a0d', roughness: 0.25, metalness: 0.1 });
  g.add(new Mesh(mergeGeometries(jumpers), blackGlass));
  g.add(new Mesh(mergeGeometries(caps), blackGlass));

  // Clear acrylic backer, cut to the sign with a small margin, on four chrome stand-offs.
  const acrylic = new MeshPhysicalMaterial({
    color: '#b8c4d4', roughness: 0.12, metalness: 0, transparent: true, opacity: 0.16, depthWrite: false, clearcoat: 1, clearcoatRoughness: 0.05,
  });
  const backer = new Mesh(new BoxGeometry(W, H, 0.005), acrylic);
  backer.position.z = -0.022;
  g.add(backer);
  const chrome = new MeshPhysicalMaterial({ color: '#d6d8de', metalness: 1, roughness: 0.25 });
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const st = new Mesh(new CylinderGeometry(0.0045, 0.0045, 0.012, 12).rotateX(Math.PI / 2), chrome);
    st.position.set(sx * (W / 2 - 0.012), sy * (H / 2 - 0.012), -0.016);
    g.add(st);
  }
  // Two fine chains up to the transom (links as a run of tiny alternating loops is overkill: a beaded wire).
  const chainMat = new MeshPhysicalMaterial({ color: '#b9bcc4', metalness: 1, roughness: 0.35 });
  const chainLen = 0.06;
  for (const sx of [-1, 1]) {
    const wire = new Mesh(new CylinderGeometry(0.0009, 0.0009, chainLen, 6), chainMat);
    wire.position.set(sx * (W / 2 - 0.012), H / 2 + chainLen / 2, -0.022);
    g.add(wire);
  }
  // The transformer cable drops from the bottom of the backer out of frame.
  const cord = new Mesh(tubeAlong([new Vector3(0.02, -H / 2, -0.024), new Vector3(0.024, -H / 2 - 0.08, -0.03), new Vector3(0.03, -H / 2 - 0.35, -0.04)], 0.0018), blackGlass);
  g.add(cord);

  // Cyan wash onto the frame, curtain and sill; the window behind it reflects the glow.
  const BASE_I = 0.55;
  const light = new PointLight(CYAN, BASE_I, 1.4, 2);
  light.position.set(0, 0, 0.12);
  g.add(light);

  let flickerUntil = 0;
  let stutter = 0;
  return {
    group: g,
    update(t) {
      // One tired glyph (the last) stutters now and then; the whole sign blinks on a buzz.
      if (t > stutter + 6 && Math.random() < 0.002) stutter = t + 0.2 + Math.random() * 0.5;
      const all = t < flickerUntil ? (Math.random() > 0.5 ? 1 : 0.15) : 1;
      cores.forEach(({ mat, base }, i) => {
        const tired = i === cores.length - 1 && t < stutter ? (Math.random() > 0.6 ? 1 : 0.1) : 1;
        mat.color.copy(base).multiplyScalar(all * tired);
      });
      borderMat.color.setStyle(PINK).multiplyScalar(3.2 * all);
      haloMat.opacity = 0.22 * all;
      borderHaloMat.opacity = 0.2 * all;
      light.intensity = BASE_I * all;
    },
    buzz(now) {
      flickerUntil = now + 0.8;
    },
  };
}
