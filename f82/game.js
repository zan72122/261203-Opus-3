// f82 カードスタント — 本体（素の Canvas 2D のみ）
// レイヤー構成:
//   #bg    … 空・屋根・スタンド・座席・ピッチ・手前の観客（リサイズ時だけ描く）
//   #crowd … 観客とカード（変化したマスだけ描き直す）
//   #fx    … 電光掲示板・リーダー・紙吹雪・花火・タップの輪（毎フレーム）
(function () {
  'use strict';
  const F = window.F82;
  const PICS = F.PICS, PALETTE = F.PALETTE, AU = F.audio;

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(a, b, x) { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  const rand = Math.random;
  const TAU = Math.PI * 2;

  const qs = new URLSearchParams(location.search);
  const SPEED = clamp(parseFloat(qs.get('speed')) || 1, 0.25, 10);
  const DEBUG = qs.has('debug');

  const bgC = document.getElementById('bg');
  const crC = document.getElementById('crowd');
  const fxC = document.getElementById('fx');
  const stC = document.getElementById('strip');
  const stx = stC.getContext('2d');
  let stOX = 0, stOY = 0, FXS = 1;
  const bgx = bgC.getContext('2d', { alpha: false });
  const crx = crC.getContext('2d');
  const fxx = fxC.getContext('2d');

  // ---------------------------------------------------------------- 色テーブル
  const NS = 18;
  const SHF = [];
  for (let i = 0; i < NS; i++) SHF.push(0.4 + i * 0.04);
  const BASE_SH = 15; // = 1.0
  function rgbs(r, g, b) { return 'rgb(' + Math.round(clamp(r, 0, 255)) + ',' + Math.round(clamp(g, 0, 255)) + ',' + Math.round(clamp(b, 0, 255)) + ')'; }
  function shadeTable(c) {
    const out = [];
    for (let i = 0; i < NS; i++) {
      const f = SHF[i];
      // 明るい側は少し白っぽく（照明の反射）
      const lift = f > 1 ? (f - 1) * 120 : 0;
      out.push(rgbs(c[0] * Math.min(f, 1) + lift, c[1] * Math.min(f, 1) + lift, c[2] * Math.min(f, 1) + lift));
    }
    return out;
  }
  const CARD = PALETTE.map(shadeTable);
  const GAP = shadeTable([30, 30, 38]);
  const SKINS = [[244, 200, 166], [228, 176, 134], [200, 144, 104], [164, 108, 72], [118, 78, 52], [250, 216, 190]].map(shadeTable);
  const SKIN_W = [0.26, 0.26, 0.18, 0.12, 0.08, 0.1];
  const HAIRS = [[28, 22, 20], [62, 42, 30], [112, 74, 42], [196, 156, 90], [96, 96, 100], [18, 18, 22], [150, 60, 40]].map(shadeTable);
  const HAIR_W = [0.36, 0.22, 0.12, 0.08, 0.08, 0.1, 0.04];
  const SHIRT_RGB = [[22, 46, 120], [234, 234, 238], [204, 40, 44], [38, 38, 46], [64, 112, 196], [244, 204, 40], [70, 140, 84], [150, 152, 158], [232, 122, 40], [120, 62, 128], [206, 186, 152], [52, 170, 204]];
  const SHIRTS = SHIRT_RGB.map(shadeTable);
  const SHIRT_W = [0.26, 0.14, 0.1, 0.1, 0.1, 0.05, 0.05, 0.06, 0.04, 0.03, 0.04, 0.03];
  const SEAT = shadeTable([38, 72, 150]);
  function pickW(ws) { let u = rand(), i = 0; for (; i < ws.length - 1; i++) { u -= ws[i]; if (u < 0) return i; } return i; }

  // ---------------------------------------------------------------- 状態
  const DOWN = 0, RAISE = 1, UP = 2, FLIP = 3, LOWER = 4;
  let W = 0, H = 0, DPR = 1, DW = 0, DH = 0;
  const G = {};
  let rows = [], ROWS = 0, COLS = 0, NB = 0, BLOCK = 16, AIS = 0.8;
  let cells = [], N = 0, target = null;
  let crOX = 0, crOY = 0;
  const pending = [], active = [];
  let numUp = 0;

  let phase = 'idle', phaseT = 0, now = 0;
  let lastWhistleT = -99;
  let pic = 0, lastTapT = -99, lastTransT = -99, signalT = -1, sweepStarted = false;
  let sweepOrigin = { x: 0, y: 0.1 };
  let transEndT = -1, animTickT = 0, nextAutoT = 0;
  const ripples = [];
  let patIdx = 0;
  const PATTERNS = ['lr', 'shine', 'center', 'up', 'rl', 'diag', 'rain', 'down', 'shineR'];

  // ---------------------------------------------------------------- レイアウト
  function buildLayout() {
    W = Math.max(200, window.innerWidth); H = Math.max(200, window.innerHeight);
    DPR = Math.min(2, window.devicePixelRatio || 1);
    DW = Math.round(W * DPR); DH = Math.round(H * DPR);
    bgC.width = DW; bgC.height = DH;
    bgC.style.width = W + 'px'; bgC.style.height = H + 'px';
    // 紙吹雪・花火などの全画面レイヤーは CSS ピクセル解像度で十分（合成の負担を 1/4 に）
    const FXR = DPR >= 1.5 ? 1 : DPR;
    FXS = FXR / DPR;
    fxC.width = Math.round(W * FXR); fxC.height = Math.round(H * FXR);
    fxC.style.width = W + 'px'; fxC.style.height = H + 'px';
    fxx.setTransform(FXS, 0, 0, FXS, 0, 0);
    const portrait = H > W;
    const A = portrait ? 2.05 : 2.85;
    let sw = DW * (portrait ? 0.95 : 0.9), sh = sw / A;
    const maxH = DH * (portrait ? 0.36 : 0.43);
    if (sh > maxH) { sh = maxH; sw = sh * A; }
    const cx = DW / 2;
    const yT = portrait ? DH * 0.27 : DH * 0.235;
    const yB = yT + sh;
    const taper = 0.88;
    G.cx = cx; G.yT = yT; G.yB = yB; G.sw = sw; G.sh = sh; G.A = sw / sh; G.taper = taper;
    G.portrait = portrait;

    NB = clamp(Math.round(sw / DPR / 165), 4, 8);
    COLS = NB * BLOCK;
    const units = COLS + (NB - 1) * AIS;
    const cellW = sw * (1 + taper) / 2 / units;
    const WG = 0.7;
    ROWS = clamp(Math.round(sh / (cellW * 0.97) - WG), 22, 60);
    const q = Math.pow(taper, 1 / (ROWS - 1));
    const WR = Math.round(ROWS * 0.34);
    let sum = 0;
    for (let i = 0; i < ROWS; i++) sum += Math.pow(q, i);
    sum += WG * Math.pow(q, WR);
    const h0 = sh / sum;
    rows = [];
    let y = yB;
    for (let r = 0; r < ROWS; r++) {
      if (r === WR) { G.walkBot = y; y -= WG * h0 * Math.pow(q, WR); G.walkTop = y; G.walkRow = r; }
      const hr = h0 * Math.pow(q, r);
      const yb = y, yt = y - hr, ym = (yb + yt) / 2;
      const wr = sw * (1 - (1 - taper) * (yB - ym) / sh);
      rows.push({ yt: yt, yb: yb, xl: cx - wr / 2, xr: cx + wr / 2, u: wr / units, h: hr });
      y = yt;
    }
    G.units = units;
    // 消失点（地平線）と各種の高さ
    G.yVP = yT + sh * 0.56;
    G.fasciaBot = yT - sh * 0.135;
    G.fasciaTop = G.fasciaBot - sh * 0.045;
    G.skyBot = G.fasciaTop;
    G.ledTop = yB + sh * 0.028;
    G.ledBot = yB + sh * 0.072;
    G.yF = G.ledBot + sh * 0.06; // 奥のタッチライン
    G.Kf = (G.yF - G.yVP) * 100;
    G.fF = sw * 1.0;
    // リーダー
    G.ldS = sh * 0.095;
    G.ldX = cx;
    G.ldY = G.yF + sh * 0.075;
    // 電光掲示板とリーダーだけの細長いキャンバス（毎フレーム描くのはここだけ）
    {
      const S = G.ldS;
      const sL = Math.floor((cx - sw / 2) / DPR) - 4, sR = Math.ceil((cx + sw / 2) / DPR) + 4;
      const sT = Math.floor((G.ldY - S * 2.45) / DPR) - 2, sB = Math.ceil((G.ldY + S * 0.15) / DPR) + 2;
      stC.style.left = sL + 'px'; stC.style.top = sT + 'px';
      stC.style.width = (sR - sL) + 'px'; stC.style.height = (sB - sT) + 'px';
      stC.width = Math.round((sR - sL) * DPR); stC.height = Math.round((sB - sT) * DPR);
      stOX = sL * DPR; stOY = sT * DPR;
    }

    // crowd キャンバス（スタンドの範囲だけ）
    const cssL = Math.floor((cx - sw / 2) / DPR) - 1, cssT = Math.floor(rows[ROWS - 1].yt / DPR) - 1;
    const cssR = Math.ceil((cx + sw / 2) / DPR) + 1, cssB = Math.ceil(yB / DPR) + 1;
    crC.style.left = cssL + 'px'; crC.style.top = cssT + 'px';
    crC.style.width = (cssR - cssL) + 'px'; crC.style.height = (cssB - cssT) + 'px';
    crC.width = Math.round((cssR - cssL) * DPR); crC.height = Math.round((cssB - cssT) * DPR);
    crOX = cssL * DPR; crOY = cssT * DPR;
  }

  function fanY(x, xe, ye) { return G.yVP + (ye - G.yVP) * (x - G.cx) / (xe - G.cx); }
  function groundY(Z) { return G.yVP + G.Kf / Z; }
  function groundX(X, Z) { return G.cx + G.fF * X / Z; }

  // ---------------------------------------------------------------- マス（観客1人＝カード1枚）
  function makeCells() {
    cells = []; N = 0;
    for (let r = 0; r < ROWS; r++) {
      const R = rows[r];
      const rn = r / (ROWS - 1);
      for (let j = 0; j < COLS; j++) {
        const ux = R.xl + R.u * (j + AIS * Math.floor(j / BLOCK));
        const x0 = Math.round(ux - crOX), x1 = Math.round(ux + R.u - crOX);
        const y0 = Math.round(R.yt - crOY), y1 = Math.round(R.yb - crOY);
        const w = x1 - x0, h = y1 - y0;
        const c = {
          i: N, r: r, j: j, x: x0, y: y0, w: w, h: h,
          nx: ((x0 + x1) / 2 + crOX - G.cx) / G.sh,
          ny: ((y0 + y1) / 2 + crOY - G.yT) / G.sh - 0.5,
          mx: Math.max(1, Math.round(w * 0.06)), my: Math.max(1, Math.round(h * 0.07)),
          st: DOWN, col: 0, from: 0, to: 0, t0: 0, dur: 0.3,
          pend: -1, pcol: -1, inP: false, ret: false, wob: 0,
          pose: 0, ola: false,
        };
        let s = BASE_SH - 0.4 - 3.0 * smooth(0.5, 1, rn) - 0.8 * Math.pow(Math.abs(c.nx) / (G.A / 2), 2) + (rand() - 0.5) * 1.4;
        s += lightAt((x0 + x1) / 2 + crOX, (y0 + y1) / 2 + crOY);
        c.sh = clamp(Math.round(s), 3, NS - 2);
        c.skin = pickW(SKIN_W); c.hair = pickW(HAIR_W); c.shirt = pickW(SHIRT_W);
        c.cap = rand() < 0.13 ? (rand() < 0.55 ? 0 : Math.floor(rand() * SHIRTS.length)) : -1;
        c.hdx = Math.round((rand() - 0.5) * w * 0.14);
        c.lag = rand() * 0.12 + (rand() < 0.012 ? 0.45 + rand() * 0.6 : 0);
        c.rnd = rand(); c.rnd2 = rand();
        cells.push(c); N++;
      }
    }
    target = new Uint8Array(N);
    computeTarget(0);
  }

  function computeTarget(t) {
    const fn = PICS[pic].fn, A = G.A;
    for (let i = 0; i < N; i++) target[i] = fn(cells[i].nx, cells[i].ny, t, A);
  }

  // ------------------------------------------------ マスの描画（crowd キャンバス）
  function disc(g, x, y, r) {
    if (r < 1.6) { g.fillRect(x - r, y - r, r * 2, r * 2); return; }
    g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  }

  function drawPerson(c, armsUp, lap, fast) {
    const g = crx, x = c.x, y = c.y, w = c.w, h = c.h, s = c.sh;
    g.clearRect(x, y, w, h);
    const lift = c.ola ? h * 0.1 : 0;
    const lean = c.pose === 4 ? h * 0.06 : 0;
    const bw = Math.max(2, Math.round(w * 0.66));
    const bx = x + ((w - bw) >> 1) + (c.pose === 1 ? -1 : c.pose === 2 ? 1 : 0);
    const by = Math.round(y + h * 0.58 - lift + lean);
    g.fillStyle = SHIRTS[c.shirt][s];
    g.fillRect(bx + 1, by - 1, bw - 2, 1);
    g.fillRect(bx, by, bw, y + h - by);
    const hr = Math.max(1.4, w * 0.2);
    const hx = x + w * 0.5 + c.hdx + (c.pose === 1 ? -w * 0.06 : c.pose === 2 ? w * 0.06 : 0);
    const hy = y + h * 0.38 - lift + lean;
    if (armsUp) {
      const aw = Math.max(1, Math.round(w * 0.13));
      const top = Math.round(y + h * 0.08 - lift * 0.5);
      g.fillRect(bx - (aw >> 1), top + 2, aw, by - top);
      g.fillRect(bx + bw - aw + (aw >> 1), top + 2, aw, by - top);
      g.fillStyle = SKINS[c.skin][s];
      g.fillRect(bx - (aw >> 1), top, aw, Math.max(1, aw));
      g.fillRect(bx + bw - aw + (aw >> 1), top, aw, Math.max(1, aw));
    }
    g.fillStyle = SKINS[c.skin][s];
    if (fast) { // アニメーション中の簡易版（円を描かない）
      g.fillRect(hx - hr, hy - hr, hr * 2, hr * 2);
      g.fillStyle = c.cap >= 0 ? SHIRTS[c.cap][Math.max(0, s - 1)] : HAIRS[c.hair][s];
      g.fillRect(hx - hr, hy - hr * 1.15, hr * 2, hr * 0.9);
      return;
    }
    disc(g, hx, hy, hr);
    if (c.cap >= 0) {
      g.fillStyle = SHIRTS[c.cap][Math.max(0, s - 1)];
      g.beginPath(); g.arc(hx, hy - hr * 0.15, hr * 1.05, Math.PI, 0); g.fill();
      g.fillRect(hx - hr * 1.2, hy - hr * 0.2, hr * 2.4, Math.max(1, hr * 0.3));
    } else {
      g.fillStyle = HAIRS[c.hair][s];
      g.beginPath(); g.arc(hx, hy - hr * 0.12, hr * 1.06, Math.PI * 0.95, Math.PI * 2.05); g.fill();
    }
    if (lap) {
      g.fillStyle = CARD[c.lapCol][Math.max(0, s - 4)];
      g.fillRect(Math.round(x + w * 0.28), Math.round(y + h * 0.78), Math.max(2, Math.round(w * 0.44)), Math.max(1, Math.round(h * 0.16)));
    }
  }

  function drawUp(c, col, si) {
    const g = crx;
    g.fillStyle = GAP[c.sh];
    g.fillRect(c.x, c.y, c.w, c.h);
    g.fillStyle = CARD[col][si];
    g.fillRect(c.x + c.mx, c.y + c.my, c.w - 2 * c.mx, c.h - 2 * c.my);
  }

  // カードをあげる途中: カードは毎フレーム大きくなる（前のフレームを必ず覆う）ので、
  // 人は開始時に1回だけ描き、あとはカードだけ重ねる（大勢が一斉にあげても軽い）
  function drawRaise(c, p, full) {
    const e = 1 - Math.pow(1 - p, 3);
    if (full) drawPerson(c, true, false, true);
    const w = c.w, h = c.h;
    const cw = lerp(w * 0.42, w - 2 * c.mx, e), ch = lerp(h * 0.16, h - 2 * c.my, e);
    const cy = lerp(c.y + h * 0.78, c.y + c.my, e);
    crx.fillStyle = CARD[c.to][clamp(c.sh + c.wob - Math.round((1 - e) * 5), 0, NS - 1)];
    crx.fillRect(c.x + (w - cw) / 2, cy, cw, ch);
  }

  function drawFlip(c, p) {
    const g = crx, x = c.x, y = c.y, w = c.w, h = c.h;
    const a = Math.cos(p * Math.PI), sc = Math.abs(a);
    const col = p < 0.5 ? c.from : c.to;
    g.fillStyle = GAP[c.sh];
    g.fillRect(x, y, w, h);
    if (sc < 0.65) { // カードが横向きの瞬間だけ、うしろの顔がのぞく
      g.fillStyle = SKINS[c.skin][Math.max(0, c.sh - 5)];
      const fr = Math.max(1, Math.round(w * 0.17));
      g.fillRect(x + (w >> 1) + c.hdx - fr, y + Math.round(h * 0.4) - fr, fr * 2, fr * 2);
    }
    const ih = h - 2 * c.my;
    const ch = Math.max(1, Math.round(ih * sc));
    const si = clamp(c.sh + c.wob - Math.round((1 - sc) * 6), 0, NS - 1);
    g.fillStyle = CARD[col][si];
    g.fillRect(x + c.mx, y + c.my + ((ih - ch) >> 1), w - 2 * c.mx, ch);
  }

  function drawCell(c) {
    if (c.st === DOWN) drawPerson(c, c.ola || c.pose === 3, !c.ola && c.pose !== 3);
    else if (c.st === UP) drawUp(c, c.col, clamp(c.sh + c.wob, 0, NS - 1));
  }

  function drawAllCells() {
    crx.clearRect(0, 0, crC.width, crC.height);
    for (let i = 0; i < N; i++) drawCell(cells[i]);
  }

  // ------------------------------------------------ 予約とアニメーション
  function schedule(c, t, col) {
    c.pend = t; c.pcol = col;
    if (!c.inP) { c.inP = true; pending.push(c); }
  }
  let startsThisFrame = 0;
  function startRaise(c, col) {
    c.st = RAISE; c.to = col; c.t0 = now; c.dur = 0.42 + rand() * 0.14;
    drawPerson(c, true, false);
    active.push(c); startsThisFrame++;
  }
  function startFlip(c, col, dur) {
    c.st = FLIP; c.from = c.col; c.to = col; c.t0 = now; c.dur = dur * (0.88 + rand() * 0.24);
    active.push(c); startsThisFrame++;
  }

  function startLower(c) {
    c.st = LOWER; c.to = c.col; c.t0 = now; c.dur = 0.36 + rand() * 0.12;
    active.push(c); startsThisFrame++;
  }

  function processPending() {
    let w = 0;
    for (let k = 0; k < pending.length; k++) {
      const c = pending[k];
      if (c.pend > now || c.st === RAISE || c.st === FLIP || c.st === LOWER) { pending[w++] = c; continue; }
      if (c.pcol === -2) { // カードをおろす
        c.inP = false; c.pend = -1;
        if (c.st === UP) startLower(c);
        continue;
      }
      const col = c.pcol >= 0 ? c.pcol : target[c.i];
      c.inP = false; c.pend = -1;
      if (c.st === DOWN) startRaise(c, col);
      else if (c.st === UP && col !== c.col) startFlip(c, col, c.pcol >= 0 ? 0.24 : 0.32);
      else if (c.ret) { c.ret = false; }
    }
    pending.length = w;
  }

  function processActive() {
    let w = 0;
    for (let k = 0; k < active.length; k++) {
      const c = active[k];
      const p = (now - c.t0) / c.dur;
      if (p >= 1) {
        if (c.st === LOWER) { c.st = DOWN; numUp--; c.pose = 0; c.ola = false; drawCell(c); continue; }
        if (c.st === RAISE) numUp++;
        c.st = UP; c.col = c.to;
        drawUp(c, c.col, clamp(c.sh + c.wob, 0, NS - 1));
        if (c.ret) { c.ret = false; schedule(c, now + 0.1 + rand() * 0.06, -1); }
      } else {
        if (c.st === RAISE) drawRaise(c, p, false); else if (c.st === LOWER) drawRaise(c, 1 - p, true); else drawFlip(c, p);
        active[w++] = c;
      }
    }
    active.length = w;
  }

  // 絵のアニメーション（ウインク・波・炎など）— 0.25秒ごとに「合図」で一斉に差し替え
  function animTick() {
    const fn = PICS[pic].fn, A = G.A;
    for (let i = 0; i < N; i++) {
      const c = cells[i];
      const v = fn(c.nx, c.ny, now, A);
      target[i] = v;
      if (c.st === UP && !c.inP && !c.ret && c.col !== v) startFlip(c, v, 0.17);
    }
  }

  // 観客の小さな動き
  function ambient(dt) {
    if (phase === 'idle' || phase === 'raise') {
      // もぞもぞ
      const k = Math.min(12, Math.floor(N * 0.035 * dt + rand()));
      for (let n = 0; n < k; n++) {
        const c = cells[(rand() * N) | 0];
        if (c.st !== DOWN || c.inP) continue;
        const u = rand();
        c.pose = u < 0.55 ? 0 : u < 0.7 ? 1 : u < 0.85 ? 2 : u < 0.93 ? 3 : 4;
        if (phase === 'raise' && c.pose === 3) c.pose = 0;
        drawCell(c);
      }
    }
    if (phase === 'idle') {
      // ウェーブ（ひとりずつ立って手をあげる波）
      const cyc = 7.5, ph = (now - 1.2) % cyc;
      const span = G.A + 0.8;
      const ox = ph > 0 && now > 1.2 ? -G.A / 2 - 0.4 + ph * (span / 3.2) : -99;
      for (let i = 0; i < N; i++) {
        const c = cells[i];
        if (c.st !== DOWN) continue;
        const d = ox - c.nx + (c.rnd - 0.5) * 0.06;
        const on = d > 0 && d < 0.24;
        if (on !== c.ola) { c.ola = on; drawCell(c); }
      }
    } else if (phase === 'raise') {
      for (let i = 0; i < N; i++) { const c = cells[i]; if (c.ola) { c.ola = false; if (c.st === DOWN) drawCell(c); } }
    }
    // カードのゆらぎ
    if (phase !== 'idle') {
      const climax = phase === 'climax';
      const rate = climax ? 0.05 : 0.008;
      const amp = climax ? 2 : 1;
      const k = Math.min(400, Math.floor(N * rate * 60 * dt + rand()));
      for (let n = 0; n < k; n++) {
        const c = cells[(rand() * N) | 0];
        if (c.st !== UP || c.inP) continue;
        const nw = Math.round((rand() * 2 - 1) * amp);
        if (nw === c.wob) continue;
        c.wob = nw;
        drawUp(c, c.col, clamp(c.sh + c.wob, 0, NS - 1));
      }
    }
  }

  // ------------------------------------------------ 進行
  function toNorm(dx, dy) {
    return {
      x: clamp((dx - G.cx) / G.sh, -G.A / 2, G.A / 2),
      y: clamp((dy - G.yT) / G.sh - 0.5, -0.5, 0.5),
    };
  }
  function normToScreen(nx, ny) { return { x: G.cx + nx * G.sh, y: G.yT + (ny + 0.5) * G.sh }; }

  function rippleRaise(nx, ny, R) {
    R = R || 0.4;
    ripples.push({ x: nx, y: ny, r: R });
    for (let i = 0; i < N; i++) {
      const c = cells[i];
      if (c.st !== DOWN || c.inP) continue;
      const dx = c.nx - nx, dy = c.ny - ny;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < R * (0.8 + 0.4 * c.rnd)) schedule(c, now + d / 1.4 + c.lag * 0.6, -1);
    }
    const s = normToScreen(nx, ny);
    waves.push({ x: s.x, y: s.y, t: now, r: R * G.sh });
  }

  function startSignal(tap) {
    phase = 'raise'; phaseT = 0; signalT = now;
    computeTarget(now);
    AU.whistle(false); AU.drum(0.35);
    AU.setCrowd(0.42); AU.cheer(0.35);
    leader.signal();
    const p = tap || { x: 0, y: 0.05 };
    sweepOrigin = p;
    later(0.45, function () { rippleRaise(p.x, p.y, 0.42); });
  }

  function startSweep() {
    sweepStarted = true;
    const o = sweepOrigin;
    for (let i = 0; i < N; i++) {
      const c = cells[i];
      if (c.st !== DOWN || c.inP) continue;
      const dx = c.nx - o.x, dy = c.ny - o.y;
      schedule(c, now + 0.25 + Math.sqrt(dx * dx + dy * dy) / 1.05 + c.lag, -1);
    }
    leader.signal();
    AU.whistle(false); AU.cheer(0.45);
  }

  function startClimax() {
    phase = 'climax'; phaseT = 0;
    AU.fanfare(); AU.cheer(1.1); AU.applause(5.5, 46); AU.setCrowd(0.5); AU.woo(2.6, 0.035);
    AU.cannon(-0.6); later(0.12, function () { AU.cannon(0.6); });
    cannon(-1); cannon(1);
    later(1.4, function () { launchFirework(G.cx - G.sw * 0.3); });
    later(2.0, function () { launchFirework(G.cx + G.sw * 0.25); });
    later(2.7, function () { launchFirework(G.cx - G.sw * 0.05); });
    later(3.5, function () { launchFirework(G.cx + G.sw * 0.4); });
    later(4.1, function () { launchFirework(G.cx - G.sw * 0.42); });
    later(4.4, function () { cannon(-1); cannon(1); AU.cannon(0); });
    phonesOn = true;
    leader.party = 6;
  }

  function nextPicture(pattern, tap) {
    pic = (pic + 1) % PICS.length;
    lastTransT = now;
    computeTarget(now);
    const A = G.A;
    let maxD = 0;
    const shine = pattern === 'shine' || pattern === 'shineR' || pattern === 'tapShine';
    for (let i = 0; i < N; i++) {
      const c = cells[i];
      let d;
      switch (pattern) {
        case 'lr': case 'shine': d = (c.nx + A / 2) / A * 1.7; break;
        case 'rl': case 'shineR': d = (A / 2 - c.nx) / A * 1.7; break;
        case 'center': d = Math.sqrt(c.nx * c.nx + c.ny * c.ny * 1.6) / (A / 2) * 1.5; break;
        case 'up': d = (0.5 - c.ny) * 1.5; break;
        case 'down': d = (c.ny + 0.5) * 1.5; break;
        case 'diag': d = ((c.nx + A / 2) / A * 0.65 + (0.5 - c.ny) * 0.35) * 1.9; break;
        case 'rain': d = c.rnd2 * 1.5; break;
        default: { const dx = c.nx - tap.x, dy = c.ny - tap.y; d = Math.sqrt(dx * dx + dy * dy) / 1.5; }
      }
      d += c.lag * 0.8;
      if (d > maxD) maxD = d;
      if (shine && c.st === UP) {
        c.ret = true;
        schedule(c, now + 0.12 + d, 0);
      } else {
        schedule(c, now + 0.12 + d, -1);
      }
    }
    transEndT = now + maxD + (shine ? 0.9 : 0.5);
    nextAutoT = now + 9.5;
    AU.drum(0.28);
    AU.cheer(0.2);
    leader.signal();
    if (tap) { const s = normToScreen(tap.x, tap.y); waves.push({ x: s.x, y: s.y, t: now, r: G.sh * 0.6 }); }
  }

  // ひとまわりしたら、みんなでカードをおろして拍手 → また最初から
  function startLowerAll(tap) {
    phase = 'lower'; phaseT = 0;
    const A = G.A;
    for (let i = 0; i < N; i++) {
      const c = cells[i];
      c.ret = false;
      let d;
      if (tap) { const dx = c.nx - tap.x, dy = c.ny - tap.y; d = Math.sqrt(dx * dx + dy * dy) / 1.3; }
      else d = (A / 2 - c.nx) / A * 2.0;
      schedule(c, now + 0.2 + d + c.lag, -2);
    }
    AU.cheer(0.9); AU.applause(5, 50); AU.drum(0.3); AU.woo(2.0, 0.028);
    leader.party = 2.5;
    phonesOn = false;
  }
  function resetToIdle() {
    phase = 'idle'; phaseT = 0; pic = 0;
    computeTarget(now);
    ripples.length = 0; sweepStarted = false; signalT = -1; transEndT = -1; patIdx = 0;
    AU.setCrowd(0.3);
  }

  function update(dt) {
    phaseT += dt;
    if (phase === 'idle') {
      if (phaseT > 9) startSignal(null);
    } else if (phase === 'raise') {
      const since = now - signalT;
      // 早めにあげる人（ぽつぽつ）
      if (since > 0.8) {
        const k = Math.floor(N * 0.007 * dt + rand());
        for (let n = 0; n < k; n++) {
          const c = cells[(rand() * N) | 0];
          if (c.st === DOWN && !c.inP) schedule(c, now, -1);
        }
      }
      if (!sweepStarted && (since > 16 || (now - Math.max(lastTapT, signalT) > 4.5 && since > 4.5))) startSweep();
      if (numUp >= N && active.length === 0 && pending.length === 0) startClimax();
    } else if (phase === 'climax') {
      if (phaseT > 6.5) { phase = 'after'; phaseT = 0; AU.setCrowd(0.36); nextPicture('lr', null); }
    } else if (phase === 'after') {
      if (now > nextAutoT) {
        if (pic === PICS.length - 1) startLowerAll(null);
        else { nextPicture(PATTERNS[patIdx % PATTERNS.length], null); patIdx++; }
      }
      if (transEndT > 0 && now > transEndT) { transEndT = -1; AU.cheer(0.4); AU.applause(2.5, 40); AU.woo(1.4, 0.018); }
    } else if (phase === 'lower') {
      if (numUp <= 0 && active.length === 0 && pending.length === 0) resetToIdle();
    }
    if (phase !== 'idle' && phase !== 'lower') {
      animTickT -= dt;
      if (animTickT <= 0) { animTickT += 0.25; if (animTickT < 0) animTickT = 0.25; animTick(); }
    }
    // 遅延実行
    for (let k = timers.length - 1; k >= 0; k--) {
      if (now >= timers[k].t) { const f = timers[k].f; timers.splice(k, 1); f(); }
    }
  }
  const timers = [];
  function later(sec, f) { timers.push({ t: now + sec, f: f }); }

  // ---------------------------------------------------------------- 入力
  function onTap(cssX, cssY) {
    AU.init();
    const dx = cssX * DPR, dy = cssY * DPR;
    const p = toNorm(dx, dy);
    const pan = clamp((dx - G.cx) / (G.sw / 2), -1, 1) * 0.7;
    rings.push({ x: dx, y: dy, t: now });
    lastTapT = now;
    leader.point(p.x);
    if (phase === 'idle') {
      startSignal(p);
    } else if (phase === 'raise') {
      if (now - lastWhistleT > 0.7) { AU.whistle(true); lastWhistleT = now; }
      sweepOrigin = p;
      rippleRaise(p.x, p.y, 0.4);
    } else if (phase === 'lower') {
      puff(dx, dy); AU.pop(pan);
    } else if (phase === 'climax') {
      launchFirework(clamp(dx, G.cx - G.sw * 0.48, G.cx + G.sw * 0.48));
      AU.pop(pan);
    } else {
      if (now - lastTransT > 1.5) {
        if (pic === PICS.length - 1) startLowerAll(p);
        else nextPicture(rand() < 0.6 ? 'tap' : 'tapShine', p);
      }
      else { puff(dx, dy); AU.pop(pan); }
    }
  }
  fxC.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    onTap(e.clientX, e.clientY);
  }, { passive: false });
  // iOS では touchend / click でも音を解禁しておく
  fxC.addEventListener('touchend', function () { AU.init(); });
  fxC.addEventListener('click', function () { AU.init(); });
  fxC.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  document.addEventListener('touchmove', function (e) { e.preventDefault(); }, { passive: false });
  document.addEventListener('gesturestart', function (e) { e.preventDefault(); });

  // ---------------------------------------------------------------- 背景
  function poly(g, pts) {
    g.beginPath(); g.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
    g.closePath(); g.fill();
  }

  function drawBackground() {
    const g = bgx, cx = G.cx, sh = G.sh, sw = G.sw;
    const rTop = rows[ROWS - 1], rBot = rows[0];
    G.phoneSpots = [];

    // 空（夕暮れ）
    let gr = g.createLinearGradient(0, 0, 0, G.fasciaBot);
    gr.addColorStop(0, '#060d26'); gr.addColorStop(0.45, '#142a5e'); gr.addColorStop(0.8, '#34508c'); gr.addColorStop(1, '#5d6aa0');
    g.fillStyle = gr; g.fillRect(0, 0, DW, DH);
    // うすい雲
    for (let k = 0; k < 7; k++) {
      const x = rand() * DW, y = G.skyBot * (0.25 + rand() * 0.6), rx = DW * (0.12 + rand() * 0.2), ry = sh * (0.015 + rand() * 0.025);
      g.save(); g.translate(x, y); g.scale(1, ry / rx);
      const cg = g.createRadialGradient(0, 0, 0, 0, 0, rx);
      cg.addColorStop(0, 'rgba(180,150,200,0.13)'); cg.addColorStop(1, 'rgba(180,150,200,0)');
      g.fillStyle = cg; g.beginPath(); g.arc(0, 0, rx, 0, TAU); g.fill(); g.restore();
    }
    // 星
    for (let k = 0; k < 70; k++) {
      g.globalAlpha = 0.25 + rand() * 0.6;
      g.fillStyle = '#fff';
      const s = DPR * (rand() < 0.15 ? 1.6 : 1);
      g.fillRect(rand() * DW, rand() * G.skyBot * 0.65, s, s);
    }
    g.globalAlpha = 1;

    // 月
    {
      const mx = DW * (G.portrait ? 0.72 : 0.8), my = G.skyBot * (G.portrait ? 0.3 : 0.32), mr = sh * 0.035;
      glow(g, mx, my, mr * 5, 'rgba(220,225,255,0.12)');
      g.fillStyle = '#f3efd8'; g.beginPath(); g.arc(mx, my, mr, 0, TAU); g.fill();
      g.fillStyle = 'rgba(190,185,160,0.35)';
      g.beginPath(); g.arc(mx - mr * 0.3, my - mr * 0.2, mr * 0.22, 0, TAU); g.fill();
      g.beginPath(); g.arc(mx + mr * 0.35, my + mr * 0.3, mr * 0.16, 0, TAU); g.fill();
    }
    // 照明塔（四隅）
    drawTower(g, DW * (G.portrait ? 0.06 : 0.035), -1);
    drawTower(g, DW * (G.portrait ? 0.94 : 0.965), 1);

    // ピッチ（スタンドより先に全体を塗る）
    drawField(g);

    // 左右のスタンド（ボウルの続き）
    drawCorner(g, -1); drawCorner(g, 1);
    // スマホのライトを描く範囲（左右のまとまりごと）
    G.phoneBoxes = [];
    for (let side = -1; side <= 1; side += 2) {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const p of G.phoneSpots) {
        if ((p[0] < cx) !== (side < 0)) continue;
        x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]);
      }
      if (x1 > x0) G.phoneBoxes.push([x0, y0, x1, y1]);
    }

    // 屋根の裏・ボックス席・後ろの壁
    const wallTop = G.yT - sh * 0.022, suiteTop = G.yT - sh * 0.08;
    const roofW = sw * 1.02;
    gr = g.createLinearGradient(0, G.fasciaBot, 0, suiteTop);
    gr.addColorStop(0, '#2e3446'); gr.addColorStop(1, '#151925');
    g.fillStyle = gr;
    poly(g, [cx - roofW / 2, G.fasciaBot, cx + roofW / 2, G.fasciaBot, rTop.xr + rTop.u * 2, suiteTop, rTop.xl - rTop.u * 2, suiteTop]);
    // 屋根の骨組み
    g.strokeStyle = 'rgba(120,130,160,0.25)'; g.lineWidth = Math.max(1, DPR * 0.8);
    for (let k = 0; k <= 24; k++) {
      const t = k / 24;
      g.beginPath();
      g.moveTo(cx - roofW / 2 + roofW * t, G.fasciaBot);
      g.lineTo(rTop.xl - rTop.u * 2 + (rTop.xr - rTop.xl + rTop.u * 4) * t, suiteTop);
      g.stroke();
    }
    // ボックス席の窓（あかり）
    const sx0 = rTop.xl - rTop.u * 2, sx1 = rTop.xr + rTop.u * 2;
    g.fillStyle = '#20242f'; g.fillRect(sx0, suiteTop, sx1 - sx0, wallTop - suiteTop);
    const nWin = Math.round((sx1 - sx0) / (sh * 0.075));
    const ww = (sx1 - sx0) / nWin;
    for (let k = 0; k < nWin; k++) {
      const lit = rand();
      g.fillStyle = lit < 0.75 ? 'rgb(' + (190 + rand() * 50 | 0) + ',' + (160 + rand() * 40 | 0) + ',' + (110 + rand() * 30 | 0) + ')' : '#3a3f4e';
      g.fillRect(sx0 + k * ww + DPR, suiteTop + DPR * 1.5, ww - DPR * 2, (wallTop - suiteTop) * 0.62);
      // 窓の中の人影
      if (lit < 0.75 && rand() < 0.7) {
        g.fillStyle = 'rgba(40,30,30,0.55)';
        const px = sx0 + k * ww + ww * (0.2 + rand() * 0.5);
        g.fillRect(px, suiteTop + (wallTop - suiteTop) * 0.3, ww * 0.12, (wallTop - suiteTop) * 0.34);
      }
    }
    g.fillStyle = '#666a74'; g.fillRect(sx0, suiteTop + (wallTop - suiteTop) * 0.66, sx1 - sx0, (wallTop - suiteTop) * 0.34);
    g.fillStyle = '#808590'; g.fillRect(sx0, suiteTop + (wallTop - suiteTop) * 0.66, sx1 - sx0, Math.max(1, DPR));
    // 後ろの壁
    g.fillStyle = '#4b4f59';
    g.fillRect(rTop.xl - rTop.u * 2, wallTop, rTop.xr - rTop.xl + rTop.u * 4, G.yT - wallTop + 2);

    // 屋根の前面（ファサード）と照明
    gr = g.createLinearGradient(0, G.fasciaTop, 0, G.fasciaBot);
    gr.addColorStop(0, '#8d93a3'); gr.addColorStop(0.5, '#c8ccd6'); gr.addColorStop(1, '#5f6575');
    g.fillStyle = gr;
    g.fillRect(cx - roofW / 2, G.fasciaTop, roofW, G.fasciaBot - G.fasciaTop);
    g.fillStyle = '#3b404e'; g.fillRect(cx - roofW / 2, G.fasciaBot - DPR * 2, roofW, DPR * 2);
    const nL = 12;
    for (let k = 0; k < nL; k++) {
      const lx = cx - roofW / 2 + roofW * (k + 0.5) / nL, ly = G.fasciaBot + sh * 0.004;
      glow(g, lx, ly, sh * 0.16, 'rgba(255,244,210,0.16)');
      glow(g, lx, ly, sh * 0.045, 'rgba(255,250,235,0.55)');
      g.fillStyle = '#fffdf4';
      g.fillRect(lx - sh * 0.022, ly - sh * 0.006, sh * 0.044, sh * 0.012);
    }

    // メインスタンド
    // 土台のコンクリート
    gr = g.createLinearGradient(0, rTop.yt, 0, G.yB);
    gr.addColorStop(0, '#3b3e47'); gr.addColorStop(1, '#5b5e67');
    g.fillStyle = gr;
    poly(g, [rBot.xl - 1, G.yB + 1, rBot.xr + 1, G.yB + 1, rTop.xr + 1, rTop.yt - 1, rTop.xl - 1, rTop.yt - 1]);
    // 通路（階段）
    for (let r = 0; r < ROWS; r++) {
      const R = rows[r];
      const shf = 0.75 + 0.25 * (1 - r / ROWS);
      for (let a = 1; a < NB; a++) {
        const ax = R.xl + R.u * (a * BLOCK + AIS * (a - 1));
        const aw = R.u * AIS;
        g.fillStyle = rgbs(128 * shf, 130 * shf, 136 * shf);
        g.fillRect(ax, R.yt, aw, R.yb - R.yt);
        g.fillStyle = rgbs(165 * shf, 168 * shf, 174 * shf);
        g.fillRect(ax, R.yb - Math.max(1, (R.yb - R.yt) * 0.18), aw, Math.max(1, (R.yb - R.yt) * 0.18));
        g.fillStyle = rgbs(190 * shf, 194 * shf, 200 * shf);
        g.fillRect(ax + aw * 0.47, R.yt, Math.max(1, DPR * 0.7), R.yb - R.yt);
      }
      // 段差のふち
      g.fillStyle = rgbs(118 * shf, 120 * shf, 126 * shf);
      g.fillRect(R.xl, R.yb - Math.max(1, R.h * 0.1), R.xr - R.xl, Math.max(1, R.h * 0.1));
    }
    // 座席の背もたれ
    for (let i = 0; i < N; i++) {
      const c = cells[i];
      const x = c.x + crOX, y = c.y + crOY;
      g.fillStyle = SEAT[c.sh];
      g.fillRect(x + c.w * 0.1, y + c.h * 0.46, c.w * 0.8, c.h * 0.4);
      g.fillStyle = SEAT[Math.min(NS - 1, c.sh + 3)];
      g.fillRect(x + c.w * 0.1, y + c.h * 0.46, c.w * 0.8, Math.max(1, c.h * 0.07));
    }
    // 中段の通路と手すり
    {
      const R = rows[G.walkRow];
      const yb = G.walkBot, yt = G.walkTop;
      const wl = R.xl - R.u * 0.3, wr = R.xr + R.u * 0.3;
      g.fillStyle = '#7d8089'; g.fillRect(wl, yt, wr - wl, yb - yt);
      g.fillStyle = '#9a9da6'; g.fillRect(wl, yt, wr - wl, (yb - yt) * 0.35);
      g.fillStyle = '#55585f'; g.fillRect(wl, yb - (yb - yt) * 0.2, wr - wl, (yb - yt) * 0.2);
      g.fillStyle = '#c9ccd3'; g.fillRect(wl, yt + (yb - yt) * 0.55, wr - wl, Math.max(1, DPR * 0.8));
      for (let k = 0; k <= NB * 4; k++) g.fillRect(wl + (wr - wl) * k / (NB * 4), yt + (yb - yt) * 0.55, Math.max(1, DPR * 0.7), (yb - yt) * 0.45);
    }
    // 照明の当たり方（上の方は屋根の影）
    gr = g.createLinearGradient(0, rTop.yt, 0, rTop.yt + sh * 0.3);
    gr.addColorStop(0, 'rgba(5,8,20,0.35)'); gr.addColorStop(1, 'rgba(5,8,20,0)');
    g.fillStyle = gr; g.fillRect(rTop.xl - rTop.u * 3, rTop.yt - 2, rTop.xr - rTop.xl + rTop.u * 6, sh * 0.3);

    // 最前列の壁と電光掲示板の枠
    const fw = rBot.xr - rBot.xl;
    gr = g.createLinearGradient(0, G.yB, 0, G.ledTop);
    gr.addColorStop(0, '#9a9ea8'); gr.addColorStop(1, '#6d717b');
    g.fillStyle = gr; g.fillRect(rBot.xl - rBot.u, G.yB, fw + rBot.u * 2, G.ledTop - G.yB + 1);
    g.fillStyle = '#c6c9d0'; g.fillRect(rBot.xl - rBot.u, G.yB, fw + rBot.u * 2, Math.max(1, DPR));
    g.fillStyle = '#07080c'; g.fillRect(rBot.xl - rBot.u, G.ledTop, fw + rBot.u * 2, G.ledBot - G.ledTop);
    g.fillStyle = '#2a2d36'; g.fillRect(rBot.xl - rBot.u, G.ledBot, fw + rBot.u * 2, DPR * 1.5);
    G.ledX0 = rBot.xl - rBot.u + DPR * 2; G.ledX1 = rBot.xr + rBot.u - DPR * 2;

    // ピッチ脇: リーダーの台
    {
      const S = G.ldS, x = G.ldX, y = G.ldY;
      g.fillStyle = 'rgba(0,0,0,0.3)';
      g.beginPath(); g.ellipse(x, y + S * 0.36, S * 0.55, S * 0.08, 0, 0, TAU); g.fill();
      g.fillStyle = '#e9ebf0'; g.fillRect(x - S * 0.34, y, S * 0.68, S * 0.34);
      g.fillStyle = '#c3c6ce'; g.fillRect(x - S * 0.34, y, S * 0.68, S * 0.06);
      g.fillStyle = '#b02a30'; g.fillRect(x - S * 0.34, y + S * 0.16, S * 0.68, S * 0.05);
    }
  }

  function glow(g, x, y, r, col) {
    const gg = g.createRadialGradient(x, y, 0, x, y, r);
    gg.addColorStop(0, col); gg.addColorStop(1, 'rgba(255,240,200,0)');
    g.fillStyle = gg; g.fillRect(x - r, y - r, r * 2, r * 2);
  }

  function drawTower(g, x, side) {
    const sh = G.sh;
    const top = G.portrait ? G.skyBot * 0.35 : G.skyBot * 0.12;
    const bot = G.fasciaBot + sh * 0.1;
    g.fillStyle = '#1c2132';
    g.beginPath();
    g.moveTo(x - sh * 0.012, bot); g.lineTo(x + sh * 0.012, bot); g.lineTo(x + sh * 0.006, top); g.lineTo(x - sh * 0.006, top);
    g.closePath(); g.fill();
    const bw = sh * 0.13, bh = sh * 0.07;
    const bx = x - bw / 2 - side * sh * 0.02, by = top - bh * 0.6;
    glow(g, bx + bw / 2, by + bh / 2, sh * 0.45, 'rgba(255,240,210,0.18)');
    g.fillStyle = '#262b3b'; g.fillRect(bx - sh * 0.005, by - sh * 0.005, bw + sh * 0.01, bh + sh * 0.01);
    for (let iy = 0; iy < 3; iy++) for (let ix = 0; ix < 5; ix++) {
      const lx = bx + (ix + 0.5) * bw / 5, ly = by + (iy + 0.5) * bh / 3;
      glow(g, lx, ly, bh * 0.4, 'rgba(255,252,240,0.6)');
      g.fillStyle = '#fffef6'; g.fillRect(lx - bw * 0.06, ly - bh * 0.1, bw * 0.12, bh * 0.2);
    }
  }

  function drawField(g) {
    const sh = G.sh;
    const y0 = G.yB - 4;
    // 芝生の縞（奥から手前へ）
    const step = 5.25;
    let Z = 140;
    let k = Math.floor(Z / step);
    let yPrev = Math.max(y0, groundY(Z));
    g.fillStyle = '#2f6e30'; g.fillRect(0, y0, DW, DH - y0);
    while (yPrev < DH) {
      const Zn = (k) * step;
      const yn = Zn <= 0 ? DH : Math.min(DH, groundY(Zn));
      g.fillStyle = (k & 1) ? '#3b8a3a' : '#327a33';
      g.fillRect(0, yPrev, DW, yn - yPrev + 1);
      yPrev = yn; k--;
      if (k <= 0) break;
    }
    // 芝のざらざら
    for (let n = 0; n < 2200; n++) {
      const y = y0 + Math.pow(rand(), 0.8) * (DH - y0);
      const s = DPR * (0.6 + (y - y0) / (DH - y0) * 1.6);
      g.fillStyle = rand() < 0.5 ? 'rgba(20,60,20,0.25)' : 'rgba(120,190,100,0.18)';
      g.fillRect(rand() * DW, y, s, s * 0.6);
    }
    // ライン
    g.strokeStyle = 'rgba(240,245,240,0.85)';
    g.fillStyle = 'rgba(240,245,240,0.85)';
    const lw = function (Zv) { return Math.max(1, G.fF * 0.12 / Zv); };
    function line3(X1, Z1, X2, Z2) {
      const n = 24;
      for (let i = 0; i < n; i++) {
        const a = i / n, b = (i + 1) / n;
        const Xa = lerp(X1, X2, a), Za = lerp(Z1, Z2, a), Xb = lerp(X1, X2, b), Zb = lerp(Z1, Z2, b);
        g.lineWidth = lw((Za + Zb) / 2);
        g.beginPath(); g.moveTo(groundX(Xa, Za), groundY(Za)); g.lineTo(groundX(Xb, Zb), groundY(Zb)); g.stroke();
      }
    }
    line3(-52.5, 100, 52.5, 100);
    line3(-52.5, 33, 52.5, 33);
    line3(-52.5, 100, -52.5, 33);
    line3(52.5, 100, 52.5, 33);
    line3(0, 100, 0, 33);
    // センターサークル
    {
      const n = 72;
      for (let i = 0; i < n; i++) {
        const a = i / n * TAU, b = (i + 1) / n * TAU;
        const Za = 66.5 + 9.15 * Math.sin(a), Zb = 66.5 + 9.15 * Math.sin(b);
        g.lineWidth = lw(Za);
        g.beginPath(); g.moveTo(groundX(9.15 * Math.cos(a), Za), groundY(Za)); g.lineTo(groundX(9.15 * Math.cos(b), Zb), groundY(Zb)); g.stroke();
      }
    }
    for (let s = -1; s <= 1; s += 2) {
      line3(s * 52.5, 86.66, s * 36, 86.66);
      line3(s * 36, 86.66, s * 36, 46.34);
      line3(s * 52.5, 77.5, s * 47, 77.5);
      line3(s * 47, 77.5, s * 47, 55.5);
      line3(s * 47, 55.5, s * 52.5, 55.5);
    }
    // 照明のむら・周辺を暗く
    const gr = g.createRadialGradient(G.cx, groundY(70), 0, G.cx, groundY(70), DW * 0.75);
    gr.addColorStop(0, 'rgba(255,255,230,0.06)'); gr.addColorStop(0.6, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,10,0,0.35)');
    g.fillStyle = gr; g.fillRect(0, y0, DW, DH - y0);
    // 奥のピッチ脇（カメラマンやスタッフの小さな影）
    for (let n = 0; n < 10; n++) {
      const X = (rand() < 0.5 ? -1 : 1) * (12 + rand() * 40), Z = 101.5 + rand() * 1.5;
      if (Math.abs(X) < 9) continue;
      const x = groundX(X, Z), y = groundY(Z), s = G.fF * 1.7 / Z;
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x - s * 0.2, y - s * 0.03, s * 0.4, s * 0.06);
      g.fillStyle = rand() < 0.5 ? '#1d2030' : '#d8dbe3';
      g.fillRect(x - s * 0.1, y - s * 0.62, s * 0.2, s * 0.62);
      g.fillStyle = '#c99d78'; g.fillRect(x - s * 0.07, y - s * 0.78, s * 0.14, s * 0.16);
    }
  }

  function drawCorner(g, side) {
    const sh = G.sh, cx = G.cx;
    const rTop = rows[ROWS - 1], rBot = rows[0];
    const edgeX = side < 0 ? -12 : DW + 12;
    const inner = function (R) { return side < 0 ? R.xl - R.u * 1.3 : R.xr + R.u * 1.3; };
    const xiT = inner(rTop), xiB = inner(rBot);
    const roofW = G.sw * 1.02;
    const fx = cx + side * roofW / 2;
    // 屋根
    g.fillStyle = '#9aa0ae';
    poly(g, [fx, G.fasciaTop, edgeX, fanY(edgeX, fx, G.fasciaTop), edgeX, fanY(edgeX, fx, G.fasciaBot), fx, G.fasciaBot]);
    const suiteTop = G.yT - sh * 0.08;
    g.fillStyle = '#1b1f2b';
    poly(g, [fx, G.fasciaBot, edgeX, fanY(edgeX, fx, G.fasciaBot), edgeX, fanY(edgeX, xiT, suiteTop), xiT, suiteTop]);
    g.fillStyle = '#4b4f59';
    poly(g, [xiT, suiteTop, edgeX, fanY(edgeX, xiT, suiteTop), edgeX, fanY(edgeX, xiT, rTop.yt), xiT, rTop.yt]);
    // ライト（ファサードの続き）
    for (let k = 1; k <= 3; k++) {
      const lx = fx + side * (Math.abs(edgeX - fx)) * (k / 3.5);
      const ly = fanY(lx, fx, G.fasciaBot);
      glow(g, lx, ly, sh * 0.1, 'rgba(255,244,210,0.2)');
      g.fillStyle = '#fffdf4'; g.fillRect(lx - sh * 0.018, ly - sh * 0.006, sh * 0.036, sh * 0.01);
    }
    // スタンドの土台
    g.fillStyle = '#42454e';
    poly(g, [side < 0 ? rTop.xl : rTop.xr, rTop.yt, edgeX, fanY(edgeX, xiT, rTop.yt), edgeX, fanY(edgeX, xiB, G.yB), side < 0 ? rBot.xl : rBot.xr, G.yB]);
    // 境目の階段
    g.fillStyle = '#7d8089';
    poly(g, [side < 0 ? rTop.xl : rTop.xr, rTop.yt, xiT, rTop.yt, xiB, G.yB, side < 0 ? rBot.xl : rBot.xr, G.yB]);
    // 列ごとの観客（奥の列から）
    for (let r = ROWS - 1; r >= 0; r--) {
      const R = rows[r];
      const xi = inner(R);
      const shf = 0.72 + 0.28 * (1 - smooth(0.5, 1, r / ROWS));
      // 段差
      g.fillStyle = rgbs(110 * shf, 112 * shf, 120 * shf);
      poly(g, [xi, R.yb - R.h * 0.12, edgeX, fanY(edgeX, xi, R.yb - R.h * 0.12), edgeX, fanY(edgeX, xi, R.yb), xi, R.yb]);
      let s = 1.0;
      for (let k = 0; k < 400; k++) {
        const x = cx + (xi - cx) / s;
        if ((side < 0 && x < -R.u * 3) || (side > 0 && x > DW + R.u * 3)) break;
        const sc = 1 / s;
        const yb = fanY(x, xi, R.yb), hh = R.h * sc, ww = R.u * sc;
        s -= 0.0105 * (0.9 + rand() * 0.2);
        if (rand() < 0.06) continue; // 空席
        // 座席
        g.fillStyle = SEAT[clamp(Math.round(BASE_SH * shf - 2), 0, NS - 1)];
        g.fillRect(x - ww * 0.3, yb - hh * 0.5, ww * 0.6, hh * 0.38);
        const sIdx = clamp(Math.round((BASE_SH - 1) * shf + (rand() - 0.5) * 2), 2, NS - 1);
        g.fillStyle = SHIRTS[pickW(SHIRT_W)][sIdx];
        g.fillRect(x - ww * 0.32, yb - hh * 0.44, ww * 0.64, hh * 0.44);
        if (rand() < 0.07) { g.fillRect(x - ww * 0.36, yb - hh * 0.95, ww * 0.12, hh * 0.55); }
        g.fillStyle = SKINS[pickW(SKIN_W)][sIdx];
        disc(g, x, yb - hh * 0.62, Math.max(1.2, ww * 0.2));
        g.fillStyle = HAIRS[pickW(HAIR_W)][sIdx];
        g.beginPath(); g.arc(x, yb - hh * 0.65, Math.max(1.2, ww * 0.21), Math.PI, 0); g.fill();
        if (rand() < 0.08) G.phoneSpots.push([x + ww * 0.1, yb - hh * 0.9, ww]);
      }
    }
    // 前の壁と掲示板（斜め）
    const wx = side < 0 ? rBot.xl - rBot.u : rBot.xr + rBot.u;
    g.fillStyle = '#80848e';
    poly(g, [wx, G.yB, edgeX, fanY(edgeX, wx, G.yB), edgeX, fanY(edgeX, wx, G.ledTop), wx, G.ledTop]);
    g.fillStyle = '#0b0d12';
    poly(g, [wx, G.ledTop, edgeX, fanY(edgeX, wx, G.ledTop), edgeX, fanY(edgeX, wx, G.ledBot), wx, G.ledBot]);
    // 斜めの掲示板の光（静止）
    const segs = 6;
    for (let k = 0; k < segs; k++) {
      const xa = lerp(wx, edgeX, k / segs), xb = lerp(wx, edgeX, (k + 0.92) / segs);
      g.fillStyle = ['#1f5fbf', '#e8a020', '#1f8f4f', '#c02a40', '#5050c0', '#18a0b8'][(k + (side > 0 ? 3 : 0)) % 6];
      g.globalAlpha = 0.75;
      poly(g, [xa, fanY(xa, wx, G.ledTop + DPR * 2), xb, fanY(xb, wx, G.ledTop + DPR * 2), xb, fanY(xb, wx, G.ledBot - DPR * 2), xa, fanY(xa, wx, G.ledBot - DPR * 2)]);
    }
    g.globalAlpha = 1;
  }

  function drawForeground(g) {
    const top = DH - Math.min(DH * 0.12, G.sh * 0.3);
    G.fgTop = top;
    // 前の列の背もたれ
    g.fillStyle = '#0d1018';
    g.fillRect(0, top + (DH - top) * 0.55, DW, DH);
    G.fgHeads = [];
    const n = Math.max(5, Math.round(DW / (G.sh * 0.34)));
    for (let k = 0; k < n; k++) {
      if (rand() < 0.18) continue;
      const x = (k + 0.3 + rand() * 0.4) * DW / n;
      const r = (DH - top) * (0.32 + rand() * 0.1);
      const y = top + r * 1.05 + rand() * r * 0.3;
      // 肩
      g.fillStyle = '#0b0e16';
      g.beginPath(); g.ellipse(x, y + r * 1.6, r * 1.9, r * 1.0, 0, Math.PI, 0); g.fill();
      g.fillRect(x - r * 1.9, y + r * 1.6, r * 3.8, DH);
      // 頭
      g.beginPath(); g.ellipse(x, y, r * 0.85, r, 0, 0, TAU); g.fill();
      if (rand() < 0.3) { // 帽子
        g.beginPath(); g.ellipse(x, y - r * 0.2, r * 0.95, r * 0.8, 0, Math.PI, 0); g.fill();
      }
      // ふちの光
      g.strokeStyle = 'rgba(120,140,190,0.35)'; g.lineWidth = Math.max(1, r * 0.08);
      g.beginPath(); g.ellipse(x, y, r * 0.83, r * 0.98, 0, Math.PI * 1.15, Math.PI * 1.85); g.stroke();
      G.fgHeads.push([x, y, r]);
    }
  }

  // ---------------------------------------------------------------- 電光掲示板（模様のみ）
  let ledPat = null, ledW = 0, ledH = 0;
  function buildLED() {
    ledH = Math.max(4, Math.round(G.ledBot - G.ledTop - DPR * 3));
    ledW = Math.round(ledH * 36);
    ledPat = document.createElement('canvas');
    ledPat.width = ledW; ledPat.height = ledH * 2;
    const g = ledPat.getContext('2d');
    const panels = 9, pw = ledW / panels;
    const cols = [['#1546b8', '#46b8f0'], ['#e07010', '#ffd030'], ['#0d7a3c', '#6fe070'], ['#b01830', '#ff7080'], ['#3a2aa0', '#a090ff'], ['#0a8aa0', '#7ff0f0'], ['#c04a00', '#ffb060'], ['#1546b8', '#ffffff'], ['#801890', '#ff90e0']];
    for (let row = 0; row < 2; row++) {
      for (let p = 0; p < panels; p++) {
        const x = p * pw, y = row * ledH;
        const c = row === 0 ? cols[p] : cols[(p * 4) % panels];
        const gr = g.createLinearGradient(x, 0, x + pw, 0);
        gr.addColorStop(0, c[0]); gr.addColorStop(1, row === 0 ? c[0] : c[1]);
        g.fillStyle = gr; g.fillRect(x, y, pw, ledH);
        g.fillStyle = c[1];
        const kind = (p + row * 2) % 4;
        for (let m = 0; m < 6; m++) {
          const mx = x + (m + 0.5) * pw / 6, my = y + ledH / 2;
          if (kind === 0) { g.beginPath(); g.arc(mx, my, ledH * 0.28, 0, TAU); g.fill(); }
          else if (kind === 1) { g.beginPath(); g.moveTo(mx - ledH * 0.3, y + ledH * 0.15); g.lineTo(mx + ledH * 0.1, my); g.lineTo(mx - ledH * 0.3, y + ledH * 0.85); g.lineTo(mx - ledH * 0.1, my); g.closePath(); g.fill(); }
          else if (kind === 2) { star(g, mx, my, ledH * 0.36); }
          else { g.fillRect(mx - ledH * 0.35, y + ledH * 0.3, ledH * 0.7, ledH * 0.4); }
        }
      }
    }
    // LED の粒々
    g.fillStyle = 'rgba(0,0,0,0.35)';
    const st = Math.max(2, Math.round(DPR * 2));
    for (let x = 0; x < ledW; x += st) g.fillRect(x, 0, 1, ledH * 2);
    for (let y = 0; y < ledH * 2; y += st) g.fillRect(0, y, ledW, 1);
  }
  function star(g, x, y, r) {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5, rr = i & 1 ? r * 0.45 : r;
      if (i === 0) g.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); else g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    g.closePath(); g.fill();
  }
  function drawLED(g) {
    const x0 = G.ledX0, x1 = G.ledX1, y = G.ledTop + DPR * 1.5;
    const row = (phase === 'climax' || (phase === 'after' && Math.floor(now / 6) % 2 === 1)) ? 1 : 0;
    const off = ((now * ledH * 2.2) % ledW + ledW) % ledW;
    let x = x0, src = off;
    while (x < x1) {
      const wv = Math.min(x1 - x, ledW - src);
      g.drawImage(ledPat, src, row * ledH, wv, ledH, x, y, wv, ledH);
      x += wv; src = 0;
    }
    if (phase === 'climax') {
      g.globalAlpha = 0.14 + 0.08 * Math.sin(now * 4);
      g.fillStyle = '#fff'; g.fillRect(x0, y, x1 - x0, ledH);
      g.globalAlpha = 1;
    }
  }

  // ---------------------------------------------------------------- リーダー（旗を持った合図係）
  const leader = {
    aL: 0.25, aR: 0.25, tL: 0.25, tR: 0.25, busy: 0, jy: 0, jv: 0, party: 0,
    signal: function () { this.tL = 2.75; this.tR = 2.75; this.busy = 1.0; },
    point: function (nx) {
      if (nx < 0) { this.tL = 2.3; } else { this.tR = 2.3; }
      this.busy = 0.6;
    },
  };
  function updateLeader(dt) {
    const L = leader;
    if (L.party > 0) {
      L.party -= dt;
      L.tL = 2.6 + 0.4 * Math.sin(now * 9); L.tR = 2.6 + 0.4 * Math.sin(now * 9 + 2);
      if (L.jy <= 0 && L.jv <= 0) L.jv = 3.2;
    } else if (L.busy > 0) {
      L.busy -= dt;
    } else {
      L.tL = 0.28 + 0.05 * Math.sin(now * 1.3); L.tR = 0.28 + 0.05 * Math.sin(now * 1.1 + 1);
    }
    const k = Math.min(1, dt * 12);
    L.aL += (L.tL - L.aL) * k; L.aR += (L.tR - L.aR) * k;
    L.jy += L.jv * dt; L.jv -= 14 * dt;
    if (L.jy < 0) { L.jy = 0; L.jv = 0; }
  }
  function drawLeader(g) {
    const S = G.ldS, x = G.ldX, y = G.ldY - leader.jy * S * 0.18;
    // 脚
    g.fillStyle = '#1b2030';
    g.fillRect(x - S * 0.11, y - S * 0.46, S * 0.095, S * 0.46);
    g.fillRect(x + S * 0.015, y - S * 0.46, S * 0.095, S * 0.46);
    // 胴（ベスト）
    g.fillStyle = '#dfe84a';
    g.fillRect(x - S * 0.15, y - S * 0.86, S * 0.3, S * 0.44);
    g.fillStyle = '#c8ccd6'; g.fillRect(x - S * 0.15, y - S * 0.62, S * 0.3, S * 0.04);
    // 腕と旗
    arm(g, x - S * 0.13, y - S * 0.8, leader.aL, -1, '#e0262c', S, 0);
    arm(g, x + S * 0.13, y - S * 0.8, leader.aR, 1, '#f4f4f0', S, 1.7);
    // 頭（うしろ姿）
    g.fillStyle = '#2a1d16';
    disc(g, x, y - S * 0.96, S * 0.1);
    g.fillStyle = '#1d4fa8';
    g.beginPath(); g.arc(x, y - S * 0.98, S * 0.105, Math.PI, 0); g.fill();
  }
  function arm(g, sx, sy, ang, side, flagCol, S, ph) {
    const L = S * 0.4;
    const dx = side * Math.sin(ang), dy = Math.cos(ang);
    const ex = sx + dx * L, ey = sy + dy * L;
    g.strokeStyle = '#dfe84a'; g.lineCap = 'round'; g.lineWidth = S * 0.075;
    g.beginPath(); g.moveTo(sx, sy); g.lineTo(ex, ey); g.stroke();
    const tx = ex + dx * S * 0.42, ty = ey + dy * S * 0.42;
    g.strokeStyle = '#3a3a40'; g.lineWidth = Math.max(1, S * 0.025);
    g.beginPath(); g.moveTo(ex, ey); g.lineTo(tx, ty); g.stroke();
    // 旗（はためく）
    const nx = -dy * side, ny = dx * side;
    const fw = S * 0.34, fh = S * 0.26;
    const wv = Math.sin(now * 11 + ph) * S * 0.05;
    const bx = tx - dx * fh, by = ty - dy * fh;
    g.fillStyle = flagCol;
    g.beginPath();
    g.moveTo(tx, ty);
    g.quadraticCurveTo(tx + nx * fw * 0.5 + dx * wv, ty + ny * fw * 0.5 + dy * wv, tx + nx * fw, ty + ny * fw);
    g.lineTo(bx + nx * fw, by + ny * fw);
    g.quadraticCurveTo(bx + nx * fw * 0.5 + dx * wv, by + ny * fw * 0.5 + dy * wv, bx, by);
    g.closePath(); g.fill();
    g.fillStyle = '#f0c8a0'; disc(g, ex, ey, S * 0.045);
  }

  // ---------------------------------------------------------------- 演出（紙吹雪・花火・スマホのライト・タップの輪）
  const confetti = [], sparks = [], rockets = [], rings = [], waves = [];
  let phonesOn = false;
  const CONF_COLS = ['#ff4d4d', '#ffd23a', '#3aa0ff', '#5ee07a', '#ff8fd0', '#ffffff', '#b07cff', '#ff9a3a'];
  function cannon(side) {
    const x = G.cx + side * G.sw * 0.36, y = G.yF + G.sh * 0.03;
    for (let k = 0; k < 110; k++) {
      const a = -Math.PI / 2 - side * (0.15 + rand() * 0.35) + (rand() - 0.5) * 0.3;
      const sp = G.sh * (1.2 + rand() * 1.1);
      confetti.push({
        x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        c: CONF_COLS[(rand() * CONF_COLS.length) | 0], ph: rand() * TAU, pv: 4 + rand() * 8,
        w: DPR * (3 + rand() * 3), h: DPR * (4 + rand() * 4), life: 6 + rand() * 3,
      });
    }
  }
  function puff(x, y) {
    if (confetti.length > 600) return;
    for (let k = 0; k < 24; k++) {
      const a = rand() * TAU, sp = G.sh * (0.2 + rand() * 0.5);
      confetti.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - G.sh * 0.3, c: CONF_COLS[(rand() * CONF_COLS.length) | 0], ph: rand() * TAU, pv: 5 + rand() * 6, w: DPR * 3, h: DPR * 5, life: 2.5 });
    }
  }
  const FW_COLS = [['#ffd060', '#fff2b0'], ['#ff6080', '#ffc0d0'], ['#60c0ff', '#d0f0ff'], ['#80ff90', '#e0ffe0'], ['#c080ff', '#f0d8ff'], ['#ffffff', '#ffe8a0']];
  let lastFwSnd = -99;
  function launchFirework(x) {
    if (rockets.length > 5 || sparks.length > 520) return; // 連打しても重くならないように
    rockets.push({ x: x + (rand() - 0.5) * G.sh * 0.1, y: G.skyBot + G.sh * 0.05, ty: G.skyBot * (G.portrait ? 0.35 + rand() * 0.35 : 0.3 + rand() * 0.35), vy: -G.sh * 1.4, c: FW_COLS[(rand() * FW_COLS.length) | 0] });
    if (now - lastFwSnd > 0.3) { lastFwSnd = now; AU.firework(clamp((x - G.cx) / (G.sw / 2), -1, 1) * 0.7, 0); }
  }
  function burst(x, y, c) {
    const n = 70;
    const R = Math.min(G.skyBot * 0.55, G.sh * 0.32);
    for (let k = 0; k < n; k++) {
      const a = k / n * TAU + rand() * 0.05, sp = R * (0.85 + rand() * 0.3) * 1.6;
      sparks.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1.3 + rand() * 0.5, age: 0, c: rand() < 0.3 ? c[1] : c[0] });
    }
  }
  let glowSpr = null;
  function buildSprites() {
    const s = Math.round(G.sh * 0.06) + 2;
    glowSpr = document.createElement('canvas');
    glowSpr.width = glowSpr.height = s;
    const g = glowSpr.getContext('2d');
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.15, 'rgba(240,248,255,0.9)'); gr.addColorStop(0.4, 'rgba(200,220,255,0.25)'); gr.addColorStop(1, 'rgba(200,220,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  }

  function updateFx(dt) {
    const gy = G.sh * 1.6;
    for (let k = confetti.length - 1; k >= 0; k--) {
      const p = confetti[k];
      p.life -= dt;
      if (p.life <= 0 || p.y > DH + 20) { confetti[k] = confetti[confetti.length - 1]; confetti.pop(); continue; }
      p.vx *= Math.exp(-dt * 1.6); p.vy += gy * dt; p.vy *= Math.exp(-dt * 2.2);
      const term = G.sh * 0.12;
      if (p.vy > term) p.vy = term;
      p.ph += p.pv * dt;
      p.x += (p.vx + Math.sin(p.ph * 0.7) * G.sh * 0.05) * dt; p.y += p.vy * dt;
    }
    for (let k = rockets.length - 1; k >= 0; k--) {
      const r = rockets[k];
      r.y += r.vy * dt;
      if (r.y <= r.ty) { burst(r.x, r.y, r.c); rockets.splice(k, 1); }
    }
    for (let k = sparks.length - 1; k >= 0; k--) {
      const s = sparks[k];
      s.age += dt;
      if (s.age > s.life) { sparks[k] = sparks[sparks.length - 1]; sparks.pop(); continue; }
      s.vx *= Math.exp(-dt * 2.4); s.vy *= Math.exp(-dt * 2.4); s.vy += G.sh * 0.25 * dt;
      s.x += s.vx * dt; s.y += s.vy * dt;
    }
    for (let k = rings.length - 1; k >= 0; k--) if (now - rings[k].t > 0.8) rings.splice(k, 1);
    if (rings.length > 30) rings.splice(0, rings.length - 30);
    if (ripples.length > 200) ripples.splice(0, ripples.length - 200);
    for (let k = waves.length - 1; k >= 0; k--) if (now - waves[k].t > 1.2) waves.splice(k, 1);
  }

  // fx は「前のフレームで描いた所」だけを消す（全画面を毎回消して描き直すと合成が重くなるため）
  let dirtyPrev = [], dirtyCur = [];
  function mark(x, y, w, h) { dirtyCur.push(x, y, w, h); }
  function markBox(arr, pad) {
    if (!arr.length) return;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let k = 0; k < arr.length; k++) { const p = arr[k]; if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; }
    mark(x0 - pad, y0 - pad, x1 - x0 + pad * 2, y1 - y0 + pad * 2);
  }
  function drawStrip() {
    stx.setTransform(1, 0, 0, 1, 0, 0);
    stx.clearRect(0, 0, stC.width, stC.height);
    stx.setTransform(1, 0, 0, 1, -stOX, -stOY);
    drawLED(stx);
    drawLeader(stx);
  }
  function drawFx() {
    const g = fxx;
    for (let k = 0; k < dirtyPrev.length; k += 4) g.clearRect(dirtyPrev[k] - 2, dirtyPrev[k + 1] - 2, dirtyPrev[k + 2] + 4, dirtyPrev[k + 3] + 4);
    const tmp = dirtyPrev; dirtyPrev = dirtyCur; dirtyCur = tmp; dirtyCur.length = 0;
    // 花火（空だけ）
    if (rockets.length || sparks.length) {
      g.save();
      g.beginPath(); g.rect(0, 0, DW, G.skyBot); g.clip();
      g.globalCompositeOperation = 'lighter';
      for (const r of rockets) {
        g.fillStyle = 'rgba(255,220,160,0.9)'; g.fillRect(r.x - DPR, r.y, DPR * 2, DPR * 6);
        g.fillStyle = 'rgba(255,180,100,0.35)'; g.fillRect(r.x - DPR * 0.5, r.y + DPR * 6, DPR, DPR * 14);
      }
      for (const s of sparks) {
        const a = 1 - s.age / s.life;
        g.globalAlpha = a * (0.7 + 0.3 * Math.sin(s.age * 40 + s.x));
        g.fillStyle = s.c;
        const z = DPR * (1.2 + a * 1.6);
        g.fillRect(s.x - z / 2, s.y - z / 2, z, z);
        g.fillRect(s.x - s.vx * 0.03 - z / 4, s.y - s.vy * 0.03 - z / 4, z / 2, z / 2);
      }
      g.restore();
      markBox(rockets, DPR * 22); markBox(sparks, DPR * 8);
      // 空が少し明るくなる
      if (sparks.length > 20) {
        g.globalAlpha = Math.min(0.12, sparks.length / 1500);
        g.fillStyle = '#ffe8c0'; g.fillRect(0, 0, DW, G.skyBot);
        g.globalAlpha = 1;
        mark(0, 0, DW, G.skyBot);
      }
    }
    // スマホのライト・フラッシュ
    if (phonesOn && glowSpr) {
      const sp = G.phoneSpots, s = glowSpr.width;
      g.globalCompositeOperation = 'lighter';
      for (let k = 0; k < sp.length; k++) {
        const p = sp[k];
        const tw = 0.55 + 0.45 * Math.sin(now * (1.3 + (k % 5) * 0.3) + k);
        g.globalAlpha = tw * 0.8;
        const z = s * clamp(p[2] / (G.sh * 0.02), 0.5, 1.4) * 0.6;
        g.drawImage(glowSpr, p[0] - z / 2, p[1] - z / 2, z, z);
      }
      // ときどきフラッシュ
      if (rand() < 0.2 && sp.length) {
        const p = sp[(rand() * sp.length) | 0];
        g.globalAlpha = 1;
        g.drawImage(glowSpr, p[0] - s, p[1] - s, s * 2, s * 2);
      }
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
      for (let k = 0; k < G.phoneBoxes.length; k++) { const b = G.phoneBoxes[k]; mark(b[0] - s, b[1] - s, b[2] - b[0] + s * 2, b[3] - b[1] + s * 2); }
      drawPhonesFG(g);
    }
    // 紙吹雪
    for (let k = 0; k < confetti.length; k++) {
      const p = confetti[k];
      const ww = Math.max(1, p.w * Math.abs(Math.cos(p.ph)));
      g.globalAlpha = Math.min(1, p.life);
      g.fillStyle = p.c;
      g.fillRect(p.x - ww / 2, p.y - p.h / 2, ww, p.h);
    }
    g.globalAlpha = 1;
    markBox(confetti, DPR * 10);
    // カードが広がる波紋
    for (const w of waves) {
      const t = (now - w.t) / 1.2;
      g.globalAlpha = (1 - t) * 0.35;
      g.strokeStyle = '#ffffff'; g.lineWidth = DPR * 2;
      g.beginPath(); g.ellipse(w.x, w.y, w.r * t * 1.1 + 1, w.r * t * 0.8 + 1, 0, 0, TAU); g.stroke();
      mark(w.x - w.r * t * 1.1 - DPR * 3, w.y - w.r * t * 0.8 - DPR * 3, w.r * t * 2.2 + DPR * 6, w.r * t * 1.6 + DPR * 6);
    }
    // タップした所の輪
    for (const r of rings) {
      const t = (now - r.t) / 0.8;
      g.globalAlpha = (1 - t) * 0.9;
      g.strokeStyle = '#ffffff'; g.lineWidth = DPR * 3 * (1 - t) + DPR;
      g.beginPath(); g.arc(r.x, r.y, DPR * (14 + t * 46), 0, TAU); g.stroke();
      mark(r.x - DPR * 64, r.y - DPR * 64, DPR * 128, DPR * 128);
    }
    g.globalAlpha = 1;
    drawHint(g);
    const t2 = dirtyPrev; dirtyPrev = dirtyCur; dirtyCur = t2; dirtyCur.length = 0;
  }

  function drawPhonesFG(g) {
    const hs = G.fgHeads;
    for (let k = 0; k < hs.length; k++) {
      if (k % 3 === 1) continue;
      const h = hs[k];
      const up = Math.sin(now * 0.5 + k * 1.7) > -0.2;
      if (!up) continue;
      const r = h[2];
      const pw = r * 1.25, ph = r * 0.72;
      const px = h[0] + r * 0.15 + Math.sin(now * 0.9 + k) * r * 0.05, py = h[1] - r * 1.75;
      // 両腕
      g.strokeStyle = '#0a0d15'; g.lineCap = 'round'; g.lineWidth = r * 0.3;
      g.beginPath();
      g.moveTo(h[0] - r * 0.95, h[1] + r * 1.3); g.lineTo(px - pw * 0.45, py + ph * 0.25);
      g.moveTo(h[0] + r * 0.95, h[1] + r * 1.3); g.lineTo(px + pw * 0.45, py + ph * 0.25);
      g.stroke();
      // 画面の光
      g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.35;
      g.drawImage(glowSpr, px - pw * 1.1, py - pw * 1.1, pw * 2.2, pw * 2.2);
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
      g.fillStyle = '#05070b'; g.fillRect(px - pw / 2, py - ph / 2, pw, ph);
      // 画面にはスタンドの絵が映っている
      const iw = pw * 0.9, ih = ph * 0.8;
      g.drawImage(crC, px - iw / 2, py - ih / 2, iw, ih);
      mark(px - pw * 1.1, py - pw * 1.1, pw * 2.2, h[1] + r * 1.5 - (py - pw * 1.1));
      g.globalAlpha = 0.2; g.fillStyle = '#ffffff'; g.fillRect(px - iw / 2, py - ih / 2, iw, ih); g.globalAlpha = 1;
    }
  }

  // はじめの「ここをタップ」ヒント（文字なし: 光る輪と手）
  let handSpr = null;
  function buildHand() {
    const s = Math.round(G.sh * 0.2);
    handSpr = document.createElement('canvas');
    handSpr.width = s; handSpr.height = s;
    const g = handSpr.getContext('2d');
    g.translate(s * 0.5, s * 0.5);
    g.rotate(-0.35);
    g.fillStyle = '#ffffff'; g.strokeStyle = '#3a4060'; g.lineWidth = s * 0.03; g.lineJoin = 'round';
    g.beginPath();
    // 人さし指
    g.moveTo(-s * 0.06, s * 0.05);
    g.lineTo(-s * 0.06, -s * 0.36);
    g.arc(0, -s * 0.36, s * 0.06, Math.PI, 0);
    g.lineTo(s * 0.06, -s * 0.04);
    // ほかの指のこぶ
    g.arc(s * 0.11, -s * 0.03, s * 0.05, Math.PI, 0);
    g.arc(s * 0.2, 0, s * 0.045, Math.PI, 0);
    g.lineTo(s * 0.245, s * 0.18);
    g.quadraticCurveTo(s * 0.24, s * 0.34, s * 0.06, s * 0.36);
    g.lineTo(-s * 0.04, s * 0.36);
    g.quadraticCurveTo(-s * 0.16, s * 0.3, -s * 0.22, s * 0.12);
    g.quadraticCurveTo(-s * 0.25, s * 0.02, -s * 0.15, s * 0.03);
    g.closePath();
    g.fill(); g.stroke();
  }
  function drawHint(g) {
    let show = false, x = G.cx, y = G.yT + G.sh * 0.55;
    if (phase === 'idle' && now - lastTapT > 1.6) show = true;
    if (phase === 'raise' && !sweepStarted && now - lastTapT > 3.2 && now - signalT > 2.5) {
      show = true;
      // まだあがっていない所を指す
      for (let n = 0; n < 6; n++) {
        const c = cells[(Math.floor(now * 0.3) * 977 + n * 131) % N];
        if (c.st === DOWN) { x = c.x + crOX; y = c.y + crOY; break; }
      }
    }
    if (!show || !handSpr) return;
    const t = now * 1.6;
    const k = (t % 1);
    g.strokeStyle = '#ffffff';
    for (let m = 0; m < 2; m++) {
      const kk = (k + m * 0.5) % 1;
      g.globalAlpha = (1 - kk) * 0.8;
      g.lineWidth = DPR * 3;
      g.beginPath(); g.arc(x, y, G.sh * (0.03 + kk * 0.11), 0, TAU); g.stroke();
    }
    const press = Math.max(0, Math.sin(t * TAU)) * G.sh * 0.015;
    g.globalAlpha = 0.95;
    const s = handSpr.width;
    g.drawImage(handSpr, x - s * 0.42, y - s * 0.08 + press, s, s);
    g.globalAlpha = 1;
    const R = Math.max(G.sh * 0.15, s);
    mark(x - R, y - R, R * 2, R * 2 + s);
  }

  // ---------------------------------------------------------------- 状態の復元（回転・リサイズ時）
  function restoreState() {
    pending.length = 0; active.length = 0; numUp = 0;
    computeTarget(now);
    const t0 = PICS[0].fn;
    for (let i = 0; i < N; i++) {
      const c = cells[i];
      c.lapCol = t0(c.nx, c.ny, 0, G.A);
      let up = false;
      if (phase === 'climax' || phase === 'after' || (phase === 'raise' && sweepStarted)) up = true;
      else if (phase === 'raise') {
        for (const r of ripples) { const dx = c.nx - r.x, dy = c.ny - r.y; if (dx * dx + dy * dy < r.r * r.r) { up = true; break; } }
      }
      if (up) { c.st = UP; c.col = target[i]; numUp++; } else c.st = DOWN;
    }
  }

  // 空気感（照明の光の筋・周辺減光）— 背景に一度だけ描く。観客席の部分は各マスの明るさに焼き込む（lightAt）
  function beamSpec() {
    const roofW = G.sw * 1.02;
    return { roofW: roofW, nL: 12, yb: G.yB + G.sh * 0.1, ly: G.fasciaBot, spread: G.sh * 0.16 };
  }
  function drawAtmo() {
    const g = bgx, B = beamSpec();
    for (let k = 0; k < B.nL; k++) {
      const lx = G.cx - B.roofW / 2 + B.roofW * (k + 0.5) / B.nL;
      const gr = g.createLinearGradient(0, B.ly, 0, B.yb);
      gr.addColorStop(0, 'rgba(255,246,222,0.10)'); gr.addColorStop(0.5, 'rgba(255,246,222,0.035)'); gr.addColorStop(1, 'rgba(255,246,222,0)');
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(lx - G.sh * 0.02, B.ly); g.lineTo(lx + G.sh * 0.02, B.ly);
      g.lineTo(lx + B.spread + (lx - G.cx) * 0.12, B.yb); g.lineTo(lx - B.spread + (lx - G.cx) * 0.12, B.yb);
      g.closePath(); g.fill();
    }
    const vg = g.createRadialGradient(G.cx, G.yT + G.sh * 0.5, Math.min(DW, DH) * 0.35, G.cx, G.yT + G.sh * 0.5, Math.max(DW, DH) * 0.85);
    vg.addColorStop(0, 'rgba(0,0,12,0)'); vg.addColorStop(1, 'rgba(0,0,12,0.38)');
    g.fillStyle = vg; g.fillRect(0, 0, DW, DH);
  }
  // 画面上の点 (x,y) での「光の筋」と「周辺減光」による明るさの変化（シェード段数）
  function lightAt(x, y) {
    const B = beamSpec();
    const fy = clamp((y - B.ly) / (B.yb - B.ly), 0, 1);
    const a = fy < 0.5 ? lerp(0.10, 0.035, fy / 0.5) : lerp(0.035, 0, (fy - 0.5) / 0.5);
    let beam = 0;
    for (let k = 0; k < B.nL; k++) {
      const lx = G.cx - B.roofW / 2 + B.roofW * (k + 0.5) / B.nL;
      const bx = lx + (lx - G.cx) * 0.12 * fy;
      const hw = lerp(G.sh * 0.02, B.spread, fy);
      const d = Math.abs(x - bx);
      if (d < hw) beam += a * smooth(hw, hw * 0.75, d);
    }
    const r0 = Math.min(DW, DH) * 0.35, r1 = Math.max(DW, DH) * 0.85;
    const dd = Math.sqrt((x - G.cx) * (x - G.cx) + (y - G.yT - G.sh * 0.5) * (y - G.yT - G.sh * 0.5));
    const vig = 0.38 * clamp((dd - r0) / (r1 - r0), 0, 1);
    return beam * 30 - vig * 25;
  }

  function rebuild() {
    buildLayout();
    makeCells();
    restoreState();
    drawBackground();
    drawAtmo();
    drawForeground(bgx);
    dirtyPrev.length = 0; dirtyCur.length = 0;
    buildLED();
    buildSprites();
    buildHand();
    drawAllCells();
  }

  // ---------------------------------------------------------------- ループ
  let lastTS = -1;
  const stat = { n: 0, sum: 0, max: 0, frames: 0, worst: 0, hist: [] };
  function frame(ts) {
    requestAnimationFrame(frame);
    if (lastTS < 0) lastTS = ts;
    let dt = (ts - lastTS) / 1000;
    lastTS = ts;
    if (dt > 0.1) dt = 0.1;
    if (dt <= 0) return;
    dt *= SPEED;
    now += dt;
    const t0 = performance.now();
    startsThisFrame = 0;
    update(dt);
    processPending();
    processActive();
    ambient(dt);
    updateLeader(dt);
    updateFx(dt);
    drawStrip();
    drawFx();
    AU.cards(startsThisFrame);
    AU.update(dt);
    const el = performance.now() - t0;
    stat.n++; stat.sum += el; if (el > stat.max) stat.max = el;
    if (el > 8 && stat.hist.length < 40) stat.hist.push([+now.toFixed(2), +el.toFixed(1), phase, active.length, pending.length]);
    stat.frames++;
    if (DEBUG) {
      fxx.fillStyle = 'rgba(0,0,0,0.6)'; fxx.fillRect(0, 0, 360 * DPR, 40 * DPR); dirtyPrev.push(0, 0, 360 * DPR, 40 * DPR);
      fxx.fillStyle = '#0f0'; fxx.font = (14 * DPR) + 'px monospace';
      fxx.fillText(phase + ' ' + now.toFixed(1) + 's up ' + numUp + '/' + N + ' ' + el.toFixed(2) + 'ms act ' + active.length, 6, 26 * DPR / 2);
    }
  }

  let rsTimer = 0;
  window.addEventListener('resize', function () {
    clearTimeout(rsTimer);
    rsTimer = setTimeout(rebuild, 180);
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) AU.suspend(); else { AU.resume(); lastTS = -1; }
  });

  rebuild();
  requestAnimationFrame(frame);

  // テスト用（ヘッドレス確認）
  window.__f82 = {
    get phase() { return phase; }, get now() { return now; }, get numUp() { return numUp; }, get N() { return N; },
    get pic() { return pic; }, get grid() { return { rows: ROWS, cols: COLS, dpr: DPR, w: DW, h: DH }; },
    stat: stat,
    resetStat: function () { stat.n = 0; stat.sum = 0; stat.max = 0; },
    bench: function () {
      const out = [], keep = pic;
      for (let k = 0; k < PICS.length; k++) { pic = k; const t0 = performance.now(); for (let m = 0; m < 10; m++) computeTarget(now + m * 0.25); out.push(((performance.now() - t0) / 10).toFixed(2)); }
      pic = keep; computeTarget(now);
      return out;
    },
    tapNorm: function (nx, ny) { const s = normToScreen(nx, ny); onTap(s.x / DPR, s.y / DPR); },
  };
})();
