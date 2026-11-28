import {
  BufferAttribute, BufferGeometry, CanvasTexture, Color, DoubleSide, Group, LatheGeometry, Mesh, MeshPhysicalMaterial,
  RepeatWrapping, SRGBColorSpace, Sprite, SpriteMaterial, Vector2, Vector3,
} from 'three';

/*
 * A stoneware coffee mug: thrown lathe profile with a lip and a foot ring, dark tenmoku-style
 * glaze that breaks to rust at the rim, cream liner glaze inside, raw clay foot, a pulled
 * C-handle, coffee with a crema ring and a faint drip down the outside, and soft steam wisps.
 * Units are metres; the mug is ~9.5 cm tall and ~8 cm across.
 */

const SEG = 56; // radial segments of the lathes
const RIM_Y = 0.0952;
const COFFEE_Y = 0.0885; // ~7 mm below the rim
const GLAZE_EDGE = 0.0085; // dark glaze stops here; raw clay below

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function toTexture(c: HTMLCanvasElement, srgb = true): CanvasTexture {
  const t = new CanvasTexture(c);
  if (srgb) t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Speckle over a flat base: iron spots in stoneware. */
function speckle(base: string, specks: [string, number, number][], seed: number): CanvasTexture {
  const [c, ctx] = canvas(512, 256);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 256);
  const r = rng(seed);
  for (const [col, count, size] of specks) {
    ctx.fillStyle = col;
    for (let i = 0; i < count; i++) {
      const x = r() * 512;
      const y = r() * 256;
      const s = size * (0.4 + r() * r() * 1.6);
      ctx.globalAlpha = 0.35 + r() * 0.65;
      ctx.beginPath();
      ctx.ellipse(x, y, s, s * (0.7 + r() * 0.3), r() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  return toTexture(c);
}

/** Lathe with a per-vertex colour from `colorAt(r, y, angle)`. */
function lathe(points: Vector2[], colorAt?: (r: number, y: number, phi: number) => Color): LatheGeometry {
  const geo = new LatheGeometry(points, SEG);
  if (colorAt) {
    const pos = geo.attributes.position;
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const c = colorAt(Math.hypot(x, z), y, Math.atan2(x, z));
      col.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new BufferAttribute(col, 3));
  }
  return geo;
}

const v = (r: number, y: number) => new Vector2(r, y);

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Outer radius of the thrown wall at height y (slight belly, flared lip). */
function outerR(y: number): number {
  const k = y / RIM_Y;
  const gauss = (x: number, c: number, w: number) => Math.exp(-(((x - c) / w) ** 2));
  return 0.0352 + 0.0052 * Math.sin(Math.min(1, k * 1.25) * Math.PI / 2)
    - 0.0007 * gauss(k, 0.86, 0.06) // soft waist under the lip
    + 0.0005 * gauss(k, 0.975, 0.03) // rolled lip bead
    - 0.00045 * gauss(y, 0.022, 0.0012) // incised ring above the foot
    + 0.00004 * Math.sin(y * 700) * smooth(0.12, 0.25, k) * (1 - smooth(0.78, 0.9, k)); // throwing lines
}
/** Inner radius: ~3.5 mm wall, a touch thicker at the bottom. */
function innerR(y: number): number {
  return outerR(y) - 0.0034 - 0.0012 * Math.max(0, 1 - y / 0.03);
}

/** Pulled handle: an oval section swept along a C curve in the x-y plane, flared where it joins. */
function handleGeometry(): BufferGeometry {
  const pts = [
    new Vector3(0.0355, 0.0825, 0), new Vector3(0.046, 0.0862, 0), new Vector3(0.0575, 0.083, 0),
    new Vector3(0.0652, 0.0715, 0), new Vector3(0.0668, 0.056, 0), new Vector3(0.0625, 0.0405, 0),
    new Vector3(0.0525, 0.0305, 0), new Vector3(0.0415, 0.0262, 0), new Vector3(0.035, 0.026, 0),
  ];
  // Catmull-Rom by hand to avoid another import; centripetal not needed at this scale.
  const curve = (t: number, out: Vector3) => {
    const n = pts.length - 1;
    const f = Math.min(n - 1e-6, t * n);
    const i = Math.floor(f);
    const u = f - i;
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n, i + 2)];
    const u2 = u * u, u3 = u2 * u;
    return out.set(0, 0, 0)
      .addScaledVector(p0, -0.5 * u3 + u2 - 0.5 * u)
      .addScaledVector(p1, 1.5 * u3 - 2.5 * u2 + 1)
      .addScaledVector(p2, -1.5 * u3 + 2 * u2 + 0.5 * u)
      .addScaledVector(p3, 0.5 * u3 - 0.5 * u2);
  };
  const L = 64;
  const R = 18;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const p = new Vector3(), q = new Vector3(), tan = new Vector3(), nrm = new Vector3();
  for (let i = 0; i <= L; i++) {
    const t = i / L;
    curve(t, p);
    curve(Math.min(1, t + 0.004), q);
    tan.copy(q).sub(curve(Math.max(0, t - 0.004), new Vector3())).normalize();
    nrm.set(-tan.y, tan.x, 0); // in-plane normal
    const flare = 1 + 0.55 * Math.pow(Math.max(0, 1 - Math.min(t, 1 - t) / 0.14), 2);
    const a = 0.0042 * flare; // in-plane half thickness
    const b = 0.0066 * (1 + (flare - 1) * 0.6); // sideways half width
    for (let j = 0; j <= R; j++) {
      const th = (j / R) * Math.PI * 2;
      // Squarish oval: thumb rest is flatter on the outside.
      const c = Math.cos(th), s = Math.sin(th);
      const sq = (x: number) => Math.sign(x) * Math.pow(Math.abs(x), 0.8);
      pos.push(p.x + nrm.x * a * sq(c), p.y + nrm.y * a * sq(c), b * sq(s));
      uv.push(t * 1.5, j / R * 0.3);
    }
  }
  for (let i = 0; i < L; i++) {
    for (let j = 0; j < R; j++) {
      const a = i * (R + 1) + j, b2 = a + R + 1;
      idx.push(a, b2, a + 1, b2, b2 + 1, a + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Coffee top textures (planar UVs, centre = 0.5,0.5, edge of the meniscus = radius 1):
 *  `map` dark glossy body, hazel crema ring with tiger mottling and a faint drifting swirl, microfoam at the wall;
 *  `surf` packs clearcoat (R: glossy body only) and roughness (G: body glassy, crema satin, foam matte);
 *  `bump` lifts the foam ring and the bubbles. */
function coffeeTextures(): { map: CanvasTexture; surf: CanvasTexture; bump: CanvasTexture } {
  const S = 1024, C = S / 2;
  const [mc, m] = canvas(S, S);
  const [sc, s] = canvas(S, S);
  const [bc, b] = canvas(S, S);
  const r = rng(11);
  // Wobbly crema boundary: radius fraction as a function of angle.
  const ph = [r() * 6, r() * 6, r() * 6];
  const edge = (a: number) => 0.735 + 0.03 * Math.sin(a * 3 + ph[0]) + 0.018 * Math.sin(a * 7 + ph[1]) + 0.01 * Math.sin(a * 13 + ph[2]);
  const blob = (ctx: CanvasRenderingContext2D, rf: (a: number) => number, fresh = true) => {
    if (fresh) ctx.beginPath();
    for (let i = 0; i <= 180; i++) {
      const a = (i / 180) * Math.PI * 2;
      const d = rf(a) * C;
      if (i === 0) ctx.moveTo(C + Math.cos(a) * d, C + Math.sin(a) * d);
      else ctx.lineTo(C + Math.cos(a) * d, C + Math.sin(a) * d);
    }
    ctx.closePath();
  };

  // --- Colour. Body: near-black espresso with a warm red-brown lift towards the crema.
  let g = m.createRadialGradient(C, C, 0, C, C, C);
  // Lifted from near-black: in this dim, violet-lit room a near-black surface only showed the blue
  // reflections, so the body is a deep roasted brown that still reads as coffee.
  g.addColorStop(0, '#2b1206');
  g.addColorStop(0.45, '#331709');
  g.addColorStop(0.68, '#43200c');
  g.addColorStop(0.76, '#582c12');
  g.addColorStop(1, '#6a3716');
  m.fillStyle = g;
  m.fillRect(0, 0, S, S);
  // Crema: everything outside the wobbly edge, hazel getting paler and finer towards the wall.
  m.save();
  m.beginPath();
  m.rect(0, 0, S, S);
  blob(m, edge, false);
  m.clip('evenodd');
  g = m.createRadialGradient(C, C, C * 0.68, C, C, C);
  g.addColorStop(0, '#5e3a1e');
  g.addColorStop(0.3, '#7e5432');
  g.addColorStop(0.62, '#9a6d46');
  g.addColorStop(0.85, '#b48c64');
  g.addColorStop(1, '#c9a882');
  m.fillStyle = g;
  m.fillRect(0, 0, S, S);
  // Tiger striping: soft darker and lighter arcs running round the ring.
  m.lineCap = 'round';
  m.filter = 'blur(2px)';
  for (let i = 0; i < 320; i++) {
    const a = r() * Math.PI * 2;
    const d = C * (0.74 + r() * 0.22);
    const len = 0.04 + r() * 0.14;
    m.strokeStyle = r() < 0.5 ? `rgba(70,40,18,${0.08 + r() * 0.12})` : `rgba(220,190,150,${0.06 + r() * 0.1})`;
    m.lineWidth = 2 + r() * 5;
    m.beginPath();
    m.arc(C, C, d, a, a + len);
    m.stroke();
  }
  m.restore();
  // A faint wisp of crema drifting into the dark body: a loose spiral, barely there (faint latte art).
  m.save();
  m.filter = 'blur(6px)';
  m.lineCap = 'round';
  for (let k = 0; k < 3; k++) {
    m.strokeStyle = `rgba(150,96,50,${0.22 - k * 0.05})`;
    m.lineWidth = 16 - k * 4;
    m.beginPath();
    for (let i = 0; i <= 60; i++) {
      const t = i / 60;
      const a = 0.6 + t * 4.2 + k * 0.15;
      const d = C * (0.74 - t * 0.5 - k * 0.03);
      if (i === 0) m.moveTo(C + Math.cos(a) * d, C + Math.sin(a) * d);
      else m.lineTo(C + Math.cos(a) * d, C + Math.sin(a) * d);
    }
    m.stroke();
  }
  m.restore();
  // Soft feather where crema meets coffee so the edge reads as liquid, not a decal.
  m.save();
  m.filter = 'blur(5px)';
  m.strokeStyle = 'rgba(90,50,20,0.55)';
  m.lineWidth = 10;
  blob(m, edge);
  m.stroke();
  m.restore();

  // --- Surface: R = clearcoat amount, G = roughness. Body glassy, crema satin, foam matte.
  s.fillStyle = 'rgb(255,44,0)';
  s.fillRect(0, 0, S, S);
  s.save();
  s.filter = 'blur(4px)';
  s.beginPath();
  s.rect(0, 0, S, S);
  blob(s, edge, false);
  g = s.createRadialGradient(C, C, C * 0.7, C, C, C);
  g.addColorStop(0, 'rgb(70,95,0)');
  g.addColorStop(0.75, 'rgb(40,130,0)');
  g.addColorStop(1, 'rgb(20,165,0)');
  s.fillStyle = g;
  s.fill('evenodd');
  s.restore();

  // --- Bump: foam ring raised with fine noise.
  b.fillStyle = 'rgb(110,110,110)';
  b.fillRect(0, 0, S, S);
  b.save();
  b.filter = 'blur(3px)';
  b.beginPath();
  b.rect(0, 0, S, S);
  blob(b, edge, false);
  b.fillStyle = 'rgb(150,150,150)';
  b.fill('evenodd');
  b.restore();
  for (let i = 0; i < 5000; i++) {
    const a = r() * Math.PI * 2;
    const d = C * (0.76 + Math.sqrt(r()) * 0.24);
    const v = 130 + Math.floor(r() * 80);
    b.fillStyle = `rgb(${v},${v},${v})`;
    b.beginPath();
    b.arc(C + Math.cos(a) * d, C + Math.sin(a) * d, 0.8 + r() * 1.4, 0, Math.PI * 2);
    b.fill();
  }

  // --- Microfoam: dense pale speckle hugging the wall.
  for (let i = 0; i < 2600; i++) {
    const a = r() * Math.PI * 2;
    const d = C * (0.9 + Math.pow(r(), 0.5) * 0.1);
    m.fillStyle = r() < 0.6 ? `rgba(232,204,160,${0.25 + r() * 0.35})` : `rgba(120,74,36,${0.2 + r() * 0.25})`;
    m.beginPath();
    m.arc(C + Math.cos(a) * d, C + Math.sin(a) * d, 0.7 + r() * r() * 2, 0, Math.PI * 2);
    m.fill();
  }

  // --- Bubbles: a few clusters in the crema, a couple stragglers on the body. Dark rim, pale cap, a glint.
  const bubble = (x: number, y: number, rad: number) => {
    m.fillStyle = 'rgba(70,38,16,0.7)';
    m.beginPath();
    m.arc(x, y, rad, 0, Math.PI * 2);
    m.fill();
    m.fillStyle = 'rgba(214,176,124,0.85)';
    m.beginPath();
    m.arc(x - rad * 0.08, y - rad * 0.08, rad * 0.78, 0, Math.PI * 2);
    m.fill();
    m.fillStyle = 'rgba(255,246,228,0.95)';
    m.beginPath();
    m.arc(x - rad * 0.32, y - rad * 0.32, Math.max(0.8, rad * 0.22), 0, Math.PI * 2);
    m.fill();
    const bg = b.createRadialGradient(x, y, 0, x, y, rad);
    bg.addColorStop(0, 'rgb(250,250,250)');
    bg.addColorStop(0.7, 'rgb(205,205,205)');
    bg.addColorStop(1, 'rgba(150,150,150,0)');
    b.fillStyle = bg;
    b.beginPath();
    b.arc(x, y, rad, 0, Math.PI * 2);
    b.fill();
    s.fillStyle = 'rgb(160,40,0)'; // wet glossy cap
    s.beginPath();
    s.arc(x, y, rad * 0.8, 0, Math.PI * 2);
    s.fill();
  };
  for (let k = 0; k < 4; k++) {
    const a0 = r() * Math.PI * 2;
    const d0 = C * (0.8 + r() * 0.12);
    for (let i = 0; i < 6 + Math.floor(r() * 8); i++) {
      const a = a0 + (r() - 0.5) * 0.25;
      const d = d0 + (r() - 0.5) * C * 0.08;
      bubble(C + Math.cos(a) * d, C + Math.sin(a) * d, 2.5 + r() * r() * 9);
    }
  }
  for (let i = 0; i < 5; i++) {
    const a = r() * Math.PI * 2;
    const d = C * (0.55 + r() * 0.18);
    bubble(C + Math.cos(a) * d, C + Math.sin(a) * d, 2 + r() * 3);
  }

  const surf = toTexture(sc, false);
  const bump = toTexture(bc, false);
  return { map: toTexture(mc), surf, bump };
}

/** A single drip streak from the rim: bead at the end, alpha only. */
function dripTexture(): CanvasTexture {
  const [c, ctx] = canvas(32, 256);
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(4, 0);
  ctx.bezierCurveTo(10, 80, 13, 150, 12, 200);
  ctx.arc(16, 206, 6, Math.PI, 0, true);
  ctx.bezierCurveTo(19, 150, 22, 80, 28, 0);
  ctx.fill();
  return toTexture(c, false);
}

/** Wispy steam: two or three hair-thin curling threads that wander apart, softly blurred. */
function steamTexture(seed: number): CanvasTexture {
  const W = 128, H = 384;
  const [c, ctx] = canvas(W, H);
  const r = rng(seed);
  ctx.lineCap = 'round';
  const threads = 2 + Math.floor(r() * 2);
  for (let s = 0; s < threads; s++) {
    let x = W / 2 + (r() - 0.5) * 14;
    const ph = r() * 6;
    const drift = (r() - 0.5) * 0.5;
    const pts: [number, number][] = [];
    for (let y = H - 8; y > 8; y -= 4) {
      const k = 1 - y / H; // 0 at the bottom, 1 at the top
      x += Math.sin(y * 0.045 + ph) * (0.6 + k * 2.4) + drift * k * 2;
      pts.push([x, y]);
    }
    // Soft halo, then the fine thread on top.
    for (const [blur, width, alpha] of [[10, 16, 0.2], [5, 6, 0.26], [2, 2.2, 0.5]] as const) {
      ctx.filter = `blur(${blur}px)`;
      ctx.strokeStyle = `rgba(255,255,255,${alpha * (0.7 + r() * 0.3)})`;
      ctx.lineWidth = width * (0.8 + r() * 0.5);
      ctx.beginPath();
      pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
      ctx.stroke();
    }
  }
  ctx.filter = 'none';
  // Fade top and bottom so sprites never show an edge.
  ctx.globalCompositeOperation = 'destination-in';
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.35, 'rgba(0,0,0,1)');
  g.addColorStop(0.85, 'rgba(0,0,0,1)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  return new CanvasTexture(c);
}

/**
 * Glaze surface in lathe UVs (u around from the +z side, v up the profile): G = roughness, used for both the
 * base and the clearcoat. Mostly glassy, with greasy fingerprint smudges either side of the handle (u ~ 0.25)
 * and a lip mark opposite it; the bump channel is a faint orange-peel ripple.
 */
function glazeSurface(): { surf: CanvasTexture; bump: CanvasTexture } {
  const [c, ctx] = canvas(512, 256);
  ctx.fillStyle = 'rgb(0,40,0)';
  ctx.fillRect(0, 0, 512, 256);
  const r = rng(23);
  const print = (u: number, v: number, s: number, a: number) => {
    const x = u * 512;
    const y = (1 - v) * 256;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    // Whorl ridges: concentric rough ellipses, faded toward the edge of the print.
    // A soft greasy smudge with broken ridge fragments: reads as a print in the highlight, not a target.
    const sm = ctx.createRadialGradient(0, 0, 0, 0, 0, 14 * s);
    sm.addColorStop(0, 'rgba(0,95,0,0.55)');
    sm.addColorStop(1, 'rgba(0,95,0,0)');
    ctx.fillStyle = sm;
    ctx.fillRect(-16 * s, -20 * s, 32 * s, 40 * s);
    ctx.lineWidth = 0.8;
    for (let k = 2; k <= 9; k++) {
      ctx.strokeStyle = `rgba(0,${120 - k * 6},0,${0.22 - k * 0.018})`;
      for (let seg = 0; seg < 5; seg++) {
        const a0 = r() * Math.PI * 2;
        ctx.beginPath();
        ctx.ellipse(0, 0, k * 1.3 * s, k * 1.8 * s, 0, a0, a0 + 0.5 + r() * 0.8);
        ctx.stroke();
      }
    }
    ctx.restore();
  };
  // Fingers wrap the body beside the handle; the thumb sits high on the other side.
  for (const [u, v, s, a] of [[0.97, 0.5, 1.4, 0.2], [0.03, 0.36, 1.2, -0.1], [0.15, 0.55, 1.4, 0.3], [0.13, 0.4, 1.3, 0.2], [0.34, 0.6, 1.3, -0.3], [0.37, 0.45, 1.5, -0.4], [0.31, 0.78, 1.0, 0.1]]) print(u, v, s, a);
  // Lip mark where it's drunk from, opposite the handle.
  const lip = ctx.createRadialGradient(0.75 * 512, 0.03 * 256, 0, 0.75 * 512, 0.03 * 256, 40);
  lip.addColorStop(0, 'rgba(0,140,0,0.6)');
  lip.addColorStop(1, 'rgba(0,140,0,0)');
  ctx.fillStyle = lip;
  ctx.fillRect(0, 0, 512, 40);
  const [b, bctx] = canvas(512, 256);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 2600; i++) {
    const x = r() * 512;
    const y = r() * 256;
    const g = bctx.createRadialGradient(x, y, 0, x, y, 3 + r() * 4);
    const l = r() > 0.5 ? 255 : 0;
    g.addColorStop(0, `rgba(${l},${l},${l},0.08)`);
    g.addColorStop(1, `rgba(${l},${l},${l},0)`);
    bctx.fillStyle = g;
    bctx.fillRect(x - 8, y - 8, 16, 16);
  }
  return { surf: toTexture(c, false), bump: toTexture(b, false) };
}

/** Dark-glazed stoneware mug with coffee and rising steam. */
export function mugWithSteam(particles: number): { group: Group; update(t: number, dt: number): void } {
  const g = new Group();
  const shadow = (m: Mesh, cast = true) => ((m.castShadow = cast), (m.receiveShadow = true), m);

  // Materials. Glaze textures are grey speckle; vertex colours carry the glaze colour so it can
  // break to rust at the rim and pool darker toward the glaze edge.
  const speck = speckle('#c4c4c4', [['#ffffff', 700, 1.0], ['#e8d2b0', 160, 1.6], ['#505050', 260, 0.9]], 7);
  const gs = glazeSurface();
  const glaze = new MeshPhysicalMaterial({
    map: speck, vertexColors: true, roughness: 1.4, roughnessMap: gs.surf, clearcoat: 1, clearcoatRoughness: 0.85, clearcoatRoughnessMap: gs.surf,
    bumpMap: gs.bump, bumpScale: 0.6, specularIntensity: 0.6,
  });
  const liner = new MeshPhysicalMaterial({
    map: speckle('#ebe0c8', [['#8a6a48', 260, 0.9], ['#c9b79a', 200, 1.6]], 3),
    vertexColors: true, roughness: 0.28, clearcoat: 0.9, clearcoatRoughness: 0.1,
  });
  const clay = new MeshPhysicalMaterial({
    map: speckle('#b6a185', [['#6e5a44', 420, 0.8], ['#d4c3a8', 260, 1]], 5), roughness: 0.92,
  });

  // --- Raw clay foot: recessed underside, foot ring, up to the glaze edge.
  const foot = [v(0, 0.0042), v(0.022, 0.0042), v(0.0262, 0.0034), v(0.0282, 0.0012), v(0.0292, 0.0001), v(0.0328, 0),
    v(0.0346, 0.0011), v(0.0352, 0.0032), v(outerR(0.0058) - 0.0004, 0.0058), v(outerR(GLAZE_EDGE) + 0.0002, GLAZE_EDGE)];
  g.add(shadow(new Mesh(lathe(foot), clay)));

  // --- Dark outer glaze: glaze edge up the wall and over the lip.
  const dark = new Color('#1c242b');
  const rust = new Color('#7a4a2a');
  const pool = new Color('#0e1216');
  const tmp = new Color();
  const outer: Vector2[] = [v(outerR(GLAZE_EDGE) + 0.0008, GLAZE_EDGE - 0.0006), v(outerR(GLAZE_EDGE) + 0.0009, GLAZE_EDGE + 0.0012)];
  for (let i = 1; i <= 60; i++) {
    const y = GLAZE_EDGE + 0.0012 + (i / 60) * (RIM_Y - 0.0028 - GLAZE_EDGE - 0.0012);
    outer.push(v(outerR(y), y));
  }
  const rimO = outerR(RIM_Y);
  const rimI = innerR(RIM_Y);
  const rimC = (rimO + rimI) / 2;
  const rimRad = (rimO - rimI) / 2;
  for (let i = 1; i <= 8; i++) {
    const a = (i / 8) * Math.PI; // rounded lip, outer to inner
    outer.push(v(rimC + Math.cos(a) * rimRad, RIM_Y - 0.0017 + Math.sin(a) * 0.0017));
  }
  const glazeColor = (_r: number, y: number, phi: number) => {
    // Rim break with a little wobble around the circumference, glaze pooling near the edge.
    const wob = 0.0016 * Math.sin(phi * 5 + 1) + 0.0008 * Math.sin(phi * 13);
    tmp.copy(dark).lerp(rust, smooth(RIM_Y - 0.006 + wob, RIM_Y - 0.0004, y) * 0.65);
    tmp.lerp(pool, (1 - smooth(GLAZE_EDGE, GLAZE_EDGE + 0.008 + wob, y)) * 0.6);
    return tmp.clone().multiplyScalar(1.7);
  };
  g.add(shadow(new Mesh(lathe(outer, glazeColor), glaze)));

  // --- Cream liner inside, from the lip down to the floor; coffee tide line above the level.
  const inner: Vector2[] = [v(rimI, RIM_Y - 0.0017)];
  for (let i = 1; i <= 30; i++) {
    const y = RIM_Y - 0.0017 - (i / 30) * (RIM_Y - 0.0017 - 0.016);
    inner.push(v(innerR(y), y));
  }
  inner.push(v(innerR(0.016) - 0.002, 0.0118), v(innerR(0.016) - 0.007, 0.0102), v(0.012, 0.0096), v(0, 0.0095));
  const cream = new Color('#ffffff');
  const tide = new Color('#b89a7a');
  const linerColor = (_r: number, y: number, phi: number) => {
    const w = 0.0003 * Math.sin(phi * 3);
    const band = smooth(COFFEE_Y - 0.0005, COFFEE_Y + 0.0012, y) * (1 - smooth(COFFEE_Y + 0.0018 + w, COFFEE_Y + 0.0032 + w, y));
    return tmp.copy(cream).lerp(tide, band * 0.7).clone();
  };
  g.add(shadow(new Mesh(lathe(inner, linerColor), liner), false));

  // --- Handle.
  const hg = handleGeometry();
  const hc = new Float32Array(hg.attributes.position.count * 3);
  for (let i = 0; i < hc.length; i += 3) hc.set([dark.r * 1.7, dark.g * 1.7, dark.b * 1.7], i);
  hg.setAttribute('color', new BufferAttribute(hc, 3));
  g.add(shadow(new Mesh(hg, glaze)));

  // --- Coffee: glassy dark body that climbs the wall into a crema-coated meniscus. Planar UVs for the maps.
  const wallR = innerR(COFFEE_Y);
  const cprof = [v(0, COFFEE_Y - 0.0002), v(wallR * 0.5, COFFEE_Y - 0.00015), v(wallR * 0.75, COFFEE_Y), v(wallR * 0.88, COFFEE_Y + 0.0001),
    v(wallR * 0.94, COFFEE_Y + 0.00035), v(wallR * 0.975, COFFEE_Y + 0.0008), v(wallR * 0.993, COFFEE_Y + 0.0014), v(wallR + 0.0003, COFFEE_Y + 0.0021)];
  const cg = new LatheGeometry(cprof, SEG);
  const cuv = cg.attributes.uv;
  const cpos = cg.attributes.position;
  for (let i = 0; i < cpos.count; i++) cuv.setXY(i, 0.5 + cpos.getX(i) / (2 * wallR + 0.0006), 0.5 + cpos.getZ(i) / (2 * wallR + 0.0006));
  const ct = coffeeTextures();
  const coffee = new Mesh(cg, new MeshPhysicalMaterial({
    map: ct.map, roughness: 1, roughnessMap: ct.surf, clearcoat: 0.18, clearcoatMap: ct.surf, clearcoatRoughness: 0.2,
    // The room's env map is violet and teal; a coffee surface takes it on as a cold blue sheen, so keep it faint.
    envMapIntensity: 0.28,
    // Kept satin rather than mirror: at the hero's grazing angle a mirror finish reflected the teal CRTs as water.
    bumpMap: ct.bump, bumpScale: 0.6, ior: 1.34, specularIntensity: 0.42, specularColor: new Color('#ffcf9a'), side: DoubleSide,
  }));
  coffee.receiveShadow = true;
  g.add(coffee);

  // --- Faint dried drip down the outside, under the handle side of the rim.
  const dripMat = new MeshPhysicalMaterial({
    color: '#2a170b', alphaMap: dripTexture(), transparent: true, opacity: 0.4, roughness: 0.15, clearcoat: 1,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
  });
  const dripPts: Vector2[] = [];
  for (let i = 0; i <= 10; i++) {
    const y = RIM_Y - 0.0015 - (i / 10) * 0.032;
    dripPts.push(v(outerR(y) + 0.00015, y));
  }
  dripPts.reverse(); // lathe v runs bottom->top so the bead sits low
  const drip = new Mesh(new LatheGeometry(dripPts, 4, -2.35, 0.13), dripMat);
  // Flip v so the texture's top (rim end) is at the rim.
  const duv = drip.geometry.attributes.uv;
  for (let i = 0; i < duv.count; i++) duv.setY(i, 1 - duv.getY(i));
  g.add(drip);

  // --- Steam: soft curling wisps that rise ~14 cm and fade out.
  const steamWarm = new Color('#fff0e0');
  const steamCool = new Color('#d6f2ff');
  const texes = [steamTexture(3), steamTexture(17), steamTexture(29), steamTexture(41)];
  const n = Math.max(5, Math.round(14 * particles));
  const puffs: { s: Sprite; age: number; life: number; seed: number; x: number; z: number }[] = [];
  for (let i = 0; i < n; i++) {
    const s = new Sprite(new SpriteMaterial({ map: texes[i % texes.length], transparent: true, depthWrite: false, opacity: 0, color: '#fff4ea' }));
    s.center.set(0.5, 0.06);
    s.renderOrder = 2;
    g.add(s);
    puffs.push({ s, age: (i / n) * 4, life: 3.4 + Math.random() * 1.4, seed: Math.random() * 10, x: 0, z: 0 });
  }
  const respawn = (p: (typeof puffs)[number]) => {
    p.age = 0;
    p.seed = Math.random() * 10;
    const a = Math.random() * Math.PI * 2;
    const d = Math.sqrt(Math.random()) * wallR * 0.7;
    p.x = Math.cos(a) * d;
    p.z = Math.sin(a) * d;
  };
  puffs.forEach((p) => {
    const age = p.age;
    respawn(p);
    p.age = age;
  });

  return {
    group: g,
    update(t, dt) {
      for (const p of puffs) {
        p.age += dt;
        if (p.age > p.life) respawn(p);
        const k = p.age / p.life;
        const rise = 0.09 * k + 0.05 * k * k; // slows as it cools, ~14 cm total
        const sway = Math.sin(t * 0.9 + p.seed + k * 4) * 0.012 * k;
        p.s.position.set(p.x * (1 - k * 0.4) + sway, COFFEE_Y + 0.001 + rise, p.z + Math.cos(t * 0.7 + p.seed) * 0.007 * k);
        const w = 0.016 + k * 0.042;
        p.s.scale.set(w, w * 3, 1);
        const mat = p.s.material as SpriteMaterial;
        // Visible from the hero view but still thin; warm off the coffee and the lamp low down, picking up the
        // cool CRT glow behind it as it rises.
        mat.opacity = smooth(0, 0.18, k) * Math.pow(1 - k, 1.3) * 0.34;
        mat.color.copy(steamWarm).lerp(steamCool, smooth(0.15, 0.75, k));
        mat.rotation = Math.sin(p.seed + k * 2) * 0.35;
      }
    },
  };
}

