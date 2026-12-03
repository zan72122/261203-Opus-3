/* f81 松ぼっくりの開閉 — 進行・入力・演出・合成
   水分・温度・置き場所・開き具合・色・倒れ具合といった「いまの状態」で、同じ操作でも結果が変わる。
   何もしなければ、これまでどおり 約24秒で開き始め 約41秒でひらききる。 */
(function () {
  'use strict';
  const F = window.F81;
  const U = F.U, A = F.A, Book = F.Book;
  const QS = new URLSearchParams(location.search);
  const DEBUG = QS.has('debug');
  const SPEED = +(QS.get('speed') || 1);
  const NOWORKER = QS.has('noworker');
  const SEED = 11;
  const YAW = 0.3;
  const canvas = document.getElementById('c');
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, DPR = 1;
  const cam = new F.Camera();
  const model = new F.Cone(SEED); // 進行の計算用（描画はワーカー側の同じモデル）
  const N = model.N;
  const SUN_DIR = norm([-0.6, 0.62, 0.5]);
  let BG = null, SEEDSPR = [], BRANCH = null, CAN = null, DROPSPR = null, HAND = null;
  let ICE = null, STONE = null, POT = null, BOTS = [];

  // 時間の目安（操作がなくても約45秒で開ききる）
  const AUTO_SUN = 5.5, SUNRISE = 2.6, AUTO_GUST = 3.6, HINT_DELAY = 2.6;
  const MAX_FLY_SEEDS = 12;
  const SOAK = 1.8; // 水がこれより多いと、びしょびしょで閉じたまま開かなくなる
  const POUR_RATE = 0.47; // じょうろの水（1秒あたり）
  // 色水：あか・きいろ・あお（絵の具のまざり方で混ぜる）
  const BOTTLE_CSS = [
    ['#d8332a', '#f27a60', '#8e1d18'],
    ['#f0c419', '#ffe68a', '#b58a00'],
    ['#2f6fd0', '#79aef2', '#1a3f86'],
  ];
  const BOTTLE_RYB = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

  function norm(v) {
    const l = Math.hypot(v[0], v[1], v[2]);
    return [v[0] / l, v[1] / l, v[2] / l];
  }
  const rt = () => performance.now() / 1000; // 実時間（指のリズムは早送りに関係なく測る）
  const lerp3 = (a, b, t) => [U.lerp(a[0], b[0], t), U.lerp(a[1], b[1], t), U.lerp(a[2], b[2], t)];

  // ------------------------------------------------------------------ 状態
  const rnd = U.rng((Date.now() & 0xffff) ^ 2024);
  const S = {
    phase: 'wet', stageT: 0, t: 0, idle: 0,
    sky: 'over', skyT: 0,
    sun: 0, cloud: 1, D: 0, wetC: 1, plankWet: 1, gold: 0, flood: 0,
    water: 1, logged: false, frozen: false, frost: 0, parch: 0, parched: false, over: 0, burstT: -99, burstLeft: 0,
    temp: 0, place: 'table', plate: { ice: 0, warm: 0 }, hopT: 0,
    tipA: 0, tipV: 0, tipDir: 1, tipped: false, tipIdle: 0, coneTaps: [],
    open: new Float32Array(N), seeds: new Uint8Array(N).fill(3), checked: new Uint8Array(N),
    stuck: new Float32Array(N).fill(1), stuckChk: new Uint8Array(N),
    delay: new Float32Array(N), dur: new Float32Array(N), openT: 0,
    gusts: [], windX: 0, windAbs: 0, wob: 0, wobV: 0, lastGust: -9, lastSwipe: -9, lastUserGust: -9, rushT: -9,
    released: 0, dripT: 1.2, birdT: 3, crackT: 0, strainT: 2, graded: false, cycle: 0,
    can: 0, canPose: 0, pour: null, canX: 0, canY: 0, canRYB: [0, 0, 0], canDye: 0,
    dyeRYB: new Float32Array(N * 3), dyeAmt: new Float32Array(N), dyeIRYB: new Float32Array(N * 3), dyeIAmt: new Float32Array(N),
    dyeO: new Float32Array(N * 4), dyeI: new Float32Array(N * 4), dyeVer: 0, dyeDirty: false, dyeT: 0,
    rain: 0, rainK: 0, skyTaps: [],
    bot: [0, 0, 0], potWob: 0, sproutT: 0,
    q: { gentle: 0, harsh: 0, warmT: 0, iceT: 0 },
    steamT: 0, steamOff: 0, halfDone: false, pourEndT: -9, squeeze: false, squeezeT: 0, seedShakeT: 0,
    hint: 0, hintTg: null,
  };
  let OPEN_MAX = 0;
  for (let i = 0; i < N; i++) {
    const s = model.sc[i].s;
    S.delay[i] = 0.4 + s * 8.0 + rnd() * 2.4;
    S.dur[i] = 4.2 + rnd() * 1.6;
    OPEN_MAX = Math.max(OPEN_MAX, S.delay[i] + S.dur[i]);
  }
  const P = {
    drops: [], drips: [], fly: [], ripples: [], streaks: [], needles: [], motes: [], seeds: [], water: [], taps: [], ground: [],
    steam: [], sparks: [], flakes: [], rain: [], blobs: [], icicles: [], ice: [], dust: [],
  };
  const PR = { ice: null, warm: null, pot: null, bots: [], tableY: 0 }; // 道具の置き場所（画面座標）

  // ------------------------------------------------------------------ 松ぼっくりの描画（ワーカー）
  const CV = {
    worker: null, R: null, ready: false, busy: false, has: false,
    rs: +(QS.get('rs') || 0), rsAuto: !QS.get('rs'), hq: false, hqDone: false,
    box: null, bw: 0, bh: 0, img: F.canvas(4, 4), ictx: null, bufs: [],
    anch: null, meta: null, smInfo: null, maskC: F.canvas(224, 224), maskS: F.canvas(64, 64), lift: 0,
    sent: { open: new Float32Array(N).fill(-1), wet: -1, sun: -1, gold: -1, seeds: new Uint8Array(N), key: '', over: -1, parch: -1, frost: -1, dye: -1 },
    lastReq: 0, lastFast: 0, stable: 0, geoN: 0, rsT: 0, frames: 0, ms: 0, msGeo: 0, lastStats: null,
  };
  CV.ictx = CV.img.getContext('2d');

  function initRenderer() {
    if (!NOWORKER && window.Worker && location.protocol !== 'file:') {
      try {
        CV.worker = new Worker('js/worker.js');
        CV.worker.onmessage = (e) => {
          if (e.data.type === 'ready') CV.ready = true;
          else if (e.data.type === 'frame') onFrame(e.data);
        };
        CV.worker.onerror = () => fallback();
        CV.worker.postMessage({ type: 'init', seed: SEED });
        setTimeout(() => {
          if (!CV.ready) fallback();
        }, 4000);
        return;
      } catch (e) {
        /* fall through */
      }
    }
    fallback();
  }
  function fallback() {
    if (CV.R) return;
    if (CV.worker) {
      try {
        CV.worker.terminate();
      } catch (e) {}
    }
    CV.worker = null;
    CV.R = new F.Renderer(new F.Cone(SEED));
    CV.ready = true;
    CV.busy = false;
  }

  function computeBox() {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    // 乾かしすぎで大きく反り返ったときも入るように、少し広め
    for (const x of [-0.78, 0.78])
      for (const y of [-0.02, 1.14])
        for (const z of [-0.78, 0.78]) {
          const p = cam.project(x, y, z);
          x0 = Math.min(x0, p[0]);
          x1 = Math.max(x1, p[0]);
          y0 = Math.min(y0, p[1]);
          y1 = Math.max(y1, p[1]);
        }
    CV.box = { x0: Math.floor(x0 - 4), y0: Math.floor(y0 - 4), x1: Math.ceil(x1 + 4), y1: Math.ceil(y1 + 4) };
  }

  function lightParams() {
    const s = S.sun, g = S.gold;
    const sunCol = lerp3([1.7, 1.52, 1.27], [1.85, 1.42, 0.98], g);
    const skyCol = lerp3([0.95, 0.97, 1.0], lerp3([0.5, 0.56, 0.68], [0.48, 0.47, 0.55], g), s);
    const bounceCol = lerp3([0.22, 0.2, 0.17], [0.38, 0.3, 0.21], s);
    return { sunCol, skyCol, bounceCol };
  }

  function requestRender(rs, geo) {
    const box = CV.box;
    const bw = Math.ceil((box.x1 - box.x0) * rs), bh = Math.ceil((box.y1 - box.y0) * rs);
    const L = lightParams();
    const parch = Math.min(1, S.parch);
    const Pm = {
      w: bw, h: bh,
      cam: { pos: cam.pos, right: cam.right, up: cam.up, fwd: cam.fwd, F: cam.F * rs, cx: (cam.cx - box.x0) * rs, cy: (cam.cy - box.y0) * rs },
      open: S.open.slice(), seeds: S.seeds.slice(), wet: S.wetC, sun: S.sun * 0.98, sunDir: SUN_DIR,
      sunCol: L.sunCol, skyCol: L.skyCol, bounceCol: L.bounceCol, yaw: YAW, exposure: 1,
      over: S.over, parch, frost: S.frost,
      dyeO: S.dyeVer ? S.dyeO.slice() : null, dyeI: S.dyeVer ? S.dyeI.slice() : null,
    };
    const meta = { x0: box.x0, y0: box.y0, rs, key: layoutKey, geo: !!geo };
    CV.sent.open.set(S.open);
    CV.sent.seeds.set(S.seeds);
    CV.sent.wet = S.wetC;
    CV.sent.sun = S.sun;
    CV.sent.gold = S.gold;
    CV.sent.key = layoutKey;
    CV.sent.over = S.over;
    CV.sent.parch = parch;
    CV.sent.frost = S.frost;
    CV.sent.dye = S.dyeVer;
    CV.lastReq = performance.now();
    CV.busy = true;
    if (CV.worker) {
      const buf = CV.bufs.pop() || null;
      CV.worker.postMessage({ type: 'render', P: Pm, buf, meta }, buf ? [buf] : []);
    } else {
      const buf = new ArrayBuffer(bw * bh * 4);
      Pm.out = new Uint8ClampedArray(buf);
      Pm.anchOut = new Float32Array(N * 16);
      const res = CV.R.render(Pm);
      onFrame({ w: bw, h: bh, buf, anch: Pm.anchOut, smInfo: res.smInfo, mask: res.smInfo ? CV.R.smMask : null, lift: res.lift, stats: CV.R.stats, meta });
    }
  }

  function onFrame(m) {
    CV.busy = false;
    if (m.meta.key !== layoutKey) {
      if (CV.worker) CV.bufs.push(m.buf);
      return;
    }
    if (CV.img.width !== m.w || CV.img.height !== m.h) {
      CV.img.width = m.w;
      CV.img.height = m.h;
    }
    CV.ictx.putImageData(new ImageData(new Uint8ClampedArray(m.buf, 0, m.w * m.h * 4), m.w, m.h), 0, 0);
    if (CV.worker) CV.bufs.push(m.buf);
    CV.anch = m.anch;
    CV.meta = m.meta;
    CV.lift = m.lift;
    CV.smInfo = m.smInfo;
    if (m.mask) updateMask(m.mask);
    CV.has = true;
    CV.frames++;
    CV.lastStats = m.stats;
    if (m.stats) {
      CV.ms = CV.ms ? CV.ms * 0.85 + m.stats.total * 0.15 : m.stats.total;
      if (m.meta.rs === CV.rs && m.meta.geo) {
        CV.geoN++;
        CV.msGeo = CV.geoN > 4 ? CV.msGeo * 0.85 + m.stats.total * 0.15 : m.stats.total;
        // 動いている間の描画が遅い端末では、次から少し粗くする（最初の数回は JIT のあたため中なので見ない）
        if (CV.rsAuto && CV.geoN > 12 && CV.msGeo > 48 && CV.rs > 1.0 && performance.now() - CV.rsT > 1500) {
          CV.rs = Math.max(1.0, +(CV.rs - 0.125).toFixed(3));
          CV.rsT = performance.now();
          CV.msGeo = 0;
          CV.geoN = 0;
        }
      }
    }
  }

  function updateMask(mask) {
    const n = 224;
    const g = CV.maskC.getContext('2d');
    const img = g.createImageData(n, n);
    const d = img.data;
    for (let i = 0; i < n * n; i++) {
      d[i * 4] = 18;
      d[i * 4 + 1] = 12;
      d[i * 4 + 2] = 8;
      d[i * 4 + 3] = mask[i];
    }
    g.putImageData(img, 0, 0);
    const s = CV.maskS.getContext('2d');
    s.clearRect(0, 0, 64, 64);
    s.drawImage(CV.maskC, 0, 0, 64, 64);
  }

  function maybeRender(dt) {
    if (!CV.ready || CV.busy || !CV.box) return;
    let dOpen = 0;
    for (let i = 0; i < N; i++) {
      const d = Math.abs(S.open[i] - CV.sent.open[i]);
      if (d > dOpen) dOpen = d;
    }
    let seedsCh = false;
    for (let i = 0; i < N; i++)
      if (S.seeds[i] !== CV.sent.seeds[i]) {
        seedsCh = true;
        break;
      }
    const geo = dOpen > 0.0012 || Math.abs(S.over - CV.sent.over) > 0.004;
    const fast =
      Math.abs(S.wetC - CV.sent.wet) > 0.005 || Math.abs(S.sun - CV.sent.sun) > 0.006 || seedsCh || CV.sent.key !== layoutKey ||
      Math.abs(S.frost - CV.sent.frost) > 0.01 || Math.abs(Math.min(1, S.parch) - CV.sent.parch) > 0.01 || S.dyeVer !== CV.sent.dye;
    const shade = fast || Math.abs(S.gold - CV.sent.gold) > 0.03;
    const now = performance.now();
    if (geo) CV.stable = 0;
    else CV.stable += dt;
    // 形が動いている間はふつうの解像度、止まったら高精細（ワーカーがある時だけ）
    const hqRs = CV.worker ? Math.max(CV.rs, Math.min(DPR, 1.6)) : CV.rs;
    if (geo) {
      CV.hqDone = false;
      requestRender(CV.rs, true);
      return;
    }
    // 乾いていく途中など色がどんどん変わる間はふつうの解像度
    const hq = CV.stable > 0.45 && !fast && now - CV.lastFast > 600;
    if (fast) CV.lastFast = now;
    if (shade) {
      if (now - CV.lastReq < (hq ? 150 : 110) && CV.sent.key === layoutKey) return;
      CV.hqDone = hq;
      requestRender(hq ? hqRs : CV.rs);
      return;
    }
    if (!CV.hqDone && hq && CV.meta && CV.meta.rs < hqRs - 0.01) {
      CV.hqDone = true;
      requestRender(hqRs);
    }
  }

  // ------------------------------------------------------------------ レイアウト
  let layoutKey = '';
  function layout() {
    W = window.innerWidth;
    H = window.innerHeight;
    DPR = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    cam.setup(W, H);
    layoutKey = W + 'x' + H + '@' + DPR;
    computeBox();
    if (CV.rsAuto) CV.rs = DPR >= 2 ? 1.25 : 1;
    BG = F.buildBackground(cam, W, H, DPR);
    bgCur = null;
    bgKey = '';
    bgMix = null;
    const u = cam.unit;
    const seedL = Math.round(0.3 * u * DPR * 1.1);
    SEEDSPR = [F.buildSeedSprite(seedL, 0), F.buildSeedSprite(seedL, 1)];
    BRANCH = F.buildBranch(Math.max(W, H) * 0.5);
    CAN = F.buildCan(u * 0.42 * DPR);
    CAN.glow = buildGlow(CAN.c, Math.round(10 * DPR));
    DROPSPR = buildDrop(Math.round(48 * DPR));
    HAND = buildHand(Math.round(u * 0.24 * DPR));
    ICE = F.buildIce(u * 0.4 * DPR);
    STONE = F.buildStone(u * 0.38 * DPR);
    POT = F.buildPot(u * 0.24 * DPR);
    BOTS = BOTTLE_CSS.map((c) => F.buildBottle(u * 0.2 * DPR, c));
    Book.layout(W, H, DPR);
    layoutProps();
    // 台の上の松葉（ころがっているもの）
    P.ground = [];
    const gr = U.rng(77);
    const spots = [[-1.12, 0.5, 0.3], [-0.85, -0.75, 2.6], [0.95, -0.45, 0.15], [1.15, 0.72, 2.9]];
    for (const sp of spots) {
      P.ground.push({ x: sp[0] + (gr() - 0.5) * 0.2, z: sp[1], a: sp[2] + (gr() - 0.5) * 0.4, len: 0.55 + gr() * 0.25, jig: 0, col: gr() });
    }
    P.drops = [];
    P.icicles = [];
    S.dropsMade = false;
    CV.hqDone = false;
  }

  // 道具の置き場所（画面座標）。縦向きと横向きで置き方を変える
  function layoutProps() {
    const u = cam.unit, bx = cam.baseX, by = cam.baseY;
    const por = cam.portrait;
    const cl = (x) => U.clamp(x, W * 0.07, W * 0.93);
    const depth = (x, y) => {
      const p = cam.toPlank(x, y);
      if (!p) return 1;
      return cam.dist / cam.project(p[0], 0, p[1])[2];
    };
    const mk = (x, y) => ({ x: cl(x), y, k: depth(cl(x), y) });
    PR.ice = por ? mk(bx - 0.56 * u, by - 0.1 * u) : mk(bx - 0.98 * u, by - 0.16 * u);
    PR.warm = por ? mk(bx + 0.58 * u, by - 0.36 * u) : mk(bx + 0.96 * u, by - 0.34 * u);
    PR.pot = por ? mk(bx - 0.5 * u, by - 0.62 * u) : mk(bx - 0.64 * u, by - 0.56 * u);
    const b0 = por ? mk(bx - 0.62 * u, by + 0.3 * u) : mk(bx - 1.02 * u, by + 0.17 * u);
    PR.bots = [0, 1, 2].map((i) => ({ x: Math.max(W * 0.05, b0.x - 0.15 * u + i * 0.15 * u), y: b0.y + (i === 1 ? 0.02 * u : 0), k: b0.k }));
    PR.tableY = cam.project(0, 0, -2.7)[1];
    // 植木鉢の土の位置（ワールド）：種が飛んでいく先
    const potBase = cam.toPlank(PR.pot.x, PR.pot.y + (POT.h - POT.ay) / DPR * PR.pot.k * 0.85);
    if (potBase) {
      const zc = cam.project(potBase[0], 0, potBase[1])[2];
      const pxPerW = cam.F / zc;
      PR.potW = { x: potBase[0], z: potBase[1], y: ((POT.h - POT.ay) / DPR * PR.pot.k * 0.85) / pxPerW };
    } else PR.potW = { x: -1, z: -1, y: 0.2 };
  }

  function buildDrop(s) {
    const c = F.canvas(s, s);
    const g = c.getContext('2d');
    const r = s * 0.44, cx = s / 2, cy = s / 2;
    // ほとんど透明なレンズ。上の縁がうすく暗く、下側に空の光が集まり、小さく鋭いハイライトが1つ
    let rg = g.createRadialGradient(cx, cy + r * 0.15, r * 0.5, cx, cy, r);
    rg.addColorStop(0, 'rgba(255,250,240,0.04)');
    rg.addColorStop(0.85, 'rgba(24,12,4,0.1)');
    rg.addColorStop(1, 'rgba(24,12,4,0.26)');
    g.fillStyle = rg;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.fill();
    rg = g.createRadialGradient(cx, cy + r * 0.45, 0, cx, cy + r * 0.45, r * 0.6);
    rg.addColorStop(0, 'rgba(240,236,226,0.42)');
    rg.addColorStop(1, 'rgba(240,236,226,0)');
    g.fillStyle = rg;
    g.beginPath();
    g.arc(cx, cy, r * 0.96, 0, Math.PI * 2);
    g.fill();
    rg = g.createRadialGradient(cx - r * 0.3, cy - r * 0.4, 0, cx - r * 0.3, cy - r * 0.4, r * 0.2);
    rg.addColorStop(0, 'rgba(255,255,255,0.95)');
    rg.addColorStop(0.5, 'rgba(255,255,255,0.6)');
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg;
    g.beginPath();
    g.arc(cx - r * 0.3, cy - r * 0.4, r * 0.2, 0, Math.PI * 2);
    g.fill();
    return c;
  }

  // 手のヒント（文字なし）
  function buildHand(s) {
    const c = F.canvas(s, s * 1.25);
    const g = c.getContext('2d');
    g.translate(s * 0.5, s * 0.1);
    const k = s / 100;
    g.scale(k, k);
    const path = new Path2D();
    // 人差し指を上に向けた手（指先が 0,0）
    path.moveTo(-9, 8);
    path.quadraticCurveTo(-9, -2, 0, -2);
    path.quadraticCurveTo(9, -2, 9, 8);
    path.lineTo(9, 46);
    path.quadraticCurveTo(14, 38, 22, 42);
    path.quadraticCurveTo(28, 45, 27, 52);
    path.quadraticCurveTo(34, 48, 39, 54);
    path.quadraticCurveTo(42, 58, 41, 64);
    path.quadraticCurveTo(48, 62, 50, 70);
    path.lineTo(50, 86);
    path.quadraticCurveTo(48, 104, 30, 110);
    path.lineTo(-6, 110);
    path.quadraticCurveTo(-20, 104, -24, 90);
    path.lineTo(-34, 66);
    path.quadraticCurveTo(-36, 58, -29, 56);
    path.quadraticCurveTo(-22, 55, -16, 64);
    path.lineTo(-9, 72);
    path.closePath();
    g.shadowColor = 'rgba(0,0,0,0.35)';
    g.shadowBlur = 8;
    g.shadowOffsetY = 3;
    g.fillStyle = 'rgba(255,255,255,0.95)';
    g.fill(path);
    g.shadowColor = 'transparent';
    g.strokeStyle = 'rgba(90,90,100,0.55)';
    g.lineWidth = 2.5;
    g.stroke(path);
    g.beginPath();
    g.moveTo(9, 50);
    g.lineTo(9, 70);
    g.moveTo(27, 54);
    g.lineTo(27, 72);
    g.moveTo(41, 64);
    g.lineTo(41, 76);
    g.strokeStyle = 'rgba(90,90,100,0.3)';
    g.lineWidth = 2;
    g.stroke();
    return { c, s, tipX: s * 0.5, tipY: s * 0.1 };
  }

  // ------------------------------------------------------------------ 進行（いまの状態から段階を決める）
  function stageOf() {
    if (S.sky === 'over') return 'wet';
    if (S.sky === 'rise') return 'sunrise';
    if (S.water > 0.02 || S.logged || S.frozen) return 'dry';
    if (S.openT < OPEN_MAX - 0.01) return 'open';
    return 'after';
  }

  function startSunrise() {
    if (S.sky !== 'over') return;
    S.sky = 'rise';
    S.skyT = 0;
    A.sunrise();
  }

  // 温度：氷の上 -1 .. 台 0 .. あったかい石 +1
  const heatK = () => (S.temp >= 0 ? 1 + 1.6 * S.temp : 1 + 0.7 * S.temp); // 乾きやすさ
  const moveK = () => (S.temp >= 0 ? 1 + 1.4 * S.temp : 1 + 0.68 * S.temp); // 開け閉めの速さ

  function unlock(id, x, y, delay) {
    const first = Book.unlock(id, x, y, delay);
    setTimeout(() => A.found(first), (delay || 0) * 1000 + 450);
    return first;
  }

  function coneTopXY() {
    const X = coneXf();
    const p = xfPt(cam.baseX, cam.baseY - cam.unit * 1.05, X);
    return { x: p[0], y: Math.max(Book.y0 + 60, p[1]) };
  }

  function gust(dir, str, auto) {
    S.gusts.push({ t: S.t, dir, str });
    S.lastGust = S.t;
    A.gust(str, dir);
    // 風の筋
    const n = Math.round(4 + 5 * str);
    for (let i = 0; i < n; i++) {
      P.streaks.push({
        x: dir > 0 ? -W * (0.05 + rnd() * 0.4) : W * (1.05 + rnd() * 0.4),
        y: H * (0.18 + rnd() * 0.66),
        v: dir * W * (0.75 + rnd() * 0.5) * (0.7 + 0.5 * str),
        len: W * (0.1 + rnd() * 0.14),
        amp: H * (0.006 + rnd() * 0.02),
        ph: rnd() * 6,
        life: 0,
        max: 1.6 + rnd() * 0.6,
        a: 0.1 + rnd() * 0.1,
      });
    }
    // 舞う松葉
    const nn = auto ? 1 : 2;
    for (let i = 0; i < nn; i++) {
      P.needles.push({
        x: dir > 0 ? -W * 0.08 : W * 1.08, y: H * (0.25 + rnd() * 0.45),
        vx: dir * W * (0.35 + rnd() * 0.25), vy: -H * 0.05, a: rnd() * 6, va: (rnd() - 0.5) * 8, len: cam.unit * (0.32 + rnd() * 0.12), life: 0,
      });
    }
    // 松ぼっくりの水滴が飛ぶ
    if (P.drops.length) {
      for (let i = P.drops.length - 1; i >= 0; i--) {
        const d = P.drops[i];
        if (rnd() < 0.25 * str + 0.1) {
          P.fly.push({ x: d.x, y: d.y, vx: dir * (220 + rnd() * 260) * (cam.unit / 380), vy: -40 - rnd() * 80, r: d.r * 0.8, life: 0 });
          P.drops.splice(i, 1);
        }
      }
    }
    const st = stageOf();
    // 風で乾く（凍っていると乾かない。びしょびしょだと少ししか乾かない）
    if (S.sky !== 'over' && !S.frozen) S.water = Math.max(0, S.water - (auto ? 0.045 : 0.06) * str * (S.logged ? 0.25 : 1));
    if (st === 'open') S.openT = Math.min(OPEN_MAX, S.openT + 0.5 * str * moveK());
    // 乾かし方の記録（ゆっくりなでた やさしい風／はげしい風・連打）
    if (!auto && (st === 'dry' || st === 'open' || st === 'sunrise')) {
      if (str < 0.6) S.q.gentle++;
      else if (str >= 0.9) S.q.harsh++;
      if (rt() - S.lastUserGust < 0.5) S.q.harsh += 0.5;
      if (st === 'open' && (str >= 0.9 || rt() - S.lastUserGust < 0.5)) S.rushT = S.t;
    }
    if (!auto) S.lastUserGust = rt();
  }

  function windEnv(tau) {
    if (tau < 0) return 0;
    if (tau < 0.3) return tau / 0.3;
    return Math.exp(-(tau - 0.3) / 0.9);
  }

  let rainSent = -1;
  function update(dt) {
    S.t += dt;
    S.idle += dt;
    // 風
    let wx = 0;
    for (let i = S.gusts.length - 1; i >= 0; i--) {
      const g = S.gusts[i];
      const e = windEnv(S.t - g.t);
      if (S.t - g.t > 5) S.gusts.splice(i, 1);
      else wx += g.dir * g.str * e;
    }
    const breeze = S.sun * 0.08 * Math.sin(S.t * 0.45) * Math.sin(S.t * 0.17 + 1);
    S.windX = wx + breeze;
    S.windAbs = Math.abs(S.windX);
    A.setAir(Math.min(1, S.windAbs), S.sun);
    // ゆれ（根元を支点に）
    const target = S.windX * 0.022;
    S.wobV += ((target - S.wob) * 60 - S.wobV * 5.5) * dt;
    S.wob += S.wobV * dt;

    updateSky(dt);
    updatePlaces(dt);
    updateWater(dt);
    updateCone(dt);
    updateTip(dt);
    updatePress(dt);
    updatePour(dt);
    updatePot(dt);
    if (S.dyeDirty && S.t - S.dyeT > 0.1) updateDyeRender();
    const st = stageOf();
    if (st !== S.phase) {
      S.phase = st;
      S.stageT = 0;
    }
    S.stageT += dt;
    // 何もしなくても風が吹く
    if (st === 'dry' && S.sky === 'sun' && S.rainK < 0.3 && S.idle > AUTO_GUST && S.t - S.lastGust > AUTO_GUST) gust(S.t % 2 < 1 ? 1 : -1, 0.55, true);
    if (st === 'open' && S.idle > AUTO_GUST + 1 && S.t - S.lastGust > AUTO_GUST + 1.5) gust(S.t % 2 < 1 ? 1 : -1, 0.45, true);
    if (st === 'after' && S.idle > 8 && S.t - S.lastGust > 7) gust(rnd() < 0.5 ? 1 : -1, 0.35, true);
    // ひらききって静かだと、夕方の光
    if (st === 'after') S.gold = Math.min(1, S.gold + dt / 30);
    else S.gold = Math.max(0, S.gold - dt / 10);
    // じょうろは少しあとから出てくる
    S.can = Math.min(1, S.can + (S.t > 1.2 ? dt / 1.0 : 0));
    for (let k = 0; k < 3; k++) S.bot[k] = Math.max(0, S.bot[k] - dt);
    S.potWob = Math.max(0, S.potWob - dt * 1.5);
    // 小鳥（晴れているとき）
    if (S.sun > 0.6) {
      S.birdT -= dt;
      if (S.birdT <= 0) {
        A.bird();
        S.birdT = 4 + rnd() * 7;
      }
    }
    if (Math.abs(S.rainK - rainSent) > 0.02) {
      rainSent = S.rainK;
      A.setRain(S.rainK);
    }
    updateParticles(dt);
    Book.update(dt);
  }

  function updateSky(dt) {
    S.skyT += dt;
    if (S.sky === 'over') {
      S.sun = Math.max(0, S.sun - dt * 0.5);
      S.cloud = Math.min(1, S.cloud + dt * 0.5);
      if (S.skyT > AUTO_SUN) startSunrise();
    } else if (S.sky === 'rise') {
      const k = U.clamp(S.skyT / SUNRISE, 0, 1);
      S.sun = U.easeInOut(k);
      S.cloud = 1 - U.easeInOut(Math.min(1, k * 1.2));
      if (k >= 1) {
        S.sky = 'sun';
        S.skyT = 0;
      }
    } else {
      if (S.rain > 0) S.rain = Math.max(0, S.rain - dt);
      S.rainK += ((S.rain > 0 ? 1 : 0) - S.rainK) * Math.min(1, dt * 1.5);
      if (S.rainK < 0.002) S.rainK = 0;
      const ts = 1 - 0.68 * S.rainK, tc = 0.85 * S.rainK;
      S.sun += (ts - S.sun) * Math.min(1, dt * 1.2);
      S.cloud += (tc - S.cloud) * Math.min(1, dt * 1.2);
      if (S.rainK > 0.02) spawnRain(dt);
    }
  }

  // 氷のお皿・あったかい石：松ぼっくりの下へすべりこむ
  function placeOn(id) {
    if (S.tipped) standUp();
    const nid = S.place === id ? 'table' : id;
    S.place = nid;
    S.hopT = 0.55;
    if (nid === 'ice') A.tinkle();
    else A.tap();
    S.squeeze = false;
  }

  function updatePlaces(dt) {
    const tt = S.place === 'ice' ? -1 : S.place === 'warm' ? 1 : 0;
    S.temp += (tt - S.temp) * Math.min(1, dt * 1.1);
    for (const id of ['ice', 'warm']) {
      const tg = S.place === id ? 1 : 0;
      S.plate[id] += (tg - S.plate[id]) * Math.min(1, dt * 4.5);
      if (Math.abs(tg - S.plate[id]) < 0.002) S.plate[id] = tg;
    }
    if (S.hopT > 0) S.hopT = Math.max(0, S.hopT - dt);
    if (S.phase === 'open') {
      if (S.temp > 0.6) S.q.warmT += dt;
      if (S.temp < -0.6) S.q.iceT += dt;
    }
    // ぬれたまま あったかい石の上：ゆげ
    if (S.temp > 0.5 && S.water > 0.25 && !S.tipped) {
      if (rnd() < dt * 14 * Math.min(1, S.water) * S.temp) spawnSteam(1);
      S.steamT += dt;
      S.steamOff = 0;
      if (S.steamT > 1.2 && !S.steamDone) {
        S.steamDone = true;
        A.steam(1);
        const p = coneTopXY();
        unlock('steam', p.x, p.y);
      }
    } else {
      S.steamOff += dt;
      if (S.steamOff > 6) {
        S.steamT = 0;
        S.steamDone = false;
      }
    }
  }

  function updateWater(dt) {
    const hk = heatK();
    let evap = 0.042 * S.sun * hk;
    if (S.temp > 0) evap += 0.02 * S.temp; // 石があたたかいと、日かげでも乾く
    if (S.logged) evap = 0.042 * S.sun * 0.2 + (S.temp > 0 ? 0.11 * S.temp : 0);
    if (S.frozen || S.rainK > 0.5) evap = 0;
    S.water = Math.max(0, S.water - evap * dt);
    if (S.rainK > 0.05) {
      S.water += dt * 0.11 * S.rainK;
      S.lastWetT = S.t;
    }
    S.water = Math.min(2.4, S.water);
    // びしょびしょ（水のかけすぎ）：閉じたまま開かなくなる
    if (!S.logged && S.water > SOAK) {
      S.logged = true;
      A.drip(1);
      setTimeout(() => A.drip(0.8), 120);
      const p = coneTopXY();
      unlock('soak', p.x, p.y);
    }
    if (S.logged && S.water < 0.95) {
      S.logged = false;
      sparkle(cam.baseX, cam.baseY - cam.unit * 0.5, 14, 'rgba(200,235,255,');
      A.boing();
    }
    S.flood += ((S.logged ? 1 : 0) - S.flood) * Math.min(1, dt * (S.logged ? 0.8 : 0.12));
    // 霜・こおる（ぬれたまま氷の上に置くと、つららができて動かなくなる）
    if (S.temp < -0.5) {
      if (S.water > 0.45) S.frost = Math.min(1, S.frost + dt / 3.2);
      else if (S.frost < 0.35) S.frost = Math.min(0.35, S.frost + dt * 0.08);
    } else if (S.frost > 0) {
      S.frost = Math.max(0, S.frost - dt * (S.temp > 0.4 ? 0.45 : 0.12));
    }
    if (!S.frozen && S.frost >= 0.999) {
      S.frozen = true;
      S.squeeze = false;
      makeIcicles();
      A.tinkle();
      setTimeout(() => A.tinkle(), 180);
      const p = coneTopXY();
      unlock('ice', p.x, p.y);
    }
    if (S.frozen && S.frost < 0.6) {
      S.frozen = false;
      A.drip(1);
    }
    // からから（乾かしすぎ）：ひらききったあとも強く乾かし続けると、種がいっぺんに飛び散る
    if (S.phase === 'after' && !S.tipped && !S.parched) {
      const dryPow = S.sun * hk * 0.55 + S.windAbs * 0.9;
      if (dryPow > 0.65) S.parch += dt * (dryPow - 0.65) * 0.13;
      else S.parch = Math.max(0, S.parch - dt * 0.02);
      if (S.parch >= 1) burst();
    } else if (!S.parched) S.parch = Math.max(0, S.parch - dt * (S.water > 0.1 ? 0.5 : 0.05));
    if (S.parched && S.water > 0.12) {
      // 水をあげると、からからがおさまる
      S.parched = false;
      S.parch = 0.7;
      sparkle(cam.baseX, cam.baseY - cam.unit * 0.5, 12, 'rgba(255,240,200,');
    }
    S.over += ((S.parched ? 1 : 0) - S.over) * Math.min(1, dt * (S.parched ? 5 : 0.8));
    if (S.over < 0.002) S.over = 0;
    // 見た目のぬれ具合
    S.D = 1 - Math.min(1, S.water);
    S.wetC = S.water > 1 ? Math.min(1.3, S.water) : 1 - U.smooth(0, 1, S.D);
    const pw = 1 - U.smooth(0.08, 1, S.D);
    S.plankWet += (Math.max(pw, S.rainK * 0.9, S.flood) - S.plankWet) * Math.min(1, dt * 0.8);
  }

  function updateCone(dt) {
    const mk = moveK();
    const st = S.phase;
    // 少しの水なら半分まで、たっぷりなら全部とじる（2だんかい）
    const target = OPEN_MAX * (0.5 * (1 - U.smooth(0.03, 0.14, S.water)) + 0.5 * (1 - U.smooth(0.42, 0.8, S.water)));
    if (!S.frozen) {
      if (S.logged) S.openT = Math.max(0, S.openT - dt * 1.8 * mk);
      else if (S.water <= 0.02 && S.sky === 'sun') S.openT = Math.min(OPEN_MAX, S.openT + dt * (1 + 0.5 * Math.min(1, S.windAbs)) * mk);
      else if (S.openT > target) S.openT = Math.max(target, S.openT - dt * 2.4 * mk);
    }
    const rushed = S.temp > 0.6 || S.t - S.rushT < 0.8;
    const rushP = S.temp > 0.6 ? 0.45 : 0.25;
    const pre = S.logged || S.frozen ? 0 : U.smooth(0.72, 1, S.D) * 0.08;
    // びしょびしょなのに日が当たると、開こうとして ぷるぷる（でも開かない）
    if (S.logged && S.sun > 0.6 && !S.tipped) {
      S.strainT -= dt;
      if (S.strainT <= 0) {
        S.strainT = 2.6 + rnd() * 1.6;
        S.strainK = 1;
        A.strain();
      }
    }
    let strain = 0;
    if (S.strainK > 0) {
      S.strainK = Math.max(0, S.strainK - dt * 1.4);
      strain = 0.07 * Math.abs(Math.sin(S.strainK * 22)) * S.strainK;
    }
    // からからになりかけ：ふるえる
    const shiver = !S.parched && S.parch > 0.5 ? (S.parch - 0.5) * 0.05 * Math.sin(S.t * 41) : 0;
    let moving = 0;
    for (let i = 0; i < N; i++) {
      const s = model.sc[i].s;
      let o = U.clamp((S.openT - S.delay[i]) / S.dur[i], 0, 1);
      o = Math.max(o, pre * U.smooth(0.6, 0, s));
      // 急いで開かせた鱗片は、とちゅうで引っかかって開ききらない（いまいち）
      if (o > 0.05 && o < 0.9 && !S.stuckChk[i] && S.water <= 0.02 && rushed) {
        S.stuckChk[i] = 1;
        if (rnd() < rushP) S.stuck[i] = Math.min(0.85, o + 0.12 + rnd() * 0.15);
      }
      if (o < 0.02) {
        S.stuck[i] = 1;
        S.stuckChk[i] = 0;
      }
      o = Math.min(o, S.stuck[i]);
      if (o > 0.001 && o < 0.999 && o < S.stuck[i]) moving++;
      if (strain) o += strain * U.smooth(0.7, 0, s);
      if (shiver && o > 0.85) o = U.clamp(o + shiver * (i & 1 ? 1 : -1), 0, 1);
      S.open[i] = o;
      if (o > 0.72 && !S.checked[i] && !S.tipped) {
        S.checked[i] = 1;
        maybeReleaseSeed(i, false);
      }
    }
    // パチパチ
    S.crackT -= dt;
    if (st === 'open' && moving > 0 && S.crackT <= 0) {
      A.crackle(0.5 + Math.min(1, moving / 20) * 0.5);
      S.crackT = (0.05 + rnd() * (0.5 - Math.min(0.35, moving * 0.02))) / Math.max(1, mk * 0.8);
    }
    if (shiver && S.crackT <= 0) {
      A.crackle(0.8);
      S.crackT = 0.1 + rnd() * 0.25;
    }
    // ひらききった：出来ばえ
    if (st === 'after' && !S.graded) grade();
    if (S.graded && S.openT < OPEN_MAX * 0.5) {
      S.graded = false;
      S.q = { gentle: 0, harsh: 0, warmT: 0, iceT: 0 };
    }
    // 閉じきってぬれたら、種がまた入る（次のひと回り）
    if (S.openT <= 0.001 && S.water >= 0.5 && S.released > 0) {
      S.cycle++;
      S.released = 0;
      S.seeds.fill(3);
      S.checked.fill(0);
      S.halfDone = false;
    }
    // 少しだけ水をかけた：上だけ閉じて下は開いたまま（はんびらき）
    if (!S.halfDone && S.t - (S.lastWetT || -9) > 2 && S.water > 0.03 && S.water < 0.5 && !S.logged && !S.pour) {
      let op = 0, cl = 0;
      for (let i = 0; i < N; i++) {
        if (S.open[i] > 0.6) op++;
        else if (S.open[i] < 0.3) cl++;
      }
      if (op > N * 0.2 && cl > N * 0.15) {
        S.halfDone = true;
        const p = coneTopXY();
        unlock('half', p.x, p.y);
      }
    }
  }

  function grade() {
    S.graded = true;
    let stuckN = 0;
    for (let i = 0; i < N; i++) if (S.stuck[i] < 1) stuckN++;
    const p = coneTopXY();
    let g;
    if (stuckN >= 7 || S.q.warmT > 2.5) g = 'meh';
    else if ((S.q.gentle >= 2 || S.q.iceT > 3) && S.q.harsh <= 1) g = 'great';
    else g = 'normal';
    S.lastGrade = g;
    if (g === 'great') {
      A.chimeBig();
      sparkle(p.x, p.y + cam.unit * 0.4, 36, 'rgba(255,230,140,');
      // 大成功：種がいくつか、きれいに回りながら舞う
      let n = 0;
      for (let i = N - 1; i >= 0 && n < 3; i--) if (S.seeds[i] && spawnSeed(i, { grace: true })) n++;
    } else if (g === 'normal') A.chime();
    else A.pop();
    unlock(g, p.x, p.y);
    if (S.q.iceT > 3) unlock('slow', p.x, p.y, 0.7);
  }
  // ------------------------------------------------------------------ 種
  // 鱗片 i の目印から種を1つ放す。opt.wild: いっぺんに飛び散る / opt.grace: 大成功のきれいな舞い
  function spawnSeed(i, opt) {
    if (!CV.anch || !CV.meta || !S.seeds[i]) return false;
    opt = opt || {};
    const o = i * 16 + 8;
    const q = S.seeds[i] & 1 ? 0 : 1;
    S.seeds[i] &= ~(1 << q);
    const wx = CV.anch[o + 4], wy = CV.anch[o + 5] + liftW(), wz = CV.anch[o + 6];
    const r = Math.hypot(wx, wz) || 1;
    const ox = wx / r, oz = wz / r;
    const sp = opt.wild ? 1.3 + rnd() * 1.4 : 1;
    const warm = S.temp > 0.6 && !opt.wild;
    P.seeds.push({
      x: wx + ox * 0.08, y: wy + 0.02, z: wz + oz * 0.08,
      vx: (ox * (0.45 + rnd() * 0.35) + (rnd() - 0.5) * 0.2) * sp, vy: opt.wild ? 0.5 + rnd() * 0.8 : 0.14 + rnd() * 0.12, vz: (oz * (0.35 + rnd() * 0.3) + (rnd() - 0.5) * 0.2) * sp,
      spin: rnd() * 6, spinV: opt.wild ? 8 : 0, spinMax: warm ? 2 + rnd() * 2 : opt.grace ? 20 + rnd() * 4 : 13 + rnd() * 6, tilt: -0.25 + (rnd() - 0.5) * 0.3,
      state: 'fly', rot: rnd() * 6, v: rnd() < 0.5 ? 0 : 1, age: 0, fade: 0, burst: !!opt.wild, grace: !!opt.grace,
    });
    S.released++;
    if (!opt.wild) A.flutter();
    return true;
  }

  function maybeReleaseSeed(i, force) {
    if (!CV.anch || !CV.meta || !S.seeds[i] || S.tipped) return false;
    const o = i * 16 + 8;
    const facing = CV.anch[o + 3];
    if (!force) {
      if (S.released >= MAX_FLY_SEEDS) return false;
      if (facing < -0.15) return false;
      if (rnd() > 0.55) return false;
      // 種がつくのは中ほどの鱗片。根元のほうからはほとんど出ない（高い所から舞い落ちるように）
      if (CV.anch[o + 5] < 0.3 && rnd() < 0.85) return false;
    }
    return spawnSeed(i);
  }

  function releaseFromTap() {
    // 正面に見えていて、まだ種が残っている鱗片
    let best = -1, bf = -1;
    for (let i = 0; i < N; i++) {
      if (!S.seeds[i] || S.open[i] < 0.9 || !CV.anch) continue;
      const f = CV.anch[i * 16 + 8 + 3] + rnd() * 0.5;
      if (f > bf) {
        bf = f;
        best = i;
      }
    }
    if (best >= 0) return maybeReleaseSeed(best, true);
    return false;
  }

  // 乾かしすぎ：種がいっぺんに飛び散る（パラパラ）
  function burst() {
    S.parched = true;
    S.parch = 1;
    S.burstT = S.t;
    S.burstPlanted = 0;
    A.burst();
    S.wobV += (rnd() < 0.5 ? -1 : 1) * 1.2;
    const list = [];
    for (let i = 0; i < N; i++) if (S.seeds[i]) list.push(i);
    for (let i = list.length - 1; i > 0; i--) {
      const j = (rnd() * (i + 1)) | 0;
      const t = list[i];
      list[i] = list[j];
      list[j] = t;
    }
    let n = 0;
    for (const i of list) {
      if (n >= 22) break;
      if (spawnSeed(i, { wild: true })) n++;
    }
    S.seeds.fill(0);
    S.burstLeft = n;
    // 鱗片の先のかけら
    if (CV.anch) {
      const X = coneXf();
      for (let k = 0; k < 16; k++) {
        const i = (rnd() * N) | 0;
        const a = anchCSS(i, 0);
        if (a[2] < 0) continue;
        const p = xfPt(a[0], a[1], X);
        P.flakes.push({ x: p[0], y: p[1], vx: (p[0] - cam.baseX) * (2 + rnd() * 3), vy: -cam.unit * (0.3 + rnd() * 0.6), a: rnd() * 6, va: (rnd() - 0.5) * 14, s: cam.unit * (0.012 + rnd() * 0.014), life: 0, gy: cam.baseY + cam.unit * (0.02 + rnd() * 0.25), rest: false });
      }
    }
    const p = coneTopXY();
    unlock('burst', p.x, p.y);
  }

  function nearestGroundSeed(x, y, rad) {
    let best = null, bd = rad;
    for (const s of P.seeds) {
      if (s.state !== 'ground' || s.fade) continue;
      const p = cam.project(s.x, 0, s.z);
      const d = Math.hypot(p[0] - x, p[1] - y);
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    return best;
  }

  // 地面の種をタップ：植木鉢へ飛んでいって、うえられる
  function seedToPot(sd) {
    const pot = Book.pot;
    sd.state = 'pot';
    sd.t = 0;
    sd.x0 = sd.x;
    sd.z0 = sd.z;
    sd.y0 = sd.y || 0;
    sd.dur = 0.85;
    sd.full = pot.planted + pot.sprouts.length >= 12 || pot.planted >= 9;
    sd.spinV = 10;
    A.flutter();
  }

  // ------------------------------------------------------------------ 松ぼっくりの位置（台・お皿・倒れ）
  function plateLiftPx() {
    let l = 0;
    if (ICE) l = Math.max(l, (ICE.th / DPR) * U.smooth(0.3, 1, S.plate.ice) * 1.05);
    if (STONE) l = Math.max(l, (STONE.th / DPR) * U.smooth(0.3, 1, S.plate.warm) * 1.05);
    return l;
  }
  function hopPx() {
    if (S.hopT <= 0) return 0;
    return Math.sin(Math.PI * (1 - S.hopT / 0.55)) * cam.unit * 0.16;
  }
  const liftW = () => (plateLiftPx() + hopPx()) / cam.unit;
  function coneXf() {
    const u = cam.unit;
    const st = Math.abs(Math.sin(S.tipA));
    const side = st > 0.001 ? (0.2 + 0.2 * openAvg()) * u * st : 0; // 横になったら、太さのぶん持ち上げる
    return { px: cam.baseX, py: cam.baseY, ang: S.wob + S.tipA, dy: -(plateLiftPx() + hopPx() + side) };
  }
  // まっすぐ立った松ぼっくりの画面座標 → いまの画面座標
  function xfPt(x, y, X) {
    const c = Math.cos(X.ang), s = Math.sin(X.ang);
    const dx = x - X.px, dy = y - X.py;
    return [X.px + dx * c - dy * s, X.py + dx * s + dy * c + X.dy];
  }
  function invPt(x, y, X) {
    const c = Math.cos(-X.ang), s = Math.sin(-X.ang);
    const dx = x - X.px, dy = y - X.dy - X.py;
    return [X.px + dx * c - dy * s, X.py + dx * s + dy * c];
  }
  function openAvg() {
    let s = 0;
    for (let i = 0; i < N; i += 3) s += S.open[i];
    return s / Math.ceil(N / 3);
  }
  function hitCone(x, y) {
    const u = cam.unit;
    const q = invPt(x, y, coneXf());
    const rx = (0.3 + 0.16 * openAvg()) * u, ry = 0.62 * u;
    const dx = (q[0] - cam.baseX) / rx, dy = (q[1] - (cam.baseY - 0.52 * u)) / ry;
    return dx * dx + dy * dy < 1;
  }

  // ------------------------------------------------------------------ 倒れる・起きる
  function tipOver(dir) {
    S.tipped = true;
    S.tipDir = dir;
    S.tipV = dir * 0.8;
    S.tipIdle = 0;
    S.tipLanded = false;
    S.squeeze = false;
  }
  function standUp() {
    if (!S.tipped) return;
    S.tipped = false;
    S.hopT = 0.45;
    S.coneTaps.length = 0;
    A.boing();
    sparkle(cam.baseX, cam.baseY - cam.unit * 0.2, 8, 'rgba(255,250,230,');
  }
  function updateTip(dt) {
    if (S.tipped) {
      S.tipIdle += dt;
      S.tipV += S.tipDir * (2.5 + 10 * Math.abs(Math.sin(S.tipA))) * dt;
      S.tipA += S.tipV * dt;
      const lim = 1.42;
      if (Math.abs(S.tipA) >= lim) {
        S.tipA = lim * S.tipDir;
        if (Math.abs(S.tipV) > 0.6) {
          A.thump();
          puff(cam.baseX + S.tipDir * cam.unit * 0.55, cam.baseY + cam.unit * 0.02, 6);
          if (!S.tipLanded) {
            S.tipLanded = true;
            unlock('tip', cam.baseX + S.tipDir * cam.unit * 0.5, cam.baseY - cam.unit * 0.4);
          }
        }
        S.tipV = Math.abs(S.tipV) < 0.8 ? 0 : -S.tipV * 0.28;
      }
      // 放っておいても、そのうち起き上がる
      if (S.tipIdle > 40 && S.idle > 30) standUp();
    } else if (S.tipA !== 0 || S.tipV !== 0) {
      S.tipV += (-S.tipA * 55 - S.tipV * 7) * dt;
      S.tipA += S.tipV * dt;
      if (Math.abs(S.tipA) < 0.001 && Math.abs(S.tipV) < 0.01) {
        S.tipA = 0;
        S.tipV = 0;
      }
    }
  }

  // ------------------------------------------------------------------ 松ぼっくりをさわる（いまの状態で結果が変わる）
  function tapCone(x, y) {
    const q = invPt(x, y, coneXf());
    const side = q[0] < cam.baseX ? 1 : -1;
    if (S.sky === 'over') startSunrise();
    if (S.tipped) {
      standUp();
      return;
    }
    if (S.frozen) {
      // こおっている：つららが ちりんと落ちる
      breakIcicle();
      S.wobV += side * 0.2;
      return;
    }
    if (S.water > 0.3) {
      // ぬれている：ぷるぷる ふって水を落とす（びしょびしょを直す）
      S.water = Math.max(0, S.water - (S.logged ? 0.1 : 0.045));
      shakeDrops(S.logged ? 12 : 7);
      S.wobV += side * 0.7;
      A.shake();
      return;
    }
    // かわいて軽い：たくさん速くたたくと、ころん
    S.coneTaps.push(rt());
    while (S.coneTaps.length && rt() - S.coneTaps[0] > 1.4) S.coneTaps.shift();
    if (S.coneTaps.length >= 5) {
      S.coneTaps.length = 0;
      tipOver(side);
      return;
    }
    S.wobV += side * 0.5;
    A.tap();
    if (S.phase === 'after' || S.phase === 'open') releaseFromTap();
  }

  // 長押し：ぬれていれば ぎゅーっとしぼる／ひらいていれば種がぽろぽろ
  function updatePress(dt) {
    if (!down || down.target !== 'cone' || down.moved > 24 || S.tipped || S.frozen) {
      S.squeeze = false;
      return;
    }
    const held = (performance.now() - down.t) / 1000;
    if (held < 0.35) return;
    if (S.water > 0.3) {
      if (!S.squeeze) A.squeeze(0.7);
      S.squeeze = true;
      S.water = Math.max(0, S.water - dt * (S.logged ? 0.38 : 0.25));
      S.squeezeT += dt;
      if (S.squeezeT > 0.6) {
        S.squeezeT = 0;
        A.squeeze(0.7);
      }
      S.dripT = Math.min(S.dripT, 0.06);
    } else {
      S.squeeze = false;
      if (S.phase === 'after' || S.phase === 'open') {
        S.seedShakeT -= dt;
        if (S.seedShakeT <= 0) {
          S.seedShakeT = 0.38;
          S.wobV += (rnd() < 0.5 ? -1 : 1) * 0.35;
          releaseFromTap();
        }
      }
    }
  }

  function shakeDrops(n) {
    if (!CV.anch) return;
    const X = coneXf();
    const u = cam.unit;
    for (let k = 0; k < n; k++) {
      const i = (rnd() * N) | 0;
      const a = anchCSS(i, 0);
      if (a[2] < 0.1) continue;
      const p = xfPt(a[0], a[1], X);
      const dir = p[0] < cam.baseX ? -1 : 1;
      P.fly.push({ x: p[0], y: p[1], vx: dir * (120 + rnd() * 260) * (u / 380), vy: -60 - rnd() * 160, r: u * (0.01 + rnd() * 0.012), life: 0 });
    }
    for (let i = P.drops.length - 1; i >= 0; i--) if (rnd() < 0.3) P.drops.splice(i, 1);
  }

  // つらら
  function makeIcicles() {
    P.icicles = [];
    if (!CV.anch) return;
    const cand = [];
    for (let i = 0; i < N; i++) {
      const a = anchCSS(i, 0);
      if (a[2] > 0.25 && model.sc[i].s < 0.78) cand.push(a);
    }
    cand.sort(() => rnd() - 0.5);
    for (let k = 0; k < Math.min(10, cand.length); k++) {
      const a = cand[k];
      P.icicles.push({ x: a[0] + (rnd() - 0.5) * cam.unit * 0.03, y: a[1] + cam.unit * 0.025, L: cam.unit * (0.05 + rnd() * 0.07), w: cam.unit * (0.012 + rnd() * 0.008), g: 0 });
    }
  }
  function breakIcicle() {
    A.tinkle();
    const X = coneXf();
    let best = -1;
    for (let i = 0; i < P.icicles.length; i++) if (P.icicles[i].g > 0.5 && (best < 0 || rnd() < 0.5)) best = i;
    if (best >= 0) {
      const ic = P.icicles.splice(best, 1)[0];
      const p = xfPt(ic.x, ic.y, X);
      P.ice.push({ x: p[0], y: p[1], vx: (rnd() - 0.5) * cam.unit * 0.8, vy: 0, L: ic.L, w: ic.w, a: 0, va: (rnd() - 0.5) * 6, life: 0, gy: cam.baseY + cam.unit * (0.03 + rnd() * 0.15), rest: false });
    }
    S.frost = Math.max(0.6, S.frost - 0.03);
  }

  // ------------------------------------------------------------------ じょうろ（タップ／長押し／ひっぱる）
  function canRestXY() {
    // 縦長の画面では右に余白がないので、手前（画面の下側）の空いている所に置く
    const p = H > W * 1.1 ? cam.project(0.78, 0, 1.22) : cam.project(1.35, 0, 0.55);
    return { x: Math.min(W - CAN.w / DPR * 0.55, p[0]), y: Math.min(H - 12, p[1]) };
  }
  function canPoseXY() {
    const r = canRestXY();
    const k = S.canPose;
    const up = cam.project(0.42, 1.36, 0.1);
    let bx = U.lerp(r.x, up[0] + CAN.w / DPR * 0.3, k);
    let by = U.lerp(r.y, up[1] + CAN.h / DPR * 0.5, k);
    let rot = -0.75 * k;
    const dk = U.easeInOut(S.canDragK || 0);
    if (dk > 0) {
      bx = U.lerp(bx, S.canX, dk);
      by = U.lerp(by, S.canY, dk);
      rot = U.lerp(rot, -0.62 * Math.min(1, S.canPose * 1.5), dk);
    }
    // はす口の位置（じょうろは左右反転して、はす口を松ぼっくりへ向けて描く）
    const sx0 = -(CAN.spout[0] - CAN.base[0]) / DPR, sy0 = (CAN.spout[1] - CAN.base[1]) / DPR;
    const sx = bx + sx0 * Math.cos(rot) - sy0 * Math.sin(rot);
    const sy = by + sx0 * Math.sin(rot) + sy0 * Math.cos(rot);
    return { bx, by, rot, sx, sy };
  }
  function canMouthXY() {
    const p = canPoseXY();
    const h = (CAN.base[1] - CAN.spout[1]) / DPR; // 胴の高さくらい
    const mh = h * 0.85;
    return [p.bx + Math.sin(p.rot) * mh, p.by - Math.cos(p.rot) * mh];
  }
  function hitCan(x, y) {
    if (!CAN || S.can < 0.95) return false;
    const p = canPoseXY();
    if (Math.hypot(x - p.bx, y - (p.by - CAN.h / DPR * 0.35)) < CAN.w / DPR * 0.6) return true;
    // 注いでいる間は、もとの置き場所をさわっても「もっと」になる（正確にさわらなくてよい）
    if (S.pour && S.pour.mode !== 'drag' && S.pour.mode !== 'back') {
      const r = canRestXY();
      return Math.hypot(x - r.x, y - (r.y - CAN.h / DPR * 0.35)) < CAN.w / DPR * 0.6;
    }
    return false;
  }
  function pressCan(x, y) {
    if (S.sky === 'over') startSunrise();
    const p = S.pour;
    if (p && p.mode !== 'drag' && p.mode !== 'back') {
      // 注いでいる間にもう一度：もっとかける（回数で水の量が変わる）
      p.mode = 'tap';
      p.end = Math.max(p.end, p.t) + 1.2;
      p.taps++;
      return;
    }
    const cp = canPoseXY();
    S.pour = { mode: 'press', t: 0, end: 1.9, taps: 1, gx: x - cp.bx, gy: y - cp.by, x: cp.bx, y: cp.by, snd: 0 };
  }
  function releaseCan(held) {
    const p = S.pour;
    if (!p) return;
    if (p.mode === 'drag') {
      p.mode = 'back';
      return;
    }
    // すぐ離した＝決まった量だけ注ぐ／長押し＝押している間だけ注ぐ
    if (p.mode === 'press') {
      p.mode = 'tap';
      if (held >= 0.32) p.end = p.t + 0.1;
    }
  }
  function dragCan(x, y) {
    const p = S.pour;
    if (!p || p.mode === 'back') return;
    if (p.mode !== 'drag') {
      const cp = canPoseXY();
      S.canX = cp.bx;
      S.canY = cp.by;
      p.gx = x - cp.bx;
      p.gy = y - cp.by;
      p.mode = 'drag';
    }
    p.x = U.clamp(x - p.gx, W * 0.05, W * 0.95);
    p.y = U.clamp(y - p.gy, H * 0.12, H - 10);
  }
  function updatePour(dt) {
    const p = S.pour;
    if (!p) {
      S.canPose = Math.max(0, S.canPose - dt / 0.5);
      S.canDragK = Math.max(0, (S.canDragK || 0) - dt * 2.5);
      return;
    }
    p.t += dt;
    if (p.mode === 'drag') {
      S.canDragK = Math.min(1, (S.canDragK || 0) + dt * 6);
      S.canX += (p.x - S.canX) * Math.min(1, dt * 16);
      S.canY += (p.y - S.canY) * Math.min(1, dt * 16);
    }
    if (p.mode === 'back') {
      S.canPose = Math.max(0, S.canPose - dt / 0.4);
      S.canDragK = Math.max(0, (S.canDragK || 0) - dt * 2.5);
      if (S.canDragK <= 0) {
        S.pour = null;
        S.pourEndT = S.t;
        checkDyeResult();
      }
      return;
    }
    const pouring = p.mode === 'press' || p.mode === 'drag' || (p.mode === 'tap' && p.t < p.end);
    if (pouring) S.canPose = Math.min(1, S.canPose + dt / 0.45);
    else S.canPose = Math.max(0, S.canPose - dt / 0.5);
    if (!pouring && S.canPose <= 0) {
      S.pour = null;
      S.pourEndT = S.t;
      checkDyeResult();
      return;
    }
    if (pouring && S.canPose > 0.85) {
      spawnWater(dt);
      waterHits(dt, p.mode === 'drag');
      p.snd -= dt;
      if (p.snd <= 0) {
        A.pour(0.75);
        p.snd = 0.6;
      }
    }
  }

  function spawnWater(dt) {
    if (!CAN) return;
    const sp = canPoseXY();
    const n = Math.ceil(dt * 70);
    const gy = waterGroundY(sp.sx - cam.unit * 0.3);
    for (let i = 0; i < n; i++) {
      P.water.push({ x: sp.sx + (rnd() - 0.5) * 8, y: sp.sy + (rnd() - 0.5) * 6, vx: -cam.unit * (0.2 + rnd() * 0.55), vy: cam.unit * (0.15 + rnd() * 0.45), life: 0, gy: gy + (rnd() - 0.5) * cam.unit * 0.06 });
    }
  }
  function waterGroundY(landX) {
    const u = cam.unit;
    if (PR.pot && Math.abs(landX - PR.pot.x) < 0.17 * u) return PR.pot.y;
    return cam.baseY + u * 0.05;
  }

  // 水が落ちる場所で、起きることが変わる
  function waterHits(dt, narrow) {
    const sp = canPoseXY();
    const u = cam.unit;
    const landX = sp.sx - 0.3 * u;
    const X = coneXf();
    const cc = xfPt(cam.baseX, cam.baseY - 0.5 * u, X);
    const halfW = S.tipped ? 0.6 * u : (0.3 + 0.12 * openAvg()) * u;
    S.lastWetT = S.t;
    if (Math.abs(landX - cc[0]) < halfW && sp.sy < cc[1] + 0.3 * u) {
      // ひっぱって注ぐときは細い流れなので、水は少なめ
      S.water += dt * POUR_RATE * (narrow ? 0.55 : 1);
      if (S.temp > 0.5) {
        if (rnd() < dt * 30) spawnSteam(2);
        S.steamT += dt * 2;
      }
      if (S.temp < -0.5) S.frost = Math.min(1, S.frost + dt * 0.5);
      applyDye(dt, landX, narrow);
    } else if (PR.pot && Math.abs(landX - PR.pot.x) < 0.17 * u) {
      Book.pot.water = Math.min(1, Book.pot.water + dt * 0.6);
      Book.dirty = true;
    } else if (PR.warm && S.plate.warm < 0.5 && Math.abs(landX - PR.warm.x) < 0.2 * u) {
      if (rnd() < dt * 20) spawnSteam(1, PR.warm.x + (rnd() - 0.5) * u * 0.2, PR.warm.y);
      if (rnd() < dt * 1.5) A.steam(0.6);
    } else if (rnd() < dt * 8) P.ripples.push({ x: landX + (rnd() - 0.5) * u * 0.2, y: cam.baseY + u * (0.02 + rnd() * 0.08), r: 2, life: 0 });
  }

  // ------------------------------------------------------------------ 色水
  function canRGB() {
    const m = Math.max(S.canRYB[0], S.canRYB[1], S.canRYB[2]);
    if (m <= 0) return [1, 1, 1];
    return F.ryb2rgb(S.canRYB[0] / m, S.canRYB[1] / m, S.canRYB[2] / m);
  }
  function hitBottle(k, x, y) {
    const b = PR.bots[k];
    if (!b) return false;
    const u = cam.unit;
    return Math.abs(x - b.x) < 0.075 * u && y > b.y - 0.24 * u * b.k && y < b.y + 0.03 * u;
  }
  function tapBottle(k) {
    if (S.sky === 'over') startSunrise();
    const b = PR.bots[k];
    S.bot[k] = 0.6;
    const bs = BOTS[k];
    const m = canMouthXY();
    P.blobs.push({ x0: b.x, y0: b.y - ((bs.base[1] - bs.mouth[1]) / DPR) * b.k, x1: m[0], y1: m[1], t: 0, dur: 0.7 + Math.min(0.4, Math.abs(m[0] - b.x) / W), k, col: BOTTLE_CSS[k][0] });
    A.bloop(k);
  }
  function blobArrived(bl) {
    S.canRYB[bl.k] += 1;
    S.canDye = Math.min(1, S.canDye + 0.6);
    A.bloop(bl.k);
    const m = canMouthXY();
    for (let i = 0; i < 6; i++) P.sparks.push({ x: m[0], y: m[1], vx: (rnd() - 0.5) * 120, vy: -60 - rnd() * 120, life: 0, max: 0.6, col: hexRGBA(BOTTLE_CSS[bl.k][0]), r: 2.5 });
  }
  function hexRGBA(h) {
    const n = parseInt(h.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},`;
  }

  // 水がかかった鱗片に色がしみる（色が混ざる）。きれいな水は色を少しずつ落とす
  function applyDye(dt, landX, narrow) {
    if (!CV.anch || !CV.meta) return;
    const dk = S.canDye;
    const sig = (narrow ? 0.13 : 0.34) * cam.unit;
    let nr = 0, ny = 0, nb = 0;
    const m = Math.max(S.canRYB[0], S.canRYB[1], S.canRYB[2]);
    if (dk > 0.01 && m > 0) {
      nr = S.canRYB[0] / m;
      ny = S.canRYB[1] / m;
      nb = S.canRYB[2] / m;
    }
    const X = coneXf();
    for (let i = 0; i < N; i++) {
      const a = anchCSS(i, 0);
      const sx = xfPt(a[0], a[1], X)[0];
      const d = (sx - landX) / sig;
      const w = Math.exp(-d * d) * (0.55 + 0.45 * model.sc[i].s) * dt;
      if (w < 1e-4) continue;
      if (dk > 0.01 && m > 0) {
        const k = Math.min(1, w * 1.9 * dk);
        const j = i * 3;
        const kb = S.dyeAmt[i] < 0.02 ? 1 : k * 0.9;
        S.dyeRYB[j] += (nr - S.dyeRYB[j]) * kb;
        S.dyeRYB[j + 1] += (ny - S.dyeRYB[j + 1]) * kb;
        S.dyeRYB[j + 2] += (nb - S.dyeRYB[j + 2]) * kb;
        S.dyeAmt[i] = Math.min(1, S.dyeAmt[i] + k);
        const ko = k * S.open[i];
        if (ko > 0.0005) {
          const kbi = S.dyeIAmt[i] < 0.02 ? 1 : ko * 0.9;
          S.dyeIRYB[j] += (nr - S.dyeIRYB[j]) * kbi;
          S.dyeIRYB[j + 1] += (ny - S.dyeIRYB[j + 1]) * kbi;
          S.dyeIRYB[j + 2] += (nb - S.dyeIRYB[j + 2]) * kbi;
          S.dyeIAmt[i] = Math.min(1, S.dyeIAmt[i] + ko);
        }
      } else {
        const f = Math.max(0, 1 - w * 0.45);
        S.dyeAmt[i] *= f;
        S.dyeIAmt[i] *= f;
      }
    }
    if (dk > 0.01) {
      S.canDye = Math.max(0, S.canDye - dt * 0.26);
      if (S.canDye <= 0.01) S.canRYB = [0, 0, 0];
    }
    S.dyeDirty = true;
  }
  const toLin = (c) => Math.pow(U.clamp(c, 0, 1), 2.2);
  function updateDyeRender() {
    S.dyeDirty = false;
    S.dyeT = S.t;
    for (let i = 0; i < N; i++) {
      for (let side = 0; side < 2; side++) {
        const amt = side ? S.dyeIAmt[i] : S.dyeAmt[i];
        const R = side ? S.dyeIRYB : S.dyeRYB;
        const out = side ? S.dyeI : S.dyeO;
        const j = i * 3, o = i * 4;
        if (amt < 0.01) {
          out[o + 3] = 0;
          continue;
        }
        const m = Math.max(R[j], R[j + 1], R[j + 2], 1e-3);
        const c = F.ryb2rgb(R[j] / m, R[j + 1] / m, R[j + 2] / m);
        out[o] = toLin(c[0]);
        out[o + 1] = toLin(c[1]);
        out[o + 2] = toLin(c[2]);
        out[o + 3] = Math.min(0.9, amt);
      }
    }
    S.dyeVer++;
  }
  // 色の種類：R Y B（いろ）O G P（まぜ色）M（どろんこ）
  function dyeClass(r, y, b) {
    const m = Math.max(r, y, b, 1e-3);
    r /= m;
    y /= m;
    b /= m;
    const hi = (v) => v > 0.45;
    if (hi(r) && hi(y) && hi(b)) return 'M';
    if (hi(r) && hi(y)) return 'O';
    if (hi(y) && hi(b)) return 'G';
    if (hi(r) && hi(b)) return 'P';
    return r >= y && r >= b ? 'R' : y >= b ? 'Y' : 'B';
  }
  // 注ぎ終わったら、見えている鱗片の色を調べる
  function checkDyeResult() {
    if (!CV.anch) return;
    const cnt = {};
    for (let i = 0; i < N; i++) {
      if (S.dyeAmt[i] < 0.35) continue;
      if (CV.anch[i * 16 + 3] < 0) continue;
      const c = dyeClass(S.dyeRYB[i * 3], S.dyeRYB[i * 3 + 1], S.dyeRYB[i * 3 + 2]);
      cnt[c] = (cnt[c] || 0) + 1;
    }
    const kinds = Object.keys(cnt).filter((k) => cnt[k] >= 3);
    const p = coneTopXY();
    if (kinds.length >= 3) unlock('rainbow', p.x, p.y);
    else if ((cnt.M || 0) >= 6) unlock('mud', p.x, p.y);
    else if ((cnt.O || 0) + (cnt.G || 0) + (cnt.P || 0) >= 6) unlock('mix', p.x, p.y);
    else if ((cnt.R || 0) + (cnt.Y || 0) + (cnt.B || 0) >= 6) unlock('color', p.x, p.y);
  }

  // ------------------------------------------------------------------ 雨（空をトントン）
  function skyTap(x, y) {
    S.skyTaps.push(rt());
    while (S.skyTaps.length && rt() - S.skyTaps[0] > 2.5) S.skyTaps.shift();
    if (S.rain > 0) {
      S.rain = Math.min(30, S.rain + 1.6);
      return true;
    }
    if (S.skyTaps.length >= 3) {
      S.rain = 5;
      S.skyTaps.length = 0;
      unlock('rain', x, y);
      return true;
    }
    return false;
  }
  function spawnRain(dt) {
    const n = dt * 160 * S.rainK;
    for (let i = 0; i < n; i++) {
      const x = rnd() * W * 1.1 - W * 0.05;
      P.rain.push({ x, y: -20 - rnd() * H * 0.2, vy: H * (1.6 + rnd() * 0.6), vx: -H * 0.12, gy: PR.tableY + rnd() * (H - PR.tableY) });
    }
  }

  // ------------------------------------------------------------------ 植木鉢と芽
  function hitPot(x, y) {
    if (!PR.pot) return false;
    const u = cam.unit * PR.pot.k;
    return Math.abs(x - PR.pot.x) < 0.15 * u && y > PR.pot.y - 0.12 * u && y < PR.pot.y + 0.22 * u;
  }
  const SPROUT_X = [-0.5, 0.42, -0.08, 0.2, -0.32];
  function updatePot(dt) {
    const pot = Book.pot;
    if (S.rainK > 0.1) pot.water = Math.min(1, pot.water + dt * 0.25 * S.rainK);
    pot.water = Math.max(0, pot.water - dt * 0.006);
    if (pot.planted > 0 && pot.water > 0.2 && pot.sprouts.length < 5) {
      S.sproutT += dt;
      if (S.sproutT > 2.2) {
        S.sproutT = 0;
        pot.planted--;
        pot.sprouts.push({ g: 0, x: SPROUT_X[pot.sprouts.length] + (rnd() - 0.5) * 0.08, ph: rnd() * 6 });
        Book.dirty = true;
        A.sprout();
        sparkle(PR.pot.x, PR.pot.y - cam.unit * 0.05, 10, 'rgba(200,255,170,');
        unlock('sprout', PR.pot.x, PR.pot.y - cam.unit * 0.1);
      }
    } else S.sproutT = 0;
    let all = pot.sprouts.length >= 5;
    for (const sp of pot.sprouts) {
      sp.g = Math.min(1, sp.g + dt * 0.02 * (0.3 + 0.7 * S.sun) * (pot.water > 0.05 ? 1 : 0.25));
      if (sp.g < 0.9) all = false;
    }
    if (pot.sprouts.length) Book.dirty = true;
    if (all && !S.forestDone) {
      S.forestDone = true;
      unlock('forest', PR.pot.x, PR.pot.y - cam.unit * 0.15);
    }
  }

  // ------------------------------------------------------------------ 小さな演出
  function sparkle(x, y, n, col) {
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, v = cam.unit * (0.2 + rnd() * 0.6);
      P.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - cam.unit * 0.2, life: 0, max: 0.8 + rnd() * 0.6, col: col || 'rgba(255,240,200,', r: 2 + rnd() * 2 });
    }
  }
  function puff(x, y, n) {
    for (let i = 0; i < n; i++) P.dust.push({ x: x + (rnd() - 0.5) * cam.unit * 0.1, y, vx: (rnd() - 0.5) * cam.unit * 0.4, vy: -cam.unit * (0.05 + rnd() * 0.15), r: cam.unit * (0.02 + rnd() * 0.02), life: 0, max: 0.7 + rnd() * 0.4 });
  }
  function spawnSteam(n, x, y) {
    const u = cam.unit;
    for (let i = 0; i < n; i++) {
      let px = x, py = y;
      if (px === undefined) {
        const X = coneXf();
        const q = xfPt(cam.baseX + (rnd() - 0.5) * u * 0.4, cam.baseY - u * (0.1 + rnd() * 0.8), X);
        px = q[0];
        py = q[1];
      }
      P.steam.push({ x: px, y: py, vx: (rnd() - 0.5) * u * 0.06, vy: -u * (0.12 + rnd() * 0.12), r: u * (0.04 + rnd() * 0.04), life: 0, max: 1.6 + rnd() * 1.0 });
    }
  }
  // ------------------------------------------------------------------ 粒子
  function updateParticles(dt) {
    const u = cam.unit;
    // 松ぼっくりの水滴（目印から作る）：たっぷりぬれて閉じているとき
    if (S.water > 0.9 && S.openT < 1 && !S.tipped && P.drops.length === 0 && CV.anch && !S.dropsMade) makeDrops();
    if (S.water < 0.5) S.dropsMade = false;
    for (let i = P.drops.length - 1; i >= 0; i--) {
      const d = P.drops[i];
      d.k = 1 - U.smooth(d.th - 0.18, d.th, S.D);
      if (d.k <= 0.01 || S.tipped) P.drops.splice(i, 1);
    }
    // したたり（びしょびしょ・しぼる・とける時は多め）
    const thaw = !S.frozen && S.frost > 0.2 && S.temp > -0.3;
    if (!S.tipped && !S.frozen && ((S.wetC > 0.7 && S.water > 0.7) || S.squeeze || thaw)) {
      S.dripT -= dt;
      if (S.dripT <= 0 && CV.anch) {
        S.dripT = S.squeeze ? 0.05 + rnd() * 0.06 : S.logged ? 0.25 + rnd() * 0.35 : thaw ? 0.3 + rnd() * 0.4 : 0.9 + rnd() * 1.2;
        spawnDrip();
      }
    }
    for (let i = P.drips.length - 1; i >= 0; i--) {
      const d = P.drips[i];
      d.vy += 2200 * dt * (u / 380);
      d.y += d.vy * dt;
      if (d.y >= d.gy) {
        P.ripples.push({ x: d.x, y: d.gy, r: 2, life: 0 });
        if (rnd() < (S.squeeze ? 0.35 : 1)) A.drip(0.8);
        P.drips.splice(i, 1);
      }
    }
    for (let i = P.fly.length - 1; i >= 0; i--) {
      const d = P.fly[i];
      d.life += dt;
      d.vy += 900 * dt * (u / 380);
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      if (d.life > 1.4 || d.y > H + 20) P.fly.splice(i, 1);
    }
    for (let i = P.ripples.length - 1; i >= 0; i--) {
      const r = P.ripples[i];
      r.life += dt;
      r.r += dt * u * 0.09;
      if (r.life > 1.1) P.ripples.splice(i, 1);
    }
    if (P.ripples.length > 90) P.ripples.splice(0, P.ripples.length - 90);
    for (let i = P.streaks.length - 1; i >= 0; i--) {
      const s = P.streaks[i];
      s.life += dt;
      s.x += s.v * dt;
      if (s.life > s.max) P.streaks.splice(i, 1);
    }
    for (let i = P.needles.length - 1; i >= 0; i--) {
      const n = P.needles[i];
      n.life += dt;
      n.vx += (S.windX * W * 0.5 - n.vx) * dt * 0.5;
      n.vy += H * 0.12 * dt;
      n.x += n.vx * dt;
      n.y += n.vy * dt;
      n.a += n.va * dt;
      if (n.life > 6 || n.x < -W * 0.2 || n.x > W * 1.2 || n.y > H * 1.1) P.needles.splice(i, 1);
    }
    for (const gN of P.ground) gN.jig += (S.windX * 0.04 - gN.jig) * dt * 3;
    // ほこり（光の中を漂う）
    if (P.motes.length === 0) {
      for (let i = 0; i < 28; i++) P.motes.push({ x: rnd(), y: rnd(), z: 0.4 + rnd() * 0.6, ph: rnd() * 6 });
    }
    for (const m of P.motes) {
      m.x += (0.004 + S.windX * 0.12 * m.z) * dt;
      m.y += 0.006 * Math.sin(S.t * 0.4 + m.ph) * dt - 0.002 * dt;
      if (m.x > 1.05) m.x -= 1.1;
      if (m.x < -0.05) m.x += 1.1;
      if (m.y < -0.05) m.y += 1.1;
      if (m.y > 1.05) m.y -= 1.1;
    }
    // 種
    let burstLeft = 0;
    for (let i = P.seeds.length - 1; i >= 0; i--) {
      const s = P.seeds[i];
      s.age += dt;
      if (s.state === 'fly') {
        s.spinV = Math.min(s.spinMax, s.spinV + dt * 30);
        s.spin += s.spinV * dt;
        const term = -0.42 * (0.5 + 0.5 * Math.min(1, s.spinV / Math.max(13, s.spinMax)));
        s.vy += (term - s.vy) * dt * (s.burst ? 1.2 : 2.4) - (s.age < 0.25 ? 1.0 * dt : 0);
        s.vx += (S.windX * 0.9 - s.vx) * dt * (s.burst ? 0.3 : 0.55);
        s.vz += (0 - s.vz) * dt * (s.burst ? 0.3 : 0.5);
        const sw = s.grace ? 0.14 : 0.06;
        s.x += (s.vx + Math.cos(s.spin * 0.25) * sw) * dt;
        s.z += (s.vz + Math.sin(s.spin * 0.25) * sw) * dt;
        s.y += s.vy * dt;
        if (s.y <= 0.01) {
          s.y = 0;
          const r = Math.hypot(s.x, s.z);
          const minR = 0.52 + rnd() * 0.3;
          if (r < minR) {
            const ang = Math.atan2(s.z, s.x || 0.01) + (rnd() - 0.5) * 0.6;
            s.x = Math.cos(ang) * minR;
            s.z = Math.sin(ang) * minR;
          }
          // じょうろ・板・鉢・びんの上には落とさない（種がかくれたり、さわりにくくなるので）
          if (inPropZone(s.x, s.z)) {
            const a0 = Math.atan2(s.z, s.x);
            for (let k = 0; k < 12; k++) {
              const ang = a0 + (k & 1 ? 1 : -1) * (0.35 + k * 0.22);
              const rr = 0.55 + rnd() * 0.45;
              const nx = Math.cos(ang) * rr, nz = Math.sin(ang) * rr;
              if (!inPropZone(nx, nz)) {
                s.x = nx;
                s.z = nz;
                break;
              }
            }
          }
          s.state = 'ground';
          s.rot = Math.atan2(s.vz, s.vx) + (rnd() - 0.5) * 1.2;
          s.vx *= s.burst ? 0.6 : 0.3;
          s.vz *= s.burst ? 0.6 : 0.3;
          s.hop = 0;
          A.tick();
        }
      } else if (s.state === 'pot') {
        s.t += dt;
        const k = Math.min(1, s.t / s.dur);
        const e = U.easeInOut(k);
        s.x = U.lerp(s.x0, PR.potW.x, e);
        s.z = U.lerp(s.z0, PR.potW.z, e);
        s.y = U.lerp(s.y0, PR.potW.y, e) + Math.sin(k * Math.PI) * 0.55;
        s.spin += dt * 12;
        if (k >= 1) {
          // 鉢がいっぱいでも、しまうことはできる（芽になる数はふえない）
          if (!s.full) {
            Book.pot.planted++;
            Book.dirty = true;
          }
          A.plant();
          puff(PR.pot.x, PR.pot.y, 4);
          if (s.burst) S.burstPlanted = (S.burstPlanted || 0) + 1;
          P.seeds.splice(i, 1);
          continue;
        }
      } else {
        // 地面：強い風で少しすべる
        if (S.windAbs > 0.45 && rnd() < dt * 2) {
          s.vx += S.windX * 0.25;
          s.hopV = 0.25;
        }
        if (s.hopV) {
          s.hop = (s.hop || 0) + s.hopV * dt;
          s.hopV -= 2.5 * dt;
          if (s.hop <= 0) {
            s.hop = 0;
            s.hopV = 0;
          }
          s.spin += dt * 10;
        }
        s.x += s.vx * dt;
        s.z += s.vz * dt;
        s.vx *= Math.max(0, 1 - dt * 3);
        s.vz *= Math.max(0, 1 - dt * 3);
        s.rot += s.vx * dt * 2;
      }
      if (s.fade) s.fade += dt;
      const p = cam.project(s.x, s.y, s.z);
      if (s.fade > 1.5 || p[0] < -80 || p[0] > W + 80 || s.z < -2.4 || s.z > 3 || (s.state === 'ground' && p[1] > H + 30)) {
        P.seeds.splice(i, 1);
        continue;
      }
      if (s.burst && !s.fade) burstLeft++;
    }
    // 飛び散った種を、ぜんぶ鉢に片付けた
    if (S.burstLeft > 0 && burstLeft === 0) {
      S.burstLeft = 0;
      if ((S.burstPlanted || 0) >= 2) {
        sparkle(PR.pot.x, PR.pot.y - u * 0.1, 18, 'rgba(255,236,160,');
        unlock('tidy', PR.pot.x, PR.pot.y - u * 0.1);
      }
    }
    // 地面の種が多すぎたら古いものから消す
    let gcount = 0;
    for (let i = P.seeds.length - 1; i >= 0; i--) {
      if (P.seeds[i].state === 'ground') {
        gcount++;
        if (gcount > 30 && !P.seeds[i].fade) P.seeds[i].fade = 0.001;
      }
    }
    for (let i = P.water.length - 1; i >= 0; i--) {
      const w = P.water[i];
      w.life += dt;
      w.vy += 1900 * dt * (u / 380);
      w.x += w.vx * dt;
      w.y += w.vy * dt;
      if (w.y > w.gy || w.life > 1.5) {
        if (rnd() < 0.15) P.ripples.push({ x: w.x, y: Math.min(w.y, w.gy + u * 0.03), r: 2, life: 0.3 });
        P.water.splice(i, 1);
      }
    }
    for (let i = P.taps.length - 1; i >= 0; i--) {
      P.taps[i].life += dt;
      if (P.taps[i].life > 0.7) P.taps.splice(i, 1);
    }
    // 雨
    for (let i = P.rain.length - 1; i >= 0; i--) {
      const r = P.rain[i];
      r.y += r.vy * dt;
      r.x += r.vx * dt;
      if (r.y > r.gy) {
        if (rnd() < 0.3) P.ripples.push({ x: r.x, y: r.gy, r: 1.5, life: 0.2 });
        P.rain.splice(i, 1);
      }
    }
    // 色水のしずく（びん → じょうろ）
    for (let i = P.blobs.length - 1; i >= 0; i--) {
      const b = P.blobs[i];
      b.t += dt;
      const m = canMouthXY();
      b.x1 = m[0];
      b.y1 = m[1];
      if (b.t >= b.dur) {
        blobArrived(b);
        P.blobs.splice(i, 1);
      }
    }
    // ゆげ・きらきら・かけら・つらら・土ぼこり
    for (let i = P.steam.length - 1; i >= 0; i--) {
      const s = P.steam[i];
      s.life += dt;
      s.x += (s.vx + S.windX * u * 0.3) * dt;
      s.y += s.vy * dt;
      s.r += dt * u * 0.05;
      if (s.life > s.max) P.steam.splice(i, 1);
    }
    if (P.steam.length > 60) P.steam.splice(0, P.steam.length - 60);
    for (let i = P.sparks.length - 1; i >= 0; i--) {
      const s = P.sparks[i];
      s.life += dt;
      s.vy += u * 0.6 * dt;
      s.vx *= 1 - dt * 1.5;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (s.life > s.max) P.sparks.splice(i, 1);
    }
    for (let i = P.flakes.length - 1; i >= 0; i--) {
      const f = P.flakes[i];
      f.life += dt;
      if (!f.rest) {
        f.vy += u * 2.2 * dt;
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.a += f.va * dt;
        if (f.y >= f.gy) {
          f.y = f.gy;
          f.rest = true;
        }
      }
      if (f.life > 14) P.flakes.splice(i, 1);
    }
    for (let i = P.ice.length - 1; i >= 0; i--) {
      const c = P.ice[i];
      c.life += dt;
      if (!c.rest) {
        c.vy += u * 2.6 * dt;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        c.a += c.va * dt;
        if (c.y >= c.gy) {
          c.y = c.gy;
          c.vy = 0;
          c.rest = true;
          c.a = Math.PI / 2 + (rnd() - 0.5) * 0.6;
          A.tinkle();
        }
      } else {
        c.x += c.vx * dt;
        c.vx *= 1 - dt * 1.5;
      }
      if (c.life > (S.temp > 0 ? 4 : 9)) P.ice.splice(i, 1);
    }
    // つららの伸び縮み（霜が多いほど長い）
    for (const ic of P.icicles) ic.g += (U.smooth(0.55, 1, S.frost) - ic.g) * Math.min(1, dt * 1.5);
    if (S.frost < 0.3 && P.icicles.length) P.icicles = [];
    for (let i = P.dust.length - 1; i >= 0; i--) {
      const d = P.dust[i];
      d.life += dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.vx *= 1 - dt * 2;
      d.vy *= 1 - dt * 2;
      d.r += dt * u * 0.05;
      if (d.life > d.max) P.dust.splice(i, 1);
    }
  }

  function anchCSS(i, q) {
    const o = i * 16 + q * 8;
    const m = CV.meta;
    return [m.x0 + CV.anch[o] / m.rs, m.y0 + CV.anch[o + 1] / m.rs, CV.anch[o + 3], CV.anch[o + 5]];
  }

  function makeDrops() {
    S.dropsMade = true;
    const u = cam.unit;
    for (let i = 0; i < N; i++) {
      const a = anchCSS(i, 0);
      if (a[2] < 0.3) continue;
      const wpx = model.sc[i].Wm * u * 0.9;
      const n = rnd() < 0.6 ? (rnd() < 0.2 ? 2 : 1) : 0;
      for (let k = 0; k < n; k++) {
        P.drops.push({
          x: a[0] + (rnd() - 0.5) * wpx * 1.1 * a[2],
          y: a[1] + u * (-0.015 + rnd() * 0.05),
          r: u * (0.012 + rnd() * 0.014) * (0.6 + 0.4 * a[2]),
          th: 0.2 + rnd() * 0.5,
          k: 1,
        });
      }
    }
  }

  function spawnDrip() {
    // いちばん下の、こちらを向いた鱗片から
    let best = -1, by = -1;
    for (let i = 0; i < Math.min(N, 30); i++) {
      const a = anchCSS(i, 0);
      if (a[2] < 0.1) continue;
      const y = a[1] + rnd() * cam.unit * 0.05;
      if (y > by) {
        by = y;
        best = i;
      }
    }
    if (best < 0) return;
    const a = anchCSS(best, 0);
    const X = coneXf();
    const p = xfPt(a[0], a[1], X);
    const wx = (a[0] - cam.baseX) / cam.unit;
    const gp = cam.project(wx * 0.9, 0, 0.25);
    P.drips.push({ x: p[0], y: p[1] + cam.unit * 0.02, vy: 0, gy: Math.max(p[1] + cam.unit * 0.05, gp[1]), r: cam.unit * 0.008 });
  }
  // ------------------------------------------------------------------ 描画
  let bgCur = null, bgKey = '', bgT = 0;
  function bgComposite() {
    const s = S.sun, w = S.plankWet, gd = S.gold;
    const key = Math.round(s * 100) + ',' + Math.round(w * 100) + ',' + Math.round(gd * 50);
    const now = performance.now();
    if (bgCur && (key === bgKey || now - bgT < 90)) return bgCur;
    const layers = [];
    if (s < 0.995) layers.push([BG.A, 1 - s]);
    if (w > 0.005) layers.push([BG.B, w]);
    if (gd > 0.01) layers.push([BG.G, gd]);
    layers.push([BG.C, 1]);
    let first = layers.length - 1;
    for (let i = 0; i < layers.length; i++)
      if (layers[i][1] >= 0.995) {
        first = i;
        break;
      }
    // 1枚だけで済むなら、その画像をそのまま使う
    if (first === 0) {
      bgKey = key;
      bgT = now;
      return layers[0][0];
    }
    if (!bgCur || bgCur.width !== BG.C.width || bgCur.height !== BG.C.height || bgCur === BG.A || bgCur === BG.B || bgCur === BG.C || bgCur === BG.G) {
      bgMix = bgMix && bgMix.width === BG.C.width && bgMix.height === BG.C.height ? bgMix : F.canvas(BG.C.width, BG.C.height);
    }
    const c = bgMix;
    const g = c.getContext('2d');
    g.globalAlpha = 1;
    for (let i = first; i >= 0; i--) {
      g.globalAlpha = i === first ? 1 : layers[i][1];
      g.drawImage(layers[i][0], 0, 0);
    }
    g.globalAlpha = 1;
    bgCur = c;
    bgKey = key;
    bgT = now;
    return c;
  }
  let bgMix = null;

  function draw() {
    const g = ctx;
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    // 背景：端末解像度で用意した数枚を混ぜた結果をとっておき、毎フレームは等倍で1回貼るだけ
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(bgComposite(), 0, 0);
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    drawGround(g);
    // 松ぼっくりより奥の道具
    if (PR.pot && PR.pot.y < cam.baseY) drawPot(g);
    drawPlate(g, 'ice');
    drawPlate(g, 'warm');
    // 奥の種
    drawSeeds(g, true);
    drawCone(g);
    drawSeeds(g, false);
    drawSteam(g);
    // 手前の道具
    if (PR.pot && PR.pot.y >= cam.baseY) drawPot(g);
    drawBottles(g);
    drawWaterBits(g);
    drawCan(g);
    drawBlobs(g);
    drawBits(g);
    drawRain(g);
    // 手前の枝
    if (BRANCH) {
      const sway = 0.015 * Math.sin(S.t * 0.6) + 0.05 * S.windX;
      g.save();
      g.translate(W * 1.02, -H * 0.04);
      g.rotate(sway);
      g.globalAlpha = 0.92;
      g.drawImage(BRANCH.c, -BRANCH.w * 0.95, -BRANCH.h * 0.02, BRANCH.w, BRANCH.h);
      g.restore();
      g.globalAlpha = 1;
    }
    drawAir(g);
    drawSparks(g);
    Book.draw(g, S.t, DPR);
    drawHint(g);
    for (const t of P.taps) {
      const k = t.life / 0.7;
      g.strokeStyle = `rgba(255,255,255,${0.45 * (1 - k)})`;
      g.lineWidth = 3;
      g.beginPath();
      g.arc(t.x, t.y, 10 + k * cam.unit * 0.12, 0, Math.PI * 2);
      g.stroke();
    }
    if (DEBUG) drawDebug(g);
  }

  function drawGround(g) {
    const u = cam.unit;
    const bx = cam.baseX, by = cam.baseY;
    const sinE = Math.sin(cam.elev);
    // 水たまり（びしょびしょの時は大きくあふれる）
    const pw = Math.max(S.plankWet * U.smooth(0, 0.65, S.water), S.flood);
    if (pw > 0.01) {
      const fl = S.flood;
      const rx = u * (0.36 + 0.12 * pw + 0.62 * fl), ry = rx * sinE * 1.05;
      g.save();
      g.translate(bx + u * 0.02 + fl * u * 0.08, by + u * 0.02 + fl * u * 0.06);
      g.scale(1, ry / rx);
      const rg = g.createRadialGradient(0, 0, rx * 0.2, 0, 0, rx);
      rg.addColorStop(0, `rgba(30,22,16,${0.3 * pw})`);
      rg.addColorStop(0.55, `rgba(30,22,16,${0.18 * pw})`);
      rg.addColorStop(1, 'rgba(30,22,16,0)');
      g.fillStyle = rg;
      g.beginPath();
      g.arc(0, 0, rx, 0, Math.PI * 2);
      g.fill();
      // 空の映り込み（奥側）
      const rr = g.createRadialGradient(0, -rx * 0.35, 0, 0, -rx * 0.35, rx * 0.7);
      rr.addColorStop(0, `rgba(220,228,235,${(0.14 + 0.1 * fl) * pw})`);
      rr.addColorStop(1, 'rgba(220,228,235,0)');
      g.fillStyle = rr;
      g.beginPath();
      g.arc(0, -rx * 0.35, rx * 0.7, 0, Math.PI * 2);
      g.fill();
      // あふれた水たまり：でこぼこの形で、ふちが光る
      if (fl > 0.05) {
        const R = rx * (0.48 + 0.3 * fl);
        g.beginPath();
        for (let a = 0; a <= 56; a++) {
          const th = (a / 56) * Math.PI * 2;
          const r = R * (1 + 0.1 * Math.sin(3 * th + 1.3) + 0.07 * Math.sin(5 * th + 0.4) + 0.025 * Math.sin(7 * th + S.t * 0.9));
          const px = Math.cos(th) * r, py = Math.sin(th) * r + (Math.sin(th) > 0 ? R * 0.12 * Math.sin(th) : 0);
          if (a === 0) g.moveTo(px, py);
          else g.lineTo(px, py);
        }
        g.closePath();
        g.fillStyle = `rgba(80,100,118,${0.26 * fl})`;
        g.fill();
        g.strokeStyle = `rgba(240,246,252,${0.42 * fl})`;
        g.lineWidth = 3;
        g.lineJoin = 'round';
        g.stroke();
        // 空がうつって光る所
        g.fillStyle = `rgba(235,242,250,${0.22 * fl})`;
        g.beginPath();
        g.ellipse(-R * 0.35, R * 0.45, R * 0.28, R * 0.08, -0.1, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = `rgba(225,235,245,${0.3 * fl})`;
        g.lineWidth = 2 * (rx / ry) ** 0.2;
        for (let k = 0; k < 3; k++) {
          const ph = (S.t * 0.5 + k / 3) % 1;
          g.beginPath();
          g.ellipse(0, 0, rx * (0.3 + 0.7 * ph), rx * (0.3 + 0.7 * ph), 0, 0.2, Math.PI - 0.2);
          g.globalAlpha = 1 - ph;
          g.stroke();
        }
        g.globalAlpha = 1;
      }
      g.restore();
    }
    for (const r of P.ripples) {
      const k = r.life / 1.1;
      g.strokeStyle = `rgba(235,240,245,${0.35 * (1 - k) * Math.max(0.3, S.plankWet)})`;
      g.lineWidth = 1.2;
      g.beginPath();
      g.ellipse(r.x, r.y, r.r, r.r * sinE, 0, 0, Math.PI * 2);
      g.stroke();
    }
    // 台に落ちる影（太陽）。倒れている間は出さない
    const tipK = Math.cos(S.tipA) ** 2;
    if (CV.smInfo && S.sun > 0.02 && tipK > 0.05) {
      const I = CV.smInfo;
      const toScreen = (sa, sb) => {
        const a = (sa / I.S) * 2 * I.R0 - I.R0;
        const b = I.R0 - (sb / I.S) * 2 * I.R0;
        const lx = I.lx, ly = I.ly, lz = I.lz;
        const t = -(I.cy + a * lx[1] + b * ly[1]) / lz[1];
        const X = a * lx[0] + b * ly[0] + t * lz[0];
        const Z = a * lx[2] + b * ly[2] + t * lz[2];
        return cam.project(X, 0, Z);
      };
      const p0 = toScreen(0, 0), p1 = toScreen(I.S, 0), p2 = toScreen(0, I.S);
      g.save();
      g.setTransform(DPR * (p1[0] - p0[0]) / 64, DPR * (p1[1] - p0[1]) / 64, DPR * (p2[0] - p0[0]) / 64, DPR * (p2[1] - p0[1]) / 64, DPR * p0[0], DPR * p0[1]);
      g.globalAlpha = 0.5 * S.sun * tipK;
      g.drawImage(CV.maskS, 0, 0);
      g.restore();
      g.globalAlpha = 1;
    }
    // 接地のかげ（倒れると横長に）
    let om = 0;
    for (let i = 0; i < 20; i++) om += S.open[i];
    om /= 20;
    const st = Math.abs(Math.sin(S.tipA));
    const cr = u * (0.16 + 0.22 * om) * (1 - st * 0.2);
    g.save();
    g.translate(bx + S.tipDir * st * u * 0.5, by + u * 0.005);
    g.scale(1 + st * 2.2, sinE * 1.1);
    const cg = g.createRadialGradient(0, 0, 0, 0, 0, cr);
    cg.addColorStop(0, 'rgba(16,10,6,0.55)');
    cg.addColorStop(0.6, 'rgba(16,10,6,0.25)');
    cg.addColorStop(1, 'rgba(16,10,6,0)');
    g.fillStyle = cg;
    g.beginPath();
    g.arc(0, 0, cr, 0, Math.PI * 2);
    g.fill();
    g.restore();
    // ころがっている松葉
    for (const n of P.ground) {
      const p = cam.project(n.x + n.jig, 0, n.z);
      const L = (n.len * cam.F) / p[2];
      drawNeedlePair(g, p[0], p[1], L, n.a + n.jig * 2, Math.sin(cam.elev) * 1.1, n.col, true);
    }
    // 台の上のかけら・氷のかけら
    for (const f of P.flakes) if (f.rest) drawFlake(g, f);
    for (const c of P.ice) if (c.rest) drawIceShard(g, c);
  }

  function drawFlake(g, f) {
    const a = f.life > 11 ? Math.max(0, 1 - (f.life - 11) / 3) : 1;
    g.save();
    g.globalAlpha = a;
    g.translate(f.x, f.y);
    g.rotate(f.a);
    g.fillStyle = '#7a5434';
    g.beginPath();
    g.moveTo(-f.s, 0);
    g.lineTo(0, -f.s * 0.6);
    g.lineTo(f.s, 0);
    g.lineTo(0, f.s * 0.5);
    g.closePath();
    g.fill();
    g.restore();
  }
  function drawIceShard(g, c) {
    const life = S.temp > 0 ? 4 : 9;
    const a = Math.max(0, Math.min(1, (life - c.life) / 1.5));
    g.save();
    g.globalAlpha = a;
    g.translate(c.x, c.y);
    g.rotate(c.a);
    g.fillStyle = 'rgba(220,240,252,0.85)';
    g.beginPath();
    g.moveTo(-c.w * 0.5, 0);
    g.lineTo(c.w * 0.5, 0);
    g.lineTo(0, c.L);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.9)';
    g.lineWidth = 1;
    g.stroke();
    g.restore();
  }

  function drawNeedlePair(g, x, y, L, a, squash, col, ground) {
    const sq = ground ? squash : 1;
    const wetk = ground ? S.plankWet : 0;
    const r = Math.round(118 + 34 * col - 34 * wetk), gg = Math.round(90 + 22 * col - 26 * wetk), b = Math.round(54 + 8 * col - 12 * wetk);
    g.lineCap = 'round';
    const lw = Math.max(0.8, L * 0.011);
    if (ground) {
      g.strokeStyle = 'rgba(20,14,8,0.28)';
      g.lineWidth = lw * 1.6;
      g.beginPath();
      g.moveTo(x + 1, y + 1.5);
      g.lineTo(x + Math.cos(a) * L + 1, y + Math.sin(a) * L * sq + 1.5);
      g.stroke();
    }
    g.lineWidth = lw;
    for (const sp of [-0.05, 0.06]) {
      const bb = a + sp;
      const cb = Math.cos(bb), sb = Math.sin(bb) * sq;
      const bend = sp > 0 ? 0.035 : -0.02;
      g.strokeStyle = `rgb(${r},${gg},${b})`;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + cb * L * 0.5 - sb * L * bend, y + sb * L * 0.5 + cb * L * bend * sq, x + cb * L, y + sb * L);
      g.stroke();
    }
    // さや
    g.strokeStyle = 'rgb(74,54,36)';
    g.lineWidth = lw * 1.8;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * L * 0.05, y + Math.sin(a) * L * 0.05 * sq);
    g.stroke();
  }

  // お皿・石の位置：置き場所 ↔ 松ぼっくりの下
  function plateXY(id) {
    const rest = id === 'ice' ? PR.ice : PR.warm;
    const sp = id === 'ice' ? ICE : STONE;
    const k = U.easeInOut(S.plate[id]);
    const th = sp.th / DPR;
    return {
      x: U.lerp(rest.x, cam.baseX, k),
      y: U.lerp(rest.y, cam.baseY - th * 0.9, k) - Math.sin(Math.PI * k) * cam.unit * 0.05,
      sc: U.lerp(rest.k, 1.02, k),
      k,
    };
  }
  function hitPlate(id, x, y) {
    const rest = id === 'ice' ? PR.ice : PR.warm;
    const sp = id === 'ice' ? ICE : STONE;
    if (!rest || !sp) return false;
    const rx = (sp.rx / DPR) * rest.k * 1.15, ry = (sp.ry / DPR) * rest.k * 2.4;
    const dx = (x - rest.x) / rx, dy = (y - rest.y - (sp.th / DPR) * rest.k * 0.4) / ry;
    if (dx * dx + dy * dy < 1) return true;
    if (S.plate[id] > 0.5) {
      const p = plateXY(id);
      const rx2 = (sp.rx / DPR) * p.sc, ry2 = (sp.ry / DPR) * p.sc * 2;
      const dx2 = (x - p.x) / rx2, dy2 = (y - p.y - ry2 * 0.2) / ry2;
      if (dx2 * dx2 + dy2 * dy2 < 1 && Math.abs(x - cam.baseX) > 0.15 * cam.unit) return true;
    }
    return false;
  }
  function drawPlate(g, id) {
    const sp = id === 'ice' ? ICE : STONE;
    if (!sp || !PR.ice) return;
    const appear = U.smooth(0.6, 1.6, S.t);
    if (appear <= 0) return;
    const p = plateXY(id);
    const s = p.sc / DPR;
    g.save();
    g.globalAlpha = appear;
    // 影
    g.fillStyle = 'rgba(16,10,6,0.22)';
    g.beginPath();
    g.ellipse(p.x + sp.rx * s * 0.05, p.y + sp.th * s * 0.9, sp.rx * s * 1.02, sp.ry * s * 1.0, 0, 0, Math.PI * 2);
    g.fill();
    g.drawImage(sp.c, p.x - sp.ax * s, p.y - sp.ay * s, sp.w * s, sp.h * s);
    const u = cam.unit;
    if (id === 'warm') {
      // あたたかさ：ほんのり光って、空気がゆらゆら
      const pulse = 0.55 + 0.45 * Math.sin(S.t * 2.2);
      g.globalCompositeOperation = 'lighter';
      const rg = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, sp.rx * s * 0.9);
      rg.addColorStop(0, `rgba(255,120,40,${0.22 * pulse})`);
      rg.addColorStop(1, 'rgba(255,120,40,0)');
      g.fillStyle = rg;
      g.save();
      g.translate(p.x, p.y);
      g.scale(1, sp.ry / sp.rx);
      g.translate(-p.x, -p.y);
      g.beginPath();
      g.arc(p.x, p.y, sp.rx * s * 0.9, 0, Math.PI * 2);
      g.fill();
      g.restore();
      g.globalCompositeOperation = 'source-over';
      const under = p.k > 0.9;
      const cx = p.x, top = under ? cam.baseY - u * 0.15 : p.y - u * 0.04;
      g.strokeStyle = 'rgba(255,236,210,0.22)';
      g.lineWidth = 2;
      g.lineCap = 'round';
      for (let k = 0; k < 3; k++) {
        const ph = (S.t * 0.6 + k / 3) % 1;
        const xx = cx + (k - 1) * u * (under ? 0.22 : 0.08);
        const y0 = top - ph * u * 0.25;
        g.globalAlpha = appear * Math.sin(ph * Math.PI);
        g.beginPath();
        g.moveTo(xx, y0);
        g.bezierCurveTo(xx + u * 0.02, y0 - u * 0.03, xx - u * 0.02, y0 - u * 0.06, xx, y0 - u * 0.09);
        g.stroke();
      }
    } else {
      // つめたさ：白い冷気がふわっと
      g.fillStyle = 'rgba(240,250,255,0.18)';
      for (let k = 0; k < 3; k++) {
        const ph = (S.t * 0.35 + k / 3) % 1;
        g.globalAlpha = appear * Math.sin(ph * Math.PI) * 0.8;
        g.beginPath();
        g.ellipse(p.x + (k - 1) * u * 0.1 + ph * u * 0.06, p.y - ph * u * 0.06, u * (0.05 + 0.04 * ph), u * 0.02, 0, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.restore();
  }

  function drawPot(g) {
    if (!POT || !PR.pot) return;
    const appear = U.smooth(0.8, 1.8, S.t);
    if (appear <= 0) return;
    const p = PR.pot, s = p.k / DPR;
    const u = cam.unit * p.k;
    const wob = Math.sin(S.t * 22) * S.potWob * 0.07;
    g.save();
    g.globalAlpha = appear;
    g.translate(p.x, p.y + (POT.h - POT.ay) * s * 0.9);
    g.rotate(wob);
    g.translate(-p.x, -(p.y + (POT.h - POT.ay) * s * 0.9));
    g.drawImage(POT.c, p.x - POT.ax * s, p.y - POT.ay * s, POT.w * s, POT.h * s);
    // ぬれた土
    const pot = Book.pot;
    if (pot.water > 0.05) {
      g.fillStyle = `rgba(20,12,8,${0.35 * pot.water})`;
      g.beginPath();
      g.ellipse(p.x, p.y, POT.rT * s * 0.8, POT.ry * s * 0.7, 0, 0, Math.PI * 2);
      g.fill();
    }
    // うえた種（土から翼が少し見える）
    for (let i = 0; i < Math.min(9, pot.planted); i++) {
      const fx = ((i * 0.37 + 0.13) % 1) * 2 - 1;
      const fy = (((i * 0.61 + 0.3) % 1) * 2 - 1) * 0.5;
      const x = p.x + fx * POT.rT * s * 0.6, y = p.y + fy * POT.ry * s * 0.6;
      g.fillStyle = '#c9985e';
      g.beginPath();
      g.ellipse(x, y - u * 0.012, u * 0.012, u * 0.026, fx * 0.5, 0, Math.PI * 2);
      g.fill();
    }
    // 芽
    for (const sp of pot.sprouts) {
      const x = p.x + sp.x * POT.rT * s * 0.8;
      F.drawSprout(g, x, p.y + POT.ry * s * 0.1, u * 0.2, sp.g, Math.sin(S.t * 1.3 + sp.ph) * 0.15 + S.windX * 0.4 + wob * 3);
    }
    g.restore();
  }

  function drawBottles(g) {
    const appear = U.smooth(0.9, 1.9, S.t);
    if (appear <= 0 || !BOTS.length) return;
    const u = cam.unit;
    g.save();
    g.globalAlpha = appear;
    for (let k = 0; k < 3; k++) {
      const b = PR.bots[k], bs = BOTS[k];
      const s = b.k / DPR;
      const t = S.bot[k];
      const hop = t > 0 ? Math.sin(Math.PI * (1 - t / 0.6)) : 0;
      g.save();
      g.translate(b.x, b.y - hop * u * 0.07);
      g.rotate(hop * 0.35);
      g.drawImage(bs.c, -bs.base[0] * s, -bs.base[1] * s, bs.w * s, bs.h * s);
      g.restore();
    }
    g.restore();
  }

  function drawBlobs(g) {
    for (const b of P.blobs) {
      const k = Math.min(1, b.t / b.dur);
      const x = U.lerp(b.x0, b.x1, k);
      const y = U.lerp(b.y0, b.y1, k) - Math.sin(k * Math.PI) * cam.unit * 0.35;
      const r = cam.unit * 0.022;
      g.fillStyle = b.col;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.7)';
      g.beginPath();
      g.arc(x - r * 0.35, y - r * 0.35, r * 0.3, 0, Math.PI * 2);
      g.fill();
    }
  }

  let STEAMSPR = null;
  function steamSprite() {
    if (STEAMSPR) return STEAMSPR;
    const c = F.canvas(64, 64);
    const g = c.getContext('2d');
    const rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    rg.addColorStop(0, 'rgba(255,255,255,0.55)');
    rg.addColorStop(0.5, 'rgba(250,250,250,0.25)');
    rg.addColorStop(1, 'rgba(250,250,250,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, 64, 64);
    STEAMSPR = c;
    return c;
  }
  function drawSteam(g) {
    if (!P.steam.length && !P.dust.length) return;
    const spr = steamSprite();
    for (const s of P.steam) {
      const k = s.life / s.max;
      g.globalAlpha = Math.sin(Math.PI * Math.min(1, k * 1.2)) * 0.8;
      g.drawImage(spr, s.x - s.r, s.y - s.r, s.r * 2, s.r * 2);
    }
    for (const d of P.dust) {
      const k = d.life / d.max;
      g.globalAlpha = (1 - k) * 0.6;
      g.fillStyle = 'rgba(190,165,130,0.8)';
      g.beginPath();
      g.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
  }

  function drawBits(g) {
    for (const f of P.flakes) if (!f.rest) drawFlake(g, f);
    for (const c of P.ice) if (!c.rest) drawIceShard(g, c);
  }

  function drawRain(g) {
    if (!P.rain.length) return;
    g.strokeStyle = 'rgba(220,232,245,0.45)';
    g.lineWidth = 1.3;
    g.beginPath();
    for (const r of P.rain) {
      g.moveTo(r.x, r.y);
      g.lineTo(r.x - r.vx * 0.02, r.y - r.vy * 0.02);
    }
    g.stroke();
  }

  function drawSparks(g) {
    if (!P.sparks.length) return;
    for (const s of P.sparks) {
      const k = s.life / s.max;
      const a = (1 - k) * 0.95;
      g.fillStyle = s.col + a + ')';
      const r = s.r * (1 - 0.5 * k);
      g.beginPath();
      g.moveTo(s.x, s.y - r * 2);
      g.lineTo(s.x + r * 0.6, s.y);
      g.lineTo(s.x, s.y + r * 2);
      g.lineTo(s.x - r * 0.6, s.y);
      g.closePath();
      g.moveTo(s.x - r * 2, s.y);
      g.lineTo(s.x, s.y + r * 0.6);
      g.lineTo(s.x + r * 2, s.y);
      g.lineTo(s.x, s.y - r * 0.6);
      g.closePath();
      g.fill();
    }
  }

  function drawCone(g) {
    if (!CV.has || !CV.meta) return;
    const m = CV.meta;
    const X = coneXf();
    g.save();
    // 根元を支点にゆれる・倒れる。お皿の上では持ち上がる
    g.translate(X.px, X.py + X.dy);
    g.rotate(X.ang);
    if (S.squeeze) {
      const k = 0.5 + 0.5 * Math.sin(S.t * 18);
      g.scale(1 + 0.025 * k, 1 - 0.035 * k);
    }
    g.translate(-X.px, -X.py);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'low';
    g.drawImage(CV.img, m.x0, m.y0, CV.img.width / m.rs, CV.img.height / m.rs);
    // 水滴
    if (P.drops.length) {
      for (const d of P.drops) {
        const r = d.r * d.k;
        if (r < 0.6) continue;
        // 面にはりついた水滴なので少しつぶれた形
        g.drawImage(DROPSPR, d.x - r * 1.1, d.y - r * 0.8, r * 2.2, r * 1.6);
      }
    }
    // つらら
    for (const ic of P.icicles) {
      if (ic.g < 0.02) continue;
      const L = ic.L * ic.g;
      const lg = g.createLinearGradient(ic.x, ic.y, ic.x, ic.y + L);
      lg.addColorStop(0, 'rgba(235,246,255,0.95)');
      lg.addColorStop(1, 'rgba(190,225,248,0.6)');
      g.fillStyle = lg;
      g.beginPath();
      g.moveTo(ic.x - ic.w * 0.5, ic.y);
      g.lineTo(ic.x + ic.w * 0.5, ic.y);
      g.lineTo(ic.x + ic.w * 0.1, ic.y + L);
      g.closePath();
      g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.8)';
      g.lineWidth = 0.8;
      g.beginPath();
      g.moveTo(ic.x - ic.w * 0.25, ic.y + 1);
      g.lineTo(ic.x, ic.y + L * 0.7);
      g.stroke();
    }
    // 霜のきらめき
    if (S.frost > 0.25 && CV.anch) {
      g.fillStyle = 'rgba(255,255,255,0.9)';
      const n = Math.round(6 * S.frost);
      for (let k = 0; k < n; k++) {
        const i = (Math.floor(S.t * 2.5 + k * 13.7) * 7919 + k * 31) % N;
        const a = anchCSS(i, 0);
        if (a[2] < 0.2) continue;
        const tw = Math.sin((S.t * 2.5 + k * 0.37) % 1 * Math.PI);
        const r = 2.5 * tw;
        g.beginPath();
        g.moveTo(a[0], a[1] - r * 2);
        g.lineTo(a[0] + r * 0.5, a[1]);
        g.lineTo(a[0], a[1] + r * 2);
        g.lineTo(a[0] - r * 0.5, a[1]);
        g.closePath();
        g.fill();
      }
    }
    g.restore();
  }

  function drawSeeds(g, back) {
    if (!P.seeds.length) return;
    const sinE = Math.sin(cam.elev);
    for (const s of P.seeds) {
      const behind = s.z < -0.12 && s.state !== 'pot';
      if (behind !== back) continue;
      const p = cam.project(s.x, s.y + (s.hop || 0), s.z);
      const spr = SEEDSPR[s.v];
      const Lpx = (0.3 * cam.F) / p[2];
      const k = Lpx / (spr.L / DPR);
      const alpha = s.fade ? Math.max(0, 1 - s.fade / 1.5) : 1;
      if (alpha <= 0) continue;
      g.save();
      g.globalAlpha = alpha;
      if (s.state === 'fly' || s.state === 'pot') {
        // 落ちる影
        if (s.state === 'fly') {
          const gp = cam.project(s.x, 0, s.z);
          const hgt = s.y;
          if (S.sun > 0.1 || hgt < 0.4) {
            g.fillStyle = `rgba(20,14,8,${0.14 * Math.max(0, 1 - hgt * 1.5)})`;
            g.beginPath();
            g.ellipse(gp[0], gp[1], Lpx * 0.3, Lpx * 0.3 * sinE, 0, 0, Math.PI * 2);
            g.fill();
          }
        }
        const c = Math.cos(s.spin);
        g.translate(p[0], p[1]);
        g.rotate(s.tilt * (c >= 0 ? 1 : -1));
        g.scale((k / DPR) * c, (k / DPR) * (0.8 + 0.2 * Math.abs(Math.sin(s.spin))));
        g.drawImage(spr.c, -spr.ox, -spr.oy);
      } else {
        const a = s.rot + (s.spin || 0) * 0.05;
        const kk = k / DPR;
        // 影
        g.fillStyle = 'rgba(20,14,8,0.16)';
        g.beginPath();
        g.ellipse(p[0] + Math.cos(a) * Lpx * 0.4 + 1.5, p[1] + Math.sin(a) * Lpx * 0.4 * sinE + 2, Lpx * 0.46, Lpx * 0.1, Math.atan2(Math.sin(a) * sinE, Math.cos(a)), 0, Math.PI * 2);
        g.fill();
        // 翼が少し持ち上がって置かれている（真横から見るより厚みが見える）
        const sq = Math.max(sinE, 0.5);
        g.setTransform(DPR * Math.cos(a) * kk, DPR * Math.sin(a) * kk * sq, DPR * -Math.sin(a) * kk * 0.9, DPR * Math.cos(a) * kk * sq * 0.9, DPR * p[0], DPR * p[1]);
        g.drawImage(spr.c, -spr.ox, -spr.oy);
      }
      g.restore();
    }
  }

  function drawWaterBits(g) {
    // したたり
    for (const d of P.drips) {
      g.drawImage(DROPSPR, d.x - d.r, d.y - d.r * 1.3, d.r * 2, d.r * 2.6);
    }
    for (const d of P.fly) {
      const r = d.r * (1 - d.life / 1.4);
      if (r < 0.5) continue;
      g.drawImage(DROPSPR, d.x - r, d.y - r, r * 2, r * 2);
    }
    if (P.water.length) {
      let col = 'rgba(225,238,248,0.55)';
      if (S.canDye > 0.04) {
        const c = canRGB();
        const k = Math.min(1, S.canDye * 1.5);
        col = `rgba(${Math.round(U.lerp(225, c[0] * 255, k))},${Math.round(U.lerp(238, c[1] * 255, k))},${Math.round(U.lerp(248, c[2] * 255, k))},${0.55 + 0.3 * k})`;
      }
      g.strokeStyle = col;
      g.lineWidth = Math.max(1.2, cam.unit * 0.006);
      g.lineCap = 'round';
      g.beginPath();
      for (const w of P.water) {
        g.moveTo(w.x, w.y);
        g.lineTo(w.x - w.vx * 0.018, w.y - w.vy * 0.018);
      }
      g.stroke();
    }
  }

  // 道具の置き場所（種を落とさない所）
  function inPropZone(x, z) {
    if (inCanZone(x, z)) return true;
    const p = cam.project(x, 0, z);
    const px = p[0], py = p[1], u = cam.unit;
    for (const id of ['ice', 'warm']) {
      const rest = id === 'ice' ? PR.ice : PR.warm;
      const sp = id === 'ice' ? ICE : STONE;
      if (!rest || !sp || S.plate[id] > 0.5) continue;
      const rx = (sp.rx / DPR) * rest.k * 1.2 + 0.13 * u, ry = (sp.ry / DPR) * rest.k * 2.4 + 0.09 * u;
      const dx = (px - rest.x) / rx, dy = (py - rest.y - (sp.th / DPR) * rest.k * 0.4) / ry;
      if (dx * dx + dy * dy < 1) return true;
    }
    if (PR.pot) {
      const k = PR.pot.k;
      if (Math.abs(px - PR.pot.x) < 0.2 * u * k && py > PR.pot.y - 0.16 * u * k && py < PR.pot.y + 0.3 * u * k) return true;
    }
    // 画面の下のはし（さわれない所）にも落とさない
    if (py > H - 0.06 * u || px < 0.04 * u || px > W - 0.04 * u) return true;
    if (PR.bots && PR.bots.length) {
      const b0 = PR.bots[0], b2 = PR.bots[2];
      if (px > b0.x - 0.22 * u && px < b2.x + 0.22 * u && py > b0.y - 0.36 * u * b0.k && py < b0.y + 0.16 * u) return true;
    }
    return false;
  }
  function inCanZone(x, z) {
    if (!CAN) return false;
    const r = canRestXY();
    const p = cam.project(x, 0, z);
    const cw = CAN.w / DPR, ch = CAN.h / DPR;
    // さわるとじょうろになる範囲（hitCan と同じ円）にも落とさない
    if (Math.hypot(p[0] - r.x, p[1] - (r.y - ch * 0.35)) < cw * 0.6 + cam.unit * 0.06) return true;
    return p[0] > r.x - cw * 0.62 && p[0] < r.x + cw * 0.6 && p[1] > r.y - ch * 0.75 && p[1] < r.y + ch * 0.12;
  }

  // じょうろの「さわってね」の光：毎フレーム shadowBlur を使うと重いので、一度だけぼかした光を作っておく
  function buildGlow(src, pad) {
    const c = F.canvas(src.width + pad * 2, src.height + pad * 2);
    const g = c.getContext('2d');
    g.shadowColor = 'rgba(255,240,200,1)';
    g.shadowBlur = pad;
    g.shadowOffsetX = 20000;
    g.drawImage(src, pad - 20000, pad);
    return { c, pad };
  }

  function drawCan(g) {
    if (!CAN || S.can <= 0.001) return;
    const p = canPoseXY();
    const slide = (1 - U.easeInOut(S.can)) * W * 0.35;
    g.save();
    // 影
    if (S.canPose < 0.3 && (S.canDragK || 0) < 0.3) {
      g.fillStyle = 'rgba(16,10,6,0.3)';
      g.beginPath();
      g.ellipse(p.bx + slide, p.by, CAN.w / DPR * 0.3, CAN.w / DPR * 0.06, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.translate(p.bx + slide, p.by);
    g.rotate(p.rot);
    g.scale(-1, 1);
    if (S.phase === 'after' && S.can >= 1 && !S.pour && CAN.glow && S.idle > 4) {
      const pulse = 0.5 + 0.5 * Math.sin(S.t * 3);
      const gp = CAN.glow.pad;
      g.globalAlpha = 0.45 + 0.45 * pulse;
      g.drawImage(CAN.glow.c, -(CAN.base[0] + gp) / DPR, -(CAN.base[1] + gp) / DPR, CAN.glow.c.width / DPR, CAN.glow.c.height / DPR);
      g.globalAlpha = 1;
    }
    g.drawImage(CAN.c, -CAN.base[0] / DPR, -CAN.base[1] / DPR, CAN.w / DPR, CAN.h / DPR);
    // 中の水の色
    if (S.canDye > 0.02) {
      const c = canRGB();
      const h = (CAN.base[1] - CAN.spout[1]) / DPR;
      const mh = h * 0.85;
      g.fillStyle = `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${0.35 + 0.55 * Math.min(1, S.canDye * 1.4)})`;
      g.beginPath();
      g.ellipse(0, -mh, CAN.w / DPR * 0.2, CAN.w / DPR * 0.035, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }

  function drawAir(g) {
    // 風の筋
    for (const s of P.streaks) {
      const k = s.life / s.max;
      const a = s.a * Math.sin(Math.PI * Math.min(1, k * 1.1));
      if (a <= 0.005) continue;
      const x0 = s.x, x1 = s.x - Math.sign(s.v) * s.len;
      const y0 = s.y + Math.sin(s.ph + s.life * 4) * s.amp;
      const lg = g.createLinearGradient(x0, 0, x1, 0);
      lg.addColorStop(0, 'rgba(255,255,255,0)');
      lg.addColorStop(0.3, `rgba(255,255,255,${a})`);
      lg.addColorStop(1, 'rgba(255,255,255,0)');
      g.strokeStyle = lg;
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(x0, y0);
      g.quadraticCurveTo((x0 + x1) / 2, y0 - s.amp * 1.5, x1, y0 + Math.sin(s.ph) * s.amp);
      g.stroke();
    }
    for (const n of P.needles) {
      drawNeedlePair(g, n.x, n.y, n.len * 0.8, n.a, 1, 0.5, false);
    }
    // 光の中のほこり
    if (S.sun > 0.2) {
      g.fillStyle = 'rgba(255,248,225,0.8)';
      for (const m of P.motes) {
        const x = m.x * W, y = m.y * H;
        // 左上からの光の帯の中だけ見える
        const band = 1 - Math.min(1, Math.abs((y / H) - (x / W) * 0.9 - 0.05) * 3);
        const a = S.sun * band * (0.25 + 0.35 * Math.sin(S.t * 1.3 + m.ph) ** 2);
        if (a < 0.03) continue;
        g.globalAlpha = a;
        g.beginPath();
        g.arc(x, y, 0.8 + m.z * 1.4, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
    }
  }

  // 手のヒント：困っているときは直し方、ひまなときは次にさわれる道具を順に
  function hintTarget() {
    const u = cam.unit;
    const X = coneXf();
    const cc = xfPt(cam.baseX, cam.baseY - u * 0.5, X);
    if (S.pour) return null;
    if (S.tipped && S.idle > 2.5) return { kind: 'tap', x: cc[0], y: cc[1] };
    if (S.frozen && S.idle > 3) {
      const p = S.place === 'ice' ? plateXY('ice') : PR.warm;
      return { kind: 'tap', x: p.x, y: p.y };
    }
    if (S.logged && S.idle > 3) return { kind: 'tap', x: cc[0], y: cc[1] };
    if (S.parched && S.idle > 3) {
      const s = P.seeds.find((q) => q.state === 'ground' && !q.fade);
      if (s) {
        const p = cam.project(s.x, 0, s.z);
        return { kind: 'tap', x: p[0], y: p[1] };
      }
      const cp = canPoseXY();
      return { kind: 'tap', x: cp.bx, y: cp.by - CAN.h / DPR * 0.4 };
    }
    switch (S.phase) {
      case 'wet':
        return S.idle > HINT_DELAY ? { kind: 'tap', x: W * 0.3, y: H * 0.2 } : null;
      case 'dry':
      case 'open':
        if (S.idle <= HINT_DELAY) return null;
        {
          // 手が画面の外に出ないように：左はしから少し内側、松ぼっくりの手前で止める
          const x0 = Math.max(W * 0.07 + 10, cam.baseX - u * 1.35);
          const len = Math.max(u * 0.22, Math.min(u * 0.55, cam.baseX - u * 0.62 - x0));
          return { kind: 'swipe', x: x0, y: cam.baseY - u * 0.5, len };
        }
      case 'after': {
        if (S.idle <= 4) return null;
        const cp = canPoseXY();
        const list = [{ kind: 'tap', x: cp.bx, y: cp.by - CAN.h / DPR * 0.4 }];
        const b = PR.bots[(S.cycle + Math.floor(S.t / 20)) % 3];
        list.push({ kind: 'tap', x: b.x, y: b.y - u * 0.1 * b.k });
        const pl = S.cycle % 2 ? PR.warm : PR.ice;
        list.push({ kind: 'tap', x: pl.x, y: pl.y });
        const s = P.seeds.find((q) => q.state === 'ground' && !q.fade);
        if (s) {
          const p = cam.project(s.x, 0, s.z);
          list.push({ kind: 'tap', x: p[0], y: p[1] });
        }
        list.push({ kind: 'tap', x: cc[0], y: cc[1] });
        return list[Math.floor((S.idle - 4) / 5) % list.length];
      }
    }
    return null;
  }

  function drawHint(g) {
    const tg = hintTarget();
    S.hint = U.clamp(S.hint + (tg ? 1 : -1) * 0.04, 0, 1);
    if (S.hint <= 0 || !HAND) return;
    if (tg) S.hintTg = tg;
    const t2 = S.hintTg;
    if (!t2) return;
    const cyc = (S.t % 1.6) / 1.6;
    let x = t2.x, y = t2.y, press = 0;
    if (t2.kind === 'tap') {
      press = cyc < 0.3 ? cyc / 0.3 : cyc < 0.45 ? 1 : Math.max(0, 1 - (cyc - 0.45) / 0.3);
      y += (1 - press) * 14;
      if (cyc > 0.3 && cyc < 0.8) {
        const k = (cyc - 0.3) / 0.5;
        g.strokeStyle = `rgba(255,255,255,${0.6 * (1 - k) * S.hint})`;
        g.lineWidth = 3;
        g.beginPath();
        g.arc(t2.x, t2.y, 8 + k * 34, 0, Math.PI * 2);
        g.stroke();
      }
    } else {
      const k = U.easeInOut(Math.min(1, cyc / 0.7));
      x = t2.x + k * (t2.len || cam.unit * 0.55);
      const a = cyc < 0.75 ? Math.sin((cyc / 0.75) * Math.PI) : 0;
      if (a > 0.05) {
        const lg = g.createLinearGradient(t2.x, 0, x, 0);
        lg.addColorStop(0, 'rgba(255,255,255,0)');
        lg.addColorStop(1, `rgba(255,255,255,${0.5 * a * S.hint})`);
        g.strokeStyle = lg;
        g.lineWidth = 4;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(t2.x, y);
        g.lineTo(x - 6, y);
        g.stroke();
      }
    }
    g.globalAlpha = S.hint * 0.9;
    const s = HAND.s / DPR;
    g.drawImage(HAND.c, x - HAND.tipX / DPR, y - HAND.tipY / DPR, s, s * 1.25);
    g.globalAlpha = 1;
  }

  function drawDebug(g) {
    g.fillStyle = 'rgba(0,0,0,0.55)';
    g.fillRect(8, H - 132, 380, 124);
    g.fillStyle = '#fff';
    g.font = '12px monospace';
    const st = CV.lastStats || {};
    const y0 = H - 116;
    g.fillText(`phase ${S.phase} t ${S.t.toFixed(1)} water ${S.water.toFixed(2)} openT ${S.openT.toFixed(1)}/${OPEN_MAX.toFixed(1)} sun ${S.sun.toFixed(2)}`, 14, y0);
    g.fillText(`temp ${S.temp.toFixed(2)} frost ${S.frost.toFixed(2)} parch ${S.parch.toFixed(2)} over ${S.over.toFixed(2)} ${S.logged ? 'LOGGED ' : ''}${S.frozen ? 'FROZEN ' : ''}${S.parched ? 'PARCHED ' : ''}${S.tipped ? 'TIPPED' : ''}`, 14, y0 + 16);
    g.fillText(`cone ${CV.worker ? 'worker' : 'main'} rs ${CV.rs} frames ${CV.frames} ms ${CV.ms.toFixed(1)}`, 14, y0 + 32);
    g.fillText(`geo ${(st.geo || 0).toFixed(1)} vis ${(st.vis || 0).toFixed(1)} sm ${(st.sm || 0).toFixed(1)} shade ${(st.shade || 0).toFixed(1)}`, 14, y0 + 48);
    g.fillText(`fps ${fps.toFixed(0)} js ${jsMs.toFixed(1)}ms seeds ${P.seeds.length} drops ${P.drops.length} q g${S.q.gentle} h${S.q.harsh}`, 14, y0 + 64);
    g.fillText(`can ${S.canRYB.join(',')} dye ${S.canDye.toFixed(2)} rain ${S.rain.toFixed(1)} pot ${Book.pot.planted}/${Book.pot.sprouts.length} w${Book.pot.water.toFixed(2)}`, 14, y0 + 80);
    g.fillText(`found ${Book.count()}/${Book.IDS.length} grade ${S.lastGrade || '-'}`, 14, y0 + 96);
  }
  // ------------------------------------------------------------------ 入力
  let down = null;
  function onDown(e) {
    e.preventDefault();
    A.unlock();
    pointerDown(e.clientX, e.clientY);
  }
  function pointerDown(x, y) {
    const now = performance.now();
    down = { x, y, t: now, lx: x, lt: now, moved: 0, acc: 0, target: null };
    S.idle = 0;
    P.taps.push({ x, y, life: 0 });
    down.target = handleDown(x, y);
  }
  function onMove(e) {
    if (!down) return;
    pointerMove(e.clientX, e.clientY);
  }
  function pointerMove(x, y) {
    const now = performance.now();
    down.moved = Math.max(down.moved, Math.hypot(x - down.x, y - down.y));
    S.idle = 0;
    if (down.target === 'can') {
      if (down.moved > 18) dragCan(x, y);
      return;
    }
    const dtm = (now - down.lt) / 1000;
    if (dtm > 0.016) {
      const vx = (x - down.lx) / dtm;
      down.acc += x - down.lx;
      if (S.sky !== 'over') {
        if (Math.abs(vx) > W * 0.6 && S.t - S.lastSwipe > 0.35) {
          // さっとはらう：強い風
          S.lastSwipe = S.t;
          gust(Math.sign(vx), Math.min(1, 0.55 + Math.abs(vx) / (W * 2.2)));
          down.acc = 0;
        } else if (Math.abs(down.acc) > W * 0.12 && S.t - S.lastSwipe > 0.5) {
          // ゆっくりなでる：やさしい風
          S.lastSwipe = S.t;
          gust(Math.sign(down.acc), 0.45);
          down.acc = 0;
        }
      }
      sweepSeeds(x, y, vx);
      down.lx = x;
      down.lt = now;
    }
  }
  function onUp() {
    if (!down) return;
    pointerUp();
  }
  function pointerUp() {
    const held = (performance.now() - down.t) / 1000;
    if (down.target === 'can') releaseCan(held);
    S.squeeze = false;
    down = null;
  }

  // 指でなでた所の種が、ころころすべる
  function sweepSeeds(x, y, vx) {
    const u = cam.unit;
    for (const s of P.seeds) {
      if (s.state !== 'ground') continue;
      const p = cam.project(s.x, 0, s.z);
      if (Math.abs(p[0] - x) < u * 0.1 && Math.abs(p[1] - y) < u * 0.08) {
        s.vx += U.clamp(vx / u, -3, 3) * 0.35;
        s.hopV = 0.2;
      }
    }
  }

  // さわった場所で、することが変わる
  function handleDown(x, y) {
    const u = cam.unit;
    if (hitCan(x, y)) {
      pressCan(x, y);
      return 'can';
    }
    // 地面の種は小さいので、まわりの道具より先にひろう
    const sd = nearestGroundSeed(x, y, u * 0.1);
    if (sd) {
      seedToPot(sd);
      return 'seed';
    }
    for (let k = 0; k < 3; k++)
      if (hitBottle(k, x, y)) {
        tapBottle(k);
        return 'bottle';
      }
    for (const id of ['ice', 'warm'])
      if (hitPlate(id, x, y)) {
        if (S.sky === 'over') startSunrise();
        placeOn(id);
        return 'plate';
      }
    const sd2 = nearestGroundSeed(x, y, u * 0.13);
    if (sd2) {
      seedToPot(sd2);
      return 'seed';
    }
    if (hitPot(x, y)) {
      if (S.sky === 'over') startSunrise();
      S.potWob = 1;
      A.tap();
      return 'pot';
    }
    if (hitCone(x, y)) {
      tapCone(x, y);
      return 'cone';
    }
    if (S.sky === 'over') {
      startSunrise();
      return 'sky';
    }
    if (S.sky === 'sun' && y < PR.tableY - 4 && skyTap(x, y)) return 'sky';
    if (S.t - S.lastGust > 0.25) gust(x < cam.baseX ? 1 : -1, S.phase === 'after' ? 0.55 : 0.8);
    return 'air';
  }

  canvas.addEventListener('pointerdown', onDown, { passive: false });
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  window.addEventListener('touchend', () => A.unlock(), { passive: true });
  let resizeT = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeT);
    resizeT = setTimeout(layout, 120);
  });
  window.addEventListener('pagehide', () => Book.save(true));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) Book.save(true);
  });

  // ------------------------------------------------------------------ ループ
  let last = performance.now(), fps = 60, jsMs = 0;
  function frame(now) {
    const dtr = Math.min(0.05, (now - last) / 1000);
    last = now;
    fps = fps * 0.95 + (1 / Math.max(0.001, dtr)) * 0.05;
    const t0 = performance.now();
    update(dtr * SPEED);
    maybeRender(dtr);
    draw();
    jsMs = jsMs * 0.9 + (performance.now() - t0) * 0.1;
    requestAnimationFrame(frame);
  }

  layout();
  initRenderer();
  requestAnimationFrame(frame);

  // テスト用
  window.__f81 = {
    S, P, CV, cam, PR, Book, OPEN_MAX,
    get fps() {
      return fps;
    },
    get jsMs() {
      return jsMs;
    },
    // 指で触ったのと同じ（押してすぐ離す）
    tap: (x, y) => {
      pointerDown(x, y);
      const t = down && down.target;
      pointerUp();
      return t;
    },
    swipe: (dir) => gust(dir, 0.95),
    gentle: (dir) => gust(dir, 0.45),
    canXY: () => {
      if (!CAN) return null;
      const p = canPoseXY();
      return [p.bx, p.by - (CAN.h / DPR) * 0.35];
    },
    seedXY: () => {
      const s = P.seeds.find((q) => q.state === 'ground' && !q.fade);
      return s ? cam.project(s.x, 0, s.z).slice(0, 2) : null;
    },
    coneXY: () => xfPt(cam.baseX, cam.baseY - cam.unit * 0.5, coneXf()),
    potXY: () => [PR.pot.x, PR.pot.y],
    bottleXY: (k) => [PR.bots[k].x, PR.bots[k].y - cam.unit * 0.1 * PR.bots[k].k],
    plateXY: (id) => (id === 'ice' ? [PR.ice.x, PR.ice.y] : [PR.warm.x, PR.warm.y]),
    skyXY: () => [W * 0.3, PR.tableY * 0.5],
    step: (sec, dt) => {
      const d = dt || 1 / 60;
      for (let t = 0; t < sec; t += d) update(d);
    },
    stage: stageOf,
  };
})();
