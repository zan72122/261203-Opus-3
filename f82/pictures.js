// f82 カードスタント — 絵柄（すべて手続き的に定義。画像ファイルは使わない）
// 座標系: x は横（中央0、左右 ±A/2）、y は縦（上 -0.5 〜 下 +0.5）。単位はスタンドの高さ。
// 各関数は (x, y, t, A) → パレット番号 を返す。t は秒（アニメーション用）。
(function () {
  'use strict';

  // カードの色（実際のカードスタントで使われる、つや消し印刷の色味）
  const PALETTE = [
    [246, 243, 234], // 0 しろ
    [32, 33, 44],    // 1 くろ
    [220, 38, 44],   // 2 あか
    [252, 204, 22],  // 3 きいろ
    [30, 92, 198],   // 4 あお
    [100, 186, 238], // 5 みずいろ
    [36, 150, 70],   // 6 みどり
    [247, 126, 26],  // 7 オレンジ
    [244, 130, 178], // 8 ピンク
    [130, 80, 42],   // 9 ちゃいろ
    [160, 214, 64],  // 10 きみどり
    [126, 74, 188],  // 11 むらさき
    [20, 34, 88],    // 12 こん
  ];
  const WH = 0, BK = 1, RD = 2, YL = 3, BL = 4, SK = 5, GR = 6, OR = 7, PK = 8, BR = 9, LM = 10, PU = 11, NV = 12;

  function hash(a, b) {
    let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  function circ(x, y, cx, cy, r) { const dx = x - cx, dy = y - cy; return dx * dx + dy * dy <= r * r; }
  function ell(x, y, cx, cy, rx, ry) { const dx = (x - cx) / rx, dy = (y - cy) / ry; return dx * dx + dy * dy <= 1; }
  function tri(px, py, ax, ay, bx, by, cx, cy) {
    const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
    const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
    const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
    const neg = d1 < 0 || d2 < 0 || d3 < 0, pos = d1 > 0 || d2 > 0 || d3 > 0;
    return !(neg && pos);
  }
  function seg(px, py, ax, ay, bx, by) {
    const vx = bx - ax, vy = by - ay;
    let t = ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = px - ax - vx * t, dy = py - ay - vy * t;
    return Math.sqrt(dx * dx + dy * dy);
  }
  function cloud(x, y, cx, cy, s) {
    if (y > cy + 0.085 * s) return false;
    return circ(x, y, cx - 0.14 * s, cy + 0.01 * s, 0.095 * s) ||
      circ(x, y, cx - 0.01 * s, cy - 0.05 * s, 0.13 * s) ||
      circ(x, y, cx + 0.14 * s, cy + 0.0 * s, 0.10 * s) ||
      (Math.abs(x - cx) < 0.21 * s && y > cy - 0.01 * s);
  }
  function sparkle(x, y, sx, sy, s) {
    const dx = Math.abs(x - sx), dy = Math.abs(y - sy);
    return (dx < 0.013 && dy < s) || (dy < 0.013 && dx < s);
  }

  // 1. にこにこ たいよう
  function sun(x, y, t, A) {
    const sx = 0, sy = -0.07;
    const dx = x - sx, dy = y - sy, r = Math.sqrt(dx * dx + dy * dy);
    if (r < 0.265) {
      if (ell(x, y, -0.095, -0.13, 0.037, 0.06)) return BK;
      const wink = (t % 5) > 4.55;
      if (wink) { if (Math.abs(y + 0.12) < 0.016 && Math.abs(x - 0.095) < 0.052) return BK; }
      else if (ell(x, y, 0.095, -0.13, 0.037, 0.06)) return BK;
      if (circ(x, y, -0.172, -0.02, 0.046) || circ(x, y, 0.172, -0.02, 0.046)) return PK;
      if (y > -0.02 && circ(x, y, 0, -0.055, 0.17)) { if (circ(x, y, 0, 0.115, 0.07)) return RD; return BK; }
      return YL;
    }
    const h1 = 0.285 + 0.05 * Math.cos(x * 2.2 + 0.4);
    const h2 = 0.37 + 0.045 * Math.cos(x * 3.1 - 1.0);
    if (y > h2) return GR;
    if (y > h1) return LM;
    if (r < 0.445 && r > 0.3) {
      // 光線は 1.1 秒ごとに「交互」に入れ替わる（カードスタントでよく使われる点滅）
      let a = Math.atan2(dy, dx) / (2 * Math.PI) + (Math.floor(t / 1.1) & 1) * (0.5 / 12);
      a *= 12; a -= Math.floor(a);
      const halfw = 0.26 * (1 - (r - 0.3) / 0.145) + 0.05;
      if (Math.abs(a - 0.5) < halfw) return OR;
    }
    if (cloud(x, y, -A * 0.33, -0.2, 1.15) || cloud(x, y, A * 0.32, -0.27, 0.95)) return WH;
    return SK;
  }

  // 2. にじ
  const RB_SPARK = [[-0.95, -0.3, 0], [-0.55, -0.4, 1.3], [0.6, -0.38, 2.1], [0.98, -0.25, 0.7], [0.0, 0.08, 1.7], [-1.2, 0.05, 2.6], [1.22, 0.02, 0.3]];
  function rainbow(x, y, t, A) {
    // 縦長の画面でもはみ出さないよう、虹の大きさを横幅に合わせる
    const R0 = Math.min(1.0, A * 0.4), bw = 0.083 * R0, cy = R0 - 0.38;
    if (cloud(x, y, -0.74 * R0, 0.37, 1.3 * R0) || cloud(x, y, 0.74 * R0, 0.37, 1.3 * R0)) return WH;
    const r = Math.sqrt(x * x + (y - cy) * (y - cy));
    if (r <= R0 && r > R0 - bw * 6) {
      const k = Math.min(5, Math.floor((R0 - r) / bw));
      return [RD, OR, YL, GR, BL, PU][k];
    }
    for (let i = 0; i < RB_SPARK.length; i++) {
      const s = RB_SPARK[i];
      if (Math.sin(t * 2.4 + s[2] * 2.0) > -0.2 && sparkle(x, y, s[0] * A / 2.85, s[1], 0.045)) return WH;
    }
    return SK;
  }

  // 3. くじら
  function whale(x, y, t, A) {
    const sp = 0.7 + 0.3 * Math.sin(t * 2.6);
    const spx = 0.25, spy = -0.09;
    const top = spy - 0.2 * sp;
    if (y < spy && y > top && Math.abs(x - spx) < 0.02 + (spy - y) * 0.12) return WH;
    if (circ(x, y, spx - 0.1, top + 0.03, 0.05 + 0.02 * sp) || circ(x, y, spx + 0.1, top + 0.03, 0.05 + 0.02 * sp) || circ(x, y, spx, top - 0.01, 0.06 + 0.02 * sp)) return WH;
    if (ell(x, y, 0.0, 0.16, 0.5, 0.27)) {
      if (circ(x, y, 0.3, 0.08, 0.042)) { if (circ(x, y, 0.312, 0.07, 0.014)) return WH; return BK; }
      if (circ(x, y, 0.37, 0.19, 0.036)) return PK;
      if (ell(x, y, 0.1, 0.34, 0.42, 0.13)) return WH;
      return NV;
    }
    if (tri(x, y, -0.4, 0.06, -0.42, 0.28, -0.7, 0.03)) return NV;
    if (tri(x, y, -0.66, 0.08, -0.94, -0.12, -0.76, -0.19)) return NV;
    if (tri(x, y, -0.66, 0.08, -0.55, -0.21, -0.74, -0.19)) return NV;
    const seaY = 0.0 + 0.022 * Math.sin(x * 8 - t * 2.4);
    if (y > seaY) {
      if (y < seaY + 0.035) return WH;
      const y2 = 0.3 + 0.02 * Math.sin(x * 6 + t * 1.8 + 1.0);
      if (Math.abs(y - y2) < 0.014 && Math.abs(x) > 0.55) return SK;
      return BL;
    }
    if (circ(x, y, -A * 0.36, -0.28, 0.11)) return YL;
    if (cloud(x, y, A * 0.34, -0.3, 0.8)) return WH;
    return SK;
  }

  // 4. ねこ
  function cat(x, y, t, A) {
    const blink = (t % 4.0) > 3.7;
    const earL = tri(x, y, -0.41, -0.05, -0.33, -0.47, -0.1, -0.22);
    const earR = tri(x, y, 0.41, -0.05, 0.33, -0.47, 0.1, -0.22);
    if (earL || earR) {
      if (tri(x, y, -0.35, -0.11, -0.32, -0.37, -0.17, -0.21) || tri(x, y, 0.35, -0.11, 0.32, -0.37, 0.17, -0.21)) return PK;
      return OR;
    }
    for (let s = -1; s <= 1; s += 2) {
      if (seg(x, y, s * 0.22, 0.17, s * 0.64, 0.1) < 0.014) return BK;
      if (seg(x, y, s * 0.22, 0.205, s * 0.66, 0.215) < 0.014) return BK;
      if (seg(x, y, s * 0.22, 0.24, s * 0.62, 0.32) < 0.014) return BK;
    }
    if (ell(x, y, 0, 0.08, 0.44, 0.34)) {
      for (let s = -1; s <= 1; s += 2) {
        if (blink) { if (Math.abs(y - 0.04) < 0.016 && Math.abs(x - s * 0.16) < 0.07) return BK; }
        else if (ell(x, y, s * 0.16, 0.03, 0.066, 0.088)) { if (circ(x, y, s * 0.16 + 0.024, 0.0, 0.026)) return WH; return BK; }
      }
      if (tri(x, y, -0.048, 0.115, 0.048, 0.115, 0, 0.165)) return PK;
      if (y > 0.17 && Math.abs(Math.sqrt((x + 0.045) * (x + 0.045) + (y - 0.165) * (y - 0.165)) - 0.045) < 0.014) return BK;
      if (y > 0.17 && Math.abs(Math.sqrt((x - 0.045) * (x - 0.045) + (y - 0.165) * (y - 0.165)) - 0.045) < 0.014) return BK;
      if (y > -0.25 && y < -0.13 + 0 && y < -0.11 - Math.abs(x) * 0.9 && (Math.abs(x) < 0.02 || Math.abs(Math.abs(x) - 0.08) < 0.02)) return BR;
      if (circ(x, y, -0.28, 0.16, 0.05) || circ(x, y, 0.28, 0.16, 0.05)) return PK;
      return OR;
    }
    // 背景の水玉
    const gs = 0.2;
    const gx = Math.floor(x / gs), gy = Math.floor(y / gs + 0.5 * (gx & 1));
    const ox = (gx + 0.5) * gs, oy = (gy + 0.5 - 0.5 * (gx & 1)) * gs;
    if (circ(x, y, ox, oy, 0.035)) return WH;
    return SK;
  }

  // 5. ロケット
  function rocket(x, y, t, A) {
    const dx = 0.82, dy = -0.57; // 右上向き
    const rx = x - 0.08, ry = y - 0.04;
    const u = rx * dx + ry * dy, v = -rx * dy + ry * dx, av = Math.abs(v);
    // 機体
    if (u > -0.27 && u < 0.2 && av < 0.11) {
      const wd = Math.sqrt((u - 0.05) * (u - 0.05) + v * v);
      if (wd < 0.05) return SK;
      if (wd < 0.072) return BL;
      if (u > -0.2 && u < -0.15) return RD;
      return WH;
    }
    if (u >= 0.2 && u < 0.42 && av < 0.11 * (0.42 - u) / 0.22) return RD;
    if (u > -0.33 && u < -0.1 && av >= 0.11 && av < 0.11 + (-0.1 - u) * 0.75) return RD;
    // 炎（ゆらゆら）
    const fl = 0.04 * Math.sin(t * 9) + 0.03 * Math.sin(t * 5.3);
    const fu0 = -0.56 - fl;
    if (u < -0.27 && u > fu0 && av < 0.095 * (u - fu0) / (-0.27 - fu0)) {
      if (av < 0.05 * (u - fu0) / (-0.27 - fu0) && u > fu0 + 0.06) return YL;
      return OR;
    }
    // 惑星
    const px = -A * 0.33, py = -0.2;
    const ringIn = ell(x, y, px, py, 0.2, 0.045), ringOut = ell(x, y, px, py, 0.25, 0.065);
    if (ringOut && !ringIn && (y > py || !circ(x, y, px, py, 0.12))) return YL;
    if (circ(x, y, px, py, 0.12)) return OR;
    // 月
    if (circ(x, y, A * 0.34, 0.24, 0.11) && !circ(x, y, A * 0.34 + 0.055, 0.21, 0.1)) return YL;
    // 流れる星
    const sx = x + 0.82 * t * 0.22, sy = y - 0.57 * t * 0.22;
    const gs = 0.13;
    const gx = Math.floor(sx / gs), gy = Math.floor(sy / gs);
    const hx = hash(gx, gy), hy = hash(gy + 77, gx - 31);
    const cxs = (gx + 0.2 + 0.6 * hx) * gs, cys = (gy + 0.2 + 0.6 * hy) * gs;
    if (hash(gx * 3 + 1, gy * 7 + 2) < 0.6 && circ(sx, sy, cxs, cys, 0.02)) return hx > 0.5 ? WH : YL;
    return NV;
  }

  // 6. チューリップばたけ と ちょうちょ
  const TU_COL = [RD, YL, PK, OR, PU];
  function flowers(x, y, t, A) {
    // ちょうちょ
    const bx = Math.sin(t * 0.45) * A * 0.36, by = -0.33 + 0.05 * Math.sin(t * 1.9);
    const flap = Math.abs(Math.sin(t * 5.0));
    if (Math.abs(x - bx) < 0.016 && Math.abs(y - by) < 0.05) return BK;
    const ww = 0.025 + 0.065 * flap;
    if (ell(x, y, bx - ww - 0.01, by - 0.025, ww, 0.06) || ell(x, y, bx + ww + 0.01, by - 0.025, ww, 0.06)) return PU;
    if (ell(x, y, bx - ww * 0.8 - 0.01, by + 0.04, ww * 0.8, 0.04) || ell(x, y, bx + ww * 0.8 + 0.01, by + 0.04, ww * 0.8, 0.04)) return YL;
    const n = 5, sp = A * 0.18;
    for (let k = 0; k < n; k++) {
      const fx = (k - (n - 1) / 2) * sp, fy = -0.05 + (k & 1) * 0.07;
      const c = TU_COL[k];
      if (circ(x, y, fx, fy, 0.11) && y > fy - 0.03) return c;
      for (let m = -1; m <= 1; m++) {
        if (tri(x, y, fx + m * 0.072 - 0.05, fy - 0.02, fx + m * 0.072 + 0.05, fy - 0.02, fx + m * 0.08, fy - 0.17 + Math.abs(m) * 0.02)) return c;
      }
      if (Math.abs(x - fx) < 0.016 && y > fy && y < 0.5) return GR;
      if (tri(x, y, fx, 0.4, fx - 0.15, 0.17, fx - 0.03, 0.26) || tri(x, y, fx, 0.38, fx + 0.14, 0.2, fx + 0.03, 0.28)) return GR;
    }
    const gy = 0.36 + 0.02 * Math.sin(x * 23);
    if (y > gy) return (Math.floor(x * 9) & 1) ? LM : GR;
    if (circ(x, y, A * 0.38, -0.33, 0.1)) return YL;
    if (cloud(x, y, -A * 0.36, -0.36, 0.8)) return WH;
    return SK;
  }

  // 7. ハート
  const HT_DOT = [RD, YL, BL, GR, OR, PU];
  function heart(x, y, t, A) {
    const ph = t % 1.0;
    const beat = ph < 0.18 ? 1.1 : (ph < 0.32 ? 1.03 : 1.0);
    const hs = 0.36 * beat;
    const X = x / hs, Y = -(y - 0.02) / hs + 0.15;
    const a = X * X + Y * Y - 1;
    if (a * a * a - X * X * Y * Y * Y <= 0) {
      if (ell(x, y, -0.23 * beat, -0.21 * beat, 0.045, 0.038)) return WH; // つやの光
      return RD;
    }
    const s2 = hs * 1.17, X2 = x / s2, Y2 = -(y - 0.02) / s2 + 0.15;
    const a2 = X2 * X2 + Y2 * Y2 - 1;
    if (a2 * a2 * a2 - X2 * X2 * Y2 * Y2 * Y2 <= 0) return PK;
    const gs = 0.16;
    const gx = Math.floor(x / gs), gy = Math.floor(y / gs);
    const hh = hash(gx + 5, gy + 9);
    const on = Math.sin(t * 3 + hh * 20) > -0.3;
    if (on && circ(x, y, (gx + 0.5) * gs, (gy + 0.5) * gs, 0.03)) return HT_DOT[Math.floor(hh * 6)];
    return WH;
  }

  window.F82 = window.F82 || {};
  window.F82.PALETTE = PALETTE;
  window.F82.PICS = [
    { fn: sun, anim: true },
    { fn: rainbow, anim: true },
    { fn: whale, anim: true },
    { fn: cat, anim: true },
    { fn: rocket, anim: true },
    { fn: flowers, anim: true },
    { fn: heart, anim: true },
  ];
})();
