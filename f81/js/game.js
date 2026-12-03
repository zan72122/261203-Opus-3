/* f81 松ぼっくりの開閉 — 進行・入力・演出・合成 */
(function () {
  'use strict';
  const F = window.F81;
  const U = F.U, A = F.A;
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

  // 時間の目安（操作がなくても約45秒で開ききる）
  const AUTO_SUN = 5.5, SUNRISE = 2.6, AUTO_GUST = 3.6, HINT_DELAY = 2.6;
  const MAX_FLY_SEEDS = 12;

  function norm(v) {
    const l = Math.hypot(v[0], v[1], v[2]);
    return [v[0] / l, v[1] / l, v[2] / l];
  }
  const lerp3 = (a, b, t) => [U.lerp(a[0], b[0], t), U.lerp(a[1], b[1], t), U.lerp(a[2], b[2], t)];

  // ------------------------------------------------------------------ 状態
  const rnd = U.rng(2024);
  const S = {
    phase: 'wet', pt: 0, t: 0, idle: 0,
    sun: 0, cloud: 1, D: 0, wetC: 1, plankWet: 1, gold: 0,
    open: new Float32Array(N), seeds: new Uint8Array(N).fill(3), checked: new Uint8Array(N),
    delay: new Float32Array(N), dur: new Float32Array(N), cdelay: new Float32Array(N), openT: 0,
    gusts: [], windX: 0, windAbs: 0, wob: 0, wobV: 0, lastGust: -9, lastAuto: 0, lastSwipe: -9,
    released: 0, dripT: 1.2, birdT: 3, crackT: 0, chimed: false,
    can: 0, canPose: 0, waterT: 0,
    hint: 0, cycle: 0,
  };
  for (let i = 0; i < N; i++) {
    const s = model.sc[i].s;
    S.delay[i] = 0.4 + s * 8.0 + rnd() * 2.4;
    S.dur[i] = 4.2 + rnd() * 1.6;
    S.cdelay[i] = (1 - s) * 2.5 + rnd() * 1.5;
  }
  const P = { drops: [], drips: [], fly: [], ripples: [], streaks: [], needles: [], motes: [], seeds: [], water: [], taps: [], ground: [] };

  // ------------------------------------------------------------------ 松ぼっくりの描画（ワーカー）
  const CV = {
    worker: null, R: null, ready: false, busy: false, has: false,
    rs: +(QS.get('rs') || 0), rsAuto: !QS.get('rs'), hq: false, hqDone: false,
    box: null, bw: 0, bh: 0, img: F.canvas(4, 4), ictx: null, bufs: [],
    anch: null, meta: null, smInfo: null, maskC: F.canvas(224, 224), maskS: F.canvas(64, 64), lift: 0,
    sent: { open: new Float32Array(N).fill(-1), wet: -1, sun: -1, gold: -1, seeds: new Uint8Array(N), key: '' },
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
    for (const x of [-0.68, 0.68])
      for (const y of [-0.02, 1.12])
        for (const z of [-0.68, 0.68]) {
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
    const Pm = {
      w: bw, h: bh,
      cam: { pos: cam.pos, right: cam.right, up: cam.up, fwd: cam.fwd, F: cam.F * rs, cx: (cam.cx - box.x0) * rs, cy: (cam.cy - box.y0) * rs },
      open: S.open.slice(), seeds: S.seeds.slice(), wet: S.wetC, sun: S.sun * 0.98, sunDir: SUN_DIR,
      sunCol: L.sunCol, skyCol: L.skyCol, bounceCol: L.bounceCol, yaw: YAW, exposure: 1,
    };
    const meta = { x0: box.x0, y0: box.y0, rs, key: layoutKey, geo: !!geo };
    CV.sent.open.set(S.open);
    CV.sent.seeds.set(S.seeds);
    CV.sent.wet = S.wetC;
    CV.sent.sun = S.sun;
    CV.sent.gold = S.gold;
    CV.sent.key = layoutKey;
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
    const geo = dOpen > 0.0012;
    const fast = Math.abs(S.wetC - CV.sent.wet) > 0.005 || Math.abs(S.sun - CV.sent.sun) > 0.006 || seedsCh || CV.sent.key !== layoutKey;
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
    const seedL = Math.round(0.3 * cam.unit * DPR * 1.1);
    SEEDSPR = [F.buildSeedSprite(seedL, 0), F.buildSeedSprite(seedL, 1)];
    BRANCH = F.buildBranch(Math.max(W, H) * 0.5);
    CAN = F.buildCan(cam.unit * 0.42 * DPR);
    CAN.glow = buildGlow(CAN.c, Math.round(10 * DPR));
    DROPSPR = buildDrop(Math.round(48 * DPR));
    HAND = buildHand(Math.round(cam.unit * 0.24 * DPR));
    // 台の上の松葉（ころがっているもの）
    P.ground = [];
    const gr = U.rng(77);
    const spots = [[-1.12, 0.5, 0.3], [-0.85, -0.75, 2.6], [0.95, -0.45, 0.15], [1.15, 0.72, 2.9]];
    for (const sp of spots) {
      P.ground.push({ x: sp[0] + (gr() - 0.5) * 0.2, z: sp[1], a: sp[2] + (gr() - 0.5) * 0.4, len: 0.55 + gr() * 0.25, jig: 0, col: gr() });
    }
    P.drops = [];
    CV.hqDone = false;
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

  // ------------------------------------------------------------------ 進行
  function setPhase(p) {
    S.phase = p;
    S.pt = 0;
  }

  function startSunrise() {
    if (S.phase !== 'wet') return;
    setPhase('sunrise');
    A.sunrise();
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
    if (S.phase === 'dry' || S.phase === 'sunrise') S.D = Math.min(1, S.D + (auto ? 0.045 : 0.06) * str);
    if (S.phase === 'open') S.openT += 0.5 * str;
  }

  function windEnv(tau) {
    if (tau < 0) return 0;
    if (tau < 0.3) return tau / 0.3;
    return Math.exp(-(tau - 0.3) / 0.9);
  }

  function update(dt) {
    S.t += dt;
    S.pt += dt;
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

    switch (S.phase) {
      case 'wet':
        S.sun = Math.max(0, S.sun - dt * 0.5);
        S.cloud = Math.min(1, S.cloud + dt * 0.5);
        if (S.pt > AUTO_SUN && S.cycle === 0) startSunrise();
        else if (S.pt > AUTO_SUN + 2.5) startSunrise();
        break;
      case 'sunrise': {
        const k = U.clamp(S.pt / SUNRISE, 0, 1);
        S.sun = U.easeInOut(k);
        S.cloud = 1 - U.easeInOut(Math.min(1, k * 1.2));
        S.D = Math.min(1, S.D + dt * 0.02 * S.sun);
        if (k >= 1) setPhase('dry');
        break;
      }
      case 'dry': {
        S.sun = 1;
        S.cloud = 0;
        S.D = Math.min(1, S.D + dt * 0.042);
        if (S.idle > AUTO_GUST && S.t - S.lastGust > AUTO_GUST) gust(S.t % 2 < 1 ? 1 : -1, 0.55, true);
        // 乾ききる前から、下の鱗片がほんの少しずつ動き出す
        const pre = U.smooth(0.72, 1, S.D) * 0.08;
        for (let i = 0; i < N; i++) S.open[i] = Math.max(S.open[i], pre * U.smooth(0.6, 0, model.sc[i].s));
        if (S.D >= 1) {
          setPhase('open');
          S.openT = 0;
        }
        break;
      }
      case 'open': {
        S.openT += dt * (1 + 0.5 * Math.min(1, S.windAbs));
        let done = true, moving = 0;
        for (let i = 0; i < N; i++) {
          const o = U.clamp((S.openT - S.delay[i]) / S.dur[i], 0, 1);
          if (o > S.open[i]) {
            if (o < 1) moving++;
            S.open[i] = o;
          }
          if (S.open[i] < 1) done = false;
          if (S.open[i] > 0.72 && !S.checked[i]) {
            S.checked[i] = 1;
            maybeReleaseSeed(i, false);
          }
        }
        // パチパチ
        S.crackT -= dt;
        if (moving > 0 && S.crackT <= 0) {
          A.crackle(0.5 + Math.min(1, moving / 20) * 0.5);
          S.crackT = 0.05 + rnd() * (0.5 - Math.min(0.35, moving * 0.02));
        }
        if (S.idle > AUTO_GUST + 1 && S.t - S.lastGust > AUTO_GUST + 1.5) gust(S.t % 2 < 1 ? 1 : -1, 0.45, true);
        if (done) {
          setPhase('after');
          if (!S.chimed) {
            A.chime();
            S.chimed = true;
          }
        }
        break;
      }
      case 'after':
        S.gold = Math.min(1, S.gold + dt / 30);
        S.can = Math.min(1, S.can + (S.pt > 7 ? dt / 1.2 : 0));
        if (S.idle > 8 && S.t - S.lastGust > 7) gust(rnd() < 0.5 ? 1 : -1, 0.35, true);
        break;
      case 'water': {
        // じょうろが傾いて水をかける
        const t = S.pt;
        S.canPose = t < 0.7 ? U.easeInOut(t / 0.7) : t < 3.0 ? 1 : t < 3.7 ? 1 - U.easeInOut((t - 3.0) / 0.7) : 0;
        if (t > 0.6 && t < 3.0) {
          spawnWater(dt);
          S.wetC = Math.min(1, S.wetC + dt * 0.5);
          S.plankWet = Math.min(1, S.plankWet + dt * 0.5);
        }
        if (t > 3.7) S.can = Math.max(0, S.can - dt / 0.8);
        if (t > 2.2) {
          S.sun = Math.max(0, S.sun - dt / 3);
          S.cloud = Math.min(1, S.cloud + dt / 3);
        }
        if (t > 4.6) {
          setPhase('close');
        }
        break;
      }
      case 'close': {
        S.sun = Math.max(0, S.sun - dt / 3);
        S.cloud = Math.min(1, S.cloud + dt / 3);
        S.wetC = 1;
        S.plankWet = 1;
        let all = true;
        for (let i = 0; i < N; i++) {
          if (S.pt > S.cdelay[i]) S.open[i] = Math.max(0, S.open[i] - dt / 4.5);
          if (S.open[i] > 0) all = false;
        }
        for (const sd of P.seeds) if (sd.state === 'ground') sd.fade = Math.max(sd.fade || 0, 0.0001);
        if (all && S.sun <= 0) resetCycle();
        break;
      }
    }
    if (S.phase === 'sunrise' || S.phase === 'dry' || S.phase === 'open' || S.phase === 'after') {
      S.wetC = 1 - U.smooth(0, 1, S.D);
      S.plankWet = 1 - U.smooth(0.08, 1, S.D);
    }
    // 小鳥（晴れているとき）
    if (S.sun > 0.6) {
      S.birdT -= dt;
      if (S.birdT <= 0) {
        A.bird();
        S.birdT = 4 + rnd() * 7;
      }
    }
    updateParticles(dt);
  }

  function resetCycle() {
    setPhase('wet');
    S.cycle++;
    S.D = 0;
    S.gold = 0;
    S.openT = 0;
    S.released = 0;
    S.chimed = false;
    S.seeds.fill(3);
    S.checked.fill(0);
    S.open.fill(0);
    P.drops = [];
  }

  function startWater() {
    if (S.phase !== 'after' || S.can < 0.95) return;
    setPhase('water');
    A.pour(2.6);
  }

  // 種：鱗片の目印から放す
  function maybeReleaseSeed(i, force) {
    if (!CV.anch || !CV.meta) return false;
    if (!S.seeds[i]) return false;
    const o = i * 16 + 8;
    const facing = CV.anch[o + 3];
    if (!force) {
      if (S.released >= MAX_FLY_SEEDS) return false;
      if (facing < -0.15) return false;
      if (rnd() > 0.55) return false;
      // 種がつくのは中ほどの鱗片。根元のほうからはほとんど出ない（高い所から舞い落ちるように）
      if (CV.anch[o + 5] < 0.3 && rnd() < 0.85) return false;
    }
    const q = S.seeds[i] & 1 ? 0 : 1;
    S.seeds[i] &= ~(1 << q);
    const wx = CV.anch[o + 4], wy = CV.anch[o + 5], wz = CV.anch[o + 6];
    const r = Math.hypot(wx, wz) || 1;
    const ox = wx / r, oz = wz / r;
    P.seeds.push({
      x: wx + ox * 0.08, y: wy + 0.02, z: wz + oz * 0.08,
      vx: ox * (0.45 + rnd() * 0.35) + (rnd() - 0.5) * 0.2, vy: 0.14 + rnd() * 0.12, vz: oz * (0.35 + rnd() * 0.3) + (rnd() - 0.5) * 0.2,
      spin: rnd() * 6, spinV: 0, spinMax: 13 + rnd() * 6, tilt: -0.25 + (rnd() - 0.5) * 0.3,
      state: 'fly', rot: rnd() * 6, v: rnd() < 0.5 ? 0 : 1, age: 0, fade: 0,
    });
    S.released++;
    A.flutter();
    return true;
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
    if (best >= 0) maybeReleaseSeed(best, true);
  }

  function spawnWater(dt) {
    if (!CAN) return;
    const sp = canPoseXY();
    const n = Math.ceil(dt * 70);
    for (let i = 0; i < n; i++) {
      P.water.push({ x: sp.sx + (rnd() - 0.5) * 8, y: sp.sy + (rnd() - 0.5) * 6, vx: -cam.unit * (0.2 + rnd() * 0.55), vy: cam.unit * (0.15 + rnd() * 0.45), life: 0 });
    }
  }

  // ------------------------------------------------------------------ 粒子
  function updateParticles(dt) {
    const u = cam.unit;
    // 松ぼっくりの水滴（anchors から作る）
    if ((S.phase === 'wet' || S.phase === 'sunrise') && P.drops.length === 0 && CV.anch && S.D < 0.05 && !S.dropsMade) makeDrops();
    if (S.phase === 'dry' && P.drops.length === 0) S.dropsMade = false;
    for (let i = P.drops.length - 1; i >= 0; i--) {
      const d = P.drops[i];
      d.k = 1 - U.smooth(d.th - 0.18, d.th, S.D);
      if (d.k <= 0.01) P.drops.splice(i, 1);
    }
    // したたり
    if (S.wetC > 0.7 && (S.phase === 'wet' || S.phase === 'sunrise' || S.phase === 'close' || S.phase === 'water')) {
      S.dripT -= dt;
      if (S.dripT <= 0 && CV.anch) {
        S.dripT = 0.9 + rnd() * 1.2;
        spawnDrip();
      }
    }
    for (let i = P.drips.length - 1; i >= 0; i--) {
      const d = P.drips[i];
      d.vy += 2200 * dt * (u / 380);
      d.y += d.vy * dt;
      if (d.y >= d.gy) {
        P.ripples.push({ x: d.x, y: d.gy, r: 2, life: 0 });
        A.drip(0.8);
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
    for (let i = P.seeds.length - 1; i >= 0; i--) {
      const s = P.seeds[i];
      s.age += dt;
      if (s.state === 'fly') {
        s.spinV = Math.min(s.spinMax, s.spinV + dt * 30);
        s.spin += s.spinV * dt;
        const term = -0.42 * (0.5 + 0.5 * Math.min(1, s.spinV / s.spinMax));
        s.vy += (term - s.vy) * dt * 2.4 - (s.age < 0.25 ? 1.0 * dt : 0);
        s.vx += (S.windX * 0.9 - s.vx) * dt * 0.55;
        s.vz += (0 - s.vz) * dt * 0.5;
        s.x += (s.vx + Math.cos(s.spin * 0.25) * 0.06) * dt;
        s.z += (s.vz + Math.sin(s.spin * 0.25) * 0.06) * dt;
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
          // じょうろが置かれる場所には落とさない（種がかくれてしまうので）
          for (let k = 0; k < 6 && inCanZone(s.x, s.z); k++) {
            const ang = Math.atan2(s.z, s.x) + (s.z > 0 ? 0.45 : -0.45);
            const rr = Math.max(0.55, Math.hypot(s.x, s.z) * 0.85);
            s.x = Math.cos(ang) * rr;
            s.z = Math.sin(ang) * rr;
          }
          s.state = 'ground';
          s.rot = Math.atan2(s.vz, s.vx) + (rnd() - 0.5) * 1.2;
          s.vx *= 0.3;
          s.vz *= 0.3;
          s.hop = 0;
          A.tick();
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
      if (s.fade > 1.5 || p[0] < -80 || p[0] > W + 80 || s.z < -2.4 || s.z > 3) P.seeds.splice(i, 1);
    }
    // 地面の種が多すぎたら古いものから消す
    let gcount = 0;
    for (let i = P.seeds.length - 1; i >= 0; i--) {
      if (P.seeds[i].state === 'ground') {
        gcount++;
        if (gcount > 28 && !P.seeds[i].fade) P.seeds[i].fade = 0.001;
      }
    }
    for (let i = P.water.length - 1; i >= 0; i--) {
      const w = P.water[i];
      w.life += dt;
      w.vy += 1900 * dt * (u / 380);
      w.x += w.vx * dt;
      w.y += w.vy * dt;
      if (w.y > cam.baseY + u * 0.05 || w.life > 1.5) {
        if (rnd() < 0.15) P.ripples.push({ x: w.x, y: Math.min(w.y, cam.baseY + u * 0.08), r: 2, life: 0.3 });
        P.water.splice(i, 1);
      }
    }
    for (let i = P.taps.length - 1; i >= 0; i--) {
      P.taps[i].life += dt;
      if (P.taps[i].life > 0.7) P.taps.splice(i, 1);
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
    const wx = (a[0] - cam.baseX) / cam.unit;
    const gp = cam.project(wx * 0.9, 0, 0.25);
    P.drips.push({ x: a[0], y: a[1] + cam.unit * 0.02, vy: 0, gy: Math.max(a[1] + cam.unit * 0.05, gp[1]), r: cam.unit * 0.008 });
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
    // 背景：A=くもり+ぬれ, B=晴れ+ぬれ, C=晴れ+かわき
    const s = S.sun;
    // 背景：端末解像度で用意した数枚を混ぜた結果をとっておき、毎フレームは等倍で1回貼るだけ
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(bgComposite(), 0, 0);
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    drawGround(g);
    // 奥の種
    drawSeeds(g, true);
    drawCone(g);
    drawSeeds(g, false);
    drawWaterBits(g);
    drawCan(g);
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
    // 水たまり
    const pw = S.plankWet * (S.phase === 'water' || S.phase === 'close' ? 1 : U.smooth(0, 0.35, 1 - S.D));
    if (pw > 0.01) {
      const rx = u * (0.36 + 0.12 * pw), ry = rx * sinE * 1.05;
      g.save();
      g.translate(bx + u * 0.02, by + u * 0.02);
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
      rr.addColorStop(0, `rgba(220,228,235,${0.14 * pw})`);
      rr.addColorStop(1, 'rgba(220,228,235,0)');
      g.fillStyle = rr;
      g.beginPath();
      g.arc(0, -rx * 0.35, rx * 0.7, 0, Math.PI * 2);
      g.fill();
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
    // 台に落ちる影（太陽）
    if (CV.smInfo && S.sun > 0.02) {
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
      g.globalAlpha = 0.5 * S.sun;
      g.drawImage(CV.maskS, 0, 0);
      g.restore();
      g.globalAlpha = 1;
    }
    // 接地のかげ
    let om = 0;
    for (let i = 0; i < 20; i++) om += S.open[i];
    om /= 20;
    const cr = u * (0.16 + 0.22 * om);
    g.save();
    g.translate(bx, by + u * 0.005);
    g.scale(1, sinE * 1.1);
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

  function drawCone(g) {
    if (!CV.has || !CV.meta) return;
    const m = CV.meta;
    g.save();
    // 根元を支点にゆれる
    g.translate(cam.baseX, cam.baseY);
    g.rotate(S.wob);
    g.translate(-cam.baseX, -cam.baseY);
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
    g.restore();
  }

  function drawSeeds(g, back) {
    if (!P.seeds.length) return;
    const sinE = Math.sin(cam.elev);
    for (const s of P.seeds) {
      const behind = s.z < -0.12;
      if (behind !== back) continue;
      const p = cam.project(s.x, s.y + (s.hop || 0), s.z);
      const spr = SEEDSPR[s.v];
      const Lpx = (0.3 * cam.F) / p[2];
      const k = Lpx / (spr.L / DPR);
      const alpha = s.fade ? Math.max(0, 1 - s.fade / 1.5) : 1;
      if (alpha <= 0) continue;
      g.save();
      g.globalAlpha = alpha;
      if (s.state === 'fly') {
        // 落ちる影
        const gp = cam.project(s.x, 0, s.z);
        const hgt = s.y;
        if (S.sun > 0.1 || hgt < 0.4) {
          g.fillStyle = `rgba(20,14,8,${0.14 * Math.max(0, 1 - hgt * 1.5)})`;
          g.beginPath();
          g.ellipse(gp[0], gp[1], Lpx * 0.3, Lpx * 0.3 * sinE, 0, 0, Math.PI * 2);
          g.fill();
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
      g.strokeStyle = 'rgba(225,238,248,0.55)';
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

  function inCanZone(x, z) {
    if (!CAN) return false;
    const r = canRestXY();
    const p = cam.project(x, 0, z);
    const cw = CAN.w / DPR, ch = CAN.h / DPR;
    return p[0] > r.x - cw * 0.62 && p[0] < r.x + cw * 0.6 && p[1] > r.y - ch * 0.75 && p[1] < r.y + ch * 0.12;
  }
  function canRestXY() {
    // 縦長の画面では右に余白がないので、手前（画面の下側）の空いている所に置く
    const p = H > W * 1.1 ? cam.project(0.78, 0, 1.22) : cam.project(1.35, 0, 0.55);
    return { x: Math.min(W - CAN.w / DPR * 0.55, p[0]), y: Math.min(H - 12, p[1]) };
  }
  function canPoseXY() {
    const r = canRestXY();
    const k = S.canPose;
    const up = cam.project(0.42, 1.36, 0.1);
    const bx = U.lerp(r.x, up[0] + CAN.w / DPR * 0.3, k);
    const by = U.lerp(r.y, up[1] + CAN.h / DPR * 0.5, k);
    const rot = -0.75 * k;
    // はす口の位置（じょうろは左右反転して、はす口を松ぼっくりへ向けて描く）
    const sx0 = -(CAN.spout[0] - CAN.base[0]) / DPR, sy0 = (CAN.spout[1] - CAN.base[1]) / DPR;
    const sx = bx + sx0 * Math.cos(rot) - sy0 * Math.sin(rot);
    const sy = by + sx0 * Math.sin(rot) + sy0 * Math.cos(rot);
    return { bx, by, rot, sx, sy };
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
    if (S.canPose < 0.3) {
      g.fillStyle = 'rgba(16,10,6,0.3)';
      g.beginPath();
      g.ellipse(p.bx + slide, p.by, CAN.w / DPR * 0.3, CAN.w / DPR * 0.06, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.translate(p.bx + slide, p.by);
    g.rotate(p.rot);
    g.scale(-1, 1);
    if (S.phase === 'after' && S.can >= 1 && CAN.glow) {
      const pulse = 0.5 + 0.5 * Math.sin(S.t * 3);
      const gp = CAN.glow.pad;
      g.globalAlpha = 0.45 + 0.45 * pulse;
      g.drawImage(CAN.glow.c, -(CAN.base[0] + gp) / DPR, -(CAN.base[1] + gp) / DPR, CAN.glow.c.width / DPR, CAN.glow.c.height / DPR);
      g.globalAlpha = 1;
    }
    g.drawImage(CAN.c, -CAN.base[0] / DPR, -CAN.base[1] / DPR, CAN.w / DPR, CAN.h / DPR);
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

  function hintTarget() {
    const u = cam.unit;
    switch (S.phase) {
      case 'wet':
        return S.idle > HINT_DELAY ? { kind: 'tap', x: W * 0.2, y: H * 0.13 } : null;
      case 'dry':
      case 'open':
        if (S.idle <= HINT_DELAY) return null;
        {
          // 手が画面の外に出ないように：左はしから少し内側、松ぼっくりの手前で止める
          const x0 = Math.max(W * 0.07 + 10, cam.baseX - u * 1.35);
          const len = Math.max(u * 0.22, Math.min(u * 0.55, cam.baseX - u * 0.62 - x0));
          return { kind: 'swipe', x: x0, y: cam.baseY - u * 0.5, len };
        }
      case 'after':
        if (S.can >= 1 && S.idle > 4) {
          const p = canPoseXY();
          return { kind: 'tap', x: p.bx, y: p.by - CAN.h / DPR * 0.4 };
        }
        return S.idle > 3 ? { kind: 'tap', x: cam.baseX + u * 0.05, y: cam.baseY - u * 0.5 } : null;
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
    g.fillRect(8, 8, 330, 92);
    g.fillStyle = '#fff';
    g.font = '12px monospace';
    const st = CV.lastStats || {};
    g.fillText(`phase ${S.phase} pt ${S.pt.toFixed(1)} t ${S.t.toFixed(1)} D ${S.D.toFixed(2)} sun ${S.sun.toFixed(2)}`, 14, 24);
    g.fillText(`cone ${CV.worker ? 'worker' : 'main'} rs ${CV.rs} frames ${CV.frames} ms ${CV.ms.toFixed(1)}`, 14, 40);
    g.fillText(`geo ${(st.geo || 0).toFixed(1)} vis ${(st.vis || 0).toFixed(1)} sm ${(st.sm || 0).toFixed(1)} shade ${(st.shade || 0).toFixed(1)}`, 14, 56);
    g.fillText(`fps ${fps.toFixed(0)} js ${jsMs.toFixed(1)}ms seeds ${P.seeds.length} drops ${P.drops.length}`, 14, 72);
    g.fillText(`bg ${BG ? BG.ms.toFixed(0) : 0}ms wind ${S.windX.toFixed(2)}`, 14, 88);
  }

  // ------------------------------------------------------------------ 入力
  let down = null;
  function onDown(e) {
    e.preventDefault();
    A.unlock();
    const x = e.clientX, y = e.clientY;
    down = { x, y, t: performance.now(), lx: x, lt: performance.now() };
    S.idle = 0;
    P.taps.push({ x, y, life: 0 });
    handleTap(x, y);
  }
  function onMove(e) {
    if (!down) return;
    const now = performance.now();
    const x = e.clientX;
    const dtm = (now - down.lt) / 1000;
    if (dtm > 0.016) {
      const vx = (x - down.lx) / dtm;
      if (Math.abs(vx) > W * 0.6 && S.t - S.lastSwipe > 0.35 && (S.phase === 'dry' || S.phase === 'open' || S.phase === 'sunrise' || S.phase === 'after')) {
        S.lastSwipe = S.t;
        gust(Math.sign(vx), Math.min(1, 0.4 + Math.abs(vx) / (W * 2.5)));
      }
      down.lx = x;
      down.lt = now;
    }
    S.idle = 0;
  }
  function onUp() {
    down = null;
  }

  function handleTap(x, y) {
    const u = cam.unit;
    const dirToCone = x < cam.baseX ? 1 : -1;
    switch (S.phase) {
      case 'wet':
        startSunrise();
        break;
      case 'sunrise':
      case 'dry':
      case 'open':
        if (S.t - S.lastGust > 0.25) gust(dirToCone, 0.8);
        break;
      case 'after': {
        if (S.can >= 1) {
          const p = canPoseXY();
          if (Math.hypot(x - p.bx, y - (p.by - CAN.h / DPR * 0.35)) < CAN.w / DPR * 0.6) {
            startWater();
            return;
          }
        }
        // 地面の種
        let best = null, bd = u * 0.12;
        for (const s of P.seeds) {
          if (s.state !== 'ground') continue;
          const p = cam.project(s.x, 0, s.z);
          const d = Math.hypot(p[0] - x, p[1] - y);
          if (d < bd) {
            bd = d;
            best = s;
          }
        }
        if (best) {
          best.state = 'fly';
          best.y = 0.02;
          best.vy = 0.9;
          best.vx = (rnd() - 0.5) * 0.3;
          best.vz = (rnd() - 0.5) * 0.2;
          best.spinV = 6;
          best.age = 0.3;
          A.flutter();
          return;
        }
        const cx = cam.baseX, cy = cam.baseY - u * 0.5;
        if (Math.abs(x - cx) < u * 0.55 && Math.abs(y - cy) < u * 0.6) {
          S.wobV += (x < cx ? 1 : -1) * 0.5;
          A.tap();
          releaseFromTap();
        } else if (S.t - S.lastGust > 0.3) gust(dirToCone, 0.55);
        break;
      }
    }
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
    S, P, CV, cam,
    get fps() {
      return fps;
    },
    get jsMs() {
      return jsMs;
    },
    tap: (x, y) => {
      S.idle = 0;
      handleTap(x, y);
    },
    swipe: (dir) => gust(dir, 0.9),
    canXY: () => {
      if (!CAN) return null;
      const p = canPoseXY();
      return [p.bx, p.by - (CAN.h / DPR) * 0.35];
    },
    seedXY: () => {
      const s = P.seeds.find((q) => q.state === 'ground');
      return s ? cam.project(s.x, 0, s.z).slice(0, 2) : null;
    },
    step: (sec, dt) => {
      const d = dt || 1 / 60;
      for (let t = 0; t < sec; t += d) update(d);
    },
    setPhase,
  };
})();
