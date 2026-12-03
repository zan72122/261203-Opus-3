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
  const BACKC = CARD.length; // カードのうら（うすい灰色）
  CARD.push(shadeTable([172, 184, 206]));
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
  // DOWN=ひざにカード / RAISE=あげている途中 / UP=あげている / FLIP=めくり中 / LOWER=おろし中
  // FALL=たおれている途中 / FALLEN=たおれた（ひざにカード） / GONE=カードが飛んでいった / TILT=ゆらゆら傾き中
  const DOWN = 0, RAISE = 1, UP = 2, FLIP = 3, LOWER = 4, FALL = 5, FALLEN = 6, GONE = 7, TILT = 8;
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
          pend: -1, pcol: -1, inP: false, ret: false, retCol: -1, retD: 0.1, wob: 0,
          pose: 0, ola: false,
          hold: false, tdir: 1, tamp: 0, willFall: false, aStep: -1, leanT: -99, gripT: -99,
          fallAt: 0, strokeT: -99, capOff: -1, flying: false,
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

  let flipped = false; // さかさま（リーダー長押しのイタズラ）
  function computeTarget(t) {
    const fn = PICS[pic].fn, A = G.A, f = flipped ? -1 : 1;
    for (let i = 0; i < N; i++) target[i] = fn(cells[i].nx * f, cells[i].ny * f, t, A);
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

  // たおれたカード: 人が見えて、カードはひざの上でななめ
  function drawFallen(c) {
    drawPerson(c, false, false);
    const x = c.x, y = c.y, w = c.w, h = c.h;
    const s = clamp(c.sh - 3, 0, NS - 1);
    crx.fillStyle = CARD[c.col][s];
    const cw = Math.max(2, Math.round(w * 0.7)), chh = Math.max(1, Math.round(h * 0.11));
    const sk = c.tdir > 0 ? 1 : -1, off = Math.max(1, Math.round(w * 0.06));
    const x0 = Math.round(x + (w - cw) / 2);
    crx.fillRect(x0 + (sk > 0 ? off : 0), Math.round(y + h * 0.74), cw - off, chh);
    crx.fillRect(x0 + (sk > 0 ? 0 : off), Math.round(y + h * 0.74) + chh, cw - off, chh);
  }
  // たおれていく途中（5段階だけ描く: 大勢が一度に倒れても軽い）
  function drawFall(c, p) {
    const step = Math.min(4, (p * 5) | 0);
    if (step === c.aStep) return;
    c.aStep = step;
    drawPerson(c, step < 2, false, true);
    const k = step / 4;
    const ih = c.h - 2 * c.my, iw = c.w - 2 * c.mx;
    const ch = Math.max(1, Math.round(ih * (1 - k * 0.82)));
    const cy = Math.round(c.y + c.my + (ih - ch) + k * c.h * 0.1);
    const sk = Math.round(c.tdir * k * c.w * 0.14);
    crx.fillStyle = CARD[c.col][clamp(c.sh - 1 - step * 2, 0, NS - 1)];
    crx.fillRect(c.x + c.mx + Math.max(0, sk), cy, iw - Math.abs(sk), Math.max(1, Math.min(ch, c.y + c.h - cy)));
  }
  // 風でゆらゆら傾く（ばねのように戻る）。カードはマスの中だけで描く
  function drawTilt(c, t) {
    const f = Math.exp(-2.6 * t) * Math.cos(8 * t);
    const iw = c.w - 2 * c.mx, ih = c.h - 2 * c.my;
    const maxOff = Math.round(iw * 0.45);
    const off = clamp(Math.round(c.tdir * c.tamp * maxOff * (c.willFall ? Math.min(1, t * 4) : f)), -maxOff, maxOff);
    if (off === c.aStep) return;
    c.aStep = off;
    const g = crx, x = c.x, y = c.y, w = c.w, h = c.h;
    g.fillStyle = GAP[c.sh];
    g.fillRect(x, y, w, h);
    const ao = Math.abs(off);
    if (ao > iw * 0.2) { // うしろの顔がのぞく
      g.fillStyle = SKINS[c.skin][Math.max(0, c.sh - 4)];
      const fr = Math.max(1, Math.round(w * 0.16));
      g.fillRect(x + (w >> 1) + c.hdx - fr - (off > 0 ? fr : -fr), y + Math.round(h * 0.38) - fr, fr * 2, fr * 2);
    }
    const sw = iw - ao, x0 = x + c.mx, n = 3, sh = Math.max(1, Math.round(ih / n));
    g.fillStyle = CARD[c.col][clamp(c.sh + c.wob - Math.round(ao / Math.max(1, maxOff) * 4), 0, NS - 1)];
    for (let k = 0; k < n; k++) {
      const fk = (n - k) / n; // 上ほど大きくずれる
      const so = Math.round(off * fk);
      const sx = off >= 0 ? x0 + so : x0 + ao + so;
      const sy = y + c.my + k * sh;
      g.fillRect(sx, sy, sw, k === n - 1 ? (y + c.my + ih - sy) : sh);
    }
  }

  function drawCell(c) {
    if (c.st === DOWN) drawPerson(c, c.ola || c.pose === 3, !c.ola && c.pose !== 3);
    else if (c.st === UP) drawUp(c, c.col, clamp(c.sh + c.wob, 0, NS - 1));
    else if (c.st === FALLEN) drawFallen(c);
    else if (c.st === GONE) drawPerson(c, true, false);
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
  // たおれはじめ（UP / TILT から）。TILT のときは active に入ったまま状態だけ変える
  function startFall(c, dir, inActive) {
    c.st = FALL; c.t0 = now; c.dur = 0.38 + rand() * 0.16; c.aStep = -1; c.hold = false;
    if (dir) c.tdir = dir;
    c.fallAt = now;
    if (!inActive) active.push(c);
    startsThisFrame++;
  }
  function startTilt(c, dir, amp, willFall) {
    c.st = TILT; c.t0 = now; c.tdir = dir; c.tamp = clamp(amp, 0.25, 1); c.willFall = willFall; c.aStep = 9999; c.leanT = now;
    active.push(c); startsThisFrame++;
  }

  function processPending() {
    let w = 0;
    for (let k = 0; k < pending.length; k++) {
      const c = pending[k];
      const busy = c.st === RAISE || c.st === FLIP || c.st === LOWER || c.st === FALL || c.st === TILT;
      if (c.pend > now || busy || (frozen && (c.st === DOWN || c.st === FALLEN || c.st === GONE) && c.pcol !== -2)) { pending[w++] = c; continue; }
      if (c.pcol === -2) { // カードをおろす
        c.inP = false; c.pend = -1; c.hold = false;
        if (c.st === UP) startLower(c);
        else if (c.st === FALLEN || c.st === GONE) { c.st = DOWN; c.pose = 0; drawCell(c); }
        continue;
      }
      const col = c.pcol >= 0 ? c.pcol : target[c.i];
      c.inP = false; c.pend = -1;
      if (c.pcol < 0) c.hold = false;
      if (c.st === DOWN || c.st === FALLEN || c.st === GONE) startRaise(c, col);
      else if (c.st === UP && col !== c.col) startFlip(c, col, c.pcol >= 0 ? 0.24 : 0.32);
      else if (c.ret) { c.ret = false; }
    }
    pending.length = w;
  }

  function processActive(dt) {
    let w = 0;
    for (let k = 0; k < active.length; k++) {
      const c = active[k];
      if (c.st === TILT) {
        const t = now - c.t0;
        if (c.willFall && t > 0.3) { startFall(c, c.tdir, true); active[w++] = c; onFallStart(c); continue; }
        if (t > 1.25) { c.st = UP; drawUp(c, c.col, clamp(c.sh + c.wob, 0, NS - 1)); continue; }
        drawTilt(c, t);
        active[w++] = c; continue;
      }
      if (frozen && c.st === RAISE) c.t0 += dt; // ストップ中はあげる途中で止まる
      const p = (now - c.t0) / c.dur;
      if (p >= 1) {
        if (c.st === LOWER) { c.st = DOWN; c.pose = 0; c.ola = false; drawCell(c); continue; }
        if (c.st === FALL) { c.st = FALLEN; c.aStep = -1; drawFallen(c); onFallen(c); continue; }
        c.st = UP; c.col = c.to;
        drawUp(c, c.col, clamp(c.sh + c.wob, 0, NS - 1));
        if (c.ret) { c.ret = false; schedule(c, now + c.retD + rand() * 0.06, c.retCol); }
      } else {
        if (c.st === RAISE) drawRaise(c, p, false);
        else if (c.st === LOWER) drawRaise(c, 1 - p, true);
        else if (c.st === FALL) drawFall(c, p);
        else drawFlip(c, p);
        active[w++] = c;
      }
    }
    active.length = w;
  }

  // 絵のアニメーション（ウインク・波・炎など）— 0.25秒ごとに「合図」で一斉に差し替え
  function animTick() {
    const fn = PICS[pic].fn, A = G.A, f = flipped ? -1 : 1;
    for (let i = 0; i < N; i++) {
      const c = cells[i];
      const v = fn(c.nx * f, c.ny * f, now, A);
      target[i] = v;
      if (c.st === UP && !c.inP && !c.ret && !c.hold && c.col !== v) startFlip(c, v, 0.17);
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

  function rippleRaise(nx, ny, R, gold) {
    R = R || 0.4;
    ripples.push({ x: nx, y: ny, r: R });
    for (let i = 0; i < N; i++) {
      const c = cells[i];
      if (c.inP || (c.st !== DOWN && c.st !== FALLEN && c.st !== GONE)) continue;
      const dx = c.nx - nx, dy = c.ny - ny;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < R * (0.8 + 0.4 * c.rnd)) schedule(c, now + d / (gold ? 1.9 : 1.4) + c.lag * (gold ? 0.12 : 0.6), -1);
    }
    const s = normToScreen(nx, ny);
    waves.push({ x: s.x, y: s.y, t: now, r: R * G.sh, gold: !!gold });
  }

  // viaLeader: リーダーに先に合図してもらった（正しい順番）→ そろってあがる
  function startSignal(tap, viaLeader, R) {
    phase = 'raise'; phaseT = 0; signalT = now;
    orderly = !!viaLeader; perfectN = 0; beatT0 = now + 0.9; beatN = -1;
    computeTarget(now);
    AU.whistle(false); AU.drum(0.35);
    AU.setCrowd(0.42); AU.cheer(0.35);
    leader.signal();
    if (viaLeader) gripUntil = now + 6;
    const p = tap || { x: 0, y: 0.05 };
    sweepOrigin = p;
    later(0.45, function () { if (phase === 'raise') rippleRaise(p.x, p.y, R || 0.42, viaLeader); });
  }

  function startSweep() {
    sweepStarted = true;
    const o = sweepOrigin;
    for (let i = 0; i < N; i++) {
      const c = cells[i];
      if (c.st !== DOWN || c.inP) continue;
      const dx = c.nx - o.x, dy = c.ny - o.y;
      schedule(c, now + 0.25 + Math.sqrt(dx * dx + dy * dy) / (orderly ? 1.5 : 1.05) + c.lag * (orderly ? 0.3 : 1), -1);
    }
    leader.signal();
    AU.whistle(false); AU.cheer(0.45);
  }

  // 完成！ — 穴の数・合図の順番・拍に合わせたタップで「大成功／ふつう／いまいち」
  let grade = 'ok', climaxLen = 6.5;
  function startClimax() {
    phase = 'climax'; phaseT = 0;
    recount();
    const frac = cnt.holes / N;
    grade = frac > 0.03 ? 'meh' : (frac <= 0.006 && (orderly || perfectN >= 2)) ? 'gold' : 'ok';
    if (grade === 'meh') {
      climaxLen = 4.5; needFix = true;
      AU.boing(); AU.applause(2.5, 22); AU.cheer(0.3); AU.setCrowd(0.4);
      later(0.9, function () { launchFirework(G.cx + (rand() - 0.5) * G.sw * 0.6); });
      leader.shrug = 2.4;
      record('meh');
      return;
    }
    climaxLen = grade === 'gold' ? 7.5 : 6.5;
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
    if (grade === 'gold') {
      goldCount++;
      AU.chime(3);
      sparkleStand(3.5);
      for (let k = 0; k < 5; k++) later(4.8 + k * 0.45, function () { launchFirework(G.cx + (rand() - 0.5) * G.sw * 0.9); });
      later(5.0, function () { cannon(-1); cannon(1); AU.cannon(0); AU.woo(1.8, 0.03); });
      leader.party = 8;
      record('gold');
    } else record('ok');
  }

  // 次の絵: まだ出ていない絵の中から、タップした場所（左〜右）で選ぶ。ハートはいつも最後
  let shown = 1;
  function allShown() { return shown === (1 << PICS.length) - 1; }
  function pickNext(tap) {
    const cand = [];
    for (let k = 1; k < PICS.length - 1; k++) if (!(shown & (1 << k))) cand.push(k);
    if (!cand.length) return PICS.length - 1;
    if (tap) return cand[clamp(Math.floor((tap.x + G.A / 2) / G.A * cand.length), 0, cand.length - 1)];
    return cand[0];
  }
  function nextPicture(pattern, tap) {
    pic = pickNext(tap);
    shown |= 1 << pic;
    transition(pattern, tap);
  }
  // 絵の切りかえ。リーダーの合図のあと（しっかり持っている間）なら、ぴったりそろう
  function transition(pattern, tap) {
    lastTransT = now;
    computeTarget(now);
    const A = G.A;
    const gold = now < gripUntil;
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
      d += c.lag * (gold ? 0.1 : 0.8);
      if (d > maxD) maxD = d;
      c.hold = false;
      if (shine && c.st === UP) {
        c.ret = true; c.retCol = -1; c.retD = 0.1;
        schedule(c, now + 0.12 + d, 0);
      } else {
        schedule(c, now + 0.12 + d, -1);
      }
    }
    transEndT = now + maxD + (shine ? 0.9 : 0.5);
    transGold = gold;
    nextAutoT = now + 9.5;
    AU.drum(0.28);
    AU.cheer(gold ? 0.4 : 0.2);
    leader.signal();
    if (tap) { const s = normToScreen(tap.x, tap.y); waves.push({ x: s.x, y: s.y, t: now, r: G.sh * 0.6, gold: gold }); }
  }

  // ひとまわりしたら、みんなでカードをおろして拍手 → また最初から
  function startLowerAll(tap) {
    phase = 'lower'; phaseT = 0;
    const A = G.A;
    for (let i = 0; i < N; i++) {
      const c = cells[i];
      c.ret = false; c.hold = false;
      let d;
      if (tap) { const dx = c.nx - tap.x, dy = c.ny - tap.y; d = Math.sqrt(dx * dx + dy * dy) / 1.3; }
      else d = (A / 2 - c.nx) / A * 2.0;
      schedule(c, now + 0.2 + d + c.lag, -2);
    }
    AU.cheer(0.9); AU.applause(5, 50); AU.drum(0.3); AU.woo(2.0, 0.028);
    leader.party = 2.5;
    phonesOn = false;
  }
  // 最後の絵のあと: 大成功がたくさんなら「おおはなび」、そうでなければふつうのおわり
  function endRound(tap) {
    if (goldCount >= 3) startFinale();
    else { startLowerAll(tap); record('end'); }
  }
  function startFinale() {
    phase = 'finale'; phaseT = 0;
    AU.fanfare(); AU.cheer(1.2); AU.applause(7, 55); AU.woo(2.6, 0.035); AU.chime(3);
    cannon(-1); cannon(1); AU.cannon(0);
    for (let k = 0; k < 11; k++) later(0.8 + k * 0.5, function () { launchFirework(G.cx + (rand() - 0.5) * G.sw * 0.95); });
    const room = Math.max(0, FLY_MAX + 120 - flyers.length);
    const pT = Math.min(1, room / N);
    for (let i = 0; i < N; i++) {
      const c = cells[i];
      const d = Math.sqrt(c.nx * c.nx + c.ny * c.ny) * 0.9 + rand() * 0.25;
      ev(now + 0.7 + d, c, 'toss', pT);
    }
    leader.party = 8; phonesOn = true;
    record('finale');
  }
  // カードふぶき（強い風でほとんどのカードが飛んだ）
  function startSnow() {
    phase = 'snow'; phaseT = 0;
    for (let k = 0; k < flyers.length; k++) { const f = flyers[k]; if (f.mode === 0) { f.mode = 2; f.fly = f.age + 9; } }
    for (let k = 0; k < 200; k++) {
      spawnCard(null, (rand() * 12) | 0, (rand() - 0.5) * G.sh * 0.3, G.sh * (0.02 + rand() * 0.08), 2, rand() * DW, -rand() * DH * 0.5);
    }
    AU.laugh(0.7); AU.applause(5, 40); AU.woo(2, 0.02);
    leader.party = 5; phonesOn = false;
    record('snow');
  }
  // みんな少しずつ座ってひざにカードをもどす（一度に全員を描き直さないので重くならない）
  function sitAll() {
    phase = 'lower'; phaseT = 0;
    for (let i = 0; i < N; i++) {
      const c = cells[i];
      c.ret = false; c.hold = false;
      if (c.capOff >= 0 && c.cap < 0) c.cap = c.capOff;
      schedule(c, now + 0.1 + rand() * 1.4, -2);
    }
    phonesOn = false;
  }
  function allDown() {
    pending.length = 0; active.length = 0; evq.length = 0;
    for (let i = 0; i < N; i++) {
      const c = cells[i];
      c.st = DOWN; c.inP = false; c.pend = -1; c.ret = false; c.hold = false; c.pose = 0; c.ola = false; c.flying = false;
      if (c.capOff >= 0 && c.cap < 0) c.cap = c.capOff;
    }
    drawAllCells();
  }
  function resetToIdle() {
    phase = 'idle'; phaseT = 0; pic = 0; flipped = false; shown = 1;
    computeTarget(now);
    ripples.length = 0; sweepStarted = false; signalT = -1; transEndT = -1; patIdx = 0;
    goldCount = 0; perfectN = 0; orderly = false; needFix = false; damaged = false; frozen = false;
    phonesOn = false;
    AU.setCrowd(0.3);
  }
  function celebrateFixed() {
    const big = needFix;
    needFix = false; damaged = false;
    record('fixed');
    AU.chime(2); AU.applause(2.5, 34); AU.cheer(0.6); AU.woo(1.2, 0.02);
    sparkleStand(1.6);
    leader.party = Math.max(leader.party, 2);
    if (big) {
      goldCount++;
      AU.fanfare(); cannon(-1); cannon(1); AU.cannon(0);
      later(0.3, function () { launchFirework(G.cx - G.sw * 0.25); });
      later(0.9, function () { launchFirework(G.cx + G.sw * 0.3); });
    }
    if (phase === 'after') nextAutoT = Math.max(nextAutoT, now + 4);
  }

  const BEAT = 1.0;
  function beatOK() {
    if (now < beatT0 - 0.15) return false;
    const bp = (((now - beatT0) % BEAT) + BEAT) % BEAT;
    return bp < 0.17 || bp > BEAT - 0.12;
  }

  function update(dt) {
    phaseT += dt;
    recount();
    if (phase === 'idle') {
      if (phaseT > 9) startSignal(null, false);
    } else if (phase === 'raise') {
      const since = now - signalT;
      // 早めにあげる人（ぽつぽつ）
      if (since > 0.8 && !frozen) {
        const k = Math.floor(N * 0.007 * dt + rand());
        for (let n = 0; n < k; n++) {
          const c = cells[(rand() * N) | 0];
          if (c.st === DOWN && !c.inP) schedule(c, now, -1);
        }
      }
      // リーダーが拍に合わせて旗をあげる（ここでタップすると「ぴったり」）
      const bn = Math.floor((now - beatT0) / BEAT);
      if (now >= beatT0 && bn > beatN) { beatN = bn; if (!frozen && !sweepStarted) { leader.beat(); AU.drum(0.12); } }
      if (!sweepStarted && !frozen && (since > 16 || (now - Math.max(lastTapT, signalT) > 4.5 && since > 4.5))) startSweep();
      if (since > 1 && !frozen && cnt.down === 0 && active.length === 0 && pending.length === 0) startClimax();
    } else if (phase === 'climax') {
      if (phaseT > climaxLen) {
        phase = 'after'; phaseT = 0; AU.setCrowd(0.36);
        if (grade === 'meh' && cnt.holes > 0) nextAutoT = now + 6;
        else nextPicture('lr', null);
      }
    } else if (phase === 'after') {
      if (cnt.holes > 0 && nextAutoT < now + 2.5) nextAutoT = now + 2.5;
      if (now > nextAutoT && ptrs.size === 0) {
        if (allShown()) endRound(null);
        else { nextPicture(PATTERNS[patIdx % PATTERNS.length], null); patIdx++; }
      }
      if (transEndT > 0 && now > transEndT) {
        transEndT = -1; AU.cheer(0.4); AU.applause(2.5, 40); AU.woo(1.4, 0.018);
        if (transGold) { AU.chime(1); sparkleStand(1.2); goldCount++; transGold = false; }
      }
    } else if (phase === 'lower') {
      if (cnt.up <= 0 && cnt.anim === 0 && active.length === 0 && pending.length === 0) resetToIdle();
    } else if (phase === 'snow') {
      if (phaseT > 7.5) sitAll();
    } else if (phase === 'finale') {
      if (phaseT > 8.5) sitAll();
    }
    if (phase === 'climax' || phase === 'after') {
      if (cnt.holes >= 12) damaged = true;
      if ((damaged || needFix) && cnt.holes === 0) celebrateFixed();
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

  // ================================================================ 分岐のしくみ（失敗・イタズラ・直す）
  let frozen = false;            // リーダー長押し中: あげる途中で止まる
  let gripUntil = -99;           // リーダーの合図のあとは「しっかり持つ」
  let orderly = false, perfectN = 0, beatT0 = 0, beatN = -1;
  let goldCount = 0, needFix = false, damaged = false, transGold = false;
  let lastWindT = -99, shakeT = -99, shakeAmp = 0, shakeOn = false;
  function rt() { return performance.now() / 1000; }
  function cardPhase() { return phase === 'raise' || phase === 'climax' || phase === 'after'; }
  function gripped(c) { return now < gripUntil || now < c.gripT; }

  const cnt = { down: 0, up: 0, fallen: 0, gone: 0, wrong: 0, anim: 0, holes: 0 };
  function recount() {
    let d = 0, u = 0, fa = 0, go = 0, wr = 0, an = 0;
    for (let i = 0; i < N; i++) {
      const c = cells[i];
      const s = c.st;
      if (s === DOWN) d++;
      else if (s === UP) { u++; if (c.hold) wr++; }
      else if (s === FALLEN) fa++;
      else if (s === GONE) go++;
      else an++;
    }
    cnt.down = d; cnt.up = u; cnt.fallen = fa; cnt.gone = go; cnt.wrong = wr; cnt.anim = an; cnt.holes = fa + go + wr;
    numUp = u;
  }

  // ---- 時間をずらして起こすできごと（風の通り道・ドミノ・自然に直る など）
  const evq = [];
  let evDirty = false;
  function ev(t, c, k, s, d, g) { evq.push({ t: t, c: c, k: k, s: s || 0, d: d || 0, g: g || null }); evDirty = true; }
  function byT(a, b) { return a.t - b.t; }
  function processEv() {
    if (!evq.length) return;
    if (evDirty) { evq.sort(byT); evDirty = false; }
    let i = 0;
    while (i < evq.length && evq[i].t <= now) { applyEv(evq[i]); i++; }
    if (i) evq.splice(0, i);
  }
  function applyEv(e) {
    const c = e.c;
    switch (e.k) {
      case 'wind': applyWind(c, e.s, e.d, e.g); break;
      case 'fall':
        if (c.st === UP) {
          if (now < c.gripT) startTilt(c, e.d, 0.4, false); // おさえてもらった所は倒れない
          else { startFall(c, e.d, false); onFallStart(c); }
        } else if (c.st === TILT) c.willFall = true;
        break;
      case 'fix': // あげている最中は自分では直さない（完成のときに穴として残る）
        if (phase === 'raise') ev(now + 6 + rand() * 8, c, 'fix');
        else fixCell(c, 0);
        break;
      case 'pose0': if (c.st === DOWN && !c.inP) { c.pose = 0; drawCell(c); } break;
      case 'toss':
        if (c.st === UP || c.st === FALLEN) {
          const col = c.col;
          c.st = GONE; c.hold = false; drawCell(c);
          if (rand() < e.s) spawnCard(c, col, (rand() - 0.5) * G.sh * 0.7, -G.sh * (0.9 + rand() * 0.9), 2);
          startsThisFrame++;
        }
        break;
    }
  }
  function onFallStart(c) { fallsNow++; }
  function onFallen(c) { ev(now + 8 + rand() * 6, c, 'fix'); }
  let fallsNow = 0;

  // ひとつのマスを直す（たおれたカードを拾う・飛んだカードの代わりをもらう・まざった色をなおす）
  function fixCell(c, delay) {
    if (!cardPhase()) return false;
    if (c.st === FALLEN || c.st === GONE) { schedule(c, now + (delay || 0), -1); return true; }
    if (c.st === UP && c.hold) { c.hold = false; schedule(c, now + (delay || 0), -1); return true; }
    return false;
  }
  function isHole(c) { return c.st === FALLEN || c.st === GONE || (c.st === UP && c.hold); }
  // タップした近くにこわれた所があれば、そこを直す（直る順番が波のように広がる）
  function fixNear(p, R) {
    let n = 0;
    for (let i = 0; i < N; i++) {
      const c = cells[i];
      if (c.inP || !isHole(c)) continue;
      const dx = c.nx - p.x, dy = c.ny - p.y, d2 = dx * dx + dy * dy;
      if (d2 > R * R) continue;
      if (fixCell(c, Math.sqrt(d2) / 1.2 + rand() * 0.05)) n++;
    }
    if (n) {
      const s = normToScreen(p.x, p.y);
      waves.push({ x: s.x, y: s.y, t: now, r: R * G.sh, gold: true });
      AU.pop(clamp(p.x / (G.A / 2), -1, 1) * 0.6); AU.chime(0);
      twinkleAt(s.x, s.y, 6);
    }
    return n > 0;
  }
  function fixAll() {
    let n = 0;
    for (let i = 0; i < N; i++) {
      const c = cells[i];
      if (c.inP || !isHole(c)) continue;
      const d = Math.sqrt(c.nx * c.nx + (c.ny - 0.5) * (c.ny - 0.5)) / 1.6;
      if (fixCell(c, 0.25 + d + rand() * 0.08)) n++;
    }
    if (n) { AU.cheer(0.4); AU.whistle(false); }
    return n;
  }
  // しっかり持ったしるしに、カードが一瞬ぴしっと明るくなる
  function gripFlash(p, R) {
    for (let i = 0; i < N; i++) {
      const c = cells[i];
      if (c.st !== UP) continue;
      if (p) { const dx = c.nx - p.x, dy = c.ny - p.y; if (dx * dx + dy * dy > R * R) continue; c.gripT = now + 8; }
      drawUp(c, c.col, clamp(c.sh + 2, 0, NS - 1));
    }
    later(0.22, function () { for (let i = 0; i < N; i++) { const c = cells[i]; if (c.st === UP) drawUp(c, c.col, clamp(c.sh + c.wob, 0, NS - 1)); } });
  }

  // ---- 風（はらう・かぜぐもが吹く）。強さ・場所・そのときの状態で結果が変わる
  const streaks = [];
  function holdAuto(sec) { if (phase === 'after') nextAutoT = Math.max(nextAutoT, now + sec); }
  function gust(ox, oy, dx, dy, s, width, kind) {
    holdAuto(5);
    const g = { kind: kind, s: s, breeze: 0, lean: 0, fall: 0, blow: 0, hats: 0, ruffle: 0 };
    const L = Math.sqrt(dx * dx + dy * dy) || 1; dx /= L; dy /= L;
    const speed = 1.6 + 2.4 * s;
    const len = width > 0 ? 0.5 + 1.5 * s : 99;
    let maxT = now;
    for (let i = 0; i < N; i++) {
      const c = cells[i];
      const rx = c.nx - ox, ry = c.ny - oy;
      const pr = rx * dx + ry * dy;
      if (pr < -0.08 || pr > len) continue;
      let e = s;
      if (width > 0) {
        const pp = Math.abs(-rx * dy + ry * dx);
        const wc = width * (1 + Math.max(0, pr) * 0.4);
        if (pp > wc) continue;
        e *= (1 - 0.5 * pp / wc) * (1 - 0.45 * Math.max(0, pr) / len);
      } else e *= 1 - 0.16 * Math.max(0, pr) / G.A;
      e *= 0.82 + 0.36 * c.rnd2;
      const t = now + Math.max(0, pr) / speed + rand() * 0.05;
      if (t > maxT) maxT = t;
      ev(t, c, 'wind', e, dx >= 0 ? 1 : -1, g);
    }
    lastWindT = now;
    windStreaks(ox, oy, dx, dy, s, width, speed, len);
    AU.wind(s, clamp(ox / (G.A / 2), -1, 1) * 0.6);
    later(maxT - now + 0.9, function () { gustDone(g); });
    return g;
  }
  function applyWind(c, e, ds, g) {
    if (gripped(c)) e *= 0.35;
    if (c.st === UP) {
      if (now - c.leanT < 2.5) e += 0.12; // まだぐらぐらしている
      if (e < 0.3) { if (!c.inP && !c.ret && c.col !== BACKC) { shimmer(c, 0.13); g.breeze++; } }
      else if (e < 0.64) {
        const wf = e * (0.4 + 0.8 * c.rnd) > 0.56; // 中くらいの風: 一部だけ倒れる
        startTilt(c, ds, e * 1.5, wf);
        if (wf) g.fall++; else g.lean++;
      } else { blowAway(c, ds, e); g.blow++; }
    } else if (c.st === TILT) {
      if (e > 0.45) c.willFall = true;
    } else if (c.st === DOWN) {
      if (c.inP) return;
      if (e > 0.4 && c.cap >= 0 && rand() < 0.8 && flyers.length < 150) { hatFly(c, ds, e); g.hats++; }
      else if (e > 0.12) { c.pose = ds > 0 ? 2 : 1; drawCell(c); ev(now + 0.5 + rand() * 0.6, c, 'pose0'); g.ruffle++; }
    } else if (c.st === FALLEN) {
      if (e > 0.5) { blowAway(c, ds, e); g.blow++; }
    }
  }
  function gustDone(g) {
    recount();
    if (g.blow > 0) record('blow');
    if (g.fall > 0 || g.lean > 3) record('lean');
    if (g.breeze > 20 && g.blow === 0 && g.fall === 0) record('breeze');
    if (g.hats > 0) { record('hat'); AU.laugh(0.35); }
    if (g.fall + g.blow > 12) AU.oops(Math.min(1, (g.fall + g.blow) / 300));
    if (g.blow > 60) AU.laugh(0.5);
    if (cardPhase() && cnt.gone >= N * 0.6) startSnow();
  }
  function shimmer(c, dur) {
    c.ret = true; c.retCol = c.col; c.retD = 0.04;
    startFlip(c, BACKC, dur);
  }
  function blowAway(c, ds, e) {
    const col = c.col;
    c.st = GONE; c.hold = false; c.ret = false; c.fallAt = now;
    drawCell(c);
    // たくさん飛ぶ時は、飛ぶ紙をまばらに選んで画面全体に散らす（数の上限があるため）
    if (flyers.length < FLY_MAX * 0.4 || rand() < 0.22) spawnCard(c, col, ds * G.sh * (0.4 + e * 0.9), -G.sh * (0.5 + e * 0.9), 0);
    ev(now + 12 + rand() * 4, c, 'fix');
    startsThisFrame++;
  }
  function hatFly(c, ds, e) {
    c.capOff = c.cap; c.cap = -1;
    drawCell(c);
    const p = cellCenter(c);
    flyers.push({ kind: 1, x: p[0], y: p[1] - c.h * 0.3, vx: ds * G.sh * (0.3 + e * 0.6), vy: -G.sh * (0.4 + e * 0.6), col: c.capOff,
      ph: rand() * TAU, pv: 4 + rand() * 4, sw: rand() * TAU, w: c.w * 0.8, h: c.h * 0.4, age: 0, fly: 2.2 + rand() * 1.8, mode: 0, owner: c, tc: null, hx0: 0, hy0: 0, ht: 0, hd: 1 });
  }

  // ---- 飛んでいるカード（タップでキャッチすると持ち主にもどる）
  const flyers = [];
  const FLY_MAX = 300;
  function cellCenter(c) { return [c.x + c.w / 2 + crOX, c.y + c.h / 2 + crOY]; }
  // mode: 0=ひらひら飛ぶ 1=もどる途中 2=紙ふぶき（もどらない）
  function spawnCard(c, col, vx, vy, mode, x, y) {
    if (flyers.length >= FLY_MAX + (mode === 2 ? 160 : 0)) return null;
    const p = c ? cellCenter(c) : [x, y];
    const w = c ? c.w * 0.92 : G.sh * 0.022, h = c ? c.h * 0.82 : G.sh * 0.02;
    const f = { kind: 0, x: p[0], y: p[1], vx: vx, vy: vy, col: col, ph: rand() * TAU, pv: 3 + rand() * 5, sw: rand() * TAU,
      w: w, h: h, age: 0, fly: mode === 2 ? 9 : 4 + rand() * 4, mode: mode, owner: c, tc: null, hx0: 0, hy0: 0, ht: 0, hd: 1 };
    flyers.push(f);
    if (c && mode !== 2) c.flying = true;
    return f;
  }
  function findGone(near) {
    if (near && near.st === GONE) return near;
    for (let k = 0; k < 80; k++) { const c = cells[(rand() * N) | 0]; if (c.st === GONE && !c.inP) return c; }
    return null;
  }
  function goHome(f, dur) {
    let tc = f.owner;
    if (f.kind === 0) { tc = findGone(f.owner); if (!tc) { f.mode = 2; f.fly = f.age + 3; return; } }
    if (f.kind === 0 && f.owner && f.owner !== tc) f.owner.flying = false;
    f.mode = 1; f.tc = tc; f.hx0 = f.x; f.hy0 = f.y; f.ht = now; f.hd = dur;
  }
  function arrive(f) {
    const tc = f.tc;
    if (f.kind === 1) { tc.cap = tc.capOff; if (tc.st === DOWN && !tc.inP) drawCell(tc); return; }
    tc.flying = false;
    if (tc.st === GONE && cardPhase() && !tc.inP) { schedule(tc, now, -1); twinkleAt(f.x, f.y, 2); }
  }
  function catchAt(x, y) {
    const R = 46 * DPR;
    let n = 0;
    for (let k = 0; k < flyers.length; k++) {
      const f = flyers[k];
      if (f.mode !== 0) continue;
      const dx = f.x - x, dy = f.y - y;
      if (dx * dx + dy * dy < R * R) { goHome(f, 0.55); n++; twinkleAt(f.x, f.y, 4); if (n >= 4) break; }
    }
    if (n) { record('catch'); AU.pop(clamp((x - G.cx) / (G.sw / 2), -1, 1) * 0.6); AU.chime(0); }
    return n > 0;
  }
  function updateFlyers(dt) {
    const gy = G.sh * 0.5;
    for (let k = flyers.length - 1; k >= 0; k--) {
      const f = flyers[k];
      f.age += dt; f.ph += f.pv * dt;
      if (f.mode === 1) {
        const tc = f.tc;
        const tp = f.kind === 1 ? [tc.x + tc.w / 2 + crOX, tc.y + tc.h * 0.25 + crOY] : cellCenter(tc);
        const u = clamp((now - f.ht) / f.hd, 0, 1);
        const e = u * u * (3 - 2 * u), a = 1 - e;
        const mx = (f.hx0 + tp[0]) / 2, my = Math.min(f.hy0, tp[1]) - G.sh * 0.12;
        f.x = a * a * f.hx0 + 2 * a * e * mx + e * e * tp[0];
        f.y = a * a * f.hy0 + 2 * a * e * my + e * e * tp[1];
        if (u >= 1) { arrive(f); flyers[k] = flyers[flyers.length - 1]; flyers.pop(); }
        continue;
      }
      f.vx *= Math.exp(-dt * 0.9); f.vy *= Math.exp(-dt * 1.4);
      f.vy += gy * dt;
      const term = G.sh * (f.mode === 2 ? 0.13 : 0.1);
      if (f.vy > term) f.vy = term;
      f.sw += dt * 2.2;
      f.x += (f.vx + Math.sin(f.sw) * G.sh * 0.12) * dt;
      f.y += f.vy * dt;
      if (f.mode === 2) {
        if (f.y > DH + 30 || f.age > f.fly) { flyers[k] = flyers[flyers.length - 1]; flyers.pop(); }
        continue;
      }
      if (f.y < G.sh * 0.04) { f.y = G.sh * 0.04; f.vy = Math.abs(f.vy) * 0.3; }
      if (f.x < 0) { f.x = 0; f.vx = Math.abs(f.vx) * 0.5; }
      if (f.x > DW) { f.x = DW; f.vx = -Math.abs(f.vx) * 0.5; }
      if (f.age > f.fly || f.y > DH - G.sh * 0.06) goHome(f, 0.9 + rand() * 0.4);
    }
  }

  // ---- ひっぱる: 最前列のカードを抜くとドミノのように倒れる
  let domino = null;
  function pullCard(c, dxs) {
    holdAuto(6);
    const col = c.col;
    c.st = GONE; c.hold = false; c.ret = false; c.fallAt = now;
    drawCell(c);
    spawnCard(c, col, dxs * 2 + (rand() - 0.5) * G.sh * 0.1, G.sh * 0.35, 0);
    ev(now + 12 + rand() * 4, c, 'fix');
    AU.pop(clamp(c.nx / (G.A / 2), -1, 1) * 0.6);
    if (c.r <= 1) {
      if (gripped(c)) { // セーフ！ しっかり持っているので倒れない
        wobbleAround(c, 4);
        AU.chime(1); AU.cheer(0.3);
        leader.party = Math.max(leader.party, 1.2);
        record('safe');
        return;
      }
      startDomino(c);
    } else {
      wobbleAround(c, 2);
      AU.oops(0.25);
      record('one');
    }
  }
  function wobbleAround(c, rad) {
    for (let dr = -rad; dr <= rad; dr++) for (let dj = -rad; dj <= rad; dj++) {
      const r = c.r + dr, j = c.j + dj;
      if (r < 0 || r >= ROWS || j < 0 || j >= COLS || (!dr && !dj)) continue;
      const n = cells[r * COLS + j];
      if (n.st === UP && !n.inP) startTilt(n, dj >= 0 ? 1 : -1, 0.45 * (1 - (Math.abs(dr) + Math.abs(dj)) / (rad * 2.5)), false);
    }
  }
  function startDomino(src) {
    const hop = now - lastWindT < 3 ? 0.04 : 0.052; // 風のあとはぐらぐらしているので速く広がる
    const dist = new Int16Array(N).fill(-1);
    const q = new Int32Array(N);
    let qh = 0, qt = 0;
    dist[src.i] = 0; q[qt++] = src.i;
    let maxT = now;
    while (qh < qt) {
      const i = q[qh++], c = cells[i], d = dist[i];
      for (let dr = -1; dr <= 1; dr++) for (let dj = -1; dj <= 1; dj++) {
        if (!dr && !dj) continue;
        const r = c.r + dr, j = c.j + dj;
        if (r < 0 || r >= ROWS || j < 0 || j >= COLS) continue;
        const ni = r * COLS + j;
        if (dist[ni] >= 0) continue;
        const nc = cells[ni];
        if (nc.st !== UP || now < nc.gripT) continue; // すき間（倒れた所・おさえた所）で止まる
        if (dr < 0 && rand() < 0.6) continue;
        dist[ni] = d + 1; q[qt++] = ni;
        const t = now + 0.12 + (d + 1) * hop + (nc.rnd - 0.5) * 0.05;
        if (t > maxT) maxT = t;
        ev(t, nc, 'fall', 0, nc.nx >= src.nx ? 1 : -1);
      }
    }
    const n = qt - 1;
    domino = { n: n, end: maxT };
    if (n > 8) { AU.slide(); AU.oops(0.6); }
    later(maxT - now + 0.7, function () {
      if (n >= 25) { record('domino'); AU.laugh(Math.min(1, 0.3 + n / N)); }
      if (n >= N * 0.25) later(2.0, function () { if (cardPhase()) rewind(); });
      domino = null;
    });
  }
  // まきもどし: 倒れたのと逆の順番で、みんながカードを拾ってあげる
  function rewind() {
    let maxFa = 0;
    for (let i = 0; i < N; i++) { const c = cells[i]; if (isHole(c) && c.fallAt > maxFa) maxFa = c.fallAt; }
    let n = 0;
    for (let i = 0; i < N; i++) {
      const c = cells[i];
      if (c.inP || !isHole(c)) continue;
      if (fixCell(c, 0.2 + Math.max(0, maxFa - c.fallAt) * 0.6 + rand() * 0.05)) n++;
    }
    if (n) { AU.whistle(false); leader.signal(); AU.cheer(0.5); }
  }

  // ---- 連打でガタガタ（やりすぎると近くのカードが倒れる）
  const tapHist = [];
  function stompCount(p) {
    const t = rt();
    tapHist.push({ t: t, x: p.x, y: p.y });
    while (tapHist.length && t - tapHist[0].t > 1.3) tapHist.shift();
    let k = 0;
    for (let i = 0; i < tapHist.length; i++) { const h = tapHist[i], dx = h.x - p.x, dy = h.y - p.y; if (dx * dx + dy * dy < 0.35 * 0.35) k++; }
    return k;
  }
  let lastOops = -99;
  function stomp(p, k) {
    holdAuto(4);
    shakeT = now; shakeAmp = Math.min(4, 1 + (k - 3) * 0.8);
    AU.thud(0.22 + 0.04 * Math.min(k, 8));
    const R = 0.2 + 0.03 * Math.min(k, 10);
    const pf = clamp(0.1 * (k - 3), 0.08, 0.55);
    let nf = 0;
    for (let i = 0; i < N; i++) {
      const c = cells[i];
      if (c.st !== UP) continue;
      const dx = c.nx - p.x, dy = c.ny - p.y, d2 = dx * dx + dy * dy;
      if (d2 > R * R) continue;
      const d = Math.sqrt(d2);
      if (!gripped(c) && rand() < pf * (1 - d / R * 0.6)) { ev(now + d * 0.5 + rand() * 0.12, c, 'fall', 0, dx >= 0 ? 1 : -1); nf++; }
      else if (!c.inP && rand() < 0.5) { c.wob = rand() < 0.5 ? -2 : 2; drawUp(c, c.col, clamp(c.sh + c.wob, 0, NS - 1)); }
    }
    if (nf > 0) {
      if (now - lastOops > 2) { AU.oops(0.5); lastOops = now; }
      record('stomp');
    }
  }
  // 切りかえの途中で急かす → 近くの人があわてて、ちがう色をあげてしまう
  function rushPatch(p, R) {
    let n = 0;
    for (let i = 0; i < N; i++) {
      const c = cells[i];
      const dx = c.nx - p.x, dy = c.ny - p.y;
      if (dx * dx + dy * dy > R * R) continue;
      if (c.st !== UP && !c.inP) continue;
      let wc = (rand() * 12) | 0;
      if (wc === target[c.i]) wc = (wc + 3) % 12;
      c.hold = true;
      if (c.inP) { c.pcol = wc; c.ret = false; }
      else startFlip(c, wc, 0.22);
      ev(now + 3 + rand() * 3.5, c, 'fix');
      n++;
    }
    if (n) {
      AU.oops(0.25);
      if (n > 10) record('rush');
    }
  }

  // ---- リーダー: 1回=合図（しっかり持つ・直す）／2回すばやく=うらがえし／長押し=ストップ・さかさま
  let leaderTaps = [];
  function leaderTap() {
    const t = rt();
    leaderTaps = leaderTaps.filter(function (x) { return t - x < 0.5; });
    leaderTaps.push(t);
    if (leaderTaps.length >= 2 && cardPhase() && phase !== 'raise') { backFlipAll(); leaderTaps.length = 0; return; }
    AU.whistle(true);
    if (phase === 'idle') { startSignal(null, true); return; }
    leader.signal();
    if (!cardPhase()) { leader.party = Math.max(leader.party, 1.2); AU.cheer(0.3); return; }
    gripUntil = now + 6;
    gripFlash(null, 0);
    if (phase === 'raise') { AU.drum(0.3); return; }
    fixAll();
  }
  function backFlipAll() {
    const A = G.A;
    let n = 0;
    for (let i = 0; i < N; i++) {
      const c = cells[i];
      if (c.st !== UP || c.inP) continue;
      c.ret = true; c.retCol = c.hold ? c.col : -1; c.retD = 1.3;
      schedule(c, now + 0.1 + (c.nx + A / 2) / A * 1.1 + c.rnd * 0.05, BACKC);
      n++;
    }
    if (n) { AU.drum(0.3); AU.woo(1.6, 0.02); AU.cheer(0.4); record('back'); }
  }
  function leaderHoldStart() {
    leader.hold = true;
    if (phase === 'raise') {
      frozen = true;
      if (active.length || pending.length) record('stop');
      AU.whistle(false);
    } else if (phase === 'climax' || phase === 'after') {
      flipped = !flipped;
      transition('center', null);
      AU.woo(1.5, 0.022);
      if (flipped) record('upside');
    } else {
      leader.party = 1.5; AU.cheer(0.4);
    }
  }
  function leaderHoldEnd() {
    leader.hold = false;
    if (frozen) { frozen = false; AU.whistle(true); AU.cheer(0.3); }
  }

  // ---- かぜぐも（空）: 長押しでほっぺがふくらみ、離すと吹く。長いほど強い
  const cloud = { x: 0, y: 0, r: 0, charging: false, t0: 0, blowT: -99, blowS: 0, lastBlip: 0 };
  function layoutCloud() {
    cloud.x = DW * (G.portrait ? 0.2 : 0.17);
    cloud.y = G.portrait ? G.skyBot * 0.5 : G.skyBot * 0.44;
    cloud.r = G.sh * (G.portrait ? 0.08 : 0.065);
  }
  function cloudCharge() { cloud.charging = true; cloud.t0 = rt(); cloud.lastBlip = 0; }
  function cloudLevel() { return cloud.charging ? clamp((rt() - cloud.t0) / 2.0, 0, 1) : 0; }
  function cloudRelease(cancel) {
    if (!cloud.charging) return;
    const hold = rt() - cloud.t0;
    cloud.charging = false;
    if (cancel) return;
    const s = clamp(0.14 + hold * 0.42, 0.14, 1);
    cloud.blowT = now; cloud.blowS = s;
    AU.puff(s);
    gust(-G.A / 2 - 0.05, -0.05, 1, 0.12, s, 0, 'cloud');
  }

  // ---- 手前の人（タップすると立ちあがって見えなくなる。もう一度タップで座る）
  const fgUp = [];
  function hitFg(x, y) {
    if (!G.fgHeads || y < G.fgTop - G.sh * 0.05) return -1;
    for (let k = 0; k < G.fgHeads.length; k++) {
      const h = G.fgHeads[k];
      if (Math.abs(x - h[0]) < h[2] * 1.4 && y > h[1] - h[2] * 1.3) return k;
    }
    return -1;
  }
  function fgTap(k) {
    const f = fgUp[k] || (fgUp[k] = { u: 0, until: -1 });
    if (f.until > now) { f.until = now; AU.pop(0); }
    else { f.until = now + 4.5; AU.woo(0.8, 0.012); record('stand'); }
  }

  // ---- 見つけた結果（保存して、左下に小さなしるしで並べる）
  const BADGES = ['gold', 'ok', 'meh', 'fixed', 'perfect', 'rush', 'stomp', 'breeze', 'lean', 'blow', 'catch',
    'snow', 'domino', 'safe', 'one', 'hat', 'back', 'upside', 'stop', 'stand', 'end', 'finale'];
  const SAVE_KEY = 'f82-found-v1';
  let found = {};
  try { found = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}') || {}; } catch (e) { found = {}; }
  let badgePop = null;
  function record(id) {
    if (found[id]) return;
    found[id] = Date.now();
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(found)); } catch (e) { /* 保存できなくても遊べる */ }
    badgePop = { id: id, t: now };
    AU.chime(1);
  }

  // ---------------------------------------------------------------- 入力
  // タップ・長押し・はらう（速さ＝風の強さ）・下にひっぱる・ゆっくりなでる を見分ける
  const ptrs = new Map();
  function hitLeader(x, y) { const S = G.ldS; return Math.abs(x - G.ldX) < S * 1.0 && y > G.ldY - S * 1.75 && y < G.ldY + S * 0.5; }
  function hitCloud(x, y) { const dx = x - cloud.x, dy = y - cloud.y, r = cloud.r * 1.9; return dx * dx + dy * dy < r * r; }
  function inStand(x, y) {
    const m = G.sh * 0.03;
    return y >= rows[ROWS - 1].yt - m && y <= G.yB + m * 1.5 && x >= G.cx - G.sw / 2 - m && x <= G.cx + G.sw / 2 + m;
  }
  function cellAt(x, y) {
    if (y >= G.yB && y < G.yB + G.sh * 0.045) y = rows[0].yb - 1; // 最前列のすぐ下（壁）をさわっても最前列
    for (let r = 0; r < ROWS; r++) {
      const R = rows[r];
      if (y < R.yt || y >= R.yb) continue;
      if (x < R.xl || x >= R.xr) return null;
      const u = (x - R.xl) / R.u;
      const b = Math.floor(u / (BLOCK + AIS));
      const w = u - b * (BLOCK + AIS);
      if (b >= NB) return null;
      const j = b * BLOCK + Math.min(BLOCK - 1, Math.floor(w));
      return cells[r * COLS + j];
    }
    return null;
  }
  function speedOf(hist, win) {
    if (hist.length < 2) return 0;
    const last = hist[hist.length - 1];
    let k = hist.length - 2;
    while (k > 0 && last[2] - hist[k][2] < win) k--;
    const a = hist[k], dt = Math.max(0.008, last[2] - a[2]);
    return Math.hypot(last[0] - a[0], last[1] - a[1]) / DPR / dt;
  }

  function tapAt(x, y) {
    const p = toNorm(x, y);
    const pan = clamp((x - G.cx) / (G.sw / 2), -1, 1) * 0.7;
    leader.point(p.x);
    if (phase === 'idle') { startSignal(p, false); return; }
    if (phase === 'raise') {
      const k = stompCount(p);
      sweepOrigin = p;
      if (k < 3 && beatOK()) { // 旗があがった瞬間にタップ → ぴったり！
        perfectN++;
        rippleRaise(p.x, p.y, 0.55, true);
        AU.chime(0); AU.drum(0.2);
        goldRings.push({ x: x, y: y, t: now });
        if (perfectN >= 2) record('perfect');
      } else {
        if (now - lastWhistleT > 0.7) { AU.whistle(true); lastWhistleT = now; }
        rippleRaise(p.x, p.y, 0.4);
      }
      if (k >= 4) stomp(p, k);
      return;
    }
    if (phase === 'climax') {
      if (fixNear(p, 0.22)) return;
      launchFirework(clamp(x, G.cx - G.sw * 0.48, G.cx + G.sw * 0.48));
      AU.pop(pan);
      return;
    }
    if (phase === 'after') {
      const k = stompCount(p);
      if (k >= 4) { stomp(p, k); return; }
      if (fixNear(p, 0.22)) return;
      if (now < transEndT - 0.15 && now - lastTransT > 0.35) { rushPatch(p, 0.13 + 0.03 * k); return; }
      if (now - lastTransT > 1.2) {
        if (allShown()) endRound(p);
        else nextPicture(rand() < 0.6 ? 'tap' : 'tapShine', p);
        return;
      }
      puff(x, y); AU.pop(pan);
      return;
    }
    puff(x, y); AU.pop(pan);
  }
  // 長押しして離す: あげる時は大きな輪、絵が出ている時は「おさえる」（その場所を直して、しっかり持たせる）
  function longRelease(P) {
    const hold = rt() - P.rt0;
    const R = 0.2 + 0.32 * clamp((hold - 0.5) / 1.5, 0, 1);
    const p = toNorm(P.x0, P.y0);
    if (phase === 'idle') { startSignal(p, false, R + 0.12); return; }
    if (phase === 'raise') { rippleRaise(p.x, p.y, R + 0.15, hold < 2.2); sweepOrigin = p; return; }
    if (phase === 'climax' || phase === 'after') {
      fixNear(p, R);
      gripFlash(p, R);
      AU.chime(0);
      const s = normToScreen(p.x, p.y);
      waves.push({ x: s.x, y: s.y, t: now, r: R * G.sh, gold: true });
      return;
    }
    puff(P.x0, P.y0);
  }
  function strokeAt(x, y) {
    const p = toNorm(x, y), R = 0.07;
    for (let i = 0; i < N; i++) {
      const c = cells[i];
      const dx = c.nx - p.x, dy = c.ny - p.y;
      if (dx * dx + dy * dy > R * R) continue;
      if (now - c.strokeT < 0.5) continue;
      c.strokeT = now;
      if (isHole(c)) fixCell(c, 0.05);
      else if (c.st === DOWN && phase === 'raise' && !c.inP) schedule(c, now, -1);
      else if (c.st === UP && !c.inP && !c.ret && c.col !== BACKC) shimmer(c, 0.12);
    }
  }
  function swipeGust(P, v) {
    const h = P.hist, a = h[0], b = h[h.length - 1];
    let dx = b[0] - a[0], dy = b[1] - a[1];
    if (Math.abs(dx) + Math.abs(dy) < 1) { dx = P.x - P.x0; dy = P.y - P.y0; }
    const s = clamp((v - 600) / 2400, 0.1, 1);
    const o = toNorm(a[0], a[1]);
    gust(o.x, o.y, dx, dy, s, 0.15 + 0.2 * s, 'swipe');
  }

  fxC.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    AU.init();
    const x = e.clientX * DPR, y = e.clientY * DPR;
    const P = { x0: x, y0: y, x: x, y: y, rt0: rt(), tgt: 'stand', cell: null, moved: false, long: false, done: false, hist: [[x, y, rt()]] };
    ptrs.set(e.pointerId, P);
    try { fxC.setPointerCapture(e.pointerId); } catch (er) { /* なくてもよい */ }
    lastTapT = now;
    rings.push({ x: x, y: y, t: now });
    if (phase !== 'idle' && catchAt(x, y)) { P.done = true; return; }
    if (hitCloud(x, y)) { P.tgt = 'cloud'; cloudCharge(); return; }
    if (hitLeader(x, y)) { P.tgt = 'leader'; leaderTap(); return; }
    const k = hitFg(x, y);
    if (k >= 0) { P.tgt = 'fg'; P.done = true; fgTap(k); return; }
    P.cell = cellAt(x, y);
    P.tgt = inStand(x, y) ? 'stand' : 'other';
  }, { passive: false });
  fxC.addEventListener('pointermove', function (e) {
    const P = ptrs.get(e.pointerId);
    if (!P) return;
    const x = e.clientX * DPR, y = e.clientY * DPR, t = rt();
    P.x = x; P.y = y;
    P.hist.push([x, y, t]); if (P.hist.length > 10) P.hist.shift();
    if (P.done || P.tgt === 'cloud' || P.tgt === 'leader' || P.long) return;
    const dx = x - P.x0, dy = y - P.y0;
    if (!P.moved && dx * dx + dy * dy > (14 * DPR) * (14 * DPR)) P.moved = true;
    if (!P.moved) return;
    // 下にひっぱる → カードを抜く
    const c = P.cell;
    if (c && c.st === UP && !c.inP && cardPhase() && dy > 16 * DPR && dy > Math.abs(dx) * 1.3 && t - P.rt0 < 0.7) {
      P.done = true; pullCard(c, dx); return;
    }
    if (speedOf(P.hist, 0.08) < 650 && inStand(x, y)) strokeAt(x, y);
  });
  function endPtr(e, cancel) {
    const P = ptrs.get(e.pointerId);
    if (!P) return;
    ptrs.delete(e.pointerId);
    if (P.tgt === 'cloud') { cloudRelease(cancel); return; }
    if (P.tgt === 'leader') { if (P.long) leaderHoldEnd(); return; }
    if (cancel || P.done) return;
    if (P.long) { longRelease(P); return; }
    if (!P.moved) { tapAt(P.x0, P.y0); return; }
    const v = speedOf(P.hist, 0.12);
    const dist = Math.hypot(P.x - P.x0, P.y - P.y0) / DPR;
    if (v > 650 && dist > 40) swipeGust(P, v);
  }
  fxC.addEventListener('pointerup', function (e) { endPtr(e, false); });
  fxC.addEventListener('pointercancel', function (e) { endPtr(e, true); });
  // 長押しの判定（毎フレーム）
  function checkHolds() {
    const t = rt();
    ptrs.forEach(function (P, id) {
      if (t - P.rt0 > 10) { ptrs.delete(id); if (P.tgt === 'cloud') cloudRelease(false); if (P.tgt === 'leader' && P.long) leaderHoldEnd(); return; } // 離したのが届かなかった指
      if (P.moved || P.done || P.long) return;
      if (P.tgt === 'cloud') {
        const lv = cloudLevel();
        if (t - cloud.lastBlip > 0.28) { cloud.lastBlip = t; AU.blip(lv); }
        return;
      }
      if (t - P.rt0 < 0.5) return;
      if (P.tgt === 'leader') { P.long = true; leaderHoldStart(); return; }
      if (P.tgt === 'stand' || P.tgt === 'other') P.long = true;
    });
  }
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
    aL: 0.25, aR: 0.25, tL: 0.25, tR: 0.25, busy: 0, jy: 0, jv: 0, party: 0, hold: false, shrug: 0,
    signal: function () { this.tL = 2.75; this.tR = 2.75; this.busy = 1.0; },
    beat: function () { if (this.party > 0 || this.hold || this.busy > 0.3) return; this.tL = 2.9; this.tR = 2.9; this.busy = 0.3; if (this.jy <= 0) this.jv = 1.6; },
    point: function (nx) {
      if (nx < 0) { this.tL = 2.3; } else { this.tR = 2.3; }
      this.busy = 0.6;
    },
  };
  function updateLeader(dt) {
    const L = leader;
    if (L.hold) { // 旗を頭の上でバツにする（ストップ）
      L.tL = 3.5; L.tR = 3.5;
    } else if (L.party > 0) {
      L.party -= dt;
      L.tL = 2.6 + 0.4 * Math.sin(now * 9); L.tR = 2.6 + 0.4 * Math.sin(now * 9 + 2);
      if (L.jy <= 0 && L.jv <= 0) L.jv = 3.2;
    } else if (L.busy > 0) {
      L.busy -= dt;
    } else if (L.shrug > 0) { // あれれ？（両手を横に）
      L.shrug -= dt;
      L.tL = 1.45 + 0.1 * Math.sin(now * 3); L.tR = 1.45 + 0.1 * Math.sin(now * 3 + 1);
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
      g.strokeStyle = w.gold ? '#ffe680' : '#ffffff'; g.lineWidth = DPR * (w.gold ? 3 : 2);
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
    drawFx2(g);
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
  // ヒント（文字なし: 光る輪と手）。こわれた所・かぜぐも・リーダー・最前列（下にひっぱる）も順に教える
  let hintHole = null, hintHoleT = -99;
  function drawHint(g) {
    let show = false, x = G.cx, y = G.yT + G.sh * 0.55, mode = 0;
    const idleFor = now - lastTapT;
    if (phase === 'idle' && idleFor > 1.6) show = true;
    if (phase === 'raise' && !sweepStarted && idleFor > 3.2 && now - signalT > 2.5) {
      show = true;
      for (let n = 0; n < 6; n++) {
        const c = cells[(Math.floor(now * 0.3) * 977 + n * 131) % N];
        if (c.st === DOWN) { x = c.x + crOX; y = c.y + crOY; break; }
      }
    }
    if ((phase === 'after' || phase === 'climax') && cnt.holes > 0 && idleFor > 3) {
      if (!hintHole || !isHole(hintHole) || now - hintHoleT > 2.5) {
        hintHole = null; hintHoleT = now;
        for (let n = 0; n < 400; n++) { const c = cells[(rand() * N) | 0]; if (isHole(c)) { hintHole = c; break; } }
      }
      if (hintHole) { show = true; x = hintHole.x + crOX + hintHole.w / 2; y = hintHole.y + crOY + hintHole.h / 2; }
    } else if (phase === 'after' && idleFor > 5.5) {
      const k = Math.floor((idleFor - 5.5) / 3.2) % 3;
      show = true;
      if (k === 0) { x = cloud.x; y = cloud.y; mode = 1; }
      else if (k === 1) { x = G.ldX; y = G.ldY - G.ldS * 0.7; }
      else { const c = cells[(COLS * 0.32) | 0]; x = c.x + crOX + c.w / 2; y = c.y + crOY + c.h * 0.5; mode = 2; }
    }
    if (!show || !handSpr) return;
    const t = now * 1.6;
    const k = (t % 1);
    g.strokeStyle = '#ffffff';
    if (mode === 1) { // 長押し: 輪がゆっくり大きくなる
      const kk = (now * 0.5) % 1;
      g.globalAlpha = 0.85; g.lineWidth = DPR * 3;
      g.beginPath(); g.arc(x, y, G.sh * (0.04 + kk * 0.12), 0, TAU); g.stroke();
    } else {
      for (let m = 0; m < 2; m++) {
        const kk = (k + m * 0.5) % 1;
        g.globalAlpha = (1 - kk) * 0.8;
        g.lineWidth = DPR * 3;
        g.beginPath(); g.arc(x, y, G.sh * (0.03 + kk * 0.11), 0, TAU); g.stroke();
      }
    }
    let press = Math.max(0, Math.sin(t * TAU)) * G.sh * 0.015;
    if (mode === 1) press = G.sh * 0.012;
    if (mode === 2) press = ((now * 0.8) % 1) * G.sh * 0.1; // 下へひっぱる
    g.globalAlpha = 0.95;
    const s = handSpr.width;
    g.drawImage(handSpr, x - s * 0.42, y - s * 0.08 + press, s, s);
    g.globalAlpha = 1;
    const R = Math.max(G.sh * 0.17, s);
    mark(x - R, y - R, R * 2, R * 2 + s + G.sh * 0.1);
  }

  // ---------------------------------------------------------------- 追加の演出（風の線・きらきら・飛ぶカード・かぜぐも・立つ人）
  const twinkles = [], goldRings = [];
  let sparkleUntil = -99;
  function twinkleAt(x, y, n) {
    if (twinkles.length > 160) return;
    for (let k = 0; k < n; k++) twinkles.push({ x: x + (rand() - 0.5) * G.sh * 0.08, y: y + (rand() - 0.5) * G.sh * 0.06, t0: now + rand() * 0.15, life: 0.5 + rand() * 0.4, s: G.sh * (0.008 + rand() * 0.008), c: rand() < 0.5 ? '#fff6c0' : '#ffffff' });
  }
  function sparkleStand(dur) { sparkleUntil = Math.max(sparkleUntil, now + dur); }
  function windStreaks(ox, oy, dx, dy, s, width, speed, len) {
    const n = Math.round((width > 0 ? 3 : 7) + (width > 0 ? 6 : 10) * s);
    for (let k = 0; k < n; k++) {
      let px, py;
      if (width > 0) { const o = (rand() - 0.5) * 2 * width; px = ox - dy * o; py = oy + dx * o; }
      else { px = ox - rand() * 0.3; py = -0.5 + rand() * 1.0; }
      const sp = normToScreen(px, py);
      const life = (width > 0 ? len : G.A + 0.4) / speed;
      streaks.push({ x: sp.x, y: sp.y, vx: dx * speed * G.sh, vy: dy * speed * G.sh, t0: now + rand() * 0.25, life: life, L: G.sh * (0.12 + 0.2 * s), ph: rand() * TAU, a: 0.25 + 0.35 * s, w: DPR * (1.2 + 2 * s) });
    }
  }
  function updateFx2(dt) {
    for (let k = streaks.length - 1; k >= 0; k--) if (now - streaks[k].t0 > streaks[k].life) streaks.splice(k, 1);
    for (let k = twinkles.length - 1; k >= 0; k--) if (now - twinkles[k].t0 > twinkles[k].life) { twinkles[k] = twinkles[twinkles.length - 1]; twinkles.pop(); }
    for (let k = goldRings.length - 1; k >= 0; k--) if (now - goldRings[k].t > 0.9) goldRings.splice(k, 1);
    if (now < sparkleUntil && twinkles.length < 150) {
      const m = 3 + (rand() * 3 | 0);
      for (let k = 0; k < m; k++) {
        const c = cells[(rand() * N) | 0];
        twinkles.push({ x: c.x + crOX + c.w / 2, y: c.y + crOY + c.h / 2, t0: now, life: 0.45 + rand() * 0.35, s: G.sh * (0.01 + rand() * 0.01), c: rand() < 0.6 ? '#ffe680' : '#ffffff' });
      }
    }
    for (let k = 0; k < fgUp.length; k++) {
      const f = fgUp[k];
      if (!f) continue;
      const tgt = f.until > now ? 1 : 0;
      f.u += (tgt - f.u) * Math.min(1, dt * 5);
    }
  }
  function star4(g, x, y, s) {
    g.beginPath();
    g.moveTo(x, y - s); g.lineTo(x + s * 0.25, y - s * 0.25); g.lineTo(x + s, y); g.lineTo(x + s * 0.25, y + s * 0.25);
    g.lineTo(x, y + s); g.lineTo(x - s * 0.25, y + s * 0.25); g.lineTo(x - s, y); g.lineTo(x - s * 0.25, y - s * 0.25);
    g.closePath(); g.fill();
  }
  function drawFx2(g) {
    // 風の線
    if (streaks.length) {
      g.lineCap = 'round';
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (let k = 0; k < streaks.length; k++) {
        const s = streaks[k];
        const t = now - s.t0;
        if (t < 0) continue;
        const u = t / s.life;
        const hx = s.x + s.vx * t, hy = s.y + s.vy * t;
        const sp = Math.hypot(s.vx, s.vy) || 1, ux = s.vx / sp, uy = s.vy / sp;
        const tx = hx - ux * s.L, ty = hy - uy * s.L;
        const wv = Math.sin(t * 9 + s.ph) * s.L * 0.12;
        g.globalAlpha = s.a * Math.sin(Math.PI * clamp(u, 0, 1));
        g.strokeStyle = '#eef6ff'; g.lineWidth = s.w;
        g.beginPath(); g.moveTo(tx, ty); g.quadraticCurveTo((hx + tx) / 2 - uy * wv, (hy + ty) / 2 + ux * wv, hx, hy); g.stroke();
        x0 = Math.min(x0, hx, tx); x1 = Math.max(x1, hx, tx); y0 = Math.min(y0, hy, ty); y1 = Math.max(y1, hy, ty);
      }
      g.globalAlpha = 1;
      if (x1 > x0) mark(x0 - 20, y0 - 20, x1 - x0 + 40, y1 - y0 + 40);
    }
    // 飛んでいるカード・ぼうし
    if (flyers.length) {
      for (let k = 0; k < flyers.length; k++) {
        const f = flyers[k];
        const cs = Math.cos(f.ph);
        if (f.kind === 1) {
          g.fillStyle = SHIRTS[f.col][BASE_SH];
          const r = f.w * 0.45;
          g.beginPath(); g.arc(f.x, f.y, r, Math.PI, 0); g.fill();
          g.fillRect(f.x - r * (0.2 + 1.2 * Math.abs(cs)), f.y - 1, r * (1.4 + 1.4 * Math.abs(cs)), Math.max(2, r * 0.3));
          continue;
        }
        const ww = Math.max(1, f.w * (0.2 + 0.8 * Math.abs(cs)));
        g.fillStyle = cs >= 0 ? CARD[f.col][BASE_SH] : CARD[BACKC][BASE_SH - 2];
        if (f.mode === 2 && f.age > f.fly - 1) g.globalAlpha = Math.max(0, f.fly - f.age);
        g.fillRect(f.x - ww / 2, f.y - f.h / 2, ww, f.h);
        g.globalAlpha = 1;
      }
      markBox(flyers, G.sh * 0.05);
    }
    // きらきら
    if (twinkles.length) {
      for (let k = 0; k < twinkles.length; k++) {
        const t = twinkles[k], u = (now - t.t0) / t.life;
        if (u < 0) continue;
        g.globalAlpha = Math.sin(Math.PI * u);
        g.fillStyle = t.c;
        star4(g, t.x, t.y, t.s * (0.6 + 0.6 * Math.sin(Math.PI * u)));
      }
      g.globalAlpha = 1;
      markBox(twinkles, G.sh * 0.06);
    }
    for (const r of goldRings) {
      const t = (now - r.t) / 0.9;
      g.globalAlpha = (1 - t) * 0.95;
      g.strokeStyle = '#ffd84a'; g.lineWidth = DPR * 4 * (1 - t) + DPR;
      g.beginPath(); g.arc(r.x, r.y, DPR * (18 + t * 70), 0, TAU); g.stroke();
      mark(r.x - DPR * 92, r.y - DPR * 92, DPR * 184, DPR * 184);
    }
    g.globalAlpha = 1;
    // 長押しの輪（おさえる）
    ptrs.forEach(function (P) {
      if (!P.long || (P.tgt !== 'stand' && P.tgt !== 'other')) return;
      const hold = rt() - P.rt0;
      const R = (0.2 + 0.32 * clamp((hold - 0.5) / 1.5, 0, 1)) * G.sh;
      g.globalAlpha = 0.18; g.fillStyle = '#fff4c0';
      g.beginPath(); g.arc(P.x0, P.y0, R, 0, TAU); g.fill();
      g.globalAlpha = 0.8; g.strokeStyle = '#ffe680'; g.lineWidth = DPR * 3;
      g.beginPath(); g.arc(P.x0, P.y0, R * (0.96 + 0.04 * Math.sin(now * 12)), 0, TAU); g.stroke();
      g.globalAlpha = 1;
      mark(P.x0 - R - 8, P.y0 - R - 8, R * 2 + 16, R * 2 + 16);
    });
    drawCloud(g);
    drawFgStand(g);
  }

  function drawCloud(g) {
    const lv = cloudLevel();
    const blowing = now - cloud.blowT < 0.8;
    const sc = 1 + 0.35 * lv + (blowing ? -0.08 * Math.sin((now - cloud.blowT) / 0.8 * Math.PI) : 0);
    const r = cloud.r * sc;
    const x = cloud.x + (lv > 0 ? Math.sin(now * 40) * r * 0.02 * lv : 0);
    const y = cloud.y + Math.sin(now * 1.2) * cloud.r * 0.06;
    // からだ
    g.fillStyle = 'rgba(120,140,190,0.45)';
    g.beginPath(); g.ellipse(x, y + r * 0.5, r * 1.25, r * 0.3, 0, 0, TAU); g.fill();
    g.fillStyle = '#f4f7ff';
    g.beginPath();
    g.arc(x - r * 0.62, y + r * 0.12, r * 0.52, 0, TAU);
    g.arc(x + r * 0.62, y + r * 0.1, r * 0.55, 0, TAU);
    g.fill();
    g.beginPath(); g.arc(x - r * 0.1, y - r * 0.12, r * 0.75, 0, TAU); g.fill();
    g.beginPath(); g.arc(x + r * 0.35, y - r * 0.3, r * 0.5, 0, TAU); g.fill();
    g.fillRect(x - r * 0.95, y + r * 0.05, r * 1.9, r * 0.58);
    // ほっぺ
    g.globalAlpha = 0.35 + 0.55 * lv;
    g.fillStyle = '#ff9db8';
    g.beginPath(); g.ellipse(x - r * 0.52, y + r * 0.15, r * (0.16 + 0.12 * lv), r * (0.11 + 0.08 * lv), 0, 0, TAU); g.fill();
    g.beginPath(); g.ellipse(x + r * 0.42, y + r * 0.15, r * (0.16 + 0.12 * lv), r * (0.11 + 0.08 * lv), 0, 0, TAU); g.fill();
    g.globalAlpha = 1;
    // め
    g.strokeStyle = '#3a4060'; g.fillStyle = '#3a4060'; g.lineWidth = Math.max(1.5, r * 0.07); g.lineCap = 'round';
    const blink = (now % 4.2) > 4.05;
    for (let s = -1; s <= 1; s += 2) {
      const ex = x - r * 0.05 + s * r * 0.3, ey = y - r * 0.08;
      if (lv > 0.08 || blink) { g.beginPath(); g.moveTo(ex - r * 0.1, ey); g.lineTo(ex + r * 0.1, ey); g.stroke(); }
      else { g.beginPath(); g.arc(ex, ey, r * 0.07, 0, TAU); g.fill(); }
    }
    // くち
    const mx = x - r * 0.05, my = y + r * 0.22;
    if (blowing) { g.beginPath(); g.ellipse(mx + r * 0.05, my, r * 0.09, r * 0.12, 0, 0, TAU); g.fill(); }
    else if (lv > 0) { g.beginPath(); g.ellipse(mx, my, r * 0.07, r * 0.05, 0, 0, TAU); g.fill(); }
    else { g.beginPath(); g.arc(mx, my - r * 0.06, r * 0.12, 0.2 * Math.PI, 0.8 * Math.PI); g.stroke(); }
    let ext = r * 1.6;
    // ふーっ
    if (blowing) {
      const u = (now - cloud.blowT) / 0.8;
      g.strokeStyle = '#eaf3ff'; g.lineWidth = DPR * (1.5 + 2.5 * cloud.blowS);
      for (let k = -1; k <= 1; k++) {
        g.globalAlpha = (1 - u) * 0.8;
        const sx = mx + r * 0.2 + u * r * 1.2, sy = my + k * r * 0.18;
        g.beginPath(); g.moveTo(sx, sy); g.quadraticCurveTo(sx + r * 0.5, sy + k * r * 0.1 - r * 0.1, sx + r * (0.8 + cloud.blowS), sy + k * r * 0.2); g.stroke();
      }
      g.globalAlpha = 1;
      ext = r * 3.6;
    }
    mark(x - r * 1.7, y - r * 1.2, r * 1.7 + ext, r * 2.1);
  }

  function drawFgStand(g) {
    const hs = G.fgHeads;
    if (!hs) return;
    for (let k = 0; k < fgUp.length; k++) {
      const f = fgUp[k];
      if (!f || f.u < 0.01 || !hs[k]) continue;
      const h = hs[k], r = h[2];
      const lift = f.u * r * 2.6;
      const hx = h[0], hy = h[1] - lift;
      g.fillStyle = '#0b0e16';
      g.beginPath(); g.ellipse(hx, hy + r * 1.6, r * 1.9, r * 1.0, 0, Math.PI, 0); g.fill();
      g.fillRect(hx - r * 1.9, hy + r * 1.6, r * 3.8, DH - hy);
      g.beginPath(); g.ellipse(hx, hy, r * 0.85, r, 0, 0, TAU); g.fill();
      // 手をふる
      g.strokeStyle = '#0b0e16'; g.lineCap = 'round'; g.lineWidth = r * 0.34;
      const a = Math.sin(now * 7 + k) * 0.35 * f.u;
      for (let s = -1; s <= 1; s += 2) {
        const sx = hx + s * r * 1.3, sy = hy + r * 1.35;
        g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + s * r * (0.5 + Math.sin(a * s) * 0.6), sy - r * 2.0 * f.u); g.stroke();
      }
      g.strokeStyle = 'rgba(120,140,190,0.35)'; g.lineWidth = Math.max(1, r * 0.08);
      g.beginPath(); g.ellipse(hx, hy, r * 0.83, r * 0.98, 0, Math.PI * 1.15, Math.PI * 1.85); g.stroke();
      mark(hx - r * 2.6, hy - r * 3.2, r * 5.2, DH - hy + r * 3.2);
    }
  }
  function applyShake() {
    if (now - shakeT < 0.45) {
      const a = shakeAmp * (1 - (now - shakeT) / 0.45);
      crC.style.transform = 'translate(' + ((rand() * 2 - 1) * a).toFixed(1) + 'px,' + ((rand() * 2 - 1) * a * 0.6).toFixed(1) + 'px)';
      shakeOn = true;
    } else if (shakeOn) { crC.style.transform = ''; shakeOn = false; }
  }

  // ---------------------------------------------------------------- 見つけた結果のしるし（左下）
  const bdC = document.getElementById('badge');
  const bdx = bdC.getContext('2d');
  const BD = { s: 26, cols: 11 };
  let badgeDirty = true;
  function buildBadge() {
    const s = BD.s, w = BD.cols * s + 6, h = Math.ceil(BADGES.length / BD.cols) * s + 6;
    bdC.style.left = '8px'; bdC.style.bottom = '6px';
    bdC.style.width = w + 'px'; bdC.style.height = h + 'px';
    bdC.width = Math.round(w * DPR); bdC.height = Math.round(h * DPR);
    badgeDirty = true;
  }
  function drawBadges() {
    const g = bdx, s = BD.s;
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    g.clearRect(0, 0, bdC.width, bdC.height);
    for (let i = 0; i < BADGES.length; i++) {
      const id = BADGES[i];
      const cx = 3 + (i % BD.cols) * s + s / 2, cy = 3 + Math.floor(i / BD.cols) * s + s / 2;
      let r = s * 0.42;
      const pop = badgePop && badgePop.id === id ? (now - badgePop.t) : 99;
      if (pop < 1.2) r *= 1 + 0.35 * Math.sin(Math.min(1, pop / 0.6) * Math.PI);
      g.save(); g.translate(cx, cy);
      if (found[id]) {
        if (pop < 1.2) { g.globalAlpha = 0.5 * (1 - pop / 1.2); g.fillStyle = '#fff2a0'; g.beginPath(); g.arc(0, 0, r * 1.5, 0, TAU); g.fill(); g.globalAlpha = 1; }
        g.fillStyle = 'rgba(30,40,80,0.85)'; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
        g.strokeStyle = 'rgba(255,240,190,0.7)'; g.lineWidth = 1.2; g.stroke();
        icon(g, id, r * 0.72);
      } else {
        g.strokeStyle = 'rgba(160,175,220,0.28)'; g.lineWidth = 1.2;
        g.beginPath(); g.arc(0, 0, r * 0.8, 0, TAU); g.stroke();
      }
      g.restore();
    }
  }
  function updateBadges() {
    const popping = badgePop && now - badgePop.t < 1.3;
    if (badgeDirty || popping) { drawBadges(); badgeDirty = popping; }
  }
  function rr(g, x, y, w, h, col) { g.fillStyle = col; g.fillRect(x, y, w, h); }
  function icon(g, id, r) {
    const P = ['#e8343a', '#fccc16', '#2e66d0', '#2aa04a', '#f4f0e6', '#f58220', '#a050d0', '#f082b2'];
    g.lineCap = 'round'; g.lineJoin = 'round';
    switch (id) {
      case 'gold': g.fillStyle = '#ffd23a'; star(g, 0, 0, r); break;
      case 'ok': case 'meh': case 'rush': {
        const q = r * 0.62;
        const cols = id === 'rush' ? [P[0], P[2], P[5], P[3]] : [P[2], P[1], P[1], P[2]];
        for (let k = 0; k < 4; k++) {
          if (id === 'meh' && k === 3) continue;
          rr(g, -q + (k & 1) * q + 1, -q + (k >> 1) * q + 1, q - 2, q - 2, cols[k]);
        }
        if (id === 'meh') { g.fillStyle = '#e0b090'; g.beginPath(); g.arc(q * 0.5, q * 0.5, q * 0.25, 0, TAU); g.fill(); }
        break;
      }
      case 'fixed':
        g.save(); g.rotate(-0.6); rr(g, -r, -r * 0.32, r * 2, r * 0.64, '#f2c89a'); rr(g, -r * 0.35, -r * 0.32, r * 0.7, r * 0.64, '#fbe6cc'); g.restore(); break;
      case 'perfect':
        g.strokeStyle = '#ffd23a'; g.lineWidth = r * 0.22; g.beginPath(); g.arc(0, 0, r * 0.75, 0, TAU); g.stroke();
        g.fillStyle = '#ffd23a'; g.beginPath(); g.arc(0, 0, r * 0.28, 0, TAU); g.fill(); break;
      case 'stomp':
        g.strokeStyle = '#ffb060'; g.lineWidth = r * 0.16;
        for (let k = -1; k <= 1; k += 2) { g.beginPath(); g.moveTo(k * r * 0.9, -r * 0.7); g.lineTo(k * r * 0.6, -r * 0.3); g.lineTo(k * r * 0.95, 0); g.lineTo(k * r * 0.6, r * 0.35); g.stroke(); }
        rr(g, -r * 0.3, -r * 0.55, r * 0.6, r * 0.8, P[0]); rr(g, -r * 0.5, r * 0.45, r, r * 0.2, '#c0c4d0'); break;
      case 'breeze': case 'blow':
        g.strokeStyle = '#bfe4ff'; g.lineWidth = r * 0.16;
        for (let k = -1; k <= 1; k++) { g.beginPath(); g.moveTo(-r * 0.9, k * r * 0.45); g.quadraticCurveTo(-r * 0.2, k * r * 0.45 - r * 0.25, id === 'blow' ? r * 0.1 : r * 0.8, k * r * 0.45); g.stroke(); }
        if (id === 'blow') { g.save(); g.translate(r * 0.55, -r * 0.2); g.rotate(0.5); rr(g, -r * 0.25, -r * 0.35, r * 0.5, r * 0.7, P[1]); g.restore(); }
        break;
      case 'lean': g.save(); g.rotate(0.45); rr(g, -r * 0.4, -r * 0.6, r * 0.8, r * 1.2, P[5]); g.restore(); rr(g, -r * 0.9, r * 0.7, r * 1.8, r * 0.15, '#c0c4d0'); break;
      case 'catch':
        rr(g, -r * 0.3, -r * 0.9, r * 0.6, r * 0.75, P[3]);
        g.strokeStyle = '#f0c8a0'; g.lineWidth = r * 0.25; g.beginPath(); g.arc(0, r * 0.1, r * 0.65, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke(); break;
      case 'snow':
        for (let k = 0; k < 6; k++) rr(g, -r * 0.8 + (k % 3) * r * 0.62, -r * 0.7 + (k / 3 | 0) * r * 0.75 + (k % 2) * r * 0.2, r * 0.32, r * 0.4, P[k]); break;
      case 'domino':
        for (let k = 0; k < 4; k++) { g.save(); g.translate(-r * 0.7 + k * r * 0.48, r * 0.2); g.rotate(0.15 + k * 0.25); rr(g, -r * 0.12, -r * 0.7, r * 0.24, r * 0.8, P[k]); g.restore(); }
        break;
      case 'safe':
        g.strokeStyle = '#6fe070'; g.lineWidth = r * 0.3; g.beginPath(); g.moveTo(-r * 0.65, 0); g.lineTo(-r * 0.15, r * 0.5); g.lineTo(r * 0.75, -r * 0.55); g.stroke(); break;
      case 'one':
        rr(g, -r * 0.3, -r * 0.9, r * 0.6, r * 0.8, P[2]);
        g.strokeStyle = '#ffffff'; g.lineWidth = r * 0.18; g.beginPath(); g.moveTo(0, -r * 0.05); g.lineTo(0, r * 0.8); g.moveTo(-r * 0.3, r * 0.5); g.lineTo(0, r * 0.8); g.lineTo(r * 0.3, r * 0.5); g.stroke(); break;
      case 'hat':
        g.fillStyle = P[0]; g.beginPath(); g.arc(0, r * 0.2, r * 0.6, Math.PI, 0); g.fill(); rr(g, -r * 0.2, r * 0.12, r * 1.1, r * 0.2, P[0]); break;
      case 'back':
        rr(g, -r * 0.55, -r * 0.75, r * 1.1, r * 1.5, '#acb8ce');
        g.strokeStyle = '#8c98b2'; g.lineWidth = r * 0.12; g.beginPath(); g.moveTo(-r * 0.4, r * 0.4); g.lineTo(r * 0.4, -r * 0.4); g.stroke(); break;
      case 'upside': g.save(); g.rotate(Math.PI); heartIcon(g, r * 0.85, P[0]); g.restore(); break;
      case 'end': heartIcon(g, r * 0.85, P[7]); break;
      case 'stop':
        g.lineWidth = r * 0.14; g.strokeStyle = '#d0d0d8';
        g.beginPath(); g.moveTo(-r * 0.7, r * 0.8); g.lineTo(r * 0.6, -r * 0.6); g.moveTo(r * 0.7, r * 0.8); g.lineTo(-r * 0.6, -r * 0.6); g.stroke();
        rr(g, r * 0.3, -r * 0.95, r * 0.5, r * 0.38, P[0]); rr(g, -r * 0.8, -r * 0.95, r * 0.5, r * 0.38, '#ffffff'); break;
      case 'stand':
        g.fillStyle = '#9aa6c8'; g.beginPath(); g.arc(0, -r * 0.45, r * 0.32, 0, TAU); g.fill();
        g.beginPath(); g.ellipse(0, r * 0.55, r * 0.65, r * 0.55, 0, Math.PI, 0); g.fill();
        g.strokeStyle = '#9aa6c8'; g.lineWidth = r * 0.16; g.beginPath(); g.moveTo(-r * 0.5, r * 0.2); g.lineTo(-r * 0.8, -r * 0.6); g.moveTo(r * 0.5, r * 0.2); g.lineTo(r * 0.8, -r * 0.6); g.stroke(); break;
      case 'finale':
        g.lineWidth = r * 0.14;
        for (let k = 0; k < 8; k++) { const a = k / 8 * TAU; g.strokeStyle = P[k]; g.beginPath(); g.moveTo(Math.cos(a) * r * 0.3, Math.sin(a) * r * 0.3); g.lineTo(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9); g.stroke(); }
        break;
    }
  }
  function heartIcon(g, r, col) {
    g.fillStyle = col;
    g.beginPath(); g.moveTo(0, r * 0.85);
    g.bezierCurveTo(-r * 1.2, 0, -r * 0.6, -r * 0.95, 0, -r * 0.35);
    g.bezierCurveTo(r * 0.6, -r * 0.95, r * 1.2, 0, 0, r * 0.85);
    g.fill();
  }

  // ---------------------------------------------------------------- 状態の復元（回転・リサイズ時）
  function restoreState() {
    pending.length = 0; active.length = 0; numUp = 0; evq.length = 0; flyers.length = 0; frozen = false;
    if (phase === 'snow' || phase === 'finale') resetToIdle();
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
    layoutCloud();
    buildBadge();
    fgUp.length = 0;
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
    startsThisFrame = 0; fallsNow = 0;
    checkHolds();
    update(dt);
    processEv();
    processPending();
    processActive(dt);
    ambient(dt);
    updateLeader(dt);
    updateFx(dt);
    updateFx2(dt);
    updateFlyers(dt);
    applyShake();
    drawStrip();
    drawFx();
    updateBadges();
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
    tapNorm: function (nx, ny) { const s = normToScreen(nx, ny); tapAt(s.x, s.y); },
    get cnt() { recount(); return Object.assign({}, cnt); },
    get found() { return Object.keys(found); },
    get flyers() { return flyers.length; },
    get grade() { return grade; },
    get goldCount() { return goldCount; },
    get flipped() { return flipped; },
    get frozen() { return frozen; },
    get transEnd() { return transEndT; },
    get beatOK() { return beatOK(); },
    // 画面上の位置（CSSピクセル）: テストで本物のポインター操作をするため
    pos: function (what, a, b) {
      let x = 0, y = 0;
      if (what === 'leader') { x = G.ldX; y = G.ldY - G.ldS * 0.6; }
      else if (what === 'cloud') { x = cloud.x; y = cloud.y; }
      else if (what === 'cell') { const c = cells[a * COLS + b]; x = c.x + crOX + c.w / 2; y = c.y + crOY + c.h / 2; }
      else if (what === 'norm') { const s = normToScreen(a, b); x = s.x; y = s.y; }
      else if (what === 'fg') { const h = G.fgHeads[a]; x = h[0]; y = h[1]; }
      else if (what === 'flyer') { const f = flyers.find(function (q) { return q.mode === 0; }); if (!f) return null; x = f.x; y = f.y; }
      return { x: x / DPR, y: y / DPR };
    },
    resetFound: function () { found = {}; try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* なし */ } badgeDirty = true; },
  };
})();
