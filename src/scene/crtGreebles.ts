import {
  BoxGeometry, BufferAttribute, CanvasTexture, CircleGeometry, Color, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh,
  MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, SphereGeometry, TorusGeometry,
  type BufferGeometry,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Greebles: the chunky, labelled, slightly grubby control hardware of used-future tech. Button
 * banks with lamp lenses, bat-handle toggles under a red flip guard, rows of indicator lamps,
 * seven-segment readouts behind smoked windows, a key switch and Phillips screws. Lamps are
 * instanced and blink on seeded patterns (steady, pulse, data flicker, rare wink).
 */

type Blink = (t: number) => number;
const LAMP = { amber: '#ffa320', green: '#4dff7a', red: '#ff3020', blue: '#45b4ff', white: '#fff1cc' } as const;
export type LampColor = keyof typeof LAMP;

function blinkFor(kind: number, phase: number): Blink {
  switch (((kind % 4) + 4) % 4) {
    case 0: return () => 1;
    case 1: return (t) => (Math.sin(t * 2.1 + phase) > -0.2 ? 1 : 0.06);
    case 2: return (t) => (Math.sin(t * 13.7 + phase) * Math.sin(t * 5.3 + phase * 2) > 0.1 ? 1 : 0.15);
    default: return (t) => ((t * 0.37 + phase) % 1 < 0.07 ? 0.05 : 1);
  }
}

interface LampSpec { m: Matrix4; color: LampColor | null; blink: Blink }

/** Instanced indicator lenses whose colours are driven per frame (blinking without extra materials). */
class Lamps {
  readonly mesh: InstancedMesh;
  private readonly base: Color[] = [];
  private readonly blinks: Blink[] = [];
  private readonly tmp = new Color();
  constructor(geo: BufferGeometry, specs: LampSpec[]) {
    this.mesh = new InstancedMesh(geo, new MeshBasicMaterial({ toneMapped: false }), specs.length);
    specs.forEach((s, i) => {
      this.mesh.setMatrixAt(i, s.m);
      // An unlit lamp still shows its dark tinted lens.
      this.base.push(s.color ? new Color(LAMP[s.color]).multiplyScalar(2.6) : new Color('#2a1e18'));
      this.blinks.push(s.color ? s.blink : () => 1);
    });
    this.update(0);
  }
  update(t: number): void {
    this.base.forEach((c, i) => this.mesh.setColorAt(i, this.tmp.copy(c).multiplyScalar(Math.max(0.04, this.blinks[i](t)))));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

const CAP = { cream: '#d9cfb6', grey: '#77726a', dark: '#232126', red: '#b4301e', orange: '#d4702a', yellow: '#d8b23a' } as const;
const plateMat = new MeshStandardMaterial({ color: '#17161a', roughness: 0.62, metalness: 0.2 });
const capMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.48 });
const nutMat = new MeshPhysicalMaterial({ color: '#b6b3ac', metalness: 1, roughness: 0.42 });
const chrome = new MeshPhysicalMaterial({ color: '#d4d6dc', metalness: 1, roughness: 0.22 });
const brushed = new MeshStandardMaterial({ color: '#8d8a84', metalness: 0.85, roughness: 0.45 });
const redPlastic = new MeshStandardMaterial({ color: '#b3261a', roughness: 0.4 });

function tint(geo: BufferGeometry, hex: string): BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new Color(hex);
  const arr = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < arr.length; i += 3) {
    arr[i] = c.r;
    arr[i + 1] = c.g;
    arr[i + 2] = c.b;
  }
  g.setAttribute('color', new BufferAttribute(arr, 3));
  return g;
}

/** Printed legend strip (tiny pale or dark type) for under a bank of controls. */
function legend(labels: string[], w: number, h: number, light = true): Mesh {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = Math.max(16, Math.round((512 * h) / w));
  const x = c.getContext('2d')!;
  x.fillStyle = light ? '#e8e2d2' : '#1a1816';
  x.font = `${Math.round(c.height * 0.72)}px Silkscreen, "Courier New", monospace`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  labels.forEach((s, i) => x.fillText(s, ((i + 0.5) / labels.length) * c.width, c.height * 0.55, c.width / labels.length - 4));
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  const m = new Mesh(new PlaneGeometry(w, h), new MeshStandardMaterial({ map: t, transparent: true, roughness: 0.7, depthWrite: false }));
  m.renderOrder = 1;
  return m;
}

export interface Greeble {
  group: Group;
  /** Outer size on the panel (metres). */
  w: number;
  h: number;
  update(t: number): void;
}

/** Chunky square latching push buttons on a recessed plate, a lamp lens over each, legend beneath. */
export function buttonBank(labels: string[], seed: number, btn = 0.011): Greeble {
  const g = new Group();
  g.name = 'button_bank';
  const n = labels.length;
  const gap = btn * 0.28;
  const w = n * btn + (n + 1) * gap;
  const h = btn * 2.6;
  g.add(new Mesh(new RoundedBoxGeometry(w, h, 0.004, 2, 0.0012).translate(0, 0, -0.002), plateMat));
  const palette = [CAP.cream, CAP.cream, CAP.grey, CAP.orange, CAP.cream, CAP.red, CAP.grey];
  const lampColors: LampColor[] = ['amber', 'green', 'amber', 'red', 'green', 'white', 'amber'];
  const caps: BufferGeometry[] = [];
  const specs: LampSpec[] = [];
  for (let i = 0; i < n; i++) {
    const cx = -w / 2 + gap + btn / 2 + i * (btn + gap);
    // Some are latched in, sitting deeper than their neighbours.
    const pressed = (seed + i * 3) % 4 === 0;
    caps.push(tint(new RoundedBoxGeometry(btn, btn * 0.9, 0.0065, 2, 0.0014).translate(cx, -h * 0.1, pressed ? 0.0012 : 0.0028), palette[(i + seed) % palette.length]));
    const lit = (seed * 5 + i * 7) % 5 !== 0;
    specs.push({ m: new Matrix4().makeTranslation(cx, h * 0.31, 0.0008), color: lit ? lampColors[(i + seed) % lampColors.length] : null, blink: blinkFor(seed + i * 3, i * 1.7 + seed) });
  }
  const capMesh = new Mesh(mergeGeometries(caps), capMat);
  capMesh.castShadow = true;
  g.add(capMesh);
  const lamps = new Lamps(new RoundedBoxGeometry(btn * 0.55, btn * 0.28, 0.002, 1, 0.0006), specs);
  g.add(lamps.mesh);
  const lg = legend(labels, w - gap, h * 0.17);
  lg.position.set(0, -h / 2 + h * 0.1, 0.0002);
  g.add(lg);
  return { group: g, w, h, update: (t) => lamps.update(t) };
}

/** Bat-handle toggles on a brushed plate, lamp over each (lit when thrown up), one under a red flip guard. */
export function toggleBank(labels: string[], seed: number, pitch = 0.016): Greeble {
  const g = new Group();
  g.name = 'toggle_bank';
  const n = labels.length;
  const w = n * pitch + 0.006;
  const h = pitch * 2.5;
  g.add(new Mesh(new RoundedBoxGeometry(w, h, 0.0025, 2, 0.001).translate(0, 0, -0.00125), brushed));
  const nuts: BufferGeometry[] = [];
  const levers: BufferGeometry[] = [];
  const specs: LampSpec[] = [];
  const guard = seed % n;
  for (let i = 0; i < n; i++) {
    const cx = -w / 2 + 0.003 + pitch / 2 + i * pitch;
    const cy = -h * 0.08;
    const up = (seed + i * 5) % 3 !== 0;
    nuts.push(new CylinderGeometry(0.0036, 0.0036, 0.0022, 6).rotateX(Math.PI / 2).translate(cx, cy, 0.0011));
    nuts.push(new CylinderGeometry(0.0022, 0.0022, 0.004, 14).rotateX(Math.PI / 2).translate(cx, cy, 0.0042));
    // Lever: a tapered bat out of the bushing (+z), thrown ~25 degrees up or down.
    const bat = mergeGeometries([new CylinderGeometry(0.0009, 0.0014, 0.011, 10).translate(0, 0.0055, 0), new SphereGeometry(0.0015, 10, 8).translate(0, 0.011, 0)]);
    bat.rotateX(up ? Math.PI / 2 - 0.45 : Math.PI / 2 + 0.45);
    bat.translate(cx, cy, 0.006);
    levers.push(bat);
    specs.push({ m: new Matrix4().makeTranslation(cx, h * 0.33, 0.0008), color: up ? (i === guard ? 'red' : 'amber') : null, blink: blinkFor(i === guard ? 1 : 0, i) });
    if (i === guard) {
      // Red flip guard, lifted open on its hinge above the switch.
      const cover = new Group();
      const side = (sx: number) => new Mesh(new BoxGeometry(0.0012, 0.012, 0.012).translate(sx, -0.006, 0.006), redPlastic);
      cover.add(side(-0.0055), side(0.0055), new Mesh(new BoxGeometry(0.012, 0.012, 0.0012).translate(0, -0.006, 0.012), redPlastic));
      cover.position.set(cx, cy + 0.0075, 0.001);
      cover.rotation.x = -1.9;
      g.add(cover);
    }
  }
  const nutMesh = new Mesh(mergeGeometries(nuts), nutMat);
  const leverMesh = new Mesh(mergeGeometries(levers), chrome);
  leverMesh.castShadow = true;
  g.add(nutMesh, leverMesh);
  const lamps = new Lamps(new CylinderGeometry(0.0018, 0.0018, 0.002, 12).rotateX(Math.PI / 2), specs);
  g.add(lamps.mesh);
  const lg = legend(labels, w - 0.004, h * 0.15, false);
  lg.position.set(0, -h / 2 + h * 0.1, 0.0003);
  g.add(lg);
  return { group: g, w, h, update: (t) => lamps.update(t) };
}

/** Round indicator lamps in chrome bezels with a legend strip under them. */
export function lampRow(labels: string[], seed: number, pitch = 0.0105): Greeble {
  const g = new Group();
  g.name = 'lamp_row';
  const n = labels.length;
  const w = n * pitch + 0.004;
  const h = pitch * 1.7;
  g.add(new Mesh(new RoundedBoxGeometry(w, h, 0.002, 2, 0.0008).translate(0, 0, -0.001), plateMat));
  const bezels: BufferGeometry[] = [];
  const specs: LampSpec[] = [];
  const cols: LampColor[] = ['green', 'amber', 'amber', 'red', 'blue', 'green', 'white', 'amber'];
  for (let i = 0; i < n; i++) {
    const cx = -w / 2 + 0.002 + pitch / 2 + i * pitch;
    bezels.push(new TorusGeometry(0.0029, 0.0009, 8, 18).translate(cx, h * 0.14, 0.0008));
    specs.push({ m: new Matrix4().makeTranslation(cx, h * 0.14, 0.0006), color: (seed + i) % 6 === 5 ? null : cols[(i + seed) % cols.length], blink: blinkFor(seed + i, seed * 0.7 + i * 2.3) });
  }
  g.add(new Mesh(mergeGeometries(bezels), nutMat));
  const lamps = new Lamps(new SphereGeometry(0.0026, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), specs);
  g.add(lamps.mesh);
  const lg = legend(labels, w - 0.003, h * 0.22);
  lg.position.set(0, -h * 0.3, 0.0002);
  g.add(lg);
  return { group: g, w, h, update: (t) => lamps.update(t) };
}

const SEG: Record<string, string> = {
  '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcfgd', '-': 'g', ' ': '',
};

/** Seven-segment readout behind a smoked window: lit segments glow, unlit ones ghost faintly; a dot blinks. */
export function ledDigits(text: string, digitH = 0.012, color: LampColor = 'red'): Greeble {
  const g = new Group();
  g.name = 'led_digits';
  const n = text.length;
  const dw = digitH * 0.62;
  const gap = digitH * 0.2;
  const pad = digitH * 0.32;
  const w = n * dw + (n - 1) * gap + 2 * pad;
  const h = digitH * 1.5;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = Math.round((256 * h) / w);
  const x = c.getContext('2d')!;
  x.fillStyle = '#0b0405';
  x.fillRect(0, 0, c.width, c.height);
  const s = c.width / w;
  const lit = new Color(LAMP[color]);
  const litCss = `#${lit.getHexString()}`;
  const T = dw * 0.18 * s; // segment thickness
  const L = dw * s; // digit width
  const H = digitH * s;
  [...text].forEach((ch, i) => {
    const ox = (pad + i * (dw + gap)) * s;
    const oy = ((h - digitH) / 2) * s;
    // [x, y, w, h] of each segment inside the digit box.
    const segs: Record<string, [number, number, number, number]> = {
      a: [T * 0.6, 0, L - T * 1.2, T], g: [T * 0.6, H / 2 - T / 2, L - T * 1.2, T], d: [T * 0.6, H - T, L - T * 1.2, T],
      f: [0, T * 0.6, T, H / 2 - T * 0.9], b: [L - T, T * 0.6, T, H / 2 - T * 0.9],
      e: [0, H / 2 + T * 0.3, T, H / 2 - T * 0.9], c: [L - T, H / 2 + T * 0.3, T, H / 2 - T * 0.9],
    };
    for (const [k, [sx, sy, sw, sh]] of Object.entries(segs)) {
      x.fillStyle = (SEG[ch] ?? '').includes(k) ? litCss : 'rgba(110,26,20,0.5)';
      x.save();
      x.translate(ox, oy);
      x.transform(1, 0, -0.1, 1, H * 0.05, 0); // a slight italic slant
      x.beginPath();
      x.roundRect(sx, sy, sw, sh, T / 2);
      x.fill();
      x.restore();
    }
  });
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  g.add(new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ map: tex, color: new Color(2.2, 2.2, 2.2), toneMapped: false })));
  const glass = new Mesh(new PlaneGeometry(w, h), new MeshPhysicalMaterial({ color: '#3a0a0a', roughness: 0.08, transparent: true, opacity: 0.25, depthWrite: false, clearcoat: 1 }));
  glass.position.z = 0.0012;
  g.add(glass);
  const t = 0.0022;
  g.add(new Mesh(mergeGeometries([
    new BoxGeometry(w + 2 * t, t, 0.003).translate(0, h / 2 + t / 2, 0.0008),
    new BoxGeometry(w + 2 * t, t, 0.003).translate(0, -h / 2 - t / 2, 0.0008),
    new BoxGeometry(t, h, 0.003).translate(-w / 2 - t / 2, 0, 0.0008),
    new BoxGeometry(t, h, 0.003).translate(w / 2 + t / 2, 0, 0.0008),
  ]), plateMat));
  const dot = new Mesh(new CircleGeometry(digitH * 0.07, 10), new MeshBasicMaterial({ color: lit.clone().multiplyScalar(2.4), toneMapped: false }));
  dot.position.set(w / 2 - pad * 0.55, -digitH * 0.44, 0.0004);
  dot.userData.dynamic = true; // blinks: keep it out of static batching
  g.add(dot);
  return { group: g, w: w + 2 * t, h: h + 2 * t, update: (time) => { dot.visible = Math.sin(time * Math.PI) > 0; } };
}

/** Chrome key switch: a ridged barrel with the key left in it, turned to ON. */
export function keySwitch(r = 0.0055): Group {
  const g = new Group();
  g.name = 'key_switch';
  const ring = new Mesh(new CylinderGeometry(r * 1.25, r * 1.3, 0.002, 24).rotateX(Math.PI / 2).translate(0, 0, 0.001), nutMat);
  const barrel = new Mesh(new CylinderGeometry(r, r, 0.005, 24).rotateX(Math.PI / 2).translate(0, 0, 0.0035), chrome);
  const key = new Group();
  key.add(
    new Mesh(new BoxGeometry(0.0016, r * 1.2, 0.006).translate(0, 0, 0.009), brushed),
    new Mesh(new BoxGeometry(r * 2.1, r * 2.6, 0.0018).translate(0, 0, 0.0128), new MeshStandardMaterial({ color: '#2a2a2e', roughness: 0.5 })),
    new Mesh(new TorusGeometry(0.0035, 0.0006, 6, 14).translate(0, -r * 1.9, 0.0135), nutMat),
  );
  key.rotation.z = -0.6;
  g.add(ring, barrel, key);
  return g;
}

/** Phillips screw heads at the given local matrices (each one's +z points out of the surface). */
export function screws(at: Matrix4[], r = 0.0028): Group {
  const g = new Group();
  g.name = 'screws';
  if (!at.length) return g;
  const head = new InstancedMesh(new SphereGeometry(r, 16, 6, 0, Math.PI * 2, 0, Math.PI * 0.32).rotateX(Math.PI / 2).translate(0, 0, -r * 0.5), nutMat, at.length);
  const slot = new InstancedMesh(
    mergeGeometries([new BoxGeometry(r * 1.3, r * 0.26, 0.0006), new BoxGeometry(r * 0.26, r * 1.3, 0.0006)]).translate(0, 0, r * 0.44),
    new MeshBasicMaterial({ color: '#100e0c' }), at.length,
  );
  const rot = new Matrix4();
  at.forEach((m, i) => {
    const mm = m.clone().multiply(rot.makeRotationZ((i * 2.39) % Math.PI));
    head.setMatrixAt(i, mm);
    slot.setMatrixAt(i, mm);
  });
  g.add(head, slot);
  return g;
}
