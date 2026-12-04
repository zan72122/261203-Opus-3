// f73 — main: play state, driving the combine, the tractor, failures & mischief, camera, input, render loop
(function () {
  'use strict';
  const F = window.F73;
  const cam = F.cam;
  const WL = F.WL;
  const FD = F.field;
  const S = F.scene;
  const AU = F.audio;
  const IT = F.items;
  const UI = F.ui;
  const FX = F.fx;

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

  // ---------------- constants ----------------
  const CK = F.mach.CK;
  const HF = 4.25 * CK; // header front ahead of front axle
  const REAR = 5.45 * CK; // straw outlet behind front axle
  const RMIN = 5.2; // tightest turning radius
  const ZONES = [3.0, 4.3]; // speed: slow < 3.0 <= just right < 4.3 <= too fast
  const CAP = FD.NCELL * 0.555; // harvested cells that fill the grain tank once
  const TOTAL = FD.NCELL / CAP; // whole field in tanks
  const TRAILER = TOTAL * 1.04; // trailer holds the whole harvest
  const POUR = 0.12; // tank emptied per second
  const SPOUT = [-1.874, 0, 6.777]; // unloading spout (local) when swung out
  const wrap = (a) => {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  };

  // ---------------- scripted path pieces (U-turns, the final park) ----------------
  function lineSeg(x0, z0, x1, z1) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const th = Math.atan2(z1 - z0, x1 - x0);
    return { len: len, at: (u) => { const f = len ? u / len : 0; return [x0 + (x1 - x0) * f, z0 + (z1 - z0) * f, th]; } };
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
      len: L, turn: true,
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
      len: (R * Math.PI) / 2, turn: true,
      at: (u) => { const ps = u / R; return [xs - R * Math.sin(ps), zs - R + R * Math.cos(ps), Math.atan2(-Math.sin(ps), -Math.cos(ps))]; },
    };
  }

  // ---------------- state ----------------
  const comb = F.mach.makeCombine();
  const trac = F.mach.makeTractor();
  const G = {};
  const TR = {};
  const STOP = { x: WL.X0 - REAR - 6, z: FD.lanes[3].zc - 9.5 };
  function resetGame() {
    FD.reset();
    FX.reset();
    G.seed = Q.has('seed') ? parseInt(Q.get('seed')) : (Math.random() * 1e9) | 0;
    IT.reset(G.seed);
    G.phase = 'title';
    G.t = 0;
    G.v = 0;
    G.thr = 0;
    G.hold = false;
    G.omega = 0;
    G.task = { k: 'lane', i: 0 };
    G.path = null;
    G.wp = null;
    G.hdrUp = false;
    G.upT = 0;
    G.jam = null;
    G.stall = false;
    G.shake = 0;
    G.thresh = 0;
    G.tod = 0.06;
    G.swallows = false;
    G.larkT = 4;
    G.chirpT = 3;
    G.chimed = false;
    G.flocked = false;
    G.replayA = 0;
    G.endT = 0;
    G.delivered = 0;
    G.spilled = 0;
    G.spillPour = 0;
    G.aug = { want: 0, kid: false, emptyT: 0, wasEmpty: false, visit: 0, hadTrailer: false };
    G.horn = { n: 0, last: 0 };
    G.called = false;
    G.ls = { n: 0, good: 0, slow: 0, fast: 0, ears: 0 };
    G.stars = [];
    G.run = [];
    G.runSet = {};
    G.newSet = {};
    G.cleanN = 0;
    G.cleanT = 0;
    G.offT = 0;
    G.flatN = 0;
    G.bflyT = 0;
    G.sparrowT = 6;
    G.ending = null;
    G.parked = false;
    G.hints = [];
    G.idleT = 0;
    G.focus = null;
    G.pouring = false;
    TR.st = 'away';
    TR.lag = 0;
    TR.alongT = 0;
    TR.final = false;
    TR.wave = 0;
    comb.x = WL.X0 - 25;
    comb.z = FD.lanes[0].zc;
    comb.th = 0;
    comb.pitch = 0;
    comb.y = 0;
    const st = comb.st;
    st.fill = 0;
    st.swing = 0;
    st.hdrA = 0;
    st.lights = 0;
    st.beaconOn = true;
    st.reelOn = 1;
    st.pose = '';
    st.stuckDraw = null;
    trac.hidden = true;
    trac.st.fill = 0;
    G.introK = 0;
    setCamera(0, true);
  }

  // record an outcome (once per run); remembered across plays
  function outcome(id, wpos) {
    if (G.runSet[id]) return;
    G.runSet[id] = true;
    G.run.push(id);
    const isNew = UI.mark(id);
    if (isNew) {
      G.newSet[id] = true;
      AU.sparkle();
    }
    if (!id.startsWith('star') && !id.startsWith('end')) UI.iconPop(id, wpos || (() => F.xLocal(comb, [-1, 5.6, 0], [])), isNew);
    UI.save();
  }

  // ---------------- camera ----------------
  const introPose = { x: -13.2, y: 1.16, z: WL.Z0 - 1.7, yh: 0.46 };
  // final wide shot: the parked combine sits about a third in from the left, near the setting sun
  function endPose() {
    const p = cam.portrait ? { y: 13, z: WL.Z0 - 30, yh: 0.5 } : { y: 15, z: WL.Z0 - 37, yh: 0.42 };
    p.x = STOP.x + (0.2 * cam.W * (STOP.z - p.z)) / cam.f0;
    return p;
  }
  const camS = { x: 0, y: 0, z: 0, yh: 0.38 };
  function followTarget() {
    const dir = Math.cos(comb.th) >= 0 ? 1 : -1;
    let tx = comb.x + dir * 3; // look a little ahead: stones show up in time
    const inside = comb.x > WL.X0 + 3 && comb.x < WL.X1 - 3 && !G.wp;
    tx = inside ? F.clamp(tx, WL.X0 + 3, WL.X1 - 3) : F.clamp(tx, WL.X0 - 16, WL.X1 + 14);
    let D = 17.5, y = 4.7;
    if (!trac.hidden && (TR.st === 'along' || TR.st === 'come') && TR.lag < 20) {
      // look down into the trailer from higher up
      D = 25;
      y = 9.5;
      tx = comb.x + 1.2 * dir;
    }
    if (comb.z < WL.Z0) D = 15; // out on the road / meadow: come a bit closer
    let z = comb.z - D;
    if (G.focus && G.focus.t > 0 && !(G.jam && !G.jam.freed)) {
      // the child is busy with something on the ground: keep it in view for a while
      const f = G.focus;
      const hw = (cam.W * 0.5 / cam.f0) * Math.max(8, f.z - z) * 0.5;
      tx = F.clamp(tx, f.x - hw, f.x + hw);
      z = Math.min(z, f.z - 10);
    }
    if (G.jam && !G.jam.freed) {
      // stuck: come in close to the header so the stone is easy to find
      D = 13.5;
      y = 4.4;
      tx = comb.x + dir * 2.2;
      z = comb.z - D;
    }
    return { x: tx, y: y, z: z, yh: cam.portrait ? 0.4 : 0.37 };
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
    const k = F.sstep(0, 1, G.introK);
    let x = F.lerp(introPose.x, camS.x, k);
    let y = F.lerp(introPose.y, camS.y, k);
    let z = F.lerp(introPose.z, camS.z, k);
    let yh = F.lerp(introPose.yh, camS.yh, k);
    const zm = F.lerp(cam.portrait ? 1.5 : 1, 1, k);
    if (G.phase === 'ending' || G.phase === 'done') {
      const e = F.sstep(1.5, 12, G.endT);
      const ep = endPose();
      x = F.lerp(x, ep.x, e);
      y = F.lerp(y, ep.y, e);
      z = F.lerp(z, ep.z, e);
      yh = F.lerp(yh, ep.yh, e);
    }
    cam.f = cam.f0 * zm;
    if (G.phase === 'title') {
      x += Math.sin(G.clock * 0.3) * 0.15;
      y += Math.sin(G.clock * 0.45) * 0.03;
    }
    // a small shake when the machine knocks or coughs
    if (G.shake > 0) {
      x += Math.sin(G.clock * 60) * 0.04 * G.shake;
      y += Math.cos(G.clock * 53) * 0.03 * G.shake;
    }
    cam.x = x;
    cam.y = y;
    cam.z = z;
    cam.yH = cam.H * yh;
  }

  // ---------------- particles from the machine ----------------
  function poisson(m) {
    let n = Math.floor(m);
    if (Math.random() < m - n) n++;
    return n;
  }
  const W3 = [0, 0, 0];
  function emit(dt, cutting) {
    const c = Math.cos(comb.th), s = Math.sin(comb.th);
    const vx = c * G.v, vz = s * G.v;
    const rot = (lx, lz) => [lx * c - lz * s, lx * s + lz * c];
    const rnd = Math.random;
    let n;
    if (cutting) {
      n = poisson(dt * 10 * (1 + G.thr * 0.5));
      for (let i = 0; i < n; i++) {
        F.xLocal(comb, [4.0 + rnd() * 0.5, 0.3 + rnd() * 1.0, (rnd() * 2 - 1) * 4.0], W3);
        FX.add('dust', W3[0], W3[1], W3[2], vx * 0.4, 0.3 + rnd() * 0.4, vz * 0.4, 2.0 + rnd(), 0.5 + rnd() * 0.6, { grow: 0.6, alpha: 0.21 });
      }
      n = poisson(dt * 40);
      for (let i = 0; i < n; i++) {
        F.xLocal(comb, [3.9 + rnd() * 0.5, 0.9 + rnd() * 0.8, (rnd() * 2 - 1) * 4.0], W3);
        const r = rot(-1 - rnd() * 2, 0);
        FX.add('chaff', W3[0], W3[1], W3[2], vx + r[0], 1 + rnd() * 2, vz + r[1], 1.0 + rnd() * 0.6, 0.03 + rnd() * 0.04);
      }
    }
    if (G.thresh > 0) {
      const k = Math.min(1, G.thresh);
      n = poisson(dt * 110 * k);
      for (let i = 0; i < n; i++) {
        F.xLocal(comb, [-5.55, 0.85 + rnd() * 0.3, (rnd() * 2 - 1) * 0.8], W3);
        const r = rot(-2.5 - rnd() * 3.5, (rnd() - 0.5) * 7);
        FX.add('chaff', W3[0], W3[1], W3[2], vx + r[0], 0.3 + rnd() * 1.6, vz + r[1], 1.1 + rnd() * 0.6, 0.04 + rnd() * 0.06);
      }
      n = poisson(dt * 45 * k);
      for (let i = 0; i < n; i++) {
        F.xLocal(comb, [-5.3, 1.1 + rnd() * 0.2, (rnd() * 2 - 1) * 0.5], W3);
        const r = rot(-1.2 - rnd(), (rnd() - 0.5) * 0.8);
        FX.add('straw', W3[0], W3[1], W3[2], vx * 0.6 + r[0], -0.3, vz * 0.6 + r[1], 1.1, 0.14 + rnd() * 0.18);
      }
      n = poisson(dt * 5 * k);
      for (let i = 0; i < n; i++) {
        F.xLocal(comb, [-5.8 - rnd(), 0.8 + rnd() * 0.6, (rnd() * 2 - 1) * 1.5], W3);
        const r = rot(-1.8, (rnd() - 0.5) * 3);
        FX.add('dust', W3[0], W3[1], W3[2], vx * 0.3 + r[0], 0.4, vz * 0.3 + r[1], 3.2 + rnd(), 0.9 + rnd() * 0.6, { grow: 1.0, alpha: 0.32 });
      }
    }
    // exhaust while the engine runs
    if (!G.stall && (G.phase === 'play' || (G.phase === 'ending' && G.endT < 5))) {
      n = poisson(dt * 5);
      for (let i = 0; i < n; i++) {
        F.xLocal(comb, [-2.58, 4.1, -0.5], W3);
        FX.add('smoke', W3[0], W3[1], W3[2], vx * 0.5, 1.6 + rnd() * 0.5, vz * 0.5, 2.0, 0.18, { grow: 0.55 });
      }
    }
  }
  function puff(local, n, col, size, hdr) {
    for (let i = 0; i < n; i++) {
      const w = hdr ? F.xLocalH(comb, local, []) : F.xLocal(comb, local, []);
      FX.add(col === 'dust' ? 'dust' : 'smoke', w[0] + (Math.random() - 0.5) * 0.6, w[1] + Math.random() * 0.3, w[2] + (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6, 0.5 + Math.random() * 0.6, (Math.random() - 0.5) * 0.4, 1.8 + Math.random(), size || 0.4, col === 'dust' ? { grow: 0.9, alpha: 0.35 } : { grow: 0.7 });
    }
  }

  // ---------------- the tractor with the grain trailer ----------------
  function alongPose(lag) {
    const sp = F.xLocal(comb, SPOUT, []);
    const c = Math.cos(comb.th), s = Math.sin(comb.th);
    return [sp[0] + (5.5 - lag) * c, sp[2] + (5.5 - lag) * s, comb.th];
  }
  // the strip beside the combine where the trailer would drive must be harvested or off the field
  function sideClear() {
    for (const lag of [0, 5, 10]) {
      const p = alongPose(lag);
      const c = Math.cos(p[2]), s = Math.sin(p[2]);
      for (const d of [1.5, -2.5, -5.5, -8]) {
        const st = FD.stateAt(p[0] + c * d, p[1] + s * d);
        if (st === 0 || st === 2) return false;
      }
    }
    return true;
  }
  const jammed = () => G.jam && !G.jam.freed;
  function updateTractor(dt) {
    const st = comb.st;
    const busy = !!G.path || G.stall;
    switch (TR.st) {
      case 'away':
        // a full tank that is waiting: the tractor comes even across standing wheat (leaving tracks)
        // (or when the child honks for it: it comes straight away, over the crop if it must)
        TR.forced = (st.fill > 0.97 && G.v < 0.3 && !G.stall && !G.path) || (G.called && !busy && !sideClear());
        if (G.phase === 'play' && !busy && st.fill > 0.04 && (((G.called || st.fill >= 0.35 || TR.final) && sideClear()) || TR.forced)) {
          TR.st = 'come';
          TR.lag = 26;
          TR.auto = false;
          TR.alongT = 0;
          G.called = false;
          G.aug.visit = 0;
          const p = alongPose(TR.lag);
          trac.x = p[0];
          trac.z = p[1];
          trac.th = p[2];
          trac.hidden = false;
        }
        break;
      case 'come':
        if (!TR.forced && !sideClear()) TR.lag += dt * 2.5;
        else if (jammed()) TR.lag = Math.max(11, TR.lag - dt * 3.6);
        else TR.lag -= dt * (G.v > 0.2 ? 3.6 : 5);
        if (TR.lag <= 0) {
          TR.lag = 0;
          TR.st = 'along';
          TR.alongT = 0;
          AU.tractorHorn();
          TR.wave = 1.5;
        }
        if (TR.lag > 46) TR.st = 'leave';
        break;
      case 'along': {
        TR.alongT += dt;
        const bad = (!TR.forced && !sideClear()) || Math.abs(G.omega) > 0.18 || (G.path && G.path.cur.turn);
        if (bad) TR.lag += dt * 2.2;
        else if (jammed()) TR.lag = Math.min(11, TR.lag + dt * 3); // back off so the stuck stone can be seen
        else TR.lag = Math.max(0, TR.lag - dt * 2.5);
        if (TR.lag > 30) {
          TR.st = 'away';
          trac.hidden = true;
          if (G.aug.visit > 0.15) { outcome('unload'); G.aug.visit = 0; }
        }
        // the driver unloads by himself if nobody does it for a while
        if (TR.alongT > 6 && !TR.auto && TR.lag < 0.5 && !G.aug.want && st.fill > 0.15) { TR.auto = true; G.aug.want = 1; G.aug.kid = false; G.aug.hadTrailer = true; }
        // the tank is (nearly) empty: close the auger and send the trailer off
        if (G.aug.want && G.aug.hadTrailer && st.fill < 0.03 && st.swing > 0.97) {
          G.aug.lowT = (G.aug.lowT || 0) + dt;
          if (G.aug.lowT > 1.2) { G.aug.want = 0; G.aug.lowT = 0; }
        } else G.aug.lowT = 0;
        const done = !G.aug.want && st.swing < 0.05 && (st.fill < 0.04 || trac.st.fill > 0.995) && TR.alongT > 3;
        if (done) {
          TR.st = 'leave';
          if (G.aug.visit > 0.15) {
            outcome('unload', () => F.xLocal(trac, [-5.5, 4.5, 0], []));
            AU.tractorHorn();
            TR.wave = 1.5;
          }
        }
        break;
      }
      case 'leave':
        TR.forced = false;
        TR.lag -= dt * (TR.final ? 4 : 5);
        if (TR.lag < -48) { TR.st = 'away'; trac.hidden = true; if (TR.final) TR.final = 'gone'; }
        break;
    }
    if (!trac.hidden) {
      const p = alongPose(TR.lag);
      const k = 1 - Math.exp(-dt * 6);
      const ox = trac.x, oz = trac.z;
      trac.x += (p[0] - trac.x) * k;
      trac.z += (p[1] - trac.z) * k;
      trac.th += wrap(p[2] - trac.th) * (1 - Math.exp(-dt * 4));
      const sp = Math.hypot(trac.x - ox, trac.z - oz) / Math.max(1e-4, dt);
      trac.update(dt, sp);
      if (sp > 0.05) {
        for (const zz of [-1.05, 1.05]) {
          FD.forRect(trac, -6.5, 2.8, zz - 0.25, zz + 0.25, (i) => {
            if (FD.st[i] === 0) FD.setState(i, 2);
            FD.setTrk(i);
          });
        }
      }
      if (TR.wave > 0) TR.wave = Math.max(0, TR.wave - dt);
      trac.st.wave = TR.wave;
    }
  }

  // ---------------- unloading auger ----------------
  function updateAuger(dt) {
    const st = comb.st;
    st.swing += F.clamp(G.aug.want - st.swing, -dt / 2.4, dt / 2.4);
    G.pouring = false;
    if (G.aug.want && st.swing > 0.97) {
      const sp = F.xLocal(comb, st.spoutLocal, []);
      G.spoutW = sp;
      const into = !trac.hidden && TR.st === 'along' && TR.lag < 0.9;
      if (into) G.aug.hadTrailer = true;
      if (G.aug.hadTrailer && !(into && trac.st.fill < 0.999) && st.fill > 0.004) {
        // the trailer had to drop back (a turn, a stone): the driver stops the flow and waits
        G.aug.emptyT = 0;
        if (trac.hidden || TR.st === 'away' || TR.st === 'leave') { G.aug.want = 0; G.aug.hadTrailer = false; }
        return;
      }
      if (st.fill > 0.004 && !G.aug.wasEmpty) {
        G.aug.emptyT = 0;
        const d = Math.min(st.fill, POUR * dt);
        st.fill -= d;
        if (into && trac.st.fill < 0.999) {
          G.delivered += d;
          G.aug.visit += d;
          trac.st.fill = Math.min(1, G.delivered / TRAILER);
        } else {
          IT.addPile(sp[0], sp[2], d);
          G.spilled += d;
          G.spillPour += d;
          if (G.spillPour > 0.02) outcome('spill', () => [sp[0], 2.5, sp[2]]);
        }
        G.pouring = true;
        G.pourInto = into;
        const floorY = into ? 1.0 + 1.75 * trac.st.fill : 0.05;
        G.pourFloor = floorY;
        const n = poisson(dt * 70);
        for (let i = 0; i < n; i++) {
          FX.add('grain', sp[0] + (Math.random() - 0.5) * 0.2, sp[1], sp[2] + (Math.random() - 0.5) * 0.2, Math.cos(comb.th) * G.v * 0.6 + (Math.random() - 0.5) * 0.4, -1 - Math.random(), (Math.random() - 0.5) * 0.4, 1.4, 0.04, { floorY: floorY });
        }
        if (Math.random() < dt * 4) FX.add('dust', sp[0], floorY + 0.4, sp[2], 0, 0.5, 0, 1.6, 0.5, { grow: 0.8, alpha: 0.18 });
      } else {
        // nothing left (or nothing at all): a puff of dust and the auger swings home
        if (G.aug.emptyT === 0 && G.aug.wasEmpty) {
          for (let i = 0; i < 4; i++) FX.add('dust', sp[0], sp[1] - 0.3, sp[2], (Math.random() - 0.5), -0.2, (Math.random() - 0.5), 1.5, 0.35, { grow: 0.8, alpha: 0.3 });
          for (let i = 0; i < 5; i++) FX.add('grain', sp[0], sp[1], sp[2], (Math.random() - 0.5) * 0.3, -1, (Math.random() - 0.5) * 0.3, 1.2, 0.04);
          outcome('empty', () => [sp[0], sp[1] + 1.5, sp[2]]);
        }
        G.aug.emptyT += dt;
        if (G.aug.emptyT > 1.0) { G.aug.want = 0; G.aug.wasEmpty = false; G.aug.hadTrailer = false; }
      }
    }
  }

  // ---------------- stones & the jam ----------------
  function startJam(stone, lz) {
    G.jam = { stone: stone, lz: F.clamp(lz, -3.6, 3.6), need: 3, taps: 0, freed: false, t: 0, spin: 0, wig: 0, freedT: 0 };
    stone.st = 'stuck';
    G.stall = true;
    G.hold = false;
    G.thr = 0;
    G.wp = null;
    if (IT.flag) IT.flag.gone = 0.001;
    const st = comb.st;
    st.reelOn = 0;
    st.pose = 'oops';
    st.poseT = 3.5;
    st.stuckDraw = (c, inst) => { if (G.jam && !G.jam.freed) IT.drawStuckStone(c, inst, G.jam.lz, G.jam.wig); };
    AU.clunk();
    G.shake = 1;
    puff([4.0, 0.8, G.jam.lz], 5, 'smoke', 0.35, true);
    outcome('jam');
  }
  function tapStuckStone() {
    const J = G.jam;
    J.taps++;
    J.wig = 1;
    AU.knock(J.taps);
    G.shake = 0.4;
    const w = F.xLocalH(comb, [4.3, 0.5, J.lz], []);
    for (let i = 0; i < 6; i++) FX.add('chaff', w[0], w[1], w[2], (Math.random() - 0.5) * 2, 1 + Math.random() * 2, (Math.random() - 0.5) * 2, 1, 0.05);
    if (J.taps >= J.need) freeStone();
  }
  function freeStone() {
    const J = G.jam;
    J.freed = true;
    J.freedT = 0;
    const side = J.lz >= 0 ? 1 : -1;
    const a = F.xLocalH(comb, [4.3, 0.4, J.lz], []);
    const b = F.xLocal(comb, [4.2, 0, side * 5.9], []);
    const stone = J.stone;
    stone.st = 'flying';
    FX.arc('rock', a, b, 2.0, 0.9, () => {
      stone.x = b[0];
      stone.z = b[2];
      stone.st = 'loose';
      AU.pop(false);
      puff([4.2, 0, side * 5.9], 2, 'dust', 0.3);
    }, 0.3);
    AU.pop(true);
    comb.st.pose = 'thumb';
    comb.st.poseT = 2.5;
    outcome('unjam');
  }
  function restartEngine() {
    AU.restart();
    G.stall = false;
    G.jam = null;
    comb.st.reelOn = 1;
    comb.st.stuckDraw = null;
    G.shake = 0.5;
    for (let i = 0; i < 3; i++) {
      const w = F.xLocal(comb, [-2.58, 4.1, -0.5], []);
      FX.add('smoke', w[0], w[1], w[2], 0, 1.8, 0, 2.2, 0.3, { grow: 0.8 });
    }
  }
  function cough() {
    AU.cough();
    G.shake = 0.8;
    for (let i = 0; i < 3; i++) {
      const w = F.xLocal(comb, [-2.58, 4.1, -0.5], []);
      FX.add('smoke', w[0] + (Math.random() - 0.5) * 0.3, w[1], w[2], (Math.random() - 0.5) * 0.5, 1.0, 0, 2.0, 0.35, { grow: 0.9 });
    }
    comb.st.pose = 'oops';
    comb.st.poseT = 1.5;
    outcome('cough');
  }

  // ---------------- tasks: rows, cleaning up, parking ----------------
  function laneStars() {
    const L = G.ls;
    if (L.n < 120) return 0;
    const fastF = L.fast / L.n, goodF = L.good / L.n;
    if (fastF > 0.2 || L.ears > 8) return 1;
    if (goodF > 0.45) return 3;
    return 2;
  }
  function laneDone(i) {
    const n = laneStars();
    if (n) {
      G.stars.push(n);
      UI.starPop(n, () => F.xLocal(comb, [-1, 5.4, 0], []));
      AU.stars(n);
      outcome('star' + n);
      if (n === 3) { comb.st.pose = 'thumb'; comb.st.poseT = 2.5; }
    }
    G.ls = { n: 0, good: 0, slow: 0, fast: 0, ears: 0 };
    const l = FD.lanes[i];
    const thL = l.dir > 0 ? 0 : Math.PI;
    const aligned = Math.abs(comb.z - l.zc) < 0.5 && Math.abs(wrap(comb.th - thL)) < 0.15;
    if (i < 3) {
      G.task = { k: 'lane', i: i + 1 };
      if (aligned) {
        const sR = WL.X1 + HF + 0.4, sL = WL.X0 - HF - 0.4;
        const zn = FD.lanes[i + 1].zc;
        setPath([l.dir > 0 ? uTurn(comb.x, l.zc, sR, zn, 5.6, 1) : uTurn(comb.x, l.zc, sL, zn, 5.6, -1)], null);
      }
    } else {
      G.task = { k: 'review', aligned: aligned };
    }
  }
  function setPath(segs, onDone) {
    G.path = { segs: segs, i: 0, u: 0, cur: segs[0], onDone: onDone };
  }
  function review() {
    const left = FD.leftover() / FD.NCELL;
    let patches = left > 0.012 && G.cleanN < 4 && G.cleanT < 70 ? FD.patches(10) : [];
    G.patches = patches.slice(0, 4);
    if (patches.length) {
      const p = patches[0];
      G.task = { k: 'clean', tx: p.x, tz: p.z, ph: 0, t: 0 };
      return;
    }
    G.patches = [];
    // the normal way out: quarter turn and roll to the parking spot (as before)
    if (G.task.aligned && Math.abs(comb.x - (WL.X0 - REAR)) < 3) {
      const xL = comb.x, zL = FD.lanes[3].zc;
      setPath([quarter(xL, zL, 6), lineSeg(xL - 6, zL - 6, xL - 6, STOP.z)], onParked);
      G.task = { k: 'park' };
    } else G.task = { k: 'exit' };
  }
  function onParked() {
    G.path = null;
    G.task = { k: 'parked' };
    G.parked = true;
    G.v = 0;
    if (comb.st.fill > 0.04) {
      TR.final = true;
      if (TR.st === 'away' || TR.st === 'leave') TR.st = 'away';
    } else startEnding();
  }
  // where the combine heads for (pursuit) / which line it follows
  function steer(dt) {
    let desired = comb.th;
    const hx = comb.x + Math.cos(comb.th) * HF * 0.8, hz = comb.z + Math.sin(comb.th) * HF * 0.8;
    const pursue = (x, z) => Math.atan2(z - comb.z, x - comb.x);
    const line = (px, pz, thL) => {
      const e = -(comb.x - px) * Math.sin(thL) + (comb.z - pz) * Math.cos(thL);
      return thL + Math.atan2(-e, 6);
    };
    const tk = G.task;
    if (G.wp) {
      desired = pursue(G.wp.x, G.wp.z);
      G.wp.t += dt;
      const d = Math.hypot(G.wp.x - hx, G.wp.z - hz);
      if (d < 2.4 || G.wp.t > 14) {
        G.wp = null;
        if (IT.flag) IT.flag.gone = 0.001;
        FX.sparks(hx, 1.2, hz, 4, 1.0);
        if (tk.k === 'park') G.task = { k: 'exit' };
      }
    } else if (tk.k === 'lane') {
      const l = FD.lanes[tk.i];
      desired = line(0, l.zc, l.dir > 0 ? 0 : Math.PI);
      const endX = l.dir > 0 ? WL.X1 : WL.X0;
      if (l.dir * (comb.x - l.dir * REAR) > l.dir * endX && Math.cos(comb.th) * l.dir > 0.3) laneDone(tk.i);
    } else if (tk.k === 'clean') {
      tk.t += dt;
      G.cleanT += dt;
      desired = pursue(tk.tx, tk.tz);
      const d = Math.hypot(tk.tx - hx, tk.tz - hz);
      if (tk.ph === 0 && d < 2.2) {
        // carry on straight through the patch
        tk.ph = 1;
        tk.tx = comb.x + Math.cos(comb.th) * (HF + 8);
        tk.tz = comb.z + Math.sin(comb.th) * (HF + 8);
      } else if ((tk.ph === 1 && d < 2.5) || tk.t > 25) {
        G.cleanN++;
        G.task = { k: 'review' };
      }
    } else if (tk.k === 'review') {
      review();
    } else if (tk.k === 'exit') {
      desired = pursue(STOP.x, STOP.z + 9);
      if (Math.hypot(comb.x - STOP.x, comb.z - (STOP.z + 9)) < 3) G.task = { k: 'park' };
    } else if (tk.k === 'park') {
      desired = line(STOP.x, 0, -Math.PI / 2);
      if (comb.z <= STOP.z + 0.05) onParked();
    }
    return desired;
  }

  // ---------------- harvesting: what the header, wheels and straw outlet do to the field ----------------
  function harvest(dt) {
    const st = comb.st;
    const up = st.hdrA > 0.12;
    let ncut = 0, nlodge = 0, nflat = 0;
    const fast = G.v > ZONES[1];
    const miss = !up && fast ? F.clamp((G.v - ZONES[1]) / 1.6, 0, 0.32) : 0;
    const near = comb.x > WL.X0 - 12 && comb.x < WL.X1 + 12 && comb.z > WL.Z0 - 12 && comb.z < WL.Z1 + 12;
    if (near && G.v > 0.02) {
      FD.forRect(comb, 2.55, 4.35, -4.05, 4.05, (i) => {
        const s = FD.st[i];
        if (up) {
          if (s === 0) { FD.setState(i, 2); nflat++; }
          return;
        }
        if (s === 0) {
          if (miss && FD.clumpHash(i) < miss) return;
          FD.setState(i, 1);
          ncut++;
        } else if (s === 2) {
          FD.setState(i, 1);
          nlodge++;
        }
      });
      // wheels leave tracks (and push over any standing wheat)
      for (const zz of [-1.5, 1.5]) {
        FD.forRect(comb, -0.3, 0.3, zz - 0.32, zz + 0.32, (i) => {
          if (FD.st[i] === 0) { FD.setState(i, 2); nflat++; }
          FD.setTrk(i);
        });
      }
      // straw drops out of the back in a windrow
      if (G.thresh > 0) {
        FD.forRect(comb, -5.8, -5.15, -0.65, 0.65, (i, lx, lz) => {
          if (FD.st[i] !== 1) return;
          const a = Math.abs(lz);
          const lv = a < 0.2 ? 3 : a < 0.42 ? 2 : 1;
          if (FD.straw[i] < lv) FD.setStraw(i, lv);
        });
      }
    }
    G.flatN += nflat;
    if (G.flatN > 30 && up) outcome('flat');
    const got = (ncut + nlodge * 0.8) / CAP;
    if (got > 0) {
      st.fill += got;
      if (st.fill > 1) {
        // tank overflows: grain trickles down the side
        const ex = st.fill - 1;
        st.fill = 1;
        const w = F.xLocal(comb, [-1.0, 0, -1.9], []);
        IT.addPile(w[0], w[2], ex);
        G.spilled += ex;
        if (Math.random() < dt * 25) {
          const t = F.xLocal(comb, [-1.0 + (Math.random() - 0.5) * 2, 3.6, -1.3], []);
          FX.add('grain', t[0], t[1], t[2], 0, 0.3, -0.6 * Math.cos(comb.th), 1.5, 0.04);
        }
        if (G.spilled > 0.03) outcome('spill');
      }
    }
    // row statistics for the stars
    if (ncut > 0) {
      G.ls.n += ncut;
      if (G.v < ZONES[0]) G.ls.slow += ncut;
      else if (G.v < ZONES[1]) G.ls.good += ncut;
      else G.ls.fast += ncut;
      // just right: a few golden glints go into the tank
      if (G.v >= ZONES[0] && G.v < ZONES[1] && Math.random() < dt * 3) {
        const w = F.xLocal(comb, [-1.0 + Math.random() * 1.2, 3.7, (Math.random() - 0.5) * 1.6], []);
        FX.sparks(w[0], w[1], w[2], 1, 0.4);
      }
    }
    // too fast: ears fly out over the header and land on the stubble
    if (fast && !up && ncut > 0) {
      const n = poisson(dt * (G.v - ZONES[1]) * 7);
      for (let k = 0; k < n; k++) {
        const lz = (Math.random() * 2 - 1) * 3.6;
        const w = F.xLocal(comb, [3.3 + Math.random() * 0.8, 1.3, lz], []);
        const c = Math.cos(comb.th), s = Math.sin(comb.th);
        const back = -(1.5 + Math.random() * 2.5) + G.v * 0.7;
        FX.add('ear', w[0], w[1], w[2], c * back - s * lz * 0.3, 2 + Math.random() * 1.5, s * back + c * lz * 0.3, 3, 0.1, {
          spin: Math.random() * 6, vs: (Math.random() - 0.5) * 12,
          onLand: (p) => { IT.addEar(p.x, p.z); },
        });
        G.ls.ears++;
      }
    }
    // the combine picks fallen ears back up when it passes again, and munches any straw heap in its way
    if (!up && G.v > 0.1) {
      const c = Math.cos(comb.th), s = Math.sin(comb.th);
      const inHeader = (o) => {
        const dx = o.x - comb.x, dz = o.z - comb.z;
        const lx = (dx * c + dz * s) / CK, lz = -dx * s + dz * c;
        return lx > 2.5 && lx < 4.9 && Math.abs(lz) < 4.1;
      };
      for (let i = IT.ears.length - 1; i >= 0; i--) if (inHeader(IT.ears[i])) { IT.ears.splice(i, 1); st.fill = Math.min(1, st.fill + 0.003); }
      for (let i = IT.heaps.length - 1; i >= 0; i--) {
        if (!inHeader(IT.heaps[i])) continue;
        IT.heaps.splice(i, 1);
        AU.munch();
        G.thresh = 3;
        outcome('munch');
      }
      for (const o of IT.stones) {
        if (o.st !== 'field') continue;
        const dx = o.x - comb.x, dz = o.z - comb.z;
        const lx = (dx * c + dz * s) / CK, lz = -dx * s + dz * c;
        if (lx > 3.4 && lx < 4.9 && Math.abs(lz) < 4.0) { startJam(o, lz); break; }
      }
    }
    FX.scare(comb.x, comb.z, 8);
    return ncut + nlodge > 0;
  }

  // ---------------- the ending ----------------
  function startEnding() {
    if (G.phase !== 'play') return;
    G.phase = 'ending';
    G.endT = 0;
    G.v = 0;
    const left = FD.leftover() / FD.NCELL;
    const avg = G.stars.length ? G.stars.reduce((a, b) => a + b, 0) / G.stars.length : 2;
    const piles = IT.pileAmt();
    const special = IT.heaps.filter(IT.heapSpecial).length;
    const E = (G.ending = {
      perfect: left < 0.01 && piles < 0.03 && IT.ears.length < 3 && avg >= 2.5 && G.spilled < 0.05,
      sparrow: left > 0.02 || IT.ears.length >= 4 || piles > 0.04,
      art: special >= 2,
      night: G.t > 240,
      fwT: 5,
    });
    if (E.perfect) outcome('end-perfect');
    if (E.sparrow) outcome('end-sparrow');
    if (E.art) outcome('end-art');
    if (E.night) outcome('end-night');
    if (!E.perfect && !E.sparrow && !E.art && !E.night) outcome('end-normal');
    UI.plays++;
    UI.save(G.run);
  }
  function updateEnding(dt) {
    const E = G.ending;
    G.endT += dt;
    G.thr = 0;
    G.thresh = Math.max(0, G.thresh - dt);
    emit(dt, false);
    G.tod = Math.min(E.night ? 1.12 : 1.012, G.tod + dt * (E.night ? 0.02 : 0.008));
    if (G.endT > 3) comb.st.beaconOn = false;
    if (!G.flocked && G.endT > 5) { G.flocked = true; FX.startFlock(); }
    if (G.endT > 9 && !G.chimed) { G.chimed = true; AU.chime(); }
    if (E.perfect && G.endT > E.fwT && G.endT < 22) {
      E.fwT = G.endT + 1.1 + Math.random() * 0.8;
      const x = endPose().x + (Math.random() - 0.5) * 100;
      FX.firework(x, 28 + Math.random() * 12, 72 + Math.random() * 26);
      AU.firework(F.clamp((x - cam.x) / 60, -1, 1));
    }
    if (E.sparrow && !E.sparrowsOut && G.endT > 3) {
      E.sparrowsOut = true;
      // sparrows come for whatever was left behind
      const spots = [];
      for (const o of IT.ears) spots.push([o.x, o.z]);
      for (const o of IT.piles) spots.push([o.x, o.z]);
      for (let k = 0; k < 400 && spots.length < 16; k++) {
        const i = (Math.random() * FD.NCELL) | 0;
        if (FD.st[i] === 1) continue;
        const c = i % FD.NC, r = (i / FD.NC) | 0;
        // only at the edge of a patch, where a sparrow can be seen
        if (r > 0 && FD.st[i - FD.NC] !== 1) continue;
        spots.push([WL.X0 + (c + 0.5) * FD.CW, WL.Z0 + r * FD.ROW - 0.15]);
      }
      spots.slice(0, 16).forEach((p, k) => setTimeout(() => FX.addSparrow(p[0], p[1], null), k * 260));
    }
    if (E.art) IT.lantern = F.sstep(4, 7, G.endT);
    if (E.night && !E.flies && G.endT > 6) { E.flies = true; FX.addFireflies(26, WL.X0 - 10, WL.X1, WL.Z0, WL.Z1); }
    if (G.endT > 15 && G.phase === 'ending') G.phase = 'done';
    if (G.phase === 'done') G.replayA = Math.min(1, G.replayA + dt * 0.8);
  }

  // ---------------- main update ----------------
  function update(dt) {
    G.clock += dt;
    cam.clock = G.clock;
    S.time = G.clock;
    FD.wind = 0.75 + 0.35 * Math.sin(G.clock * 0.21) + 0.15 * Math.sin(G.clock * 0.53 + 1);
    G.shake = Math.max(0, G.shake - dt * 2);
    if (G.focus) G.focus.t -= dt;
    UI.updatePops(dt);
    IT.update(dt);
    FX.updateSky(dt);
    if (G.phase === 'title') {
      setCamera(dt, false);
      FX.update(dt, FD.wind);
      FX.updateBirds(dt, null, G.clock);
      S.setTOD(G.tod);
      return;
    }
    G.t += dt;
    const st = comb.st;
    if (G.phase === 'play') {
      G.introK = Math.min(1, G.introK + dt / 6.5);
      // throttle: holding speeds up gradually; letting go slows down gently
      // (let go above the middle and it settles back to a comfortable cruise;
      //  below that it drifts down slowly, so a touch now and then keeps it "just right")
      if (G.hold && !G.stall) G.thr = Math.min(1, G.thr + dt * 0.42);
      else if (G.thr > 0.5) G.thr = Math.max(0.5, G.thr - dt * 0.2);
      else G.thr = Math.max(0, G.thr - dt * 0.035);
      // header up / down
      st.hdrA += F.clamp((G.hdrUp ? 0.3 : 0) - st.hdrA, -dt * 0.5, dt * 0.5);
      st.reelOn = G.stall ? 0 : G.hdrUp ? 0.15 : 1;
      // horn sequence resolves after a short pause
      if (G.horn.n && G.clock - G.horn.last > 0.55) resolveHorn();
      const hx = comb.x + Math.cos(comb.th) * 3.4 * CK, hz = comb.z + Math.sin(comb.th) * 3.4 * CK;
      const hdrIn = FD.inField(hx, hz);
      // header left up over the crop: after a while the driver notices and lowers it again
      if (G.hdrUp && hdrIn && G.v > 0.3 && !G.stall) G.upT += dt;
      if (!G.hdrUp) G.upT = 0;
      if (G.upT > 7) {
        G.hdrUp = false;
        G.upT = 0;
        AU.hydraulic(false);
        st.pose = 'oops';
        st.poseT = 1.6;
      }
      // target speed
      let vt;
      if (G.stall || G.task.k === 'parked') vt = 0;
      else {
        let base = hdrIn ? 2.4 : 3.1;
        if (G.path && G.path.cur.turn) base = 2.6;
        if (!G.wp && G.task.k === 'review') base = 1;
        vt = base * (1 + 1.25 * G.thr);
        // tank full: wait for the trailer (pushing on anyway makes it overflow)
        G.fullWait = (st.fill > 0.985 && !G.hold && !G.pouring && hdrIn && G.task.k !== 'park') || (TR.forced && (TR.st === 'come' || TR.st === 'along'));
        if (G.fullWait) vt = 0;
        if (G.task.k === 'park' && !G.path) vt = Math.min(vt, Math.max(0.3, (comb.z - STOP.z) * 0.6));
        if (G.path && G.path.onDone && G.path.i === G.path.segs.length - 1) vt = Math.min(vt, Math.max(0.3, (G.path.cur.len - G.path.u) * 0.7));
      }
      if (G.stall) G.v *= Math.exp(-dt * 7);
      else G.v += (vt - G.v) * Math.min(1, dt * 1.5);
      // move
      let omega = 0;
      if (G.path && !G.stall) {
        const P = G.path;
        P.u += G.v * dt;
        while (P.u >= P.cur.len && P.i < P.segs.length - 1) { P.u -= P.cur.len; P.i++; P.cur = P.segs[P.i]; }
        const th0 = comb.th;
        const p = P.cur.at(Math.min(P.u, P.cur.len));
        comb.x = p[0];
        comb.z = p[1];
        comb.th = p[2];
        omega = wrap(comb.th - th0) / Math.max(1e-4, dt);
        if (P.u >= P.cur.len && P.i === P.segs.length - 1) {
          const cb = P.onDone;
          G.path = null;
          if (cb) cb();
        }
      } else if (G.v > 0.001) {
        const desired = steer(dt);
        const wmax = G.v / RMIN;
        omega = F.clamp(wrap(desired - comb.th) * 1.6, -wmax, wmax);
        comb.th = wrap(comb.th + omega * dt);
        if (comb.th < 0) comb.th += Math.PI * 2;
        comb.x += Math.cos(comb.th) * G.v * dt;
        comb.z += Math.sin(comb.th) * G.v * dt;
      } else if (!G.stall) steer(dt);
      G.omega = omega;
      // keep it in the world
      comb.x = F.clamp(comb.x, WL.X0 - 45, WL.X1 + 30);
      comb.z = F.clamp(comb.z, WL.Z0 - 16, WL.Z1 + 8);
      // jam: nose dips, smoke, wheels spin if you keep pushing
      if (G.jam) {
        const J = G.jam;
        J.t += dt;
        J.wig = Math.max(0, J.wig - dt * 2);
        if (!J.freed) {
          comb.pitch += (-0.035 - comb.pitch) * Math.min(1, dt * 6);
          if (J.t < 2 && Math.random() < dt * 4) puff([4.0, 0.9, J.lz], 1, 'smoke', 0.3, true);
          if (G.hold) {
            J.spin += dt;
            st.wheelRot -= dt * 5;
            if (Math.random() < dt * 8) puff([0, 0.1, (Math.random() < 0.5 ? -1.5 : 1.5)], 1, 'dust', 0.4);
            G.shake = Math.max(G.shake, 0.3);
            if (J.spin > 1.2) { J.spin = 0; J.need = Math.min(6, J.need + 1); outcome('spin'); }
          }
          // nobody helps for a long time: the driver gets it out himself
          if (J.t > 16) { J.need = J.taps; tapStuckStone(); }
        } else {
          comb.pitch *= Math.exp(-dt * 6);
          J.freedT += dt;
          if (J.freedT > 7) restartEngine();
        }
      } else comb.pitch *= Math.exp(-dt * 6);
      // too fast: the body shudders
      comb.y = G.v > ZONES[1] && !G.stall ? Math.sin(G.clock * 47) * 0.015 * (G.v - ZONES[1]) : 0;
      // harvest
      const cutting = !G.stall && harvest(dt);
      if (cutting) G.thresh = 2.5;
      else G.thresh = Math.max(0, G.thresh - dt);
      G.cutting = cutting;
      emit(dt, cutting && st.hdrA < 0.12);
      // off the field because you sent it there: nothing to cut, butterflies get up
      if (G.wp && !hdrIn && G.v > 0.5) {
        G.offT += dt;
        G.bflyT -= dt;
        const onGrass = comb.z < WL.Z0 - 6.5 || comb.x < WL.X0 - 2 || comb.x > WL.X1 + 2;
        if (onGrass && G.bflyT < 0) {
          G.bflyT = 0.35 + Math.random() * 0.4;
          const w = F.xLocal(comb, [3.5 + Math.random() * 2, 0, (Math.random() * 2 - 1) * 3.5], []);
          FX.addButterfly(w[0], w[2]);
        }
        if (comb.z < WL.Z0 - 2.4 && comb.z > WL.Z0 - 6.5 && Math.random() < dt * 6) puff([-3, 0.2, (Math.random() - 0.5) * 2], 1, 'dust', 0.6);
        if (G.offT > 2.5) outcome('off');
      }
      updateAuger(dt);
      updateTractor(dt);
      // sparrows come for spilt grain and fallen ears while the machine is away
      G.sparrowT -= dt;
      if (G.sparrowT < 0) {
        G.sparrowT = 3 + Math.random() * 3;
        const food = IT.piles.concat(IT.ears).filter((o) => Math.hypot(o.x - comb.x, o.z - comb.z) > 12);
        if (food.length && FX.sparrowCount() < 5) {
          const o = food[(Math.random() * food.length) | 0];
          let tEat = 0;
          FX.addSparrow(o.x, o.z, (d) => {
            tEat += d;
            if (tEat > 1.5) outcome('sparrow', () => [o.x, 1.5, o.z]);
            if (o.amt !== undefined) { o.amt -= 0.0012 * d; return o.amt > 0.002; }
            if (tEat > 4) { const k = IT.ears.indexOf(o); if (k >= 0) IT.ears.splice(k, 1); return false; }
            return IT.ears.indexOf(o) >= 0;
          });
        }
      }
      // final unload done -> ending
      if (G.parked && G.phase === 'play') {
        const empty = st.fill <= 0.04 && !G.aug.want && st.swing < 0.03;
        if (empty && (TR.st === 'away' || TR.st === 'leave' || TR.final === 'gone')) startEnding();
        if (TR.final && TR.st === 'along' && TR.alongT > 7 && !G.aug.want && st.fill > 0.04) { G.aug.want = 1; }
      }
      // time of day follows the harvest (and the clock, if you dawdle)
      const tgt = 0.06 + 0.84 * Math.max(FD.progress(), F.clamp((G.t - 8) / 200, 0, 1) * 0.95);
      G.tod += (tgt - G.tod) * Math.min(1, dt * 0.5);
      if (G.t > 12 && !G.swallows) { G.swallows = true; FX.addSwallows(3); }
      // hints
      G.hintTank = TR.st === 'along' && TR.lag < 0.9 && !G.aug.want && st.fill > 0.1 && TR.alongT > 1.2;
    } else {
      updateEnding(dt);
      updateAuger(dt);
      if (!trac.hidden) updateTractor(dt);
    }
    st.lights = F.sstep(0.82, 0.97, G.tod);
    comb.update(dt, G.v);
    S.setTOD(G.tod);
    setCamera(dt, false);
    FX.update(dt, FD.wind);
    FX.updateBirds(dt, G.swallows && G.phase === 'play' ? comb : null, G.clock);
    if (G.phase === 'ending' && G.endT > 4) FX.birds.forEach((b) => { if (b.kind === 'swallow') { b.h += dt * 3; b.r += dt * 4; } });
    if (G.dance > 0) {
      G.dance -= dt;
      FX.birds.forEach((b) => { if (b.kind === 'swallow') b.ph += dt * 2.5; });
    }
  }

  // ---------------- horn: how many taps decides what happens ----------------
  function resolveHorn() {
    const n = G.horn.n;
    G.horn.n = 0;
    if (n === 2) {
      AU.horn();
      if (TR.st === 'away' && comb.st.fill > 0.08) { G.called = true; AU.tractorHorn(); }
      else if (!trac.hidden) { AU.tractorHorn(); TR.wave = 1.5; }
      outcome('call');
    } else if (n >= 3) {
      AU.melody();
      comb.st.pose = 'dance';
      comb.st.poseT = 3.5;
      G.dance = 3.5;
      if (!G.swallows) { G.swallows = true; FX.addSwallows(3); }
      FX.addSwallows(2);
      for (let i = 0; i < 2; i++) {
        const w = F.xLocal(comb, [6 + i * 4, 0, (i ? -1 : 1) * 6], []);
        FX.addLark(w[0], w[2]);
      }
      outcome('melody');
    }
  }

  // ---------------- sound ----------------
  function updateAudio(dt) {
    if (!AU.ok) return;
    const d = Math.hypot(comb.x - cam.x, comb.z - cam.z, 2 - cam.y);
    let level = F.clamp(15 / d, 0, 1);
    let rpm = 0.75 + 0.45 * G.thr;
    let load = G.thresh > 0 ? 1 : 0.15;
    if (G.phase === 'title') level = 0;
    if (G.stall) { level *= 0.05; load = 0; }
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
    drawMoon(ctx);
    S.drawClouds(ctx, G.clock);
    FX.drawSky(ctx);
    S.drawRanges(ctx);
    S.drawTreeLines(ctx);
    S.drawGround(ctx);
    S.drawFarm(ctx);
    S.drawSurround(ctx);
    S.drawRoad(ctx);
    S.drawBales(ctx);
    FD.draw(ctx, G.clock, IT.drawList());
    S.drawVergeGrass(ctx, 'verge');
    FD.drawHero(ctx, G.clock, 1);
    S.drawVergeGrass(ctx, 'near');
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
    const sa = 0.34 * F.clamp((F.light.dir[1] - 0.02) / 0.15, 0, 1);
    const insts = [comb, trac];
    if (sa > 0.01) {
      F.prepInstances(insts);
      F.drawShadows(ctx, insts, sa, (x, z) => (FD.isUncut(x, z + 3) ? 0.85 : 0.05));
    }
    if (comb.st.lights > 0.01) drawLightCones(ctx);
    F.renderInstances(ctx, insts);
    FX.draw(ctx);
    if (G.pouring) {
      const a = G.spoutW;
      FX.drawStream(ctx, a, [a[0] + Math.cos(comb.th) * 0.3, G.pourFloor, a[2]], 1, G.clock);
    }
    FX.drawBirds(ctx, G.clock);
    drawGlows(ctx);
    if (S.sunScreen && G.tod > 0.8) {
      const [sx, sy] = S.sunScreen;
      const k = F.sstep(0.8, 1.0, G.tod) * 0.35 * (1 - F.sstep(1.02, 1.12, G.tod));
      if (k > 0.005) {
        const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, Math.max(W, H) * 0.8);
        g.addColorStop(0, 'rgba(255,200,120,' + k.toFixed(3) + ')');
        g.addColorStop(0.4, 'rgba(255,160,90,' + (k * 0.35).toFixed(3) + ')');
        g.addColorStop(1, 'rgba(255,140,80,0)');
        ctx.globalCompositeOperation = 'screen';
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
        ctx.globalCompositeOperation = 'source-over';
      }
    }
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
  function drawMoon(ctx) {
    if (G.tod < 1.03) return;
    const a = F.clamp((G.tod - 1.03) / 0.06, 0, 1);
    const x = cam.W * 0.8, y = cam.yH - cam.H * 0.3, r = Math.min(cam.W, cam.H) * 0.035;
    ctx.globalAlpha = a;
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(F.tex.glow, x - r * 4, y - r * 4, r * 8, r * 8);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = 'rgb(255,246,214)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 6.3);
    ctx.fill();
    ctx.fillStyle = 'rgba(220,206,170,0.6)';
    ctx.beginPath();
    ctx.arc(x - r * 0.3, y - r * 0.2, r * 0.2, 0, 6.3);
    ctx.arc(x + r * 0.25, y + r * 0.3, r * 0.15, 0, 6.3);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  function drawLightCones(ctx) {
    const k = comb.st.lights;
    ctx.globalCompositeOperation = 'lighter';
    const pts = [[2.4, 0.05, -1.0], [2.4, 0.05, 1.0], [16, 0.05, 6], [16, 0.05, -6]].map((p) => F.xLocal(comb, p, []));
    ctx.beginPath();
    if (F.pathPoly(ctx, pts)) {
      const a = F.xLocal(comb, [2.4, 0, 0], []), b = F.xLocal(comb, [16, 0, 0], []);
      const sa = [F.sx(a[0], Math.max(a[2], cam.z + 1)), F.sy(0, Math.max(a[2], cam.z + 1))], sb = [F.sx(b[0], Math.max(b[2], cam.z + 1)), F.sy(0, Math.max(b[2], cam.z + 1))];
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
        const facing = F.clamp(-Math.sin(comb.th) * 0.9 + 0.1, 0.15, 1);
        const r = (0.3 + 0.35 * facing) * s;
        ctx.globalAlpha = st.lights * (0.3 + 0.6 * facing);
        ctx.drawImage(F.tex.glow, cam.cx + (w[0] - cam.x) * s - r, cam.yH - (w[1] - cam.y) * s - r, r * 2, r * 2);
      }
    }
    if (st.beaconOn && G.phase !== 'title') {
      const w = F.xLocal(comb, [0.45, 4.1, 0.6], []);
      const dz = w[2] - cam.z;
      if (dz > 1) {
        const s = cam.f / dz;
        // the beacon flashes faster while something needs help
        const sp = G.stall || G.hintTank || G.fullWait ? 14 : 7;
        const p = Math.max(0, Math.sin(st.beacon * sp));
        const r = 0.6 * s;
        ctx.globalAlpha = 0.25 + 0.6 * p;
        ctx.drawImage(F.tex.amber, cam.cx + (w[0] - cam.x) * s - r, cam.yH - (w[1] - cam.y) * s - r, r * 2, r * 2);
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function projW(w) {
    const dz = w[2] - cam.z;
    if (dz < 0.6) return null;
    const s = cam.f / dz;
    return [cam.cx + (w[0] - cam.x) * s, cam.yH - (w[1] - cam.y) * s, s];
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
      if (Object.keys(UI.found).length) UI.drawShelf(ctx, H * 0.84, 0.95, null);
      return;
    }
    if (G.phase === 'play') {
      UI.drawDial(ctx, G.v, Math.min(1, G.introK * 2), ZONES);
      // hint rings: what wants a touch right now
      const t = G.clock;
      if (G.jam && !G.jam.freed && G.jam.t > 2.5) {
        const p = projW(F.xLocalH(comb, [4.3, 0.4, G.jam.lz], []));
        if (p) { UI.ring(ctx, p[0], p[1], Math.max(40, 0.9 * p[2]), t); if (G.jam.t > 7) UI.hand(ctx, p[0] + 10, p[1] + 14, 46, t); }
      } else if (G.jam && G.jam.freed && G.jam.freedT > 1.2) {
        const p = projW(F.xLocal(comb, [1.1, 3.3, 0], []));
        if (p) UI.ring(ctx, p[0], p[1], Math.max(40, 1.0 * p[2]), t);
      }
      if (G.hintTank) {
        const p = projW(F.xLocal(comb, [-1.0, 3.2, 0], []));
        if (p) { UI.ring(ctx, p[0], p[1], Math.max(44, 1.4 * p[2]), t); if (TR.alongT > 4.5) UI.hand(ctx, p[0] + 10, p[1] + 14, 46, t); }
      }
      if ((G.task.k === 'clean' || G.task.k === 'review') && G.patches) {
        ctx.globalCompositeOperation = 'lighter';
        for (const pt of G.patches) {
          const p = projW([pt.x, 1.3, pt.z]);
          if (!p) continue;
          const k = 0.5 + 0.5 * Math.sin(t * 4 + pt.x);
          ctx.globalAlpha = 0.5 + 0.5 * k;
          FX.drawTwinkle(ctx, p[0], p[1], Math.max(10, 0.6 * p[2]) * (0.7 + 0.3 * k), 'rgb(255,246,200)');
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    UI.drawPops(ctx);
    if (G.phase === 'done' && G.replayA > 0) {
      // this run's discoveries, then the replay button
      const n = G.run.length;
      const r = Math.min(W / (Math.max(8, n) * 2.7), H * 0.034);
      for (let i = 0; i < n; i++) {
        const id = G.run[i];
        const x = W / 2 + (i - (n - 1) / 2) * r * 2.5;
        const y = H * 0.12 + Math.sin(G.clock * 2 + i) * 2;
        UI.disc(ctx, id, x, y, r * Math.min(1, G.replayA * 2 - i * 0.05 > 0 ? 1 : 0), G.replayA, G.newSet[id]);
      }
      const rr = Math.min(W, H) * 0.06;
      const x = W / 2, y = H - rr * 1.5;
      ctx.globalAlpha = G.replayA * (0.85 + 0.15 * Math.sin(G.clock * 2.5));
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      ctx.beginPath();
      ctx.arc(x, y, rr, 0, 6.3);
      ctx.fill();
      ctx.strokeStyle = 'rgb(200,90,40)';
      ctx.lineWidth = rr * 0.16;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(x, y, rr * 0.5, -Math.PI * 0.35, Math.PI * 1.25);
      ctx.stroke();
      const ax = x + Math.cos(-Math.PI * 0.35) * rr * 0.5, ay = y + Math.sin(-Math.PI * 0.35) * rr * 0.5;
      ctx.fillStyle = 'rgb(200,90,40)';
      ctx.beginPath();
      ctx.moveTo(ax + rr * 0.24, ay - rr * 0.08);
      ctx.lineTo(ax - rr * 0.1, ay - rr * 0.3);
      ctx.lineTo(ax - rr * 0.02, ay + rr * 0.16);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  let fpsAcc = 0, fpsN = 0, fps = 0, frameMs = 0;
  function drawHUD(ctx) {
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(4, 4, 420, 98);
    ctx.fillStyle = '#fff';
    ctx.font = '13px monospace';
    ctx.fillText('fps ' + fps.toFixed(0) + '  ms ' + frameMs.toFixed(1) + '  scale ' + scale.toFixed(2), 10, 20);
    ctx.fillText('t ' + G.t.toFixed(1) + ' ' + G.phase + ' task ' + G.task.k + (G.task.i !== undefined ? G.task.i : '') + (G.path ? ' path' : '') + (G.wp ? ' wp' : ''), 10, 36);
    ctx.fillText('prog ' + FD.progress().toFixed(3) + ' tod ' + G.tod.toFixed(2) + ' calls ' + FD.calls + ' p ' + FX.list.length, 10, 52);
    ctx.fillText('v ' + G.v.toFixed(2) + ' thr ' + G.thr.toFixed(2) + ' fill ' + comb.st.fill.toFixed(2) + ' tr ' + TR.st + ' ' + TR.lag.toFixed(1) + ' del ' + G.delivered.toFixed(2), 10, 68);
    ctx.fillText('stars ' + G.stars.join(',') + ' run ' + G.run.length + ' spill ' + G.spilled.toFixed(2), 10, 84);
  }

  // ---------------- input ----------------
  function screenToGround(X, Y) {
    let dy = Y - cam.yH;
    if (dy < 8) dy = 8;
    const dz = (cam.y * cam.f) / dy;
    return [cam.x + ((X - cam.cx) * dz) / cam.f, cam.z + Math.min(dz, 200), dy > 8];
  }
  // screen hull of a local box (optionally on the header assembly)
  function hullOf(inst, box, hdr) {
    const pts = [];
    const w = [0, 0, 0];
    for (const x of [box[0], box[1]]) for (const y of [box[2], box[3]]) for (const z of [box[4], box[5]]) {
      F.loc2w(inst, x, y, z, hdr, w);
      const dz = w[2] - cam.z;
      if (dz < 0.6) continue;
      const s = cam.f / dz;
      pts.push([cam.cx + (w[0] - cam.x) * s, cam.yH - (w[1] - cam.y) * s]);
    }
    if (pts.length < 3) return null;
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    up.pop();
    lo.pop();
    return lo.concat(up);
  }
  function hullDist(h, X, Y) {
    if (!h) return 1e9;
    let inside = true, best = 1e9;
    for (let i = 0; i < h.length; i++) {
      const a = h[i], b = h[(i + 1) % h.length];
      const ex = b[0] - a[0], ey = b[1] - a[1];
      if (ex * (Y - a[1]) - ey * (X - a[0]) < 0) inside = false;
      const t = F.clamp(((X - a[0]) * ex + (Y - a[1]) * ey) / (ex * ex + ey * ey || 1), 0, 1);
      best = Math.min(best, Math.hypot(a[0] + ex * t - X, a[1] + ey * t - Y));
    }
    return inside ? 0 : best;
  }
  const REG = [
    ['cab', [0.1, 2.2, 2.45, 4.1, -1.0, 1.0], false],
    ['tank', [-2.45, 0.45, 2.55, 3.75, -1.35, 1.35], false],
    ['header', [2.4, 4.9, 0, 1.5, -4.15, 4.15], true],
    ['body', [-5.6, 2.4, 0, 2.6, -1.3, 1.3], false],
  ];
  function insideCombine(X, Y) {
    for (const [, box, hdr] of REG) if (hullDist(hullOf(comb, box, hdr), X, Y) === 0) return true;
    return false;
  }
  function hitCombine(X, Y) {
    let best = null, bd = 34;
    for (const [id, box, hdr] of REG) {
      const d = hullDist(hullOf(comb, box, hdr), X, Y);
      if (d === 0) return id;
      if (d < bd) { bd = d; best = id; }
    }
    // the swung-out auger counts as the tank
    if (comb.st.swing > 0.3) {
      const a = F.xLocal(comb, [-2.05, 3.3, 1.18], []), b = F.xLocal(comb, comb.st.spoutLocal, []);
      for (let i = 0; i <= 6; i++) {
        const p = projW([a[0] + (b[0] - a[0]) * (i / 6), a[1] + (b[1] - a[1]) * (i / 6), a[2] + (b[2] - a[2]) * (i / 6)]);
        if (p && Math.hypot(p[0] - X, p[1] - Y) < Math.max(30, 0.5 * p[2])) return 'tank';
      }
    }
    return best;
  }
  // things standing on the ground are tapped where they are seen, not just at their foot
  function pickScreen(list, X, Y, hgt, rad, filt) {
    let best = null, bd = 1e9;
    for (const o of list) {
      if (filt && !filt(o)) continue;
      const p = projW([o.x, 0, o.z]);
      if (!p) continue;
      const H = (typeof hgt === 'function' ? hgt(o) : hgt) * p[2], R = rad * p[2] + 26;
      if (X < p[0] - R || X > p[0] + R || Y < p[1] - H - 26 || Y > p[1] + 0.3 * R + 10) continue;
      const d = Math.hypot(X - p[0], Y - (p[1] - H * 0.5));
      if (d < bd) { bd = d; best = o; }
    }
    return best;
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
    if (G.phase !== 'play') return;
    G.idleT = 0;
    const st = comb.st;
    let reg = hitCombine(X, Y);
    // a stone right in front of the header wins over a near miss on the machine
    if (reg && !insideCombine(X, Y)) {
      const g0 = screenToGround(X, Y);
      const loose = (o) => o.st === 'field' || o.st === 'loose';
      if (pickScreen(IT.stones, X, Y, 1.6, 0.8, loose) || IT.nearest(IT.stones, g0[0], g0[1], 2.4 * Math.max(1, (g0[1] - cam.z) / 22), loose)) reg = null;
    }
    if (reg) {
      if (reg === 'header') {
        if (G.jam && !G.jam.freed) { tapStuckStone(); return; }
        if (G.stall) return;
        G.hdrUp = !G.hdrUp;
        AU.hydraulic(G.hdrUp);
        return;
      }
      if (reg === 'tank') {
        if (G.aug.want) { G.aug.want = 0; return; }
        G.aug.want = 1;
        G.aug.kid = true;
        G.aug.hadTrailer = false;
        G.aug.emptyT = 0;
        G.aug.wasEmpty = st.fill < 0.02;
        G.spillPour = 0;
        AU.hydraulic(true);
        return;
      }
      // cab or body
      if (G.stall) {
        if (G.jam && !G.jam.freed) cough();
        else restartEngine();
        return;
      }
      G.horn.n++;
      G.horn.last = G.clock;
      AU.hornBlip(G.horn.n - 1);
      st.operatorWave = 1.2;
      return;
    }
    // the tractor
    if (!trac.hidden && hullDist(hullOf(trac, [-8.4, 3.25, 0, 3, -1.3, 1.3], false), X, Y) === 0) {
      AU.tractorHorn();
      TR.wave = 1.6;
      return;
    }
    const g = screenToGround(X, Y);
    const gx = g[0], gz = g[1];
    const pick = (r) => r * Math.max(1, (gz - cam.z) / 22);
    // a stone in the crop: lift it out before the combine gets there
    const loose = (o) => o.st === 'field' || o.st === 'loose';
    const stone = pickScreen(IT.stones, X, Y, (o) => (o.st === 'field' ? 1.6 : 0.6), 0.8, loose) || IT.nearest(IT.stones, gx, gz, pick(2.4), loose);
    if (stone) {
      const was = stone.st;
      stone.st = 'flying';
      const c = IT.cairn;
      FX.arc('rock', [stone.x, 0.5, stone.z], [c.x + (Math.random() - 0.5) * 0.6, 0.2, c.z], 6, 1.4, () => {
        stone.st = 'pile';
        c.n++;
        AU.pop(false);
      }, 0.3);
      AU.pop(true);
      FX.sparks(stone.x, 1, stone.z, 5, 1);
      if (was === 'field') outcome('stone', () => [stone.x, 2, stone.z]);
      return;
    }
    // fallen ears: gather them into the tank
    const ear = IT.nearest(IT.ears, gx, gz, pick(2.6));
    if (ear) {
      let k = 0;
      for (let i = IT.ears.length - 1; i >= 0; i--) {
        const o = IT.ears[i];
        if (Math.hypot(o.x - ear.x, o.z - ear.z) > 2.8) continue;
        IT.ears.splice(i, 1);
        const kk = k++;
        FX.arc('ear', [o.x, 0.1, o.z], F.xLocal(comb, [-1, 3.8, 0], []), 3 + Math.random(), 0.8 + kk * 0.08, () => {
          comb.st.fill = Math.min(1, comb.st.fill + 0.004);
          AU.collect(kk);
          const w = F.xLocal(comb, [-1, 3.8, 0], []);
          FX.sparks(w[0], w[1], w[2], 1, 0.5);
        });
      }
      G.focus = { x: ear.x, z: ear.z, t: 4 };
      outcome('glean', () => [ear.x, 2, ear.z]);
      return;
    }
    // spilt grain: scoop it up (into the trailer if it is close, else back into the tank)
    const pile = IT.nearest(IT.piles, gx, gz, pick(2.2));
    if (pile) {
      const d = Math.min(pile.amt, 0.05);
      pile.amt -= d;
      const toTrailer = !trac.hidden && Math.hypot(trac.x - pile.x, trac.z - pile.z) < 16;
      const dst = toTrailer ? F.xLocal(trac, [-5.5, 2.6, 0], []) : F.xLocal(comb, [-1, 3.8, 0], []);
      for (let i = 0; i < 5; i++) {
        FX.arc('grain', [pile.x, 0.2, pile.z], dst, 3, 0.7 + i * 0.07, i === 4 ? () => {
          if (toTrailer) { G.delivered += d; trac.st.fill = Math.min(1, G.delivered / TRAILER); }
          else comb.st.fill = Math.min(1, comb.st.fill + d);
          G.spilled = Math.max(0, G.spilled - d);
          AU.collect(3);
        } : null);
      }
      AU.collect(0);
      G.focus = { x: pile.x, z: pile.z, t: 4 };
      outcome('scoop', () => [pile.x, 2, pile.z]);
      return;
    }
    // straw: pile it up, and the rhythm of the taps decides the shape
    const heap = pickScreen(IT.heaps, X, Y, IT.heapH, 0.9) || IT.nearest(IT.heaps, gx, gz, pick(1.9));
    if (heap) {
      const id = IT.tapHeap(heap, G.clock);
      G.focus = { x: heap.x, z: heap.z, t: 5 };
      AU.rustle(heap.n);
      for (let i = 0; i < 4; i++) FX.add('straw', heap.x + (Math.random() - 0.5), 0.8 + Math.random() * 0.8, heap.z, (Math.random() - 0.5) * 2, 1.5, (Math.random() - 0.5), 1, 0.2);
      if (id) outcome(id, () => [heap.x, 3, heap.z]);
      return;
    }
    if (g[2] && FD.stateAt(gx, gz) === 1 && Math.hypot(gx - comb.x, gz - comb.z) > 5) {
      // gather nearby windrow straw into a new heap
      let have = 0;
      const k0 = Math.floor((gz - WL.Z0) / FD.ROW), c0 = Math.floor((gx - WL.X0) / FD.CW);
      for (let k = k0 - 12; k <= k0 + 12; k++) for (let c = c0 - 6; c <= c0 + 6; c++) {
        if (k < 0 || k >= FD.NR || c < 0 || c >= FD.NC) continue;
        const i = k * FD.NC + c;
        if (!FD.straw[i]) continue;
        have++;
        if (Math.abs(k - k0) <= 6 && Math.abs(c - c0) <= 3) FD.setStraw(i, 0);
      }
      if (have > 2) {
        const h = IT.addHeap(gx, gz);
        h.last = G.clock;
        G.focus = { x: gx, z: gz, t: 5 };
        AU.rustle(0);
        for (let i = 0; i < 6; i++) FX.add('straw', gx + (Math.random() - 0.5) * 2, 0.3, gz + (Math.random() - 0.5), (Math.random() - 0.5), 2, 0, 0.8, 0.2);
        outcome('h-mound', () => [gx, 2.5, gz]);
        return;
      }
    }
    // anywhere else on the ground: "go over there!"
    const inWorld = g[2] && gx > WL.X0 - 18 && gx < WL.X1 + 18 && gz > WL.Z0 - 11 && gz < WL.Z1 + 4;
    if (inWorld && !G.stall && G.task.k !== 'parked') {
      const ahead = Math.hypot(gx - comb.x, gz - comb.z);
      if (ahead > 3) {
        G.wp = { x: gx, z: gz, t: 0 };
        IT.flag = { x: gx, z: gz, t: 0 };
        if (G.path) {
          // leave the scripted turn; carry on with the same job afterwards
          G.path = null;
          if (G.task.k === 'park') G.task = { k: 'exit' };
        }
        AU.pop(false);
        if (FD.stateAt(gx, gz) === 0 && Math.random() < 0.4) { FX.addLark(gx, gz); AU.lark(F.clamp((X - cam.cx) / cam.cx, -1, 1), 0.7); }
        return;
      }
    }
    FX.addLark(gx, Math.min(gz, cam.z + 80));
    AU.lark(F.clamp((X - cam.cx) / cam.cx, -1, 1), 0.9);
  }

  let down = null;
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
  UI.load();
  G.clock = 0;
  resetGame();
  S.setTOD(G.tod);
  comb.update(0, 0);
  // test hooks (headless checks)
  F.G = G;
  F.TR = TR;
  F.comb = comb;
  F.trac = trac;
  F.api = {
    step: (sec, fn) => { const h = 1 / 30; for (let t = 0; t < sec; t += h) { if (fn) fn(t); update(h); } },
    tap: onTap,
    tapLocal: (p, hdr) => { const w = hdr ? F.xLocalH(comb, p, []) : F.xLocal(comb, p, []); const q = projW(w); if (q) onTap(q[0], q[1]); return q; },
    proj: (w) => projW(w),
    tapWorld: (x, y, z) => { const q = projW([x, y, z]); if (q) onTap(q[0], q[1]); return q; },
    hit: hitCombine,
    draw: draw,
    start: () => { if (G.phase === 'title') onTap(cam.W / 2, cam.H / 2); },
    reset: () => { resetGame(); },
    outcome: outcome,
  };
  if (FF >= 0) {
    G.phase = 'play';
    const step = 1 / 30;
    let tt = 0;
    if (Q.has('hold')) G.hold = true;
    while (tt < FF) { update(step); tt += step; }
  }
  if (Q.has('hold')) G.hold = true;
  requestAnimationFrame((t) => { last = t; frame(t); });
})();
