import {
  AdditiveBlending, Color, CylinderGeometry, DoubleSide, Mesh, PlaneGeometry, ShaderMaterial, Vector2, type ColorRepresentation,
} from 'three';

/**
 * Cheap atmosphere: no raymarching, just additive sheets and cones that read as light in a slightly
 * dusty room. A haze sheet is a wall-parallel plane of slowly drifting fbm, brightest round a centre
 * and graded between two colours bottom to top; a light cone is an open cone that fades away from
 * its apex and toward its silhouette, the way a lamp beam looks in a smoky room.
 */

const NOISE = /* glsl */ `
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0; float a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + vec2(17.1, 9.3); a *= 0.5; }
    return v;
  }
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
  const material = new ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uBottom: { value: new Color(opts.bottom) },
      uTop: { value: new Color(opts.top) },
      uStrength: { value: opts.strength },
      uCentre: { value: new Vector2(...(opts.centre ?? [0.5, 0.5])) },
      uRadius: { value: new Vector2(...(opts.radius ?? [0.6, 0.6])) },
      uScale: { value: new Vector2(w, h).multiplyScalar(opts.scale ?? 1.6) },
      uSeed: { value: opts.seed ?? 0 },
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
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    toneMapped: false,
  });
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
export function lightCone(len: number, r0: number, r1: number, color: ColorRepresentation, strength: number): LightCone {
  const geo = new CylinderGeometry(r0, r1, len, 40, 1, true).translate(0, -len / 2, 0);
  const material = new ShaderMaterial({
    uniforms: { uColor: { value: new Color(color) }, uStrength: { value: strength }, uLen: { value: len }, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying float vAlong; varying vec3 vN; varying vec3 vV; varying vec3 vPos;
      uniform float uLen;
      void main() {
        vAlong = -position.y / uLen;
        vPos = position;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uStrength; uniform float uTime;
      varying float vAlong; varying vec3 vN; varying vec3 vV; varying vec3 vPos;
      ${NOISE}
      void main() {
        // Bright at the shade, gone by the end; soft at the silhouette, dense through the middle.
        float along = pow(1.0 - clamp(vAlong, 0.0, 1.0), 1.6) * smoothstep(0.0, 0.08, vAlong);
        float face = pow(abs(dot(normalize(vN), normalize(vV))), 1.4);
        float dust = 0.75 + 0.5 * fbm(vPos.xz * 9.0 + vec2(0.0, vPos.y * 4.0) + uTime * 0.05);
        gl_FragColor = vec4(uColor * along * face * dust * uStrength, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    toneMapped: false,
  });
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
