import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, ExtrudeGeometry, IcosahedronGeometry, Matrix4, Path,
  Quaternion, Shape, SphereGeometry, TorusGeometry, Vector2, Vector3,
} from 'three';
import { GABLE_FRAC } from './facades';

/** Water surface and street level (world y, metres). The room floor is at 0. */
export const WATER_Y = -4.4;
export const QUAY_Y = -3.0;

/** Plain surfaces use negative cells: -1 flat, -2 mottled brick/stone, -3 foliage. */
export const CELL_PLAIN = -1;
export const CELL_MOTTLED = -2;
export const CELL_LEAF = -3;

export function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

const NO_FACING = new Vector3();

/** Per-vertex attributes for the city shader: atlas cell, facade size, base tone, facade normal. */
export function tag(geo: BufferGeometry, cell: number, w: number, h: number, tone: Color, facing = NO_FACING): BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (geo !== g) geo.dispose();
  if (g.attributes.uv === undefined) g.setAttribute('uv', new BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  const n = g.attributes.position.count;
  const cellA = new Float32Array(n).fill(cell);
  const size = new Float32Array(n * 2);
  const toneA = new Float32Array(n * 3);
  const faceA = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    size[i * 2] = w; size[i * 2 + 1] = h;
    toneA[i * 3] = tone.r; toneA[i * 3 + 1] = tone.g; toneA[i * 3 + 2] = tone.b;
    faceA[i * 3] = facing.x; faceA[i * 3 + 1] = facing.y; faceA[i * 3 + 2] = facing.z;
  }
  g.setAttribute('aCell', new BufferAttribute(cellA, 1));
  g.setAttribute('aSize', new BufferAttribute(size, 2));
  g.setAttribute('aTone', new BufferAttribute(toneA, 3));
  g.setAttribute('aFacing', new BufferAttribute(faceA, 3));
  return g;
}

export function plain(geo: BufferGeometry, tone: Color, m: Matrix4, cell = CELL_PLAIN): BufferGeometry {
  geo.applyMatrix4(m);
  return tag(geo, cell, 1, 1, tone);
}

/** A box spanning two corners (world-aligned). */
export function slab(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, tone: Color, cell = CELL_PLAIN): BufferGeometry {
  const g = new BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
  return plain(g, tone, new Matrix4().makeTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), cell);
}

/** Thin box from a to b (a "tube" for frames, railings, branches). */
export function strut(a: Vector3, b: Vector3, t: number, tone: Color, round = false): BufferGeometry {
  const len = a.distanceTo(b);
  const g = round ? new CylinderGeometry(t * 0.5, t * 0.5, len, 5, 1, true) : new BoxGeometry(t, len, t);
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return plain(g, tone, new Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new Vector3(1, 1, 1)));
}

// ---------------------------------------------------------------------------------------------
// Gables (shape units = metres, origin bottom-left, width w, total height h)

export type GableKind = 'step' | 'bell' | 'neck' | 'spout' | 'cornice';

export function gableShape(kind: GableKind, w: number, h: number): Shape {
  const s = new Shape();
  const body = h * (1 - GABLE_FRAC);
  s.moveTo(0, 0);
  s.lineTo(w, 0);
  s.lineTo(w, body);
  switch (kind) {
    case 'step': {
      const steps = 4;
      const sw = w / (2 * steps + 1);
      const sh = (h - body) / steps;
      let x = w;
      let y = body;
      for (let i = 0; i < steps; i++) { x -= sw; s.lineTo(x, y); y += sh; s.lineTo(x, y); }
      x -= sw; s.lineTo(x, y);
      for (let i = 0; i < steps; i++) { y -= sh; s.lineTo(x, y); x -= sw; s.lineTo(x, y); }
      break;
    }
    case 'bell': {
      const nw = w * 0.42;
      s.bezierCurveTo(w, body + (h - body) * 0.5, (w + nw) / 2 + 0.2, body + (h - body) * 0.35, (w + nw) / 2, h * 0.94);
      s.quadraticCurveTo(w / 2, h * 1.02, (w - nw) / 2, h * 0.94);
      s.bezierCurveTo((w - nw) / 2 - 0.2, body + (h - body) * 0.35, 0, body + (h - body) * 0.5, 0, body);
      break;
    }
    case 'neck': {
      const nw = w * 0.4;
      const sh = body + (h - body) * 0.3;
      s.quadraticCurveTo(w * 0.86, sh, (w + nw) / 2, sh);
      s.lineTo((w + nw) / 2, h * 0.94);
      s.quadraticCurveTo(w / 2, h * 1.03, (w - nw) / 2, h * 0.94);
      s.lineTo((w - nw) / 2, sh);
      s.quadraticCurveTo(w * 0.14, sh, 0, body);
      break;
    }
    case 'spout': {
      s.lineTo(w * 0.66, h * 0.93);
      s.lineTo(w * 0.6, h * 0.93);
      s.lineTo(w * 0.6, h);
      s.lineTo(w * 0.4, h);
      s.lineTo(w * 0.4, h * 0.93);
      s.lineTo(w * 0.34, h * 0.93);
      s.lineTo(0, body);
      break;
    }
    case 'cornice': {
      // Flat, wide lijstgevel: a heavy white cornice with a small raised centre.
      s.lineTo(w + 0.3, body);
      s.lineTo(w + 0.3, body + 0.7);
      s.lineTo(w * 0.68, body + 0.7);
      s.quadraticCurveTo(w * 0.5, h * 0.98, w * 0.32, body + 0.7);
      s.lineTo(-0.3, body + 0.7);
      s.lineTo(-0.3, body);
      s.lineTo(0, body);
      break;
    }
  }
  s.closePath();
  return s;
}

/**
 * White sandstone edging that outlines a gable: the gable outline inflated by `e` and clipped to
 * the gable zone, so house side walls never get white strips.
 */
export function gableTrimShape(kind: GableKind, w: number, h: number, e: number): Shape {
  const pts = gableShape(kind, w + 2 * e, h + e).getPoints(6);
  const cut = h * (1 - GABLE_FRAC) - 0.15;
  const kept = pts.filter((p) => p.y > cut + e * 0.5).map((p) => new Vector2(p.x - e, p.y));
  const s = new Shape();
  s.moveTo(w + e, cut);
  for (const p of kept) s.lineTo(p.x, p.y);
  s.lineTo(-e, cut);
  s.closePath();
  return s;
}

// ---------------------------------------------------------------------------------------------
// Humped brick bridge (side view in the local x-y plane, extruded along z)

export interface BridgeSpec {
  cx: number;
  /** z of the face toward the main canal */
  zFront: number;
  width: number;
  halfLen: number;
  hump: number;
}

export function bridgeDeckY(b: BridgeSpec, lx: number): number {
  const t = Math.min(1, Math.abs(lx) / b.halfLen);
  return QUAY_Y + b.hump * 0.5 * (1 + Math.cos(Math.PI * t));
}

function archPath(cx: number, halfW: number, spring: number, rise: number, bottom: number, seg = 18): Vector2[] {
  const pts = [new Vector2(cx - halfW, bottom), new Vector2(cx + halfW, bottom)];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI;
    pts.push(new Vector2(cx + Math.cos(a) * halfW, spring + Math.sin(a) * rise));
  }
  return pts;
}

export function bridgeParts(b: BridgeSpec, brick: Color, stone: Color): BufferGeometry[] {
  const parts: BufferGeometry[] = [];
  const L = b.halfLen;
  const arches = [
    { cx: 0, hw: 2.7, rise: 2.05 },
    { cx: -3.85, hw: 0.55, rise: 0.95 },
    { cx: 3.85, hw: 0.55, rise: 0.95 },
  ];
  const spring = WATER_Y + 0.15;

  // Body with arch openings
  const body = new Shape();
  body.moveTo(-L, WATER_Y - 1.2);
  body.lineTo(L, WATER_Y - 1.2);
  for (let i = 0; i <= 28; i++) {
    const lx = L - (2 * L * i) / 28;
    body.lineTo(lx, bridgeDeckY(b, lx));
  }
  body.closePath();
  for (const a of arches) body.holes.push(new Path(archPath(a.cx, a.hw, spring, a.rise, WATER_Y - 0.8)));
  const bodyGeo = new ExtrudeGeometry(body, { depth: b.width, bevelEnabled: false, curveSegments: 4 });
  bodyGeo.translate(b.cx, 0, b.zFront - b.width);
  parts.push(tag(bodyGeo, CELL_MOTTLED, 1, 1, brick));

  // White stone arch rings on the canal face, with keystones
  for (const a of arches) {
    const ring = new Shape();
    const seg = 18;
    const t = a.hw > 1 ? 0.42 : 0.22;
    for (let i = 0; i <= seg; i++) {
      const ang = (i / seg) * Math.PI;
      const p = new Vector2(a.cx + Math.cos(ang) * (a.hw + t), spring + Math.sin(ang) * (a.rise + t));
      if (i === 0) ring.moveTo(p.x, p.y); else ring.lineTo(p.x, p.y);
    }
    for (let i = seg; i >= 0; i--) {
      const ang = (i / seg) * Math.PI;
      ring.lineTo(a.cx + Math.cos(ang) * a.hw, spring + Math.sin(ang) * a.rise);
    }
    ring.closePath();
    const rg = new ExtrudeGeometry(ring, { depth: 0.14, bevelEnabled: false });
    rg.translate(b.cx, 0, b.zFront - 0.04);
    parts.push(tag(rg, CELL_PLAIN, 1, 1, stone));
  }

  // Parapets (front and back) with white coping
  const parapet = (y0: number, y1: number, ext: number) => {
    const s = new Shape();
    const n = 28;
    for (let i = 0; i <= n; i++) {
      const lx = -L - ext + ((2 * (L + ext)) * i) / n;
      const y = bridgeDeckY(b, lx) + y0;
      if (i === 0) s.moveTo(lx, y); else s.lineTo(lx, y);
    }
    for (let i = n; i >= 0; i--) {
      const lx = -L - ext + ((2 * (L + ext)) * i) / n;
      s.lineTo(lx, bridgeDeckY(b, lx) + y1);
    }
    s.closePath();
    return s;
  };
  const wall = parapet(-0.2, 0.85, 0.3);
  const cap = parapet(0.85, 0.98, 0.35);
  for (const z of [b.zFront, b.zFront - b.width + 0.38]) {
    const wg = new ExtrudeGeometry(wall, { depth: 0.38, bevelEnabled: false });
    wg.translate(b.cx, 0, z - 0.38);
    parts.push(tag(wg, CELL_MOTTLED, 1, 1, brick));
    const cg = new ExtrudeGeometry(cap, { depth: 0.5, bevelEnabled: false });
    cg.translate(b.cx, 0, z - 0.44);
    parts.push(tag(cg, CELL_PLAIN, 1, 1, stone));
  }
  // Cornice band just under the parapet
  const band = parapet(-0.45, -0.25, 0.1);
  const bg = new ExtrudeGeometry(band, { depth: 0.12, bevelEnabled: false });
  bg.translate(b.cx, 0, b.zFront - 0.02);
  parts.push(tag(bg, CELL_PLAIN, 1, 1, stone));
  return parts;
}

/**
 * Amsterdam outlines its bridges in small warm bulbs: a row round each arch ring on the canal face and along the
 * parapet coping, ~0.5 m apart. Returns the bulb centres (world space) for the glow points.
 */
export function bridgeBulbs(b: BridgeSpec): Vector3[] {
  const out: Vector3[] = [];
  const spring = WATER_Y + 0.15;
  const zf = b.zFront + 0.13;
  for (const a of [{ cx: 0, hw: 2.7, rise: 2.05, t: 0.42 }, { cx: -3.85, hw: 0.55, rise: 0.95, t: 0.22 }, { cx: 3.85, hw: 0.55, rise: 0.95, t: 0.22 }]) {
    const rx = a.hw + a.t * 0.5;
    const ry = a.rise + a.t * 0.5;
    const n = Math.max(5, Math.round((Math.PI * (rx + ry)) / 2 / 0.5));
    for (let i = 0; i <= n; i++) {
      const ang = (i / n) * Math.PI;
      out.push(new Vector3(b.cx + a.cx + Math.cos(ang) * rx, spring + Math.sin(ang) * ry, zf));
    }
  }
  const L = b.halfLen + 0.3;
  for (let lx = -L; lx <= L + 1e-3; lx += 0.5) out.push(new Vector3(b.cx + lx, bridgeDeckY(b, lx) + 1.0, b.zFront + 0.08));
  return out;
}

// ---------------------------------------------------------------------------------------------
// Street furniture

const IRON = new Color('#141516');

/** Cast-iron canal lamp post; returns geometry plus the lantern centre (for the glow mesh). */
export function lampPost(x: number, y: number, z: number, height = 4.2): { parts: BufferGeometry[]; lantern: Vector3 } {
  const parts: BufferGeometry[] = [];
  const t = new Matrix4();
  parts.push(plain(new CylinderGeometry(0.16, 0.2, 0.7, 8), IRON, t.makeTranslation(x, y + 0.35, z)));
  parts.push(plain(new CylinderGeometry(0.11, 0.11, 0.12, 8), IRON, t.makeTranslation(x, y + 0.76, z)));
  parts.push(plain(new CylinderGeometry(0.055, 0.075, height - 0.7, 6), IRON, t.makeTranslation(x, y + 0.7 + (height - 0.7) / 2, z)));
  // lantern cage: base, roof cone and finial
  parts.push(plain(new CylinderGeometry(0.2, 0.12, 0.12, 6), IRON, t.makeTranslation(x, y + height + 0.02, z)));
  parts.push(plain(new CylinderGeometry(0.04, 0.3, 0.3, 6), IRON, t.makeTranslation(x, y + height + 0.72, z)));
  parts.push(plain(new SphereGeometry(0.06, 5, 4), IRON, t.makeTranslation(x, y + height + 0.92, z)));
  return { parts, lantern: new Vector3(x, y + height + 0.33, z) };
}

/** A Dutch city bike (omafiets) in local space: length along x, wheels on the ground at y=0. */
export function bikeGeometry(tone: Color): BufferGeometry[] {
  const parts: BufferGeometry[] = [];
  const tyre = new Color('#0e0e0e');
  for (const wx of [-0.53, 0.53]) {
    parts.push(plain(new TorusGeometry(0.33, 0.03, 3, 14), tyre, new Matrix4().makeTranslation(wx, 0.34, 0)));
  }
  const P = (x: number, y: number) => new Vector3(x, y, 0);
  const rear = P(-0.53, 0.34), front = P(0.53, 0.34), bb = P(-0.06, 0.3);
  const seat = P(-0.22, 0.86), head = P(0.36, 0.92), headLow = P(0.4, 0.72);
  for (const [a, b] of [[rear, bb], [rear, seat], [bb, seat], [bb, headLow], [P(-0.17, 0.7), P(0.38, 0.8)], [headLow, front], [headLow, head]] as const) {
    parts.push(strut(a, b, 0.045, tone));
  }
  parts.push(slab(-0.32, -0.12, 0.88, 0.94, -0.07, 0.07, new Color('#1a120c')));
  parts.push(strut(P(0.3, 1.0).setZ(-0.28), P(0.3, 1.0).setZ(0.28), 0.03, IRON));
  parts.push(strut(head, P(0.3, 1.0), 0.035, IRON));
  // rear rack + chain guard
  parts.push(slab(-0.78, -0.3, 0.7, 0.73, -0.1, 0.1, IRON));
  parts.push(slab(-0.55, 0.0, 0.26, 0.36, 0.04, 0.07, tone));
  return parts;
}

/** Bare-ish autumn elm: trunk, main limbs and a sparse canopy of leaf clumps. */
export function elm(x: number, y: number, z: number, r: () => number, scale = 1): BufferGeometry[] {
  const parts: BufferGeometry[] = [];
  const bark = new Color('#1f1a16');
  const leafTones = ['#8a6a24', '#a77d2c', '#6c5a26', '#5c5f2a', '#80481f', '#9b8a3a'].map((c) => new Color(c));
  const trunkH = 5.2 * scale;
  const base = new Vector3(x, y, z);
  const top = new Vector3(x + (r() - 0.5) * 0.6, y + trunkH, z + (r() - 0.5) * 0.6);
  parts.push(plain(new CylinderGeometry(0.22 * scale, 0.34 * scale, trunkH, 7), bark,
    new Matrix4().compose(base.clone().add(top).multiplyScalar(0.5), new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), top.clone().sub(base).normalize()), new Vector3(1, 1, 1))));
  const limbEnds: Vector3[] = [];
  const limbs = 5;
  for (let i = 0; i < limbs; i++) {
    const ang = (i / limbs) * Math.PI * 2 + r() * 0.8;
    const out = (2.2 + r() * 1.4) * scale;
    const end = top.clone().add(new Vector3(Math.cos(ang) * out, (3 + r() * 2.2) * scale, Math.sin(ang) * out * 0.7));
    parts.push(strut(top, end, 0.2 * scale, bark, true));
    // a twig fork from each limb
    const mid = top.clone().lerp(end, 0.6);
    const twig = end.clone().add(new Vector3((r() - 0.5) * 2.4, 1.2 + r(), (r() - 0.5) * 1.2).multiplyScalar(scale));
    parts.push(strut(mid, twig, 0.09 * scale, bark, true));
    limbEnds.push(end, twig);
  }
  // Leaf clumps around the limb ends (sparse: November)
  const blob = new IcosahedronGeometry(1, 1);
  for (const e of limbEnds) {
    const n = 3 + Math.floor(r() * 3);
    for (let k = 0; k < n; k++) {
      const s = (0.55 + r() * 0.7) * scale;
      const p = e.clone().add(new Vector3((r() - 0.5) * 2.2, (r() - 0.3) * 1.6, (r() - 0.5) * 1.8).multiplyScalar(scale));
      const m = new Matrix4().compose(p, new Quaternion().setFromAxisAngle(new Vector3(r(), r(), r()).normalize(), r() * 3), new Vector3(s * (1 + r() * 0.4), s * 0.75, s));
      parts.push(plain(blob.clone(), leafTones[Math.floor(r() * leafTones.length)], m, CELL_LEAF));
    }
  }
  blob.dispose();
  return parts;
}
