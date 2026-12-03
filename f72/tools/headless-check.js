// ヘッドレス Chromium で f72 を実際に動かし、各段階のスクリーンショットと所要時間・フレーム時間を記録する
// 使い方: node f72/tools/headless-check.js <outDir> [seed] [cpuThrottle] [tapsPerSec]
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..', '..');
const outDir = process.argv[2] || '.';
const seed = process.argv[3] || '12345';
const throttle = +(process.argv[4] || 1);
const tps = +(process.argv[5] || 2);
const VW = +(process.argv[6] || 1366), VH = +(process.argv[7] || 1024);
fs.mkdirSync(outDir, { recursive: true });

const types = { '.html': 'text/html', '.js': 'application/javascript', '.md': 'text/plain' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});

function stat(arr) {
  if (!arr.length) return null;
  const a = arr.slice(1).sort((x, y) => x - y);
  const avg = a.reduce((s, v) => s + v, 0) / a.length;
  return { n: a.length, avg: +avg.toFixed(1), p50: +a[Math.floor(a.length * 0.5)].toFixed(1), p95: +a[Math.floor(a.length * 0.95)].toFixed(1), max: +a[a.length - 1].toFixed(1) };
}

(async () => {
  await new Promise(r => server.listen(0, r));
  const port = server.address().port;
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  const logs = [];
  page.on('console', m => logs.push(m.type() + ': ' + m.text()));
  page.on('pageerror', e => logs.push('PAGEERROR: ' + e.message));
  if (throttle > 1) {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  }
  const t0 = Date.now();
  await page.goto(`http://localhost:${port}/f72/index.html?seed=${seed}`);
  await page.waitForFunction(() => window.__f72 && window.__f72.state !== 'loading', null, { timeout: 60000 });
  const tReady = Date.now() - t0;
  const report = { seed, throttle, tapsPerSec: tps, readyMs: tReady, phases: {}, shots: [] };
  const shot = async (name) => { const f = path.join(outDir, name + '.png'); await page.screenshot({ path: f }); report.shots.push(name); };
  const frames = async (name) => { const fr = await page.evaluate(() => { const s = window.__f72.stats; const f = [s.frames.slice(), s.drawMs.slice()]; window.__f72.resetFrames(); return f; }); report.phases[name] = { frameInterval: stat(fr[0]), drawCost: stat(fr[1]) }; };
  const st = () => page.evaluate(() => window.__f72.state);

  await page.waitForTimeout(1600);
  await frames('intro');
  await shot('01-start');
  // 触らずに待つと「ここ」を示す波紋が出る
  await page.waitForFunction(() => window.__f72.hint, null, { timeout: 15000 });
  await page.waitForTimeout(700);
  await shot('01b-hint');
  const W = await page.evaluate(() => window.__f72.world);
  // 5歳児らしい不正確なタップ：化石の周辺にばらつかせる
  let rs = 1234567;
  const rnd = () => { rs = (rs * 1103515245 + 12345) & 0x7fffffff; return rs / 0x7fffffff; };
  const gauss = () => { let u = 0; for (let i = 0; i < 6; i++) u += rnd(); return (u - 3) / 1.0; };
  let taps = 0;
  const tDigStart = Date.now();
  while ((await st()) === 'dig' || (await st()) === 'intro') {
    const wx = W.cx + gauss() * W.R * 0.55, wy = W.cy + gauss() * W.R * 0.5;
    const css = await page.evaluate(([x, y]) => window.__f72.worldToCss(x, y), [wx, wy]);
    await page.touchscreen.tap(Math.max(2, Math.min(VW - 2, css[0])), Math.max(2, Math.min(VH - 2, css[1])));
    taps++;
    if (taps === 6) await shot('02-dig-6taps');
    if (taps === 16) await shot('03-dig-16taps');
    await page.waitForTimeout(1000 / tps);
    if (Date.now() - tDigStart > 70000) break;
  }
  await frames('dig');
  report.tapsBeforeTurn = taps;
  report.turnAt = await page.evaluate(() => window.__f72.stats.turnAt);
  report.revealAtTurn = await page.evaluate(() => window.__f72.reveal);
  await page.waitForTimeout(500);
  await shot('04-turn-crack');
  await page.waitForTimeout(700);
  await shot('05-turn-falling');
  await page.waitForTimeout(1900);
  await shot('06-turn-revealed');
  await frames('turn');
  // 残りを数回叩く
  for (let i = 0; i < 3; i++) {
    const a = rnd() * 6.28;
    const css = await page.evaluate(([x, y]) => window.__f72.worldToCss(x, y), [W.cx + Math.cos(a) * W.R * 0.95, W.cy + Math.sin(a) * W.R * 0.95]);
    await page.touchscreen.tap(css[0], css[1]);
    await page.waitForTimeout(450);
  }
  await page.waitForFunction(() => window.__f72.state === 'finale' || window.__f72.state === 'after', null, { timeout: 20000 });
  await frames('reveal');
  await page.waitForTimeout(800);
  await shot('07-finale-crumble');
  await page.waitForTimeout(2200);
  await shot('08-finale-light');
  await page.waitForTimeout(2000);
  await shot('09-finale-sweep');
  await frames('finale');
  await page.waitForFunction(() => window.__f72.state === 'after', null, { timeout: 20000 });
  await page.waitForTimeout(6000);
  await shot('10-afterglow');
  await frames('after');
  report.stats = await page.evaluate(() => { const s = window.__f72.stats; return { genMs: s.genMs, jobMs: s.jobMs, turnAt: s.turnAt, finaleAt: s.finaleAt }; });
  report.world = W;
  report.totalSec = (Date.now() - t0) / 1000;
  report.logs = logs;
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
  server.close();
})().catch(e => { console.error(e); process.exit(1); });
