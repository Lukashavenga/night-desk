// Frame-cost profiler: node scripts/perf.mjs [--dpr=1.5] [--time=19:30]
// Runs the scene uncapped (no vsync) and measures throughput with each subsystem switched off in turn,
// so the delta shows what that subsystem costs. Also prints draw calls, triangles, programs, lights.
import { createServer } from 'vite';
import { chromium } from 'playwright';

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const dpr = Number(arg('dpr', '1.5'));
const time = arg('time', '19:30');
const W = 1600, H = 900;

const server = await createServer({ server: { port: 5294, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'],
});
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: dpr });
page.on('pageerror', (e) => console.log('pageerror', e.message));
const t0 = Date.now();
await page.goto(`http://localhost:5294/?mock&still&weather=partly&time=${time}`, { timeout: 300000 });
await page.waitForFunction(() => window.__sceneReady === true, null, { timeout: 300000 });
console.log(`ready in ${((Date.now() - t0) / 1000).toFixed(1)} s  (viewport ${W}x${H} @ dpr ${dpr})`);

// One frame's stats: reset info manually so every render() in the frame (post, reflections, CRT internals, env) counts.
const info = await page.evaluate(async () => {
  const r = window.__renderer;
  r.info.autoReset = false;
  r.info.reset();
  await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
  const { calls, triangles } = r.info.render;
  r.info.autoReset = true;
  const lights = {};
  let meshes = 0, shadowCasters = 0;
  window.__scene.traverse((o) => {
    if (o.isLight) lights[o.type + (o.castShadow ? '*' : '')] = (lights[o.type + (o.castShadow ? '*' : '')] ?? 0) + 1;
    if (o.isMesh && o.visible) { meshes++; if (o.castShadow) shadowCasters++; }
  });
  return {
    calls, triangles, programs: r.info.programs?.length, textures: r.info.memory.textures, geometries: r.info.memory.geometries,
    meshes, shadowCasters, lights, drawingBuffer: `${r.domElement.width}x${r.domElement.height}`,
    children: window.__scene.children.map((c, i) => `${i}:${c.name || c.type}`),
  };
});
console.log(JSON.stringify(info, null, 1));

// Measure: median frame interval over ~3 s after a short settle.
const measure = () => page.evaluate(() => new Promise((res) => {
  const ts = [];
  const start = performance.now();
  const tick = (now) => {
    ts.push(now);
    if (now - start < 3500) requestAnimationFrame(tick);
    else {
      const d = ts.slice(15).map((t, i, a) => (i ? t - a[i - 1] : 0)).slice(1).sort((a, b) => a - b);
      res({ med: d[Math.floor(d.length / 2)], p90: d[Math.floor(d.length * 0.9)], n: d.length });
    }
  };
  requestAnimationFrame(tick);
}));

const base = await measure();
const fmt = (m) => `${m.med.toFixed(2)} ms med, ${m.p90.toFixed(2)} p90 (${(1000 / m.med).toFixed(0)} fps)`;
console.log(`\nBASELINE: ${fmt(base)}\n`);

// Each experiment: [label, js that turns it off and returns an undo-able state key]
const experiments = [
  ['post chain → plain render', `const p=__post; p.__r=p.composer.render; p.composer.render=()=>__renderer.render(__scene,__hero.camera);`, `const p=__post; p.composer.render=p.__r;`],
  ['N8AO pass', `__post.composer.passes.forEach(p=>{ if(/N8AO/i.test(p.constructor.name)){p.__e=p.enabled;p.enabled=false;} });`, `__post.composer.passes.forEach(p=>{ if('__e' in p){p.enabled=p.__e;delete p.__e;} });`],
  ['DOF pass', `__post.composer.passes.forEach(p=>{ if(p.effects?.some?.(e=>/DepthOfField/.test(e.constructor.name))){p.__e=p.enabled;p.enabled=false;} });`, `__post.composer.passes.forEach(p=>{ if('__e' in p){p.enabled=p.__e;delete p.__e;} });`],
  ['MSAA (multisampling 0)', `__post.__ms=__post.composer.multisampling; __post.composer.multisampling=0;`, `__post.composer.multisampling=__post.__ms;`],
  ['shadow maps', `__renderer.shadowMap.__a=__renderer.shadowMap.autoUpdate; __renderer.shadowMap.enabled=false; __scene.traverse(o=>{if(o.material){[].concat(o.material).forEach(m=>m.needsUpdate=true)}});`, `__renderer.shadowMap.enabled=true; __scene.traverse(o=>{if(o.material){[].concat(o.material).forEach(m=>m.needsUpdate=true)}});`],
  ['transmission materials', `window.__tm=[]; __scene.traverse(o=>{[].concat(o.material??[]).forEach(m=>{if(m.transmission>0){__tm.push([m,m.transmission]);m.transmission=0;}})});`, `__tm.forEach(([m,t])=>m.transmission=t);`],
  ['pixel ratio 1.0', `__renderer.__pr=__renderer.getPixelRatio(); __renderer.setPixelRatio(1); __post.setSize(innerWidth,innerHeight);`, `__renderer.setPixelRatio(__renderer.__pr); __post.setSize(innerWidth,innerHeight);`],
];
// Plus hiding each top-level group.
const groups = await page.evaluate(() => window.__scene.children.map((c, i) => [i, c.name || c.type, c.children.length]));
for (const [i, name, n] of groups) {
  if (n < 1) continue;
  experiments.push([`hide scene[${i}] ${name} (${n} children)`, `__scene.children[${i}].__v=__scene.children[${i}].visible; __scene.children[${i}].visible=false;`, `__scene.children[${i}].visible=__scene.children[${i}].__v;`]);
}

const rows = [];
for (const [label, off, on] of experiments) {
  try {
    await page.evaluate(off);
    await page.waitForTimeout(1500); // recompiles settle
    const m = await measure();
    await page.evaluate(on);
    await page.waitForTimeout(800);
    rows.push([label, m.med, base.med - m.med]);
    console.log(`${label.padEnd(48)} ${fmt(m)}   saves ${(base.med - m.med).toFixed(2)} ms`);
  } catch (e) {
    console.log(`${label}: failed ${e.message.split('\n')[0]}`);
  }
}
const again = await measure();
console.log(`\nBASELINE again: ${fmt(again)}`);
await browser.close();
await server.close();
