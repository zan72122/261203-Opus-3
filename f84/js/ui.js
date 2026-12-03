'use strict';
// 大型洗車機 — 画面のボタン (コンベアのレバー・もう一回洗う) と シール帳 (保存)
(function () {
  const U = G.ui = {};

  // ---- 保存 (シール帳・つぎの車の色・遊んだ回数) ----
  const KEY = 'f84.wash.v2';
  U.store = { got: {}, runs: 0, color: 0, last: [] };
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) { const o = JSON.parse(raw); if (o && typeof o === 'object') Object.assign(U.store, o); if (!U.store.got) U.store.got = {}; }
  } catch (e) { }
  U.save = function () { try { localStorage.setItem(KEY, JSON.stringify(U.store)); } catch (e) { } };

  // シール (仕上がり 8 種 + できごと 7 種)
  U.STICKERS = ['gold', 'silver', 'bronze', 'drip', 'stripe', 'dots', 'foamcar', 'mud', 'mountain', 'wetdog', 'fluffdog', 'towel', 'cape', 'bolt', 'back', 'floorfoam'];

  // ---- レバー (◀ もどる / ■ とまる / ▶ すすむ) ----
  function m() { return Math.min(G.W, G.H); }
  U.leverLayout = function () {
    const r = G.clamp(m() * 0.058, 30, 64);
    const y = G.H - r * 1.45, x0 = r * 1.55;
    return { r: r, y: y, xs: [x0, x0 + r * 2.35, x0 + r * 4.7], modes: ['back', 'stop', 'fwd'] };
  };
  U.hitLever = function (sx, sy) {
    const L = U.leverLayout();
    for (let i = 0; i < 3; i++) if (Math.hypot(sx - L.xs[i], sy - L.y) < L.r * 1.15) return L.modes[i];
    return null;
  };
  U.drawLever = function (ctx, mode, a, t, goHint) {
    if (a < 0.02) return;
    const L = U.leverLayout(), r = L.r;
    // ▶ のまわりに広がる輪 (「おしてね」の合図)
    if (goHint > 0.02) {
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = r * 0.12;
      for (let k = 0; k < 2; k++) {
        const ph = (t * 0.8 + k * 0.5) % 1;
        ctx.globalAlpha = a * goHint * (1 - ph) * 0.9;
        ctx.beginPath(); ctx.arc(L.xs[2], L.y, r * (1 + ph * 0.6), 0, Math.PI * 2); ctx.stroke();
      }
    }
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(30,45,60,0.35)';
    G.world.roundRect(ctx, L.xs[0] - r * 1.25, L.y - r * 1.25, L.xs[2] - L.xs[0] + r * 2.5, r * 2.5, r * 1.25); ctx.fill();
    const cols = { back: '#3f8cff', stop: '#ff5a5a', fwd: '#26c060' };
    for (let i = 0; i < 3; i++) {
      const md = L.modes[i], on = md === mode, x = L.xs[i], y = L.y;
      const call = md === 'fwd' && goHint > 0.02 ? goHint * (0.08 + 0.08 * Math.sin(t * 6)) : 0;
      const rr = r * ((on ? 1.02 + 0.04 * Math.sin(t * 5) : 0.86) + call);
      ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.beginPath(); ctx.arc(x + 2, y + 5, rr, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = on ? cols[md] : '#e8eef3'; ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = on ? 'rgba(255,255,255,0.9)' : cols[md]; ctx.lineWidth = rr * 0.1;
      ctx.beginPath(); ctx.arc(x, y, rr * 0.9, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = on ? '#ffffff' : cols[md];
      const s = rr * 0.42;
      ctx.beginPath();
      if (md === 'fwd') { ctx.moveTo(x - s * 0.7, y - s); ctx.lineTo(x + s, y); ctx.lineTo(x - s * 0.7, y + s); }
      else if (md === 'back') { ctx.moveTo(x + s * 0.7, y - s); ctx.lineTo(x - s, y); ctx.lineTo(x + s * 0.7, y + s); }
      else { ctx.rect(x - s * 0.75, y - s * 0.75, s * 1.5, s * 1.5); }
      ctx.closePath(); ctx.fill();
    }
    ctx.globalAlpha = 1;
  };

  // ---- もう一回洗う ボタン (左下) / つぎの車 (右下) ----
  U.rewashPos = function () { const mm = m(); return { x: mm * 0.14, y: G.H - mm * 0.14, r: mm * 0.085 }; };
  U.replayPos = function () { const mm = m(); return { x: G.W - mm * 0.14, y: G.H - mm * 0.14, r: mm * 0.085 }; };
  U.drawRewash = function (ctx, a, t) {
    if (a < 0.02) return;
    const p = U.rewashPos(), R = p.r * (1 + 0.04 * Math.sin(t * 3 + 1));
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.beginPath(); ctx.arc(p.x + 3, p.y + 6, R, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, Math.PI * 2); ctx.fill();
    // 小さなトンネルと、そこへもどる矢印
    ctx.fillStyle = '#1f6fd0';
    ctx.beginPath(); ctx.moveTo(p.x - R * 0.62, p.y + R * 0.4); ctx.lineTo(p.x - R * 0.62, p.y - R * 0.18); ctx.quadraticCurveTo(p.x - R * 0.62, p.y - R * 0.5, p.x - R * 0.3, p.y - R * 0.5);
    ctx.lineTo(p.x - R * 0.05, p.y - R * 0.5); ctx.lineTo(p.x - R * 0.05, p.y + R * 0.4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.fillRect(p.x - R * 0.5, p.y - R * 0.1, R * 0.34, R * 0.5);
    ctx.fillStyle = '#3f8cff';
    ctx.beginPath(); ctx.moveTo(p.x + R * 0.62, p.y - R * 0.12); ctx.lineTo(p.x + R * 0.22, p.y - R * 0.12); ctx.lineTo(p.x + R * 0.22, p.y - R * 0.32);
    ctx.lineTo(p.x - R * 0.02, p.y + R * 0.05); ctx.lineTo(p.x + R * 0.22, p.y + R * 0.42); ctx.lineTo(p.x + R * 0.22, p.y + R * 0.22); ctx.lineTo(p.x + R * 0.62, p.y + R * 0.22); ctx.closePath(); ctx.fill();
    // 泡
    ctx.strokeStyle = '#7ec8ff'; ctx.lineWidth = R * 0.05;
    for (const b of [[0.35, -0.55, 0.1], [0.55, -0.45, 0.07]]) { ctx.beginPath(); ctx.arc(p.x + b[0] * R, p.y + b[1] * R, b[2] * R, 0, Math.PI * 2); ctx.stroke(); }
    ctx.globalAlpha = 1;
  };
  U.drawReplay = function (ctx, a, t) {
    if (a < 0.02) return;
    const p = U.replayPos(), R = p.r * (1 + 0.04 * Math.sin(t * 3));
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.beginPath(); ctx.arc(p.x + 3, p.y + 6, R, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#1f6fd0'; ctx.lineWidth = R * 0.16; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(p.x, p.y, R * 0.5, -Math.PI * 0.35, Math.PI * 1.25); ctx.stroke();
    const ea = -Math.PI * 0.35, ex = p.x + Math.cos(ea) * R * 0.5, ey = p.y + Math.sin(ea) * R * 0.5;
    ctx.fillStyle = '#1f6fd0';
    ctx.beginPath(); ctx.moveTo(ex + R * 0.24, ey - R * 0.05); ctx.lineTo(ex - R * 0.12, ey - R * 0.3); ctx.lineTo(ex - R * 0.06, ey + R * 0.16); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 1; ctx.lineCap = 'butt';
  };

  // ---- シールの絵 ----
  function star(ctx, r, col, col2) {
    ctx.fillStyle = col;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = col2; ctx.beginPath(); ctx.ellipse(-r * 0.2, -r * 0.25, r * 0.18, r * 0.1, -0.6, 0, Math.PI * 2); ctx.fill();
  }
  function carPath(ctx, s) {
    ctx.beginPath();
    ctx.moveTo(-15 * s, 4 * s); ctx.lineTo(-15 * s, -3 * s); ctx.quadraticCurveTo(-14 * s, -6 * s, -11 * s, -6.5 * s); ctx.lineTo(-8 * s, -11 * s);
    ctx.lineTo(4 * s, -11 * s); ctx.lineTo(9 * s, -5 * s); ctx.lineTo(14 * s, -4 * s); ctx.quadraticCurveTo(16 * s, -3 * s, 16 * s, 0); ctx.lineTo(16 * s, 4 * s); ctx.closePath();
  }
  function miniCar(ctx, s, body, deco) {
    ctx.save();
    ctx.translate(0, 2 * s);
    carPath(ctx, s); ctx.fillStyle = body; ctx.fill();
    ctx.save(); carPath(ctx, s); ctx.clip(); if (deco) deco(ctx, s); ctx.restore();
    ctx.fillStyle = 'rgba(190,225,255,0.95)';
    ctx.beginPath(); ctx.moveTo(-7 * s, -9.5 * s); ctx.lineTo(3 * s, -9.5 * s); ctx.lineTo(6.5 * s, -5.5 * s); ctx.lineTo(-9.5 * s, -5.5 * s); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#222';
    for (const wx of [-8.5, 9]) { ctx.beginPath(); ctx.arc(wx * s, 4.5 * s, 3.6 * s, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = '#ccc';
    for (const wx of [-8.5, 9]) { ctx.beginPath(); ctx.arc(wx * s, 4.5 * s, 1.5 * s, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }
  function foamBalls(ctx, pts, s) {
    for (const p of pts) {
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(p[0] * s, p[1] * s, p[2] * s, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(150,180,210,0.6)'; ctx.lineWidth = 0.6 * s; ctx.stroke();
    }
  }
  function drop(ctx, x, y, s, col) {
    ctx.fillStyle = col || '#4fb6ff';
    ctx.beginPath(); ctx.moveTo(x, y - 4 * s); ctx.quadraticCurveTo(x + 3 * s, y, x + 2.6 * s, y + 1.2 * s); ctx.arc(x, y + 1.2 * s, 2.6 * s, 0.1, Math.PI - 0.1); ctx.quadraticCurveTo(x - 3 * s, y, x, y - 4 * s); ctx.fill();
  }
  const ICON = {
    gold: (c, s) => star(c, 16 * s, '#ffc81f', '#fff7cc'),
    silver: (c, s) => star(c, 14 * s, '#c5d2df', '#ffffff'),
    bronze: (c, s) => star(c, 12 * s, '#e3995c', '#ffe1c4'),
    mud: (c, s) => miniCar(c, s, '#7a5230', (x, s) => { x.fillStyle = '#5a3a1e'; for (const p of [[-9, -2, 4], [3, 0, 5], [10, -3, 3], [-2, -8, 3]]) { x.beginPath(); x.arc(p[0] * s, p[1] * s, p[2] * s, 0, Math.PI * 2); x.fill(); } }),
    stripe: (c, s) => miniCar(c, s, '#e0303d', (x, s) => { x.fillStyle = '#7a5230'; for (let k = -10; k < 6; k += 4) x.fillRect(-18 * s, k * s, 36 * s, 1.8 * s); }),
    dots: (c, s) => miniCar(c, s, '#1d63d8', (x, s) => { x.fillStyle = '#ffffff'; for (let yy = -9; yy < 5; yy += 4.5) for (let xx = -14 + (yy & 1) * 2; xx < 16; xx += 5) { x.beginPath(); x.arc(xx * s, yy * s, 1.3 * s, 0, Math.PI * 2); x.fill(); } }),
    foamcar: (c, s) => { miniCar(c, s, '#e0303d'); foamBalls(c, [[-12, -2, 4], [-6, -7, 4.5], [1, -9, 4], [7, -5, 4], [13, -1, 3.5], [-2, -1, 4.5], [5, 1, 3.5]], s); },
    drip: (c, s) => { miniCar(c, s, '#11a873', (x, s) => { x.fillStyle = 'rgba(255,255,255,0.8)'; for (const p of [[-10, -2], [-3, 0], [5, -2], [12, 0]]) { x.beginPath(); x.arc(p[0] * s, p[1] * s, 1.6 * s, 0, Math.PI * 2); x.fill(); } }); for (const xx of [-10, 0, 10]) drop(c, xx * s, 13 * s, s * 0.9); },
    mountain: (c, s) => { c.fillStyle = '#222'; c.beginPath(); c.arc(-8 * s, 9 * s, 3.4 * s, 0, Math.PI * 2); c.arc(9 * s, 9 * s, 3.4 * s, 0, Math.PI * 2); c.fill(); foamBalls(c, [[-12, 4, 5], [-5, 3, 6], [3, 3, 6], [11, 4, 5], [-8, -4, 6], [1, -6, 7], [9, -3, 5], [-2, -12, 5], [5, -12, 4]], s); },
    wetdog: (c, s) => {
      c.fillStyle = '#b97a43'; for (const sx of [-1, 1]) { c.beginPath(); c.ellipse(sx * 11 * s, 0, 4 * s, 8 * s, sx * 0.4, 0, Math.PI * 2); c.fill(); }
      c.fillStyle = '#f5dcae'; c.beginPath(); c.arc(0, 0, 10 * s, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#fff5e4'; c.beginPath(); c.ellipse(0, 4 * s, 6 * s, 4.5 * s, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#222'; for (const sx of [-1, 1]) { c.beginPath(); c.arc(sx * 4 * s, -2 * s, 1.5 * s, 0, Math.PI * 2); c.fill(); }
      c.beginPath(); c.ellipse(0, 2 * s, 2.2 * s, 1.6 * s, 0, 0, Math.PI * 2); c.fill();
      drop(c, -12 * s, -11 * s, s * 0.8); drop(c, 12 * s, -9 * s, s * 0.8); drop(c, 0, -15 * s, s * 0.7);
    },
    fluffdog: (c, s) => {
      c.fillStyle = '#f5dcae';
      for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5; c.beginPath(); c.arc(Math.cos(a) * 11 * s, Math.sin(a) * 10 * s, 5.5 * s, 0, Math.PI * 2); c.fill(); }
      c.fillStyle = '#b97a43'; for (const sx of [-1, 1]) { c.beginPath(); c.ellipse(sx * 13 * s, 2 * s, 5 * s, 8 * s, sx * 0.3, 0, Math.PI * 2); c.fill(); }
      c.fillStyle = '#f5dcae'; c.beginPath(); c.arc(0, 0, 10 * s, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#fff5e4'; c.beginPath(); c.ellipse(0, 4 * s, 6 * s, 4.5 * s, 0, 0, Math.PI * 2); c.fill();
      c.strokeStyle = '#222'; c.lineWidth = 1.6 * s; c.lineCap = 'round';
      for (const sx of [-1, 1]) { c.beginPath(); c.arc(sx * 4 * s, -1 * s, 2 * s, Math.PI * 1.15, Math.PI * 1.85); c.stroke(); }
      c.fillStyle = '#222'; c.beginPath(); c.ellipse(0, 2 * s, 2.2 * s, 1.6 * s, 0, 0, Math.PI * 2); c.fill();
    },
    towel: (c, s) => {
      c.save(); c.rotate(-0.3);
      c.fillStyle = '#ff8fb8'; G.world.roundRect(c, -14 * s, -7 * s, 28 * s, 14 * s, 6 * s); c.fill();
      c.fillStyle = '#ffffff'; for (const xx of [-8, 0, 8]) { c.beginPath(); c.moveTo((xx - 1.5) * s, -7 * s); c.lineTo((xx + 1.5) * s, -7 * s); c.lineTo((xx - 1) * s, 7 * s); c.lineTo((xx - 4) * s, 7 * s); c.fill(); }
      c.restore();
      c.strokeStyle = '#ffffff'; c.lineWidth = 1.6 * s; c.beginPath(); c.arc(0, 0, 15 * s, -2.6, -1.2); c.stroke();
      c.beginPath(); c.moveTo(4 * s, -15 * s); c.lineTo(6.5 * s, -11 * s); c.lineTo(1.5 * s, -12 * s); c.fillStyle = '#fff'; c.fill();
    },
    cape: (c, s) => {
      c.fillStyle = '#7cc8ff';
      c.beginPath(); c.moveTo(-6 * s, -9 * s); c.quadraticCurveTo(-14 * s, -16 * s, -20 * s, -12 * s); c.quadraticCurveTo(-16 * s, -6 * s, -20 * s, -2 * s); c.quadraticCurveTo(-12 * s, -4 * s, -6 * s, -5 * s); c.fill();
      c.translate(3 * s, 1 * s); miniCar(c, s * 0.85, '#ffc81f');
    },
    bolt: (c, s) => {
      c.fillStyle = '#ff7a2e'; G.world.roundRect(c, -13 * s, -5 * s, 26 * s, 10 * s, 4.5 * s); c.fill();
      c.fillStyle = '#d7dde3'; c.beginPath(); c.arc(0, 0, 3.4 * s, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#ffd23a'; for (const p of [[-12, -11], [12, -10], [0, -14]]) { c.save(); c.translate(p[0] * s, p[1] * s); c.rotate(0.7); c.fillRect(-2 * s, -2 * s, 4 * s, 4 * s); c.restore(); }
    },
    back: (c, s) => {
      c.save(); c.translate(4 * s, -2 * s); miniCar(c, s * 0.8, '#ffc81f'); c.restore();
      c.fillStyle = '#3f8cff'; c.beginPath(); c.moveTo(-16 * s, 10 * s); c.lineTo(-9 * s, 5 * s); c.lineTo(-9 * s, 8 * s); c.lineTo(8 * s, 8 * s); c.lineTo(8 * s, 12 * s); c.lineTo(-9 * s, 12 * s); c.lineTo(-9 * s, 15 * s); c.closePath(); c.fill();
    },
    floorfoam: (c, s) => {
      c.fillStyle = '#8a95a0'; c.fillRect(-17 * s, 7 * s, 34 * s, 4 * s);
      foamBalls(c, [[-12, 4, 4], [-6, 3, 5], [1, 4, 4], [7, 2, 5], [13, 4, 4], [-3, -3, 4], [4, -4, 3.5], [10, -3, 3]], s);
    }
  };
  U.drawIcon = function (ctx, id, x, y, r, got) {
    ctx.save(); ctx.translate(x, y);
    if (!got) {
      ctx.fillStyle = 'rgba(255,255,255,0.28)'; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = Math.max(1.5, r * 0.08); ctx.setLineDash([r * 0.25, r * 0.2]);
      ctx.beginPath(); ctx.arc(0, 0, r * 0.88, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      ctx.restore(); return;
    }
    ctx.fillStyle = 'rgba(0,0,0,0.16)'; ctx.beginPath(); ctx.arc(r * 0.06, r * 0.12, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#ffd23a'; ctx.lineWidth = r * 0.1; ctx.beginPath(); ctx.arc(0, 0, r * 0.9, 0, Math.PI * 2); ctx.stroke();
    ICON[id] && ICON[id](ctx, r / 20);
    ctx.restore();
  };

  // ---- シール帳 (画面上) と、もらったシールが飛んでいく動き ----
  U.flying = [];
  U.barLayout = function () {
    const n = U.STICKERS.length;
    const r = Math.max(12, Math.min(m() * 0.03, (G.W - 200) / (n * 2.45) ));
    const gap = r * 2.45, y = r * 1.7 + 6, x0 = G.W / 2 - gap * (n - 1) / 2;
    return { r: r, gap: gap, y: y, x0: x0 };
  };
  U.slotPos = function (id) { const L = U.barLayout(), i = U.STICKERS.indexOf(id); return { x: L.x0 + i * L.gap, y: L.y, r: L.r }; };
  U.award = function (ids, sx, sy) {
    ids.forEach((id, i) => U.flying.push({ id: id, x0: sx + (i - (ids.length - 1) / 2) * 40, y0: sy, t: -i * 0.55, isNew: !U.store.got[id] }));
  };
  U.update = function (dt) {
    for (let i = U.flying.length - 1; i >= 0; i--) {
      const f = U.flying[i];
      const before = f.t;
      f.t += dt;
      if (before < 0 && f.t >= 0) G.audio.sparkle();
      if (f.t >= 1.3) {
        U.store.got[f.id] = (U.store.got[f.id] || 0) + 1;
        U.save();
        G.audio.sticker();
        const p = U.slotPos(f.id);
        U.pops.push({ id: f.id, t: 0, isNew: f.isNew, x: p.x, y: p.y });
        U.flying.splice(i, 1);
      }
    }
    for (let i = U.pops.length - 1; i >= 0; i--) { U.pops[i].t += dt; if (U.pops[i].t > 1.2) U.pops.splice(i, 1); }
  };
  U.pops = [];
  // シール帳は変わったときだけ描き直す (毎フレームは画像を 1 枚貼るだけ)
  let barCv = null, barKey = '';
  function barCache(L) {
    const key = [G.W, G.H, G.rs, U.STICKERS.map(id => U.store.got[id] ? 1 : 0).join(''), U.pops.map(p => p.id).join(',')].join('|');
    if (key === barKey && barCv) return barCv;
    barKey = key;
    const rs = G.rs, w = L.gap * (U.STICKERS.length - 1) + L.r * 3 + 8, h = L.r * 2.7 + 10;
    if (!barCv) barCv = G.mkCanvas(1, 1);
    barCv.width = Math.ceil(w * rs); barCv.height = Math.ceil(h * rs);
    const x = barCv.getContext('2d');
    x.setTransform(rs, 0, 0, rs, (-(L.x0 - L.r * 1.5) + 4) * rs, (-(L.y - L.r * 1.35) + 5) * rs);
    x.fillStyle = 'rgba(20,60,110,0.22)';
    G.world.roundRect(x, L.x0 - L.r * 1.5, L.y - L.r * 1.35, L.gap * (U.STICKERS.length - 1) + L.r * 3, L.r * 2.7, L.r * 1.35); x.fill();
    for (let i = 0; i < U.STICKERS.length; i++) {
      const id = U.STICKERS[i];
      if (U.pops.some(p => p.id === id)) continue; // はねているシールは別に描く
      U.drawIcon(x, id, L.x0 + i * L.gap, L.y, L.r, !!U.store.got[id]);
    }
    barCv._x = L.x0 - L.r * 1.5 - 4; barCv._y = L.y - L.r * 1.35 - 5; barCv._w = w; barCv._h = h;
    return barCv;
  }
  U.drawBar = function (ctx, a, t) {
    if (a < 0.02 && !U.flying.length) return;
    const L = U.barLayout();
    ctx.globalAlpha = a;
    const cv = barCache(L);
    ctx.drawImage(cv, cv._x, cv._y, cv._w, cv._h);
    for (const pop of U.pops) {
      const i = U.STICKERS.indexOf(pop.id);
      const r = L.r * (1 + 0.5 * Math.sin(Math.min(1, pop.t / 0.5) * Math.PI) * (pop.isNew ? 1.3 : 0.6));
      U.drawIcon(ctx, pop.id, L.x0 + i * L.gap, L.y, r, true);
    }
    ctx.globalAlpha = 1;
    // 飛んでいくシール
    for (const f of U.flying) {
      if (f.t < 0) continue;
      const p = U.slotPos(f.id), u = G.smooth(0.35, 1.3, f.t);
      const grow = f.t < 0.35 ? G.smooth(0, 0.35, f.t) : 1;
      const x = G.lerp(f.x0, p.x, u), y = G.lerp(f.y0, p.y, u) - Math.sin(u * Math.PI) * 80;
      const r = G.lerp(m() * 0.07, p.r, u) * grow;
      if (f.isNew) {
        ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.6;
        ctx.drawImage(G.spr.glow, x - r * 2.2, y - r * 2.2, r * 4.4, r * 4.4); ctx.restore();
      }
      U.drawIcon(ctx, f.id, x, y, r, true);
    }
  };
})();
