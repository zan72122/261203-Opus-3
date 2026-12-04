/* f80 真空成形 — game flow, layout, input, main loop
 *
 * The machine is played freely: the sheet has a temperature (heated while the lid is closed,
 * cooling otherwise), the clamp frame can be dragged to any height, the red button pumps while
 * it is held (or for a short pulse per tap), and the molds on the platen can be swapped.
 * Results depend on where / how often / when / in which order things are touched:
 *   cold → no shape (springs back flat), just right → crisp, waited too long → shallow,
 *   too hot → thin, holes, melts (clean-up), slammed frame → clamp knob pops off (leak),
 *   pumping with no seal / mashing → the motor stops (knock it back to life).
 */
(function () {
  'use strict';
  const F = window.F80;
  const U = F.U, R = F.R, D = F.D, A = F.A, G = F.GEO;
  const QS = new URLSearchParams(location.search);
  const DEBUG = QS.has('debug');
  const FAST = +(QS.get('speed') || 1);

  const canvas = document.getElementById('c');
  const ctx = canvas.getContext('2d');
  let Wc = 0, Hc = 0, DPR = 1;

  const PHI = (40 * Math.PI) / 180, PSI = (12 * Math.PI) / 180;
  const camM = new F.Cam(PHI, PSI); // machine
  const camS = new F.Cam(PHI, PSI); // sheet stack
  const camH = new F.Cam(PHI, PSI); // shelf
  const ROUNDS = 3;
  const HINT_DELAY = 2.2, HINT_HOT = 1.4, AUTO_DELAY = 9.0, AUTO_HOT = 4.5;
  // softened-sheet load while heated (big sag) and while draped over the molds (tented)
  const LOAD_HOT = 50, LOAD_DRAPE = +(QS.get('drape') || 4);
  // sheet temperature (0 = room, ~1 = just right)
  const T_GOOD = 0.85, T_HOT = 1.25, T_HOLE = 1.45, T_MELT = 1.75, T_SET = 0.45;
  const HEAT_RATE = +(QS.get('heat') || 0.24);
  const SLAM_V = 4.0; // frame speed (units/s) at touch-down that knocks a clamp knob off
  const KNOB_I = 4; // the front-middle clamp knob
  const BIN = { x: 0.66, y: 1.32 }; // recycle bin (stack camera space)

  // ------------------------------------------------------------------ state
  const S = {
    phase: 'boot',
    pt: 0, // phase time
    idle: 0,
    time: 0,
    round: 0,
    engaged: false, // any input this round (otherwise the machine plays itself nicely)
    layers: [], // colour indices of the clamped sheet(s)
    color: null,
    used: [],
    sheetOn: false,
    sheetMode: 'none',
    frameZ: G.frameUp,
    frameAnim: null,
    bounce: 0,
    lidP: 1, // 1 open, 0 closed (progress)
    lidT: 1, // target
    lidBump: 0,
    heat: 0, // heater coil glow
    temp: 0,
    tempMax: 0,
    tempLow: 0, // temperature when the frame last touched down
    dinged: false,
    holes: [],
    holeVer: 0,
    melted: false,
    gather: 1,
    gatherT: 1,
    cleanTaps: 0,
    tossAt: 0,
    ball: null,
    binWob: 0,
    binBalls: [],
    forming: false,
    formP: 0,
    spring: 0,
    springT: 0,
    snapped: false,
    lift: 0,
    dents: [],
    vac: 0,
    btnId: null,
    pulse: 0,
    autoHold: 0,
    presses: [],
    strain: 0,
    pumpSnd: false,
    gauge: 0,
    btn: 0,
    motorBroken: false,
    fixTaps: 0,
    knobOff: false,
    knob: null,
    knobLift: 0,
    droop: 0,
    tier: 0,
    prods: null,
    cups: [], // containers (flying / on shelf)
    particles: [],
    drag: null,
    flying: null,
    moldFx: null,
    platJob: null,
    stackWob: 0,
    shake: 0,
    sheetAlpha: 1,
    dirty: true,
    lastTap: null,
    log: [], // results reached (for checks)
  };
  F.S = S;
  const sheet = new F.Sheet();
  sheet.setMolds(F.MOLDS);

  let W = null; // work area
  let bg = null; // background canvas (device px)
  let plat = null; // platen + molds image
  let lut = null;
  let perf = { sheetMs: 0, n: 0, frameMs: 0 };
  let RS = +(QS.get('rs') || 1.0);

  // ------------------------------------------------------------------ layout
  const L = {};
  function machineBounds() {
    const c = new F.Cam(PHI, PSI);
    c.s = 1; c.ox = 0; c.oy = 0;
    const pts = [];
    for (const sx of [-G.baseX, G.baseX])
      for (const sy of [G.baseY0, G.baseY1]) pts.push(c.p(sx, sy, G.baseZ0 - 0.03));
    for (const sx of [-G.lidW, G.lidW]) {
      pts.push(c.p(...D.lidPt(sx, G.lidLen, G.lidT1, G.lidOpen)));
      pts.push(c.p(...D.lidPt(sx, 0, G.lidT1, G.lidOpen)));
    }
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const p of pts) {
      x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]);
      y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]);
    }
    return { x0, x1, y0, y1 };
  }
  // local stack geometry (in stack units, plane z=0)
  const STACK = { w: 0.6, l: 1.0, n: 6, spread: 1.25 };
  function stackSheetPts(k, n, lift) {
    // fan of sheets around a pivot at the front
    const a = n <= 1 ? 0 : ((k / (n - 1)) - 0.5) * STACK.spread;
    const c = Math.cos(a), s = Math.sin(a);
    const hw = STACK.w / 2, l = STACK.l;
    const z = 0.006 * (n - k) + (lift || 0);
    const loc = [[-hw, 0.0], [hw, 0.0], [hw, l], [-hw, l]];
    return loc.map((p) => [p[0] * c + p[1] * s, -p[0] * s + p[1] * c - 0.35, z]);
  }
  function layout() {
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    Wc = Math.max(320, window.innerWidth);
    Hc = Math.max(320, window.innerHeight);
    canvas.width = Math.round(Wc * DPR);
    canvas.height = Math.round(Hc * DPR);
    canvas.style.width = Wc + 'px';
    canvas.style.height = Hc + 'px';
    D.dpr = DPR;
    const mb = machineBounds();
    const bw = mb.x1 - mb.x0, bh = mb.y1 - mb.y0;
    const land = Wc >= Hc * 1.05;
    L.land = land;
    let rx, ry, rw, rh;
    if (land) {
      rx = Wc * 0.21; ry = Hc * 0.03; rw = Wc * 0.57; rh = Hc * 0.93;
    } else {
      rx = Wc * 0.04; ry = Hc * 0.03; rw = Wc * 0.92; rh = Hc * 0.62;
    }
    const s = Math.min(rw / bw, rh / bh);
    camM.s = s;
    camM.ox = rx + rw / 2 - ((mb.x0 + mb.x1) / 2) * s;
    camM.oy = ry + rh / 2 - ((mb.y0 + mb.y1) / 2) * s;
    if (land) camM.oy = ry + rh - mb.y1 * s; // sit low
    // stack (fan) region
    let sx0, sy0, sw, sh;
    if (land) { sx0 = Wc * 0.01; sy0 = Hc * 0.45; sw = Wc * 0.2; sh = Hc * 0.5; }
    else { sx0 = Wc * 0.03; sy0 = Hc * 0.66; sw = Wc * 0.46; sh = Hc * 0.32; }
    const fanW = 2 * Math.sin(STACK.spread / 2) * STACK.l + STACK.w + 0.1;
    const fanH = (STACK.l + 0.3) * camS.sp + 0.1;
    camS.s = Math.min(sw / fanW, sh / fanH, s * 0.75);
    camS.ox = sx0 + sw / 2;
    camS.oy = sy0 + sh / 2 + (STACK.l * 0.5 - 0.35) * camS.s * camS.sp;
    // shelf region
    let hx0, hy0, hw, hh;
    if (land) { hx0 = Wc * 0.785; hy0 = Hc * 0.05; hw = Wc * 0.2; hh = Hc * 0.9; }
    else { hx0 = Wc * 0.51; hy0 = Hc * 0.655; hw = Wc * 0.47; hh = Hc * 0.33; }
    L.shelf = { boards: 3, len: 1.9, depth: 0.55, gap: 0.62 };
    const shW = L.shelf.len * camH.cs + L.shelf.depth * camH.ss + 0.1;
    const shH = (L.shelf.boards - 1) * L.shelf.gap * camH.cp + 0.45 + L.shelf.depth * camH.sp;
    camH.s = Math.min(hw / shW, hh / shH, s * 0.62);
    camH.ox = hx0 + hw / 2;
    camH.oy = hy0 + hh / 2 + (shH / 2 - 0.3) * camH.s;
    buildScene();
    if (S.phase === 'finale') F.Finale.resize(Wc, Hc, DPR);
  }

  function slotPos(i) {
    const b = Math.floor(i / 2), side = i % 2;
    const z = (L.shelf.boards - 1 - b) * L.shelf.gap;
    const x = (side ? 0.47 : -0.47);
    return { x, y: 0.0, z };
  }

  // ------------------------------------------------------------------ scene build (static background etc.)
  function buildScene() {
    const t0 = performance.now();
    bg = document.createElement('canvas');
    bg.width = canvas.width; bg.height = canvas.height;
    const b = bg.getContext('2d');
    b.setTransform(DPR, 0, 0, DPR, 0, 0);
    D.drawRoom(b, Wc, Hc, camM, L);
    D.drawShelfUnit(b, camH, L.shelf);
    D.drawTray(b, camS, -1.08, 1.08, -0.5, 0.78);
    D.drawBase(b, camM);
    D.drawPosts(b, camM);
    const t1 = performance.now();
    buildPlaten();
    const t2 = performance.now();
    // sprites of the containers made so far (their size follows the machine camera)
    S.cups.forEach((c) => { c.spr = makeProdSprites(c.prod, c.color, F.MOLDS[c.slotM] || F.MOLDS[0]); });
    if (S.prods) S.prods.forEach((p) => { p.spr = null; p.part = {}; });
    const t3 = performance.now();
    perf.build = { bg: (t1 - t0) | 0, platen: (t2 - t1) | 0, sprites: (t3 - t2) | 0 };
    S.dirty = true;
  }
  // platen + molds (per pixel) and the sheet work area: rebuilt when a mold is swapped
  function platR2() {
    return Math.min(DPR, 2) * (QS.get('r2') ? +QS.get('r2') : 1);
  }
  function setPlatImage(si, R2) {
    const cv = document.createElement('canvas');
    cv.width = si.BW; cv.height = si.BH;
    cv.getContext('2d').putImageData(si.img, 0, 0);
    plat = { cv, rect: si.rect, w: si.BW / R2, h: si.BH / R2 };
  }
  function rebuildWork() {
    W = R.buildWork(camM, RS, F.MOLDS, G.frameUp + 0.06);
    sheet.setMolds(F.MOLDS);
    updateHoleField(true);
    lastSheetKey = '';
    S.dirty = true;
  }
  function buildPlaten() {
    S.platJob = null;
    const t0 = performance.now();
    const R2 = platR2();
    setPlatImage(R.renderSolidImage(camM, R2, F.MOLDS), R2);
    const t1 = performance.now();
    rebuildWork();
    perf.platen = { solid: (t1 - t0) | 0, work: (performance.now() - t1) | 0 };
  }
  // after a mold swap the platen is redrawn a slice per frame (hidden by the dust cloud)
  function* platenJob() {
    const R2 = platR2();
    const si = yield* R.renderSolidJob(camM, R2, F.MOLDS);
    setPlatImage(si, R2);
    yield;
    rebuildWork();
  }
  function runPlatenJob(budgetMs) {
    const j = S.platJob;
    if (!j) return;
    const t0 = performance.now();
    for (;;) {
      if (j.next().done) { S.platJob = null; return; }
      if (performance.now() - t0 > budgetMs) return;
    }
  }
  // high-dpi screens already have enough pixels: supersampling there only costs time
  function makeSprite(kind, prod, color, m) {
    const SPR_SS = DPR >= 1.5 ? 1 : 2;
    const o = kind === 'bump'
      ? { mode: 'bump', cam: camM, scale: camM.s * DPR, ss: SPR_SS, wx: m.cx, wy: m.cy, wz: 0.38 }
      : { mode: 'cup', cam: camM, scale: camM.s * DPR, ss: SPR_SS, wx: 2.6, wy: 1.2, wz: 1.0 };
    return R.colorSprite(R.renderSprite(prod, o), color);
  }
  function makeProdSprites(prod, color, m, have) {
    have = have || {};
    return { bump: have.bump || makeSprite('bump', prod, color, m), cup: have.cup || makeSprite('cup', prod, color, m) };
  }

  // ------------------------------------------------------------------ phases
  function go(p) {
    S.phase = p;
    S.pt = 0;
    S.hintShown = false;
    S.dirty = true;
    const on = PH[p] && PH[p].enter;
    if (on) on();
  }
  function note(kind) {
    S.log.push(kind);
    if (DEBUG) console.log('result', kind);
  }
  const PH = {};
  PH.pick = {
    enter() {
      S.sheetMode = 'none';
      S.sheetOn = false;
      S.frameZ = G.frameUp;
      S.layers = [];
      S.engaged = false;
      if (!remainingColors().length) S.used = [];
      // slow device: render the sheet at a lower resolution from the next round on
      if (!QS.get('rs') && perf.n > 20 && perf.sheetMs > 14 && RS > 0.7) {
        RS = 0.75;
        W = R.buildWork(camM, RS, F.MOLDS, G.frameUp + 0.06);
        updateHoleField(true);
        lastSheetKey = '';
      }
    },
  };
  PH.fly = {}; // first sheet on its way to the frame (see updateFlying)
  PH.ready = {}; // the free state: lid / frame / button / molds / stack
  PH.heating = {}; // lid closed
  PH.forming = {
    update(dt) {
      // how far the sheet can be pulled now (cold plastic barely moves)
      const fT = U.sstep(0.25, 0.6, S.temp);
      const reach = S.vac * fT;
      if (reach > S.formP) S.formP += (reach - S.formP) * Math.min(1, 7 * dt);
      else if (S.vac < S.formP) {
        // vacuum let go while still soft: the sheet creeps back
        const soft = U.sstep(T_SET, 0.95, S.temp);
        S.formP -= (S.formP - S.vac) * Math.min(1, 1.3 * soft * dt);
      }
      if (!S.snapped && S.formP > 0.5) {
        S.snapped = true;
        S.shake = 0.25;
        spawnSuction();
        A.snap(1);
      }
      if (S.temp < T_SET && S.pt > 0.6) setProduct();
    },
  };
  PH.cool = {
    enter() {
      S.coolDur = 1.6;
      const n = [0, 3, 10, 22][S.tier];
      for (let i = 0; i < n; i++) spawnSparkle(i);
      if (S.tier >= 1) A.fanfare(S.tier - 1);
      else A.boing(0.3, 0.25);
      if (S.holes.length) A.whistle(0.8);
    },
    update() {
      if (S.pt >= S.coolDur) go('release');
    },
  };
  PH.release = {
    dur: 1.0,
    enter() {
      A.slide();
      S.btnId = null;
      S.pulse = 0;
      S.autoHold = 0;
      if (S.springT > 0.5) setTimeout(() => A.boing(0.7, 0.3), 450);
    },
    update() {
      const t = U.clamp(S.pt / this.dur, 0, 1);
      S.lift = 0.38 * U.easeInOut(t);
      S.frameZ = S.lift;
      S.spring = S.springT * U.sstep(0.25, 0.75, t);
      if (S.pt >= this.dur) go('popWait');
    },
  };
  PH.popWait = {
    enter() {
      captureProducts();
    },
  };
  PH.pop = {
    dur: 2.4,
    enter() {
      S.sheetMode = 'cut';
      S.sheetAlpha = 1;
      S.prods.forEach((pr, i) => {
        const m = F.MOLDS[i];
        if (!pr.spr) pr.spr = makeProdSprites(pr.prod, pr.color, m, pr.part);
        const slot = S.cups.length;
        S.cups.push({
          prod: pr.prod, color: pr.color, tier: pr.tier, flags: pr.flags, shape: pr.shape,
          spr: pr.spr, slot, slotM: i,
          t: -i * 0.18,
          state: 'fly',
          from: { x: m.cx, y: m.cy, z: S.frameZ },
          wob: 0,
        });
        A.pop(i);
      });
    },
    update() {
      S.sheetAlpha = 1 - U.sstep(0.3, 1.0, S.pt);
      if (S.pt >= this.dur) {
        S.used.push(...S.layers);
        S.round++;
        if (S.round >= ROUNDS) go('finale');
        else go('reset');
      }
    },
  };
  PH.melted = {
    enter() {
      note('melt');
    },
    update(dt) {
      // holes keep opening for a moment, then the sheet hangs still
      if (S.pt < 2.5 && Math.random() < dt * 5) spawnSmoke((Math.random() - 0.5) * 1.4, (Math.random() - 0.5) * 0.8, S.frameZ - 0.15, 'steam');
      if (S.tossAt && S.time >= S.tossAt) {
        S.tossAt = 0;
        const from = camM.p(0, 0, S.frameZ - 0.02);
        S.ball = { t: 0, from, color: S.color, r: camM.s * 0.2 };
        S.sheetOn = false;
        S.sheetMode = 'none';
        A.whoosh(0.1);
      }
    },
  };
  PH.reset = {
    dur: 0.8,
    enter() {
      S.sheetMode = 'none';
      S.sheetOn = false;
      S.heat = 0;
      S.frameFrom = S.frameZ;
      clearSheetState();
    },
    update() {
      const t = U.clamp(S.pt / this.dur, 0, 1);
      S.frameZ = S.frameFrom + (G.frameUp - S.frameFrom) * U.easeInOut(t);
      S.knobLift = Math.max(0, S.knobLift - 0.05);
      if (S.pt >= this.dur) { S.knobLift = 0; go('pick'); }
    },
  };
  PH.finale = {
    enter() {
      S.sheetMode = 'none';
      F.Finale.start(S, { Wc, Hc, DPR, geoCam: camM });
      A.chime();
    },
    update(dt) { F.Finale.update(dt); },
  };

  function clearSheetState() {
    S.temp = 0; S.tempMax = 0; S.tempLow = 0; S.dinged = false;
    S.holes = []; S.melted = false; S.gather = 1; S.gatherT = 1; S.cleanTaps = 0; S.tossAt = 0;
    S.forming = false; S.formP = 0; S.spring = 0; S.springT = 0; S.snapped = false; S.lift = 0; S.dents = [];
    S.prods = null; S.tier = 0;
    updateHoleField(true);
  }

  // ------------------------------------------------------------------ sheets
  function remainingColors() {
    return F.COLORS.map((c, i) => i).filter((i) => S.used.indexOf(i) < 0 && S.layers.indexOf(i) < 0);
  }
  function stackHit(x, y) {
    const rem = remainingColors();
    const n = rem.length;
    for (let k = n - 1; k >= 0; k--) {
      const pts = stackSheetPts(k, n).map((p) => camS.p(p[0], p[1], p[2]));
      if (pointInPoly(x, y, pts)) return rem[k];
    }
    return -1;
  }
  function pointInPoly(x, y, pts) {
    let c = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j];
      if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  }
  function launchSheet(ci) {
    const rem = remainingColors();
    if (!rem.length) return false;
    if (ci < 0 || rem.indexOf(ci) < 0) ci = rem[Math.floor(rem.length / 2)];
    const k = rem.indexOf(ci);
    const from = stackSheetPts(k, rem.length).map((p) => camS.p(p[0], p[1], p[2] + 0.02));
    S.flying = { from, color: F.COLORS[ci], ci, t: 0, dur: 1.15 };
    A.pick();
    A.whoosh(0.08);
    return true;
  }
  function pickSheet(ci) {
    if (S.phase !== 'pick') return;
    clearSheetState();
    if (launchSheet(ci)) go('fly');
  }
  // trick: another sheet on top of a cold clamped one → colours mix, heats slower
  function canStack() {
    return S.phase === 'ready' && S.sheetOn && !S.flying && S.frameZ > 0.5 && S.lidP > 0.9 && S.tempMax < 0.35 && S.layers.length < 3 && !S.moldFx;
  }
  function updateFlying(dt) {
    const f = S.flying;
    if (!f) return;
    f.t += dt;
    if (f.t < f.dur) return;
    S.flying = null;
    S.layers.push(f.ci);
    S.color = F.mixColors(S.layers);
    lut = R.makeLUT(S.color);
    A.clamp();
    if (S.layers.length === 1) {
      sheet.reset(S.frameZ);
      S.sheetOn = true;
      S.sheetMode = 'sim';
      go('ready');
    } else {
      note('stack' + S.layers.length);
      S.shake = 0.06;
      for (let i = 0; i < 6; i++) spawnSparkle(i, true);
    }
    lastSheetKey = '';
  }

  // ------------------------------------------------------------------ molds
  function moldAllowed() {
    // once the cloud starts to clear, the next tap may swap again (quick tappers cycle shapes)
    if (S.moldFx && !S.moldFx.shown) return false;
    if (S.phase === 'pick') return true;
    return S.phase === 'ready' && S.sheetOn && S.frameZ > 0.45 && S.tempMax < 0.35 && S.lidP > 0.9 && !S.flying;
  }
  function moldHit(x, y, zTop) {
    let best = -1, bd = 1e9;
    F.MOLDS.forEach((m, i) => {
      const p = camM.p(m.cx, m.cy, (zTop === undefined ? 0 : zTop) + m.h * 0.5);
      const d = Math.hypot(x - p[0], y - p[1]);
      const r = camM.s * (Math.max(m.bx, m.by) * 0.85 + 0.04);
      if (d < r && d < bd) { bd = d; best = i; }
    });
    return best;
  }
  function tapMold(i, target) {
    S.moldFx = { slot: i, t: 0, done: false, target };
    if (!target) S.swappedSelf = true;
    A.swap();
  }
  // from the 2nd round, a child who never swapped a mold gets shown that it can be done
  const DEMO = [null, [1, 'duck'], [0, 'cat']];
  function demoSwap() {
    const d = DEMO[S.round];
    if (S.phase !== 'pick' || !d || S.swappedSelf || S.demoRound === S.round || !moldAllowed()) return null;
    return d;
  }
  function updateMoldFx(dt) {
    const fx = S.moldFx;
    if (!fx) return;
    fx.t += dt;
    if (!fx.done && fx.t > 0.22) {
      fx.done = true;
      const m = F.MOLDS[fx.slot];
      const k = F.SHAPE_ORDER.indexOf(m.type);
      const next = fx.target || F.SHAPE_ORDER[(k + 1) % F.SHAPE_ORDER.length];
      F.MOLDS[fx.slot] = F.makeMold(next, m.cx, m.cy);
      S.platJob = platenJob();
      note('mold:' + next);
    }
    // the cloud stays thick until the new mold is drawn, then clears with sparkles
    if (fx.done && S.platJob && fx.t > 0.3) fx.t = 0.3;
    if (fx.done && !S.platJob && !fx.shown) {
      fx.shown = true;
      for (let i = 0; i < 8; i++) spawnSparkle(fx.slot + i * 2, false, F.MOLDS[fx.slot]);
    }
    if (fx.t > 0.85) S.moldFx = null;
  }

  // ------------------------------------------------------------------ lid
  function lidHit(x, y) {
    const ang = G.lidOpen * U.easeInOut(S.lidP);
    const pts = [[-G.lidW, 0], [G.lidW, 0], [G.lidW, G.lidLen], [-G.lidW, G.lidLen]].map((q) => camM.p(...D.lidPt(q[0], q[1], G.lidT1, ang)));
    if (pointInPoly(x, y, pts)) return true;
    const pts2 = [[-G.lidW, 0], [G.lidW, 0], [G.lidW, G.lidLen], [-G.lidW, G.lidLen]].map((q) => camM.p(...D.lidPt(q[0], q[1], G.lidT0, ang)));
    return pointInPoly(x, y, pts2);
  }
  function closeLid() {
    S.autoClosed = false;
    if (!S.sheetOn || S.melted) { S.lidBump = 1; A.nope(); return; }
    if (S.frameZ < 0.5 || S.flying) {
      // the frame is down: the heater can't come over it
      S.lidBump = 1;
      A.knock(0);
      note('lidBlocked');
      return;
    }
    S.lidT = 0;
    A.creak();
    go('heating');
  }
  function openLid() {
    if (S.lidT === 1) return;
    S.lidT = 1;
    A.creak();
    A.humStop();
    if (S.phase === 'heating') go(S.melted ? 'melted' : 'ready');
    if (!S.melted) note(S.temp < 0.6 ? 'openCold' : S.temp < T_HOT ? 'openGood' : S.tempMax < T_HOLE ? 'openHot' : 'openHoles');
  }
  function updateLid(dt) {
    const was = S.lidP;
    if (S.lidT === 0) S.lidP = Math.max(0, S.lidP - dt / 0.75);
    else S.lidP = Math.min(1, S.lidP + dt / 0.9);
    if (was > 0 && S.lidP === 0) {
      A.thunk();
      S.shake = 0.12;
      A.humStart();
    }
    if (S.lidBump > 0) S.lidBump = Math.max(0, S.lidBump - dt * 2.5);
  }
  function lidAngle() {
    // a tired machine lets its lid droop a little
    return G.lidOpen * (U.easeInOut(S.lidP) - 0.12 * Math.sin(S.lidBump * Math.PI)) - 0.12 * S.droop * U.easeInOut(S.lidP);
  }

  // ------------------------------------------------------------------ temperature, holes, melting
  function updateTemp(dt) {
    const closed = S.lidP < 0.25 && S.frameZ > 0.45;
    S.heat = closed ? Math.min(1, S.heat + dt / 1.1) : Math.max(0, S.heat - dt / 0.7);
    if (!S.sheetOn || S.forming === 'set') return;
    const lay = S.layers.length || 1;
    const rate = HEAT_RATE / (lay === 1 ? 1 : lay === 2 ? 1.8 : 2.6);
    if (closed) S.temp += rate * S.heat * dt;
    else {
      let c = 0.03;
      if (S.frameZ < 0.25) c = 0.04; // resting on the molds
      if (S.forming) c = 0.08 + 0.2 * S.vac; // air rushing past + full contact
      S.temp = Math.max(0, S.temp - c * dt);
    }
    if (S.temp > S.tempMax) S.tempMax = S.temp;
    if (closed) {
      if (!S.dinged && S.temp >= T_GOOD) {
        S.dinged = true;
        A.ding();
      }
      if (S.temp > T_HOT) {
        if (Math.random() < dt * 7) spawnSmoke(-1 + Math.random() * 2, -0.82, 0.66 + Math.random() * 0.1, 'steam');
        if (Math.random() < dt * 1.6) A.bubble();
      }
    }
    // holes
    if (S.tempMax > T_HOLE && !S.forming) {
      const want = Math.min(7, 1 + Math.floor((S.tempMax - T_HOLE) / 0.045));
      while (S.holes.length < want) addHole();
      const g = U.sstep(T_HOLE, T_MELT, S.tempMax);
      for (const h of S.holes) h.rt = Math.max(h.rt, (0.022 + 0.075 * g) * h.k + (S.melted ? 0.12 * h.k : 0));
    }
    if (!S.melted && S.tempMax >= T_MELT) {
      S.melted = true;
      S.lidT = 1;
      A.humStop();
      A.creak();
      A.boing(0.05, 0.3);
      for (const h of S.holes) h.rt += 0.1;
      go('melted');
    }
  }
  function addHole() {
    let x = 0, y = 0;
    for (let tries = 0; tries < 30; tries++) {
      x = (Math.random() - 0.5) * 1.6;
      y = (Math.random() - 0.5) * 0.9;
      if (S.holes.every((h) => Math.hypot(h.x - x, h.y - y) > 0.3)) break;
    }
    S.holes.push({ x, y, r: 0, rt: 0.02, k: 0.8 + Math.random() * 0.5 });
    A.holePop();
  }
  function updateHoles(dt) {
    let ch = false;
    for (const h of S.holes) {
      if (h.r < h.rt - 0.001) { h.r += Math.min(h.rt - h.r, dt * 0.12); ch = true; }
    }
    if (Math.abs(S.gather - S.gatherT) > 0.002) {
      S.gather += (S.gatherT - S.gather) * Math.min(1, dt * 4);
      if (Math.abs(S.gather - S.gatherT) < 0.004) S.gather = S.gatherT;
      ch = true;
    }
    const thin = U.sstep(1.15, 1.75, S.tempMax);
    if (Math.abs(thin - (S.thinDone || 0)) > 0.02) ch = true;
    if (ch) updateHoleField();
  }
  function holeArea() {
    let a = 0;
    for (const h of S.holes) a += Math.PI * h.r * h.r;
    return a;
  }
  // per-pixel hole openness and sheet thickness on the work grid
  function updateHoleField(force) {
    if (!W || !W.holeF) return;
    const thin = U.sstep(1.15, 1.75, S.tempMax);
    S.thinDone = thin;
    const g = S.gather, holes = S.holes;
    const any = holes.length > 0 || g < 0.999;
    if (!any && thin < 0.001) {
      if (W.fieldDirty || force) { W.holeF.fill(0); W.thk.fill(1); W.fieldDirty = false; S.holeVer++; }
      W.holeOn = false;
      return;
    }
    W.fieldDirty = true;
    W.holeOn = any;
    const NT = W.NT, wx = W.wx, wy = W.wy, Dm = W.Dm, hf = W.holeF, tk = W.thk;
    const ga = 1.05 * g + 0.001, gb = 0.66 * g + 0.001;
    for (let i = 0; i < W.BW; i++) {
      const jS = W.sjS[i];
      if (jS < 0) continue;
      const lo = Math.max(0, jS - 1), hi = Math.min(NT - 1, W.sjE[i] + 1);
      for (let k = i * NT + lo, ke = i * NT + hi; k <= ke; k++) {
        const x = wx[k], y = wy[k];
        let o = 0, kk = 1 - 0.5 * thin * (0.35 + 0.65 * Dm[k]);
        for (let n = 0; n < holes.length; n++) {
          const h = holes[n];
          const dx = x - h.x, dy = y - h.y;
          if (dx > h.r + 0.05 || dx < -h.r - 0.05 || dy > h.r + 0.05 || dy < -h.r - 0.05) continue;
          // slightly wobbly edge
          const d = Math.sqrt(dx * dx + dy * dy) - h.r * (1 + 0.12 * Math.sin(Math.atan2(dy, dx) * 5 + n));
          if (d < 0.006) { const v = U.sstep(0.006, -0.006, d); if (v > o) o = v; }
          if (d < 0.04) kk *= 1 + 0.9 * Math.exp(-Math.max(d, 0) / 0.012);
        }
        if (g < 0.999) {
          const e = Math.sqrt((x * x) / (ga * ga) + (y * y) / (gb * gb));
          if (e > 0.94) { const v = U.sstep(0.97, 1.0, e); if (v > o) o = v; }
          kk *= 1 + 1.6 * U.sstep(0.5, 1, e);
        }
        hf[k] = o;
        tk[k] = kk;
      }
    }
    S.holeVer++;
  }
  function cleanTap() {
    if (S.lidP < 0.8 || S.tossAt || S.ball) return;
    S.cleanTaps++;
    A.crumple();
    S.shake = 0.08;
    if (S.cleanTaps === 1) { A.clack(); S.knobLift = 1; }
    S.gatherT = [1, 0.62, 0.3, 0.02][Math.min(3, S.cleanTaps)];
    if (S.cleanTaps >= 3) S.tossAt = S.time + 0.5;
  }
  function updateBall(dt) {
    const b = S.ball;
    if (!b) return;
    b.t += dt;
    if (b.t >= 0.9) {
      S.ball = null;
      A.plop();
      S.binWob = 1;
      S.binBalls.push(S.color.css);
      if (S.binBalls.length > 6) S.binBalls.shift();
      note('cleaned');
      go('reset');
    }
  }

  // ------------------------------------------------------------------ frame
  function frameMovable() {
    return S.phase === 'ready' && S.sheetOn && S.lidP > 0.9 && !S.forming && !S.flying;
  }
  function frameHit(x, y) {
    const X0 = G.frameX0 + 0.05, Y0 = G.frameY0 - 0.2, Y1 = G.frameY1;
    for (const z of [S.frameZ, Math.max(0, S.frameZ - 0.35)]) {
      const pts = [[-X0, Y0], [X0, Y0], [X0, Y1], [-X0, Y1]].map((q) => camM.p(q[0], q[1], z));
      if (pointInPoly(x, y, pts)) return true;
    }
    return false;
  }
  function handleHit(x, y) {
    for (const sx of [-G.handleX, G.handleX]) {
      const p = camM.p(sx, G.frameY0 - 0.14, S.frameZ);
      if (Math.hypot(x - p[0], y - p[1]) < camM.s * 0.16) return true;
    }
    return false;
  }
  function tapHandle() {
    if (!frameMovable()) return;
    if (S.frameZ > 0.003) moveFrame(0);
    else moveFrame(G.frameUp);
  }
  function moveFrame(to) {
    const d = Math.abs(to - S.frameZ);
    S.frameAnim = { from: S.frameZ, to, t: 0, dur: 1.3 * (d / G.frameUp) + 0.15 };
    A.slide();
  }
  function updateFrame(dt) {
    const a = S.frameAnim;
    if (a) {
      a.t += dt;
      const t = U.clamp(a.t / a.dur, 0, 1);
      S.frameZ = a.from + (a.to - a.from) * U.easeInOut(t);
      if (t >= 1) {
        S.frameAnim = null;
        if (a.to === 0) touchDown(1);
        else A.clack();
      }
    }
    if (S.bounce > 0) S.bounce = Math.max(0, S.bounce - dt * 2.2);
  }
  function touchDown(v) {
    S.frameZ = 0;
    S.tempLow = S.temp;
    if (v > SLAM_V && !S.knobOff) {
      // slammed: the frame bounces and one clamp knob pops off
      A.slam();
      S.shake = 0.35;
      S.bounce = 1;
      S.knobOff = true;
      const k = D.KNOBS[KNOB_I];
      S.knob = { state: 'fly', t: 0, from: [k[0], k[1], G.frameH + 0.03], to: [0.52, -1.04, G.table], roll: 0 };
      note('slam');
    } else {
      A.thunk();
      S.shake = 0.12;
    }
    note(S.temp < 0.45 ? 'lowerCold' : S.temp < 0.65 ? 'lowerCool' : 'lowerWarm');
  }
  function knobScreen() {
    const k = S.knob;
    if (!k) return null;
    if (k.state === 'table') return camM.p(k.to[0], k.to[1], k.to[2] + 0.03);
    return null;
  }
  function updateKnob(dt) {
    const k = S.knob;
    if (!k) return;
    k.t += dt;
    if (k.state === 'fly' && k.t > 0.7) { k.state = 'table'; k.t = 0; A.knock(2); }
    if (k.state === 'back' && k.t > 0.5) {
      S.knob = null;
      S.knobOff = false;
      A.clack();
      for (let i = 0; i < 5; i++) spawnSpark(D.KNOBS[KNOB_I][0], D.KNOBS[KNOB_I][1], S.frameZ + G.frameH + 0.04);
      note('knobFixed');
    }
  }
  function knobPos() {
    // world position of the knob while flying off / back
    const k = S.knob;
    const fz = S.frameZ;
    const a = [k.from[0], k.from[1], k.from[2] + fz], b = k.to;
    let u = k.state === 'fly' ? U.clamp(k.t / 0.7, 0, 1) : k.state === 'back' ? 1 - U.clamp(k.t / 0.5, 0, 1) : 1;
    const x = a[0] + (b[0] - a[0]) * u, y = a[1] + (b[1] - a[1]) * u;
    const z = a[2] + (b[2] - a[2]) * u + Math.sin(u * Math.PI) * 0.45;
    return [x, y, z, u];
  }
  function reattachKnob() {
    if (!S.knob || S.knob.state !== 'table') return;
    S.knob.state = 'back';
    S.knob.t = 0;
    A.whoosh(0.06);
  }

  // ------------------------------------------------------------------ vacuum pump
  function buttonHit(x, y) {
    const p = camM.p(G.buttonX, G.baseY0 - 0.07, G.panelZ);
    return Math.hypot(x - p[0], y - p[1]) < camM.s * 0.17;
  }
  function ventHit(x, y) {
    const y0 = G.baseY0;
    const pts = [[-1.1, -0.44], [0.02, -0.44], [0.02, 0.0], [-1.1, 0.0]].map((q) => camM.p(q[0], y0, q[1]));
    return pointInPoly(x, y, pts);
  }
  function pressButton(id) {
    S.btn = 1;
    if (S.motorBroken) {
      A.click();
      spawnSmoke(-0.22, G.baseY0 - 0.02, -0.2, 'smoke');
      return;
    }
    S.btnId = id;
    S.pulse = Math.max(S.pulse, 0.3);
    S.presses.push(S.time);
    S.presses = S.presses.filter((t) => S.time - t < 2.5);
    if (S.presses.length >= 9) {
      S.strain += 3; // mashing the button wears the motor out
      note('mash');
    }
  }
  function breakMotor() {
    S.motorBroken = true;
    S.fixTaps = 0;
    S.strain = 0;
    S.presses = [];
    S.btnId = null;
    S.pulse = 0;
    S.autoHold = 0;
    A.sputter();
    S.shake = 0.15;
    for (let i = 0; i < 9; i++) {
      spawnSmoke(-0.34 + Math.random() * 0.26, G.baseY0 - 0.02, -0.25, 'smoke');
      S.particles[S.particles.length - 1].t = -i * 0.12;
    }
    note('motorStop');
  }
  function fixTap() {
    S.fixTaps++;
    A.knock(S.fixTaps);
    S.shake = 0.12;
    for (let i = 0; i < 3; i++) spawnSpark(-0.22 + (Math.random() - 0.5) * 0.3, G.baseY0 - 0.03, -0.22 + (Math.random() - 0.5) * 0.15);
    if (S.fixTaps >= 3) {
      S.motorBroken = false;
      S.strain = 0;
      A.restart();
      for (let i = 0; i < 8; i++) spawnSpark(G.gaugeX + (Math.random() - 0.5) * 0.4, G.baseY0 - 0.03, G.panelZ + (Math.random() - 0.5) * 0.2);
      note('motorFixed');
    }
  }
  function updatePump(dt) {
    S.pulse = Math.max(0, S.pulse - dt);
    S.autoHold = Math.max(0, S.autoHold - dt);
    const want = S.btnId !== null || S.pulse > 0 || S.autoHold > 0;
    const pumping = want && !S.motorBroken && S.phase !== 'cool' && S.phase !== 'release';
    if (pumping && !S.pumpSnd) { A.pumpOn(); S.pumpSnd = true; }
    else if (!pumping && S.pumpSnd) { A.pumpOff(); S.pumpSnd = false; }
    const sealed = S.sheetOn && S.frameZ <= 0.002 && !S.melted && !S.frameAnim;
    const leak = (sealed ? 0 : 1) + (S.knobOff ? 0.45 : 0) + holeArea() * 9;
    const vMax = U.clamp(1 - leak, 0.1, 1);
    if (pumping) S.vac += (vMax - S.vac) * Math.min(1, 6 * dt);
    else S.vac -= S.vac * Math.min(1, 1.5 * dt);
    if (S.pumpSnd) {
      const k = Math.round((1 - vMax) * 10) / 10;
      if (k !== S.pumpK) { S.pumpK = k; A.pumpLoad(k); }
    }
    // gauge: shows the pull only when sealed
    const gT = sealed ? S.vac : pumping ? 0.12 + 0.06 * Math.sin(S.time * 20) : 0;
    S.gauge += (gT - S.gauge) * Math.min(1, dt * 6);
    // the motor gets tired pumping into the open air
    if (pumping && !sealed) S.strain += dt;
    else S.strain = Math.max(0, S.strain - 0.35 * dt);
    if (S.strain > 2.8 && !S.motorBroken) breakMotor();
    if (pumping) {
      if (Math.random() < dt * 14) spawnAirStreak();
      if (sealed && S.knobOff && Math.random() < dt * 3) {
        A.hiss();
        const k = D.KNOBS[KNOB_I];
        for (let i = 0; i < 3; i++) S.particles.push({ kind: 'air', x: k[0] + (Math.random() - 0.5) * 0.2, y: k[1] - 0.1, z: 0.12 + Math.random() * 0.1, t: 0, life: 0.45 });
      }
      if (sealed && S.holes.length && Math.random() < dt * 1.2) A.whistle(0.5);
      if (!sealed && S.sheetOn && !S.billowed) { S.billowed = true; note('billow'); }
    } else S.billowed = false;
    // start pulling the sheet onto the molds
    if (sealed && pumping && !S.forming && S.phase === 'ready') startForming();
    S.pumping = pumping;
    S.sealed = sealed;
  }
  function startForming() {
    sheet.fill(W, 'sim');
    sheet.fill(W, 'snap');
    S.forming = true;
    S.sheetMode = 'form';
    S.formP = 0;
    S.snapped = false;
    S.lift = 0;
    S.dents = [];
    S.springT = 1 - U.sstep(0.35, 0.7, Math.max(S.tempLow, S.temp));
    S.spring = 0;
    S.tempForm = S.temp;
    note(S.temp < 0.45 ? 'vacCold' : S.temp < 0.65 ? 'vacCool' : 'vacWarm');
    go('forming');
  }
  function setProduct() {
    const p = S.formP;
    const holes = S.holes.length > 0;
    let tier;
    if (S.springT > 0.7 || p < 0.25) tier = 0;
    else if (p >= 0.9 && S.tempMax <= 1.3 && !holes && !S.knobOff && S.springT < 0.2) tier = 3;
    else if (p >= 0.62 && S.springT < 0.5) tier = 2;
    else tier = 1;
    S.tier = tier;
    S.forming = 'set';
    note(['flat', 'meh', 'good', 'great'][tier]);
    if (holes) note('holey');
    if (S.tempMax > T_HOT) note('thin');
    go('cool');
  }
  function captureProducts() {
    sheet.fill(W, 'form', formOpts());
    const flags = {
      holey: S.holes.length > 0, thin: S.tempMax > T_HOT, mix: S.layers.length > 1,
      dents: S.dents.length, leak: S.knobOff, flat: S.tier === 0,
    };
    S.prods = F.MOLDS.map((m, i) => {
      const others = F.MOLDS.filter((q, j) => j !== i);
      const prod = R.captureProduct(W, m, others);
      return { prod, color: S.color, tier: S.tier, flags, shape: m.type, spr: null, slot: i };
    });
    // build the sprites a little later, one image per task, so the screen does not hitch
    const queue = [];
    S.prods.forEach((pr) => { pr.part = {}; queue.push([pr, 'bump'], [pr, 'cup']); });
    const step = () => {
      const q = queue.shift();
      if (!q || S.phase !== 'popWait') return;
      const pr = q[0];
      if (!pr.spr) {
        pr.part[q[1]] = makeSprite(q[1], pr.prod, pr.color, F.MOLDS[pr.slot]);
        if (pr.part.bump && pr.part.cup) pr.spr = pr.part;
      }
      if (queue.length) setTimeout(step, 24);
    };
    setTimeout(step, 40);
  }
  function formOpts() {
    return { p: S.formP, spring: S.spring, lift: S.lift, dents: S.dents };
  }
  function tapDent(x, y) {
    const i = moldHit(x, y, 0);
    if (i < 0 || S.dents.length >= 6) return;
    const m = F.MOLDS[i];
    const w = screenToWorld(x, y, m.h * 0.85);
    if (F.SDF.mold(m, w[0], w[1]) > 0.02) return;
    S.dents.push({ x: w[0], y: w[1], r: 0.055, d: 0.04 });
    A.pokon();
    S.coolDur = Math.min(S.pt + 1.2, 4.0);
    if (S.dents.length === 1) note('dent');
  }

  // ------------------------------------------------------------------ poking the warm sheet
  function screenToWorld(px, py, z) {
    const X = (px - camM.ox) / camM.s;
    const T = ((camM.oy - py) / camM.s - z * camM.cp) / camM.sp;
    return [X * camM.cs - T * camM.ss, X * camM.ss + T * camM.cs];
  }
  function pokeSheet(x, y) {
    if (S.sheetMode !== 'sim') return;
    const zc = (S.frameZ + sheet.centerZ()) / 2;
    const w = screenToWorld(x, y, zc);
    if (Math.abs(w[0]) > 1.0 || Math.abs(w[1]) > 0.6) return;
    const soft = U.sstep(0.3, 0.95, S.temp);
    sheet.impulse(w[0], w[1], 1.5 + 9 * soft, 0.11);
    A.boing(1 - 0.85 * soft, 0.2);
    if (!S.poked) { S.poked = true; note('poke'); }
  }

  // ------------------------------------------------------------------ particles
  function spawnSparkle(i, onFrame, mold) {
    const m = mold || F.MOLDS[i % 2];
    const a = Math.random() * Math.PI * 2, r = Math.random() * 0.3;
    const z = onFrame ? G.frameUp + 0.02 : m.h + 0.02;
    S.particles.push({ kind: 'spark', abs: !!(onFrame || mold), x: onFrame ? (Math.random() - 0.5) * 1.8 : m.cx + Math.cos(a) * r, y: onFrame ? (Math.random() - 0.5) * 1.0 : m.cy + Math.sin(a) * r * 0.8, z, t: -Math.random() * 0.6, life: 0.9, rot: Math.random() });
  }
  function spawnSpark(x, y, z) {
    S.particles.push({ kind: 'spark', abs: true, gold: true, x, y, z, t: -Math.random() * 0.2, life: 0.7, rot: Math.random() });
  }
  function spawnSmoke(x, y, z, kind) {
    S.particles.push({ kind: kind || 'smoke', x, y, z, t: 0, life: kind === 'steam' ? 1.3 : 1.8, s: 0.6 + Math.random() * 0.6, dx: (Math.random() - 0.5) * 0.15 });
  }
  function spawnAirStreak() {
    const side = Math.floor(Math.random() * 4);
    let x, y;
    if (side === 0) { x = -1.2 + Math.random() * 2.4; y = -0.8; }
    else if (side === 1) { x = -1.2 + Math.random() * 2.4; y = 0.75; }
    else if (side === 2) { x = -1.25; y = -0.7 + Math.random() * 1.4; }
    else { x = 1.25; y = -0.7 + Math.random() * 1.4; }
    S.particles.push({ kind: 'air', x, y, z: 0.25 + Math.random() * 0.3, t: 0, life: 0.45 });
  }
  function spawnSuction() {
    A.puff();
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2;
      S.particles.push({ kind: 'puff', x: Math.cos(a) * 1.15, y: Math.sin(a) * 0.72, z: 0.03, t: -Math.random() * 0.1, life: 0.6, s: 0.5 + Math.random() * 0.6 });
    }
  }

  // ------------------------------------------------------------------ input
  function toLocal(e) {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }
  function onDown(x, y, id) {
    S.idle = 0;
    S.engaged = true;
    S.lastTap = { x, y, t: S.time };
    if (S.phase === 'finale') { F.Finale.tap(x, y); return; }
    // tapping a finished container makes it wiggle (anytime)
    if (tapCup(x, y)) return;
    if (S.knob && S.knob.state === 'table') {
      const p = knobScreen();
      if (Math.hypot(x - p[0], y - p[1]) < camM.s * 0.14) { reattachKnob(); return; }
    }
    if (S.motorBroken && ventHit(x, y)) { fixTap(); return; }
    if (buttonHit(x, y)) { pressButton(id); return; }
    const ph = S.phase;
    if (ph === 'pick') {
      const mi = moldHit(x, y);
      if (mi >= 0 && moldAllowed()) { tapMold(mi); return; }
      const ci = stackHit(x, y);
      if (ci >= 0) { pickSheet(ci); return; }
      if (lidHit(x, y)) { S.lidBump = 1; A.nope(); return; }
      S.stackWob = 1;
      return;
    }
    if (ph === 'ready') {
      if (handleHit(x, y)) { startDrag(x, y, id, 'handle'); return; }
      if (moldAllowed()) {
        const mi = moldHit(x, y);
        if (mi >= 0) { tapMold(mi); return; }
      }
      const ci = stackHit(x, y);
      if (ci >= 0) {
        if (canStack()) launchSheet(ci);
        else { S.stackWob = 1; A.nope(); }
        return;
      }
      if (frameHit(x, y)) { startDrag(x, y, id, 'sheet'); return; }
      if (lidHit(x, y)) { closeLid(); return; }
      return;
    }
    if (ph === 'heating') { openLid(); return; }
    if (ph === 'cool') { tapDent(x, y); return; }
    if (ph === 'popWait') { go('pop'); return; }
    if (ph === 'melted') { if (frameHit(x, y) || lidHit(x, y) || moldHit(x, y) >= 0) cleanTap(); return; }
  }
  function startDrag(x, y, id, kind) {
    S.drag = { x0: x, y0: y, z0: S.frameZ, moved: false, id, kind, sz: S.frameZ, st: performance.now(), vel: 0 };
    try { canvas.setPointerCapture(id); } catch (err) { /* ignore */ }
  }
  function onMove(x, y, id) {
    const d = S.drag;
    if (!d || id !== d.id) return;
    const dy = y - d.y0;
    if (!d.moved && Math.abs(dy) > 8) d.moved = true;
    if (!d.moved || !frameMovable()) return;
    S.idle = 0;
    const z = U.clamp(d.z0 - dy / (camM.s * camM.cp), 0, G.frameUp);
    const now = performance.now();
    const dtm = (now - d.st) / 1000;
    if (dtm >= 0.012) {
      const v = (d.sz - z) / dtm; // positive = moving down
      d.vel = d.vel * 0.4 + v * 0.6;
      d.sz = z;
      d.st = now;
    }
    const was = S.frameZ;
    S.frameZ = z;
    if (z <= 0.0005 && was > 0.0005) {
      const vNow = (d.sz - z) / Math.max(dtm, 0.012);
      touchDown(Math.max(d.vel, vNow));
    }
  }
  function onUp(id) {
    if (S.btnId !== null && id === S.btnId) S.btnId = null;
    const d = S.drag;
    if (!d || id !== d.id) return;
    S.drag = null;
    if (!d.moved) {
      if (d.kind === 'handle') tapHandle();
      else pokeSheet(d.x0, d.y0);
    }
  }
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    A.unlock();
    const [x, y] = toLocal(e);
    onDown(x, y, e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    const [x, y] = toLocal(e);
    onMove(x, y, e.pointerId);
  });
  canvas.addEventListener('pointerup', (e) => onUp(e.pointerId));
  canvas.addEventListener('pointercancel', (e) => onUp(e.pointerId));
  window.addEventListener('resize', () => {
    clearTimeout(S.rt);
    S.rt = setTimeout(layout, 150);
  });
  document.addEventListener('gesturestart', (e) => e.preventDefault());

  function cupScreen(c) {
    const p = slotPos(c.slot);
    return camH.p(p.x, p.y, p.z);
  }
  function tapCup(x, y) {
    for (const c of S.cups) {
      if (c.state !== 'shelf') continue;
      const p = cupScreen(c);
      const r = camH.s * 0.42;
      if (Math.hypot(x - p[0], y - (p[1] - r * 0.3)) < r) {
        c.wob = 1;
        A.note(c.slot + c.tier * 2);
        return true;
      }
    }
    return false;
  }

  // ------------------------------------------------------------------ hints & idle play
  function hintTarget() {
    if (S.drag || S.moldFx || S.flying || S.ball) return null;
    if (S.knob && S.knob.state === 'table') { const p = knobScreen(); return { x: p[0], y: p[1], kind: 'tap' }; }
    if (S.motorBroken) { const p = camM.p(-0.22, G.baseY0, -0.22); return { x: p[0], y: p[1], kind: 'tap' }; }
    const ph = S.phase;
    if (ph === 'pick') {
      const d = demoSwap();
      if (d) {
        const m = F.MOLDS[d[0]];
        const p = camM.p(m.cx, m.cy, m.h);
        return { x: p[0], y: p[1], kind: 'tap' };
      }
      const n = remainingColors().length;
      const k = Math.floor(n / 2);
      const pts = stackSheetPts(k, n);
      const c = camS.p((pts[2][0] + pts[3][0]) / 2 * 0.7 + (pts[0][0] + pts[1][0]) / 2 * 0.3, (pts[2][1] + pts[3][1]) / 2 * 0.7 + (pts[0][1] + pts[1][1]) / 2 * 0.3, 0);
      return { x: c[0], y: c[1], kind: 'tap' };
    }
    if (ph === 'ready') {
      if (S.frameZ > 0.45 && S.temp < 0.6 && S.lidP > 0.9) {
        const p = camM.p(...D.lidPt(0, G.lidLen, G.lidT1, G.lidOpen));
        return { x: p[0], y: p[1] + camM.s * 0.12, kind: 'tap' };
      }
      if (S.frameZ > 0.003) {
        const p = camM.p(-G.handleX, G.frameY0 - 0.16, S.frameZ);
        return { x: p[0], y: p[1], kind: 'down' };
      }
      const p = camM.p(G.buttonX, G.baseY0 - 0.07, G.panelZ);
      return { x: p[0], y: p[1], kind: 'tap' };
    }
    if (ph === 'heating' && S.temp >= T_GOOD) {
      const p = camM.p(...D.lidPt(0, G.lidLen, G.lidT1, 0));
      return { x: p[0], y: p[1] - camM.s * 0.05, kind: 'tap' };
    }
    if (ph === 'forming' && !S.pumping && S.vac < 0.15) {
      const p = camM.p(G.buttonX, G.baseY0 - 0.07, G.panelZ);
      return { x: p[0], y: p[1], kind: 'tap' };
    }
    if (ph === 'popWait') {
      const m = F.MOLDS[0];
      const p = camM.p(m.cx, m.cy, S.frameZ + m.h);
      return { x: p[0], y: p[1], kind: 'tap' };
    }
    if (ph === 'melted' && S.lidP > 0.8 && !S.tossAt) {
      const p = camM.p(0, 0, S.frameZ - 0.1);
      return { x: p[0], y: p[1], kind: 'tap' };
    }
    return null;
  }
  function hintDelay() {
    if (S.phase === 'pick' && S.round === 0) return 1.0;
    if (S.phase === 'ready' && S.temp >= 0.6) return HINT_HOT;
    if (S.phase === 'heating') return 0.6;
    return HINT_DELAY;
  }
  function autoDelay() {
    if (S.knob && S.knob.state === 'table') return AUTO_DELAY;
    if (S.motorBroken) return 3.0;
    switch (S.phase) {
      case 'pick': return AUTO_DELAY;
      case 'ready':
        if (S.flying || S.moldFx || S.frameAnim) return Infinity;
        return S.temp >= 0.6 && !S.engaged ? AUTO_HOT : AUTO_DELAY;
      case 'heating':
        // the helper that closed the lid also opens it in time: a melt is only ever the child's own doing
        if (!S.engaged || S.autoClosed) return S.temp >= 0.95 ? 2.0 : Infinity;
        return AUTO_DELAY;
      case 'forming': return !S.pumping && S.vac < 0.05 ? AUTO_HOT : Infinity;
      case 'popWait': return AUTO_DELAY;
      case 'melted': return S.tossAt || S.ball ? Infinity : 3.0;
      default: return Infinity;
    }
  }
  function autoAct() {
    S.idle = 0;
    if (S.knob && S.knob.state === 'table') { reattachKnob(); return; }
    if (S.motorBroken) { fixTap(); return; }
    switch (S.phase) {
      case 'pick': {
        const d = demoSwap();
        if (d) { S.demoRound = S.round; tapMold(d[0], d[1]); }
        else pickSheet(-1);
        break;
      }
      case 'ready':
        if (S.frameZ > 0.45 && S.temp < 0.6 && S.lidP > 0.9) { closeLid(); S.autoClosed = true; }
        else if (S.frameZ > 0.003) moveFrame(0);
        else if (S.tempMax < 0.4) moveFrame(G.frameUp);
        else S.autoHold = 1.6;
        break;
      case 'heating': openLid(); break;
      case 'forming': S.autoHold = 1.6; break;
      case 'popWait': go('pop'); break;
      case 'melted': cleanTap(); break;
    }
  }

  // ------------------------------------------------------------------ update
  function update(dt) {
    S.time += dt;
    S.pt += dt;
    if (!S.drag && S.btnId === null) S.idle += dt;
    updateLid(dt);
    updateFrame(dt);
    updateFlying(dt);
    if (S.platJob) {
      // finish at once if the sheet is about to meet the molds
      const urgent = !(S.phase === 'pick' || S.phase === 'ready') || S.frameZ < 0.45;
      runPlatenJob(urgent ? 1e9 : 9);
    }
    updateMoldFx(dt);
    updateKnob(dt);
    updateBall(dt);
    updateTemp(dt);
    updateHoles(dt);
    updatePump(dt);
    const ph = PH[S.phase];
    if (ph && ph.update) ph.update(dt);
    if (S.phase !== 'finale' && S.idle > autoDelay()) autoAct();
    // sheet physics
    if (S.sheetMode === 'sim') {
      const soft = U.sstep(0.3, 0.95, S.tempMax);
      const over = U.sstep(1.2, 1.9, S.tempMax) + (S.melted ? 1 : 0);
      const up = LOAD_HOT * soft * (1 + 1.6 * over);
      const down = LOAD_DRAPE * soft + 60 * over;
      let load = down + (up - down) * (S.frameZ / G.frameUp);
      // pumping while the frame is up: the warm sheet is sucked down and flutters
      if (S.pumping && !S.sealed) load += S.vac * (12 + 70 * soft) * (1 + 0.35 * Math.sin(S.time * 11));
      load *= S.gather * S.gather;
      sheet.load = load;
      sheet.damp = 6.5 + 8 * (1 - soft);
      sheet.frameZ = S.frameZ;
      sheet.step(dt);
    }
    // cups
    for (const c of S.cups) {
      c.t += dt;
      if (c.wob > 0) c.wob = Math.max(0, c.wob - dt * 1.6);
      if (c.state === 'fly' && c.t > 1.55) {
        c.state = 'shelf';
        c.wob = 0.8;
        A.land(c.slot);
      }
    }
    // particles
    for (const p of S.particles) p.t += dt;
    S.particles = S.particles.filter((p) => p.t < p.life);
    if (S.particles.length > 260) S.particles.splice(0, S.particles.length - 260);
    if (S.shake > 0) S.shake = Math.max(0, S.shake - dt);
    if (S.btnId === null && S.btn > 0) S.btn = Math.max(0, S.btn - dt * 3);
    if (S.stackWob > 0) S.stackWob = Math.max(0, S.stackWob - dt * 2);
    if (S.binWob > 0) S.binWob = Math.max(0, S.binWob - dt * 1.5);
    if (S.knobLift > 0 && S.phase !== 'melted' && S.phase !== 'reset') S.knobLift = 0;
    // stopped motor: little puffs now and then, lid droops
    S.droop += ((S.motorBroken ? 1 : 0) - S.droop) * Math.min(1, dt * (S.motorBroken ? 2 : 5));
    if (S.motorBroken && Math.random() < dt * 1.4) spawnSmoke(-0.34 + Math.random() * 0.26, G.baseY0 - 0.02, -0.25, 'smoke');
  }

  // ------------------------------------------------------------------ draw
  let lastSheetKey = '';
  function renderSheetIfNeeded() {
    if (S.sheetMode === 'none' || !lut || !S.sheetOn && S.sheetMode !== 'cut') return false;
    const mode = S.sheetMode;
    const glow = 0.6 * U.sstep(0.5, 1.3, S.temp) + 0.4 * S.heat;
    // the image only changes when the surface, the light from the heater or the fade changes
    let key = mode + S.lidP.toFixed(3) + S.heat.toFixed(2) + glow.toFixed(2) + S.holeVer + S.color.name;
    if (mode === 'sim') key += sheet.vmax > 0.003 ? S.time : 'rest' + S.frameZ.toFixed(4) + sheet.load.toFixed(1);
    else if (mode === 'form') key += S.formP.toFixed(4) + S.spring.toFixed(3) + S.lift.toFixed(4) + S.dents.length;
    else key += S.sheetAlpha.toFixed(3);
    if (key === lastSheetKey && !S.dirty) return true;
    if (mode === 'sim') sheet.fill(W, 'sim');
    else if (mode === 'form') sheet.fill(W, 'form', formOpts());
    lastSheetKey = key;
    R.setHeater(1 - U.easeInOut(S.lidP), S.heat, G.hingeZ + G.lidT0);
    const t0 = performance.now();
    R.renderSheet(W, {
      lut,
      color: S.color,
      alpha: mode === 'cut' ? S.sheetAlpha : 1,
      cutR: mode === 'cut' ? F.CUT : 0,
      lightZ: mode === 'sim' ? Math.max(S.frameZ - 0.08, 0) : S.frameZ,
      frameZ: S.frameZ,
      heatGlow: glow,
    });
    const ms = performance.now() - t0;
    perf.sheetMs = perf.sheetMs * 0.9 + ms * 0.1;
    perf.n++;
    return true;
  }

  function lampState() {
    if (S.motorBroken) return { c: [255, 150, 40], a: 0.5 + 0.5 * Math.sin(S.time * 7) };
    if (!S.sheetOn) return { c: null, a: 0 };
    const t = S.temp;
    if (t < 0.6) return { c: [80, 150, 255], a: 0.55 + 0.4 * U.sstep(0, 0.6, t) };
    if (t < T_GOOD) return { c: [255, 210, 60], a: 0.9 };
    if (t < T_HOT) return { c: [70, 225, 110], a: 1 };
    return { c: [255, 70, 60], a: 0.55 + 0.45 * Math.sin(S.time * 9) };
  }

  function draw() {
    const shx = S.shake > 0 ? (Math.random() - 0.5) * 6 * S.shake * 4 : 0;
    const shy = S.shake > 0 ? (Math.random() - 0.5) * 6 * S.shake * 4 : 0;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    if (S.phase === 'finale' && F.Finale.covering()) {
      F.Finale.draw(ctx, DPR);
      return;
    }
    ctx.drawImage(bg, 0, 0);
    ctx.setTransform(DPR, 0, 0, DPR, shx * DPR, shy * DPR);
    D.dpr = DPR;
    const baseT = () => ctx.setTransform(DPR, 0, 0, DPR, shx * DPR, shy * DPR);
    // platen + molds
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(plat.cv, plat.rect.x, plat.rect.y, plat.w, plat.h);
    D.quad(ctx, camM, [[-1, -0.6, 0], [1, -0.6, 0], [1, 0.6, 0], [-1, 0.6, 0]], null, 'rgba(30,32,36,0.6)', 1.2);
    if (renderSheetIfNeeded()) R.drawSheet(ctx, W);
    // heat shimmer above a warm sheet
    if (S.sheetOn && S.temp > 0.6 && S.lidP > 0.3 && S.sheetMode === 'sim') drawShimmer();
    // frame
    const fzDraw = S.frameZ + 0.05 * Math.sin(S.bounce * Math.PI * 3) * S.bounce;
    D.drawFrame(ctx, camM, fzDraw, { missing: S.knobOff ? KNOB_I : -1, knobLift: S.knobLift });
    baseT();
    if (S.ball === null && S.phase === 'melted' && S.gather < 0.98) {
      const p = camM.p(0, 0, S.frameZ - 0.02);
      D.crumpled(ctx, p[0], p[1], camM.s * (0.03 + 0.17 * (1 - S.gather)), S.color, 3);
    }
    // panel parts
    const wantBtn = S.phase === 'ready' && S.sheetOn && S.frameZ <= 0.003 && !S.motorBroken;
    const glow = wantBtn || (S.phase === 'forming' && !S.pumping) ? 0.5 + 0.5 * Math.sin(S.time * 6) : 0;
    const lamp = lampState();
    D.drawPanel(ctx, camM, S.btn, glow, S.gauge, lamp.c, S.time, lamp.a);
    baseT();
    // lid glow & lid
    const lidA = U.easeInOut(S.lidP);
    D.drawLidGlow(ctx, camM, 1 - lidA, S.heat);
    D.drawLid(ctx, camM, lidAngle(), S.heat * (1 - lidA * 0.2), S.time);
    baseT();
    // particles in machine space
    drawParticles();
    if (S.moldFx) drawMoldFx();
    // loose knob
    if (S.knob) {
      const kp = knobPos();
      const roll = S.knob.state === 'table' ? Math.sin(S.knob.t * 5) * 0.25 * Math.exp(-S.knob.t * 1.5) + 0.3 : kp[3] * 6;
      D.looseKnob(ctx, camM, kp[0], kp[1], kp[2], roll, 1 + 1.3 * kp[3]);
    }
    // stack, bin
    drawStack();
    D.drawBin(ctx, camS, BIN.x, BIN.y, S.binWob, S.binBalls, S.time);
    // flying sheet
    if (S.flying) drawFlyingSheet();
    if (S.ball) drawBall();
    // cups
    drawCups();
    // hint
    drawHint();
    if (S.phase === 'finale') F.Finale.draw(ctx, DPR);
    if (DEBUG) drawDebug();
  }

  function drawShimmer() {
    const a = U.sstep(0.6, 1.2, S.temp) * 0.18 * U.sstep(0.2, 0.5, S.frameZ);
    if (a <= 0.003) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineWidth = Math.max(1, camM.s * 0.012);
    for (let k = 0; k < 9; k++) {
      const x = -0.85 + k * 0.21;
      const ph = S.time * 1.3 + k * 0.7;
      const rise = (ph % 1);
      ctx.strokeStyle = 'rgba(255,240,220,' + (a * Math.sin(rise * Math.PI)).toFixed(3) + ')';
      ctx.beginPath();
      for (let q = 0; q <= 10; q++) {
        const z = S.frameZ - 0.05 + rise * 0.3 + q * 0.025;
        const p = camM.p(x + Math.sin(q * 0.9 + S.time * 4 + k) * 0.025, 0.1 * Math.sin(k), z);
        if (q === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawStack() {
    const rem = remainingColors();
    const n = rem.length;
    const pickPulse = S.phase === 'pick' && S.idle > HINT_DELAY ? 0.012 * (0.5 + 0.5 * Math.sin(S.time * 5)) : 0;
    const wob = S.stackWob > 0 ? Math.sin(S.stackWob * 18) * 0.01 * S.stackWob : 0;
    for (let k = 0; k < n; k++) {
      const pts = stackSheetPts(k, n, pickPulse + wob * (k % 2 ? 1 : -1));
      D.plasticQuad(ctx, camS, pts, F.COLORS[rem[k]], 1);
    }
  }
  function drawFlyingSheet() {
    const f = S.flying;
    const t = U.clamp(f.t / f.dur, 0, 1);
    const e = U.easeInOut(t);
    const to = [[-1.02, -0.62], [1.02, -0.62], [1.02, 0.62], [-1.02, 0.62]].map((p) => camM.p(p[0], p[1], S.frameZ + 0.01 * S.layers.length));
    const arc = Math.sin(t * Math.PI) * camM.s * 0.35;
    const pts = f.from.map((p, i) => [p[0] + (to[i][0] - p[0]) * e, p[1] + (to[i][1] - p[1]) * e - arc]);
    const T = f.color.target;
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.closePath();
    ctx.fillStyle = D.css([T[0] * 255, T[1] * 255, T[2] * 255], 0.97);
    ctx.fill();
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createLinearGradient(pts[0][0], pts[0][1], pts[2][0], pts[2][1]);
    const sh = 0.3 + 0.4 * t;
    g.addColorStop(Math.max(0, sh - 0.1), 'rgba(255,255,255,0.03)');
    g.addColorStop(sh, 'rgba(255,255,255,0.3)');
    g.addColorStop(Math.min(1, sh + 0.1), 'rgba(255,255,255,0.03)');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = f.color.edge;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }
  function drawBall() {
    const b = S.ball;
    const u = U.clamp(b.t / 0.9, 0, 1);
    const to = camS.p(BIN.x, BIN.y, 0.45);
    const x = b.from[0] + (to[0] - b.from[0]) * u;
    const y = b.from[1] + (to[1] - b.from[1]) * u - Math.sin(u * Math.PI) * camM.s * 0.6;
    const r = b.r * (1 - 0.5 * u);
    D.crumpled(ctx, x, y, r, b.color, 3 + Math.floor(u * 3));
  }
  function drawMoldFx() {
    const fx = S.moldFx;
    const m = F.MOLDS[fx.slot];
    const u = fx.t / 0.85;
    const c = camM.p(m.cx, m.cy, 0.12);
    const R0 = camM.s * 0.34;
    ctx.save();
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * Math.PI * 2 + fx.slot;
      const grow = U.sstep(0, 0.3, u);
      const fade = 1 - U.sstep(0.35, 1, u);
      const rr = R0 * (0.35 + 0.35 * grow + 0.25 * u);
      const x = c[0] + Math.cos(a) * rr * 0.7, y = c[1] + Math.sin(a) * rr * 0.45;
      const g = ctx.createRadialGradient(x, y, 1, x, y, R0 * 0.45);
      g.addColorStop(0, 'rgba(250,240,220,' + (0.95 * fade).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(250,240,220,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, R0 * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }
    const fade = 1 - U.sstep(0.3, 0.9, u);
    const g = ctx.createRadialGradient(c[0], c[1], 1, c[0], c[1], R0);
    g.addColorStop(0, 'rgba(255,250,235,' + (0.9 * fade).toFixed(3) + ')');
    g.addColorStop(1, 'rgba(255,250,235,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(c[0], c[1], R0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawCups() {
    const k0 = 1 / DPR;
    const kShelf = camH.s / camM.s / DPR;
    for (const c of S.cups) {
      if (c.t < 0) continue;
      if (c.state === 'shelf') {
        const p = cupScreen(c);
        const w = c.wob;
        const sq = 1 + Math.sin(c.t * 18) * 0.08 * w;
        drawCupShadow(c, p, kShelf);
        R.drawSprite(ctx, c.spr.cup, p[0], p[1], kShelf / sq, kShelf * sq);
        if (c.tier === 3) {
          // great ones twinkle now and then
          const ph = (c.t * 0.45 + c.slot * 0.37) % 1;
          if (ph < 0.25) D.sparkle(ctx, p[0] + camH.s * 0.22, p[1] - camH.s * 0.32, camH.s * 0.09 * Math.sin((ph / 0.25) * Math.PI), 0.9, c.t);
        }
        continue;
      }
      // flight: lift -> flip -> arc to shelf
      const T = c.t;
      const start = camM.p(c.from.x, c.from.y, c.from.z);
      if (T < 0.55) {
        const u = T / 0.55;
        const lift = U.easeOut(u) * camM.s * 0.35;
        const flip = Math.cos(u * Math.PI); // 1 -> -1
        const spr = flip > 0 ? c.spr.bump : c.spr.cup;
        const ky = Math.max(0.3, Math.abs(flip));
        R.drawSprite(ctx, spr, start[0], start[1] - lift, k0 * (1 + 0.06 * (1 - Math.abs(flip))), k0 * ky);
      } else {
        const u = U.clamp((T - 0.55) / 1.0, 0, 1);
        const e = U.easeInOut(u);
        const end = cupScreen(c);
        const sx = start[0], sy = start[1] - camM.s * 0.35;
        const cx = (sx + end[0]) / 2, cy = Math.min(sy, end[1]) - camM.s * 0.6;
        const x = (1 - e) * (1 - e) * sx + 2 * (1 - e) * e * cx + e * e * end[0];
        const y = (1 - e) * (1 - e) * sy + 2 * (1 - e) * e * cy + e * e * end[1];
        const k = k0 + (kShelf - k0) * e;
        R.drawSprite(ctx, c.spr.cup, x, y, k, k);
      }
    }
  }
  function drawCupShadow(c, p) {
    const col = c.color.target;
    const r = camH.s * 0.36;
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.translate(p[0] + r * 0.25, p[1] - r * 0.05);
    ctx.scale(1, camH.sp * 0.9);
    const g = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 1.05);
    g.addColorStop(0, D.css([col[0] * 200 + 40, col[1] * 200 + 40, col[2] * 200 + 40], 1, 0.9));
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawParticles() {
    for (const p of S.particles) {
      if (p.t < 0) continue;
      const u = p.t / p.life;
      if (p.kind === 'spark') {
        const q = camM.p(p.x, p.y, p.abs ? p.z : p.z + S.frameZ);
        D.sparkle(ctx, q[0], q[1], camM.s * (p.gold ? 0.05 : 0.07) * Math.sin(u * Math.PI), 0.9 * Math.sin(u * Math.PI), p.rot + u);
      } else if (p.kind === 'air') {
        const k = U.easeIn(u);
        const x = p.x * (1 - 0.25 * k), y = p.y * (1 - 0.25 * k), z = p.z * (1 - k);
        const a = camM.p(x, y, z), b = camM.p(p.x * (1 - 0.25 * k * 0.6), p.y * (1 - 0.25 * k * 0.6), p.z * (1 - k * 0.6) + 0.06);
        ctx.strokeStyle = 'rgba(255,255,255,' + (0.6 * Math.sin(u * Math.PI)).toFixed(3) + ')';
        ctx.lineWidth = Math.max(1.5, camM.s * 0.012);
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      } else if (p.kind === 'puff') {
        const q = camM.p(p.x * (1 + u * 0.08), p.y * (1 + u * 0.08), p.z + u * 0.05);
        const r = camM.s * 0.06 * p.s * (0.5 + u);
        ctx.fillStyle = 'rgba(255,255,255,' + (0.35 * (1 - u)).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(q[0], q[1], r, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'smoke' || p.kind === 'steam') {
        // soft, light puffs drifting up (never dark)
        const steam = p.kind === 'steam';
        const q = camM.p(p.x + p.dx * u, p.y - (steam ? 0 : 0.1 * u), p.z + (steam ? 0.35 : 0.5) * u);
        const r = camM.s * (steam ? 0.05 : 0.07) * p.s * (0.6 + 1.4 * u);
        const a = (steam ? 0.32 : 0.5) * Math.sin(Math.min(1, u * 1.4) * Math.PI) * (1 - u * 0.3);
        const g = ctx.createRadialGradient(q[0], q[1], r * 0.1, q[0], q[1], r);
        const c = steam ? '255,255,255' : '236,234,232';
        g.addColorStop(0, 'rgba(' + c + ',' + a.toFixed(3) + ')');
        g.addColorStop(1, 'rgba(' + c + ',0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(q[0], q[1], r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawHint() {
    const h0 = hintTarget();
    if (!h0) return;
    const delay = hintDelay();
    if (S.idle < delay || S.drag) return;
    const h = h0;
    const a = U.clamp((S.idle - delay) / 0.4, 0, 1);
    const size = Math.max(54, Math.min(Wc, Hc) * 0.085);
    ctx.save();
    ctx.globalAlpha = a;
    if (h.kind === 'tap') {
      const cyc = (S.idle * 1.1) % 1;
      const press = cyc < 0.25 ? cyc / 0.25 : cyc < 0.45 ? 1 - (cyc - 0.25) / 0.2 : 0;
      if (cyc > 0.2 && cyc < 0.8) D.drawRipple(ctx, h.x, h.y, size * 0.25 + (cyc - 0.2) * size * 0.9, 0.8 * (1 - (cyc - 0.2) / 0.6));
      D.drawHand(ctx, h.x + size * 0.05, h.y + size * 0.05, size, press, -0.35);
    } else if (h.kind === 'down') {
      const cyc = (S.idle * 0.7) % 1;
      const dy = U.easeInOut(U.clamp(cyc / 0.7, 0, 1)) * size * 1.1;
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = size * 0.09;
      ctx.lineCap = 'round';
      ctx.setLineDash([size * 0.02, size * 0.16]);
      ctx.beginPath();
      ctx.moveTo(h.x, h.y);
      ctx.lineTo(h.x, h.y + dy);
      ctx.stroke();
      ctx.setLineDash([]);
      D.drawHand(ctx, h.x + size * 0.05, h.y + dy + size * 0.05, size, cyc < 0.1 ? cyc * 10 : 1, -0.35);
    }
    ctx.restore();
  }

  function drawDebug() {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(4, 4, 420, 70);
    ctx.fillStyle = '#fff';
    ctx.font = '12px monospace';
    ctx.fillText(S.phase + ' pt=' + S.pt.toFixed(2) + ' round=' + S.round + ' idle=' + S.idle.toFixed(1) + ' eng=' + S.engaged, 10, 20);
    ctx.fillText('temp ' + S.temp.toFixed(2) + ' max ' + S.tempMax.toFixed(2) + ' vac ' + S.vac.toFixed(2) + ' p ' + S.formP.toFixed(2) + ' tier ' + S.tier + ' strain ' + S.strain.toFixed(1), 10, 36);
    ctx.fillText('sheet ' + perf.sheetMs.toFixed(1) + 'ms frame ' + perf.frameMs.toFixed(1) + 'ms RS=' + RS + ' W=' + (W ? W.BW + 'x' + W.BH : ''), 10, 52);
    ctx.fillText('build ' + JSON.stringify(perf.build) + ' ' + JSON.stringify(perf.platen), 10, 68);
  }

  // ------------------------------------------------------------------ main loop
  let last = 0;
  function frame(ts) {
    requestAnimationFrame(frame);
    if (!last) last = ts;
    let dt = (ts - last) / 1000;
    last = ts;
    if (dt > 0.1) dt = 0.1;
    dt *= FAST;
    const t0 = performance.now();
    update(dt);
    draw();
    S.dirty = false;
    perf.frameMs = perf.frameMs * 0.9 + (performance.now() - t0) * 0.1;
  }

  // test hooks (used by headless checks)
  F.test = {
    go,
    update,
    draw,
    pick: (i) => pickSheet(i === undefined ? -1 : i),
    down: onDown,
    move: onMove,
    up: onUp,
    perf: () => perf,
    step: (sec, fps) => { fps = fps || 60; for (let i = 0; i < sec * fps; i++) update(1 / fps); draw(); S.dirty = false; },
    cams: { camM, camS, camH },
    sheet: () => sheet,
    hint: hintTarget,
    W: () => W,
    pts: {
      button: () => camM.p(G.buttonX, G.baseY0 - 0.07, G.panelZ),
      lid: () => camM.p(...D.lidPt(0, G.lidLen * 0.6, G.lidT1, lidAngle())),
      handle: () => camM.p(-G.handleX, G.frameY0 - 0.14, S.frameZ),
      sheet: () => camM.p(-0.1, -0.25, S.frameZ),
      mold: (i) => { const m = F.MOLDS[i]; return camM.p(m.cx, m.cy, m.h * 0.5); },
      prod: (i) => { const m = F.MOLDS[i]; return camM.p(m.cx, m.cy, S.frameZ + m.h * 0.85); },
      vent: () => camM.p(-0.22, G.baseY0, -0.22),
      knob: () => knobScreen(),
      stack: (k) => { const rem = remainingColors(); const n = rem.length; const pts = stackSheetPts(k === undefined ? Math.floor(n / 2) : k, n); return camS.p((pts[2][0] + pts[0][0]) / 2, (pts[2][1] + pts[0][1]) / 2, 0); },
    },
  };

  layout();
  go('pick');
  if (!QS.has('manual')) requestAnimationFrame(frame);
})();
