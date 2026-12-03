'use strict';
/* f71 回転舞台 — 書き割り（描かれた舞台美術）のテクスチャを Canvas 2D だけで描く。
   すべてメートル単位・y 上向き（原点は左下）で描画する。 */
window.TX = (function () {
  const PI = Math.PI, TAU = PI * 2;

  function rng(s) {
    let a = s >>> 0;
    return function () {
      a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function mk(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(2, Math.round(w)); c.height = Math.max(2, Math.round(h));
    return c;
  }
  function mctx(c, ppm) {
    const g = c.getContext('2d');
    g.setTransform(ppm, 0, 0, -ppm, 0, c.height);
    g.lineJoin = 'round'; g.lineCap = 'round';
    return g;
  }
  function pathPts(g, pts) {
    g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.closePath();
  }
  function LG(g, x0, y0, x1, y1, st) {
    const r = g.createLinearGradient(x0, y0, x1, y1);
    for (let i = 0; i < st.length; i++) r.addColorStop(st[i][0], st[i][1]);
    return r;
  }
  function RG(g, x0, y0, r0, x1, y1, r1, st) {
    const r = g.createRadialGradient(x0, y0, r0, x1, y1, r1);
    for (let i = 0; i < st.length; i++) r.addColorStop(st[i][0], st[i][1]);
    return r;
  }
  function fr(g, c, x, y, w, h) { g.fillStyle = c; g.fillRect(x, y, w, h); }
  const GOLD = [[0, '#6b4810'], [0.28, '#c39431'], [0.5, '#fff0b0'], [0.7, '#d6a845'], [1, '#7a5414']];
  function goldV(g, y0, y1) { return LG(g, 0, y0, 0, y1, GOLD); }
  function goldH(g, x0, x1) { return LG(g, x0, 0, x1, 0, GOLD); }
  function bez(p0, p1, p2, n, out) {
    for (let i = 1; i <= n; i++) {
      const t = i / n, a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t;
      out.push([a * p0[0] + b * p1[0] + c * p2[0], a * p0[1] + b * p1[1] + c * p2[1]]);
    }
    return out;
  }
  // 筆のかすれ（舞台背景画らしい質感）
  function grain(g, R, x0, y0, w, h, n, len, alpha) {
    g.lineCap = 'round';
    for (let i = 0; i < n; i++) {
      const x = x0 + R() * w, y = y0 + R() * h, l = len * (0.4 + R()), a = (R() - 0.5) * 0.9 + (R() < 0.6 ? 0 : PI / 2);
      g.strokeStyle = R() < 0.5 ? 'rgba(255,248,230,' + (alpha * R()).toFixed(3) + ')' : 'rgba(45,28,12,' + (alpha * R()).toFixed(3) + ')';
      g.lineWidth = len * (0.12 + R() * 0.22);
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
  }
  function topsOf(polys, w, n) {
    const t = new Float32Array(n + 1);
    for (let i = 0; i <= n; i++) {
      const x = Math.min(w - 1e-3, Math.max(1e-3, i / n * w));
      let best = 0;
      for (const p of polys) {
        for (let j = 0; j < p.length; j++) {
          const a = p[j], b = p[(j + 1) % p.length];
          if ((a[0] - x) * (b[0] - x) <= 0 && a[0] !== b[0]) {
            const y = a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]);
            if (y > best) best = y;
          }
        }
      }
      t[i] = best;
    }
    return t;
  }
  function finish(c, W, H, polys, extra) {
    const o = { cv: c, w: W, h: H, polys: polys, tops: topsOf(polys, W, 24) };
    // 横方向のミップ（斜めから見た時のちらつき防止）
    const m1 = mk(c.width / 2, c.height), g1 = m1.getContext('2d');
    g1.imageSmoothingQuality = 'high'; g1.drawImage(c, 0, 0, m1.width, m1.height);
    const m2 = mk(c.width / 4, c.height), g2 = m2.getContext('2d');
    g2.imageSmoothingQuality = 'high'; g2.drawImage(m1, 0, 0, m2.width, m2.height);
    o.mips = [c, m1, m2];
    if (extra) for (const k in extra) o[k] = extra[k];
    return o;
  }
  function edge(g, polys, col, lw) {
    g.strokeStyle = col; g.lineWidth = lw;
    g.beginPath(); for (const p of polys) pathPts(g, p); g.stroke();
  }

  // ---------- 窓など ----------
  function townWin(g, R, x, y, w, h, o) {
    fr(g, 'rgba(40,25,10,0.3)', x - 0.065, y - 0.075, w + 0.13, h + 0.13);
    const fc = o.frame || '#f3ecdc';
    fr(g, fc, x - 0.055, y - 0.055, w + 0.11, h + 0.11);
    g.fillStyle = LG(g, x, y + h, x + w * 0.8, y, [[0, '#26324a'], [0.42, '#4d6886'], [0.52, '#a9c5de'], [0.6, '#5a7493'], [1, '#2b374b']]);
    g.fillRect(x, y, w, h);
    if (o.lit) { g.fillStyle = LG(g, 0, y, 0, y + h, [[0, 'rgba(255,190,100,0.8)'], [1, 'rgba(255,225,160,0.45)']]); g.fillRect(x, y, w, h); }
    g.fillStyle = o.curtain || 'rgba(252,246,236,0.6)';
    g.beginPath(); g.moveTo(x, y + h); g.lineTo(x + w * 0.3, y + h); g.quadraticCurveTo(x + w * 0.08, y + h * 0.45, x + w * 0.2, y); g.lineTo(x, y); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(x + w, y + h); g.lineTo(x + w * 0.7, y + h); g.quadraticCurveTo(x + w * 0.92, y + h * 0.45, x + w * 0.8, y); g.lineTo(x + w, y); g.closePath(); g.fill();
    fr(g, fc, x + w / 2 - 0.018, y, 0.036, h); fr(g, fc, x, y + h * 0.62, w, 0.032);
    fr(g, 'rgba(40,25,10,0.25)', x - 0.1, y + h + 0.03, w + 0.2, 0.035);
    fr(g, o.lintel || '#e8dcc4', x - 0.1, y + h + 0.055, w + 0.2, 0.1);
    fr(g, 'rgba(255,255,255,0.35)', x - 0.1, y + h + 0.14, w + 0.2, 0.015);
    fr(g, 'rgba(40,25,10,0.32)', x - 0.1, y - 0.17, w + 0.2, 0.06);
    fr(g, o.lintel || '#e8dcc4', x - 0.11, y - 0.115, w + 0.22, 0.07);
    if (o.shutter) {
      for (const s of [-1, 1]) {
        const sw = w * 0.48, sx = s < 0 ? x - 0.065 - sw : x + w + 0.065;
        fr(g, 'rgba(30,20,10,0.25)', sx + 0.02, y - 0.05, sw, h + 0.04);
        fr(g, o.shutter, sx, y - 0.02, sw, h + 0.04);
        g.strokeStyle = 'rgba(0,0,0,0.22)'; g.lineWidth = 0.013;
        for (let yy = y + 0.05; yy < y + h - 0.02; yy += 0.065) { g.beginPath(); g.moveTo(sx + 0.035, yy); g.lineTo(sx + sw - 0.035, yy); g.stroke(); }
        g.strokeStyle = 'rgba(255,255,255,0.18)';
        for (let yy = y + 0.06; yy < y + h - 0.02; yy += 0.065) { g.beginPath(); g.moveTo(sx + 0.035, yy); g.lineTo(sx + sw - 0.035, yy); g.stroke(); }
        g.strokeStyle = 'rgba(0,0,0,0.4)'; g.lineWidth = 0.022; g.strokeRect(sx, y - 0.02, sw, h + 0.04);
      }
    }
    if (o.box) {
      const by = y - 0.37;
      fr(g, 'rgba(40,25,10,0.3)', x - 0.12, by - 0.05, w + 0.24, 0.05);
      fr(g, o.box, x - 0.1, by, w + 0.2, 0.22);
      fr(g, 'rgba(0,0,0,0.18)', x - 0.1, by, w + 0.2, 0.05);
      fr(g, 'rgba(255,255,255,0.15)', x - 0.1, by + 0.19, w + 0.2, 0.03);
      for (let i = 0; i < 26; i++) {
        const fx = x - 0.07 + R() * (w + 0.14), fy = by + 0.2 + R() * 0.16;
        g.fillStyle = R() < 0.45 ? '#3f7a35' : '#2c6229';
        g.beginPath(); g.ellipse(fx, fy, 0.055, 0.035, R() * PI, 0, TAU); g.fill();
      }
      const fcs = o.flowers || ['#e23b3b', '#f05a7e', '#ffffff', '#ff8a3d'];
      for (let i = 0; i < 18; i++) {
        const fx = x - 0.06 + R() * (w + 0.12), fy = by + 0.24 + R() * 0.17;
        g.fillStyle = fcs[(R() * fcs.length) | 0];
        g.beginPath(); g.arc(fx, fy, 0.034 + R() * 0.022, 0, TAU); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.4)'; g.beginPath(); g.arc(fx - 0.01, fy + 0.012, 0.012, 0, TAU); g.fill();
      }
    }
  }
  function archShape(g, cx, y0, r, ys) {
    g.beginPath(); g.moveTo(cx - r, y0); g.lineTo(cx - r, ys); g.arc(cx, ys, r, PI, 0, true); g.lineTo(cx + r, y0); g.closePath();
  }
  // 宮殿の光る窓
  function archWindow(g, cx, y0, w, h, o) {
    o = o || {};
    const r = w / 2, ys = y0 + h - r;
    g.fillStyle = 'rgba(70,50,25,0.28)'; archShape(g, cx + 0.03, y0 - 0.05, r + 0.11, ys - 0.03); g.fill();
    g.fillStyle = o.frame || '#fbf6ea'; archShape(g, cx, y0 - 0.02, r + 0.095, ys); g.fill();
    g.fillStyle = goldH(g, cx - r - 0.05, cx + r + 0.05); archShape(g, cx, y0, r + 0.04, ys); g.fill();
    g.fillStyle = LG(g, 0, y0, 0, y0 + h, [[0, '#e9973d'], [0.45, '#ffd27e'], [0.8, '#ffe6ad'], [1, '#f6c46a']]);
    archShape(g, cx, y0, r, ys); g.fill();
    // 室内のシャンデリアの光
    g.fillStyle = RG(g, cx, ys - h * 0.05, 0, cx, ys - h * 0.05, r * 1.1, [[0, 'rgba(255,255,235,0.9)'], [1, 'rgba(255,240,200,0)']]);
    archShape(g, cx, y0, r, ys); g.fill();
    // カーテン（赤）
    g.save(); archShape(g, cx, y0, r, ys); g.clip();
    g.fillStyle = '#a8182a';
    g.beginPath(); g.moveTo(cx - r, ys + r); g.lineTo(cx - r * 0.45, ys + r); g.quadraticCurveTo(cx - r * 0.85, ys - h * 0.2, cx - r * 0.62, y0); g.lineTo(cx - r, y0); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(cx + r, ys + r); g.lineTo(cx + r * 0.45, ys + r); g.quadraticCurveTo(cx + r * 0.85, ys - h * 0.2, cx + r * 0.62, y0); g.lineTo(cx + r, y0); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(cx - r, y0, w * 0.12, h);
    g.restore();
    // 桟
    g.strokeStyle = '#c99a3a'; g.lineWidth = Math.max(0.025, w * 0.045);
    g.beginPath(); g.moveTo(cx, y0); g.lineTo(cx, ys + r);
    for (let yy = y0 + (ys - y0) / 3; yy < ys; yy += (ys - y0) / 3) { g.moveTo(cx - r, yy); g.lineTo(cx + r, yy); }
    g.moveTo(cx - r, ys); g.lineTo(cx + r, ys);
    g.moveTo(cx, ys); g.lineTo(cx - r * 0.7, ys + r * 0.7); g.moveTo(cx, ys); g.lineTo(cx + r * 0.7, ys + r * 0.7);
    g.stroke();
    // かなめ石
    g.fillStyle = '#fbf6ea';
    g.beginPath(); g.moveTo(cx - 0.07, ys + r + 0.02); g.lineTo(cx + 0.07, ys + r + 0.02); g.lineTo(cx + 0.1, ys + r + 0.2); g.lineTo(cx - 0.1, ys + r + 0.2); g.closePath(); g.fill();
    g.fillStyle = goldV(g, ys + r + 0.03, ys + r + 0.19);
    g.beginPath(); g.arc(cx, ys + r + 0.11, 0.045, 0, TAU); g.fill();
    // 窓台
    fr(g, 'rgba(60,40,20,0.3)', cx - r - 0.14, y0 - 0.13, w + 0.28, 0.05);
    fr(g, '#f6efe0', cx - r - 0.14, y0 - 0.09, w + 0.28, 0.08);
    fr(g, goldV(g, y0 - 0.02, y0 + 0.0), cx - r - 0.14, y0 - 0.015, w + 0.28, 0.018);
  }
  function cloud(g, R, x, y, s) {
    const n = 6 + (R() * 5 | 0), parts = [];
    for (let i = 0; i < n; i++) parts.push([x + (R() - 0.5) * 1.7 * s, y + (R() - 0.3) * 0.45 * s, (0.28 + R() * 0.3) * s]);
    for (const p of parts) {
      g.fillStyle = RG(g, p[0], p[1] - p[2] * 0.4, 0, p[0], p[1] - p[2] * 0.3, p[2] * 1.1, [[0, 'rgba(190,150,160,0.55)'], [1, 'rgba(190,150,160,0)']]);
      g.beginPath(); g.arc(p[0], p[1] - p[2] * 0.15, p[2] * 1.1, 0, TAU); g.fill();
    }
    for (const p of parts) {
      g.fillStyle = RG(g, p[0] - p[2] * 0.2, p[1] + p[2] * 0.35, 0, p[0], p[1], p[2], [[0, 'rgba(255,252,245,0.95)'], [0.6, 'rgba(255,236,220,0.75)'], [1, 'rgba(255,230,215,0)']]);
      g.beginPath(); g.arc(p[0], p[1], p[2], 0, TAU); g.fill();
    }
  }

  // ---------- 街の背景（遠近法で描かれた書き割り） ----------
  function streetBackdrop(ppm) {
    const W = 10, H = 7.4, c = mk(W * ppm, H * ppm), g = mctx(c, ppm), R = rng(11);
    g.fillStyle = LG(g, 0, H, 0, 2.0, [[0, '#4a82c0'], [0.45, '#8db5d9'], [0.76, '#f0d2a6'], [1, '#f5b475']]);
    g.fillRect(0, 0, W, H);
    g.fillStyle = RG(g, 3.9, 2.8, 0, 3.9, 2.8, 3.4, [[0, 'rgba(255,244,210,0.95)'], [0.25, 'rgba(255,214,150,0.4)'], [1, 'rgba(255,200,140,0)']]);
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 10; i++) cloud(g, R, 0.3 + R() * 9.4, 4.4 + R() * 2.7, 0.55 + R() * 0.8);
    // 遠くの丘
    g.fillStyle = '#9fa7b8';
    g.beginPath(); g.moveTo(0, 2.3);
    for (let x = 0; x <= W; x += 0.2) g.lineTo(x, 2.45 + 0.35 * Math.sin(x * 0.9 + 1) + 0.15 * Math.sin(x * 2.3));
    g.lineTo(W, 0); g.lineTo(0, 0); g.closePath(); g.fill();
    g.fillStyle = '#8d97a6';
    g.beginPath(); g.moveTo(0, 2.2);
    for (let x = 0; x <= W; x += 0.2) g.lineTo(x, 2.35 + 0.2 * Math.sin(x * 1.4 + 3));
    g.lineTo(W, 0); g.lineTo(0, 0); g.closePath(); g.fill();

    const VX = 5.0, VY = 2.45, FZ = 5, Z0 = 6, EYE = 2.94;
    const px = (X, Z) => VX + X * FZ / (Z + Z0), py = (Y, Z) => VY + (Y - EYE) * FZ / (Z + Z0);
    const quad = (pts, col) => { g.fillStyle = col; g.beginPath(); pathPts(g, pts); g.fill(); };
    // 奥の建物と時計塔
    const ZF = 52;
    quad([[px(-7, ZF), py(0, ZF)], [px(-7, ZF), py(11, ZF)], [px(7, ZF), py(11, ZF)], [px(7, ZF), py(0, ZF)]], '#d9b48a');
    for (let i = 0; i < 6; i++) for (let j = 0; j < 2; j++) {
      const X = -6 + i * 2.2, Y = 3 + j * 3.6;
      quad([[px(X, ZF), py(Y, ZF)], [px(X, ZF), py(Y + 1.6, ZF)], [px(X + 1, ZF), py(Y + 1.6, ZF)], [px(X + 1, ZF), py(Y, ZF)]], '#5b6a80');
    }
    // 時計塔
    quad([[px(-2.2, ZF - 1), py(0, ZF - 1)], [px(-2.2, ZF - 1), py(25, ZF - 1)], [px(2.2, ZF - 1), py(25, ZF - 1)], [px(2.2, ZF - 1), py(0, ZF - 1)]], '#e6c9a0');
    quad([[px(-2.6, ZF - 1), py(25, ZF - 1)], [px(0, ZF - 1), py(36, ZF - 1)], [px(2.6, ZF - 1), py(25, ZF - 1)]], '#4d6a8a');
    quad([[px(2.2, ZF - 1), py(0, ZF - 1)], [px(2.2, ZF - 1), py(25, ZF - 1)], [px(1.4, ZF - 1), py(25, ZF - 1)], [px(1.4, ZF - 1), py(0, ZF - 1)]], 'rgba(120,80,60,0.25)');
    const cxk = px(0, ZF - 1), cyk = py(20, ZF - 1), rk = 1.5 * FZ / (ZF - 1 + Z0);
    g.fillStyle = '#c9a24a'; g.beginPath(); g.arc(cxk, cyk, rk * 1.15, 0, TAU); g.fill();
    g.fillStyle = '#fbf5e6'; g.beginPath(); g.arc(cxk, cyk, rk, 0, TAU); g.fill();
    g.strokeStyle = '#2a2a2a'; g.lineWidth = rk * 0.12;
    g.beginPath(); g.moveTo(cxk, cyk); g.lineTo(cxk + rk * 0.5, cyk + rk * 0.25); g.moveTo(cxk, cyk); g.lineTo(cxk - rk * 0.1, cyk + rk * 0.78); g.stroke();
    for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; g.fillStyle = '#333'; g.beginPath(); g.arc(cxk + Math.cos(a) * rk * 0.85, cyk + Math.sin(a) * rk * 0.85, rk * 0.06, 0, TAU); g.fill(); }
    quad([[px(-0.9, ZF - 1), py(15, ZF - 1)], [px(-0.9, ZF - 1), py(17.2, ZF - 1)], [px(0.9, ZF - 1), py(17.2, ZF - 1)], [px(0.9, ZF - 1), py(15, ZF - 1)]], '#5b6a80');

    // 道
    quad([[px(-6, 0), py(0, 0)], [px(-6, ZF), py(0, ZF)], [px(6, ZF), py(0, ZF)], [px(6, 0), py(0, 0)]], '#a39383');
    quad([[px(-6, 0), py(0, 0)], [px(-6, ZF), py(0, ZF)], [px(-4.4, ZF), py(0, ZF)], [px(-4.4, 0), py(0, 0)]], '#c9b9a2');
    quad([[px(6, 0), py(0, 0)], [px(6, ZF), py(0, ZF)], [px(4.4, ZF), py(0, ZF)], [px(4.4, 0), py(0, 0)]], '#c9b9a2');
    g.strokeStyle = 'rgba(60,45,35,0.28)'; g.lineWidth = 0.012;
    g.beginPath();
    for (let X = -4.4; X <= 4.41; X += 0.55) { g.moveTo(px(X, 0), py(0, 0)); g.lineTo(px(X, ZF), py(0, ZF)); }
    for (let Z = 0.6; Z < ZF; Z *= 1.16) { g.moveTo(px(-4.4, Z), py(0, Z)); g.lineTo(px(4.4, Z), py(0, Z)); }
    g.stroke();
    // 道に落ちる影（左の建物から）
    g.fillStyle = 'rgba(40,40,80,0.22)';
    g.beginPath(); g.moveTo(px(-6, 0), py(0, 0)); g.lineTo(px(-6, ZF), py(0, ZF)); g.lineTo(px(-1.5, ZF), py(0, ZF)); g.lineTo(px(-1.0, 0), py(0, 0)); g.closePath(); g.fill();

    // 両側の家並み（奥から手前へ）
    const cols = ['#e8c9a0', '#d98f6c', '#f0dcb4', '#c7a3c8', '#a9c7b5', '#e6b87d', '#f2e6cf', '#d7a38f', '#b9cde0'];
    const roofs = ['#8a3b2a', '#5a6170', '#7a3a2e', '#4b5566'];
    for (const side of [-1, 1]) {
      const X = side * 6;
      let z = 0; const segs = [];
      while (z < ZF - 2) { const len = 6 + R() * 4; segs.push([z, Math.min(ZF - 1, z + len), 8 + R() * 6]); z += len; }
      for (let si = segs.length - 1; si >= 0; si--) {
        const [z0, z1, hgt] = segs[si];
        const col = cols[(si * 3 + (side > 0 ? 1 : 0)) % cols.length];
        quad([[px(X, z0), py(0, z0)], [px(X, z0), py(hgt, z0)], [px(X, z1), py(hgt, z1)], [px(X, z1), py(0, z1)]], col);
        // 軒（下から見上げた軒裏と鼻先）
        const ex = X - side * 0.8;
        quad([[px(X, z0), py(hgt - 0.5, z0)], [px(X, z0), py(hgt, z0)], [px(X, z1), py(hgt, z1)], [px(X, z1), py(hgt - 0.5, z1)]], 'rgba(255,250,235,0.75)');
        quad([[px(X, z0), py(hgt, z0)], [px(ex, z0), py(hgt, z0)], [px(ex, z1), py(hgt, z1)], [px(X, z1), py(hgt, z1)]], '#4a3328');
        quad([[px(ex, z0), py(hgt, z0)], [px(ex, z0), py(hgt + 0.45, z0)], [px(ex, z1), py(hgt + 0.45, z1)], [px(ex, z1), py(hgt, z1)]], roofs[si % roofs.length]);
        // 窓
        for (let Y = 3.4; Y < hgt - 1.6; Y += 3) {
          for (let zz = z0 + 1.0; zz < z1 - 1.2; zz += 2.3) {
            const a = zz, b = zz + 1.0;
            quad([[px(X, a), py(Y - 0.15, a)], [px(X, a), py(Y + 1.6, a)], [px(X, b), py(Y + 1.6, b)], [px(X, b), py(Y - 0.15, b)]], '#f6efe2');
            quad([[px(X, a + 0.12), py(Y, a)], [px(X, a + 0.12), py(Y + 1.45, a)], [px(X, b - 0.12), py(Y + 1.45, b)], [px(X, b - 0.12), py(Y, b)]], R() < 0.3 ? '#f3c97a' : '#4a5d78');
          }
        }
        // 一階の店（ひさし）
        const aw = ['#c0392b', '#2e7d4f', '#2d5fa3', '#d68a1f'][(si + (side > 0 ? 2 : 0)) % 4];
        const za = z0 + 0.8, zb = z1 - 0.8;
        quad([[px(X, za), py(2.0, za)], [px(X, za), py(2.9, za)], [px(X, zb), py(2.9, zb)], [px(X, zb), py(2.0, zb)]], 'rgba(40,30,25,0.55)');
        quad([[px(X, za), py(3.1, za)], [px(X - side * 1.2, za), py(2.5, za)], [px(X - side * 1.2, zb), py(2.5, zb)], [px(X, zb), py(3.1, zb)]], aw);
        quad([[px(X - side * 1.2, za), py(2.5, za)], [px(X - side * 1.2, za), py(2.25, za)], [px(X - side * 1.2, zb), py(2.25, zb)], [px(X - side * 1.2, zb), py(2.5, zb)]], 'rgba(255,255,255,0.55)');
        // 光と影
        if (side < 0) quad([[px(X, z0), py(0, z0)], [px(X, z0), py(hgt, z0)], [px(X, z1), py(hgt, z1)], [px(X, z1), py(0, z1)]], 'rgba(60,50,110,0.22)');
        else quad([[px(X, z0), py(0, z0)], [px(X, z0), py(hgt, z0)], [px(X, z1), py(hgt, z1)], [px(X, z1), py(0, z1)]], 'rgba(255,190,110,0.12)');
        // 建物の境目
        g.strokeStyle = 'rgba(60,40,30,0.35)'; g.lineWidth = 0.015;
        g.beginPath(); g.moveTo(px(X, z0), py(0, z0)); g.lineTo(px(X, z0), py(hgt, z0)); g.stroke();
      }
      // 街灯（描かれたもの）
      for (const Z of [3, 11, 21, 33]) {
        const xx = px(side * 4.7, Z), y0 = py(0, Z), y1 = py(4.4, Z), s = FZ / (Z + Z0);
        g.strokeStyle = '#2d3a35'; g.lineWidth = 0.13 * s;
        g.beginPath(); g.moveTo(xx, y0); g.lineTo(xx, y1); g.stroke();
        g.fillStyle = RG(g, xx, y1 + 0.2 * s, 0, xx, y1 + 0.2 * s, 1.0 * s, [[0, 'rgba(255,236,170,0.9)'], [1, 'rgba(255,220,150,0)']]);
        g.beginPath(); g.arc(xx, y1 + 0.2 * s, 1.0 * s, 0, TAU); g.fill();
        g.fillStyle = '#ffe9a8'; g.fillRect(xx - 0.18 * s, y1, 0.36 * s, 0.5 * s);
      }
    }
    // 空気遠近（奥ほどかすむ）
    g.fillStyle = RG(g, VX, VY + 0.6, 0, VX, VY + 0.6, 1.8, [[0, 'rgba(245,220,190,0.45)'], [1, 'rgba(245,220,190,0)']]);
    g.fillRect(0, 0, W, H);
    grain(g, R, 0, 0, W, H, 2600, 0.12, 0.08);
    // 縁を少し暗く（照明のあたり）
    g.fillStyle = LG(g, 0, 0, W, 0, [[0, 'rgba(30,20,40,0.28)'], [0.12, 'rgba(30,20,40,0)'], [0.88, 'rgba(30,20,40,0)'], [1, 'rgba(30,20,40,0.28)']]);
    g.fillRect(0, 0, W, H);
    return finish(c, W, H, [[[0, 0], [W, 0], [W, H], [0, H]]]);
  }

  // ---------- 夜空の背景（宮殿側） ----------
  function nightBackdrop(ppm) {
    const W = 10, H = 7.4, c = mk(W * ppm, H * ppm), g = mctx(c, ppm), R = rng(77);
    g.fillStyle = LG(g, 0, H, 0, 0, [[0, '#050a24'], [0.45, '#121d55'], [0.75, '#2f2a6e'], [1, '#5c3f80']]);
    g.fillRect(0, 0, W, H);
    g.fillStyle = LG(g, 0, 2, W, H, [[0, 'rgba(120,110,200,0)'], [0.45, 'rgba(150,140,220,0.12)'], [0.6, 'rgba(150,140,220,0.0)']]);
    g.fillRect(0, 0, W, H);
    const stars = [];
    for (let i = 0; i < 520; i++) {
      const x = R() * W, y = 1.6 + R() * (H - 1.6), r = 0.006 + R() * R() * 0.028;
      g.fillStyle = 'rgba(255,' + (235 + R() * 20 | 0) + ',' + (210 + R() * 45 | 0) + ',' + (0.45 + R() * 0.55).toFixed(2) + ')';
      g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
      if (r > 0.024 && stars.length < 40) stars.push([x, y]);
    }
    for (let i = 0; i < 16; i++) stars.push([0.3 + R() * 9.4, 3.2 + R() * 4]);
    // 月
    const mx = 1.7, my = 6.25;
    g.fillStyle = RG(g, mx, my, 0.2, mx, my, 1.5, [[0, 'rgba(255,245,210,0.35)'], [1, 'rgba(255,245,210,0)']]);
    g.beginPath(); g.arc(mx, my, 1.5, 0, TAU); g.fill();
    const mc = mk(256, 256), mg = mc.getContext('2d');
    mg.fillStyle = RG(mg, 110, 110, 10, 128, 128, 120, [[0, '#fffbe6'], [1, '#f3e2a8']]);
    mg.beginPath(); mg.arc(128, 128, 120, 0, TAU); mg.fill();
    mg.globalCompositeOperation = 'destination-out';
    mg.beginPath(); mg.arc(176, 100, 112, 0, TAU); mg.fill();
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
    const mpx = mx * ppm, mpy = c.height - my * ppm, ms = 0.5 * ppm;
    g.drawImage(mc, mpx - ms, mpy - ms, ms * 2, ms * 2);
    g.restore();
    // 雲
    for (let i = 0; i < 7; i++) {
      const x = R() * W, y = 3 + R() * 3.5, w = 1 + R() * 1.6;
      g.fillStyle = RG(g, x, y, 0, x, y, w, [[0, 'rgba(120,110,190,0.22)'], [1, 'rgba(120,110,190,0)']]);
      g.save(); g.translate(x, y); g.scale(1, 0.18); g.beginPath(); g.arc(0, 0, w, 0, TAU); g.restore(); g.fill();
    }
    // 庭園のシルエット
    g.fillStyle = '#0e1a36';
    g.beginPath(); g.moveTo(0, 0);
    for (let x = 0; x <= W + 0.01; x += 0.1) g.lineTo(x, 1.05 + 0.08 * Math.sin(x * 9) + 0.05 * Math.sin(x * 23));
    g.lineTo(W, 0); g.closePath(); g.fill();
    for (let i = 0; i < 14; i++) {
      const x = 0.2 + i * 0.72 + R() * 0.3;
      if (R() < 0.5) {
        const h = 1.8 + R() * 1.0;
        g.fillStyle = '#0b1530'; g.beginPath(); g.ellipse(x, h * 0.55, 0.2, h * 0.5, 0, 0, TAU); g.fill();
        g.fillStyle = 'rgba(120,140,220,0.18)'; g.beginPath(); g.ellipse(x - 0.06, h * 0.6, 0.08, h * 0.4, 0, 0, TAU); g.fill();
      } else {
        const r = 0.35 + R() * 0.3, y = 1.1 + r * 0.6;
        g.fillStyle = '#0c1733'; g.beginPath(); g.arc(x, y, r, 0, TAU); g.arc(x + r * 0.7, y - r * 0.3, r * 0.75, 0, TAU); g.fill();
        g.fillStyle = 'rgba(120,140,220,0.14)'; g.beginPath(); g.arc(x - r * 0.25, y + r * 0.3, r * 0.45, 0, TAU); g.fill();
      }
    }
    grain(g, R, 0, 0, W, H, 1400, 0.12, 0.05);
    return finish(c, W, H, [[[0, 0], [W, 0], [W, H], [0, H]]], { stars: stars });
  }

  // ---------- 家（左）パン屋・木組み ----------
  function houseA(ppm) {
    const W = 2.45, H = 5.8, c = mk(W * ppm, H * ppm), g = mctx(c, ppm), R = rng(21);
    const sil = [[0, 0], [W, 0], [W, 4.25], [1.82, 4.919], [1.82, 5.72], [1.58, 5.72], [1.58, 5.173], [1.225, 5.55], [0, 4.25]];
    g.save(); g.beginPath(); pathPts(g, sil); g.clip();
    g.fillStyle = LG(g, 0, 5.5, 0, 2.3, [[0, '#f5e9cc'], [1, '#ecd9b2']]); g.fillRect(0, 2.3, W, 3.5);
    // 一階 砂岩
    g.fillStyle = LG(g, 0, 2.35, 0, 0, [[0, '#dcbd8f'], [1, '#caa676']]); g.fillRect(0, 0, W, 2.35);
    g.strokeStyle = 'rgba(90,60,30,0.25)'; g.lineWidth = 0.012;
    g.beginPath();
    for (let y = 0.3, r = 0; y < 2.3; y += 0.3, r++) { g.moveTo(0, y); g.lineTo(W, y); for (let x = (r % 2) * 0.25; x < W; x += 0.5) { g.moveTo(x, y); g.lineTo(x, y - 0.3); } }
    g.stroke();
    // 煙突
    fr(g, '#a2523a', 1.58, 4.9, 0.24, 0.85); fr(g, 'rgba(0,0,0,0.25)', 1.74, 4.9, 0.08, 0.85);
    fr(g, '#7d3b28', 1.55, 5.62, 0.3, 0.1);
    g.strokeStyle = 'rgba(60,20,10,0.4)'; g.lineWidth = 0.01; g.beginPath();
    for (let y = 5.0; y < 5.62; y += 0.08) { g.moveTo(1.58, y); g.lineTo(1.82, y); } g.stroke();
    // 木組み
    const tc = '#5b3a22';
    const beam = (x0, y0, x1, y1, w) => {
      g.strokeStyle = 'rgba(30,15,5,0.35)'; g.lineWidth = w + 0.03; g.beginPath(); g.moveTo(x0 + 0.015, y0 - 0.015); g.lineTo(x1 + 0.015, y1 - 0.015); g.stroke();
      g.strokeStyle = tc; g.lineWidth = w; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      g.strokeStyle = 'rgba(255,220,170,0.18)'; g.lineWidth = w * 0.25; g.beginPath(); g.moveTo(x0 - w * 0.2, y0 + w * 0.2); g.lineTo(x1 - w * 0.2, y1 + w * 0.2); g.stroke();
    };
    g.lineCap = 'butt';
    beam(0, 2.37, W, 2.37, 0.13); beam(0, 4.19, W, 4.19, 0.13);
    beam(0.06, 2.4, 0.06, 4.2, 0.12); beam(1.225, 2.4, 1.225, 4.2, 0.12); beam(2.39, 2.4, 2.39, 4.2, 0.12);
    beam(0.12, 3.95, 0.34, 4.15, 0.08); beam(2.33, 3.95, 2.11, 4.15, 0.08);
    beam(1.17, 3.95, 0.95, 4.15, 0.07); beam(1.28, 3.95, 1.5, 4.15, 0.07);
    beam(1.225, 4.25, 1.225, 5.5, 0.11); beam(0.35, 4.25, 1.17, 5.0, 0.09); beam(2.1, 4.25, 1.28, 5.0, 0.09);
    beam(0.45, 4.82, 2.0, 4.82, 0.09);
    g.lineCap = 'round';
    // 破風（屋根のふち）と瓦
    g.save(); g.beginPath(); pathPts(g, sil); g.clip();
    g.strokeStyle = '#9c3f28'; g.lineWidth = 0.42; g.beginPath(); g.moveTo(-0.05, 4.2); g.lineTo(1.225, 5.55); g.lineTo(2.5, 4.2); g.stroke();
    g.strokeStyle = 'rgba(60,15,5,0.45)'; g.lineWidth = 0.012;
    for (let i = 0; i < 26; i++) {
      const t = i / 26;
      for (const s of [-1, 1]) {
        const x = 1.225 + s * (1.225 + 0.05) * (1 - t) - s * 0.0, y = 5.55 - 1.35 * (1 - t);
        g.beginPath(); g.arc(x, y - 0.05, 0.06, PI * 1.1, PI * 1.9, false); g.stroke();
      }
    }
    g.strokeStyle = '#4a2a16'; g.lineWidth = 0.09; g.beginPath(); g.moveTo(-0.05, 4.05); g.lineTo(1.225, 5.4); g.lineTo(2.5, 4.05); g.stroke();
    g.restore();
    // 窓
    townWin(g, R, 0.37, 2.85, 0.5, 0.82, { shutter: '#3f7d4e', box: '#7a4a2a' });
    townWin(g, R, 1.58, 2.85, 0.5, 0.82, { shutter: '#3f7d4e', box: '#7a4a2a', lit: true });
    // 破風の小窓
    fr(g, '#f3ecdc', 1.0, 4.4, 0.45, 0.04);
    g.fillStyle = '#f3ecdc'; archShape(g, 1.225, 4.43, 0.2, 4.72); g.fill();
    g.fillStyle = '#ffd88a'; archShape(g, 1.225, 4.46, 0.16, 4.72); g.fill();
    fr(g, '#f3ecdc', 1.21, 4.46, 0.03, 0.42);
    // ショーウィンドウ（パン）
    const sx = 0.2, sy = 0.5, sw = 1.15, sh = 1.32;
    fr(g, 'rgba(40,25,10,0.35)', sx - 0.1, sy - 0.12, sw + 0.2, sh + 0.22);
    fr(g, '#2f5a3c', sx - 0.08, sy - 0.08, sw + 0.16, sh + 0.16);
    g.fillStyle = LG(g, 0, sy, 0, sy + sh, [[0, '#d98a3c'], [0.5, '#f6cf8e'], [1, '#fde5b5']]); g.fillRect(sx, sy, sw, sh);
    fr(g, '#8a5a33', sx, sy + 0.42, sw, 0.04); fr(g, '#8a5a33', sx, sy + 0.86, sw, 0.04);
    const loaf = (x, y, rx, ry, rot, col) => {
      g.fillStyle = col; g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, TAU); g.fill();
      g.fillStyle = 'rgba(255,235,190,0.45)'; g.beginPath(); g.ellipse(x - rx * 0.2, y + ry * 0.35, rx * 0.55, ry * 0.35, rot, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(90,40,10,0.6)'; g.lineWidth = 0.012;
      for (let k = -1; k <= 1; k++) { g.beginPath(); g.moveTo(x + k * rx * 0.4 - ry * 0.3, y - ry * 0.5); g.lineTo(x + k * rx * 0.4 + ry * 0.3, y + ry * 0.5); g.stroke(); }
    };
    for (let i = 0; i < 4; i++) loaf(sx + 0.17 + i * 0.27, sy + 0.55, 0.12, 0.08, 0, i % 2 ? '#b8742e' : '#c98a3e');
    for (let i = 0; i < 3; i++) loaf(sx + 0.25 + i * 0.33, sy + 1.0, 0.15, 0.1, 0.1, '#a9652a');
    for (let i = 0; i < 5; i++) loaf(sx + 0.12 + i * 0.23, sy + 0.12, 0.09, 0.07, 0, i % 2 ? '#d49a4c' : '#b46e2c');
    g.strokeStyle = '#b06a2a'; g.lineWidth = 0.035;
    for (let i = 0; i < 2; i++) { const x = sx + 0.35 + i * 0.45, y = sy + 1.22; g.beginPath(); g.arc(x - 0.05, y, 0.06, 0, TAU); g.arc(x + 0.05, y, 0.06, PI, PI + TAU); g.stroke(); }
    g.fillStyle = 'rgba(255,255,255,0.22)';
    g.beginPath(); g.moveTo(sx + 0.1, sy); g.lineTo(sx + 0.35, sy); g.lineTo(sx + 0.75, sy + sh); g.lineTo(sx + 0.5, sy + sh); g.closePath(); g.fill();
    fr(g, '#2f5a3c', sx + sw / 2 - 0.02, sy, 0.04, sh);
    fr(g, '#c9a24a', sx - 0.08, sy - 0.1, sw + 0.16, 0.025);
    // 日よけ（赤白しま）
    g.fillStyle = 'rgba(40,20,10,0.35)'; g.fillRect(0.1, 1.65, 1.35, 0.3);
    const ay0 = 1.9, ay1 = 2.28;
    for (let i = 0; i < 10; i++) {
      const t0 = i / 10, t1 = (i + 1) / 10;
      const bx0 = 0.06 + 1.44 * t0, bx1 = 0.06 + 1.44 * t1, tx0 = 0.18 + 1.2 * t0, tx1 = 0.18 + 1.2 * t1;
      g.fillStyle = i % 2 ? '#f7f1e6' : '#c8282e';
      g.beginPath(); g.moveTo(tx0, ay1); g.lineTo(tx1, ay1); g.lineTo(bx1, ay0); g.lineTo(bx0, ay0); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(bx0, ay0); g.lineTo(bx1, ay0); g.quadraticCurveTo((bx0 + bx1) / 2, ay0 - 0.16, bx0, ay0); g.fill();
    }
    g.fillStyle = LG(g, 0, ay1, 0, ay0, [[0, 'rgba(0,0,0,0.25)'], [1, 'rgba(255,255,255,0.1)']]);
    g.beginPath(); g.moveTo(0.18, ay1); g.lineTo(1.38, ay1); g.lineTo(1.5, ay0); g.lineTo(0.06, ay0); g.closePath(); g.fill();
    // 扉
    fr(g, 'rgba(40,25,10,0.4)', 1.5, 0, 0.78, 2.12);
    fr(g, '#e8dcc4', 1.52, 0, 0.74, 2.1);
    fr(g, '#2d5b6b', 1.6, 0.06, 0.58, 1.96);
    fr(g, 'rgba(255,255,255,0.12)', 1.6, 0.06, 0.06, 1.96);
    g.fillStyle = '#ffd88a'; g.fillRect(1.68, 1.2, 0.42, 0.66);
    fr(g, '#2d5b6b', 1.88, 1.2, 0.03, 0.66); fr(g, '#2d5b6b', 1.68, 1.52, 0.42, 0.03);
    g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 0.015; g.strokeRect(1.7, 0.18, 0.38, 0.8);
    g.fillStyle = '#d9b04a'; g.beginPath(); g.arc(2.08, 1.05, 0.03, 0, TAU); g.fill();
    fr(g, '#bfae95', 1.48, 0, 0.82, 0.06);
    // 吊り看板（プレッツェルの形）
    g.strokeStyle = '#2a2a2a'; g.lineWidth = 0.025; g.beginPath(); g.moveTo(2.45, 2.62); g.lineTo(1.95, 2.62); g.stroke();
    g.beginPath(); g.moveTo(2.05, 2.62); g.lineTo(2.05, 2.55); g.stroke();
    g.strokeStyle = '#c9a24a'; g.lineWidth = 0.045;
    g.beginPath(); g.arc(1.98, 2.4, 0.07, 0, TAU); g.arc(2.12, 2.4, 0.07, 0, TAU); g.stroke();
    // 影の描き込み
    fr(g, 'rgba(40,20,10,0.25)', 0, 4.05, W, 0.06);
    g.fillStyle = LG(g, 0, 0, 0, 0.6, [[0, 'rgba(30,20,10,0.35)'], [1, 'rgba(30,20,10,0)']]); g.fillRect(0, 0, W, 0.6);
    g.fillStyle = LG(g, 0, 0, W, 0, [[0, 'rgba(255,230,190,0.1)'], [0.5, 'rgba(0,0,0,0)'], [1, 'rgba(30,20,40,0.2)']]); g.fillRect(0, 0, W, H);
    grain(g, R, 0, 0, W, H, 900, 0.08, 0.1);
    g.restore();
    edge(g, [sil], 'rgba(50,30,15,0.7)', 0.04);
    return finish(c, W, H, [sil]);
  }

  // ---------- 家（右）花屋・段々破風 ----------
  function houseB(ppm) {
    const W = 2.45, H = 5.8, c = mk(W * ppm, H * ppm), g = mctx(c, ppm), R = rng(33);
    const sil = [[0, 0], [W, 0], [W, 4.4], [2.2, 4.4], [2.2, 4.8], [1.95, 4.8], [1.95, 5.2], [1.6, 5.2], [1.6, 5.5]];
    for (let i = 1; i < 12; i++) { const a = i / 12 * PI; sil.push([1.225 + 0.375 * Math.cos(a), 5.5 + 0.3 * Math.sin(a)]); }
    sil.push([0.85, 5.5], [0.85, 5.2], [0.5, 5.2], [0.5, 4.8], [0.25, 4.8], [0.25, 4.4], [0, 4.4]);
    g.save(); g.beginPath(); pathPts(g, sil); g.clip();
    g.fillStyle = LG(g, 0, H, 0, 0, [[0, '#8fc3cc'], [1, '#76abb6']]); g.fillRect(0, 0, W, H);
    // 段々の白い縁
    g.strokeStyle = '#f4efe4'; g.lineWidth = 0.1; g.beginPath();
    g.moveTo(0, 4.4); g.lineTo(0.25, 4.4); g.lineTo(0.25, 4.8); g.lineTo(0.5, 4.8); g.lineTo(0.5, 5.2); g.lineTo(0.85, 5.2); g.lineTo(0.85, 5.5);
    g.moveTo(W, 4.4); g.lineTo(2.2, 4.4); g.lineTo(2.2, 4.8); g.lineTo(1.95, 4.8); g.lineTo(1.95, 5.2); g.lineTo(1.6, 5.2); g.lineTo(1.6, 5.5);
    g.stroke();
    g.beginPath(); g.arc(1.225, 5.5, 0.34, 0, PI, false); g.stroke();
    // 隅石
    for (let y = 0.1, i = 0; y < 4.3; y += 0.28, i++) {
      const w = i % 2 ? 0.22 : 0.32;
      fr(g, '#f1ebdd', 0, y, w, 0.24); fr(g, '#f1ebdd', W - w, y, w, 0.24);
      fr(g, 'rgba(0,0,0,0.12)', 0, y, w, 0.03); fr(g, 'rgba(0,0,0,0.12)', W - w, y, w, 0.03);
    }
    // 帯
    fr(g, '#f4efe4', 0, 2.42, W, 0.12); fr(g, 'rgba(0,0,0,0.2)', 0, 2.38, W, 0.04);
    fr(g, '#f4efe4', 0, 4.26, W, 0.12); fr(g, 'rgba(0,0,0,0.2)', 0, 4.22, W, 0.04);
    // 二階：バルコニー付きの窓
    townWin(g, R, 0.42, 2.85, 0.5, 0.95, { frame: '#fbf8f0' });
    townWin(g, R, 1.53, 2.85, 0.5, 0.95, { frame: '#fbf8f0', lit: true });
    g.strokeStyle = '#1d1d22'; g.lineWidth = 0.025;
    g.beginPath(); g.moveTo(0.25, 3.1); g.lineTo(2.2, 3.1); g.moveTo(0.25, 2.72); g.lineTo(2.2, 2.72); g.stroke();
    for (let x = 0.3; x < 2.2; x += 0.13) { g.beginPath(); g.moveTo(x, 2.72); g.lineTo(x, 3.1); g.stroke(); }
    g.lineWidth = 0.014;
    for (let x = 0.36; x < 2.15; x += 0.26) { g.beginPath(); g.arc(x + 0.065, 2.91, 0.06, 0, TAU); g.stroke(); }
    fr(g, '#e9e1d0', 0.2, 2.64, 2.05, 0.08); fr(g, 'rgba(0,0,0,0.3)', 0.2, 2.58, 2.05, 0.06);
    // 三階
    townWin(g, R, 0.5, 3.7, 0.4, 0.46, { frame: '#fbf8f0', shutter: '#2c5e8f' });
    townWin(g, R, 1.55, 3.7, 0.4, 0.46, { frame: '#fbf8f0', shutter: '#2c5e8f' });
    // 丸窓と時計
    g.fillStyle = '#f4efe4'; g.beginPath(); g.arc(1.225, 4.82, 0.22, 0, TAU); g.fill();
    g.fillStyle = '#fffaf0'; g.beginPath(); g.arc(1.225, 4.82, 0.17, 0, TAU); g.fill();
    g.strokeStyle = '#333'; g.lineWidth = 0.02;
    g.beginPath(); g.moveTo(1.225, 4.82); g.lineTo(1.225, 4.95); g.moveTo(1.225, 4.82); g.lineTo(1.31, 4.78); g.stroke();
    for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; g.fillStyle = '#555'; g.beginPath(); g.arc(1.225 + Math.cos(a) * 0.14, 4.82 + Math.sin(a) * 0.14, 0.008, 0, TAU); g.fill(); }
    // 一階 花屋
    const sx = 0.2, sy = 0.45, sw = 1.1, sh = 1.35;
    fr(g, 'rgba(30,20,10,0.35)', sx - 0.1, sy - 0.12, sw + 0.2, sh + 0.22);
    fr(g, '#f7f3ea', sx - 0.07, sy - 0.07, sw + 0.14, sh + 0.14);
    g.fillStyle = LG(g, 0, sy, 0, sy + sh, [[0, '#3c5a46'], [1, '#6f8f7a']]); g.fillRect(sx, sy, sw, sh);
    for (let i = 0; i < 70; i++) {
      const x = sx + 0.05 + R() * (sw - 0.1), y = sy + 0.05 + R() * (sh - 0.15);
      g.fillStyle = ['#e94a6a', '#ffd23f', '#ffffff', '#ff7f50', '#b05cd6', '#ff9ec7'][(R() * 6) | 0];
      g.beginPath(); g.arc(x, y, 0.03 + R() * 0.03, 0, TAU); g.fill();
    }
    g.fillStyle = 'rgba(255,255,255,0.2)';
    g.beginPath(); g.moveTo(sx + 0.15, sy); g.lineTo(sx + 0.4, sy); g.lineTo(sx + 0.8, sy + sh); g.lineTo(sx + 0.55, sy + sh); g.closePath(); g.fill();
    fr(g, '#f7f3ea', sx + sw / 2 - 0.02, sy, 0.04, sh);
    // 緑の日よけ
    const ay0 = 1.92, ay1 = 2.3;
    for (let i = 0; i < 9; i++) {
      const t0 = i / 9, t1 = (i + 1) / 9;
      const bx0 = 0.06 + 1.42 * t0, bx1 = 0.06 + 1.42 * t1, tx0 = 0.17 + 1.2 * t0, tx1 = 0.17 + 1.2 * t1;
      g.fillStyle = i % 2 ? '#f7f1e6' : '#2e7d4f';
      g.beginPath(); g.moveTo(tx0, ay1); g.lineTo(tx1, ay1); g.lineTo(bx1, ay0); g.lineTo(bx0, ay0); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(bx0, ay0); g.lineTo(bx1, ay0); g.quadraticCurveTo((bx0 + bx1) / 2, ay0 - 0.14, bx0, ay0); g.fill();
    }
    g.fillStyle = 'rgba(20,30,20,0.3)'; g.fillRect(sx - 0.07, 1.72, sw + 0.14, 0.12);
    // アーチの扉
    g.fillStyle = 'rgba(30,20,10,0.4)'; archShape(g, 1.92, 0, 0.32, 1.72); g.fill();
    g.fillStyle = '#f7f3ea'; archShape(g, 1.92, 0, 0.29, 1.72); g.fill();
    g.fillStyle = '#7a3f2a'; archShape(g, 1.92, 0.05, 0.23, 1.72); g.fill();
    g.fillStyle = '#ffd88a'; g.beginPath(); g.arc(1.92, 1.72, 0.19, 0, PI, false); g.closePath(); g.fill();
    g.strokeStyle = '#7a3f2a'; g.lineWidth = 0.02; g.beginPath(); g.moveTo(1.92, 1.72); g.lineTo(1.92, 1.91); g.moveTo(1.92, 1.72); g.lineTo(1.78, 1.85); g.moveTo(1.92, 1.72); g.lineTo(2.06, 1.85); g.stroke();
    g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 0.014; g.strokeRect(1.75, 0.2, 0.34, 0.6); g.strokeRect(1.75, 0.9, 0.34, 0.7);
    g.fillStyle = '#d9b04a'; g.beginPath(); g.arc(2.08, 0.95, 0.025, 0, TAU); g.fill();
    // 店先の花バケツ
    for (let i = 0; i < 4; i++) {
      const bx = 0.25 + i * 0.3;
      fr(g, '#5d6a72', bx - 0.1, 0, 0.2, 0.26); fr(g, 'rgba(255,255,255,0.25)', bx - 0.1, 0.2, 0.2, 0.03);
      for (let k = 0; k < 9; k++) {
        g.fillStyle = ['#e94a6a', '#ffd23f', '#ffffff', '#ff7f50', '#b05cd6'][(i + k) % 5];
        g.beginPath(); g.arc(bx + (R() - 0.5) * 0.24, 0.32 + R() * 0.2, 0.035 + R() * 0.02, 0, TAU); g.fill();
      }
    }
    g.fillStyle = LG(g, 0, 0, 0, 0.6, [[0, 'rgba(20,20,30,0.35)'], [1, 'rgba(20,20,30,0)']]); g.fillRect(0, 0, W, 0.6);
    g.fillStyle = LG(g, 0, 0, W, 0, [[0, 'rgba(30,20,40,0.18)'], [0.5, 'rgba(0,0,0,0)'], [1, 'rgba(255,230,190,0.1)']]); g.fillRect(0, 0, W, H);
    grain(g, R, 0, 0, W, H, 900, 0.08, 0.1);
    g.restore();
    edge(g, [sil], 'rgba(30,40,50,0.7)', 0.04);
    return finish(c, W, H, [sil]);
  }

  // ---------- 宮殿 ----------
  function palace(ppm) {
    const W = 9, H = 6.5, c = mk(W * ppm, H * ppm), g = mctx(c, ppm), R = rng(99);
    // 外形
    const half = [];
    half.push([0.06, 0], [0.06, 4.85], [0, 4.85], [0, 5.0], [0.08, 5.0]);
    bez([0.08, 5.0], [-0.02, 5.6], [0.6, 6.02], 8, half);
    const tower = half.slice();
    const sil = [];
    for (const p of tower) sil.push(p);
    // 右側の塔の左半分（ミラー）
    const towerR = [];
    for (let i = tower.length - 1; i >= 1; i--) towerR.push([1.2 - tower[i][0], tower[i][1]]);
    for (const p of towerR) sil.push(p);
    sil.push([1.14, 4.85]);
    sil.push([1.14, 4.5], [2.95, 4.5], [2.95, 4.9]);
    sil.push([3.8, 5.284], [3.8, 5.55]);
    const dr = 0.7, dcx = 4.5, dcy = 5.55, del = 0.1145;
    for (let i = 1; i <= 10; i++) { const a = PI - (PI / 2 - del) * i / 10; sil.push([dcx + dr * Math.cos(a), dcy + dr * 1.03 * Math.sin(a)]); }
    sil.push([4.42, 6.3], [4.5, 6.5], [4.58, 6.3]);
    for (let i = 0; i <= 10; i++) { const a = PI / 2 - del - (PI / 2 - del) * i / 10; sil.push([dcx + dr * Math.cos(a), dcy + dr * 1.03 * Math.sin(a)]); }
    sil.push([5.2, 5.284], [6.05, 4.9], [6.05, 4.5]);
    // 右の翼と右の塔（左右反転）
    const left = sil.slice();
    const rightPart = [];
    // left[...] のうち x<=3 の部分（塔＋翼）をミラー
    const lw = [];
    for (let i = 1; i < left.length; i++) { const p = left[i]; if (p[0] < 2.9) lw.push(p); }
    for (let i = lw.length - 1; i >= 0; i--) rightPart.push([W - lw[i][0], lw[i][1]]);
    const full = [[0.06, 0]];
    for (let i = 1; i < left.length; i++) full.push(left[i]);
    for (const p of rightPart) full.push(p);
    full.push([W - 0.06, 0]);
    const urns = [];
    for (const ux of [1.6, 2.55, W - 2.55, W - 1.6]) {
      urns.push([[ux - 0.1, 4.49], [ux + 0.1, 4.49], [ux + 0.06, 4.56], [ux + 0.13, 4.68], [ux + 0.1, 4.8], [ux + 0.03, 4.84], [ux + 0.03, 4.9], [ux - 0.03, 4.9], [ux - 0.03, 4.84], [ux - 0.1, 4.8], [ux - 0.13, 4.68], [ux - 0.06, 4.56]]);
    }
    const flags = [
      [[0.585, 6.0], [0.615, 6.0], [0.615, 6.48], [0.585, 6.48]],
      [[0.615, 6.46], [1.0, 6.4], [0.615, 6.3]],
      [[W - 0.615, 6.0], [W - 0.585, 6.0], [W - 0.585, 6.48], [W - 0.615, 6.48]],
      [[W - 0.615, 6.46], [W - 1.0, 6.4], [W - 0.615, 6.3]]
    ];
    const polys = [full].concat(urns);

    g.save(); g.beginPath(); pathPts(g, full); g.clip();
    // 壁
    g.fillStyle = LG(g, 0, H, 0, 0, [[0, '#fbf5e8'], [0.6, '#f4ead5'], [1, '#e8dbc0']]); g.fillRect(0, 0, W, H);
    // 石積み
    g.strokeStyle = 'rgba(150,120,80,0.16)'; g.lineWidth = 0.012; g.beginPath();
    for (let y = 1.2, r = 0; y < 4.9; y += 0.3, r++) { g.moveTo(0, y); g.lineTo(W, y); for (let x = (r % 2) * 0.35; x < W; x += 0.7) { g.moveTo(x, y); g.lineTo(x, y - 0.3); } }
    g.stroke();
    // 基壇（ルスティカ）
    g.fillStyle = LG(g, 0, 0.95, 0, 0, [[0, '#e6d8bc'], [1, '#cdbb98']]); g.fillRect(0, 0, W, 0.95);
    for (let y = 0, r = 0; y < 0.86; y += 0.29, r++) for (let x = -(r % 2) * 0.3; x < W; x += 0.6) {
      fr(g, 'rgba(255,255,255,0.35)', x + 0.02, y + 0.25, 0.56, 0.025);
      fr(g, 'rgba(90,70,40,0.35)', x + 0.02, y + 0.02, 0.56, 0.025);
      fr(g, 'rgba(90,70,40,0.25)', x + 0.56, y + 0.02, 0.025, 0.25);
    }
    fr(g, 'rgba(70,50,25,0.35)', 0, 0.86, W, 0.06);
    fr(g, '#f8f1e2', 0, 0.9, W, 0.08); fr(g, goldV(g, 0.97, 1.0), 0, 0.97, W, 0.03);
    // 塔
    for (const tx of [0, W - 1.2]) {
      g.fillStyle = LG(g, tx, 0, tx + 1.2, 0, [[0, '#f7efde'], [0.6, '#f1e5cc'], [1, '#e2d2b2']]); g.fillRect(tx + 0.06, 1.0, 1.08, 3.85);
      for (let y = 1.0, i = 0; y < 4.8; y += 0.3, i++) {
        const w = i % 2 ? 0.16 : 0.24;
        fr(g, '#fbf7ee', tx + 0.06, y, w, 0.27); fr(g, '#fbf7ee', tx + 1.14 - w, y, w, 0.27);
        fr(g, 'rgba(120,90,50,0.18)', tx + 0.06, y, w, 0.025); fr(g, 'rgba(120,90,50,0.18)', tx + 1.14 - w, y, w, 0.025);
      }
      archWindow(g, tx + 0.6, 1.35, 0.46, 1.6);
      g.fillStyle = '#fbf6ea'; g.beginPath(); g.arc(tx + 0.6, 3.85, 0.27, 0, TAU); g.fill();
      g.fillStyle = goldV(g, 3.6, 4.1); g.beginPath(); g.arc(tx + 0.6, 3.85, 0.23, 0, TAU); g.fill();
      g.fillStyle = RG(g, tx + 0.6, 3.88, 0, tx + 0.6, 3.85, 0.19, [[0, '#fff2c8'], [1, '#f2b356']]); g.beginPath(); g.arc(tx + 0.6, 3.85, 0.19, 0, TAU); g.fill();
      g.strokeStyle = '#c99a3a'; g.lineWidth = 0.02; g.beginPath(); g.moveTo(tx + 0.41, 3.85); g.lineTo(tx + 0.79, 3.85); g.moveTo(tx + 0.6, 3.66); g.lineTo(tx + 0.6, 4.04); g.stroke();
      // 軒（金）
      fr(g, 'rgba(70,50,25,0.35)', tx, 4.78, 1.2, 0.07);
      fr(g, goldV(g, 4.85, 5.0), tx, 4.85, 1.2, 0.15);
      for (let x = tx + 0.04; x < tx + 1.18; x += 0.09) fr(g, 'rgba(90,60,15,0.45)', x, 4.87, 0.04, 0.05);
      // 屋根（青＋金のリブ）
      g.fillStyle = LG(g, tx, 0, tx + 1.2, 0, [[0, '#1b3277'], [0.3, '#4f74cf'], [0.45, '#7ea0ea'], [0.75, '#2a469a'], [1, '#162a66']]);
      g.fillRect(tx, 5.0, 1.2, 1.1);
      g.strokeStyle = '#e8c45c'; g.lineWidth = 0.025;
      for (const f of [-0.6, -0.3, 0, 0.3, 0.6]) {
        g.beginPath(); g.moveTo(tx + 0.6 + f * 0.85, 5.0); g.quadraticCurveTo(tx + 0.6 + f * 1.05, 5.55, tx + 0.6, 6.02); g.stroke();
      }
      fr(g, goldV(g, 5.0, 5.08), tx, 5.0, 1.2, 0.08);
      g.fillStyle = goldV(g, 5.95, 6.1); g.beginPath(); g.arc(tx + 0.6, 6.02, 0.06, 0, TAU); g.fill();
    }
    // 翼（左を描き、右は鏡像の座標で描く）
    for (const side of [0, 1]) {
      const M = x => side ? W - x : x;
      const MR = (x, w) => side ? W - x - w : x;
      const ws = [M(1.68), M(2.58)];
      for (const x of ws) archWindow(g, x, 1.32, 0.48, 1.9);
      for (const x of ws) {
        g.fillStyle = '#fbf6ea'; g.beginPath(); g.ellipse(x, 3.68, 0.2, 0.14, 0, 0, TAU); g.fill();
        g.fillStyle = goldV(g, 3.55, 3.8); g.beginPath(); g.ellipse(x, 3.68, 0.16, 0.11, 0, 0, TAU); g.fill();
        g.fillStyle = '#f5c56f'; g.beginPath(); g.ellipse(x, 3.68, 0.12, 0.08, 0, 0, TAU); g.fill();
      }
      for (const px of [1.24, 2.08, 2.84]) {
        fr(g, '#fdf9f0', MR(px, 0.14), 1.0, 0.14, 2.95);
        fr(g, 'rgba(120,90,50,0.22)', side ? MR(px, 0.14) : px + 0.1, 1.0, 0.04, 2.95);
        fr(g, goldV(g, 3.9, 4.02), MR(px - 0.03, 0.2), 3.9, 0.2, 0.1);
      }
      fr(g, 'rgba(70,50,25,0.35)', MR(1.2, 1.8), 3.93, 1.8, 0.07);
      fr(g, '#fbf6ea', MR(1.2, 1.8), 4.0, 1.8, 0.12);
      for (let x = 1.22; x < 2.98; x += 0.08) fr(g, goldV(g, 4.0, 4.06), MR(x, 0.04), 4.01, 0.04, 0.04);
      fr(g, '#f6efe0', MR(1.2, 1.8), 4.12, 1.8, 0.06);
      for (let x0 = 1.28; x0 < 2.95; x0 += 0.14) {
        const x = M(x0);
        g.fillStyle = '#fbf6ea'; g.beginPath(); g.moveTo(x - 0.035, 4.18); g.quadraticCurveTo(x - 0.075, 4.27, x - 0.025, 4.4); g.lineTo(x + 0.025, 4.4); g.quadraticCurveTo(x + 0.075, 4.27, x + 0.035, 4.18); g.closePath(); g.fill();
        fr(g, 'rgba(110,80,40,0.25)', x + 0.012, 4.2, 0.02, 0.18);
      }
      fr(g, '#f8f2e4', MR(1.2, 1.8), 4.4, 1.8, 0.1); fr(g, 'rgba(110,80,40,0.25)', MR(1.2, 1.8), 4.4, 1.8, 0.02);
    }
    // 中央
    g.fillStyle = LG(g, 2.95, 0, 6.05, 0, [[0, '#f3e8d0'], [0.5, '#fbf5e8'], [1, '#efe3c8']]); g.fillRect(2.95, 1.0, 3.1, 3.6);
    // 円柱（描かれた）
    for (const x of [3.1, 3.9, 5.1, 5.9]) {
      g.fillStyle = LG(g, x - 0.1, 0, x + 0.1, 0, [[0, '#d9ccb0'], [0.35, '#ffffff'], [0.7, '#f1e6cf'], [1, '#c4b28d']]);
      g.fillRect(x - 0.1, 1.0, 0.2, 3.5);
      g.strokeStyle = 'rgba(120,100,60,0.2)'; g.lineWidth = 0.008;
      for (let k = -2; k <= 2; k++) { g.beginPath(); g.moveTo(x + k * 0.035, 1.12); g.lineTo(x + k * 0.035, 4.35); g.stroke(); }
      fr(g, goldV(g, 4.36, 4.55), x - 0.14, 4.36, 0.28, 0.17);
      g.fillStyle = '#e8c45c'; g.beginPath(); g.arc(x - 0.1, 4.44, 0.04, 0, TAU); g.arc(x + 0.1, 4.44, 0.04, 0, TAU); g.fill();
      fr(g, '#f3eadb', x - 0.14, 1.0, 0.28, 0.12);
    }
    archWindow(g, 3.5, 1.3, 0.42, 1.65);
    archWindow(g, 5.5, 1.3, 0.42, 1.65);
    // 大扉
    {
      const cx = 4.5, y0 = 0.98, w = 0.92, h = 1.95, r = w / 2, ys = y0 + h - r;
      g.fillStyle = 'rgba(70,50,25,0.35)'; archShape(g, cx + 0.03, y0, r + 0.16, ys); g.fill();
      g.fillStyle = goldH(g, cx - r - 0.14, cx + r + 0.14); archShape(g, cx, y0, r + 0.13, ys); g.fill();
      g.fillStyle = '#fbf6ea'; archShape(g, cx, y0, r + 0.07, ys); g.fill();
      g.fillStyle = LG(g, 0, y0, 0, y0 + h, [[0, '#f0a24a'], [0.6, '#ffdc94'], [1, '#fff0c4']]); archShape(g, cx, y0, r, ys); g.fill();
      g.fillStyle = RG(g, cx, ys, 0, cx, ys, r * 1.4, [[0, 'rgba(255,255,240,0.9)'], [1, 'rgba(255,240,200,0)']]); archShape(g, cx, y0, r, ys); g.fill();
      g.strokeStyle = '#b8892e'; g.lineWidth = 0.035;
      g.beginPath(); g.moveTo(cx, y0); g.lineTo(cx, ys + r);
      for (let k = 1; k < 4; k++) { const yy = y0 + (ys - y0) * k / 4; g.moveTo(cx - r, yy); g.lineTo(cx + r, yy); }
      g.moveTo(cx - r * 0.5, y0); g.lineTo(cx - r * 0.5, ys); g.moveTo(cx + r * 0.5, y0); g.lineTo(cx + r * 0.5, ys);
      g.moveTo(cx - r, ys); g.lineTo(cx + r, ys);
      for (let k = 1; k < 4; k++) { const a = PI * k / 4; g.moveTo(cx, ys); g.lineTo(cx + Math.cos(a) * r, ys + Math.sin(a) * r); }
      g.stroke();
      g.fillStyle = '#fbf6ea';
      g.beginPath(); g.moveTo(cx - 0.09, ys + r + 0.05); g.lineTo(cx + 0.09, ys + r + 0.05); g.lineTo(cx + 0.13, ys + r + 0.3); g.lineTo(cx - 0.13, ys + r + 0.3); g.closePath(); g.fill();
      g.fillStyle = goldV(g, ys + r + 0.1, ys + r + 0.26); g.beginPath(); g.arc(cx, ys + r + 0.17, 0.06, 0, TAU); g.fill();
    }
    // バルコニー
    fr(g, 'rgba(70,50,25,0.35)', 3.7, 3.08, 1.6, 0.08);
    fr(g, '#fbf6ea', 3.7, 3.14, 1.6, 0.08);
    fr(g, goldV(g, 3.2, 3.24), 3.7, 3.2, 1.6, 0.04);
    for (let x = 3.76; x < 5.26; x += 0.1) {
      g.fillStyle = goldH(g, x - 0.03, x + 0.03); g.beginPath(); g.moveTo(x - 0.025, 3.24); g.quadraticCurveTo(x - 0.06, 3.31, x - 0.02, 3.42); g.lineTo(x + 0.02, 3.42); g.quadraticCurveTo(x + 0.06, 3.31, x + 0.025, 3.24); g.closePath(); g.fill();
    }
    fr(g, goldV(g, 3.42, 3.48), 3.7, 3.42, 1.6, 0.06);
    archWindow(g, 4.5, 3.5, 0.82, 0.98);
    // エンタブラチュア
    fr(g, 'rgba(70,50,25,0.4)', 2.95, 4.5, 3.1, 0.07);
    fr(g, '#fbf6ea', 2.95, 4.56, 3.1, 0.34);
    fr(g, goldV(g, 4.62, 4.78), 2.95, 4.62, 3.1, 0.16);
    for (let x = 3.0; x < 6.0; x += 0.25) { g.fillStyle = '#fff3c0'; g.beginPath(); g.arc(x + 0.12, 4.7, 0.035, 0, TAU); g.fill(); }
    for (let x = 2.97; x < 6.04; x += 0.07) fr(g, 'rgba(120,90,40,0.35)', x, 4.82, 0.035, 0.05);
    // ドラム＋ドーム
    g.fillStyle = LG(g, 3.8, 0, 5.2, 0, [[0, '#e9dcc0'], [0.4, '#fbf6ea'], [1, '#d9c9a6']]); g.fillRect(3.8, 5.0, 1.4, 0.56);
    for (const x of [4.0, 4.5, 5.0]) { g.fillStyle = '#f5c56f'; g.beginPath(); g.arc(x, 5.42, 0.06, 0, TAU); g.fill(); }
    fr(g, goldV(g, 5.5, 5.58), 3.78, 5.5, 1.44, 0.07);
    g.save(); g.beginPath(); g.ellipse(dcx, dcy + 0.02, dr, dr * 1.03, 0, 0, PI, false); g.closePath(); g.clip();
    g.fillStyle = LG(g, dcx - dr, 0, dcx + dr, 0, [[0, '#14286a'], [0.3, '#4a6fd0'], [0.42, '#8fb0f2'], [0.7, '#2b4aa3'], [1, '#13255e']]);
    g.fillRect(dcx - dr, dcy, dr * 2, dr * 1.1);
    g.fillStyle = RG(g, dcx - 0.25, dcy + 0.45, 0, dcx - 0.25, dcy + 0.45, 0.45, [[0, 'rgba(255,255,255,0.35)'], [1, 'rgba(255,255,255,0)']]);
    g.fillRect(dcx - dr, dcy, dr * 2, dr * 1.1);
    g.strokeStyle = '#ecc95e'; g.lineWidth = 0.03;
    for (const f of [-0.75, -0.4, 0, 0.4, 0.75]) { g.beginPath(); g.moveTo(dcx + f * dr, dcy); g.quadraticCurveTo(dcx + f * dr * 0.95, dcy + dr * 0.75, dcx, dcy + dr * 1.03); g.stroke(); }
    g.restore();
    g.fillStyle = goldH(g, 4.4, 4.6); g.fillRect(4.42, 6.22, 0.16, 0.1);
    g.beginPath(); g.moveTo(4.42, 6.3); g.lineTo(4.5, 6.5); g.lineTo(4.58, 6.3); g.closePath(); g.fill();
    g.beginPath(); g.arc(4.5, 6.36, 0.045, 0, TAU); g.fill();
    // ペディメント
    g.fillStyle = '#fbf6ea'; g.beginPath(); g.moveTo(2.9, 4.9); g.lineTo(4.5, 5.6); g.lineTo(6.1, 4.9); g.closePath(); g.fill();
    g.strokeStyle = goldH(g, 2.9, 6.1); g.lineWidth = 0.07; g.beginPath(); g.moveTo(2.92, 4.93); g.lineTo(4.5, 5.6); g.lineTo(6.08, 4.93); g.stroke();
    fr(g, goldV(g, 4.88, 4.95), 2.95, 4.88, 3.1, 0.06);
    g.strokeStyle = 'rgba(110,80,40,0.3)'; g.lineWidth = 0.02; g.beginPath(); g.moveTo(3.15, 4.98); g.lineTo(4.5, 5.5); g.lineTo(5.85, 4.98); g.closePath(); g.stroke();
    // 王冠の紋章
    {
      const cx = 4.5, cy = 5.13;
      g.strokeStyle = '#7a9a3a'; g.lineWidth = 0.025;
      for (const s of [-1, 1]) {
        g.beginPath(); g.moveTo(cx + s * 0.08, cy - 0.12); g.quadraticCurveTo(cx + s * 0.42, cy - 0.1, cx + s * 0.5, cy + 0.08); g.stroke();
        for (let k = 0; k < 5; k++) { const t = k / 5; g.fillStyle = '#d9b04a'; g.beginPath(); g.ellipse(cx + s * (0.15 + t * 0.32), cy - 0.1 + t * t * 0.17, 0.045, 0.02, s * 0.5, 0, TAU); g.fill(); }
      }
      g.fillStyle = goldV(g, cy - 0.12, cy + 0.2);
      g.beginPath(); g.moveTo(cx - 0.2, cy - 0.12); g.lineTo(cx + 0.2, cy - 0.12); g.lineTo(cx + 0.24, cy + 0.1); g.lineTo(cx + 0.12, cy + 0.0); g.lineTo(cx, cy + 0.16); g.lineTo(cx - 0.12, cy + 0.0); g.lineTo(cx - 0.24, cy + 0.1); g.closePath(); g.fill();
      g.fillStyle = '#d62f4a'; g.beginPath(); g.arc(cx, cy - 0.06, 0.035, 0, TAU); g.fill();
      g.fillStyle = '#3b7bd8'; g.beginPath(); g.arc(cx - 0.11, cy - 0.06, 0.025, 0, TAU); g.arc(cx + 0.11, cy - 0.06, 0.025, 0, TAU); g.fill();
      g.fillStyle = '#fff3c0'; for (const p of [[-0.24, 0.12], [0, 0.18], [0.24, 0.12]]) { g.beginPath(); g.arc(cx + p[0], cy + p[1], 0.03, 0, TAU); g.fill(); }
    }
    // 陰影の描き込み
    g.fillStyle = LG(g, 0, 0, 0, 1.4, [[0, 'rgba(60,40,20,0.3)'], [1, 'rgba(60,40,20,0)']]); g.fillRect(0, 0, W, 1.4);
    g.fillStyle = LG(g, 0, 0, W, 0, [[0, 'rgba(60,40,90,0.12)'], [0.5, 'rgba(0,0,0,0)'], [1, 'rgba(60,40,90,0.12)']]); g.fillRect(0, 0, W, H);
    grain(g, R, 0, 0, W, H, 1800, 0.1, 0.07);
    g.restore();
    // 壺
    for (const u of urns) {
      const ux = (u[0][0] + u[1][0]) / 2;
      g.fillStyle = goldH(g, ux - 0.13, ux + 0.13); g.beginPath(); pathPts(g, u); g.fill();
    }
    // 旗
    g.fillStyle = goldH(g, 0.58, 0.62); g.beginPath(); pathPts(g, flags[0]); g.fill();
    g.fillStyle = goldH(g, W - 0.62, W - 0.58); g.beginPath(); pathPts(g, flags[2]); g.fill();
    g.fillStyle = '#e0457b'; g.beginPath(); pathPts(g, flags[1]); g.fill();
    g.fillStyle = '#3b6fd8'; g.beginPath(); pathPts(g, flags[3]); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.3)'; g.beginPath(); g.moveTo(0.615, 6.43); g.lineTo(0.9, 6.405); g.lineTo(0.615, 6.4); g.closePath(); g.fill();
    edge(g, [full], 'rgba(80,60,30,0.55)', 0.035);
    const sparkles = [[4.5, 5.2], [4.5, 6.4], [0.6, 6.05], [W - 0.6, 6.05], [1.6, 4.85], [2.55, 4.85], [W - 2.55, 4.85], [W - 1.6, 4.85], [4.5, 3.0], [3.9, 4.45], [5.1, 4.45], [3.1, 4.45], [5.9, 4.45], [4.5, 3.45], [0.6, 4.92], [W - 0.6, 4.92], [4.5, 5.55], [3.8, 5.53], [5.2, 5.53]];
    const glows = [[4.5, 1.9, 0.95], [4.5, 3.95, 0.7], [3.5, 2.05, 0.55], [5.5, 2.05, 0.55], [1.68, 2.25, 0.6], [2.58, 2.25, 0.6], [W - 1.68, 2.25, 0.6], [W - 2.58, 2.25, 0.6], [0.6, 2.1, 0.55], [W - 0.6, 2.1, 0.55], [0.6, 3.85, 0.35], [W - 0.6, 3.85, 0.35]];
    return finish(c, W, H, polys.concat(flags), { sparkles: sparkles, glows: glows });
  }

  // ---------- 差し替え用の背景幕（イタズラで降りてくる） ----------
  // 海
  function seaBackdrop(ppm) {
    const W = 10, H = 7.4, c = mk(W * ppm, H * ppm), g = mctx(c, ppm), R = rng(31), HZ = 3.0;
    g.fillStyle = LG(g, 0, H, 0, HZ, [[0, '#3f9ee0'], [0.6, '#8fd0f2'], [1, '#e3f7ff']]);
    g.fillRect(0, HZ, W, H - HZ);
    g.fillStyle = RG(g, 7.7, 5.7, 0, 7.7, 5.7, 2.4, [[0, 'rgba(255,250,210,0.95)'], [0.25, 'rgba(255,240,170,0.45)'], [1, 'rgba(255,240,170,0)']]);
    g.fillRect(0, HZ, W, H - HZ);
    g.fillStyle = '#fff6c8'; g.beginPath(); g.arc(7.7, 5.7, 0.5, 0, TAU); g.fill();
    for (let i = 0; i < 6; i++) cloud(g, R, 0.4 + R() * 9.2, 4.7 + R() * 2.3, 0.5 + R() * 0.6);
    // かもめ
    g.strokeStyle = '#3c4a5c'; g.lineWidth = 0.035;
    for (let i = 0; i < 7; i++) {
      const x = 0.6 + R() * 6.5, y = 4.3 + R() * 2.6, s = 0.12 + R() * 0.14;
      g.beginPath(); g.moveTo(x - s, y + s * 0.4); g.quadraticCurveTo(x - s * 0.5, y + s * 0.7, x, y); g.quadraticCurveTo(x + s * 0.5, y + s * 0.7, x + s, y + s * 0.4); g.stroke();
    }
    // 海
    g.fillStyle = LG(g, 0, HZ, 0, 0, [[0, '#5bc0e6'], [0.35, '#2a8fc4'], [1, '#11507e']]);
    g.fillRect(0, 0, W, HZ);
    g.fillStyle = 'rgba(255,255,255,0.55)'; g.fillRect(0, HZ - 0.03, W, 0.05);
    // 島とヤシ
    g.fillStyle = '#f3dc9c'; g.beginPath(); g.ellipse(8.4, HZ - 0.02, 1.1, 0.28, 0, PI, 0, true); g.fill();
    g.strokeStyle = '#8a5a2b'; g.lineWidth = 0.09;
    g.beginPath(); g.moveTo(8.3, HZ + 0.1); g.quadraticCurveTo(8.15, HZ + 0.9, 8.45, HZ + 1.6); g.stroke();
    g.fillStyle = '#2f8f47';
    for (let i = 0; i < 6; i++) {
      const a = -0.4 + i * (PI + 0.8) / 5;
      g.save(); g.translate(8.45, HZ + 1.6); g.rotate(a); g.beginPath(); g.ellipse(0.42, 0, 0.45, 0.1, 0.25, 0, TAU); g.fill(); g.restore();
    }
    // ヨット
    g.fillStyle = '#c0392b'; g.beginPath(); g.moveTo(1.6, HZ + 0.05); g.lineTo(2.6, HZ + 0.05); g.lineTo(2.4, HZ - 0.12); g.lineTo(1.75, HZ - 0.12); g.closePath(); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(2.12, HZ + 0.12); g.lineTo(2.12, HZ + 1.25); g.lineTo(1.65, HZ + 0.15); g.closePath(); g.fill();
    g.fillStyle = '#ffd34d'; g.beginPath(); g.moveTo(2.2, HZ + 0.12); g.lineTo(2.2, HZ + 1.0); g.lineTo(2.62, HZ + 0.15); g.closePath(); g.fill();
    // 波（手前ほど大きい）
    for (let row = 0; row < 14; row++) {
      const y = HZ - 0.15 - row * row * 0.016 - row * 0.05, s = 0.12 + row * 0.05;
      if (y < 0.05) break;
      g.strokeStyle = 'rgba(255,255,255,' + (0.35 + row * 0.03).toFixed(2) + ')'; g.lineWidth = 0.02 + row * 0.006;
      for (let x = (row % 2) * s * 1.3 + R() * s; x < W; x += s * 2.6 + R() * s) {
        g.beginPath(); g.arc(x, y - s * 0.6, s * 0.7, PI * 0.25, PI * 0.75); g.stroke();
      }
    }
    // 光のきらめき
    g.fillStyle = 'rgba(255,255,230,0.8)';
    for (let i = 0; i < 90; i++) { const x = 6.2 + (R() - 0.5) * 3.2 * (1 + R()), y = HZ - 0.1 - R() * 1.8; g.fillRect(x, y, 0.06 + R() * 0.12, 0.018); }
    grain(g, R, 0, 0, W, H, 1600, 0.12, 0.05);
    return finish(c, W, H, [[[0, 0], [W, 0], [W, H], [0, H]]]);
  }
  // 雪山
  function snowBackdrop(ppm) {
    const W = 10, H = 7.4, c = mk(W * ppm, H * ppm), g = mctx(c, ppm), R = rng(41);
    g.fillStyle = LG(g, 0, H, 0, 2.2, [[0, '#8fb0d6'], [0.6, '#c6d8ec'], [1, '#eef4fa']]);
    g.fillRect(0, 0, W, H);
    // 遠くの山
    const mount = (x, w, h, col, sh) => {
      g.fillStyle = col; g.beginPath(); g.moveTo(x - w, 2.2); g.lineTo(x, 2.2 + h); g.lineTo(x + w, 2.2); g.closePath(); g.fill();
      g.fillStyle = sh; g.beginPath(); g.moveTo(x, 2.2 + h); g.lineTo(x + w, 2.2); g.lineTo(x + w * 0.15, 2.2); g.closePath(); g.fill();
      g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(x - w * 0.32, 2.2 + h * 0.68); g.lineTo(x, 2.2 + h);
      g.lineTo(x + w * 0.32, 2.2 + h * 0.68); g.lineTo(x + w * 0.16, 2.2 + h * 0.74); g.lineTo(x, 2.2 + h * 0.64); g.lineTo(x - w * 0.15, 2.2 + h * 0.73); g.closePath(); g.fill();
    };
    mount(2.0, 2.6, 3.2, '#9fb3cc', 'rgba(60,80,120,0.25)');
    mount(7.6, 3.0, 3.9, '#a8bbd2', 'rgba(60,80,120,0.25)');
    mount(4.9, 2.2, 2.4, '#b8c8dc', 'rgba(60,80,120,0.2)');
    // 雪原
    g.fillStyle = LG(g, 0, 2.4, 0, 0, [[0, '#f4f8fc'], [1, '#dfe8f2']]);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0, 2.25);
    for (let x = 0; x <= W + 0.01; x += 0.25) g.lineTo(x, 2.25 + 0.12 * Math.sin(x * 1.3) + 0.06 * Math.sin(x * 3.7));
    g.lineTo(W, 0); g.closePath(); g.fill();
    // もみの木
    const tree = (x, y, s) => {
      g.fillStyle = '#6b4a2b'; g.fillRect(x - 0.06 * s, y, 0.12 * s, 0.3 * s);
      for (let i = 0; i < 3; i++) {
        const yy = y + 0.25 * s + i * 0.42 * s, w = (0.55 - i * 0.13) * s;
        g.fillStyle = '#245c40'; g.beginPath(); g.moveTo(x - w, yy); g.lineTo(x, yy + 0.62 * s); g.lineTo(x + w, yy); g.closePath(); g.fill();
        g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(x - w * 0.55, yy + 0.27 * s); g.lineTo(x, yy + 0.62 * s); g.lineTo(x + w * 0.55, yy + 0.27 * s);
        g.quadraticCurveTo(x, yy + 0.4 * s, x - w * 0.55, yy + 0.27 * s); g.fill();
      }
    };
    const tx = [0.5, 1.3, 3.2, 3.9, 6.0, 8.6, 9.4];
    for (let i = 0; i < tx.length; i++) tree(tx[i], 2.0 + (i % 2) * 0.15, 0.9 + R() * 0.5);
    // 小屋
    g.fillStyle = '#9a5a35'; g.fillRect(5.0, 1.8, 1.1, 0.75);
    g.fillStyle = '#ffd77a'; g.fillRect(5.2, 2.0, 0.28, 0.28); g.fillRect(5.65, 2.0, 0.28, 0.28);
    g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(4.85, 2.5); g.lineTo(5.55, 3.05); g.lineTo(6.25, 2.5); g.closePath(); g.fill();
    g.fillStyle = '#7b4428'; g.fillRect(5.85, 2.75, 0.14, 0.4); g.fillStyle = '#ffffff'; g.fillRect(5.83, 3.13, 0.18, 0.06);
    // 雪だるま
    const sx = 7.6;
    g.fillStyle = '#ffffff';
    for (const b of [[0.62, 0.62], [0.45, 1.55], [0.32, 2.2]]) { g.beginPath(); g.arc(sx, b[1], b[0], 0, TAU); g.fill(); }
    g.fillStyle = 'rgba(120,150,200,0.25)';
    for (const b of [[0.62, 0.62], [0.45, 1.55], [0.32, 2.2]]) { g.beginPath(); g.arc(sx + b[0] * 0.25, b[1] - b[0] * 0.2, b[0] * 0.8, -0.6, 1.2); g.fill(); }
    g.fillStyle = '#222'; g.beginPath(); g.arc(sx - 0.11, 2.28, 0.04, 0, TAU); g.arc(sx + 0.11, 2.28, 0.04, 0, TAU); g.fill();
    g.fillStyle = '#f07a1a'; g.beginPath(); g.moveTo(sx, 2.2); g.lineTo(sx + 0.32, 2.15); g.lineTo(sx, 2.13); g.closePath(); g.fill();
    g.strokeStyle = '#222'; g.lineWidth = 0.03; g.beginPath(); g.arc(sx, 2.17, 0.12, PI * 1.2, PI * 1.8); g.stroke();
    g.fillStyle = '#d6303a'; g.fillRect(sx - 0.36, 1.88, 0.72, 0.13); g.fillRect(sx + 0.12, 1.55, 0.13, 0.35);
    g.fillStyle = '#2a2a3a'; g.fillRect(sx - 0.3, 2.47, 0.6, 0.06); g.fillRect(sx - 0.2, 2.5, 0.4, 0.38);
    for (const y of [1.7, 1.45, 1.2]) { g.fillStyle = '#333'; g.beginPath(); g.arc(sx, y, 0.04, 0, TAU); g.fill(); }
    // 舞う雪（描いたもの）
    for (let i = 0; i < 260; i++) {
      g.fillStyle = 'rgba(255,255,255,' + (0.5 + R() * 0.5).toFixed(2) + ')';
      g.beginPath(); g.arc(R() * W, 1.5 + R() * (H - 1.5), 0.015 + R() * 0.035, 0, TAU); g.fill();
    }
    grain(g, R, 0, 0, W, H, 1400, 0.12, 0.04);
    return finish(c, W, H, [[[0, 0], [W, 0], [W, H], [0, H]]]);
  }
  // お菓子の国
  function candyBackdrop(ppm) {
    const W = 10, H = 7.4, c = mk(W * ppm, H * ppm), g = mctx(c, ppm), R = rng(51);
    g.fillStyle = LG(g, 0, H, 0, 2.0, [[0, '#f59ac4'], [0.55, '#ffc6dc'], [1, '#ffe9c8']]);
    g.fillRect(0, 0, W, H);
    // にじ
    const rc = ['#ff7b7b', '#ffb36b', '#ffe66b', '#8be08b', '#7bc4ff', '#b48bff'];
    g.lineWidth = 0.16;
    for (let i = 0; i < rc.length; i++) { g.strokeStyle = rc[i]; g.globalAlpha = 0.55; g.beginPath(); g.arc(5, 1.2, 4.6 - i * 0.16, 0.12, PI - 0.12); g.stroke(); }
    g.globalAlpha = 1;
    // わたあめの雲
    for (let i = 0; i < 6; i++) {
      const x = 0.6 + R() * 8.8, y = 4.8 + R() * 2.2, s = 0.35 + R() * 0.3, col = R() < 0.5 ? '255,220,240' : '215,235,255';
      for (let j = 0; j < 6; j++) {
        const px = x + (R() - 0.5) * 1.5 * s * 2, py = y + (R() - 0.4) * 0.5 * s * 2, r = (0.3 + R() * 0.3) * s * 1.6;
        g.fillStyle = RG(g, px - r * 0.3, py + r * 0.3, 0, px, py, r, [[0, 'rgba(' + col + ',1)'], [0.7, 'rgba(' + col + ',0.85)'], [1, 'rgba(' + col + ',0)']]);
        g.beginPath(); g.arc(px, py, r, 0, TAU); g.fill();
      }
    }
    // ドーナツのお日さま
    const dx = 8.2, dy = 6.2;
    g.fillStyle = '#e6a85c'; g.beginPath(); g.arc(dx, dy, 0.62, 0, TAU); g.arc(dx, dy, 0.22, 0, TAU, true); g.fill('evenodd');
    g.fillStyle = '#ff8fc0'; g.beginPath();
    for (let i = 0; i <= 24; i++) { const a = i / 24 * TAU, r = 0.56 + 0.04 * Math.sin(i * 2.7); g.lineTo(dx + Math.cos(a) * r, dy + Math.sin(a) * r); }
    g.closePath(); g.arc(dx, dy, 0.27, 0, TAU, true); g.fill('evenodd');
    for (let i = 0; i < 18; i++) {
      const a = R() * TAU, r = 0.32 + R() * 0.2;
      g.fillStyle = ['#ffffff', '#7bc4ff', '#ffe66b', '#8be08b'][i % 4];
      g.save(); g.translate(dx + Math.cos(a) * r, dy + Math.sin(a) * r); g.rotate(R() * PI); g.fillRect(-0.04, -0.012, 0.08, 0.024); g.restore();
    }
    // ケーキの丘
    const hill = (x0, x1, y, col, ice) => {
      g.fillStyle = col; g.fillRect(x0, 0, x1 - x0, y);
      g.fillStyle = ice; g.beginPath(); g.moveTo(x0, y + 0.12); g.lineTo(x1, y + 0.12); g.lineTo(x1, y - 0.12);
      for (let x = x1; x >= x0; x -= 0.18) { const d = 0.1 + 0.18 * Math.abs(Math.sin(x * 5.3)); g.quadraticCurveTo(x - 0.05, y - 0.12 - d, x - 0.09, y - 0.12); }
      g.closePath(); g.fill();
    };
    hill(-0.2, 3.6, 2.6, '#c98a5a', '#fff4f8');
    hill(6.3, 10.2, 2.9, '#f2c6de', '#ffffff');
    hill(2.8, 7.2, 2.2, '#9c6b4a', '#ffd1e6');
    for (const ch of [[1.6, 2.85], [8.3, 3.15], [5.0, 2.45]]) {
      g.fillStyle = '#e0283c'; g.beginPath(); g.arc(ch[0], ch[1], 0.17, 0, TAU); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.6)'; g.beginPath(); g.arc(ch[0] - 0.05, ch[1] + 0.05, 0.05, 0, TAU); g.fill();
      g.strokeStyle = '#3c7a2c'; g.lineWidth = 0.03; g.beginPath(); g.moveTo(ch[0], ch[1] + 0.15); g.quadraticCurveTo(ch[0] + 0.1, ch[1] + 0.4, ch[0] + 0.25, ch[1] + 0.45); g.stroke();
    }
    // ぺろぺろキャンディの木
    const lolly = (x, y, r, a, b) => {
      g.fillStyle = '#fff6ea'; g.fillRect(x - 0.04, 0.6, 0.08, y - 0.6);
      g.fillStyle = a; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
      g.strokeStyle = b; g.lineWidth = r * 0.22; g.beginPath();
      for (let i = 0; i <= 40; i++) { const t = i / 40, ang = t * 3 * TAU, rr = r * 0.9 * t; if (i === 0) g.moveTo(x, y); else g.lineTo(x + Math.cos(ang) * rr, y + Math.sin(ang) * rr); }
      g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.4)'; g.beginPath(); g.arc(x - r * 0.35, y + r * 0.35, r * 0.2, 0, TAU); g.fill();
    };
    lolly(0.9, 4.0, 0.55, '#ff7bb0', '#ffffff');
    lolly(3.3, 3.5, 0.45, '#7bc4ff', '#ffffff');
    lolly(6.6, 4.2, 0.6, '#ffe066', '#ff7b7b');
    lolly(9.3, 3.8, 0.5, '#8be08b', '#ffffff');
    // ステッキ
    for (const sx of [2.2, 7.8]) {
      g.save(); g.lineCap = 'butt'; g.lineWidth = 0.16;
      g.strokeStyle = '#ffffff'; g.beginPath(); g.moveTo(sx, 0.4); g.lineTo(sx, 2.7); g.arc(sx + 0.3, 2.7, 0.3, PI, 0, true); g.stroke();
      g.strokeStyle = '#e0283c'; g.setLineDash([0.14, 0.14]); g.beginPath(); g.moveTo(sx, 0.4); g.lineTo(sx, 2.7); g.arc(sx + 0.3, 2.7, 0.3, PI, 0, true); g.stroke();
      g.restore();
    }
    // グミ
    const gum = ['#ff5b7f', '#ffb43b', '#58c96a', '#5aa8ff', '#b07bff'];
    for (let i = 0; i < 16; i++) {
      const x = R() * W, y = 0.3 + R() * 1.3, r = 0.12 + R() * 0.1;
      g.fillStyle = gum[i % gum.length]; g.beginPath(); g.ellipse(x, y, r, r * 0.85, 0, 0, TAU); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.45)'; g.beginPath(); g.arc(x - r * 0.3, y + r * 0.3, r * 0.25, 0, TAU); g.fill();
    }
    grain(g, R, 0, 0, W, H, 1200, 0.12, 0.04);
    return finish(c, W, H, [[[0, 0], [W, 0], [W, H], [0, H]]]);
  }

  // ---------- 幕（緞帳の片側） ----------
  function curtain(w, h) {
    const c = mk(w, h), g = c.getContext('2d'), R = rng(5);
    g.fillStyle = LG(g, 0, 0, 0, h, [[0, '#5a0a10'], [0.45, '#8c1119'], [1, '#7c0e15']]); g.fillRect(0, 0, w, h);
    const per = w / 12.5;
    const fold = new Float32Array(w);
    for (let x = 0; x < w; x++) {
      const t = x / per * TAU + 0.8 * Math.sin(x / w * 9.3) + 0.4 * Math.sin(x / w * 23.1);
      fold[x] = 0.5 + 0.5 * Math.sin(t);
    }
    for (let x = 0; x < w; x++) {
      const f = fold[x];
      g.fillStyle = 'rgba(255,90,90,' + (Math.pow(f, 2.2) * 0.42).toFixed(3) + ')'; g.fillRect(x, 0, 1, h);
      g.fillStyle = 'rgba(25,0,3,' + (Math.pow(1 - f, 2) * 0.7).toFixed(3) + ')'; g.fillRect(x, 0, 1, h);
    }
    for (let i = 0; i < 260; i++) {
      const x = R() * w; g.fillStyle = 'rgba(255,170,170,' + (R() * 0.05).toFixed(3) + ')'; g.fillRect(x, R() * h * 0.3, 1, h);
    }
    g.fillStyle = LG(g, 0, 0, 0, h, [[0, 'rgba(0,0,0,0.45)'], [0.35, 'rgba(0,0,0,0)'], [0.85, 'rgba(255,120,90,0.04)'], [1, 'rgba(255,140,100,0.1)']]); g.fillRect(0, 0, w, h);
    // 裾：波打つ縁＋金のブレードと房
    const hem = new Float32Array(w);
    for (let x = 0; x < w; x++) hem[x] = h - 4 - fold[x] * h * 0.012;
    g.globalCompositeOperation = 'destination-out';
    g.beginPath(); g.moveTo(0, h);
    for (let x = 0; x < w; x++) g.lineTo(x, hem[x]);
    g.lineTo(w, h); g.closePath(); g.fill();
    g.globalCompositeOperation = 'source-over';
    const bh = h * 0.022, fh = h * 0.04;
    for (let x = 0; x < w; x++) {
      const y = hem[x], f = fold[x];
      g.fillStyle = 'rgb(' + (150 + f * 100 | 0) + ',' + (110 + f * 90 | 0) + ',' + (30 + f * 50 | 0) + ')';
      g.fillRect(x, y - fh - bh, 1, bh);
      if (x % 2 === 0) { g.fillStyle = 'rgba(' + (190 + f * 60 | 0) + ',' + (150 + f * 70 | 0) + ',60,0.95)'; g.fillRect(x, y - fh, 1, fh); }
    }
    return c;
  }
  function curtainMips(w, h) {
    const a = curtain(w, h);
    const b = mk(w / 3, h), gb = b.getContext('2d'); gb.imageSmoothingQuality = 'high'; gb.drawImage(a, 0, 0, b.width, b.height);
    const d = mk(w / 9, h), gd = d.getContext('2d'); gd.imageSmoothingQuality = 'high'; gd.drawImage(b, 0, 0, d.width, d.height);
    return [a, b, d];
  }
  // ---------- 黒幕（袖幕） ----------
  function velvet() {
    const w = 96, h = 64, c = mk(w, h), g = c.getContext('2d');
    for (let x = 0; x < w; x++) {
      const f = 0.5 + 0.5 * Math.sin(x / w * TAU * 4 + Math.sin(x / w * 7) * 0.8);
      const v = 8 + f * 22 | 0;
      g.fillStyle = 'rgb(' + v + ',' + (v * 0.8 | 0) + ',' + (v * 0.8 | 0) + ')'; g.fillRect(x, 0, 1, h);
    }
    return c;
  }
  // ---------- 光のスプライト ----------
  function sprites() {
    const mkGlow = (r, g, b) => {
      const s = 128, c = mk(s, s), x = c.getContext('2d');
      x.fillStyle = RG(x, 64, 64, 0, 64, 64, 64, [[0, 'rgba(' + r + ',' + g + ',' + b + ',1)'], [0.15, 'rgba(' + r + ',' + g + ',' + b + ',0.65)'], [0.45, 'rgba(' + r + ',' + g + ',' + b + ',0.18)'], [1, 'rgba(' + r + ',' + g + ',' + b + ',0)']]);
      x.fillRect(0, 0, s, s); return c;
    };
    const star = mk(64, 64), sx = star.getContext('2d');
    sx.fillStyle = RG(sx, 32, 32, 0, 32, 32, 32, [[0, 'rgba(255,255,255,1)'], [0.2, 'rgba(255,250,220,0.5)'], [1, 'rgba(255,240,200,0)']]);
    sx.fillRect(0, 0, 64, 64);
    sx.globalCompositeOperation = 'lighter';
    for (const [w, l] of [[2.4, 32], [1.2, 18]]) {
      for (const a of (l === 32 ? [0, PI / 2] : [PI / 4, -PI / 4])) {
        sx.save(); sx.translate(32, 32); sx.rotate(a);
        sx.fillStyle = LG(sx, -l, 0, l, 0, [[0, 'rgba(255,250,220,0)'], [0.5, 'rgba(255,250,230,0.95)'], [1, 'rgba(255,250,220,0)']]);
        sx.fillRect(-l, -w / 2, l * 2, w); sx.restore();
      }
    }
    return { white: mkGlow(255, 250, 240), warm: mkGlow(255, 200, 120), gold: mkGlow(255, 225, 150), blue: mkGlow(150, 180, 255), star: star };
  }

  return {
    build: function (ppm) {
      return { street: streetBackdrop(ppm), night: nightBackdrop(ppm), houseA: houseA(ppm), houseB: houseB(ppm), palace: palace(ppm) };
    },
    paint: function (name, ppm) {
      return name === 'sea' ? seaBackdrop(ppm) : name === 'snow' ? snowBackdrop(ppm) : candyBackdrop(ppm);
    },
    curtainMips: curtainMips, velvet: velvet, sprites: sprites, rng: rng, mk: mk
  };
})();
