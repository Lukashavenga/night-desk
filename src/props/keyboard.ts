import {
  AdditiveBlending, BoxGeometry, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, CylinderGeometry, ExtrudeGeometry,
  Float32BufferAttribute, Group, InstancedMesh, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, NoColorSpace, Object3D,
  Path, PlaneGeometry, RepeatWrapping, SRGBColorSpace, Shape, TubeGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/*
 * A 65% custom mechanical keyboard, modelled in metres at real size (the caller scales it):
 *
 *  - Cherry-profile keycaps: every cap is lofted from rounded-rect rings (flared skirt, rounded top edge, a
 *    cylindrical dish and a per-row height and tilt). All caps are merged into one mesh; legends come from a
 *    canvas atlas and shine through (emissive mask), and the backlight bleeds onto the lower skirts.
 *  - Switches: instanced square-frustum housings and red cross stems, visible in the gaps between caps,
 *    standing on a gunmetal plate lit by per-key LED glow.
 *  - Case: anodised aluminium tray with diamond-cut chamfers (vertex colours), a typing-angle wedge, a
 *    USB-C plug and a coiled, braided cable with an aviator coupler.
 */

const U = 0.01905; // one key unit
const CAP_GAP = 0.00095; // 18.1 mm cap on a 19.05 mm pitch

type Kind = 'alpha' | 'mod' | 'accent' | 'space';
interface Key { label: string; w: number; kind: Kind }

const k = (label: string, w = 1, kind: Kind = 'alpha'): Key => ({ label, w, kind });
const m = (label: string, w = 1) => k(label, w, 'mod');

/** 65% layout; row 0 is the number row (furthest from the typist). */
const ROWS: Key[][] = [
  [k('Esc', 1, 'accent'), ...'1234567890'.split('').map((c) => k(c)), k('-'), k('='), m('Bksp', 2), m('Del')],
  [m('Tab', 1.5), ...'QWERTYUIOP'.split('').map((c) => k(c)), k('['), k(']'), m('\\', 1.5), m('PgUp')],
  [m('Caps', 1.75), ...'ASDFGHJKL'.split('').map((c) => k(c)), k(';'), k("'"), k('Enter', 2.25, 'accent'), m('PgDn')],
  [m('Shift', 2.25), ...'ZXCVBNM'.split('').map((c) => k(c)), k(','), k('.'), k('/'), m('Shift', 1.75), m('↑'), m('End')],
  [m('Ctrl', 1.25), m('Win', 1.25), m('Alt', 1.25), k('', 6.25, 'space'), m('Alt'), m('Fn'), m('Ctrl'), m('←'), m('↓'), m('→')],
];
/** Cherry row profile: cap height at the top centre (m) and top tilt (rad, + leans away from the typist). */
const PROFILE = [
  { h: 0.0094, tilt: -0.15 },
  { h: 0.0079, tilt: -0.07 },
  { h: 0.0074, tilt: 0.0 },
  { h: 0.0083, tilt: 0.1 },
  { h: 0.0083, tilt: 0.1 },
];
const COLORS: Record<Kind, string> = { alpha: '#2b2930', mod: '#4b3a74', accent: '#d9578e', space: '#d8ad48' };
const LEGEND: Record<Kind, string> = { alpha: '#ece6f4', mod: '#ece6f4', accent: '#24161e', space: '#24161e' };

const COLS = 12;
const CELL = 128;

// Cap shape constants
const INSET_X = 0.0027; // skirt-to-top inset per side (left/right)
const INSET_Z = 0.0019; // (front/back)
const TOP_SHIFT = -0.0005; // tops lean back slightly
const R_BOTTOM = 0.0009;
const R_TOP = 0.0019;
const FILLET = 0.0007;
const DISH = 0.0006;

// Switch stack (deck space: plate top at y = 0)
const HOUSING_H = 0.0056;
const CAP_LIFT = 0.0069;

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

const topExtents = (wUnits: number) => {
  const bw = wUnits * U - CAP_GAP;
  const bd = U - CAP_GAP;
  return { bw, bd, tw: bw - 2 * (INSET_X + FILLET), td: bd - 2 * (INSET_Z + FILLET) };
};

/** Legend atlas (albedo) and shine-through mask (emissive), one cell per key. */
/** Keys that take a daily beating: their tops polish shiny and their legends rub away. */
const WORN = new Set(['W', 'A', 'S', 'D', 'E', 'Q', 'R', 'F', 'Shift', 'Ctrl', 'Enter', 'Bksp', 'Backspace', 'Tab', 'Esc', 'Spc', 'Space', 'Alt', 'Cmd', 'Fn']);

function atlases(keys: Key[]): { map: CanvasTexture; glow: CanvasTexture; rough: CanvasTexture } {
  const rows = Math.ceil(keys.length / COLS);
  const a = document.createElement('canvas');
  const g = document.createElement('canvas');
  a.width = g.width = COLS * CELL;
  a.height = g.height = rows * CELL;
  const ac = a.getContext('2d')!;
  const gc = g.getContext('2d')!;
  gc.fillStyle = '#000';
  gc.fillRect(0, 0, g.width, g.height);
  const rc = document.createElement('canvas');
  rc.width = a.width;
  rc.height = a.height;
  const rx = rc.getContext('2d')!;
  rx.fillStyle = 'rgb(168,168,168)';
  rx.fillRect(0, 0, rc.width, rc.height);
  const rand = rng(11);
  keys.forEach((key, i) => {
    const x = (i % COLS) * CELL;
    const y = Math.floor(i / COLS) * CELL;
    ac.fillStyle = COLORS[key.kind];
    ac.fillRect(x, y, CELL, CELL);
    // PBT grain: fine light/dark speckle and a faint top-down sheen gradient.
    for (let n = 0; n < 260; n++) {
      ac.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.06)';
      ac.fillRect(x + rand() * CELL, y + rand() * CELL, 1.5, 1.5);
    }
    const sheen = ac.createLinearGradient(0, y, 0, y + CELL);
    sheen.addColorStop(0, 'rgba(255,255,255,0.04)');
    sheen.addColorStop(1, 'rgba(0,0,0,0.05)');
    ac.fillStyle = sheen;
    ac.fillRect(x, y, CELL, CELL);
    // Grime: skin oil and dust darken toward the cap's edges; a few crumbs of dust.
    const vg = ac.createRadialGradient(x + CELL / 2, y + CELL / 2, CELL * 0.18, x + CELL / 2, y + CELL / 2, CELL * 0.72);
    vg.addColorStop(0, 'rgba(20,14,10,0)');
    vg.addColorStop(1, 'rgba(20,14,10,0.2)');
    ac.fillStyle = vg;
    ac.fillRect(x, y, CELL, CELL);
    for (let n = 0; n < 10; n++) {
      ac.fillStyle = `rgba(200,190,170,${0.06 + rand() * 0.1})`;
      ac.fillRect(x + rand() * CELL, y + rand() * CELL, 1 + rand() * 2, 1 + rand() * 2);
    }
    const worn = WORN.has(key.label) || key.w >= 5;
    if (worn) {
      // Polished: the centre of the top goes smooth and glossy where the finger lands.
      const pg = rx.createRadialGradient(x + CELL / 2, y + CELL * 0.55, 0, x + CELL / 2, y + CELL * 0.55, CELL * 0.42);
      pg.addColorStop(0, 'rgb(70,70,70)');
      pg.addColorStop(1, 'rgba(168,168,168,0)');
      rx.fillStyle = pg;
      rx.fillRect(x, y, CELL, CELL);
    }
    if (!key.label) return;
    // The cell maps onto the cap's top face; squash text so wide caps don't stretch it.
    const { tw, td } = topExtents(key.w);
    const aspect = tw / td;
    const single = key.label.length === 1;
    const size = single ? 50 : 27;
    for (const [ctx, color] of [[ac, LEGEND[key.kind]], [gc, '#ffffff']] as const) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, CELL, CELL);
      ctx.clip();
      ctx.translate(x, y);
      ctx.scale(1 / aspect, 1);
      ctx.fillStyle = color;
      ctx.font = `${single ? 500 : 600} ${size}px "Segoe UI", "Helvetica Neue", Arial, sans-serif`;
      ctx.textBaseline = 'middle';
      if (single) {
        ctx.textAlign = 'center';
        ctx.fillText(key.label, (CELL * aspect) / 2, CELL / 2 + 1);
      } else {
        ctx.textAlign = 'left';
        ctx.fillText(key.label, 18, 34, CELL * aspect - 26);
      }
      ctx.restore();
    }
    // Rubbed-away legends on the worn keys: blotches of cap colour (and dark in the glow mask).
    if (worn) {
      for (let n = 0; n < 7; n++) {
        const bx = x + CELL * (0.25 + rand() * 0.5);
        const by = y + CELL * (0.3 + rand() * 0.45);
        const br = CELL * (0.06 + rand() * 0.12);
        for (const [ctx, col] of [[ac, COLORS[key.kind]], [gc, '#000000']] as const) {
          ctx.globalAlpha = 0.45 + rand() * 0.4;
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.ellipse(bx, by, br, br * 0.6, rand() * Math.PI, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      }
    }
  });
  // Soft-edge the shine-through mask so legends glow rather than stamp.
  const blur = document.createElement('canvas');
  blur.width = g.width;
  blur.height = g.height;
  const bc = blur.getContext('2d')!;
  bc.filter = 'blur(1.2px)';
  bc.drawImage(g, 0, 0);
  const map = new CanvasTexture(a);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  const glow = new CanvasTexture(blur);
  glow.colorSpace = NoColorSpace;
  glow.anisotropy = 8;
  const rough = new CanvasTexture(rc);
  rough.colorSpace = NoColorSpace;
  return { map, glow, rough };
}

/** Rounded-rect ring, with extra samples along the long edges of wide caps. Same count for a given nx. */
function ring(hw: number, hd: number, r: number, nx: number, seg = 4): [number, number][] {
  const pts: [number, number][] = [];
  const corners: [number, number, number][] = [
    [hw - r, hd - r, 0], [-hw + r, hd - r, Math.PI / 2], [-hw + r, -hd + r, Math.PI], [hw - r, -hd + r, Math.PI * 1.5],
  ];
  corners.forEach(([cx, cz, a0], ci) => {
    for (let i = 0; i <= seg; i++) {
      const a = a0 + (i / seg) * (Math.PI / 2);
      pts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
    }
    // Straight edge to the next corner (x-edges only get subdivided).
    if (ci % 2 === 0) {
      const [nxc] = corners[(ci + 1) % 4];
      for (let j = 1; j < nx; j++) {
        const t = j / nx;
        pts.push([cx + (nxc - cx) * t, cz + r * (ci === 0 ? 1 : -1)]);
      }
    }
  });
  return pts;
}

/**
 * One sculpted keycap: skirt rings flaring out to the base, a rounded top edge, then concentric rings
 * across a cylindrical dish. UVs project every vertex onto the top face (clamped into the key's atlas
 * cell), so the skirt picks up the cap colour at the cell border. A `bleed` attribute marks the skirt foot.
 */
function keycap(wUnits: number, row: number, cell: number, cellsY: number): BufferGeometry {
  const { h, tilt } = PROFILE[row];
  const { bw, bd, tw, td } = topExtents(wUnits);
  const nx = Math.max(1, Math.round(wUnits * 2));
  const tanT = Math.tan(tilt);
  const fx = (x: number) => Math.sin(Math.min(1, Math.max(0, (tw / 2 - Math.abs(x)) / 0.0062)) * Math.PI / 2);
  const fz = (z: number) => Math.sin(Math.min(1, Math.max(0, (td / 2 - Math.abs(z - TOP_SHIFT)) / 0.004)) * Math.PI / 2);
  const surf = (x: number, z: number) => h + (z - TOP_SHIFT) * tanT - DISH * fx(x) * (0.55 + 0.45 * fz(z));

  const cu = (cell % COLS) / COLS;
  const cv = 1 - (Math.floor(cell / COLS) + 1) / cellsY;
  const mu = 3 / (COLS * CELL);
  const mv = 3 / (cellsY * CELL);
  const uvOf = (x: number, z: number): [number, number] => {
    const s = Math.min(1, Math.max(0, x / tw + 0.5));
    const t = Math.min(1, Math.max(0, -(z - TOP_SHIFT) / td + 0.5));
    return [cu + mu + s * (1 / COLS - 2 * mu), cv + mv + t * (1 / cellsY - 2 * mv)];
  };

  const pos: number[] = [];
  const uv: number[] = [];
  const bleed: number[] = [];
  const rings: number[][] = [];
  const addRing = (pts: [number, number][], y: (x: number, z: number, i: number) => number, b: number) => {
    const ids: number[] = [];
    pts.forEach(([x, z], i) => {
      pos.push(x, y(x, z, i), z);
      uv.push(...uvOf(x, z));
      bleed.push(b);
      ids.push(pos.length / 3 - 1);
    });
    rings.push(ids);
  };
  // Top-edge ring (where the fillet meets the dish), used to find the skirt heights.
  const topRing = ring(tw / 2, td / 2, R_TOP, nx).map(([x, z]) => [x, z + TOP_SHIFT] as [number, number]);
  const topEdgeY = topRing.map(([x, z]) => surf(x, z));
  // Skirt: t = 0 (foot) → 1 (start of fillet). Slight outward bulge.
  for (const t of [0, 0.06, 0.3, 0.55, 0.8, 1]) {
    const e = Math.pow(t, 1.3);
    const pts = ring(bw / 2 - INSET_X * e, bd / 2 - INSET_Z * e, R_BOTTOM + (R_TOP + FILLET - R_BOTTOM) * e, nx)
      .map(([x, z]) => [x, z + TOP_SHIFT * e] as [number, number]);
    addRing(pts, (_x, _z, i) => t * (topEdgeY[i] - FILLET), Math.max(0, 1 - t / 0.5));
  }
  // Fillet onto the top.
  for (const a of [Math.PI / 6, Math.PI / 3]) {
    const ins = FILLET * (1 - Math.cos(a));
    const pts = ring(bw / 2 - INSET_X - ins, bd / 2 - INSET_Z - ins, R_TOP + FILLET - ins, nx)
      .map(([x, z]) => [x, z + TOP_SHIFT] as [number, number]);
    addRing(pts, (_x, _z, i) => topEdgeY[i] - FILLET + FILLET * Math.sin(a), 0);
  }
  // Dish: concentric rings.
  for (const q of [1, 0.84, 0.66, 0.48, 0.3, 0.13]) {
    const pts = topRing.map(([x, z]) => [x * q, (z - TOP_SHIFT) * q + TOP_SHIFT] as [number, number]);
    addRing(pts, (x, z) => surf(x, z), 0);
  }
  const idx: number[] = [];
  for (let r = 0; r < rings.length - 1; r++) {
    const a = rings[r];
    const b = rings[r + 1];
    const n = a.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      idx.push(a[i], b[i], a[j], a[j], b[i], b[j]);
    }
  }
  pos.push(0, surf(0, TOP_SHIFT), TOP_SHIFT);
  uv.push(...uvOf(0, TOP_SHIFT));
  bleed.push(0);
  const c = pos.length / 3 - 1;
  const last = rings[rings.length - 1];
  for (let i = 0; i < last.length; i++) idx.push(last[i], c, last[(i + 1) % last.length]);

  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute('bleed', new Float32BufferAttribute(bleed, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function flat(g: BufferGeometry): BufferGeometry {
  const f = g.toNonIndexed();
  f.computeVertexNormals();
  return f;
}

/** Soft LED pools around each switch, drawn into one additive decal over the plate. */
function ledGlow(centers: [number, number][], width: number, depth: number): CanvasTexture {
  const c = document.createElement('canvas');
  const px = 1100;
  c.width = px;
  c.height = Math.round((px * depth) / width);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, c.width, c.height);
  const s = c.width / width;
  for (const [x, z] of centers) {
    // LEDs sit at the back (north) edge of each switch.
    const cx = (x + width / 2) * s;
    const cy = (z - 0.0045 + depth / 2) * s;
    const r = 0.011 * s;
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    grad.addColorStop(0, 'rgba(255,255,255,0.9)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.35)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** Paracord braid for the cable sleeve: tiling herringbone. */
function braidTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 64, 64);
  ctx.lineWidth = 5;
  for (let i = -4; i < 8; i++) {
    for (const [dir, shade] of [[1, 'rgba(255,255,255,0.55)'], [-1, 'rgba(0,0,0,0.45)']] as const) {
      ctx.strokeStyle = shade;
      ctx.beginPath();
      ctx.moveTo(i * 16, dir > 0 ? 0 : 64);
      ctx.lineTo(i * 16 + 32, dir > 0 ? 32 : 32);
      ctx.stroke();
    }
  }
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = NoColorSpace;
  return t;
}

/** Bead-blast noise for the anodised case (roughness). */
function beadBlast(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(128, 128);
  const rand = rng(5);
  for (let i = 0; i < 128 * 128; i++) {
    const v = 150 + rand() * 70;
    img.data.set([v, v, v, 255], i * 4);
  }
  ctx.putImageData(img, 0, 0);
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = NoColorSpace;
  return t;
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
  const { map, glow, rough } = atlases(keys);
  const cellsY = Math.ceil(keys.length / COLS);

  const width = 16 * U;
  const depth = 5 * U;
  const BEVEL = 0.0011;
  const rimX = 0.0085;
  const rimZ = 0.009;
  const caseW = width + 2 * rimX;
  const caseD = depth + 2 * rimZ;
  const front = 0.0175;
  const back = 0.0285;
  const angle = Math.atan((back - front) / caseD);
  const heightAt = (z: number) => front + (back - front) * (0.5 - z / caseD);

  // --- Case: rounded tray with a pocket for the plate; chamfered (single-segment bevel) top edges.
  const outerW = caseW - 2 * BEVEL;
  const outerD = caseD - 2 * BEVEL;
  const shape = new Shape();
  roundRect(shape, outerW, outerD, 0.0065);
  const hole = new Path();
  roundRect(hole, width + 0.0012 + 2 * BEVEL, depth + 0.0012 + 2 * BEVEL, 0.0022);
  shape.holes.push(hole);
  const H0 = 0.03;
  const caseGeo = new ExtrudeGeometry(shape, {
    depth: H0, bevelEnabled: true, bevelThickness: BEVEL, bevelSize: BEVEL, bevelSegments: 1, curveSegments: 6,
  });
  caseGeo.rotateX(-Math.PI / 2);
  caseGeo.translate(0, BEVEL, 0);
  {
    const p = caseGeo.attributes.position;
    const total = H0 + 2 * BEVEL;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const z = p.getZ(i);
      // Keep the bevel size constant: scale only the straight wall, then re-add the chamfers.
      const hz = heightAt(z);
      const ny = y <= BEVEL ? y : y >= total - BEVEL ? hz - (total - y) : BEVEL + ((y - BEVEL) / (total - 2 * BEVEL)) * (hz - 2 * BEVEL);
      p.setY(i, ny);
    }
    caseGeo.computeVertexNormals();
    // Diamond-cut chamfers: bright where the face normal is ~45°.
    const n = caseGeo.attributes.normal;
    const col: number[] = [];
    const body = new Color('#5a5464');
    const cut = new Color('#c9c3d2');
    const tmp = new Color();
    for (let i = 0; i < n.count; i++) {
      const ny = n.getY(i);
      const isCut = ny > 0.3 && ny < 0.92 && p.getY(i) > 0.01;
      tmp.copy(isCut ? cut : body);
      col.push(tmp.r, tmp.g, tmp.b);
    }
    caseGeo.setAttribute('color', new Float32BufferAttribute(col, 3));
  }
  const blast = beadBlast();
  blast.repeat.set(30, 30);
  const alu = new MeshPhysicalMaterial({
    // Bead-blasted, no clearcoat: a sharp coat glint on the thin chamfer crawls (flickers) under camera drift.
    vertexColors: true, metalness: 0.65, roughness: 0.68, roughnessMap: blast, specularIntensity: 0.7,
  });
  const caseMesh = new Mesh(caseGeo, alu);
  caseMesh.castShadow = true;
  caseMesh.receiveShadow = true;
  group.add(caseMesh);
  // Floor of the pocket (hidden under the plate but closes the tray from grazing angles).
  const floor = new Mesh(new PlaneGeometry(width + 0.002, depth + 0.002), new MeshPhysicalMaterial({ color: '#141216', roughness: 0.8 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.004;
  group.add(floor);
  // Rubber feet.
  const rubber = new MeshPhysicalMaterial({ color: '#111', roughness: 0.9 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const foot = new Mesh(new CylinderGeometry(0.005, 0.005, 0.0015, 16), rubber);
    foot.position.set(sx * (caseW / 2 - 0.02), 0.00075, sz * (caseD / 2 - 0.012));
    group.add(foot);
  }
  caseMesh.position.y = 0.0012;

  // --- Deck: plate, switches, caps, all following the typing angle.
  const deck = new Group();
  deck.position.set(0, 0.0012 + (front + back) / 2 - 0.0085, 0);
  deck.rotation.x = angle;
  group.add(deck);
  const plate = new Mesh(new PlaneGeometry(width + 0.001, depth + 0.001), new MeshPhysicalMaterial({
    color: '#2b2930', metalness: 0.7, roughness: 0.42,
  }));
  plate.rotation.x = -Math.PI / 2;
  plate.receiveShadow = true;
  deck.add(plate);

  const centers: { x: number; z: number; w: number }[] = [];
  const geos: BufferGeometry[] = [];
  let i = 0;
  ROWS.forEach((row, r) => {
    let x = -width / 2;
    const z = -depth / 2 + (r + 0.5) * U;
    for (const key of row) {
      const cx = x + (key.w * U) / 2;
      const g = keycap(key.w, r, i, cellsY);
      g.translate(cx, CAP_LIFT, z);
      geos.push(g);
      centers.push({ x: cx, z, w: key.w });
      x += key.w * U;
      i++;
    }
  });

  // Per-key LED pools on the plate.
  const backlight = new Color('#b34dff');
  const ledMat = new MeshBasicMaterial({
    color: backlight.clone(), map: ledGlow(centers.map((c) => [c.x, c.z]), width, depth), transparent: true,
    blending: AdditiveBlending, depthWrite: false, toneMapped: false,
    // Lift it off the plate in depth too: 0.2 mm is below depth precision at this range (z-fighting).
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
  const leds = new Mesh(new PlaneGeometry(width, depth), ledMat);
  leds.rotation.x = -Math.PI / 2;
  leds.position.y = 0.0006;
  deck.add(leds);

  // Switch housings (smoky, lit from inside) and stems: two instanced draws.
  const housingGeo = flat(new CylinderGeometry(0.0118 / Math.SQRT2, 0.014 / Math.SQRT2, HOUSING_H, 4, 1).rotateY(Math.PI / 4));
  housingGeo.translate(0, HOUSING_H / 2, 0);
  const housingMat = new MeshPhysicalMaterial({ color: '#1d1a22', roughness: 0.35, emissive: backlight.clone(), emissiveIntensity: 0.18 });
  const stemGeo = mergeGeometries([
    new BoxGeometry(0.0041, 0.0022, 0.0013), new BoxGeometry(0.0013, 0.0022, 0.0041), new CylinderGeometry(0.0028, 0.0028, 0.0006, 16).translate(0, -0.0008, 0),
  ])!;
  stemGeo.translate(0, HOUSING_H + 0.0009, 0);
  const stemMat = new MeshPhysicalMaterial({ color: '#c8282a', roughness: 0.4, clearcoat: 0.3 });
  const stabs = centers.filter((c) => c.w >= 2);
  const housings = new InstancedMesh(housingGeo, housingMat, centers.length);
  const stems = new InstancedMesh(stemGeo, stemMat, centers.length + stabs.length * 2);
  const dummy = new Object3D();
  centers.forEach((c, j) => {
    dummy.position.set(c.x, 0, c.z);
    dummy.updateMatrix();
    housings.setMatrixAt(j, dummy.matrix);
    stems.setMatrixAt(j, dummy.matrix);
  });
  let si = centers.length;
  for (const c of stabs) for (const s of [-1, 1]) {
    const off = c.w >= 6 ? 0.05 : 0.0119;
    dummy.position.set(c.x + s * off, -0.0008, c.z);
    dummy.updateMatrix();
    stems.setMatrixAt(si++, dummy.matrix);
  }
  housings.castShadow = stems.castShadow = false;
  housings.receiveShadow = true;
  deck.add(housings, stems);

  // Caps: one merged mesh, legends + shine-through + skirt bleed.
  const capsMat = new MeshPhysicalMaterial({
    map, roughness: 1, roughnessMap: rough, specularIntensity: 0.5, sheen: 0.1, sheenRoughness: 0.75, sheenColor: '#ffffff',
    emissiveMap: glow, emissive: backlight.clone(), emissiveIntensity: 1.5,
  });
  const bleedColor = { value: backlight.clone().multiplyScalar(0.6) };
  capsMat.onBeforeCompile = (sh) => {
    sh.uniforms.bleedColor = bleedColor;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float bleed;\nvarying float vBleed;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBleed = bleed;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 bleedColor;\nvarying float vBleed;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += bleedColor * vBleed * vBleed;');
  };
  capsMat.customProgramCacheKey = () => 'keycap-bleed';
  const caps = new Mesh(mergeGeometries(geos)!, capsMat);
  caps.castShadow = true;
  caps.receiveShadow = true;
  deck.add(caps);

  // --- USB-C plug and the coiled, braided cable with an aviator coupler.
  const zBack = -caseD / 2;
  const cx = 0.06;
  const metal = new MeshPhysicalMaterial({ color: '#9a98a2', metalness: 1, roughness: 0.34 });
  const darkMetal = new MeshPhysicalMaterial({ color: '#4a4552', metalness: 1, roughness: 0.3 });
  const yPort = 0.0125;
  const plug = new Mesh(new RoundedBoxGeometry(0.0115, 0.0062, 0.016, 2, 0.0025), darkMetal);
  plug.position.set(cx, yPort, zBack - 0.008);
  plug.castShadow = true;
  group.add(plug);
  const boot = new Mesh(new CylinderGeometry(0.0024, 0.0034, 0.008, 16).rotateX(Math.PI / 2), new MeshPhysicalMaterial({ color: '#1a171d', roughness: 0.6 }));
  boot.position.set(cx, yPort, zBack - 0.02);
  group.add(boot);

  const R = 0.0021; // cable radius
  const coilR = 0.0058;
  const turns = 15;
  const pitch = 2 * R * 1.08;
  const coilY = coilR + R + 0.0002;
  const z0 = zBack - 0.032;
  const lead: Vector3[] = [new Vector3(cx, yPort, zBack - 0.024), new Vector3(cx, yPort - 0.001, zBack - 0.028)];
  const coil: Vector3[] = [];
  for (let t = 0; t <= turns * 12; t++) {
    const a = (t / 12) * Math.PI * 2 + Math.PI / 2;
    coil.push(new Vector3(cx + Math.cos(a) * coilR, coilY + Math.sin(a) * coilR, z0 - (t / 12) * pitch));
  }
  const coilEnd = z0 - turns * pitch;
  const coilCurve = new CatmullRomCurve3([...lead, ...coil, new Vector3(cx, coilY + coilR - 0.001, coilEnd - 0.008)]);
  const braid = braidTexture();
  const sleeve = new MeshPhysicalMaterial({
    color: '#3e2a63', roughness: 0.7, sheen: 0.35, sheenRoughness: 0.6, sheenColor: '#9a7ad0', bumpMap: braid, bumpScale: 1.2,
  });
  const coilLen = coilCurve.getLength();
  const coilMat = sleeve.clone();
  coilMat.bumpMap = braid.clone();
  coilMat.bumpMap.repeat.set(coilLen / 0.0035, 1);
  const coilMesh = new Mesh(new TubeGeometry(coilCurve, turns * 48, R, 8, false), coilMat);
  coilMesh.castShadow = true;
  group.add(coilMesh);

  // Aviator (GX16) coupler: two shells, a knurled nut.
  const avZ = coilEnd - 0.034;
  const av = new Group();
  av.position.set(cx, coilY + coilR - 0.001, avZ);
  av.rotation.x = Math.PI / 2;
  const shellA = new Mesh(new CylinderGeometry(0.0062, 0.0062, 0.018, 24), metal);
  shellA.position.y = -0.007;
  const knurl = new CylinderGeometry(0.0072, 0.0072, 0.007, 36);
  {
    const p = knurl.attributes.position;
    for (let j = 0; j < p.count; j++) {
      const a = Math.atan2(p.getZ(j), p.getX(j));
      const r = Math.hypot(p.getX(j), p.getZ(j));
      if (r > 0.007) {
        const s = 1 + 0.045 * Math.sign(Math.sin(a * 18));
        p.setX(j, p.getX(j) * s);
        p.setZ(j, p.getZ(j) * s);
      }
    }
  }
  const nut = new Mesh(flat(knurl), metal);
  nut.position.y = 0.0055;
  const shellB = new Mesh(new CylinderGeometry(0.0055, 0.0062, 0.016, 24), metal);
  shellB.position.y = 0.0165;
  for (const part of [shellA, nut, shellB]) {
    part.castShadow = true;
    av.add(part);
  }
  group.add(av);
  // Tail to the computer, toward the CRTs.
  const tailStart = avZ - 0.014;
  const tail = new CatmullRomCurve3([
    new Vector3(cx, coilY + coilR - 0.001, tailStart), new Vector3(cx, 0.004, tailStart - 0.03),
    new Vector3(cx - 0.02, R, tailStart - 0.08), new Vector3(cx - 0.07, R, tailStart - 0.16), new Vector3(cx - 0.1, R, tailStart - 0.24),
  ]);
  const tailMat = sleeve.clone();
  tailMat.bumpMap = braid.clone();
  tailMat.bumpMap.repeat.set(tail.getLength() / 0.0035, 1);
  const tailMesh = new Mesh(new TubeGeometry(tail, 80, R, 8, false), tailMat);
  tailMesh.castShadow = true;
  group.add(tailMesh);

  return {
    group,
    setBacklight(color) {
      ledMat.color.copy(color);
      capsMat.emissive.copy(color);
      bleedColor.value.copy(color).multiplyScalar(0.6);
      housingMat.emissive.copy(color);
    },
  };
}

function roundRect(s: Shape | Path, w: number, d: number, r: number): void {
  const x = -w / 2;
  const y = -d / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + d - r);
  s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
  s.lineTo(x + r, y + d);
  s.quadraticCurveTo(x, y + d, x, y + d - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
}
