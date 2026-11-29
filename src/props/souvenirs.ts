import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, ConeGeometry,
  CylinderGeometry, DoubleSide, ExtrudeGeometry, Group, InstancedMesh, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  LatheGeometry, MeshStandardMaterial, Object3D, PlaneGeometry, PointLight, Points, PointsMaterial, RepeatWrapping, SRGBColorSpace,
  Shape, SphereGeometry, TextureLoader, TorusGeometry, TubeGeometry, Vector2, Vector3, type Material,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import clothUrl from '../../assets/textures/cloth.jpg';
import { crtDims, type Slot } from '../scene/layout';
import { ROOM } from '../scene/room';
import type { CrtBuild } from '../scene/crt';
import type { FloatText } from './floatText';
import { realIvy } from './plants';
import { BURNED_CD, GAMES, JEWEL_CASE, jewelCase, keepCase } from './gameBoxes';
import { framedArt, leaningFrame, tapedPoster } from './wallArt';
import oniUrl from '../../assets/art/oni.jpg';
import vampiresUrl from '../../assets/channels/vampires.jpg';
import redEyeUrl from '../../assets/channels/red-eye.jpg';
import lichUrl from '../../assets/channels/lich.jpg';
import knightCafeUrl from '../../assets/channels/knight.jpg';
import { heroSlot } from '../scene/layout';
import { NOTEBOOK_STAND, sketchbook } from './notebook';
import { blob } from './contactShadows';
import { buildShelfDressing } from './shelfDressing';

const loader = new TextureLoader();
function tex(url: string, repeat = 1): CanvasTexture | ReturnType<TextureLoader['load']> {
  const t = loader.load(url);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat !== 1) {
    t.wrapS = t.wrapT = RepeatWrapping;
    t.repeat.set(repeat, repeat);
  }
  return t;
}

function mesh(geo: BufferGeometry, mat: Material, x = 0, y = 0, z = 0, shadow = true): Mesh {
  const m = new Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = shadow;
  m.receiveShadow = true;
  return m;
}

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

// ---------------------------------------------------------------------------
// Ivy

function ivyLeafTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  // three-lobed ivy leaf, pointing up
  ctx.moveTo(64, 124);
  ctx.bezierCurveTo(30, 110, 6, 92, 12, 64);
  ctx.bezierCurveTo(20, 50, 34, 56, 40, 58);
  ctx.bezierCurveTo(34, 30, 50, 8, 64, 4);
  ctx.bezierCurveTo(78, 8, 94, 30, 88, 58);
  ctx.bezierCurveTo(94, 56, 108, 50, 116, 64);
  ctx.bezierCurveTo(122, 92, 98, 110, 64, 124);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.28)';
  ctx.lineWidth = 3;
  for (const [x, y] of [[64, 10], [20, 66], [108, 66]]) {
    ctx.beginPath();
    ctx.moveTo(64, 120);
    ctx.lineTo(x, y);
    ctx.stroke();
  }
  return new CanvasTexture(c);
}

export function ivy(curves: Vector3[][], leavesPerMeter = 70): Group {
  const g = new Group();
  const vineMat = new MeshStandardMaterial({ color: '#3a2a1a', roughness: 0.8 });
  const alpha = ivyLeafTexture();
  const leafMat = new MeshStandardMaterial({ map: alpha, alphaMap: alpha, alphaTest: 0.5, side: DoubleSide, roughness: 0.55 });
  const leafGeo = new PlaneGeometry(0.058, 0.058);
  leafGeo.translate(0, 0.026, 0);
  const placements: { p: Vector3; t: Vector3; s: number }[] = [];
  const r = rng(11);
  for (const pts of curves) {
    const curve = new CatmullRomCurve3(pts);
    g.add(mesh(new TubeGeometry(curve, 80, 0.0025, 5, false), vineMat, 0, 0, 0, false));
    const n = Math.round(curve.getLength() * leavesPerMeter);
    for (let i = 0; i < n; i++) {
      const u = (i + r() * 0.5) / n;
      placements.push({ p: curve.getPointAt(u), t: curve.getTangentAt(u), s: 0.6 + r() * 0.8 * (1 - u * 0.4) });
    }
  }
  const leaves = new InstancedMesh(leafGeo, leafMat, placements.length);
  const o = new Object3D();
  const tints = ['#3f6b2c', '#4f7f34', '#2f5524', '#5d8a3a', '#3a6232'];
  placements.forEach(({ p, t, s }, i) => {
    o.position.copy(p).add(new Vector3((r() - 0.5) * 0.02, (r() - 0.5) * 0.02, 0.01 + r() * 0.03));
    // Face mostly toward the room, tilted along the vine, drooping.
    o.rotation.set(-0.3 + (r() - 0.5) * 0.9, (r() - 0.5) * 1.2, Math.atan2(t.y, t.x) + Math.PI + (r() - 0.5) * 2.2);
    o.scale.setScalar(s);
    o.updateMatrix();
    leaves.setMatrixAt(i, o.matrix);
    leaves.setColorAt(i, new Color(tints[i % tints.length]));
  });
  leaves.castShadow = true;
  g.add(leaves);
  g.name = 'ivy';
  return g;
}

// ---------------------------------------------------------------------------
// Foreground chair with a knitted blanket

import { chairWithBlanket } from './chair'; export { chairWithBlanket };

// ---------------------------------------------------------------------------
// Shelf souvenirs

function stripedSail(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 ? '#e9dcc0' : '#a81e1e';
    ctx.fillRect(i * 16, 0, 16, 128);
  }
  ctx.fillStyle = 'rgba(80,40,20,0.15)';
  for (let i = 0; i < 300; i++) ctx.fillRect(Math.random() * 128, Math.random() * 128, 2, 2);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

export function longship(): Group {
  const g = new Group();
  const wood = new MeshPhysicalMaterial({ color: '#6a3f22', roughness: 0.5, clearcoat: 0.4 });
  const L = 0.3;
  // Side profile with upswept prow and stern, then pinched toward the ends.
  const s = new Shape();
  s.moveTo(-L / 2, 0.06);
  s.quadraticCurveTo(-L / 2 + 0.02, 0.0, -L / 4, 0.0);
  s.lineTo(L / 4, 0.0);
  s.quadraticCurveTo(L / 2 - 0.02, 0.0, L / 2, 0.06);
  s.quadraticCurveTo(L / 2 + 0.015, 0.1, L / 2 - 0.01, 0.11);
  s.lineTo(L / 2 - 0.03, 0.045);
  s.lineTo(-L / 2 + 0.03, 0.045);
  s.lineTo(-L / 2 + 0.01, 0.1);
  s.quadraticCurveTo(-L / 2 - 0.015, 0.1, -L / 2, 0.06);
  const hull = new ExtrudeGeometry(s, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.003, bevelSegments: 2, curveSegments: 12 });
  hull.translate(0, 0, -0.035);
  const hp = hull.attributes.position;
  for (let i = 0; i < hp.count; i++) {
    const x = hp.getX(i) / (L / 2);
    const y = hp.getY(i);
    const pinch = Math.max(0.05, 1 - x * x) * (0.55 + Math.min(1, y / 0.045) * 0.45);
    hp.setZ(i, hp.getZ(i) * pinch);
  }
  hull.computeVertexNormals();
  g.add(mesh(hull, wood));
  // Shields along the gunwale
  const shieldColors = ['#c8a03a', '#a82a22', '#2a4a6a', '#e8dcc0'];
  for (let i = 0; i < 7; i++) {
    const x = -0.09 + i * 0.03;
    for (const side of [-1, 1]) {
      const sh = mesh(new CylinderGeometry(0.011, 0.011, 0.003, 16), new MeshStandardMaterial({ color: shieldColors[(i + (side > 0 ? 1 : 0)) % 4], roughness: 0.5 }), x, 0.05, side * 0.028, false);
      sh.rotation.x = Math.PI / 2;
      g.add(sh);
    }
  }
  g.add(mesh(new CylinderGeometry(0.003, 0.003, 0.2, 8), wood, 0, 0.14, 0));
  const sailGeo = new PlaneGeometry(0.15, 0.11, 8, 4);
  const sp = sailGeo.attributes.position;
  for (let i = 0; i < sp.count; i++) sp.setZ(i, Math.cos((sp.getX(i) / 0.075) * Math.PI * 0.5) * 0.014);
  sailGeo.computeVertexNormals();
  const sail = mesh(sailGeo, new MeshStandardMaterial({ map: stripedSail(), side: DoubleSide, roughness: 0.8 }), 0, 0.16, 0.005);
  sail.rotation.y = Math.PI / 2;
  g.add(sail);
  // Dragon head on the prow
  const head = mesh(new ConeGeometry(0.008, 0.03, 8), new MeshStandardMaterial({ color: '#c8a03a', metalness: 0.7, roughness: 0.3 }), L / 2 - 0.004, 0.122, 0, false);
  head.rotation.z = -0.9;
  g.add(head);
  g.name = 'longship_model';
  return g;
}

export function lantern(): { group: Group; update(t: number): void } {
  const g = new Group();
  const iron = new MeshPhysicalMaterial({ color: '#2a2622', roughness: 0.45, metalness: 0.8 });
  const s = 0.09;
  g.add(mesh(new BoxGeometry(s, 0.012, s), iron, 0, 0.006, 0));
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.add(mesh(new BoxGeometry(0.006, 0.13, 0.006), iron, (x * s) / 2 - x * 0.003, 0.077, (z * s) / 2 - z * 0.003));
  g.add(mesh(new BoxGeometry(s, 0.01, s), iron, 0, 0.145, 0));
  const cap = mesh(new ConeGeometry(s * 0.72, 0.045, 4), iron, 0, 0.172, 0);
  cap.rotation.y = Math.PI / 4;
  g.add(cap);
  g.add(mesh(new TorusGeometry(0.018, 0.003, 8, 20), iron, 0, 0.205, 0));
  const glass = new Mesh(new BoxGeometry(s - 0.008, 0.125, s - 0.008), new MeshPhysicalMaterial({ color: '#ffc6a0', roughness: 0.38, transparent: true, opacity: 0.2, depthWrite: false, emissive: '#e8703c', emissiveIntensity: 0.12 }));
  glass.position.y = 0.077;
  g.add(glass);
  // Feet, a rolled lip under the roof, vent slots in it, a glazing bar across each pane, corner rivets.
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    g.add(mesh(new SphereGeometry(0.006, 10, 8), iron, x * (s / 2 - 0.008), 0.001, z * (s / 2 - 0.008)));
    for (const y of [0.018, 0.137]) g.add(mesh(new SphereGeometry(0.0022, 8, 6), iron, x * (s / 2 - 0.003), y, z * (s / 2 + 0.0005)));
  }
  g.add(mesh(new BoxGeometry(s + 0.008, 0.004, s + 0.008), iron, 0, 0.1515, 0));
  g.add(mesh(new CylinderGeometry(0.009, 0.013, 0.012, 16), iron, 0, 0.19, 0));
  for (const [x, z, w, d] of [[0, s / 2 - 0.0035, s, 0.003], [0, -s / 2 + 0.0035, s, 0.003], [s / 2 - 0.0035, 0, 0.003, s], [-s / 2 + 0.0035, 0, 0.003, s]]) g.add(mesh(new BoxGeometry(w, 0.0026, d), iron, x, 0.1, z));
  // Stub of a candle: a slumped rim round a glowing pool, two runs down its side, a charred wick.
  const wax = new MeshPhysicalMaterial({ color: '#efe0c2', roughness: 0.55, emissive: '#ff8a3a', emissiveIntensity: 0.28, sheen: 0.4, sheenColor: '#ffd9a8' });
  const stub = [[0, 0], [0.0165, 0], [0.0168, 0.004], [0.0145, 0.007], [0.0142, 0.034], [0.0146, 0.0405], [0.0134, 0.0418], [0.0118, 0.0398], [0, 0.0385]].map(([x, y]) => new Vector2(x, y));
  const stubGeo = new LatheGeometry(stub, 36);
  {
    const q = stubGeo.attributes.position;
    for (let i = 0; i < q.count; i++) {
      const a = Math.atan2(q.getZ(i), q.getX(i));
      const top = Math.max(0, (q.getY(i) - 0.03) / 0.012);
      q.setY(i, q.getY(i) + top * (0.0022 * Math.sin(a * 2 + 0.6) + 0.0012 * Math.sin(a * 5)));
    }
    stubGeo.computeVertexNormals();
  }
  g.add(mesh(stubGeo, wax, 0, 0.012, 0));
  for (const [a, len] of [[0.9, 0.022], [2.4, 0.014]]) {
    const run = mesh(new SphereGeometry(0.0026, 10, 8), wax, Math.cos(a) * 0.0146, 0.05 - len / 2, Math.sin(a) * 0.0146);
    run.scale.set(1, len / 0.0052, 0.8);
    g.add(run);
  }
  g.add(mesh(new CylinderGeometry(0.0007, 0.0009, 0.007, 6), new MeshStandardMaterial({ color: '#16110e', roughness: 0.9 }), 0, 0.054, 0));
  const flameMat = glowBlend(new MeshBasicMaterial({ vertexColors: true, opacity: 0.95, toneMapped: false }));
  const flame = new Mesh(flameGeometry(0.026, 0.005), flameMat);
  flame.position.y = 0.053;
  flame.userData.dynamic = true;
  g.add(flame);
  const aura = new Mesh(new SphereGeometry(0.03, 20, 14), glowShell(new Color('#ff8a3a').multiplyScalar(0.5), 0.36, 3));
  aura.position.y = 0.066;
  g.add(aura);
  const light = new PointLight('#f07a44', 0.45, 1.6, 1.6);
  light.position.y = 0.09;
  g.add(light);
  g.name = 'lantern';
  batchStatic(g); // its own group: the scene-wide batching leaves animated props alone
  return {
    group: g,
    update(t) {
      const f = 0.82 + 0.12 * Math.sin(t * 13) + 0.06 * Math.sin(t * 31 + 1.3) + (Math.random() - 0.5) * 0.06;
      light.intensity = 0.45 * f;
      flame.scale.set(1 - (f - 0.85) * 0.4, f * 1.1, 1 - (f - 0.85) * 0.4);
      flame.rotation.z = Math.sin(t * 2.7) * 0.05 + Math.sin(t * 8.1) * 0.02;
      flameMat.color.setScalar(0.85 + 0.2 * f);
    },
  };
}

export function snowGlobe(): { group: Group; update(t: number): void } {
  const g = new Group();
  const R = 0.05;
  g.add(mesh(new CylinderGeometry(R * 0.9, R * 1.05, 0.035, 32), new MeshPhysicalMaterial({ color: '#4a2a18', roughness: 0.35, clearcoat: 0.7 }), 0, 0.0175, 0));
  g.add(mesh(new TorusGeometry(R * 0.9, 0.003, 8, 32), new MeshStandardMaterial({ color: '#c8a03a', metalness: 1, roughness: 0.3 }), 0, 0.035, 0).rotateX(Math.PI / 2));
  // Tiny castle
  const stone = new MeshStandardMaterial({ color: '#d8d2c8', roughness: 0.7 });
  const roof = new MeshStandardMaterial({ color: '#3a4a7a', roughness: 0.5 });
  const castle = new Group();
  castle.add(mesh(new BoxGeometry(0.04, 0.025, 0.025), stone, 0, 0.0125, 0, false));
  for (const x of [-0.022, 0.022]) {
    castle.add(mesh(new CylinderGeometry(0.007, 0.007, 0.04, 10), stone, x, 0.02, 0, false));
    castle.add(mesh(new ConeGeometry(0.009, 0.016, 10), roof, x, 0.048, 0, false));
  }
  castle.add(mesh(new CylinderGeometry(0.009, 0.009, 0.05, 10), stone, 0, 0.025, -0.006, false));
  castle.add(mesh(new ConeGeometry(0.011, 0.022, 10), roof, 0, 0.061, -0.006, false));
  castle.position.y = 0.036;
  g.add(castle);
  g.add(mesh(new SphereGeometry(R * 0.86, 24, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new MeshStandardMaterial({ color: '#f4f4f8', roughness: 0.9 }), 0, 0.04, 0, false).rotateX(Math.PI));
  // Snow
  const n = 60;
  const pts = new Float32Array(n * 3);
  const seeds = Array.from({ length: n }, () => [Math.random(), Math.random(), Math.random()]);
  const snowGeo = new BufferGeometry();
  snowGeo.setAttribute('position', new BufferAttribute(pts, 3));
  const snow = new Points(snowGeo, new PointsMaterial({ color: '#ffffff', size: 0.003 }));
  snow.position.y = 0.035 + R;
  g.add(snow);
  const glass = new Mesh(
    new SphereGeometry(R, 40, 24),
    new MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.12, specularIntensity: 0.6, transparent: true, opacity: 0.16, depthWrite: false, envMapIntensity: 1.2 }),
  );
  glass.position.y = 0.035 + R * 0.92;
  g.add(glass);
  g.name = 'snow_globe';
  return {
    group: g,
    update(t) {
      for (let i = 0; i < n; i++) {
        const [a, b, c] = seeds[i];
        const fall = ((c - t * 0.02 * (0.5 + a)) % 1 + 1) % 1;
        const ang = a * 6.28 + t * 0.2;
        const rad = 0.7 * R * Math.sqrt(b);
        pts[i * 3] = Math.cos(ang) * rad;
        pts[i * 3 + 1] = (fall * 1.5 - 0.6) * R;
        pts[i * 3 + 2] = Math.sin(ang) * rad;
      }
      snowGeo.attributes.position.needsUpdate = true;
    },
  };
}

// ---------------------------------------------------------------------------
// Desk clutter

// The lucky cat and the goblin miniature are sculpted in ./miniatures (kept in their own file).
import { goblin, luckyCat } from './miniatures';
export { goblin, luckyCat };

/** Sculpts a unit sphere into the duck's body: flat bottom, round chest, an upturned tail and wing bumps. */
function duckBody(): BufferGeometry {
  const geo = new SphereGeometry(1, 40, 28);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    let X = x * 1.28, Y = y * 0.82, Z = z * 0.98;
    // Tail: the back top pulls up and out into a soft point.
    const t = Math.max(0, -x - 0.35) / 0.65;
    const up = Math.max(0, y + 0.2);
    Y += t * t * 0.62 * up;
    X -= t * t * 0.12 * up;
    Z *= 1 - t * t * 0.35;
    // Wing bumps on each side, a little behind the middle.
    const w = Math.exp(-(((x + 0.15) / 0.38) ** 2) - (((y - 0.12) / 0.26) ** 2)) * Math.abs(z);
    Z += Math.sign(z) * w * 0.12;
    // Feather scallops pressed into the wing's trailing half.
    Z += Math.sign(z) * w * 0.025 * Math.sin(x * 26 + y * 12) * Math.min(1, Math.max(0, (0.15 - x) * 3));
    // Neck: the chest swells up to meet the head instead of pinching to a point under it.
    const nk = Math.exp(-(((x - 0.52) / 0.36) ** 2) - ((z / 0.5) ** 2)) * Math.max(0, y);
    Y += nk * 0.5;
    // Flat, slightly recessed base so it sits.
    if (Y < -0.56) Y = -0.56 - (Y + 0.56) * 0.12;
    p.setXYZ(i, X, Y, Z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Painted eye: white oval, black pupil and a glint, as a small decal texture. */
let duckEyeTex: CanvasTexture | undefined;
function duckEye(): CanvasTexture {
  if (duckEyeTex) return duckEyeTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(32, 32, 22, 28, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#111';
  ctx.beginPath();
  ctx.ellipse(36, 34, 13, 17, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(40, 27, 4, 0, Math.PI * 2);
  ctx.fill();
  duckEyeTex = new CanvasTexture(c);
  duckEyeTex.colorSpace = SRGBColorSpace;
  return duckEyeTex;
}

export function rubberDuck(): Group {
  const g = new Group();
  // Soft PVC: satin, not glassy; a little grime settles in the lower creases (vertex colours).
  const yellow = new MeshPhysicalMaterial({ color: '#ffcd24', roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.45, sheen: 0.3, sheenColor: '#fff0a0', vertexColors: true });
  const tint = (geo: BufferGeometry, y0: number) => {
    const p = geo.attributes.position;
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      let k = 0.72 + 0.28 * Math.min(1, Math.max(0, (y + y0) / 0.6));
      // Grime settled in the crease where the neck meets the back, and in a ring round each wing.
      const ring = ((x + 0.19) / 0.5) ** 2 + ((y - 0.12) / 0.36) ** 2;
      if (y0 < 1) k *= 1 - 0.22 * Math.exp(-((ring - 1) ** 2) * 9) * Math.min(1, Math.abs(z) * 1.2);
      col.set([k, k * 0.96, k * 0.86], i * 3);
    }
    geo.setAttribute('color', new BufferAttribute(col, 3));
    return geo;
  };
  const S = 0.024;
  const body = mesh(tint(duckBody(), 0.56), yellow, 0, 0.56 * 0.82 * S + 0.0001, 0);
  body.scale.setScalar(S);
  g.add(body);
  // Head: a sphere with fuller cheeks, sat forward on the chest.
  const headGeo = new SphereGeometry(1, 32, 24);
  {
    const p = headGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const cheek = Math.max(0, x) * Math.max(0, -y + 0.3) * 0.12;
      p.setXYZ(i, x * 1.02, y * 0.97, z * (1 + cheek));
    }
    headGeo.computeVertexNormals();
  }
  const HR = 0.0165;
  const head = mesh(tint(headGeo, 1.5), yellow, 0.0155, 0.0432, 0);
  head.scale.setScalar(HR);
  g.add(head);
  // Beak: flattened, wide at the base, upper and lower halves with a smiling parting line.
  const orange = new MeshPhysicalMaterial({ color: '#ff7a14', roughness: 0.4, clearcoat: 0.3, clearcoatRoughness: 0.4 });
  for (const s of [1, -1]) {
    const half = new SphereGeometry(1, 20, 10, 0, Math.PI * 2, s > 0 ? 0 : Math.PI / 2, Math.PI / 2);
    const p = half.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      // Long in x, flat in y, the corners of the mouth curling up.
      p.setXYZ(i, x * 1.15 + (x > 0 ? x * 0.4 : 0), y * (s > 0 ? 0.42 : 0.3) + Math.abs(z) * z * z * 0.25, z * 1.05);
    }
    half.computeVertexNormals();
    const b = mesh(half, orange, 0.0155 + HR * 0.82, 0.0412 - (s > 0 ? 0 : 0.0006), 0);
    b.scale.setScalar(0.0082);
    g.add(b);
  }
  // Painted eyes, conformed to the head as tiny curved patches.
  const eyeMat = new MeshPhysicalMaterial({ map: duckEye(), transparent: true, roughness: 0.3, clearcoat: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  for (const s of [-1, 1]) {
    // three's sphere: x = -cos(phi) sin(theta), so phi = PI faces the beak (+x).
    const phiC = Math.PI - s * 0.95;
    const thetaC = Math.PI / 2 - 0.36;
    const eye = new Mesh(new SphereGeometry(HR * 1.025, 10, 10, phiC - 0.24, 0.48, thetaC - 0.3, 0.6), eyeMat);
    eye.position.copy(head.position);
    g.add(eye);
  }
  g.name = 'rubber_duck';
  return g;
}
/** Shared plastics for the tapes and cases (built once, reused by every tape). */
let tapeMats: { shell: MeshPhysicalMaterial; clear: MeshPhysicalMaterial; smoke: MeshPhysicalMaterial; screw: MeshStandardMaterial } | undefined;
function cassetteMats() {
  tapeMats ??= {
    shell: new MeshPhysicalMaterial({ color: '#1b1b1f', roughness: 0.42, clearcoat: 0.25, clearcoatRoughness: 0.5 }),
    clear: new MeshPhysicalMaterial({ color: '#e8eef0', roughness: 0.06, transparent: true, opacity: 0.16, clearcoat: 1, clearcoatRoughness: 0.08, specularIntensity: 0.8, depthWrite: false }),
    smoke: new MeshPhysicalMaterial({ color: '#101014', roughness: 0.08, transparent: true, opacity: 0.3, clearcoat: 1, clearcoatRoughness: 0.1, depthWrite: false }),
    screw: new MeshStandardMaterial({ color: '#a8a8a8', roughness: 0.35, metalness: 1 }),
  };
  return tapeMats;
}

/** The face of a C60: label sticker with a coloured band and a handwritten title, window cut-out left clear. */
function cassetteFace(title: string, colors: [string, string], side: string): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 326;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1b1b1f';
  ctx.fillRect(0, 0, 512, 326);
  // Moulded head-area trapezoid at the bottom, with its openings.
  ctx.fillStyle = '#25252a';
  ctx.beginPath();
  ctx.moveTo(108, 326); ctx.lineTo(128, 262); ctx.lineTo(384, 262); ctx.lineTo(404, 326); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#121215';
  for (const x of [168, 236, 276, 344]) ctx.fillRect(x - 6, 300, 12, 12);
  // Label: cream with a slightly lifted edge shadow and a colour band.
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(30, 26, 456, 222);
  ctx.fillStyle = '#efe7d3';
  ctx.fillRect(26, 22, 456, 222);
  ctx.fillStyle = colors[0];
  ctx.fillRect(26, 22, 456, 46);
  ctx.fillStyle = colors[1];
  ctx.fillRect(26, 68, 456, 10);
  ctx.fillStyle = '#fff8e8';
  ctx.font = 'bold 30px Georgia, serif';
  ctx.fillText(side, 40, 57);
  ctx.font = '600 16px Arial, sans-serif';
  ctx.fillText('C60  •  TYPE I NORMAL', 300, 52);
  // Ruled lines and the handwritten title.
  ctx.strokeStyle = 'rgba(80,90,140,0.35)';
  ctx.lineWidth = 1.5;
  for (const y of [118, 150]) { ctx.beginPath(); ctx.moveTo(44, y); ctx.lineTo(464, y); ctx.stroke(); }
  ctx.fillStyle = '#23245a';
  ctx.font = 'bold 38px "Segoe Print", "Comic Sans MS", cursive';
  ctx.save();
  ctx.translate(52, 112);
  ctx.rotate(-0.025);
  ctx.fillText(title, 0, 0);
  ctx.restore();
  // Grime toward the handled edge.
  const g = ctx.createLinearGradient(0, 22, 0, 244);
  g.addColorStop(0, 'rgba(90,70,40,0)');
  g.addColorStop(1, 'rgba(90,70,40,0.14)');
  ctx.fillStyle = g;
  ctx.fillRect(26, 22, 456, 222);
  // Window: tape packs (unequal, it was stopped mid-side) and the two white hubs seen through smoked plastic.
  ctx.fillStyle = '#060607';
  ctx.fillRect(140, 168, 232, 64);
  ctx.save();
  ctx.beginPath();
  ctx.rect(140, 168, 232, 64);
  ctx.clip();
  const split = 0.3 + ((title.length * 37) % 40) / 100;
  for (const [x, k] of [[196, split], [316, 1 - split]] as const) {
    const r = 30 + 26 * k;
    ctx.fillStyle = '#2c1a10';
    ctx.beginPath(); ctx.arc(x, 200, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(120,80,50,0.25)';
    for (let rr = 26; rr < r; rr += 4) { ctx.beginPath(); ctx.arc(x, 200, rr, 0, Math.PI * 2); ctx.stroke(); }
    ctx.fillStyle = '#ecebe4';
    ctx.beginPath(); ctx.arc(x, 200, 22, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#060607';
    ctx.beginPath(); ctx.arc(x, 200, 13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ecebe4';
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + k;
      ctx.fillRect(x + Math.cos(a) * 11 - 2, 200 + Math.sin(a) * 11 - 2, 4, 4);
    }
  }
  ctx.restore();
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Spine of the J-card insert, seen through the case's hinge edge. */
function jCardSpine(title: string, colors: [string, string]): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 80;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#efe7d3';
  ctx.fillRect(0, 0, 512, 80);
  ctx.fillStyle = colors[0];
  ctx.fillRect(0, 0, 70, 80);
  ctx.fillStyle = colors[1];
  ctx.fillRect(70, 0, 8, 80);
  ctx.fillStyle = '#23245a';
  ctx.font = 'bold 40px "Segoe Print", "Comic Sans MS", cursive';
  ctx.fillText(title, 96, 56);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A compact cassette (100 x 63.5 x 12 mm), lying flat, label up, centred at y = 0. */
function cassette(title: string, colors: [string, string]): Group {
  const g = new Group();
  const M = cassetteMats();
  const W = 0.1, D = 0.0635, T = 0.012;
  const shell = new Mesh(new RoundedBoxGeometry(W, T, D, 2, 0.0012), M.shell);
  shell.castShadow = shell.receiveShadow = true;
  g.add(shell);
  const face = new Mesh(new PlaneGeometry(W - 0.0016, D - 0.0016), new MeshStandardMaterial({ map: cassetteFace(title, colors, 'A'), roughness: 0.6 }));
  face.rotation.x = -Math.PI / 2;
  face.position.y = T / 2 + 0.00015;
  g.add(face);
  // Window: smoked plastic over the painted hubs and tape packs.
  const winW = (W - 0.0016) * (232 / 512);
  const winD = (D - 0.0016) * (64 / 326);
  const winZ = -(D - 0.0016) / 2 + (D - 0.0016) * (200 / 326);
  const win = new Mesh(new PlaneGeometry(winW, winD), M.smoke);
  win.rotation.x = -Math.PI / 2;
  win.position.set(0, T / 2 + 0.0003, winZ);
  g.add(win);
  for (const [sx, sz] of [[-0.045, -0.027], [0.045, -0.027], [-0.045, 0.027], [0.045, 0.027], [0, 0.026]]) {
    const s = new Mesh(new CylinderGeometry(0.0013, 0.0013, 0.0004, 10), M.screw);
    s.position.set(sx, T / 2 + 0.0002, sz);
    g.add(s);
  }
  return g;
}

/** A Norelco case with its J-card and tape inside, hinge spine facing +z. */
function cassetteCase(title: string, colors: [string, string]): Group {
  const g = new Group();
  const M = cassetteMats();
  const W = 0.109, D = 0.069, T = 0.017;
  const tape = cassette(title, colors);
  tape.scale.setScalar(0.97);
  tape.position.set(0, 0.0072, -0.002);
  tape.rotation.y = Math.PI;
  g.add(tape);
  // J-card: printed spine just inside the hinge, the cover folded over the top under the lid.
  const card = new MeshStandardMaterial({ map: jCardSpine(title, colors), roughness: 0.75 });
  const spine = new Mesh(new PlaneGeometry(W - 0.004, T - 0.0026), card);
  spine.position.set(0, T / 2, D / 2 - 0.0012);
  const cover = new Mesh(new PlaneGeometry(W - 0.004, D - 0.004), new MeshStandardMaterial({ color: colors[0], roughness: 0.75 }));
  cover.rotation.x = -Math.PI / 2;
  cover.position.set(0, T - 0.0011, 0.0005);
  const coverTitle = new Mesh(new PlaneGeometry(W * 0.8, D * 0.16), card);
  coverTitle.rotation.x = -Math.PI / 2;
  coverTitle.position.set(0, T - 0.001, -D * 0.22);
  g.add(spine, cover, coverTitle);
  const box = new Mesh(new RoundedBoxGeometry(W, T, D, 2, 0.0012), M.clear);
  box.position.y = T / 2;
  box.renderOrder = 2;
  g.add(box);
  for (const x of [-W / 2 + 0.006, W / 2 - 0.006]) {
    const k = new Mesh(new CylinderGeometry(0.0022, 0.0022, 0.008, 10).rotateZ(Math.PI / 2), M.clear);
    k.position.set(x, T - 0.002, D / 2 - 0.001);
    g.add(k);
  }
  // Invisible shadow caster for the see-through case.
  const occ = new Mesh(new BoxGeometry(W - 0.004, T - 0.002, D - 0.004), new MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  occ.position.y = T / 2;
  occ.castShadow = true;
  g.add(occ);
  return g;
}

export function cassettes(): Group {
  const g = new Group();
  const labels: [string, [string, string]][] = [['raid mix', ['#a8202a', '#e0b040']], ['synth nights', ['#5a2f9a', '#43c0ff']], ['sunday 86', ['#2a7a52', '#f2c84a']]];
  // Two cases stacked a little askew; the third tape is out of its case, lying on top.
  const T = 0.017;
  labels.slice(0, 2).forEach(([title, colors], i) => {
    const c = cassetteCase(title, colors);
    c.position.set(i * 0.003, i * T, i * -0.002);
    c.rotation.y = (i - 0.5) * 0.09;
    g.add(c);
  });
  const [title, colors] = labels[2];
  const loose = cassette(title, colors);
  loose.position.set(-0.006, 2 * T + 0.006, 0.004);
  loose.rotation.y = 0.16;
  g.add(loose);
  // Labels, J-cards and screws take shadows from the tape above them and from the neighbours.
  g.traverse((o) => { if ((o as Mesh).isMesh && !((o as Mesh).material as Material).transparent) o.receiveShadow = true; });
  g.name = 'cassettes';
  return g;
}

import { batchStatic } from '../render/staticBatch';
import { flameGeometry } from './flame';
import { glowBlend, glowShell } from '../render/glow';
import { headphonesOnStand, mouse } from './peripherals'; export { headphonesOnStand, mouse };

/**
 * Celtic cloth draped over a CRT's top-left corner. Built in the CRT's local space
 * (origin bottom-centre of the front face) so it can be parented to that CRT.
 */
export function crtCloth(screenW: number): Mesh {
  const { caseW, caseH } = crtDims(screenW);
  const shellD = caseW * 0.3;
  const size = 0.26;
  const n = 40;
  const geo = new PlaneGeometry(size, size, n, n);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  // Mostly on top and over the left side; only a small lip hangs over the front.
  const cx = -caseW / 2 + 0.035;
  const cz = -shellD * 0.95;
  const x0 = -caseW / 2;
  const x1 = caseW / 2;
  const z0 = -shellD;
  const z1 = 0;
  for (let i = 0; i < p.count; i++) {
    // Rotate the cloth a little on the top so it reads as tossed on.
    const lx = p.getX(i);
    const lz = p.getZ(i);
    const a = 0.35;
    const x = cx + lx * Math.cos(a) - lz * Math.sin(a);
    const z = cz + lx * Math.sin(a) + lz * Math.cos(a);
    const qx = Math.min(x1, Math.max(x0, x));
    const qz = Math.min(z1, Math.max(z0, z));
    const dx = x - qx;
    const dz = z - qz;
    const out = Math.hypot(dx, dz);
    if (out < 1e-6) {
      p.setXYZ(i, x, caseH + 0.002 + Math.sin(x * 60) * 0.0015, z);
    } else {
      // Hang over the edge: fall straight down by the overhang, with folds.
      const nx = dx / out;
      const nz = dz / out;
      const fold = Math.sin((x + z) * 55) * 0.006 * Math.min(1, out / 0.04);
      const drop = Math.min(out, caseH - 0.02);
      p.setXYZ(i, qx + nx * (0.004 + fold) + nz * fold * 0.5, caseH - drop, qz + nz * (0.004 + fold) - nx * fold * 0.5);
    }
  }
  geo.computeVertexNormals();
  const m = new Mesh(geo, new MeshStandardMaterial({ map: tex(clothUrl), roughness: 0.85, side: DoubleSide }));
  m.castShadow = true;
  m.receiveShadow = true;
  m.name = 'crt_cloth';
  return m;
}

// ---------------------------------------------------------------------------

export interface SetDressing {
  group: Group;
  update(t: number): void;
  /** Clickable things: objects + handler. */
  clickables: { objects: Object3D[]; onClick(now: number): void }[];
  /** Hook for Monitors.dress: drapes the cloth over the top-left CRT. */
  dressCrt(build: CrtBuild, slot: Slot, index: number): void;
}

/** Places all the Phase 3 set dressing around the desk, shelves and window. */
export function buildSetDressing(fx: FloatText): SetDressing {
  const group = new Group();
  group.name = 'set_dressing';
  const deskY = ROOM.deskTop;
  const v = (x: number, y: number, z: number) => new Vector3(x, y, z);

  // Ivy draped over the brass curtain rod (it rests on the rod; strands fall in front of the drapes).
  const win = ROOM.window;
  const rodY = win.y1 + 0.15 + 0.016;
  const zr = ROOM.wallZ + 0.12;
  group.add(realIvy([
    [v(-1.9, rodY, zr), v(-1.6, rodY + 0.004, zr + 0.01), v(-1.3, rodY - 0.002, zr), v(-1.0, rodY + 0.003, zr + 0.01), v(-0.7, rodY, zr), v(-0.42, rodY + 0.002, zr + 0.01), v(-0.18, rodY, zr)],
  ], 46, { strands: 6, maxLen: 0.42, full: true }));

  // A garland strung between the cup hooks under the crown, sagging like the string lights.
  const hookY = ROOM.height - 0.215;
  const hz = ROOM.wallZ + 0.04;
  const swag = (x0: number, x1: number, sag: number) => {
    const pts: Vector3[] = [];
    for (let i = 0; i <= 6; i++) {
      const k = i / 6;
      pts.push(v(x0 + (x1 - x0) * k, hookY - sag * 4 * k * (1 - k), hz + 0.03 * 4 * k * (1 - k)));
    }
    return pts;
  };
  // Fewer, shorter tails: long single strands hanging off the crown read as strings, not ivy.
  group.add(realIvy([swag(win.x1 + 0.38, 0.62, 0.09), swag(0.62, 1.32, 0.09)], 44, { strands: 3.5, maxLen: 0.2, full: true }));

  // Wall art: the oni poster taped beside the painting, two prints leaning on the low shelf.
  // Flat on the damask between the knight's gilt frame (right edge 0.71) and the bay moulding (from 0.912).
  const oni = tapedPoster(oniUrl, 0.152, 0.203, '鬼 ONI');
  oni.position.set(0.806, 1.79, ROOM.wallZ + 0.002);
  // The big poster under the pink neon tube, and more taped up around it.
  // Hung from the walnut picture rail (2.56 m) on brass hooks and cords.
  // The centrepiece: 1.3x, centred over the big CRT with its top at the gallery line (2.25 m, the top of the
  // landscape hero frame); the helmet on the tube sits in front of its lower edge, as in the references.
  const bigS = 1.3;
  const bigY = 2.25 - (0.315 / 2 + 0.035 + 0.048) * bigS;
  const big = framedArt(vampiresUrl, 0.42 * bigS, 0.315 * bigS, { style: 'walnut', mat: 0.035 * bigS, moulding: 0.048 * bigS, hangFrom: 2.56 - bigY });
  big.position.set(0, bigY, ROOM.wallZ + 0.03);
  big.rotation.z = 0;
  group.add(big);
  // Beside the knight painting on the same top line, clear of the fluted pilaster (x 0.985); its own rail cords.
  const lichS = 0.85;
  const lichY = 2.25 - (0.135 + 0.028 + 0.022) * lichS;
  const lich = framedArt(lichUrl, 0.19 * lichS, 0.27 * lichS, { style: 'black', mat: 0.028 * lichS, moulding: 0.022 * lichS, crop: [0.53, 1, 0.235, 0], hangFrom: 2.56 - lichY });
  // Pushed out by the bay moulding's depth: its right side hangs across that stile and rests on it.
  lich.position.set(0.858, lichY, ROOM.wallZ + 0.03 + 0.026);
  group.add(lich);

  oni.rotation.z = -0.03;
  group.add(oni);
  const f1 = leaningFrame(knightCafeUrl, 0.26, 0.2);
  f1.position.set(1.24, ROOM.shelfLow + 0.001, ROOM.wallZ + 0.07);
  f1.rotation.y = -0.08;
  group.add(f1);
  const f2 = leaningFrame(redEyeUrl, 0.2, 0.15, '#2a1418');
  f2.position.set(1.5, ROOM.shelfLow + 0.001, ROOM.wallZ + 0.1);
  f2.rotation.y = -0.2;
  group.add(f2);

  placeCrtTopProps(group);
  const books = bookStack();
  books.position.set(-1.3, deskY, 0.42);
  books.rotation.y = 0.35;
  books.scale.setScalar(0.9);
  group.add(books);

  const chair = chairWithBlanket();
  // Foreground framing: turned toward the desk, its top roll kept under the sight line to the D20, clock and headphones.
  chair.position.set(0.38, 0.38, 1.8);
  chair.rotation.y = 0.3;
  group.add(chair);

  const ship = longship();
  ship.position.set(1.3, ROOM.shelfHigh, ROOM.wallZ + 0.16);
  ship.rotation.y = 0.35;
  group.add(ship);

  const globe = snowGlobe();
  globe.group.position.set(1.52, ROOM.shelfHigh, ROOM.wallZ + 0.17);
  group.add(globe.group);
  group.add(buildShelfDressing());

  const lamp = lantern();
  lamp.group.position.set(1.28, deskY, -0.26);
  lamp.group.rotation.y = 0.3;
  group.add(lamp.group);

  const book = sketchbook();
  book.position.set(-0.43, deskY + 0.001, 0.418); // left of the keyboard, in front of the mug
  book.rotation.y = 0.03;
  group.add(book);

  const cat = luckyCat(fx);
  // The waving paw is tiny and never still: as a shadow caster it forced every shadow map to re-render
  // each frame. The cat's contact shadow grounds it.
  cat.paw.traverse((o) => { o.castShadow = false; });
  cat.group.position.set(-1.03, deskY, 0.36);
  cat.group.rotation.y = 0.45;
  group.add(cat.group);


  const gob = goblin();
  book.updateMatrixWorld();
  gob.position.copy(book.localToWorld(new Vector3(NOTEBOOK_STAND.x, NOTEBOOK_STAND.y, NOTEBOOK_STAND.z)));
  gob.scale.setScalar(1.6);
  gob.rotation.y = 0.5;
  group.add(gob);

  const duck = rubberDuck();
  duck.position.set(0.49, deskY, 0.105); // just off the pad's back corner
  duck.rotation.y = -2.2;
  group.add(duck);

  const tapes = cassettes();
  tapes.position.set(0.7, deskY, 0.27);
  tapes.rotation.y = 0.25;
  group.add(tapes);

  const m = mouse();
  m.position.set(0.36, deskY + 0.0032, 0.3); // on the 3 mm desk pad
  m.rotation.y = 0.1;
  // A lower, narrower shell: the full-size gaming mouse dwarfed the 65% keyboard.
  m.scale.set(0.8, 0.68, 0.84);
  group.add(m);

  const phones = headphonesOnStand();
  phones.position.set(1.12, deskY, 0.16);
  phones.rotation.y = -0.6;
  group.add(phones);

  return {
    group,
    update(t) {
      lamp.update(t);
      globe.update(t);
      cat.update(t);
    },
    clickables: [{ objects: [cat.group], onClick: (now) => cat.click(now) }],
    dressCrt(build, _slot, index) {
      if (index === 1) build.group.add(crtCloth(_slot.screenW));
    },
  };
}

// ---------------------------------------------------------------------------
// Little things on top of the CRT wall

import { hornGeo, knightFigure, vikingHelmet } from './crtTop'; export { hornGeo, knightFigure, vikingHelmet };

/** A stack of VHS tapes with handwritten labels. */
export function vhsStack(): Group {
  const g = new Group();
  const titles = ['SYNTH NIGHTS', 'RAID VODs', 'D&D S3', 'ANIME 1994'];
  titles.forEach((t, i) => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 40;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#141416';
    ctx.fillRect(0, 0, 256, 40);
    ctx.fillStyle = '#efe8d6';
    ctx.fillRect(20, 6, 200, 28);
    ctx.fillStyle = '#26245e';
    ctx.font = 'bold 22px "Segoe Print", "Comic Sans MS", cursive';
    ctx.fillText(t, 28, 28);
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    const side = new MeshPhysicalMaterial({ color: '#141416', roughness: 0.3, clearcoat: 0.6 });
    const label = new MeshStandardMaterial({ map: tex, roughness: 0.6 });
    const box = new Mesh(new BoxGeometry(0.188, 0.025, 0.104), [side, side, side, side, label, side]);
    box.position.set((i % 2 ? 0.006 : -0.004), 0.0125 + i * 0.025, (i % 3) * 0.004);
    box.rotation.y = (i - 1.5) * 0.06;
    box.castShadow = true;
    box.receiveShadow = true;
    g.add(box);
  });
  g.name = 'vhs_stack';
  return g;
}

/** Greyscale leather: mottled hide, pore grain and lighter scuffs (tinted per book by the material colour). */
let leatherTex: CanvasTexture | undefined;
function leatherTexture(): CanvasTexture {
  if (leatherTex) return leatherTex;
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgb(200,200,200)';
  ctx.fillRect(0, 0, S, S);
  const r = rng(77);
  for (let i = 0; i < 260; i++) {
    const x = r() * S, y = r() * S, rad = 4 + r() * 22;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    const l = r() > 0.55 ? 255 : 120;
    g.addColorStop(0, `rgba(${l},${l},${l},0.18)`);
    g.addColorStop(1, `rgba(${l},${l},${l},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  for (let i = 0; i < 5000; i++) {
    ctx.fillStyle = `rgba(${r() > 0.5 ? '255,255,255' : '40,40,40'},${0.06 + r() * 0.08})`;
    ctx.fillRect(r() * S, r() * S, 1, 1);
  }
  // Scuffs: short pale strokes where the leather has rubbed.
  for (let i = 0; i < 40; i++) {
    ctx.strokeStyle = `rgba(255,250,240,${0.12 + r() * 0.15})`;
    ctx.lineWidth = 0.6 + r() * 1.4;
    const x = r() * S, y = r() * S, a = r() * Math.PI;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * (4 + r() * 14), y + Math.sin(a) * (4 + r() * 14));
    ctx.stroke();
  }
  leatherTex = new CanvasTexture(c);
  leatherTex.colorSpace = SRGBColorSpace;
  leatherTex.wrapS = leatherTex.wrapT = RepeatWrapping;
  leatherTex.repeat.set(2, 2);
  return leatherTex;
}

/** Page block edges: fine sheet lines, foxed toward the corners. */
function pageBlockTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#d9cba8';
  ctx.fillRect(0, 0, 64, 256);
  const r = rng(13);
  for (let y = 0; y < 256; y += 2) {
    ctx.fillStyle = `rgba(${r() > 0.8 ? '250,240,215' : '110,85,50'},${0.08 + r() * 0.14})`;
    ctx.fillRect(0, y, 64, 1);
  }
  const g = ctx.createLinearGradient(0, 0, 64, 0);
  g.addColorStop(0, 'rgba(120,80,30,0.3)');
  g.addColorStop(0.2, 'rgba(120,80,30,0)');
  g.addColorStop(0.8, 'rgba(120,80,30,0)');
  g.addColorStop(1, 'rgba(120,80,30,0.3)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 256);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/**
 * Three old leather-bound books lying in a stack, spines toward the room: boards overhanging the page block,
 * rounded spines with raised bands and gilt fillets either side, foxed page edges.
 */
export function bookStack(): Group {
  const g = new Group();
  const lt = leatherTexture();
  const pages = new MeshStandardMaterial({ map: pageBlockTexture(), roughness: 0.9 });
  const gilt = new MeshPhysicalMaterial({ color: '#d9a948', metalness: 1, roughness: 0.38 });
  const books: { L: number; D: number; h: number; color: string }[] = [
    { L: 0.25, D: 0.18, h: 0.05, color: '#6a2a1c' },
    { L: 0.23, D: 0.165, h: 0.042, color: '#2e4030' },
    { L: 0.205, D: 0.15, h: 0.036, color: '#4a3020' },
  ];
  let y = 0;
  books.forEach(({ L, D, h, color }, i) => {
    const leather = new MeshPhysicalMaterial({
      color, map: lt, bumpMap: lt, bumpScale: 0.6, roughness: 0.58, clearcoat: 0.18, clearcoatRoughness: 0.5, sheen: 0.25, sheenColor: '#c8a080',
    });
    const b = new Group();
    const ct = 0.0035; // board thickness
    const ov = 0.004; // board overhang
    const sp = 0.006; // spine depth beyond the boards
    for (const s of [-1, 1]) {
      const board = mesh(new RoundedBoxGeometry(L, ct, D, 2, 0.0012), leather, 0, h / 2 + s * (h / 2 - ct / 2), 0);
      b.add(board);
    }
    const block = mesh(new BoxGeometry(L - 2 * ov, h - 2 * ct + 0.0004, D - ov - 0.002), pages, 0, h / 2, -ov / 2 - 0.001);
    b.add(block);
    // Rounded spine: a shallow half-cylinder along x on the +z side.
    const spineGeo = (rad: number, len: number) => {
      const geo = new CylinderGeometry(rad, rad, len, 20, 1, true, -Math.PI / 2, Math.PI);
      geo.rotateZ(Math.PI / 2); // axis along x, the half-round bulging toward +z
      geo.scale(1, 1, sp / rad);
      return geo;
    };
    const spine = mesh(spineGeo(h / 2, L), leather, 0, h / 2, D / 2 - 0.0005);
    b.add(spine);
    for (const fx of [-0.32, -0.1, 0.12, 0.34]) {
      const x = fx * L;
      b.add(mesh(spineGeo(h / 2 + 0.0012, 0.005), leather, x, h / 2, D / 2 - 0.0005));
      for (const dx of [-0.0045, 0.0045]) b.add(mesh(spineGeo(h / 2 + 0.0006, 0.0011), gilt, x + dx, h / 2, D / 2 - 0.0004, false));
    }
    // Gilt title panel between the first two bands.
    b.add(mesh(spineGeo(h / 2 + 0.0003, 0.03), gilt, -0.21 * L, h / 2, D / 2 - 0.0003, false));
    b.position.set(i % 2 ? 0.01 : -0.006, y, i * 0.004);
    b.rotation.y = [0.0, -0.09, 0.07][i];
    g.add(b);
    y += h;
  });
  const shadow = blob(0.32, 0.26, 0.55);
  shadow.position.y = 0.0015;
  g.add(shadow);
  g.name = 'book_stack';
  return g;
}

/** Places the CRT-top props on the wall's top row. */
export function placeCrtTopProps(group: Group): void {
  const topOf = (i: number) => {
    const s = heroSlot(i);
    const d = crtDims(s.screenW, s.model);
    return { x: s.x, y: s.y + d.caseH, z: s.z - d.depth * 0.42, rotY: s.rotY };
  };
  const c = topOf(0);
  const helmet = vikingHelmet();
  // On the flat front shell, just behind the front edge: the camera sits below the monitor top, so on the
  // sloping rear housing only the horns showed, floating. Turned three-quarters so one horn comes forward.
  helmet.position.set(c.x + 0.06, c.y, heroSlot(0).z - 0.088);
  helmet.rotation.y = 0.62;
  group.add(helmet);
  const r = topOf(2);
  const knight = knightFigure();
  knight.position.set(r.x + 0.08, r.y, r.z + 0.02);
  knight.rotation.y = -0.5;
  knight.scale.setScalar(1.3);
  group.add(knight);
  // CD-era game cases: a little stack of jewel cases lying spines-out on the left CRT, and on the
  // right one a keep case leaning face-out against the wall with a jewel case propped against it.
  const l = topOf(1);
  const stack = new Group();
  [GAMES.crowns, GAMES.marigold, BURNED_CD].forEach((spec, i) => {
    const c = jewelCase(spec);
    c.rotation.x = -Math.PI / 2; // front up, spine on -x
    c.position.set(0, JEWEL_CASE.d / 2, JEWEL_CASE.h / 2);
    const slot = new Group();
    slot.add(c);
    slot.position.set([-0.004, 0.006, -0.002][i], i * JEWEL_CASE.d, [0, -0.004, 0.003][i]);
    slot.rotation.y = Math.PI / 2 + [0.03, -0.05, 0.11][i]; // spine towards the room
    stack.add(slot);
  });
  stack.position.set(l.x - 0.02, l.y, l.z + 0.075);
  stack.rotation.y = 0.1;
  group.add(stack);
  const keep = keepCase(GAMES.neonVice);
  keep.position.set(r.x - 0.075, r.y, r.z - 0.045);
  keep.rotation.set(-0.2, -0.1, 0);
  group.add(keep);
  const jewel = jewelCase(GAMES.impLord);
  jewel.position.set(r.x - 0.04, r.y, r.z - 0.005);
  jewel.rotation.set(-0.3, -0.18, 0, 'YXZ');
  group.add(jewel);
}
