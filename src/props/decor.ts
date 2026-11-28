import {
  AdditiveBlending, BoxGeometry, ExtrudeGeometry, Shape, BufferAttribute, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, CylinderGeometry,
  Group, InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  MeshStandardMaterial, PlaneGeometry, PointLight, Points, PointsMaterial, SRGBColorSpace, SphereGeometry,
  RepeatWrapping, TextureLoader, TorusGeometry, TubeGeometry, Vector2, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import booksUrl from '../../assets/textures/books.jpg';
import catsUrl from '../../assets/art/cats.jpg';
import { ROOM } from '../scene/room';
import { mechanicalKeyboard } from './keyboard';
import { orchid, pothos } from './plants';
import { mugWithSteam } from './coffeeMug';
import { blob } from './contactShadows';
import { neonKanaSign } from './neonKana';
import { hazeSheet } from '../render/haze';
import { buildCabling } from './cables';
import { buildCrtRack } from '../scene/crtRack';
import { agedBrass, mergeWood, oiledWood, woodify } from '../render/woodTex';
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
  const brass = new MeshPhysicalMaterial({ color: '#c99a4e', metalness: 1, roughness: 0.42 });
  for (const h of hooks) {
    const hook = new Mesh(new TorusGeometry(0.006, 0.0014, 6, 12, Math.PI * 1.4), brass);
    hook.position.copy(h).add(new Vector3(0, -0.002, 0));
    hook.rotation.set(0, Math.PI / 2, Math.PI * 0.8);
    const shank = new Mesh(new CylinderGeometry(0.0013, 0.0013, 0.025, 6).rotateX(Math.PI / 2), brass);
    shank.position.set(h.x, h.y + 0.004, h.z - 0.014);
    g.add(hook, shank);
  }
  const len = curve.getLength();
  const n = Math.round(len / 0.15); // a bulb every ~15 cm
  const socketGeo = new CylinderGeometry(0.0032, 0.0028, 0.008, 8);
  const globeGeo = new SphereGeometry(0.0062, 12, 10);
  const sockets = new InstancedMesh(socketGeo, new MeshStandardMaterial({ color: '#1a1612', roughness: 0.4 }), n);
  const globes = new InstancedMesh(globeGeo, new MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), n);
  const halo = new InstancedMesh(new SphereGeometry(0.014, 10, 8), new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.16, depthWrite: false, toneMapped: false }), n);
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
    // Mostly pale champagne, every fifth bulb rose and every seventh peach.
    base.push(new Color(i % 5 === 2 ? '#ffaa9e' : i % 7 === 4 ? '#ffb47e' : '#ffd8a8'));
  }
  g.add(sockets, globes, halo);
  // One soft light so the string actually warms the wall (each extra light costs every shader).
  const fairyGlow = new PointLight('#ffcb98', 1.3, 3.2, 1.6);
  fairyGlow.position.copy(curve.getPointAt(0.45)).add(new Vector3(0, -0.08, 0.14));
  g.add(fairyGlow);
  const c = new Color();
  return {
    group: g,
    update(t, boost) {
      for (let i = 0; i < n; i++) {
        const tw = 0.82 + 0.18 * Math.sin(t * (0.8 + (phases[i] % 1.2)) + phases[i]) + boost * (0.5 + 0.5 * Math.sin(t * 20 + i));
        globes.setColorAt(i, c.copy(base[i]).multiplyScalar(3.2 * tw));
        halo.setColorAt(i, c.copy(base[i]).multiplyScalar(1.3 * tw));
      }
      globes.instanceColor!.needsUpdate = true;
      halo.instanceColor!.needsUpdate = true;
    },
  };
}

/** Hot magenta neon tube above the big print: HDR glow, a pink wash on the wall, frames and ivy, and an old ballast that stutters now and then. */
function neonSign(): { group: Group; update(t: number): void; buzz(now: number): void } {
  const g = new Group();
  const L = 0.5;
  const NEON = '#ff3db4';
  const metal = new MeshPhysicalMaterial({ color: '#2a2630', metalness: 0.8, roughness: 0.45 });
  // Tube: a bright core inside a softer glass sleeve, plus an additive halo so it reads as gas glow, not a bar.
  const mat = new MeshBasicMaterial({ color: new Color(NEON).multiplyScalar(4.2), toneMapped: false });
  const tube = new Mesh(new CylinderGeometry(0.009, 0.009, L - 0.03, 16).rotateZ(Math.PI / 2), mat);
  g.add(tube);
  const haloMat = new MeshBasicMaterial({ color: new Color(NEON).multiplyScalar(0.9), transparent: true, opacity: 0.28, depthWrite: false, blending: AdditiveBlending, toneMapped: false });
  const halo = new Mesh(new CylinderGeometry(0.026, 0.026, L - 0.01, 20).rotateZ(Math.PI / 2), haloMat);
  g.add(halo);
  // Dark end caps and two stand-off clips to the wall.
  for (const side of [-1, 1]) {
    const cap = new Mesh(new CylinderGeometry(0.014, 0.014, 0.026, 16).rotateZ(Math.PI / 2), metal);
    cap.position.x = side * (L / 2 - 0.004);
    const arm = new Mesh(new CylinderGeometry(0.004, 0.004, 0.08, 8).rotateX(Math.PI / 2), metal);
    arm.position.set(side * (L / 2 - 0.09), 0, -0.04);
    const clip = new Mesh(new TorusGeometry(0.012, 0.0025, 6, 16).rotateY(Math.PI / 2), metal);
    clip.position.set(side * (L / 2 - 0.09), 0, 0);
    g.add(cap, arm, clip);
  }
  // Pink wash: a point light just off the tube lights the wall above and below it, the frame tops and the
  // ivy (a rect area light is one-sided and can't light the wall it's mounted on).
  const BASE_I = 1.15;
  const light = new PointLight(NEON, BASE_I, 1.7, 1.6);
  light.position.set(0, 0.05, 0.15);
  g.add(light);
  const base = mat.color.clone();
  const haloBase = haloMat.color.clone();
  let flickerUntil = 0;
  return {
    group: g,
    update(t) {
      if (t > flickerUntil + 8 && Math.random() < 0.001) flickerUntil = t + 0.35 + Math.random() * 0.3;
      const on = t < flickerUntil ? (Math.random() > 0.5 ? 1 : 0.25) : 1;
      mat.color.copy(base).multiplyScalar(on);
      haloMat.color.copy(haloBase).multiplyScalar(on);
      light.intensity = BASE_I * on;
    },
    buzz(now) {
      flickerUntil = now + 0.7;
    },
  };
}

/** Adds a white `color` attribute so a geometry can take the vertex-coloured aged brass. */
function white(geo: BufferGeometry): BufferGeometry {
  geo.setAttribute('color', new BufferAttribute(new Float32Array(geo.attributes.position.count * 3).fill(1), 3));
  return geo;
}

/** Vertical gradient for the wax's glow: the flame lights the top few centimetres through the wax. */
function waxGlowTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, 'rgb(255,255,255)'); // v = 1 (top)
  g.addColorStop(0.08, 'rgb(190,190,190)');
  g.addColorStop(0.3, 'rgb(40,40,40)');
  g.addColorStop(0.55, 'rgb(6,6,6)');
  g.addColorStop(1, 'rgb(0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 256);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** Wax surface: soft low-frequency mottling and faint vertical pour streaks (also used as a gentle bump). */
function waxTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgb(236,236,236)';
  ctx.fillRect(0, 0, 256, 256);
  let sd = 11;
  const r = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 90; i++) {
    const x = r() * 256, y = r() * 256, rad = 12 + r() * 40;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    const l = r() > 0.5 ? 255 : 200;
    g.addColorStop(0, `rgba(${l},${l},${l - 8},0.22)`);
    g.addColorStop(1, `rgba(${l},${l},${l - 8},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  for (let i = 0; i < 70; i++) {
    ctx.fillStyle = `rgba(${r() > 0.5 ? '255,255,250' : '190,185,170'},${0.05 + r() * 0.08})`;
    ctx.fillRect(r() * 256, 0, 1 + r() * 2.5, 256);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

/** Teardrop flame with a blue root, a hot white-yellow core and an orange tip (vertex coloured). */
function flameGeometry(h: number, r: number): BufferGeometry {
  const pts: Vector2[] = [];
  for (let i = 0; i <= 14; i++) {
    const k = i / 14; // 0 bottom, 1 tip
    const rad = r * Math.sin(Math.PI * Math.pow(k, 0.62)) * (1 - 0.35 * k);
    pts.push(new Vector2(Math.max(0, rad), k * h));
  }
  const geo = new LatheGeometry(pts, 14);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const blue = new Color('#3a5cff').multiplyScalar(0.7);
  const core = new Color('#fff1c8').multiplyScalar(3.2);
  const tip = new Color('#ff8a24').multiplyScalar(2.2);
  const c = new Color();
  for (let i = 0; i < pos.count; i++) {
    const k = pos.getY(i) / h;
    if (k < 0.18) c.copy(blue).lerp(core, k / 0.18);
    else c.copy(core).lerp(tip, Math.min(1, (k - 0.18) / 0.7));
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new BufferAttribute(col, 3));
  return geo;
}

/**
 * A half-burnt pillar candle on an aged brass chamberstick: an uneven, melted-down rim around a glossy pool,
 * tapered wax runs down the side (two reached the saucer and puddled), a curled black wick, a teardrop flame
 * with a blue root, and the top of the wax glowing where the flame shines through it.
 */
function candle(): { group: Group; update(t: number): void } {
  const g = new Group();
  const brass = agedBrass();
  // Chamberstick: a dished saucer with a beaded rim and a finger loop.
  const saucer = new LatheGeometry([
    [0, 0.0005], [0.046, 0.0005], [0.052, 0], [0.058, 0.0012], [0.0605, 0.0045], [0.0612, 0.0072], [0.0598, 0.0088], [0.0578, 0.0082],
    [0.0545, 0.0062], [0.046, 0.0044], [0.036, 0.0042], [0, 0.0042],
  ].map(([x, y]) => new Vector2(x, y)), 48);
  const plate = new Mesh(white(saucer), brass);
  plate.castShadow = plate.receiveShadow = true;
  g.add(plate);
  const loop = new Mesh(white(new TorusGeometry(0.0115, 0.0024, 8, 20)), brass);
  loop.rotation.x = Math.PI / 2;
  loop.position.set(0.067, 0.0066, 0);
  loop.castShadow = true;
  const tab = new Mesh(white(new BoxGeometry(0.012, 0.0022, 0.009)), brass);
  tab.position.set(0.0595, 0.0074, 0);
  loop.receiveShadow = tab.receiveShadow = true;
  g.add(loop, tab);

  const R = 0.03;
  const H = 0.118; // rim height above the saucer floor
  const base = 0.0042;
  const rimDrop = (a: number) => 0.0075 * (0.5 + 0.5 * Math.sin(a + 0.9)) + 0.0016 * Math.sin(a * 5 + 1.3);
  const waxTex = waxTexture();
  const wax = new MeshPhysicalMaterial({
    // A shade below white so the flame-lit side never clips; soft broad sheen, slight mottled relief.
    color: '#dccaa8', map: waxTex, bumpMap: waxTex, bumpScale: 1.1, roughness: 0.6, sheen: 0.5, sheenColor: '#ffd2a0', sheenRoughness: 0.6, specularIntensity: 0.35,
    emissive: '#ff9440', emissiveMap: waxGlowTexture(), emissiveIntensity: 0.75,
  });
  // Body: a lathe whose UV.y is height (for the glow map), wobbling a little around and with a melted, uneven rim.
  // The wax runs are sculpted into the same surface (no separate meshes, so no seams or hard edges): each is a
  // rounded ridge from the lip down, narrowing as it goes, with a fat bead where it stopped.
  const prof: Vector2[] = [new Vector2(0, 0), new Vector2(R * 0.97, 0), new Vector2(R, 0.002)];
  for (let i = 1; i <= 64; i++) prof.push(new Vector2(R, 0.002 + (i / 64) * (H - 0.008)));
  prof.push(new Vector2(R * 0.995, H - 0.003), new Vector2(R * 0.96, H - 0.0005), new Vector2(R * 0.9, H - 0.0015), new Vector2(R * 0.84, H - 0.006), new Vector2(R * 0.8, H - 0.0095), new Vector2(R * 0.79, H - 0.019));
  const body = new LatheGeometry(prof, 128);
  // [angle (atan2(z, x)), length]; two runs reached the saucer.
  const runs: [number, number][] = [[1.3, 0.034], [0.35, 0.06], [-0.4, 0.022], [-1.3, H - 0.004], [2.6, 0.045], [-2.4, 0.016], [3.05, H - 0.01]];
  const angDist = (x: number, y: number) => Math.abs(Math.atan2(Math.sin(x - y), Math.cos(x - y)));
  {
    const p = body.attributes.position;
    const uv = body.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const a = Math.atan2(z, x);
      const rad = Math.hypot(x, z);
      const rim = Math.max(0, (y - (H - 0.03)) / 0.03);
      // Rim burnt lower on one side (the draught from the window), slight bulges down the wall.
      const outer = Math.min(1, Math.max(0, (rad - R * 0.82) / (R * 0.14)));
      const dy = -rim * rim * rimDrop(a) * (0.3 + 0.7 * outer);
      let rr = 1 + 0.012 * Math.sin(a * 3 + y * 40) * Math.min(1, y / 0.02);
      if (rad > R * 0.97) {
        const top = H - 0.002 - rimDrop(a);
        for (const [ra, len] of runs) {
          const t = (top - y) / len; // 0 at the lip, 1 at the end of the run
          if (t < -0.05 || t > 1.08) continue;
          const width = 0.0026 * (1 - 0.35 * Math.min(1, Math.max(0, t))) + 0.0012 * Math.exp(-(((t - 0.95) / 0.07) ** 2));
          const across = Math.exp(-(((angDist(a, ra) * R) / width) ** 2));
          const along = Math.min(1, Math.max(0, (t + 0.05) / 0.1)) * (1 - Math.min(1, Math.max(0, (t - 1) / 0.08)));
          const height = 0.0013 * (1 - 0.3 * t) + 0.0013 * Math.exp(-(((t - 0.95) / 0.06) ** 2));
          rr += (height * across * along) / R;
        }
      }
      p.setXYZ(i, x * rr, y + dy, z * rr);
      uv.setY(i, (y + dy) / H);
    }
    body.computeVertexNormals();
  }
  const bodyMesh = new Mesh(body, wax);
  bodyMesh.position.y = base;
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  g.add(bodyMesh);
  // Molten pool: a glossy disc just below the inner rim.
  const pool = new Mesh(new CylinderGeometry(R * 0.81, R * 0.81, 0.0012, 32), new MeshPhysicalMaterial({
    color: '#f4e4c0', roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.04, emissive: '#ffa050', emissiveIntensity: 0.9,
  }));
  pool.position.y = base + H - 0.0165;
  pool.receiveShadow = true;
  g.add(pool);
  const tmpGeo: BufferGeometry[] = [];
  // Two runs reached the saucer: a soft puddle around the foot.
  const puddle = new LatheGeometry([[0, 0.0026], [R + 0.004, 0.0021], [R + 0.0075, 0.0011], [R + 0.0088, 0]].map(([x, y]) => new Vector2(x, y)), 36);
  {
    const p = puddle.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const a = Math.atan2(z, x);
      const k = 1 + 0.18 * Math.sin(a * 2 + 0.6) + 0.08 * Math.sin(a * 5);
      if (Math.hypot(x, z) > R) p.setXYZ(i, x * k, p.getY(i), z * k);
    }
    puddle.translate(0, base, 0);
  }
  tmpGeo.push(puddle);
  for (const geo of tmpGeo) {
    geo.deleteAttribute('uv');
    geo.computeVertexNormals();
  }
  const runsGeo = mergeGeometries(tmpGeo.map((geo) => geo.toNonIndexed()))!;
  runsGeo.setAttribute('uv', new BufferAttribute(new Float32Array(runsGeo.attributes.position.count * 2).map((_, i) => (i % 2 ? runsGeo.attributes.position.getY(i >> 1) / H : 0)), 2));
  const runsMesh = new Mesh(runsGeo, wax);
  runsMesh.castShadow = true;
  runsMesh.receiveShadow = true;
  g.add(runsMesh);
  // Wick: curled over and blackened, a glowing ember at the tip.
  const wickCurve = new CatmullRomCurve3([new Vector3(0, 0, 0), new Vector3(0, 0.006, 0), new Vector3(0.0012, 0.0105, 0), new Vector3(0.0032, 0.0122, 0)]);
  const wick = new Mesh(new TubeGeometry(wickCurve, 8, 0.00075, 5), new MeshStandardMaterial({ color: '#16110e', roughness: 0.9 }));
  wick.position.y = base + H - 0.0156;
  const ember = new Mesh(new SphereGeometry(0.0009, 6, 4), new MeshBasicMaterial({ color: new Color('#ff5a1a').multiplyScalar(2), toneMapped: false }));
  ember.position.set(0.0032, base + H - 0.0156 + 0.0122, 0);
  g.add(wick, ember);

  const flameMat = new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.92, depthWrite: false, blending: AdditiveBlending, toneMapped: false });
  const flame = new Mesh(flameGeometry(0.026, 0.0048), flameMat);
  const flameY = base + H - 0.0156 + 0.004;
  flame.position.y = flameY;
  g.add(flame);
  // Soft glow around the flame so it reads as a warm haze, not a hot pinpoint.
  const flameGlow = new Mesh(new SphereGeometry(0.026, 16, 12), new MeshBasicMaterial({ color: new Color('#ff842c').multiplyScalar(0.5), transparent: true, opacity: 0.2, depthWrite: false, blending: AdditiveBlending, toneMapped: false }));
  flameGlow.position.y = flameY + 0.012;
  flameGlow.scale.set(1, 1.35, 1);
  g.add(flameGlow);
  const light = new PointLight('#ff8a32', 0.8, 2, 1.6);
  light.position.y = 0.21;
  g.add(light);
  const shadow = blob(0.15, 0.15, 0.55);
  shadow.position.y = 0.0015;
  g.add(shadow);
  g.name = 'candle';
  return {
    group: g,
    update(t) {
      const f = 0.85 + 0.1 * Math.sin(t * 11) + 0.05 * Math.sin(t * 27 + 1.7) + (Math.random() - 0.5) * 0.05;
      light.intensity = 0.8 * f;
      wax.emissiveIntensity = 0.75 * f;
      flame.scale.set(1 - (f - 0.85) * 0.5, f * 1.1, 1 - (f - 0.85) * 0.5);
      flame.rotation.z = Math.sin(t * 3) * 0.06 + Math.sin(t * 7.3) * 0.025;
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
function photoFrame(url: string, w = 0.13, h = 0.18): Group {
  const g = new Group();
  // Walnut moulding: four mitred, round-profiled sticks, each with its grain running along its own length.
  const wood = oiledWood({ roughness: 0.8, bevel: 0.0008, wear: 0.0012 });
  const b = 0.014;
  const bev = 0.0028;
  const stick = (outerLen: number): ExtrudeGeometry => {
    const innerLen = outerLen - 2 * b;
    const sh = new Shape();
    // Trapezoid (u along the stick, v from the inner to the outer edge), inset by the bevel; 45 degree mitred ends.
    const xi = innerLen / 2 - bev * 0.414;
    const xo = outerLen / 2 - bev * 2.414;
    sh.moveTo(-xi, bev).lineTo(xi, bev).lineTo(xo, b - bev).lineTo(-xo, b - bev).closePath();
    const geo = new ExtrudeGeometry(sh, { depth: 0.011 - bev * 2, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 3, curveSegments: 1 });
    geo.translate(0, 0, -0.0055 + bev);
    return geo;
  };
  const pieces = [
    stick(w).translate(0, h / 2 - b, 0),
    stick(w).rotateZ(Math.PI).translate(0, -(h / 2 - b), 0),
    stick(h).rotateZ(-Math.PI / 2).translate(w / 2 - b, 0, 0),
    stick(h).rotateZ(Math.PI / 2).translate(-(w / 2 - b), 0, 0),
  ].map((geo, i) => woodify(geo, i % 2 ? '#a08066' : '#9a7a62', [2.6, 2.6]));
  const frame = new Mesh(mergeWood(pieces), wood);
  frame.castShadow = true;
  frame.receiveShadow = true;
  g.add(frame);
  // Cream mat board with a bevel-cut window (white core showing), the photo behind it, glass on top.
  const ow = w - 2 * b + 0.002;
  const oh = h - 2 * b + 0.002;
  const m = 0.009;
  const matC = document.createElement('canvas');
  matC.width = 256;
  matC.height = Math.round((256 * oh) / ow);
  const mc = matC.getContext('2d')!;
  const px = 256 / ow;
  mc.fillStyle = '#e9dfc9';
  mc.fillRect(0, 0, matC.width, matC.height);
  for (let i = 0; i < 900; i++) {
    mc.fillStyle = `rgba(120,100,70,${Math.random() * 0.05})`;
    mc.fillRect(Math.random() * matC.width, Math.random() * matC.height, 1, 1);
  }
  mc.fillStyle = '#fbf7ee';
  mc.fillRect(m * px - 3, m * px - 3, matC.width - 2 * m * px + 6, matC.height - 2 * m * px + 6);
  mc.fillStyle = 'rgba(70,50,30,0.35)'; // the bevel's shadowed bottom edge
  mc.fillRect(m * px - 3, matC.height - m * px, matC.width - 2 * m * px + 6, 3);
  mc.clearRect(m * px, m * px, matC.width - 2 * m * px, matC.height - 2 * m * px);
  const matTex = new CanvasTexture(matC);
  matTex.colorSpace = SRGBColorSpace;
  const matBoard = new Mesh(new PlaneGeometry(ow, oh), new MeshStandardMaterial({ map: matTex, roughness: 0.92, alphaTest: 0.5 }));
  matBoard.position.z = 0.0012;
  matBoard.receiveShadow = true;
  const tex = loader.load(url);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  const photo = new Mesh(new PlaneGeometry(ow - 2 * m + 0.002, oh - 2 * m + 0.002), new MeshStandardMaterial({ map: tex, roughness: 0.45 }));
  photo.position.z = 0.0004;
  const glass = new Mesh(new PlaneGeometry(ow, oh), new MeshPhysicalMaterial({ color: '#000', roughness: 0.12, transparent: true, opacity: 0.1, clearcoat: 1, clearcoatRoughness: 0.18, specularIntensity: 0.6 }));
  glass.position.z = 0.0024;
  // Hardboard back with a strut: hinged at the top, kicked out behind.
  const back = new Mesh(new BoxGeometry(ow + 0.008, oh + 0.008, 0.0025), new MeshStandardMaterial({ color: '#4a3526', roughness: 0.9 }));
  back.position.z = -0.0045;
  photo.receiveShadow = back.receiveShadow = true;
  g.add(matBoard, photo, glass, back);
  const strutLen = h * 0.695;
  const strut = new Mesh(new BoxGeometry(0.022, strutLen, 0.003), back.material);
  strut.geometry.translate(0, -strutLen / 2, 0);
  strut.position.set(0, h * 0.18, -0.0065);
  strut.rotation.x = 0.42;
  strut.castShadow = strut.receiveShadow = true;
  g.add(strut);
  g.rotation.x = -0.18;
  // Bottom front arris resting on the desk.
  g.position.y = (h / 2) * Math.cos(0.18) + 0.0055 * Math.sin(0.18);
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
  kb.group.position.set(0.05, deskY + 0.0032, 0.3); // on the 3 mm desk pad
  kb.group.scale.setScalar(1.3);
  const kbColor = new Color();
  group.add(kb.group);

  const mug = mugWithSteam(opts.particles);
  mug.group.position.set(-0.4, deskY, 0.265); // just behind the open sketchbook
  mug.group.name = 'mug';
  mug.group.rotation.y = 0.6;
  group.add(mug.group);

  // String lights wrapped round the curtain rod and swagged under the crown.
  const lights = fairyLights();
  group.add(lights.group);

  const neon = neonSign();
  neon.group.position.set(0, 2.31, ROOM.wallZ + 0.08); // over the centre print (souvenirs.ts), top at 2.25
  neon.group.rotation.y = 0;
  // ナイト in cyan glass, hung on chains from the transom in the window's right-hand pane.
  const kana = neonKanaSign();
  const win = ROOM.window;
  const transomY = win.y0 + (win.y1 - win.y0) * 0.66 - 0.016;
  kana.group.position.set(-0.69, transomY - 0.06 - 0.215, ROOM.wallZ + 0.035);
  kana.group.rotation.y = 0.12;
  const neons = new Group();
  neons.add(neon.group, kana.group);
  group.add(neons);

  const cndl = candle();
  cndl.group.position.set(-1.05, deskY, 0.18);
  group.add(cndl.group);

  group.add(books());

  // The cats, framed.
  const cats = photoFrame(catsUrl, 0.12, 0.16);
  // Front right of the desk, turned to the room: on the left it hid behind the viking and the lucky cat.
  cats.position.set(0.95, deskY, 0.37);
  cats.rotation.y = -0.42;
  cats.scale.setScalar(1.12);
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

  // Leads off the backs of the sets into a power strip with a glowing rocker.
  const cabling = buildCabling();
  group.add(cabling.group);
  // The steel rack the top row of sets stands on.
  group.add(buildCrtRack());

  // Atmosphere. A violet glow hangs in the air behind the CRT stack (the cove light and the tubes'
  // own spill scattering in the dust), warm sunset haze drifts in by the window, and a faint layer
  // of room air sits up under the ceiling so the top of the frame isn't a flat black.
  const hz = ROOM.wallZ;
  const auraBack = hazeSheet(1.5, 1.5, { bottom: '#8a3cff', top: '#ff3db4', strength: 0.22, centre: [0.45, 0.28], radius: [0.55, 0.6], seed: 3 });
  auraBack.mesh.position.set(0.3, 1.55, hz + 0.11);
  const windowHaze = hazeSheet(1.7, 1.9, { bottom: '#ff7a3a', top: '#c25aa8', strength: 0.12, centre: [0.55, 0.35], radius: [0.6, 0.7], seed: 11 });
  windowHaze.mesh.position.set(-1.12, 1.6, hz + 0.3);
  const roomAir = hazeSheet(3.8, 1.2, { bottom: '#5a2a8a', top: '#2a1a4a', strength: 0.1, centre: [0.5, 0.4], radius: [0.75, 0.9], scale: 1.1, seed: 23 });
  roomAir.mesh.position.set(0, 2.45, 0.35);
  const hazes = [auraBack, windowHaze, roomAir];
  for (const h of hazes) group.add(h.mesh);

  let boostUntil = 0;
  return {
    group,
    update(t, dt, sky) {
      mug.update(t, dt);
      lights.update(t, t < boostUntil ? 1 : 0);
      neon.update(t);
      kana.update(t);
      cabling.update(t);
      cndl.update(t);
      const sunIn = Math.max(0, sky.sunDir.y > -0.02 ? sky.sunIntensity * (1 - sky.cloud * 0.8) : 0);
      motes.update(t, sunIn);
      const dusk = Math.max(sky.night, 1 - sky.sunIntensity / 4);
      for (const h of hazes) h.update(t);
      auraBack.setStrength(0.55 + 0.45 * dusk);
      // The window haze glows with the low sun and the sky's afterglow, and fades to a cool trace at night.
      windowHaze.setStrength(Math.min(1.2, sunIn * 0.35 + 0.5 * (1 - sky.night) + 0.15));
      kb.setBacklight(kbColor.setHSL(0.78 + Math.sin(t * 0.25) * 0.06, 0.9, 0.55));
    },
    celebrate(now) {
      boostUntil = now + 2.5;
    },
    neon: neons,
    buzzNeon(now) {
      neon.buzz(now);
      kana.buzz(now);
    },
  };
}
