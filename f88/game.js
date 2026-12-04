/*
 * f88 感温変色シート (thermochromic liquid-crystal sheet)
 * - 描画は素の Canvas 2D のみ。外部画像・フォント・ライブラリなし。
 * - 3 枚の canvas を重ねる:
 *     bg    : 机(木目)とシートの影。リサイズ時に 1 回だけ描く。
 *     heat  : 低解像度の温度グリッドを色に変換して putImageData。CSS で拡大表示。
 *     gloss : シート表面のツヤ・映り込み・粒子感・ふち。リサイズ時に 1 回だけ描く。
 * - 毎フレームの仕事は「温度グリッドの拡散・冷却」と「変化した範囲だけの色塗り」。
 */
(() => {
  'use strict';

  // ------------------------------------------------------------------
  // 小道具
  // ------------------------------------------------------------------
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const smooth01 = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  // d < 0 が内側。幅 e で 1→0 になめらかに落ちる
  const soft = (d, e) => smooth01(0.5 - d / e);
  const gauss = (t, m, w) => { const z = (t - m) / w; return Math.exp(-z * z); };

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rand = mulberry32((Date.now() & 0xffffff) ^ 0x5a17);

  function makeValueNoise(seed) {
    const r = mulberry32(seed);
    const P = new Float32Array(256 * 256);
    for (let i = 0; i < P.length; i++) P[i] = r();
    return (x, y) => {
      const xi = Math.floor(x), yi = Math.floor(y);
      const xf = x - xi, yf = y - yi;
      const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
      const x0 = xi & 255, x1 = (xi + 1) & 255, y0 = (yi & 255) << 8, y1 = ((yi + 1) & 255) << 8;
      const a = P[y0 + x0], b = P[y0 + x1], c = P[y1 + x0], d = P[y1 + x1];
      return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    };
  }
  const noiseA = makeValueNoise(11);
  const noiseB = makeValueNoise(29);

  // ------------------------------------------------------------------
  // DOM
  // ------------------------------------------------------------------
  const stage = document.getElementById('stage');
  const bgC = document.getElementById('bg');
  const heatC = document.getElementById('heat');
  const glossC = document.getElementById('gloss');
  const fxC = document.getElementById('fx');
  const bgx = bgC.getContext('2d');
  const gx = glossC.getContext('2d');
  const fx = fxC.getContext('2d');
  let hx = heatC.getContext('2d');
  const dbgEl = document.getElementById('dbg');
  const DEBUG = /[?&]debug/.test(location.search);
  if (DEBUG) dbgEl.style.display = 'block';

  // ------------------------------------------------------------------
  // 物理パラメータ（温度 u は 0 = 室温(黒)。0.15 あたりから色が出る）
  // ------------------------------------------------------------------
  const D_PX = 10;          // シート内の熱拡散 (px^2/s)。薄いフィルムなので小さめ
  const COOL_K = 0.055;     // ニュートン冷却 (1/s)
  const COOL_LIN = 0.007;   // 最後に確実に黒へ戻すための線形冷却 (1/s)
  const FINGER_H = 7.5;     // 指が触れている所の熱の移りやすさ (1/s)
  const FINGER_T = 1.45;    // 指の温度
  const HAND_H = 1.9;       // 手のひら（当てている長さで手形の濃さが変わるよう、ゆっくりめ）
  const HAND_T = 1.42;
  const BREATH_T = 0.85;    // 息
  const HOLD_T = 0.28;      // これだけ止まって押していると「手」になる (s)
  const HOLD_T_UNLOCKED = 0.06;
  const SLAP_MIN = 0.55;    // 手をぺたっと置いた最小時間 (s)
  const TAP_MIN = 0.17;     // 指でちょんと触れた最小時間 (s)
  const ANCHOR_Y = 0.45;    // タッチ位置 = 手の中のこの高さ（手首0〜中指先1）

  // --- 改善版で足したもの ---------------------------------------------
  // 熱くしすぎ：これより熱いと液晶がくたびれて、冷めても色が戻りにくくなる（S）
  const OVER = 1.62;
  const S_GROW = 0.6;       // くたびれの進み（OVER を超えた分 × これ / s）
  const S_DECAY = 0.011;    // 室温でのゆっくりした戻り（1 → 0 に約90秒）
  const S_COLD = 3.2;       // 冷やした時の戻り（冷たさ × これ / s）
  // 手を長く当てた跡（M）：冷めてもうっすら手形が残る
  const GHOST_K = 0.24;     // 残った跡が色に効く量
  const M_DECAY = 0.0030;   // 1 → 0 に約5分半
  // 物
  const ICE_T = -0.85, ICE_H = 3.6;     // 氷
  const MUG_H = 2.6;                    // マグの底の輪
  const WATER_T = -0.16, WATER_H = 5.0; // 水たまり（冷たくて、色が出ない）
  const TOWEL_COLD_T = -0.35;           // ぬれたタオル

  // ------------------------------------------------------------------
  // 液晶シートの色（温度→色）
  // ------------------------------------------------------------------
  const STOPS = [
    [-0.20, 9, 9, 11],
    [0.10, 10, 9, 10],
    [0.165, 36, 11, 7],
    [0.23, 96, 22, 8],
    [0.30, 162, 44, 10],
    [0.36, 204, 88, 14],
    [0.42, 218, 150, 24],
    [0.48, 178, 196, 38],
    [0.55, 94, 198, 56],
    [0.63, 32, 184, 86],
    [0.72, 12, 166, 138],
    [0.82, 14, 138, 194],
    [0.94, 26, 92, 214],
    [1.08, 36, 60, 190],
    [1.26, 42, 38, 146],
    [1.48, 32, 24, 98],
    [1.78, 19, 15, 52],
    [2.60, 11, 10, 20],
  ];
  const LUT_N = 1024, U_MIN = -0.2, U_MAX = 2.6;
  const LUT_SCALE = LUT_N / (U_MAX - U_MIN);
  const NVAR = 8;
  const LUT = new Uint32Array(NVAR * LUT_N);
  const LITTLE = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

  function paletteAt(u) {
    if (u <= STOPS[0][0]) return STOPS[0].slice(1);
    for (let i = 1; i < STOPS.length; i++) {
      const b = STOPS[i];
      if (u <= b[0]) {
        const a = STOPS[i - 1];
        const t = smooth01((u - a[0]) / (b[0] - a[0]));
        return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t];
      }
    }
    return STOPS[STOPS.length - 1].slice(1);
  }
  (function buildLUT() {
    for (let v = 0; v < NVAR; v++) {
      const f = 0.87 + 0.26 * (v / (NVAR - 1));
      for (let i = 0; i < LUT_N; i++) {
        const u = U_MIN + (i + 0.5) / LUT_SCALE;
        const c = paletteAt(u);
        const r = clamp(Math.round(c[0] * f), 0, 255);
        const g = clamp(Math.round(c[1] * f), 0, 255);
        const b = clamp(Math.round(c[2] * f), 0, 255);
        LUT[v * LUT_N + i] = LITTLE
          ? ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0
          : ((r << 24) | (g << 16) | (b << 8) | 255) >>> 0;
      }
    }
  })();

  const pack = LITTLE
    ? (r, g, b) => ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0
    : (r, g, b) => ((r << 24) | (g << 16) | (b << 8) | 255) >>> 0;
  const unR = LITTLE ? (c) => c & 255 : (c) => (c >>> 24) & 255;
  const unG = LITTLE ? (c) => (c >>> 8) & 255 : (c) => (c >>> 16) & 255;
  const unB = LITTLE ? (c) => (c >>> 16) & 255 : (c) => (c >>> 8) & 255;

  // ------------------------------------------------------------------
  // レイアウトとグリッド
  // ------------------------------------------------------------------
  let W = 0, H = 0, DPR = 1;
  const sheet = { x: 0, y: 0, w: 0, h: 0, r: 8 };
  // 机の上の、シートの横の置き場（氷の器・マグ・タオル・シール帳）
  const tray = { x: 0, y: 0, w: 0, h: 0, vertical: true };
  let propS = 100;
  let handL = 300, fingerR = 22;
  let gw = 0, gh = 0, cw = 1, ch = 1;
  let U = null, U2 = null, THR = null, VAR = null, img = null, img32 = null;
  let S = null;   // くたびれ（熱くしすぎ）0..1
  let M = null;   // 手形の跡（長く当てた手）0..1
  let TMP = null; // タオルでこする時の作業用
  let sBox = { x0: 0, y0: 0, x1: -1, y1: -1 };
  let mBox = { x0: 0, y0: 0, x1: -1, y1: -1 };
  // いま温度が 0 より大きいセルを囲む箱（x1 < x0 なら空）
  let box = { x0: 0, y0: 0, x1: -1, y1: -1 };
  // このフレームで熱源が触った範囲
  let dirty = { x0: 0, y0: 0, x1: -1, y1: -1 };
  let maxHeat = 0;

  function resetDirty() { dirty.x0 = 1e9; dirty.y0 = 1e9; dirty.x1 = -1; dirty.y1 = -1; }
  function mark(x0, y0, x1, y1) {
    if (x0 < dirty.x0) dirty.x0 = x0;
    if (y0 < dirty.y0) dirty.y0 = y0;
    if (x1 > dirty.x1) dirty.x1 = x1;
    if (y1 > dirty.y1) dirty.y1 = y1;
  }

  function layout() {
    const nW = Math.max(1, window.innerWidth), nH = Math.max(1, window.innerHeight);
    const nD = Math.min(window.devicePixelRatio || 1, 2);
    if (nW === W && nH === H && nD === DPR) return; // 変わっていなければ何もしない
    W = nW; H = nH; DPR = nD;
    const mn = Math.min(W, H);
    const m = Math.round(clamp(mn * 0.032, 10, 40));
    sheet.x = m; sheet.y = m;
    if (W >= H) {
      // 横向き：右側に置き場
      const tw = Math.round(clamp(W * 0.165, 120, 250));
      sheet.w = W - m * 2 - tw; sheet.h = H - m * 2;
      tray.vertical = true;
      tray.x = sheet.x + sheet.w + m * 0.6; tray.y = m; tray.w = W - tray.x - m * 0.4; tray.h = H - m * 2;
    } else {
      const th = Math.round(clamp(H * 0.165, 120, 250));
      sheet.w = W - m * 2; sheet.h = H - m * 2 - th;
      tray.vertical = false;
      tray.x = m; tray.y = sheet.y + sheet.h + m * 0.6; tray.w = W - m * 2; tray.h = H - tray.y - m * 0.4;
    }
    sheet.r = Math.round(clamp(mn * 0.012, 5, 14));
    const smn = Math.min(sheet.w, sheet.h);
    // 実物の5歳児の手（約12cm）に近いが、画面に収まり何枚か置ける大きさ
    handL = clamp(smn * 0.6, 150, 640);
    fingerR = clamp(handL * 0.052, 11, 30);

    for (const c of [bgC, glossC, fxC]) {
      c.width = Math.round(W * DPR); c.height = Math.round(H * DPR);
      c.style.width = W + 'px'; c.style.height = H + 'px';
    }
    layoutTray();
    setupGrid();
    drawBg();
    drawGloss();
    drawStickerBoard();
  }

  let lastAngle = null;
  function orientAngle() {
    if (typeof window.orientation === 'number') return window.orientation;
    if (window.screen && screen.orientation && typeof screen.orientation.angle === 'number') return screen.orientation.angle;
    return null;
  }

  function setupGrid() {
    const cell = Math.max(3, Math.sqrt((sheet.w * sheet.h) / 72000));
    const ngw = Math.max(16, Math.round(sheet.w / cell));
    const ngh = Math.max(16, Math.round(sheet.h / cell));
    const old = U ? { U, S, M, gw, gh, cw, ch, w: gw * cw, h: gh * ch } : null;
    const angle = orientAngle();
    let turn = 0; // 端末を回した角度（反時計回り +90）
    if (old && angle !== null && lastAngle !== null) turn = ((angle - lastAngle) % 360 + 540) % 360 - 180;
    lastAngle = angle;
    gw = ngw; gh = ngh;
    cw = sheet.w / gw; ch = sheet.h / gh;
    U = new Float32Array(gw * gh);
    U2 = new Float32Array(gw * gh);
    S = new Float32Array(gw * gh);
    M = new Float32Array(gw * gh);
    TMP = new Float32Array(gw * gh);
    if (old) {
      // 新しいセル → 古いセルの対応表を作り、温度・くたびれ・手形の跡を引き継ぐ
      const map = new Int32Array(gw * gh).fill(-1);
      if (turn === 90 || turn === -90 || turn === 180 || turn === -180) {
        // 端末を回した：模様はガラスの上の同じ場所に残る（画面の中では回って見える）
        for (let y = 0; y < gh; y++) {
          const ry = (y + 0.5) * ch - sheet.h / 2;
          for (let x = 0; x < gw; x++) {
            const rx = (x + 0.5) * cw - sheet.w / 2;
            let ox, oy;
            if (turn === 90) { ox = -ry; oy = rx; } else if (turn === -90) { ox = ry; oy = -rx; } else { ox = -rx; oy = -ry; }
            const gxo = Math.floor((ox + old.w / 2) / old.cw), gyo = Math.floor((oy + old.h / 2) / old.ch);
            if (gxo >= 0 && gyo >= 0 && gxo < old.gw && gyo < old.gh) map[y * gw + x] = gyo * old.gw + gxo;
          }
        }
      } else {
        // ウィンドウの大きさが変わっただけ：引き伸ばして引き継ぐ
        for (let y = 0; y < gh; y++) {
          const oy = Math.min(old.gh - 1, Math.floor((y + 0.5) * old.gh / gh));
          for (let x = 0; x < gw; x++) {
            const ox = Math.min(old.gw - 1, Math.floor((x + 0.5) * old.gw / gw));
            map[y * gw + x] = oy * old.gw + ox;
          }
        }
      }
      for (let i = 0; i < map.length; i++) {
        const o = map[i];
        if (o >= 0) { U[i] = old.U[o]; S[i] = old.S[o]; M[i] = old.M[o]; }
      }
    } else {
      loadGhost();
    }
    // セルごとのばらつき（マイクロカプセルの個体差）と見る角度による色ずれ
    THR = new Float32Array(gw * gh);
    VAR = new Uint32Array(gw * gh);
    const sx = cw / 4, sy = ch / 4; // 4px 基準でノイズの細かさをそろえる
    for (let y = 0; y < gh; y++) {
      const angle = 0.045 * (0.5 - y / gh);
      for (let x = 0; x < gw; x++) {
        const i = y * gw + x;
        const fine = noiseA(x * sx * 0.45, y * sy * 0.45) - 0.5;
        const broad = noiseB(x * sx * 0.035, y * sy * 0.035) - 0.5;
        THR[i] = fine * 0.04 + broad * 0.06 + (rand() - 0.5) * 0.018 + angle;
        const vv = noiseA(x * sx * 0.9 + 50, y * sy * 0.9 + 50) * 0.75 + rand() * 0.25;
        VAR[i] = clamp(Math.floor(vv * NVAR), 0, NVAR - 1) * LUT_N;
      }
    }
    heatC.width = gw; heatC.height = gh;
    heatC.style.left = sheet.x + 'px';
    heatC.style.top = sheet.y + 'px';
    heatC.style.width = sheet.w + 'px';
    heatC.style.height = sheet.h + 'px';
    heatC.style.borderRadius = sheet.r + 'px';
    hx = heatC.getContext('2d');
    img = hx.createImageData(gw, gh);
    img32 = new Uint32Array(img.data.buffer);
    box = { x0: 0, y0: 0, x1: gw - 1, y1: gh - 1 };
    sBox = { x0: 0, y0: 0, x1: gw - 1, y1: gh - 1 };
    mBox = { x0: 0, y0: 0, x1: gw - 1, y1: gh - 1 };
    renderRegion(0, 0, gw - 1, gh - 1);
    // グリッド座標で焼いた手形・息・模様は作り直せないので捨てる（指の余韻は css px なのでそのまま）
    hands.length = 0;
    breaths.length = 0;
    patterns.length = 0;
    ripples.length = 0;
    resetProps();
  }

  // ------------------------------------------------------------------
  // 机と影（静的）
  // ------------------------------------------------------------------
  function rrPath(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.lineTo(x + w - r, y);
    c.arcTo(x + w, y, x + w, y + r, r);
    c.lineTo(x + w, y + h - r);
    c.arcTo(x + w, y + h, x + w - r, y + h, r);
    c.lineTo(x + r, y + h);
    c.arcTo(x, y + h, x, y + h - r, r);
    c.lineTo(x, y + r);
    c.arcTo(x, y, x + r, y, r);
    c.closePath();
  }

  function drawBg() {
    const c = bgx;
    const r = mulberry32(7);
    c.setTransform(DPR, 0, 0, DPR, 0, 0);
    c.clearRect(0, 0, W, H);
    let g = c.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#d2aa80');
    g.addColorStop(0.55, '#c49b6e');
    g.addColorStop(1, '#b3865a');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);

    // 木目：ゆるく波打つ横方向の帯と線
    const wavy = (y0, amp, f, ph) => {
      c.beginPath();
      for (let x = -20; x <= W + 20; x += 14) {
        const y = y0 + amp * Math.sin(x * f + ph) + amp * 0.35 * Math.sin(x * f * 2.7 + ph * 1.7);
        if (x === -20) c.moveTo(x, y); else c.lineTo(x, y);
      }
    };
    for (let i = 0; i < 26; i++) {
      const y0 = r() * H;
      wavy(y0, 3 + r() * 9, 0.0015 + r() * 0.004, r() * 6.28);
      c.lineWidth = 6 + r() * 18;
      c.strokeStyle = r() < 0.5 ? `rgba(120,72,30,${0.04 + r() * 0.06})` : `rgba(240,205,160,${0.04 + r() * 0.05})`;
      c.stroke();
    }
    for (let i = 0; i < 320; i++) {
      const y0 = r() * H;
      wavy(y0, 2 + r() * 7, 0.002 + r() * 0.006, r() * 6.28);
      c.lineWidth = 0.4 + r() * 1.6;
      c.strokeStyle = `rgba(${90 + r() * 30 | 0},${50 + r() * 20 | 0},${18 + r() * 10 | 0},${0.05 + r() * 0.13})`;
      c.stroke();
    }
    // 導管（小さな点線）
    c.fillStyle = 'rgba(80,45,15,0.18)';
    for (let i = 0; i < 900; i++) {
      c.fillRect(r() * W, r() * H, 1.5 + r() * 4, 0.6 + r() * 0.6);
    }
    // 部屋の明かりのムラ
    g = c.createRadialGradient(W * 0.3, H * 0.15, 0, W * 0.45, H * 0.5, Math.max(W, H) * 0.85);
    g.addColorStop(0, 'rgba(255,240,215,0.16)');
    g.addColorStop(0.6, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(30,15,0,0.28)');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);

    // シートの影（ふんわり＋接地）
    c.save();
    c.shadowColor = 'rgba(45,22,4,0.55)';
    c.shadowBlur = 20 * DPR;
    c.shadowOffsetY = 6 * DPR;
    c.shadowOffsetX = 2 * DPR;
    c.fillStyle = '#0a0a0c';
    rrPath(c, sheet.x, sheet.y, sheet.w, sheet.h, sheet.r);
    c.fill();
    c.restore();
    c.save();
    c.shadowColor = 'rgba(20,10,0,0.7)';
    c.shadowBlur = 2.5 * DPR;
    c.shadowOffsetY = 1 * DPR;
    c.fillStyle = '#0a0a0c';
    rrPath(c, sheet.x, sheet.y, sheet.w, sheet.h, sheet.r);
    c.fill();
    c.restore();
    drawTrayStatic(c);
  }

  // 置き場の動かない物：氷の入ったガラスの器、マグのコースター、タオルの置き場
  function drawTrayStatic(c) {
    const b = homes.bowl;
    c.save();
    // 器の影
    c.fillStyle = 'rgba(40,20,5,0.22)';
    c.beginPath(); c.ellipse(b.x + 4, b.y + 7, b.r * 1.02, b.r * 0.98, 0, 0, Math.PI * 2); c.fill();
    // ガラスの器
    let g = c.createRadialGradient(b.x - b.r * 0.3, b.y - b.r * 0.3, b.r * 0.1, b.x, b.y, b.r);
    g.addColorStop(0, 'rgba(235,248,255,0.55)');
    g.addColorStop(0.8, 'rgba(200,225,240,0.35)');
    g.addColorStop(1, 'rgba(160,195,220,0.6)');
    c.fillStyle = g;
    c.beginPath(); c.arc(b.x, b.y, b.r, 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.75)';
    c.lineWidth = Math.max(2, b.r * 0.06);
    c.beginPath(); c.arc(b.x, b.y, b.r * 0.96, 0, Math.PI * 2); c.stroke();
    c.strokeStyle = 'rgba(120,160,190,0.5)';
    c.lineWidth = 1;
    c.beginPath(); c.arc(b.x, b.y, b.r * 0.86, 0, Math.PI * 2); c.stroke();
    // 中の氷
    const r = mulberry32(5);
    const cubes = [[-0.32, -0.18, 0.4], [0.3, -0.25, -0.3], [-0.05, 0.3, 0.15], [0.12, -0.02, 0.8], [-0.38, 0.22, -0.6]];
    for (const q of cubes) drawIceCube(c, b.x + q[0] * b.r, b.y + q[1] * b.r, iceHalf * (0.62 + r() * 0.15), q[2], 1, 1);
    // ガラスのつや
    c.strokeStyle = 'rgba(255,255,255,0.55)';
    c.lineWidth = Math.max(2, b.r * 0.07);
    c.lineCap = 'round';
    c.beginPath(); c.arc(b.x, b.y, b.r * 0.82, Math.PI * 1.05, Math.PI * 1.4); c.stroke();
    c.restore();

    // コースター（コルク）
    const m = homes.mug;
    c.save();
    c.fillStyle = 'rgba(40,20,5,0.2)';
    c.beginPath(); c.arc(m.x + 2, m.y + 4, mugR * 1.3, 0, Math.PI * 2); c.fill();
    g = c.createRadialGradient(m.x - mugR * 0.4, m.y - mugR * 0.4, 0, m.x, m.y, mugR * 1.3);
    g.addColorStop(0, '#c89a68');
    g.addColorStop(1, '#a87a4c');
    c.fillStyle = g;
    c.beginPath(); c.arc(m.x, m.y, mugR * 1.28, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(90,55,25,0.35)';
    for (let k = 0; k < 90; k++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * mugR * 1.22;
      c.fillRect(m.x + Math.cos(a) * d, m.y + Math.sin(a) * d, 1.2 + r() * 1.5, 1 + r());
    }
    c.strokeStyle = 'rgba(255,235,200,0.35)';
    c.lineWidth = 1;
    c.beginPath(); c.arc(m.x, m.y, mugR * 1.28, Math.PI, Math.PI * 1.6); c.stroke();
    c.restore();

    // タオルの置き場（布のかご）
    const t = homes.towel;
    const ts = towelR * 1.3;
    c.save();
    c.fillStyle = 'rgba(40,20,5,0.18)';
    rrPath(c, t.x - ts + 3, t.y - ts * 0.82 + 5, ts * 2, ts * 1.64, ts * 0.2);
    c.fill();
    c.fillStyle = '#d9c4a0';
    rrPath(c, t.x - ts, t.y - ts * 0.82, ts * 2, ts * 1.64, ts * 0.2);
    c.fill();
    c.strokeStyle = 'rgba(140,105,60,0.5)';
    c.lineWidth = 1;
    for (let k = 1; k < 8; k++) {
      c.beginPath();
      c.moveTo(t.x - ts, t.y - ts * 0.82 + k * ts * 1.64 / 8);
      c.lineTo(t.x + ts, t.y - ts * 0.82 + k * ts * 1.64 / 8);
      c.stroke();
    }
    c.restore();
  }

  // ------------------------------------------------------------------
  // シート表面のツヤと質感（静的）
  // ------------------------------------------------------------------
  function softFill(c, pathFn, color, blur) {
    // 影だけを描いてぼかした形を作る
    const off = 20000;
    c.save();
    c.shadowColor = color;
    c.shadowBlur = blur * DPR;
    c.shadowOffsetX = off * DPR;
    c.shadowOffsetY = 0;
    c.translate(-off, 0);
    pathFn();
    c.fillStyle = '#000';
    c.fill();
    c.restore();
  }

  function drawGloss() {
    const c = gx;
    const r = mulberry32(3);
    const { x, y, w, h } = sheet;
    const mn = Math.min(w, h);
    c.setTransform(DPR, 0, 0, DPR, 0, 0);
    c.clearRect(0, 0, W, H);
    c.save();
    rrPath(c, x, y, w, h, sheet.r);
    c.clip();

    // 全体のほのかな光沢（奥が少し明るい）
    let g = c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, 'rgba(235,240,255,0.050)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.010)');
    g.addColorStop(1, 'rgba(255,255,255,0.022)');
    c.fillStyle = g;
    c.fillRect(x, y, w, h);

    // 窓の映り込み（ぼんやりした四角が2枚）
    const wx = x + w * 0.10, wy = y - h * 0.05, ww = w * 0.36, wh = h * 0.42, sk = w * 0.06;
    const pane = (px, py, pw, ph) => () => {
      c.beginPath();
      c.moveTo(px + sk, py);
      c.lineTo(px + pw + sk, py);
      c.lineTo(px + pw, py + ph);
      c.lineTo(px, py + ph);
      c.closePath();
    };
    const gap = ww * 0.05;
    softFill(c, pane(wx, wy, ww * 0.475, wh), 'rgba(225,235,255,0.075)', mn * 0.05);
    softFill(c, pane(wx + ww * 0.475 + gap, wy, ww * 0.475, wh), 'rgba(225,235,255,0.065)', mn * 0.05);
    // 窓の上の方は少し強い
    softFill(c, pane(wx + ww * 0.05, wy, ww * 0.85, wh * 0.45), 'rgba(240,245,255,0.04)', mn * 0.08);

    // 天井の照明のにじみ
    g = c.createRadialGradient(x + w * 0.78, y + h * 0.12, 0, x + w * 0.78, y + h * 0.12, mn * 0.28);
    g.addColorStop(0, 'rgba(255,250,240,0.10)');
    g.addColorStop(0.35, 'rgba(255,250,240,0.035)');
    g.addColorStop(1, 'rgba(255,250,240,0)');
    c.fillStyle = g;
    c.fillRect(x, y, w, h);

    // フィルムのゆるいうねり（細長い淡い光）
    for (let i = 0; i < 7; i++) {
      const cx = x + w * (0.1 + r() * 0.8), cy = y + h * (0.15 + r() * 0.75);
      const rx = mn * (0.25 + r() * 0.35), ry = rx * (0.12 + r() * 0.12);
      const rot = -0.25 + r() * 0.5;
      softFill(c, () => { c.beginPath(); c.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2); }, `rgba(255,255,255,${0.014 + r() * 0.016})`, ry * 1.6);
    }
    // 手前側のごく淡い暗がり
    g = c.createLinearGradient(0, y + h * 0.6, 0, y + h);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.10)');
    c.fillStyle = g;
    c.fillRect(x, y, w, h);

    // 細かな粒子（マット感）
    const tile = document.createElement('canvas');
    const ts = 192;
    tile.width = ts; tile.height = ts;
    const tc = tile.getContext('2d');
    const id = tc.createImageData(ts, ts);
    const d = id.data;
    for (let i = 0; i < ts * ts; i++) {
      const q = r();
      const o = i * 4;
      if (q < 0.10) { d[o] = d[o + 1] = d[o + 2] = 255; d[o + 3] = 6 + r() * 14; }
      else if (q > 0.93) { d[o] = d[o + 1] = d[o + 2] = 0; d[o + 3] = 18 + r() * 30; }
    }
    tc.putImageData(id, 0, 0);
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0); // デバイスピクセル単位で敷き詰める
    c.fillStyle = c.createPattern(tile, 'repeat');
    c.beginPath();
    rrPath(c, x * DPR, y * DPR, w * DPR, h * DPR, sheet.r * DPR);
    c.fill();
    c.restore();

    // ほこりと細いすり傷
    for (let i = 0; i < 16; i++) {
      c.fillStyle = `rgba(255,255,255,${0.05 + r() * 0.12})`;
      c.beginPath();
      c.arc(x + r() * w, y + r() * h, 0.4 + r() * 0.9, 0, Math.PI * 2);
      c.fill();
    }
    for (let i = 0; i < 5; i++) {
      const sx0 = x + r() * w, sy0 = y + r() * h;
      const len = mn * (0.05 + r() * 0.12), ang = r() * Math.PI;
      c.beginPath();
      c.moveTo(sx0, sy0);
      c.quadraticCurveTo(sx0 + Math.cos(ang) * len * 0.5 + (r() - 0.5) * 8, sy0 + Math.sin(ang) * len * 0.5 + (r() - 0.5) * 8,
        sx0 + Math.cos(ang) * len, sy0 + Math.sin(ang) * len);
      c.lineWidth = 0.5;
      c.strokeStyle = `rgba(255,255,255,${0.03 + r() * 0.035})`;
      c.stroke();
    }

    // ふち：透明フィルムのはみ出しとエッジの光
    c.lineWidth = 3;
    rrPath(c, x + 1.5, y + 1.5, w - 3, h - 3, Math.max(1, sheet.r - 1.5));
    c.strokeStyle = 'rgba(255,255,255,0.035)';
    c.stroke();
    c.restore();

    g = c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, 'rgba(255,255,255,0.30)');
    g.addColorStop(0.08, 'rgba(255,255,255,0.10)');
    g.addColorStop(1, 'rgba(255,255,255,0.05)');
    c.lineWidth = 1;
    rrPath(c, x + 0.5, y + 0.5, w - 1, h - 1, sheet.r);
    c.strokeStyle = g;
    c.stroke();
  }

  // ------------------------------------------------------------------
  // 熱源：指（円）
  // ------------------------------------------------------------------
  // px,py: シート内座標 (css px)。amt: H*dt。T: 指の温度
  function applyFinger(px, py, r, amt, T) {
    const gxc = px / cw - 0.5, gyc = py / ch - 0.5;
    const R = r * 1.3;
    const x0 = Math.max(0, Math.floor(gxc - R / cw)), x1 = Math.min(gw - 1, Math.ceil(gxc + R / cw));
    const y0 = Math.max(0, Math.floor(gyc - R / ch)), y1 = Math.min(gh - 1, Math.ceil(gyc + R / ch));
    if (x1 < x0 || y1 < y0) return;
    mark(x0, y0, x1, y1);
    const inv = 1 / r;
    for (let y = y0; y <= y1; y++) {
      const dy = (y - gyc) * ch * inv;
      const dy2 = dy * dy;
      const row = y * gw;
      for (let x = x0; x <= x1; x++) {
        const dx = (x - gxc) * cw * inv;
        const d2 = dx * dx + dy2;
        if (d2 >= 1.69) continue;
        const d = Math.sqrt(d2);
        const c = d < 0.5 ? 1 : 1 - smooth01((d - 0.5) / 0.8);
        let k = amt * c;
        if (k > 1) k = 1;
        const i = row + x;
        U[i] += k * (T * (0.6 + 0.4 * c) - U[i]);
      }
    }
  }

  // ------------------------------------------------------------------
  // 熱源：手のひら（形をグリッド上にあらかじめ焼いておく）
  // ------------------------------------------------------------------
  // 右手・手のひら側を下にして上から見た形。x<0 が親指側。単位は手の長さ。
  const FINGERS = [
    // bx, by: 指の付け根 / ang: 0=まっすぐ上, 負=親指側へ / len, w(半径)
    { bx: -0.128, by: 0.505, ang: -9, len: 0.385, w: 0.047 },  // 人さし指
    { bx: -0.040, by: 0.530, ang: -1.5, len: 0.435, w: 0.050 }, // 中指
    { bx: 0.050, by: 0.512, ang: 7, len: 0.400, w: 0.047 },    // 薬指
    { bx: 0.132, by: 0.468, ang: 17, len: 0.315, w: 0.041 },   // 小指
  ];
  const THUMB = { bx: -0.150, by: 0.215, ang: -50, len: 0.345, w: 0.054 };
  const PALM = [
    // cx, cy, rx, ry, rot(deg), 接触の強さ
    [-0.100, 0.185, 0.100, 0.150, 22, 0.94], // 親指のつけね（母指球）
    [0.134, 0.225, 0.072, 0.170, -4, 0.86],  // 小指側（小指球）
    [0.018, 0.088, 0.112, 0.060, 0, 0.72],   // 手首寄りのかかと
    [-0.006, 0.305, 0.178, 0.150, 0, 0.26],  // 手のひらのくぼみ
    [-0.128, 0.448, 0.062, 0.052, -8, 0.90], // 指の付け根のふくらみ
    [-0.040, 0.468, 0.062, 0.052, 0, 0.92],
    [0.050, 0.452, 0.060, 0.050, 6, 0.90],
    [0.128, 0.414, 0.052, 0.050, 15, 0.84],
    [-0.005, 0.432, 0.190, 0.060, 3, 0.50],  // 付け根の帯
  ].map(p => {
    const a = p[4] * Math.PI / 180;
    const mr = Math.min(p[2], p[3]);
    const far = 1 + 0.16 / mr;
    return { cx: p[0], cy: p[1], irx2: 1 / (p[2] * p[2]), iry2: 1 / (p[3] * p[3]), cos: Math.cos(a), sin: Math.sin(a), c: p[5], mr, far2: far * far };
  });

  function fingerProfile(t) {
    let c = 0.52 + 0.06 * t;
    c -= 0.24 * gauss(t, 0.05, 0.035);  // 付け根のしわ
    c -= 0.26 * gauss(t, 0.43, 0.035);  // 第2関節
    c -= 0.22 * gauss(t, 0.705, 0.03);  // 第1関節
    return Math.max(c, gauss(t, 0.875, 0.105)); // 指先のはら
  }
  function thumbProfile(t) {
    let c = 0.5;
    c -= 0.22 * gauss(t, 0.50, 0.04);
    return Math.max(c, gauss(t, 0.82, 0.13));
  }

  function buildHandStamp(ax, ay, side, rot, scale) {
    const L = handL * scale;
    const cr = Math.cos(rot), sr = Math.sin(rot);
    const spread = 0.75 + rand() * 0.6;
    const digits = FINGERS.map(f => mkDigit(f, f.ang * spread + (rand() - 0.5) * 4, 0.97 + rand() * 0.06, 0.88 + rand() * 0.16, fingerProfile));
    digits.push(mkDigit(THUMB, THUMB.ang + (rand() - 0.5) * 14, 0.95 + rand() * 0.08, 0.85 + rand() * 0.2, thumbProfile));
    const palmPress = PALM.map(() => 0.9 + rand() * 0.15);

    // 手の範囲（ローカル）→ 画面
    let mnx = 1e9, mny = 1e9, mxx = -1e9, mxy = -1e9;
    for (const [lx, ly] of [[-0.42, -0.08], [0.40, -0.08], [-0.42, 1.06], [0.40, 1.06], [-0.42, 0.5], [0.40, 0.5]]) {
      const sxl = lx * L * side, syl = -(ly - ANCHOR_Y) * L;
      const sx = ax + sxl * cr - syl * sr, sy = ay + sxl * sr + syl * cr;
      if (sx < mnx) mnx = sx; if (sx > mxx) mxx = sx;
      if (sy < mny) mny = sy; if (sy > mxy) mxy = sy;
    }
    const gx0 = Math.max(0, Math.floor(mnx / cw)), gx1 = Math.min(gw - 1, Math.ceil(mxx / cw));
    const gy0 = Math.max(0, Math.floor(mny / ch)), gy1 = Math.min(gh - 1, Math.ceil(mxy / ch));
    if (gx1 < gx0 || gy1 < gy0) return null;
    const w = gx1 - gx0 + 1, h = gy1 - gy0 + 1;
    const C = new Float32Array(w * h);
    const invL = 1 / L;
    const EDGE = 0.034;
    const nOff = rand() * 200;
    for (let j = 0; j < h; j++) {
      const sy = (gy0 + j + 0.5) * ch - ay;
      for (let i = 0; i < w; i++) {
        const sx = (gx0 + i + 0.5) * cw - ax;
        const sxl = sx * cr + sy * sr, syl = -sx * sr + sy * cr;
        const lx = sxl * invL * side, ly = ANCHOR_Y - syl * invL;
        let best = 0, minD = 1e9;
        for (let k = 0; k < PALM.length; k++) {
          const e = PALM[k];
          const dx = lx - e.cx, dy = ly - e.cy;
          const ex = dx * e.cos + dy * e.sin, ey = -dx * e.sin + dy * e.cos;
          const q2 = (ex * ex) * e.irx2 + (ey * ey) * e.iry2;
          if (q2 > e.far2) continue; // 遠い（ふちの温もりにも効かない）
          const d = (Math.sqrt(q2) - 1) * e.mr;
          if (d < minD) minD = d;
          if (d < EDGE) {
            const v = e.c * palmPress[k] * soft(d, EDGE);
            if (v > best) best = v;
          }
        }
        for (let k = 0; k < digits.length; k++) {
          const f = digits[k];
          const dx = lx - f.bx, dy = ly - f.by;
          const t = dx * f.dx + dy * f.dy;
          const tc = t < 0 ? 0 : t > f.seg ? f.seg : t;
          const px = dx - f.dx * tc, py = dy - f.dy * tc;
          const dd = px * px + py * py;
          if (dd > f.far2) continue;
          const tn = clamp(t / f.len, 0, 1);
          const rr = f.w * (1.04 - 0.1 * tn);
          const d = Math.sqrt(dd) - rr;
          if (d < minD) minD = d;
          if (d < rr) {
            const v = f.press * f.prof(tn) * soft(d + rr * 0.22, rr * 0.75);
            if (v > best) best = v;
          }
        }
        // 手のまわりの空気もほんのり温まる
        if (minD > -0.02) {
          const halo = 0.075 * Math.exp(-Math.max(0, minD) / 0.04);
          if (halo > best) best = halo;
        }
        const n = 0.84 + 0.16 * noiseB((gx0 + i) * cw * 0.09 + nOff, (gy0 + j) * ch * 0.09);
        C[j * w + i] = best * n;
      }
    }
    return { x0: gx0, y0: gy0, w, h, C };
  }
  function mkDigit(f, angDeg, lenK, press, prof) {
    const a = angDeg * Math.PI / 180;
    const len = f.len * lenK;
    const far = f.w * 1.04 + 0.16;
    return { bx: f.bx, by: f.by, dx: Math.sin(a), dy: Math.cos(a), len, seg: Math.max(0, len - f.w), w: f.w, press, prof, far2: far * far };
  }

  // 接触の強さ c が大きいところほど、熱源の温度 T に近づく
  function applyStamp(st, amt, T, base) {
    const slope = T * (1 - base), off = T * base;
    mark(st.x0, st.y0, st.x0 + st.w - 1, st.y0 + st.h - 1);
    const C = st.C, w = st.w;
    for (let j = 0; j < st.h; j++) {
      const row = (st.y0 + j) * gw + st.x0;
      const crow = j * w;
      for (let i = 0; i < w; i++) {
        const c = C[crow + i];
        if (c < 0.004) continue;
        let k = amt * c;
        if (k > 1) k = 1;
        const idx = row + i;
        U[idx] += k * (off + slope * c - U[idx]);
      }
    }
  }

  // ------------------------------------------------------------------
  // 熱源：氷（角の丸い四角）・マグの底（輪）・タオル（こすってにじませる）
  // ------------------------------------------------------------------
  // 返り値：触れる前の、まん中あたりの平均温度（溶け方・消しゴムの判定に使う）
  // iceWarm / iceCells：氷のふちを含めて、色が出ていたセルの数（消しゴムの判定）
  let iceCells = 0, iceWarm = 0;
  function applyIce(px, py, hs, rot, amt, T) {
    const e = hs * 0.4;
    const R = (hs + e) * 1.42;
    const gxc = px / cw - 0.5, gyc = py / ch - 0.5;
    const x0 = Math.max(0, Math.floor(gxc - R / cw)), x1 = Math.min(gw - 1, Math.ceil(gxc + R / cw));
    const y0 = Math.max(0, Math.floor(gyc - R / ch)), y1 = Math.min(gh - 1, Math.ceil(gyc + R / ch));
    if (x1 < x0 || y1 < y0) return 0;
    mark(x0, y0, x1, y1);
    const cr = Math.cos(rot), sr = Math.sin(rot);
    const rr = hs * 0.32;
    let sum = 0, n = 0;
    iceCells = 0; iceWarm = 0;
    for (let y = y0; y <= y1; y++) {
      const dy = (y - gyc) * ch;
      const row = y * gw;
      for (let x = x0; x <= x1; x++) {
        const dx = (x - gxc) * cw;
        const lx = Math.abs(dx * cr + dy * sr), ly = Math.abs(-dx * sr + dy * cr);
        const qx = lx - (hs - rr), qy = ly - (hs - rr);
        const d = Math.hypot(qx > 0 ? qx : 0, qy > 0 ? qy : 0) + Math.min(Math.max(qx, qy), 0) - rr;
        if (d >= e) continue;
        const i = row + x;
        if (d < -hs * 0.3) { sum += U[i]; n++; }
        const c = d <= 0 ? 1 : 1 - smooth01(d / e);
        if (c > 0.2) { iceCells++; if (U[i] > 0.3) iceWarm++; }
        let k = amt * c;
        if (k > 1) k = 1;
        U[i] += k * (T - U[i]);
      }
    }
    return n ? sum / n : 0;
  }

  // マグの底：輪の所がいちばん強く当たり、内側は少し浮いている
  function applyRing(px, py, rIn, rOut, amt, T) {
    const hw = (rOut - rIn) / 2, mid = (rIn + rOut) / 2;
    const R = rOut + hw * 1.6;
    const gxc = px / cw - 0.5, gyc = py / ch - 0.5;
    const x0 = Math.max(0, Math.floor(gxc - R / cw)), x1 = Math.min(gw - 1, Math.ceil(gxc + R / cw));
    const y0 = Math.max(0, Math.floor(gyc - R / ch)), y1 = Math.min(gh - 1, Math.ceil(gyc + R / ch));
    if (x1 < x0 || y1 < y0) return 0;
    mark(x0, y0, x1, y1);
    let sum = 0, n = 0;
    for (let y = y0; y <= y1; y++) {
      const dy = (y - gyc) * ch;
      const row = y * gw;
      for (let x = x0; x <= x1; x++) {
        const dx = (x - gxc) * cw;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d > R) continue;
        const ring = 1 - smooth01((Math.abs(d - mid) - hw * 0.55) / (hw * 1.05));
        const c = d < mid ? Math.max(ring, 0.3) : ring;
        if (c < 0.01) continue;
        const i = row + x;
        if (ring > 0.9) { sum += U[i]; n++; }
        let k = amt * c;
        if (k > 1) k = 1;
        U[i] += k * (T * (0.35 + 0.65 * c) - U[i]);
      }
    }
    return n ? sum / n : 0;
  }

  // シート内座標の1点の温度
  function heatAt(px, py) {
    const x = clamp((px / cw) | 0, 0, gw - 1), y = clamp((py / ch) | 0, 0, gh - 1);
    return U[y * gw + x];
  }
  function stuckAt(px, py) {
    const x = clamp((px / cw) | 0, 0, gw - 1), y = clamp((py / ch) | 0, 0, gh - 1);
    return S[y * gw + x];
  }

  // タオル：動かした向きに色を引きずってにじませる。ぬれていると冷たい筋が残る
  // 返り値：こする前に色が出ていたセルの割合（まん中あたり）
  function towelWipe(px, py, mvx, mvy, r, wet, dt) {
    const gxc = px / cw - 0.5, gyc = py / ch - 0.5;
    const sh = Math.min(r * 0.5, Math.hypot(mvx, mvy));
    const ml = Math.hypot(mvx, mvy) || 1;
    const sx = (mvx / ml) * sh / cw, sy = (mvy / ml) * sh / ch; // セル単位の引きずり量
    const pad = Math.ceil(Math.max(Math.abs(sx), Math.abs(sy))) + 2;
    const x0 = Math.max(0, Math.floor(gxc - r / cw)), x1 = Math.min(gw - 1, Math.ceil(gxc + r / cw));
    const y0 = Math.max(0, Math.floor(gyc - r / ch)), y1 = Math.min(gh - 1, Math.ceil(gyc + r / ch));
    if (x1 < x0 || y1 < y0) return 0;
    const cx0 = Math.max(0, x0 - pad), cx1 = Math.min(gw - 1, x1 + pad);
    const cy0 = Math.max(0, y0 - pad), cy1 = Math.min(gh - 1, y1 + pad);
    for (let y = cy0; y <= cy1; y++) {
      const row = y * gw;
      for (let x = cx0; x <= cx1; x++) TMP[row + x] = U[row + x];
    }
    mark(x0, y0, x1, y1);
    const smear = 0.42 * (1 - wet * 0.4);
    const coldK = wet > 0.55 ? Math.min(1, 4.5 * dt * (wet - 0.45) * 2) : 0;
    const wipeM = (1.1 - wet * 0.5) * dt;
    let sum = 0, n = 0;
    const inv = 1 / r;
    for (let y = y0; y <= y1; y++) {
      const dy = ((y - gyc) * ch) * inv;
      const row = y * gw;
      for (let x = x0; x <= x1; x++) {
        const dx = ((x - gxc) * cw) * inv;
        const d2 = dx * dx + dy * dy;
        if (d2 >= 1) continue;
        const c = 1 - smooth01((Math.sqrt(d2) - 0.45) / 0.55);
        const i = row + x;
        if (d2 < 0.5) { n++; if (TMP[i] > 0.25) sum++; }
        // 上流（動いてきた方）の色を引きずる
        let fxp = x - sx, fyp = y - sy;
        fxp = clamp(fxp, cx0, cx1 - 0.001); fyp = clamp(fyp, cy0, cy1 - 0.001);
        const ix = fxp | 0, iy = fyp | 0, tx = fxp - ix, ty = fyp - iy;
        const j = iy * gw + ix;
        const ix1 = ix < cx1 ? 1 : 0, iy1 = iy < cy1 ? gw : 0;
        const a = TMP[j] + (TMP[j + ix1] - TMP[j]) * tx;
        const b = TMP[j + iy1] + (TMP[j + iy1 + ix1] - TMP[j + iy1]) * tx;
        const smp = a + (b - a) * ty;
        let v = U[i] + c * smear * (smp - U[i]);
        if (coldK > 0) v += c * coldK * (TOWEL_COLD_T - v);
        U[i] = v;
        if (M[i] > 0) { const m = M[i] - c * wipeM; M[i] = m > 0 ? m : 0; }
      }
    }
    return n ? sum / n : 0;
  }

  // ちょんちょんと一定のリズムでたたくと、水の波紋のような輪が広がる
  function stepRipples(dt) {
    for (let i = ripples.length - 1; i >= 0; i--) {
      const rp = ripples[i];
      const age = now - rp.t0;
      let alive = false;
      for (let k = 0; k < 4; k++) {
        const ta = age - k * 0.2;
        if (ta > 0.16) continue;
        alive = true;
        if (ta < 0) continue;
        const rad = fingerR * (1.6 + 1.45 * k) * rp.size;
        const str = (1 - 0.2 * k) * rp.power;
        const steps = Math.max(12, Math.ceil((Math.PI * 2 * rad) / (fingerR * 0.35)));
        const amt = 9 * dt * str;
        for (let s = 0; s < steps; s++) {
          const a = (s / steps) * Math.PI * 2;
          applyFinger(rp.x + Math.cos(a) * rad, rp.y + Math.sin(a) * rad, fingerR * 0.42, amt, 1.05);
        }
      }
      if (!alive) ripples.splice(i, 1);
    }
  }

  // 冷たい物と熱い物を同時に置くと、その間に模様ができる
  // kind: 'stripe'（しましま）/'swirl'（うずまき）/'spots'（まだら）
  function buildPatternStamp(kind, cx, cy, ax, ay, R, holes) {
    const gx0 = Math.max(0, Math.floor((cx - R) / cw)), gx1 = Math.min(gw - 1, Math.ceil((cx + R) / cw));
    const gy0 = Math.max(0, Math.floor((cy - R) / ch)), gy1 = Math.min(gh - 1, Math.ceil((cy + R) / ch));
    if (gx1 < gx0 || gy1 < gy0) return null;
    const w = gx1 - gx0 + 1, h = gy1 - gy0 + 1;
    const C = new Float32Array(w * h);
    const lam = Math.max(fingerR * 1.7, R * 0.2);
    const o = rand() * 300;
    for (let j = 0; j < h; j++) {
      const py = (gy0 + j + 0.5) * ch;
      for (let i = 0; i < w; i++) {
        const px = (gx0 + i + 0.5) * cw;
        const dx = px - cx, dy = py - cy;
        const rr = Math.sqrt(dx * dx + dy * dy);
        if (rr > R) continue;
        const along = dx * ax + dy * ay, across = -dx * ay + dy * ax;
        const n = noiseA(px * 0.02 + o, py * 0.02);
        let v;
        if (kind === 'stripe') {
          // 境目にそった、ゆらゆらのしま
          const s = Math.sin((along / lam) * Math.PI * 2 + (n - 0.5) * 2.4 + Math.sin(across / (lam * 1.6)) * 0.9);
          v = smooth01((s + 0.15) / 0.7);
        } else if (kind === 'swirl') {
          const th = Math.atan2(across, along);
          const s = Math.sin(th * 2 + (rr / lam) * Math.PI * 1.6 + (n - 0.5) * 1.2);
          v = smooth01((s + 0.1) / 0.7);
        } else {
          // まだら（ひょうの模様のような輪っかの点）
          const m = noiseB(px / (lam * 0.75) + o, py / (lam * 0.75));
          const ringy = gauss(m, 0.68, 0.07);
          const dot = smooth01((m - 0.74) / 0.06) * 0.55;
          v = Math.max(ringy, dot);
        }
        let fall = 1 - smooth01((rr / R - 0.5) / 0.5);
        for (const hl of holes) {
          const hd = Math.hypot(px - hl[0], py - hl[1]);
          fall *= smooth01((hd - hl[2]) / (hl[2] * 0.6 + 4));
        }
        C[j * w + i] = v * fall;
      }
    }
    return { x0: gx0, y0: gy0, w, h, C };
  }

  // ------------------------------------------------------------------
  // 拡散・冷却・描画
  // ------------------------------------------------------------------
  // 1フレームの集計（失敗・終わり方の判定に使う）
  const sweep = {
    colored: 0, stuck: 0, hotN: 0, hotX: 0, hotY: 0,
    fixN: 0, fixX: 0, fixY: 0, minHeat: 0,
  };
  function diffuseAndCool(dt) {
    let x0 = Math.min(box.x0, dirty.x0, sBox.x0), y0 = Math.min(box.y0, dirty.y0, sBox.y0);
    let x1 = Math.max(box.x1, dirty.x1, sBox.x1), y1 = Math.max(box.y1, dirty.y1, sBox.y1);
    // 空の箱（x1 < x0）は無視して合わせる
    {
      let ax0 = 1e9, ay0 = 1e9, ax1 = -1, ay1 = -1;
      for (const bb of [box, dirty, sBox]) {
        if (bb.x1 < bb.x0 || bb.y1 < bb.y0) continue;
        if (bb.x0 < ax0) ax0 = bb.x0; if (bb.y0 < ay0) ay0 = bb.y0;
        if (bb.x1 > ax1) ax1 = bb.x1; if (bb.y1 > ay1) ay1 = bb.y1;
      }
      x0 = ax0; y0 = ay0; x1 = ax1; y1 = ay1;
    }
    sweep.colored = 0; sweep.stuck = 0; sweep.hotN = 0; sweep.hotX = 0; sweep.hotY = 0;
    sweep.fixN = 0; sweep.fixX = 0; sweep.fixY = 0; sweep.minHeat = 0;
    if (x1 < x0 || y1 < y0) { maxHeat = 0; return null; }
    x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1);
    x1 = Math.min(gw - 1, x1 + 1); y1 = Math.min(gh - 1, y1 + 1);

    const a = D_PX * dt / (cw * ch);
    const cool = 1 - COOL_K * dt;
    const lin = COOL_LIN * dt;
    const sg = S_GROW * dt, sd = S_DECAY * dt, sc = S_COLD * dt;
    let nx0 = gw, ny0 = gh, nx1 = -1, ny1 = -1, mh = 0, ml = 0;
    let sx0 = gw, sy0 = gh, sx1 = -1, sy1 = -1;
    let colored = 0, stuck = 0, hotN = 0, hotX = 0, hotY = 0, fixN = 0, fixX = 0, fixY = 0;
    for (let y = y0; y <= y1; y++) {
      const row = y * gw;
      const up = y > 0 ? row - gw : row;
      const dn = y < gh - 1 ? row + gw : row;
      let rowHot = false, rx0 = gw, rx1 = -1;
      let rowS = false, qx0 = gw, qx1 = -1;
      for (let x = x0; x <= x1; x++) {
        const i = row + x;
        const c = U[i];
        const l = x > 0 ? U[i - 1] : c;
        const r = x < gw - 1 ? U[i + 1] : c;
        let v = (c + a * (l + r + U[up + x] + U[dn + x] - 4 * c)) * cool;
        if (v > lin) v -= lin; else if (v < -lin) v += lin; else v = 0;
        if (v > -0.0005 && v < 0.0005) v = 0;
        else {
          rowHot = true;
          if (x < rx0) rx0 = x;
          rx1 = x;
          if (v > mh) mh = v;
          if (v < ml) ml = v;
          const vv = v + THR[i];
          if (vv > 0.2 && vv < 1.55) colored++;
        }
        U2[i] = v;
        // くたびれ：熱すぎると増え、冷やすと早く戻る
        let s = S[i];
        if (v > OVER) {
          s += (v - OVER) * sg;
          if (s > 1) s = 1;
          hotN++; hotX += x; hotY += y;
        } else if (s > 0) {
          if (v < -0.03) {
            if (s > 0.12) { fixN++; fixX += x; fixY += y; }
            s -= sd - v * sc;
          } else s -= sd;
          if (s < 0) s = 0;
        }
        if (s > 0) {
          S[i] = s;
          rowS = true;
          if (x < qx0) qx0 = x;
          qx1 = x;
          if (s > 0.3) stuck++;
        } else S[i] = 0;
      }
      if (rowHot) {
        if (rx0 < nx0) nx0 = rx0;
        if (rx1 > nx1) nx1 = rx1;
        if (y < ny0) ny0 = y;
        ny1 = y;
      }
      if (rowS) {
        if (qx0 < sx0) sx0 = qx0;
        if (qx1 > sx1) sx1 = qx1;
        if (y < sy0) sy0 = y;
        sy1 = y;
      }
    }
    for (let y = y0; y <= y1; y++) {
      const e = y * gw + x1;
      for (let i = y * gw + x0; i <= e; i++) U[i] = U2[i];
    }
    box.x0 = nx0; box.y0 = ny0; box.x1 = nx1; box.y1 = ny1;
    sBox.x0 = sx0; sBox.y0 = sy0; sBox.x1 = sx1; sBox.y1 = sy1;
    maxHeat = mh;
    sweep.colored = colored; sweep.stuck = stuck; sweep.minHeat = ml;
    sweep.hotN = hotN; sweep.hotX = hotN ? hotX / hotN : 0; sweep.hotY = hotN ? hotY / hotN : 0;
    sweep.fixN = fixN; sweep.fixX = fixN ? fixX / fixN : 0; sweep.fixY = fixN ? fixY / fixN : 0;
    return [x0, y0, x1, y1];
  }

  // 手形の跡（M）はゆっくりなので 0.25 秒ごとにまとめて減らす
  function decayGhost(dt) {
    if (mBox.x1 < mBox.x0) return null;
    const d = M_DECAY * dt;
    let nx0 = gw, ny0 = gh, nx1 = -1, ny1 = -1;
    for (let y = mBox.y0; y <= mBox.y1; y++) {
      const row = y * gw;
      let any = false;
      for (let x = mBox.x0; x <= mBox.x1; x++) {
        const i = row + x;
        let m = M[i];
        if (m <= 0) continue;
        const u = U[i];
        // 冷やすと跡も消えやすい
        m -= u < -0.05 ? d - u * 0.9 * dt : d;
        if (m <= 0) { M[i] = 0; continue; }
        M[i] = m;
        any = true;
        if (x < nx0) nx0 = x;
        if (x > nx1) nx1 = x;
      }
      if (any) { if (y < ny0) ny0 = y; ny1 = y; }
    }
    const reg = [mBox.x0, mBox.y0, mBox.x1, mBox.y1];
    mBox.x0 = nx0; mBox.y0 = ny0; mBox.x1 = nx1; mBox.y1 = ny1;
    return reg;
  }
  function markGhost(x0, y0, x1, y1) {
    if (mBox.x1 < mBox.x0) { mBox.x0 = x0; mBox.y0 = y0; mBox.x1 = x1; mBox.y1 = y1; return; }
    if (x0 < mBox.x0) mBox.x0 = x0; if (y0 < mBox.y0) mBox.y0 = y0;
    if (x1 > mBox.x1) mBox.x1 = x1; if (y1 > mBox.y1) mBox.y1 = y1;
  }

  // くたびれた所の色：牛乳を混ぜたような、くもった青むらさき。角度でうっすら虹色
  function renderRegion(x0, y0, x1, y1) {
    for (let y = y0; y <= y1; y++) {
      const row = y * gw;
      for (let x = x0; x <= x1; x++) {
        const i = row + x;
        let idx = ((U[i] + THR[i] + M[i] * GHOST_K - U_MIN) * LUT_SCALE) | 0;
        if (idx < 0) idx = 0; else if (idx >= LUT_N) idx = LUT_N - 1;
        let col = LUT[VAR[i] + idx];
        const s = S[i];
        if (s > 0.06) {
          const w = s > 0.7 ? 0.88 : 0.88 * smooth01((s - 0.06) / 0.64);
          const t = THR[i] * 9;
          const r0 = 128 + t * 30, g0 = 126 - t * 12, b0 = 156 + t * 14;
          const r = unR(col), g = unG(col), b = unB(col);
          col = pack((r + (r0 - r) * w) | 0, (g + (g0 - g) * w) | 0, (b + (b0 - b) * w) | 0);
        }
        img32[i] = col;
      }
    }
    hx.putImageData(img, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
  }

  // ------------------------------------------------------------------
  // 入力
  // ------------------------------------------------------------------
  const pointers = new Map();
  const hands = [];     // 置かれている手
  const taps = [];      // 指でちょんと触れた後の残り時間
  const breaths = [];   // 息（ヒント）
  const ripples = [];   // リズムよくたたいた時の波紋
  const patterns = [];  // 冷たい物と熱い物の間にできる模様
  let now = 0;          // 秒
  let everTouched = false;
  let firstTouchAt = -1;
  let lastInteract = -1e9;
  let quickTaps = 0;
  let unlocked = false; // true になると、タップでも手がぺたっと置かれる（最初の2回まで）
  let handCount = 0;
  let nextHintAt = 1.6;
  // たたき方の記録（同じ所を：ゆっくりリズムよく → 波紋 / すごく速く連打 → 熱くなりすぎ）
  const tapLog = { x: -1e9, y: -1e9, t: -1e9, rhythm: 0, combo: 0 };
  let lineLen = 0;       // なぞった長さ（シール用）

  function toSheet(e) {
    return [clamp(e.clientX - sheet.x, 0, sheet.w - 0.01), clamp(e.clientY - sheet.y, 0, sheet.h - 0.01)];
  }
  function onSheetPt(x, y, pad) {
    pad = pad || 0;
    return x >= sheet.x + pad && y >= sheet.y + pad && x <= sheet.x + sheet.w - pad && y <= sheet.y + sheet.h - pad;
  }

  // ------------------------------------------------------------------
  // 机の上の物：氷（器から何個でも）・マグ（あたたかいココア）・タオル
  // ------------------------------------------------------------------
  const homes = {
    bowl: { x: 0, y: 0, r: 40 },
    mug: { x: 0, y: 0 },
    towel: { x: 0, y: 0 },
    board: { x: 0, y: 0, w: 0, h: 0, cols: 1, rows: 1, cell: 30 },
  };
  let iceHalf = 30, mugR = 50, towelR = 60;
  const ices = [];      // { id, x, y, size, rot, state:'held'|'sheet', t0, puddle, eraseT, hot }
  let iceSeq = 0;
  const mug = { x: 0, y: 0, state: 'home', fill: 1, heat: 1, t0: 0, vx: 0, vy: 0, tilt: 0, tiltA: 0,
    lastSpill: -1e9, sumS: 0, ringU: 0, hotT: 0, warnT: 0, slosh: 0, pourT: 0, steamUntil: 5 };
  const towel = { x: 0, y: 0, state: 'home', wet: 0, dirt: 0, vx: 0, vy: 0, lx: 0, ly: 0, dripT: 0, rot: 0 };
  const puddles = [];   // { x, y (画面座標), vol, r, seed, cocoa, warm, onSheet, byIce }

  function layoutTray() {
    const t = tray;
    if (t.vertical) {
      propS = Math.min(t.w * 0.84, t.h * 0.2);
      const cx = t.x + t.w / 2;
      homes.bowl.x = cx; homes.bowl.y = t.y + t.h * 0.105;
      homes.mug.x = cx; homes.mug.y = t.y + t.h * 0.32;
      homes.towel.x = cx; homes.towel.y = t.y + t.h * 0.525;
      const b = homes.board;
      b.x = t.x + t.w * 0.04; b.w = t.w * 0.92; b.y = t.y + t.h * 0.645; b.h = t.h * 0.355;
    } else {
      propS = Math.min(t.h * 0.84, t.w * 0.17);
      const cy = t.y + t.h / 2;
      homes.bowl.x = t.x + t.w * 0.075; homes.bowl.y = cy;
      homes.mug.x = t.x + t.w * 0.235; homes.mug.y = cy;
      homes.towel.x = t.x + t.w * 0.395; homes.towel.y = cy;
      const b = homes.board;
      b.x = t.x + t.w * 0.49; b.w = t.w * 0.51; b.y = t.y + t.h * 0.03; b.h = t.h * 0.94;
    }
    homes.bowl.r = propS * 0.44;
    iceHalf = propS * 0.2;
    mugR = propS * 0.34;
    towelR = propS * 0.42;
    // シール帳：一番大きく並ぶ列数を選ぶ
    const b = homes.board, N = STICKERS.length;
    let best = 0;
    for (let cols = 1; cols <= N; cols++) {
      const rows = Math.ceil(N / cols);
      const cell = Math.min(b.w / cols, b.h / rows);
      if (cell > best) { best = cell; b.cols = cols; b.rows = rows; }
    }
    b.cell = best;
  }

  function resetProps() {
    mug.state = 'home'; mug.x = homes.mug.x; mug.y = homes.mug.y; mug.tilt = 0;
    towel.state = 'home'; towel.x = homes.towel.x; towel.y = homes.towel.y;
    ices.length = 0;
    puddles.length = 0;
  }

  function stickerPos(k) {
    const b = homes.board;
    const col = k % b.cols, row = (k / b.cols) | 0;
    const ox = b.x + (b.w - b.cols * b.cell) / 2, oy = b.y + (b.h - b.rows * b.cell) / 2;
    return [ox + (col + 0.5) * b.cell, oy + (row + 0.5) * b.cell, b.cell * 0.42];
  }

  // 画面座標 (x,y) に何があるか
  function pickAt(x, y) {
    if (mug.state !== 'held' && Math.hypot(x - mug.x, y - mug.y) < mugR * 1.15) return { kind: 'mug' };
    for (let i = ices.length - 1; i >= 0; i--) {
      const ic = ices[i];
      if (ic.state === 'sheet' && Math.hypot(x - ic.x, y - ic.y) < iceHalf * (0.5 + 0.6 * ic.size) + 14) return { kind: 'ice', ice: ic };
    }
    if (towel.state !== 'held' && Math.hypot(x - towel.x, y - towel.y) < towelR * 1.1) return { kind: 'towel' };
    if (Math.hypot(x - homes.bowl.x, y - homes.bowl.y) < homes.bowl.r * 1.1) return { kind: 'bowl' };
    const b = homes.board;
    if (x >= b.x && y >= b.y && x <= b.x + b.w && y <= b.y + b.h) {
      for (let k = 0; k < STICKERS.length; k++) {
        const [sx, sy, sr] = stickerPos(k);
        if (Math.hypot(x - sx, y - sy) < sr * 1.15) return { kind: 'sticker', k };
      }
      return { kind: 'desk' };
    }
    if (onSheetPt(x, y)) return { kind: 'sheet' };
    return { kind: 'desk' };
  }

  function onDown(e) {
    e.preventDefault();
    audio.unlock();
    if (!everTouched) { everTouched = true; firstTouchAt = now; }
    lastInteract = now;
    const cx = e.clientX, cy = e.clientY;
    const hit = pickAt(cx, cy);
    try { stage.setPointerCapture(e.pointerId); } catch (_) { /* noop */ }
    const base = { id: e.pointerId, t0: now, cx, cy, lcx: cx, lcy: cy, lt: performance.now(), vx: 0, vy: 0 };
    if (hit.kind === 'mug') {
      if (mug.state === 'sheet') liftMug();
      mug.state = 'held';
      pointers.set(e.pointerId, Object.assign(base, { mode: 'prop', what: 'mug', ox: mug.x - cx, oy: mug.y - cy }));
      audio.clink(0.5, 330);
      propUsed = now;
      return;
    }
    if (hit.kind === 'ice') {
      const ic = hit.ice;
      ic.state = 'held';
      ic.puddle = null;
      pointers.set(e.pointerId, Object.assign(base, { mode: 'prop', what: 'ice', ice: ic, ox: ic.x - cx, oy: ic.y - cy }));
      audio.clink(0.6, 1500);
      propUsed = now;
      return;
    }
    if (hit.kind === 'bowl') {
      // 器から新しい氷をひとつ。多すぎたら一番古い氷は溶けてなくなる
      if (ices.length >= 3) {
        const old = ices.shift();
        if (old.puddle) old.puddle.vol += old.size * 0.5;
      }
      const ic = { id: ++iceSeq, x: cx, y: cy, size: 1, rot: (rand() - 0.5) * 0.6, state: 'held', t0: now, puddle: null, eraseT: 0, hot: 0, bob: 0 };
      ices.push(ic);
      pointers.set(e.pointerId, Object.assign(base, { mode: 'prop', what: 'ice', ice: ic, ox: 0, oy: 0 }));
      audio.clink(0.8, 1700);
      propUsed = now;
      return;
    }
    if (hit.kind === 'towel') {
      towel.state = 'held';
      towel.lx = towel.x; towel.ly = towel.y;
      pointers.set(e.pointerId, Object.assign(base, { mode: 'prop', what: 'towel', ox: towel.x - cx, oy: towel.y - cy }));
      audio.tap(0.5);
      propUsed = now;
      return;
    }
    if (hit.kind === 'sticker') {
      if (found.has(STICKERS[hit.k].key)) { stickerPop[hit.k] = now; audio.chime(hit.k); }
      else audio.knock(0.5);
      pointers.set(e.pointerId, Object.assign(base, { mode: 'desk' }));
      return;
    }
    if (hit.kind === 'desk') {
      audio.knock(1);
      pointers.set(e.pointerId, Object.assign(base, { mode: 'desk' }));
      return;
    }
    // シート：指
    const [x, y] = toSheet(e);
    const p = Object.assign(base, {
      x, y, sx: x, sy: y, lx: x, ly: y,
      mode: 'pending', path: [], hand: null, speed: 0, rubE: 0, dist: 0,
    });
    pointers.set(e.pointerId, p);
    // 冷たい所・ぬれた所では色が出ない
    const u = heatAt(x, y), wet = wetAt(cx, cy);
    if (wet > 0.3) {
      audio.splash(0.5);
      for (let k = 0; k < 5; k++) addDrop(cx, cy, 0.6);
      // 水の上も冷たくて色が出ない（ココアの上はあたたかいので別）
      if (!puddleIsCocoa(cx, cy)) discover('cold', cx, cy);
    } else if (u < -0.06) {
      audio.cold();
      addSnow(cx, cy);
      discover('cold', cx, cy);
    } else audio.tap(0.7);
  }

  function onMove(e) {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    e.preventDefault();
    lastInteract = now;
    const tNow = performance.now();
    const cx = e.clientX, cy = e.clientY;
    const edt = Math.max(1, tNow - p.lt) / 1000;
    const ivx = (cx - p.lcx) / edt, ivy = (cy - p.lcy) / edt;
    const kk = Math.min(1, edt / 0.05);
    p.vx += (ivx - p.vx) * kk; p.vy += (ivy - p.vy) * kk;
    p.lcx = cx; p.lcy = cy; p.lt = tNow;
    if (p.mode === 'prop') {
      if (p.what === 'mug') {
        mug.x = cx + p.ox; mug.y = cy + p.oy;
        mug.vx = p.vx; mug.vy = p.vy;
        maybeSpill(p);
      } else if (p.what === 'ice') {
        p.ice.x = cx + p.ox; p.ice.y = cy + p.oy;
      } else if (p.what === 'towel') {
        towel.x = cx + p.ox; towel.y = cy + p.oy;
        towel.vx = p.vx; towel.vy = p.vy;
      }
      return;
    }
    if (p.mode === 'desk') return;
    const list = (typeof e.getCoalescedEvents === 'function' && e.getCoalescedEvents()) || [];
    if (list.length) {
      for (const ce of list) { const [x, y] = toSheet(ce); p.path.push(x, y); }
    } else {
      const [x, y] = toSheet(e); p.path.push(x, y);
    }
    const n = p.path.length;
    p.x = p.path[n - 2]; p.y = p.path[n - 1];
  }

  function onUp(e) {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    e.preventDefault();
    audio.unlock();
    pointers.delete(e.pointerId);
    lastInteract = now;
    if (p.mode === 'prop') { dropProp(p); return; }
    if (p.mode === 'desk') return;
    if (p.mode === 'hand' && p.hand) {
      releaseHand(p.hand);
    } else if (p.mode === 'pending') {
      quickTaps++;
      const dtt = now - tapLog.t;
      const near = Math.hypot(p.sx - tapLog.x, p.sy - tapLog.y) < fingerR * 2.8;
      if (unlocked && handCount < 2 && hands.length < 4 && !(near && dtt < 1.05)) {
        const hnd = placeHand(p.sx, p.sy);
        if (hnd) releaseHand(hnd);
        tapLog.t = -1e9;
      } else {
        // たたき方：同じ所を、間をあけて → リズム。すごく速く → 連打
        if (near && dtt < 0.26) { tapLog.combo++; tapLog.rhythm = 0; }
        else if (near && dtt < 1.05) { tapLog.rhythm++; tapLog.combo = 0; }
        else { tapLog.rhythm = 0; tapLog.combo = 0; }
        tapLog.x = p.sx; tapLog.y = p.sy; tapLog.t = now;
        const combo = tapLog.combo;
        if (combo >= 3) rubSrcAt = now;
        const T = FINGER_T + Math.min(1.1, combo * 0.13);
        taps.push({ x: p.x, y: p.y, T, until: Math.max(now + 0.05, p.t0 + TAP_MIN) + Math.min(0.25, combo * 0.03) });
        if (tapLog.rhythm >= 2 && wetAt(p.sx + sheet.x, p.sy + sheet.y) < 0.3) {
          ripples.push({ x: p.x, y: p.y, t0: now, size: 0.9 + Math.min(0.5, tapLog.rhythm * 0.08), power: 1 });
          audio.drip(tapLog.rhythm);
          if (tapLog.rhythm >= 3) discover('ripple', p.sx + sheet.x, p.sy + sheet.y);
        }
        if (heatAt(p.x, p.y) > 0.12) discover('dot', p.sx + sheet.x, p.sy + sheet.y);
        else dotPending.push({ x: p.x, y: p.y, t: now });
      }
      if (quickTaps >= 4) unlocked = true;
    } else if (p.mode === 'drag') {
      if (lineLen > handL * 0.9) discover('line', p.x + sheet.x, p.y + sheet.y);
    }
  }
  const dotPending = [];
  let propUsed = -1e9;

  stage.addEventListener('pointerdown', onDown, { passive: false });
  stage.addEventListener('pointermove', onMove, { passive: false });
  stage.addEventListener('pointerup', onUp, { passive: false });
  stage.addEventListener('pointercancel', onUp, { passive: false });
  stage.addEventListener('lostpointercapture', (e) => { if (pointers.has(e.pointerId)) onUp(e); });
  // iOS の長押しメニュー・ダブルタップ拡大・ピンチを止める
  const stop = (e) => e.preventDefault();
  stage.addEventListener('touchstart', stop, { passive: false });
  stage.addEventListener('touchmove', stop, { passive: false });
  stage.addEventListener('touchend', (e) => { audio.unlock(); e.preventDefault(); }, { passive: false });
  document.addEventListener('gesturestart', stop, { passive: false });
  document.addEventListener('contextmenu', stop);

  // ------------------------------------------------------------------
  // 物を置く・持ち上げる・こぼす
  // ------------------------------------------------------------------
  function dropProp(p) {
    if (p.what === 'mug') {
      if (onSheetPt(mug.x, mug.y, mugR * 0.55)) {
        mug.state = 'sheet'; mug.t0 = now; mug.sumS = 0; mug.ringU = 0; mug.hotT = 0; mug.warnT = 0;
        mug.tilt = 0;
        audio.plunk(1);
        // こぼれた水の上に置いた → じゅわっと湯気
      } else {
        mug.state = 'return';
        audio.plunk(0.5);
      }
    } else if (p.what === 'ice') {
      const ic = p.ice;
      if (onSheetPt(ic.x, ic.y, iceHalf * 0.3)) {
        ic.state = 'sheet'; ic.t0 = now; ic.eraseT = 0;
        ic.startU = heatAt(ic.x - sheet.x, ic.y - sheet.y);
        // 近くの水たまりにつなげる（なければ新しく）
        let best = null, bd = 1e9;
        for (const pd of puddles) {
          if (pd.cocoa) continue;
          const d = Math.hypot(pd.x - ic.x, pd.y - ic.y);
          if (d < pd.r + iceHalf * 0.5 && d < bd) { bd = d; best = pd; }
        }
        ic.puddle = best || addPuddle(ic.x, ic.y, 0, false);
        audio.clink(1, 1300);
      } else {
        // 器にもどす
        const i = ices.indexOf(ic);
        if (i >= 0) ices.splice(i, 1);
        audio.clink(0.7, 1900);
      }
    } else if (p.what === 'towel') {
      towel.state = 'return';
    }
  }

  // マグを持ち上げた時に、輪の出来をみる
  function liftMug() {
    const dur = now - mug.t0;
    const sx = mug.x, sy = mug.y;
    if (mug.sumS > 0.3) {
      discover('stuckRing', sx, sy);
    } else if (dur > 0.35) {
      // 大成功：くっきりした虹の輪 / 普通 / いまいち
      if (mug.ringU > 1.05) { addSparkles(sx, sy, mugR * 1.2, 12, 'warm'); audio.reveal(); discover('ring', sx, sy); }
      else if (mug.ringU > 0.5) { addSparkles(sx, sy, mugR, 5, 'warm'); discover('ring', sx, sy); }
      else addSparkles(sx, sy, mugR * 0.8, 2, 'dim');
    }
    audio.clink(0.4, 300);
  }

  function maybeSpill(p) {
    const sp = Math.hypot(p.vx, p.vy);
    // 勢いよく動かすと傾いて、中のココアがちゃぷんとこぼれる
    mug.tilt = clamp(sp / 2600, 0, 0.5);
    mug.tiltA = Math.atan2(p.vy, p.vx);
    const lim = Math.max(1500, handL * 4.2);
    if (sp > lim && mug.fill > 0.12 && now - mug.lastSpill > 0.45) {
      mug.lastSpill = now;
      const ux = p.vx / sp, uy = p.vy / sp;
      const amt = Math.min(mug.fill, 0.34);
      mug.fill -= amt;
      mug.slosh = 1;
      const px = mug.x + ux * mugR * 1.25, py = mug.y + uy * mugR * 1.25;
      addPuddle(px, py, amt * 0.9, true);
      for (let k = 1; k <= 3; k++) {
        addPuddle(px + ux * mugR * (0.9 + k * 0.75) + (rand() - 0.5) * mugR * 0.6,
          py + uy * mugR * (0.9 + k * 0.75) + (rand() - 0.5) * mugR * 0.6, 0.025 + rand() * 0.035, true);
      }
      for (let k = 0; k < 8; k++) addDrop(px, py, 1, ux, uy, true);
      audio.splash(1);
      discover('spill', px, py);
    }
  }

  // ------------------------------------------------------------------
  // 水たまり（氷がとけた水・こぼれたココア）
  // ------------------------------------------------------------------
  function addPuddle(x, y, vol, cocoa) {
    const pd = { x, y, vol, r: 0, seed: rand() * 100, cocoa: !!cocoa, warm: cocoa ? mug.heat : 0, onSheet: onSheetPt(x, y), born: now, steamAcc: 0 };
    pd.r = puddleR(pd.vol);
    puddles.push(pd);
    if (puddles.length > 16) {
      // 一番小さいものを消す
      let mi = 0;
      for (let i = 1; i < puddles.length; i++) if (puddles[i].vol < puddles[mi].vol) mi = i;
      puddles.splice(mi, 1);
    }
    return pd;
  }
  function puddleR(vol) { return propS * 0.62 * Math.sqrt(Math.max(0, vol)); }
  function wetAt(x, y) {
    let w = 0;
    for (const pd of puddles) {
      if (pd.vol < 0.01) continue;
      const d = Math.hypot(x - pd.x, y - pd.y);
      if (d < pd.r) w = Math.max(w, Math.min(1, pd.vol * 6));
    }
    return w;
  }
  function puddleIsCocoa(x, y) {
    for (const pd of puddles) if (pd.cocoa && Math.hypot(x - pd.x, y - pd.y) < pd.r) return true;
    return false;
  }

  function placeHand(tx, ty, forceSide, forceRot) {
    // 手のひら全体で触ると指が何本も同時に触れる → 近くで直前に置いた手にまとめる
    for (const h of hands) {
      if (now - h.t0 < 0.6 && Math.hypot(h.tx - tx, h.ty - ty) < handL * 0.5) {
        h.holders++;
        h.pressing = true;
        h.liftAt = Infinity;
        return h;
      }
    }
    const side = forceSide || (tx < sheet.w * 0.5 ? -1 : 1); // -1: 左手（画面左側）
    const scale = 0.93 + rand() * 0.12;
    const L = handL * scale;
    // 手がシートからはみ出しすぎないよう少し寄せる
    const ax = clamp(tx, L * 0.26, sheet.w - L * 0.26);
    const ay = clamp(ty, L * (1 - ANCHOR_Y) - L * 0.02, sheet.h - L * (ANCHOR_Y - 0.18));
    const rot = forceRot !== undefined ? forceRot : -side * (0.12 + rand() * 0.12) + (rand() - 0.5) * 0.12;
    const tb = performance.now();
    const st = buildHandStamp(ax, ay, side, rot, scale);
    stats.stampMs = Math.max(stats.stampMs, performance.now() - tb);
    if (!st) return null;
    // 冷たい所・ぬれた所に置いた手は色が出ない
    let coldN = 0;
    const tcold = heatAt(tx, ty) < -0.05 || wetAt(tx + sheet.x, ty + sheet.y) > 0.3;
    for (const [ox, oy] of [[0, 0], [0, -0.25], [-0.12, 0.1], [0.12, 0.1]]) {
      const qx = ax + ox * L * side, qy = ay + oy * L;
      if (heatAt(qx, qy) < -0.05 || wetAt(qx + sheet.x, qy + sheet.y) > 0.3) coldN++;
    }
    if (tcold) coldN += 2;
    const hnd = { st, tx, ty, ax, ay, side, ramp: 0, pressing: true, holders: 1, t0: now, liftAt: Infinity, glowT: 0, graded: false, cold: coldN >= 2 };
    hands.push(hnd);
    unlocked = true;
    handCount++;
    audio.press();
    // 両手を同時に置いた
    let pressing = 0;
    for (const h of hands) if (h.pressing) pressing++;
    if (pressing >= 2) discover('twoHands', ax + sheet.x, ay + sheet.y);
    return hnd;
  }
  function releaseHand(hnd) {
    if (--hnd.holders > 0) return;
    hnd.pressing = false;
    hnd.liftAt = Math.max(now, hnd.t0 + SLAP_MIN);
    gradeHand(hnd);
  }
  // 手を当てていた長さで、手形の出来が変わる
  //   ぺたっ（短い）→ うっすら / 1〜2秒 → ふつう / 2.5秒〜 → くっきり（きらきら）
  //   5秒以上 → 冷めても手形の跡が残る（イタズラ）
  function gradeHand(hnd) {
    if (hnd.graded) return;
    hnd.graded = true;
    const dur = hnd.liftAt - hnd.t0;
    const x = hnd.ax + sheet.x, y = hnd.ay + sheet.y;
    // 冷たい所・水の上に置いた手は色が出にくい
    if (hnd.cold && dur > 0.4) { addSnow(x, y); audio.cold(); discover('cold', x, y); return; }
    if (dur >= 5) {
      imprintGhost(hnd.st, 0.95);
      addSparkles(x, y, handL * 0.45, 16, 'ghost');
      audio.ghost();
      discover('ghost', x, y);
    } else if (dur >= 2.4) {
      addSparkles(x, y, handL * 0.42, 14, 'cool');
      audio.great();
      discover('handGreat', x, y);
    } else if (dur >= 0.95) {
      addSparkles(x, y, handL * 0.35, 4, 'warm');
      discover('hand', x, y);
    } else {
      discover('handFaint', x, y);
    }
  }
  function imprintGhost(st, k) {
    const C = st.C, w = st.w;
    for (let j = 0; j < st.h; j++) {
      const row = (st.y0 + j) * gw + st.x0;
      for (let i = 0; i < w; i++) {
        const c = C[j * w + i];
        if (c < 0.06) continue;
        const v = smooth01((c - 0.06) / 0.38) * k;
        if (v > M[row + i]) M[row + i] = v;
      }
    }
    markGhost(st.x0, st.y0, st.x0 + st.w - 1, st.y0 + st.h - 1);
    mark(st.x0, st.y0, st.x0 + st.w - 1, st.y0 + st.h - 1);
    ghostDirty = true;
  }

  // 息を吹きかけたような、ふちの不規則なくもり
  function buildBreathStamp(cx, cy, R) {
    const ang = rand() * Math.PI, ca = Math.cos(ang), sa = Math.sin(ang);
    const ex = 1 + rand() * 0.35, ey = 1 / ex;
    const gx0 = Math.max(0, Math.floor((cx - R * 2) / cw)), gx1 = Math.min(gw - 1, Math.ceil((cx + R * 2) / cw));
    const gy0 = Math.max(0, Math.floor((cy - R * 2) / ch)), gy1 = Math.min(gh - 1, Math.ceil((cy + R * 2) / ch));
    if (gx1 < gx0 || gy1 < gy0) return null;
    const w = gx1 - gx0 + 1, h = gy1 - gy0 + 1;
    const C = new Float32Array(w * h);
    const o = rand() * 300, f = 3.2 / R;
    for (let j = 0; j < h; j++) {
      const py = (gy0 + j + 0.5) * ch;
      for (let i = 0; i < w; i++) {
        const px = (gx0 + i + 0.5) * cw;
        const dx = px - cx, dy = py - cy;
        const u = (dx * ca + dy * sa) / ex, v = (-dx * sa + dy * ca) / ey;
        const n = noiseA(px * f + o, py * f) * 0.6 + noiseB(px * f * 2.3, py * f * 2.3 + o) * 0.4;
        const e = (u * u + v * v) / (R * R) * (0.55 + 0.9 * n);
        C[j * w + i] = e < 5 ? Math.exp(-e * 1.4) * (0.55 + 0.45 * n) : 0;
      }
    }
    return { x0: gx0, y0: gy0, w, h, C };
  }

  function spawnBreath() {
    const mn = Math.min(sheet.w, sheet.h);
    const cx = sheet.w * (0.3 + rand() * 0.4), cy = sheet.h * (0.3 + rand() * 0.4);
    const st = buildBreathStamp(cx, cy, mn * (0.10 + rand() * 0.03));
    if (st) breaths.push({ st, t0: now, dur: 1.6 });
  }

  // ------------------------------------------------------------------
  // 更新
  // ------------------------------------------------------------------
  function stepFingers(dt) {
    let rub = 0;
    for (const p of pointers.values()) {
      if (p.mode === 'prop' || p.mode === 'desk') continue;
      const moved = Math.hypot(p.x - p.sx, p.y - p.sy);
      if (p.mode === 'pending') {
        // 同じ所をリズムよく・連打でたたいている時は、すぐに手形にしない
        const nearLast = p.t0 - tapLog.t < 1.05 && Math.hypot(p.sx - tapLog.x, p.sy - tapLog.y) < fingerR * 2.8;
        const holdT = (unlocked && handCount < 2 && !nearLast) ? HOLD_T_UNLOCKED : HOLD_T;
        if (moved > Math.max(12, handL * 0.03)) { p.mode = 'drag'; lineLen = 0; }
        else if (now - p.t0 >= holdT && hands.length < 4) {
          const hnd = placeHand(p.sx, p.sy);
          if (hnd) { p.mode = 'hand'; p.hand = hnd; p.path.length = 0; continue; }
        }
      } else if (p.mode === 'hand') {
        p.path.length = 0;
        if (moved > handL * 0.14) {
          // 手を滑らせた → 手を持ち上げて、指でなぞる動きへ
          releaseHand(p.hand);
          p.hand = null;
          p.mode = 'drag';
          lineLen = 0;
          p.lx = p.x; p.ly = p.y;
        }
        continue;
      }
      // ぬれている所では温まりにくい
      const wet = wetAt(p.lx + sheet.x, p.ly + sheet.y);
      const dryK = 1 - wet * 0.92;
      // 速くこすり続けると、まさつで熱くなりすぎる
      if (p.mode === 'drag') {
        if (p.speed > 520) p.rubE = Math.min(1.5, p.rubE + dt * (p.speed / 1000) * 0.5);
        else p.rubE = Math.max(0, p.rubE - dt * 0.8);
        if (p.rubE > 0.3) rubSrcAt = now;
      }
      const T = FINGER_T + 0.8 * Math.min(1, p.rubE);
      const path = p.path;
      if (path.length === 0) {
        // 動いている途中でイベントが来なかったフレームは「止まった指」として温めない
        // （線が玉つなぎになるのを防ぐ）。本当に止まれば speed が下がって温まり始める
        const still = clamp(1 - p.speed / 250, 0, 1);
        if (still > 0) applyFinger(p.lx, p.ly, fingerR, FINGER_H * dt * still * dryK, T);
        p.speed *= 0.8;
      } else {
        let total = 0, px = p.lx, py = p.ly;
        for (let k = 0; k < path.length; k += 2) { total += Math.hypot(path[k] - px, path[k + 1] - py); px = path[k]; py = path[k + 1]; }
        const spacing = fingerR * 0.3;
        const nTot = Math.max(1, Math.ceil(total / spacing));
        const minDep = 0.13 + 0.12 * Math.min(1, p.rubE);
        px = p.lx; py = p.ly;
        for (let k = 0; k < path.length; k += 2) {
          const qx = path[k], qy = path[k + 1];
          const len = Math.hypot(qx - px, qy - py);
          const n = Math.max(1, Math.ceil(len / spacing));
          const sp = len / n;
          // 動かすと1点あたりの時間は減るが、こすれる熱で最低限は残る
          const amt = FINGER_H * Math.max(dt / nTot, minDep * sp / (2 * fingerR)) * dryK;
          for (let s = 1; s <= n; s++) {
            const t = s / n;
            applyFinger(px + (qx - px) * t, py + (qy - py) * t, fingerR, amt, T);
          }
          px = qx; py = qy;
        }
        const sp = total / Math.max(dt, 1e-3);
        p.speed = p.speed * 0.6 + sp * 0.4;
        p.lx = px; p.ly = py;
        if (wet < 0.3) lineLen += total;
        path.length = 0;
      }
      if (p.mode === 'drag') rub += p.speed;
    }
    audio.rub(rub);
  }

  function stepProps(dt) {
    // --- 氷 ---
    for (let i = ices.length - 1; i >= 0; i--) {
      const ic = ices[i];
      const half = iceHalf * (0.42 + 0.58 * ic.size);
      const T = ICE_T * (0.55 + 0.45 * ic.size);
      if (ic.state === 'held') {
        ic.size -= dt * 0.006;
        if (onSheetPt(ic.x, ic.y)) {
          // 持ったまま滑らせる：消しゴムのように色を消す
          applyIce(ic.x - sheet.x, ic.y - sheet.y, half, ic.rot, ICE_H * 0.85 * dt, T);
          if (iceCells && iceWarm / iceCells > 0.12) { ic.eraseT += dt; if (ic.eraseT > 0.3) discover('eraser', ic.x, ic.y); }
          ic.size -= dt * 0.01;
        }
      } else if (ic.state === 'sheet') {
        const avg = applyIce(ic.x - sheet.x, ic.y - sheet.y, half, ic.rot, ICE_H * dt, T);
        ic.hot = avg;
        // 温かい所に置くと早く溶ける
        const melt = dt * (0.03 + 0.09 * Math.max(0, avg));
        ic.size -= melt;
        if (ic.puddle) {
          ic.puddle.vol += melt * 0.9;
          ic.puddle.x += (ic.x - ic.puddle.x) * Math.min(1, dt * 0.5);
          ic.puddle.y += (ic.y - ic.puddle.y) * Math.min(1, dt * 0.5);
        }
        if (ic.startU > 0.32 && now - ic.t0 > 0.6 && avg < 0.12) discover('eraser', ic.x, ic.y);
      }
      if (ic.size < 0.1) {
        ices.splice(i, 1);
        audio.drip(2);
      }
    }

    // --- マグ ---
    const mx = mug.x - sheet.x, my = mug.y - sheet.y;
    if (mug.state === 'sheet') {
      const T = 0.6 + 1.7 * mug.heat * (0.3 + 0.7 * Math.min(1, mug.fill * 1.6));
      const ru = applyRing(mx, my, mugR * 0.68, mugR * 0.9, MUG_H * dt, T);
      if (ru > mug.ringU) mug.ringU = ru;
      mug.heat = Math.max(0, mug.heat - dt * (0.016 + (mug.fill < 0.1 ? 0.05 : 0)));
      // 輪がくたびれてきたか（熱くしすぎ）
      mug.hotT += dt;
      if (mug.hotT > 0.25) {
        mug.hotT = 0;
        let ss = 0;
        for (let k = 0; k < 12; k++) {
          const a = k / 12 * Math.PI * 2;
          ss += stuckAt(mx + Math.cos(a) * mugR * 0.79, my + Math.sin(a) * mugR * 0.79);
        }
        mug.sumS = ss / 12;
        if (mug.sumS > 0.3 && mug.warnT === 0) {
          mug.warnT = now;
          audio.sizzle(0.8);
          discover('stuckRing', mug.x, mug.y);
        }
      }
      // 水たまりの上に置くと、じゅわっと湯気になって乾く
      for (const pd of puddles) {
        if (pd.vol < 0.005) continue;
        const d = Math.hypot(pd.x - mug.x, pd.y - mug.y);
        if (d < pd.r + mugR * 0.7 && mug.heat > 0.15) {
          const dv = Math.min(pd.vol, dt * 0.32 * (0.4 + mug.heat));
          pd.vol -= dv;
          mug.heat = Math.max(0, mug.heat - dv * 0.25);
          dryByMug += dv;
          pd.steamAcc += dt;
          if (pd.steamAcc > 0.09) { pd.steamAcc = 0; addSteam(pd.x + (rand() - 0.5) * pd.r, pd.y + (rand() - 0.5) * pd.r * 0.6, 1.3); }
          if (dryByMug > 0.12) discover('steamDry', pd.x, pd.y);
          audio.sizzle(0.25);
        }
      }
    } else if (mug.state === 'home' || mug.state === 'return') {
      if (mug.state === 'return') {
        const k = Math.min(1, dt * 9);
        mug.x += (homes.mug.x - mug.x) * k; mug.y += (homes.mug.y - mug.y) * k;
        if (Math.hypot(homes.mug.x - mug.x, homes.mug.y - mug.y) < 1.5) { mug.state = 'home'; mug.x = homes.mug.x; mug.y = homes.mug.y; mug.steamUntil = now + 3.5; }
      }
      // コースターの上：あたため直し、ココアをつぎ足す
      if (mug.fill < 0.98) {
        if (mug.pourT <= 0) { audio.pour(); mug.pourT = 1.2; mug.steamUntil = now + 3.5; }
        mug.fill = Math.min(1, mug.fill + dt * 0.5);
      }
      mug.pourT -= dt;
      mug.heat = Math.min(1, mug.heat + dt * 0.3);
      mug.tilt *= Math.max(0, 1 - dt * 8);
    } else if (mug.state === 'held') {
      mug.heat = Math.max(0, mug.heat - dt * 0.004);
      mug.tilt *= Math.max(0, 1 - dt * 3);
    }
    mug.slosh = Math.max(0, mug.slosh - dt * 1.5);

    // --- タオル ---
    if (towel.state === 'held') {
      const mvx = towel.x - towel.lx, mvy = towel.y - towel.ly;
      const mv = Math.hypot(mvx, mvy);
      towel.lx = towel.x; towel.ly = towel.y;
      towel.rot += clamp(mvx * 0.002, -0.05, 0.05);
      const moving = mv > 0.4;
      if (moving && onSheetPt(towel.x, towel.y, -towelR * 0.4)) {
        const warmFrac = towelWipe(towel.x - sheet.x, towel.y - sheet.y, mvx, mvy, towelR, towel.wet, dt);
        if (warmFrac > 0.2 && mv > 1.5) {
          if (towel.wet > 0.55) { wetStreakT += dt; if (wetStreakT > 0.3) discover('wetStreak', towel.x, towel.y); }
          else { smudgeT += dt; if (smudgeT > 0.45) discover('smudge', towel.x, towel.y); }
        }
        audio.wipe(mv / Math.max(dt, 1e-3));
      } else audio.wipe(0);
      // 水たまりをふく（ぬれたタオルは吸いにくい）
      for (const pd of puddles) {
        const d = Math.hypot(pd.x - towel.x, pd.y - towel.y);
        if (d < pd.r + towelR * 0.65 && pd.vol > 0) {
          const dv = Math.min(pd.vol, dt * (moving ? 1.3 : 0.35) * (1 - towel.wet * 0.8));
          pd.vol -= dv;
          towel.wet = Math.min(1, towel.wet + dv * 1.25);
          if (pd.cocoa) towel.dirt = Math.min(1, towel.dirt + dv * 1.2);
        }
      }
      // びしょびしょだと、しずくがたれる
      if (towel.wet > 0.85 && moving) {
        towel.dripT += dt;
        if (towel.dripT > 0.3) {
          towel.dripT = 0;
          addPuddle(towel.x + (rand() - 0.5) * towelR, towel.y + (rand() - 0.5) * towelR, 0.018 + rand() * 0.02, false);
          towel.wet -= 0.02;
        }
      }
    } else {
      audio.wipe(0);
      if (towel.state === 'return') {
        const k = Math.min(1, dt * 8);
        towel.x += (homes.towel.x - towel.x) * k; towel.y += (homes.towel.y - towel.y) * k;
        towel.rot *= 1 - k;
        if (Math.hypot(homes.towel.x - towel.x, homes.towel.y - towel.y) < 1.5) { towel.state = 'home'; towel.x = homes.towel.x; towel.y = homes.towel.y; }
      }
      // 置き場で乾く
      towel.wet = Math.max(0, towel.wet - dt * 0.07);
      towel.dirt = Math.max(0, towel.dirt - dt * 0.025);
    }

    // --- 水たまり ---
    for (let i = puddles.length - 1; i >= 0; i--) {
      const pd = puddles[i];
      pd.r += (puddleR(pd.vol) - pd.r) * Math.min(1, dt * 2.2);
      pd.onSheet = onSheetPt(pd.x, pd.y);
      if (pd.onSheet && pd.vol > 0.004) {
        const k = Math.min(1, pd.vol * 5);
        if (pd.cocoa) {
          const T = 0.12 + 1.35 * pd.warm;
          pd.warm = Math.max(0, pd.warm - dt * 0.04);
          applyFinger(pd.x - sheet.x, pd.y - sheet.y, pd.r * 0.78, 3 * dt * k, T);
        } else {
          applyFinger(pd.x - sheet.x, pd.y - sheet.y, pd.r * 0.8, WATER_H * dt * k, WATER_T);
        }
      }
      if (pd.onSheet && !pd.cocoa && pd.vol > 0.22) discover('puddle', pd.x, pd.y);
      // ほうっておいても、ゆっくり乾く
      pd.vol -= dt * 0.0032;
      let held = false;
      for (const ic of ices) if (ic.puddle === pd) held = true;
      if (pd.vol <= 0.003 && !held) puddles.splice(i, 1);
    }
  }
  let wetStreakT = 0, smudgeT = 0, dryByMug = 0;

  function stepPatterns(dt) {
    if (mug.state === 'sheet' && now - mug.t0 > 0.3 && mug.heat > 0.2) {
      for (const ic of ices) {
        if (ic.state !== 'sheet' || now - ic.t0 < 0.3) continue;
        const d = Math.hypot(ic.x - mug.x, ic.y - mug.y);
        if (d > handL * 1.05) continue;
        if (patterns.some(q => q.ice === ic && q.mugT0 === mug.t0 && q.iceT0 === ic.t0)) continue;
        const kind = d < mugR + iceHalf * 1.4 + handL * 0.12 ? 'swirl' : d < handL * 0.62 ? 'stripe' : 'spots';
        const cx = (ic.x + mug.x) / 2 - sheet.x, cy = (ic.y + mug.y) / 2 - sheet.y;
        const ax = (mug.x - ic.x) / (d || 1), ay = (mug.y - ic.y) / (d || 1);
        const R = Math.max(d * 0.66, handL * 0.32);
        const holes = [[mug.x - sheet.x, mug.y - sheet.y, mugR * 0.95], [ic.x - sheet.x, ic.y - sheet.y, iceHalf * 1.2]];
        const tb = performance.now();
        const st = buildPatternStamp(kind, cx, cy, ax, ay, R, holes);
        stats.patMs = Math.max(stats.patMs || 0, performance.now() - tb);
        if (st) patterns.push({ st, kind, ice: ic, iceT0: ic.t0, mugT0: mug.t0, applied: 0, done: false, x: cx + sheet.x, y: cy + sheet.y, R });
      }
    }
    for (let i = patterns.length - 1; i >= 0; i--) {
      const pt = patterns[i];
      const active = mug.state === 'sheet' && mug.t0 === pt.mugT0 && pt.ice.state === 'sheet' && pt.ice.t0 === pt.iceT0 && ices.includes(pt.ice);
      if (!active) { patterns.splice(i, 1); continue; }
      applyStamp(pt.st, 1.6 * dt, 1.02, 0);
      pt.applied += dt;
      if (pt.applied > 1.1 && !pt.done) {
        pt.done = true;
        imprintGhost(pt.st, 0.32);
        addSparkles(pt.x, pt.y, pt.R * 0.6, 10, 'cool');
        audio.great();
        discover(pt.kind, pt.x, pt.y);
      }
    }
  }

  // 出来上がった「点」を確かめる（水の上などでは出ない）
  function checkDots() {
    for (let i = dotPending.length - 1; i >= 0; i--) {
      const d = dotPending[i];
      if (now - d.t > 0.6) {
        if (heatAt(d.x, d.y) > 0.12) discover('dot', d.x + sheet.x, d.y + sheet.y);
        dotPending.splice(i, 1);
      }
    }
  }

  function stepSources(dt) {
    stepFingers(dt);

    // ちょんと触れた余韻（連打だと熱が強い）
    for (let i = taps.length - 1; i >= 0; i--) {
      const t = taps[i];
      const dryK = 1 - wetAt(t.x + sheet.x, t.y + sheet.y) * 0.92;
      applyFinger(t.x, t.y, fingerR, FINGER_H * dt * dryK, t.T || FINGER_T);
      if (now >= t.until) taps.splice(i, 1);
    }

    // 手
    for (let i = hands.length - 1; i >= 0; i--) {
      const hnd = hands[i];
      if (hnd.pressing || now < hnd.liftAt) hnd.ramp = Math.min(1, hnd.ramp + dt / 0.12);
      else hnd.ramp -= dt / 0.12;
      if (hnd.ramp <= 0) {
        hands.splice(i, 1);
        audio.reveal();
        continue;
      }
      applyStamp(hnd.st, HAND_H * hnd.ramp * dt, HAND_T, 0.35);
    }

    // 息（さわっていない時のさりげないヒント）
    for (let i = breaths.length - 1; i >= 0; i--) {
      const b = breaths[i];
      const t = (now - b.t0) / b.dur;
      if (t >= 1) { breaths.splice(i, 1); continue; }
      const ramp = Math.sin(Math.PI * t);
      applyStamp(b.st, 1.25 * ramp * dt, BREATH_T, 0.3);
    }

    stepRipples(dt);
    stepProps(dt);
    stepPatterns(dt);
    stepFinale(dt);
  }

  // ------------------------------------------------------------------
  // 失敗・直す・終わり方の見張り
  // ------------------------------------------------------------------
  let rubSrcAt = -1e9; // 指で強くこすった・連打した時刻
  let rubHotT = 0, fixAcc = 0, lastCrystal = -1e9, lastSteam = -1e9;
  let hadMess = false, cleanT = 0, lastRainbow = -1e9, lastClean = -1e9;
  function watch(dt) {
    // 熱くしすぎ：湯気がふわっと（こわくない白い湯気）
    if (sweep.hotN > 4) {
      const hx2 = sheet.x + (sweep.hotX + 0.5) * cw, hy2 = sheet.y + (sweep.hotY + 0.5) * ch;
      const nearMug = mug.state === 'sheet' && Math.hypot(hx2 - mug.x, hy2 - mug.y) < mugR * 1.6;
      if (now - lastSteam > 0.16 - Math.min(0.1, sweep.hotN / 4000)) {
        lastSteam = now;
        const spread = Math.min(handL * 0.25, Math.sqrt(sweep.hotN) * cw * 0.6);
        addSteam(hx2 + (rand() - 0.5) * spread, hy2 + (rand() - 0.5) * spread, 1);
      }
      if (!nearMug && now - rubSrcAt < 1.5) {
        rubHotT += dt;
        if (rubHotT > 0.6) { discover('rub', hx2, hy2); }
        if (rubHotT > 0.6 && rubHotT - dt <= 0.6) audio.sizzle(0.6);
      }
    } else rubHotT = Math.max(0, rubHotT - dt);

    // 冷やして直している所：氷の花のもようが一瞬見える
    if (sweep.fixN > 3) {
      fixAcc += dt;
      const fx2 = sheet.x + (sweep.fixX + 0.5) * cw, fy2 = sheet.y + (sweep.fixY + 0.5) * ch;
      if (now - lastCrystal > 0.32) {
        lastCrystal = now;
        const spread = Math.min(handL * 0.25, Math.sqrt(sweep.fixN) * cw * 0.7);
        addCrystal(fx2 + (rand() - 0.5) * spread, fy2 + (rand() - 0.5) * spread, fingerR * (0.9 + rand() * 0.8));
        audio.twinkle();
      }
      if (fixAcc > 0.7) discover('crystal', fx2, fy2);
    }

    // 散らかり（くたびれ・水たまり・ココア）が全部なくなった → ピカピカ
    let mess = sweep.stuck > 12;
    for (const pd of puddles) if (pd.onSheet && pd.vol > 0.03) mess = true;
    if (mess) { hadMess = true; cleanT = 0; }
    else if (hadMess) {
      cleanT += dt;
      if (cleanT > 0.8) {
        hadMess = false;
        if (now - lastClean > 8) {
          lastClean = now;
          shine(); discover('clean', sheet.x + sheet.w / 2, sheet.y + sheet.h / 2);
        }
      }
    }
    // シートの半分ちかくが色でいっぱい → にじいろ
    if (sweep.colored > gw * gh * 0.4 && now - lastRainbow > 20) {
      lastRainbow = now;
      for (let k = 0; k < 24; k++) addSparkles(sheet.x + rand() * sheet.w, sheet.y + rand() * sheet.h, 10, 1, 'rainbow');
      audio.great();
      discover('rainbow', sheet.x + sheet.w / 2, sheet.y + sheet.h / 2);
    }
    checkDots();

    // しばらく物を使っていなければ、物が小さくゆれてさそう
    if (everTouched && now - propUsed > 22 && now - firstTouchAt > 18 && now - hintAt > 7 && pointers.size === 0) {
      hintAt = now;
      hintWho = (hintWho + 1) % 3;
      if (hintWho === 1 && mug.state === 'home') {
        mug.steamUntil = now + 2.5;
        for (let k = 0; k < 3; k++) addSteam(mug.x + (rand() - 0.5) * mugR * 0.6, mug.y - mugR * 0.2, 1.1);
      }
      if (hintWho === 0) audio.clink(0.25, 1800);
    }
  }
  let hintAt = -1e9, hintWho = -1;

  // 全部のシールがそろった：虹の波がシートを横切る
  let finaleAt = -1, finaleDone = false;
  function stepFinale(dt) {
    if (finaleAt < 0 || now < finaleAt) return;
    const t = (now - finaleAt) / 3.2;
    if (t > 1) { finaleAt = -1; return; }
    const x = t * sheet.w;
    const n = Math.ceil(sheet.h / (fingerR * 0.8));
    // 行ごとに温度を変えて、横じまの虹を残していく
    for (let k = 0; k <= n; k++) {
      const y = (k / n) * sheet.h;
      const band = 0.5 + 0.5 * Math.sin((y / sheet.h) * Math.PI * 7 + t * 3);
      applyFinger(x + Math.sin(y * 0.012 + t * 6) * fingerR * 2, y, fingerR * 1.3, 5 * dt, 0.45 + 0.85 * band);
    }
    if (rand() < 0.5) addSparkles(sheet.x + x, sheet.y + rand() * sheet.h, 10, 1, 'rainbow');
  }

  function update(dt) {
    now += dt;
    if (!unlocked && firstTouchAt >= 0 && now - firstTouchAt > 14) unlocked = true;
    // さわっていない間のヒント。余韻（色が消えていく途中）はじゃましない
    const idleNeed = everTouched ? 12 : 1.4;
    const calm = everTouched ? maxHeat < 0.1 : maxHeat < 0.35;
    if (pointers.size === 0 && hands.length === 0 && breaths.length === 0 &&
        now - lastInteract > idleNeed && now >= nextHintAt && calm) {
      spawnBreath();
      nextHintAt = now + (everTouched ? 9 : 6.5);
    }
    resetDirty();
    stepSources(dt);
    const reg = diffuseAndCool(dt);
    watch(dt);
    return reg;
  }

  // ------------------------------------------------------------------
  // シール帳（見つけた結果）と保存
  // ------------------------------------------------------------------
  const STICKERS = [
    { key: 'dot' }, { key: 'line' }, { key: 'ripple' }, { key: 'handFaint' },
    { key: 'hand' }, { key: 'handGreat' }, { key: 'ghost' }, { key: 'twoHands' },
    { key: 'cold' }, { key: 'eraser' }, { key: 'ring' }, { key: 'steamDry' },
    { key: 'stripe' }, { key: 'swirl' }, { key: 'spots' }, { key: 'smudge' },
    { key: 'rub' }, { key: 'stuckRing' }, { key: 'puddle' }, { key: 'spill' },
    { key: 'wetStreak' }, { key: 'crystal' }, { key: 'rainbow' }, { key: 'clean' },
  ];
  const STICKER_INDEX = {};
  STICKERS.forEach((s, i) => { STICKER_INDEX[s.key] = i; });
  const found = new Set();
  const stickerPop = {};
  const sessionSeen = {};   // このプレイで起きた結果（確認用）
  const seenAt = {};
  const flyers = [];        // 結果の場所からシール帳へ飛ぶ星
  let boardDirtyAt = -1;

  const SAVE_KEY = 'f88-thermo-v2';
  function readSave() {
    try { return JSON.parse(localStorage.getItem(SAVE_KEY) || 'null') || {}; } catch (_) { return {}; }
  }
  function writeSave(patch) {
    try {
      const o = readSave();
      Object.assign(o, patch);
      localStorage.setItem(SAVE_KEY, JSON.stringify(o));
    } catch (_) { /* 保存できなくても遊べる */ }
  }
  (function loadFound() {
    const o = readSave();
    if (Array.isArray(o.found)) for (const k of o.found) if (STICKER_INDEX[k] !== undefined) found.add(k);
  })();

  // 手形の跡は、シートの大きさによらない 120×90 にして保存する（次に開いた時も残っている）
  const GSW = 160, GSH = 120;
  let ghostDirty = false, ghostSavedAt = 0;
  function saveGhost() {
    if (!M) return;
    const a = new Uint8Array(GSW * GSH);
    let any = false;
    for (let y = 0; y < GSH; y++) {
      const gy = Math.min(gh - 1, ((y + 0.5) / GSH * gh) | 0);
      for (let x = 0; x < GSW; x++) {
        const gx2 = Math.min(gw - 1, ((x + 0.5) / GSW * gw) | 0);
        const v = Math.round(clamp(M[gy * gw + gx2], 0, 1) * 255);
        a[y * GSW + x] = v;
        if (v) any = true;
      }
    }
    let str = '';
    if (any) { for (let i = 0; i < a.length; i++) str += String.fromCharCode(a[i]); str = btoa(str); }
    writeSave({ ghost: str });
    ghostDirty = false;
    ghostSavedAt = now;
  }
  function loadGhost() {
    const o = readSave();
    if (!o.ghost) return;
    let bin;
    try { bin = atob(o.ghost); } catch (_) { return; }
    if (bin.length !== GSW * GSH) return;
    let x0 = gw, y0 = gh, x1 = -1, y1 = -1;
    // なめらかに引き伸ばす（双一次補間）
    const at = (xx, yy) => bin.charCodeAt(yy * GSW + xx);
    for (let y = 0; y < gh; y++) {
      const fy = clamp((y + 0.5) / gh * GSH - 0.5, 0, GSH - 1.001);
      const sy = fy | 0, ty = fy - sy;
      for (let x = 0; x < gw; x++) {
        const fxx = clamp((x + 0.5) / gw * GSW - 0.5, 0, GSW - 1.001);
        const sx = fxx | 0, tx = fxx - sx;
        const a = at(sx, sy) + (at(sx + 1, sy) - at(sx, sy)) * tx;
        const b2 = at(sx, sy + 1) + (at(sx + 1, sy + 1) - at(sx, sy + 1)) * tx;
        const v = (a + (b2 - a) * ty) / 255;
        if (v > 0) {
          M[y * gw + x] = v;
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
      }
    }
    if (x1 >= x0) { mBox = { x0, y0, x1, y1 }; }
  }

  function discover(key, x, y) {
    const k = STICKER_INDEX[key];
    if (k === undefined) return;
    // 同じ結果が続けて呼ばれても1回と数える（確認用の記録）
    if (!(now - (seenAt[key] || -1e9) < 1.5)) sessionSeen[key] = (sessionSeen[key] || 0) + 1;
    seenAt[key] = now;
    if (found.has(key)) return;
    found.add(key);
    writeSave({ found: Array.from(found) });
    flyers.push({ x0: x, y0: y, k, t0: now, dur: 0.75 });
    stickerPop[k] = now + 0.75;
    boardDirtyAt = now + 0.75;
    audio.discover();
    if (found.size === STICKERS.length && !finaleDone) {
      finaleDone = true;
      finaleAt = now + 1.2;
      writeSave({ finale: 1 });
      setTimeout(() => audio.fanfare(), 1200);
    }
  }

  // ------------------------------------------------------------------
  // 小さな演出（きらきら・湯気・しずく・雪・氷の花）
  // ------------------------------------------------------------------
  const sparks = [], steams = [], drops = [], snows = [], crystals = [];
  const SPARK_COL = {
    warm: ['255,214,120', '255,170,90', '255,240,190'],
    cool: ['140,230,255', '170,255,200', '255,255,255'],
    ghost: ['255,170,150', '255,220,200', '255,255,255'],
    dim: ['200,190,170'],
    rainbow: ['255,120,120', '255,210,110', '150,240,140', '120,200,255', '200,150,255'],
  };
  function addSparkles(x, y, R, n, pal) {
    const cols = SPARK_COL[pal] || SPARK_COL.warm;
    for (let k = 0; k < n; k++) {
      if (sparks.length > 160) break;
      const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * R;
      sparks.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, vx: (rand() - 0.5) * 30, vy: -20 - rand() * 40,
        t0: now + rand() * 0.25, life: 0.7 + rand() * 0.7, s: 3 + rand() * 5, col: cols[(rand() * cols.length) | 0] });
    }
  }
  function addSteam(x, y, k) {
    if (steams.length > 60) return;
    steams.push({ x, y, t0: now, life: 1.6 + rand() * 0.8, s: (8 + rand() * 10) * (k || 1), ph: rand() * 6, drift: (rand() - 0.5) * 16 });
  }
  function addDrop(x, y, k, ux, uy, cocoa) {
    if (drops.length > 80) return;
    const a = rand() * Math.PI * 2;
    let vx = Math.cos(a) * (60 + rand() * 120) * k, vy = Math.sin(a) * (60 + rand() * 120) * k;
    if (ux !== undefined) { vx += ux * 260 * k; vy += uy * 260 * k; }
    drops.push({ x, y, vx, vy, t0: now, life: 0.35 + rand() * 0.25, s: 2 + rand() * 3, cocoa: !!cocoa });
  }
  function addSnow(x, y) {
    for (let k = 0; k < 6; k++) {
      if (snows.length > 40) break;
      const a = rand() * Math.PI * 2;
      snows.push({ x, y, vx: Math.cos(a) * 40, vy: Math.sin(a) * 40 - 10, t0: now, life: 0.9 + rand() * 0.4, s: 4 + rand() * 4, rot: rand() * 3 });
    }
  }
  function addCrystal(x, y, R) {
    if (crystals.length > 14) crystals.shift();
    const arms = [];
    const n = 6, base = rand() * Math.PI;
    for (let k = 0; k < n; k++) {
      const a = base + k * Math.PI * 2 / n;
      const len = R * (0.8 + rand() * 0.4);
      const tw = [];
      for (let j = 1; j <= 3; j++) tw.push([j / 4 * len, len * (0.35 - j * 0.07) * (0.7 + rand() * 0.5)]);
      arms.push({ a, len, tw });
    }
    crystals.push({ x, y, t0: now, life: 2.2, arms });
  }
  // 片付けが終わった：シートの上を光がすーっと通る
  let shineAt = -1e9;
  function shine() {
    shineAt = now;
    audio.great();
    for (let k = 0; k < 14; k++) addSparkles(sheet.x + rand() * sheet.w, sheet.y + rand() * sheet.h, 6, 1, 'cool');
  }

  // ------------------------------------------------------------------
  // 描画：机の上の物
  // ------------------------------------------------------------------
  function drawIceCube(c, x, y, half, rot, lift, size) {
    c.save();
    c.translate(x, y);
    // 影
    c.save();
    c.translate(lift * 0.5 + 2, lift + 3);
    c.rotate(rot);
    c.fillStyle = `rgba(20,30,40,${0.22 - lift * 0.004})`;
    rrPath(c, -half * 1.02, -half * 1.02, half * 2.04, half * 2.04, half * 0.35);
    c.fill();
    c.restore();
    c.translate(0, -lift * 0.3);
    c.rotate(rot);
    const s = half;
    // 本体：すきとおった水色
    let g = c.createLinearGradient(-s, -s, s, s);
    g.addColorStop(0, 'rgba(235,250,255,0.82)');
    g.addColorStop(0.45, 'rgba(190,228,246,0.62)');
    g.addColorStop(1, 'rgba(150,200,232,0.70)');
    c.fillStyle = g;
    rrPath(c, -s, -s, s * 2, s * 2, s * 0.32);
    c.fill();
    // 内側の面
    c.fillStyle = 'rgba(255,255,255,0.22)';
    rrPath(c, -s * 0.62, -s * 0.62, s * 1.2, s * 1.2, s * 0.22);
    c.fill();
    // 中の白いくもり（気泡）
    c.fillStyle = 'rgba(255,255,255,0.35)';
    c.beginPath(); c.ellipse(s * 0.05, s * 0.08, s * 0.28, s * 0.18, 0.6, 0, Math.PI * 2); c.fill();
    // ふちの光
    c.strokeStyle = 'rgba(255,255,255,0.85)';
    c.lineWidth = Math.max(1, s * 0.07);
    c.beginPath();
    c.moveTo(-s * 0.7, -s * 0.92); c.lineTo(s * 0.55, -s * 0.92);
    c.moveTo(-s * 0.92, -s * 0.7); c.lineTo(-s * 0.92, s * 0.4);
    c.stroke();
    c.strokeStyle = 'rgba(120,170,210,0.55)';
    c.lineWidth = 1;
    rrPath(c, -s, -s, s * 2, s * 2, s * 0.32);
    c.stroke();
    // 溶けかけ：まわりにしずく
    if (size < 0.7) {
      c.fillStyle = 'rgba(220,240,255,0.7)';
      c.beginPath(); c.arc(s * 0.95, s * 0.6, s * 0.12, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.arc(-s * 0.5, s * 1.02, s * 0.09, 0, Math.PI * 2); c.fill();
    }
    c.restore();
  }

  function drawMug(c, x, y, lift, wob) {
    const R = mugR;
    c.save();
    c.translate(x, y);
    // 影
    c.fillStyle = `rgba(30,15,5,${0.28 - lift * 0.005})`;
    c.beginPath(); c.ellipse(lift * 0.5 + 3, lift + 5, R * 1.05, R * 1.0, 0, 0, Math.PI * 2); c.fill();
    c.translate(0, -lift * 0.3);
    // 傾き：勢いよく動かした方へ少し傾く
    const tl = mug.tilt + wob;
    c.translate(Math.cos(mug.tiltA) * tl * R * 0.5, Math.sin(mug.tiltA) * tl * R * 0.5);
    // 取っ手
    c.strokeStyle = '#e9e2d6';
    c.lineWidth = R * 0.22;
    c.lineCap = 'round';
    c.beginPath(); c.arc(R * 1.02, R * 0.05, R * 0.38, -1.2, 1.2); c.stroke();
    c.strokeStyle = 'rgba(150,130,110,0.35)';
    c.lineWidth = R * 0.05;
    c.beginPath(); c.arc(R * 1.02, R * 0.05, R * 0.47, -1.1, 1.1); c.stroke();
    // 本体（上から見た白いマグ）
    let g = c.createRadialGradient(-R * 0.3, -R * 0.35, R * 0.1, 0, 0, R);
    g.addColorStop(0, '#fffdf8');
    g.addColorStop(0.7, '#ece4d8');
    g.addColorStop(1, '#c9bba8');
    c.fillStyle = g;
    c.beginPath(); c.arc(0, 0, R, 0, Math.PI * 2); c.fill();
    // 赤いしまもよう（ふち）
    c.strokeStyle = 'rgba(210,90,80,0.8)';
    c.lineWidth = R * 0.06;
    c.beginPath(); c.arc(0, 0, R * 0.93, 0, Math.PI * 2); c.stroke();
    // 中のココア
    const inR = R * 0.78;
    c.fillStyle = '#7a5038';
    c.beginPath(); c.arc(0, 0, inR, 0, Math.PI * 2); c.fill();
    if (mug.fill > 0.02) {
      const lv = 0.45 + 0.55 * mug.fill;
      g = c.createRadialGradient(-inR * 0.2, -inR * 0.25, 0, 0, 0, inR * lv);
      g.addColorStop(0, '#a06a45');
      g.addColorStop(0.8, '#7b4a2c');
      g.addColorStop(1, '#5d3620');
      c.fillStyle = g;
      const sl = mug.slosh * Math.sin(now * 18) * inR * 0.08;
      c.beginPath(); c.ellipse(sl, 0, inR * lv, inR * lv * (1 - Math.abs(sl) / inR), 0, 0, Math.PI * 2); c.fill();
      // 表面の光
      c.fillStyle = 'rgba(255,230,200,0.25)';
      c.beginPath(); c.ellipse(-inR * 0.3 * lv, -inR * 0.32 * lv, inR * 0.3 * lv, inR * 0.12 * lv, -0.5, 0, Math.PI * 2); c.fill();
    } else {
      // 空っぽ：底が見える
      c.fillStyle = '#e8ddd0';
      c.beginPath(); c.arc(0, 0, inR * 0.96, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgba(120,70,40,0.25)';
      c.beginPath(); c.arc(inR * 0.1, inR * 0.1, inR * 0.5, 0, Math.PI * 2); c.fill();
    }
    c.restore();
  }

  function drawTowel(c, x, y, lift) {
    const s = towelR * 1.05;
    c.save();
    c.translate(x, y);
    c.fillStyle = `rgba(30,15,5,${0.2 - lift * 0.004})`;
    rrPath(c, -s + lift * 0.5 + 3, -s * 0.8 + lift + 4, s * 2, s * 1.6, s * 0.18);
    c.fill();
    c.translate(0, -lift * 0.3);
    c.rotate(towel.rot - 0.08);
    // ぬれると色が濃くなる
    const wv = towel.wet;
    const base = [Math.round(150 - 60 * wv), Math.round(200 - 60 * wv), Math.round(232 - 40 * wv)];
    c.fillStyle = `rgb(${base[0]},${base[1]},${base[2]})`;
    rrPath(c, -s, -s * 0.8, s * 2, s * 1.6, s * 0.18);
    c.fill();
    // ギンガムチェック
    c.save();
    rrPath(c, -s, -s * 0.8, s * 2, s * 1.6, s * 0.18);
    c.clip();
    c.fillStyle = `rgba(255,255,255,${0.32 - wv * 0.12})`;
    const st = s * 0.25;
    for (let k = -8; k <= 8; k += 2) {
      c.fillRect(k * st, -s, st, s * 2);
      c.fillRect(-s, k * st, s * 2, st);
    }
    // ココアのしみ
    if (towel.dirt > 0.02) {
      c.fillStyle = `rgba(110,60,30,${Math.min(0.55, towel.dirt * 0.8)})`;
      c.beginPath(); c.ellipse(s * 0.2, s * 0.1, s * 0.45, s * 0.3, 0.4, 0, Math.PI * 2); c.fill();
    }
    // たたんだ折り目
    c.fillStyle = 'rgba(0,0,0,0.08)';
    c.fillRect(-s, -s * 0.05, s * 2, s * 0.1);
    c.restore();
    c.strokeStyle = 'rgba(255,255,255,0.5)';
    c.lineWidth = 1.5;
    rrPath(c, -s, -s * 0.8, s * 2, s * 1.6, s * 0.18);
    c.stroke();
    // びしょびしょ：しずく
    if (wv > 0.6) {
      c.fillStyle = 'rgba(220,240,255,0.8)';
      for (let k = 0; k < 3; k++) {
        const yy = s * 0.8 + ((now * 1.5 + k * 0.33) % 1) * s * 0.4;
        c.beginPath(); c.arc(-s * 0.5 + k * s * 0.5, yy, s * 0.05, 0, Math.PI * 2); c.fill();
      }
    }
    c.restore();
  }

  function blobPath(c, x, y, r, seed) {
    c.beginPath();
    const n = 18;
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * Math.PI * 2;
      const rr = r * (0.86 + 0.24 * noiseA(Math.cos(a) * 1.3 + seed, Math.sin(a) * 1.3 + seed));
      const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr * 0.92;
      if (k === 0) c.moveTo(px, py); else c.lineTo(px, py);
    }
    c.closePath();
  }
  function drawPuddle(c, pd) {
    if (pd.r < 1.5) return;
    const a = Math.min(1, pd.vol * 8);
    blobPath(c, pd.x, pd.y, pd.r, pd.seed);
    if (pd.cocoa) {
      c.fillStyle = `rgba(105,58,30,${0.62 * a})`;
      c.fill();
      c.strokeStyle = `rgba(70,35,15,${0.5 * a})`;
      c.lineWidth = 1.5;
      c.stroke();
    } else {
      c.fillStyle = `rgba(170,205,230,${0.13 * a})`;
      c.fill();
      c.strokeStyle = `rgba(230,245,255,${0.38 * a})`;
      c.lineWidth = 1.5;
      c.stroke();
    }
    // 光の点
    c.fillStyle = `rgba(255,255,255,${0.5 * a})`;
    c.beginPath(); c.ellipse(pd.x - pd.r * 0.35, pd.y - pd.r * 0.35, pd.r * 0.18, pd.r * 0.07, -0.6, 0, Math.PI * 2); c.fill();
  }

  // ------------------------------------------------------------------
  // シールの絵（文字なし）
  // ------------------------------------------------------------------
  function handShape(c, x, y, s, rot, mirror) {
    c.save();
    c.translate(x, y); c.rotate(rot || 0); c.scale(mirror ? -s : s, s);
    c.beginPath();
    c.ellipse(0, 0.18, 0.32, 0.34, 0, 0, Math.PI * 2);
    const fing = [[-0.24, -0.05, -0.18, 0.4], [-0.08, -0.12, -0.04, 0.46], [0.08, -0.1, 0.08, 0.44], [0.22, -0.02, 0.2, 0.36]];
    for (const f of fing) {
      c.moveTo(f[0] + 0.07, f[1]);
      c.ellipse(f[0] + (f[2] - f[0]) * 0.5, f[1] - f[3] * 0.5, 0.075, f[3] * 0.55, (f[2] - f[0]) * 0.6, 0, Math.PI * 2);
    }
    c.moveTo(-0.3, 0.2);
    c.ellipse(-0.38, 0.12, 0.08, 0.2, -0.9, 0, Math.PI * 2);
    c.restore();
  }
  function rainbowGrad(c, x0, y0, x1, y1) {
    const g = c.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, '#c83c18'); g.addColorStop(0.25, '#e0b030'); g.addColorStop(0.5, '#40c060');
    g.addColorStop(0.75, '#1a90d0'); g.addColorStop(1, '#3040b0');
    return g;
  }
  function drawIcon(c, key, x, y, r) {
    c.save();
    c.lineCap = 'round'; c.lineJoin = 'round';
    const lw = Math.max(1.5, r * 0.12);
    let g;
    switch (key) {
      case 'dot':
        g = c.createRadialGradient(x, y, 0, x, y, r * 0.5);
        g.addColorStop(0, '#2a7ad8'); g.addColorStop(0.4, '#30c070'); g.addColorStop(0.7, '#e0a020'); g.addColorStop(1, 'rgba(160,40,10,0)');
        c.fillStyle = g; c.beginPath(); c.arc(x, y, r * 0.5, 0, Math.PI * 2); c.fill();
        break;
      case 'line':
        c.strokeStyle = rainbowGrad(c, x - r * 0.6, y, x + r * 0.6, y);
        c.lineWidth = lw * 1.6;
        c.beginPath(); c.moveTo(x - r * 0.6, y + r * 0.2);
        c.bezierCurveTo(x - r * 0.2, y - r * 0.6, x + r * 0.1, y + r * 0.6, x + r * 0.6, y - r * 0.2); c.stroke();
        break;
      case 'ripple':
        ['#e0b030', '#40c060', '#1a90d0'].forEach((col, k) => {
          c.strokeStyle = col; c.lineWidth = lw;
          c.beginPath(); c.arc(x, y, r * (0.18 + k * 0.2), 0, Math.PI * 2); c.stroke();
        });
        break;
      case 'handFaint':
        handShape(c, x, y + r * 0.1, r * 0.95); c.fillStyle = 'rgba(160,60,20,0.55)'; c.fill();
        break;
      case 'hand':
        handShape(c, x, y + r * 0.1, r * 0.95); c.fillStyle = rainbowGrad(c, x, y + r * 0.5, x, y - r * 0.5); c.fill();
        break;
      case 'handGreat':
        handShape(c, x, y + r * 0.1, r * 0.95); c.fillStyle = rainbowGrad(c, x, y + r * 0.5, x, y - r * 0.5); c.fill();
        starShape(c, x + r * 0.55, y - r * 0.5, r * 0.22, '#fff6c0');
        starShape(c, x - r * 0.6, y - r * 0.2, r * 0.15, '#ffffff');
        break;
      case 'ghost':
        c.shadowColor = 'rgba(255,120,90,0.9)'; c.shadowBlur = r * 0.3;
        handShape(c, x, y + r * 0.1, r * 0.95); c.fillStyle = '#7a2010'; c.fill();
        c.shadowBlur = 0;
        c.strokeStyle = 'rgba(255,170,140,0.8)'; c.lineWidth = 1; c.stroke();
        break;
      case 'twoHands':
        handShape(c, x - r * 0.3, y + r * 0.1, r * 0.62, -0.2, true); c.fillStyle = '#e0b030'; c.fill();
        handShape(c, x + r * 0.3, y + r * 0.1, r * 0.62, 0.2, false); c.fillStyle = '#40c0a0'; c.fill();
        break;
      case 'cold':
        snowShape(c, x, y, r * 0.55, '#d8f0ff', lw);
        break;
      case 'eraser':
        g = c.createRadialGradient(x, y, 0, x, y, r * 0.6);
        g.addColorStop(0, '#30c070'); g.addColorStop(0.6, '#e0b030'); g.addColorStop(1, 'rgba(180,50,10,0)');
        c.fillStyle = g; c.beginPath(); c.arc(x, y, r * 0.6, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#0b0a0c'; rrPath(c, x - r * 0.22, y - r * 0.22, r * 0.44, r * 0.44, r * 0.1); c.fill();
        c.strokeStyle = 'rgba(200,235,255,0.9)'; c.lineWidth = 1.2; rrPath(c, x - r * 0.22, y - r * 0.22, r * 0.44, r * 0.44, r * 0.1); c.stroke();
        break;
      case 'ring':
        ['#c83c18', '#e0b030', '#40c060', '#1a90d0'].forEach((col, k) => {
          c.strokeStyle = col; c.lineWidth = lw * 0.9;
          c.beginPath(); c.arc(x, y, r * (0.56 - k * 0.1), 0, Math.PI * 2); c.stroke();
        });
        break;
      case 'stuckRing':
        c.strokeStyle = '#8a8aa8'; c.lineWidth = lw * 1.8;
        c.beginPath(); c.arc(x, y + r * 0.12, r * 0.4, 0, Math.PI * 2); c.stroke();
        steamShape(c, x - r * 0.15, y - r * 0.35, r * 0.4);
        steamShape(c, x + r * 0.18, y - r * 0.4, r * 0.4);
        break;
      case 'rub':
        g = c.createRadialGradient(x, y + r * 0.1, 0, x, y + r * 0.1, r * 0.55);
        g.addColorStop(0, '#a0a0c0'); g.addColorStop(0.7, '#7a7898'); g.addColorStop(1, 'rgba(100,90,120,0)');
        c.fillStyle = g; c.beginPath(); c.arc(x, y + r * 0.1, r * 0.55, 0, Math.PI * 2); c.fill();
        steamShape(c, x, y - r * 0.3, r * 0.45);
        break;
      case 'puddle':
        c.fillStyle = '#a8d4f0';
        c.beginPath(); c.moveTo(x, y - r * 0.6);
        c.bezierCurveTo(x + r * 0.45, y - r * 0.05, x + r * 0.45, y + r * 0.5, x, y + r * 0.5);
        c.bezierCurveTo(x - r * 0.45, y + r * 0.5, x - r * 0.45, y - r * 0.05, x, y - r * 0.6); c.fill();
        c.fillStyle = 'rgba(255,255,255,0.7)'; c.beginPath(); c.ellipse(x - r * 0.15, y + r * 0.1, r * 0.08, r * 0.16, 0.3, 0, Math.PI * 2); c.fill();
        break;
      case 'spill':
        c.fillStyle = '#8a5434';
        c.beginPath(); c.ellipse(x + r * 0.15, y + r * 0.3, r * 0.45, r * 0.2, 0, 0, Math.PI * 2); c.fill();
        c.beginPath(); c.arc(x + r * 0.55, y + r * 0.05, r * 0.08, 0, Math.PI * 2); c.fill();
        c.save(); c.translate(x - r * 0.2, y - r * 0.15); c.rotate(-0.6);
        c.fillStyle = '#f2ece2'; rrPath(c, -r * 0.25, -r * 0.3, r * 0.5, r * 0.55, r * 0.08); c.fill();
        c.strokeStyle = '#f2ece2'; c.lineWidth = lw; c.beginPath(); c.arc(r * 0.3, 0, r * 0.14, -1.3, 1.3); c.stroke();
        c.restore();
        break;
      case 'steamDry':
        c.fillStyle = '#a8d4f0';
        c.beginPath(); c.ellipse(x, y + r * 0.38, r * 0.4, r * 0.14, 0, 0, Math.PI * 2); c.fill();
        steamShape(c, x - r * 0.2, y - r * 0.05, r * 0.5);
        steamShape(c, x + r * 0.15, y - r * 0.1, r * 0.55);
        break;
      case 'smudge':
        c.strokeStyle = rainbowGrad(c, x - r * 0.6, y, x + r * 0.6, y);
        c.globalAlpha = 0.5; c.lineWidth = lw * 4;
        c.beginPath(); c.moveTo(x - r * 0.55, y + r * 0.1); c.lineTo(x + r * 0.55, y - r * 0.05); c.stroke();
        c.globalAlpha = 1; c.lineWidth = lw * 1.6;
        c.beginPath(); c.moveTo(x - r * 0.55, y + r * 0.1); c.lineTo(x + r * 0.55, y - r * 0.05); c.stroke();
        c.fillStyle = '#9cc8e8'; rrPath(c, x + r * 0.2, y - r * 0.55, r * 0.4, r * 0.3, r * 0.06); c.fill();
        break;
      case 'wetStreak':
        g = c.createRadialGradient(x, y, 0, x, y, r * 0.62);
        g.addColorStop(0, '#30b0a0'); g.addColorStop(0.6, '#e0b030'); g.addColorStop(1, 'rgba(180,50,10,0)');
        c.fillStyle = g; c.beginPath(); c.arc(x, y, r * 0.62, 0, Math.PI * 2); c.fill();
        c.strokeStyle = '#0b0a0c'; c.lineWidth = lw * 1.6;
        c.beginPath(); c.moveTo(x - r * 0.55, y - r * 0.15); c.quadraticCurveTo(x, y + r * 0.25, x + r * 0.55, y - r * 0.1); c.stroke();
        c.fillStyle = '#c8e8ff'; c.beginPath(); c.arc(x + r * 0.35, y + r * 0.35, r * 0.07, 0, Math.PI * 2); c.fill();
        break;
      case 'crystal':
        snowShape(c, x, y, r * 0.58, '#a8e8ff', lw * 0.8);
        starShape(c, x + r * 0.45, y - r * 0.45, r * 0.15, '#ffffff');
        break;
      case 'stripe':
        c.save(); c.beginPath(); c.arc(x, y, r * 0.6, 0, Math.PI * 2); c.clip();
        for (let k = -3; k <= 3; k++) {
          c.strokeStyle = ['#c83c18', '#e0b030', '#40c060', '#1a90d0'][(k + 4) % 4]; c.lineWidth = lw * 1.2;
          c.beginPath(); c.moveTo(x + k * r * 0.2 - r * 0.1, y - r * 0.7);
          c.quadraticCurveTo(x + k * r * 0.2 + r * 0.15, y, x + k * r * 0.2 - r * 0.1, y + r * 0.7); c.stroke();
        }
        c.restore();
        break;
      case 'swirl':
        c.strokeStyle = rainbowGrad(c, x - r * 0.5, y - r * 0.5, x + r * 0.5, y + r * 0.5); c.lineWidth = lw * 1.2;
        c.beginPath();
        for (let k = 0; k <= 40; k++) {
          const a = k / 40 * Math.PI * 4.2, rr = r * 0.05 + (k / 40) * r * 0.52;
          if (k === 0) c.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); else c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
        }
        c.stroke();
        break;
      case 'spots':
        [[-0.3, -0.25, '#e0b030'], [0.25, -0.3, '#40c060'], [0, 0.1, '#1a90d0'], [-0.3, 0.32, '#40c060'], [0.33, 0.28, '#e0b030']].forEach(s2 => {
          c.strokeStyle = s2[2]; c.lineWidth = lw;
          c.beginPath(); c.arc(x + s2[0] * r, y + s2[1] * r, r * 0.13, 0, Math.PI * 2); c.stroke();
        });
        break;
      case 'rainbow':
        ['#c83c18', '#e0b030', '#40c060', '#1a90d0', '#5040b0'].forEach((col, k) => {
          c.strokeStyle = col; c.lineWidth = lw * 0.9;
          c.beginPath(); c.arc(x, y + r * 0.3, r * (0.6 - k * 0.1), Math.PI, 0); c.stroke();
        });
        break;
      case 'clean':
        starShape(c, x, y, r * 0.5, '#fff6c0');
        starShape(c, x + r * 0.45, y - r * 0.4, r * 0.17, '#ffffff');
        starShape(c, x - r * 0.42, y + r * 0.38, r * 0.13, '#ffffff');
        break;
    }
    c.restore();
  }
  function starShape(c, x, y, r, col) {
    c.fillStyle = col;
    c.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4 - Math.PI / 2, rr = k % 2 ? r * 0.3 : r;
      if (k === 0) c.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); else c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    c.closePath(); c.fill();
  }
  function snowShape(c, x, y, r, col, lw) {
    c.strokeStyle = col; c.lineWidth = lw; c.lineCap = 'round';
    c.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = k * Math.PI / 3;
      const ex = x + Math.cos(a) * r, ey = y + Math.sin(a) * r;
      c.moveTo(x, y); c.lineTo(ex, ey);
      const bx = x + Math.cos(a) * r * 0.55, by = y + Math.sin(a) * r * 0.55;
      c.moveTo(bx, by); c.lineTo(bx + Math.cos(a + 0.7) * r * 0.28, by + Math.sin(a + 0.7) * r * 0.28);
      c.moveTo(bx, by); c.lineTo(bx + Math.cos(a - 0.7) * r * 0.28, by + Math.sin(a - 0.7) * r * 0.28);
    }
    c.stroke();
  }
  function steamShape(c, x, y, h) {
    c.strokeStyle = 'rgba(255,255,255,0.85)'; c.lineWidth = Math.max(1.5, h * 0.14); c.lineCap = 'round';
    c.beginPath(); c.moveTo(x, y + h * 0.4);
    c.bezierCurveTo(x - h * 0.25, y + h * 0.15, x + h * 0.25, y - h * 0.1, x, y - h * 0.4); c.stroke();
  }

  // シール帳はかわった時だけ描き直す
  const boardC = document.createElement('canvas');
  const boardX = boardC.getContext('2d');
  function drawStickerBoard() {
    const b = homes.board;
    if (b.w <= 0) return;
    boardC.width = Math.ceil(b.w * DPR); boardC.height = Math.ceil(b.h * DPR);
    const c = boardX;
    c.setTransform(DPR, 0, 0, DPR, -b.x * DPR, -b.y * DPR);
    c.clearRect(b.x, b.y, b.w, b.h);
    for (let k = 0; k < STICKERS.length; k++) {
      const [x, y, r] = stickerPos(k);
      const key = STICKERS[k].key;
      const got = found.has(key) && !(stickerPop[k] > now);
      if (got) {
        c.save();
        c.shadowColor = 'rgba(40,20,0,0.35)'; c.shadowBlur = 3 * DPR; c.shadowOffsetY = 1.5 * DPR;
        c.fillStyle = '#fbf6ea';
        c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
        c.restore();
        c.fillStyle = '#151318';
        c.beginPath(); c.arc(x, y, r * 0.86, 0, Math.PI * 2); c.fill();
        drawIcon(c, key, x, y, r * 0.86);
      } else {
        // まだ：机に押された丸いくぼみ
        c.fillStyle = 'rgba(90,50,20,0.13)';
        c.beginPath(); c.arc(x, y, r * 0.86, 0, Math.PI * 2); c.fill();
        c.strokeStyle = 'rgba(255,235,200,0.22)'; c.lineWidth = 1;
        c.beginPath(); c.arc(x, y + 0.8, r * 0.86, 0.2, Math.PI - 0.2); c.stroke();
      }
    }
  }

  // ------------------------------------------------------------------
  // fx レイヤー（毎フレーム）
  // ------------------------------------------------------------------
  function drawFx(dt) {
    const c = fx;
    c.setTransform(DPR, 0, 0, DPR, 0, 0);
    c.clearRect(0, 0, W, H);

    // 水たまり（シートの上と机の上）
    for (const pd of puddles) drawPuddle(c, pd);

    // 氷のまわりの霜（冷たい所）
    for (const ic of ices) {
      if (ic.state !== 'sheet') continue;
      const age = Math.min(1, (now - ic.t0) / 2.5);
      const half = iceHalf * (0.42 + 0.58 * ic.size);
      const g = c.createRadialGradient(ic.x, ic.y, half * 0.8, ic.x, ic.y, half * 2.1);
      g.addColorStop(0, `rgba(210,235,255,${0.16 * age})`);
      g.addColorStop(1, 'rgba(210,235,255,0)');
      c.fillStyle = g;
      c.beginPath(); c.arc(ic.x, ic.y, half * 2.1, 0, Math.PI * 2); c.fill();
    }

    // 氷の花（冷やして直した所）
    for (let i = crystals.length - 1; i >= 0; i--) {
      const cr = crystals[i];
      const t = (now - cr.t0) / cr.life;
      if (t >= 1) { crystals.splice(i, 1); continue; }
      const grow = Math.min(1, t * 3), a = t < 0.3 ? 1 : 1 - (t - 0.3) / 0.7;
      c.strokeStyle = `rgba(215,240,255,${0.75 * a})`;
      c.lineWidth = 1.3;
      c.lineCap = 'round';
      c.beginPath();
      for (const arm of cr.arms) {
        const ca = Math.cos(arm.a), sa = Math.sin(arm.a);
        const L = arm.len * grow;
        c.moveTo(cr.x, cr.y); c.lineTo(cr.x + ca * L, cr.y + sa * L);
        for (const tw of arm.tw) {
          if (tw[0] > L) continue;
          const bx = cr.x + ca * tw[0], by = cr.y + sa * tw[0];
          const tl = tw[1] * grow;
          c.moveTo(bx, by); c.lineTo(bx + Math.cos(arm.a + 0.8) * tl, by + Math.sin(arm.a + 0.8) * tl);
          c.moveTo(bx, by); c.lineTo(bx + Math.cos(arm.a - 0.8) * tl, by + Math.sin(arm.a - 0.8) * tl);
        }
      }
      c.stroke();
    }

    // ピカピカ：光の帯が通る
    const st = (now - shineAt) / 1.2;
    if (st >= 0 && st < 1) {
      c.save();
      rrPath(c, sheet.x, sheet.y, sheet.w, sheet.h, sheet.r);
      c.clip();
      const x = sheet.x - sheet.w * 0.3 + st * sheet.w * 1.6;
      const g = c.createLinearGradient(x - 80, 0, x + 80, 0);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.5, 'rgba(255,255,255,0.22)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      c.setTransform(DPR, 0, -0.3 * DPR, DPR, 0, 0);
      c.fillRect(x - 80 + sheet.y * 0.3, sheet.y, 160 + sheet.h * 0.3, sheet.h);
      c.restore();
      c.setTransform(DPR, 0, 0, DPR, 0, 0);
    }

    // シール帳
    if (boardDirtyAt >= 0 && now >= boardDirtyAt) { boardDirtyAt = -1; drawStickerBoard(); }
    const b = homes.board;
    if (boardC.width > 0) c.drawImage(boardC, b.x, b.y, b.w, b.h);
    for (const k in stickerPop) {
      const t = now - stickerPop[k];
      if (t < 0) continue;
      if (t > 0.5) { delete stickerPop[k]; continue; }
      const [x, y, r] = stickerPos(+k);
      const sc = 1 + 0.35 * Math.sin(t / 0.5 * Math.PI);
      c.save();
      c.translate(x, y); c.scale(sc, sc);
      c.fillStyle = '#fbf6ea';
      c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#151318';
      c.beginPath(); c.arc(0, 0, r * 0.86, 0, Math.PI * 2); c.fill();
      drawIcon(c, STICKERS[+k].key, 0, 0, r * 0.86);
      c.restore();
    }

    // 置き場のゆれ（さそい）
    const hintK = (now - hintAt) < 1 ? Math.sin((now - hintAt) * 18) * (1 - (now - hintAt)) : 0;

    // 器の氷（器そのものは机の絵に描いてある）：さそいの時は氷がはねる
    if (hintWho === 0 && hintK) {
      drawIceCube(c, homes.bowl.x + homes.bowl.r * 0.1, homes.bowl.y - homes.bowl.r * 0.1 - Math.abs(hintK) * 10, iceHalf * 0.75, 0.3 + hintK * 0.2, 2, 1);
    }

    // 物：置いてある物 → 持っている物の順
    const heldIces = [];
    for (const ic of ices) {
      const half = iceHalf * (0.42 + 0.58 * ic.size);
      if (ic.state === 'held') { heldIces.push(ic); continue; }
      drawIceCube(c, ic.x, ic.y, half, ic.rot, 0, ic.size);
    }
    if (towel.state !== 'held') drawTowel(c, towel.x + (towel.state === 'home' && hintWho === 2 ? hintK * 9 : 0), towel.y, 0);
    if (mug.state !== 'held') drawMug(c, mug.x, mug.y, 0, mug.state === 'home' && hintWho === 1 ? hintK * 0.16 : 0);
    // 湯気（マグ）
    // 置き場では、戻した直後だけ湯気（ずっと出していると絵を毎フレーム描き直すことになるので）
    const steamy = mug.state !== 'home' || now < mug.steamUntil;
    if (steamy && mug.fill > 0.05 && mug.heat > 0.3 && rand() < dt * 7 * mug.heat) {
      addSteam(mug.x + (rand() - 0.5) * mugR * 0.8, mug.y - (mug.state === 'held' ? 10 : 0) + (rand() - 0.5) * mugR * 0.5, 0.9);
    }
    for (const ic of heldIces) {
      const half = iceHalf * (0.42 + 0.58 * ic.size);
      const over = onSheetPt(ic.x, ic.y);
      drawIceCube(c, ic.x, ic.y, half, ic.rot, over ? 2 : 10, ic.size);
    }
    if (mug.state === 'held') drawMug(c, mug.x, mug.y, 14, 0);
    if (towel.state === 'held') drawTowel(c, towel.x, towel.y, onSheetPt(towel.x, towel.y) ? 1 : 8);

    // 湯気
    for (let i = steams.length - 1; i >= 0; i--) {
      const s = steams[i];
      const t = (now - s.t0) / s.life;
      if (t >= 1) { steams.splice(i, 1); continue; }
      const y = s.y - t * 70, x = s.x + Math.sin(s.ph + t * 5) * 8 + s.drift * t;
      const a = Math.sin(t * Math.PI) * 0.33;
      const r = s.s * (0.6 + t);
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,255,255,${a})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
    }
    // しずく
    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i];
      const t = (now - d.t0) / d.life;
      if (t >= 1) { drops.splice(i, 1); continue; }
      d.x += d.vx * dt; d.y += d.vy * dt; d.vx *= 0.9; d.vy *= 0.9;
      c.fillStyle = d.cocoa ? `rgba(120,70,40,${1 - t})` : `rgba(220,240,255,${0.9 * (1 - t)})`;
      c.beginPath(); c.arc(d.x, d.y, d.s, 0, Math.PI * 2); c.fill();
    }
    // 雪（冷たい所をさわった）
    for (let i = snows.length - 1; i >= 0; i--) {
      const s = snows[i];
      const t = (now - s.t0) / s.life;
      if (t >= 1) { snows.splice(i, 1); continue; }
      s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= 0.95; s.vy *= 0.95;
      c.globalAlpha = 1 - t;
      snowShape(c, s.x, s.y, s.s, '#e8f6ff', 1.2);
      c.globalAlpha = 1;
    }
    // きらきら
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      const t = (now - s.t0) / s.life;
      if (t < 0) continue;
      if (t >= 1) { sparks.splice(i, 1); continue; }
      s.x += s.vx * dt; s.y += s.vy * dt;
      const a = Math.sin(t * Math.PI);
      c.fillStyle = `rgba(${s.col},${a})`;
      const r = s.s * (0.6 + 0.4 * a);
      c.beginPath();
      c.moveTo(s.x, s.y - r); c.lineTo(s.x + r * 0.25, s.y - r * 0.25); c.lineTo(s.x + r, s.y);
      c.lineTo(s.x + r * 0.25, s.y + r * 0.25); c.lineTo(s.x, s.y + r); c.lineTo(s.x - r * 0.25, s.y + r * 0.25);
      c.lineTo(s.x - r, s.y); c.lineTo(s.x - r * 0.25, s.y - r * 0.25);
      c.closePath(); c.fill();
    }
    // 見つけた結果がシール帳へ飛んでいく
    for (let i = flyers.length - 1; i >= 0; i--) {
      const f = flyers[i];
      const t = (now - f.t0) / f.dur;
      if (t >= 1) { flyers.splice(i, 1); continue; }
      const [tx, ty, tr] = stickerPos(f.k);
      const e = smooth01(t);
      const x = f.x0 + (tx - f.x0) * e, y = f.y0 + (ty - f.y0) * e - Math.sin(t * Math.PI) * 60;
      c.save();
      c.globalAlpha = Math.min(1, t * 4);
      c.fillStyle = '#fbf6ea';
      c.beginPath(); c.arc(x, y, tr * (1.4 - 0.4 * t), 0, Math.PI * 2); c.fill();
      c.fillStyle = '#151318';
      c.beginPath(); c.arc(x, y, tr * (1.4 - 0.4 * t) * 0.86, 0, Math.PI * 2); c.fill();
      drawIcon(c, STICKERS[f.k].key, x, y, tr * (1.4 - 0.4 * t) * 0.86);
      c.restore();
    }
  }

  // ------------------------------------------------------------------
  // 音（WebAudio で合成。大きくしない）
  // ------------------------------------------------------------------
  const audio = (() => {
    let ctx = null, master = null, noise = null, rubGain = null, rubF = null;
    let lastTap = 0, lastReveal = 0;
    const NOTES = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66];
    function init() {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try { ctx = new AC(); } catch (_) { ctx = null; return; }
      master = ctx.createGain();
      master.gain.value = 0.8;
      master.connect(ctx.destination);
      const len = ctx.sampleRate * 2;
      noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = noise.getChannelData(0);
      let b = 0;
      for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = b * 0.6 + w * 0.4; d[i] = b; }
      const src = ctx.createBufferSource();
      src.buffer = noise; src.loop = true;
      rubF = ctx.createBiquadFilter();
      rubF.type = 'bandpass'; rubF.frequency.value = 1500; rubF.Q.value = 0.8;
      rubGain = ctx.createGain(); rubGain.gain.value = 0;
      src.connect(rubF); rubF.connect(rubGain); rubGain.connect(master);
      src.start();
      // タオルでこする音（低めのさらさら）
      const src2 = ctx.createBufferSource();
      src2.buffer = noise; src2.loop = true;
      wipeF = ctx.createBiquadFilter();
      wipeF.type = 'lowpass'; wipeF.frequency.value = 700; wipeF.Q.value = 0.5;
      wipeGain = ctx.createGain(); wipeGain.gain.value = 0;
      src2.connect(wipeF); wipeF.connect(wipeGain); wipeGain.connect(master);
      src2.start(0, 0.7);
    }
    let wipeF = null, wipeGain = null, lastSizzle = 0, lastKnock = 0, lastClink = 0, lastTwinkle = 0, lastDrip = 0, lastSplash = 0;
    const ok = () => ctx && ctx.state === 'running';
    function glide(f0, f1, peak, dur, when, type) {
      const t = ctx.currentTime + (when || 0);
      const o = ctx.createOscillator();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(master);
      o.start(t); o.stop(t + dur + 0.05);
    }
    function burst(freq, q, peak, dur, type) {
      const t = ctx.currentTime;
      const s = ctx.createBufferSource();
      s.buffer = noise;
      const f = ctx.createBiquadFilter();
      f.type = type || 'lowpass'; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(f); f.connect(g); g.connect(master);
      s.start(t, Math.random() * 1.5);
      s.stop(t + dur + 0.05);
    }
    function tone(freq, peak, attack, dur, when, type) {
      const t = ctx.currentTime + (when || 0);
      const o = ctx.createOscillator();
      o.type = type || 'sine';
      o.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(master);
      o.start(t); o.stop(t + dur + 0.05);
    }
    return {
      unlock() {
        if (!ctx) init();
        if (ctx && ctx.state !== 'running') { try { ctx.resume(); } catch (_) { /* noop */ } }
      },
      tap(s) {
        if (!ctx || ctx.state !== 'running') return;
        const t = ctx.currentTime;
        if (t - lastTap < 0.04) return;
        lastTap = t;
        burst(1100, 0.7, 0.07 * s, 0.07);
      },
      press() {
        if (!ctx || ctx.state !== 'running') return;
        burst(420, 0.5, 0.12, 0.22);
        tone(95, 0.10, 0.01, 0.25);
      },
      reveal() {
        if (!ctx || ctx.state !== 'running') return;
        const t = ctx.currentTime;
        if (t - lastReveal < 0.25) return;
        lastReveal = t;
        const i = (Math.random() * (NOTES.length - 2)) | 0;
        tone(NOTES[i], 0.035, 0.02, 1.3, 0.05);
        tone(NOTES[i + 2], 0.028, 0.02, 1.5, 0.16);
        tone(NOTES[i] * 2, 0.008, 0.01, 0.8, 0.05, 'triangle');
      },
      rub(speed) {
        if (!ctx || ctx.state !== 'running') return;
        const g = Math.min(0.09, speed * 0.00006);
        rubGain.gain.setTargetAtTime(g, ctx.currentTime, 0.05);
        rubF.frequency.setTargetAtTime(1100 + Math.min(1800, speed * 0.8), ctx.currentTime, 0.08);
      },
      suspend() { if (ctx && ctx.state === 'running') { try { ctx.suspend(); } catch (_) { /* noop */ } } },
      // 氷・マグが当たる「カラン」「コッ」
      clink(v, f) {
        if (!ok()) return;
        const t = ctx.currentTime;
        if (t - lastClink < 0.05) return;
        lastClink = t;
        tone(f, 0.05 * v, 0.003, 0.18);
        tone(f * 2.76, 0.02 * v, 0.003, 0.12);
        burst(f * 1.5, 1.2, 0.03 * v, 0.05, 'bandpass');
      },
      // マグを置く「コトッ」
      plunk(v) {
        if (!ok()) return;
        burst(500, 0.8, 0.13 * v, 0.12);
        tone(180, 0.07 * v, 0.005, 0.16);
      },
      // 机をたたく「コンコン」
      knock(v) {
        if (!ok()) return;
        const t = ctx.currentTime;
        if (t - lastKnock < 0.08) return;
        lastKnock = t;
        burst(380, 1.5, 0.12 * v, 0.09, 'bandpass');
        tone(140, 0.06 * v, 0.003, 0.1);
      },
      // 水「ぴちゃ」
      splash(v) {
        if (!ok()) return;
        const t = ctx.currentTime;
        if (t - lastSplash < 0.1) return;
        lastSplash = t;
        burst(2200, 0.9, 0.07 * v, 0.14, 'bandpass');
        glide(900, 380, 0.03 * v, 0.12);
      },
      // しずく・波紋「ぽちょん」（リズムに合わせて音が上がる）
      drip(n) {
        if (!ok()) return;
        const t = ctx.currentTime;
        if (t - lastDrip < 0.06) return;
        lastDrip = t;
        const f = NOTES[Math.min(NOTES.length - 1, n | 0)];
        glide(f * 0.7, f * 1.25, 0.05, 0.16);
      },
      // 熱すぎ「しゅー」（小さく、やさしく）
      sizzle(v) {
        if (!ok()) return;
        const t = ctx.currentTime;
        if (t - lastSizzle < 0.6) return;
        lastSizzle = t;
        burst(4200, 0.6, 0.035 * v, 0.7, 'highpass');
      },
      // ココアをつぎ足す「とぽぽ」
      pour() {
        if (!ok()) return;
        for (let k = 0; k < 4; k++) glide(300 + k * 40, 520 + k * 30, 0.03, 0.09, k * 0.11);
      },
      // 冷たい「ひやっ」
      cold() {
        if (!ok()) return;
        glide(1900, 2600, 0.025, 0.3, 0, 'triangle');
        tone(3100, 0.012, 0.005, 0.25, 0.05);
      },
      // 氷の花「しゃらん」
      twinkle() {
        if (!ok()) return;
        const t = ctx.currentTime;
        if (t - lastTwinkle < 0.25) return;
        lastTwinkle = t;
        const i = (Math.random() * 3) | 0;
        tone(NOTES[i + 4] * 2, 0.014, 0.004, 0.5);
      },
      chime(k) {
        if (!ok()) return;
        tone(NOTES[k % NOTES.length], 0.04, 0.01, 0.6);
      },
      // 大成功
      great() {
        if (!ok()) return;
        [0, 2, 4].forEach((n, j) => tone(NOTES[n] * 1.0, 0.035, 0.01, 0.8, j * 0.09));
      },
      // 手形が残った（ふわーっ）
      ghost() {
        if (!ok()) return;
        glide(330, 520, 0.03, 1.2, 0, 'triangle');
        tone(659.25, 0.02, 0.2, 1.4, 0.2);
      },
      // 新しいシール
      discover() {
        if (!ok()) return;
        tone(NOTES[4], 0.04, 0.005, 0.35, 0.0);
        tone(NOTES[6], 0.04, 0.005, 0.5, 0.1);
      },
      // 全部そろった
      fanfare() {
        if (!ok()) return;
        [0, 2, 4, 5, 6].forEach((n, j) => tone(NOTES[n], 0.04, 0.01, 0.9, j * 0.14));
        tone(NOTES[6] * 2, 0.02, 0.02, 1.6, 0.75, 'triangle');
      },
      wipe(speed) {
        if (!ok() || !wipeGain) return;
        const g = Math.min(0.08, speed * 0.00005);
        wipeGain.gain.setTargetAtTime(g, ctx.currentTime, 0.06);
      },
    };
  })();

  // ------------------------------------------------------------------
  // ループ
  // ------------------------------------------------------------------
  const stats = { frames: 0, simMs: 0, maxMs: 0, avgMs: 0, cells: 0, stampMs: 0, fxMs: 0 };
  let lastT = performance.now();
  let fpsAcc = 0, fpsN = 0, fps = 0, ghostAcc = 0, fxAcc = 0;
  function fxBusy() {
    if (sparks.length || steams.length || drops.length || snows.length || crystals.length || flyers.length) return true;
    for (const k in stickerPop) return true; // eslint-disable-line no-unused-vars
    if (now - shineAt < 1.3 || now - hintAt < 1.1 || boardDirtyAt >= 0 || mug.slosh > 0) return true;
    if (mug.state !== 'home' || towel.state !== 'home') return true;
    for (const ic of ices) if (ic.state === 'held') return true;
    for (const pd of puddles) if (Math.abs(pd.r - puddleR(pd.vol)) > 0.3) return true;
    return false;
  }

  function frame(t) {
    let dt = (t - lastT) / 1000;
    lastT = t;
    if (!(dt > 0)) dt = 1 / 60;
    if (dt > 0.1) dt = 0.1;
    const t0 = performance.now();
    // 大きな dt は分割して安定させる
    const n = dt > 1 / 40 ? Math.ceil(dt / (1 / 60)) : 1;
    let rx0 = gw, ry0 = gh, rx1 = -1, ry1 = -1;
    for (let k = 0; k < n; k++) {
      const reg = update(dt / n);
      if (reg) {
        if (reg[0] < rx0) rx0 = reg[0];
        if (reg[1] < ry0) ry0 = reg[1];
        if (reg[2] > rx1) rx1 = reg[2];
        if (reg[3] > ry1) ry1 = reg[3];
      }
    }
    // 手形の跡はゆっくり薄れる（0.25 秒ごと）
    ghostAcc += dt;
    if (ghostAcc >= 0.25) {
      const g = decayGhost(ghostAcc);
      ghostAcc = 0;
      if (g) {
        if (g[0] < rx0) rx0 = g[0];
        if (g[1] < ry0) ry0 = g[1];
        if (g[2] > rx1) rx1 = g[2];
        if (g[3] > ry1) ry1 = g[3];
      }
      if (mBox.x1 >= mBox.x0 && now - ghostSavedAt > 6) ghostDirty = true;
      if (ghostDirty && now - ghostSavedAt > 3) saveGhost();
    }
    if (rx1 >= rx0) {
      renderRegion(rx0, ry0, rx1, ry1);
      stats.cells = (rx1 - rx0 + 1) * (ry1 - ry0 + 1);
    } else stats.cells = 0;
    // fx レイヤー：動いている物がある時は毎フレーム、ゆっくり変わる物（乾いていく水など）だけなら 1/4 秒ごと
    fxAcc += dt;
    if (fxBusy() || fxAcc >= 0.25) {
      const tf = performance.now();
      drawFx(fxAcc);
      fxAcc = 0;
      stats.fxMs = performance.now() - tf;
      stats.fxFrames = (stats.fxFrames || 0) + 1;
    }
    const ms = performance.now() - t0;
    stats.frames++;
    stats.simMs += ms;
    stats.avgMs = stats.simMs / stats.frames;
    if (stats.frames > 30 && ms > stats.maxMs) stats.maxMs = ms;
    if (DEBUG) {
      fpsAcc += dt; fpsN++;
      if (fpsAcc > 0.5) { fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; }
      dbgEl.textContent = `fps ${fps.toFixed(0)}  sim ${ms.toFixed(2)}ms avg ${stats.avgMs.toFixed(2)}\n` +
        `grid ${gw}x${gh} cell ${cw.toFixed(1)}  active ${stats.cells}\nhands ${hands.length} unlocked ${unlocked} max ${maxHeat.toFixed(2)}\n` +
        `fx ${stats.fxMs.toFixed(2)}ms found ${found.size}/${STICKERS.length} stuck ${sweep.stuck} puddles ${puddles.length}`;
    }
    requestAnimationFrame(frame);
  }

  let resizeQueued = false;
  window.addEventListener('resize', () => {
    if (resizeQueued) return;
    resizeQueued = true;
    requestAnimationFrame(() => { resizeQueued = false; layout(); });
  });
  // iOS は回転直後の resize で古い大きさを返すことがあるので、少し待ってもう一度
  window.addEventListener('orientationchange', () => setTimeout(layout, 400));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { audio.suspend(); saveGhost(); }
    lastT = performance.now();
  });
  window.addEventListener('pagehide', () => saveGhost());

  layout();
  requestAnimationFrame((t) => { lastT = t; frame(t); });
  // 最初の手形で引っかからないよう、計算を一度空回ししておく
  setTimeout(() => {
    for (let k = 0; k < 3; k++) buildHandStamp(sheet.w * 0.5, sheet.h * 0.5, k ? 1 : -1, 0.1, 1);
  }, 300);

  // ヘッドレス確認用
  window.__f88 = {
    stats,
    benchPattern(kind) {
      const out = [];
      for (let k = 0; k < 4; k++) {
        const t = performance.now();
        buildPatternStamp(kind || 'spots', sheet.w * 0.5, sheet.h * 0.5, 1, 0, handL * 0.62, [[0, 0, 40], [100, 100, 30]]);
        out.push(+(performance.now() - t).toFixed(2));
      }
      return out;
    },
    // 確認用：決まった向きの手を置いて secs 秒後に離す
    press(x, y, side, rot, secs) {
      const h = placeHand(x - sheet.x, y - sheet.y, side, rot);
      if (h) setTimeout(() => releaseHand(h), secs * 1000);
    },
    benchStamp(n) {
      const out = [];
      for (let k = 0; k < (n || 5); k++) {
        const t = performance.now();
        buildHandStamp(sheet.w * 0.5, sheet.h * 0.5, 1, -0.2, 1);
        out.push(+(performance.now() - t).toFixed(2));
      }
      return out;
    },
    get state() {
      return {
        now, unlocked, handCount, hands: hands.length, quickTaps, maxHeat, grid: [gw, gh], cell: [cw, ch], handL, fingerR,
        found: Array.from(found), seen: Object.assign({}, sessionSeen), stuck: sweep.stuck, colored: sweep.colored,
        puddles: puddles.map(p => ({ x: Math.round(p.x), y: Math.round(p.y), vol: +p.vol.toFixed(3), cocoa: p.cocoa })),
        mug: { x: mug.x, y: mug.y, state: mug.state, fill: +mug.fill.toFixed(2), heat: +mug.heat.toFixed(2) },
        towel: { x: towel.x, y: towel.y, state: towel.state, wet: +towel.wet.toFixed(2) },
        ices: ices.map(i => ({ x: i.x, y: i.y, size: +i.size.toFixed(2), state: i.state })),
        homes: { bowl: [homes.bowl.x, homes.bowl.y], mug: [homes.mug.x, homes.mug.y], towel: [homes.towel.x, homes.towel.y] },
        sheet: Object.assign({}, sheet), mugR, iceHalf, towelR,
        ghostMax: (() => { let m = 0; for (let i = 0; i < M.length; i++) if (M[i] > m) m = M[i]; return m; })(),
      };
    },
    heatAt(x, y) { return heatAt(x - sheet.x, y - sheet.y); },
    stuckAt(x, y) { return stuckAt(x - sheet.x, y - sheet.y); },
    ghostAt(x, y) {
      const gx2 = clamp(((x - sheet.x) / cw) | 0, 0, gw - 1), gy2 = clamp(((y - sheet.y) / ch) | 0, 0, gh - 1);
      return M[gy2 * gw + gx2];
    },
    stickerPos,
    hint() { return { who: hintWho, k: Math.abs(now - hintAt < 1 ? Math.sin((now - hintAt) * 18) * (1 - (now - hintAt)) : 0) }; },
  };
})();
