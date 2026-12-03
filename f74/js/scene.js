// f74 磁性流体 — 視点（投影）と、机・ガラス皿・磁石の描画（すべて Canvas 2D のパス）
(function () {
  'use strict';
  const F74 = (window.F74 = window.F74 || {});

  const THETA = (40 * Math.PI) / 180; // 見下ろす角度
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
    const topK = 1.0; // 浮いている磁石の上端ぶん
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

  // 棒磁石（ニッケルめっきの直方体）と、それを持つ木の棒
  function quad(ctx, v, pts) {
    ctx.beginPath();
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k];
      const X = v.px(p[0], p[1], p[2]),
        Y = v.py(p[0], p[1], p[2]);
      if (k === 0) ctx.moveTo(X, Y);
      else ctx.lineTo(X, Y);
    }
    ctx.closePath();
  }
  function wood(ctx, x0, x1) {
    const g = ctx.createLinearGradient(x0, 0, x1, 0);
    g.addColorStop(0, '#4a2e17');
    g.addColorStop(0.22, '#a8774a');
    g.addColorStop(0.42, '#d2a571');
    g.addColorStop(0.7, '#8a5b31');
    g.addColorStop(1, '#3a2311');
    return g;
  }
  // 棒磁石を、回転も含めて描く。m.stuck>0 なら底に黒い液がぶら下がる。m.ball があれば鉄の玉もくっつく。
  function magCorners(m) {
    const ca = Math.cos(m.ang || 0),
      sa = Math.sin(m.ang || 0);
    const pts = [];
    const L = [
      [-m.hx, -m.hy],
      [m.hx, -m.hy],
      [m.hx, m.hy],
      [-m.hx, m.hy],
    ];
    for (let k = 0; k < 4; k++) pts.push([m.x + L[k][0] * ca - L[k][1] * sa, m.y + L[k][0] * sa + L[k][1] * ca]);
    return { pts: pts, ca: ca, sa: sa };
  }
  // 磁石の画面上の範囲（当たり判定・消去用）
  function magnetBox(v, m) {
    const c = magCorners(m).pts;
    let x0 = 1e9,
      x1 = -1e9,
      y0 = 1e9,
      y1 = -1e9;
    for (let k = 0; k < 4; k++) {
      for (const z of [m.zb, m.zt]) {
        const X = v.px(c[k][0], c[k][1], z),
          Y = v.py(c[k][0], c[k][1], z);
        if (X < x0) x0 = X;
        if (X > x1) x1 = X;
        if (Y < y0) y0 = Y;
        if (Y > y1) y1 = Y;
      }
    }
    // ぶら下がった液や玉のぶん下へ
    const s = v.s(m.y);
    const hang = (m.stuck || 0) * 0.16 + (m.ball ? 0.16 : 0);
    y1 += hang * v.cosT * s;
    return [x0, y0, x1, y1];
  }
  function blackGloss(ctx, x0, x1, a) {
    const g = ctx.createLinearGradient(x0, 0, x1, 0);
    g.addColorStop(0, 'rgba(70,72,76,' + a + ')');
    g.addColorStop(0.18, 'rgba(14,14,15,' + a + ')');
    g.addColorStop(0.6, 'rgba(5,5,6,' + a + ')');
    g.addColorStop(0.9, 'rgba(26,26,28,' + a + ')');
    g.addColorStop(1, 'rgba(10,10,10,' + a + ')');
    return g;
  }
  // 磁石の底にくっついた液（下向きのとげとげ）
  function drawBeard(ctx, v, m, C, t) {
    const st = m.stuck;
    const ca = C.ca,
      sa = C.sa;
    const zb = m.zb;
    const wob = Math.sin(t * 7.3) * 0.006 * st;
    const lagx = -(m.vx || 0) * 0.03,
      lagy = -(m.vy || 0) * 0.03;
    const W = (lx, ly, z) => {
      const x = m.x + lx * ca - ly * sa,
        y = m.y + lx * sa + ly * ca;
      return [v.px(x, y, z), v.py(x, y, z)];
    };
    const n = 7;
    for (const row of [0.35, -0.8]) {
      for (let k = 0; k < n; k++) {
        const u = (k + 0.5) / n;
        const lx = (u * 2 - 1) * m.hx * 0.9;
        const ly = row * m.hy;
        const mid = 1 - Math.abs(u * 2 - 1) * 0.5;
        const hsh = 0.75 + 0.5 * Math.abs(Math.sin(k * 12.9898 + row * 78.233));
        const len = st * (0.05 + 0.075 * mid * hsh);
        const rb = 0.03 + 0.012 * st;
        const zb0 = zb - 0.025 * st;
        const a = W(lx - rb, ly, zb0 + 0.004),
          b = W(lx + rb, ly, zb0 + 0.004);
        const tip = W(lx + lagx + wob * (1 + k * 0.2), ly + lagy, zb0 - len);
        const c1 = W(lx - rb * 0.3, ly, zb0 - len * 0.4),
          c2 = W(lx + rb * 0.3, ly, zb0 - len * 0.4);
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.quadraticCurveTo(c1[0], c1[1], tip[0], tip[1]);
        ctx.quadraticCurveTo(c2[0], c2[1], b[0], b[1]);
        ctx.closePath();
        ctx.fillStyle = blackGloss(ctx, a[0], b[0], 1);
        ctx.fill();
      }
    }
  }

  // 手前の壁に張り付いた液（ガラス越しに見える黒い膜）。奥の壁は液面の高さ場で描く。
  function drawWallFilm(ctx, v, vis, NB, t) {
    let any = false;
    for (let k = 0; k < NB; k++) if (vis[k] > 0.03) any = true;
    if (!any) return null;
    let x0 = 1e9,
      x1 = -1e9,
      y0 = 1e9,
      y1 = -1e9;
    let k = 0;
    const amt = (a) => {
      let f = (a / (Math.PI * 2)) * NB - 0.5;
      let b0 = Math.floor(f);
      const fr = f - b0;
      b0 = (b0 + NB) % NB;
      return vis[b0] + (vis[(b0 + 1) % NB] - vis[b0]) * fr;
    };
    // 手前半分（角度 π..2π）を細かくたどり、膜のある区間ごとに塗る
    const A0 = Math.PI + 0.02,
      A1 = Math.PI * 2 - 0.02;
    const steps = 160;
    let run = [];
    const flush = () => {
      if (run.length < 2) {
        run = [];
        return;
      }
      ctx.beginPath();
      for (let i = 0; i < run.length; i++) {
        const r = run[i];
        const X = v.px(r[0], r[1], r[2]),
          Y = v.py(r[0], r[1], r[2]);
        if (i === 0) ctx.moveTo(X, Y);
        else ctx.lineTo(X, Y);
        if (X < x0) x0 = X;
        if (X > x1) x1 = X;
        if (Y < y0) y0 = Y;
      }
      for (let i = run.length - 1; i >= 0; i--) {
        const r = run[i];
        const X = v.px(r[0], r[1], 0.0),
          Y = v.py(r[0], r[1], 0.0);
        ctx.lineTo(X, Y);
        if (Y > y1) y1 = Y;
      }
      ctx.closePath();
      // 薄い膜は茶色く透けて見える（磁性流体の薄い膜の色）。下ほど厚くて黒い。
      const Yb = v.py(0, -1, 0),
        Yt = v.py(0, -1, 0.11);
      const g = ctx.createLinearGradient(0, Yb, 0, Yt);
      g.addColorStop(0, 'rgba(14,12,10,0.95)');
      g.addColorStop(0.45, 'rgba(48,32,20,0.9)');
      g.addColorStop(0.85, 'rgba(120,82,48,0.7)');
      g.addColorStop(1, 'rgba(150,108,66,0.55)');
      ctx.fillStyle = g;
      ctx.fill();
      // 上のふちのつや
      ctx.beginPath();
      for (let i = 0; i < run.length; i++) {
        const r = run[i];
        const X = v.px(r[0], r[1], r[2] - 0.006),
          Y = v.py(r[0], r[1], r[2] - 0.006);
        if (i === 0) ctx.moveTo(X, Y);
        else ctx.lineTo(X, Y);
      }
      ctx.lineWidth = Math.max(1, v.S * 0.003);
      ctx.strokeStyle = 'rgba(230,220,205,0.5)';
      ctx.stroke();
      run = [];
    };
    for (let i = 0; i <= steps; i++) {
      const a = A0 + ((A1 - A0) * i) / steps;
      const w = amt(a);
      if (w > 0.03) {
        // ふちは少し波うち、ところどころ垂れている
        const z = 0.006 + w * (0.1 + 0.012 * Math.sin(a * 41) + 0.008 * Math.sin(a * 17 + 1.3));
        run.push([Math.cos(a) * 1.005, Math.sin(a) * 1.005, z]);
      } else flush();
      void k;
    }
    flush();
    return x1 > x0 ? [x0 - 3, y0 - 3, x1 + 3, y1 + 3] : null;
  }

  // 鉄の玉（画面座標・半径 r）。coat: 0=銀色, 1=黒い液をまとった
  function drawBall(ctx, X, Y, r, coat, spikes) {
    if (spikes > 0) {
      ctx.fillStyle = '#060606';
      ctx.beginPath();
      const n = 14;
      for (let k = 0; k <= n * 2; k++) {
        const a = (k / (n * 2)) * Math.PI * 2;
        const rr = k % 2 === 0 ? r * (1 + 0.55 * spikes) : r * 0.95;
        const x = X + Math.cos(a) * rr,
          y = Y + Math.sin(a) * rr;
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
    }
    const g = ctx.createRadialGradient(X - r * 0.35, Y - r * 0.4, r * 0.05, X, Y, r);
    if (coat > 0.5) {
      g.addColorStop(0, '#9a9da2');
      g.addColorStop(0.18, '#2a2b2e');
      g.addColorStop(0.6, '#08080a');
      g.addColorStop(1, '#151516');
    } else {
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.15, '#e9ecef');
      g.addColorStop(0.5, '#8e959c');
      g.addColorStop(0.8, '#4c5257');
      g.addColorStop(1, '#a2a7ab');
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(X, Y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  function drawMagnet(ctx, v, m, t) {
    const C = magCorners(m);
    const P = C.pts;
    const zb = m.zb,
      zt = m.zt;
    const lw = Math.max(1, v.S * 0.0025);
    const ca = C.ca,
      sa = C.sa;
    ctx.lineJoin = 'round';
    if (m.stuck > 0.01) drawBeard(ctx, v, m, C, t || 0);
    if (m.ball) {
      const bx = m.x + m.ball.lx * ca,
        by = m.y + m.ball.lx * sa;
      const z = zb - 0.06;
      const s = v.s(by);
      drawBall(ctx, v.px(bx, by, z), v.py(bx, by, z), 0.055 * s, 1, 0.8);
    }
    // 目の位置（カメラ）
    const ey = -v.cosT / v.K;
    // 側面：見える面だけ（凸なので重ならない）
    const N = [
      [0, -1, 0, 1], // 前（ローカル -y）: 角 0,1
      [1, 0, 1, 2], // 右（+x）: 角 1,2
      [0, 1, 2, 3], // 奥（+y）: 角 2,3
      [-1, 0, 3, 0], // 左（-x）: 角 3,0
    ];
    let bestF = -2,
      bestFace = null;
    for (let f = 0; f < 4; f++) {
      const nlx = N[f][0],
        nly = N[f][1];
      const nx = nlx * ca - nly * sa,
        ny = nlx * sa + nly * ca;
      const a = P[N[f][2]],
        b = P[N[f][3]];
      const cx = (a[0] + b[0]) * 0.5,
        cy = (a[1] + b[1]) * 0.5;
      if (nx * (0 - cx) + ny * (ey - cy) <= 0) continue;
      quad(ctx, v, [
        [a[0], a[1], zb],
        [b[0], b[1], zb],
        [b[0], b[1], zt],
        [a[0], a[1], zt],
      ]);
      // 前面：手前の部屋と机を映す（上が明るく、下に机の明るい帯）
      const yTop = v.py(cx, cy, zt),
        yBot = v.py(cx, cy, zb);
      let g = ctx.createLinearGradient(0, yTop, 0, yBot);
      g.addColorStop(0, '#eef1f3');
      g.addColorStop(0.08, '#a9aeb3');
      g.addColorStop(0.35, '#6b7076');
      g.addColorStop(0.62, '#8b9096');
      g.addColorStop(0.8, '#c7c4bd');
      g.addColorStop(0.93, '#7a7d80');
      g.addColorStop(1, '#3b3d40');
      ctx.fillStyle = g;
      ctx.fill();
      const xl = v.px(a[0], a[1], zb),
        xr = v.px(b[0], b[1], zb);
      // 横方向の映り込み（左の窓が明るい）
      if (Math.abs(xr - xl) > 2) {
        g = ctx.createLinearGradient(xl, 0, xr, 0);
        g.addColorStop(0, 'rgba(255,255,255,0.32)');
        g.addColorStop(0.12, 'rgba(255,255,255,0.10)');
        g.addColorStop(0.3, 'rgba(255,255,255,0.0)');
        g.addColorStop(0.7, 'rgba(0,0,0,0.0)');
        g.addColorStop(0.88, 'rgba(255,236,210,0.12)');
        g.addColorStop(1, 'rgba(0,0,0,0.2)');
        ctx.fillStyle = g;
        ctx.fill();
      }
      // カメラに向いていない面ほど暗い。左を向いた面は窓の光で少し明るい
      const facing = -ny;
      const dark = Math.max(0, 0.5 * (1 - Math.max(0, facing)) - 0.14 * Math.max(0, -nx));
      if (dark > 0.01) {
        ctx.fillStyle = 'rgba(28,30,34,' + dark.toFixed(3) + ')';
        ctx.fill();
      }
      // 液がくっついていると、面の下のほうまで黒い液が這い上がる
      if (m.stuck > 0.01) {
        const st = m.stuck;
        ctx.beginPath();
        const nn = 8;
        for (let k = 0; k <= nn; k++) {
          const u = k / nn;
          const x = a[0] + (b[0] - a[0]) * u,
            y = a[1] + (b[1] - a[1]) * u;
          const z = zb + 0.03 * st * (0.55 + 0.45 * Math.sin(k * 2.3 + (t || 0) * 2 + f));
          const X = v.px(x, y, z),
            Y = v.py(x, y, z);
          if (k === 0) ctx.moveTo(X, Y);
          else ctx.lineTo(X, Y);
        }
        ctx.lineTo(v.px(b[0], b[1], zb - 0.002), v.py(b[0], b[1], zb - 0.002));
        ctx.lineTo(v.px(a[0], a[1], zb - 0.002), v.py(a[0], a[1], zb - 0.002));
        ctx.closePath();
        ctx.fillStyle = blackGloss(ctx, Math.min(xl, xr), Math.max(xl, xr) + 1, 0.97);
        ctx.fill();
      }
      if (facing > bestF) {
        bestF = facing;
        bestFace = [a, b];
      }
    }
    // 上面：天井の明かりを映して明るい
    quad(ctx, v, [
      [P[0][0], P[0][1], zt],
      [P[1][0], P[1][1], zt],
      [P[2][0], P[2][1], zt],
      [P[3][0], P[3][1], zt],
    ]);
    let x0 = 1e9,
      x1 = -1e9,
      yA = 1e9,
      yB = -1e9;
    for (let k = 0; k < 4; k++) {
      const X = v.px(P[k][0], P[k][1], zt),
        Y = v.py(P[k][0], P[k][1], zt);
      x0 = Math.min(x0, X);
      x1 = Math.max(x1, X);
      yA = Math.min(yA, Y);
      yB = Math.max(yB, Y);
    }
    let g = ctx.createLinearGradient(x0, yA, x1, yB);
    g.addColorStop(0, '#f6f8f9');
    g.addColorStop(0.5, '#d9dde0');
    g.addColorStop(1, '#a3a8ad');
    ctx.fillStyle = g;
    ctx.fill();
    // 角の面取りのハイライト
    if (bestFace) {
      const a = bestFace[0],
        b = bestFace[1];
      ctx.beginPath();
      ctx.moveTo(v.px(a[0], a[1], zt), v.py(a[0], a[1], zt));
      ctx.lineTo(v.px(b[0], b[1], zt), v.py(b[0], b[1], zt));
      ctx.lineWidth = lw * 1.2;
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(v.px(a[0], a[1], zb), v.py(a[0], a[1], zb));
      ctx.lineTo(v.px(b[0], b[1], zb), v.py(b[0], b[1], zb));
      ctx.lineWidth = lw;
      ctx.strokeStyle = 'rgba(20,20,22,0.6)';
      ctx.stroke();
    }

    // 木の棒（上面の中心から上へ）
    const s = v.s(m.y);
    const X = v.px(m.x, m.y, zt),
      Y = v.py(m.x, m.y, zt);
    const ra = m.rr * s;
    ctx.beginPath();
    ctx.ellipse(X, Y, ra * 1.25, ra * 1.25 * v.sinT, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(50,40,30,0.35)';
    ctx.fill();
    ctx.fillStyle = wood(ctx, X - ra, X + ra);
    ctx.beginPath();
    ctx.moveTo(X - ra, -10);
    ctx.lineTo(X - ra, Y);
    ctx.ellipse(X, Y, ra, ra * v.sinT, 0, Math.PI, 0, true);
    ctx.lineTo(X + ra, -10);
    ctx.closePath();
    ctx.fill();
    // 予備の磁石は持ち手に赤い印
    if (m.tag) {
      ctx.fillStyle = m.tag;
      ctx.fillRect(X - ra, Y - s * 0.16, ra * 2, s * 0.035);
    }
  }

  F74.View = View;
  F74.Scene = {
    drawBackground: drawBackground,
    buildFront: buildFront,
    drawMagnet: drawMagnet,
    magnetBox: magnetBox,
    drawWallFilm: drawWallFilm,
    drawBall: drawBall,
    blackGloss: blackGloss,
    R_OUT: R_OUT,
  };
})();
