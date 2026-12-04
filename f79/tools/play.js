// Headless play-through checks for f79 (dev tool only; the game itself uses no libraries).
// usage: node f79/tools/play.js <outDir> [scenario ...] [--w=1194 --h=834 --dpr=1]
// Each scenario drives the real input (mouse down/up on the controls) and saves screenshots.
const { chromium } = require('playwright');
const path = require('path');

const args = process.argv.slice(2);
const outDir = args[0];
const opt = Object.fromEntries(args.filter(a => a.startsWith('--')).map(a => a.slice(2).split('=')));
const W = +(opt.w || 1194), H = +(opt.h || 834), DPR = +(opt.dpr || 1);
const names = args.slice(1).filter(a => !a.startsWith('--'));

// helpers available to scenarios
function mk(page) {
  const at = async (k) => page.evaluate((k) => window.__f79.press(k), k);
  const tap = async (xy, hold = 60) => { await page.mouse.move(xy[0], xy[1]); await page.mouse.down(); await page.waitForTimeout(hold); await page.mouse.up(); };
  const press = async (k, hold = 60) => tap(await at(k), hold);
  const wait = (ms) => page.waitForTimeout(ms);
  const state = () => page.evaluate(() => { const f = window.__f79; return { t: +f.now.toFixed(1), state: f.state, Fl: +f.pool.Fl.toFixed(2), Fr: +f.pool.Fr.toFixed(2), V: +f.pool.V.toFixed(2), Ls: +f.pool.Ls.toFixed(2), A: +f.pool.A1.toFixed(2), pud: f.puddles.length, stall: f.mach.stall, grade: f.st.grade, sun: +f.st.sunI.toFixed(2), found: Object.keys(f.saved.found).join(','), fps: Math.round(f.perf.fps), shade: +f.perf.shade.toFixed(1), sc: f.perf.scale }; });
  const shot = async (n) => { await page.screenshot({ path: path.join(outDir, n + '.png') }); console.log('  shot', n, JSON.stringify(await state())); };
  const toy = (i) => page.evaluate((i) => window.__f79.toyPos(i), i);
  return { at, tap, press, wait, state, shot, toy, page };
}
const S = {
  // nobody touches anything: the floor should rise by itself and reach the kids pool < 60 s
  async idle(h) { for (let t = 0; t < 60; t += 5) { await h.wait(5000); const s = await h.state(); console.log('  ', JSON.stringify(s)); if (s.state === 'kids') break; } await h.wait(3000); await h.shot('idle_end'); },
  // four slow taps on ▲ → kids pool, graded great
  async slowkids(h) { await h.wait(1500); for (let i = 0; i < 4; i++) { await h.press('up'); await h.wait(1500); } await h.wait(9000); await h.shot('slowkids_mid'); await h.wait(4000); await h.shot('slowkids_end'); },
  // hammering ▲: fast, waves, overflow, maybe a stall
  async hammer(h) { await h.wait(1000); for (let i = 0; i < 7; i++) { await h.press('up', 40); await h.wait(200); } await h.wait(5000); await h.shot('hammer_a'); await h.wait(6000); await h.shot('hammer_b'); },
  // hold ▲ for a long time then ■: a tilted floor = slide, then throw ducks onto it
  async slide(h) { await h.wait(800); await h.press('up', 7000); await h.press('stop'); await h.wait(2500); await h.shot('slide_a'); for (let i = 0; i < 3; i++) { await h.press('basket'); await h.wait(700); } await h.wait(600); await h.shot('slide_b'); await h.wait(3000); await h.shot('slide_c'); },
  // kids pool, then up once more → overflow, then mop
  async overflow(h) { await h.page.goto(h.url + '&p=1'); await h.wait(1500); await h.press('up'); await h.wait(4000); await h.shot('over_a'); for (let i = 0; i < 40; i++) { const p = await h.page.evaluate(() => window.__f79.puddlePos()); if (!p) break; await h.tap(p); await h.wait(120); } await h.wait(1500); await h.shot('over_b'); },
  // after the kids pool, go down 3 times: the water level drops (floats out of reach), try the hook, then the hose
  async pit(h) { await h.page.goto(h.url + '&p=1'); await h.wait(1200); for (let i = 0; i < 3; i++) { await h.press('down'); await h.wait(300); } await h.wait(12000); await h.shot('pit_a'); await h.tap(await h.toy(1)); await h.wait(700); await h.shot('pit_hook'); await h.wait(1500); for (let i = 0; i < 3; i++) { await h.press('tap'); await h.wait(300); } await h.wait(2500); await h.shot('pit_hose'); },
  // plug: whirlpool, then empty, ball bounce
  async drain(h) { await h.page.goto(h.url + '&p=1'); await h.wait(1200); await h.tap(await h.page.evaluate(() => window.__f79.bobPos())); await h.wait(2500); await h.shot('drain_whirl'); await h.wait(4000); await h.shot('drain_empty'); await h.tap(await h.toy(0)); await h.wait(500); await h.shot('drain_bounce'); },
  // ▲▼▲▼ rhythm → big waves
  async waves(h) { await h.page.goto(h.url + '&p=0.75'); await h.wait(1200); for (let i = 0; i < 6; i++) { await h.press(i % 2 ? 'down' : 'up'); await h.wait(1100); } await h.wait(500); await h.shot('waves_a'); await h.wait(1300); await h.shot('waves_b'); },
  // hammer at the top until the motor stalls, then fix it with the wrench
  async stall(h) { await h.page.goto(h.url + '&fl=0.025&fr=0.025&v=0.025'); await h.wait(1000); for (let i = 0; i < 4; i++) { await h.press('up'); await h.wait(250); } await h.wait(1500); await h.shot('stall_a'); for (let i = 0; i < 3; i++) { await h.press('wrench'); await h.wait(400); } await h.wait(2500); await h.shot('stall_fixed'); },
  // wild hose (5 quick taps), then catch it
  async wild(h) { await h.page.goto(h.url + '&p=1'); await h.wait(1000); for (let i = 0; i < 5; i++) { await h.press('tap'); await h.wait(150); } await h.wait(1500); await h.shot('wild_a'); await h.wait(1200); await h.shot('wild_b'); await h.press('tap'); await h.wait(1500); await h.shot('wild_c'); },
  // deep pool: dunk the ball; rescue a float in the kids pool
  async toys(h) { await h.wait(1200); await h.tap(await h.toy(0)); await h.wait(400); await h.shot('toys_dunk'); await h.wait(900); await h.shot('toys_dunk2'); await h.page.goto(h.url + '&p=1'); await h.wait(1200); await h.tap(await h.toy(2)); await h.wait(900); await h.shot('toys_hook'); await h.wait(1500); await h.shot('toys_rescued'); },
  // splash pad: drain some water first, then raise to the top
  async splash(h) { await h.page.goto(h.url + '&p=1'); await h.wait(1000); await h.tap(await h.page.evaluate(() => window.__f79.bobPos())); await h.wait(3200); await h.tap(await h.page.evaluate(() => window.__f79.bobPos())); await h.wait(500); await h.press('up'); await h.wait(9000); await h.shot('splash_a'); await h.tap([W * 0.45, H * 0.45]); await h.wait(250); await h.shot('splash_tap'); },
  // kids pool → all the way down → refill with the hose (slow taps) → deep again
  async refill(h) { await h.page.goto(h.url + '&p=1'); await h.wait(1000); for (let i = 0; i < 4; i++) { await h.press('down'); await h.wait(250); } await h.wait(16000); await h.shot('refill_a'); for (let i = 0; i < 6; i++) { await h.press('tap'); await h.wait(900); } await h.wait(14000); await h.shot('refill_b'); await h.tap([W * 0.5, H * 0.5], 1200); await h.wait(300); await h.shot('refill_wave'); },
  // rescue a float, toss it back; ducks out and home again
  async deck(h) { await h.page.goto(h.url + '&p=1'); await h.wait(1000); await h.tap(await h.toy(1)); await h.wait(2500); await h.shot('deck_a'); await h.tap(await h.toy(1)); await h.wait(1500); for (let i = 0; i < 7; i++) { await h.press('basket'); await h.wait(500); } await h.wait(1500); await h.shot('deck_b'); await h.press('basket'); await h.wait(2500); await h.shot('deck_c'); },
  // a minute of random tapping, holding and dragging everywhere: must never throw
  async fuzz(h) { let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 160; i++) { const x = rnd() * W, y = rnd() * H, hold = rnd() < 0.15 ? 600 + rnd() * 1500 : 40; await h.tap([x, y], hold); await h.wait(rnd() * 350); if (i % 40 === 39) await h.shot('fuzz_' + i); } },
  // portrait layout
  async portrait(h) { await h.wait(2500); await h.shot('portrait_start'); await h.page.goto(h.url + '&p=1'); await h.wait(3000); await h.shot('portrait_kids'); },
};

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: DPR });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const url = 'file://' + path.resolve(__dirname, '..', 'index.html') + '?fresh';
  for (const n of (names.length ? names : Object.keys(S))) {
    console.log('==', n);
    await page.goto(url);
    const h = mk(page); h.url = url;
    await S[n](h);
    console.log('  end', JSON.stringify(await h.state()));
  }
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no errors');
  await browser.close();
})();
