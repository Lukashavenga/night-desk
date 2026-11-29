import {
  Color, CylinderGeometry, DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, Mesh, PlaneGeometry,
  RedFormat, RepeatWrapping, ShaderMaterial, Vector2, type ColorRepresentation,
} from 'three';
import { glowBlend } from './glow';

/**
 * The same 4-octave value-noise fbm the shaders used to compute per pixel, baked once into a small
 * tiling texture (the base octave spans 8 texels-cells across the tile). Two texture reads instead of
 * ~32 hash evaluations per pixel per sheet: the same drifting smoke for a fraction of the GPU time,
 * which matters on phones where the haze covers a large share of the screen.
 */
let noiseTex: DataTexture | undefined;
function bakedNoise(): DataTexture {
  if (noiseTex) return noiseTex;
  const N = 256;
  const data = new Uint8Array(N * N);
  const hash = (x: number, y: number, p: number) => {
    const xi = ((x % p) + p) % p;
    const yi = ((y % p) + p) % p;
    let h = Math.imul(xi * 374761393 + yi * 668265263 + p * 1013904223, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const vnoise = (x: number, y: number, p: number) => {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy, p), b = hash(ix + 1, iy, p), c = hash(ix, iy + 1, p), d = hash(ix + 1, iy + 1, p);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let v = 0;
    let amp = 0.5;
    let period = 8;
    for (let o = 0; o < 4; o++) {
      v += amp * vnoise((x / N) * period, (y / N) * period, period);
      amp *= 0.5;
      period *= 2;
    }
    data[y * N + x] = Math.round(Math.min(1, v / 0.9375) * 255);
  }
  noiseTex = new DataTexture(data, N, N, RedFormat);
  noiseTex.wrapS = noiseTex.wrapT = RepeatWrapping;
  noiseTex.magFilter = LinearFilter;
  noiseTex.minFilter = LinearMipmapLinearFilter;
  noiseTex.generateMipmaps = true;
  noiseTex.needsUpdate = true;
  return noiseTex;
}

/**
 * Cheap atmosphere: no raymarching, just additive sheets and cones that read as light in a slightly
 * dusty room. A haze sheet is a wall-parallel plane of slowly drifting fbm, brightest round a centre
 * and graded between two colours bottom to top; a light cone is an open cone that fades away from
 * its apex and toward its silhouette, the way a lamp beam looks in a smoky room.
 */

const NOISE = /* glsl */ `
  uniform sampler2D uNoise;
  // Baked 4-octave fbm, one base-octave cell per unit of p (the tile holds 8 cells).
  float fbm(vec2 p) { return texture2D(uNoise, p * 0.125).r * 0.94; }
`;

export interface HazeSheet {
  mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  update(t: number): void;
  setStrength(k: number): void;
}

/** A drifting sheet of haze, `w` × `h` metres, facing +z. */
export function hazeSheet(w: number, h: number, opts: {
  bottom: ColorRepresentation; top: ColorRepresentation; strength: number;
  centre?: [number, number]; radius?: [number, number]; scale?: number; seed?: number;
}): HazeSheet {
  const material = glowBlend(new ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uBottom: { value: new Color(opts.bottom) },
      uTop: { value: new Color(opts.top) },
      uStrength: { value: opts.strength },
      uCentre: { value: new Vector2(...(opts.centre ?? [0.5, 0.5])) },
      uRadius: { value: new Vector2(...(opts.radius ?? [0.6, 0.6])) },
      uScale: { value: new Vector2(w, h).multiplyScalar(opts.scale ?? 1.6) },
      uSeed: { value: opts.seed ?? 0 },
      uNoise: { value: bakedNoise() },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uBottom; uniform vec3 uTop; uniform float uStrength;
      uniform vec2 uCentre; uniform vec2 uRadius; uniform vec2 uScale; uniform float uSeed;
      varying vec2 vUv;
      ${NOISE}
      void main() {
        vec2 p = vUv * uScale + uSeed;
        // Two layers drifting at different speeds and directions: slow curling smoke, not a scrolling texture.
        float n = fbm(p + vec2(uTime * 0.021, uTime * 0.008));
        n = 0.55 * n + 0.45 * fbm(p * 1.7 - vec2(uTime * 0.013, -uTime * 0.017) + n * 0.8);
        n = smoothstep(0.28, 0.78, n);
        float r = length((vUv - uCentre) / uRadius);
        float fall = 1.0 - smoothstep(0.0, 1.0, r);
        // Fade every edge so the sheet never shows a border.
        vec2 e = smoothstep(vec2(0.0), vec2(0.12), vUv) * smoothstep(vec2(0.0), vec2(0.12), 1.0 - vUv);
        vec3 col = mix(uBottom, uTop, smoothstep(0.0, 1.0, vUv.y));
        gl_FragColor = vec4(col * (0.35 + 0.65 * n) * fall * e.x * e.y * uStrength, 1.0);
      }
    `,
    toneMapped: false,
  }));
  const mesh = new Mesh(new PlaneGeometry(w, h), material);
  mesh.name = 'haze';
  mesh.renderOrder = 4;
  mesh.frustumCulled = false;
  const base = opts.strength;
  return {
    mesh,
    update(t) {
      material.uniforms.uTime.value = t;
    },
    setStrength(k) {
      material.uniforms.uStrength.value = base * k;
    },
  };
}

export interface LightCone {
  mesh: Mesh<CylinderGeometry, ShaderMaterial>;
  setStrength(k: number): void;
}

/**
 * A visible beam: an open cone whose apex (radius r0) is at the origin and which opens along −y to
 * radius r1 at `len`. Point it by rotating the mesh (local −y is the beam direction).
 */
export function lightCone(
  len: number, r0: number, r1: number, color: ColorRepresentation, strength: number,
  /** World planes the beam dissolves into (desk top y, back wall z), so it never cuts a hard line across them. */
  soft: { floorY?: number; wallZ?: number } = {},
): LightCone {
  const geo = new CylinderGeometry(r0, r1, len, 40, 1, true).translate(0, -len / 2, 0);
  const material = glowBlend(new ShaderMaterial({
    uniforms: {
      uColor: { value: new Color(color) }, uStrength: { value: strength }, uLen: { value: len }, uTime: { value: 0 }, uNoise: { value: bakedNoise() },
      uFloorY: { value: soft.floorY ?? -100 }, uWallZ: { value: soft.wallZ ?? -100 },
    },
    vertexShader: /* glsl */ `
      varying float vAlong; varying vec3 vN; varying vec3 vV; varying vec3 vPos; varying vec3 vWorld;
      uniform float uLen;
      void main() {
        vAlong = -position.y / uLen;
        vPos = position;
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uStrength; uniform float uTime; uniform float uFloorY; uniform float uWallZ;
      varying float vAlong; varying vec3 vN; varying vec3 vV; varying vec3 vPos; varying vec3 vWorld;
      ${NOISE}
      void main() {
        // Bright at the shade, gone by the end; soft at the silhouette, dense through the middle.
        float along = pow(1.0 - clamp(vAlong, 0.0, 1.0), 1.6) * smoothstep(0.0, 0.08, vAlong);
        float face = pow(abs(dot(normalize(vN), normalize(vV))), 2.2);
        along *= smoothstep(0.0, 0.14, vWorld.y - uFloorY) * smoothstep(0.0, 0.16, vWorld.z - uWallZ);
        float dust = 0.75 + 0.5 * fbm(vPos.xz * 9.0 + vec2(0.0, vPos.y * 4.0) + uTime * 0.05);
        gl_FragColor = vec4(uColor * along * face * dust * uStrength, 1.0);
      }
    `,
    side: DoubleSide,
    toneMapped: false,
  }));
  const mesh = new Mesh(geo, material);
  mesh.name = 'light_cone';
  mesh.renderOrder = 4;
  const base = strength;
  return {
    mesh,
    setStrength(k) {
      material.uniforms.uStrength.value = base * k;
    },
  };
}
