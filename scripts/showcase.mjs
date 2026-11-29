// Captures the showcase media (docs/media, public/poster.webp, public/social.jpg).
// Usage: node scripts/showcase.mjs <baseUrl> [only,names]
// <baseUrl> must serve a build with the dev hooks, made from a clean checkout so that only public assets
// and the demo board can appear:  NODE_ENV=development npx vite build --mode development
// Needs ffmpeg with libwebp (FFMPEG=path, or on PATH).
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const [base, onlyArg] = process.argv.slice(2);
if (!base) {
  console.error('usage: node scripts/showcase.mjs <baseUrl> [only,names]');
  process.exit(1);
}
const only = onlyArg?.split(',');
const want = (n) => !only || only.includes(n);
const FFMPEG = process.env.FFMPEG ?? 'ffmpeg';
const ff = (...a) => execFileSync(FFMPEG, ['-v', 'error', '-y', ...a]);
const OUT = 'docs/media';
const TMP = join(tmpdir(), 'night-desk-showcase');
mkdirSync(OUT, { recursive: true });
mkdirSync(TMP, { recursive: true });

const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const pages = [];
async function room(query, viewport, opts = {}) {
  const page = await browser.newPage({ viewport, ...opts });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(`${base}/index.html?still&${query}`, { timeout: 120_000 });
  await page.waitForFunction(() => window.__sceneReady === true, null, { timeout: 300_000 });
  await page.waitForTimeout(2500);
  pages.push(page);
  return page;
}
const done = async () => { for (const p of pages.splice(0)) await p.close(); };
const frameDir = (name) => {
  const d = join(TMP, name);
  rmSync(d, { recursive: true, force: true });
  mkdirSync(d, { recursive: true });
  return d;
};
/** One still as WebP. */
async function still(page, name, width, q = 82, file = `${OUT}/${name}.webp`) {
  const png = join(TMP, `${name}.png`);
  await page.screenshot({ path: png });
  ff('-i', png, '-vf', `scale=${width}:-2:flags=lanczos`, '-c:v', 'libwebp', '-q:v', String(q), '-update', '1', '-frames:v', '1', file);
  console.log('still', file);
}
/** Numbered PNG frames to a looping animated WebP. */
function loop(dir, name, fps, width, q) {
  ff('-framerate', String(fps), '-i', join(dir, '%04d.png'), '-vf', `scale=${width}:-2:flags=lanczos`, '-c:v', 'libwebp_anim', '-lossless', '0', '-q:v', String(q), '-compression_level', '6', '-loop', '0', '-an', `${OUT}/${name}.webp`);
  console.log('loop', `${OUT}/${name}.webp`);
}
const shot = (page, dir, i) => page.screenshot({ path: join(dir, `${String(i).padStart(4, '0')}.png`) });
const look = (page, pos, target) => page.evaluate(([p, t]) => new Promise((res) => {
  __hero.basePos.set(...p);
  __hero.baseTarget.set(...t);
  requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(res)));
}), [pos, target]);

const HD = { width: 1920, height: 1080 };
if (want('stills')) {
  for (const [name, q] of [['sundown', 'weather=partly&time=16:08'], ['night', 'weather=clear&time=22:30'], ['rain', 'weather=rain&time=20:30']]) {
    const page = await room(q, HD);
    if (name !== 'sundown') await still(page, name, 1600);
    if (name === 'sundown') await still(page, 'poster', 1920, 74, 'public/poster.webp');
    await done();
  }
  const page = await room('weather=partly&time=16:08', { width: 1080, height: 1920 });
  await still(page, 'portrait', 900);
  await done();
}
if (want('closeups')) {
  const page = await room('weather=partly&time=16:08', HD);
  for (const [name, pos, target] of [
    ['close-viking', [-0.8, 0.86, 0.58], [-0.86, 0.8, 0.32]],
    ['close-scope', [0.88, 0.9, 0.28], [0.99, 0.81, -0.1]],
    ['close-stack', [0.05, 1.12, 1.25], [0, 1.05, -0.2]],
    ['close-wall', [0.3, 1.75, 1.3], [0.3, 1.85, -0.5]],
    ['close-notes', [-0.45, 1.05, 0.85], [-0.4, 0.75, 0.35]],
    ['close-shelf', [0.95, 1.55, 1.05], [1.28, 1.55, -0.5]],
  ]) {
    await look(page, pos, target);
    await page.waitForTimeout(900);
    await still(page, name, 1200, 80);
  }
  await done();
}
if (want('timelapse')) {
  const page = await room('weather=partly&time=15:10', { width: 1280, height: 720 });
  const dir = frameDir('timelapse');
  const N = 84;
  const start = await page.evaluate(() => +__time.now());
  for (let i = 0; i < N; i++) {
    await page.evaluate((ms) => new Promise((res) => {
      __time.now = () => new Date(ms);
      setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(res)), 120);
    }), start + (i / (N - 1)) * 3.1 * 3600_000);
    await shot(page, dir, i);
  }
  loop(dir, 'sunset', 12, 960, 68);
  await done();
}
if (want('tour')) {
  const page = await room('weather=partly&time=16:08', { width: 1280, height: 720 });
  const dir = frameDir('tour');
  const keys = [
    [[0.04, 1.34, 2.72], [-0.01, 1.31, -0.2]], [[-0.5, 1.08, 1.05], [-0.72, 0.92, 0]], [[-0.76, 0.9, 0.64], [-0.86, 0.81, 0.32]],
    [[-0.3, 1.05, 0.95], [-0.3, 0.84, 0.2]], [[0.05, 1.12, 1.25], [0, 1.05, -0.2]], [[0.12, 1.45, 0.85], [0.12, 1.4, -0.2]],
    [[0.35, 1.72, 1.3], [0.35, 1.8, -0.5]], [[0.92, 1.55, 1.05], [1.22, 1.55, -0.5]], [[0.82, 1.12, 0.62], [1.0, 0.86, -0.1]],
    [[0.04, 1.34, 2.72], [-0.01, 1.31, -0.2]],
  ];
  const ease = (k) => k * k * (3 - 2 * k);
  const per = 12;
  let n = 0;
  for (let s = 0; s < keys.length - 1; s++) for (let i = 0; i < per; i++) {
    const k = ease(i / per);
    const mix = (j) => keys[s][j].map((v, q) => v + (keys[s + 1][j][q] - v) * k);
    await look(page, mix(0), mix(1));
    await shot(page, dir, n++);
  }
  loop(dir, 'tour', 11, 960, 66);
  await done();
}
if (want('os')) {
  const VP = { width: 1440, height: 810 };
  const page = await browser.newPage({ viewport: VP });
  const dir = frameDir('os');
  await page.goto(`${base}/board.html?still&weather=partly`);
  let n = 0;
  let live = true;
  await page.waitForSelector('.tm.on .tm-post p', { state: 'attached' });
  await page.waitForTimeout(350);
  const camera = (async () => {
    while (live) {
      const t = Date.now();
      await shot(page, dir, n++);
      await page.waitForTimeout(Math.max(0, 125 - (Date.now() - t)));
    }
  })();
  const wait = (ms) => page.waitForTimeout(ms);
  await page.waitForFunction(() => document.querySelector('.tm.on .tm-boot.done'), null, { timeout: 60_000 });
  await wait(1400);
  await page.click('.tm-tile[data-id="starfall-tactics"] h3');
  await wait(1700);
  await page.keyboard.press('Escape');
  await wait(500);
  await page.click('.tm-cmd input');
  await page.keyboard.type('look guild hall', { delay: 45 });
  await page.keyboard.press('Enter');
  await wait(1500);
  await page.keyboard.press('Escape');
  await wait(400);
  await page.click('.tm-cmd input');
  await page.keyboard.type('idea a lighthouse that tweets the weather', { delay: 32 });
  await page.keyboard.press('Enter');
  await wait(1200);
  await page.keyboard.type('go mana', { delay: 60 });
  await page.keyboard.press('Enter');
  await wait(1500);
  await page.keyboard.type('roll', { delay: 70 });
  await page.keyboard.press('Enter');
  await wait(1200);
  await page.keyboard.type('go quests', { delay: 50 });
  await page.keyboard.press('Enter');
  await wait(900);
  live = false;
  await camera;
  loop(dir, 'os', 8, 1080, 72);
  await page.close();

  const clean = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await clean.goto(`${base}/board.html?still&weather=partly&quickboot`);
  await clean.waitForFunction(() => document.querySelector('.tm.on .tm-boot.done'), null, { timeout: 60_000 });
  await clean.waitForTimeout(2500);
  await still(clean, 'os-desktop', 1600);
  await clean.close();
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await phone.goto(`${base}/board.html?still&weather=partly&quickboot`);
  await phone.waitForFunction(() => document.querySelector('.tm.on .tm-boot.done'), null, { timeout: 60_000 });
  await phone.waitForTimeout(2500);
  await still(phone, 'os-phone', 620);
  await phone.close();
}
if (want('social')) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 640 } });
  await page.goto(`${base}/index.html?title`);
  await page.addStyleTag({ content: '#splash .go, #splash .foot { display: none !important; } #splash .in { padding-bottom: 44px; }' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'public/social.jpg', type: 'jpeg', quality: 86 });
  console.log('still public/social.jpg');
  await page.close();
}
await browser.close();
