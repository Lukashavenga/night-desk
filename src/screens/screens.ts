import {
  CanvasTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace, TextureLoader, Vector2, Vector4, type Texture,
} from 'three';
import fjordUrl from '../../assets/screens/fjord.png';
import type { Channel } from './channels';
import { themeImage, tintedArt } from './themes';

export const SCREEN_FONT = 'VT323';
const FONT = `${SCREEN_FONT}, Consolas, monospace`;

/** What a CRT needs from its picture source. */
export interface ScreenSource {
  readonly texture: CanvasTexture;
  readonly size: Vector2;
  /** Optional full-colour artwork the shader pans over (vibe channels). */
  readonly art?: Texture;
  /** Shader-side pan/zoom (scale.xy, offset.xy) and glitch amount, updated per frame. */
  readonly artXform: Vector4;
  glitch: number;
  update(t: number, dt: number): void;
  dispose(): void;
}

function canvas(w: number): { c: HTMLCanvasElement; ctx: CanvasRenderingContext2D; tex: CanvasTexture; size: Vector2 } {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = Math.round((w * 3) / 4);
  const ctx = c.getContext('2d')!;
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  return { c, ctx, tex, size: new Vector2(c.width, c.height) };
}

const loader = new TextureLoader();

/**
 * A "vibe" channel: artwork panned slowly by the shader (Ken Burns), with VHS tracking
 * glitches, an occasional channel-flip burst of static, and a VCR-style on-screen display.
 */
export class VibeScreen implements ScreenSource {
  readonly texture: CanvasTexture;
  readonly size: Vector2;
  readonly art: Texture;
  readonly artXform = new Vector4(1, 1, 0, 0);
  glitch = 0;
  private readonly ctx: CanvasRenderingContext2D;
  private aspect = 4 / 3;
  private nextGlitch: number;
  private glitchEnd = 0;
  private glitchPeak = 0;
  private osdUntil = 4;
  private nextOsd: number;
  private lastOsdKey = '';
  private readonly seed: number;

  constructor(private readonly ch: Channel, private readonly index: number, width = 512) {
    const k = canvas(width);
    this.ctx = k.ctx;
    this.texture = k.tex;
    this.size = k.size;
    this.seed = (index * 0.377) % 1;
    this.nextGlitch = 3 + this.seed * 6;
    this.nextOsd = 18 + this.seed * 20;
    this.art = loader.load(ch.art!, (t) => {
      const img = t.image as HTMLImageElement;
      this.aspect = img.naturalWidth / img.naturalHeight;
    });
    this.art.colorSpace = SRGBColorSpace;
    this.art.anisotropy = 8;
    this.drawOsd(0);
  }

  /** Pan/zoom over the image, keeping it covering the 4:3 tube. */
  private updateXform(t: number): void {
    const screenA = 4 / 3;
    let sx = 1;
    let sy = 1;
    if (this.aspect > screenA) sx = screenA / this.aspect;
    else sy = this.aspect / screenA;
    const [px, py] = this.ch.pan ?? [0.5, 0.5];
    const cycle = 26 + this.seed * 10;
    const k = 0.5 - 0.5 * Math.cos((t / cycle) * Math.PI * 2); // 0..1..0
    const zoom = 1.06 + 0.1 * k;
    sx /= zoom;
    sy /= zoom;
    const freeX = 1 - sx;
    const freeY = 1 - sy;
    const ox = freeX * (0.5 + 0.45 * px * (k - 0.5) * 2);
    const oy = freeY * (0.5 + 0.45 * py * (k - 0.5) * 2);
    // Texture v runs bottom→top, screen uv too, so offsets map directly.
    this.artXform.set(sx, sy, ox, oy);
  }

  private drawOsd(t: number): void {
    const { ctx } = this;
    const W = ctx.canvas.width;
    const H = ctx.canvas.height;
    const s = W / 640;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    if (t < this.osdUntil) {
      ctx.font = `${Math.round(46 * s)}px ${FONT}`;
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#d8ffe0';
      ctx.shadowColor = '#000';
      ctx.shadowBlur = 0;
      ctx.textAlign = 'right';
      ctx.fillText(`CH ${String(this.index).padStart(2, '0')}`, W - 52 * s, 34 * s);
      ctx.font = `${Math.round(28 * s)}px ${FONT}`;
      ctx.fillText(this.ch.name, W - 52 * s, 80 * s);
      ctx.textAlign = 'left';
      ctx.font = `${Math.round(30 * s)}px ${FONT}`;
      const secs = Math.floor(t + this.seed * 5000);
      const tc = `${String(Math.floor(secs / 3600) % 10)}:${String(Math.floor(secs / 60) % 60).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
      ctx.fillText(`▶ PLAY   SP ${tc}`, 52 * s, H - 70 * s);
    }
    this.texture.needsUpdate = true;
  }

  update(t: number, dt: number): void {
    this.updateXform(t);
    // Glitch schedule: short VHS tears, occasionally a bigger channel-flip with static + OSD.
    if (t > this.nextGlitch) {
      const big = Math.random() < 0.28;
      this.glitchPeak = big ? 1 : 0.35 + Math.random() * 0.3;
      this.glitchEnd = t + (big ? 0.45 : 0.12 + Math.random() * 0.25);
      this.nextGlitch = t + 6 + Math.random() * 12;
      if (big) this.osdUntil = t + 3.5;
    }
    if (t > this.nextOsd) {
      this.osdUntil = t + 3.5;
      this.nextOsd = t + 24 + Math.random() * 24;
    }
    const target = t < this.glitchEnd ? this.glitchPeak : 0;
    this.glitch += (target - this.glitch) * Math.min(1, dt * (target > this.glitch ? 40 : 10));
    const key = t < this.osdUntil ? `on${Math.floor(t)}` : 'off';
    if (key !== this.lastOsdKey) {
      this.lastOsdKey = key;
      this.drawOsd(t);
    }
  }

  dispose(): void {
    this.texture.dispose();
    this.art.dispose();
  }
}

/**
 * The entrance to the NIGHT//DESK terminal: fjord pixel art in cold phosphor, a title,
 * live status from the board and a blinking prompt.
 */
export class TerminalScreen implements ScreenSource {
  readonly texture: CanvasTexture;
  readonly size: Vector2;
  readonly artXform = new Vector4(1, 1, 0, 0);
  glitch = 0;
  private readonly ctx: CanvasRenderingContext2D;
  private info = { you: 0, waiting: 0, total: 0 };
  private lastKey = '';
  private dirty = true;

  constructor(width = 768) {
    const k = canvas(width);
    this.ctx = k.ctx;
    this.texture = k.tex;
    this.size = k.size;
  }

  setInfo(info: { you: number; waiting: number; total: number }): void {
    this.info = info;
    this.dirty = true;
  }

  update(t: number): void {
    const key = `${Math.floor(t * 2) % 2}`;
    if (!this.dirty && key === this.lastKey) return;
    this.lastKey = key;
    this.dirty = false;
    this.draw(t);
  }

  private draw(t: number): void {
    const { ctx } = this;
    const W = ctx.canvas.width;
    const H = ctx.canvas.height;
    const s = W / 640;
    const color = '#76d6ff';
    ctx.fillStyle = '#020407';
    ctx.fillRect(0, 0, W, H);
    const pad = 64 * s;
    const top = 118 * s;
    const artH = H - top - 96 * s;
    const img = themeImage(fjordUrl, () => (this.dirty = true));
    if (img) {
      const art = tintedArt(img, color);
      const k = Math.max((W - pad * 2) / art.width, artH / art.height);
      const cw = (W - pad * 2) / k;
      const chh = artH / k;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(art, (art.width - cw) / 2, (art.height - chh) / 2, cw, chh, pad, top, W - pad * 2, artH);
      ctx.imageSmoothingEnabled = true;
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 3 * s;
    ctx.strokeRect(pad, top, W - pad * 2, artH);
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 8 * s;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `${Math.round(62 * s)}px ${FONT}`;
    ctx.fillText('NIGHT//DESK', W / 2, 96 * s);
    ctx.textAlign = 'left';
    ctx.font = `${Math.round(30 * s)}px ${FONT}`;
    const { you, waiting, total } = this.info;
    const status = you ? `> ${you} quest${you > 1 ? 's' : ''} need${you > 1 ? '' : 's'} you · enter` : `> ${total} quests · ${waiting} waiting · enter`;
    ctx.fillStyle = you ? '#ff6a5a' : color;
    ctx.shadowColor = ctx.fillStyle;
    ctx.fillText(status, pad, H - 42 * s);
    if (Math.floor(t * 2) % 2 === 0) {
      const w = ctx.measureText(status + ' ').width;
      ctx.fillRect(pad + w, H - 64 * s, 14 * s, 24 * s);
    }
    ctx.shadowBlur = 0;
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
