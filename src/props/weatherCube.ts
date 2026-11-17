import {
  CanvasTexture, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, PlaneGeometry, SRGBColorSpace,
  SphereGeometry,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Weather, WeatherKind } from '../data/weather';

const PX = 6; // logical pixel size on the 384px canvas (64x64 pixel display)

/**
 * Little square weather gadget with a 64x64 pixel display: Amsterdam now and tomorrow,
 * from live Open-Meteo data. Icons animate (rain falls, sun rays turn, clouds drift).
 */
export class WeatherCube {
  readonly group = new Group();
  private readonly canvas = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  private readonly tex: CanvasTexture;
  private weather?: Weather;
  private lastFrame = -1;

  constructor() {
    this.canvas.width = this.canvas.height = 384;
    this.ctx = this.canvas.getContext('2d')!;
    this.tex = new CanvasTexture(this.canvas);
    this.tex.colorSpace = SRGBColorSpace;
    const shell = new Mesh(
      new RoundedBoxGeometry(0.1, 0.1, 0.075, 5, 0.012),
      new MeshPhysicalMaterial({ color: '#e8dcc4', roughness: 0.45, clearcoat: 0.4, clearcoatRoughness: 0.3 }),
    );
    shell.position.y = 0.05;
    shell.castShadow = true;
    shell.receiveShadow = true;
    const bezel = new Mesh(new PlaneGeometry(0.084, 0.084), new MeshPhysicalMaterial({ color: '#111', roughness: 0.3 }));
    bezel.position.set(0, 0.05, 0.0376);
    const screen = new Mesh(new PlaneGeometry(0.076, 0.076), new MeshBasicMaterial({ map: this.tex, toneMapped: false }));
    screen.material.color.setScalar(1.8);
    screen.position.set(0, 0.05, 0.0378);
    const glass = new Mesh(
      new PlaneGeometry(0.084, 0.084),
      new MeshPhysicalMaterial({ color: '#000', roughness: 0.04, clearcoat: 1, transparent: true, opacity: 0.18, envMapIntensity: 1.6 }),
    );
    glass.position.set(0, 0.05, 0.0382);
    // Little antenna with a red tip.
    const ant = new Mesh(new CylinderGeometry(0.0012, 0.0016, 0.05, 6), new MeshPhysicalMaterial({ color: '#8a8f96', metalness: 1, roughness: 0.3 }));
    ant.position.set(0.035, 0.124, -0.02);
    ant.rotation.z = -0.25;
    const tip = new Mesh(new SphereGeometry(0.0035, 10, 8), new MeshBasicMaterial({ color: '#ff3a2a', toneMapped: false }));
    tip.position.set(0.0415, 0.148, -0.02);
    tip.material.color.setScalar(1).multiplyScalar(1.5);
    this.group.add(shell, bezel, screen, glass, ant, tip);
    this.group.name = 'weather_cube';
  }

  setWeather(w: Weather): void {
    this.weather = w;
    this.lastFrame = -1;
  }

  update(t: number): void {
    const frame = Math.floor(t * 4);
    if (frame === this.lastFrame || !this.weather) return;
    this.lastFrame = frame;
    this.draw(this.weather, t);
    this.tex.needsUpdate = true;
  }

  // --- pixel drawing helpers (64x64 grid) -----------------------------------
  private px(x: number, y: number, c: string, w = 1, h = 1): void {
    this.ctx.fillStyle = c;
    this.ctx.fillRect(Math.round(x) * PX, Math.round(y) * PX, w * PX - 1, h * PX - 1);
  }

  private text(s: string, x: number, y: number, c: string, size = 7, align: CanvasTextAlign = 'left'): void {
    const ctx = this.ctx;
    ctx.fillStyle = c;
    ctx.font = `${size * PX}px VT323, monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = 'top';
    ctx.fillText(s, x * PX, y * PX);
  }

  private icon(kind: WeatherKind, isDay: boolean, cx: number, cy: number, r: number, t: number): void {
    const sun = '#ffd34a';
    const cloud = '#d8e2ef';
    const dark = '#8a97a8';
    const drawSun = () => {
      for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r) this.px(cx + x, cy + y, sun);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + t * 0.5;
        this.px(cx + Math.cos(a) * (r + 3), cy + Math.sin(a) * (r + 3), sun);
        this.px(cx + Math.cos(a) * (r + 4), cy + Math.sin(a) * (r + 4), sun);
      }
    };
    const drawMoon = () => {
      for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
        if (x * x + y * y <= r * r && (x - 3) * (x - 3) + (y + 2) * (y + 2) > r * r * 0.7) this.px(cx + x, cy + y, '#f1e6b8');
      }
    };
    const drawCloud = (ox: number, oy: number, c: string, s = 1) => {
      const blobs = [[0, 0, 5], [5, -2, 6], [11, 0, 5], [5, 2, 5]];
      for (const [bx, by, br] of blobs) {
        const rr = br * s;
        for (let y = -rr; y <= rr; y++) for (let x = -rr; x <= rr; x++) {
          if (x * x + y * y <= rr * rr && by + y <= 3 * s) this.px(ox + bx * s + x, oy + by * s + y, c);
        }
      }
    };
    const drift = Math.sin(t * 0.8) * 1.5;
    switch (kind) {
      case 'clear': isDay ? drawSun() : drawMoon(); break;
      case 'partly':
        isDay ? drawSun() : drawMoon();
        drawCloud(cx - 4 + drift, cy + 3, cloud, 0.8);
        break;
      case 'cloudy': case 'fog':
        drawCloud(cx - 10 + drift, cy - 3, dark, 0.9);
        drawCloud(cx - 6 - drift, cy + 1, cloud, 1);
        if (kind === 'fog') for (let i = 0; i < 3; i++) this.px(cx - 10 + ((i * 7 + Math.floor(t * 3)) % 4), cy + 7 + i * 2, '#aab4c0', 18, 1);
        break;
      case 'drizzle': case 'rain': case 'storm': case 'snow': {
        drawCloud(cx - 8, cy - 5, kind === 'storm' ? '#6a7484' : dark, 1);
        const drops = kind === 'drizzle' ? 4 : 7;
        for (let i = 0; i < drops; i++) {
          const x = cx - 8 + i * 3;
          const y = cy + 3 + ((i * 5 + Math.floor(t * 12)) % 9);
          this.px(x, y, kind === 'snow' ? '#ffffff' : '#5ab8ff', 1, kind === 'snow' ? 1 : 2);
        }
        if (kind === 'storm' && Math.floor(t * 2) % 5 === 0) {
          for (let i = 0; i < 6; i++) this.px(cx + 2 - (i % 2), cy + 2 + i, '#ffe14a');
        }
        break;
      }
    }
  }

  private draw(w: Weather, t: number): void {
    const ctx = this.ctx;
    ctx.fillStyle = '#04060a';
    ctx.fillRect(0, 0, 384, 384);
    // faint pixel grid
    ctx.fillStyle = '#0a0f16';
    for (let i = 0; i < 64; i++) {
      ctx.fillRect(i * PX + PX - 1, 0, 1, 384);
      ctx.fillRect(0, i * PX + PX - 1, 384, 1);
    }
    this.text('AMSTERDAM', 32, 1, '#7fd6ff', 7, 'center');
    this.icon(w.kind, w.isDay, 16, 22, 6, t);
    this.text(`${Math.round(w.temp)}°`, 61, 11, '#ffffff', 20, 'right');
    this.text(w.live ? 'NOW' : 'OFFLINE', 61, 30, w.live ? '#ffb347' : '#ff6a5a', 6, 'right');
    // divider
    for (let x = 2; x < 62; x += 2) this.px(x, 38, '#1c3550');
    this.text('TMRW', 2, 41, '#ffb347', 7);
    this.icon(w.tomorrow.kind, true, 30, 50, 4, t);
    this.text(`${Math.round(w.tomorrow.max)}°`, 61, 40, '#ffffff', 9, 'right');
    this.text(`${Math.round(w.tomorrow.min)}°`, 61, 49, '#9fb2c8', 7, 'right');
    this.text(`${Math.round(w.tomorrow.rainChance)}% RAIN`, 2, 56, '#5ab8ff', 6);
  }
}
