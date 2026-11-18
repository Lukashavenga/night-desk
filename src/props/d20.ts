import {
  BufferAttribute, BufferGeometry, CanvasTexture, Group, IcosahedronGeometry, Mesh, MeshPhysicalMaterial, Quaternion, SRGBColorSpace, Vector2, Vector3,
} from 'three';
import { diceTick } from '../interact/sfx';
import { blob } from './contactShadows';

/**
 * A d20 with tumbled, rounded edges: each face is subdivided and pushed onto a smooth-max of the 20 face planes,
 * so the faces stay flat with eased edges and corners. Every face patch keeps its own atlas UVs; shared edge
 * vertices land on the same point, so the patches meet without seams. Normals come from the smooth-max gradient.
 */
function roundedD20(normals: Vector3[], inradius: number, uvs: Vector2[][], corners: Vector3[][], sharp: number): { geo: BufferGeometry; rest: number } {
  const k = sharp / inradius;
  const field = (x: Vector3, grad?: Vector3): number => {
    let m = -Infinity;
    const e: number[] = [];
    for (const n of normals) {
      const v = k * (n.dot(x) - inradius);
      e.push(v);
      if (v > m) m = v;
    }
    let sum = 0;
    for (let i = 0; i < e.length; i++) sum += (e[i] = Math.exp(e[i] - m));
    if (grad) {
      grad.set(0, 0, 0);
      for (let i = 0; i < e.length; i++) grad.addScaledVector(normals[i], e[i] / sum);
      grad.normalize();
    }
    return (m + Math.log(sum)) / k;
  };
  const tmp = new Vector3();
  const project = (d: Vector3, out: Vector3) => {
    let lo = inradius * 0.5;
    let hi = inradius * 2;
    for (let i = 0; i < 28; i++) {
      const mid = (lo + hi) / 2;
      if (field(tmp.copy(d).multiplyScalar(mid)) > 0) hi = mid;
      else lo = mid;
    }
    return out.copy(d).multiplyScalar((lo + hi) / 2);
  };
  const N = 7;
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const p = new Vector3();
  const g = new Vector3();
  for (let f = 0; f < 20; f++) {
    const [A, B, C] = corners[f];
    const [ua, ub, uc] = uvs[f];
    const start = pos.length / 3;
    const row: number[] = [];
    for (let i = 0; i <= N; i++) {
      row.push(pos.length / 3);
      for (let j = 0; j <= N - i; j++) {
        const b = i / N;
        const c = j / N;
        const a = 1 - b - c;
        p.set(0, 0, 0).addScaledVector(A, a).addScaledVector(B, b).addScaledVector(C, c).normalize();
        project(p, p);
        field(p, g);
        pos.push(p.x, p.y, p.z);
        nrm.push(g.x, g.y, g.z);
        uv.push(ua.x * a + ub.x * b + uc.x * c, ua.y * a + ub.y * b + uc.y * c);
      }
    }
    void start;
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N - i; j++) {
        const v0 = row[i] + j;
        const v1 = row[i + 1] + j;
        idx.push(v0, v1, v0 + 1);
        if (j < N - i - 1) idx.push(v0 + 1, v1, v1 + 1);
      }
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('normal', new BufferAttribute(new Float32Array(nrm), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geo.setIndex(idx);
  // Resting on a face: the face centre's distance from the middle.
  const rest = project(normals[0].clone(), new Vector3()).length();
  return { geo, rest };
}
import type { FloatText } from './floatText';

const COLS = 5;
const ROWS = 4;

/** Atlas of the 20 face numbers (gold on deep red resin), one triangle per cell. */
function numberAtlas(): { map: CanvasTexture; bump: CanvasTexture } {
  const cell = 160;
  const c = document.createElement('canvas');
  c.width = cell * COLS;
  c.height = cell * ROWS;
  const ctx = c.getContext('2d')!;
  // Bump canvas: numbers cut into the resin (dark = lower), with a soft shoulder from a slight blur.
  const bc = document.createElement('canvas');
  bc.width = c.width;
  bc.height = c.height;
  const bx = bc.getContext('2d')!;
  bx.fillStyle = '#ffffff';
  bx.fillRect(0, 0, bc.width, bc.height);
  bx.filter = 'blur(1.5px)';
  bx.fillStyle = '#202020';
  const g = ctx.createRadialGradient(c.width / 2, c.height / 2, 0, c.width / 2, c.height / 2, c.width * 0.7);
  g.addColorStop(0, '#b8121e');
  g.addColorStop(1, '#6a0810');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < 20; i++) {
    const x = (i % COLS) * cell;
    const y = Math.floor(i / COLS) * cell;
    // subtle face shading
    ctx.fillStyle = `rgba(255,255,255,${0.02 + (i % 3) * 0.015})`;
    ctx.fillRect(x, y, cell, cell);
    ctx.fillStyle = '#f2c86a';
    ctx.strokeStyle = '#7a4a12';
    ctx.lineWidth = 3;
    ctx.font = `bold ${i + 1 >= 10 ? 54 : 60}px Georgia, "Times New Roman", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const label = String(i + 1) + (i + 1 === 6 || i + 1 === 9 ? '.' : '');
    ctx.strokeText(label, x + cell / 2, y + cell * 0.6);
    ctx.fillText(label, x + cell / 2, y + cell * 0.6);
    bx.font = ctx.font;
    bx.textAlign = 'center';
    bx.textBaseline = 'middle';
    bx.fillText(label, x + cell / 2, y + cell * 0.6);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  const bump = new CanvasTexture(bc);
  bump.anisotropy = 8;
  return { map: t, bump };
}

/**
 * Clickable twenty-sided die that tumbles in place and lands on a random face.
 * Faces are numbered so opposite faces sum to 21, like a real d20.
 */
export class D20 {
  readonly group = new Group();
  readonly mesh: Mesh<BufferGeometry, MeshPhysicalMaterial>;
  private readonly radius: number;
  private readonly faceNormals: Vector3[] = [];
  private readonly faceNumber: number[] = [];
  private readonly restY: number;
  private roll?: { start: number; from: Quaternion; to: Quaternion; axis: Vector3; spin: number; result: number; ticks: number };
  private readonly baseMat: MeshPhysicalMaterial;

  constructor(private readonly fx: FloatText, private readonly onResult?: (n: number) => void, radius = 0.024) {
    this.radius = radius;
    const geo = new IcosahedronGeometry(radius, 0);
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    // Number faces: pair opposites so they sum to 21.
    const normals: Vector3[] = [];
    for (let f = 0; f < 20; f++) {
      const a = new Vector3().fromBufferAttribute(pos, f * 3);
      const b = new Vector3().fromBufferAttribute(pos, f * 3 + 1);
      const c = new Vector3().fromBufferAttribute(pos, f * 3 + 2);
      normals.push(a.add(b).add(c).normalize());
    }
    const numbers = new Array<number>(20).fill(0);
    let next = 1;
    for (let f = 0; f < 20; f++) {
      if (numbers[f]) continue;
      let opp = 0;
      let best = 2;
      for (let o = 0; o < 20; o++) {
        const d = normals[f].dot(normals[o]);
        if (d < best) { best = d; opp = o; }
      }
      numbers[f] = next;
      numbers[opp] = 21 - next;
      next++;
    }
    const faceUvs: Vector2[][] = [];
    const corners: Vector3[][] = [];
    for (let f = 0; f < 20; f++) {
      const n = numbers[f] - 1;
      const cx = (n % COLS) / COLS;
      const cy = 1 - (Math.floor(n / COLS) + 1) / ROWS;
      const w = 1 / COLS;
      const h = 1 / ROWS;
      uv.setXY(f * 3, cx + w * 0.5, cy + h * 0.95);
      uv.setXY(f * 3 + 1, cx + w * 0.02, cy + h * 0.12);
      uv.setXY(f * 3 + 2, cx + w * 0.98, cy + h * 0.12);
      faceUvs.push([0, 1, 2].map((k) => new Vector2(uv.getX(f * 3 + k), uv.getY(f * 3 + k))));
      corners.push([0, 1, 2].map((k) => new Vector3().fromBufferAttribute(pos, f * 3 + k)));
      this.faceNormals.push(normals[f]);
      this.faceNumber.push(numbers[f]);
    }
    const rounded = roundedD20(normals, radius * 0.7947, faceUvs, corners, 16);
    geo.dispose();
    const atlas = numberAtlas();
    this.baseMat = new MeshPhysicalMaterial({
      map: atlas.map, bumpMap: atlas.bump, bumpScale: 1.6, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.06, sheen: 0.3, sheenColor: '#ff6060',
      emissive: '#3a0004', emissiveIntensity: 0.4,
    });
    this.mesh = new Mesh(rounded.geo, this.baseMat);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.name = 'd20';
    this.group.add(this.mesh);
    const shadow = blob(radius * 2.4, radius * 2.4, 0.55);
    shadow.position.y = 0.0015;
    this.group.add(shadow);
    // Resting on a face: centre sits at the (slightly rounded-in) face distance.
    this.restY = rounded.rest;
    this.mesh.position.y = this.restY;
    this.mesh.quaternion.copy(this.orientationFor(1 + Math.floor(Math.random() * 20), Math.random() * Math.PI * 2));
  }

  /** Quaternion that puts face `n` on top, with a yaw. */
  private orientationFor(n: number, yaw: number): Quaternion {
    const f = this.faceNumber.indexOf(n);
    const q = new Quaternion().setFromUnitVectors(this.faceNormals[f], new Vector3(0, 1, 0));
    return new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw).multiply(q);
  }

  get rolling(): boolean {
    return !!this.roll;
  }

  click(now: number): void {
    if (this.roll) return;
    const result = 1 + Math.floor(Math.random() * 20);
    this.roll = {
      start: now,
      from: this.mesh.quaternion.clone(),
      to: this.orientationFor(result, Math.random() * Math.PI * 2),
      axis: new Vector3(Math.random() - 0.5, 0.3, Math.random() - 0.5).normalize(),
      spin: 22 + Math.random() * 10,
      result,
      ticks: 0,
    };
  }

  setHover(on: boolean): void {
    this.baseMat.emissiveIntensity = on ? 1.4 : 0.4;
  }

  update(now: number): void {
    const r = this.roll;
    if (!r) return;
    const dur = 1.5;
    const k = Math.min(1, (now - r.start) / dur);
    // Hop with decaying bounces.
    const bounces = [0, 0.36, 0.62, 0.8, 0.92];
    const heights = [0.11, 0.045, 0.018, 0.006];
    let y = 0;
    for (let i = 0; i < heights.length; i++) {
      if (k >= bounces[i] && k < bounces[i + 1]) {
        const u = (k - bounces[i]) / (bounces[i + 1] - bounces[i]);
        y = 4 * heights[i] * u * (1 - u);
        if (r.ticks <= i && u > 0.98) {
          r.ticks = i + 1;
          diceTick(1 - i * 0.22);
        }
      }
    }
    this.mesh.position.y = this.restY + y;
    // Small skitter around the rest point that returns home.
    const sk = Math.sin(k * Math.PI) * 0.012;
    this.mesh.position.x = r.axis.z * sk;
    this.mesh.position.z = -r.axis.x * sk;
    // Tumble: spin decays, then ease into the target face.
    const angle = r.spin * (k - k * k * 0.5) ;
    const spun = new Quaternion().setFromAxisAngle(r.axis, angle).multiply(r.from);
    const settle = k < 0.55 ? 0 : (k - 0.55) / 0.45;
    const e = settle * settle * (3 - 2 * settle);
    this.mesh.quaternion.slerpQuaternions(spun, r.to, e);
    if (k >= 1) {
      this.mesh.quaternion.copy(r.to);
      this.mesh.position.set(0, this.restY, 0);
      this.roll = undefined;
      diceTick(0.5);
      const n = r.result;
      const label = n === 20 ? 'NAT 20!' : n === 1 ? 'nat 1...' : String(n);
      const color = n === 20 ? '#7dffb0' : n === 1 ? '#ff6a5a' : '#ffd27a';
      const at = this.group.localToWorld(new Vector3(0, this.radius * 2.4, 0));
      this.fx.spawn(label, at, { color, now, size: n === 20 ? 0.075 : 0.06 });
      this.onResult?.(n);
    }
  }
}
