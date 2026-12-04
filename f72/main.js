/* f72 化石発掘 — 本体
 * 開始: 茶色い岩の壁 / 中盤: タップで少しずつ削る / 転機: 亀裂が走り岩板が落ちてアンモナイトが現れる
 * 掃除: ブラシでほこりを払い、割れたかけらをつなぎ直す / 余韻: 残りが崩れて化石全体が現れ、光を受ける
 * 操作で変わること:
 *   叩く速さ（ゆっくり＝やさしい／連打＝強い）・叩く場所（化石／化石のない所）・回数・長押し・こする速さ・掘る順番
 *   失敗（穏やか・必ず直せる）: 化石を強く叩く→ひび→かけらがポロッ（戻すとぴたっ）、速くこする→こすり傷（ゆっくり磨くと消える）
 *   イタズラ: 化石のない所から空き缶などが出る、掘る順番で化石の出方が変わる、長押しで海の音、渦に沿ってぐるぐる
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
  const POW_FAST = 0.34;          // これより短い間隔で同じ所を3回続けて叩くと「強い」
  const POW_SLOW = 0.7;           // これより間をあけて叩くと「やさしい」
  const BRUSH_SLOW = 700;         // こする速さ（CSS px/秒）：これより遅いと磨ける
  const BRUSH_FAST = 1300;        // これより速いと化石の表面に傷がつく
  const HOLD_STILL = 0.022;       // 長押しとみなす指のぶれ（画面の短い辺に対する割合）
  const SAVE_KEY = 'f72-dig-v1';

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
    // ゆっくり叩いた「コツ」
    soft(p) {
      if (!this.ok) return;
      const t = this.c.currentTime + 0.005;
      this.burst(t, 1600 + Math.random() * 600, 1.2, 0.2, 0.05, p);
      this.tone(t, 520 + Math.random() * 120, 300, 0.06, 0.06, p, 'triangle');
    },
    // ひびが入る「ピキッ」（小さく）
    piki(p) {
      if (!this.ok) return;
      const t = this.c.currentTime + 0.005;
      this.burst(t, 4200, 3, 0.14, 0.04, p);
      this.burst(t + 0.045, 3000, 3, 0.09, 0.04, p);
      this.tone(t, 2400, 1700, 0.035, 0.09, p);
    },
    // かけらが外れる「ぽろっ」
    pokon(p) {
      if (!this.ok) return;
      const t = this.c.currentTime + 0.005;
      this.tone(t, 480, 820, 0.11, 0.13, p);
      this.burst(t, 1400, 1.5, 0.1, 0.05, p);
    },
    koto(p, v) {
      if (!this.ok) return;
      v = v || 1;
      const t = this.c.currentTime + 0.005;
      this.tone(t, 680 + Math.random() * 220, 480, 0.07 * v, 0.06, p, 'triangle');
      this.burst(t, 2300, 2, 0.06 * v, 0.03, p);
    },
    hop(p) { if (!this.ok) return; const t = this.c.currentTime + 0.005; this.tone(t, 420, 900, 0.06, 0.12, p); },
    // つなぎ直した「ぴたっ」
    snap(p) {
      if (!this.ok) return;
      const t = this.c.currentTime + 0.005;
      this.tone(t, 880, 0, 0.065, 0.45, p);
      this.tone(t + 0.09, 1318.5, 0, 0.055, 0.7, p);
      this.burst(t, 5200, 2, 0.04, 0.03, p);
    },
    glueRise(p) { if (!this.ok) return; const t = this.c.currentTime + 0.005; this.tone(t, 280, 640, 0.04, 0.85, p); },
    brush(p, v) { if (!this.ok) return; const t = this.c.currentTime + 0.005; this.burst(t, 2600 + Math.random() * 2400, 0.7, 0.05 * v, 0.08, p); },
    scratch(p) {
      if (!this.ok) return;
      const t = this.c.currentTime + 0.005;
      this.tone(t, 2200 + Math.random() * 600, 3000, 0.022, 0.07, p);
      this.burst(t, 6500, 5, 0.035, 0.05, p);
    },
    polish(p) { if (!this.ok) return; const t = this.c.currentTime + 0.005; this.tone(t, 2400 + Math.random() * 800, 0, 0.02, 0.35, p); },
    clank(p) {
      if (!this.ok) return;
      const t = this.c.currentTime + 0.005;
      [1170, 1730, 2390].forEach((f, i) => this.tone(t, f * (0.97 + Math.random() * 0.06), 0, 0.05 / (i + 1), 0.4, p));
      this.burst(t, 2600, 1.5, 0.09, 0.04, p);
    },
    squeak(p) {
      if (!this.ok) return;
      const t = this.c.currentTime + 0.005;
      this.tone(t, 900, 1550, 0.065, 0.15, p, 'triangle');
      this.tone(t + 0.16, 1500, 1050, 0.05, 0.13, p, 'triangle');
    },
    boing(p) {
      if (!this.ok) return;
      const c = this.c, t = c.currentTime + 0.005;
      const o = c.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(180, t); o.frequency.exponentialRampToValueAtTime(330, t + 0.5);
      const l = c.createOscillator(); l.frequency.value = 14;
      const lg = c.createGain(); lg.gain.value = 40; l.connect(lg); lg.connect(o.frequency);
      const g = c.createGain(); this.env(g, t, 0.005, 0.1, 0.6);
      o.connect(g); this.pan(g, p).connect(this.out);
      o.start(t); l.start(t); o.stop(t + 0.75); l.stop(t + 0.75);
    },
    ching(p) { if (!this.ok) return; const t = this.c.currentTime + 0.005; [2093, 2637, 3136].forEach((f, i) => this.tone(t + i * 0.05, f, 0, 0.04, 0.55, p)); },
    gao(p) {
      if (!this.ok) return;
      const t = this.c.currentTime + 0.005;
      this.tone(t, 240, 420, 0.08, 0.22, p, 'triangle');
      this.tone(t + 0.22, 400, 280, 0.065, 0.22, p, 'triangle');
    },
    roll(p) {
      if (!this.ok) return;
      const t = this.c.currentTime + 0.005;
      for (let i = 0; i < 7; i++) this.burst(t + i * 0.07 + Math.random() * 0.02, 1800 + Math.random() * 1500, 3, 0.045 * (1 - i / 8), 0.02, p);
    },
    blub(p) { if (!this.ok) return; const t = this.c.currentTime + 0.005; this.tone(t, 260 + Math.random() * 120, 700 + Math.random() * 200, 0.04, 0.09, p); },
    pfff() { if (!this.ok) return; const t = this.c.currentTime + 0.005; this.burst(t, 900, 0.6, 0.1, 0.5, 0, 'lowpass'); },
    // ふたが外れる「パカッ」
    lid() {
      if (!this.ok) return;
      const t = this.c.currentTime + 0.01;
      this.tone(t, 380, 950, 0.13, 0.12);
      this.burst(t, 1200, 1, 0.25, 0.1);
    },
    // 化石に耳をあてる：遠い波の音（長押しの間だけ）
    waveStart() {
      if (!this.ok || this.wv) return;
      const c = this.c, s = c.createBufferSource(); s.buffer = this.noise; s.loop = true;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 520;
      const g = c.createGain(); g.gain.value = 0;
      const lfo = c.createOscillator(); lfo.frequency.value = 0.28;
      const lg = c.createGain(); lg.gain.value = 0.045; lfo.connect(lg); lg.connect(g.gain);
      s.connect(f); f.connect(g); g.connect(this.out);
      g.gain.setTargetAtTime(0.07, c.currentTime, 0.4);
      s.start(); lfo.start();
      this.wv = { s, g, lfo };
    },
    waveStop() {
      if (!this.wv) return;
      const w = this.wv, t = this.c.currentTime;
      w.g.gain.cancelScheduledValues(t); w.g.gain.setTargetAtTime(0, t, 0.25);
      w.s.stop(t + 1.2); w.lfo.stop(t + 1.2);
      this.wv = null;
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
  // --- 操作で分かれる部分の状態 ---
  let combo = 0, lastPress = { t: -9, x: 0, y: 0 }, lastDamageT = -9, lastInput = 0;
  let strikeLog = [];                 // 化石のあたりを叩いた順番（化石の出方を決める）
  let dmg = { cracks: [], pieces: [], seams: [], scratches: [] };
  let tally = {};
  let dust = null, spots = [], spirals = [], museum = null;
  let turnMode = 'radial', turnAng = 0, cleanOkT = 0, twinkleT = 3;
  let grade = { target: 0, shown: 0, popT: [], nextPop: 0, vis: 0, evalT: 0 };
  let lastScratchT = -9, lastScratchSnd = -9, lastShineT = -9, lastBrushSnd = -9, lastSpiralT = -9;
  let junkSpr = null, junkSil = null;
  let BAKE_SPEC = 0.32;
  const outcomes = {};                // 起きた結果の種類と回数（確認用）
  function ev(k) { outcomes[k] = (outcomes[k] || 0) + 1; }
  function panOf(x) { return clamp((x / Wd.w - 0.5) * 1.4, -1, 1); }
  // ---- 保存（見つけた物・化石の出方・星の数） ----
  function loadSave() {
    try { const v = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); if (v && v.found) { v.emerge = v.emerge || {}; v.stars = v.stars || [0, 0, 0, 0]; return v; } } catch (e) { /* 保存できない環境 */ }
    return { found: {}, emerge: {}, stars: [0, 0, 0, 0], plays: 0, best: 0, museum: 0 };
  }
  function writeSave() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* 保存できない環境 */ } }
  const save = loadSave();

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
    combo = 0; lastPress = { t: -9, x: 0, y: 0 }; lastDamageT = -9; strikeLog = [];
    dmg = { cracks: [], pieces: [], seams: [], scratches: [] };
    tally = { repaired: 0, glued: 0, autoFix: 0, polished: 0, scratched: 0, broke: 0, cracked: 0 };
    dust = null; spots = []; spirals = []; museum = null; turnMode = 'radial'; cleanOkT = 0; twinkleT = 3;
    grade = { target: 0, shown: 0, popT: [], nextPop: 0, vis: 0, evalT: 0 };
    BAKE_SPEC = 0.32;
    AU.waveStop && AU.waveStop();
    const m = measure();
    const w = Math.round(m.cw * m.S), h = Math.round(m.ch * m.S);
    const minD = Math.min(w, h);
    R = rngOf(seed * 77 + 1);
    // 化石は画面中央付近。少しだけずらすと自然に見える
    const cx = w * 0.5 + (R() - 0.5) * minD * 0.05, cy = h * 0.5 + (R() - 0.5) * minD * 0.04;
    Wd = { w, h, S: m.S, U: minD / 1000, minD, cx, cy, R: minD * (0.355 + R() * 0.02), seed };
    Wd.F = F72GEN.fossilParams({ seed });
    Wd.OT = F72GEN.outline(Wd.F, Wd.R, 360);
    makeSpots();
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
    initDust();
    junkSpr = {}; junkSil = {};
    for (const t of F72JUNK.LIST) { junkSpr[t] = F72JUNK.sprite(t, Wd.minD * 0.055, false); junkSil[t] = F72JUNK.silhouette(junkSpr[t]); }
    state = 'intro'; tState = 0; digStart = tAll; lastInput = tAll; forceDraw = true;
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
  const BAKE_W = 0.62; // BAKE_SPEC（つやの強さ）はできばえで変わる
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

  // o: { big, soft（こすった）, power（0=やさしい 1=ふつう 2=強い）, safe（化石を傷めない）, quiet, scale }
  function strike(x, y, o) {
    o = o || {};
    const big = !!o.big, soft = !!o.soft, power = o.power == null ? 1 : o.power;
    const U = Wd.U, minD = Wd.minD;
    const tx = x, ty = y;
    // もう岩がない所を叩いたら、近くの岩のふちを削る（狙いが不正確でも進む）
    const ci = cellAt(x, y);
    if (!grid.g2[ci] && !grid.g1[ci]) {
      const onFossil = grid.fos[ci] === 1 && insideFossil(x, y, 0);
      // むき出しの化石を強く叩くと、ひびが入ったり、かけらが外れたりする（失敗）
      if (onFossil && !soft && !o.safe && power >= 2 && canDamage()) { hitFossilHard(x, y); return true; }
      if (onFossil && !soft) knockDust(x, y);
      const nb = nearestCover(x, y, minD * 0.16);
      if (!nb) {
        if (insideFossil(x, y, 4 * U)) { sparkleAt(x, y); AU.tink(panOf(x)); ev('tink'); }
        else { dustAt(x, y, 3, false); spotHit(tx, ty, power, soft); }
        return false;
      }
      x = x + (nb[0] - x) * 0.8; y = y + (nb[1] - y) * 0.8;
    }
    // こすった時（soft）は小さく欠ける：タップより控えめにして、こするだけで一気に見えてしまわないように
    // 叩く強さで欠ける大きさが変わる（やさしい＝小さく丁寧、強い＝大きくて速い）
    const sk = (soft ? 0.62 : 1) * (power === 0 ? 0.8 : power === 2 ? 1.28 : 1) * (o.scale || 1);
    const s1 = (big ? 0.1 : 0.066) * sk, s2 = (big ? 0.085 : 0.047) * sk;
    const hadCrust = grid.g1[cellAt(x, y)] === 1;
    const p1 = chipPoly(x + (R() - 0.5) * 8 * U, y + (R() - 0.5) * 8 * U, minD * s1 * (0.85 + R() * 0.3), 7);
    erase(c1x, grid.g1, p1);
    for (let i = 0, nSat = soft ? 1 : power === 2 ? 4 : 3; i < nSat; i++) {
      const a = R() * TAU, d = minD * s1 * (0.75 + R() * 0.2);
      erase(c1x, grid.g1, chipPoly(x + Math.cos(a) * d, y + Math.sin(a) * d, minD * s1 * (0.18 + R() * 0.16), 5));
    }
    const p2 = chipPoly(x + (R() - 0.5) * 10 * U, y + (R() - 0.5) * 10 * U, minD * s2 * (0.85 + R() * 0.3), 6);
    erase(c2x, grid.g2, p2);
    const a = R() * TAU, d = minD * s2 * 0.8;
    erase(c2x, grid.g2, chipPoly(x + Math.cos(a) * d, y + Math.sin(a) * d, minD * s2 * 0.35, 5));
    // 破片と砂ぼこり
    const col = colAt(hadCrust ? colMap.c1 : colMap.c2, x, y), col2 = colAt(colMap.c2, x, y);
    spawnDebris(x, y, minD * s1, col, col2, soft ? 7 : big || power === 2 ? 22 : power === 0 ? 9 : 14);
    dustAt(x, y, soft ? 3 : big || power === 2 ? 8 : 5, true);
    // 化石のまわりを削ると、粉が化石の上に積もる
    if (Math.hypot(x - Wd.cx, y - Wd.cy) < Wd.R * 1.2) dustAdd(x, y, minD * s1 * 1.5, soft ? 0.05 : 0.08 + power * 0.06);
    shake = Math.max(shake, soft ? 1 : big ? 4 : power === 2 ? 3.4 : power === 0 ? 1.2 : 2.2);
    if (!o.quiet) {
      if (power === 0 && !soft && !big) AU.soft(panOf(x));
      else AU.chip(panOf(x), soft ? 0.5 : big || power === 2 ? 1 : 0.85);
    }
    if (!soft) ev(power === 0 ? 'chip-gentle' : power === 2 ? 'chip-strong' : 'chip');
    spotHit(tx, ty, power, soft);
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
  function sparkleAt(x, y, sc) {
    parts.push({ k: 2, x, y, life: 0, max: 0.7, s: 60 * Wd.U * (sc || 1), rot: R() });
  }
  function updateParts(dt) {
    const U = Wd.U, g = 2600 * U;
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life += dt;
      if (p.life < 0) continue;
      if (p.life > p.max) { parts[i] = parts[parts.length - 1]; parts.pop(); continue; }
      if (p.k === 0) {
        p.vy += g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
        p.vx *= 1 - 0.6 * dt;
        if (p.y > Wd.h + 40 * U) p.life = p.max;
      } else if (p.k === 1) {
        p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 1 - 1.8 * dt; p.vy = p.vy * (1 - 1.8 * dt) + 30 * U * dt;
      } else if (p.k === 3) {
        // 泡：ゆらゆら上る
        p.vy -= 40 * U * dt; p.y += p.vy * dt; p.x += Math.sin(p.life * 5 + p.ph) * 18 * U * dt;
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
    // 泡
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p.k !== 3) continue;
      const t = p.life / p.max, a = Math.min(1, t * 6, (1 - t) * 3);
      c.setTransform(k, 0, 0, k, ox, oy);
      c.globalAlpha = a;
      c.beginPath(); c.arc(p.x, p.y, p.s, 0, TAU);
      c.fillStyle = 'rgba(190,225,255,0.16)'; c.fill();
      c.strokeStyle = 'rgba(235,248,255,0.8)'; c.lineWidth = 1.6 * Wd.U; c.stroke();
      c.beginPath(); c.arc(p.x - p.s * 0.35, p.y - p.s * 0.35, p.s * 0.22, 0, TAU);
      c.fillStyle = 'rgba(255,255,255,0.85)'; c.fill();
    }
    c.globalAlpha = 1;
    // 叩いた強さ：やさしい＝小さな輪、ふつう＝輪、強い＝放射する線
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p.k !== 4) continue;
      const t = p.life / p.max, U = Wd.U;
      c.setTransform(k, 0, 0, k, ox, oy);
      c.lineCap = 'round';
      if (p.p === 2) {
        c.globalAlpha = 1 - t;
        c.strokeStyle = 'rgba(255,214,150,0.95)'; c.lineWidth = 4 * U;
        c.beginPath();
        for (let j = 0; j < 8; j++) {
          const a = p.rot + j / 8 * TAU, r0 = (22 + 40 * t) * U, r1 = (40 + 70 * t) * U;
          c.moveTo(p.x + Math.cos(a) * r0, p.y + Math.sin(a) * r0); c.lineTo(p.x + Math.cos(a) * r1, p.y + Math.sin(a) * r1);
        }
        c.stroke();
      } else {
        c.globalAlpha = (1 - t) * (p.p === 0 ? 0.5 : 0.7);
        c.strokeStyle = 'rgba(255,244,226,0.9)'; c.lineWidth = (p.p === 0 ? 2 : 3) * U;
        c.beginPath(); c.arc(p.x, p.y, (p.p === 0 ? 12 + 26 * t : 16 + 44 * t) * U, 0, TAU); c.stroke();
      }
    }
    c.globalAlpha = 1;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p.k !== 2 || p.life < 0) continue;
      const t = p.life / p.max, s = p.s * (0.6 + 0.6 * Math.sin(t * Math.PI));
      c.setTransform(k, 0, 0, k, ox, oy);
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = Math.sin(t * Math.PI);
      c.drawImage(glintSpr, p.x - s, p.y - s, s * 2, s * 2);
      c.globalCompositeOperation = 'source-over';
    }
    c.globalAlpha = 1;
  }

  // ================= 叩く強さ（連打＝強い／ゆっくり＝やさしい） =================
  function pressPower(x, y) {
    const dtp = tAll - lastPress.t, dd = Math.hypot(x - lastPress.x, y - lastPress.y);
    if (dtp < POW_FAST && dd < Wd.minD * 0.14) combo++; else combo = 1;
    lastPress = { t: tAll, x, y };
    if (combo >= 3) return 2;
    return dtp > POW_SLOW ? 0 : 1;
  }
  function impactAt(x, y, power) { parts.push({ k: 4, x, y, life: 0, max: power === 2 ? 0.36 : 0.28, p: power, rot: R() * TAU }); }
  function logStrike(x, y) {
    if (Math.hypot(x - Wd.cx, y - Wd.cy) < Wd.R * 1.35) strikeLog.push({ x, y });
  }

  // ================= 化石の傷み（ひび・かけら・こすり傷）と修理 =================
  function exposedFossil(x, y) {
    if (x < 0 || y < 0 || x >= Wd.w || y >= Wd.h) return false;
    const ci = cellAt(x, y);
    return grid.fos[ci] === 1 && !grid.g2[ci] && !grid.g1[ci];
  }
  function canDamage() { return state === 'dig' || state === 'clean' || state === 'after'; }
  function nearestCrack(x, y, r) {
    let best = null, bd = r * r;
    for (const c of dmg.cracks) for (let i = 0; i < c.pts.length; i += 2) {
      const d = (c.pts[i] - x) * (c.pts[i] - x) + (c.pts[i + 1] - y) * (c.pts[i + 1] - y);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }
  function hitFossilHard(x, y) {
    impactAt(x, y, 2);
    if (tAll - lastDamageT < 0.4) { sparkleAt(x, y, 0.6); AU.tink(panOf(x)); return; }
    lastDamageT = tAll;
    shake = Math.max(shake, 3);
    const cr = nearestCrack(x, y, Wd.R * 0.16);
    if (cr && dmg.pieces.length < 3 && breakPiece(cr)) { tally.broke++; ev('break'); return; }
    if (dmg.cracks.length < 6) { makeCrack(x, y); tally.cracked++; ev('crack'); }
    else { sparkleAt(x, y, 0.6); AU.tink(panOf(x)); }
  }
  function makeCrack(x, y) {
    const L = Wd.R * (0.09 + R() * 0.05), n = 5, step = L / n, a0 = R() * TAU;
    const grow = sgn => {
      const out = []; let px = x, py = y, a = a0 + (sgn < 0 ? Math.PI : 0);
      for (let i = 0; i < n; i++) {
        a += (R() - 0.5) * 0.9;
        const nx = px + Math.cos(a) * step, ny = py + Math.sin(a) * step;
        if (!exposedFossil(nx, ny)) break;
        out.push(nx, ny); px = nx; py = ny;
      }
      return out;
    };
    const A = grow(1), B = grow(-1), pts = [];
    for (let i = B.length - 2; i >= 0; i -= 2) pts.push(B[i], B[i + 1]);
    pts.push(x, y);
    for (let i = 0; i < A.length; i++) pts.push(A[i]);
    if (pts.length < 6) {
      pts.length = 0;
      pts.push(x - Math.cos(a0) * step * 0.8, y - Math.sin(a0) * step * 0.8, x, y, x + Math.cos(a0 + 0.4) * step * 0.8, y + Math.sin(a0 + 0.4) * step * 0.8);
    }
    let br = null;
    if (pts.length >= 8) {
      const j = 2 * (1 + ((R() * (pts.length / 2 - 2)) | 0)), ba = a0 + (R() < 0.5 ? 1 : -1) * (0.8 + R() * 0.6);
      br = [pts[j], pts[j + 1], pts[j] + Math.cos(ba) * step * 1.2, pts[j + 1] + Math.sin(ba) * step * 1.2];
    }
    dmg.cracks.push({ pts, br, x, y, t: tAll, glue: 0 });
    AU.piki(panOf(x));
    dustAt(x, y, 2, false);
  }
  function breakPiece(cr) {
    let poly = null;
    for (let r = Wd.R * 0.12; r >= Wd.R * 0.045; r *= 0.82) {
      const p = chipPoly(cr.x, cr.y, r, 6);
      let ok = true;
      for (let i = 0; i < p.length && ok; i += 2) ok = exposedFossil(p[i], p[i + 1]);
      if (ok) { poly = p; break; }
    }
    if (!poly) return false;
    flushScene();
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, hx = 0, hy = 0;
    for (let i = 0; i < poly.length; i += 2) {
      x0 = Math.min(x0, poly[i]); x1 = Math.max(x1, poly[i]); y0 = Math.min(y0, poly[i + 1]); y1 = Math.max(y1, poly[i + 1]);
      hx += poly[i]; hy += poly[i + 1];
    }
    hx /= poly.length / 2; hy /= poly.length / 2;
    x0 = Math.floor(x0) - 2; y0 = Math.floor(y0) - 2;
    const w = Math.ceil(x1) + 2 - x0, h = Math.ceil(y1) + 2 - y0, U = Wd.U;
    // 今見えている化石（光や影込み）をかけらの形に切り抜く
    const sp = mk(w, h), c = sp.getContext('2d');
    c.drawImage(sceneCv, x0, y0, w, h, 0, 0, w, h);
    c.globalCompositeOperation = 'destination-in';
    c.translate(-x0, -y0); polyPath(c, poly); c.fill();
    c.globalCompositeOperation = 'source-atop';
    c.lineWidth = 3 * U; c.strokeStyle = 'rgba(255,240,215,0.35)'; c.stroke();
    c.setTransform(1, 0, 0, 1, 0, 0);
    const ed = mk(w, h), e = ed.getContext('2d');
    e.drawImage(sp, 0, 0); e.globalCompositeOperation = 'source-in'; e.fillStyle = 'rgb(26,15,8)'; e.fillRect(0, 0, w, h);
    const ground = Math.min(Wd.h - Wd.minD * 0.06, hy + Wd.R * (0.24 + R() * 0.12));
    dmg.cracks.splice(dmg.cracks.indexOf(cr), 1);
    dmg.pieces.push({
      poly, sp, ed, bx: x0, by: y0, hx, hy, x: hx, y: hy, rot: 0, restRot: 0,
      vx: (R() - 0.5) * 300 * U, vy: -(420 + R() * 160) * U, vr: (R() - 0.5) * 7,
      st: 'pop', ground, rad: Math.max(w, h) / 2, wig: R() * 3, hu: 0
    });
    AU.pokon(panOf(hx));
    dustAt(hx, hy, 3, true);
    return true;
  }
  function pieceAt(x, y) {
    let best = null, bd = 1e18;
    for (const p of dmg.pieces) {
      if (p.st === 'snap' || (p.st === 'hop' && p.toHome)) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < p.rad * 1.25 + Wd.minD * 0.02 && d < bd) { bd = d; best = p; }
    }
    return best;
  }
  // かけらをトンと叩く：元の場所へ向かって、ぴょんと跳ねる（近ければそのまま戻る）
  function hopPiece(p, auto) {
    const d = Math.hypot(p.x - p.hx, p.y - p.hy);
    const toHome = auto || d < Wd.R * 0.32;
    p.hsx = p.x; p.hsy = p.y; p.hsr = p.rot;
    if (toHome) { p.htx = p.hx; p.hty = p.hy; p.htr = 0; }
    else { p.htx = p.x + (p.hx - p.x) * 0.5; p.hty = p.y + (p.hy - p.y) * 0.5; p.htr = p.rot * 0.5; }
    p.hh = Wd.minD * 0.07; p.hu = 0; p.st = 'hop'; p.toHome = toHome; p.auto = !!auto;
    AU.hop(panOf(p.x));
    if (!auto) ev('piece-hop');
  }
  function releasePiece(p, q) {
    const d = Math.hypot(p.x - p.hx, p.y - p.hy);
    if (d < Math.max(Wd.minD * 0.075, p.rad * 0.9)) { p.st = 'snap'; p.hu = 0; p.hsx = p.x; p.hsy = p.y; p.hsr = p.rot; }
    else if (q.moved < Wd.minD * 0.02 && tAll - q.t0 < 0.45) hopPiece(p, false);
    else { p.st = 'rest'; p.restRot = p.rot; p.ground = p.y; AU.koto(panOf(p.x), 0.6); }
  }
  function repairPiece(p, how) {
    const i = dmg.pieces.indexOf(p);
    if (i >= 0) dmg.pieces.splice(i, 1);
    dmg.seams.push({ pts: p.poly, closed: true, t: tAll });
    for (let j = 0; j < p.poly.length; j += 6) sparkleAt(p.poly[j], p.poly[j + 1], 0.45);
    AU.snap(panOf(p.hx));
    if (how === 'auto') tally.autoFix++; else tally.repaired++;
    ev('repair-' + how);
    p.sp.width = p.sp.height = 1; p.ed.width = p.ed.height = 1;
  }
  function updatePieces(dt) {
    const U = Wd.U, g = 2400 * U;
    for (const p of dmg.pieces.slice()) {
      if (p.st === 'pop') {
        p.vy += g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
        if (p.x < p.rad) { p.x = p.rad; p.vx = Math.abs(p.vx) * 0.5; }
        if (p.x > Wd.w - p.rad) { p.x = Wd.w - p.rad; p.vx = -Math.abs(p.vx) * 0.5; }
        if (p.y >= p.ground && p.vy > 0) {
          p.y = p.ground;
          if (p.vy > 300 * U) { p.vy *= -0.35; p.vx *= 0.5; p.vr *= 0.5; AU.koto(panOf(p.x), 0.7); }
          else { p.st = 'rest'; p.restRot = p.rot; p.vy = 0; }
        }
      } else if (p.st === 'rest') {
        // ときどき小さく揺れて「ここだよ」と知らせる
        p.wig += dt;
        const w = p.wig % 3.2;
        p.rot = p.restRot + (w < 0.5 ? Math.sin(w * 25) * 0.07 * (1 - w / 0.5) : 0);
      } else if (p.st === 'hop') {
        p.hu += dt / 0.34;
        const u = Math.min(1, p.hu), e = ease(u);
        p.x = p.hsx + (p.htx - p.hsx) * e; p.y = p.hsy + (p.hty - p.hsy) * e - Math.sin(Math.PI * u) * p.hh;
        p.rot = p.hsr + (p.htr - p.hsr) * e;
        if (u >= 1) {
          if (p.toHome) repairPiece(p, p.auto ? 'auto' : 'hop');
          else { p.st = 'rest'; p.restRot = p.rot; p.ground = p.y; AU.koto(panOf(p.x), 0.5); }
        }
      } else if (p.st === 'snap') {
        p.hu += dt / 0.16;
        const u = Math.min(1, p.hu), e = ease(u);
        p.x = p.hsx + (p.hx - p.hsx) * e; p.y = p.hsy + (p.hy - p.hsy) * e; p.rot = p.hsr * (1 - e);
        if (u >= 1) repairPiece(p, 'drag');
      }
    }
  }
  // こすり傷：速くこすった所に細い線
  function scratchSeg(x0, y0, x1, y1) {
    if (tAll - lastScratchT < 0.045) return;
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (len < Wd.minD * 0.012) return;
    lastScratchT = tAll;
    const dx = (x1 - x0) / len, dy = (y1 - y0) / len, ext = Wd.minD * 0.012;
    if (dmg.scratches.length >= 90) { const sc = dmg.scratches[(R() * dmg.scratches.length) | 0]; sc.a = Math.min(1, sc.a + 0.2); }
    else dmg.scratches.push({ x0: x0 - dx * ext, y0: y0 - dy * ext, x1: x1 + dx * ext, y1: y1 + dy * ext, dx, dy, n: 2 + ((R() * 2) | 0), sp: (2.2 + R() * 2) * Wd.U, a: 0.55 + R() * 0.35 });
    tally.scratched++;
    if (tAll - lastScratchSnd > 0.12) { lastScratchSnd = tAll; AU.scratch(panOf(x1)); }
    ev('scratch');
  }
  function segDist(px, py, ax, ay, bx, by) {
    const vx = bx - ax, vy = by - ay, L = vx * vx + vy * vy;
    const t = L > 0 ? clamp(((px - ax) * vx + (py - ay) * vy) / L, 0, 1) : 0;
    return Math.hypot(px - ax - vx * t, py - ay - vy * t);
  }
  // ゆっくり磨く：傷が薄くなって消える。傷もほこりもない所は、つやが出る
  function polishSeg(x0, y0, x1, y1) {
    const len = Math.hypot(x1 - x0, y1 - y0), k = Math.min(1, len / (Wd.minD * 0.02)), r = Wd.minD * 0.05;
    let hit = false;
    for (let i = dmg.scratches.length - 1; i >= 0; i--) {
      const sc = dmg.scratches[i], mx = (sc.x0 + sc.x1) / 2, my = (sc.y0 + sc.y1) / 2;
      if (segDist(mx, my, x0, y0, x1, y1) > r + Math.hypot(sc.x1 - sc.x0, sc.y1 - sc.y0) * 0.5) continue;
      sc.a -= 0.16 * k; hit = true;
      if (sc.a <= 0.03) {
        dmg.scratches.splice(i, 1); tally.polished++;
        sparkleAt(mx, my, 0.5); ev('polish'); AU.polish(panOf(mx));
      }
    }
    if (!hit && tAll - lastShineT > 0.35 && dustAt1(x1, y1) < 0.08) {
      lastShineT = tAll; sparkleAt(x1, y1, 0.55); ev('shine');
      if (R() < 0.5) AU.polish(panOf(x1));
    }
  }
  function scratchSum() { let v = 0; for (const x of dmg.scratches) v += x.a; return v; }
  function linePath(c, pts, closed) {
    c.beginPath(); c.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
    if (closed) c.closePath();
  }
  // 平らな傷み（継ぎ目・こすり傷・ひび・かけらの穴）。ほこりの下に描く
  function drawDamageFlat() {
    const U = Wd.U;
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    for (const sm of dmg.seams) {
      const a = 0.4 + 0.5 * Math.max(0, 1 - (tAll - sm.t) / 3);
      linePath(ctx, sm.pts, sm.closed);
      ctx.strokeStyle = `rgba(60,36,16,${(a * 0.45).toFixed(3)})`; ctx.lineWidth = 2.8 * U; ctx.stroke();
      ctx.strokeStyle = `rgba(255,226,160,${a.toFixed(3)})`; ctx.lineWidth = 1.3 * U; ctx.stroke();
    }
    for (const sc of dmg.scratches) {
      const nx = -sc.dy, ny = sc.dx;
      ctx.beginPath();
      for (let i = 0; i < sc.n; i++) {
        const o = (i - (sc.n - 1) / 2) * sc.sp;
        ctx.moveTo(sc.x0 + nx * o, sc.y0 + ny * o); ctx.lineTo(sc.x1 + nx * o, sc.y1 + ny * o);
      }
      ctx.strokeStyle = `rgba(50,30,14,${(sc.a * 0.5).toFixed(3)})`; ctx.lineWidth = 2.6 * U; ctx.stroke();
      ctx.strokeStyle = `rgba(255,252,244,${Math.min(1, sc.a * 0.95).toFixed(3)})`; ctx.lineWidth = 1.3 * U; ctx.stroke();
    }
    for (const c of dmg.cracks) {
      const g = Math.min(1, (tAll - c.t) / 0.15);
      for (let pass = 0; pass < 2; pass++) {
        const o = pass === 0 ? 1.2 * U : 0;
        ctx.save(); ctx.translate(o, o * 1.2);
        linePath(ctx, c.pts, false);
        if (c.br) { ctx.moveTo(c.br[0], c.br[1]); ctx.lineTo(c.br[2], c.br[3]); }
        ctx.globalAlpha = g;
        if (pass === 0) { ctx.strokeStyle = 'rgba(255,232,190,0.45)'; ctx.lineWidth = 2 * U; }
        else { ctx.strokeStyle = 'rgba(30,17,8,0.88)'; ctx.lineWidth = 2.4 * U; }
        ctx.stroke(); ctx.restore();
      }
      if (c.glue > 0) {
        // のりが、ひびに沿ってつやつやと広がる
        linePath(ctx, c.pts, false);
        ctx.globalAlpha = 0.75 * c.glue; ctx.strokeStyle = 'rgba(255,206,110,1)'; ctx.lineWidth = (2 + 4 * c.glue) * U; ctx.stroke();
        ctx.globalAlpha = 0.6 * c.glue; ctx.strokeStyle = 'rgba(255,250,230,1)'; ctx.lineWidth = 1.2 * U; ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    for (const p of dmg.pieces) {
      ctx.save();
      polyPath(ctx, p.poly);
      ctx.fillStyle = 'rgb(112,94,74)'; ctx.fill();
      ctx.clip();
      ctx.translate(3.5 * U, 4.5 * U); polyPath(ctx, p.poly);
      ctx.strokeStyle = 'rgba(28,16,8,0.6)'; ctx.lineWidth = 9 * U; ctx.stroke();
      ctx.translate(-6 * U, -7 * U); polyPath(ctx, p.poly);
      ctx.strokeStyle = 'rgba(255,236,205,0.25)'; ctx.lineWidth = 4 * U; ctx.stroke();
      ctx.restore();
      if (p.st === 'grab' || p.st === 'rest') {
        // 戻す場所をそっと光らせる
        const a = p.st === 'grab' ? 0.35 + 0.25 * Math.sin(tAll * 7) : 0.12 + 0.1 * Math.sin(tAll * 3);
        polyPath(ctx, p.poly); ctx.strokeStyle = `rgba(255,240,200,${a.toFixed(3)})`; ctx.lineWidth = 3 * U; ctx.stroke();
      }
    }
  }
  function drawPieces() {
    const U = Wd.U;
    for (const p of dmg.pieces) {
      const lift = p.st === 'grab' ? 1 : (p.st === 'pop' || p.st === 'hop' || p.st === 'snap') ? 0.6 : 0.2;
      const sc = p.st === 'grab' ? 1.08 : 1;
      const ox = p.bx - p.hx, oy = p.by - p.hy;
      ctx.save();
      ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.scale(sc, sc);
      ctx.globalAlpha = 0.4; ctx.drawImage(p.ed, ox + (4 + lift * 10) * U, oy + (5 + lift * 14) * U);
      ctx.globalAlpha = 1; ctx.drawImage(p.ed, ox, oy + 2.5 * U);
      ctx.drawImage(p.sp, ox, oy);
      ctx.restore();
    }
  }

  // ================= ほこり（化石の上に積もる粉。ブラシで払う） =================
  function initDust() {
    const cs = grid.G / 2, m = Wd.R * 1.3;
    const x0 = Math.max(0, Math.floor(Wd.cx - m)), y0 = Math.max(0, Math.floor(Wd.cy - m));
    const x1 = Math.min(Wd.w, Math.ceil(Wd.cx + m)), y1 = Math.min(Wd.h, Math.ceil(Wd.cy + m));
    const dw = Math.ceil((x1 - x0) / cs), dh = Math.ceil((y1 - y0) / cs);
    const fos = new Uint8Array(dw * dh);
    let nf = 0;
    for (let j = 0; j < dh; j++) for (let i = 0; i < dw; i++) if (insideFossil(x0 + (i + 0.5) * cs, y0 + (j + 0.5) * cs, 0)) { fos[j * dw + i] = 1; nf++; }
    // ほこりの絵は等倍で持ち、変わった所だけ作り直す。描くときは、ほこりのあるタイルだけ
    const tw = Math.ceil(dw * cs), th = Math.ceil(dh * cs);
    // 細かい砂の質感（半分の解像度で作って2倍に：砂粒が少し大きく見える）
    const hw = Math.ceil(tw / 2), hh = Math.ceil(th / 2);
    const half = mk(hw, hh), hc = half.getContext('2d'), im = hc.createImageData(hw, hh), D = im.data;
    const rr = rngOf(Wd.seed * 17 + 3);
    for (let i = 0; i < hw * hh; i++) {
      const n = rr() - 0.5, g = rr();
      let r = 216 + n * 30, gg = 196 + n * 28, b = 162 + n * 24;
      if (g < 0.06) { r *= 0.7; gg *= 0.7; b *= 0.7; } else if (g > 0.96) { r = 242; gg = 230; b = 204; }
      D[i * 4] = r; D[i * 4 + 1] = gg; D[i * 4 + 2] = b; D[i * 4 + 3] = 180 + rr() * 75;
    }
    hc.putImageData(im, 0, 0);
    const tex = mk(tw, th), tc = tex.getContext('2d');
    tc.imageSmoothingEnabled = false; tc.drawImage(half, 0, 0, hw * 2, hh * 2);
    half.width = half.height = 1;
    const TS = 128, ntx = Math.ceil(tw / TS), nty = Math.ceil(th / TS);
    dust = { x0, y0, cs, dw, dh, a: new Float32Array(dw * dh), fos, nf, small: mk(dw, dh), img: new ImageData(dw, dh), cv: mk(tw, th), tex, tw, th,
      dirty: false, box: null, TS, ntx, nty, tile: new Uint8Array(ntx * nty), any: false, cov: 0, covDirty: false };
  }
  function dustMark(i) {
    const d = dust, ci = i % d.dw, cj = (i / d.dw) | 0;
    if (!d.box) d.box = [ci, cj, ci, cj];
    else { if (ci < d.box[0]) d.box[0] = ci; if (cj < d.box[1]) d.box[1] = cj; if (ci > d.box[2]) d.box[2] = ci; if (cj > d.box[3]) d.box[3] = cj; }
  }
  function dustCells(x, y, r, fn) {
    const d = dust, cs = d.cs;
    const i0 = Math.max(0, Math.floor((x - r - d.x0) / cs)), i1 = Math.min(d.dw - 1, Math.floor((x + r - d.x0) / cs));
    const j0 = Math.max(0, Math.floor((y - r - d.y0) / cs)), j1 = Math.min(d.dh - 1, Math.floor((y + r - d.y0) / cs));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const px = d.x0 + (i + 0.5) * cs, py = d.y0 + (j + 0.5) * cs, dd = Math.hypot(px - x, py - y);
      if (dd < r) fn(j * d.dw + i, dd / r, px, py);
    }
  }
  function dustAdd(x, y, r, amt) {
    if (!dust) return;
    dustCells(x, y, r, (i, f) => { dust.a[i] = Math.min(1.3, dust.a[i] + amt * (1 - f * f) * (0.6 + R() * 0.8)); dustMark(i); });
    dust.dirty = dust.covDirty = true;
  }
  // 岩板が落ちたあとに、その形のほこりが残る
  function dustAddPoly(pts, amt) {
    if (!dust || amt <= 0) return;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let i = 0; i < pts.length; i += 2) { x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]); y0 = Math.min(y0, pts[i + 1]); y1 = Math.max(y1, pts[i + 1]); }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, r = Math.hypot(x1 - x0, y1 - y0) / 2;
    const ph = R() * 10;
    dustCells(cx, cy, r, (i, f, px, py) => {
      if (!pip(pts, px, py)) return;
      const n = 0.55 + 0.45 * Math.sin(px * 0.021 + ph) * Math.sin(py * 0.017 - ph) + (R() - 0.5) * 0.5;
      dust.a[i] = Math.min(1.3, dust.a[i] + amt * Math.max(0.15, n + 0.45));
      dustMark(i);
    });
    dust.dirty = dust.covDirty = true;
  }
  function dustBrush(x0, y0, x1, y1, r, k) {
    if (!dust) return 0;
    let removed = 0;
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, rr = r + Math.hypot(x1 - x0, y1 - y0) / 2;
    dustCells(mx, my, rr, (i, f, px, py) => {
      const dd = segDist(px, py, x0, y0, x1, y1);
      if (dd > r || dust.a[i] <= 0) return;
      const v = Math.min(dust.a[i], k * (1 - dd / r * 0.6));
      dust.a[i] -= v; removed += v; dustMark(i);
    });
    if (removed > 0) dust.dirty = dust.covDirty = true;
    return removed;
  }
  function knockDust(x, y) {
    if (dustBrush(x, y, x, y, Wd.minD * 0.045, 0.3) > 0.05) { dustAt(x, y, 2, false); ev('knock-dust'); }
  }
  function dustAt1(x, y) {
    if (!dust) return 0;
    const i = Math.floor((x - dust.x0) / dust.cs), j = Math.floor((y - dust.y0) / dust.cs);
    if (i < 0 || j < 0 || i >= dust.dw || j >= dust.dh) return 0;
    return dust.a[j * dust.dw + i];
  }
  function dustCov() {
    if (!dust) return 0;
    if (dust.covDirty) {
      let s = 0; const A = dust.a, F = dust.fos;
      for (let i = 0; i < A.length; i++) if (F[i]) s += A[i] > 1 ? 1 : A[i];
      dust.cov = s / Math.max(1, dust.nf); dust.covDirty = false;
    }
    return dust.cov;
  }
  function renderDust() {
    const d = dust;
    if (!d || !d.dirty || !d.box) { if (d) d.dirty = false; return; }
    d.dirty = false;
    const A = d.a, P = d.img.data, dw = d.dw, cs = d.cs;
    const i0 = Math.max(0, d.box[0] - 1), j0 = Math.max(0, d.box[1] - 1), i1 = Math.min(dw - 1, d.box[2] + 1), j1 = Math.min(d.dh - 1, d.box[3] + 1);
    d.box = null;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * dw + i, v = A[k] > 1 ? 1 : A[k];
      P[k * 4 + 3] = v > 0.01 ? 245 * Math.pow(v, 0.7) : 0;
    }
    d.small.getContext('2d').putImageData(d.img, 0, 0);
    // 変わった所だけ作り直す
    const rx0 = Math.max(0, Math.floor((i0 - 1) * cs)), ry0 = Math.max(0, Math.floor((j0 - 1) * cs));
    const rx1 = Math.min(d.tw, Math.ceil((i1 + 2) * cs)), ry1 = Math.min(d.th, Math.ceil((j1 + 2) * cs));
    const c = d.cv.getContext('2d');
    c.save(); c.beginPath(); c.rect(rx0, ry0, rx1 - rx0, ry1 - ry0); c.clip();
    c.globalCompositeOperation = 'copy'; c.imageSmoothingEnabled = true;
    c.drawImage(d.small, 0, 0, dw, d.dh, 0, 0, dw * cs, d.dh * cs);
    c.globalCompositeOperation = 'source-in'; c.drawImage(d.tex, 0, 0);
    c.restore();
    // どのタイルにほこりがあるか
    const TS = d.TS;
    const tx0 = Math.floor(rx0 / TS), ty0 = Math.floor(ry0 / TS), tx1 = Math.min(d.ntx - 1, Math.floor((rx1 - 1) / TS)), ty1 = Math.min(d.nty - 1, Math.floor((ry1 - 1) / TS));
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      const a0 = Math.max(0, Math.floor(tx * TS / cs) - 1), a1 = Math.min(dw - 1, Math.floor(((tx + 1) * TS - 1) / cs) + 1);
      const b0 = Math.max(0, Math.floor(ty * TS / cs) - 1), b1 = Math.min(d.dh - 1, Math.floor(((ty + 1) * TS - 1) / cs) + 1);
      let any = 0;
      for (let j = b0; j <= b1 && !any; j++) for (let i = a0; i <= a1; i++) if (A[j * dw + i] > 0.01) { any = 1; break; }
      d.tile[ty * d.ntx + tx] = any;
    }
    d.any = d.tile.some(v => v);
  }
  function drawDust() {
    if (!dust) return;
    renderDust();
    const d = dust;
    if (!d.any) return;
    const TS = d.TS;
    for (let ty = 0; ty < d.nty; ty++) {
      let tx = 0;
      while (tx < d.ntx) {
        if (!d.tile[ty * d.ntx + tx]) { tx++; continue; }
        let e = tx;
        while (e + 1 < d.ntx && d.tile[ty * d.ntx + e + 1]) e++;
        const x = tx * TS, y = ty * TS, w = Math.min(d.tw, (e + 1) * TS) - x, h = Math.min(d.th, y + TS) - y;
        ctx.drawImage(d.cv, x, y, w, h, d.x0 + x, d.y0 + y, w, h);
        tx = e + 1;
      }
    }
  }
  function dustiestSpot() {
    const d = dust;
    if (!d) return null;
    let best = -1, bv = 0.25;
    for (let i = 0; i < d.a.length; i++) if (d.fos[i] && d.a[i] > bv + R() * 0.3) { bv = d.a[i]; best = i; }
    if (best < 0) return null;
    return [d.x0 + (best % d.dw + 0.5) * d.cs, d.y0 + ((best / d.dw | 0) + 0.5) * d.cs];
  }

  // ================= 化石のない所にうまっている「変な物」 =================
  function makeSpots() {
    spots = [];
    const rr = rngOf(Wd.seed * 131 + 5);
    const types = F72JUNK.LIST.slice();
    for (let i = types.length - 1; i > 0; i--) { const j = (rr() * (i + 1)) | 0; const t = types[i]; types[i] = types[j]; types[j] = t; }
    const pick = types.slice(0, 6);
    if (!pick.some(t => F72JUNK.isReal(t))) pick[5] = ['tooth', 'trilobite', 'bone'][(rr() * 3) | 0];
    const size = Wd.minD * 0.055;
    let tries = 0;
    while (spots.length < pick.length && tries++ < 600) {
      const x = Wd.w * (0.07 + rr() * 0.86), y = Wd.h * (0.11 + rr() * 0.78);
      if (Math.hypot(x - Wd.cx, y - Wd.cy) < Wd.R * 1.3) continue;
      if (spots.some(s => Math.hypot(s.x - x, s.y - y) < Wd.minD * 0.2)) continue;
      if (x > Wd.w - Wd.minD * 0.17 && y > Wd.h - Wd.minD * 0.17) continue; // 「もう一度」ボタンのあたりは避ける
      spots.push({ x, y, gy: y, type: pick[spots.length], need: 2 + ((rr() * 2) | 0), hits: 0, st: 'buried', size, rot: 0, rot0: (rr() - 0.5) * 1.2, vx: 0, vy: 0, vr: 0, react: null, spin: 0 });
    }
  }
  function spotHit(x, y, power, soft) {
    for (const s of spots) {
      if (s.st !== 'buried' && s.st !== 'peek') continue;
      if (Math.hypot(s.x - x, s.y - y) > Wd.minD * 0.085) continue;
      s.hits += soft ? 0.5 : power === 2 ? 1.5 : 1;
      if (s.hits >= s.need) popSpot(s, power);
      else if (s.st === 'buried') { s.st = 'peek'; ev('peek'); AU.koto(panOf(s.x), 0.6); sparkleAt(s.x, s.y, 0.4); }
      return;
    }
  }
  function popSpot(s, power) {
    const U = Wd.U, big = power === 2;
    s.st = 'pop'; s.vy = -(big ? 1150 : 620) * U; s.vx = (R() - 0.5) * (big ? 700 : 220) * U; s.vr = (R() - 0.5) * (big ? 16 : 5);
    s.rot = s.rot0; s.gy = s.y; s.bounce = 0;
    junkSound(s.type, panOf(s.x));
    dustAt(s.x, s.y, 4, true);
    spawnDebris(s.x, s.y, s.size, colAt(colMap.c1, s.x, s.y), colAt(colMap.c2, s.x, s.y), 10);
    if (F72JUNK.isReal(s.type)) { sparkleAt(s.x, s.y, 1.2); AU.chime(0.15, [NOTES[2], NOTES[4], NOTES[6]], 0.045); ev('find-real'); }
    else ev('find-junk');
    ev('junk-' + s.type); ev(big ? 'junk-fly' : 'junk-pop');
    save.found[s.type] = (save.found[s.type] || 0) + 1; writeSave();
    s.newFind = true;
  }
  function junkSound(type, p) {
    switch (type) {
      case 'can': AU.clank(p); break;
      case 'duck': AU.squeak(p); break;
      case 'boot': AU.thud(p, false); break;
      case 'spring': AU.boing(p); break;
      case 'cap': case 'coin': AU.ching(p); break;
      case 'marble': AU.roll(p); break;
      case 'dino': AU.gao(p); break;
      default: AU.tink(p);
    }
  }
  function junkAt(x, y) {
    let best = null, bd = 1e18;
    for (const s of spots) {
      if (s.st === 'buried' || s.st === 'peek' || s.st === 'museum') continue;
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < s.size * 1.2 && d < bd) { bd = d; best = s; }
    }
    return best;
  }
  const REACT_DUR = { roll: 2.5, squeak: 0.7, hop: 0.6, boing: 1.5, spin: 1.3, flip: 0.8, wobble: 1.3, shine: 1.0 };
  function reactJunk(s) {
    const k = F72JUNK.REACT[s.type], U = Wd.U;
    s.react = { k, t: 0 };
    if (k === 'roll') s.vx = (s.x > Wd.w / 2 ? -1 : 1) * (360 + R() * 220) * U;
    junkSound(s.type, panOf(s.x));
    if (k === 'shine') { sparkleAt(s.x, s.y, 0.9); AU.chime(0.05, [NOTES[(R() * 4) | 0], NOTES[4 + ((R() * 3) | 0)]], 0.04); }
    ev('react-' + s.type);
  }
  function releaseJunk(s, q) {
    s.gy = s.y;
    if (q.moved < Wd.minD * 0.02 && tAll - q.t0 < 0.45) { s.st = 'out'; reactJunk(s); return; }
    const sp = Math.hypot(q.vx, q.vy), mx = 1600 * Wd.U;
    if (sp > 220 * Wd.U) { s.st = 'slide'; const f = Math.min(1, mx / sp); s.vx = q.vx * f; s.vy = q.vy * f; ev('junk-fling'); }
    else { s.st = 'out'; AU.koto(panOf(s.x), 0.5); ev('junk-move'); }
  }
  function bounceEdges(s) {
    const m = s.size;
    if (s.x < m) { s.x = m; s.vx = Math.abs(s.vx) * 0.6; }
    if (s.x > Wd.w - m) { s.x = Wd.w - m; s.vx = -Math.abs(s.vx) * 0.6; }
    if (s.y < m) { s.y = m; s.vy = Math.abs(s.vy) * 0.6; }
    if (s.y > Wd.h - m) { s.y = Wd.h - m; s.vy = -Math.abs(s.vy) * 0.6; }
  }
  function updateSpots(dt) {
    const U = Wd.U, g = 2600 * U;
    for (const s of spots) {
      if (s.st === 'pop') {
        s.vy += g * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.rot += s.vr * dt;
        if (s.x < s.size) { s.x = s.size; s.vx = Math.abs(s.vx) * 0.6; }
        if (s.x > Wd.w - s.size) { s.x = Wd.w - s.size; s.vx = -Math.abs(s.vx) * 0.6; }
        if (s.y >= s.gy && s.vy > 0) {
          s.y = s.gy;
          if (s.vy > 260 * U && s.bounce < 3) { s.vy *= -0.38; s.vx *= 0.6; s.vr *= 0.5; s.bounce++; AU.koto(panOf(s.x), 0.45); }
          else { s.st = 'out'; s.vx = s.vy = s.vr = 0; s.rot = ((s.rot % TAU) + TAU + Math.PI) % TAU - Math.PI; }
        }
      } else if (s.st === 'slide') {
        s.x += s.vx * dt; s.y += s.vy * dt;
        const f = Math.pow(0.05, dt); s.vx *= f; s.vy *= f;
        bounceEdges(s);
        if (Math.hypot(s.vx, s.vy) < 30 * U) { s.st = 'out'; s.gy = s.y; s.vx = s.vy = 0; }
      } else if (s.st === 'museum') {
        const m = s.mu; m.u += dt / 0.55;
        const u = Math.min(1, m.u), e = ease(u);
        s.x = m.sx + (m.tx - m.sx) * e; s.y = m.sy + (m.ty - m.sy) * e - Math.sin(Math.PI * u) * Wd.minD * 0.12;
        s.rot = m.sr * (1 - e);
        if (u >= 1) { s.st = 'out'; s.gy = s.y; AU.koto(panOf(s.x), 0.5); }
      }
      if (s.st === 'out') s.rot *= Math.pow(0.05, dt);
      if (s.react) {
        const r = s.react; r.t += dt;
        if (r.k === 'roll') {
          s.x += s.vx * dt; s.vx *= Math.pow(0.25, dt); bounceEdges(s); s.gy = s.y;
          if (s.type === 'marble') s.spin += s.vx * dt / (s.size * 0.55);
          if (Math.abs(s.vx) < 25 * U) r.done = true;
        }
        if (r.t > (REACT_DUR[r.k] || 1)) r.done = true;
        if (r.done) s.react = null;
      }
    }
    if (museum) museum.t += dt;
  }
  function drawJunk() {
    const U = Wd.U;
    for (const s of spots) {
      if (s.st === 'buried') continue;
      const spr = junkSpr[s.type], n = spr.width, h = n / 2;
      if (s.st === 'peek') {
        // 掘りかけ：少しだけ顔を出している
        const rr = s.size * (0.3 + 0.55 * Math.min(1, s.hits / s.need));
        ctx.save(); ctx.beginPath(); ctx.arc(s.x, s.y, rr, 0, TAU); ctx.clip();
        ctx.translate(s.x, s.y); ctx.rotate(s.rot0);
        ctx.drawImage(spr, -h, -h);
        ctx.fillStyle = 'rgba(70,46,24,0.28)'; ctx.fillRect(-h, -h, n, n);
        ctx.restore();
        continue;
      }
      let sx = 1, sy = 1, rot = s.rot, oy = 0;
      const r = s.react;
      if (r) {
        const t = r.t, S = s.size;
        if (r.k === 'squeak') { const q = Math.sin(Math.min(1, t / 0.3) * Math.PI); sy = 1 - 0.3 * q; sx = 1 + 0.2 * q; if (t > 0.25) oy = -Math.max(0, Math.sin((t - 0.25) / 0.4 * Math.PI)) * S * 0.5; }
        else if (r.k === 'hop') { oy = -Math.sin(Math.min(1, t / 0.5) * Math.PI) * S * 0.8; rot += Math.sin(t * 20) * 0.12 * Math.max(0, 1 - t / 0.6); }
        else if (r.k === 'boing') { sy = 1 + 0.45 * Math.sin(t * 16) * Math.exp(-t * 2.6); oy = -Math.abs(Math.sin(t * 8)) * S * 0.6 * Math.exp(-t * 2); }
        else if (r.k === 'spin') { sx = Math.cos(22 * (1 - Math.exp(-t * 1.5)) / 1.5); }
        else if (r.k === 'flip') { const u = Math.min(1, t / 0.7); oy = -Math.sin(u * Math.PI) * S * 1.3; sx = Math.cos(u * TAU * 2); }
        else if (r.k === 'wobble') { rot += 0.35 * Math.sin(t * 13) * Math.exp(-t * 2.5); }
        else if (r.k === 'shine') { oy = -Math.sin(Math.min(1, t / 0.45) * Math.PI) * S * 0.4; }
        else if (r.k === 'roll' && s.type !== 'marble') { rot += Math.sin(t * 30) * 0.05; }
      }
      if (s.type === 'marble') rot += s.spin;
      if (Math.abs(sx) < 0.08) sx = sx < 0 ? -0.08 : 0.08;
      const lift = s.st === 'grab' ? 1 : 0;
      const gy = s.st === 'pop' ? s.gy : s.y;
      const air = Math.max(0, gy - s.y - oy);
      // 影（跳ねている間は薄く）
      ctx.globalAlpha = 0.3 * (1 - Math.min(0.8, air / (s.size * 4)));
      ctx.fillStyle = 'rgb(22,12,5)';
      ctx.beginPath(); ctx.ellipse(s.x + s.size * 0.08 + lift * 10 * U, gy + s.size * 0.62 + lift * 14 * U, s.size * 0.8 * Math.max(0.3, Math.abs(sx)), s.size * 0.16, 0, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.save();
      ctx.translate(s.x, s.y + oy - lift * 8 * U); ctx.rotate(rot); ctx.scale(sx * (1 + lift * 0.08), sy * (1 + lift * 0.08));
      ctx.drawImage(spr, -h, -h);
      ctx.restore();
    }
  }
  // ガラクタ博物館：3つ以上見つけたら、最後に棚へ並ぶ
  function startMuseum() {
    const outs = spots.filter(s => s.st === 'out' || s.st === 'slide');
    if (outs.length < 3) return;
    outs.sort((a, b) => (F72JUNK.isReal(b.type) - F72JUNK.isReal(a.type)) || (F72JUNK.LIST.indexOf(a.type) - F72JUNK.LIST.indexOf(b.type)));
    const n = outs.length, gap = Math.min(Wd.minD * 0.16, Wd.w * 0.66 / n);
    const y = Wd.h - Wd.minD * 0.11, x0 = Wd.w / 2 - gap * (n - 1) / 2;
    museum = { t: 0, y, x0: x0 - gap * 0.62, x1: x0 + gap * (n - 1) + gap * 0.62, list: outs.map((s, i) => ({ s, tx: x0 + i * gap, ty: y, t0: 0.3 + i * 0.28, go: false, wave: -1 })) };
    ev('ending-museum');
    save.museum = (save.museum || 0) + 1; writeSave();
  }
  function updateMuseum() {
    if (!museum) return;
    for (const m of museum.list) {
      if (!m.go && museum.t > m.t0) {
        m.go = true;
        const s = m.s;
        s.react = null; s.st = 'museum'; s.mu = { u: 0, sx: s.x, sy: s.y, tx: m.tx, ty: m.ty, sr: s.rot };
        AU.hop(panOf(s.x));
      }
    }
    // ときどき順番にぴょこぴょこ
    if (museum.list.every(m => m.go && m.s.st === 'out')) {
      museum.list.forEach((m, i) => {
        const k = Math.floor((museum.t - 3 - i * 0.18) / 6);
        if (k >= 0 && k !== m.wave && !m.s.react) { m.wave = k; m.s.react = { k: 'hop', t: 0 }; }
      });
    }
  }
  function drawMuseumShelf() {
    if (!museum) return;
    const a = clamp(museum.t / 0.5, 0, 1), U = Wd.U, s = spots[0] ? spots[0].size : 40 * U;
    const y = museum.y + s * 0.62, x0 = museum.x0, x1 = museum.x1, th = Wd.minD * 0.028;
    ctx.globalAlpha = a;
    // 棚の影
    ctx.fillStyle = 'rgba(20,10,4,0.35)'; ctx.fillRect(x0 + 6 * U, y + th, x1 - x0, th * 0.9);
    // 板
    ctx.fillStyle = (() => { const g = ctx.createLinearGradient(0, y - th * 0.4, 0, y + th); g.addColorStop(0, '#c8955a'); g.addColorStop(0.3, '#a8743e'); g.addColorStop(1, '#6a4222'); return g; })();
    ctx.fillRect(x0, y - th * 0.35, x1 - x0, th * 1.35);
    ctx.fillStyle = 'rgba(255,230,190,0.35)'; ctx.fillRect(x0, y - th * 0.35, x1 - x0, 2 * U);
    // 支え
    ctx.fillStyle = '#5a361a';
    ctx.fillRect(x0 + th * 0.6, y + th, th * 0.6, th * 1.4); ctx.fillRect(x1 - th * 1.2, y + th, th * 0.6, th * 1.4);
    ctx.globalAlpha = 1;
  }

  // ================= 長押し（のりで直す／ぐりぐりこじる／化石に耳をあてる） =================
  function startHold(q) {
    if (!(state === 'dig' || state === 'clean' || state === 'after' || state === 'finale')) return null;
    const x = q.sx, y = q.sy;
    const cr = nearestCrack(x, y, Wd.minD * 0.07);
    if (cr && state !== 'finale') { AU.glueRise(panOf(x)); return { kind: 'glue', prog: 0, dur: 0.9, target: cr, x, y }; }
    // 指を置いた時のひと叩きでその場所は削れているので、すぐ近くに岩が残っているかで判断する
    if (state !== 'finale' && !exposedFossil(x, y)) {
      const nb = nearestCover(x, y, Wd.minD * 0.08);
      if (nb) return { kind: 'pry', prog: 0, dur: 0.85, x: (x + nb[0]) / 2, y: (y + nb[1]) / 2 };
    }
    if (insideFossil(x, y, 0)) return { kind: 'listen', prog: 0, dur: 0.35, x, y, bt: 0 };
    return null;
  }
  function finishHold(q) {
    const h = q.hold;
    h.done = true;
    if (h.kind === 'listen') { AU.waveStart(); ev('listen'); }
    if (h.kind === 'glue') {
      const c = h.target, i = dmg.cracks.indexOf(c);
      if (i >= 0) {
        dmg.cracks.splice(i, 1);
        dmg.seams.push({ pts: c.pts, closed: false, t: tAll });
        for (let j = 0; j < c.pts.length; j += 4) sparkleAt(c.pts[j], c.pts[j + 1], 0.45);
        tally.glued++; ev('glue'); AU.snap(panOf(c.x));
      }
    } else if (h.kind === 'pry') {
      const m = Wd.minD;
      if (state === 'dig') logStrike(h.x, h.y);
      for (let i = 0; i < 3; i++) strike(h.x + (R() - 0.5) * m * 0.06, h.y + (R() - 0.5) * m * 0.06, { big: true, power: 2, safe: true, quiet: i > 0, scale: 1.15 });
      AU.thud(panOf(h.x), false);
      shake = Math.max(shake, 5);
      ev('pry');
    }
  }
  function endHold(q) {
    const h = q.hold;
    if (!h) return;
    if (h.kind === 'listen') AU.waveStop();
    if (!h.done) {
      if (h.kind === 'pry') { AU.koto(panOf(h.x), 0.5); ev('pry-stop'); }
      if (h.kind === 'glue' && h.target) { h.target.glue = 0; ev('glue-stop'); }
    }
    q.hold = null;
  }
  function updateHolds(dt) {
    for (const q of pointers.values()) {
      if (q.mode !== 'tool' || q.noHold) continue;
      if (!q.hold) {
        if (tAll - q.t0 < 0.35 || q.moved > Wd.minD * HOLD_STILL) continue;
        q.hold = startHold(q);
        if (!q.hold) { q.noHold = true; continue; }
      }
      const h = q.hold;
      if (h.kind === 'listen' && h.done) {
        // 泡がぷくぷく上がる
        h.bt += dt;
        if (h.bt > 0.12) {
          h.bt = 0;
          parts.push({ k: 3, x: h.x + (R() - 0.5) * Wd.minD * 0.06, y: h.y - Wd.minD * 0.01, vy: -(60 + R() * 60) * Wd.U, s: (5 + R() * 10) * Wd.U, ph: R() * TAU, life: 0, max: 1.6 + R() * 1.2 });
          if (R() < 0.35) AU.blub(panOf(h.x));
        }
      }
      if (h.done) continue;
      h.prog = Math.min(1, h.prog + dt / h.dur);
      if (h.kind === 'glue' && h.target) h.target.glue = h.prog;
      if (h.kind === 'pry' && R() < dt * 12) dustAt(h.x + (R() - 0.5) * Wd.minD * 0.05, h.y + (R() - 0.5) * Wd.minD * 0.05, 1, false);
      if (h.prog >= 1) finishHold(q);
    }
  }
  function drawHolds() {
    const S = view.S, k = view.k;
    for (const q of pointers.values()) {
      const h = q.hold;
      if (!h || h.kind === 'listen') continue;
      const x = h.x * k + view.ox, y = h.y * k + view.oy, r = 44 * S;
      const pr = h.done ? 1 : h.prog, fade = h.done ? Math.max(0, 1 - (tAll - (h.doneT || (h.doneT = tAll))) / 0.4) : 1;
      if (fade <= 0) continue;
      ctx.globalAlpha = 0.35 * fade; ctx.strokeStyle = '#2a170a'; ctx.lineWidth = 9 * S;
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 0.9 * fade; ctx.strokeStyle = h.kind === 'glue' ? '#ffd27a' : '#fff4e2'; ctx.lineWidth = 5 * S; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + TAU * pr); ctx.stroke();
      if (h.kind === 'pry' && !h.done) {
        // ぐりぐり：まわりに細いひびが伸びる
        ctx.globalAlpha = 0.8; ctx.strokeStyle = 'rgba(28,16,8,0.9)'; ctx.lineWidth = 2.2 * S;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = i / 6 * TAU + 0.4, L = (12 + 40 * pr) * S;
          ctx.moveTo(x + Math.cos(a) * 8 * S, y + Math.sin(a) * 8 * S);
          ctx.lineTo(x + Math.cos(a + 0.2) * L * 0.6, y + Math.sin(a + 0.2) * L * 0.6);
          ctx.lineTo(x + Math.cos(a - 0.1) * L, y + Math.sin(a - 0.1) * L);
        }
        ctx.stroke();
      }
      if (h.kind === 'glue' && !h.done) {
        // のりのしずく
        ctx.globalAlpha = 0.85; ctx.fillStyle = 'rgba(255,214,120,0.9)';
        ctx.beginPath(); ctx.arc(x, y - 6 * S, (6 + 10 * pr) * S, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,240,0.9)'; ctx.beginPath(); ctx.arc(x - 4 * S, y - 10 * S, 3 * S, 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }
  // こすっている間の小さなブラシ
  function drawBrushes() {
    const S = view.S;
    for (const q of pointers.values()) {
      if (q.mode !== 'tool' || tAll - q.brushT > 0.25) continue;
      const x = q.cx * S, y = q.cy * S, a = q.bang || 0;
      ctx.save(); ctx.translate(x, y); ctx.rotate(-0.6 + Math.sin(a) * 0.15);
      ctx.fillStyle = '#e8c890'; ctx.fillRect(-14 * S, -6 * S, 28 * S, 12 * S);              // 毛
      ctx.fillStyle = 'rgba(120,80,40,0.5)'; for (let i = -12; i <= 12; i += 4) ctx.fillRect(i * S, -6 * S, 1.2 * S, 12 * S);
      ctx.fillStyle = '#b8b8bc'; ctx.fillRect(-12 * S, -14 * S, 24 * S, 8 * S);              // 金具
      ctx.fillStyle = '#9a5a2a'; ctx.fillRect(-5 * S, -48 * S, 10 * S, 34 * S);               // 柄
      ctx.fillStyle = 'rgba(255,220,170,0.5)'; ctx.fillRect(-4 * S, -46 * S, 3 * S, 30 * S);
      ctx.restore();
    }
  }

  // ================= 渦に沿ってぐるぐるこする（ひかりが渦を走る） =================
  function spiralTrack(q, x, y) {
    const dx = x - Wd.cx, dy = y - Wd.cy, r = Math.hypot(dx, dy) / Wd.R;
    if (r < 0.15 || r > 1.08) { q.ang = null; q.angAcc = 0; return; }
    const a = Math.atan2(dy, dx);
    if (q.ang != null) {
      let d = a - q.ang; d = ((d + Math.PI) % TAU + TAU) % TAU - Math.PI;
      if (q.angAcc && Math.sign(d) !== Math.sign(q.angAcc)) q.angAcc *= 0.7;
      q.angAcc += d;
    }
    q.ang = a;
    if (Math.abs(q.angAcc) > TAU * 0.9 && tAll - lastSpiralT > 1.2) { triggerSpiral(Math.sign(q.angAcc)); q.angAcc = 0; lastSpiralT = tAll; }
  }
  function triggerSpiral(sgn) {
    const outward = sgn * Wd.F.dir > 0;
    spirals.push({ t: 0, out: outward });
    const seq = [0, 1, 2, 3, 4, 5, 6].map(i => NOTES[outward ? 6 - i : i]);
    AU.chime(0, seq, 0.032);
    ev(outward ? 'spiral-out' : 'spiral-in');
  }
  function spiralPt(phi) {
    const F = Wd.F, ro = Wd.R * Math.pow(F.W, (phi - F.phiMax) / TAU), rc = ro * (1 + 1 / F.W) / 2, b = phi + F.th0;
    return [Wd.cx + F.dir * rc * Math.cos(b), Wd.cy + rc * Math.sin(b), ro * (1 - 1 / F.W)];
  }
  function drawSpirals() {
    if (!spirals.length) return;
    const F = Wd.F, turns = 3.2;
    ctx.globalCompositeOperation = 'lighter';
    for (const sp of spirals) {
      const u = Math.min(1, sp.t / 2.0), env = Math.sin(Math.PI * Math.min(1, u * 1.05));
      const head = sp.out ? F.phiMax - turns * TAU * (1 - u) : F.phiMax - turns * TAU * u;
      for (let i = 0; i < 20; i++) {
        const phi = head + (sp.out ? -1 : 1) * i * 0.14;
        if (phi > F.phiMax || phi < F.phiMax - turns * TAU - 0.3) continue;
        const p = spiralPt(phi), s = Math.max(6 * Wd.U, p[2] * 0.6) * (1 - i / 22);
        ctx.globalAlpha = (1 - i / 20) * env * 0.9;
        ctx.drawImage(moteSpr, p[0] - s, p[1] - s, s * 2, s * 2);
      }
    }
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  }

  // ================= できばえ（星 1〜3）。あとから磨けば増える =================
  function computeStars() {
    let q = 1 - 0.7 * dustCov() - Math.min(0.35, scratchSum() * 0.05) - dmg.cracks.length * 0.12 - dmg.pieces.length * 0.2
      - tally.autoFix * 0.2 - tally.repaired * 0.04 - tally.glued * 0.03 + (turnMode === 'lid' ? 0.1 : 0);
    grade.q = q;
    return q >= 0.8 ? 3 : q >= 0.5 ? 2 : 1;
  }
  function updateStars(dt) {
    if (state !== 'finale' && state !== 'after') return;
    const tL = finale ? finale.tL : 0;
    if (state === 'finale' && tL < 1.9) return;
    grade.vis = Math.min(1, grade.vis + dt * 2);
    if (state === 'after') {
      grade.evalT += dt;
      if (grade.evalT > 0.5) {
        grade.evalT = 0;
        const ns = computeStars();
        if (ns > grade.target) { ev('stars-up'); finale.sweepT = 0; save.best = Math.max(save.best || 0, ns); writeSave(); }
        if (ns < grade.target) { ev('stars-down'); grade.shown = Math.min(grade.shown, ns); }
        grade.target = ns;
      }
    }
    grade.nextPop -= dt;
    if (grade.shown < grade.target && grade.nextPop <= 0) {
      grade.popT[grade.shown] = tAll; grade.shown++;
      grade.nextPop = 0.42;
      AU.chime(0, [NOTES[2 + grade.shown]], 0.05);
    }
  }
  function starPath(x, y, r) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i / 10 * TAU, rr = i % 2 ? r * 0.45 : r; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    ctx.closePath();
  }
  function drawStars() {
    if (grade.vis <= 0.01) return;
    const S = view.S, cx = view.cw / 2 * S, y = 54 * S, gap = 68 * S, r = 24 * S;
    for (let i = 0; i < 3; i++) {
      const x = cx + (i - 1) * gap, on = i < grade.shown;
      const pt = grade.popT[i] != null ? tAll - grade.popT[i] : 9;
      const sc = on ? 1 + 0.6 * Math.exp(-pt * 4) * Math.sin(Math.min(1, pt * 2.5) * Math.PI) : 1;
      ctx.globalAlpha = grade.vis;
      starPath(x + 2 * S, y + 3 * S, r * sc);
      ctx.fillStyle = 'rgba(30,16,6,0.3)'; if (on) ctx.fill();
      starPath(x, y, r * sc);
      if (on) {
        const g = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
        g.addColorStop(0, '#fff3b8'); g.addColorStop(0.45, '#ffc93a'); g.addColorStop(1, '#d68a10');
        ctx.fillStyle = g; ctx.fill();
        ctx.strokeStyle = 'rgba(120,70,10,0.7)'; ctx.lineWidth = 2 * S; ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(30,18,10,0.25)'; ctx.fill();
        ctx.strokeStyle = 'rgba(255,240,210,0.45)'; ctx.lineWidth = 2.5 * S; ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }
  // 見つけた物の棚（保存されている）：見つけた物は色つき、まだの物は影
  function drawCollection(a) {
    if (a <= 0.01 || !junkSpr) return;
    const S = view.S, L = F72JUNK.LIST, sz = 30 * S, gap = 35 * S, x0 = 16 * S, y0 = 14 * S;
    ctx.globalAlpha = a * 0.6; ctx.fillStyle = 'rgba(30,18,10,0.7)';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x0 - 7 * S, y0 - 6 * S, gap * L.length + 9 * S, sz + 12 * S, 12 * S); else ctx.rect(x0 - 7 * S, y0 - 6 * S, gap * L.length + 9 * S, sz + 12 * S);
    ctx.fill();
    for (let i = 0; i < L.length; i++) {
      const t = L[i], have = (save.found[t] || 0) > 0;
      ctx.globalAlpha = a * (have ? 1 : 0.4);
      ctx.drawImage(have ? junkSpr[t] : junkSil[t], x0 + i * gap, y0, sz, sz);
    }
    ctx.globalAlpha = 1;
  }

  // ================= ことばの代わりのヒント =================
  function chooseHint(dt, idleTap) {
    if (hint) { hint.t += dt; if (hint.t > HINT_DUR) hint = null; return; }
    const idle = tAll - lastInput;
    const loose = dmg.pieces.find(p => p.st === 'rest');
    if (loose && idle > 3) { hint = { kind: 'drag', x: loose.x, y: loose.y, x2: loose.hx, y2: loose.hy, t: 0 }; return; }
    if (dmg.cracks.length && idle > 3.5) { const c = dmg.cracks[0]; hint = { kind: 'hold', x: c.x, y: c.y, t: 0 }; return; }
    if (state === 'dig') {
      if (idleTap) {
        const a = -2.3 + R() * 0.8, d = Wd.R * (0.15 + R() * 0.35);
        hint = { kind: 'tap', x: Wd.cx + Math.cos(a) * d, y: Wd.cy + Math.sin(a) * d, t: 0 };
      }
      return;
    }
    if ((state === 'clean' && idle > 3) || (state === 'after' && idle > 6 && grade.target < 3)) {
      if (dustCov() > 0.1) { const p = dustiestSpot(); if (p) hint = { kind: 'brush', x: p[0], y: p[1], t: 0 }; }
    }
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

  // 掘った順番を見て、化石の出方を決める
  //   まわりから → ふたが「パカッ」と外れる（きれい）／まんなかから → 放射状に割れて落ちる
  //   下から → 上の岩がガラガラ崩れる（ほこりだらけ）／片側から → そちらへ倒れる／ほとんど叩かない → ぽろぽろ崩れる
  function classifyDig() {
    const L = strikeLog;
    if (L.length < 4) return { mode: 'crumble', ang: -Math.PI / 2 };
    const n = Math.max(4, Math.ceil(L.length * 0.6)), E = L.slice(0, n);
    let outer = 0, inner = 0, sx = 0, sy = 0;
    for (const p of E) {
      const dx = p.x - Wd.cx, dy = p.y - Wd.cy, d = Math.hypot(dx, dy) || 1, r = d / Wd.R;
      if (r > 0.66) outer++;
      if (r < 0.42) inner++;
      sx += dx / d; sy += dy / d;
    }
    const res = Math.hypot(sx, sy) / E.length;
    outer /= E.length; inner /= E.length;
    const ang = Math.atan2(sy, sx);
    if (res > 0.55 && inner < 0.5) {
      if (sy > 0 && sy > Math.abs(sx) * 1.2) return { mode: 'cascade', ang };
      return { mode: 'side', ang };
    }
    if (outer >= 0.55) return { mode: 'lid', ang };
    return { mode: 'radial', ang };
  }
  function makeLid() {
    const NA = 120, loop = jaggedLoop(a => F72GEN.outlineAt(Wd.OT, a) * 0.98, 1, 0.06, NA);
    const pts = [], line = [];
    for (let i = 0; i < NA; i++) { const a = i / NA * TAU; pts.push(Wd.cx + Math.cos(a) * loop[i], Wd.cy + Math.sin(a) * loop[i]); }
    for (let i = 0; i <= NA; i++) line.push(pts[(i % NA) * 2], pts[(i % NA) * 2 + 1]);
    return { polys: [{ pts, ring: 0, ang: 0 }], lines: [line] };
  }
  const TURN_DUST = { lid: 0.1, radial: 0.5, side: 0.45, cascade: 0.85, crumble: 0.8 };
  function startTurn() {
    flushScene();
    state = 'turn'; tState = 0;
    stats.turnAt = +(tAll - digStart).toFixed(2);
    const OT = Wd.OT;
    const cl = classifyDig();
    turnMode = cl.mode; turnAng = cl.ang;
    ev('turn-' + turnMode);
    const part = turnMode === 'lid' ? makeLid() : makePartition(Wd.cx, Wd.cy, a => F72GEN.outlineAt(OT, a) * 0.98, [0.36, 0.7, 1], 6 + ((R() * 2) | 0), 3);
    // 亀裂の始まり：ふつうは最後に叩いた所。崩れ方によっては下・上・掘った側から
    let o = lastTapPos && Math.hypot(lastTapPos[0] - Wd.cx, lastTapPos[1] - Wd.cy) < Wd.R ? lastTapPos : [Wd.cx, Wd.cy];
    if (turnMode === 'cascade') o = [Wd.cx, Wd.cy + Wd.R];
    else if (turnMode === 'crumble') o = [Wd.cx, Wd.cy - Wd.R];
    else if (turnMode === 'side') o = [Wd.cx + Math.cos(turnAng) * Wd.R, Wd.cy + Math.sin(turnAng) * Wd.R];
    const segs = [];
    for (const l of part.lines) for (let i = 0; i < l.length - 2; i += 2) {
      const mx = (l[i] + l[i + 2]) / 2, my = (l[i + 1] + l[i + 3]) / 2;
      segs.push({ x0: l[i], y0: l[i + 1], x1: l[i + 2], y1: l[i + 3], d: Math.hypot(mx - o[0], my - o[1]) });
    }
    let maxD = 0; segs.forEach(s => { if (s.d > maxD) maxD = s.d; });
    const dur = turnMode === 'lid' ? 0.7 : 0.9;
    cracks = { segs, maxD, dur, alpha: 1 };
    sprites = { polys: part.polys, made: 0, list: [] };
    AU.crack(dur);
    shake = turnMode === 'crumble' ? 3 : 5;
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
      vr: (R() - 0.5) * 1.6, tilt: 1.6 + R() * 1.6, thick: (5 + R() * 4) * U, done: false, started: false, big: opts.big, poly,
      mode: opts.mode || 'fall', life: 1.3, dustAmt: opts.dustAmt || 0, side: Math.cos(dir) >= 0 ? 1 : -1
    };
  }
  // ================= 余韻 =================
  function startFinale() {
    flushScene();
    // 外れたままのかけらは、自分でぴょんと戻る（自分で直した時より、できばえは少し下がる）
    for (const p of dmg.pieces) if (p.st !== 'snap' && !(p.st === 'hop' && p.toHome)) hopPiece(p, true);
    for (const q of pointers.values()) if (q.hold && !q.hold.done && q.hold.kind !== 'listen') endHold(q);
    grade.target = computeStars(); grade.shown = 0; grade.popT = []; grade.nextPop = 0; grade.vis = 0;
    BAKE_SPEC = [0, 0.2, 0.32, 0.42][grade.target];
    save.plays = (save.plays || 0) + 1;
    save.emerge[turnMode] = (save.emerge[turnMode] || 0) + 1;
    save.stars[grade.target] = (save.stars[grade.target] || 0) + 1;
    save.best = Math.max(save.best || 0, grade.target);
    writeSave();
    ev('end-' + turnMode); ev('stars-' + grade.target);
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
    if (!Wd || !grid) return;
    const p = toWorld(e);
    lastInput = tAll;
    const q = { x: p[0], y: p[1], sx: p[0], sy: p[1], cx: p[2], cy: p[3], acc: 0, t: tAll, t0: tAll, ts: e.timeStamp || performance.now(), mode: 'tool', moved: 0, hold: null, noHold: false, ang: null, angAcc: 0, vx: 0, vy: 0, spd: 0, brushT: -9 };
    pointers.set(e.pointerId, q);
    const live = state === 'dig' || state === 'turn' || state === 'clean' || state === 'finale' || state === 'after';
    const onRestart = state === 'after' && restartBtn.a > 0.6 && Math.hypot(p[2] - restartBtn.x, p[3] - restartBtn.y) < restartBtn.r * 1.6;
    if (live && !onRestart) {
      // 外れたかけら・出てきた物はつかめる
      const pc = pieceAt(p[0], p[1]);
      if (pc) { q.mode = 'piece'; q.obj = pc; pc.st = 'grab'; q.ox = pc.x - p[0]; q.oy = pc.y - p[1]; AU.koto(panOf(pc.x), 0.5); return; }
      const jk = junkAt(p[0], p[1]);
      if (jk) { q.mode = 'junk'; q.obj = jk; jk.react = null; jk.st = 'grab'; q.ox = jk.x - p[0]; q.oy = jk.y - p[1]; return; }
    }
    tap(p[0], p[1], p[2], p[3]);
  }
  function onMove(e) {
    const q = pointers.get(e.pointerId);
    if (!q) return;
    e.preventDefault();
    if (!Wd || !grid) return;
    const p = toWorld(e);
    const ts = e.timeStamp || performance.now(), dts = Math.max(0.004, (ts - q.ts) / 1000);
    const seg = Math.hypot(p[0] - q.x, p[1] - q.y), cssV = Math.hypot(p[2] - q.cx, p[3] - q.cy) / dts;
    q.spd = q.spd * 0.5 + cssV * 0.5;
    q.vx = q.vx * 0.6 + (p[0] - q.x) / dts * 0.4; q.vy = q.vy * 0.6 + (p[1] - q.y) / dts * 0.4;
    q.moved = Math.max(q.moved, Math.hypot(p[0] - q.sx, p[1] - q.sy));
    lastInput = tAll;
    const x0 = q.x, y0 = q.y;
    q.x = p[0]; q.y = p[1]; q.ts = ts;
    if (q.mode === 'piece' || q.mode === 'junk') {
      const o = q.obj;
      o.x = clamp(p[0] + q.ox, 0, Wd.w); o.y = clamp(p[1] + q.oy, 0, Wd.h);
      if (q.mode === 'piece') o.rot *= 0.85; // 持っている間に向きが元に戻っていく
      q.cx = p[2]; q.cy = p[3];
      return;
    }
    if (q.moved > Wd.minD * HOLD_STILL) {
      if (q.hold && !(q.hold.done && q.hold.kind !== 'listen')) endHold(q);
      q.noHold = true;
    }
    if (seg > 0) brushMove(q, x0, y0, p[0], p[1], p[2], p[3]);
    q.cx = p[2]; q.cy = p[3];
  }
  // こする：岩の上なら少しずつ削れる。岩のない所ならブラシ（ほこりを払う・磨く・速すぎると傷）
  function brushMove(q, x0, y0, x1, y1, cssX, cssY) {
    const U = Wd.U, minD = Wd.minD;
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, ci = cellAt(mx, my);
    const seg = Math.hypot(x1 - x0, y1 - y0);
    if (grid.g1[ci] || grid.g2[ci] || state === 'intro') {
      q.acc += seg;
      if (q.acc > minD * 0.07 && tAll - q.t > 0.16) { q.acc = 0; q.t = tAll; tap(x1, y1, cssX, cssY, true); }
      return;
    }
    if (!(state === 'dig' || state === 'clean' || state === 'finale' || state === 'after')) return;
    q.brushT = tAll; q.bang = Math.atan2(y1 - y0, x1 - x0);
    const k = Math.min(1, seg / (minD * 0.035));
    const removed = dustBrush(x0, y0, x1, y1, minD * 0.05, 0.2 * k + 0.06);
    if (removed > 0.02) {
      if (tAll - lastBrushSnd > 0.08) { lastBrushSnd = tAll; AU.brush(panOf(x1), Math.min(1, 0.4 + removed)); }
      if (R() < 0.35) dustAt(x1, y1, 1, false);
      ev(q.spd < BRUSH_SLOW ? 'brush-gentle' : 'brush');
    }
    if (grid.fos[ci] && insideFossil(mx, my, 0)) {
      if (q.spd > BRUSH_FAST && canDamage()) scratchSeg(x0, y0, x1, y1);
      else if (q.spd < BRUSH_SLOW) polishSeg(x0, y0, x1, y1);
      if (state === 'clean' || state === 'finale' || state === 'after') spiralTrack(q, x1, y1);
    } else if (tAll - lastBrushSnd > 0.12 && removed <= 0.02) {
      lastBrushSnd = tAll; AU.brush(panOf(x1), 0.25);
    }
  }
  function onUp(e) {
    const q = pointers.get(e.pointerId);
    pointers.delete(e.pointerId);
    AU.init();
    if (!q || !Wd) return;
    lastInput = tAll;
    if (q.mode === 'piece') { if (dmg.pieces.indexOf(q.obj) >= 0 && q.obj.st === 'grab') releasePiece(q.obj, q); }
    else if (q.mode === 'junk') { if (q.obj.st === 'grab') releaseJunk(q.obj, q); }
    else if (q.hold) endHold(q);
  }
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
    // 叩く強さ：ゆっくり＝やさしい、ふつう、同じ所を連打＝強い
    let power = 1;
    if (!drag && (state === 'intro' || state === 'dig' || state === 'clean' || state === 'finale' || state === 'after')) {
      if (state === 'intro' && introA > 0.6) return;
      power = pressPower(x, y);
      impactAt(x, y, power);
    }
    if (state === 'intro' || state === 'dig') {
      if (state === 'intro' && introA > 0.6) return;
      lastTap = tAll; lastTapPos = [x, y]; tapCount++;
      if (firstTap < 0) firstTap = tAll;
      hint = null;
      if (!drag) logStrike(x, y);
      strike(x, y, { soft: drag, power });
    } else if (state === 'clean') {
      lastTap = tAll; tapsAfterTurn++; hint = null;
      strike(x, y, { big: !drag && power > 0, soft: drag, power });
    } else if (state === 'finale' || state === 'after') {
      if (insideFossil(x, y, 6 * Wd.U) && !(power === 2 && state === 'after' && !drag)) {
        if (!drag) {
          // 化石は楽器：まんなかほど高い音
          const r = Math.hypot(x - Wd.cx, y - Wd.cy) / Wd.R;
          const ni = clamp(Math.floor((1 - r) * NOTES.length), 0, NOTES.length - 1);
          sparkleAt(x, y); AU.chime(0, [NOTES[ni]], 0.06); ev('note-' + ni);
          knockDust(x, y);
        }
      } else {
        strike(x, y, { soft: drag, power });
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
      // ことばの代わりに「ここ」をそっと示す波紋（かけらが外れていたら戻し方、ひびがあれば長押し）
      const idle = lastTap < 0 ? tDig : Math.min(tAll - lastTap, tAll - lastInput);
      if (state === 'dig') chooseHint(dt, idle > (lastTap < 0 ? 2.2 : 4.5));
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
          const s = makeSlab(p, { t0: 0, big: p.ring === 0, dustAmt: TURN_DUST[turnMode] });
          if (s) { s.ord = ord + R() * 0.3; sprites.list.push(s); }
        }
      }
      if (tState >= cracks.dur && sprites.made >= sprites.polys.length && !sprites.fell) {
        sprites.fell = true;
        const L = sprites.list, U = Wd.U;
        if (turnMode === 'lid') {
          // ふたが「パカッ」と、まるごと外れる
          L.forEach(s => { s.t0 = tState + 0.05; s.mode = 'lid'; s.life = 1.8; s.side = R() < 0.5 ? -1 : 1; });
          AU.lid(); shake = 3;
          AU.chime(0.45, [NOTES[0], NOTES[2], NOTES[4], NOTES[6]], 0.055);
        } else if (turnMode === 'cascade' || turnMode === 'crumble') {
          // 下から（または上から）順にガラガラと滑り落ちる
          L.sort((a, b) => turnMode === 'cascade' ? b.py - a.py : a.py - b.py);
          L.forEach((s, i) => { s.t0 = tState + 0.04 + i * 0.06; s.mode = 'drop'; s.vx = (R() - 0.5) * 60 * U; s.vy = 30 * U; s.life = 1.2; });
          AU.thud(0, true); shake = 8;
          AU.chime(0.8, [NOTES[0], NOTES[2]], 0.045);
        } else if (turnMode === 'side') {
          // 掘った側へ、扉のように倒れていく
          const cx = Math.cos(turnAng), cy = Math.sin(turnAng);
          L.sort((a, b) => ((b.px - Wd.cx) * cx + (b.py - Wd.cy) * cy) - ((a.px - Wd.cx) * cx + (a.py - Wd.cy) * cy));
          L.forEach((s, i) => { s.t0 = tState + 0.05 + i * 0.07; s.vx = cx * (260 + R() * 200) * U; s.vy = cy * (160 + R() * 120) * U - 80 * U; s.vr = cx * (0.8 + R() * 0.8); });
          AU.thud(panOf(Wd.cx + cx * Wd.R), true); shake = 7;
          AU.chime(0.55, [NOTES[0], NOTES[2], NOTES[4]], 0.05);
        } else {
          L.sort((a, b) => a.ord - b.ord);
          L.forEach((s, i) => { s.t0 = tState + 0.05 + i * 0.07 + (s.big ? 0 : 0.12); });
          AU.thud(0, true);
          shake = 7;
          AU.chime(0.55, [NOTES[0], NOTES[2], NOTES[4]], 0.05);
        }
        slabs = slabs.concat(L);
      }
      if (sprites.fell) cracks.alpha = Math.max(0, cracks.alpha - dt * 2.5);
      if (sprites.fell && tState > cracks.dur + (turnMode === 'lid' ? 2.0 : 2.2)) { state = 'clean'; tState = 0; lastTap = tAll; lastInput = tAll; cracks = null; cleanOkT = 0; }
    }
    if (state === 'clean') {
      // 掃除：ほこりを払い、ひびやかけらを直す。きれいになったら（または手が止まったら）余韻へ
      chooseHint(dt, false);
      const done = dmg.pieces.length === 0 && dmg.cracks.length === 0 && dustCov() < 0.1 && scratchSum() < 0.8;
      cleanOkT = done ? cleanOkT + dt : 0;
      const idle = tAll - lastInput;
      if ((cleanOkT > 0.9 && !pointers.size) || (idle > 11 && !pointers.size) || tState > 42) startFinale();
    }
    if (state === 'after') chooseHint(dt, false);
    if (state === 'after' && !museum && tState > 2.4) startMuseum();
    updatePieces(dt);
    updateSpots(dt);
    updateHolds(dt);
    updateMuseum();
    updateStars(dt);
    for (let i = spirals.length - 1; i >= 0; i--) { spirals[i].t += dt; if (spirals[i].t > 2.1) spirals.splice(i, 1); }
    // ときどき、うまっている物がきらっと光る（掘ってみたくなる）
    if (state === 'dig' || state === 'clean' || state === 'after') {
      twinkleT -= dt;
      if (twinkleT <= 0) {
        twinkleT = 3.5 + R() * 4;
        const b = spots.filter(q => q.st === 'buried' || q.st === 'peek');
        if (b.length) { const q = b[(R() * b.length) | 0]; parts.push({ k: 2, x: q.x + (R() - 0.5) * q.size * 0.4, y: q.y + (R() - 0.5) * q.size * 0.4, life: 0, max: 0.6, s: 26 * Wd.U, rot: 0 }); }
      }
    }
    if (state === 'finale' || state === 'after') updateFinale(dt);
    if (state === 'fadeout' && tState > 0.9) startGame(((Wd.seed * 48271) % 2147483647) + 1);

    // 落ちる岩板
    for (const s of slabs) {
      if (!s.started && tState >= s.t0) {
        s.started = true; s.ts = 0;
        if (s.poly) { erase(c1x, grid.g1, s.poly.pts); erase(c2x, grid.g2, s.poly.pts); }
        if (s.dustAmt && s.poly) dustAddPoly(s.poly.pts, s.dustAmt);
        dustSlab(s);
      }
      if (s.started) { s.ts += dt; if (s.ts > s.life) s.done = true; }
    }
    if (slabs.some(s => s.done)) slabs = slabs.filter(s => { if (s.done) { s.sp.width = s.sp.height = 1; s.ed.width = s.ed.height = 1; } return !s.done; });
  }
  function dustSlab(s) {
    const n = s.mode === 'drop' ? 7 : s.big ? 10 : 4;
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
    if (f.tL < 0 && state === 'finale' && tState > 1.45) {
      f.tL = 0;
      // できばえで音と光が変わる
      if (grade.target === 3) AU.chime(0.1, [NOTES[0], NOTES[2], NOTES[4], NOTES[5], NOTES[6]], 0.065);
      else if (grade.target === 2) AU.chime(0.1, [NOTES[0], NOTES[2], NOTES[3], NOTES[5]], 0.06);
      else AU.chime(0.1, [NOTES[0], NOTES[2]], 0.05);
    }
    if (f.tL >= 0) {
      const was = f.tL;
      f.tL += dt;
      if (was < 2.3 && f.tL >= 2.3 && grade.target === 3) {
        // 大成功：化石のまわりに光の輪
        for (let i = 0; i < 14; i++) { const a = i / 14 * TAU, r = F72GEN.outlineAt(Wd.OT, a) * 1.02; parts.push({ k: 2, x: Wd.cx + Math.cos(a) * r, y: Wd.cy + Math.sin(a) * r, life: -i * 0.05, max: 0.9, s: 46 * Wd.U, rot: 0 }); }
      }
      if (was < 1.6 && f.tL >= 1.6 && grade.target === 1) {
        // いまいち：光が当たると、ほこりが「ぷしゅ」と舞う
        AU.pfff();
        for (let i = 0; i < 14; i++) dustAt(Wd.cx + (R() - 0.5) * Wd.R * 1.4, Wd.cy + (R() - 0.5) * Wd.R * 1.4, 1, true);
      }
    }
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
        f.glintT = 0; f.nextGlint = grade.target === 3 ? 0.3 + R() * 0.7 : grade.target === 2 ? 0.6 + R() * 1.6 : 1.5 + R() * 2.5;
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
    // 化石の傷み（継ぎ目・傷・ひび・穴）→ ほこり → 外れたかけら
    drawDamageFlat();
    drawDust();
    drawSpirals();
    drawPieces();
    drawMuseumShelf();

    // 落ちる岩板
    for (const s of slabs) drawSlab(s, k, ox, oy);
    ctx.setTransform(k, 0, 0, k, ox, oy);
    if (cracks) drawCracks(cracks);
    drawJunk();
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
    drawHolds();
    drawBrushes();
    drawStars();
    if (restartBtn.a > 0) { drawCollection(restartBtn.a); drawRestart(); }
    let fade = introA;
    if (state === 'fadeout') fade = ease(tState / 0.85);
    if (fade > 0.001) { ctx.globalAlpha = fade; ctx.fillStyle = '#1a110b'; ctx.fillRect(0, 0, cv.width, cv.height); ctx.globalAlpha = 1; }
  }

  function drawSlab(s, k, ox, oy) {
    const U = Wd.U;
    if (!s.started) return; // まだ壁の一部（シーンに描かれている）
    if (s.mode === 'lid') return drawLid(s, k, ox, oy);
    if (s.mode === 'drop') return drawDrop(s, k, ox, oy);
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

  // ふた：持ち上がって少し揺れ、くるりと返って手前に落ちる
  function drawLid(s, k, ox, oy) {
    const U = Wd.U, t = s.ts;
    const lift = ease(t / 0.4), fly = Math.max(0, t - 0.5);
    const sc = 1 + 0.07 * lift + fly * 0.22;
    const tilt = Math.min(1.5, fly * 2.1), sy = Math.cos(tilt) * sc;
    const dx = fly * 260 * U * s.side, dy = -lift * 16 * U + 0.5 * 2600 * U * fly * fly - fly * 120 * U;
    const rot = Math.sin(t * 32) * 0.015 * (1 - lift) + (t > 0.25 && t < 0.5 ? Math.sin(t * 40) * 0.012 : 0) + fly * 0.5 * s.side;
    const alpha = 1 - sm(1.25, 1.75, t);
    const sa = 0.5 * lift * (1 - sm(0.5, 0.9, t));
    if (sa > 0.01) { ctx.setTransform(k, 0, 0, k, ox, oy); ctx.globalAlpha = sa; ctx.drawImage(s.ed, s.x + lift * 16 * U, s.y + lift * 24 * U); }
    const cx = s.px + dx, cy = s.py + dy, c = Math.cos(rot), sn = Math.sin(rot);
    ctx.setTransform(k * c * sc, k * sn * sc, -k * sn * sy, k * c * sy, ox + cx * k, oy + cy * k);
    ctx.globalAlpha = alpha;
    const th = s.thick * 1.4 * (0.4 + Math.sin(tilt));
    ctx.drawImage(s.ed, s.x - s.px, s.y - s.py + th);
    ctx.drawImage(s.sp, s.x - s.px, s.y - s.py);
    ctx.globalAlpha = alpha * Math.min(0.6, Math.sin(tilt) * 0.6);
    ctx.drawImage(s.ed, s.x - s.px, s.y - s.py);
    ctx.globalAlpha = 1;
  }
  // 滑り落ちる：前に倒れず、そのまま下へずり落ちる
  function drawDrop(s, k, ox, oy) {
    const U = Wd.U, t = s.ts;
    const dy = s.vy * t + 0.5 * 2200 * U * t * t, dx = s.vx * t;
    const rot = s.vr * t * 0.4, tilt = Math.min(0.6, t * 0.8), sy = Math.cos(tilt);
    const alpha = 1 - sm(0.7, 1.15, t);
    const cx = s.px + dx, cy = s.py + dy, c = Math.cos(rot), sn = Math.sin(rot);
    ctx.setTransform(k * c, k * sn, -k * sn * sy, k * c * sy, ox + cx * k, oy + cy * k);
    ctx.globalAlpha = alpha;
    ctx.drawImage(s.ed, s.x - s.px, s.y - s.py + s.thick);
    ctx.drawImage(s.sp, s.x - s.px, s.y - s.py);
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
    let w = ease((tL - 0.3) / 3.4) * 0.8, specI = ease((tL - 0.4) / 1.6) * 0.62 * (BAKE_SPEC / 0.32);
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

  function hintDot(x, y, r, a) {
    const S = view.S;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
    ctx.globalAlpha = 0.3 * a; ctx.strokeStyle = '#2a170a'; ctx.lineWidth = 4 * S; ctx.stroke();
    ctx.globalAlpha = 0.65 * a; ctx.fillStyle = '#fff4e2'; ctx.fill();
    ctx.globalAlpha = 1;
  }
  function drawHint(hn) {
    // 指でトントンと叩くような拍子で、中心が沈み、そこから波紋が広がる（明るい岩でも見えるよう薄い影の縁つき）
    const S = view.S, k = view.k;
    const x = hn.x * k + view.ox, y = hn.y * k + view.oy, t = hn.t;
    const fade = Math.max(0, Math.min(1, t / 0.3, (HINT_DUR - t) / 0.6));
    if (hn.kind === 'hold') {
      // 指を置いたまま：輪がゆっくり満ちる
      const u = clamp((t % 1.6 - 0.2) / 1.1, 0, 1);
      hintDot(x, y, 13 * S, fade);
      ctx.globalAlpha = 0.3 * fade; ctx.strokeStyle = '#2a170a'; ctx.lineWidth = 9 * S;
      ctx.beginPath(); ctx.arc(x, y, 40 * S, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 0.85 * fade; ctx.strokeStyle = '#fff4e2'; ctx.lineWidth = 5 * S; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(x, y, 40 * S, -Math.PI / 2, -Math.PI / 2 + TAU * u); ctx.stroke();
      ctx.globalAlpha = 1;
      return;
    }
    if (hn.kind === 'brush') {
      // ゆっくり左右にこする
      for (let i = 7; i >= 0; i--) {
        const tt = t - i * 0.05, px = x + Math.sin(tt * TAU / 1.5) * 60 * S, py = y + Math.sin(tt * TAU / 0.75) * 6 * S;
        hintDot(px, py, (14 - i * 1.2) * S, fade * (i === 0 ? 1 : 0.35 * (1 - i / 8)));
      }
      return;
    }
    if (hn.kind === 'drag') {
      // かけらを元の場所へ運ぶ
      const x2 = hn.x2 * k + view.ox, y2 = hn.y2 * k + view.oy;
      const u = clamp((t % 1.6 - 0.15) / 1.0, 0, 1), e = ease(u);
      for (let i = 6; i >= 0; i--) {
        const ui = clamp(e - i * 0.05, 0, 1), px = x + (x2 - x) * ui, py = y + (y2 - y) * ui - Math.sin(Math.PI * ui) * 40 * S;
        hintDot(px, py, (15 - i * 1.5) * S, fade * (i === 0 ? 1 : 0.3 * (1 - i / 7)));
      }
      if (u >= 1) {
        const pp = (t % 1.6 - 1.15) / 0.45;
        ctx.globalAlpha = Math.max(0, 1 - pp) * 0.8 * fade; ctx.strokeStyle = '#fff4e2'; ctx.lineWidth = 4 * S;
        ctx.beginPath(); ctx.arc(x2, y2, (18 + 50 * pp) * S, 0, TAU); ctx.stroke(); ctx.globalAlpha = 1;
      }
      return;
    }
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
    if (parts.length || slabs.length || hint || shake || dirty || spirals.length) return true;
    if (busy()) return true;
    if (state === 'after' || dmg.pieces.length || museum) return (frameNo & 1) === 0; // 余韻・揺れるかけらは 30fps で十分
    return false;
  }
  function busy() {
    for (const p of dmg.pieces) if (p.st !== 'rest') return true;
    for (const s of spots) if (s.st === 'pop' || s.st === 'slide' || s.st === 'grab' || s.st === 'museum' || s.react) return true;
    for (const q of pointers.values()) if (q.hold || q.mode !== 'tool' || tAll - q.brushT < 0.3) return true;
    for (const c of dmg.cracks) if (tAll - c.t < 0.2 || c.glue > 0) return true;
    for (const sm of dmg.seams) if (tAll - sm.t < 3) return true;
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
    get mode() { return turnMode; },
    get outcomes() { return outcomes; },
    get stars() { return grade.target; },
    get shownStars() { return grade.shown; },
    get dust() { return dustCov(); },
    get spots() { return spots.map(s => ({ x: s.x, y: s.y, type: s.type, st: s.st, need: s.need, hits: s.hits })); },
    get pieces() { return dmg.pieces.map(p => ({ x: p.x, y: p.y, hx: p.hx, hy: p.hy, st: p.st })); },
    get cracks() { return dmg.cracks.map(c => ({ x: c.x, y: c.y })); },
    get scratches() { return dmg.scratches.length; },
    get scratchSum() { return scratchSum(); },
    get seams() { return dmg.seams.length; },
    get tally() { return tally; },
    get save() { return save; },
    get museum() { return !!museum; },
    get fossil() { return Wd && { F: { W: Wd.F.W, dir: Wd.F.dir, th0: Wd.F.th0, phiMax: Wd.F.phiMax } }; },
    exposed(x, y) { return exposedFossil(x, y); },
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
