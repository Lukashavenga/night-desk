import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three';
import type { Project, ScreenState } from '../data';
import { screenStateOf } from '../data';
import { palette } from '../scene/palette';
import { activityLines, timeAgo, wrap } from './text';

export const SCREEN_FONT = 'VT323';
const FONT_STACK = `${SCREEN_FONT}, "Cascadia Mono", Consolas, monospace`;

/** Redraws per second for each state; static-ish states redraw rarely to save texture uploads. */
const STATE_FPS: Record<ScreenState, number> = { active: 15, waiting: 6, idle: 8, you: 2, archived: 0 };

/** Phosphor colour shown on the tube for a project in a given state. */
export function phosphorColor(p: Project): string {
  const s = screenStateOf(p);
  if (s === 'you') return palette.needsYou;
  if (s === 'waiting') return palette.waiting;
  return p.color;
}

/**
 * One CRT's screen content, drawn on a 4:3 canvas. Scanlines, curvature, pulse and
 * glow are added by the screen shader; this only draws the "signal".
 */
export class ScreenCanvas {
  readonly canvas: HTMLCanvasElement;
  readonly texture: CanvasTexture;
  private ctx: CanvasRenderingContext2D;
  private project!: Project;
  private state: ScreenState = 'active';
  private lastDraw = -Infinity;
  private dirty = true;
  private readonly W: number;
  private readonly H: number;
  /** Stagger redraws across screens so uploads don't land on the same frame. */
  private readonly phase = Math.random();

  constructor(width = 640) {
    this.W = width;
    this.H = Math.round((width * 3) / 4);
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.W;
    this.canvas.height = this.H;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable');
    this.ctx = ctx;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.minFilter = LinearMipmapLinearFilter;
    this.texture.magFilter = LinearFilter;
    this.texture.generateMipmaps = true;
  }

  setProject(p: Project): void {
    this.project = p;
    this.state = screenStateOf(p);
    this.dirty = true;
  }

  get screenState(): ScreenState {
    return this.state;
  }

  /** Redraws if due; returns true if the texture changed. */
  update(t: number): boolean {
    const fps = STATE_FPS[this.state];
    const due = fps > 0 && t - this.lastDraw >= 1 / fps && Math.floor(t * fps + this.phase) !== Math.floor(this.lastDraw * fps + this.phase);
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
    ctx.fillStyle = '#030403';
    ctx.fillRect(0, 0, W, H);
    if (this.state === 'archived') {
      ctx.restore();
      return;
    }
    const color = phosphorColor(this.project);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = this.s(10);
    ctx.textBaseline = 'alphabetic';

    this.header();
    switch (this.state) {
      case 'active': this.drawActive(t); break;
      case 'you': this.drawNeedsYou(t); break;
      case 'waiting': this.drawWaiting(t); break;
      case 'idle': this.drawIdle(t); break;
    }
    ctx.restore();
  }

  private header(): void {
    const { ctx, W } = this;
    const pad = this.s(34);
    ctx.textAlign = 'right';
    ctx.font = this.font(28);
    const tag = `[${{ active: 'ACTIVE', you: 'NEEDS YOU', waiting: 'WAITING', idle: 'IDLE', archived: '' }[this.state]}]`;
    ctx.fillText(tag, W - pad, this.s(68));
    const tagW = ctx.measureText(tag).width;
    ctx.font = this.font(40);
    ctx.textAlign = 'left';
    ctx.fillText(this.project.name.toUpperCase(), pad, this.s(70), W - pad * 2 - tagW - this.s(20));
    ctx.globalAlpha = 0.6;
    ctx.fillRect(pad, this.s(84), W - pad * 2, Math.max(1, this.s(2)));
    ctx.globalAlpha = 1;
  }

  private drawActive(t: number): void {
    const { ctx, W, H } = this;
    const pad = this.s(34);
    const top = this.s(100);
    const bottom = H - this.s(80);
    const lh = this.s(34);
    ctx.font = this.font(30);
    ctx.textAlign = 'left';
    const lines = activityLines(this.project).flatMap((l) => wrap(ctx, l, W - pad * 2, 3));
    const block = (lines.length + 1) * lh;
    const scroll = (t * this.s(14)) % block;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, top, W, bottom - top);
    ctx.clip();
    for (let rep = 0; rep < 3; rep++) {
      lines.forEach((l, i) => {
        const y = top + lh + rep * block + i * lh - scroll;
        if (y > top - lh && y < bottom + lh) ctx.fillText(l, pad, y);
      });
    }
    ctx.restore();

    // Prompt with blinking block cursor.
    ctx.font = this.font(32);
    const prompt = `> ${timeAgo(this.project.lastStopped)}`;
    const py = H - this.s(36);
    ctx.fillText(prompt, pad, py);
    if (Math.floor(t * 2) % 2 === 0) {
      const w = ctx.measureText(prompt + ' ').width;
      ctx.fillRect(pad + w, py - this.s(24), this.s(14), this.s(26));
    }
  }

  private drawNeedsYou(t: number): void {
    const { ctx, W } = this;
    const pad = this.s(34);
    // Warning triangle
    const cx = W / 2;
    const ty = this.s(108);
    const size = this.s(118);
    ctx.lineWidth = this.s(8);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, ty);
    ctx.lineTo(cx + size * 0.62, ty + size);
    ctx.lineTo(cx - size * 0.62, ty + size);
    ctx.closePath();
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.font = this.font(96);
    ctx.fillText('!', cx, ty + size * 0.9);

    ctx.font = this.font(56);
    ctx.fillText('NEEDS YOU', cx, this.s(290));
    ctx.font = this.font(36);
    const lines = wrap(ctx, this.project.nextAction || 'Check in', W - pad * 2, 3);
    lines.forEach((l, i) => ctx.fillText(l, cx, this.s(338) + i * this.s(36)));
    ctx.globalAlpha = Math.floor(t) % 2 ? 0.55 : 0.75;
    ctx.font = this.font(26);
    ctx.fillText(`stopped ${timeAgo(this.project.lastStopped)}`, cx, this.H - this.s(18));
    ctx.globalAlpha = 1;
  }

  private drawWaiting(t: number): void {
    const { ctx, W } = this;
    // Hourglass on the left; sand drains over 8 s then the glass flips.
    const cycle = 8;
    const k = (t % cycle) / cycle;
    const flip = Math.floor(t / cycle) % 2 === 1;
    const cx = this.s(140);
    const cy = this.s(250);
    const hw = this.s(60);
    const hh = this.s(90);
    ctx.save();
    ctx.translate(cx, cy);
    if (flip) ctx.rotate(Math.PI);
    ctx.lineWidth = this.s(6);
    ctx.beginPath();
    ctx.moveTo(-hw, -hh); ctx.lineTo(hw, -hh);
    ctx.lineTo(this.s(8), 0); ctx.lineTo(hw, hh);
    ctx.lineTo(-hw, hh); ctx.lineTo(-this.s(8), 0);
    ctx.closePath();
    ctx.stroke();
    // top sand (shrinking triangle) and bottom pile (growing)
    const topH = hh * 0.85 * (1 - k);
    if (topH > 1) {
      const w = (hw - this.s(8)) * (topH / hh);
      ctx.beginPath();
      ctx.moveTo(-w - this.s(6), -topH); ctx.lineTo(w + this.s(6), -topH); ctx.lineTo(0, -this.s(4)); ctx.closePath();
      ctx.fill();
    }
    const botH = hh * 0.8 * k;
    ctx.beginPath();
    ctx.moveTo(-hw + this.s(10), hh - this.s(6)); ctx.lineTo(hw - this.s(10), hh - this.s(6)); ctx.lineTo(0, hh - this.s(6) - botH); ctx.closePath();
    ctx.fill();
    ctx.fillRect(-this.s(2), 0, this.s(4), hh - this.s(6));
    ctx.restore();

    const x = this.s(250);
    ctx.textAlign = 'left';
    ctx.font = this.font(34);
    ctx.globalAlpha = 0.75;
    ctx.fillText('WAITING ON', x, this.s(176));
    ctx.globalAlpha = 1;
    ctx.font = this.font(50);
    const lines = wrap(ctx, this.project.waitingOn || 'someone', W - x - this.s(30), 3);
    lines.forEach((l, i) => ctx.fillText(l, x, this.s(228) + i * this.s(48)));
    ctx.font = this.font(28);
    ctx.globalAlpha = 0.7;
    ctx.fillText(`since ${timeAgo(this.project.lastStopped)}`, x, this.s(228) + lines.length * this.s(48) + this.s(14));
    ctx.globalAlpha = 1;
  }

  private drawIdle(t: number): void {
    const { ctx, W, H } = this;
    const cx = W / 2;
    const cy = this.s(225);
    const breath = 0.5 + 0.5 * Math.sin((t * Math.PI * 2) / 5);
    // Crescent moon that breathes in size and brightness.
    const r = this.s(54) + this.s(8) * breath;
    ctx.globalAlpha = 0.45 + 0.55 * breath;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(cx + r * 0.42, cy - r * 0.28, r * 0.86, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.8;
    ctx.textAlign = 'center';
    ctx.font = this.font(40);
    ctx.fillText('z z z', cx + r * 1.1, cy - r * 0.9 - this.s(10) * breath);
    ctx.font = this.font(32);
    ctx.fillText(`last stopped ${timeAgo(this.project.lastStopped)}`, cx, H - this.s(96));
    if (this.project.nextAction) {
      ctx.globalAlpha = 0.55;
      ctx.font = this.font(28);
      ctx.fillText(wrap(ctx, `next: ${this.project.nextAction}`, W - this.s(80), 1)[0], cx, H - this.s(52));
    }
    ctx.globalAlpha = 1;
  }
}
