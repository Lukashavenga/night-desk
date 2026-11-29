import {
  BoxGeometry, CanvasTexture, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  MeshStandardMaterial, PlaneGeometry, RepeatWrapping, SRGBColorSpace, Vector3, type BufferGeometry,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ROOM } from './room';
import { RACK } from './layout';

/**
 * The steel rack the CRT wall is built on: four slotted-angle uprights on rubber feet, a riveted
 * shelf plate with a folded front channel (stencilled, hazard-taped at the ends, a Dymo label),
 * side rails and an X brace at the back. Painted in chipped machine grey that shows bright steel
 * on every edge and a little rust in the slots: used-future furniture, not a bookshelf.
 */

type Ctx = CanvasRenderingContext2D;
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

/** Chipped grey paint over steel, tileable: albedo + roughness + metalness packed per use. */
export function paintTextures(seed: number): { map: CanvasTexture; rough: CanvasTexture } {
  const S = 512;
  const a = document.createElement('canvas');
  const r = document.createElement('canvas');
  a.width = a.height = r.width = r.height = S;
  const ac = a.getContext('2d')!;
  const rc = r.getContext('2d')!;
  ac.fillStyle = '#4a4e4b';
  ac.fillRect(0, 0, S, S);
  rc.fillStyle = 'rgb(150,150,150)';
  rc.fillRect(0, 0, S, S);
  const rnd = rng(seed);
  // Mottled hammerite-ish paint.
  for (let i = 0; i < 5200; i++) {
    const x = rnd() * S, y = rnd() * S, rad = 0.6 + rnd() * rnd() * 3.4;
    ac.fillStyle = rnd() < 0.5 ? `rgba(255,255,255,${0.02 + rnd() * 0.035})` : `rgba(0,0,0,${0.03 + rnd() * 0.06})`;
    ac.beginPath();
    ac.arc(x, y, rad, 0, Math.PI * 2);
    ac.fill();
  }
  // Chips: bright bare steel with a dark rim, more along the tile edges (= the part's edges).
  // A jagged flake knocked out of the paint: dull bare steel with a dark lifted rim.
  const flake = (c: Ctx, x: number, y: number, rad: number, n = 7) => {
    c.beginPath();
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const rr = rad * (0.45 + rnd() * 0.8);
      const px = x + Math.cos(a) * rr * 1.4;
      const py = y + Math.sin(a) * rr * 0.8;
      if (k) c.lineTo(px, py);
      else c.moveTo(px, py);
    }
    c.closePath();
    c.fill();
  };
  const chip = (x: number, y: number, rad: number) => {
    ac.fillStyle = 'rgba(28,24,20,0.45)';
    flake(ac, x, y, rad * 1.3);
    ac.fillStyle = '#6e7276';
    flake(ac, x, y, rad);
    rc.fillStyle = 'rgb(95,95,95)';
    flake(rc, x, y, rad);
  };
  for (let i = 0; i < 34; i++) {
    const edge = rnd() < 0.75;
    const x = edge ? (rnd() < 0.5 ? rnd() * 12 : S - rnd() * 12) : rnd() * S;
    chip(x, rnd() * S, 0.8 + rnd() * 2.6);
  }
  for (let i = 0; i < 22; i++) chip(rnd() * S, rnd() < 0.5 ? rnd() * 10 : S - rnd() * 10, 0.8 + rnd() * 2.2);
  // Rust blooms and grime streaks.
  for (let i = 0; i < 26; i++) {
    const x = rnd() * S, y = rnd() * S, rad = 4 + rnd() * 16;
    const g = ac.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(120,58,24,0.5)');
    g.addColorStop(1, 'rgba(120,58,24,0)');
    ac.fillStyle = g;
    ac.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  for (let i = 0; i < 40; i++) {
    const x = rnd() * S, y = rnd() * S;
    ac.strokeStyle = `rgba(20,16,12,${0.05 + rnd() * 0.08})`;
    ac.lineWidth = 1 + rnd() * 3;
    ac.beginPath();
    ac.moveTo(x, y);
    ac.lineTo(x + (rnd() - 0.5) * 6, y + 20 + rnd() * 60);
    ac.stroke();
  }
  const map = new CanvasTexture(a);
  map.colorSpace = SRGBColorSpace;
  map.wrapS = map.wrapT = RepeatWrapping;
  map.anisotropy = 8;
  const rough = new CanvasTexture(r);
  rough.wrapS = rough.wrapT = RepeatWrapping;
  return { map, rough };
}

/** The front channel's face: stencilled lettering, hazard tape at both ends, a Dymo label, rivets. */
function lipTexture(len: number, h: number): CanvasTexture {
  const W = 4096;
  const H = Math.max(32, Math.round((W * h) / len));
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x: Ctx = c.getContext('2d')!;
  x.clearRect(0, 0, W, H);
  // Hazard tape at both ends, scuffed.
  const tape = (x0: number, w: number) => {
    x.save();
    x.beginPath();
    x.rect(x0, H * 0.14, w, H * 0.72);
    x.clip();
    x.fillStyle = '#e2b51c';
    x.fillRect(x0, 0, w, H);
    x.fillStyle = '#16120a';
    for (let k = -H; k < w + H; k += H * 0.9) {
      x.beginPath();
      x.moveTo(x0 + k, H);
      x.lineTo(x0 + k + H * 0.45, H);
      x.lineTo(x0 + k + H * 1.2, 0);
      x.lineTo(x0 + k + H * 0.75, 0);
      x.fill();
    }
    const r = rng(Math.round(x0) + 3);
    for (let i = 0; i < 30; i++) {
      x.fillStyle = `rgba(74,78,75,${0.5 + r() * 0.5})`;
      x.fillRect(x0 + r() * w, H * (0.1 + r() * 0.8), 2 + r() * 20, 1 + r() * 4);
    }
    x.restore();
  };
  tape(W * 0.012, W * 0.07);
  tape(W * 0.918, W * 0.07);
  // Stencil lettering (bridged letters suggested by gaps), worn.
  x.fillStyle = 'rgba(226,222,208,0.82)';
  x.font = `bold ${Math.round(H * 0.52)}px "Arial Narrow", "Arial Black", Arial, sans-serif`;
  x.textBaseline = 'middle';
  x.textAlign = 'left';
  x.fillText('RACK B-07   //   MAX LOAD 60 KG   //   DO NOT STAND', W * 0.11, H * 0.54);
  x.textAlign = 'right';
  x.fillText("'84  N  31", W * 0.9, H * 0.54);
  x.fillStyle = 'rgba(74,78,75,0.9)';
  const r = rng(77);
  for (let i = 0; i < 140; i++) x.fillRect(W * 0.1 + r() * W * 0.8, H * (0.25 + r() * 0.55), 1 + r() * 4, 1 + r() * 2);
  // Stencil bridges.
  for (let i = 0; i < 70; i++) x.fillRect(W * 0.11 + i * W * 0.0105, H * 0.5, 2, H * 0.06);
  // Dymo label near the right tape.
  x.fillStyle = '#151518';
  x.beginPath();
  x.roundRect(W * 0.72, H * 0.24, W * 0.085, H * 0.52, H * 0.08);
  x.fill();
  x.fillStyle = 'rgba(240,238,230,0.92)';
  x.font = `bold ${Math.round(H * 0.3)}px "Arial Black", Arial, sans-serif`;
  x.textAlign = 'center';
  x.fillText('WALL FEED', W * 0.7625, H * 0.52);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function buildCrtRack(): Group {
  const g = new Group();
  g.name = 'crt_rack';
  const deskY = ROOM.deskTop;
  const { x0, x1, zFront, zBack, under, thick, lip, post } = RACK;
  const len = x1 - x0;
  const depth = zFront - zBack;
  const cx = (x0 + x1) / 2;
  const cz = (zFront + zBack) / 2;
  const paint = paintTextures(31);
  const steel = new MeshPhysicalMaterial({
    map: paint.map, roughnessMap: paint.rough, roughness: 1, metalness: 0.55, clearcoat: 0.15, clearcoatRoughness: 0.6,
  });
  const shadowed = (m: Mesh) => {
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  };

  // Shelf plate.
  const plateGeo = new RoundedBoxGeometry(len, thick, depth, 2, 0.003);
  const uv = plateGeo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len * 2.2, uv.getY(i) * depth * 2.2);
  const plate = shadowed(new Mesh(plateGeo, steel));
  plate.position.set(cx, under + thick / 2, cz);
  g.add(plate);
  // Folded front channel, its face printed.
  const lipGeo = new RoundedBoxGeometry(len, lip, 0.006, 2, 0.002);
  const luv = lipGeo.attributes.uv;
  for (let i = 0; i < luv.count; i++) luv.setXY(i, luv.getX(i) * len * 2.2, luv.getY(i) * lip * 2.2);
  const lipMesh = shadowed(new Mesh(lipGeo, steel));
  lipMesh.position.set(cx, under + thick - lip / 2, zFront + 0.003);
  g.add(lipMesh);
  const print = new Mesh(new PlaneGeometry(len - 0.01, lip * 0.86), new MeshStandardMaterial({
    map: lipTexture(len, lip * 0.86), transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false,
  }));
  print.position.set(cx, under + thick - lip / 2, zFront + 0.0062);
  g.add(print);

  // Uprights: slotted angle at the four corners, on rubber feet, with gusset plates under the shelf.
  const postH = under - deskY;
  const posts: [number, number][] = [[x0 + post / 2, zFront - post / 2], [x1 - post / 2, zFront - post / 2], [x0 + post / 2, zBack + post / 2], [x1 - post / 2, zBack + post / 2]];
  const angleGeo = (() => {
    // An L section, 3 mm steel.
    const a = new BoxGeometry(post, postH, 0.003).translate(0, postH / 2, post / 2 - 0.0015);
    const b = new BoxGeometry(0.003, postH, post).translate(-post / 2 + 0.0015, postH / 2, 0);
    const geo = mergeGeometries([a, b]);
    const u = geo.attributes.uv;
    for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 0.08, u.getY(i) * postH * 2.2);
    return geo;
  })();
  const slots: Matrix4[] = [];
  const feet: BufferGeometry[] = [];
  const gussets: BufferGeometry[] = [];
  posts.forEach(([px, pz], i) => {
    // Turn each L so its flanges make the rack's outer corner (front-left, front-right, back-left, back-right).
    const m = shadowed(new Mesh(angleGeo, steel));
    m.position.set(px, deskY, pz);
    m.rotation.y = [0, Math.PI / 2, -Math.PI / 2, Math.PI][i];
    m.updateMatrix();
    g.add(m);
    // Elongated punched slots up the faces.
    for (let y = deskY + 0.03; y < under - 0.02; y += 0.032) {
      const mm = new Matrix4().makeTranslation(0, y - deskY, 0);
      slots.push(new Matrix4().copy(m.matrix).multiply(mm));
    }
    feet.push(new CylinderGeometry(post * 0.62, post * 0.7, 0.008, 16).translate(px, deskY + 0.004, pz));
    gussets.push(new BoxGeometry(post * 1.6, 0.003, post * 1.6).translate(px, under - 0.0015, pz));
  });
  g.updateMatrixWorld(true);
  // Slots: dark rounded slots on both flanges (instanced).
  const slotGeo = mergeGeometries([
    new RoundedBoxGeometry(0.006, 0.016, 0.004, 1, 0.0028).translate(0, 0, post / 2 - 0.0015),
    new RoundedBoxGeometry(0.004, 0.016, 0.006, 1, 0.0028).translate(-post / 2 + 0.0015, 0, 0),
  ]);
  const slotMesh = new InstancedMesh(slotGeo, new MeshBasicMaterial({ color: '#0d0c0b' }), slots.length);
  slots.forEach((mm, i) => slotMesh.setMatrixAt(i, mm));
  g.add(slotMesh);
  g.add(new Mesh(mergeGeometries(feet), new MeshStandardMaterial({ color: '#141314', roughness: 0.9 })));
  g.add(shadowed(new Mesh(mergeGeometries(gussets), steel)));

  // Side rails at half height and an X brace across the back (flat bar).
  const bars: BufferGeometry[] = [];
  const bar = (a: Vector3, b: Vector3, w = 0.022, t = 0.003, up = new Vector3(0, 0, 1)) => {
    const d = b.clone().sub(a);
    const geo = new BoxGeometry(w, d.length(), t);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const q = new Matrix4().lookAt(a, b, up);
    geo.applyMatrix4(new Matrix4().makeRotationX(Math.PI / 2));
    geo.applyMatrix4(q);
    geo.translate(mid.x, mid.y, mid.z);
    bars.push(geo);
  };
  const yMid = deskY + postH * 0.45;
  for (const px of [x0 + post * 0.5, x1 - post * 0.5]) bar(new Vector3(px, yMid, zFront - post), new Vector3(px, yMid, zBack + post), 0.024, 0.003, new Vector3(1, 0, 0));
  const zb = zBack + 0.004;
  bar(new Vector3(x0 + post, deskY + 0.02, zb), new Vector3(x1 - post, under - 0.02, zb), 0.026);
  bar(new Vector3(x1 - post, deskY + 0.02, zb), new Vector3(x0 + post, under - 0.02, zb), 0.026);
  g.add(shadowed(new Mesh(mergeGeometries(bars), steel)));

  // Rivets / bolt heads: along the channel and at every joint.
  const heads: Matrix4[] = [];
  for (let k = 0; k <= 16; k++) heads.push(new Matrix4().makeTranslation(x0 + 0.02 + (k / 16) * (len - 0.04), under + thick - lip * 0.18, zFront + 0.0065));
  for (const [px, pz] of posts) {
    heads.push(new Matrix4().makeTranslation(px, under - lip * 0.6, pz + (pz > cz ? post / 2 + 0.002 : -post / 2 - 0.002)));
    heads.push(new Matrix4().makeTranslation(px, yMid, pz + (pz > cz ? post / 2 + 0.002 : -post / 2 - 0.002)));
  }
  const headMesh = new InstancedMesh(
    new CylinderGeometry(0.0034, 0.0038, 0.0024, 6).rotateX(Math.PI / 2),
    new MeshPhysicalMaterial({ color: '#8f9294', metalness: 1, roughness: 0.4 }), heads.length,
  );
  heads.forEach((mm, i) => headMesh.setMatrixAt(i, mm));
  g.add(headMesh);
  return g;
}
