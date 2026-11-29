import {
  CanvasTexture, CatmullRomCurve3,  TubeGeometry, ExtrudeGeometry, Shape, type BufferGeometry,  TorusGeometry,  DoubleSide,  AdditiveBlending, BoxGeometry, Color, LatheGeometry, Vector2, CylinderGeometry, DirectionalLight, Group, HemisphereLight, Mesh, MeshBasicMaterial,
  MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, PointLight,
  SphereGeometry, SpotLight, Vector3,
} from 'three';
import deskmatUrl from '../../assets/textures/deskmat.jpg';
import desktopUrl from '../../assets/textures/desktop.jpg';
import wallUrl from '../../assets/textures/wall.jpg';
import woodUrl from '../../assets/textures/wood.jpg';
import wainscotUrl from '../../assets/textures/wainscot.jpg';
import paintingUrl from '../../assets/art/dark-knight.jpg';
import type { SkyState } from '../time/skyState';
import { palette } from './palette';
import { framedArt } from '../props/frames';
import { buildCurtains } from '../props/curtains';
import { applyPbr, gradientTexture } from '../render/texTools';
import { mergeWood, oiledWood, woodBoard } from '../render/woodTex';
import { damaskWall } from '../render/damaskWall';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildDeskBase } from './deskBase';
import { lightCone } from '../render/haze';
import { glowBlend, lightBlend, noGlint } from '../render/glow';

/** Key heights/positions shared with the layout (metres, y up, window looks down -z = west). */
export const ROOM = {
  wallZ: -0.55, // inner face of back wall
  leftX: -1.95,
  rightX: 1.95,
  height: 3.0,
  deskTop: 0.74,
  deskX: [-1.45, 1.45] as const,
  deskFront: 0.55,
  shelfLow: 1.3,
  shelfHigh: 1.68,
  shelfRightX: [1.06, 1.92] as const,
  shelfDepth: 0.31,
  window: { x0: -1.85, x1: -0.45, y0: 0.86, y1: 2.45 },
} as const;

export interface Room {
  group: Group;
  sun: DirectionalLight;
  lamp: SpotLight;
  lampGroup: Group;
  toggleLamp(): boolean;
  applySky(s: SkyState): void;
}

/** Box whose UVs are in world units / tile so textures keep a constant scale. */
function uvBox(w: number, h: number, d: number, tile: number): BoxGeometry {
  const g = new BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const dims: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      uv.setXY(k, (uv.getX(k) * dims[f][0]) / tile, (uv.getY(k) * dims[f][1]) / tile);
    }
  }
  return g;
}

function box(w: number, h: number, d: number, mat: MeshStandardMaterial, x: number, y: number, z: number, tile = 1, name?: string): Mesh {
  const m = new Mesh(uvBox(w, h, d, tile), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  if (name) m.name = name;
  return m;
}

/**
 * Crown and ceiling: an ogee crown moulding (fillet, cove, fascia, cyma) running round the room above the
 * existing dentil course, and a coffered walnut ceiling: deep beams on a grid with a cove bead along each
 * beam's foot, over the boarded ceiling. Beams are merged into one mesh.
 */
function buildCrownAndCeiling(walnutMat: MeshStandardMaterial, darkWalnut: MeshStandardMaterial): Group {
  const { wallZ, leftX, rightX, height } = ROOM;
  const grp = new Group();
  grp.name = 'crown_ceiling';
  const crownBase = height - 0.14;
  // Profile in (out from wall, up from crownBase).
  const sh = new Shape();
  sh.moveTo(0, 0);
  sh.lineTo(0.054, 0);
  sh.lineTo(0.054, 0.011);
  sh.quadraticCurveTo(0.054, 0.017, 0.047, 0.018);
  sh.quadraticCurveTo(0.05, 0.062, 0.1, 0.074); // cove
  sh.lineTo(0.104, 0.076);
  sh.lineTo(0.104, 0.092); // fascia
  sh.lineTo(0.112, 0.094);
  sh.lineTo(0.112, 0.101);
  sh.bezierCurveTo(0.15, 0.104, 0.142, 0.132, 0.19, 0.134); // cyma recta
  sh.lineTo(0.198, 0.136);
  sh.lineTo(0.198, 0.14);
  sh.lineTo(0, 0.14);
  sh.closePath();
  const run = (len: number) => new ExtrudeGeometry(sh, { depth: len, bevelEnabled: false, curveSegments: 10 });
  const place = (geo: BufferGeometry, setup: (m: Mesh) => void) => {
    const m = new Mesh(geo, walnutMat);
    m.castShadow = false;
    m.receiveShadow = true;
    setup(m);
    grp.add(m);
  };
  // Back wall: extrusion runs along -x from rightX.
  place(run(rightX - leftX), (m) => {
    m.rotation.y = -Math.PI / 2;
    m.position.set(rightX, crownBase, wallZ);
  });
  const sideLen = 3.2;
  // Left wall: profile out along +x, run along +z.
  place(run(sideLen), (m) => m.position.set(leftX, crownBase, wallZ));
  // Right wall: mirrored.
  place(run(sideLen), (m) => {
    m.rotation.y = Math.PI;
    m.position.set(rightX, crownBase, wallZ + sideLen);
  });
  // Bead fillet between the dentils and the crown.
  const fil = new Mesh(uvBox(rightX - leftX, 0.012, 0.058, 0.8), darkWalnut);
  fil.position.set((leftX + rightX) / 2, crownBase - 0.006, wallZ + 0.029);
  grp.add(fil);

  // Coffered ceiling: beams across (x) and front-to-back (z), with a cove bead each side at the foot.
  const parts: BufferGeometry[] = [];
  const bw = 0.12;
  const bd = 0.11;
  const ceilY = height;
  const zFar = wallZ + 0.2;
  const zNear = wallZ + sideLen;
  const xs = [-1.0, 0.0, 1.0];
  const zs = [wallZ + 0.95, wallZ + 1.9];
  const add = (w: number, h: number, d: number, x: number, y: number, z: number) => parts.push(uvBox(w, h, d, 0.8).translate(x, y, z));
  for (const x of xs) {
    add(bw, bd, zNear - zFar, x, ceilY - bd / 2, (zFar + zNear) / 2);
    for (const s of [-1, 1]) add(0.02, 0.018, zNear - zFar, x + s * (bw / 2 + 0.01), ceilY - bd + 0.02, (zFar + zNear) / 2);
  }
  for (const z of zs) {
    add(rightX - leftX - 0.4, bd * 0.86, bw, 0, ceilY - (bd * 0.86) / 2, z);
    for (const s of [-1, 1]) add(rightX - leftX - 0.4, 0.018, 0.02, 0, ceilY - bd * 0.86 + 0.02, z + s * (bw / 2 + 0.01));
  }
  // A wall beam (ceiling plate) just inside the crown on the side walls.
  for (const x of [leftX + 0.2 + bw / 2, rightX - 0.2 - bw / 2]) add(bw, bd * 0.7, zNear - wallZ - 0.2, x, ceilY - bd * 0.35, (wallZ + 0.2 + zNear) / 2);
  const beams = new Mesh(mergeGeometries(parts, false)!, walnutMat);
  beams.name = 'ceiling_beams';
  beams.receiveShadow = true;
  grp.add(beams);
  return grp;
}

/** LED-strip wash: a soft falloff from the top edge with rounded, uneven ends. */
function washTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const x = c.getContext('2d')!;
  const img = x.createImageData(256, 128);
  for (let v = 0; v < 128; v++) for (let u = 0; u < 256; u++) {
    const t = v / 127;
    const e = Math.min(u, 255 - u) / 255;
    const side = Math.min(1, e / 0.16);
    const k = Math.pow(1 - t, 1.9) * side * side * (3 - 2 * side) * (0.9 + 0.1 * Math.sin(u * 0.11) * Math.sin(u * 0.037 + 1));
    const i = (v * 256 + u) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
    img.data[i + 3] = Math.round(k * 255);
  }
  x.putImageData(img, 0, 0);
  return new CanvasTexture(c);
}

export function buildRoom(opts: { shadowMapSize: number; anisotropy: number }): Room {
  const g = new Group();
  g.name = 'room';

  // Single photos → albedo + derived normal/roughness (old-school PBR).
  const an = opts.anisotropy;
  const wallMat = new MeshStandardMaterial({ color: '#f0dde6' });
  applyPbr(wallMat, wallUrl, { normalStrength: 4, roughness: [0.78, 0.98], anisotropy: an });
  // Back wall: dark tongue-and-groove paneling, satin finish.
  // Bottle-green flocked fleur-de-lis damask paper above, walnut raised-panel wainscot below.
  const panelMat = new MeshStandardMaterial({ color: '#ffffff' });
  damaskWall(panelMat, an, ROOM);
  const wainMat = new MeshPhysicalMaterial({ color: '#ffffff', clearcoat: 0.12, clearcoatRoughness: 0.55, specularIntensity: 0.6 });
  applyPbr(wainMat, wainscotUrl, { normalStrength: 2.2, soften: 1, roughness: [0.55, 0.85], anisotropy: an });
  const walnutMat = new MeshPhysicalMaterial({ color: '#6a3c20', clearcoat: 0.12, clearcoatRoughness: 0.55, specularIntensity: 0.6 });
  applyPbr(walnutMat, woodUrl, { normalStrength: 1.2, soften: 2, roughness: [0.55, 0.82], anisotropy: an });
  const mouldMat = new MeshPhysicalMaterial({ color: '#a8643a', clearcoat: 0.15, clearcoatRoughness: 0.5, specularIntensity: 0.6 });
  applyPbr(mouldMat, woodUrl, { normalStrength: 1, soften: 2, roughness: [0.5, 0.78], anisotropy: an });
  const darkWalnut = new MeshPhysicalMaterial({ color: '#2a160c', roughness: 0.65, clearcoat: 0.1, clearcoatRoughness: 0.55 });
  const floorMat = new MeshStandardMaterial({ color: '#8a7a74' });
  applyPbr(floorMat, woodUrl, { normalStrength: 1.2, soften: 2, roughness: [0.55, 0.85], anisotropy: an });
  // Varnished wood: grain in the base layer, a glossy clearcoat on top.
  const deskMat = new MeshPhysicalMaterial({ color: '#ffffff', clearcoat: 0.15, clearcoatRoughness: 0.5, specularIntensity: 0.6, envMapIntensity: 0.8 });
  applyPbr(deskMat, woodUrl, { normalStrength: 1.2, soften: 2, roughness: [0.52, 0.82], anisotropy: an });
  // The desktop itself: old walnut planks with ring stains, scratches and worn varnish.
  // Oiled, worn finish: a faint satin sheen where hands rub, dry and matte in the scratches.
  const deskTopMat = new MeshPhysicalMaterial({ color: '#f4e6dc', clearcoat: 0.18, clearcoatRoughness: 0.45, specularIntensity: 0.65, envMapIntensity: 0.8 });
  applyPbr(deskTopMat, desktopUrl, { normalStrength: 2.2, roughness: [0.5, 0.88], anisotropy: an, repeat: [0.62, 1.24] });
  // Shelving and sill: procedural walnut, matte oil (no clearcoat), eased and worn arrises, end grain on cut ends.
  const shelfMat = oiledWood({ color: '#fff0e6', roughness: 1.04, bevel: 0.0035, wear: 0.006, specularIntensity: 0.5 });
  const shelfEndMat = oiledWood({ endGrain: true, roughness: 1.05, bevel: 0.002, wear: 0.002, specularIntensity: 0.35 });
  /** Boards in world space, merged into one long-grain mesh and one end-grain mesh per group. */
  const boards = (parts: { size: [number, number, number]; pos: [number, number, number]; grain?: 'x' | 'y' | 'z'; tint: string; seed: number }[], name: string) => {
    const sides = [];
    const ends = [];
    for (const p of parts) {
      const b = woodBoard(...p.size, { grain: p.grain, tint: p.tint, seed: p.seed });
      sides.push(b.sides.translate(...p.pos));
      ends.push(b.ends.translate(...p.pos));
    }
    const grp = new Group();
    grp.name = name;
    for (const [geo, m] of [[mergeWood(sides), shelfMat], [mergeWood(ends), shelfEndMat]] as const) {
      const mesh = new Mesh(geo, m);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      grp.add(mesh);
    }
    return grp;
  };
  const frameMat = new MeshPhysicalMaterial({ color: palette.windowFrame, roughness: 0.45, clearcoat: 0.4, clearcoatRoughness: 0.35 });

  const { wallZ, leftX, rightX, height, window: win } = ROOM;
  const t = 0.12;
  const wz = wallZ - t / 2;

  const floor = new Mesh(new PlaneGeometry(6, 6), floorMat);
  floor.geometry.attributes.uv.array.forEach((_v, i, arr) => ((arr as Float32Array)[i] *= 4));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, 1.5);
  floor.receiveShadow = true;
  floor.name = 'floor';
  g.add(floor);

  // Dark walnut boarded ceiling between coffer beams (see below the crown).
  const ceilMat = new MeshStandardMaterial({ color: '#5a4038' });
  applyPbr(ceilMat, woodUrl, { normalStrength: 1, soften: 2, roughness: [0.6, 0.85], anisotropy: an });
  const ceilGeo = new PlaneGeometry(6, 6);
  ceilGeo.attributes.uv.array.forEach((_v, i, arr) => ((arr as Float32Array)[i] *= 5));
  const ceiling = new Mesh(ceilGeo, ceilMat);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(0, height, 1.5);
  ceiling.receiveShadow = true;
  ceiling.name = 'ceiling';
  g.add(ceiling);

  // Back wall around the window opening (a real hole: the city is outside).
  const back = new Group();
  back.name = 'wall_back';
  back.add(box(win.x0 - leftX, height, t, panelMat, (leftX + win.x0) / 2, height / 2, wz, 1.1));
  back.add(box(rightX - win.x1, height, t, panelMat, (win.x1 + rightX) / 2, height / 2, wz, 1.1));
  back.add(box(win.x1 - win.x0, win.y0, t, panelMat, (win.x0 + win.x1) / 2, win.y0 / 2, wz, 1.1));
  back.add(box(win.x1 - win.x0, height - win.y1, t, panelMat, (win.x0 + win.x1) / 2, (win.y1 + height) / 2, wz, 1.1));
  g.add(back);
  g.add(box(t, height, 3.2, panelMat, leftX - t / 2, height / 2, wallZ + 1.6, 1.4, 'wall_left'));
  g.add(box(t, height, 3.2, panelMat, rightX + t / 2, height / 2, wallZ + 1.6, 1.4, 'wall_right'));

  // Walnut joinery over the paint: wainscot to chair-rail height, chair rail, pilasters
  // dividing the green into framed bays, picture rail and crown moulding.
  const WAIN = 1.12;
  const wainZ = wallZ + 0.008;
  const wainBox = (x0: number, x1: number, y0: number, y1: number) => {
    const m = box(x1 - x0, y1 - y0, 0.016, wainMat, (x0 + x1) / 2, (y0 + y1) / 2, wainZ, WAIN);
    m.name = 'wainscot';
    g.add(m);
  };
  wainBox(leftX, win.x0, 0, WAIN);
  wainBox(win.x1, rightX, 0, WAIN);
  wainBox(win.x0, win.x1, 0, win.y0 - 0.04);
  for (const side of [-1, 1]) {
    const x = side < 0 ? leftX + 0.008 : rightX - 0.008;
    const m = box(0.016, WAIN, 3.2, wainMat, x, WAIN / 2, wallZ + 1.6, WAIN);
    g.add(m);
  }
  const rail = (y: number, h: number, d: number) => {
    g.add(box(win.x0 - leftX, h, d, walnutMat, (leftX + win.x0) / 2, y, wallZ + d / 2, 0.8));
    g.add(box(rightX - win.x1, h, d, walnutMat, (win.x1 + rightX) / 2, y, wallZ + d / 2, 0.8));
  };
  rail(WAIN + 0.02, 0.05, 0.04); // chair rail
  rail(2.56, 0.04, 0.03); // picture rail
  g.add(box(rightX - leftX, 0.1, 0.03, walnutMat, (leftX + rightX) / 2, 0.05, wallZ + 0.02, 0.8)); // skirting
  for (const x of [win.x1 + 0.05, 1.02, rightX - 0.05]) {
    g.add(box(0.07, height - WAIN - 0.2, 0.026, walnutMat, x, (WAIN + height - 0.14) / 2, wallZ + 0.013, 0.8));
    // Fluted face + capital and base blocks on each pilaster.
    for (const dx of [-0.018, 0, 0.018]) g.add(box(0.006, height - WAIN - 0.36, 0.004, darkWalnut, x + dx, (WAIN + height - 0.14) / 2, wallZ + 0.028, 0.8));
    g.add(box(0.1, 0.06, 0.04, walnutMat, x, 2.5, wallZ + 0.02, 0.8));
    g.add(box(0.1, 0.07, 0.04, walnutMat, x, WAIN + 0.08, wallZ + 0.02, 0.8));
  }
  // Raised picture-frame mouldings box the green into panels, like old library joinery.
  const moulding = (x0: number, x1: number, y0: number, y1: number) => {
    const s = 0.028;
    const z = wallZ + 0.012;
    g.add(box(x1 - x0, s, 0.024, mouldMat, (x0 + x1) / 2, y1 - s / 2, z, 0.6));
    g.add(box(x1 - x0, s, 0.024, mouldMat, (x0 + x1) / 2, y0 + s / 2, z, 0.6));
    g.add(box(s, y1 - y0 - 2 * s, 0.024, mouldMat, x0 + s / 2, (y0 + y1) / 2, z, 0.6));
    g.add(box(s, y1 - y0 - 2 * s, 0.024, mouldMat, x1 - s / 2, (y0 + y1) / 2, z, 0.6));
    // Inner bead in a darker stain.
    const b = 0.008;
    g.add(box(x1 - x0 - 2 * s, b, 0.008, darkWalnut, (x0 + x1) / 2, y1 - s - b / 2, z + 0.004, 0.6));
    g.add(box(x1 - x0 - 2 * s, b, 0.008, darkWalnut, (x0 + x1) / 2, y0 + s + b / 2, z + 0.004, 0.6));
    g.add(box(b, y1 - y0 - 2 * s - 2 * b, 0.008, darkWalnut, x0 + s + b / 2, (y0 + y1) / 2, z + 0.004, 0.6));
    g.add(box(b, y1 - y0 - 2 * s - 2 * b, 0.008, darkWalnut, x1 - s - b / 2, (y0 + y1) / 2, z + 0.004, 0.6));
  };
  moulding(win.x1 + 0.13, 0.94, WAIN + 0.18, 2.46);
  moulding(1.1, rightX - 0.13, WAIN + 0.18, 2.46);
  moulding(leftX + 0.08, win.x0 - 0.12, WAIN + 0.18, 2.46);
  // Dentil row under the crown and a carved corbel over the centre bay.
  for (let x = leftX + 0.03; x < rightX; x += 0.05) {
    if (x > win.x0 - 0.05 && x < win.x1 + 0.05) continue;
    g.add(box(0.026, 0.035, 0.03, walnutMat, x, height - 0.16, wallZ + 0.03, 0.4));
  }
  g.add(box(rightX - leftX, 0.025, 0.05, darkWalnut, (leftX + rightX) / 2, height - 0.19, wallZ + 0.025, 0.8));
  g.add(buildCrownAndCeiling(walnutMat, darkWalnut));
  const corbel = new Group();
  corbel.add(box(0.16, 0.05, 0.08, walnutMat, 0, 0, 0, 0.5));
  corbel.add(box(0.12, 0.06, 0.07, walnutMat, 0, -0.05, -0.005, 0.5));
  corbel.add(box(0.07, 0.05, 0.06, walnutMat, 0, -0.1, -0.01, 0.5));
  const rosette = new Mesh(new SphereGeometry(0.03, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), walnutMat);
  rosette.position.set(0, -0.05, 0.03);
  corbel.add(rosette);
  corbel.position.set(0.27, height - 0.24, wallZ + 0.04);
  g.add(corbel);

  // Window: frame, mullions, sill and a faintly reflective pane.
  const fw = 0.06;
  const wx = (win.x0 + win.x1) / 2;
  const wy = (win.y0 + win.y1) / 2;
  const ww = win.x1 - win.x0;
  const wh = win.y1 - win.y0;
  const fz = wallZ - 0.05;
  const frame = new Group();
  frame.name = 'window_frame';
  const rbox = (w: number, h: number, d: number, mat: MeshStandardMaterial, x: number, y: number, z: number, r = 0.008) => {
    const m = new Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  };
  frame.add(rbox(ww, fw, 0.09, frameMat, wx, win.y0 + fw / 2, fz));
  frame.add(rbox(ww, fw, 0.09, frameMat, wx, win.y1 - fw / 2, fz));
  frame.add(rbox(fw, wh, 0.09, frameMat, win.x0 + fw / 2, wy, fz));
  frame.add(rbox(fw, wh, 0.09, frameMat, win.x1 - fw / 2, wy, fz));
  for (const k of [1 / 3, 2 / 3]) frame.add(rbox(0.032, wh, 0.05, frameMat, win.x0 + ww * k, wy, fz, 0.01));
  frame.add(rbox(ww, 0.032, 0.05, frameMat, wx, win.y0 + wh * 0.66, fz, 0.01));
  frame.add(boards([{ size: [ww + 0.16, 0.036, 0.2], pos: [wx, win.y0 - 0.018, wallZ + 0.05], tint: '#f0dccb', seed: 7 }], 'window_sill'));
  g.add(frame);
  const pane = new Mesh(
    new PlaneGeometry(ww, wh),
    // It mirrors the room, not the bare lights: the kana sign's own lamp sat on the pane as a cyan blob.
    noGlint(new MeshPhysicalMaterial({ color: '#000000', roughness: 0.34, metalness: 0, specularIntensity: 0.3, transparent: true, opacity: 1, depthWrite: false, envMapIntensity: 0.35, blending: AdditiveBlending })),
  );
  pane.position.set(wx, wy, fz - 0.01);
  pane.name = 'window_glass';
  g.add(pane);

  // Desk
  const [dx0, dx1] = ROOM.deskX;
  const dDepth = ROOM.deskFront - wallZ;
  const dz = (ROOM.deskFront + wallZ) / 2;
  const desk = new Group();
  desk.name = 'desk';
  desk.add(box(dx1 - dx0, 0.05, dDepth - 0.025, deskTopMat, (dx0 + dx1) / 2, ROOM.deskTop - 0.025, dz - 0.0125, 1, 'desk_top'));
  const nose = new Mesh(new CylinderGeometry(0.025, 0.025, dx1 - dx0, 32), deskMat);
  nose.rotation.z = Math.PI / 2;
  nose.position.set((dx0 + dx1) / 2, ROOM.deskTop - 0.025, ROOM.deskFront - 0.025);
  nose.castShadow = true;
  nose.receiveShadow = true;
  desk.add(nose);
  // Crafted walnut base: drawer pedestals, plinth, mouldings, apron drawer (see deskBase.ts).
  desk.add(buildDeskBase({
    x0: dx0, x1: dx1, underY: ROOM.deskTop - 0.05, front: ROOM.deskFront, back: wallZ,
    pedX: [dx0 + 0.25, dx1 - 0.25], pedW: 0.46, darkWalnut,
  }));
  g.add(desk);

  // Desk mat under the keyboard (ChatGPT-generated texture).
  const feltMat = new MeshStandardMaterial({ roughness: 0.95, color: '#a9c8a8' });
  applyPbr(feltMat, deskmatUrl, { normalStrength: 5, roughness: [0.85, 1], anisotropy: an });
  feltMat.map!.wrapS = feltMat.map!.wrapT = 1001; // ClampToEdge: the mat has a border
  // A real 3 mm pad with rounded corners and a stitched rubber edge, sized (same aspect as the art) so the
  // keyboard and mouse sit on it and the sketchbook, notes, die and duck sit clear of it on the walnut.
  const MW = 0.645;
  const MD = 0.277;
  const MT = 0.003;
  const mr = 0.014;
  const padShape = new Shape();
  padShape.moveTo(-MW / 2 + mr, -MD / 2);
  padShape.lineTo(MW / 2 - mr, -MD / 2);
  padShape.quadraticCurveTo(MW / 2, -MD / 2, MW / 2, -MD / 2 + mr);
  padShape.lineTo(MW / 2, MD / 2 - mr);
  padShape.quadraticCurveTo(MW / 2, MD / 2, MW / 2 - mr, MD / 2);
  padShape.lineTo(-MW / 2 + mr, MD / 2);
  padShape.quadraticCurveTo(-MW / 2, MD / 2, -MW / 2, MD / 2 - mr);
  padShape.lineTo(-MW / 2, -MD / 2 + mr);
  padShape.quadraticCurveTo(-MW / 2, -MD / 2, -MW / 2 + mr, -MD / 2);
  const padGeo = new ExtrudeGeometry(padShape, { depth: MT - 0.001, bevelEnabled: true, bevelThickness: 0.0005, bevelSize: 0.0006, bevelSegments: 2, curveSegments: 6 });
  // Caps (group 0) take the art across the whole top: map shape coords to 0..1.
  const capRange = padGeo.groups[0];
  const puv = padGeo.attributes.uv;
  const ppos = padGeo.attributes.position;
  for (let i = capRange.start; i < capRange.start + capRange.count; i++) puv.setXY(i, ppos.getX(i) / MW + 0.5, ppos.getY(i) / MD + 0.5);
  padGeo.rotateX(-Math.PI / 2);
  const edgeMat = new MeshStandardMaterial({ color: '#16120f', roughness: 0.85 });
  const mat = new Mesh(padGeo, [feltMat, edgeMat]);
  mat.position.set(0.1475, ROOM.deskTop + 0.0007, 0.29);
  mat.castShadow = true;
  mat.receiveShadow = true;
  mat.name = 'deskmat';
  g.add(mat);

  // Shelves on the right: three walnut boards through-housed in a wall-hung upright, each board cut from a
  // different part of the log (own tone and figure), their ends proud of the upright to show the end grain.
  const sd = ROOM.shelfDepth;
  const sz = wallZ + sd / 2;
  const [rx0, rx1] = ROOM.shelfRightX;
  const ST = 0.032;
  const UT = 0.026;
  const tints = ['#ffffff', '#ecd8c8', '#fff0e2'];
  const shelfParts: Parameters<typeof boards>[0] = [ROOM.shelfLow, ROOM.shelfHigh, 2.06].map((y, k) => {
    const x0 = rx0 - UT / 2 - 0.022;
    return { size: [rx1 - x0, ST, sd] as [number, number, number], pos: [(x0 + rx1) / 2, y - ST / 2, sz] as [number, number, number], tint: tints[k], seed: 11 + k * 5 };
  });
  const uy0 = ROOM.shelfLow - 0.09;
  const uy1 = 2.06 - ST;
  shelfParts.push({ size: [UT, uy1 - uy0, sd - 0.012], pos: [rx0, (uy0 + uy1) / 2, sz - 0.006], grain: 'y', tint: '#e6cfbc', seed: 31 });
  const shelves = boards(shelfParts, 'shelves');
  g.add(shelves);

  // Desk lamp (warm practical light) by the window.
  // Jointed desk lamp: weighted base, two arms with knuckles, bell shade with a pale inside.
  const lampMat = new MeshPhysicalMaterial({ color: '#25211e', roughness: 0.38, metalness: 0.75, clearcoat: 0.45, clearcoatRoughness: 0.35 });
  const brassLamp = new MeshPhysicalMaterial({ color: '#c8964a', roughness: 0.42, metalness: 1 });
  const lamp = new Group();
  lamp.name = 'lamp';
  const lx = -1.2;
  const lz = -0.12;
  const dy = ROOM.deskTop;
  const base = new Mesh(
    new LatheGeometry([[0, 0], [0.078, 0], [0.08, 0.006], [0.07, 0.018], [0.03, 0.03], [0.014, 0.034], [0, 0.034]].map(([x, y]) => new Vector2(x, y)), 48),
    lampMat,
  );
  base.position.set(lx, dy, lz);
  const rod = (a: Vector3, b: Vector3, r: number) => {
    const m = new Mesh(new CylinderGeometry(r, r, a.distanceTo(b), 16), lampMat);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), b.clone().sub(a).normalize());
    m.castShadow = true;
    return m;
  };
  const p0 = new Vector3(lx, dy + 0.034, lz);
  const p1 = new Vector3(lx + 0.06, dy + 0.29, lz - 0.03);
  const p2 = new Vector3(lx - 0.06, dy + 0.43, lz + 0.03);
  const knuckle = (p: Vector3) => {
    const k = new Mesh(new SphereGeometry(0.014, 20, 14), brassLamp);
    k.position.copy(p);
    return k;
  };
  // The shade turns toward the left CRT so the lamp throws a warm pool over it and the wall behind.
  const lampAim = new Vector3(-0.6, dy + 0.2, -0.3);
  const shadeDir = lampAim.clone().sub(p2).normalize().add(new Vector3(0, -0.4, 0)).normalize();
  const shadeProfile = [[0.014, 0.0], [0.03, -0.018], [0.06, -0.07], [0.082, -0.1], [0.086, -0.108]].map(([x, y]) => new Vector2(x, y));
  const enamel = new MeshPhysicalMaterial({ color: '#1d2a22', roughness: 0.5, metalness: 0.15, clearcoat: 0.7, clearcoatRoughness: 0.32, envMapIntensity: 0.5, side: DoubleSide });
  const shadeOut = new Mesh(new LatheGeometry(shadeProfile, 48), enamel);
  const shadeIn = new Mesh(
    new LatheGeometry(shadeProfile.map((v) => new Vector2(v.x - 0.002, v.y)), 48),
    new MeshStandardMaterial({ color: '#efe6d4', emissive: '#ff9c44', emissiveIntensity: 0.55, roughness: 0.85, side: DoubleSide }),
  );
  const shade = new Group();
  shade.add(shadeOut, shadeIn);
  shade.position.copy(p2);
  shade.quaternion.setFromUnitVectors(new Vector3(0, -1, 0), shadeDir);
  shadeOut.castShadow = true;
  // Rolled brass rim on the shade and a socket collar.
  const rim = new Mesh(new TorusGeometry(0.086, 0.0032, 10, 64).rotateX(Math.PI / 2), brassLamp);
  rim.position.y = -0.108;
  const collar = new Mesh(new CylinderGeometry(0.017, 0.017, 0.03, 24), brassLamp);
  collar.position.y = -0.012;
  shade.add(rim, collar);
  // The beam itself, hanging in the dusty air between the shade and the left CRT.
  const beam = lightCone(0.8, 0.078, 0.52, '#ffa858', 0.75, { floorY: dy, wallZ });
  beam.mesh.position.y = -0.1;
  shade.add(beam.mesh);
  // Filament bulb: warm glass globe with a brighter core.
  const bulb = new Mesh(new SphereGeometry(0.022, 20, 14), new MeshBasicMaterial({ color: new Color('#ffb45a').multiplyScalar(1.7), toneMapped: false }));
  bulb.position.copy(p2).addScaledVector(shadeDir, 0.06);
  const core = new Mesh(new SphereGeometry(0.008, 12, 8), new MeshBasicMaterial({ color: new Color('#ffdca2').multiplyScalar(2.4), toneMapped: false }));
  core.position.copy(bulb.position);
  base.castShadow = true;
  // Balance springs beside the lower arm, a rocker switch on the base and a cloth flex.
  const springMat = new MeshStandardMaterial({ color: '#8a8478', metalness: 0.9, roughness: 0.35 });
  const spring = (a: Vector3, b: Vector3) => {
    const pts: Vector3[] = [];
    const turns = 26;
    const ax = b.clone().sub(a);
    const side = new Vector3(0, 0, 1).cross(ax).normalize();
    const up2 = ax.clone().cross(side).normalize();
    for (let i = 0; i <= turns * 8; i++) {
      const k = i / (turns * 8);
      const an = k * turns * Math.PI * 2;
      pts.push(a.clone().addScaledVector(ax, k).addScaledVector(side, Math.cos(an) * 0.0045).addScaledVector(up2, Math.sin(an) * 0.0045));
    }
    return new Mesh(new TubeGeometry(new CatmullRomCurve3(pts), turns * 8, 0.0008, 4, false), springMat);
  };
  const off = new Vector3(0.012, 0, 0.012);
  const sp = spring(p0.clone().add(off).add(new Vector3(0, 0.04, 0)), p0.clone().lerp(p1, 0.7).add(off));
  const sw = new Mesh(new BoxGeometry(0.018, 0.008, 0.012), new MeshStandardMaterial({ color: '#111', roughness: 0.4 }));
  sw.position.set(lx + 0.045, dy + 0.017, lz + 0.03);
  sw.rotation.set(0.2, 0.6, -0.4);
  const flexPts = [new Vector3(lx - 0.05, dy + 0.012, lz - 0.05), new Vector3(lx - 0.1, dy + 0.004, lz - 0.12), new Vector3(lx - 0.06, dy + 0.004, ROOM.wallZ + 0.06), new Vector3(lx + 0.05, dy - 0.03, ROOM.wallZ + 0.03)];
  const flex = new Mesh(new TubeGeometry(new CatmullRomCurve3(flexPts), 40, 0.0028, 6, false), new MeshStandardMaterial({ color: '#5a3a22', roughness: 0.85 }));
  lamp.add(base, rod(p0, p1, 0.0065), rod(p1, p2, 0.0055), knuckle(p0), knuckle(p1), knuckle(p2), shade, bulb, core, sp, sw, flex);
  g.add(lamp);

  // Framed Lofoten print above the CRT wall, lit by a brass picture light.
  // Gilded oil painting (portrait) above the CRT wall.
  const printW = 0.2;
  const printH = 0.3;
  const fb = 0.05;
  // Right flank of the gallery over the CRT wall: hung from the picture rail, its top on the same line (2.25 m) as
  // the big centre print and the lich beside it (souvenirs.ts), close in to the centre piece.
  const PX = 0.56;
  const PY = 2.25 - printH / 2 - fb;
  const print = framedArt(paintingUrl, printW, printH, { style: 'gilt', moulding: fb, hangFrom: 2.56 - PY, relief: 1.0 });
  print.name = 'painting_knight';
  print.position.set(PX, PY, wallZ + 0.03);
  g.add(print);
  const brassP = new MeshPhysicalMaterial({ color: '#c8964a', roughness: 0.42, metalness: 1 });
  const picLight = new Mesh(new CylinderGeometry(0.011, 0.011, 0.15, 20), brassP);
  picLight.rotation.z = Math.PI / 2;
  picLight.position.set(PX, PY + printH / 2 + fb + 0.035, wallZ + 0.09);
  const picArm = new Mesh(new CylinderGeometry(0.004, 0.004, 0.08, 10), brassP);
  picArm.rotation.x = Math.PI / 2 - 0.4;
  picArm.position.set(PX, PY + printH / 2 + fb + 0.02, wallZ + 0.05);
  const picGlow = new Mesh(new BoxGeometry(0.12, 0.004, 0.008), new MeshBasicMaterial({ color: new Color('#ffcf7e').multiplyScalar(1.5), toneMapped: false }));
  picGlow.position.set(PX, picLight.position.y - 0.012, wallZ + 0.09);
  g.add(picLight, picArm, picGlow);
  const picSpot = new SpotLight('#ffc46a', 1.4, 0.9, 0.95, 1, 1.4);
  picSpot.position.copy(picGlow.position);
  picSpot.target.position.set(PX, PY - 0.04, wallZ);
  g.add(picSpot, picSpot.target);

  // Curtains live in their own module.
  const curtains = buildCurtains(win, wallZ);
  g.add(curtains.group);

  // Warm LED strips under the shelf boards; one shared light for the strip under the upper board, which lights the
  // lower shelf. A strip only throws light downward, so this is a near-hemispherical spot hung just under the board:
  // the old omni point light sat in front of the leaning prints (washing them out like screens) and leaked up through
  // the board onto the upper shelf's props.
  const shelfLight = new SpotLight(palette.shelfGlow, 1.0, 1.9, 1.5, 0.2, 2);
  shelfLight.position.set((rx0 + rx1) / 2 - 0.1, ROOM.shelfHigh - ST - 0.025, wallZ + sd - 0.04);
  shelfLight.target.position.set(shelfLight.position.x, ROOM.shelfLow - 0.4, shelfLight.position.z);
  g.add(shelfLight, shelfLight.target);
  for (const y of [ROOM.shelfLow, ROOM.shelfHigh]) {
    const strip = new Mesh(new BoxGeometry(rx1 - rx0 - 0.04, 0.004, 0.008), new MeshBasicMaterial({ color: new Color('#ffe090').multiplyScalar(1.15), toneMapped: false }));
    strip.position.set((rx0 + rx1) / 2, y - 0.033, wallZ + sd - 0.04);
    g.add(strip);
  }
  // The upper bay has its own strip in the cove's violet, so its props stand against a glow instead of
  // a black hole. Painted light (additive gradients on the wall and the boards), not another real one:
  // a light costs every material in the room, a gradient costs its own pixels.
  const violet = new Mesh(new BoxGeometry(rx1 - rx0 - 0.04, 0.004, 0.008), new MeshBasicMaterial({ color: new Color('#b06aff').multiplyScalar(1.7), toneMapped: false }));
  violet.position.set((rx0 + rx1) / 2, 2.06 - 0.033, wallZ + sd - 0.04);
  g.add(violet);
  const washTex = washTexture();
  // Two coats: one multiplies the surface's own light (so the damask and the grain show in it), and a
  // faint additive one for the haze right under the strip.
  const wash = (w: number, h: number, color: string, gain: number, haze: number, setup: (m: Mesh) => void) => {
    for (const [k, blend] of [[gain, lightBlend], [haze, glowBlend]] as const) {
      const m = new Mesh(new PlaneGeometry(w, h), blend(new MeshBasicMaterial({ map: washTex, color: new Color(color).multiplyScalar(k), toneMapped: false, polygonOffset: true, polygonOffsetFactor: -3 })));
      setup(m);
      m.name = 'led_wash';
      m.renderOrder = blend === lightBlend ? 1 : 2;
      g.add(m);
    }
  };
  const bayX = (rx0 + rx1) / 2;
  const bayW = rx1 - rx0 - 0.01;
  // Wall behind each bay, bright under the strip and gone by the board below; then each board's top.
  const bays: [number, number, string, number, number][] = [
    [2.06 - ST, ROOM.shelfHigh, '#a04cff', 34, 0.11],
    [ROOM.shelfHigh - ST, ROOM.shelfLow, '#ffb060', 7, 0.03],
    [ROOM.shelfLow - ST, WAIN + 0.05, '#ffb060', 9, 0.03],
  ];
  for (const [yTop, yBottom, color, gain, haze] of bays) {
    wash(bayW, yTop - yBottom, color, gain, haze, (m) => m.position.set(bayX, (yTop + yBottom) / 2, wallZ + 0.0035));
    wash(bayW, sd - 0.01, color, gain * 0.3, haze * 0.3, (m) => {
      m.rotation.x = -Math.PI / 2;
      m.rotation.z = Math.PI;
      m.position.set(bayX, yBottom + 0.0015, wallZ + sd / 2);
    });
  }

  // Old-school AO decals: soft dark gradients where surfaces meet.
  const aoMat = new MeshBasicMaterial({ map: gradientTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const aoStrip = (w: number, h: number, setup: (m: Mesh) => void, opacity = 0.6) => {
    const m = new Mesh(new PlaneGeometry(w, h), aoMat.clone());
    (m.material as MeshBasicMaterial).opacity = opacity;
    setup(m);
    m.renderOrder = 1;
    g.add(m);
  };
  const deskW = dx1 - dx0;
  // Wall just above the desk, and the desk just in front of the wall.
  aoStrip(deskW, 0.11, (m) => m.position.set((dx0 + dx1) / 2, ROOM.deskTop + 0.055, wallZ + 0.002), 0.55);
  aoStrip(deskW, 0.14, (m) => {
    m.geometry.rotateX(-Math.PI / 2);
    m.geometry.rotateY(Math.PI);
    m.position.set((dx0 + dx1) / 2, ROOM.deskTop + 0.0015, wallZ + 0.07);
  }, 0.5);
  // Under each shelf board.
  for (const y of [ROOM.shelfLow, ROOM.shelfHigh, 2.06]) {
    aoStrip(rx1 - rx0, 0.12, (m) => {
      m.geometry.rotateZ(Math.PI);
      m.position.set((rx0 + rx1) / 2, y - 0.03 - 0.06, wallZ + 0.002);
    }, 0.45);
  }
  // A spot (one shadow map instead of a point light's six) with a soft but visible edge.
  const LAMP_I = 4.2;
  const lampLight = new SpotLight('#ffa048', LAMP_I, 4, 0.62, 0.5, 1.7);
  lampLight.position.copy(bulb.position).addScaledVector(shadeDir, 0.03);
  lampLight.target.position.copy(lampAim);
  g.add(lampLight.target);
  lampLight.castShadow = true;
  lampLight.shadow.mapSize.set(512, 512);
  lampLight.shadow.bias = -0.002;
  lampLight.shadow.radius = 9;
  g.add(lampLight);

  // Sun through the window (direction from suncalc), plus sky ambient and a soft room fill.
  const sun = new DirectionalLight('#ffffff', 0);
  const sunTarget = new Vector3(-0.4, 0.95, -0.1);
  sun.target.position.copy(sunTarget);
  sun.castShadow = true;
  sun.shadow.mapSize.set(opts.shadowMapSize, opts.shadowMapSize);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 5;
  const sc = sun.shadow.camera;
  sc.left = -2.8; sc.right = 2.8; sc.top = 2.6; sc.bottom = -2.6; sc.near = 0.5; sc.far = 14;
  sun.name = 'sun';
  g.add(sun, sun.target);

  const hemi = new HemisphereLight(palette.hemiSky, palette.hemiGround, 0.5);
  g.add(hemi);

  // Warm overhead key (practical bounce), stronger by day, lamp-coloured at night.
  const key = new SpotLight(palette.key, 8, 5, 0.85, 1, 1.4);
  key.position.set(-0.4, 2.4, 1.4);
  key.target.position.set(-0.05, ROOM.deskTop, -0.1);
  key.castShadow = true;
  key.shadow.mapSize.set(opts.shadowMapSize / 2, opts.shadowMapSize / 2);
  key.shadow.bias = -0.0005;
  key.shadow.normalBias = 0.02;
  key.shadow.radius = 8;
  g.add(key, key.target);

  const fill = new DirectionalLight(palette.fill, 0.85);
  fill.position.set(1.5, 1.6, 3.5);
  g.add(fill);

  // Cool violet sky fill from the window side, so the shadows go dusky instead of brown.
  const skyFill = new DirectionalLight(palette.duskViolet, 0.5);
  skyFill.position.set(-3.2, 1.9, 0.9);
  skyFill.name = 'fill_window_violet';
  g.add(skyFill);

  // Screen-side rim on the club chair and throw: the foreground reads as a silhouette with a lit edge.
  const chairRim = new SpotLight('#a4b0ff', 3.2, 3, 0.42, 0.85, 2);
  chairRim.position.set(0.15, 1.3, 0.6);
  chairRim.target.position.set(0.42, 0.8, 1.9);
  chairRim.name = 'rim_chair';
  g.add(chairRim, chairRim.target);

  // Violet cove light: an LED strip on the chair rail behind the CRT stack grazes up the damask bay,
  // so the tubes stand in silhouette against a purple glow and the flock pattern catches the light.
  const COVE_I = 9;
  const cove = new SpotLight('#8a3cff', COVE_I, 2.0, 1.15, 0.9, 1.5);
  cove.position.set(0.32, WAIN + 0.07, wallZ + 0.09);
  cove.target.position.set(0.32, 2.5, wallZ - 0.05);
  cove.name = 'cove_violet';
  g.add(cove, cove.target);
  const coveStrip = new Mesh(new BoxGeometry(1.2, 0.006, 0.01), new MeshBasicMaterial({ color: new Color('#9a5cff').multiplyScalar(2.2), toneMapped: false }));
  coveStrip.position.set(0.32, WAIN + 0.05, wallZ + 0.035);
  g.add(coveStrip);

  // Soft bounce, no shadows: the lamp, screens and fairy lights spilling back off the floorboards, the desk and
  // the room behind the camera. They hold the walnut desk front, the drawers, the floor, the chair's back and the
  // crown/ceiling up out of black at night, warm and dim, without touching the practicals themselves.
  const floorBounce = new PointLight('#ffad78', 0, 2.8, 1.5);
  floorBounce.position.set(-0.1, 0.3, 0.95);
  floorBounce.name = 'bounce_floor';
  // Room + crown bounce share one light, high and behind the camera (one fewer light in every shader).
  const roomBounce = new PointLight('#ffaa72', 0, 3.6, 1.4);
  roomBounce.position.set(0.35, height - 0.7, 1.9);
  roomBounce.name = 'bounce_room';
  g.add(floorBounce, roomBounce);

  const tmpC = new Color();
  const lampC = new Color(palette.lamp);
  const duskC = new Color(palette.duskViolet);
  let lampOn = true;
  const bulbMat = bulb.material as MeshBasicMaterial;
  const bulbOn = bulbMat.color.clone();
  return {
    group: g,
    sun,
    lamp: lampLight,
    lampGroup: lamp,
    toggleLamp() {
      lampOn = !lampOn;
      lampLight.intensity = lampOn ? LAMP_I : 0;
      beam.mesh.visible = lampOn;
      bulbMat.color.copy(bulbOn).multiplyScalar(lampOn ? 1 : 0.02);
      return lampOn;
    },
    applySky(s: SkyState) {
      curtains.applySky(s);
      const up = s.sunDir.y > -0.03;
      sun.position.copy(sunTarget).addScaledVector(s.sunDir, 9);
      sun.color.copy(s.sunColor);
      sun.intensity = up ? s.sunIntensity * (1 - s.cloud * 0.75) * 1.7 : 0;
      // castShadow stays on: toggling it changes the shadow-light count and recompiles every shader.
      // Its map is re-rendered by the ShadowScheduler only when the sun has moved noticeably.
      hemi.color.copy(s.zenith).lerp(s.horizon, 0.5).lerp(lampC, 0.18).lerp(duskC, 0.4 + 0.2 * s.night);
      hemi.intensity = 0.32 + s.ambient * 0.36;
      skyFill.intensity = 0.15 + 0.25 * s.night;
      // The cove reads best once the daylight goes; by day it's a faint tint.
      cove.intensity = COVE_I * (0.35 + 0.65 * Math.max(s.night, 1 - s.sunIntensity / 4));
      beam.setStrength(0.4 + 0.6 * Math.max(s.night, 1 - s.sunIntensity / 4));
      key.color.copy(tmpC.copy(s.horizon).lerp(lampC, 0.55)).lerp(lampC, s.night);
      key.intensity = (4.2 + 4.5 * (1 - s.night)) * 0.8;
      // Bounce rises as the daylight goes, so the low walnut never sinks to black.
      const lampK = lampOn ? 1 : 0.35;
      floorBounce.intensity = (0.75 + 1.7 * s.night) * lampK * 0.8;
      roomBounce.intensity = (0.8 + 1.55 * s.night) * (0.6 + 0.4 * lampK) * 0.8;
    },
  };
}
