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

/** Coffee top: radial crema at the wall, a few bubbles, darker centre. Planar UVs. */
function coffeeTexture(): CanvasTexture {
  const S = 512, C = S / 2;
  const [c, ctx] = canvas(S, S);
  const g = ctx.createRadialGradient(C, C, 0, C, C, C);
  g.addColorStop(0, '#2c180b');
  g.addColorStop(0.7, '#3b2414');
  g.addColorStop(0.86, '#462a16');
  g.addColorStop(0.935, '#6a4325');
  g.addColorStop(0.975, '#94683e');
  g.addColorStop(1, '#a87a4c');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const r = rng(11);
  // Fine crema mottling and micro-bubbles hugging the wall.
  for (let i = 0; i < 900; i++) {
    const a = r() * Math.PI * 2;
    const d = C * (0.92 + Math.sqrt(r()) * 0.08);
    ctx.fillStyle = r() < 0.55 ? 'rgba(196,156,108,0.35)' : 'rgba(60,34,16,0.3)';
    ctx.beginPath();
    ctx.arc(C + Math.cos(a) * d, C + Math.sin(a) * d, 0.5 + r() * r() * 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
  return toTexture(c);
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

/** Wispy steam: blurred thin curling strokes, a few variants. */
function steamTexture(seed: number): CanvasTexture {
  const [c, ctx] = canvas(128, 256);
  const r = rng(seed);
  ctx.filter = 'blur(5px)';
  ctx.lineCap = 'round';
  for (let s = 0; s < 3; s++) {
    ctx.strokeStyle = `rgba(255,255,255,${0.35 + r() * 0.3})`;
    ctx.lineWidth = 5 + r() * 7;
    ctx.beginPath();
    let x = 50 + r() * 28;
    ctx.moveTo(x, 246);
    const ph = r() * 6;
    for (let y = 246; y > 10; y -= 8) {
      x += Math.sin(y * 0.03 + ph) * 3.2 + (r() - 0.5) * 1.5;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.filter = 'none';
  // Fade top and bottom so sprites never show an edge.
  ctx.globalCompositeOperation = 'destination-in';
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.3, 'rgba(0,0,0,1)');
  g.addColorStop(0.8, 'rgba(0,0,0,1)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 256);
  const t = new CanvasTexture(c);
  return t;
}



/** Dark-glazed stoneware mug with coffee and rising steam. */
export function mugWithSteam(particles: number): { group: Group; update(t: number, dt: number): void } {
  const g = new Group();
  const shadow = (m: Mesh, cast = true) => ((m.castShadow = cast), (m.receiveShadow = true), m);

  // Materials. Glaze textures are grey speckle; vertex colours carry the glaze colour so it can
  // break to rust at the rim and pool darker toward the glaze edge.
  const speck = speckle('#c4c4c4', [['#ffffff', 700, 1.0], ['#e8d2b0', 160, 1.6], ['#505050', 260, 0.9]], 7);
  const glaze = new MeshPhysicalMaterial({
    map: speck, vertexColors: true, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.06, specularIntensity: 0.6,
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

  // --- Coffee: flat surface that climbs the wall into a meniscus. Planar UVs for the crema map.
  const wallR = innerR(COFFEE_Y);
  const cprof = [v(0, COFFEE_Y), v(wallR * 0.6, COFFEE_Y), v(wallR * 0.88, COFFEE_Y + 0.00005), v(wallR * 0.96, COFFEE_Y + 0.00025),
    v(wallR * 0.99, COFFEE_Y + 0.0006), v(wallR + 0.0003, COFFEE_Y + 0.0011)];
  const cg = new LatheGeometry(cprof, SEG);
  const cuv = cg.attributes.uv;
  const cpos = cg.attributes.position;
  for (let i = 0; i < cpos.count; i++) cuv.setXY(i, 0.5 + cpos.getX(i) / (2 * wallR + 0.0006), 0.5 + cpos.getZ(i) / (2 * wallR + 0.0006));
  const coffee = new Mesh(cg, new MeshPhysicalMaterial({
    map: coffeeTexture(), roughness: 0.07, clearcoat: 0.6, clearcoatRoughness: 0.04, ior: 1.34, specularIntensity: 0.8, side: DoubleSide,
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

  // --- Steam: soft curling wisps that rise ~12 cm and fade out.
  const texes = [steamTexture(3), steamTexture(17), steamTexture(29)];
  const n = Math.max(5, Math.round(16 * particles));
  const puffs: { s: Sprite; age: number; life: number; seed: number; x: number; z: number }[] = [];
  for (let i = 0; i < n; i++) {
    const s = new Sprite(new SpriteMaterial({ map: texes[i % 3], transparent: true, depthWrite: false, opacity: 0, color: '#fff6ee' }));
    s.center.set(0.5, 0.1);
    s.renderOrder = 2;
    g.add(s);
    puffs.push({ s, age: (i / n) * 3.4, life: 3 + Math.random() * 1.2, seed: Math.random() * 10, x: 0, z: 0 });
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
        const rise = 0.075 * k + 0.035 * k * k; // slows as it cools, ~11 cm total
        const sway = Math.sin(t * 1.1 + p.seed + k * 5) * 0.01 * k;
        p.s.position.set(p.x * (1 - k * 0.5) + sway, COFFEE_Y + 0.002 + rise, p.z + Math.cos(t * 0.8 + p.seed) * 0.006 * k);
        const w = 0.018 + k * 0.03;
        p.s.scale.set(w, w * 2.2, 1);
        const mat = p.s.material as SpriteMaterial;
        mat.opacity = smooth(0, 0.12, k) * Math.pow(1 - k, 1.6) * 0.12;
        mat.rotation = Math.sin(p.seed + k * 2) * 0.35;
      }
    },
  };
}

