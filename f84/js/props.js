'use strict';
// 大型洗車機 — 車まわりの小物: 後ろの窓 (開け閉め)、ワンちゃん、タオル、片付けのかご
(function () {
  const P = G.props = {};
  const GY = G.CFG.GROUND;

  // 後ろのドアの窓 (ローカル座標)
  const WIN = [[-172, -186.5], [-34, -189.2], [-38, -133], [-180, -133]];
  const WIN_H = 58;
  P.WIN = WIN;
  P.winPath = (function () { const p = new Path2D(); p.moveTo(WIN[0][0], WIN[0][1]); for (let i = 1; i < 4; i++) p.lineTo(WIN[i][0], WIN[i][1]); p.closePath(); return p; })();
  P.notWinPath = (function () {
    const p = new Path2D(); p.rect(-300, -400, 600, 450);
    p.moveTo(WIN[0][0], WIN[0][1]); for (let i = 1; i < 4; i++) p.lineTo(WIN[i][0], WIN[i][1]); p.closePath();
    return p;
  })();
  P.WIN_SEGS = [1, 2, 3, 4]; // 窓にかかる区画
  P.DOG = { x: -106, y: -159 };

  // タオルの場所
  const TOWEL = {
    mirror: { ax: 108, ay: -153, len: 60, w: 30, seg: 7 },
    roof: { ax: 46, ay: -197, len: 66, w: 36, seg: 5 },
    trunk: { ax: -255, ay: -118, len: 56, w: 30, seg: 0 }
  };
  P.TOWEL = TOWEL;
  const TOWEL_COL = [['#ff8fb8', '#ffffff'], ['#7cc8ff', '#ffffff'], ['#ffd65a', '#ff8a3d'], ['#8fe0a0', '#ffffff']];
  const FUR = [
    { fur: '#f5dcae', ear: '#b97a43', muzzle: '#fff5e4' },
    { fur: '#ffffff', ear: '#4a3a33', muzzle: '#ffffff' },
    { fur: '#d9a066', ear: '#8a5428', muzzle: '#f7e2c4' }
  ];

  // 1 台ごとの準備 (毎回少しずつ違う)
  P.setup = function (car, runNo) {
    const r = Math.random;
    const places = ['mirror', 'roof', 'trunk'];
    const hasTowel = runNo === 0 ? true : r() < 0.8;
    car.towel = {
      pos: hasTowel ? places[(runNo === 0 ? 0 : (r() * 3) | 0)] : null,
      state: hasTowel ? 'car' : 'none', col: TOWEL_COL[(r() * TOWEL_COL.length) | 0],
      wet: 0, wind: 0, fly: null, brush: null, flap: 0
    };
    const dogOn = runNo === 0 ? true : r() < 0.85;
    const f = FUR[(r() * FUR.length) | 0];
    car.dog = { on: dogOn, fur: f.fur, ear: f.ear, muzzle: f.muzzle, wet: 0, foam: 0, shake: 0, bark: 0, happy: 0, earFlap: 0,
      sneeze: 0, blink: 2 + r() * 3, look: 0, wetEver: false, fluff: 0 };
    car.win = 0; car.winT = 0; car.inWet = 0;
  };

  // ---- 入力 ----
  // ローカル座標 (lx, ly) でのタップ。処理したら種類を返す
  P.hitCar = function (car, lx, ly) {
    const tw = car.towel;
    if (tw.state === 'car') {
      const a = TOWEL[tw.pos];
      const bx = a.ax - (tw.wind * a.len * 0.6);
      if (lx > Math.min(a.ax, bx) - a.w * 0.9 && lx < a.ax + a.w * 0.9 && ly > a.ay - 22 && ly < a.ay + a.len + 12) return 'towel';
    }
    if (lx > -186 && lx < -30 && ly > -196 && ly < -128) return 'window';
    return null;
  };

  P.tapTowel = function (car, S) {
    const tw = car.towel, a = TOWEL[tw.pos];
    tw.state = 'fly';
    tw.fly = { x: car.x + a.ax, y: GY + car.bob + a.ay + 20, vx: G.rand(-90, 40), vy: -640, rot: 0, vr: G.rand(-6, 6), t: 0 };
    G.audio.whoosh();
    for (let i = 0; i < 5; i++) G.fx.sparkle(car.x + a.ax + G.rand(-20, 20), GY + a.ay + G.rand(0, 40), G.rand(10, 18));
  };
  // ブラシから外れたタオル (ワールド座標から)
  P.flyTowelFrom = function (car, wx, wy) {
    const tw = car.towel;
    tw.state = 'fly'; tw.brush = null;
    tw.fly = { x: wx, y: wy, vx: G.rand(-60, 60), vy: -700, rot: 0, vr: G.rand(-8, 8), t: 0 };
  };

  P.toggleWindow = function (car) {
    car.winT = car.winT > 0.5 ? 0 : 1;
    G.audio.window(car.winT > 0.5);
    if (car.dog.on) { car.dog.happy = 1.2; setTimeout(() => P.bark(car), car.winT > 0.5 ? 450 : 80); }
  };
  P.bark = function (car) {
    const d = car.dog;
    if (!d.on) return;
    d.bark = 0.35; d.happy = Math.max(d.happy, 1);
    G.audio.bark(d.wet > 0.4);
  };

  // 窓が開いているときに、水・泡・風が入る
  P.splash = function (car, kind, amt) {
    if (car.win < 0.3 || amt <= 0) return;
    const d = car.dog, k = amt * car.win;
    if (kind === 'water') {
      car.inWet = Math.min(1, car.inWet + k * 0.5);
      if (d.on) {
        d.wet = Math.min(1, d.wet + k * 1.2);
        if (d.wet > 0.35) d.wetEver = true;
        if (Math.random() < k * 6) G.fx.add({ t: 'drop', x: car.x + P.DOG.x + G.rand(-14, 14), y: GY + P.DOG.y + G.rand(-10, 8), vx: G.rand(-60, 60), vy: G.rand(-120, 0), r: 2, life: 1.5, floor: GY + 6 });
        if (d.foam > 0) d.foam = Math.max(0, d.foam - k * 2);
        d.fluff = Math.max(0, d.fluff - k * 2); // ぬれると もこもこ が しぼむ
      }
    } else if (kind === 'foam') {
      car.inWet = Math.min(1, car.inWet + k * 0.2);
      if (d.on) { d.foam = Math.min(1.4, d.foam + k * 1.5); d.wetEver = d.wetEver || d.foam > 0.6; }
    } else if (kind === 'air') {
      if (d.on) {
        d.earFlap = Math.min(1.5, d.earFlap + k * 4);
        // ぬれた毛を風で乾かすと、もこもこにふくらむ
        const dried = Math.min(d.wet, k * 0.5);
        d.wet -= dried;
        d.fluff = Math.min(1, d.fluff + dried * 1.8);
        if (d.foam > 0) {
          d.foam = Math.max(0, d.foam - k * 1.2);
          if (Math.random() < k * 5) G.fx.add({ t: 'fleck', x: car.x + P.DOG.x, y: GY + P.DOG.y - 16, vx: G.rand(-260, -80), vy: G.rand(-160, -40), r: G.rand(4, 8), life: 1.5, floor: GY + 20 });
        }
        d.happy = Math.max(d.happy, 0.6);
      }
      car.inWet = Math.max(0, car.inWet - k * 0.15);
    }
  };

  // ---- 更新 ----
  P.update = function (dt, car, S) {
    car.win = G.damp(car.win, car.winT, 5, dt);
    const d = car.dog, t = S.t;
    if (d.on) {
      d.bark = Math.max(0, d.bark - dt);
      d.happy = Math.max(0, d.happy - dt * 0.4);
      d.earFlap = Math.max(0, d.earFlap - dt * 1.2);
      d.blink -= dt; if (d.blink < -0.12) d.blink = 2 + Math.random() * 3;
      // 泡が頭にのると くしゅん
      if (d.foam > 0.5 && d.sneeze <= 0 && Math.random() < dt * 0.6) {
        d.sneeze = 0.5; G.audio.sneeze();
        for (let i = 0; i < 4; i++) G.fx.bubble(car.x + P.DOG.x + G.rand(-10, 10), GY + P.DOG.y - 10, G.rand(6, 12));
        d.foam = Math.max(0, d.foam - 0.35);
      }
      d.sneeze = Math.max(0, d.sneeze - dt);
      // ぶるぶる (ぬれたら、窓が開いているときや停車後に体をふる)
      if (d.shake > 0) {
        d.shake -= dt;
        d.wet = Math.max(0, d.wet - dt * 0.7);
        d.foam = Math.max(0, d.foam - dt * 0.8);
        if (Math.random() < dt * 30) {
          const out = car.win > 0.4;
          F_drop(car.x + P.DOG.x + G.rand(-16, 16), GY + car.bob + P.DOG.y + G.rand(-12, 6), out);
        }
      } else if ((d.wet > 0.45 || d.foam > 0.8) && Math.random() < dt * (S.phase === 'finale' ? 0.5 : 0.15)) {
        d.shake = 0.9; G.audio.shake();
      }
    }
    // タオル
    const tw = car.towel;
    tw.wind = Math.max(0, tw.wind - dt * 0.8);
    tw.flap += dt * (2 + tw.wind * 10);
    if (tw.state === 'fly') {
      const f = tw.fly;
      f.t += dt; f.vy += 900 * dt; f.x += f.vx * dt; f.y += f.vy * dt; f.rot += f.vr * dt;
      if (f.t > 1.6) { tw.state = 'basket'; S.towelInBasket = true; }
    }
    // 車内も少しずつ乾く
    if (car.inWet > 0 && car.win < 0.3) car.inWet = Math.max(0, car.inWet - dt * 0.004);
  };
  function F_drop(x, y, out) {
    G.fx.add({ t: 'drop', x: x, y: y, vx: G.rand(-180, 180), vy: G.rand(-220, -40), r: G.rand(1.8, 2.8), life: 1.4, floor: GY + 6 });
  }

  // ---- 描画 (車のローカル座標) ----
  function drawDog(ctx, car, x, y, t, out) {
    const d = car.dog;
    ctx.save();
    ctx.translate(x, y);
    const sh = d.shake > 0 ? Math.sin(t * 40) * 0.34 * Math.min(1, d.shake * 2.5) : 0;
    ctx.rotate(sh + Math.sin(t * 1.4) * 0.05);
    const wet = d.wet;
    const fur = wet > 0.05 ? mix(d.fur, '#8fa0b0', wet * 0.35) : d.fur;
    const earC = wet > 0.05 ? mix(d.ear, '#3a4350', wet * 0.3) : d.ear;
    // 前足 (窓から出ている)
    if (out) {
      ctx.fillStyle = fur;
      for (const px of [-9, 9]) { ctx.beginPath(); ctx.ellipse(px, 26, 6.5, 5, 0, 0, Math.PI * 2); ctx.fill(); }
      ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 0.8;
      for (const px of [-9, 9]) { ctx.beginPath(); ctx.moveTo(px - 2, 28); ctx.lineTo(px - 2, 30.5); ctx.moveTo(px + 2, 28); ctx.lineTo(px + 2, 30.5); ctx.stroke(); }
      // 首
      ctx.fillStyle = fur; ctx.fillRect(-9, 8, 18, 16);
    }
    // もこもこの毛 (ドライヤーで乾かしたあと)
    const fl = d.fluff;
    if (fl > 0.05) {
      ctx.fillStyle = fur;
      for (let i = 0; i < 11; i++) {
        const a = -Math.PI + i * (Math.PI * 2 / 11) + 0.15, rr = 13 + fl * 3;
        ctx.beginPath(); ctx.arc(Math.cos(a) * rr, Math.sin(a) * rr - fl, 4 + fl * 4.5, 0, Math.PI * 2); ctx.fill();
      }
    }
    // 耳 (ぬれると垂れる、風でぱたぱた)
    const flap = d.earFlap > 0 ? -0.9 * Math.min(1, d.earFlap) + Math.sin(t * 22) * 0.45 * Math.min(1, d.earFlap) : 0;
    const droop = 0.25 + wet * 0.45;
    ctx.fillStyle = earC;
    for (const s of [-1, 1]) {
      ctx.save(); ctx.translate(s * 12, -8); ctx.rotate(s * (droop + flap * (s > 0 ? 1 : 0.8)));
      ctx.beginPath(); ctx.ellipse(s * 3, 9, 6 + fl * 2.5, 12 + fl * 2, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    // 顔
    ctx.fillStyle = fur; ctx.beginPath(); ctx.arc(0, 0, 15, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = d.muzzle; ctx.beginPath(); ctx.ellipse(0, 6, 9.5, 7, 0, 0, Math.PI * 2); ctx.fill();
    // ぬれた毛 (先がとがる)
    if (wet > 0.3) {
      ctx.fillStyle = fur;
      ctx.beginPath();
      for (let i = 0; i < 5; i++) { const a = -2.4 + i * 0.4; ctx.moveTo(Math.cos(a) * 13, Math.sin(a) * 13); ctx.lineTo(Math.cos(a + 0.2) * (17 + wet * 3), Math.sin(a + 0.2) * (17 + wet * 3)); ctx.lineTo(Math.cos(a + 0.4) * 13, Math.sin(a + 0.4) * 13); }
      ctx.fill();
    }
    // 目
    const happy = d.happy > 0.3 || d.bark > 0;
    ctx.strokeStyle = '#222'; ctx.fillStyle = '#222'; ctx.lineWidth = 1.8; ctx.lineCap = 'round';
    if (happy || d.blink < 0 || d.sneeze > 0) {
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(s * 6, -2, 2.6, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke(); }
    } else {
      for (const s of [-1, 1]) {
        ctx.beginPath(); ctx.arc(s * 6, -3, 2.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(s * 6 - 0.8, -3.9, 0.9, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#222';
      }
    }
    // ほっぺ
    ctx.fillStyle = 'rgba(255,140,150,0.35)';
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * 10, 4, 3, 2, 0, 0, Math.PI * 2); ctx.fill(); }
    // 鼻
    ctx.fillStyle = '#2a211d'; ctx.beginPath(); ctx.ellipse(0, 2.5, 3.6, 2.6, 0, 0, Math.PI * 2); ctx.fill();
    // 口
    if (d.bark > 0 || d.sneeze > 0.2) {
      ctx.fillStyle = '#7a2b2b'; ctx.beginPath(); ctx.ellipse(0, 9, 4, 3.4 + Math.sin(d.bark * 30) * 0.8, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ff8c9a'; ctx.beginPath(); ctx.ellipse(0, 10.5, 2.6, 1.6, 0, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.strokeStyle = '#2a211d'; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.moveTo(0, 5); ctx.lineTo(0, 7); ctx.arc(-2.4, 7, 2.4, 0, Math.PI * 0.9); ctx.moveTo(0, 7); ctx.arc(2.4, 7, 2.4, Math.PI, Math.PI * 0.1, true); ctx.stroke();
      if (d.happy > 0.5) { ctx.fillStyle = '#ff8c9a'; ctx.beginPath(); ctx.ellipse(0, 10.5, 2.2, 3, 0, 0, Math.PI * 2); ctx.fill(); }
    }
    // しずく
    if (wet > 0.2) {
      ctx.fillStyle = 'rgba(150,205,255,0.9)';
      for (let i = 0; i < 3; i++) {
        const ph = (t * 1.3 + i * 0.37) % 1;
        ctx.beginPath(); ctx.ellipse(-10 + i * 10, 12 + ph * 14, 1.3, 2.2, 0, 0, Math.PI * 2); ctx.fill();
      }
    }
    // 泡のぼうし
    if (d.foam > 0.05) {
      const s = 10 + d.foam * 12;
      ctx.globalAlpha = Math.min(1, d.foam * 2);
      ctx.drawImage(G.car.foamSpr[0], -s, -14 - s * 1.3, s * 2, s * 2);
      ctx.drawImage(G.car.foamSpr[1], -s * 0.2, -10 - s * 1.6, s * 1.4, s * 1.4);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }
  function mix(a, b, k) {
    const pa = hex(a), pb = hex(b);
    return `rgb(${pa[0] + (pb[0] - pa[0]) * k | 0},${pa[1] + (pb[1] - pa[1]) * k | 0},${pa[2] + (pb[2] - pa[2]) * k | 0})`;
  }
  function hex(h) { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }

  // 窓の中 (車内・ワンちゃん・ガラス)。泥より先に描く
  P.drawWindow = function (ctx, car, t) {
    const o = car.win, d = car.dog;
    ctx.save();
    ctx.clip(P.winPath);
    // 車内
    ctx.fillStyle = '#26303b'; ctx.fillRect(-186, -194, 160, 64);
    ctx.fillStyle = car.inWet > 0.2 ? '#3a5a78' : '#3b4754';
    ctx.beginPath(); ctx.moveTo(-180, -146); ctx.quadraticCurveTo(-110, -154, -40, -146); ctx.lineTo(-40, -128); ctx.lineTo(-180, -128); ctx.fill();
    if (car.inWet > 0.2) { // シートがしっとり (水の玉)
      ctx.fillStyle = 'rgba(160,210,255,0.5)';
      for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.arc(-160 + i * 26, -140 + (i % 2) * 4, 2, 0, Math.PI * 2); ctx.fill(); }
    }
    if (d.on && o < 0.45) drawDog(ctx, car, P.DOG.x, P.DOG.y + 2, t, false);
    // ガラス (下にさがる)
    if (o < 0.98) {
      ctx.translate(0, o * WIN_H);
      ctx.fillStyle = 'rgba(16,30,44,0.58)'; ctx.fill(P.winPath);
      ctx.fillStyle = 'rgba(190,225,255,0.2)';
      ctx.beginPath(); ctx.moveTo(-150, -189); ctx.lineTo(-120, -189); ctx.lineTo(-160, -133); ctx.lineTo(-190, -133); ctx.fill();
      ctx.fillStyle = 'rgba(190,225,255,0.1)';
      ctx.beginPath(); ctx.moveTo(-90, -189); ctx.lineTo(-78, -189); ctx.lineTo(-118, -133); ctx.lineTo(-130, -133); ctx.fill();
      // 車内がぬれていると、ガラスがくもる (ワンちゃんの足あと)
      if (car.inWet > 0.25 && o < 0.2) {
        ctx.fillStyle = `rgba(232,240,246,${Math.min(0.55, car.inWet * 0.7)})`; ctx.fill(P.winPath);
        ctx.save(); ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = 'rgba(0,0,0,0.7)';
        pawPrint(ctx, -120, -152, 1); pawPrint(ctx, -82, -164, 0.9);
        ctx.restore();
      }
      // ガラスの上の縁
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(-176, -189, 142, 1.4);
    }
    ctx.restore();
  };
  function pawPrint(ctx, x, y, s) {
    ctx.beginPath(); ctx.ellipse(x, y + 4 * s, 5 * s, 4 * s, 0, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.arc(x - 6 * s + i * 4 * s, y - 2 * s - (i === 1 || i === 2 ? 2 * s : 0), 1.8 * s, 0, Math.PI * 2); ctx.fill(); }
  }
  // 窓から顔を出したワンちゃん (泥より後に描く)
  P.drawDogOut = function (ctx, car, t) {
    if (!car.dog.on || car.win < 0.45) return;
    const k = G.smooth(0.45, 0.9, car.win);
    drawDog(ctx, car, P.DOG.x, P.DOG.y + 2 - k * 8, t, k > 0.5);
  };

  // タオル (車にかかっているとき。ローカル座標)
  P.drawTowel = function (ctx, car, t, dark) {
    const tw = car.towel;
    if (tw.state !== 'car') return;
    const a = TOWEL[tw.pos];
    drawCloth(ctx, a.ax, a.ay, a.w, a.len, tw, t, dark);
  };
  function drawCloth(ctx, ax, ay, w, len, tw, t, dark) {
    const n = 6, pts = [];
    const wind = Math.min(1.2, tw.wind);
    let x = ax, y = ay;
    for (let k = 0; k <= n; k++) {
      pts.push([x, y]);
      const u = k / n;
      const ang = wind * (1.2 + 0.25 * Math.sin(tw.flap * 3 + k)) + Math.sin(t * 1.7 + k * 0.6) * 0.06 * (1 - wind) + Math.sin(tw.flap * 4 + k * 1.3) * 0.2 * wind * u;
      const seg = len / n * (1 - tw.wet * 0.1 + tw.wet * 0.25 * u);
      x -= Math.sin(ang) * seg; y += Math.cos(ang) * seg;
    }
    const half = w / 2;
    const L = [], R = [];
    for (let k = 0; k <= n; k++) {
      const p = pts[k], q = pts[Math.min(n, k + 1)], pp = pts[Math.max(0, k - 1)];
      let dx = q[0] - pp[0], dy = q[1] - pp[1]; const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
      const ww = half * (1 + 0.08 * Math.sin(t * 3 + k));
      L.push([p[0] - dy * ww, p[1] + dx * ww]); R.push([p[0] + dy * ww, p[1] - dx * ww]);
    }
    ctx.save();
    ctx.fillStyle = tw.col[0];
    ctx.beginPath(); ctx.moveTo(L[0][0], L[0][1]);
    for (let k = 1; k <= n; k++) ctx.lineTo(L[k][0], L[k][1]);
    for (let k = n; k >= 0; k--) ctx.lineTo(R[k][0], R[k][1]);
    ctx.closePath(); ctx.fill();
    // しま
    ctx.strokeStyle = tw.col[1]; ctx.lineWidth = 3.2;
    ctx.beginPath();
    for (const k of [4, 5]) { ctx.moveTo(L[k][0], L[k][1]); ctx.lineTo(R[k][0], R[k][1]); }
    ctx.stroke();
    // ふさ
    ctx.strokeStyle = tw.col[0]; ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i <= 5; i++) {
      const u = i / 5, bx = L[n][0] + (R[n][0] - L[n][0]) * u, by = L[n][1] + (R[n][1] - L[n][1]) * u;
      ctx.moveTo(bx, by); ctx.lineTo(bx + (pts[n][0] - pts[n - 1][0]) * 0.35, by + (pts[n][1] - pts[n - 1][1]) * 0.35);
    }
    ctx.stroke();
    // かげ (ぬれると濃い色)
    ctx.fillStyle = `rgba(0,20,50,${0.12 + tw.wet * 0.25 + (dark || 0) * 0.5})`;
    ctx.beginPath(); ctx.moveTo(L[0][0], L[0][1]);
    for (let k = 1; k <= n; k++) ctx.lineTo(L[k][0], L[k][1]);
    for (let k = n; k >= 0; k--) ctx.lineTo((L[k][0] * 2 + R[k][0]) / 3, (L[k][1] * 2 + R[k][1]) / 3);
    ctx.fill();
    if (dark) { ctx.fillStyle = `rgba(12,26,46,${dark * 0.6})`; ctx.beginPath(); ctx.moveTo(L[0][0], L[0][1]); for (let k = 1; k <= n; k++) ctx.lineTo(L[k][0], L[k][1]); for (let k = n; k >= 0; k--) ctx.lineTo(R[k][0], R[k][1]); ctx.fill(); }
    ctx.restore();
  }
  P.drawCloth = drawCloth;

  // ワールド座標: 飛んでいくタオル、片付けのかご
  P.BASKET_X = G.CFG.X + 170;
  P.drawWorld = function (ctx, car, t, S) {
    const tw = car.towel;
    if (tw.state === 'fly') {
      const f = tw.fly;
      ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot);
      drawCloth(ctx, 0, -28, 34, 56, { col: tw.col, wind: 0.3, flap: f.t * 10, wet: tw.wet }, t, 0);
      ctx.restore();
    }
    // かご (出口の先)
    const v = G.world.view(1);
    const bx = P.BASKET_X;
    if (bx < v.x0 - 120 || bx > v.x1 + 120) return;
    const y = GY + 28;
    if (S.towelInBasket) {
      ctx.save(); ctx.translate(bx, y - 44);
      ctx.fillStyle = tw.col[0];
      ctx.beginPath(); ctx.ellipse(0, 0, 40, 14, -0.05, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = tw.col[1]; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-26, -6); ctx.quadraticCurveTo(0, -12, 28, -4); ctx.stroke();
      ctx.restore();
    }
    // かご本体
    ctx.fillStyle = '#c88a4a';
    ctx.beginPath(); ctx.moveTo(bx - 50, y - 46); ctx.lineTo(bx + 50, y - 46); ctx.lineTo(bx + 40, y); ctx.lineTo(bx - 40, y); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#9c6530'; ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 1; i < 4; i++) { const yy = y - 46 + i * 11.5; ctx.moveTo(bx - 50 + i * 2.5, yy); ctx.lineTo(bx + 50 - i * 2.5, yy); }
    for (let i = -3; i <= 3; i++) { ctx.moveTo(bx + i * 14, y - 46); ctx.lineTo(bx + i * 11.5, y); }
    ctx.stroke();
    ctx.fillStyle = '#e0a463'; ctx.fillRect(bx - 54, y - 50, 108, 7);
    ctx.fillStyle = 'rgba(0,0,0,0.15)'; ctx.beginPath(); ctx.ellipse(bx, y + 2, 52, 5, 0, 0, Math.PI * 2); ctx.fill();
  };
})();
