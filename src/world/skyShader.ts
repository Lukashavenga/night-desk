import { Color, Vector3 } from 'three';
import type { SkyState } from '../time/skyState';
import { QUAY_Y, WATER_Y } from './cityParts';

/** Uniforms shared by every material that needs the sky (dome, water, city fog). */
export const skyUniforms = {
  uZenith: { value: new Color() },
  uHorizon: { value: new Color() },
  uGlow: { value: new Color() },
  uSunColor: { value: new Color() },
  uSunDir: { value: new Vector3(0, 1, 0) },
  /** Where the moon is drawn (real position, nudged into the window frame; see outside.ts). */
  uMoonDir: { value: new Vector3(0, -1, 0) },
  uMoonPhase: { value: 0.5 },
  /** Where the sun disc is drawn (real bearing, lifted just clear of the roofline; see outside.ts) and how much. */
  uSunDiscDir: { value: new Vector3(0, 1, 0) },
  uSunDiscShow: { value: 0 },
  /** Moon disc visibility 0..1 (up, and dark enough to notice). */
  uMoonShow: { value: 0 },
  /** Moonlight on clouds, mist and water 0..1 (phase, altitude, cloud cover). */
  uMoonLit: { value: 0 },
  uStars: { value: 0 },
  uNight: { value: 0 },
  uCloud: { value: 0.35 },
  /** Weather fog 0..1 and rain 0..1. */
  uFog: { value: 0 },
  uRain: { value: 0 },
  /** Low canal mist amount (hugs the water, thicker at dusk/night and in damp weather). */
  uMist: { value: 0.3 },
  /** City lights 0..1 (lamp glow in the mist, light pollution under low clouds). */
  uCity: { value: 0 },
  uWaterY: { value: WATER_Y },
  uQuayLevel: { value: QUAY_Y },
  uSkyTime: { value: 0 },
};

export interface SkyExtras {
  moonDir: Vector3;
  moonShow: number;
  moonLit: number;
  fog: number;
  rain: number;
  mist: number;
  sunDiscDir?: Vector3;
  sunDiscShow?: number;
}

export function updateSkyUniforms(s: SkyState, t: number, x?: SkyExtras): void {
  const u = skyUniforms;
  u.uZenith.value.copy(s.zenith);
  u.uHorizon.value.copy(s.horizon);
  u.uGlow.value.copy(s.glow);
  u.uSunColor.value.copy(s.sunColor);
  u.uSunDir.value.copy(s.sunDir);
  u.uMoonDir.value.copy(x?.moonDir ?? s.moonDir);
  u.uMoonPhase.value = s.moonPhase;
  u.uSunDiscDir.value.copy(x?.sunDiscDir ?? s.sunDir);
  u.uSunDiscShow.value = x?.sunDiscShow ?? 0;
  u.uMoonShow.value = x?.moonShow ?? 0;
  u.uMoonLit.value = x?.moonLit ?? 0;
  u.uStars.value = s.stars;
  u.uNight.value = s.night;
  u.uCloud.value = s.cloud;
  u.uFog.value = x?.fog ?? 0;
  u.uRain.value = x?.rain ?? 0;
  u.uMist.value = x?.mist ?? 0.3;
  u.uCity.value = s.cityLights;
  u.uSkyTime.value = t;
}

/**
 * GLSL shared by the dome, water and city:
 *   skyGradient(dir)   cheap gradient + sun glow (reflections, glass)
 *   skyColor(dir, discs) full sky: milky band, stars, moon, two cloud layers, sunbeams, weather haze
 *   atmos(worldPos)    aerial haze + canal mist + sun/lamp in-scatter: vec4(colour, transmittance)
 */
export const SKY_GLSL = /* glsl */ `
uniform vec3 uZenith, uHorizon, uGlow, uSunColor, uSunDir, uMoonDir, uSunDiscDir;
uniform float uSunDiscShow, uMoonPhase, uMoonShow, uMoonLit, uStars, uNight, uCloud, uFog, uRain, uMist, uCity, uWaterY, uQuayLevel, uSkyTime;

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

// Sin-free hash / value noise for the heavier sky work.
float sh(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float sn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(sh(i), sh(i + vec2(1, 0)), u.x), mix(sh(i + vec2(0, 1)), sh(i + vec2(1, 1)), u.x), u.y);
}
const mat2 SKR = mat2(1.6, 1.2, -1.2, 1.6);
float sf3(vec2 p) {
  float v = 0.5 * sn(p); p = SKR * p + vec2(3.1, 1.7);
  v += 0.25 * sn(p); p = SKR * p + vec2(3.1, 1.7);
  v += 0.125 * sn(p);
  return v / 0.875;
}
float sf5(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * sn(p); p = SKR * p + vec2(3.1, 1.7); a *= 0.5; }
  return v / 0.96875;
}

/** Where the eye reads the sun: the drawn disc while it shows (glow, rays and cloud lighting follow it). */
vec3 sunView() { return normalize(mix(uSunDir, uSunDiscDir, uSunDiscShow)); }

/** 0..1 from the golden hour (sun ~12 deg) through sunset to deep dusk (~-10 deg), when the sky goes saturated. */
float duskK() { return smoothstep(0.21, 0.04, uSunDir.y) * smoothstep(-0.2, -0.03, uSunDir.y); }

/**
 * The sun's glow, pushed from peach toward crimson through the dusk window and dimmed: at full strength the glow
 * (and the cloud light it drives) tone-maps to a bleached peach that buries the saturated gradient.
 */
vec3 duskGlow() {
  float l = dot(uGlow, vec3(0.2126, 0.7152, 0.0722));
  vec3 crim = vec3(1.0, 0.3, 0.1) / 0.4021 * l;
  float k = duskK() * (1.0 - uFog);
  return mix(uGlow, crim, k * 0.75) * mix(1.0, 0.4, k);
}

vec3 skyGradient(vec3 d) {
  float h = d.y;
  vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.5));
  // Sundown palette: crimson-orange at the horizon, magenta through the low sky the window shows (~6..13 deg),
  // violet overhead. Matches the sky's own brightness so exposure and haze stay where they were.
  float dk = duskK() * (1.0 - 0.75 * smoothstep(0.5, 1.0, uCloud)) * (1.0 - uFog * 0.8) * (1.0 - uRain * 0.7);
  if (dk > 0.001) {
    float t = clamp(h / 0.36, 0.0, 1.0);
    float set = smoothstep(0.02, -0.12, uSunDir.y); // after sunset the colours deepen and the horizon dims
    vec3 cHor = mix(vec3(1.0, 0.16, 0.035), vec3(0.62, 0.06, 0.05), set);
    vec3 cMid = mix(vec3(0.62, 0.075, 0.2), vec3(0.3, 0.04, 0.16), set);
    vec3 cZen = mix(vec3(0.085, 0.03, 0.2), vec3(0.04, 0.016, 0.11), set);
    vec3 dc = t < 0.42 ? mix(cHor, cMid, smoothstep(0.0, 0.42, t)) : mix(cMid, cZen, smoothstep(0.42, 1.0, t));
    float lum0 = dot(col, vec3(0.2126, 0.7152, 0.0722));
    float lum1 = dot(dc, vec3(0.2126, 0.7152, 0.0722));
    dc *= clamp(lum0 / max(lum1, 1e-3), 0.5, 1.5) * 0.6; // a little darker: saturated, not pastel, after tone mapping
    col = mix(col, dc, dk * smoothstep(-0.25, 0.0, h));
  }
  // Below the horizon: fade the horizon colour darker (seen only in reflections / gaps).
  col = mix(col, uHorizon * 0.55, smoothstep(0.0, -0.25, h));
  float sd = max(dot(d, sunView()), 0.0);
  float band = exp(-abs(h) * 5.0);
  float sunUp = smoothstep(-0.2, 0.02, uSunDir.y);
  // Through the dusk window the glow is crimson and tighter, so the saturated gradient and the disc show through.
  float soft = mix(1.0, 0.55, duskK());
  col += duskGlow() * sunUp * (pow(sd, 6.0) * 0.55 * soft + pow(sd, 1.5) * 0.35 * band * soft * soft);
  // Soft dusk glow along the whole western horizon after sunset.
  col += uGlow * 0.25 * band * smoothstep(0.1, -0.15, uSunDir.y) * smoothstep(-0.35, -0.02, uSunDir.y);
  return col;
}

/** Shafts radiating from the sun: noise around the sun's direction (seamless on a circle). */
float sunRays(vec3 d) {
  vec3 sv = sunView();
  vec3 sx = normalize(cross(sv, vec3(0.0, 1.0, 0.0)) + vec3(1e-4, 0.0, 0.0));
  vec3 sy = cross(sx, sv);
  vec2 q = vec2(dot(d, sx), dot(d, sy));
  vec2 c = q / max(length(q), 1e-4);
  float r = sn(c * 3.5 + vec2(uSkyTime * 0.012, 3.0)) * 0.7 + sn(c * 9.0 - vec2(1.0, uSkyTime * 0.02)) * 0.3;
  return smoothstep(0.3, 0.85, r);
}

/** How strongly sunbeams show: best with a low sun and broken cloud; gone under overcast. */
float rayStrength() {
  float low = smoothstep(-0.11, 0.01, uSunDir.y) * (1.0 - 0.65 * smoothstep(0.12, 0.5, uSunDir.y));
  float broken = 0.45 + 0.55 * clamp(4.0 * uCloud * (1.0 - uCloud), 0.0, 1.0);
  return low * broken * (1.0 - smoothstep(0.8, 1.0, uCloud) * 0.85) * (1.0 - uRain * 0.6);
}

/** Colour of the haze/mist itself, as seen looking along d. */
vec3 hazeColor(vec3 d) {
  vec3 base = skyGradient(normalize(vec3(d.x, 0.03, d.z))) * 0.8;
  // Under thick cloud or fog the light is diffuse: lose the bright lobe around the sun.
  base = mix(base, mix(uHorizon, uZenith, 0.3) * 0.85, 0.75 * smoothstep(0.6, 1.0, uCloud) + 0.4 * uFog);
  float l = dot(base, vec3(0.3, 0.59, 0.11));
  base = mix(base, vec3(l) * vec3(0.98, 0.98, 1.04), 0.15 + 0.45 * uFog + 0.3 * uRain);
  // Thick weather dims the glow: overcast and rain read grey and moody, fog soft rather than glaring.
  base *= (1.0 - 0.3 * smoothstep(0.6, 1.0, uCloud)) * (1.0 - 0.35 * uRain) * (1.0 - 0.25 * uFog);
  base += vec3(0.55, 0.6, 0.9) * pow(max(dot(d, uMoonDir), 0.0), 16.0) * uMoonLit * uMoonShow * 0.12;
  return base;
}

/** Aerial haze + canal mist between the camera and a world point: vec4(in-scattered colour, transmittance). */
vec4 atmos(vec3 P) {
  vec3 V = P - cameraPosition;
  float dist = length(V);
  vec3 Vn = V / max(dist, 1e-3);
  float outD = max(dist - 3.0, 0.0); // the room itself is not hazy
  // Exponential height fog over the water, averaged analytically along the ray.
  float H = mix(2.4, 7.5, uFog);
  float y0 = abs(cameraPosition.y - uWaterY); // abs: the water's mirror camera sits below the surface
  float y1 = max(P.y - uWaterY, 0.0);
  float dy = y1 - y0;
  float hAvg = abs(dy) > 0.05 ? H * (exp(-y0 / H) - exp(-y1 / H)) / dy : exp(-y0 / H);
  // Drifting wisps along the canal.
  float w = sf3(vec2(P.x * 0.05 + uSkyTime * 0.16, P.y * 0.2 + P.z * 0.035 - uSkyTime * 0.03));
  float w2 = sf3(vec2(P.x * 0.018 - uSkyTime * 0.05, P.z * 0.045) + 9.0);
  float wisps = 0.25 + 1.6 * w * w2 * 1.8;
  // Clear-air extinction is light: ~5% over the 90 m to the far quay, so backlit brick keeps its contrast at sundown.
  float haze = 0.0005 + uFog * 0.0042 + uRain * 0.0024;
  float od = outD * (haze * (0.85 + 0.3 * w2) + uMist * (0.012 + 0.004 * uFog) * hAvg * wisps);
  float T = exp(-od);

  vec3 col = hazeColor(Vn);
  // Forward scattering of the low sun (Henyey-Greenstein, g = 0.6) with soft shafts.
  float cosS = dot(Vn, uSunDir);
  float hg = 0.64 / pow(1.36 - 1.2 * cosS, 1.5) * 0.0796;
  float sunUp = smoothstep(-0.06, 0.04, uSunDir.y) * (1.0 - 0.8 * smoothstep(0.6, 1.0, uCloud));
  col += uSunColor * sunUp * hg * (0.3 + 0.7 * sunRays(Vn) * rayStrength()) * 0.14;
  // Moonlight in the mist.
  float cosM = dot(Vn, uMoonDir);
  col += vec3(0.5, 0.56, 0.85) * uMoonLit * uMoonShow * 0.75 / pow(1.25 - cosM, 1.5) * 0.0796 * 0.012;
  // Street lamps glowing in low mist after dusk.
  float low = exp(-max(P.y - uQuayLevel - 1.0, 0.0) / 4.0);
  col += vec3(1.0, 0.55, 0.24) * uCity * low * (0.03 + 0.05 * uMist + 0.06 * uFog);
  // hazeColor samples the sky itself, which near the low sun is far brighter than the light a thin veil of air
  // scatters toward us; in clear weather that turned backlit facades milky. Fog keeps its full, bright veil.
  col *= mix(0.65, 1.0, uFog);
  return vec4(col, T);
}

vec3 starLayer(vec2 sp, float thresh, float size, float bright, float scint) {
  vec2 cell = floor(sp);
  float r = sh(cell);
  vec2 off = vec2(sh(cell + 3.1), sh(cell + 7.7)) - 0.5;
  vec2 fp = fract(sp) - 0.5 - off * 0.6;
  float s = smoothstep(size, 0.0, length(fp)) * step(thresh, r);
  float m = (r - thresh) / (1.0 - thresh);
  float tw = 1.0 - scint * (0.5 + 0.5 * sin(uSkyTime * (1.7 + m * 6.0) + r * 91.0)) * (0.5 + 0.5 * sin(uSkyTime * (0.9 + r * 3.0) + r * 23.0));
  vec3 tint = mix(vec3(0.68, 0.78, 1.0), vec3(1.0, 0.8, 0.58), sh(cell + 11.3));
  tint = mix(tint, vec3(1.0), 0.4);
  return tint * s * (0.35 + m * m * bright) * tw;
}

vec3 skyColor(vec3 d, bool withDiscs) {
  vec3 col = skyGradient(d);
  float h = d.y;
  float hp = max(h, 0.0);
  vec3 sv = sunView();
  float fwd = max(dot(d, sv), 0.0);
  float md = dot(d, uMoonDir);
  float moonAng = sqrt(max(2.0 * (1.0 - md), 0.0));
  float sunLight = smoothstep(-0.2, 0.0, uSunDir.y); // clouds still catch light a while after sunset

  // --- Night: milky band + stars --------------------------------------------------------------
  if (uStars > 0.002 && h > -0.02) {
    float fade = uStars * smoothstep(-0.02, 0.22, h) * (1.0 - 0.6 * uMoonLit * uMoonShow * exp(-moonAng * 12.0));
    vec3 nMW = normalize(vec3(0.62, 0.72, -0.05));
    vec3 t1 = normalize(cross(nMW, vec3(0.0, 0.0, 1.0)));
    vec3 t2 = cross(nMW, t1);
    float b = dot(d, nMW);
    vec2 bp = vec2(dot(d, t1), dot(d, t2)) * 5.0 + b * 3.0;
    float dust = sf5(bp + 2.0);
    float lanes = smoothstep(0.5, 0.78, sf3(bp * 2.2 + 7.0)) * exp(-b * b * 160.0);
    float band = exp(-b * b * 22.0) * (0.25 + 1.1 * dust * dust) * (1.0 - 0.8 * lanes);
    // Light pollution: over a lit city centre the milky band and the faint stars drown in the sky glow; only the
    // brightest few dozen stars come through, as small sharp points (strongest near the zenith, weakest low down).
    float lp = uCity * (1.0 - 0.45 * smoothstep(0.1, 0.6, h));
    col += mix(vec3(0.36, 0.38, 0.72), vec3(0.9, 0.72, 0.66), dust) * band * 0.03 * fade * (1.0 - 0.85 * lp);

    vec2 sp = vec2(atan(d.z, d.x), asin(clamp(h, -1.0, 1.0)));
    float scint = 0.35 + 0.5 * (1.0 - smoothstep(0.0, 0.5, h));
    vec3 stars = starLayer(sp * 300.0, 0.955 - band * 0.06, 0.16, 0.9, scint) * 0.55 * (1.0 - 0.88 * lp)
               + starLayer(sp * 130.0 + 17.0, 0.988 + 0.006 * lp, 0.14, 5.0, scint);
    col += stars * fade * 3.5;
  }

  // --- Moon: real phase, terminator lit from the sun's side, maria, rim sheen, earthshine ------
  float moonR = 0.022;
  if (withDiscs && uMoonShow > 0.001 && moonAng < moonR * 1.2) {
    vec3 mx = normalize(cross(vec3(0.0, 1.0, 0.0), uMoonDir));
    vec3 my = cross(uMoonDir, mx);
    vec2 mp = vec2(dot(d, mx), dot(d, my)) / moonR;
    float r2 = dot(mp, mp);
    vec3 sp3 = uSunDir - dot(uSunDir, uMoonDir) * uMoonDir;
    vec2 sd2 = vec2(dot(sp3, mx), dot(sp3, my));
    sd2 = length(sd2) > 1e-5 ? normalize(sd2) : vec2(1.0, 0.0);
    float E = uMoonPhase * 6.28318;
    vec3 L = normalize(vec3(sd2 * abs(sin(E)), -cos(E)));
    float z = sqrt(max(1.0 - r2, 0.0));
    vec3 nrm = vec3(mp, z);
    float lam = dot(nrm, L);
    float lit = smoothstep(-0.03, 0.14, lam) * (0.6 + 0.4 * clamp(lam * 1.5, 0.0, 1.0));
    float maria = smoothstep(0.46, 0.66, sf5(mp * 1.6 + vec2(4.3, 1.1)));
    float fine = sf3(mp * 8.0 + 2.0);
    vec2 cp = mp * 5.0;
    float cr = sh(floor(cp) + 0.5);
    float crater = step(0.72, cr) * smoothstep(0.32, 0.12, length(fract(cp) - 0.5));
    float alb = (0.97 - 0.42 * maria) * (0.82 + 0.34 * fine) + crater * 0.3;
    vec3 surf = vec3(1.0, 0.965, 0.9) * alb * (0.8 + 0.2 * z);
    vec3 moon = surf * lit * 2.6;
    moon += vec3(0.78, 0.74, 1.0) * pow(1.0 - z, 3.0) * lit * 1.1;             // pearly rim sheen
    moon += vec3(0.12, 0.14, 0.24) * alb * (1.0 - lit) * 0.35;                  // earthshine
    float edge = smoothstep(1.0, 0.9, r2);
    col = mix(col, moon, edge * uMoonShow);
  }

  // --- Sun disc: a low red sun, flattened a little by refraction, limb-darkened, with a bloom halo ----------
  if (withDiscs && uSunDiscShow > 0.001) {
    vec3 sx = normalize(cross(vec3(0.0, 1.0, 0.0), uSunDiscDir));
    vec3 sy = cross(uSunDiscDir, sx);
    vec2 q = vec2(dot(d, sx), dot(d, sy) / 0.86) / 0.016;
    float r = length(q);
    float discK = smoothstep(1.0, 0.94, r) * step(0.0, dot(d, uSunDiscDir));
    float limb = 0.55 + 0.45 * sqrt(max(1.0 - r * r, 0.0));
    vec3 discC = mix(vec3(1.0, 0.16, 0.05), vec3(1.0, 0.36, 0.12), smoothstep(-0.6, 0.8, q.y)) * 2.4 * limb;
    float halo = exp(-r * 0.9) * 0.55 + exp(-r * 0.22) * 0.18;
    col = mix(col, discC, discK * uSunDiscShow);
    col += vec3(1.0, 0.28, 0.1) * halo * 0.8 * (1.0 - discK) * uSunDiscShow;
  }

  // --- Clouds: high cirrus + low domain-warped cumulus with self-shadowing ---------------------
  float lowDens = 0.0;
  if (h > -0.01) {
    float sh0 = smoothstep(0.0, 0.07, hp);
    vec2 base = d.xz / (hp + 0.045);
    vec2 wind = vec2(1.0, 0.32) * uSkyTime * (0.008 + uRain * 0.008);
    vec3 skyAmb = mix(uZenith, uHorizon, 0.5);
    vec3 gl = duskGlow(); // crimson at dusk, so lit cloud keeps the sky's saturation
    vec3 moonC = vec3(0.6, 0.64, 0.9) * uMoonLit;

    // High cirrus: streaky, catches the sunset longest.
    vec2 pc = base * 0.2 + wind * 1.7;
    pc = vec2(pc.x * 0.5 + pc.y * 0.25, pc.y * 2.6 - pc.x * 0.35);
    float ci = sf5(pc + 11.0);
    float cDens = smoothstep(0.52, 0.86, ci) * (0.25 + 1.6 * uCloud * (1.0 - uCloud)) * sh0;
    vec3 ciCol = skyAmb * 0.9 + gl * smoothstep(-0.26, 0.0, uSunDir.y) * (0.55 + 1.3 * pow(fwd, 3.0));
    ciCol = mix(ciCol, uZenith * 1.3 + moonC * (0.015 + 0.2 * pow(max(md, 0.0), 400.0)), uNight * 0.85);
    col = mix(col, ciCol, cDens * 0.6);

    // Low layer.
    vec2 p = base * 0.5 + wind;
    vec2 warp = vec2(sf3(p * 0.7), sf3(p * 0.7 + 5.2)) - 0.5;
    vec2 pw = (p + warp * 1.2) * 1.2;
    float n = sf5(pw);
    float cover = mix(0.74, 0.12, uCloud);
    float dens = smoothstep(cover, cover + mix(0.24, 0.5, uCloud), n);
    // Self-shadow: compare density toward the light in the cloud plane.
    vec3 Ld = uSunDir.y > -0.14 ? uSunDir : uMoonDir;
    vec2 ls = normalize(Ld.xz + vec2(1e-4)) * 0.22;
    float nA = sf3(pw);
    float nB = sf3(pw + ls);
    float lightAmt = clamp(0.55 + (nA - nB) * 3.2, 0.0, 1.0);
    float thin = dens * (1.0 - dens) * 4.0;
    float body = 1.0 - dens * uCloud * 0.55;

    float lowSun = smoothstep(0.35, 0.05, uSunDir.y);
    float overcast = smoothstep(0.6, 1.0, uCloud);
    vec3 sunLit = gl * sunLight * (0.45 + 1.2 * pow(fwd, 4.0)) * (1.0 - 0.7 * overcast);
    vec3 cCol = skyAmb * (0.6 + 0.25 * (1.0 - dens)) * body * (1.0 - 0.3 * lowSun)
              + sunLit * lightAmt * body * (1.0 - dens * 0.6 * lowSun) * 0.8;
    cCol += gl * sunLight * (pow(fwd, 10.0) * 2.2 + pow(fwd, 3.0) * 0.4 * lowSun) * thin; // silver lining
    // Purple-pink underside at dusk.
    float dusk = smoothstep(-0.18, -0.02, uSunDir.y) * (1.0 - smoothstep(0.03, 0.2, uSunDir.y));
    cCol = mix(cCol, cCol * 0.75 + vec3(0.42, 0.16, 0.36) * skyAmb * 1.6, dusk * (1.0 - lightAmt) * 0.6);
    // Lit undersides: the low sun catches the cloud bases in a crimson-gold band just above the roofs, brightest
    // toward the sun and on thin edges, fading into the violet higher up.
    float under = duskK() * exp(-hp * 7.0) * (1.0 - overcast * 0.6);
    cCol += vec3(1.0, 0.28, 0.1) * gl * under * (0.35 + 1.1 * pow(fwd, 2.0)) * (0.6 + 0.8 * thin) * (1.0 - 0.4 * lightAmt);
    // Night: dark, moon-edged, warm city glow underneath.
    vec3 nightC = uZenith * 0.9 + uHorizon * 0.25 + moonC * (0.008 + 0.03 * lightAmt)
                + moonC * pow(max(md, 0.0), 500.0) * (0.12 + thin * 0.9);
    nightC += vec3(0.42, 0.2, 0.11) * uCity * (0.05 + 0.1 * dens) * (1.0 - smoothstep(0.0, 0.45, hp));
    cCol = mix(cCol, nightC, uNight * 0.9);
    cCol *= 1.0 - uRain * 0.3;
    cCol = mix(cCol, hazeColor(d), uFog * 0.5);
    lowDens = dens * sh0 * mix(0.88, 1.0, uCloud);
    // Dusk thins the low layer to broken bands, so the gradient and the lit undersides both read.
    col = mix(col, cCol, lowDens * (1.0 - 0.5 * duskK()));
  }

  // --- Sunbeams through cloud gaps and haze --------------------------------------------------
  float rk = rayStrength();
  if (rk > 0.001) {
    float rays = sunRays(d);
    float near = pow(fwd, 3.0) * 0.6 + pow(fwd, 12.0) * 0.8 + fwd * fwd * 0.15;
    float vis = rk * smoothstep(-0.05, 0.06, h) * (1.0 - lowDens * 0.5) * (1.0 - 0.55 * duskK());
    col *= 1.0 - (1.0 - rays) * min(near, 1.0) * vis * 0.4;
    col += mix(duskGlow(), uSunColor, 0.4) * rays * near * vis * 0.45;
  }

  // --- Moon halo, glow and corona (over the clouds: they scatter it) --------------------------
  if (uMoonShow > 0.001) {
    float halo = exp(-moonAng / 0.022) * 0.22 + exp(-moonAng / 0.07) * 0.045 + exp(-moonAng / 0.25) * 0.01;
    float ring = exp(-pow((moonAng - 0.075) / 0.008, 2.0)) * (0.012 + 0.05 * clamp(uCloud * 2.0, 0.0, 1.0) * (1.0 - uRain));
    vec3 ringCol = mix(vec3(1.0, 0.62, 0.62), vec3(0.62, 0.72, 1.0), smoothstep(0.068, 0.082, moonAng));
    float veil = 1.0 + lowDens * 0.8;
    col += (vec3(0.68, 0.7, 1.0) * halo * veil + ringCol * ring) * uMoonLit * uMoonShow;
  }

  // --- Weather haze toward the horizon --------------------------------------------------------
  float hz = uFog * (0.45 + 0.5 * exp(-hp * 5.0)) + uRain * 0.3 * exp(-hp * 3.0) + 0.12 * uMist * exp(-hp * 10.0);
  col = mix(col, hazeColor(d), clamp(hz, 0.0, 0.92));
  return col;
}
`;
