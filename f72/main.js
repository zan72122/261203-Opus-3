/* f72 化石発掘 — 本体
 * 開始: 茶色い岩の壁 / 中盤: タップで少しずつ削る / 転機: 亀裂が走り岩板が落ちてアンモナイトが現れる
 * 余韻: 残りが崩れて化石全体が現れ、光を受ける
 * 描画は素の Canvas 2D のみ。
 */
'use strict';
(function () {
  const TAU = Math.PI * 2;
  const PIX_BUDGET = 2.6e6;       // 描画バッファの画素数上限（iPad で重くならないように）
  const TURN_REVEAL = 0.3;        // 化石の何割が見えたら転機にするか
  const TURN_MIN_DIG = 12;        // 最初のタップから最低何秒は「少しずつ削る」時間にするか
  const TURN_AFTER_FIRST_TAP = 32; // 最初のタップから何秒で必ず転機にするか
  const TURN_HARD_LIMIT = 46;     // 開始から何秒で必ず転機にするか（60秒以内を保証）
  const HINT_DUR = 3.2;           // 「ここを叩いて」の波紋1回の長さ（秒）

  const cv = document.getElementById('c');
  const ctx = cv.getContext('2d', { alpha: false });
  const qs = new URLSearchParams(location.search);

  // ---------- 小物 ----------
  function mk(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, w | 0); c.height = Math.max(1, h | 0); return c; }
  function rngOf(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function sm(e0, e1, x) { let t = (x - e0) / (e1 - e0); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function ease(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  let R = Math.random;

  // ================= 音（WebAudio で合成） =================
  const AU = {
    c: null, out: null, noise: null, ok: false,
    init() {
      if (this.c) { if (this.c.state === 'suspended') this.c.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        const c = this.c = new AC();
        const comp = c.createDynamicsCompressor();
        comp.threshold.value = -16; comp.ratio.value = 4;
        this.out = c.createGain(); this.out.gain.value = 0.75;
        this.out.connect(comp); comp.connect(c.destination);
        const len = c.sampleRate * 1;
        const b = c.createBuffer(1, len, c.sampleRate), d = b.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this.noise = b;
        this.ok = true;
      } catch (e) { this.ok = false; }
    },
    env(g, t, a, peak, dec) {
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + a);
      g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
    },
    pan(node, p) {
      if (this.c.createStereoPanner && p) { const s = this.c.createStereoPanner(); s.pan.value = clamp(+p || 0, -1, 1); node.connect(s); return s; }
      return node;
    },
    burst(t, f, q, peak, dec, p, type) {
      const c = this.c, s = c.createBufferSource(); s.buffer = this.noise;
      const bf = c.createBiquadFilter(); bf.type = type || 'bandpass'; bf.frequency.value = f; bf.Q.value = q;
      const g = c.createGain(); this.env(g, t, 0.002, peak, dec);
      s.connect(bf); bf.connect(g); this.pan(g, p).connect(this.out);
      s.start(t, Math.random() * 0.6, dec + 0.05);
    },
    tone(t, f, f2, peak, dec, p, type) {
      const c = this.c, o = c.createOscillator(); o.type = type || 'sine';
      o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dec);
      const g = c.createGain(); this.env(g, t, 0.003, peak, dec);
      o.connect(g); this.pan(g, p).connect(this.out);
      o.start(t); o.stop(t + dec + 0.1);
    },
    // 岩を叩く「コツッ」＋こぼれる小石
    chip(p, power) {
      if (!this.ok) return;
      const t = this.c.currentTime + 0.005;
      this.burst(t, 2200 + Math.random() * 1500, 1.1, 0.55 * power, 0.07, p);
      this.burst(t, 600 + Math.random() * 300, 1.4, 0.35 * power, 0.09, p);
      this.tone(t, 820 + Math.random() * 420, 380, 0.16 * power, 0.07, p, 'triangle');
      this.tone(t, 150, 90, 0.22 * power, 0.08, p);
      const n = 4 + (Math.random() * 4 | 0);
      for (let i = 0; i < n; i++) {
        const tt = t + 0.12 + Math.random() * 0.55 + i * 0.03;
        this.burst(tt, 2500 + Math.random() * 2500, 2.5, (0.06 + Math.random() * 0.08) * power * (1 - i / n * 0.6), 0.025, p + (Math.random() - 0.5) * 0.3);
      }
    },
    // 化石に当たった澄んだ音
    tink(p) {
      if (!this.ok) return;
      const t = this.c.currentTime + 0.005;
      this.tone(t, 1900 + Math.random() * 300, 0, 0.06, 0.25, p);
      this.burst(t, 3500, 2, 0.12, 0.04, p);
    },
    crack(dur) {
      if (!this.ok) return;
      const t = this.c.currentTime + 0.01;
      for (let i = 0; i < 26; i++) {
        const k = i / 26, tt = t + dur * Math.pow(k, 0.7) + Math.random() * 0.03;
        this.burst(tt, 900 + Math.random() * 2600, 1.6, 0.12 + 0.28 * k, 0.03 + Math.random() * 0.03, (Math.random() - 0.5) * 1.2);
      }
      this.burst(t, 140, 0.8, 0.5, dur + 0.5, 0, 'lowpass');
      this.tone(t, 55, 40, 0.3, dur + 0.4);
    },
    thud(p, big) {
      if (!this.ok) return;
      const t = this.c.currentTime + 0.01;
      this.tone(t, big ? 70 : 95, 45, big ? 0.55 : 0.3, 0.35, p);
      this.burst(t, 380, 0.9, big ? 0.45 : 0.25, 0.25, p, 'lowpass');
      const n = 6;
      for (let i = 0; i < n; i++) this.burst(t + 0.35 + Math.random() * 0.5, 1500 + Math.random() * 2500, 2.2, 0.05 + Math.random() * 0.06, 0.03, p + (Math.random() - 0.5) * 0.5);
    },
    chime(delay, notes, vol) {
      if (!this.ok) return;
      const t = this.c.currentTime + (delay || 0);
      notes.forEach((f, i) => {
        const tt = t + i * 0.16;
        this.tone(tt, f, 0, vol, 2.6, (i / (notes.length - 1 || 1) - 0.5) * 0.8);
        this.tone(tt, f * 2.0, 0, vol * 0.25, 1.6, 0);
        this.tone(tt, f * 3.01, 0, vol * 0.08, 0.9, 0);
      });
    }
  };
  const NOTES = [659.25, 783.99, 880, 987.77, 1174.66, 1318.51, 1567.98];

  // ================= ワールド・状態 =================
  let Wd = null;            // { w, h, S, U, minD, cx, cy, R, seed, F }
  let view = { k: 1, ox: 0, oy: 0, S: 1, cw: 0, ch: 0 };
  let baseCv, c1Cv, c2Cv, sceneCv, sctx, c1x, c2x, tmpCv, tctx;
  let fx = null;            // 余韻用：化石まわりの別ライティング画像
  let colMap = null;        // 破片の色を拾うための縮小色マップ
  let grid = null;
  let glints = [];
  let state = 'loading', tState = 0, tAll = 0;
  let digStart = 0, firstTap = -1, lastTap = -1, lastTapPos = null, tapCount = 0, tapsAfterTurn = 0;
  let parts = [], slabs = [], cracks = null, hint = null, shake = 0;
  let dirty = null;
  let finale = null;
  let introA = 1;
  let restartBtn = { a: 0, x: 0, y: 0, r: 0 };
  let genMs = 0, timeScale = +(qs.get('speed') || 1);
  const stats = { frames: [], drawMs: [], turnAt: -1, finaleAt: -1, genMs: 0, jobMs: {} };
  let sprites = null;

  // ---------- 画面サイズ ----------
  function measure() {
    const dpr = window.devicePixelRatio || 1;
    const cw = Math.max(320, window.innerWidth), ch = Math.max(240, window.innerHeight);
    let S = Math.min(dpr, 2);
    if (cw * ch * S * S > PIX_BUDGET) S = Math.sqrt(PIX_BUDGET / (cw * ch));
    return { cw, ch, S };
  }
  function layoutView() {
    const m = measure();
    const S = Wd ? Wd.S : m.S;
    view.S = S; view.cw = m.cw; view.ch = m.ch;
    cv.width = Math.round(m.cw * S); cv.height = Math.round(m.ch * S);
    cv.style.width = m.cw + 'px'; cv.style.height = m.ch + 'px';
    if (Wd) {
      const k = Math.max(cv.width / Wd.w, cv.height / Wd.h);
      view.k = k; view.ox = (cv.width - Wd.w * k) / 2; view.oy = (cv.height - Wd.h * k) / 2;
    }
  }
  window.addEventListener('resize', () => { layoutView(); forceDraw = true; });

  // ================= 生成 =================
  let workerOK = true;
  function job(type, P) {
    return new Promise(resolve => {
      const sync = () => setTimeout(() => { const t0 = performance.now(); const r = F72GEN.run(type, P); r.ms = performance.now() - t0; resolve(r); }, 0);
      if (!workerOK) return sync();
      let wk;
      try { wk = new Worker('gen.js'); } catch (e) { workerOK = false; return sync(); }
      let done = false;
      wk.onmessage = e => { done = true; resolve(e.data.res); wk.terminate(); };
      wk.onerror = ev => { if (ev.preventDefault) ev.preventDefault(); wk.terminate(); if (!done) { workerOK = false; sync(); } };
      wk.postMessage({ type, P });
    });
  }

  function toCanvas(rgba, w, h) {
    const c = mk(w, h);
    c.getContext('2d').putImageData(new ImageData(rgba, w, h), 0, 0);
    return c;
  }

  function freeCanvases() {
    [baseCv, c1Cv, c2Cv, sceneCv, tmpCv].forEach(c => { if (c) { c.width = 1; c.height = 1; } });
    if (fx) [fx.litB, fx.specA, fx.specB, fx.tmp].forEach(c => { if (c) { c.width = 1; c.height = 1; } });
    baseCv = c1Cv = c2Cv = sceneCv = tmpCv = null; fx = null;
  }

  function startGame(seed) {
    state = 'loading'; tState = 0;
    freeCanvases();
    parts = []; slabs = []; cracks = null; finale = null; hint = null; sprites = null;
    firstTap = -1; lastTap = -1; tapCount = 0; tapsAfterTurn = 0; introA = 1; restartBtn.a = 0; baked = false;
    stats.turnAt = -1; stats.finaleAt = -1;
    const m = measure();
    const w = Math.round(m.cw * m.S), h = Math.round(m.ch * m.S);
    const minD = Math.min(w, h);
    R = rngOf(seed * 77 + 1);
    // 化石は画面中央付近。少しだけずらすと自然に見える
    const cx = w * 0.5 + (R() - 0.5) * minD * 0.05, cy = h * 0.5 + (R() - 0.5) * minD * 0.04;
    Wd = { w, h, S: m.S, U: minD / 1000, minD, cx, cy, R: minD * (0.355 + R() * 0.02), seed };
    Wd.F = F72GEN.fossilParams({ seed });
    Wd.OT = F72GEN.outline(Wd.F, Wd.R, 360);
    layoutView();
    const P = { w, h, U: Wd.U, seed, cx, cy, R: Wd.R };
    const t0 = performance.now();
    // 岩壁2層と母岩を、それぞれ上下2つに分けて並列に生成する（計6本）
    const half = Math.round(h / 2);
    const spec = [];
    for (const type of ['cover1', 'cover2', 'base']) for (const r of [[0, half], [half, h]]) {
      const Q = Object.assign({ y0: r[0], y1: r[1] }, P);
      if (type !== 'base') Q.layer = type === 'cover1' ? 1 : 2;
      spec.push({ type, Q });
    }
    const myGen = genId = (genId || 0) + 1;
    Promise.all(spec.map(sp => job(sp.type === 'base' ? 'base' : 'cover', sp.Q))).then(res => {
      if (myGen !== genId) return;
      genMs = performance.now() - t0;
      stats.genMs = Math.round(genMs);
      stats.jobMs = { cover1: res.slice(0, 2).map(r => Math.round(r.ms)), cover2: res.slice(2, 4).map(r => Math.round(r.ms)), base: res.slice(4, 6).map(r => Math.round(r.ms)), worker: workerOK };
      build(res);
    });
  }
  let genId = 0, loadingPainted = false;

  function putRows(c, rgba, w, y) {
    const rows = rgba.length / (w * 4);
    if (rows > 0) c.getContext('2d').putImageData(new ImageData(rgba, w, rows), 0, y);
  }
  function build(res) {
    const w = Wd.w, h = Wd.h;
    colMap = { s: 8, w: Math.ceil(w / 8), h: Math.ceil(h / 8) };
    colMap.c1 = new Uint8Array(colMap.w * colMap.h * 3); colMap.c2 = new Uint8Array(colMap.w * colMap.h * 3);
    c1Cv = mk(w, h); c2Cv = mk(w, h); baseCv = mk(w, h);
    for (let i = 0; i < 2; i++) {
      putRows(c1Cv, res[i].rgba, w, res[i].y0); shrinkInto(colMap.c1, res[i].rgba, w, res[i].y0);
      putRows(c2Cv, res[2 + i].rgba, w, res[2 + i].y0); shrinkInto(colMap.c2, res[2 + i].rgba, w, res[2 + i].y0);
      putRows(baseCv, res[4 + i].rgba, w, res[4 + i].y0);
    }
    c1x = c1Cv.getContext('2d'); c2x = c2Cv.getContext('2d');
    const f = res[4].fx;
    fx = { x: f.x, y: f.y, w: f.w, h: f.h, litB: mk(f.w, f.h), specA: mk(f.w, f.h), specB: mk(f.w, f.h), tmp: mk(f.w, f.h) };
    glints = [];
    for (const r of [res[4], res[5]]) {
      const p = r.fx;
      putRows(fx.litB, p.litB, p.w, p.fy0); putRows(fx.specA, p.specA, p.w, p.fy0); putRows(fx.specB, p.specB, p.w, p.fy0);
      glints = glints.concat(pickGlints(p));
    }
    glints.sort((a, b) => b.v - a.v);
    glints = glints.filter((p, i) => glints.slice(0, i).every(q => Math.hypot(q.x - p.x, q.y - p.y) > Wd.R * 0.12)).slice(0, 36);
    sceneCv = mk(w, h); sctx = sceneCv.getContext('2d');
    tmpCv = mk(256, 256); tctx = tmpCv.getContext('2d');
    sctx.drawImage(baseCv, 0, 0);
    composeCover(sctx, 0, 0, w, h, true);
    buildGrid();
    buildVignette();
    state = 'intro'; tState = 0; digStart = tAll; forceDraw = true;
  }

  function colAt(map, x, y) {
    const sx = clamp((x / colMap.s) | 0, 0, colMap.w - 1), sy = clamp((y / colMap.s) | 0, 0, colMap.h - 1), j = (sy * colMap.w + sx) * 3;
    return [map[j], map[j + 1], map[j + 2]];
  }
  function shrinkInto(map, rgba, w, y0) {
    const s = colMap.s, rows = rgba.length / (w * 4);
    for (let y = 0; y < colMap.h; y++) {
      const sy = y * s + (s >> 1) - y0;
      if (sy < 0 || sy >= rows) continue;
      for (let x = 0; x < colMap.w; x++) {
        const sx = Math.min(w - 1, x * s + (s >> 1)), i = (sy * w + sx) * 4, j = (y * colMap.w + x) * 3;
        map[j] = rgba[i]; map[j + 1] = rgba[i + 1]; map[j + 2] = rgba[i + 2];
      }
    }
  }
  function pickGlints(f) {
    const out = [], a = f.specA, st = Math.max(3, Math.round(6 * Wd.U));
    for (let y = st; y < f.fh - st; y += st) for (let x = st; x < f.w - st; x += st) {
      const v = a[(y * f.w + x) * 4 + 3];
      if (v > 110) out.push({ x: f.x + x, y: f.y + f.fy0 + y, v });
    }
    out.sort((p, q) => q.v - p.v);
    return out.slice(0, 400);
  }

  // ================= 合成（ベース＋岩2層、影とふち） =================
  function blit(c, img, sx, sy, sw, sh, dx, dy) {
    if (sx < 0) { dx -= sx; sw += sx; sx = 0; }
    if (sy < 0) { dy -= sy; sh += sy; sy = 0; }
    if (sx + sw > img.width) sw = img.width - sx;
    if (sy + sh > img.height) sh = img.height - sy;
    if (sw > 0 && sh > 0) c.drawImage(img, sx, sy, sw, sh, dx, dy, sw, sh);
  }
  function ensureTmp(w, h) {
    if (tmpCv.width < w || tmpCv.height < h) { tmpCv.width = Math.max(tmpCv.width, w); tmpCv.height = Math.max(tmpCv.height, h); }
  }
  // 層の切り口のふち：光の当たる側は明るく、影側は暗く
  function rim(c, layer, ex, ey, ew, eh, d, color, alpha) {
    ensureTmp(ew, eh);
    const t = tctx;
    t.globalCompositeOperation = 'source-over';
    t.clearRect(0, 0, ew, eh);
    blit(t, layer, ex, ey, ew, eh, 0, 0);
    t.globalCompositeOperation = 'destination-out';
    blit(t, layer, ex + d, ey + d, ew, eh, 0, 0);
    // ワールドの外は「岩がある」とみなす
    t.globalCompositeOperation = 'source-over';
    if (d > 0) {
      const rx = Wd.w - ex - d, by = Wd.h - ey - d;
      if (rx < ew) t.clearRect(Math.max(0, rx), 0, ew, eh);
      if (by < eh) t.clearRect(0, Math.max(0, by), ew, eh);
    } else {
      const lx = -d - ex, ty = -d - ey;
      if (lx > 0) t.clearRect(0, 0, lx, eh);
      if (ty > 0) t.clearRect(0, 0, ew, ty);
    }
    t.globalCompositeOperation = 'source-in';
    t.fillStyle = color; t.fillRect(0, 0, ew, eh);
    t.globalCompositeOperation = 'source-over';
    c.globalAlpha = alpha;
    c.drawImage(tmpCv, 0, 0, ew, eh, ex, ey, ew, eh);
    c.globalAlpha = 1;
  }
  function noShadow(c) { c.shadowColor = 'rgba(0,0,0,0)'; c.shadowBlur = 0; c.shadowOffsetX = 0; c.shadowOffsetY = 0; }
  function composeCover(c, x0, y0, rw, rh, withShadow2) {
    const U = Wd.U, m = Math.ceil(16 * U);
    const ex = Math.max(0, x0 - m), ey = Math.max(0, y0 - m);
    const ew = Math.min(Wd.w, x0 + rw + m) - ex, eh = Math.min(Wd.h, y0 + rh + m) - ey;
    // 内層（割れたばかりの岩）
    if (withShadow2) { c.shadowColor = 'rgba(24,13,6,0.66)'; c.shadowOffsetX = 3 * U; c.shadowOffsetY = 4.5 * U; c.shadowBlur = 6 * U; }
    c.drawImage(c2Cv, ex, ey, ew, eh, ex, ey, ew, eh);
    noShadow(c);
    rim(c, c2Cv, ex, ey, ew, eh, Math.max(1, Math.round(2.4 * U)), 'rgb(34,20,11)', 0.5);
    rim(c, c2Cv, ex, ey, ew, eh, -Math.max(1, Math.round(2 * U)), 'rgb(255,226,182)', 0.32);
    // 表層（風化した岩）
    c.shadowColor = 'rgba(18,9,4,0.72)'; c.shadowOffsetX = 5 * U; c.shadowOffsetY = 7 * U; c.shadowBlur = 9 * U;
    c.drawImage(c1Cv, ex, ey, ew, eh, ex, ey, ew, eh);
    noShadow(c);
    rim(c, c1Cv, ex, ey, ew, eh, Math.max(1, Math.round(3 * U)), 'rgb(28,16,8)', 0.55);
    rim(c, c1Cv, ex, ey, ew, eh, -Math.max(1, Math.round(2.4 * U)), 'rgb(250,214,168)', 0.3);
  }
  // 余韻の最終的な光を scene に焼き込む（以後は毎フレーム重ねなくてよい）
  const BAKE_W = 0.62, BAKE_SPEC = 0.32;
  let baked = false;
  function applyBake(c) {
    c.globalAlpha = BAKE_W; c.drawImage(fx.litB, fx.x, fx.y);
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha = BAKE_SPEC * (1 - BAKE_W); c.drawImage(fx.specA, fx.x, fx.y);
    c.globalAlpha = BAKE_SPEC * BAKE_W; c.drawImage(fx.specB, fx.x, fx.y);
    c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
  }
  function bakeLight() {
    flushScene();
    applyBake(sctx);
    baked = true;
    forceDraw = true;
  }
  function markDirty(x0, y0, x1, y1) {
    if (!dirty) dirty = [x0, y0, x1, y1];
    else { dirty[0] = Math.min(dirty[0], x0); dirty[1] = Math.min(dirty[1], y0); dirty[2] = Math.max(dirty[2], x1); dirty[3] = Math.max(dirty[3], y1); }
  }
  function flushScene() {
    if (!dirty) return;
    const U = Wd.U, m = Math.ceil(14 * U);
    const x0 = Math.max(0, Math.floor(dirty[0] - m)), y0 = Math.max(0, Math.floor(dirty[1] - m));
    const x1 = Math.min(Wd.w, Math.ceil(dirty[2] + m)), y1 = Math.min(Wd.h, Math.ceil(dirty[3] + m));
    dirty = null;
    const rw = x1 - x0, rh = y1 - y0;
    if (rw <= 0 || rh <= 0) return;
    sctx.save();
    sctx.beginPath(); sctx.rect(x0, y0, rw, rh); sctx.clip();
    sctx.globalCompositeOperation = 'source-over'; sctx.globalAlpha = 1;
    sctx.drawImage(baseCv, x0, y0, rw, rh, x0, y0, rw, rh);
    composeCover(sctx, x0, y0, rw, rh, true);
    if (baked) applyBake(sctx);
    sctx.restore();
  }

  // ================= 格子（どこに岩が残っているか） =================
  function buildGrid() {
    const G = Wd.minD / 72, gw = Math.ceil(Wd.w / G), gh = Math.ceil(Wd.h / G);
    const g1 = new Uint8Array(gw * gh).fill(1), g2 = new Uint8Array(gw * gh).fill(1), fos = new Uint8Array(gw * gh);
    let tot = 0;
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      if (insideFossil((x + 0.5) * G, (y + 0.5) * G, 0)) { fos[y * gw + x] = 1; tot++; }
    }
    grid = { G, gw, gh, g1, g2, fos, tot };
  }
  function insideFossil(x, y, margin) {
    const F = Wd.F, dx = (x - Wd.cx) * F.dir, dy = y - Wd.cy, r = Math.hypot(dx, dy);
    if (r > Wd.R + margin) return false;
    const th = Math.atan2(dy, dx) - F.th0;
    const k = Math.floor((F.phiMax - th) / TAU);
    const phi = th + TAU * k;
    const rOut = Wd.R * Math.pow(F.W, (phi - F.phiMax) / TAU);
    return r <= rOut + margin;
  }
  function cellAt(x, y) {
    const gx = clamp((x / grid.G) | 0, 0, grid.gw - 1), gy = clamp((y / grid.G) | 0, 0, grid.gh - 1);
    return gy * grid.gw + gx;
  }
  function markPoly(g, pts) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let i = 0; i < pts.length; i += 2) { x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]); y0 = Math.min(y0, pts[i + 1]); y1 = Math.max(y1, pts[i + 1]); }
    const G = grid.G;
    const gx0 = Math.max(0, Math.floor(x0 / G)), gx1 = Math.min(grid.gw - 1, Math.floor(x1 / G));
    const gy0 = Math.max(0, Math.floor(y0 / G)), gy1 = Math.min(grid.gh - 1, Math.floor(y1 / G));
    for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) {
      if (pip(pts, (gx + 0.5) * G, (gy + 0.5) * G)) g[gy * grid.gw + gx] = 0;
    }
    return [x0, y0, x1, y1];
  }
  function pip(pts, x, y) {
    let ins = false;
    for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
      const xi = pts[i], yi = pts[i + 1], xj = pts[j], yj = pts[j + 1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) ins = !ins;
    }
    return ins;
  }
  function revealFrac() {
    if (!grid) return 0;
    let n = 0; const f = grid.fos, g = grid.g2;
    for (let i = 0; i < f.length; i++) if (f[i] && !g[i]) n++;
    return n / Math.max(1, grid.tot);
  }

  // ================= 岩を削る =================
  function polyPath(c, pts) {
    c.beginPath(); c.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
    c.closePath();
  }
  function chipPoly(x, y, r, n) {
    const pts = [], a0 = R() * TAU, el = 1 + R() * 0.4, ea = R() * TAU, ce = Math.cos(ea), se = Math.sin(ea);
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * TAU + (R() - 0.5) * (TAU / n) * 0.7;
      const rr = r * (0.62 + R() * 0.42);
      let px = Math.cos(a) * rr, py = Math.sin(a) * rr;
      const u = px * ce + py * se, v = -px * se + py * ce;
      px = u * el * ce - v * se; py = u * el * se + v * ce;
      pts.push(x + px, y + py);
      // 縁のこまかなギザギザ
      const a2 = a + (TAU / n) * 0.5, r2 = rr * (0.8 + R() * 0.3);
      let qx = Math.cos(a2) * r2, qy = Math.sin(a2) * r2;
      const u2 = qx * ce + qy * se, v2 = -qx * se + qy * ce;
      qx = u2 * el * ce - v2 * se; qy = u2 * el * se + v2 * ce;
      pts.push(x + qx, y + qy);
    }
    return pts;
  }
  function erase(layerCtx, g, pts) {
    layerCtx.globalCompositeOperation = 'destination-out';
    polyPath(layerCtx, pts); layerCtx.fill();
    layerCtx.globalCompositeOperation = 'source-over';
    const b = markPoly(g, pts);
    markDirty(b[0], b[1], b[2], b[3]);
  }
  function nearestCover(x, y, maxR) {
    const G = grid.G, gx = (x / G) | 0, gy = (y / G) | 0, rr = Math.ceil(maxR / G);
    let best = null, bd = 1e18;
    for (let j = -rr; j <= rr; j++) for (let i = -rr; i <= rr; i++) {
      const cx = gx + i, cy = gy + j;
      if (cx < 0 || cy < 0 || cx >= grid.gw || cy >= grid.gh) continue;
      if (!grid.g2[cy * grid.gw + cx]) continue;
      const px = (cx + 0.5) * G, py = (cy + 0.5) * G, d = (px - x) * (px - x) + (py - y) * (py - y);
      if (d < bd && d < maxR * maxR) { bd = d; best = [px, py]; }
    }
    return best;
  }

  function strike(x, y, big, soft) {
    const U = Wd.U, minD = Wd.minD;
    // もう岩がない所を叩いたら、近くの岩のふちを削る（狙いが不正確でも進む）
    const ci = cellAt(x, y);
    if (!grid.g2[ci] && !grid.g1[ci]) {
      const nb = nearestCover(x, y, minD * 0.16);
      if (!nb) {
        if (insideFossil(x, y, 4 * U)) { sparkleAt(x, y); AU.tink((x / Wd.w - 0.5) * 1.4); }
        else dustAt(x, y, 3, false);
        return false;
      }
      x = x + (nb[0] - x) * 0.8; y = y + (nb[1] - y) * 0.8;
    }
    // こすった時（soft）は小さく欠ける：タップより控えめにして、こするだけで一気に見えてしまわないように
    const sk = soft ? 0.62 : 1;
    const s1 = (big ? 0.1 : 0.066) * sk, s2 = (big ? 0.085 : 0.047) * sk;
    const hadCrust = grid.g1[cellAt(x, y)] === 1;
    const p1 = chipPoly(x + (R() - 0.5) * 8 * U, y + (R() - 0.5) * 8 * U, minD * s1 * (0.85 + R() * 0.3), 7);
    erase(c1x, grid.g1, p1);
    for (let i = 0, nSat = soft ? 1 : 3; i < nSat; i++) {
      const a = R() * TAU, d = minD * s1 * (0.75 + R() * 0.2);
      erase(c1x, grid.g1, chipPoly(x + Math.cos(a) * d, y + Math.sin(a) * d, minD * s1 * (0.18 + R() * 0.16), 5));
    }
    const p2 = chipPoly(x + (R() - 0.5) * 10 * U, y + (R() - 0.5) * 10 * U, minD * s2 * (0.85 + R() * 0.3), 6);
    erase(c2x, grid.g2, p2);
    const a = R() * TAU, d = minD * s2 * 0.8;
    erase(c2x, grid.g2, chipPoly(x + Math.cos(a) * d, y + Math.sin(a) * d, minD * s2 * 0.35, 5));
    // 破片と砂ぼこり
    const col = colAt(hadCrust ? colMap.c1 : colMap.c2, x, y), col2 = colAt(colMap.c2, x, y);
    spawnDebris(x, y, minD * s1, col, col2, soft ? 7 : big ? 22 : 14);
    dustAt(x, y, soft ? 3 : big ? 8 : 5, true);
    shake = Math.max(shake, soft ? 1 : big ? 4 : 2.2);
    AU.chip((x / Wd.w - 0.5) * 1.4, soft ? 0.5 : big ? 1 : 0.85);
    return true;
  }

  // ================= 粒子 =================
  const SHAPES = [];
  for (let s = 0; s < 8; s++) {
    const n = 4 + (s % 3), pts = [];
    const r0 = rngOf(s * 31 + 7);
    for (let i = 0; i < n; i++) { const a = (i / n) * TAU + (r0() - 0.5) * 0.9, r = 0.55 + r0() * 0.5; pts.push(Math.cos(a) * r, Math.sin(a) * r); }
    SHAPES.push(pts);
  }
  let dustSpr = null, moteSpr = null, glintSpr = null, vignCv = null, vignFin = null, beamCv = null;
  function makeSprites() {
    dustSpr = mk(64, 64);
    let c = dustSpr.getContext('2d');
    let g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(206,176,138,0.55)'); g.addColorStop(0.5, 'rgba(196,164,126,0.22)'); g.addColorStop(1, 'rgba(190,160,120,0)');
    c.fillStyle = g; c.fillRect(0, 0, 64, 64);
    moteSpr = mk(32, 32);
    c = moteSpr.getContext('2d');
    g = c.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, 'rgba(255,240,210,1)'); g.addColorStop(0.25, 'rgba(255,226,180,0.5)'); g.addColorStop(1, 'rgba(255,220,170,0)');
    c.fillStyle = g; c.fillRect(0, 0, 32, 32);
    glintSpr = mk(96, 96);
    c = glintSpr.getContext('2d');
    g = c.createRadialGradient(48, 48, 0, 48, 48, 48);
    g.addColorStop(0, 'rgba(255,250,235,1)'); g.addColorStop(0.08, 'rgba(255,240,210,0.8)'); g.addColorStop(0.3, 'rgba(255,220,170,0.12)'); g.addColorStop(1, 'rgba(255,210,160,0)');
    c.fillStyle = g; c.fillRect(0, 0, 96, 96);
    c.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 2; k++) {
      c.save(); c.translate(48, 48); c.rotate(k * Math.PI / 2 + 0.3);
      const lg = c.createLinearGradient(-46, 0, 46, 0);
      lg.addColorStop(0, 'rgba(255,240,210,0)'); lg.addColorStop(0.5, 'rgba(255,248,230,0.9)'); lg.addColorStop(1, 'rgba(255,240,210,0)');
      c.fillStyle = lg; c.beginPath(); c.ellipse(0, 0, 46, 1.6, 0, 0, TAU); c.fill();
      c.restore();
    }
  }
  makeSprites();

  function buildVignette() {
    const vw = Math.ceil(Wd.w / 4), vh = Math.ceil(Wd.h / 4);
    vignCv = mk(vw, vh);
    const c = vignCv.getContext('2d');
    // 左上からの日差し：右下ほど少し暗い＋四隅を落とす
    let g = c.createLinearGradient(0, 0, vw, vh);
    g.addColorStop(0, 'rgba(255,236,200,0.05)'); g.addColorStop(0.55, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(10,5,0,0.22)');
    c.fillStyle = g; c.fillRect(0, 0, vw, vh);
    g = c.createRadialGradient(vw * 0.5, vh * 0.48, Math.min(vw, vh) * 0.35, vw * 0.5, vh * 0.5, Math.hypot(vw, vh) * 0.58);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(8,4,0,0.5)');
    c.fillStyle = g; c.fillRect(0, 0, vw, vh);
    // 余韻用：周辺の暗さを足した版
    vignFin = mk(vw, vh);
    const vf = vignFin.getContext('2d');
    vf.drawImage(vignCv, 0, 0);
    const fg = vf.createRadialGradient(Wd.cx / 4, Wd.cy / 4, Wd.R * 0.9 / 4, Wd.cx / 4, Wd.cy / 4, Math.hypot(vw, vh) * 0.6);
    fg.addColorStop(0, 'rgba(10,5,0,0)'); fg.addColorStop(0.35, 'rgba(10,5,0,0.22)'); fg.addColorStop(1, 'rgba(8,4,0,0.5)');
    vf.fillStyle = fg; vf.fillRect(0, 0, vw, vh);
    // 余韻の光の帯（左上から化石へ）
    beamCv = mk(vw, vh);
    const b = beamCv.getContext('2d');
    const cx = Wd.cx / 4, cy = Wd.cy / 4, Rr = Wd.R / 4;
    b.save();
    b.translate(cx, cy); b.rotate(Math.atan2(cy + vh * 0.6, cx + vw * 0.35));
    const L = Math.hypot(vw, vh) * 1.4;
    const lg = b.createLinearGradient(0, -Rr * 1.3, 0, Rr * 1.3);
    lg.addColorStop(0, 'rgba(255,214,150,0)'); lg.addColorStop(0.3, 'rgba(255,214,150,0.10)'); lg.addColorStop(0.5, 'rgba(255,224,170,0.16)'); lg.addColorStop(0.7, 'rgba(255,214,150,0.10)'); lg.addColorStop(1, 'rgba(255,214,150,0)');
    b.fillStyle = lg;
    b.beginPath(); b.moveTo(Rr * 0.6, -Rr * 1.0); b.lineTo(-L, -Rr * 0.7); b.lineTo(-L, Rr * 0.7); b.lineTo(Rr * 0.6, Rr * 1.0); b.closePath(); b.fill();
    b.restore();
    b.globalCompositeOperation = 'destination-in';
    const rg = b.createRadialGradient(cx, cy, Rr * 0.2, cx, cy, Math.hypot(vw, vh));
    rg.addColorStop(0, 'rgba(0,0,0,1)'); rg.addColorStop(0.5, 'rgba(0,0,0,0.75)'); rg.addColorStop(1, 'rgba(0,0,0,0.2)');
    b.fillStyle = rg; b.fillRect(0, 0, vw, vh);
  }

  function spawnDebris(x, y, r, col, col2, n) {
    const U = Wd.U;
    for (let i = 0; i < n && parts.length < 420; i++) {
      const a = R() * TAU, d = R() * r * 0.8;
      const big = R() < 0.25;
      const c = R() < 0.6 ? col : col2;
      const k = 0.8 + R() * 0.35;
      parts.push({
        k: 0, x: x + Math.cos(a) * d, y: y + Math.sin(a) * d,
        vx: Math.cos(a) * (120 + R() * 380) * U, vy: (Math.sin(a) * 260 - 260 - R() * 240) * U,
        rot: R() * TAU, vr: (R() - 0.5) * 18, s: (big ? 7 + R() * 9 : 2.5 + R() * 4.5) * U,
        sh: SHAPES[(R() * SHAPES.length) | 0],
        c: `rgb(${(c[0] * k) | 0},${(c[1] * k) | 0},${(c[2] * k) | 0})`,
        hl: `rgba(255,236,200,${0.18 + R() * 0.12})`,
        life: 0, max: 1.6 + R() * 0.6, z: 0
      });
    }
  }
  function dustAt(x, y, n, strong) {
    const U = Wd.U;
    for (let i = 0; i < n && parts.length < 460; i++) {
      const a = R() * TAU;
      parts.push({
        k: 1, x: x + Math.cos(a) * 10 * U, y: y + Math.sin(a) * 10 * U,
        vx: Math.cos(a) * (40 + R() * 90) * U, vy: (Math.sin(a) * 60 - 20 - R() * 40) * U,
        s: (strong ? 26 : 16) * U * (0.7 + R() * 0.6), g: (1.2 + R() * 1.2),
        a: strong ? 0.75 : 0.5, life: 0, max: 0.9 + R() * 0.9
      });
    }
  }
  function sparkleAt(x, y) {
    parts.push({ k: 2, x, y, life: 0, max: 0.7, s: 60 * Wd.U, rot: R() });
  }
  function updateParts(dt) {
    const U = Wd.U, g = 2600 * U;
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life += dt;
      if (p.life > p.max) { parts[i] = parts[parts.length - 1]; parts.pop(); continue; }
      if (p.k === 0) {
        p.vy += g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
        p.vx *= 1 - 0.6 * dt;
        if (p.y > Wd.h + 40 * U) p.life = p.max;
      } else if (p.k === 1) {
        p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 1 - 1.8 * dt; p.vy = p.vy * (1 - 1.8 * dt) + 30 * U * dt;
      }
    }
  }
  function drawParts(c) {
    const k = view.k, ox = view.ox + shakeX, oy = view.oy + shakeY;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p.k === 1) {
        const t = p.life / p.max, s = p.s * (1 + t * p.g);
        c.setTransform(k, 0, 0, k, ox, oy);
        c.globalAlpha = p.a * (1 - t) * (1 - t);
        c.drawImage(dustSpr, p.x - s, p.y - s, s * 2, s * 2);
      }
    }
    c.globalAlpha = 1;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p.k !== 0) continue;
      const cs = Math.cos(p.rot) * p.s * k, sn = Math.sin(p.rot) * p.s * k;
      c.setTransform(cs, sn, -sn, cs, ox + p.x * k, oy + p.y * k);
      const t = p.life / p.max;
      c.globalAlpha = t > 0.75 ? (1 - t) * 4 : 1;
      const sh = p.sh;
      c.beginPath(); c.moveTo(sh[0], sh[1]);
      for (let j = 2; j < sh.length; j += 2) c.lineTo(sh[j], sh[j + 1]);
      c.closePath();
      c.fillStyle = p.c; c.fill();
      c.beginPath(); c.moveTo(sh[0], sh[1]); c.lineTo(sh[2], sh[3]); c.lineTo(0, 0); c.closePath();
      c.fillStyle = p.hl; c.fill();
    }
    c.globalAlpha = 1;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p.k !== 2) continue;
      const t = p.life / p.max, s = p.s * (0.6 + 0.6 * Math.sin(t * Math.PI));
      c.setTransform(k, 0, 0, k, ox, oy);
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = Math.sin(t * Math.PI);
      c.drawImage(glintSpr, p.x - s, p.y - s, s * 2, s * 2);
      c.globalCompositeOperation = 'source-over';
    }
    c.globalAlpha = 1;
  }

  // ================= 転機：亀裂 → 岩板が落ちる =================
  function jaggedLoop(baseFn, f, jit, NA) {
    const a = new Float32Array(NA);
    let v = 0;
    for (let i = 0; i < NA; i++) { v = v * 0.55 + (R() - 0.5) * jit; a[i] = baseFn(i / NA * TAU) * f * (1 + v); }
    // 終わりを始まりへなめらかにつなぐ
    const M = 8;
    for (let j = 0; j < M; j++) { const t = (j + 1) / (M + 1); a[NA - M + j] = a[NA - M + j] * (1 - t) + a[0] * t; }
    return a;
  }
  function rAt(arr, a) {
    const NA = arr.length;
    a = ((a % TAU) + TAU) % TAU;
    const f = a / TAU * NA, i = f | 0, t = f - i;
    return arr[i % NA] * (1 - t) + arr[(i + 1) % NA] * t;
  }
  function makePartition(cx, cy, baseFn, rings, m, K) {
    // baseFn(角度) = 外周の半径。rings: その比の配列（例 [0.36, 0.7, 1]）。最初の輪の内側が中央の一枚。
    const NA = 120;
    const loops = rings.map((f, i) => jaggedLoop(baseFn, f, i === rings.length - 1 ? 0.06 : 0.1, NA));
    const a0 = R() * TAU;
    const rad = [];
    for (let j = 0; j < m; j++) {
      const angs = []; let a = a0 + (j / m) * TAU + (R() - 0.5) * (TAU / m) * 0.3;
      const drift = Math.min(0.14, (TAU / m) * 0.12);
      for (let k = 0; k <= K * (rings.length - 1); k++) { angs.push(a); a += (R() - 0.5) * drift; }
      rad.push(angs);
    }
    const P = (a, r) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
    function crackPt(j, s) { // s: 0..K*(rings-1)
      const angs = rad[j % m], a = angs[s] + (j >= m ? TAU : 0);
      const seg = Math.min(rings.length - 2, Math.floor(s / K)), t = (s - seg * K) / K;
      const r = rAt(loops[seg], a) * (1 - t) + rAt(loops[seg + 1], a) * t;
      return P(a, r);
    }
    function arc(loop, aS, aE, outPts) { // aS→aE（端点は含まない）
      const n = Math.max(1, Math.ceil(Math.abs(aE - aS) / (TAU / NA)));
      for (let i = 1; i < n; i++) { const a = aS + (aE - aS) * i / n; const p = P(a, rAt(loop, a)); outPts.push(p[0], p[1]); }
    }
    const polys = [];
    // 中央
    const c0 = [];
    for (let i = 0; i < NA; i++) { const a = i / NA * TAU; const p = P(a, loops[0][i]); c0.push(p[0], p[1]); }
    polys.push({ pts: c0, ring: 0, ang: 0 });
    for (let ri = 0; ri < rings.length - 1; ri++) {
      for (let j = 0; j < m; j++) {
        const pts = [];
        const sA = ri * K, sB = (ri + 1) * K;
        for (let s = sA; s <= sB; s++) { const p = crackPt(j, s); pts.push(p[0], p[1]); }
        const aOutJ = rad[j][sB], aOutJ1 = rad[(j + 1) % m][sB] + (j + 1 >= m ? TAU : 0);
        arc(loops[ri + 1], aOutJ, aOutJ1, pts);
        for (let s = sB; s >= sA; s--) { const p = crackPt(j + 1, s); pts.push(p[0], p[1]); }
        const aInJ1 = rad[(j + 1) % m][sA] + (j + 1 >= m ? TAU : 0), aInJ = rad[j][sA];
        arc(loops[ri], aInJ1, aInJ, pts);
        polys.push({ pts, ring: ri + 1, ang: (rad[j][sA] + aInJ1) / 2 });
      }
    }
    // 亀裂の線（描画用）
    const lines = [];
    for (let li = 0; li < loops.length; li++) {
      const l = [];
      for (let i = 0; i <= NA; i++) { const a = i / NA * TAU; const p = P(a, loops[li][i % NA]); l.push(p[0], p[1]); }
      lines.push(l);
    }
    for (let j = 0; j < m; j++) {
      const l = [];
      for (let s = 0; s <= K * (rings.length - 1); s++) { const p = crackPt(j, s); l.push(p[0], p[1]); }
      lines.push(l);
    }
    return { polys, lines };
  }

  function startTurn() {
    flushScene();
    state = 'turn'; tState = 0;
    stats.turnAt = +(tAll - digStart).toFixed(2);
    const OT = Wd.OT;
    const part = makePartition(Wd.cx, Wd.cy, a => F72GEN.outlineAt(OT, a) * 0.98, [0.36, 0.7, 1], 6 + ((R() * 2) | 0), 3);
    // 亀裂は最後に叩いた所から広がる
    const o = lastTapPos && Math.hypot(lastTapPos[0] - Wd.cx, lastTapPos[1] - Wd.cy) < Wd.R ? lastTapPos : [Wd.cx, Wd.cy];
    const segs = [];
    for (const l of part.lines) for (let i = 0; i < l.length - 2; i += 2) {
      const mx = (l[i] + l[i + 2]) / 2, my = (l[i + 1] + l[i + 3]) / 2;
      segs.push({ x0: l[i], y0: l[i + 1], x1: l[i + 2], y1: l[i + 3], d: Math.hypot(mx - o[0], my - o[1]) });
    }
    let maxD = 0; segs.forEach(s => { if (s.d > maxD) maxD = s.d; });
    cracks = { segs, maxD, dur: 0.9, alpha: 1 };
    sprites = { polys: part.polys, made: 0, list: [] };
    AU.crack(0.9);
    shake = 5;
  }
  function makeSlab(poly, opts) {
    const pts = poly.pts, U = Wd.U;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let i = 0; i < pts.length; i += 2) { x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]); y0 = Math.min(y0, pts[i + 1]); y1 = Math.max(y1, pts[i + 1]); }
    x0 = Math.max(0, Math.floor(x0 - 2)); y0 = Math.max(0, Math.floor(y0 - 2)); x1 = Math.min(Wd.w, Math.ceil(x1 + 2)); y1 = Math.min(Wd.h, Math.ceil(y1 + 2));
    const w = x1 - x0, h = y1 - y0;
    if (w < 2 || h < 2) return null;
    // 今見えている岩（影・ふち込み）を切り抜く：scene を内層の形で抜けば下の化石は入らない
    const sp = mk(w, h), c = sp.getContext('2d');
    c.drawImage(sceneCv, x0, y0, w, h, 0, 0, w, h);
    c.globalCompositeOperation = 'destination-in';
    c.drawImage(c2Cv, x0, y0, w, h, 0, 0, w, h);
    c.translate(-x0, -y0); polyPath(c, pts); c.fill(); c.setTransform(1, 0, 0, 1, 0, 0);
    // 厚み・影用のシルエット
    const ed = mk(w, h), e = ed.getContext('2d');
    e.drawImage(sp, 0, 0); e.globalCompositeOperation = 'source-in'; e.fillStyle = 'rgb(26,15,8)'; e.fillRect(0, 0, w, h);
    let cxp = 0, cyp = 0; const np = pts.length / 2;
    for (let i = 0; i < pts.length; i += 2) { cxp += pts[i]; cyp += pts[i + 1]; }
    cxp /= np; cyp /= np;
    const dir = Math.atan2(cyp - Wd.cy, cxp - Wd.cx);
    return {
      sp, ed, x: x0, y: y0, w, h, px: cxp, py: cyp,
      t0: opts.t0, vx: Math.cos(dir) * (60 + R() * 120) * U, vy: -(40 + R() * 80) * U,
      vr: (R() - 0.5) * 1.6, tilt: 1.6 + R() * 1.6, thick: (5 + R() * 4) * U, done: false, started: false, big: opts.big, poly
    };
  }
  // ================= 余韻 =================
  function startFinale() {
    flushScene();
    state = 'finale'; tState = 0;
    stats.finaleAt = +(tAll - digStart).toFixed(2);
    const OT = Wd.OT, mg = Wd.R * 0.1;
    const part = makePartition(Wd.cx, Wd.cy, a => F72GEN.outlineAt(OT, a) + mg, [0.72, 1], 16, 2);
    // 内側の取り残しは静かに消す（砂ぼこりだけ）
    const inner = part.polys[0];
    erase(c1x, grid.g1, inner.pts); erase(c2x, grid.g2, inner.pts);
    const polys = part.polys.slice(1);
    // 上から時計回りに順番に崩れる
    const startA = -Math.PI / 2;
    polys.forEach(p => { p.ord = ((p.ang - startA) % TAU + TAU) % TAU; });
    polys.sort((a, b) => a.ord - b.ord);
    finale = { tL: -1, motes: [], glintT: 0, nextGlint: 0.5, sweepT: -1, sweepNext: 9, queue: polys.map((p, i) => ({ poly: p, t0: 0.05 + i * 0.055 })) };
    for (let i = 0; i < 46; i++) finale.motes.push(newMote(true));
    AU.thud(0, false);
  }
  function newMote(anywhere) {
    // 光の帯の中を漂う塵
    const t = R(), along = anywhere ? R() : 0;
    const sx = Wd.cx - Wd.w * 0.7 * (1 - along), sy = Wd.cy - Wd.h * 0.75 * (1 - along);
    const off = (R() - 0.5) * Wd.R * 1.6;
    const ang = Math.atan2(Wd.cy - sy, Wd.cx - sx) + Math.PI / 2;
    return { x: sx + Math.cos(ang) * off, y: sy + Math.sin(ang) * off, vx: (6 + R() * 10) * Wd.U, vy: (4 + R() * 8) * Wd.U, s: (1.5 + R() * 3.5) * Wd.U, ph: R() * TAU, life: 0, max: 6 + R() * 8, t };
  }

  // ================= 入力 =================
  const pointers = new Map();
  function toWorld(e) {
    const r = cv.getBoundingClientRect();
    const px = (e.clientX - r.left) * view.S, py = (e.clientY - r.top) * view.S;
    return [(px - view.ox) / view.k, (py - view.oy) / view.k, e.clientX - r.left, e.clientY - r.top];
  }
  function onDown(e) {
    e.preventDefault();
    AU.init();
    const p = toWorld(e);
    pointers.set(e.pointerId, { x: p[0], y: p[1], acc: 0, t: tAll });
    tap(p[0], p[1], p[2], p[3]);
  }
  function onMove(e) {
    const q = pointers.get(e.pointerId);
    if (!q) return;
    e.preventDefault();
    const p = toWorld(e);
    q.acc += Math.hypot(p[0] - q.x, p[1] - q.y);
    q.x = p[0]; q.y = p[1];
    // こすっても少しずつ削れる
    if (q.acc > Wd.minD * 0.07 && tAll - q.t > 0.16) { q.acc = 0; q.t = tAll; tap(p[0], p[1], p[2], p[3], true); }
  }
  function onUp(e) { pointers.delete(e.pointerId); AU.init(); }
  cv.addEventListener('pointerdown', onDown, { passive: false });
  cv.addEventListener('pointermove', onMove, { passive: false });
  cv.addEventListener('pointerup', onUp);
  cv.addEventListener('pointercancel', onUp);
  document.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
  document.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
  document.addEventListener('gesturestart', e => e.preventDefault());
  document.addEventListener('dblclick', e => e.preventDefault());
  document.addEventListener('contextmenu', e => e.preventDefault());
  document.addEventListener('visibilitychange', () => {
    if (!AU.c) return;
    if (document.hidden) AU.c.suspend(); else AU.c.resume();
  });

  function tap(x, y, cssX, cssY, drag) {
    if (!Wd || !grid) return;
    // 余韻の後：もう一度ボタン
    if (state === 'after' && restartBtn.a > 0.6 && Math.hypot(cssX - restartBtn.x, cssY - restartBtn.y) < restartBtn.r * 1.6) {
      state = 'fadeout'; tState = 0; AU.chime(0, [NOTES[4], NOTES[2]], 0.05);
      return;
    }
    if (state === 'intro' || state === 'dig') {
      if (state === 'intro' && introA > 0.6) return;
      lastTap = tAll; lastTapPos = [x, y]; tapCount++;
      if (firstTap < 0) firstTap = tAll;
      hint = null;
      strike(x, y, false, drag);
    } else if (state === 'reveal') {
      lastTap = tAll; tapsAfterTurn++;
      strike(x, y, !drag, drag);
    } else if (state === 'finale' || state === 'after') {
      if (insideFossil(x, y, 6 * Wd.U)) {
        if (!drag) { sparkleAt(x, y); AU.chime(0, [NOTES[(R() * NOTES.length) | 0]], 0.06); }
      } else {
        strike(x, y, false, drag);
      }
    }
  }

  // ================= 更新 =================
  let shakeX = 0, shakeY = 0;
  function update(dt) {
    tAll += dt; tState += dt;
    if (!Wd || state === 'loading') return;
    // 画面ゆれ
    if (shake > 0.05) { shakeX = (R() - 0.5) * shake * Wd.U * view.k; shakeY = (R() - 0.5) * shake * Wd.U * view.k; shake *= Math.pow(0.0008, dt); }
    else { shake = 0; shakeX = shakeY = 0; }
    updateParts(dt);

    if (state === 'intro') {
      introA = 1 - ease(tState / 1.4);
      if (tState > 1.4) { state = 'dig'; tState = 0; introA = 0; forceDraw = true; }
    }
    if (state === 'intro' || state === 'dig') {
      const tDig = tAll - digStart;
      // ことばの代わりに「ここ」をそっと示す波紋
      const idle = lastTap < 0 ? tDig : tAll - lastTap;
      if (!hint && idle > (lastTap < 0 ? 2.2 : 4.5) && state === 'dig') {
        const a = -2.3 + R() * 0.8, d = Wd.R * (0.15 + R() * 0.35);
        hint = { x: Wd.cx + Math.cos(a) * d, y: Wd.cy + Math.sin(a) * d, t: 0 };
      }
      if (hint) { hint.t += dt; if (hint.t > HINT_DUR) hint = null; }
      const rf = revealFrac();
      if (state === 'dig' && ((rf >= TURN_REVEAL && firstTap >= 0 && tAll - firstTap > TURN_MIN_DIG) || (firstTap >= 0 && tAll - firstTap > TURN_AFTER_FIRST_TAP) || tDig > TURN_HARD_LIMIT)) {
        // 叩いた直後の破片が飛び終わるのを少しだけ待つ
        if (tAll - lastTap > 0.25 || tDig > TURN_HARD_LIMIT) startTurn();
      }
    }
    if (state === 'turn') {
      // 亀裂が広がる間に、落ちる岩板の絵を少しずつ用意
      if (sprites && sprites.made < sprites.polys.length) {
        const n = Math.ceil(sprites.polys.length / 30);
        for (let i = 0; i < n && sprites.made < sprites.polys.length; i++) {
          const p = sprites.polys[sprites.made++];
          const ord = p.ring === 0 ? 0 : (p.ring === 1 ? 1 + ((p.ang * 7) % 1) * 0.1 : 2 + ((p.ang * 13) % 1) * 0.1);
          const s = makeSlab(p, { t0: 0, big: p.ring === 0 });
          if (s) { s.ord = ord + R() * 0.3; sprites.list.push(s); }
        }
      }
      if (tState >= cracks.dur && sprites.made >= sprites.polys.length && !sprites.fell) {
        sprites.fell = true;
        sprites.list.sort((a, b) => a.ord - b.ord);
        sprites.list.forEach((s, i) => { s.t0 = tState + 0.05 + i * 0.07 + (s.big ? 0 : 0.12); });
        slabs = slabs.concat(sprites.list);
        AU.thud(0, true);
        shake = 7;
        AU.chime(0.55, [NOTES[0], NOTES[2], NOTES[4]], 0.05);
      }
      if (sprites.fell) cracks.alpha = Math.max(0, cracks.alpha - dt * 2.5);
      if (sprites.fell && tState > cracks.dur + 2.2) { state = 'reveal'; tState = 0; lastTap = tAll; cracks = null; }
    }
    if (state === 'reveal') {
      const rf = revealFrac();
      if (rf > 0.985 || tState > 5.5 || tapsAfterTurn >= 4) { if (tAll - lastTap > 0.2 || tState > 5.5) startFinale(); }
    }
    if (state === 'finale' || state === 'after') updateFinale(dt);
    if (state === 'fadeout' && tState > 0.9) startGame(((Wd.seed * 48271) % 2147483647) + 1);

    // 落ちる岩板
    for (const s of slabs) {
      if (!s.started && tState >= s.t0) {
        s.started = true; s.ts = 0;
        if (s.poly) { erase(c1x, grid.g1, s.poly.pts); erase(c2x, grid.g2, s.poly.pts); }
        dustSlab(s);
      }
      if (s.started) { s.ts += dt; if (s.ts > 1.3) s.done = true; }
    }
    if (slabs.some(s => s.done)) slabs = slabs.filter(s => { if (s.done) { s.sp.width = s.sp.height = 1; s.ed.width = s.ed.height = 1; } return !s.done; });
  }
  function dustSlab(s) {
    const n = s.big ? 10 : 4;
    for (let i = 0; i < n; i++) dustAt(s.px + (R() - 0.5) * s.w * 0.6, s.py + (R() - 0.5) * s.h * 0.6, 1, true);
    if (!s.big && R() < 0.5) AU.thud((s.px / Wd.w - 0.5) * 1.2, false);
    const col = colAt(colMap.c1, s.px, s.py), col2 = colAt(colMap.c2, s.px, s.py);
    spawnDebris(s.px, s.py, Math.min(s.w, s.h) * 0.4, col, col2, s.big ? 14 : 6);
  }

  function updateFinale(dt) {
    const f = finale;
    // 崩れる順に、その時の岩の絵を切り出して落とす
    while (f.queue.length && f.queue[0].t0 <= tState && state === 'finale') {
      const q = f.queue.shift();
      flushScene();
      const s = makeSlab(q.poly, { t0: tState, big: false });
      if (s) slabs.push(s);
      else { erase(c1x, grid.g1, q.poly.pts); erase(c2x, grid.g2, q.poly.pts); }
    }
    if (f.tL < 0 && state === 'finale' && tState > 1.45) { f.tL = 0; AU.chime(0.1, [NOTES[0], NOTES[2], NOTES[3], NOTES[5]], 0.06); }
    if (f.tL >= 0) f.tL += dt;
    if (state === 'finale' && f.tL > 5.5) { state = 'after'; tState = 0; bakeLight(); }
    for (let i = 0; i < f.motes.length; i++) {
      const m = f.motes[i];
      m.life += dt; m.x += m.vx * dt + Math.sin(tAll * 0.7 + m.ph) * 4 * Wd.U * dt; m.y += m.vy * dt + Math.cos(tAll * 0.5 + m.ph) * 3 * Wd.U * dt;
      if (m.life > m.max) f.motes[i] = newMote(false);
    }
    // ときどき肋の稜線がきらりと光る
    if (f.tL > 2 && glints.length) {
      f.glintT += dt;
      if (f.glintT > f.nextGlint) {
        f.glintT = 0; f.nextGlint = 0.6 + R() * 1.6;
        const g = glints[(R() * glints.length) | 0];
        parts.push({ k: 2, x: g.x, y: g.y, life: 0, max: 0.9, s: (30 + R() * 30) * Wd.U, rot: 0 });
      }
    }
    if (state === 'after') {
      restartBtn.a = Math.min(1, Math.max(0, (tState - 4) / 1.2));
      if (f.sweepT < 0) { f.sweepNext -= dt; if (f.sweepNext < 0) { f.sweepT = 0; f.sweepNext = 10 + R() * 6; } }
    }
    if (f.sweepT >= 0) { f.sweepT += dt; if (f.sweepT > 3.2) f.sweepT = -1; }
  }

  // ================= 描画 =================
  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    if (!Wd || state === 'loading' || !sceneCv) {
      // 読み込み中：ゆっくり明滅する小さな灯り（生成の邪魔をしないよう、塗るのは小さな範囲だけ）
      const r = Math.min(cv.width, cv.height) * 0.02;
      if (!loadingPainted) { ctx.fillStyle = '#1a110b'; ctx.fillRect(0, 0, cv.width, cv.height); loadingPainted = true; }
      else { ctx.fillStyle = '#1a110b'; ctx.fillRect(cv.width / 2 - r - 2, cv.height / 2 - r - 2, r * 2 + 4, r * 2 + 4); }
      const a = 0.25 + 0.2 * Math.sin(tAll * 3);
      ctx.globalAlpha = a; ctx.drawImage(moteSpr, cv.width / 2 - r, cv.height / 2 - r, r * 2, r * 2); ctx.globalAlpha = 1;
      return;
    }
    loadingPainted = false;
    flushScene();
    const k = view.k, ox = view.ox + shakeX, oy = view.oy + shakeY;
    if (shakeX || shakeY || view.ox > 0 || view.oy > 0) { ctx.fillStyle = '#1a110b'; ctx.fillRect(0, 0, cv.width, cv.height); }
    ctx.setTransform(k, 0, 0, k, ox, oy);
    ctx.drawImage(sceneCv, 0, 0);

    if (finale && finale.tL >= 0) drawFinaleLight(finale);

    // 落ちる岩板
    for (const s of slabs) drawSlab(s, k, ox, oy);
    ctx.setTransform(k, 0, 0, k, ox, oy);
    if (cracks) drawCracks(cracks);
    drawParts(ctx);
    ctx.setTransform(k, 0, 0, k, ox, oy);

    // 光の加減（周辺を落とす）
    const fa = finale && finale.tL >= 0 ? ease(finale.tL / 1.6) : 0;
    if (fa >= 0.999) ctx.drawImage(vignFin, 0, 0, Wd.w, Wd.h);
    else {
      ctx.drawImage(vignCv, 0, 0, Wd.w, Wd.h);
      if (fa > 0) { ctx.globalAlpha = fa; ctx.drawImage(vignFin, 0, 0, Wd.w, Wd.h); ctx.globalAlpha = 1; }
    }
    if (finale && finale.tL >= 0) drawFinaleOverlay(finale);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (hint) drawHint(hint);
    if (restartBtn.a > 0) drawRestart();
    let fade = introA;
    if (state === 'fadeout') fade = ease(tState / 0.85);
    if (fade > 0.001) { ctx.globalAlpha = fade; ctx.fillStyle = '#1a110b'; ctx.fillRect(0, 0, cv.width, cv.height); ctx.globalAlpha = 1; }
  }

  function drawSlab(s, k, ox, oy) {
    const U = Wd.U;
    if (!s.started) return; // まだ壁の一部（シーンに描かれている）
    const t = s.ts, g = 2400 * U;
    const dy = s.vy * t + 0.5 * g * t * t, dx = s.vx * t;
    const tilt = Math.min(1.35, t * s.tilt);
    const sc = 1 + t * 0.32, sy = Math.cos(tilt) * sc;
    const rot = s.vr * t;
    const alpha = 1 - sm(0.75, 1.25, t);
    // 壁に落ちる影（はがれた直後だけ）
    const sa = 0.45 * (1 - sm(0, 0.35, t));
    if (sa > 0.01) {
      ctx.setTransform(k, 0, 0, k, ox, oy);
      ctx.globalAlpha = sa;
      ctx.drawImage(s.ed, s.x + t * 50 * U, s.y + t * 70 * U);
    }
    const cx = s.px + dx, cy = s.py + dy;
    const c = Math.cos(rot), sn = Math.sin(rot);
    // 回転＋前に倒れる（縦につぶれる）＋手前に近づく
    ctx.setTransform(k * c * sc, k * sn * sc, -k * sn * sy, k * c * sy, ox + cx * k, oy + cy * k);
    ctx.globalAlpha = alpha;
    // 岩の厚み（下側の断面）
    const th = s.thick * Math.sin(tilt) / Math.max(0.2, sy) + s.thick * 0.4;
    ctx.drawImage(s.ed, s.x - s.px, s.y - s.py + th);
    ctx.drawImage(s.sp, s.x - s.px, s.y - s.py);
    // 下を向くほど暗く
    ctx.globalAlpha = alpha * Math.min(0.7, Math.sin(tilt) * 0.65);
    ctx.drawImage(s.ed, s.x - s.px, s.y - s.py);
    ctx.globalAlpha = 1;
  }

  function drawCracks(cr) {
    const t = tState / cr.dur, front = cr.maxD * Math.min(1, t * 1.05) + 1;
    const U = Wd.U;
    ctx.globalAlpha = cr.alpha;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // 明るい縁（光の当たる側）→ 暗い割れ目
    for (let pass = 0; pass < 2; pass++) {
      ctx.beginPath();
      for (const s of cr.segs) {
        if (s.d > front) continue;
        const ox = pass === 0 ? 1.2 * U : 0, oy = pass === 0 ? 1.5 * U : 0;
        ctx.moveTo(s.x0 + ox, s.y0 + oy); ctx.lineTo(s.x1 + ox, s.y1 + oy);
      }
      if (pass === 0) { ctx.strokeStyle = 'rgba(255,225,180,0.35)'; ctx.lineWidth = 2 * U; }
      else { ctx.strokeStyle = 'rgba(22,12,6,0.9)'; ctx.lineWidth = 2.6 * U; }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawFinaleLight(f) {
    const tL = f.tL;
    // 光の向きがゆっくり右上へ動き、肋の影が移ろう（最後は焼き込んだ値に落ち着く）
    let w = ease((tL - 0.3) / 3.4) * 0.8, specI = ease((tL - 0.4) / 1.6) * 0.62;
    if (tL > 3.7) { const k = ease((tL - 3.7) / 1.8); w = w + (BAKE_W - w) * k; specI = specI + (BAKE_SPEC - specI) * k; }
    if (!baked) {
      if (w > 0.002) { ctx.globalAlpha = w; ctx.drawImage(fx.litB, fx.x, fx.y); }
      ctx.globalCompositeOperation = 'lighter';
      if (specI > 0.002) {
        ctx.globalAlpha = specI * (1 - w); ctx.drawImage(fx.specA, fx.x, fx.y);
        ctx.globalAlpha = specI * w; ctx.drawImage(fx.specB, fx.x, fx.y);
      }
    } else { w = BAKE_W; ctx.globalCompositeOperation = 'lighter'; }
    // 光の帯が化石の上をすべる
    let sw = -1;
    if (tL > 0.5 && tL < 3.6) sw = (tL - 0.5) / 3.1;
    else if (f.sweepT >= 0) sw = f.sweepT / 3.2;
    if (sw >= 0) {
      const p = -0.3 + sw * 1.6;
      const a = clamp(p - 0.14, 0, 1), b = clamp(p, 0, 1), e = clamp(p + 0.14, 0, 1);
      const bandA = Math.sin(Math.PI * clamp(sw, 0, 1));
      if (e > a && bandA > 0.002) {
        // 帯の部分だけを処理する（全面を毎フレーム合成すると重いので、帯の平行四辺形でクリップ）
        const W = fx.w, H = fx.h;
        const band = (c, ox, oy) => {
          c.beginPath();
          c.moveTo(ox + a * W + H, oy + a * H - W); c.lineTo(ox + e * W + H, oy + e * H - W);
          c.lineTo(ox + e * W - H, oy + e * H + W); c.lineTo(ox + a * W - H, oy + a * H + W);
          c.closePath();
        };
        const c = fx.tmp.getContext('2d');
        c.save(); band(c, 0, 0); c.clip();
        c.globalCompositeOperation = 'source-over';
        c.clearRect(0, 0, W, H);
        c.globalAlpha = 1 - w; c.drawImage(fx.specA, 0, 0);
        c.globalAlpha = w; c.drawImage(fx.specB, 0, 0);
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'destination-in';
        const g = c.createLinearGradient(0, 0, W, H);
        g.addColorStop(a, 'rgba(0,0,0,0)');
        g.addColorStop(b, 'rgba(0,0,0,1)');
        g.addColorStop(e, 'rgba(0,0,0,0)');
        c.fillStyle = g; c.fillRect(0, 0, W, H);
        c.restore();
        ctx.save(); band(ctx, fx.x, fx.y); ctx.clip();
        ctx.globalAlpha = (baked ? 0.6 : 0.95) * bandA;
        ctx.drawImage(fx.tmp, fx.x, fx.y);
        ctx.restore();
        ctx.globalCompositeOperation = 'lighter';
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  function drawFinaleOverlay(f) {
    const tL = f.tL, a = ease(tL / 1.6);
    ctx.globalCompositeOperation = 'lighter';
    const breathe = state === 'after' ? 0.85 + 0.15 * Math.sin(tState * 0.8) : 1;
    ctx.globalAlpha = a * breathe;
    ctx.drawImage(beamCv, 0, 0, Wd.w, Wd.h);
    const gl = ctx.createRadialGradient(Wd.cx - Wd.R * 0.2, Wd.cy - Wd.R * 0.25, 0, Wd.cx, Wd.cy, Wd.R * 1.15);
    gl.addColorStop(0, 'rgba(255,210,150,0.10)'); gl.addColorStop(0.6, 'rgba(255,196,130,0.05)'); gl.addColorStop(1, 'rgba(255,200,140,0)');
    ctx.fillStyle = gl; ctx.fillRect(Wd.cx - Wd.R * 1.2, Wd.cy - Wd.R * 1.2, Wd.R * 2.4, Wd.R * 2.4);
    // 塵
    for (const m of f.motes) {
      const tw = 0.5 + 0.5 * Math.sin(tAll * 2.2 + m.ph);
      const fade = Math.min(1, m.life / 1.2, (m.max - m.life) / 1.2);
      ctx.globalAlpha = a * breathe * fade * (0.25 + 0.55 * tw);
      const s = m.s * 2.4;
      ctx.drawImage(moteSpr, m.x - s, m.y - s, s * 2, s * 2);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawHint(hn) {
    // 指でトントンと叩くような拍子で、中心が沈み、そこから波紋が広がる（明るい岩でも見えるよう薄い影の縁つき）
    const S = view.S, k = view.k;
    const x = hn.x * k + view.ox, y = hn.y * k + view.oy, t = hn.t;
    const fade = Math.max(0, Math.min(1, t / 0.3, (HINT_DUR - t) / 0.6));
    let press = 0;
    for (let i = 0; i < 3; i++) {
      const t0 = 0.3 + i * 0.85, tt = t - t0;
      const d = tt / 0.09; press = Math.max(press, Math.exp(-d * d));
      if (tt < 0 || tt > 1.35) continue;
      const p = tt / 1.35, e = 1 - (1 - p) * (1 - p);
      const r = (20 + 95 * e) * S, lw = (7 - 4 * p) * S, a = (1 - p) * 0.8 * fade;
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
      ctx.globalAlpha = a * 0.3; ctx.strokeStyle = '#2a170a'; ctx.lineWidth = lw + 4 * S; ctx.stroke();
      ctx.globalAlpha = a; ctx.strokeStyle = '#fff4e2'; ctx.lineWidth = lw; ctx.stroke();
    }
    const rr = (17 - 6 * press) * S;
    ctx.beginPath(); ctx.arc(x, y, rr, 0, TAU);
    ctx.globalAlpha = 0.3 * fade; ctx.strokeStyle = '#2a170a'; ctx.lineWidth = 4 * S; ctx.stroke();
    ctx.globalAlpha = (0.5 + 0.2 * press) * fade; ctx.fillStyle = '#fff4e2'; ctx.fill();
    ctx.globalAlpha = 1;
  }

  function drawRestart() {
    const S = view.S, r = 30;
    restartBtn.r = r; restartBtn.x = view.cw - 26 - r; restartBtn.y = view.ch - 26 - r;
    const x = restartBtn.x * S, y = restartBtn.y * S, rr = r * S;
    ctx.globalAlpha = restartBtn.a * 0.85;
    ctx.fillStyle = 'rgba(30,18,10,0.55)';
    ctx.beginPath(); ctx.arc(x, y, rr, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,236,205,0.9)'; ctx.lineWidth = 4 * S; ctx.lineCap = 'round';
    const a0 = -Math.PI * 0.35, a1 = a0 + Math.PI * 1.55, ar = rr * 0.5;
    ctx.beginPath(); ctx.arc(x, y, ar, a0, a1); ctx.stroke();
    const ex = x + Math.cos(a1) * ar, ey = y + Math.sin(a1) * ar, ta = a1 + Math.PI / 2;
    ctx.fillStyle = 'rgba(255,236,205,0.9)';
    ctx.beginPath();
    ctx.moveTo(ex + Math.cos(ta) * 7 * S, ey + Math.sin(ta) * 7 * S);
    ctx.lineTo(ex + Math.cos(ta + 2.3) * 8 * S, ey + Math.sin(ta + 2.3) * 8 * S);
    ctx.lineTo(ex + Math.cos(ta - 2.3) * 8 * S, ey + Math.sin(ta - 2.3) * 8 * S);
    ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 1;
  }

  // ================= ループ =================
  let last = performance.now(), frameNo = 0, forceDraw = true;
  // 何も動いていない時は描き直さない（iPad の発熱・電池を抑える）
  function wantsDraw() {
    if (forceDraw) { forceDraw = false; return true; }
    if (state === 'loading') return frameNo % 3 === 0;
    if (state === 'intro' || state === 'turn' || state === 'finale' || state === 'fadeout') return true;
    if (parts.length || slabs.length || hint || shake || dirty) return true;
    if (state === 'after') return (frameNo & 1) === 0; // 余韻は 30fps で十分
    return false;
  }
  function frame(now) {
    const raw = (now - last) / 1000;
    last = now; frameNo++;
    if (stats.frames.length < 4000) stats.frames.push(raw * 1000);
    const dt = Math.min(0.05, raw) * timeScale;
    requestAnimationFrame(frame);
    try {
      update(dt);
      if (wantsDraw()) { const t0 = performance.now(); draw(); if (stats.drawMs.length < 4000) stats.drawMs.push(performance.now() - t0); }
    }
    catch (e) { if (!frame.err) { frame.err = true; console.error(e); } }
  }

  // 検証用（ヘッドレス確認で使う）
  window.__f72 = {
    get state() { return state; },
    get hint() { return !!hint; },
    get seed() { return Wd ? Wd.seed : null; },
    get restartA() { return restartBtn.a; },
    get restartCss() { return [restartBtn.x, restartBtn.y]; },
    get reveal() { return revealFrac(); },
    get tDig() { return tAll - digStart; },
    get world() { return Wd && { w: Wd.w, h: Wd.h, S: Wd.S, cx: Wd.cx, cy: Wd.cy, R: Wd.R }; },
    get view() { return view; },
    stats,
    resetFrames() { stats.frames.length = 0; stats.drawMs.length = 0; },
    // CSS 座標で叩く
    worldToCss(x, y) { return [(x * view.k + view.ox) / view.S, (y * view.k + view.oy) / view.S]; }
  };

  const seed0 = +(qs.get('seed') || ((Math.random() * 1e9) | 0));
  layoutView();
  startGame(seed0);
  requestAnimationFrame(frame);
})();
