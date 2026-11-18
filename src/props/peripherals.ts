import {
  BufferGeometry, CanvasTexture, CatmullRomCurve3, CircleGeometry, CylinderGeometry, ExtrudeGeometry,
  Float32BufferAttribute, Group, LatheGeometry, Mesh, MeshPhysicalMaterial, NoColorSpace, RepeatWrapping,
  SRGBColorSpace, Shape, SplineCurve, TorusGeometry, TubeGeometry, Vector2, Vector3, type Material, type Texture,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { applyPbr } from '../render/texTools';
import woodUrl from '../../assets/textures/wood.jpg';

/*
 * Desk peripherals, modelled in metres at real size:
 *
 *  - mouse(): a right-handed ergonomic gaming mouse. The shell is one parametric surface (superellipse
 *    cross-sections along the length, a flared, grooved thumb side) cut into buttons by V-grooves; a ridged
 *    rubber wheel sits in a recessed channel. Soft-touch body, textured rubber grips and a glowing palm logo
 *    are painted in the shell's (θ, s) UV space. PTFE feet, side buttons, and a braided cable with a ribbed
 *    strain relief.
 *  - headphonesOnStand(): closed-back studio headphones on a walnut stand: oval cups with spun-metal plates,
 *    stitched leatherette cushions with pleats, a leather-wrapped band with a stitched pad underneath, steel
 *    sliders with size marks, fork yokes on pivots, and a cable to a 3.5 mm jack.
 */

// ---------------------------------------------------------------------------
// Shared helpers

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

const bump = (x: number, c: number, w: number) => Math.exp(-(((x - c) / w) ** 2));
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function mesh(geo: BufferGeometry, mat: Material, shadow = true): Mesh {
  const m = new Mesh(geo, mat);
  m.castShadow = shadow;
  m.receiveShadow = true;
  return m;
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function texture(c: HTMLCanvasElement, srgb: boolean, wrap = false): CanvasTexture {
  const t = new CanvasTexture(c);
  t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  t.anisotropy = 8;
  if (wrap) t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

/** Braided sleeve bump, tiling. */
function braid(): CanvasTexture {
  const [c, ctx] = canvas(64, 64);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 64, 64);
  ctx.lineWidth = 5;
  for (let i = -4; i < 8; i++) {
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.moveTo(i * 16, 0);
    ctx.lineTo(i * 16 + 32, 32);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.moveTo(i * 16, 64);
    ctx.lineTo(i * 16 + 32, 32);
    ctx.stroke();
  }
  return texture(c, false, true);
}

/**
 * Sweep a closed cross-section along a path. `frame(t)` gives the centre, the profile's "n" axis and its
 * "b" axis; `scale(t)` can pinch the ends shut. UV: u along the path, v around the profile.
 */
function sweep(
  frame: (t: number) => { p: Vector3; n: Vector3; b: Vector3 },
  profile: [number, number][],
  segs: number,
  scale: (t: number) => number = () => 1,
): BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const np = profile.length;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const { p, n, b } = frame(t);
    const s = scale(t);
    for (let j = 0; j <= np; j++) {
      const [pn, pb] = profile[j % np];
      pos.push(p.x + (n.x * pn + b.x * pb) * s, p.y + (n.y * pn + b.y * pb) * s, p.z + (n.z * pn + b.z * pb) * s);
      uv.push(t, j / np);
    }
  }
  const row = np + 1;
  for (let i = 0; i < segs; i++) for (let j = 0; j < np; j++) {
    const a = i * row + j;
    idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Rounded-rectangle profile (half extents hn × hb, corner radius r) as a closed loop. */
function roundedProfile(hn: number, hb: number, r: number, seg = 4): [number, number][] {
  const pts: [number, number][] = [];
  const cs: [number, number, number][] = [[hn - r, hb - r, 0], [-hn + r, hb - r, Math.PI / 2], [-hn + r, -hb + r, Math.PI], [hn - r, -hb + r, Math.PI * 1.5]];
  for (const [cx, cy, a0] of cs) for (let i = 0; i <= seg; i++) {
    const a = a0 + (i / seg) * (Math.PI / 2);
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

/** Smooth a polyline profile through a spline. */
function splineProfile(pts: [number, number][], n: number): Vector2[] {
  return new SplineCurve(pts.map(([x, y]) => new Vector2(x, y))).getPoints(n);
}

// ---------------------------------------------------------------------------
// Mouse

const ML = 0.124; // length
const LIFT = 0.0009; // PTFE feet
const SB = 0.4; // where the buttons end (s)
const TH1 = 0.25 * Math.PI; // right button's outer edge (θ)
const TH2 = 0.78 * Math.PI; // left button's outer edge
const CH = 0.085; // half-width of the wheel channel (θ)
const SEAM = 0.0009;
const CHANNEL = 0.0024;

/** Unpushed shell surface. s: 0 front → 1 back. θ: 0 right foot → π/2 top → π left (thumb) foot. */
function shell0(s: number, th: number, out: Vector3): Vector3 {
  const c = Math.cos(th);
  const sn = Math.max(0, Math.sin(th));
  const ex = 2.6;
  const xs = Math.sign(c) * Math.pow(Math.abs(c), 2 / ex);
  const ys = Math.pow(sn, 2 / ex);
  const ke = s < 0.5 ? 3.4 : 2.3;
  const e = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(2 * s - 1), ke)), 1 / ke);
  const eh = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(2 * s - 1), 5)), 1 / 5);
  const H = 0.0255 + 0.0155 * Math.exp(-(((s - 0.62) / 0.3) ** 2));
  let x: number;
  if (xs >= 0) {
    const wr = 0.0298 - 0.0015 * bump(s, 0.45, 0.2);
    x = (xs * wr - 0.0012 * bump(s, 0.55, 0.2) * bump(ys, 0.5, 0.2)) * e;
  } else {
    const wl = 0.0304 - 0.0012 * bump(s, 0.45, 0.2);
    const flare = 0.0048 * bump(s, 0.56, 0.24) * Math.pow(1 - ys, 2.5);
    const groove = 0.003 * bump(s, 0.52, 0.2) * bump(ys, 0.42, 0.2);
    x = (xs * wl - flare + groove) * e;
  }
  const y = ys * H * eh * (1 - 0.06 * xs);
  return out.set(x, y + LIFT, -ML / 2 + s * ML);
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-7;

function seamOrChannel(s: number, th: number): { depth: number; seam: boolean } {
  if (s > SB + 1e-7) return { depth: 0, seam: false };
  const inButtons = th > TH1 - 1e-7 && th < TH2 + 1e-7;
  if (near(s, SB) && inButtons) return { depth: SEAM, seam: true };
  if (near(th, TH1) || near(th, TH2) || near(th, Math.PI / 2 - CH) || near(th, Math.PI / 2 + CH)) return { depth: SEAM, seam: true };
  if (th > Math.PI / 2 - CH && th < Math.PI / 2 + CH) return { depth: CHANNEL * smooth(0, 0.08, s), seam: false };
  return { depth: 0, seam: false };
}

const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
function shellNormal(s: number, th: number, out: Vector3): Vector3 {
  const h = 1e-4;
  shell0(Math.min(1, s + h), th, _a).sub(shell0(Math.max(0, s - h), th, _b));
  shell0(s, th + h, _b).sub(shell0(s, th - h, _c));
  out.crossVectors(_b, _a).normalize();
  if (!Number.isFinite(out.x)) out.set(0, 1, 0);
  // Outward check against the mouse's core axis.
  shell0(s, th, _c);
  if (out.dot(_c.clone().sub(new Vector3(0, 0.012, _c.z))) < 0) out.negate();
  return out;
}

function shellPoint(s: number, th: number, out: Vector3): { seam: boolean } {
  shell0(s, th, out);
  const { depth, seam } = seamOrChannel(s, th);
  if (depth > 0) out.addScaledVector(shellNormal(s, th, _a.clone()), -depth);
  return { seam };
}

/** Parameter samples with tight extra rows next to each boundary (keeps grooves crisp). */
function samples(bounds: number[], segs: number[], eps: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < segs.length; i++) {
    const a = bounds[i];
    const b = bounds[i + 1];
    for (let j = 0; j < segs[i]; j++) out.push(a + ((b - a) * j) / segs[i]);
    out.push(a + eps, b - eps);
  }
  out.push(bounds[bounds.length - 1]);
  return [...new Set(out.map((v) => Math.round(v * 1e7) / 1e7))].sort((p, q) => p - q);
}

function mouseTextures(): { map: Texture; rough: Texture; bumpT: Texture; glow: Texture } {
  const N = 512;
  const [mc, m] = canvas(N, N);
  const [rc, r] = canvas(N, N);
  const [bc, b] = canvas(N, N);
  const [gc, g] = canvas(N, N);
  m.fillStyle = '#3a3940';
  m.fillRect(0, 0, N, N);
  r.fillStyle = '#7a7a7a'; // soft-touch ~0.48
  r.fillRect(0, 0, N, N);
  b.fillStyle = '#808080';
  b.fillRect(0, 0, N, N);
  g.fillStyle = '#000';
  g.fillRect(0, 0, N, N);
  const rand = rng(3);
  // Fine soft-touch grain.
  for (let i = 0; i < 9000; i++) {
    const x = rand() * N;
    const y = rand() * N;
    m.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.05)';
    m.fillRect(x, y, 1, 1);
    b.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.25)' : 'rgba(0,0,0,0.25)';
    b.fillRect(x, y, 1, 1);
  }
  // (u = θ/π, v = s; canvas y = (1 - s)).
  const P = (u: number, s: number): [number, number] => [u * N, (1 - s) * N];
  const grip = (u0: number, u1: number, s0: number, s1: number) => {
    const [x0, y1] = P(u0, s0);
    const [x1, y0] = P(u1, s1);
    for (const ctx of [m, r, b]) {
      ctx.save();
      ctx.beginPath();
      ctx.ellipse((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, 0, 0, Math.PI * 2);
      ctx.clip();
    }
    m.fillStyle = '#1c1b1f';
    m.fillRect(x0, y0, x1 - x0, y1 - y0);
    r.fillStyle = '#d8d8d8';
    r.fillRect(x0, y0, x1 - x0, y1 - y0);
    b.fillStyle = '#606060';
    b.fillRect(x0, y0, x1 - x0, y1 - y0);
    // Raised diamond studs.
    const step = 7;
    for (let y = y0; y < y1; y += step) for (let x = x0 + ((Math.round((y - y0) / step) % 2) * step) / 2; x < x1; x += step) {
      b.fillStyle = '#d0d0d0';
      b.beginPath();
      b.moveTo(x, y - 2.6);
      b.lineTo(x + 2.6, y);
      b.lineTo(x, y + 2.6);
      b.lineTo(x - 2.6, y);
      b.fill();
      m.fillStyle = 'rgba(255,255,255,0.05)';
      m.fillRect(x - 1, y - 1, 2, 2);
    }
    for (const ctx of [m, r, b]) ctx.restore();
  };
  grip(0.8, 0.985, 0.3, 0.82); // thumb side
  grip(0.02, 0.2, 0.36, 0.84); // ring/pinky side
  // Palm logo: a little crescent-and-star sigil that glows.
  const [lx, ly] = P(0.5, 0.79);
  for (const [ctx, col] of [[m, '#c9b8ef'], [g, '#ffffff']] as const) {
    ctx.save();
    ctx.translate(lx, ly);
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(0, 0, 13, 0, Math.PI * 2);
    ctx.arc(5, -3, 11, 0, Math.PI * 2, true);
    ctx.fill();
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const rr = i % 2 ? 1.6 : 4.5;
      ctx.lineTo(7 + Math.cos(a) * rr, -6 + Math.sin(a) * rr);
    }
    ctx.fill();
    ctx.restore();
  }
  const blur = canvas(N, N);
  blur[1].filter = 'blur(1.5px)';
  blur[1].drawImage(gc, 0, 0);
  return { map: texture(mc, true), rough: texture(rc, false), bumpT: texture(bc, false), glow: texture(blur[0], false) };
}

/** A right-handed ergonomic mouse in charcoal soft-touch plastic, cable running back to the CRTs. */
export function mouse(): Group {
  const g = new Group();
  g.name = 'mouse';

  // --- Shell: one grid in (s, θ) whose rows/columns land exactly on the button seams.
  const sArr = samples([0, SB, 1], [26, 34], 0.004);
  const tArr = samples([0, TH1, Math.PI / 2 - CH, Math.PI / 2 + CH, TH2, Math.PI], [10, 14, 4, 14, 12], 0.006);
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const v = new Vector3();
  for (const s of sArr) for (const th of tArr) {
    const { seam } = shellPoint(s, th, v);
    pos.push(v.x, v.y, v.z);
    uv.push(th / Math.PI, s);
    const ch = th > Math.PI / 2 - CH && th < Math.PI / 2 + CH && s < SB;
    const k = seam ? 0.2 : ch ? 0.45 : 1;
    col.push(k, k, k);
  }
  const nt = tArr.length;
  const idx: number[] = [];
  for (let i = 0; i < sArr.length - 1; i++) for (let j = 0; j < nt - 1; j++) {
    const a = i * nt + j;
    idx.push(a, a + 1, a + nt, a + 1, a + nt + 1, a + nt);
  }
  const shellGeo = new BufferGeometry();
  shellGeo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  shellGeo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  shellGeo.setAttribute('color', new Float32BufferAttribute(col, 3));
  shellGeo.setIndex(idx);
  shellGeo.computeVertexNormals();
  // Make sure the winding faces out (flip if the top-centre normal points down).
  {
    const n = shellGeo.attributes.normal;
    const mid = Math.floor(sArr.length * 0.7) * nt + Math.floor(nt / 2);
    if (n.getY(mid) < 0) {
      for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
      shellGeo.setIndex(idx);
      shellGeo.computeVertexNormals();
    }
  }
  const tex = mouseTextures();
  const plastic = new MeshPhysicalMaterial({
    map: tex.map, vertexColors: true, roughness: 1, roughnessMap: tex.rough, bumpMap: tex.bumpT, bumpScale: 0.6,
    emissiveMap: tex.glow, emissive: '#a35cff', emissiveIntensity: 1.4, clearcoat: 0.1, clearcoatRoughness: 0.6,
  });
  g.add(mesh(shellGeo, plastic));

  // --- Bottom plate from the footprint.
  const foot = new Shape();
  const sOut = Array.from({ length: 41 }, (_, i) => i / 40);
  sOut.forEach((s, i) => {
    shell0(s, 0, v);
    if (i === 0) foot.moveTo(v.x, v.z);
    else foot.lineTo(v.x, v.z);
  });
  [...sOut].reverse().forEach((s) => {
    shell0(s, Math.PI, v);
    foot.lineTo(v.x, v.z);
  });
  const baseGeo = new ExtrudeGeometry(foot, { depth: 0.0012, bevelEnabled: false, curveSegments: 4 });
  baseGeo.rotateX(Math.PI / 2);
  baseGeo.translate(0, LIFT + 0.0012, 0);
  g.add(mesh(baseGeo, new MeshPhysicalMaterial({ color: '#141317', roughness: 0.7 }), false));
  // PTFE skates.
  const ptfe = new MeshPhysicalMaterial({ color: '#e9e5dd', roughness: 0.32, clearcoat: 0.2 });
  for (const [z, w, d] of [[-0.044, 0.034, 0.006], [0.046, 0.04, 0.007]] as const) {
    const sk = mesh(new RoundedBoxGeometry(w, LIFT, d, 1, LIFT / 2.2), ptfe, false);
    sk.position.set(0, LIFT / 2, z);
    g.add(sk);
  }

  // --- Scroll wheel: lathe tyre with rubber ridges.
  const prof = [
    [0.004, -0.0035], [0.0098, -0.0035], [0.0103, -0.0031], [0.0106, -0.0022], [0.0106, 0.0022], [0.0103, 0.0031],
    [0.0098, 0.0035], [0.004, 0.0035],
  ].map(([x, y]) => new Vector2(x, y));
  const wheelGeo = new LatheGeometry(prof, 104);
  {
    const p = wheelGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      const r = Math.hypot(x, z);
      if (r < 0.0102) continue;
      const a = Math.atan2(z, x);
      const ridge = Math.min(1, Math.max(0, Math.cos(a * 26) * 2.5 + 0.5));
      const k = (r + 0.00045 * ridge) / r;
      p.setX(i, x * k);
      p.setZ(i, z * k);
    }
    wheelGeo.computeVertexNormals();
    wheelGeo.rotateZ(Math.PI / 2);
  }
  const ws = 0.2;
  shell0(ws, Math.PI / 2, v);
  const wheel = mesh(wheelGeo, new MeshPhysicalMaterial({ color: '#19181c', roughness: 0.82, sheen: 0.3, sheenColor: '#555' }));
  wheel.position.set(0, v.y + 0.0032 - 0.0106, v.z);
  g.add(wheel);
  // Dark slot under the wheel.
  const slot = mesh(new RoundedBoxGeometry(0.0085, 0.004, 0.022, 2, 0.0015), new MeshPhysicalMaterial({ color: '#08080a', roughness: 1 }), false);
  slot.position.set(0, v.y - CHANNEL - 0.0015, v.z);
  g.add(slot);
  // DPI button behind the wheel.
  shell0(0.33, Math.PI / 2, v);
  const dpi = mesh(new RoundedBoxGeometry(0.0055, 0.002, 0.008, 2, 0.0009), new MeshPhysicalMaterial({ color: '#3a3940', roughness: 0.35, clearcoat: 0.5 }), false);
  dpi.position.set(0, v.y - CHANNEL + 0.0009, v.z);
  g.add(dpi);

  // --- Two thumb buttons, oriented to the surface.
  const sideMat = new MeshPhysicalMaterial({ color: '#2a292e', roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.25 });
  for (const [s, len] of [[0.34, 0.017], [0.5, 0.019]] as const) {
    const th = 0.815 * Math.PI;
    const p = new Vector3();
    shell0(s, th, p);
    const n = shellNormal(s, th, new Vector3());
    const t = shell0(s + 0.01, th, new Vector3()).sub(p).normalize();
    t.addScaledVector(n, -t.dot(n)).normalize();
    const bvec = new Vector3().crossVectors(n, t);
    const btn = mesh(new RoundedBoxGeometry(0.0032, 0.0062, len, 3, 0.0014), sideMat, false);
    btn.matrixAutoUpdate = false;
    // x → normal, y → b, z → t
    btn.matrix.makeBasis(n, bvec, t).setPosition(p.addScaledVector(n, 0.0004));
    g.add(btn);
  }

  // --- Strain relief and braided cable.
  shell0(0.004, Math.PI / 2, v);
  const zf = -ML / 2;
  const relief = new LatheGeometry(splineProfile([[0.0001, 0], [0.0033, 0], [0.0033, 0.004], [0.0029, 0.008], [0.0025, 0.012], [0.0021, 0.016], [0.0019, 0.0175], [0.0001, 0.0175]], 24), 20);
  {
    // Ribs on the boot.
    const p = relief.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const k = 1 + (y > 0.005 && y < 0.015 ? 0.07 * Math.max(0, Math.sin(y * 2400)) : 0);
      p.setX(i, p.getX(i) * k);
      p.setZ(i, p.getZ(i) * k);
    }
    relief.computeVertexNormals();
    relief.rotateX(-Math.PI / 2);
  }
  const rubber = new MeshPhysicalMaterial({ color: '#1b1a1e', roughness: 0.7 });
  const reliefMesh = mesh(relief, rubber);
  reliefMesh.position.set(0, 0.0125, zf + 0.0045);
  g.add(reliefMesh);
  const cablePath = new CatmullRomCurve3([
    new Vector3(0, 0.0125, zf - 0.012), new Vector3(0, 0.011, zf - 0.02), new Vector3(0.003, 0.004, zf - 0.04),
    new Vector3(-0.01, 0.0017, zf - 0.07), new Vector3(-0.045, 0.0017, zf - 0.11), new Vector3(-0.05, 0.0017, zf - 0.17),
    new Vector3(-0.025, 0.0017, zf - 0.22), new Vector3(0.02, 0.006, zf - 0.27),
  ]);
  const br = braid();
  br.repeat.set(cablePath.getLength() / 0.0028, 1);
  const cord = new MeshPhysicalMaterial({ color: '#232227', roughness: 0.65, sheen: 0.6, sheenColor: '#77737f', bumpMap: br, bumpScale: 1 });
  g.add(mesh(new TubeGeometry(cablePath, 120, 0.0016, 8, false), cord));

  return g;
}

// ---------------------------------------------------------------------------
// Headphones

/** Leatherette maps over a (u, v) sweep/lathe: fine grain, optional stitch rows and pleats. */
function leatherette(w: number, h: number, stitchV: number[], pleats?: [number, number], seed = 9): { map: Texture; bumpT: Texture } {
  const [mc, m] = canvas(w, h);
  const [bc, b] = canvas(w, h);
  m.fillStyle = '#1d1c20';
  m.fillRect(0, 0, w, h);
  b.fillStyle = '#808080';
  b.fillRect(0, 0, w, h);
  const rand = rng(seed);
  // Pebble grain: many tiny soft cells.
  for (let i = 0; i < (w * h) / 10; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = 0.8 + rand() * 1.4;
    b.fillStyle = `rgba(${rand() > 0.5 ? '255,255,255' : '0,0,0'},0.18)`;
    b.beginPath();
    b.arc(x, y, r, 0, Math.PI * 2);
    b.fill();
    if (rand() < 0.3) {
      m.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.05)';
      m.fillRect(x, y, 2, 2);
    }
  }
  // Pleats: soft creases running across v in a band (cushion inner rims bunch up).
  if (pleats) {
    const [v0, v1] = pleats;
    for (let x = 0; x < w; x += 9 + rand() * 6) {
      const gr = b.createLinearGradient(0, (1 - v1) * h, 0, (1 - v0) * h);
      gr.addColorStop(0, 'rgba(0,0,0,0)');
      gr.addColorStop(0.5, 'rgba(0,0,0,0.6)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      b.fillStyle = gr;
      b.fillRect(x, (1 - v1) * h, 2.2, (v1 - v0) * h);
      m.fillStyle = 'rgba(0,0,0,0.12)';
      m.fillRect(x, (1 - v1) * h, 1.5, (v1 - v0) * h);
    }
  }
  // Stitch rows: a sunken seam line with raised thread dashes.
  for (const sv of stitchV) {
    const y = (1 - sv) * h;
    b.fillStyle = 'rgba(0,0,0,0.7)';
    b.fillRect(0, y - 1.5, w, 3);
    m.fillStyle = 'rgba(0,0,0,0.35)';
    m.fillRect(0, y - 1.5, w, 3);
    for (let x = 2; x < w; x += 8) {
      b.fillStyle = '#e8e8e8';
      b.fillRect(x, y - 1, 5, 2);
      m.fillStyle = '#4c4a52';
      m.fillRect(x, y - 1, 5, 2);
    }
  }
  return { map: texture(mc, true, true), bumpT: texture(bc, false, true) };
}

/** Concentric spun-metal roughness for the cup plates (lathe v = radius). */
function spunMetal(): Texture {
  const [c, ctx] = canvas(8, 512);
  const rand = rng(21);
  for (let y = 0; y < 512; y++) {
    const v = 120 + rand() * 80;
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, y, 8, 1);
  }
  return texture(c, false);
}

/** Slider strip: brushed steel with engraved size marks. */
function sliderTex(): Texture {
  const [c, ctx] = canvas(32, 256);
  ctx.fillStyle = '#b9b8be';
  ctx.fillRect(0, 0, 32, 256);
  const rand = rng(4);
  for (let y = 0; y < 256; y++) {
    ctx.fillStyle = `rgba(${rand() > 0.5 ? '255,255,255' : '0,0,0'},${0.06 + rand() * 0.06})`;
    ctx.fillRect(0, y, 32, 1);
  }
  ctx.fillStyle = '#2a2a2e';
  for (let i = 0; i < 9; i++) ctx.fillRect(i % 3 === 0 ? 8 : 12, 30 + i * 22, i % 3 === 0 ? 16 : 8, 2);
  return texture(c, true);
}

function woodUv(g: BufferGeometry, axes: 'xz' | 'yx', k = 1.6): BufferGeometry {
  const p = g.attributes.position;
  const uv: number[] = [];
  for (let i = 0; i < p.count; i++) {
    if (axes === 'xz') uv.push(p.getX(i) * k + 0.3, p.getZ(i) * k + 0.4);
    else uv.push(p.getY(i) * k + 0.1, (p.getX(i) + p.getZ(i) * 0.7) * k + 0.6);
  }
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  return g;
}

/** Closed-back studio headphones resting on a walnut stand. */
export function headphonesOnStand(): Group {
  const g = new Group();
  g.name = 'headphones';

  // --- Walnut stand: turned base, slim column, curved saddle with a leather strip.
  const walnut = new MeshPhysicalMaterial({ color: '#7a4a2c', roughness: 0.6, clearcoat: 0.35, clearcoatRoughness: 0.35 });
  applyPbr(walnut, woodUrl, { normalStrength: 1, soften: 2, roughness: [0.45, 0.75], anisotropy: 8 });
  const baseProf = splineProfile([[0.0005, 0], [0.058, 0], [0.0612, 0.0022], [0.0624, 0.0065], [0.0614, 0.0118], [0.0585, 0.0152], [0.054, 0.0168], [0.03, 0.0172], [0.0005, 0.0174]], 26);
  const base = mesh(woodUv(new LatheGeometry(baseProf, 56), 'xz'), walnut);
  g.add(base);
  const felt = mesh(new CircleGeometry(0.057, 48).rotateX(Math.PI / 2), new MeshPhysicalMaterial({ color: '#2a2622', roughness: 1 }), false);
  felt.position.y = 0.0004;
  g.add(felt);

  const YC = 0.165; // headband ellipse centre
  const A = 0.0927;
  const B = 0.08;
  const BAND_T = 0.007;
  const PAD_T = 0.011;
  const padBottom = YC + B - BAND_T / 2 - PAD_T;
  const RC = 0.085;
  const cradleTop = padBottom - 0.0003;

  const colShape = new Shape();
  {
    const w = 0.022;
    const d = 0.015;
    const r = 0.005;
    colShape.moveTo(-w / 2 + r, -d / 2);
    colShape.lineTo(w / 2 - r, -d / 2);
    colShape.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + r);
    colShape.lineTo(w / 2, d / 2 - r);
    colShape.quadraticCurveTo(w / 2, d / 2, w / 2 - r, d / 2);
    colShape.lineTo(-w / 2 + r, d / 2);
    colShape.quadraticCurveTo(-w / 2, d / 2, -w / 2, d / 2 - r);
    colShape.lineTo(-w / 2, -d / 2 + r);
    colShape.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + r, -d / 2);
  }
  const colH = cradleTop - 0.012 - 0.0172 + 0.004;
  const colGeo = new ExtrudeGeometry(colShape, { depth: colH, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.0015, bevelSegments: 3, curveSegments: 4 });
  colGeo.rotateX(-Math.PI / 2);
  colGeo.translate(0, 0.0172 + 0.001, 0);
  // Gentle taper toward the top.
  {
    const p = colGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const k = 1 - 0.18 * Math.min(1, Math.max(0, (p.getY(i) - 0.02) / colH));
      p.setX(i, p.getX(i) * k);
      p.setZ(i, p.getZ(i) * k);
    }
    colGeo.computeVertexNormals();
  }
  g.add(mesh(woodUv(colGeo, 'yx'), walnut));

  // Saddle: an arc segment of walnut (extruded along z) under the band pad.
  const sad = new Shape();
  const span = 0.5;
  const ri = RC - 0.012;
  sad.absarc(0, 0, RC, Math.PI / 2 + span, Math.PI / 2 - span, true);
  sad.absarc(0, 0, ri, Math.PI / 2 - span * 0.92, Math.PI / 2 + span * 0.92, false);
  sad.closePath();
  const sadGeo = new ExtrudeGeometry(sad, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 3, curveSegments: 24 });
  sadGeo.translate(0, cradleTop - RC - 0.002, -0.015);
  g.add(mesh(woodUv(sadGeo, 'yx'), walnut));
  const strapShape = new Shape();
  strapShape.absarc(0, 0, RC + 0.0028, Math.PI / 2 + span * 0.8, Math.PI / 2 - span * 0.8, true);
  strapShape.absarc(0, 0, RC + 0.0006, Math.PI / 2 - span * 0.8, Math.PI / 2 + span * 0.8, false);
  strapShape.closePath();
  const strapGeo = new ExtrudeGeometry(strapShape, { depth: 0.024, bevelEnabled: false, curveSegments: 24 });
  strapGeo.translate(0, cradleTop - RC - 0.0028, -0.012);
  g.add(mesh(strapGeo, new MeshPhysicalMaterial({ color: '#5b321e', roughness: 0.55, clearcoat: 0.3, clearcoatRoughness: 0.4 })));

  // --- Headband: leather-wrapped spring band and a stitched pad underneath.
  const bandLeather = leatherette(1024, 64, [0.2, 0.3, 0.7, 0.8], undefined, 12);
  bandLeather.map.repeat.set(1, 1);
  const bandMat = new MeshPhysicalMaterial({
    color: '#ffffff', map: bandLeather.map, bumpMap: bandLeather.bumpT, bumpScale: 1.2, roughness: 0.5, clearcoat: 0.25,
    clearcoatRoughness: 0.45, sheen: 0.25, sheenColor: '#6a6670',
  });
  const PHI0 = 0.12;
  const ell = (phi: number) => {
    const p = new Vector3(A * Math.cos(phi), YC + B * Math.sin(phi), 0);
    const n = new Vector3(B * Math.cos(phi), A * Math.sin(phi), 0).normalize();
    return { p, n, b: new Vector3(0, 0, 1) };
  };
  const bandGeo = sweep((t) => ell(PHI0 + t * (Math.PI - 2 * PHI0)), roundedProfile(BAND_T / 2, 0.016, 0.003), 120);
  g.add(mesh(bandGeo, bandMat));
  // Pad: puffy cross-section, pinched shut at the ends; stitched along both edges of its belly.
  const padProf: [number, number][] = splineProfile([
    [0.0, 0.0145], [-0.004, 0.0152], [-0.009, 0.0135], [-0.011, 0.007], [-0.0115, 0], [-0.011, -0.007], [-0.009, -0.0135],
    [-0.004, -0.0152], [0.0, -0.0145], [0.001, 0], [0.0, 0.0145],
  ], 28).slice(0, -1).map((p) => [p.x, p.y]);
  const padLeather = leatherette(1024, 128, [0.27, 0.73], undefined, 17);
  const padMat = bandMat.clone();
  padMat.map = padLeather.map;
  padMat.bumpMap = padLeather.bumpT;
  const p0 = 0.5;
  const padGeo = sweep((t) => {
    const f = ell(p0 + t * (Math.PI - 2 * p0));
    f.p.addScaledVector(f.n, -BAND_T / 2 + 0.0004);
    return f;
  }, padProf, 90, (t) => Math.pow(1 - Math.pow(Math.abs(2 * t - 1), 6), 1 / 6));
  g.add(mesh(padGeo, padMat));

  // --- Per side: end block, slider, yoke, pivots, cup, plate, cushion, driver cloth.
  const steel = new MeshPhysicalMaterial({ map: sliderTex(), metalness: 1, roughness: 0.28 });
  const blackMetal = new MeshPhysicalMaterial({ color: '#232226', metalness: 0.75, roughness: 0.38, clearcoat: 0.3 });
  const cupMat = new MeshPhysicalMaterial({ color: '#19181c', roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.2 });
  const plateMat = new MeshPhysicalMaterial({ color: '#8d8a94', metalness: 1, roughness: 1, roughnessMap: spunMetal() });
  const chrome = new MeshPhysicalMaterial({ color: '#d8d6dc', metalness: 1, roughness: 0.12 });
  const cushionLeather = leatherette(1024, 256, [0.64], [0.05, 0.38], 23);
  const cushionMat = new MeshPhysicalMaterial({
    map: cushionLeather.map, bumpMap: cushionLeather.bumpT, bumpScale: 1.4, roughness: 0.52, clearcoat: 0.2,
    clearcoatRoughness: 0.5, sheen: 0.3, sheenColor: '#6a6670',
  });
  const cloth = new MeshPhysicalMaterial({ color: '#141416', roughness: 1, sheen: 0.6, sheenColor: '#3a3a40' });

  const XC = A * Math.cos(PHI0); // cups hang straight under the band ends
  const YCUP = 0.085;
  const YOKE_Z = 0.055;
  const YOKE_Y = 0.061;
  const endY = YC + B * Math.sin(PHI0);
  // Cup lathe (axis = y before turning; y = 0 at the cushion face, + outward).
  const cupProf = splineProfile([[0.044, 0], [0.047, 0.003], [0.0485, 0.008], [0.048, 0.016], [0.045, 0.021], [0.04, 0.0238], [0.036, 0.0245]], 16);
  const plateProf = [[0.0001, 0.0262], [0.024, 0.0259], [0.033, 0.0254], [0.0352, 0.0248], [0.0362, 0.0236]].reverse().map(([x, y]) => new Vector2(x, y));
  const cushProf = splineProfile([
    [0.045, 0], [0.0476, -0.006], [0.0476, -0.013], [0.0452, -0.019], [0.0402, -0.0226], [0.034, -0.0236], [0.029, -0.0222],
    [0.0266, -0.018], [0.026, -0.01], [0.0272, -0.003], [0.029, 0],
  ], 30).reverse();
  const OVAL = 1.12;

  for (const side of [-1, 1] as const) {
    const sx = side * XC;
    // End block on the band where the slider exits.
    const block = mesh(new RoundedBoxGeometry(0.012, 0.022, 0.035, 3, 0.004), blackMetal);
    block.position.set(sx, endY - 0.004, 0);
    g.add(block);
    // Slider strip.
    const sTop = endY - 0.01;
    const sBot = YCUP + YOKE_Y;
    const slider = mesh(new RoundedBoxGeometry(0.0022, sTop - sBot + 0.006, 0.014, 2, 0.0008), steel);
    slider.position.set(sx, (sTop + sBot) / 2, 0);
    g.add(slider);
    // Yoke: a flat fork arc in the cup's plane, pivots at front and back.
    const yokeGeo = sweep((t) => {
      const a = t * Math.PI; // 0 = front pivot, π/2 = top, π = back pivot
      const p = new Vector3(sx, YCUP + YOKE_Y * Math.sin(a), YOKE_Z * Math.cos(a));
      const n = new Vector3(0, YOKE_Z * Math.sin(a), YOKE_Y * Math.cos(a)).normalize();
      return { p, n, b: new Vector3(1, 0, 0) };
    }, roundedProfile(0.0025, 0.0042, 0.0012, 2), 48);
    g.add(mesh(yokeGeo, blackMetal));
    const hub = mesh(new RoundedBoxGeometry(0.01, 0.009, 0.018, 2, 0.003), blackMetal);
    hub.position.set(sx, YCUP + YOKE_Y + 0.001, 0);
    g.add(hub);
    for (const zs of [-1, 1]) {
      const pivot = mesh(new CylinderGeometry(0.0048, 0.0048, 0.007, 20).rotateX(Math.PI / 2), chrome, false);
      pivot.position.set(sx, YCUP, zs * (YOKE_Z - 0.0035));
      g.add(pivot);
    }

    // Cup assembly: built along +y then turned to face ±x.
    const cup = new Group();
    cup.position.set(sx - side * 0.012, YCUP, 0);
    cup.rotation.z = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    const shellG = new LatheGeometry(cupProf, 64);
    cup.add(mesh(shellG, cupMat));
    cup.add(mesh(new LatheGeometry(plateProf, 64), plateMat));
    const ring = mesh(new TorusGeometry(0.0361, 0.0011, 8, 64).rotateX(Math.PI / 2), chrome, false);
    ring.position.y = 0.0238;
    cup.add(ring);
    const cush = mesh(new LatheGeometry(cushProf, 60), cushionMat);
    cup.add(cush);
    const driver = mesh(new CircleGeometry(0.0272, 40).rotateX(Math.PI / 2), cloth, false);
    driver.position.y = -0.003;
    cup.add(driver);
    // Oval: stretch along world y (the cup's local x after turning).
    const oval = new Group();
    oval.add(cup);
    oval.scale.set(1, OVAL, 1);
    oval.position.set(0, YCUP * (1 - OVAL), 0);
    g.add(oval);
  }

  // --- Cable from the left cup to a 3.5 mm jack on the desk.
  const cx = -XC - 0.004;
  const cablePath = new CatmullRomCurve3([
    new Vector3(cx, YCUP - 0.046 * OVAL, 0.004), new Vector3(cx - 0.002, YCUP - 0.065, 0.008), new Vector3(cx - 0.006, 0.006, 0.026),
    new Vector3(cx + 0.004, 0.0016, 0.062), new Vector3(-0.04, 0.0016, 0.088), new Vector3(0.006, 0.0016, 0.094),
    new Vector3(0.032, 0.0016, 0.086),
  ]);
  const rubber = new MeshPhysicalMaterial({ color: '#17161a', roughness: 0.55, clearcoat: 0.2 });
  g.add(mesh(new TubeGeometry(cablePath, 90, 0.0016, 8, false), rubber));
  const boot = mesh(new CylinderGeometry(0.0022, 0.0035, 0.012, 16), rubber);
  boot.position.set(cx, YCUP - 0.046 * OVAL - 0.002, 0.003);
  g.add(boot);
  // Jack: rubber body, metal collar, gold plug with insulator rings.
  const end = cablePath.getPoint(1);
  const dir = cablePath.getTangent(1);
  const jack = new Group();
  jack.position.copy(end);
  jack.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), dir);
  const gold = new MeshPhysicalMaterial({ color: '#e0b25a', metalness: 1, roughness: 0.22 });
  const parts: [BufferGeometry, Material, number][] = [
    [new CylinderGeometry(0.0034, 0.0022, 0.016, 16), rubber, 0.008],
    [new CylinderGeometry(0.0036, 0.0036, 0.006, 20), chrome, 0.019],
    [new CylinderGeometry(0.0017, 0.0017, 0.007, 12), gold, 0.0255],
    [new CylinderGeometry(0.00175, 0.00175, 0.0008, 12), rubber, 0.0245],
    [new CylinderGeometry(0.00175, 0.00175, 0.0008, 12), rubber, 0.027],
    [new CylinderGeometry(0.0013, 0.0017, 0.0025, 12), gold, 0.0303],
  ];
  for (const [geo, mat, y] of parts) {
    const pm = mesh(geo, mat, false);
    pm.position.y = y;
    jack.add(pm);
  }
  jack.position.y = 0.0036;
  g.add(jack);
  return g;
}
