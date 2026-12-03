/* f81 松ぼっくりの開閉 — 共通ヘルパ（メインスレッドとワーカーの両方で使う） */
(function (root) {
  'use strict';
  const F = root.F81 || (root.F81 = {});
  const U = (F.U = {});

  U.clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  U.lerp = (a, b, t) => a + (b - a) * t;
  U.smooth = (a, b, x) => {
    let t = (x - a) / (b - a);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return t * t * (3 - 2 * t);
  };
  U.easeInOut = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t));

  // 再現性のある乱数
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

  // 周期的な値ノイズ（タイル可能）。cw, ch は格子の数（横・縦で別にでき、繊維状の模様に使う）
  U.noiseTex = function (size, seed, layers) {
    const out = new Float32Array(size * size);
    const rnd = U.rng(seed);
    let total = 0;
    for (const L of layers) {
      const cw = L[0], ch = L[1], amp = L[2];
      total += amp;
      const g = new Float32Array(cw * ch);
      for (let i = 0; i < g.length; i++) g[i] = rnd();
      for (let y = 0; y < size; y++) {
        const fy = (y / size) * ch;
        const iy = Math.floor(fy);
        let ty = fy - iy;
        ty = ty * ty * (3 - 2 * ty);
        const y0 = iy % ch, y1 = (iy + 1) % ch;
        for (let x = 0; x < size; x++) {
          const fx = (x / size) * cw;
          const ix = Math.floor(fx);
          let tx = fx - ix;
          tx = tx * tx * (3 - 2 * tx);
          const x0 = ix % cw, x1 = (ix + 1) % cw;
          const a = g[y0 * cw + x0], b = g[y0 * cw + x1], c = g[y1 * cw + x0], d = g[y1 * cw + x1];
          out[y * size + x] += amp * ((a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty);
        }
      }
    }
    for (let i = 0; i < out.length; i++) out[i] /= total;
    return out;
  };

  // 双線形サンプル（size は 2 のべき乗）
  U.sample = function (tex, size, x, y) {
    const m = size - 1;
    const fx = x - Math.floor(x / size) * size;
    const fy = y - Math.floor(y / size) * size;
    const ix = fx | 0, iy = fy | 0;
    const tx = fx - ix, ty = fy - iy;
    const x1 = (ix + 1) & m, y1 = (iy + 1) & m;
    const r0 = iy * size, r1 = y1 * size;
    const a = tex[r0 + ix], b = tex[r0 + x1], c = tex[r1 + ix], d = tex[r1 + x1];
    return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
  };

  // sRGB <-> linear
  U.toLin = (c) => {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  U.hexLin = function (hex) {
    const n = parseInt(hex.slice(1), 16);
    return [U.toLin((n >> 16) & 255), U.toLin((n >> 8) & 255), U.toLin(n & 255)];
  };

  // 線形 → sRGB 8bit のトーンマップ表（やわらかい肩）
  U.makeToneLUT = function (n, maxIn) {
    const lut = new Uint8ClampedArray(n);
    for (let i = 0; i < n; i++) {
      let x = (i / (n - 1)) * maxIn;
      // 肩のあるカーブ（1 付近でゆるやかに飽和）
      x = x / (1 + x * 0.18);
      x = x * 1.18;
      const s = x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
      lut[i] = Math.round(U.clamp(s, 0, 1) * 255);
    }
    return lut;
  };
})(typeof self !== 'undefined' ? self : this);
