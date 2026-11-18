import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, CatmullRomCurve3, Color, ConeGeometry,
  CylinderGeometry, DoubleSide, ExtrudeGeometry, Group, InstancedMesh, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  MeshStandardMaterial, Object3D, PlaneGeometry, PointLight, Points, PointsMaterial, RepeatWrapping, SRGBColorSpace,
  Shape, SphereGeometry, TextureLoader, TorusGeometry, TubeGeometry, Vector3, type Material,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import clothUrl from '../../assets/textures/cloth.jpg';
import knitUrl from '../../assets/textures/knit.jpg';
import sketchUrl from '../../assets/textures/sketchbook.jpg';
import { crtDims, type Slot } from '../scene/layout';
import { ROOM } from '../scene/room';
import type { CrtBuild } from '../scene/crt';
import type { FloatText } from './floatText';
import { realIvy } from './plants';
import { BURNED_CD, GAMES, JEWEL_CASE, jewelCase, keepCase } from './gameBoxes';
import { tuftedLeatherBack } from './companions';
import { framedArt, leaningFrame, tapedPoster } from './wallArt';
import oniUrl from '../../assets/art/oni.jpg';
import vampiresUrl from '../../assets/channels/vampires.jpg';
import redEyeUrl from '../../assets/channels/red-eye.jpg';
import lichUrl from '../../assets/channels/lich.jpg';
import knightCafeUrl from '../../assets/channels/knight.jpg';
import { heroSlot } from '../scene/layout';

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

export function chairWithBlanket(): Group {
  const g = new Group();
  const w = 0.6;
  const h = 0.66;
  const d = 0.12;
  const back = tuftedLeatherBack(w, h, d);
  g.add(back.group);
  // Rolled arm sweeping forward on the near side.
  const arm = new Mesh(new CapsuleGeometry(0.05, 0.36, 8, 20).rotateX(Math.PI / 2), back.leather);
  arm.position.set(-w / 2 - 0.01, h * 0.5, -0.16);
  arm.castShadow = true;
  g.add(arm);
  const armFace = new Mesh(new CylinderGeometry(0.052, 0.052, 0.012, 24).rotateX(Math.PI / 2), new MeshPhysicalMaterial({ color: '#2a160e', roughness: 0.5, clearcoat: 0.6 }));
  armFace.position.set(-w / 2 - 0.01, h * 0.5, 0.04);
  g.add(armFace);

  // Blanket draped over the top: a strip following the chair's profile, with ripples.
  const knit = tex(knitUrl, 1);
  const bw = 0.4;
  const frontDrop = 0.24;
  const backDrop = 0.3;
  const R = d / 2 + 0.016;
  const arc = Math.PI * R;
  const L = frontDrop + arc + backDrop;
  const nx = 24;
  const ns = 40;
  const geo = new PlaneGeometry(bw, L, nx, ns);
  const p = geo.attributes.position;
  const r = rng(5);
  const phases = Array.from({ length: 4 }, () => r() * 6);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const s = L / 2 - p.getY(i); // 0 at the front bottom edge → L at the back bottom edge
    let y: number;
    let z: number;
    if (s < frontDrop) {
      y = h - frontDrop + s;
      z = R;
    } else if (s < frontDrop + arc) {
      const a = ((s - frontDrop) / arc) * Math.PI;
      y = h + Math.sin(a) * R * 0.9;
      z = Math.cos(a) * R;
    } else {
      y = h - (s - frontDrop - arc);
      z = -R;
    }
    const hang = Math.max(0, h - y) / 0.3; // more ripple further from the top
    const ripple = Math.sin(x * 38 + phases[0]) * 0.008 + Math.sin(x * 17 + s * 9 + phases[1]) * 0.006;
    z += Math.sign(z || 1) * ripple * hang;
    const flare = 1 + hang * 0.12;
    const zCurve = -((x / (w / 2)) ** 2) * 0.06;
    p.setXYZ(i, x * flare, y, z + zCurve);
  }
  geo.computeVertexNormals();
  const blanketMat = new MeshStandardMaterial({ map: knit, roughness: 0.95, side: DoubleSide });
  const blanket = mesh(geo, blanketMat, 0.08, 0, 0.02);
  blanket.rotation.y = 0.05;
  g.add(blanket);
  g.name = 'chair';
  return g;
}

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
  const glass = new Mesh(new BoxGeometry(s - 0.008, 0.125, s - 0.008), new MeshPhysicalMaterial({ color: '#ffd9a0', roughness: 0.1, transparent: true, opacity: 0.18, depthWrite: false }));
  glass.position.y = 0.077;
  g.add(glass);
  g.add(mesh(new CylinderGeometry(0.012, 0.012, 0.045, 16), new MeshStandardMaterial({ color: '#f2e6cc', roughness: 0.7 }), 0, 0.035, 0));
  const flameMat = new MeshBasicMaterial({ color: new Color('#ffb04a').multiplyScalar(5), toneMapped: false });
  const flame = new Mesh(new SphereGeometry(0.008, 12, 8), flameMat);
  flame.scale.set(1, 1.8, 1);
  flame.position.y = 0.072;
  g.add(flame);
  const light = new PointLight('#ff9a40', 0.5, 1.4, 2);
  light.position.y = 0.09;
  g.add(light);
  g.name = 'lantern';
  return {
    group: g,
    update(t) {
      const f = 0.82 + 0.12 * Math.sin(t * 13) + 0.06 * Math.sin(t * 31 + 1.3) + (Math.random() - 0.5) * 0.06;
      light.intensity = 0.5 * f;
      flame.scale.set(1, 1.8 * f, 1);
      flameMat.color.setRGB(1, 0.69, 0.29).multiplyScalar(5 * f);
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
    new MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.02, clearcoat: 1, transparent: true, opacity: 0.16, depthWrite: false, envMapIntensity: 2 }),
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

export function sketchbook(): Group {
  const g = new Group();
  const w = 0.27;
  const d = 0.18;
  g.add(mesh(new BoxGeometry(w, 0.01, d), new MeshStandardMaterial({ color: '#3a2a20', roughness: 0.7 }), 0, 0.005, 0));
  const page = mesh(new PlaneGeometry(w - 0.006, d - 0.006), new MeshStandardMaterial({ map: tex(sketchUrl), roughness: 0.9 }), 0, 0.0105, 0, false);
  page.rotation.x = -Math.PI / 2;
  g.add(page);
  // Spiral binding
  const wire = new MeshStandardMaterial({ color: '#b8b8c0', metalness: 1, roughness: 0.3 });
  for (let i = 0; i < 14; i++) {
    const ring = mesh(new TorusGeometry(0.006, 0.0012, 6, 12), wire, 0, 0.011, -d / 2 + 0.01 + i * ((d - 0.02) / 13), false);
    ring.rotation.y = Math.PI / 2;
    g.add(ring);
  }
  // Pencil
  const pencil = new Group();
  const body = mesh(new CylinderGeometry(0.0035, 0.0035, 0.15, 6), new MeshStandardMaterial({ color: '#e8b830', roughness: 0.5 }));
  body.rotation.z = Math.PI / 2;
  const tip = mesh(new ConeGeometry(0.0035, 0.014, 6), new MeshStandardMaterial({ color: '#e8d0a8', roughness: 0.7 }), 0.082, 0, 0);
  tip.rotation.z = -Math.PI / 2;
  pencil.add(body, tip);
  pencil.position.set(0.02, 0.016, d / 2 + 0.012);
  pencil.rotation.y = 0.25;
  g.add(pencil);
  g.name = 'sketchbook';
  return g;
}

/** Maneki-neko that waves; click for a burst of luck. */
export function luckyCat(fx: FloatText): { group: Group; paw: Group; click(now: number): void; update(t: number): void } {
  const g = new Group();
  const white = new MeshPhysicalMaterial({ color: '#f6f2ea', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 });
  const red = new MeshPhysicalMaterial({ color: '#c8202a', roughness: 0.3, clearcoat: 1 });
  const gold = new MeshPhysicalMaterial({ color: '#e0b040', metalness: 1, roughness: 0.25 });
  const black = new MeshStandardMaterial({ color: '#111', roughness: 0.3 });
  const pink = new MeshStandardMaterial({ color: '#f29aa0', roughness: 0.5 });
  g.add(mesh(new RoundedBoxGeometry(0.075, 0.012, 0.06, 3, 0.005), red, 0, 0.006, 0));
  const body = mesh(new SphereGeometry(0.03, 24, 16), white, 0, 0.042, 0);
  body.scale.set(1, 1.15, 0.9);
  g.add(body);
  g.add(mesh(new SphereGeometry(0.027, 24, 16), white, 0, 0.088, 0.004));
  for (const s of [-1, 1]) {
    const ear = mesh(new ConeGeometry(0.009, 0.016, 12), white, s * 0.016, 0.112, 0.002);
    ear.rotation.z = -s * 0.35;
    g.add(ear);
    g.add(mesh(new ConeGeometry(0.005, 0.009, 10), pink, s * 0.016, 0.111, 0.006, false).rotateZ(-s * 0.35));
    const eye = mesh(new CapsuleGeometry(0.002, 0.005, 4, 8), black, s * 0.01, 0.092, 0.027, false);
    eye.rotation.z = Math.PI / 2;
    g.add(eye);
    g.add(mesh(new BoxGeometry(0.012, 0.0008, 0.001), black, s * 0.02, 0.083, 0.027, false).rotateZ(s * 0.15));
  }
  g.add(mesh(new SphereGeometry(0.0025, 8, 6), pink, 0, 0.085, 0.03, false));
  g.add(mesh(new TorusGeometry(0.02, 0.003, 8, 24), red, 0, 0.068, 0.004).rotateX(Math.PI / 2 - 0.2));
  g.add(mesh(new SphereGeometry(0.005, 12, 8), gold, 0, 0.062, 0.024));
  // Coin held in the lower paw
  const coin = mesh(new CylinderGeometry(0.013, 0.013, 0.003, 20), gold, -0.012, 0.042, 0.03);
  coin.rotation.x = Math.PI / 2 - 0.2;
  g.add(coin);
  // Waving paw on a pivot at the shoulder
  const paw = new Group();
  paw.position.set(0.024, 0.07, 0.006);
  const arm = mesh(new CapsuleGeometry(0.008, 0.026, 6, 12), white, 0, 0.016, 0);
  paw.add(arm);
  paw.add(mesh(new SphereGeometry(0.004, 8, 6), pink, 0, 0.03, 0.007, false));
  g.add(paw);
  g.name = 'lucky_cat';
  let fastUntil = 0;
  return {
    group: g,
    paw,
    click(now) {
      fastUntil = now + 2.2;
      fx.spawn('lucky!', g.localToWorld(new Vector3(0, 0.15, 0)), { color: '#ffd76a', now, size: 0.04 });
    },
    update(t) {
      const fast = t < fastUntil;
      paw.rotation.z = -0.25 + Math.sin(t * (fast ? 14 : 3)) * (fast ? 0.55 : 0.35);
    },
  };
}

/** A painted goblin miniature on a flocked base: hunched, big ears, spear and a little shield. */
export function goblin(): Group {
  const g = new Group();
  const skin = new MeshPhysicalMaterial({ color: '#6a9a3a', roughness: 0.45, clearcoat: 0.2 });
  const cloth = new MeshStandardMaterial({ color: '#6a4026', roughness: 0.85 });
  const leather = new MeshStandardMaterial({ color: '#3a2416', roughness: 0.6 });
  const steel = new MeshStandardMaterial({ color: '#aab0b8', metalness: 0.9, roughness: 0.3 });
  // Base: black rim with static-grass flock and a pebble.
  g.add(mesh(new CylinderGeometry(0.0165, 0.0175, 0.004, 24), new MeshPhysicalMaterial({ color: '#1a1816', roughness: 0.3, clearcoat: 0.6 }), 0, 0.002, 0));
  g.add(mesh(new CylinderGeometry(0.0155, 0.0155, 0.0012, 24), new MeshStandardMaterial({ color: '#5a6a2a', roughness: 1 }), 0, 0.0045, 0, false));
  g.add(mesh(new SphereGeometry(0.003, 8, 6), new MeshStandardMaterial({ color: '#7a7470', roughness: 0.9 }), -0.009, 0.005, 0.006, false));
  // Bandy legs, loincloth, hunched torso, belt.
  for (const sd of [-1, 1]) {
    const leg = mesh(new CapsuleGeometry(0.0028, 0.011, 4, 8), skin, sd * 0.0045, 0.012, 0);
    leg.rotation.z = sd * 0.25;
    g.add(leg, mesh(new SphereGeometry(0.0034, 8, 6), skin, sd * 0.006, 0.0058, 0.002, false));
  }
  g.add(mesh(new CylinderGeometry(0.0072, 0.0085, 0.008, 12), cloth, 0, 0.02, 0));
  const torso = mesh(new CapsuleGeometry(0.0068, 0.009, 6, 12), skin, 0, 0.03, 0.002);
  torso.rotation.x = 0.35;
  g.add(torso, mesh(new TorusGeometry(0.0074, 0.0013, 6, 16).rotateX(Math.PI / 2), leather, 0, 0.0245, 0.0005, false));
  // Head: big skull, long nose, wide ears, yellow eyes, little fangs.
  const head = new Group();
  head.add(mesh(new SphereGeometry(0.0082, 16, 12), skin, 0, 0, 0));
  const nose = mesh(new ConeGeometry(0.0024, 0.009, 8), skin, 0, -0.0015, 0.0085, false);
  nose.rotation.x = Math.PI / 2 + 0.3;
  head.add(nose);
  for (const sd of [-1, 1]) {
    const ear = mesh(new ConeGeometry(0.0034, 0.017, 8), skin, sd * 0.0125, 0.002, -0.001, false);
    ear.rotation.z = sd * 1.25;
    ear.scale.z = 0.4;
    head.add(ear);
    head.add(mesh(new SphereGeometry(0.0016, 8, 6), new MeshBasicMaterial({ color: new Color('#ffd23a').multiplyScalar(1.4), toneMapped: false }), sd * 0.0034, 0.0018, 0.0072, false));
    head.add(mesh(new ConeGeometry(0.0007, 0.002, 4), new MeshStandardMaterial({ color: '#eee6cc' }), sd * 0.002, -0.005, 0.0068, false));
  }
  head.position.set(0, 0.043, 0.005);
  head.rotation.x = 0.15;
  g.add(head);
  // Arms: spear in the right hand, round shield on the left.
  const arm = mesh(new CapsuleGeometry(0.0022, 0.012, 4, 8), skin, 0.009, 0.031, 0.004);
  arm.rotation.z = -0.5;
  g.add(arm);
  const spear = mesh(new CylinderGeometry(0.0008, 0.0008, 0.07, 6), new MeshStandardMaterial({ color: '#6a4a2a' }), 0.0125, 0.036, 0.006);
  spear.rotation.z = -0.1;
  g.add(spear, mesh(new ConeGeometry(0.0022, 0.009, 6), steel, 0.0161, 0.074, 0.006, false));
  const shield = mesh(new CylinderGeometry(0.0085, 0.0085, 0.0016, 18).rotateX(Math.PI / 2), new MeshStandardMaterial({ color: '#7a2a1a', roughness: 0.6 }), -0.0105, 0.027, 0.006);
  shield.rotation.y = -0.5;
  g.add(shield);
  const boss = mesh(new SphereGeometry(0.0022, 8, 6), steel, -0.012, 0.027, 0.0088, false);
  g.add(boss);
  g.name = 'goblin_mini';
  return g;
}

export function rubberDuck(): Group {
  const g = new Group();
  const yellow = new MeshPhysicalMaterial({ color: '#ffd21f', roughness: 0.25, clearcoat: 1 });
  const body = mesh(new SphereGeometry(0.026, 24, 16), yellow, 0, 0.022, 0);
  body.scale.set(1.25, 0.85, 1);
  g.add(body);
  const tail = mesh(new ConeGeometry(0.01, 0.02, 12), yellow, -0.03, 0.03, 0);
  tail.rotation.z = 1.0;
  g.add(tail);
  g.add(mesh(new SphereGeometry(0.017, 20, 14), yellow, 0.016, 0.048, 0));
  const beak = mesh(new SphereGeometry(0.008, 12, 8), new MeshPhysicalMaterial({ color: '#ff7a1a', roughness: 0.3, clearcoat: 1 }), 0.032, 0.045, 0);
  beak.scale.set(1.3, 0.5, 1);
  g.add(beak);
  for (const s of [-1, 1]) g.add(mesh(new SphereGeometry(0.0025, 8, 6), new MeshStandardMaterial({ color: '#111' }), 0.026, 0.053, s * 0.009, false));
  g.name = 'rubber_duck';
  return g;
}

function cassetteLabel(title: string, colors: [string, string]): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1a1a1e';
  ctx.fillRect(0, 0, 256, 160);
  ctx.fillStyle = '#f2ead8';
  ctx.fillRect(14, 12, 228, 96);
  ctx.fillStyle = colors[0];
  ctx.fillRect(14, 12, 228, 22);
  ctx.fillStyle = colors[1];
  ctx.fillRect(14, 34, 228, 6);
  ctx.fillStyle = '#22224a';
  ctx.font = 'bold 26px "Segoe Print", "Comic Sans MS", cursive';
  ctx.fillText(title, 26, 78);
  ctx.fillStyle = '#0c0c10';
  ctx.fillRect(70, 118, 116, 30);
  for (const x of [96, 160]) {
    ctx.fillStyle = '#e8e8ea';
    ctx.beginPath();
    ctx.arc(x, 133, 10, 0, Math.PI * 2);
    ctx.fill();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

export function cassettes(): Group {
  const g = new Group();
  const labels: [string, [string, string]][] = [['raid mix', ['#c8202a', '#e0b040']], ['synth nights', ['#7a3fc0', '#43c0ff']], ['sunday 86', ['#2a8a5a', '#f2c84a']]];
  labels.forEach(([title, colors], i) => {
    const t = cassetteLabel(title, colors);
    const top = new MeshStandardMaterial({ map: t, roughness: 0.5 });
    const side = new MeshPhysicalMaterial({ color: '#202024', roughness: 0.2, clearcoat: 1 });
    const box = new Mesh(new BoxGeometry(0.105, 0.017, 0.068), [side, side, top, side, side, side]);
    box.position.set((i - 1) * 0.004, 0.0085 + i * 0.0175, (i % 2) * 0.004);
    box.rotation.y = (i - 1) * 0.12;
    box.castShadow = true;
    box.receiveShadow = true;
    g.add(box);
  });
  g.name = 'cassettes';
  return g;
}

/** A 90s two-button ball mouse in yellowed beige plastic, its cord snaking back to the CRTs. */
export function mouse(): Group {
  const g = new Group();
  const plastic = new MeshPhysicalMaterial({ color: '#d8ccb0', roughness: 0.42, clearcoat: 0.3, clearcoatRoughness: 0.5 });
  const geo = new SphereGeometry(1, 40, 24);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    let y = p.getY(i);
    const z = p.getZ(i);
    y = y < 0 ? y * 0.15 : y * (0.75 + 0.25 * z); // flat underside, hump toward the palm (+z)
    const w = 1 - 0.12 * Math.max(0, -z); // narrower at the button end
    p.setXYZ(i, x * 0.031 * w, y * 0.026 + 0.004, z * 0.05);
  }
  geo.computeVertexNormals();
  const body = new Mesh(geo, plastic);
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);
  // Button split and the seam between the buttons and the palm rest.
  const groove = new MeshStandardMaterial({ color: '#4a4236', roughness: 0.8 });
  g.add(mesh(new BoxGeometry(0.0012, 0.004, 0.034), groove, 0, 0.0245, -0.03, false));
  const seam = mesh(new BoxGeometry(0.05, 0.003, 0.0012), groove, 0, 0.0262, -0.012, false);
  seam.rotation.x = 0.35;
  g.add(seam);
  // Cord out of the nose, across the mat and back toward the wall.
  const cord = new CatmullRomCurve3([
    new Vector3(0, 0.008, -0.05), new Vector3(0.004, 0.004, -0.08), new Vector3(-0.02, 0.003, -0.12),
    new Vector3(-0.05, 0.003, -0.17), new Vector3(-0.03, 0.003, -0.24), new Vector3(0.02, 0.01, -0.32),
  ]);
  g.add(mesh(new TubeGeometry(cord, 60, 0.0018, 6, false), new MeshStandardMaterial({ color: '#cfc4a8', roughness: 0.6 }), 0, 0, 0));
  g.name = 'mouse';
  return g;
}

export function headphonesOnStand(): Group {
  const g = new Group();
  const metal = new MeshPhysicalMaterial({ color: '#2a2a30', roughness: 0.3, metalness: 0.8 });
  const wood = new MeshPhysicalMaterial({ color: '#6a3f22', roughness: 0.4, clearcoat: 0.5 });
  g.add(mesh(new CylinderGeometry(0.055, 0.06, 0.015, 32), wood, 0, 0.0075, 0));
  g.add(mesh(new CylinderGeometry(0.006, 0.006, 0.24, 12), metal, 0, 0.135, 0));
  const hanger = mesh(new CylinderGeometry(0.012, 0.012, 0.07, 16), wood, 0, 0.255, 0);
  hanger.rotation.x = Math.PI / 2;
  g.add(hanger);
  const pad = new MeshPhysicalMaterial({ color: '#141418', roughness: 0.6, sheen: 0.5 });
  const band = mesh(new TorusGeometry(0.075, 0.009, 12, 40, Math.PI), pad, 0, 0.198, 0);
  g.add(band);
  for (const s of [-1, 1]) {
    const cup = mesh(new CylinderGeometry(0.042, 0.042, 0.03, 32), metal, s * 0.08, 0.19, 0);
    cup.rotation.z = Math.PI / 2;
    g.add(cup);
    const cushion = mesh(new TorusGeometry(0.03, 0.012, 12, 28), pad, s * 0.064, 0.19, 0);
    cushion.rotation.y = Math.PI / 2;
    g.add(cushion);
    g.add(mesh(new CylinderGeometry(0.03, 0.03, 0.002, 24), new MeshStandardMaterial({ color: '#b07a3a', metalness: 1, roughness: 0.35 }), s * 0.096, 0.19, 0, false).rotateZ(Math.PI / 2));
  }
  g.name = 'headphones';
  return g;
}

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
  ], 46));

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
  group.add(realIvy([swag(win.x1 + 0.38, 0.62, 0.09), swag(0.62, 1.32, 0.09)], 30));

  // Wall art: the oni poster taped beside the painting, two prints leaning on the low shelf.
  const oni = tapedPoster(oniUrl, 0.2, 0.267);
  oni.position.set(0.94, 1.98, ROOM.wallZ + 0.012);
  oni.scale.setScalar(0.85);
  // The big poster under the pink neon tube, and more taped up around it.
  // Hung from the walnut picture rail (2.56 m) on brass hooks and cords.
  const big = framedArt(vampiresUrl, 0.42, 0.315, { style: 'walnut', mat: 0.035, moulding: 0.048, hangFrom: 2.56 - 2.02 });
  big.position.set(0.2, 2.02, ROOM.wallZ + 0.03);
  big.rotation.z = 0;
  group.add(big);
  const lich = framedArt(lichUrl, 0.19, 0.27, { style: 'black', mat: 0.028, moulding: 0.022, crop: [0.53, 1, 0.235, 0] });
  lich.position.set(0.66, 2.44, ROOM.wallZ + 0.03);
  lich.rotation.z = 0.0;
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
  books.scale.setScalar(0.85);
  group.add(books);

  const chair = chairWithBlanket();
  chair.position.set(0.52, 0.44, 1.32);
  chair.rotation.y = -0.42;
  group.add(chair);

  const ship = longship();
  ship.position.set(1.3, ROOM.shelfHigh, ROOM.wallZ + 0.16);
  ship.rotation.y = 0.35;
  group.add(ship);

  const globe = snowGlobe();
  globe.group.position.set(1.52, ROOM.shelfHigh, ROOM.wallZ + 0.17);
  group.add(globe.group);

  const lamp = lantern();
  lamp.group.position.set(1.28, deskY, -0.26);
  lamp.group.rotation.y = 0.3;
  group.add(lamp.group);

  const book = sketchbook();
  book.position.set(0.1, deskY + 0.003, 0.47);
  book.rotation.y = 0.18;
  group.add(book);

  const cat = luckyCat(fx);
  cat.group.position.set(-1.03, deskY, 0.36);
  cat.group.rotation.y = 0.45;
  group.add(cat.group);


  const gob = goblin();
  gob.position.set(0.17, deskY + 0.02, 0.46);
  gob.scale.setScalar(1.6);
  gob.rotation.y = 0.5;
  group.add(gob);

  const duck = rubberDuck();
  duck.position.set(0.47, deskY, 0.12);
  duck.rotation.y = -2.2;
  group.add(duck);

  const tapes = cassettes();
  tapes.position.set(0.7, deskY, 0.27);
  tapes.rotation.y = 0.25;
  group.add(tapes);

  const m = mouse();
  m.position.set(0.36, deskY + 0.002, 0.3);
  m.rotation.y = 0.1;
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

function hornGeo(side: 1 | -1, s: number): TubeGeometry {
  const curve = new CatmullRomCurve3([new Vector3(0, 0, 0), new Vector3(side * 0.6 * s, 0.3 * s, 0), new Vector3(side * 0.9 * s, 0.95 * s, 0), new Vector3(side * 0.75 * s, 1.4 * s, 0)]);
  const segs = 20;
  const radial = 10;
  const geo = new TubeGeometry(curve, segs, 0.2 * s, radial, false);
  const pos = geo.attributes.position;
  const p = new Vector3();
  const v = new Vector3();
  for (let i = 0; i <= segs; i++) {
    curve.getPointAt(i / segs, p);
    const k = Math.max(0.03, 1 - (i / segs) ** 1.2);
    for (let j = 0; j <= radial; j++) {
      const idx = i * (radial + 1) + j;
      v.fromBufferAttribute(pos, idx).sub(p).multiplyScalar(k).add(p);
      pos.setXYZ(idx, v.x, v.y, v.z);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

/** A horned viking helmet resting on a CRT. */
export function vikingHelmet(): Group {
  const g = new Group();
  const steel = new MeshPhysicalMaterial({ color: '#7f858c', metalness: 0.9, roughness: 0.38, clearcoat: 0.3 });
  const brass = new MeshPhysicalMaterial({ color: '#b98a3e', metalness: 1, roughness: 0.32 });
  const horn = new MeshPhysicalMaterial({ color: '#e7dcc4', roughness: 0.4, clearcoat: 0.6 });
  const R = 0.075;
  g.add(mesh(new SphereGeometry(R, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), steel, 0, 0, 0));
  g.add(mesh(new TorusGeometry(R, 0.007, 10, 40).rotateX(Math.PI / 2), brass, 0, 0.004, 0));
  g.add(mesh(new BoxGeometry(0.012, R * 0.95, 0.01), brass, 0, R * 0.5, R * 0.85, false).rotateX(-0.35));
  for (const side of [-1, 1] as const) g.add(mesh(hornGeo(side, 0.07), horn, side * R * 0.85, R * 0.45, 0));
  g.name = 'viking_helmet';
  return g;
}

/** A painted knight miniature with a spear. */
export function knightFigure(): Group {
  const g = new Group();
  const metal = new MeshPhysicalMaterial({ color: '#8a8f96', metalness: 0.85, roughness: 0.35 });
  const dark = new MeshStandardMaterial({ color: '#2a2a30', roughness: 0.6 });
  g.add(mesh(new CylinderGeometry(0.03, 0.033, 0.008, 24), dark, 0, 0.004, 0));
  for (const s of [-1, 1]) g.add(mesh(new CapsuleGeometry(0.007, 0.03, 4, 8), metal, s * 0.009, 0.026, 0));
  g.add(mesh(new CapsuleGeometry(0.016, 0.03, 6, 12), metal, 0, 0.062, 0));
  g.add(mesh(new SphereGeometry(0.014, 16, 12), metal, 0, 0.098, 0));
  g.add(mesh(new BoxGeometry(0.02, 0.003, 0.004), dark, 0, 0.099, 0.013, false));
  const cape = mesh(new PlaneGeometry(0.04, 0.06), new MeshStandardMaterial({ color: '#7a1420', roughness: 0.8, side: DoubleSide }), 0, 0.06, -0.017);
  g.add(cape);
  const spear = mesh(new CylinderGeometry(0.0015, 0.0015, 0.13, 6), dark, 0.024, 0.07, 0.006);
  g.add(spear);
  g.add(mesh(new ConeGeometry(0.004, 0.014, 6), metal, 0.024, 0.142, 0.006, false));
  g.add(mesh(new BoxGeometry(0.004, 0.03, 0.022), new MeshStandardMaterial({ color: '#2a3c6a', roughness: 0.6 }), -0.02, 0.06, 0.006));
  g.name = 'knight_figure';
  return g;
}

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

/** A stack of thick old books (foreground clutter). */
export function bookStack(): Group {
  const g = new Group();
  const cols = ['#3a2416', '#5a1a1a', '#1f2f3a', '#3e3018'];
  let y = 0;
  cols.forEach((c, i) => {
    const w = 0.24 - i * 0.02;
    const h = 0.045 + (i % 2) * 0.012;
    const leather = new MeshPhysicalMaterial({ color: c, roughness: 0.55, clearcoat: 0.25 });
    const pages = new MeshStandardMaterial({ color: '#a89c84', roughness: 0.9 });
    const b = new Mesh(new BoxGeometry(w, h, 0.17), [leather, pages, leather, leather, pages, leather]);
    b.position.set((i % 2 ? 0.012 : -0.01), y + h / 2, 0);
    b.rotation.y = (i - 1.5) * 0.12;
    b.castShadow = true;
    b.receiveShadow = true;
    g.add(b);
    const band = new Mesh(new BoxGeometry(0.006, h + 0.002, 0.171), new MeshPhysicalMaterial({ color: '#b98a3e', metalness: 1, roughness: 0.3 }));
    band.position.set(b.position.x - w * 0.36, b.position.y, 0);
    band.rotation.y = b.rotation.y;
    g.add(band);
    y += h;
  });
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
  helmet.position.set(c.x + 0.04, c.y, c.z);
  helmet.rotation.y = 0.3;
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
