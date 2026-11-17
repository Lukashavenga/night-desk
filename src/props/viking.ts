import {
  CapsuleGeometry, CatmullRomCurve3, CylinderGeometry, Group, LatheGeometry, Mesh, MeshPhysicalMaterial,
  MeshStandardMaterial, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3, type BufferGeometry,
} from 'three';
import { bonk } from '../interact/sfx';
import type { FloatText } from './floatText';

const skin = new MeshPhysicalMaterial({ color: '#f0b48e', roughness: 0.45, clearcoat: 0.6, clearcoatRoughness: 0.3 });
const beardMat = new MeshPhysicalMaterial({ color: '#d2602a', roughness: 0.6, clearcoat: 0.3, sheen: 1, sheenColor: '#ffb070' });
const steel = new MeshPhysicalMaterial({ color: '#9aa0a8', roughness: 0.25, metalness: 0.9, clearcoat: 0.6 });
const brass = new MeshPhysicalMaterial({ color: '#d6a24c', roughness: 0.3, metalness: 1 });
const horn = new MeshPhysicalMaterial({ color: '#efe4cc', roughness: 0.35, clearcoat: 0.8 });
const tunic = new MeshPhysicalMaterial({ color: '#2f5a7a', roughness: 0.6, clearcoat: 0.4 });
const belt = new MeshStandardMaterial({ color: '#4a2c18', roughness: 0.5 });
const boots = new MeshStandardMaterial({ color: '#3a2416', roughness: 0.55 });
const black = new MeshPhysicalMaterial({ color: '#0d0a08', roughness: 0.15, clearcoat: 1 });
const baseMat = new MeshPhysicalMaterial({ color: '#2a1a10', roughness: 0.35, clearcoat: 0.8 });

function m(geo: BufferGeometry, mat: MeshStandardMaterial, x = 0, y = 0, z = 0): Mesh {
  const mesh = new Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Curved horn: a tube along a curve, tapered to a point. */
function hornGeometry(side: 1 | -1, s: number): TubeGeometry {
  const curve = new CatmullRomCurve3([
    new Vector3(0, 0, 0),
    new Vector3(side * 0.6 * s, 0.25 * s, 0.05 * s),
    new Vector3(side * 0.95 * s, 0.85 * s, 0.1 * s),
    new Vector3(side * 0.85 * s, 1.35 * s, 0.05 * s),
  ]);
  const segs = 24;
  const radial = 12;
  const geo = new TubeGeometry(curve, segs, 0.22 * s, radial, false);
  const pos = geo.attributes.position;
  const p = new Vector3();
  const v = new Vector3();
  for (let i = 0; i <= segs; i++) {
    curve.getPointAt(i / segs, p);
    const taper = Math.max(0.02, 1 - Math.pow(i / segs, 1.15));
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      v.fromBufferAttribute(pos, k).sub(p).multiplyScalar(taper).add(p);
      pos.setXYZ(k, v.x, v.y, v.z);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Viking bobblehead: big head on a spring. Click to bonk; the head wobbles on a damped
 * spring and settles back.
 */
export class Viking {
  readonly group = new Group();
  readonly head = new Group();
  private angle = new Vector2(); // tilt x (pitch), z (roll)
  private vel = new Vector2();
  private bob = 0;
  private bobVel = 0;
  private bonks: number[] = [];
  private readonly neckY: number;

  constructor(private readonly fx: FloatText, scale = 1) {
    const s = 0.01 * scale; // 1 unit = 1 cm
    // Base and body
    this.group.add(m(new CylinderGeometry(3.6 * s, 4 * s, 1.2 * s, 40), baseMat, 0, 0.6 * s, 0));
    this.group.add(m(new CylinderGeometry(3.7 * s, 3.7 * s, 0.25 * s, 40), brass, 0, 1.25 * s, 0));
    const body = new LatheGeometry(
      [[0, 0], [2.4, 0], [2.6, 1.5], [2.5, 3.2], [2.1, 4.8], [1.4, 5.6], [0.6, 6.0], [0, 6.0]].map(([x, y]) => new Vector2(x * s, y * s)),
      32,
    );
    this.group.add(m(body, tunic, 0, 2.6 * s, 0));
    this.group.add(m(new TorusGeometry(2.45 * s, 0.35 * s, 10, 40).rotateX(Math.PI / 2), belt, 0, 4.4 * s, 0));
    this.group.add(m(new CylinderGeometry(0.6 * s, 0.6 * s, 0.3 * s, 16).rotateX(Math.PI / 2), brass, 0, 4.4 * s, 2.6 * s));
    for (const side of [-1, 1]) {
      this.group.add(m(new CapsuleGeometry(1.0 * s, 0.6 * s, 6, 16), boots, side * 1.2 * s, 2.2 * s, 0.6 * s));
      const arm = m(new CapsuleGeometry(0.75 * s, 2.8 * s, 6, 16), tunic, side * 2.6 * s, 6.0 * s, 0.2 * s);
      arm.rotation.z = side * 0.35;
      this.group.add(arm);
      this.group.add(m(new SphereGeometry(0.75 * s, 16, 12), skin, side * 3.15 * s, 4.4 * s, 0.4 * s));
    }
    this.neckY = 8.4 * s;
    this.group.add(m(new CylinderGeometry(0.5 * s, 0.6 * s, 0.9 * s, 12), skin, 0, this.neckY, 0));

    // Head (pivot at the neck spring)
    this.head.position.y = this.neckY;
    const h = new Group();
    h.position.y = 3.2 * s;
    h.add(m(new SphereGeometry(3.2 * s, 40, 28), skin));
    // Beard: lower front hemisphere, squashed and pushed forward, plus moustache and braids.
    // Lower-front patch of a sphere (phi centred on +z, theta from below the cheeks down).
    const beard = m(new SphereGeometry(3.25 * s, 36, 24, Math.PI * 0.05, Math.PI * 0.9, Math.PI * 0.42, Math.PI * 0.58), beardMat);
    beard.scale.set(1.05, 1.15, 1.12);
    beard.position.set(0, -0.6 * s, 0.25 * s);
    h.add(beard);
    for (const side of [-1, 1]) {
      const mo = m(new CapsuleGeometry(0.45 * s, 1.6 * s, 6, 12), beardMat, side * 0.95 * s, -0.55 * s, 2.95 * s);
      mo.rotation.z = side * 1.15;
      h.add(mo);
      const braid = m(new CapsuleGeometry(0.42 * s, 2.0 * s, 6, 12), beardMat, side * 0.75 * s, -4.1 * s, 2.0 * s);
      braid.rotation.x = 0.35;
      h.add(braid);
      h.add(m(new TorusGeometry(0.45 * s, 0.14 * s, 8, 16).rotateX(Math.PI / 2), brass, side * 0.75 * s, -4.6 * s, 2.15 * s));
      h.add(m(new SphereGeometry(0.42 * s, 16, 12), black, side * 1.05 * s, 0.75 * s, 2.85 * s));
      // eye highlight
      h.add(m(new SphereGeometry(0.12 * s, 8, 6), new MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 0.6 }), side * 1.0 * s + 0.12 * s, 0.9 * s, 3.2 * s));
      // cheeks
      h.add(m(new SphereGeometry(0.75 * s, 16, 12), new MeshPhysicalMaterial({ color: '#f2938a', roughness: 0.5, clearcoat: 0.4 }), side * 1.9 * s, -0.2 * s, 2.3 * s));
    }
    h.add(m(new SphereGeometry(0.9 * s, 20, 14), skin, 0, 0.05 * s, 3.2 * s)); // nose
    // Helmet: dome, brass band, nasal guard, horns.
    const dome = m(new SphereGeometry(3.4 * s, 40, 20, 0, Math.PI * 2, 0, Math.PI * 0.5), steel, 0, 0.9 * s, 0);
    h.add(dome);
    h.add(m(new TorusGeometry(3.38 * s, 0.32 * s, 12, 48).rotateX(Math.PI / 2), brass, 0, 0.95 * s, 0));
    const nasal = m(new CylinderGeometry(0.28 * s, 0.22 * s, 2.4 * s, 10), brass, 0, 0.6 * s, 3.25 * s);
    nasal.rotation.x = -0.12;
    h.add(nasal);
    h.add(m(new SphereGeometry(0.45 * s, 12, 8), brass, 0, 4.3 * s, 0));
    for (const side of [-1, 1] as const) {
      const hm = m(hornGeometry(side, 3.2 * s), horn, side * 2.6 * s, 2.0 * s, 0);
      hm.rotation.z = -side * 0.25;
      h.add(hm);
    }
    this.head.add(h);
    this.group.add(this.head);
    this.group.name = 'viking';
  }

  /** Bonk from a hit point: push the head away from the camera-ish direction. */
  click(now: number, hitLocal?: Vector3): void {
    const dir = hitLocal ? new Vector2(hitLocal.x, 0.5).normalize() : new Vector2(0, 1);
    const strength = 9 + Math.random() * 3;
    this.vel.x -= strength * 0.9; // nod backward
    this.vel.y += -dir.x * strength * 0.8 + (Math.random() - 0.5) * 3; // sideways
    this.bobVel -= 0.35;
    bonk();
    this.bonks = this.bonks.filter((t) => now - t < 3).concat(now);
    const n = this.bonks.length;
    const text = n >= 5 ? 'ODIN!' : n >= 3 ? 'BONK BONK!' : 'BONK!';
    const at = this.group.localToWorld(new Vector3(0, 0.2, 0.02));
    this.fx.spawn(text, at, { color: n >= 5 ? '#9fd8ff' : '#ffe08a', now, size: 0.05, rise: 0.07 });
  }

  update(dt: number, t: number): void {
    const k = 140; // spring stiffness
    const c = 3.2; // damping
    const steps = 4;
    const h = Math.min(dt, 0.05) / steps;
    for (let i = 0; i < steps; i++) {
      this.vel.x += (-k * this.angle.x - c * this.vel.x) * h;
      this.vel.y += (-k * this.angle.y - c * this.vel.y) * h;
      this.angle.x += this.vel.x * h;
      this.angle.y += this.vel.y * h;
      this.bobVel += (-260 * this.bob - 6 * this.bobVel) * h;
      this.bob += this.bobVel * h;
    }
    // Always a tiny idle sway, like a real bobblehead on a desk.
    const idle = 0.012;
    this.head.rotation.set(this.angle.x + Math.sin(t * 1.3) * idle, 0, this.angle.y + Math.sin(t * 0.9 + 1) * idle);
    this.head.position.y = this.neckY + this.bob * 0.01;
    const sq = 1 + this.bob * 0.15;
    this.head.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
  }
}
