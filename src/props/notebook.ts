import {
  BufferAttribute, BufferGeometry, CanvasTexture, CatmullRomCurve3, ConeGeometry, CylinderGeometry, DoubleSide,
  ExtrudeGeometry, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, Shape,
  Vector3, type Material,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/** One page of the open spread (metres). The book lies with its spine along z, pages fanning out along ±x. */
const PAGE_W = 0.172;
const PAGE_D = 0.226;
const COVER_T = 0.0028;

/** Height of the top sheet above the desk at u = 0 (gutter) … 1 (outer edge): dips into the gutter, bows up, settles. */
export function pageTop(u: number): number {
  u = Math.min(1, Math.max(0, u));
  return COVER_T + 0.0018 + 0.0105 * (1 - Math.pow(1 - u, 2.6)) - 0.0035 * u;
}

/** Where the goblin stands on the left page (in the pillared hall, room 3 of the map), notebook-local. */
export const NOTEBOOK_STAND = { x: -PAGE_W * 0.46 - 0.0015, y: pageTop(0.46) + 0.0002, z: -0.015 };

function mesh(geo: BufferGeometry, mat: Material, x = 0, y = 0, z = 0, shadow = true): Mesh {
  const m = new Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = shadow;
  m.receiveShadow = true;
  return m;
}

// ---------------------------------------------------------------------------
// Page art: drawn once on a canvas, both pages side by side.

const HAND = '"Segoe Print", "Ink Free", "Bradley Hand", "Noteworthy", "Comic Sans MS", cursive';
const INK = 'rgba(28, 38, 70, 0.88)';
const PENCIL = 'rgba(46, 44, 42, 0.8)';
const RED = 'rgba(160, 36, 30, 0.85)';

/** Deterministic noise so the doodles look the same every load. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function pageArt(): CanvasTexture {
  const PW = 1024;
  const PH = Math.round((PW * PAGE_D) / PAGE_W);
  const c = document.createElement('canvas');
  c.width = PW * 2;
  c.height = PH;
  const g = c.getContext('2d')!;
  const r = rng(1979);
  const j = (a: number) => (r() - 0.5) * a;

  // Paper: warm cream, speckled fibres, faint dot grid, darker towards the gutter and the edges.
  g.fillStyle = '#efe5cf';
  g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(120,96,60,0.06)' : 'rgba(255,255,250,0.08)';
    g.fillRect(r() * c.width, r() * c.height, 1 + r() * 2, 1 + r() * 1.5);
  }
  g.fillStyle = 'rgba(90, 110, 140, 0.16)';
  for (let x = 40; x < c.width; x += 34) {
    if (Math.abs(x - PW) < 30) continue;
    for (let y = 40; y < PH - 20; y += 34) g.fillRect(x - 1, y - 1, 2.4, 2.4);
  }

  // Hand-drawn strokes: slightly wobbly polylines drawn twice.
  const wob = (pts: [number, number][], color: string, w: number, close = false) => {
    for (let pass = 0; pass < 2; pass++) {
      g.beginPath();
      g.strokeStyle = color;
      g.lineWidth = w * (pass ? 0.6 : 1);
      g.lineCap = g.lineJoin = 'round';
      const all = close ? [...pts, pts[0]] : pts;
      for (let i = 0; i < all.length - 1; i++) {
        const [x0, y0] = all[i];
        const [x1, y1] = all[i + 1];
        const n = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) / 18));
        for (let k = 0; k <= n; k++) {
          const t = k / n;
          const x = x0 + (x1 - x0) * t + j(1.6);
          const y = y0 + (y1 - y0) * t + j(1.6);
          if (i === 0 && k === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
      }
      g.stroke();
    }
  };
  const rect = (x: number, y: number, w: number, h: number, color = PENCIL, lw = 3) =>
    wob([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], color, lw, true);
  const write = (text: string, x: number, y: number, size: number, color = INK, rot = 0) => {
    g.save();
    g.translate(x, y);
    g.rotate(rot + j(0.02));
    g.font = `${size}px ${HAND}`;
    g.fillStyle = color;
    let cx = 0;
    for (const word of text.split(' ')) {
      g.fillText(word, cx, j(size * 0.08));
      cx += g.measureText(word + ' ').width;
    }
    g.restore();
    return cx;
  };
  const hatch = (x: number, y: number, w: number, h: number, step = 9) => {
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    for (let k = -h; k < w; k += step) wob([[x + k, y + h], [x + k + h, y]], 'rgba(52,50,48,0.35)', 1.6);
    g.restore();
  };

  // ---- Left page: dungeon map -------------------------------------------
  write('The Sunken Crypt', 90, 120, 58, INK, -0.02);
  write('— level 2', 560, 122, 34, PENCIL, -0.02);
  wob([[90, 140], [520, 136]], INK, 2.5);
  const S = 34; // one map square on the dot grid
  const ox = 108;
  const oy = 210;
  // Rooms: [col, row, w, h, number]
  const rooms: [number, number, number, number, number][] = [
    [1, 1, 5, 4, 1], [10, 0, 6, 5, 2], [9, 8, 8, 6, 3], [1, 9, 5, 5, 4], [3, 17, 7, 5, 5], [13, 18, 9, 5, 6],
  ];
  // Cross-hatched rock around the rooms first, then the rooms knock it back out.
  for (const [cx, cy, w, h] of rooms) hatch(ox + (cx - 0.7) * S, oy + (cy - 0.7) * S, (w + 1.4) * S, (h + 1.4) * S);
  const corridors: [number, number, number, number][] = [
    [6, 2.5, 4, 1], [12.5, 5, 1, 3], [3, 5, 1, 4], [6, 11, 3, 1], [6, 18.5, 1, 1], [5, 14, 1, 3], [13, 14, 1, 4], [10, 19.5, 3, 1],
  ];
  for (const [cx, cy, w, h] of corridors) hatch(ox + (cx - 0.5) * S, oy + (cy - 0.5) * S, (w + 1) * S, (h + 1) * S);
  g.fillStyle = '#efe5cf';
  for (const [cx, cy, w, h] of [...rooms, ...corridors]) g.fillRect(ox + cx * S, oy + cy * S, w * S, h * S);
  for (const [cx, cy, w, h, n] of rooms) {
    rect(ox + cx * S, oy + cy * S, w * S, h * S, PENCIL, 3.2);
    const nx = ox + (cx + 0.6) * S;
    const ny = oy + (cy + 0.75) * S;
    wob(Array.from({ length: 13 }, (_, k) => [nx + 14 * Math.cos(k * 0.52), ny - 10 + 14 * Math.sin(k * 0.52)] as [number, number]), INK, 2);
    write(String(n), nx - 8, ny, 26, INK);
  }
  for (const [cx, cy, w, h] of corridors) {
    if (w > h) {
      wob([[ox + cx * S, oy + cy * S], [ox + (cx + w) * S, oy + cy * S]], PENCIL, 2.6);
      wob([[ox + cx * S, oy + (cy + h) * S], [ox + (cx + w) * S, oy + (cy + h) * S]], PENCIL, 2.6);
    } else {
      wob([[ox + cx * S, oy + cy * S], [ox + cx * S, oy + (cy + h) * S]], PENCIL, 2.6);
      wob([[ox + (cx + w) * S, oy + cy * S], [ox + (cx + w) * S, oy + (cy + h) * S]], PENCIL, 2.6);
    }
  }
  // Doors, stairs, pillars, a pit, the secret door and the treasure.
  for (const [x, y, vert] of [[6, 3, 1], [12.5, 5, 0], [3.5, 9, 0], [9, 11.5, 1], [13.5, 14, 0]] as const) {
    if (vert) rect(ox + x * S - 6, oy + y * S - 14, 12, 28, INK, 2.2);
    else rect(ox + x * S - 14, oy + y * S - 6, 28, 12, INK, 2.2);
  }
  for (let k = 0; k < 6; k++) wob([[ox + (2 + k * 0.5) * S, oy + 19 * S], [ox + (2 + k * 0.5) * S, oy + 21 * S]], PENCIL, 2);
  write('up', ox + 3.2 * S, oy + 22.6 * S, 24, PENCIL);
  for (const [px, py] of [[11, 10], [15, 10], [11, 12.5], [15, 12.5]]) {
    g.fillStyle = PENCIL;
    g.beginPath();
    g.arc(ox + px * S, oy + py * S, 8, 0, Math.PI * 2);
    g.fill();
  }
  wob(Array.from({ length: 18 }, (_, k) => [ox + 3.5 * S + 22 * Math.cos(k * 0.37), oy + 11.5 * S + 22 * Math.sin(k * 0.37)] as [number, number]), PENCIL, 2.4);
  write('pit', ox + 2.9 * S, oy + 11.7 * S, 22, PENCIL);
  write('S', ox + 9.25 * S, oy + 20.3 * S, 30, RED);
  wob([[ox + 18.2 * S, oy + 20 * S], [ox + 19.6 * S, oy + 21.3 * S]], RED, 5);
  wob([[ox + 19.6 * S, oy + 20 * S], [ox + 18.2 * S, oy + 21.3 * S]], RED, 5);
  // Margin notes with arrows.
  write('trap? → 2d6 fire', ox + 16.8 * S, oy + 7.2 * S, 28, RED, -0.12);
  wob([[ox + 17 * S, oy + 7.4 * S], [ox + 14.5 * S, oy + 8.6 * S]], RED, 2.2);
  write('lich phylactery', ox + 0.2 * S, oy + 15.9 * S, 27, INK, 0.03);
  write('hidden in 6??', ox + 0.6 * S, oy + 16.8 * S, 27, INK, 0.03);
  write('S = secret door', 96, PH - 70, 26, PENCIL);
  write('1 sq = 5 ft', 380, PH - 70, 26, PENCIL);

  // ---- Right page: longship doodle, to-do list, margin notes -------------
  const R0 = PW;
  // Waves
  for (let k = 0; k < 4; k++) {
    const y = 470 + k * 16;
    wob(Array.from({ length: 26 }, (_, i) => [R0 + 120 + i * 30 + (k % 2) * 15, y + Math.sin(i * 1.3 + k) * 6] as [number, number]), 'rgba(40,70,110,0.55)', 2);
  }
  // Hull: a long shallow curve with dragon prow and curled stern.
  const hull: [number, number][] = [];
  for (let i = 0; i <= 30; i++) {
    const t = i / 30;
    hull.push([R0 + 180 + t * 600, 440 + Math.sin(t * Math.PI) * 50 - Math.pow(Math.abs(t - 0.5) * 2, 6) * 120]);
  }
  wob(hull, PENCIL, 3.5);
  wob([[R0 + 200, 400], [R0 + 760, 400]], PENCIL, 3);
  wob([[R0 + 180, 320], [R0 + 172, 300], [R0 + 150, 296], [R0 + 140, 312], [R0 + 160, 324], [R0 + 182, 320]], PENCIL, 3); // prow head
  wob([[R0 + 140, 312], [R0 + 120, 318], [R0 + 140, 322]], PENCIL, 2);
  wob([[R0 + 780, 320], [R0 + 800, 292], [R0 + 790, 276], [R0 + 772, 284], [R0 + 782, 300]], PENCIL, 3); // stern curl
  for (let k = 0; k < 9; k++) {
    const sx = R0 + 260 + k * 56;
    wob(Array.from({ length: 13 }, (_, i) => [sx + 20 * Math.cos(i * 0.52), 408 + 20 * Math.sin(i * 0.52)] as [number, number]), k % 2 ? RED : INK, 2.4);
    wob([[sx + 10, 430], [sx - 30, 500]], PENCIL, 2.2); // oars
  }
  // Mast and striped sail
  wob([[R0 + 470, 400], [R0 + 470, 150]], PENCIL, 4);
  wob([[R0 + 330, 175], [R0 + 610, 175]], PENCIL, 3);
  const sail: [number, number][] = [[R0 + 335, 178], [R0 + 605, 178], [R0 + 620, 360], [R0 + 470, 380], [R0 + 320, 360]];
  wob(sail, PENCIL, 3, true);
  g.save();
  g.beginPath();
  g.moveTo(...sail[0]);
  for (const p of sail.slice(1)) g.lineTo(...p);
  g.closePath();
  g.clip();
  for (let k = 0; k < 5; k += 2) {
    g.fillStyle = 'rgba(160,36,30,0.18)';
    g.fillRect(R0 + 320 + k * 60, 170, 60, 220);
  }
  g.restore();
  write("Draugr's Wake", R0 + 300, 580, 46, INK, -0.03);
  write('(sketch for the shelf model)', R0 + 300, 625, 28, PENCIL, -0.03);

  // To-do list
  write('TO DO', R0 + 110, 740, 50, INK);
  wob([[R0 + 108, 752], [R0 + 290, 750]], INK, 3);
  const todos: [string, boolean][] = [
    ['paint goblin spears', true],
    ['new AA batteries for clock', false],
    ['session 14 notes!!', false],
    ['fix the hum on CRT #3', true],
    ['order green dice set', false],
    ['dust the longship', false],
  ];
  todos.forEach(([text, done], i) => {
    const y = 830 + i * 68;
    rect(R0 + 112, y - 30, 30, 30, INK, 2.4);
    if (done) wob([[R0 + 116, y - 16], [R0 + 126, y - 4], [R0 + 150, y - 42]], RED, 4);
    const w = write(text, R0 + 165, y, 38, INK);
    if (done) wob([[R0 + 160, y - 12], [R0 + 170 + w, y - 14]], INK, 2.2);
  });
  // Margin notes, rotated, and a couple of doodles.
  write('raid fri 8pm!', R0 + 690, 790, 34, RED, -0.35);
  wob(Array.from({ length: 11 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const rr = i % 2 ? 14 : 34;
    return [R0 + 900 + Math.cos(a) * rr, 690 + Math.sin(a) * rr] as [number, number];
  }), INK, 2.4);
  write('ask Pim about', R0 + 640, 1250, 30, PENCIL, 0.05);
  write('the lich mini', R0 + 650, 1290, 30, PENCIL, 0.05);
  // A little dragon in the bottom corner: S-curve body, bat wing, spines.
  const dx = R0 + 760;
  const dy = 1120;
  const body: [number, number][] = Array.from({ length: 20 }, (_, i) => {
    const t = i / 19;
    return [dx + t * 200, dy + Math.sin(t * Math.PI * 1.6) * 30];
  });
  wob(body, PENCIL, 3);
  wob([[dx, dy], [dx - 30, dy - 22], [dx - 44, dy - 8], [dx - 24, dy + 6], [dx, dy]], PENCIL, 3);
  wob([[dx - 20, dy - 18], [dx - 10, dy - 40]], PENCIL, 2);
  wob([[dx + 70, dy + 20], [dx + 90, dy - 70], [dx + 110, dy - 30], [dx + 140, dy - 80], [dx + 150, dy - 20], [dx + 120, dy + 5]], PENCIL, 2.6);
  for (let k = 1; k < 8; k++) wob([[dx + k * 25, body[k * 2][1] - 4], [dx + k * 25 + 6, body[k * 2][1] - 16]], PENCIL, 2);

  // Coffee ring on the right page (the mug lives right there).
  for (let k = 0; k < 3; k++) {
    g.beginPath();
    g.strokeStyle = `rgba(120, 72, 30, ${0.16 - k * 0.04})`;
    g.lineWidth = 7 - k * 2;
    g.arc(R0 + 820, 300, 84 + k * 3, 0.3, Math.PI * 1.75);
    g.stroke();
  }

  // Gutter shading and soft page-edge darkening.
  const gut = g.createLinearGradient(PW - 110, 0, PW + 110, 0);
  gut.addColorStop(0, 'rgba(70,50,30,0)');
  gut.addColorStop(0.45, 'rgba(70,50,30,0.32)');
  gut.addColorStop(0.5, 'rgba(50,34,20,0.5)');
  gut.addColorStop(0.55, 'rgba(70,50,30,0.32)');
  gut.addColorStop(1, 'rgba(70,50,30,0)');
  g.fillStyle = gut;
  g.fillRect(PW - 110, 0, 220, PH);
  g.strokeStyle = 'rgba(110,84,50,0.18)';
  g.lineWidth = 18;
  g.strokeRect(0, 0, c.width, PH);

  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ---------------------------------------------------------------------------
// Geometry

/** Top sheet of one side, following the gutter bow; `curl` lifts the outer front corner. */
function sheetGeo(side: 1 | -1, curl: number): PlaneGeometry {
  const geo = new PlaneGeometry(PAGE_W, PAGE_D, 28, 14);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) / PAGE_W + 0.5; // 0 at the gutter for the right page
    const v = pos.getZ(i) / PAGE_D + 0.5; // 1 at the front edge
    const uu = side === 1 ? u : 1 - u;
    const k = Math.max(0, (uu - 0.68) / 0.32) * Math.max(0, (v - 0.52) / 0.48);
    const lift = curl * k * k;
    pos.setXYZ(i, side * (uu * PAGE_W - lift * 0.35), pageTop(uu) + lift, pos.getZ(i) - lift * 0.25);
    // Each page takes its half of the spread canvas.
    uv.setX(i, side === 1 ? 0.5 + u * 0.5 : u * 0.5);
  }
  geo.computeVertexNormals();
  return geo;
}

/** The block of pages under the top sheet: the bow profile extruded along the spine. */
function stackGeo(side: 1 | -1): ExtrudeGeometry {
  const s = new Shape();
  s.moveTo(0, COVER_T);
  for (let i = 0; i <= 20; i++) {
    const u = i / 20;
    s.lineTo(side * u * (PAGE_W - 0.001), pageTop(u) - 0.0006);
  }
  s.lineTo(side * (PAGE_W - 0.001), COVER_T);
  const geo = new ExtrudeGeometry(s, { depth: PAGE_D - 0.003, bevelEnabled: false, steps: 1 });
  geo.translate(0, 0, -(PAGE_D - 0.003) / 2);
  return geo;
}

/** A flat ribbon strip along a curve, its width laid sideways in the xz plane. */
function ribbonGeo(curve: CatmullRomCurve3, width: number, n = 48): BufferGeometry {
  const pos = new Float32Array((n + 1) * 2 * 3);
  const uv = new Float32Array((n + 1) * 2 * 2);
  const idx: number[] = [];
  const up = new Vector3(0, 1, 0);
  const side = new Vector3();
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = curve.getPoint(t);
    const tan = curve.getTangent(t);
    side.crossVectors(tan, up);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    side.normalize().multiplyScalar(width / 2);
    pos.set([p.x - side.x, p.y - side.y, p.z - side.z, p.x + side.x, p.y + side.y, p.z + side.z], i * 6);
    uv.set([0, t, 1, t], i * 4);
    if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('uv', new BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function pencil(): Group {
  const g = new Group();
  const L = 0.15;
  const r = 0.0036;
  const body = mesh(new CylinderGeometry(r, r, L, 6), new MeshPhysicalMaterial({ color: '#e2ad22', roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.3 }));
  const wood = mesh(new ConeGeometry(r, 0.016, 6), new MeshStandardMaterial({ color: '#dcbf93', roughness: 0.8 }), 0, L / 2 + 0.008, 0);
  const lead = mesh(new ConeGeometry(r * 0.32, 0.005, 8), new MeshStandardMaterial({ color: '#2a2a2c', roughness: 0.35, metalness: 0.4 }), 0, L / 2 + 0.0135, 0, false);
  const ferrule = mesh(new CylinderGeometry(r * 1.06, r * 1.06, 0.011, 12), new MeshStandardMaterial({ color: '#b8b4a8', metalness: 1, roughness: 0.35 }), 0, -L / 2 - 0.0055, 0);
  const eraser = mesh(new CylinderGeometry(r, r, 0.008, 12), new MeshStandardMaterial({ color: '#e07a86', roughness: 0.8 }), 0, -L / 2 - 0.015, 0);
  g.add(body, wood, lead, ferrule, eraser);
  g.rotation.z = -Math.PI / 2; // lie along +x, tip pointing +x
  const holder = new Group();
  holder.add(g);
  return holder;
}

/**
 * A big hardback sketchbook lying open: dungeon map on the left page, a longship doodle and a to-do list on the right,
 * margin notes, a coffee ring, a page corner curling up, a ribbon bookmark and a pencil.
 */
export function sketchbook(): Group {
  const g = new Group();
  const art = pageArt();
  const paper = new MeshStandardMaterial({ map: art, roughness: 0.9, side: DoubleSide });
  const edges = new MeshStandardMaterial({ color: '#e6dcc4', roughness: 0.95 });
  const cloth = new MeshPhysicalMaterial({ color: '#3b2a22', roughness: 0.75, sheen: 0.4, sheenColor: '#7a5a48', sheenRoughness: 0.6 });

  // Hard covers: two boards and the spine, lying flat with a little overhang.
  const boardW = PAGE_W + 0.006;
  const boardD = PAGE_D + 0.01;
  for (const s of [-1, 1]) g.add(mesh(new RoundedBoxGeometry(boardW, COVER_T, boardD, 2, 0.0009), cloth, s * (boardW / 2 + 0.004), COVER_T / 2, 0));
  g.add(mesh(new RoundedBoxGeometry(0.012, COVER_T * 0.8, boardD, 2, 0.0008), cloth, 0, COVER_T * 0.4, 0));

  // Page blocks and the top sheets (the right one curls at its outer corner).
  for (const s of [-1, 1] as const) {
    g.add(mesh(stackGeo(s), edges, s * 0.0015, 0, 0));
    g.add(mesh(sheetGeo(s, s === 1 ? 0.024 : 0.008), paper, s * 0.0015, 0.0002, 0, false));
  }

  // Ribbon bookmark: out of the gutter, across the right page, over the front edge and onto the desk.
  const yAt = (x: number) => pageTop(Math.min(1, Math.abs(x) / PAGE_W)) + 0.0009;
  const ribbon = new CatmullRomCurve3([
    new Vector3(0.0025, pageTop(0) + 0.0004, 0.01),
    new Vector3(0.008, yAt(0.008), 0.05),
    new Vector3(0.014, yAt(0.014), PAGE_D / 2 - 0.006),
    new Vector3(0.017, yAt(0.017) - 0.002, PAGE_D / 2 + 0.0015),
    new Vector3(0.019, COVER_T + 0.0012, PAGE_D / 2 + 0.0045),
    new Vector3(0.024, COVER_T + 0.0004, PAGE_D / 2 + 0.0048),
  ]);
  g.add(mesh(ribbonGeo(ribbon, 0.0048), new MeshPhysicalMaterial({ color: '#5e0e18', roughness: 0.5, sheen: 1, sheenColor: '#c04050', side: DoubleSide }), 0, 0, 0, false));

  // Pencil resting diagonally on the right page.
  const p = pencil();
  p.position.set(PAGE_W * 0.55, pageTop(0.55) + 0.0038, 0.035);
  p.rotation.y = 0.55;
  g.add(p);

  g.name = 'sketchbook';
  return g;
}
