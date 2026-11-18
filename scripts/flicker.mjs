import { createServer } from 'vite';
import { chromium } from 'playwright';
const server = await createServer({ server: { port: 5291, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
await page.goto('http://localhost:5291/?weather=partly&time=16:40', { timeout: 120000 });
await page.waitForFunction(() => window.__sceneReady === true, null, { timeout: 60000 });
await page.waitForTimeout(2500);
for (let i = 0; i < 10; i++) {
  await page.screenshot({ path: `${process.env.OUT}/f${i}.png` });
  await page.waitForTimeout(90);
}
await browser.close(); await server.close();
