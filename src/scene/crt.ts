import {
  AdditiveBlending, BoxGeometry, CanvasTexture, CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshBasicMaterial,
  Matrix4, MeshPhysicalMaterial, MeshStandardMaterial, NoColorSpace, PlaneGeometry, SRGBColorSpace, Shape, TorusGeometry, Vector2,
  Vector3, type BufferGeometry,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { crtDims, type CrtModel, type CrtVariant } from './layout';
import { palette } from './palette';
import { crtInternals, grapeCase, translucentCaseMesh } from './crtInternals';
import { stickerBomb, type FaceRect, type StickerFace } from './crtStickers';
import { rabbitEars, vuMeter, whipAntenna } from './crtAddons';
import { buttonBank, keySwitch, lampRow, ledDigits, screws, toggleBank, type Greeble } from './crtGreebles';

const BASE: Record<CrtVariant, { color: string; rough: number; coat: number }> = {
  beige: { color: palette.crtBeige, rough: 0.5, coat: 0.12 },
  putty: { color: palette.crtPutty, rough: 0.55, coat: 0.1 },
  grey: { color: palette.crtGrey, rough: 0.44, coat: 0.18 },
  slate: { color: palette.crtSlate, rough: 0.46, coat: 0.18 },
  violet: { color: palette.crtViolet, rough: 0.32, coat: 1 },
  black: { color: '#1b1a1d', rough: 0.36, coat: 0.35 },
};

// ---------------------------------------------------------------------------------------------
// Case weathering. Every tube gets its own seeded texture atlas (albedo + roughness + normal):
// the shell and housing UVs are remapped so each box face owns a rectangle of the atlas, and
// each face is painted in its own metres (front face: x right, y down from the top edge), so
// wear lands where it would on a real set: yellowed tops, grime in seams and vents, chipped
// corners, scuffs, scratches, greasy fingerprints by the knobs, sticker residue and a crack.

type Rand = () => number;
function mulberry(seed: number): Rand {
  let a = (Math.imul(seed + 1, 2654435761) >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ATLAS = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 512 : 1024;
const PAD = 3;
interface Rect { x: number; y: number; w: number; h: number }
/** Atlas layout in 1024-px units. */
const AT = {
  front: { x: 0, y: 0, w: 600, h: 600 },
  shellR: { x: 608, y: 0, w: 104, h: 600 },
  shellL: { x: 720, y: 0, w: 104, h: 600 },
  housR: { x: 832, y: 0, w: 192, h: 296 },
  housL: { x: 832, y: 304, w: 192, h: 296 },
  shellTop: { x: 0, y: 608, w: 600, h: 104 },
  housTop: { x: 0, y: 720, w: 600, h: 296 },
  misc: { x: 608, y: 608, w: 416, h: 416 },
} satisfies Record<string, Rect>;

/** Box faces come in BoxGeometry order (+x, −x, +y, −y, +z, −z), equal vertex counts each. */
function remapUv(geo: BufferGeometry, rects: Rect[]): void {
  const uv = geo.attributes.uv;
  const per = uv.count / 6;
  for (let i = 0; i < uv.count; i++) {
    const r = rects[Math.floor(i / per)];
    const u = uv.getX(i);
    const v = uv.getY(i);
    uv.setXY(i, (r.x + PAD + u * (r.w - 2 * PAD)) / 1024, 1 - (r.y + PAD + (1 - v) * (r.h - 2 * PAD)) / 1024);
  }
  uv.needsUpdate = true;
}

interface WearLook { yellow: number; fade: number; dark: boolean; grain: number }
const LOOK: Record<CrtVariant, WearLook> = {
  beige: { yellow: 1.3, fade: 0, dark: false, grain: 1 },
  putty: { yellow: 1.0, fade: 0, dark: false, grain: 1 },
  grey: { yellow: 0.12, fade: 0.55, dark: true, grain: 0.9 },
  slate: { yellow: 0, fade: 0.6, dark: true, grain: 0.8 },
  violet: { yellow: 0, fade: 0.35, dark: true, grain: 0.25 },
  black: { yellow: 0, fade: 0.75, dark: true, grain: 0.7 },
};

/** Three layers painted in lockstep, plus a dust layer composited at the end. */
interface Painter { a: Ctx; h: Ctx; r: Ctx; d: Ctx; rnd: Rand; look: WearLook; base: string; rough: number }
type Ctx = CanvasRenderingContext2D;

function canvas2d(size: number): Ctx {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c.getContext('2d', { willReadFrequently: true })!;
}

/** Runs fn with every layer clipped to the face rect and transformed to face metres. */
function onFace(p: Painter, rect: Rect, fw: number, fh: number, fn: () => void): void {
  const k = ATLAS / 1024;
  const px = (rect.x + PAD) * k;
  const py = (rect.y + PAD) * k;
  const pw = (rect.w - 2 * PAD) * k;
  const ph = (rect.h - 2 * PAD) * k;
  for (const c of [p.a, p.h, p.r, p.d]) {
    c.save();
    c.beginPath();
    c.rect(px - PAD * k, py - PAD * k, pw + 2 * PAD * k, ph + 2 * PAD * k);
    c.clip();
    c.setTransform(pw / fw, 0, 0, ph / fh, px, py);
  }
  fn();
  for (const c of [p.a, p.h, p.r, p.d]) c.restore();
}

function blot(c: Ctx, x: number, y: number, rad: number, color: string, op: GlobalCompositeOperation = 'source-over'): void {
  const g = c.createRadialGradient(x, y, 0, x, y, rad);
  g.addColorStop(0, color);
  g.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'));
  c.globalCompositeOperation = op;
  c.fillStyle = g;
  c.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  c.globalCompositeOperation = 'source-over';
}

/** Darkening band along one edge of the face (multiply). */
function edgeBand(c: Ctx, fw: number, fh: number, edge: 'top' | 'bottom' | 'left' | 'right', w: number, color: string): void {
  const [x0, y0, x1, y1] = edge === 'top' ? [0, 0, 0, w] : edge === 'bottom' ? [0, fh, 0, fh - w] : edge === 'left' ? [0, 0, w, 0] : [fw, 0, fw - w, 0];
  const g = c.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, color);
  g.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'));
  c.globalCompositeOperation = 'multiply';
  c.fillStyle = g;
  c.fillRect(0, 0, fw, fh);
  c.globalCompositeOperation = 'source-over';
}

function jaggedPoly(c: Ctx, rnd: Rand, x: number, y: number, rx: number, ry: number, n = 8): void {
  c.beginPath();
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rnd() * 0.5;
    const s = 0.55 + rnd() * 0.6;
    const px = x + Math.cos(a) * rx * s;
    const py = y + Math.sin(a) * ry * s;
    if (i) c.lineTo(px, py);
    else c.moveTo(px, py);
  }
  c.closePath();
}

/** Yellowing / UV fade, edge grime and drips: the base wear every face gets. */
function weatherFace(p: Painter, fw: number, fh: number, o: { top?: boolean; seam?: 'top' | 'bottom' | 'left' | 'right'; exposure?: number; drips?: boolean }): void {
  const { a, r, rnd, look } = p;
  const exp = o.exposure ?? 1;
  if (look.yellow > 0) {
    // UV-aged ABS: brown-yellow, strongest on top faces and the top of vertical faces, blotchy.
    const y = look.yellow * exp;
    a.globalCompositeOperation = 'multiply';
    if (o.top) {
      a.fillStyle = `rgba(236,196,120,${0.55 * y})`;
      a.fillRect(0, 0, fw, fh);
    } else {
      const g = a.createLinearGradient(0, 0, 0, fh);
      g.addColorStop(0, `rgba(236,198,124,${0.42 * y})`);
      g.addColorStop(0.5, `rgba(240,208,140,${0.24 * y})`);
      g.addColorStop(1, `rgba(244,216,156,${0.14 * y})`);
      a.fillStyle = g;
      a.fillRect(0, 0, fw, fh);
    }
    a.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 10; i++) {
      blot(a, rnd() * fw, rnd() * fh, (0.02 + rnd() * 0.07), `rgba(205,150,70,${0.12 * y})`, 'multiply');
    }
  }
  if (look.fade > 0) {
    // Dark plastics chalk and fade where the light hits them.
    const f = look.fade * exp * (o.top ? 1 : 0.35);
    a.globalCompositeOperation = 'screen';
    a.fillStyle = `rgba(118,112,104,${0.32 * f})`;
    a.fillRect(0, 0, fw, fh);
    a.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 8; i++) blot(a, rnd() * fw, rnd() * fh, 0.02 + rnd() * 0.06, `rgba(150,145,138,${0.16 * f})`, 'screen');
    r.fillStyle = `rgba(255,255,255,${0.12 * f})`;
    r.fillRect(0, 0, fw, fh);
  }
  // Grime: every edge a little, the bottom more, the seam to the next part most.
  const dirt = look.dark ? 'rgba(34,26,18,A)' : 'rgba(92,68,40,A)';
  const dc = (al: number) => dirt.replace('A', String(al));
  for (const e of ['top', 'bottom', 'left', 'right'] as const) edgeBand(a, fw, fh, e, 0.01, dc(0.6));
  if (!o.top) edgeBand(a, fw, fh, 'bottom', 0.028, dc(0.55));
  // Grubby, uneven patches so the grime doesn't read as a clean vignette.
  for (let i = 0; i < 6; i++) {
    const t = rnd();
    const x = t < 0.5 ? rnd() * fw : (rnd() < 0.5 ? 0 : fw);
    const y = t < 0.5 ? (rnd() < 0.5 ? 0 : fh) : rnd() * fh;
    blot(a, x, y, 0.01 + rnd() * 0.025, dc(0.35), 'multiply');
  }
  if (o.seam) {
    edgeBand(a, fw, fh, o.seam, 0.012, dc(0.75));
    edgeBand(r, fw, fh, o.seam, 0.01, 'rgba(255,255,255,0.4)');
  }
  if (o.drips) {
    // Old drips and run-off streaks down vertical faces.
    for (let i = 0, n = 2 + Math.floor(rnd() * 5); i < n; i++) {
      const x = rnd() * fw;
      const y0 = rnd() * fh * 0.4;
      const len = 0.03 + rnd() * 0.12;
      const g = a.createLinearGradient(0, y0, 0, y0 + len);
      g.addColorStop(0, dc(0.22));
      g.addColorStop(1, dc(0));
      a.globalCompositeOperation = 'multiply';
      a.fillStyle = g;
      a.fillRect(x, y0, 0.0012 + rnd() * 0.003, len);
      a.globalCompositeOperation = 'source-over';
    }
  }
}

/** Clusters of short parallel scuff strokes. */
function scuffs(p: Painter, fw: number, fh: number, clusters: number, area?: [number, number, number, number]): void {
  const { a, r, h, rnd, look } = p;
  const [ax, ay, aw, ah] = area ?? [0, 0, fw, fh];
  for (let c = 0; c < clusters; c++) {
    const cx = ax + rnd() * aw;
    const cy = ay + rnd() * ah;
    const ang = rnd() * Math.PI;
    const n = 6 + Math.floor(rnd() * 22);
    const spread = 0.006 + rnd() * 0.018;
    for (let i = 0; i < n; i++) {
      const x = cx + (rnd() - 0.5) * spread * 2;
      const y = cy + (rnd() - 0.5) * spread;
      const len = 0.003 + rnd() * 0.012;
      const aa = ang + (rnd() - 0.5) * 0.35;
      const dx = Math.cos(aa) * len;
      const dy = Math.sin(aa) * len;
      a.strokeStyle = look.dark ? `rgba(235,228,215,${0.1 + rnd() * 0.16})` : `rgba(80,66,50,${0.1 + rnd() * 0.16})`;
      a.lineWidth = 0.0003 + rnd() * 0.0008;
      a.beginPath();
      a.moveTo(x, y);
      a.lineTo(x + dx, y + dy);
      a.stroke();
      r.strokeStyle = `rgba(255,255,255,${0.12 + rnd() * 0.15})`;
      r.lineWidth = a.lineWidth * 1.6;
      r.beginPath();
      r.moveTo(x, y);
      r.lineTo(x + dx, y + dy);
      r.stroke();
      h.strokeStyle = 'rgba(0,0,0,0.12)';
      h.lineWidth = a.lineWidth;
      h.beginPath();
      h.moveTo(x, y);
      h.lineTo(x + dx, y + dy);
      h.stroke();
    }
  }
}

/** Long fine scratches: grooves in the height map, dirt or stress-whitening in the albedo. */
function scratches(p: Painter, fw: number, fh: number, n: number): void {
  const { a, r, h, rnd, look } = p;
  for (let i = 0; i < n; i++) {
    const x = rnd() * fw;
    const y = rnd() * fh;
    const ang = rnd() * Math.PI * 2;
    const len = 0.02 + rnd() * 0.1;
    const x2 = x + Math.cos(ang) * len;
    const y2 = y + Math.sin(ang) * len;
    const mx = (x + x2) / 2 + (rnd() - 0.5) * len * 0.3;
    const my = (y + y2) / 2 + (rnd() - 0.5) * len * 0.3;
    const w = 0.0003 + rnd() * 0.0005;
    const path = (c: Ctx) => { c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(mx, my, x2, y2); c.stroke(); };
    a.strokeStyle = look.dark ? `rgba(220,214,204,${0.22 + rnd() * 0.2})` : `rgba(70,56,40,${0.22 + rnd() * 0.2})`;
    a.lineWidth = w;
    path(a);
    h.strokeStyle = 'rgba(0,0,0,0.55)';
    h.lineWidth = w;
    path(h);
    r.strokeStyle = 'rgba(255,255,255,0.35)';
    r.lineWidth = w * 1.5;
    path(r);
  }
}

/** A chip knocked out of an edge or corner: dented, rough, lighter (stress-whitened) or dirt-filled. */
function chip(p: Painter, x: number, y: number, size: number): void {
  const { a, r, h, rnd, look } = p;
  const rx = size * (0.6 + rnd() * 0.6);
  const ry = size * (0.5 + rnd() * 0.5);
  const seed = rnd();
  const draw = (c: Ctx, fill: string) => {
    const keep = mulberry(Math.floor(seed * 1e6));
    jaggedPoly(c, keep, x, y, rx, ry, 9);
    c.fillStyle = fill;
    c.fill();
  };
  draw(a, look.dark ? 'rgba(150,146,140,0.75)' : 'rgba(255,248,232,0.55)');
  a.save();
  a.translate(x, y);
  a.scale(0.6, 0.6);
  a.translate(-x, -y);
  draw(a, look.dark ? 'rgba(95,90,86,0.6)' : 'rgba(120,100,74,0.5)');
  a.restore();
  draw(h, 'rgba(0,0,0,0.7)');
  draw(r, 'rgba(235,235,235,0.85)');
}

/** Chips along the face perimeter, biased toward the corners. */
function edgeChips(p: Painter, fw: number, fh: number, n: number, sizeMul = 1): void {
  const { rnd } = p;
  for (let i = 0; i < n; i++) {
    let x: number;
    let y: number;
    const inset = rnd() * 0.0025;
    if (rnd() < 0.45) {
      // a corner
      x = rnd() < 0.5 ? inset + rnd() * 0.012 : fw - inset - rnd() * 0.012;
      y = rnd() < 0.5 ? inset + rnd() * 0.012 : fh - inset - rnd() * 0.012;
    } else {
      const side = Math.floor(rnd() * 4);
      x = side < 2 ? rnd() * fw : side === 2 ? inset : fw - inset;
      y = side >= 2 ? rnd() * fh : side === 0 ? inset : fh - inset;
    }
    chip(p, x, y, (0.0012 + rnd() * 0.0028) * sizeMul);
  }
}

/** Greasy halo plus a few oval fingerprints around a knob or button. */
function fingerprints(p: Painter, x: number, y: number, rad: number): void {
  const { a, r, rnd } = p;
  blot(a, x, y, rad + 0.022, 'rgba(150,132,110,0.32)', 'multiply');
  blot(r, x, y, rad + 0.02, 'rgba(0,0,0,0.3)');
  for (let i = 0, n = 2 + Math.floor(rnd() * 3); i < n; i++) {
    const ang = rnd() * Math.PI * 2;
    const dist = rad + 0.006 + rnd() * 0.014;
    const fx = x + Math.cos(ang) * dist;
    const fy = y + Math.sin(ang) * dist;
    const rot = ang + Math.PI / 2 + (rnd() - 0.5) * 0.8;
    for (const [c, col] of [[a, 'rgba(110,96,80,0.16)'], [r, 'rgba(0,0,0,0.28)']] as const) {
      c.save();
      c.translate(fx, fy);
      c.rotate(rot);
      c.strokeStyle = col;
      c.lineWidth = 0.00028;
      for (let k = 1; k <= 7; k++) {
        c.beginPath();
        c.ellipse(0, 0, k * 0.00045, k * 0.0006, 0, rnd() * 0.6, Math.PI * 2 - rnd() * 0.6);
        c.stroke();
      }
      c.fillStyle = col.replace(/[\d.]+\)$/, '0.08)');
      c.beginPath();
      c.ellipse(0, 0, 0.0034, 0.0045, 0, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }
  }
}

/** Where a sticker was peeled off: a clean ghost (protected from UV), gummy rim, paper shreds. */
function stickerResidue(p: Painter, x: number, y: number, w: number, hgt: number, rot: number): void {
  const { a, r, h, rnd, base, look } = p;
  for (const c of [a, r, h]) {
    c.save();
    c.translate(x, y);
    c.rotate(rot);
  }
  // Ghost: the plastic under the sticker never yellowed / faded.
  a.globalAlpha = look.dark ? 0.55 : 0.7;
  a.fillStyle = base;
  a.beginPath();
  a.roundRect(-w / 2, -hgt / 2, w, hgt, 0.002);
  a.fill();
  a.globalAlpha = 1;
  r.fillStyle = 'rgba(0,0,0,0.12)';
  r.fillRect(-w / 2, -hgt / 2, w, hgt);
  // Gum: patchy brown film, heavier at the rim, with dirt stuck in it.
  for (let i = 0; i < 40; i++) {
    const t = rnd();
    const onRim = rnd() < 0.7;
    const gx = onRim ? (t < 0.5 ? (rnd() - 0.5) * w : (rnd() < 0.5 ? -1 : 1) * w / 2) : (rnd() - 0.5) * w;
    const gy = onRim ? (t < 0.5 ? (rnd() < 0.5 ? -1 : 1) * hgt / 2 : (rnd() - 0.5) * hgt) : (rnd() - 0.5) * hgt;
    jaggedPoly(a, rnd, gx, gy, 0.001 + rnd() * 0.004, 0.001 + rnd() * 0.003, 7);
    a.fillStyle = `rgba(150,112,58,${0.22 + rnd() * 0.25})`;
    a.fill();
    jaggedPoly(r, rnd, gx, gy, 0.002 + rnd() * 0.004, 0.002 + rnd() * 0.003, 7);
    r.fillStyle = 'rgba(255,255,255,0.35)';
    r.fill();
  }
  for (let i = 0; i < 120; i++) {
    a.fillStyle = `rgba(40,30,20,${0.3 + rnd() * 0.4})`;
    const s = 0.0002 + rnd() * 0.0005;
    a.fillRect((rnd() - 0.5) * w, (rnd() - 0.5) * hgt, s, s);
  }
  // Paper shreds still stuck along one edge.
  const edgeY = (rnd() < 0.5 ? -1 : 1) * hgt * 0.38;
  for (let i = 0, n = 2 + Math.floor(rnd() * 4); i < n; i++) {
    const sx = (rnd() - 0.5) * w * 0.9;
    const sy = edgeY + (rnd() - 0.5) * hgt * 0.3;
    const rx = 0.002 + rnd() * 0.006;
    const ry = 0.0015 + rnd() * 0.004;
    const k = rnd();
    const shape = (c: Ctx) => jaggedPoly(c, mulberry(Math.floor(k * 1e6)), sx, sy, rx, ry, 8);
    shape(a);
    a.fillStyle = k < 0.3 ? 'rgba(214,72,52,0.85)' : 'rgba(234,226,206,0.9)';
    a.fill();
    shape(h);
    h.fillStyle = 'rgba(255,255,255,0.45)';
    h.fill();
    shape(r);
    r.fillStyle = 'rgba(240,240,240,0.9)';
    r.fill();
  }
  for (const c of [a, r, h]) c.restore();
}

/** A jagged crack: dark line in a whitened stress halo, grooved in the height map. */
function crack(p: Painter, x: number, y: number, ang: number, len: number): void {
  const { a, r, h, rnd } = p;
  const pts: [number, number][] = [[x, y]];
  let cx = x;
  let cy = y;
  let ca = ang;
  const steps = 9;
  for (let i = 0; i < steps; i++) {
    ca += (rnd() - 0.5) * 0.9;
    cx += Math.cos(ca) * (len / steps);
    cy += Math.sin(ca) * (len / steps);
    pts.push([cx, cy]);
  }
  const branchAt = 3 + Math.floor(rnd() * 3);
  const branch: [number, number][] = [pts[branchAt]];
  let bx = pts[branchAt][0];
  let by = pts[branchAt][1];
  let ba = ang + (rnd() < 0.5 ? 0.9 : -0.9);
  for (let i = 0; i < 4; i++) {
    ba += (rnd() - 0.5) * 0.8;
    bx += Math.cos(ba) * len * 0.07;
    by += Math.sin(ba) * len * 0.07;
    branch.push([bx, by]);
  }
  const stroke = (c: Ctx, style: string, w: number, line: [number, number][]) => {
    c.strokeStyle = style;
    c.lineWidth = w;
    c.lineJoin = 'round';
    c.beginPath();
    line.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py)));
    c.stroke();
  };
  for (const line of [pts, branch]) {
    stroke(a, 'rgba(255,250,238,0.28)', 0.0022, line);
    stroke(a, 'rgba(18,14,10,0.9)', 0.0006, line);
    stroke(h, 'rgba(0,0,0,0.85)', 0.0007, line);
    stroke(r, 'rgba(255,255,255,0.6)', 0.0016, line);
  }
}

/** Dust on an upward face: haze, specks and lint, with finger swipes wiped through it. */
function dust(p: Painter, fw: number, fh: number, amount: number): void {
  const { d, rnd, look } = p;
  const col = look.dark ? [172, 166, 156] : [150, 140, 124];
  const rgba = (al: number) => `rgba(${col[0]},${col[1]},${col[2]},${al})`;
  d.fillStyle = rgba((look.dark ? 0.26 : 0.16) * amount);
  d.fillRect(0, 0, fw, fh);
  for (let i = 0; i < 14; i++) blot(d, rnd() * fw, rnd() * fh, 0.015 + rnd() * 0.05, rgba(0.18 * amount));
  // Heavier toward the back edge (canvas top) and in the corners.
  const g = d.createLinearGradient(0, 0, 0, fh * 0.6);
  g.addColorStop(0, rgba(0.22 * amount));
  g.addColorStop(1, rgba(0));
  d.fillStyle = g;
  d.fillRect(0, 0, fw, fh);
  for (let i = 0; i < 260 * amount; i++) {
    d.fillStyle = rgba(0.35 + rnd() * 0.5);
    const s = 0.0002 + rnd() * 0.0007;
    d.fillRect(rnd() * fw, rnd() * fh, s, s);
  }
  d.lineWidth = 0.00025;
  for (let i = 0; i < 12 * amount; i++) {
    const x = rnd() * fw;
    const y = rnd() * fh;
    d.strokeStyle = rgba(0.5);
    d.beginPath();
    d.moveTo(x, y);
    d.quadraticCurveTo(x + (rnd() - 0.5) * 0.01, y + (rnd() - 0.5) * 0.01, x + (rnd() - 0.5) * 0.012, y + (rnd() - 0.5) * 0.012);
    d.stroke();
  }
  // Finger swipes through the dust.
  d.globalCompositeOperation = 'destination-out';
  d.lineCap = 'round';
  if (rnd() < 0.7) {
    // Two or three fingers dragged together through the dust.
    const x = fw * (0.15 + rnd() * 0.7);
    const y = fh * (0.5 + rnd() * 0.45);
    const dx = (rnd() - 0.5) * 0.12;
    const dy = -(0.02 + rnd() * 0.05);
    const bend = (rnd() - 0.5) * 0.04;
    const len = Math.hypot(dx, dy);
    const nx = -dy / len;
    const ny = dx / len;
    for (let f = 0, n = 2 + Math.floor(rnd() * 2); f < n; f++) {
      const o = (f - (n - 1) / 2) * 0.017;
      const w = 0.008 + rnd() * 0.004;
      const wipe = 0.3 + rnd() * 0.2;
      // Feathered: a fingertip pushes the dust aside unevenly and leaves a soft edge, not a cut.
      for (let k = 0; k < 4; k++) {
        d.strokeStyle = `rgba(0,0,0,${wipe / 2.2})`;
        d.lineWidth = w * (1.25 - k * 0.2);
        d.beginPath();
        d.moveTo(x + nx * o, y + ny * o);
        d.quadraticCurveTo(x + dx / 2 + nx * (o + bend), y + dy / 2 + ny * (o + bend), x + dx * (1 - k * 0.06) + nx * o * 1.1, y + dy * (1 - k * 0.06) + ny * o * 1.1);
        d.stroke();
      }
    }
  }
  d.globalCompositeOperation = 'source-over';
}

/** Grime and dust collected around a vent slot. */
function ventGrime(p: Painter, x: number, y: number, w: number, hgt: number, drip: boolean): void {
  const { a, d, rnd, look } = p;
  const dirt = look.dark ? 'rgba(30,24,18,' : 'rgba(80,60,38,';
  a.globalCompositeOperation = 'multiply';
  a.fillStyle = dirt + '0.55)';
  a.fillRect(x - w / 2 - 0.002, y - hgt / 2 - 0.0015, w + 0.004, hgt + 0.003);
  if (drip) {
    for (let i = 0; i < 4; i++) {
      const sx = x + (rnd() - 0.5) * w;
      const len = 0.006 + rnd() * 0.02;
      const g = a.createLinearGradient(0, y, 0, y + len);
      g.addColorStop(0, dirt + '0.4)');
      g.addColorStop(1, dirt + '0)');
      a.fillStyle = g;
      a.fillRect(sx, y, 0.0015 + rnd() * 0.002, len);
    }
  }
  a.globalCompositeOperation = 'source-over';
  blot(d, x, y, Math.max(w, hgt) * 0.6, look.dark ? 'rgba(170,164,154,0.3)' : 'rgba(140,128,110,0.28)');
}

interface FrontInfo {
  caseW: number;
  caseH: number;
  /** Bezel outer rect, centre in front-face metres. */
  bezel: { cx: number; cy: number; w: number; h: number };
  /** Free spot for sticker residue: [x0, x1, y0, y1] in front-face metres. */
  residueSpot?: [number, number, number, number];
  touches: { x: number; y: number; r: number }[];
  residue: boolean;
  crackCorner?: 'tl' | 'tr' | 'bl' | 'br';
}

interface SideInfo {
  shellD: number;
  housD: number;
  housW: number;
  housH: number;
  sideVents?: { y: number[]; z0: number; z1: number };
  topVents: { d: number; w: number }[];
}

function heightToNormal(src: Ctx, strength: number): CanvasTexture {
  const w = src.canvas.width;
  const hgt = src.canvas.height;
  const px = src.getImageData(0, 0, w, hgt).data;
  const lum = new Float32Array(w * hgt);
  for (let i = 0; i < w * hgt; i++) lum[i] = px[i * 4] / 255;
  const out = new ImageData(w, hgt);
  const at = (x: number, y: number) => lum[Math.min(hgt - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  for (let y = 0; y < hgt; y++) {
    for (let x = 0; x < w; x++) {
      const gx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
      const gy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
      let nx = -gx * strength;
      let ny = gy * strength;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len; ny /= len; nz /= len;
      const i = (y * w + x) * 4;
      out.data[i] = (nx * 0.5 + 0.5) * 255;
      out.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      out.data[i + 2] = (nz * 0.5 + 0.5) * 255;
      out.data[i + 3] = 255;
    }
  }
  const c = document.createElement('canvas');
  c.width = w;
  c.height = hgt;
  c.getContext('2d')!.putImageData(out, 0, 0);
  const t = new CanvasTexture(c);
  t.colorSpace = NoColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A moulding seam: a fine groove in the height map with grime packed into it. */
function seamLine(p: Painter, x0: number, y0: number, x1: number, y1: number): void {
  const { a, h, r, look } = p;
  h.strokeStyle = 'rgba(0,0,0,0.75)';
  h.lineWidth = 0.0011;
  h.beginPath();
  h.moveTo(x0, y0);
  h.lineTo(x1, y1);
  h.stroke();
  a.globalCompositeOperation = 'multiply';
  for (const [w, al] of [[0.0026, 0.22], [0.0011, 0.5]] as const) {
    a.strokeStyle = look.dark ? `rgba(18,14,10,${al})` : `rgba(88,66,40,${al})`;
    a.lineWidth = w;
    a.beginPath();
    a.moveTo(x0, y0);
    a.lineTo(x1, y1);
    a.stroke();
  }
  a.globalCompositeOperation = 'source-over';
  r.strokeStyle = 'rgba(255,255,255,0.35)';
  r.lineWidth = 0.002;
  r.beginPath();
  r.moveTo(x0, y0);
  r.lineTo(x1, y1);
  r.stroke();
}

/** Printed service warning on a rear housing side, in pixel space, rubbed half away in places. */
function cautionBlock(p: Painter, rect: Rect, rot: boolean): void {
  const { a, rnd, look, base } = p;
  const k = ATLAS / 1024;
  const pw = (rect.w - 2 * PAD) * k;
  const ph = (rect.h - 2 * PAD) * k;
  const cx = (rect.x + PAD) * k + pw * 0.5;
  const cy = (rect.y + PAD) * k + ph * 0.42;
  const bw = pw * 0.7;
  const bh = bw * 0.46;
  a.save();
  a.translate(cx, cy);
  // Each box face's u runs to the viewer's right seen from outside, so neither side needs mirroring.
  if (rot) a.translate(0, ph * 0.04);
  const ink = look.dark ? 'rgba(205,200,190,0.62)' : 'rgba(40,32,24,0.7)';
  a.strokeStyle = ink;
  a.lineWidth = Math.max(1, bw * 0.012);
  a.strokeRect(-bw / 2, -bh / 2, bw, bh);
  a.fillStyle = ink;
  a.textAlign = 'center';
  a.textBaseline = 'middle';
  const lines: [string, number][] = [['CAUTION', 0.2], ['RISK OF ELECTRIC SHOCK', 0.1], ['DO NOT OPEN', 0.1], ['NO USER-SERVICEABLE', 0.085], ['PARTS INSIDE', 0.085]];
  let y = -bh / 2 + bh * 0.16;
  for (const [txt, sz] of lines) {
    a.font = `bold ${Math.max(4, Math.round(bh * sz * 1.25))}px "Segoe UI", Arial, sans-serif`;
    a.fillText(txt, 0, y, bw * 0.92);
    y += bh * (sz + 0.07);
  }
  a.restore();
  // Rubbed away where hands and cloths have worked at it.
  for (let i = 0; i < 18; i++) {
    const rx = cx + (rnd() - 0.5) * bw;
    const ry = cy + (rnd() - 0.5) * bh;
    blot(a, rx, ry, (2 + rnd() * 6) * k, base.startsWith('#') ? hexA(base, 0.55) : 'rgba(128,128,128,0.4)');
  }
}

function hexA(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

/** Paints the per-tube atlas and returns the maps. */
function paintCaseWear(variant: CrtVariant, seed: number, front: FrontInfo, side: SideInfo): { map: CanvasTexture; roughnessMap: CanvasTexture; normalMap: CanvasTexture } {
  const look = LOOK[variant];
  const b = BASE[variant];
  const rnd = mulberry(seed * 7919 + 17);
  const p: Painter = { a: canvas2d(ATLAS), h: canvas2d(ATLAS), r: canvas2d(ATLAS), d: canvas2d(ATLAS), rnd, look, base: b.color, rough: b.rough };
  const { a, h, r } = p;
  const k = ATLAS / 1024;

  a.fillStyle = b.color;
  a.fillRect(0, 0, ATLAS, ATLAS);
  const rv = Math.round(b.rough * 255);
  r.fillStyle = `rgb(${rv},${rv},${rv})`;
  r.fillRect(0, 0, ATLAS, ATLAS);
  // Height: moulded-plastic orange peel. Per-texel white noise turned into a crumpled, leathery
  // sheen on the rounded edges; real case texture is soft ~1 mm bumps with a faint fine grain.
  {
    const hd = h.createImageData(ATLAS, ATLAS);
    const amp = 22 * look.grain;
    for (let i = 0; i < ATLAS * ATLAS; i++) {
      const v = 128 + (rnd() - 0.5) * amp;
      hd.data[i * 4] = hd.data[i * 4 + 1] = hd.data[i * 4 + 2] = v;
      hd.data[i * 4 + 3] = 255;
    }
    const tmp = canvas2d(ATLAS);
    tmp.putImageData(hd, 0, 0);
    h.filter = `blur(${(0.8 * ATLAS) / 1024}px)`; // ~1 mm per texel on the front face
    h.drawImage(tmp.canvas, 0, 0);
    h.filter = 'none';
    const fine = h.getImageData(0, 0, ATLAS, ATLAS);
    for (let i = 0; i < ATLAS * ATLAS; i++) {
      const v = fine.data[i * 4] + (rnd() - 0.5) * 3 * look.grain;
      fine.data[i * 4] = fine.data[i * 4 + 1] = fine.data[i * 4 + 2] = v;
    }
    h.putImageData(fine, 0, 0);
  }
  // Low-frequency mottling + roughness variation across the whole atlas.
  for (let i = 0; i < 140; i++) {
    const x = rnd() * ATLAS;
    const y = rnd() * ATLAS;
    const rad = (10 + rnd() * 70) * k;
    blot(a, x, y, rad, look.dark ? 'rgba(255,250,240,0.035)' : 'rgba(170,130,70,0.07)', look.dark ? 'screen' : 'multiply');
    blot(r, rnd() * ATLAS, rnd() * ATLAS, rad, rnd() < 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)');
  }
  for (let i = 0; i < 2500 * k * k; i++) {
    a.fillStyle = look.dark ? `rgba(255,255,255,${0.04 + rnd() * 0.05})` : `rgba(60,45,30,${0.06 + rnd() * 0.08})`;
    a.fillRect(rnd() * ATLAS, rnd() * ATLAS, 1 + rnd(), 1 + rnd());
  }

  const { caseW, caseH } = front;
  const { shellD, housD, housW, housH } = side;

  // --- Front face ---------------------------------------------------------------------------
  onFace(p, AT.front, caseW, caseH, () => {
    weatherFace(p, caseW, caseH, { exposure: 0.75, drips: true });
    // Used-future grime: dirt packed into the lower corners and along the foot, where nobody wipes.
    const dirt = look.dark ? 'rgba(14,11,8,0.42)' : 'rgba(84,62,36,0.42)';
    blot(a, 0, caseH, 0.06, dirt, 'multiply');
    blot(a, caseW, caseH, 0.06, dirt, 'multiply');
    edgeBand(a, caseW, caseH, 'bottom', 0.018, look.dark ? 'rgba(20,16,12,0.5)' : 'rgba(96,72,44,0.45)');
    // Grime in the recess seam around the bezel.
    const bz = front.bezel;
    a.globalCompositeOperation = 'multiply';
    for (let i = 0; i < 4; i++) {
      a.strokeStyle = look.dark ? `rgba(30,24,18,${0.18 - i * 0.03})` : `rgba(96,74,48,${0.24 - i * 0.04})`;
      a.lineWidth = 0.0015 + i * 0.0025;
      a.beginPath();
      a.roundRect(bz.cx - bz.w / 2, bz.cy - bz.h / 2, bz.w, bz.h, bz.w * 0.05);
      a.stroke();
    }
    // Dust and grime settle on the ledge under the bezel and over the chin.
    const ledge = a.createLinearGradient(0, bz.cy + bz.h / 2, 0, bz.cy + bz.h / 2 + 0.02);
    ledge.addColorStop(0, look.dark ? 'rgba(30,24,18,0.45)' : 'rgba(110,84,52,0.45)');
    ledge.addColorStop(1, 'rgba(0,0,0,0)');
    a.fillStyle = ledge;
    a.fillRect(bz.cx - bz.w / 2 - 0.01, bz.cy + bz.h / 2, bz.w + 0.02, 0.02);
    a.globalCompositeOperation = 'source-over';
    // Polished rub along the top edge (where it gets grabbed) and on the corners.
    const g = r.createLinearGradient(0, 0, 0, 0.012);
    g.addColorStop(0, 'rgba(0,0,0,0.25)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    r.fillStyle = g;
    r.fillRect(caseW * 0.2, 0, caseW * 0.6, 0.012);
    scuffs(p, caseW, caseH, 2 + Math.floor(rnd() * 3), [0, 0, caseW, 0.03]);
    scuffs(p, caseW, caseH, 2 + Math.floor(rnd() * 2), [0, caseH - 0.03, caseW, 0.03]);
    scuffs(p, caseW, caseH, 2 + Math.floor(rnd() * 3));
    scratches(p, caseW, caseH, 4 + Math.floor(rnd() * 7));
    // Light plastics show their knocks more: more and slightly bigger stress-whitened chips.
    edgeChips(p, caseW, caseH, look.dark ? 10 + Math.floor(rnd() * 10) : 18 + Math.floor(rnd() * 10), look.dark ? 1.3 : 1.5);
    for (const t of front.touches) fingerprints(p, t.x, t.y, t.r);
    if (front.residue && front.residueSpot) {
      const [x0, x1, y0, y1] = front.residueSpot;
      const w = Math.min(0.055, (x1 - x0) * 0.8);
      const hh = Math.min(0.022, (y1 - y0) * 0.75);
      stickerResidue(p, x0 + (x1 - x0) * (0.35 + rnd() * 0.3), (y0 + y1) / 2, w, hh, (rnd() - 0.5) * 0.25);
    }
    if (front.crackCorner) {
      const cc = front.crackCorner;
      const sx = cc[1] === 'l' ? -1 : 1;
      const sy = cc[0] === 't' ? -1 : 1;
      const x = bz.cx + (sx * bz.w) / 2;
      const y = bz.cy + (sy * bz.h) / 2;
      const ang = Math.atan2(sy, sx) + (rnd() - 0.5) * 0.4;
      crack(p, x, y, ang, 0.035 + rnd() * 0.02);
      chip(p, x + sx * 0.002, y + sy * 0.002, 0.004);
    }
  });

  // --- Shell sides and top ------------------------------------------------------------------
  for (const [rect, frontLeft] of [[AT.shellR, true], [AT.shellL, false]] as const) {
    onFace(p, rect, shellD, caseH, () => {
      weatherFace(p, shellD, caseH, { seam: frontLeft ? 'right' : 'left', exposure: 0.6, drips: true });
      // Moulding seam where the front shell meets the back half, and a grubby lower edge.
      const sz = frontLeft ? shellD * 0.62 : shellD * 0.38;
      seamLine(p, sz, 0.004, sz, caseH - 0.004);
      edgeBand(a, shellD, caseH, 'bottom', 0.02, look.dark ? 'rgba(20,16,12,0.45)' : 'rgba(96,72,44,0.4)');
      scuffs(p, shellD, caseH, 1 + Math.floor(rnd() * 2));
      scratches(p, shellD, caseH, 1 + Math.floor(rnd() * 3));
      edgeChips(p, shellD, caseH, 2 + Math.floor(rnd() * 3));
      const sv = side.sideVents;
      if (sv) {
        for (const y of sv.y) {
          const z0 = frontLeft ? sv.z0 : shellD - sv.z1;
          const z1 = frontLeft ? sv.z1 : shellD - sv.z0;
          ventGrime(p, (z0 + z1) / 2, caseH - y, z1 - z0, 0.005, true);
        }
      }
    });
  }
  onFace(p, AT.shellTop, caseW, shellD, () => {
    weatherFace(p, caseW, shellD, { top: true, seam: 'top' });
    scuffs(p, caseW, shellD, 1 + Math.floor(rnd() * 2));
    edgeChips(p, caseW, shellD, 2 + Math.floor(rnd() * 3));
    dust(p, caseW, shellD, 1);
  });

  // --- Rear housing -------------------------------------------------------------------------
  for (const [rect, frontLeft] of [[AT.housR, true], [AT.housL, false]] as const) {
    onFace(p, rect, housD, housH, () => {
      weatherFace(p, housD, housH, { seam: frontLeft ? 'left' : 'right', exposure: 0.8, drips: true });
      scratches(p, housD, housH, 1 + Math.floor(rnd() * 3));
      scuffs(p, housD, housH, 1);
    });
  }
  cautionBlock(p, AT.housR, false);
  cautionBlock(p, AT.housL, true);
  onFace(p, AT.housTop, housW, housD, () => {
    weatherFace(p, housW, housD, { top: true, seam: 'bottom', exposure: 1.1 });
    for (const v of side.topVents) ventGrime(p, housW / 2, housD - v.d, v.w, 0.006, false);
    scratches(p, housW, housD, 1 + Math.floor(rnd() * 3));
    dust(p, housW, housD, 1.3);
  });
  onFace(p, AT.misc, 0.3, 0.3, () => weatherFace(p, 0.3, 0.3, {}));

  // Dust sits on top of everything and makes the plastic matte.
  a.drawImage(p.d.canvas, 0, 0);
  r.drawImage(p.d.canvas, 0, 0);

  const map = new CanvasTexture(a.canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  const rc = document.createElement('canvas');
  rc.width = rc.height = ATLAS / 2;
  rc.getContext('2d')!.drawImage(r.canvas, 0, 0, ATLAS / 2, ATLAS / 2);
  const roughnessMap = new CanvasTexture(rc);
  roughnessMap.colorSpace = NoColorSpace;
  const normalMap = heightToNormal(h, 2.2);
  return { map, roughnessMap, normalMap };
}

/** Per-tube bezel: dust on the lower lip by the glass, scuffs, optionally a cracked corner. */
function bezelMaterial(seed: number, ow: number, oh: number, sw: number, sh: number, crackCorner?: FrontInfo['crackCorner']): MeshStandardMaterial {
  const size = ATLAS / 2;
  const rnd = mulberry(seed * 104729 + 3);
  const look: WearLook = { yellow: 0, fade: 0.3, dark: true, grain: 0.6 };
  const p: Painter = { a: canvas2d(size), h: canvas2d(size), r: canvas2d(size), d: canvas2d(size), rnd, look, base: '#16130f', rough: 0.62 };
  p.a.fillStyle = '#16130f';
  p.a.fillRect(0, 0, size, size);
  p.r.fillStyle = 'rgb(158,158,158)';
  p.r.fillRect(0, 0, size, size);
  p.h.fillStyle = 'rgb(128,128,128)';
  p.h.fillRect(0, 0, size, size);
  // Face metres with the origin at the bezel's top-left (texture repeat/offset match below).
  for (const c of [p.a, p.h, p.r, p.d]) c.setTransform(size / ow, 0, 0, size / oh, 0, 0);
  const hx = (ow - sw) / 2;
  const hy = (oh - sh) / 2;
  // Dust collects on the bottom lip where the bezel meets the glass, and lightly at the top.
  const g = p.a.createLinearGradient(0, hy + sh, 0, hy + sh + hy * 0.8);
  g.addColorStop(0, 'rgba(150,142,130,0.45)');
  g.addColorStop(1, 'rgba(150,142,130,0)');
  p.a.fillStyle = g;
  p.a.fillRect(0, hy + sh, ow, hy);
  const g2 = p.a.createLinearGradient(0, hy, 0, hy - hy * 0.5);
  g2.addColorStop(0, 'rgba(150,142,130,0.22)');
  g2.addColorStop(1, 'rgba(150,142,130,0)');
  p.a.fillStyle = g2;
  p.a.fillRect(0, 0, ow, hy);
  for (let i = 0; i < 160; i++) {
    p.a.fillStyle = `rgba(170,162,150,${0.2 + rnd() * 0.4})`;
    const s = 0.0002 + rnd() * 0.0006;
    p.a.fillRect(rnd() * ow, hy + sh + rnd() * hy * 0.7, s, s);
  }
  // Wear only where the bezel is (most of the canvas is the tube hole), and running along the
  // band: a long scratch straight across a 2 cm band reads as a mould seam, not wear.
  const band = (): [number, number, number] => {
    const side = Math.floor(rnd() * 4);
    if (side < 2) return [rnd() * ow, side ? oh - rnd() * hy : rnd() * hy, (rnd() - 0.5) * 0.5];
    return [side === 2 ? rnd() * hx : ow - rnd() * hx, rnd() * oh, Math.PI / 2 + (rnd() - 0.5) * 0.5];
  };
  for (let i = 0; i < 3; i++) {
    const [x, y] = band();
    scuffs(p, ow, oh, 1, [x - 0.01, y - 0.004, 0.02, 0.008]);
  }
  for (let i = 0; i < 4; i++) {
    const [x, y, ang] = band();
    const len = 0.008 + rnd() * 0.03;
    const dx = Math.cos(ang) * len / 2;
    const dy = Math.sin(ang) * len / 2;
    const w = 0.0003 + rnd() * 0.0004;
    for (const [c, style, lw] of [[p.a, `rgba(205,198,186,${0.16 + rnd() * 0.16})`, w], [p.h, 'rgba(0,0,0,0.45)', w], [p.r, 'rgba(255,255,255,0.3)', w * 1.5]] as const) {
      c.strokeStyle = style;
      c.lineWidth = lw;
      c.beginPath();
      c.moveTo(x - dx, y - dy);
      c.quadraticCurveTo(x + dy * 0.2, y - dx * 0.2, x + dx, y + dy);
      c.stroke();
    }
  }
  // The lip by the glass gets wiped: a touch glossier than the rest of the moulding.
  p.r.strokeStyle = 'rgba(0,0,0,0.18)';
  p.r.lineWidth = Math.min(hx, hy) * 0.35;
  p.r.strokeRect(hx, hy, sw, sh);
  edgeChips(p, ow, oh, 4, 0.8);
  if (crackCorner) {
    const sx = crackCorner[1] === 'l' ? -1 : 1;
    const sy = crackCorner[0] === 't' ? -1 : 1;
    const x = ow / 2 + (sx * ow) / 2;
    const y = oh / 2 + (sy * oh) / 2;
    // From the outer corner in toward the glass, then along the lip.
    crack(p, x, y, Math.atan2(-sy * hy, -sx * hx), Math.hypot(hx, hy) * 1.6);
    crack(p, x - sx * hx * 0.5, y - sy * hy * 0.3, Math.atan2(0, -sx), Math.min(ow, oh) * 0.18);
    chip(p, x - sx * 0.003, y - sy * 0.003, 0.006);
  }
  for (const c of [p.a, p.h, p.r]) c.setTransform(1, 0, 0, 1, 0, 0);
  p.a.drawImage(p.d.canvas, 0, 0);
  const tex = (c: Ctx, srgb: boolean) => {
    const t = new CanvasTexture(c.canvas);
    t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
    // Extrude UVs are shape coordinates (metres, centred): map them onto the 0..1 canvas.
    t.repeat.set(1 / ow, 1 / oh);
    t.offset.set(0.5, 0.5);
    return t;
  };
  const normalMap = heightToNormal(p.h, 2);
  normalMap.repeat.set(1 / ow, 1 / oh);
  normalMap.offset.set(0.5, 0.5);
  return new MeshStandardMaterial({ map: tex(p.a, true), roughnessMap: tex(p.r, false), roughness: 1, normalMap, normalScale: new Vector2(0.6, 0.6) });
}

function caseMaterial(variant: CrtVariant): MeshPhysicalMaterial {
  const b = BASE[variant];
  return new MeshPhysicalMaterial({ color: '#ffffff', roughness: 1, clearcoat: b.coat, clearcoatRoughness: 1 });
}

const ventMat = new MeshStandardMaterial({ color: '#0b0a09', roughness: 0.9 });
const knobMat = new MeshStandardMaterial({ color: '#22201d', roughness: 0.35, metalness: 0.2 });
const chromeMat = new MeshPhysicalMaterial({ color: '#c9ccd2', metalness: 1, roughness: 0.28 });
const glassMat = new MeshPhysicalMaterial({
  color: '#000000', roughness: 0.07, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.6,
  transparent: true, depthWrite: false, blending: AdditiveBlending,
});
/**
 * Tube glass: reflects the room (image-based light) but not the bare lights themselves (they showed
 * as a hot stuck pixel in the middle of every screen), and the reflection falls off into the bezel recess where
 * the glass sees mostly the black lip instead of the room.
 */
function tubeGlass(): MeshPhysicalMaterial {
  const m = glassMat.clone();
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
varying vec2 vGlassUv;`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
vGlassUv = uv;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vGlassUv;`)
      .replace(
        'vec3 totalSpecular = reflectedLight.directSpecular + reflectedLight.indirectSpecular;',
        `vec2 gEdge = min(vGlassUv, 1.0 - vGlassUv);
        float recess = smoothstep(0.0, 0.07, min(gEdge.x * 1.33, gEdge.y));
        vec3 totalSpecular = reflectedLight.indirectSpecular * recess;`,
      )
      .replace(
        '( clearcoatSpecularDirect + clearcoatSpecularIndirect ) * material.clearcoat',
        '( clearcoatSpecularIndirect * recess ) * material.clearcoat',
      );
  };
  m.customProgramCacheKey = () => 'tube-glass';
  return m;
}

let stickyMat: MeshStandardMaterial | undefined;

function stickyMaterial(): MeshStandardMaterial {
  if (stickyMat) return stickyMat;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = palette.sticky;
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = 'rgba(0,0,0,0.07)';
  ctx.fillRect(0, 0, 256, 40);
  ctx.fillStyle = '#26245e';
  ctx.font = 'bold 70px "Segoe Print", "Comic Sans MS", cursive';
  ctx.textAlign = 'center';
  ctx.translate(128, 120);
  ctx.rotate(-0.12);
  ctx.fillText('raid', 0, 0);
  ctx.fillText('fri!', 6, 72);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  stickyMat = new MeshStandardMaterial({ map: tex, roughness: 0.85 });
  return stickyMat;
}

const BRANDS: Record<CrtModel, string> = { monitor: 'NOVATEK', tv: 'TRINIVOX', portable: 'ZENTRA', terminal: 'IBX-3270', slim: 'MITSUVA' };

/** Small brand badge above the tube. */
function badgeMaterial(model: CrtModel, light: boolean): MeshStandardMaterial {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 48;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = light ? '#6d665a' : '#c9ccd2';
  ctx.font = 'italic bold 34px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(BRANDS[model], 128, 26);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return new MeshStandardMaterial({ map: t, transparent: true, metalness: 0.6, roughness: 0.35 });
}

const STICKER_STYLE: Record<string, [string, string]> = {
  'INSERT COIN': ['#ffd23f', '#1a1406'],
  '★ HI-SCORE': ['#ff4fa3', '#ffffff'],
  'DO NOT TURN OFF': ['#ff5a3c', '#ffffff'],
  'CH 3': ['#f2ead8', '#1a1a3a'],
};

function stickerMaterial(text: string): MeshStandardMaterial {
  const [bg, fg] = STICKER_STYLE[text] ?? ['#f2ead8', '#222'];
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(4, 4, 248, 88, 14);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(4, 4, 248, 20);
  ctx.fillStyle = fg;
  ctx.font = 'bold 40px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 52, 230);
  // Wear: scratches through the print
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 12; i++) ctx.fillRect(Math.random() * 256, Math.random() * 96, 2 + Math.random() * 20, 1);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return new MeshStandardMaterial({ map: t, transparent: true, roughness: 0.6 });
}

/** Grille texture: horizontal slots for speakers. */
function grilleMaterial(): MeshStandardMaterial {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#2a2622';
  ctx.fillRect(0, 0, 128, 256);
  ctx.fillStyle = '#0a0908';
  for (let y = 10; y < 246; y += 14) {
    ctx.beginPath();
    ctx.roundRect(10, y, 108, 6, 3);
    ctx.fill();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return new MeshStandardMaterial({ map: t, roughness: 0.8 });
}

/**
 * Engraved brass name plate for the chin: brushed, slightly tarnished brass with a bevelled rim,
 * two screws and the channel name cut in pixel type (Silkscreen, loaded before the wall is built),
 * the cut filled dark with a bright lower lip. Being metal, it picks up the tube's own glow.
 */
export function plateTexture(name: string): CanvasTexture {
  const W = 512;
  const H = 96;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#e9cf8e');
  g.addColorStop(0.45, '#c9a45c');
  g.addColorStop(1, '#9c7838');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Brushing and tarnish.
  const rnd = mulberry(name.length * 131 + name.charCodeAt(0));
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = `rgba(${rnd() < 0.5 ? '255,240,200' : '80,56,20'},${0.04 + rnd() * 0.06})`;
    ctx.fillRect(rnd() * W, rnd() * H, 20 + rnd() * 120, 1);
  }
  for (let i = 0; i < 6; i++) blot(ctx, rnd() * W, rnd() * H, 12 + rnd() * 30, 'rgba(70,58,30,0.22)', 'multiply');
  // Bevelled rim.
  ctx.strokeStyle = 'rgba(255,244,210,0.75)';
  ctx.lineWidth = 3;
  ctx.strokeRect(3, 3, W - 6, H - 6);
  ctx.strokeStyle = 'rgba(60,40,12,0.8)';
  ctx.lineWidth = 2;
  ctx.strokeRect(7, 7, W - 14, H - 14);
  // Screws.
  for (const x of [22, W - 22]) {
    const sg = ctx.createRadialGradient(x - 2, H / 2 - 2, 1, x, H / 2, 9);
    sg.addColorStop(0, '#f2e2b0');
    sg.addColorStop(1, '#6d5326');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(x, H / 2, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(40,26,8,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - 6, H / 2 + 2);
    ctx.lineTo(x + 6, H / 2 - 2);
    ctx.stroke();
  }
  // Engraving: bright lower lip, then the dark-filled cut.
  const text = name.toUpperCase();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let px = 44;
  ctx.font = `${px}px Silkscreen, VT323, monospace`;
  while (px > 18 && ctx.measureText(text).width > W - 90) ctx.font = `${(px -= 2)}px Silkscreen, VT323, monospace`;
  ctx.fillStyle = 'rgba(255,246,214,0.7)';
  ctx.fillText(text, W / 2, H / 2 + 3);
  ctx.fillStyle = '#2a1c0a';
  ctx.fillText(text, W / 2, H / 2 + 1);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Extrude UVs as a straight front projection (x, y), for the bevel and walls too. The default
 * generator maps side walls to (x or y, 1 - z), which for a shallow bezel lands far outside the
 * wear texture and smears its edge row into streaks across the lip.
 */
const planarUv = {
  generateTopUV(_g: ExtrudeGeometry, v: number[], a: number, b: number, c: number): Vector2[] {
    return [a, b, c].map((i) => new Vector2(v[i * 3], v[i * 3 + 1]));
  },
  generateSideWallUV(_g: ExtrudeGeometry, v: number[], a: number, b: number, c: number, d: number): Vector2[] {
    return [a, b, c, d].map((i) => new Vector2(v[i * 3], v[i * 3 + 1]));
  },
};

function roundedRect(s: Shape, x: number, y: number, w: number, h: number, r: number): Shape {
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/**
 * Contact shadow shaped like the set's real footprint: the full-width front shell, then the rear
 * housing narrowing toward the back. Dark right at the edge, gone within ~2.5 cm, with a faint
 * wider skirt: a box sitting on wood, not a fuzzy oval. Distances are true metres on both axes.
 */
function footprintShadow(caseW: number, shellD: number, housW: number, taperX: number, depth: number): Mesh {
  const pad = 0.05;
  const W = caseW + pad * 2;
  const D = depth + pad * 2;
  const res = 256;
  const rw = res;
  const rh = Math.max(32, Math.round((res * D) / W));
  const c = document.createElement('canvas');
  c.width = rw;
  c.height = rh;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(rw, rh);
  // Signed distance (approx.) to the union of the shell rectangle and the tapered housing.
  const sdBox = (x: number, z: number, hx: number, z0: number, z1: number) => {
    const dx = Math.abs(x) - hx;
    const dz = Math.max(z0 - z, z - z1);
    return Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0);
  };
  const hd = depth - shellD;
  for (let j = 0; j < rh; j++) {
    for (let i = 0; i < rw; i++) {
      const x = ((i + 0.5) / rw) * W - W / 2;
      const z = (1 - (j + 0.5) / rh) * D - pad; // canvas top = the back (flipY); 0 = front face
      const dShell = sdBox(x, z, caseW / 2, 0, shellD);
      const t = Math.min(1, Math.max(0, (z - shellD) / hd));
      const dHous = sdBox(x, z, (housW / 2) * (1 - (1 - taperX) * t), shellD, depth);
      const dist = Math.max(0, Math.min(dShell, dHous));
      const near = Math.max(0, 1 - dist / 0.025) ** 2.4;
      const skirt = Math.max(0, 1 - dist / 0.05) ** 2;
      const a = Math.min(1, near * 0.82 + skirt * 0.18);
      const k = (j * rw + i) * 4;
      img.data[k] = img.data[k + 1] = img.data[k + 2] = Math.round(a * 255); // alphaMap reads green
      img.data[k + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new CanvasTexture(c);
  const geo = new PlaneGeometry(W, D);
  geo.rotateX(-Math.PI / 2);
  const m = new Mesh(geo, new MeshBasicMaterial({ color: '#000000', alphaMap: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.position.set(0, 0.0015, -depth / 2);
  m.renderOrder = 1;
  m.name = 'contact_shadow';
  return m;
}

/** Pillow-shaped tube face: a plane bulged toward the viewer. */
function tubeGeometry(w: number, h: number, bulge: number): PlaneGeometry {
  const geo = new PlaneGeometry(w, h, 32, 24);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = (pos.getX(i) / w) * 2;
    const y = (pos.getY(i) / h) * 2;
    pos.setZ(i, bulge * (1 - x * x * 0.9) * (1 - y * y * 0.9));
  }
  geo.computeVertexNormals();
  return geo;
}

/** Rear tube housing: flat bottom, tapering top and sides. Front at z=0, extends to -depth. */
function housingGeometry(w: number, h: number, depth: number, taperX = 0.6, taperY = 0.64): BoxGeometry {
  const geo = new BoxGeometry(1, 1, 1, 1, 1, 1);
  geo.translate(0, 0.5, -0.5);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getZ(i) < -0.5) {
      pos.setX(i, pos.getX(i) * taperX);
      pos.setY(i, pos.getY(i) * taperY);
    }
  }
  geo.scale(w, h, depth);
  geo.computeVertexNormals();
  return geo;
}

export interface CrtBuild {
  group: Group;
  screen: Mesh;
  glass: Mesh;
  sticky: Mesh;
  plate: Mesh<PlaneGeometry, MeshStandardMaterial>;
  powerLed: Mesh<BufferGeometry, MeshBasicMaterial>;
  hddLed: Mesh<BufferGeometry, MeshBasicMaterial>;
  caseHeight: number;
  caseDepth: number;
  /** Per-frame animation of bolted-on hardware (VU needle), if any. */
  update?(t: number): void;
}

function shadowed<T extends Mesh>(m: T): T {
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/**
 * Procedural CRT in one of several models (PC monitor, TV with side controls, portable with
 * a handle, chunky terminal, slim black set). Origin is the bottom-centre of the front face;
 * +z faces the viewer. The tube face is a separate mesh named screen_<id>.
 */
export function buildCrt(
  id: string, screenW: number, variant: CrtVariant, model: CrtModel = 'monitor', stickers: string[] = [], seed = 0,
  extra: {
    /** Which shell side faces the middle of the wall (+1 = the set's right side): it gets most of the stickers. */
    stickerSide?: 1 | -1;
    antenna?: 'whip' | 'ears';
  } = {},
): CrtBuild {
  const stickerSide = extra.stickerSide ?? 1;
  const g = new Group();
  g.name = `crt_${id}`;
  const { screenH: sh, top, chin, caseW, caseH, depth, screenX: sx, panelW } = crtDims(screenW, model);
  const sw = screenW;
  const shellD = Math.min(caseW * 0.3, depth * 0.45);
  const mat = caseMaterial(variant);
  const light = variant === 'beige' || variant === 'putty';
  const r = model === 'terminal' ? Math.min(0.03, caseW * 0.07) : model === 'slim' ? 0.006 : Math.min(0.018, caseW * 0.04);

  const shellGeo = new RoundedBoxGeometry(caseW, caseH, shellD, 4, r);
  remapUv(shellGeo, [AT.shellR, AT.shellL, AT.shellTop, AT.misc, AT.front, AT.misc]);
  const shell = shadowed(new Mesh(shellGeo, mat));
  shell.position.set(0, caseH / 2, -shellD / 2);
  shell.name = `case_${id}`;
  const taper = model === 'slim' ? [0.7, 0.75] : model === 'terminal' ? [0.72, 0.78] : [0.6, 0.64];
  const housGeo = housingGeometry(caseW * 0.92, caseH * 0.95, depth - shellD, taper[0], taper[1]);
  remapUv(housGeo, [AT.housR, AT.housL, AT.housTop, AT.misc, AT.misc, AT.misc]);
  const housing = shadowed(new Mesh(housGeo, mat));
  housing.position.set(0, 0.002, -shellD + 0.001);
  g.add(shell, housing);
  if (variant === 'violet') {
    // Translucent 90s grape plastic with its works visible inside (see crtInternals.ts).
    translucentCaseMesh(housing);
    translucentCaseMesh(shell);
    grapeCase(mat, g, [shell, housing], crtInternals({ caseW, caseH, depth, shellD, sw, sh, sx, chin }));
  }

  // Vent slots on top of the housing.
  const topVents: SideInfo['topVents'] = [];
  for (let i = 0; i < 7; i++) {
    const f = (i + 1) / 9;
    topVents.push({ d: (depth - shellD) * f, w: (caseW * 0.5) / (1 - (1 - taper[0]) * f) });
    const v = new Mesh(new BoxGeometry(caseW * 0.5, 0.002, 0.006), ventMat);
    v.position.set(0, caseH * 0.95 * (1 - (1 - taper[1]) * (i + 1) / 8) + 0.0015, -shellD - (depth - shellD) * ((i + 1) / 9));
    g.add(v);
  }

  // Recessed bezel around the tube.
  const bez = model === 'slim' ? 1.06 : 1.12;
  const ow = sw * bez;
  const oh = sh * (bez + 0.02);
  const outer = roundedRect(new Shape(), -ow / 2, -oh / 2, ow, oh, sw * (model === 'slim' ? 0.02 : 0.05));
  outer.holes.push(roundedRect(new Shape(), -sw / 2, -sh / 2, sw, sh, sw * 0.07));
  // Seeded wear: one set has a cracked bezel corner, a few carry sticker residue.
  const crackCorner: FrontInfo['crackCorner'] = seed === 4 ? 'tl' : undefined;
  const bezel = new Mesh(new ExtrudeGeometry(outer, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.004, bevelSegments: 3, curveSegments: 10, UVGenerator: planarUv }), bezelMaterial(seed, ow, oh, sw, sh, crackCorner));
  bezel.position.set(sx, chin + sh / 2, 0);
  bezel.receiveShadow = true;

  const tube = tubeGeometry(sw, sh, sw * 0.032);
  const screen = new Mesh(tube);
  screen.position.set(sx, chin + sh / 2, 0.0012);
  screen.name = `screen_${id}`;
  const glass = new Mesh(tube, tubeGlass());
  glass.position.set(sx, chin + sh / 2, 0.0024);
  glass.renderOrder = 2;
  g.add(bezel, screen, glass);

  // Chin details per model.
  // Brass name plate (its texture is set per channel by the wall), on a thin darker backing so it
  // stands proud of the plastic.
  const plate = new Mesh(new PlaneGeometry(sw * 0.4, sw * 0.08), new MeshStandardMaterial({ roughness: 0.42, metalness: 0.45, envMapIntensity: 0.9 }));
  plate.name = `plate_${id}`;
  {
    const back = new Mesh(new BoxGeometry(sw * 0.4 + 0.002, sw * 0.08 + 0.002, 0.0018), new MeshStandardMaterial({ color: '#4a3814', roughness: 0.5, metalness: 0.6 }));
    back.position.z = -0.0012;
    plate.add(back);
  }
  // Indicator LEDs: a rounded lens standing a hair proud of a dark collar set into the plastic.
  const ledGeo = new RoundedBoxGeometry(0.0096, 0.0046, 0.0032, 2, 0.0016);
  const powerLed = new Mesh(ledGeo, new MeshBasicMaterial({ color: '#40ff70', toneMapped: false }));
  const hddLed = new Mesh(ledGeo, new MeshBasicMaterial({ color: '#ffa020', toneMapped: false }));
  for (const led of [powerLed, hddLed]) {
    const collar = new Mesh(new RoundedBoxGeometry(0.0126, 0.0076, 0.002, 2, 0.0018), ventMat);
    collar.position.z = -0.0011;
    led.add(collar);
  }
  const touches: { x: number; y: number; r: number }[] = [];
  /** Front details stickers must keep clear of (grilles, slots, trim), in front-face metres. */
  const frontBlocks: FaceRect[] = [];
  const updates: ((t: number) => void)[] = [];
  /** Bolts a greeble onto the front at (x, y) and keeps stickers clear of it. */
  const mount = (gb: Greeble | Group, x: number, y: number, w?: number, h?: number) => {
    const grp = 'group' in gb ? gb.group : gb;
    grp.position.set(x, y, 0.0006);
    g.add(grp);
    if ('update' in gb) updates.push(gb.update);
    const hw = (w ?? ('w' in gb ? gb.w : 0.014)) / 2 + 0.003;
    const hh = (h ?? ('h' in gb ? gb.h : 0.014)) / 2 + 0.003;
    frontBlocks.push([x - hw, x + hw, y - hh, y + hh]);
  };
  let sideVents: SideInfo['sideVents'];
  const knob = (x: number, y: number, rad: number) => {
    touches.push({ x, y, r: rad });
    const k = new Mesh(new CylinderGeometry(rad, rad * 1.08, 0.014, 24).rotateX(Math.PI / 2), knobMat);
    k.position.set(x, y, 0.007);
    const notch = new Mesh(new BoxGeometry(rad * 0.18, rad * 0.9, 0.002), chromeMat);
    notch.position.set(x, y + rad * 0.4, 0.0145);
    g.add(k, notch);
  };

  switch (model) {
    case 'tv': {
      // Right-hand control panel: speaker grille + two rotary dials + channel buttons.
      const px = caseW / 2 - panelW / 2 - 0.006;
      const panel = new Mesh(new PlaneGeometry(panelW * 0.82, sh * 0.9), grilleMaterial());
      panel.position.set(px, chin + sh * 0.42, 0.0015);
      g.add(panel);
      frontBlocks.push([px - panelW * 0.4, px + panelW * 0.4, chin * 0.5 - chin * 0.14, chin * 0.5 + chin * 0.14]);
      // Backlit VU meter in the lower half of the panel, under the dials.
      const vw = panelW * 0.66;
      const vh = vw * 0.68;
      const vu = vuMeter(vw, vh);
      const vy = chin + vh / 2 + 0.012;
      vu.group.position.set(px, vy, 0.0025);
      g.add(vu.group);
      updates.push(vu.update);
      frontBlocks.push([px - vw / 2 - 0.006, px + vw / 2 + 0.006, vy - vh / 2 - 0.008, vy + vh / 2 + 0.006]);
      knob(px, chin + sh * 0.95, panelW * 0.22);
      knob(px, chin + sh * 0.95 - panelW * 0.55, panelW * 0.17);
      touches.push({ x: px, y: chin * 0.5, r: panelW * 0.3 });
      // Three channel buttons, then the indicator LEDs in the fourth slot (power over standby).
      for (let i = 0; i < 3; i++) {
        const b = new Mesh(new BoxGeometry(panelW * 0.14, chin * 0.22, 0.006), knobMat);
        b.position.set(px - panelW * 0.3 + i * panelW * 0.2, chin * 0.5, 0.003);
        g.add(b);
      }
      plate.position.set(sx, chin * 0.5, 0.0026);
      // Toggle bank on the chin, left of the name plate.
      {
        const tb = toggleBank(['AFC', 'MONO', 'LOCK'], seed, 0.015);
        const x1 = sx - sw * 0.2 - 0.006;
        const x0 = -caseW / 2 + r + 0.008;
        if (x1 - x0 > tb.w) mount(tb, (x0 + x1) / 2, chin * 0.48);
      }
      powerLed.position.set(px + panelW * 0.3, chin * 0.5 + 0.0045, 0.0015);
      hddLed.position.set(px + panelW * 0.3, chin * 0.5 - 0.0045, 0.0015);
      break;
    }
    case 'portable': {
      // Carry handle pivoting on the case sides, folded back and down onto the housing (the set
      // carries the plank, so an upright handle would punch through it), and a speaker grille.
      const pivotY = caseH - 0.024;
      const handle = shadowed(new Mesh(new TorusGeometry(caseW / 2 + 0.005, 0.0065, 10, 36, Math.PI), new MeshStandardMaterial({ color: '#1c1a18', roughness: 0.5 })));
      handle.position.set(0, pivotY, -shellD * 0.5);
      handle.rotation.x = -(Math.PI / 2 + 0.3);
      g.add(handle);
      for (const side of [-1, 1]) {
        const lug = new Mesh(new CylinderGeometry(0.011, 0.011, 0.007, 20).rotateZ(Math.PI / 2), knobMat);
        lug.position.set(side * (caseW / 2 + 0.0035), pivotY, -shellD * 0.5);
        g.add(lug);
      }
      const grille = new Mesh(new PlaneGeometry(sw * 0.44, chin * 0.55), grilleMaterial());
      grille.rotation.z = Math.PI / 2;
      grille.scale.set(chin * 0.55 / (sw * 0.44), (sw * 0.44) / (chin * 0.55), 1);
      grille.position.set(-sw * 0.22, chin * 0.5, 0.0015);
      g.add(grille);

      knob(sw * 0.22, chin * 0.5, chin * 0.14);
      knob(sw * 0.36, chin * 0.5, chin * 0.11);
      plate.position.set(-sw * 0.22, chin * 0.8, 0.0026);
      plate.scale.setScalar(0.7);
      powerLed.position.set(sw * 0.46, chin * 0.6, 0.0015);
      hddLed.position.set(sw * 0.46, chin * 0.4, 0.0015);
      // Lamp row between the grille and the dials, key switch left of the grille.
      {
        const lr = lampRow(['ON', 'RF', 'BAT'], seed, 0.0105);
        const x1 = sw * 0.22 - chin * 0.14 - 0.004;
        if (x1 - 0.003 > lr.w) mount(lr, (0.003 + x1) / 2, chin * 0.52);
        const kx0 = -caseW / 2 + r + 0.006;
        const kx1 = -sw * 0.44 - 0.004;
        if (kx1 - kx0 > 0.015) mount(keySwitch(0.005), (kx0 + kx1) / 2, chin * 0.5, 0.016, 0.022);
      }
      break;
    }
    case 'terminal': {
      // Chunky chin with a floppy slot and eject button.
      const slot = new Mesh(new BoxGeometry(sw * 0.42, chin * 0.08, 0.006), ventMat);
      slot.position.set(sw * 0.18, chin * 0.42, 0.002);
      const eject = new Mesh(new BoxGeometry(chin * 0.12, chin * 0.08, 0.006), knobMat);
      eject.position.set(sw * 0.44, chin * 0.42, 0.003);
      touches.push({ x: sw * 0.44, y: chin * 0.42, r: chin * 0.08 }, { x: sw * 0.18, y: chin * 0.42, r: sw * 0.1 });
      g.add(slot, eject);
      frontBlocks.push([sw * 0.18 - sw * 0.22, sw * 0.18 + sw * 0.22, chin * 0.42 - chin * 0.06, chin * 0.42 + chin * 0.06]);
      plate.position.set(-sw * 0.24, chin * 0.42, 0.0026);
      plate.scale.setScalar(0.72);
      powerLed.position.set(sw * 0.44, chin * 0.72, 0.0015);
      hddLed.position.set(sw * 0.36, chin * 0.72, 0.0015);
      // Status lamps across the upper chin, a key switch left of the plate.
      {
        const lr = lampRow(['PWR', 'SYNC', 'HV', 'TX', 'RX', 'ERR'], seed, 0.0095);
        const bezelBottom = chin - (sh * 0.07) - 0.006;
        const y = Math.min(bezelBottom - lr.h / 2 - 0.002, chin * 0.74);
        mount(lr, -sw * 0.12, y);
        const kx0 = -caseW / 2 + r + 0.008;
        const kx1 = -sw * 0.24 - sw * 0.2 * 0.72 - 0.006;
        if (kx1 - kx0 > 0.016) mount(keySwitch(0.0055), (kx0 + kx1) / 2, chin * 0.42, 0.018, 0.024);
      }
      sideVents = { y: Array.from({ length: 8 }, (_, i) => caseH * 0.3 + i * caseH * 0.06), z0: shellD * 0.2, z1: shellD * 0.8 };
      for (const side of [-1, 1]) for (let i = 0; i < 8; i++) {
        const v = new Mesh(new BoxGeometry(0.002, 0.005, shellD * 0.6), ventMat);
        v.position.set(side * (caseW / 2 + 0.0005), caseH * 0.3 + i * caseH * 0.06, -shellD * 0.5);
        g.add(v);
      }
      break;
    }
    case 'slim': {
      // Thin bezel with a chrome trim strip and twin speaker slots.
      const trim = new Mesh(new BoxGeometry(caseW * 0.92, 0.004, 0.003), chromeMat);
      trim.position.set(0, chin * 0.9, 0.002);
      g.add(trim);
      frontBlocks.push([-caseW / 2, caseW / 2, chin * 0.9 - 0.005, chin * 0.9 + 0.005]);
      for (const side of [-1, 1]) {
        const grille = new Mesh(new PlaneGeometry(sw * 0.2, chin * 0.4), grilleMaterial());
        grille.position.set(side * sw * 0.38, chin * 0.45, 0.0015);
        g.add(grille);

      }
      plate.position.set(0, chin * 0.45, 0.0026);
      plate.scale.setScalar(0.65);
      powerLed.position.set(sw * 0.17, chin * 0.45, 0.0015);
      hddLed.position.set(sw * 0.2, chin * 0.45, 0.0015);
      touches.push({ x: sw * 0.17, y: chin * 0.45, r: 0.006 });
      // Channel readout between the left speaker slot and the plate.
      {
        const room = sw * 0.15 - 0.004;
        const dh = Math.min(0.014, (room - 0.0044) / 2.08);
        const digits = ledDigits(seed === 2 ? '07' : String(seed).padStart(2, '0'), dh, variant === 'violet' ? 'amber' : 'red');
        mount(digits, -sw * 0.205, chin * 0.45);
      }
      break;
    }
    default: {
      plate.position.set(-sw * 0.06, chin * 0.46, 0.0026);
      // Push-button bank on the chin, left of the plate.
      {
        const big = sw > 0.35;
        const bb = buttonBank(big ? ['PWR', 'H.HLD', 'V.HLD', 'DEGS', 'AUX'] : ['PWR', 'H.HLD', 'V.HLD', 'DEGS'], seed, Math.min(big ? 0.013 : 0.011, (chin * 0.62) / 2.6));
        const x0 = -caseW / 2 + r + 0.008;
        const x1 = -sw * 0.26 - 0.006;
        if (x1 - x0 > bb.w) mount(bb, (x0 + x1) / 2, chin * 0.46);
      }
      knob(sw * 0.28, chin * 0.46, chin * 0.11);
      knob(sw * 0.36, chin * 0.46, chin * 0.11);
      powerLed.position.set(sw * 0.45, chin * 0.56, 0.0015);
      hddLed.position.set(sw * 0.45, chin * 0.36, 0.0015);
      sideVents = { y: Array.from({ length: 6 }, (_, i) => caseH * 0.35 + i * caseH * 0.07), z0: shellD * 0.225, z1: shellD * 0.775 };
      for (const side of [-1, 1]) for (let i = 0; i < 6; i++) {
        const v = new Mesh(new BoxGeometry(0.002, 0.004, shellD * 0.55), ventMat);
        v.position.set(side * (caseW / 2 + 0.0005), caseH * 0.35 + i * caseH * 0.07, -shellD * 0.5);
        g.add(v);
      }
    }
  }
  plate.receiveShadow = true;
  g.add(plate, powerLed, hddLed);

  // Phillips screws: the four front corners and two at the back edge of each shell side.
  const screwAt: Matrix4[] = [];
  const sideScrews: FaceRect[] = [];
  {
    const inset = Math.max(r, 0.008) + 0.007;
    for (const x of [-1, 1]) for (const y of [inset, caseH - inset]) {
      screwAt.push(new Matrix4().makeTranslation(x * (caseW / 2 - inset), y, 0));
      frontBlocks.push([x * (caseW / 2 - inset) - 0.005, x * (caseW / 2 - inset) + 0.005, y - 0.005, y + 0.005]);
    }
    const a = shellD - Math.max(r, 0.008) - 0.006;
    for (const sgn of [-1, 1]) for (const y of [caseH * 0.22, caseH * 0.78]) {
      const n = new Vector3(sgn, 0, 0);
      const u = new Vector3(0, 0, -sgn);
      screwAt.push(new Matrix4().makeBasis(u, new Vector3(0, 1, 0), n).setPosition(sgn * caseW / 2, y, -a));
      sideScrews.push([a - 0.006, a + 0.006, y - 0.006, y + 0.006], [shellD - a - 0.006, shellD - a + 0.006, y - 0.006, y + 0.006]);
    }
  }
  g.add(screws(screwAt));

  // Brand badge above the tube.
  // It sits on the strip of case between the bezel and the top edge, or on the bezel's own upper lip
  // where the case leaves no room (it used to be printed where the bezel covered half of it).
  const bezTop = oh / 2 - sh / 2 + 0.004;
  const caseStrip = { y: chin + sh + (bezTop + top - r * 0.3) / 2, h: top - r * 0.3 - bezTop, z: 0.0016 };
  const bezelLip = { y: chin + sh + (oh / 2 - sh / 2) * 0.56, h: (oh / 2 - sh / 2) * 0.8, z: 0.0124 };
  const band = caseStrip.h > bezelLip.h ? caseStrip : bezelLip;
  const badgeH = Math.min(sw * 0.052, band.h * 0.72);
  const badge = new Mesh(new PlaneGeometry(badgeH * (256 / 48), badgeH), badgeMaterial(model, light && band === caseStrip));
  badge.position.set(sx - sw * 0.3, band.y, band.z);
  g.add(badge);

  // Stickers on the top-right of the front frame.
  stickers.forEach((text, i) => {
    const stH = Math.min(0.028, band.h * 0.92);
    const st = new Mesh(new PlaneGeometry(stH * (256 / 96), stH), stickerMaterial(text));
    st.position.set(sx + sw * 0.3 - i * 0.07, band.y, band.z + 0.0008);
    st.rotation.z = (seed % 2 ? 1 : -1) * 0.025;
    g.add(st);
  });

  // Sticker-bombing: colourful die-cut stickers in the free spots of the front and the shell sides.
  {
    const box = (cx: number, cy: number, hw: number, hh: number): FaceRect => [cx - hw, cx + hw, cy - hh, cy + hh];
    const blocked: FaceRect[] = [
      box(sx, chin + sh / 2, ow / 2 + 0.0045, oh / 2 + 0.0045),
      box(plate.position.x, plate.position.y, sw * 0.2 * plate.scale.x + 0.003, sw * 0.04 * plate.scale.y + 0.003),
      box(powerLed.position.x, powerLed.position.y, 0.009, 0.006),
      box(hddLed.position.x, hddLed.position.y, 0.009, 0.006),
      box(sx - sw * 0.3, chin + sh + top * 0.45, sw * 0.14 + 0.002, sw * 0.026 + 0.002),
      ...touches.map((t) => box(t.x, t.y, t.r + 0.002, t.r + 0.002)),
      ...frontBlocks,
      ...stickers.map((_, i) => box(sx + sw * 0.28 - i * 0.07, chin + sh + top * 0.5, Math.min(0.075, sw * 0.28) / 2 + 0.002, Math.min(0.028, sw * 0.105) / 2 + 0.002)),
    ];
    const inset = r + 0.004;
    const sideBlocked: FaceRect[] = [...sideScrews];
    if (sideVents) sideBlocked.push([sideVents.z0 - 0.004, sideVents.z1 + 0.004, Math.min(...sideVents.y) - 0.006, Math.max(...sideVents.y) + 0.006]);
    if (model === 'portable') sideBlocked.push([shellD * 0.5 - 0.016, shellD, caseH - 0.09, caseH]);
    const rnd = mulberry(seed * 53 + 5);
    // The hero camera sees each set's inner side (the one facing the middle of the wall) best.
    const inner = stickerSide;
    const side = (s: 1 | -1, count: number): StickerFace => ({
      origin: new Vector3(s * caseW / 2, 0, s > 0 ? 0 : -shellD),
      u: new Vector3(0, 0, -s),
      v: new Vector3(0, 1, 0),
      n: new Vector3(s, 0, 0),
      area: [inset, shellD - inset, inset, caseH - inset],
      blocked: sideBlocked,
      count,
      scale: [1.0, 1.5],
      big: true,
    });
    const bomb = stickerBomb([
      {
        // Lifted clear of the speaker grilles (1.5 mm proud): stickers may go over them.
        origin: new Vector3(0, 0, 0.0013), u: new Vector3(1, 0, 0), v: new Vector3(0, 1, 0), n: new Vector3(0, 0, 1),
        area: [-caseW / 2 + inset, caseW / 2 - inset, inset, caseH - inset],
        blocked, count: 4 + Math.floor(rnd() * 3), scale: [0.75, 1.15], dymo: 1,
      },
      side(inner as 1 | -1, 4 + Math.floor(rnd() * 2)),
      side(-inner as 1 | -1, 2),
    ], seed);
    if (bomb) g.add(bomb);
  }

  // Paint the case wear now that knobs, vents and stickers are placed.
  const bandTop = 0;
  const bandBottom = caseH - (chin + sh / 2 + oh / 2) - 0.003;
  const stickerLeft = stickers.length ? caseW / 2 + sx + sw * 0.28 - (stickers.length - 1) * 0.07 - 0.045 : caseW / 2 + sx + sw * 0.45;
  const topBand: FrontInfo['residueSpot'] = bandBottom - bandTop > 0.018
    ? [caseW / 2 + sx - sw * 0.14, Math.max(caseW / 2 + sx - sw * 0.05, stickerLeft), bandTop + 0.004, bandBottom]
    : undefined;
  // Chin, left of the name plate (clear on the big monitor, whose top carries the helmet).
  const plateLeft = caseW / 2 + plate.position.x - sw * 0.2 * plate.scale.x - 0.008;
  const chinTop = caseH - chin + (oh - sh) / 2 + 0.004;
  const chinSpot: FrontInfo['residueSpot'] = plateLeft - 0.015 > 0.06 && caseH - 0.008 - chinTop > 0.022
    ? [0.015, plateLeft, chinTop, caseH - 0.008]
    : undefined;
  const wear = paintCaseWear(variant, seed, {
    caseW,
    caseH,
    bezel: { cx: caseW / 2 + sx, cy: caseH - (chin + sh / 2), w: ow, h: oh },
    residueSpot: (seed === 0 ? chinSpot : undefined) ?? topBand,
    touches: touches.map((t) => ({ x: t.x + caseW / 2, y: caseH - t.y, r: t.r })),
    residue: seed === 0 || seed === 3 || seed === 5,
    crackCorner,
  }, { shellD, housD: depth - shellD, housW: caseW * 0.92, housH: caseH * 0.95, sideVents, topVents });
  mat.map = wear.map;
  mat.roughnessMap = wear.roughnessMap;
  mat.clearcoatRoughnessMap = wear.roughnessMap;
  mat.normalMap = wear.normalMap;
  mat.normalScale.set(0.5, 0.5);
  mat.needsUpdate = true;

  const stickySize = Math.min(0.08, sw * 0.27);
  const sticky = new Mesh(new PlaneGeometry(stickySize, stickySize), stickyMaterial());
  sticky.position.set(sx + sw / 2 + stickySize * 0.1, chin + sh + top * 0.1, 0.014);
  sticky.rotation.z = -0.14;
  sticky.name = `sticky_${id}`;
  sticky.visible = false;
  sticky.castShadow = true;
  g.add(sticky);

  g.add(footprintShadow(caseW, shellD, caseW * 0.92, taper[0], depth));

  // Antennas: a whip on the left side bracket (leaning out toward the window), or rabbit ears on top.
  if (extra.antenna === 'whip') {
    const w = whipAntenna(0.5, 0.42, -0.16);
    w.position.set(-caseW / 2, caseH - 0.04, -shellD * 0.72);
    g.add(w);
  } else if (extra.antenna === 'ears') {
    const e = rabbitEars(0.31, 0.38, -0.2);
    e.position.set(caseW * 0.04, caseH, -shellD * 0.55);
    e.rotation.y = 0.15;
    g.add(e);
  }

  return {
    group: g, screen, glass, sticky, plate, powerLed, hddLed, caseHeight: caseH, caseDepth: depth,
    update: updates.length ? (t: number) => { for (const f of updates) f(t); } : undefined,
  };
}
