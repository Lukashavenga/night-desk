import {
  BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, Group,
  Mesh, MeshBasicMaterial, MeshPhysicalMaterial, PlaneGeometry, SRGBColorSpace, NoColorSpace, Shape, TubeGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const U = 0.0191; // one key unit (19.05 mm)
const GAP = 0.0011;

type Kind = 'alpha' | 'mod' | 'accent' | 'space';
interface Key { label: string; w: number; kind: Kind }

const k = (label: string, w = 1, kind: Kind = 'alpha'): Key => ({ label, w, kind });
const m = (label: string, w = 1) => k(label, w, 'mod');

/** 65% layout, rows front-to-back reversed later (row 0 = number row). */
const ROWS: Key[][] = [
  [k('Esc', 1, 'accent'), ...'1234567890'.split('').map((c) => k(c)), k('-'), k('='), m('Bksp', 2), m('Del')],
  [m('Tab', 1.5), ...'QWERTYUIOP'.split('').map((c) => k(c)), k('['), k(']'), m('\\', 1.5), m('PgUp')],
  [m('Caps', 1.75), ...'ASDFGHJKL'.split('').map((c) => k(c)), k(';'), k("'"), k('Enter', 2.25, 'accent'), m('PgDn')],
  [m('Shift', 2.25), ...'ZXCVBNM'.split('').map((c) => k(c)), k(','), k('.'), k('/'), m('Shift', 1.75), m('↑'), m('End')],
  [m('Ctrl', 1.25), m('Win', 1.25), m('Alt', 1.25), k('', 6.25, 'space'), m('Alt'), m('Fn'), m('Ctrl'), m('←'), m('↓'), m('→')],
];
/** Cherry-like row profile: cap height (m) and top tilt (rad) per row. */
const PROFILE = [
  { h: 0.0094, tilt: -0.14 },
  { h: 0.0079, tilt: -0.06 },
  { h: 0.0074, tilt: 0.0 },
  { h: 0.0083, tilt: 0.09 },
  { h: 0.0083, tilt: 0.09 },
];
const COLORS: Record<Kind, string> = { alpha: '#2c2a33', mod: '#4b3a74', accent: '#e05a92', space: '#d8b04a' };
const LEGEND: Record<Kind, string> = { alpha: '#e9e4f2', mod: '#e9e4f2', accent: '#1a1420', space: '#1a1420' };

const COLS = 12;
const CELL = 96;

/** Legend atlas (albedo) and shine-through mask (emissive), one cell per key. */
function atlases(keys: Key[]): { map: CanvasTexture; glow: CanvasTexture } {
  const rows = Math.ceil(keys.length / COLS);
  const a = document.createElement('canvas');
  const g = document.createElement('canvas');
  a.width = g.width = COLS * CELL;
  a.height = g.height = rows * CELL;
  const ac = a.getContext('2d')!;
  const gc = g.getContext('2d')!;
  gc.fillStyle = '#000';
  gc.fillRect(0, 0, g.width, g.height);
  keys.forEach((key, i) => {
    const x = (i % COLS) * CELL;
    const y = Math.floor(i / COLS) * CELL;
    ac.fillStyle = COLORS[key.kind];
    ac.fillRect(x, y, CELL, CELL);
    // Subtle PBT speckle
    for (let n = 0; n < 60; n++) {
      ac.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.04)';
      ac.fillRect(x + Math.random() * CELL, y + Math.random() * CELL, 2, 2);
    }
    if (!key.label) return;
    const single = key.label.length === 1;
    const size = single ? 40 : 22;
    for (const [ctx, color] of [[ac, LEGEND[key.kind]], [gc, '#ffffff']] as const) {
      ctx.fillStyle = color;
      ctx.font = `600 ${size}px "Segoe UI", Arial, sans-serif`;
      ctx.textAlign = single ? 'center' : 'left';
      ctx.textBaseline = 'middle';
      if (single) ctx.fillText(key.label, x + CELL / 2, y + CELL / 2 + 2);
      else ctx.fillText(key.label, x + 22, y + 36, CELL - 30);
    }
  });
  const map = new CanvasTexture(a);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  const glow = new CanvasTexture(g);
  glow.colorSpace = NoColorSpace;
  glow.anisotropy = 8;
  return { map, glow };
}

/**
 * Sculpted keycap: rounded-rect bottom ring, bulged mid ring, smaller tilted top ring with a
 * cylindrical dish. Top-face UVs map into the key's atlas cell; sides use the cell margin.
 */
function keycap(wUnits: number, h: number, tilt: number, cell: number, cellsY: number): BufferGeometry {
  const bw = wUnits * U - GAP;
  const bd = U - GAP;
  const tw = bw - 0.0058;
  const td = bd - 0.0052;
  const seg = 6; // per corner
  const ring = (w: number, d: number, r: number): [number, number][] => {
    const pts: [number, number][] = [];
    const corners: [number, number, number][] = [[w / 2 - r, d / 2 - r, 0], [-w / 2 + r, d / 2 - r, Math.PI / 2], [-w / 2 + r, -d / 2 + r, Math.PI], [w / 2 - r, -d / 2 + r, Math.PI * 1.5]];
    for (const [cx, cz, a0] of corners) for (let i = 0; i <= seg; i++) {
      const a = a0 + (i / seg) * (Math.PI / 2);
      pts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
    }
    return pts;
  };
  const bottom = ring(bw, bd, 0.0012);
  const mid = ring(bw - 0.0022, bd - 0.002, 0.0018);
  const top = ring(tw, td, 0.0026);
  const n = bottom.length;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const cu = (cell % COLS) / COLS;
  const cv = 1 - (Math.floor(cell / COLS) + 1) / cellsY;
  const marginU = cu + 2 / (COLS * CELL);
  const marginV = cv + 2 / (cellsY * CELL);
  const topY = (x: number, z: number) => h + z * Math.tan(tilt) - 0.0006 * (1 - (2 * x / tw) ** 2);
  const zOff = 0.0006; // tops lean slightly back
  const push = (x: number, y: number, z: number, u: number, v: number) => {
    pos.push(x, y, z);
    uv.push(u, v);
    return pos.length / 3 - 1;
  };
  const b0 = bottom.map(([x, z]) => push(x, 0, z, marginU, marginV));
  const m0 = mid.map(([x, z]) => push(x, h * 0.72, z - zOff * 0.6, marginU, marginV));
  const t0 = top.map(([x, z]) => push(x, topY(x, z) - 0.0003, z - zOff, marginU, marginV));
  // Separate top-face ring (sharp UV change) + centre
  const tf = top.map(([x, z]) => push(x, topY(x, z), z - zOff, cu + (x / tw + 0.5) * (1 / COLS) * (tw / Math.max(tw, td * wUnits)) + (1 - tw / Math.max(tw, td * wUnits)) * 0.5 / COLS, cv + (-z / td + 0.5) * (1 / cellsY)));
  const c = push(0, topY(0, 0), -zOff, cu + 0.5 / COLS, cv + 0.5 / cellsY);
  const band = (a: number[], b: number[]) => {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      idx.push(a[i], b[i], a[j], a[j], b[i], b[j]);
    }
  };
  band(b0, m0);
  band(m0, t0);
  band(t0, tf);
  for (let i = 0; i < n; i++) idx.push(tf[i], c, tf[(i + 1) % n]);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export interface Keyboard {
  group: Group;
  /** Backlight / shine-through colour (cycled by the caller). */
  setBacklight(color: Color): void;
}

export function mechanicalKeyboard(): Keyboard {
  const group = new Group();
  group.name = 'keyboard';
  const keys = ROWS.flat();
  const { map, glow } = atlases(keys);
  const cellsY = Math.ceil(keys.length / COLS);

  const width = 16 * U;
  const depth = 5 * U;
  const caseW = width + 0.016;
  const caseD = depth + 0.018;
  const front = 0.016;
  const back = 0.026;
  const angle = Math.atan((back - front) / caseD);

  // Aluminium case: side profile (wedge) extruded across the width, with a bevel.
  const prof = new Shape();
  prof.moveTo(caseD / 2, 0);
  prof.lineTo(-caseD / 2, 0);
  prof.lineTo(-caseD / 2, back);
  prof.lineTo(caseD / 2, front);
  prof.closePath();
  const caseGeo = new ExtrudeGeometry(prof, { depth: caseW - 0.006, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 4 });
  caseGeo.translate(0, 0, -(caseW - 0.006) / 2);
  caseGeo.rotateY(-Math.PI / 2); // shape +x (low front) → +z (toward the typist)
  const alu = new MeshPhysicalMaterial({ color: '#6a6078', metalness: 0.8, roughness: 0.34, clearcoat: 0.25, clearcoatRoughness: 0.3 });
  const shell = new Mesh(caseGeo, alu);
  shell.castShadow = true;
  shell.receiveShadow = true;
  group.add(shell);

  // Plate + keys sit in the top recess, following the typing angle.
  const deck = new Group();
  deck.position.set(0, (front + back) / 2 - 0.004, 0);
  deck.rotation.x = angle;
  group.add(deck);
  const backlight = new MeshBasicMaterial({ color: '#b34dff', toneMapped: false });
  const plate = new Mesh(new PlaneGeometry(width + 0.002, depth + 0.002), backlight);
  plate.rotation.x = -Math.PI / 2;
  plate.position.y = 0.0005;
  deck.add(plate);

  const geos: BufferGeometry[] = [];
  let i = 0;
  ROWS.forEach((row, r) => {
    let x = -width / 2;
    const z = -depth / 2 + (r + 0.5) * U;
    for (const key of row) {
      const g = keycap(key.w, PROFILE[r].h, PROFILE[r].tilt, i, cellsY);
      g.translate(x + (key.w * U) / 2, 0.0035, z);
      geos.push(g);
      x += key.w * U;
      i++;
    }
  });
  const capsMat = new MeshPhysicalMaterial({
    map, roughness: 0.62, clearcoat: 0.08, emissiveMap: glow, emissive: '#b34dff', emissiveIntensity: 1.6,
  });
  const caps = new Mesh(mergeGeometries(geos)!, capsMat);
  caps.castShadow = true;
  caps.receiveShadow = true;
  deck.add(caps);
  // Switch stems peeking under the caps, lit by the backlight.
  const stems = new Mesh(new PlaneGeometry(width - 0.004, depth - 0.004), new MeshBasicMaterial({ color: '#222', transparent: true, opacity: 0.0 }));
  deck.add(stems);

  // Coiled cable with an aviator connector, running off the back of the desk.
  const coil: Vector3[] = [];
  const z0 = -caseD / 2 - 0.004;
  coil.push(new Vector3(0.06, back - 0.006, z0 + 0.004), new Vector3(0.06, back - 0.008, z0 - 0.01));
  const turns = 16;
  for (let t = 0; t <= turns * 10; t++) {
    const a = (t / 10) * Math.PI * 2;
    coil.push(new Vector3(0.06 + Math.cos(a) * 0.006, 0.014 + Math.sin(a) * 0.006, z0 - 0.014 - (t / (turns * 10)) * 0.07));
  }
  coil.push(new Vector3(0.06, 0.006, z0 - 0.1), new Vector3(0.03, 0.004, z0 - 0.16), new Vector3(-0.04, 0.004, z0 - 0.24));
  const cableMat = new MeshPhysicalMaterial({ color: '#6a3fb0', roughness: 0.6, sheen: 0.8, sheenColor: '#d0a0ff' });
  const cable = new Mesh(new TubeGeometry(new CatmullRomCurve3(coil), 900, 0.0022, 6, false), cableMat);
  cable.castShadow = true;
  group.add(cable);
  const metal = new MeshPhysicalMaterial({ color: '#c8c8d0', metalness: 1, roughness: 0.25 });
  const plug = new Mesh(new CylinderGeometry(0.0055, 0.0055, 0.024, 20), metal);
  plug.rotation.x = Math.PI / 2;
  plug.position.set(0.06, 0.014, z0 - 0.096);
  group.add(plug);

  return {
    group,
    setBacklight(color) {
      backlight.color.copy(color).multiplyScalar(0.55);
      capsMat.emissive.copy(color);
    },
  };
}
