import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, Euler, ExtrudeGeometry, Group, Matrix4, Mesh,
  MeshStandardMaterial, Path, Quaternion, Shape, SphereGeometry, TorusGeometry, Vector3, type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { agedBrass, oiledWood, woodBoard, woodify } from '../render/woodTex';

/**
 * The base of the walnut writing desk: two pedestals of graduated drawers (raised-panel fronts, cock-beading,
 * brass bail pulls, keyhole escutcheons), turned quarter columns on the front corners, a recessed plinth with a
 * base moulding, a cove moulding under the desktop, and a centre apron drawer between the pedestals with shaped
 * corner brackets. Everything is merged into one mesh per material so the whole base costs a handful of draw calls.
 *
 * Material: satin-oiled walnut (src/render/woodTex.ts) with eased, hand-worn arrises. Drawer fronts are built
 * frame-and-panel, so the grain runs up the stiles and across the rails; raised-panel bevels take a darker
 * stain; pulls and escutcheons are aged brass with mottled tarnish.
 */
export interface DeskBaseOpts {
  x0: number;
  x1: number;
  /** Underside of the desktop. */
  underY: number;
  /** Front edge of the desktop. */
  front: number;
  /** Back wall. */
  back: number;
  /** Centres of the two pedestals along x. */
  pedX: [number, number];
  pedW: number;
  darkWalnut: MeshStandardMaterial;
}

/** Adds a flat (or slope-darkened) vertex colour so geometry can join a vertex-coloured bucket. */
function tinted(geo: BufferGeometry, tint: Color, darkenSlopes = 0): BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.attributes.position.count;
  const nrm = g.attributes.normal;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const k = darkenSlopes > 0 && nrm.getZ(i) < 0.97 ? 1 - darkenSlopes : 1;
    c.set([tint.r * k, tint.g * k, tint.b * k], i * 3);
  }
  g.setAttribute('color', new BufferAttribute(c, 3));
  return g;
}

export function buildDeskBase(o: DeskBaseOpts): Group {
  // Satin oil: lower roughness than the matte shelving, a soft sheen where light rakes across.
  const wood = oiledWood({ roughness: 0.8, bevel: 0.0022, wear: 0.0035, specularIntensity: 0.62, envMapIntensity: 0.9 });
  const brass = agedBrass();
  const WHITE = new Color('#ffffff');
  const BEAD = new Color('#b8988a'); // cock-beading and mouldings: a shade darker than the fronts
  const keyhole = new MeshStandardMaterial({ color: '#0a0705', roughness: 0.9 });
  const buckets = new Map<Material, BufferGeometry[]>();
  const m4 = new Matrix4();
  const q = new Quaternion();
  const e = new Euler();
  const one = new Vector3(1, 1, 1);
  const put = (geo: BufferGeometry, mat: Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
    q.setFromEuler(e.set(rx, ry, rz));
    m4.compose(new Vector3(x, y, z), q, one);
    const g = (geo.index ? geo.toNonIndexed() : geo).applyMatrix4(m4);
    if (geo.index) geo.dispose();
    const keep = mat === wood ? ['position', 'normal', 'uv', 'aEdge', 'color'] : mat === brass ? ['position', 'normal', 'uv', 'color'] : ['position', 'normal', 'uv'];
    for (const k of Object.keys(g.attributes)) if (!keep.includes(k)) g.deleteAttribute(k);
    let list = buckets.get(mat);
    if (!list) buckets.set(mat, (list = []));
    list.push(g);
  };
  let seed = 1;
  /** Each piece of timber gets its own tone, within a few percent. */
  const tone = () => {
    const r = Math.sin(seed * 91.7) * 0.5 + 0.5;
    return new Color().setRGB(0.9 + r * 0.12, 0.88 + r * 0.12, 0.86 + r * 0.12);
  };
  /** Plain (non-wood) box, e.g. dark reveals and the plinth. */
  const boxAt = (w: number, h: number, d: number, mat: Material, x: number, y: number, z: number) => put(new BoxGeometry(w, h, d), mat, x, y, z);
  /** A walnut board with the grain along `grain` (default: its longest side). */
  const board = (w: number, h: number, d: number, x: number, y: number, z: number, grain?: 'x' | 'y' | 'z', tint?: Color) => {
    const b = woodBoard(w, h, d, { grain, tint: tint ?? tone(), seed: seed++ });
    put(b.sides, wood, x, y, z);
    put(b.ends, wood, x, y, z);
  };
  /** Wooden rod along x (or along z with `alongZ`), grain along its length. */
  const rod = (len: number, r: number, x: number, y: number, z: number, alongZ = false, seg = 8) =>
    put(woodify(new CylinderGeometry(r, r, len, seg), BEAD, [2 * Math.PI * r, len], true), wood, x, y, z, alongZ ? Math.PI / 2 : 0, 0, alongZ ? 0 : Math.PI / 2);

  /** Raised panel facing +z: a flat field with a bevelled chamfer down to the board, centred on (x, y), back at z. */
  const raisedPanel = (w: number, h: number, x: number, y: number, z: number, ry = 0, bevel = 0.011) => {
    const s = new Shape();
    const hw = w / 2 - bevel;
    const hh = h / 2 - bevel;
    s.moveTo(-hw, -hh);
    s.lineTo(hw, -hh);
    s.lineTo(hw, hh);
    s.lineTo(-hw, hh);
    s.closePath();
    const geo = new ExtrudeGeometry(s, { depth: 0.002, bevelEnabled: true, bevelThickness: 0.0045, bevelSize: bevel, bevelSegments: 1, curveSegments: 1 });
    geo.translate(0, 0, 0.0045);
    // Field keeps the board's tone; the fielding bevels take a darker stain (cut across the grain, they drink the oil).
    put(woodify(geo, tone(), [1, 1], false, 0.42), wood, x, y, z, 0, ry, 0);
    seed++;
  };

  /** Brass bail pull: bat-wing backplate, two bosses and a hanging half-ring bail. */
  const bail = (x: number, y: number, z: number, scale = 1) => {
    const w = 0.038 * scale;
    const s = new Shape();
    s.moveTo(-w, 0.006 * scale);
    s.quadraticCurveTo(-w * 0.55, 0.017 * scale, 0, 0.0095 * scale);
    s.quadraticCurveTo(w * 0.55, 0.017 * scale, w, 0.006 * scale);
    s.lineTo(w, -0.006 * scale);
    s.quadraticCurveTo(w * 0.55, -0.017 * scale, 0, -0.0095 * scale);
    s.quadraticCurveTo(-w * 0.55, -0.017 * scale, -w, -0.006 * scale);
    s.closePath();
    // Backplate: tarnish settles darkest round its edge, where polishing cloths never reach.
    put(tinted(new ExtrudeGeometry(s, { depth: 0.0012, bevelEnabled: true, bevelThickness: 0.0006, bevelSize: 0.0007, bevelSegments: 2, curveSegments: 8 }), WHITE, 0.45), brass, x, y, z + 0.0006);
    const px = 0.025 * scale;
    for (const sx of [-1, 1]) put(tinted(new SphereGeometry(0.0038 * scale, 10, 8), WHITE), brass, x + sx * px, y + 0.002 * scale, z + 0.004);
    // Bail: half torus hanging below the bosses, swung a touch forward; handled, so a little brighter.
    put(tinted(new TorusGeometry(px, 0.0021 * scale, 8, 24, Math.PI), new Color(1.15, 1.12, 1.05)), brass, x, y + 0.002 * scale, z + 0.0055, -0.3, 0, Math.PI);
  };

  /** Brass keyhole escutcheon: a small shield plate with a black keyhole. */
  const escutcheon = (x: number, y: number, z: number) => {
    const s = new Shape();
    s.moveTo(0, 0.0105);
    s.quadraticCurveTo(0.009, 0.009, 0.0085, 0);
    s.quadraticCurveTo(0.008, -0.008, 0, -0.0125);
    s.quadraticCurveTo(-0.008, -0.008, -0.0085, 0);
    s.quadraticCurveTo(-0.009, 0.009, 0, 0.0105);
    put(tinted(new ExtrudeGeometry(s, { depth: 0.0008, bevelEnabled: true, bevelThickness: 0.0005, bevelSize: 0.0006, bevelSegments: 2, curveSegments: 8 }), WHITE, 0.5), brass, x, y, z + 0.0005);
    put(new CylinderGeometry(0.0021, 0.0021, 0.001, 12), keyhole, x, y + 0.002, z + 0.0024, Math.PI / 2);
    put(new BoxGeometry(0.0016, 0.006, 0.001), keyhole, x, y - 0.0012, z + 0.0024);
  };

  /**
   * A lipped frame-and-panel drawer front: dark reveal, stiles (grain vertical) and rails (grain horizontal)
   * round a fielded panel with darker bevels, cock-beading round the edge, aged brass hardware.
   */
  const drawer = (cx: number, cy: number, w: number, h: number, faceZ: number, pulls: 'one' | 'two') => {
    boxAt(w + 0.007, h + 0.007, 0.004, o.darkWalnut, cx, cy, faceZ + 0.002);
    const t = 0.018;
    const sw = Math.min(0.05, w * 0.12);
    const rh = Math.min(0.032, h * 0.22);
    // Groove floor behind the panel, in shadow.
    board(w - 0.01, h - 0.01, 0.008, cx, cy, faceZ + 0.004, 'x', new Color(0.55, 0.5, 0.48));
    for (const sx of [-1, 1]) board(sw, h, t, cx + sx * (w / 2 - sw / 2), cy, faceZ + t / 2, 'y');
    for (const sy of [-1, 1]) board(w - 2 * sw, rh, t, cx, cy + sy * (h / 2 - rh / 2), faceZ + t / 2, 'x');
    const fz = faceZ + t;
    const r = 0.0034;
    rod(w, r, cx, cy + h / 2 - r * 0.6, fz - r * 0.4);
    rod(w, r, cx, cy - h / 2 + r * 0.6, fz - r * 0.4);
    for (const sx of [-1, 1]) put(woodify(new CylinderGeometry(r, r, h, 8), BEAD, [2 * Math.PI * r, h], true), wood, cx + sx * (w / 2 - r * 0.6), cy, fz - r * 0.4);
    const pw = w - 2 * sw + 0.002;
    const ph = h - 2 * rh + 0.002;
    const panelZ = faceZ + 0.0055;
    raisedPanel(pw, ph, cx, cy, panelZ, 0, Math.min(0.012, ph * 0.2));
    const pz = panelZ + 0.011; // on the face of the raised field
    if (pulls === 'one') {
      bail(cx, cy - Math.min(h * 0.12, ph / 2 - 0.014), pz);
      escutcheon(cx, cy + Math.min(h * 0.2, ph / 2 - 0.014), pz);
    } else {
      for (const sx of [-1, 1]) bail(cx + sx * w * 0.3, cy, pz, 0.85);
      escutcheon(cx, cy, pz);
    }
  };

  /** Cove-and-step moulding profile (x = outward offset, y = height), extruded and turned to face `dir`. */
  const cove = (len: number, dir: 'front' | 'left' | 'right', x: number, y: number, z: number) => {
    const s = new Shape();
    s.moveTo(0, 0);
    s.lineTo(0, -0.004);
    for (let i = 1; i <= 8; i++) {
      const a = (i / 8) * (Math.PI / 2);
      s.lineTo(-0.018 * Math.sin(a), -0.022 + 0.018 * Math.cos(a));
    }
    s.lineTo(-0.019, -0.026);
    s.lineTo(-0.045, -0.026);
    s.lineTo(-0.045, 0);
    s.closePath();
    const geo = new ExtrudeGeometry(s, { depth: len, bevelEnabled: false, curveSegments: 1 });
    const wg = woodify(geo.translate(0, 0, -len / 2), BEAD, [1, 1], true);
    if (dir === 'front') put(wg, wood, x, y, z, 0, -Math.PI / 2, 0);
    else if (dir === 'left') put(wg, wood, x, y, z, 0, Math.PI, 0);
    else put(wg, wood, x, y, z);
  };

  const { underY, front, back, pedW } = o;
  const plinthH = 0.075;
  const faceZ = front - 0.035; // pedestal fronts sit back under the desktop overhang
  const carcD = faceZ - (back + 0.02);
  const carcZ = (faceZ + back + 0.02) / 2;

  // Moulded edge under the desktop: front run and returns at both ends.
  const len = o.x1 - o.x0 - 0.02;
  cove(len, 'front', (o.x0 + o.x1) / 2, underY, front - 0.01);
  cove(front - back - 0.06, 'left', o.x0 + 0.01, underY, (front + back) / 2 - 0.02);
  cove(front - back - 0.06, 'right', o.x1 - 0.01, underY, (front + back) / 2 - 0.02);

  const top = underY - 0.026; // under the moulding
  for (const px of o.pedX) {
    const xl = px - pedW / 2;
    const xr = px + pedW / 2;
    // Carcass and recessed plinth.
    board(pedW, underY - plinthH, carcD, px, (underY + plinthH) / 2, carcZ, 'y');
    boxAt(pedW - 0.036, plinthH, carcD - 0.03, o.darkWalnut, px, plinthH / 2, carcZ - 0.012);
    // Base moulding on the plinth: a board and a half-round bead, wrapped round front and both sides.
    const bm = 0.024;
    board(pedW + 0.016, bm, 0.012, px, plinthH + bm / 2, faceZ + 0.006, 'x', BEAD);
    rod(pedW + 0.02, 0.0065, px, plinthH + bm, faceZ + 0.008);
    for (const sx of [xl - 0.004, xr + 0.004]) {
      board(0.008, bm, carcD, sx, plinthH + bm / 2, carcZ, 'z', BEAD);
      rod(carcD, 0.0065, sx + (sx < px ? -0.003 : 0.003), plinthH + bm, carcZ, true);
    }
    // Turned quarter columns on the front corners with brass collars.
    const c0 = plinthH + bm + 0.008;
    const c1 = top - 0.004;
    for (const cx of [xl + 0.004, xr - 0.004]) {
      put(woodify(new CylinderGeometry(0.0125, 0.0125, c1 - c0, 16), tone(), [2 * Math.PI * 0.0125, c1 - c0], true), wood, cx, (c0 + c1) / 2, faceZ);
      for (const cy of [c0 + 0.008, c1 - 0.008]) put(tinted(new CylinderGeometry(0.015, 0.015, 0.009, 16), WHITE), brass, cx, cy, faceZ);
      for (const cy of [c0 + 0.02, c1 - 0.02]) put(woodify(new TorusGeometry(0.0128, 0.0022, 6, 16), BEAD, [0.08, 0.014]), wood, cx, cy, faceZ, Math.PI / 2);
    }
    // Three graduated drawers, separated by thin rails.
    const dw = pedW - 0.07;
    const gap = 0.022;
    let y = top - 0.02;
    for (const h of [0.13, 0.155, 0.205]) {
      drawer(px, y - h / 2, dw, h, faceZ, 'one');
      y -= h + gap;
    }
    // Frame-and-panel sides: two raised panels on each side, inner and outer.
    const panH = (top - (plinthH + bm) - 0.09) / 2;
    for (const [sx, ry] of [[xl, -Math.PI / 2], [xr, Math.PI / 2]] as const) {
      for (let k = 0; k < 2; k++) {
        const py = plinthH + bm + 0.035 + panH / 2 + k * (panH + 0.03);
        raisedPanel(carcD - 0.12, panH, sx, py, carcZ, ry, 0.016);
      }
    }
  }

  // Apron between the pedestals with a centre drawer, sunk side panels and shaped corner brackets.
  const inner0 = o.pedX[0] + pedW / 2;
  const inner1 = o.pedX[1] - pedW / 2;
  const apronH = 0.105;
  const apronY = top - apronH / 2;
  board(inner1 - inner0, apronH, 0.024, (inner0 + inner1) / 2, apronY, faceZ - 0.012, 'x');
  rod(inner1 - inner0, 0.005, (inner0 + inner1) / 2, top - apronH, faceZ - 0.002);
  const cw = 0.62;
  drawer((inner0 + inner1) / 2, apronY + 0.003, cw, apronH - 0.03, faceZ - 0.004, 'two');
  for (const sx of [-1, 1]) {
    const w = (inner1 - inner0 - cw) / 2 - 0.08;
    const cx = (inner0 + inner1) / 2 + sx * (cw / 2 + 0.04 + w / 2);
    // Sunk panel: a dark groove frame with the field a hair proud.
    const gh = apronH - 0.04;
    boxAt(w, 0.004, 0.003, o.darkWalnut, cx, apronY + gh / 2, faceZ + 0.0005);
    boxAt(w, 0.004, 0.003, o.darkWalnut, cx, apronY - gh / 2, faceZ + 0.0005);
    boxAt(0.004, gh, 0.003, o.darkWalnut, cx - w / 2, apronY, faceZ + 0.0005);
    boxAt(0.004, gh, 0.003, o.darkWalnut, cx + w / 2, apronY, faceZ + 0.0005);
    // Small carved rosette centred on each side panel.
    put(woodify(new SphereGeometry(0.011, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), BEAD, [0.07, 0.035]), wood, cx, apronY, faceZ, Math.PI / 2);
    put(woodify(new TorusGeometry(0.014, 0.0022, 6, 20), BEAD, [0.09, 0.014]), wood, cx, apronY, faceZ + 0.001);
  }
  // Corner brackets where the apron meets the pedestals: concave quarter-arc spandrels.
  const bs = 0.07;
  for (const [x, sx] of [[inner0, 1], [inner1, -1]] as const) {
    const s = new Shape();
    s.moveTo(0, 0);
    s.lineTo(sx * bs, 0);
    s.absarc(sx * bs, -bs, bs, Math.PI / 2, sx > 0 ? Math.PI : 0, sx < 0);
    s.lineTo(0, 0);
    // A little pierced circle in each bracket.
    const hole = new Path();
    hole.absarc(sx * bs * 0.15, -bs * 0.15, 0.0055, 0, Math.PI * 2, false);
    s.holes.push(hole);
    put(woodify(new ExtrudeGeometry(s, { depth: 0.016, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.0015, bevelSegments: 1, curveSegments: 16 }), BEAD), wood, x, top - apronH, faceZ - 0.022);
  }

  // Back (modesty) panel of the kneehole: three raised panels.
  const backZ = back + 0.09;
  const kneeW = inner1 - inner0;
  board(kneeW, underY - plinthH - 0.04, 0.02, (inner0 + inner1) / 2, (underY + plinthH) / 2 + 0.02, backZ, 'x');
  for (let k = 0; k < 3; k++) {
    const pw = kneeW / 3 - 0.06;
    raisedPanel(pw, 0.36, inner0 + (k + 0.5) * (kneeW / 3), 0.42, backZ + 0.01, 0, 0.02);
  }
  boxAt(kneeW, 0.05, 0.03, o.darkWalnut, (inner0 + inner1) / 2, 0.025 + plinthH / 3, backZ + 0.01);

  const group = new Group();
  group.name = 'desk_base';
  for (const [mat, geos] of buckets) {
    const merged = mergeGeometries(geos, false);
    for (const gg of geos) gg.dispose();
    if (!merged) continue;
    const mesh = new Mesh(merged, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
