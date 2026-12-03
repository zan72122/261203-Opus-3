'use strict';
// 大型洗車機 — 進行・カメラ・入力・ループ
// トンネルの中では、機械をさわらないと洗えない。どこを・何回・どんな間隔で・どの順番でさわったかで仕上がりが変わる。
(function () {
  const CFG = G.CFG, ST = G.ST, GY = CFG.GROUND, E = CFG.E, X = CFG.X;
  const C = G.car, F = G.fx, W = G.world, A = G.audio, Wsh = G.wash, P = G.props, U = G.ui;
  const WASH_MIN = E - 262 - 8;  // バックで戻れるいちばん手前 (車の中心)
  const S = G.state = { phase: 'title', t: 0, pt: 0, colorIdx: 0, boost: 0, signal: 'go', trackEnd: -200, conveyor: 0,
    flash: 0, fade: 0, fadeDir: 0, fadeAction: 'next', ripples: [], replayA: 0, dripAcc: 0, glintAcc: 0, revealed: false, hintT: 0,
    lever: 'fwd', leverA: 0, run: 0, result: null, flags: {}, towelInBasket: false, backDist: 0, beepT: 0, foamSyncT: 0,
    finT: 0, awarded: false, rainbow: 0, puddle: 0, shakeT: 0, washCount: 0 };
  let car = null;

  function reset(colorIdx) {
    S.colorIdx = colorIdx;
    car = S.car = C.create(colorIdx, 1000 + colorIdx * 77 + ((Math.random() * 1000) | 0), car);
    car.mudVisible = true;
    car.tint = 0.26;
    P.setup(car, U.store.runs + S.run);
    F.clear(); F.resetStations();
    S.boost = 0; S.signal = 'go'; S.trackEnd = -200; S.flash = 0; S.replayA = 0; S.revealed = false;
    S.sweepT = 0; S.pt = 0; S.lever = 'fwd'; S.result = null; S.flags = {}; S.towelInBasket = false; S.backDist = 0;
    S.awarded = false; S.rainbow = 0; S.puddle = 0; S.washCount = 0; S.autoStop = null;
  }
  // もう一回洗う: 同じ車 (汚れ・泡・水玉などそのまま) で入口から
  function rewash() {
    car.x = WASH_MIN; car.v = 0; car.shine = 0; car.sweep = -1; car.tint = 0.26; car.shake = 0;
    F.clear(); F.softResetStations();
    S.revealed = false; S.result = null; S.replayA = 0; S.lever = 'fwd'; S.signal = 'stop'; S.awarded = false;
    S.rainbow = 0; S.puddle = 0; S.flags = { again: true }; S.backDist = 0;
    if (car.towel.state === 'brush') car.towel.state = 'basket'; // からまったままのタオルは、かごへ
    if (car.towel.state === 'basket') S.towelInBasket = true;
    S.autoStop = null;
    car.dog.wetEver = false;
    setPhase('wash');
  }

  function setPhase(p) { S.phase = p; S.pt = 0; }

  // ---- 更新 ----
  function update(dt) {
    S.t += dt; S.pt += dt;
    const ph = S.phase;
    S.boost = Math.max(0, S.boost - dt * 0.8);
    let target = 0, rate = 2.2;
    if (ph === 'approach') {
      target = CFG.APPROACH_SPEED + S.boost * (CFG.BOOST_SPEED - CFG.APPROACH_SPEED);
      if (S.pt < 1.2) target *= S.pt / 1.2;
      if (car.x + 262 >= E - 6) { setPhase('wash'); S.lever = 'fwd'; }
    } else if (ph === 'wash') {
      target = S.lever === 'fwd' ? CFG.CONVEYOR : S.lever === 'back' ? -CFG.CONVEYOR * 0.85 : 0;
      rate = 3;
      if (car.x + 262 > E + 40) S.signal = 'stop';
      // いちばん手前まで戻ったら止まる (ぼよん)
      if (S.lever === 'back' && car.x <= WASH_MIN + 2 && car.v < 0) {
        car.x = WASH_MIN; car.v = 0; S.lever = 'stop'; car.bounce = -2.5; A.boing();
      }
      if (car.v < -5) {
        S.backDist += -car.v * dt;
        S.beepT -= dt;
        if (S.beepT <= 0) { S.beepT = 0.55; A.beep(); car.lights = Math.max(car.lights, 0.5); }
        if (S.backDist > 80) S.flags.back = true;
      }
      // 先頭が出口を抜けはじめた: 仕上がりの光り方を決める
      if (!S.revealed && car.x + 262 > X) {
        S.revealed = true;
        const g = Wsh.grade(car);
        car.shine = g.q;
        if (g.q > 0.55) A.chime(false);
      }
      if (S.revealed && car.x + 262 < X - 20) { S.revealed = false; car.shine = 0; }
      if (car.x - 262 > X) finishWash();
    } else if (ph === 'exit') {
      const d = CFG.FINAL_X - car.x;
      target = Math.max(0, Math.min(CFG.CONVEYOR, Math.sqrt(Math.max(0, 2 * 24 * d))));
      rate = 8;
      if (d < 1.5) { car.x = CFG.FINAL_X; car.v = 0; setPhase('finale'); car.bounce = 1.6; }
    }
    car.v = G.damp(car.v || 0, target, rate, dt);
    if (ph === 'finale' || ph === 'title') car.v = 0;
    car.x += car.v * dt;
    if (ph === 'wash' && car.x < WASH_MIN) car.x = WASH_MIN;
    car.rot += car.v * dt / C.WR;
    car.bob = G.damp(car.bob, Math.abs(car.v) > 3 ? Math.sin(car.x * 0.07) * 0.7 : 0, 8, dt) + (car.bounce || 0);
    if (car.bounce) car.bounce = Math.abs(car.bounce) < 0.05 ? 0 : -car.bounce * Math.pow(0.02, dt) * 0.98;
    car.lights = Math.max(0, car.lights - dt * 1.5);
    car.shake = Math.max(0, car.shake - dt);
    if (ph === 'approach') S.trackEnd = car.x - 160;
    if (ph === 'wash' || ph === 'exit') S.conveyor += car.v * dt * (ph === 'wash' ? 1 : 0) + (ph === 'exit' ? CFG.CONVEYOR * dt : 0);

    // 泥のしずく (はじまり)
    if (car.mudVisible && (ph === 'title' || ph === 'approach')) {
      S.dripAcc += dt * 1.4;
      while (S.dripAcc > 1) {
        S.dripAcc--;
        const lx = G.rand(-240, 240), bt = C.botAt(lx), si = Wsh.segAt(lx);
        if (bt > -99 && car.segs[si].mudL > 0.3) F.add({ t: 'mud', x: car.x + lx, y: GY + bt + 2, vx: 0, vy: 0, r: G.rand(2, 4), life: 2, floor: GY + 6 });
      }
    }
    F.updateStations(dt, car, S.t, ph === 'wash');
    F.update(dt, car);
    P.update(dt, car, S);
    Wsh.tick(car, dt);
    U.update(dt);
    updateFoam(dt);
    syncFoam(dt);
    updateBeads(dt);
    collectEvents();

    // 鏡面の演出
    if (car.sweep >= 0) { car.sweep += dt / 0.9; if (car.sweep > 1) car.sweep = -1; }
    if (ph === 'wash' && S.revealed && car.shine > 0.5) {
      if (Math.random() < dt * 6 * car.shine) {
        const lx = X - car.x + G.rand(75, 120), tp = C.topAt(lx), bt = C.botAt(lx);
        if (tp < 50) F.sparkle(car.x + lx, GY + G.rand(tp, bt), G.rand(10, 22));
      }
    }
    if (ph === 'exit' || ph === 'finale') {
      S.glintAcc += dt;
      const every = (ph === 'finale' ? 0.45 : 0.25) / Math.max(0.15, car.shine);
      if (S.glintAcc > every && car.shine > 0.25) {
        S.glintAcc = 0;
        const lx = G.rand(-240, 240), tp = C.topAt(lx);
        if (tp < 50) F.sparkle(car.x + lx, GY + tp + G.rand(2, 50), G.rand(12, 26));
        if (ph === 'finale' && Math.random() < 0.25) A.sparkle();
      }
      S.sweepT += dt;
      if (ph === 'finale' && S.sweepT > 4.5 && car.shine > 0.4) { S.sweepT = 0; car.sweep = 0; }
    }
    if (ph === 'finale') updateFinale(dt);
    S.leverA = G.damp(S.leverA, ph === 'wash' ? 1 : 0, 5, dt);
    // 止めたまましばらくたつと ▶ が「おして」と光る (故障中は直すのが先)
    S.stopIdle = ph === 'wash' && S.lever === 'stop' && !anyJam() ? (S.stopIdle || 0) + dt : 0;
    S.goHint = G.damp(S.goHint || 0, S.stopIdle > 4 ? 1 : 0, 3, dt);
    S.flash = Math.max(0, S.flash - dt * 1.2);
    if (S.fadeDir) {
      S.fade += S.fadeDir * dt * 2.2;
      if (S.fadeDir > 0 && S.fade >= 1) {
        S.fade = 1;
        if (S.fadeAction === 'rewash') rewash();
        else { S.run++; U.store.color = (S.colorIdx + 1) % C.COLORS.length; U.save(); reset(S.colorIdx + 1); setPhase('approach'); }
        S.fadeDir = -1; snapCam();
      }
      if (S.fadeDir < 0 && S.fade <= 0) { S.fade = 0; S.fadeDir = 0; }
    }
    for (let i = S.ripples.length - 1; i >= 0; i--) { S.ripples[i].a += dt; if (S.ripples[i].a > 0.6) S.ripples.splice(i, 1); }
    S.hintT += dt;
    holdCheck();

    // カメラ
    let cx, cz, cy = 372;
    if (ph === 'title' || ph === 'approach') { cz = 0.82; cx = Math.max(halfW(cz) - 330, Math.min(car.x + 300, car.x - 300 + halfW(cz))); }
    else if (ph === 'wash') { cx = car.x + (S.lever === 'back' ? -40 : 90); cz = 1.0; }
    else { cx = car.x + 20; cz = ph === 'finale' ? 1.07 : 1.0; cy = 384; }
    G.cam.x = G.damp(G.cam.x, cx, 1.6, dt);
    G.cam.zoom = G.damp(G.cam.zoom, cz, 0.9, dt);
    G.cam.y = G.damp(G.cam.y, cy, 1, dt);

    // 音
    const a = F.st.act, ctl = F.st.ctl;
    A.levels({
      water: Math.max(a.pre * Math.min(1.4, 0.6 + ctl.pre.power * 0.4), a.rinse * Math.min(1.4, 0.6 + ctl.rinse.power * 0.4)),
      brush: Math.max(a.brushA, a.brushB, a.top * 0.8, a.wheel * 0.6),
      brushRate: 1 + Math.max(ctl.brushA.power, ctl.brushB.power, ctl.top.power) * 0.8,
      fizz: a.foam,
      dryer: a.dry * Math.min(1.4, 0.6 + ctl.dry.power * 0.4),
      engine: ph === 'approach' ? 1 : ph === 'title' ? 0.6 : ph === 'finale' ? 0.45 : 0.3,
      rev: S.boost
    });
  }
  function halfW(z) { return G.W / 2 / (G.scale * z); }
  function snapCam() {
    if (S.phase === 'wash') { G.cam.zoom = 1; G.cam.y = 372; G.cam.x = car.x + 90; return; }
    G.cam.zoom = 0.82; G.cam.y = 372;
    G.cam.x = Math.max(halfW(0.82) - 330, Math.min(car.x + 300, car.x - 300 + halfW(0.82)));
  }

  // ステーションで起きたことを記録 (シールのもと)
  function collectEvents() {
    const ev = F.st.events;
    for (const e of ev) {
      // こわれたら機械はとまる。直したら また動きだす
      if ((e === 'towelTangle' || e === 'partOff') && S.phase === 'wash' && S.lever !== 'stop') { S.autoStop = S.lever; S.lever = 'stop'; }
      if ((e === 'towelFixed' || e === 'partFixed') && S.autoStop && S.lever === 'stop' && !anyJam()) { S.lever = S.autoStop; S.autoStop = null; }
      if (e === 'towelFixed') S.flags.towel = true;
      else if (e === 'partFixed') S.flags.bolt = true;
      else if (e === 'towelWind') S.flags.towelWind = true;
      else S.flags[e] = true;
    }
    ev.length = 0;
    const mt = Wsh.mountain(car);
    if (mt.avg > 0.6 || mt.full >= 5) S.flags.mountain = true;
    if (F.st.floorMax > 10) S.flags.floorfoam = true;
    if (car.dog.on && car.dog.wetEver) S.flags.wetdog = true;
  }

  function anyJam() { for (const k of F.KEYS) if (F.st.ctl[k].jam) return true; return false; }

  // 出口を完全に抜けた: 仕上がりの発表
  function finishWash() {
    setPhase('exit');
    const g = S.result = Wsh.grade(car);
    S.washCount++;
    car.shine = g.q; car.sweep = g.q > 0.4 ? 0 : -1;
    car.wet = Math.min(0.6, g.wet);
    const key = g.key;
    // 水滴の量はぬれ具合しだい
    const nb = Math.round(10 + g.wet * 60);
    for (let i = 0; i < nb && car.beads.length < (G.lowFx ? 40 : 70); i++) {
      const lx = G.rand(-245, 245), tp = C.topAt(lx), bt = C.botAt(lx);
      if (tp < 50) C.addBead(car, lx, G.rand(tp + 5, bt - 12));
    }
    if (key === 'gold') {
      S.flash = 0.6; A.chime(true); A.whoosh(); setTimeout(() => A.fanfare(), 350);
      F.sparkle(car.x - 120, GY - 200, 80); F.sparkle(car.x + 200, GY - 116, 60);
      for (let i = 0; i < (G.lowFx ? 14 : 26); i++) { const lx = G.rand(-250, 250), tp = C.topAt(lx), bt = C.botAt(lx); if (tp < 50) F.sparkle(car.x + lx, GY + G.rand(tp, bt), G.rand(16, 40)); }
    } else if (key === 'silver' || key === 'drip') {
      S.flash = key === 'silver' ? 0.35 : 0.2; A.chime(key === 'silver'); A.whoosh();
      F.sparkle(car.x - 60, GY - 190, 50);
      for (let i = 0; i < 12; i++) { const lx = G.rand(-250, 250), tp = C.topAt(lx), bt = C.botAt(lx); if (tp < 50) F.sparkle(car.x + lx, GY + G.rand(tp, bt), G.rand(12, 28)); }
    } else if (key === 'bronze') {
      A.powan();
      for (let i = 0; i < 5; i++) { const lx = G.rand(-250, 250), tp = C.topAt(lx); if (tp < 50) F.sparkle(car.x + lx, GY + tp + 20, G.rand(10, 18)); }
    } else if (key === 'stripe' || key === 'dots') {
      A.piko(); car.bounce = -3;
    } else if (key === 'foamcar') {
      for (let i = 0; i < 12; i++) F.bubble(car.x + G.rand(-240, 240), GY - G.rand(60, 200), G.rand(10, 24));
      A.pop();
    } else if (key === 'mud') {
      A.powan(); car.shake = 0.8; setTimeout(() => A.shake(), 100);
    }
    // シールのリスト
    const list = [key];
    const fl = S.flags;
    for (const k of ['mountain', 'wetdog', 'towel', 'bolt', 'back', 'floorfoam']) if (fl[k]) list.push(k);
    // ぬれたワンちゃんをドライヤーで乾かすと もこもこ
    if (car.dog.on && car.dog.fluff > 0.55) { list.push('fluffdog'); car.dog.happy = 1.5; setTimeout(() => P.bark(car), 700); }
    if (car.towel.state === 'car' && fl.towelWind) list.push('cape');
    S.awardList = list;
    U.store.runs++;
    U.store.last = (U.store.last || []).concat([key]).slice(-12);
    U.save();
  }

  function updateFinale(dt) {
    const r = S.result;
    S.finT = S.pt;
    if (!S.awarded && S.pt > 0.8 && r) {
      S.awarded = true;
      const k = G.scale * G.cam.zoom;
      U.award(S.awardList, G.W / 2 + (car.x - G.cam.x) * k, G.H / 2 + (GY - 260 - G.cam.y) * k);
    }
    S.replayA = G.damp(S.replayA, S.pt > 3.5 ? 1 : 0, 3, dt);
    if (!r) return;
    const key = r.key;
    if (key === 'gold') S.rainbow = G.damp(S.rainbow, 1, 0.8, dt);
    // どろんこ: ときどき ぶるぶる して泥をとばす (少しだけ落ちる)
    if (key === 'mud') {
      S.shakeT += dt;
      if (S.shakeT > 3.2) { S.shakeT = 0; car.shake = 0.8; A.shake(); }
      if (car.shake > 0 && Math.random() < dt * 30) {
        const lx = G.rand(-250, 250), tp = C.topAt(lx), bt = C.botAt(lx);
        if (tp < 50) F.add({ t: 'mud', x: car.x + lx, y: GY + G.rand(tp, bt), vx: G.rand(-220, 220), vy: G.rand(-260, -60), r: G.rand(2, 4.5), life: 2, floor: GY + 8 });
      }
    }
    // あわあわ: 泡からシャボン玉がのぼる
    if (key === 'foamcar' && Math.random() < dt * 2.5) F.bubble(car.x + G.rand(-240, 240), GY - G.rand(80, 200), G.rand(8, 20));
    // びしょびしょ: 下に水たまりができる
    if (key === 'drip' || r.wet > 0.3) S.puddle = Math.min(1, S.puddle + dt * 0.08);
    // タオルのマント
    if (car.towel.state === 'car') car.towel.wind = Math.max(car.towel.wind, 0.55 + 0.2 * Math.sin(S.t * 2));
    // 水玉・しましま: ときどき ぴょん
    if ((key === 'dots' || key === 'stripe') && S.pt > 2) {
      S.shakeT += dt;
      if (S.shakeT > 3.5) { S.shakeT = 0; car.bounce = -3; A.piko(); }
    }
  }

  // 泡の見た目を、区画の泡の量にあわせる
  function syncFoam(dt) {
    S.foamSyncT -= dt;
    if (S.foamSyncT > 0) return;
    S.foamSyncT = 0.12;
    const cnt = new Array(Wsh.N).fill(0);
    for (const f of car.foam) if (!f.gone) cnt[Wsh.segAt(f.x)]++;
    for (let i = 0; i < Wsh.N; i++) {
      const s = car.segs[i];
      const want = Math.min(16, s.soap * 9);
      if (cnt[i] < want - 1) {
        for (let k = 0; k < 2; k++) {
          const fx = Wsh.cx(i) + G.rand(-Wsh.SW / 2, Wsh.SW / 2), top = C.topAt(fx), bot = C.botAt(fx);
          if (top < 50 && bot - top > 8) C.addFoam(car, fx, G.rand(top + 6, bot - 4), G.rand(14, 24));
        }
      } else if (s.soap < 0.08 && cnt[i] > 0) {
        for (const f of car.foam) if (!f.gone && Wsh.segAt(f.x) === i) { f.gone = true; break; }
      }
    }
  }

  function updateFoam(dt) {
    const fo = car.foam;
    for (let i = fo.length - 1; i >= 0; i--) {
      const f = fo[i];
      if (f.gone) { f.a -= dt * 2.6; f.vy += dt * 240; }
      else { if (f.a < 1) f.a = Math.min(1, f.a + dt * 4); f.vy = Math.min(f.vy + dt * 1, 2.5); }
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
      } else if (S.phase === 'finale' && Math.random() < dt * (S.result && S.result.wet > 0.3 ? 0.25 : 0.05)) b.slide = true;
    }
    const wetter = S.result && S.result.wet > 0.3;
    if (S.phase === 'finale' && bs.length < (wetter ? 50 : 26) && Math.random() < dt * (wetter ? 2.5 : 0.6)) {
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
    if (S.rainbow > 0.01) drawRainbow(ctx);
    W.drawGround(ctx, S.t, S);
    W.drawTunnelBack(ctx, S.t, S);
    F.drawStationsBack(ctx, S.t, car);
    G.setCam(ctx, 1);
    if (S.puddle > 0.01) {
      ctx.fillStyle = `rgba(150,200,245,${0.35 * S.puddle})`;
      ctx.beginPath(); ctx.ellipse(car.x, GY + 10, 120 + 160 * S.puddle, 9 + 6 * S.puddle, 0, 0, Math.PI * 2); ctx.fill();
    }
    C.drawReflection(ctx, car, 0.2 * (0.4 + 0.6 * (car.shine || 0)));
    C.drawShadow(ctx, car, 1);
    C.draw(ctx, car, env);
    F.draw(ctx);
    F.drawStationsFront(ctx, S.t, car);
    W.drawTunnelFront(ctx, S.t, S);
    G.setCam(ctx, 1);
    P.drawWorld(ctx, car, S.t, S);
    F.drawAdd(ctx);
    drawUI(ctx);
  }
  function drawRainbow(ctx) {
    G.setCam(ctx, 1);
    const cols = ['#ff5a5a', '#ffa23a', '#ffe04a', '#4fd06b', '#3fa8ff', '#9a6bff'];
    ctx.save();
    ctx.globalAlpha = S.rainbow * 0.55;
    ctx.lineWidth = 16;
    for (let i = 0; i < cols.length; i++) {
      ctx.strokeStyle = cols[i];
      ctx.beginPath(); ctx.arc(car.x + 40, GY + 60, 470 - i * 15, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
    }
    ctx.restore();
  }

  function drawUI(ctx) {
    const rs = G.rs, Wd = G.W, H = G.H, m = Math.min(Wd, H);
    ctx.setTransform(rs, 0, 0, rs, 0, 0);
    if (S.flash > 0) { ctx.fillStyle = `rgba(255,255,255,${S.flash})`; ctx.fillRect(0, 0, Wd, H); }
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
      for (let i = 0; i < 5; i++) {
        const a = S.t * 0.8 + i * 1.256, rr = R * (1.25 + 0.1 * Math.sin(S.t * 2 + i));
        ctx.globalAlpha = 0.9;
        const bs = R * (0.16 + 0.05 * (i % 2));
        ctx.drawImage(F.bubbleSpr, cx + Math.cos(a) * rr - bs, cy + Math.sin(a) * rr - bs, bs * 2, bs * 2);
      }
      ctx.globalAlpha = 1;
    }
    // レバー
    U.drawLever(ctx, S.lever, S.leverA, S.t, S.goHint || 0);
    // おわりのボタン
    U.drawReplay(ctx, S.replayA, S.t);
    U.drawRewash(ctx, S.replayA, S.t);
    // シール帳
    U.drawBar(ctx, S.phase === 'title' ? 1 : S.phase === 'finale' ? Math.min(1, S.pt / 0.6) : 0, S.t);
    // 音のボタン (右上・小さめ)
    {
      const r = Math.max(18, m * 0.032), x = Wd - r * 1.6, y = r * 1.6 + (S.phase === 'title' || S.phase === 'finale' ? 0 : 0);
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
      const sm = Wsh.summary(car);
      ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(4, H - 52, 760, 48);
      ctx.fillStyle = '#fff'; ctx.font = '13px monospace';
      ctx.fillText(`${S.phase} t=${S.t.toFixed(1)} avg=${G.perf.avg.toFixed(1)}ms rs=${G.rs.toFixed(2)} p=${F.parts.length} f=${car.foam.length} b=${car.beads.length} lever=${S.lever}`, 8, H - 34);
      ctx.fillText(`clean=${sm.clean.toFixed(2)} streak=${sm.streak.toFixed(2)} spots=${sm.spots.toFixed(2)} soap=${sm.soap.toFixed(2)} wet=${sm.wet.toFixed(2)} res=${S.result ? S.result.key : '-'} flags=${Object.keys(S.flags).join(',')}`, 8, H - 14);
    }
  }

  // ---- 入力 ----
  function toWorld(sx, sy) {
    const k = G.scale * G.cam.zoom;
    return { x: (sx - G.W / 2) / k + G.cam.x, y: (sy - G.H / 2) / k + G.cam.y };
  }
  const pointers = new Map(); // 長押しの判定 (指ごと)
  function holdCheck() {
    const now = performance.now();
    for (const p of pointers.values()) {
      if (p.k && !p.holding && now - p.t0 > 280) { p.holding = true; F.hold(p.k, true); }
    }
  }
  function onDown(e) {
    e.preventDefault();
    A.init();
    const sx = e.clientX, sy = e.clientY, m = Math.min(G.W, G.H);
    const ptr = { t0: performance.now(), k: null, holding: false, lastMove: 0 };
    pointers.set(e.pointerId, ptr);
    S.ripples.push({ x: sx, y: sy, a: 0 });
    // 音ボタン
    const r = Math.max(18, m * 0.032);
    if (Math.hypot(sx - (G.W - r * 1.6), sy - r * 1.6) < r * 1.4) { A.setMuted(!A.muted); return; }
    if (S.fadeDir) return;
    const w = toWorld(sx, sy);
    const ph = S.phase;
    if (ph === 'title') { setPhase('approach'); A.rev(); return; }
    // おわりのボタン
    if (S.replayA > 0.5) {
      const p = U.replayPos();
      if (Math.hypot(sx - p.x, sy - p.y) < p.r * 1.3) { S.fadeDir = 1; S.fadeAction = 'next'; A.pop(); return; }
      const q = U.rewashPos();
      if (Math.hypot(sx - q.x, sy - q.y) < q.r * 1.3) { S.fadeDir = 1; S.fadeAction = 'rewash'; A.pop(); return; }
    }
    // レバー
    if (ph === 'wash') {
      const lv = U.hitLever(sx, sy);
      if (lv) { if (S.lever !== lv) { S.lever = lv; S.autoStop = null; A.click(); if (lv === 'back') S.beepT = 0; } return; }
    }
    const lx = w.x - car.x, ly = w.y - GY - car.bob;
    if (ph === 'approach') {
      const pk = P.hitCar(car, lx, ly);
      if (pk) { tapProp(pk); return; }
      S.boost = 1; A.rev();
      F.add({ t: 'mist', x: car.x - 262, y: GY - 28, vx: -40, vy: -10, r: 22, life: 1, a: 0.5 });
      return;
    }
    if (ph === 'wash') {
      if (F.tapLoose(w.x, w.y)) return;
      const k = F.hitStation(car, w.x, w.y);
      const front = k === 'brushA' || k === 'brushB' || k === 'wheel';
      if (!front || F.st.ctl[k].jam) {
        const pk = P.hitCar(car, lx, ly);
        if (pk && !(k && F.st.ctl[k].jam)) { tapProp(pk); return; }
      }
      if (k) { F.tap(k, car, S.t); ptr.k = k; return; }
      if (F.popFloor(w.x, w.y)) return;
    } else {
      const pk = P.hitCar(car, lx, ly);
      if (pk) { tapProp(pk); return; }
    }
    const onCar = Math.abs(lx) < 270 && ly > -210 && ly < 10;
    if (onCar) { tapCarBody(lx, ly, w); return; }
    if (ph === 'wash') {
      for (let i = 0; i < 4; i++) F.bubble(w.x + G.rand(-30, 30), w.y + G.rand(-20, 20));
      A.pop();
    } else {
      for (let i = 0; i < 3; i++) F.sparkle(w.x + G.rand(-30, 30), w.y + G.rand(-30, 30));
      A.sparkle();
    }
  }
  function tapProp(pk) {
    if (pk === 'towel') { P.tapTowel(car, S); S.flags.towelOff = true; }
    else if (pk === 'window') P.toggleWindow(car);
    else if (pk === 'dog') P.bark(car);
  }
  // 車の体をタップ: 状態でちがう反応
  function tapCarBody(lx, ly, w) {
    const i = Wsh.segAt(lx), s = car.segs[i];
    // 泡の山 → ぽこぽこ割れる
    if (Wsh.excess(car, i) > 0.1) {
      s.soap = Math.max(Wsh.SOAP_MAX * 0.9, s.soap - 0.7);
      for (const j of [i - 1, i + 1]) if (j >= 0 && j < Wsh.N) car.segs[j].soap = Math.max(Math.min(car.segs[j].soap, Wsh.SOAP_MAX), car.segs[j].soap - 0.3);
      for (let k = 0; k < 6; k++) F.bubble(w.x + G.rand(-40, 40), w.y + G.rand(-30, 30), G.rand(10, 22));
      A.pop(); setTimeout(() => A.pop(), 90);
      car.lights = 0.8;
      return;
    }
    A.horn(); car.lights = 1; car.bounce = -3;
    if (car.dog.on && Math.random() < 0.7) setTimeout(() => P.bark(car), 500); // ワンちゃんも返事
    if (s.soap > 0.2) { for (let k = 0; k < 5; k++) F.bubble(w.x + G.rand(-40, 40), w.y + G.rand(-30, 20), G.rand(8, 18)); }
    else if (Wsh.dirtOf(s) > 0.4) { for (let k = 0; k < 5; k++) F.add({ t: 'mud', x: w.x + G.rand(-30, 30), y: w.y, vx: G.rand(-80, 80), vy: G.rand(-160, -40), r: G.rand(2, 4), life: 1.5, floor: GY + 8 }); }
    else { for (let k = 0; k < 6; k++) F.sparkle(w.x + G.rand(-60, 60), w.y + G.rand(-40, 40)); }
    if (S.phase === 'finale' && car.shine > 0.4) car.sweep = 0;
  }
  function onMove(e) {
    const ptr = pointers.get(e.pointerId);
    if (!ptr) return;
    const now = performance.now();
    if (now - ptr.lastMove < 70) return;
    ptr.lastMove = now;
    const w = toWorld(e.clientX, e.clientY);
    if (S.phase === 'wash' && !ptr.k) F.bubble(w.x, w.y, G.rand(8, 18));
    else if (S.phase === 'exit' || S.phase === 'finale') F.sparkle(w.x, w.y, G.rand(10, 20));
  }
  function onUp(e) {
    const ptr = pointers.get(e.pointerId);
    if (ptr && ptr.k) {
      // ほかの指がまだ同じ機械を長押ししていなければ止める
      let other = false;
      for (const [id, p] of pointers) if (id !== e.pointerId && p.k === ptr.k && p.holding) other = true;
      if (!other) F.hold(ptr.k, false);
    }
    pointers.delete(e.pointerId);
  }
  G.canvas.addEventListener('pointerdown', onDown, { passive: false });
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp);
  document.addEventListener('gesturestart', e => e.preventDefault());
  document.addEventListener('contextmenu', e => e.preventDefault());
  window.addEventListener('touchend', () => A.init(), { passive: true });
  window.addEventListener('click', () => A.init());
  document.addEventListener('visibilitychange', () => { if (A.ctx) { if (document.hidden) A.ctx.suspend(); else A.ctx.resume(); } });

  // ---- 起動 ----
  const params = new URLSearchParams(location.search);
  G.debug = params.has('debug');
  G.manual = params.has('manual'); // ヘッドレス確認用: 時間はテストから進める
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
  reset((U.store.color || 0) % C.COLORS.length);
  snapCam();

  // デバッグ / ヘッドレス確認用
  function skip(sec) {
    if (S.phase === 'title') setPhase('approach');
    const n = Math.round(sec * 60);
    for (let i = 0; i < n; i++) update(1 / 60);
  }
  window.__f84 = {
    skip: skip, S: S, get car() { return car; }, perf: G.perf, draw: draw, update: update, reset: reset, setPhase: setPhase,
    tap: (k) => F.tap(k, car, S.t), hold: (k, on) => F.hold(k, on), lever: (m) => { S.lever = m; S.autoStop = null; },
    prop: (k) => tapProp(k), body: (lx, ly) => tapCarBody(lx, ly, { x: car.x + lx, y: GY + ly }),
    grade: () => Wsh.grade(car), summary: () => Wsh.summary(car), rewash: rewash, F: F, U: U,
    // 車の中心がステーション sx に来るまで進める
    goTo: (sx, maxSec) => { const lv = S.lever; S.lever = sx > car.x ? 'fwd' : 'back'; let n = 0; while (Math.abs(car.x - sx) > 6 && n < (maxSec || 60) * 60) { update(1 / 60); n++; } S.lever = lv === 'stop' ? 'stop' : 'stop'; }
  };
  if (params.has('t')) skip(+params.get('t') || 0);

  let last = performance.now();
  function frame(now) {
    const raw = now - last; last = now;
    const dt = Math.min(0.05, raw / 1000);
    if (!G.manual) update(dt);
    draw();
    if (raw > 0 && raw < 120 && !G.manual) G.perfSample(raw);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
