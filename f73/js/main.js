// f73 — main: story timeline, path of the combine, camera, input, render loop
(function () {
  'use strict';
  const F = window.F73;
  const cam = F.cam;
  const WL = F.WL;
  const FD = F.field;
  const S = F.scene;
  const AU = F.audio;

  const Q = new URLSearchParams(location.search);
  const DEBUG = Q.has('debug');
  const SHOT = Q.has('shot');
  const FF = Q.has('t') ? parseFloat(Q.get('t')) : -1;

  const canvas = document.getElementById('c');
  const ctx = canvas.getContext('2d', { alpha: false });
  let scale = 1, maxScale = 2;

  // ---------------- sizing ----------------
  function resize() {
    const W = Math.max(320, window.innerWidth), H = Math.max(240, window.innerHeight);
    const dpr = window.devicePixelRatio || 1;
    scale = Math.min(dpr, maxScale);
    const cap = 2.4e6;
    if (W * H * scale * scale > cap) scale = Math.sqrt(cap / (W * H));
    canvas.width = Math.round(W * scale);
    canvas.height = Math.round(H * scale);
    cam.W = W;
    cam.H = H;
    cam.cx = W / 2;
    cam.f0 = Math.min(H * 0.95, W * 0.78);
    cam.f = cam.f0;
    cam.portrait = H > W * 1.05;
  }
  window.addEventListener('resize', resize);
  resize();

  // ---------------- the combine's path ----------------
  const HF = 4.25 * F.mach.CK; // header front ahead of front axle
  const REAR = 5.45 * F.mach.CK; // straw outlet behind front axle
  function lineSeg(x0, z0, x1, z1, lane, kind) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const th = Math.atan2(z1 - z0, x1 - x0);
    return { kind: kind, lane: lane, len: len, at: (u) => { const f = len ? u / len : 0; return [x0 + (x1 - x0) * f, z0 + (z1 - z0) * f, th]; } };
  }
  function uTurn(xs, zs, xe, ze, a, side) {
    const N = 240;
    const pt = (ph) => [xs + side * a * Math.sin(ph) + ((xe - xs) * (1 - Math.cos(ph))) / 2, zs + ((ze - zs) * (1 - Math.cos(ph))) / 2];
    const tab = [0];
    let prev = pt(0), L = 0;
    for (let i = 1; i <= N; i++) {
      const p = pt((i / N) * Math.PI);
      L += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
      tab.push(L);
      prev = p;
    }
    return {
      kind: 'turn', lane: -1, len: L,
      at: (u) => {
        let lo = 0, hi = N;
        while (hi - lo > 1) { const m = (lo + hi) >> 1; if (tab[m] <= u) lo = m; else hi = m; }
        const fr = (u - tab[lo]) / Math.max(1e-6, tab[hi] - tab[lo]);
        const ph = ((lo + F.clamp(fr, 0, 1)) / N) * Math.PI;
        const p = pt(ph);
        const dx = side * a * Math.cos(ph) + ((xe - xs) * Math.sin(ph)) / 2;
        const dz = ((ze - zs) * Math.sin(ph)) / 2;
        return [p[0], p[1], Math.atan2(dz, dx)];
      },
    };
  }
  function quarter(xs, zs, R) {
    return {
      kind: 'exit', lane: -1, len: (R * Math.PI) / 2,
      at: (u) => { const ps = u / R; return [xs - R * Math.sin(ps), zs - R + R * Math.cos(ps), Math.atan2(-Math.sin(ps), -Math.cos(ps))]; },
    };
  }
  const path = [];
  (function () {
    const L = FD.lanes;
    const xR = WL.X1 + REAR, xL = WL.X0 - REAR;
    const sR = WL.X1 + HF + 0.4, sL = WL.X0 - HF - 0.4;
    path.push(lineSeg(WL.X0 - 25, L[0].zc, xR, L[0].zc, 0, 'lane'));
    path.push(uTurn(xR, L[0].zc, sR, L[1].zc, 5.6, 1));
    path.push(lineSeg(sR, L[1].zc, xL, L[1].zc, 1, 'lane'));
    path.push(uTurn(xL, L[1].zc, sL, L[2].zc, 5.6, -1));
    path.push(lineSeg(sL, L[2].zc, xR, L[2].zc, 2, 'lane'));
    path.push(uTurn(xR, L[2].zc, sR, L[3].zc, 5.6, 1));
    path.push(lineSeg(sR, L[3].zc, xL, L[3].zc, 3, 'lane'));
    path.push(quarter(xL, L[3].zc, 6));
    path.push(lineSeg(xL - 6, L[3].zc - 6, xL - 6, L[3].zc - 9.5, -1, 'stop'));
  })();

  // ---------------- state ----------------
  const comb = F.mach.makeCombine();
  const trac = F.mach.makeTractor();
  const G = {};
  function resetGame() {
    FD.reset();
    F.fx.reset();
    G.phase = 'title';
    G.t = 0;
    G.seg = 0;
    G.u = 0;
    G.v = 0;
    G.boost = 0;
    G.hold = false;
    G.thresh = 0;
    G.grainIn = 0.06;
    G.unloaded = 0;
    G.unload = 'none';
    G.unloadT = 0;
    G.endT = 0;
    G.tod = 0.06;
    G.swallows = false;
    G.larkT = 4;
    G.chirpT = 3;
    G.chimed = false;
    G.flocked = false;
    G.replayA = 0;
    G.dist = 0;
    comb.st.fill = 0.06;
    comb.st.swing = 0;
    comb.st.lights = 0;
    comb.st.beaconOn = true;
    trac.hidden = true;
    trac.st.fill = 0;
    placeCombine();
    G.introK = 0;
    setCamera(0, true);
  }
  function placeCombine() {
    const p = path[G.seg].at(G.u);
    comb.x = p[0];
    comb.z = p[1];
    comb.th = p[2];
  }

  // ---------------- camera ----------------
  const introPose = { x: -13.2, y: 1.16, z: WL.Z0 - 1.7, yh: 0.46 };
  const STOP = { x: WL.X0 - REAR - 6, z: FD.lanes[3].zc - 9.5 };
  // final wide shot: the parked combine sits about a third in from the left, near the setting sun
  function endPose() {
    const p = cam.portrait ? { y: 13, z: WL.Z0 - 30, yh: 0.5 } : { y: 15, z: WL.Z0 - 37, yh: 0.42 };
    p.x = STOP.x + (0.2 * cam.W * (STOP.z - p.z)) / cam.f0;
    return p;
  }
  const camS = { x: 0, y: 0, z: 0, yh: 0.38 };
  function followTarget() {
    const lane = path[G.seg].lane;
    const dir = Math.cos(comb.th) >= 0 ? 1 : -1;
    let tx = comb.x + dir * 0.6;
    const seg = path[G.seg];
    const turning = seg.kind === 'turn';
    const outX = seg.kind === 'exit' || seg.kind === 'stop' ? WL.X0 - 14 : turning ? WL.X0 - 5 : WL.X0 + 3;
    tx = F.clamp(tx, outX, turning ? WL.X1 + 5 : WL.X1 - 3);
    let D = 17.5, y = 4.7;
    if (G.unload === 'swing' || G.unload === 'pour' || G.unload === 'unswing' || G.unload === 'approach') {
      // look down into the trailer from higher up
      D = 25;
      y = 9.5;
      tx = comb.x - 1.5;
    }
    const tz = comb.z - D;
    return { x: tx, y: y, z: tz, yh: cam.portrait ? 0.4 : 0.37 };
  }
  function setCamera(dt, snap) {
    const ft = followTarget();
    if (snap) {
      camS.x = ft.x; camS.y = ft.y; camS.z = ft.z; camS.yh = ft.yh;
    } else {
      const kx = 1 - Math.exp(-dt * 1.1), kz = 1 - Math.exp(-dt * 0.7);
      camS.x += (ft.x - camS.x) * kx;
      camS.y += (ft.y - camS.y) * kz;
      camS.z += (ft.z - camS.z) * kz;
      camS.yh += (ft.yh - camS.yh) * kz;
    }
    // blend from intro pose
    const k = F.sstep(0, 1, G.introK);
    let x = F.lerp(introPose.x, camS.x, k);
    let y = F.lerp(introPose.y, camS.y, k);
    let z = F.lerp(introPose.z, camS.z, k);
    let yh = F.lerp(introPose.yh, camS.yh, k);
    // in portrait the close-up is zoomed in so the field edge fills the screen
    let zm = F.lerp(cam.portrait ? 1.5 : 1, 1, k);
    // ending: pull back & up
    if (G.phase === 'ending' || G.phase === 'done') {
      const e = F.sstep(1.5, 12, G.endT);
      const ep = endPose();
      x = F.lerp(x, ep.x, e);
      y = F.lerp(y, ep.y, e);
      z = F.lerp(z, ep.z, e);
      yh = F.lerp(yh, ep.yh, e);
    }
    cam.f = cam.f0 * zm;
    // breathing sway at title
    if (G.phase === 'title') {
      x += Math.sin(G.clock * 0.3) * 0.15;
      y += Math.sin(G.clock * 0.45) * 0.03;
    }
    cam.x = x;
    cam.y = y;
    cam.z = z;
    cam.yH = cam.H * yh;
  }

  // ---------------- simulation ----------------
  function laneCut(lane) {
    const l = FD.lanes[lane];
    const xh = F.clamp(comb.x + l.dir * HF, WL.X0, WL.X1);
    const xr = F.clamp(comb.x - l.dir * REAR, WL.X0, WL.X1);
    const xw = F.clamp(comb.x, WL.X0, WL.X1);
    let cut = false;
    if (l.dir > 0) {
      if (xh > l.cb + 1e-4) { l.cb = xh; cut = true; }
      if (xr > l.wb) l.wb = xr;
      if (xw > l.tb) l.tb = xw;
    } else {
      if (xh < l.ca - 1e-4) { l.ca = xh; cut = true; }
      if (xr < l.wa) l.wa = xr;
      if (xw < l.ta) l.ta = xw;
    }
    return cut;
  }

  function emit(dt, cutting) {
    const fx = F.fx;
    const c = Math.cos(comb.th), s = Math.sin(comb.th);
    const vx = c * G.v, vz = s * G.v;
    const rot = (lx, lz) => [lx * c - lz * s, lx * s + lz * c];
    const W = [0, 0, 0];
    const rnd = Math.random;
    let n;
    if (cutting) {
      // dust along the cutter bar & reel
      n = poisson(dt * 10 * (1 + G.boost * 0.5));
      for (let i = 0; i < n; i++) {
        F.xLocal(comb, [4.0 + rnd() * 0.5, 0.3 + rnd() * 1.0, (rnd() * 2 - 1) * 4.0], W);
        fx.add('dust', W[0], W[1], W[2], vx * 0.4, 0.3 + rnd() * 0.4, vz * 0.4, 2.0 + rnd(), 0.5 + rnd() * 0.6, { grow: 0.6, alpha: 0.21 });
      }
      n = poisson(dt * 40);
      for (let i = 0; i < n; i++) {
        F.xLocal(comb, [3.9 + rnd() * 0.5, 0.9 + rnd() * 0.8, (rnd() * 2 - 1) * 4.0], W);
        const r = rot(-1 - rnd() * 2, 0);
        fx.add('chaff', W[0], W[1], W[2], vx + r[0], 1 + rnd() * 2, vz + r[1], 1.0 + rnd() * 0.6, 0.03 + rnd() * 0.04);
      }
    }
    if (G.thresh > 0) {
      const k = Math.min(1, G.thresh);
      // chaff spray from the rear spreader
      n = poisson(dt * 110 * k);
      for (let i = 0; i < n; i++) {
        F.xLocal(comb, [-5.55, 0.85 + rnd() * 0.3, (rnd() * 2 - 1) * 0.8], W);
        const r = rot(-2.5 - rnd() * 3.5, (rnd() - 0.5) * 7);
        fx.add('chaff', W[0], W[1], W[2], vx + r[0], 0.3 + rnd() * 1.6, vz + r[1], 1.1 + rnd() * 0.6, 0.04 + rnd() * 0.06);
      }
      n = poisson(dt * 45 * k);
      for (let i = 0; i < n; i++) {
        F.xLocal(comb, [-5.3, 1.1 + rnd() * 0.2, (rnd() * 2 - 1) * 0.5], W);
        const r = rot(-1.2 - rnd(), (rnd() - 0.5) * 0.8);
        fx.add('straw', W[0], W[1], W[2], vx * 0.6 + r[0], -0.3, vz * 0.6 + r[1], 1.1, 0.14 + rnd() * 0.18);
      }
      n = poisson(dt * 5 * k);
      for (let i = 0; i < n; i++) {
        F.xLocal(comb, [-5.8 - rnd(), 0.8 + rnd() * 0.6, (rnd() * 2 - 1) * 1.5], W);
        const r = rot(-1.8, (rnd() - 0.5) * 3);
        fx.add('dust', W[0], W[1], W[2], vx * 0.3 + r[0], 0.4, vz * 0.3 + r[1], 3.2 + rnd(), 0.9 + rnd() * 0.6, { grow: 1.0, alpha: 0.32 });
      }
    }
    // exhaust
    if (G.phase === 'play' || (G.phase === 'ending' && G.endT < 5)) {
      n = poisson(dt * 5);
      for (let i = 0; i < n; i++) {
        F.xLocal(comb, [-2.58, 4.1, -0.5], W);
        fx.add('smoke', W[0], W[1], W[2], vx * 0.5, 1.6 + rnd() * 0.5, vz * 0.5, 2.0, 0.18, { grow: 0.55 });
      }
    }
  }
  function poisson(m) {
    let n = Math.floor(m);
    if (Math.random() < m - n) n++;
    return n;
  }

  // grain unloading into the tractor's trailer during the last lane
  function updateUnload(dt) {
    const seg = path[G.seg];
    const st = comb.st;
    const spoutW = F.xLocal(comb, st.spoutLocal || [-1.9, 3.3, 6.8], []);
    const tz = FD.lanes[3].zc - 6.75;
    switch (G.unload) {
      case 'none':
        if (seg.lane === 3) {
          G.unload = 'approach';
          trac.hidden = false;
          trac.x = comb.x + 36;
          trac.z = tz;
          trac.th = Math.PI;
          trac.v = G.v + 3;
        }
        break;
      case 'approach': {
        // trailer centre (local -5.5) under the spout's final position
        // spout ends up ~1.9 m east of the front axle when swung out (heading west);
        // trailer centre is 5.5 m behind (east of) the tractor's rear axle
        const want = comb.x - Math.cos(comb.th) * 1.86 * F.mach.CK - 5.5;
        const d = trac.x - want;
        const vd = F.clamp(d * 0.8, -1.5, 5) + G.v;
        trac.v = vd;
        if (Math.abs(d) < 0.4) { G.unload = 'swing'; G.unloadT = 0; }
        break;
      }
      case 'swing':
        G.unloadT += dt;
        st.swing = F.sstep(0, 2.4, G.unloadT);
        trac.v = G.v + (trac.x - (comb.x - Math.cos(comb.th) * 1.86 * F.mach.CK - 5.5)) * 0.8;
        if (G.unloadT > 2.5) { G.unload = 'pour'; G.unloadT = 0; }
        break;
      case 'pour': {
        G.unloadT += dt;
        const rate = 0.085;
        if (st.fill > 0.02) {
          const d = Math.min(rate * dt, st.fill);
          G.unloaded += d;
          trac.st.fill = Math.min(1, trac.st.fill + d * 1.05);
        }
        trac.v = G.v;
        // trailer centre stays exactly under the spout
        trac.x = spoutW[0] - 5.5;
        if (st.fill <= 0.02 || comb.x < WL.X0 + 9) { G.unload = 'unswing'; G.unloadT = 0; }
        // grain particles
        const n = poisson(dt * 70);
        for (let i = 0; i < n; i++) {
          F.fx.add('grain', spoutW[0] + (Math.random() - 0.5) * 0.2, spoutW[1], spoutW[2] + (Math.random() - 0.5) * 0.2, Math.cos(comb.th) * G.v * 0.6 + (Math.random() - 0.5) * 0.4, -1 - Math.random(), (Math.random() - 0.5) * 0.4, 1.2, 0.04, { floorY: 1.0 + 1.75 * trac.st.fill });
        }
        if (Math.random() < dt * 4) {
          F.fx.add('dust', spoutW[0], 1.0 + 1.8 * trac.st.fill + 0.4, spoutW[2], 0, 0.5, 0, 1.6, 0.5, { grow: 0.8, alpha: 0.18 });
        }
        break;
      }
      case 'unswing':
        G.unloadT += dt;
        st.swing = 1 - F.sstep(0, 2.4, G.unloadT);
        trac.v = G.v;
        if (G.unloadT > 2.5) { G.unload = 'leave'; G.unloadT = 0; }
        break;
      case 'leave':
        G.unloadT += dt;
        trac.v = Math.min(7, trac.v + dt * 1.5);
        if (trac.x < WL.X0 - 80) { trac.hidden = true; G.unload = 'gone'; }
        break;
    }
    if (!trac.hidden) {
      if (G.unload !== 'pour') trac.x -= trac.v * dt;
      trac.update(dt, trac.v);
    }
    G.pouring = G.unload === 'pour' && st.fill > 0.02;
    G.spoutW = spoutW;
  }

  function update(dt) {
    G.clock += dt;
    S.time = G.clock;
    // wind gust envelope
    FD.wind = 0.75 + 0.35 * Math.sin(G.clock * 0.21) + 0.15 * Math.sin(G.clock * 0.53 + 1);
    if (G.phase === 'title') {
      setCamera(dt, false);
      F.fx.update(dt, FD.wind);
      F.fx.updateBirds(dt, null, G.clock);
      S.setTOD(G.tod);
      return;
    }
    G.t += dt;
    if (G.phase === 'play') {
      G.introK = Math.min(1, G.introK + dt / 6.5);
      // boost by holding
      G.boost += ((G.hold ? 1 : 0) - G.boost) * Math.min(1, dt * 2.2);
      const seg = path[G.seg];
      let v;
      if (seg.kind === 'lane') {
        const xh = comb.x + Math.cos(comb.th) * HF;
        const inField = xh > WL.X0 - 1 && xh < WL.X1 + 1;
        v = G.seg === 0 && !inField && xh < WL.X0 ? 3.4 : 2.75;
      } else if (seg.kind === 'turn') v = 2.6;
      else if (seg.kind === 'exit') v = 2.0;
      else v = Math.max(0, Math.min(1.8, (seg.len - G.u) * 0.7));
      if (seg.kind !== 'stop' && seg.kind !== 'exit') v *= 1 + 0.95 * G.boost;
      G.v += (v - G.v) * Math.min(1, dt * 1.5);
      G.u += G.v * dt;
      G.dist += G.v * dt;
      while (G.u >= path[G.seg].len && G.seg < path.length - 1) {
        G.u -= path[G.seg].len;
        G.seg++;
      }
      if (G.seg === path.length - 1 && G.u >= path[G.seg].len - 0.03) {
        G.u = path[G.seg].len;
        G.phase = 'ending';
        G.endT = 0;
        G.v = 0;
      }
      placeCombine();
      let cutting = false;
      const sg = path[G.seg];
      if (sg.lane >= 0) cutting = laneCut(sg.lane);
      if (cutting) G.thresh = 2.5;
      else G.thresh = Math.max(0, G.thresh - dt);
      G.cutting = cutting;
      emit(dt, cutting);
      // grain tank
      G.grainIn = 0.06 + FD.progress() * 1.32;
      updateUnload(dt);
      comb.st.fill = F.clamp(G.grainIn - G.unloaded, 0, 1);
      // time of day follows the harvest
      const tgt = 0.06 + 0.84 * FD.progress();
      G.tod += (tgt - G.tod) * Math.min(1, dt * 0.5);
      if (G.t > 12 && !G.swallows) { G.swallows = true; F.fx.addSwallows(3); }
    } else {
      // ending
      G.endT += dt;
      G.boost = 0;
      G.thresh = Math.max(0, G.thresh - dt);
      emit(dt, false);
      if (!trac.hidden) updateUnload(dt);
      G.tod = Math.min(1.012, G.tod + dt * 0.008);
      if (G.endT > 3) comb.st.beaconOn = false;
      if (!G.flocked && G.endT > 5) { G.flocked = true; F.fx.startFlock(); }
      if (G.endT > 9 && !G.chimed) { G.chimed = true; AU.chime(); }
      if (G.endT > 15 && G.phase === 'ending') G.phase = 'done';
      if (G.phase === 'done') G.replayA = Math.min(1, G.replayA + dt * 0.8);
    }
    comb.st.lights = F.sstep(0.82, 0.97, G.tod);
    comb.update(dt, G.v);
    S.setTOD(G.tod);
    setCamera(dt, false);
    F.fx.update(dt, FD.wind);
    F.fx.updateBirds(dt, G.swallows && G.phase === 'play' ? comb : null, G.clock);
    if (G.phase === 'ending' && G.endT > 4) F.fx.birds.forEach((b) => { if (b.kind === 'swallow') { b.h += dt * 3; b.r += dt * 4; } });
  }

  // ---------------- sound ----------------
  function updateAudio(dt) {
    if (!AU.ok) return;
    const d = Math.hypot(comb.x - cam.x, comb.z - cam.z, 2 - cam.y);
    let level = F.clamp(15 / d, 0, 1);
    let rpm = 0.75 + 0.4 * G.boost;
    let load = G.thresh > 0 ? 1 : 0.15;
    if (G.phase === 'title') level = 0;
    if (G.phase === 'ending' || G.phase === 'done') {
      const k = F.clamp(1 - (G.endT - 1) / 5, 0, 1);
      rpm = 0.2 + 0.55 * k;
      level *= k;
      load *= k;
    }
    const sx = F.sx(comb.x, Math.max(comb.z, cam.z + 1));
    const pan = F.clamp((sx - cam.cx) / cam.cx, -1, 1);
    AU.engine(level, rpm, load, pan);
    const nearWheat = G.phase === 'title' ? 1 : 1 - F.sstep(0, 0.6, G.introK);
    AU.wind(0.45 + 0.4 * (FD.wind - 0.5), 0.35 + 0.65 * nearWheat * FD.wind);
    AU.pour(G.pouring ? 1 : 0);
    // ambient birds
    if (G.tod < 0.9) {
      G.larkT -= dt;
      if (G.larkT < 0) {
        G.larkT = 9 + Math.random() * 10;
        AU.lark((Math.random() - 0.5) * 1.6, 0.6);
      }
    }
    if (G.swallows && G.phase === 'play') {
      G.chirpT -= dt;
      if (G.chirpT < 0) {
        G.chirpT = 1.5 + Math.random() * 4;
        AU.chirp(pan);
      }
    }
  }

  // ---------------- rendering ----------------
  function draw() {
    const W = cam.W, H = cam.H;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    F.dpr = scale;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    S.drawSky(ctx);
    S.drawClouds(ctx, G.clock);
    S.drawRanges(ctx);
    S.drawTreeLines(ctx);
    S.drawGround(ctx);
    S.drawFarm(ctx);
    S.drawSurround(ctx);
    S.drawRoad(ctx);
    S.drawBales(ctx);
    FD.draw(ctx, G.clock);
    S.drawVergeGrass(ctx, 'verge');
    FD.drawHero(ctx, G.clock, 1);
    S.drawVergeGrass(ctx, 'near');
    // warm evening tint on the land (multiply, fades in below the horizon)
    const tn = S.tint;
    if (tn[0] + tn[1] + tn[2] < 762) {
      ctx.globalCompositeOperation = 'multiply';
      const g = ctx.createLinearGradient(0, cam.yH, 0, cam.yH + H * 0.08);
      g.addColorStop(0, 'rgb(255,255,255)');
      g.addColorStop(1, F.rgb(tn));
      ctx.fillStyle = g;
      ctx.fillRect(0, cam.yH, W, H - cam.yH);
      ctx.globalCompositeOperation = 'source-over';
    }
    // shadows
    const sa = 0.34 * F.clamp((F.light.dir[1] - 0.02) / 0.15, 0, 1);
    const insts = [comb, trac];
    if (sa > 0.01) {
      F.prepInstances(insts);
      F.drawShadows(ctx, insts, sa, (x, z) => {
        const i = Math.floor((z - WL.Z0) / WL.LW);
        // project onto wheat top if the crop next to the machine is standing
        return FD.isUncut(x, z + 3) ? 0.85 : 0.05;
      });
    }
    // light cones on the ground at dusk
    if (comb.st.lights > 0.01) drawLightCones(ctx);
    F.renderInstances(ctx, insts);
    F.fx.draw(ctx);
    if (G.pouring || (G.unload === 'pour')) {
      const a = G.spoutW;
      F.fx.drawStream(ctx, a, [a[0] + Math.cos(comb.th) * 0.3, 1.0 + 1.75 * trac.st.fill, a[2]], G.pouring ? 1 : 0, G.clock);
    }
    F.fx.drawBirds(ctx, G.clock);
    drawGlows(ctx);
    // sun glare at sunset
    if (S.sunScreen && G.tod > 0.8) {
      const [sx, sy] = S.sunScreen;
      const k = F.sstep(0.8, 1.0, G.tod) * 0.35;
      const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, Math.max(W, H) * 0.8);
      g.addColorStop(0, 'rgba(255,200,120,' + k.toFixed(3) + ')');
      g.addColorStop(0.4, 'rgba(255,160,90,' + (k * 0.35).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(255,140,80,0)');
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over';
    }
    // dusk vignette
    if (G.tod > 0.95) {
      const k = F.clamp((G.tod - 0.95) / 0.12, 0, 1) * 0.35;
      const g = ctx.createRadialGradient(W / 2, H * 0.55, Math.min(W, H) * 0.3, W / 2, H * 0.55, Math.max(W, H) * 0.8);
      g.addColorStop(0, 'rgba(20,10,30,0)');
      g.addColorStop(1, 'rgba(20,10,30,' + k.toFixed(3) + ')');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    if (!SHOT) drawUI(ctx);
    if (DEBUG) drawHUD(ctx);
  }

  function drawLightCones(ctx) {
    const k = comb.st.lights;
    ctx.globalCompositeOperation = 'lighter';
    const pts = [[2.4, 0.05, -1.0], [2.4, 0.05, 1.0], [16, 0.05, 6], [16, 0.05, -6]].map((p) => F.xLocal(comb, p, []));
    ctx.beginPath();
    if (F.pathPoly(ctx, pts)) {
      const a = F.xLocal(comb, [2.4, 0, 0], []), b = F.xLocal(comb, [16, 0, 0], []);
      const sa = [F.sx(a[0], a[2]), F.sy(0, a[2])], sb = [F.sx(b[0], Math.max(b[2], cam.z + 1)), F.sy(0, Math.max(b[2], cam.z + 1))];
      const g = ctx.createLinearGradient(sa[0], sa[1], sb[0], sb[1]);
      g.addColorStop(0, 'rgba(255,236,180,' + (0.18 * k).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(255,236,180,0)');
      ctx.fillStyle = g;
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawGlows(ctx) {
    const st = comb.st;
    ctx.globalCompositeOperation = 'lighter';
    if (st.lights > 0.01) {
      for (const zz of [-0.7, -0.35, 0.35, 0.7]) {
        const w = F.xLocal(comb, [2.2, 3.9, zz], []);
        const dz = w[2] - cam.z;
        if (dz < 1) continue;
        const s = cam.f / dz;
        // brighter when facing the camera
        const facing = F.clamp(-Math.sin(comb.th) * 0.9 + 0.1, 0.15, 1);
        const r = (0.3 + 0.35 * facing) * s;
        ctx.globalAlpha = st.lights * (0.3 + 0.6 * facing);
        ctx.drawImage(F.tex.glow, cam.cx + (w[0] - cam.x) * s - r, cam.yH - (w[1] - cam.y) * s - r, r * 2, r * 2);
      }
    }
    if (st.beaconOn && G.phase !== 'title') {
      const w = F.xLocal(comb, [0.45, 4.1, 0.6], []);
      const dz = w[2] - cam.z;
      const s = cam.f / dz;
      const p = Math.max(0, Math.sin(st.beacon * 7));
      const r = 0.6 * s;
      ctx.globalAlpha = 0.25 + 0.6 * p;
      ctx.drawImage(F.tex.amber, cam.cx + (w[0] - cam.x) * s - r, cam.yH - (w[1] - cam.y) * s - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // ---------------- UI (no text) ----------------
  function drawUI(ctx) {
    const W = cam.W, H = cam.H;
    if (G.phase === 'title') {
      const r = Math.min(W, H) * 0.11 * (1 + 0.04 * Math.sin(G.clock * 3));
      const x = W / 2, y = H * 0.5;
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.beginPath();
      ctx.arc(x + 3, y + 5, r, 0, 6.3);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 6.3);
      ctx.fill();
      ctx.fillStyle = 'rgb(200,60,40)';
      ctx.beginPath();
      ctx.moveTo(x - r * 0.3, y - r * 0.45);
      ctx.lineTo(x + r * 0.5, y);
      ctx.lineTo(x - r * 0.3, y + r * 0.45);
      ctx.closePath();
      ctx.fill();
    }
    if (G.phase === 'done' && G.replayA > 0) {
      const r = Math.min(W, H) * 0.06;
      const x = W / 2, y = H - r * 1.5;
      ctx.globalAlpha = G.replayA * (0.85 + 0.15 * Math.sin(G.clock * 2.5));
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 6.3);
      ctx.fill();
      ctx.strokeStyle = 'rgb(200,90,40)';
      ctx.lineWidth = r * 0.16;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(x, y, r * 0.5, -Math.PI * 0.35, Math.PI * 1.25);
      ctx.stroke();
      const ax = x + Math.cos(-Math.PI * 0.35) * r * 0.5, ay = y + Math.sin(-Math.PI * 0.35) * r * 0.5;
      ctx.fillStyle = 'rgb(200,90,40)';
      ctx.beginPath();
      ctx.moveTo(ax + r * 0.24, ay - r * 0.08);
      ctx.lineTo(ax - r * 0.1, ay - r * 0.3);
      ctx.lineTo(ax - r * 0.02, ay + r * 0.16);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  let fpsAcc = 0, fpsN = 0, fps = 0, frameMs = 0;
  function drawHUD(ctx) {
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(4, 4, 330, 66);
    ctx.fillStyle = '#fff';
    ctx.font = '13px monospace';
    ctx.fillText('fps ' + fps.toFixed(0) + '  ms ' + frameMs.toFixed(1) + '  scale ' + scale.toFixed(2), 10, 20);
    ctx.fillText('t ' + G.t.toFixed(1) + ' seg ' + G.seg + ' ' + G.phase + ' ' + G.unload, 10, 36);
    ctx.fillText('prog ' + FD.progress().toFixed(2) + ' tod ' + G.tod.toFixed(2) + ' rows ' + FD.calls + ' p ' + F.fx.list.length, 10, 52);
  }

  // ---------------- input ----------------
  let down = null;
  function screenToGround(X, Y) {
    let dy = Y - cam.yH;
    if (dy < 8) dy = 8;
    const dz = (cam.y * cam.f) / dy;
    return [cam.x + ((X - cam.cx) * dz) / cam.f, cam.z + Math.min(dz, 80)];
  }
  function combineScreenBox() {
    const pts = [[-5.5, 0, -1.6], [-5.5, 4.1, 1.6], [4.8, 0, 4.1], [4.8, 1.5, -4.1], [0, 4.1, 0]];
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const p of pts) {
      const w = F.xLocal(comb, p, []);
      if (w[2] - cam.z < 1) continue;
      const X = F.sx(w[0], w[2]), Y = F.sy(w[1], w[2]);
      x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y);
    }
    return [x0 - 50, x1 + 50, y0 - 50, y1 + 50];
  }
  function onTap(X, Y) {
    if (G.phase === 'title') {
      AU.init();
      G.phase = 'play';
      G.t = 0;
      AU.lark(-0.3, 0.8);
      return;
    }
    if (G.phase === 'done' && G.replayA > 0.5) {
      resetGame();
      G.phase = 'play';
      return;
    }
    const b = combineScreenBox();
    if (G.phase === 'play' && X > b[0] && X < b[1] && Y > b[2] && Y < b[3]) {
      AU.horn();
      comb.st.operatorWave = 1.6;
      return;
    }
    const g = screenToGround(X, Y);
    F.fx.addLark(g[0], g[1]);
    AU.lark(F.clamp((X - cam.cx) / cam.cx, -1, 1), 0.9);
  }
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    AU.init();
    down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
    setTimeout(() => {
      if (down && performance.now() - down.t > 170) G.hold = true;
    }, 190);
  });
  const up = (e) => {
    if (!down) return;
    const dt = performance.now() - down.t;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    if (dt < 320 && moved < 40) onTap(e.clientX, e.clientY);
    down = null;
    G.hold = false;
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', () => { down = null; G.hold = false; });
  canvas.addEventListener('pointerleave', () => { down = null; G.hold = false; });
  document.addEventListener('visibilitychange', () => {
    AU.suspend(document.hidden);
  });

  // ---------------- loop ----------------
  let last = performance.now();
  let slowFrames = 0;
  function frame(now) {
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.1) dt = 0.1;
    if (dt < 0) dt = 0;
    const t0 = performance.now();
    update(dt);
    updateAudio(dt);
    draw();
    frameMs = performance.now() - t0;
    fpsAcc += dt;
    fpsN++;
    if (fpsAcc > 0.5) { fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; }
    // adaptive resolution: if we keep missing frames, lower the backing scale a bit
    if (dt > 0.026 && G.phase !== 'title') slowFrames++;
    else slowFrames = Math.max(0, slowFrames - 1);
    if (slowFrames > 90 && maxScale > 0.85) {
      maxScale = Math.max(0.85, Math.min(maxScale, scale) * 0.85);
      resize();
      slowFrames = 0;
    }
    requestAnimationFrame(frame);
  }

  F.tex.init();
  G.clock = 0;
  resetGame();
  S.setTOD(G.tod);
  // render once so shadows have geometry
  comb.update(0, 0);
  if (FF >= 0) {
    G.phase = 'play';
    const step = 1 / 30;
    let tt = 0;
    while (tt < FF && G.phase !== 'done') {
      update(step);
      tt += step;
      if (G.phase === 'ending' || G.phase === 'done') {
        // keep going until FF
      }
    }
    if (G.phase === 'done' || G.phase === 'ending') {
      while (tt < FF) { update(step); tt += step; }
    }
  }
  if (Q.has('hold')) G.hold = true;
  F.G = G;
  F.comb = comb;
  requestAnimationFrame((t) => { last = t; frame(t); });
})();
