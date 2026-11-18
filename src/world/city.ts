import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, ExtrudeGeometry, Group, Matrix4,
  Mesh, MeshBasicMaterial, Points, PointsMaterial, ShaderMaterial, SphereGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  bikeGeometry, bridgeBulbs, bridgeDeckY, bridgeParts, CELL_MOTTLED, elm, gableShape, gableTrimShape, lampPost, plain, QUAY_Y, rng, slab, tag,
  WATER_Y, type BridgeSpec, type GableKind,
} from './cityParts';
import { ATLAS_COLS, ATLAS_ROWS, buildFacadeAtlas } from './facades';
import { SKY_GLSL, skyUniforms } from './skyShader';

export { WATER_Y } from './cityParts';

/** Layer that the water's mirror camera renders (city + sky). */
export const REFLECT_LAYER = 1;

/*
 * Layout (world metres; the window wall is at z -0.55 and looks down -z, WSW):
 *   near quay edge  z -26 (just out of sight below the sill)
 *   canal           z -26 … -78 (a broad gracht, so plenty of water shows under the sill)
 *   far quay        z -78 … -88, lamps, elms, bikes on railings, a moored houseboat
 *   facades         z -88, gabled canal houses facing the window
 *   side canal      x -38.5 … -29.5 running away from the window, crossed by a humped bridge
 *                   on the far quay; its left-bank houses recede in perspective
 *   landmarks       a Westerkerk-like tower and a domed church far behind, above the roofs
 * The hero shot only sees the window between ~-29° and -11° (the CRT stack hides its lower right),
 * so the bridge sits at ~-23°, where water and arches stay unobstructed.
 */
const NEAR_QUAY_Z = -26;
const FAR_QUAY_Z = -78;
const FACADE_Z = -88;
const SIDE_X0 = -38.5;
const SIDE_X1 = -29.5;
const SIDE_STREET = 3.6;

const BRICK_TONES = ['#6b2d22', '#7a3424', '#5a2a20', '#84432c', '#4a2a22', '#6d3b2b', '#8a4a32', '#432622', '#743226', '#5e3328', '#7d3b2b'];
const PAINT_TONES = ['#e6e0cf', '#2a2a2d', '#7c8a82', '#c6a565', '#933a2b', '#d8d4c8'];
const KINDS: GableKind[] = ['step', 'bell', 'neck', 'spout', 'cornice', 'bell', 'neck', 'step', 'neck', 'cornice'];

export interface City {
  group: Group;
  material: ShaderMaterial;
  /** `dusk` 0..1 switches the street lamps, bridge bulbs and the first windows on from ~35 min before sunset. */
  update(t: number, cityLights: number, sunIntensity: number, ambient: number, dusk?: number): void;
}

interface RowSpec {
  /** world position of local x = 0 on the facade line, at street level */
  origin: Vector3;
  /** outward facade normal (horizontal) */
  facing: Vector3;
  x0: number;
  x1: number;
  depth: number;
  hMin: number;
  hMax: number;
}

export function buildCity(): City {
  const group = new Group();
  group.name = 'amsterdam';
  const { albedo, mask } = buildFacadeAtlas();
  const r = rng(52_37);
  const parts: BufferGeometry[] = [];
  const glowParts: BufferGeometry[] = [];
  const glow = (geo: BufferGeometry, color: Color, m?: Matrix4) => {
    if (m) geo.applyMatrix4(m);
    const g = geo.index ? geo.toNonIndexed() : geo;
    const n = g.attributes.position.count;
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.set([color.r, color.g, color.b], i * 3);
    g.setAttribute('color', new BufferAttribute(c, 3));
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'color') g.deleteAttribute(k);
    glowParts.push(g);
  };
  const lanternColor = new Color(1.0, 0.62, 0.3);
  const lanterns: Vector3[] = [];

  // --- Canal houses ------------------------------------------------------------------------------
  const trimTone = new Color('#e3ddcf');
  const beamTone = new Color('#24180f');
  const up = new Vector3(0, 1, 0);
  let houses = 0;
  const row = (spec: RowSpec) => {
    const X = new Vector3().crossVectors(up, spec.facing).normalize();
    const frame = new Matrix4().makeBasis(X, up, spec.facing).setPosition(spec.origin);
    let x = spec.x0;
    while (x < spec.x1) {
      let w = 5 + r() * 2.6;
      if (spec.x1 - x - w < 3.6) w = spec.x1 - x; // last house fills the row exactly
      if (w < 3.6) break;
      const h = spec.hMin + r() * (spec.hMax - spec.hMin);
      const kind = KINDS[Math.floor(r() * KINDS.length)];
      const painted = r() < 0.2;
      const tone = new Color(painted ? PAINT_TONES[Math.floor(r() * PAINT_TONES.length)] : BRICK_TONES[Math.floor(r() * BRICK_TONES.length)]);
      const cell = Math.floor(r() * ATLAS_COLS * ATLAS_ROWS) + (painted ? 0.5 : 0);
      const lean = (r() - 0.5) * 0.016;
      const local = new Matrix4().makeRotationZ(lean).premultiply(new Matrix4().makeTranslation(x, 0, 0)).premultiply(frame);
      // Facade + body
      const geo = new ExtrudeGeometry(gableShape(kind, w, h), { depth: spec.depth, bevelEnabled: false, curveSegments: 5 });
      geo.translate(0, 0, -spec.depth);
      geo.applyMatrix4(local);
      parts.push(tag(geo, cell, w, h, tone, spec.facing));
      // White gable edging (not on painted or cornice houses, whose cornice is already white)
      if (!painted || kind === 'cornice') {
        const tg = new ExtrudeGeometry(gableTrimShape(kind, w, h, kind === 'cornice' ? 0.08 : 0.16), { depth: 0.4, bevelEnabled: false, curveSegments: 5 });
        tg.translate(0, 0, -0.46);
        tg.applyMatrix4(local);
        parts.push(tag(tg, -1, 1, 1, trimTone));
      }
      // Hoisting beam under the apex
      const beam = new BoxGeometry(0.22, 0.24, 1.0);
      beam.translate(w / 2, h * (kind === 'cornice' ? 0.9 : 0.93) - 0.25, 0.5);
      beam.applyMatrix4(local);
      parts.push(tag(beam, -1, 1, 1, beamTone));
      houses++;
      x += w + (r() < 0.08 ? 0.4 : 0.01);
    }
  };

  const facingZ = new Vector3(0, 0, 1);
  // Front row across the canal, broken by the side canal mouth.
  for (const [x0, x1] of [[-150, SIDE_X0 - SIDE_STREET], [SIDE_X1 + SIDE_STREET, 70]]) {
    row({ origin: new Vector3(0, QUAY_Y, FACADE_Z), facing: facingZ, x0, x1, depth: 13, hMin: 12.5, hMax: 17.5 });
  }
  // Second row behind (only roofs and gables peek through)
  for (const [x0, x1] of [[-170, SIDE_X0 - SIDE_STREET - 12], [SIDE_X1 + SIDE_STREET + 12, 80]]) {
    row({ origin: new Vector3(0, QUAY_Y, FACADE_Z - 15), facing: facingZ, x0, x1, depth: 12, hMin: 14, hMax: 20 });
  }
  // Side canal, left bank: facades face +x and recede from the window.
  row({ origin: new Vector3(SIDE_X0 - SIDE_STREET, QUAY_Y, FACADE_Z - 13.05), facing: new Vector3(1, 0, 0), x0: 0, x1: 165, depth: 12, hMin: 12, hMax: 17.5 });
  // Side canal, right bank (mostly hidden; completes the roofline).
  row({ origin: new Vector3(SIDE_X1 + SIDE_STREET, QUAY_Y, -260), facing: new Vector3(-1, 0, 0), x0: 0, x1: 158, depth: 12, hMin: 12, hMax: 17 });
  // Cross row closing the side canal's vanishing point
  row({ origin: new Vector3(0, QUAY_Y, -268), facing: facingZ, x0: -70, x1: -5, depth: 12, hMin: 13, hMax: 18 });

  // --- Landmarks ---------------------------------------------------------------------------------
  const stone = new Color('#5a4c45');
  const copper = new Color('#4f7a68');
    parts.push(...tower(-79, -235, 0.78, stone, copper));
  parts.push(...dome(-69, -292, stone, copper));

  // --- Quays, streets and canal walls -----------------------------------------------------------
  const quayBrick = new Color('#4a2e26');
  const cobble = new Color('#3a3532');
  const coping = new Color('#9d968b');
  const lowY = WATER_Y - 1.5;
  // far quay wall + street (two pieces either side of the side canal)
  for (const [xa, xb] of [[-220, SIDE_X0], [SIDE_X1, 140]] as const) {
    parts.push(slab(xa, xb, lowY, QUAY_Y - 0.1, FAR_QUAY_Z, FAR_QUAY_Z - 0.8, quayBrick, CELL_MOTTLED));
    parts.push(slab(xa, xb, QUAY_Y - 0.12, QUAY_Y + 0.02, FAR_QUAY_Z + 0.05, FAR_QUAY_Z - 0.55, coping));
    parts.push(slab(xa, xb, lowY, QUAY_Y, FAR_QUAY_Z - 0.8, FACADE_Z - 30, cobble));
  }
  // side canal walls + bank streets
  parts.push(slab(SIDE_X0 - 0.8, SIDE_X0, lowY, QUAY_Y - 0.1, FAR_QUAY_Z - 9, -265, quayBrick, CELL_MOTTLED));
  parts.push(slab(SIDE_X1, SIDE_X1 + 0.8, lowY, QUAY_Y - 0.1, FAR_QUAY_Z - 9, -265, quayBrick, CELL_MOTTLED));
  parts.push(slab(SIDE_X0 - 0.55, SIDE_X0 + 0.05, QUAY_Y - 0.12, QUAY_Y + 0.02, FAR_QUAY_Z - 9, -265, coping));
  parts.push(slab(SIDE_X1 - 0.05, SIDE_X1 + 0.55, QUAY_Y - 0.12, QUAY_Y + 0.02, FAR_QUAY_Z - 9, -265, coping));
  parts.push(slab(SIDE_X0 - SIDE_STREET - 14, SIDE_X0 - 0.5, lowY, QUAY_Y, FAR_QUAY_Z - 8, -265, cobble));
  parts.push(slab(SIDE_X1 + 0.5, SIDE_X1 + SIDE_STREET + 14, lowY, QUAY_Y, FAR_QUAY_Z - 8, -265, cobble));
  // near quay (below the window; seen in reflections and from drifted cameras)
  parts.push(slab(-220, 140, lowY, QUAY_Y - 0.1, NEAR_QUAY_Z, NEAR_QUAY_Z + 0.8, quayBrick, CELL_MOTTLED));
  parts.push(slab(-220, 140, lowY, QUAY_Y, NEAR_QUAY_Z + 0.8, 8, cobble));

  // --- Bridge over the side canal mouth ----------------------------------------------------------
  const bridge: BridgeSpec = { cx: (SIDE_X0 + SIDE_X1) / 2, zFront: FAR_QUAY_Z + 0.2, width: 10, halfLen: 7.6, hump: 1.2 };
  parts.push(...bridgeParts(bridge, new Color('#6a3226'), new Color('#a89e8f')));
  for (const lx of [-6.4, 6.4]) {
    for (const z of [bridge.zFront - 0.19, bridge.zFront - bridge.width + 0.19]) {
      const y = bridgeDeckY(bridge, lx) + 0.98;
      const lp = lampPost(bridge.cx + lx, y, z, 2.3);
      parts.push(...lp.parts);
      lanterns.push(lp.lantern);
    }
  }

  // --- Far-quay furniture: lamps, elms, railings, bollards, bikes --------------------------------
  const edgeZ = FAR_QUAY_Z - 1.1;
  const inSide = (x: number, pad = 0) => x > SIDE_X0 - SIDE_STREET - pad && x < SIDE_X1 + SIDE_STREET + pad;
  for (let x = -122; x < 60; x += 15) {
    if (inSide(x, 2)) continue;
    const lp = lampPost(x, QUAY_Y, edgeZ);
    parts.push(...lp.parts);
    lanterns.push(lp.lantern);
  }
  const elmXs = [-112, -84, -54, -14, 9, 33, 54];
  for (const x of elmXs) parts.push(...elm(x, QUAY_Y, FAR_QUAY_Z - 3.2, r, 0.95 + r() * 0.15));
  // elms along the side canal's left bank
  for (const z of [-150, -190]) parts.push(...elm(SIDE_X0 - 2, QUAY_Y, z, r, 0.9));
  // Low iron railing on the quay edge near the bridge, with bikes leaning on it.
  const iron = new Color('#121314');
  const railZ = FAR_QUAY_Z - 0.7;
  for (const [xa, xb] of [[-62, SIDE_X0 - SIDE_STREET + 0.4], [SIDE_X1 + SIDE_STREET - 0.4, -4]] as const) {
    parts.push(slab(xa, xb, QUAY_Y + 0.86, QUAY_Y + 0.92, railZ - 0.03, railZ + 0.03, iron));
    parts.push(slab(xa, xb, QUAY_Y + 0.42, QUAY_Y + 0.46, railZ - 0.02, railZ + 0.02, iron));
    for (let x = xa; x <= xb; x += 1.6) parts.push(slab(x - 0.03, x + 0.03, QUAY_Y, QUAY_Y + 0.92, railZ - 0.03, railZ + 0.03, iron));
  }
  // Amsterdammertjes (bollards) elsewhere along the edge
  const bollard = new Color('#3b1e17');
  for (let x = -130; x < 60; x += 1.9) {
    if (inSide(x, 1) || (x > -62 && x < -4)) continue;
    parts.push(plain(new CylinderGeometry(0.07, 0.09, 0.8, 6), bollard, new Matrix4().makeTranslation(x, QUAY_Y + 0.4, edgeZ + 0.5)));
  }
  const bikeTones = ['#1b1b1d', '#20314a', '#5b1c18', '#c8c2b0', '#2d3b2b', '#151515', '#6a5a3a'].map((c) => new Color(c));
  const bikeSpots: number[] = [];
  for (let x = -52; x < -43; x += 1.0 + r() * 0.9) bikeSpots.push(x);
  for (let x = -25; x < -6; x += 0.9 + r() * 1.3) if (r() < 0.8) bikeSpots.push(x);
  let bikes = 0;
  bikeSpots.forEach((x, i) => {
    const tone = bikeTones[Math.floor(r() * bikeTones.length)];
    // parked side-on along the railing, leaning against it (two staggered ranks)
    const yaw = (r() < 0.5 ? 0 : Math.PI) + (r() - 0.5) * 0.25;
    const m = new Matrix4().makeRotationX(0.1 + r() * 0.12)
      .premultiply(new Matrix4().makeRotationY(yaw))
      .premultiply(new Matrix4().makeTranslation(x, QUAY_Y, railZ - (i % 2 ? 0.35 : 0.8)));
    for (const g of bikeGeometry(tone)) { g.applyMatrix4(m); parts.push(g); }
    bikes++;
  });

  // --- Moored houseboat (woonboot) along the far quay ---------------------------------------------
  {
    const x0 = -24.5, x1 = -11, zc = FAR_QUAY_Z + 2.5;
    const hull = new Color('#1d2a24');
    const cabin = new Color('#6b5a44');
    parts.push(slab(x0, x1, WATER_Y - 0.6, WATER_Y + 0.75, zc - 1.9, zc + 1.9, hull));
    parts.push(slab(x0 + 0.1, x1 - 0.1, WATER_Y + 0.75, WATER_Y + 0.85, zc - 1.95, zc + 1.95, new Color('#b8ad98')));
    parts.push(slab(x0 + 1.2, x1 - 2.2, WATER_Y + 0.85, WATER_Y + 3.0, zc - 1.6, zc + 1.6, cabin));
    parts.push(slab(x0 + 1.0, x1 - 2.0, WATER_Y + 3.0, WATER_Y + 3.18, zc - 1.8, zc + 1.8, new Color('#2b2522')));
    // windows (glow mesh) along the canal side, plus planters on the roof
    for (let x = x0 + 2; x < x1 - 3; x += 1.9) {
      glow(new BoxGeometry(1.1, 0.8, 0.05), new Color(0.5, 0.33, 0.17), new Matrix4().makeTranslation(x + 0.5, WATER_Y + 2.0, zc + 1.62));
      parts.push(slab(x - 0.05, x + 1.05, WATER_Y + 1.52, WATER_Y + 2.48, zc + 1.6, zc + 1.63, new Color('#e2dccd')));
    }
    for (let x = x0 + 1.6; x < x1 - 2.5; x += 1.3) {
      parts.push(slab(x, x + 0.6, WATER_Y + 3.18, WATER_Y + 3.45, zc + 1.2, zc + 1.6, new Color('#3c2a1e')));
      parts.push(plain(new SphereGeometry(0.4, 5, 4), new Color(r() < 0.5 ? '#3d4a24' : '#6e5524'), new Matrix4().makeTranslation(x + 0.3, WATER_Y + 3.6, zc + 1.4), -3));
    }
    lanterns.push(new Vector3(x1 - 1.4, WATER_Y + 2.2, zc + 1.7));
  }
  // A small open sloop tied up near the bridge
  parts.push(slab(-50, -44.5, WATER_Y - 0.3, WATER_Y + 0.45, FAR_QUAY_Z + 0.9, FAR_QUAY_Z + 2.7, new Color('#34241a')));
  parts.push(slab(-49.7, -44.8, WATER_Y + 0.25, WATER_Y + 0.32, FAR_QUAY_Z + 1.0, FAR_QUAY_Z + 2.6, new Color('#7a6648')));

  const geometry = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());

  const material = new ShaderMaterial({
    uniforms: {
      ...skyUniforms,
      uFacade: { value: albedo },
      uMask: { value: mask },
      uCityLights: { value: 0 },
      uDusk: { value: 0 },
      uSunI: { value: 1 },
      uAmbientK: { value: 1 },
      uQuayY: { value: QUAY_Y },
      uAtlas: { value: [ATLAS_COLS, ATLAS_ROWS] },
    },
    vertexShader: /* glsl */ `
      attribute float aCell;
      attribute vec2 aSize;
      attribute vec3 aTone;
      attribute vec3 aFacing;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vWorld;
      varying float vCell;
      varying vec2 vSize;
      varying vec3 vTone;
      varying vec3 vFacing;
      void main() {
        vUv = uv; vCell = aCell; vSize = aSize; vTone = aTone; vFacing = aFacing;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      ${SKY_GLSL}
      uniform sampler2D uFacade, uMask;
      uniform float uCityLights, uDusk, uSunI, uAmbientK, uQuayY;
      uniform vec2 uAtlas;
      varying vec2 vUv;
      varying vec3 vNormalW;
      varying vec3 vWorld;
      varying float vCell;
      varying vec2 vSize;
      varying vec3 vTone;
      varying vec3 vFacing;
      void main() {
        vec3 N = normalize(vNormalW);
        vec3 V = vWorld - cameraPosition;
        float dist = length(V);
        vec3 Vn = V / dist;
        float cellId = floor(vCell + 0.01);
        bool front = cellId >= 0.0 && dot(N, vFacing) > 0.6;
        vec3 alb = vTone;
        float cover = 0.0;
        float win = 0.0;
        if (front) {
          vec2 f = clamp(vUv / vSize, 0.001, 0.999);
          vec2 cell = vec2(mod(cellId, uAtlas.x), floor(cellId / uAtlas.x));
          vec2 auv = vec2((cell.x + f.x) / uAtlas.x, 1.0 - (cell.y + (1.0 - f.y)) / uAtlas.y);
          vec3 tex = texture2D(uFacade, auv).rgb;
          vec3 mk = texture2D(uMask, auv).rgb;
          cover = mk.r;
          win = mk.g;
          float lum = dot(tex, vec3(0.3, 0.59, 0.11)) / 0.215;
          bool painted = fract(vCell) > 0.25;
          vec3 tinted = vTone * (painted ? mix(1.0, lum, 0.35) : lum);
          alb = mix(tex, tinted, mk.b);
        } else if (cellId >= 0.0) {
          // side walls: bare weathered brick; roofs: dark tiles
          float n = skyNoise(vWorld.zy * vec2(0.7, 1.6) + vWorld.x) * 0.6 + skyNoise(vWorld.xy * 5.0 + vWorld.zx * 4.0) * 0.4;
          alb = (fract(vCell) > 0.25 ? vec3(0.16, 0.07, 0.05) : vTone * 0.85) * (0.7 + 0.6 * n);
          if (N.y > 0.3) alb = vec3(0.05, 0.045, 0.045);
        } else if (cellId < -1.5 && cellId > -2.5) {
          // weathered brick / stone: large blotches plus fine speckle
          float n = skyNoise(vWorld.xy * vec2(0.9, 2.2) + vWorld.z * 0.7) * 0.6 + skyNoise(vWorld.xy * 7.0 + vWorld.zx * 3.0) * 0.4;
          alb *= 0.72 + 0.56 * n;
        }
        bool leaf = cellId < -2.5;
        float isWin = smoothstep(0.2, 0.8, cover);

        // Sun (mostly behind the houses at sundown) + generous sky fill so facades stay legible.
        float sunUp = smoothstep(-0.02, 0.06, uSunDir.y);
        float ndl = max(dot(N, uSunDir), 0.0) * sunUp;
        float upness = clamp(N.y, 0.0, 1.0);
        // Facades face ENE, away from the sunset: lit by the cooler eastern sky (warm/cool separation).
        vec3 fill = mix(mix(uHorizon, uZenith, 0.62) * 0.95 + uGlow * 0.1, uZenith * 0.9 + uHorizon * 0.2, upness);
        // Street-level occlusion: trees, the quay and the houses opposite hide much of the sky from the ground floors.
        float skyView = mix(0.62, 1.0, smoothstep(0.0, 7.0, vWorld.y - uQuayY)) * (0.85 + 0.15 * upness);
        vec3 col = alb * (fill * uAmbientK * 0.7 * skyView + vec3(0.03, 0.035, 0.06) * uNight + uSunColor * uSunI * ndl * 0.32);
        if (leaf) {
          // backlit leaves glow when the sun is behind them
          col += alb * uSunColor * uSunI * pow(max(dot(Vn, uSunDir), 0.0), 6.0) * 0.35;
        }
        // Daytime glass reflects the sky.
        col = mix(col, skyGradient(reflect(Vn, N)) * 0.4, isWin * 0.45 * (1.0 - uNight));

        // Street-lamp spill: warm light pooling near street level after dusk.
        float hgt = max(vWorld.y - uQuayY, 0.0);
        float spill = uCityLights * exp(-hgt / 3.2) * (0.55 + 0.45 * smoothstep(-0.5, 0.5, N.y + 0.3));
        col += alb * vec3(1.0, 0.58, 0.28) * spill * 0.5;

        // Windows switch on one by one: a few at sundown, most by night.
        // From ~35 min before sunset a random fifth of the windows are already lit; most by night.
        float frac = max(uCityLights * 0.5 + 0.05 * smoothstep(0.25, 0.03, uSunDir.y), 0.2 * uDusk);
        float on = isWin * step(0.02, win) * step(win, frac);
        vec3 warm = mix(vec3(1.0, 0.52, 0.2), vec3(1.0, 0.8, 0.52), fract(win * 17.0));
        float tv = step(0.94, fract(win * 53.0));
        warm = mix(warm, vec3(0.45, 0.62, 1.0) * (0.75 + 0.25 * sin(uSkyTime * 6.0 + win * 90.0)), tv);
        col = mix(col, col * 0.25, on) + warm * on * (0.36 + 0.34 * fract(win * 31.0));

        // Aerial haze, canal mist and sunbeams; lit windows punch through.
        vec4 at = atmos(vWorld);
        col = mix(col, at.rgb, (1.0 - at.a) * (1.0 - on * 0.6));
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

  // --- Emissive bits: lanterns + houseboat windows ------------------------------------------------
  for (const p of lanterns) glow(new BoxGeometry(0.34, 0.5, 0.34), lanternColor, new Matrix4().makeTranslation(p.x, p.y, p.z));
  const glowMat = new MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const glowMesh = new Mesh(mergeGeometries(glowParts, false)!, glowMat);
  glowParts.forEach((p) => p.dispose());
  glowMesh.name = 'city_glow';
  glowMesh.frustumCulled = false;
  glowMesh.layers.enable(REFLECT_LAYER);
  group.add(glowMesh);

  // Soft halos: a warm bloom round every lantern, and the bulb strings outlining the bridge arches and parapet.
  // Additive points (two draw calls), reflected in the canal with the rest of the city.
  const haloTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.12, 'rgba(255,230,190,0.85)');
    grad.addColorStop(0.35, 'rgba(255,170,90,0.25)');
    grad.addColorStop(1, 'rgba(255,140,60,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return new CanvasTexture(c);
  })();
  const halos = (pts: Vector3[], size: number) => {
    const m = new PointsMaterial({ map: haloTex, size, sizeAttenuation: true, transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false, color: 0 });
    const p = new Points(new BufferGeometry().setFromPoints(pts), m);
    p.frustumCulled = false;
    p.layers.enable(REFLECT_LAYER);
    group.add(p);
    return m;
  };
  const lampHalo = halos(lanterns, 2.4);
  const bulbHalo = halos(bridgeBulbs(bridge), 0.55);
  const warmLamp = new Color(1.0, 0.62, 0.3);
  const warmBulb = new Color(1.0, 0.72, 0.42);

  // --- A canal tour boat drifting along -----------------------------------------------------------
  const boat = new Group();
  {
    const hull = tag(new BoxGeometry(13, 1.1, 3.2), -1, 1, 1, new Color('#1b1d22'));
    const deck = tag(new BoxGeometry(12.6, 0.12, 3.25), -1, 1, 1, new Color('#bdb5a4'));
    deck.translate(0, 0.6, 0);
    const roof = tag(new BoxGeometry(9.5, 0.1, 2.8), -1, 1, 1, new Color('#2a3036'));
    roof.translate(0.4, 1.95, 0);
    const bm = new Mesh(mergeGeometries([hull, deck, roof])!, material);
    const cabinGlow = new Mesh(new BoxGeometry(9.3, 1.2, 2.7), new MeshBasicMaterial({ color: '#ffb46a', toneMapped: false, transparent: true, opacity: 0.85 }));
    cabinGlow.position.set(0.4, 1.3, 0);
    boat.add(bm, cabinGlow);
    boat.position.set(-90, WATER_Y + 0.45, -50);
    boat.userData = { speed: 1.1, glow: cabinGlow };
    boat.traverse((o) => o.layers.enable(REFLECT_LAYER));
    group.add(boat);
  }

  const tris = (geometry.attributes.position.count + (glowMesh.geometry.attributes.position.count)) / 3;
  console.info(`[city] ${houses} houses, ${bikes} bikes, ${lanterns.length} lamps, ~${Math.round(tris / 1000)}k triangles`);

  let lastT = 0;
  return {
    group,
    material,
    update(t, cityLights, sunIntensity, ambient, dusk = 0) {
      const dt = Math.min(0.1, Math.max(0, t - lastT));
      lastT = t;
      const u = material.uniforms;
      u.uCityLights.value = cityLights;
      u.uSunI.value = sunIntensity;
      u.uAmbientK.value = ambient;
      u.uDusk.value = dusk;
      // Lamps switch on at dusk (photocells), then brighten as the sky darkens around them.
      const lamps = Math.max(cityLights, dusk * 0.55);
      glowMat.color.setScalar(0.06 + lamps * 2.2);
      lampHalo.color.copy(warmLamp).multiplyScalar(lamps * 1.1);
      bulbHalo.color.copy(warmBulb).multiplyScalar(lamps * 1.6);
      boat.position.x += (boat.userData.speed as number) * dt;
      if (boat.position.x > 80) boat.position.x = -160;
      boat.position.y = WATER_Y + 0.45 + Math.sin(t * 0.8) * 0.05;
      (boat.userData.glow as Mesh<BoxGeometry, MeshBasicMaterial>).material.color.setRGB(1, 0.65, 0.35).multiplyScalar(0.12 + cityLights * 1.6);
    },
  };
}

/** A church tower in the Westerkerk spirit: square base, stacked octagonal stages, spire. */
function tower(x: number, z: number, scale: number, tone: Color, accent: Color): BufferGeometry[] {
  const parts: BufferGeometry[] = [];
  const base = 8 * scale;
  let y = QUAY_Y;
  // nave roof beside the tower
  parts.push(plain(new BoxGeometry(14 * scale, 18 * scale, 36 * scale), tone, new Matrix4().makeTranslation(x - 4 * scale, y + 9 * scale, z - 22 * scale)));
  const roof = new CylinderGeometry(0.01, 10 * scale, 8 * scale, 4, 1);
  roof.rotateY(Math.PI / 4);
  roof.scale(0.72, 1, 2.6);
  parts.push(plain(roof, new Color('#2a2b30'), new Matrix4().makeTranslation(x - 4 * scale, y + 22 * scale, z - 22 * scale)));
  parts.push(plain(new BoxGeometry(base, 30 * scale, base), tone, new Matrix4().makeTranslation(x, y + 15 * scale, z)));
  y += 30 * scale;
  parts.push(plain(new BoxGeometry(base * 1.08, 0.8 * scale, base * 1.08), new Color('#c9c0b0'), new Matrix4().makeTranslation(x, y, z)));
  const stages = [[0.75, 8], [0.6, 7], [0.45, 6]] as const;
  for (const [rr, hgt] of stages) {
    const g = new CylinderGeometry(base * rr * 0.55, base * rr * 0.6, hgt * scale, 8);
    parts.push(plain(g, tone, new Matrix4().makeTranslation(x, y + (hgt * scale) / 2, z)));
    y += hgt * scale;
    parts.push(plain(new CylinderGeometry(base * rr * 0.66, base * rr * 0.66, 0.6 * scale, 8), accent, new Matrix4().makeTranslation(x, y, z)));
  }
  parts.push(plain(new CylinderGeometry(0.05, base * 0.22, 14 * scale, 8), accent, new Matrix4().makeTranslation(x, y + 7 * scale, z)));
  parts.push(plain(new SphereGeometry(0.6 * scale, 6, 4), new Color('#c9a24a'), new Matrix4().makeTranslation(x, y + 14.4 * scale, z)));
  return parts;
}

/** A domed church (drum, copper dome, lantern) far off for skyline interest. */
function dome(x: number, z: number, tone: Color, copper: Color): BufferGeometry[] {
  const parts: BufferGeometry[] = [];
  let y = QUAY_Y;
  parts.push(plain(new BoxGeometry(22, 24, 40), tone, new Matrix4().makeTranslation(x, y + 12, z)));
  y += 24;
  parts.push(plain(new CylinderGeometry(8, 8.5, 14, 16), tone, new Matrix4().makeTranslation(x, y + 7, z)));
  y += 14;
  parts.push(plain(new CylinderGeometry(8.9, 8.9, 0.8, 16), new Color('#c9c0b0'), new Matrix4().makeTranslation(x, y, z)));
  const d = new SphereGeometry(8.2, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  d.scale(1, 1.15, 1);
  parts.push(plain(d, copper, new Matrix4().makeTranslation(x, y, z)));
  y += 9.4;
  parts.push(plain(new CylinderGeometry(1.4, 1.6, 4, 8), new Color('#c9c0b0'), new Matrix4().makeTranslation(x, y + 2, z)));
  parts.push(plain(new CylinderGeometry(0.05, 1.5, 4, 8), copper, new Matrix4().makeTranslation(x, y + 6, z)));
  // two small west towers
  for (const dx of [-10, 10]) {
    parts.push(plain(new BoxGeometry(5, 30, 5), tone, new Matrix4().makeTranslation(x + dx, QUAY_Y + 15, z + 19)));
    parts.push(plain(new CylinderGeometry(0.05, 3.2, 7, 4), new Color('#2a2b30'), new Matrix4().makeTranslation(x + dx, QUAY_Y + 33.5, z + 19)));
  }
  return parts;
}
