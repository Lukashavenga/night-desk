import {
  BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, Color, CylinderGeometry, DoubleSide, Group, Matrix4, Mesh,
  MeshPhysicalMaterial, NoColorSpace, PlaneGeometry, Quaternion, RepeatWrapping, SRGBColorSpace, SphereGeometry, Vector2, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { tuftedLeatherBack } from './companions';

/*
 * Foreground leather chair with a chunky hand-knit Fair Isle throw over its back. The knit is drawn stitch by
 * stitch from a colour chart (so relief and colour line up exactly): each stitch is a V of two plied yarn legs,
 * baked into albedo (with self-shadow in the gaps) and a height-derived normal map. The throw is a solid slab
 * (rolled, thicker hems) hanging in soft weighted folds, finished with knotted fringe on both ends.
 */

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

const hash = (i: number, j: number) => {
  let h = (i * 374761393 + j * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};

/** Stitches across and down one texture tile, and the tile's size on the throw (metres). */
const COLS = 32;
const ROWS = 40;
// Chunky knit: ~20 mm stitches, 15 mm rows (a bulky-weight throw), big enough to read from the hero camera.
const TILE_W = 0.64;
const TILE_H = 0.6;
const YARN = [new Color('#8a1a1e'), new Color('#e6d9c0'), new Color('#3b3836')]; // red, cream, charcoal

/** Fair Isle chart: red ground, peerie dots, charcoal zigzag bands and a row of eight-point stars. */
function chart(c: number, r: number): number {
  const zig = (k: number) => {
    // 7-row charcoal band with a cream double zigzag.
    const t = k < 4 ? k : 6 - k;
    const m = c % 8;
    return m === 4 - t || m === 4 + t || (t === 3 && m === 0) ? 1 : 2;
  };
  if (r === 2 || r === 37) return (c + (r === 37 ? 2 : 0)) % 4 === 0 ? 1 : 0;
  if (r >= 4 && r <= 10) return zig(r - 4);
  if (r >= 28 && r <= 34) return zig(r - 28);
  if (r >= 12 && r <= 26) {
    // Eight-point star, 15 x 15 per 16-stitch repeat: axis arms, diagonal petals, open centre.
    const ax = Math.abs((c % 16) - 7);
    const ay = Math.abs(r - 19);
    const m = Math.max(ax, ay);
    const n = Math.min(ax, ay);
    if (m === 0 || m > 7) return 0;
    const arm = n <= 1 && m >= 2 && !(m === 7 && n === 1) && !(m <= 3 && n === 1);
    const petal = (ax === ay && m >= 2 && m <= 5) || (Math.abs(ax - ay) === 1 && m >= 3 && m <= 5);
    return arm || petal || (n === 0 && m === 1) ? 1 : 0;
  }
  return 0;
}

interface Knit { map: CanvasTexture; normal: CanvasTexture; height: Float32Array; W: number; H: number }
let knitCache: Knit | undefined;

function knitTextures(): Knit {
  if (knitCache) return knitCache;
  const W = 768;
  const H = 800;
  const cw = W / COLS;
  const ch = H / ROWS;
  const height = new Float32Array(W * H);
  const col = new ImageData(W, H);
  // A V stitch: two legs from the bottom centre up and out, overlapping the row above a little.
  const legs = [
    [0.5, 1.02, 0.08, -0.18],
    [0.5, 1.02, 0.92, -0.18],
  ];
  const leg = (px: number, py: number, l: number[]) => {
    // Cell units, x scaled to stitch aspect so the yarn is round.
    const ax = l[0] * cw;
    const ay = l[1] * ch;
    const bx = l[2] * cw;
    const by = l[3] * ch;
    const vx = bx - ax;
    const vy = by - ay;
    const len2 = vx * vx + vy * vy;
    const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / len2));
    const dx = px - (ax + vx * t);
    const dy = py - (ay + vy * t);
    const d2 = dx * dx + dy * dy;
    const rr = cw * 0.25 * (1 - 0.25 * Math.abs(t - 0.5));
    if (d2 >= rr * rr) return 0;
    const d = Math.sqrt(d2);
    const across = (dx * -vy + dy * vx) / Math.sqrt(len2);
    // Plied yarn: grooves twisting round the leg.
    const ply = 0.82 + 0.18 * Math.sin(t * 22 + (across / rr) * 3.2);
    return Math.sqrt(1 - (d / rr) ** 2) * ply;
  };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let best = 0;
      let bestCol = 0;
      let bestR = 0;
      let bestC = 0;
      // This cell and the cell below (whose legs reach up into this one).
      const c = Math.floor(x / cw);
      const r0 = Math.floor(y / ch);
      for (const dr of [0, 1]) {
        const r = r0 + dr;
        const lx = x - c * cw;
        const ly = y - r * ch;
        for (const l of legs) {
          const h = leg(lx, ly, l);
          if (h > best) {
            best = h;
            bestR = ((r % ROWS) + ROWS) % ROWS;
            bestC = c;
            bestCol = chart(bestC, bestR);
          }
        }
      }
      // Halo fuzz: stray fibres soften the gaps between stitches.
      const fuzz = hash(x * 7 + 3, y * 13 + 1);
      const hgt = best * 0.9 + fuzz * 0.06;
      height[y * W + x] = hgt;
      const base = YARN[bestCol];
      const k = (0.35 + 0.65 * Math.min(1, best * 1.3)) * (0.92 + 0.16 * hash(bestC, bestR)) * (0.94 + 0.12 * fuzz);
      const i = (y * W + x) * 4;
      col.data[i] = base.r ** (1 / 2.2) * 255 * k;
      col.data[i + 1] = base.g ** (1 / 2.2) * 255 * k;
      col.data[i + 2] = base.b ** (1 / 2.2) * 255 * k;
      col.data[i + 3] = 255;
    }
  }
  const nrm = new ImageData(W, H);
  const at = (x: number, y: number) => height[((y + H) % H) * W + ((x + W) % W)];
  const s = 2.0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const gx = at(x + 1, y) - at(x - 1, y);
      const gy = at(x, y + 1) - at(x, y - 1);
      const nx = -gx * s;
      const ny = gy * s;
      const l = Math.sqrt(nx * nx + ny * ny + 1);
      const i = (y * W + x) * 4;
      nrm.data[i] = (nx / l * 0.5 + 0.5) * 255;
      nrm.data[i + 1] = (ny / l * 0.5 + 0.5) * 255;
      nrm.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
      nrm.data[i + 3] = 255;
    }
  }
  const tex = (d: ImageData, srgb: boolean) => {
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    cv.getContext('2d')!.putImageData(d, 0, 0);
    const t = new CanvasTexture(cv);
    t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
    t.wrapS = t.wrapT = RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  knitCache = { map: tex(col, true), normal: tex(nrm, false), height, W, H };
  return knitCache;
}

/**
 * Yarn height (0 in the gaps → ~1 on a stitch leg) at a texture uv, softened a little so the displaced surface
 * reads as round plump yarn rather than knife-edged ridges. Matches the canvas (flipY) orientation of the maps.
 */
function knitRelief(u: number, v: number): number {
  const { height, W, H } = knitTextures();
  const x = (u - Math.floor(u)) * W;
  const y = (1 - (v - Math.floor(v))) * H;
  const at = (px: number, py: number) => {
    const x0 = Math.floor(px);
    const y0 = Math.floor(py);
    const fx = px - x0;
    const fy = py - y0;
    const h = (i: number, j: number) => height[(((j % H) + H) % H) * W + (((i % W) + W) % W)];
    return (h(x0, y0) * (1 - fx) + h(x0 + 1, y0) * fx) * (1 - fy) + (h(x0, y0 + 1) * (1 - fx) + h(x0 + 1, y0 + 1) * fx) * fy;
  };
  const r = 2.5;
  return (at(x, y) * 2 + at(x - r, y) + at(x + r, y) + at(x, y - r) + at(x, y + r)) / 6;
}

/**
 * Thickens a grid surface into a slab: top, bottom (offset along -normal by `thick(i)`) and a rolled rim whose
 * normals blend from top to bottom, so hems read as soft, round knitted edges.
 */
function solidify(top: PlaneGeometry, nx: number, ny: number, thick: (i: number) => number, relief: (i: number) => number = () => 0): BufferGeometry {
  top.computeVertexNormals();
  const p = top.attributes.position;
  const n = top.attributes.normal;
  const uv = top.attributes.uv;
  const N = p.count;
  const pos = new Float32Array(N * 6);
  const uvs = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    const t = thick(i);
    const lift = relief(i);
    for (let k = 0; k < 3; k++) {
      const pv = p.array[i * 3 + k];
      const nv = n.array[i * 3 + k];
      pos[i * 3 + k] = pv + nv * lift;
      pos[(N + i) * 3 + k] = pv - nv * t;
    }
    uvs.set([uv.getX(i), uv.getY(i)], i * 2);
    uvs.set([uv.getX(i) + 0.013, uv.getY(i) + 0.021], (N + i) * 2);
  }
  const idx: number[] = [];
  const src = top.index!.array;
  for (let k = 0; k < src.length; k += 3) {
    idx.push(src[k], src[k + 1], src[k + 2]);
    idx.push(src[k] + N, src[k + 2] + N, src[k + 1] + N);
  }
  const g1 = nx + 1;
  const ring: number[] = [];
  for (let x = 0; x <= nx; x++) ring.push(x); // row 0
  for (let y = 1; y <= ny; y++) ring.push(y * g1 + nx);
  for (let x = nx - 1; x >= 0; x--) ring.push(ny * g1 + x);
  for (let y = ny - 1; y >= 1; y--) ring.push(y * g1);
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const centre = new Vector3();
  for (let i = 0; i < N; i++) centre.add(a.fromArray(pos, i * 3));
  centre.multiplyScalar(1 / N);
  for (let k = 0; k < ring.length; k++) {
    const i0 = ring[k];
    const i1 = ring[(k + 1) % ring.length];
    // Wind each rim quad to face away from the slab's interior.
    a.fromArray(pos, i0 * 3);
    b.fromArray(pos, i1 * 3);
    c.fromArray(pos, (i0 + N) * 3);
    const fn = b.clone().sub(a).cross(c.clone().sub(a));
    const out = a.clone().add(b).multiplyScalar(0.5).sub(centre);
    if (fn.dot(out) >= 0) idx.push(i0, i1, i1 + N, i0, i1 + N, i0 + N);
    else idx.push(i0, i1 + N, i1, i0, i0 + N, i1 + N);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('uv', new BufferAttribute(uvs, 2));
  g.setIndex(idx);
  // Shade from the displaced surface: stitch ridges catch light on their own, and the rim normals blend the
  // top into the underside so hems read as soft rolled edges.
  g.computeVertexNormals();
  return g;
}

export function chairWithBlanket(): Group {
  const g = new Group();
  const w = 0.6;
  const h = 0.66;
  const d = 0.12;
  const back = tuftedLeatherBack(w, h, d);
  g.add(back.group);
  // Rolled arm sweeping forward on the near side.
  const arm = new Mesh(new CapsuleGeometry(0.05, 0.36, 8, 20).rotateX(Math.PI / 2), back.leather);
  arm.position.set(-w / 2 - 0.01, h * 0.5, -0.16);
  arm.castShadow = true;
  g.add(arm);
  const armFace = new Mesh(new CylinderGeometry(0.052, 0.052, 0.012, 24).rotateX(Math.PI / 2), new MeshPhysicalMaterial({ color: '#2a160e', roughness: 0.5, clearcoat: 0.6 }));
  armFace.position.set(-w / 2 - 0.01, h * 0.5, 0.04);
  g.add(armFace);

  // The throw: a strip following the chair's profile (front drop, over the top roll, back drop).
  const bw = 0.4;
  const frontDrop = 0.26;
  const backDrop = 0.32;
  const R = d / 2 + 0.02;
  const arc = Math.PI * R;
  const L = frontDrop + arc + backDrop;
  // About six vertices per stitch across and three per row, so the knit is real geometry (bumpy silhouette,
  // ridges that self-shade) rather than only a normal map.
  const nx = Math.round(bw / (TILE_W / COLS)) * 6;
  const ns = Math.round(L / (TILE_H / ROWS)) * 3;
  const geo = new PlaneGeometry(bw, L, nx, ns);
  const p = geo.attributes.position;
  const uv = geo.attributes.uv;
  const r = rng(5);
  const ph = Array.from({ length: 6 }, () => r() * 6.28);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const s = L / 2 - p.getY(i); // 0 at the front hem → L at the back hem
    uv.setXY(i, (x + bw / 2) / TILE_W, s / TILE_H);
    let y: number;
    let z: number;
    let hang: number; // 0 where it rests on the chair top → 1 at a hem
    if (s < frontDrop) {
      y = h - frontDrop + s;
      z = R;
      hang = 1 - s / frontDrop;
    } else if (s < frontDrop + arc) {
      const a = ((s - frontDrop) / arc) * Math.PI;
      y = h + Math.sin(a) * R * 0.92;
      z = Math.cos(a) * R;
      hang = 0;
    } else {
      y = h - (s - frontDrop - arc);
      z = -R;
      hang = (s - frontDrop - arc) / backDrop;
    }
    const xn = x / (bw / 2);
    // Weighted folds: taut over the top, deepening toward the hems; two scales of soft vertical folds.
    const hw = hang ** 1.3;
    // A heavy knit falls in a few deep, rounded folds rather than many small ripples.
    const fold = Math.sin(x * 15 + ph[0] + hang * 0.9) * 0.038 + Math.sin(x * 26 + ph[3] + hang * 0.5) * 0.02 + Math.sin(x * 47 + ph[1] - hang * 1.6) * 0.008 + Math.sin(x * 90 + ph[2]) * 0.002;
    const out = Math.sign(z || 1);
    z += out * (fold * hw + 0.006 * hw);
    // The loose sides fall away round the chair back, the hem corners sag under their own weight, and the throw
    // hangs a little askew (its far corner lower), as if tossed over the chair.
    z -= (x / (w / 2)) ** 2 * 0.06;
    y -= xn * xn * 0.035 * hw + Math.sin(x * 15 + ph[0]) * 0.016 * hw + (xn + 1) * 0.03 * hw;
    const flare = 1 + hw * 0.12;
    p.setXYZ(i, x * flare, y, z);
  }
  const g1 = nx + 1;
  const knit = knitTextures();
  const blanketMat = new MeshPhysicalMaterial({
    map: knit.map,
    normalMap: knit.normal,
    normalScale: new Vector2(1.5, 1.5),
    roughness: 0.92,
    sheen: 1,
    sheenRoughness: 0.5,
    sheenColor: new Color('#c49a88'),
    specularIntensity: 0.25,
    side: DoubleSide,
  });
  // A plump 14 mm body with thicker, rolled hems and selvedges; the face is displaced by the stitch height field
  // (about 5 mm of yarn relief), easing off right at the edges so the hem roll stays clean.
  const edgeOf = (i: number) => {
    const ix = i % g1;
    const iy = Math.floor(i / g1);
    return Math.min(ix / 6, (nx - ix) / 6, iy / 3, (ns - iy) / 3); // in stitches
  };
  const slab = solidify(
    geo, nx, ns,
    (i) => 0.014 + 0.012 * Math.max(0, 1 - edgeOf(i) / 1.2),
    (i) => (knitRelief(uv.getX(i), uv.getY(i)) - 0.35) * 0.0055 * Math.min(1, edgeOf(i) / 0.8),
  );
  const blanket = new Mesh(slab, blanketMat);
  // No shadow casting: at the front of the room it shades nothing in shot, and the dense knit mesh would be
  // drawn into every shadow map (six times for the lamp's cube map).
  blanket.castShadow = false;
  blanket.receiveShadow = true;
  blanket.position.set(0.12, 0, 0.02);
  blanket.rotation.y = 0.05;
  g.add(blanket);

  // Knotted fringe on both hems: tassels hang straight down from the hem, alternating cream and red.
  const tassels: BufferGeometry[] = [];
  const tr = rng(17);
  const pos = slab.attributes.position;
  const nrm = slab.attributes.normal;
  const m4 = new Matrix4();
  const q = new Quaternion();
  const down = new Vector3(0, -1, 0);
  for (const row of [0, ns]) {
    for (let ix = 1; ix < nx; ix++) {
      const i = row * g1 + ix;
      const N = pos.count / 2;
      // Midway through the slab's thickness, on the hem.
      const at = new Vector3().fromArray(pos.array, i * 3).add(new Vector3().fromArray(pos.array, (i + N) * 3)).multiplyScalar(0.5);
      const n = new Vector3().fromArray(nrm.array, i * 3);
      const len = 0.045 + tr() * 0.016;
      const dir = down.clone().addScaledVector(n, 0.12 + tr() * 0.1).add(new Vector3((tr() - 0.5) * 0.25, 0, (tr() - 0.5) * 0.1)).normalize();
      const yarn = YARN[ix % 4 < 2 ? 1 : 0];
      const colorOf = (geo: BufferGeometry, k: number) => {
        const nV = geo.attributes.position.count;
        const cArr = new Float32Array(nV * 3);
        for (let j = 0; j < nV; j++) cArr.set([yarn.r * k, yarn.g * k, yarn.b * k], j * 3);
        geo.setAttribute('color', new BufferAttribute(cArr, 3));
        return geo;
      };
      q.setFromUnitVectors(down, dir);
      // Strand bundle, flaring slightly toward the cut ends.
      // Two loose strands per tassel, splaying a little toward the cut ends.
      for (const sx of [-1, 1]) {
        const strand = new CylinderGeometry(0.0016, 0.0022, len, 5, 1, true).translate(0, -len / 2 - 0.004, 0);
        strand.applyMatrix4(new Matrix4().makeRotationZ(sx * (0.04 + tr() * 0.05)));
        tassels.push(colorOf(strand, 0.95 + tr() * 0.1).applyMatrix4(m4.compose(at, q, new Vector3(1, 1, 1))));
      }
      const knot = new SphereGeometry(0.0038, 8, 6).translate(0, -0.004, 0);
      tassels.push(colorOf(knot, 0.85).applyMatrix4(m4.compose(at, q, new Vector3(1, 1, 1))));
    }
  }
  for (const t of tassels) t.deleteAttribute('uv');
  const fringe = new Mesh(
    mergeGeometries(tassels.map((t) => (t.index ? t.toNonIndexed() : t)), false)!,
    new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.95, sheen: 1, sheenRoughness: 0.45, sheenColor: new Color('#c49a88'), side: DoubleSide }),
  );
  fringe.castShadow = false;
  fringe.position.copy(blanket.position);
  fringe.rotation.copy(blanket.rotation);
  g.add(fringe);

  g.name = 'chair';
  return g;
}
