// Load-time profiler: node scripts/diag.mjs → prints time-to-ready and the hottest functions.
import { createServer } from 'vite';
import { chromium } from 'playwright';
const server = await createServer({ server: { port: 5293, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on('pageerror', (e) => console.log('pageerror', e.message));
const cdp = await page.context().newCDPSession(page);
await cdp.send('Profiler.enable');
await cdp.send('Profiler.setSamplingInterval', { interval: 1000 });
await cdp.send('Profiler.start');
const t0 = Date.now();
await page.goto('http://localhost:5293/?still&weather=partly&time=16:08', { timeout: 300000 });
await page.waitForFunction(() => window.__sceneReady === true, null, { timeout: 300000 });
console.log('ready ms', Date.now() - t0, JSON.stringify(await page.evaluate(() => { const r = window.__renderer; const ps = r.info.programs ?? []; const lights = []; window.__scene.traverse((o) => { if (o.isLight) lights.push(o.type + (o.castShadow ? '*' : '')); }); const c = {}; lights.forEach((l) => (c[l] = (c[l] ?? 0) + 1)); return { programs: ps.length, lights: c }; })));
const { profile } = await cdp.send('Profiler.stop');
const self = new Map();
const dt = profile.timeDeltas; const counts = new Map();
profile.samples.forEach((id, i) => counts.set(id, (counts.get(id) ?? 0) + (dt[i] ?? 0)));
for (const n of profile.nodes) {
  const f = n.callFrame; const key = `${f.functionName || '(anon)'} ${f.url.split('/').slice(-2).join('/').split('?')[0]}:${f.lineNumber + 1}`;
  self.set(key, (self.get(key) ?? 0) + (counts.get(n.id) ?? 0));
}
[...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).forEach(([k, v]) => console.log(Math.round(v / 1000), 'ms', k));
await browser.close(); await server.close();
