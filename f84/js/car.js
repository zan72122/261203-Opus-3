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
    { name: 'yellow', hi: '#fff09a', base: '#ffc81f', mid: '#f0a800', lo: '#a66d00' },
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
  // 泥用: 車体 + ミラー
  C.mudClip = (function () {
    const p = bodyPath();
    p.moveTo(92, -148); p.quadraticCurveTo(104, -157, 123, -151); p.quadraticCurveTo(127, -138, 118, -130);
    p.lineTo(96, -130); p.quadraticCurveTo(87, -138, 92, -148); p.closePath();
    p.moveTo(-161, -196); p.quadraticCurveTo(-150, -212, -139, -196); p.closePath();
    return p;
  })();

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
  // 既存のキャンバスがあれば使い回す (iPad のメモリ対策)
  function reuseCanvas(c) {
    if (!c) return G.mkCanvas(CW * PX, CH * PX);
    const x = c.getContext('2d');
    x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
    x.clearRect(0, 0, c.width, c.height);
    return c;
  }
  function renderClean(col, reuseC) {
    const c = reuseCanvas(reuseC), x = c.getContext('2d');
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
    x.fillStyle = '#121418';
    x.beginPath(); x.moveTo(-190, -186); x.lineTo(-172, -186); x.lineTo(-180, -132); x.lineTo(-204, -132); x.fill();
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
    x.fillStyle = 'rgba(88,60,32,0.95)'; x.beginPath(); x.arc(0, 0, 47, 0, Math.PI * 2); x.arc(0, 0, 31, 0, Math.PI * 2, true); x.fill();
    x.fillStyle = 'rgba(104,74,42,0.78)'; x.beginPath(); x.arc(0, 0, 31.5, 0, Math.PI * 2); x.fill();
    for (let i = 0; i < 90; i++) {
      const a = r() * Math.PI * 2, d = 6 + r() * 40, rr = 2 + r() * 6;
      const k = r();
      x.fillStyle = k < 0.5 ? `rgba(62,42,22,${0.3 + r() * 0.4})` : `rgba(140,110,76,${0.2 + r() * 0.3})`;
      x.beginPath(); x.arc(Math.cos(a) * d, Math.sin(a) * d, rr, 0, Math.PI * 2); x.fill();
    }
    x.fillStyle = 'rgba(40,28,14,0.6)'; x.beginPath(); x.arc(0, 0, 7, 0, Math.PI * 2); x.fill();
    x.restore();
    return c;
  }
  C.wheelSpr = renderWheel();
  C.wheelMudSpr = renderWheelMud();
  C.renderClean = renderClean;
  C.reuseCanvas = reuseCanvas;
})();

// ---- 泥・泡・水滴・鏡面 ----
(function () {
  const C = G.car;
  const PX = G.CFG.CAR_PX, OX = C.OX, OY = C.OY, CW = C.CW, CH = C.CH;
  const lg = C.lg;

  // 泥テクスチャ (真っ茶色)。消しゴムで少しずつ消していく
  C.renderMud = function (seed, reuseC) {
    const c = C.reuseCanvas(reuseC), x = c.getContext('2d');
    const r = G.rng(seed || 1234);
    x.setTransform(PX, 0, 0, PX, OX * PX, OY * PX);
    x.save();
    x.clip(C.mudClip);
    // 土台: 上は乾いた明るい泥、下ほど濃く湿った泥
    x.fillStyle = lg(x, 0, -205, 0, -22, [[0, 'rgba(150,120,84,0.94)'], [0.3, 'rgba(128,98,64,0.97)'], [0.62, 'rgba(98,70,42,1)'], [1, 'rgba(62,42,22,1)']]);
    x.fillRect(-290, -230, 580, 250);
    // 大きなやわらかいムラ
    for (let i = 0; i < 70; i++) {
      const px = -265 + r() * 530, py = -200 + r() * 180, rr = 18 + r() * 40;
      const dark = r() < 0.55;
      const g = x.createRadialGradient(px, py, 0, px, py, rr);
      const col = dark ? `${74 + r() * 20 | 0},${50 + r() * 14 | 0},${28 + r() * 8 | 0}` : `${160 + r() * 25 | 0},${130 + r() * 20 | 0},${92 + r() * 15 | 0}`;
      const a = dark ? 0.16 + r() * 0.2 : 0.1 + r() * 0.16;
      g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(1, `rgba(${col},0)`);
      x.fillStyle = g; x.fillRect(px - rr, py - rr, rr * 2, rr * 2);
    }
    // タイヤが巻き上げた泥 (後ろ上がりの筋 + 細かい粒)
    for (const wx of C.WHEELS) {
      // 巻き上げのもや (やわらかい扇形)
      for (let i = 0; i < 26; i++) {
        const a = Math.PI + 0.3 + r() * 1.6, d = 70 + r() * 70;
        const px = wx + Math.cos(a) * d * 1.1, py = -46 + Math.sin(a) * d * 0.6, rr = 14 + r() * 22;
        const g = x.createRadialGradient(px, py, 0, px, py, rr);
        g.addColorStop(0, 'rgba(60,40,20,0.28)'); g.addColorStop(1, 'rgba(60,40,20,0)');
        x.fillStyle = g; x.fillRect(px - rr, py - rr, rr * 2, rr * 2);
      }
      for (let i = 0; i < 420; i++) {
        const a = Math.PI + 0.1 + r() * (Math.PI - 0.2);
        const d = 54 + Math.pow(r(), 1.8) * 170;
        const px = wx + Math.cos(a) * d * 1.25, py = -46 + Math.sin(a) * d * 0.7;
        const rr = 0.5 + r() * 3.2 * Math.max(0.2, 1 - d / 230);
        x.fillStyle = `rgba(${48 + r() * 30 | 0},${32 + r() * 18 | 0},${15 + r() * 10 | 0},${0.55 + r() * 0.45})`;
        x.beginPath(); x.arc(px, py, rr, 0, Math.PI * 2); x.fill();
      }
      // アーチまわりは厚く
      x.strokeStyle = 'rgba(58,38,20,0.85)'; x.lineWidth = 10;
      x.beginPath(); x.arc(wx, -46, 63, Math.PI + 0.25, -0.25); x.stroke();
    }
    // 雨だれのような たれ
    for (let i = 0; i < 70; i++) {
      const px = -255 + r() * 510, py = -195 + r() * 140, len = 10 + r() * 46, w = 1.2 + r() * 3;
      x.fillStyle = `rgba(${70 + r() * 25 | 0},${48 + r() * 15 | 0},${26 + r() * 8 | 0},${0.3 + r() * 0.35})`;
      x.beginPath(); x.moveTo(px - w / 2, py); x.lineTo(px + w / 2, py); x.lineTo(px + w * 0.35, py + len);
      x.arc(px, py + len, w * 0.6, 0, Math.PI); x.closePath(); x.fill();
    }
    // 細かい粒 (ざらざら感)
    for (let i = 0; i < 1600; i++) {
      const px = -265 + r() * 530, py = -205 + r() * 185;
      x.fillStyle = r() < 0.55 ? 'rgba(45,30,14,0.28)' : 'rgba(200,172,132,0.22)';
      x.fillRect(px, py, 0.7 + r() * 1.3, 0.7 + r() * 1.3);
    }
    // 下部はさらに濃く
    x.fillStyle = lg(x, 0, -85, 0, -22, [[0, 'rgba(50,32,16,0)'], [1, 'rgba(50,32,16,0.6)']]);
    x.fillRect(-290, -85, 580, 67);
    // 上面の光 (形がわかるように)
    x.fillStyle = lg(x, 0, -205, 0, -180, [[0, 'rgba(255,240,215,0.22)'], [1, 'rgba(255,240,215,0)']]);
    x.fillRect(-250, -205, 330, 25);
    x.restore();
    // 輪郭のふちも泥で (ランプ類の色がはみ出さないように)
    x.strokeStyle = 'rgba(84,58,32,0.9)'; x.lineWidth = 2.2; x.stroke(C.mudClip);
    // 窓は少しだけ薄く (ガラスの気配)
    x.save(); x.globalCompositeOperation = 'destination-out';
    x.globalAlpha = 0.1; x.fill(C.glass);
    x.restore();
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

  // 区画ごとの消しゴム (ふちがやわらかい帯)。solid は最後に残りをきれいに消す用
  C.eraserSolid = (function () {
    const c = G.mkCanvas(64, 8), x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 64, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.2, 'rgba(0,0,0,1)'); g.addColorStop(0.8, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, 64, 8);
    return c;
  })();
  C.eraseSeg = function (car, lx, upper, k, solid) {
    if (!car.mudCtx || k <= 0) return;
    const x = car.mudCtx, SW = G.wash.SW;
    const y0 = upper ? -222 : -103, y1 = upper ? -103 : 6;
    const w = SW * (solid ? 1.45 : 1.7);
    x.save();
    x.setTransform(PX, 0, 0, PX, OX * PX, OY * PX);
    x.globalCompositeOperation = 'destination-out';
    x.globalAlpha = Math.min(1, k);
    x.drawImage(solid ? C.eraserSolid : C.eraser, lx - w / 2, y0, w, y1 - y0);
    x.restore();
  };

  // しま模様 (順番をまちがえて落ちきらなかった汚れ) と 水玉 (泡が乾いたあと) のテクスチャ
  function texCanvas() { const c = G.mkCanvas(CW * PX * 0.5, CH * PX * 0.5), x = c.getContext('2d'); x.setTransform(PX * 0.5, 0, 0, PX * 0.5, OX * PX * 0.5, OY * PX * 0.5); return [c, x]; }
  C.streakTex = (function () {
    const [c, x] = texCanvas(), r = G.rng(4242);
    x.save(); x.clip(C.mudClip);
    // 横じま (波うつ茶色の帯)
    for (let k = 0; k < 9; k++) {
      const y = -196 + k * 21 + r() * 4, th = 7 + r() * 5;
      x.fillStyle = `rgba(${96 + r() * 20 | 0},${64 + r() * 12 | 0},${34 + r() * 8 | 0},${0.62 + r() * 0.25})`;
      x.beginPath(); x.moveTo(-280, y);
      for (let xx = -280; xx <= 280; xx += 20) x.lineTo(xx, y + Math.sin(xx * 0.03 + k) * 4);
      for (let xx = 280; xx >= -280; xx -= 20) x.lineTo(xx, y + th + Math.sin(xx * 0.035 + k * 2) * 3);
      x.closePath(); x.fill();
    }
    // ブラシのうず (こすったあと)
    x.lineCap = 'round';
    for (let i = 0; i < 60; i++) {
      const px = -255 + r() * 510, py = -190 + r() * 160, rr = 10 + r() * 22;
      x.strokeStyle = `rgba(80,54,28,${0.25 + r() * 0.3})`; x.lineWidth = 1.5 + r() * 2.5;
      x.beginPath(); x.arc(px, py, rr, r() * 6, r() * 6 + 1.5 + r() * 1.5); x.stroke();
    }
    x.restore();
    return c;
  })();
  C.spotTex = (function () {
    const [c, x] = texCanvas(), r = G.rng(777);
    x.save(); x.clip(C.body);
    for (let gy = -192; gy < -24; gy += 26) {
      for (let gx = -262 + ((gy / 26) & 1) * 15; gx < 262; gx += 30) {
        const px = gx + (r() - 0.5) * 8, py = gy + (r() - 0.5) * 8, rr = 6 + r() * 5;
        const g = x.createRadialGradient(px, py, rr * 0.2, px, py, rr);
        g.addColorStop(0, 'rgba(255,255,255,0.55)'); g.addColorStop(0.75, 'rgba(250,252,255,0.9)'); g.addColorStop(1, 'rgba(240,246,252,0)');
        x.fillStyle = g; x.beginPath(); x.arc(px, py, rr, 0, Math.PI * 2); x.fill();
      }
    }
    x.restore();
    return c;
  })();

  // ---- 泡のスプライト ----
  C.foamSpr = [];
  (function () {
    const r = G.rng(5);
    for (let v = 0; v < 3; v++) {
      const S = 64, c = G.mkCanvas(S, S), x = c.getContext('2d');
      // ふわっとした白いかたまり (いくつかの円を重ねる)
      for (let i = 0; i < 7; i++) {
        const a = r() * Math.PI * 2, d = i === 0 ? 0 : r() * S * 0.2, rr = S * (i === 0 ? 0.36 : 0.16 + r() * 0.12);
        const cx = S / 2 + Math.cos(a) * d, cy = S / 2 + Math.sin(a) * d;
        const g = x.createRadialGradient(cx - rr * 0.25, cy - rr * 0.3, rr * 0.1, cx, cy, rr);
        g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.75, 'rgba(246,249,252,0.97)'); g.addColorStop(1, 'rgba(228,236,244,0)');
        x.fillStyle = g; x.beginPath(); x.arc(cx, cy, rr, 0, Math.PI * 2); x.fill();
      }
      // こまかい泡の粒 (うっすら)
      x.globalCompositeOperation = 'source-atop';
      for (let i = 0; i < 26; i++) {
        const cx = 8 + r() * 48, cy = 8 + r() * 48, rr = 1 + r() * 3.2;
        x.strokeStyle = 'rgba(175,192,210,0.35)'; x.lineWidth = 0.7;
        x.beginPath(); x.arc(cx, cy, rr, 0, Math.PI * 2); x.stroke();
      }
      const g = x.createLinearGradient(0, S * 0.25, 0, S);
      g.addColorStop(0, 'rgba(160,178,200,0)'); g.addColorStop(1, 'rgba(150,170,195,0.38)');
      x.fillStyle = g; x.fillRect(0, 0, S, S);
      C.foamSpr.push(c);
    }
  })();

  // 水滴 (車体の上の玉)
  C.beadSpr = (function () {
    const S = 32, c = G.mkCanvas(S, S), x = c.getContext('2d');
    // 影 (下側)
    let g = x.createRadialGradient(S * 0.5, S * 0.6, 2, S * 0.5, S * 0.6, S * 0.5);
    g.addColorStop(0, 'rgba(0,0,0,0.0)'); g.addColorStop(0.7, 'rgba(0,0,0,0.12)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(0, 0, S, S);
    // 玉 (上が暗く下が明るい = 屈折)
    g = x.createLinearGradient(0, S * 0.1, 0, S * 0.9);
    g.addColorStop(0, 'rgba(0,0,0,0.32)'); g.addColorStop(0.5, 'rgba(255,255,255,0.10)'); g.addColorStop(1, 'rgba(255,255,255,0.55)');
    x.fillStyle = g; x.beginPath(); x.arc(S / 2, S / 2, S * 0.4, 0, Math.PI * 2); x.fill();
    x.strokeStyle = 'rgba(0,0,0,0.2)'; x.lineWidth = 1; x.stroke();
    // ハイライト
    x.fillStyle = 'rgba(255,255,255,1)';
    x.beginPath(); x.ellipse(S * 0.4, S * 0.33, S * 0.11, S * 0.07, -0.6, 0, Math.PI * 2); x.fill();
    x.fillStyle = 'rgba(255,255,255,0.7)';
    x.beginPath(); x.arc(S * 0.6, S * 0.72, S * 0.05, 0, Math.PI * 2); x.fill();
    return c;
  })();

  C.glint = G.makeGlow(64, [[0, 'rgba(255,255,255,1)'], [0.15, 'rgba(255,255,255,0.8)'], [0.4, 'rgba(255,250,235,0.25)'], [1, 'rgba(255,250,235,0)']]);

  // ---- 車オブジェクト ----
  C.create = function (colorIndex, seed, prev) {
    const col = C.COLORS[colorIndex % C.COLORS.length];
    const mud = C.renderMud(seed, prev && prev.mud);
    return {
      col: col,
      clean: C.renderClean(col, prev && prev.clean),
      foamCv: prev && prev.foamCv, foamCtx: prev && prev.foamCtx,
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
      lights: 0,
      segs: G.wash.create(), // 区画ごとの洗い状態
      shake: 0          // ぶるぶる (どろんこのとき)
    };
  };

  // 泡を追加 (ローカル座標)
  C.addFoam = function (car, lx, ly, r) {
    const max = G.lowFx ? 190 : 280;
    if (car.foam.length >= max) {
      if (Math.random() < 0.5) return;
      // 古い泡を置き換える
      const f = car.foam[(Math.random() * car.foam.length) | 0];
      f.x = lx; f.y = ly; f.r = r; f.a = 0.2; f.s = (Math.random() * 3) | 0; f.vy = 0; f.gone = false;
      return;
    }
    car.foam.push({ x: lx, y: ly, r: r, a: 0.2, vy: 0, s: (Math.random() * 3) | 0, rot: Math.random() * 6.28, gone: false });
  };
  C.addBead = function (car, lx, ly) {
    const max = G.lowFx ? 40 : 70;
    if (car.beads.length >= max) return;
    car.beads.push({ x: lx, y: ly, r: G.rand(2.6, 5.6), vy: 0, slide: Math.random() < 0.25, a: 1 });
  };
})();

// ---- 描画 ----
(function () {
  const C = G.car;
  const OX = C.OX, OY = C.OY, CW = C.CW, CH = C.CH;
  let grads = null;
  function mkGrads(ctx) {
    // 空の映りこみ: 上ほど白っぽく、地平線の直前がいちばん明るい
    const g1 = ctx.createLinearGradient(0, -205, 0, -103);
    g1.addColorStop(0, 'rgba(255,255,255,0.70)'); g1.addColorStop(0.3, 'rgba(215,235,255,0.34)');
    g1.addColorStop(0.75, 'rgba(170,210,250,0.26)'); g1.addColorStop(0.97, 'rgba(240,248,255,0.62)'); g1.addColorStop(1, 'rgba(255,255,255,0.8)');
    // 地平線より下: 地面と木々の暗い映りこみ
    const g2 = ctx.createLinearGradient(0, -103, 0, -30);
    g2.addColorStop(0, 'rgba(10,20,34,0.44)'); g2.addColorStop(0.3, 'rgba(10,20,34,0.24)'); g2.addColorStop(0.7, 'rgba(40,50,60,0.10)'); g2.addColorStop(1, 'rgba(255,255,255,0.08)');
    const g3 = ctx.createLinearGradient(-60, 0, 60, 0);
    g3.addColorStop(0, 'rgba(255,255,255,0)'); g3.addColorStop(0.5, 'rgba(255,255,255,0.8)'); g3.addColorStop(1, 'rgba(255,255,255,0)');
    const g4 = ctx.createLinearGradient(0, -205, 0, -103);
    g4.addColorStop(0, 'rgba(255,255,255,0.35)'); g4.addColorStop(1, 'rgba(200,230,255,0.15)');
    grads = { sky: g1, hor: g2, sweep: g3, wet: g4 };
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

  // 濡れた床への映りこみ (矩形クリップで反転描画)
  C.drawReflection = function (ctx, car, alpha) {
    if (alpha <= 0.01) return;
    const E = G.CFG.E, X = G.CFG.X, GY = G.CFG.GROUND;
    const x0 = E - 70, x1 = X + 940;
    if (car.x + 280 < x0 || car.x - 280 > x1) return;
    ctx.save();
    ctx.beginPath(); ctx.rect(x0, GY, x1 - x0, 58); ctx.clip();
    ctx.translate(car.x, GY);
    ctx.scale(1, -0.55);
    ctx.globalAlpha = alpha;
    ctx.drawImage(car.clean, -OX, -OY, CW, CH);
    if (car.mudVisible) ctx.drawImage(car.mud, -OX, -OY, CW, CH);
    for (const wx of C.WHEELS) {
      ctx.save(); ctx.translate(wx, -46); ctx.rotate(car.rot);
      ctx.drawImage(C.wheelSpr, -48, -48, 96, 96); ctx.restore();
    }
    ctx.restore();
  };

  // 区画の値を左右になめらかにつないで、テクスチャを縦の帯ごとに描く
  const STRIPS = 28;
  function segVal(car, key, lx) {
    const W = G.wash, f = (lx - W.L0) / W.SW - 0.5;
    const i0 = G.clamp(Math.floor(f), 0, W.N - 1), i1 = G.clamp(i0 + 1, 0, W.N - 1), u = G.clamp(f - i0, 0, 1);
    return car.segs[i0][key] * (1 - u) + car.segs[i1][key] * u;
  }
  C.segVal = segVal;
  function drawStrips(ctx, car, tex, key, mult, maxA) {
    let any = false;
    for (const s of car.segs) if (s[key] > 0.02) { any = true; break; }
    if (!any) return;
    const sw = 524 / STRIPS, k = tex.width / CW;
    for (let j = 0; j < STRIPS; j++) {
      const x0 = -262 + j * sw, v = segVal(car, key, x0 + sw / 2);
      if (v < 0.02) continue;
      ctx.globalAlpha = Math.min(maxA || 1, v * mult);
      ctx.drawImage(tex, (x0 + OX) * k, 0, sw * k + 1, tex.height, x0, -OY, sw + 0.6, CH);
    }
    ctx.globalAlpha = 1;
  }

  // env: { ent: 入口x(ワールド), exit: 出口x(ワールド), t: 時刻 }
  C.draw = function (ctx, car, env) {
    if (!grads) mkGrads(ctx);
    const t = env.t, P = G.props;
    const winOpen = car.win > 0.01;
    ctx.save();
    ctx.translate(car.x + (car.shake > 0 ? Math.sin(t * 46) * 5 * Math.min(1, car.shake) : 0), G.CFG.GROUND + car.bob);
    ctx.drawImage(car.clean, -OX, -OY, CW, CH);
    // 後ろの窓 (車内・ワンちゃん・ガラス)
    P.drawWindow(ctx, car, t);
    const entL = env.ent - car.x, exL = env.exit - car.x;
    // 鏡面 → 泥 → しま模様 → 水玉 (窓が開いていれば窓の部分はぬく)
    ctx.save();
    if (winOpen) ctx.clip(P.notWinPath, 'evenodd');
    if (car.shine > 0.01 && exL < 270) drawShine(ctx, car, t, Math.max(-280, exL));
    if (car.mudVisible) ctx.drawImage(car.mud, -OX, -OY, CW, CH);
    drawStrips(ctx, car, C.streakTex, 'streak', 1.15, 0.95);
    drawStrips(ctx, car, C.spotTex, 'spots', 1.4, 1);
    ctx.restore();
    // 開いた窓のガラスについた泥は、ガラスと一緒に下がる
    if (winOpen && car.mudVisible && car.win < 0.98) {
      ctx.save(); ctx.clip(P.winPath); ctx.translate(0, car.win * 58);
      ctx.drawImage(car.mud, -OX, -OY, CW, CH);
      ctx.restore();
    }
    P.drawDogOut(ctx, car, t);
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
      ctx.globalAlpha = car.wet * 0.6;
      ctx.fillStyle = grads.wet; ctx.fillRect(-270, -205, 540, 102);
      ctx.restore();
    }
    // トンネル内の暗さ
    let dark = 0;
    if (car.tint > 0.01 && exL > -270 && entL < 270) {
      ctx.save(); ctx.clip(C.body); clipRange(ctx, Math.max(-280, entL), Math.min(280, exL));
      ctx.globalAlpha = car.tint; ctx.fillStyle = '#0c1a2e'; ctx.fillRect(-280, -230, 560, 240);
      ctx.restore();
      dark = car.tint * G.clamp((Math.min(280, exL) - Math.max(-280, entL)) / 560, 0, 1);
    }
    // タオル
    P.drawTowel(ctx, car, t, dark);
    // 泡 (低解像度の別レイヤーにまとめて描いて 1 回で重ねる: 重ね塗りを減らして軽く)
    if (car.foam.length) {
      const FPX = 1.0;
      if (!car.foamCv) { car.foamCv = G.mkCanvas(CW * FPX, CH * FPX); car.foamCtx = car.foamCv.getContext('2d'); }
      const fx = car.foamCtx, fs = C.foamSpr;
      fx.setTransform(1, 0, 0, 1, 0, 0);
      fx.globalAlpha = 1;
      fx.clearRect(0, 0, car.foamCv.width, car.foamCv.height);
      fx.setTransform(FPX, 0, 0, FPX, OX * FPX, OY * FPX);
      for (let i = 0; i < car.foam.length; i++) {
        const f = car.foam[i];
        fx.globalAlpha = f.a;
        fx.drawImage(fs[f.s], f.x - f.r * 1.2, f.y - f.r * 1.2, f.r * 2.4, f.r * 2.4);
      }
      ctx.drawImage(car.foamCv, -OX, -OY, CW, CH);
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
    if (car.sweep >= 0 && car.sweep <= 1 && car.shine > 0.3) {
      ctx.save(); ctx.clip(C.body);
      const sx = 330 - car.sweep * 700;
      ctx.globalCompositeOperation = 'lighter';
      ctx.translate(sx, -110); ctx.transform(1, 0, -0.45, 1, 0, 0);
      ctx.fillStyle = grads.sweep; ctx.globalAlpha = 0.9 * car.shine;
      ctx.fillRect(-60, -110, 120, 220);
      ctx.globalAlpha = 0.6 * car.shine; ctx.fillRect(70, -110, 30, 220);
      ctx.restore();
    }
    // 泡の山 (多すぎる泡)
    drawMountain(ctx, car, t);
    // ヘッドライト点灯 (泡の山の中からも光る)
    if (car.lights > 0.02) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = car.lights;
      ctx.drawImage(C.glint, 246 - 40, -101 - 40, 80, 80);
      ctx.restore();
    }
    ctx.restore();
  };

  // 泡の山: 区画ごとに泡を積み上げる (低解像度のレイヤーにまとめて描く)
  const MX0 = -330, MY0 = -400, MW = 660, MH = 450, MP = 0.5;
  let mtnCv = null, mtnCtx = null;
  function drawMountain(ctx, car, t) {
    const W = G.wash;
    let any = false;
    for (let i = 0; i < W.N; i++) if (W.excess(car, i) > 0.03) { any = true; break; }
    if (!any) return;
    if (!mtnCv) { mtnCv = G.mkCanvas(MW * MP, MH * MP); mtnCtx = mtnCv.getContext('2d'); }
    const x = mtnCtx, fs = C.foamSpr;
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, mtnCv.width, mtnCv.height);
    x.setTransform(MP, 0, 0, MP, -MX0 * MP, -MY0 * MP);
    for (let i = 0; i < W.N; i++) {
      const e = W.excess(car, i);
      if (e < 0.03) continue;
      const h = Math.min(1.3, e / 1.3), cx = W.cx(i);
      const top = C.topAt(cx), bot = C.botAt(cx), mid = (top + bot) / 2;
      const y0 = mid - (mid - (top - 80)) * h, y1 = mid + (bot + 22 - mid) * Math.min(1, h);
      const r = 26 + 18 * Math.min(1, h);
      let row = 0;
      for (let y = y1; y >= y0; y -= 34, row++) {
        for (const s of [-1, 1]) {
          const wob = Math.sin(t * 2.2 + i * 1.7 + row) * 3;
          const rr = r * (0.9 + 0.15 * Math.sin(i * 3.1 + row * 2.3 + s));
          x.drawImage(fs[(i + row + (s > 0 ? 1 : 0)) % 3], cx + s * 15 + wob - rr, y - rr, rr * 2, rr * 2);
        }
      }
      const rr = r * 1.15;
      x.drawImage(fs[i % 3], cx - rr + Math.sin(t * 1.7 + i) * 4, y0 - rr * 1.1, rr * 2, rr * 2);
    }
    ctx.drawImage(mtnCv, MX0, MY0, MW, MH);
  }

  function drawShine(ctx, car, t, fromL) {
    const a = car.shine;
    ctx.save();
    ctx.clip(C.body);
    if (fromL > -280) clipRange(ctx, fromL, 300);
    ctx.globalAlpha = a;
    // 空の映りこみ (上半分)
    ctx.fillStyle = grads.sky; ctx.fillRect(-270, -205, 540, 102);
    // ガラスに空が映る (ななめの明るい帯)
    ctx.save(); ctx.clip(C.glass);
    const go = ((car.x * 0.5) % 240 + 240) % 240;
    ctx.fillStyle = 'rgba(230,242,255,0.38)';
    ctx.beginPath();
    for (let i = -2; i < 4; i++) {
      const gx = i * 240 - go;
      ctx.moveTo(gx, -192); ctx.lineTo(gx + 70, -192); ctx.lineTo(gx + 20, -130); ctx.lineTo(gx - 50, -130); ctx.closePath();
      ctx.moveTo(gx + 95, -192); ctx.lineTo(gx + 112, -192); ctx.lineTo(gx + 62, -130); ctx.lineTo(gx + 45, -130); ctx.closePath();
    }
    ctx.fill();
    ctx.restore();
    // 木々のシルエット (地平線の上に頭を出す)
    const off = ((car.x * 0.6) % 150 + 150) % 150;
    ctx.fillStyle = 'rgba(20,52,48,0.30)';
    ctx.beginPath();
    for (let i = -3; i < 6; i++) {
      const bx = i * 150 - off + 20;
      ctx.moveTo(bx - 44, -102);
      ctx.quadraticCurveTo(bx - 46, -118, bx - 26, -121); ctx.quadraticCurveTo(bx - 14, -132, bx + 4, -127);
      ctx.quadraticCurveTo(bx + 26, -129, bx + 30, -117); ctx.quadraticCurveTo(bx + 46, -114, bx + 44, -102);
      ctx.moveTo(bx + 58, -102); ctx.lineTo(bx + 58, -114); ctx.lineTo(bx + 84, -114); ctx.lineTo(bx + 84, -102);
    }
    ctx.fill();
    // 地平線より下 (暗い)
    ctx.fillStyle = grads.hor; ctx.fillRect(-270, -103, 540, 80);
    // 地平線のくっきりした白い線
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillRect(-270, -104.5, 540, 1.6);
    // 縦の映りこみ (柱など)
    const vo = ((car.x * 1.0) % 210 + 210) % 210;
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    for (let i = -2; i < 5; i++) {
      const vx = i * 210 - vo;
      ctx.beginPath(); ctx.moveTo(vx, -200); ctx.lineTo(vx + 9, -200); ctx.lineTo(vx - 4, -30); ctx.lineTo(vx - 13, -30); ctx.fill();
    }
    // 肩のシャープなハイライト
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(-250, -129); ctx.lineTo(120, -129); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(130, -121); ctx.quadraticCurveTo(200, -114, 246, -109); ctx.stroke();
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
