'use strict';
// 大型洗車機 — 共通: 名前空間・設定・ユーティリティ・キャンバス管理
(function () {
  const G = window.G = {};

  // ---- ワールド設定 (単位: デザイン単位。地面 y=560、車長 ≈ 520) ----
  const E = 620;            // 洗車トンネル入口 x
  const TL = 1500;          // トンネル長
  G.CFG = {
    GROUND: 560,
    CAR_START: 0,
    E: E,
    X: E + TL,              // 出口 x
    FINAL_X: E + TL + 560,  // 余韻で停車する位置 (車中心)
    APPROACH_SPEED: 44,
    BOOST_SPEED: 150,
    CONVEYOR: 62,
    CAR_PX: 2.4             // 車テクスチャの解像度 (px / 単位)
  };
  // 各ステーション (x 座標)
  G.ST = {
    pre: E + 170,     // 予備すすぎ (水)
    foam: E + 370,    // 真っ白な泡
    brushA: E + 610,  // サイドブラシ A
    top: E + 830,     // トップブラシ
    brushB: E + 1040, // サイドブラシ B
    wheel: E + 1132,  // ホイールブラシ (タイヤの高さ)
    rinse: E + 1215,  // すすぎ
    dry: E + 1375     // ドライヤー
  };

  // ---- ユーティリティ ----
  G.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  G.lerp = (a, b, t) => a + (b - a) * t;
  G.rand = (a, b) => a + Math.random() * (b - a);
  G.irand = (a, b) => Math.floor(a + Math.random() * (b - a + 1));
  G.smooth = (e0, e1, x) => { const t = G.clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
  G.damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
  G.mkCanvas = function (w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
    return c;
  };
  // 疑似乱数 (再現可能なテクスチャ用)
  G.rng = function (seed) {
    let s = seed >>> 0 || 1;
    return function () { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; };
  };
  G.hsl = (h, s, l, a) => a === undefined ? `hsl(${h},${s}%,${l}%)` : `hsla(${h},${s}%,${l}%,${a})`;

  // ---- キャンバス / 解像度 ----
  const canvas = document.getElementById('c');
  G.canvas = canvas;
  G.ctx = canvas.getContext('2d', { alpha: false });
  G.qualityScale = 1;        // 重いと自動で下げる
  G.lowFx = false;           // パーティクル削減モード
  G.MAX_PIX = 3.0e6;         // キャンバス総ピクセル上限 (iPad Pro 12.9" 全面で約 1.46x)
  G.resizeHooks = [];

  G.resize = function () {
    const W = Math.max(320, window.innerWidth);
    const H = Math.max(240, window.innerHeight);
    G.W = W; G.H = H;
    const dpr = window.devicePixelRatio || 1;
    let rs = Math.min(dpr, 2) * G.qualityScale;
    if (W * H * rs * rs > G.MAX_PIX * G.qualityScale) rs = Math.sqrt(G.MAX_PIX * G.qualityScale / (W * H));
    rs = Math.max(0.6, rs);
    G.rs = rs;
    canvas.width = Math.round(W * rs);
    canvas.height = Math.round(H * rs);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    // 横長は 1024x700 が入るように、縦長は車が画面幅の 6 割ほどになるように
    G.scale = Math.max(Math.min(W / 1024, H / 700), Math.min(W / 700, H / 1100));
    G.pxPerUnit = rs * G.scale * 1.1; // 最大ズーム込みのスプライト解像度
    for (const f of G.resizeHooks) f();
  };

  // ---- 簡易パフォーマンス監視 (重ければ解像度を段階的に下げる) ----
  G.perf = { acc: 0, n: 0, avg: 16.7, worst: 0, hist: [], adaptive: true, downgrades: 0, cap30: 0 };
  G.perfSample = function (ms) {
    const p = G.perf;
    p.acc += ms; p.n++;
    if (ms > p.worst) p.worst = ms;
    if (ms > 31 && ms < 36) p.cap30++; // 低電力モードなどで 30fps に固定されているときの間隔
    if (p.n >= 90) {
      p.avg = p.acc / p.n;
      p.hist.push(+p.avg.toFixed(2));
      if (p.hist.length > 40) p.hist.shift();
      const capped = p.cap30 > p.n * 0.8; // ほぼ全部が 33ms なら端末側の上限なので画質は下げない
      p.acc = 0; p.n = 0; p.cap30 = 0;
      if (p.adaptive && !capped && p.avg > 21 && G.qualityScale > 0.62) {
        G.qualityScale *= 0.85;
        p.downgrades++;
        if (G.qualityScale < 0.8) G.lowFx = true;
        G.resize();
      }
    }
  };

  // ---- 共通の汎用スプライト ----
  G.spr = {};
  G.makeGlow = function (r, stops) {
    const c = G.mkCanvas(r * 2, r * 2), x = c.getContext('2d');
    const g = x.createRadialGradient(r, r, 0, r, r, r);
    for (const s of stops) g.addColorStop(s[0], s[1]);
    x.fillStyle = g; x.fillRect(0, 0, r * 2, r * 2);
    return c;
  };
})();
