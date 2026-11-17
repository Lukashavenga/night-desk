import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, CylinderGeometry,
  DoubleSide, Group, InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  MeshStandardMaterial, Object3D, PlaneGeometry, PointLight, Points, PointsMaterial, SRGBColorSpace, SphereGeometry,
  Sprite, SpriteMaterial, TextureLoader, TorusGeometry, TubeGeometry, Vector2, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import booksUrl from '../../assets/textures/books.jpg';
import kittensUrl from '../../assets/textures/kittens.jpg';
import { ROOM } from '../scene/room';
import type { SkyState } from '../time/skyState';

const loader = new TextureLoader();
const deskY = ROOM.deskTop;

function softDot(inner = 'rgba(255,255,255,1)'): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, inner);
  g.addColorStop(0.4, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}

// ---------------------------------------------------------------------------

/** Compact mechanical keyboard with sculpted caps and a purple/pink underglow. */
function keyboard(): { group: Group; glow: MeshBasicMaterial } {
  const g = new Group();
  const caseMat = new MeshPhysicalMaterial({ color: '#2a2630', roughness: 0.35, metalness: 0.4, clearcoat: 0.5 });
  const body = new Mesh(new RoundedBoxGeometry(0.44, 0.022, 0.15, 3, 0.006), caseMat);
  body.position.y = 0.011;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);
  const glowMat = new MeshBasicMaterial({ color: new Color('#b34dff').multiplyScalar(2.2), toneMapped: false });
  const glow = new Mesh(new BoxGeometry(0.43, 0.003, 0.14), glowMat);
  glow.position.y = 0.0235;
  g.add(glow);
  const rows = [14, 14, 13, 12, 9];
  const keyGeo = new RoundedBoxGeometry(0.0255, 0.012, 0.0255, 2, 0.003);
  const count = rows.reduce((a, b) => a + b, 0);
  const capMat = new MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.5, clearcoat: 0.3 });
  const caps = new InstancedMesh(keyGeo, capMat, count);
  const m = new Matrix4();
  const palette = [new Color('#3b3550'), new Color('#4a4064'), new Color('#d8b04a'), new Color('#e05a8a')];
  let i = 0;
  rows.forEach((n, r) => {
    const z = -0.055 + r * 0.0275;
    const rowW = 0.41;
    const step = rowW / n;
    for (let k = 0; k < n; k++) {
      const wide = (r === 4 && k === 4) ? 4.5 : 1;
      m.makeScale(wide > 1 ? 4.2 : step / 0.0275, 1 + (4 - r) * 0.06, 1).setPosition(-rowW / 2 + step * (k + 0.5), 0.03, z);
      caps.setMatrixAt(i, m);
      const accent = (r === 0 && k === 0) || (r === 2 && k === n - 1) ? palette[3] : wide > 1 ? palette[2] : palette[(k + r) % 5 === 0 ? 1 : 0];
      caps.setColorAt(i, accent);
      i++;
    }
  });
  caps.count = i;
  caps.castShadow = true;
  g.add(caps);
  g.name = 'keyboard';
  return { group: g, glow: glowMat };
}

/** Dark ceramic mug with coffee and rising steam sprites. */
function mugWithSteam(particles: number): { group: Group; update(t: number, dt: number): void } {
  const g = new Group();
  const ceramic = new MeshPhysicalMaterial({ color: '#1f1c22', roughness: 0.3, clearcoat: 0.8 });
  const profile = [[0, 0], [0.034, 0], [0.036, 0.004], [0.037, 0.09], [0.034, 0.09], [0.033, 0.006], [0, 0.006]].map(([x, y]) => new Vector2(x, y));
  const mug = new Mesh(new LatheGeometry(profile, 40), ceramic);
  mug.castShadow = true;
  mug.receiveShadow = true;
  const handle = new Mesh(new TorusGeometry(0.022, 0.0055, 12, 24, Math.PI), ceramic);
  handle.rotation.z = -Math.PI / 2;
  handle.position.set(0.036, 0.045, 0);
  const coffee = new Mesh(new CylinderGeometry(0.033, 0.033, 0.002, 32), new MeshPhysicalMaterial({ color: '#2a160c', roughness: 0.1, clearcoat: 1 }));
  coffee.position.y = 0.078;
  // Mountain print band
  const band = new Mesh(new CylinderGeometry(0.0372, 0.0372, 0.02, 40, 1, true), new MeshStandardMaterial({ color: '#c8b48a', roughness: 0.6 }));
  band.position.y = 0.05;
  g.add(mug, handle, coffee, band);

  // Wispy steam: a few offset soft blobs per sprite instead of one round dot.
  const wc = document.createElement('canvas');
  wc.width = wc.height = 64;
  const wctx = wc.getContext('2d')!;
  for (let i = 0; i < 7; i++) {
    const x = 20 + Math.random() * 24;
    const y = 12 + i * 6 + Math.random() * 4;
    const r = 6 + Math.random() * 8;
    const gr = wctx.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,0.35)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    wctx.fillStyle = gr;
    wctx.fillRect(0, 0, 64, 64);
  }
  const tex = new CanvasTexture(wc);
  const n = Math.max(6, Math.round(22 * particles));
  const puffs: { s: Sprite; age: number; life: number; seed: number }[] = [];
  for (let i = 0; i < n; i++) {
    const s = new Sprite(new SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0, color: '#fff4ea' }));
    g.add(s);
    puffs.push({ s, age: (i / n) * 3, life: 2.6 + Math.random(), seed: Math.random() * 10 });
  }
  return {
    group: g,
    update(t, dt) {
      for (const p of puffs) {
        p.age += dt;
        if (p.age > p.life) { p.age = 0; p.seed = Math.random() * 10; }
        const k = p.age / p.life;
        const y = 0.085 + k * 0.17;
        const sway = Math.sin(t * 1.3 + p.seed + k * 4) * 0.012 * (0.3 + k);
        p.s.position.set(sway, y, Math.cos(t * 0.9 + p.seed) * 0.006 * k);
        const size = 0.02 + k * 0.07;
        p.s.scale.set(size, size * 1.3, 1);
        (p.s.material as SpriteMaterial).opacity = Math.sin(k * Math.PI) * 0.1;
        (p.s.material as SpriteMaterial).rotation = p.seed + k * 1.5;
      }
    },
  };
}

/** Catenary string of fairy lights with twinkling warm bulbs. */
function fairyLights(points: Vector3[], perMeter = 9): { group: Group; update(t: number, boost: number): void } {
  const g = new Group();
  const curve = new CatmullRomCurve3(points);
  const wire = new Mesh(new TubeGeometry(curve, 160, 0.0012, 5, false), new MeshStandardMaterial({ color: '#1a1410', roughness: 0.6 }));
  g.add(wire);
  const len = curve.getLength();
  const n = Math.round(len * perMeter);
  const bulbs = new InstancedMesh(new SphereGeometry(0.0065, 10, 8), new MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), n);
  const m = new Matrix4();
  const phases: number[] = [];
  const base: Color[] = [];
  for (let i = 0; i < n; i++) {
    const p = curve.getPointAt((i + 0.5) / n);
    m.makeTranslation(p.x, p.y - 0.01, p.z);
    bulbs.setMatrixAt(i, m);
    phases.push(Math.random() * 10);
    base.push(new Color(i % 5 === 0 ? '#ffd9a0' : '#ffb258'));
    bulbs.setColorAt(i, base[i]);
  }
  g.add(bulbs);
  // A couple of soft lights so the string actually warms the wall.
  for (const k of [0.25, 0.75]) {
    const l = new PointLight('#ffb060', 0.35, 1.6, 2);
    l.position.copy(curve.getPointAt(k)).add(new Vector3(0, -0.05, 0.1));
    g.add(l);
  }
  const c = new Color();
  return {
    group: g,
    update(t, boost) {
      for (let i = 0; i < n; i++) {
        const tw = 0.75 + 0.25 * Math.sin(t * (1.2 + (phases[i] % 1.5)) + phases[i]) + boost * (0.5 + 0.5 * Math.sin(t * 20 + i));
        bulbs.setColorAt(i, c.copy(base[i]).multiplyScalar(2.6 * tw));
      }
      bulbs.instanceColor!.needsUpdate = true;
    },
  };
}

/** Neon sign: mountains, a sun and two pines, as glowing tubes on a dark acrylic backplate. */
function neonSign(): { group: Group; update(t: number): void; buzz(now: number): void } {
  const g = new Group();
  const S = 0.0042; // path units → metres
  const strokes: [number, number][][] = [
    // mountains
    [[0, 0], [22, 34], [32, 20], [52, 52], [66, 32], [78, 46], [100, 12], [110, 0]],
    // snow line
    [[44, 40], [52, 52], [58, 43]],
    // sun arc
    ...[0].map(() => Array.from({ length: 25 }, (_, i) => {
      const a = Math.PI * (i / 24);
      return [62 + Math.cos(a) * 18, 58 + Math.sin(a) * 18] as [number, number];
    })),
    // pines
    [[8, 0], [14, 18], [20, 0]], [[11, 9], [14, 24], [17, 9]],
    [[94, 0], [99, 15], [104, 0]],
    // base line
    [[-6, -4], [116, -4]],
  ];
  const mat = new MeshBasicMaterial({ color: new Color('#ff3a5c').multiplyScalar(3.2), toneMapped: false });
  const geos = strokes.map((pts) => {
    const curve = new CatmullRomCurve3(pts.map(([x, y]) => new Vector3(x * S, y * S, 0)), false, 'catmullrom', 0.05);
    return new TubeGeometry(curve, pts.length * 8, 0.0042, 8, false);
  });
  const tubes = new Mesh(mergeGeometries(geos)!, mat);
  g.add(tubes);
  const back = new Mesh(
    new PlaneGeometry(130 * S, 95 * S),
    new MeshStandardMaterial({ color: '#0c0a12', roughness: 0.55, transparent: true, opacity: 0.5 }),
  );
  back.position.set(55 * S, 30 * S, -0.012);
  g.add(back);
  const glow = new PointLight('#ff3a5c', 0.6, 1.6, 2);
  glow.position.set(55 * S, 30 * S, 0.25);
  g.add(glow);
  const base = mat.color.clone();
  let flickerUntil = 0;
  return {
    group: g,
    update(t) {
      if (t > flickerUntil + 4 && Math.random() < 0.002) flickerUntil = t + 0.4 + Math.random() * 0.4;
      const on = t < flickerUntil ? (Math.random() > 0.45 ? 1 : 0.12) : 1;
      const hum = 0.96 + 0.04 * Math.sin(t * 120);
      mat.color.copy(base).multiplyScalar(on * hum);
      glow.intensity = 0.5 * on;
    },
    buzz(now) {
      flickerUntil = now + 0.9;
    },
  };
}

/** Books filling the right shelves, spines from the generated texture. */
function books(): Group {
  const g = new Group();
  const tex = loader.load(booksUrl);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  const mat = new MeshStandardMaterial({ map: tex, roughness: 0.75 });
  const parts: BufferGeometry[] = [];
  let seed = 7;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const [x0, x1] = ROOM.shelfRightX;
  // Lower shelf stays mostly free for overflow CRTs, the right of the middle one for archived CRTs.
  const runs = [
    { y: 2.06, from: x0 + 0.03, to: x1 - 0.03 },
    { y: ROOM.shelfHigh, from: x0 + 0.01, to: x0 + 0.08 },
    { y: ROOM.shelfLow, from: x1 - 0.16, to: x1 - 0.03 },
  ];
  for (const { y: shelfY, from, to: end } of runs) {
    let x = from;
    while (x < end - 0.03) {
      const w = 0.024 + r() * 0.03;
      const h = 0.18 + r() * 0.1;
      const d = 0.15 + r() * 0.05;
      const slice = Math.floor(r() * 16);
      const geo = new BoxGeometry(w, h, d);
      const uv = geo.attributes.uv;
      for (let k = 0; k < uv.count; k++) {
        uv.setXY(k, (slice + 0.1 + uv.getX(k) * 0.8) / 16, 0.04 + uv.getY(k) * 0.92);
      }
      const lean = x > end - 0.12 && r() < 0.5 ? -0.2 : 0;
      geo.applyMatrix4(new Matrix4().makeRotationZ(lean));
      geo.translate(x + w / 2, shelfY + h / 2, ROOM.wallZ + d / 2 + 0.03);
      parts.push(geo);
      x += w + 0.002;
      if (r() < 0.08) x += 0.06; // a gap
    }
  }
  const mesh = new Mesh(mergeGeometries(parts)!, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  g.add(mesh);
  return g;
}

/** Wooden frame with the kitten photo, leaning on a stand. */
function photoFrame(): Group {
  const g = new Group();
  const wood = new MeshPhysicalMaterial({ color: '#6a3e22', roughness: 0.4, clearcoat: 0.5 });
  const w = 0.13;
  const h = 0.18;
  const b = 0.014;
  const parts = [
    [w, b, 0, h / 2 - b / 2], [w, b, 0, -h / 2 + b / 2], [b, h, -w / 2 + b / 2, 0], [b, h, w / 2 - b / 2, 0],
  ];
  for (const [pw, ph, x, y] of parts) {
    const m = new Mesh(new BoxGeometry(pw, ph, 0.016), wood);
    m.position.set(x, y, 0);
    m.castShadow = true;
    g.add(m);
  }
  const tex = loader.load(kittensUrl);
  tex.colorSpace = SRGBColorSpace;
  const photo = new Mesh(new PlaneGeometry(w - b * 2, h - b * 2), new MeshStandardMaterial({ map: tex, roughness: 0.6 }));
  photo.position.z = 0.002;
  const glass = new Mesh(new PlaneGeometry(w - b * 2, h - b * 2), new MeshPhysicalMaterial({ color: '#000', roughness: 0.05, transparent: true, opacity: 0.12, clearcoat: 1 }));
  glass.position.z = 0.005;
  g.add(photo, glass);
  const leg = new Mesh(new BoxGeometry(0.02, 0.14, 0.006), wood);
  leg.position.set(0, -0.03, -0.05);
  leg.rotation.x = -0.45;
  g.add(leg);
  g.rotation.x = -0.18;
  g.position.y = h / 2 + 0.004;
  const holder = new Group();
  holder.add(g);
  return holder;
}

/** Potted trailing plant from leaf cards. */
function plant(): Group {
  const g = new Group();
  const pot = new Mesh(
    new LatheGeometry([[0, 0], [0.05, 0], [0.062, 0.1], [0.066, 0.104], [0.06, 0.104], [0, 0.09]].map(([x, y]) => new Vector2(x, y)), 32),
    new MeshPhysicalMaterial({ color: '#b5653a', roughness: 0.75 }),
  );
  pot.castShadow = true;
  g.add(pot);
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(32, 94);
  ctx.bezierCurveTo(0, 60, 4, 16, 32, 2);
  ctx.bezierCurveTo(60, 16, 64, 60, 32, 94);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(32, 92);
  ctx.lineTo(32, 10);
  ctx.stroke();
  const alpha = new CanvasTexture(c);
  const leafMat = new MeshStandardMaterial({ color: '#3f7a3a', roughness: 0.55, alphaMap: alpha, alphaTest: 0.5, side: DoubleSide, map: alpha });
  const leafGeo = new PlaneGeometry(0.05, 0.075);
  leafGeo.translate(0, 0.0375, 0);
  const n = 34;
  const leaves = new InstancedMesh(leafGeo, leafMat, n);
  const o = new Object3D();
  let seed = 3;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const tints = ['#4f8a3f', '#3d7034', '#6a9c48', '#2f5c2c'];
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2;
    const trailing = i > 20;
    const rad = trailing ? 0.07 + r() * 0.05 : r() * 0.05;
    const y = trailing ? 0.09 - r() * 0.12 : 0.1 + r() * 0.12;
    o.position.set(Math.cos(a) * rad, y, Math.sin(a) * rad);
    o.rotation.set(trailing ? 2.2 + r() * 0.6 : -0.4 + r() * 0.8, a + Math.PI / 2, (r() - 0.5) * 0.8);
    const s = 0.7 + r() * 0.6;
    o.scale.set(s, s, s);
    o.updateMatrix();
    leaves.setMatrixAt(i, o.matrix);
    leaves.setColorAt(i, new Color(tints[i % 4]));
  }
  leaves.castShadow = true;
  g.add(leaves);
  return g;
}

/** Dust motes drifting in the sunbeam; visible only while the sun shines in. */
function dust(count: number): { points: Points; update(t: number, sunAmount: number): void } {
  const geo = new BufferGeometry();
  const n = Math.max(20, Math.round(count));
  const pos = new Float32Array(n * 3);
  const seed = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = -1.6 + Math.random() * 1.8;
    pos[i * 3 + 1] = 0.8 + Math.random() * 1.4;
    pos[i * 3 + 2] = -0.5 + Math.random() * 1.0;
    seed[i] = Math.random() * 100;
  }
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  const base = pos.slice();
  const mat = new PointsMaterial({ size: 0.006, map: softDot(), transparent: true, depthWrite: false, blending: AdditiveBlending, color: '#ffd9a8', opacity: 0 });
  const points = new Points(geo, mat);
  return {
    points,
    update(t, sunAmount) {
      mat.opacity = Math.min(0.8, sunAmount * 0.25);
      for (let i = 0; i < n; i++) {
        const s = seed[i];
        pos[i * 3] = base[i * 3] + Math.sin(t * 0.07 + s) * 0.08;
        pos[i * 3 + 1] = base[i * 3 + 1] + Math.sin(t * 0.05 + s * 2) * 0.1;
        pos[i * 3 + 2] = base[i * 3 + 2] + Math.cos(t * 0.06 + s) * 0.06;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}

// ---------------------------------------------------------------------------

export interface Decor {
  group: Group;
  update(t: number, dt: number, sky: SkyState): void;
  /** Make the fairy lights sparkle (nat 20). */
  celebrate(now: number): void;
  neon: Group;
  buzzNeon(now: number): void;
}

export function buildDecor(opts: { particles: number }): Decor {
  const group = new Group();
  group.name = 'decor';

  const kb = keyboard();
  kb.group.position.set(0.05, deskY + 0.002, 0.3);
  group.add(kb.group);

  const mug = mugWithSteam(opts.particles);
  mug.group.position.set(-0.32, deskY, 0.36);
  mug.group.name = 'mug';
  mug.group.rotation.y = 0.6;
  group.add(mug.group);

  // Fairy lights across the top of the wall and the window.
  const z = ROOM.wallZ + 0.04;
  const lights = fairyLights([
    new Vector3(-1.92, 2.08, z + 0.05), new Vector3(-1.45, 1.9, z + 0.05), new Vector3(-0.95, 2.0, z + 0.05), new Vector3(-0.42, 1.86, z),
    new Vector3(0.1, 1.98, z), new Vector3(0.62, 1.88, z), new Vector3(1.05, 1.99, z), new Vector3(1.5, 1.87, z), new Vector3(1.92, 2.03, z),
  ]);
  group.add(lights.group);

  const neon = neonSign();
  neon.group.position.set(0.52, 1.62, ROOM.wallZ + 0.03);
  neon.group.rotation.y = 0;
  group.add(neon.group);

  group.add(books());

  const frame = photoFrame();
  frame.position.set(-1.0, deskY, 0.1);
  frame.name = 'photo_frame';
  frame.rotation.y = 0.35;
  group.add(frame);

  const p = plant();
  // On the window sill, silhouetted against the sky.
  p.position.set(-1.62, ROOM.window.y0 - 0.0, ROOM.wallZ + 0.06);
  group.add(p);

  const motes = dust(260 * opts.particles);
  group.add(motes.points);

  let boostUntil = 0;
  return {
    group,
    update(t, dt, sky) {
      mug.update(t, dt);
      lights.update(t, t < boostUntil ? 1 : 0);
      neon.update(t);
      const sunIn = Math.max(0, sky.sunDir.y > -0.02 ? sky.sunIntensity * (1 - sky.cloud * 0.8) : 0);
      motes.update(t, sunIn);
      kb.glow.color.setHSL(0.78 + Math.sin(t * 0.25) * 0.06, 0.9, 0.5).multiplyScalar(2.2);
    },
    celebrate(now) {
      boostUntil = now + 2.5;
    },
    neon: neon.group,
    buzzNeon(now) {
      neon.buzz(now);
    },
  };
}
