// 開発用: 通しプレイ以外の確認（ヒントの波紋・こすり削り・途中での画面回転・もう一度ボタン）
// 使い方: node f72/tools/headless-extra.js <outDir> [seed]
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..', '..');
const outDir = process.argv[2] || '.';
const seed = process.argv[3] || '4242';
fs.mkdirSync(outDir, { recursive: true });
const types = { '.html': 'text/html', '.js': 'application/javascript' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});

(async () => {
  await new Promise(r => server.listen(0, r));
  const port = server.address().port;
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1366, height: 1024 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const logs = [];
  page.on('console', m => logs.push(m.type() + ': ' + m.text()));
  page.on('pageerror', e => logs.push('PAGEERROR: ' + e.message));
  const R = {};
  const ev = (f, a) => page.evaluate(f, a);
  const shot = n => page.screenshot({ path: path.join(outDir, n + '.png') });
  const css = (x, y) => ev(([x, y]) => window.__f72.worldToCss(x, y), [x, y]);

  await page.goto(`http://localhost:${port}/f72/index.html?seed=${seed}`);
  await page.waitForFunction(() => window.__f72 && window.__f72.state === 'dig', null, { timeout: 60000 });
  const W = await ev(() => window.__f72.world);

  // 1) ヒント：触らずに待つと出る。広がりきる前を撮る
  await page.waitForFunction(() => window.__f72.hint, null, { timeout: 15000 });
  R.hintAfterSec = +(await ev(() => window.__f72.tDig)).toFixed(2);
  await page.waitForTimeout(550);
  await shot('x01-hint');

  // 2) こすって削る（指を置いたまま化石の上を往復）
  const r0 = await ev(() => window.__f72.reveal);
  const a = await css(W.cx - W.R * 0.6, W.cy - W.R * 0.1);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: a[0], y: a[1] }] });
  for (let i = 1; i <= 60; i++) {
    const u = i / 60, wx = W.cx + W.R * 0.6 * Math.cos(u * Math.PI * 3), wy = W.cy + W.R * (-0.1 + 0.3 * u);
    const p = await css(wx, wy);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p[0], y: p[1] }] });
    await page.waitForTimeout(25);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(400);
  R.drag = { revealBefore: +r0.toFixed(3), revealAfter: +(await ev(() => window.__f72.reveal)).toFixed(3), state: await ev(() => window.__f72.state) };
  await shot('x02-drag');

  // 3) 途中で縦向きに回転 → 化石が画面内にあり、叩けば削れる
  await page.setViewportSize({ width: 1024, height: 1366 });
  await page.waitForTimeout(500);
  await shot('x03-portrait');
  const c = await css(W.cx, W.cy), e1 = await css(W.cx - W.R, W.cy - W.R), e2 = await css(W.cx + W.R, W.cy + W.R);
  R.portrait = { fossilCenterCss: c.map(v => Math.round(v)), fossilBoxCss: [...e1, ...e2].map(v => Math.round(v)), state: await ev(() => window.__f72.state) };
  const rp = await ev(() => window.__f72.reveal);
  for (let i = 0; i < 4; i++) { const p = await css(W.cx + W.R * 0.3 * (i - 1.5), W.cy + W.R * 0.35); await page.touchscreen.tap(p[0], p[1]); await page.waitForTimeout(300); }
  R.portrait.revealGain = +((await ev(() => window.__f72.reveal)) - rp).toFixed(3);
  await shot('x04-portrait-tapped');

  // 4) 横向きに戻して転機まで叩く
  await page.setViewportSize({ width: 1366, height: 1024 });
  await page.waitForTimeout(400);
  let n = 0;
  while ((await ev(() => window.__f72.state)) === 'dig' && n < 120) {
    const ang = n * 2.4, d = W.R * (0.2 + 0.6 * ((n * 37) % 10) / 10);
    const p = await css(W.cx + Math.cos(ang) * d, W.cy + Math.sin(ang) * d);
    await page.touchscreen.tap(p[0], p[1]); n++;
    await page.waitForTimeout(450);
  }
  R.turn = { tapsAfterRotate: n, turnAt: await ev(() => window.__f72.stats.turnAt) };
  await page.waitForFunction(() => window.__f72.state === 'after' && window.__f72.restartA > 0.9, null, { timeout: 60000 });
  await shot('x05-after-button');

  // 5) 化石を叩いても壊れない／もう一度ボタンで別の化石
  const p0 = await css(W.cx, W.cy); await page.touchscreen.tap(p0[0], p0[1]);
  await page.waitForTimeout(300);
  R.afterTapState = await ev(() => window.__f72.state);
  const b = await ev(() => window.__f72.restartCss);
  const s0 = await ev(() => window.__f72.seed);
  await page.touchscreen.tap(b[0], b[1]);
  await page.waitForFunction(s => window.__f72.seed !== s && window.__f72.state === 'dig', s0, { timeout: 60000 });
  await page.waitForTimeout(300);
  await shot('x06-restarted');
  R.restart = { seedBefore: s0, seedAfter: await ev(() => window.__f72.seed), state: await ev(() => window.__f72.state) };
  R.logs = logs;
  fs.writeFileSync(path.join(outDir, 'extra.json'), JSON.stringify(R, null, 2));
  console.log(JSON.stringify(R, null, 2));
  await browser.close(); server.close();
})().catch(e => { console.error(e); process.exit(1); });
