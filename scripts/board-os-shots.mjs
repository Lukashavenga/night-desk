// NIGHT//DESK board OS: screenshots at the four target viewports, plus an overflow report.
// Usage: node scripts/board-os-shots.mjs [outDir]   (SHOT_PORT picks the Vite port; VIEWS=quests,vault,… picks views)
import { mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const out = process.argv[2] ?? join(tmpdir(), 'night-desk-board-os');
const port = Number(process.env.SHOT_PORT ?? 5266);
const sizes = [[1600, 900], [1920, 1080], [1080, 1920], [390, 844]];
const views = (process.env.VIEWS ?? 'quests').split(',');

await mkdir(out, { recursive: true });
const server = await createServer({ server: { port, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
try {
  for (const [w, h] of sizes) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    page.on('pageerror', (e) => console.log(`  [${w}x${h}] pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') console.log(`  [${w}x${h}] console: ${m.text()}`); });
    await page.goto(`http://localhost:${port}/?still&weather=partly&time=16:08&quality=low&quickboot#codex`);
    await page.waitForSelector('.tm.on .tm-boot.done', { timeout: 60_000 });
    await page.waitForTimeout(1500);
    for (const v of views) {
      if (v !== 'quests') {
        await page.click(`.tm-railbtn[data-view="${v}"]`);
        await page.waitForTimeout(500);
      }
      // Elements whose text is clipped or that spill past their window.
      const issues = await page.evaluate(() => {
        const bad = [];
        const vw = innerWidth;
        // Content inside a horizontal scroller (chip rows) may legitimately extend past it.
        const inScroller = (el) => { for (let p = el.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if ((o === 'auto' || o === 'scroll') && p.scrollWidth > p.clientWidth) return true; } return false; };
        for (const el of document.querySelectorAll('.tm *')) {
          if (el.closest(".tm-boot, .tm-glare, svg, .sr") || inScroller(el)) continue;
          const r = el.getBoundingClientRect();
          if (!r.width || getComputedStyle(el).visibility === 'hidden') continue;
          const cls = typeof el.className === 'string' ? el.className : '';
          if (r.right > vw + 1 || r.left < -1) bad.push(`offscreen ${el.tagName}.${cls} ${Math.round(r.left)}..${Math.round(r.right)}`);
          const cs = getComputedStyle(el);
          if (el.children.length === 0 && el.textContent.trim() && el.scrollWidth > el.clientWidth + 1 && cs.overflowX !== 'visible' && !/tm-why|tm-ntext/.test(cls)) bad.push(`clipped ${el.tagName}.${cls} "${el.textContent.trim().slice(0, 30)}"`);
        }
        const doc = document.scrollingElement;
        if (doc.scrollWidth > vw + 1) bad.push(`page scrolls horizontally ${doc.scrollWidth}`);
        return [...new Set(bad)].slice(0, 25);
      });
      if (issues.length) console.log(`  [${w}x${h} ${v}] ${issues.join('\n    ')}`);
      const file = `${out}/${v}-${w}x${h}.png`;
      await page.screenshot({ path: file });
      console.log(`saved ${file}`);
    }
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
