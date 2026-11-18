// Quality-loop screenshots: starts Vite, renders the hero shot and close-ups, saves PNGs to ./screenshots.
// Usage: npm run shots [-- --only=hero]
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7);
const port = Number(process.env.SHOT_PORT ?? 5219);

const W = { width: 1600, height: 900 };
const fixed = 'still&weather=partly';
const shots = [
  { name: 'hero-sundown', query: `?${fixed}&time=16:08`, viewport: W },
  { name: 'hero-portrait', query: `?${fixed}&time=16:08`, viewport: { width: 1080, height: 1920 } },
  { name: 'hero-portrait-night', query: `?${fixed}&time=21:30`, viewport: { width: 1080, height: 1920 } },
  { name: 'hero-bluehour', query: `?${fixed}&time=17:05`, viewport: W },
  { name: 'hero-night', query: `?${fixed}&time=21:30`, viewport: W },
  { name: 'hero-day', query: `?${fixed}&time=12:30`, viewport: W },
  { name: 'ch-game', query: `?${fixed}&time=16:25&cam=game`, viewport: W },
  { name: 'ch-chronos', query: `?${fixed}&time=16:25&cam=chronos`, viewport: W },
  { name: 'ch-sky', query: `?${fixed}&time=21:30&cam=sky`, viewport: W },
  { name: 'ch-vibe', query: `?${fixed}&time=21:30&cam=vibe`, viewport: W },
  { name: 'zoom-overlay', query: `?${fixed}&time=16:08#chronos`, viewport: W },
  { name: 'zoom-overlay-mobile', query: `?${fixed}&time=21:30&quality=low#ledger`, viewport: { width: 390, height: 844 } },
  { name: 'codex', query: `?${fixed}&time=16:08&quickboot#codex`, viewport: W },
  { name: 'codex-mobile', query: `?${fixed}&time=16:08&quality=low&quickboot#codex`, viewport: { width: 390, height: 844 } },
  { name: 'hero-mobile', query: `?${fixed}&time=16:25&quality=low`, viewport: { width: 390, height: 844 } },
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
    await page.goto(`http://localhost:${port}/${shot.query}`, { timeout: 120_000 });
    await page.waitForFunction(() => window.__sceneReady === true, null, { timeout: 300_000 });
    await page.waitForTimeout(2500);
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
