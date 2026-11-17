import '@fontsource/vt323/400.css';
import './style.css';
import { Color, FogExp2, NoToneMapping, PCFShadowMap, Timer, SRGBColorSpace, Scene, WebGLRenderer } from 'three';
import { createAdapter } from './data';
import { HeroCamera } from './render/heroCamera';
import { createPost } from './render/post';
import { detectQuality } from './render/quality';
import { Monitors } from './scene/monitors';
import { buildRoom } from './scene/room';
import { SCREEN_FONT } from './screens/ScreenCanvas';

declare global {
  interface Window {
    __sceneReady?: boolean;
  }
}

async function main(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const quality = detectQuality(params);
  const container = document.getElementById('app')!;

  const renderer = new WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
  renderer.setPixelRatio(quality.pixelRatio);
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.outputColorSpace = SRGBColorSpace;
  // Tone mapping happens in the post chain (ACES); the renderer stays linear.
  renderer.toneMapping = NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new Scene();
  scene.background = new Color('#140f22');
  scene.fog = new FogExp2('#1c1430', 0.06);

  const room = buildRoom({ shadowMapSize: quality.shadowMapSize });
  scene.add(room.group);
  if (import.meta.env.DEV) Object.assign(window, { __scene: scene, __room: room });

  const hero = new HeroCamera(container.clientWidth / container.clientHeight);
  const post = createPost(renderer, scene, hero.camera, quality);

  // Screens need the pixel font before the first draw.
  await Promise.race([document.fonts.load(`40px ${SCREEN_FONT}`), new Promise((r) => setTimeout(r, 1500))]);

  const monitors = new Monitors({ screenRes: quality.screenRes });
  scene.add(monitors.group);
  const adapter = createAdapter(params);
  monitors.setProjects(await adapter.getProjects());
  adapter.subscribe((projects) => monitors.setProjects(projects));

  const camId = params.get('cam');
  if (camId) {
    const screen = monitors.getScreen(camId);
    if (screen) hero.frameScreen(screen);
  }
  if (params.has('still')) hero.drift = 0;

  const onResize = () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    renderer.setSize(w, h);
    post.composer.setSize(w, h);
    hero.fitAspect(w / h);
    if (camId) {
      const screen = monitors.getScreen(camId);
      if (screen) hero.frameScreen(screen);
    }
  };
  addEventListener('resize', onResize);

  const stats = params.has('stats') ? createStats() : undefined;
  const timer = new Timer();
  timer.connect(document);
  let frames = 0;
  renderer.setAnimationLoop((now) => {
    timer.update(now);
    const dt = timer.getDelta();
    const t = timer.getElapsed();
    hero.update(t);
    monitors.update(t);
    post.composer.render(dt);
    stats?.(dt);
    if (++frames === 10) window.__sceneReady = true;
  });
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

main().catch((err) => {
  console.error(err);
  document.body.insertAdjacentHTML('beforeend', `<pre class="fatal">${String(err)}</pre>`);
});
