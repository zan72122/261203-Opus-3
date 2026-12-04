'use strict';
// f87 段ボール圧縮機 — 進行・入力・描画ループ
// 操作（どこを・何回・どのくらい長く・どの順で）によって結果が分かれる版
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
  if (Q.has('resetstamps')) F.stamps.reset();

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
    C.dust = C.dust || makeDust('214,196,168');
    C.steam = C.steam || makeDust('255,255,255');
    C.hand = makeHand();
    F.glowW = F.glowW || F.makeGlow('255,240,200');
    F.glowG = F.glowG || F.makeGlow('120,255,140');
    F.glowY = F.glowY || F.makeGlow('255,190,80');
    // 箱・ベール
    for (const b of G.boxes)
      if (b.state !== 'gone' && b.spr) {
        F.freeCanvas(b.spr.c);
        b.spr = null;
      }
    if (C.pile) F.freeCanvas(C.pile.c);
    C.pile = null;
    for (const b of G.boxes) if (b.state === 'pile' || b.state === 'chamber' || b.state === 'fly' || b.state === 'stuck' || b.state === 'ride') buildBox(b);
    for (const s of G.stack) s.spr = F.buildBaleSprite(s.bale, s.X0, s.Y0, s.Z0, V.ds);
    for (const p of G.pallets) p.spr = F.buildCuboidSprite(PL, C.pallet, p.X0, 0, p.Z0, V.ds);
    if (G.bale && G.bale.spr) G.bale.spr = F.buildBaleSprite(G.bale, G.bale.X0, 0, B.Z0 - 92, V.ds);
    for (const m of G.minis) m.spr = F.buildBaleSprite(m.bale, m.X0, 0, m.Z0, V.ds);
    buildBoard();
    G.pileDirty = true;
    G.buildMs = performance.now() - t0;
  }

  function buildBox(b) {
    if (b.toy) F.buildToySprite(b, V.ds);
    else F.buildBoxSprite(b, V.ds, texResAt(b.Z0));
  }

  // スタンプ台（見つけた結果のシール）
  function buildBoard() {
    const BD = F.STAMP_BOARD;
    const a = F.P(BD.X0, BD.Y1, BD.Z),
      b = F.P(BD.X1, BD.Y0, BD.Z);
    const x = a[0] - 4,
      y = a[1] - 6,
      w = b[0] - a[0] + 12,
      h = b[1] - a[1] + 12;
    const ds = V.ds;
    let c = C.board && C.board.c;
    if (!c) c = F.canvas(1, 1);
    c.width = Math.ceil(w * ds);
    c.height = Math.ceil(h * ds);
    const g = c.getContext('2d');
    g.setTransform(ds, 0, 0, ds, -x * ds, -y * ds);
    F.drawStampBoard(g, F.stamps.found);
    C.board = { c, x, y, w, h };
  }

  function makeDust(rgb) {
    const c = F.canvas(64, 64);
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, `rgba(${rgb},0.55)`);
    gr.addColorStop(0.5, `rgba(${rgb},0.25)`);
    gr.addColorStop(1, `rgba(${rgb},0)`);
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
  const PAL_POS = [
    { X0: 372, Z0: 536 },
    { X0: 262, Z0: 536 },
  ];
  const PAL_MAX_H = 245; // パレットに積める高さ
  const MAXT = 170; // 室内に積める高さ
  const MIN_SQ = 0.5; // 重みで詰め込める限界（これより詰めると、はみ出す）
  const COLS = 12;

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
    stuck: [],
    reserved: 0,
    capacity: 8,
    balesTotal: 0,
    roundBales: [],
    platenY: B.platenTop,
    gateOpen: 1,
    gateTarget: 1,
    gateJam: 0,
    gateTilt: 0,
    gateShake: 0,
    gateMoving: false,
    doorAngle: 0,
    pressure: 0,
    load: 0,
    overT: 0,
    drive: 0,
    upDrive: 0,
    kick: 0,
    holdGreen: false,
    holdRed: false,
    autoPress: false,
    bands: 0,
    bandFly: [],
    reelRot: 0,
    reelGlow: 0,
    press: null,
    bale: null,
    stack: [],
    pallets: PAL_POS.map((p) => ({ X0: p.X0, Z0: p.Z0 })),
    swapT: null,
    stackDX: 0,
    palletIn: 1,
    minis: [],
    floaters: [],
    bouncers: [],
    sleep: false,
    ov: null,
    bolt: null,
    tilt: 0,
    tiltTarget: 0,
    hop: 0,
    needleSpin: 0,
    beaconT: 0,
    packSq: 1,
    lastSendT: -9,
    lastInput: 0,
    everTouched: false,
    feedLock: false,
    helpNext: 0,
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
    redGlow: 0,
    estopGlow: 0,
    firstTurnAt: null,
    frames: [],
    speed: SPEED,
    stampFly: [],
    stampPing: [],
    endKind: null,
    confetti: 0,
    motorRun: false,
    motorIdle: 0,
    log: [],
  };
  F.G = G;

  function setPhase(p) {
    G.phase = p;
    G.phaseT = 0;
  }

  // 結果のスタンプ（はじめての結果ならボードへ飛んでいく）
  function stamp(id, x, y) {
    G.log.push(id);
    if (G.log.length > 60) G.log.shift();
    const i = F.STAMP_IDS.indexOf(id);
    if (i < 0) return;
    if (F.stamps.add(id)) {
      const p = x === undefined ? F.panelPos('gate') : [x, y];
      G.stampFly.push({ id, i, x: p[0], y: p[1], t: 0 });
    } else {
      G.stampPing.push({ i, t: 0 });
    }
  }

  const isCard = (b) => !b.toy;
  function massOf(b) {
    if (b.mass !== undefined) return b.mass;
    b.mass = F.clamp((b.W * b.H * b.D) / (65 * 45 * 55), 0.4, 2.2);
    return b.mass;
  }

  // おもちゃを山の手前の見える所にのせる
  function addToys(pile, seed) {
    const r = F.rng(seed * 3 + 11);
    const kinds = F.TOY_KINDS.slice();
    for (let i = kinds.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
    }
    const n = 3;
    const vr = V.vr || { x0: 0, x1: 1600, y0: 0, y1: 1000 };
    const cand = pile.stacks.filter((st) => {
      if (st.row < 2 || !st.boxes.length) return false;
      const top = st.boxes[st.boxes.length - 1];
      const h = top.restY + top.H;
      if (h > 150) return false;
      const cx = F.px(st.x + top.W / 2, st.z);
      const cy = F.py(h + 30, st.z);
      return cx > vr.x0 + 60 && cx < vr.x1 - 60 && cy > vr.y0 + 50 && cy < vr.y1 - 60;
    });
    // 圧縮機に近い（画面の右寄り）ほど選ばれやすい
    cand.sort((a, b) => b.x - a.x + (r() - 0.5) * 160);
    const used = new Set();
    let id = 50000 + seed * 10;
    for (let k = 0; k < n && k < cand.length; k++) {
      let st = null;
      for (const c of cand) {
        if (used.has(c)) continue;
        let near = false;
        for (const u of used) if (Math.abs(u.x - c.x) < 90 && Math.abs(u.z - c.z) < 100) near = true;
        if (!near) {
          st = c;
          break;
        }
      }
      if (!st) break;
      used.add(st);
      const kind = kinds[k];
      const b = F.makeToy(kind, id++);
      const top = st.boxes[st.boxes.length - 1];
      b.X0 = top.X0 + (top.W - b.W) / 2;
      b.Z0 = top.Z0 + 3;
      b.restY = b.y = top.restY + top.H;
      b.level = st.boxes.length;
      b.stack = st;
      st.boxes.push(b);
      pile.boxes.push(b);
    }
  }

  function newRound(seed, deliver) {
    G.feedLock = false;
    // 室内・はみ出し・床のおもちゃは次の回へ持ち越す
    const keep = G.boxes.filter((b) => b.state === 'chamber' || b.state === 'stuck' || b.state === 'fly' || (b.state === 'pile' && b.stack && b.stack.floor && b.toy));
    const keepSt = [];
    for (const b of keep) if (b.state === 'pile') keepSt.push(b.stack);
    const pile = F.makePile(seed, V.vr);
    addToys(pile, seed);
    G.boxes = pile.boxes.concat(keep);
    G.stacks = pile.stacks.concat(keepSt);
    G.order = F.sortPile(G.boxes.filter((b) => b.state === 'pile'));
    G.roundT = 0;
    G.roundBales = [];
    if (deliver) {
      // 外から運び込む
      const r = F.rng(seed + 7);
      const S = F.SHUTTER;
      let i = 0;
      for (const b of F.sortPile(pile.boxes)) {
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
      for (const b of G.boxes) if (b.state === 'pile') buildBox(b);
    }
    computeCapacity();
  }

  function cardLeft() {
    let n = 0;
    for (const b of G.boxes) if (b.state === 'pile' && !b.toy) n++;
    return n;
  }
  function floorCards() {
    let n = 0;
    for (const b of G.boxes) if (b.state === 'pile' && !b.toy && b.stack && b.stack.floor) n++;
    return n;
  }
  function chamberCards() {
    let n = 0;
    for (const it of G.chamber) if (!it.b.toy) n++;
    return n;
  }

  function computeCapacity() {
    G.capacity = G.round === 0 && G.balesTotal === 0 ? 8 : 12;
  }

  // ------------------------------------------------------------
  // 箱の選択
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
    const m = b.toy ? 8 : 0;
    const x0 = b.X0 - m,
      x1 = b.X0 + b.W + m,
      y0 = b.y,
      y1 = b.y + b.H + m,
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

  function pickBox(p, strict, filt) {
    // おもちゃは手前に描くので先に調べる
    for (const b of G.order) if (b.toy && b.state === 'pile' && (!filt || filt(b)) && hitBox(b, p)) return b;
    for (let i = G.order.length - 1; i >= 0; i--) {
      const b = G.order[i];
      if (b.state !== 'pile' || (filt && !filt(b))) continue;
      if (hitBox(b, p)) return b;
    }
    if (strict) return null;
    let best = null,
      bd = 1e9;
    const vr = V.vr;
    for (const b of G.order) {
      if (b.state !== 'pile' || (filt && !filt(b))) continue;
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

  // 自動で入れるとき：床に落ちた物を先に片づけ、おもちゃは選ばない
  function pickAuto() {
    let best = null,
      bd = 1e9;
    for (const b of G.order) {
      if (b.state !== 'pile' || b.toy || !b.stack.floor) continue;
      const d = Math.abs(b.X0 - B.X0) + Math.abs(b.Z0 - B.Z0);
      if (d < bd) {
        bd = d;
        best = b;
      }
    }
    return best || pickBox([960, 760], false, isCard);
  }

  // 山から抜く
  function unstack(b) {
    const st = b.stack;
    if (st) {
      const idx = st.boxes.indexOf(b);
      if (idx >= 0) st.boxes.splice(idx, 1);
      let y = st.floor ? 0 : 0;
      for (let i = 0; i < st.boxes.length; i++) {
        const o = st.boxes[i];
        o.level = i;
        o.restY = y;
        y += o.H;
      }
      if (st.floor && !st.boxes.length) {
        const k = G.stacks.indexOf(st);
        if (k >= 0) G.stacks.splice(k, 1);
      }
    }
    G.order = G.order.filter((o) => o !== b);
    G.pileDirty = true;
  }

  function canFeed() {
    return (G.phase === 'feed' || G.phase === 'spill') && G.gateTarget === 1 && G.gateOpen > 0.6 && !G.feedLock;
  }

  function sendBox(b, auto) {
    if (!b || b.state !== 'pile') return false;
    if (!canFeed()) {
      b.wiggle = 0.45;
      A.tap();
      if (G.phase === 'feed' && G.gateTarget === 0) G.gateShake = Math.max(G.gateShake, 0.25);
      return false;
    }
    // 投げる間隔で入り方が変わる（ゆっくり＝きれいに重なる、連打＝ぐちゃっと空気が入る）
    const gap = G.t - G.lastSendT;
    G.lastSendT = G.t;
    b.messy = auto ? 0.15 : gap < 0.3 ? 1 : gap < 0.75 ? 0.55 : 0.12;
    massOf(b);
    unstack(b);
    b.state = 'fly';
    b.dest = 'chamber';
    b.fT = 0;
    b.from = [b.X0, b.y, b.Z0];
    const tx = B.X0 + 60 - b.W / 2,
      ty = 128 - b.H / 2,
      tz = B.Z0 + 6;
    b.to = [tx, ty, tz];
    const dist = Math.hypot(tx - b.X0, tz - b.Z0);
    b.fDur = 0.55 + dist / 1400;
    b.peak = Math.max(b.y + b.H, ty + b.H) + 40 + Math.min(80, dist * 0.08);
    b.spin = (Math.random() < 0.5 ? -1 : 1) * (0.4 + Math.random() * 0.6 * (0.5 + b.messy));
    G.flying.push(b);
    G.reserved++;
    if (b.toy) A.squeak();
    else A.pop();
    A.whoosh();
    return true;
  }

  // ------------------------------------------------------------
  // 室内（積もり・はみ出し）
  // ------------------------------------------------------------
  function landHeight(u, w) {
    const cw = (B.inner.x1 - B.inner.x0) / COLS;
    const a = F.clamp(Math.floor((u - w / 2) / cw), 0, COLS - 1),
      b = F.clamp(Math.floor((u + w / 2) / cw), 0, COLS - 1);
    let m = B.floorY;
    for (let i = a; i <= b; i++) m = Math.max(m, G.cols[i]);
    return { m, a, b };
  }

  function chamberTop() {
    let top = B.floorY;
    for (const it of G.chamber) top = Math.max(top, it.land + it.h * (it.sqv || it.sq || 1));
    return top;
  }

  // 箱が室内に着いた
  function arrive(b) {
    if (G.gateOpen < 0.55) {
      // 閉まりかけのゲートに当たって、ぽよんと床へ
      A.boing(0.6);
      const o = F.P(B.X0 + 60, 150, B.Z0 - 4);
      puff(o[0], o[1], 0.8, F.sc(B.Z0));
      toFloor(b, [B.X0 + 60 - b.W / 2, 140, B.Z0 - 14], 'overflow');
      return;
    }
    if (G.stuck.length >= 2) {
      // はみ出した箱にぶつかって、床にあふれる
      A.thud(0.8);
      toFloor(b, [B.X0 + 60 - b.W / 2, 160, B.Z0 - 14], 'overflow');
      return;
    }
    enterChamber(b);
  }

  function enterChamber(b) {
    const messy = b.messy === undefined ? 0.5 : b.messy;
    const IN = 0.74;
    const amp = 0.12 + messy * 0.85;
    const rot = (Math.random() - 0.5) * amp;
    const w = (Math.abs(Math.cos(rot)) * b.W + Math.abs(Math.sin(rot)) * b.H) * IN;
    const h = (Math.abs(Math.sin(rot)) * b.W + Math.abs(Math.cos(rot)) * b.H) * IN;
    const span = B.inner.x1 - B.inner.x0;
    let u;
    if (messy < 0.35) {
      // ゆっくり入れた箱は、低い所へすっと収まる
      let bm = 1e9;
      for (let k = 0; k < 7; k++) {
        const uu = w / 2 - 4 + ((span - w + 8) * k) / 6;
        const m = landHeight(uu, w).m + Math.random() * 0.4;
        if (m < bm) {
          bm = m;
          u = uu;
        }
      }
    } else u = F.clamp(span / 2 + (Math.random() - 0.5) * (span - w), w / 2 - 4, span - w / 2 + 4);
    const lh = landHeight(u, w);
    const land = Math.max(B.floorY, lh.m - h * 0.28);
    const fillK = 0.74 + messy * 0.18;
    const save = G.cols.slice();
    for (let i = lh.a; i <= lh.b; i++) G.cols[i] = Math.max(G.cols[i], land + h * fillK);
    let top = B.floorY;
    for (let i = 0; i < COLS; i++) top = Math.max(top, G.cols[i]);
    let f = 1;
    if (top > MAXT) {
      f = (MAXT - B.floorY) / (top - B.floorY);
      if (G.packSq * f < MIN_SQ) {
        // もう入らない：入口からはみ出す
        G.cols = save;
        makeStuck(b, u, rot);
        return;
      }
    }
    const it = { b, u, v: 132, vy: -60, land, rot: rot * 0.3, rotT: rot, w, h, IN, sq: 1, landed: false, neat: messy < 0.35 };
    G.chamber.push(it);
    b.state = 'chamber';
    if (f < 1) {
      // 重みで下の箱が潰れて詰まる
      G.packSq *= f;
      for (const o of G.chamber) {
        o.land = B.floorY + (o.land - B.floorY) * f;
        o.sq *= f;
        if (o.landed) o.settle = true;
      }
      for (let i = 0; i < COLS; i++) G.cols[i] = B.floorY + (G.cols[i] - B.floorY) * f;
    }
  }

  function makeStuck(b, u, rot) {
    b.state = 'stuck';
    const side = G.stuck.length ? -G.stuck[0].side : u < (B.inner.x1 - B.inner.x0) / 2 ? -1 : 1;
    G.stuck.push({ b, u: F.clamp(u, 25, 61) + side * 12, rot: rot * 0.5 + side * 0.32, side, t: 0, wig: 0 });
    A.thud(0.9);
    A.creak();
    G.shake = Math.max(G.shake, 0.12);
    G.beaconT = Math.max(G.beaconT, 1.2);
    // はみ出しが2つになったら、ゲートを閉めるまでもう入らない（箱をさわると「次の一手」の手伝いになる）
    if (G.stuck.length >= 2) G.feedLock = true;
  }

  function stuckPos(st, i) {
    const X = B.X0 + B.inner.x0 + st.u - st.b.W / 2;
    const Y = 136 + i * 10 - st.b.H * 0.2;
    const Z = B.Z0 - 18;
    return [X, Y, Z];
  }

  function pullStuck(st) {
    const i = G.stuck.indexOf(st);
    if (i < 0) return;
    G.stuck.splice(i, 1);
    const p = stuckPos(st, i);
    st.b.state = 'pile';
    A.pop();
    A.squeak();
    toFloor(st.b, p, 'pull');
    if (!G.stuck.length && G.gateJam) {
      G.gateJam = 0;
      A.slide(0.5);
    }
  }

  // ------------------------------------------------------------
  // 床（あふれた物・こぼれた物）
  // ------------------------------------------------------------
  const FLOOR_SPOTS = [
    [245, 392],
    [300, 418],
    [268, 458],
    [70, 330],
    [140, 342],
    [330, 386],
    [105, 306],
    [178, 314],
    [228, 470],
    [40, 300],
    [210, 345],
    [290, 470],
  ];
  function floorSpot(b) {
    const used = new Set();
    for (const st of G.stacks) if (st.floor && st.boxes.length) used.add(st.spot);
    for (const o of G.flying) if (o.dest === 'floor' && o.spot !== undefined) used.add(o.spot);
    const free = [];
    for (let i = 0; i < FLOOR_SPOTS.length; i++) if (!used.has(i)) free.push(i);
    if (free.length) {
      const i = free[Math.floor(Math.random() * Math.min(free.length, 4))];
      return { spot: i, X: FLOOR_SPOTS[i][0] - b.W / 2 + (Math.random() - 0.5) * 10, Z: FLOOR_SPOTS[i][1] + (Math.random() - 0.5) * 8, st: null };
    }
    // 空きがなければ低い山の上に重ねる
    let best = null;
    for (const st of G.stacks) {
      if (!st.floor || !st.boxes.length) continue;
      const top = st.boxes[st.boxes.length - 1];
      const h = top.restY + top.H;
      if (h < 90 && (!best || h < best.h)) best = { st, h };
    }
    if (best) return { spot: best.st.spot, X: best.st.x, Z: best.st.z, st: best.st, Y: best.h };
    return null;
  }

  function floorCount() {
    let n = 0;
    for (const b of G.boxes) if (b.stack && b.stack.floor && (b.state === 'pile' || (b.state === 'fly' && b.dest === 'floor'))) n++;
    return n;
  }

  // 物を床へ（from: 今の位置 [X,Y,Z]）
  function toFloor(b, from, why) {
    const sp = floorSpot(b);
    if (!sp) {
      // 床がいっぱい：山へそっと戻す
      sp_fallback(b, from);
      return;
    }
    let st = sp.st;
    if (!st) {
      st = { row: 3 + (432 - sp.Z) / 86, x: sp.X, z: sp.Z, boxes: [], floor: true, spot: sp.spot };
      G.stacks.push(st);
    }
    b.stack = st;
    const y = sp.Y || 0;
    b.level = st.boxes.length;
    st.boxes.push(b);
    b.X0 = st.boxes.length > 1 ? st.x + (st.boxes[0].W - b.W) / 2 : sp.X;
    b.Z0 = st.z + (st.boxes.length > 1 ? 2 : 0);
    b.restY = y;
    b.state = 'fly';
    b.dest = 'floor';
    b.spot = sp.spot;
    b.why = why;
    b.fT = 0;
    b.from = from.slice();
    b.to = [b.X0, b.restY, b.Z0];
    const dist = Math.hypot(b.to[0] - from[0], b.to[2] - from[2]);
    b.fDur = 0.45 + dist / 900;
    b.peak = Math.max(from[1], b.restY) + b.H + 25 + Math.random() * 30;
    b.spin = (Math.random() - 0.5) * 3;
    G.flying.push(b);
  }
  function sp_fallback(b, from) {
    // 山の一番手前の低い列へ
    let st = null;
    for (const s of G.stacks) if (!s.floor && s.row >= 3 && (!st || s.boxes.length < st.boxes.length)) st = s;
    if (!st) {
      b.state = 'gone';
      return;
    }
    let y = 0;
    for (const o of st.boxes) y += o.H;
    b.stack = st;
    b.level = st.boxes.length;
    st.boxes.push(b);
    b.X0 = st.x;
    b.Z0 = st.z + 2;
    b.restY = y;
    b.state = 'fly';
    b.dest = 'floor';
    b.fT = 0;
    b.from = from.slice();
    b.to = [b.X0, b.restY, b.Z0];
    b.fDur = 0.8;
    b.peak = Math.max(from[1], y) + b.H + 40;
    b.spin = 1;
    G.flying.push(b);
  }

  function landOnFloor(b) {
    b.state = 'pile';
    b.y = b.restY;
    b.vy = 0;
    b.wiggle = 0.3;
    G.order = F.sortPile(G.order.concat([b]));
    G.pileDirty = true;
    G.buildQueue.push(b);
    if (b.toy) {
      if (b.kind === 'ball') A.boing(0.5);
      else A.squeak();
    } else A.thud(0.6);
    const c = F.P(b.X0 + b.W / 2, b.restY, b.Z0);
    puff(c[0], c[1], 0.6, F.sc(b.Z0));
    if (b.why === 'overflow') stamp('overflow', c[0], c[1] - 40);
    b.why = null;
  }

  // ------------------------------------------------------------
  // 機械の操作
  // ------------------------------------------------------------
  function beacon(sec) {
    G.beaconT = Math.max(G.beaconT, sec);
  }
  function noPower() {
    // 非常停止中：ボタンを押しても動かない
    A.tap();
    G.estopGlow = 1.5;
    beacon(0.6);
  }

  function toggleGate() {
    if (G.sleep) return noPower();
    if (G.phase !== 'feed') {
      // 押している間はゲートは開かない（安全のしくみ）
      G.gateShake = 0.5;
      A.buzz();
      beacon(1);
      return;
    }
    G.gateTarget = G.gateTarget ? 0 : 1;
    if (G.gateTarget === 1) G.gateJam = 0;
    A.slide(0.7);
    A.clank(0.3);
  }

  function chamberHas(kind) {
    for (const it of G.chamber) if (it.b.toy && it.b.kind === kind) return true;
    return false;
  }

  function greenDown() {
    if (G.sleep) return noPower();
    if (G.phase === 'feed') {
      if (G.gateOpen > 0.04 || G.gateTarget === 1) {
        // 順番ちがい：ゲートが開いたまま
        G.gateShake = 0.6;
        A.buzz();
        beacon(1.6);
        G.hint = null;
        G.hintPin = { kind: 'gate', t: 2.5 };
        stamp('safety', F.panelPos('gate')[0], F.panelPos('gate')[1] - 60);
        return;
      }
      if (!G.chamber.length) {
        startWhiff();
        return;
      }
      startPress();
    }
    if (G.phase === 'press') {
      G.holdGreen = true;
      G.drive = Math.max(G.drive, 0.35);
      G.btnGlow = 2;
    } else if (G.phase === 'overload') {
      A.buzz();
    }
  }

  function redDown() {
    if (G.sleep) return noPower();
    G.redGlow = 1;
    if (G.phase === 'press') {
      G.holdRed = true;
      G.upDrive = Math.max(G.upDrive, 0.35);
      G.autoPress = false;
    } else {
      A.pon(320);
    }
  }

  function startPress() {
    setPhase('press');
    A.clank(0.4);
    let M = 0;
    const has = {};
    for (const it of G.chamber) {
      if (it.b.toy) has[it.b.kind] = true;
      else M += massOf(it.b);
    }
    let spring = 0;
    for (const k in has) spring += F.TOYS[k].spring;
    let top = B.floorY + 10;
    for (const it of G.chamber) top = Math.max(top, it.land + it.h * (it.sqv || 1));
    top = Math.min(top, B.platenTop - 1);
    const hSolid = F.clamp((M > 0.05 ? 55 * Math.pow(M / 11, 0.7) : 3) + spring, 5, Math.max(6, top - B.floorY - 6));
    // ベールの断面の色（中身から）
    const src = G.chamber.map((it) => {
      const L = it.b.look;
      let ink = null;
      if (L.print && L.print.color) ink = L.print.color;
      if (L.print && L.print.type === 'fruit') ink = { orange: [232, 128, 30], apple: [200, 40, 38], tomato: [214, 52, 36], cabbage: [120, 170, 70], grape: [110, 50, 120], banana: [236, 196, 40] }[L.print.fruit];
      if (it.b.toy) ink = it.b.look.base;
      return { base: L.base, ink };
    });
    const seed = (G.round * 97 + G.balesTotal * 13 + 5) | 0;
    G.press = {
      top,
      M,
      has,
      hSolid,
      src,
      seed,
      tex: F.makeBaleTex(seed, src, texResAt(B.Z0 - 60), false),
      contacted: false,
      bounced: false,
      balloonOut: false,
      okChimed: false,
      maxC: 0,
    };
    G.overT = 0;
    G.load = 0;
  }

  // 空っぽで押した：空振り
  function startWhiff() {
    setPhase('whiff');
    A.clank(0.4);
    A.motorOn();
    G.motorRun = true;
  }

  // 赤：押し板が上まで戻った
  function releasePress() {
    if (G.bands > 0) {
      A.spring();
      for (let i = 0; i < G.bands; i++) bandDrop(i);
      G.bands = 0;
    }
    A.poof();
    G.press = null;
    G.load = 0;
    G.overT = 0;
    G.autoPress = false;
    G.holdRed = false;
    G.platenY = B.platenTop;
    if (G.motorRun) {
      A.motorOff();
      G.motorRun = false;
    }
    setPhase('feed');
  }

  // 結束バンド（リール）
  function reelDown() {
    if (G.sleep) return noPower();
    G.reelGlow = 1;
    if (G.phase === 'press' && G.load >= 0.4 && !G.kick) {
      if (G.bands >= 6) {
        // 帯がもうない：リールが空回り
        A.rattle(0.4);
        G.reelSpin = 6;
        return;
      }
      G.bands++;
      G.bandFly.push({ t: 0, i: G.bands - 1, ok: true });
      G.reelSpin = 10;
      A.zip();
    } else {
      // まだ押していない：帯がつるっとすべる
      G.bandFly.push({ t: 0, i: 0, ok: false });
      G.reelSpin = 8;
      A.spring();
    }
  }
  function bandDrop(i) {
    G.bandFly.push({ t: 0, i, ok: false, drop: true });
  }

  function doorTap() {
    if (G.sleep) return noPower();
    if (G.phase === 'feed') {
      if (G.chamber.length) startSpill();
      else {
        // 空っぽの扉：開けて、ほこりがふわっ
        setPhase('peek');
        A.creak();
      }
      return;
    }
    if (G.phase === 'press') {
      G.drive = 0;
      G.holdGreen = false;
      G.autoPress = false;
      if (G.press && G.press.M < 0.5) {
        startSpill(); // おもちゃだけ：ぽよんと元に戻って出てくる
        return;
      }
      if (G.load < 0.4) startSpill();
      else if (G.bands === 0) startBurst();
      else startOpening();
      return;
    }
    if (G.phase === 'overload') {
      G.doorShake = 0.5;
      A.buzz();
      beacon(1);
    }
  }

  function startSpill() {
    setPhase('spill');
    if (G.motorRun) {
      A.motorOff();
      G.motorRun = false;
    }
    G.spillList = G.chamber.slice();
    G.spillCount = G.chamber.length;
    G.spillToys = G.chamber.some((it) => it.b.toy) && !G.chamber.some((it) => !it.b.toy);
    A.creak();
    A.clank(0.5);
  }

  // 結束せずに扉：ばらばらに飛び散る
  function startBurst() {
    setPhase('burst');
    if (G.motorRun) {
      A.motorOff();
      G.motorRun = false;
    }
    A.clank(0.7);
  }

  function doBurst() {
    const P = G.press;
    const cards = G.chamber.filter((it) => !it.b.toy);
    const toys = G.chamber.filter((it) => it.b.toy);
    const n = F.clamp(Math.round(P.M * 0.8), 3, 11);
    const door = [B.X0 + 40, 30, B.Z0 - 8];
    let id = 90000 + Math.floor(G.t * 10);
    for (let i = 0; i < n; i++) {
      const src = cards.length ? cards[i % cards.length].b : null;
      const sh = {
        id: id++,
        seed: Math.floor(Math.random() * 1e9),
        W: Math.round(F.rr(Math.random, 52, 80)),
        H: Math.round(F.rr(Math.random, 4, 6)),
        D: Math.round(F.rr(Math.random, 38, 58)),
        y: 0,
        vy: 0,
        restY: 0,
        state: 'pile',
        level: 0,
        mass: P.M / n,
        sheet: true,
      };
      sh.look = src ? Object.assign({}, src.look, { label: false, handhole: false }) : F.newBoxLook(F.rng(sh.seed), sh.W, sh.H, sh.D);
      G.boxes.push(sh);
      toFloor(sh, [door[0] + F.rr(Math.random, -20, 20), door[1] + F.rr(Math.random, -10, 20), door[2]], 'burst');
      buildBox(sh);
      sh.fDur *= 0.8;
      sh.peak += 40;
    }
    for (const it of cards) {
      it.b.state = 'gone';
      if (it.b.spr) F.freeCanvas(it.b.spr.c);
      it.b.spr = null;
    }
    for (const it of toys) {
      it.b.state = 'pile';
      toFloor(it.b, [door[0], door[1] + 20, door[2]], 'burst');
    }
    G.chamber = [];
    G.cols.fill(B.floorY);
    G.packSq = 1;
    const o = F.P(B.X0 + 60, 30, B.Z0 - 6);
    for (let k = 0; k < 3; k++) puff(o[0] + (k - 1) * 40, o[1], 1.4, F.sc(B.Z0));
    A.rustle(2);
    A.poof();
    G.shake = 0.3;
    stamp('burst', o[0], o[1] - 80);
  }

  // 結束して扉を開ける：ベールのできあがり
  function startOpening() {
    const P = G.press;
    const c = F.clamp(G.load, 0, 1);
    const H = F.clamp(P.hSolid * (1 + (1 - c) * 0.8), 5, 68);
    const dims = { W: BL.W, D: BL.D, H: Math.round(H) };
    const flags = {
      dense: c >= 0.88,
      loose: c < 0.6 || G.bands === 1,
      ribbon: G.bands >= 4,
      puffy: !!P.has.cushion,
      jelly: !!P.has.sponge,
      thin: P.M < 3.5,
    };
    let quality = 'normal';
    if (flags.thin) quality = 'thin';
    else if (flags.loose) quality = 'loose';
    else if (flags.dense && G.bands >= 2 && G.bands <= 3 && P.M >= 5) quality = 'great';
    const bale = {
      dims,
      flags,
      quality,
      seed: P.seed,
      bands: G.bands,
      tex: F.makeBaleTex(P.seed, P.src, texResAt(B.Z0 - 60), Math.min(G.bands, 6), dims),
      X0: B.X0 + B.inner.x0,
      Z0: B.Z0 + 4,
      Y0: B.floorY,
      state: 'chamber',
      phase: Math.random() * 6,
      grow: 1,
    };
    // 中のおもちゃ
    for (const it of G.chamber) {
      if (!it.b.toy) continue;
      if (it.b.kind === 'plush') {
        bale.plush = { b: it.b, mode: 'flat', t: 0 };
        it.b.state = 'ride';
      } else if (it.b.kind === 'ball') {
        bale.ball = it.b;
        it.b.state = 'ride';
      } else {
        it.b.state = 'gone';
      }
    }
    for (const it of G.chamber) {
      if (it.b.state === 'chamber') {
        it.b.state = 'gone';
        if (it.b.spr) F.freeCanvas(it.b.spr.c);
        it.b.spr = null;
      }
    }
    G.chamber = [];
    G.cols.fill(B.floorY);
    G.packSq = 1;
    G.bale = bale;
    G.ejY0 = G.platenY;
    if (G.motorRun) {
      A.motorOff();
      G.motorRun = false;
    }
    setPhase('opening');
    A.clank(0.7);
    A.creak();
  }

  // 押しすぎ：止まって湯気、ボルトがぽろっ
  function startOverload() {
    setPhase('overload');
    if (G.motorRun) {
      A.motorOff();
      G.motorRun = false;
    }
    G.holdGreen = false;
    G.drive = 0;
    G.autoPress = false;
    A.steam(2.2);
    A.clank(0.6);
    A.powerDown();
    G.ov = { steam: 3, t: 0 };
    const h = F.BOLT_HOME;
    G.bolt = { X: h.X, Y: h.Y, Z: h.Z - 2, vx: 50 + Math.random() * 40, vy: 120, vz: -170, rot: 0, state: 'fly', t: 0 };
    G.tiltTarget = 0.022;
    G.shake = 0.35;
    beacon(999);
    const p = F.panelPos('hyd');
    stamp('overload', p[0], p[1] - 120);
  }

  function fanSteam() {
    if (!G.ov || G.ov.steam <= 0) return;
    G.ov.steam--;
    A.fan();
    const p = F.panelPos('hyd');
    for (let i = 0; i < 6; i++) steamPuff(p[0], p[1] - 30, 1, true);
    if (G.ov.steam <= 0) A.pon(500);
    checkFixed();
  }
  function fixBolt() {
    const b = G.bolt;
    if (!b || b.state === 'back' || b.state === 'home') return;
    b.state = 'back';
    b.t = 0;
    b.from = [b.X, b.Y, b.Z];
    A.whoosh();
  }
  function checkFixed() {
    if (G.phase !== 'overload') return;
    if (G.ov.steam > 0 || (G.bolt && G.bolt.state !== 'home')) return;
    // 直った！
    G.ov = null;
    G.bolt = null;
    G.tiltTarget = 0;
    G.beaconT = 0.5;
    G.overT = 0.05;
    A.powerUp();
    A.creak();
    setPhase('press');
  }

  function toggleSleep() {
    if (G.sleep) {
      G.sleep = false;
      G.beaconT = 0;
      A.pon(700);
      A.powerUp();
      G.estopGlow = 0;
      return;
    }
    if (!(G.phase === 'feed' || G.phase === 'press' || G.phase === 'overload')) {
      A.tap();
      return;
    }
    G.sleep = true;
    G.holdGreen = G.holdRed = false;
    G.drive = G.upDrive = 0;
    G.autoPress = false;
    if (G.motorRun) {
      A.motorOff();
      G.motorRun = false;
    }
    A.clank(0.5);
    A.powerDown();
    G.sleepT = 0;
    const p = F.panelPos('estop');
    stamp('sleep', p[0], p[1] - 80);
  }

  function knock(p) {
    A.knock();
    G.knock = 0.25;
    G.ripples.push({ x: p[0], y: p[1], t: 0 });
  }

  // ------------------------------------------------------------
  // パレット
  // ------------------------------------------------------------
  function palletHeight(pi) {
    let h = PL.H;
    for (const s of G.stack) if (s.pal === pi) h = Math.max(h, s.Y0 + s.bale.dims.H * (s.bale.grow || 1));
    return h;
  }
  function palletCount(pi) {
    let n = 0;
    for (const s of G.stack) if (s.pal === pi) n++;
    return n;
  }
  function slotFor(bale) {
    for (let pi = 0; pi < G.pallets.length; pi++) {
      const h = palletHeight(pi);
      if (palletCount(pi) < 5 && h + bale.dims.H * (bale.grow || 1) <= PAL_MAX_H) {
        const p = G.pallets[pi];
        return { pal: pi, X0: p.X0 + (PL.W - bale.dims.W) / 2, Y0: h, Z0: p.Z0 + 4 };
      }
    }
    return null;
  }
  function startSwap() {
    if (G.swapT !== null) return;
    G.swapT = 0;
    A.rumble(2.5);
  }

  // ------------------------------------------------------------
  // 入力
  // ------------------------------------------------------------
  const pointers = new Map();
  function toWorld(e) {
    const r = cv.getBoundingClientRect();
    return [(e.clientX - r.left - V.ox) / V.vs, (e.clientY - r.top - V.oy) / V.vs];
  }
  const near = (p, q, r) => Math.hypot(p[0] - q[0], p[1] - q[1]) < r;

  function hitTest(p) {
    // 非常停止
    if (near(p, F.panelPos('estop'), 36)) return { kind: 'estop' };
    // 故障の直し
    if (G.phase === 'overload') {
      const bo = G.bolt;
      if (bo && bo.state !== 'home' && bo.state !== 'back' && near(p, F.P(bo.X, bo.Y, bo.Z), 55)) return { kind: 'bolt' };
      const h = F.panelPos('hyd');
      if (G.ov && G.ov.steam > 0 && (near(p, h, 80) || near(p, [h[0], h[1] - 90], 75))) return { kind: 'steam' };
    }
    // 操作盤（リール・緑・赤）
    {
      const z = B.panel.z;
      const x0 = F.px(B.X1 - 8, z),
        x1 = F.px(B.X1 + 50, z);
      if (p[0] >= x0 && p[0] <= x1) {
        const y = p[1];
        if (y >= F.py(246, z) && y < F.py(196, z)) return { kind: 'reel' };
        if (y >= F.py(196, z) && y < F.py(127, z)) return { kind: 'green' };
        if (y >= F.py(127, z) && y < F.py(80, z)) return { kind: 'red' };
      }
    }
    // 天井の風船
    for (const f of G.floaters) if (f.mode === 'float' && near(p, F.P(f.X, f.Y + 30, f.Z), 50)) return { kind: 'floater', f };
    // はみ出した箱
    for (let i = 0; i < G.stuck.length; i++) {
      const sp = stuckPos(G.stuck[i], i);
      const b = G.stuck[i].b;
      if (near(p, F.P(sp[0] + b.W / 2, sp[1] + b.H / 2, sp[2]), 48)) return { kind: 'stuck', st: G.stuck[i] };
    }
    const Z = B.Z0;
    const fx0 = F.px(B.X0 + 10, Z),
      fx1 = F.px(B.X0 + 110, Z);
    if (p[0] >= fx0 && p[0] <= fx1) {
      if (p[1] >= F.py(77, Z) && p[1] <= F.py(-2, Z)) return { kind: 'door' };
      if (p[1] >= F.py(186, Z) && p[1] < F.py(77, Z)) return { kind: 'gate' };
    }
    // 本体（たたくとコンコン）
    if (p[0] >= F.px(B.X0 - 34, Z) && p[0] <= F.px(B.X1 + 4, Z) && p[1] >= F.py(305, Z) && p[1] <= F.py(0, Z)) return { kind: 'body' };
    // 積んだベール
    for (let i = G.stack.length - 1; i >= 0; i--) {
      const s = G.stack[i];
      if (!s.spr || G.stackDX > 0) continue;
      const a = F.P(s.X0, s.Y0 + s.bale.dims.H, s.Z0),
        b = F.P(s.X0 + s.bale.dims.W, s.Y0, s.Z0);
      if (p[0] >= a[0] - 6 && p[0] <= b[0] + 6 && p[1] >= a[1] - 10 && p[1] <= b[1]) return { kind: 'stackbale', s };
    }
    for (const m of G.minis) if (near(p, F.P(m.X0 + 4, 4, m.Z0), 30)) return { kind: 'mini', m };
    const b = pickBox(p, true);
    if (b) return { kind: 'item', b };
    return { kind: 'empty' };
  }

  function onDown(e) {
    e.preventDefault();
    A.init();
    const p = toWorld(e);
    const ptr = { p, moved: 0, kind: 'none', t: G.t };
    pointers.set(e.pointerId, ptr);
    G.lastInput = G.t;
    G.everTouched = true;
    G.hint = null;
    G.ripples.push({ x: p[0], y: p[1], t: 0 });
    switch (G.phase) {
      case 'carry':
        if (G.phaseT > 0.15 && G.bale) G.bale.go = true;
        return;
      case 'afterglow':
        if (G.phaseT > 3) startDelivery();
        return;
      case 'delivery':
        return;
    }
    const h = hitTest(p);
    ptr.kind = h.kind;
    switch (h.kind) {
      case 'estop':
        toggleSleep();
        return;
      case 'bolt':
        fixBolt();
        return;
      case 'steam':
        fanSteam();
        return;
      case 'green':
        greenDown();
        return;
      case 'red':
        redDown();
        return;
      case 'reel':
        ptr.reelT = 0;
        reelDown();
        return;
      case 'floater':
        h.f.mode = 'down';
        h.f.vy = 0;
        A.squeak();
        return;
      case 'stuck':
        pullStuck(h.st);
        return;
      case 'door':
        doorTap();
        return;
      case 'gate':
        toggleGate();
        return;
      case 'body':
        if (G.phase === 'overload') fanSteam();
        else knock(p);
        return;
      case 'stackbale': {
        const s = h.s;
        s.land = 0.35;
        s.poke = 1;
        if (s.bale.flags.jelly) A.jelly();
        else if (s.bale.flags.puffy) A.boing(0.6);
        else A.thud(0.5);
        if (s.bale.plush && s.bale.plush.mode === 'sit') {
          s.bale.plush.hop = 0.5;
          A.squeak();
        }
        return;
      }
      case 'mini':
        h.m.hop = 0.5;
        A.pon(900);
        return;
    }
    // 箱・おもちゃ
    if (helpTap(h)) return;
    if (G.phase === 'feed' || G.phase === 'spill') {
      ptr.kind = 'feed';
      const b = h.kind === 'item' ? h.b : pickBox(p, false);
      sendBox(b);
    } else {
      const b = h.kind === 'item' ? h.b : null;
      if (b) {
        b.wiggle = 0.45;
        A.tap();
      }
    }
  }
  // 箱や何もない所をさわったとき、もう箱を入れられない場面なら「次の一手」を手伝う
  // （でたらめに触っていても、ちゃんと先へ進むように）
  function helpTap(h) {
    const b = h.kind === 'item' ? h.b : null;
    let help = false;
    if (G.sleep || G.phase === 'press' || G.phase === 'overload') help = true;
    else if (G.phase === 'feed') {
      const full = chamberCards() + G.reserved >= G.capacity;
      const force = G.round === 0 && G.firstTurnAt === null && G.roundT > 40;
      if (G.feedLock || force) help = true;
      else if (G.gateTarget === 0 && G.chamber.length) help = true;
      else if (full && !b) help = true;
    }
    if (!help) return false;
    if (b) {
      b.wiggle = 0.45;
      A.tap();
    }
    const st = nextStep();
    if (!st || st.feed) return !!G.feedLock || G.phase !== 'feed';
    G.hint = { kind: 'step', x: st.pos[0], y: st.pos[1], hold: !!st.hold, t: 0, flash: 1 };
    if (G.t > G.helpNext) {
      G.helpNext = G.t + 0.6;
      if (st.hold) {
        // 長押しの手伝いは「ちょうどいい所まで」だけ押す
        if (G.phase === 'feed') greenDown();
        G.holdGreen = false;
        G.autoPress = G.phase === 'press';
      } else st.act();
    }
    return true;
  }

  function onMove(e) {
    const ptr = pointers.get(e.pointerId);
    if (!ptr) return;
    e.preventDefault();
    const p = toWorld(e);
    ptr.moved += Math.hypot(p[0] - ptr.p[0], p[1] - ptr.p[1]);
    ptr.p = p;
    G.lastInput = G.t;
    if (ptr.kind === 'feed' && (G.phase === 'feed' || G.phase === 'spill') && G.t - G.lastSendT > 0.09) {
      const b = pickBox(p, true);
      if (b && canFeed()) sendBox(b);
    }
  }
  function onUp(e) {
    pointers.delete(e.pointerId);
    let g = false,
      r = false;
    for (const q of pointers.values()) {
      if (q.kind === 'green') g = true;
      if (q.kind === 'red') r = true;
    }
    G.holdGreen = g;
    G.holdRed = r;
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
  // 次の一手（ヒントの手と、放っておいたときの自動）
  // ------------------------------------------------------------
  function nextStep() {
    if (G.sleep) return { pos: F.panelPos('estop'), act: toggleSleep };
    switch (G.phase) {
      case 'carry':
        if (G.bale && !G.bale.path) {
          const b = G.bale;
          return { pos: F.P(b.X0 + b.dims.W / 2, b.dims.H * 0.6, b.Z0), act: () => (b.go = true) };
        }
        return null;
      case 'overload': {
        if (G.ov && G.ov.steam > 0) {
          const h = F.panelPos('hyd');
          return { pos: [h[0], h[1] - 20], act: fanSteam };
        }
        const bo = G.bolt;
        if (bo && bo.state === 'rest') return { pos: F.P(bo.X, bo.Y, bo.Z), act: fixBolt };
        return null;
      }
      case 'press':
        if (G.kick > 0) return null;
        if (G.load < 0.85 && !G.atBottom) return { pos: F.panelPos('green'), hold: true, act: () => (G.autoPress = true) };
        if (G.bands < 3) return { pos: F.panelPos('reel'), act: reelDown };
        return { pos: F.panelPos('door'), act: doorTap };
      case 'feed': {
        if (G.hintPin && G.hintPin.t > 0) return { pos: F.panelPos('gate'), act: toggleGate };
        if (G.stuck.length) {
          const sp = stuckPos(G.stuck[0], 0);
          const b = G.stuck[0].b;
          return { pos: F.P(sp[0] + b.W / 2, sp[1] + b.H / 2, sp[2]), act: () => pullStuck(G.stuck[0]) };
        }
        if (G.gateTarget === 1) {
          const n = chamberCards() + G.reserved;
          if (n < G.capacity && cardLeft() > 0 && !G.feedLock) {
            const b = pickAuto();
            if (b) return { pos: F.P(b.X0 + b.W / 2, b.y + b.H * 0.5, b.Z0), act: () => sendBox(b, true), feed: true };
          }
          if (G.chamber.length && G.flying.length === 0 && G.gateOpen > 0.99) return { pos: F.panelPos('gate'), act: toggleGate };
          return null;
        }
        if (G.gateOpen > 0.02) return null;
        if (G.chamber.length)
          return {
            pos: F.panelPos('green'),
            hold: true,
            act: () => {
              greenDown();
              G.holdGreen = false; // 自動の一押しは「押しっぱなし」にしない
              G.autoPress = G.phase === 'press';
            },
          };
        return { pos: F.panelPos('gate'), act: toggleGate };
      }
    }
    return null;
  }

  function assist() {
    if (G.phase === 'afterglow') {
      if (G.phaseT > 8 && (!G.hint || G.hint.kind !== 'shutter')) {
        const S = F.SHUTTER;
        const p = F.P((S.X0 + S.X1) / 2, 120, F.ROOM.wallZ);
        G.hint = { kind: 'shutter', x: p[0], y: p[1], t: 0 };
      }
      return;
    }
    const st = nextStep();
    if (!st) {
      if (G.hint && G.hint.kind !== 'shutter') G.hint = null;
      return;
    }
    const idle = G.t - G.lastInput;
    const force = G.round === 0 && G.firstTurnAt === null && G.roundT > 40;
    const hintAt = G.everTouched ? 5 : 2.5;
    const autoAt = G.everTouched ? 11 : 8;
    if (idle > hintAt || force) {
      if (!G.hint || Math.hypot(G.hint.x - st.pos[0], G.hint.y - st.pos[1]) > 20) G.hint = { kind: 'step', x: st.pos[0], y: st.pos[1], hold: !!st.hold, t: 0 };
    }
    if ((idle > autoAt || force) && G.t > G.autoNext) {
      st.act();
      G.autoNext = G.t + (st.feed ? 1.1 : 1.6);
    }
  }

  // ------------------------------------------------------------
  // 進行
  // ------------------------------------------------------------
  function startDelivery() {
    setPhase('delivery');
    G.round++;
    A.rattle(2.0);
    if (G.stack.length || G.minis.length) startSwap();
    newRound(8800 + G.round * 31, true);
  }

  function startAfterglow() {
    setPhase('afterglow');
    A.fanfare();
    const rb = G.roundBales;
    let great = 0,
      funny = 0;
    for (const b of rb) {
      if (b.quality === 'great') great++;
      if (b.flags.puffy || b.flags.jelly || b.flags.ribbon || b.plush) funny++;
    }
    G.endKind = great >= 3 && great * 2 >= rb.length ? 'pika' : funny >= 2 ? 'henteko' : 'normal';
    if (G.endKind === 'pika') setTimeout(() => A.sparkle(), 900);
    if (G.endKind === 'henteko') setTimeout(() => A.boing(0.8), 700);
    if (F.stamps.found.size >= F.STAMP_IDS.length && !G.confettiDone) {
      G.confettiDone = true;
      G.confetti = 4;
    }
  }

  // ベールが床に出た瞬間の見せ場（できばえで変わる）
  function revealBale(bale) {
    const c = F.P(bale.X0 + bale.dims.W / 2, bale.dims.H + 10, bale.Z0);
    const q = bale.quality;
    if (q === 'great') {
      A.sparkle();
      for (let i = 0; i < 10; i++) star(c[0] + (Math.random() - 0.5) * 140, c[1] + (Math.random() - 0.3) * 70, 1);
      stamp('great', c[0], c[1] - 40);
    } else if (q === 'normal') {
      A.chime(G.stack.length + 2);
      stamp('normal', c[0], c[1] - 40);
    } else if (q === 'loose') {
      A.poof();
      bale.slump = 1;
      stamp('loose', c[0], c[1] - 40);
    } else if (q === 'thin') {
      A.pon(900);
      stamp('thin', c[0], c[1] - 40);
    }
    if (bale.flags.ribbon) {
      A.sparkle();
      stamp('ribbon', c[0] + 30, c[1] - 60);
    }
    if (bale.flags.puffy) {
      A.boing(0.7);
      stamp('cushion', c[0] - 30, c[1] - 60);
    }
    if (bale.flags.jelly) {
      A.jelly();
      bale.growTo = 1.3;
      stamp('sponge', c[0], c[1] - 70);
    }
    F.stamps.bales++;
    F.stamps.save();
    G.roundBales.push(bale);
  }

  function makeMini() {
    const dims = { W: 9, D: 8, H: 7 };
    const seed = Math.floor(Math.random() * 1e6);
    const bale = { dims, flags: {}, seed, tex: F.makeBaleTex(seed, [], 6, 1, dims) };
    if (G.minis.length >= 9) G.minis.shift();
    const i = G.minis.length;
    const m = { bale, X0: 268 + i * 19, Z0: 506, fly: 0, from: [B.X0 + 56, 6, B.Z0 - 6], hop: 0 };
    m.spr = F.buildBaleSprite(bale, m.X0, 0, m.Z0, V.ds);
    G.minis.push(m);
  }

  function shootBall(b) {
    b.state = 'bounce';
    const T = F.TOYS.ball;
    G.bouncers.push({ b, X: B.X0 + 60, Y: 30, Z: B.Z0 - 12, vx: (Math.random() - 0.3) * 260, vy: 430, vz: -240, rot: 0, rest: 0, r: T.W / 2 });
    A.boing(1);
    const p = F.P(B.X0 + 60, 40, B.Z0);
    puff(p[0], p[1], 1, F.sc(B.Z0));
    stamp('ball', p[0], p[1] - 100);
  }

  function update(dt) {
    G.t += dt;
    G.phaseT += dt;
    G.roundT += dt;
    const T = G.phaseT;

    // 箱の落下（山・床）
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

    // 飛んでいる物
    for (let i = G.flying.length - 1; i >= 0; i--) {
      const b = G.flying[i];
      b.fT += dt / b.fDur;
      if (b.fT >= 1) {
        G.flying.splice(i, 1);
        if (b.dest === 'floor') {
          landOnFloor(b);
          continue;
        }
        G.reserved = Math.max(0, G.reserved - 1);
        arrive(b);
        if (b.state === 'chamber') {
          if (b.toy) {
            if (b.kind === 'ball') A.boing(0.5);
            else A.squeak();
          } else A.thud(0.9);
          const o = F.P(B.X0 + 60, 120, B.Z0);
          puff(o[0], o[1], 1, F.sc(B.Z0));
        }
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
        if (it.neat) {
          // きれいに収まった：ぴたっ
          const p = F.P(B.X0 + B.inner.x0 + it.u, it.land + it.h, B.Z0 + 40);
          star(p[0], p[1], 0.5);
        }
      }
    }
    for (const st of G.stuck) {
      st.t += dt;
      if (st.wig > 0) st.wig = Math.max(0, st.wig - dt);
    }

    // 部品のなめらかな追従
    G.btnGlow = Math.max(0, G.btnGlow - dt * 1.5);
    G.redGlow = Math.max(0, G.redGlow - dt * 2);
    G.reelGlow = Math.max(0, G.reelGlow - dt * 1.5);
    G.estopGlow = Math.max(0, G.estopGlow - dt * 1.5);
    G.shake = Math.max(0, G.shake - dt * 3);
    G.gateShake = Math.max(0, G.gateShake - dt * 1.2);
    G.doorShake = Math.max(0, (G.doorShake || 0) - dt * 1.2);
    G.knock = Math.max(0, (G.knock || 0) - dt);
    G.hop = Math.max(0, G.hop - dt * 2.2);
    G.needleSpin = Math.max(0, G.needleSpin - dt);
    if (G.beaconT < 900) G.beaconT = Math.max(0, G.beaconT - dt);
    G.tilt += (G.tiltTarget - G.tilt) * Math.min(1, dt * 5);
    G.reelSpin = Math.max(0, (G.reelSpin || 0) - dt * 12);
    G.reelRot += (G.reelSpin || 0) * dt;
    if (G.hintPin) {
      G.hintPin.t -= dt;
      if (G.hintPin.t <= 0) G.hintPin = null;
    }
    // リールの長押し：帯が次々に出る
    for (const ptr of pointers.values()) {
      if (ptr.kind !== 'reel') continue;
      ptr.reelT += dt;
      if (ptr.reelT > 0.55) {
        ptr.reelT -= 0.35;
        reelDown();
      }
    }
    for (let i = G.bandFly.length - 1; i >= 0; i--) {
      G.bandFly[i].t += dt / (G.bandFly[i].ok ? 0.45 : 0.8);
      if (G.bandFly[i].t >= 1) G.bandFly.splice(i, 1);
    }

    // ゲート（つまると途中で止まって傾く）
    if (!G.sleep && (G.phase === 'feed' || G.phase === 'spill')) {
      const tgt = G.gateTarget;
      const lim = G.stuck.length ? 0.9 : 0;
      const sp = dt / 0.9;
      const before = G.gateOpen;
      if (G.gateOpen < tgt) G.gateOpen = Math.min(tgt, G.gateOpen + sp);
      else if (G.gateOpen > tgt) {
        G.gateOpen = Math.max(tgt, G.gateOpen - sp);
        if (lim > 0 && G.gateOpen <= lim) {
          G.gateOpen = lim;
          if (!G.gateJam) {
            G.gateJam = 1;
            A.clank(0.9);
            A.thud(0.7);
            G.shake = 0.25;
            beacon(1.5);
            const p = F.panelPos('gate');
            stamp('jam', p[0], p[1] - 120);
          }
        }
        if (before > 0 && G.gateOpen === 0) {
          G.feedLock = false;
          A.clank(0.8);
          G.shake = 0.15;
        }
      }
    }
    G.gateTilt += ((G.gateJam ? 0.06 : 0) - G.gateTilt) * Math.min(1, dt * 10);

    if (G.sleep) {
      G.sleepT = (G.sleepT || 0) + dt;
      if (Math.random() < dt * 2.5) {
        const p = F.P(B.X0 + 60 + (Math.random() - 0.5) * 60, 300, B.Z0 + 20);
        G.particles.push({ type: 'bubble', x: p[0], y: p[1], vx: (Math.random() - 0.5) * 20, vy: -30 - Math.random() * 20, size: 3 + Math.random() * 4, life: 0, max: 2.2 });
      }
    }

    switch (G.phase) {
      case 'feed': {
        // ぜんぶ片づいたら一日の終わり
        if (cardLeft() === 0 && !G.chamber.some((it) => !it.b.toy) && G.flying.length === 0 && !G.stuck.length && !G.bale) {
          startAfterglow();
        }
        break;
      }
      case 'press': {
        if (G.sleep) break;
        const P = G.press;
        const yMin = B.floorY + P.hSolid;
        const span = Math.max(4, P.top - yMin);
        const down = G.holdGreen || G.drive > 0 || G.autoPress;
        const up = G.holdRed || G.upDrive > 0;
        G.drive = Math.max(0, G.drive - dt);
        G.upDrive = Math.max(0, G.upDrive - dt);
        let c0 = G.platenY < P.top ? (P.top - G.platenY) / span : 0;
        let v = 0;
        if (G.kick > 0) {
          G.kick = Math.max(0, G.kick - dt);
          v = 170 * (G.kick / 0.5);
        } else if (up) v = 85;
        else if (down) v = -(70 * (1 - 0.72 * F.clamp(c0, 0, 1)) + 8);
        G.platenY += v * dt;
        if (G.platenY >= B.platenTop) {
          G.platenY = B.platenTop;
          if (up && !G.kick) {
            releasePress();
            break;
          }
        }
        let atBottom = false;
        if (G.platenY <= yMin) {
          G.platenY = yMin;
          atBottom = true;
        }
        G.atBottom = atBottom;
        const c = G.platenY < P.top ? F.clamp((P.top - G.platenY) / span, 0, 1) : 0;
        G.load = c;
        P.maxC = Math.max(P.maxC, c);
        if (c > 0 && !P.contacted) {
          P.contacted = true;
          if (G.firstTurnAt === null) G.firstTurnAt = G.roundT;
          A.crunch(1);
        }
        // 押しすぎ（いちばん下でさらに押し続ける）
        if (atBottom && down && !G.kick) G.overT += dt;
        else G.overT = Math.max(0, G.overT - dt * 0.12);
        const pr = Math.pow(c, 1.2) * 0.95 + G.overT * 0.16;
        G.pressure += (pr - G.pressure) * Math.min(1, dt * 6);
        if (G.autoPress && (c >= 0.93 || atBottom)) {
          G.autoPress = false;
          G.drive = 0;
        }
        // モーター音
        const moving = v !== 0 && !(atBottom && v < 0 && G.overT === 0);
        if (moving || (atBottom && down)) {
          G.motorIdle = 0;
          if (!G.motorRun) {
            A.motorOn();
            G.motorRun = true;
          }
        } else if (G.motorRun) {
          G.motorIdle += dt;
          if (G.motorIdle > 0.3) {
            A.motorOff();
            G.motorRun = false;
          }
        }
        A.motorLoad(F.clamp(c * 1.2 + G.overT, 0, 1));
        if (c > 0 && v < 0 && !atBottom) {
          if (Math.random() < dt * (10 - v * 0.3)) A.crunch(F.clamp(0.4 + c, 0.3, 1.2));
          G.shake = Math.max(G.shake, 0.06 + c * 0.1);
          if (Math.random() < dt * 12) debris();
          if (Math.random() < dt * 5) {
            const o = F.P(B.X0 + F.rr(Math.random, 25, 95), G.platenY - 5, B.Z0 - 2);
            puff(o[0], o[1], 0.5, F.sc(B.Z0));
          }
        }
        if (atBottom && down && Math.random() < dt * 6) A.creak();
        // ちょうどいい所に来た合図
        if (c >= 0.85 && !P.okChimed) {
          P.okChimed = true;
          A.chime(5);
          G.reelGlow = 1.5;
        }
        // ボールが押し板をはね返す
        if (P.has.ball && !P.bounced && c > 0.12 && v < 0) {
          P.bounced = true;
          G.kick = 0.5;
          G.autoPress = false;
          G.drive = 0;
          A.boing(1);
          G.shake = 0.3;
        }
        // 風船がゲートのすき間からにゅるっと逃げる
        if (P.has.balloon && !P.balloonOut && G.platenY < P.top + 8) {
          P.balloonOut = true;
          const k = G.chamber.findIndex((it) => it.b.toy && it.b.kind === 'balloon');
          if (k >= 0) {
            const b = G.chamber[k].b;
            G.chamber.splice(k, 1);
            b.state = 'float';
            G.floaters.push({ b, X: B.X0 + 60, Y: 150, Z: B.Z0 - 8, vy: 0, mode: 'squeeze', t: 0, ph: Math.random() * 6 });
            A.stretch();
            const p = F.P(B.X0 + 60, 200, B.Z0);
            stamp('balloon', p[0], p[1] - 60);
          }
        }
        if (G.pressure > 1.27) startOverload();
        break;
      }
      case 'overload': {
        G.ov.t += dt;
        G.pressure += (1.3 - G.pressure) * Math.min(1, dt * 4);
        if (G.ov.steam > 0 && Math.random() < dt * (5 + 4 * G.ov.steam)) {
          const h = F.panelPos('hyd');
          steamPuff(h[0] + (Math.random() - 0.5) * 30, h[1] - 50, G.ov.steam / 3);
          if (Math.random() < 0.3) {
            const c = F.P(B.X0 + 60, 336, B.Z0 + 44);
            steamPuff(c[0], c[1], 0.5);
          }
        }
        if (G.ov.steam > 0 && G.ov.t > (G.ov.lastHiss || 0) + 1.8) {
          G.ov.lastHiss = G.ov.t;
          A.steam(1.4);
        }
        break;
      }
      case 'whiff': {
        const top = B.platenTop,
          bot = B.floorY + 2;
        if (T < 0.4) G.platenY = F.lerp(top, bot, F.easeIn(T / 0.4));
        else if (T < 1.0) {
          if (!G.whiffHit) {
            G.whiffHit = true;
            A.whiff();
            A.heavy(0.5);
            A.needle();
            G.hop = 1;
            G.needleSpin = 1.4;
            G.shake = 0.3;
            const o = F.P(B.X0 + 60, 10, B.Z0 + 20);
            puff(o[0] - 30, o[1], 0.8, F.sc(B.Z0));
            puff(o[0] + 30, o[1], 0.8, F.sc(B.Z0));
            stamp('whiff', o[0], o[1] - 220);
            if (G.firstTurnAt === null) G.firstTurnAt = G.roundT;
          }
          G.platenY = bot + Math.abs(Math.sin((T - 0.4) * 10)) * 22 * (1 - (T - 0.4) / 0.6);
        } else G.platenY = bot;
        // 扉が少し開いて、ちびベールがころん
        if (T > 1.1 && T < 1.9) G.doorAngle = 0.5 * Math.sin(((T - 1.1) / 0.8) * Math.PI);
        else G.doorAngle = 0;
        if (T > 1.3 && !G.miniOut) {
          G.miniOut = true;
          makeMini();
          A.pon(1000);
        }
        if (T > 1.9 && T <= 3.0) G.platenY = F.lerp(bot, top, F.easeInOut((T - 1.9) / 1.1));
        if (T > 3.0) {
          G.whiffHit = false;
          G.miniOut = false;
          G.platenY = top;
          if (G.motorRun) {
            A.motorOff();
            G.motorRun = false;
          }
          G.gateTarget = 1;
          A.slide(0.8);
          setPhase('feed');
        }
        break;
      }
      case 'peek': {
        G.doorAngle = 0.55 * Math.sin(F.clamp(T / 1.0, 0, 1) * Math.PI);
        if (T > 0.3 && !G.peeked) {
          G.peeked = true;
          const o = F.P(B.X0 + 60, 10, B.Z0 - 4);
          puff(o[0], o[1], 0.7, F.sc(B.Z0));
        }
        if (T > 1.0) {
          G.peeked = false;
          G.doorAngle = 0;
          A.clank(0.4);
          setPhase('feed');
        }
        break;
      }
      case 'spill': {
        const open = F.clamp(T / 0.5, 0, 1);
        if (!G.spillClosing) G.doorAngle = 1.62 * F.easeOut(open);
        if (T > 0.45 && G.spillList.length && T > (G.spillNext || 0)) {
          G.spillNext = T + 0.14;
          const it = G.spillList.shift();
          const k = G.chamber.indexOf(it);
          if (k >= 0) G.chamber.splice(k, 1);
          it.b.state = 'pile';
          const from = [B.X0 + B.inner.x0 + it.u - it.b.W / 2, Math.min(40, it.v), B.Z0 - 8];
          toFloor(it.b, from, 'spill');
          it.b.fDur *= 0.8;
          if (it.b.toy) A.boing(0.6);
          else A.thud(0.6);
          if (!G.spilled) {
            G.spilled = true;
            if (!G.spillToys) {
              const p = F.panelPos('door');
              stamp('spill', p[0], p[1] - 80);
            }
          }
        }
        if (!G.spillList.length && T > Math.max(0.6, (G.spillNext || 0) + 0.5)) {
          if (!G.spillClosing) {
            G.spillClosing = T;
            A.creak();
          }
          const k = F.clamp((T - G.spillClosing) / 0.6, 0, 1);
          G.doorAngle = 1.62 * (1 - F.easeInOut(k));
          if (G.platenY < B.platenTop) G.platenY = Math.min(B.platenTop, G.platenY + 90 * dt);
          if (k >= 1 && G.platenY >= B.platenTop) {
            G.doorAngle = 0;
            G.spillClosing = 0;
            G.spillNext = 0;
            G.spilled = false;
            G.chamber = [];
            G.cols.fill(B.floorY);
            G.packSq = 1;
            G.press = null;
            G.load = 0;
            G.overT = 0;
            if (G.bands) bandDrop(0);
            G.bands = 0;
            A.clank(0.5);
            setPhase('feed');
          }
        }
        break;
      }
      case 'burst': {
        if (T < 0.35) G.doorAngle = 1.62 * F.easeOut(T / 0.35);
        if (T >= 0.25 && !G.burstDone) {
          G.burstDone = true;
          doBurst();
        }
        if (T > 1.4) G.doorAngle = 1.62 * (1 - F.easeInOut(F.clamp((T - 1.4) / 0.7, 0, 1)));
        if (T > 1.6 && T <= 3.0) {
          if (!G.motorRun) {
            A.motorOn();
            G.motorRun = true;
          }
          G.platenY = Math.min(B.platenTop, G.platenY + 100 * dt);
        }
        if (T > 3.0) {
          G.burstDone = false;
          G.doorAngle = 0;
          G.platenY = B.platenTop;
          if (G.motorRun) {
            A.motorOff();
            G.motorRun = false;
          }
          G.press = null;
          G.load = 0;
          G.overT = 0;
          G.bands = 0;
          G.gateTarget = 1;
          A.slide(0.8);
          setPhase('feed');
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
        if (G.bale.ball && T > 0.4) {
          const b = G.bale.ball;
          G.bale.ball = null;
          shootBall(b);
        }
        G.pressure += (0.55 - G.pressure) * Math.min(1, dt * 3);
        G.doorAngle = 1.62 * F.easeOutBack(F.clamp(T / 1.1, 0, 1));
        if (T > 1.2) {
          G.revealed = false;
          G.bale.spr = F.buildBaleSprite(G.bale, G.bale.X0, 0, B.Z0 - 92, V.ds);
          G.bale.state = 'eject';
          setPhase('ejecting');
          A.motorOn();
          G.motorRun = true;
        }
        break;
      }
      case 'ejecting': {
        G.pressure += (0.1 - G.pressure) * Math.min(1, dt * 4);
        if (T < 0.35) G.platenY = F.lerp(G.ejY0, G.ejY0 + 14, T / 0.35);
        const k = F.clamp((T - 0.3) / 0.75, 0, 1);
        const e = F.easeIn(k);
        G.bale.Z0 = F.lerp(B.Z0 + 4, B.Z0 - 92, e);
        G.bale.Y0 = k < 0.7 ? B.floorY : F.lerp(B.floorY, 0, (k - 0.7) / 0.3);
        if (T > 0.35 && !G.motorOffE) {
          G.motorOffE = true;
          A.motorOff();
          G.motorRun = false;
          A.slide(0.6);
        }
        if (k >= 1) {
          G.motorOffE = false;
          G.bale.Y0 = 0;
          A.heavy(1);
          G.shake = 0.3;
          const c = F.P(G.bale.X0 + G.bale.dims.W / 2, 0, G.bale.Z0);
          puff(c[0] - 50, c[1], 1.4, 1.8);
          puff(c[0] + 50, c[1], 1.4, 1.8);
          G.bale.state = 'floor';
          revealBale(G.bale);
          setPhase('carry');
        }
        break;
      }
      case 'carry': {
        const bale = G.bale;
        if (!bale.path) {
          const wait = bale.flags.jelly || bale.plush ? 2.2 : 1.0;
          if (T > wait || bale.go) {
            const slot = slotFor(bale);
            if (!slot) {
              startSwap();
              break;
            }
            if (G.swapT !== null) break;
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
            // 下のベールに座っていたぬいぐるみは、ぴょんと床へ
            for (const s of G.stack) {
              if (s.pal !== slot.pal || !s.bale.plush) continue;
              const pl = s.bale.plush;
              s.bale.plush = null;
              pl.b.state = 'pile';
              toFloor(pl.b, [s.X0 + s.bale.dims.W / 2 - pl.b.W / 2, s.Y0 + s.bale.dims.H, s.Z0], 'hop');
              A.squeak();
            }
            const entry = { pal: slot.pal, bale, X0: slot.X0, Y0: slot.Y0, Z0: slot.Z0, land: 0.35 };
            entry.spr = F.buildBaleSprite(bale, slot.X0, slot.Y0, slot.Z0, V.ds);
            G.stack.push(entry);
            G.bale = null;
            G.balesTotal++;
            A.heavy(0.8);
            A.chime(G.stack.length + G.round * 2);
            G.shake = 0.2;
            const c = F.P(slot.X0 + bale.dims.W / 2, slot.Y0, slot.Z0);
            puff(c[0] - 40, c[1], 1, F.sc(slot.Z0));
            puff(c[0] + 40, c[1], 1, F.sc(slot.Z0));
            setPhase('resetting');
            A.clank(0.6);
            A.creak();
          }
        }
        break;
      }
      case 'resetting': {
        G.doorAngle = 1.62 * (1 - F.easeInOut(F.clamp(T / 0.8, 0, 1)));
        if (T > 0.8 && !G.rc1) {
          G.rc1 = true;
          A.clank(0.9);
          A.motorOn();
          G.motorRun = true;
        }
        if (T > 0.8) {
          const k = F.clamp((T - 0.8) / 1.5, 0, 1);
          G.platenY = F.lerp(G.ejY0 + 14, B.platenTop, F.easeInOut(k));
          G.pressure += (0 - G.pressure) * Math.min(1, dt * 3);
        }
        if (T > 2.3 && !G.rc2) {
          G.rc2 = true;
          A.motorOff();
          G.motorRun = false;
          A.slide(0.8);
        }
        if (T > 2.3) G.gateOpen = F.clamp((T - 2.3) / 0.8, 0, 1);
        if (T > 3.1) {
          G.rc1 = G.rc2 = false;
          G.gateOpen = 1;
          G.gateTarget = 1;
          G.platenY = B.platenTop;
          G.doorAngle = 0;
          G.press = null;
          G.load = 0;
          G.overT = 0;
          G.bands = 0;
          A.clank(0.5);
          computeCapacity();
          setPhase('feed');
          G.lastInput = Math.max(G.lastInput, G.t - 3);
        }
        break;
      }
      case 'afterglow': {
        G.warm = Math.min(1, G.warm + dt / 4);
        if (G.endKind === 'pika' && Math.random() < dt * 6 && G.stack.length) {
          const s = G.stack[Math.floor(Math.random() * G.stack.length)];
          const c = F.P(s.X0 + Math.random() * s.bale.dims.W, s.Y0 + Math.random() * s.bale.dims.H, s.Z0);
          star(c[0], c[1], 0.8);
        }
        if (G.endKind === 'henteko' && G.stack.length) {
          const i = Math.floor(T * 2.5) % G.stack.length;
          const s = G.stack[i];
          if (s.waveI !== Math.floor(T * 2.5)) {
            s.waveI = Math.floor(T * 2.5);
            s.land = 0.35;
            if (T < 12) A.pon(500 + (i % 5) * 120);
          }
        }
        if (T > 24) startDelivery();
        break;
      }
      case 'delivery': {
        G.warm = Math.max(0, G.warm - dt / 5);
        G.hint = null;
        G.shutterOpen = F.clamp(T / 1.6, 0, 1);
        G.outside = G.shutterOpen;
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
        if (all && T > 2 && G.swapT === null) {
          G.order = F.sortPile(G.boxes.filter((b) => b.state === 'pile'));
          G.pileDirty = true;
          G.palletIn = 1;
          computeCapacity();
          G.gateTarget = 1;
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

    // 満杯のパレットを運び出し、空のパレットを入れる
    if (G.swapT !== null) {
      G.swapT += dt;
      const S = G.swapT;
      if (S < 2.6) G.stackDX = Math.max(0.001, F.easeIn(S / 2.6));
      else {
        if (G.stack.length || G.minis.length) {
          G.stack = [];
          G.minis = [];
        }
        G.stackDX = 0;
        G.palletIn = Math.min(1, (S - 2.6) / 1.2);
        if (G.palletIn >= 1) G.swapT = null;
      }
    }
    // 積んだベールのアニメ（着地・ぷるぷる・ふくらみ・ぬいぐるみ）
    const baleAnim = (bale) => {
      if (bale.growTo && bale.grow < bale.growTo) bale.grow = Math.min(bale.growTo, bale.grow + dt * 0.25);
      if (bale.slump > 0) bale.slump = Math.max(0, bale.slump - dt * 0.8);
      const pl = bale.plush;
      if (pl) {
        if (bale.state === 'floor' || bale.path || bale.onStack) pl.t += dt;
        if (pl.mode === 'flat' && pl.t > 1.0) {
          pl.mode = 'pop';
          pl.t = 0;
          A.boing(0.8);
          A.squeak();
          const c = F.P(bale.X0 + bale.dims.W / 2, bale.Y0 + bale.dims.H + 20, bale.Z0);
          stamp('plush', c[0], c[1] - 40);
        } else if (pl.mode === 'pop' && pl.t > 0.45) {
          pl.mode = 'sit';
          pl.t = 0;
        }
        if (pl.hop > 0) pl.hop = Math.max(0, pl.hop - dt);
      }
    };
    for (const s of G.stack) {
      if (s.land > 0) s.land = Math.max(0, s.land - dt);
      s.bale.onStack = true;
      baleAnim(s.bale);
    }
    if (G.bale) baleAnim(G.bale);
    for (const m of G.minis) {
      if (m.fly < 1) m.fly = Math.min(1, m.fly + dt / 0.7);
      if (m.hop > 0) m.hop = Math.max(0, m.hop - dt);
    }

    // 外れたボルト
    const bo = G.bolt;
    if (bo) {
      if (bo.state === 'fly') {
        bo.vy -= 980 * dt;
        bo.X += bo.vx * dt;
        bo.Y += bo.vy * dt;
        bo.Z += bo.vz * dt;
        bo.rot += 12 * dt;
        if (bo.Y <= 2.4) {
          bo.Y = 2.4;
          if (bo.vy < -80) {
            bo.vy = -bo.vy * 0.4;
            A.click();
          } else {
            bo.vy = 0;
            bo.vx *= 0.95;
            bo.vz *= 0.95;
            if (Math.abs(bo.vx) + Math.abs(bo.vz) < 8) bo.state = 'rest';
          }
          bo.vx *= 0.9;
          bo.vz *= 0.9;
        }
        if (bo.Z < 330) bo.vz = Math.abs(bo.vz);
      } else if (bo.state === 'back') {
        bo.t += dt / 0.55;
        const k = F.easeInOut(F.clamp(bo.t, 0, 1));
        const h = F.BOLT_HOME;
        bo.X = F.lerp(bo.from[0], h.X, k);
        bo.Z = F.lerp(bo.from[2], h.Z, k);
        bo.Y = F.lerp(bo.from[1], h.Y, k) + Math.sin(k * Math.PI) * 60;
        bo.rot += 20 * dt;
        if (bo.t >= 1) {
          bo.state = 'home';
          A.click();
          A.pon(1200);
          checkFixed();
        }
      }
    }

    // 天井の風船
    for (let i = G.floaters.length - 1; i >= 0; i--) {
      const f = G.floaters[i];
      f.t += dt;
      if (f.mode === 'squeeze') {
        if (f.t > 0.6) {
          f.mode = 'rise';
          f.vy = 10;
        }
      } else if (f.mode === 'rise') {
        f.vy = Math.min(90, f.vy + 120 * dt);
        f.Y += f.vy * dt;
        f.X += Math.sin(f.t * 2 + f.ph) * 10 * dt;
        f.Z -= 20 * dt;
        if (f.Y >= 352) {
          f.Y = 352;
          f.mode = 'float';
          A.pon(800);
        }
      } else if (f.mode === 'float') {
        f.Y = 352 + Math.sin(f.t * 1.6 + f.ph) * 4;
      } else if (f.mode === 'down') {
        f.vy = Math.max(-60, f.vy - 40 * dt);
        f.Y += f.vy * dt;
        f.X += Math.sin(f.t * 2 + f.ph) * 14 * dt;
        if (f.Y <= 40) {
          G.floaters.splice(i, 1);
          f.b.state = 'pile';
          toFloor(f.b, [f.X - f.b.W / 2, f.Y, f.Z], 'float');
        }
      }
    }
    // はねるボール
    for (let i = G.bouncers.length - 1; i >= 0; i--) {
      const o = G.bouncers[i];
      o.vy -= 980 * dt;
      o.X += o.vx * dt;
      o.Y += o.vy * dt;
      o.Z += o.vz * dt;
      o.rot += (o.vx / o.r) * dt;
      if (o.Y <= 0) {
        o.Y = 0;
        if (o.vy < -60) {
          o.vy = -o.vy * 0.62;
          A.boing(F.clamp(o.vy / 400, 0.2, 0.9));
          o.squash = 0.25;
        } else o.vy = 0;
        o.vx *= 0.97;
        o.vz *= 0.97;
      }
      if (o.X < -120 || o.X > 470) o.vx = -o.vx * 0.8;
      if (o.Z < 260) o.vz = Math.abs(o.vz) * 0.8;
      if (o.Z > 470) o.vz = -Math.abs(o.vz) * 0.8;
      o.X = F.clamp(o.X, -120, 470);
      o.squash = Math.max(0, (o.squash || 0) - dt * 2);
      if (o.Y === 0 && o.vy === 0) {
        o.vx *= 1 - dt * 2.5;
        o.vz *= 1 - dt * 2.5;
        if (Math.abs(o.vx) + Math.abs(o.vz) < 12) {
          G.bouncers.splice(i, 1);
          o.b.state = 'pile';
          toFloor(o.b, [o.X - o.r, 0, o.Z], 'roll');
          o.b.fDur = 0.25;
          o.b.peak = 10;
        }
      }
    }

    // スタンプ
    for (let i = G.stampFly.length - 1; i >= 0; i--) {
      const s = G.stampFly[i];
      s.t += dt / 1.3;
      if (s.t >= 1) {
        G.stampFly.splice(i, 1);
        A.stamp();
        buildBoard();
        const sl = F.stampSlot(s.i);
        for (let k = 0; k < 6; k++) star(sl.x + (Math.random() - 0.5) * 40, sl.y + (Math.random() - 0.5) * 30, 0.6);
      }
    }
    for (let i = G.stampPing.length - 1; i >= 0; i--) {
      G.stampPing[i].t += dt;
      if (G.stampPing[i].t > 1) G.stampPing.splice(i, 1);
    }
    if (G.confetti > 0) {
      G.confetti -= dt;
      if (Math.random() < dt * 40) {
        const BD = F.STAMP_BOARD;
        const p = F.P(F.lerp(BD.X0, BD.X1, Math.random()), BD.Y1, BD.Z);
        const cols = ['#e23c34', '#f4c22a', '#2f78d4', '#3aa65a', '#e870a0'];
        G.particles.push({ type: 'bit', x: p[0], y: p[1], vx: (Math.random() - 0.5) * 200, vy: -100 - Math.random() * 100, size: 2 + Math.random() * 2, rot: 0, vr: (Math.random() - 0.5) * 20, color: cols[Math.floor(Math.random() * 5)], life: 0, max: 2.2 });
      }
    }

    // ヒントと自動
    assist();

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
      } else if (p.type === 'star' || p.type === 'bubble') {
        p.vx *= 1 - dt * 2;
      } else {
        p.vx *= 1 - dt * 1.5;
        p.vy *= 1 - dt * (p.type === 'steam' ? 0.6 : 1.5);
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
      if (G.particles.length > 140) return;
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
  function steamPuff(x, y, k, blow) {
    if (G.particles.length > 140) return;
    G.particles.push({
      type: 'steam',
      x: x + (Math.random() - 0.5) * 16,
      y,
      vx: blow ? (Math.random() - 0.2) * 260 : (Math.random() - 0.5) * 20,
      vy: blow ? -60 - Math.random() * 60 : -50 - Math.random() * 40,
      size: (12 + Math.random() * 10) * (0.6 + k * 0.6),
      grow: 26,
      life: 0,
      max: 1.4 + Math.random() * 0.8,
    });
  }
  function star(x, y, k) {
    if (G.particles.length > 150) return;
    G.particles.push({ type: 'star', x, y, vx: (Math.random() - 0.5) * 30, vy: -20 - Math.random() * 30, size: (5 + Math.random() * 5) * k, life: 0, max: 0.9 + Math.random() * 0.5, rot: Math.random() });
  }
  function debris() {
    if (G.particles.length > 140) return;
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
    if (b.restY === 0 || b.y < 1) drawBoxShadow(b, b.X0, 0, b.Z0, b.toy ? 0.2 : 0.38);
    else if (!b.toy) drawBoxShadow(b, b.X0, b.restY, b.Z0, 0.22);
    let rot = 0,
      dy = F.py(b.y, b.Z0) - F.py(b.sprY, b.Z0);
    if (b.wiggle > 0) rot = Math.sin(b.wiggle * 40) * b.wiggle * 0.12;
    if (b.toy) {
      // おもちゃはときどき動く（さわってみたくなるように）
      const ph = G.t * 1.3 + b.phase;
      if (b.kind === 'balloon') {
        rot += Math.sin(ph) * 0.06;
        dy += Math.sin(ph * 1.7) * 3;
      } else if (b.kind === 'plush') {
        const k = (G.t + b.phase) % 5;
        if (k < 0.4) dy -= Math.sin((k / 0.4) * Math.PI) * 6;
      } else if (b.kind === 'ball') {
        const k = (G.t + b.phase) % 6;
        if (k < 0.5) dy -= Math.abs(Math.sin((k / 0.5) * Math.PI * 2)) * 4;
      }
    }
    if (rot) {
      const bx = F.px(b.X0 + b.W / 2, b.Z0),
        by = F.py(b.y, b.Z0);
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(rot);
      ctx.translate(-bx, -by);
      ctx.drawImage(s.c, s.x, s.y + dy, s.w, s.h);
      ctx.restore();
    } else {
      ctx.drawImage(s.c, s.x, s.y + dy, s.w, s.h);
    }
  }

  // 山（静止中）は1枚にまとめて描く。おもちゃは動くので別に描く
  function pileMoving() {
    if (G.buildQueue.length) return true;
    for (const b of G.order) {
      if (b.state !== 'pile' || b.toy) continue;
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
      if (b.state !== 'pile' || !b.spr || b.toy) continue;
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
    for (const b of G.order) if (b.state === 'pile' && !b.toy) drawPileBox(b);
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
    const pressing = !!G.press && (G.phase === 'press' || G.phase === 'overload' || G.phase === 'burst');
    const top = pressing ? G.press.top : 170;
    const comp = pressing && G.platenY < top ? F.clamp((G.platenY - B.floorY) / (top - B.floorY), 0.04, 1) : 1;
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
    if (pressing && G.press.tex && G.chamber.length) {
      const a = F.smooth((0.62 - comp) / 0.35) * (G.press.M > 0.5 ? 1 : 0.4);
      if (a > 0.01) {
        const z = B.Z0 + 4;
        const s = F.sc(z);
        const yTop = G.platenY;
        g.globalAlpha = a;
        g.drawImage(G.press.tex.front, F.px(B.X0 + B.inner.x0, z), F.py(yTop, z), BL.W * s, (yTop - B.floorY) * s);
        g.globalAlpha = 1;
      }
    }
    if (G.bale && G.bale.state === 'chamber') {
      const z = B.Z0 + 4;
      const s = F.sc(z);
      const D = G.bale.dims;
      const yTop = B.floorY + D.H;
      g.drawImage(G.bale.tex.front, F.px(G.bale.X0, z), F.py(yTop, z), D.W * s, D.H * s);
    }
    // 押しつぶしの折れ線
    if (comp < 0.97 && comp > 0.2 && G.chamber.length) {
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

  // ベールの伸び縮み（ぷるぷる・ふっくら・へたり）
  function baleScale(bale, poke) {
    let sy = bale.grow || 1,
      sx = 1;
    if (bale.slump > 0) {
      const k = Math.sin(bale.slump * Math.PI);
      sy *= 1 - 0.1 * k;
      sx *= 1 + 0.05 * k;
    }
    if (bale.flags && bale.flags.jelly) {
      const w = Math.sin(G.t * 5 + bale.phase) * (0.025 + (poke || 0) * 0.06);
      sy *= 1 + w;
      sx *= 1 - w * 0.6;
    } else if (poke) {
      const w = Math.sin(G.t * 18) * poke * 0.04;
      sy *= 1 + w;
      sx *= 1 - w * 0.5;
    }
    if (bale.flags && bale.flags.puffy) {
      const w = Math.sin(G.t * 1.8 + bale.phase) * 0.018;
      sy *= 1 + w;
      sx *= 1 + w * 0.6;
    }
    return [sx, sy];
  }

  function drawPlushOn(bale, X0, Y0, Z0, sy, dy) {
    const pl = bale.plush;
    if (!pl) return;
    const D = bale.dims;
    const s = F.sc(Z0 + 10);
    const cx = F.px(X0 + D.W / 2 + 8, Z0 + 10);
    let by = F.py(Y0 + D.H * sy, Z0 + 10) - (dy || 0);
    let flat = 0;
    if (pl.mode === 'flat') flat = 1;
    else if (pl.mode === 'pop') flat = F.clamp(1 - F.easeOutBack(F.clamp(pl.t / 0.45, 0, 1)), -0.3, 1);
    if (pl.hop > 0) by -= Math.sin((pl.hop / 0.5) * Math.PI) * 12;
    F.drawToy(ctx, 'plush', cx, by, s, { flat: Math.max(0, flat) });
  }

  function withScale(cx, by, sx, sy, fn) {
    if (sx === 1 && sy === 1) return fn();
    ctx.save();
    ctx.translate(cx, by);
    ctx.scale(sx, sy);
    ctx.translate(-cx, -by);
    fn();
    ctx.restore();
  }

  function drawBale(bale) {
    const D = bale.dims;
    if (bale.Y0 < 3 || bale.state === 'carry' || bale.path) {
      const sh = F.clamp(1 - bale.Y0 / 160, 0.05, 1);
      drawBoxShadow(D, bale.X0, 0, bale.Z0, 0.4 * sh * sh);
    }
    const [sx, sy] = bale.state === 'floor' ? baleScale(bale) : [1, 1];
    const cx = F.px(bale.X0 + D.W / 2, bale.Z0),
      by = F.py(bale.Y0, bale.Z0);
    withScale(cx, by, sx, sy, () => F.drawSpriteAt(ctx, bale.spr, D, bale.X0, bale.Y0, bale.Z0, 0, 1));
    if (bale.state === 'floor') drawPlushOn(bale, bale.X0, bale.Y0, bale.Z0, sy);
  }

  function drawToyAt(kind, X, Y, Z, o) {
    const s = F.sc(Z);
    F.drawToy(ctx, kind, F.px(X, Z), F.py(Y, Z), s, o || {});
  }

  function drawStackFor(pi, mx, mz, moving) {
    let lift = 0;
    const list = G.stack.filter((s) => s.pal === pi).sort((a, b) => a.Y0 - b.Y0);
    for (const s of list) {
      const D = s.bale.dims;
      if (moving) {
        drawBoxShadow(D, s.X0 + mx, s.Y0, s.Z0 + mz, 0.3);
        F.drawSpriteAt(ctx, s.spr, D, s.X0 + mx, s.Y0, s.Z0 + mz);
        continue;
      }
      const bounce = s.land > 0 ? Math.sin((s.land / 0.35) * Math.PI) * 4 : 0;
      drawBoxShadow(D, s.X0, s.Y0, s.Z0, 0.3);
      const poke = s.land > 0 ? s.land / 0.35 : 0;
      const [sx, sy] = baleScale(s.bale, poke);
      const cx = F.px(s.X0 + D.W / 2, s.Z0),
        by = F.py(s.Y0, s.Z0) - lift - bounce;
      withScale(cx, by, sx, sy, () => ctx.drawImage(s.spr.c, s.spr.x, s.spr.y - lift - bounce, s.spr.w, s.spr.h));
      // 上に乗るベールはふくらんだぶんだけ持ち上がる
      lift += D.H * (sy - 1) * F.sc(s.Z0);
      if (s.bale.plush) drawPlushOn(s.bale, s.X0, s.Y0, s.Z0, 1, lift + bounce);
      if (G.endKind === 'pika' && G.phase === 'afterglow') {
        // ぴかぴかの山：光が走る
        const k = (G.t * 0.5 + s.Y0 * 0.003) % 1;
        const x = F.lerp(F.px(s.X0, s.Z0), F.px(s.X0 + D.W, s.Z0), k);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.25;
        ctx.drawImage(F.glowW, x - 20, F.py(s.Y0 + D.H, s.Z0) - lift - 20, 40, D.H * F.sc(s.Z0) + 40);
        ctx.restore();
      }
    }
  }

  function drawStarP(x, y, r, a) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.fillStyle = '#fff6b0';
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const rr = i % 2 ? r * 0.28 : r;
      const an = (i * Math.PI) / 4;
      ctx.lineTo(Math.cos(an) * rr, Math.sin(an) * rr);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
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

    // スタンプ台
    if (C.board) {
      ctx.drawImage(C.board.c, C.board.x, C.board.y, C.board.w, C.board.h);
      for (const pg of G.stampPing) {
        const sl = F.stampSlot(pg.i);
        ctx.strokeStyle = `rgba(255,240,150,${1 - pg.t})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(sl.x, sl.y, sl.r * (1 + pg.t * 0.8), 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    // シャッターと外光
    if (G.shutterOpen > 0.001 || G.outside > 0.01) F.drawShutter(ctx, C.shutter, G.shutterOpen, G.outside);
    // 余韻で強まる分だけ日だまりを足す（加算合成なので背景の分と合わせて同じ明るさ）
    F.drawSunbeam(ctx, (1 - SUN_BASE) * G.warm, G.t, 'floor');
    // パレットとベールの山（満杯の山は手前右へ運び出され、空のパレットが同じ道で入ってくる）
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
      if (G.stackDX > 0 || m === 0) drawStackFor(pi, mx, mz, G.stackDX > 0);
    }
    // ちびベール（空振りで出た小さな塊）
    for (const mi of G.minis) {
      if (!mi.spr) continue;
      const D = mi.bale.dims;
      if (mi.fly < 1) {
        const k = mi.fly;
        const X = F.lerp(mi.from[0], mi.X0, k),
          Z = F.lerp(mi.from[2], mi.Z0, k);
        const Y = F.lerp(mi.from[1], 0, k) + Math.sin(k * Math.PI) * 30;
        F.drawSpriteAt(ctx, mi.spr, D, X, Y, Z, k * 6);
      } else {
        const hop = mi.hop > 0 ? Math.sin((mi.hop / 0.5) * Math.PI) * 14 : 0;
        drawBoxShadow(D, mi.X0, 0, mi.Z0, 0.3);
        ctx.drawImage(mi.spr.c, mi.spr.x, mi.spr.y - hop, mi.spr.w, mi.spr.h);
      }
    }
    // 日差し（午後の光。余韻で強く）
    F.drawSunbeam(ctx, SUN_BASE + (1 - SUN_BASE) * G.warm, G.t);
    // 運搬中のベール（操作盤より奥）
    const bale = G.bale;
    const baleBehind = bale && bale.path && bale.Z0 > B.Z0 - 14 && bale.X0 > B.X1 + 20;
    if (baleBehind) drawBale(bale);

    // 圧縮機：室内 → 本体 → ゲート → 扉（傾き・ぴょこん・ゆれ）
    const bs = G.phase === 'press' && G.load > 0 ? (Math.random() - 0.5) * G.shake * 3 : 0;
    ctx.save();
    ctx.translate(bs, -G.hop * Math.abs(Math.sin(G.hop * Math.PI * 2)) * 14);
    if (G.knock > 0) ctx.translate(Math.sin(G.knock * 60) * G.knock * 4, 0);
    if (Math.abs(G.tilt) > 0.0005) {
      const pv = F.P(B.X1, 0, B.Z0);
      ctx.translate(pv[0], pv[1]);
      ctx.rotate(-G.tilt);
      ctx.translate(-pv[0], -pv[1]);
    }
    F.drawInterior(ctx, { platenY: G.platenY, drawContent: drawChamberContent });
    // 飛び込む途中の箱（開口の内側）
    for (const b of G.flying) {
      if (b.dest === 'floor') continue;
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
      F.drawSpriteAt(ctx, bale.spr, bale.dims, bale.X0, bale.Y0, bale.Z0, 0, 1);
      ctx.restore();
    }
    const body = C.body;
    ctx.drawImage(body.c, body.x, body.y, body.w, body.h);
    if (G.bolt && G.bolt.state !== 'home') F.drawBoltHole(ctx);
    F.drawBeacon(ctx, !G.sleep ? G.beaconT > 0 : Math.sin(G.t * 2) > 0.3, G.t);
    F.drawGate(ctx, C.gate, G.gateOpen, G.gateTilt, Math.sin(G.t * 60) * G.gateShake * 4);
    // はみ出した箱（ゲートの手前に突き出す）
    for (let i = 0; i < G.stuck.length; i++) {
      const st = G.stuck[i];
      const p = stuckPos(st, i);
      const wob = Math.sin(st.t * 3 + i) * 0.03 + (st.wig > 0 ? Math.sin(st.wig * 40) * 0.1 : 0);
      F.drawSpriteAt(ctx, st.b.spr, st.b, p[0], p[1], p[2], st.rot + wob, 0.85);
    }
    // 排出中：手前に出た部分
    if (bale && bale.state === 'eject' && bale.Z0 < B.Z0) {
      const D = bale.dims;
      const zf = Math.min(B.Z0, bale.Z0 + D.D);
      const pts = [];
      for (const X of [bale.X0, bale.X0 + D.W]) for (const Y of [bale.Y0, bale.Y0 + D.H]) for (const Z of [bale.Z0, zf]) pts.push(F.P(X, Y, Z));
      ctx.save();
      F.poly(ctx, hull(pts));
      ctx.clip();
      F.drawSpriteAt(ctx, bale.spr, D, bale.X0, bale.Y0, bale.Z0, 0, 1);
      ctx.restore();
    }
    if (bale && bale.state === 'floor' && !bale.path) drawBale(bale);
    ctx.save();
    if (G.doorShake > 0) ctx.translate(Math.sin(G.t * 60) * G.doorShake * 3, 0);
    F.drawDoor(ctx, C.door, G.doorAngle, V.ds);
    if (G.doorAngle < 0.02) {
      let prog = 1;
      for (const bf of G.bandFly) if (bf.ok && bf.i === G.bands - 1) prog = bf.t;
      F.drawDoorBands(ctx, G.bands, prog);
    }
    ctx.restore();
    // 圧力計：空振りでくるくる回る
    const needle = G.needleSpin > 0 ? Math.PI * 0.75 + (1.4 - G.needleSpin) * 14 : undefined;
    F.drawPanel(
      ctx,
      {
        pressure: G.pressure,
        needle,
        power: !G.sleep,
        busy: G.phase !== 'feed' && G.phase !== 'afterglow' && G.phase !== 'delivery',
        full: G.phase === 'feed' && (G.packSq < 0.62 || G.stuck.length > 0),
        btnGlow: G.btnGlow + (G.phase === 'feed' && G.gateOpen === 0 && G.chamber.length ? 0.5 + 0.4 * Math.sin(G.t * 6) : 0),
        greenDown: G.holdGreen || G.drive > 0,
        redDown: G.holdRed || G.upDrive > 0,
        redGlow: G.redGlow,
        reelRot: G.reelRot,
        reelLeft: 1 - G.bands / 6,
        reelGlow: G.reelGlow + (G.phase === 'press' && G.load >= 0.85 && G.bands < 3 ? 0.35 + 0.3 * Math.sin(G.t * 6) : 0),
      },
      G.t
    );
    F.drawEStop(ctx, G.sleep, G.estopGlow + (G.sleep ? 0.4 + 0.3 * Math.sin(G.t * 3) : 0), G.t);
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
    } else {
      if (pileMoving()) {
        for (const b of G.order) if (b.state === 'pile' && !b.toy) drawPileBox(b);
        G.pileDirty = true;
      } else {
        if (G.pileDirty || !C.pile) buildPileCache();
        const P = C.pile;
        if (P) ctx.drawImage(P.c, P.x, P.y, P.w, P.h);
      }
      for (const b of G.order) if (b.state === 'pile' && b.toy) drawPileBox(b);
    }

    // 運搬中のベール（手前）
    if (bale && bale.path && !baleBehind) {
      drawBale(bale);
    }
    // はねるボール
    for (const o of G.bouncers) {
      const s = F.sc(o.Z);
      const sq = o.squash || 0;
      drawBoxShadow({ W: o.r * 2, D: o.r * 2 }, o.X - o.r, 0, o.Z - o.r, 0.3 * F.clamp(1 - o.Y / 200, 0.2, 1));
      F.drawToy(ctx, 'ball', F.px(o.X, o.Z), F.py(o.Y, o.Z), s, { rot: o.rot, flat: sq });
    }

    // 飛んでいる物
    for (const b of G.flying) {
      const p = flyPos(b);
      if (b.dest !== 'floor' && p[2] > B.Z0 - 8) continue;
      const sh = F.clamp(1 - p[1] / 250, 0.1, 1);
      drawBoxShadow(b, p[0], 0, p[2], 0.25 * sh);
      if (b.spr) F.drawSpriteAt(ctx, b.spr, b, p[0], p[1], p[2], p[3], p[4]);
    }
    // 結束バンドが飛んでいく
    for (const bf of G.bandFly) {
      const R0 = B.reel;
      const a = F.P(R0.x - R0.r * 0.8, R0.y, R0.z);
      let tx, ty;
      if (bf.ok) {
        const n = Math.max(1, G.bands);
        const X = B.X0 + 14 + (92 * (bf.i + 1)) / (n + 1);
        const p = F.P(X, 74, B.Z0 - 2);
        tx = p[0];
        ty = p[1];
      } else {
        const p = F.P(B.X1 + 20, 0, B.Z0 - 30);
        tx = p[0] + (bf.drop ? -60 - bf.i * 10 : 0);
        ty = p[1];
      }
      const k = F.easeInOut(F.clamp(bf.t, 0, 1));
      const mx = (a[0] + tx) / 2 + (bf.ok ? -20 : 40),
        my = Math.min(a[1], ty) - (bf.ok ? 60 : 30) + (bf.ok ? 0 : Math.sin(bf.t * 20) * 10 * (1 - bf.t));
      ctx.strokeStyle = '#efcb3a';
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.globalAlpha = bf.ok ? 1 : 1 - k * 0.8;
      ctx.beginPath();
      const steps = 14;
      for (let i = 0; i <= steps; i++) {
        const u = (i / steps) * k;
        const x = (1 - u) * (1 - u) * a[0] + 2 * (1 - u) * u * mx + u * u * tx;
        const y = (1 - u) * (1 - u) * a[1] + 2 * (1 - u) * u * my + u * u * ty;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.lineCap = 'butt';
    }
    // 外れたボルト
    if (G.bolt && G.bolt.state !== 'home') {
      const bo = G.bolt;
      const p = F.P(bo.X, bo.Y, bo.Z);
      if (bo.state === 'rest') {
        const k = 0.5 + 0.5 * Math.sin(G.t * 5);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.3 + 0.25 * k;
        ctx.drawImage(F.glowW, p[0] - 45, p[1] - 45, 90, 90);
        ctx.restore();
        // 「ここだよ」の輪
        const rr = 18 + ((G.t * 30) % 26);
        ctx.strokeStyle = 'rgba(255,230,120,' + (0.7 * (1 - (rr - 18) / 26)).toFixed(3) + ')';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(p[0], p[1] + 4, rr, rr * 0.45, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      F.drawBolt(ctx, p[0], p[1], F.sc(bo.Z) * (bo.state === 'back' ? 3 - 1.6 * F.clamp(bo.t, 0, 1) : 3), bo.rot);
    }

    // パーティクル
    for (const p of G.particles) {
      const k = p.life / p.max;
      if (p.type === 'dust' || p.type === 'steam') {
        ctx.globalAlpha = (1 - k) * (p.type === 'steam' ? 0.75 : 0.9);
        ctx.drawImage(p.type === 'steam' ? C.steam : C.dust, p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
      } else if (p.type === 'star') {
        ctx.globalAlpha = Math.sin(k * Math.PI);
        drawStarP(p.x, p.y, p.size, p.rot + k);
      } else if (p.type === 'bubble') {
        ctx.globalAlpha = Math.sin(k * Math.PI) * 0.7;
        ctx.strokeStyle = '#cfe6ff';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(p.x + Math.sin(p.life * 3) * 4, p.y, p.size, 0, Math.PI * 2);
        ctx.stroke();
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
    // 天井の風船
    for (const f of G.floaters) {
      let o = { sway: Math.sin(f.t * 1.3 + f.ph) * 4 };
      let X = f.X,
        Y = f.Y,
        Z = f.Z;
      if (f.mode === 'squeeze') {
        const k = F.clamp(f.t / 0.6, 0, 1);
        o.flat = 0.6 * (1 - k);
        Y = 150 + k * 30;
      }
      drawToyAt('balloon', X, Y, Z, o);
    }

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
    // シールがボードへ飛んでいく
    for (const s of G.stampFly) {
      const sl = F.stampSlot(s.i);
      const k = F.clamp(s.t, 0, 1);
      let x, y, r;
      if (k < 0.35) {
        const a = F.easeOutBack(k / 0.35);
        x = s.x;
        y = s.y - a * 20;
        r = 34 * a;
      } else {
        const e = F.easeInOut((k - 0.35) / 0.65);
        x = F.lerp(s.x, sl.x, e);
        y = F.lerp(s.y - 20, sl.y, e) - Math.sin(e * Math.PI) * 80;
        r = F.lerp(34, sl.r, e);
      }
      if (r > 1) F.drawStampIcon(ctx, s.id, x, y, r);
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
    const x = h.x,
      y = h.y;
    const hd = C.hand;
    const fade = F.clamp(h.t / 0.3, 0, 1);
    ctx.globalAlpha = fade;
    if (h.hold) {
      // 長押し：押したまま、輪がふくらむ
      const cyc = (h.t % 2.2) / 2.2;
      const down = cyc > 0.2 && cyc < 0.85;
      const off = down ? 0 : 22;
      const sc = 1.25 * (down ? 0.94 : 1);
      if (down) {
        const k = (cyc - 0.2) / 0.65;
        ctx.strokeStyle = 'rgba(140,255,160,0.9)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(x, y, 16, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2);
        ctx.stroke();
      }
      ctx.drawImage(hd.c, x + off * 0.6 - hd.ox * sc, y + off - hd.oy * sc, (hd.c.width / hd.s) * sc, (hd.c.height / hd.s) * sc);
    } else {
      const cyc = (h.t % 1.4) / 1.4;
      const press = cyc > 0.45 && cyc < 0.65 ? 1 : 0;
      const off = (1 - F.smooth(Math.min(1, cyc / 0.45))) * 26 + (cyc > 0.65 ? F.smooth((cyc - 0.65) / 0.35) * 26 : 0);
      const sc = 1.25 * (press ? 0.94 : 1);
      if (press) {
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x, y, 14 + (cyc - 0.45) * 120, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.drawImage(hd.c, x + off * 0.6 - hd.ox * sc, y + off - hd.oy * sc, (hd.c.width / hd.s) * sc, (hd.c.height / hd.s) * sc);
    }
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
    ctx.fillRect(0, 0, 520 * V.dpr, 22 * V.dpr);
    ctx.fillStyle = '#0f0';
    ctx.font = `${12 * V.dpr}px monospace`;
    ctx.fillText(`${avg.toFixed(1)}ms max${mx.toFixed(0)} ${G.phase} ch${G.chamber.length} st${G.stuck.length} pk${G.packSq.toFixed(2)} c${G.load.toFixed(2)} p${G.pressure.toFixed(2)} bd${G.bands} q${V.quality}`, 6, 15 * V.dpr);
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
  const ev = (x, y, id) => ({ preventDefault() {}, pointerId: id || 99, clientX: x * V.vs + V.ox, clientY: y * V.vs + V.oy });
  window.__f87 = {
    G,
    V,
    F,
    tapWorld(x, y) {
      onDown(ev(x, y));
      onUp(ev(x, y));
    },
    downWorld(x, y, id) {
      onDown(ev(x, y, id));
    },
    upWorld(id) {
      onUp(ev(0, 0, id));
    },
    pos(name) {
      return F.panelPos(name);
    },
    sendN(n) {
      G.lastInput = G.t;
      G.everTouched = true;
      for (let i = 0; i < n; i++) {
        G.phase === 'feed' && sendBox(pickBox([900, 700], false, isCard));
      }
    },
    sendToy(kind) {
      G.lastInput = G.t;
      const b = G.order.find((o) => o.toy && o.kind === kind && o.state === 'pile');
      return b ? sendBox(b) : false;
    },
    toyPos(kind) {
      const b = G.order.find((o) => o.toy && o.kind === kind && o.state === 'pile');
      return b ? F.P(b.X0 + b.W / 2, b.y + b.H / 2, b.Z0) : null;
    },
    stuckPos() {
      if (!G.stuck.length) return null;
      const sp = stuckPos(G.stuck[0], 0);
      const b = G.stuck[0].b;
      return F.P(sp[0] + b.W / 2, sp[1] + b.H / 2, sp[2]);
    },
    boltPos() {
      return G.bolt ? F.P(G.bolt.X, G.bolt.Y, G.bolt.Z) : null;
    },
    floaterPos() {
      const f = G.floaters.find((o) => o.mode === 'float');
      return f ? F.P(f.X, f.Y + 30, f.Z) : null;
    },
    addToy(kind) {
      // 確認用：おもちゃを床に出す
      const b = F.makeToy(kind, 70000 + Math.floor(Math.random() * 1e4));
      G.boxes.push(b);
      toFloor(b, [B.X0 + 60, 40, B.Z0 - 10], 'test');
    },
    stamps: F.stamps,
    setSpeed(v) {
      G.speed = v;
    },
    endDay() {
      startAfterglow();
    },
  };
})();
