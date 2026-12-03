'use strict';
// f87 段ボール圧縮機 — 進行・入力・描画ループ
(function () {
  const F = window.F87;
  const B = F.BALER,
    BL = F.BALE,
    PL = F.PALLET;
  const A = F.audio;
  const cv = document.getElementById('c');
  let ctx = cv.getContext('2d', { alpha: false });
  const Q = new URLSearchParams(location.search);
  const DEBUG = Q.has('debug');
  const SPEED = parseFloat(Q.get('speed') || '1') || 1;
  const NOADAPT = Q.has('noadapt');

  // ------------------------------------------------------------
  // 画面
  // ------------------------------------------------------------
  const V = { W: 0, H: 0, dpr: 1, vs: 1, ox: 0, oy: 0, ds: 1, quality: 1, vr: null };
  const C = {}; // キャッシュ

  function resize() {
    const W = Math.max(200, window.innerWidth),
      H = Math.max(200, window.innerHeight);
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    // 画素数の上限（12.9インチ iPad などで重くなりすぎないように）
    const budget = 4.2e6;
    if (W * H * dpr * dpr > budget) dpr = Math.sqrt(budget / (W * H));
    dpr *= V.quality;
    V.W = W;
    V.H = H;
    V.dpr = dpr;
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    cv.style.width = W + 'px';
    cv.style.height = H + 'px';
    let vs = Math.min(W / 1600, H / 1000);
    V.vs = vs;
    V.ox = (W - 1600 * vs) / 2;
    V.oy = (H - 1000 * vs) / 2;
    if (W / H < 1.2) {
      // 縦長の画面：左の箱の山を少し切って、圧縮機と置き場を大きく（縦長ほど寄る）
      const span = F.lerp(1150, 1300, F.clamp((W / H - 0.7) / 0.5, 0, 1));
      vs = Math.min(W / span, H / 1000);
      V.vs = vs;
      V.ox = W - 1590 * vs;
      V.oy = (H - 1000 * vs) * 0.3;
    }
    V.ds = vs * dpr;
    V.vr = { x0: -V.ox / vs, y0: -V.oy / vs, x1: (W - V.ox) / vs, y1: (H - V.oy) / vs };
    buildCaches();
  }

  function worldCtx(g, ds, ox, oy) {
    g.setTransform(ds, 0, 0, ds, ox, oy);
  }

  function texResAt(Z) {
    return F.clamp(V.ds * F.sc(Z) * 1.05, 1.2, 5);
  }

  const SUN_BASE = 0.35;
  function buildCaches() {
    const t0 = performance.now();
    // 背景
    C.bg = F.canvas(cv.width, cv.height);
    const g = C.bg.getContext('2d', { alpha: false });
    worldCtx(g, V.ds, V.ox * V.dpr, V.oy * V.dpr);
    F.renderRoom(g, V.vr);
    // 閉じたシャッターと床の日だまり（ふだんの強さ）は動かないので背景に焼き込む
    C.shutter = C.shutter || F.makeShutterTex();
    F.drawShutter(g, C.shutter, 0, 0);
    F.drawSunbeam(g, SUN_BASE, 0, 'floor');
    C.vign = makeVignette();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(C.vign, 0, 0, C.bg.width, C.bg.height);
    // 本体スプライト
    {
      const pts = [];
      for (const X of [B.X0 - 45, B.X1 + 32]) for (const Y of [0, F.ROOM.ceilY]) for (const Z of [B.Z0 - 14, B.Z0 + B.D + 12]) pts.push(F.P(X, Y, Z));
      let mnx = 1e9,
        mny = 1e9,
        mxx = -1e9,
        mxy = -1e9;
      for (const p of pts) {
        mnx = Math.min(mnx, p[0]);
        mny = Math.min(mny, p[1]);
        mxx = Math.max(mxx, p[0]);
        mxy = Math.max(mxy, p[1]);
      }
      const c = F.canvas((mxx - mnx) * V.ds, (mxy - mny) * V.ds);
      const bg = c.getContext('2d');
      bg.setTransform(V.ds, 0, 0, V.ds, -mnx * V.ds, -mny * V.ds);
      F.drawBalerBody(bg);
      C.body = { c, x: mnx, y: mny, w: mxx - mnx, h: mxy - mny };
    }
    const res = texResAt(B.Z0 - 4);
    C.gate = F.makeGateTex(res);
    C.door = F.makeDoorTex(res);
    C.pallet = F.makePalletTex(texResAt(500));
    C.soft = C.soft || F.makeSoftRect();
    C.dust = C.dust || makeDust();
    C.hand = makeHand();
    F.glowW = F.glowW || F.makeGlow('255,240,200');
    F.glowG = F.glowG || F.makeGlow('120,255,140');
    // 箱・ベール
    for (const b of G.boxes) if (b.state !== 'gone' && b.spr) {
      F.freeCanvas(b.spr.c);
      b.spr = null;
    }
    if (C.pile) F.freeCanvas(C.pile.c);
    C.pile = null;
    for (const b of G.boxes) if (b.state === 'pile' || b.state === 'chamber' || b.state === 'fly') buildBox(b);
    for (const s of G.stack) s.spr = F.buildCuboidSprite(BL, s.tex, s.slot.X0, s.slot.Y0, s.slot.Z0, V.ds);
    for (const p of G.pallets) p.spr = F.buildCuboidSprite(PL, C.pallet, p.X0, 0, p.Z0, V.ds);
    if (G.bale && G.bale.spr) G.bale.spr = F.buildCuboidSprite(BL, G.bale.tex, G.bale.X0, 0, B.Z0 - 92, V.ds);
    G.pileDirty = true;
    G.buildMs = performance.now() - t0;
  }

  function buildBox(b) {
    F.buildBoxSprite(b, V.ds, texResAt(b.Z0));
  }

  function makeDust() {
    const c = F.canvas(64, 64);
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(214,196,168,0.55)');
    gr.addColorStop(0.5, 'rgba(200,182,150,0.25)');
    gr.addColorStop(1, 'rgba(200,182,150,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    return c;
  }

  function makeVignette() {
    const c = F.canvas(256, 160);
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(128, 80, 40, 128, 80, 160);
    gr.addColorStop(0, 'rgba(0,0,0,0)');
    gr.addColorStop(0.7, 'rgba(10,8,5,0.1)');
    gr.addColorStop(1, 'rgba(10,8,5,0.36)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 256, 160);
    return c;
  }

  // ヒントの手（指先が原点）
  function makeHand() {
    const s = 2;
    const c = F.canvas(90 * s, 110 * s);
    const g = c.getContext('2d');
    g.scale(s, s);
    g.translate(18, 8);
    g.lineJoin = 'round';
    g.lineCap = 'round';
    const path = () => {
      g.beginPath();
      g.moveTo(-6, 4);
      g.quadraticCurveTo(-6, -4, 0, -4);
      g.quadraticCurveTo(6, -4, 6, 4);
      g.lineTo(6, 34);
      g.quadraticCurveTo(12, 28, 18, 32);
      g.quadraticCurveTo(24, 28, 30, 33);
      g.quadraticCurveTo(37, 30, 42, 37);
      g.lineTo(44, 62);
      g.quadraticCurveTo(44, 84, 26, 90);
      g.lineTo(8, 90);
      g.quadraticCurveTo(-6, 84, -12, 66);
      g.lineTo(-22, 46);
      g.quadraticCurveTo(-24, 38, -16, 38);
      g.quadraticCurveTo(-10, 38, -6, 48);
      g.closePath();
    };
    g.save();
    g.translate(3, 4);
    path();
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fill();
    g.restore();
    path();
    g.fillStyle = '#fff7ee';
    g.fill();
    g.lineWidth = 3.2;
    g.strokeStyle = '#3b2a1e';
    g.stroke();
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(18, 33);
    g.lineTo(18, 44);
    g.moveTo(30, 34);
    g.lineTo(30, 45);
    g.stroke();
    g.fillStyle = 'rgba(255,190,170,0.6)';
    g.beginPath();
    g.ellipse(0, 2, 3, 2, 0, 0, Math.PI * 2);
    g.fill();
    return { c, s, ox: 18, oy: 8 };
  }

  // ------------------------------------------------------------
  // 状態
  // ------------------------------------------------------------
  const SLOTS = [];
  const PAL_POS = [
    { X0: 372, Z0: 536 },
    { X0: 262, Z0: 536 },
  ];
  for (const p of PAL_POS) for (let lv = 0; lv < 4; lv++) SLOTS.push({ X0: p.X0 + (PL.W - BL.W) / 2, Y0: PL.H + lv * BL.H, Z0: p.Z0 + 4, lv });

  const G = {
    t: 0,
    phase: 'feed',
    phaseT: 0,
    round: 0,
    roundT: 0,
    boxes: [],
    stacks: [],
    order: [],
    flying: [],
    chamber: [],
    reserved: 0,
    capacity: 8,
    balesThisRound: 0,
    platenY: B.platenTop,
    gateOpen: 1,
    doorAngle: 0,
    pressure: 0,
    bale: null,
    stack: [],
    pallets: PAL_POS.map((p) => ({ X0: p.X0, Z0: p.Z0, dx: 0 })),
    stackDX: 0,
    lastInput: 0,
    everTouched: false,
    lastSend: -1,
    autoNext: 0,
    particles: [],
    ripples: [],
    shake: 0,
    warm: 0,
    shutterOpen: 0,
    outside: 0,
    buildQueue: [],
    hint: null,
    btnGlow: 0,
    pressStarted: false,
    firstTurnAt: null,
    frames: [],
    speed: SPEED,
  };
  F.G = G;

  function setPhase(p) {
    G.phase = p;
    G.phaseT = 0;
  }

  function newRound(seed, deliver) {
    const pile = F.makePile(seed, V.vr);
    G.boxes = pile.boxes;
    G.stacks = pile.stacks;
    G.order = F.sortPile(G.boxes);
    G.balesThisRound = 0;
    G.roundT = 0;
    if (deliver) {
      // 外から運び込む
      const r = F.rng(seed + 7);
      const S = F.SHUTTER;
      let i = 0;
      for (const b of G.order) {
        b.state = 'deliver';
        b.dStart = 1.4 + i * 0.065;
        b.dDur = 0.7 + r() * 0.15;
        b.dFrom = [F.rr(r, S.X0 + 30, S.X1 - 80), 0, 770];
        b.dPeak = Math.max(b.restY + b.H, 60) + 50 + r() * 40;
        b.dLanded = false;
        G.buildQueue.push(b);
        i++;
      }
    } else if (V.vr) {
      for (const b of G.boxes) buildBox(b);
    }
    computeCapacity();
  }

  function pileCount() {
    let n = 0;
    for (const b of G.boxes) if (b.state === 'pile') n++;
    return n;
  }

  function computeCapacity() {
    const rem = pileCount();
    const slotsLeft = Math.max(1, SLOTS.length - G.stack.length);
    let cap;
    if (G.balesThisRound === 0 && G.round === 0) cap = Math.min(8, rem);
    else if (G.balesThisRound === 0) cap = Math.min(10, rem);
    else cap = Math.ceil(rem / slotsLeft);
    if (rem - cap > 0 && rem - cap < 4) cap = rem;
    G.capacity = Math.max(1, cap);
  }

  // ------------------------------------------------------------
  // 箱の選択・投入
  // ------------------------------------------------------------
  function inQuad(p, q) {
    let sign = 0;
    for (let i = 0; i < q.length; i++) {
      const a = q[i],
        b = q[(i + 1) % q.length];
      const cr = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
      if (cr !== 0) {
        if (sign === 0) sign = cr > 0 ? 1 : -1;
        else if ((cr > 0 ? 1 : -1) !== sign) return false;
      }
    }
    return true;
  }

  function hitBox(b, p) {
    const x0 = b.X0,
      x1 = b.X0 + b.W,
      y0 = b.y,
      y1 = b.y + b.H,
      z0 = b.Z0,
      z1 = b.Z0 + b.D;
    const fx0 = F.px(x0, z0),
      fx1 = F.px(x1, z0),
      fy0 = F.py(y1, z0),
      fy1 = F.py(y0, z0);
    if (p[0] >= fx0 && p[0] <= fx1 && p[1] >= fy0 && p[1] <= fy1) return true;
    if (y1 < F.cam.H && inQuad(p, [F.P(x0, y1, z0), F.P(x1, y1, z0), F.P(x1, y1, z1), F.P(x0, y1, z1)])) return true;
    const X = x1 < 0 ? x1 : x0 > 0 ? x0 : null;
    if (X !== null && inQuad(p, [F.P(X, y1, z0), F.P(X, y1, z1), F.P(X, y0, z1), F.P(X, y0, z0)])) return true;
    return false;
  }

  function pickBox(p, strict) {
    for (let i = G.order.length - 1; i >= 0; i--) {
      const b = G.order[i];
      if (b.state !== 'pile') continue;
      if (hitBox(b, p)) return b;
    }
    if (strict) return null;
    let best = null,
      bd = 1e9;
    const vr = V.vr;
    for (const b of G.order) {
      if (b.state !== 'pile') continue;
      const cx = F.px(b.X0 + b.W / 2, b.Z0),
        cy = F.py(b.y + b.H / 2, b.Z0);
      const off = cx < vr.x0 + 10 || cx > vr.x1 - 10 || cy < vr.y0 || cy > vr.y1 ? 5000 : 0;
      const d = Math.hypot(cx - p[0], cy - p[1]) - b.stack.row * 10 - b.level * 6 + off;
      if (d < bd) {
        bd = d;
        best = b;
      }
    }
    return best;
  }

  function canFeed() {
    return G.phase === 'feed' && G.gateOpen > 0.95 && G.reserved < G.capacity;
  }

  function sendBox(b) {
    if (!b || b.state !== 'pile') return false;
    if (!canFeed()) {
      b.wiggle = 0.45;
      A.tap();
      return false;
    }
    // 山から抜く
    const st = b.stack;
    const idx = st.boxes.indexOf(b);
    st.boxes.splice(idx, 1);
    let y = 0;
    for (let i = 0; i < st.boxes.length; i++) {
      const o = st.boxes[i];
      o.level = i;
      o.restY = y;
      y += o.H;
    }
    G.order = G.order.filter((o) => o !== b);
    G.pileDirty = true;
    b.state = 'fly';
    b.fT = 0;
    b.from = [b.X0, b.y, b.Z0];
    const tx = B.X0 + 60 - b.W / 2,
      ty = 128 - b.H / 2,
      tz = B.Z0 + 6;
    b.to = [tx, ty, tz];
    const dist = Math.hypot(tx - b.X0, tz - b.Z0);
    b.fDur = 0.55 + dist / 1400;
    b.peak = Math.max(b.y + b.H, ty + b.H) + 40 + Math.min(80, dist * 0.08);
    b.spin = (Math.random() < 0.5 ? -1 : 1) * (0.4 + Math.random() * 0.6);
    G.flying.push(b);
    G.reserved++;
    A.pop();
    A.whoosh();
    G.lastSend = G.t;
    return true;
  }

  // 室内での積もり（列ごとの高さ）
  const COLS = 12;
  function landHeight(u, w) {
    const cw = (B.inner.x1 - B.inner.x0) / COLS;
    const a = F.clamp(Math.floor((u - w / 2) / cw), 0, COLS - 1),
      b = F.clamp(Math.floor((u + w / 2) / cw), 0, COLS - 1);
    let m = B.floorY;
    for (let i = a; i <= b; i++) m = Math.max(m, G.cols[i]);
    return { m, a, b };
  }

  function enterChamber(b) {
    const IN = 0.74;
    const rot = (Math.random() - 0.5) * 0.9;
    const w = (Math.abs(Math.cos(rot)) * b.W + Math.abs(Math.sin(rot)) * b.H) * IN;
    const h = (Math.abs(Math.sin(rot)) * b.W + Math.abs(Math.cos(rot)) * b.H) * IN;
    const span = B.inner.x1 - B.inner.x0;
    const u = F.clamp(span / 2 + (Math.random() - 0.5) * (span - w), w / 2 - 4, span - w / 2 + 4);
    const lh = landHeight(u, w);
    const land = Math.max(B.floorY, lh.m - h * 0.28);
    for (let i = lh.a; i <= lh.b; i++) G.cols[i] = Math.max(G.cols[i], land + h * 0.82);
    const it = { b, u, v: 132, vy: -60, land, rot: rot * 0.3, rotT: rot, w, h, IN, sq: 1, landed: false };
    G.chamber.push(it);
    b.state = 'chamber';
    // あふれそうなら下の箱が重みで潰れる（詰め込み）
    const MAXT = 170;
    let top = B.floorY;
    for (const o of G.chamber) top = Math.max(top, o.land + o.h * o.sq);
    if (top > MAXT) {
      const f = (MAXT - B.floorY) / (top - B.floorY);
      for (const o of G.chamber) {
        o.land = B.floorY + (o.land - B.floorY) * f;
        o.sq *= f;
        if (o.landed) o.settle = true;
      }
      for (let i = 0; i < COLS; i++) G.cols[i] = B.floorY + (G.cols[i] - B.floorY) * f;
    }
  }

  // ------------------------------------------------------------
  // 入力
  // ------------------------------------------------------------
  const pointers = new Map();
  function toWorld(e) {
    const r = cv.getBoundingClientRect();
    return [(e.clientX - r.left - V.ox) / V.vs, (e.clientY - r.top - V.oy) / V.vs];
  }
  function onDown(e) {
    e.preventDefault();
    A.init();
    const p = toWorld(e);
    pointers.set(e.pointerId, { p, moved: 0 });
    G.lastInput = G.t;
    G.everTouched = true;
    G.hint = null;
    G.ripples.push({ x: p[0], y: p[1], t: 0 });
    switch (G.phase) {
      case 'feed': {
        const b = pickBox(p, false);
        sendBox(b);
        break;
      }
      case 'ready':
        startPress();
        break;
      case 'carry':
        if (G.phaseT > 0.15) G.bale.go = true;
        break;
      case 'afterglow':
        if (G.phaseT > 3) startDelivery();
        break;
      default: {
        const b = pickBox(p, true);
        if (b) {
          b.wiggle = 0.45;
          A.tap();
        }
      }
    }
  }
  function onMove(e) {
    const ptr = pointers.get(e.pointerId);
    if (!ptr) return;
    e.preventDefault();
    const p = toWorld(e);
    ptr.p = p;
    G.lastInput = G.t;
    if (G.phase === 'feed' && G.t - G.lastSend > 0.09) {
      const b = pickBox(p, true);
      if (b && canFeed()) sendBox(b);
    }
  }
  function onUp(e) {
    pointers.delete(e.pointerId);
  }
  cv.addEventListener('pointerdown', onDown, { passive: false });
  cv.addEventListener('pointermove', onMove, { passive: false });
  cv.addEventListener('pointerup', onUp);
  cv.addEventListener('pointercancel', onUp);
  cv.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  cv.addEventListener('touchend', () => A.init(), { passive: true });
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  window.addEventListener('contextmenu', (e) => e.preventDefault());

  // ------------------------------------------------------------
  // 進行
  // ------------------------------------------------------------
  function startPress() {
    if (G.phase !== 'ready') return;
    setPhase('pressing');
    G.btnGlow = 2;
    A.clank(0.4);
    A.motorOn();
    // 中身の高さ
    let top = B.floorY + 10;
    for (const it of G.chamber) top = Math.max(top, it.land + it.h * (it.sqv || 1));
    G.contentTop = Math.min(top, B.platenTop);
    // ベールのテクスチャ（中身の色から）
    const src = G.chamber.map((it) => {
      const L = it.b.look;
      let ink = null;
      if (L.print && L.print.color) ink = L.print.color;
      if (L.print && L.print.type === 'fruit') ink = { orange: [232, 128, 30], apple: [200, 40, 38], tomato: [214, 52, 36], cabbage: [120, 170, 70], grape: [110, 50, 120], banana: [236, 196, 40] }[L.print.fruit];
      return { base: L.base, ink };
    });
    const seed = (G.round * 97 + G.balesThisRound * 13 + 5) | 0;
    G.bale = { tex: F.makeBaleTex(seed, src, texResAt(B.Z0 - 60), false), state: 'chamber', bands: 0, X0: B.X0 + B.inner.x0, Z0: B.Z0 + 4, Y0: B.floorY };
    if (G.firstTurnAt === null) G.firstTurnAt = G.roundT;
  }

  function startDelivery() {
    setPhase('delivery');
    G.round++;
    A.rattle(2.0);
    G.stackLeaving = G.stack.length >= SLOTS.length;
    if (G.stackLeaving) A.rumble(2.5);
    newRound(8800 + G.round * 31, true);
  }

  const PRESS_END = B.floorY + BL.H + 0.5;

  function update(dt) {
    G.t += dt;
    G.phaseT += dt;
    G.roundT += dt;
    const T = G.phaseT;

    // 箱の落下（山）
    for (const b of G.boxes) {
      if (b.state !== 'pile') continue;
      if (b.y > b.restY + 0.01 || b.vy !== 0) {
        b.vy -= 980 * dt;
        b.y += b.vy * dt;
        if (b.y <= b.restY) {
          b.y = b.restY;
          if (b.vy < -90) {
            A.thud(Math.min(1, -b.vy / 600) * 0.7);
            puff(F.px(b.X0 + b.W / 2, b.Z0), F.py(b.y, b.Z0), 0.6, F.sc(b.Z0));
            b.vy = -b.vy * 0.22;
          } else {
            b.vy = 0;
            if (Math.abs(b.sprY - b.restY) > 0.5) G.buildQueue.push(b);
          }
        }
      }
      if (b.wiggle > 0) b.wiggle = Math.max(0, b.wiggle - dt);
    }

    // 飛んでいる箱
    for (let i = G.flying.length - 1; i >= 0; i--) {
      const b = G.flying[i];
      b.fT += dt / b.fDur;
      if (b.fT >= 1) {
        G.flying.splice(i, 1);
        enterChamber(b);
        A.thud(0.9);
        const o = F.P(B.X0 + 60, 120, B.Z0);
        puff(o[0], o[1], 1, F.sc(B.Z0));
      }
    }
    // 室内の箱
    for (const it of G.chamber) {
      if (it.landed) {
        if (it.settle) {
          it.v += (it.land - it.v) * Math.min(1, dt * 8);
          it.sqv = (it.sqv || 1) + (it.sq - (it.sqv || 1)) * Math.min(1, dt * 8);
          if (Math.abs(it.v - it.land) < 0.05) it.settle = false;
        }
        continue;
      }
      it.vy -= 980 * dt;
      it.v += it.vy * dt;
      it.rot += (it.rotT - it.rot) * Math.min(1, dt * 6);
      if (it.v <= it.land) {
        it.v = it.land;
        it.landed = true;
        it.rot = it.rotT;
        A.thud(0.45);
      }
    }

    // 部品のなめらかな追従
    G.btnGlow = Math.max(0, G.btnGlow - dt * 1.5);
    G.shake = Math.max(0, G.shake - dt * 3);

    switch (G.phase) {
      case 'feed': {
        if (G.gateOpen < 1) G.gateOpen = Math.min(1, G.gateOpen + dt / 0.9);
        const landedAll = G.flying.length === 0 && G.chamber.length > 0 && G.chamber.every((it) => it.landed);
        // 60秒以内に転機を迎えるための保険
        if (G.round === 0 && G.balesThisRound === 0 && G.roundT > 42 && G.reserved > 0 && G.flying.length === 0) G.capacity = G.reserved;
        if (pileCount() === 0 && G.reserved > 0) G.capacity = G.reserved;
        if (G.reserved >= G.capacity && landedAll) {
          setPhase('closing');
          A.slide(0.8);
          break;
        }
        if (pileCount() === 0 && G.reserved === 0 && G.flying.length === 0) {
          setPhase('afterglow');
          A.fanfare();
          break;
        }
        // 放置時のヒントと自動投入
        const idle = G.t - G.lastInput;
        if (idle > (G.everTouched ? 6 : 2.5) && G.reserved < G.capacity) {
          if (!G.hint || G.hint.kind !== 'box' || !G.hint.box || G.hint.box.state !== 'pile') {
            const target = pickBox([960, 760], false);
            if (target) G.hint = { kind: 'box', box: target, t: 0 };
          }
        }
        if (idle > (G.everTouched ? 12 : 9) && G.reserved < G.capacity && G.t > G.autoNext) {
          const b = G.hint && G.hint.box && G.hint.box.state === 'pile' ? G.hint.box : pickBox([960, 760], false);
          if (b) {
            sendBox(b);
            G.hint = null;
          }
          G.autoNext = G.t + 1.3;
        }
        break;
      }
      case 'closing': {
        G.gateOpen = Math.max(0, 1 - T / 0.8);
        if (T >= 0.8) {
          G.gateOpen = 0;
          A.clank(0.8);
          G.shake = 0.15;
          setPhase('ready');
        }
        break;
      }
      case 'ready': {
        G.btnGlow = Math.max(G.btnGlow, 0.6 + 0.4 * Math.sin(T * 6));
        if (T > 0.5 && (!G.hint || G.hint.kind !== 'button')) G.hint = { kind: 'button', t: 0 };
        const wait = G.balesThisRound === 0 ? 2.6 : 1.4;
        if (T > wait) startPress();
        break;
      }
      case 'pressing': {
        G.hint = null;
        const P0 = B.platenTop;
        const top = G.contentTop;
        const mid = PRESS_END + (Math.max(PRESS_END + 10, top) - PRESS_END) * 0.45;
        let y;
        if (T < 0.35) y = P0;
        else if (T < 1.75) y = F.lerp(P0, mid, F.easeInOut((T - 0.35) / 1.4));
        else if (T < 2.15) y = mid - Math.sin(((T - 1.75) / 0.4) * Math.PI) * 1.2;
        else if (T < 3.55) y = F.lerp(mid, PRESS_END, F.easeInOut((T - 2.15) / 1.4));
        else y = PRESS_END;
        const vy = (G.platenY - y) / Math.max(dt, 1e-4);
        G.platenY = y;
        const contact = y < top;
        const comp = contact ? 1 - (y - B.floorY) / (top - B.floorY) : 0;
        const targetP = contact ? 0.25 + comp * 0.8 : 0.05;
        G.pressure += (targetP - G.pressure) * Math.min(1, dt * 5);
        A.motorLoad(contact ? F.clamp(comp * 1.2, 0, 1) : 0);
        if (contact && vy > 2) {
          if (Math.random() < dt * (10 + vy * 0.6)) A.crunch(F.clamp(0.4 + comp, 0.3, 1.2));
          G.shake = Math.max(G.shake, 0.08 + comp * 0.12);
          if (Math.random() < dt * 14) debris();
          if (Math.random() < dt * 6) {
            const o = F.P(B.X0 + F.rr(Math.random, 25, 95), y - 5, B.Z0 - 2);
            puff(o[0], o[1], 0.5, F.sc(B.Z0));
          }
        }
        if (T >= 1.75 && T < 1.8) {
          A.crunch(1.3);
          A.creak();
        }
        if (T >= 3.55 && !G.hissed) {
          G.hissed = true;
          A.hiss();
          A.heavy(0.6);
          G.shake = 0.35;
        }
        if (T >= 4.1) {
          G.hissed = false;
          A.motorOff();
          // 中身はベールに
          for (const it of G.chamber) {
            it.b.state = 'gone';
            if (it.b.spr) F.freeCanvas(it.b.spr.c);
            it.b.spr = null;
          }
          G.chamber = [];
          G.cols.fill(B.floorY);
          G.reserved = 0;
          setPhase('opening');
          A.clank(0.7);
          A.creak();
        }
        break;
      }
      case 'opening': {
        if (!G.revealed && T > 0.25) {
          G.revealed = true;
          const o = F.P(B.X0 + 60, 30, B.Z0 - 6);
          puff(o[0] - 40, o[1], 1.2, F.sc(B.Z0));
          puff(o[0] + 40, o[1], 1.2, F.sc(B.Z0));
          A.chime(G.stack.length + 2);
        }
        G.pressure += (0.55 - G.pressure) * Math.min(1, dt * 3);
        const k = F.clamp(T / 1.1, 0, 1);
        G.doorAngle = 1.62 * F.easeOutBack(k);
        if (T > 1.2) {
          G.revealed = false;
          setPhase('tying');
        }
        break;
      }
      case 'tying': {
        const per = 0.42;
        const n = Math.floor(T / per);
        if (n > G.bale.bands && G.bale.bands < 3) {
          G.bale.bands = n;
        }
        if (T > 0.05 && !G.bale.z0) {
          G.bale.z0 = true;
          A.zip();
        }
        for (let i = 1; i < 3; i++) {
          if (T > i * per + 0.05 && !G.bale['z' + i]) {
            G.bale['z' + i] = true;
            A.zip();
          }
        }
        G.bale.bandProg = T / per;
        if (T > per * 3 + 0.25) {
          F.addBaleBands(G.bale.tex, texResAt(B.Z0 - 60));
          G.bale.spr = F.buildCuboidSprite(BL, G.bale.tex, G.bale.X0, 0, B.Z0 - 92, V.ds);
          G.bale.state = 'eject';
          setPhase('ejecting');
          A.motorOn();
        }
        break;
      }
      case 'ejecting': {
        G.pressure += (0.1 - G.pressure) * Math.min(1, dt * 4);
        if (T < 0.35) G.platenY = F.lerp(PRESS_END, PRESS_END + 14, T / 0.35);
        const k = F.clamp((T - 0.3) / 0.75, 0, 1);
        const e = F.easeIn(k);
        G.bale.Z0 = F.lerp(B.Z0 + 4, B.Z0 - 92, e);
        G.bale.Y0 = k < 0.7 ? B.floorY : F.lerp(B.floorY, 0, (k - 0.7) / 0.3);
        if (T > 0.35 && !G.motorOffE) {
          G.motorOffE = true;
          A.motorOff();
          A.slide(0.6);
        }
        if (k >= 1) {
          G.motorOffE = false;
          G.bale.Y0 = 0;
          A.heavy(1);
          G.shake = 0.3;
          const c = F.P(G.bale.X0 + BL.W / 2, 0, G.bale.Z0);
          puff(c[0] - 50, c[1], 1.4, 1.8);
          puff(c[0] + 50, c[1], 1.4, 1.8);
          G.bale.state = 'floor';
          setPhase('carry');
        }
        break;
      }
      case 'carry': {
        const bale = G.bale;
        if (!bale.path) {
          if (T > 1.0 || bale.go) {
            const slot = SLOTS[G.stack.length] || SLOTS[SLOTS.length - 1];
            bale.slot = slot;
            bale.path = [
              [bale.X0, 0, bale.Z0],
              [bale.X0 + 6, slot.Y0 + 95, bale.Z0 - 25],
              [slot.X0, slot.Y0 + 85, Math.min(slot.Z0, bale.Z0 + 20)],
              [slot.X0, slot.Y0, slot.Z0],
            ];
            bale.pT = 0;
            A.whoosh();
          }
        } else {
          bale.pT += dt / 1.25;
          const k = F.easeInOut(F.clamp(bale.pT, 0, 1));
          const P = bale.path;
          const bz = (i) => {
            const u = 1 - k;
            return u * u * u * P[0][i] + 3 * u * u * k * P[1][i] + 3 * u * k * k * P[2][i] + k * k * k * P[3][i];
          };
          bale.X0 = bz(0);
          bale.Y0 = bz(1);
          bale.Z0 = bz(2);
          if (bale.pT >= 1) {
            const slot = bale.slot;
            const tex = bale.tex;
            G.stack.push({ slot, tex, spr: F.buildCuboidSprite(BL, tex, slot.X0, slot.Y0, slot.Z0, V.ds), land: 0.35 });
            G.bale = null;
            G.balesThisRound++;
            A.heavy(0.8);
            A.chime(G.stack.length + G.round * 2);
            G.shake = 0.2;
            const c = F.P(slot.X0 + BL.W / 2, slot.Y0, slot.Z0);
            puff(c[0] - 40, c[1], 1, F.sc(slot.Z0));
            puff(c[0] + 40, c[1], 1, F.sc(slot.Z0));
            setPhase('resetting');
            A.clank(0.6);
            A.creak();
          }
        }
        // 扉はベールが出たら閉じ始める
        break;
      }
      case 'resetting': {
        G.doorAngle = 1.62 * (1 - F.easeInOut(F.clamp(T / 0.8, 0, 1)));
        if (T > 0.8 && !G.rc1) {
          G.rc1 = true;
          A.clank(0.9);
          A.motorOn();
        }
        if (T > 0.8) {
          const k = F.clamp((T - 0.8) / 1.5, 0, 1);
          G.platenY = F.lerp(PRESS_END + 14, B.platenTop, F.easeInOut(k));
          G.pressure += (0 - G.pressure) * Math.min(1, dt * 3);
        }
        if (T > 2.3 && !G.rc2) {
          G.rc2 = true;
          A.motorOff();
          A.slide(0.8);
        }
        if (T > 2.3) G.gateOpen = F.clamp((T - 2.3) / 0.8, 0, 1);
        if (T > 3.1) {
          G.rc1 = G.rc2 = false;
          G.gateOpen = 1;
          G.platenY = B.platenTop;
          G.doorAngle = 0;
          A.clank(0.5);
          computeCapacity();
          setPhase('feed');
          G.lastInput = Math.max(G.lastInput, G.t - 3);
        }
        break;
      }
      case 'afterglow': {
        G.warm = Math.min(1, G.warm + dt / 4);
        if (T > 8 && (!G.hint || G.hint.kind !== 'shutter')) G.hint = { kind: 'shutter', t: 0 };
        if (T > 24) startDelivery();
        break;
      }
      case 'delivery': {
        G.warm = Math.max(0, G.warm - dt / 5);
        G.hint = null;
        G.shutterOpen = F.clamp(T / 1.6, 0, 1);
        G.outside = G.shutterOpen;
        if (G.stackLeaving) {
          if (T < 2.6) G.stackDX = Math.max(0.001, F.easeIn(F.clamp(T / 2.6, 0, 1)));
          else if (G.stack.length) {
            G.stack = [];
            G.stackDX = 0;
            G.palletIn = 0;
          }
          if (T >= 2.6) {
            G.palletIn = Math.min(1, (G.palletIn || 0) + dt / 1.2);
          }
        }
        let all = true;
        for (const b of G.boxes) {
          if (b.state !== 'deliver') continue;
          const k = (T - b.dStart) / b.dDur;
          if (k >= 1) {
            if (!b.dLanded) {
              b.dLanded = true;
              b.state = 'pile';
              b.y = b.restY;
              b.vy = 0;
              A.thud(0.35);
            }
          } else all = false;
        }
        if (all && T > 2) {
          G.order = F.sortPile(G.boxes);
          G.pileDirty = true;
          G.stackLeaving = false;
          G.palletIn = 1;
          G.shutterClosing = 0;
          computeCapacity();
          setPhase('feed');
          G.lastInput = G.t - 2;
          A.rattle(1.8);
        }
        break;
      }
    }
    // 配達後にシャッターを閉じる
    if (G.phase !== 'delivery' && G.shutterOpen > 0) {
      G.shutterOpen = Math.max(0, G.shutterOpen - dt / 1.8);
      G.outside = G.shutterOpen;
    }
    if (G.phase !== 'afterglow' && G.phase !== 'delivery' && G.warm > 0) G.warm = Math.max(0, G.warm - dt / 6);
    // 積んだベールの着地アニメ
    for (const s of G.stack) if (s.land > 0) s.land = Math.max(0, s.land - dt);

    // スプライトの作り直し（1フレームの予算内で）
    const t0 = performance.now();
    while (G.buildQueue.length && performance.now() - t0 < 6) {
      const b = G.buildQueue.shift();
      if (b.state === 'gone') continue;
      buildBox(b);
    }

    // パーティクル
    for (let i = G.particles.length - 1; i >= 0; i--) {
      const p = G.particles[i];
      p.life += dt;
      if (p.life >= p.max) {
        G.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.type === 'bit') {
        p.vy += 900 * dt;
        p.rot += p.vr * dt;
      } else {
        p.vx *= 1 - dt * 1.5;
        p.vy *= 1 - dt * 1.5;
        p.size += p.grow * dt;
      }
    }
    for (let i = G.ripples.length - 1; i >= 0; i--) {
      G.ripples[i].t += dt;
      if (G.ripples[i].t > 0.5) G.ripples.splice(i, 1);
    }
    if (G.hint) G.hint.t += dt;
  }

  function puff(x, y, k, s) {
    for (let i = 0; i < 5 * k; i++) {
      if (G.particles.length > 120) return;
      G.particles.push({
        type: 'dust',
        x: x + (Math.random() - 0.5) * 40 * s * 0.5,
        y: y - Math.random() * 10,
        vx: (Math.random() - 0.5) * 120,
        vy: -Math.random() * 40,
        size: (14 + Math.random() * 16) * s * 0.6,
        grow: 30 * s,
        life: 0,
        max: 0.7 + Math.random() * 0.6,
      });
    }
  }
  function debris() {
    if (G.particles.length > 120) return;
    const o = F.P(B.X0 + F.rr(Math.random, 22, 98), G.platenY - 6, B.Z0 - 4);
    const cols = ['#b88c5c', '#a7794a', '#d2ad7e', '#8f6a42'];
    G.particles.push({
      type: 'bit',
      x: o[0],
      y: o[1],
      vx: (Math.random() - 0.5) * 260,
      vy: -120 - Math.random() * 200,
      size: 2 + Math.random() * 3.5,
      rot: Math.random() * 6,
      vr: (Math.random() - 0.5) * 20,
      color: cols[Math.floor(Math.random() * cols.length)],
      life: 0,
      max: 1.2,
    });
  }

  // ------------------------------------------------------------
  // 描画
  // ------------------------------------------------------------
  function drawBoxShadow(b, X0, Y0, Z0, alpha) {
    const p0 = F.P(X0 - 3, Y0, Z0 - 2),
      p1 = F.P(X0 + b.W + 3, Y0, Z0 + b.D + 2);
    const x0 = Math.min(p0[0], p1[0]),
      x1 = Math.max(p0[0], p1[0]);
    const y0 = Math.min(p0[1], p1[1]),
      y1 = Math.max(p0[1], p1[1]);
    ctx.globalAlpha = alpha;
    ctx.drawImage(C.soft, x0 - 6, y0 - 3, x1 - x0 + 12, y1 - y0 + 8);
    ctx.globalAlpha = 1;
  }

  function drawPileBox(b) {
    if (!b.spr) return;
    const s = b.spr;
    if (b.restY === 0 || b.y < 1) drawBoxShadow(b, b.X0, 0, b.Z0, 0.38);
    else drawBoxShadow(b, b.X0, b.restY, b.Z0, 0.22);
    if (b.wiggle > 0) {
      const w = Math.sin(b.wiggle * 40) * b.wiggle * 0.12;
      const bx = F.px(b.X0 + b.W / 2, b.Z0),
        by = F.py(b.y, b.Z0);
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(w);
      ctx.translate(-bx, -by);
      ctx.drawImage(s.c, s.x, s.y + (F.py(b.y, b.Z0) - F.py(b.sprY, b.Z0)), s.w, s.h);
      ctx.restore();
    } else {
      ctx.drawImage(s.c, s.x, s.y + (F.py(b.y, b.Z0) - F.py(b.sprY, b.Z0)), s.w, s.h);
    }
  }

  // 山（静止中）は1枚にまとめて描く
  function pileMoving() {
    if (G.buildQueue.length) return true;
    for (const b of G.order) {
      if (b.state !== 'pile') continue;
      if (b.y > b.restY + 0.01 || b.vy !== 0 || b.wiggle > 0 || !b.spr) return true;
    }
    return false;
  }
  function buildPileCache() {
    G.pileDirty = false;
    let mnx = 1e9,
      mny = 1e9,
      mxx = -1e9,
      mxy = -1e9;
    for (const b of G.order) {
      if (b.state !== 'pile' || !b.spr) continue;
      const s = b.spr;
      mnx = Math.min(mnx, s.x - 12);
      mny = Math.min(mny, s.y - 6);
      mxx = Math.max(mxx, s.x + s.w + 12);
      mxy = Math.max(mxy, s.y + s.h + 14);
    }
    if (mnx > mxx) {
      C.pile = null;
      return;
    }
    mnx = Math.max(mnx, V.vr.x0 - 20);
    mxx = Math.min(mxx, V.vr.x1 + 20);
    mny = Math.max(mny, V.vr.y0 - 20);
    mxy = Math.min(mxy, V.vr.y1 + 20);
    const ds = V.ds;
    const w = Math.ceil((mxx - mnx) * ds),
      h = Math.ceil((mxy - mny) * ds);
    let c = C.pile && C.pile.c;
    if (!c || c.width !== w || c.height !== h) c = F.canvas(w, h);
    const g = c.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, w, h);
    g.setTransform(ds, 0, 0, ds, -mnx * ds, -mny * ds);
    const keep = ctx;
    ctx = g;
    for (const b of G.order) if (b.state === 'pile') drawPileBox(b);
    ctx = keep;
    C.pile = { c, x: mnx, y: mny, w: w / ds, h: h / ds };
  }

  function flyPos(b) {
    const k = F.clamp(b.fT, 0, 1);
    const e = F.easeInOut(k);
    const X = F.lerp(b.from[0], b.to[0], e);
    const Z = F.lerp(b.from[2], b.to[2], e);
    const ylin = F.lerp(b.from[1], b.to[1], k);
    const arc = 4 * k * (1 - k);
    const Y = ylin + arc * (b.peak - Math.max(b.from[1], b.to[1]) - b.H * 0.3);
    return [X, Y, Z, b.spin * k * 1.2, 1 + arc * 0.08];
  }

  function drawChamberContent(g) {
    const Zc = B.Z0 + 40;
    const sc = F.sc(Zc);
    const top = G.contentTop || 170;
    const comp = G.phase === 'pressing' && G.platenY < top ? F.clamp((G.platenY - B.floorY) / (top - B.floorY), 0.05, 1) : 1;
    for (const it of G.chamber) {
      const b = it.b;
      if (!b.spr) continue;
      const s = b.spr;
      const k = (s.Z / Zc) * it.IN;
      const sq = (it.sqv || 1) * comp;
      const v = B.floorY + (it.v - B.floorY) * comp;
      const x = F.px(B.X0 + B.inner.x0 + it.u, Zc);
      const y = F.py(v + (it.h * sq) / 2, Zc);
      g.save();
      g.translate(x, y);
      g.scale(1 + (1 - sq) * 0.18, sq);
      g.rotate(it.rot);
      g.scale(k, k);
      g.drawImage(s.c, s.x - s.ax, s.y - s.ay, s.w, s.h);
      g.restore();
    }
    // 潰れてベールになっていく
    if (G.bale && G.bale.state === 'chamber') {
      let a = 0;
      if (G.phase === 'pressing') a = F.smooth((0.62 - comp) / 0.35);
      else a = 1;
      if (a > 0.01) {
        const z = G.bale.Z0;
        const s = F.sc(z);
        const yTop = G.phase === 'pressing' ? G.platenY : B.floorY + BL.H;
        const h = yTop - B.floorY;
        g.globalAlpha = a;
        g.drawImage(G.bale.tex.front, F.px(G.bale.X0, z), F.py(yTop, z), BL.W * s, h * s);
        g.globalAlpha = 1;
        // 結束バンド
        if (G.phase === 'tying' || G.bale.bands > 0) {
          for (let i = 0; i < 3; i++) {
            const pr = F.clamp((G.bale.bandProg || 0) - i, 0, 1);
            if (pr <= 0) continue;
            const bx = F.px(G.bale.X0 + BL.W * F.BAND_U[i] - 0.8, z);
            const bt = F.py(yTop, z);
            g.fillStyle = '#efcb3a';
            g.fillRect(bx, bt, 1.6 * s, h * s * pr);
            g.fillStyle = 'rgba(255,255,255,0.4)';
            g.fillRect(bx, bt, 0.5 * s, h * s * pr);
          }
        }
      }
    }
    // 押しつぶしの折れ線
    if (comp < 0.97 && comp > 0.2) {
      const xi0 = F.px(B.X0 + B.inner.x0, Zc),
        xi1 = F.px(B.X0 + B.inner.x1, Zc);
      const r = F.rng(Math.floor(G.t * 8));
      g.strokeStyle = `rgba(50,30,12,${(1 - comp) * 0.5})`;
      g.lineWidth = 1;
      for (let k = 0; k < 6; k++) {
        const yy = F.py(B.floorY + (G.platenY - B.floorY) * F.rr(r, 0.1, 0.95), Zc);
        g.beginPath();
        g.moveTo(xi0, yy);
        for (let x = xi0; x < xi1; x += 8) g.lineTo(x, yy + F.rr(r, -3, 3));
        g.stroke();
      }
    }
  }

  // 凸包（ベールの手前部分のクリップ用）
  function hull(pts) {
    pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [],
      up = [];
    for (const p of pts) {
      while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
      lo.push(p);
    }
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i];
      while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop();
      up.push(p);
    }
    up.pop();
    lo.pop();
    return lo.concat(up);
  }

  function drawBale(bale) {
    if (bale.Y0 < 3 || bale.state === 'carry' || bale.path) {
      const sh = F.clamp(1 - bale.Y0 / 160, 0.05, 1);
      drawBoxShadow(BL, bale.X0, 0, bale.Z0, 0.4 * sh * sh);
    }
    F.drawSpriteAt(ctx, bale.spr, BL, bale.X0, bale.Y0, bale.Z0, 0, 1);
  }

  function render() {
    const dpr = V.dpr;
    let sx = 0,
      sy = 0;
    if (G.shake > 0) {
      sx = (Math.random() - 0.5) * G.shake * 10;
      sy = (Math.random() - 0.5) * G.shake * 10;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(C.bg, sx * dpr * V.vs, sy * dpr * V.vs);
    worldCtx(ctx, V.ds, (V.ox + sx * V.vs) * dpr, (V.oy + sy * V.vs) * dpr);

    // シャッターと外光
    if (G.shutterOpen > 0.001 || G.outside > 0.01) F.drawShutter(ctx, C.shutter, G.shutterOpen, G.outside);
    // 余韻で強まる分だけ日だまりを足す（加算合成なので背景の分と合わせて同じ明るさ）
    F.drawSunbeam(ctx, (1 - SUN_BASE) * G.warm, G.t, 'floor');
    // パレットとベールの山
    // 満杯の山は手前右へ運び出され、空のパレットが同じ道で入ってくる
    const palIn = G.palletIn === undefined ? 1 : G.palletIn;
    for (let pi = 0; pi < G.pallets.length; pi++) {
      const p = G.pallets[pi];
      if (!p.spr) continue;
      const m = G.stackDX > 0 ? G.stackDX : 1 - F.easeOut(palIn);
      const mx = 70 * m,
        mz = -330 * m;
      drawBoxShadow(PL, p.X0 + mx, 0, p.Z0 + mz, 0.4);
      if (m > 0) F.drawSpriteAt(ctx, p.spr, PL, p.X0 + mx, 0, p.Z0 + mz);
      else ctx.drawImage(p.spr.c, p.spr.x, p.spr.y, p.spr.w, p.spr.h);
      for (const s of G.stack) {
        if (s.slot.X0 - p.X0 > PL.W || s.slot.X0 < p.X0) continue;
        if (m > 0) {
          drawBoxShadow(BL, s.slot.X0 + mx, s.slot.Y0, s.slot.Z0 + mz, 0.3);
          F.drawSpriteAt(ctx, s.spr, BL, s.slot.X0 + mx, s.slot.Y0, s.slot.Z0 + mz);
          continue;
        }
        const bounce = s.land > 0 ? Math.sin((s.land / 0.35) * Math.PI) * 4 : 0;
        drawBoxShadow(BL, s.slot.X0, s.slot.Y0, s.slot.Z0, 0.3);
        ctx.drawImage(s.spr.c, s.spr.x, s.spr.y - bounce, s.spr.w, s.spr.h);
      }
    }
    // 日差し（午後の光。余韻で強く）
    F.drawSunbeam(ctx, SUN_BASE + (1 - SUN_BASE) * G.warm, G.t);
    // 運搬中のベール（操作盤より奥）
    const bale = G.bale;
    const baleBehind = bale && bale.path && bale.Z0 > B.Z0 - 14 && bale.X0 > B.X1 + 20;
    if (baleBehind) drawBale(bale);

    // 圧縮機：室内 → 本体 → ゲート → 扉
    const bs = G.phase === 'pressing' ? (Math.random() - 0.5) * G.shake * 3 : 0;
    ctx.save();
    ctx.translate(bs, 0);
    F.drawInterior(ctx, { platenY: G.platenY, drawContent: drawChamberContent });
    // 飛び込む途中の箱（開口の内側）
    for (const b of G.flying) {
      const p = flyPos(b);
      if (p[2] > B.Z0 - 8) {
        ctx.save();
        const a = F.P(B.X0 + B.up.x0, B.up.y1, B.Z0),
          c = F.P(B.X0 + B.up.x1, B.up.y0, B.Z0);
        ctx.beginPath();
        ctx.rect(a[0], a[1], c[0] - a[0], c[1] - a[1]);
        ctx.clip();
        F.drawSpriteAt(ctx, b.spr, b, p[0], p[1], p[2], p[3], p[4]);
        ctx.restore();
      }
    }
    // ベール（排出中）：室内側
    if (bale && bale.state === 'eject') {
      ctx.save();
      const a = F.P(B.X0 + B.lo.x0, B.lo.y1, B.Z0),
        c = F.P(B.X0 + B.lo.x1, B.lo.y0, B.Z0);
      ctx.beginPath();
      ctx.rect(a[0], a[1], c[0] - a[0], c[1] - a[1]);
      ctx.clip();
      F.drawSpriteAt(ctx, bale.spr, BL, bale.X0, bale.Y0, bale.Z0, 0, 1);
      ctx.restore();
    }
    const body = C.body;
    ctx.drawImage(body.c, body.x, body.y, body.w, body.h);
    F.drawGate(ctx, C.gate, G.gateOpen);
    // 排出中：手前に出た部分
    if (bale && bale.state === 'eject' && bale.Z0 < B.Z0) {
      const zf = Math.min(B.Z0, bale.Z0 + BL.D);
      const pts = [];
      for (const X of [bale.X0, bale.X0 + BL.W]) for (const Y of [bale.Y0, bale.Y0 + BL.H]) for (const Z of [bale.Z0, zf]) pts.push(F.P(X, Y, Z));
      ctx.save();
      F.poly(ctx, hull(pts));
      ctx.clip();
      F.drawSpriteAt(ctx, bale.spr, BL, bale.X0, bale.Y0, bale.Z0, 0, 1);
      ctx.restore();
    }
    if (bale && bale.state === 'floor' && !bale.path) drawBale(bale);
    F.drawDoor(ctx, C.door, G.doorAngle, V.ds);
    F.drawPanel(ctx, { pressure: G.pressure, busy: G.phase !== 'feed' && G.phase !== 'afterglow' && G.phase !== 'delivery', full: G.reserved >= G.capacity && G.phase === 'feed', btnGlow: G.btnGlow }, G.t);
    ctx.restore();

    // 山積みの箱
    if (G.phase === 'delivery') {
      const list = G.boxes.filter((b) => b.state === 'pile' || (b.state === 'deliver' && G.phaseT >= b.dStart));
      const pos = new Map();
      for (const b of list) {
        if (b.state === 'pile') pos.set(b, [b.X0, b.y, b.Z0]);
        else {
          const k = F.clamp((G.phaseT - b.dStart) / b.dDur, 0, 1);
          const e = F.easeInOut(k);
          const X = F.lerp(b.dFrom[0], b.X0, e),
            Z = F.lerp(b.dFrom[2], b.Z0, e);
          const Y = F.lerp(0, b.restY, e) + 4 * k * (1 - k) * (b.dPeak - b.restY * 0.5);
          pos.set(b, [X, Y, Z]);
        }
      }
      list.sort((a, b) => {
        const pa = pos.get(a),
          pb = pos.get(b);
        const ra = a.state === 'pile' ? a.stack.row : -1,
          rb = b.state === 'pile' ? b.stack.row : -1;
        if (Math.abs(pa[2] - pb[2]) > 30) return pb[2] - pa[2];
        if (ra !== rb) return ra - rb;
        return pa[1] - pb[1];
      });
      for (const b of list) {
        if (!b.spr) continue;
        const p = pos.get(b);
        if (b.state === 'pile') drawPileBox(b);
        else {
          const k = F.clamp((G.phaseT - b.dStart) / 0.12, 0, 1);
          drawBoxShadow(b, p[0], 0, p[2], 0.3 * k);
          F.drawSpriteAt(ctx, b.spr, b, p[0], p[1], p[2], 0, 1, k);
        }
      }
    } else if (pileMoving()) {
      for (const b of G.order) if (b.state === 'pile') drawPileBox(b);
      G.pileDirty = true;
    } else {
      if (G.pileDirty || !C.pile) buildPileCache();
      const P = C.pile;
      if (P) ctx.drawImage(P.c, P.x, P.y, P.w, P.h);
    }

    // 運搬中のベール（手前）
    if (bale && bale.path && !baleBehind) drawBale(bale);

    // 飛んでいる箱
    for (const b of G.flying) {
      const p = flyPos(b);
      if (p[2] > B.Z0 - 8) continue;
      // 床の影
      const sh = F.clamp(1 - p[1] / 250, 0.1, 1);
      drawBoxShadow(b, p[0], 0, p[2], 0.25 * sh);
      F.drawSpriteAt(ctx, b.spr, b, p[0], p[1], p[2], p[3], p[4]);
    }

    // パーティクル
    for (const p of G.particles) {
      const k = p.life / p.max;
      if (p.type === 'dust') {
        ctx.globalAlpha = (1 - k) * 0.9;
        ctx.drawImage(C.dust, p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
      } else {
        ctx.globalAlpha = 1 - k * k;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size, -p.size * 0.6, p.size * 2, p.size * 1.2);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;

    // 光（夕方の色）とビネット
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (G.warm > 0.01) {
      // 夕方：部屋は少し暗く、窓側は暖かく
      const k = G.warm;
      ctx.fillStyle = `rgba(34,20,8,${0.26 * k})`;
      ctx.fillRect(0, 0, cv.width, cv.height);
      worldCtx(ctx, V.ds, V.ox * dpr, V.oy * dpr);
      const c = F.P(400, 160, 620);
      const rad = 760;
      const gr = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], rad);
      gr.addColorStop(0, `rgba(255,170,80,${0.2 * k})`);
      gr.addColorStop(0.6, `rgba(255,140,60,${0.08 * k})`);
      gr.addColorStop(1, 'rgba(255,140,60,0)');
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = gr;
      ctx.fillRect(V.vr.x0, V.vr.y0, V.vr.x1 - V.vr.x0, V.vr.y1 - V.vr.y0);
      ctx.restore();
      F.drawSunbeam(ctx, k * 0.9, G.t);
    }
    worldCtx(ctx, V.ds, V.ox * dpr, V.oy * dpr);

    // 波紋
    for (const r of G.ripples) {
      const k = r.t / 0.5;
      ctx.strokeStyle = `rgba(255,255,255,${0.7 * (1 - k)})`;
      ctx.lineWidth = 4 * (1 - k) + 1;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 10 + k * 40, 0, Math.PI * 2);
      ctx.stroke();
    }
    // ヒントの手
    if (G.hint) drawHint(G.hint);
    // はじまりのフェードイン
    if (G.t < 1.2) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = `rgba(12,10,8,${1 - F.smooth(G.t / 1.2)})`;
      ctx.fillRect(0, 0, cv.width, cv.height);
      worldCtx(ctx, V.ds, V.ox * dpr, V.oy * dpr);
    }

    if (DEBUG) drawDebug();
  }

  function drawHint(h) {
    let x, y;
    if (h.kind === 'box') {
      const b = h.box;
      if (!b || b.state !== 'pile') return;
      x = F.px(b.X0 + b.W / 2, b.Z0);
      y = F.py(b.y + b.H * 0.5, b.Z0);
    } else if (h.kind === 'button') {
      const p = F.panelButtonPos();
      x = p[0];
      y = p[1];
    } else {
      const S = F.SHUTTER;
      const p = F.P((S.X0 + S.X1) / 2, 120, F.ROOM.wallZ);
      x = p[0];
      y = p[1];
    }
    const cyc = (h.t % 1.4) / 1.4;
    const fade = F.clamp(h.t / 0.3, 0, 1);
    const press = cyc > 0.45 && cyc < 0.65 ? 1 : 0;
    const off = (1 - F.smooth(Math.min(1, cyc / 0.45))) * 26 + (cyc > 0.65 ? F.smooth((cyc - 0.65) / 0.35) * 26 : 0);
    const hd = C.hand;
    const sc = 1.25 * (press ? 0.94 : 1);
    ctx.globalAlpha = fade;
    if (press) {
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, 14 + (cyc - 0.45) * 120, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.drawImage(hd.c, x + off * 0.6 - hd.ox * sc, y + off - hd.oy * sc, (hd.c.width / hd.s) * sc, (hd.c.height / hd.s) * sc);
    ctx.globalAlpha = 1;
  }

  function drawDebug() {
    const f = G.frames;
    let avg = 0,
      mx = 0;
    for (const v of f) {
      avg += v;
      mx = Math.max(mx, v);
    }
    avg /= Math.max(1, f.length);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(0, 0, 330 * V.dpr, 22 * V.dpr);
    ctx.fillStyle = '#0f0';
    ctx.font = `${12 * V.dpr}px monospace`;
    ctx.fillText(`${avg.toFixed(1)}ms max${mx.toFixed(0)} ${G.phase} cap${G.capacity} r${G.reserved} pile${pileCount()} st${G.stack.length} q${V.quality}`, 6, 15 * V.dpr);
  }

  // ------------------------------------------------------------
  // ループ・品質調整
  // ------------------------------------------------------------
  let last = performance.now();
  let slowT = 0;
  function frame(now) {
    const raw = now - last;
    last = now;
    const dt = Math.min(0.05, raw / 1000) * G.speed;
    update(dt);
    const r0 = performance.now();
    render();
    const rt = performance.now() - r0;
    G.frames.push(raw);
    if (G.frames.length > 120) G.frames.shift();
    G.lastRender = rt;
    // 重いときは解像度を下げる
    if (G.t > 3 && !document.hidden && raw > 24 && raw < 200) slowT += raw / 1000;
    else slowT = Math.max(0, slowT - raw / 2000);
    if (!NOADAPT && slowT > 3 && V.quality > 0.6) {
      V.quality = Math.max(0.6, V.quality - 0.2);
      slowT = 0;
      resize();
    }
    requestAnimationFrame(frame);
  }

  // 起動
  G.cols = new Array(COLS).fill(B.floorY);
  resize();
  newRound(Q.has('seed') ? parseInt(Q.get('seed'), 10) : 8701, false);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) A.suspend();
    else A.resume();
  });
  window.addEventListener('resize', () => {
    clearTimeout(G.rzT);
    G.rzT = setTimeout(resize, 120);
  });
  requestAnimationFrame((t) => {
    last = t;
    requestAnimationFrame(frame);
  });

  // テスト用フック
  window.__f87 = {
    G,
    V,
    tapWorld(x, y) {
      onDown({ preventDefault() {}, pointerId: 99, clientX: x * V.vs + V.ox, clientY: y * V.vs + V.oy });
      onUp({ pointerId: 99 });
    },
    sendN(n) {
      for (let i = 0; i < n; i++) {
        G.phase === 'feed' && sendBox(pickBox([900, 700], false));
      }
    },
    slots: SLOTS,
    setSpeed(v) {
      G.speed = v;
    },
  };
})();
