// f74 磁性流体 — 入力・磁石の動き・遊びの分岐（成功／いまいち／失敗となおし／イタズラ）・おまかせ演出・描画ループ
(function () {
  'use strict';
  const F74 = window.F74;
  const params = new URLSearchParams(location.search);
  const DEBUG = params.has('debug');
  if (params.has('reset')) F74.Book.reset();
  const FX = F74.FX,
    UI = F74.UI,
    Book = F74.Book,
    Scene = F74.Scene;

  const bg = document.getElementById('bg'),
    uic = document.getElementById('ui'),
    fg = document.getElementById('fg');
  const bctx = bg.getContext('2d'),
    uctx = uic.getContext('2d'),
    fctx = fg.getContext('2d');

  const sim = new F74.Sim(+params.get('n') || 224);
  const ren = new F74.Renderer();
  let view, front, dpr;
  let dprCap = 2;
  let q = +params.get('q') || 0.56;
  const qFixed = params.has('q');
  const Q_MIN = 0.36,
    Q_MAX = 0.9;

  function snd(name, a) {
    try {
      const S = F74.Sound && F74.Sound.fx;
      if (S && S[name]) S[name](a);
    } catch (e) {}
  }

  // ---------- 磁石 ----------
  // x,y = 真下の液面の位置、zb = 液面から磁石の底までの高さ、zA = ねらいの高さ
  const H_MAG = 0.13;
  const Z_START = 0.93,
    Z_REST = 0.96,
    Z_AUTO = 0.47,
    Z_JUMP = 0.3, // これより近づけると液が磁石に飛びつく
    Z_DANGER = 0.39; // ここから液が背伸びして震える（もうすぐ飛びつく合図）
  const HOLD = 2.2, // 指を離してから磁石がその場にとどまる時間
    PARK_HOLD = 9; // 置いた予備の磁石がとどまる時間
  function newMag(id) {
    return {
      id: id,
      x: 0.34,
      y: 0.18,
      zb: Z_START,
      zt: Z_START + H_MAG,
      zA: Z_START,
      hx: 0.24,
      hy: 0.065,
      rr: 0.021,
      ang: 0,
      angT: 0,
      spin: 0,
      om: 0,
      vx: 0,
      vy: 0,
      str: 1,
      stuck: 0,
      ball: null,
      tx: 0.34,
      ty: 0.18,
      state: 'main',
      pressing: false,
      lastPress: -99,
      bob: 0,
      bobV: 0,
      yank: 0,
      hidden: false,
      tag: null,
      ptr: null,
      tapN: 0,
      tapT: 0,
      dripT: 3,
      shx: 0,
      shy: 0,
      stuckEp: false,
      rotAcc: 0,
      snapO: null,
      snapA: 0,
      descV: 0,
      lx: 0,
      ly: 0,
      la: 0,
      zPrev: Z_START,
      zVel: 0,
      jolt: 0,
    };
  }
  const M0 = newMag(0);
  const M1 = newMag(1);
  M1.state = 'tray';
  M1.hidden = true;
  M1.str = 0;
  M1.tag = '#d0473a';
  M1.zb = M1.zA = 1.2;
  const mags = [M0, M1];

  let time = 0;
  let lastInput = 0;
  let everTouched = false;
  let quietUntil = 0;
  let autoOn = false,
    autoT = 0,
    autoKind = 'wander',
    autoCount = 0,
    autoFrom = { x: 0, y: 0 };
  const AUTO_SEQ = ['wander', 'spin', 'duo', 'pulse'];

  // ゲームの状態
  const st = { uiDirty: true, flying: {}, trayCoat: 0, trayBalls: 3, spareHome: true };
  const ptrs = new Map();
  const carried = new Map(); // pointerId -> {kind:'ball'|'spare', x, y, coat}
  const tapTimes = [];
  let beatCount = 0,
    beatIdx = 0;
  const knockTimes = [];
  let lastTearSeen = 0;
  let wallEp = false;
  let creepT = 0,
    strainT = 0,
    slideT = 0;
  const lastOut = {};
  const outLog = [];
  const ev = { stable: 0, done: false, x: 0, y: 0, zb: 0 };
  let fallingBalls = 0;

  // ---------- レイアウト ----------
  function resize() {
    const W = Math.max(200, window.innerWidth),
      H = Math.max(200, window.innerHeight);
    dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    for (const c of [bg, uic, fg]) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
      c.style.width = W + 'px';
      c.style.height = H + 'px';
    }
    view = new F74.View(W, H);
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    Scene.drawBackground(bctx, view);
    front = Scene.buildFront(view, dpr);
    UI.layout(W, H);
    st.uiDirty = true;
    setupRenderer();
    prevDirty = [];
    fctx.setTransform(1, 0, 0, 1, 0, 0);
    fctx.clearRect(0, 0, fg.width, fg.height);
  }
  function setupRenderer() {
    ren.setup(view, q);
    ren.bindSim(sim);
  }

  // ---------- 結果（スタンプ帳） ----------
  function scr(x, y, z) {
    return { x: view.px(x, y, z), y: view.py(x, y, z) };
  }
  // おまかせ演出の名残りで、さわっていない結果がつかないように
  const QUIET = { bridge: 1, swirl: 1, tear: 1, hedgehog: 1, snap: 1 };
  function outcome(id, sx, sy, cool) {
    if (QUIET[id] && time < quietUntil) return false;
    if (lastOut[id] !== undefined && time - lastOut[id] < (cool || 6)) return false;
    lastOut[id] = time;
    const r = Book.hit(id);
    outLog.push({ id: id, t: +time.toFixed(2), fresh: r.fresh });
    if (r.fresh) {
      FX.fly(id, sx, sy, st);
      snd('found');
    } else {
      const i = Book.OUT.findIndex((o) => o.id === id);
      const p = UI.slotPos(i);
      FX.glint(p.x, p.y, 16, 0.1);
    }
    if (r.complete) finale();
    st.uiDirty = true;
    return true;
  }
  function finale() {
    // ぜんぶ見つけた：星がふりそそぐ
    const W = view.W,
      H = view.H;
    for (let k = 0; k < 24; k++) FX.glint(Math.random() * W, Math.random() * H * 0.8, 14 + Math.random() * 16, 1.2 + k * 0.08);
    setTimeout(() => {
      FX.rate(W * 0.5, H * 0.3, 3);
      snd('fanfare');
    }, 1300);
  }

  // ---------- 入力の当たり判定 ----------
  function clampDish(p, r) {
    const l = Math.hypot(p.x, p.y);
    if (l > r) {
      p.x *= r / l;
      p.y *= r / l;
    }
    return p;
  }
  function magnetHit(sx, sy) {
    for (const m of [M1, M0]) {
      if (m.hidden || m.state === 'tray' || m.state === 'carry') continue;
      const b = Scene.magnetBox(view, m);
      const pad = 26;
      if (sx > b[0] - pad && sx < b[2] + pad && sy > b[1] - pad && sy < b[3] + pad) return m;
      // 持ち手の棒
      const X = view.px(m.x, m.y, m.zt);
      if (Math.abs(sx - X) < 22 && sy < b[1] && sy > b[1] - view.S * 0.5) return m;
    }
    return null;
  }
  function ballHit(sx, sy) {
    const R = Math.max(26, view.S * 0.085);
    let best = null,
      bd = R;
    for (const B of sim.balls) {
      const p = scr(B.x, B.y, 0.05);
      const d = Math.hypot(sx - p.x, sy - p.y);
      if (d < bd) {
        bd = d;
        best = B;
      }
    }
    return best;
  }
  function classify(sx, sy) {
    if (UI.hitStamps(sx, sy)) return 'stamps';
    if (UI.hitTray(sx, sy)) return 'tray';
    if (M1.state === 'tray' && UI.hitSpare(sx, sy)) return 'spare';
    if (ballHit(sx, sy)) return 'ball';
    if (magnetHit(sx, sy)) return 'mag';
    const p = view.unproject(sx, sy, 0);
    const r = Math.hypot(p.x, p.y);
    if (r < 0.93) return 'dish';
    if (r < 1.3) return 'glass';
    return 'table';
  }
  function groundAt(sx, sy) {
    // 指先より少し奥（画面では上）に山ができるようにして、指で隠れにくくする
    return view.unproject(sx, sy - view.S * 0.07, 0);
  }
  function ctrlOf(m) {
    return m === M1 && M1.state === 'snapped' ? M0 : m;
  }
  function setTarget(P, sx, sy) {
    const m = P.mag;
    if (!m) return;
    if (P.mode === 'rel') {
      const p = view.unproject(sx, sy, 0);
      m.tx = P.anchorMag.x + (p.x - P.anchor.x);
      m.ty = P.anchorMag.y + (p.y - P.anchor.y);
    } else {
      const p = groundAt(sx, sy);
      m.tx = p.x;
      m.ty = p.y;
    }
    const t = clampDish({ x: m.tx, y: m.ty }, 0.86);
    m.tx = t.x;
    m.ty = t.y;
  }
  function grab(P, m, mode, sx, sy) {
    m = ctrlOf(m);
    if (m.ptr !== null && m.ptr !== P.id) {
      const o = ptrs.get(m.ptr);
      if (o) o.mag = null;
    }
    P.mag = m;
    m.ptr = P.id;
    P.mode = mode;
    P.anchor = view.unproject(sx, sy, 0);
    P.anchorMag = { x: m.x, y: m.y };
    m.pressing = true;
    if (m.state === 'parked') m.state = 'held';
    setTarget(P, sx, sy);
  }

  // ---------- ポインタ ----------
  function onDown(e) {
    e.preventDefault();
    try {
      fg.setPointerCapture(e.pointerId);
    } catch (err) {}
    F74.Sound && F74.Sound.unlock();
    const sx = e.clientX,
      sy = e.clientY;
    const P = {
      id: e.pointerId,
      x: sx,
      y: sy,
      x0: sx,
      y0: sy,
      t0: time,
      zone: classify(sx, sy),
      mag: null,
      mode: 'abs',
      vx: 0,
      vy: 0,
      lt: performance.now(),
      hist: [{ x: sx, y: sy, t: performance.now() }],
    };
    ptrs.set(e.pointerId, P);
    touchInput();
    const p = view.unproject(sx, sy, 0);
    switch (P.zone) {
      case 'stamps': {
        const S = UI.L.stamps;
        const c = Math.floor((sx - S.x) / S.cell),
          r = Math.floor((sy - S.y) / S.cell);
        const i = r * S.cols + c;
        if (i >= 0 && i < Book.OUT.length && Book.has(Book.OUT[i].id)) {
          const sp = UI.slotPos(i);
          FX.glint(sp.x, sp.y, 20, 0);
          snd('clink');
        }
        break;
      }
      case 'tray':
        if (st.trayBalls > 0) {
          carried.set(P.id, { kind: 'ball', x: sx, y: sy, coat: st.trayCoat > 0 ? 1 : 0 });
          if (st.trayCoat > 0) st.trayCoat--;
          snd('clink');
        }
        break;
      case 'spare':
        M1.state = 'carry';
        M1.hidden = true;
        carried.set(P.id, { kind: 'spare', x: sx, y: sy });
        st.spareHome = false;
        st.uiDirty = true;
        snd('tok');
        break;
      case 'ball': {
        const B = ballHit(sx, sy);
        if (B) {
          sim.removeBall(B);
          carried.set(P.id, { kind: 'ball', x: sx, y: sy, coat: 1 });
          snd('clink');
        }
        break;
      }
      case 'mag':
        grab(P, magnetHit(sx, sy), 'rel', sx, sy);
        break;
      case 'dish': {
        if (M0.ptr === null) grab(P, M0, 'abs', sx, sy);
        else if (M1.state === 'tray') {
          // 2本目の指：予備の磁石が飛んでくる
          bringSpare(groundAt(sx, sy));
          grab(P, M1, 'abs', sx, sy);
        } else if (M1.state !== 'snapped' && M1.ptr === null) grab(P, M1, 'abs', sx, sy);
        break;
      }
      case 'glass':
        knockGlass(p.x, p.y, sx, sy);
        P.lastG = p;
        break;
      case 'table':
        // 机をたたくと、磁石がひとつ上がる
        M0.zA = Math.min(Z_REST, M0.zA + 0.12);
        if (M1.state !== 'tray' && M1.state !== 'snapped') M1.zA = Math.min(Z_REST, M1.zA + 0.12);
        FX.ring(sx, sy, '255,250,240');
        snd('tok');
        break;
    }
  }
  function onMove(e) {
    const P = ptrs.get(e.pointerId);
    if (!P) return;
    e.preventDefault();
    const sx = e.clientX,
      sy = e.clientY;
    const now = performance.now();
    const dtm = Math.max(1, now - P.lt);
    const k = Math.min(1, dtm / 40);
    P.vx += ((sx - P.x) / dtm - P.vx) * k;
    P.vy += ((sy - P.y) / dtm - P.vy) * k;
    P.lt = now;
    P.x = sx;
    P.y = sy;
    P.hist.push({ x: sx, y: sy, t: now });
    while (P.hist.length > 2 && now - P.hist[0].t > 220) P.hist.shift();
    lastInput = time;
    const C = carried.get(P.id);
    if (C) {
      C.x = sx;
      C.y = sy;
      if (C.kind === 'spare') {
        const p = view.unproject(sx, sy, 0);
        if (Math.hypot(p.x, p.y) < 0.9) {
          // 皿の上に来たら、ぶら下がった磁石になる
          carried.delete(P.id);
          bringSpare(groundAt(sx, sy));
          M1.zb = M1.zA = 0.8;
          grab(P, M1, 'abs', sx, sy);
        }
      }
      return;
    }
    if (P.mag) setTarget(P, sx, sy);
    else if (P.zone === 'glass') {
      const p = view.unproject(sx, sy, 0);
      const r = Math.hypot(p.x, p.y);
      if (r > 0.85 && r < 1.4 && P.lastG) {
        const d = Math.hypot(p.x - P.lastG.x, p.y - P.lastG.y);
        const moved = sim.rub(p.x, p.y, d * 1.1);
        if (moved > 0.003 && time - slideT > 0.35) {
          slideT = time;
          snd('slide');
        }
        P.lastG = p;
      }
    }
  }
  function onUp(e) {
    const P = ptrs.get(e.pointerId);
    if (!P) return;
    ptrs.delete(e.pointerId);
    const dur = time - P.t0;
    const travel = Math.hypot(P.x - P.x0, P.y - P.y0);
    const isTap = dur < 0.3 && travel < 18;
    const C = carried.get(P.id);
    if (C) {
      carried.delete(P.id);
      const p = view.unproject(C.x, C.y - 30, 0);
      if (C.kind === 'ball') {
        if (Math.hypot(p.x, p.y) < 0.86) dropBall(p.x, p.y, C.coat);
        else {
          if (C.coat) st.trayCoat++;
          snd('clink');
        }
      } else if (C.kind === 'spare') {
        M1.state = 'tray';
        st.spareHome = true;
        st.uiDirty = true;
      }
      touchInput();
      return;
    }
    const m = P.mag;
    if (m && m.ptr === P.id) {
      m.ptr = null;
      m.pressing = false;
      m.lastPress = time;
      if (m === M1 && M1.state === 'held') M1.state = 'parked';
      // さっと上へはらう → 磁石を勢いよく引き上げる（ぴょん）
      const h = P.hist;
      let up = 0,
        hs = 0;
      if (h.length >= 2) {
        up = h[0].y - h[h.length - 1].y;
        hs = up / Math.max(16, h[h.length - 1].t - h[0].t);
      }
      if ((P.vy < -0.6 || hs > 0.5) && up > 45 && dur < 1.5) yank(m);
      else if (isTap) {
        if (P.zone === 'dish') dishTap(m);
        else if (P.zone === 'mag') magTap(m);
      }
    } else if (isTap && P.zone === 'mag') {
      const mm = magnetHit(P.x, P.y);
      if (mm) magTap(ctrlOf(mm));
    }
    touchInput();
  }
  function touchInput() {
    lastInput = time;
    everTouched = true;
    if (autoOn) stopAuto();
  }
  fg.addEventListener('pointerdown', onDown, { passive: false });
  fg.addEventListener('pointermove', onMove, { passive: false });
  fg.addEventListener('pointerup', onUp);
  fg.addEventListener('pointercancel', onUp);
  fg.addEventListener('lostpointercapture', onUp);
  fg.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

  // ---------- 操作ごとの効き方 ----------
  // 皿をトンとたたく：磁石がそこへ行き、ひとつ下がる。
  // 速い連打 → 急に近づく（でこぼこ・やりすぎ）。山があるときは、たたくたびにはずむ。リズムよくたたくとダンス
  function dishTap(m) {
    const gap = tapTimes.length ? time - tapTimes[tapTimes.length - 1] : 9;
    tapTimes.push(time);
    if (tapTimes.length > 6) tapTimes.shift();
    const n = tapTimes.length;
    let rhythm = false;
    if (n >= 3) {
      const iv = [tapTimes[n - 1] - tapTimes[n - 2], tapTimes[n - 2] - tapTimes[n - 3]];
      const mn = Math.min(iv[0], iv[1]),
        mx = Math.max(iv[0], iv[1]);
      rhythm = mn > 0.26 && mx < 1.0 && mx / mn < 1.55;
    }
    const formed = sim.erupted >= 8 && m.zb < 0.66 && !m.stuck;
    let notch;
    if (gap < 0.25) {
      notch = 0.07;
      beatCount = 0;
    } else if (formed) {
      // はずませる
      m.bobV -= 1.25;
      notch = rhythm ? 0 : 0.02;
      if (rhythm) {
        beatCount++;
        snd('beat', beatIdx++);
        const s = scr(m.x, m.y, m.zt);
        FX.note(s.x + 30, s.y - 10, (beatIdx * 47) % 360);
        if (beatCount >= 4) outcome('dance', s.x, s.y, 10);
      } else beatCount = 0;
    } else {
      notch = 0.06;
      beatCount = 0;
    }
    m.zA -= notch;
    const floor = m.stuck > 0.05 ? 0.45 : 0.2;
    if (m.zA < floor) m.zA = floor;
  }
  // 磁石をトンとたたく：くるっと回る（2回で半回転／はなす、3回以上でぐるぐる）。
  // 液や玉がくっついているときは、たたき落とす
  function magTap(m) {
    if (m.stuck > 0.02 || m.ball) {
      knockOff(m, 0.34);
      return;
    }
    m.tapN++;
    m.tapT = time;
  }
  function resolveTaps(m) {
    if (m.tapN === 0 || time - m.tapT < 0.32) return;
    const n = m.tapN;
    m.tapN = 0;
    if (n === 1) {
      m.angT += Math.PI / 2;
      snd('whirl', 1);
    } else if (n === 2) {
      if (m === M0 && M1.state === 'snapped') unsnap();
      else {
        m.angT += Math.PI;
        snd('whirl', 2);
      }
    } else {
      m.spin = Math.min(10, 2.6 + 1.6 * (n - 3));
      snd('whirl', 3);
    }
  }
  // くっついた液・玉を落とす
  function knockOff(m, amt) {
    m.jolt = 0.25;
    if (m.ball) {
      const ca = Math.cos(m.ang),
        sa = Math.sin(m.ang);
      const bx = m.x + m.ball.lx * ca,
        by = m.y + m.ball.lx * sa;
      m.ball = null;
      fallingBalls++;
      FX.drop(bx, by, m.zb - 0.06, m.vx * 0.3, m.vy * 0.3, 0, 0.055, () => {
        fallingBalls--;
        landBall(bx, by, 1);
      }, { ball: true, coat: 1 });
      snd('clink');
      return;
    }
    if (m.stuck <= 0) return;
    const a = Math.min(m.stuck, amt);
    m.stuck -= a;
    if (m.stuck < 0.02) m.stuck = 0;
    const n = 1 + Math.round(a * 8);
    for (let k = 0; k < n; k++) {
      const u = (Math.random() * 2 - 1) * m.hx * 0.8;
      const x = m.x + u * Math.cos(m.ang),
        y = m.y + u * Math.sin(m.ang);
      FX.drop(x, y, m.zb - 0.03, m.vx * 0.4 + (Math.random() - 0.5) * 0.2, m.vy * 0.4 + (Math.random() - 0.5) * 0.2, -0.1 - Math.random() * 0.3, 0.014 + Math.random() * 0.012);
    }
    snd('tok');
  }
  // さっと引き上げる：突起がぴょんと伸びて、先からしずくが飛ぶ
  function yank(m) {
    m.zA = Math.min(Z_REST, m.zA + 0.34);
    m.yank = 0.35;
    const si = srcIndexOf(m);
    if (sim.erupted >= 8 && m.zb < 0.72 && si >= 0) {
      const idx = [];
      for (let i = 0; i < sim.ns; i++) if (sim.er[i] && sim.dom[i] === si) idx.push(i);
      idx.sort((a, b) => sim.hs[b] - sim.hs[a]);
      for (const i of idx) sim.av[i] += 2.6;
      const nd = Math.min(12, idx.length);
      for (let k = 0; k < nd; k++) {
        const i = idx[k];
        const z = sim.heightAt(sim.px[i], sim.py[i]) + 0.01;
        FX.drop(sim.px[i], sim.py[i], z, (Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.35, 0.8 + Math.random() * 0.8, 0.01 + Math.random() * 0.01);
      }
      const s = scr(m.x, m.y, 0.1);
      outcome('jump', s.x, s.y);
      snd('boing');
    }
  }
  // ガラスをたたく：波が立つ。壁に張り付いた液がずり落ちる。何回もたたくとじゃぶじゃぶ
  function knockGlass(x, y, sx, sy) {
    const moved = sim.knock(x, y, 1);
    knockTimes.push(time);
    while (knockTimes.length && time - knockTimes[0] > 2.6) knockTimes.shift();
    FX.ring(sx, sy, '230,245,255');
    snd('knock', 1 - sim.slA * 6 - sim.wallFrac * 0.8);
    if (moved > 0.05) setTimeout(() => snd('slide'), 90);
    if (knockTimes.length >= 4) {
      const s = scr(0, 0, 0.05);
      outcome('slosh', s.x, s.y);
    }
  }
  // 鉄の玉を落とす
  function dropBall(x, y, coat) {
    fallingBalls++;
    FX.drop(x, y, 0.42, 0, 0, -0.3, 0.055, () => {
      fallingBalls--;
      landBall(x, y, coat);
    }, { ball: true, coat: coat });
  }
  function landBall(x, y, coat) {
    const B = sim.addBall(x, y);
    snd('plop');
    void coat;
    // 磁石がもう近くにあると、玉はすぐに磁石へ飛びつく（順番で結果が変わる）
    if (sim.fieldMags(x, y) > 1.9) {
      const m = nearestMag(x, y);
      if (m && !m.ball) setTimeout(() => ballJump(B, m), 160);
    }
  }
  function nearestMag(x, y) {
    let best = null,
      bd = 9;
    for (const m of mags) {
      if (m.str <= 0 || m.zb > 1.2) continue;
      const d = Math.hypot(m.x - x, m.y - y);
      if (d < bd) {
        bd = d;
        best = m;
      }
    }
    return best;
  }
  function ballJump(B, m) {
    if (sim.balls.indexOf(B) < 0 || m.ball) return;
    sim.removeBall(B);
    const ca = Math.cos(m.ang),
      sa = Math.sin(m.ang);
    let lx = (B.x - m.x) * ca + (B.y - m.y) * sa;
    lx = Math.max(-m.hx * 0.7, Math.min(m.hx * 0.7, lx));
    m.ball = { lx: lx };
    FX.column(m);
    snd('clink');
    const s = scr(m.x, m.y, m.zb);
    outcome('ballmag', s.x, s.y);
  }
  // 予備の磁石を出す
  function bringSpare(p) {
    const t = clampDish({ x: p.x, y: p.y }, 0.86);
    M1.state = 'held';
    M1.hidden = false;
    M1.str = 1;
    M1.x = M1.tx = t.x;
    M1.y = M1.ty = t.y;
    M1.zb = M1.zA = 0.85;
    M1.ang = M1.angT = Math.round(M0.ang / (Math.PI / 2)) * (Math.PI / 2) + (Math.random() < 0.5 ? Math.PI / 2 : 0);
    M1.stuck = 0;
    M1.ball = null;
    M1.lastPress = time;
    st.spareHome = false;
    st.uiDirty = true;
    snd('tok');
  }
  function returnSpare() {
    if (M1.ball) {
      knockOff(M1, 1);
    }
    if (M1.stuck > 0) knockOff(M1, 1);
    M1.state = 'tray';
    M1.hidden = true;
    M1.str = 0;
    M1.ptr = null;
    M1.pressing = false;
    st.spareHome = true;
    st.uiDirty = true;
  }
  // 2本の磁石がくっつく形を決める（M0 から見た M1 の位置と向き）
  function snapConfig() {
    const ca = Math.cos(M0.ang),
      sa = Math.sin(M0.ang);
    const ex = M1.x - M0.x,
      ey = M1.y - M0.y;
    const rx = ex * ca + ey * sa,
      ry = -ex * sa + ey * ca;
    let dA = (((M1.ang - M0.ang) % Math.PI) + Math.PI) % Math.PI;
    if (dA > Math.PI / 2) dA -= Math.PI;
    const hx = M0.hx,
      hy = M0.hy;
    let O, A, kind;
    if (Math.abs(dA) < Math.PI / 4) {
      A = 0;
      if (Math.abs(rx) > Math.abs(ry) * 2.5) {
        O = [Math.sign(rx) * 2 * hx, 0];
        kind = 'line';
      } else {
        O = [0, (Math.sign(ry) || 1) * 2 * hy];
        kind = 'wide';
      }
    } else {
      A = Math.PI / 2;
      if (Math.abs(rx) > hx * 0.75) {
        O = [Math.sign(rx) * (hx + hy), 0];
        kind = 'T';
      } else {
        O = [0, (Math.sign(ry) || 1) * (hy + hx)];
        kind = 'cross';
      }
    }
    const wx = M0.x + O[0] * ca - O[1] * sa,
      wy = M0.y + O[0] * sa + O[1] * ca;
    // 目標の角度は今の向きに近いほう
    let ta = M0.ang + A;
    while (ta - M1.ang > Math.PI / 2) ta -= Math.PI;
    while (ta - M1.ang < -Math.PI / 2) ta += Math.PI;
    return { O: O, A: ta - M0.ang, x: wx, y: wy, ang: ta, kind: kind, gap: Math.hypot(wx - M1.x, wy - M1.y) };
  }
  function doSnap(c) {
    M1.state = 'snapped';
    M1.snapO = c.O;
    M1.snapA = c.A;
    M1.kind = c.kind;
    if (M1.ptr !== null) {
      const P = ptrs.get(M1.ptr);
      M1.ptr = null;
      if (P && M0.ptr === null) grab(P, M0, 'rel', P.x, P.y);
      else if (P) P.mag = null;
    }
    M1.pressing = false;
    snd('click');
    const s = scr(M0.x, M0.y, M0.zt);
    FX.glint(s.x, s.y, 16, 0);
    outcome('snap', s.x, s.y, 3);
  }
  function unsnap() {
    if (M1.state !== 'snapped') return;
    const ca = Math.cos(M0.ang),
      sa = Math.sin(M0.ang);
    const O = M1.snapO;
    M1.state = 'parked';
    M1.tx = M0.x + O[0] * 1.9 * ca - O[1] * 1.9 * sa;
    M1.ty = M0.y + O[0] * 1.9 * sa + O[1] * 1.9 * ca;
    const t = clampDish({ x: M1.tx, y: M1.ty }, 0.86);
    M1.tx = t.x;
    M1.ty = t.y;
    M1.lastPress = time;
    M1.noSnap = time + 2.5;
    snd('pop');
  }
  function srcIndexOf(m) {
    const mi = mags.indexOf(m);
    for (let s = 0; s < sim.nsrc; s++) if (sim.src[s].mi === mi) return s;
    return -1;
  }
  // 液が磁石に飛びつく（近づけすぎの失敗）
  function jump(m) {
    const si = srcIndexOf(m);
    if (si < 0) return;
    sim.jumpTo(si);
    m.stuck = 1;
    m.stuckEp = true;
    m.zA = Math.max(m.zA, 0.5);
    m.dripT = 4;
    FX.column(m);
    snd('stick');
    const s = scr(m.x, m.y, m.zb);
    outcome('stuck', s.x, s.y);
  }

  // ---------- おまかせ演出 ----------
  function startAuto() {
    autoOn = true;
    autoT = 0;
    autoKind = AUTO_SEQ[autoCount++ % AUTO_SEQ.length];
    autoFrom = { x: M0.x, y: M0.y };
    if (M1.state === 'snapped') unsnap();
    if (autoKind === 'duo') {
      if (M1.state === 'tray') bringSpare({ x: -0.45, y: 0.02 });
      M1.state = 'parked';
      M1.tx = -0.45;
      M1.ty = 0.02;
      M1.zA = 0.9;
      M1.ang = M1.angT = 0;
      M1.lastPress = 1e9; // 演出のあいだはとどまる
    } else if (M1.state !== 'tray') M1.lastPress = -99;
  }
  function stopAuto() {
    autoOn = false;
    quietUntil = time + 3;
    M0.spin = 0;
    if (M1.state === 'parked' && M1.lastPress > 1e8) M1.lastPress = time;
  }
  function updateAuto(dt) {
    autoT += dt;
    let px = 0.3 * Math.sin(autoT * 0.31 + 0.3) + 0.08 * Math.sin(autoT * 0.83);
    let py = 0.2 * Math.sin(autoT * 0.47 + 1.9) - 0.04;
    if (autoKind === 'duo') {
      px = 0.3 + 0.12 * Math.sin(autoT * 0.4);
      py = 0.05 + 0.15 * Math.sin(autoT * 0.53 + 1);
      M1.zA += (0.5 - M1.zA) * (1 - Math.exp(-dt / 5));
    }
    let w = autoT / 5;
    w = w > 1 ? 1 : w * w * (3 - 2 * w);
    M0.tx = autoFrom.x + (px - autoFrom.x) * w;
    M0.ty = autoFrom.y + (py - autoFrom.y) * w;
    const zT = Z_AUTO + 0.05 * Math.sin(autoT * 0.23);
    M0.zA += (zT - M0.zA) * (1 - Math.exp(-dt / (autoT < 8 ? 6.0 : 3.0)));
    if (autoKind === 'spin' && autoT > 9) M0.spin = 0.55;
    if (autoKind === 'pulse' && autoT > 9) {
      const beat = Math.floor(autoT / 0.6);
      if (beat !== M0.lastBeat) {
        M0.lastBeat = beat;
        if (beat % 4 !== 3) M0.bobV -= 0.9;
      }
    }
    // 失敗の跡は、おまかせのあいだに少しずつなおる
    for (let k = 0; k < sim.NB; k++) sim.wall[k] = Math.max(0, sim.wall[k] - 0.06 * dt);
  }

  // ---------- 磁石の動き ----------
  function updateMag(m, dt) {
    if (m.state === 'tray' || m.state === 'carry') return;
    const px0 = m.x,
      py0 = m.y,
      pa0 = m.ang;
    if (m.state === 'snapped') {
      const ca = Math.cos(M0.ang),
        sa = Math.sin(M0.ang);
      m.x = M0.x + m.snapO[0] * ca - m.snapO[1] * sa;
      m.y = M0.y + m.snapO[0] * sa + m.snapO[1] * ca;
      m.ang = m.angT = M0.ang + m.snapA;
      m.zb = M0.zb;
      m.zA = M0.zA;
    } else {
      const k = 1 - Math.exp(-dt * 5.5);
      let dx = (m.tx - m.x) * k,
        dy = (m.ty - m.y) * k;
      const maxStep = 1.4 * dt;
      const l = Math.hypot(dx, dy);
      if (l > maxStep) {
        dx *= maxStep / l;
        dy *= maxStep / l;
      }
      m.x += dx;
      m.y += dy;
      // 回転
      resolveTaps(m);
      m.angT += m.spin * dt;
      m.spin *= Math.exp(-dt / 2.2);
      if (Math.abs(m.spin) < 0.05) m.spin = 0;
      m.ang += (m.angT - m.ang) * (1 - Math.exp(-dt * 7));
      // 高さ
      if (m.pressing) {
        const z = m.zA;
        // 最後はゆっくり：山がいちばん大きい時間を長めに楽しめる（約9秒押し続けるとくっつく）
        const rate = z > 0.62 ? 0.22 : z > 0.44 ? 0.065 : 0.032;
        m.zA -= rate * dt;
        const floor = m.stuck > 0.05 ? 0.45 : 0.2;
        if (m.zA < floor) m.zA = floor;
        m.lastPress = time;
      } else if (!(autoOn && m === M0) && time - m.lastPress > (m.state === 'parked' ? PARK_HOLD : HOLD)) {
        m.zA = Math.min(Z_REST, m.zA + 0.09 * dt);
      }
      m.bobV += (-m.bob * 110 - m.bobV * 8) * dt;
      m.bob += m.bobV * dt;
      m.yank -= dt;
      const tau = m.yank > 0 ? 0.07 : 0.2;
      m.zb += (m.zA + m.bob * 0.06 - m.zb) * (1 - Math.exp(-dt / tau));
      if (m.zb < 0.2) m.zb = 0.2;
      // 触られていない間はふわふわ揺れて「さわってね」と誘う
      if (m === M0 && !m.pressing && !autoOn && time - m.lastPress > HOLD) m.zb += 0.01 * Math.sin(time * 1.7) * dt * 1.7;
    }
    m.zt = m.zb + H_MAG;
    const ivx = (m.x - px0) / dt,
      ivy = (m.y - py0) / dt;
    const kv = 1 - Math.exp(-dt * 12);
    m.vx += (ivx - m.vx) * kv;
    m.vy += (ivy - m.vy) * kv;
    m.om = (m.ang - pa0) / dt;
    // 下がる速さ（急に近づけたか）
    const dz = (m.zPrev - m.zb) / dt;
    m.zPrev = m.zb;
    m.zVel += (-dz - m.zVel) * (1 - Math.exp(-dt / 0.25));
    m.descV += (Math.max(0, dz) - m.descV) * (1 - Math.exp(-dt / 0.4));
    m.jolt = Math.max(0, m.jolt - dt);
    // 液がくっついている間は磁石が弱まる（液がじゃまをする）
    m.str = m.state === 'tray' ? 0 : 1 - 0.6 * m.stuck - (m.ball ? 0.15 : 0);
  }

  // ---------- 遊びの判定（毎フレーム） ----------
  function updateGame(dt) {
    const active1 = M1.state === 'held' || M1.state === 'parked';
    // 予備の磁石：時間がたつと上がって、机に戻る
    if (M1.state === 'parked' && !autoOn && M1.zb > 0.88 && time - M1.lastPress > PARK_HOLD + 2) returnSpare();
    // 2本の磁石が引き合う → カチッとくっつく
    if (active1 && !(M1.noSnap > time) && Math.abs(M0.zb - M1.zb) < 0.3 && M0.zb < 0.9 && !autoOn) {
      const c = snapConfig();
      if (c.gap < 0.2) {
        const pull = (0.2 - c.gap) * 9 + 0.4;
        const k = Math.min(1, pull * dt / Math.max(c.gap, 1e-3));
        if (M1.ptr === null) {
          M1.x += (c.x - M1.x) * k;
          M1.y += (c.y - M1.y) * k;
          M1.tx = M1.x;
          M1.ty = M1.y;
        } else {
          M1.x += (c.x - M1.x) * k * 0.5;
          M1.y += (c.y - M1.y) * k * 0.5;
        }
        M1.angT += (c.ang - M1.angT) * Math.min(1, dt * 8);
        if (c.gap < 0.035) doSnap(c);
      }
    }
    // 磁石を上げきったら、くっついた磁石ははなれる
    if (M1.state === 'snapped' && !M0.pressing && M0.zb > 0.88 && time - M0.lastPress > HOLD + 1) unsnap();
    // 2本のあいだに橋
    if (active1 && M0.zb < 0.62 && M1.zb < 0.62) {
      const d = Math.hypot(M0.x - M1.x, M0.y - M1.y);
      if (d > 0.36 && d < 0.95) {
        const mx = (M0.x + M1.x) / 2,
          my = (M0.y + M1.y) / 2;
        let n = 0;
        for (let i = 0; i < sim.ns; i++) if (sim.er[i] && Math.hypot(sim.px[i] - mx, sim.py[i] - my) < 0.13) n++;
        if (n >= 2) {
          const s = scr(mx, my, 0.1);
          if (!autoOn) outcome('bridge', s.x, s.y, 8);
        }
      }
    }

    for (const m of mags) {
      if (m.state === 'tray' || m.state === 'carry') continue;
      // 近づけすぎ → 飛びつく
      if (!autoOn && m.stuck < 0.05 && m.zb < Z_JUMP && m.state !== 'snapped') jump(m);
      // くっついた液は少しずつしたたり落ちる
      if (m.stuck > 0) {
        m.dripT -= dt;
        if (m.dripT <= 0) {
          m.dripT = autoOn ? 0.9 : 3.6;
          knockOff(m, 0.08);
        }
        // 速くゆさぶると落ちる
        const sp = Math.hypot(m.vx, m.vy);
        if (sp > 0.6) {
          const ux = m.vx / sp,
            uy = m.vy / sp;
          if (m.shx * ux + m.shy * uy < -0.3) knockOff(m, 0.2);
          m.shx = ux;
          m.shy = uy;
        }
      } else if (m.ball) {
        const sp = Math.hypot(m.vx, m.vy);
        if (sp > 0.6) {
          const ux = m.vx / sp,
            uy = m.vy / sp;
          if (m.shx * ux + m.shy * uy < -0.3) knockOff(m, 1);
          m.shx = ux;
          m.shy = uy;
        }
      }
      if (m.stuckEp && m.stuck <= 0) {
        m.stuckEp = false;
        const s = scr(m.x, m.y, 0.05);
        fixedFx(s.x, s.y);
      }
      // 回してうずまき
      const si = srcIndexOf(m);
      const nEr = si >= 0 ? sim.src[si].nEr : 0;
      if (Math.abs(m.om) > 0.5 && nEr > 14) {
        m.rotAcc += Math.abs(m.om) * dt;
        if (m.rotAcc > 2.6) {
          m.rotAcc = 0;
          const s = scr(m.x, m.y, 0.1);
          if (!autoOn) outcome('swirl', s.x, s.y);
        }
      } else if (nEr < 5) m.rotAcc = 0;
      // 鉄の玉が磁石に飛びつく（玉の真上で近づけすぎ）
      if (!m.ball && m.zb < 0.36 && !autoOn) {
        const ca = Math.cos(m.ang),
          sa = Math.sin(m.ang);
        for (const B of sim.balls) {
          const ex = B.x - m.x,
            ey = B.y - m.y;
          const lx = ex * ca + ey * sa,
            ly = -ex * sa + ey * ca;
          if (Math.abs(lx) < m.hx && Math.abs(ly) < 0.1) {
            ballJump(B, m);
            break;
          }
        }
      }
    }
    // 近づけすぎの合図（小さく上がる音）
    const zmin = Math.min(M0.zb, active1 ? M1.zb : 9);
    if (zmin < Z_DANGER && !autoOn && M0.stuck < 0.05) {
      strainT -= dt;
      if (strainT <= 0) {
        strainT = 0.22;
        snd('strain', Math.min(1, (Z_DANGER - zmin) / (Z_DANGER - Z_JUMP)));
      }
    }
    // 壁に張り付く
    if (sim.wallGrow > 0.03) {
      creepT -= dt;
      if (creepT <= 0) {
        creepT = 0.5;
        snd('creep', Math.min(1, sim.wallGrow * 3));
      }
    }
    if (!wallEp && sim.wallFrac > 0.03) {
      wallEp = true;
      let bk = 0;
      for (let k = 1; k < sim.NB; k++) if (sim.wall[k] > sim.wall[bk]) bk = k;
      const a = ((bk + 0.5) / sim.NB) * Math.PI * 2;
      const s = scr(Math.cos(a) * 0.97, Math.sin(a) * 0.97, 0.08);
      outcome('wall', s.x, s.y);
    } else if (wallEp && sim.wallFrac < 0.006) {
      wallEp = false;
      const s = scr(0, -0.6, 0.05);
      fixedFx(s.x, s.y);
    }
    // ちぎれた
    if (sim.tears !== lastTearSeen) {
      lastTearSeen = sim.tears;
      const P = sim.lastTear;
      if (P) {
        const s = scr(P.x, P.y, 0.05);
        snd('tear');
        if (!autoOn) outcome('tear', s.x, s.y);
      }
    }
    // 鉄の玉のはりねずみ
    for (let k = 0; k < sim.balls.length; k++) {
      if (sim.balls[k].spk > 0.45) {
        const B = sim.balls[k];
        const s = scr(B.x, B.y, 0.08);
        if (!autoOn) outcome('hedgehog', s.x, s.y, 8);
      }
    }
    evaluate(dt);
    // 机の上の玉の数
    let out = sim.balls.length + fallingBalls + (M0.ball ? 1 : 0) + (M1.ball ? 1 : 0);
    for (const C of carried.values()) if (C.kind === 'ball') out++;
    const tb = Math.max(0, 3 - out);
    if (tb !== st.trayBalls) {
      st.trayBalls = tb;
      st.uiDirty = true;
    }
    sim.abrupt = Math.max(M0.descV, active1 ? M1.descV : 0);
    sim.loss = Math.min(1, 0.6 * (M0.stuck + M1.stuck));
  }
  function fixedFx(sx, sy) {
    for (let k = 0; k < 6; k++) FX.glint(sx + (Math.random() - 0.5) * 120, sy + (Math.random() - 0.5) * 60, 12 + Math.random() * 10, k * 0.1);
    snd('fixed');
    outcome('fixed', sx, sy, 2);
  }
  // 山の出来ばえ：止まって1秒ほどたったら星で知らせる（大成功★★★／ふつう★★／いまいち★）
  function evaluate(dt) {
    const m = M0;
    const moving = Math.hypot(m.vx, m.vy) > 0.08 || Math.abs(m.zVel) > 0.03 || m.pressing || Math.abs(m.om) > 0.3 || m.yank > 0;
    const si = srcIndexOf(m);
    const nEr = si >= 0 ? sim.src[si].nEr : 0;
    if (ev.done && (Math.hypot(m.x - ev.x, m.y - ev.y) > 0.25 || Math.abs(m.zb - ev.zb) > 0.06 || nEr < 2)) {
      ev.done = false;
      ev.stable = 0;
    }
    if (!autoOn && !moving && m.stuck < 0.05 && nEr >= 3) ev.stable += dt;
    else ev.stable = 0;
    if (ev.done || ev.stable < 1.1) return;
    ev.done = true;
    ev.x = m.x;
    ev.y = m.y;
    ev.zb = m.zb;
    let sumA = 0,
      messy = 0,
      n = 0;
    const top = [];
    for (let i = 0; i < sim.ns; i++) {
      if (!sim.er[i] || sim.dom[i] !== si || sim.tr[i]) continue;
      n++;
      sumA += sim.a[i];
      if (Math.abs(sim.hm[i] - 1) > 0.25) messy++;
      top.push(i);
    }
    if (n === 0) return;
    const hAvg = sumA / n;
    const s = scr(m.x, m.y, m.zt);
    const sx = s.x,
      sy = s.y - 24;
    let id, stars;
    if (messy / n > 0.3 && n >= 8) {
      id = 'messy';
      stars = 1;
    } else if (n >= 80 && hAvg >= 0.5 && sim.avail > 0.85 && m.zb >= Z_DANGER) {
      id = 'great';
      stars = 3;
    } else if (n >= 45 && sim.avail > 0.7) {
      id = 'good';
      stars = 2;
    } else {
      id = 'poor';
      stars = 1;
    }
    ev.last = { id: id, n: n, h: hAvg, messy: messy / n };
    FX.rate(sx, sy, stars);
    snd('stars', stars);
    if (id === 'great') {
      top.sort((a, b) => sim.hs[b] - sim.hs[a]);
      for (let k = 0; k < Math.min(9, top.length); k++) {
        const i = top[k];
        const z = sim.heightAt(sim.px[i], sim.py[i]);
        const p = scr(sim.px[i], sim.py[i], z);
        FX.glint(p.x, p.y, 10 + Math.random() * 8, 0.3 + k * 0.12);
      }
    }
    outcome(id, sx, sy, 0.5);
  }

  // ---------- 描画 ----------
  let last = performance.now();
  let slowDraw = 0;
  let emaWork = 8,
    emaFrame = 16.7,
    lastAdapt = 0,
    fps = 60;
  const stats = { sim: 0, ren: 0, draw: 0 };
  const dbg = DEBUG ? document.getElementById('dbg') : null;
  if (dbg) dbg.style.display = 'block';

  let prevDirty = [];
  const drawList = [];
  const visList = [];
  function visMags() {
    visList.length = 0;
    for (const m of mags) if (!m.hidden && m.state !== 'tray' && m.state !== 'carry') visList.push(m);
    return visList;
  }
  function draw() {
    fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const r of prevDirty) fctx.clearRect(r[0] - 2, r[1] - 2, r[2] - r[0] + 4, r[3] - r[1] + 4);
    const dirty = [];
    fctx.imageSmoothingEnabled = true;
    fctx.drawImage(ren.canvas, ren.bx, ren.by, ren.bwCss, ren.bhCss);
    dirty.push([ren.bx, ren.by, ren.bx + ren.bwCss, ren.by + ren.bhCss]);
    Scene.drawWallFilm(fctx, view, sim.wallVis, sim.NB, time);
    fctx.drawImage(front.canvas, front.x, front.y, front.w, front.h);
    dirty.push([front.x, front.y, front.x + front.w, front.y + front.h]);
    // 磁石（奥から順に）
    drawList.length = 0;
    for (const m of mags) if (!m.hidden && m.state !== 'tray' && m.state !== 'carry') drawList.push(m);
    drawList.sort((a, b) => b.y - a.y);
    for (const m of drawList) {
      let dm = m;
      // 近づけすぎ：磁石が小さく震える／たたいた直後はぴくっと動く
      const tr = m.zb < Z_DANGER && m.stuck < 0.05 && !autoOn ? (Z_DANGER - m.zb) * 0.05 : 0;
      if (tr > 0 || m.jolt > 0) {
        dm = Object.assign({}, m);
        dm.x += (Math.random() - 0.5) * tr + Math.sin(m.jolt * 60) * m.jolt * 0.03;
        dm.zb += Math.abs(Math.sin(m.jolt * 40)) * m.jolt * 0.04;
        dm.zt = dm.zb + H_MAG;
      }
      Scene.drawMagnet(fctx, view, dm, time);
      const b = Scene.magnetBox(view, dm);
      dirty.push([b[0] - 6, -2, b[2] + 6, b[3] + 6]);
    }
    // 演出
    const fr = FX.draw(fctx, view, time);
    if (fr) dirty.push(fr);
    // 指で運んでいるもの
    for (const C of carried.values()) {
      if (C.kind === 'ball') {
        const r = Math.max(10, view.S * 0.035);
        Scene.drawBall(fctx, C.x, C.y - 30, r, C.coat, 0);
        dirty.push([C.x - r - 4, C.y - 30 - r - 4, C.x + r + 4, C.y - 30 + r + 4]);
      } else {
        const L = UI.L.spare;
        UI.drawLyingMagnet(fctx, C.x, C.y - 30, L.w, L.h);
        dirty.push([C.x - L.w, C.y - 30 - L.h * 2, C.x + L.w, C.y - 30 + L.h * 2]);
      }
    }
    prevDirty = dirty;
    if (st.uiDirty) {
      st.uiDirty = false;
      uctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      UI.draw(uctx, st);
    }
  }

  function frame(now) {
    // 120Hz の画面（iPad Pro）では 60Hz に間引いて、熱と電池を節約する
    if (now - last < 12.5) {
      requestAnimationFrame(frame);
      return;
    }
    let dt = (now - last) / 1000;
    const rawDt = dt;
    last = now;
    if (dt > 1 / 20) dt = 1 / 20;
    if (dt <= 0) dt = 1 / 60;
    time += dt;
    step(dt);
    const t0 = performance.now();
    sim.step(dt, mags);
    const t1 = performance.now();
    ren.render(visMags());
    const t2 = performance.now();
    draw();
    const t3 = performance.now();
    stats.sim = stats.sim * 0.9 + (t1 - t0) * 0.1;
    stats.ren = stats.ren * 0.9 + (t2 - t1) * 0.1;
    stats.draw = stats.draw * 0.9 + (t3 - t2) * 0.1;
    emaWork = emaWork * 0.92 + (t3 - t0) * 0.08;
    emaFrame = emaFrame * 0.95 + Math.min(100, rawDt * 1000) * 0.05;
    fps = 1000 / emaFrame;
    if (F74.Sound) F74.Sound.update(dt, sim);

    // 負荷に応じて液面の解像度を調整（iPad で重くなりすぎないように）
    if (!qFixed && time - lastAdapt > 1.2 && time > 1.5) {
      lastAdapt = time;
      if (emaWork > 11 && q > Q_MIN) {
        q = Math.max(Q_MIN, q - 0.06);
        setupRenderer();
      } else if (emaWork < 6.5 && emaFrame < 20 && q < Q_MAX) {
        q = Math.min(Q_MAX, q + 0.04);
        setupRenderer();
      }
      // 計算は軽いのに画面の更新が遅いときは、画面の合成が重い → キャンバスの密度を下げる
      if (emaFrame > 26 && emaWork < emaFrame * 0.6 && time > 4) slowDraw++;
      else slowDraw = 0;
      if (slowDraw >= 3 && dprCap > 1) {
        dprCap = Math.max(1, dprCap - 0.25);
        slowDraw = 0;
        resize();
      }
    }
    if (dbg && ((time * 4) | 0) !== (((time - dt) * 4) | 0)) {
      dbg.textContent =
        'fps ' + fps.toFixed(0) +
        ' | sim ' + stats.sim.toFixed(1) + ' ren ' + stats.ren.toFixed(1) + ' draw ' + stats.draw.toFixed(1) +
        ' ms | q ' + q.toFixed(2) + ' ' + ren.bw + 'x' + ren.bh +
        ' | spikes ' + sim.ns + ' up ' + sim.erupted + ' | b ' + sim.bCenter.toFixed(2) +
        ' | z ' + M0.zb.toFixed(2) + ' wall ' + sim.wallFrac.toFixed(3) + ' st ' + M0.stuck.toFixed(2) +
        (autoOn ? ' auto:' + autoKind : '') + ' | ' + Book.count() + '/' + Book.OUT.length;
    }
    requestAnimationFrame(frame);
  }

  function step(dt) {
    const touching = ptrs.size > 0;
    const idle = time - lastInput;
    if (!touching && !autoOn && idle > (everTouched ? 14 : 5.5)) startAuto();
    if (autoOn) updateAuto(dt);
    for (const m of mags) updateMag(m, dt);
    // 演出のしずくが液面に落ちたら波
    FX.update(dt, sim, (d) => {
      sim.splash(d.x, d.y, Math.min(1.5, d.r * 60));
      if (Math.random() < 0.6) snd('drip', Math.min(1, d.r * 50));
    });
    updateGame(dt);
  }

  window.addEventListener('resize', () => {
    resize();
  });
  resize();
  requestAnimationFrame((t) => {
    last = t;
    requestAnimationFrame(frame);
  });

  // テスト用（ヘッドレス確認）
  window.__f74 = {
    sim: sim,
    ren: ren,
    mag: M0,
    mags: mags,
    book: Book,
    log: outLog,
    st: st,
    ev: ev,
    get view() {
      return view;
    },
    get q() {
      return q;
    },
    get auto() {
      return autoOn ? autoKind : null;
    },
    stats: function () {
      return {
        fps: fps,
        work: emaWork,
        sim: stats.sim,
        ren: stats.ren,
        draw: stats.draw,
        q: q,
        dpr: dpr,
        bw: ren.bw,
        bh: ren.bh,
        spikes: sim.ns,
        erupted: sim.erupted,
        b: sim.bCenter,
        zb: M0.zb,
        zA: M0.zA,
        auto: autoOn ? autoKind : null,
        time: time,
        stuck: M0.stuck,
        wall: sim.wallFrac,
        avail: sim.avail,
        m1: M1.state,
        balls: sim.balls.length,
        found: Book.count(),
      };
    },
    // 確認用：状態をまっさらに戻す
    resetState: function () {
      for (const m of mags) {
        m.stuck = 0;
        m.stuckEp = false;
        m.ball = null;
        m.spin = 0;
        m.tapN = 0;
        m.zA = m.zb = Z_REST;
        m.ptr = null;
        m.pressing = false;
      }
      if (M1.state !== 'tray') returnSpare();
      sim.wall.fill(0);
      sim.wallVis.fill(0);
      while (sim.balls.length) sim.removeBall(sim.balls[0]);
      wallEp = false;
      tapTimes.length = 0;
      beatCount = 0;
      ptrs.clear();
      for (const k in lastOut) delete lastOut[k];
    },
    screenOf: function (x, y, z) {
      return { x: view.px(x, y, z), y: view.py(x, y, z) };
    },
  };
})();
