// Headless check for f79 (dev tool only; the game itself uses no libraries).
// usage: node f79/tools/shot.js <outDir> [w=1194] [h=834] [dpr=1] [cases...]
//   case syntax:  name:query:waitMs   e.g.  deep::2500  mid:p=0.5:2500  kids:p=1:6000
const { chromium } = require('playwright');
const path = require('path');

(async () => {
  const [outDir, w = '1194', h = '834', dpr = '1', ...cases] = process.argv.slice(2);
  const list = cases.length ? cases : ['deep::2500', 'mid:p=0.5:2500', 'kids:p=1:7000'];
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: +dpr });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const file = 'file://' + path.resolve(__dirname, '..', 'index.html');
  for (const c of list) {
    const [name, q = '', wait = '2500'] = c.split(':');
    await page.goto(file + '?' + q);
    await page.waitForTimeout(+wait);
    const perf = await page.evaluate(() => { const f = window.__f79; return f ? { ...f.perf, D: f.st.D, sun: f.st.sunI, now: f.now, phase: f.st.phase } : null; });
    await page.screenshot({ path: path.join(outDir, name + '.png') });
    console.log(name, JSON.stringify(perf));
  }
  if (errors.length) console.log('ERRORS:\n' + errors.join('\n'));
  await browser.close();
})();
