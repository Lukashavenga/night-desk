import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace, Vector2 } from 'three';
import type { Project, ScreenState } from '../data';
import { screenStateOf } from '../data';
import { palette } from '../scene/palette';
import { activityLines, timeAgo, wrap } from './text';
import { PixelVista } from './pixelVista';
import { THEMES, themeImage, tintedArt, type ScreenTheme } from './themes';

export const SCREEN_FONT = 'VT323';
const FONT_STACK = `${SCREEN_FONT}, "Cascadia Mono", Consolas, monospace`;

/** Redraws per second for each state; static-ish states redraw rarely to save texture uploads. */
const STATE_FPS: Record<ScreenState, number> = { active: 15, waiting: 8, idle: 8, you: 4, archived: 0 };

/** Phosphor colour shown on the tube for a project in a given state. */
export function phosphorColor(p: Project): string {
  const s = screenStateOf(p);
  if (s === 'you') return palette.needsYou;
  if (s === 'waiting') return palette.waiting;
  return p.color;
}

function hash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

/**
 * One CRT's picture, drawn on a 4:3 canvas. Scanlines, mask, curvature, pulse and glow are
 * added by the tube shader; this only draws the "signal".
 */
export class ScreenCanvas {
  readonly canvas: HTMLCanvasElement;
  readonly texture: CanvasTexture;
  readonly size: Vector2;
  private ctx: CanvasRenderingContext2D;
  private project!: Project;
  private state: ScreenState = 'active';
  private lastDraw = -Infinity;
  private dirty = true;
  private vista?: PixelVista;
  private theme: ScreenTheme = {};
  private readonly W: number;
  private readonly H: number;
  private readonly phase: number;

  constructor(width = 768) {
    this.W = width;
    this.H = Math.round((width * 3) / 4);
    this.size = new Vector2(this.W, this.H);
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.W;
    this.canvas.height = this.H;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable');
    this.ctx = ctx;
    this.phase = Math.random();
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.minFilter = LinearMipmapLinearFilter;
    this.texture.magFilter = LinearFilter;
    this.texture.generateMipmaps = true;
  }

  setProject(p: Project): void {
    this.project = p;
    this.state = screenStateOf(p);
    this.vista = new PixelVista(hash(p.id), p.color);
    this.theme = THEMES[p.id] ?? {};
    this.dirty = true;
  }

  /** Draws the theme art into a rect (tinted or full colour); false if not loaded yet. */
  private drawArt(x: number, y: number, w: number, h: number, color: string, alpha = 1): boolean {
    const url = this.theme.art;
    if (!url) return false;
    const img = themeImage(url, () => (this.dirty = true));
    if (!img) return false;
    const src = this.theme.artMode === 'tint' ? tintedArt(img, color) : img;
    // Cover-fit the art into the rect.
    const sw = src instanceof HTMLImageElement ? src.naturalWidth : src.width;
    const sh = src instanceof HTMLImageElement ? src.naturalHeight : src.height;
    const k = Math.max(w / sw, h / sh);
    const cw = w / k;
    const ch = h / k;
    const { ctx } = this;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.imageSmoothingEnabled = this.theme.artMode !== 'tint';
    ctx.drawImage(src, (sw - cw) / 2, (sh - ch) / 2, cw, ch, x, y, w, h);
    ctx.restore();
    return true;
  }

  get screenState(): ScreenState {
    return this.state;
  }

  /** Redraws if due; returns true if the texture changed. */
  update(t: number): boolean {
    const fps = STATE_FPS[this.state];
    const due = fps > 0 && Math.floor(t * fps + this.phase) !== Math.floor(this.lastDraw * fps + this.phase);
    if (!this.dirty && !due) return false;
    this.draw(t);
    this.lastDraw = t;
    this.dirty = false;
    this.texture.needsUpdate = true;
    return true;
  }

  dispose(): void {
    this.texture.dispose();
  }

  // ---------------------------------------------------------------------------

  private s(px: number): number {
    return (px * this.W) / 640;
  }

  private font(px: number): string {
    return `${Math.round(this.s(px))}px ${FONT_STACK}`;
  }

  private draw(t: number): void {
    const { ctx, W, H } = this;
    ctx.save();
    ctx.fillStyle = '#020302';
    ctx.fillRect(0, 0, W, H);
    if (this.state === 'archived') {
      ctx.restore();
      return;
    }
    const color = phosphorColor(this.project);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = this.s(6);
    ctx.textBaseline = 'alphabetic';
    switch (this.state) {
      case 'active':
        // Alternate between a title card with pixel art and the activity log.
        if (Math.floor((t + this.phase * 20) / 11) % 2 === 0) this.drawCard(t, color);
        else this.drawLog(t);
        break;
      case 'you': this.drawNeedsYou(t); break;
      case 'waiting': this.drawWaiting(t); break;
      case 'idle': this.drawIdle(t); break;
    }
    ctx.restore();
  }

  private title(y: number, size: number, maxLines = 2): number {
    const { ctx, W } = this;
    ctx.font = this.font(size);
    ctx.textAlign = 'center';
    const maxW = W * 0.66;
    const lines = wrap(ctx, this.project.name.toUpperCase(), maxW, maxLines);
    lines.forEach((l, i) => ctx.fillText(l, W / 2, y + i * this.s(size * 0.92), maxW));
    return y + (lines.length - 1) * this.s(size * 0.92);
  }

  private drawCard(t: number, color: string): void {
    const { ctx, W, H } = this;
    const pad = this.s(64);
    const vy = this.s(124);
    const vh = H - vy - this.s(82);
    ctx.save();
    ctx.shadowBlur = 0;
    if (!this.drawArt(pad, vy, W - pad * 2, vh, color)) this.vista!.draw(ctx, pad, vy, W - pad * 2, vh, t);
    ctx.strokeStyle = color;
    ctx.lineWidth = this.s(3);
    ctx.strokeRect(pad, vy, W - pad * 2, vh);
    ctx.restore();
    this.title(this.s(96), 56, 1);
    if (this.theme.live) {
      // Blinking red LIVE badge in the art's top-right corner.
      const bx = W - pad - this.s(96);
      const by = vy + this.s(14);
      ctx.save();
      ctx.shadowColor = '#ff2a2a';
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(bx - this.s(6), by, this.s(96), this.s(34));
      ctx.fillStyle = '#ff3a32';
      if (Math.floor(t * 1.6) % 2 === 0) {
        ctx.beginPath();
        ctx.arc(bx + this.s(12), by + this.s(17), this.s(8), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.font = this.font(30);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffffff';
      ctx.fillText('LIVE', bx + this.s(28), by + this.s(28));
      ctx.restore();
    }
    ctx.font = this.font(30);
    ctx.textAlign = 'left';
    const next = wrap(ctx, `> ${this.project.nextAction || 'ready'}`, W - pad * 2 - this.s(24), 1)[0];
    ctx.fillText(next, pad, H - this.s(40));
    if (Math.floor(t * 2) % 2 === 0) ctx.fillRect(pad + ctx.measureText(next + ' ').width, H - this.s(62), this.s(14), this.s(24));
  }

  private drawLog(t: number): void {
    const { ctx, W, H } = this;
    const pad = this.s(78);
    this.title(this.s(98), 48, 1);
    ctx.globalAlpha = 0.6;
    ctx.fillRect(pad, this.s(114), W - pad * 2, Math.max(1, this.s(2)));
    ctx.globalAlpha = 1;

    // Optional bar chart on the right (e.g. a tidepool).
    let textW = W - pad * 2;
    if (this.theme.widget === 'bars') {
      const bw = this.s(18);
      const n = 6;
      const cx = W - pad - n * (bw + this.s(8));
      const base = this.s(300);
      for (let i = 0; i < n; i++) {
        const target = 0.3 + 0.7 * ((Math.sin(i * 1.7 + 1) + 1) / 2) * (0.6 + 0.4 * (i / n));
        const grow = Math.min(1, ((t + this.phase * 30) % 11) / 1.5 - i * 0.08);
        const h = this.s(120) * target * Math.max(0, grow);
        ctx.fillRect(cx + i * (bw + this.s(8)), base - h, bw, h);
      }
      ctx.globalAlpha = 0.6;
      ctx.fillRect(cx - this.s(6), base + this.s(4), n * (bw + this.s(8)) + this.s(4), Math.max(1, this.s(2)));
      ctx.globalAlpha = 1;
      textW = cx - pad - this.s(20);
    }

    // Lines type out one by one, then hold, then restart.
    ctx.textAlign = 'left';
    ctx.font = this.font(this.theme.widget === 'bars' ? 26 : 32);
    const lines = activityLines(this.project).flatMap((l) => wrap(ctx, `> ${l}`, textW, 2));
    const cps = 38;
    const local = (t + this.phase * 30) % (lines.join('').length / cps + 4);
    let budget = Math.floor(local * cps);
    const lh = this.s(40);
    let y = this.s(158);
    for (const l of lines) {
      if (y > H - this.s(48)) break;
      const shown = l.slice(0, Math.max(0, budget));
      budget -= l.length;
      ctx.fillText(shown, pad, y);
      if (budget <= 0) {
        if (Math.floor(t * 2.5) % 2 === 0) ctx.fillRect(pad + ctx.measureText(shown).width + this.s(4), y - this.s(26), this.s(14), this.s(28));
        break;
      }
      y += lh;
    }
  }

  private hazard(y: number, h: number, t: number): void {
    const { ctx, W } = this;
    ctx.save();
    ctx.beginPath();
    ctx.rect(this.s(30), y, W - this.s(60), h);
    ctx.clip();
    const step = this.s(34);
    const off = (t * this.s(30)) % (step * 2);
    for (let x = -h * 2 - step * 2 + off; x < W + h; x += step * 2) {
      ctx.beginPath();
      ctx.moveTo(x, y + h);
      ctx.lineTo(x + h, y);
      ctx.lineTo(x + h + step, y);
      ctx.lineTo(x + step, y + h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  private drawNeedsYou(t: number): void {
    const { ctx, W, H } = this;
    this.hazard(this.s(28), this.s(22), t);
    this.hazard(H - this.s(50), this.s(22), t);
    const after = this.title(this.s(110), 58, 2);
    const cx = W / 2;
    const ty = after + this.s(26);
    const size = this.s(110);
    ctx.lineWidth = this.s(9);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, ty);
    ctx.lineTo(cx + size * 0.6, ty + size);
    ctx.lineTo(cx - size * 0.6, ty + size);
    ctx.closePath();
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.font = this.font(92);
    if (Math.floor(t * 2) % 2 === 0) ctx.fillText('!', cx, ty + size * 0.9);
    ctx.font = this.font(34);
    const lines = wrap(ctx, (this.project.nextAction || 'check in').toUpperCase(), W * 0.7, 2);
    lines.forEach((l, i) => ctx.fillText(l, cx, ty + size + this.s(50) + i * this.s(34)));
  }

  private drawWaiting(t: number): void {
    const { ctx, W, H } = this;
    this.title(this.s(92), 60, 1);
    // Hourglass; sand drains over 8 s then the glass flips.
    const cycle = 8;
    const k = (t % cycle) / cycle;
    const flipping = k > 0.94;
    const cx = W / 2;
    const cy = this.s(250);
    const hw = this.s(54);
    const hh = this.s(78);
    ctx.save();
    ctx.translate(cx, cy);
    if (flipping) ctx.rotate(((k - 0.94) / 0.06) * Math.PI);
    ctx.lineWidth = this.s(7);
    ctx.beginPath();
    ctx.moveTo(-hw - this.s(8), -hh); ctx.lineTo(hw + this.s(8), -hh);
    ctx.moveTo(-hw - this.s(8), hh); ctx.lineTo(hw + this.s(8), hh);
    ctx.moveTo(-hw, -hh); ctx.lineTo(this.s(7), 0); ctx.lineTo(hw, hh);
    ctx.moveTo(hw, -hh); ctx.lineTo(-this.s(7), 0); ctx.lineTo(-hw, hh);
    ctx.stroke();
    const kk = flipping ? 1 : k / 0.94;
    const topH = hh * 0.8 * (1 - kk);
    if (topH > 1) {
      const w = (hw - this.s(7)) * (topH / hh);
      ctx.beginPath();
      ctx.moveTo(-w, -topH); ctx.lineTo(w, -topH); ctx.lineTo(0, -this.s(3)); ctx.closePath();
      ctx.fill();
    }
    const botH = hh * 0.75 * kk;
    ctx.beginPath();
    ctx.moveTo(-hw + this.s(8), hh - this.s(5)); ctx.lineTo(hw - this.s(8), hh - this.s(5)); ctx.lineTo(0, hh - this.s(5) - botH); ctx.closePath();
    ctx.fill();
    if (!flipping) ctx.fillRect(-this.s(2), 0, this.s(4), hh - this.s(5) - botH);
    ctx.restore();

    ctx.textAlign = 'center';
    ctx.font = this.font(40);
    const lines = wrap(ctx, `waiting on ${this.project.waitingOn || 'someone'}`, W * 0.7, 2);
    lines.forEach((l, i) => ctx.fillText(l, cx, this.s(392) + i * this.s(40)));
    ctx.globalAlpha = 0.65;
    ctx.font = this.font(26);
    ctx.fillText(`since ${timeAgo(this.project.lastStopped)}`, cx, H - this.s(26));
    ctx.globalAlpha = 1;
  }

  private drawIdle(t: number): void {
    const { ctx, W, H } = this;
    const color = phosphorColor(this.project);
    const cx = W / 2;
    const breath = 0.5 + 0.5 * Math.sin((t * Math.PI * 2) / 5);
    if (this.theme.idleArt && this.drawArt(this.s(70), this.s(40), W - this.s(140), H - this.s(150), color, 0.75 + 0.25 * breath)) {
      // The art carries its own title.
    } else {
      this.title(this.s(92), 58, 2);
      const cy = this.s(262);
      ctx.globalAlpha = 0.4 + 0.6 * breath;
      if (this.theme.widget === 'house') {
        // Outline house with a glowing window.
        const s = this.s(1);
        ctx.lineWidth = this.s(8);
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(cx - 70 * s, cy - 6 * s);
        ctx.lineTo(cx, cy - 66 * s);
        ctx.lineTo(cx + 70 * s, cy - 6 * s);
        ctx.moveTo(cx - 52 * s, cy - 20 * s);
        ctx.lineTo(cx - 52 * s, cy + 52 * s);
        ctx.lineTo(cx + 52 * s, cy + 52 * s);
        ctx.lineTo(cx + 52 * s, cy - 20 * s);
        ctx.moveTo(cx + 30 * s, cy - 40 * s);
        ctx.lineTo(cx + 30 * s, cy - 64 * s);
        ctx.lineTo(cx + 44 * s, cy - 64 * s);
        ctx.lineTo(cx + 44 * s, cy - 28 * s);
        ctx.stroke();
        ctx.strokeRect(cx - 14 * s, cy + 12 * s, 28 * s, 40 * s);
        ctx.fillRect(cx - 36 * s, cy - 6 * s, 18 * s, 16 * s);
      } else {
        const r = this.s(50) + this.s(7) * breath;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalCompositeOperation = 'destination-out';
        ctx.beginPath();
        ctx.arc(cx + r * 0.42, cy - r * 0.28, r * 0.86, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    ctx.globalAlpha = 0.85;
    ctx.textAlign = 'center';
    ctx.font = this.font(46);
    const dots = '.'.repeat(1 + (Math.floor(t * 1.5) % 3));
    ctx.fillText(`STANDBY${dots}`, cx, H - this.s(66));
    ctx.globalAlpha = 0.55;
    ctx.font = this.font(26);
    ctx.fillText(`last stopped ${timeAgo(this.project.lastStopped)}`, cx, H - this.s(30));
    ctx.globalAlpha = 1;
  }
}
