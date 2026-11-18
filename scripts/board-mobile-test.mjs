// board.html on phones: taps through every tab, swipes, opens/closes sheets, and fails on console
// errors, horizontal overflow or small tap targets. Screenshots go to screenshots/review/ (git-ignored).
// Usage: npm run test:mobile   (SHOT_PORT picks the Vite port; HEADED=1 to watch)
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const port = Number(process.env.SHOT_PORT ?? 5281);
const URL_ = `http://localhost:${port}/board.html?still&weather=partly&quickboot`;
const OUT = 'screenshots/review';
const errors = [];
const failures = [];
let passed = 0;
const ok = (cond, msg) => {
  if (cond) passed++;
  else {
    failures.push(msg);
    console.log(`  ✗ ${msg}`);
  }
};

await mkdir(OUT, { recursive: true });
const server = await createServer({ server: { port, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ headless: !process.env.HEADED });

const wait = (page, ms = 400) => page.waitForTimeout(ms);
/** Any horizontal overflow on the page, the scrolling column, or an open sheet. */
const overflow = (page) => page.evaluate(() => {
  const over = (el) => !!el && el.getClientRects().length > 0 && el.scrollWidth > el.clientWidth + 1;
  return document.scrollingElement.scrollWidth > innerWidth + 1 || over(document.querySelector('.tm-desktop')) || over(document.querySelector('.tm-modal .tm-mbody')) || over(document.querySelector('.tm-screen'));
});
/** Dispatch a one-finger horizontal swipe on an element (Playwright has tap, not swipe). */
const swipe = (page, sel, dx) => page.evaluate(([sel, dx]) => {
  const el = document.querySelector(sel);
  const r = el.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + Math.min(r.height / 2, 300);
  const t = (cx) => new Touch({ identifier: 1, target: el, clientX: cx, clientY: y });
  el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [t(x)], changedTouches: [t(x)] }));
  el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [t(x + dx)] }));
}, [sel, dx]);
const current = (page) => page.evaluate(() => document.querySelector('.tm-desktop').dataset.pane === 'world' ? 'world' : document.querySelector('.tm-tab.on')?.dataset.view);

async function run(viewport) {
  const tag = `${viewport.width}x${viewport.height}`;
  console.log(`• ${tag}`);
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`[${tag}] console: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`[${tag}] pageerror: ${e.message}`));
  await page.goto(URL_);
  await page.waitForSelector('.tm.on .tm-boot.done', { state: 'attached', timeout: 60_000 });
  await wait(page, 1200);

  ok(await page.evaluate(() => !performance.getEntriesByType('resource').some((r) => /three|postprocessing|n8ao/.test(r.name))), 'no Three.js on the board page');
  ok(!(await page.isVisible('.tm-mbtn.power')), 'no exit button in app mode');
  ok(!(await page.isVisible('.tm-taskbar')), 'command line hidden until >_');
  const bar = await page.evaluate(() => document.querySelector('.tm-rail').getBoundingClientRect().toJSON());
  ok(Math.abs(bar.bottom - viewport.height) < 2 && bar.width >= viewport.width - 1, 'tab bar along the bottom');
  ok(!(await overflow(page)), 'no horizontal overflow');

  // Quest cards: one column, big tap targets.
  const xs = await page.$$eval('.tm-tile', (els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
  ok(xs.length > 0 && new Set(xs).size === 1, `single-column quest cards (${xs.length})`);
  const small = await page.evaluate(() => [...document.querySelectorAll('.tm-railbtn, .tm-chip, .tm-att-chip, .tm-tile .tm-ico, .tm-mbtn, .tm-btn')]
    .filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden')
    .map((e) => ({ e, r: e.getBoundingClientRect() }))
    .filter(({ r }) => r.height < 38 || r.width < 38)
    .map(({ e }) => e.className));
  ok(!small.length, `tap targets ≥ 38px${small.length ? ` (small: ${small.slice(0, 4).join(', ')})` : ''}`);
  const fontPx = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.tm-why')).fontSize));
  ok(fontPx >= 14, `readable card text (${fontPx}px)`);
  await page.screenshot({ path: `${OUT}/board-${tag}-quests.png` });

  // Sticky chips while scrolling the board.
  await page.evaluate(() => document.querySelector('.tm-desktop').scrollTo({ top: 700 }));
  await wait(page, 250);
  const stick = await page.evaluate(() => document.querySelector('.tm-toolbar').getBoundingClientRect().top - document.querySelector('.tm-desktop').getBoundingClientRect().top);
  ok(Math.abs(stick) < 2, `filter chips stick to the top (${Math.round(stick)}px)`);
  await page.screenshot({ path: `${OUT}/board-${tag}-scrolled.png` });
  await page.evaluate(() => document.querySelector('.tm-desktop').scrollTo({ top: 0 }));

  // Every tab.
  for (const v of ['scrolls', 'inbox', 'vault', 'usage', 'quests']) {
    await page.tap(`.tm-railbtn[data-view="${v}"]`);
    await wait(page, 300);
    ok((await current(page)) === v && (await page.getAttribute(`.tm-railbtn[data-view="${v}"]`, 'aria-current')) === 'page', `tab → ${v}`);
    ok(!(await overflow(page)), `${v}: no overflow`);
    if (v !== 'quests') await page.screenshot({ path: `${OUT}/board-${tag}-${v}.png` });
  }
  await page.tap('.tm-railbtn[data-world]');
  await wait(page, 400);
  ok((await current(page)) === 'world', 'tab → world');
  ok(await page.isVisible('.tm-realm') && (await page.locator('.tm-sidewin:visible').count()) === 4, 'world: banner + 4 sections');
  ok(!(await page.isVisible('.tm-main')), 'world hides the quest window');
  ok(!(await overflow(page)), 'world: no overflow');
  await page.screenshot({ path: `${OUT}/board-${tag}-world.png` });
  await page.tap('[data-fold="omen"]');
  await wait(page, 200);
  ok(!(await page.isVisible('[data-win="omen"] .tm-sidebody')) && (await page.getAttribute('[data-fold="omen"]', 'aria-expanded')) === 'false', 'world: OMEN folds');
  await page.tap('[data-fold="omen"]');
  await wait(page, 200);
  ok(await page.isVisible('[data-win="omen"] .tm-sidebody'), 'world: OMEN unfolds');

  // Swipes: world ← mana, then quests → scrolls → quests.
  await swipe(page, '.tm-desktop', 160);
  await wait(page, 300);
  ok((await current(page)) === 'usage', 'swipe right: world → mana');
  await page.tap('.tm-railbtn[data-view="quests"]');
  await wait(page, 300);
  await swipe(page, '.tm-content', -160);
  await wait(page, 300);
  ok((await current(page)) === 'scrolls', 'swipe left: quests → scrolls');
  await swipe(page, '.tm-content', 160);
  await wait(page, 300);
  ok((await current(page)) === 'quests', 'swipe right: scrolls → quests');

  // Quest sheet: full screen, closes.
  await page.tap('.tm-tile >> nth=0');
  await wait(page, 500);
  const r = await page.evaluate(() => document.querySelector('.tm-modal').getBoundingClientRect().toJSON());
  ok(r.width >= viewport.width - 1 && r.height >= viewport.height - 1 && r.left <= 1 && r.top <= 1, 'inspect sheet fills the screen');
  ok(!(await overflow(page)), 'inspect sheet: no overflow');
  await page.screenshot({ path: `${OUT}/board-${tag}-inspect.png` });
  await page.tap('.tm-modal [data-act="close-modal"]');
  await wait(page, 400);
  ok(!(await page.isVisible('.tm-modal')), 'inspect sheet closes');

  // Configure + new quest sheets: 16px fields (no iOS zoom), closes.
  await page.tap('.tm-tile >> nth=0 >> .tm-ico');
  await wait(page, 500);
  ok(await page.isVisible('.tm-modal form[data-form="project"]'), 'configure sheet opens from ⚙');
  await page.tap('.tm-modal [data-act="close-modal"]');
  await wait(page, 400);
  await page.tap('[data-act="new"]');
  await wait(page, 500);
  const fieldPx = await page.evaluate(() => Math.min(...[...document.querySelectorAll('.tm-modal input:not([type=checkbox]), .tm-modal select, .tm-modal textarea')].map((e) => parseFloat(getComputedStyle(e).fontSize))));
  ok(fieldPx >= 16, `new-quest fields are ≥ 16px (${fieldPx}px)`);
  ok(!(await overflow(page)), 'new-quest sheet: no overflow');
  await page.screenshot({ path: `${OUT}/board-${tag}-new.png` });
  await page.tap('.tm-modal [data-act="close-modal"]');
  await wait(page, 400);
  ok(!(await page.isVisible('.tm-modal')), 'new-quest sheet closes');

  // The command line behind >_.
  await page.tap('[data-act="cmd"]');
  await wait(page, 300);
  ok(await page.isVisible('.tm-taskbar .tm-cmd input'), '>_ opens the command line');
  await page.fill('.tm-cmd input', 'go vault');
  await page.press('.tm-cmd input', 'Enter');
  await wait(page, 400);
  ok((await current(page)) === 'vault', 'command line: go vault');
  await page.screenshot({ path: `${OUT}/board-${tag}-cmd.png` });
  await page.tap('[data-act="cmd"]');
  await wait(page, 300);
  ok(!(await page.isVisible('.tm-taskbar')), '>_ closes the command line');

  // System sheet (no "back to the desk" on the board page).
  await page.tap('.tm-mbtn.sysbtn');
  await wait(page, 400);
  ok(await page.isVisible('.tm-modal .tm-toggle') && !(await page.isVisible('.tm-modal [data-act="exit"]')), 'system sheet, without exit');
  await page.tap('.tm-modal [data-act="close-modal"]');
  await wait(page, 300);
  ok(!(await overflow(page)), 'still no overflow at the end');
  await ctx.close();
}

try {
  await run({ width: 390, height: 844 });
  await run({ width: 430, height: 932 });
} catch (e) {
  failures.push(`crashed: ${e.message.split('\n')[0]}`);
  console.log(e);
} finally {
  await browser.close();
  await server.close();
}

if (errors.length) console.log(`console errors:\n  ${errors.join('\n  ')}`);
console.log(`\n${passed} passed, ${failures.length} failed, ${errors.length} console errors · screenshots in ${OUT}/`);
process.exit(failures.length || errors.length ? 1 : 0);
