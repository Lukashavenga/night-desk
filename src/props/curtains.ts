import {
  BufferGeometry, CanvasTexture, CatmullRomCurve3, ClampToEdgeWrapping, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute,
  Group, LatheGeometry, Mesh, MeshPhysicalMaterial, NoColorSpace, RepeatWrapping, SRGBColorSpace, SphereGeometry, TorusGeometry,
  TubeGeometry, Vector2, Vector3, type MeshStandardMaterial,
} from 'three';
import type { SkyState } from '../time/skyState';
import { applyPbr } from '../render/texTools';

export interface WindowRect { x0: number; x1: number; y0: number; y1: number }

export interface Curtains {
  group: Group;
  /** Called every frame with the sky state (e.g. for backlit translucency). */
  applySky(s: SkyState): void;
}

/*
 * Heavy oxblood cotton-velvet drapes on a brass rod.
 *
 * Colour: deep oxblood is the complement of the room's moss green, sits naturally next to walnut
 * and brass, and stays a dark frame around the bright window instead of competing with it. Under
 * the warm lamp its sheen goes a soft rose-copper, which is what sells "velvet".
 *
 * Each panel is one parametric sheet: u runs across the fabric (outer edge → leading edge), v
 * from the heading down to the hem. Every row is a cross-section of irregular pleats squeezed
 * into a span; where the span narrows (the tie-back) the folds tighten and the bundle rounds out
 * so the fabric length stays plausible. Rolled hems and a gold braid on the leading edge give the
 * edges real thickness.
 */

const COLS = 56;
const ROWS = 40;
/** Texture tile size (metres of fabric per texture repeat). */
const TILE = 0.32;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/* ------------------------------------------------------------------ textures */

/** Tileable cotton velvet: crushed-pile mottling, vertical nap streaks, faint ogee cut pattern. */
function velvetDataUrl(): string {
  const N = 512;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(N, N);
  const r = rng(11);
  const waves = Array.from({ length: 9 }, (_, i) => ({
    kx: Math.round((r() - 0.5) * (4 + i)),
    ky: Math.round((r() - 0.5) * (6 + i * 1.5)) || 1,
    ph: r() * Math.PI * 2,
    a: 1 / (1 + i * 0.45),
  }));
  const aSum = waves.reduce((s, w) => s + w.a, 0);
  // Nap streaks: per-column noise that drifts slowly along y (tileable: integer wave counts).
  const colA = new Float32Array(N);
  const colB = new Float32Array(N);
  for (const arr of [colA, colB]) {
    let v = 0;
    for (let x = 0; x < N; x++) { v = v * 0.55 + (r() - 0.5); arr[x] = v; }
  }
  const base = [56, 15, 19]; // oxblood (sRGB)
  for (let y = 0; y < N; y++) {
    const ky = y / N;
    const mixB = 0.5 + 0.5 * Math.sin(ky * Math.PI * 2 * 2);
    for (let x = 0; x < N; x++) {
      const kx = x / N;
      let crushed = 0;
      for (const w of waves) crushed += w.a * Math.sin((w.kx * kx + w.ky * ky) * Math.PI * 2 + w.ph);
      crushed /= aSum;
      // Crushed velvet: pile flattened in patches reads lighter, with soft-edged blotches.
      const patch = Math.tanh(crushed * 3.2);
      const streak = lerp(colA[x], colB[x], mixB) * 0.5;
      // Ogee lattice (two interleaved sine curves), very faint: a tone-on-tone cut-velvet motif.
      const ox = kx * 4;
      const oy = ky * 3;
      const l1 = Math.abs(Math.sin(Math.PI * (ox + 0.32 * Math.sin(Math.PI * 2 * oy))));
      const l2 = Math.abs(Math.sin(Math.PI * (ox + 0.5 - 0.32 * Math.sin(Math.PI * 2 * oy))));
      const lattice = Math.max(0, 1 - Math.min(l1, l2) / 0.09);
      // Fine twill of the ground weave (period 6px ≈ 4 mm).
      const twill = Math.sin(((x + y) / 6) * Math.PI * 2) * 0.5 + Math.sin((y / 3) * Math.PI * 2) * 0.2;
      const grain = r() - 0.5;
      const l = 1 + 0.24 * patch + 0.09 * streak + 0.035 * twill + 0.06 * grain - 0.12 * lattice;
      const warm = 1 + 0.08 * Math.max(0, patch); // lifted pile goes slightly warmer
      const i = (y * N + x) * 4;
      img.data[i] = Math.min(255, base[0] * l * warm);
      img.data[i + 1] = Math.min(255, base[1] * l);
      img.data[i + 2] = Math.min(255, base[2] * l * (2 - warm));
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}

/** Gold fringe / twisted-cord stripes for the tassels and the braid. */
function cordTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#8a6424';
  ctx.fillRect(0, 0, 64, 64);
  const r = rng(5);
  for (let x = 0; x < 64; x += 2) {
    ctx.fillStyle = `rgba(${r() < 0.5 ? '60,34,8' : '255,220,140'},${0.15 + r() * 0.3})`;
    ctx.fillRect(x, 0, 1, 64);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

/** 0→1 ramp sampled through uv1.x: per-vertex "how much sky shines through here". */
function rampTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 1;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 64, 0);
  g.addColorStop(0, '#000');
  g.addColorStop(1, '#fff');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 1);
  const t = new CanvasTexture(c);
  t.colorSpace = NoColorSpace;
  t.wrapS = t.wrapT = ClampToEdgeWrapping;
  t.channel = 1;
  return t;
}

/* ------------------------------------------------------------------ panels */

interface PanelSpec {
  /** World x of the outer edge (towards the wall/rod end) and the leading edge, at the heading. */
  xOuter: number;
  xInner: number;
  pleats: number;
  /** Fabric width / heading width. */
  fullness: number;
  /** Hem height at the outer edge, and how much higher it sits at the leading edge. */
  hemY: number;
  hemLift: number;
  /** How far the leading edge flares out at the hem (metres, towards the window centre). */
  flare: number;
  /** Tie-back: at row v, gathered to `half` either side of `s` (distance from the outer edge). */
  tie?: { v: number; s: number; half: number };
  /** Rest the hem on this sill height (fabric that's too long breaks forward). */
  poolY?: number;
  seed: number;
}

interface PanelOut {
  mesh: Mesh;
  ringXs: number[];
  outer: Vector3[];
  inner: Vector3[];
  hem: Vector3[];
  tieRow?: Vector3[];
}

function buildPanel(p: PanelSpec, topY: number, zRod: number, win: WindowRect, mat: MeshStandardMaterial): PanelOut {
  const r = rng(p.seed);
  const dir = Math.sign(p.xInner - p.xOuter);
  const W = Math.abs(p.xInner - p.xOuter);
  const L = W * p.fullness;
  const N = p.pleats;

  // Irregular pleat widths and depths.
  const widths = Array.from({ length: N }, () => 0.42 + r() * 1.3);
  const wSum = widths.reduce((a, b) => a + b, 0);
  const cuts = [0];
  for (const w of widths) cuts.push(cuts[cuts.length - 1] + w / wSum);
  const depth = Array.from({ length: N + 1 }, () => 0.45 + r() * 1.0);
  const ph = Array.from({ length: 6 }, () => r() * Math.PI * 2);

  const theta = (u: number) => {
    const uc = Math.min(0.99999, Math.max(0, u));
    let i = 0;
    while (i < N - 1 && uc >= cuts[i + 1]) i++;
    return Math.PI * 2 * (i + (uc - cuts[i]) / (cuts[i + 1] - cuts[i]));
  };
  const depthAt = (th: number) => {
    const k = th / (Math.PI * 2);
    const i = Math.min(N - 1, Math.floor(k));
    return lerp(depth[i], depth[i + 1], smooth(k - i));
  };

  // Span of the cross-section (distance from the outer edge) for row v.
  const span = (v: number): [number, number, number] => {
    const t = p.tie;
    if (!t) return [-0.01 * v, W + p.flare * smooth(v * 1.2), 0];
    if (v <= t.v) {
      const k = v / t.v;
      const eIn = Math.pow(k, 1.9); // falls nearly straight, then sweeps into the tie
      const eOut = smooth(k);
      return [lerp(0, t.s - t.half, eOut), lerp(W, t.s + t.half, eIn), Math.pow(k, 6)];
    }
    const k = (v - t.v) / (1 - t.v);
    const e = 1 - (1 - k) * (1 - k);
    return [lerp(t.s - t.half, -0.015, e * 0.9), lerp(t.s + t.half, W * 0.62 + p.flare, e), Math.pow(1 - k, 5)];
  };

  const nV = ROWS + 1;
  const nU = COLS + 1;
  const pos = new Float32Array(nU * nV * 3);
  const uv = new Float32Array(nU * nV * 2);
  const uv1 = new Float32Array(nU * nV * 2);
  const col = new Float32Array(nU * nV * 3);
  const grid: Vector3[] = [];
  const heightTop = topY;
  let tieRowIndex = -1;
  if (p.tie) tieRowIndex = Math.round(p.tie.v * ROWS);

  for (let j = 0; j < nV; j++) {
    let v = j / ROWS;
    if (p.tie && j === tieRowIndex) v = p.tie.v;
    const [s0, s1, tieK] = span(v);
    const sp = Math.max(0.02, s1 - s0);
    const period = sp / N;
    const f = Math.max(1.05, L / sp);
    const Afull = period * 0.48 * Math.sqrt(f * f - 1);
    const A = Math.min(Afull, 2.1 * period + 0.004, 0.058);
    // Gathered bundle bulges forward as a whole at the tie.
    const bulge = 0.035 * tieK;
    for (let i = 0; i < nU; i++) {
      const u = i / COLS;
      // Pleats wander a little as they fall (fixed at the rings, freer lower down).
      const drift = (0.5 / N) * v * Math.sin(Math.PI * u) *
        (0.6 * Math.sin(Math.PI * 2 * (1.3 * u + 0.8 * v) + ph[0]) + 0.4 * Math.sin(Math.PI * 2 * (2.2 * u - 0.5 * v) + ph[1]));
      const th = theta(u + drift);
      const d = depthAt(th);
      const fold = Math.cos(th) + 0.2 * Math.cos(2 * th + ph[2] + 1.5 * v);
      let z = zRod - 0.012 + A * d * (fold - 0.55) + bulge * Math.sin(Math.PI * u) +
        0.006 * Math.sin(Math.PI * 2 * (0.7 * v + 0.4 * u) + ph[3]) * v;
      const s = s0 + sp * u;
      let x = p.xOuter + dir * s;
      const hem = p.hemY + p.hemLift * Math.pow(u, 1.4) + 0.012 * Math.sin(th + ph[4]) * (p.tie ? 1 : 0.4);
      let y = heightTop - v * (heightTop - hem);
      // Heading: fabric hangs from the rings at each crest and droops slightly between them.
      if (j === 0) y -= 0.012 * (1 - Math.cos(th)) * 0.5;
      // Hem resting on the sill: extra length breaks forward and spreads a little.
      if (p.poolY !== undefined && y < p.poolY + 0.012) {
        const ex = p.poolY + 0.012 - y;
        y = p.poolY + 0.006 + ex * 0.12 + 0.004 * (1 + Math.cos(th));
        z += Math.min(0.035, ex * 0.85);
        x += dir * ex * 0.25 * (u - 0.3);
      }
      const k = j * nU + i;
      pos[k * 3] = x;
      pos[k * 3 + 1] = y;
      pos[k * 3 + 2] = z;
      grid.push(new Vector3(x, y, z));
      uv[k * 2] = (u * L) / TILE;
      uv[k * 2 + 1] = (heightTop - y) / TILE;
      // Sky shining through: only where the fabric covers the glass, more in the thin valleys.
      const over = smooth((x - win.x0 + 0.01) / 0.05) * smooth((win.x1 - x + 0.01) / 0.05) *
        smooth((y - win.y0) / 0.06) * smooth((win.y1 - y) / 0.06);
      uv1[k * 2] = over * (0.55 + 0.45 * (1 - Math.cos(th)) * 0.5);
      uv1[k * 2 + 1] = 0.5;
      // Baked occlusion: deep valleys, the corner by the wall and the gathered bundle go dark.
      const zn = Math.min(1, Math.max(0, (fold * d + 1.3) / 2.6));
      let ao = 0.38 + 0.62 * Math.pow(zn, 0.85);
      ao *= 1 - 0.3 * tieK * (1 - Math.sin(Math.PI * u));
      ao *= 0.8 + 0.2 * smooth(u * 5);
      ao *= 1 - 0.2 * Math.exp(-v * 25);
      col[k * 3] = col[k * 3 + 1] = col[k * 3 + 2] = ao;
    }
  }

  const idx: number[] = [];
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLS; i++) {
      const a = j * nU + i;
      const b = a + 1;
      const c = a + nU;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setAttribute('uv1', new Float32BufferAttribute(uv1, 2));
  geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  const column = (i: number) => Array.from({ length: nV }, (_, j) => grid[j * nU + i]);
  const ringXs = cuts.map((c) => p.xOuter + dir * W * c);
  return {
    mesh,
    ringXs,
    outer: column(0),
    inner: column(COLS),
    hem: grid.slice(ROWS * nU),
    tieRow: tieRowIndex >= 0 ? grid.slice(tieRowIndex * nU, tieRowIndex * nU + nU) : undefined,
  };
}

function tube(pts: Vector3[], radius: number, segs: number, mat: MeshStandardMaterial, radial = 5, closed = false): Mesh {
  const g = new TubeGeometry(new CatmullRomCurve3(pts, closed, 'centripetal'), segs, radius, radial, closed);
  g.setAttribute('uv1', new Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  g.setAttribute('color', new Float32BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(0.85), 3));
  const m = new Mesh(g, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/* ------------------------------------------------------------------ build */

/**
 * Curtains either side of the window. `wallZ` is the inner face of the back wall; the window
 * opening is `win` (world metres, y up, room faces +z).
 */
export function buildCurtains(win: WindowRect, wallZ: number): Curtains {
  const g = new Group();
  g.name = 'curtains';

  const ramp = rampTexture();
  const velvet = new MeshPhysicalMaterial({
    color: '#ffffff',
    roughness: 0.95,
    specularIntensity: 0.3,
    side: DoubleSide,
    sheen: 1,
    sheenRoughness: 0.55,
    sheenColor: new Color('#b46c60'),
    emissive: '#000000',
    emissiveMap: ramp,
    vertexColors: true,
  });
  applyPbr(velvet, velvetDataUrl(), { normalStrength: 2.6, roughness: [0.82, 1], maxSize: 512 });

  const cordTex = cordTexture();
  const gold = new MeshPhysicalMaterial({
    color: '#ffffff', map: cordTex, roughness: 0.55, sheen: 0.8, sheenRoughness: 0.35, sheenColor: new Color('#c8a060'),
  });
  const braid = new MeshPhysicalMaterial({ color: '#ffffff', map: cordTex.clone(), roughness: 0.5, metalness: 0.25 });
  braid.map!.repeat.set(60, 1);
  const brass = new MeshPhysicalMaterial({ color: '#c99a4e', metalness: 1, roughness: 0.32, clearcoat: 0.3, clearcoatRoughness: 0.4 });

  // Rod: brass, from a socket on the left side wall to a finial past the right curtain.
  const rodY = win.y1 + 0.15;
  const zRod = wallZ + 0.115;
  const rodR = 0.014;
  const xL = win.x0 - 0.1; // left side wall
  const xR = win.x1 + 0.34;
  const rod = new Mesh(new CylinderGeometry(rodR, rodR, xR - xL, 16, 1, true), brass);
  rod.rotation.z = Math.PI / 2;
  rod.position.set((xL + xR) / 2, rodY, zRod);
  rod.castShadow = true;
  g.add(rod);
  const socket = new Mesh(new CylinderGeometry(0.026, 0.03, 0.014, 20), brass);
  socket.rotation.z = Math.PI / 2;
  socket.position.set(xL + 0.007, rodY, zRod);
  g.add(socket);
  const finial = new Mesh(
    new LatheGeometry([
      new Vector2(0.0001, 0), new Vector2(0.021, 0), new Vector2(0.021, 0.008), new Vector2(0.013, 0.012), new Vector2(0.011, 0.02),
      new Vector2(0.017, 0.026), new Vector2(0.026, 0.04), new Vector2(0.027, 0.05), new Vector2(0.022, 0.062), new Vector2(0.012, 0.07),
      new Vector2(0.006, 0.08), new Vector2(0.0001, 0.092),
    ], 16),
    brass,
  );
  finial.rotation.z = -Math.PI / 2;
  finial.position.set(xR, rodY, zRod);
  finial.castShadow = true;
  g.add(finial);
  for (const bx of [xR - 0.07, (win.x0 + win.x1) / 2 - 0.08]) {
    const arm = new Mesh(new CylinderGeometry(0.006, 0.007, zRod - wallZ, 8), brass);
    arm.rotation.x = Math.PI / 2;
    arm.position.set(bx, rodY - 0.004, (zRod + wallZ) / 2);
    const rose = new Mesh(new CylinderGeometry(0.022, 0.024, 0.01, 16), brass);
    rose.rotation.x = Math.PI / 2;
    rose.position.set(bx, rodY - 0.004, wallZ + 0.005);
    g.add(arm, rose);
  }

  const topY = rodY - 0.042;
  const ringGeo = new TorusGeometry(0.024, 0.0035, 5, 14);
  const addRings = (xs: number[]) => {
    for (const x of xs) {
      const ring = new Mesh(ringGeo, brass);
      ring.rotation.y = Math.PI / 2;
      ring.position.set(x, rodY - 0.01, zRod);
      ring.castShadow = true;
      g.add(ring);
    }
  };

  // Left: hangs loose over the corner of the window and breaks onto the sill.
  const left = buildPanel({
    xOuter: xL + 0.02, xInner: win.x0 + 0.26, pleats: 4, fullness: 2.3,
    hemY: win.y0 - 0.05, hemLift: 0, flare: 0.05, poolY: win.y0, seed: 3,
  }, topY, zRod, win, velvet);
  // Right: tied back towards the CRT wall with a gold cord and tassel.
  const right = buildPanel({
    xOuter: xR - 0.11, xInner: win.x1 - 0.2, pleats: 5, fullness: 2.2,
    hemY: win.y0 + 0.03, hemLift: 0.07, flare: 0.03, tie: { v: 0.53, s: 0.095, half: 0.042 }, seed: 9,
  }, topY, zRod, win, velvet);

  for (const pnl of [left, right]) {
    g.add(pnl.mesh);
    addRings(pnl.ringXs);
    // Rolled hems: thickness on the outer edge and bottom; braid trim down the leading edge.
    g.add(tube(pnl.outer, 0.005, 44, velvet, 4));
    g.add(tube(pnl.hem, 0.0065, 72, velvet, 5));
    g.add(tube(pnl.inner, 0.0055, 48, braid, 5));
  }

  // Tie-back: a twisted gold cord round the bundle, anchored to a brass hook, with a tassel.
  if (right.tieRow) {
    const row = right.tieRow;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, y = 0;
    for (const q of row) {
      x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x);
      z0 = Math.min(z0, q.z); z1 = Math.max(z1, q.z);
      y += q.y / row.length;
    }
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const hx = (x1 - x0) / 2 + 0.01;
    const hz = (z1 - z0) / 2 + 0.01;
    const hook = new Vector3(x1 - 0.006, y + 0.01, wallZ + 0.012);
    const loop: Vector3[] = [];
    for (let k = 0; k < 18; k++) {
      const a = (k / 18) * Math.PI * 2;
      const pz = cz + hz * Math.sin(a);
      // The back of the loop is pulled toward the hook on the wall.
      const back = Math.max(0, -Math.sin(a)) * Math.max(0, Math.cos(a) + 0.3);
      loop.push(new Vector3(
        lerp(cx + hx * Math.cos(a), hook.x, back * 0.8),
        y + 0.006 * Math.sin(a * 2) + (back > 0 ? 0.004 : 0),
        lerp(pz, hook.z, back * 0.9),
      ));
    }
    g.add(tube(loop, 0.0055, 64, gold, 6, true));
    const hookMesh = new Mesh(new TorusGeometry(0.014, 0.0035, 5, 12, Math.PI * 1.3), brass);
    hookMesh.position.copy(hook);
    hookMesh.rotation.set(Math.PI / 2, 0, Math.PI * 0.3);
    g.add(hookMesh);

    // Tassels hang from the knot at the front-outer side of the loop.
    const knot = new Vector3(cx + hx * 0.55, y - 0.004, cz + hz * 0.85);
    const knotBall = new Mesh(new SphereGeometry(0.011, 10, 8), gold);
    knotBall.position.copy(knot);
    g.add(knotBall);
    const tasselGeo = new LatheGeometry([
      new Vector2(0.0001, 0.0), new Vector2(0.004, 0.0), new Vector2(0.011, 0.006), new Vector2(0.015, 0.016), new Vector2(0.012, 0.026),
      new Vector2(0.007, 0.03), new Vector2(0.007, 0.035), new Vector2(0.011, 0.038), new Vector2(0.016, 0.05), new Vector2(0.02, 0.08),
      new Vector2(0.024, 0.11), new Vector2(0.02, 0.118), new Vector2(0.0001, 0.12),
    ].map((v2) => new Vector2(v2.x, -v2.y)), 14);
    tasselGeo.computeVertexNormals();
    for (const [dx, drop, sc] of [[-0.006, 0.05, 1], [0.012, 0.075, 0.82]] as const) {
      const top = knot.clone().add(new Vector3(dx, -0.004, 0.004));
      const end = top.clone().add(new Vector3(dx * 0.4, -drop, 0.006));
      g.add(tube([top, top.clone().lerp(end, 0.5).add(new Vector3(0, 0, 0.003)), end], 0.0022, 8, gold, 4));
      const t = new Mesh(tasselGeo, gold);
      t.position.copy(end);
      t.scale.setScalar(sc);
      t.rotation.z = dx * 3;
      t.castShadow = true;
      g.add(t);
    }
  }

  g.traverse((o) => { if ((o as Mesh).isMesh && !o.name) o.name = 'curtain_part'; });

  const tint = new Color('#ff6a4a');
  return {
    group: g,
    applySky(s) {
      // Faint sky glow through the velvet where it covers the glass, reddened by the dye.
      velvet.emissive.copy(s.horizon).lerp(s.glow, 0.45).multiply(tint).multiplyScalar(0.045 * (1 - s.night) + 0.006);
    },
  };
}
