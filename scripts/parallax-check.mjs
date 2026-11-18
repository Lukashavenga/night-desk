// Mouse parallax check: moves the cursor to each corner, confirms the hero camera follows it,
// then leaves the window and confirms it settles back to centre; also that a close-up damps it.
// Usage: node scripts/parallax-check.mjs   (PORT env overrides 5310)
import { createServer } from 'vite';
import { chromium } from 'playwright';

const port = Number(process.env.PORT ?? 5310);
const server = await createServer({ server: { port, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
const fails = [];
const check = (ok, msg) => (console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}`), ok || fails.push(msg));
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('pageerror', (e) => fails.push(`pageerror: ${e.message}`));
  await page.goto(`http://localhost:${port}/?weather=partly&time=16:08`, { timeout: 120_000 });
  await page.waitForFunction(() => window.__sceneReady === true, null, { timeout: 300_000 });
  // Freeze the idle drift so only parallax moves the camera.
  await page.evaluate(() => (window.__hero.drift = window.__hero.homeDrift = 0));
  const pose = () => page.evaluate(() => {
    const c = window.__hero.camera;
    const d = c.getWorldDirection(c.position.clone());
    return { x: c.position.x, y: c.position.y, z: c.position.z, yaw: Math.atan2(d.x, -d.z) * 57.3, pitch: Math.asin(d.y) * 57.3 };
  });
  const fmt = (p, b) => `dx=${((p.x - b.x) * 100).toFixed(2)}cm dy=${((p.y - b.y) * 100).toFixed(2)}cm yaw=${(p.yaw - b.yaw).toFixed(2)}° pitch=${(p.pitch - b.pitch).toFixed(2)}°`;
  const leave = () => page.evaluate(() => document.documentElement.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, relatedTarget: null })));

  await page.waitForTimeout(500);
  const base = await pose();
  const corners = [['top-left', 2, 2, -1, 1], ['top-right', 1598, 2, 1, 1], ['bottom-right', 1598, 898, 1, -1], ['bottom-left', 2, 898, -1, -1]];
  for (const [name, mx, my, sx, sy] of corners) {
    await page.mouse.move(mx, my, { steps: 8 });
    await page.waitForTimeout(1800);
    const p = await pose();
    console.log(`  ${name}: ${fmt(p, base)}`);
    check(Math.sign(p.x - base.x) === sx && Math.abs(p.x - base.x) > 0.02, `${name}: camera shifts toward the cursor horizontally`);
    check(Math.sign(p.y - base.y) === sy, `${name}: camera shifts toward the cursor vertically`);
    check(Math.sign(p.yaw - base.yaw) === sx && Math.abs(p.yaw - base.yaw) > 0.5 && Math.abs(p.yaw - base.yaw) < 3, `${name}: yaws 0.5–3° toward the cursor`);
  }
  // Eases rather than snaps: 50 ms after a jump the camera has covered only part of the way.
  await page.mouse.move(800, 450);
  await page.waitForTimeout(2500);
  await page.mouse.move(1598, 450);
  await page.waitForTimeout(50);
  const early = await pose();
  await page.waitForTimeout(2000);
  const late = await pose();
  check(Math.abs(early.x - base.x) < 0.5 * Math.abs(late.x - base.x), `eases in (50 ms: ${fmt(early, base)})`);

  await leave();
  await page.waitForTimeout(3000);
  const back = await pose();
  console.log(`  after leaving the window: ${fmt(back, base)}`);
  check(Math.hypot(back.x - base.x, back.y - base.y, back.z - base.z) < 0.002 && Math.abs(back.yaw - base.yaw) < 0.05, 'settles back to centre after the cursor leaves');

  // Close-up on a monitor: parallax is damped.
  await page.evaluate(() => (location.hash = '#chronos'));
  await page.mouse.move(800, 450);
  await page.waitForTimeout(3000);
  const fBase = await pose();
  await page.mouse.move(1598, 2, { steps: 8 });
  await page.waitForTimeout(2000);
  const fCorner = await pose();
  console.log(`  focused, top-right: ${fmt(fCorner, fBase)}`);
  check(Math.abs(fCorner.x - fBase.x) < 0.01 && Math.abs(fCorner.yaw - fBase.yaw) < 0.6, 'damped in a monitor close-up');
} finally {
  await browser.close();
  await server.close();
}
if (fails.length) {
  console.log(`\n${fails.length} failure(s)`);
  process.exit(1);
}
console.log('\nparallax check passed');
