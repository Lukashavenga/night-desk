import { getMoonIllumination, getMoonPosition, getPosition } from 'suncalc';
import { Color, MathUtils, Vector3 } from 'three';
import { AMSTERDAM } from './sceneTime';

/**
 * Compass bearing the back wall (and window) faces. World -z points this way. WSW puts the
 * late-autumn/winter sunset inside the window, which sits left of the CRT wall.
 */
export const WINDOW_FACING_AZ = 255;

/** suncalc azimuth/altitude (degrees; azimuth clockwise from north) → world direction. */
export function directionFromAzAlt(azimuthDeg: number, altitudeDeg: number, out = new Vector3()): Vector3 {
  // With facing 270 (west): x = north, z = east. Rotate so WINDOW_FACING_AZ maps to -z.
  const az = MathUtils.degToRad(azimuthDeg + (270 - WINDOW_FACING_AZ));
  const alt = MathUtils.degToRad(altitudeDeg);
  const c = Math.cos(alt);
  return out.set(c * Math.cos(az), Math.sin(alt), c * Math.sin(az)).normalize();
}

interface Key {
  alt: number;
  zenith: string;
  horizon: string;
  glow: string;
  sun: string;
  sunI: number;
  amb: number;
}

/** Sky look by sun altitude (degrees), tuned for a cozy, slightly stylised Amsterdam sky. */
const KEYS: Key[] = [
  { alt: -18, zenith: '#03040d', horizon: '#0d1129', glow: '#151230', sun: '#000000', sunI: 0, amb: 0.22 },
  { alt: -10, zenith: '#080d2c', horizon: '#1f2b5e', glow: '#2c2552', sun: '#000000', sunI: 0, amb: 0.28 },
  { alt: -5, zenith: '#161c58', horizon: '#56488c', glow: '#c0607e', sun: '#000000', sunI: 0, amb: 0.4 },
  { alt: -1, zenith: '#2c2b72', horizon: '#e07a6a', glow: '#ff6a3c', sun: '#ff5a20', sunI: 0.3, amb: 0.55 },
  { alt: 2, zenith: '#38388a', horizon: '#ff9a5a', glow: '#ff8a40', sun: '#ff7a36', sunI: 2.2, amb: 0.7 },
  { alt: 6, zenith: '#3d4f9e', horizon: '#ffbb7a', glow: '#ffb060', sun: '#ffa060', sunI: 3.6, amb: 0.85 },
  { alt: 14, zenith: '#3b6cc0', horizon: '#f6d9b4', glow: '#ffe2b8', sun: '#ffd8b0', sunI: 4.6, amb: 1.0 },
  { alt: 30, zenith: '#2c6cd0', horizon: '#a8cdf0', glow: '#fff4e0', sun: '#fff1e0', sunI: 5.4, amb: 1.15 },
];

const ca = new Color();
const cb = new Color();
function lerpColor(a: string, b: string, t: number, out: Color): Color {
  return out.copy(ca.set(a)).lerp(cb.set(b), t);
}

export interface SkyState {
  date: Date;
  sunDir: Vector3;
  sunAltDeg: number;
  moonDir: Vector3;
  /** 0 new … 0.5 full … 1 new */
  moonPhase: number;
  moonFraction: number;
  zenith: Color;
  horizon: Color;
  glow: Color;
  sunColor: Color;
  /** Direct sun intensity before cloud attenuation. */
  sunIntensity: number;
  ambient: number;
  /** 0 day … 1 full night */
  night: number;
  stars: number;
  /** How many city windows/streetlights are on, 0..1 */
  cityLights: number;
  /** 0..1, from live weather when available */
  cloud: number;
  /** 0..1 fog / mist from the weather (set by the outside view). */
  fog: number;
  /** 0..1 rain intensity from the weather (set by the outside view). */
  rain: number;
  label: 'day' | 'golden' | 'sundown' | 'bluehour' | 'night';
}

export function createSkyState(): SkyState {
  return {
    date: new Date(), sunDir: new Vector3(0, 1, 0), sunAltDeg: 30, moonDir: new Vector3(0, -1, 0), moonPhase: 0.5, moonFraction: 1,
    zenith: new Color(), horizon: new Color(), glow: new Color(), sunColor: new Color(), sunIntensity: 0, ambient: 1,
    night: 0, stars: 0, cityLights: 0, cloud: 0.35, fog: 0, rain: 0, label: 'day',
  };
}

export function updateSkyState(s: SkyState, date: Date): SkyState {
  s.date = date;
  const sun = getPosition(date, AMSTERDAM.lat, AMSTERDAM.lon);
  directionFromAzAlt(sun.azimuth, sun.altitude, s.sunDir);
  const alt = sun.altitude;
  s.sunAltDeg = alt;
  const moon = getMoonPosition(date, AMSTERDAM.lat, AMSTERDAM.lon);
  directionFromAzAlt(moon.azimuth, moon.altitude, s.moonDir);
  const illum = getMoonIllumination(date);
  s.moonPhase = illum.phase;
  s.moonFraction = illum.fraction;

  let i = 0;
  while (i < KEYS.length - 2 && alt > KEYS[i + 1].alt) i++;
  const a = KEYS[i];
  const b = KEYS[i + 1];
  const t = MathUtils.clamp((alt - a.alt) / (b.alt - a.alt), 0, 1);
  const k = t * t * (3 - 2 * t);
  lerpColor(a.zenith, b.zenith, k, s.zenith);
  lerpColor(a.horizon, b.horizon, k, s.horizon);
  lerpColor(a.glow, b.glow, k, s.glow);
  lerpColor(a.sun, b.sun, k, s.sunColor);
  s.sunIntensity = MathUtils.lerp(a.sunI, b.sunI, k);
  s.ambient = MathUtils.lerp(a.amb, b.amb, k);

  // Overcast skies flatten and grey everything a little; fog and rain more so.
  const grey = Math.min(0.8, s.cloud * 0.45 + s.fog * 0.3 + s.rain * 0.15);
  const lum = (c: Color) => c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
  for (const c of [s.zenith, s.horizon]) c.lerp(ca.setScalar(lum(c)), grey);
  // Fog lifts the horizon toward the zenith (a milky, low-contrast sky).
  if (s.fog > 0) s.horizon.lerp(s.zenith, s.fog * 0.25);

  s.night = MathUtils.smoothstep(-alt, 0, 12);
  s.stars = MathUtils.smoothstep(-alt, 5, 14) * (1 - s.cloud * 0.55) * (1 - s.fog * 0.85);
  s.cityLights = MathUtils.smoothstep(-alt, -4, 8) * 0.85 + 0.15 * MathUtils.smoothstep(-alt, 4, 14);
  s.label = alt > 14 ? 'day' : alt > 4 ? 'golden' : alt > -2 ? 'sundown' : alt > -9 ? 'bluehour' : 'night';
  return s;
}
