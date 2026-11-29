import {
  CatmullRomCurve3, Color, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, TorusGeometry,
  TubeGeometry, Vector3, type BufferGeometry, type Material,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ROOM } from '../scene/room';
import { RACK, crtDims, heroSlot } from '../scene/layout';

/**
 * The cabling a real pile of old sets accumulates: rubber mains and AV leads dropping off the backs,
 * sagging over cases and across the desk, bundled with zip ties, into a chunky enamelled power strip
 * whose rocker switch glows orange. Built from the actual slot layout, so leads leave each set's
 * back and land in the strip's sockets.
 */

const black = new MeshPhysicalMaterial({ color: '#141315', roughness: 0.55, sheen: 0.4, sheenRoughness: 0.5, sheenColor: '#4a4650' });
const grey = new MeshPhysicalMaterial({ color: '#3d3b40', roughness: 0.5, sheen: 0.3, sheenColor: '#77737c' });
const beige = new MeshStandardMaterial({ color: '#b9ad90', roughness: 0.6 });
const tieMat = new MeshStandardMaterial({ color: '#3a3634', roughness: 0.5 });
const plugMat = new MeshStandardMaterial({ color: '#19181b', roughness: 0.4 });

function tube(points: Vector3[], r: number): BufferGeometry {
  const curve = new CatmullRomCurve3(points, false, 'catmullrom', 0.4);
  return new TubeGeometry(curve, Math.max(8, Math.ceil(curve.getLength() / 0.008)), r, 8, false);
}

/** A lead along `points`, with optional zip ties at fractions along it. */
function lead(points: Vector3[], r: number, mat: Material, ties: number[] = []): Group {
  const g = new Group();
  g.name = 'cable';
  const m = new Mesh(tube(points, r), mat);
  m.castShadow = true;
  m.receiveShadow = true;
  g.add(m);
  if (ties.length) {
    const curve = new CatmullRomCurve3(points, false, 'catmullrom', 0.4);
    for (const k of ties) {
      const p = curve.getPointAt(k);
      const t = curve.getTangentAt(k);
      const tie = new Group();
      tie.add(new Mesh(new TorusGeometry(r * 1.12, r * 0.26, 6, 16), tieMat));
      // The ratchet head and the snipped tail.
      const head = new Mesh(new RoundedBoxGeometry(r * 0.9, r * 0.7, r * 0.8, 1, r * 0.15), tieMat);
      head.position.y = r * 1.3;
      const tail = new Mesh(new RoundedBoxGeometry(r * 0.4, r * 1.2, r * 0.18, 1, r * 0.08), tieMat);
      tail.position.set(r * 0.35, r * 1.9, 0);
      tail.rotation.z = -0.5;
      tie.add(head, tail);
      tie.position.copy(p);
      tie.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), t);
      g.add(tie);
    }
  }
  return g;
}

/** World point of a set-local position (origin bottom-centre of the front face, +z out). */
function onSet(i: number, lx: number, ly: number, lz: number): Vector3 {
  const s = heroSlot(i);
  const c = Math.cos(s.rotY);
  const sn = Math.sin(s.rotY);
  return new Vector3(s.x + lx * c + lz * sn, s.y + ly, s.z - lx * sn + lz * c);
}

export interface Cabling {
  group: Group;
  update(t: number): void;
}

export function buildCabling(): Cabling {
  const g = new Group();
  g.name = 'cabling';
  const deskY = ROOM.deskTop;
  const wallZ = ROOM.wallZ;
  const lay = deskY + 0.004; // a cable lying on the desk

  // --- Power strip, along the wall right of the stack ------------------------------------------
  const strip = new Group();
  strip.name = 'power_strip';
  const L = 0.34;
  const enamel = new MeshPhysicalMaterial({ color: '#59604f', roughness: 0.5, metalness: 0.35, clearcoat: 0.25, clearcoatRoughness: 0.6 });
  const body = new Mesh(new RoundedBoxGeometry(L, 0.042, 0.064, 3, 0.008), enamel);
  body.position.y = 0.021;
  body.castShadow = true;
  body.receiveShadow = true;
  strip.add(body);
  const capMat = new MeshStandardMaterial({ color: '#2a282c', roughness: 0.5 });
  for (const sx of [-1, 1]) {
    const cap = new Mesh(new RoundedBoxGeometry(0.014, 0.046, 0.068, 2, 0.006), capMat);
    cap.position.set(sx * (L / 2 + 0.004), 0.023, 0);
    strip.add(cap);
  }
  // Sockets: dark recessed faces with two slots and a ground hole each.
  const sockets: Vector3[] = [];
  const holes: BufferGeometry[] = [];
  const faces: BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const x = -L / 2 + 0.05 + i * 0.062;
    sockets.push(new Vector3(x, 0.042, 0));
    faces.push(new RoundedBoxGeometry(0.04, 0.003, 0.044, 2, 0.004).translate(x, 0.0425, 0));
    for (const dx of [-0.007, 0.007]) holes.push(new RoundedBoxGeometry(0.0022, 0.002, 0.009, 1, 0.0006).translate(x + dx, 0.0442, -0.003));
    holes.push(new CylinderGeometry(0.0022, 0.0022, 0.002, 10).translate(x, 0.0442, 0.009).toNonIndexed());
  }
  strip.add(new Mesh(mergeGeometries(faces), new MeshStandardMaterial({ color: '#2e2b26', roughness: 0.7 })));
  strip.add(new Mesh(mergeGeometries(holes), new MeshBasicMaterial({ color: '#060506' })));
  // Big rocker switch behind an orange lit window, and a red neon pilot lamp.
  const rockerX = L / 2 - 0.035;
  const rockerGlow = new MeshBasicMaterial({ color: new Color('#ff6a18').multiplyScalar(2.6), toneMapped: false });
  const rocker = new Mesh(new RoundedBoxGeometry(0.026, 0.008, 0.034, 2, 0.003), rockerGlow);
  rocker.position.set(rockerX, 0.045, 0);
  rocker.rotation.x = -0.12;
  const bezel = new Mesh(new RoundedBoxGeometry(0.032, 0.004, 0.04, 2, 0.003), capMat);
  bezel.position.set(rockerX, 0.0425, 0);
  const pilotMat = new MeshBasicMaterial({ color: new Color('#ff2a1a').multiplyScalar(2.4), toneMapped: false });
  const pilot = new Mesh(new CylinderGeometry(0.0035, 0.0035, 0.003, 12), pilotMat);
  pilot.position.set(rockerX - 0.028, 0.0435, -0.016);
  strip.add(rocker, bezel, pilot);
  // The strip sits square to the wall, a hand's width off it.
  strip.position.set(1.12, deskY, wallZ + 0.085);
  strip.rotation.y = -0.03;
  g.add(strip);
  strip.updateMatrixWorld(true);
  const socketWorld = sockets.map((p) => strip.localToWorld(p.clone()));

  // Plugs in three sockets; each lead leaves its plug toward the stack.
  const plugOut: Vector3[] = [];
  for (let i = 0; i < 3; i++) {
    const p = socketWorld[i];
    const plug = new Mesh(new RoundedBoxGeometry(0.034, 0.026, 0.03, 2, 0.006), plugMat);
    plug.position.set(p.x, p.y + 0.013, p.z);
    plug.rotation.y = -0.03 + (i - 1) * 0.06;
    plug.castShadow = true;
    g.add(plug);
    const boot = new Mesh(new CylinderGeometry(0.004, 0.0055, 0.018, 10).rotateZ(Math.PI / 2), plugMat);
    boot.position.set(p.x - 0.025, p.y + 0.01, p.z);
    g.add(boot);
    plugOut.push(new Vector3(p.x - 0.034, p.y + 0.008, p.z));
  }
  // Leads climb over the strip's front lip to reach the plug boots.
  const overLip = (i: number) => new Vector3(plugOut[i].x - 0.018, deskY + 0.05, strip.localToWorld(new Vector3(0, 0, 0.04)).z);
  // The strip's own lead off the back edge of the desk.
  const end = strip.localToWorld(new Vector3(L / 2 + 0.012, 0.02, 0));
  g.add(lead([end, end.clone().add(new Vector3(0.05, -0.012, -0.012)), new Vector3(end.x + 0.09, lay, wallZ + 0.03), new Vector3(end.x + 0.1, deskY - 0.25, wallZ + 0.02)], 0.0042, black));

  // --- Right of the stack: the red-screen slim and the grape set ---------------------------------
  const d2 = crtDims(heroSlot(2).screenW, heroSlot(2).model);
  const d6 = crtDims(heroSlot(6).screenW, heroSlot(6).model);
  const right6 = onSet(6, d6.caseW / 2, 0, 0).x;
  // Mains off the back of the slim: across the shelf, over its right edge, down past the upright to socket 1.
  const a0 = onSet(2, d2.caseW * 0.3, d2.caseH * 0.45, -d2.depth * 0.82);
  const zA = onSet(2, 0, 0, -d2.depth * 0.7).z;
  g.add(lead([
    a0,
    onSet(2, d2.caseW * 0.47, 0.012, -d2.depth * 0.75),
    new Vector3(RACK.x1 - 0.006, RACK.top + 0.005, zA),
    new Vector3(RACK.x1 + 0.014, RACK.top - 0.03, zA + 0.01),
    new Vector3(RACK.x1 + 0.024, lay + 0.04, zA + 0.03),
    new Vector3(RACK.x1 + 0.03, lay + 0.004, zA + 0.05),
    new Vector3(right6 + 0.12, lay, wallZ + 0.11),
    overLip(0),
    plugOut[0],
  ], 0.0038, black, [0.55, 0.8]));
  // The grape set's own lead and a grey AV lead, bundled with it on the run to the strip.
  const b0 = onSet(6, d6.caseW * 0.3, d6.caseH * 0.2, -d6.depth * 0.9);
  g.add(lead([
    b0,
    onSet(6, d6.caseW * 0.38, 0.012, -d6.depth * 0.95),
    new Vector3(right6 + 0.06, lay, onSet(6, 0, 0, -d6.depth * 0.75).z + 0.01),
    new Vector3(right6 + 0.13, lay, wallZ + 0.12),
    overLip(1),
    plugOut[1],
  ], 0.0036, black));
  g.add(lead([
    onSet(6, d6.caseW * 0.15, d6.caseH * 0.35, -d6.depth * 0.95),
    onSet(6, d6.caseW * 0.25, 0.01, -d6.depth),
    new Vector3(right6 + 0.07, lay + 0.007, onSet(6, 0, 0, -d6.depth * 0.7).z),
    new Vector3(right6 + 0.14, lay + 0.007, wallZ + 0.125),
    overLip(2),
    plugOut[2],
  ], 0.003, grey, [0.6]));

  // --- Left of the stack: a beige lead off the top-left monitor, over the TV, down to the desk ---
  const d1 = crtDims(heroSlot(1).screenW, heroSlot(1).model);
  // Down the monitor's flank onto the shelf, over the rack's left edge, down past the upright to the desk.
  const zL = onSet(1, 0, 0, -d1.depth * 0.7).z;
  g.add(lead([
    onSet(1, -d1.caseW * 0.3, d1.caseH * 0.5, -d1.depth * 0.85),
    onSet(1, -d1.caseW * 0.47, d1.caseH * 0.1, -d1.depth * 0.8),
    onSet(1, -d1.caseW * 0.52, 0.005, -d1.depth * 0.72),
    new Vector3(RACK.x0 + 0.006, RACK.top + 0.005, zL),
    new Vector3(RACK.x0 - 0.014, RACK.top - 0.03, zL + 0.01),
    new Vector3(RACK.x0 - 0.024, lay + 0.05, zL + 0.03),
    new Vector3(RACK.x0 - 0.04, lay, zL + 0.02),
    new Vector3(RACK.x0 - 0.07, lay, wallZ + 0.05),
    new Vector3(RACK.x0 - 0.08, deskY - 0.25, wallZ + 0.03),
  ], 0.0035, beige, [0.3]));

  let flick = 0;
  return {
    group: g,
    update(t) {
      // The old neon pilot lamp shivers now and then.
      if (Math.random() < 0.004) flick = t + 0.12;
      pilotMat.color.setStyle('#ff2a1a').multiplyScalar(t < flick ? 0.6 : 2.4);
    },
  };
}
