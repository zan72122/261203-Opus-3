'use strict';
// 大型洗車機 — 進行・カメラ・入力・ループ
(function () {
  const CFG = G.CFG, ST = G.ST, GY = CFG.GROUND, E = CFG.E, X = CFG.X;
  const C = G.car, F = G.fx, W = G.world, A = G.audio;
  const S = G.state = { phase: 'title', t: 0, pt: 0, colorIdx: 0, boost: 0, signal: 'go', trackEnd: -200, conveyor: 0,
    flash: 0, fade: 0, fadeDir: 0, ripples: [], replayA: 0, lastTap: 0, dripAcc: 0, glintAcc: 0, revealed: false, hintT: 0 };
  let car = null;

  function reset(colorIdx) {
    S.colorIdx = colorIdx;
    car = S.car = C.create(colorIdx, 1000 + colorIdx * 77 + ((Math.random() * 1000) | 0), car);
    car.mudVisible = true;
    car.tint = 0.26;
    F.clear(); F.resetStations();
    S.boost = 0; S.signal = 'go'; S.trackEnd = -200; S.flash = 0; S.replayA = 0; S.revealed = false;
    S.sweepT = 0; S.pt = 0;
  }

  function setPhase(p) { S.phase = p; S.pt = 0; }

  // ---- 更新 ----
  function update(dt) {
    S.t += dt; S.pt += dt;
    const ph = S.phase;
    S.boost = Math.max(0, S.boost - dt * 0.8);
    let target = 0;
    if (ph === 'approach') {
      target = CFG.APPROACH_SPEED + S.boost * (CFG.BOOST_SPEED - CFG.APPROACH_SPEED);
      if (S.pt < 1.2) target *= S.pt / 1.2;
      if (car.x + 262 >= E - 6) { setPhase('wash'); }
    } else if (ph === 'wash') {
      target = CFG.CONVEYOR;
      if (car.x + 262 > E + 40) S.signal = 'stop';
      // 先頭が出口を抜けはじめた
      if (!S.revealed && car.x + 262 > X) {
        S.revealed = true; car.shine = 1; A.chime(false);
      }
      if (car.x - 262 > X) {
        setPhase('exit');
        S.flash = 0.6; car.sweep = 0; A.chime(true); A.whoosh();
        car.mudVisible = false; car.foam.length = 0; car.tireMud = 0; car.wet = 0;
        for (let i = 0; i < 60 && car.beads.length < (G.lowFx ? 40 : 70); i++) {
          const lx = G.rand(-245, 245), tp = C.topAt(lx), bt = C.botAt(lx);
          if (tp < 50) C.addBead(car, lx, G.rand(tp + 5, bt - 12));
        }
        F.sparkle(car.x - 120, GY - 200, 80); F.sparkle(car.x + 200, GY - 116, 60); // 大きなキラーン
        for (let i = 0; i < (G.lowFx ? 14 : 26); i++) {
          const lx = G.rand(-250, 250), tp = C.topAt(lx), bt = C.botAt(lx);
          if (tp < 50) F.sparkle(car.x + lx, GY + G.rand(tp, bt), G.rand(16, 40));
        }
      }
    } else if (ph === 'exit') {
      const d = CFG.FINAL_X - car.x;
      target = Math.max(0, Math.min(CFG.CONVEYOR, Math.sqrt(Math.max(0, 2 * 24 * d))));
      if (d < 1.5) { car.x = CFG.FINAL_X; car.v = 0; setPhase('finale'); car.bounce = 1.6; }
    }
    car.v = G.damp(car.v || 0, target, ph === 'exit' ? 8 : 2.2, dt);
    if (ph === 'finale') car.v = 0;
    car.x += car.v * dt;
    car.rot += car.v * dt / C.WR;
    car.bob = G.damp(car.bob, car.v > 3 ? Math.sin(car.x * 0.07) * 0.7 : 0, 8, dt) + (car.bounce || 0);
    if (car.bounce) car.bounce = Math.abs(car.bounce) < 0.05 ? 0 : -car.bounce * Math.pow(0.02, dt) * 0.98;
    car.lights = Math.max(0, car.lights - dt * 1.5);
    if (ph === 'approach') S.trackEnd = car.x - 160;
    if (ph === 'wash' || ph === 'exit') S.conveyor += CFG.CONVEYOR * dt;

    // 泥のしずく (はじまり)
    if (car.mudVisible && (ph === 'title' || ph === 'approach')) {
      S.dripAcc += dt * 1.4;
      while (S.dripAcc > 1) {
        S.dripAcc--;
        const lx = G.rand(-240, 240), bt = C.botAt(lx);
        if (bt > -99) F.add({ t: 'mud', x: car.x + lx, y: GY + bt + 2, vx: 0, vy: 0, r: G.rand(2, 4), life: 2, floor: GY + 6 });
      }
    }
    F.updateStations(dt, car, S.t, ph === 'wash');
    F.update(dt, car);
    updateFoam(dt);
    updateBeads(dt);

    // 鏡面の演出
    if (car.sweep >= 0) { car.sweep += dt / 0.9; if (car.sweep > 1) car.sweep = -1; }
    if (ph === 'wash' && S.revealed) {
      // 出口のラインでキラキラ
      if (Math.random() < dt * 6) {
        const lx = X - car.x + G.rand(75, 120), tp = C.topAt(lx), bt = C.botAt(lx);
        if (tp < 50) F.sparkle(car.x + lx, GY + G.rand(tp, bt), G.rand(10, 22));
      }
    }
    if (ph === 'exit' || ph === 'finale') {
      S.glintAcc += dt;
      const every = ph === 'finale' ? 0.45 : 0.25;
      if (S.glintAcc > every) {
        S.glintAcc = 0;
        const lx = G.rand(-240, 240), tp = C.topAt(lx);
        if (tp < 50) F.sparkle(car.x + lx, GY + tp + G.rand(2, 50), G.rand(12, 26));
        if (ph === 'finale' && Math.random() < 0.25) A.sparkle();
      }
      S.sweepT += dt;
      if (ph === 'finale' && S.sweepT > 4.5) { S.sweepT = 0; car.sweep = 0; }
    }
    if (ph === 'finale') S.replayA = G.damp(S.replayA, S.pt > 4 ? 1 : 0, 3, dt);
    S.flash = Math.max(0, S.flash - dt * 1.2);
    if (S.fadeDir) {
      S.fade += S.fadeDir * dt * 2.2;
      if (S.fadeDir > 0 && S.fade >= 1) { S.fade = 1; reset(S.colorIdx + 1); setPhase('approach'); S.fadeDir = -1; snapCam(); }
      if (S.fadeDir < 0 && S.fade <= 0) { S.fade = 0; S.fadeDir = 0; }
    }
    for (let i = S.ripples.length - 1; i >= 0; i--) { S.ripples[i].a += dt; if (S.ripples[i].a > 0.6) S.ripples.splice(i, 1); }
    S.hintT += dt;

    // カメラ
    let cx, cz, cy = 372;
    if (ph === 'title' || ph === 'approach') { cz = 0.82; cx = Math.max(halfW(cz) - 330, Math.min(car.x + 300, car.x - 300 + halfW(cz))); }
    else if (ph === 'wash') { cx = car.x + 90; cz = 1.0; }
    else { cx = car.x + 20; cz = ph === 'finale' ? 1.07 : 1.0; cy = 384; }
    G.cam.x = G.damp(G.cam.x, cx, 1.6, dt);
    G.cam.zoom = G.damp(G.cam.zoom, cz, 0.9, dt);
    G.cam.y = G.damp(G.cam.y, cy, 1, dt);

    // 音
    const a = F.st.act;
    A.levels({
      water: Math.max(a.pre, a.rinse),
      brush: Math.max(a.brushA, a.brushB, a.top * 0.8, a.wheel * 0.6),
      brushRate: 1 + Math.max(a.brushA, a.brushB),
      fizz: a.foam,
      dryer: a.dry,
      engine: ph === 'approach' ? 1 : ph === 'title' ? 0.6 : ph === 'finale' ? 0.45 : 0.3,
      rev: S.boost
    });
  }
  function halfW(z) { return G.W / 2 / (G.scale * z); }
  function snapCam() {
    G.cam.zoom = 0.82; G.cam.y = 372;
    G.cam.x = Math.max(halfW(0.82) - 330, Math.min(car.x + 300, car.x - 300 + halfW(0.82)));
  }

  function updateFoam(dt) {
    const fo = car.foam;
    for (let i = fo.length - 1; i >= 0; i--) {
      const f = fo[i];
      if (f.gone) { f.a -= dt * 2.6; f.vy += dt * 240; }
      else { if (f.a < 1) f.a = Math.min(1, f.a + dt * 4); f.vy = Math.min(f.vy + dt * 2, 9); }
      f.y += f.vy * dt;
      const bt = C.botAt(f.x);
      if (f.a <= 0 || f.y > bt - f.r * 0.2) { fo[i] = fo[fo.length - 1]; fo.pop(); }
    }
  }
  function updateBeads(dt) {
    const bs = car.beads;
    for (let i = bs.length - 1; i >= 0; i--) {
      const b = bs[i];
      if (b.slide && (S.phase === 'finale' || S.phase === 'exit')) {
        b.vy = Math.min(b.vy + dt * 6, 18);
        b.y += b.vy * dt; b.trail = Math.min(26, (b.trail || 0) + b.vy * dt);
        if (b.y > C.botAt(b.x) - 2) {
          F.add({ t: 'drop', x: car.x + b.x, y: GY + b.y, vx: 0, vy: 30, r: 2.4, life: 2, floor: GY + 6 });
          if (S.phase === 'finale') A.drip(0.7);
          bs[i] = bs[bs.length - 1]; bs.pop();
        }
      } else if (S.phase === 'finale' && Math.random() < dt * 0.05) b.slide = true;
    }
    if (S.phase === 'finale' && bs.length < 26 && Math.random() < dt * 0.6) {
      const lx = G.rand(-240, 240), tp = C.topAt(lx), bt = C.botAt(lx);
      if (tp < 50) C.addBead(car, lx, G.rand(tp + 4, Math.min(bt - 10, tp + 60)));
    }
  }

  // ---- 描画 ----
  function draw() {
    const ctx = G.ctx;
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    const env = { ent: E, exit: X, t: S.t };
    W.drawSky(ctx, S.t);
    W.drawGround(ctx, S.t, S);
    W.drawTunnelBack(ctx, S.t, S);
    F.drawStationsBack(ctx, S.t, car);
    G.setCam(ctx, 1);
    const wetRef = 0.2;
    C.drawReflection(ctx, car, wetRef);
    C.drawShadow(ctx, car, 1);
    C.draw(ctx, car, env);
    F.draw(ctx);
    F.drawStationsFront(ctx, S.t, car);
    W.drawTunnelFront(ctx, S.t, S);
    G.setCam(ctx, 1);
    F.drawAdd(ctx);
    drawUI(ctx);
  }

  function drawUI(ctx) {
    const rs = G.rs, Wd = G.W, H = G.H, m = Math.min(Wd, H);
    ctx.setTransform(rs, 0, 0, rs, 0, 0);
    if (S.flash > 0) { ctx.fillStyle = `rgba(255,255,255,${S.flash})`; ctx.fillRect(0, 0, Wd, H); }
    // タップの波紋
    for (const r of S.ripples) {
      ctx.strokeStyle = `rgba(255,255,255,${(1 - r.a / 0.6) * 0.8})`; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(r.x, r.y, 14 + r.a * 90, 0, Math.PI * 2); ctx.stroke();
    }
    // スタートボタン
    if (S.phase === 'title') {
      const R = m * 0.13 * (1 + 0.05 * Math.sin(S.t * 4));
      const cx = Wd / 2, cy = H * 0.42;
      ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.beginPath(); ctx.arc(cx + 4, cy + 8, R, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#3fa8ff'; ctx.lineWidth = R * 0.1; ctx.beginPath(); ctx.arc(cx, cy, R * 0.92, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#21b35a';
      ctx.beginPath(); ctx.moveTo(cx - R * 0.3, cy - R * 0.45); ctx.lineTo(cx + R * 0.5, cy); ctx.lineTo(cx - R * 0.3, cy + R * 0.45); ctx.closePath(); ctx.fill();
      // 泡のかざり
      for (let i = 0; i < 5; i++) {
        const a = S.t * 0.8 + i * 1.256, rr = R * (1.25 + 0.1 * Math.sin(S.t * 2 + i));
        ctx.globalAlpha = 0.9;
        const bs = R * (0.16 + 0.05 * (i % 2));
        ctx.drawImage(F.bubbleSpr, cx + Math.cos(a) * rr - bs, cy + Math.sin(a) * rr - bs, bs * 2, bs * 2);
      }
      ctx.globalAlpha = 1;
    }
    // もう一回ボタン
    if (S.replayA > 0.02) {
      const R = m * 0.085 * (1 + 0.04 * Math.sin(S.t * 3));
      const p = replayPos();
      ctx.globalAlpha = S.replayA;
      ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.beginPath(); ctx.arc(p.x + 3, p.y + 6, R, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#1f6fd0'; ctx.lineWidth = R * 0.16; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(p.x, p.y, R * 0.5, -Math.PI * 0.35, Math.PI * 1.25); ctx.stroke();
      const ea = -Math.PI * 0.35, ex = p.x + Math.cos(ea) * R * 0.5, ey = p.y + Math.sin(ea) * R * 0.5;
      ctx.fillStyle = '#1f6fd0';
      ctx.beginPath(); ctx.moveTo(ex + R * 0.24, ey - R * 0.05); ctx.lineTo(ex - R * 0.12, ey - R * 0.3); ctx.lineTo(ex - R * 0.06, ey + R * 0.16); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 1; ctx.lineCap = 'butt';
    }
    // 音のボタン (右上・小さめ)
    {
      const r = Math.max(18, m * 0.032), x = Wd - r * 1.6, y = r * 1.6;
      ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#33414f';
      ctx.beginPath(); ctx.moveTo(x - r * 0.5, y - r * 0.2); ctx.lineTo(x - r * 0.25, y - r * 0.2); ctx.lineTo(x + r * 0.08, y - r * 0.5);
      ctx.lineTo(x + r * 0.08, y + r * 0.5); ctx.lineTo(x - r * 0.25, y + r * 0.2); ctx.lineTo(x - r * 0.5, y + r * 0.2); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#33414f'; ctx.lineWidth = r * 0.1;
      if (A.muted) { ctx.beginPath(); ctx.moveTo(x + r * 0.22, y - r * 0.22); ctx.lineTo(x + r * 0.56, y + r * 0.22); ctx.moveTo(x + r * 0.56, y - r * 0.22); ctx.lineTo(x + r * 0.22, y + r * 0.22); ctx.stroke(); }
      else { ctx.beginPath(); ctx.arc(x + r * 0.1, y, r * 0.3, -0.8, 0.8); ctx.stroke(); ctx.beginPath(); ctx.arc(x + r * 0.1, y, r * 0.5, -0.8, 0.8); ctx.stroke(); }
    }
    if (S.fade > 0) { ctx.fillStyle = `rgba(255,255,255,${S.fade})`; ctx.fillRect(0, 0, Wd, H); }
    if (G.debug) {
      ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(4, 4, 420, 22);
      ctx.fillStyle = '#fff'; ctx.font = '13px monospace';
      ctx.fillText(`${S.phase} t=${S.t.toFixed(1)} avg=${G.perf.avg.toFixed(1)}ms rs=${G.rs.toFixed(2)} p=${F.parts.length} f=${car.foam.length} b=${car.beads.length}`, 8, 19);
    }
  }
  function replayPos() { const m = Math.min(G.W, G.H); return { x: G.W - m * 0.14, y: G.H - m * 0.14 }; }

  // ---- 入力 ----
  function toWorld(sx, sy) {
    const k = G.scale * G.cam.zoom;
    return { x: (sx - G.W / 2) / k + G.cam.x, y: (sy - G.H / 2) / k + G.cam.y };
  }
  let down = false, lastMove = 0;
  function onDown(e) {
    e.preventDefault();
    A.init();
    const sx = e.clientX, sy = e.clientY, m = Math.min(G.W, G.H);
    down = true;
    S.ripples.push({ x: sx, y: sy, a: 0 });
    // 音ボタン
    const r = Math.max(18, m * 0.032);
    if (Math.hypot(sx - (G.W - r * 1.6), sy - r * 1.6) < r * 1.4) { A.setMuted(!A.muted); return; }
    if (S.fadeDir) return;
    const w = toWorld(sx, sy);
    const ph = S.phase;
    if (ph === 'title') { setPhase('approach'); A.rev(); return; }
    if (S.replayA > 0.5) {
      const p = replayPos();
      if (Math.hypot(sx - p.x, sy - p.y) < m * 0.11) { S.fadeDir = 1; A.pop(); return; }
    }
    if (ph === 'approach') {
      S.boost = 1; A.rev();
      F.add({ t: 'mist', x: car.x - 262, y: GY - 28, vx: -40, vy: -10, r: 22, life: 1, a: 0.5 });
      return;
    }
    const onCar = Math.abs(w.x - car.x) < 270 && w.y > GY - 210 && w.y < GY + 10;
    if (ph === 'wash') {
      for (let i = 0; i < 4; i++) F.bubble(w.x + G.rand(-30, 30), w.y + G.rand(-20, 20));
      A.pop();
      return;
    }
    if (onCar) {
      A.horn(); car.lights = 1; car.bounce = -3;
      for (let i = 0; i < 6; i++) F.sparkle(w.x + G.rand(-60, 60), w.y + G.rand(-40, 40));
      if (ph === 'finale') car.sweep = 0;
    } else {
      for (let i = 0; i < 3; i++) F.sparkle(w.x + G.rand(-30, 30), w.y + G.rand(-30, 30));
      A.sparkle();
    }
  }
  function onMove(e) {
    if (!down) return;
    const now = performance.now();
    if (now - lastMove < 70) return;
    lastMove = now;
    const w = toWorld(e.clientX, e.clientY);
    if (S.phase === 'wash') F.bubble(w.x, w.y, G.rand(8, 18));
    else if (S.phase === 'exit' || S.phase === 'finale') F.sparkle(w.x, w.y, G.rand(10, 20));
  }
  function onUp() { down = false; }
  G.canvas.addEventListener('pointerdown', onDown, { passive: false });
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp);
  document.addEventListener('gesturestart', e => e.preventDefault());
  document.addEventListener('contextmenu', e => e.preventDefault());
  // iOS で音を確実に鳴らせるよう、指を離したときにも再開を試みる
  window.addEventListener('touchend', () => A.init(), { passive: true });
  window.addEventListener('click', () => A.init());
  document.addEventListener('visibilitychange', () => { if (A.ctx) { if (document.hidden) A.ctx.suspend(); else A.ctx.resume(); } });

  // ---- 起動 ----
  const params = new URLSearchParams(location.search);
  G.debug = params.has('debug');
  if (params.has('fixed')) G.perf.adaptive = false;
  if (params.has('q')) { G.qualityScale = +params.get('q') || 1; if (G.qualityScale < 0.8) G.lowFx = true; }
  W.init(); F.init();
  G.resizeHooks.push(function () {
    F.brushSetA = F.makeSideBrush(0);
    F.brushSetB = F.makeSideBrush(3);
    F.topDisk = F.renderTopDisk();
  });
  G.resize();
  window.addEventListener('resize', () => { clearTimeout(G._rt); G._rt = setTimeout(G.resize, 120); });
  reset(0);
  snapCam();

  // デバッグ: 時間を早送り (ヘッドレス確認用)
  function skip(sec) {
    if (S.phase === 'title') setPhase('approach');
    const n = Math.round(sec * 60);
    for (let i = 0; i < n; i++) update(1 / 60);
  }
  window.__f84 = { skip: skip, S: S, get car() { return car; }, perf: G.perf, draw: draw, update: update, reset: reset, setPhase: setPhase };
  if (params.has('t')) skip(+params.get('t') || 0);

  let last = performance.now();
  function frame(now) {
    const raw = now - last; last = now;
    const dt = Math.min(0.05, raw / 1000);
    update(dt);
    draw();
    if (raw > 0 && raw < 120) G.perfSample(raw);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
