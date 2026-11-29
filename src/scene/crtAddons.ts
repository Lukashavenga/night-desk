import {
  BoxGeometry, CanvasTexture, Color, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial,
  PlaneGeometry, SRGBColorSpace, SphereGeometry, TorusGeometry, type BufferGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Hardware bolted onto the sets: a telescoping whip on a side bracket and a pair of rabbit ears,
 * chrome sections with darker collars and ball tips, so the wall gets the spiky silhouette of a
 * pile of portable TVs against the window and the wall.
 */

const chrome = new MeshPhysicalMaterial({ color: '#d4d6dc', metalness: 1, roughness: 0.22, clearcoat: 0.3 });
const collarMat = new MeshPhysicalMaterial({ color: '#8a8c94', metalness: 1, roughness: 0.38 });
const blackPlastic = new MeshStandardMaterial({ color: '#141317', roughness: 0.42 });
const rubber = new MeshStandardMaterial({ color: '#0d0c0e', roughness: 0.85 });

function cyl(r0: number, r1: number, h: number, y: number, seg = 14): BufferGeometry {
  return new CylinderGeometry(r1, r0, h, seg).translate(0, y + h / 2, 0);
}

/** A telescoping rod along +y from the origin: `sections` chrome tubes, each thinner than the last. */
export function telescope(len: number, sections = 5, r0 = 0.0036): Group {
  const g = new Group();
  const rod: BufferGeometry[] = [];
  const collars: BufferGeometry[] = [];
  const overlap = 0.1;
  const seg = len / (sections - overlap * (sections - 1));
  let y = 0;
  let r = r0;
  for (let i = 0; i < sections; i++) {
    rod.push(cyl(r, r, seg, y));
    // Crimped collar at the mouth of each section (where the next one slides out).
    if (i < sections - 1) collars.push(cyl(r * 1.2, r * 1.2, 0.006, y + seg - 0.006));
    y += seg * (1 - overlap);
    r *= 0.8;
  }
  const top = y + seg * overlap;
  const rodMesh = new Mesh(mergeGeometries(rod), chrome);
  const collarMesh = new Mesh(mergeGeometries(collars), collarMat);
  const tip = new Mesh(new SphereGeometry(r0 * 1.15, 14, 10), chrome);
  tip.position.y = top;
  for (const m of [rodMesh, collarMesh, tip]) m.castShadow = true;
  g.add(rodMesh, collarMesh, tip);
  return g;
}

/** Whip antenna on a side bracket: screwed-on plate, swivel knuckle, then the rod tilted (radians). */
export function whipAntenna(len: number, tiltZ: number, tiltX: number): Group {
  const g = new Group();
  g.name = 'antenna_whip';
  const plate = new Mesh(cyl(0.011, 0.011, 0.005, 0, 18).rotateZ(Math.PI / 2), blackPlastic);
  plate.position.x = -0.0025;
  const knuckle = new Mesh(new SphereGeometry(0.0075, 16, 12), blackPlastic);
  knuckle.position.set(-0.009, 0.004, 0);
  const pin = new Mesh(cyl(0.0022, 0.0022, 0.014, -0.007).rotateX(Math.PI / 2), collarMat);
  pin.position.copy(knuckle.position);
  const rod = telescope(len, 6, 0.0034);
  rod.position.copy(knuckle.position);
  rod.rotation.set(tiltX, 0, tiltZ);
  g.add(plate, knuckle, pin, rod);
  for (const m of [plate, knuckle]) m.castShadow = true;
  return g;
}

/** Rabbit ears: a weighted dome base with a cord, two hinged telescoping rods in a V. */
export function rabbitEars(len: number, spread = 0.42, lean = -0.12): Group {
  const g = new Group();
  g.name = 'antenna_ears';
  const base = new Mesh(new SphereGeometry(0.04, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), blackPlastic);
  base.scale.set(1, 0.42, 0.78);
  const foot = new Mesh(cyl(0.041, 0.041, 0.004, -0.002, 28), rubber);
  foot.scale.set(1, 1, 0.78);
  const hinge = new Mesh(cyl(0.0085, 0.0085, 0.02, -0.01).rotateZ(Math.PI / 2), collarMat);
  hinge.position.y = 0.019;
  // Fine-tune dial on the front of the dome.
  const dial = new Mesh(new TorusGeometry(0.008, 0.0028, 8, 20), chrome);
  dial.position.set(0, 0.008, 0.03);
  dial.rotation.x = -0.35;
  g.add(base, foot, hinge, dial);
  for (const s of [-1, 1]) {
    const rod = telescope(len, 5, 0.0032);
    rod.position.set(s * 0.008, 0.019, 0);
    rod.rotation.set(lean, 0, -s * spread);
    g.add(rod);
  }
  for (const m of [base, hinge]) m.castShadow = true;
  return g;
}

/**
 * Backlit analog VU meter for a TV's control panel: amber-lit cream dial with a dB arc and red zone,
 * a black needle that rides the programme level with ballistic lag, a black bezel and a glass cover.
 * Origin is the centre of the face; it stands ~6 mm proud of the panel.
 */
export function vuMeter(w = 0.07, h = 0.048): { group: Group; update(t: number): void } {
  const g = new Group();
  g.name = 'vu_meter';
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = Math.round((512 * h) / w);
  const x = c.getContext('2d')!;
  const W = c.width;
  const H = c.height;
  const grad = x.createRadialGradient(W / 2, H * 0.9, 10, W / 2, H * 0.7, W * 0.7);
  grad.addColorStop(0, '#fff3d2');
  grad.addColorStop(1, '#d9c79c');
  x.fillStyle = grad;
  x.fillRect(0, 0, W, H);
  const px = W / 2;
  const py = H * 0.98;
  const R = H * 0.74;
  const a0 = -0.78;
  const a1 = 0.78;
  const at = (k: number) => a0 + (a1 - a0) * k;
  // Scale arc: black to 0 dB, red beyond.
  x.lineWidth = 5;
  x.strokeStyle = '#1e1a14';
  x.beginPath();
  x.arc(px, py, R, -Math.PI / 2 + at(0), -Math.PI / 2 + at(0.7));
  x.stroke();
  x.strokeStyle = '#c4231a';
  x.lineWidth = 12;
  x.beginPath();
  x.arc(px, py, R + 4, -Math.PI / 2 + at(0.7), -Math.PI / 2 + at(1));
  x.stroke();
  const labels: [number, string][] = [[0, '20'], [0.22, '10'], [0.4, '5'], [0.55, '3'], [0.7, '0'], [0.85, '+2'], [1, '+3']];
  x.font = `bold ${Math.round(H * 0.11)}px "Segoe UI", Arial, sans-serif`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  for (let i = 0; i <= 20; i++) {
    const k = i / 20;
    const a = -Math.PI / 2 + at(k);
    const len = i % 2 ? 10 : 20;
    x.strokeStyle = k > 0.7 ? '#c4231a' : '#1e1a14';
    x.lineWidth = i % 2 ? 2 : 4;
    x.beginPath();
    x.moveTo(px + Math.cos(a) * R, py + Math.sin(a) * R);
    x.lineTo(px + Math.cos(a) * (R + len), py + Math.sin(a) * (R + len));
    x.stroke();
  }
  for (const [k, s] of labels) {
    const a = -Math.PI / 2 + at(k);
    x.fillStyle = k > 0.7 ? '#c4231a' : '#1e1a14';
    x.fillText(s, px + Math.cos(a) * (R + 42), py + Math.sin(a) * (R + 42));
  }
  x.font = `bold ${Math.round(H * 0.16)}px "Segoe UI", Arial, sans-serif`;
  x.fillStyle = '#1e1a14';
  x.fillText('VU', px, H * 0.62);
  x.font = `${Math.round(H * 0.07)}px "Segoe UI", Arial, sans-serif`;
  x.fillText('TRINIVOX  LEVEL', px, H * 0.8);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  const face = new Mesh(
    new PlaneGeometry(w, h),
    new MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: new Color('#ffb060'), emissiveIntensity: 0.3, roughness: 0.85, color: '#b8b0a0' }),
  );
  g.add(face);
  // Needle: pivots at the bottom centre of the face (its hub is hidden under the bezel lip).
  const needlePivot = new Group();
  needlePivot.position.set(0, -h / 2 + h * 0.02, 0.0012);
  needlePivot.userData.dynamic = true; // swings every frame: keep it out of static batching
  const needle = new Mesh(new BoxGeometry(0.0007, h * 0.82, 0.0004).translate(0, (h * 0.82) / 2, 0), new MeshBasicMaterial({ color: '#141210' }));
  needlePivot.add(needle);
  g.add(needlePivot);
  // Bezel: black frame with a lower lip hiding the needle hub.
  const t = 0.0045;
  const bezelParts: BufferGeometry[] = [
    new BoxGeometry(w + 2 * t, t, 0.006).translate(0, h / 2 + t / 2, 0.002),
    new BoxGeometry(w + 2 * t, t * 2.4, 0.006).translate(0, -h / 2 + t * 0.7, 0.002),
    new BoxGeometry(t, h + 2 * t, 0.006).translate(-w / 2 - t / 2, 0, 0.002),
    new BoxGeometry(t, h + 2 * t, 0.006).translate(w / 2 + t / 2, 0, 0.002),
  ];
  const bezel = new Mesh(mergeGeometries(bezelParts), blackPlastic);
  bezel.castShadow = true;
  g.add(bezel);
  const glass = new Mesh(
    new PlaneGeometry(w, h),
    new MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.05, transparent: true, opacity: 0.08, depthWrite: false, clearcoat: 1 }),
  );
  glass.position.z = 0.0042;
  g.add(glass);
  let level = 0.3;
  return {
    group: g,
    update(time) {
      // Programme level: a few beating sines plus the odd transient, with VU ballistics (~300 ms).
      const target = 0.42 + 0.18 * Math.sin(time * 2.3) * Math.sin(time * 0.71 + 1) + 0.12 * Math.sin(time * 5.7 + Math.sin(time * 1.3) * 2)
        + (Math.sin(time * 0.37) > 0.92 ? 0.25 : 0);
      level += (Math.min(1, Math.max(0, target)) - level) * 0.08;
      needlePivot.rotation.z = -(a0 + (a1 - a0) * level);
    },
  };
}
