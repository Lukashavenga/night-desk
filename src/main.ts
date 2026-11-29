import '@fontsource/vt323/400.css';
import './style.css';
import {
  Color, CubeCamera, type Camera, HalfFloatType, NoToneMapping, PCFShadowMap, PMREMGenerator, SRGBColorSpace, Scene, Timer,
  WebGLCubeRenderTarget, WebGLRenderer, type WebGLRenderTarget,
} from 'three';
import { createBoard } from './data';
import { WeatherService } from './data/weather';
import { HeroCamera } from './render/heroCamera';
import { createPost } from './render/post';
import { ShadowScheduler } from './render/shadowScheduler';
import { batchStatic } from './render/staticBatch';
import { AdaptiveResolution } from './render/adaptiveRes';
import { detectQuality } from './render/quality';
import { Monitors } from './scene/monitors';
import { buildRoom } from './scene/room';
import { SCREEN_FONT } from './screens/screens';
import type { TerminalView } from './screens/channels';
import { CHANNELS, TERMINAL_ID } from './screens/channels';
import type { Weather } from './data/weather';
import { SceneTime } from './time/sceneTime';
import { createSkyState, updateSkyState } from './time/skyState';
import { buildOutside } from './world/outside';
import { Pointer } from './interact/pointer';
import { D20 } from './props/d20';
import { buildDecor } from './props/decor';
import { FloatText } from './props/floatText';
import { Viking } from './props/viking';
import { Stickies } from './ui/stickies';
import { buildSetDressing } from './props/souvenirs';
import { Terminal } from './ui/terminal/terminal';
import { addContactShadows } from './props/contactShadows';
import { diceTick } from './interact/sfx';
import { ROOM } from './scene/room';
import { OsLink } from './ui/osLink';

declare global {
  interface Window {
    __sceneReady?: boolean;
  }
}

/** Named loading stage and overall progress, 0..1. */
export type Progress = (stage: string, done: number) => void;

/** Let the page paint the new stage before the next blocking chunk of work. */
const breathe = () => new Promise<void>((r) => setTimeout(r, 0));

/** Builds the room and resolves once it is on screen and settled. */
export async function start(progress: Progress = () => {}): Promise<void> {
  const params = new URLSearchParams(location.search);
  const quality = detectQuality(params);
  const container = document.getElementById('app')!;

  const renderer = new WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
  renderer.setPixelRatio(quality.pixelRatio);
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NoToneMapping; // ACES happens in the post chain
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new Scene();
  scene.background = new Color('#05040a');

  const time = new SceneTime(params);
  const sky = createSkyState();
  const weather = new WeatherService(params);
  weather.onChange((w) => (sky.cloud = w.cloud));
  updateSkyState(sky, time.now());

  progress('RAISING THE WALLS', 0.1);
  await breathe();
  const room = buildRoom({ shadowMapSize: quality.shadowMapSize, anisotropy: quality.anisotropy });
  scene.add(room.group);
  const outside = buildOutside(scene, { reflectionSize: quality.reflection, reflectEvery: quality.reflectEvery });
  weather.onChange((w) => outside.setWeather(w.kind));

  const hero = new HeroCamera(container.clientWidth / container.clientHeight);
  const post = createPost(renderer, scene, hero.camera, quality);

  // Screens need the pixel font before the first draw.
  await Promise.race([Promise.all([document.fonts.load(`40px ${SCREEN_FONT}`), document.fonts.load('20px Silkscreen')]), new Promise((r) => setTimeout(r, 1500))]);

  progress('STACKING THE TUBES', 0.2);
  await breathe();
  const monitors = new Monitors({ screenRes: quality.screenRes });
  scene.add(monitors.group);
  const fx = new FloatText(scene);
  const dressing = buildSetDressing(fx);
  scene.add(dressing.group);
  monitors.dress = dressing.dressCrt;
  const { store: board } = await createBoard(params);
  monitors.setChannels(CHANNELS);
  // Info screens read the board and live weather.
  let latestWeather: Weather | undefined;
  const syncScreens = () => monitors.setInfo({ board: board.get(), weather: latestWeather, now: () => time.now() });
  syncScreens();
  board.subscribe(syncScreens);
  weather.onChange((w) => {
    latestWeather = w;
    syncScreens();
  });

  // Desk props: decor, d20, viking bobblehead.
  progress('DRESSING THE DESK', 0.28);
  await breathe();
  const decor = buildDecor({ particles: quality.particles });
  scene.add(decor.group);
  let elapsed = 0;
  const d20 = new D20(fx, (n) => n === 20 && decor.celebrate(elapsed), 0.032);
  d20.group.position.set(0.54, ROOM.deskTop + 0.002, 0.45);
  scene.add(d20.group);
  const viking = new Viking(fx, 1.3);
  viking.group.position.set(-0.86, ROOM.deskTop, 0.34);
  viking.group.rotation.y = 0.25;
  scene.add(viking.group);

  addContactShadows(scene, [
    'viking', 'mug', 'keyboard', 'photo_frame_cats', 'lamp', 'lucky_cat', 'goblin_mini',
    'rubber_duck', 'cassettes', 'mouse', 'headphones', 'lantern', 'snow_globe', 'longship_model', 'sketchbook', 'field_scope',
  ]);

  const pointer = new Pointer(renderer.domElement, hero.camera);
  pointer.add({ objects: [d20.mesh], onClick: () => d20.click(elapsed), onHover: (h) => d20.setHover(h) });
  for (const c of dressing.clickables) pointer.add({ objects: c.objects, onClick: () => c.onClick(elapsed) });
  pointer.add({ objects: [viking.group], onClick: (hit) => viking.click(elapsed, viking.group.worldToLocal(hit.point.clone())) });
  pointer.add({ objects: [room.lampGroup], onClick: () => { room.toggleLamp(); diceTick(0.7); } });
  pointer.add({ objects: [decor.neon], onClick: () => decor.buzzNeon(elapsed) });

  // Sticky notes: click one to edit or peel it off, click the pad on the desk for a new one.
  const stickies = new Stickies({ getScreen: (id) => monitors.getScreen(id), ids: () => CHANNELS.map((c) => c.id), label: (id) => CHANNELS.find((c) => c.id === id)?.name ?? id });
  stickies.pad.position.set(0.33, ROOM.deskTop, 0.48);
  stickies.pad.rotation.y = 0.25;
  scene.add(stickies.pad);
  stickies.mount();
  pointer.add({ objects: stickies.objects, onClick: (hit) => stickies.click(hit.object) });

  // Click a vibe channel: tween in until it fills the view. Esc / click outside returns.
  let focused: string | undefined;
  const focusChannel = (id: string) => {
    const screen = monitors.getScreen(id);
    if (!screen) return;
    focused = id;
    hero.focus(screen, elapsed, { fill: 0.86, shift: 0 });
    monitors.setFocused(id);
    history.replaceState(null, '', '#' + encodeURIComponent(id));
  };
  function goHome(): void {
    if (!hero.isFocused) return;
    focused = undefined;
    monitors.setFocused(undefined);
    hero.unfocus(elapsed);
    history.replaceState(null, '', location.pathname + location.search);
    renderer.domElement.focus?.();
  }
  // The terminal monitor opens NIGHT//DESK: the Project Board as a CRT desktop.
  const codex = new Terminal(board, () => void closeCodex());
  weather.onChange((w) => codex.setWeather(w));
  let codexTimer: number | undefined;
  const openCodex = (from = TERMINAL_ID, view?: TerminalView) => {
    const screen = monitors.getScreen(from);
    if (!screen || codex.isOpen) return;
    focused = from;
    hero.focus(screen, elapsed, { fill: 0.86, shift: 0 });
    monitors.setFocused(from);
    history.replaceState(null, '', '#codex');
    window.clearTimeout(codexTimer);
    codexTimer = window.setTimeout(() => codex.open(view), 850);
  };
  async function closeCodex(): Promise<void> {
    window.clearTimeout(codexTimer);
    if (codex.isOpen) await codex.close();
    focused = undefined;
    monitors.setFocused(undefined);
    hero.unfocus(elapsed);
    history.replaceState(null, '', location.pathname + location.search);
    renderer.domElement.focus?.();
  }

  pointer.add({
    objects: [monitors.group],
    onClick: (hit) => {
      const id = monitors.channelIdOf(hit.object);
      const ch = id ? monitors.getChannel(id) : undefined;
      if (id && ch?.opens) openCodex(id, ch.opens === 'terminal' ? undefined : ch.opens);
      else if (id && id !== focused) focusChannel(id);
      else if (id && id === focused) goHome();
    },
    onMove: (hit) => monitors.setHover(hit ? monitors.channelIdOf(hit.object) : undefined),
  });
  pointer.onMiss = goHome;
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (codex.isOpen) void closeCodex();
      else goHome();
    }
  });
  const fromHash = () => {
    const id = decodeURIComponent(location.hash.slice(1));
    if (id === 'codex') openCodex();
    else if (id && monitors.has(id) && id !== focused) focusChannel(id);
  };
  addEventListener('hashchange', fromHash);

  // Image-based lighting captured from the room itself (screens, window, lamp), refreshed periodically.
  const pmrem = new PMREMGenerator(renderer);
  const cubeRT = new WebGLCubeRenderTarget(128, { type: HalfFloatType });
  const cubeCam = new CubeCamera(0.05, 1200, cubeRT);
  cubeCam.position.set(0, 1.15, 0.7);
  scene.add(cubeCam);
  let envRT: WebGLRenderTarget | undefined;
  const refreshEnv = () => {
    cubeCam.update(renderer, scene);
    envRT?.dispose();
    envRT = pmrem.fromCubemap(cubeRT.texture);
    scene.environment = envRT.texture;
  };
  // Periodic refreshes render one cube face per frame and filter on the seventh, instead of six full
  // scene renders in one frame (a visible hitch every 30 s on phones).
  let envFace = -1;
  const envStep = () => {
    if (envFace < 0) return;
    if (envFace < 6) {
      const prev = renderer.getRenderTarget();
      const prevFace = renderer.getActiveCubeFace();
      const prevMip = renderer.getActiveMipmapLevel();
      const mips = cubeRT.texture.generateMipmaps;
      cubeRT.texture.generateMipmaps = envFace === 5 ? mips : false;
      renderer.setRenderTarget(cubeRT, envFace);
      renderer.render(scene, cubeCam.children[envFace] as Camera);
      cubeRT.texture.generateMipmaps = mips;
      renderer.setRenderTarget(prev, prevFace, prevMip);
      envFace++;
      return;
    }
    envRT?.dispose();
    envRT = pmrem.fromCubemap(cubeRT.texture);
    scene.environment = envRT.texture;
    envFace = -1;
  };
  scene.environmentIntensity = 0.85;
  // Give every material its env map *before* anything renders: otherwise the first frame compiles
  // ~100 programs without IBL, then the env lands and they all recompile with it (doubling load).
  // The placeholder has the same PMREM size as the real one, so the programs stay valid.
  envRT = pmrem.fromCubemap(cubeRT.texture);
  scene.environment = envRT.texture;

  if (import.meta.env.DEV) Object.assign(window, { __scene: scene, __room: room, __sky: sky, __time: time, __weather: weather, __hero: hero, __d20: d20, __viking: viking, __stickies: stickies, __renderer: renderer, __post: post, __monitors: monitors, __outside: outside, __shadows: () => shadows });

  const camId = params.get('cam');
  const frameCam = () => {
    const screen = camId ? monitors.getScreen(camId) : undefined;
    if (screen) hero.frameScreen(screen);
  };
  frameCam();
  if (params.has('still')) hero.drift = hero.homeDrift = 0;
  else hero.attachParallax(renderer.domElement); // the view leans toward the cursor (or device tilt)
  if (!camId) fromHash();

  addEventListener('resize', () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    renderer.setSize(w, h);
    post.setSize(w, h);
    hero.fitAspect(w / h);
    frameCam();
  });

  // Static batching: merge same-material meshes of the static subtrees (draw calls, not pixels, limit
  // phones). Clickable and animated groups keep their own meshes.
  batchStatic(room.group, { skip: [room.lampGroup] });
  batchStatic(room.lampGroup);
  batchStatic(decor.group, { skip: [decor.neon], skipNames: ['mug', 'candle'] });
  batchStatic(dressing.group, { skip: dressing.clickables.flatMap((c) => c.objects), skipNames: ['lantern', 'snow_globe', 'shelf_dressing'] });
  batchStatic(viking.head);
  batchStatic(viking.group, { skip: [viking.head] });

  // Compile every program up front, in parallel where the driver supports it
  // (KHR_parallel_shader_compile), instead of one blocking compile per material on first draw.
  progress('COMPILING SHADERS', 0.36);
  await breathe();
  const materials = [...renderer.compile(scene, hero.camera, scene)];
  for (;;) {
    const ready = materials.filter((m) => {
      const p = (renderer.properties.get(m) as { currentProgram?: { isReady(): boolean } }).currentProgram;
      return !p || p.isReady();
    }).length;
    progress('COMPILING SHADERS', 0.4 + 0.5 * (ready / Math.max(1, materials.length)));
    if (ready === materials.length) break;
    await new Promise((r) => setTimeout(r, 30));
  }
  progress('WARMING UP', 0.92);
  await breathe();

  // Shadow maps re-render only when a light or caster changed (the room is nearly static).
  const shadows = new ShadowScheduler(renderer, scene);
  const stats = params.has('stats') ? createStats() : undefined;
  const timer = new Timer();
  timer.connect(document);
  let frames = 0;
  let lastEnv = -Infinity;
  // Matrices are updated once per frame below (after every update, before the shadow check), not again
  // by each render pass (water reflection, env capture, main render).
  scene.matrixWorldAutoUpdate = false;
  // Render scale follows the device: unchanged where it keeps up, a little softer where it can't
  // (never in ?still screenshots).
  const adaptive = params.has('still') ? undefined : new AdaptiveResolution(quality.pixelRatio, Math.max(0.75, quality.pixelRatio * 0.55), (pr) => {
    renderer.setPixelRatio(pr);
    post.setSize(container.clientWidth, container.clientHeight);
  });
  const osLink = params.has('still') ? undefined : new OsLink();
  let settled = () => {};
  const onScreen = new Promise<void>((r) => (settled = r));
  renderer.setAnimationLoop((now) => {
    timer.update(now);
    const dt = timer.getDelta();
    const t = timer.getElapsed();
    if (frames > 60) adaptive?.update(dt);
    if (frames > 60 && adaptive) osLink?.update(dt, adaptive.floored);
    osLink?.setHidden(codex.isOpen);
    elapsed = t;
    const date = time.now();
    updateSkyState(sky, date);
    room.applySky(sky);
    hero.overlay = codex.isOpen;
    hero.update(t);
    // God rays only while the sun is up and roughly ahead of the camera.
    const sunAhead = Math.max(0, -sky.sunDir.z) * Math.max(0, Math.min(1, (sky.sunAltDeg + 1.5) / 4));
    post.setSun(hero.camera.position, sky.sunDir, sky.sunColor, sunAhead * (1 - sky.cloud * 0.85));
    post.setFocus(hero.camera.position.distanceTo(hero.baseTarget));
    monitors.update(t, dt);
    outside.update(t, sky, renderer, hero.camera);
    decor.update(t, dt, sky);
    d20.update(t);
    viking.update(dt, t);
    dressing.update(t);
    fx.update(t);
    if (frames === 3) {
      refreshEnv();
      lastEnv = t;
    } else if (t - lastEnv > 30 && envFace < 0) {
      envFace = 0;
      lastEnv = t;
    }
    envStep();
    scene.updateMatrixWorld();
    shadows.check();
    post.composer.render(dt);
    stats?.(dt);
    if (++frames === 12) {
      window.__sceneReady = true;
      settled();
    }
  });
  await onScreen;
}

function createStats(): (dt: number) => void {
  const el = document.createElement('div');
  el.className = 'stats';
  document.body.appendChild(el);
  let acc = 0;
  let n = 0;
  return (dt) => {
    acc += dt;
    n++;
    if (acc >= 0.5) {
      el.textContent = `${Math.round(n / acc)} fps`;
      acc = 0;
      n = 0;
    }
  };
}

