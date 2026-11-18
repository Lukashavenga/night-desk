// Ad-hoc debug screenshot: node scripts/shot.mjs "<query>" <out.png> ["<js to run before the shot>"] [width] [height]
import { createServer } from 'vite';
import { chromium } from 'playwright';

const [query = '', out = 'shot.png', js = '', w = '1600', h = '900'] = process.argv.slice(2);
const server = await createServer({ server: { port: 5197, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: Number(w), height: Number(h) } });
  page.on('pageerror', (e) => console.log('pageerror:', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('console:', m.text()); });
  await page.goto(`http://localhost:5197/${query}`);
  await page.waitForFunction(() => window.__sceneReady === true, null, { timeout: 300_000 });
  if (js) console.log('eval:', JSON.stringify(await page.evaluate(js)));
  await page.waitForTimeout(Number(process.env.WAIT ?? 1200));
  await page.screenshot({ path: out });
  console.log('saved', out);
} finally {
  await browser.close();
  await server.close();
}
