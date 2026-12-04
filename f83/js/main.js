/* f83 ロータリー切削 — simulation, camera direction, log/sheet rendering, input, main loop */
(function () {
  'use strict';
  const F = window.F83;
  const TAU = F.TAU, AY = F.AY, LZ = F.LZ, NR = F.NR;
  const qs = new URLSearchParams(location.search);

  const canvas = document.getElementById('c');
  const ctx = canvas.getContext('2d', { alpha: false });
  const cam = new F.Camera();
  const snd = new F.Sound();

  // ---------------------------------------------------------------- constants
  const FEED_PEEL = 0.0062;   // radial feed per revolution while peeling (visually exaggerated veneer)
  const FEEDS = [0.0039, FEED_PEEL, 0.0105]; // thin / normal / thick
  const FEED_ROUND = 0.0095;  // feed per revolution while rounding up
  const V0 = 1.0;             // peripheral speed m/s
  const OMEGA_MAX = 15;
  const R_CORE = 0.036;
  const RB = 0.085, RB_SP = 0.1; // backup rolls radius / half spacing
  const RP = 0.04, RP_Y = 0.055; // pressure roll radius / height above knife edge
  const KANG = (-35 * Math.PI) / 180, KDX = Math.cos(KANG), KDY = Math.sin(KANG);
  const L1 = 0.13;            // straight veneer channel length after the knife
  const PX = F.SHEET_PX, TILE = F.SHEET_TILE, TEXH = F.SHEET_H;
  const DECK = { x0: -5.4, y0: 0.98, x1: -2.6, y1: 0.86 };

  // ---------------------------------------------------------------- state
  const S = {
    t: 0, phase: 'idle', pt: 0, cycle: 0,
    log: null, face: null, sheet: null,
    next: null,
    Rcur: new Float32Array(NR),
    theta: 0, omega: 0, rk: 0.5, rB: 0.5, rP: 0.5,
    rollRot: 0, pRollRot: 0,
    boost: 0, hold: false, idleAuto: 5.5,
    cutLen: 0, pLead: 0, pTail: 0, sheetOn: false, vSheet: 0, vLast: V0,
    beltPos: 0, beltV: 0,
    chips: [], steam: [], ripples: [], taps: [],
    run: null, lastChipSnd: 0,
    core: { y: 0, vy: 0, x: 0, vx: 0, rot: 0, st: 0 },
    load: 0, // next-log load progress 0..1 (reload)
    cue: 0,
    camEvents: {},
    light: 1, shafts: 0,
    startedAt: -1, peelAt: -1, finishAt: -1,
    // ---- play state (operator console, failures, mischief) ----
    ctl: { spdT: 1, spd: 1, thick: 1, dir: 1, rabbit: 0, turtle: 0, lastSpd: -9 },
    halt: 0,                 // 0 running, 1 stopped with the red button, 2 broken (stalled)
    brk: null,               // breakdown: fallen pressure roll etc.
    knife: { sharp: 1, hone: -1, honeN: 0 },
    stress: 0, strain: 0,    // sheet tear stress (thin) / motor strain (thick)
    rough: 0,
    pieces: [], att: null, bunch: null,
    R: null, res: null, fx: [], choices: [], pick: 0,
    lastTouch: -99, shake: 0, coughT: -9, squeakA: 0, revHint: 0,
    knotScr: [], hit: { log: null, knife: null, roll: null, deck: [], sheet: [], bunch: null, motor: null }
  };
  window.__f83 = { S, perf: { frame: 0, avg: 16, draw: 0, q: 1 } };

  let seedBase = qs.has('seed') ? parseInt(qs.get('seed'), 10) : (Date.now() & 0xffff);

  function newLogPack(idx) {
    const sp = F.SPECIES[idx % F.SPECIES.length];
    const L = F.makeLog(seedBase * 31 + idx * 977 + 5, sp);
    const face = F.faceTexture(L, 512);
    return { L, face };
  }

  function installLog(pack) {
    S.log = pack.L; S.face = pack.face;
    if (!S.face.done) S.face.step(1e9);
    for (let i = 0; i < NR; i++) S.Rcur[i] = S.log.Rorig[i] + 0.03;
    S.sheet = F.makeSheet(S.log);
    S.theta = 0; S.omega = 0;
    S.rk = S.log.maxR + 0.1; S.rB = S.log.maxR + 0.012; S.rP = S.log.maxR + 0.1;
    S.cutLen = 0; S.pLead = 0; S.pTail = 0; S.sheetOn = false; S.vSheet = 0;
    S.run = null;
    S.core = { y: 0, vy: 0, x: 0, vx: 0, rot: 0, st: 0 };
    S.open = 0;
    S.peelAt = -1; S.finishAt = -1;
    S.camEvents = {};
    S.pieces = []; S.att = null; S.bunch = null; S.stress = 0; S.strain = 0; S.rough = 0;
    S.halt = 0; S.brk = null;
    S.R = { item: S.log.kind, len: 0, rough: 0, sweet: 0, tears: 0, thickCh: 0, pops: 0, rewind: 0, breaks: 0, fixed: 0, stops: 0, revSpin: 0 };
    S.res = null;
  }

  // ---------------------------------------------------------------- items waiting on the deck
  function makePack(sp, idx) {
    const L = F.makeLog(seedBase * 31 + idx * 977 + 5, sp);
    return { L, face: F.faceTexture(L, 512) };
  }
  let packIdx = 10;
  function deckSlotX(k, R) { return DECK.x1 - 0.38 - k * 0.86 + (0.33 - R) * 0.5; }
  function addChoice(kindHint) {
    // keep one "funny" item (daikon / cake) on the deck, the rest are real logs of different species
    const have = S.choices.map((c) => c.pack.L.sp.key);
    let sp;
    const hasSpecial = S.choices.some((c) => c.pack.L.kind !== 'wood');
    if (!hasSpecial && kindHint !== 'wood') sp = (S.specialFlip = !S.specialFlip) ? F.SPECIAL.daikon : F.SPECIAL.cake;
    else {
      const cand = F.SPECIES.filter((q) => have.indexOf(q.key) < 0);
      sp = cand.length ? cand[(packIdx * 7) % cand.length] : F.SPECIES[packIdx % 3];
    }
    const pack = makePack(sp, packIdx++);
    const k = S.choices.length;
    const x = deckSlotX(k + 0.6, pack.L.R0);
    S.choices.push({ pack, x, rot: 0, vx: 0 });
  }
  function choicePos(c) { return [c.x, deckY(c.x) + c.pack.L.R0 + 0.035, c.rot]; }

  // ---------------------------------------------------------------- sizing
  let W = 0, H = 0, scale = 1, maxScale = 2;
  function resize() {
    const dpr = window.devicePixelRatio || 1;
    const cw = window.innerWidth, ch = window.innerHeight;
    maxScale = Math.min(dpr, 2);
    let sc = Math.min(maxScale, scaleCap);
    // cap backing store size for iPad-class GPUs
    const maxPx = 2.9e6;
    if (cw * ch * sc * sc > maxPx) sc = Math.sqrt(maxPx / (cw * ch));
    scale = sc;
    W = Math.round(cw * sc); H = Math.round(ch * sc);
    canvas.width = W; canvas.height = H;
    window.__f83.perf.q = sc;
    if (F.HUD && F.HUD.relayout) F.HUD.relayout(W, H, sc);
  }
  let scaleCap = qs.has('scale') ? parseFloat(qs.get('scale')) : 2;
  window.addEventListener('resize', resize);

  // ---------------------------------------------------------------- camera director
  const camCur = { tx: 0.1, ty: 1, tz: 0.6, az: 0.5, el: 0.27, d: 3.3, fs: 1 };
  let camFrom = null, camTo = null, camT0 = 0, camDur = 1;
  const KEYS = ['tx', 'ty', 'tz', 'az', 'el', 'd', 'fs'];
  const SHOTS = {
    A: () => ({ tx: 0.38, ty: 0.93, tz: 0.45, az: 0.30, el: 0.21, d: 3.05, fs: 1 }),
    B: () => ({ tx: 0.42, ty: 0.9, tz: 0.4, az: -0.42, el: 0.26, d: 2.5, fs: 1 }),
    follow: () => {
      const x = leadX();
      return { tx: F.clamp(x - 0.6, 1.2, 60), ty: 0.82, tz: 0.6, az: 0.86, el: 0.30, d: 3.6, fs: 1 };
    },
    C: () => ({ tx: 2.4, ty: 0.92, tz: 0.6, az: 0.74, el: 0.40, d: 6.2, fs: 1 }),
    A2: () => ({ tx: 0.22, ty: 0.98, tz: 0.6, az: 0.44, el: 0.22, d: 2.75, fs: 1 }),
    D: () => ({ tx: 2.2, ty: 0.85, tz: 0.6, az: 1.0, el: 0.32, d: 4.5, fs: 1 }),
    D1: () => ({ tx: 0.05, ty: 0.62, tz: 0.45, az: 0.12, el: 0.42, d: 2.3, fs: 1 }),
    Load: () => ({ tx: -3.1, ty: 1.0, tz: 0.6, az: 0.25, el: 0.3, d: 5.6, fs: 1 }),
    P: () => ({ tx: 0.42, ty: 0.9, tz: 0.5, az: -0.3, el: 0.36, d: 2.9, fs: 1 }),
    Fix: () => ({ tx: 0.7, ty: 0.95, tz: 0.5, az: -0.5, el: 0.30, d: 3.2, fs: 1 })
  };
  function camGo(name, dur) {
    camFrom = Object.assign({}, camCur);
    camTo = SHOTS[name];
    camT0 = S.t; camDur = dur;
    S.camShot = name;
  }
  const camOverride = qs.has('cam') ? qs.get('cam').split(',').map(Number) : null;
  function camUpdate() {
    if (camOverride) { const o = camOverride; Object.assign(camCur, { tx: o[0], ty: o[1], tz: o[2], az: o[3], el: o[4], d: o[5], fs: o[6] || 1 }); camTo = null; }
    if (camTo) {
      const k = camDur > 0 ? F.smoother((S.t - camT0) / camDur) : 1;
      const to = camTo();
      for (const key of KEYS) camCur[key] = camFrom[key] + (to[key] - camFrom[key]) * k;
    }
    const sway = 1, shk = S.shake;
    const az = camCur.az + 0.007 * Math.sin(S.t * 0.21) * sway + (shk > 0 ? 0.004 * shk * Math.sin(S.t * 53) : 0);
    const el = camCur.el + 0.004 * Math.sin(S.t * 0.17 + 1.3) * sway + (shk > 0 ? 0.003 * shk * Math.sin(S.t * 61 + 1) : 0);
    const ce = Math.cos(el);
    const px = camCur.tx - Math.sin(az) * ce * camCur.d;
    const py = camCur.ty + Math.sin(el) * camCur.d;
    const pz = camCur.tz - Math.cos(az) * ce * camCur.d;
    cam.lookAt(px, py, pz, camCur.tx, camCur.ty + 0.004 * Math.sin(S.t * 0.5), camCur.tz, 0);
    const hudH = F.HUD ? F.HUD.h : 0;
    cam.f = camCur.fs * Math.min((H - hudH) * 1.18, W * 0.8);
    cam.cx = W / 2; cam.cy = (H - hudH) / 2;
    cam.hazeDist = 55;
  }

  // ---------------------------------------------------------------- veneer path
  const PN = 48;
  const path = { x: new Float64Array(PN), y: new Float64Array(PN), s: new Float64Array(PN), n: 0, pF: 0, Fx: 0, Fy: 0 };
  function buildPath(rk) {
    const Kx = rk, Ky = AY;
    const Ex = Kx + KDX * L1, Ey = Ky + KDY * L1;
    const Fx = F.XC0 + 0.03, Fy = F.YC + 0.004;
    const dist = Math.hypot(Fx - Ex, Fy - Ey);
    const c1x = Ex + KDX * dist * 0.36, c1y = Ey + KDY * dist * 0.36;
    const c2x = Fx - dist * 0.46, c2y = Fy;
    let n = 0;
    const NCH = 5;
    for (let i = 0; i < NCH; i++) { const t = i / NCH; path.x[n] = Kx + KDX * L1 * t; path.y[n] = Ky + KDY * L1 * t; n++; }
    const NB = PN - NCH;
    for (let i = 0; i < NB; i++) {
      const t = i / (NB - 1), u = 1 - t;
      path.x[n] = u * u * u * Ex + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * Fx;
      path.y[n] = u * u * u * Ey + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * Fy;
      n++;
    }
    path.n = n;
    path.s[0] = 0;
    for (let i = 1; i < n; i++) path.s[i] = path.s[i - 1] + Math.hypot(path.x[i] - path.x[i - 1], path.y[i] - path.y[i - 1]);
    path.pF = path.s[n - 1]; path.Fx = Fx; path.Fy = Fy;
  }
  const PP = { x: 0, y: 0, tx: 1, ty: 0 };
  function pathAt(p) {
    if (p >= path.pF) { PP.x = path.Fx + (p - path.pF); PP.y = path.Fy; PP.tx = 1; PP.ty = 0; return PP; }
    if (p <= 0) { PP.x = path.x[0]; PP.y = path.y[0]; PP.tx = KDX; PP.ty = KDY; return PP; }
    let lo = 0, hi = path.n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (path.s[mid] <= p) lo = mid; else hi = mid; }
    const t = (p - path.s[lo]) / (path.s[hi] - path.s[lo]);
    PP.x = path.x[lo] + (path.x[hi] - path.x[lo]) * t;
    PP.y = path.y[lo] + (path.y[hi] - path.y[lo]) * t;
    const dx = path.x[hi] - path.x[lo], dy = path.y[hi] - path.y[lo], l = Math.hypot(dx, dy) || 1;
    PP.tx = dx / l; PP.ty = dy / l;
    return PP;
  }
  function pMax() { return path.pF + (F.XC1 - path.Fx); }
  function frontLead() { let m = -1; for (const pc of S.pieces) if (pc.pLead > m) m = pc.pLead; return m; }
  function leadX() { const p = frontLead(); return p >= 0 ? pathAt(Math.min(p, pMax())).x : 0.5; }
  function pieceTail(pc) { return pc.pLead - (pc.m1 - pc.m0); }

  // ---------------------------------------------------------------- phases
  function setPhase(p) {
    S.phase = p; S.pt = 0;
    if (p === 'engage') { snd.clunk(); S.startedAt = S.t; }
    if (p === 'spin') S.spinT = 0;
    if (p === 'peel') {
      S.sheetOn = true; S.peelAt = S.t; S.pLead = 0; S.pTail = 0; S.cutLen = 0;
      S.sheet.starts = [0]; S.pieces = []; S.att = null; S.bunch = null;
      startPiece();
      S.camEvents.lastCut = S.t;
      camGo('P', 5.5);
      for (let i = 0; i < 8; i++) puffSteam(S.rk + 0.1, AY - 0.05, Math.random() * LZ, 1.2);
    }
    if (p === 'finish') {
      S.finishAt = S.t; S.vLast = Math.max(0.3, S.vSheet); camGo('A2', 3.5);
      if (S.bunch) dropBunch();
      S.lastPiece = S.att; S.att = null;
      S.halt = 0; S.brk = null; S.stress = 0; S.strain = 0;
    }
    if (p === 'rest') { camGo('D1', 4); finishRun(); }
    if (p === 'reload') { camGo('Load', 4.5); }
  }

  function effR(i) { const r = S.Rcur[i], o = S.log.Rorig[i]; return r < o ? r : o; }
  function radiusAtWorldAngle(a) { // current log outline radius at world angle a
    let f = ((a - S.theta) / TAU) * NR; f -= Math.floor(f / NR) * NR;
    const i = f | 0, j = (i + 1) % NR, t = f - i;
    return effR(i) * (1 - t) + effR(j) * t;
  }
  function maxRadiusNear(a, w) {
    let m = 0;
    for (let k = -3; k <= 3; k++) { const r = radiusAtWorldAngle(a + (k / 3) * w); if (r > m) m = r; }
    return m;
  }

  // rotate log by omega*dt (clockwise), feed the knife and cut
  function rotateAndCut(dt, feed, peel) {
    const dth = S.omega * dt;
    if (dth < 0) { rewind(-dth, dt, peel); return; }
    if (dth === 0) { if (peel) S.vSheet = 0; return; }
    const L = S.log;
    const phi0 = -S.theta, phi1 = phi0 + dth;
    S.theta -= dth;
    const rk0 = S.rk;
    const rk1 = Math.max(R_CORE, rk0 - (feed * dth) / TAU);
    S.rk = rk1;
    const i0 = Math.ceil((phi0 / TAU) * NR), i1 = Math.floor((phi1 / TAU) * NR);
    for (let i = i0; i <= i1; i++) {
      const idx = ((i % NR) + NR) % NR;
      const f = ((i / NR) * TAU - phi0) / dth;
      const r = rk0 + (rk1 - rk0) * f;
      const Re = Math.min(S.Rcur[idx], L.Rorig[idx]);
      const d = Re - r;
      if (d > 0) {
        S.Rcur[idx] = r;
        if (!peel) {
          if (!S.run) S.run = { n: 0, dsum: 0, bark: 0, max: 5 + ((Math.random() * 14) | 0) };
          const run = S.run;
          run.n++; run.dsum += d;
          if (d > L.bark[idx] * 0.5) run.bark++;
          if (run.n >= run.max) emitChip();
        }
      } else if (S.run) emitChip();
    }
    if (peel) {
      const ds = ((rk0 + rk1) / 2) * dth;
      const cur = S.sheet.cur;
      cur.rough = S.rough; cur.thick = S.ctl.thick;
      if (!S.att && !S.bunch) startPiece();
      F.sheetAppend(S.sheet, S.cutLen, S.cutLen + ds, rk0, rk1, phi0, phi1);
      S.cutLen += ds;
      if (S.att) { S.att.pLead += ds; S.att.m1 = S.cutLen; }
      else if (S.bunch) S.bunch.amt += ds;
      S.vSheet = ds / dt;
      const R = S.R;
      R.len += ds;
      if (S.rough > 0.35) R.rough += ds;
      if (S.ctl.spd >= 1.18 && S.ctl.spd <= 1.9) R.sweet += ds;
    }
  }

  // reverse rotation: the knife cannot bite. While peeling, the attached veneer is wound back onto the log.
  function rewind(dth, dt, peel) {
    S.theta += dth;
    const phi1 = -S.theta, phi0 = phi1 + dth;
    S.squeakA += dth;
    if (S.squeakA > Math.PI * 0.9) { S.squeakA = 0; snd.squeak(); }
    if (!peel || !S.att) { if (peel) S.vSheet = 0; S.R.revSpin += dt; return; }
    const want = S.rk * dth;
    const room = S.cutLen - S.att.m0;
    const d = Math.min(want, room);
    S.cutLen -= d; S.att.pLead -= d; S.att.m1 = S.cutLen;
    S.R.rewind += d; S.R.len = Math.max(0, S.R.len - d);
    const sh = S.sheet;
    const ci = Math.min(sh.cols - 1, Math.floor(S.cutLen * PX));
    if (ci >= 0) S.rk = Math.max(S.rk, sh.r[ci]);
    F.sheetRewind(sh, S.cutLen);
    // the wound-back veneer makes the log fat again
    const i0 = Math.ceil((phi1 / TAU) * NR), i1 = Math.floor((phi0 / TAU) * NR);
    for (let i = i0; i <= i1; i++) {
      const idx = ((i % NR) + NR) % NR;
      S.Rcur[idx] = Math.min(S.log.Rorig[idx], Math.max(S.Rcur[idx], S.rk));
    }
    S.vSheet = -d / dt;
    if (d < want - 1e-9 || S.att.m1 - S.att.m0 < 0.003) { removePiece(S.att); S.att = null; }
  }

  // ---------------------------------------------------------------- sheet pieces
  function startPiece() {
    const pc = { m0: S.cutLen, m1: S.cutLen, pLead: 0 };
    S.pieces.push(pc); S.att = pc;
    const st = S.sheet.starts;
    if (st[st.length - 1] < S.cutLen - 1e-4) st.push(S.cutLen);
    S.sheetOn = true;
  }
  function removePiece(pc) { const i = S.pieces.indexOf(pc); if (i >= 0) S.pieces.splice(i, 1); S.sheetOn = S.pieces.length > 0; }

  // thin veneer cut too fast (or through a knot / bark) tears across
  function tear() {
    if (!S.att) return;
    const m = S.cutLen;
    F.sheetTearEnd(S.sheet, m);
    S.att.m1 = m; S.att = null;
    S.bunch = { t: 0, amt: 0, drop: 0 };
    S.R.tears++;
    S.stress = 0;
    snd.rip();
    for (let i = 0; i < 5; i++) spawnScrap(0.05 + Math.random() * 0.06);
  }
  function rethread() {
    if (!S.bunch) return;
    if (S.bunch.amt - S.bunch.drop > 0.05) spawnScrap(0.12);
    S.bunch = null;
    startPiece();
    snd.swish();
  }
  function dropBunch() {
    if (!S.bunch) return;
    spawnScrap(0.14); spawnScrap(0.1);
    S.bunch = null;
  }
  function spawnScrap(len) {
    const L = S.log, sp = L.sp;
    const u = F.clamp(Math.floor(S.cutLen * PX) - 1, 0, S.sheet.maxCols - 1);
    const col = [S.sheet.avg[u * 3] || sp.sapE[0], S.sheet.avg[u * 3 + 1] || sp.sapE[1], S.sheet.avg[u * 3 + 2] || sp.sapE[2]];
    if (S.chips.length > 130) return;
    S.chips.push({
      x: S.rk + KDX * L1 * 1.2, y: AY + KDY * L1 * 1.2, z: 0.15 + Math.random() * (LZ - 0.3),
      vx: 0.2 + Math.random() * 0.3, vy: -0.1 + Math.random() * 0.4, vz: (Math.random() - 0.5) * 0.3,
      a: Math.random() * TAU, b: Math.random() * 0.6, c: 0,
      wa: (Math.random() - 0.5) * 10, wb: (Math.random() - 0.5) * 6, wc: (Math.random() - 0.5) * 6,
      len, wid: 0.08 + Math.random() * 0.12, thick: 0.003, top: col, bot: F.mix3(col, [255, 250, 240], 0.15),
      curl: 0.8 + Math.random() * 0.8, rest: false, life: 0
    });
  }

  // ---------------------------------------------------------------- operator rules
  function updateControls(dt) {
    const c = S.ctl;
    if (c.rabbit) { c.spdT = Math.min(3, c.spdT + dt * 0.8); c.lastSpd = S.t; }
    if (c.turtle) { c.spdT = Math.max(0.4, c.spdT - dt * 0.8); c.lastSpd = S.t; }
    // left alone, the speed slowly drifts back to normal
    if (!c.rabbit && !c.turtle && S.t - c.lastSpd > 3) c.spdT += (1 - c.spdT) * Math.min(1, dt * 0.1);
    c.spd += (c.spdT - c.spd) * Math.min(1, dt * 2.2);
  }
  function wearKnife(dt, k) {
    const c = S.ctl;
    const w = 0.0026 + Math.max(0, c.spd - 1.6) * 0.024 + (c.thick === 2 ? 0.004 : 0) + S.sheet.knotNow * 0.03;
    S.knife.sharp = Math.max(0, S.knife.sharp - dt * w * k);
  }
  function updateRough(dt) {
    const c = S.ctl;
    let r = F.smooth((c.spd - 1.85) / 0.9) + F.smooth((0.55 - S.knife.sharp) / 0.4) * 0.85 + (c.thick === 2 ? 0.06 : 0);
    if (S.log.kind === 'cake') r *= 0.6;
    S.rough += (F.clamp(r, 0, 1) - S.rough) * Math.min(1, dt * 4);
  }
  function tearCheck(dt) {
    if (!S.att) { S.stress = Math.max(0, S.stress - dt); return; }
    const c = S.ctl, sh = S.sheet;
    let add = 0;
    if (c.thick === 0) add = Math.max(0, c.spd - 1.7) * 1.6 + sh.knotNow * c.spd * 0.6 + sh.barkNow * 1.4 + S.rough * 0.5;
    else if (c.thick === 1) add = Math.max(0, c.spd - 2.45) * 1.0 + sh.knotNow * Math.max(0, c.spd - 2) * 0.6;
    if (S.log.kind === 'daikon') add *= 0.85;
    S.stress = Math.max(0, S.stress + dt * (add - 0.3));
    if (S.stress > 1) tear();
  }
  function strainCheck(dt) {
    const c = S.ctl;
    let add = c.thick === 2 ? Math.max(0, c.spd - 1.9) * 1.1 + (S.knife.sharp < 0.3 ? 0.25 : 0) : Math.max(0, c.spd - 2.6) * 0.7;
    if (S.log.kind === 'cake') add *= 0.7;
    S.strain = Math.max(0, S.strain + dt * (add - 0.35));
    if (S.strain > 0.4) {
      S.shake = Math.max(S.shake, (S.strain - 0.4) * 1.6);
      if (Math.random() < dt * 5 * S.strain) smokeWisp(false);
    }
    if (S.strain > 1) breakdown();
  }
  function stopMark() { if (S.phase === 'peel') { S.sheet.cur.mark = 2; S.sheet.cur.markUntil = S.cutLen + 0.012; } }

  // motor stalls ("ぷすん"): a little smoke, the pressure roll pops off and rolls onto the conveyor
  function breakdown() {
    S.halt = 2; S.strain = 0; S.stress = 0;
    const pr = pressRollPos();
    S.brk = { t: 0, fixed: false, roll: { st: 1, x: pr[0], y: pr[1], vx: 1.15, vy: 1.5, rot: S.pRollRot, k: 0, fx: 0, fy: 0 } };
    S.R.breaks++;
    stopMark();
    snd.stall();
    for (let i = 0; i < 12; i++) smokeWisp(true);
    camGo('Fix', 1.4);
  }
  function fixRoll() {
    const b = S.brk;
    if (!b || b.roll.st === 0 || b.roll.st === 3) return;
    b.roll.st = 3; b.roll.k = 0; b.roll.fx = b.roll.x; b.roll.fy = b.roll.y;
    snd.boing();
  }
  function resume(byHand) {
    if (S.halt === 2) {
      if (!S.brk || !S.brk.fixed) { cough(); return false; }
      S.R.fixed++;
      S.brk = null;
      S.ctl.spdT = Math.min(S.ctl.spdT, 1.2);
    }
    S.halt = 0;
    snd.clunk();
    return true;
  }
  function cough() {
    if (S.t - S.coughT < 0.5) return;
    S.coughT = S.t;
    snd.cough();
    for (let i = 0; i < 5; i++) smokeWisp(true);
    S.shake = 0.6;
  }
  function smokeWisp(big) {
    if (S.fx.length > 160) return;
    S.fx.push({ k: 'smoke', x: -0.5 + Math.random() * 0.5, y: 1.62 + Math.random() * 0.15, z: LZ + 0.05 + Math.random() * 0.2, vx: 0.06 + Math.random() * 0.12, vy: 0.14 + Math.random() * 0.16, vz: -0.12 - Math.random() * 0.12, r: big ? 0.13 : 0.08, life: 0, max: big ? 3.4 : 2.4, a: big ? 0.62 : 0.4 });
  }
  function sparkle(x, y, z, n, col, spread, size) {
    for (let i = 0; i < n && S.fx.length < 220; i++) {
      const a = Math.random() * TAU, sp = spread || 0.6, sz = size || 0.012;
      S.fx.push({ k: 'spark', x, y, z, vx: Math.cos(a) * sp * Math.random(), vy: 0.3 + Math.random() * sp, vz: Math.sin(a) * sp * Math.random(), r: sz + Math.random() * sz, life: 0, max: 0.8 + Math.random() * 0.8, col: col || [255, 226, 120] });
    }
  }
  function hone() {
    const k = S.knife;
    if (k.hone >= 0) { k.honeN++; return; }
    k.hone = 0; k.honeN = 0;
    snd.hone();
  }

  // ---------------------------------------------------------------- the operator's controls
  function setThick(k) {
    const c = S.ctl;
    if (c.thick === k) { snd.click(0.5); return; }
    c.thick = k; snd.lever(k);
    if (S.phase === 'peel' && S.att && !S.halt) { S.R.thickCh++; S.sheet.cur.mark = 1; S.sheet.cur.markUntil = S.cutLen + 0.022; }
  }
  function flipDir() {
    S.ctl.dir = -S.ctl.dir;
    snd.lever(S.ctl.dir > 0 ? 1 : 0);
    S.squeakA = 0;
  }
  function goPress() {
    if (S.phase === 'idle') { if (S.pt > 0.3) setPhase('engage'); return; }
    if (S.halt) { resume(true); return; }
    if (S.phase === 'rest') { if (S.pt < 10) snd.beep(); else if (S.pt < 14) skipRest(); else pickChoice(0); return; }
    if (S.phase === 'spin' || S.phase === 'round' || S.phase === 'peel') { S.ctl.spdT = 1; S.ctl.lastSpd = S.t; snd.beep(); }
  }
  function stopPress() {
    if (S.halt || !(S.phase === 'spin' || S.phase === 'round' || S.phase === 'peel')) { snd.click(0.6); return; }
    S.halt = 1; S.R.stops++;
    stopMark();
    snd.stopHiss();
    for (let i = 0; i < 6; i++) puffSteam(S.rk + 0.05, AY + 0.05, Math.random() * LZ, 1.2);
  }
  function speedPress(d) {
    const c = S.ctl;
    c.spdT = F.clamp(c.spdT + d, 0.4, 3); c.lastSpd = S.t;
    if (d > 0) snd.whoosh(); else snd.slow();
    if (S.phase === 'peel' && d > 0) S.ripples.push({ p0: 0.1, t: 0 });
  }

  // ---------------------------------------------------------------- end of a log: result + celebration
  const ORDER = ['daikon', 'cake', 'patch', 'stripe', 'polka', 'rewind', 'fixed', 'flame', 'birdseye', 'rough', 'great', 'plain'];
  function finishRun() {
    const R = S.R, len = Math.max(1, R.len);
    const rf = R.rough / len, sf = R.sweet / len;
    const grade = rf < 0.06 && R.tears === 0 && sf > 0.5 && R.breaks === 0 ? 2 : rf < 0.3 && R.tears <= 1 ? 1 : 0;
    const kc = S.sheet.knotCols;
    const b = [];
    if (R.item === 'daikon') b.push('daikon');
    if (R.item === 'cake') b.push('cake');
    if (R.tears >= 2) b.push('patch');
    if (R.thickCh >= 3) b.push('stripe');
    if (R.pops >= 2) b.push('polka');
    if (R.rewind > 2) b.push('rewind');
    if (kc[2] > 70) b.push('flame');
    if (kc[0] > 70) b.push('birdseye');
    if (rf > 0.35) b.push('rough');
    if (R.fixed > 0) b.push('fixed');
    if (grade === 2 && R.item === 'wood') b.push('great');
    if (!b.length) b.push('plain');
    b.sort((x, y) => ORDER.indexOf(x) - ORDER.indexOf(y));
    S.res = { badges: b, main: b[0], grade, rf, sf, awarded: false, chimed: false };
    window.__f83.lastResult = S.res;
  }
  function restFx(dt) {
    const res = S.res;
    if (!res) return;
    const pt = S.pt;
    if (pt > 4.2 && !res.chimed) { res.chimed = true; snd.result(res.grade, res.main); if (F.HUD) F.HUD.showResult(res, S.t); }
    if (pt < 4.2 || pt > 12.5) return;
    // effects along the finished sheets on the conveyor
    const pc = S.pieces.length ? S.pieces[(Math.random() * S.pieces.length) | 0] : null;
    if (!pc) return;
    const p = pieceTail(pc) + Math.random() * (pc.m1 - pc.m0);
    if (p < path.pF) return;
    const pp = pathAt(Math.min(p, pMax()));
    const z = Math.random() * LZ;
    const g = res.grade;
    const rate = res.main === 'great' ? 26 : g === 2 ? 16 : g === 1 ? 7 : 3;
    if (Math.random() < dt * rate) sparkle(pp.x, F.YC + 0.03, z, 2, g === 2 ? [255, 222, 110] : [255, 244, 214], 0.3, g === 2 ? 0.035 : 0.022);
    const m = res.main;
    if (m === 'cake' && Math.random() < dt * 40) S.fx.push({ k: 'sugar', x: pp.x + (Math.random() - 0.5), y: 1.9, z, vx: 0, vy: -0.25, vz: 0, r: 0.008, life: 0, max: 4.5, col: [255, 255, 252] });
    if (m === 'daikon' && Math.random() < dt * 18) sparkle(pp.x, F.YC + 0.03, z, 1, [200, 232, 255], 0.5);
    if ((m === 'rough' || g === 0) && Math.random() < dt * 8) S.fx.push({ k: 'dust', x: pp.x, y: F.YC + 0.04, z, vx: 0, vy: 0.12, vz: 0, r: 0.06, life: 0, max: 2, a: 0.35 });
    if (m === 'polka' && Math.random() < dt * 10) sparkle(pp.x, F.YC + 0.02, z, 1, [255, 250, 230], 0.15);
    if (m === 'patch' && Math.random() < dt * 2) { pc.hop = 1; snd.boing(0.4); }
    if ((m === 'stripe' || m === 'flame' || m === 'birdseye') && Math.random() < dt * 14) sparkle(pp.x, F.YC + 0.03, z, 1, [255, 200, 150], 0.4);
    if (m === 'rewind' && Math.random() < dt * 1.2) S.ripples.push({ p0: pieceTail(pc), t: 0 });
  }
  function skipRest() { if (S.phase === 'rest' && S.pt < 14) { S.pt = 14; camGo('Load', 2.5); } }
  function pickChoice(k) {
    if (S.phase !== 'rest' || S.pt < 2.5) return;
    const ch = S.choices[k];
    if (!ch || !ch.pack.face.done) return;
    S.pick = k; S.next = ch.pack;
    snd.click(1);
    setPhase('reload');
  }

  function coreFall(dt) {
    const c = S.core;
    if (c.st !== 1) return;
    c.vy -= 9.8 * dt; c.y += c.vy * dt;
    const floorY = 0.535 + R_CORE - AY;
    if (c.y < floorY) {
      c.y = floorY;
      if (c.vy < -0.5) snd.knock();
      c.vy = -c.vy * 0.28;
      if (Math.abs(c.vy) < 0.25) { c.vy = 0; c.st = 2; }
    }
  }

  function emitChip() {
    const run = S.run; S.run = null;
    if (!run || run.n < 1) return;
    const thick = run.dsum / run.n;
    const len = run.n * (TAU / NR) * S.rk;
    const barkFrac = run.bark / run.n;
    let z = 0.02 + Math.random() * 0.1;
    const big = F.clamp(len * 4 + thick * 30, 0.1, 1);
    while (z < LZ - 0.05) {
      const w = Math.min(LZ - 0.03 - z, 0.07 + Math.random() * 0.26);
      if (S.chips.length < 110 && thick > 0.0012) spawnChip(len, w, thick, barkFrac, z + w / 2);
      z += w + Math.random() * 0.06;
    }
    if (S.t - S.lastChipSnd > 0.05) { snd.chip(big); S.lastChipSnd = S.t; }
  }

  function spawnChip(len, wid, thick, barkFrac, zc) {
    const L = S.log, sp = L.sp;
    const top = barkFrac > 0.35 ? F.mix3(sp.barkO, sp.barkO2, Math.random() * 0.6) : F.mix3(sp.sapE, sp.barkI, Math.random() * 0.4);
    const bot = barkFrac > 0.8 ? sp.barkI : F.mix3(sp.sapE, sp.sapL, Math.random() * 0.5);
    S.chips.push({
      x: S.rk + KDX * L1 * (0.6 + Math.random() * 0.4), y: AY + KDY * L1 * (0.6 + Math.random() * 0.4), z: zc,
      vx: (0.45 + Math.random() * 0.4) * (0.75 + 0.25 * S.ctl.spd), vy: -0.3 + Math.random() * 0.45, vz: (Math.random() - 0.5) * 0.25,
      a: Math.random() * TAU, b: Math.random() * 0.6, c: 0,
      wa: (Math.random() - 0.5) * 18, wb: (Math.random() - 0.5) * 8, wc: (Math.random() - 0.5) * 6,
      len: Math.min(0.16, Math.max(0.025, len)), wid, thick: Math.max(0.003, thick), top, bot,
      curl: 0.2 + Math.random() * 0.5, rest: false, life: 0
    });
  }

  function puffSteam(x, y, z, k) {
    if (S.steam.length > 70) return;
    S.steam.push({ x, y, z, vx: 0.04 + Math.random() * 0.08, vy: 0.12 + Math.random() * 0.18, vz: (Math.random() - 0.5) * 0.05, r: 0.06 + Math.random() * 0.06, a: 0, amax: (0.09 + Math.random() * 0.1) * k, life: 0, max: 2.8 + Math.random() * 2.5 });
  }

  // ---------------------------------------------------------------- update
  function update(dt) {
    S.t += dt; S.pt += dt;
    updateControls(dt);
    const ctl = S.ctl;
    const vT = V0 * ctl.spd;
    const L = S.log;
    const drive = S.halt ? 0 : 1;
    let motor = 0, cut = 0, feedSnd = 0;
    S.shake = Math.max(0, S.shake - dt * 1.5);

    switch (S.phase) {
      case 'idle': {
        S.rk += (L.maxR + 0.1 - S.rk) * Math.min(1, dt * 2);
        S.rB += (L.maxR + 0.004 - S.rB) * Math.min(1, dt * 3);
        if (S.pt > S.idleAuto && S.t - S.lastTouch > 2) setPhase('engage');
        break;
      }
      case 'engage': {
        motor = F.smooth(S.pt / 0.8) * 0.5;
        if (S.pt > 0.9) setPhase('spin');
        break;
      }
      case 'spin': {
        motor = drive;
        const wT = (vT / L.maxR) * ctl.dir * drive;
        S.omega += (wT - S.omega) * Math.min(1, dt * 0.55);
        rotateAndCut(dt, 0, false);
        if (drive && ctl.dir > 0 && S.omega > 0) {
          S.spinT += dt;
          if (S.spinT > 2.6) {
            S.rk = Math.max(L.maxR + 0.001, S.rk - 0.045 * dt);
            feedSnd = 1;
            if (S.rk <= L.maxR + 0.0015 && S.spinT > 5.5) setPhase('round');
          }
        }
        break;
      }
      case 'round': {
        motor = drive; feedSnd = 0.5 * drive;
        const wT = Math.min(vT / S.rk, OMEGA_MAX) * ctl.dir * drive;
        S.omega += (wT - S.omega) * Math.min(1, dt * 1.5);
        if (drive && S.omega > 0) wearKnife(dt, 0.6);
        rotateAndCut(dt, FEED_ROUND, false);
        cut = S.run ? 0.6 : S.omega > 0 ? 0.15 : 0;
        // continuous once the knife is inside the whole outline
        let mn = 9;
        for (let i = 0; i < NR; i++) { const r = effR(i); if (r < mn) mn = r; }
        if (mn >= S.rk - 1e-7 && S.rk <= L.minInner) setPhase('peel');
        break;
      }
      case 'peel': {
        motor = drive; feedSnd = 0.3 * drive;
        const wT = Math.min(vT / S.rk, OMEGA_MAX) * ctl.dir * drive;
        S.omega += (wT - S.omega) * Math.min(1, dt * 1.2);
        updateRough(dt);
        rotateAndCut(dt, FEEDS[ctl.thick], true);
        const fwd = S.omega > 0.05;
        if (fwd && drive) { wearKnife(dt, 1); tearCheck(dt); strainCheck(dt); }
        else { S.stress = Math.max(0, S.stress - dt * 0.6); S.strain = Math.max(0, S.strain - dt * 0.6); }
        cut = fwd ? F.clamp(S.vSheet / 1.4, 0.2, 1) * (1 + S.rough * 0.4) : S.omega < -0.05 ? 0.12 : 0;
        if (fwd && Math.random() < dt * 7) puffSteam(S.rk + 0.05 + Math.random() * 0.25, AY - 0.06 - Math.random() * 0.1, Math.random() * LZ, 0.9);
        if (S.bunch) {
          const bn = S.bunch;
          bn.t += dt;
          if (bn.amt - bn.drop > 0.7) { bn.drop += 0.7; spawnScrap(0.13); snd.land(0.5); }
          if (bn.t > 5 && S.t - S.lastTouch > 1.5 && drive) rethread();
        }
        if (S.rk <= R_CORE + 1e-5) setPhase('finish');
        break;
      }
      case 'finish': {
        motor = Math.max(0, 1 - S.pt / 2.5);
        S.omega *= Math.exp(-dt * 1.1);
        if (Math.abs(S.omega) < 0.04) S.omega = 0;
        S.theta -= S.omega * dt;
        // the last piece rides out onto the conveyor and stops
        const target = path.pF + 0.35;
        let v = 0;
        const lp = S.lastPiece;
        if (lp && S.pieces.indexOf(lp) >= 0) {
          const tail = pieceTail(lp);
          if (tail < target) v = Math.max(0.12, Math.min(S.vLast, (target - tail) * 1.3));
        }
        S.vSheet = v;
        cut = Math.min(0.4, v);
        const c = S.core;
        if (S.omega === 0 && S.pt > 2.2) {
          // lathe opens: knife and rolls back off, the thin core drops onto the bed
          S.open = Math.min(1, S.open + dt / 1.2);
          if (c.st === 0 && S.open > 0.35) { c.st = 1; c.vy = 0; }
        } else S.rk += (R_CORE + 0.03 - S.rk) * Math.min(1, dt * 3);
        coreFall(dt);
        if (c.st === 2 && v === 0) setPhase('rest');
        break;
      }
      case 'rest': {
        S.vSheet = 0;
        if (S.pt > 6 && S.camShot === 'D1') camGo('D', 7);
        if (S.pt > 14 && S.camShot === 'D') camGo('Load', 4);
        restFx(dt);
        if (S.res && !S.res.awarded && S.pt > 9.5) { S.res.awarded = true; if (F.HUD) F.HUD.award(S.res, S.t); snd.ping(); }
        S.cue = S.pt > 15 ? 1 : 0;
        const restLen = qs.has('restlen') ? parseFloat(qs.get('restlen')) : 34;
        if (S.pt > restLen && S.t - S.lastTouch > 4) pickChoice(0);
        break;
      }
      case 'reload': {
        motor = 0.4;
        // conveyor carries the sheets away
        const bv = Math.min(14, S.pt * 4);
        S.vSheet = bv;
        // the core rolls off the bed into the waste bin
        const c = S.core;
        if (c.st === 2 && S.pt > 0.4) c.st = 3;
        if (c.st === 3) {
          c.vx = Math.min(1.3, c.vx + dt * 1.6); c.x += c.vx * dt; c.rot -= (c.vx / R_CORE) * dt;
          if (c.x > F.BIN.x0 + 0.04) { c.st = 4; c.vy = 0; }
        } else if (c.st === 4) {
          c.vy -= 9.8 * dt; c.y += c.vy * dt; c.x += c.vx * 0.5 * dt;
          if (AY + c.y < F.BIN.y1 - 0.05) { c.st = 5; snd.land(1); }
        }
        // the chosen item rolls in
        if (S.pt > 2.4) {
          const prev = S.load;
          S.load = Math.min(1, S.load + dt / 2.6);
          if (prev === 0) snd.rollIn();
        }
        if (S.load > 0.5) S.open = Math.max(0.4, S.open - dt * 0.5);
        if (S.load >= 1 && S.pt > 5.4) {
          const pack = S.next;
          S.cycle++;
          S.next = null;
          S.choices.splice(S.pick, 1);
          installLog(pack);
          S.load = 0;
          S.sheetOn = false;
          S.idleAuto = 1.6;
          snd.clunk();
          setPhase('idle');
          camGo('A', 3.5);
          addChoice();
        }
        break;
      }
    }
    // pre-build the textures of the items waiting on the deck (one at a time)
    for (const ch of S.choices) if (!ch.pack.face.done) { ch.pack.face.step(10); break; }
    // items on the deck roll down to fill the gap
    for (let i = 0; i < S.choices.length; i++) {
      const ch = S.choices[i];
      if (S.phase === 'reload' && i === S.pick) continue;
      const k = S.phase === 'reload' && i > S.pick ? i - 1 : i;
      const tx = deckSlotX(S.phase === 'reload' && S.load > 0.5 ? k : i, ch.pack.L.R0);
      const dx = tx - ch.x;
      if (Math.abs(dx) > 0.002) {
        ch.vx = Math.min(0.9, (ch.vx || 0) + dt * 1.5);
        const st = Math.sign(dx) * Math.min(Math.abs(dx), ch.vx * dt);
        ch.x += st; ch.rot -= st / ch.pack.L.R0;
      } else ch.vx = 0;
    }

    // breakdown: the fallen pressure roll, automatic help when nobody touches
    if (S.brk) {
      const b = S.brk, r = b.roll;
      b.t += dt;
      if (r.st === 1) {
        r.vy -= 9.8 * dt; r.x += r.vx * dt; r.y += r.vy * dt; r.rot += 8 * dt;
        const floorY = r.x > F.XC0 ? F.YC + RP : 0.5 + RP;
        if (r.y < floorY && r.vy < 0) {
          r.y = floorY;
          if (r.vy < -0.6) snd.knock();
          r.vy = -r.vy * 0.3; r.vx *= 0.7;
          if (Math.abs(r.vy) < 0.3) { r.vy = 0; r.st = 2; }
        }
      } else if (r.st === 2) {
        r.vx *= Math.exp(-dt * 1.6); r.x += r.vx * dt; r.rot -= (r.vx / RP) * dt;
      } else if (r.st === 3) {
        r.k = Math.min(1, r.k + dt / 0.7);
        const pr = pressRollPos(), q = F.smooth(r.k);
        r.x = r.fx + (pr[0] - r.fx) * q; r.y = r.fy + (pr[1] - r.fy) * q + Math.sin(q * Math.PI) * 0.35;
        r.rot += 10 * dt;
        if (r.k >= 1) { r.st = 0; b.fixed = true; b.fixT = S.t; snd.click(1); sparkle(pr[0], pr[1], LZ * 0.5, 14, null, 0.8); }
      }
      if (b.t > 14 && S.t - S.lastTouch > 6 && !b.fixed) fixRoll();
      if (b.fixed && S.t - b.fixT > 3.5 && S.t - S.lastTouch > 6) resume(false);
    }
    // a red-button stop resumes by itself after a while
    if (S.halt === 1 && S.t - S.lastTouch > 12) resume(false);
    // reverse switch returns to forward when left alone
    if (ctl.dir < 0 && S.t - S.lastTouch > 10 && S.phase !== 'idle') flipDir();
    // knife sharpening animation
    const kn = S.knife;
    // nobody around for a long while: the machine looks after its own blade
    if (S.phase === 'peel' && kn.sharp < 0.4 && kn.hone < 0 && S.t - S.lastTouch > 40) { hone(); kn.honeN = 2; }
    if (kn.hone >= 0) {
      const prev = kn.hone;
      kn.hone += dt / 0.55;
      if (Math.floor(prev * 6) !== Math.floor(kn.hone * 6)) sparkle(S.rk + 0.01, AY + 0.01, Math.min(LZ, kn.hone * LZ), 2, [255, 250, 225], 0.5);
      if (kn.hone >= 1) {
        kn.sharp = Math.min(1, kn.sharp + 0.3);
        if (kn.sharp >= 1) snd.ting();
        if (kn.honeN > 0 && kn.sharp < 1) { kn.honeN--; kn.hone = 0; snd.hone(); } else kn.hone = -1;
      }
    }
    // knots being wiggled
    for (const k of L.knots) if (k.wob > 0) k.wob = Math.max(0, k.wob - dt * 0.25);

    // rolls follow the log surface (or open up when the lathe is released)
    if (S.open > 0) {
      const tgt = S.phase === 'reload' && S.next ? Math.max(0.2, S.next.L.maxR * S.load + 0.2 * (1 - S.load)) : 0.2;
      S.rB += (tgt - S.rB) * Math.min(1, dt * 2.5);
      S.rk += (0.24 * S.open + R_CORE * (1 - S.open) - S.rk) * Math.min(1, dt * 3);
    } else if (S.phase !== 'reload' && S.phase !== 'idle') {
      const rTop = maxRadiusNear(Math.PI - 0.24, 0.08), rBot = maxRadiusNear(Math.PI + 0.24, 0.08);
      const want = Math.max(rTop, rBot, R_CORE);
      S.rB += (want - S.rB) * Math.min(1, dt * 14);
    }
    S.rollRot += ((S.omega * Math.max(S.rB, 0.05)) / RB) * dt;
    S.rP = S.phase === 'idle' || S.phase === 'reload' || S.open > 0 ? S.rk + 0.03 : Math.max(S.rk, maxRadiusNear(0.2, 0.06));
    S.pRollRot += ((S.omega * S.rP) / RP) * dt;

    // belt
    let wantBelt = S.phase === 'reload' || S.phase === 'finish' ? S.vSheet : S.phase === 'rest' ? 0 : (S.sheetOn ? Math.max(0, S.vSheet) : (motor > 0.5 ? V0 * ctl.dir : 0));
    if (S.phase === 'peel' && S.halt) wantBelt = 0;
    S.beltV += (wantBelt - S.beltV) * Math.min(1, dt * (S.phase === 'finish' || S.phase === 'reload' ? 12 : 3));
    S.beltPos += S.beltV * dt;
    // detached sheets ride the belt; a sheet never runs into the one ahead of it
    for (const pc of S.pieces) {
      if (pc !== S.att) pc.pLead += S.beltV * dt;
      if (pc.hop > 0) pc.hop = Math.max(0, pc.hop - dt * 2.5);
    }
    if (S.pieces.length > 1) {
      const ord = S.pieces.slice().sort((u, v) => v.pLead - u.pLead);
      for (let i = ord.length - 2; i >= 0; i--) {
        const fr = ord[i], bk = ord[i + 1];
        const gap = pieceTail(fr) - 0.05 - bk.pLead;
        if (gap < 0) fr.pLead -= gap;
      }
    }
    for (let i = S.pieces.length - 1; i >= 0; i--) if (pieceTail(S.pieces[i]) > pMax()) S.pieces.splice(i, 1);
    S.sheetOn = S.pieces.length > 0;

    // aftermath ambience
    const restK = S.phase === 'rest' ? F.smooth(S.pt / 8) : S.phase === 'reload' ? 1 - F.smooth(S.pt / 3) : 0;
    S.shafts = restK;

    // particles -------------------------------------------------------------
    for (let i = S.chips.length - 1; i >= 0; i--) {
      const c = S.chips[i];
      c.life += dt;
      if (c.rest) { if (c.life > 40) S.chips.splice(i, 1); continue; }
      c.vy -= 9.8 * dt;
      c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
      c.a += c.wa * dt; c.b += c.wb * dt; c.c += c.wc * dt;
      const inBin = c.x > F.BIN.x0 && c.x < F.BIN.x1;
      if (inBin && c.y < F.BIN.y1 + 0.01) { S.chips.splice(i, 1); if (Math.random() < 0.3) snd.land(0.5); continue; }
      if (c.x >= F.BIN.x1 && c.y < F.YC + 0.01 && c.y > F.YC - 0.1) { // landed on the conveyor
        c.y = F.YC + 0.01; c.vy = 0; c.vx = 0; c.wa = c.wb = c.wc = 0; c.rest = true; c.onBelt = true; snd.land(0.4);
      }
      if (c.x < F.BIN.x0 && c.y < 0.51 && c.y > 0.4) { c.y = 0.51; c.vy = Math.abs(c.vy) * 0.2; c.vx = Math.max(c.vx, 0.25); }
      if (!inBin && c.y < 0.01) { c.y = 0.01; c.vy = 0; c.vx = 0; c.rest = true; }
      if (c.life > 6) S.chips.splice(i, 1);
    }
    for (const c of S.chips) if (c.onBelt) c.x += S.beltV * dt;
    for (let i = S.chips.length - 1; i >= 0; i--) if (S.chips[i].onBelt && S.chips[i].x > F.XC1) S.chips.splice(i, 1);

    // steam
    const steamRate = S.phase === 'idle' ? 2.2 : S.phase === 'rest' ? 3 : 3.5;
    if (Math.random() < dt * steamRate) {
      const a = Math.PI * (0.25 + Math.random() * 0.5) + S.theta * 0;
      const r = S.phase === 'rest' || S.phase === 'reload' ? R_CORE : S.rk;
      puffSteam(Math.cos(a) * r * 0.9, AY + Math.sin(a) * r, Math.random() * LZ, 0.8);
    }
    if (S.phase === 'rest' && Math.random() < dt * 2.5) puffSteam(path.Fx + Math.random() * 3, F.YC + 0.02, Math.random() * LZ, 0.55);
    for (let i = S.steam.length - 1; i >= 0; i--) {
      const s = S.steam[i];
      s.life += dt;
      s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      s.r += dt * 0.09;
      const q = s.life / s.max;
      s.a = s.amax * Math.min(1, q * 4) * (1 - q);
      if (s.life > s.max) S.steam.splice(i, 1);
    }
    for (let i = S.ripples.length - 1; i >= 0; i--) { S.ripples[i].t += dt; if (S.ripples[i].t > 5) S.ripples.splice(i, 1); }
    for (let i = S.taps.length - 1; i >= 0; i--) { S.taps[i].t += dt; if (S.taps[i].t > 0.9) S.taps.splice(i, 1); }

    // camera: stay on the working view while the player is busy, tour the line when left alone
    if (S.phase === 'peel') {
      const ev = S.camEvents;
      const busy = S.t - S.lastTouch < 9 || S.halt || S.bunch || S.knife.sharp < 0.45 || S.strain > 0.4 || S.ctl.dir < 0;
      const want = S.halt === 2 ? 'Fix' : 'P';
      if (busy) { if (S.camShot !== want && S.t - camT0 > 0.3) camGo(want, 2); ev.calm = S.t; }
      else if (S.t - camT0 > 7.5 && S.t - (ev.calm || 0) > 3) {
        const lx = leadX();
        const prog = 1 - (S.rk - R_CORE) / (L.minR - R_CORE);
        const tour = ['P', 'follow', 'C', 'A2'];
        let nx = tour[(tour.indexOf(S.camShot) + 1) % tour.length];
        if (nx === 'C' && lx < 8) nx = 'A2';
        if (prog > 0.9) nx = 'A2';
        if (nx !== S.camShot) camGo(nx, nx === 'C' ? 7 : 5);
        else camT0 = S.t;
      }
    }

    // particles of the play layer (sparkles, smoke, sugar, dust)
    for (let i = S.fx.length - 1; i >= 0; i--) {
      const f = S.fx[i];
      f.life += dt;
      if (f.k === 'spark') { f.vy -= 1.2 * dt; f.vx *= 0.97; f.vz *= 0.97; }
      else if (f.k === 'smoke' || f.k === 'dust') { f.r += dt * 0.08; }
      else if (f.k === 'sugar') { f.vx = 0.05 * Math.sin(f.life * 3 + f.z * 9); if (f.y < F.YC + 0.01) { f.y = F.YC + 0.01; f.vy = 0; f.vx = 0; } }
      f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt;
      if (f.life > f.max) S.fx.splice(i, 1);
    }

    snd.update({ motor, spin: F.clamp(Math.abs(S.omega) / OMEGA_MAX, 0, 1), feed: feedSnd, cut, speed: F.clamp(Math.abs(S.vSheet) / 1.8, 0, 1), theta: S.theta * 3, rough: S.phase === 'peel' ? S.rough : 0, strain: S.strain });
  }

  // ---------------------------------------------------------------- drawing: log
  const P = new Float64Array(2), Q = new Float64Array(2), P2 = new Float64Array(2), P3 = new Float64Array(2);
  const FB = 64;
  const hullIn = [];
  for (let i = 0; i < FB * 2; i++) hullIn.push([0, 0]);
  const col3 = [0, 0, 0], bark3 = [0, 0, 0];
  const pts = new Float64Array(3 * 8);

  function convexHull(p, n) {
    const a = p.slice(0, n).sort((u, v) => (u[0] - v[0]) || (u[1] - v[1]));
    const cr = (o, a1, b) => (a1[0] - o[0]) * (b[1] - o[1]) - (a1[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const q of a) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
    for (let i = a.length - 1; i >= 0; i--) { const q = a[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
    up.pop(); lo.pop();
    return lo.concat(up);
  }

  // L: log, tex: face job, (cx,cy): axis position, th: rotation, Rc: current radius array or null
  function drawLog(L, tex, cx, cy, th, Rc, noFace) {
    const zoff = 0;
    const z0 = zoff, z1 = zoff + L.LZ;
    const step = NR / FB;
    const rad = (i) => { const o = L.Rorig[i]; if (!Rc) return o; const r = Rc[i]; return r < o ? r : o; };
    // body hull
    let n = 0;
    for (let j = 0; j < FB; j++) {
      const i = j * step, a = (i / NR) * TAU + th, R = rad(i);
      const x = cx + Math.cos(a) * R, y = cy + Math.sin(a) * R;
      cam.proj(x, y, z0, P); hullIn[n][0] = P[0]; hullIn[n][1] = P[1]; n++;
      cam.proj(x, y, z1, P); hullIn[n][0] = P[0]; hullIn[n][1] = P[1]; n++;
    }
    const hull = convexHull(hullIn, n);
    ctx.beginPath();
    for (let i = 0; i < hull.length; i++) i ? ctx.lineTo(hull[i][0], hull[i][1]) : ctx.moveTo(hull[i][0], hull[i][1]);
    ctx.closePath();
    ctx.fillStyle = '#2a2018';
    ctx.fill();
    // strips
    const sp = L.sp;
    const h = F.hazeAt(cam, cx, cy, (z0 + z1) / 2);
    const spotL = F.spot(cx, cy + 0.2, (z0 + z1) / 2);
    for (let j = 0; j < FB; j++) {
      const i = j * step, i2 = ((j + 1) % FB) * step;
      const a0 = (i / NR) * TAU + th, a1 = a0 + (TAU / FB) * 1.15;
      const am = a0 + (TAU / FB) * 0.5;
      const R0 = rad(i), R1 = rad(i2);
      const nx = Math.cos(am), ny = Math.sin(am);
      const mx = cx + nx * R0, my = cy + ny * R0;
      // facing test using the strip middle at the front end and back end
      if (nx * (cam.px - mx) + ny * (cam.py - my) <= 0) continue;
      const lphi = (i / NR) * TAU;
      const barkOn = !Rc || rad(i) > L.Rorig[i] - L.bark[i] * 0.55;
      let c;
      let k = F.lamb(nx, ny, 0) * spotL;
      if (barkOn) {
        const nn = F.vnoise(j * 0.9, 0.5, L.seedN + 9) * 0.6 + F.vnoise(j * 3.1, 2.5, L.seedN + 10) * 0.4;
        F.barkAt(L, lphi, 0.2, nn, bark3);
        c = bark3;
        k *= 0.92;
      } else {
        F.woodAt(L, Math.cos(lphi) * R0, Math.sin(lphi) * R0, L.LZ * 0.5, col3);
        c = col3;
        k *= 0.9;
        const spc = Math.max(0, nx * F.LIGHT[0] + ny * F.LIGHT[1]);
        k += Math.pow(spc, 10) * 0.25; // wet sheen
      }
      const daikon = L.kind === 'daikon';
      const za = z0, zb = daikon ? z0 + L.LZ * 0.6 : z1;
      pts[0] = cx + Math.cos(a0) * R0; pts[1] = cy + Math.sin(a0) * R0; pts[2] = za;
      pts[3] = cx + Math.cos(a1) * R1; pts[4] = cy + Math.sin(a1) * R1; pts[5] = za;
      pts[6] = pts[3]; pts[7] = pts[4]; pts[8] = zb;
      pts[9] = pts[0]; pts[10] = pts[1]; pts[11] = zb;
      F.fillPoly(ctx, cam, pts.subarray(0, 12), F.shade(c, k, h, F.HAZE));
      if (daikon) { // the leaf end of a daikon turns pale green
        const g1 = F.mix3(c, [190, 222, 160], 0.3), g2 = F.mix3(c, [150, 200, 120], 0.6);
        pts[2] = pts[5] = zb; pts[8] = pts[11] = z0 + L.LZ * 0.8;
        F.fillPoly(ctx, cam, pts.subarray(0, 12), F.shade(g1, k, h, F.HAZE));
        pts[2] = pts[5] = z0 + L.LZ * 0.8; pts[8] = pts[11] = z1;
        F.fillPoly(ctx, cam, pts.subarray(0, 12), F.shade(g2, k, h, F.HAZE));
      }
    }
    // bark ridge marks along the visible body (help to read rotation)
    if (!Rc || L.bark.length) {
      ctx.lineCap = 'round';
      for (let j = 0; j < FB; j += 2) {
        const i = j * step;
        if (Rc && rad(i) <= L.Rorig[i] - L.bark[i] * 0.55) continue;
        const a = (i / NR) * TAU + th, R = rad(i) + 0.002;
        const nx = Math.cos(a), ny = Math.sin(a);
        if (nx * (cam.px - cx - nx * R) + ny * (cam.py - cy - ny * R) <= 0) continue;
        const za = z0 + F.hash2(j, 1, L.seedN) * L.LZ * 0.6, zb = za + 0.15 + F.hash2(j, 2, L.seedN) * 0.4;
        const x = cx + nx * R, y = cy + ny * R;
        if (cam.proj(x, y, za, P) <= cam.near || cam.proj(x, y, Math.min(z1, zb), Q) <= cam.near) continue;
        ctx.strokeStyle = sp.barkStyle === 1 ? 'rgba(40,34,30,0.5)' : 'rgba(20,14,10,0.45)';
        ctx.lineWidth = Math.max(1, cam.f * 0.006 / cam.depth(x, y, za));
        ctx.beginPath(); ctx.moveTo(P[0], P[1]); ctx.lineTo(Q[0], Q[1]); ctx.stroke();
      }
    }
    // end face (z0)
    if (!noFace && cam.pz < z0) drawFace(L, tex, cx, cy, th, Rc, z0);
  }

  // knots that have reached the surface of the turning log: dark spots you can poke out
  const kpts = new Float64Array(3 * 16);
  function drawKnots(L, cx, cy, th) {
    S.knotScr.length = 0;
    if (!L.knots.length || S.phase === 'idle') return;
    for (const kn of L.knots) {
      let f = (kn.a / TAU) * NR; f -= Math.floor(f / NR) * NR;
      const fi = f | 0;
      const rs = effR(fi);
      if (rs > kn.rEnd || rs < 0.07) continue;
      if (L.Rorig[fi] - rs < L.bark[fi] * 0.6) continue; // still hidden under the bark
      const wob = kn.wob > 0 ? Math.sin(S.t * 40) * 0.06 * kn.wob : 0;
      const a = kn.a + th + wob;
      const nx = Math.cos(a), ny = Math.sin(a);
      const x = cx + nx * (rs + 0.002), y = cy + ny * (rs + 0.002), z = kn.z + rs * kn.slope;
      if (nx * (cam.px - x) + ny * (cam.py - y) <= 0.05) continue;
      const br = F.knotBR(kn, rs) * 1.7; // drawn a little larger than life so small hands can find it
      const tx = -ny, ty = nx;
      const ring = (k, col) => {
        for (let i = 0; i < 14; i++) {
          const u = (i / 14) * TAU, cu = Math.cos(u) * br * k * 1.2, su = Math.sin(u) * br * k;
          kpts[i * 3] = x + tx * cu; kpts[i * 3 + 1] = y + ty * cu; kpts[i * 3 + 2] = z + su;
        }
        F.fillPoly(ctx, cam, kpts.subarray(0, 42), col);
      };
      const kc = L.sp.knotC, lk = F.lamb(nx, ny, 0);
      if (kn.popR > 0) {
        ring(1.12, F.shade([150, 112, 80], lk, 0, F.HAZE));
        ring(0.95, 'rgb(38,26,18)');
        ring(0.6, 'rgb(22,15,10)');
      } else {
        const dk = kn.dead ? 0.62 : 0.85;
        ring(1.0, F.shade([kc[0] * dk, kc[1] * dk, kc[2] * dk], lk, 0, F.HAZE));
        ring(0.62, F.shade([kc[0] * dk * 0.78, kc[1] * dk * 0.74, kc[2] * dk * 0.7], lk, 0, F.HAZE));
        ring(0.25, F.shade([kc[0] * dk * 0.6, kc[1] * dk * 0.55, kc[2] * dk * 0.5], lk, 0, F.HAZE));
      }
      const d = cam.proj(x, y, z, P);
      if (d > cam.near) {
        const e = { kn, x: P[0], y: P[1], r: Math.max((cam.f * br * 2.4) / d, 60 * scale), d, wx: x, wy: y, wz: z, nx, ny, t: S.t };
        S.knotScr.push(e);
        kn.scr = e; // remembered for a moment: a knot that just rolled past can still be poked
      }
    }
  }
  function pokeKnot(ks) {
    const kn = ks.kn;
    if (kn.popR > 0) { snd.knock(); return; }
    kn.hits++;
    if (!kn.dead && kn.hits < 2) { kn.wob = 1; snd.wiggle(); return; }
    let f = (kn.a / TAU) * NR; f -= Math.floor(f / NR) * NR;
    kn.popR = effR(f | 0) + 0.002;
    S.R.pops++;
    snd.pop();
    const br = F.knotBR(kn, kn.popR) * 1.2, kc = S.log.sp.knotC;
    S.chips.push({
      x: ks.wx + ks.nx * 0.03, y: ks.wy + ks.ny * 0.03, z: ks.wz,
      vx: ks.nx * 1.1 + 0.35, vy: 1.6 + ks.ny * 0.6, vz: (Math.random() - 0.5) * 0.3,
      a: Math.random() * TAU, b: Math.random(), c: 0, wa: 9, wb: 5, wc: 4,
      len: br * 2.2, wid: br * 2.2, thick: 0.01, top: [kc[0] * 0.75, kc[1] * 0.7, kc[2] * 0.65], bot: [kc[0] * 0.55, kc[1] * 0.5, kc[2] * 0.45],
      curl: 0, rest: false, life: 0
    });
    sparkle(ks.wx, ks.wy, ks.wz, 8, [255, 236, 190], 0.7);
  }

  function drawFace(L, tex, cx, cy, th, Rc, z0) {
    const NF = 128, st = NR / NF;
    ctx.save();
    ctx.beginPath();
    for (let j = 0; j < NF; j++) {
      const i = j * st;
      const o = L.Rorig[i] + 0.012;
      const R = Rc ? Math.min(Rc[i], o) : o;
      const a = (i / NR) * TAU + th;
      cam.proj(cx + Math.cos(a) * R, cy + Math.sin(a) * R, z0, P);
      j ? ctx.lineTo(P[0], P[1]) : ctx.moveTo(P[0], P[1]);
    }
    ctx.closePath();
    ctx.clip();
    // affine of face plane at its centre
    const s = 0.12;
    cam.proj(cx, cy, z0, P);
    cam.proj(cx + s, cy, z0, Q); cam.proj(cx - s, cy, z0, P2);
    const exx = (Q[0] - P2[0]) / (2 * s), exy = (Q[1] - P2[1]) / (2 * s);
    cam.proj(cx, cy + s, z0, Q); cam.proj(cx, cy - s, z0, P2);
    const eyx = (Q[0] - P2[0]) / (2 * s), eyy = (Q[1] - P2[1]) / (2 * s);
    const cs = Math.cos(th), sn = Math.sin(th);
    const Ax = cs * exx + sn * eyx, Ay = cs * exy + sn * eyy;
    const Bx = -sn * exx + cs * eyx, By = -sn * exy + cs * eyy;
    const N = tex.canvas.width, px = (2 * tex.Rm) / N;
    const e = P[0] - px * (N / 2) * Ax + px * (N / 2) * Bx;
    const f = P[1] - px * (N / 2) * Ay + px * (N / 2) * By;
    ctx.setTransform(px * Ax, px * Ay, -px * Bx, -px * By, e, f);
    ctx.drawImage(tex.canvas, 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // world-fixed lighting on the face
    const Rv = L.maxR;
    cam.proj(cx, cy + Rv, z0, Q); cam.proj(cx, cy - Rv, z0, P2);
    const g = ctx.createLinearGradient(Q[0], Q[1], P2[0], P2[1]);
    const hz = F.hazeAt(cam, cx, cy, z0);
    g.addColorStop(0, 'rgba(255,238,210,0.06)');
    g.addColorStop(0.45, 'rgba(0,0,0,0.12)');
    g.addColorStop(1, 'rgba(0,0,0,0.36)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    if (hz > 0.02) { ctx.fillStyle = F.rgb(F.HAZE[0], F.HAZE[1], F.HAZE[2], hz); ctx.fillRect(0, 0, W, H); }
    ctx.restore();
    // rim light
    ctx.strokeStyle = 'rgba(255,232,200,0.16)';
    ctx.lineWidth = Math.max(1, scale * 1.2);
    ctx.stroke();
  }

  // ---------------------------------------------------------------- drawing: veneer sheet
  const SMAX = 900;
  const sp_ = new Float64Array(SMAX);          // path positions
  const sx = new Float64Array(SMAX * 3), sy = new Float64Array(SMAX * 3), sd = new Float64Array(SMAX);
  const sNear = new Float64Array(SMAX * 3);    // world y of near edge for thickness line
  let patOK = null;

  function sheetWave(p, m, z, pc) {
    let flap = 0;
    if (pc === S.att && S.stress > 0.25) { // thin sheet about to tear: the edges flutter
      const ez = Math.abs(z / LZ - 0.5) * 2;
      flap = (S.stress - 0.25) * 0.05 * ez * Math.sin(S.t * 31 + p * 9 + z * 4);
    }
    if (pc && pc.hop > 0) flap += 0.06 * Math.sin(pc.hop * Math.PI);
    if (p < path.pF + 0.05) return flap * 0.5;
    const L = S.log;
    const ez = Math.abs(z / LZ - 0.5) * 2; // 0 centre .. 1 edges
    const ef = 0.25 + 0.75 * ez * ez;
    let y = flap + ef * 0.009 * Math.sin(m * 13.5 + (z < LZ / 2 ? 0 : 2.1) + L.seed) + 0.004 * Math.sin(m * 3.1 + z * 2.0);
    // leading edge curl
    if (m < 0.25) { const q = 1 - m / 0.25; y += 0.03 * q * q; }
    // tap ripples running down the ribbon
    for (let i = 0; i < S.ripples.length; i++) {
      const r = S.ripples[i];
      const pr = r.p0 + r.t * 5.5;
      const dp = p - pr;
      if (dp > -1.2 && dp < 1.2) y += 0.06 * Math.exp(-r.t * 0.6) * Math.exp(-dp * dp * 3) * Math.cos(dp * 5);
    }
    return y;
  }

  // lazily built half/quarter-resolution copies of a sheet tile (rebuilt at most ~3x per second while growing)
  function tileMip(tile, lv) {
    const mp = tile.mips || (tile.mips = []);
    let e = mp[lv];
    if (!e) e = mp[lv] = { canvas: null, ctx: null, pattern: null, ver: -1, t: -9 };
    const srcE = lv === 1 ? null : tileMip(tile, lv - 1);
    const want = srcE ? srcE.ver : tile.ver;
    if (e.ver !== want && (e.ver < 0 || S.t - e.t > 0.35 || srcE)) {
      const src = srcE ? srcE.canvas : tile.canvas;
      if (!e.canvas) {
        e.canvas = F.makeCanvas(Math.ceil(src.width / 2), Math.ceil(src.height / 2));
        e.ctx = e.canvas.getContext('2d');
        e.ctx.imageSmoothingEnabled = true; e.ctx.imageSmoothingQuality = 'high';
      }
      e.ctx.clearRect(0, 0, e.canvas.width, e.canvas.height);
      e.ctx.drawImage(src, 0, 0, src.width / 2, src.height / 2);
      e.pattern = ctx.createPattern(e.canvas, 'no-repeat');
      e.ver = want; e.t = S.t;
    }
    return e;
  }

  function drawSheet() {
    S.hit.sheet.length = 0;
    for (const pc of S.pieces) drawPiece(pc);
  }
  function drawPiece(pc) {
    const Sh = S.sheet;
    const PL = pc.pLead, M0 = pc.m0, PM = PL + M0; // material at path position p is PM - p
    const p0 = Math.max(-0.5, pieceTail(pc)), p1 = Math.min(PL, pMax());
    if (p1 <= p0 + 0.002) return;
    // sample positions
    let n = 0, p = p0;
    sp_[n++] = p0;
    while (p < p1 && n < SMAX - 1) {
      let step;
      if (p < path.pF) step = 0.03;
      else {
        const x = path.Fx + (p - path.pF);
        const d = cam.dist(x, F.YC, LZ / 2);
        step = F.clamp(d * 0.028, 0.04, 2.5);
      }
      let pn = p + step;
      const m = PM - p;
      const tb = (Math.floor((m * PX) / TILE - 1e-7) * TILE) / PX;
      const pb = PM - tb;
      if (pb > p + 1e-5 && pb < pn) pn = pb;
      if (pn > p1) pn = p1;
      sp_[n++] = pn; p = pn;
    }
    // project 3 points across width per sample
    const zs = [0, LZ / 2, LZ];
    for (let i = 0; i < n; i++) {
      const pp = pathAt(sp_[i]);
      const m = PL - sp_[i];
      for (let k = 0; k < 3; k++) {
        const y = pp.y + sheetWave(sp_[i], m, zs[k], pc);
        const dk = cam.proj(pp.x, y, zs[k], P);
        if (k === 0 || dk < sd[i]) sd[i] = dk; // nearest of the three: a sample is usable only if all are in front
        sx[i * 3 + k] = P[0]; sy[i * 3 + k] = P[1];
        if (k === 0) sNear[i] = y;
      }
    }
    // coarse hit samples for touching the sheet
    const hs = S.hit.sheet;
    for (let i = 0; i < n; i += 2) {
      if (sd[i] <= cam.near || hs.length > 400) continue;
      hs.push([sx[i * 3 + 1], sy[i * 3 + 1], Math.hypot(sx[i * 3 + 2] - sx[i * 3], sy[i * 3 + 2] - sy[i * 3]) / 2, sp_[i], pc]);
    }
    // textured or flat segments
    let flatRun = -1, litA = -1, litB = -1;
    const litOverlay = (a, b) => {
      // one polygon over samples a..b with a gradient of the lamp falloff along the ribbon
      const ax = sx[a * 3 + 1], ay = sy[a * 3 + 1], bx = sx[b * 3 + 1], by = sy[b * 3 + 1];
      const L2 = (bx - ax) * (bx - ax) + (by - ay) * (by - ay);
      if (L2 < 4) return;
      const g = ctx.createLinearGradient(ax, ay, bx, by);
      const nst = Math.min(18, b - a);
      let lastT = -1;
      for (let q = 0; q <= nst; q++) {
        const i = a + Math.round((b - a) * q / nst);
        let t = ((sx[i * 3 + 1] - ax) * (bx - ax) + (sy[i * 3 + 1] - ay) * (by - ay)) / L2;
        t = F.clamp(t, 0, 1);
        if (t <= lastT) continue;
        lastT = t;
        const pp = pathAt(sp_[i]);
        const k = F.lamb(0, 1, 0) * F.spot(pp.x, pp.y, LZ / 2) * 0.92;
        const sh = F.clamp(1 - k, -0.25, 0.6);
        g.addColorStop(t, sh > 0 ? 'rgba(20,12,6,' + (sh * 0.8).toFixed(3) + ')' : 'rgba(255,240,220,' + (-sh * 0.5).toFixed(3) + ')');
      }
      ctx.beginPath();
      for (let i = a; i <= b; i++) i === a ? ctx.moveTo(sx[i * 3], sy[i * 3]) : ctx.lineTo(sx[i * 3], sy[i * 3]);
      for (let i = b; i >= a; i--) ctx.lineTo(sx[i * 3 + 2], sy[i * 3 + 2]);
      ctx.closePath();
      ctx.fillStyle = g;
      ctx.fill();
    };
    const flush = (a, b) => { // flat polygon from sample a..b
      if (b <= a) return;
      const ma = PM - sp_[a], mb = PM - sp_[b];
      let r = 0, g = 0, bb = 0;
      for (let q = 0; q < 6; q++) {
        const u = F.clamp(Math.floor((mb + (ma - mb) * (q + 0.5) / 6) * PX), 0, Sh.cols - 1);
        r += Sh.avg[u * 3]; g += Sh.avg[u * 3 + 1]; bb += Sh.avg[u * 3 + 2];
      }
      const pp = pathAt((sp_[a] + sp_[b]) / 2);
      const hz = F.hazeAt(cam, pp.x, pp.y, LZ / 2);
      const spf = F.spot(pp.x, pp.y, LZ / 2);
      const c = [r / 6 * spf, g / 6 * spf, bb / 6 * spf];
      ctx.beginPath();
      for (let i = a; i <= b; i++) i === a ? ctx.moveTo(sx[i * 3], sy[i * 3]) : ctx.lineTo(sx[i * 3], sy[i * 3]);
      for (let i = b; i >= a; i--) ctx.lineTo(sx[i * 3 + 2], sy[i * 3 + 2]);
      ctx.closePath();
      ctx.fillStyle = F.shade(c, 0.98, hz, F.HAZE);
      ctx.fill();
    };
    for (let i = 0; i < n - 1; i++) {
      if (sd[i] <= cam.near || sd[i + 1] <= cam.near) {
        // behind the camera: close any open run so no polygon spans an unprojectable sample
        if (flatRun >= 0) { if (sd[i] > cam.near && i > flatRun) flush(flatRun, i); flatRun = -1; }
        if (litA >= 0) { litOverlay(litA, litB); litA = -1; }
        continue;
      }
      const far = sd[i] > 13 || Math.hypot(sx[i * 3 + 3] - sx[i * 3], sy[i * 3 + 3] - sy[i * 3]) < 2.5 * scale;
      if (far) {
        if (litA >= 0) { litOverlay(litA, litB); litA = -1; }
        if (flatRun < 0) flatRun = i;
        if (i - flatRun >= 8) { flush(flatRun, i); flatRun = i; }
        continue;
      }
      if (flatRun >= 0) { flush(flatRun, i); flatRun = -1; }
      // textured: two half-width quads
      const pa = sp_[i], pb = sp_[i + 1];
      const ma = PM - pa, mb = PM - pb;
      const ti = Math.floor(((ma + mb) / 2) * PX / TILE);
      const tile = Sh.tiles[ti];
      if (!tile) continue;
      if (tile.dirty || !tile.pattern) { tile.pattern = ctx.createPattern(tile.canvas, 'no-repeat'); tile.dirty = false; }
      // texel footprint -> mip level (pre-filtered copies avoid shimmering stripes far away)
      const segPx = Math.hypot(sx[i * 3 + 4] - sx[i * 3 + 1], sy[i * 3 + 4] - sy[i * 3 + 1]) / Math.max(1e-3, (ma - mb) * PX);
      const widPx = Math.hypot(sx[i * 3 + 2] - sx[i * 3], sy[i * 3 + 2] - sy[i * 3]) / TEXH;
      const fp = Math.min(segPx, widPx);
      const lv = fp < 0.22 ? 2 : fp < 0.45 ? 1 : 0;
      const lvE = lv ? tileMip(tile, lv) : null;
      const tpat = lvE ? lvE.pattern : tile.pattern, tcan = lvE ? lvE.canvas : tile.canvas, tsc = lvE ? 1 << lv : 1;
      const ua = ma * PX - ti * TILE + 1, ub = mb * PX - ti * TILE + 1;
      for (let half = 0; half < 2; half++) {
        const k0 = half, k1 = half + 1;
        const Ax = sx[i * 3 + k0], Ay = sy[i * 3 + k0];
        const Bx = sx[i * 3 + 3 + k0], By = sy[i * 3 + 3 + k0];
        const Cx = sx[i * 3 + 3 + k1], Cy = sy[i * 3 + 3 + k1];
        const Dx = sx[i * 3 + k1], Dy = sy[i * 3 + k1];
        const va = half * TEXH / 2, vb = va + TEXH / 2;
        // best-fit affine (parallelogram)
        const du = ub - ua, dv = vb - va;
        const Dux = ((Bx - Ax) + (Cx - Dx)) / 2 / du, Duy = ((By - Ay) + (Cy - Dy)) / 2 / du;
        const Dvx = ((Dx - Ax) + (Cx - Bx)) / 2 / dv, Dvy = ((Dy - Ay) + (Cy - By)) / 2 / dv;
        const Ox = (Ax + Bx + Cx + Dx) / 4 - ((ua + ub) / 2) * Dux - ((va + vb) / 2) * Dvx;
        const Oy = (Ay + By + Cy + Dy) / 4 - ((ua + ub) / 2) * Duy - ((va + vb) / 2) * Dvy;
        // expand quad slightly (along the path, and across the centre line) to hide AA seams
        const ov = 0.8 * scale;
        let ex = Bx - Ax, ey = By - Ay; const el = Math.hypot(ex, ey) || 1; ex = ex / el * ov; ey = ey / el * ov;
        let fx = Cx - Dx, fy = Cy - Dy; const fl = Math.hypot(fx, fy) || 1; fx = fx / fl * ov; fy = fy / fl * ov;
        let gx = 0, gy = 0, hx = 0, hy = 0;
        if (half === 0) { gx = Dx - Ax; gy = Dy - Ay; const gl = Math.hypot(gx, gy) || 1; gx = gx / gl * ov; gy = gy / gl * ov; hx = Cx - Bx; hy = Cy - By; const hl = Math.hypot(hx, hy) || 1; hx = hx / hl * ov; hy = hy / hl * ov; }
        ctx.beginPath();
        ctx.moveTo(Ax - ex, Ay - ey); ctx.lineTo(Bx + ex, By + ey); ctx.lineTo(Cx + fx + hx, Cy + fy + hy); ctx.lineTo(Dx - fx + gx, Dy - fy + gy);
        ctx.closePath();
        if (patOK) {
          tpat.setTransform(new DOMMatrix([Dux * tsc, Duy * tsc, Dvx * tsc, Dvy * tsc, Ox, Oy]));
          ctx.fillStyle = tpat;
          ctx.fill();
        } else {
          ctx.save(); ctx.clip();
          ctx.setTransform(Dux * tsc, Duy * tsc, Dvx * tsc, Dvy * tsc, Ox, Oy);
          ctx.drawImage(tcan, 0, 0);
          ctx.restore();
        }
      }
      // lighting overlay: per segment on the curved part, merged gradient on the conveyor part
      if (pa < path.pF + 0.02) {
        const pp = pathAt((pa + pb) / 2);
        const nx = -pp.ty, ny = pp.tx;
        const k = F.lamb(nx, ny, 0) * F.spot(pp.x, pp.y, LZ / 2) * 0.92;
        const sh = F.clamp(1 - k, -0.25, 0.6);
        let ex = sx[i * 3 + 4] - sx[i * 3 + 1], ey = sy[i * 3 + 4] - sy[i * 3 + 1];
        const el = Math.hypot(ex, ey) || 1; ex = ex / el * 0.6 * scale; ey = ey / el * 0.6 * scale;
        ctx.beginPath();
        ctx.moveTo(sx[i * 3] - ex, sy[i * 3] - ey); ctx.lineTo(sx[i * 3 + 3] + ex, sy[i * 3 + 3] + ey);
        ctx.lineTo(sx[i * 3 + 5] + ex, sy[i * 3 + 5] + ey); ctx.lineTo(sx[i * 3 + 2] - ex, sy[i * 3 + 2] - ey); ctx.closePath();
        ctx.fillStyle = sh > 0 ? 'rgba(20,12,6,' + (sh * 0.8).toFixed(3) + ')' : 'rgba(255,240,220,' + (-sh * 0.5).toFixed(3) + ')';
        ctx.fill();
      } else {
        if (litA < 0) litA = i;
        litB = i + 1;
      }
    }
    if (litA >= 0) litOverlay(litA, litB);
    if (flatRun >= 0) flush(flatRun, n - 1);

    // near edge thickness line
    ctx.lineJoin = 'round';
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < n; i++) {
      if (sd[i] > 12 || sd[i] <= cam.near) { if (started) break; continue; }
      const pp = pathAt(sp_[i]);
      const nx = -pp.ty, ny = pp.tx;
      cam.proj(pp.x - nx * 0.006, sNear[i] - ny * 0.006, 0, P);
      if (!started) { ctx.moveTo(sx[i * 3], sy[i * 3]); started = true; }
      ctx.lineTo(P[0], P[1]);
    }
    if (started) {
      const d = Math.max(1, sd[0]);
      ctx.strokeStyle = 'rgba(120,80,48,0.85)';
      ctx.lineWidth = Math.max(1, (cam.f * 0.005) / d);
      ctx.stroke();
    }
  }

  // ---------------------------------------------------------------- drawing: machine
  function drawMachineBack() {
    const C = F.COL;
    // rear frame plate behind the log
    F.box(ctx, cam, -0.82, 0.38, 0.5, 1.78, LZ + 0.2, LZ + 0.34, C.frame);
    // drive motor + gearbox on the rear
    F.box(ctx, cam, -0.75, -0.2, 1.78, 2.12, LZ + 0.05, LZ + 0.5, [70, 76, 80]);
    F.box(ctx, cam, -0.18, 0.18, 1.78, 2.02, LZ + 0.12, LZ + 0.42, C.frameDark);
    // base
    F.box(ctx, cam, -0.8, 0.42, 0, 0.5, -0.24, LZ + 0.24, C.frame, { edge: 'rgba(0,0,0,0.25)' });
    // hazard stripe along base top edge
    F.boxX(ctx, cam, -0.8, 0.42, 0.44, 0.5, -0.245, -0.235, C.yellow);
    // rails on top of base (front and back)
    F.boxX(ctx, cam, -0.8, 0.42, 0.5, 0.535, -0.22, -0.15, C.steel);
    F.boxX(ctx, cam, -0.8, 0.42, 0.5, 0.535, LZ + 0.15, LZ + 0.22, C.steel);
    // rear carriage hydraulics (behind)
    const kx = S.rk;
    F.rod(ctx, cam, kx + 0.25, AY - 0.25, LZ + 0.26, 1.05, AY - 0.25, LZ + 0.26, 0.022, C.steel, true);
    F.box(ctx, cam, 0.78, 1.18, 0.5, 1.5, LZ + 0.18, LZ + 0.36, C.frame);
  }

  function knifePoly() {
    const Kx = S.rk, Ky = AY;
    // knife blade (thin wedge under the veneer channel)
    const dx = KDY, dy = -KDX; // down-left normal of the veneer channel
    return {
      blade: [[Kx, Ky], [Kx + KDX * 0.17, Ky + KDY * 0.17], [Kx + KDX * 0.17 + dx * 0.02, Ky + KDY * 0.17 + dy * 0.02], [Kx + KDX * 0.03 + dx * 0.012, Ky + KDY * 0.03 + dy * 0.012]],
      holder: [[Kx + 0.03, Ky - 0.045], [Kx + 0.2, Ky - 0.165], [Kx + 0.26, Ky - 0.165], [Kx + 0.26, Ky - 0.33], [Kx + 0.06, Ky - 0.33], [Kx + 0.03, Ky - 0.12]]
    };
  }

  function drawKnifeBeam() {
    const C = F.COL;
    const kp = knifePoly();
    F.prism(ctx, cam, ccw(kp.holder), -0.1, LZ + 0.1, C.frameDark);
    F.prism(ctx, cam, ccw(kp.blade), -0.06, LZ + 0.06, [176, 182, 188], { k: 1.1 });
    // the cutting edge: a travelling glint when sharp, caked with brown wood fuzz when dull
    const kx = S.rk, ky = AY, sh = S.knife.sharp;
    const ex = kx + KDX * 0.012, ey = ky + KDY * 0.012;
    const da = cam.proj(ex, ey, -0.05, P2), db = cam.proj(ex, ey, LZ + 0.05, P3);
    S.hit.knife = null;
    if (da > cam.near && db > cam.near) {
      S.hit.knife = [P2[0], P2[1], P3[0], P3[1]];
      ctx.lineCap = 'round';
      if (sh < 0.92) {
        ctx.strokeStyle = 'rgba(112,78,46,' + (0.9 * (1 - sh)).toFixed(3) + ')';
        ctx.lineWidth = Math.max(1.5, (cam.f * (0.006 + 0.01 * (1 - sh))) / Math.min(da, db));
        ctx.beginPath(); ctx.moveTo(P2[0], P2[1]); ctx.lineTo(P3[0], P3[1]); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255,252,240,' + (0.15 + 0.35 * sh).toFixed(3) + ')';
      ctx.lineWidth = Math.max(1, (cam.f * 0.0025) / Math.min(da, db));
      ctx.beginPath(); ctx.moveTo(P2[0], P2[1]); ctx.lineTo(P3[0], P3[1]); ctx.stroke();
      const g = (S.t * 0.45) % 1.5;
      if (sh > 0.35 && g < 1) {
        const gx = P2[0] + (P3[0] - P2[0]) * g, gy = P2[1] + (P3[1] - P2[1]) * g;
        const r = (cam.f * 0.05 * sh) / Math.min(da, db);
        ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.55 * sh;
        ctx.drawImage(F.Scene.glow, gx - r, gy - r, r * 2, r * 2);
        ctx.restore();
      }
    }
    if (S.knife.hone >= 0) {
      // whetstone sliding along the edge
      const z = -0.05 + (LZ + 0.1) * S.knife.hone;
      F.box(ctx, cam, ex - 0.01, ex + 0.07, ey + 0.004, ey + 0.04, z - 0.08, z + 0.08, [128, 130, 140], { grime: false });
    }
  }
  function ccw(poly) {
    let a = 0;
    for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1]; }
    return a < 0 ? poly.slice().reverse() : poly;
  }

  function pressRollPos() {
    const d = S.rP + RP;
    const x = Math.sqrt(Math.max(0.0001, d * d - RP_Y * RP_Y));
    return [x, AY + RP_Y];
  }
  function backupRollPos() {
    const d = S.rB + RB;
    const x = -Math.sqrt(Math.max(0.0001, d * d - RB_SP * RB_SP));
    return [[x, AY + RB_SP], [x, AY - RB_SP]];
  }

  function drawPressRollAndBeam() {
    const C = F.COL;
    const off = S.brk && S.brk.roll.st !== 0;
    const pr = off ? [S.brk.roll.x, S.brk.roll.y] : pressRollPos();
    // top beam of the carriage
    const bx = S.rk + 0.14;
    F.box(ctx, cam, bx, bx + 0.26, AY + 0.17, AY + 0.31, -0.1, LZ + 0.1, C.frame);
    F.cylZ(ctx, cam, pr[0], pr[1], RP, -0.05, LZ + 0.05, off ? S.brk.roll.rot : S.pRollRot, C.steel, { knurl: true, n: 20 });
    S.hit.roll = null;
    if (off) {
      const d0 = cam.proj(pr[0], pr[1], 0, P2), d1 = cam.proj(pr[0], pr[1], LZ, P3);
      if (d0 > cam.near && d1 > cam.near) S.hit.roll = [P2[0], P2[1], P3[0], P3[1], Math.max(44 * scale, (cam.f * RP * 2.5) / Math.min(d0, d1))];
    }
  }

  // the torn veneer bunches up at the knife until it is guided onto the conveyor again
  const bpts = new Float64Array(12);
  function drawBunch() {
    S.hit.bunch = null;
    if (!S.bunch) return;
    const b = S.bunch;
    const k = F.clamp((b.amt - b.drop) / 0.7, 0.2, 1);
    const ex = S.rk + KDX * L1 * 1.1, ey = AY + KDY * L1 * 1.1;
    const u = F.clamp(Math.floor(S.cutLen * PX) - 1, 0, S.sheet.maxCols - 1);
    const col = [S.sheet.avg[u * 3], S.sheet.avg[u * 3 + 1], S.sheet.avg[u * 3 + 2]];
    const NB = 9;
    for (let i = 0; i < NB; i++) {
      const z0 = 0.04 + (i * (LZ - 0.08)) / NB, z1 = z0 + (LZ - 0.08) / NB + 0.02;
      const h = 0.04 + 0.12 * k * (0.6 + 0.4 * Math.sin(i * 2.3 + b.t * 2.5));
      const o = 0.025 * Math.sin(b.t * 4 + i * 1.7);
      bpts.set([ex, ey, z0, ex + 0.05 + o, ey - h, z0 + 0.03, ex + 0.08 - o, ey - h * 0.55, z1 - 0.03, ex + 0.01, ey - 0.005, z1]);
      F.fillPoly(ctx, cam, bpts, F.shade(col, (i % 2 ? 0.95 : 0.72) * F.spot(ex, ey, z0), 0, F.HAZE));
    }
    const d = cam.proj(ex + 0.04, ey - 0.06, LZ / 2, P2);
    if (d > cam.near) S.hit.bunch = [P2[0], P2[1], Math.max(70 * scale, (cam.f * 0.25) / d)];
  }

  function star(x, y, r) {
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.quadraticCurveTo(x, y, x + r, y); ctx.quadraticCurveTo(x, y, x, y + r);
    ctx.quadraticCurveTo(x, y, x - r, y); ctx.quadraticCurveTo(x, y, x, y - r);
    ctx.fill();
  }
  function drawFx() {
    for (const f of S.fx) {
      const d = cam.proj(f.x, f.y, f.z, P);
      if (d <= cam.near) continue;
      const q = f.life / f.max;
      if (f.k === 'smoke' || f.k === 'dust') {
        const r = (cam.f * f.r) / d;
        ctx.globalAlpha = f.a * Math.min(1, q * 5) * (1 - q);
        ctx.drawImage(f.k === 'smoke' ? smokeSprite : dustSprite, P[0] - r, P[1] - r, r * 2, r * 2);
      } else if (f.k === 'spark') {
        const r = Math.max(2.5 * scale, (cam.f * f.r) / d) * (1 - q * 0.5);
        ctx.globalAlpha = Math.min(1, (1 - q) * 1.5);
        ctx.fillStyle = F.rgb(f.col[0], f.col[1], f.col[2]);
        star(P[0], P[1], r);
      } else if (f.k === 'sugar') {
        const r = Math.max(1.5 * scale, (cam.f * f.r) / d);
        ctx.globalAlpha = Math.min(1, (1 - q) * 3);
        ctx.fillStyle = '#fffefa';
        ctx.fillRect(P[0] - r / 2, P[1] - r / 2, r, r);
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawBackupRolls() {
    const C = F.COL;
    const rp = backupRollPos();
    for (const r of rp) F.cylZ(ctx, cam, r[0], r[1], RB, -0.1, LZ + 0.1, S.rollRot, C.steel, { knurl: true, n: 26, bolts: 5 });
  }

  function drawMachineFront() {
    const C = F.COL;
    const rp = backupRollPos();
    const x = rp[0][0];
    // left bracket (holds backup rolls) — slides on rail
    F.prism(ctx, cam, [[x - 0.14, 0.535], [x + 0.05, 0.535], [x + 0.05, AY + RB_SP + 0.1], [x - 0.14, AY + RB_SP + 0.1]], -0.22, -0.13, C.frame, { edge: 'rgba(0,0,0,0.3)' });
    // roll flanges on the bracket (rotation visible)
    for (const r of rp) F.cylZ(ctx, cam, r[0], r[1], 0.055, -0.255, -0.22, S.rollRot, C.steelDark, { n: 16, bolts: 4, cap: [120, 126, 132] });
    // left hydraulic cylinder pushing the bracket
    F.rod(ctx, cam, -0.98, 0.72, -0.18, x - 0.14, 0.72, -0.18, 0.018, C.steel, true);
    F.rod(ctx, cam, -1.3, 0.72, -0.18, -0.95, 0.72, -0.18, 0.04, [70, 90, 96], false);

    // right carriage front plate (under the veneer channel)
    const Kx = S.rk, Ky = AY;
    F.prism(ctx, cam, ccw([[Kx + 0.07, Ky - 0.33], [Kx + 0.25, Ky - 0.33], [Kx + 0.25, 0.535], [Kx + 0.07, 0.535]]), -0.2, -0.11, C.frame, { edge: 'rgba(0,0,0,0.3)' });
    // pressure roll arm (front)
    const pr = pressRollPos();
    F.rod(ctx, cam, pr[0], pr[1], -0.09, Kx + 0.2, AY + 0.24, -0.09, 0.022, C.frameDark, false);
    F.cylZ(ctx, cam, pr[0], pr[1], 0.028, -0.11, -0.05, S.pRollRot, C.steelDark, { n: 12, bolts: 3, cap: [130, 134, 140] });
    // front hydraulic for the carriage
    F.rod(ctx, cam, Kx + 0.27, 0.72, -0.16, 1.05, 0.72, -0.16, 0.018, C.steel, true);
    F.rod(ctx, cam, 0.86, 0.72, -0.16, 1.2, 0.72, -0.16, 0.04, [70, 90, 96], false);
  }

  function drawControlPanel() {
    const C = F.COL;
    const X = -1.35, Z = LZ + 1.0;
    F.box(ctx, cam, X - 0.05, X + 0.05, 0, 1.0, Z - 0.05, Z + 0.05, [60, 62, 64]);
    F.prism(ctx, cam, [[X - 0.2, 1.0], [X + 0.2, 1.0], [X + 0.2, 1.32], [X - 0.2, 1.32]], Z - 0.1, Z + 0.1, [176, 146, 52]);
    const on = S.phase !== 'idle' && S.phase !== 'rest';
    const btns = [[X - 0.1, 1.2, on ? [90, 230, 110] : [40, 90, 50]], [X + 0.04, 1.2, [170, 40, 34]]];
    for (const b of btns) {
      const d = cam.proj(b[0], b[1], Z - 0.105, P);
      if (d <= cam.near) continue;
      const r = cam.f * 0.035 / d;
      ctx.fillStyle = F.rgb(b[2][0], b[2][1], b[2][2]);
      ctx.beginPath(); ctx.arc(P[0], P[1], r, 0, TAU); ctx.fill();
    }
    // beacon light on top
    F.rod(ctx, cam, X, 1.32, Z, X, 1.4, Z, 0.012, [60, 62, 64], false);
    const d = cam.proj(X, 1.44, Z, P);
    if (d > cam.near) {
      const r = cam.f * 0.05 / d;
      ctx.fillStyle = on ? (Math.sin(S.t * 6) > 0 ? '#ffb43a' : '#9a5a18') : '#4a3a22';
      ctx.beginPath(); ctx.arc(P[0], P[1], r, 0, TAU); ctx.fill();
    }
  }

  function drawDeck() {
    const C = F.COL;
    // inclined log deck rails + charger arms
    for (const z of [0.12, LZ - 0.12]) {
      F.rod(ctx, cam, DECK.x0, DECK.y0, z, DECK.x1, DECK.y1, z, 0.035, C.frame, false);
      F.rod(ctx, cam, DECK.x0 + 0.1, 0, z, DECK.x0 + 0.1, DECK.y0, z, 0.03, C.frameDark, false);
      F.rod(ctx, cam, DECK.x1 - 0.1, 0, z, DECK.x1 - 0.1, DECK.y1, z, 0.03, C.frameDark, false);
    }
    S.hit.deck.length = 0;
    // farthest first so the nearer items overlap them
    for (let i = S.choices.length - 1; i >= 0; i--) {
      const ch = S.choices[i];
      if (!ch.pack.face.done) continue;
      const L = ch.pack.L;
      const loading = S.phase === 'reload' && i === S.pick;
      const pos = loading ? nextLogPos(ch) : choicePos(ch);
      if (loading && S.load > 0.45 && S.load < 1) {
        for (const z of [0.2, LZ - 0.2]) F.rod(ctx, cam, -0.95, 0.55, z, pos[0], pos[1] - L.R0 * 0.6, z, 0.03, C.yellow, false);
      }
      drawLog(L, ch.pack.face, pos[0], pos[1], pos[2], null);
      if (!loading) {
        const d = cam.proj(pos[0], pos[1], 0, P);
        if (d > cam.near) S.hit.deck.push({ i, x: P[0], y: P[1], r: (cam.f * L.maxR) / d });
      }
    }
  }
  function deckY(x) { return DECK.y0 + (DECK.y1 - DECK.y0) * (x - DECK.x0) / (DECK.x1 - DECK.x0); }
  function nextLogPos(ch) {
    const L = ch.pack.L, R = L.R0;
    const xf = DECK.x1 - R - 0.05 + 0.05;
    const k = S.load;
    if (k <= 0) return choicePos(ch);
    const rotA = ch.rot - (xf - ch.x) / R;
    if (k < 0.45) {
      const t = F.smooth(k / 0.45);
      const x = ch.x + (xf - ch.x) * t;
      return [x, deckY(x) + R + 0.035 + t * 0.03, ch.rot - (x - ch.x) / R];
    }
    const t = F.smoother((k - 0.45) / 0.55);
    const a = [xf, deckY(xf) + R + 0.065], c = [-1.0, AY + 0.85], b = [0, AY];
    const u = 1 - t;
    return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1], rotA - t * 1.4];
  }

  // ---------------------------------------------------------------- drawing: particles
  function drawChips() {
    const Cp = Math.cos, Sp = Math.sin;
    for (const c of S.chips) {
      const ca = Cp(c.a), sa = Sp(c.a), cb = Cp(c.b), sb = Sp(c.b);
      // local axes: u along chip length, v along width (z), rotated
      const ux = ca * cb, uy = sa * cb, uz = sb;
      const vx = -Sp(c.c) * sa * 0.3, vy = Sp(c.c) * ca * 0.3, vz = Cp(c.c);
      const hl = c.len / 2, hw = c.wid / 2;
      // curled: 6 points
      const nxx = uy * vz - uz * vy, nyy = uz * vx - ux * vz, nzz = ux * vy - uy * vx;
      const cu = c.curl * c.len * 0.25;
      const P6 = [[-hl, -hw, cu], [0, -hw, 0], [hl, -hw, cu], [hl, hw, cu], [0, hw, 0], [-hl, hw, cu]];
      for (let i = 0; i < 6; i++) {
        const q = P6[i];
        pts[i * 3] = c.x + ux * q[0] + vx * q[1] + nxx * q[2];
        pts[i * 3 + 1] = c.y + uy * q[0] + vy * q[1] + nyy * q[2];
        pts[i * 3 + 2] = c.z + uz * q[0] + vz * q[1] + nzz * q[2];
      }
      const facing = nxx * (cam.px - c.x) + nyy * (cam.py - c.y) + nzz * (cam.pz - c.z) > 0;
      const k = F.lamb(facing ? nxx : -nxx, facing ? nyy : -nyy, facing ? nzz : -nzz);
      F.fillPoly(ctx, cam, pts.subarray(0, 18), F.shade(facing ? c.top : c.bot, k, 0, F.HAZE));
    }
  }

  function drawSteam(sprite) {
    for (const s of S.steam) {
      const d = cam.proj(s.x, s.y, s.z, P);
      if (d <= cam.near) continue;
      const r = (cam.f * s.r) / d;
      ctx.globalAlpha = s.a;
      ctx.drawImage(sprite, P[0] - r, P[1] - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
  }

  // ---------------------------------------------------------------- render
  let steamSprite, vignette, ringSprite, smokeSprite, dustSprite;
  function initSprites() {
    steamSprite = F.radialSprite(64, [[0, 'rgba(240,240,236,0.9)'], [0.4, 'rgba(235,235,230,0.45)'], [1, 'rgba(230,230,225,0)']]);
    smokeSprite = F.radialSprite(64, [[0, 'rgba(176,176,180,0.9)'], [0.45, 'rgba(168,168,172,0.45)'], [1, 'rgba(160,160,165,0)']]);
    dustSprite = F.radialSprite(64, [[0, 'rgba(220,196,160,0.85)'], [0.45, 'rgba(214,190,152,0.4)'], [1, 'rgba(210,186,150,0)']]);
    vignette = F.makeCanvas(256, 256);
    const g = vignette.getContext('2d');
    const gr = g.createRadialGradient(128, 128, 60, 128, 128, 182);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(8,6,4,0.62)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  }

  function render() {
    camUpdate();
    buildPath(S.phase === 'finish' || S.phase === 'rest' || S.phase === 'reload' ? Math.min(S.rk, R_CORE) : S.rk);
    const light = 1;
    F.Scene.drawEnv(ctx, cam, W, H, S.t, light);
    F.Scene.drawLampBodies(ctx, cam);
    F.Scene.drawShafts(ctx, cam, 0.35 + S.shafts);
    F.Scene.drawConveyorRailFar(ctx, cam);
    F.Scene.drawConveyor(ctx, cam, S.beltPos, W);
    F.Scene.drawBin(ctx, cam);
    drawControlPanel();
    drawMachineBack();
    const c = S.core;
    const showLog = c.st < 5;
    const lx = c.x, ly = AY + c.y, lth = S.theta + c.rot;
    const camRight = cam.px > 0.05;
    if (camRight) {
      // camera on the knife side: rolls are behind the log, knife/sheet in front of it
      drawBackupRolls();
      if (showLog) { drawLog(S.log, S.face, lx, ly, lth, S.Rcur, true); drawKnots(S.log, lx, ly, lth); }
      drawKnifeBeam();
      drawChips();
      drawSheet();
      drawBunch();
      drawPressRollAndBeam();
    } else {
      drawKnifeBeam();
      drawChips();
      drawSheet();
      drawBunch();
      drawPressRollAndBeam();
      if (showLog) { drawLog(S.log, S.face, lx, ly, lth, S.Rcur, true); drawKnots(S.log, lx, ly, lth); }
      drawBackupRolls();
    }
    // touch targets of the log and the motor
    S.hit.log = null;
    if (showLog) {
      const d0 = cam.proj(lx, ly, 0, P2), d1 = cam.proj(lx, ly, LZ, P3);
      const rr = Math.min(S.log.maxR, Math.max(S.rB, 0.05));
      if (d0 > cam.near && d1 > cam.near) S.hit.log = [P2[0], P2[1], P3[0], P3[1], (cam.f * rr) / Math.min(d0, d1)];
    }
    const dm = cam.proj(-0.2, 1.8, LZ * 0.8, P2);
    S.hit.motor = dm > cam.near ? [P2[0], P2[1], Math.max(60 * scale, (cam.f * 0.3) / dm)] : null;
    if (showLog && cam.pz < 0) drawFace(S.log, S.face, lx, ly, lth, S.Rcur, 0);
    drawMachineFront();
    F.Scene.drawConveyorRails(ctx, cam);
    drawDeck();
    drawSteam(steamSprite);
    drawFx();
    F.Scene.drawLights(ctx, cam, W, H, light);
    drawCues();
    ctx.drawImage(vignette, 0, 0, W, H);
    if (F.HUD) F.HUD.draw(ctx, S, W, H, scale);
  }

  function ringCue(tx, ty, rr, k) {
    const pulse = 0.5 + 0.5 * Math.sin(S.t * 3.2);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = (0.18 + 0.16 * pulse) * k;
    ctx.drawImage(F.Scene.glow, tx - rr * 1.5, ty - rr * 1.5, rr * 3, rr * 3);
    ctx.restore();
    for (let j = 0; j < 2; j++) {
      const q = ((S.t * 0.55 + j * 0.5) % 1);
      ctx.strokeStyle = 'rgba(255,240,205,' + (0.6 * k * (1 - q) * (1 - q)).toFixed(3) + ')';
      ctx.lineWidth = (5 * (1 - q) + 1.5) * scale;
      ctx.beginPath(); ctx.arc(tx, ty, rr * (1.02 + q * 0.55), 0, TAU); ctx.stroke();
    }
  }
  function drawCues() {
    // pulsing "touch" glow on whatever wants a touch right now
    if (S.phase === 'idle' && S.cycle === 0 && S.pt > 1.2 && !started) {
      if (cam.proj(0, AY, 0, P) > cam.near) ringCue(P[0], P[1], cam.f * S.log.maxR * 1.05 / cam.depth(0, AY, 0), 1);
    }
    if (S.brk && !S.brk.fixed && S.hit.roll && S.brk.roll.st === 2) {
      const h = S.hit.roll;
      ringCue((h[0] + h[2]) / 2, (h[1] + h[3]) / 2, h[4] * 1.2, 1);
    }
    if (S.bunch && S.bunch.t > 0.8 && S.hit.bunch) ringCue(S.hit.bunch[0], S.hit.bunch[1], S.hit.bunch[2] * 0.8, 0.9);
    if (S.knife.sharp < 0.45 && S.knife.hone < 0 && S.hit.knife && (S.phase === 'peel' || S.phase === 'round')) {
      const h = S.hit.knife;
      ringCue((h[0] + h[2]) / 2, (h[1] + h[3]) / 2, 46 * scale, 0.8);
    }
    if (S.phase === 'rest' && S.cue) for (const d of S.hit.deck) ringCue(d.x, d.y, d.r * 1.02, 0.75);
    // knots glow softly and twinkle now and then: "something to poke here"
    for (const k of S.knotScr) {
      if (k.kn.popR > 0) continue;
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.28;
      ctx.drawImage(F.Scene.glow, k.x - k.r * 0.9, k.y - k.r * 0.9, k.r * 1.8, k.r * 1.8);
      ctx.restore();
      const tw = Math.sin(S.t * 2.4 + k.kn.a * 5);
      if (tw < 0.55) continue;
      const a = (tw - 0.55) / 0.45;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.85 * a;
      ctx.fillStyle = '#fff0c8';
      star(k.x + k.r * 0.35, k.y - k.r * 0.35, k.r * 0.32 * (0.6 + 0.4 * a));
      ctx.restore();
    }
    for (const t of S.taps) {
      const q = t.t / 0.9;
      ctx.strokeStyle = 'rgba(255,250,235,' + (0.5 * (1 - q)).toFixed(3) + ')';
      ctx.lineWidth = 4 * scale * (1 - q) + 1;
      ctx.beginPath(); ctx.arc(t.x, t.y, (20 + 90 * q) * scale, 0, TAU); ctx.stroke();
    }
  }

  // ---------------------------------------------------------------- input
  let started = false;
  const holds = new Map();
  function segDist(x, y, h) {
    const ax = h[0], ay = h[1], bx = h[2], by = h[3];
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
    const t = F.clamp(((x - ax) * dx + (y - ay) * dy) / l2, 0, 1);
    return Math.hypot(x - ax - dx * t, y - ay - dy * t);
  }
  function onDown(e) {
    if (e.preventDefault) e.preventDefault();
    snd.init();
    started = true;
    S.lastTouch = S.t;
    const x = (e.clientX || 0) * scale, y = (e.clientY || 0) * scale;
    const h = F.HUD ? F.HUD.hit(x, y) : null;
    if (h) { hudPress(h, e.pointerId); return; }
    S.taps.push({ x, y, t: 0 });
    sceneTap(x, y);
  }
  function hudPress(h, id) {
    if (F.HUD) F.HUD.press(h);
    switch (h) {
      case 'thin': setThick(0); break;
      case 'mid': setThick(1); break;
      case 'thick': setThick(2); break;
      case 'rabbit': speedPress(0.28); S.ctl.rabbit++; holds.set(id, 'rabbit'); break;
      case 'turtle': speedPress(-0.28); S.ctl.turtle++; holds.set(id, 'turtle'); break;
      case 'dir': flipDir(); break;
      case 'go': goPress(); break;
      case 'stop': stopPress(); break;
      case 'pad': break;
      default: snd.ping(0.5); break; // sample tray
    }
  }
  function sceneTap(x, y) {
    const ph = S.phase, hit = S.hit;
    if (ph === 'rest') {
      for (const d of hit.deck) if (Math.hypot(x - d.x, y - d.y) < d.r * 1.15) { pickChoice(d.i); return; }
      if (S.pt < 14 && S.pt > 10) { skipRest(); return; }
      if (S.pt <= 10) { snd.ping(0.3); return; } // during the celebration a tap just twinkles
    }
    if (ph === 'reload' || ph === 'finish') return;
    if (S.brk) {
      const r = hit.roll;
      if (r && S.brk.roll.st !== 3 && segDist(x, y, r) < r[4]) { fixRoll(); return; }
    }
    if (hit.motor && S.fx.some((f) => f.k === 'smoke') && Math.hypot(x - hit.motor[0], y - hit.motor[1]) < hit.motor[2]) {
      for (const f of S.fx) if (f.k === 'smoke') { f.vx += 0.8; f.vy += 0.3; f.max = Math.min(f.max, f.life + 0.8); }
      snd.whoosh(); return;
    }
    let best = null, bd = 1e9;
    if (ph === 'peel' || ph === 'round') for (const kn of S.log.knots) {
      const k = kn.scr;
      if (!k || S.t - k.t > 0.5) continue;
      const d = Math.hypot(x - k.x, y - k.y);
      if (d < k.r && d < bd) { bd = d; best = k; }
    }
    if (best) { pokeKnot(best); return; }
    if (S.bunch && hit.bunch && Math.hypot(x - hit.bunch[0], y - hit.bunch[1]) < hit.bunch[2] * 1.3) { rethread(); return; }
    if (hit.knife && segDist(x, y, hit.knife) < 42 * scale && ph !== 'idle') {
      if (S.knife.sharp < 0.97 || S.knife.hone >= 0) hone();
      else { snd.ting(); sparkle(S.rk + 0.01, AY, LZ * Math.random(), 5, [255, 250, 230], 0.4); }
      return;
    }
    let sb = null; bd = 1e9;
    for (const q of hit.sheet) { const d = Math.hypot(x - q[0], y - q[1]); if (d < q[2] + 10 * scale && d < bd) { bd = d; sb = q; } }
    if (sb) { S.ripples.push({ p0: sb[3], t: 0 }); snd.flap(); return; }
    const lg = hit.log;
    if (lg && segDist(x, y, lg) < lg[4] * 1.05) {
      if (ph === 'idle') { if (S.pt > 0.3) setPhase('engage'); return; }
      if (S.halt === 1) { S.theta -= 0.12; snd.knock(); return; }
      if (S.halt === 2) { if (S.brk && S.brk.fixed) resume(true); else cough(); return; }
      speedPress(0.15);
      for (let i = 0; i < 3; i++) puffSteam(S.rk + 0.1, AY, Math.random() * LZ, 1);
      return;
    }
    if (ph === 'idle') { if (S.pt > 0.3) setPhase('engage'); return; }
    for (let i = 0; i < 2; i++) puffSteam(S.rk + 0.1, AY, Math.random() * LZ, 0.8);
  }
  function onUp(e) {
    const h = holds.get(e.pointerId);
    if (h) { holds.delete(e.pointerId); S.ctl[h] = Math.max(0, S.ctl[h] - 1); }
    if (F.HUD) F.HUD.release();
  }
  canvas.addEventListener('pointerdown', onDown, { passive: false });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.code === 'Space' || e.code === 'Enter') onDown({ clientX: innerWidth / 2, clientY: innerHeight * 0.4, pointerId: 'k' });
    const map = { ArrowUp: 'rabbit', ArrowDown: 'turtle', Digit1: 'thin', Digit2: 'mid', Digit3: 'thick', KeyR: 'dir', KeyG: 'go', KeyS: 'stop' };
    if (map[e.code]) { snd.init(); S.lastTouch = S.t; hudPress(map[e.code], 'key' + e.code); }
  });
  window.addEventListener('keyup', (e) => onUp({ pointerId: 'key' + e.code }));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && snd.ac) snd.ac.resume(); });

  // ---------------------------------------------------------------- loop
  let last = 0, acc = 0;
  const STEP = 1 / 120;
  const perf = window.__f83.perf;
  let slowT = 0, runT = 0;
  function frame(ts) {
    requestAnimationFrame(frame);
    if (!last) last = ts;
    let dt = (ts - last) / 1000; last = ts;
    if (dt > 0.1) dt = 0.1;
    acc += dt;
    while (acc >= STEP) { update(STEP); acc -= STEP; }
    const t0 = performance.now();
    render();
    const t1 = performance.now();
    perf.frame++;
    perf.avg = perf.avg * 0.95 + dt * 1000 * 0.05;
    perf.draw = perf.draw * 0.95 + (t1 - t0) * 0.05;
    // adaptive resolution: if frames are consistently slow, render fewer pixels
    // (time based, so it also reacts on very slow devices; ignores the first second after boot/resize)
    runT += dt;
    if (runT > 1 && perf.avg > 26 && scale > 0.6) {
      slowT += dt;
      if (slowT > 1.5) { scaleCap = Math.max(0.6, scale * 0.82); resize(); slowT = 0; runT = 0; perf.avg = 16; }
    } else slowT = 0;
  }

  // ---------------------------------------------------------------- boot
  function boot() {
    F.Scene.init();
    initSprites();
    resize();
    // pattern transform support check
    try {
      const tc = F.makeCanvas(2, 2);
      const pt = ctx.createPattern(tc, 'no-repeat');
      patOK = !!(pt && typeof pt.setTransform === 'function' && typeof DOMMatrix === 'function');
    } catch (e) { patOK = false; }
    if (qs.get('nopat') === '1') patOK = false;
    if (F.HUD) { F.HUD.init(); }
    installLog(newLogPack(0));
    addChoice('wood'); addChoice('wood'); addChoice();
    camGo('A', 0);
    if (qs.has('t')) {
      // fast-forward for headless checks
      const T = parseFloat(qs.get('t'));
      let tt = 0;
      while (tt < T) { update(STEP); tt += STEP; }
    }
    if (qs.get('pause') === '1') { camUpdate(); render(); window.__f83.ready = true; return; }
    window.__f83.ready = true;
    requestAnimationFrame(frame);
  }
  window.__f83.render = () => { render(); };
  window.__f83.step = (sec) => { let tt = 0; while (tt < sec) { update(STEP); tt += STEP; } render(); };
  // test hooks for headless checks
  window.__f83.press = (id) => { snd.init(); S.lastTouch = S.t; hudPress(id, 'test-' + id); };
  window.__f83.release = (id) => onUp({ pointerId: 'test-' + id });
  window.__f83.tap = (cx, cy) => onDown({ clientX: cx, clientY: cy, pointerId: 'test' });
  window.__f83.api = { setThick, flipDir, goPress, stopPress, speedPress, pokeKnot, rethread, fixRoll, hone, pickChoice, tear, breakdown };
  boot();
})();
