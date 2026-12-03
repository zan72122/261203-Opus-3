'use strict';
// 共通ユーティリティ（乱数・ノイズ・スプライン・色）
(function () {
  const U = {};
  window.F85 = { U };

  U.clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  U.lerp = (a, b, t) => a + (b - a) * t;
  U.smooth = (a, b, x) => {
    let t = (x - a) / (b - a);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return t * t * (3 - 2 * t);
  };
  U.ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  // mulberry32
  U.rng = function (seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  // 色
  U.hex = function (h) {
    const n = parseInt(h.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  U.mixc = function (a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  };
  U.css = function (c, a) {
    const r = c[0] | 0, g = c[1] | 0, b = c[2] | 0;
    return a === undefined ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${a.toFixed(3)})`;
  };

  // 値ノイズ（タイル可能）
  U.makeNoise = function (seed, period) {
    const r = U.rng(seed);
    const N = period || 256;
    const g = new Float32Array(N * N);
    for (let i = 0; i < g.length; i++) g[i] = r();
    return function (x, y) {
      const xi = Math.floor(x), yi = Math.floor(y);
      const fx = x - xi, fy = y - yi;
      const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
      const x0 = ((xi % N) + N) % N, y0 = ((yi % N) + N) % N;
      const x1 = (x0 + 1) % N, y1 = (y0 + 1) % N;
      const a = g[y0 * N + x0], b = g[y0 * N + x1], c = g[y1 * N + x0], d = g[y1 * N + x1];
      return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
    };
  };

  // Catmull-Rom（セントリペタル）→ 弧長で等間隔に再サンプル
  U.spline = function (pts, step) {
    const dense = [];
    const P = [pts[0]].concat(pts, [pts[pts.length - 1]]);
    for (let i = 1; i < P.length - 2; i++) {
      const p0 = P[i - 1], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2];
      const d = (a, b) => Math.pow(Math.hypot(b[0] - a[0], b[1] - a[1]) + 1e-6, 0.5);
      const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
      const segs = 24;
      for (let j = 0; j < segs; j++) {
        const t = t1 + ((t2 - t1) * j) / segs;
        const pt = [0, 0];
        for (let k = 0; k < 2; k++) {
          const A1 = ((t1 - t) / (t1 - t0)) * p0[k] + ((t - t0) / (t1 - t0)) * p1[k];
          const A2 = ((t2 - t) / (t2 - t1)) * p1[k] + ((t - t1) / (t2 - t1)) * p2[k];
          const A3 = ((t3 - t) / (t3 - t2)) * p2[k] + ((t - t2) / (t3 - t2)) * p3[k];
          const B1 = ((t2 - t) / (t2 - t0)) * A1 + ((t - t0) / (t2 - t0)) * A2;
          const B2 = ((t3 - t) / (t3 - t1)) * A2 + ((t - t1) / (t3 - t1)) * A3;
          pt[k] = ((t2 - t) / (t2 - t1)) * B1 + ((t - t1) / (t2 - t1)) * B2;
        }
        dense.push(pt);
      }
    }
    dense.push(pts[pts.length - 1].slice());
    // 弧長
    const cum = [0];
    for (let i = 1; i < dense.length; i++) {
      cum.push(cum[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]));
    }
    const L = cum[cum.length - 1];
    const n = Math.max(2, Math.round(L / step) + 1);
    const x = new Float32Array(n), y = new Float32Array(n);
    let j = 0;
    for (let i = 0; i < n; i++) {
      const s = (L * i) / (n - 1);
      while (j < cum.length - 2 && cum[j + 1] < s) j++;
      const t = (s - cum[j]) / Math.max(1e-6, cum[j + 1] - cum[j]);
      x[i] = dense[j][0] + (dense[j + 1][0] - dense[j][0]) * t;
      y[i] = dense[j][1] + (dense[j + 1][1] - dense[j][1]) * t;
    }
    return U.makePath(x, y);
  };

  U.makePath = function (x, y) {
    const n = x.length;
    const p = { x, y, n, s: new Float32Array(n), tx: new Float32Array(n), ty: new Float32Array(n),
      nx: new Float32Array(n), ny: new Float32Array(n), k: new Float32Array(n) };
    U.frames(p);
    return p;
  };

  // 接線・法線・曲率・累積弧長を更新
  U.frames = function (p) {
    const { x, y, n } = p;
    p.s[0] = 0;
    for (let i = 1; i < n; i++) p.s[i] = p.s[i - 1] + Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]);
    for (let i = 0; i < n; i++) {
      const a = i > 0 ? i - 1 : 0, b = i < n - 1 ? i + 1 : n - 1;
      let dx = x[b] - x[a], dy = y[b] - y[a];
      const l = Math.hypot(dx, dy) || 1;
      dx /= l; dy /= l;
      p.tx[i] = dx; p.ty[i] = dy; p.nx[i] = -dy; p.ny[i] = dx;
    }
    for (let i = 0; i < n; i++) {
      const a = i > 1 ? i - 2 : 0, b = i < n - 2 ? i + 2 : n - 1;
      const cr = p.tx[a] * p.ty[b] - p.ty[a] * p.tx[b];
      const ds = p.s[b] - p.s[a] || 1;
      p.k[i] = cr / ds;
    }
  };

  // 弧長 s における位置（index ヒント付き二分探索）
  U.at = function (p, s, out) {
    const n = p.n;
    if (s <= 0) { out.x = p.x[0]; out.y = p.y[0]; out.i = 0; out.tx = p.tx[0]; out.ty = p.ty[0]; return out; }
    if (s >= p.s[n - 1]) { out.x = p.x[n - 1]; out.y = p.y[n - 1]; out.i = n - 1; out.tx = p.tx[n - 1]; out.ty = p.ty[n - 1]; return out; }
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (p.s[m] <= s) lo = m; else hi = m; }
    const t = (s - p.s[lo]) / Math.max(1e-6, p.s[hi] - p.s[lo]);
    out.x = p.x[lo] + (p.x[hi] - p.x[lo]) * t;
    out.y = p.y[lo] + (p.y[hi] - p.y[lo]) * t;
    out.tx = p.tx[lo]; out.ty = p.ty[lo]; out.i = lo;
    return out;
  };

  U.canvas = function (w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  };

  // 縮小ミップ（半分ずつ縮めてにじみを抑える）
  U.half = function (src) {
    const c = U.canvas(src.width / 2, src.height / 2);
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, c.width, c.height);
    return c;
  };
})();
