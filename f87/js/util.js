'use strict';
// f87 段ボール圧縮機 — 共通ユーティリティ
(function () {
  const F = (window.F87 = window.F87 || {});

  // 再現性のある乱数 (mulberry32)
  F.rng = function (seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  F.rr = (r, a, b) => a + (b - a) * r();
  F.ri = (r, a, b) => Math.floor(a + (b - a + 1) * r());
  F.pick = (r, arr) => arr[Math.floor(r() * arr.length)];

  F.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  F.lerp = (a, b, t) => a + (b - a) * t;
  F.smooth = (t) => {
    t = F.clamp(t, 0, 1);
    return t * t * (3 - 2 * t);
  };
  F.easeOut = (t) => 1 - (1 - t) * (1 - t);
  F.easeIn = (t) => t * t;
  F.easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
  F.easeOutBack = (t) => {
    const c1 = 1.70158,
      c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  };

  // 色: [r,g,b] を k 倍 (明暗) して CSS 文字列へ
  F.col = function (c, k, a) {
    k = k === undefined ? 1 : k;
    const r = F.clamp(Math.round(c[0] * k), 0, 255);
    const g = F.clamp(Math.round(c[1] * k), 0, 255);
    const b = F.clamp(Math.round(c[2] * k), 0, 255);
    return a === undefined ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${a})`;
  };
  F.mix = (c1, c2, t) => [
    c1[0] + (c2[0] - c1[0]) * t,
    c1[1] + (c2[1] - c1[1]) * t,
    c1[2] + (c2[2] - c1[2]) * t,
  ];

  F.canvas = function (w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w));
    c.height = Math.max(1, Math.ceil(h));
    return c;
  };

  F.poly = function (ctx, pts) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
  };

  F.roundRect = function (ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  };

  // 紙の繊維っぽい細かい斑点
  F.speckle = function (ctx, r, x, y, w, h, n, alpha) {
    for (let i = 0; i < n; i++) {
      const dark = r() < 0.6;
      ctx.fillStyle = dark ? `rgba(60,35,10,${alpha * r()})` : `rgba(255,240,215,${alpha * r()})`;
      const s = 0.15 + r() * 0.5;
      ctx.fillRect(x + r() * w, y + r() * h, s * (1 + r() * 2), s);
    }
  };

  // ソフトな影スプライト（汎用）
  F.makeSoftRect = function () {
    const c = F.canvas(64, 64);
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(32, 32, 4, 32, 32, 32);
    grd.addColorStop(0, 'rgba(0,0,0,1)');
    grd.addColorStop(0.55, 'rgba(0,0,0,0.75)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    return c;
  };
  F.makeGlow = function (rgb) {
    const c = F.canvas(64, 64);
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, `rgba(${rgb},1)`);
    grd.addColorStop(0.35, `rgba(${rgb},0.45)`);
    grd.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    return c;
  };
})();
