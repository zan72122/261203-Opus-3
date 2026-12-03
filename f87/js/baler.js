'use strict';
// f87 — 縦型の段ボール圧縮機（ベーラー）
(function () {
  const F = window.F87;

  // 本体の位置（cm）。正面ローカル座標 x:0..120, y:0..290
  const B = (F.BALER = { X0: 90, X1: 210, Z0: 480, D: 100, H: 290 });
  B.W = B.X1 - B.X0;
  // 開口部（ローカル）
  B.up = { x0: 17, x1: 103, y0: 80, y1: 178 }; // 投入口
  B.lo = { x0: 17, x1: 103, y0: 8, y1: 72 }; // 取出し扉の内側
  B.inner = { x0: 17, x1: 103, back: 88 }; // 室内（奥行き）
  B.platenTop = 166; // 待機時の押し板の下面
  B.baleH = 55;
  B.floorY = 8;
  B.gateTravel = 88;
  B.gateY0 = 78;

  const BLUE = [38, 96, 170];
  const STEEL = [150, 155, 158];

  // 正面ローカル → ワールドpx
  const fx = (x, Z) => F.px(B.X0 + x, Z === undefined ? B.Z0 : Z);
  const fy = (y, Z) => F.py(y, Z === undefined ? B.Z0 : Z);
  F.balerFront = (x, y, Z) => [fx(x, Z), fy(y, Z)];

  // 正面平面に cm 座標（y上向き）で描くための変換
  function front(g, Z, fn) {
    const s = F.sc(Z);
    g.save();
    g.translate(F.px(B.X0, Z), F.py(0, Z));
    g.scale(s, -s);
    fn(g, s);
    g.restore();
  }

  function steel(g, x0, y0, x1, y1, c, opt) {
    opt = opt || {};
    const gr = g.createLinearGradient(0, y1, 0, y0);
    gr.addColorStop(0, F.col(c, opt.top || 1.12));
    gr.addColorStop(1, F.col(c, opt.bot || 0.86));
    g.fillStyle = gr;
    g.fillRect(x0, y0, x1 - x0, y1 - y0);
    const e = opt.bevel === undefined ? 0.8 : opt.bevel;
    if (e > 0) {
      g.fillStyle = 'rgba(255,255,255,0.28)';
      g.fillRect(x0, y1 - e, x1 - x0, e);
      g.fillStyle = 'rgba(255,255,255,0.12)';
      g.fillRect(x0, y0, e, y1 - y0);
      g.fillStyle = 'rgba(0,0,0,0.3)';
      g.fillRect(x0, y0, x1 - x0, e);
      g.fillStyle = 'rgba(0,0,0,0.18)';
      g.fillRect(x1 - e, y0, e, y1 - y0);
    }
  }

  function bolt(g, x, y, r) {
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.beginPath();
    g.arc(x + 0.25, y - 0.25, r, 0, Math.PI * 2);
    g.fill();
    const gr = g.createRadialGradient(x - r * 0.3, y + r * 0.3, 0, x, y, r);
    gr.addColorStop(0, '#d7dade');
    gr.addColorStop(1, '#6b7075');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }

  function wear(g, r, x0, y0, x1, y1, n) {
    for (let i = 0; i < n; i++) {
      const x = F.rr(r, x0, x1),
        y = F.rr(r, y0, y1);
      g.fillStyle = r() < 0.5 ? 'rgba(200,205,210,0.35)' : 'rgba(20,20,25,0.25)';
      g.fillRect(x, y, F.rr(r, 0.3, 2.5), F.rr(r, 0.15, 0.4));
    }
  }

  function hazard(g, x0, y0, x1, y1, step) {
    g.save();
    g.beginPath();
    g.rect(x0, y0, x1 - x0, y1 - y0);
    g.clip();
    g.fillStyle = '#e8b818';
    g.fillRect(x0, y0, x1 - x0, y1 - y0);
    g.fillStyle = '#1d1d1d';
    const h = y1 - y0;
    for (let x = x0 - h; x < x1 + h; x += step * 2) {
      g.beginPath();
      g.moveTo(x, y0);
      g.lineTo(x + step, y0);
      g.lineTo(x + step + h, y1);
      g.lineTo(x + h, y1);
      g.closePath();
      g.fill();
    }
    g.restore();
    g.fillStyle = 'rgba(255,255,255,0.18)';
    g.fillRect(x0, y1 - 0.6, x1 - x0, 0.6);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(x0, y0, x1 - x0, 0.6);
  }

  function warnTriangle(g, x, y, s) {
    // y上向き座標
    g.fillStyle = '#1d1d1d';
    g.beginPath();
    g.moveTo(x, y + s * 0.95);
    g.lineTo(x + s * 0.55, y);
    g.lineTo(x - s * 0.55, y);
    g.closePath();
    g.fill();
    g.fillStyle = '#f1c21b';
    g.beginPath();
    g.moveTo(x, y + s * 0.78);
    g.lineTo(x + s * 0.42, y + s * 0.08);
    g.lineTo(x - s * 0.42, y + s * 0.08);
    g.closePath();
    g.fill();
    g.fillStyle = '#1d1d1d';
    g.fillRect(x - s * 0.045, y + s * 0.28, s * 0.09, s * 0.34);
    g.fillRect(x - s * 0.045, y + s * 0.16, s * 0.09, s * 0.08);
  }

  function crushSticker(g, x, y, w, h) {
    // 手を挟まれる注意（文字なしのピクト）
    g.fillStyle = '#f1c21b';
    g.fillRect(x, y, w, h);
    g.strokeStyle = '#1d1d1d';
    g.lineWidth = 0.6;
    g.strokeRect(x + 0.6, y + 0.6, w - 1.2, h - 1.2);
    g.fillStyle = '#1d1d1d';
    // 押し板
    g.fillRect(x + w * 0.2, y + h * 0.62, w * 0.6, h * 0.12);
    g.fillRect(x + w * 0.46, y + h * 0.74, w * 0.08, h * 0.16);
    // 下向き矢印
    g.beginPath();
    g.moveTo(x + w * 0.5, y + h * 0.5);
    g.lineTo(x + w * 0.38, y + h * 0.58);
    g.lineTo(x + w * 0.62, y + h * 0.58);
    g.closePath();
    g.fill();
    // 手
    g.beginPath();
    g.ellipse(x + w * 0.5, y + h * 0.3, w * 0.22, h * 0.1, 0, 0, Math.PI * 2);
    g.fill();
    for (let i = 0; i < 4; i++) g.fillRect(x + w * (0.3 + i * 0.11), y + h * 0.33, w * 0.07, h * 0.15);
    g.fillRect(x + w * 0.1, y + h * 0.15, w * 0.8, h * 0.05);
  }

  // ------------------------------------------------------------
  // 本体（静的・スプライト化）
  // ------------------------------------------------------------
  F.drawBalerBody = function (g) {
    const r = F.rng(4242);
    const Z = B.Z0;
    const X0 = B.X0;
    const zb = Z + B.D;

    // 床の影・接地
    {
      const pts = [F.P(X0 - 8, 0, Z - 6), F.P(B.X1 + 30, 0, Z - 6), F.P(B.X1 + 30, 0, zb + 10), F.P(X0 - 40, 0, zb + 10)];
      g.fillStyle = 'rgba(20,18,15,0.3)';
      F.poly(g, pts);
      g.fill();
      const pts2 = [F.P(X0 - 4, 0, Z - 2), F.P(B.X1 + 4, 0, Z - 2), F.P(B.X1 + 4, 0, zb), F.P(X0 - 4, 0, zb)];
      g.fillStyle = 'rgba(10,8,6,0.4)';
      F.poly(g, pts2);
      g.fill();
    }

    // 左側面（X = X0）
    {
      const top = 268;
      const pts = [F.P(X0, top, Z), F.P(X0, top, zb), F.P(X0, 0, zb), F.P(X0, 0, Z)];
      const gr = g.createLinearGradient(pts[0][0], 0, pts[1][0], 0);
      gr.addColorStop(0, F.col(BLUE, 0.7));
      gr.addColorStop(1, F.col(BLUE, 0.52));
      g.fillStyle = gr;
      F.poly(g, pts);
      g.fill();
      // 補強リブ
      for (const zz of [Z + 30, Z + 68]) {
        const a = F.P(X0 - 3, top - 4, zz),
          b = F.P(X0 - 3, 6, zz + 8);
        const a2 = F.P(X0 - 3, top - 4, zz + 8);
        g.fillStyle = F.col(BLUE, 0.62);
        F.poly(g, [a, a2, b, F.P(X0 - 3, 6, zz)]);
        g.fill();
        g.fillStyle = 'rgba(255,255,255,0.12)';
        g.fillRect(a[0], a[1], 1.2, b[1] - a[1]);
      }
      // 汚れ
      const gd = g.createLinearGradient(0, F.py(40, Z), 0, F.py(0, Z));
      gd.addColorStop(0, 'rgba(20,15,10,0)');
      gd.addColorStop(1, 'rgba(20,15,10,0.35)');
      g.fillStyle = gd;
      F.poly(g, [F.P(X0, 40, Z), F.P(X0, 40, zb), F.P(X0, 0, zb), F.P(X0, 0, Z)]);
      g.fill();
      // 上部の梁の側面
      const ch = [F.P(X0 - 4, 290, Z - 2), F.P(X0 - 4, 290, zb), F.P(X0 - 4, 268, zb), F.P(X0 - 4, 268, Z - 2)];
      g.fillStyle = F.col([40, 48, 60], 0.75);
      F.poly(g, ch);
      g.fill();
    }

    // 油圧ユニット（左側の下）
    {
      const ux0 = X0 - 30,
        ux1 = X0 - 1,
        uz0 = Z + 18,
        uz1 = Z + 82,
        uy = 62;
      // 側面（左）
      g.fillStyle = '#4b5056';
      F.poly(g, [F.P(ux0, uy, uz0), F.P(ux0, uy, uz1), F.P(ux0, 0, uz1), F.P(ux0, 0, uz0)]);
      g.fill();
      // 上面
      g.fillStyle = '#7a8087';
      F.poly(g, [F.P(ux0, uy, uz1), F.P(ux1, uy, uz1), F.P(ux1, uy, uz0), F.P(ux0, uy, uz0)]);
      g.fill();
      // 正面
      const a = F.P(ux0, uy, uz0),
        b = F.P(ux1, 0, uz0);
      const gr = g.createLinearGradient(0, a[1], 0, b[1]);
      gr.addColorStop(0, '#6a7077');
      gr.addColorStop(1, '#41464c');
      g.fillStyle = gr;
      g.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
      g.fillStyle = 'rgba(255,255,255,0.2)';
      g.fillRect(a[0], a[1], b[0] - a[0], 1);
      // 油面計
      const lv = F.P(ux0 + 8, 40, uz0),
        lv2 = F.P(ux0 + 12, 20, uz0);
      g.fillStyle = '#2a2a2a';
      g.fillRect(lv[0], lv[1], lv2[0] - lv[0], lv2[1] - lv[1]);
      g.fillStyle = '#c9a43a';
      g.fillRect(lv[0] + 0.6, lv[1] + (lv2[1] - lv[1]) * 0.4, lv2[0] - lv[0] - 1.2, (lv2[1] - lv[1]) * 0.55);
      // モーター（横置き円筒・冷却フィン）
      const mz0 = uz0 + 6,
        mz1 = uz1 - 8,
        mx = (ux0 + ux1) / 2,
        mr = 11,
        my = uy + mr;
      const c0 = F.P(mx, my, mz0);
      const s0 = F.sc(mz0);
      // 胴（奥行き方向）
      const c1 = F.P(mx, my, mz1);
      const s1 = F.sc(mz1);
      g.fillStyle = '#3f4a57';
      F.poly(g, [
        [c0[0] - mr * s0, c0[1]],
        [c1[0] - mr * s1, c1[1]],
        [c1[0] + mr * s1, c1[1]],
        [c0[0] + mr * s0, c0[1]],
        [c0[0] + mr * s0, c0[1] - mr * s0],
        [c0[0] - mr * s0, c0[1] - mr * s0],
      ]);
      g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.35)';
      g.lineWidth = 0.8;
      for (let k = 1; k < 9; k++) {
        const zz = F.lerp(mz0, mz1, k / 9);
        const p = F.P(mx, my + mr, zz);
        const q = F.P(mx - mr, my, zz);
        g.beginPath();
        g.moveTo(p[0], p[1]);
        g.lineTo(q[0], q[1]);
        g.stroke();
      }
      // 正面の円（ファンカバー）
      const gr2 = g.createRadialGradient(c0[0] - mr * s0 * 0.3, c0[1] - mr * s0 * 0.3, 0, c0[0], c0[1], mr * s0);
      gr2.addColorStop(0, '#6b7887');
      gr2.addColorStop(1, '#303943');
      g.fillStyle = gr2;
      g.beginPath();
      g.arc(c0[0], c0[1], mr * s0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.5)';
      g.lineWidth = 0.7;
      for (let k = 1; k < 4; k++) {
        g.beginPath();
        g.arc(c0[0], c0[1], mr * s0 * (k / 4), 0, Math.PI * 2);
        g.stroke();
      }
      // 油圧ホース（ユニット→シリンダー）
      g.lineCap = 'round';
      for (const [dz, w] of [
        [0, 3.4],
        [10, 3.0],
      ]) {
        const p0 = F.P(ux1 - 6, uy, uz0 + 20 + dz);
        const p1 = F.P(X0 - 8, 150, Z + 40 + dz);
        const p2 = F.P(X0 - 6, 270, Z + 30 + dz);
        const p3 = F.P(B.X0 + 45, 300, Z + 30 + dz);
        g.strokeStyle = '#151515';
        g.lineWidth = w * F.sc(Z + 40);
        g.beginPath();
        g.moveTo(p0[0], p0[1]);
        g.bezierCurveTo(p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]);
        g.stroke();
        g.strokeStyle = 'rgba(255,255,255,0.18)';
        g.lineWidth = 0.8;
        g.beginPath();
        g.moveTo(p0[0] - 1, p0[1]);
        g.bezierCurveTo(p1[0] - 1, p1[1], p2[0] - 1, p2[1], p3[0] - 1, p3[1] - 1);
        g.stroke();
      }
      g.lineCap = 'butt';
    }

    // 正面
    front(g, Z, (g) => {
      // ベース
      steel(g, -2, 0, 122, 8, [45, 52, 60]);
      // 柱
      steel(g, 0, 7, 14, 268, BLUE);
      steel(g, 106, 7, 120, 268, BLUE);
      // ガイドレール（ゲート用）
      for (const gx of [13, 104]) {
        steel(g, gx, 78, gx + 3, 272, STEEL, { bevel: 0.4 });
      }
      // 中桟
      steel(g, 14, 72, 106, 80, BLUE);
      // 上部カバー
      steel(g, 14, 178, 106, 268, BLUE);
      // 上部カバーの補強線
      g.fillStyle = 'rgba(0,0,0,0.18)';
      g.fillRect(14, 222, 92, 0.6);
      g.fillStyle = 'rgba(255,255,255,0.15)';
      g.fillRect(14, 221.4, 92, 0.6);
      // 開口部の縁（奥行きの見える内側の縁）
      g.fillStyle = 'rgba(10,15,25,0.55)';
      g.fillRect(14, 80, 3, 98);
      g.fillRect(103, 80, 3, 98);
      g.fillRect(14, 175, 92, 3);
      g.fillStyle = 'rgba(10,15,25,0.55)';
      g.fillRect(14, 8, 3, 64);
      g.fillRect(103, 8, 3, 64);
      g.fillRect(14, 70, 92, 2);
      // 天井の梁（クロスヘッド）
      steel(g, -4, 268, 124, 290, [44, 52, 64], { top: 1.25 });
      for (let x = 4; x < 120; x += 14) bolt(g, x, 279, 1.3);
      // ボルト（柱）
      for (const bx of [4, 10, 110, 116]) for (const by of [20, 100, 160, 250]) bolt(g, bx, by, 0.9);
      // 注意ステッカー
      warnTriangle(g, 7, 236, 9);
      warnTriangle(g, 113, 236, 9);
      // 使い込み
      wear(g, r, 0, 8, 14, 268, 40);
      wear(g, r, 106, 8, 120, 268, 40);
      wear(g, r, 14, 72, 106, 80, 24);
      wear(g, r, 14, 178, 106, 268, 40);
      // 中桟の上にたまった紙くず
      g.fillStyle = 'rgba(205,170,120,0.8)';
      for (let i = 0; i < 26; i++) g.fillRect(F.rr(r, 15, 104), 79.4, F.rr(r, 0.5, 2.5), F.rr(r, 0.3, 0.8));
      // 下部の汚れ
      const gd = g.createLinearGradient(0, 0, 0, 40);
      gd.addColorStop(0, 'rgba(15,12,8,0.4)');
      gd.addColorStop(1, 'rgba(15,12,8,0)');
      g.fillStyle = gd;
      g.fillRect(0, 0, 14, 40);
      g.fillRect(106, 0, 14, 40);
    });

    // シリンダー（上）
    {
      const zc = Z + 44;
      front(g, zc, (g) => {
        const gr = g.createLinearGradient(42, 0, 78, 0);
        gr.addColorStop(0, '#5d636a');
        gr.addColorStop(0.3, '#c7ccd1');
        gr.addColorStop(0.55, '#8e959c');
        gr.addColorStop(1, '#4a5056');
        g.fillStyle = gr;
        g.fillRect(43, 290, 34, 46);
        g.fillStyle = '#3a4048';
        g.fillRect(40, 334, 40, 5);
        g.fillRect(40, 290, 40, 4);
        for (const bx of [44, 76]) {
          g.fillStyle = '#9aa0a6';
          g.fillRect(bx - 1, 288, 2, 52);
        }
      });
      // ケーブル（天井へ）
      const p0 = F.P(B.X1 - 14, 290, Z + 60),
        p1 = F.P(B.X1 - 14, F.ROOM.ceilY, Z + 60);
      g.fillStyle = '#1e1e1e';
      g.fillRect(p0[0] - 1.6, p1[1], 3.2, p0[1] - p1[1]);
    }

    // 操作盤（右前に張り出し）
    {
      const cx0 = B.X1 - 4,
        cx1 = B.X1 + 26,
        cz = Z - 12,
        cy0 = 118,
        cy1 = 182;
      // 左側面
      g.fillStyle = '#8f9396';
      F.poly(g, [F.P(cx0, cy1, cz), F.P(cx0, cy1, Z), F.P(cx0, cy0, Z), F.P(cx0, cy0, cz)]);
      g.fill();
      // 上面
      g.fillStyle = '#d5d8da';
      F.poly(g, [F.P(cx0, cy1, Z), F.P(cx1, cy1, Z), F.P(cx1, cy1, cz), F.P(cx0, cy1, cz)]);
      g.fill();
      // 正面
      const a = F.P(cx0, cy1, cz),
        b = F.P(cx1, cy0, cz);
      const gr = g.createLinearGradient(0, a[1], 0, b[1]);
      gr.addColorStop(0, '#d9dcde');
      gr.addColorStop(1, '#a9adb0');
      g.fillStyle = gr;
      g.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
      g.strokeStyle = 'rgba(0,0,0,0.3)';
      g.lineWidth = 0.8;
      g.strokeRect(a[0] + 0.4, a[1] + 0.4, b[0] - a[0] - 0.8, b[1] - a[1] - 0.8);
      // 配線
      const w0 = F.P(cx0 + 8, cy0, cz + 6),
        w1 = F.P(cx0 + 8, 20, Z - 2);
      g.strokeStyle = '#1b1b1b';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(w0[0], w0[1]);
      g.quadraticCurveTo(w0[0] - 4, (w0[1] + w1[1]) / 2, w1[0] - 6, w1[1]);
      g.stroke();
      B.panel = { x0: cx0, x1: cx1, y0: cy0, y1: cy1, z: cz };
    }
  };

  // ------------------------------------------------------------
  // ゲート（格子の投入扉）テクスチャ
  // ------------------------------------------------------------
  F.makeGateTex = function (res) {
    const W = 92,
      H = 102;
    const c = F.canvas(W * res, H * res);
    const g = c.getContext('2d');
    g.scale(res, res);
    const bar = (x, y, w, h, vertical) => {
      const gr = vertical ? g.createLinearGradient(x, 0, x + w, 0) : g.createLinearGradient(0, y, 0, y + h);
      gr.addColorStop(0, '#5f666c');
      gr.addColorStop(0.35, '#dfe3e6');
      gr.addColorStop(0.7, '#9aa1a7');
      gr.addColorStop(1, '#50565c');
      g.fillStyle = gr;
      g.fillRect(x, y, w, h);
    };
    // 縦格子
    for (let x = 9; x < W - 6; x += 7.4) bar(x, 4, 1.8, H - 14, true);
    // 枠
    bar(0, 0, W, 4.5, false);
    bar(0, 47, W, 3.2, false);
    bar(0, 0, 4.5, H, true);
    bar(W - 4.5, 0, 4.5, H, true);
    // 下の黄黒帯（上下反転なしの y下向き座標）
    g.save();
    g.beginPath();
    g.rect(0, H - 10, W, 10);
    g.clip();
    g.fillStyle = '#e8b818';
    g.fillRect(0, H - 10, W, 10);
    g.fillStyle = '#1d1d1d';
    for (let x = -10; x < W + 10; x += 10) {
      g.beginPath();
      g.moveTo(x, H - 10);
      g.lineTo(x + 5, H - 10);
      g.lineTo(x + 15, H);
      g.lineTo(x + 10, H);
      g.closePath();
      g.fill();
    }
    g.restore();
    g.fillStyle = 'rgba(255,255,255,0.3)';
    g.fillRect(0, H - 10, W, 0.6);
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.fillRect(0, H - 0.6, W, 0.6);
    // 取っ手
    g.fillStyle = '#333';
    g.fillRect(30, H - 16, 2, 6);
    g.fillRect(60, H - 16, 2, 6);
    bar(28, H - 17.5, 36, 2.6, false);
    return { c, W, H };
  };

  // ------------------------------------------------------------
  // 取出し扉テクスチャ（外側・内側）
  // ------------------------------------------------------------
  F.makeDoorTex = function (res) {
    const W = 92,
      H = 68;
    const r = F.rng(99);
    const c = F.canvas(W * res, H * res);
    const g = c.getContext('2d');
    g.scale(res, res);
    const gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, F.col(BLUE, 1.12));
    gr.addColorStop(1, F.col(BLUE, 0.85));
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
    // 縁取り
    g.fillStyle = 'rgba(255,255,255,0.25)';
    g.fillRect(0, 0, W, 0.8);
    g.fillRect(0, 0, 0.8, H);
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(0, H - 0.8, W, 0.8);
    g.fillRect(W - 0.8, 0, 0.8, H);
    // プレス成形の凹凸
    g.strokeStyle = 'rgba(0,0,0,0.25)';
    g.lineWidth = 0.6;
    g.strokeRect(8, 7, W - 22, H - 14);
    g.strokeStyle = 'rgba(255,255,255,0.18)';
    g.strokeRect(8.6, 7.6, W - 22, H - 14);
    // 蝶番（右側）
    for (const hy of [10, H - 18]) {
      const hg = g.createLinearGradient(W - 4, 0, W + 1, 0);
      hg.addColorStop(0, '#4a5056');
      hg.addColorStop(0.6, '#aab0b6');
      hg.addColorStop(1, '#3c4248');
      g.fillStyle = hg;
      g.fillRect(W - 4, hy, 5, 8);
      g.fillStyle = '#5f666c';
      g.fillRect(W - 12, hy + 1, 9, 6);
      g.fillStyle = '#c3c8cc';
      g.beginPath();
      g.arc(W - 7, hy + 4, 0.8, 0, Math.PI * 2);
      g.fill();
    }
    // ロックハンドル（左側）
    {
      const hx = 9,
        hy = H / 2;
      g.fillStyle = '#3a3f44';
      g.fillRect(hx - 3, hy - 9, 6, 18);
      const lg = g.createLinearGradient(hx - 1.5, 0, hx + 1.5, 0);
      lg.addColorStop(0, '#6b7177');
      lg.addColorStop(0.5, '#e1e4e6');
      lg.addColorStop(1, '#5a6066');
      g.fillStyle = lg;
      g.fillRect(hx - 1.4, hy - 22, 2.8, 24);
      g.fillStyle = '#c4271f';
      g.beginPath();
      g.arc(hx, hy - 22, 2.6, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.4)';
      g.beginPath();
      g.arc(hx - 0.8, hy - 22.8, 0.9, 0, Math.PI * 2);
      g.fill();
    }
    // 注意ステッカー（上下反転していない y下向き座標）
    g.save();
    g.translate(W - 30, 40);
    g.scale(1, -1);
    crushSticker(g, 0, -16, 13, 16);
    g.restore();
    wear(g, r, 0, 0, W, H, 70);
    const gd = g.createLinearGradient(0, H - 16, 0, H);
    gd.addColorStop(0, 'rgba(15,12,8,0)');
    gd.addColorStop(1, 'rgba(15,12,8,0.35)');
    g.fillStyle = gd;
    g.fillRect(0, H - 16, W, 16);

    const ci = F.canvas(W * res, H * res);
    const gi = ci.getContext('2d');
    gi.scale(res, res);
    gi.fillStyle = '#3d4650';
    gi.fillRect(0, 0, W, H);
    gi.fillStyle = 'rgba(0,0,0,0.25)';
    for (const x of [20, 46, 72]) gi.fillRect(x, 0, 4, H);
    gi.fillStyle = 'rgba(190,150,100,0.25)';
    for (let i = 0; i < 60; i++) gi.fillRect(F.rr(r, 0, W), F.rr(r, H * 0.6, H), F.rr(r, 0.5, 2), 0.4);
    return { out: c, inn: ci, W, H };
  };

  // 扉：ヒンジは正面ローカル x=106（右）。angle 0=閉 → 約1.65rad まで開く
  F.drawDoor = function (ctx, tex, angle, ds) {
    const W = tex.W,
      H = tex.H;
    const Xh = B.X0 + 106,
      Zh = B.Z0 - 1.5;
    const y0 = 6,
      y1 = y0 + H;
    if (angle < 0.002) {
      const s = F.sc(Zh);
      ctx.drawImage(tex.out, F.px(Xh - W, Zh), F.py(y1, Zh), W * s, H * s);
      return;
    }
    const ca = Math.cos(angle),
      sa = Math.sin(angle);
    const pt = (u) => [Xh - u * ca, Zh - u * sa];
    const pa = pt(0),
      pb = pt(W);
    const xa = F.px(pa[0], pa[1]),
      xb = F.px(pb[0], pb[1]);
    const outside = xb < xa;
    const img = outside ? tex.out : tex.inn;
    const n = F.clamp(Math.ceil((Math.abs(xb - xa) * ds) / 1.5), 2, 50);
    for (let i = 0; i < n; i++) {
      const u0 = (W * i) / n,
        u1 = (W * (i + 1)) / n;
      const p0 = pt(u0),
        p1 = pt(u1);
      const x0 = F.px(p0[0], p0[1]),
        x1 = F.px(p1[0], p1[1]);
      const zm = (p0[1] + p1[1]) / 2;
      const top = F.py(y1, zm),
        bot = F.py(y0, zm);
      const l = Math.min(x0, x1);
      const sx = outside ? img.width * (1 - (i + 1) / n) : (img.width * i) / n;
      ctx.drawImage(img, sx, 0, img.width / n, img.height, l - 0.3, top, Math.abs(x1 - x0) + 0.6, bot - top);
    }
    // 陰影（角度で暗く）
    const shade = outside ? F.clamp(angle / 1.3, 0, 1) * 0.3 : 0.18;
    ctx.fillStyle = `rgba(0,0,0,${shade})`;
    F.poly(ctx, [F.P(pa[0], y1, pa[1]), F.P(pb[0], y1, pb[1]), F.P(pb[0], y0, pb[1]), F.P(pa[0], y0, pa[1])]);
    ctx.fill();
    // 扉の厚み（端面）
    const e0 = F.P(pb[0], y1, pb[1]),
      e1 = F.P(pb[0], y0, pb[1]);
    ctx.fillStyle = '#26303a';
    ctx.fillRect(e0[0] - 1.2, e0[1], 2.4, e1[1] - e0[1]);
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(e0[0] - 1.2, e0[1], 0.8, e1[1] - e0[1]);
  };

  // ゲート描画 open:0..1
  F.drawGate = function (ctx, tex, open) {
    const Zg = B.Z0 - 3;
    const s = F.sc(Zg);
    const y0 = 78 + open * B.gateTravel;
    const x = F.px(B.X0 + 14, Zg),
      y = F.py(y0 + tex.H, Zg);
    ctx.drawImage(tex.c, x, y, tex.W * s, tex.H * s);
  };

  // ------------------------------------------------------------
  // 室内（押し板・中身）
  // ------------------------------------------------------------
  F.drawInterior = function (ctx, st) {
    const Z = B.Z0;
    const xi0 = B.X0 + B.inner.x0,
      xi1 = B.X0 + B.inner.x1;
    const zb = Z + B.inner.back;
    // クリップ：二つの開口
    ctx.save();
    ctx.beginPath();
    for (const o of [B.up, B.lo]) {
      const a = F.P(B.X0 + o.x0, o.y1, Z),
        b = F.P(B.X0 + o.x1, o.y0, Z);
      ctx.rect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
    }
    ctx.clip();
    // 奥の壁
    {
      const a = F.P(xi0, 280, zb),
        b = F.P(xi1, 0, zb);
      const gr = ctx.createLinearGradient(0, a[1], 0, b[1]);
      gr.addColorStop(0, '#1d2024');
      gr.addColorStop(0.6, '#34373a');
      gr.addColorStop(1, '#2a2724');
      ctx.fillStyle = gr;
      ctx.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
      // バンド通しの溝
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      for (const u of [0.2, 0.5, 0.8]) {
        const p = F.P(F.lerp(xi0, xi1, u), 280, zb);
        ctx.fillRect(p[0] - 1, a[1], 2, b[1] - a[1]);
      }
    }
    // 床
    {
      const pts = [F.P(xi0, B.floorY, Z), F.P(xi1, B.floorY, Z), F.P(xi1, B.floorY, zb), F.P(xi0, B.floorY, zb)];
      ctx.fillStyle = '#2e2b27';
      F.poly(ctx, pts);
      ctx.fill();
    }
    // 右の内壁（X = xi1）
    {
      const pts = [F.P(xi1, 280, Z), F.P(xi1, 280, zb), F.P(xi1, 0, zb), F.P(xi1, 0, Z)];
      const gr = ctx.createLinearGradient(pts[0][0], 0, pts[1][0], 0);
      gr.addColorStop(0, '#4b4f54');
      gr.addColorStop(1, '#2b2e31');
      ctx.fillStyle = gr;
      F.poly(ctx, pts);
      ctx.fill();
      // 擦れ傷（段ボールで磨かれた跡）
      ctx.strokeStyle = 'rgba(200,205,210,0.12)';
      ctx.lineWidth = 0.8;
      for (let k = 0; k < 7; k++) {
        const yy = 20 + k * 22;
        const p = F.P(xi1, yy, Z + 4),
          q = F.P(xi1, yy - 6, zb - 6);
        ctx.beginPath();
        ctx.moveTo(p[0], p[1]);
        ctx.lineTo(q[0], q[1]);
        ctx.stroke();
      }
    }
    // 室内の暗がり（上ほど暗い）
    // 中身
    if (st.drawContent) st.drawContent(ctx);
    // 押し板とロッド
    {
      const yb = st.platenY,
        yt = yb + 14;
      const zf = Z + 4;
      // ロッド
      const rx0 = B.X0 + 50,
        rx1 = B.X0 + 70,
        zr = Z + 44;
      const ra = F.P(rx0, 290, zr),
        rb = F.P(rx1, yt, zr);
      const gr = ctx.createLinearGradient(ra[0], 0, rb[0], 0);
      gr.addColorStop(0, '#6d747b');
      gr.addColorStop(0.3, '#f1f4f6');
      gr.addColorStop(0.55, '#a7aeb5');
      gr.addColorStop(1, '#565c62');
      ctx.fillStyle = gr;
      ctx.fillRect(ra[0], ra[1], rb[0] - ra[0], rb[1] - ra[1]);
      // 上面
      const tp = [F.P(xi0, yt, zf), F.P(xi1, yt, zf), F.P(xi1, yt, zb - 2), F.P(xi0, yt, zb - 2)];
      ctx.fillStyle = '#5b6066';
      F.poly(ctx, tp);
      ctx.fill();
      // ロッドの根元（上面に乗る）
      const fl = F.P(rx0 - 6, yt + 4, zr),
        fl2 = F.P(rx1 + 6, yt, zr);
      ctx.fillStyle = '#3c4248';
      ctx.fillRect(fl[0], fl[1], fl2[0] - fl[0], fl2[1] - fl[1]);
      // 正面（黄黒）
      front(ctx, zf, (g) => {
        steel(g, B.inner.x0, yb, B.inner.x1, yt, [70, 76, 82]);
        hazard(g, B.inner.x0 + 1, yb + 2, B.inner.x1 - 1, yt - 3, 4);
      });
    }
    // 開口部まわりの陰（奥行き感）
    {
      const a = F.P(B.X0 + B.up.x0, B.up.y1, Z),
        b = F.P(B.X0 + B.up.x1, B.up.y0, Z);
      const gr = ctx.createLinearGradient(0, a[1], 0, a[1] + 30);
      gr.addColorStop(0, 'rgba(0,0,0,0.45)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gr;
      ctx.fillRect(a[0], a[1], b[0] - a[0], 30);
    }
    ctx.restore();
  };

  // ------------------------------------------------------------
  // 操作盤の動く部分（ランプ・ボタン・圧力計）
  // ------------------------------------------------------------
  F.drawPanel = function (ctx, st, t) {
    const p = B.panel;
    if (!p) return;
    const z = p.z;
    const s = F.sc(z);
    const at = (x, y) => F.P(x, y, z);
    // 圧力計
    {
      const c = at((p.x0 + p.x1) / 2, 170);
      const R = 7.5 * s;
      ctx.fillStyle = '#2b2b2b';
      ctx.beginPath();
      ctx.arc(c[0], c[1], R + 1.2 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f5f3ec';
      ctx.beginPath();
      ctx.arc(c[0], c[1], R, 0, Math.PI * 2);
      ctx.fill();
      // 赤ゾーン
      ctx.strokeStyle = '#d4332a';
      ctx.lineWidth = 1.6 * s;
      ctx.beginPath();
      ctx.arc(c[0], c[1], R * 0.78, Math.PI * 0.05, Math.PI * 0.25);
      ctx.stroke();
      ctx.strokeStyle = '#222';
      ctx.lineWidth = Math.max(0.6, 0.3 * s);
      for (let i = 0; i <= 10; i++) {
        const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
        ctx.beginPath();
        ctx.moveTo(c[0] + Math.cos(a) * R * 0.62, c[1] + Math.sin(a) * R * 0.62);
        ctx.lineTo(c[0] + Math.cos(a) * R * 0.85, c[1] + Math.sin(a) * R * 0.85);
        ctx.stroke();
      }
      const a = Math.PI * 0.75 + F.clamp(st.pressure, 0, 1.05) * Math.PI * 1.5 + Math.sin(t * 40) * 0.02 * st.pressure;
      ctx.strokeStyle = '#c0281f';
      ctx.lineWidth = Math.max(1, 0.5 * s);
      ctx.beginPath();
      ctx.moveTo(c[0], c[1]);
      ctx.lineTo(c[0] + Math.cos(a) * R * 0.8, c[1] + Math.sin(a) * R * 0.8);
      ctx.stroke();
      ctx.fillStyle = '#222';
      ctx.beginPath();
      ctx.arc(c[0], c[1], 1.1 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.beginPath();
      ctx.arc(c[0] - R * 0.2, c[1] - R * 0.25, R * 0.55, Math.PI, Math.PI * 1.7);
      ctx.fill();
    }
    // ランプ（緑：電源、黄：運転中/満杯）
    const lamp = (x, y, rgb, on) => {
      const c = at(x, y);
      const R = 2.3 * s;
      ctx.fillStyle = '#333';
      ctx.beginPath();
      ctx.arc(c[0], c[1], R * 1.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = on ? `rgb(${rgb})` : `rgba(${rgb},0.35)`;
      ctx.beginPath();
      ctx.arc(c[0], c[1], R, 0, Math.PI * 2);
      ctx.fill();
      if (on) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.35;
        ctx.drawImage(F.glowW, c[0] - R * 3, c[1] - R * 3, R * 6, R * 6);
        ctx.globalAlpha = 1;
        ctx.restore();
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.beginPath();
        ctx.arc(c[0] - R * 0.3, c[1] - R * 0.3, R * 0.35, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    lamp(p.x0 + 7, 155, '90,230,110', true);
    lamp(p.x0 + 15, 155, '255,180,40', st.busy && Math.sin(t * 8) > 0);
    lamp(p.x0 + 23, 155, '255,70,50', st.full && Math.sin(t * 6) > -0.2);
    // ボタン：緑（開始）・赤（停止）・非常停止
    const btn = (x, y, R, rgb, glow) => {
      const c = at(x, y);
      const rr = R * s;
      ctx.fillStyle = '#2a2a2a';
      ctx.beginPath();
      ctx.arc(c[0], c[1], rr * 1.3, 0, Math.PI * 2);
      ctx.fill();
      const gr = ctx.createRadialGradient(c[0] - rr * 0.3, c[1] - rr * 0.4, 0, c[0], c[1], rr);
      gr.addColorStop(0, `rgb(${rgb.map((v) => Math.min(255, v + 80)).join(',')})`);
      gr.addColorStop(1, `rgb(${rgb.join(',')})`);
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(c[0], c[1] + (glow > 1 ? rr * 0.15 : 0), rr, 0, Math.PI * 2);
      ctx.fill();
      if (glow > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const gs = rr * (6 + 2 * Math.sin(t * 6));
        ctx.globalAlpha = Math.min(1, glow);
        ctx.drawImage(F.glowG, c[0] - gs, c[1] - gs, gs * 2, gs * 2);
        ctx.restore();
      }
    };
    btn(p.x0 + 9, 139, 3.4, [40, 160, 60], st.btnGlow);
    btn(p.x0 + 21, 139, 3.4, [190, 40, 35], 0);
    // 非常停止（黄色台座に赤キノコ）
    {
      const c = at(p.x0 + 15, 126);
      const R = 4.2 * s;
      ctx.fillStyle = '#e8b818';
      ctx.beginPath();
      ctx.arc(c[0], c[1], R * 1.45, 0, Math.PI * 2);
      ctx.fill();
      const gr = ctx.createRadialGradient(c[0] - R * 0.3, c[1] - R * 0.4, 0, c[0], c[1], R);
      gr.addColorStop(0, '#ff7a6a');
      gr.addColorStop(1, '#a3150f');
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(c[0], c[1], R, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  F.panelButtonPos = function () {
    const p = B.panel;
    return F.P(p.x0 + 9, 139, p.z);
  };
})();
