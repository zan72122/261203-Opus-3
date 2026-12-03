// f74 磁性流体 — 視点（投影）と、机・ガラス皿・磁石の描画（すべて Canvas 2D のパス）
(function () {
  'use strict';
  const F74 = (window.F74 = window.F74 || {});

  const THETA = (33 * Math.PI) / 180; // 見下ろす角度
  const KP = 0.12; // 遠近の強さ（奥が少し小さく見える）
  const R_OUT = 1.03; // ガラス皿の外半径（液の半径=1）
  const Z_RIM = 0.13; // 皿のふちの高さ
  const Z_TABLE = -0.1; // 机の面
  const Z_FLOOR = -0.085; // 皿の底（液の底）

  function View(W, H) {
    this.W = W;
    this.H = H;
    this.K = KP;
    this.sinT = Math.sin(THETA);
    this.cosT = Math.cos(THETA);
    const front = 1 / (1 - R_OUT * KP);
    const sW = (W * 0.95) / (2 * R_OUT * front);
    const topK = 1.16; // 浮いている磁石の上端ぶん
    const botK = (R_OUT * this.sinT + 0.1 * this.cosT) * front;
    const sH = (H * 0.95) / (topK + botK);
    const S = Math.min(sW, sH);
    this.S = S;
    this.cx = W * 0.5;
    const span = (topK + botK) * S;
    this.cy = (H - span) * 0.5 + topK * S + H * 0.012;
  }
  View.prototype.s = function (y) {
    return this.S / (1 + this.K * y);
  };
  View.prototype.px = function (x, y, z) {
    return this.cx + x * (this.S / (1 + this.K * y));
  };
  View.prototype.py = function (x, y, z) {
    return this.cy - (y * this.sinT + z * this.cosT) * (this.S / (1 + this.K * y));
  };
  // 画面の点 → 高さ z の水平面上の点
  View.prototype.unproject = function (sx, sy, z) {
    const Yp = this.cy - sy;
    const den = Yp * this.K - this.S * this.sinT;
    const y = (this.S * z * this.cosT - Yp) / den;
    const x = ((sx - this.cx) * (1 + this.K * y)) / this.S;
    return { x: x, y: y };
  };

  // 円（半径 r, 高さ z）の a0→a1 の弧をパスに加える
  function arc(ctx, v, r, z, a0, a1, n, first) {
    for (let k = 0; k <= n; k++) {
      const a = a0 + ((a1 - a0) * k) / n;
      const x = Math.cos(a) * r,
        y = Math.sin(a) * r;
      const X = v.px(x, y, z),
        Y = v.py(x, y, z);
      if (k === 0 && first) ctx.moveTo(X, Y);
      else ctx.lineTo(X, Y);
    }
  }
  // 縦の円柱の輪郭になる角度（遠近で前寄りにずれる）
  function silA(r) {
    return Math.asin(Math.min(0.5, KP * r));
  }

  function noisePattern(ctx) {
    const c = document.createElement('canvas');
    c.width = c.height = 160;
    const g = c.getContext('2d');
    const im = g.createImageData(160, 160);
    let s = 987654;
    for (let i = 0; i < im.data.length; i += 4) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      const n = (s >> 8) & 255;
      im.data[i] = im.data[i + 1] = im.data[i + 2] = n > 128 ? 255 : 0;
      im.data[i + 3] = 5 + (n & 7);
    }
    g.putImageData(im, 0, 0);
    return ctx.createPattern(c, 'repeat');
  }

  // 背景（机・皿の影・液の本体・奥のガラス）
  function drawBackground(ctx, v) {
    const W = v.W,
      H = v.H;
    // 机（あたたかい明るいグレーのマットな天板）
    let g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#c9c3ba');
    g.addColorStop(0.45, '#d6d1c9');
    g.addColorStop(1, '#c2bcb3');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // 左奥の窓からの光
    const lx = v.px(-1.6, 1.6, 0),
      ly = v.py(-1.6, 1.6, 0);
    g = ctx.createRadialGradient(lx, ly, 0, lx, ly, Math.max(W, H) * 0.9);
    g.addColorStop(0, 'rgba(255,253,248,0.42)');
    g.addColorStop(0.5, 'rgba(255,252,246,0.12)');
    g.addColorStop(1, 'rgba(255,252,246,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // 周辺減光
    g = ctx.createRadialGradient(W * 0.5, H * 0.55, Math.min(W, H) * 0.3, W * 0.5, H * 0.55, Math.max(W, H) * 0.8);
    g.addColorStop(0, 'rgba(40,30,20,0)');
    g.addColorStop(1, 'rgba(40,30,20,0.22)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = noisePattern(ctx);
    ctx.fillRect(0, 0, W, H);

    // 皿の影（光は左奥と真上から → 影は右手前にやわらかく）
    softEllipse(ctx, v, 0.07, -0.06, Z_TABLE, R_OUT * 1.1, 0.8, 1.22, 'rgba(45,35,25,0.30)');
    softEllipse(ctx, v, 0.02, -0.015, Z_TABLE, R_OUT * 1.0, 0.94, 1.06, 'rgba(30,22,15,0.45)');

    // 液の本体（ガラス越しに見える側面）
    const aL = Math.PI + silA(1),
      aR = 2 * Math.PI - silA(1);
    ctx.beginPath();
    arc(ctx, v, 1, 0, 0, Math.PI * 2, 160, true);
    ctx.closePath();
    ctx.fillStyle = '#0b0a0a';
    ctx.fill();
    ctx.beginPath();
    arc(ctx, v, 1, 0.0, aL, aR, 120, true);
    arc(ctx, v, 1, Z_FLOOR, aR, aL, 120, false);
    ctx.closePath();
    g = ctx.createLinearGradient(0, v.py(0, -1, 0), 0, v.py(0, -1, Z_FLOOR));
    g.addColorStop(0, '#161515');
    g.addColorStop(1, '#070707');
    ctx.fillStyle = g;
    ctx.fill();

    // 奥側のガラス壁の内側（液面より上）
    const bL = silA(1),
      bR = Math.PI - silA(1);
    ctx.beginPath();
    arc(ctx, v, 1, Z_RIM, -bL, Math.PI + bL, 120, true);
    arc(ctx, v, 1, 0.012, Math.PI + bL, -bL, 120, false);
    ctx.closePath();
    const yTop = v.py(0, 1, Z_RIM),
      yLiq = v.py(0, 1, 0.012);
    g = ctx.createLinearGradient(0, yLiq, 0, yTop);
    g.addColorStop(0, 'rgba(10,10,10,0.40)');
    g.addColorStop(0.3, 'rgba(60,60,60,0.10)');
    g.addColorStop(1, 'rgba(255,255,255,0.10)');
    ctx.fillStyle = g;
    ctx.fill();
    void bR;

    // 奥側のふち
    rimRing(ctx, v, -silA(1.0), Math.PI + silA(1.0), true);
  }

  function softEllipse(ctx, v, ox, oy, z, r, r0, r1, col) {
    const X = v.px(ox, oy, z),
      Y = v.py(ox, oy, z);
    const s = v.s(oy);
    const a = r * s,
      b = r * v.sinT * s;
    ctx.save();
    ctx.translate(X, Y);
    ctx.scale(1, b / a);
    const g = ctx.createRadialGradient(0, 0, a * r0, 0, 0, a * r1);
    g.addColorStop(0, col);
    g.addColorStop(1, col.replace(/[\d.]+\)$/, '0)'));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, a * r1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function rimRing(ctx, v, a0, a1, back) {
    ctx.beginPath();
    arc(ctx, v, R_OUT, Z_RIM, a0, a1, 100, true);
    arc(ctx, v, 1.0, Z_RIM, a1, a0, 100, false);
    ctx.closePath();
    ctx.fillStyle = back ? 'rgba(250,252,250,0.55)' : 'rgba(250,252,250,0.62)';
    ctx.fill();
    ctx.lineWidth = Math.max(0.8, v.S * 0.0022);
    ctx.beginPath();
    arc(ctx, v, R_OUT, Z_RIM, a0, a1, 100, true);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.stroke();
    ctx.beginPath();
    arc(ctx, v, 1.0, Z_RIM, a0, a1, 100, true);
    ctx.strokeStyle = 'rgba(70,80,78,0.35)';
    ctx.stroke();
  }

  // 手前のガラス壁（液の上に重ねる）。一度だけ作ってキャッシュする。
  function buildFront(v, dpr) {
    const aL = Math.PI + silA(R_OUT),
      aR = 2 * Math.PI - silA(R_OUT);
    const x0 = v.px(-R_OUT, -0.2, 0) - 10,
      x1 = v.px(R_OUT, -0.2, 0) + 10;
    const xL = v.px(Math.cos(aL) * R_OUT, Math.sin(aL) * R_OUT, 0);
    const y0 = v.py(0, 0.0, Z_RIM) - 10,
      y1 = v.py(0, -R_OUT, Z_TABLE) + 10;
    const c = document.createElement('canvas');
    const w = Math.ceil(Math.max(x1, 2 * v.cx - xL) - Math.min(x0, xL)),
      h = Math.ceil(y1 - y0);
    const ox = Math.min(x0, xL);
    c.width = Math.ceil(w * dpr);
    c.height = Math.ceil(h * dpr);
    const ctx = c.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.translate(-ox, -y0);

    // 壁の面
    ctx.beginPath();
    arc(ctx, v, R_OUT, Z_RIM, aL, aR, 120, true);
    arc(ctx, v, R_OUT, Z_TABLE, aR, aL, 120, false);
    ctx.closePath();
    ctx.save();
    ctx.clip();
    const pxL = v.px(Math.cos(aL) * R_OUT, Math.sin(aL) * R_OUT, 0);
    const pxR = v.px(Math.cos(aR) * R_OUT, Math.sin(aR) * R_OUT, 0);
    let g = ctx.createLinearGradient(pxL, 0, pxR, 0);
    g.addColorStop(0, 'rgba(235,240,238,0.42)');
    g.addColorStop(0.04, 'rgba(255,255,255,0.10)');
    g.addColorStop(0.1, 'rgba(255,255,255,0.03)');
    g.addColorStop(0.16, 'rgba(255,255,255,0.30)');
    g.addColorStop(0.19, 'rgba(255,255,255,0.06)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.02)');
    g.addColorStop(0.78, 'rgba(255,255,255,0.05)');
    g.addColorStop(0.82, 'rgba(255,246,232,0.22)');
    g.addColorStop(0.86, 'rgba(255,255,255,0.03)');
    g.addColorStop(0.96, 'rgba(255,255,255,0.10)');
    g.addColorStop(1, 'rgba(235,240,238,0.45)');
    ctx.fillStyle = g;
    ctx.fillRect(ox, y0, w, h);
    // 上下方向：ふち近くが明るい
    const yr = v.py(0, -R_OUT, Z_RIM),
      yb = v.py(0, -R_OUT, Z_TABLE);
    g = ctx.createLinearGradient(0, yr, 0, yb);
    g.addColorStop(0, 'rgba(255,255,255,0.16)');
    g.addColorStop(0.2, 'rgba(255,255,255,0.03)');
    g.addColorStop(0.85, 'rgba(255,255,255,0.0)');
    g.addColorStop(1, 'rgba(255,255,255,0.10)');
    ctx.fillStyle = g;
    ctx.fillRect(ox, y0, w, h);
    ctx.restore();

    // 皿の底のガラス（厚みが白っぽく光る帯）
    ctx.beginPath();
    arc(ctx, v, R_OUT, Z_FLOOR, aL, aR, 120, true);
    arc(ctx, v, R_OUT, Z_TABLE, aR, aL, 120, false);
    ctx.closePath();
    ctx.fillStyle = 'rgba(214,226,220,0.35)';
    ctx.fill();
    ctx.lineWidth = Math.max(0.8, v.S * 0.002);
    ctx.beginPath();
    arc(ctx, v, R_OUT, Z_TABLE, aL, aR, 120, true);
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.stroke();

    // 両端（ガラスを真横から見る所は濃く見える）
    for (const a of [aL, aR]) {
      const x = Math.cos(a) * R_OUT,
        y = Math.sin(a) * R_OUT;
      ctx.beginPath();
      ctx.moveTo(v.px(x, y, Z_RIM), v.py(x, y, Z_RIM));
      ctx.lineTo(v.px(x, y, Z_TABLE), v.py(x, y, Z_TABLE));
      ctx.lineWidth = Math.max(1, v.S * 0.004);
      ctx.strokeStyle = 'rgba(80,90,88,0.35)';
      ctx.stroke();
    }

    // 手前のふち
    rimRing(ctx, v, aL - 0.02, aR + 0.02, false);
    return { canvas: c, x: ox, y: y0, w: w, h: h };
  }

  // 磁石（ニッケルめっきの円柱）と、それを持つ木の棒
  function drawMagnet(ctx, v, m) {
    const s = v.s(m.y);
    const X = v.px(m.x, m.y, 0);
    const yt = v.py(m.x, m.y, m.zt),
      yb = v.py(m.x, m.y, m.zb);
    const a = m.rm * s,
      b = m.rm * v.sinT * s;
    const ra = m.rr * s;
    let g;
    // 本体
    ctx.beginPath();
    ctx.moveTo(X - a, yt);
    ctx.lineTo(X - a, yb);
    ctx.ellipse(X, yb, a, b, 0, Math.PI, 0, true);
    ctx.lineTo(X + a, yt);
    ctx.closePath();
    g = ctx.createLinearGradient(X - a, 0, X + a, 0);
    g.addColorStop(0, '#2f3236');
    g.addColorStop(0.06, '#7d838a');
    g.addColorStop(0.17, '#f2f5f7');
    g.addColorStop(0.24, '#d6dade');
    g.addColorStop(0.36, '#7a8087');
    g.addColorStop(0.52, '#585d63');
    g.addColorStop(0.66, '#8c9298');
    g.addColorStop(0.78, '#c9cdd1');
    g.addColorStop(0.86, '#e8d9c4');
    g.addColorStop(0.93, '#6f747a');
    g.addColorStop(1, '#26282b');
    ctx.fillStyle = g;
    ctx.fill();
    // 下のふちの面取り
    ctx.beginPath();
    ctx.ellipse(X, yb, a * 0.985, b * 0.97, 0, 0, Math.PI, false);
    ctx.lineWidth = Math.max(1, s * 0.006);
    ctx.strokeStyle = 'rgba(20,20,22,0.55)';
    ctx.stroke();
    // 上面
    ctx.beginPath();
    ctx.ellipse(X, yt, a, b, 0, 0, Math.PI * 2);
    g = ctx.createLinearGradient(X - a, yt - b, X + a, yt + b);
    g.addColorStop(0, '#f7f9fa');
    g.addColorStop(0.45, '#c3c8cd');
    g.addColorStop(1, '#8a9096');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = Math.max(1, s * 0.004);
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.stroke();
    // 棒の差し込み口
    ctx.beginPath();
    ctx.ellipse(X, yt, ra * 1.15, ra * 1.15 * v.sinT, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(40,30,20,0.35)';
    ctx.fill();
    // 棒の付け根（上面から上）
    g = ctx.createLinearGradient(X - ra, 0, X + ra, 0);
    g.addColorStop(0, '#4a2e17');
    g.addColorStop(0.25, '#b9864f');
    g.addColorStop(0.45, '#c99a62');
    g.addColorStop(0.75, '#8a5b31');
    g.addColorStop(1, '#3e2512');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(X - ra, -10);
    ctx.lineTo(X - ra, yt);
    ctx.ellipse(X, yt, ra, ra * v.sinT, 0, Math.PI, 0, true);
    ctx.lineTo(X + ra, -10);
    ctx.closePath();
    ctx.fill();
  }

  F74.View = View;
  F74.Scene = {
    drawBackground: drawBackground,
    buildFront: buildFront,
    drawMagnet: drawMagnet,
    R_OUT: R_OUT,
  };
})();
