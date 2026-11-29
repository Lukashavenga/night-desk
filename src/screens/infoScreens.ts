import { getTimes } from 'suncalc';
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace, Vector2, Vector4 } from 'three';
import { attentionOf, type BoardState } from '../data/board';
import type { Weather, WeatherKind } from '../data/weather';
import { AMSTERDAM } from '../time/sceneTime';
import type { ScreenSource } from './screens';
import { localOr } from '../localAssets';
import { themeImage, tintedArt } from './themes';
import fjordUrl from '../../assets/screens/fjord.png';
import galaxyUrl from '../../assets/screens/galaxy.png';
import sourcebookUrl from '../../assets/screens/sourcebook.jpg';
import dungeonUrl from '../../assets/terminal/dungeon.png';
import skylineUrl from '../../assets/screens/amsterdam.png';
import worldUrl from '../../assets/screens/world.png';

export type InfoKind = 'game' | 'chronos' | 'sky' | 'realms' | 'quests' | 'ledger' | 'mana' | 'omen';

/** Pixel-art backdrop behind each screen's info (tinted to the tube's phosphor unless 'color'). */
const BG: Partial<Record<InfoKind, { url: string; alpha: number; color?: boolean }>> = {
  game: { url: fjordUrl, alpha: 1 },
  chronos: { url: worldUrl, alpha: 0.32 },
  sky: { url: skylineUrl, alpha: 0.42 },
  quests: { url: dungeonUrl, alpha: 0.3 },
  ledger: { url: localOr('sourcebook', sourcebookUrl), alpha: 0.22, color: true },
  mana: { url: galaxyUrl, alpha: 0.4 },
  omen: { url: galaxyUrl, alpha: 0.3 },
};

/** Everything the info screens read. */
export interface DeskInfo {
  board?: BoardState;
  weather?: Weather;
  /** Scene clock (follows ?time= / ?speed=); defaults to the real time. */
  now?: () => Date;
}

const VT = 'VT323, Consolas, monospace';
const PX = 'Silkscreen, VT323, monospace';

const WX_TEXT: Record<WeatherKind, string> = {
  clear: 'CLEAR', partly: 'PARTLY CLOUDY', cloudy: 'OVERCAST', fog: 'FOG', drizzle: 'DRIZZLE', rain: 'RAIN', snow: 'SNOW', storm: 'STORM',
};

const fmtCache = new Map<string, Intl.DateTimeFormat>();
/** Formats in a time zone; formatters are cached (building one per call was the screens' main CPU cost). */
const fmt = (d: Date, tz: string, o: Intl.DateTimeFormatOptions) => {
  const key = tz + JSON.stringify(o);
  let f = fmtCache.get(key);
  if (!f) fmtCache.set(key, (f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', ...o })));
  return f.format(d);
};

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width <= maxW || !line) line = test;
    else {
      out.push(line);
      line = w;
    }
  }
  if (line) out.push(line);
  if (out.length > maxLines) {
    out.length = maxLines;
    out[maxLines - 1] = out[maxLines - 1].replace(/\s*\S*$/, '') + '…';
  }
  return out;
}

/**
 * A readable-from-across-the-room info screen: one big idea per tube, chunky phosphor type,
 * an inverse title strip like an old OS window, a faint dither pattern and pixel corner marks.
 */
export class InfoScreen implements ScreenSource {
  readonly texture: CanvasTexture;
  readonly size: Vector2;
  readonly artXform = new Vector4(1, 1, 0, 0);
  glitch = 0;
  private readonly ctx: CanvasRenderingContext2D;
  private info: DeskInfo = {};
  private lastKey = '';
  private dirty = true;
  private nextGlitch: number;
  private glitchEnd = 0;
  private dither?: CanvasPattern;

  constructor(private readonly kind: InfoKind, private readonly color: string, width = 640, seed = 0) {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = Math.round((width * 3) / 4);
    this.ctx = c.getContext('2d')!;
    this.texture = new CanvasTexture(c);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.minFilter = LinearMipmapLinearFilter;
    this.texture.magFilter = LinearFilter;
    this.size = new Vector2(c.width, c.height);
    this.nextGlitch = 8 + seed * 14;
    const p = document.createElement('canvas');
    p.width = p.height = 4;
    const pc = p.getContext('2d')!;
    pc.fillStyle = color;
    pc.globalAlpha = 0.07;
    pc.fillRect(0, 0, 1, 1);
    pc.fillRect(2, 2, 1, 1);
    this.dither = this.ctx.createPattern(p, 'repeat') ?? undefined;
  }

  setInfo(info: DeskInfo): void {
    this.info = info;
    this.dirty = true;
  }

  update(t: number, dt: number): void {
    // A small tracking wobble now and then, so the tubes feel analog.
    if (t > this.nextGlitch) {
      this.glitchEnd = t + 0.12 + Math.random() * 0.12;
      this.nextGlitch = t + 14 + Math.random() * 20;
    }
    const target = t < this.glitchEnd ? 0.3 : 0;
    this.glitch += (target - this.glitch) * Math.min(1, dt * 30);
    const key = String(Math.floor(t * 2));
    if (!this.dirty && key === this.lastKey) return;
    this.lastKey = key;
    this.dirty = false;
    this.draw(t);
  }

  dispose(): void {
    this.texture.dispose();
  }

  // ---------------------------------------------------------------------------

  private get s(): number {
    return this.ctx.canvas.width / 640;
  }

  private font(px: number, family = VT): string {
    return `${Math.round(px * this.s)}px ${family}`;
  }

  private text(str: string, x: number, y: number, px: number, opts: { align?: CanvasTextAlign; color?: string; family?: string; alpha?: number; max?: number } = {}): number {
    const { ctx, s } = this;
    ctx.font = this.font(px, opts.family);
    ctx.textAlign = opts.align ?? 'left';
    ctx.fillStyle = opts.color ?? this.color;
    ctx.shadowColor = opts.color ?? this.color;
    ctx.shadowBlur = 10 * s;
    ctx.globalAlpha = opts.alpha ?? 1;
    ctx.save();
    ctx.shadowBlur = 0;
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(3, px * 0.14) * s;
    ctx.strokeStyle = 'rgba(0,0,0,0.78)';
    ctx.strokeText(str, x * s, y * s, opts.max ? opts.max * s : undefined);
    ctx.restore();
    ctx.fillText(str, x * s, y * s, opts.max ? opts.max * s : undefined);
    ctx.globalAlpha = 1;
    return ctx.measureText(str).width / s;
  }

  private frame(title: string, right = ''): void {
    const { ctx, s } = this;
    const W = ctx.canvas.width;
    const H = ctx.canvas.height;
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#020306';
    ctx.fillRect(0, 0, W, H);
    const bg = BG[this.kind];
    const img = bg ? themeImage(bg.url, () => (this.dirty = true)) : undefined;
    if (bg && img) {
      const src = bg.color ? img : tintedArt(img, this.color);
      const sw = src instanceof HTMLImageElement ? src.naturalWidth : src.width;
      const sh = src instanceof HTMLImageElement ? src.naturalHeight : src.height;
      const k = Math.max(W / sw, H / sh);
      const cw = W / k;
      const ch = H / k;
      ctx.save();
      ctx.globalAlpha = bg.alpha;
      ctx.imageSmoothingEnabled = !!bg.color;
      ctx.drawImage(src, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, W, H);
      ctx.restore();
    }
    if (this.dither) {
      ctx.fillStyle = this.dither;
      ctx.fillRect(0, 0, W, H);
    }
    if (!title) return;
    // Title strip (inverse video), inside the tube's safe area.
    ctx.fillStyle = this.color;
    ctx.fillRect(56 * s, 40 * s, W - 112 * s, 48 * s);
    ctx.fillStyle = '#020306';
    ctx.font = this.font(22, PX);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`◆ ${title}`, 70 * s, 65 * s);
    ctx.textAlign = 'right';
    ctx.fillText(right, W - 70 * s, 65 * s);
    ctx.textBaseline = 'alphabetic';
    // Pixel corner marks
    ctx.fillStyle = this.color;
    for (const [x, y] of [[56, 104], [576, 104], [56, 428], [576, 428]]) {
      ctx.fillRect((x - 4) * s, (y - 4) * s, 8 * s, 8 * s);
    }
  }

  private bar(x: number, y: number, w: number, h: number, pct: number, color = this.color): void {
    const { ctx, s } = this;
    ctx.shadowBlur = 0;
    ctx.strokeStyle = color;
    ctx.lineWidth = 3 * s;
    ctx.strokeRect(x * s, y * s, w * s, h * s);
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 10 * s;
    const n = Math.round((Math.max(0, Math.min(100, pct)) / 100) * 12);
    const cw = (w - 10) / 12;
    for (let i = 0; i < n; i++) ctx.fillRect((x + 5 + i * cw) * s, (y + 5) * s, (cw - 3) * s, (h - 10) * s);
  }

  /** Simple chunky weather icons drawn with canvas shapes. */
  private wxIcon(kind: WeatherKind, isDay: boolean, cx: number, cy: number, r: number, t: number): void {
    const { ctx, s } = this;
    ctx.save();
    ctx.translate(cx * s, cy * s);
    ctx.scale(s, s);
    ctx.fillStyle = this.color;
    ctx.strokeStyle = this.color;
    ctx.shadowColor = this.color;
    ctx.shadowBlur = 12;
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    const sun = (x: number, y: number, rr: number) => {
      if (!isDay) {
        ctx.beginPath();
        ctx.arc(x, y, rr, 0.6, Math.PI * 2 - 0.6, false);
        ctx.arc(x + rr * 0.45, y - rr * 0.2, rr * 0.75, Math.PI * 2 - 0.9, 0.9, true);
        ctx.fill();
        return;
      }
      ctx.beginPath();
      ctx.arc(x, y, rr * 0.55, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + t * 0.4;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(a) * rr * 0.75, y + Math.sin(a) * rr * 0.75);
        ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
        ctx.stroke();
      }
    };
    const cloud = (x: number, y: number, rr: number, alpha = 1) => {
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(x - rr * 0.45, y + rr * 0.1, rr * 0.42, 0, Math.PI * 2);
      ctx.arc(x + rr * 0.05, y - rr * 0.18, rr * 0.55, 0, Math.PI * 2);
      ctx.arc(x + rr * 0.55, y + rr * 0.12, rr * 0.38, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(x - rr * 0.85, y + rr * 0.1, rr * 1.75, rr * 0.42);
      ctx.globalAlpha = 1;
    };
    switch (kind) {
      case 'clear': sun(0, 0, r); break;
      case 'partly': sun(-r * 0.35, -r * 0.3, r * 0.7); cloud(r * 0.15, r * 0.2, r * 0.75); break;
      case 'cloudy': case 'fog':
        cloud(-r * 0.2, -r * 0.15, r * 0.6, 0.55);
        cloud(r * 0.15, r * 0.15, r * 0.8);
        if (kind === 'fog') for (let i = 0; i < 3; i++) ctx.fillRect(-r, r * 0.75 + i * 12, r * 2, 5);
        break;
      default: {
        cloud(0, -r * 0.25, r * 0.85);
        const drops = kind === 'drizzle' ? 3 : 5;
        for (let i = 0; i < drops; i++) {
          const x = -r * 0.7 + i * (r * 1.4 / (drops - 1 || 1));
          const off = ((t * 60 + i * 13) % 24);
          if (kind === 'snow') ctx.fillRect(x - 4, r * 0.45 + off, 8, 8);
          else ctx.fillRect(x - 3, r * 0.4 + off, 6, 18);
        }
        if (kind === 'storm') {
          ctx.beginPath();
          ctx.moveTo(0, r * 0.2); ctx.lineTo(-r * 0.2, r * 0.75); ctx.lineTo(r * 0.05, r * 0.7); ctx.lineTo(-r * 0.1, r * 1.15);
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }

  private draw(t: number): void {
    const now = this.info.now?.() ?? new Date();
    switch (this.kind) {
      case 'game': this.drawGame(t); break;
      case 'chronos': this.drawChronos(now, t); break;
      case 'sky': this.drawSky(t); break;
      case 'realms': this.drawRealms(now); break;
      case 'quests': this.drawQuests(t); break;
      case 'ledger': this.drawLedger(now); break;
      case 'mana': this.drawMana(); break;
      case 'omen': this.drawOmen(); break;
    }
    this.texture.needsUpdate = true;
  }

  private drawChronos(now: Date, t: number): void {
    const tz = AMSTERDAM.tz;
    this.frame('CHRONOS', 'AMSTERDAM');
    const hh = fmt(now, tz, { hour: '2-digit' });
    const mm = fmt(now, tz, { minute: '2-digit' }).padStart(2, '0');
    const colon = Math.floor(t * 2) % 2 === 0 ? ':' : ' ';
    this.text(`${hh}${colon}${mm}`, 320, 236, 170, { align: 'center' });
    this.text(fmt(now, tz, { weekday: 'short', day: 'numeric', month: 'short' }).toUpperCase(), 320, 282, 38, { align: 'center' });
    const times = getTimes(now, AMSTERDAM.lat, AMSTERDAM.lon);
    const hm = (d: Date | null) => (d ? fmt(d, tz, { hour: '2-digit', minute: '2-digit' }) : '--:--');
    this.text(`☀ ${hm(times.sunrise)} · ☾ ${hm(times.sunset)}`, 320, 316, 28, { align: 'center', alpha: 0.75 });
    const amsDay = fmt(now, tz, { year: 'numeric', month: '2-digit', day: '2-digit' });
    const realms = [{ tz: 'America/New_York', code: 'NYC' }, { tz: 'America/Los_Angeles', code: 'CAL' }, { tz: 'Australia/Sydney', code: 'SYD' }];
    realms.forEach((r, i) => {
      const x = 140 + i * 180;
      const day = fmt(now, r.tz, { year: 'numeric', month: '2-digit', day: '2-digit' });
      const rel = day > amsDay ? ' +1' : day < amsDay ? ' -1' : '';
      this.text(`${r.code}${rel}`, x, 362, 22, { align: 'center', family: PX, alpha: 0.85 });
      this.text(fmt(now, r.tz, { hour: '2-digit', minute: '2-digit' }), x, 414, 58, { align: 'center' });
    });
  }

  /** The fjord as a game title screen, waiting for PRESS START (opens the terminal). */
  private drawGame(t: number): void {
    const { ctx, s } = this;
    const W = ctx.canvas.width;
    this.frame('', '');
    // Hide the title strip for this one: a clean title screen.
    const img = themeImage(fjordUrl, () => (this.dirty = true));
    if (img) {
      const art = tintedArt(img, this.color);
      const k = Math.max(W / art.width, ctx.canvas.height / art.height);
      const cw = W / k;
      const ch = ctx.canvas.height / k;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(art, (art.width - cw) / 2, (art.height - ch) / 2, cw, ch, 0, 0, W, ctx.canvas.height);
      ctx.imageSmoothingEnabled = true;
    }
    const grad = ctx.createLinearGradient(0, 0, 0, 190 * s);
    grad.addColorStop(0, 'rgba(2,3,6,0.9)');
    grad.addColorStop(0.6, 'rgba(2,3,6,0.62)');
    grad.addColorStop(1, 'rgba(2,3,6,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, 190 * s);
    // And a floor under the prompt, so it doesn't fight the glitter on the water.
    const floor = ctx.createLinearGradient(0, 330 * s, 0, 480 * s);
    floor.addColorStop(0, 'rgba(2,3,6,0)');
    floor.addColorStop(0.5, 'rgba(2,3,6,0.7)');
    floor.addColorStop(1, 'rgba(2,3,6,0.82)');
    ctx.fillStyle = floor;
    ctx.fillRect(0, 330 * s, W, 150 * s);
    this.text('NIGHT//DESK', 320, 138, 66, { align: 'center', family: PX });
    this.text('— A QUEST LOG IN THE NORTH —', 320, 168, 24, { align: 'center', alpha: 0.85 });
    const live = this.info.board?.projects.filter((p) => p.status !== 'archived') ?? [];
    const you = live.filter((p) => attentionOf(p) === 'you').length;
    if (Math.floor(t * 1.6) % 2 === 0) this.text('▶ PRESS START', 320, 392, 40, { align: 'center', family: PX, color: '#ffffff' });
    this.text(you ? `! ${you} QUEST${you > 1 ? 'S' : ''} AWAIT${you > 1 ? '' : 'S'}` : `${live.length} QUESTS · ALL CLEAR`, 320, 430, 24, { align: 'center', family: PX, color: you ? '#ff5a4a' : this.color });
    this.text('1P', 80, 66, 22, { family: PX, alpha: 0.8 });
    this.text('CREDIT 01', 560, 66, 22, { family: PX, align: 'right', alpha: 0.8 });
  }

  private drawSky(t: number): void {
    const w = this.info.weather;
    this.frame('SKY', 'AMS');
    if (!w) {
      this.text('NO SIGNAL', 320, 260, 70, { align: 'center' });
      return;
    }
    this.wxIcon(w.kind, w.isDay, 175, 196, 72, t);
    this.text(`${Math.round(w.temp)}°`, 420, 238, 150, { align: 'center' });
    this.text(WX_TEXT[w.kind], 320, 310, 40, { align: 'center' });
    const row = (label: string, d: { max: number; min: number; rainChance: number }, y: number) => {
      this.text(label, 76, y, 34, { alpha: 0.75, family: PX });
      this.text(`${Math.round(d.max)}°/${Math.round(d.min)}°`, 300, y, 48, { align: 'center' });
      this.text(`${Math.round(d.rainChance)}%`, 560, y, 48, { align: 'right' });
    };
    row('TODAY', w.today, 368);
    row('TMRW', w.tomorrow, 420);
  }

  private drawRealms(now: Date): void {
    this.frame('REALMS', 'WORLD TIME');
    const amsDay = fmt(now, AMSTERDAM.tz, { year: 'numeric', month: '2-digit', day: '2-digit' });
    const rows = [
      { tz: 'America/New_York', code: 'NYC' },
      { tz: 'America/Los_Angeles', code: 'CAL' },
      { tz: 'Australia/Sydney', code: 'SYD' },
    ];
    rows.forEach((r, i) => {
      const y = 196 + i * 98;
      const hour = Number(fmt(now, r.tz, { hour: '2-digit' }));
      const day = fmt(now, r.tz, { year: 'numeric', month: '2-digit', day: '2-digit' });
      const rel = day > amsDay ? '+1' : day < amsDay ? '-1' : '';
      this.text(r.code, 76, y, 44, { family: PX });
      this.text(fmt(now, r.tz, { hour: '2-digit', minute: '2-digit' }), 470, y + 6, 110, { align: 'right' });
      const night = hour < 7 || hour >= 19;
      this.text(night ? '☾' : '☀', 540, y - 4, 48, { align: 'center', alpha: 0.85 });
      if (rel) this.text(`${rel}D`, 540, y + 30, 26, { align: 'center', alpha: 0.7 });
    });
  }

  private drawQuests(t: number): void {
    const live = this.info.board?.projects.filter((p) => p.status !== 'archived') ?? [];
    const you = live.filter((p) => attentionOf(p) === 'you');
    const wait = live.filter((p) => attentionOf(p) === 'waiting');
    const red = '#ff5a4a';
    const amber = '#ffc247';
    this.frame('QUESTS', `${live.length} ACTIVE`);
    if (you.length) {
      const blink = Math.floor(t * 2) % 2 === 0 ? 1 : 0.55;
      this.text(String(you.length), 92, 236, 150, { color: red, alpha: blink });
      this.text('NEED YOU', 200, 206, 46, { color: red, family: PX });
      this.text(you.map((p) => p.name.toUpperCase()).join(', '), 200, 246, 34, { color: red, max: 370 });
    } else {
      this.text('ALL CLEAR', 320, 220, 80, { align: 'center' });
    }
    let y = 304;
    for (const p of wait.slice(0, 2)) {
      this.text(`◷ ${p.name.toUpperCase()}`, 76, y, 36, { color: amber, max: 300 });
      this.text(`← ${(p.waitingOn || 'someone').toUpperCase()}`, 560, y, 30, { color: amber, align: 'right', max: 190, alpha: 0.85 });
      y += 44;
    }
    const steady = live.length - you.length - wait.length;
    this.text(`✓ ${steady} STEADY · ${this.info.board?.inbox.length ?? 0} IDEAS`, 320, 420, 32, { align: 'center', alpha: 0.75 });
  }

  private drawLedger(now: Date): void {
    const tz = AMSTERDAM.tz;
    this.frame('LEDGER', fmt(now, tz, { weekday: 'short', day: 'numeric', month: 'short' }).toUpperCase());
    const events = (this.info.board?.schedule?.events ?? [])
      .filter((e) => Date.parse(e.start) > now.getTime() - 30 * 60_000)
      .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
      .slice(0, 2);
    this.drawOmenLine(now);
    if (!events.length) {
      this.text('NOTHING SCHEDULED', 320, 230, 52, { align: 'center' });
      return;
    }
    const dayKey = (d: Date) => fmt(d, tz, { year: 'numeric', month: '2-digit', day: '2-digit' });
    const today = dayKey(now);
    const tomorrow = dayKey(new Date(now.getTime() + 864e5));
    events.forEach((e, i) => {
      const d = new Date(e.start);
      const y = 168 + i * 88;
      const k = dayKey(d);
      const label = k === today ? '' : k === tomorrow ? 'TMRW' : fmt(d, tz, { weekday: 'short' }).toUpperCase();
      this.text(fmt(d, tz, { hour: '2-digit', minute: '2-digit' }), 76, y + 10, 64);
      if (label) this.text(label, 76, y + 42, 24, { family: PX, alpha: 0.7 });
      this.text(e.title.toUpperCase(), 230, y, 40, { max: 340 });
      if (e.location) this.text(e.location, 230, y + 34, 30, { alpha: 0.65, max: 340 });
    });
  }

  private drawOmenLine(now: Date): void {
    const pool = (this.info.board?.notes ?? []).filter((n) => n.remind).sort((a, c) => a.id.localeCompare(c.id));
    const note = pool.length ? pool[Math.floor(now.getTime() / 864e5) % pool.length] : undefined;
    if (!note) return;
    const { ctx, s } = this;
    ctx.shadowBlur = 0;
    ctx.fillStyle = this.color;
    ctx.globalAlpha = 0.5;
    ctx.fillRect(70 * s, 336 * s, 500 * s, 2 * s);
    ctx.globalAlpha = 1;
    ctx.font = this.font(30);
    const lines = wrap(ctx, `“${note.text}”`, 500 * s, 2);
    lines.forEach((l, i) => this.text(l, 320, 374 + i * 32, 30, { align: 'center', color: '#e8d9ff' }));
  }

  private drawMana(): void {
    const u = this.info.board?.usage;
    this.frame('MANA', u?.plan ? `CLAUDE ${u.plan.toUpperCase()}` : 'CLAUDE');
    if (!u) {
      this.text('NO READING', 320, 260, 64, { align: 'center' });
      return;
    }
    const amber = '#ffc247';
    const red = '#ff5a4a';
    const col = (p: number) => (p >= 80 ? red : p >= 60 ? amber : this.color);
    this.text('SESSION', 76, 170, 30, { family: PX, alpha: 0.8 });
    this.text(`${u.session.pct}%`, 564, 186, 96, { align: 'right', color: col(u.session.pct) });
    this.bar(76, 200, 488, 46, u.session.pct, col(u.session.pct));
    this.text('WEEK', 76, 304, 30, { family: PX, alpha: 0.8 });
    this.text(`${u.week.pct}%`, 564, 320, 96, { align: 'right', color: col(u.week.pct) });
    this.bar(76, 334, 488, 46, u.week.pct, col(u.week.pct));
    this.text(`RESETS ${u.session.resets.toUpperCase()}`, 320, 422, 30, { align: 'center', alpha: 0.7 });
  }

  private drawOmen(): void {
    const b = this.info.board;
    this.frame('OMEN', 'TODAY');
    const pool = (b?.notes ?? []).filter((n) => n.remind).sort((a, c) => a.id.localeCompare(c.id));
    const note = pool.length ? pool[Math.floor((this.info.now?.() ?? new Date()).getTime() / 864e5) % pool.length] : undefined;
    const { ctx } = this;
    ctx.font = this.font(46);
    const lines = wrap(ctx, note ? `“${note.text}”` : 'No omens today.', 488 * this.s, 4);
    const y0 = 196 + (4 - lines.length) * 22;
    lines.forEach((l, i) => this.text(l, 320, y0 + i * 50, 46, { align: 'center' }));
    if (note?.topic) this.text(`— ${note.topic.toUpperCase()}`, 320, y0 + lines.length * 50 + 4, 28, { align: 'center', alpha: 0.7 });
    this.text(`INBOX ${b?.inbox.length ?? 0}  ·  SCROLLS ${b?.notes.length ?? 0}`, 320, 424, 30, { align: 'center', alpha: 0.7, family: PX });
  }
}
