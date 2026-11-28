import {
  CanvasTexture, Matrix4, Mesh, MeshStandardMaterial, NoColorSpace, PlaneGeometry, SRGBColorSpace, Vector3, type BufferGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { paintKana } from '../render/katakana';
import catKnightUrl from '../../assets/channels/cat-knight.jpg';
import redEyeUrl from '../../assets/channels/red-eye.jpg';
import knightUrl from '../../assets/channels/knight.jpg';
import lichUrl from '../../assets/channels/lich.jpg';
import vampiresUrl from '../../assets/channels/vampires.jpg';
import eyesUrl from '../../assets/channels/glitch-eyes.jpg';
import oniUrl from '../../assets/art/oni.jpg';

/**
 * Sticker-bombing for the CRT wall. One shared atlas of die-cut vinyl and paper stickers (anime
 * portraits cut from the wall's own art, katakana, hazard tape, a 1985 sunset, an inspection label
 * with a barcode, a pixel skull, a lucky cat...), each with its white cut border, wear and the odd
 * peeling corner. `stickerBomb` scatters them over a set's free front and side areas (never over the
 * bezel, knobs, plate or LEDs), a few overlapping like a real collection, merged into one mesh per set.
 */

type Rand = () => number;
function mulberry(seed: number): Rand {
  let a = (Math.imul(seed + 7, 2246822519) >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Ctx = CanvasRenderingContext2D;
const COARSE = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
const COLS = 8;
const ROWS = 4;
const CELL = COARSE ? 128 : 256;
const AW = COLS * CELL;
const AH = ROWS * CELL;
const WHITE = '#f5f1e8';

interface Design {
  /** Real size in metres. */
  w: number;
  h: number;
  /** Matte paper instead of glossy vinyl. */
  paper?: boolean;
  /** Rectangular cut: can peel at a corner. */
  rect?: boolean;
  /** Fit for the side panels only (too big for a chin). */
  big?: boolean;
  /** Embossed label tape (no die-cut margin). */
  dymo?: boolean;
  draw(c: Ctx, W: number, H: number, b: number): void;
  img?: { url: string; fx: number; fy: number; shape: 'round' | 'rect' | 'caption'; caption?: string };
}

function rr(c: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}
function circle(c: Ctx, x: number, y: number, r: number): void {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
}
/** White die-cut margin around the current path, then clip to it for the print. */
function cut(c: Ctx, b: number, fill = WHITE): void {
  c.lineJoin = 'round';
  c.lineWidth = b * 2;
  c.strokeStyle = fill;
  c.stroke();
  c.fillStyle = fill;
  c.fill();
  c.clip();
}
function text(c: Ctx, s: string, x: number, y: number, size: number, color: string, opts: { font?: string; align?: CanvasTextAlign; maxW?: number; italic?: boolean } = {}): void {
  c.fillStyle = color;
  c.font = `${opts.italic ? 'italic ' : ''}${opts.font ?? '900'} ${size}px "Segoe UI", "Arial Black", Arial, sans-serif`;
  c.textAlign = opts.align ?? 'center';
  c.textBaseline = 'middle';
  c.fillText(s, x, y, opts.maxW);
}
function silk(c: Ctx, s: string, x: number, y: number, size: number, color: string, maxW?: number): void {
  c.fillStyle = color;
  c.font = `${size}px Silkscreen, "Courier New", monospace`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(s, x, y, maxW);
}

const DESIGNS: Design[] = [
  // --- Anime portraits cut from the wall's art (painted once the images load) ---
  { w: 0.05, h: 0.05, big: true, draw() {}, img: { url: redEyeUrl, fx: 0.52, fy: 0.42, shape: 'round' } },
  { w: 0.046, h: 0.06, big: true, rect: true, draw() {}, img: { url: vampiresUrl, fx: 0.33, fy: 0.4, shape: 'caption', caption: '1985' } },
  { w: 0.044, h: 0.044, big: true, draw() {}, img: { url: catKnightUrl, fx: 0.3, fy: 0.32, shape: 'round' } },
  { w: 0.05, h: 0.038, big: true, rect: true, draw() {}, img: { url: knightUrl, fx: 0.4, fy: 0.42, shape: 'rect' } },
  { w: 0.04, h: 0.052, rect: true, draw() {}, img: { url: lichUrl, fx: 0.5, fy: 0.4, shape: 'caption', caption: 'LICH' } },
  { w: 0.036, h: 0.036, draw() {}, img: { url: eyesUrl, fx: 0.5, fy: 0.4, shape: 'round' } },
  { w: 0.036, h: 0.048, rect: true, big: true, draw() {}, img: { url: oniUrl, fx: 0.5, fy: 0.42, shape: 'rect' } },
  // --- Hazard tape ---
  {
    w: 0.07, h: 0.017, rect: true, draw(c, W, H, b) {
      rr(c, b, b, W - 2 * b, H - 2 * b, H * 0.08);
      cut(c, b * 0.4, '#f2c21a');
      c.fillStyle = '#16120a';
      for (let x = -H; x < W + H; x += H * 0.9) {
        c.beginPath();
        c.moveTo(x, H);
        c.lineTo(x + H * 0.45, H);
        c.lineTo(x + H * 0.45 + H, 0);
        c.lineTo(x + H, 0);
        c.fill();
      }
    },
  },
  // --- 1985 sunset ---
  {
    w: 0.055, h: 0.034, rect: true, draw(c, W, H, b) {
      rr(c, b, b, W - 2 * b, H - 2 * b, H * 0.16);
      cut(c, b);
      const g = c.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#2a0f4a');
      g.addColorStop(0.55, '#c22d7a');
      g.addColorStop(1, '#ff9a3c');
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
      const sx = W * 0.3;
      const sy = H * 0.72;
      const sr = H * 0.36;
      const sg = c.createLinearGradient(0, sy - sr, 0, sy);
      sg.addColorStop(0, '#ffe36a');
      sg.addColorStop(1, '#ff5a7a');
      c.fillStyle = sg;
      circle(c, sx, sy, sr);
      c.fill();
      c.fillStyle = '#c22d7a';
      for (let i = 0; i < 4; i++) c.fillRect(sx - sr, sy - sr * 0.12 - i * sr * 0.22, sr * 2, sr * 0.06 + i * 0.012 * sr);
      c.fillStyle = '#1a0a2e';
      c.fillRect(0, H * 0.72, W, H * 0.3);
      c.strokeStyle = '#ff4fd8';
      c.lineWidth = Math.max(1, H * 0.012);
      for (let i = 0; i < 4; i++) {
        c.beginPath();
        c.moveTo(0, H * (0.76 + i * i * 0.025));
        c.lineTo(W, H * (0.76 + i * i * 0.025));
        c.stroke();
      }
      c.lineWidth = Math.max(2, H * 0.02);
      c.strokeStyle = '#1a0a2e';
      text(c, '1985', W * 0.68, H * 0.42, H * 0.34, '#fff4e0', { italic: true });
    },
  },
  // --- Katakana ---
  {
    w: 0.02, h: 0.06, rect: true, draw(c, W, H, b) {
      rr(c, b, b, W - 2 * b, H - 2 * b, W * 0.12);
      cut(c, b);
      c.fillStyle = '#d4213a';
      c.fillRect(0, 0, W, H);
      c.strokeStyle = '#fff6ea';
      const s = (W - 2 * b) * 0.72;
      paintKana(c, 'ナイト', (W - s) / 2, b * 2.2, s, { vertical: true, weight: 0.16, gap: 0.16 });
    },
  },
  {
    w: 0.06, h: 0.022, rect: true, draw(c, W, H, b) {
      rr(c, b, b, W - 2 * b, H - 2 * b, H * 0.2);
      cut(c, b);
      c.fillStyle = '#1fb5a8';
      c.fillRect(0, 0, W, H);
      c.strokeStyle = '#0d1a2a';
      const s = (H - 2 * b) * 0.64;
      paintKana(c, 'ゲーム', W * 0.1, (H - s) / 2, s, { weight: 0.15, gap: 0.3 });
      silk(c, 'GAME', W * 0.84, H * 0.52, H * 0.22, '#0d1a2a');
    },
  },
  {
    w: 0.054, h: 0.022, rect: true, draw(c, W, H, b) {
      rr(c, b, b, W - 2 * b, H - 2 * b, H * 0.5);
      cut(c, b);
      c.fillStyle = '#1b1430';
      c.fillRect(0, 0, W, H);
      c.strokeStyle = '#ffb02e';
      const s = (H - 2 * b) * 0.62;
      paintKana(c, 'デスク', W * 0.14, (H - s) / 2, s, { weight: 0.15, gap: 0.3 });
      c.fillStyle = '#ff3db4';
      circle(c, W * 0.88, H / 2, H * 0.12);
      c.fill();
    },
  },
  // --- Lightning bolt ---
  {
    w: 0.024, h: 0.04, draw(c, W, H, b) {
      const P: [number, number][] = [[0.62, 0], [0.12, 0.56], [0.46, 0.56], [0.3, 1], [0.88, 0.38], [0.52, 0.38], [0.74, 0]];
      c.beginPath();
      P.forEach(([x, y], i) => (i ? c.lineTo(b + x * (W - 2 * b), b + y * (H - 2 * b)) : c.moveTo(b + x * (W - 2 * b), b + y * (H - 2 * b))));
      c.closePath();
      cut(c, b);
      c.fillStyle = '#ffd21f';
      c.fillRect(0, 0, W, H);
      c.strokeStyle = '#1a1206';
      c.lineWidth = b * 0.7;
      c.beginPath();
      P.forEach(([x, y], i) => (i ? c.lineTo(b + x * (W - 2 * b), b + y * (H - 2 * b)) : c.moveTo(b + x * (W - 2 * b), b + y * (H - 2 * b))));
      c.closePath();
      c.stroke();
    },
  },
  // --- HI-FI starburst ---
  {
    w: 0.04, h: 0.04, draw(c, W, H, b) {
      const cx = W / 2;
      const cy = H / 2;
      const R = W / 2 - b;
      c.beginPath();
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * Math.PI * 2;
        const r = i % 2 ? R * 0.8 : R;
        i ? c.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r) : c.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      }
      c.closePath();
      cut(c, b * 0.8);
      c.fillStyle = '#ff3c2e';
      c.fillRect(0, 0, W, H);
      c.fillStyle = '#ffd84a';
      circle(c, cx, cy, R * 0.66);
      c.fill();
      text(c, 'HI-FI', cx, cy - R * 0.08, R * 0.42, '#c81e1e', { italic: true });
      silk(c, 'STEREO', cx, cy + R * 0.32, R * 0.16, '#3a1a06');
    },
  },
  // --- TURBO stripes ---
  {
    w: 0.062, h: 0.02, rect: true, draw(c, W, H, b) {
      rr(c, b, b, W - 2 * b, H - 2 * b, H * 0.12);
      cut(c, b);
      c.fillStyle = '#101018';
      c.fillRect(0, 0, W, H);
      const cols = ['#ff3d6e', '#ff9a2e', '#ffd84a'];
      cols.forEach((col, i) => {
        c.fillStyle = col;
        c.beginPath();
        const x = W * 0.62 + i * H * 0.36;
        c.moveTo(x, H);
        c.lineTo(x + H * 0.22, H);
        c.lineTo(x + H * 0.62, 0);
        c.lineTo(x + H * 0.4, 0);
        c.fill();
      });
      text(c, 'TURBO', W * 0.34, H * 0.52, H * 0.56, '#f5f1e8', { italic: true });
    },
  },
  // --- Number roundel ---
  {
    w: 0.03, h: 0.03, draw(c, W, H, b) {
      circle(c, W / 2, H / 2, W / 2 - b);
      cut(c, b);
      c.fillStyle = '#17161c';
      c.fillRect(0, 0, W, H);
      c.strokeStyle = '#ffcc1a';
      c.lineWidth = W * 0.04;
      circle(c, W / 2, H / 2, W * 0.36);
      c.stroke();
      text(c, '20', W / 2, H * 0.53, W * 0.38, '#ffcc1a');
    },
  },
  // --- 08 stencil plate ---
  {
    w: 0.026, h: 0.034, rect: true, draw(c, W, H, b) {
      rr(c, b, b, W - 2 * b, H - 2 * b, W * 0.08);
      cut(c, b * 0.5, '#ff7a1a');
      c.fillStyle = '#ff7a1a';
      c.fillRect(0, 0, W, H);
      text(c, '08', W / 2, H * 0.55, H * 0.5, '#141018', { font: '900' });
      c.fillStyle = '#ff7a1a';
      c.fillRect(W * 0.28, H * 0.3, W * 0.03, H * 0.5);
      c.fillRect(W * 0.69, H * 0.3, W * 0.03, H * 0.5);
    },
  },
  // --- Inspection label with barcode (paper) ---
  {
    w: 0.05, h: 0.026, paper: true, rect: true, draw(c, W, H, b) {
      rr(c, b * 0.5, b * 0.5, W - b, H - b, H * 0.05);
      cut(c, b * 0.3, '#efe6cf');
      c.fillStyle = '#ece2c8';
      c.fillRect(0, 0, W, H);
      silk(c, 'SN 84-N31', W * 0.3, H * 0.22, H * 0.16, '#2a2418', W * 0.5);
      silk(c, 'INSPECTED', W * 0.76, H * 0.22, H * 0.12, '#b22a1a', W * 0.4);
      let x = W * 0.08;
      const r = mulberry(84);
      c.fillStyle = '#1d1a14';
      while (x < W * 0.9) {
        const w = (0.6 + r() * 2.2) * (W / 140);
        c.fillRect(x, H * 0.38, w, H * 0.38);
        x += w + (0.6 + r() * 2) * (W / 140);
      }
      silk(c, '0 48231 77019 5', W / 2, H * 0.88, H * 0.12, '#2a2418', W * 0.8);
    },
  },
  // --- Pixel skull ---
  {
    w: 0.032, h: 0.032, draw(c, W, H, b) {
      circle(c, W / 2, H / 2, W / 2 - b);
      cut(c, b);
      c.fillStyle = '#5b2bd0';
      c.fillRect(0, 0, W, H);
      const M = ['..XXXX..', '.XXXXXX.', 'XXXXXXXX', 'X..XX..X', 'X..XX..X', 'XXX..XXX', '.XXXXXX.', '.X.XX.X.'];
      const p = (W - 2 * b) * 0.075;
      const ox = W / 2 - p * 4;
      const oy = H / 2 - p * 4.2;
      c.fillStyle = '#f5f1e8';
      M.forEach((row, y) => [...row].forEach((ch, x) => ch === 'X' && c.fillRect(ox + x * p, oy + y * p, p + 0.5, p + 0.5)));
    },
  },
  // --- Cassette ---
  {
    w: 0.046, h: 0.03, rect: true, draw(c, W, H, b) {
      rr(c, b, b, W - 2 * b, H - 2 * b, H * 0.14);
      cut(c, b);
      c.fillStyle = '#16c4b2';
      c.fillRect(0, 0, W, H);
      c.fillStyle = '#0f1a24';
      rr(c, W * 0.18, H * 0.24, W * 0.64, H * 0.44, H * 0.06);
      c.fill();
      c.fillStyle = '#f5f1e8';
      for (const x of [0.34, 0.66]) {
        circle(c, W * x, H * 0.46, H * 0.12);
        c.fill();
      }
      c.fillStyle = '#ff4fa3';
      c.fillRect(W * 0.18, H * 0.74, W * 0.64, H * 0.08);
      silk(c, 'MIX 94', W / 2, H * 0.14, H * 0.12, '#0f1a24');
    },
  },
  // --- PLAY pill ---
  {
    w: 0.044, h: 0.017, rect: true, draw(c, W, H, b) {
      rr(c, b, b, W - 2 * b, H - 2 * b, H);
      cut(c, b);
      c.fillStyle = '#e8248a';
      c.fillRect(0, 0, W, H);
      c.fillStyle = '#fff4fa';
      c.beginPath();
      c.moveTo(W * 0.14, H * 0.28);
      c.lineTo(W * 0.24, H * 0.5);
      c.lineTo(W * 0.14, H * 0.72);
      c.fill();
      text(c, 'PLAY', W * 0.58, H * 0.53, H * 0.5, '#fff4fa');
    },
  },
  // --- Rainbow stripe ---
  {
    w: 0.05, h: 0.016, rect: true, draw(c, W, H, b) {
      rr(c, b, b, W - 2 * b, H - 2 * b, H * 0.1);
      cut(c, b);
      ['#ff4a4a', '#ff9a2e', '#ffd84a', '#3fd17a', '#3aa0ff', '#9b5bff'].forEach((col, i, a) => {
        c.fillStyle = col;
        c.fillRect(0, (i * H) / a.length, W, H / a.length + 0.5);
      });
    },
  },
  // --- VHS badge ---
  {
    w: 0.038, h: 0.018, rect: true, draw(c, W, H, b) {
      rr(c, b, b, W - 2 * b, H - 2 * b, H * 0.12);
      cut(c, b * 0.5, '#d9dde4');
      const g = c.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#f4f6fa');
      g.addColorStop(0.5, '#8a909c');
      g.addColorStop(0.52, '#c6ccd6');
      g.addColorStop(1, '#6a707c');
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
      text(c, 'VHS', W / 2, H * 0.55, H * 0.62, '#16141c', { italic: true });
    },
  },
  // --- SYS OK terminal label ---
  {
    w: 0.04, h: 0.016, rect: true, draw(c, W, H, b) {
      rr(c, b, b, W - 2 * b, H - 2 * b, H * 0.08);
      cut(c, b);
      c.fillStyle = '#0c120e';
      c.fillRect(0, 0, W, H);
      silk(c, '> SYS:OK_', W / 2, H * 0.52, H * 0.4, '#5cff8a', W * 0.86);
    },
  },
  // --- Smiley ---
  {
    w: 0.028, h: 0.028, draw(c, W, H, b) {
      circle(c, W / 2, H / 2, W / 2 - b);
      cut(c, b);
      c.fillStyle = '#ffd21f';
      c.fillRect(0, 0, W, H);
      c.fillStyle = '#1a1206';
      for (const x of [0.38, 0.62]) {
        c.beginPath();
        c.ellipse(W * x, H * 0.4, W * 0.045, H * 0.09, 0, 0, Math.PI * 2);
        c.fill();
      }
      c.strokeStyle = '#1a1206';
      c.lineWidth = W * 0.05;
      c.lineCap = 'round';
      c.beginPath();
      c.arc(W / 2, H * 0.5, W * 0.24, 0.2 * Math.PI, 0.8 * Math.PI);
      c.stroke();
    },
  },
  // --- Lucky cat ---
  {
    w: 0.034, h: 0.034, draw(c, W, H, b) {
      circle(c, W / 2, H / 2, W / 2 - b);
      cut(c, b);
      c.fillStyle = '#ffcf3a';
      c.fillRect(0, 0, W, H);
      const cx = W / 2;
      const cy = H * 0.56;
      const R = W * 0.26;
      c.fillStyle = '#fffaf0';
      c.beginPath();
      c.moveTo(cx - R * 0.95, cy - R * 0.3);
      c.lineTo(cx - R * 0.8, cy - R * 1.25);
      c.lineTo(cx - R * 0.25, cy - R * 0.85);
      c.lineTo(cx + R * 0.25, cy - R * 0.85);
      c.lineTo(cx + R * 0.8, cy - R * 1.25);
      c.lineTo(cx + R * 0.95, cy - R * 0.3);
      c.fill();
      circle(c, cx, cy, R);
      c.fill();
      c.strokeStyle = '#2a1a10';
      c.lineWidth = W * 0.022;
      c.lineCap = 'round';
      for (const s of [-1, 1]) {
        c.beginPath();
        c.arc(cx + s * R * 0.4, cy - R * 0.1, R * 0.18, Math.PI * 1.1, Math.PI * 1.9);
        c.stroke();
      }
      c.fillStyle = '#d4213a';
      c.fillRect(cx - R, cy + R * 0.62, R * 2, R * 0.22);
      c.fillStyle = '#ffd84a';
      circle(c, cx, cy + R * 0.9, R * 0.16);
      c.fill();
      c.fillStyle = '#ff7a9a';
      circle(c, cx, cy + R * 0.18, R * 0.08);
      c.fill();
    },
  },
  // --- High voltage ---
  {
    w: 0.04, h: 0.035, draw(c, W, H, b) {
      c.beginPath();
      c.moveTo(W / 2, b);
      c.lineTo(W - b, H - b);
      c.lineTo(b, H - b);
      c.closePath();
      cut(c, b * 0.9);
      c.fillStyle = '#ffd21f';
      c.fillRect(0, 0, W, H);
      c.strokeStyle = '#141008';
      c.lineWidth = W * 0.06;
      c.lineJoin = 'round';
      c.beginPath();
      c.moveTo(W / 2, b + W * 0.1);
      c.lineTo(W - b - W * 0.09, H - b - W * 0.05);
      c.lineTo(b + W * 0.09, H - b - W * 0.05);
      c.closePath();
      c.stroke();
      c.fillStyle = '#141008';
      c.beginPath();
      c.moveTo(W * 0.54, H * 0.32);
      c.lineTo(W * 0.42, H * 0.6);
      c.lineTo(W * 0.52, H * 0.6);
      c.lineTo(W * 0.46, H * 0.8);
      c.lineTo(W * 0.6, H * 0.52);
      c.lineTo(W * 0.5, H * 0.52);
      c.lineTo(W * 0.58, H * 0.32);
      c.fill();
    },
  },
  // --- Alien ---
  {
    w: 0.026, h: 0.032, draw(c, W, H, b) {
      c.beginPath();
      c.ellipse(W / 2, H * 0.44, W / 2 - b, H * 0.42 - b, 0, Math.PI, 0);
      c.quadraticCurveTo(W - b, H * 0.7, W / 2, H - b);
      c.quadraticCurveTo(b, H * 0.7, b, H * 0.44);
      c.closePath();
      cut(c, b);
      c.fillStyle = '#5cf06a';
      c.fillRect(0, 0, W, H);
      c.fillStyle = '#0c140c';
      for (const s of [-1, 1]) {
        c.beginPath();
        c.ellipse(W / 2 + s * W * 0.17, H * 0.5, W * 0.13, H * 0.07, s * -0.6, 0, Math.PI * 2);
        c.fill();
      }
    },
  },
  // --- NIGHT//DESK crew badge ---
  {
    w: 0.046, h: 0.024, rect: true, draw(c, W, H, b) {
      rr(c, b, b, W - 2 * b, H - 2 * b, H * 0.18);
      cut(c, b);
      const g = c.createLinearGradient(0, 0, W, 0);
      g.addColorStop(0, '#3a1670');
      g.addColorStop(1, '#0e2a4a');
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
      silk(c, 'NIGHT//DESK', W / 2, H * 0.4, H * 0.26, '#7ff6ff', W * 0.84);
      silk(c, 'CREW', W / 2, H * 0.72, H * 0.18, '#ff7ad8');
    },
  },
  // --- Dymo embossed label tape: glossy coloured tape, raised letters stress-whitened ---
  ...([['AUX FEED 2', '#141418'], ['DO NOT TOUCH', '#b3221c'], ['CH-4 SYNC', '#1d3f8a'], ['LINE OUT', '#1e5a32']] as const).map(([label, tape]): Design => ({
    w: 0.012 + label.length * 0.0034, h: 0.0095, rect: true, dymo: true, draw(c, W, H) {
      // Tape cut with slightly rounded ends, no white margin.
      rr(c, 0, H * 0.06, W, H * 0.88, H * 0.12);
      c.fillStyle = tape;
      c.fill();
      c.clip();
      // Embossing: a pale raised letter with a dark lower-right shadow, slightly uneven baseline.
      c.font = `bold ${Math.round(H * 0.56)}px "Arial Black", "Segoe UI", Arial, sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      const chars = [...label];
      const step = (W * 0.86) / chars.length;
      chars.forEach((ch, i) => {
        const x = W * 0.07 + step * (i + 0.5);
        const y = H * 0.52 + Math.sin(i * 2.1) * H * 0.025;
        c.fillStyle = 'rgba(0,0,0,0.45)';
        c.fillText(ch, x + H * 0.03, y + H * 0.04);
        c.fillStyle = 'rgba(245,244,238,0.92)';
        c.fillText(ch, x, y);
      });
      // Gloss band along the top of the tape.
      const gl = c.createLinearGradient(0, 0, 0, H);
      gl.addColorStop(0.05, 'rgba(255,255,255,0.22)');
      gl.addColorStop(0.35, 'rgba(255,255,255,0)');
      c.fillStyle = gl;
      c.fillRect(0, 0, W, H);
    },
  })),
  // --- Rating plate: brushed silver foil, model / mains / serial, a warning triangle ---
  {
    w: 0.052, h: 0.03, rect: true, paper: true, big: true, draw(c, W, H, b) {
      rr(c, b * 0.3, b * 0.3, W - b * 0.6, H - b * 0.6, H * 0.06);
      cut(c, b * 0.2, '#c9ccd2');
      const g = c.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, '#d9dce2');
      g.addColorStop(0.5, '#a9adb6');
      g.addColorStop(1, '#cfd2d8');
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
      c.strokeStyle = 'rgba(255,255,255,0.25)';
      c.lineWidth = 1;
      for (let x = 0; x < W; x += 2) {
        c.beginPath();
        c.moveTo(x, 0);
        c.lineTo(x + H * 0.2, H);
        c.stroke();
      }
      c.strokeStyle = '#2a2a30';
      c.lineWidth = Math.max(1, H * 0.02);
      c.strokeRect(H * 0.08, H * 0.08, W - H * 0.16, H - H * 0.16);
      const ink = '#1c1c22';
      silk(c, 'MODEL CT-1402A', W * 0.42, H * 0.24, H * 0.12, ink, W * 0.62);
      silk(c, '120V~ 60Hz  85W', W * 0.42, H * 0.44, H * 0.11, ink, W * 0.62);
      silk(c, 'S/N 840731-N', W * 0.42, H * 0.62, H * 0.11, ink, W * 0.62);
      silk(c, 'MADE IN JAPAN', W * 0.42, H * 0.8, H * 0.09, ink, W * 0.62);
      // Warning triangle.
      c.fillStyle = '#e8c21a';
      c.beginPath();
      c.moveTo(W * 0.86, H * 0.22);
      c.lineTo(W * 0.96, H * 0.58);
      c.lineTo(W * 0.76, H * 0.58);
      c.closePath();
      c.fill();
      c.strokeStyle = ink;
      c.stroke();
      text(c, '!', W * 0.86, H * 0.45, H * 0.24, ink);
      silk(c, 'HV', W * 0.86, H * 0.74, H * 0.1, '#b3221c');
    },
  },
];

interface Placed { u0: number; v0: number; u1: number; v1: number }
let atlas: { material: MeshStandardMaterial; uv: Placed[] } | undefined;

function wear(c: Ctx, r: Ctx, W: number, H: number, rnd: Rand, d: Design, b: number): void {
  // Fine scuffs through the print (whitened vinyl / abraded paper) and a hint of UV fade.
  c.save();
  c.globalCompositeOperation = 'source-atop';
  c.fillStyle = d.paper ? 'rgba(120,90,40,0.1)' : 'rgba(255,245,230,0.07)';
  c.fillRect(0, 0, W, H);
  const n = 6 + Math.floor(rnd() * 10);
  for (let i = 0; i < n; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const a = rnd() * Math.PI;
    const l = (0.05 + rnd() * 0.25) * W;
    for (const [ctx, col] of [[c, `rgba(255,255,255,${0.12 + rnd() * 0.25})`], [r, 'rgba(255,255,255,0.35)']] as const) {
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(0.6, W / 260);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      ctx.stroke();
    }
  }
  c.restore();
  // Grime: dust and finger-dirt collect toward the edges, specks of dust, the odd grubby smudge.
  c.save();
  c.globalCompositeOperation = 'source-atop';
  const vg = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.2, W / 2, H / 2, Math.max(W, H) * 0.62);
  vg.addColorStop(0, 'rgba(60,44,26,0)');
  vg.addColorStop(1, `rgba(60,44,26,${0.22 + rnd() * 0.2})`);
  c.fillStyle = vg;
  c.fillRect(0, 0, W, H);
  // Grime settles along the bottom edge (stuck on a vertical case, dust slides down onto the lip).
  const bg = c.createLinearGradient(0, H * 0.7, 0, H);
  bg.addColorStop(0, 'rgba(50,36,20,0)');
  bg.addColorStop(1, 'rgba(50,36,20,0.28)');
  c.fillStyle = bg;
  c.fillRect(0, 0, W, H);
  const specks = Math.round((W * H) / 220);
  for (let i = 0; i < specks; i++) {
    c.fillStyle = rnd() < 0.6 ? `rgba(70,52,32,${0.15 + rnd() * 0.25})` : `rgba(220,210,190,${0.1 + rnd() * 0.2})`;
    const sz = 0.6 + rnd() * 1.4;
    c.fillRect(rnd() * W, rnd() * H, sz, sz);
  }
  if (rnd() < 0.45) {
    const x = rnd() * W;
    const y = rnd() * H;
    const rad = Math.min(W, H) * (0.25 + rnd() * 0.3);
    const sm = c.createRadialGradient(x, y, 0, x, y, rad);
    sm.addColorStop(0, 'rgba(80,60,40,0.22)');
    sm.addColorStop(1, 'rgba(80,60,40,0)');
    c.fillStyle = sm;
    c.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    r.fillStyle = 'rgba(255,255,255,0.18)';
    r.fillRect(x - rad * 0.6, y - rad * 0.6, rad * 1.2, rad * 1.2);
  }
  c.restore();
  // A peeling corner: the sticker lifts off and folds back, showing its pale back.
  if (d.rect && rnd() < 0.35) {
    const s = Math.min(W, H) * (0.2 + rnd() * 0.15);
    const corner = Math.floor(rnd() * 4);
    const fx = corner % 2 ? W - b * 0.5 : b * 0.5;
    const fy = corner < 2 ? b * 0.5 : H - b * 0.5;
    const sx = corner % 2 ? -1 : 1;
    const sy = corner < 2 ? 1 : -1;
    c.save();
    c.globalCompositeOperation = 'destination-out';
    c.beginPath();
    c.moveTo(fx - sx * b, fy - sy * b);
    c.lineTo(fx + sx * s, fy - sy * b);
    c.lineTo(fx - sx * b, fy + sy * s);
    c.fill();
    c.restore();
    const g = c.createLinearGradient(fx + (sx * s) / 2, fy + (sy * s) / 2, fx + sx * s, fy + sy * s);
    g.addColorStop(0, '#bdb4a2');
    g.addColorStop(1, '#efe9dc');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(fx + sx * s, fy);
    c.lineTo(fx, fy + sy * s);
    c.lineTo(fx + sx * s * 0.86, fy + sy * s * 0.86);
    c.fill();
    r.fillStyle = 'rgb(225,225,225)';
    r.beginPath();
    r.moveTo(fx + sx * s, fy);
    r.lineTo(fx, fy + sy * s);
    r.lineTo(fx + sx * s * 0.86, fy + sy * s * 0.86);
    r.fill();
  }
}

/** Anime portrait sticker: cover-fit crop around a focus point, round / rect / captioned card. */
function drawImageSticker(c: Ctx, W: number, H: number, b: number, img: HTMLImageElement, spec: NonNullable<Design['img']>): void {
  c.save();
  if (spec.shape === 'round') circle(c, W / 2, H / 2, W / 2 - b);
  else rr(c, b, b, W - 2 * b, H - 2 * b, Math.min(W, H) * 0.1);
  cut(c, b);
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  const artH = spec.shape === 'caption' ? H * 0.8 : H;
  // Zoom in on the subject: crop a window ~55% of the image's short side.
  const crop = Math.min(iw, ih) * (spec.shape === 'round' ? 0.6 : 0.72);
  const cw = crop * Math.max(1, W / artH);
  const ch = crop * Math.max(1, artH / W);
  const cx = Math.min(iw - cw, Math.max(0, iw * spec.fx - cw / 2));
  const cy = Math.min(ih - ch, Math.max(0, ih * spec.fy - ch / 2));
  c.drawImage(img, cx, cy, cw, ch, 0, 0, W, artH);
  // Vinyl print: a touch more contrast and a glossy sheen across the top.
  const g = c.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, 'rgba(255,255,255,0.16)');
  g.addColorStop(0.35, 'rgba(255,255,255,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  if (spec.shape === 'caption') {
    c.fillStyle = WHITE;
    c.fillRect(0, artH, W, H - artH);
    const bands = ['#ff4a4a', '#ff9a2e', '#ffd84a', '#3aa0ff'];
    bands.forEach((col, i) => {
      c.fillStyle = col;
      c.fillRect(b * 1.2, artH + (H - artH) * (0.22 + i * 0.14), W * 0.36, (H - artH) * 0.11);
    });
    text(c, spec.caption ?? '', W * 0.72, artH + (H - artH) * 0.48, (H - artH) * 0.56, '#1a1420', { italic: true });
  }
  c.restore();
}

function getAtlas(): { material: MeshStandardMaterial; uv: Placed[] } {
  if (atlas) return atlas;
  const make = () => {
    const cv = document.createElement('canvas');
    cv.width = AW;
    cv.height = AH;
    return cv.getContext('2d')!;
  };
  const c = make();
  const r = make();
  r.fillStyle = 'rgb(110,110,110)';
  r.fillRect(0, 0, AW, AH);
  const rnd = mulberry(1985);
  const uv: Placed[] = [];
  const boxes: { x: number; y: number; W: number; H: number; b: number }[] = [];
  DESIGNS.forEach((d, i) => {
    const col = i % COLS;
    const row = Math.floor(i / COLS);
    const inner = CELL - 8;
    const k = inner / Math.max(d.w, d.h);
    const W = Math.round(d.w * k);
    const H = Math.round(d.h * k);
    const x = col * CELL + 4 + Math.round((inner - W) / 2);
    const y = row * CELL + 4 + Math.round((inner - H) / 2);
    // Cut margin: ~1.6 mm of white whatever the sticker's size.
    const b = Math.max(2, 0.0016 * k);
    boxes.push({ x, y, W, H, b });
    uv.push({ u0: x / AW, u1: (x + W) / AW, v0: 1 - (y + H) / AH, v1: 1 - y / AH });
    r.fillStyle = d.paper ? 'rgb(220,220,220)' : 'rgb(80,80,80)';
    r.fillRect(x, y, W, H);
    if (d.img) return;
    c.save();
    c.translate(x, y);
    d.draw(c, W, H, b);
    c.restore();
    c.save();
    c.translate(x, y);
    r.save();
    r.translate(x, y);
    wear(c, r, W, H, rnd, d, b);
    r.restore();
    c.restore();
  });
  const map = new CanvasTexture(c.canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  const roughnessMap = new CanvasTexture(r.canvas);
  roughnessMap.colorSpace = NoColorSpace;
  const material = new MeshStandardMaterial({
    map, roughnessMap, roughness: 1, metalness: 0, alphaTest: 0.5, envMapIntensity: 0.7,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  });
  material.name = 'crt_stickers';
  // The portrait stickers paint once their art has loaded (the wall is already up by then).
  DESIGNS.forEach((d, i) => {
    if (!d.img) return;
    const spec = d.img;
    const img = new Image();
    img.src = spec.url;
    img.decode().then(() => {
      const { x, y, W, H, b } = boxes[i];
      c.save();
      c.translate(x, y);
      drawImageSticker(c, W, H, b, img, spec);
      r.save();
      r.translate(x, y);
      wear(c, r, W, H, mulberry(i * 31), d, b);
      r.restore();
      c.restore();
      map.needsUpdate = true;
      roughnessMap.needsUpdate = true;
    }).catch(() => undefined);
  });
  atlas = { material, uv };
  return atlas;
}

/** Axis-aligned rectangle in a face's own coordinates (metres): [a0, a1, b0, b1]. */
export type FaceRect = [number, number, number, number];

export interface StickerFace {
  /** Face origin and axes in the set's local space; n points out of the plastic. */
  origin: Vector3;
  u: Vector3;
  v: Vector3;
  n: Vector3;
  /** Usable area in face coordinates. */
  area: FaceRect;
  /** Areas to keep clear (bezel, knobs, plate, LEDs, vents...). */
  blocked: FaceRect[];
  count: number;
  /** Size multiplier range. */
  scale: [number, number];
  /** Allow the big portrait stickers here. */
  big?: boolean;
  /** Place this many Dymo labels first (hand-labelled controls). */
  dymo?: number;
}

const _m = new Matrix4();
/** How often each design is already on the wall (across sets). */
const wallUses = DESIGNS.map(() => 0);
const _r = new Matrix4();

/** Scatters stickers over the given faces of one set and returns them as a single mesh (or nothing). */
export function stickerBomb(faces: StickerFace[], seed: number): Mesh | undefined {
  const { material, uv } = getAtlas();
  const rnd = mulberry(seed * 977 + 13);
  const geos: BufferGeometry[] = [];
  const used = new Set<number>();
  for (const f of faces) {
    const placed: { rect: FaceRect; layer: number }[] = [];
    const [A0, A1, B0, B1] = f.area;
    for (let tries = 0; tries < 400 && placed.length < f.count; tries++) {
      const wantDymo = placed.length < (f.dymo ?? 0) && tries < 200;
      const pool = DESIGNS.map((_, i) => i).filter((i) => !used.has(i) && (f.big || !DESIGNS[i].big) && (!wantDymo || DESIGNS[i].dymo));
      if (!pool.length) used.clear();
      // Prefer designs the wall hasn't used much yet, so the same sticker rarely shows up twice in view.
      const weights = pool.map((i) => 1 / (1 + 4 * wallUses[i] * wallUses[i]));
      let pick = rnd() * weights.reduce((a, b) => a + b, 0);
      let di = pool.length ? pool[pool.length - 1] : Math.floor(rnd() * DESIGNS.length);
      for (let k = 0; k < pool.length; k++) {
        pick -= weights[k];
        if (pick <= 0) {
          di = pool[k];
          break;
        }
      }
      const d = DESIGNS[di];
      const s = DESIGNS[di].dymo ? 1 : f.scale[0] + rnd() * (f.scale[1] - f.scale[0]);
      const w = d.w * s;
      const h = d.h * s;
      const rot = (rnd() - 0.5) * (DESIGNS[di].dymo ? 0.12 : 0.55);
      const ex = (Math.abs(Math.cos(rot)) * w + Math.abs(Math.sin(rot)) * h) / 2;
      const ey = (Math.abs(Math.sin(rot)) * w + Math.abs(Math.cos(rot)) * h) / 2;
      if (A1 - A0 < 2 * ex || B1 - B0 < 2 * ey) continue;
      const a = A0 + ex + rnd() * (A1 - A0 - 2 * ex);
      const b = B0 + ey + rnd() * (B1 - B0 - 2 * ey);
      const rect: FaceRect = [a - ex, a + ex, b - ey, b + ey];
      const hits = (q: FaceRect, pad = 0) => rect[0] < q[1] + pad && rect[1] > q[0] - pad && rect[2] < q[3] + pad && rect[3] > q[2] - pad;
      if (f.blocked.some((q) => hits(q, 0.002))) continue;
      // Collections overlap a little, never wholesale: at most ~30% of the smaller sticker.
      let ok = true;
      for (const p of placed) {
        const ox = Math.min(rect[1], p.rect[1]) - Math.max(rect[0], p.rect[0]);
        const oy = Math.min(rect[3], p.rect[3]) - Math.max(rect[2], p.rect[2]);
        if (ox > 0 && oy > 0) {
          const small = Math.min((rect[1] - rect[0]) * (rect[3] - rect[2]), (p.rect[1] - p.rect[0]) * (p.rect[3] - p.rect[2]));
          if (ox * oy > small * 0.3) ok = false;
        }
      }
      if (!ok) continue;
      used.add(di);
      wallUses[di]++;
      const layer = placed.length;
      placed.push({ rect, layer });
      const g = new PlaneGeometry(w, h);
      const t = g.attributes.uv;
      const q = uv[di];
      for (let i = 0; i < t.count; i++) t.setXY(i, q.u0 + t.getX(i) * (q.u1 - q.u0), q.v0 + t.getY(i) * (q.v1 - q.v0));
      // A sticker hugs the plastic; later ones sit a hair above the ones they overlap.
      const lift = 0.0006 + layer * 0.00025;
      _r.makeRotationZ(rot);
      _m.makeBasis(f.u, f.v, f.n).setPosition(
        f.origin.x + f.u.x * a + f.v.x * b + f.n.x * lift,
        f.origin.y + f.u.y * a + f.v.y * b + f.n.y * lift,
        f.origin.z + f.u.z * a + f.v.z * b + f.n.z * lift,
      );
      g.applyMatrix4(_m.multiply(_r));
      geos.push(g);
    }
  }
  if (!geos.length) return undefined;
  const mesh = new Mesh(mergeGeometries(geos), material);
  geos.forEach((g) => g.dispose());
  mesh.name = 'crt_stickers';
  mesh.receiveShadow = true;
  return mesh;
}
