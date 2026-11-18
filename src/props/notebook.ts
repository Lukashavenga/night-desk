import {
  BufferAttribute, BufferGeometry, CanvasTexture, CatmullRomCurve3, ConeGeometry, CylinderGeometry, DoubleSide,
  ExtrudeGeometry, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, RepeatWrapping, SRGBColorSpace, Shape,
  Vector3, type Material,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/** One page of the open spread (metres). The book lies with its spine along z, pages fanning out along ±x. */
const PAGE_W = 0.235;
const PAGE_D = 0.205;
const COVER_T = 0.0028;

/** Height of the top sheet above the desk at u = 0 (gutter) … 1 (outer edge): dips into the gutter, bows up, settles. */
export function pageTop(u: number): number {
  u = Math.min(1, Math.max(0, u));
  return COVER_T + 0.0018 + 0.0105 * (1 - Math.pow(1 - u, 2.6)) - 0.0035 * u;
}

/** Where the goblin stands on the left page (the pillared entry hall, room 1, at the back outer corner), notebook-local. */
export const NOTEBOOK_STAND = { x: -PAGE_W * 0.8 - 0.0015, y: pageTop(0.8) + 0.0002, z: -PAGE_D * 0.26 };

function mesh(geo: BufferGeometry, mat: Material | Material[], x = 0, y = 0, z = 0, shadow = true): Mesh {
  const m = new Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = shadow;
  m.receiveShadow = true;
  return m;
}

// ---------------------------------------------------------------------------
// Page art: drawn once on a canvas, both pages side by side.

const HAND = '"Segoe Print", "Ink Free", "Bradley Hand", "Noteworthy", "Comic Sans MS", cursive';
const INK = 'rgba(16, 24, 58, 0.96)';
const PENCIL = 'rgba(38, 36, 34, 0.9)';
const RED = 'rgba(168, 30, 24, 0.95)';
const PAPER = '#f1e8d3';

/** Deterministic noise so the doodles look the same every load. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Pixels per page across; the art is laid out in 1024 design units per page and scaled up. */
const PAGE_PX = 1536;

function pageArt(): CanvasTexture {
  const PW = PAGE_PX;
  const PH = Math.round((PW * PAGE_D) / PAGE_W);
  const c = document.createElement('canvas');
  c.width = PW * 2;
  c.height = PH;
  const g = c.getContext('2d')!;
  const K = PW / 1024; // design units -> pixels
  const H = PH / K; // page height in design units
  const r = rng(1979);
  const j = (a: number) => (r() - 0.5) * a;

  // Paper: warm cream, speckled fibres, faint dot grid (drawn in pixels).
  g.fillStyle = PAPER;
  g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < 16000; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(120,96,60,0.07)' : 'rgba(255,255,250,0.1)';
    g.fillRect(r() * c.width, r() * c.height, 1 + r() * 2.5, 1 + r() * 2);
  }
  g.fillStyle = 'rgba(90, 110, 140, 0.18)';
  const dot = 44 * K;
  for (let x = dot; x < c.width; x += dot) {
    if (Math.abs(x - PW) < dot) continue;
    for (let y = dot; y < PH - dot / 2; y += dot) g.fillRect(x - 1.5, y - 1.5, 3.4, 3.4);
  }

  // From here on, draw in design units.
  g.save();
  g.scale(K, K);

  // Hand-drawn strokes: wobbly polylines, drawn twice like a pen going over it again.
  const wob = (pts: [number, number][], color: string, w: number, close = false) => {
    for (let pass = 0; pass < 2; pass++) {
      g.beginPath();
      g.strokeStyle = color;
      g.lineWidth = w * (pass ? 0.65 : 1);
      g.lineCap = g.lineJoin = 'round';
      const all = close ? [...pts, pts[0]] : pts;
      for (let i = 0; i < all.length - 1; i++) {
        const [x0, y0] = all[i];
        const [x1, y1] = all[i + 1];
        const n = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) / 16));
        for (let k = 0; k <= n; k++) {
          const t = k / n;
          const x = x0 + (x1 - x0) * t + j(1.4);
          const y = y0 + (y1 - y0) * t + j(1.4);
          if (i === 0 && k === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
      }
      g.stroke();
    }
  };
  const ring = (x: number, y: number, rx: number, ry: number, color: string, w: number, n = 24) =>
    wob(Array.from({ length: n }, (_, k) => [x + rx * Math.cos((k / n) * Math.PI * 2), y + ry * Math.sin((k / n) * Math.PI * 2)] as [number, number]), color, w, true);
  const rect = (x: number, y: number, w: number, h: number, color = INK, lw = 6) =>
    wob([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], color, lw, true);
  const write = (text: string, x: number, y: number, size: number, color = INK, rot = 0, weight = 'bold') => {
    g.save();
    g.translate(x, y);
    g.rotate(rot + j(0.015));
    g.font = `${weight} ${size}px ${HAND}`;
    g.fillStyle = color;
    let cx = 0;
    for (const word of text.split(' ')) {
      g.fillText(word, cx, j(size * 0.06));
      cx += g.measureText(word + ' ').width;
    }
    g.restore();
    return cx;
  };
  const hatch = (x: number, y: number, w: number, h: number, step = 11) => {
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    for (let k = -h; k < w; k += step) wob([[x + k, y + h], [x + k + h, y]], 'rgba(40,38,36,0.42)', 2.2);
    g.restore();
  };
  const disc = (x: number, y: number, rad: number, color: string) => {
    g.fillStyle = color;
    g.beginPath();
    g.arc(x, y, rad, 0, Math.PI * 2);
    g.fill();
  };

  // ---- Left page: dungeon map (outer edge x = 0, gutter x = 1024) ------------------------
  write('The Sunken Crypt', 385, 92, 62, INK, -0.02);
  wob([[385, 108], [930, 102]], INK, 4);
  write('level 2', 760, 150, 36, PENCIL, -0.02, 'normal');

  type Box = [number, number, number, number]; // x, y, w, h
  const rooms: Box[] = [
    [72, 112, 270, 222], // 1 pillared entry hall (the goblin stands here)
    [440, 196, 220, 160], // 2 crypt
    [92, 452, 250, 196], // 3 pit room
    [440, 446, 320, 222], // 4 the lich's hall
    [568, 744, 232, 104], // 5 stairs down
  ];
  const cavern = { x: 836, y: 300, r: 100 }; // 6 round cavern
  const corridors: Box[] = [
    [342, 232, 98, 44], [660, 256, 82, 44], [180, 334, 44, 118], [342, 530, 98, 44], [528, 356, 44, 90],
    [640, 668, 44, 76], [816, 398, 44, 140], [760, 494, 100, 44],
  ];
  // Cross-hatched rock round everything, then knock the rooms back out to paper.
  for (const [x, y, w, h] of [...rooms, ...corridors]) hatch(x - 20, y - 20, w + 40, h + 40);
  g.save();
  g.beginPath();
  g.arc(cavern.x, cavern.y, cavern.r + 22, 0, Math.PI * 2);
  g.clip();
  hatch(cavern.x - 130, cavern.y - 130, 260, 260);
  g.restore();
  g.fillStyle = PAPER;
  for (const [x, y, w, h] of [...rooms, ...corridors]) g.fillRect(x, y, w, h);
  disc(cavern.x, cavern.y, cavern.r, PAPER);
  // Faint pencil squares inside the rooms.
  g.save();
  g.beginPath();
  for (const [x, y, w, h] of rooms) g.rect(x, y, w, h);
  g.arc(cavern.x, cavern.y, cavern.r, 0, Math.PI * 2);
  g.clip();
  g.strokeStyle = 'rgba(60,60,70,0.2)';
  g.lineWidth = 1.4;
  for (let x = 44; x < 1024; x += 44) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
  for (let y = 44; y < H; y += 44) { g.beginPath(); g.moveTo(0, y); g.lineTo(1024, y); g.stroke(); }
  g.restore();
  // Walls: bold ink.
  for (const [x, y, w, h] of rooms) rect(x, y, w, h, INK, 7);
  ring(cavern.x, cavern.y, cavern.r, cavern.r, INK, 7, 30);
  for (const [x, y, w, h] of corridors) {
    if (w > h) {
      wob([[x, y], [x + w, y]], INK, 5);
      wob([[x, y + h], [x + w, y + h]], INK, 5);
    } else {
      wob([[x, y], [x, y + h]], INK, 5);
      wob([[x + w, y], [x + w, y + h]], INK, 5);
    }
  }
  // Room numbers in red circles.
  const num = (n: number, x: number, y: number) => {
    ring(x, y, 22, 22, RED, 3.5, 16);
    write(String(n), x - 10, y + 12, 34, RED);
  };
  num(1, 110, 150);
  num(2, 478, 232);
  num(3, 130, 490);
  num(4, 478, 484);
  num(5, 606, 780);
  num(6, 800, 262);
  // Pillars in the entry hall, doors on the corridors.
  for (const [px, py] of [[132, 176], [282, 176], [132, 272], [282, 272]]) disc(px, py, 13, INK);
  for (const [x, y, vert] of [[391, 254, 1], [202, 393, 0], [550, 400, 0], [391, 552, 1], [662, 706, 0]] as const) {
    g.fillStyle = PAPER;
    if (vert) {
      g.fillRect(x - 8, y - 22, 16, 44);
      rect(x - 8, y - 22, 16, 44, INK, 3.5);
    } else {
      g.fillRect(x - 22, y - 8, 44, 16);
      rect(x - 22, y - 8, 44, 16, INK, 3.5);
    }
  }
  // Pit, stairs, sarcophagi, the lich's skull and treasure, the secret door.
  ring(220, 560, 52, 44, INK, 4.5);
  g.save();
  g.beginPath();
  g.ellipse(220, 560, 50, 42, 0, 0, Math.PI * 2);
  g.clip();
  hatch(166, 514, 110, 94, 8);
  g.restore();
  write('pit', 196, 640, 34, PENCIL, 0, 'normal');
  for (let k = 0; k < 7; k++) wob([[620 + k * 24, 756], [620 + k * 24, 836]], INK, 3.5);
  write('down', 812, 820, 32, PENCIL, 0, 'normal');
  for (const sx of [486, 586]) {
    rect(sx, 290, 50, 50, INK, 3.5);
    wob([[sx, 290], [sx + 50, 340]], INK, 2.5);
  }
  ring(600, 556, 34, 30, INK, 4.5); // skull
  for (const ex of [588, 612]) disc(ex, 552, 7, INK);
  wob([[588, 586], [588, 598], [600, 598], [612, 598], [612, 586]], INK, 4);
  write('LICH', 566, 640, 32, INK);
  wob([[690, 490], [730, 530]], RED, 8); // treasure
  wob([[730, 490], [690, 530]], RED, 8);
  write('S', 826, 476, 44, RED);
  // Margin notes with arrows.
  write('trap! 2d6 fire', 220, 716, 38, RED, -0.06);
  wob([[372, 676], [384, 590]], RED, 3.5);
  wob([[372, 600], [384, 590], [394, 602]], RED, 3.5);
  write('phylactery?', 766, 344, 28, INK, 0.04, 'normal');
  write('S = secret door', 60, H - 26, 32, PENCIL, 0, 'normal');
  write('1 sq = 5 ft', 330, H - 26, 32, PENCIL, 0, 'normal');

  // ---- Right page: longship doodle, to-do list, margin notes (gutter x = 1024) -------------
  g.translate(1024, 0);
  // Waves
  for (let k = 0; k < 3; k++) {
    const y = 352 + k * 20;
    wob(Array.from({ length: 30 }, (_, i) => [70 + i * 30 + (k % 2) * 15, y + Math.sin(i * 1.3 + k) * 7] as [number, number]), 'rgba(30,60,110,0.75)', 3.5);
  }
  // Hull: long shallow curve rising to a dragon prow (left) and a curled stern (right).
  const hull: [number, number][] = [];
  for (let i = 0; i <= 32; i++) {
    const t = i / 32;
    hull.push([150 + t * 680, 330 - Math.pow(Math.abs(t - 0.5) * 2, 5) * 120]);
  }
  wob(hull, INK, 7);
  wob(hull.slice(3, 30).map(([x, y]) => [x, y - 46 + Math.pow(Math.abs((x - 490) / 340), 5) * 10] as [number, number]), INK, 5);
  wob([[150, 210], [140, 184], [116, 176], [98, 192], [116, 208], [150, 214]], INK, 6); // dragon head
  wob([[98, 192], [74, 198], [96, 206]], INK, 4); // tongue
  disc(128, 190, 5, INK);
  wob([[830, 210], [856, 172], [846, 146], [822, 152], [832, 176]], INK, 6); // stern curl
  // Shields along the rail, alternating ink and red.
  for (let k = 0; k < 9; k++) {
    const sx = 250 + k * 62;
    ring(sx, 292, 24, 24, k % 2 ? RED : INK, 4.5, 16);
    disc(sx, 292, 5, k % 2 ? RED : INK);
  }
  // Mast, yard and a striped sail.
  wob([[490, 270], [490, 40]], INK, 7);
  wob([[330, 60], [650, 60]], INK, 5);
  const sail: [number, number][] = [[336, 64], [644, 64], [666, 240], [490, 256], [314, 240]];
  g.save();
  g.beginPath();
  g.moveTo(...sail[0]);
  for (const p of sail.slice(1)) g.lineTo(...p);
  g.closePath();
  g.clip();
  g.fillStyle = 'rgba(168,30,24,0.55)';
  for (let k = 0; k < 6; k += 2) g.fillRect(310 + k * 60, 50, 60, 220);
  g.restore();
  wob(sail, INK, 6, true);
  wob([[490, 40], [180, 300]], PENCIL, 2.4); // stays
  wob([[490, 40], [800, 300]], PENCIL, 2.4);
  write("Draugr's Wake", 160, 462, 50, INK, -0.02);
  write('(shelf model)', 540, 460, 34, PENCIL, -0.02, 'normal');

  // To-do list
  write('TO DO', 110, 552, 58, INK);
  wob([[106, 566], [300, 562]], INK, 5);
  const todos: [string, boolean][] = [
    ['paint goblin spears', true],
    ['batteries for clock', false],
    ['session 14 notes!!', false],
    ['fix hum on CRT #3', true],
    ['order green dice', false],
  ];
  todos.forEach(([text, done], i) => {
    const y = 634 + i * 60;
    rect(112, y - 34, 34, 34, INK, 4.5);
    if (done) wob([[116, y - 18], [128, y - 4], [156, y - 50]], RED, 7);
    const w = write(text, 168, y, 44, INK);
    if (done) wob([[164, y - 14], [172 + w, y - 16]], INK, 3.5);
  });
  // Margin notes: a red reminder and a doodled star.
  write('raid fri', 760, 640, 44, RED, -0.3);
  write('8pm!', 800, 690, 44, RED, -0.3);
  wob(Array.from({ length: 11 }, (_, i) => {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const rr = i % 2 ? 16 : 40;
    return [880 + Math.cos(a) * rr, 790 + Math.sin(a) * rr] as [number, number];
  }), INK, 4);
  // Faint coffee ring in the top corner (the mug lives just behind).
  for (let k = 0; k < 3; k++) {
    g.beginPath();
    g.strokeStyle = `rgba(120, 72, 30, ${0.2 - k * 0.05})`;
    g.lineWidth = 8 - k * 2;
    g.arc(940, 70, 74 + k * 3, 0.5, Math.PI * 1.9);
    g.stroke();
  }
  g.restore();

  // Gutter shading and soft page-edge darkening (pixels).
  const gw = 150 * K;
  const gut = g.createLinearGradient(PW - gw / 2, 0, PW + gw / 2, 0);
  gut.addColorStop(0, 'rgba(70,50,30,0)');
  gut.addColorStop(0.42, 'rgba(70,50,30,0.3)');
  gut.addColorStop(0.5, 'rgba(50,34,20,0.5)');
  gut.addColorStop(0.58, 'rgba(70,50,30,0.3)');
  gut.addColorStop(1, 'rgba(70,50,30,0)');
  g.fillStyle = gut;
  g.fillRect(PW - gw / 2, 0, gw, PH);
  g.strokeStyle = 'rgba(110,84,50,0.2)';
  g.lineWidth = 24 * K;
  g.strokeRect(0, 0, c.width, PH);

  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 16;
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
 * Fore-edge of the page block: hairline sheet edges, a few sheets that stand a little proud, and handling grime.
 * Extrude UVs are in metres (y on the caps' v, on the side walls' u), so one strip serves both, rotated.
 */
function pageEdgeTexture(vertical: boolean): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = vertical ? 8 : 256;
  c.height = vertical ? 256 : 8;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e8dec6';
  ctx.fillRect(0, 0, c.width, c.height);
  let s = 5;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 256; i += 2) {
    const a = 0.06 + r() * 0.14;
    ctx.fillStyle = r() > 0.85 ? `rgba(255,252,240,${a + 0.2})` : `rgba(110,86,50,${a})`;
    if (vertical) ctx.fillRect(0, i, 8, 1);
    else ctx.fillRect(i, 0, 1, 8);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  // 256 px covers 9 mm of stack: ~0.07 mm per line pair, close to real 90 gsm sheets at this distance.
  if (vertical) t.repeat.set(1, 1 / 0.009);
  else t.repeat.set(1 / 0.009, 1);
  t.anisotropy = 8;
  return t;
}

/**
 * A big hardback sketchbook lying open: a bold ink dungeon map on the left page, a longship doodle and a to-do list on
 * the right, margin notes, a coffee ring, a page corner curling up, a ribbon bookmark and a pencil in the gutter.
 */
export function sketchbook(): Group {
  const g = new Group();
  const art = pageArt();
  const paper = new MeshStandardMaterial({ map: art, roughness: 0.9, side: DoubleSide });
  const edges = [
    new MeshStandardMaterial({ map: pageEdgeTexture(true), roughness: 0.95 }),
    new MeshStandardMaterial({ map: pageEdgeTexture(false), roughness: 0.95 }),
  ];
  const cloth = new MeshPhysicalMaterial({ color: '#3b2a22', roughness: 0.75, sheen: 0.4, sheenColor: '#7a5a48', sheenRoughness: 0.6 });

  // Hard covers: two boards and the spine, lying flat with a little overhang.
  const boardW = PAGE_W + 0.006;
  const boardD = PAGE_D + 0.01;
  for (const s of [-1, 1]) g.add(mesh(new RoundedBoxGeometry(boardW, COVER_T, boardD, 2, 0.0009), cloth, s * (boardW / 2 + 0.004), COVER_T / 2, 0));
  g.add(mesh(new RoundedBoxGeometry(0.012, COVER_T * 0.8, boardD, 2, 0.0008), cloth, 0, COVER_T * 0.4, 0));

  // Page blocks and the top sheets (the right one curls at its outer corner).
  for (const s of [-1, 1] as const) {
    g.add(mesh(stackGeo(s), edges, s * 0.0015, 0, 0));
    g.add(mesh(sheetGeo(s, s === 1 ? 0.016 : 0.006), paper, s * 0.0015, 0.0002, 0, false));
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

  // Pencil lying in the gutter along the spine, where it hides none of the drawings.
  const p = pencil();
  p.position.set(-0.0125, pageTop(0.0125 / PAGE_W) + 0.0036, 0.008);
  p.rotation.y = Math.PI / 2 + 0.03;
  g.add(p);

  g.name = 'sketchbook';
  return g;
}
