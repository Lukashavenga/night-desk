import {
  CanvasTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace, Texture, Vector2, Vector4,
} from 'three';
/** Artwork played through a tube (kept for art channels). */
export interface VibeConfig { name: string; arts: string[]; pan?: [number, number] }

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
  private flipEvery: number;

  constructor(private readonly ch: VibeConfig, private readonly index: number, width = 512) {
    const k = canvas(width);
    this.ctx = k.ctx;
    this.texture = k.tex;
    this.size = k.size;
    this.seed = (index * 0.377) % 1;
    this.nextGlitch = 3 + this.seed * 6;
    this.flipEvery = 0;
    this.nextOsd = 18 + this.seed * 20;
    this.art = new Texture();
    this.art.colorSpace = SRGBColorSpace;
    this.images = ch.arts.map((url, k) => {
      const img = new Image();
      img.onload = () => {
        if (k === this.current) this.show(k);
      };
      img.src = url;
      return img;
    });
    this.art.anisotropy = 8;
    this.drawOsd(0);
  }

  private images: HTMLImageElement[] = [];
  private current = 0;

  private show(k: number): void {
    const img = this.images[k];
    if (!img?.complete || !img.naturalWidth) return;
    this.current = k;
    this.art.image = img;
    this.aspect = img.naturalWidth / img.naturalHeight;
    this.art.needsUpdate = true;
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
      this.flipEvery++;
      const big = this.flipEvery % 3 === 0;
      this.glitchPeak = big ? 0.8 : 0.18 + Math.random() * 0.17;
      this.glitchEnd = t + (big ? 0.45 : 0.12 + Math.random() * 0.25);
      this.nextGlitch = t + 16 + Math.random() * 20; // rare, gentle tears; flips stay the event
      if (big) {
        this.osdUntil = t + 3.5;
        // Channel flip: switch to the next artwork mid-static.
        const next = (this.current + 1) % this.images.length;
        window.setTimeout(() => this.show(next), 180);
      }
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

