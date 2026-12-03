// 開発用: 操作による分岐の確認（変な物・失敗と修理・長押し・ブラシ・掘る順番ごとの化石の出方・星・博物館）
// 使い方: node f72/tools/headless-branch.js <outDir> [seed] [scenario...]
//   scenario: main lid radial cascade side crumble（省略時はすべて）
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..', '..');
const outDir = process.argv[2] || '.';
const seed = process.argv[3] || '4242';
const only = process.argv.slice(4);
fs.mkdirSync(outDir, { recursive: true });
const types = { '.html': 'text/html', '.js': 'application/javascript' };
const server = http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
function stat(arr) {
  if (!arr.length) return null;
  const a = arr.slice(1).sort((x, y) => x - y);
  return { n: a.length, p50: +a[Math.floor(a.length * 0.5)].toFixed(1), p95: +a[Math.floor(a.length * 0.95)].toFixed(1), max: +a[a.length - 1].toFixed(1) };
}

async function open(browser, port, sd, q) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 1024 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const logs = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') logs.push(m.type() + ': ' + m.text()); });
  page.on('pageerror', e => logs.push('PAGEERROR: ' + e.message));
  await page.goto(`http://localhost:${port}/f72/index.html?seed=${sd}${q || ''}`);
  await page.waitForFunction(() => window.__f72 && window.__f72.state === 'dig', null, { timeout: 60000 });
  const ev = (f, a) => page.evaluate(f, a);
  const W = await ev(() => window.__f72.world);
  const css = (x, y) => ev(([x, y]) => window.__f72.worldToCss(x, y), [x, y]);
  const T = {
    page, cdp, logs, ev, W, css, context,
    shot: n => page.screenshot({ path: path.join(outDir, n + '.png') }),
    st: () => ev(() => window.__f72.state),
    async tap(x, y) { const c = await css(x, y); await page.touchscreen.tap(c[0], c[1]); },
    async touch(type, x, y) {
      const c = type === 'touchEnd' ? null : await css(x, y);
      await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: c ? [{ x: c[0], y: c[1] }] : [] });
    },
    // 指を置いたまま world 座標の点列をなぞる
    async path(pts, stepMs) {
      await T.touch('touchStart', pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) { await T.touch('touchMove', pts[i][0], pts[i][1]); await sleep(stepMs); }
      await T.touch('touchEnd');
    },
    async hold(x, y, ms) { await T.touch('touchStart', x, y); await sleep(ms); await T.touch('touchEnd'); },
    pol: (r, a) => [W.cx + Math.cos(a) * W.R * r, W.cy + Math.sin(a) * W.R * r]
  };
  return T;
}

// 掘る順番ごとの出方
async function emergence(browser, port, name, pattern, q) {
  const T = await open(browser, port, seed, q);
  const R = { name };
  let i = 0;
  const t0 = Date.now();
  if (pattern) {
    while ((await T.st()) === 'dig' && Date.now() - t0 < 70000) {
      const p = pattern(i++, T);
      await T.tap(p[0], p[1]);
      await sleep(480);
    }
  }
  await T.page.waitForFunction(() => window.__f72.state === 'turn', null, { timeout: 70000 });
  R.taps = i;
  R.mode = await T.ev(() => window.__f72.mode);
  R.turnAt = await T.ev(() => window.__f72.stats.turnAt);
  const sp = +((q || '').match(/speed=([\d.]+)/) || [0, 1])[1];
  await sleep(1150 / sp);
  await T.shot('e-' + name + '-1-falling');
  await T.page.waitForFunction(() => window.__f72.state === 'clean', null, { timeout: 20000 });
  await sleep(300);
  R.dustAfterTurn = +(await T.ev(() => window.__f72.dust)).toFixed(3);
  await T.shot('e-' + name + '-2-out');
  R.logs = T.logs;
  await T.context.close();
  return R;
}

(async () => {
  await new Promise(r => server.listen(0, r));
  const port = server.address().port;
  const browser = await chromium.launch();
  const report = { seed, scenarios: {} };
  const want = n => !only.length || only.includes(n);

  if (want('main')) {
    const T = await open(browser, port, seed);
    const { W, ev } = T;
    const R = {};
    // --- 1) 化石のない所を掘る：変な物が出る（ゆっくり／連打で出方が違う） ---
    const spots = await ev(() => window.__f72.spots);
    R.spots = spots.map(s => s.type);
    for (let k = 0; k < 3; k++) {
      const s = spots[k];
      if (k === 1) { for (let j = 0; j < 4; j++) { await T.tap(s.x, s.y); await sleep(110); } } // 連打 → 飛び出す
      else { for (let j = 0; j < 4; j++) { await T.tap(s.x + (j % 2) * 6, s.y); await sleep(800); } } // ゆっくり
      await sleep(400);
    }
    await sleep(1200);
    R.junkState = (await ev(() => window.__f72.spots)).map(s => s.type + ':' + s.st);
    await T.shot('b01-junk');
    // 出てきた物を叩く・投げる
    let outs = (await ev(() => window.__f72.spots)).filter(s => s.st === 'out');
    if (outs[0]) { await T.tap(outs[0].x, outs[0].y); await sleep(350); await T.shot('b02-junk-react'); }
    if (outs[1]) { const o = outs[1]; await T.path([[o.x, o.y], [o.x + 30, o.y - 10], [o.x + 90, o.y - 30], [o.x + 170, o.y - 50]], 16); }
    await sleep(1500);

    // --- 2) 化石を強く叩く（連打）：ひび → かけらが外れる ---
    const P = T.pol(0.55, -0.4);
    let n = 0;
    while (n < 40) {
      await T.tap(P[0] + ((n * 7) % 11) - 5, P[1] + ((n * 5) % 9) - 4); n++;
      await sleep(120);
      const d = await ev(() => ({ c: window.__f72.cracks.length, p: window.__f72.pieces.length }));
      if (d.p > 0) break;
    }
    R.hardTapsToBreak = n;
    await sleep(250);
    await T.shot('b03-piece-pop');
    await sleep(900);
    await T.shot('b04-piece-rest');
    let pcs = await ev(() => window.__f72.pieces);
    R.pieceAfterBreak = pcs.map(p => p.st);
    // かけらをトンと叩くと、元の場所へ跳ねる
    if (pcs[0]) { await T.tap(pcs[0].x, pcs[0].y); await sleep(700); }
    pcs = await ev(() => window.__f72.pieces);
    // まだ戻っていなければ、指で運ぶ
    if (pcs[0]) {
      const p = pcs[0];
      const pts = []; for (let i = 0; i <= 12; i++) pts.push([p.x + (p.hx - p.x) * i / 12, p.y + (p.hy - p.y) * i / 12]);
      await T.touch('touchStart', pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) { await T.touch('touchMove', pts[i][0], pts[i][1]); await sleep(30); }
      await T.shot('b05-piece-drag');
      await T.touch('touchEnd');
      await sleep(500);
    }
    R.afterRepair = await ev(() => ({ pieces: window.__f72.pieces.length, seams: window.__f72.seams, tally: window.__f72.tally }));
    await T.shot('b06-repaired');

    // --- 3) ひびを長押し：のりで直す ---
    const Q = T.pol(0.3, 2.4);
    n = 0;
    while (n < 40) {
      await T.tap(Q[0] + ((n * 7) % 9) - 4, Q[1]); n++;
      await sleep(120);
      const d = await ev(() => ({ c: window.__f72.cracks.length, p: window.__f72.pieces.length }));
      if (d.c > 0 || d.p > 0) break;
    }
    await sleep(500);
    const cr = await ev(() => window.__f72.cracks);
    R.crackBeforeGlue = cr.length;
    if (cr[0]) {
      await T.touch('touchStart', cr[0].x, cr[0].y); await sleep(700);
      await T.shot('b07-glue');
      await sleep(700); await T.touch('touchEnd');
      await sleep(300);
    }
    R.afterGlue = await ev(() => ({ cracks: window.__f72.cracks.length, seams: window.__f72.seams }));

    // --- 4) 岩を長押し：ぐりぐり → 大きく割れる／途中で離す ---
    const rk = [W.cx - W.R * 1.25, W.cy + W.R * 0.6];
    await T.touch('touchStart', rk[0], rk[1]); await sleep(750); await T.shot('b08-pry'); await sleep(600); await T.touch('touchEnd');
    await sleep(300);
    await T.hold(rk[0] + W.R * 0.4, rk[1] - W.R * 0.9, 600);
    await sleep(300);

    // --- 転機まで叩き続ける（ふつうの速さ） ---
    let g = 0;
    while ((await T.st()) === 'dig' && g < 120) { const a = g * 2.4, r = 0.2 + (g % 5) * 0.15; const p = T.pol(r, a); await T.tap(p[0], p[1]); g++; await sleep(500); }
    R.mode = await ev(() => window.__f72.mode);
    await T.page.waitForFunction(() => window.__f72.state === 'clean', null, { timeout: 20000 });
    await sleep(300);
    R.dust0 = +(await ev(() => window.__f72.dust)).toFixed(3);
    await T.shot('b09-clean-dusty');

    // --- 5) ブラシ：ゆっくり → ほこりが取れる、速く → 傷、ゆっくり磨く → 傷が消える ---
    const sweep = (r0, r1, a0, a1, N) => { const pts = []; for (let i = 0; i <= N; i++) { const u = i / N; pts.push(T.pol(r0 + (r1 - r0) * u, a0 + (a1 - a0) * u)); } return pts; };
    for (let k = 0; k < 4; k++) await T.path(sweep(0.45 + k * 0.1, 0.45 + k * 0.1, -2.6, -0.6, 40), 40);
    R.dustAfterSlow = +(await ev(() => window.__f72.dust)).toFixed(3);
    await T.shot('b10-brushed');
    // 速く（数回往復）
    const fast = []; for (let i = 0; i <= 16; i++) { const u = i / 16; fast.push(T.pol(0.6, 0.3 + Math.sin(u * Math.PI * 4) * 0.9)); }
    await T.path(fast, 4);
    R.scratches = await ev(() => ({ n: window.__f72.scratches, sum: +window.__f72.scratchSum.toFixed(2) }));
    await T.shot('b11-scratched');
    for (let k = 0; k < 5; k++) await T.path(sweep(0.6, 0.6, -0.7, 1.3, 50), 45);
    R.scratchesAfterPolish = await ev(() => ({ n: window.__f72.scratches, sum: +window.__f72.scratchSum.toFixed(2) }));
    // ぐるぐる（渦に沿って）
    await T.path(sweep(0.55, 0.55, 0, Math.PI * 2.3, 70), 30);
    await sleep(400);
    await T.shot('b12-spiral');
    // 化石を長押し：泡と波の音
    const L = T.pol(0.35, 1.2);
    await T.touch('touchStart', L[0], L[1]); await sleep(1500); await T.shot('b13-listen'); await sleep(300); await T.touch('touchEnd');
    // 余韻へ（手を止める）
    await T.page.waitForFunction(() => window.__f72.state === 'finale' || window.__f72.state === 'after', null, { timeout: 30000 });
    R.starsAtFinale = await ev(() => window.__f72.stars);
    await T.page.waitForFunction(() => window.__f72.state === 'after', null, { timeout: 20000 });
    await sleep(4500);
    R.museum = await ev(() => window.__f72.museum);
    await T.shot('b14-after');
    // あとから磨いて星を増やす
    R.dustBeforeAfterBrush = +(await ev(() => window.__f72.dust)).toFixed(3);
    for (let k = 0; k < 10; k++) await T.path(sweep(0.15 + k * 0.09, 0.15 + k * 0.09, k % 2 ? 3.6 : -2.6, k % 2 ? -2.6 : 3.6, 50), 35);
    await sleep(1200);
    R.dustAfterBrush = +(await ev(() => window.__f72.dust)).toFixed(3);
    R.starsAfterBrush = await ev(() => window.__f72.stars);
    // 化石を叩くと音（まんなかほど高い）
    for (const r of [0.9, 0.5, 0.1]) { const p = T.pol(r, 0.5); await T.tap(p[0], p[1]); await sleep(700); }
    await sleep(800);
    await T.shot('b15-after-brushed');
    R.outcomes = await ev(() => window.__f72.outcomes);
    R.save = await ev(() => window.__f72.save);
    const fr = await ev(() => { const s = window.__f72.stats; return [s.frames.slice(), s.drawMs.slice()]; });
    R.frames = { interval: stat(fr[0]), draw: stat(fr[1]) };
    R.logs = T.logs;
    await T.context.close();
    report.scenarios.main = R;
    console.log('main done', JSON.stringify(R.outcomes));
  }

  const ring = (i, T) => T.pol(0.8 + (i % 3) * 0.08, i * 0.9);
  const center = (i, T) => T.pol((i % 4) * 0.1, i * 2.1);
  const bottom = (i, T) => T.pol(0.55 + (i % 4) * 0.12, Math.PI / 2 + ((i % 5) - 2) * 0.25);
  const left = (i, T) => T.pol(0.5 + (i % 4) * 0.13, Math.PI + ((i % 5) - 2) * 0.25);
  for (const [name, pat, q] of [['lid', ring], ['radial', center], ['cascade', bottom], ['side', left], ['crumble', null, '&speed=3']]) {
    if (!want(name)) continue;
    report.scenarios[name] = await emergence(browser, port, name, pat, q);
    console.log(name, JSON.stringify(report.scenarios[name]));
  }
  fs.writeFileSync(path.join(outDir, 'branch-report.json'), JSON.stringify(report, null, 2));
  await browser.close();
  server.close();
})().catch(e => { console.error(e); process.exit(1); });
