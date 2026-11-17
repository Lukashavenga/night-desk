import { Color, Vector3 } from 'three';
import type { SkyState } from '../time/skyState';

/** Uniforms shared by every material that needs the sky (dome, water, city fog). */
export const skyUniforms = {
  uZenith: { value: new Color() },
  uHorizon: { value: new Color() },
  uGlow: { value: new Color() },
  uSunColor: { value: new Color() },
  uSunDir: { value: new Vector3(0, 1, 0) },
  uMoonDir: { value: new Vector3(0, -1, 0) },
  uMoonPhase: { value: 0.5 },
  uStars: { value: 0 },
  uNight: { value: 0 },
  uCloud: { value: 0.35 },
  uSkyTime: { value: 0 },
};

export function updateSkyUniforms(s: SkyState, t: number): void {
  const u = skyUniforms;
  u.uZenith.value.copy(s.zenith);
  u.uHorizon.value.copy(s.horizon);
  u.uGlow.value.copy(s.glow);
  u.uSunColor.value.copy(s.sunColor);
  u.uSunDir.value.copy(s.sunDir);
  u.uMoonDir.value.copy(s.moonDir);
  u.uMoonPhase.value = s.moonPhase;
  u.uStars.value = s.stars;
  u.uNight.value = s.night;
  u.uCloud.value = s.cloud;
  u.uSkyTime.value = t;
}

/** GLSL: skyColor(dir) — gradient, sun/moon, clouds, stars. Shared by dome and water. */
export const SKY_GLSL = /* glsl */ `
uniform vec3 uZenith, uHorizon, uGlow, uSunColor, uSunDir, uMoonDir;
uniform float uMoonPhase, uStars, uNight, uCloud, uSkyTime;

float skyHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float skyNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(skyHash(i), skyHash(i + vec2(1, 0)), u.x), mix(skyHash(i + vec2(0, 1)), skyHash(i + vec2(1, 1)), u.x), u.y);
}
float skyFbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * skyNoise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return v;
}

vec3 skyGradient(vec3 d) {
  float h = d.y;
  vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.5));
  // Below the horizon: fade the horizon colour darker (seen only in reflections / gaps).
  col = mix(col, uHorizon * 0.55, smoothstep(0.0, -0.25, h));
  float sd = max(dot(d, uSunDir), 0.0);
  float band = exp(-abs(h) * 5.0);
  float sunUp = smoothstep(-0.2, 0.02, uSunDir.y);
  col += uGlow * sunUp * (pow(sd, 6.0) * 0.55 + pow(sd, 1.5) * 0.35 * band);
  // Soft dusk glow along the whole western horizon after sunset.
  col += uGlow * 0.25 * band * smoothstep(0.1, -0.15, uSunDir.y) * smoothstep(-0.35, -0.02, uSunDir.y);
  return col;
}

vec3 skyColor(vec3 d, bool withDiscs) {
  vec3 col = skyGradient(d);
  float h = d.y;

  // Stars
  if (uStars > 0.001 && h > 0.0) {
    vec2 sp = vec2(atan(d.z, d.x), asin(clamp(h, -1.0, 1.0))) * 220.0;
    vec2 cell = floor(sp);
    float r = skyHash(cell);
    vec2 fp = fract(sp) - 0.5 - (vec2(skyHash(cell + 3.1), skyHash(cell + 7.7)) - 0.5) * 0.6;
    float star = step(0.986, r) * smoothstep(0.12, 0.0, length(fp));
    float tw = 0.65 + 0.35 * sin(uSkyTime * (1.5 + r * 3.0) + r * 40.0);
    col += vec3(0.9, 0.95, 1.0) * star * tw * uStars * smoothstep(0.0, 0.25, h) * 2.5;
  }

  if (withDiscs) {
    // Sun disc (HDR so it blooms)
    float sd = dot(d, uSunDir);
    col += uSunColor * smoothstep(0.99955, 0.99975, sd) * 30.0 * smoothstep(-0.03, 0.0, uSunDir.y);
    // Moon disc with phase terminator
    float md = dot(d, uMoonDir);
    if (md > 0.9997 && uMoonDir.y > -0.02) {
      vec3 up = abs(uMoonDir.y) < 0.99 ? vec3(0, 1, 0) : vec3(1, 0, 0);
      vec3 mx = normalize(cross(up, uMoonDir));
      vec3 my = cross(uMoonDir, mx);
      vec2 mp = vec2(dot(d, mx), dot(d, my)) / 0.022; // disc radius ~1.3 deg (stylised)
      float r2 = dot(mp, mp);
      if (r2 < 1.0) {
        float z = sqrt(1.0 - r2);
        float ang = uMoonPhase * 6.28318;
        vec3 l = vec3(sin(ang), 0.0, -cos(ang));
        float lit = smoothstep(-0.05, 0.1, dot(vec3(mp, z), l));
        float crater = 0.85 + 0.15 * skyNoise(mp * 4.0 + 3.0);
        col = mix(col, vec3(1.0, 0.97, 0.88) * (0.05 + lit * 1.3 * crater), smoothstep(1.0, 0.92, r2));
      }
    }
  }

  // Clouds on a virtual plane
  if (h > 0.0) {
    vec2 cp = d.xz / (h + 0.06) * 0.9 + vec2(uSkyTime * 0.004, uSkyTime * 0.0015);
    float n = skyFbm(cp * 1.4);
    float cover = mix(0.72, 0.28, uCloud);
    float c = smoothstep(cover, cover + 0.22, n) * smoothstep(0.0, 0.12, h);
    float sd = max(dot(d, uSunDir), 0.0);
    vec3 shade = mix(uZenith * 0.6 + uHorizon * 0.25, uHorizon * 0.9, 0.4);
    vec3 lit = uGlow * (0.6 + 0.9 * pow(sd, 3.0)) * smoothstep(-0.25, 0.05, uSunDir.y);
    vec3 cloudCol = mix(shade, shade + lit, smoothstep(0.0, 0.6, skyFbm(cp * 2.6 + 4.0)));
    cloudCol = mix(cloudCol, vec3(0.05, 0.055, 0.08) + uHorizon * 0.15, uNight * 0.7);
    col = mix(col, cloudCol, c * 0.92);
  }
  return col;
}
`;
