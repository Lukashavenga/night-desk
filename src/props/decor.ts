import {
  AdditiveBlending, BoxGeometry, CapsuleGeometry, SpotLight, BufferAttribute, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, CylinderGeometry,
  Group, InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  MeshStandardMaterial, PlaneGeometry, PointLight, Points, PointsMaterial, SRGBColorSpace, SphereGeometry,
  Sprite, SpriteMaterial, TextureLoader, TorusGeometry, TubeGeometry, Vector2, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import booksUrl from '../../assets/textures/books.jpg';
import kittensUrl from '../../assets/art/controller.jpg';
import catsUrl from '../../assets/art/cats.jpg';
import { ROOM } from '../scene/room';
import { mechanicalKeyboard } from './keyboard';
import { orchid, pothos } from './plants';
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

/**
 * String lights that actually hang from something: wrapped around the brass curtain rod, then
 * swagged between little brass cup hooks under the crown. Mini globe bulbs dangle under the
 * wire on short pendants, each with a dark socket and a warm filament glow.
 */
function fairyLights(): { group: Group; update(t: number, boost: number): void } {
  const g = new Group();
  const win = ROOM.window;
  const rodY = win.y1 + 0.15;
  const zRod = ROOM.wallZ + 0.115;
  const rodR = 0.014;
  const pts: Vector3[] = [];
  // Loose spiral around the rod: the wire droops a little under each wrap.
  const x0 = win.x0 - 0.04;
  const x1 = win.x1 + 0.3;
  const wraps = 9;
  const steps = 260;
  for (let i = 0; i <= steps; i++) {
    const k = i / steps;
    const a = k * wraps * Math.PI * 2;
    const droop = Math.max(0, -Math.cos(a)) * 0.022;
    pts.push(new Vector3(x0 + (x1 - x0) * k, rodY + Math.cos(a) * (rodR + 0.003) - droop, zRod + Math.sin(a) * (rodR + 0.006)));
  }
  // Then swags between cup hooks just under the crown, toward the shelves.
  const hookY = ROOM.height - 0.215;
  const hz = ROOM.wallZ + 0.03;
  const hooks = [new Vector3(x1 + 0.08, hookY, hz), new Vector3(0.62, hookY, hz), new Vector3(1.32, hookY, hz), new Vector3(1.96, hookY, hz)];
  let prev = pts[pts.length - 1];
  for (const h of hooks) {
    const n = 40;
    const sag = Math.min(0.14, prev.distanceTo(h) * 0.13);
    for (let i = 1; i <= n; i++) {
      const k = i / n;
      const p = prev.clone().lerp(h, k);
      p.y -= sag * 4 * k * (1 - k);
      p.z += 0.03 * 4 * k * (1 - k); // the swag bellies out from the wall
      pts.push(p);
    }
    prev = h;
  }
  const curve = new CatmullRomCurve3(pts);
  const wireMat = new MeshStandardMaterial({ color: '#2a2018', roughness: 0.5 });
  g.add(new Mesh(new TubeGeometry(curve, 900, 0.0011, 4, false), wireMat));
  const brass = new MeshPhysicalMaterial({ color: '#c99a4e', metalness: 1, roughness: 0.3 });
  for (const h of hooks) {
    const hook = new Mesh(new TorusGeometry(0.006, 0.0014, 6, 12, Math.PI * 1.4), brass);
    hook.position.copy(h).add(new Vector3(0, -0.002, 0));
    hook.rotation.set(0, Math.PI / 2, Math.PI * 0.8);
    const shank = new Mesh(new CylinderGeometry(0.0013, 0.0013, 0.025, 6).rotateX(Math.PI / 2), brass);
    shank.position.set(h.x, h.y + 0.004, h.z - 0.014);
    g.add(hook, shank);
  }
  const len = curve.getLength();
  const n = Math.round(len * 10);
  const socketGeo = new CylinderGeometry(0.0032, 0.0028, 0.008, 8);
  const globeGeo = new SphereGeometry(0.0062, 12, 10);
  const sockets = new InstancedMesh(socketGeo, new MeshStandardMaterial({ color: '#1a1612', roughness: 0.4 }), n);
  const globes = new InstancedMesh(globeGeo, new MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), n);
  const halo = new InstancedMesh(new SphereGeometry(0.0095, 10, 8), new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.18, depthWrite: false, toneMapped: false }), n);
  const m = new Matrix4();
  const phases: number[] = [];
  const base: Color[] = [];
  for (let i = 0; i < n; i++) {
    const p = curve.getPointAt((i + 0.5) / n);
    const drop = 0.008 + (i % 3) * 0.002;
    const sway = (Math.sin(i * 12.9) * 0.5) * 0.003;
    m.makeTranslation(p.x + sway, p.y - drop, p.z + 0.002);
    sockets.setMatrixAt(i, m);
    m.makeTranslation(p.x + sway, p.y - drop - 0.009, p.z + 0.002);
    globes.setMatrixAt(i, m);
    halo.setMatrixAt(i, m);
    phases.push(Math.random() * 10);
    base.push(new Color(i % 4 === 0 ? '#ffd9a0' : '#ffae52'));
  }
  g.add(sockets, globes, halo);
  // Two soft lights so the string actually warms the wall.
  for (const k of [0.2, 0.7]) {
    const l = new PointLight('#ffb060', 0.8, 2.2, 2);
    l.position.copy(curve.getPointAt(k)).add(new Vector3(0, -0.06, 0.12));
    g.add(l);
  }
  const c = new Color();
  return {
    group: g,
    update(t, boost) {
      for (let i = 0; i < n; i++) {
        const tw = 0.82 + 0.18 * Math.sin(t * (0.8 + (phases[i] % 1.2)) + phases[i]) + boost * (0.5 + 0.5 * Math.sin(t * 20 + i));
        globes.setColorAt(i, c.copy(base[i]).multiplyScalar(2.2 * tw));
        halo.setColorAt(i, c.copy(base[i]).multiplyScalar(1.2 * tw));
      }
      globes.instanceColor!.needsUpdate = true;
      halo.instanceColor!.needsUpdate = true;
    },
  };
}

/** Brass gallery light over the big framed print: warm glow, an old bulb that flickers now and then. */
function neonSign(): { group: Group; update(t: number): void; buzz(now: number): void } {
  const g = new Group();
  const L = 0.5;
  const brass = new MeshPhysicalMaterial({ color: '#b98a3e', metalness: 1, roughness: 0.3 });
  const shade = new Mesh(new CylinderGeometry(0.032, 0.032, L, 24, 1, false, Math.PI * 0.15, Math.PI * 1.3).rotateZ(Math.PI / 2), brass);
  shade.rotation.x = -0.5;
  g.add(shade);
  for (const side of [-1, 1]) {
    const cap = new Mesh(new CylinderGeometry(0.034, 0.034, 0.008, 24).rotateZ(Math.PI / 2), brass);
    cap.position.x = side * L / 2;
    const arm = new Mesh(new CylinderGeometry(0.005, 0.005, 0.14, 10), brass);
    arm.rotation.x = Math.PI / 2 - 0.35;
    arm.position.set(side * (L / 2 - 0.08), 0.02, -0.06);
    g.add(cap, arm);
  }
  const mat = new MeshBasicMaterial({ color: new Color('#ffcf88').multiplyScalar(3.2), toneMapped: false });
  const glowStrip = new Mesh(new BoxGeometry(L - 0.04, 0.006, 0.012), mat);
  glowStrip.position.set(0, -0.026, 0.012);
  g.add(glowStrip);
  const lights = [-0.16, 0.16].map((x) => {
    const l = new SpotLight('#ffbf6a', 1.1, 1.6, 0.95, 0.85, 1.6);
    l.position.set(x, -0.03, 0.06);
    l.target.position.set(x, -0.4, -0.05);
    g.add(l, l.target);
    return l;
  });
  const base = mat.color.clone();
  let flickerUntil = 0;
  return {
    group: g,
    update(t) {
      if (t > flickerUntil + 8 && Math.random() < 0.001) flickerUntil = t + 0.35 + Math.random() * 0.3;
      const on = t < flickerUntil ? (Math.random() > 0.5 ? 1 : 0.35) : 1;
      mat.color.copy(base).multiplyScalar(on);
      for (const l of lights) l.intensity = 1.1 * on;
    },
    buzz(now) {
      flickerUntil = now + 0.7;
    },
  };
}

/** A fat church candle on a brass holder, wax drips, a flickering flame and warm light. */
function candle(): { group: Group; update(t: number): void } {
  const g = new Group();
  const brass = new MeshPhysicalMaterial({ color: '#b98a3e', metalness: 1, roughness: 0.32 });
  g.add(new Mesh(new CylinderGeometry(0.05, 0.058, 0.012, 32), brass));
  const dish = new Mesh(new CylinderGeometry(0.045, 0.04, 0.01, 32), brass);
  dish.position.y = 0.011;
  g.add(dish);
  const wax = new MeshPhysicalMaterial({ color: '#efe3c8', roughness: 0.55, sheen: 0.4, sheenColor: '#ffd9a0', emissive: '#ff9a40', emissiveIntensity: 0.08 });
  const body = new Mesh(new CylinderGeometry(0.028, 0.03, 0.13, 28), wax);
  body.position.y = 0.081;
  body.castShadow = true;
  g.add(body);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + i * 0.4;
    const len = 0.02 + ((i * 37) % 10) * 0.006;
    const drip = new Mesh(new CapsuleGeometry(0.0045, len, 4, 8), wax);
    drip.position.set(Math.cos(a) * 0.029, 0.145 - len / 2, Math.sin(a) * 0.029);
    g.add(drip);
  }
  const wick = new Mesh(new CylinderGeometry(0.0012, 0.0012, 0.012, 6), new MeshStandardMaterial({ color: '#111' }));
  wick.position.y = 0.152;
  g.add(wick);
  const flameMat = new MeshBasicMaterial({ color: new Color('#ffb04a').multiplyScalar(6), toneMapped: false });
  const flame = new Mesh(new SphereGeometry(0.008, 12, 8), flameMat);
  flame.position.y = 0.168;
  g.add(flame);
  const light = new PointLight('#ff9a40', 0.9, 1.8, 2);
  light.position.y = 0.2;
  g.add(light);
  g.name = 'candle';
  return {
    group: g,
    update(t) {
      const f = 0.85 + 0.1 * Math.sin(t * 11) + 0.05 * Math.sin(t * 27 + 1.7) + (Math.random() - 0.5) * 0.05;
      light.intensity = 0.9 * f;
      flame.scale.set(1, 2 * f, 1);
      flame.position.x = Math.sin(t * 3) * 0.0015;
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

/** Wooden desk frame with a photo, leaning on its easel stand. */
function photoFrame(url: string = kittensUrl, w = 0.13, h = 0.18): Group {
  const g = new Group();
  const wood = new MeshPhysicalMaterial({ color: '#6a3e22', roughness: 0.4, clearcoat: 0.5 });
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
  const tex = loader.load(url);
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

  const kb = mechanicalKeyboard();
  kb.group.position.set(0.05, deskY + 0.002, 0.3);
  kb.group.scale.setScalar(1.3);
  const kbColor = new Color();
  group.add(kb.group);

  const mug = mugWithSteam(opts.particles);
  mug.group.position.set(-0.4, deskY, 0.3);
  mug.group.name = 'mug';
  mug.group.rotation.y = 0.6;
  group.add(mug.group);

  // String lights wrapped round the curtain rod and swagged under the crown.
  const lights = fairyLights();
  group.add(lights.group);

  const neon = neonSign();
  neon.group.position.set(0.2, 2.31, ROOM.wallZ + 0.08);
  neon.group.rotation.y = 0;
  group.add(neon.group);

  const cndl = candle();
  cndl.group.position.set(-1.05, deskY, 0.18);
  group.add(cndl.group);

  group.add(books());

  const frame = photoFrame();
  frame.position.set(-1.0, deskY, 0.1);
  frame.name = 'photo_frame';
  frame.rotation.y = 0.35;
  group.add(frame);
  // The cats, framed at the front of the desk.
  const cats = photoFrame(catsUrl, 0.12, 0.16);
  cats.position.set(-0.36, deskY, 0.44);
  cats.rotation.y = 0.28;
  cats.name = 'photo_frame_cats';
  group.add(cats);

  const p = pothos();
  // On the window sill, silhouetted against the sky.
  p.position.set(-1.62, ROOM.window.y0 - 0.0, ROOM.wallZ + 0.06);
  group.add(p);
  const orc = orchid();
  orc.position.set(-0.96, deskY, -0.24);
  orc.rotation.y = 0.5;
  group.add(orc);

  const motes = dust(260 * opts.particles);
  group.add(motes.points);

  let boostUntil = 0;
  return {
    group,
    update(t, dt, sky) {
      mug.update(t, dt);
      lights.update(t, t < boostUntil ? 1 : 0);
      neon.update(t);
      cndl.update(t);
      const sunIn = Math.max(0, sky.sunDir.y > -0.02 ? sky.sunIntensity * (1 - sky.cloud * 0.8) : 0);
      motes.update(t, sunIn);
      kb.setBacklight(kbColor.setHSL(0.78 + Math.sin(t * 0.25) * 0.06, 0.9, 0.55));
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
