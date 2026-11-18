import {
  BoxGeometry, BufferGeometry, CylinderGeometry, Euler, ExtrudeGeometry, Group, Matrix4, Mesh, MeshPhysicalMaterial,
  MeshStandardMaterial, Path, Quaternion, Shape, SphereGeometry, TorusGeometry, Vector3, type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * The base of the walnut writing desk: two pedestals of graduated drawers (raised-panel fronts, cock-beading,
 * brass bail pulls, keyhole escutcheons), turned quarter columns on the front corners, a recessed plinth with a
 * base moulding, a cove moulding under the desktop, and a centre apron drawer between the pedestals with shaped
 * corner brackets. Everything is merged into one mesh per material so the whole base costs a handful of draw calls.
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
  deskMat: MeshStandardMaterial;
  walnutMat: MeshStandardMaterial;
  darkWalnut: MeshStandardMaterial;
}

/** Box whose UVs are in world units / tile so the grain keeps its scale (matches room.ts). */
function uvBox(w: number, h: number, d: number, tile = 1.1): BoxGeometry {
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

export function buildDeskBase(o: DeskBaseOpts): Group {
  const brass = new MeshPhysicalMaterial({ color: '#c8964e', metalness: 1, roughness: 0.32, clearcoat: 0.3, clearcoatRoughness: 0.4 });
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
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    let list = buckets.get(mat);
    if (!list) buckets.set(mat, (list = []));
    list.push(g);
  };
  const boxAt = (w: number, h: number, d: number, mat: Material, x: number, y: number, z: number) => put(uvBox(w, h, d), mat, x, y, z);
  /** Horizontal rod along x (or along z with `alongZ`). */
  const rod = (len: number, r: number, mat: Material, x: number, y: number, z: number, alongZ = false, seg = 8) =>
    put(new CylinderGeometry(r, r, len, seg), mat, x, y, z, alongZ ? Math.PI / 2 : 0, 0, alongZ ? 0 : Math.PI / 2);

  /** Raised panel facing +z: a flat field with a bevelled chamfer down to the board, centred on (x, y), back at z. */
  const raisedPanel = (w: number, h: number, mat: Material, x: number, y: number, z: number, ry = 0, bevel = 0.011) => {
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
    put(geo, mat, x, y, z, 0, ry, 0);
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
    put(new ExtrudeGeometry(s, { depth: 0.0012, bevelEnabled: true, bevelThickness: 0.0006, bevelSize: 0.0007, bevelSegments: 2, curveSegments: 8 }), brass, x, y, z + 0.0006);
    const px = 0.025 * scale;
    for (const sx of [-1, 1]) put(new SphereGeometry(0.0038 * scale, 10, 8), brass, x + sx * px, y + 0.002 * scale, z + 0.004);
    // Bail: half torus hanging below the bosses, swung a touch forward.
    put(new TorusGeometry(px, 0.0021 * scale, 8, 24, Math.PI), brass, x, y + 0.002 * scale, z + 0.0055, -0.3, 0, Math.PI);
  };

  /** Brass keyhole escutcheon: a small shield plate with a black keyhole. */
  const escutcheon = (x: number, y: number, z: number) => {
    const s = new Shape();
    s.moveTo(0, 0.0105);
    s.quadraticCurveTo(0.009, 0.009, 0.0085, 0);
    s.quadraticCurveTo(0.008, -0.008, 0, -0.0125);
    s.quadraticCurveTo(-0.008, -0.008, -0.0085, 0);
    s.quadraticCurveTo(-0.009, 0.009, 0, 0.0105);
    put(new ExtrudeGeometry(s, { depth: 0.0008, bevelEnabled: true, bevelThickness: 0.0005, bevelSize: 0.0006, bevelSegments: 2, curveSegments: 8 }), brass, x, y, z + 0.0005);
    put(new CylinderGeometry(0.0021, 0.0021, 0.001, 12), keyhole, x, y + 0.002, z + 0.0024, Math.PI / 2);
    put(new BoxGeometry(0.0016, 0.006, 0.001), keyhole, x, y - 0.0012, z + 0.0024);
  };

  /** A lipped drawer: dark reveal, front board, cock-beading round its edge, raised panel, hardware. */
  const drawer = (cx: number, cy: number, w: number, h: number, faceZ: number, pulls: 'one' | 'two') => {
    boxAt(w + 0.007, h + 0.007, 0.004, o.darkWalnut, cx, cy, faceZ + 0.002);
    const t = 0.018;
    boxAt(w, h, t, o.deskMat, cx, cy, faceZ + t / 2);
    const fz = faceZ + t;
    const r = 0.0034;
    rod(w, r, o.walnutMat, cx, cy + h / 2 - r * 0.6, fz - r * 0.4);
    rod(w, r, o.walnutMat, cx, cy - h / 2 + r * 0.6, fz - r * 0.4);
    for (const sx of [-1, 1]) put(new CylinderGeometry(r, r, h, 8), o.walnutMat, cx + sx * (w / 2 - r * 0.6), cy, fz - r * 0.4);
    const m = Math.min(0.03, h * 0.18);
    raisedPanel(w - 2 * m, h - 2 * m, o.deskMat, cx, cy, fz, 0, Math.min(0.012, h * 0.12));
    const pz = fz + 0.011; // on the face of the raised field
    if (pulls === 'one') {
      bail(cx, cy - h * 0.06, pz);
      escutcheon(cx, cy + Math.min(h * 0.27, 0.05), pz);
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
    if (dir === 'front') put(geo.translate(0, 0, -len / 2), o.walnutMat, x, y, z, 0, -Math.PI / 2, 0);
    else if (dir === 'left') put(geo.translate(0, 0, -len / 2), o.walnutMat, x, y, z, 0, Math.PI, 0);
    else put(geo.translate(0, 0, -len / 2), o.walnutMat, x, y, z);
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
    boxAt(pedW, underY - plinthH, carcD, o.deskMat, px, (underY + plinthH) / 2, carcZ);
    boxAt(pedW - 0.036, plinthH, carcD - 0.03, o.darkWalnut, px, plinthH / 2, carcZ - 0.012);
    // Base moulding on the plinth: a board and a half-round bead, wrapped round front and both sides.
    const bm = 0.024;
    boxAt(pedW + 0.016, bm, 0.012, o.walnutMat, px, plinthH + bm / 2, faceZ + 0.006);
    rod(pedW + 0.02, 0.0065, o.walnutMat, px, plinthH + bm, faceZ + 0.008);
    for (const sx of [xl - 0.004, xr + 0.004]) {
      boxAt(0.008, bm, carcD, o.walnutMat, sx, plinthH + bm / 2, carcZ);
      rod(carcD, 0.0065, o.walnutMat, sx + (sx < px ? -0.003 : 0.003), plinthH + bm, carcZ, true);
    }
    // Turned quarter columns on the front corners with brass collars.
    const c0 = plinthH + bm + 0.008;
    const c1 = top - 0.004;
    for (const cx of [xl + 0.004, xr - 0.004]) {
      put(new CylinderGeometry(0.0125, 0.0125, c1 - c0, 16), o.deskMat, cx, (c0 + c1) / 2, faceZ);
      for (const cy of [c0 + 0.008, c1 - 0.008]) put(new CylinderGeometry(0.015, 0.015, 0.009, 16), brass, cx, cy, faceZ);
      for (const cy of [c0 + 0.02, c1 - 0.02]) put(new TorusGeometry(0.0128, 0.0022, 6, 16), o.walnutMat, cx, cy, faceZ, Math.PI / 2);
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
        raisedPanel(carcD - 0.12, panH, o.deskMat, sx, py, carcZ, ry, 0.016);
      }
    }
  }

  // Apron between the pedestals with a centre drawer, sunk side panels and shaped corner brackets.
  const inner0 = o.pedX[0] + pedW / 2;
  const inner1 = o.pedX[1] - pedW / 2;
  const apronH = 0.105;
  const apronY = top - apronH / 2;
  boxAt(inner1 - inner0, apronH, 0.024, o.deskMat, (inner0 + inner1) / 2, apronY, faceZ - 0.012);
  rod(inner1 - inner0, 0.005, o.walnutMat, (inner0 + inner1) / 2, top - apronH, faceZ - 0.002);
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
    put(new SphereGeometry(0.011, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), o.walnutMat, cx, apronY, faceZ, Math.PI / 2);
    put(new TorusGeometry(0.014, 0.0022, 6, 20), o.walnutMat, cx, apronY, faceZ + 0.001);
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
    put(new ExtrudeGeometry(s, { depth: 0.016, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.0015, bevelSegments: 1, curveSegments: 16 }), o.walnutMat, x, top - apronH, faceZ - 0.022);
  }

  // Back (modesty) panel of the kneehole: three raised panels.
  const backZ = back + 0.09;
  const kneeW = inner1 - inner0;
  boxAt(kneeW, underY - plinthH - 0.04, 0.02, o.deskMat, (inner0 + inner1) / 2, (underY + plinthH) / 2 + 0.02, backZ);
  for (let k = 0; k < 3; k++) {
    const pw = kneeW / 3 - 0.06;
    raisedPanel(pw, 0.36, o.deskMat, inner0 + (k + 0.5) * (kneeW / 3), 0.42, backZ + 0.01, 0, 0.02);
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
