// Quality-loop screenshots: starts Vite, renders the hero shot and close-ups, saves PNGs to ./screenshots.
// Usage: npm run shots [-- --only=hero]
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7);
const port = 5199;

const shots = [
  { name: 'hero-sundown', query: '?still', viewport: { width: 1600, height: 900 } },
  { name: 'monitor-needs-you', query: '?still&cam=guild-hall', viewport: { width: 1600, height: 900 } },
  { name: 'monitor-active', query: '?still&cam=tidepool', viewport: { width: 1600, height: 900 } },
  { name: 'monitor-waiting', query: '?still&cam=lantern-press', viewport: { width: 1600, height: 900 } },
  { name: 'monitor-idle', query: '?still&cam=greenhouse-os', viewport: { width: 1600, height: 900 } },
  { name: 'hero-overflow', query: '?still&mock=many', viewport: { width: 1600, height: 900 } },
  { name: 'hero-mobile', query: '?still&quality=low', viewport: { width: 390, height: 844 } },
].filter((s) => !only || s.name.startsWith(only));

await mkdir('screenshots', { recursive: true });
const server = await createServer({ server: { port, strictPort: true }, logLevel: 'error' });
await server.listen();

const browser = await chromium.launch({
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
});
let failed = false;
try {
  for (const shot of shots) {
    const page = await browser.newPage({ viewport: shot.viewport, deviceScaleFactor: 1 });
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(`  [${shot.name}] ${m.type()}: ${m.text()}`); });
    page.on('pageerror', (e) => { failed = true; console.log(`  [${shot.name}] pageerror: ${e.message}`); });
    await page.goto(`http://localhost:${port}/${shot.query}`);
    await page.waitForFunction(() => window.__sceneReady === true, null, { timeout: 60_000 });
    await page.waitForTimeout(1500);
    const fps = await page.evaluate(() => new Promise((res) => {
      let n = 0; const t0 = performance.now();
      const tick = () => (++n, performance.now() - t0 < 1000 ? requestAnimationFrame(tick) : res(Math.round(n * 1000 / (performance.now() - t0))));
      requestAnimationFrame(tick);
    }));
    const file = `screenshots/${shot.name}.png`;
    await page.screenshot({ path: file });
    console.log(`saved ${file}  (~${fps} fps in headless)`);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
if (failed) process.exit(1);
