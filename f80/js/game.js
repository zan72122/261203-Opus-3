/* f80 真空成形 — game flow, layout, input, main loop */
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
  const HINT_DELAY = 2.2, AUTO_DELAY = 9.0;
  // softened-sheet load while heated (big sag) and while draped over the molds (tented)
  const LOAD_HOT = 50, LOAD_DRAPE = +(QS.get('drape') || 4);

  // ------------------------------------------------------------------ state
  const S = {
    phase: 'boot',
    pt: 0, // phase time
    idle: 0,
    time: 0,
    round: 0,
    color: null,
    colorIdx: -1,
    used: [],
    frameZ: G.frameUp,
    lidA: 1, // 1 open, 0 closed
    heat: 0,
    sheetMode: 'none',
    vacP: 0,
    gauge: 0,
    btn: 0,
    shake: 0,
    sheetAlpha: 1,
    flying: null, // flying sheet
    cups: [], // containers (flying / on shelf)
    particles: [],
    drag: null,
    finale: null,
    dirty: true,
    lastTap: null,
  };
  F.S = S;
  const sheet = new F.Sheet();
  sheet.setMolds(F.MOLDS);

  let W = null; // work area
  let bg = null; // background canvas (device px)
  let geo = null; // sprite geometry per mold & mode
  let lut = null;
  let sprites = null; // coloured sprites for current round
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
    camH.ox = hx0 + hw / 2 - (L.shelf.len / 2) * camH.cs * camH.s * 0 ;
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
    // shelf unit
    D.drawShelfUnit(b, camH, L.shelf);
    // white tray the sheets lie on
    D.drawTray(b, camS, -1.08, 1.08, -0.5, 0.78);
    D.drawBase(b, camM);
    D.drawPosts(b, camM);
    // platen + molds, rendered per pixel
    const R2 = Math.min(DPR, 2) * (QS.get('r2') ? +QS.get('r2') : 1);
    const si = R.renderSolidImage(camM, R2, F.MOLDS);
    const tmp = document.createElement('canvas');
    tmp.width = si.BW; tmp.height = si.BH;
    tmp.getContext('2d').putImageData(si.img, 0, 0);
    b.imageSmoothingEnabled = true;
    b.drawImage(tmp, si.rect.x, si.rect.y, si.BW / R2, si.BH / R2);
    // crisp platen edge
    D.quad(b, camM, [[-1, -0.6, 0], [1, -0.6, 0], [1, 0.6, 0], [-1, 0.6, 0]], null, 'rgba(30,32,36,0.6)', 1.2);
    const t1 = performance.now();
    W = R.buildWork(camM, RS, F.MOLDS, G.frameUp + 0.06);
    const t2 = performance.now();
    // sprite geometry (machine camera, device px)
    geo = {};
    F.MOLDS.forEach((m, i) => {
      geo['bump' + i] = R.renderSprite({ mold: m, mode: 'bump', cam: camM, scale: camM.s * DPR, ss: 2, wx: m.cx, wy: m.cy, wz: 0.38 });
      geo['cup' + i] = R.renderSprite({ mold: m, mode: 'cup', cam: camM, scale: camM.s * DPR, ss: 2, wx: 2.6, wy: 1.2, wz: 1.0 });
    });
    const t3 = performance.now();
    perf.build = { bg: (t1 - t0) | 0, work: (t2 - t1) | 0, sprites: (t3 - t2) | 0 };
    // recolour sprites for cups already on the shelf
    S.cups.forEach((c) => { c.spr = makeCupSprites(c.colorIdx, c.mold); });
    if (S.color) sprites = makeRoundSprites(S.colorIdx);
    S.dirty = true;
  }
  function makeCupSprites(ci, mi) {
    const col = F.COLORS[ci];
    return { bump: R.colorSprite(geo['bump' + mi], col), cup: R.colorSprite(geo['cup' + mi], col) };
  }
  function makeRoundSprites(ci) {
    return F.MOLDS.map((m, i) => makeCupSprites(ci, i));
  }

  // ------------------------------------------------------------------ phases
  function go(p) {
    S.phase = p;
    S.pt = 0;
    S.idle = 0;
    S.hintShown = false;
    S.dirty = true;
    const on = PH[p] && PH[p].enter;
    if (on) on();
  }
  const PH = {};
  PH.pick = {
    enter() {
      S.sheetMode = 'none';
      S.frameZ = G.frameUp;
      // slow device: render the sheet at a lower resolution from the next round on
      if (!QS.get('rs') && perf.n > 20 && perf.sheetMs > 14 && RS > 0.7) {
        RS = 0.75;
        W = R.buildWork(camM, RS, F.MOLDS, G.frameUp + 0.06);
        lastSheetKey = '';
      }
    },
    tap(x, y) { pickSheet(stackHit(x, y)); },
    auto() { pickSheet(-1); },
    hint() {
      const n = remainingColors().length;
      const k = Math.floor(n / 2);
      const pts = stackSheetPts(k, n);
      const c = camS.p((pts[2][0] + pts[3][0]) / 2 * 0.7 + (pts[0][0] + pts[1][0]) / 2 * 0.3, (pts[2][1] + pts[3][1]) / 2 * 0.7 + (pts[0][1] + pts[1][1]) / 2 * 0.3, 0);
      return { x: c[0], y: c[1], kind: 'tap' };
    },
  };
  PH.fly = {
    dur: 1.15,
    update(dt) {
      if (S.pt >= this.dur) {
        S.flying = null;
        sheet.reset(G.frameUp);
        S.sheetMode = 'flat';
        A.clamp();
        go('heatWait');
      }
    },
  };
  PH.heatWait = {
    tap() { go('lidClose'); },
    auto() { go('lidClose'); },
    hint() {
      const p = camM.p(...D.lidPt(0, G.lidLen, G.lidT1, G.lidOpen));
      return { x: p[0], y: p[1] + camM.s * 0.12, kind: 'tap' };
    },
  };
  PH.lidClose = {
    dur: 0.75,
    enter() { A.creak(); },
    update() {
      const t = U.clamp(S.pt / this.dur, 0, 1);
      S.lidA = 1 - t * t;
      if (S.pt >= this.dur) {
        S.lidA = 0;
        A.thunk();
        S.shake = 0.12;
        go('heating');
      }
    },
  };
  PH.heating = {
    dur: 3.4,
    enter() { A.humStart(); S.sheetMode = 'sim'; },
    update(dt) {
      const t = U.clamp(S.pt / this.dur, 0, 1);
      S.heat = U.sstep(0, 0.7, t);
      sheet.load = LOAD_HOT * U.sstep(0.25, 0.95, t);
      if (S.pt >= this.dur) {
        A.humStop();
        A.ding();
        go('lidOpen');
      }
    },
  };
  PH.lidOpen = {
    dur: 0.9,
    enter() { A.creak(); },
    update() {
      const t = U.clamp(S.pt / this.dur, 0, 1);
      S.lidA = U.easeInOut(t);
      if (S.pt >= this.dur) go('lowerWait');
    },
  };
  PH.lowerWait = {
    tap() { startLower(); },
    auto() { startLower(); },
    drag: true,
    hint() {
      const p = camM.p(-G.handleX, G.frameY0 - 0.16, S.frameZ);
      return { x: p[0], y: p[1], kind: 'down' };
    },
  };
  PH.lowering = {
    enter() { A.slide(); },
    update(dt) {
      const d = S.lowerDur || 1.3;
      const t = U.clamp(S.pt / d, 0, 1);
      S.frameZ = S.lowerFrom * (1 - U.easeInOut(t));
      sheet.load = LOAD_HOT + (LOAD_DRAPE - LOAD_HOT) * U.sstep(0.2, 0.9, t);
      if (S.pt >= d) {
        S.frameZ = 0;
        A.thunk();
        go('vacWait');
      }
    },
  };
  PH.vacWait = {
    tap() { go('vacuum'); },
    auto() { go('vacuum'); },
    hint() {
      const p = camM.p(G.buttonX, G.baseY0 - 0.07, G.panelZ);
      return { x: p[0], y: p[1], kind: 'tap' };
    },
  };
  PH.vacuum = {
    dur: 1.7,
    enter() {
      A.vacuum();
      sheet.fill(W, 'snap');
      S.sheetMode = 'vac';
      S.vacP = 0;
      S.btn = 1;
      S.snapped = false;
    },
    update(dt) {
      S.vacP = U.clamp((S.pt - 0.12) / 0.62, 0, 1);
      S.gauge = U.sstep(0.05, 0.6, S.pt) * 0.85;
      S.btn = S.pt < 0.25 ? 1 : Math.max(0.0, 1 - (S.pt - 0.25) * 3);
      if (!S.snapped && S.vacP > 0.62) {
        S.snapped = true;
        S.shake = 0.25;
        spawnSuction();
      }
      if (S.pt >= this.dur) go('cool');
    },
  };
  PH.cool = {
    dur: 1.1,
    enter() {
      S.sheetMode = 'formed';
      for (let i = 0; i < 14; i++) spawnSparkle(i);
    },
    update() {
      S.heat = Math.max(0, 1 - S.pt / this.dur);
      S.gauge = 0.85 * (1 - U.sstep(0.4, 1.1, S.pt));
      if (S.pt >= this.dur) go('release');
    },
  };
  PH.release = {
    dur: 1.0,
    enter() { A.slide(); },
    update() {
      const t = U.clamp(S.pt / this.dur, 0, 1);
      S.frameZ = 0.38 * U.easeInOut(t);
      if (S.pt >= this.dur) go('popWait');
    },
  };
  PH.popWait = {
    tap() { go('pop'); },
    auto() { go('pop'); },
    hint() {
      const m = F.MOLDS[0];
      const p = camM.p(m.cx, m.cy, S.frameZ + m.h);
      return { x: p[0], y: p[1], kind: 'tap' };
    },
  };
  PH.pop = {
    dur: 2.4,
    enter() {
      S.sheetMode = 'cut';
      S.sheetAlpha = 1;
      F.MOLDS.forEach((m, i) => {
        const slot = S.cups.length;
        S.cups.push({
          mold: i,
          colorIdx: S.colorIdx,
          spr: sprites ? sprites[i] : makeCupSprites(S.colorIdx, i),
          slot,
          t: -i * 0.18,
          state: 'fly',
          from: { x: m.cx, y: m.cy, z: S.frameZ },
          wob: 0,
        });
        A.pop(i);
      });
    },
    update(dt) {
      S.sheetAlpha = 1 - U.sstep(0.3, 1.0, S.pt);
      if (S.pt >= this.dur) {
        S.round++;
        if (S.round >= ROUNDS) go('finale');
        else go('reset');
      }
    },
  };
  PH.reset = {
    dur: 0.8,
    enter() { S.sheetMode = 'none'; S.heat = 0; },
    update() {
      const t = U.clamp(S.pt / this.dur, 0, 1);
      S.frameZ = 0.38 + (G.frameUp - 0.38) * U.easeInOut(t);
      if (S.pt >= this.dur) go('pick');
    },
  };
  PH.finale = {
    enter() {
      S.sheetMode = 'none';
      F.Finale.start(S, { Wc, Hc, DPR, geoCam: camM });
      A.chime();
    },
    update(dt) { F.Finale.update(dt); },
    tap(x, y) { F.Finale.tap(x, y); },
  };

  function remainingColors() {
    return F.COLORS.map((c, i) => i).filter((i) => S.used.indexOf(i) < 0);
  }
  function stackHit(x, y) {
    const rem = remainingColors();
    const n = rem.length;
    // test top-most first (higher index = drawn later = on top)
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
  function pickSheet(ci) {
    const rem = remainingColors();
    if (!rem.length) return;
    if (ci < 0 || rem.indexOf(ci) < 0) ci = rem[Math.floor(rem.length / 2)];
    const k = rem.indexOf(ci);
    const from = stackSheetPts(k, rem.length).map((p) => camS.p(p[0], p[1], p[2] + 0.02));
    S.used.push(ci);
    S.colorIdx = ci;
    S.color = F.COLORS[ci];
    lut = R.makeLUT(S.color);
    S.flying = { from, color: S.color };
    A.pick();
    A.whoosh(0.08);
    go('fly');
    // prepare container sprites while the sheet flies & heats
    sprites = null;
    setTimeout(() => { sprites = makeRoundSprites(ci); }, 30);
  }
  function startLower(fromDrag) {
    S.lowerFrom = S.frameZ;
    S.lowerDur = 1.3 * (S.frameZ / G.frameUp) + 0.15;
    go('lowering');
  }

  // ------------------------------------------------------------------ particles
  function spawnSparkle(i) {
    const m = F.MOLDS[i % 2];
    const a = Math.random() * Math.PI * 2, r = Math.random() * 0.3;
    S.particles.push({ kind: 'spark', x: m.cx + Math.cos(a) * r, y: m.cy + Math.sin(a) * r * 0.8, z: m.h + 0.02, t: -Math.random() * 0.6, life: 0.9, rot: Math.random() });
  }
  function spawnAirStreak() {
    // short lines rushing towards the platen edges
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
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    A.unlock();
    const [x, y] = toLocal(e);
    S.idle = 0;
    S.lastTap = { x, y, t: S.time };
    // tapping a finished container makes it wiggle (anytime)
    if (S.phase !== 'finale' && tapCup(x, y)) return;
    const ph = PH[S.phase];
    if (!ph) return;
    if (ph.drag) {
      S.drag = { x0: x, y0: y, z0: S.frameZ, moved: false, id: e.pointerId };
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      return;
    }
    if (ph.tap) ph.tap(x, y);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!S.drag || e.pointerId !== S.drag.id) return;
    const [x, y] = toLocal(e);
    const dy = y - S.drag.y0;
    if (Math.abs(dy) > 8) S.drag.moved = true;
    if (S.drag.moved && S.phase === 'lowerWait') {
      const z = U.clamp(S.drag.z0 - Math.max(0, dy) / (camM.s * camM.cp), 0, G.frameUp);
      S.frameZ = z;
      sheet.load = LOAD_DRAPE + (LOAD_HOT - LOAD_DRAPE) * (z / G.frameUp);
      S.idle = 0;
      if (z <= 0.001) { S.drag = null; startLower(true); }
    }
  });
  const endDrag = (e) => {
    if (!S.drag || (e && e.pointerId !== S.drag.id)) return;
    S.drag = null;
    if (S.phase === 'lowerWait') startLower(true);
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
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
        A.note(c.slot + c.colorIdx);
        return true;
      }
    }
    return false;
  }

  // ------------------------------------------------------------------ update
  function update(dt) {
    S.time += dt;
    S.pt += dt;
    if (!S.drag) S.idle += dt;
    const ph = PH[S.phase];
    if (ph) {
      if (ph.update) ph.update(dt);
      if (ph.auto && S.idle > AUTO_DELAY && S.phase !== 'finale') {
        S.idle = 0;
        ph.auto();
      }
    }
    // sheet physics
    if (S.sheetMode === 'sim') {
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
    if (S.shake > 0) S.shake = Math.max(0, S.shake - dt);
    if (S.phase !== 'vacuum' && S.btn > 0) S.btn = Math.max(0, S.btn - dt * 3);
  }

  // ------------------------------------------------------------------ draw
  let lastSheetKey = '';
  function renderSheetIfNeeded() {
    if (S.sheetMode === 'none' || !lut) return false;
    const mode = S.sheetMode;
    // the image only changes when the surface, the light from the heater or the fade changes
    let key = mode + S.lidA.toFixed(3) + S.heat.toFixed(2);
    if (mode === 'flat') key += S.frameZ.toFixed(3);
    else if (mode === 'sim') key += sheet.vmax > 0.003 ? S.time : 'rest' + S.frameZ.toFixed(4) + sheet.load.toFixed(1);
    else if (mode === 'vac') key += S.vacP.toFixed(4);
    else key += S.frameZ.toFixed(4) + S.sheetAlpha.toFixed(3);
    if (key === lastSheetKey && !S.dirty) return true;
    if (mode === 'flat') { sheet.frameZ = S.frameZ; sheet.reset(S.frameZ); sheet.fill(W, 'flat'); }
    else if (mode === 'sim') sheet.fill(W, 'sim');
    else if (mode === 'vac') sheet.fill(W, 'vac', S.vacP);
    else sheet.fill(W, 'formed', S.frameZ);
    lastSheetKey = key;
    R.setHeater(1 - S.lidA, S.heat, G.hingeZ + G.lidT0);
    const t0 = performance.now();
    R.renderSheet(W, {
      lut,
      color: S.color,
      alpha: mode === 'cut' ? S.sheetAlpha : 1,
      cutR: mode === 'cut' ? F.CUT : 0,
      lightZ: mode === 'sim' ? Math.max(S.frameZ - 0.08, 0) : S.frameZ,
      frameZ: S.frameZ,
      heatGlow: S.heat * (mode === 'sim' || mode === 'vac' ? 1 : 0.5),
    });
    const ms = performance.now() - t0;
    perf.sheetMs = perf.sheetMs * 0.9 + ms * 0.1;
    perf.n++;
    return true;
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
    // molds sparkle at the very start
    if (renderSheetIfNeeded()) R.drawSheet(ctx, W);
    // heat shimmer after lid opens
    if (S.heat > 0.05 && (S.phase === 'lidOpen' || S.phase === 'lowerWait' || S.phase === 'lowering')) drawShimmer();
    // frame
    D.drawFrame(ctx, camM, S.frameZ, {});
    baseT();
    // panel parts
    const glow = S.phase === 'vacWait' ? 0.5 + 0.5 * Math.sin(S.time * 6) : 0;
    D.drawPanel(ctx, camM, S.btn, glow, S.gauge, S.heat > 0.05 ? 1 : 0, S.time);
    baseT();
    // lid glow & lid
    D.drawLidGlow(ctx, camM, 1 - S.lidA, S.heat);
    D.drawLid(ctx, camM, G.lidOpen * S.lidA, S.heat * (1 - S.lidA * 0.2), S.time);
    baseT();
    // particles in machine space
    drawParticles();
    // stack
    drawStack();
    // flying sheet
    if (S.flying) drawFlyingSheet();
    // cups
    drawCups();
    // hint
    drawHint();
    if (S.phase === 'finale') F.Finale.draw(ctx, DPR);
    if (DEBUG) drawDebug();
  }

  function drawShimmer() {
    const a = S.heat * 0.18 * (S.phase === 'lowering' ? 1 - S.pt : 1);
    if (a <= 0) return;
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
    // shadow
    for (let k = 0; k < n; k++) {
      const pts = stackSheetPts(k, n, pickPulse);
      D.plasticQuad(ctx, camS, pts, F.COLORS[rem[k]], 1);
    }
  }
  function drawFlyingSheet() {
    const f = S.flying;
    const t = U.clamp(S.pt / PH.fly.dur, 0, 1);
    const e = U.easeInOut(t);
    const to = [[-1.02, -0.62], [1.02, -0.62], [1.02, 0.62], [-1.02, 0.62]].map((p) => camM.p(p[0], p[1], G.frameUp));
    const arc = Math.sin(t * Math.PI) * camM.s * 0.35;
    const pts = f.from.map((p, i) => [p[0] + (to[i][0] - p[0]) * e, p[1] + (to[i][1] - p[1]) * e - arc]);
    // screen-space plastic quad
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

  function drawCups() {
    const k0 = 1 / DPR;
    const kShelf = camH.s / camM.s / DPR;
    for (const c of S.cups) {
      if (c.t < 0) {
        continue;
      }
      if (c.state === 'shelf') {
        const p = cupScreen(c);
        const w = c.wob;
        const sq = 1 + Math.sin(c.t * 18) * 0.08 * w;
        drawCupShadow(c, p, kShelf);
        R.drawSprite(ctx, c.spr.cup, p[0], p[1], kShelf / sq, kShelf * sq);
        continue;
      }
      // flight: lift -> flip -> arc to shelf
      const m = F.MOLDS[c.mold];
      const T = c.t;
      const start = camM.p(c.from.x, c.from.y, c.from.z);
      if (T < 0.55) {
        const u = T / 0.55;
        const lift = U.easeOut(u) * camM.s * 0.35;
        const flip = Math.cos(u * Math.PI); // 1 -> -1
        const spr = flip > 0 ? c.spr.bump : c.spr.cup;
        // turn over about the horizontal axis; edge-on it still shows the wall height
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
      void m;
    }
  }
  function drawCupShadow(c, p, k) {
    const col = F.COLORS[c.colorIdx].target;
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
    void k;
  }

  function drawParticles() {
    for (const p of S.particles) {
      if (p.t < 0) continue;
      const u = p.t / p.life;
      if (p.kind === 'spark') {
        const q = camM.p(p.x, p.y, p.z + S.frameZ);
        D.sparkle(ctx, q[0], q[1], camM.s * 0.07 * Math.sin(u * Math.PI), 0.9 * Math.sin(u * Math.PI), p.rot + u);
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
      }
    }
  }

  function drawHint() {
    const ph = PH[S.phase];
    if (!ph || !ph.hint) return;
    const delay = S.round === 0 && S.phase === 'pick' ? 1.0 : HINT_DELAY;
    if (S.idle < delay || S.drag) return;
    const h = ph.hint();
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
      // arrow trail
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
    ctx.fillRect(4, 4, 330, 54);
    ctx.fillStyle = '#fff';
    ctx.font = '12px monospace';
    ctx.fillText(S.phase + ' pt=' + S.pt.toFixed(2) + ' round=' + S.round + ' idle=' + S.idle.toFixed(1), 10, 20);
    ctx.fillText('sheet ' + perf.sheetMs.toFixed(1) + 'ms frame ' + perf.frameMs.toFixed(1) + 'ms RS=' + RS + ' W=' + (W ? W.BW + 'x' + W.BH : ''), 10, 36);
    ctx.fillText('build ' + JSON.stringify(perf.build), 10, 52);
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
    tap: (x, y) => { const ph = PH[S.phase]; if (ph && ph.tap) ph.tap(x, y); else if (ph && ph.drag) startLower(); },
    perf: () => perf,
    step: (sec, fps) => { fps = fps || 60; for (let i = 0; i < sec * fps; i++) update(1 / fps); draw(); },
    cams: { camM, camS, camH },
    sheet: () => sheet,
    hint: () => (PH[S.phase] && PH[S.phase].hint ? PH[S.phase].hint() : null),
  };

  layout();
  go('pick');
  if (!QS.has('manual')) requestAnimationFrame(frame);
})();
