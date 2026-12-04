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
    // やわらかい小さなけむり (こわくない明るい灰色)
    F.smokeSpr = G.makeGlow(32, [[0, 'rgba(236,238,242,0.95)'], [0.5, 'rgba(220,224,230,0.5)'], [1, 'rgba(220,224,230,0)']]);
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
            // 泡の量を区画に記録 (窓が開いていれば車の中にも)
            const si = G.wash.segAt(lx);
            G.wash.soap(car, si, p.soap || 0.035);
            if (G.props.WIN_SEGS.indexOf(si) >= 0) G.props.splash(car, 'foam', 0.05);
            dead = true;
          } else if (p.y >= GY + 30) {
            dead = true;
            F.addFloorFoam(p.x, p.r);
          }
          break;
        }
        case 'bubble':
          p.vy -= 18 * dt; p.x += (p.vx + Math.sin(p.age * 3 + p.ph) * 20) * dt; p.y += p.vy * dt;
          if (dead && Math.random() < 0.5) G.audio.pop();
          break;
        case 'smoke':
          p.x += (p.vx || 0) * dt; p.y += (p.vy || -30) * dt; p.r += dt * 26;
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
        case 'smoke': {
          ctx.globalAlpha = Math.sin(Math.min(1, k * 1.4) * Math.PI) * 0.55;
          ctx.drawImage(F.smokeSpr, p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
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

