'use strict';
// 大型洗車機 — 車 (形状・塗装・ホイール・泥・泡・水滴・鏡面反射)
(function () {
  const C = G.car = {};
  const PX = G.CFG.CAR_PX;
  const OX = 285, OY = 225, CW = 570, CH = 240; // 車テクスチャ: ローカル x[-285,285] y[-225,15]
  C.OX = OX; C.OY = OY; C.CW = CW; C.CH = CH;
  C.WHEELS = [-160, 165];
  C.WR = 46;

  C.COLORS = [
    { name: 'red', hi: '#ff6b6b', base: '#d3192a', mid: '#a80f1d', lo: '#5c0710' },
    { name: 'blue', hi: '#6fb6ff', base: '#1d63d8', mid: '#1447a6', lo: '#0a2459' },
    { name: 'yellow', hi: '#ffe27a', base: '#f2b10c', mid: '#cf8a05', lo: '#7a4c02' },
    { name: 'green', hi: '#7af0c0', base: '#11a873', mid: '#0b7f55', lo: '#04432c' }
  ];

  // ---- 形状 ----
  function bodyPath() {
    const p = new Path2D();
    p.moveTo(-236, -22);
    p.lineTo(-250, -25);
    p.quadraticCurveTo(-263, -29, -263, -48);
    p.lineTo(-263, -92);
    p.quadraticCurveTo(-263, -114, -255, -128);
    p.lineTo(-240, -166);
    p.quadraticCurveTo(-229, -190, -200, -194);
    p.lineTo(8, -199);
    p.quadraticCurveTo(46, -199, 70, -179);
    p.lineTo(126, -131);
    p.quadraticCurveTo(138, -122, 160, -120);
    p.lineTo(222, -113);
    p.quadraticCurveTo(252, -109, 258, -91);
    p.lineTo(262, -58);
    p.quadraticCurveTo(263, -27, 246, -24);
    p.lineTo(217, -24);
    p.arc(165, -46, 56, 0.4, Math.PI - 0.4, true);
    p.lineTo(-108, -24);
    p.arc(-160, -46, 56, 0.4, Math.PI - 0.4, true);
    p.closePath();
    return p;
  }
  function glassPath() {
    const p = new Path2D();
    p.moveTo(-238, -133);
    p.lineTo(-224, -166);
    p.quadraticCurveTo(-215, -183, -194, -185);
    p.lineTo(4, -189);
    p.quadraticCurveTo(36, -189, 56, -172);
    p.lineTo(111, -133);
    p.closePath();
    return p;
  }
  C.body = bodyPath();
  C.glass = glassPath();

  // 上端・下端プロファイル (泡やトップブラシ用)
  (function profiles() {
    const c = G.mkCanvas(4, 4), x = c.getContext('2d');
    C.top = new Float32Array(286); C.bot = new Float32Array(286);
    for (let i = 0; i < 286; i++) {
      const lx = -285 + i * 2;
      let t = 99, b = -99;
      for (let y = -215; y <= 5; y += 1) {
        if (x.isPointInPath(C.body, lx, y)) { if (t === 99) t = y; b = y; }
      }
      C.top[i] = t; C.bot[i] = b;
    }
  })();
  C.topAt = function (lx) {
    const i = Math.round((lx + 285) / 2);
    if (i < 0 || i >= 286) return 99;
    return C.top[i];
  };
  C.botAt = function (lx) {
    const i = Math.round((lx + 285) / 2);
    if (i < 0 || i >= 286) return -99;
    return C.bot[i];
  };

  function lg(x, x0, y0, x1, y1, stops) {
    const g = x.createLinearGradient(x0, y0, x1, y1);
    for (const s of stops) g.addColorStop(s[0], s[1]);
    return g;
  }
  C.lg = lg;

  // ---- きれいな車体を描く ----
  function renderClean(col) {
    const c = G.mkCanvas(CW * PX, CH * PX), x = c.getContext('2d');
    x.setTransform(PX, 0, 0, PX, OX * PX, OY * PX);
    // タイヤハウス (暗い穴)
    for (const wx of C.WHEELS) {
      x.fillStyle = lg(x, 0, -100, 0, -20, [[0, '#050506'], [1, '#1b1b1e']]);
      x.beginPath(); x.arc(wx, -46, 55, Math.PI, 0); x.lineTo(wx + 55, -24); x.lineTo(wx - 55, -24); x.fill();
    }
    x.save();
    x.clip(C.body);
    // 塗装ベース
    x.fillStyle = lg(x, 0, -200, 0, -22, [[0, col.hi], [0.22, col.base], [0.42, col.base], [0.62, col.mid], [0.86, col.mid], [1, col.lo]]);
    x.fillRect(-290, -230, 580, 250);
    // 前後の丸み (端を暗く)
    x.fillStyle = lg(x, -265, 0, 265, 0, [[0, 'rgba(0,0,0,0.38)'], [0.07, 'rgba(0,0,0,0.08)'], [0.16, 'rgba(0,0,0,0)'], [0.86, 'rgba(0,0,0,0)'], [0.95, 'rgba(0,0,0,0.1)'], [1, 'rgba(0,0,0,0.4)']]);
    x.fillRect(-290, -230, 580, 250);
    // ボンネット上面の明るさ
    x.fillStyle = lg(x, 0, -124, 0, -104, [[0, 'rgba(255,255,255,0.32)'], [1, 'rgba(255,255,255,0)']]);
    x.beginPath(); x.moveTo(126, -134); x.lineTo(262, -120); x.lineTo(262, -100); x.lineTo(126, -114); x.fill();
    // 肩のハイライト (ベルトライン下)
    x.fillStyle = lg(x, 0, -130, 0, -104, [[0, 'rgba(255,255,255,0.0)'], [0.25, 'rgba(255,255,255,0.28)'], [0.7, 'rgba(255,255,255,0.06)'], [1, 'rgba(255,255,255,0)']]);
    x.fillRect(-290, -132, 580, 30);
    // キャラクターライン
    x.strokeStyle = 'rgba(255,255,255,0.45)'; x.lineWidth = 1.6;
    x.beginPath(); x.moveTo(-258, -99); x.quadraticCurveTo(0, -104, 250, -103); x.stroke();
    x.strokeStyle = 'rgba(0,0,0,0.22)'; x.lineWidth = 2.2;
    x.beginPath(); x.moveTo(-258, -96.5); x.quadraticCurveTo(0, -101.5, 250, -100.5); x.stroke();
    // 下部の陰
    x.fillStyle = lg(x, 0, -70, 0, -22, [[0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.42)']]);
    x.fillRect(-290, -70, 580, 50);
    // サイドスカート
    x.fillStyle = lg(x, 0, -36, 0, -22, [[0, '#2a2b2f'], [1, '#0e0e10']]);
    x.beginPath(); x.moveTo(-106, -35); x.lineTo(112, -35); x.lineTo(112, -20); x.lineTo(-106, -20); x.fill();
    // バンパー下部 (黒)
    x.fillStyle = '#18191c';
    x.beginPath(); x.moveTo(236, -46); x.lineTo(264, -48); x.lineTo(264, -20); x.lineTo(222, -20); x.lineTo(222, -30); x.closePath(); x.fill();
    x.beginPath(); x.moveTo(-264, -46); x.lineTo(-240, -44); x.lineTo(-224, -30); x.lineTo(-224, -20); x.lineTo(-264, -20); x.fill();
    x.fillStyle = 'rgba(255,255,255,0.12)'; x.fillRect(232, -45, 30, 2);
    // ホイールアーチのふち
    for (const wx of C.WHEELS) {
      x.strokeStyle = 'rgba(0,0,0,0.5)'; x.lineWidth = 5;
      x.beginPath(); x.arc(wx, -46, 58, Math.PI + 0.32, -0.32); x.stroke();
      x.strokeStyle = 'rgba(255,255,255,0.18)'; x.lineWidth = 1.5;
      x.beginPath(); x.arc(wx, -46, 61.5, Math.PI + 0.45, -0.45); x.stroke();
    }
    x.restore();

    // ガラス
    x.save();
    x.clip(C.glass);
    x.fillStyle = lg(x, 0, -190, 0, -132, [[0, '#2e4152'], [0.5, '#1a2733'], [1, '#0e161d']]);
    x.fillRect(-250, -200, 380, 80);
    // 車内 (うっすら: ヘッドレスト・ハンドル)
    x.fillStyle = 'rgba(70,80,95,0.55)';
    x.beginPath(); x.ellipse(-98, -158, 13, 17, -0.2, 0, Math.PI * 2); x.fill();
    x.beginPath(); x.ellipse(8, -160, 13, 17, -0.2, 0, Math.PI * 2); x.fill();
    x.strokeStyle = 'rgba(70,80,95,0.6)'; x.lineWidth = 4;
    x.beginPath(); x.arc(70, -148, 16, Math.PI * 0.9, Math.PI * 1.75); x.stroke();
    // 空の映りこみ
    x.fillStyle = 'rgba(190,225,255,0.22)';
    x.beginPath(); x.moveTo(-200, -189); x.lineTo(-120, -189); x.lineTo(-170, -133); x.lineTo(-240, -133); x.fill();
    x.beginPath(); x.moveTo(-10, -189); x.lineTo(40, -189); x.lineTo(-10, -133); x.lineTo(-60, -133); x.fill();
    x.fillStyle = 'rgba(190,225,255,0.12)';
    x.beginPath(); x.moveTo(-100, -189); x.lineTo(-80, -189); x.lineTo(-130, -133); x.lineTo(-150, -133); x.fill();
    x.restore();
    // ピラー
    x.fillStyle = '#121418';
    x.beginPath(); x.moveTo(-34, -190); x.lineTo(-20, -190); x.lineTo(-24, -132); x.lineTo(-38, -132); x.fill();
    x.save(); x.clip(C.body);
    x.fillStyle = lg(x, 0, -190, 0, -130, [[0, col.hi], [1, col.base]]);
    x.beginPath(); x.moveTo(-196, -186); x.lineTo(-170, -186); x.lineTo(-180, -132); x.lineTo(-212, -132); x.fill();
    x.restore();
    // ガラスの縁ゴム
    x.strokeStyle = '#0b0c0e'; x.lineWidth = 3; x.lineJoin = 'round';
    x.stroke(C.glass);
    x.strokeStyle = 'rgba(255,255,255,0.25)'; x.lineWidth = 1;
    x.beginPath(); x.moveTo(-238, -131); x.lineTo(111, -131); x.stroke();

    // ドアの継ぎ目
    x.save(); x.clip(C.body);
    x.strokeStyle = 'rgba(0,0,0,0.55)'; x.lineWidth = 1.4;
    x.beginPath();
    x.moveTo(-31, -132); x.lineTo(-29, -34);
    x.moveTo(118, -128); x.quadraticCurveTo(124, -80, 112, -34);
    x.moveTo(-170, -132); x.quadraticCurveTo(-176, -95, -166, -40);
    x.stroke();
    x.strokeStyle = 'rgba(255,255,255,0.18)'; x.lineWidth = 1;
    x.beginPath(); x.moveTo(-28, -130); x.lineTo(-26, -36); x.moveTo(121, -126); x.quadraticCurveTo(127, -80, 115, -36); x.stroke();
    // ドアハンドル
    for (const hx of [-6, -145]) {
      x.fillStyle = 'rgba(0,0,0,0.45)';
      x.beginPath(); x.ellipse(hx, -113, 15, 4.2, 0, 0, Math.PI * 2); x.fill();
      x.fillStyle = lg(x, 0, -118, 0, -108, [[0, col.hi], [1, col.mid]]);
      x.beginPath(); x.ellipse(hx + 1, -114, 13, 3, 0, 0, Math.PI * 2); x.fill();
      x.fillStyle = 'rgba(255,255,255,0.6)'; x.fillRect(hx - 8, -116.5, 14, 0.9);
    }
    // 給油口
    x.strokeStyle = 'rgba(0,0,0,0.4)'; x.lineWidth = 1.2;
    x.beginPath(); x.arc(-214, -108, 11, 0, Math.PI * 2); x.stroke();
    x.restore();

    // ミラー
    x.fillStyle = '#121316';
    x.beginPath(); x.moveTo(98, -134); x.lineTo(112, -134); x.lineTo(108, -126); x.lineTo(98, -126); x.fill();
    x.fillStyle = lg(x, 0, -152, 0, -128, [[0, col.hi], [0.6, col.base], [1, col.mid]]);
    x.beginPath(); x.moveTo(92, -148); x.quadraticCurveTo(104, -156, 122, -150); x.quadraticCurveTo(126, -138, 118, -131);
    x.lineTo(96, -131); x.quadraticCurveTo(88, -138, 92, -148); x.fill();
    x.fillStyle = 'rgba(255,255,255,0.45)';
    x.beginPath(); x.ellipse(106, -148, 9, 2.5, 0.1, 0, Math.PI * 2); x.fill();
    // ヘッドライト
    x.fillStyle = '#20242a';
    x.beginPath(); x.moveTo(224, -113); x.quadraticCurveTo(252, -110, 258, -95); x.lineTo(240, -92); x.quadraticCurveTo(228, -98, 224, -113); x.fill();
    x.fillStyle = lg(x, 225, -112, 258, -92, [[0, '#cfe6ff'], [0.45, '#ffffff'], [1, '#9fb8d0']]);
    x.beginPath(); x.moveTo(228, -111); x.quadraticCurveTo(250, -108, 255, -97); x.lineTo(242, -95); x.quadraticCurveTo(232, -100, 228, -111); x.fill();
    x.fillStyle = '#ffffff';
    x.beginPath(); x.arc(246, -101, 3.2, 0, Math.PI * 2); x.fill();
    // ウインカー
    x.fillStyle = '#ff9d1c';
    x.beginPath(); x.ellipse(196, -104, 7, 2.6, -0.08, 0, Math.PI * 2); x.fill();
    // テールランプ
    x.fillStyle = lg(x, 0, -128, 0, -98, [[0, '#ff5a4a'], [0.5, '#c4121d'], [1, '#7a0711']]);
    x.beginPath(); x.moveTo(-262, -124); x.lineTo(-247, -126); x.quadraticCurveTo(-243, -112, -247, -99); x.lineTo(-263, -98); x.fill();
    x.fillStyle = 'rgba(255,255,255,0.55)'; x.fillRect(-258, -121, 8, 2);
    // リフレクター
    x.fillStyle = '#b3141c'; x.fillRect(-262, -42, 10, 4);
    // フロントの小さなライト (フォグ)
    x.fillStyle = '#e8eef5'; x.beginPath(); x.ellipse(254, -41, 5, 3, 0, 0, Math.PI * 2); x.fill();
    // アンテナ
    x.fillStyle = '#16171a';
    x.beginPath(); x.moveTo(-160, -196); x.quadraticCurveTo(-150, -210, -140, -197); x.fill();
    // 屋根のつや (やわらかいハイライト)
    x.save(); x.clip(C.body);
    x.fillStyle = lg(x, 0, -200, 0, -186, [[0, 'rgba(255,255,255,0.55)'], [1, 'rgba(255,255,255,0)']]);
    x.fillRect(-240, -202, 320, 16);
    x.restore();
    return c;
  }

  // ---- ホイール (回転させて描く) ----
  function renderWheel() {
    const R = 48, c = G.mkCanvas(R * 2 * PX, R * 2 * PX), x = c.getContext('2d');
    x.setTransform(PX, 0, 0, PX, R * PX, R * PX);
    // タイヤ
    let g = x.createRadialGradient(0, 0, 28, 0, 0, 46);
    g.addColorStop(0, '#3a3b3f'); g.addColorStop(0.55, '#1c1d20'); g.addColorStop(0.9, '#111214'); g.addColorStop(1, '#060607');
    x.fillStyle = g; x.beginPath(); x.arc(0, 0, 46, 0, Math.PI * 2); x.fill();
    // サイドウォールの文字状の凹凸 (模様)
    x.strokeStyle = 'rgba(255,255,255,0.06)'; x.lineWidth = 2;
    for (let i = 0; i < 24; i++) {
      const a = i / 24 * Math.PI * 2;
      x.beginPath(); x.arc(0, 0, 39, a, a + 0.12); x.stroke();
    }
    x.strokeStyle = 'rgba(255,255,255,0.10)'; x.lineWidth = 1;
    x.beginPath(); x.arc(0, 0, 44, 0, Math.PI * 2); x.stroke();
    // リム
    g = x.createLinearGradient(-30, -30, 30, 30);
    g.addColorStop(0, '#f4f7fa'); g.addColorStop(0.45, '#aab3bd'); g.addColorStop(0.7, '#d7dde3'); g.addColorStop(1, '#6d757e');
    x.fillStyle = g; x.beginPath(); x.arc(0, 0, 31, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#2b2f35'; x.beginPath(); x.arc(0, 0, 27, 0, Math.PI * 2); x.fill();
    // スポーク (5本)
    for (let i = 0; i < 5; i++) {
      x.save(); x.rotate(i / 5 * Math.PI * 2);
      g = x.createLinearGradient(-6, 0, 6, 0);
      g.addColorStop(0, '#8d96a0'); g.addColorStop(0.5, '#f1f4f7'); g.addColorStop(1, '#7c858f');
      x.fillStyle = g;
      x.beginPath(); x.moveTo(-5, -6); x.lineTo(-7.5, -27); x.lineTo(7.5, -27); x.lineTo(5, -6); x.fill();
      x.restore();
    }
    g = x.createRadialGradient(-2, -2, 1, 0, 0, 9);
    g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#7d8690');
    x.fillStyle = g; x.beginPath(); x.arc(0, 0, 8.5, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#3a3f46';
    for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2 + 0.6; x.beginPath(); x.arc(Math.cos(a) * 12.5, Math.sin(a) * 12.5, 1.6, 0, Math.PI * 2); x.fill(); }
    return c;
  }
  function renderWheelMud() {
    const R = 48, c = G.mkCanvas(R * 2 * PX, R * 2 * PX), x = c.getContext('2d');
    x.setTransform(PX, 0, 0, PX, R * PX, R * PX);
    const r = G.rng(77);
    x.save(); x.beginPath(); x.arc(0, 0, 46.5, 0, Math.PI * 2); x.clip();
    x.fillStyle = 'rgba(92,62,34,0.9)'; x.beginPath(); x.arc(0, 0, 47, 0, Math.PI * 2); x.arc(0, 0, 33, 0, Math.PI * 2, true); x.fill();
    for (let i = 0; i < 70; i++) {
      const a = r() * Math.PI * 2, d = 10 + r() * 36, rr = 2 + r() * 7;
      x.fillStyle = `rgba(${80 + r() * 50 | 0},${55 + r() * 35 | 0},${28 + r() * 20 | 0},${0.5 + r() * 0.5})`;
      x.beginPath(); x.arc(Math.cos(a) * d, Math.sin(a) * d, rr, 0, Math.PI * 2); x.fill();
    }
    x.restore();
    return c;
  }
  C.wheelSpr = renderWheel();
  C.wheelMudSpr = renderWheelMud();
  C.renderClean = renderClean;
})();

// ---- 泥・泡・水滴・鏡面 ----
(function () {
  const C = G.car;
  const PX = G.CFG.CAR_PX, OX = C.OX, OY = C.OY, CW = C.CW, CH = C.CH;
  const lg = C.lg;

  // 泥テクスチャ (真っ茶色)。消しゴムで少しずつ消していく
  C.renderMud = function (seed) {
    const c = G.mkCanvas(CW * PX, CH * PX), x = c.getContext('2d');
    const r = G.rng(seed || 1234);
    x.setTransform(PX, 0, 0, PX, OX * PX, OY * PX);
    x.save();
    x.clip(C.body);
    x.fillStyle = lg(x, 0, -200, 0, -22, [[0, 'rgba(128,96,62,0.93)'], [0.35, 'rgba(112,80,48,0.97)'], [0.7, 'rgba(92,63,35,1)'], [1, 'rgba(66,44,24,1)']]);
    x.fillRect(-290, -230, 580, 250);
    // ムラ
    for (let i = 0; i < 160; i++) {
      const px = -265 + r() * 530, py = -200 + r() * 180, rr = 6 + r() * 26;
      const k = r();
      x.fillStyle = k < 0.5 ? `rgba(${70 + r() * 30 | 0},${46 + r() * 20 | 0},${24 + r() * 12 | 0},${0.25 + r() * 0.4})`
        : `rgba(${140 + r() * 40 | 0},${108 + r() * 30 | 0},${72 + r() * 24 | 0},${0.15 + r() * 0.3})`;
      x.beginPath(); x.ellipse(px, py, rr, rr * (0.5 + r() * 0.6), r() * 3, 0, Math.PI * 2); x.fill();
    }
    // 乾いた明るい泥 (上のほう)
    for (let i = 0; i < 60; i++) {
      const px = -250 + r() * 500, py = -195 + r() * 90, rr = 4 + r() * 14;
      x.fillStyle = `rgba(${165 + r() * 25 | 0},${135 + r() * 20 | 0},${98 + r() * 15 | 0},${0.18 + r() * 0.25})`;
      x.beginPath(); x.ellipse(px, py, rr * 1.6, rr * 0.7, r() * 0.6 - 0.3, 0, Math.PI * 2); x.fill();
    }
    // 泥はね (タイヤから放射状)
    for (const wx of C.WHEELS) {
      for (let i = 0; i < 260; i++) {
        const a = Math.PI + 0.15 + r() * (Math.PI - 0.3); // 上半分
        const d = 50 + Math.pow(r(), 1.6) * 150;
        const px = wx + Math.cos(a) * d * 1.3, py = -46 + Math.sin(a) * d * 0.75;
        const rr = 0.8 + r() * 4.5 * (1 - d / 220);
        x.fillStyle = `rgba(${55 + r() * 30 | 0},${36 + r() * 18 | 0},${18 + r() * 10 | 0},${0.6 + r() * 0.4})`;
        x.beginPath(); x.ellipse(px, py, rr * (1 + r()), rr, a, 0, Math.PI * 2); x.fill();
      }
    }
    // たれ (しずく状の筋)
    for (let i = 0; i < 46; i++) {
      const px = -255 + r() * 510, py = -190 + r() * 120, len = 12 + r() * 50, w = 1.6 + r() * 3.5;
      x.fillStyle = `rgba(${58 + r() * 25 | 0},${38 + r() * 15 | 0},${20 + r() * 8 | 0},${0.45 + r() * 0.4})`;
      x.beginPath(); x.moveTo(px - w / 2, py); x.lineTo(px + w / 2, py); x.lineTo(px + w * 0.4, py + len);
      x.arc(px, py + len, w * 0.75, 0, Math.PI); x.closePath(); x.fill();
    }
    // 細かい粒
    for (let i = 0; i < 900; i++) {
      const px = -265 + r() * 530, py = -205 + r() * 185;
      x.fillStyle = r() < 0.5 ? 'rgba(50,32,16,0.35)' : 'rgba(190,160,120,0.25)';
      x.fillRect(px, py, 0.8 + r() * 1.4, 0.8 + r() * 1.4);
    }
    // 下部はさらに濃く
    x.fillStyle = lg(x, 0, -80, 0, -22, [[0, 'rgba(50,32,16,0)'], [1, 'rgba(50,32,16,0.55)']]);
    x.fillRect(-290, -80, 580, 62);
    x.restore();
    // 窓は少しだけ薄く (ガラスの気配)
    x.save(); x.globalCompositeOperation = 'destination-out';
    x.globalAlpha = 0.14; x.fill(C.glass);
    x.restore();
    // ライト類も泥でくもる (少しだけ透ける)
    return c;
  };

  // 消しゴム (横すじのあるやわらかい帯)
  C.eraser = (function () {
    const w = 64, h = 128, c = G.mkCanvas(w, h), x = c.getContext('2d');
    const r = G.rng(99);
    for (let y = 0; y < h; y += 2) {
      const a = 0.55 + r() * 0.45;
      const g = x.createLinearGradient(0, 0, w, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.3, `rgba(0,0,0,${a})`);
      g.addColorStop(0.7, `rgba(0,0,0,${a})`); g.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = g; x.fillRect(0, y, w, 2);
    }
    return c;
  })();

  // 泥を消す: ローカル x を中心に幅 w、y0..y1、強さ k (0..1)
  C.erase = function (car, lx, y0, y1, w, k) {
    if (!car.mudCtx || k <= 0) return;
    const x = car.mudCtx;
    x.save();
    x.setTransform(PX, 0, 0, PX, OX * PX, OY * PX);
    x.globalCompositeOperation = 'destination-out';
    x.globalAlpha = Math.min(1, k);
    x.drawImage(C.eraser, lx - w / 2, y0, w, y1 - y0);
    x.restore();
  };

  // ---- 泡のスプライト ----
  C.foamSpr = [];
  (function () {
    const r = G.rng(5);
    for (let v = 0; v < 3; v++) {
      const S = 64, c = G.mkCanvas(S, S), x = c.getContext('2d');
      let g = x.createRadialGradient(S * 0.45, S * 0.42, 2, S / 2, S / 2, S / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.6, 'rgba(250,252,255,0.98)');
      g.addColorStop(0.85, 'rgba(222,232,242,0.85)'); g.addColorStop(1, 'rgba(210,222,235,0)');
      x.fillStyle = g; x.fillRect(0, 0, S, S);
      // 小さな泡の輪郭
      for (let i = 0; i < 14; i++) {
        const a = r() * Math.PI * 2, d = r() * S * 0.33, rr = 2 + r() * 5;
        const cx = S / 2 + Math.cos(a) * d, cy = S / 2 + Math.sin(a) * d;
        x.strokeStyle = 'rgba(170,190,210,0.45)'; x.lineWidth = 0.9;
        x.beginPath(); x.arc(cx, cy, rr, 0, Math.PI * 2); x.stroke();
        x.fillStyle = 'rgba(255,255,255,0.95)';
        x.beginPath(); x.arc(cx - rr * 0.35, cy - rr * 0.35, rr * 0.3, 0, Math.PI * 2); x.fill();
      }
      // 下側の影
      g = x.createLinearGradient(0, S * 0.3, 0, S);
      g.addColorStop(0, 'rgba(150,170,195,0)'); g.addColorStop(1, 'rgba(150,170,195,0.35)');
      x.globalCompositeOperation = 'source-atop';
      x.fillStyle = g; x.fillRect(0, 0, S, S);
      C.foamSpr.push(c);
    }
  })();

  // 水滴 (車体の上の玉)
  C.beadSpr = (function () {
    const S = 32, c = G.mkCanvas(S, S), x = c.getContext('2d');
    let g = x.createRadialGradient(S * 0.5, S * 0.62, 1, S / 2, S / 2, S / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.35)'); g.addColorStop(0.7, 'rgba(255,255,255,0.08)');
    g.addColorStop(0.88, 'rgba(0,0,0,0.28)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.beginPath(); x.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2); x.fill();
    x.fillStyle = 'rgba(255,255,255,0.95)';
    x.beginPath(); x.ellipse(S * 0.38, S * 0.34, S * 0.12, S * 0.08, -0.6, 0, Math.PI * 2); x.fill();
    return c;
  })();

  C.glint = G.makeGlow(64, [[0, 'rgba(255,255,255,1)'], [0.15, 'rgba(255,255,255,0.8)'], [0.4, 'rgba(255,250,235,0.25)'], [1, 'rgba(255,250,235,0)']]);

  // ---- 車オブジェクト ----
  C.create = function (colorIndex, seed) {
    const col = C.COLORS[colorIndex % C.COLORS.length];
    const mud = C.renderMud(seed);
    return {
      col: col,
      clean: C.renderClean(col),
      mud: mud,
      mudCtx: mud.getContext('2d'),
      x: G.CFG.CAR_START, v: 0, rot: 0, bob: 0,
      tireMud: 1,
      foam: [],         // {x,y,r,a,vy,s,life}
      beads: [],        // {x,y,r,vy,trail}
      shine: 0,         // 0..1 鏡面の強さ
      shineFrom: 9999,  // この x (ローカル) より前方が光る
      sweep: -1,        // 光のスイープ位置 (0..1)
      wet: 0,
      tint: 0,          // トンネル内の暗さ
      lights: 0
    };
  };

  // 泡を追加 (ローカル座標)
  C.addFoam = function (car, lx, ly, r) {
    const max = G.lowFx ? 170 : 260;
    if (car.foam.length >= max) {
      // 古い泡を置き換える
      const f = car.foam[(Math.random() * car.foam.length) | 0];
      f.x = lx; f.y = ly; f.r = r; f.a = 0.2; f.s = (Math.random() * 3) | 0; f.vy = 0;
      return;
    }
    car.foam.push({ x: lx, y: ly, r: r, a: 0.2, vy: 0, s: (Math.random() * 3) | 0, rot: Math.random() * 6.28, gone: false });
  };
  C.addBead = function (car, lx, ly) {
    const max = G.lowFx ? 40 : 70;
    if (car.beads.length >= max) return;
    car.beads.push({ x: lx, y: ly, r: G.rand(1.6, 4.2), vy: 0, slide: Math.random() < 0.25, a: 1 });
  };
})();

// ---- 描画 ----
(function () {
  const C = G.car;
  const OX = C.OX, OY = C.OY, CW = C.CW, CH = C.CH;
  let grads = null;
  function mkGrads(ctx) {
    const g1 = ctx.createLinearGradient(0, -205, 0, -103);
    g1.addColorStop(0, 'rgba(255,255,255,0.62)'); g1.addColorStop(0.35, 'rgba(225,240,255,0.32)');
    g1.addColorStop(0.85, 'rgba(185,220,255,0.2)'); g1.addColorStop(1, 'rgba(235,245,255,0.42)');
    const g2 = ctx.createLinearGradient(0, -103, 0, -40);
    g2.addColorStop(0, 'rgba(8,16,24,0.42)'); g2.addColorStop(0.35, 'rgba(8,16,24,0.16)'); g2.addColorStop(1, 'rgba(8,16,24,0)');
    const g3 = ctx.createLinearGradient(-60, 0, 60, 0);
    g3.addColorStop(0, 'rgba(255,255,255,0)'); g3.addColorStop(0.5, 'rgba(255,255,255,0.75)'); g3.addColorStop(1, 'rgba(255,255,255,0)');
    grads = { sky: g1, hor: g2, sweep: g3 };
  }

  function clipRange(ctx, x0, x1) {
    ctx.beginPath(); ctx.rect(x0, -260, x1 - x0, 300); ctx.clip();
  }

  C.drawShadow = function (ctx, car, sh) {
    const s = G.spr.shadow;
    ctx.save();
    ctx.globalAlpha = 0.55 * (sh || 1);
    ctx.drawImage(s, car.x - 300, G.CFG.GROUND - 16, 600, 34);
    ctx.globalAlpha = 0.75 * (sh || 1);
    for (const wx of C.WHEELS) ctx.drawImage(s, car.x + wx - 50, G.CFG.GROUND - 7, 100, 14);
    ctx.restore();
  };

  // 濡れた床への映りこみ
  C.drawReflection = function (ctx, car, alpha) {
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.translate(car.x, G.CFG.GROUND);
    ctx.scale(1, -0.62);
    ctx.globalAlpha = alpha;
    ctx.drawImage(car.clean, -OX, -OY, CW, CH);
    if (car.mudVisible) ctx.drawImage(car.mud, -OX, -OY, CW, CH);
    for (const wx of C.WHEELS) {
      ctx.save(); ctx.translate(wx, -46); ctx.rotate(car.rot);
      ctx.drawImage(C.wheelSpr, -48, -48, 96, 96); ctx.restore();
    }
    ctx.restore();
  };

  // env: { ent: 入口x(ワールド), exit: 出口x(ワールド), t: 時刻 }
  C.draw = function (ctx, car, env) {
    if (!grads) mkGrads(ctx);
    const t = env.t;
    ctx.save();
    ctx.translate(car.x, G.CFG.GROUND + car.bob);
    ctx.drawImage(car.clean, -OX, -OY, CW, CH);
    if (car.mudVisible) ctx.drawImage(car.mud, -OX, -OY, CW, CH);
    // タイヤ
    for (const wx of C.WHEELS) {
      ctx.save(); ctx.translate(wx, -46 - car.bob); ctx.rotate(car.rot);
      ctx.drawImage(C.wheelSpr, -48, -48, 96, 96);
      if (car.tireMud > 0.02) { ctx.globalAlpha = car.tireMud; ctx.drawImage(C.wheelMudSpr, -48, -48, 96, 96); }
      ctx.restore();
    }
    // 濡れたつや (トンネル内)
    if (car.wet > 0.02) {
      ctx.save(); ctx.clip(C.body);
      ctx.globalAlpha = car.wet * 0.5;
      ctx.fillStyle = grads.sky; ctx.fillRect(-270, -205, 540, 102);
      ctx.restore();
    }
    // トンネル内の暗さ
    const entL = env.ent - car.x, exL = env.exit - car.x;
    if (car.tint > 0.01 && exL > -270 && entL < 270) {
      ctx.save(); ctx.clip(C.body); clipRange(ctx, Math.max(-280, entL), Math.min(280, exL));
      ctx.globalAlpha = car.tint; ctx.fillStyle = '#0c1a2e'; ctx.fillRect(-280, -230, 560, 240);
      ctx.restore();
    }
    // 鏡面 (出口を抜けた部分だけ)
    if (car.shine > 0.01 && exL < 270) drawShine(ctx, car, t, Math.max(-280, exL));
    // 泡
    if (car.foam.length) {
      const fs = C.foamSpr;
      for (let i = 0; i < car.foam.length; i++) {
        const f = car.foam[i];
        ctx.globalAlpha = f.a;
        ctx.drawImage(fs[f.s], f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
      }
      ctx.globalAlpha = 1;
    }
    // 水滴
    if (car.beads.length) {
      for (const b of car.beads) {
        ctx.globalAlpha = b.a;
        if (b.trail > 2) {
          ctx.fillStyle = 'rgba(255,255,255,0.10)';
          ctx.fillRect(b.x - b.r * 0.45, b.y - b.trail, b.r * 0.9, b.trail);
        }
        ctx.drawImage(C.beadSpr, b.x - b.r, b.y - b.r, b.r * 2, b.r * 2);
      }
      ctx.globalAlpha = 1;
    }
    // 光のスイープ
    if (car.sweep >= 0 && car.sweep <= 1) {
      ctx.save(); ctx.clip(C.body);
      const sx = 330 - car.sweep * 700;
      ctx.globalCompositeOperation = 'lighter';
      ctx.translate(sx, -110); ctx.transform(1, 0, -0.45, 1, 0, 0);
      ctx.fillStyle = grads.sweep; ctx.globalAlpha = 0.9;
      ctx.fillRect(-60, -110, 120, 220);
      ctx.globalAlpha = 0.6; ctx.fillRect(70, -110, 30, 220);
      ctx.restore();
    }
    // ヘッドライト点灯
    if (car.lights > 0.02) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = car.lights;
      ctx.drawImage(C.glint, 246 - 40, -101 - 40, 80, 80);
      ctx.restore();
    }
    ctx.restore();
  };

  function drawShine(ctx, car, t, fromL) {
    const a = car.shine;
    ctx.save();
    ctx.clip(C.body);
    if (fromL > -280) clipRange(ctx, fromL, 300);
    ctx.globalAlpha = a;
    // 空の映りこみ (上半分)
    ctx.fillStyle = grads.sky; ctx.fillRect(-270, -205, 540, 102);
    // 地平線のくっきりした境目と、景色の映りこみ
    ctx.fillStyle = grads.hor; ctx.fillRect(-270, -103, 540, 63);
    const off = ((car.x * 0.6) % 150 + 150) % 150;
    ctx.fillStyle = 'rgba(18,48,36,0.30)';
    ctx.beginPath();
    for (let i = -3; i < 6; i++) {
      const bx = i * 150 - off + 20;
      ctx.moveTo(bx - 40, -103); ctx.quadraticCurveTo(bx - 30, -126, bx, -124); ctx.quadraticCurveTo(bx + 30, -126, bx + 40, -103);
      ctx.moveTo(bx + 52, -103); ctx.lineTo(bx + 52, -116); ctx.lineTo(bx + 80, -116); ctx.lineTo(bx + 80, -103);
    }
    ctx.fill();
    // 雲の映りこみ
    const co = ((car.x * 0.35 + t * 6) % 260 + 260) % 260;
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    for (let i = -2; i < 4; i++) {
      const cx = i * 260 - co + 60;
      ctx.moveTo(cx + 46, -160); ctx.ellipse(cx, -160, 46, 9, 0, 0, Math.PI * 2);
      ctx.moveTo(cx + 66, -150); ctx.ellipse(cx + 30, -150, 36, 7, 0, 0, Math.PI * 2);
    }
    ctx.fill();
    // 縦の映りこみ (柱など)
    const vo = ((car.x * 1.0) % 210 + 210) % 210;
    ctx.fillStyle = 'rgba(255,255,255,0.20)';
    for (let i = -2; i < 5; i++) {
      const vx = i * 210 - vo;
      ctx.beginPath(); ctx.moveTo(vx, -200); ctx.lineTo(vx + 10, -200); ctx.lineTo(vx - 4, -30); ctx.lineTo(vx - 14, -30); ctx.fill();
    }
    // きらめき
    ctx.globalCompositeOperation = 'lighter';
    const p1 = 0.75 + 0.25 * Math.sin(t * 3.1), p2 = 0.7 + 0.3 * Math.sin(t * 2.3 + 1.7);
    ctx.globalAlpha = a * p1;
    ctx.drawImage(C.glint, -120 - 50, -198 - 50, 100, 100);
    ctx.globalAlpha = a * p2 * 0.8;
    ctx.drawImage(C.glint, 200 - 40, -114 - 40, 80, 80);
    ctx.globalAlpha = a * 0.6;
    ctx.drawImage(C.glint, -240 - 34, -130 - 34, 68, 68);
    ctx.restore();
  }
})();
