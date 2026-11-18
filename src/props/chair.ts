import {
  BufferAttribute, BufferGeometry, CanvasTexture, CatmullRomCurve3, ClampToEdgeWrapping, Color, CylinderGeometry,
  DoubleSide, FrontSide, Group, LatheGeometry, Matrix4, Mesh, MeshPhysicalMaterial, NoColorSpace, PlaneGeometry, Quaternion, RepeatWrapping,
  RingGeometry, SphereGeometry, SRGBColorSpace, TorusGeometry, TubeGeometry, Vector2, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { tuftedLeatherBack } from './companions';
import { blob } from './contactShadows';

/*
 * Foreground leather chair with a chunky hand-knitted cable throw tossed over its back.
 *
 * The knit is drawn stitch by stitch into a height field covering the whole throw (no repeats): rope and plait
 * cables of plied stockinette V-stitches crossing over and under each other, set in recessed reverse-stockinette
 * gutters, with seed-stitch selvedges and garter borders. The fall facing the room is worked in Nordic stranded
 * colourwork instead, charted stitch by stitch on a deep forest ground: a band of eight-pointed stars where it
 * turns over the top roll, a gold rampant lion between diamonds and a zigzag border. Elsewhere colour follows the
 * knitted rows, so the oatmeal and ochre hem stripes interlock stitch by stitch the way real stripes do. From the
 * height field come the albedo (heathered plies, tweed flecks, cavity shading), a detail normal map and the
 * low-frequency relief that displaces the mesh. The drape maps arc length across the throw onto weighted folds,
 * so the folds pull the width in instead of stretching the stitches. Rolled I-cord selvedges, shell fuzz for the
 * woolly halo and wrapped tassels finish it.
 */

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

const hash = (i: number, j: number) => {
  let h = (i * 374761393 + j * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};

const smooth = (t: number) => t * t * (3 - 2 * t);

// ---------------------------------------------------------------------------------------------------------------
// Gauge and layout
// ---------------------------------------------------------------------------------------------------------------

/** Super-bulky gauge: 18 mm stitches, 13 mm rows. */
const ST_W = 0.018;
const ROW_H = 0.013;
/** Stitches across the throw. */
const NC = 29;
/** Texture pixels per stitch / per row. */
const PX = 24;
const PY = 18;

/** Chair back dimensions the throw is shaped around (must match chairWithBlanket). */
const CH_W = 0.6;
const CH_H = 0.66;
const FRONT_DROP = 0.46; // the fall facing the room, long enough to carry the colourwork crest
const BACK_DROP = 0.24;
const R_OUT = 0.086; // half-depth of the throw's profile over the chair back
const R_UP = 0.038; // how far the top roll rises above the chair's top
const ARC = (Math.PI / 2) * (3 * (R_OUT + R_UP) - Math.sqrt((3 * R_OUT + R_UP) * (R_OUT + 3 * R_UP))); // half-ellipse over the top (Ramanujan)
const NR = Math.round((FRONT_DROP + ARC + BACK_DROP) / ROW_H);
const L = NR * ROW_H;

/** Moss heather, oatmeal, ochre, rust; then the colourwork's deep forest ground and old-gold contrast. */
const YARN = ['#64714a', '#c8b893', '#a5762f', '#7e4430', '#515f38', '#c7963f'].map((c) => new Color(c));
const YARN_SRGB = YARN.map((c) => c.clone().convertLinearToSRGB());

/**
 * Stranded-colourwork chart for the front fall, one character per stitch, top row first (toward the chair's top
 * roll). From the top: a gold-ruled band of Nordic stars where the fall turns over the top roll (the part the hero
 * cameras see), a gold rampant lion between diamonds, and a zigzag border above the garter hem.
 * `.` forest ground, `G` gold, `o` oatmeal, `r` rust (tongue and claws).
 */
const CHART = [
  '.............................',
  'GGGGGGGGGGGGGGGGGGGGGGGGGGGGG',
  '....o.........o.........o....',
  '.o..o..o...o..o..o...o..o..o.',
  '..o.o.o.....o.o.o.....o.o.o..',
  '...ooo...G...ooo...G...ooo...',
  '.oooGoooG.GoooGoooG.GoooGooo.',
  '...ooo...G...ooo...G...ooo...',
  '..o.o.o.....o.o.o.....o.o.o..',
  '.o..o..o...o..o..o...o..o..o.',
  '....o.........o.........o....',
  'GGGGGGGGGGGGGGGGGGGGGGGGGGGGG',
  '...........GG................',
  '..........GGGGG..............',
  '..o......GGGGGGG..........o..',
  '.o.o....GG.GGGGGG........o.o.',
  'o.G.o.GGGGGGGGGGG...GG..o.G.o',
  '.o.o...rrGGGGGGGG..GGGG..o.o.',
  '..o.....GGGGGGGGG...GG....o..',
  '...........GGGGGGG...G.......',
  '......GGGGGGGGGGGG...G.......',
  '......rG...GGGGGGG...G.......',
  '............GGGGGGG..G.......',
  '.......GGGGGGGGGGGG..G.......',
  '......rG.....GGGGGG..G.......',
  '..............GGGGG.G........',
  '..o...........GGGGGGG.....o..',
  '.o.o.........GGGGGGG.....o.o.',
  'o.G.o...GGGGGGGG.GGG....o.G.o',
  '.o.o...rGG.......GG......o.o.',
  '..o..............GG.......o..',
  '.................GG..........',
  '................rGGGG........',
  '.............................',
  'GGGGGGGGGGGGGGGGGGGGGGGGGGGGG',
  '..o...o...o...o...o...o...o..',
  '.o.o.o.o.o.o.o.o.o.o.o.o.o.o.',
  'o...o...o...o...o...o...o...o',
  'GGGGGGGGGGGGGGGGGGGGGGGGGGGGG',
  '.............................',
];
/** Rows of the front fall worked in colourwork stockinette, above the 4-row garter hem. */
const CW0 = 4;
const CW1 = CW0 + CHART.length;
const CHART_YARN: Record<string, number> = { '.': 4, G: 5, o: 1, r: 3 };

/** Yarn per row: garter borders in oatmeal; ochre and oatmeal stripes at the back hem; moss for the body. */
function yarnOfRow(row: number): number {
  const rd = Math.min(row, NR - 1 - row);
  if (rd < 4) return 1;
  if (row < CW1) return 0;
  if (rd === 5 || rd === 6 || rd === 7) return 2;
  if (rd === 9 || rd === 10) return 1;
  return 0;
}

/** Yarn of one stitch: the chart inside the colourwork band (col ≥ 0), else by row. */
function yarnAt(row: number, col: number): number {
  if (col >= 0 && row >= CW0 && row < CW1) return CHART_YARN[CHART[CW1 - 1 - row][Math.min(NC - 1, col)]] ?? 4;
  return yarnOfRow(row);
}

type Kind = 'seed' | 'purl' | 'rope' | 'ropeR' | 'braid';
const LAYOUT: [Kind, number][] = [['seed', 2], ['purl', 1], ['rope', 6], ['purl', 1], ['braid', 9], ['purl', 1], ['ropeR', 6], ['purl', 1], ['seed', 2]];
interface Panel { kind: Kind; x0: number; w: number; slots: number; period: number; dur: number; off: number; perms: number[][]; cross: { a: number; b: number; topFrom: number }[] }
const PANELS: Panel[] = [];
{
  let x0 = 0;
  for (const [kind, w] of LAYOUT) {
    const cable = kind === 'rope' || kind === 'ropeR' || kind === 'braid';
    const slots = kind === 'braid' ? 3 : 2;
    const period = kind === 'braid' ? 4 : 6;
    const dur = kind === 'braid' ? 3.2 : 4.6;
    const panel: Panel = { kind, x0, w, slots, period, dur, off: CW1 + 3 + (kind === 'ropeR' ? 3 : 0), perms: [], cross: [] };
    if (cable) {
      // perms[k][slot] = strand in that slot before crossing k. Rope cables always cross the same way (a twisted
      // rope, mirrored on the right-hand cable); the plait alternately carries an outer strand over the middle.
      let perm = Array.from({ length: slots }, (_, i) => i);
      for (let k = 0; k < Math.ceil(NR / period) + 2; k++) {
        panel.perms.push(perm.slice());
        const left = kind !== 'braid' || k % 2 === 0;
        const a = left ? 0 : 1;
        const b = a + 1;
        const topFrom = kind === 'rope' ? a : kind === 'ropeR' ? b : left ? 0 : 2;
        panel.cross.push({ a, b, topFrom });
        perm = perm.slice();
        [perm[a], perm[b]] = [perm[b], perm[a]];
      }
    }
    PANELS.push(panel);
    x0 += w;
  }
}
const panelAt = (cx: number) => {
  for (const p of PANELS) if (cx < p.x0 + p.w) return p;
  return PANELS[PANELS.length - 1];
};

// ---------------------------------------------------------------------------------------------------------------
// Stitch height functions (metric; heights ~0..1). They report the owning row and ply phase through S.
// ---------------------------------------------------------------------------------------------------------------

/** col is the owning stitch column inside the colourwork band (-1 elsewhere: colour follows the row). */
const S = { h: 0, row: 0, ply: 0, ao: 1, col: -1 };
const LEG_R = 0.27 * ST_W;

/** One yarn leg from a to b: rounded cross-section, two plies twisting along it. */
function leg(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / len2));
  const dx = px - (ax + vx * t);
  const dy = py - (ay + vy * t);
  const rr = LEG_R * (1 - 0.22 * Math.abs(t - 0.5));
  const d2 = dx * dx + dy * dy;
  if (d2 >= rr * rr) return 0;
  const across = (dx * -vy + dy * vx) / Math.sqrt(len2) / rr;
  S.ply = Math.sin(t * 15 + across * 2.6);
  return Math.sqrt(1 - d2 / (rr * rr)) * (0.86 + 0.14 * S.ply);
}

/** Stockinette V at local x (metres across a stitch cell) and row coordinate ry; `col` seeds per-stitch variation. */
function knitV(x: number, ry: number, col: number, accept?: (row: number) => boolean): number {
  const r0 = Math.floor(ry);
  let best = 0;
  let ply = 0;
  for (let owner = r0; owner >= r0 - 1; owner--) {
    if (accept && !accept(owner)) continue;
    const y = (ry - owner) * ROW_H;
    // Hand-knit unevenness: each stitch leans and sizes a touch differently.
    const j = hash(col * 31 + 7, owner * 17 + 3) - 0.5;
    const cxm = (0.5 + j * 0.08) * ST_W;
    const top = (1.12 + j * 0.1) * ROW_H;
    for (const bx of [0.06, 0.94]) {
      const h = leg(x, y, cxm, 0.02 * ROW_H, bx * ST_W, top);
      if (h > best) {
        best = h;
        ply = S.ply;
        S.row = owner;
      }
    }
  }
  S.ply = ply;
  return best;
}

/** Reverse-stockinette purl bumps (staggered half a stitch on alternate rows) at absolute stitch coordinate cx. */
function purl(cx: number, ry: number, accept?: (row: number, col: number) => boolean): number {
  const r0 = Math.floor(ry);
  let best = 0;
  let ply = 0;
  for (let owner = r0 - 1; owner <= r0 + 1; owner++) {
    const stagger = (owner & 1) * 0.5;
    const col = Math.round(cx - 0.5 - stagger);
    for (let c = col - 1; c <= col + 1; c++) {
      if (accept && !accept(owner, c)) continue;
      const j = hash(c * 13 + 1, owner * 29 + 5) - 0.5;
      const dx = (cx - (c + 0.5 + stagger + j * 0.08)) * ST_W;
      const dy = (ry - (owner + 0.5)) * ROW_H;
      // A purl bump is a little smile-shaped arc of yarn.
      const ex = dx / (0.6 * ST_W);
      const ey = (dy - ex * ex * 0.2 * ROW_H) / (0.56 * ROW_H);
      const q = ex * ex + ey * ey;
      if (q >= 1) continue;
      const pl = Math.sin(ex * 7 + ey * 2.4 + j * 6);
      const h = Math.sqrt(1 - q) * (0.86 + 0.14 * pl);
      if (h > best) {
        best = h;
        ply = pl;
        S.row = owner;
      }
    }
  }
  S.ply = ply;
  return best;
}

/** Height, owning row and ply phase of the throw's knitted face at stitch coordinate cx, row coordinate ry. */
function knitAt(cx: number, ry: number): void {
  const rd = Math.min(ry, NR - ry);
  const p = panelAt(cx);
  const col = Math.floor(cx);
  S.ao = 1;
  S.col = -1;
  if (ry >= CW0 && ry < CW1) {
    // Stranded colourwork: flat stockinette right across, contrast stitches a touch smaller where the floats
    // behind them draw the fabric in.
    const v = knitV((cx - col) * ST_W, ry, col);
    const c = yarnAt(S.row, col);
    S.h = 0.24 + 0.62 * v * (c === 4 || c === 0 ? 1 : 0.94);
    S.col = col;
    S.ao = 0.94;
    return;
  }
  if (rd < 4) {
    // Garter border: alternate rows of knit Vs and raised purl ridges.
    const k = 0.12 + 0.5 * knitV((cx - col) * ST_W, ry, col, (r) => (r & 1) === 0);
    const kr = S.row;
    const kp = S.ply;
    const pr = 0.22 + 0.62 * purl(cx, ry, (r) => (r & 1) === 1);
    if (k >= pr) Object.assign(S, { h: k, row: kr, ply: kp });
    else S.h = pr;
    return;
  }
  if (p.kind === 'seed') {
    const k = 0.15 + 0.55 * knitV((cx - col) * ST_W, ry, col, (r) => ((r + col) & 1) === 0);
    const kr = S.row;
    const kp = S.ply;
    const pr = 0.2 + 0.58 * purl(cx, ry, (r, c) => ((r + c) & 1) === 1);
    if (k >= pr) Object.assign(S, { h: k, row: kr, ply: kp });
    else S.h = pr;
    return;
  }
  // Recessed reverse-stockinette ground (the gutters, and between cable strands).
  let best = 0.1 + 0.45 * purl(cx, ry);
  let row = S.row;
  let ply = S.ply;
  let ao = 0.78;
  if (p.kind === 'purl') {
    Object.assign(S, { h: best, row, ply, ao });
    return;
  }
  const slotW = p.w / p.slots;
  const lx = cx - p.x0;
  // Cables cross only clear of the striped borders: the last crossing finishes 12 rows before the back hem.
  const kMax = Math.floor((NR - 12 - p.off - p.dur) / p.period);
  const rk = ry - p.off;
  let k = 0;
  let f = 0;
  let perm = p.perms[0];
  if (rk >= 0) {
    k = Math.floor(rk / p.period);
    if (k > kMax) perm = p.perms[kMax + 1];
    else {
      perm = p.perms[k];
      f = Math.max(0, Math.min(1, (rk - k * p.period) / p.dur));
    }
  }
  const cr = p.cross[k];
  const s = smooth(f);
  const ds = 6 * f * (1 - f) / p.dur; // d(smooth)/d(row)
  for (let slot = 0; slot < p.slots; slot++) {
    let from = slot;
    let to = slot;
    let bump = 0;
    if (f > 0 && f < 1 && (slot === cr.a || slot === cr.b)) {
      to = slot === cr.a ? cr.b : cr.a;
      bump = Math.sin(Math.PI * f) * (from === cr.topFrom ? 1 : -1);
    }
    const xc = (from + (to - from) * s + 0.5) * slotW;
    const slope = ((to - from) * slotW * ds * ST_W) / ROW_H;
    // Strand-local frame: across the strand, and along it (so the Vs turn with a crossing strand).
    const dxm = (lx - xc) * ST_W;
    const norm = Math.sqrt(1 + slope * slope);
    const a = dxm / norm / (slotW * ST_W * 0.5 * 1.02);
    if (Math.abs(a) >= 1) continue;
    const along = ry + (dxm * slope) / norm / ROW_H;
    const strand = perm[from] ?? from;
    const u = Math.max(0, Math.min(slotW - 1e-6, ((a / 1.02 + 1) / 2) * slotW));
    const sc = Math.floor(u);
    const v = knitV((u - sc) * ST_W, along, strand * 7 + sc + p.x0 * 3);
    const prof = Math.sqrt(1 - a * a);
    const h = 0.36 + 0.46 * prof + 0.5 * v * (0.55 + 0.45 * prof) + 0.42 * bump;
    if (h > best) {
      best = h;
      row = S.row;
      ply = S.ply;
      // Each strand rounds away into shadow at its edges; the under-strand is shaded where it dives.
      ao = (0.5 + 0.5 * prof) * (1 + Math.min(0, bump) * 0.4);
    }
  }
  Object.assign(S, { h: best, row, ply, ao });
}

// ---------------------------------------------------------------------------------------------------------------
// Texture baking
// ---------------------------------------------------------------------------------------------------------------

function boxBlur(src: Float32Array, W: number, H: number, r: number, wrapX: boolean): Float32Array {
  const tmp = new Float32Array(W * H);
  const out = new Float32Array(W * H);
  const n = 2 * r + 1;
  for (let y = 0; y < H; y++) {
    let acc = 0;
    const ix = (x: number) => (wrapX ? ((x % W) + W) % W : Math.max(0, Math.min(W - 1, x)));
    for (let x = -r; x <= r; x++) acc += src[y * W + ix(x)];
    for (let x = 0; x < W; x++) {
      tmp[y * W + x] = acc / n;
      acc += src[y * W + ix(x + r + 1)] - src[y * W + ix(x - r)];
    }
  }
  for (let x = 0; x < W; x++) {
    let acc = 0;
    const iy = (y: number) => Math.max(0, Math.min(H - 1, y));
    for (let y = -r; y <= r; y++) acc += tmp[iy(y) * W + x];
    for (let y = 0; y < H; y++) {
      out[y * W + x] = acc / n;
      acc += tmp[iy(y + r + 1) * W + x] - tmp[iy(y - r) * W + x];
    }
  }
  return out;
}

function canvasTex(d: ImageData, srgb: boolean, wrap: boolean): CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = d.width;
  cv.height = d.height;
  cv.getContext('2d')!.putImageData(d, 0, 0);
  const t = new CanvasTexture(cv);
  t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  t.wrapS = t.wrapT = wrap ? RepeatWrapping : ClampToEdgeWrapping;
  t.anisotropy = 8;
  return t;
}

/** Albedo and detail normal map from a height field plus per-pixel yarn index / ply phase. */
function bake(
  W: number, H: number, hgt: Float32Array, yarn: Uint8Array, ply: Float32Array, stitchId: Uint32Array, ao: Float32Array, pxM: number, pyM: number, wrap: boolean,
): { map: CanvasTexture; normal: CanvasTexture; low: Float32Array } {
  const low = boxBlur(boxBlur(hgt, W, H, 3, wrap), W, H, 3, wrap);
  const mid = boxBlur(boxBlur(hgt, W, H, 5, wrap), W, H, 5, wrap);
  const big = boxBlur(boxBlur(hgt, W, H, 10, wrap), W, H, 10, wrap);
  const col = new ImageData(W, H);
  const nrm = new ImageData(W, H);
  const at = (a: Float32Array, x: number, y: number) =>
    a[Math.max(0, Math.min(H - 1, y)) * W + (wrap ? ((x % W) + W) % W : Math.max(0, Math.min(W - 1, x)))];
  const AMP = 0.0042; // metres per height unit
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const h = hgt[i];
      const base = YARN_SRGB[yarn[i]];
      // Self-shadowing: dark gaps between yarn, and broad cavity shade where a stitch sits below its neighbours.
      const gap = 0.42 + 0.58 * Math.min(1, h * 2);
      // Contact shadow where a strand passes over another, and broad shade in the gutters.
      const cav = Math.max(0.5, 1 - Math.max(0, big[i] - h) * 1.1) * Math.max(0.55, 1 - Math.max(0, mid[i] - h) * 1.2) * ao[i];
      // Heathered plies (one a touch lighter and warmer), per-stitch dye variation and stray fibre noise.
      const pl = ply[i];
      const sid = stitchId[i];
      const k = gap * cav * (0.93 + 0.1 * pl) * (0.93 + 0.14 * hash(sid, 11)) * (0.95 + 0.1 * hash(x * 7 + 3, y * 13 + 1));
      let r = base.r * k * (1 + 0.04 * pl);
      let g = base.g * k;
      let b = base.b * k * (1 - 0.04 * pl);
      // Donegal-style tweed flecks in the moss.
      if (yarn[i] === 0 && h > 0.25) {
        const fx = hash(x >> 1, (y >> 2) + 911);
        if (fx < 0.004) {
          const fc = YARN_SRGB[fx < 0.0018 ? 2 : fx < 0.003 ? 3 : 1];
          r = (r + fc.r * k) * 0.5;
          g = (g + fc.g * k) * 0.5;
          b = (b + fc.b * k) * 0.5;
        }
      }
      col.data[i * 4] = Math.min(255, r * 255);
      col.data[i * 4 + 1] = Math.min(255, g * 255);
      col.data[i * 4 + 2] = Math.min(255, b * 255);
      col.data[i * 4 + 3] = 255;
      // Detail normal (high-passed: the mesh itself carries the low-frequency relief).
      const d = (xx: number, yy: number) => at(hgt, xx, yy) - at(low, xx, yy) * 0.85;
      const gx = ((d(x + 1, y) - d(x - 1, y)) * AMP) / (2 * pxM);
      const gy = ((d(x, y + 1) - d(x, y - 1)) * AMP) / (2 * pyM);
      const nx = -gx;
      const ny = gy;
      const l = Math.sqrt(nx * nx + ny * ny + 1);
      nrm.data[i * 4] = (nx / l * 0.5 + 0.5) * 255;
      nrm.data[i * 4 + 1] = (ny / l * 0.5 + 0.5) * 255;
      nrm.data[i * 4 + 2] = (1 / l * 0.5 + 0.5) * 255;
      nrm.data[i * 4 + 3] = 255;
    }
  }
  return { map: canvasTex(col, true, wrap), normal: canvasTex(nrm, false, wrap), low };
}

interface Knit { map: CanvasTexture; normal: CanvasTexture; low: Float32Array; W: number; H: number }
let knitCache: Knit | undefined;

/** The whole throw's face, one texel row per 1/PY of a knitted row; v = 0 at the front hem. */
function knitTextures(): Knit {
  if (knitCache) return knitCache;
  const W = NC * PX;
  const H = NR * PY;
  const hgt = new Float32Array(W * H);
  const yarn = new Uint8Array(W * H);
  const ply = new Float32Array(W * H);
  const sid = new Uint32Array(W * H);
  const ao = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const ry = NR - (y + 0.5) / PY;
    for (let x = 0; x < W; x++) {
      const cx = (x + 0.5) / PX;
      knitAt(cx, ry);
      const i = y * W + x;
      hgt[i] = S.h;
      const row = Math.max(0, Math.min(NR - 1, S.row));
      yarn[i] = yarnAt(row, S.col);
      ply[i] = S.ply;
      sid[i] = row * 64 + Math.floor(cx);
      ao[i] = S.ao;
    }
  }
  knitCache = { ...bake(W, H, hgt, yarn, ply, sid, ao, ST_W / PX, ROW_H / PY, false), W, H };
  return knitCache;
}

/** Low-pass knit relief (0 ≈ deep purl gutter → ~1.3 on a crossing cable) at a throw uv. */
function knitRelief(u: number, v: number): number {
  const { low, W, H } = knitTextures();
  const x = Math.max(0, Math.min(W - 1.001, u * W - 0.5));
  const y = Math.max(0, Math.min(H - 1.001, (1 - v) * H - 0.5));
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const h = (i: number, j: number) => low[j * W + i];
  return (h(x0, y0) * (1 - fx) + h(x0 + 1, y0) * fx) * (1 - fy) + (h(x0, y0 + 1) * (1 - fx) + h(x0 + 1, y0 + 1) * fx) * fy;
}

let cordCache: { map: CanvasTexture; normal: CanvasTexture } | undefined;
/** Repeating stockinette tile (4 stitches × 4 rows) in oatmeal for the rolled I-cord selvedges. */
function cordTextures() {
  if (cordCache) return cordCache;
  const C = 4;
  const RW = 4;
  const W = C * PX;
  const H = RW * PY;
  const hgt = new Float32Array(W * H);
  const yarn = new Uint8Array(W * H).fill(1);
  const ply = new Float32Array(W * H);
  const sid = new Uint32Array(W * H);
  for (let y = 0; y < H; y++) {
    const ry = RW - (y + 0.5) / PY;
    for (let x = 0; x < W; x++) {
      const cx = (x + 0.5) / PX;
      const col = Math.floor(cx);
      // Wrap rows so the tile repeats along the cord.
      const v = knitV((cx - col) * ST_W, ry < 1 ? ry + RW : ry, col);
      const i = y * W + x;
      hgt[i] = 0.1 + 0.8 * v;
      ply[i] = S.ply;
      sid[i] = ((S.row % RW) + RW) % RW * 8 + col;
    }
  }
  const { map, normal } = bake(W, H, hgt, yarn, ply, sid, new Float32Array(W * H).fill(1), ST_W / PX, ROW_H / PY, true);
  cordCache = { map, normal };
  return cordCache;
}

let fibreCache: CanvasTexture | undefined;
/** Stray wool fibres (white on black) for the fuzz shells' alpha. */
function fibreTexture(): CanvasTexture {
  if (fibreCache) return fibreCache;
  const N = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, N, N);
  const r = rng(91);
  g.lineCap = 'round';
  for (let i = 0; i < 1500; i++) {
    const x = r() * N;
    const y = r() * N;
    const a = r() * Math.PI * 2;
    const len = 5 + r() * 16;
    const bend = (r() - 0.5) * 0.9;
    g.strokeStyle = `rgba(255,255,255,${0.35 + r() * 0.65})`;
    g.lineWidth = 0.6 + r() * 0.8;
    for (const ox of [-N, 0, N]) {
      for (const oy of [-N, 0, N]) {
        g.beginPath();
        g.moveTo(x + ox, y + oy);
        g.quadraticCurveTo(
          x + ox + Math.cos(a + bend) * len * 0.5, y + oy + Math.sin(a + bend) * len * 0.5,
          x + ox + Math.cos(a) * len, y + oy + Math.sin(a) * len,
        );
        g.stroke();
      }
    }
  }
  const t = new CanvasTexture(cv);
  t.colorSpace = NoColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  fibreCache = t;
  return t;
}

let plyCache: CanvasTexture | undefined;
/** Two-ply twist normal map for loose fringe strands (u along the strand, v around it). */
function plyNormal(): CanvasTexture {
  if (plyCache) return plyCache;
  const W = 128;
  const H = 32;
  const d = new ImageData(W, H);
  const twists = 7;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const ph = 2 * Math.PI * (x / W * twists + y / H * 2);
      const g = Math.cos(ph) * 0.9; // derivative of the groove profile
      const nx = -g * (twists / W) * 40;
      const ny = -g * (2 / H) * 40;
      const l = Math.sqrt(nx * nx + ny * ny + 1);
      const i = (y * W + x) * 4;
      d.data[i] = (nx / l * 0.5 + 0.5) * 255;
      d.data[i + 1] = (ny / l * 0.5 + 0.5) * 255;
      d.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
      d.data[i + 3] = 255;
    }
  }
  plyCache = canvasTex(d, false, true);
  return plyCache;
}

// ---------------------------------------------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------------------------------------------

/**
 * Thickens a grid surface into a slab: top, bottom (offset along -normal by `thick(i)`) and a rim joining them.
 * Returns the slab plus the top face's smooth (pre-relief) normals and index count, for the fuzz shells.
 */
function solidify(top: PlaneGeometry, nx: number, ny: number, thick: (i: number) => number, relief: (i: number) => number) {
  top.computeVertexNormals();
  const p = top.attributes.position;
  const n = top.attributes.normal;
  const uv = top.attributes.uv;
  const N = p.count;
  const pos = new Float32Array(N * 6);
  const uvs = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    const t = thick(i);
    const lift = relief(i);
    for (let k = 0; k < 3; k++) {
      const pv = p.array[i * 3 + k];
      const nv = n.array[i * 3 + k];
      pos[i * 3 + k] = pv + nv * lift;
      pos[(N + i) * 3 + k] = pv - nv * t;
    }
    uvs.set([uv.getX(i), uv.getY(i)], i * 2);
    uvs.set([uv.getX(i), uv.getY(i)], (N + i) * 2);
  }
  const idx: number[] = [];
  const src = top.index!.array;
  for (let k = 0; k < src.length; k += 3) idx.push(src[k], src[k + 1], src[k + 2]);
  const topCount = idx.length;
  for (let k = 0; k < src.length; k += 3) idx.push(src[k] + N, src[k + 2] + N, src[k + 1] + N);
  const g1 = nx + 1;
  const ring: number[] = [];
  for (let x = 0; x <= nx; x++) ring.push(x);
  for (let y = 1; y <= ny; y++) ring.push(y * g1 + nx);
  for (let x = nx - 1; x >= 0; x--) ring.push(ny * g1 + x);
  for (let y = ny - 1; y >= 1; y--) ring.push(y * g1);
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const centre = new Vector3();
  for (let i = 0; i < N; i++) centre.add(a.fromArray(pos, i * 3));
  centre.multiplyScalar(1 / N);
  for (let k = 0; k < ring.length; k++) {
    const i0 = ring[k];
    const i1 = ring[(k + 1) % ring.length];
    a.fromArray(pos, i0 * 3);
    b.fromArray(pos, i1 * 3);
    c.fromArray(pos, (i0 + N) * 3);
    const fn = b.clone().sub(a).cross(c.clone().sub(a));
    const out = a.clone().add(b).multiplyScalar(0.5).sub(centre);
    if (fn.dot(out) >= 0) idx.push(i0, i1, i1 + N, i0, i1 + N, i0 + N);
    else idx.push(i0, i1 + N, i1, i0, i0 + N, i1 + N);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('uv', new BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return { geo: g, smoothN: Float32Array.from(n.array as Float32Array), topCount, N };
}

/** Fuzz: a few translucent shells of stray fibres above a surface; they pile up into a soft halo at grazing angles. */
function fuzzShells(
  pos: ArrayLike<number>, nrm: ArrayLike<number>, uv: ArrayLike<number>, offN: ArrayLike<number>, count: number, index: ArrayLike<number>,
  map: CanvasTexture, fibreRepeat: Vector2, step: number,
): Mesh[] {
  const out: Mesh[] = [];
  const LAYERS = 4;
  for (let s = 1; s <= LAYERS; s++) {
    const p = new Float32Array(count * 3);
    for (let i = 0; i < count * 3; i++) p[i] = pos[i] + offN[i] * step * s;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(p, 3));
    g.setAttribute('normal', new BufferAttribute(Float32Array.from({ length: count * 3 }, (_, i) => nrm[i]), 3));
    g.setAttribute('uv', new BufferAttribute(Float32Array.from({ length: count * 2 }, (_, i) => uv[i]), 2));
    g.setIndex(Array.from(index));
    const fib = fibreTexture().clone();
    fib.repeat.copy(fibreRepeat);
    fib.offset.set(s * 0.37, s * 0.61);
    fib.rotation = s * 1.3;
    fib.needsUpdate = true;
    const m = new MeshPhysicalMaterial({
      map,
      alphaMap: fib,
      transparent: true,
      opacity: 0.8 - s * 0.15,
      depthWrite: false,
      roughness: 1,
      sheen: 1,
      sheenRoughness: 0.35,
      sheenColor: new Color('#d8ccb0'),
      side: FrontSide,
    });
    const mesh = new Mesh(g, m);
    mesh.renderOrder = 5 + s;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    out.push(mesh);
  }
  return out;
}

/** Tapered tube along a curve (fringe strands), with uv u along / v around and a flat vertex colour. */
function strand(points: Vector3[], r0: number, r1: number, colour: Color): BufferGeometry {
  const curve = new CatmullRomCurve3(points);
  const SEG = 10;
  const RAD = 5;
  const g = new TubeGeometry(curve, SEG, 1, RAD, false);
  const p = g.attributes.position;
  const c = new Vector3();
  for (let i = 0; i <= SEG; i++) {
    const t = i / SEG;
    curve.getPointAt(t, c);
    // Plump through the body, thinning and fraying at the cut end.
    const r = r0 + (r1 - r0) * smooth(Math.max(0, (t - 0.55) / 0.45));
    for (let j = 0; j <= RAD; j++) {
      const k = i * (RAD + 1) + j;
      p.setXYZ(k, c.x + (p.getX(k) - c.x) * r, c.y + (p.getY(k) - c.y) * r, c.z + (p.getZ(k) - c.z) * r);
    }
  }
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) col.set([colour.r, colour.g, colour.b], i * 3);
  g.setAttribute('color', new BufferAttribute(col, 3));
  return g;
}

const withColour = (g: BufferGeometry, c: Color) => {
  const col = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < col.length; i += 3) col.set([c.r, c.g, c.b], i);
  g.setAttribute('color', new BufferAttribute(col, 3));
  return g;
};

/**
 * The rest of the club chair around the tufted back (whose cushion faces +z, the seat side; local y = 0 is the
 * back's foot, 0.38 m off the floor): a seat cushion on a leather-covered base, scroll arms rolled outward with
 * pleated fronts and piping, and turned walnut bun feet down to the floor. Leather parts are one merged mesh.
 */
function clubChairBody(w: number, leather: MeshPhysicalMaterial): Group {
  const g = new Group();
  g.name = 'chair_body';
  const FLOOR = -0.38;
  const parts: BufferGeometry[] = [];
  const at = (geo: BufferGeometry, x: number, y: number, z: number) => parts.push((geo.index ? geo.toNonIndexed() : geo).translate(x, y, z));
  const armW = 0.11;
  const outerX = w / 2 + armW;
  const zBack = -0.07;
  const zFront = 0.5;
  // Plinth: the leather-wrapped base box under seat and arms, its top hidden by the cushion.
  at(new RoundedBoxGeometry(2 * outerX, 0.24, zFront - zBack, 4, 0.025), 0, FLOOR + 0.07 + 0.12, (zBack + zFront) / 2);
  // Seat cushion, crowned a little.
  const seat = new RoundedBoxGeometry(w - 0.004, 0.11, zFront - 0.035, 5, 0.04);
  const sp = seat.attributes.position;
  for (let i = 0; i < sp.count; i++) {
    if (sp.getY(i) > 0) sp.setY(i, sp.getY(i) + 0.012 * (1 - (sp.getX(i) / (w / 2)) ** 2) * (1 - ((sp.getZ(i) / ((zFront - 0.035) / 2)) ** 2)));
  }
  seat.computeVertexNormals();
  at(seat, 0, FLOOR + 0.31 + 0.055, (0.035 + zFront) / 2);
  // Deck behind the cushion, under the back.
  at(new RoundedBoxGeometry(w, 0.1, 0.1, 3, 0.02), 0, FLOOR + 0.31 + 0.04, -0.015);
  const armTop = 0.29;
  const rollR = 0.058;
  for (const s of [-1, 1]) {
    const xc = s * (w / 2 + armW / 2);
    // Arm panel from the plinth up to the roll.
    const panelH = armTop - (FLOOR + 0.31);
    at(new RoundedBoxGeometry(armW - 0.01, panelH, zFront - zBack - 0.02, 4, 0.02), xc, FLOOR + 0.31 + panelH / 2, (zBack + zFront) / 2 - 0.01);
    // The roll, swelling outward over the panel.
    const roll = new CylinderGeometry(rollR, rollR, zFront - zBack - 0.02, 28, 1, true).rotateX(Math.PI / 2);
    at(roll, xc + s * 0.012, armTop, (zBack + zFront) / 2 - 0.01);
    // Pleated scroll faces at both ends of the roll, pulled into a button at the centre.
    for (const e of [-1, 1]) {
      const face = new RingGeometry(0.003, rollR, 32, 6);
      const fp = face.attributes.position;
      for (let i = 0; i < fp.count; i++) {
        const fx = fp.getX(i);
        const fy = fp.getY(i);
        const rr = Math.hypot(fx, fy) / rollR;
        const a = Math.atan2(fy, fx);
        fp.setZ(i, 0.012 * Math.sin(rr * Math.PI * 0.5) + 0.004 * Math.abs(Math.sin(a * 7)) * rr * (1 - rr * 0.6));
      }
      face.computeVertexNormals();
      if (e < 0) face.rotateY(Math.PI);
      at(face, xc + s * 0.012, armTop, e > 0 ? zFront - 0.02 : zBack);
      // Piping welt round the scroll.
      at(new TorusGeometry(rollR, 0.0045, 6, 40), xc + s * 0.012, armTop, e > 0 ? zFront - 0.02 : zBack);
    }
  }
  const bodyGeo = mergeGeometries(parts.map((p) => {
    for (const k of Object.keys(p.attributes)) if (!['position', 'normal', 'uv'].includes(k)) p.deleteAttribute(k);
    return p;
  }), false)!;
  // Box-project the hide so the crackle keeps one scale (~0.35 m per tile) on every panel, instead of one whole
  // texture stretched over each face of each part.
  {
    const pos = bodyGeo.attributes.position;
    const nrm = bodyGeo.attributes.normal;
    const uvA = bodyGeo.attributes.uv;
    const T = 1 / 0.35;
    for (let i = 0; i < pos.count; i++) {
      const ax = Math.abs(nrm.getX(i));
      const ay = Math.abs(nrm.getY(i));
      const az = Math.abs(nrm.getZ(i));
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      if (ax >= ay && ax >= az) uvA.setXY(i, z * T + 0.31, y * T);
      else if (ay >= az) uvA.setXY(i, x * T + 0.57, z * T);
      else uvA.setXY(i, x * T, y * T + 0.13);
    }
  }
  const body = new Mesh(bodyGeo, leather);
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);
  // Turned walnut bun feet.
  const footMat = new MeshPhysicalMaterial({ color: '#2e180c', roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.4 });
  const footGeo = new LatheGeometry([[0, 0], [0.024, 0], [0.032, 0.012], [0.034, 0.03], [0.028, 0.05], [0.022, 0.058], [0.026, 0.07], [0, 0.07]].map(([x, y]) => new Vector2(x, y)), 18);
  for (const x of [-outerX + 0.05, outerX - 0.05]) {
    for (const z of [zBack + 0.05, zFront - 0.05]) {
      const f = new Mesh(footGeo, footMat);
      f.position.set(x, FLOOR, z);
      f.castShadow = true;
      g.add(f);
    }
  }
  // Contact shadow on the floorboards: a wide soft penumbra and a darker core under the plinth, where the 7 cm gap
  // above the floor sees almost no light.
  const zMid = (zBack + zFront) / 2;
  for (const [sw, sd, op] of [[2 * outerX * 1.45, (zFront - zBack) * 1.5, 0.45], [2 * outerX * 1.05, (zFront - zBack) * 1.08, 0.6]] as const) {
    const b = blob(sw, sd, op);
    b.position.set(0, FLOOR + 0.0015, zMid);
    g.add(b);
  }
  return g;
}

export function chairWithBlanket(): Group {
  const g = new Group();
  const w = CH_W;
  const h = CH_H;
  const d = 0.12;
  const back = tuftedLeatherBack(w, h, d);
  g.add(back.group);
  // Old hide: a dry, waxed finish rather than a lacquer. A strong clearcoat on the big curved arms read as plastic.
  back.leather.clearcoat = 0.22;
  back.leather.clearcoatRoughness = 0.55;
  back.leather.sheen = 0.5;
  // Grain relief from the crackle itself: hairline cracks sink, the pebbled hide catches the lamp in tiny points
  // rather than one smooth plastic sweep.
  back.leather.bumpMap = back.leather.map;
  back.leather.bumpScale = 2.5;
  // The crackle's roughness map runs ~0.35-0.6: wet-look. Scaled up, worn hide sits at ~0.55-0.95.
  back.leather.roughness = 1.6;
  g.add(clubChairBody(w, back.leather));

  // ---- Drape -------------------------------------------------------------------------------------------------
  // The throw is a strip following the chair's profile (front drop, over the top roll, back drop), shifted so it
  // overhangs the chair's right-hand edge and slumps over it.
  const bw = NC * ST_W;
  const OFFX = 0.1;
  const frontDrop = L - ARC - BACK_DROP; // what is left after the rows land on the top and back
  const nx = NC * 6;
  const ns = NR * 3;
  const geo = new PlaneGeometry(bw, L, nx, ns);
  const p = geo.attributes.position;
  const uv = geo.attributes.uv;
  const g1 = nx + 1;
  const r = rng(5);
  const ph = Array.from({ length: 6 }, () => r() * 6.28);
  // Heavy wool falls in a few deep rounded folds that rest against the chair between them; they grow toward the
  // hems as the weight below pulls on less and less fabric.
  const foldShape = (X: number, hang: number) =>
    Math.max(0, Math.sin(X * 34 + ph[0] + hang * 0.8 + Math.sin(X * 9 + ph[4]) * 0.9)) ** 1.5 +
    0.4 * (0.5 + 0.5 * Math.sin(X * 63 + ph[1] - hang * 1.4)) +
    0.08 * (0.5 + 0.5 * Math.sin(X * 131 + ph[2] + hang * 2));
  const rowX = new Float32Array(nx + 1);
  const rowF = new Float32Array(nx + 1);
  for (let iy = 0; iy <= ns; iy++) {
    const s = (iy / ns) * L; // 0 at the front hem → L at the back hem
    let hang: number;
    let region: 0 | 1 | 2;
    if (s < frontDrop) {
      hang = 1 - s / frontDrop;
      region = 0;
    } else if (s < frontDrop + ARC) {
      hang = 0;
      region = 1;
    } else {
      hang = (s - frontDrop - ARC) / BACK_DROP;
      region = 2;
    }
    const A = 0.032 * hang ** 0.9 + 0.004;
    const F = (X: number) => A * foldShape(X, hang);
    // Arc length across → position across: fold depth pulls the width in instead of stretching the knit.
    for (const dir of [1, -1]) {
      let X = 0;
      let arcLen = 0;
      let prev = F(0);
      const dX = 0.0006 * dir;
      for (let ix = nx / 2; ix >= 0 && ix <= nx; ix += dir) {
        const target = Math.abs((ix / nx) * bw - bw / 2);
        for (;;) {
          const f = F(X + dX);
          const seg = Math.hypot(dX, f - prev);
          if (arcLen + seg >= target) {
            const k = (target - arcLen) / seg;
            rowX[ix] = X + dX * k;
            rowF[ix] = prev + (f - prev) * k;
            break;
          }
          arcLen += seg;
          X += dX;
          prev = f;
        }
      }
    }
    for (let ix = 0; ix <= nx; ix++) {
      const i = iy * g1 + ix;
      const X = rowX[ix];
      const xn = (ix / nx) * 2 - 1;
      uv.setXY(i, ix / nx, s / L);
      let y: number;
      let z: number;
      let ny = 0;
      let nz = 1;
      if (region === 0) {
        y = h - 0.012 - frontDrop + s;
        z = R_OUT;
      } else if (region === 1) {
        const a = ((s - frontDrop) / (ARC)) * Math.PI;
        y = h - 0.012 + Math.sin(a) * R_UP;
        z = Math.cos(a) * R_OUT;
        const nn = Math.hypot(Math.sin(a) / R_UP, Math.cos(a) / R_OUT);
        ny = Math.sin(a) / R_UP / nn;
        nz = Math.cos(a) / R_OUT / nn;
      } else {
        y = h - 0.012 - (s - frontDrop - ARC);
        z = -R_OUT;
        nz = -1;
      }
      // Folds bulge outward from the chair; over the top the knit just puffs a little where it bunches.
      let out = rowF[ix];
      if (region === 1) out += 0.003 * (0.5 + 0.5 * Math.sin(X * 31 + ph[3])) * Math.sin(((s - frontDrop) / (ARC)) * Math.PI);
      y += ny * out;
      z += nz * out;
      // Round the chair's curved back, then slump over its right-hand edge.
      const xw = X + OFFX;
      const over = Math.max(0, Math.abs(xw) - (w / 2 - 0.035));
      const wrap = (Math.min(Math.abs(xw), w / 2) / (w / 2)) ** 2 * 0.035 + over * 0.9;
      const hw = hang ** 1.3;
      z -= Math.sign(nz || 1) * wrap * (region === 1 ? Math.abs(nz) : 1);
      y -= over * over * (region === 1 ? 9 : 3);
      // Weighted hems: corners sag, the hem dips under the folds, and the throw hangs a little askew.
      y -= (xn * xn * 0.03 + (xn + 1) * 0.018 + rowF[ix] * 0.35) * hw;
      p.setXYZ(i, X, y, z);
    }
  }

  // Wind the strip so its front face (the knit side) points away from the chair.
  geo.computeVertexNormals();
  const probe = Math.round(ns * 0.05) * g1 + nx / 2;
  if (geo.attributes.normal.getZ(probe) < 0) {
    const ia = geo.index!.array;
    for (let k = 0; k < ia.length; k += 3) [ia[k + 1], ia[k + 2]] = [ia[k + 2], ia[k + 1]];
  }

  // ---- Knitted slab --------------------------------------------------------------------------------------------
  const knit = knitTextures();
  const blanketMat = new MeshPhysicalMaterial({
    map: knit.map,
    normalMap: knit.normal,
    normalScale: new Vector2(1, 1),
    roughness: 0.94,
    sheen: 1,
    sheenRoughness: 0.36,
    sheenColor: new Color('#ffffff'),
    sheenColorMap: knit.map, // wool sheen takes the colour of the fibres
    specularIntensity: 0.18,
    side: DoubleSide,
  });
  // A plump 14 mm body, thicker at the garter hems; the face is displaced by the low-passed stitch relief
  // (cables stand ~6 mm proud of the purl gutters), easing off at the very edges.
  const edgeOf = (i: number) => {
    const ix = i % g1;
    const iy = Math.floor(i / g1);
    return Math.min(ix / 6, (nx - ix) / 6, iy / 3, (ns - iy) / 3); // in stitches / rows
  };
  const slab = solidify(
    geo, nx, ns,
    (i) => 0.013 + 0.008 * Math.max(0, 1 - Math.min(Math.floor(i / g1), ns - Math.floor(i / g1)) / 12),
    (i) => (knitRelief(uv.getX(i), uv.getY(i)) - 0.45) * 0.0062 * Math.min(1, edgeOf(i) / 0.6),
  );
  const blanket = new Mesh(slab.geo, blanketMat);
  // No shadow casting: at the front of the room it shades nothing in shot, and the dense knit mesh would be
  // drawn into every shadow map (six times for the lamp's cube map).
  blanket.castShadow = false;
  blanket.receiveShadow = true;
  const holder = new Group();
  holder.position.set(OFFX, 0, 0);
  holder.rotation.y = 0.04;
  g.add(holder);
  holder.add(blanket);

  const sp = slab.geo.attributes.position.array;
  const sn = slab.geo.attributes.normal.array;
  const suv = slab.geo.attributes.uv.array;
  const topIndex = (slab.geo.index!.array as ArrayLike<number>);
  const topIdx = Array.from({ length: slab.topCount }, (_, k) => topIndex[k]);
  for (const m of fuzzShells(sp, sn, suv, slab.smoothN, slab.N, topIdx, knit.map, new Vector2(NC * ST_W / 0.05, L / 0.05), 0.0012)) holder.add(m);

  // ---- Rolled I-cord selvedges ----------------------------------------------------------------------------------
  const mid = (i: number) => new Vector3().fromArray(sp, i * 3).add(new Vector3().fromArray(sp, (i + slab.N) * 3)).multiplyScalar(0.5);
  const cord = cordTextures();
  const CORD_R = 0.0095;
  const cordGeos: BufferGeometry[] = [];
  for (const side of [0, nx]) {
    const inner = side === 0 ? 4 : nx - 4;
    const pts: Vector3[] = [];
    for (let iy = 0; iy <= ns; iy += 3) {
      const e = mid(iy * g1 + side);
      const outward = e.clone().sub(mid(iy * g1 + inner)).normalize();
      pts.push(e.addScaledVector(outward, CORD_R * 0.35));
    }
    const curve = new CatmullRomCurve3(pts);
    const segs = NR * 2;
    const tube = new TubeGeometry(curve, segs, CORD_R, 12, false);
    // Stockinette running along the cord: u around → 4 stitches round the cord, v along → rows.
    const tuv = tube.attributes.uv;
    const len = curve.getLength();
    for (let k = 0; k < tuv.count; k++) tuv.setXY(k, tuv.getY(k), (tuv.getX(k) * len) / ROW_H / 4);
    cordGeos.push(tube);
    // Tuck the cord's ends in with a round knot.
    for (const t of [0, 1]) {
      const ball = new SphereGeometry(CORD_R * 1.05, 12, 8);
      const at = curve.getPointAt(t);
      ball.translate(at.x, at.y, at.z);
      cordGeos.push(ball);
    }
  }
  const cordGeo = mergeGeometries(cordGeos, false)!;
  const cordMap = cord.map.clone();
  const cordNormal = cord.normal.clone();
  cordMap.needsUpdate = cordNormal.needsUpdate = true;
  const cordMat = new MeshPhysicalMaterial({
    map: cordMap, normalMap: cordNormal, roughness: 0.94, sheen: 1, sheenRoughness: 0.42, sheenColor: new Color('#ffffff'), sheenColorMap: cordMap, specularIntensity: 0.18,
  });
  const cordMesh = new Mesh(cordGeo, cordMat);
  cordMesh.castShadow = false;
  cordMesh.receiveShadow = true;
  holder.add(cordMesh);
  {
    const cp = cordGeo.attributes.position.array;
    const cn = cordGeo.attributes.normal.array;
    const cu = cordGeo.attributes.uv.array;
    for (const m of fuzzShells(cp, cn, cu, cn, cordGeo.attributes.position.count, cordGeo.index!.array, cordMap, new Vector2(1, 1), 0.0008)) holder.add(m);
  }

  // ---- Tassels -----------------------------------------------------------------------------------------------
  // Each tassel is a bundle of plied strands looped through the garter hem, wrapped in ochre a little below it,
  // then hanging free under gravity, splaying and fraying toward the cut ends.
  const tassels: BufferGeometry[] = [];
  const tr = rng(17);
  const down = new Vector3(0, -1, 0);
  const T = 14;
  const tmp = new Matrix4();
  const q = new Quaternion();
  for (const row of [0, ns]) {
    for (let t = 0; t < T; t++) {
      const ix = Math.round(((t + 0.5) / T) * nx);
      const i = row * g1 + ix;
      const anchor = mid(i);
      const nOut = new Vector3().fromArray(sn, i * 3);
      nOut.y = 0;
      nOut.normalize();
      const lean = nOut.clone().multiplyScalar(0.12 + tr() * 0.06).add(new Vector3((tr() - 0.5) * 0.12, 0, 0));
      const dir = down.clone().add(lean).normalize();
      const wrapAt = anchor.clone().addScaledVector(dir, 0.02);
      const len = 0.07 + tr() * 0.022;
      const yarnIdx = t % 2 === 0 ? 1 : 0;
      const side = new Vector3().crossVectors(dir, nOut).normalize();
      const STRANDS = 10;
      for (let k = 0; k < STRANDS; k++) {
        const a = (k / STRANDS) * Math.PI * 2 + tr() * 0.5;
        const ring = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(nOut, Math.sin(a) * 0.6);
        const splay = 0.6 + tr() * 1.1;
        const sway = new Vector3((tr() - 0.5) * 0.008, 0, (tr() - 0.5) * 0.005);
        const sl = len * (0.86 + tr() * 0.24);
        const pts = [
          anchor.clone().addScaledVector(ring, 0.0035).addScaledVector(dir, -0.004),
          anchor.clone().addScaledVector(ring, 0.0045).addScaledVector(dir, 0.008),
          wrapAt.clone().addScaledVector(ring, 0.0028),
          wrapAt.clone().addScaledVector(dir, sl * 0.45).addScaledVector(ring, 0.0048 * splay).add(sway),
          wrapAt.clone().addScaledVector(dir, sl).addScaledVector(ring, 0.011 * splay).addScaledVector(sway, 2.2),
        ];
        const c = YARN[yarnIdx].clone().multiplyScalar(0.88 + tr() * 0.2);
        tassels.push(strand(pts, 0.0023, 0.0014, c));
      }
      // Wrapping round the neck of the tassel.
      const band = new CylinderGeometry(0.0058, 0.0062, 0.007, 12, 1, false);
      q.setFromUnitVectors(new Vector3(0, 1, 0), dir.clone().negate());
      band.applyMatrix4(tmp.compose(wrapAt, q, new Vector3(1, 1, 1)));
      tassels.push(withColour(band, YARN[2].clone().multiplyScalar(0.9)));
    }
  }
  const fringe = new Mesh(
    mergeGeometries(tassels, false)!,
    new MeshPhysicalMaterial({
      vertexColors: true, normalMap: plyNormal(), normalScale: new Vector2(0.35, 0.35), roughness: 0.95,
      sheen: 1, sheenRoughness: 0.4, sheenColor: new Color('#cdbf9e'), specularIntensity: 0.18, side: DoubleSide,
    }),
  );
  fringe.castShadow = false;
  fringe.receiveShadow = true;
  holder.add(fringe);

  g.name = 'chair';
  return g;
}
