import {
  CanvasTexture, CapsuleGeometry, CatmullRomCurve3, CylinderGeometry, DoubleSide, ExtrudeGeometry, Float32BufferAttribute, Group, LatheGeometry, Mesh,
  MeshPhysicalMaterial, PlaneGeometry, RepeatWrapping, SRGBColorSpace, Shape, SphereGeometry, TorusGeometry, TubeGeometry,
  Vector2, Vector3, type BufferGeometry, type Material,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { bonk } from '../interact/sfx';
import type { FloatText } from './floatText';

/*
 * Vinyl collectible figure of a viking, bobblehead style: oversized rounded-square head on a
 * stubby body, solid black glossy eyes, no mouth, braided beard, horned helmet, fur cape, tiny axe
 * and shield, on a black base disc with a printed number. Modelled in centimetres (s = 1 cm).
 */

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

/** Directional strands for sculpted hair/fur: used as a bump map. */
function strandTexture(seed: number, len: number): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 128, 128);
  const r = rng(seed);
  ctx.lineCap = 'round';
  for (let i = 0; i < 260; i++) {
    const x = r() * 128, y = r() * 128;
    const v = Math.round(60 + r() * 140);
    ctx.strokeStyle = `rgb(${v},${v},${v})`;
    ctx.lineWidth = 1.5 + r() * 2.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + (r() - 0.5) * 6, y + len * 0.5, x + (r() - 0.5) * 8, y + len * (0.6 + r() * 0.4));
    ctx.stroke();
  }
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

/** Matte painted vinyl: soft broad highlight, barely any coat. */
function vinyl(color: string, extra: Partial<ConstructorParameters<typeof MeshPhysicalMaterial>[0]> = {}): MeshPhysicalMaterial {
  return new MeshPhysicalMaterial({
    color, roughness: 0.6, clearcoat: 0.12, clearcoatRoughness: 0.55, sheen: 0.25, sheenRoughness: 0.7, sheenColor: '#ffffff',
    specularIntensity: 0.45, ...extra,
  });
}

/** Hammered metal: overlapping soft dents (bump) with a few dark pits. */
function hammerTexture(seed: number): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);
  const r = rng(seed);
  for (let i = 0; i < 420; i++) {
    const x = r() * 256, y = r() * 256, rad = 5 + r() * 12;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(0,0,0,' + (0.18 + r() * 0.2).toFixed(3) + ')');
    g.addColorStop(0.75, 'rgba(0,0,0,0.04)');
    g.addColorStop(1, 'rgba(255,255,255,0.08)');
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

/** Soft painted cheek blush (alpha in the texture). */
function blushTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(232,110,96,0.55)');
  g.addColorStop(1, 'rgba(232,110,96,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

const hairBump = strandTexture(5, 22);
const furBump = strandTexture(9, 14);
furBump.repeat.set(3, 2);

const skin = vinyl('#f4bd92');
const seamMat = vinyl('#c9946f', { roughness: 0.75 });
const beardMat = vinyl('#c8642e', { bumpMap: hairBump, bumpScale: 2.5 });
const steel = vinyl('#9ea3aa', { metalness: 0.55, roughness: 0.42 });
const brass = vinyl('#c9953f', { metalness: 0.6, roughness: 0.4 });
const hammer = hammerTexture(17);
hammer.repeat.set(2, 2);
// Dark hammered iron for the helmet (the axe and shield keep the brighter steel).
const helmSteel = vinyl('#6d7279', { metalness: 0.72, roughness: 0.36, bumpMap: hammer, bumpScale: 1.6, clearcoat: 0.2 });
// Horns: ivory at the root through amber to a dark tip, painted along the length (vertex colours).
const hornMat = vinyl('#ffffff', { vertexColors: true, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.3 });
// The beard mass gets painted roots and drybrushed highlights (vertex colours).
const beardMassMat = vinyl('#ffffff', { vertexColors: true, bumpMap: hairBump, bumpScale: 2.5 });
const tunic = vinyl('#3a5f7c');
const trousers = vinyl('#5a4636');
const leather = vinyl('#5a3820');
const furMat = vinyl('#7d6450', { bumpMap: furBump, bumpScale: 3, side: DoubleSide, sheen: 0.6, sheenColor: '#cdb59a' });
const wood = vinyl('#8a5a34');
const eyeMat = new MeshPhysicalMaterial({ color: '#050505', roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.02, specularIntensity: 1 });
const baseMat = new MeshPhysicalMaterial({ color: '#0c0c0e', roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.3 });

let tris = 0;
function m(geo: BufferGeometry, mat: Material | Material[], x = 0, y = 0, z = 0): Mesh {
  const mesh = new Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  tris += (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
  return mesh;
}

/** A rounded box with its vertices clamped into a y (and optional x) band: caps, belts, rims. */
function slab(w: number, h: number, d: number, r: number, y0: number, y1: number, xHalf = Infinity, segs = 4): BufferGeometry {
  const g = new RoundedBoxGeometry(w, h, d, segs, r);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    p.setY(i, Math.min(y1, Math.max(y0, p.getY(i))));
    p.setX(i, Math.min(xHalf, Math.max(-xHalf, p.getX(i))));
  }
  return g;
}

/** Curved horn: a tube along a curve, tapered to a point. */
function hornGeometry(side: 1 | -1, s: number): TubeGeometry {
  const curve = new CatmullRomCurve3([
    new Vector3(0, 0, 0),
    new Vector3(side * 0.55 * s, 0.2 * s, 0.05 * s),
    new Vector3(side * 0.95 * s, 0.75 * s, 0.12 * s),
    new Vector3(side * 0.9 * s, 1.3 * s, 0.05 * s),
  ]);
  const segs = 20;
  const radial = 16;
  const geo = new TubeGeometry(curve, segs, 0.3 * s, radial, false);
  const pos = geo.attributes.position;
  const p = new Vector3();
  const v = new Vector3();
  const col = new Float32Array(pos.count * 3);
  const ivory = [0.95, 0.89, 0.78], amber = [0.85, 0.62, 0.3], tip = [0.24, 0.15, 0.08];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, p);
    // Growth ridges ringing the lower two thirds, fading toward the smooth tip.
    const ridge = 1 + 0.07 * Math.sin(t * 46) * Math.max(0, 1 - t * 1.4);
    const taper = Math.max(0.03, 1 - Math.pow(t, 1.3)) * ridge;
    const a = Math.min(1, t / 0.62);
    const b = Math.max(0, (t - 0.62) / 0.38);
    const c = [0, 1, 2].map((q) => (b > 0 ? amber[q] + (tip[q] - amber[q]) * b ** 0.8 : ivory[q] + (amber[q] - ivory[q]) * a ** 1.6));
    const groove = 0.92 + 0.08 * Math.sin(t * 46);
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      v.fromBufferAttribute(pos, k).sub(p).multiplyScalar(taper).add(p);
      pos.setXYZ(k, v.x, v.y, v.z);
      col.set(c.map((x) => (x * groove) ** 2.2), k * 3); // sRGB paint to linear
    }
  }
  geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Lumpy displacement along normals: sculpted fur clumps / hair locks. */
function lumpy(geo: BufferGeometry, amp: number, freq: number, seed = 0): BufferGeometry {
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const d = amp * (Math.sin(x * freq + seed) * Math.sin(z * freq * 1.3 + seed * 2) + 0.6 * Math.sin(y * freq * 2.1 + x * 3 + seed));
    p.setXYZ(i, x + n.getX(i) * d, y + n.getY(i) * d, z + n.getZ(i) * d);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Number printed on the base top: white numerals, transparent elsewhere. */
function numberDecal(text: string): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f2efe8';
  ctx.font = 'bold 72px "Arial Black", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 52);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Painted round shield face: quartered colours and a rim of studs suggested in paint. */
function shieldTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#a8322a';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#efe2c4';
  ctx.beginPath();
  ctx.moveTo(64, 64);
  ctx.arc(64, 64, 70, 0, Math.PI / 2);
  ctx.moveTo(64, 64);
  ctx.arc(64, 64, 70, Math.PI, Math.PI * 1.5);
  ctx.fill();
  ctx.strokeStyle = 'rgba(60,30,15,0.35)';
  ctx.lineWidth = 2;
  for (let x = 8; x < 128; x += 14) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 128);
    ctx.stroke();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** Rounded-rectangle loop (a seam line) in the x-y plane. */
function seamLoop(hw: number, hh: number, r: number, z: number): CatmullRomCurve3 {
  const pts: Vector3[] = [];
  const corners: [number, number, number][] = [[hw - r, hh - r, 0], [-(hw - r), hh - r, Math.PI / 2], [-(hw - r), -(hh - r), Math.PI], [hw - r, -(hh - r), Math.PI * 1.5]];
  for (const [cx, cy, a0] of corners) {
    for (let i = 0; i <= 6; i++) {
      const a = a0 + (i / 6) * (Math.PI / 2);
      pts.push(new Vector3(cx + Math.cos(a) * r, cy + Math.sin(a) * r, z));
    }
  }
  return new CatmullRomCurve3(pts, true);
}

/**
 * Viking bobblehead: big head on a spring. Click to bonk; the head wobbles on a damped
 * spring and settles back.
 */
export class Viking {
  readonly group = new Group();
  readonly head = new Group();
  /** Triangle count of the whole figure (for budgeting). */
  readonly triangles: number;
  private angle = new Vector2(); // tilt x (pitch), z (roll)
  private vel = new Vector2();
  private bob = 0;
  private bobVel = 0;
  private bonks: number[] = [];
  private readonly neckY: number;

  constructor(private readonly fx: FloatText, scale = 1) {
    tris = 0;
    const s = 0.01 * scale; // 1 unit = 1 cm
    const S = (geo: BufferGeometry) => geo.scale(s, s, s);
    const add = (parent: Group, geo: BufferGeometry, mat: Material | Material[], x = 0, y = 0, z = 0) => {
      const mesh = m(S(geo), mat, x * s, y * s, z * s);
      parent.add(mesh);
      return mesh;
    };
    const G = this.group;

    // --- Base disc: black, softly rounded top edge, printed number in front of the feet.
    const baseProf = [[0, 0], [3.15, 0], [3.25, 0.08], [3.25, 0.55], [3.18, 0.68], [3.02, 0.74], [0, 0.74]].map(([x, y]) => new Vector2(x, y));
    add(G, new LatheGeometry(baseProf, 48), baseMat);
    const num = m(new PlaneGeometry(1.9 * s, 0.71 * s).rotateX(-Math.PI / 2), new MeshPhysicalMaterial({
      map: numberDecal('07'), transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false,
    }), 0, 0.745 * s, 2.15 * s);
    num.castShadow = false;
    G.add(num);

    // --- Stubby body.
    for (const side of [-1, 1]) {
      add(G, new RoundedBoxGeometry(1.15, 0.85, 1.55, 3, 0.36), leather, side * 0.66, 1.17, 0.18); // boots
      add(G, slab(1.22, 0.85, 1.62, 0.38, 0.12, 0.42, Infinity, 3), furMat, side * 0.66, 1.17, 0.12); // fur cuffs
      add(G, new CylinderGeometry(0.5, 0.52, 0.7, 16), trousers, side * 0.62, 1.85, 0.05); // legs
    }
    add(G, new RoundedBoxGeometry(2.9, 2.5, 2.1, 4, 0.72), tunic, 0, 3.25, 0); // torso
    add(G, slab(3.04, 2.5, 2.24, 0.78, -0.62, -0.25), leather, 0, 3.25, 0); // belt
    add(G, new RoundedBoxGeometry(0.62, 0.48, 0.2, 2, 0.08), brass, 0, 2.815, 1.11); // buckle
    // Arms: short and hanging, hands holding axe (right) and shield (left).
    for (const side of [-1, 1]) {
      const arm = add(G, new CapsuleGeometry(0.46, 0.95, 4, 12), tunic, side * 1.7, 3.55, 0.12);
      arm.rotation.z = side * 0.2;
      arm.rotation.x = -0.15;
      add(G, new TorusGeometry(0.44, 0.12, 8, 18).rotateX(Math.PI / 2), leather, side * 1.82, 2.95, 0.22); // bracer
      add(G, new SphereGeometry(0.46, 16, 12), skin, side * 1.86, 2.55, 0.3); // hand
    }
    // Tiny axe in the right hand.
    const axe = new Group();
    add(axe, new CylinderGeometry(0.13, 0.15, 3.1, 10), wood, 0, 0, 0);
    add(axe, new SphereGeometry(0.19, 10, 8), leather, 0, -1.55, 0);
    const blade = new Shape();
    blade.moveTo(0, 0.42);
    blade.quadraticCurveTo(0.55, 0.45, 0.95, 0.95);
    blade.quadraticCurveTo(1.25, 0.1, 0.95, -0.85);
    blade.quadraticCurveTo(0.55, -0.35, 0, -0.38);
    blade.lineTo(0, 0.42);
    const bladeGeo = new ExtrudeGeometry(blade, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 2, curveSegments: 10 });
    bladeGeo.translate(0.1, 0, -0.06);
    add(axe, bladeGeo, steel, 0, 1.05, 0);
    add(axe, new CylinderGeometry(0.2, 0.2, 0.55, 10), steel, 0, 1.05, 0);
    axe.position.set(1.92 * s, 3.0 * s, 0.32 * s);
    axe.rotation.set(0.1, 0.35, -0.12);
    G.add(axe);
    // Round shield on the left arm, facing out and forward.
    const shield = new Group();
    const face = new CylinderGeometry(1.45, 1.45, 0.22, 32);
    add(shield, face, [wood, vinyl('#ffffff', { map: shieldTexture() }), wood]);
    add(shield, new TorusGeometry(1.45, 0.12, 8, 40).rotateX(Math.PI / 2), steel);
    add(shield, new SphereGeometry(0.42, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), steel, 0, 0.1, 0); // boss
    shield.position.set(-2.25 * s, 2.95 * s, 0.5 * s);
    shield.rotation.set(Math.PI / 2, 0, 0);
    shield.rotateOnWorldAxis(new Vector3(0, 1, 0), -1.0);
    G.add(shield);

    // --- Fur cape over the shoulders and down the back, with a big rolled collar.
    const cape = lumpy(new CylinderGeometry(1.7, 2.15, 3.3, 28, 6, true, Math.PI * 0.56, Math.PI * 0.88), 0.07, 3.1, 1);
    add(G, cape, furMat, 0, 2.85, -0.05).scale.set(1, 1, 0.82);
    add(G, lumpy(new TorusGeometry(1.45, 0.5, 12, 32).rotateX(Math.PI / 2), 0.09, 4.5, 2), furMat, 0, 4.42, -0.1).scale.set(1, 1, 0.82);
    // Vertical mould seams down the body sides.
    for (const side of [-1, 1]) add(G, new CylinderGeometry(0.025, 0.025, 1.7, 4), seamMat, side * 1.452, 3.5, 0);

    this.neckY = 4.55 * s;
    add(G, new CylinderGeometry(0.45, 0.55, 0.5, 12), skin, 0, 4.45, 0);

    // --- Head (pivot at the neck spring).
    this.head.position.y = this.neckY;
    const h = new Group();
    h.position.y = 3.15 * s;
    add(h, new RoundedBoxGeometry(6.4, 6.0, 5.6, 6, 1.9), skin);
    // Part-line seam across the sides and under the chin, just behind the ears.
    add(h, new TubeGeometry(seamLoop(3.2, 3.0, 1.9, -0.35), 64, 0.03, 4, true), seamMat);
    // Small sculpted ears peeking out under the helmet.
    for (const side of [-1, 1]) add(h, new SphereGeometry(0.55, 12, 10), skin, side * 3.15, -0.15, -0.1).scale.set(0.45, 1, 0.75);

    // Eyes: solid gloss black, wide set, slightly domed.
    for (const side of [-1, 1]) {
      add(h, new SphereGeometry(0.62, 24, 16), eyeMat, side * 1.38, -0.42, 2.72).scale.set(1, 1, 0.42);
      // Bushy brows under the helmet rim.
      const brow = add(h, new CapsuleGeometry(0.22, 1.0, 4, 10), beardMat, side * 1.38, 0.55, 2.82);
      brow.rotation.z = Math.PI / 2 + side * 0.18;
    }
    add(h, new SphereGeometry(0.42, 14, 10), skin, 0, -0.95, 2.85).scale.set(1, 0.85, 0.7); // button nose
    // Painted catchlights (a big and a small dot) so the gloss-black eyes read alive, and cheek blush.
    const glint = new MeshPhysicalMaterial({ color: '#fbf8f0', roughness: 0.3, emissive: '#fbf8f0', emissiveIntensity: 0.25 });
    const blushMap = blushTexture();
    for (const side of [-1, 1]) {
      add(h, new SphereGeometry(0.14, 12, 8), glint, side * 1.38 - 0.2, -0.22, 2.93).scale.set(1, 1, 0.3);
      add(h, new SphereGeometry(0.065, 10, 6), glint, side * 1.38 + 0.18, -0.62, 2.92).scale.set(1, 1, 0.3);
      const blush = m(new PlaneGeometry(1.5 * s, 1.0 * s), new MeshPhysicalMaterial({
        map: blushMap, transparent: true, depthWrite: false, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2,
      }), side * 1.95 * s, -1.25 * s, 2.81 * s);
      blush.castShadow = false;
      h.add(blush);
    }

    // Beard: one big sculpted mass over chin and chest, a moustache, and two braids.
    const beard = new SphereGeometry(1, 48, 32);
    {
      const p = beard.attributes.position;
      const beardCol = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        // Vertical locks: grooves around the front, slight point at the bottom.
        const wave = Math.sin(Math.atan2(x, z) * 12 + y * 1.5);
        const groove = 1 + 0.06 * wave * (z > 0 ? 1 : 0);
        const point = 1 + 0.18 * Math.max(0, -y) ** 3 * (1 - Math.abs(x));
        p.setXYZ(i, x * groove, y * point, z * groove);
        // Paint: dark wash in the grooves and at the roots (top), drybrushed copper on the lock crests.
        const k = Math.max(0, Math.min(1, 0.5 + 0.5 * wave * (z > 0 ? 1 : 0.3)));
        const root = Math.max(0, y) * 0.35;
        const base = [0.78, 0.39, 0.18], dark = [0.42, 0.17, 0.07], hi = [0.95, 0.58, 0.3];
        const c = [0, 1, 2].map((q) => {
          const v = k < 0.5 ? dark[q] + (base[q] - dark[q]) * (k * 2) : base[q] + (hi[q] - base[q]) * ((k - 0.5) * 2);
          return (v * (1 - root)) ** 2.2; // sRGB paint to linear
        });
        beardCol.set(c, i * 3);
      }
      beard.setAttribute('color', new Float32BufferAttribute(beardCol, 3));
      beard.computeVertexNormals();
    }
    add(h, beard, beardMassMat, 0, -2.6, 2.25).scale.set(2.6, 1.32, 0.78);
    for (const side of [-1, 1]) {
      const mo = add(h, new CapsuleGeometry(0.34, 1.35, 4, 12), beardMat, side * 0.82, -1.32, 2.98);
      mo.rotation.z = side * 1.2;
      mo.rotation.y = -side * 0.25;
      // Braid: alternating squashed beads hanging from the beard, a brass ring and a tuft.
      const bx = side * 0.75;
      for (let i = 0; i < 4; i++) {
        const bead = add(h, new SphereGeometry(0.36 - i * 0.025, 12, 10), beardMat, bx + (i % 2 ? 0.07 : -0.07) * side, -3.8 - i * 0.38, 2.15 - i * 0.1);
        bead.scale.set(0.85, 1.25, 0.8);
        bead.rotation.z = (i % 2 ? 0.45 : -0.45);
      }
      add(h, new CylinderGeometry(0.27, 0.27, 0.22, 14), brass, bx, -5.38, 1.78);
      add(h, new SphereGeometry(0.28, 12, 10), beardMat, bx, -5.66, 1.74).scale.set(0.9, 1.3, 0.9);
    }

    // Helmet: a cap following the head, a riveted brow band, a crest strip, a nasal guard, horns.
    add(h, slab(6.75, 6.35, 5.95, 2.05, 0.75, 9), helmSteel, 0, 0.12, 0);
    add(h, slab(6.95, 6.35, 6.15, 2.12, 0.55, 1.15), brass, 0, 0.1, 0);
    // Spangenhelm frame: a front-to-back strip and an ear-to-ear strip over the crown, riveted, with a boss.
    add(h, slab(6.82, 6.45, 6.05, 2.1, 1.2, 9, 0.32), brass, 0, 0.12, 0);
    add(h, slab(6.05, 6.45, 6.82, 2.1, 1.2, 9, 0.32), brass, 0, 0.12, 0).rotation.y = Math.PI / 2;
    for (const [rx, rz] of [[0, 3.08], [0, -3.08], [3.48, 0], [-3.48, 0]] as const) {
      for (const y of [1.8, 2.5]) add(h, new SphereGeometry(0.16, 10, 8), steel, rx * (y > 2 ? 0.93 : 1), y, rz * (y > 2 ? 0.93 : 1));
    }
    add(h, new SphereGeometry(0.3, 14, 10), brass, 0, 3.32, 0).scale.set(1, 0.6, 1);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      // Rivets around the band, pushed to the rounded-square outline.
      const cx = Math.sin(a), cz = Math.cos(a);
      const k = 1 / Math.max(Math.abs(cx) / 3.47, Math.abs(cz) / 3.07);
      const rx = cx * k, rz = cz * k;
      const rr = 0.92; // corner pull-in
      const corner = Math.min(1, Math.abs(Math.abs(cx) - Math.abs(cz)) * 2);
      add(h, new SphereGeometry(0.16, 10, 8), steel, rx * (rr + (1 - rr) * corner), 0.85, rz * (rr + (1 - rr) * corner));
    }
    add(h, new RoundedBoxGeometry(0.42, 1.25, 0.22, 2, 0.1), brass, 0, 0.25, 3.05); // nasal
    for (const side of [-1, 1] as const) {
      const hm = add(h, hornGeometry(side, 2.6), hornMat, side * 3.0, 1.6, 0);
      hm.rotation.z = -side * 0.2;
      add(h, new TorusGeometry(0.33, 0.1, 8, 16).rotateZ(Math.PI / 2), brass, side * 3.12, 1.62, 0); // horn collar
    }
    this.head.add(h);
    this.group.add(this.head);
    this.group.name = 'viking';
    this.triangles = Math.round(tris);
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
