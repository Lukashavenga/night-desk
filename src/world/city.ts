import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, ExtrudeGeometry, Group, IcosahedronGeometry,
  InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Object3D, ShaderMaterial, Shape, SphereGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ATLAS_COLS, ATLAS_ROWS, buildFacadeAtlas } from './facades';
import { SKY_GLSL, skyUniforms } from './skyShader';

/** Layer that the water's mirror camera renders (city + sky). */
export const REFLECT_LAYER = 1;
export const WATER_Y = -9.2;
const QUAY_Y = -8.2;
const BANK_Z = -135;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// ---------------------------------------------------------------------------
// Gable outlines (shape units = metres, origin bottom-left, width w, total height h)

type GableKind = 'step' | 'bell' | 'neck' | 'spout' | 'cornice';

function gableShape(kind: GableKind, w: number, h: number): Shape {
  const s = new Shape();
  const body = h * 0.78;
  s.moveTo(0, 0);
  s.lineTo(w, 0);
  s.lineTo(w, body);
  switch (kind) {
    case 'step': {
      const steps = 4;
      const sw = w / (2 * steps + 1);
      const sh = (h - body) / steps;
      let x = w;
      let y = body;
      for (let i = 0; i < steps; i++) {
        x -= sw; s.lineTo(x, y); y += sh; s.lineTo(x, y);
      }
      x -= sw; s.lineTo(x, y);
      for (let i = 0; i < steps; i++) {
        y -= sh; s.lineTo(x, y); x -= sw; s.lineTo(x, y);
      }
      break;
    }
    case 'bell': {
      const nw = w * 0.42;
      s.bezierCurveTo(w, body + (h - body) * 0.5, (w + nw) / 2 + 0.2, body + (h - body) * 0.35, (w + nw) / 2, h * 0.94);
      s.quadraticCurveTo(w / 2, h * 1.02, (w - nw) / 2, h * 0.94);
      s.bezierCurveTo((w - nw) / 2 - 0.2, body + (h - body) * 0.35, 0, body + (h - body) * 0.5, 0, body);
      break;
    }
    case 'neck': {
      const nw = w * 0.38;
      const sh = body + (h - body) * 0.25;
      s.quadraticCurveTo(w * 0.85, sh, (w + nw) / 2, sh);
      s.lineTo((w + nw) / 2, h * 0.95);
      s.lineTo(w / 2, h);
      s.lineTo((w - nw) / 2, h * 0.95);
      s.lineTo((w - nw) / 2, sh);
      s.quadraticCurveTo(w * 0.15, sh, 0, body);
      break;
    }
    case 'spout': {
      s.lineTo(w * 0.68, h * 0.93);
      s.lineTo(w * 0.6, h * 0.93);
      s.lineTo(w * 0.6, h);
      s.lineTo(w * 0.4, h);
      s.lineTo(w * 0.4, h * 0.93);
      s.lineTo(w * 0.32, h * 0.93);
      s.lineTo(0, body);
      break;
    }
    case 'cornice': {
      s.lineTo(w + 0.25, body);
      s.lineTo(w + 0.25, body + 0.5);
      s.lineTo(w * 0.7, body + 0.5);
      s.lineTo(w * 0.62, h * 0.9);
      s.lineTo(w * 0.38, h * 0.9);
      s.lineTo(w * 0.3, body + 0.5);
      s.lineTo(-0.25, body + 0.5);
      s.lineTo(-0.25, body);
      s.lineTo(0, body);
      break;
    }
  }
  s.closePath();
  return s;
}

/** Per-vertex attributes for the city shader: atlas cell (-1 = plain), facade size, base tone. */
function tag(geo: BufferGeometry, cell: number, w: number, h: number, tone: Color): BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g.attributes.uv === undefined) g.setAttribute('uv', new BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  const n = g.attributes.position.count;
  const cellA = new Float32Array(n).fill(cell);
  const size = new Float32Array(n * 2);
  const toneA = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    size[i * 2] = w; size[i * 2 + 1] = h;
    toneA[i * 3] = tone.r; toneA[i * 3 + 1] = tone.g; toneA[i * 3 + 2] = tone.b;
  }
  g.setAttribute('aCell', new BufferAttribute(cellA, 1));
  g.setAttribute('aSize', new BufferAttribute(size, 2));
  g.setAttribute('aTone', new BufferAttribute(toneA, 3));
  return g;
}

function house(kind: GableKind, w: number, h: number, depth: number, cell: number, tone: Color, x: number, z: number, lean: number): BufferGeometry {
  const geo = new ExtrudeGeometry(gableShape(kind, w, h), { depth, bevelEnabled: false, curveSegments: 6 });
  geo.translate(0, 0, -depth);
  geo.applyMatrix4(new Matrix4().makeRotationZ(lean));
  geo.translate(x, QUAY_Y, z);
  return tag(geo, cell, w, h, tone);
}

function plain(geo: BufferGeometry, tone: Color, m: Matrix4): BufferGeometry {
  geo.applyMatrix4(m);
  return tag(geo, -1, 1, 1, tone);
}

/** A church tower in the Westerkerk spirit: square base, stacked octagonal stages, spire. */
function tower(x: number, z: number, scale: number, tone: Color, accent: Color): BufferGeometry[] {
  const parts: BufferGeometry[] = [];
  const t = new Matrix4();
  const base = 8 * scale;
  let y = QUAY_Y;
  parts.push(plain(new BoxGeometry(base, 30 * scale, base), tone, t.makeTranslation(x, y + 15 * scale, z)));
  y += 30 * scale;
  const stages = [[0.75, 8], [0.6, 7], [0.45, 6]] as const;
  for (const [r, hgt] of stages) {
    const g = new CylinderGeometry(base * r * 0.55, base * r * 0.6, hgt * scale, 8);
    parts.push(plain(g, tone, new Matrix4().makeTranslation(x, y + (hgt * scale) / 2, z)));
    y += hgt * scale;
    parts.push(plain(new CylinderGeometry(base * r * 0.66, base * r * 0.66, 0.6 * scale, 8), accent, new Matrix4().makeTranslation(x, y, z)));
  }
  parts.push(plain(new CylinderGeometry(0.05, base * 0.22, 14 * scale, 8), accent, new Matrix4().makeTranslation(x, y + 7 * scale, z)));
  return parts;
}

export interface City {
  group: Group;
  material: ShaderMaterial;
  update(t: number, cityLights: number, sunIntensity: number, ambient: number): void;
}

export function buildCity(): City {
  const group = new Group();
  group.name = 'amsterdam';
  const { albedo, mask } = buildFacadeAtlas();
  const r = rng(52_37);
  const kinds: GableKind[] = ['step', 'bell', 'neck', 'spout', 'cornice', 'bell', 'neck', 'step'];
  const parts: BufferGeometry[] = [];

  // Two rows of canal houses along the far bank, plus a taller hazy third row.
  const rows = [
    { z: BANK_Z, x0: -175, x1: 70, hMin: 13, hMax: 19, depth: 14 },
    { z: BANK_Z - 22, x0: -190, x1: 80, hMin: 13, hMax: 19, depth: 14 },
    { z: BANK_Z - 90, x0: -260, x1: 140, hMin: 12, hMax: 22, depth: 20 },
  ];
  rows.forEach((row, ri) => {
    let x = row.x0;
    while (x < row.x1) {
      const w = 5 + r() * 3.2;
      const h = row.hMin + r() * (row.hMax - row.hMin);
      const kind = kinds[Math.floor(r() * kinds.length)];
      const cell = Math.floor(r() * ATLAS_COLS * ATLAS_ROWS);
      const tone = new Color().setHSL(0.03 + r() * 0.05, 0.35, 0.18 + r() * 0.12);
      parts.push(house(kind, w, h, row.depth, cell, tone, x, row.z - ri * 0.0, (r() - 0.5) * 0.02));
      x += w + (r() < 0.12 ? 0.6 : 0.02);
    }
  });

  // Landmarks
  const stone = new Color('#4a3e3a');
  const copper = new Color('#3d5a52');
  parts.push(...tower(-62, BANK_Z - 30, 1.0, stone, copper));
  parts.push(...tower(-128, BANK_Z - 110, 1.15, stone, new Color('#2a2a30')));
  parts.push(...tower(18, BANK_Z - 95, 0.9, stone, copper));

  // Quay wall along the far bank
  const quayTone = new Color('#3a302c');
  parts.push(plain(new BoxGeometry(320, 1.2, 4), quayTone, new Matrix4().makeTranslation(-60, QUAY_Y - 0.6, BANK_Z + 2.5)));

  // Bridge crossing from the near-left toward the far bank, with arches as piers.
  const bridgeTone = new Color('#4a3b33');
  const bx = -34;
  const bz0 = -40;
  const bz1 = BANK_Z + 4;
  const bLen = bz0 - bz1;
  parts.push(plain(new BoxGeometry(9, 1.4, bLen), bridgeTone, new Matrix4().makeTranslation(bx, QUAY_Y + 0.6, (bz0 + bz1) / 2)));
  parts.push(plain(new BoxGeometry(9.4, 0.8, bLen), new Color('#2e2622'), new Matrix4().makeTranslation(bx, QUAY_Y + 1.7, (bz0 + bz1) / 2)));
  for (let z = bz1 + 6; z < bz0; z += 12) {
    parts.push(plain(new BoxGeometry(8.6, 2.0, 2.2), bridgeTone, new Matrix4().makeTranslation(bx, WATER_Y + 0.6, z)));
  }

  // Trees along the quay (winter-ish, dark masses)
  const treeTone = new Color('#1e2a1c');
  for (let x = -170; x < 60; x += 9 + r() * 6) {
    const s = 3 + r() * 2.5;
    const m = new Matrix4().compose(new Vector3(x, QUAY_Y + 4 + s * 0.6, BANK_Z + 4), new Object3D().quaternion, new Vector3(s, s * 1.3, s));
    parts.push(plain(new IcosahedronGeometry(1, 1), treeTone, m));
    parts.push(plain(new CylinderGeometry(0.25, 0.35, 5, 5), new Color('#1a1412'), new Matrix4().makeTranslation(x, QUAY_Y + 2.5, BANK_Z + 4)));
  }

  const geometry = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());

  const material = new ShaderMaterial({
    uniforms: {
      ...skyUniforms,
      uFacade: { value: albedo },
      uMask: { value: mask },
      uCityLights: { value: 0 },
      uSunI: { value: 1 },
      uAmbientK: { value: 1 },
      uAtlas: { value: [ATLAS_COLS, ATLAS_ROWS] },
    },
    vertexShader: /* glsl */ `
      attribute float aCell;
      attribute vec2 aSize;
      attribute vec3 aTone;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vWorld;
      varying float vCell;
      varying vec2 vSize;
      varying vec3 vTone;
      void main() {
        vUv = uv; vCell = aCell; vSize = aSize; vTone = aTone;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      ${SKY_GLSL}
      uniform sampler2D uFacade, uMask;
      uniform float uCityLights, uSunI, uAmbientK;
      uniform vec2 uAtlas;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vWorld;
      varying float vCell;
      varying vec2 vSize;
      varying vec3 vTone;
      void main() {
        vec3 N = normalize(vNormalW);
        bool front = vCell >= 0.0 && N.z > 0.6;
        vec3 alb = vTone;
        float win = 0.0;
        float cover = 0.0;
        if (front) {
          vec2 f = clamp(vUv / vSize, 0.001, 0.999);
          vec2 cell = vec2(mod(vCell, uAtlas.x), floor(vCell / uAtlas.x));
          vec2 auv = vec2((cell.x + f.x) / uAtlas.x, 1.0 - (cell.y + (1.0 - f.y)) / uAtlas.y);
          alb = texture2D(uFacade, auv).rgb;
          vec2 mk = texture2D(uMask, auv).rg;
          cover = mk.r;
          win = mk.g;
        }
        float isWin = smoothstep(0.2, 0.8, cover);
        float ndl = max(dot(N, uSunDir), 0.0) * smoothstep(-0.02, 0.06, uSunDir.y);
        vec3 amb = mix(uHorizon, uZenith, 0.5 + 0.5 * N.y) * uAmbientK * 0.55;
        vec3 col = alb * (amb + uSunColor * uSunI * ndl * 0.32);
        // Daytime glass reflects the sky.
        col = mix(col, skyGradient(reflect(normalize(vWorld - cameraPosition), N)) * 0.35, isWin * 0.4 * (1.0 - uNight));
        // Evening: windows switch on one by one.
        float on = isWin * step(0.02, win) * step(win, uCityLights * 0.42);
        vec3 warm = mix(vec3(1.0, 0.55, 0.22), vec3(1.0, 0.78, 0.5), fract(win * 17.0));
        col += warm * on * (0.7 + 0.5 * fract(win * 31.0));
        // Aerial perspective toward the horizon colour.
        vec3 V = vWorld - cameraPosition;
        float dist = length(V);
        float fog = 1.0 - exp(-dist * 0.0027);
        col = mix(col, skyGradient(normalize(V)) * 0.85, fog * (1.0 - on * 0.7));
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
  const city = new Mesh(geometry, material);
  city.name = 'city';
  city.layers.enable(REFLECT_LAYER);
  city.frustumCulled = false;
  group.add(city);

  // Quay & bridge lamps (emissive dots that switch on at dusk).
  const lampPositions: Vector3[] = [];
  for (let x = -170; x < 60; x += 7) lampPositions.push(new Vector3(x + 3, QUAY_Y + 4.2, BANK_Z + 5));
  for (let z = bz1 + 4; z < bz0; z += 9) {
    lampPositions.push(new Vector3(bx - 4.4, QUAY_Y + 5.2, z), new Vector3(bx + 4.4, QUAY_Y + 5.2, z));
  }
  const lampMat = new MeshBasicMaterial({ color: new Color('#ffb060'), toneMapped: false });
  const lamps = new InstancedMesh(new SphereGeometry(0.35, 8, 6), lampMat, lampPositions.length);
  const tm = new Matrix4();
  lampPositions.forEach((p, i) => lamps.setMatrixAt(i, tm.makeTranslation(p.x, p.y, p.z)));
  lamps.layers.enable(REFLECT_LAYER);
  group.add(lamps);

  // Boats drifting along the river.
  const boats = [0, 1, 2].map((i) => {
    const b = new Group();
    const hull = tag(new BoxGeometry(14, 1.4, 3.4), -1, 1, 1, new Color(['#1c1c22', '#2a1a14', '#16232a'][i]));
    const cabin = tag(new BoxGeometry(8, 1.6, 2.8), -1, 1, 1, new Color('#3a3430'));
    cabin.translate(0.5, 1.5, 0);
    const bm = new Mesh(mergeGeometries([hull, cabin])!, material);
    const glow = new Mesh(new BoxGeometry(7.6, 0.5, 2.9), new MeshBasicMaterial({ color: '#ffb46a', toneMapped: false }));
    glow.position.set(0.5, 1.7, 0);
    b.add(bm, glow);
    b.position.set(-160 + i * 80, WATER_Y + 0.5, -60 - i * 22);
    b.userData = { speed: 1.6 + i * 0.7, glow };
    b.traverse((o) => o.layers.enable(REFLECT_LAYER));
    group.add(b);
    return b;
  });

  let lastT = 0;
  return {
    group,
    material,
    update(t, cityLights, sunIntensity, ambient) {
      const dt = Math.min(0.1, Math.max(0, t - lastT));
      lastT = t;
      const u = material.uniforms;
      u.uCityLights.value = cityLights;
      u.uSunI.value = sunIntensity;
      u.uAmbientK.value = ambient;
      lampMat.color.setRGB(1.0, 0.62, 0.3).multiplyScalar(0.05 + cityLights * 1.8);
      for (const b of boats) {
        b.position.x += (b.userData.speed as number) * dt;
        if (b.position.x > 90) b.position.x = -190;
        b.position.y = WATER_Y + 0.5 + Math.sin(t * 0.8 + b.position.z) * 0.08;
        (b.userData.glow as Mesh<BoxGeometry, MeshBasicMaterial>).material.color.setRGB(1, 0.65, 0.35).multiplyScalar(0.15 + cityLights * 2.5);
      }
    },
  };
}
