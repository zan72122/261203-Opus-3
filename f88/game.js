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
  const bgx = bgC.getContext('2d');
  const gx = glossC.getContext('2d');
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
  const HAND_H = 3.2;       // 手のひら
  const HAND_T = 1.42;
  const BREATH_T = 0.85;    // 息
  const HOLD_T = 0.28;      // これだけ止まって押していると「手」になる (s)
  const HOLD_T_UNLOCKED = 0.06;
  const SLAP_MIN = 0.55;    // 手をぺたっと置いた最小時間 (s)
  const TAP_MIN = 0.17;     // 指でちょんと触れた最小時間 (s)
  const ANCHOR_Y = 0.45;    // タッチ位置 = 手の中のこの高さ（手首0〜中指先1）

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

  // ------------------------------------------------------------------
  // レイアウトとグリッド
  // ------------------------------------------------------------------
  let W = 0, H = 0, DPR = 1;
  const sheet = { x: 0, y: 0, w: 0, h: 0, r: 8 };
  let handL = 300, fingerR = 22;
  let gw = 0, gh = 0, cw = 1, ch = 1;
  let U = null, U2 = null, THR = null, VAR = null, img = null, img32 = null;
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
    sheet.w = W - m * 2; sheet.h = H - m * 2;
    sheet.r = Math.round(clamp(mn * 0.012, 5, 14));
    const smn = Math.min(sheet.w, sheet.h);
    // 実物の5歳児の手（約12cm）に近いが、画面に収まり何枚か置ける大きさ
    handL = clamp(smn * 0.6, 150, 640);
    fingerR = clamp(handL * 0.052, 11, 30);

    for (const c of [bgC, glossC]) {
      c.width = Math.round(W * DPR); c.height = Math.round(H * DPR);
      c.style.width = W + 'px'; c.style.height = H + 'px';
    }
    setupGrid();
    drawBg();
    drawGloss();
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
    const old = U ? { U, gw, gh, cw, ch, w: gw * cw, h: gh * ch } : null;
    const angle = orientAngle();
    let turn = 0; // 端末を回した角度（反時計回り +90）
    if (old && angle !== null && lastAngle !== null) turn = ((angle - lastAngle) % 360 + 540) % 360 - 180;
    lastAngle = angle;
    gw = ngw; gh = ngh;
    cw = sheet.w / gw; ch = sheet.h / gh;
    U = new Float32Array(gw * gh);
    U2 = new Float32Array(gw * gh);
    if (old && (turn === 90 || turn === -90 || turn === 180 || turn === -180)) {
      // 端末を回した：模様はガラスの上の同じ場所に残る（画面の中では回って見える）
      for (let y = 0; y < gh; y++) {
        const ry = (y + 0.5) * ch - sheet.h / 2;
        for (let x = 0; x < gw; x++) {
          const rx = (x + 0.5) * cw - sheet.w / 2;
          let ox, oy;
          if (turn === 90) { ox = -ry; oy = rx; } else if (turn === -90) { ox = ry; oy = -rx; } else { ox = -rx; oy = -ry; }
          const gxo = Math.floor((ox + old.w / 2) / old.cw), gyo = Math.floor((oy + old.h / 2) / old.ch);
          if (gxo >= 0 && gyo >= 0 && gxo < old.gw && gyo < old.gh) U[y * gw + x] = old.U[gyo * old.gw + gxo];
        }
      }
    } else if (old) {
      // ウィンドウの大きさが変わっただけ：引き伸ばして引き継ぐ
      for (let y = 0; y < gh; y++) {
        const oy = Math.min(old.gh - 1, Math.floor((y + 0.5) * old.gh / gh));
        for (let x = 0; x < gw; x++) {
          const ox = Math.min(old.gw - 1, Math.floor((x + 0.5) * old.gw / gw));
          U[y * gw + x] = old.U[oy * old.gw + ox];
        }
      }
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
    renderRegion(0, 0, gw - 1, gh - 1);
    // グリッド座標で焼いた手形・息は作り直せないので捨てる（指の余韻は css px なのでそのまま）
    hands.length = 0;
    breaths.length = 0;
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
  // 拡散・冷却・描画
  // ------------------------------------------------------------------
  function diffuseAndCool(dt) {
    let x0 = Math.min(box.x0, dirty.x0), y0 = Math.min(box.y0, dirty.y0);
    let x1 = Math.max(box.x1, dirty.x1), y1 = Math.max(box.y1, dirty.y1);
    if (box.x1 < box.x0) { x0 = dirty.x0; y0 = dirty.y0; x1 = dirty.x1; y1 = dirty.y1; }
    if (x1 < x0 || y1 < y0) { maxHeat = 0; return null; }
    x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1);
    x1 = Math.min(gw - 1, x1 + 1); y1 = Math.min(gh - 1, y1 + 1);

    const a = D_PX * dt / (cw * ch);
    const cool = 1 - COOL_K * dt;
    const lin = COOL_LIN * dt;
    let nx0 = gw, ny0 = gh, nx1 = -1, ny1 = -1, mh = 0;
    for (let y = y0; y <= y1; y++) {
      const row = y * gw;
      const up = y > 0 ? row - gw : row;
      const dn = y < gh - 1 ? row + gw : row;
      let rowHot = false, rx0 = gw, rx1 = -1;
      for (let x = x0; x <= x1; x++) {
        const i = row + x;
        const c = U[i];
        const l = x > 0 ? U[i - 1] : c;
        const r = x < gw - 1 ? U[i + 1] : c;
        let v = (c + a * (l + r + U[up + x] + U[dn + x] - 4 * c)) * cool - lin;
        if (v <= 0.0005) v = 0;
        else {
          rowHot = true;
          if (x < rx0) rx0 = x;
          rx1 = x;
          if (v > mh) mh = v;
        }
        U2[i] = v;
      }
      if (rowHot) {
        if (rx0 < nx0) nx0 = rx0;
        if (rx1 > nx1) nx1 = rx1;
        if (y < ny0) ny0 = y;
        ny1 = y;
      }
    }
    for (let y = y0; y <= y1; y++) {
      const e = y * gw + x1;
      for (let i = y * gw + x0; i <= e; i++) U[i] = U2[i];
    }
    box.x0 = nx0; box.y0 = ny0; box.x1 = nx1; box.y1 = ny1;
    maxHeat = mh;
    return [x0, y0, x1, y1];
  }

  function renderRegion(x0, y0, x1, y1) {
    for (let y = y0; y <= y1; y++) {
      const row = y * gw;
      for (let x = x0; x <= x1; x++) {
        const i = row + x;
        let idx = ((U[i] + THR[i] - U_MIN) * LUT_SCALE) | 0;
        if (idx < 0) idx = 0; else if (idx >= LUT_N) idx = LUT_N - 1;
        img32[i] = LUT[VAR[i] + idx];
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
  let now = 0;          // 秒
  let everTouched = false;
  let firstTouchAt = -1;
  let lastInteract = -1e9;
  let quickTaps = 0;
  let unlocked = false; // true になると、タップでも手がぺたっと置かれる
  let handCount = 0;
  let nextHintAt = 1.6;

  function toSheet(e) {
    return [clamp(e.clientX - sheet.x, 0, sheet.w - 0.01), clamp(e.clientY - sheet.y, 0, sheet.h - 0.01)];
  }

  function onDown(e) {
    e.preventDefault();
    audio.unlock();
    const [x, y] = toSheet(e);
    if (!everTouched) { everTouched = true; firstTouchAt = now; }
    lastInteract = now;
    pointers.set(e.pointerId, {
      id: e.pointerId, x, y, sx: x, sy: y, lx: x, ly: y, t0: now,
      mode: 'pending', path: [], hand: null, speed: 0,
    });
    try { stage.setPointerCapture(e.pointerId); } catch (_) { /* noop */ }
    audio.tap(0.7);
  }
  function onMove(e) {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    e.preventDefault();
    const list = (typeof e.getCoalescedEvents === 'function' && e.getCoalescedEvents()) || [];
    if (list.length) {
      for (const ce of list) { const [x, y] = toSheet(ce); p.path.push(x, y); }
    } else {
      const [x, y] = toSheet(e); p.path.push(x, y);
    }
    const n = p.path.length;
    p.x = p.path[n - 2]; p.y = p.path[n - 1];
    lastInteract = now;
  }
  function onUp(e) {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    e.preventDefault();
    audio.unlock();
    pointers.delete(e.pointerId);
    lastInteract = now;
    if (p.mode === 'hand' && p.hand) {
      releaseHand(p.hand);
    } else if (p.mode === 'pending') {
      quickTaps++;
      if (unlocked && hands.length < 4) {
        const hnd = placeHand(p.sx, p.sy);
        if (hnd) releaseHand(hnd);
      } else {
        taps.push({ x: p.x, y: p.y, until: Math.max(now + 0.05, p.t0 + TAP_MIN) });
      }
      if (quickTaps >= 4) unlocked = true;
    }
  }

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
    const hnd = { st, tx, ty, ramp: 0, pressing: true, holders: 1, t0: now, liftAt: Infinity };
    hands.push(hnd);
    unlocked = true;
    handCount++;
    audio.press();
    return hnd;
  }
  function releaseHand(hnd) {
    if (--hnd.holders > 0) return;
    hnd.pressing = false;
    hnd.liftAt = Math.max(now, hnd.t0 + SLAP_MIN);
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
  function stepSources(dt) {
    // 指・なぞり・長押し
    let rub = 0;
    for (const p of pointers.values()) {
      const moved = Math.hypot(p.x - p.sx, p.y - p.sy);
      if (p.mode === 'pending') {
        if (moved > Math.max(12, handL * 0.03)) p.mode = 'drag';
        else if (now - p.t0 >= (unlocked ? HOLD_T_UNLOCKED : HOLD_T) && hands.length < 4) {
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
          p.lx = p.x; p.ly = p.y;
        }
        continue;
      }
      const path = p.path;
      if (path.length === 0) {
        // 動いている途中でイベントが来なかったフレームは「止まった指」として温めない
        // （線が玉つなぎになるのを防ぐ）。本当に止まれば speed が下がって温まり始める
        const still = clamp(1 - p.speed / 250, 0, 1);
        if (still > 0) applyFinger(p.lx, p.ly, fingerR, FINGER_H * dt * still, FINGER_T);
        p.speed *= 0.8;
      } else {
        let total = 0, px = p.lx, py = p.ly;
        for (let k = 0; k < path.length; k += 2) { total += Math.hypot(path[k] - px, path[k + 1] - py); px = path[k]; py = path[k + 1]; }
        const spacing = fingerR * 0.3;
        const nTot = Math.max(1, Math.ceil(total / spacing));
        px = p.lx; py = p.ly;
        for (let k = 0; k < path.length; k += 2) {
          const qx = path[k], qy = path[k + 1];
          const len = Math.hypot(qx - px, qy - py);
          const n = Math.max(1, Math.ceil(len / spacing));
          const sp = len / n;
          // 動かすと1点あたりの時間は減るが、こすれる熱で最低限は残る
          const amt = FINGER_H * Math.max(dt / nTot, 0.13 * sp / (2 * fingerR));
          for (let s = 1; s <= n; s++) {
            const t = s / n;
            applyFinger(px + (qx - px) * t, py + (qy - py) * t, fingerR, amt, FINGER_T);
          }
          px = qx; py = qy;
        }
        const sp = total / Math.max(dt, 1e-3);
        p.speed = p.speed * 0.6 + sp * 0.4;
        p.lx = px; p.ly = py;
        path.length = 0;
      }
      if (p.mode === 'drag') rub += p.speed;
    }
    audio.rub(rub);

    // ちょんと触れた余韻
    for (let i = taps.length - 1; i >= 0; i--) {
      const t = taps[i];
      applyFinger(t.x, t.y, fingerR, FINGER_H * dt, FINGER_T);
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
    return reg;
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
    };
  })();

  // ------------------------------------------------------------------
  // ループ
  // ------------------------------------------------------------------
  const stats = { frames: 0, simMs: 0, maxMs: 0, avgMs: 0, cells: 0, stampMs: 0 };
  let lastT = performance.now();
  let fpsAcc = 0, fpsN = 0, fps = 0;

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
    if (rx1 >= rx0) {
      renderRegion(rx0, ry0, rx1, ry1);
      stats.cells = (rx1 - rx0 + 1) * (ry1 - ry0 + 1);
    } else stats.cells = 0;
    const ms = performance.now() - t0;
    stats.frames++;
    stats.simMs += ms;
    stats.avgMs = stats.simMs / stats.frames;
    if (stats.frames > 30 && ms > stats.maxMs) stats.maxMs = ms;
    if (DEBUG) {
      fpsAcc += dt; fpsN++;
      if (fpsAcc > 0.5) { fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; }
      dbgEl.textContent = `fps ${fps.toFixed(0)}  sim ${ms.toFixed(2)}ms avg ${stats.avgMs.toFixed(2)}\n` +
        `grid ${gw}x${gh} cell ${cw.toFixed(1)}  active ${stats.cells}\nhands ${hands.length} unlocked ${unlocked} max ${maxHeat.toFixed(2)}`;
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
    if (document.hidden) audio.suspend();
    lastT = performance.now();
  });

  layout();
  requestAnimationFrame((t) => { lastT = t; frame(t); });
  // 最初の手形で引っかからないよう、計算を一度空回ししておく
  setTimeout(() => {
    for (let k = 0; k < 3; k++) buildHandStamp(sheet.w * 0.5, sheet.h * 0.5, k ? 1 : -1, 0.1, 1);
  }, 300);

  // ヘッドレス確認用
  window.__f88 = {
    stats,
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
      return { now, unlocked, handCount, hands: hands.length, quickTaps, maxHeat, grid: [gw, gh], cell: [cw, ch], handL, fingerR };
    },
  };
})();
