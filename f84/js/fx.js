'use strict';
// 大型洗車機 — パーティクルと洗車機の動く部分 (ブラシ・シャワー・泡・ドライヤー)
(function () {
  const F = G.fx = {};
  const CFG = G.CFG, ST = G.ST, GY = CFG.GROUND;

  // ---- スプライト ----
  F.init = function () {
    // 水滴
    let c = G.mkCanvas(16, 32), x = c.getContext('2d');
    let g = x.createRadialGradient(8, 20, 1, 8, 18, 9);
    g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.5, 'rgba(205,232,255,0.7)'); g.addColorStop(1, 'rgba(160,205,245,0)');
    x.fillStyle = g; x.beginPath(); x.ellipse(8, 17, 6, 14, 0, 0, Math.PI * 2); x.fill();
    F.dropSpr = c;
    // キラキラ (4方向の星)
    c = G.mkCanvas(64, 64); x = c.getContext('2d');
    x.drawImage(G.makeGlow(32, [[0, 'rgba(255,255,255,0.9)'], [0.25, 'rgba(255,255,240,0.35)'], [1, 'rgba(255,255,240,0)']]), 0, 0);
    x.fillStyle = '#ffffff';
    x.beginPath();
    x.moveTo(32, 0); x.quadraticCurveTo(35, 29, 64, 32); x.quadraticCurveTo(35, 35, 32, 64);
    x.quadraticCurveTo(29, 35, 0, 32); x.quadraticCurveTo(29, 29, 32, 0); x.fill();
    F.sparkSpr = c;
    // シャボン玉
    c = G.mkCanvas(64, 64); x = c.getContext('2d');
    g = x.createRadialGradient(32, 32, 20, 32, 32, 31);
    g.addColorStop(0, 'rgba(255,255,255,0.02)'); g.addColorStop(0.75, 'rgba(200,230,255,0.15)'); g.addColorStop(0.92, 'rgba(255,255,255,0.65)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.beginPath(); x.arc(32, 32, 31, 0, Math.PI * 2); x.fill();
    const hues = [300, 200, 60, 160];
    for (let i = 0; i < 4; i++) {
      x.strokeStyle = G.hsl(hues[i], 90, 70, 0.35); x.lineWidth = 3;
      x.beginPath(); x.arc(32, 32, 27, i * 1.6, i * 1.6 + 1.3); x.stroke();
    }
    x.fillStyle = 'rgba(255,255,255,0.9)';
    x.beginPath(); x.ellipse(22, 20, 7, 4, -0.7, 0, Math.PI * 2); x.fill();
    F.bubbleSpr = c;
    // もや
    F.mistSpr = G.makeGlow(32, [[0, 'rgba(235,245,255,0.55)'], [0.6, 'rgba(225,240,255,0.18)'], [1, 'rgba(225,240,255,0)']]);
    // 泥のしずく
    c = G.mkCanvas(16, 16); x = c.getContext('2d');
    x.fillStyle = '#5a3c20'; x.beginPath(); x.arc(8, 8, 7, 0, Math.PI * 2); x.fill();
    x.fillStyle = 'rgba(255,230,200,0.35)'; x.beginPath(); x.arc(6, 6, 2, 0, Math.PI * 2); x.fill();
    F.mudSpr = c;
    F.topDisk = renderTopDisk();
    F.wheelDisk = renderWheelDisk();
  };
  function renderWheelDisk() {
    const R = 46, d = 2, c = G.mkCanvas(R * 2 * d, R * 2 * d), x = c.getContext('2d');
    x.setTransform(d, 0, 0, d, R * d, R * d);
    x.lineCap = 'round';
    const N = 30;
    for (let layer = 0; layer < 2; layer++) {
      for (let i = 0; i < N; i++) {
        const a = (i + layer * 0.5) / N * Math.PI * 2;
        x.save(); x.rotate(a);
        x.strokeStyle = i % 3 === 0 ? G.hsl(200, 90, 45 + layer * 12) : i % 3 === 1 ? G.hsl(48, 95, 50 + layer * 10) : G.hsl(0, 0, 88 + layer * 6);
        x.lineWidth = 5 - layer * 1.5;
        x.beginPath(); x.moveTo(10, 0); x.lineTo(R * (0.88 + layer * 0.1), (i % 2 ? 2 : -2)); x.stroke();
        x.restore();
      }
    }
    x.globalCompositeOperation = 'source-atop';
    const g = x.createRadialGradient(0, 0, 8, 0, 0, R);
    g.addColorStop(0, 'rgba(10,15,30,0.5)'); g.addColorStop(0.6, 'rgba(10,15,30,0.05)'); g.addColorStop(1, 'rgba(10,15,30,0.25)');
    x.fillStyle = g; x.fillRect(-R, -R, R * 2, R * 2);
    x.globalCompositeOperation = 'source-over';
    x.fillStyle = '#c9d1d8'; x.beginPath(); x.arc(0, 0, 9, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#56616c'; x.beginPath(); x.arc(0, 0, 4, 0, Math.PI * 2); x.fill();
    return c;
  }

  // ---- パーティクル ----
  const P = F.parts = [];
  F.max = function () { return G.lowFx ? 260 : 520; };
  F.add = function (o) {
    if (P.length >= F.max()) return null;
    o.age = 0; P.push(o); return o;
  };
  F.clear = function () { P.length = 0; };

  F.update = function (dt, car) {
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i];
      p.age += dt;
      let dead = p.age >= p.life;
      switch (p.t) {
        case 'drop': case 'mud': case 'fleck':
          p.vy += 900 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
          if (p.y > (p.floor || GY + 8)) {
            dead = true;
            if (Math.random() < 0.3) F.add({ t: 'ring', x: p.x, y: p.floor || GY + 8, life: 0.4, r: 4, mud: p.t === 'mud' });
          }
          break;
        case 'foamFall': {
          p.vy += 520 * dt; p.y += p.vy * dt; p.x += p.vx * dt;
          const lx = p.x - car.x, top = GY + G.car.topAt(lx);
          if (top < GY && p.y + p.r * 0.4 >= top) {
            G.car.addFoam(car, lx, top - GY + G.rand(2, 10), p.r * G.rand(0.9, 1.2));
            dead = true;
          } else if (p.y >= GY + 30) {
            dead = true;
            F.add({ t: 'pile', x: p.x, y: GY + 30 + G.rand(-4, 4), r: p.r * 1.1, life: G.rand(3, 5) });
          }
          break;
        }
        case 'bubble':
          p.vy -= 18 * dt; p.x += (p.vx + Math.sin(p.age * 3 + p.ph) * 20) * dt; p.y += p.vy * dt;
          if (dead && Math.random() < 0.5) G.audio.pop();
          break;
        case 'spark': case 'mist': case 'ring': case 'pile':
          p.x += (p.vx || 0) * dt; p.y += (p.vy || 0) * dt;
          break;
        case 'air':
          p.x += p.vx * dt; p.y += p.vy * dt;
          break;
      }
      if (dead) { P[i] = P[P.length - 1]; P.pop(); }
    }
  };

  F.draw = function (ctx) {
    for (let i = 0; i < P.length; i++) {
      const p = P[i], k = p.age / p.life;
      switch (p.t) {
        case 'drop': {
          ctx.globalAlpha = 0.85;
          const s = p.r || 3;
          ctx.drawImage(F.dropSpr, p.x - s, p.y - s * 2, s * 2, s * 4);
          break;
        }
        case 'mud': {
          ctx.globalAlpha = 1; const s = p.r || 3;
          ctx.drawImage(F.mudSpr, p.x - s, p.y - s, s * 2, s * 2);
          break;
        }
        case 'fleck': case 'foamFall': case 'pile': {
          ctx.globalAlpha = p.t === 'pile' ? (1 - k) * 0.95 : 1;
          const s = p.r;
          ctx.drawImage(G.car.foamSpr[(i % 3)], p.x - s, p.y - s * (p.t === 'pile' ? 0.6 : 1), s * 2, s * (p.t === 'pile' ? 1.2 : 2));
          break;
        }
        case 'bubble': {
          ctx.globalAlpha = Math.min(1, (1 - k) * 4) * 0.9;
          ctx.drawImage(F.bubbleSpr, p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
          break;
        }
        case 'mist': {
          ctx.globalAlpha = (1 - k) * (p.a || 0.6);
          const s = p.r * (1 + k * 0.8);
          ctx.drawImage(F.mistSpr, p.x - s, p.y - s, s * 2, s * 2);
          break;
        }
        case 'ring': {
          ctx.globalAlpha = (1 - k) * 0.6;
          ctx.strokeStyle = p.mud ? '#6b4a2a' : '#dff0ff'; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.ellipse(p.x, p.y, p.r + k * 16, (p.r + k * 16) * 0.25, 0, 0, Math.PI * 2); ctx.stroke();
          break;
        }
        case 'air': {
          ctx.globalAlpha = Math.sin(k * Math.PI) * 0.35;
          ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.06, p.y - p.vy * 0.06); ctx.stroke();
          break;
        }
      }
    }
    ctx.globalAlpha = 1;
  };
  // 加算合成で描くもの (キラキラ)
  F.drawAdd = function (ctx) {
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < P.length; i++) {
      const p = P[i];
      if (p.t !== 'spark') continue;
      const k = p.age / p.life;
      const s = p.r * Math.sin(Math.min(1, k * 1.0) * Math.PI) + 0.01;
      ctx.globalAlpha = 1;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot + k * 1.2);
      ctx.drawImage(F.sparkSpr, -s, -s, s * 2, s * 2);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  };
  F.sparkle = function (x, y, r) {
    return F.add({ t: 'spark', x: x, y: y, r: r || G.rand(14, 30), life: G.rand(0.6, 1.1), rot: Math.random() * 3, vx: 0, vy: -8 });
  };
  F.bubble = function (x, y, r) {
    return F.add({ t: 'bubble', x: x, y: y, r: r || G.rand(10, 26), vx: G.rand(-20, 20), vy: G.rand(-40, -10), life: G.rand(2.5, 4.5), ph: Math.random() * 6 });
  };

  // ---- サイドブラシ (縦軸で回転) のフレーム ----
  const RAIN = [0, 28, 52, 135, 205, 270, 320];
  F.SB = { R: 88, H: 330, rows: 30, N: 20, frames: 10, top: 196 };
  F.makeSideBrush = function (hueShift) {
    const S = F.SB, d = Math.min(1.5, G.pxPerUnit);
    const w = S.R * 2 + 30, h = S.H + 24, frames = [];
    const per = Math.PI * 2 / (S.N / 2);
    const rowH = S.H / S.rows;
    for (let f = 0; f < S.frames; f++) {
      const c = G.mkCanvas(w * d, h * d), x = c.getContext('2d');
      x.setTransform(d, 0, 0, d, (w / 2) * d, 12 * d);
      const phase = f / S.frames * per;
      const items = [];
      for (let row = 0; row < S.rows; row++) {
        const hue = RAIN[(Math.floor(row / 3) + hueShift) % RAIN.length];
        for (let k = 0; k < S.N; k++) {
          const th = phase + k * Math.PI * 2 / S.N + (row % 2) * (Math.PI / S.N);
          // ひもの長さとたれ具合は段ごとに少しずつ違う (輪郭をふさふさに)
          const hsh = ((row * 2654435761 + (k & 1) * 40503) >>> 0) % 1000 / 1000;
          items.push({ s: Math.sin(th), c: Math.cos(th), y: row * rowH + rowH / 2, hue: hue, alt: k & 1, len: 0.84 + 0.2 * hsh, droop: 2 + hsh * 5 });
        }
      }
      items.sort((a, b) => a.c - b.c);
      x.lineCap = 'round';
      let coreDrawn = false;
      for (const it of items) {
        if (!coreDrawn && it.c > -0.2) {
          x.fillStyle = '#4c5560'; x.fillRect(-7, -6, 14, S.H + 6);
          coreDrawn = true;
        }
        const l = 40 + it.c * 18 + (it.alt ? 6 : 0);
        const sat = it.alt ? 78 : 92;
        // 布のひも (根元は細く、先は太くふわっと)
        const x0 = it.s * 12, x1 = it.s * S.R * Math.min(1, it.len);
        const yy = it.y + Math.abs(it.s) * it.droop;
        x.strokeStyle = G.hsl(it.hue, sat, l);
        x.lineWidth = rowH * 1.1;
        x.beginPath(); x.moveTo(x0, it.y); x.quadraticCurveTo((x0 + x1) / 2, it.y, x1, yy); x.stroke();
        // ひもの筋 (布の質感)
        if (it.c > 0) {
          x.strokeStyle = G.hsl(it.hue, sat, Math.max(10, l - 14), 0.5);
          x.lineWidth = 0.8;
          x.beginPath(); x.moveTo(x0 + it.s * 6, it.y + 1); x.quadraticCurveTo((x0 + x1) / 2, it.y + 1, x1, yy + 1); x.stroke();
        }
        // 毛先のほつれ
        if (it.c > -0.5 && Math.abs(it.s) > 0.25) {
          x.strokeStyle = G.hsl(it.hue, 100, Math.min(90, l + 20), 0.75);
          x.lineWidth = 1.1;
          x.beginPath();
          x.moveTo(x1 * 0.7, yy - rowH * 0.3); x.lineTo(x1 * 1.04, yy - rowH * 0.45);
          x.moveTo(x1 * 0.75, yy + rowH * 0.25); x.lineTo(x1 * 1.05, yy + rowH * 0.4);
          x.stroke();
        }
      }
      // 円柱の陰影 (両端を暗く、中央に光)
      x.globalCompositeOperation = 'source-atop';
      const g = x.createLinearGradient(-S.R, 0, S.R, 0);
      g.addColorStop(0, 'rgba(10,20,40,0.42)'); g.addColorStop(0.25, 'rgba(10,20,40,0.08)');
      g.addColorStop(0.45, 'rgba(255,255,255,0.14)'); g.addColorStop(0.6, 'rgba(255,255,255,0.05)');
      g.addColorStop(0.85, 'rgba(10,20,40,0.15)'); g.addColorStop(1, 'rgba(10,20,40,0.45)');
      x.fillStyle = g; x.fillRect(-S.R - 15, -12, S.R * 2 + 30, S.H + 24);
      // しめった布の上下の陰
      const g2 = x.createLinearGradient(0, -6, 0, S.H + 10);
      g2.addColorStop(0, 'rgba(10,20,40,0.35)'); g2.addColorStop(0.08, 'rgba(10,20,40,0)'); g2.addColorStop(0.9, 'rgba(10,20,40,0)'); g2.addColorStop(1, 'rgba(10,20,40,0.3)');
      x.fillStyle = g2; x.fillRect(-S.R - 15, -12, S.R * 2 + 30, S.H + 24);
      frames.push(c);
    }
    return { frames: frames, w: w, h: h, per: per };
  };

  // ---- トップブラシ (横軸の円盤) ----
  function renderTopDisk() {
    const R = 110, d = Math.min(1.8, G.pxPerUnit || 2), c = G.mkCanvas(R * 2 * d, R * 2 * d), x = c.getContext('2d');
    x.setTransform(d, 0, 0, d, R * d, R * d);
    const N = 42, rr = G.rng(3);
    x.lineCap = 'round';
    for (let layer = 0; layer < 3; layer++) {
      for (let i = 0; i < N; i++) {
        const a = (i + layer / 3) / N * Math.PI * 2;
        const hue = RAIN[Math.floor(i / 2) % RAIN.length];
        const L = R * (0.84 + layer * 0.07) - rr() * 6;
        x.save(); x.rotate(a);
        x.strokeStyle = G.hsl(hue, 88, 36 + layer * 9 + rr() * 6);
        x.lineWidth = 7 - layer;
        x.beginPath(); x.moveTo(18, 0); x.quadraticCurveTo(L * 0.6, (rr() - 0.5) * 6, L, (rr() - 0.5) * 8); x.stroke();
        // ほつれ
        x.strokeStyle = G.hsl(hue, 100, 72, 0.6); x.lineWidth = 1;
        x.beginPath(); x.moveTo(L * 0.75, -2); x.lineTo(L + 3, -5); x.moveTo(L * 0.78, 2); x.lineTo(L + 2, 5); x.stroke();
        x.restore();
      }
    }
    // 中心ほど暗い (奥行き)
    x.globalCompositeOperation = 'source-atop';
    let g = x.createRadialGradient(0, 0, 18, 0, 0, R);
    g.addColorStop(0, 'rgba(10,15,30,0.55)'); g.addColorStop(0.45, 'rgba(10,15,30,0.12)'); g.addColorStop(0.85, 'rgba(255,255,255,0.06)'); g.addColorStop(1, 'rgba(10,15,30,0.25)');
    x.fillStyle = g; x.fillRect(-R, -R, R * 2, R * 2);
    x.globalCompositeOperation = 'source-over';
    // ハブ
    g = x.createRadialGradient(-5, -5, 2, 0, 0, 22);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.5, '#b8c2cc'); g.addColorStop(1, '#5d6873');
    x.fillStyle = g; x.beginPath(); x.arc(0, 0, 20, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#3b444e';
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; x.beginPath(); x.arc(Math.cos(a) * 12, Math.sin(a) * 12, 2, 0, Math.PI * 2); x.fill(); }
    return c;
  }
  F.renderTopDisk = renderTopDisk;
})();

// ---- 洗車ステーション ----
(function () {
  const F = G.fx, ST = G.ST, GY = G.CFG.GROUND, C = G.car;
  const S = F.st = {};
  F.resetStations = function () {
    S.act = { pre: 0, foam: 0, brushA: 0, brushB: 0, top: 0, rinse: 0, dry: 0, wheel: 0 };
    S.wheelSpin = 0; S.spinA = 0; S.spinB = 0; S.topSpin = 0; S.topY = 418; S.dryY = 232;
    S.acc = { foam: 0, foamSide: 0, drops: 0, air: 0, fleck: 0, bead: 0 };
  };
  F.resetStations();

  function carTopWorld(car, wx) {
    const t = C.topAt(wx - car.x);
    return t > 50 ? GY + 40 : GY + car.bob + t;
  }
  F.carTopWorld = carTopWorld;
  function present(car, sx, pad) { return Math.abs(sx - car.x) < 262 + (pad || 0); }
  function rate(r, dt) { return 1 - Math.exp(-r * dt); }

  F.updateStations = function (dt, car, t, washing) {
    const A = S.act, lx = (sx) => sx - car.x;
    const on = (k, pad) => washing && present(car, ST[k], pad);
    A.pre = G.damp(A.pre, on('pre', 50) ? 1 : 0, 5, dt);
    A.foam = G.damp(A.foam, on('foam', 40) ? 1 : 0, 4, dt);
    A.brushA = G.damp(A.brushA, on('brushA', 90) ? 1 : 0, 2.5, dt);
    A.top = G.damp(A.top, on('top', 90) ? 1 : 0, 2.5, dt);
    A.brushB = G.damp(A.brushB, on('brushB', 90) ? 1 : 0, 2.5, dt);
    A.rinse = G.damp(A.rinse, on('rinse', 40) ? 1 : 0, 5, dt);
    A.dry = G.damp(A.dry, on('dry', 60) ? 1 : 0, 3, dt);
    A.wheel = G.damp(A.wheel, on('wheel', 40) ? 1 : 0, 3, dt);
    S.wheelSpin += dt * (0.3 + A.wheel * 4) * Math.PI * 2;
    const lowFx = G.lowFx;

    // ブラシの回転
    S.spinA += dt * (0.5 + A.brushA * 2.2) * Math.PI * 2;
    S.spinB += dt * (0.5 + A.brushB * 2.2) * Math.PI * 2;
    S.topSpin -= dt * (0.4 + A.top * 2.4) * Math.PI * 2;

    // トップブラシの高さ (車の形をなぞる)
    {
      const R = 104;
      let target = 418;
      for (let dx = -R; dx <= R; dx += 13) {
        const top = carTopWorld(car, ST.top + dx);
        const need = top - Math.sqrt(R * R - dx * dx) * 0.86;
        if (need < target) target = need;
      }
      S.topY = target < S.topY ? G.damp(S.topY, target, 14, dt) : G.damp(S.topY, target, 3, dt);
    }
    // ドライヤーの高さ
    {
      let target = 300;
      for (let dx = -90; dx <= 90; dx += 15) {
        const top = carTopWorld(car, ST.dry + dx) - 70;
        if (top < target) target = top;
      }
      target = Math.max(214, target);
      S.dryY = target < S.dryY ? G.damp(S.dryY, target, 10, dt) : G.damp(S.dryY, target, 2.5, dt);
    }
    if (!washing) return;

    // 予備すすぎ: 泥を少し流す + しぶき
    if (A.pre > 0.05) {
      C.erase(car, lx(ST.pre), -215, 0, 70, rate(0.45, dt) * A.pre);
      car.wet = Math.max(car.wet, present(car, ST.pre) ? 0.6 : car.wet);
      sprayDrops(car, ST.pre, 46, A.pre, dt, lowFx ? 25 : 55);
    }
    // 泡
    if (A.foam > 0.05) {
      S.acc.foam += dt * A.foam * (lowFx ? 26 : 44);
      while (S.acc.foam > 1) {
        S.acc.foam--;
        F.add({ t: 'foamFall', x: ST.foam + G.rand(-50, 50), y: 222, vx: G.rand(-10, 10), vy: G.rand(20, 80), r: G.rand(11, 20), life: 3 });
      }
      if (present(car, ST.foam, -10)) {
        S.acc.foamSide += dt * (lowFx ? 34 : 52);
        while (S.acc.foamSide > 1) {
          S.acc.foamSide--;
          const fx = lx(ST.foam) + G.rand(-45, 45);
          const top = C.topAt(fx), bot = C.botAt(fx);
          if (top < 50 && bot - top > 8) C.addFoam(car, fx, G.rand(top + 6, bot - 4), G.rand(15, 27));
        }
        C.erase(car, lx(ST.foam), -215, 0, 80, rate(0.5, dt));
      }
    }
    // サイドブラシ / トップブラシ
    for (const k of ['brushA', 'brushB']) {
      if (A[k] < 0.05) continue;
      if (present(car, ST[k], -20)) {
        const bx = lx(ST[k]);
        C.erase(car, bx, -215, 0, 150, rate(k === 'brushA' ? 1.3 : 3.2, dt));
        car.tireMud = Math.max(0, car.tireMud - dt * (k === 'brushA' ? 0.12 : 0.25));
        churnFoam(car, bx, 80, dt, k === 'brushA' ? 16 : 10);
        S.acc.fleck += dt * (lowFx ? 10 : 22);
        while (S.acc.fleck > 1) {
          S.acc.fleck--;
          const dir = Math.random() < 0.5 ? -1 : 1;
          F.add({ t: 'fleck', x: ST[k] + dir * G.rand(60, 90), y: G.rand(300, 540), vx: dir * G.rand(80, 220), vy: G.rand(-220, -40), r: G.rand(3, 7), life: 2, floor: GY + 20 });
        }
      }
    }
    if (A.top > 0.05 && present(car, ST.top, -40)) {
      const bx = lx(ST.top);
      const tp = C.topAt(bx);
      if (tp < 50) C.erase(car, bx, tp - 12, Math.min(-40, tp + 70), 130, rate(3, dt));
      churnFoam(car, bx, 60, dt, 8, true);
      if (Math.random() < dt * (lowFx ? 8 : 16)) {
        F.add({ t: 'fleck', x: ST.top + G.rand(-100, 100), y: S.topY - G.rand(0, 80), vx: G.rand(-260, -60), vy: G.rand(-260, -80), r: G.rand(3, 6), life: 2, floor: GY + 20 });
      }
    }
    // ホイールブラシ: タイヤの泥を落とす
    if (A.wheel > 0.05) {
      for (const wx of C.WHEELS) {
        if (Math.abs(car.x + wx - ST.wheel) < 50) {
          car.tireMud = Math.max(0, car.tireMud - dt * 0.9);
          if (Math.random() < dt * 20) F.add({ t: Math.random() < 0.5 ? 'drop' : 'fleck', x: ST.wheel + G.rand(-30, 30), y: GY - G.rand(20, 70), vx: G.rand(-200, 200), vy: G.rand(-250, -60), r: G.rand(2, 4), life: 1.5, floor: GY + 20 });
        }
      }
    }
    // すすぎ: 泡と残った泥を流す
    if (A.rinse > 0.05) {
      const bx = lx(ST.rinse);
      sprayDrops(car, ST.rinse, 56, A.rinse, dt, lowFx ? 30 : 70);
      if (present(car, ST.rinse, -10)) {
        C.erase(car, bx, -215, 0, 110, rate(6, dt));
        car.tireMud = Math.max(0, car.tireMud - dt * 0.8);
        for (let i = 0; i < car.foam.length; i++) {
          const f = car.foam[i];
          if (!f.gone && f.x > bx - 45 && f.x < bx + 45) {
            f.gone = true;
            if (Math.random() < 0.3) F.add({ t: 'fleck', x: car.x + f.x, y: GY + f.y, vx: G.rand(-30, 30), vy: 20, r: f.r * 0.6, life: 1.5, floor: GY + 24 });
          }
        }
        S.acc.bead += dt * 40;
        while (S.acc.bead > 1) {
          S.acc.bead--;
          const fx = bx - G.rand(10, 60), top = C.topAt(fx), bot = C.botAt(fx);
          if (top < 50) C.addBead(car, fx, G.rand(top + 4, bot - 8));
        }
      }
    }
    // ドライヤー
    if (A.dry > 0.05) {
      S.acc.air += dt * A.dry * (lowFx ? 20 : 40);
      while (S.acc.air > 1) {
        S.acc.air--;
        F.add({ t: 'air', x: ST.dry + G.rand(-70, 70), y: S.dryY + 50, vx: G.rand(-200, -80), vy: G.rand(380, 600), life: 0.35 });
      }
      if (present(car, ST.dry, -10)) {
        const bx = lx(ST.dry);
        car.wet = Math.max(0, car.wet - dt * 0.3);
        for (let i = car.beads.length - 1; i >= 0; i--) {
          const b = car.beads[i];
          if (Math.abs(b.x - bx) < 70 && Math.random() < dt * 1.6 && car.beads.length > 28) {
            F.add({ t: 'drop', x: car.x + b.x, y: GY + b.y, vx: G.rand(-320, -150), vy: G.rand(-120, 20), r: 2.2, life: 2 });
            car.beads[i] = car.beads[car.beads.length - 1]; car.beads.pop();
          }
        }
        if (Math.random() < dt * 25) {
          const fx = bx + G.rand(-60, 60), top = C.topAt(fx);
          if (top < 50) F.add({ t: 'drop', x: car.x + fx, y: GY + top, vx: G.rand(-380, -160), vy: G.rand(-160, -30), r: 2.4, life: 2 });
        }
      }
    }
  };

  function sprayDrops(car, sx, half, a, dt, n) {
    S.acc.drops += dt * a * n;
    while (S.acc.drops > 1) {
      S.acc.drops--;
      const x = sx + G.rand(-half, half);
      const top = carTopWorld(car, x);
      F.add({ t: 'drop', x: x, y: top - 2, vx: G.rand(-160, 160), vy: G.rand(-260, -60), r: G.rand(1.6, 3), life: 1.6 });
      if (Math.random() < 0.12) F.add({ t: 'mist', x: x, y: top - G.rand(0, 30), vx: G.rand(-20, 20), vy: G.rand(-30, -5), r: G.rand(14, 24), life: G.rand(0.7, 1.1), a: 0.55 });
    }
  }
  function churnFoam(car, bx, half, dt, add, topOnly) {
    for (const f of car.foam) {
      if (f.x > bx - half && f.x < bx + half) {
        f.x += G.rand(-40, 40) * dt; f.y += G.rand(-30, 30) * dt;
        const tp = C.topAt(f.x); if (f.y < tp + 3) f.y = tp + 3;
      }
    }
    if (Math.random() < dt * add) {
      const fx = bx + G.rand(-half, half), top = C.topAt(fx), bot = C.botAt(fx);
      if (top < 50) C.addFoam(car, fx, topOnly ? top + G.rand(4, 20) : G.rand(top + 6, bot - 6), G.rand(14, 26));
    }
  }

  // ---- 描画 (車より奥) ----
  F.drawStationsBack = function (ctx, t, car) {
    const v = G.world.view(1);
    if (v.x1 < ST.pre - 300 || v.x0 > ST.dry + 300) return;
    // (奥側のサイドブラシは手前のブラシに完全に隠れるので描かない)
    // トップブラシの台車 (奥)
    ctx.fillStyle = '#4b5b6c'; ctx.fillRect(ST.top - 124, S.topY - 9, 248, 18);
    ctx.fillStyle = 'rgba(255,255,255,0.2)'; ctx.fillRect(ST.top - 124, S.topY - 9, 248, 3);
    // 奥のドライヤー塔
    const dx = ST.dry + 70;
    ctx.fillStyle = '#56687a'; W_round(ctx, dx - 24, 196, 48, 300, 14); ctx.fill();
    ctx.fillStyle = '#2b3642';
    for (let y = 230; y < 480; y += 16) ctx.fillRect(dx - 14, y, 28, 6);
  };
  function W_round(ctx, x, y, w, h, r) { G.world.roundRect(ctx, x, y, w, h, r); }

  function drawSideBrush(ctx, set, sx, spin, sxScale, lean) {
    if (!set) return;
    const SB = F.SB;
    const per = set.per;
    const fi = Math.floor((((spin % per) + per) % per) / per * SB.frames) % SB.frames;
    const img = set.frames[fi];
    ctx.save();
    ctx.translate(sx, SB.top);
    if (lean) ctx.rotate(lean);
    ctx.drawImage(img, -set.w / 2 * sxScale, -10, set.w * sxScale, set.h);
    ctx.restore();
  }

  // ---- 描画 (車より手前) ----
  F.drawStationsFront = function (ctx, t, car) {
    const v = G.world.view(1);
    if (v.x1 < ST.pre - 300 || v.x0 > ST.dry + 300) return;
    const A = S.act;
    // シャワー (予備すすぎ)
    if (A.pre > 0.03) sprayFan(ctx, car, ST.pre, 50, A.pre, t, 'rgba(190,225,255,', 0.3);
    // すすぎのカーテン
    if (A.rinse > 0.03) sprayFan(ctx, car, ST.rinse, 64, A.rinse, t, 'rgba(210,240,255,', 0.42);
    // ゲート梁 (ノズル)
    beam(ctx, ST.pre, '#3fa8ff', t, A.pre);
    beam(ctx, ST.foam, '#ffffff', t, A.foam, true);
    beam(ctx, ST.rinse, '#7ee0ff', t, A.rinse);
    // 泡の滝 (ノズルから車へ流れ落ちる)
    if (A.foam > 0.05) {
      ctx.globalAlpha = A.foam;
      const fs = C.foamSpr;
      for (let col = -2; col <= 2; col++) {
        const cx = ST.foam + col * 22;
        const bottom = Math.min(GY + 20, carTopWorld(car, cx) + 6);
        const len = bottom - 218;
        for (let i = 0; i < 9; i++) {
          const ph = ((t * 0.9 + i / 9 + col * 0.13) % 1 + 1) % 1;
          const y = 218 + ph * len;
          const s = 13 + 5 * Math.sin(i * 2.1 + col) + ph * 4;
          ctx.drawImage(fs[(i + col + 9) % 3], cx - s + Math.sin(t * 3 + i) * 3, y - s, s * 2, s * 2);
        }
      }
      for (let i = -2; i <= 2; i++) {
        const s = 15 + 3 * Math.sin(t * 7 + i);
        ctx.drawImage(fs[(i + 2) % 3], ST.foam + i * 24 - s, 212 - s * 0.5, s * 2, s * 2);
      }
      ctx.globalAlpha = 1;
    }
    // 手前のサイドブラシ
    for (const [k, spin, set] of [['brushA', S.spinA, F.brushSetA], ['brushB', S.spinB, F.brushSetB]]) {
      const sx = ST[k];
      const touching = present(car, sx, -10) ? 1 : 0;
      const sq = 1 - 0.1 * A[k] * touching;
      const lean = touching ? Math.sin(t * 9) * 0.012 * A[k] : 0;
      drawSideBrush(ctx, set, sx, spin, sq, lean);
      // モーター
      motor(ctx, sx);
    }
    // トップブラシ
    {
      const R = 110, y = S.topY;
      ctx.save(); ctx.translate(ST.top, y); ctx.rotate(S.topSpin);
      const sq = 1 + 0.03 * Math.sin(t * 20) * A.top;
      ctx.drawImage(F.topDisk, -R * sq, -R / sq, R * 2 * sq, R * 2 / sq);
      ctx.restore();
    }
    // ホイールブラシ (床の小さな箱から出ている円盤)
    {
      const x = ST.wheel, y = GY - 44;
      ctx.fillStyle = '#56687a'; G.world.roundRect(ctx, x - 30, GY + 8, 60, 30, 6); ctx.fill();
      ctx.fillStyle = '#ff7a2e'; ctx.fillRect(x - 30, GY + 16, 60, 4);
      ctx.fillStyle = '#7d8a97'; ctx.fillRect(x - 6, y, 12, GY + 10 - y);
      ctx.save(); ctx.translate(x, y); ctx.rotate(S.wheelSpin);
      ctx.drawImage(F.wheelDisk, -46, -46, 92, 92);
      ctx.restore();
    }
    // ドライヤーのフード
    {
      const y = S.dryY, x = ST.dry;
      ctx.fillStyle = '#6d7c8b'; ctx.fillRect(x - 54, 178, 8, y - 178); ctx.fillRect(x + 46, 178, 8, y - 178);
      const g = ctx.createLinearGradient(0, y, 0, y + 52);
      g.addColorStop(0, '#e9eef2'); g.addColorStop(0.6, '#b8c3cd'); g.addColorStop(1, '#8a97a4');
      ctx.fillStyle = g; W_round(ctx, x - 86, y, 172, 52, 20); ctx.fill();
      ctx.fillStyle = '#27313b'; W_round(ctx, x - 70, y + 40, 140, 9, 4); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      for (let i = -3; i <= 3; i++) ctx.fillRect(x + i * 18 - 5, y + 12, 10, 18);
      ctx.fillStyle = '#ffb02e'; ctx.beginPath(); ctx.arc(x + 70, y + 14, 4, 0, Math.PI * 2); ctx.fill();
    }
  };

  function motor(ctx, sx) {
    const g = ctx.createLinearGradient(sx - 30, 0, sx + 30, 0);
    g.addColorStop(0, '#7f8c99'); g.addColorStop(0.4, '#eef2f5'); g.addColorStop(1, '#6c7986');
    ctx.fillStyle = '#5a6672'; ctx.fillRect(sx - 6, 176, 12, 22);
    ctx.fillStyle = g; W_round(ctx, sx - 28, 172, 56, 30, 8); ctx.fill();
    ctx.fillStyle = '#ff7a2e'; ctx.fillRect(sx - 28, 188, 56, 4);
  }

  function beam(ctx, sx, accent, t, act, foam) {
    ctx.fillStyle = '#3d4f63'; W_round(ctx, sx - 34, 180, 68, 34, 6); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(sx - 30, 183, 60, 3);
    ctx.fillStyle = accent; ctx.fillRect(sx - 34, 196, 68, 5);
    ctx.fillStyle = '#1e2731';
    for (let i = -2; i <= 2; i++) ctx.fillRect(sx + i * 12 - 3, 212, 6, 6);
    if (act > 0.05) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = act * (0.6 + 0.4 * Math.sin(t * 12));
      ctx.drawImage(G.spr.glow, sx - 22, 176, 44, 44);
      ctx.restore();
    }
  }

  function sprayFan(ctx, car, sx, half, a, t, rgb, alpha) {
    // 下端は車の形にそう
    const pts = [];
    for (let i = 0; i <= 6; i++) {
      const x = sx - half + i * (half * 2 / 6);
      pts.push([x, Math.min(GY + 40, carTopWorld(car, x))]);
    }
    const g = ctx.createLinearGradient(0, 214, 0, GY);
    g.addColorStop(0, rgb + (alpha * a) + ')'); g.addColorStop(1, rgb + (alpha * 0.45 * a) + ')');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(sx - 26, 216); ctx.lineTo(sx + 26, 216);
    for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath(); ctx.fill();
    // 流れる筋
    ctx.strokeStyle = 'rgba(255,255,255,' + (0.55 * a) + ')'; ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i < 14; i++) {
      const u = (i + 0.5) / 14, x0 = sx - 24 + u * 48, idx = Math.min(6, Math.floor(u * 7));
      const x1 = pts[idx][0], y1 = pts[idx][1];
      const ph = ((t * 3.2 + i * 0.37) % 1);
      const ya = 216 + (y1 - 216) * ph, yb = Math.min(y1, ya + 40);
      const xa = x0 + (x1 - x0) * ph, xb = x0 + (x1 - x0) * Math.min(1, ph + 40 / (y1 - 216));
      ctx.moveTo(xa, ya); ctx.lineTo(xb, yb);
    }
    ctx.stroke();
  }
})();
