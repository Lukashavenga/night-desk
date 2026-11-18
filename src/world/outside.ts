import { BackSide, MathUtils, Mesh, ShaderMaterial, SphereGeometry, Vector3, type Camera, type Scene, type WebGLRenderer } from 'three';
import type { SkyState } from '../time/skyState';
import { buildCity, REFLECT_LAYER } from './city';
import { buildRain } from './rain';
import { SKY_GLSL, skyUniforms, updateSkyUniforms, type SkyExtras } from './skyShader';
import { Water } from './water';

/** How each weather kind looks outside. `cloud` overrides the live cover only when pinned by `?weather=`. */
const WEATHER_LOOK: Record<string, { cloud: number; fog: number; rain: number }> = {
  clear: { cloud: 0.05, fog: 0, rain: 0 },
  partly: { cloud: 0.35, fog: 0.05, rain: 0 },
  cloudy: { cloud: 0.85, fog: 0.1, rain: 0 },
  overcast: { cloud: 0.95, fog: 0.15, rain: 0 },
  fog: { cloud: 0.7, fog: 1, rain: 0 },
  drizzle: { cloud: 0.95, fog: 0.3, rain: 0.45 },
  rain: { cloud: 1, fog: 0.25, rain: 1 },
  storm: { cloud: 1, fog: 0.2, rain: 1 },
  snow: { cloud: 0.95, fog: 0.45, rain: 0 },
};

/**
 * Where the moon is drawn: its real direction, nudged into the part of the sky the hero window
 * actually shows above the roofs (the middle upper pane: bearing -22.5°…-18.5° from the window's facing, 9.5°…12° up), so a moon that is up
 * is always in view. The phase and the terminator orientation stay real.
 */
function windowMoon(real: Vector3, out: Vector3): Vector3 {
  const alt = MathUtils.clamp(MathUtils.radToDeg(Math.asin(MathUtils.clamp(real.y, -1, 1))) * 0.25 + 4, 9.5, 12);
  const bearing = -20.5 + MathUtils.clamp((MathUtils.radToDeg(Math.atan2(real.x, -real.z)) + 20.5) * 0.1, -2, 2);
  const a = MathUtils.degToRad(alt);
  const b = MathUtils.degToRad(bearing);
  return out.set(Math.sin(b) * Math.cos(a), Math.sin(a), -Math.cos(b) * Math.cos(a));
}

/**
 * Where the low sun disc is drawn: its real bearing (clamped into the hero window, -27..-12 deg), lifted to sit
 * just clear of the roofline (~6 deg), which it reaches as it sets. Like the moon, it is placed for the frame; the
 * light itself still comes from the real direction.
 */
function windowSun(real: Vector3, altDeg: number, out: Vector3): Vector3 {
  const alt = MathUtils.degToRad(6.6 + MathUtils.clamp(altDeg, -1, 10) * 0.45);
  const b = MathUtils.degToRad(MathUtils.clamp(MathUtils.radToDeg(Math.atan2(real.x, -real.z)), -27, -12));
  return out.set(Math.sin(b) * Math.cos(alt), Math.sin(alt), -Math.cos(b) * Math.cos(alt));
}

/** Everything outside the window: sky dome, Amsterdam skyline, river with reflections, rain. */
export function buildOutside(scene: Scene, opts: { reflectionSize: { width: number; height: number }; reflectEvery: number }) {
  const dome = new Mesh(
    new SphereGeometry(900, 48, 24),
    new ShaderMaterial({
      uniforms: skyUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize((modelMatrix * vec4(position, 1.0)).xyz - cameraPosition);
          gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        ${SKY_GLSL}
        varying vec3 vDir;
        void main() {
          gl_FragColor = vec4(skyColor(normalize(vDir), true), 1.0);
          #include <colorspace_fragment>
        }
      `,
      side: BackSide,
      depthWrite: false,
    }),
  );
  dome.name = 'sky';
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  dome.layers.enable(REFLECT_LAYER);
  // Keep the dome centred on whichever camera renders it (main or mirror).
  dome.onBeforeRender = (_r, _s, cam) => {
    dome.position.setFromMatrixPosition(cam.matrixWorld);
    dome.updateMatrixWorld();
  };
  scene.add(dome);

  const city = buildCity();
  scene.add(city.group);

  const water = new Water(opts.reflectionSize, opts.reflectEvery);
  scene.add(water.mesh);

  const rain = buildRain();
  scene.add(rain.mesh);

  // `?weather=` pins the look (including kinds the live service has no preset for: overcast, fog).
  const pinnedKind = new URLSearchParams(location.search).get('weather') ?? undefined;
  const pinned = pinnedKind ? WEATHER_LOOK[pinnedKind] : undefined;
  let kind = pinned ? pinnedKind : undefined;
  let fog = pinned?.fog ?? 0;
  let rainAmt = pinned?.rain ?? 0;
  let lastT: number | undefined;
  const extras: SkyExtras = { moonDir: new Vector3(), moonShow: 0, moonLit: 0, fog: 0, rain: 0, mist: 0.3, sunDiscDir: new Vector3(), sunDiscShow: 0 };

  return {
    /** Live weather kind (Open-Meteo); ignored while `?weather=` pins the look. */
    setWeather(next: string) {
      if (!pinned) kind = next;
    },
    update(t: number, sky: SkyState, renderer: WebGLRenderer, camera: Camera) {
      const dt = lastT === undefined ? 1e3 : Math.min(1, Math.max(0, t - lastT));
      lastT = t;
      const look = kind ? WEATHER_LOOK[kind] : undefined;
      if (pinned) sky.cloud = pinned.cloud;
      const k = 1 - Math.exp(-dt * 0.15); // weather eases in over several seconds
      fog += ((look?.fog ?? 0) - fog) * k;
      rainAmt += ((look?.rain ?? 0) - rainAmt) * k;
      sky.fog = fog;
      sky.rain = rainAmt;

      const moonAlt = MathUtils.radToDeg(Math.asin(MathUtils.clamp(sky.moonDir.y, -1, 1)));
      const up = MathUtils.smoothstep(moonAlt, -1, 2);
      windowMoon(sky.moonDir, extras.moonDir);
      extras.moonShow = up * MathUtils.smoothstep(-sky.sunAltDeg, 0, 8) * (1 - sky.cloud * 0.55) * (1 - fog * 0.6);
      extras.moonLit = up * Math.pow(sky.moonFraction, 0.7) * (1 - sky.cloud * 0.5) * (1 - fog * 0.4) * MathUtils.smoothstep(-sky.sunAltDeg, -2, 6);
      // Sun disc from the golden hour until it has set, dimmed by cloud cover and weather.
      windowSun(sky.sunDir, sky.sunAltDeg, extras.sunDiscDir!);
      extras.sunDiscShow = MathUtils.smoothstep(-sky.sunAltDeg, -11, -7) * MathUtils.smoothstep(sky.sunAltDeg, -1.2, 0.6)
        * (1 - MathUtils.smoothstep(sky.cloud, 0.55, 0.9)) * (1 - fog * 0.9) * (1 - rainAmt * 0.9);
      extras.fog = fog;
      extras.rain = rainAmt;
      // Canal mist: a little by day, more at dusk and night, lots in damp weather.
      extras.mist = 0.22 + 0.4 * MathUtils.smoothstep(-sky.sunAltDeg, -4, 8) + fog * 0.9 + rainAmt * 0.35;
      updateSkyUniforms(sky, t, extras);

      const sunI = sky.sunIntensity * (1 - sky.cloud * 0.7) * (1 - fog * 0.5);
      // Dusk switch: street lamps, bridge bulbs and the first windows come on from ~6 deg (about 35 min before
      // sunset in November) and are fully on by ~2 deg.
      const dusk = MathUtils.smoothstep(-sky.sunAltDeg, -6, -2);
      city.update(t, sky.cityLights, sunI, sky.ambient, dusk);
      water.mesh.material.uniforms.uCityLights.value = sky.cityLights;
      rain.update(rainAmt);
      water.update(renderer, scene, camera);
    },
  };
}
