import { CanvasTexture, Group, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { amsterdamClock } from '../time/sceneTime';

// Seven-segment layout: a b c d e f g
const DIGITS: Record<string, string> = {
  '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg',
};

/** Orange seven-segment desk clock showing Amsterdam time. */
export class LedClock {
  readonly group = new Group();
  private readonly canvas = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  private readonly tex: CanvasTexture;
  private last = '';

  constructor() {
    this.canvas.width = 640;
    this.canvas.height = 256;
    this.ctx = this.canvas.getContext('2d')!;
    this.tex = new CanvasTexture(this.canvas);
    this.tex.colorSpace = SRGBColorSpace;
    const body = new Mesh(
      new RoundedBoxGeometry(0.19, 0.078, 0.06, 4, 0.008),
      new MeshPhysicalMaterial({ color: '#141010', roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05 }),
    );
    body.position.y = 0.039;
    body.castShadow = true;
    body.receiveShadow = true;
    const face = new Mesh(new PlaneGeometry(0.172, 0.064), new MeshBasicMaterial({ map: this.tex, toneMapped: false, color: '#ffffff' }));
    face.position.set(0, 0.039, 0.0305);
    face.material.color.setScalar(2.4);
    // Smoked acrylic in front of the digits.
    const acrylic = new Mesh(
      new PlaneGeometry(0.176, 0.068),
      new MeshPhysicalMaterial({ color: '#000000', roughness: 0.05, clearcoat: 1, transparent: true, opacity: 0.25, envMapIntensity: 1.5 }),
    );
    acrylic.position.set(0, 0.039, 0.0312);
    this.group.add(body, face, acrylic);
    this.group.name = 'led_clock';
  }

  private segment(x: number, y: number, w: number, h: number, seg: string): Path2D {
    const t = 16; // thickness
    const p = new Path2D();
    const hx = (x0: number, y0: number, len: number) => {
      p.moveTo(x0 + t / 2, y0); p.lineTo(x0 + t, y0 - t / 2); p.lineTo(x0 + len - t, y0 - t / 2);
      p.lineTo(x0 + len - t / 2, y0); p.lineTo(x0 + len - t, y0 + t / 2); p.lineTo(x0 + t, y0 + t / 2); p.closePath();
    };
    const vy = (x0: number, y0: number, len: number) => {
      p.moveTo(x0, y0 + t / 2); p.lineTo(x0 + t / 2, y0 + t); p.lineTo(x0 + t / 2, y0 + len - t);
      p.lineTo(x0, y0 + len - t / 2); p.lineTo(x0 - t / 2, y0 + len - t); p.lineTo(x0 - t / 2, y0 + t); p.closePath();
    };
    const half = h / 2;
    switch (seg) {
      case 'a': hx(x, y, w); break;
      case 'g': hx(x, y + half, w); break;
      case 'd': hx(x, y + h, w); break;
      case 'f': vy(x, y, half); break;
      case 'e': vy(x, y + half, half); break;
      case 'b': vy(x + w, y, half); break;
      case 'c': vy(x + w, y + half, half); break;
    }
    return p;
  }

  update(date: Date): void {
    const { h, m, s } = amsterdamClock(date);
    const text = `${String(h).padStart(2, '0')}${String(m).padStart(2, '0')}${s % 2}`;
    if (text === this.last) return;
    this.last = text;
    const ctx = this.ctx;
    ctx.fillStyle = '#0a0302';
    ctx.fillRect(0, 0, 640, 256);
    const digits = text.slice(0, 4);
    const xs = [70, 195, 370, 495];
    ctx.save();
    ctx.transform(1, 0, -0.08, 1, 10, 0); // slight italic like real LED clocks
    digits.split('').forEach((d, i) => {
      for (const seg of 'abcdefg') {
        const on = DIGITS[d].includes(seg);
        ctx.fillStyle = on ? '#ff7a1c' : 'rgba(255,90,20,0.06)';
        ctx.shadowColor = '#ff5a10';
        ctx.shadowBlur = on ? 22 : 0;
        ctx.fill(this.segment(xs[i], 40, 86, 176, seg));
      }
    });
    if (s % 2 === 0) {
      ctx.fillStyle = '#ff7a1c';
      ctx.shadowBlur = 20;
      for (const cy of [96, 168]) {
        ctx.beginPath();
        ctx.arc(320, cy, 10, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
    this.tex.needsUpdate = true;
  }
}
