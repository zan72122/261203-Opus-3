'use strict';
/* f71 回転舞台 — 劇場の回り舞台を Canvas 2D だけで再現する。
   座標はメートル。x 右、y 上、z 奥（客席→舞台）。観客の目は (0,5,-17)。
   画面は鉛直な投影面なので、鉛直な線は鉛直のまま映る。 */
(function () {
  const cv = document.getElementById('c');
  let ctx = cv.getContext('2d', { alpha: false });
  const Q = new URLSearchParams(location.search);
  const MANUAL = Q.has('manual');
  const PI = Math.PI, TAU = PI * 2;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const lerp = (a, b, t) => a + (b - a) * t;
  const sm = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
  const easeIO = t => t <= 0 ? 0 : t >= 1 ? 1 : 0.5 - 0.5 * Math.cos(PI * t);

  // ---------------- 世界 ----------------
  const CAM = { x: 0, y: 5, z: -17 };
  const DC = { x: 0, z: 5.6 }, DR = 5.3;
  const OPW = 7.0, OPH = 7.2;               // 額縁（プロセニアム）開口
  const CYCZ = 11.2;
  const lipZ = x => -0.9 - 0.9 * (1 - (x / 7.4) * (x / 7.4));
  const MAXPX = 2.5e6;

  let W = 0, H = 0, SC = 1, F = 1, CX = 0, HY = 0, capSC = 2;
  let PX = 0, PY = 0, WX = 0, WZ = 0, CT = 1, ST = 0, theta = 0, camLx = 0, camLz = -22.6;
  function P(x, y, z) { const k = F / (z - CAM.z); PX = CX + (x - CAM.x) * k; PY = HY - (y - CAM.y) * k; return k; }
  function PL(lx, y, lz) { WX = DC.x + lx * CT + lz * ST; WZ = DC.z - lx * ST + lz * CT; return P(WX, y, WZ); }
  function setTheta(t) {
    theta = t; CT = Math.cos(t); ST = Math.sin(t);
    const dx = CAM.x - DC.x, dz = CAM.z - DC.z;
    camLx = dx * CT - dz * ST; camLz = dx * ST + dz * CT;
  }
  setTheta(0);

  // ---------------- 状態 ----------------
  const AUTO_START = 20;                      // 幕が開いてから触らなければ自動で回り始める（秒）
  const LV = [0, 0.38, 0.62, 0.95, 1.4, 2.0, 2.7];   // 拍子木の段ごとのモーターの速さ（rad/s）
  const PAINTS = ['street', 'night', 'sea', 'snow', 'candy'];
  const S = {
    t: 0, phase: 'curtain', curtain: 0, curtTgt: 1, queued: false, idle: 0, firstShow: true, turned: false,
    th: 0, omega: 0, alpha: 0, wPrev: 0, level: 0, fT: 0, lastTap: -9, rhythm: 0, decayT: 0, stopMode: false,
    heat: 0, hot: false, puffT: 0, warnT: 0,
    grab: null, turn: null, restT: 0, pres: null, lastPres: null,
    paint: [0, 1], roll: [null, null], day: 0,
    rewT: 0, rewChirp: 0, harpAcc: 0, harpI: 4, spinT: 0,
    show: { great: 0, mis: 0, fail: 0 }, end: null, detent: false, wig: 0
  };
  const L = {
    wash: [1, 0.93, 0.82], cycT: [0.33, 0.52, 0.78], cycB: [0.98, 0.72, 0.45],
    sun: 1, lamps: 1, spot: 0, pal: 0, stars: 0, foot: 0.75, house: 1, hint: 0, rew: 0, heat: 0
  };
  const LS = {
    street: { wash: [1.0, 0.93, 0.82], cycT: [0.3, 0.48, 0.76], cycB: [0.96, 0.7, 0.45], sun: 1, lamps: 1, spot: 0, pal: 0, stars: 0, foot: 0.75 },
    morning: { wash: [1.0, 0.97, 0.93], cycT: [0.42, 0.64, 0.92], cycB: [0.98, 0.86, 0.8], sun: 0.6, lamps: 0, spot: 0, pal: 0, stars: 0, foot: 0.7 },
    change: { wash: [0.42, 0.48, 0.74], cycT: [0.05, 0.08, 0.24], cycB: [0.16, 0.2, 0.42], sun: 0, lamps: 0.85, spot: 0, pal: 0, stars: 0.25, foot: 0.25 },
    dark: { wash: [0.17, 0.18, 0.3], cycT: [0.03, 0.04, 0.14], cycB: [0.08, 0.08, 0.22], sun: 0, lamps: 0.5, spot: 0, pal: 0, stars: 0.4, foot: 0.08 },
    night: { wash: [0.62, 0.62, 0.82], cycT: [0.05, 0.07, 0.24], cycB: [0.3, 0.2, 0.46], sun: 0, lamps: 0.9, spot: 0, pal: 0.3, stars: 0.85, foot: 0.55 },
    palace: { wash: [1.0, 0.91, 0.79], cycT: [0.05, 0.07, 0.24], cycB: [0.36, 0.22, 0.5], sun: 0, lamps: 0.2, spot: 1, pal: 1, stars: 1, foot: 0.85 },
    sea: { wash: [0.86, 0.97, 1.05], cycT: [0.25, 0.58, 0.88], cycB: [0.55, 0.88, 0.96], sun: 0.35, lamps: 0.1, spot: 0, pal: 0.3, stars: 0, foot: 0.7 },
    snow: { wash: [0.92, 0.96, 1.06], cycT: [0.55, 0.64, 0.8], cycB: [0.86, 0.9, 0.97], sun: 0, lamps: 0.7, spot: 0, pal: 0.3, stars: 0, foot: 0.7 },
    candy: { wash: [1.06, 0.9, 1.0], cycT: [0.92, 0.6, 0.8], cycB: [1.0, 0.84, 0.72], sun: 0.3, lamps: 0.3, spot: 0, pal: 0.4, stars: 0.15, foot: 0.75 }
  };
  const tgt = { wash: [0, 0, 0], cycT: [0, 0, 0], cycB: [0, 0, 0] };
  const LK = ['sun', 'lamps', 'spot', 'pal', 'stars', 'foot'];
  function mixState(a, b, t) {
    for (const k of ['wash', 'cycT', 'cycB']) for (let i = 0; i < 3; i++) tgt[k][i] = lerp(a[k][i], b[k][i], t);
    for (const k of LK) tgt[k] = lerp(a[k], b[k], t);
  }
  function mix3(a, wa, b, wb, c, wc) {
    for (const k of ['wash', 'cycT', 'cycB']) for (let i = 0; i < 3; i++) tgt[k][i] = a[k][i] * wa + b[k][i] * wb + c[k][i] * wc;
    for (const k of LK) tgt[k] = a[k] * wa + b[k] * wb + c[k] * wc;
  }
  // 面（0=街側 1=宮殿側）にかかっている絵に合う明かり
  function facePal(f) {
    const p = PAINTS[S.paint[f]];
    if (p === 'street') return S.day % 2 ? LS.morning : LS.street;
    if (p === 'night') return LS.night;
    return LS[p];
  }
  function approach(dt, rates) {
    const kw = 1 - Math.exp(-dt * rates.wash);
    for (const k of ['wash', 'cycT', 'cycB']) for (let i = 0; i < 3; i++) L[k][i] += (tgt[k][i] - L[k][i]) * kw;
    for (const k of ['sun', 'lamps', 'spot', 'pal', 'stars', 'foot']) L[k] += (tgt[k] - L[k]) * (1 - Math.exp(-dt * (rates[k] || rates.def)));
  }

  // ---------------- テクスチャとレイヤー ----------------
  let T = null, ppmBuilt = 0, SPR = null, CURT = null, VEL = null;
  let frameLit = null, frameDim = null, discPath = null, floorLines = null, floorPoly = null, apronPath = null, stageBg = null, bgRect = null, legsPath = null;
  let fr = { opL: 0, opR: 0, opT: 0, opB: 0, valB: 0 };

  function mk(w, h) { return TX.mk(w, h); }
  function free(c) { if (c) { c.width = 1; c.height = 1; } }
  function freeTex(t) { for (const k in t) for (const m of t[k].mips) free(m); }

  function layout() {
    const vw = Math.max(1, window.innerWidth), vh = Math.max(1, window.innerHeight);
    const dpr = window.devicePixelRatio || 1;
    SC = Math.max(0.75, Math.min(dpr, capSC, Math.sqrt(MAXPX / (vw * vh))));
    W = Math.round(vw * SC); H = Math.round(vh * SC);
    cv.width = W; cv.height = H;
    const d0 = -CAM.z;
    const topS = -(8.9 - CAM.y) / d0, botS = (CAM.y + 1.05) / (d0 - 1.8);
    F = Math.min(W * d0 / 15.4, H / (botS - topS));
    CX = W / 2; HY = H / 2 - F * (topS + botS) / 2;
    const ppm = clamp(Math.round(F / 21 / 8) * 8, 40, 136);
    // 解像度を下げた時は作り直さない（ミップがあるので高解像のままで良い）
    if (!T || ppm > ppmBuilt * 1.18 || ppm < ppmBuilt * 0.5) { if (T) freeTex(T); T = TX.build(ppm); ppmBuilt = ppm; }
    if (!SPR) SPR = TX.sprites();
    if (!CURT) CURT = TX.curtainMips(720, 720);
    if (!VEL) VEL = TX.velvet();
    buildStatic();
    buildFrame();
    buildStageBg();
    layoutAud(); layoutHud();
  }

  function buildStatic() {
    discPath = new Path2D();
    for (let i = 0; i <= 96; i++) {
      const a = i / 96 * TAU; P(DC.x + DR * Math.cos(a), 0, DC.z + DR * Math.sin(a));
      if (i === 0) discPath.moveTo(PX, PY); else discPath.lineTo(PX, PY);
    }
    discPath.closePath();
    floorLines = new Path2D();
    for (let x = -10; x <= 10.01; x += 0.19) {
      P(x, 0, -2.2); floorLines.moveTo(PX, PY); P(x, 0, CYCZ); floorLines.lineTo(PX, PY);
    }
    for (let z = -2; z < CYCZ; z += 2.4) {
      P(-10, 0, z); floorLines.moveTo(PX, PY); P(10, 0, z); floorLines.lineTo(PX, PY);
    }
    floorPoly = new Path2D();
    P(-11, 0, -2.4); floorPoly.moveTo(PX, PY); P(11, 0, -2.4); floorPoly.lineTo(PX, PY);
    P(11, 0, CYCZ); floorPoly.lineTo(PX, PY); P(-11, 0, CYCZ); floorPoly.lineTo(PX, PY); floorPoly.closePath();
  }

  // 舞台の床と袖幕は動かないので一枚の絵にしておく（照明は毎フレーム乗算）
  function buildStageBg() {
    const x0 = Math.max(0, Math.floor(fr.opL) - 2), x1 = Math.min(W, Math.ceil(fr.opR) + 2);
    P(0, 9, 1.4); const y0 = Math.max(0, Math.floor(Math.min(fr.opT, PY)) - 2);
    const y1 = Math.min(H, Math.ceil(fr.opB + (F / 15.2) * 0.4 * CAM.y / 1) + 2);
    P(0, 0, -2.4); const yb = Math.min(H, Math.ceil(PY) + 2);
    bgRect = [x0, y0, x1 - x0, Math.max(y1, yb) - y0];
    free(stageBg);
    stageBg = mk(bgRect[2], bgRect[3]);
    const g = stageBg.getContext('2d');
    g.translate(-x0, -y0);
    g.fillStyle = '#3a2a1e'; g.fill(floorPoly);
    // 床の板目の濃淡
    for (let x = -10, i = 0; x <= 10; x += 0.19, i++) {
      if (i % 3) continue;
      const a = (Math.sin(i * 12.9898) * 43758.5453) % 1;
      g.fillStyle = 'rgba(' + (a > 0 ? '255,230,200,' + (Math.abs(a) * 0.05).toFixed(3) : '0,0,0,' + (Math.abs(a) * 0.12).toFixed(3)) + ')';
      g.beginPath(); P(x, 0, -2.4); g.moveTo(PX, PY); P(x + 0.19, 0, -2.4); g.lineTo(PX, PY); P(x + 0.19, 0, CYCZ); g.lineTo(PX, PY); P(x, 0, CYCZ); g.lineTo(PX, PY); g.closePath(); g.fill();
    }
    g.strokeStyle = 'rgba(0,0,0,0.38)'; g.lineWidth = Math.max(1, SC); g.stroke(floorLines);
    g.fillStyle = '#e8d24a';
    for (const m of [[-5.8, 1.2], [5.6, 2.1], [-6.0, 7.0], [6.1, 6.3]]) { const k = P(m[0], 0, m[1]); g.fillRect(PX - k * 0.12, PY - k * 0.01, k * 0.24, Math.max(1, k * 0.03)); }
    // 袖幕（黒ビロード）
    legsPath = new Path2D();
    for (const z of [10.1, 7.2, 4.3, 1.4]) {
      for (const sd of [-1, 1]) {
        P(sd * 6.55, 9, z); const xa = PX, ya = PY; P(sd * 11, 0, z); const xb = PX, ybb = PY;
        const l = Math.min(xa, xb), w = Math.abs(xb - xa);
        const gr = g.createLinearGradient(l, 0, l + w, 0);
        for (let i = 0; i <= 16; i++) { const f = 0.5 + 0.5 * Math.sin(i * 1.9 + z); const v = 10 + f * 26 | 0; gr.addColorStop(i / 16, 'rgb(' + v + ',' + (v * 0.82 | 0) + ',' + (v * 0.8 | 0) + ')'); }
        g.fillStyle = gr; g.fillRect(l, ya, w, ybb - ya);
        g.fillStyle = 'rgba(255,220,180,0.05)'; g.fillRect(sd < 0 ? l + w - Math.max(1, w * 0.02) : l, ya, Math.max(1, w * 0.02), ybb - ya);
        legsPath.rect(l, ya, w, ybb - ya);
      }
    }
    // 中央部は透明（ホリゾントが見える）にしたいので、床より上の空間を抜く
    g.globalCompositeOperation = 'destination-out';
    g.beginPath();
    P(-6.55, 9, 10.1); const ax = PX, ay = PY; P(6.55, 0, CYCZ); const bx = PX, byy = PY;
    g.rect(ax, ay - 2000, bx - ax, byy - ay + 2000);
    g.fill();
    g.globalCompositeOperation = 'source-over';
    // 抜いた分のうち手前の袖幕を描き直す
    g.save(); g.beginPath(); g.rect(ax, 0, bx - ax, byy); g.clip();
    for (const z of [10.1, 7.2, 4.3, 1.4]) for (const sd of [-1, 1]) {
      P(sd * 6.55, 9, z); const xa = PX, ya = PY; P(sd * 11, 0, z); const xb = PX, ybb = PY;
      const l = Math.min(xa, xb), w = Math.abs(xb - xa);
      g.fillStyle = '#100c0b'; g.fillRect(l, ya, w, ybb - ya);
    }
    g.restore();
  }

  // ---------------- 額縁・客席（静的レイヤー） ----------------
  function buildFrame() {
    free(frameLit); free(frameDim);
    frameLit = mk(W, H); frameDim = mk(W, H);
    const g = frameLit.getContext('2d');
    const k0 = F / -CAM.z;
    const X = x => CX + x * k0, Y = y => HY - (y - CAM.y) * k0;
    fr.opL = X(-OPW); fr.opR = X(OPW); fr.opT = Y(OPH); fr.opB = Y(0); fr.valB = Y(6.05);
    // 壁
    let gr = g.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, '#2c0a0e'); gr.addColorStop(0.5, '#3d0e13'); gr.addColorStop(1, '#1c0507');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    // ダマスク模様
    g.strokeStyle = 'rgba(210,160,80,0.07)'; g.lineWidth = Math.max(1, k0 * 0.03);
    const step = k0 * 0.55;
    g.beginPath();
    for (let x = -H; x < W + H; x += step) { g.moveTo(x, 0); g.lineTo(x + H, H); g.moveTo(x, 0); g.lineTo(x - H, H); }
    g.stroke();
    g.fillStyle = 'rgba(210,160,80,0.08)';
    for (let x = 0; x < W; x += step) for (let y = 0; y < H; y += step) { g.beginPath(); g.arc(x + step / 2, y, k0 * 0.05, 0, TAU); g.fill(); }
    // 天井
    gr = g.createLinearGradient(0, 0, 0, Y(9.7));
    gr.addColorStop(0, '#080203'); gr.addColorStop(1, 'rgba(8,2,3,0.2)');
    g.fillStyle = gr; g.fillRect(0, 0, W, Math.max(0, Y(9.7)));
    // 付け柱（金）
    for (const s of [-1, 1]) {
      const x0 = X(s * 8.05), x1 = X(s * 8.95), l = Math.min(x0, x1), w = Math.abs(x1 - x0);
      const y0 = Y(9.3), y1 = Y(-1.3);
      gr = g.createLinearGradient(l, 0, l + w, 0);
      gr.addColorStop(0, '#5e3f10'); gr.addColorStop(0.3, '#d7aa48'); gr.addColorStop(0.5, '#fbe7a3'); gr.addColorStop(0.75, '#b98b2f'); gr.addColorStop(1, '#4e340c');
      g.fillStyle = gr; g.fillRect(l, y0, w, y1 - y0);
      g.strokeStyle = 'rgba(70,45,10,0.55)'; g.lineWidth = Math.max(1, k0 * 0.03);
      for (let i = 1; i < 6; i++) { g.beginPath(); g.moveTo(l + w * i / 6, y0 + k0 * 0.5); g.lineTo(l + w * i / 6, y1 - k0 * 0.4); g.stroke(); }
      g.fillStyle = gr; g.fillRect(l - k0 * 0.12, y0 - k0 * 0.35, w + k0 * 0.24, k0 * 0.4);
      g.fillStyle = 'rgba(60,40,10,0.5)'; g.fillRect(l - k0 * 0.12, y0 + k0 * 0.02, w + k0 * 0.24, k0 * 0.05);
    }
    // 額縁（金の多重モールディング）
    const ring = (o, fill) => { g.fillStyle = fill; g.fillRect(X(-OPW - o), Y(OPH + o), X(OPW + o) - X(-OPW - o), Y(0) - Y(OPH + o)); };
    const gh = (a, b) => { const q = g.createLinearGradient(X(-8), Y(8.2), X(8), Y(0)); q.addColorStop(0, a); q.addColorStop(0.5, b); q.addColorStop(1, a); return q; };
    ring(0.9, '#2e1d06');
    ring(0.86, gh('#8c6420', '#e8c66e'));
    ring(0.74, '#5a3d0e');
    ring(0.7, gh('#c79b3c', '#fff0b4'));
    ring(0.62, gh('#a67b26', '#e9c56a'));
    ring(0.3, '#4e340b');
    ring(0.26, gh('#d6ad52', '#fff3c2'));
    ring(0.19, gh('#6e4c14', '#b88a33'));
    ring(0.09, gh('#e0b85c', '#fff6d0'));
    ring(0.05, '#2a1a06');
    // ロゼット
    const ros = (x, y) => {
      const px = X(x), py = Y(y), r = k0 * 0.1;
      const q = g.createRadialGradient(px - r * 0.3, py - r * 0.3, 0, px, py, r);
      q.addColorStop(0, '#fff6cf'); q.addColorStop(0.5, '#d9ae4f'); q.addColorStop(1, '#5d3f0c');
      g.fillStyle = q; g.beginPath(); g.arc(px, py, r, 0, TAU); g.fill();
      g.fillStyle = 'rgba(255,245,200,0.8)';
      for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; g.beginPath(); g.arc(px + Math.cos(a) * r * 0.62, py + Math.sin(a) * r * 0.62, r * 0.18, 0, TAU); g.fill(); }
    };
    for (let y = 0.3; y < OPH + 0.2; y += 0.38) { ros(-OPW - 0.46, y); ros(OPW + 0.46, y); }
    for (let x = -OPW - 0.46; x <= OPW + 0.47; x += 0.38) ros(x, OPH + 0.46);
    // 頂部のカルトゥーシュ（王冠の飾り）
    {
      const cx = X(0), cy = Y(8.55), s = k0;
      const gg = g.createLinearGradient(cx - s, cy - s, cx + s, cy + s);
      gg.addColorStop(0, '#7a5414'); gg.addColorStop(0.4, '#fbe7a1'); gg.addColorStop(0.7, '#c99a35'); gg.addColorStop(1, '#6b4810');
      g.fillStyle = gg;
      g.beginPath();
      g.moveTo(cx - s * 1.6, cy + s * 0.45);
      g.bezierCurveTo(cx - s * 1.5, cy - s * 0.3, cx - s * 0.9, cy - s * 0.2, cx - s * 0.7, cy - s * 0.55);
      g.bezierCurveTo(cx - s * 0.4, cy - s * 1.0, cx + s * 0.4, cy - s * 1.0, cx + s * 0.7, cy - s * 0.55);
      g.bezierCurveTo(cx + s * 0.9, cy - s * 0.2, cx + s * 1.5, cy - s * 0.3, cx + s * 1.6, cy + s * 0.45);
      g.closePath(); g.fill();
      g.fillStyle = '#6e0d16'; g.beginPath(); g.ellipse(cx, cy - s * 0.12, s * 0.42, s * 0.5, 0, 0, TAU); g.fill();
      g.strokeStyle = '#fff0b4'; g.lineWidth = s * 0.06; g.stroke();
      g.fillStyle = gg;
      g.beginPath();
      g.moveTo(cx - s * 0.28, cy + s * 0.12); g.lineTo(cx + s * 0.28, cy + s * 0.12); g.lineTo(cx + s * 0.32, cy - s * 0.2);
      g.lineTo(cx + s * 0.15, cy - s * 0.06); g.lineTo(cx, cy - s * 0.34); g.lineTo(cx - s * 0.15, cy - s * 0.06); g.lineTo(cx - s * 0.32, cy - s * 0.2);
      g.closePath(); g.fill();
      for (const sx of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          g.fillStyle = gg; g.beginPath();
          g.ellipse(cx + sx * s * (2.0 + i * 0.75), cy + s * 0.25, s * 0.42, s * 0.14, sx * 0.25, 0, TAU); g.fill();
        }
      }
    }
    // 縦長画面では客席の天井とシャンデリアが見える
    const crestTop = Y(9.4);
    if (crestTop > H * 0.1) {
      const cxh = CX, s = Math.min(crestTop * 0.5, W * 0.2), cyh = crestTop * 0.5;
      g.strokeStyle = 'rgba(200,160,80,0.35)'; g.lineWidth = Math.max(1, s * 0.015);
      for (let i = 0; i < 8; i++) { const r = s * (1.6 + i * 0.5); g.beginPath(); g.ellipse(cxh, -r * 0.15, r, r * 0.35, 0, 0, PI); g.stroke(); }
      g.strokeStyle = '#8a6a2a'; g.lineWidth = Math.max(1, s * 0.02);
      g.beginPath(); g.moveTo(cxh, 0); g.lineTo(cxh, cyh - s * 0.35); g.stroke();
      const gold = g.createLinearGradient(cxh - s, 0, cxh + s, 0);
      gold.addColorStop(0, '#6b4810'); gold.addColorStop(0.5, '#f5dc8a'); gold.addColorStop(1, '#6b4810');
      g.fillStyle = gold;
      g.beginPath(); g.ellipse(cxh, cyh, s * 0.12, s * 0.3, 0, 0, TAU); g.fill();
      for (const tier of [[0.0, 0.85, 10], [-0.3, 0.55, 7]]) {
        const ty = cyh + tier[0] * s, rr = tier[1] * s;
        g.strokeStyle = gold; g.lineWidth = Math.max(1, s * 0.03);
        g.beginPath(); g.ellipse(cxh, ty, rr, rr * 0.22, 0, 0, TAU); g.stroke();
        for (let i = 0; i < tier[2]; i++) {
          const a = i / tier[2] * TAU, x = cxh + Math.cos(a) * rr, y = ty + Math.sin(a) * rr * 0.22;
          g.fillStyle = 'rgba(255,240,200,0.95)'; g.fillRect(x - s * 0.015, y - s * 0.12, s * 0.03, s * 0.1);
          const q = g.createRadialGradient(x, y - s * 0.15, 0, x, y - s * 0.15, s * 0.16);
          q.addColorStop(0, 'rgba(255,236,170,0.95)'); q.addColorStop(1, 'rgba(255,220,140,0)');
          g.fillStyle = q; g.beginPath(); g.arc(x, y - s * 0.15, s * 0.16, 0, TAU); g.fill();
          g.fillStyle = 'rgba(230,240,255,0.8)'; g.beginPath(); g.arc(x, y + s * 0.07, s * 0.018, 0, TAU); g.fill();
        }
      }
      const q = g.createRadialGradient(cxh, cyh, 0, cxh, cyh, s * 1.6);
      q.addColorStop(0, 'rgba(255,220,150,0.25)'); q.addColorStop(1, 'rgba(255,220,150,0)');
      g.fillStyle = q; g.beginPath(); g.arc(cxh, cyh, s * 1.6, 0, TAU); g.fill();
    }
    // 舞台の前面と奈落・オーケストラピット
    const lipPts = [];
    for (let i = 0; i <= 40; i++) { const x = -7.4 + 14.8 * i / 40; P(x, 0, lipZ(x)); lipPts.push([PX, PY, x]); }
    g.fillStyle = '#0a0304'; g.fillRect(0, Math.min(Y(0), lipPts[0][1]), W, H);
    g.beginPath();
    for (let i = 0; i < lipPts.length; i++) { const p = lipPts[i]; if (i === 0) g.moveTo(p[0], p[1]); else g.lineTo(p[0], p[1]); }
    for (let i = lipPts.length - 1; i >= 0; i--) { const x = lipPts[i][2]; P(x, -1.05, lipZ(x)); g.lineTo(PX, PY); }
    g.closePath();
    gr = g.createLinearGradient(0, lipPts[20][1], 0, lipPts[20][1] + k0 * 1.2);
    gr.addColorStop(0, '#3a2414'); gr.addColorStop(1, '#140a05');
    g.fillStyle = gr; g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = Math.max(1, k0 * 0.025);
    for (let x = -7.0; x <= 7.01; x += 0.7) { P(x, 0, lipZ(x)); const a = PX, b = PY; P(x, -1.05, lipZ(x)); g.beginPath(); g.moveTo(a, b + k0 * 0.08); g.lineTo(PX, PY); g.stroke(); }
    g.strokeStyle = '#c99a3a'; g.lineWidth = Math.max(1.5, k0 * 0.06);
    g.beginPath(); for (let i = 0; i < lipPts.length; i++) { const p = lipPts[i]; if (i === 0) g.moveTo(p[0], p[1] + k0 * 0.03); else g.lineTo(p[0], p[1] + k0 * 0.03); } g.stroke();
    // ピットの手すり（真鍮）
    P(0, -0.25, -3.2); const ry = PY, rk = F / (-3.2 - CAM.z);
    if (ry < H) {
      g.fillStyle = '#12070a'; g.fillRect(0, ry, W, H - ry);
      gr = g.createLinearGradient(0, ry - rk * 0.05, 0, ry + rk * 0.07);
      gr.addColorStop(0, '#5e4416'); gr.addColorStop(0.5, '#f2d68a'); gr.addColorStop(1, '#4a330e');
      g.fillStyle = gr; g.fillRect(0, ry - rk * 0.05, W, rk * 0.11);
      // 客席の背もたれ
      let row = 0;
      for (let z = -4.6; z > -12; z -= 1.0, row++) {
        P(0, -0.15 - row * 0.12, z); const kk = F / (z - CAM.z), sy = PY;
        if (sy > H + kk * 0.2) break;
        if (sy < ry + rk * 0.1) continue;
        const sw = 0.55 * kk;
        for (let x = -12 + (row % 2) * 0.28; x < 12; x += 0.56) {
          const sx = CX + x * kk;
          if (sx < -sw || sx > W + sw) continue;
          g.fillStyle = '#4a0f16'; g.beginPath();
          g.moveTo(sx - sw * 0.45, sy + kk * 0.9); g.lineTo(sx - sw * 0.45, sy + kk * 0.12);
          g.quadraticCurveTo(sx - sw * 0.45, sy, sx - sw * 0.3, sy); g.lineTo(sx + sw * 0.3, sy);
          g.quadraticCurveTo(sx + sw * 0.45, sy, sx + sw * 0.45, sy + kk * 0.12); g.lineTo(sx + sw * 0.45, sy + kk * 0.9); g.closePath(); g.fill();
          g.fillStyle = 'rgba(255,140,120,0.18)'; g.fillRect(sx - sw * 0.3, sy + kk * 0.01, sw * 0.6, kk * 0.05);
        }
      }
    }
    // 開口部を抜く（舞台と前舞台が見える）
    apronPath = new Path2D();
    apronPath.moveTo(X(-OPW), Y(OPH)); apronPath.lineTo(X(OPW), Y(OPH)); apronPath.lineTo(X(OPW), Y(0));
    P(7.4, 0, lipZ(7.4)); apronPath.lineTo(PX, PY);
    for (let i = lipPts.length - 1; i >= 0; i--) apronPath.lineTo(lipPts[i][0], lipPts[i][1]);
    apronPath.lineTo(X(-OPW), Y(0)); apronPath.closePath();
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; g.fill(apronPath); g.globalCompositeOperation = 'source-over';
    // 一文字幕（上のドレープ）
    {
      const xl = X(-OPW) - 1, xr = X(OPW) + 1, yt = Y(OPH) - 1, yb = Y(6.75), sw = (xr - xl) / 5;
      gr = g.createLinearGradient(0, yt, 0, Y(6.2));
      gr.addColorStop(0, '#3e060b'); gr.addColorStop(0.6, '#8d1119'); gr.addColorStop(1, '#b8232c');
      g.fillStyle = gr; g.fillRect(xl, yt, xr - xl, yb - yt);
      for (let i = 0; i < 5; i++) {
        const a = xl + i * sw, b = a + sw, dip = (Y(6.3) - yb);
        g.fillStyle = gr;
        g.beginPath(); g.moveTo(a, yb - 2); g.lineTo(b, yb - 2); g.quadraticCurveTo((a + b) / 2, yb + dip * 2, a, yb - 2); g.fill();
        g.strokeStyle = 'rgba(30,0,4,0.45)'; g.lineWidth = Math.max(1, k0 * 0.04);
        for (let j = 1; j < 4; j++) {
          const yy = yb - (yb - yt) * 0.25 * j / 4;
          g.beginPath(); g.moveTo(a + sw * 0.08, yy); g.quadraticCurveTo((a + b) / 2, yy + dip * 2 * (1 - j * 0.22), b - sw * 0.08, yy); g.stroke();
        }
        g.strokeStyle = 'rgba(255,120,120,0.22)';
        for (let j = 1; j < 4; j++) {
          const yy = yb - (yb - yt) * 0.25 * j / 4 + k0 * 0.06;
          g.beginPath(); g.moveTo(a + sw * 0.1, yy); g.quadraticCurveTo((a + b) / 2, yy + dip * 2 * (1 - j * 0.22), b - sw * 0.1, yy); g.stroke();
        }
        // 金の房飾り
        g.strokeStyle = '#d9ae4f'; g.lineWidth = Math.max(1, k0 * 0.025);
        const n = 60;
        for (let j = 0; j <= n; j++) {
          const t = j / n, x = (1 - t) * (1 - t) * a + 2 * (1 - t) * t * (a + b) / 2 + t * t * b;
          const y = (1 - t) * (1 - t) * (yb - 2) + 2 * (1 - t) * t * (yb + dip * 2) + t * t * (yb - 2);
          g.beginPath(); g.moveTo(x, y - k0 * 0.02); g.lineTo(x, y + k0 * 0.12); g.stroke();
        }
        // タッセル
        if (i > 0) {
          const tx = a, ty = yb;
          g.strokeStyle = '#c99a3a'; g.lineWidth = Math.max(1, k0 * 0.03);
          g.beginPath(); g.moveTo(tx, ty); g.lineTo(tx, ty + k0 * 0.28); g.stroke();
          const tg = g.createLinearGradient(tx - k0 * 0.1, 0, tx + k0 * 0.1, 0);
          tg.addColorStop(0, '#7a5414'); tg.addColorStop(0.5, '#fbe7a1'); tg.addColorStop(1, '#7a5414');
          g.fillStyle = tg; g.beginPath(); g.moveTo(tx, ty + k0 * 0.25); g.lineTo(tx + k0 * 0.1, ty + k0 * 0.55); g.lineTo(tx - k0 * 0.1, ty + k0 * 0.55); g.closePath(); g.fill();
          g.beginPath(); g.arc(tx, ty + k0 * 0.26, k0 * 0.06, 0, TAU); g.fill();
        }
      }
      g.fillStyle = '#d9ae4f'; g.fillRect(xl, yt, xr - xl, Math.max(1, k0 * 0.04));
    }
    // 暗転版（客電が落ちた状態：舞台からの照り返しだけ）
    const d = frameDim.getContext('2d');
    d.drawImage(frameLit, 0, 0);
    d.globalCompositeOperation = 'source-atop';
    d.fillStyle = 'rgba(6,1,3,0.84)'; d.fillRect(0, 0, W, H);
    gr = d.createRadialGradient(CX, fr.opB, 0, CX, fr.opB, W * 0.65);
    gr.addColorStop(0, 'rgba(255,190,130,0.2)'); gr.addColorStop(1, 'rgba(255,190,130,0)');
    d.fillStyle = gr; d.fillRect(0, 0, W, H);
    gr = d.createLinearGradient(0, fr.opT - k0 * 0.2, 0, Y(6.2));
    gr.addColorStop(0, 'rgba(255,120,100,0)'); gr.addColorStop(1, 'rgba(255,140,110,0.22)');
    d.fillStyle = gr; d.fillRect(fr.opL, fr.opT - k0 * 0.2, fr.opR - fr.opL, Y(6.2) - fr.opT + k0 * 0.2);
    d.strokeStyle = 'rgba(255,215,150,0.35)'; d.lineWidth = Math.max(1, k0 * 0.08);
    d.strokeRect(X(-OPW - 0.1), Y(OPH + 0.1), X(OPW + 0.1) - X(-OPW - 0.1), Y(0) - Y(OPH + 0.1));
    d.globalCompositeOperation = 'source-over';
  }

  // ---------------- セット（回り舞台の上のもの） ----------------
  const OB = [];
  function flatAt(cx, cz, ang, w, tex, extra) {
    const dx = Math.cos(ang), dz = Math.sin(ang);
    const o = { k: 'flat', flat: true, tex: tex, ax: cx - dx * w / 2, az: cz - dz * w / 2, bx: cx + dx * w / 2, bz: cz + dz * w / 2, cx: cx, cz: cz };
    o.nx = dz; o.nz = -dx;
    if (extra) for (const k in extra) o[k] = extra[k];
    OB.push(o); return o;
  }
  const PROPS = [];
  function prop(k, x, z, hw, hd, top, extra) {
    const o = {
      k: k, flat: false, cx: x, cz: z, x0: x - hw, x1: x + hw, z0: z - hd, z1: z + hd, top: top,
      hx: x, hz: z, hw: hw, hd: hd, vx: 0, vz: 0, st: 'on', sliding: false, tilt: 0, tiltTgt: 0, tiltV: 0,
      hop: 0, hopV: 0, shake: 0, snow: 0, wx: 0, wz: 0, wvx: 0, wvz: 0, path: [], light: 1, lit: 1, bloom: 1, petOut: 0, taps: 0, tapT: -9, fx: 0, fxT: 0, glowT: 0
    };
    if (extra) for (const kk in extra) o[kk] = extra[kk];
    OB.push(o);
    if (o.grip || o.tall) PROPS.push(o);
    return o;
  }
  function setPos(o, lx, lz) { o.cx = lx; o.cz = lz; o.x0 = lx - o.hw; o.x1 = lx + o.hw; o.z0 = lz - o.hd; o.z1 = lz + o.hd; }
  const DIV = { k: 'div', flat: true, ax: -5, az: 0, bx: 5, bz: 0, nx: 0, nz: -1, cx: 0, cz: 0, h: 7.4 };
  OB.push(DIV);
  const A42 = 42 * PI / 180;
  flatAt(-3.85, -1.25, A42, 2.45, 'houseA');
  flatAt(3.85, -1.25, -A42, 2.45, 'houseB');
  const PAL = flatAt(0, 1.3, PI, 9, 'palace');
  // grip：滑り出す揺れの強さ（m/s²）、tall：背が高く倒れる物（topple：倒れる強さ）
  prop('lamp', -2.3, -2.85, 0.16, 0.16, 3.7, { tall: 1, topple: 9.5 });
  prop('lamp', 2.4, -3.05, 0.16, 0.16, 3.7, { tall: 1, topple: 9.5 });
  prop('bench', 1.35, -1.05, 0.72, 0.26, 0.95, { grip: 5.6, lie: 0.35 });
  prop('barrel', -2.35, -0.95, 0.28, 0.28, 0.82, { grip: 5.4, rolls: 1, lie: PI / 2 });
  prop('barrel', -1.75, -1.45, 0.28, 0.28, 0.82, { grip: 5.4, rolls: 1, lie: PI / 2 });
  prop('crate', 2.45, -0.85, 0.3, 0.3, 0.6, { grip: 5.6, lie: PI / 2 });
  prop('tub', -1.0, -3.75, 0.32, 0.32, 0.95, { grip: 4.0, lie: 1.35, fl: ['#e94a6a', '#ffd23f', '#ffffff'] });
  prop('tub', 0.85, -3.9, 0.32, 0.32, 0.95, { grip: 4.0, lie: 1.35, fl: ['#b05cd6', '#ff7f50', '#ffffff'] });
  prop('stairs', 0, 2.25, 1.5, 0.9, 0.9);
  prop('gpost', -2.1, 2.95, 0.2, 0.2, 2.9, { tall: 1, topple: 10.5 });
  prop('gpost', 2.1, 2.95, 0.2, 0.2, 2.9, { tall: 1, topple: 10.5 });
  prop('topi', -3.5, 2.35, 0.42, 0.42, 2.1, { grip: 4.5, lie: 1.45 });
  prop('topi', 3.5, 2.35, 0.42, 0.42, 2.1, { grip: 4.5, lie: 1.45 });
  // 舞台裏のネズミ（横向きで止めた時だけ出てくる）
  const MOUSE = prop('mouse', 5.0, 0, 0.3, 0.3, 0.9, { hidden: true, mt: 0, mv: 0, ms: 'gone' });
  const HOUSE_A = OB[1], HOUSE_B = OB[2];

  // 平面のどちら側か（法線方向が正）
  function side(f, x, z) { return (x - f.ax) * f.nx + (z - f.az) * f.nz; }
  function flatVs(f, o) {
    const sc = side(f, camLx, camLz);
    let s0, s1, s2 = 0, s3 = 0;
    if (o.flat) { s0 = side(f, o.ax, o.az); s1 = side(f, o.bx, o.bz); s2 = s0; s3 = s1; }
    else { s0 = side(f, o.x0, o.z0); s1 = side(f, o.x1, o.z0); s2 = side(f, o.x0, o.z1); s3 = side(f, o.x1, o.z1); }
    const pos = s0 > 0 && s1 > 0 && s2 > 0 && s3 > 0, neg = s0 < 0 && s1 < 0 && s2 < 0 && s3 < 0;
    if (!pos && !neg) return 0;
    return ((pos ? 1 : -1) * sc > 0) ? -1 : 1;
  }
  function cmp(a, b) {
    if (a.flat) { const r = flatVs(a, b); if (r) return r; }
    if (b.flat) { const r = flatVs(b, a); if (r) return -r; }
    if (!a.flat && !b.flat) {
      const gx = Math.max(b.x0 - a.x1, a.x0 - b.x1), gz = Math.max(b.z0 - a.z1, a.z0 - b.z1);
      if (gx > 0 || gz > 0) {
        if (gx >= gz) {
          if (b.x0 >= a.x1) return camLx > (a.x1 + b.x0) / 2 ? -1 : 1;
          return camLx > (b.x1 + a.x0) / 2 ? 1 : -1;
        } else {
          if (b.z0 >= a.z1) return camLz > (a.z1 + b.z0) / 2 ? -1 : 1;
          return camLz > (b.z1 + a.z0) / 2 ? 1 : -1;
        }
      }
    }
    return a.d > b.d ? -1 : 1;
  }
  const NMAX = 32, adj = new Uint8Array(NMAX * NMAX), indeg = new Int16Array(NMAX), used = new Uint8Array(NMAX);
  const order = [];
  function bboxOf(o) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    const pts = o.flat ? [[o.ax, o.az], [o.bx, o.bz]] : [[o.x0, o.z0], [o.x1, o.z0], [o.x0, o.z1], [o.x1, o.z1]];
    const top = o.flat ? (o.h || T[o.tex].h) : o.top;
    for (const p of pts) {
      const k = PL(p[0], 0, p[1]);
      if (PX < x0) x0 = PX; if (PX > x1) x1 = PX; if (PY > y1) y1 = PY;
      const yt = PY - top * k; if (yt < y0) y0 = yt;
    }
    const k0 = PL(o.cx, 0, o.cz); o.d = WZ;
    if (!o.flat && (o.tilt || o.hop)) {   // 倒れた・跳ねている物は画面上の範囲を広げる
      const ext = top * k0 * Math.abs(Math.sin(o.tilt));
      x0 -= ext; x1 += ext; y0 -= (o.hop || 0) * k0; y1 += 0;
    }
    o.bx0 = x0; o.bx1 = x1; o.by0 = y0; o.by1 = y1;
  }
  const VIS = [];
  function sortObjects() {
    VIS.length = 0;
    for (const o of OB) if (!o.hidden) VIS.push(o);
    const n = VIS.length;
    for (const o of VIS) bboxOf(o);
    adj.fill(0, 0, n * n); indeg.fill(0, 0, n); used.fill(0, 0, n);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = VIS[i], b = VIS[j];
      if (a.bx1 < b.bx0 || b.bx1 < a.bx0 || a.by1 < b.by0 || b.by1 < a.by0) continue;
      if (cmp(a, b) < 0) { adj[i * n + j] = 1; indeg[j]++; } else { adj[j * n + i] = 1; indeg[i]++; }
    }
    order.length = 0;
    for (let s = 0; s < n; s++) {
      let best = -1;
      for (let i = 0; i < n; i++) if (!used[i] && indeg[i] === 0 && (best < 0 || VIS[i].d > VIS[best].d)) best = i;
      if (best < 0) for (let i = 0; i < n; i++) if (!used[i] && (best < 0 || VIS[i].d > VIS[best].d)) best = i;
      used[best] = 1; order.push(VIS[best]);
      for (let j = 0; j < n; j++) if (adj[best * n + j]) indeg[j]--;
    }
  }

  // ---------------- 照明計算 ----------------
  const LIT = [0, 0, 0];
  function lam(nx, ny, nz) {   // ローカル法線 → 正面照明の当たり具合
    const wx = nx * CT + nz * ST, wz = -nx * ST + nz * CT;
    const l1 = Math.max(0, (-0.45 * wx + 0.55 * ny - wz) / 1.227), l2 = Math.max(0, (0.45 * wx + 0.55 * ny - wz) / 1.227);
    return (l1 + l2) * 0.5 / 0.815;
  }
  function shadeCol(r, g, b, s) {
    return 'rgb(' + (clamp(r * s * L.wash[0], 0, 255) | 0) + ',' + (clamp(g * s * L.wash[1], 0, 255) | 0) + ',' + (clamp(b * s * L.wash[2], 0, 255) | 0) + ')';
  }
  function faceS(nx, ny, nz) { return 0.3 + 0.62 * Math.min(1.2, lam(nx, ny, nz) + Math.max(0, ny) * 0.55); }

  // ---------------- 書き割りの描画（縦の短冊で遠近をつける） ----------------
  const SMAX = 180, SXa = new Float32Array(SMAX + 1), SYB = new Float32Array(SMAX + 1), SYT = new Float32Array(SMAX + 1);
  function strips(ax, az, bx, bz, h) {
    // 短冊の数：幅と、左右の高さの差（斜めの時に段差が出ないように）から決める
    const ka = PL(ax, 0, az), xa = PX; const kb = PL(bx, 0, bz), xb = PX;
    const dh = Math.abs(ka - kb) * h;
    const n = clamp(Math.ceil(Math.max(Math.abs(xb - xa) / (22 * SC), dh / (1.2 * SC))), 2, SMAX);
    for (let i = 0; i <= n; i++) {
      const u = i / n, k = PL(ax + (bx - ax) * u, 0, az + (bz - az) * u);
      SXa[i] = PX; SYB[i] = PY; SYT[i] = PY - h * k;
    }
    return n;
  }
  function drawTex(tx, ax, az, bx, bz, nx, nz, mult, vfrac, noLight) {
    const n = strips(ax, az, bx, bz, tx.h);
    const avgA = (SXa[n] - SXa[0]) / tx.cv.width;
    const mip = avgA < 0.3 ? 2 : avgA < 0.62 ? 1 : 0;
    const img = tx.mips[mip], tw = img.width, th = img.height;
    const sh = vfrac == null ? th : Math.max(1, th * vfrac);   // 上から vfrac だけ描く（幕が降りてくる途中）
    for (let i = 0; i < n; i++) {
      const sx0 = tw * i / n, sw = tw / n;
      const x0 = SXa[i], x1 = SXa[i + 1];
      if (x1 <= x0) continue;
      const a = (x1 - x0) / sw, b = (SYT[i + 1] - SYT[i]) / sw;
      const d = ((SYB[i] - SYT[i]) + (SYB[i + 1] - SYT[i + 1])) * 0.5 / th;
      const ext = i < n - 1 ? Math.min(1.2 / a, tw - sx0 - sw) : 0;
      ctx.setTransform(a, b, 0, d, x0 - a * sx0, SYT[i] - b * sx0);
      ctx.drawImage(img, sx0, 0, sw + ext, sh, sx0, 0, sw + ext, sh);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (!noLight) lightTex(tx, ax, az, bx, bz, nx, nz, mult);
  }
  function lightTex(tx, ax, az, bx, bz, nx, nz, mult) {
    // 照明（乗算）
    const s = (0.3 + 0.7 * Math.min(1, lam(nx, 0, nz))) * (mult || 1);
    const r = clamp(L.wash[0] * s, 0, 1), g = clamp(L.wash[1] * s, 0, 1), bb = clamp(L.wash[2] * s, 0, 1);
    if (r < 0.985 || g < 0.985 || bb < 0.985) {
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = 'rgb(' + (r * 255 | 0) + ',' + (g * 255 | 0) + ',' + (bb * 255 | 0) + ')';
      outlinePath(tx, ax, az, bx, bz); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
  }
  function outlinePath(tx, ax, az, bx, bz) {
    ctx.beginPath();
    for (const poly of tx.polys) {
      for (let i = 0; i < poly.length; i++) {
        const u = poly[i][0] / tx.w;
        PL(ax + (bx - ax) * u, poly[i][1], az + (bz - az) * u);
        if (i === 0) ctx.moveTo(PX, PY); else ctx.lineTo(PX, PY);
      }
      ctx.closePath();
    }
  }
  // 書き割りの裏（木枠と布）
  function drawBack(o, tx) {
    const ax = o.ax, az = o.az, bx = o.bx, bz = o.bz;
    const s = 0.22 + 0.5 * lam(-o.nx, 0, -o.nz);
    outlinePath(tx, ax, az, bx, bz);
    ctx.fillStyle = shadeCol(196, 182, 152, s); ctx.fill();
    const k = PL((ax + bx) / 2, 0, (az + bz) / 2);
    ctx.strokeStyle = shadeCol(150, 112, 66, s * 1.1); ctx.lineWidth = Math.max(1, k * 0.08);
    const tops = tx.tops, nT = tops.length - 1, wallTop = Math.min.apply(null, Array.from(tops));
    const pt = (u, y) => { PL(ax + (bx - ax) * u, y, az + (bz - az) * u); };
    ctx.beginPath();
    for (const u of [0.012, 0.5, 0.988]) { const ti = tops[Math.round(u * nT)]; pt(u, 0.03); ctx.moveTo(PX, PY); pt(u, ti - 0.05); ctx.lineTo(PX, PY); }
    for (const y of [0.05, wallTop * 0.4, wallTop * 0.75, wallTop - 0.06]) { pt(0.01, y); ctx.moveTo(PX, PY); pt(0.99, y); ctx.lineTo(PX, PY); }
    pt(0.02, 0.1); ctx.moveTo(PX, PY); pt(0.25, wallTop * 0.4); ctx.lineTo(PX, PY);
    pt(0.98, 0.1); ctx.moveTo(PX, PY); pt(0.75, wallTop * 0.4); ctx.lineTo(PX, PY);
    ctx.stroke();
    // 支木（ジャッキ）と重し
    const len = Math.sqrt((bx - ax) * (bx - ax) + (bz - az) * (bz - az));
    const jn = Math.max(2, Math.round(len / 2.6));
    ctx.beginPath();
    for (let i = 0; i < jn; i++) {
      const u = (i + 0.5) / jn, px = ax + (bx - ax) * u, pz = az + (bz - az) * u;
      const ex = px - o.nx * 1.0, ez = pz - o.nz * 1.0;
      const hh = Math.min(2.4, wallTop * 0.6);
      PL(px, hh, pz); ctx.moveTo(PX, PY); PL(ex, 0.02, ez); ctx.lineTo(PX, PY); PL(px, 0.02, pz); ctx.lineTo(PX, PY);
    }
    ctx.stroke();
    ctx.fillStyle = shadeCol(60, 50, 40, s * 1.4);
    for (let i = 0; i < jn; i++) {
      const u = (i + 0.5) / jn, px = ax + (bx - ax) * u - o.nx * 0.85, pz = az + (bz - az) * u - o.nz * 0.85;
      const kk = PL(px, 0.08, pz);
      ctx.beginPath(); ctx.ellipse(PX, PY, kk * 0.2, kk * 0.09, 0, 0, TAU); ctx.fill();
    }
  }

  // ---------------- 立体の小道具 ----------------
  const glows = [];
  function glow(x, y, r, spr, a) { if (a > 0.01 && r > 0.5) glows.push(x, y, r, spr, a); }
  function cyl(lx, lz, r, y0, y1, col, hi, ellTop) {
    const k0 = PL(lx, y0, lz), x = PX, yb = PY; const k1 = P(WX, y1, WZ), yt = PY;
    const D0 = F / k0, rx0 = r * k0, rx1 = r * k1;
    const ry0 = rx0 * (CAM.y - y0) / D0, ry1 = rx1 * (CAM.y - y1) / D0;
    const gr = ctx.createLinearGradient(x - rx0, 0, x + rx0, 0);
    const c0 = shadeCol(col[0], col[1], col[2], 0.45), c1 = shadeCol(col[0], col[1], col[2], hi || 1.05), c2 = shadeCol(col[0], col[1], col[2], 0.62);
    gr.addColorStop(0, c0); gr.addColorStop(0.38, c1); gr.addColorStop(1, c2);
    ctx.fillStyle = gr;
    ctx.beginPath(); ctx.moveTo(x - rx1, yt); ctx.lineTo(x - rx0, yb);
    ctx.ellipse(x, yb, rx0, Math.max(0.1, Math.abs(ry0)), 0, PI, 0, true);
    ctx.lineTo(x + rx1, yt); ctx.closePath(); ctx.fill();
    if (ellTop !== false && y1 < CAM.y) {
      ctx.fillStyle = ellTop || shadeCol(col[0], col[1], col[2], 0.95);
      ctx.beginPath(); ctx.ellipse(x, yt, rx1, Math.max(0.1, ry1), 0, 0, TAU); ctx.fill();
    }
    return { x: x, yb: yb, yt: yt, k: k0, rx: rx1, ry: ry1 };
  }
  function face(pts, n, col, s2) {
    let nx = n[0], ny = n[1], nz = n[2];
    const wx = nx * CT + nz * ST, wz = -nx * ST + nz * CT;
    PL(pts[0][0], pts[0][1], pts[0][2]);
    const vx = CAM.x - WX, vy = CAM.y - pts[0][1], vz = CAM.z - WZ;
    if (wx * vx + ny * vy + wz * vz <= 0) return false;
    ctx.fillStyle = shadeCol(col[0], col[1], col[2], faceS(nx, ny, nz) * (s2 || 1));
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) { PL(pts[i][0], pts[i][1], pts[i][2]); if (i === 0) ctx.moveTo(PX, PY); else ctx.lineTo(PX, PY); }
    ctx.closePath(); ctx.fill();
    return true;
  }
  function boxFaces(x0, x1, y0, y1, z0, z1, col, list) {
    list.push({ p: [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], n: [0, 1, 0], c: col, d: 0 });
    list.push({ p: [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], n: [0, 0, -1], c: col });
    list.push({ p: [[x0, y0, z1], [x0, y1, z1], [x1, y1, z1], [x1, y0, z1]], n: [0, 0, 1], c: col });
    list.push({ p: [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]], n: [-1, 0, 0], c: col });
    list.push({ p: [[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], n: [1, 0, 0], c: col });
  }
  function drawFaces(list) {
    for (const f of list) {
      let sx = 0, sz = 0;
      for (const p of f.p) { sx += p[0]; sz += p[2]; }
      PL(sx / f.p.length, 0, sz / f.p.length); f.d = WZ;
    }
    list.sort((a, b) => b.d - a.d);
    for (const f of list) { if (face(f.p, f.n, f.c, f.s) && f.after) f.after(f); }
  }
  // 階段（宮殿）
  const STAIR = (function () {
    const L0 = [];
    const n = 5, rise = 0.18, tread = 0.36, zb = 1.35, zf = 3.15, hw = 1.5, cw = 0.55;
    const marble = [236, 228, 214], carpet = [168, 22, 34];
    for (let i = n - 1; i >= 0; i--) {
      const y1 = (i + 1) * rise, zFront = zf - i * tread, zNext = zf - (i + 1) * tread;
      L0.push({ p: [[-hw, y1, zNext], [hw, y1, zNext], [hw, y1, zFront], [-hw, y1, zFront]], n: [0, 1, 0], c: marble, cp: [[-cw, y1, zNext], [cw, y1, zNext], [cw, y1, zFront], [-cw, y1, zFront]] });
      L0.push({ p: [[-hw, i * rise, zFront], [-hw, y1, zFront], [hw, y1, zFront], [hw, i * rise, zFront]], n: [0, 0, 1], c: marble, s: 0.9, cp: [[-cw, i * rise, zFront], [-cw, y1, zFront], [cw, y1, zFront], [cw, i * rise, zFront]], edge: [[-hw, y1, zFront], [hw, y1, zFront]] });
    }
    for (const sx of [-1, 1]) {
      const pr = [];
      pr.push([sx * hw, 0, zb]); pr.push([sx * hw, 0, zf]);
      for (let i = 0; i < n; i++) { const zFront = zf - i * tread; pr.push([sx * hw, (i + 1) * rise, zFront]); pr.push([sx * hw, (i + 1) * rise, zFront - tread]); }
      pr.push([sx * hw, n * rise, zb]);
      L0.push({ p: sx > 0 ? pr : pr.slice().reverse(), n: [sx, 0, 0], c: [222, 212, 196], s: 0.95, side: true });
    }
    L0.push({ p: [[hw, 0, zb], [-hw, 0, zb], [-hw, n * rise, zb], [hw, n * rise, zb]], n: [0, 0, -1], c: [200, 190, 172] });
    for (const f of L0) {
      if (f.cp) f.after = (ff) => {
        ctx.fillStyle = shadeCol(carpet[0], carpet[1], carpet[2], faceS(ff.n[0], ff.n[1], ff.n[2]) * (ff.n[1] > 0 ? 1 : 0.8));
        ctx.beginPath(); for (let i = 0; i < 4; i++) { PL(ff.cp[i][0], ff.cp[i][1], ff.cp[i][2]); if (i === 0) ctx.moveTo(PX, PY); else ctx.lineTo(PX, PY); } ctx.closePath(); ctx.fill();
        if (ff.edge) {
          const k = PL(ff.edge[0][0], ff.edge[0][1], ff.edge[0][2]); ctx.strokeStyle = shadeCol(230, 190, 90, 1.1); ctx.lineWidth = Math.max(1, k * 0.025);
          ctx.beginPath(); ctx.moveTo(PX, PY); PL(ff.edge[1][0], ff.edge[1][1], ff.edge[1][2]); ctx.lineTo(PX, PY); ctx.stroke();
        }
      };
    }
    return L0;
  })();

  function drawProp(o) {
    const k = o.k;
    if (k === 'lamp') {
      const kk = PL(o.cx, 0, o.cz), x = PX, yb = PY, w = v => v * kk;
      const iron = [44, 62, 54];
      ctx.fillStyle = shadeCol(iron[0], iron[1], iron[2], 0.9);
      ctx.beginPath(); ctx.moveTo(x - w(0.14), yb); ctx.lineTo(x + w(0.14), yb); ctx.lineTo(x + w(0.06), yb - w(0.6)); ctx.lineTo(x - w(0.06), yb - w(0.6)); ctx.closePath(); ctx.fill();
      ctx.fillRect(x - w(0.04), yb - w(3.05), w(0.08), w(2.5));
      ctx.fillStyle = shadeCol(120, 150, 135, 0.9); ctx.fillRect(x - w(0.025), yb - w(3.0), w(0.018), w(2.4));
      ctx.fillStyle = shadeCol(iron[0], iron[1], iron[2], 0.9);
      ctx.fillRect(x - w(0.2), yb - w(3.08), w(0.4), w(0.05));
      const ly = yb - w(3.1), on = clamp(L.lamps * Math.min(1, o.lit) + (o.lit > 1 ? 0.6 : 0), 0, 1.4);
      ctx.fillStyle = 'rgb(' + (lerp(90, 255, on) | 0) + ',' + (lerp(90, 222, on) | 0) + ',' + (lerp(80, 150, on) | 0) + ')';
      ctx.beginPath(); ctx.moveTo(x - w(0.11), ly); ctx.lineTo(x + w(0.11), ly); ctx.lineTo(x + w(0.17), ly - w(0.42)); ctx.lineTo(x - w(0.17), ly - w(0.42)); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = shadeCol(iron[0], iron[1], iron[2], 0.8); ctx.lineWidth = Math.max(1, w(0.025));
      ctx.beginPath(); ctx.moveTo(x, ly); ctx.lineTo(x, ly - w(0.42)); ctx.stroke();
      ctx.fillStyle = shadeCol(iron[0], iron[1], iron[2], 0.9);
      ctx.beginPath(); ctx.moveTo(x - w(0.22), ly - w(0.42)); ctx.lineTo(x + w(0.22), ly - w(0.42)); ctx.lineTo(x, ly - w(0.62)); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.arc(x, ly - w(0.64), w(0.035), 0, TAU); ctx.fill();
      glow(x, ly - w(0.21), w(1.1), SPR.warm, 0.75 * on);
    } else if (k === 'gpost') {
      const kk = PL(o.cx, 0, o.cz), x = PX, yb = PY, w = v => v * kk;
      ctx.fillStyle = shadeCol(236, 228, 214, 0.95); ctx.fillRect(x - w(0.17), yb - w(0.55), w(0.34), w(0.55));
      ctx.fillStyle = shadeCol(200, 190, 170, 0.95); ctx.fillRect(x - w(0.2), yb - w(0.62), w(0.4), w(0.08));
      const gg = ctx.createLinearGradient(x - w(0.06), 0, x + w(0.06), 0);
      gg.addColorStop(0, shadeCol(120, 84, 20, 1)); gg.addColorStop(0.45, shadeCol(255, 236, 160, 1.05)); gg.addColorStop(1, shadeCol(140, 98, 26, 1));
      ctx.fillStyle = gg; ctx.fillRect(x - w(0.055), yb - w(2.4), w(0.11), w(1.8));
      ctx.beginPath(); ctx.arc(x, yb - w(1.1), w(0.09), 0, TAU); ctx.fill();
      // 腕と球
      const globes = [[-0.3, 2.5], [0.3, 2.5], [0, 2.7]];
      ctx.strokeStyle = gg; ctx.lineWidth = Math.max(1, w(0.035));
      ctx.beginPath();
      for (const gp of globes) { PL(o.cx, 2.35, o.cz); ctx.moveTo(PX, PY); PL(o.cx + gp[0], gp[1] - 0.08, o.cz); ctx.lineTo(PX, PY); }
      ctx.stroke();
      const on = (0.45 + 0.55 * L.pal) * Math.min(1, o.lit) + (o.lit > 1 ? 0.5 : 0);
      for (const gp of globes) {
        const k2 = PL(o.cx + gp[0], gp[1], o.cz);
        ctx.fillStyle = 'rgb(' + (lerp(170, 255, on) | 0) + ',' + (lerp(165, 248, on) | 0) + ',' + (lerp(150, 225, on) | 0) + ')';
        ctx.beginPath(); ctx.arc(PX, PY, k2 * 0.11, 0, TAU); ctx.fill();
        glow(PX, PY, k2 * 0.42, SPR.white, 0.4 * on * (0.3 + 0.7 * L.pal));
      }
    } else if (k === 'topi') {
      cyl(o.cx, o.cz, 0.32, 0, 0.5, [236, 230, 218], 1.1, shadeCol(70, 52, 34, 0.9));
      const kb = PL(o.cx, 0.44, o.cz); ctx.fillStyle = shadeCol(220, 180, 80, 1); ctx.fillRect(PX - kb * 0.325, PY - kb * 0.05, kb * 0.65, kb * 0.05);
      ctx.strokeStyle = shadeCol(90, 60, 30, 0.9); ctx.lineWidth = Math.max(1, kb * 0.05);
      const k1 = PL(o.cx, 0.5, o.cz); ctx.beginPath(); ctx.moveTo(PX, PY); P(WX, 0.75, WZ); ctx.lineTo(PX, PY); ctx.stroke();
      for (const sp of [[1.05, 0.45], [1.72, 0.3]]) {
        const ks = PL(o.cx, sp[0], o.cz), r = ks * sp[1];
        const gr = ctx.createRadialGradient(PX - r * 0.35, PY - r * 0.4, r * 0.05, PX, PY, r);
        gr.addColorStop(0, shadeCol(120, 190, 90, 1.05)); gr.addColorStop(0.6, shadeCol(52, 120, 52, 0.95)); gr.addColorStop(1, shadeCol(24, 64, 30, 0.85));
        ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(PX, PY, r, 0, TAU); ctx.fill();
      }
      const kt = PL(o.cx, 2.05, o.cz); ctx.fillStyle = shadeCol(230, 190, 80, 1.1); ctx.beginPath(); ctx.arc(PX, PY, kt * 0.06, 0, TAU); ctx.fill();
    } else if (k === 'barrel') {
      const c = cyl(o.cx, o.cz, 0.27, 0, 0.8, [140, 92, 52], 1.1, shadeCol(120, 82, 48, 0.9));
      ctx.strokeStyle = shadeCol(50, 45, 40, 0.9); ctx.lineWidth = Math.max(1, c.k * 0.035);
      for (const y of [0.12, 0.42, 0.68]) {
        const kk = PL(o.cx, y, o.cz), rx = kk * 0.275, ry = rx * (CAM.y - y) / (F / kk);
        ctx.beginPath(); ctx.ellipse(PX, PY, rx, ry, 0, PI, 0, true); ctx.stroke();
      }
    } else if (k === 'tub') {
      cyl(o.cx, o.cz, 0.3, 0, 0.45, [170, 88, 60], 1.1, shadeCol(60, 40, 25, 0.9));
      const kk = PL(o.cx, 0.55, o.cz), x = PX, y = PY, r = kk * 0.36;
      ctx.fillStyle = shadeCol(50, 110, 50, 0.95); ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.6, 0, 0, TAU); ctx.fill();
      const R = TX.rng(o.cx * 100 | 0);
      // bloom：0=花がこぼれた 1=ふつう 2〜3=タップで咲きふくらむ
      const nf = Math.round(16 * Math.min(1, o.bloom) + Math.max(0, o.bloom - 1) * 8), fs = 0.15 * (1 + Math.max(0, o.bloom - 1) * 0.28);
      for (let i = 0; i < nf; i++) {
        const a = R() * TAU, d = Math.sqrt(R()) * (0.85 + Math.max(0, o.bloom - 1) * 0.2);
        const c = o.fl[i % 3];
        const cr = parseInt(c.slice(1, 3), 16), cg = parseInt(c.slice(3, 5), 16), cb = parseInt(c.slice(5, 7), 16);
        ctx.fillStyle = shadeCol(cr, cg, cb, 1); ctx.beginPath(); ctx.arc(x + Math.cos(a) * r * d, y + Math.sin(a) * r * 0.55 * d - r * 0.25 - Math.max(0, o.bloom - 1) * r * 0.25 * R(), r * fs, 0, TAU); ctx.fill();
      }
    } else if (k === 'bench') {
      const list = [];
      const x0 = o.cx - 0.7, x1 = o.cx + 0.7, z0 = o.cz - 0.22, z1 = o.cz + 0.22;
      boxFaces(x0, x1, 0.4, 0.46, z0, z1, [150, 100, 58], list);
      boxFaces(x0, x1, 0.55, 0.92, z1 - 0.05, z1, [150, 100, 58], list);
      for (const lx of [x0 + 0.08, x1 - 0.12]) boxFaces(lx, lx + 0.04, 0, 0.4, z0 + 0.04, z1 - 0.02, [40, 44, 40], list);
      drawFaces(list);
      if (o.bird) {   // 背もたれにとまる鳩
        const kb = PL(o.cx + 0.3, 0.98, z1 - 0.03), bx = PX, by = PY, s = kb * (0.55 + 0.45 * Math.min(1, o.birdT * 3));
        const bob = Math.abs(Math.sin(S.t * 2.2)) * s * 0.03;
        ctx.fillStyle = shadeCol(245, 245, 250, 1); ctx.beginPath(); ctx.ellipse(bx, by - s * 0.14 - bob, s * 0.17, s * 0.11, -0.2, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.arc(bx + s * 0.15, by - s * 0.26 - bob, s * 0.08, 0, TAU); ctx.fill();
        ctx.fillStyle = shadeCol(210, 215, 228, 1); ctx.beginPath(); ctx.ellipse(bx - s * 0.03, by - s * 0.15 - bob, s * 0.1, s * 0.06, -0.3, 0, TAU); ctx.fill();
        ctx.fillStyle = shadeCol(255, 160, 60, 1); ctx.beginPath(); ctx.moveTo(bx + s * 0.22, by - s * 0.27 - bob); ctx.lineTo(bx + s * 0.29, by - s * 0.25 - bob); ctx.lineTo(bx + s * 0.22, by - s * 0.23 - bob); ctx.fill();
        ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(bx + s * 0.17, by - s * 0.28 - bob, s * 0.015, 0, TAU); ctx.fill();
      }
    } else if (k === 'crate') {
      const list = [];
      boxFaces(o.cx - 0.3, o.cx + 0.3, 0, 0.6, o.cz - 0.3, o.cz + 0.3, [178, 140, 92], list);
      for (const f of list) f.after = (ff) => {
        const pts = ff.p; ctx.strokeStyle = shadeCol(90, 64, 36, 0.9); const kk = PL(pts[0][0], pts[0][1], pts[0][2]); ctx.lineWidth = Math.max(1, kk * 0.03);
        ctx.beginPath(); for (let i = 0; i < 4; i++) { PL(pts[i][0], pts[i][1], pts[i][2]); if (i === 0) ctx.moveTo(PX, PY); else ctx.lineTo(PX, PY); } ctx.closePath(); ctx.stroke();
        PL(pts[0][0], pts[0][1], pts[0][2]); ctx.beginPath(); ctx.moveTo(PX, PY); PL(pts[2][0], pts[2][1], pts[2][2]); ctx.lineTo(PX, PY); ctx.stroke();
      };
      drawFaces(list);
      if (o.fx && o.fxT < 3.2) {   // びっくり箱：ふたが跳ね、中から何か出てくる
        const kk = PL(o.cx, 0.6, o.cz), x = PX, y = PY, u = o.fxT;
        if (u < 0.7) {
          const ly = y - kk * (0.25 + 0.5 * Math.sin(Math.min(1, u / 0.7) * PI));
          ctx.fillStyle = shadeCol(178, 140, 92, 1.05); ctx.save(); ctx.translate(x + kk * 0.2 * u, ly); ctx.rotate(u * 2.2);
          ctx.fillRect(-kk * 0.32, -kk * 0.05, kk * 0.64, kk * 0.1); ctx.restore();
        }
        if (o.fx === 1) {   // ばねの花
          const ext = (u < 0.25 ? u / 0.25 : 1) * (1 + 0.15 * Math.sin(u * 14) * Math.exp(-u * 2)) * (u > 2.6 ? Math.max(0, (3.2 - u) / 0.6) : 1);
          const top = y - kk * 1.05 * ext;
          ctx.strokeStyle = shadeCol(200, 200, 210, 1.1); ctx.lineWidth = Math.max(1, kk * 0.04);
          ctx.beginPath(); ctx.moveTo(x, y);
          for (let i = 1; i <= 8; i++) ctx.lineTo(x + (i % 2 ? 1 : -1) * kk * 0.1, lerp(y, top, i / 8));
          ctx.stroke();
          for (let i = 0; i < 6; i++) { const a = i / 6 * TAU + u * 2; ctx.fillStyle = shadeCol(255, 120 + i * 20, 170, 1.1); ctx.beginPath(); ctx.arc(x + Math.cos(a) * kk * 0.16, top + Math.sin(a) * kk * 0.16, kk * 0.11, 0, TAU); ctx.fill(); }
          ctx.fillStyle = shadeCol(255, 220, 80, 1.1); ctx.beginPath(); ctx.arc(x, top, kk * 0.12, 0, TAU); ctx.fill();
          ctx.fillStyle = '#3a2a20'; ctx.beginPath(); ctx.arc(x - kk * 0.04, top - kk * 0.02, kk * 0.018, 0, TAU); ctx.arc(x + kk * 0.04, top - kk * 0.02, kk * 0.018, 0, TAU); ctx.fill();
          ctx.strokeStyle = '#3a2a20'; ctx.lineWidth = Math.max(1, kk * 0.015); ctx.beginPath(); ctx.arc(x, top + kk * 0.02, kk * 0.05, 0.3, PI - 0.3); ctx.stroke();
        }
      }
    } else if (k === 'stairs') {
      drawFaces(STAIR);
    } else if (k === 'mouse') {
      drawMouse(o);
    }
  }
  // 小道具の上に積もった雪
  function snowCap(o) {
    if (o.snow < 0.03 || o.k === 'mouse' || o.k === 'stairs') return;
    const h = o.k === 'lamp' ? 3.72 : o.k === 'gpost' ? 2.85 : o.k === 'topi' ? 2.05 : o.top;
    const k = PL(o.cx, h, o.cz), rx = (o.k === 'lamp' ? 0.24 : o.k === 'gpost' ? 0.3 : o.k === 'bench' ? 0.72 : o.hw * 1.05) * k;
    ctx.fillStyle = 'rgba(255,255,255,' + (0.92 * Math.min(1, o.snow)).toFixed(3) + ')';
    ctx.beginPath(); ctx.ellipse(PX, PY - rx * 0.12 * o.snow, rx, rx * (0.22 + 0.2 * o.snow), 0, 0, TAU); ctx.fill();
  }
  // ネズミ（大道具係）。ms: nap=居眠り paint=色ぬり wake=びっくり wave=手をふる run=走っていく
  function drawMouse(o) {
    const k = PL(o.cx, 0, o.cz), x = PX, yb = PY, s = k * (o.msc || 1);
    const t = S.t, st = o.ms;
    let by = 0, lean = 0;
    if (st === 'wake') by = -Math.abs(Math.sin(o.mt * 9)) * 0.25 * s * Math.max(0, 1 - o.mt * 0.8);
    if (st === 'run') by = -Math.abs(Math.sin(o.mt * 14)) * 0.08 * s;
    if (st === 'paint') lean = Math.sin(t * 5) * 0.08;
    if (st === 'nap') lean = 0.25 + Math.sin(t * 1.5) * 0.03;
    if (st === 'bow') lean = 0.6 * Math.sin(Math.min(1, o.mt / 1.1) * PI);   // おじぎ
    const fd = o.mdir || 1;
    ctx.save(); ctx.translate(x, yb + by); ctx.rotate(lean * fd); ctx.scale(fd, 1);
    const fur = shadeCol(150, 140, 150, 1), dark = shadeCol(110, 100, 112, 1), pink = shadeCol(255, 170, 190, 1);
    // しっぽ
    ctx.strokeStyle = pink; ctx.lineWidth = Math.max(1, s * 0.04);
    ctx.beginPath(); ctx.moveTo(-s * 0.25, -s * 0.12); ctx.quadraticCurveTo(-s * 0.6, -s * 0.05 + Math.sin(t * 4) * s * 0.06, -s * 0.55, -s * 0.38); ctx.stroke();
    // 体
    ctx.fillStyle = fur; ctx.beginPath(); ctx.ellipse(0, -s * 0.28, s * 0.27, s * 0.3, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = shadeCol(235, 225, 225, 1); ctx.beginPath(); ctx.ellipse(s * 0.04, -s * 0.24, s * 0.16, s * 0.2, 0, 0, TAU); ctx.fill();
    // 足
    ctx.fillStyle = pink; ctx.beginPath(); ctx.ellipse(-s * 0.12, -s * 0.02, s * 0.09, s * 0.04, 0, 0, TAU); ctx.ellipse(s * 0.14, -s * 0.02, s * 0.09, s * 0.04, 0, 0, TAU); ctx.fill();
    // 頭
    const hy = -s * 0.68;
    ctx.fillStyle = fur;
    for (const ex of [-0.2, 0.2]) { ctx.beginPath(); ctx.arc(ex * s, hy - s * 0.17, s * 0.14, 0, TAU); ctx.fill(); }
    ctx.fillStyle = pink;
    for (const ex of [-0.2, 0.2]) { ctx.beginPath(); ctx.arc(ex * s, hy - s * 0.17, s * 0.085, 0, TAU); ctx.fill(); }
    ctx.fillStyle = fur; ctx.beginPath(); ctx.ellipse(0, hy, s * 0.2, s * 0.17, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(s * 0.12, hy + s * 0.04, s * 0.12, s * 0.08, 0.2, 0, TAU); ctx.fill();
    // はちまき
    ctx.fillStyle = shadeCol(220, 60, 70, 1); ctx.fillRect(-s * 0.2, hy - s * 0.1, s * 0.4, s * 0.05);
    // 目・鼻
    ctx.fillStyle = dark; ctx.strokeStyle = '#2a1e22'; ctx.lineWidth = Math.max(1, s * 0.02);
    if (st === 'nap') { ctx.beginPath(); ctx.arc(-s * 0.05, hy, s * 0.04, 0.2, PI - 0.2); ctx.moveTo(s * 0.13, hy); ctx.arc(s * 0.09, hy, s * 0.04, 0.2, PI - 0.2); ctx.stroke(); }
    else {
      const big = st === 'wake' ? 1.5 : 1;
      ctx.fillStyle = '#1e1418'; ctx.beginPath(); ctx.arc(-s * 0.05, hy - s * 0.01, s * 0.035 * big, 0, TAU); ctx.arc(s * 0.09, hy - s * 0.01, s * 0.035 * big, 0, TAU); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(-s * 0.04, hy - s * 0.025, s * 0.012 * big, 0, TAU); ctx.arc(s * 0.1, hy - s * 0.025, s * 0.012 * big, 0, TAU); ctx.fill();
    }
    ctx.fillStyle = pink; ctx.beginPath(); ctx.arc(s * 0.23, hy + s * 0.04, s * 0.035, 0, TAU); ctx.fill();
    ctx.fillStyle = shadeCol(255, 150, 160, 0.9); ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.arc(-s * 0.1, hy + s * 0.06, s * 0.04, 0, TAU); ctx.fill(); ctx.globalAlpha = 1;
    // ほほえみ
    ctx.strokeStyle = '#4a2a30'; ctx.beginPath(); ctx.arc(s * 0.13, hy + s * 0.07, s * 0.04, 0.3, PI - 0.3); ctx.stroke();
    // ひげ
    ctx.strokeStyle = 'rgba(60,50,55,0.6)'; ctx.lineWidth = Math.max(1, s * 0.01);
    ctx.beginPath(); for (const dy of [-0.02, 0.03]) { ctx.moveTo(s * 0.25, hy + s * (0.04 + dy)); ctx.lineTo(s * 0.42, hy + s * (0.02 + dy * 2)); } ctx.stroke();
    // 手（手をふる・筆）
    const wave = st === 'wave' ? Math.sin(o.mt * 12) * 0.5 : st === 'paint' ? Math.sin(t * 5) * 0.4 : 0;
    ctx.save(); ctx.translate(s * 0.18, -s * 0.42); ctx.rotate(-1.1 + wave + (st === 'wave' ? -0.9 : 0));
    ctx.fillStyle = fur; ctx.beginPath(); ctx.ellipse(s * 0.12, 0, s * 0.13, s * 0.05, 0, 0, TAU); ctx.fill();
    if (st === 'paint') {
      ctx.fillStyle = shadeCol(150, 100, 50, 1); ctx.fillRect(s * 0.2, -s * 0.015, s * 0.25, s * 0.03);
      ctx.fillStyle = ['#ff6b8b', '#ffd23f', '#5ac8fa'][((t * 0.5) | 0) % 3]; ctx.beginPath(); ctx.ellipse(s * 0.48, 0, s * 0.05, s * 0.03, 0, 0, TAU); ctx.fill();
    }
    ctx.restore();
    ctx.restore();
    // 居眠りの泡
    if (st === 'nap') {
      for (let i = 0; i < 3; i++) {
        const u = ((t * 0.5 + i / 3) % 1), r = s * (0.04 + u * 0.08);
        ctx.strokeStyle = 'rgba(220,235,255,' + (0.8 * (1 - u)).toFixed(3) + ')'; ctx.lineWidth = Math.max(1, s * 0.015);
        ctx.beginPath(); ctx.arc(x + fd * s * (0.3 + u * 0.3), yb - s * (0.95 + u * 0.6), r, 0, TAU); ctx.stroke();
      }
    }
    if (st === 'wake' && o.mt < 1.2) {   // びっくりマーク（記号）
      ctx.fillStyle = 'rgba(255,230,120,' + Math.min(1, 2 - o.mt * 1.5).toFixed(3) + ')';
      const ex = x + fd * s * 0.1, ey = yb - s * 1.25;
      ctx.beginPath(); ctx.moveTo(ex - s * 0.05, ey - s * 0.25); ctx.lineTo(ex + s * 0.05, ey - s * 0.25); ctx.lineTo(ex + s * 0.02, ey); ctx.lineTo(ex - s * 0.02, ey); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.arc(ex, ey + s * 0.06, s * 0.035, 0, TAU); ctx.fill();
    }
  }

  // 書き割りの絵（面ごとに差し替えできる）
  function paintTex(i) {
    const name = PAINTS[i];
    if (!T[name]) T[name] = TX.paint(name, Math.max(40, Math.round(ppmBuilt * 0.75 / 8) * 8));
    return T[name];
  }
  function drawDivFace(f) {
    const ax = f ? 5 : -5, bx = -ax, z = f ? 0.15 : -0.15, nz = f ? 1 : -1, mult = f ? 0.95 : 1;
    const tx = paintTex(S.paint[f]), r = S.roll[f];
    if (!r) { drawTex(tx, ax, z, bx, z, 0, nz, mult); }
    else {
      // 新しい幕が上から降りてくる
      const u = clamp(r.t / 0.9, 0, 1), fr = 1 - (1 - u) * (1 - u);
      drawTex(paintTex(r.from), ax, z, bx, z, 0, nz, mult, null, true);
      drawTex(tx, ax, z, bx, z, 0, nz, mult, fr, true);
      lightTex(tx, ax, z, bx, z, 0, nz, mult);
      if (u < 1) {
        const yb = 7.4 * (1 - fr), z2 = z + nz * 0.06;
        const k = PL(ax, yb, z2), x1 = PX, y1 = PY; PL(bx, yb, z2);
        ctx.strokeStyle = shadeCol(120, 84, 40, 1.1); ctx.lineWidth = Math.max(2, k * 0.16); ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(PX, PY); ctx.stroke();
        ctx.strokeStyle = shadeCol(230, 190, 110, 1.1); ctx.lineWidth = Math.max(1, k * 0.05);
        ctx.beginPath(); ctx.moveTo(x1, y1 - k * 0.03); ctx.lineTo(PX, PY - k * 0.03); ctx.stroke(); ctx.lineCap = 'butt';
      }
    }
    // 星空の絵なら星がまたたく
    if (PAINTS[S.paint[f]] === 'night' && L.stars > 0.02) {
      const tn = T.night, t = S.t;
      for (let i = 0; i < tn.stars.length; i++) {
        const st = tn.stars[i], u = st[0] / tn.w;
        if (r && st[1] < 7.4 * (1 - clamp(r.t / 0.9, 0, 1))) continue;
        const tw = 0.5 + 0.5 * Math.sin(t * (1.3 + (i % 7) * 0.37) + i * 2.1);
        const k = PL(ax + (bx - ax) * u, st[1], z);
        glow(PX, PY, k * (0.12 + 0.1 * tw), SPR.star, Math.max(0.35, L.stars) * (0.3 + 0.7 * tw * tw));
      }
    }
  }
  function drawObj(o) {
    if (o.k === 'div') {
      const front = camLz < 0;
      drawDivFace(front ? 0 : 1);
      if (Math.abs(camLx) > 5) {
        const ex = camLx > 0 ? 5 : -5;
        const pts = [[ex, 0, -0.15], [ex, 0, 0.15], [ex, 7.4, 0.15], [ex, 7.4, -0.15]];
        ctx.fillStyle = shadeCol(150, 116, 74, faceS(camLx > 0 ? 1 : -1, 0, 0));
        ctx.beginPath(); for (let i = 0; i < 4; i++) { PL(pts[i][0], pts[i][1], pts[i][2]); if (i === 0) ctx.moveTo(PX, PY); else ctx.lineTo(PX, PY); } ctx.closePath(); ctx.fill();
      }
      return;
    }
    if (o.flat) {
      const tx = T[o.tex];
      const vis = side(o, camLx, camLz) > 0;
      if (vis) drawTex(tx, o.ax, o.az, o.bx, o.bz, o.nx, o.nz);
      else drawBack(o, tx);
      if (vis && o === PAL) palaceFx(tx);
      if (vis && o.glowT > 0) houseGlow(o, tx);
      return;
    }
    // 小道具：跳ねる・倒れる・ゆれる を画面上の変形で表す
    const g0 = glows.length;
    const k = PL(o.cx, 0, o.cz), bx = PX, by = PY;
    const tl = o.tilt, hop = o.hop * k, sh = o.shake * k * Math.sin(S.t * 47 + o.hx * 9);
    if (tl || hop || sh) {
      const lift = o.hw * k * Math.abs(Math.sin(tl));
      const c = Math.cos(tl), sn = Math.sin(tl), px = bx + sh, py = by - lift - hop;
      ctx.setTransform(c, sn, -sn, c, px - c * bx + sn * by, py - sn * bx - c * by);
      drawProp(o); snowCap(o);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      for (let i = g0; i < glows.length; i += 5) {
        const gx = glows[i], gy = glows[i + 1];
        glows[i] = c * gx - sn * gy + px - c * bx + sn * by; glows[i + 1] = sn * gx + c * gy + py - sn * bx - c * by;
      }
    } else { drawProp(o); snowCap(o); }
  }
  // 家の窓がぽっと灯る
  function houseGlow(o, tx) {
    const a = Math.min(1, o.glowT) * Math.min(1, lam(o.nx, 0, o.nz) + 0.2);
    const pts = o === HOUSE_A ? [[0.62, 3.45], [1.78, 3.45], [1.2, 1.2]] : [[0.6, 4.2], [1.65, 4.2], [1.15, 3.15], [0.55, 1.5]];
    for (const p of pts) {
      const u = p[0] / tx.w, k = PL(o.ax + (o.bx - o.ax) * u, p[1], o.az + (o.bz - o.az) * u);
      glow(PX, PY, k * 0.75, SPR.warm, a * 0.8);
    }
  }
  function palaceFx(tx) {
    const facing = Math.min(1, lam(PAL.nx, 0, PAL.nz));
    const a = L.pal * facing;
    if (a < 0.01) return;
    const t = S.t;
    for (const gp of tx.glows) {
      const u = gp[0] / tx.w, k = PL(PAL.ax + (PAL.bx - PAL.ax) * u, gp[1], PAL.az + (PAL.bz - PAL.az) * u);
      glow(PX, PY, k * gp[2] * 1.1, SPR.warm, a * 0.36);
    }
    for (let i = 0; i < tx.sparkles.length; i++) {
      const sp = tx.sparkles[i], u = sp[0] / tx.w;
      const ph = (t * 0.55 + i * 0.618) % 1, tw = Math.max(0, Math.sin(ph * PI)) ** 6;
      if (tw < 0.03) continue;
      const k = PL(PAL.ax + (PAL.bx - PAL.ax) * u, sp[1], PAL.az + (PAL.bz - PAL.az) * u);
      glow(PX, PY, k * (0.2 + 0.28 * tw), SPR.star, a * tw);
    }
  }

  // ---------------- 床と回り舞台 ----------------
  function drawCyc() {
    P(-12, 11, CYCZ); const x0 = Math.max(PX, fr.opL), y0 = Math.max(PY, fr.opT); P(12, 0, CYCZ); const x1 = Math.min(PX, fr.opR), y1 = PY;
    const gr = ctx.createLinearGradient(0, y0, 0, y1);
    const c = (a, m) => 'rgb(' + (a[0] * 255 * m | 0) + ',' + (a[1] * 255 * m | 0) + ',' + (a[2] * 255 * m | 0) + ')';
    gr.addColorStop(0, c(L.cycT, 1)); gr.addColorStop(0.75, c(L.cycB, 0.9)); gr.addColorStop(1, c(L.cycB, 1.15));
    ctx.fillStyle = gr; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    if (L.stars > 0.02) {
      const R = TX.rng(5);
      for (let i = 0; i < 40; i++) {
        const x = -10 + R() * 20, y = 2.5 + R() * 8, ph = R() * 10;
        const k = P(x, y, CYCZ);
        const tw = 0.5 + 0.5 * Math.sin(S.t * (0.8 + R()) + ph);
        glow(PX, PY, k * 0.14, SPR.star, L.stars * tw * 0.8);
      }
    }
  }
  function polyL(pts) {   // ローカル床座標の多角形パス
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) { PL(pts[i][0], 0, pts[i][1]); if (i === 0) ctx.moveTo(PX, PY); else ctx.lineTo(PX, PY); }
    ctx.closePath();
  }
  function drawFloor() {
    ctx.drawImage(stageBg, bgRect[0], bgRect[1]);
    // 回り舞台
    ctx.fillStyle = '#4b3727'; ctx.fill(discPath);
    ctx.save(); ctx.clip(discPath);
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = Math.max(1, SC);
    ctx.beginPath();
    for (let lz = -DR + 0.11; lz < DR; lz += 0.22) {
      const hx = Math.sqrt(Math.max(0, DR * DR - lz * lz)) + 0.1;
      PL(-hx, 0, lz); ctx.moveTo(PX, PY); PL(hx, 0, lz); ctx.lineTo(PX, PY);
    }
    ctx.stroke();
    // 石畳の地がすり（街側）
    polyL([[-4.95, -4.75], [4.95, -4.75], [4.95, -0.15], [-4.95, -0.15]]);
    ctx.fillStyle = '#9a8f80'; ctx.fill();
    polyL([[-4.95, -4.75], [4.95, -4.75], [4.95, -4.35], [-4.95, -4.35]]);
    ctx.fillStyle = '#b7aa95'; ctx.fill();
    ctx.strokeStyle = 'rgba(55,45,38,0.5)'; ctx.lineWidth = Math.max(1, SC * 0.9);
    ctx.beginPath();
    let row = 0;
    for (let lz = -4.35; lz < -0.15; lz += 0.3, row++) {
      PL(-4.95, 0, lz); ctx.moveTo(PX, PY); PL(4.95, 0, lz); ctx.lineTo(PX, PY);
      for (let lx = -4.95 + (row % 2) * 0.22; lx < 4.95; lx += 0.44) { PL(lx, 0, lz); ctx.moveTo(PX, PY); PL(lx, 0, Math.min(-0.15, lz + 0.3)); ctx.lineTo(PX, PY); }
    }
    ctx.stroke();
    // 大理石の市松（宮殿側）
    polyL([[-4.95, 0.15], [4.95, 0.15], [4.95, 4.85], [-4.95, 4.85]]);
    ctx.fillStyle = '#e9e3d6'; ctx.fill();
    ctx.beginPath();
    for (let i = 0; i < 14; i++) for (let j = 0; j < 7; j++) {
      if ((i + j) % 2) continue;
      const x0 = -4.9 + i * 0.7, z0 = 0.15 + j * 0.7;
      PL(x0, 0, z0); ctx.moveTo(PX, PY); PL(x0 + 0.7, 0, z0); ctx.lineTo(PX, PY); PL(x0 + 0.7, 0, z0 + 0.7); ctx.lineTo(PX, PY); PL(x0, 0, z0 + 0.7); ctx.lineTo(PX, PY); ctx.closePath();
    }
    ctx.fillStyle = '#2c3a55'; ctx.fill();
    ctx.strokeStyle = '#c9a24a'; ctx.lineWidth = Math.max(1, SC * 1.5);
    polyL([[-4.95, 0.15], [4.95, 0.15], [4.95, 4.85], [-4.95, 4.85]]); ctx.stroke();
    // 赤い絨毯
    polyL([[-0.62, 3.1], [0.62, 3.1], [0.62, 5.2], [-0.62, 5.2]]);
    ctx.fillStyle = '#a3141f'; ctx.fill();
    ctx.strokeStyle = '#d9ae4f'; ctx.lineWidth = Math.max(1, SC * 1.4);
    ctx.beginPath(); PL(-0.55, 0, 3.1); ctx.moveTo(PX, PY); PL(-0.55, 0, 5.2); ctx.lineTo(PX, PY); PL(0.55, 0, 3.1); ctx.moveTo(PX, PY); PL(0.55, 0, 5.2); ctx.lineTo(PX, PY); ctx.stroke();
    ctx.restore();
    // 盆の継ぎ目
    ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = Math.max(1.5, SC * 2.5); ctx.stroke(discPath);
    ctx.strokeStyle = 'rgba(255,220,170,0.12)'; ctx.lineWidth = Math.max(1, SC * 0.8); ctx.stroke(discPath);
  }
  function floorLight() {
    P(0, 0, CYCZ); const ytop = PY;
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = 'rgb(' + (clamp(L.wash[0] * 0.95, 0, 1) * 255 | 0) + ',' + (clamp(L.wash[1] * 0.95, 0, 1) * 255 | 0) + ',' + (clamp(L.wash[2] * 0.95, 0, 1) * 255 | 0) + ')';
    ctx.fillRect(0, ytop, W, H - ytop);
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, ytop); ctx.clip(); ctx.fill(legsPath); ctx.restore();
    // 舞台の奥と袖は暗く
    const k = P(0, 0, 2), yb = PY;
    const gr = ctx.createLinearGradient(0, ytop, 0, yb);
    gr.addColorStop(0, 'rgb(110,110,120)'); gr.addColorStop(1, 'rgb(255,255,255)');
    ctx.fillStyle = gr; ctx.fillRect(0, ytop, W, yb - ytop);
    ctx.globalCompositeOperation = 'lighter';
    // 明かりのたまり
    const pool = (x, z, r, col, a) => {
      if (a < 0.01) return;
      const kk = P(x, 0, z), rx = r * kk, ry = rx * CAM.y / (F / kk);
      ctx.save(); ctx.translate(PX, PY); ctx.scale(1, ry / rx);
      const g2 = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
      g2.addColorStop(0, 'rgba(' + col + ',' + a.toFixed(3) + ')'); g2.addColorStop(0.6, 'rgba(' + col + ',' + (a * 0.5).toFixed(3) + ')'); g2.addColorStop(1, 'rgba(' + col + ',0)');
      ctx.fillStyle = g2; ctx.fillRect(-rx, -rx, rx * 2, rx * 2); ctx.restore();
    };
    pool(0, 3.2, 6.0, '255,210,150', 0.13 * L.sun);
    pool(-1.6, 3.4, 3.0, '255,200,130', 0.12 * L.sun);
    pool(0, 2.6, 3.0, '255,240,215', 0.22 * L.spot);
    pool(0, 3.0, 6.5, '255,215,170', 0.08 * L.pal);
    ctx.globalCompositeOperation = 'source-over';
  }
  // 大理石の床に映る金の街灯の玉（つや）
  function reflections() {
    const a = 0.35 + 0.65 * L.pal;
    if (camLz < 0.5) return;
    ctx.globalCompositeOperation = 'lighter';
    for (const o of OB) {
      if (o.k !== 'gpost') continue;
      for (const gp of [[-0.3, 2.5], [0.3, 2.5], [0, 2.7]]) {
        const k = PL(o.cx + gp[0], -gp[1], o.cz);
        const r = k * 0.32;
        ctx.globalAlpha = 0.22 * a;
        ctx.drawImage(SPR.white, PX - r * 0.6, PY - r * 1.6, r * 1.2, r * 3.2);
      }
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  function shadows() {
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    for (const o of OB) {
      if (o.hidden || o.k === 'mouse') continue;
      if (o.flat) {
        const ox = o.nx * 0.22, oz = o.nz * 0.22;
        polyL([[o.ax - ox * 0.3, o.az - oz * 0.3], [o.bx - ox * 0.3, o.bz - oz * 0.3], [o.bx - ox * 1.6, o.bz - oz * 1.6], [o.ax - ox * 1.6, o.az - oz * 1.6]]);
        ctx.fill();
        polyL([[o.ax, o.az], [o.bx, o.bz], [o.bx + ox * 0.6, o.bz + oz * 0.6], [o.ax + ox * 0.6, o.az + oz * 0.6]]);
        ctx.fill();
      } else {
        const k = PL(o.cx, 0, o.cz), rx = (o.x1 - o.x0) * 0.62 * k, rz = (o.z1 - o.z0) * 0.62 * k;
        ctx.beginPath(); ctx.ellipse(PX, PY, Math.max(rx, rz) * (o.k === 'stairs' ? 0.8 : 1), Math.max(rx, rz) * CAM.y / (F / k) * (o.k === 'stairs' ? 1.6 : 1), 0, 0, TAU); ctx.fill();
      }
    }
  }

  // ---------------- 光の演出 ----------------
  function drawGlows() {
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < glows.length; i += 5) {
      const x = glows[i], y = glows[i + 1], r = glows[i + 2], spr = glows[i + 3], a = glows[i + 4];
      ctx.globalAlpha = Math.min(1, a);
      ctx.drawImage(spr, x - r, y - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    glows.length = 0;
  }
  function spotTarget() {
    // 正面の決まった位置を照らす。舞台が斜めに止まると、照明係が「あれ？」と探して揺れる
    const srch = S.pres && S.pres.kind === 'crooked' ? Math.sin(S.t * 1.7) * 1.6 + Math.sin(S.t * 0.9) * 0.6 : 0;
    const k = P(srch, 2.25, 4.0);
    return { x: PX, y: PY, r: k * 2.75 * (S.pres && S.pres.kind === 'crooked' ? 0.8 : 1), k: k };
  }
  function drawSpots() {
    if (L.spot < 0.01) return;
    const s = spotTarget();
    const a = L.spot * (0.92 + 0.08 * Math.sin(S.t * 1.7));
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.r);
    g.addColorStop(0, 'rgba(255,248,230,' + (0.2 * a).toFixed(3) + ')');
    g.addColorStop(0.82, 'rgba(255,240,215,' + (0.17 * a).toFixed(3) + ')');
    g.addColorStop(0.92, 'rgba(255,235,205,' + (0.06 * a).toFixed(3) + ')');
    g.addColorStop(1, 'rgba(255,235,205,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, TAU); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  }
  function drawSunBeam() {
    const sun = L.sun;
    if (sun < 0.01) return;
    // 上手奥から差し込む夕日のような光（ホコリが見える）
    ctx.globalCompositeOperation = 'lighter';
    const k1 = P(-8.5, 9.5, 2.5), sx = PX, sy = PY, sr = k1 * 0.6;
    const k2 = P(-1.2, 0, 4.2), tx = PX, ty = PY, tr = k2 * 2.2;
    for (const f of [1, 0.5]) {
      const g = ctx.createLinearGradient(sx, sy, tx, ty);
      g.addColorStop(0, 'rgba(255,210,150,0)');
      g.addColorStop(0.3, 'rgba(255,210,150,' + (0.042 * sun).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(255,200,140,' + (0.012 * sun).toFixed(3) + ')');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(sx - sr * f, sy); ctx.lineTo(sx + sr * f, sy); ctx.lineTo(tx + tr * f, ty); ctx.lineTo(tx - tr * f, ty + tr * 0.1 * f); ctx.closePath(); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  function drawSpotBeams() {
    const spot = L.spot;
    if (spot < 0.01) return;
    ctx.globalCompositeOperation = 'lighter';
    const s = spotTarget();
    for (const sd of [-1, 1]) {
      const sx = CX + sd * W * 0.2, sy = -H * 0.05, sw = W * 0.05;
      const ang = Math.atan2(s.y - sy, s.x - sx), nx = -Math.sin(ang), ny = Math.cos(ang);
      for (const f of [1, 0.66, 0.33]) {
        const g = ctx.createLinearGradient(sx, sy, s.x, s.y);
        g.addColorStop(0, 'rgba(225,232,255,' + (0.03 * spot).toFixed(3) + ')');
        g.addColorStop(1, 'rgba(255,245,225,' + (0.02 * spot).toFixed(3) + ')');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(sx - nx * sw * f, sy - ny * sw * f); ctx.lineTo(sx + nx * sw * f, sy + ny * sw * f);
        ctx.lineTo(s.x + nx * s.r * 0.88 * f, s.y + ny * s.r * 0.88 * f); ctx.lineTo(s.x - nx * s.r * 0.88 * f, s.y - ny * s.r * 0.88 * f);
        ctx.closePath(); ctx.fill();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  // ---------------- 粒子（ほこり・紙吹雪・タップ） ----------------
  const dust = [];
  for (let i = 0; i < 70; i++) dust.push({ t: Math.random(), s: Math.random() * 2 - 1, v: 0.004 + Math.random() * 0.01, ph: Math.random() * TAU, b: Math.random() });
  function drawDust(dt) {
    const sun = L.sun, spot = L.spot;
    if (sun < 0.02 && spot < 0.02) return;
    ctx.globalCompositeOperation = 'lighter';
    const s = spot > 0.02 ? spotTarget() : null;
    const k1 = P(-8.5, 9.5, 2.5), sx = PX, sy = PY; const k2 = P(-1.2, 0, 4.2), tx = PX, ty = PY;
    for (let i = 0; i < dust.length; i++) {
      const d = dust[i];
      d.t += d.v * dt; if (d.t > 1) d.t -= 1;
      d.s += Math.sin(S.t * 0.5 + d.ph) * 0.05 * dt;
      if (d.s > 1) d.s = -1; if (d.s < -1) d.s = 1;
      let x, y, a, r;
      if (s && i % 2 === 0) {
        const sd = i % 4 === 0 ? -1 : 1, bx = CX + sd * W * 0.2, by = -H * 0.05;
        const u = 0.25 + d.t * 0.75;
        x = lerp(bx, s.x, u) + d.s * lerp(W * 0.04, s.r * 0.8, u); y = lerp(by, s.y, u) + d.s * 6;
        a = spot * 0.6; r = 1.4 * SC + d.b * 1.6 * SC;
      } else {
        const u = d.t; x = lerp(sx, tx, u) + d.s * lerp(k1 * 0.6, k2 * 2, u); y = lerp(sy, ty, u) - d.s * k2 * 0.2;
        a = sun * 0.5; r = 1.2 * SC + d.b * 1.4 * SC;
      }
      const tw = 0.4 + 0.6 * Math.max(0, Math.sin(S.t * 1.5 + d.ph * 3));
      ctx.globalAlpha = a * tw;
      ctx.drawImage(SPR.white, x - r * 3, y - r * 3, r * 6, r * 6);
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }
  const conf = [];
  const CONF_COL = [[255, 215, 90], [255, 255, 255], [255, 120, 170], [120, 180, 255], [255, 190, 60], [190, 140, 255]];
  function confetti(n, x0, x1, z0, z1) {
    for (let i = 0; i < n && conf.length < 320; i++) {
      conf.push({
        x: lerp(x0, x1, Math.random()), y: 7.6 + Math.random() * 3.5, z: lerp(z0 == null ? 0.8 : z0, z1 == null ? 7.3 : z1, Math.random()),
        vy: -(0.45 + Math.random() * 0.4), sw: Math.random() * TAU, sws: 1 + Math.random() * 2, spin: Math.random() * TAU, sps: 4 + Math.random() * 8,
        c: CONF_COL[(Math.random() * CONF_COL.length) | 0], life: 0, land: 0
      });
    }
  }
  function stepConf(dt) {
    for (let i = conf.length - 1; i >= 0; i--) {
      const c = conf[i];
      c.life += dt;
      if (S.rewT > 0.2) {   // 巻き戻し：紙吹雪が天井へ帰っていく
        c.y += 2.2 * dt; c.sw -= c.sws * dt; c.spin -= c.sps * dt; c.land = 0; c.life = Math.max(0, c.life - 2 * dt);
        if (c.y > 9.5) conf.splice(i, 1);
        continue;
      }
      if (c.y > 0.01) {
        c.y += c.vy * dt; c.sw += c.sws * dt; c.spin += c.sps * dt;
        c.x += Math.sin(c.sw) * 0.35 * dt;
        if (c.y <= 0.01) { c.y = 0.01; c.land = 0; }
      } else { c.land += dt; }
      if (c.land > 6 || c.life > 30) conf.splice(i, 1);
    }
  }
  function drawConf(front) {
    if (!conf.length) return;
    for (const c of conf) {
      if ((c.z < 0.3) !== !!front) continue;
      const k = P(c.x, c.y, c.z);
      if (PY < -20 || PY > H + 20) continue;
      const fade = c.land > 4 ? 1 - (c.land - 4) / 2 : 1;
      const sz = k * 0.085, sq = c.y > 0.02 ? Math.cos(c.spin) : 0.25;
      const lit = 0.55 + 0.45 * Math.abs(Math.sin(c.spin));
      ctx.globalAlpha = fade;
      ctx.fillStyle = shadeCol(c.c[0], c.c[1], c.c[2], c.y > 0.02 ? lit * 1.15 : 0.8);
      ctx.setTransform(Math.cos(c.sw) * sq, Math.sin(c.sw) * sq, -Math.sin(c.sw) * 0.7, Math.cos(c.sw) * 0.7, PX, PY);
      ctx.fillRect(-sz, -sz * 0.6, sz * 2, sz * 1.2);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
  }
  const taps = [];
  function stepTaps(dt) { for (let i = taps.length - 1; i >= 0; i--) { taps[i].t += dt; if (taps[i].t >= 0.8) taps.splice(i, 1); } }
  function drawTaps() {
    if (!taps.length) return;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = taps.length - 1; i >= 0; i--) {
      const t = taps[i];
      const u = Math.min(0.999, t.t / 0.8);
      const r = (14 + 70 * Math.sqrt(u)) * SC;
      ctx.globalAlpha = (1 - u) * 0.7;
      ctx.strokeStyle = 'rgb(255,226,160)'; ctx.lineWidth = (5 - 4 * u) * SC;
      ctx.beginPath(); ctx.arc(t.x, t.y, r, 0, TAU); ctx.stroke();
      for (let j = 0; j < 6; j++) {
        const a = j / 6 * TAU + t.a, rr = r * 1.15;
        ctx.drawImage(SPR.star, t.x + Math.cos(a) * rr - 10 * SC, t.y + Math.sin(a) * rr - 10 * SC, 20 * SC, 20 * SC);
      }
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }

  // ---------------- 幕・フットライト・額縁 ----------------
  function curtainGap() {   // 幕が閉じている間は隙間だけ描く
    if (S.curtain >= 0.999) return null;
    const k = F / (0.3 - CAM.z), w = lerp(7.2, 1.05, easeIO(S.curtain)) * k;
    return [CX - 7.15 * k + w - 2, CX + 7.15 * k - w + 2, HY + CAM.y * k - 2];
  }
  function drawCurtains() {
    const p = easeIO(S.curtain);
    const wv = lerp(7.2, 1.05, p);
    const k = P(0, 0, 0.3);
    const yTop = HY - (7.5 - CAM.y) * k, yBot = HY + CAM.y * k + k * 0.02;
    const w = wv * k;
    const full = 7.2 * k;
    const ratio = w / full;
    const img = ratio > 0.45 ? CURT[0] : ratio > 0.16 ? CURT[1] : CURT[2];
    const lx = CX - 7.15 * k, rx = CX + 7.15 * k;
    ctx.drawImage(img, lx, yTop, w, yBot - yTop);
    ctx.save(); ctx.translate(rx, 0); ctx.scale(-1, 1); ctx.drawImage(img, 0, yTop, w, yBot - yTop); ctx.restore();
    const b = clamp(0.25 + 0.75 * Math.max(L.house, 0.55 * L.foot + 0.35 * (L.wash[0])), 0, 1);
    if (b < 0.98) {
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = 'rgb(' + (b * 255 | 0) + ',' + (b * 240 | 0) + ',' + (b * 230 | 0) + ')';
      ctx.fillRect(lx, yTop, w, yBot - yTop); ctx.fillRect(rx - w, yTop, w, yBot - yTop);
      ctx.globalCompositeOperation = 'source-over';
    }
    // 幕の内側の縁に落ちる影
    if (p > 0.02) {
      const sw = k * 0.5;
      let g = ctx.createLinearGradient(lx + w, 0, lx + w + sw, 0);
      g.addColorStop(0, 'rgba(0,0,0,0.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(lx + w, yTop, sw, yBot - yTop);
      g = ctx.createLinearGradient(rx - w, 0, rx - w - sw, 0);
      g.addColorStop(0, 'rgba(0,0,0,0.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(rx - w - sw, yTop, sw, yBot - yTop);
    }
  }
  function drawFootlights(glowPass) {
    for (let x = -6.3; x <= 6.31; x += 0.9) {
      const z = lipZ(x) + 0.18, k = P(x, 0.02, z);
      if (!glowPass) {
        ctx.fillStyle = '#1a1410';
        ctx.beginPath(); ctx.ellipse(PX, PY, k * 0.2, k * 0.09, 0, PI, 0, false); ctx.fill();
        ctx.fillStyle = '#5a4a30'; ctx.fillRect(PX - k * 0.2, PY - k * 0.01, k * 0.4, Math.max(1, k * 0.02));
      } else if (L.foot > 0.02) {
        ctx.globalAlpha = L.foot * 0.55;
        const r = k * 0.55; ctx.drawImage(SPR.warm, PX - r, PY - r * 0.9, r * 2, r * 1.4);
      }
    }
    ctx.globalAlpha = 1;
  }
  function drawFrame() {
    const top = Math.ceil(fr.valB) + 1;
    const pieces = [[0, 0, W, top], [0, top, Math.ceil(fr.opL) + 1, H - top], [Math.floor(fr.opR) - 1, top, W - Math.floor(fr.opR) + 1, H - top], [Math.ceil(fr.opL) + 1, Math.floor(fr.opB) - 1, Math.floor(fr.opR) - Math.ceil(fr.opL) - 2, H - Math.floor(fr.opB) + 1]];
    const lit = clamp((L.house - 0.12) / 0.88, 0, 1);
    for (const p of pieces) {
      if (p[2] <= 0 || p[3] <= 0) continue;
      ctx.drawImage(frameDim, p[0], p[1], p[2], p[3], p[0], p[1], p[2], p[3]);
      if (lit > 0.01) { ctx.globalAlpha = lit; ctx.drawImage(frameLit, p[0], p[1], p[2], p[3], p[0], p[1], p[2], p[3]); ctx.globalAlpha = 1; }
    }
  }

  // ---------------- 盆のふちの誘い（タップのヒント） ----------------
  function drawHint() {
    if (L.hint < 0.01) return;
    const t = S.t, pulse = 0.5 + 0.5 * Math.sin(t * 3.2);
    ctx.globalCompositeOperation = 'lighter';
    // 盆の継ぎ目がふわっと光って「ここが回る」と伝える
    ctx.strokeStyle = 'rgba(255,205,110,' + (L.hint * (0.14 + 0.2 * pulse)).toFixed(3) + ')';
    ctx.lineWidth = (5 + 6 * pulse) * SC; ctx.stroke(discPath);
    ctx.strokeStyle = 'rgba(255,240,200,' + (L.hint * (0.3 + 0.3 * pulse)).toFixed(3) + ')';
    ctx.lineWidth = 1.6 * SC; ctx.stroke(discPath);
    // 光の粒が盆のふちを回る
    for (let i = 0; i < 12; i++) {
      const a = -t * 1.35 + i * 0.06 + PI * 0.5;
      const k = P(DC.x + DR * Math.cos(a), 0.03, DC.z + DR * Math.sin(a));
      const f = 1 - i / 12;
      ctx.globalAlpha = L.hint * f * 0.9;
      const r = k * (0.16 + 0.22 * f);
      ctx.drawImage(i === 0 ? SPR.star : SPR.gold, PX - r, PY - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }

  // ---------------- 保存（見つけた結果のメダル・幕の絵・日にち） ----------------
  const SAVE_KEY = 'f71.save.v2';
  const BADGES = ['great', 'good', 'rhythm', 'morning', 'fixed', 'crooked', 'sleepy', 'dizzy', 'fall', 'petals',
    'steam', 'rewind', 'sea', 'snow', 'candy', 'mouseNap', 'mousePaint', 'endBravo', 'endLaugh', 'endOops'];
  const found = {};
  let saveT = 0;
  function load() {
    try {
      if (Q.has('reset')) localStorage.removeItem(SAVE_KEY);
      const d = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
      if (!d) return;
      if (d.found) for (const k in d.found) if (BADGES.indexOf(k) >= 0) found[k] = d.found[k] | 0;
      if (Array.isArray(d.paint) && d.paint.length === 2) S.paint = d.paint.map(v => clamp(v | 0, 0, PAINTS.length - 1));
      if (typeof d.day === 'number') S.day = clamp(d.day | 0, 0, 9999);
    } catch (e) { /* 保存できない環境でも遊べる */ }
  }
  function save() { saveT = 0.6; }
  function flushSave() { try { localStorage.setItem(SAVE_KEY, JSON.stringify({ found: found, paint: S.paint, day: S.day })); } catch (e) { } }
  const flyB = [];   // メダルが額縁の上へ飛んでいく演出
  const bGlow = {};
  function award(id, x, y) {
    if (!found[id]) {
      found[id] = 1;
      if (x == null) { const st = spotTarget(); x = st.x; y = st.y; }
      flyB.push({ id: id, x: x, y: y, t: 0 });
    } else found[id]++;
    save();
  }

  // ---------------- 盆の回転（拍子木＝モーター・手で回す・惰性・止まる位置） ----------------
  function nearestFace(th) { const n = Math.round(th / PI); return { n: n, e: th - n * PI, f: ((n % 2) + 2) % 2 }; }
  function planFace() {
    const need = S.omega > 0 ? S.omega * S.omega / 0.6 : 0;
    let f = (Math.floor(S.th / PI + 1e-6) + 1) * PI;
    while (f - S.th < need + 0.05) f += PI;
    S.fT = f;
  }
  function failEvent() { S.failFlag = true; S.show.fail++; }
  // 拍子木（盆を叩く）。回数と間隔で速さが変わる
  function tapClapper() {
    if (S.phase === 'curtain') { S.queued = true; SND.chime(); return; }
    if (S.phase !== 'play') return;
    if (S.hot) { SND.sputter(); spawnPuff(); return; }
    const dtTap = S.t - S.lastTap; S.lastTap = S.t; S.decayT = 0; S.turned = true;
    if (S.level === 0 || S.omega < -0.05) {
      S.level = 1; S.rhythm = 0; SND.clap(); S.motorDelay = S.omega < -0.05 ? 0 : 0.42;
    } else if (dtTap < 0.36) {              // 連打：どんどん速く
      S.level = Math.min(6, S.level + 1); S.rhythm = 0; SND.tick(S.level);
      S.heat += 0.02 * Math.max(0, S.level - 3);
    } else if (dtTap < 1.35) {              // ゆっくり一定のリズム：客席が手拍子
      S.rhythm++; SND.tick(S.level);
      if (S.rhythm >= 2) { SND.handClap(); S.beatT = S.t; if (S.turn) S.turn.rhythm = Math.max(S.turn.rhythm, S.rhythm); }
      if (S.rhythm === 3) { setAud('clapalong', 12); award('rhythm'); }
    } else { S.rhythm = 0; SND.tick(S.level); }
    planFace();
  }
  function stepMotor(dt) {
    if (S.level <= 0 || S.grab || S.hot) return false;
    if (S.motorDelay > 0) { S.motorDelay -= dt; return true; }
    S.decayT += dt;
    if (S.decayT > 2.6 && S.level > 1) { S.level--; S.decayT = 1.4; }   // 叩かなければ少しずつゆっくりに
    let v = LV[S.level];
    if (S.level <= 2) {
      v = Math.min(v, Math.sqrt(0.6 * Math.max(0, S.fT - S.th)) + 0.012);
      if (S.th >= S.fT - 0.0015 && S.omega < 0.15) { S.th = S.fT; S.omega = 0; S.level = 0; S.stopByMotor = true; return false; }
    } else planFace();
    const acc = S.level >= 4 ? 1.25 : 0.55;
    S.omega += clamp(v - S.omega, -acc * 1.6 * dt, acc * dt);
    if (S.level >= 4) S.heat += (S.level - 3) * 0.04 * dt;
    return true;
  }
  function stepDisc(dt) {
    let driven = false;
    if (S.grab) {
      const g = S.grab;
      // 指のすべり：指と盆の角度の差は小さく保つ（重たい盆は急には止まらない）
      if (g.thF - S.th > 0.08) g.th0 -= g.thF - S.th - 0.08; else if (g.thF - S.th < -0.08) g.th0 -= g.thF - S.th + 0.08;
      g.thF = g.th0 - (g.x - g.x0) / g.kd;
      const a = clamp(60 * (g.thF - S.th) + 15.5 * (g.wF - S.omega), -4.5, 4.5);
      S.omega += a * dt; driven = true;
      g.wF *= Math.exp(-dt * 10);
    } else driven = stepMotor(dt);
    if (!driven) {
      const w = Math.abs(S.omega);
      S.omega -= Math.sign(S.omega) * Math.min(w, (0.2 + 0.12 * w) * dt);
      // 正面の近くでは「カチッ」と止まる位置に吸い寄せられる
      const nf = nearestFace(S.th);
      if (Math.abs(nf.e) < 0.2 && w < 0.3) {
        if (S.turn && S.turn.snapErr < 0) S.turn.snapErr = Math.abs(nf.e);
        S.omega += (-9 * nf.e - 5.5 * S.omega) * dt;
        if (Math.abs(nf.e) < 0.003 && Math.abs(S.omega) < 0.02) {
          if (!S.detent) { S.detent = true; if (S.turn) SND.click(); }
          S.th = nf.n * PI; S.omega = 0;
        }
      } else S.detent = false;
    } else S.detent = false;
    S.omega = clamp(S.omega, -4, 4);
    S.th += S.omega * dt;
    S.alpha += ((S.omega - S.wPrev) / Math.max(dt, 1e-3) - S.alpha) * Math.min(1, dt * 20);
    S.wPrev = S.omega;
  }

  // ---------------- 小道具の物理（滑る・倒れる・落ちる・跳ねて戻る） ----------------
  const FLX = 5.9, FLZ = DC.z + 0.6;   // 落ちた物がとどまる床の範囲
  function toLocal(o) {
    const dX = o.wx - DC.x, dZ = o.wz - DC.z;
    setPos(o, dX * CT - dZ * ST, dX * ST + dZ * CT);
  }
  function displaced(o) { return Math.hypot(o.cx - o.hx, o.cz - o.hz) > 0.3; }
  function fallOff(o) {
    const lx = o.cx, lz = o.cz;
    PL(lx, 0, lz); o.wx = WX; o.wz = WZ;
    const vwx = o.vx * CT + o.vz * ST, vwz = -o.vx * ST + o.vz * CT;
    o.wvx = (vwx + (-lx * ST + lz * CT) * S.omega) * 0.8; o.wvz = (vwz + (-lx * CT - lz * ST) * S.omega) * 0.8;
    o.st = 'floor'; o.sliding = false; o.vx = o.vz = 0; o.path.length = 0;
    o.tiltTgt = (o.wvx >= 0 ? 1 : -1) * (o.lie || PI / 2);
    SND.thunk(o.k === 'barrel' ? 1 : o.k === 'tub' ? 1.3 : 0.8);
    if (o.k === 'tub' && o.bloom > 0.3) spill(o, 14);
    PL(lx, 0.5, lz); award('fall', PX, PY); failEvent();
    if (S.turn) S.turn.fell++;
    if (!S.turn) setAud('oh', 2.5);
  }
  function topple(o, sgn) {
    o.st = 'down'; o.sliding = false; o.tiltTgt = sgn * (o.lie || PI / 2);
    SND.thunk(o.tall ? 0.7 : 1);
    PL(o.cx, 1, o.cz); award('fall', PX, PY); failEvent();
    if (S.turn) S.turn.fell++;
    if (o.k === 'tub' && o.bloom > 0.3) spill(o, 12);
    if (!S.turn) setAud('oh', 2.5);
  }
  function hopHome(o, full) {
    let sx, sz;
    if (o.st === 'floor') { sx = o.wx; sz = o.wz; } else { PL(o.cx, 0, o.cz); sx = WX; sz = WZ; }
    PL(o.hx, 0, o.hz);
    const d = Math.hypot(WX - sx, WZ - sz), lim = 99;   // ひと跳びで元の場所へ（途中で隠れないように）
    o.hopS = [sx, sz]; o.hopFinal = d <= lim; o.hopD = Math.min(d, lim); o.hopT = 0; o.hopDur = 0.4 + 0.12 * Math.min(2.4, o.hopD);
    o.hopTilt0 = o.tilt; o.st = 'hop'; o.sliding = false; o.vx = o.vz = 0; o.wvx = o.wvz = 0;
    o.hopN = Math.min(6, (o.hopN || 0) + 1); SND.boing(o.hopN);
  }
  function stepProps(dt) {
    const w = S.omega, al = S.alpha, rew = S.rewT > 0.2 ? Math.max(0, -S.omega) * dt : 0;
    for (const o of PROPS) {
      if (o.st !== 'hop' && (o.hopV || o.hop > 0)) { o.hopV -= 9.8 * dt; o.hop += o.hopV * dt; if (o.hop <= 0) { o.hop = 0; o.hopV = 0; } }
      o.shake *= Math.exp(-dt * 6);
      if (o.fx) o.fxT += dt;
      if (o.birdT != null) o.birdT += dt;
      if (o.k === 'lamp' || o.k === 'gpost') {
        if (o.light === 2) { o.lit = 0.8 + 0.6 * Math.sin(S.t * 4.5 + o.hx * 1.3); o.partyT -= dt; if (o.partyT <= 0) o.light = 1; }   // ゆっくり明滅（点滅はさせない）
        else o.lit += (o.light - o.lit) * (1 - Math.exp(-dt * 10));
      }
      if (o.st === 'on') {
        if (rew > 0 && displaced(o)) {   // 巻き戻し：ずれた物が元の場所へすべって戻る
          const dx = o.hx - o.cx, dz = o.hz - o.cz, d = Math.hypot(dx, dz), m = Math.min(d, rew * 3);
          setPos(o, o.cx + dx / d * m, o.cz + dz / d * m);
          continue;
        }
        const px = o.cx, pz = o.cz;
        const ax = w * w * px - al * pz * 0.3, az = w * w * pz + al * px * 0.3, am = Math.hypot(ax, az);
        if (am > 2.4) o.shake = Math.max(o.shake, Math.min(0.05, (am - 2.4) * 0.012));
        if (o.tall) {
          const sgn = w >= 0 ? 1 : -1;
          o.tiltTgt = am > 2.6 ? sgn * Math.min(0.45, (am - 2.6) * 0.07) : 0;
          if (am > o.topple) { topple(o, sgn); continue; }
          o.tiltV += (-70 * (o.tilt - o.tiltTgt) - 5 * o.tiltV) * dt; o.tilt += o.tiltV * dt;
          continue;
        }
        if (!o.sliding && am > o.grip) { o.sliding = true; SND.slide(); }
        if (o.sliding) {
          o.vx += (ax - 2 * w * o.vz) * dt; o.vz += (az + 2 * w * o.vx) * dt;
          const sp = Math.hypot(o.vx, o.vz), fr = 3.2 * dt;
          if (sp <= fr) { o.vx = 0; o.vz = 0; if (am < o.grip * 0.85) o.sliding = false; }
          else { o.vx -= o.vx / sp * fr; o.vz -= o.vz / sp * fr; }
          setPos(o, o.cx + o.vx * dt, o.cz + o.vz * dt);
          if (o.k === 'tub' && o.bloom > 0.5 && am > o.grip * 1.25) spill(o, 8);
          if (Math.hypot(o.cx, o.cz) > DR - o.hw * 0.5) { fallOff(o); continue; }
        }
        o.tiltV += (-70 * o.tilt - 6 * o.tiltV) * dt; o.tilt += o.tiltV * dt;
      } else if (o.st === 'down') {
        if (rew > 0) { o.st = 'on'; SND.boing(3); continue; }
        o.tilt += (o.tiltTgt - o.tilt) * (1 - Math.exp(-dt * 9));
      } else if (o.st === 'floor') {
        if (rew > 0) {   // 巻き戻し：通ってきた道を逆にたどって盆へ帰る
          let n = Math.ceil(rew * 60);
          while (n-- > 0 && o.path.length >= 3) { o.tilt = o.path.pop(); o.wz = o.path.pop(); o.wx = o.path.pop(); }
          if (o.path.length < 3) hopHome(o, true);
          continue;
        }
        const sp = Math.hypot(o.wvx, o.wvz);
        if (sp > 0) {
          const fr = (o.rolls ? 0.9 : 3.5) * dt;
          if (sp <= fr) { o.wvx = o.wvz = 0; } else { o.wvx -= o.wvx / sp * fr; o.wvz -= o.wvz / sp * fr; }
          o.wx += o.wvx * dt; o.wz += o.wvz * dt;
          // 舞台の外へは出ない（やさしく跳ね返る）
          // （セットの裏や幕の陰に隠れて見えなくならない範囲にとどまる）
          if (o.wx < -FLX) { o.wx = -FLX; o.wvx = Math.abs(o.wvx) * 0.35; SND.bump(); }
          if (o.wx > FLX) { o.wx = FLX; o.wvx = -Math.abs(o.wvx) * 0.35; SND.bump(); }
          if (o.wz < -0.35) { o.wz = -0.35; o.wvz = Math.abs(o.wvz) * 0.35; }
          if (o.wz > FLZ) { o.wz = FLZ; o.wvz = -Math.abs(o.wvz) * 0.35; }
        }
        // 回る床の上には乗らない
        const dx = o.wx - DC.x, dz = o.wz - DC.z, d = Math.hypot(dx, dz) || 1, m = DR + o.hw + 0.05;
        if (d < m) { o.wx = DC.x + dx / d * m; o.wz = DC.z + dz / d * m; const vr = (o.wvx * dx + o.wvz * dz) / d; if (vr < 0) { o.wvx -= vr * dx / d; o.wvz -= vr * dz / d; } }
        o.tilt += (o.tiltTgt - o.tilt) * (1 - Math.exp(-dt * 8));
        if (sp > 0.02 && o.path.length < 900) o.path.push(o.wx, o.wz, o.tilt);
        toLocal(o);
      } else if (o.st === 'hop') {
        o.hopT += dt; const u = Math.min(1, o.hopT / o.hopDur);
        PL(o.hx, 0, o.hz); const hx = WX, hz = WZ;
        const dx = hx - o.hopS[0], dz = hz - o.hopS[1], d = Math.hypot(dx, dz) || 1;
        const tx = o.hopFinal ? hx : o.hopS[0] + dx / d * o.hopD, tz = o.hopFinal ? hz : o.hopS[1] + dz / d * o.hopD;
        o.wx = lerp(o.hopS[0], tx, u); o.wz = lerp(o.hopS[1], tz, u);
        o.hop = Math.sin(u * PI) * (0.45 + o.hopD * 0.25);
        o.tilt = o.hopTilt0 * (1 - sm(u * 1.4)); o.tiltV = 0;
        toLocal(o);
        if (u >= 1) {
          o.hop = 0;
          if (o.hopFinal) {
            o.st = 'on'; setPos(o, o.hx, o.hz); o.tilt = 0; o.tiltTgt = 0; o.path.length = 0; o.hopN = 0;
            SND.click(); const k = PL(o.hx, 0.6, o.hz); sparkBurst(PX, PY, k, 8);
            if (o.petOut > 0) recallPetals(o);   // 鉢が戻ると、花びらもついてくる
          } else if (Math.hypot(o.cx, o.cz) < DR - o.hw) { o.st = 'on'; o.tiltTgt = 0; }
          else { o.st = 'floor'; o.tiltTgt = 0; o.path.length = 0; }
        }
      } else if (o.st === 'carry') {
        o.hop += (0.6 - o.hop) * (1 - Math.exp(-dt * 12));
        o.tilt += (0 - o.tilt) * (1 - Math.exp(-dt * 8));
        toLocal(o);
      }
    }
  }
  function countFails() {
    let n = 0;
    for (const o of PROPS) {
      if (o.st === 'floor' || o.st === 'down' || o.st === 'hop' || o.st === 'carry') n++;
      else if (displaced(o)) n++;
      if (o.k === 'tub' && o.petOut > 0) n++;
    }
    return n;
  }

  // ---------------- 花びら（こぼれる・掃いて集めると鉢へ戻る） ----------------
  const petalsA = [];
  function spill(o, n) {
    PL(o.cx, 0.9, o.cz); const sx = WX, sz = WZ;
    o.bloom = 0;
    for (let i = 0; i < n && petalsA.length < 90; i++) {
      const a = Math.random() * TAU, v = 1 + Math.random() * 2.2;
      petalsA.push({ x: sx, y: 0.9, z: sz, vx: Math.cos(a) * v + S.omega * 0.6, vy: 1.5 + Math.random() * 2, vz: Math.sin(a) * v, c: o.fl[i % 3], rot: Math.random() * TAU, st: 'fly', tub: o, t: 0 });
      o.petOut++;
    }
    SND.petals(); award('petals'); failEvent();
    if (!S.turn) setAud('oh', 2);
  }
  function recallPetals(o) {
    let n = 0;
    for (const p of petalsA) if (p.tub === o && p.st !== 'ret') { p.st = 'ret'; p.t = -n * 0.03; p.sx = p.x; p.sy = p.y; p.sz = p.z; n++; }
    if (n) SND.petal();
  }
  function collectPetals(wx, wz, r) {
    let n = 0;
    for (const p of petalsA) if (p.st !== 'ret' && Math.hypot(p.x - wx, p.z - wz) < r) { p.st = 'ret'; p.t = 0; p.sx = p.x; p.sy = p.y; p.sz = p.z; n++; }
    if (n) SND.petal();
    return n;
  }
  function stepPetals(dt, dth) {
    const rew = S.rewT > 0.2;
    for (let i = petalsA.length - 1; i >= 0; i--) {
      const p = petalsA[i];
      if (rew && p.st !== 'ret') { p.st = 'ret'; p.t = Math.random() * -0.3; p.sx = p.x; p.sy = p.y; p.sz = p.z; }
      if (p.st === 'fly') {
        p.vy -= 5 * dt; p.vx *= Math.exp(-dt * 1.5); p.vz *= Math.exp(-dt * 1.5);
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += dt * 6;
        p.x = clamp(p.x, -FLX, FLX); p.z = clamp(p.z, -0.4, 9);
        if (p.y <= 0.01) { p.y = 0.01; p.st = 'rest'; }
      } else if (p.st === 'rest') {
        const dx = p.x - DC.x, dz = p.z - DC.z;
        if (dx * dx + dz * dz < DR * DR && dth) {   // 盆の上の花びらは盆と一緒に回る
          const c = Math.cos(-dth), s = Math.sin(-dth);
          p.x = DC.x + dx * c - dz * s; p.z = DC.z + dx * s + dz * c;
        }
      } else if (p.st === 'ret') {
        p.t += dt; const u = clamp(p.t / 0.7, 0, 1);
        if (u <= 0) continue;
        const o = p.tub; PL(o.cx, 0.95, o.cz);
        p.x = lerp(p.sx, WX, u); p.z = lerp(p.sz, WZ, u); p.y = lerp(p.sy, 0.95, u) + Math.sin(u * PI) * 1.2;
        if (u >= 1) {
          petalsA.splice(i, 1); o.petOut = Math.max(0, o.petOut - 1);
          if (o.petOut === 0 && o.st === 'on') { o.bloom = 1; SND.sparkle(); const k = PL(o.cx, 1, o.cz); sparkBurst(PX, PY, k, 6); }
          else o.bloom = Math.min(1, o.bloom + 0.06);
        }
      }
    }
  }
  function drawPetals(resting) {
    for (const p of petalsA) {
      if ((p.st === 'rest') !== resting) continue;
      const k = P(p.x, p.y, p.z), r = k * 0.07;
      ctx.fillStyle = shadeCol(parseInt(p.c.slice(1, 3), 16), parseInt(p.c.slice(3, 5), 16), parseInt(p.c.slice(5, 7), 16), 1);
      ctx.beginPath(); ctx.ellipse(PX, PY, r, r * (p.st === 'rest' ? 0.35 : 0.6), p.rot, 0, TAU); ctx.fill();
    }
  }

  // ---------------- 湯気（モーターが熱くなりすぎた） ----------------
  const puffs = [];
  function spawnPuff(small) {
    const a = -PI / 2 + (Math.random() - 0.5) * 1.8;
    puffs.push({ x: DC.x + DR * Math.cos(a), y: 0.15, z: DC.z + DR * Math.sin(a) - 0.1, r: small ? 0.18 : 0.38 + Math.random() * 0.2, t: 0, life: small ? 1.6 : 4 + Math.random(), small: !!small, ph: Math.random() * TAU });
  }
  function stepHeat(dt) {
    if (S.level < 4 || S.hot) S.heat = Math.max(0, S.heat - (S.hot ? 0.03 : 0.05) * dt);
    if (!S.hot && S.heat >= 1) {
      S.hot = true; S.level = 0; SND.steam();
      for (let i = 0; i < 6; i++) spawnPuff();
      award('steam'); failEvent(); setAud('oh', 3);
    }
    if (S.hot) {
      S.puffT -= dt;
      if (S.puffT <= 0 && puffs.length < 9) { spawnPuff(); S.puffT = 0.55; }
      if (S.heat < 0.3) {
        S.hot = false; S.heat = 0.25; SND.ding();
        const st = P(0, 0.4, 0.3); sparkBurst(PX, PY, st, 12); setAud('clap', 2);
      }
    } else if (S.heat > 0.6) { S.warnT -= dt; if (S.warnT <= 0) { spawnPuff(true); S.warnT = 0.7; } }
    L.heat += ((S.hot ? 1 : clamp((S.heat - 0.4) / 0.6, 0, 1) * 0.6) - L.heat) * (1 - Math.exp(-dt * 3));
    for (let i = puffs.length - 1; i >= 0; i--) {
      const p = puffs[i]; p.t += dt; p.y += 0.32 * dt; p.r += 0.12 * dt; p.x += Math.sin(p.t * 1.3 + p.ph) * 0.08 * dt;
      if (p.t > p.life) puffs.splice(i, 1);
    }
  }
  function popPuff(i) {
    const p = puffs[i], k = P(p.x, p.y, p.z);
    sparkBurst(PX, PY, k, 5); puffs.splice(i, 1);
    S.heat = Math.max(0, S.heat - 0.09); SND.puff();
  }
  function drawPuffs() {
    for (const p of puffs) {
      const k = P(p.x, p.y, p.z), u = p.t / p.life, a = Math.min(1, p.t * 3) * (1 - u) * (p.small ? 0.45 : 0.85), r = p.r * k * (1 + 0.06 * Math.sin(S.t * 4 + p.ph));
      ctx.fillStyle = 'rgba(244,244,250,' + a.toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(PX, PY - r * 0.2, r, 0, TAU); ctx.arc(PX - r * 0.7, PY + r * 0.1, r * 0.7, 0, TAU); ctx.arc(PX + r * 0.7, PY + r * 0.05, r * 0.75, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,' + (a * 0.6).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(PX - r * 0.25, PY - r * 0.45, r * 0.4, 0, TAU); ctx.fill();
    }
  }

  // ---------------- 絵に合わせて舞台に出てくるもの（魚・泡・雪・お菓子・鳥・煙・きらきら） ----------------
  const fish = [], bub = [], flakes = [], sprk = [], hearts = [], birdsA = [], smoke = [], sparks = [];
  const FISH_COL = [[255, 140, 50], [255, 210, 60], [90, 170, 255], [255, 110, 150], [120, 220, 170]];
  const SPRK_COL = ['#ff6b9a', '#ffd23f', '#6bd0ff', '#8be08b', '#ffffff', '#b48bff'];
  function eff(name) {
    let e = 0;
    if (PAINTS[S.paint[0]] === name) e += S.w0 || 0;
    if (PAINTS[S.paint[1]] === name) e += S.w1 || 0;
    return e;
  }
  function sparkBurst(x, y, k, n) {
    for (let i = 0; i < n && sparks.length < 80; i++) {
      const a = Math.random() * TAU, v = (0.8 + Math.random() * 1.6) * k;
      sparks.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - k * 0.6, t: 0, life: 0.6 + Math.random() * 0.4, r: k * (0.12 + Math.random() * 0.1) });
    }
  }
  function spawnBird(x, y, z, dir, up) {
    if (birdsA.length < 8) birdsA.push({ x: x, y: y, z: z, v: dir * (1.6 + Math.random() * 0.6), vy: up || 0, ph: Math.random() * TAU });
  }
  function stepFx(dt) {
    const rv = S.rewT > 0.2 ? -1 : 1;
    const es = eff('sea'), en = eff('snow'), ec = eff('candy');
    const morning = PAINTS[S.paint[0]] === 'street' && S.day % 2 ? S.w0 || 0 : 0;
    // 海：魚が泳ぎ、泡がのぼる
    if (es > 0.4 && fish.length < 6 && Math.random() < dt * 1.2) {
      const d = Math.random() < 0.5 ? 1 : -1;
      fish.push({ x: -7.5 * d, y: 1.2 + Math.random() * 4, z: 1 + Math.random() * 5, v: d * (0.8 + Math.random() * 0.7), c: FISH_COL[(Math.random() * 5) | 0], ph: Math.random() * TAU, s: 0.8 + Math.random() * 0.6, spin: 0 });
    }
    for (let i = fish.length - 1; i >= 0; i--) {
      const f = fish[i]; f.x += f.v * dt * rv; f.ph += dt * 4; f.spin = Math.max(0, f.spin - dt);
      if (Math.abs(f.x) > 8 || (es < 0.1 && Math.random() < dt)) fish.splice(i, 1);
    }
    if (es > 0.3 && bub.length < 30 && Math.random() < dt * 10 * es) bub.push({ x: (Math.random() - 0.5) * 12, y: 0.2, z: 0.5 + Math.random() * 7, r: 0.05 + Math.random() * 0.1, ph: Math.random() * TAU });
    for (let i = bub.length - 1; i >= 0; i--) { const b = bub[i]; b.y += 0.8 * dt * rv; b.ph += dt * 3; if (b.y > 8 || b.y < 0) bub.splice(i, 1); }
    // 雪：ふわふわ降って小道具に積もる
    if (en > 0.3 && flakes.length < 110) { const n = Math.random() < dt * 50 * en ? 1 : 0; for (let i = 0; i < n; i++) flakes.push({ x: (Math.random() - 0.5) * 14, y: 8.5, z: 0 + Math.random() * 8, ph: Math.random() * TAU, r: 0.04 + Math.random() * 0.05 }); }
    for (let i = flakes.length - 1; i >= 0; i--) { const f = flakes[i]; f.y -= 0.65 * dt * rv; f.ph += dt * 1.5; f.x += Math.sin(f.ph) * 0.25 * dt; if (f.y < 0 || f.y > 9) flakes.splice(i, 1); }
    // 巻き戻すと積もった雪が空へ帰っていく（雪の無い所には積もらない）
    const sr = en > 0.5 ? (rv > 0 ? 0.05 * en : -0.18) : -0.06;
    for (const o of PROPS) o.snow = clamp(o.snow + sr * dt, 0, 1);
    S.snowF = clamp((S.snowF || 0) + sr * 0.8 * dt, 0, 1);
    // お菓子：カラースプレーが降り、ハートがのぼる
    if (ec > 0.3 && sprk.length < 60 && Math.random() < dt * 30 * ec) sprk.push({ x: (Math.random() - 0.5) * 13, y: 8.5, z: Math.random() * 8, c: SPRK_COL[(Math.random() * 6) | 0], rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 6 });
    for (let i = sprk.length - 1; i >= 0; i--) { const p = sprk[i]; p.y -= 1.1 * dt * rv; p.rot += p.vr * dt; if (p.y < 0 || p.y > 9) sprk.splice(i, 1); }
    if (ec > 0.4 && hearts.length < 7 && Math.random() < dt * 0.9) hearts.push({ x: (Math.random() - 0.5) * 10, y: 0.3, z: 1 + Math.random() * 5, ph: Math.random() * TAU, s: 0.18 + Math.random() * 0.12 });
    for (let i = hearts.length - 1; i >= 0; i--) { const h = hearts[i]; h.y += 0.6 * dt * rv; h.ph += dt * 2; if (h.y > 8 || h.y < 0) hearts.splice(i, 1); }
    // 朝：小鳥が横切る
    if (morning > 0.6 && birdsA.length < 3 && Math.random() < dt * 0.35) { const d = Math.random() < 0.5 ? 1 : -1; spawnBird(-7.5 * d, 5 + Math.random() * 2, 3 + Math.random() * 3, d); }
    for (let i = birdsA.length - 1; i >= 0; i--) { const b = birdsA[i]; b.x += b.v * dt * rv; b.y += b.vy * dt * rv; b.vy *= Math.exp(-dt * 0.5); b.ph += dt * 14; if (Math.abs(b.x) > 8.5 || b.y > 10) birdsA.splice(i, 1); }
    for (let i = smoke.length - 1; i >= 0; i--) { const p = smoke[i]; p.t += dt; p.y += (0.6 * rv) * dt; p.x += 0.15 * dt; p.r += 0.15 * dt; if (p.t > p.life) smoke.splice(i, 1); }
    for (let i = sparks.length - 1; i >= 0; i--) { const p = sparks[i]; p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 300 * SC * dt; if (p.t > p.life) sparks.splice(i, 1); }
  }
  function drawFx() {
    // 魚
    for (const f of fish) {
      const k = P(f.x, f.y + Math.sin(f.ph) * 0.12, f.z), s = k * 0.32 * f.s, d = f.v > 0 ? 1 : -1;
      ctx.save(); ctx.translate(PX, PY); ctx.scale(d * (S.rewT > 0.2 ? -1 : 1), 1); ctx.rotate(Math.sin(f.ph) * 0.1 + f.spin * 6);
      ctx.fillStyle = shadeCol(f.c[0], f.c[1], f.c[2], 1.05);
      ctx.beginPath(); ctx.moveTo(-s * 0.8, 0); ctx.lineTo(-s * 1.35, -s * 0.4 + Math.sin(f.ph * 2) * s * 0.1); ctx.lineTo(-s * 1.35, s * 0.4 + Math.sin(f.ph * 2) * s * 0.1); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.ellipse(0, 0, s, s * 0.55, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.beginPath(); ctx.ellipse(-s * 0.15, 0, s * 0.12, s * 0.45, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(s * 0.5, -s * 0.12, s * 0.16, 0, TAU); ctx.fill();
      ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(s * 0.55, -s * 0.12, s * 0.08, 0, TAU); ctx.fill();
      ctx.restore();
    }
    if (bub.length) {
      ctx.lineWidth = Math.max(1, SC * 1.2);
      for (const b of bub) { const k = P(b.x + Math.sin(b.ph) * 0.15, b.y, b.z); ctx.strokeStyle = 'rgba(220,245,255,0.7)'; ctx.beginPath(); ctx.arc(PX, PY, b.r * k, 0, TAU); ctx.stroke(); }
    }
    if (flakes.length) {
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath();
      for (const f of flakes) { const k = P(f.x, f.y, f.z), r = Math.max(1, f.r * k); ctx.moveTo(PX + r, PY); ctx.arc(PX, PY, r, 0, TAU); }
      ctx.fill();
    }
    for (const p of sprk) {
      const k = P(p.x, p.y, p.z), s = k * 0.06;
      ctx.fillStyle = p.c; ctx.save(); ctx.translate(PX, PY); ctx.rotate(p.rot); ctx.fillRect(-s, -s * 0.3, s * 2, s * 0.6); ctx.restore();
    }
    for (const h of hearts) {
      const k = P(h.x + Math.sin(h.ph) * 0.2, h.y, h.z), s = k * h.s;
      ctx.fillStyle = 'rgba(255,110,160,0.85)';
      ctx.beginPath(); ctx.moveTo(PX, PY + s * 0.6); ctx.bezierCurveTo(PX - s * 1.1, PY - s * 0.1, PX - s * 0.5, PY - s * 0.9, PX, PY - s * 0.35);
      ctx.bezierCurveTo(PX + s * 0.5, PY - s * 0.9, PX + s * 1.1, PY - s * 0.1, PX, PY + s * 0.6); ctx.fill();
    }
    for (const b of birdsA) {
      const k = P(b.x, b.y, b.z), s = k * 0.28, f = Math.sin(b.ph) * 0.6, d = b.v > 0 ? 1 : -1;
      ctx.strokeStyle = shadeCol(60, 60, 80, 1); ctx.lineWidth = Math.max(1.2, s * 0.14); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(PX - s, PY - s * f); ctx.quadraticCurveTo(PX - s * 0.4, PY - s * 0.3, PX, PY); ctx.quadraticCurveTo(PX + s * 0.4, PY - s * 0.3, PX + s, PY - s * f); ctx.stroke();
      ctx.fillStyle = shadeCol(240, 240, 250, 1); ctx.beginPath(); ctx.ellipse(PX + d * s * 0.1, PY + s * 0.05, s * 0.28, s * 0.14, 0, 0, TAU); ctx.fill();
      ctx.lineCap = 'butt';
    }
    for (const p of smoke) {
      const k = P(p.x, p.y, p.z), a = Math.min(1, p.t * 4) * (1 - p.t / p.life) * 0.7;
      ctx.fillStyle = 'rgba(235,232,236,' + a.toFixed(3) + ')'; ctx.beginPath(); ctx.arc(PX, PY, p.r * k, 0, TAU); ctx.fill();
    }
    drawPuffs();
    if (sparks.length) {
      ctx.globalCompositeOperation = 'lighter';
      for (const p of sparks) { ctx.globalAlpha = 1 - p.t / p.life; const r = p.r; ctx.drawImage(SPR.star, p.x - r, p.y - r, r * 2, r * 2); }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }
  }
  // 盆の上の雪・モーターの熱
  function floorExtras() {
    if ((S.snowF || 0) > 0.02) { ctx.fillStyle = 'rgba(240,246,255,' + (S.snowF * 0.5).toFixed(3) + ')'; ctx.fill(discPath); }
    if (L.heat > 0.02) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(255,140,60,' + (L.heat * (0.22 + 0.14 * Math.sin(S.t * 6))).toFixed(3) + ')';
      ctx.lineWidth = (6 + 6 * L.heat) * SC; ctx.stroke(discPath);
      ctx.globalCompositeOperation = 'source-over';
    }
  }
  // 倒れた物・ずれた物をそっと光らせて「ここを触ると直る」と伝える
  function needsFix(o) { return o.st === 'floor' || o.st === 'down' || (o.st === 'on' && (displaced(o) || o.petOut > 0)); }
  function fixHints() {   // 床に金色の輪
    if (S.phase !== 'play') return;
    const pu = 0.5 + 0.5 * Math.sin(S.t * 4);
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(255,214,120,' + (0.3 + 0.35 * pu).toFixed(3) + ')';
    for (const o of PROPS) {
      if (!needsFix(o)) continue;
      const k = PL(o.cx, 0.02, o.cz), r = (o.hw + 0.4 + 0.12 * pu) * k, q = CAM.y / (WZ - CAM.z);
      ctx.lineWidth = Math.max(2, k * 0.07);
      ctx.beginPath(); ctx.ellipse(PX, PY, r, r * q * 1.3, 0, 0, TAU); ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  function fixStars() {   // 上でぴょこぴょこ跳ねる星
    if (S.phase !== 'play') return;
    ctx.globalCompositeOperation = 'lighter';
    for (const o of PROPS) {
      if (!needsFix(o)) continue;
      const b = Math.abs(Math.sin(S.t * 3.2 + o.hx)), k = PL(o.cx, (o.st === 'on' ? o.top : 0.6) + 0.35 + 0.35 * b, o.cz), r = k * 0.3;
      ctx.globalAlpha = 0.85; ctx.drawImage(SPR.star, PX - r, PY - r, r * 2, r * 2);
      ctx.globalAlpha = 0.45; ctx.drawImage(SPR.gold, PX - r * 1.6, PY - r * 1.6, r * 3.2, r * 3.2);
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  }

  // ---------------- 客席（後ろ姿のお客さん） ----------------
  let AUD = [], audTop = 0;
  const A = { mode: 'idle', t: 0, dur: 0 };
  function setAud(m, dur) { A.mode = m; A.t = 0; A.dur = dur || 3; }
  function layoutAud() {
    AUD = []; const R = TX.rng(7);
    const r0 = clamp(Math.min(W, H) * 0.043, 12 * SC, 64 * SC);
    const rows = [[H - r0 * 0.55, r0 * 0.9, 3.0], [H + r0 * 0.45, r0 * 1.15, 2.9]];
    audTop = H - r0 * 2.2;
    const cols = ['#2a1420', '#22131c', '#2e1a1a', '#1e1424', '#281a14'];
    for (let ri = 0; ri < rows.length; ri++) {
      const [y, r, sp] = rows[ri], n = Math.ceil(W / (r * sp)) + 1, off = ri ? r * sp * 0.5 : 0;
      for (let i = 0; i < n; i++) {
        AUD.push({ x: off + i * r * sp + (R() - 0.5) * r * 0.5, y: y + (R() - 0.5) * r * 0.2, r: r * (0.85 + R() * 0.3), type: (R() * 8) | 0, ph: R() * TAU, col: cols[(R() * cols.length) | 0], face: 0, row: ri });
      }
    }
  }
  function stepAud(dt) {
    A.t += dt;
    if (A.mode !== 'idle' && A.t > A.dur) setAud('idle', 1);
    for (const h of AUD) if (h.face > 0) h.face -= dt;
  }
  // 静かに座っている間の客席は一枚の絵にしておく（軽くするため）
  let audC = null, audKey = '', audY = 0;
  function drawAud() {
    const rim = 'rgba(255,' + (200 + 40 * (Math.round(L.spot * 4) / 4) | 0) + ',160,' + (0.25 + 0.3 * Math.round(Math.max(L.foot, L.spot) * 25) / 25).toFixed(3) + ')';
    const still = A.mode === 'idle' && !AUD.some(h => h.face > 0);
    if (!still) { drawAudLive(rim); return; }
    audY = Math.max(0, Math.floor(audTop - (H - audTop) * 0.4));
    const key = rim + W + 'x' + H;
    if (!audC || audKey !== key) {
      if (!audC) audC = mk(W, H - audY); else if (audC.width !== W || audC.height !== H - audY) { audC.width = W; audC.height = H - audY; }
      const c0 = ctx; ctx = audC.getContext('2d'); ctx.clearRect(0, 0, audC.width, audC.height);
      ctx.save(); ctx.translate(0, -audY); drawAudLive(rim, true); ctx.restore(); ctx = c0; audKey = key;
    }
    ctx.drawImage(audC, 0, audY);
  }
  function drawAudLive(rim, still) {
    const t = still ? 0 : S.t, m = A.mode, mt = A.t, fade = Math.min(1, mt * 3) * Math.min(1, Math.max(0, (A.dur - mt) * 2));
    for (let i = 0; i < AUD.length; i++) {
      const h = AUD[i], r = h.r, ph = h.ph;
      let dx = Math.sin(t * 0.7 + ph) * r * 0.02, dy = 0, rot = 0, hands = 0, hy = -r * 1.3, sep = r * 0.3;
      if (m === 'clap' || m === 'clapalong') {
        const beat = m === 'clapalong' ? Math.max(0, 1 - (t - (S.beatT || -9)) * 4) : Math.abs(Math.sin(t * 9 + ph));
        dy = -beat * r * 0.08 * fade; hands = fade; sep = r * (0.08 + 0.3 * (1 - beat));
      } else if (m === 'cheer') {
        dy = -r * 0.55 * fade; hands = fade; hy = -r * 2.0 + Math.sin(t * 8 + ph) * r * 0.15; sep = r * (0.55 + 0.2 * Math.sin(t * 6 + ph));
      } else if (m === 'laugh') {
        dx += Math.sin(t * 15 + ph) * r * 0.07 * fade; dy = -Math.abs(Math.sin(t * 7 + ph)) * r * 0.1 * fade; rot = Math.sin(t * 5 + ph) * 0.12 * fade;
      } else if (m === 'oh') { dy = -r * 0.15 * fade; rot = (i % 2 ? 0.08 : -0.08) * fade; }
      else if (m === 'tilt') rot = (i % 2 ? 1 : -1) * 0.35 * fade;
      else if (m === 'sleep') { dy = r * 0.15 * fade; rot = ((i % 2 ? 1 : -1) * 0.3 + Math.sin(t * 1.2 + ph) * 0.05) * fade; }
      else if (m === 'dizzy') { dx += Math.cos(t * 5 + ph) * r * 0.18 * fade; dy = Math.sin(t * 5 + ph) * r * 0.1 * fade; }
      else if (m === 'wow') { dy = -r * 0.22 * fade; }
      else if (m === 'shiver') { dx += Math.sin(t * 40 + ph) * r * 0.04 * fade; }
      if (h.face > 0) dy -= r * 0.2;
      ctx.save(); ctx.translate(h.x + dx, h.y + dy);
      // 肩
      ctx.fillStyle = h.col; ctx.beginPath(); ctx.ellipse(0, r * 1.25, r * 1.35, r * 0.8, 0, PI, 0); ctx.fill();
      // 手（拍手・ばんざい）
      if (hands > 0.05) {
        for (const sd of [-1, 1]) {
          const hx = sd * sep;
          ctx.strokeStyle = h.col; ctx.lineWidth = r * 0.22; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(sd * r * 0.9, r * 0.8); ctx.lineTo(hx, hy + r * 0.2); ctx.stroke();
          ctx.fillStyle = h.col; ctx.beginPath(); ctx.ellipse(hx, hy, r * 0.17, r * 0.24, sd * 0.3, 0, TAU); ctx.fill();
          ctx.strokeStyle = rim; ctx.lineWidth = r * 0.05; ctx.beginPath(); ctx.arc(hx, hy, r * 0.2, PI * 1.1, PI * 1.9); ctx.stroke();
        }
        ctx.lineCap = 'butt';
      }
      ctx.rotate(rot);
      ctx.fillStyle = h.col;
      // 頭のかざり（いろいろな人）
      const ty = h.type;
      if (ty === 0) { ctx.beginPath(); ctx.arc(0, -r * 0.95, r * 0.35, 0, TAU); ctx.fill(); }
      else if (ty === 1) { ctx.beginPath(); ctx.arc(-r * 0.95, r * 0.1, r * 0.3, 0, TAU); ctx.arc(r * 0.95, r * 0.1, r * 0.3, 0, TAU); ctx.fill(); }
      else if (ty === 2) { for (const sd of [-1, 1]) { ctx.beginPath(); ctx.ellipse(sd * r * 0.35, -r * 1.2, r * 0.18, r * 0.55, sd * 0.2, 0, TAU); ctx.fill(); } }
      else if (ty === 3) { ctx.beginPath(); ctx.ellipse(0, -r * 0.55, r * 1.15, r * 0.2, 0, 0, TAU); ctx.fill(); ctx.beginPath(); ctx.arc(0, -r * 0.6, r * 0.75, PI, 0); ctx.fill(); }
      else if (ty === 4) { for (const sd of [-1, 1]) { ctx.beginPath(); ctx.moveTo(sd * r * 0.2, -r * 0.85); ctx.lineTo(sd * r * 0.75, -r * 1.25); ctx.lineTo(sd * r * 0.8, -r * 0.5); ctx.closePath(); ctx.fill(); } }
      else if (ty === 6) { for (let j = 0; j < 8; j++) { const a = j / 8 * TAU; ctx.beginPath(); ctx.arc(Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85 - r * 0.1, r * 0.32, 0, TAU); ctx.fill(); } }
      else if (ty === 7) { ctx.beginPath(); ctx.moveTo(0, -r * 0.9); ctx.lineTo(-r * 0.5, -r * 1.2); ctx.lineTo(-r * 0.5, -r * 0.65); ctx.closePath(); ctx.moveTo(0, -r * 0.9); ctx.lineTo(r * 0.5, -r * 1.2); ctx.lineTo(r * 0.5, -r * 0.65); ctx.closePath(); ctx.fill(); }
      const hr = ty === 5 ? r * 0.85 : r;
      ctx.beginPath(); ctx.arc(0, 0, hr, 0, TAU); ctx.fill();
      if (h.face > 0) {   // ふりむいてにっこり
        const f = Math.min(1, h.face * 2, (2.2 - h.face) * 4);
        ctx.globalAlpha = Math.max(0, f);
        ctx.fillStyle = '#f2c9a8'; ctx.beginPath(); ctx.arc(0, r * 0.05, hr * 0.82, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#4a2a20'; ctx.lineWidth = Math.max(1, r * 0.07); ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(-r * 0.3, -r * 0.05, r * 0.13, PI * 1.15, PI * 1.85); ctx.moveTo(r * 0.43, -r * 0.05); ctx.arc(r * 0.3, -r * 0.05, r * 0.13, PI * 1.15, PI * 1.85); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, r * 0.2, r * 0.25, 0.25, PI - 0.25); ctx.stroke(); ctx.lineCap = 'butt';
        ctx.fillStyle = 'rgba(255,120,120,0.45)'; ctx.beginPath(); ctx.arc(-r * 0.5, r * 0.22, r * 0.13, 0, TAU); ctx.arc(r * 0.5, r * 0.22, r * 0.13, 0, TAU); ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.strokeStyle = rim; ctx.lineWidth = r * 0.07; ctx.beginPath(); ctx.arc(0, 0, hr * 0.96, PI * 1.15, PI * 1.85); ctx.stroke();
      ctx.restore();
      // 反応の記号（はてな・寝息の泡・目が回る星）
      if (m === 'tilt' && i % 3 === 0 && fade > 0.3) {
        const qx = h.x + dx + (i % 2 ? 1 : -1) * r * 0.4, qy = h.y + dy - r * 1.6 - Math.sin(t * 3 + ph) * r * 0.08;
        ctx.strokeStyle = 'rgba(255,236,170,' + (0.85 * fade).toFixed(3) + ')'; ctx.lineWidth = r * 0.14; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(qx, qy - r * 0.15, r * 0.25, PI * 1.1, PI * 0.45); ctx.lineTo(qx, qy + r * 0.25); ctx.stroke();
        ctx.fillStyle = ctx.strokeStyle; ctx.beginPath(); ctx.arc(qx, qy + r * 0.5, r * 0.08, 0, TAU); ctx.fill(); ctx.lineCap = 'butt';
      }
      if (m === 'sleep' && i % 3 === 1) {
        for (let j = 0; j < 2; j++) {
          const u = (t * 0.4 + j * 0.5 + ph) % 1;
          ctx.strokeStyle = 'rgba(200,220,255,' + (0.7 * (1 - u) * fade).toFixed(3) + ')'; ctx.lineWidth = Math.max(1, r * 0.06);
          ctx.beginPath(); ctx.arc(h.x + dx + r * (0.5 + u * 0.4), h.y + dy - r * (1.2 + u * 1.3), r * (0.1 + u * 0.18), 0, TAU); ctx.stroke();
        }
      }
      if (m === 'dizzy' && i % 2 === 0) {
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.8 * fade;
        for (let j = 0; j < 3; j++) { const a = t * 4 + j * TAU / 3 + ph; ctx.drawImage(SPR.star, h.x + dx + Math.cos(a) * r * 0.8 - r * 0.25, h.y + dy - r * 1.3 + Math.sin(a) * r * 0.25 - r * 0.25, r * 0.5, r * 0.5); }
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      }
    }
  }

  // ---------------- 花束（大成功で客席から投げ込まれる） ----------------
  const bouq = [];
  function throwBouquets(n) {
    for (let i = 0; i < n && bouq.length < 14; i++) {
      const x0 = (Math.random() - 0.5) * 12;
      bouq.push({ x0: x0, x1: clamp(x0 * 0.6 + (Math.random() - 0.5) * 3, -5.5, 5.5), z1: -0.95 + Math.random() * 0.75, t: -i * 0.18, dur: 1.0 + Math.random() * 0.3, rot: Math.random() * TAU, c: CONF_COL[(Math.random() * CONF_COL.length) | 0] });
    }
  }
  function stepBouq(dt) { for (const b of bouq) { if (b.t < b.dur) { b.t += dt; if (b.t >= b.dur) SND.pop(); } } }
  function drawBouq() {
    for (const b of bouq) {
      if (b.t <= 0) continue;
      const u = Math.min(1, b.t / b.dur);
      const x = lerp(b.x0, b.x1, u), z = lerp(-6, b.z1, u), y = lerp(0.8, 0.12, u) + Math.sin(u * PI) * 3.2;
      const k = P(x, y, z), s = k * 0.3, rot = u < 1 ? b.rot + u * 9 : b.rot * 0.2 + 1.2;
      ctx.save(); ctx.translate(PX, PY); ctx.rotate(rot);
      ctx.fillStyle = '#4f9a4a'; ctx.beginPath(); ctx.moveTo(0, s * 0.9); ctx.lineTo(-s * 0.45, -s * 0.1); ctx.lineTo(s * 0.45, -s * 0.1); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#f6f1e6'; ctx.beginPath(); ctx.moveTo(0, s * 0.75); ctx.lineTo(-s * 0.32, 0); ctx.lineTo(s * 0.32, 0); ctx.closePath(); ctx.fill();
      for (let j = 0; j < 4; j++) { ctx.fillStyle = j % 2 ? 'rgb(' + b.c.join(',') + ')' : '#ff7a9a'; ctx.beginPath(); ctx.arc((j - 1.5) * s * 0.22, -s * 0.2 - (j % 2) * s * 0.15, s * 0.2, 0, TAU); ctx.fill(); }
      ctx.restore();
    }
  }

  // ---------------- メダル（見つけた結果。額縁の上の左右に並ぶ） ----------------
  let BS = [], BR = 10;
  function layoutHud() {
    const k0 = F / -CAM.z;
    const top = HY - (8.1 - CAM.y) * k0, xL = CX - 4.9 * k0;
    const avail = Math.max(60 * SC, Math.min(xL, W * 0.42));
    BR = clamp(Math.min(avail / (5 * 2.7), (top - 4 * SC) / (2 * 2.6)), 7 * SC, 20 * SC);
    const cw = BR * 2.7, rh = BR * 2.6, mx = BR * 0.8, my = Math.max(BR * 0.25, (top - rh * 2) * 0.5);
    BS = [];
    for (let i = 0; i < BADGES.length; i++) {
      const j = i % 10, r = (j / 5) | 0, c = j % 5;
      const gx = mx + (c + 0.5) * cw, gy = my + (r + 0.5) * rh;
      BS.push([i < 10 ? gx : W - gx, gy]);
    }
  }
  function icon(id, x, y, r) {
    ctx.save(); ctx.translate(x, y); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const star = (cx, cy, R, col) => { ctx.fillStyle = col; ctx.beginPath(); for (let i = 0; i < 10; i++) { const a = -PI / 2 + i * PI / 5, rr = i % 2 ? R * 0.45 : R; ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } ctx.closePath(); ctx.fill(); };
    const heart = (s, col) => { ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(0, s * 0.7); ctx.bezierCurveTo(-s * 1.2, -s * 0.1, -s * 0.55, -s * 0.95, 0, -s * 0.35); ctx.bezierCurveTo(s * 0.55, -s * 0.95, s * 1.2, -s * 0.1, 0, s * 0.7); ctx.fill(); };
    switch (id) {
      case 'great': star(0, 0, r, '#ffd84a'); ctx.fillStyle = '#fff6c0'; ctx.beginPath(); ctx.arc(-r * 0.15, -r * 0.15, r * 0.15, 0, TAU); ctx.fill(); break;
      case 'good': heart(r * 0.85, '#ff6b8b'); break;
      case 'rhythm': ctx.fillStyle = '#9fd8ff'; ctx.beginPath(); ctx.ellipse(-r * 0.25, r * 0.45, r * 0.32, r * 0.24, -0.4, 0, TAU); ctx.fill(); ctx.strokeStyle = '#9fd8ff'; ctx.lineWidth = r * 0.14; ctx.beginPath(); ctx.moveTo(r * 0.04, r * 0.4); ctx.lineTo(r * 0.04, -r * 0.75); ctx.quadraticCurveTo(r * 0.5, -r * 0.5, r * 0.55, -r * 0.1); ctx.stroke(); break;
      case 'morning': ctx.fillStyle = '#ffb347'; ctx.beginPath(); ctx.arc(0, r * 0.3, r * 0.5, PI, 0); ctx.fill(); ctx.strokeStyle = '#ffd27a'; ctx.lineWidth = r * 0.12; for (let i = 0; i < 5; i++) { const a = PI + (i + 0.5) * PI / 5; ctx.beginPath(); ctx.moveTo(Math.cos(a) * r * 0.65, r * 0.3 + Math.sin(a) * r * 0.65); ctx.lineTo(Math.cos(a) * r * 0.9, r * 0.3 + Math.sin(a) * r * 0.9); ctx.stroke(); } ctx.fillStyle = '#7fc4ff'; ctx.fillRect(-r * 0.9, r * 0.3, r * 1.8, r * 0.12); break;
      case 'fixed': ctx.strokeStyle = '#c9d4de'; ctx.lineWidth = r * 0.28; ctx.beginPath(); ctx.moveTo(-r * 0.5, r * 0.55); ctx.lineTo(r * 0.25, -r * 0.2); ctx.stroke(); ctx.lineWidth = r * 0.22; ctx.beginPath(); ctx.arc(r * 0.38, -r * 0.35, r * 0.3, PI * 0.9, PI * 2.35); ctx.stroke(); star(-r * 0.5, -r * 0.45, r * 0.3, '#ffe27a'); break;
      case 'crooked': ctx.fillStyle = 'rgba(255,240,170,0.9)'; ctx.beginPath(); ctx.arc(-r * 0.3, -r * 0.1, r * 0.45, 0, TAU); ctx.fill(); ctx.save(); ctx.rotate(0.45); ctx.fillStyle = '#c98a5a'; ctx.fillRect(-r * 0.15, -r * 0.1, r * 0.8, r * 0.6); ctx.restore(); break;
      case 'sleepy': ctx.fillStyle = '#ffe9a0'; ctx.beginPath(); ctx.arc(0, 0, r * 0.7, 0, TAU); ctx.fill(); ctx.fillStyle = '#2a0f18'; ctx.beginPath(); ctx.arc(r * 0.3, -r * 0.2, r * 0.62, 0, TAU); ctx.fill(); break;
      case 'dizzy': ctx.strokeStyle = '#d0a0ff'; ctx.lineWidth = r * 0.14; ctx.beginPath(); for (let i = 0; i <= 30; i++) { const a = i / 30 * 2.6 * TAU, rr = r * 0.8 * i / 30; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } ctx.stroke(); break;
      case 'fall': ctx.fillStyle = '#b07a48'; ctx.beginPath(); ctx.ellipse(0, r * 0.15, r * 0.8, r * 0.42, 0, 0, TAU); ctx.fill(); ctx.strokeStyle = '#4a3a2a'; ctx.lineWidth = r * 0.1; for (const xx of [-0.45, 0, 0.45]) { ctx.beginPath(); ctx.moveTo(xx * r, r * 0.15 - r * 0.38); ctx.lineTo(xx * r, r * 0.15 + r * 0.38); ctx.stroke(); } ctx.fillStyle = '#d8a874'; ctx.beginPath(); ctx.ellipse(r * 0.78, r * 0.15, r * 0.16, r * 0.4, 0, 0, TAU); ctx.fill(); break;
      case 'petals': for (let i = 0; i < 5; i++) { const a = i * 1.3; ctx.fillStyle = ['#ff6b8b', '#ffd23f', '#ffffff', '#b05cd6', '#ff7f50'][i]; ctx.beginPath(); ctx.ellipse(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.45, r * 0.28, r * 0.15, a, 0, TAU); ctx.fill(); } break;
      case 'steam': ctx.fillStyle = '#f4f4fa'; ctx.beginPath(); ctx.arc(-r * 0.35, r * 0.15, r * 0.38, 0, TAU); ctx.arc(r * 0.1, -r * 0.15, r * 0.48, 0, TAU); ctx.arc(r * 0.45, r * 0.2, r * 0.35, 0, TAU); ctx.fill(); break;
      case 'rewind': ctx.fillStyle = '#7fe0ff'; for (const ox of [-0.05, 0.6]) { ctx.beginPath(); ctx.moveTo((ox - 0.55) * r, 0); ctx.lineTo((ox + 0.05) * r, -r * 0.5); ctx.lineTo((ox + 0.05) * r, r * 0.5); ctx.closePath(); ctx.fill(); } break;
      case 'sea': ctx.fillStyle = '#ff9a3a'; ctx.beginPath(); ctx.ellipse(r * 0.1, 0, r * 0.55, r * 0.35, 0, 0, TAU); ctx.fill(); ctx.beginPath(); ctx.moveTo(-r * 0.35, 0); ctx.lineTo(-r * 0.85, -r * 0.35); ctx.lineTo(-r * 0.85, r * 0.35); ctx.closePath(); ctx.fill(); ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(r * 0.38, -r * 0.08, r * 0.08, 0, TAU); ctx.fill(); break;
      case 'snow': ctx.strokeStyle = '#ffffff'; ctx.lineWidth = r * 0.12; for (let i = 0; i < 3; i++) { const a = i * PI / 3; ctx.beginPath(); ctx.moveTo(Math.cos(a) * r * 0.8, Math.sin(a) * r * 0.8); ctx.lineTo(-Math.cos(a) * r * 0.8, -Math.sin(a) * r * 0.8); ctx.stroke(); } break;
      case 'candy': ctx.fillStyle = '#fff6ea'; ctx.fillRect(-r * 0.06, 0, r * 0.12, r * 0.9); ctx.fillStyle = '#ff7bb0'; ctx.beginPath(); ctx.arc(0, -r * 0.2, r * 0.55, 0, TAU); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = r * 0.12; ctx.beginPath(); for (let i = 0; i <= 20; i++) { const a = i / 20 * 2 * TAU, rr = r * 0.48 * i / 20; ctx.lineTo(Math.cos(a) * rr, -r * 0.2 + Math.sin(a) * rr); } ctx.stroke(); break;
      case 'mouseNap': case 'mousePaint': {
        ctx.fillStyle = '#a49ca8'; ctx.beginPath(); ctx.arc(-r * 0.45, -r * 0.35, r * 0.32, 0, TAU); ctx.arc(r * 0.45, -r * 0.35, r * 0.32, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.arc(0, r * 0.1, r * 0.55, 0, TAU); ctx.fill(); ctx.fillStyle = '#ffb0c0'; ctx.beginPath(); ctx.arc(0, r * 0.3, r * 0.1, 0, TAU); ctx.fill();
        ctx.strokeStyle = '#2a1e22'; ctx.fillStyle = '#2a1e22'; ctx.lineWidth = r * 0.08;
        if (id === 'mouseNap') { ctx.beginPath(); ctx.arc(-r * 0.2, r * 0.02, r * 0.1, 0.2, PI - 0.2); ctx.moveTo(r * 0.3, r * 0.02); ctx.arc(r * 0.2, r * 0.02, r * 0.1, 0.2, PI - 0.2); ctx.stroke(); }
        else { ctx.beginPath(); ctx.arc(-r * 0.2, 0, r * 0.08, 0, TAU); ctx.arc(r * 0.2, 0, r * 0.08, 0, TAU); ctx.fill(); ctx.fillStyle = '#5ac8fa'; ctx.beginPath(); ctx.arc(r * 0.65, r * 0.55, r * 0.18, 0, TAU); ctx.fill(); }
        break;
      }
      case 'endBravo': ctx.fillStyle = '#4f9a4a'; ctx.beginPath(); ctx.moveTo(0, r * 0.9); ctx.lineTo(-r * 0.45, -r * 0.05); ctx.lineTo(r * 0.45, -r * 0.05); ctx.closePath(); ctx.fill(); for (let i = 0; i < 3; i++) { ctx.fillStyle = ['#ff6b8b', '#ffd23f', '#ff7f50'][i]; ctx.beginPath(); ctx.arc((i - 1) * r * 0.35, -r * 0.25 - (i % 2) * r * 0.2, r * 0.28, 0, TAU); ctx.fill(); } break;
      case 'endLaugh': ctx.fillStyle = '#ffd84a'; ctx.beginPath(); ctx.arc(0, 0, r * 0.8, 0, TAU); ctx.fill(); ctx.strokeStyle = '#5a3a10'; ctx.lineWidth = r * 0.1; ctx.beginPath(); ctx.arc(-r * 0.28, -r * 0.15, r * 0.13, PI * 1.1, PI * 1.9); ctx.moveTo(r * 0.41, -r * 0.15); ctx.arc(r * 0.28, -r * 0.15, r * 0.13, PI * 1.1, PI * 1.9); ctx.stroke(); ctx.fillStyle = '#8a2a2a'; ctx.beginPath(); ctx.arc(0, r * 0.15, r * 0.38, 0, PI); ctx.fill(); break;
      case 'endOops': ctx.fillStyle = '#c0242e'; ctx.beginPath(); ctx.moveTo(-r * 0.85, -r * 0.8); ctx.lineTo(-r * 0.05, -r * 0.8); ctx.quadraticCurveTo(-r * 0.3, 0, -r * 0.05, r * 0.8); ctx.lineTo(-r * 0.85, r * 0.8); ctx.closePath(); ctx.fill(); ctx.beginPath(); ctx.moveTo(r * 0.85, -r * 0.8); ctx.lineTo(r * 0.05, -r * 0.8); ctx.quadraticCurveTo(r * 0.5, 0, r * 0.05, r * 0.8); ctx.lineTo(r * 0.85, r * 0.8); ctx.closePath(); ctx.fill(); ctx.fillStyle = '#ffd84a'; ctx.beginPath(); ctx.arc(r * 0.25, 0, r * 0.2, 0, TAU); ctx.fill(); break;
    }
    ctx.restore();
  }
  // メダルの棚は変わった時だけ描き直す
  let hudC = null, hudKey = '';
  function drawBadges() {
    let key = W + 'x' + H + ':';
    for (const id of BADGES) key += (found[id] && !flyB.some(f => f.id === id)) ? '1' : '0';
    const hh = Math.ceil((BS.length ? BS[BS.length - 1][1] : 0) + BR * 1.6);
    if (!hudC || hudKey !== key) {
      if (!hudC) hudC = mk(W, hh); else if (hudC.width !== W || hudC.height !== hh) { hudC.width = W; hudC.height = hh; }
      const c0 = ctx; ctx = hudC.getContext('2d'); ctx.clearRect(0, 0, W, hh);
      for (let i = 0; i < BADGES.length; i++) {
        const id = BADGES[i], b = BS[i]; if (!b) continue;
        const on = key[key.length - BADGES.length + i] === '1';
        ctx.fillStyle = on ? 'rgba(52,14,20,0.92)' : 'rgba(30,8,10,0.55)';
        ctx.beginPath(); ctx.arc(b[0], b[1], BR, 0, TAU); ctx.fill();
        ctx.strokeStyle = on ? '#e9c56a' : 'rgba(200,160,80,0.3)'; ctx.lineWidth = Math.max(1, BR * 0.13);
        ctx.beginPath(); ctx.arc(b[0], b[1], BR * 0.94, 0, TAU); ctx.stroke();
        if (on) icon(id, b[0], b[1], BR * 0.68);
        else { ctx.fillStyle = 'rgba(200,160,80,0.25)'; ctx.beginPath(); ctx.arc(b[0], b[1], BR * 0.16, 0, TAU); ctx.fill(); }
      }
      ctx = c0; hudKey = key;
    }
    ctx.drawImage(hudC, 0, 0);
    for (let i = 0; i < BADGES.length; i++) {
      const id = BADGES[i], b = BS[i]; if (!b) continue;
      if (bGlow[id] > 0) {
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.min(1, bGlow[id]) * (0.6 + 0.4 * Math.sin(S.t * 8));
        ctx.drawImage(SPR.gold, b[0] - BR * 2.2, b[1] - BR * 2.2, BR * 4.4, BR * 4.4);
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      }
    }
    for (let i = flyB.length - 1; i >= 0; i--) {
      const f = flyB[i];
      const bi = BADGES.indexOf(f.id), b = BS[bi]; if (!b) continue;
      const u = clamp((f.t - 0.5) / 1.1, 0, 1), e = easeIO(u);
      const x = lerp(f.x, b[0], e), y = lerp(f.y, b[1], e) - Math.sin(u * PI) * H * 0.12, sc = f.t < 0.5 ? 1 + f.t * 2.4 : lerp(2.2, 1, e);
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.8;
      ctx.drawImage(SPR.gold, x - BR * 2.5 * sc, y - BR * 2.5 * sc, BR * 5 * sc, BR * 5 * sc);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = 'rgba(52,14,20,0.92)'; ctx.beginPath(); ctx.arc(x, y, BR * sc, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#ffe9a0'; ctx.lineWidth = BR * 0.15 * sc; ctx.beginPath(); ctx.arc(x, y, BR * 0.94 * sc, 0, TAU); ctx.stroke();
      icon(f.id, x, y, BR * 0.68 * sc);
    }
  }
  function stepBadges(dt) {
    for (const k in bGlow) if (bGlow[k] > 0) bGlow[k] -= dt;
    for (let i = flyB.length - 1; i >= 0; i--) {
      const f = flyB[i]; f.t += dt;
      if (f.t >= 1.6) { flyB.splice(i, 1); bGlow[f.id] = 3; SND.badge(); }
    }
  }

  // ---------------- 舞台裏のネズミ ----------------
  function showMouse() {
    setTheta(S.th);
    const sd = camLx > 0 ? 1 : -1, m = MOUSE;
    m.hidden = false; m.hx = sd * 5.0; m.hz = 0; setPos(m, sd * 5.0, 0);
    m.ms = sd > 0 ? 'paint' : 'nap'; m.kind = m.ms; m.mt = 0; m.msc = 0; m.mdir = 1;
    SND.squeak();
  }
  function mouseWake() {
    const m = MOUSE;
    m.ms = 'wake'; m.mt = 0; SND.surprise(); SND.squeak();
    const k = PL(m.cx, 1, m.cz);
    award(m.kind === 'nap' ? 'mouseNap' : 'mousePaint', PX, PY); S.show.mis++;
    SND.laugh(1.8); setAud('laugh', 3.5); sparkBurst(PX, PY, k, 6);
  }
  function stepMouse(dt) {
    const m = MOUSE; if (m.hidden) return;
    m.mt += dt;
    if (m.ms !== 'run') m.msc = Math.min(1, (m.msc || 0) + dt * 3);
    if (m.ms !== 'run' && (Math.abs(S.omega) > 0.05 || S.grab)) { m.ms = 'run'; m.mt = 0; SND.squeak(); }
    if (m.ms === 'paint' && m.mt > 2.8) mouseWake();
    else if (m.ms === 'nap' && m.mt > 10) mouseWake();
    else if (m.ms === 'wake' && m.mt > 1.2) { m.ms = 'wave'; m.mt = 0; SND.squeak(); }
    else if (m.ms === 'wave' && m.mt > 2.4) { m.ms = 'run'; m.mt = 0; }
    else if (m.ms === 'run') { m.msc = Math.max(0, 1 - m.mt * 1.6); setPos(m, m.cx, m.cz + dt * 1.8); if (m.msc <= 0) m.hidden = true; }
  }

  // ---------------- 背景幕の差し替え（イタズラ） ----------------
  function swapPaint(f) {
    const r = S.roll[f]; if (r && r.t < 0.9) return;
    const from = S.paint[f], to = (from + 1) % PAINTS.length;
    S.paint[f] = to; S.roll[f] = { from: from, t: 0, moving: Math.abs(S.omega) > 0.15 };
    paintTex(to); SND.swap(); save();
  }
  function stepRoll(dt) {
    for (let f = 0; f < 2; f++) {
      const r = S.roll[f]; if (!r) continue;
      r.t += dt;
      if (r.t >= 0.9 && !r.done) { r.done = true; onPainted(f, r.moving); }
      if (r.t > 1.1) S.roll[f] = null;
    }
  }
  function onPainted(f, moving) {
    const name = PAINTS[S.paint[f]], odd = name !== (f ? 'night' : 'street');
    if (!odd) { SND.claps(5); setAud('clap', 1.5); return; }   // 元の絵に戻った
    S.show.mis++;
    if (name === 'sea') { SND.bubbles(); setAud('wow', 3); award('sea'); }
    else if (name === 'snow') { SND.bells(); setAud('shiver', 3); award('snow'); }
    else if (name === 'candy') { SND.candy(); SND.laugh(1.5); setAud('laugh', 3); award('candy'); }
    else { SND.laugh(1.5); setAud('laugh', 2.5); }              // 街と夜空が入れ替わった
    if (moving) { SND.laugh(2.2); setAud('laugh', 4); }         // 回っている最中に背景だけ変わると大笑い
  }

  // ---------------- 場面の評価（止まった向き・回し方 → 客席の反応） ----------------
  function endPres() {
    if (!S.pres) return;
    S.pres = null; SND.musicBox(false);
  }
  function present(kind, face, opt) {
    opt = opt || {};
    S.pres = { kind: kind, face: face, t: 0, th: S.th, spot: 0, pal: 0, dark: 0, ev: {}, opt: opt };
    S.lastPres = { kind: kind, face: face };
    if (opt.quiet) { S.pres.spot = kind === 'great' || kind === 'good' || kind === 'fixed' ? 1 : 0.6; S.pres.pal = face; S.pres.quiet = 1; }
  }
  function evaluate(tr) {
    const nf = nearestFace(S.th), ae = Math.abs(nf.e), net = S.th - tr.th0;
    if (ae > 0.87) { present('side', nf.f); showMouse(); return; }
    if (ae > 0.2) { present('crooked', nf.f); return; }
    const fails = countFails();
    if (Math.abs(net) < 1.2) {
      const lp = S.lastPres;
      if (lp && (lp.kind === 'crooked' || lp.kind === 'side')) { present(fails ? 'fail' : 'good', nf.f, { fixup: 1 }); return; }
      if (lp && lp.face === nf.f) { present(lp.kind, nf.f, { quiet: 1 }); return; }
      present(fails ? 'fail' : 'good', nf.f);
      return;
    }
    if (nf.f === 0) { if (net > 0) S.day++; else if (S.day > 0) S.day--; save(); }
    let q;
    if (fails > 0 || tr.fell) q = 'fail';
    else if (tr.maxW > 0.85 && tr.tot > TAU * 1.4) q = 'dizzy';             // 速いままぐるぐる何回も
    else if (tr.maxW < 0.2 || (tr.dur > 30 && tr.rhythm < 3)) q = 'sleepy';   // ゆっくりすぎ・だらだら長い
    else {
      let s = 2;
      if (tr.rhythm >= 3) s++;
      if (tr.hand && tr.maxW >= 0.25 && tr.maxW <= 0.9 && !tr.jerk && tr.rev < 0.3 && tr.snapErr >= 0 && tr.snapErr < 0.07) s++;
      if (tr.maxW > 0.9) s--;
      if (tr.jerk) s--;
      q = s >= 3 ? 'great' : s === 2 ? 'good' : 'meh';
    }
    present(q, nf.f, { rewind: net < 0 && tr.rev > 1.0, morning: nf.f === 0 && S.day % 2 === 1 && net > 0 });
  }
  function stepTurn(dt) {
    const moving = Math.abs(S.omega) > 0.025 || S.grab || S.level > 0;
    if (moving) {
      if (!S.turn) S.turn = { th0: S.pres ? S.pres.th : S.th, maxW: 0, dur: 0, rev: 0, tot: 0, jerk: 0, rhythm: 0, hand: 0, snapErr: -1, fell: 0 };
      const tr = S.turn;
      tr.dur += dt; tr.maxW = Math.max(tr.maxW, Math.abs(S.omega)); tr.tot += Math.abs(S.omega) * dt;
      if (S.omega < 0) tr.rev += -S.omega * dt;
      if (S.grab) tr.hand = 1;
      S.restT = 0;
      if (S.pres && Math.abs(S.th - S.pres.th) > 0.1) endPres();
    } else if (S.turn) {
      S.restT += dt;
      if (S.restT > 0.5) { const tr = S.turn; S.turn = null; evaluate(tr); }
    }
  }
  function stepPres(dt) {
    const p = S.pres; if (!p) return;
    p.t += dt; const t = p.t;
    if (p.quiet) return;
    const once = (k, at, fn) => { if (t >= at && !p.ev[k]) { p.ev[k] = 1; fn(); } };
    const palace = p.face === 1;
    switch (p.kind) {
      case 'great': case 'good': {
        const big = p.kind === 'great';
        if (palace) {
          p.dark = t < 0.55 ? 1 : 0;
          once('clunk', 0.55, () => { SND.clunk(); p.spot = 1; p.pal = 1; });
          once('fan', 0.75, () => SND.fanfare());
          once('conf', 1.3, () => confetti(big ? 230 : 120, -5.5, 5.5));
        } else {
          once('clunk', 0.1, () => { SND.clunk(); p.spot = 0.9; });
          once('chime', 0.35, () => { SND.sparkle(); if (p.opt.morning) { SND.birds(); for (let i = 0; i < 3; i++) spawnBird(-7.5, 5 + i * 0.6, 3 + i, 1); award('morning'); } if (big) confetti(90, -5, 5); });
        }
        once('clap', palace ? 2.0 : 0.8, () => { SND.applause(big ? 6 : 3.5); setAud(big ? 'cheer' : 'clap', big ? 6 : 4); if (big) throwBouquets(5); });
        once('b', palace ? 2.4 : 1.2, () => { if (big) { award('great'); S.show.great++; } else award('good'); });
        once('box', palace ? 5 : 3.2, () => SND.musicBox(true));
        break;
      }
      case 'meh':
        p.spot = 0.65; p.pal = palace ? 0.6 : 0;
        once('c', 0.5, () => { SND.claps(7); setAud('clap', 1.8); });
        break;
      case 'sleepy':
        p.spot = 0.55;
        once('c', 0.6, () => { SND.claps(3); setAud('sleep', 9); award('sleepy'); });
        break;
      case 'dizzy':
        p.spot = 0.75; p.pal = palace ? 0.7 : 0;
        once('c', 0.4, () => { SND.dizzy(); SND.claps(6); setAud('dizzy', 5); award('dizzy'); });
        break;
      case 'crooked':
        p.spot = 0.8;
        once('c', 0.4, () => { SND.claps(2); setAud('tilt', 7); award('crooked'); });
        break;
      case 'fail':
        p.spot = 0.75;
        once('c', 0.3, () => { SND.ooh(); setAud('oh', 4); });
        break;
      case 'fixed':
        p.spot = 1; p.pal = palace ? 1 : 0;
        once('c', 0.05, () => { SND.sparkle(); SND.applause(3); setAud('clap', 3.5); award('fixed'); });
        break;
      case 'side':
        p.spot = 0.55;
        once('c', 0.4, () => setAud('oh', 2.5));
        break;
    }
    if (p.opt.rewind) once('rw', 0.9, () => { SND.ooh(); setAud('wow', 3); });
    if (p.opt.fixup) once('fx', 0.05, () => { SND.click(); const st = spotTarget(); sparkBurst(st.x, st.y, st.k, 10); });
    // 絵が入れ替わったまま見せると、客席が笑う
    const paint = PAINTS[S.paint[p.face]];
    if (paint !== (p.face ? 'night' : 'street') && p.kind !== 'side') once('odd', 2.8, () => { SND.laugh(1.4); if (A.mode === 'idle') setAud('laugh', 2.5); });
  }

  // ---------------- 幕を引く → いろいろな終わり方 ----------------
  function curtainGeom() {
    const k = F / (0.3 - CAM.z), p = easeIO(S.curtain), w = lerp(7.2, 1.05, p) * k;
    return { k: k, w: w, lx: CX - 7.15 * k, rx: CX + 7.15 * k, yTop: HY - (7.5 - CAM.y) * k, yBot: HY + CAM.y * k };
  }
  function curtainHit(x, y) {
    const g = curtainGeom(), m = 22 * SC;
    if (y < g.yTop || y > g.yBot) return false;
    return (x > g.lx - m && x < g.lx + g.w + m) || (x > g.rx - g.w - m && x < g.rx + m);
  }
  function drawTiebacks() {
    if (S.curtain < 0.6) return;
    const g = curtainGeom(), a = clamp((S.curtain - 0.6) / 0.4, 0, 1), y = HY - (2.7 - CAM.y) * g.k, kk = g.k;
    const lt = clamp(0.35 + 0.65 * Math.max(L.house, 0.55 * L.foot + 0.35 * L.wash[0]), 0, 1);
    ctx.globalAlpha = a;
    for (const sd of [-1, 1]) {
      const x0 = sd < 0 ? g.lx : g.rx, x1 = sd < 0 ? g.lx + g.w : g.rx - g.w;
      ctx.strokeStyle = 'rgb(' + (220 * lt | 0) + ',' + (178 * lt | 0) + ',' + (80 * lt | 0) + ')'; ctx.lineWidth = Math.max(2, kk * 0.07);
      ctx.beginPath(); ctx.moveTo(x0, y - kk * 0.35); ctx.quadraticCurveTo((x0 + x1) / 2, y + kk * 0.3, x1, y); ctx.stroke();
      const sw = Math.sin(S.t * 1.8 + sd) * 0.1 + Math.sin(S.t * 0.7) * 0.05;
      ctx.save(); ctx.translate(x1, y); ctx.rotate(sw);
      const gg = ctx.createLinearGradient(-kk * 0.15, 0, kk * 0.15, 0);
      gg.addColorStop(0, 'rgb(' + (120 * lt | 0) + ',' + (84 * lt | 0) + ',' + (20 * lt | 0) + ')'); gg.addColorStop(0.5, 'rgb(' + (255 * lt | 0) + ',' + (236 * lt | 0) + ',' + (160 * lt | 0) + ')'); gg.addColorStop(1, 'rgb(' + (140 * lt | 0) + ',' + (98 * lt | 0) + ',' + (26 * lt | 0) + ')');
      ctx.fillStyle = gg;
      ctx.beginPath(); ctx.arc(0, kk * 0.05, kk * 0.1, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-kk * 0.06, kk * 0.12); ctx.lineTo(kk * 0.06, kk * 0.12); ctx.lineTo(kk * 0.16, kk * 0.6); ctx.lineTo(-kk * 0.16, kk * 0.6); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = gg; ctx.lineWidth = Math.max(1, kk * 0.025);
      ctx.beginPath(); for (let i = -3; i <= 3; i++) { ctx.moveTo(i * kk * 0.045, kk * 0.58); ctx.lineTo(i * kk * 0.05, kk * 0.75); } ctx.stroke();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
  function closeCurtain() {
    if (S.phase !== 'play') return;
    const kind = (countFails() > 0 || S.hot || Math.abs(S.omega) > 0.6) ? 'oops' : S.show.mis >= 2 ? 'laugh' : S.show.great >= 1 ? 'bravo' : 'plain';
    S.phase = 'ending'; S.end = { kind: kind, t: 0, ev: {}, tc: null, bumps: [], mouse: null };
    S.curtTgt = 0; S.level = 0; S.grab = null; SND.whoosh(); SND.musicBox(false);
  }
  function resetStage() {
    for (const o of PROPS) {
      o.st = 'on'; setPos(o, o.hx, o.hz); o.tilt = o.tiltTgt = o.tiltV = 0; o.hop = o.hopV = 0; o.vx = o.vz = 0; o.sliding = false; o.path.length = 0;
      o.bloom = 1; o.petOut = 0; o.light = 1; o.lit = 1; o.snow = 0; o.fx = 0; o.bird = false; o.hopN = 0;
    }
    petalsA.length = 0; puffs.length = 0; conf.length = 0; bouq.length = 0; fish.length = 0; flakes.length = 0; sprk.length = 0; hearts.length = 0; bub.length = 0;
    S.heat = 0; S.hot = false; L.heat = 0; S.level = 0; S.omega = 0; S.alpha = 0; S.wPrev = 0; S.snowF = 0; S.failFlag = false;
    S.th = Math.round(S.th / TAU) * TAU; S.pres = null; S.lastPres = null; S.turn = null; S.grab = null; MOUSE.hidden = true;
    S.day++; save(); SND.musicBox(false);
  }
  const CM = { cx: 0, cz: -5.75, ms: 'wave', mt: 0, msc: 1, mdir: 1 };
  function stepEnding(dt) {
    const e = S.end; e.t += dt;
    if (S.curtain < 0.02 && e.tc == null) e.tc = e.t;
    if (e.tc == null) return;
    const t = e.t - e.tc;
    const once = (k, at, fn) => { if (t >= at && !e.ev[k]) { e.ev[k] = 1; fn(); } };
    once('reset', 0.05, resetStage);
    let endAt = 5;
    if (e.kind === 'bravo') {
      once('a', 0.2, () => { SND.fanfare(); SND.applause(6.5); setAud('cheer', 6.5); throwBouquets(8); confetti(150, -6, 6, -1.6, 0.2); award('endBravo'); });
      endAt = 7;
    } else if (e.kind === 'laugh') {
      once('m', 0.4, () => { e.mouse = 1; CM.ms = 'wave'; CM.mt = 0; CM.msc = 0; SND.squeak(); });
      once('b1', 1.4, () => { CM.ms = 'bow'; CM.mt = 0; SND.squeak(); });
      once('l', 1.6, () => { SND.laugh(2.6); SND.applause(4); setAud('laugh', 4.5); award('endLaugh'); });
      once('b2', 3.0, () => { CM.ms = 'bow'; CM.mt = 0; SND.squeak(); });
      once('w', 4.6, () => { CM.ms = 'wave'; CM.mt = 0; });
      endAt = 6.5;
    } else if (e.kind === 'oops') {
      for (let i = 0; i < 6; i++) once('b' + i, 0.3 + i * 0.55, () => { e.bumps.push({ x: (Math.random() - 0.5) * 9, y: 0.8 + Math.random() * 3.5, t: 0 }); SND.bump(); });
      once('ok', 3.9, () => { SND.sparkle(); SND.applause(3); setAud('clap', 3); award('endOops'); });
      endAt = 6;
    } else {
      once('a', 0.3, () => { SND.applause(4); setAud('clap', 4); });
    }
    if (e.mouse) { CM.mt += dt; CM.msc = Math.min(1, CM.msc + dt * 3); }
    for (const b of e.bumps) b.t += dt;
    if (t > endAt) {
      S.end = null; S.phase = 'curtain'; S.curtTgt = 1; S.firstShow = false; S.turned = false; S.idle = 0;
      S.show = { great: 0, mis: 0, fail: 0 };
    }
  }
  function drawEndFront() {
    const e = S.end; if (!e || e.tc == null) return;
    const g = curtainGeom(), t = e.t - e.tc;
    if (e.kind === 'bravo' || e.kind === 'laugh') {   // 幕の前のスポット
      const a = Math.min(1, t * 2) * 0.22, cx = CX, cy = HY - (2.4 - CAM.y) * g.k, r = g.k * 3.2;
      ctx.globalCompositeOperation = 'lighter';
      const gr = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      gr.addColorStop(0, 'rgba(255,240,210,' + a.toFixed(3) + ')'); gr.addColorStop(0.85, 'rgba(255,235,200,' + (a * 0.8).toFixed(3) + ')'); gr.addColorStop(1, 'rgba(255,235,200,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    }
    for (const b of e.bumps) {   // 幕の向こうで片付け中：幕がぽこっとふくらむ
      if (b.t > 0.8) continue;
      const u = b.t / 0.8, s = Math.sin(u * PI) * (1 + 0.25 * Math.sin(u * PI * 3)), x = CX + b.x * g.k, y = HY - (b.y - CAM.y) * g.k, r = g.k * (0.55 + 0.35 * s);
      // ふくらみの下側の影
      let gr = ctx.createRadialGradient(x + r * 0.15, y + r * 0.3, r * 0.3, x + r * 0.15, y + r * 0.3, r * 1.25);
      gr.addColorStop(0, 'rgba(20,0,4,' + (0.45 * s).toFixed(3) + ')'); gr.addColorStop(1, 'rgba(20,0,4,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x + r * 0.15, y + r * 0.3, r * 1.25, 0, TAU); ctx.fill();
      // ふくらんだ所に光が当たる
      gr = ctx.createRadialGradient(x - r * 0.25, y - r * 0.25, 0, x, y, r);
      gr.addColorStop(0, 'rgba(255,170,160,' + (0.6 * s).toFixed(3) + ')'); gr.addColorStop(0.55, 'rgba(240,90,90,' + (0.25 * s).toFixed(3) + ')'); gr.addColorStop(1, 'rgba(120,10,20,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    }
    if (e.mouse) {
      const th = theta, w0 = L.wash[0], w1 = L.wash[1], w2 = L.wash[2];
      setTheta(0); L.wash[0] = 1; L.wash[1] = 0.95; L.wash[2] = 0.9;
      drawMouse(CM);
      L.wash[0] = w0; L.wash[1] = w1; L.wash[2] = w2; setTheta(th);
    }
  }

  // ---------------- 巻き戻しの見た目 ----------------
  function drawRewind() {
    if (L.rew < 0.02) return;
    const a = L.rew;
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgba(90,170,255,' + (0.07 * a).toFixed(3) + ')';
    ctx.fillRect(fr.opL, fr.opT, fr.opR - fr.opL, fr.opB - fr.opT);
    // 横に流れる光の筋
    ctx.fillStyle = 'rgba(200,235,255,' + (0.1 * a).toFixed(3) + ')';
    for (let i = 0; i < 7; i++) {
      const y = fr.opT + ((i * 0.37 + S.t * 0.25) % 1) * (fr.opB - fr.opT), x = fr.opR - ((S.t * 1.7 + i * 0.29) % 1) * (fr.opR - fr.opL) * 1.4;
      ctx.fillRect(x, y, (fr.opR - fr.opL) * 0.3, Math.max(1, 2 * SC));
    }
    // ◀◀ の印
    const s = (fr.opR - fr.opL) * 0.035, x = fr.opR - s * 3.2, y = fr.valB + s * 2.2;
    ctx.fillStyle = 'rgba(160,225,255,' + (0.55 * a * (0.75 + 0.25 * Math.sin(S.t * 8))).toFixed(3) + ')';
    for (const ox of [0, s * 1.1]) { ctx.beginPath(); ctx.moveTo(x + ox - s, y); ctx.lineTo(x + ox, y - s * 0.75); ctx.lineTo(x + ox, y + s * 0.75); ctx.closePath(); ctx.fill(); }
    ctx.globalCompositeOperation = 'source-over';
  }

  // ---------------- 照明 ----------------
  function stepLights(dt) {
    const c = Math.cos(S.th);
    const w0 = sm((c - 0.2) / 0.65), w1 = sm((-c - 0.2) / 0.65), wm = Math.max(0, 1 - w0 - w1);
    S.w0 = w0; S.w1 = w1;
    mix3(facePal(0), w0, LS.change, wm, facePal(1), w1);
    tgt.spot = 0;
    const rates = { wash: 1.6, def: 1.5 };
    const p = S.pres;
    if (p) {
      tgt.spot = p.spot; tgt.pal = Math.max(tgt.pal, p.pal * w1);
      if (p.dark) { tgt.wash[0] = 0.09; tgt.wash[1] = 0.09; tgt.wash[2] = 0.16; tgt.foot = 0; tgt.pal = 0.15; rates.wash = 5; }
      else if (p.ev.clunk && p.t < 1.2) { rates.wash = 1.1; rates.pal = 0.9; rates.foot = 0.8; }
      rates.spot = 22;
    }
    approach(dt, rates);
    L.rew += ((S.rewT > 0.2 ? 1 : 0) - L.rew) * (1 - Math.exp(-dt * 5));
  }

  // ---------------- 進行 ----------------
  function step(dt) {
    S.t += dt;
    if (S.t > 0.6) {
      const rate = S.curtTgt > S.curtain ? 1 / 3.4 : (S.end && S.end.kind === 'oops' ? 1 / 0.9 : 1 / 2.0);
      const d = S.curtTgt - S.curtain;
      S.curtain = clamp(S.curtain + Math.sign(d) * Math.min(Math.abs(d), rate * dt), 0, 1);
    }
    if (S.phase === 'curtain' && S.curtain >= 1) { S.phase = 'play'; S.idle = 0; if (S.queued) { S.queued = false; S.queueT = 1.5; } }
    if (S.queueT > 0) { S.queueT -= dt; if (S.queueT <= 0 && S.phase === 'play') tapClapper(); }
    const th0 = S.th;
    if (S.phase === 'play') {
      S.idle += dt;
      stepPtrs();
      stepDisc(dt);
      const autoT = S.firstShow && !S.turned ? AUTO_START : 45;
      if (S.idle > autoT && S.level === 0 && !S.grab && Math.abs(S.omega) < 0.01 && !S.hot && !ptrs.size) { S.idle = 0; tapClapper(); }
    } else if (S.phase === 'ending') { stepDisc(dt); stepEnding(dt); }
    const dth = S.th - th0;
    setTheta(S.th);
    stepProps(dt); stepPetals(dt, dth); stepHeat(dt); stepFx(dt); stepMouse(dt); stepRoll(dt);
    if (S.phase === 'play') { stepTurn(dt); stepPres(dt); }
    // 逆回し＝巻き戻し
    if (S.omega < -0.12 && S.phase === 'play') S.rewT += dt; else S.rewT = 0;
    if (S.rewT > 0.2) {
      S.rewChirp -= dt; if (S.rewChirp <= 0) { SND.rewind(); S.rewChirp = 0.26; }
      if (S.turn && S.turn.rev > 1.0 && !S.turn.rwA) { S.turn.rwA = 1; award('rewind'); S.show.mis++; setAud('wow', 2.5); SND.ooh(); }
    }
    // 回るとハープが鳴る（前は上がり、逆は下がる）
    S.harpAcc += dth;
    const hs = PI / 9, hv = Math.min(1, Math.abs(S.omega) / 0.5);
    let guard = 0;
    while (S.harpAcc > hs && guard++ < 4) { S.harpAcc -= hs; SND.harp(++S.harpI, hv); }
    while (S.harpAcc < -hs && guard++ < 8) { S.harpAcc += hs; SND.harp(--S.harpI, hv); }
    if (Math.abs(S.harpAcc) > hs) S.harpAcc = 0;
    S.spinT -= dt; if (S.spinT <= 0) { SND.spin(S.phase === 'play' || S.phase === 'ending' ? S.omega : 0); S.spinT = 0.1; }
    // 全部直ったら拍手
    if (S.failFlag && S.phase === 'play' && !S.hot && Math.abs(S.omega) < 0.05 && !S.grab && countFails() === 0) {
      S.failFlag = false;
      if (S.pres && S.pres.kind === 'fail') present('fixed', S.pres.face);
      else { SND.sparkle(); SND.claps(10); setAud('clap', 2.5); award('fixed'); }
    }
    // 誘い：はじめは盆のふちが光って少し揺れる
    const resting = S.phase === 'play' && !S.turn && S.level === 0 && !S.grab;
    const hintOn = resting && S.idle > (S.turned ? 14 : 3);
    L.hint += ((hintOn ? 1 : 0) - L.hint) * (1 - Math.exp(-dt * 2));
    S.wig = hintOn && !S.turned ? Math.sin((S.idle - 3) * 1.6) * 0.03 * Math.min(1, (S.idle - 3) / 2) : S.wig * Math.exp(-dt * 5);
    stepLights(dt);
    const hT = S.t < 0.6 ? 1 : 0.12;
    L.house += (hT - L.house) * (1 - Math.exp(-dt * 0.9));
    for (const o of [HOUSE_A, HOUSE_B]) if (o.glowT > 0) o.glowT = Math.max(0, o.glowT - dt * 0.22);
    stepConf(dt); stepTaps(dt); stepAud(dt); stepBouq(dt); stepBadges(dt);
    if (saveT > 0) { saveT -= dt; if (saveT <= 0) flushSave(); }
  }

  const PROF = Q.has('prof') ? {} : null; let pt0 = 0;
  function PT(name) { if (!PROF) return; ctx.getImageData(0, 0, 1, 1); const t = performance.now(); PROF[name] = (PROF[name] || 0) + (t - pt0); pt0 = t; }
  function render(dt) {
    if (PROF) { ctx.getImageData(0, 0, 1, 1); pt0 = performance.now(); }
    setTheta(S.th + S.wig);
    for (const o of PROPS) if (o.st === 'floor' || o.st === 'hop' || o.st === 'carry') toLocal(o);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'low';
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    glows.length = 0;
    const cg = curtainGap();
    if (cg) { ctx.save(); ctx.beginPath(); ctx.rect(cg[0], 0, cg[1] - cg[0], cg[2]); ctx.rect(0, cg[2], W, H - cg[2]); ctx.clip(); }
    PT('clear');
    drawCyc();
    drawGlows(); PT('cyc');
    drawFloor(); floorExtras(); PT('floor');
    floorLight(); reflections(); PT('floorLight');
    shadows(); PT('shadows');
    drawHint();
    drawPetals(true); fixHints(); if (glows.length) drawGlows();
    sortObjects(); PT('sort');
    for (const o of order) { drawObj(o); if (glows.length) drawGlows(); PT(o.k === 'flat' ? 'flat:' + o.tex : o.k); }
    drawPetals(false); fixStars();
    drawFx(); PT('fx2');
    drawSpots();
    drawConf(false);
    drawDust(dt); PT('fx');
    drawSunBeam(); drawRewind(); PT('sunbeam');
    if (cg) ctx.restore();
    drawCurtains(); drawTiebacks(); PT('curtains');
    drawConf(true); drawBouq(); drawEndFront();
    drawFootlights(false);
    drawFrame(); PT('frame');
    drawFootlights(true);
    drawSpotBeams();
    drawAud(); drawBadges();
    drawTaps(); PT('beams');
  }

  // ---------------- 入力 ----------------
  const ptrs = new Map();
  function floorPt(x, y) { if (y <= HY + 1) return null; const k = (y - HY) / CAM.y; return [(x - CX) / k, F / k + CAM.z]; }
  // 書き割り（縦の板）のどこを触ったか。画面上で縦線は縦のままなので u は横位置だけで決まる
  function flatHit(ax, az, bx, bz, tx, h, x, y, minY) {
    PL(ax, 0, az); const xa = PX; PL(bx, 0, bz); const xb = PX;
    if ((x - xa) * (x - xb) > 0) return null;
    let lo = 0, hi = 1;
    for (let i = 0; i < 16; i++) { const m = (lo + hi) / 2; PL(ax + (bx - ax) * m, 0, az + (bz - az) * m); if ((PX < x) === (xa < xb)) lo = m; else hi = m; }
    const u = (lo + hi) / 2, k = PL(ax + (bx - ax) * u, 0, az + (bz - az) * u), yw = (PY - y) / k;
    const top = tx ? tx.tops[Math.round(u * (tx.tops.length - 1))] : h;
    if (yw < (minY || 0) || yw > top + 0.1) return null;
    return { u: u, yw: yw };
  }
  function hit(x, y) {
    if (S.phase === 'play' && S.curtain > 0.95 && curtainHit(x, y)) return { t: 'curtain' };
    if (y > audTop) for (let i = AUD.length - 1; i >= 0; i--) { const h = AUD[i]; if (Math.hypot(x - h.x, y - h.y) < h.r * 1.15) return { t: 'aud', h: h }; }
    for (let i = puffs.length - 1; i >= 0; i--) { const p = puffs[i]; if (p.small) continue; const k = P(p.x, p.y, p.z); if (Math.hypot(x - PX, y - PY) < p.r * k * 1.3 + 16 * SC) return { t: 'puff', i: i }; }
    for (const p of petalsA) if (p.st === 'rest' && p.z < DC.z) { P(p.x, p.y, p.z); if (Math.hypot(PX - x, PY - y) < 18 * SC) return { t: 'petals', fp: [p.x, p.z] }; }
    // 手前から順に。ちょうど触った小道具が最優先、ふちの近くなら一番近い小道具
    let near = null, nearD = 1e9;
    const m = 18 * SC;
    for (let i = order.length - 1; i >= 0; i--) {
      const o = order[i];
      if (o.k === 'div') {
        const front = camLz < 0;
        const r = front ? flatHit(-5, -0.15, 5, -0.15, null, 7.4, x, y, 1.25) : flatHit(5, 0.15, -5, 0.15, null, 7.4, x, y, 1.25);
        if (r) return near ? { t: 'prop', o: near } : { t: 'backdrop', f: front ? 0 : 1 };
        continue;
      }
      if (o.flat) {
        const r = flatHit(o.ax, o.az, o.bx, o.bz, T[o.tex], 0, x, y, 0);
        if (r) return near ? { t: 'prop', o: near } : side(o, camLx, camLz) > 0 ? { t: 'flat', o: o, r: r } : { t: 'disc' };
        continue;
      }
      const dx = Math.max(o.bx0 - x, 0, x - o.bx1), dy = Math.max(o.by0 - y, 0, y - o.by1);
      if (dx === 0 && dy === 0) return { t: 'prop', o: o };
      const d = Math.hypot(dx, dy * 1.4);
      if (d < m && d < nearD) { near = o; nearD = d; }
    }
    if (near) return { t: 'prop', o: near };
    const fp = floorPt(x, y);
    if (fp) {
      for (const p of petalsA) if (p.st === 'rest' && Math.hypot(p.x - fp[0], p.z - fp[1]) < 0.8) return { t: 'petals', fp: fp };
      return { t: Math.hypot(fp[0] - DC.x, fp[1] - DC.z) < DR + 0.2 ? 'disc' : 'floor', fp: fp };
    }
    return { t: 'disc' };
  }
  function onDown(id, x, y) {
    S.idle = 0;
    const h = hit(x, y);
    const p = { id: id, x0: x, y0: y, x: x, y: y, t0: S.t, h: h, mode: 'pending' };
    ptrs.set(id, p);
    if (h.t === 'puff') { popPuff(h.i); p.mode = 'done'; taps.push({ x: x, y: y, t: 0, a: Math.random() * TAU }); }
    else if (h.t === 'aud') { h.h.face = 2.2; SND.giggle(); p.mode = 'done'; }
  }
  function startDrag(p) {
    const t = p.h.t;
    if (S.phase !== 'play') { p.mode = 'done'; return; }
    if (t === 'curtain') { p.mode = 'curtain'; return; }
    if (t === 'prop' && p.h.o.st === 'floor') { p.mode = 'carry'; const o = p.h.o; o.st = 'carry'; o.wvx = o.wvz = 0; o.path.length = 0; SND.boing(1); return; }
    // 近くに花びらがあれば掃く。なければ盆をつかんで回す
    const fp = floorPt(p.x0, p.y0);
    if (t === 'petals' || (fp && petalsA.some(q => q.st === 'rest' && Math.hypot(q.x - fp[0], q.z - fp[1]) < 1.3))) { p.mode = 'sweep'; if (fp) collectPetals(fp[0], fp[1], 0.9); return; }
    if (S.grab) { p.mode = 'done'; return; }
    p.mode = 'grab';
    if (Math.abs(S.omega) > 0.35) { SND.brake(); if (Math.abs(S.omega) > 1.0 && S.turn) S.turn.jerk++; }
    S.grab = { id: p.id, x0: p.x0, x: p.x, th0: S.th, prev: S.th, wF: S.omega, kd: (F / (DC.z - DR - CAM.z)) * DR };
    S.level = 0; S.turned = true;
  }
  function stepPtrs() {
    for (const p of ptrs.values()) {
      if (p.mode !== 'pending' || S.t - p.t0 < 0.32) continue;
      startDrag(p);   // 長押し：盆をつかむ（回っていれば止める）
    }
  }
  function onMove(id, x, y) {
    const p = ptrs.get(id); if (!p) return;
    p.x = x; p.y = y;
    const dist = Math.hypot(x - p.x0, y - p.y0);
    if (p.mode === 'pending' && dist > 12 * SC) startDrag(p);
    if (p.mode === 'grab') { if (S.grab && S.grab.id === id) S.grab.x = x; }
    else if (p.mode === 'sweep') { const fp = floorPt(x, y); if (fp) collectPetals(fp[0], fp[1], 0.9); }
    else if (p.mode === 'carry') { const fp = floorPt(x, y), o = p.h.o; if (fp && o.st === 'carry') { o.wx = clamp(fp[0], -FLX, FLX); o.wz = clamp(fp[1], -0.35, FLZ); } }
    else if (p.mode === 'curtain' && dist > 30 * SC) {   // 幕を真ん中へ引くと閉まる。ほかの向きなら何もしない
      const toward = (p.x0 < CX ? 1 : -1) * (x - p.x0);
      if (toward > 30 * SC) closeCurtain();
      p.mode = 'done';
    }
  }
  function dropCarry(o) {
    if (o.st !== 'carry') return;
    PL(o.hx, 0, o.hz);
    if (Math.hypot(WX - o.wx, WZ - o.wz) < 1.9) { o.st = 'floor'; hopHome(o, true); return; }   // 近くで離すと、ぴょんと元の場所へ
    o.hopV = 0;
    if (Math.hypot(o.wx - DC.x, o.wz - DC.z) < DR - o.hw) { o.st = 'on'; toLocal(o); }
    else { o.st = 'floor'; o.tiltTgt = 0; }
    SND.thunk(1.3);
  }
  function onUp(id, x, y, cancel) {
    const p = ptrs.get(id); if (!p) return;
    ptrs.delete(id);
    if (p.mode === 'pending' && !cancel) doTap(p, x, y);
    else if (p.mode === 'grab') { if (S.grab && S.grab.id === id) S.grab = null; }
    else if (p.mode === 'carry') dropCarry(p.h.o);
    else if (p.mode === 'curtain' && !cancel) closeCurtain();
  }
  function doTap(p, x, y) {
    taps.push({ x: x, y: y, t: 0, a: Math.random() * TAU });
    const h = p.h;
    if (S.phase === 'curtain') { tapClapper(); return; }
    if (S.phase !== 'play') { SND.chime(); return; }
    // はじめての回転までは、どこを触っても盆が回る（最初のつかみ）
    if (S.firstShow && !S.turned && h.t !== 'aud' && h.t !== 'puff') { tapClapper(); return; }
    // 回っている間は、盆の上の物をたたいても拍子木になる（連打で速くできるように）
    const moving = S.level > 0 || Math.abs(S.omega) > 0.15;
    if (moving && ((h.t === 'prop' && (h.o.st === 'on' || h.o.st === 'down') && h.o.k !== 'mouse') || h.t === 'flat')) { tapClapper(); return; }
    if (h.t === 'backdrop' && S.roll[h.f] && S.roll[h.f].t < 0.9) { tapClapper(); return; }
    switch (h.t) {
      case 'curtain': closeCurtain(); break;
      case 'prop': tapProp(h.o, y); break;
      case 'flat': tapFlat(h.o); break;
      case 'backdrop': swapPaint(h.f); break;
      case 'petals': collectPetals(h.fp[0], h.fp[1], 1.0); break;
      case 'floor': if (!collectPetals(h.fp[0], h.fp[1], 1.0)) tapClapper(); break;
      default: tapClapper();
    }
  }
  function tapProp(o, y) {
    if (o.k === 'mouse') { if (o.ms === 'nap' || o.ms === 'paint') mouseWake(); else if (o.ms !== 'run') { SND.squeak(); o.ms = 'wave'; o.mt = 0; } return; }
    if (o.st === 'floor' || (o.st === 'on' && displaced(o))) { hopHome(o); return; }
    if (o.st === 'down') { o.st = 'on'; o.tiltV = 0; SND.boing(4); const k = PL(o.cx, 1, o.cz); sparkBurst(PX, PY, k, 6); return; }
    if (o.st !== 'on') return;
    const quick = S.t - o.tapT < 0.7; o.tapT = S.t; o.taps = quick ? o.taps + 1 : 1;
    const k = PL(o.cx, o.top * 0.7, o.cz), sx = PX, sy = PY;
    switch (o.k) {
      case 'barrel':
        if (o.taps >= 4) { o.taps = 0; topple(o, Math.random() < 0.5 ? -1 : 1); }   // たたきすぎると倒れる
        else { o.hopV = 2 + o.taps * 0.6; SND.boing(o.taps); }
        break;
      case 'crate': {
        o.fx = (o.fx % 4) + 1; o.fxT = 0; SND.surprise();
        PL(o.cx, 0.6, o.cz); const wx = WX, wz = WZ;
        if (o.fx === 2) { spawnBird(wx, 0.9, wz, Math.random() < 0.5 ? 1 : -1, 2.4); SND.birds(); }
        if (o.fx === 3) { const n0 = conf.length; confetti(30, wx - 0.7, wx + 0.7, wz - 0.5, wz + 0.5); for (let i = n0; i < conf.length; i++) conf[i].y = 0.9 + Math.random() * 2.4; }
        if (o.fx === 4) { for (let i = 0; i < 10; i++) bub.push({ x: wx + (Math.random() - 0.5) * 0.6, y: 0.7 + Math.random() * 0.4, z: wz, r: 0.06 + Math.random() * 0.1, ph: Math.random() * TAU }); SND.bubbles(); }
        break;
      }
      case 'bench':
        o.bird = !o.bird; o.birdT = 0; SND.birds();
        if (!o.bird) { PL(o.cx + 0.3, 1, o.cz + 0.2); spawnBird(WX, 1.0, WZ, 1, 1.6); }
        break;
      case 'tub':
        if (o.petOut > 0) { recallPetals(o); o.hopV = 1.2; break; }   // 空っぽの鉢をたたくと、散らばった花びらが帰ってくる
        if (o.bloom < 0.5) { SND.pop(); o.bloom = Math.min(1, o.bloom + 0.3); break; }
        o.bloom += 0.75; SND.chime(); sparkBurst(sx, sy, k, 4); o.hopV = 1.2;
        if (o.bloom > 3.1) spill(o, 16);   // 咲かせすぎると花があふれる
        break;
      case 'lamp': case 'gpost':
        if (o.taps >= 3) { o.light = 2; o.partyT = 5; SND.candy(); }
        else { o.light = o.light ? 0 : 1; SND.lamp(o.light); }
        o.shake = 0.03;
        break;
      case 'topi': o.hopV = 1.6; o.shake = 0.05; SND.boing(2); break;
      case 'stairs': { const u = clamp((o.by1 - y) / Math.max(1, o.by1 - o.by0), 0, 0.999); SND.note((u * 6) | 0); sparkBurst(sx, y, k, 3); break; }
    }
  }
  function tapFlat(o) {
    const tx = T[o.tex];
    if (o === PAL) {
      for (let i = 0; i < 6; i++) {
        const sp = tx.sparkles[(Math.random() * tx.sparkles.length) | 0], u = sp[0] / tx.w;
        const k = PL(o.ax + (o.bx - o.ax) * u, sp[1], o.az + (o.bz - o.az) * u); sparkBurst(PX, PY, k, 3);
      }
      SND.sparkle(); return;
    }
    o.glowT = 1.6; SND.lamp(1);
    if (o === HOUSE_A) {   // パン屋の煙突から煙がぽっぽっ
      const u = 1.7 / tx.w; PL(o.ax + (o.bx - o.ax) * u, 5.8, o.az + (o.bz - o.az) * u);
      for (let i = 0; i < 3; i++) smoke.push({ x: WX, y: 5.8 + i * 0.25, z: WZ, r: 0.15 + i * 0.05, t: -i * 0.25, life: 2.6 });
    } else SND.ding();
  }
  window.addEventListener('pointerdown', e => {
    SND.init();
    onDown(e.pointerId, e.clientX * SC, e.clientY * SC);
    if (e.cancelable) e.preventDefault();
  }, { passive: false });
  window.addEventListener('pointermove', e => onMove(e.pointerId, e.clientX * SC, e.clientY * SC), { passive: true });
  window.addEventListener('pointerup', e => onUp(e.pointerId, e.clientX * SC, e.clientY * SC));
  window.addEventListener('pointercancel', e => onUp(e.pointerId, e.clientX * SC, e.clientY * SC, true));
  window.addEventListener('touchend', () => SND.init(), { passive: true });
  window.addEventListener('touchstart', e => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  document.addEventListener('gesturestart', e => e.preventDefault());
  document.addEventListener('contextmenu', e => e.preventDefault());
  document.addEventListener('visibilitychange', () => { SND.suspend(document.hidden); if (document.hidden) flushSave(); });
  window.addEventListener('pagehide', flushSave);
  let rsT = 0;
  window.addEventListener('resize', () => { clearTimeout(rsT); rsT = setTimeout(layout, 150); });

  // ---------------- ループと負荷の自動調整 ----------------
  let last = performance.now(), slowAcc = 0, slowN = 0, cost = 0;
  function frame(ts) {
    const dt = Math.min(0.05, Math.max(0, (ts - last) / 1000)); last = ts;
    const t0 = performance.now();
    if (!MANUAL) step(dt);
    render(MANUAL ? 0 : dt);
    const c = performance.now() - t0;
    cost = cost * 0.95 + c * 0.05;
    // 重いときは解像度を下げる（iPad で 60fps を保つため）
    slowAcc += (dt > 0.024 || c > 14) ? 1 : 0; slowN++;
    if (slowN >= 120) {
      if (slowAcc > 70 && SC > 1.01) { capSC = Math.max(1, SC - 0.25); layout(); }
      slowAcc = 0; slowN = 0;
    }
    requestAnimationFrame(frame);
  }
  load();
  layout();
  requestAnimationFrame(frame);
  // 差し替え用の背景幕は、始まってから少しずつ準備しておく（初めて降ろす時に引っかからないように）
  [2, 3, 4].forEach((i, n) => setTimeout(() => { try { paintTex(i); } catch (e) { } }, 2500 + n * 700));

  // 確認用フック（ヘッドレス撮影）
  window.__f71 = {
    advance(sec, fps) { const f = fps || 30, n = Math.round(sec * f); for (let i = 0; i < n; i++) step(1 / f); render(1 / f); },
    down(x, y, id) { SND.init(); onDown(id || 1, x * SC, y * SC); },
    move(x, y, id) { onMove(id || 1, x * SC, y * SC); },
    up(x, y, id) { onUp(id || 1, x * SC, y * SC); },
    tap(x, y) { SND.init(); const X = x == null ? W / 2 : x * SC, Y = y == null ? H * 0.6 : y * SC; onDown(9, X, Y); onUp(9, X, Y); },
    state() {
      return {
        t: S.t, phase: S.phase, th: S.th, omega: S.omega, level: S.level, heat: S.heat, hot: S.hot, pres: S.pres && S.pres.kind, face: S.pres && S.pres.face,
        aud: A.mode, paint: S.paint.slice(), day: S.day, fails: countFails(), found: Object.keys(found), end: S.end && S.end.kind,
        props: PROPS.map(o => o.k + ':' + o.st), fix: PROPS.map(needsFix), petals: petalsA.length, puffs: puffs.length, mouse: MOUSE.hidden ? '-' : MOUSE.ms,
        SC: SC, W: W, H: H, cost: cost, ppm: ppmBuilt
      };
    },
    // 世界座標 → 画面（CSS px）
    scr(x, y, z) { P(x, y, z); return [PX / SC, PY / SC]; },
    scrL(lx, y, lz) { setTheta(S.th); PL(lx, y, lz); return [PX / SC, PY / SC]; },
    prop(i) { const o = PROPS[i]; setTheta(S.th); PL(o.cx, o.top * 0.5, o.cz); return { k: o.k, st: o.st, x: PX / SC, y: PY / SC }; },
    puffAt(i) { const p = puffs[i]; if (!p) return null; P(p.x, p.y, p.z); return [PX / SC, PY / SC]; },
    tassel() { const g = curtainGeom(); return [(g.lx + g.w * 0.5) / SC, (HY - (2.7 - CAM.y) * g.k) / SC]; },
    benchStep(n) { const t0 = performance.now(); for (let i = 0; i < n; i++) step(1 / 60); return (performance.now() - t0) / n; },
    benchRender(n) { const t0 = performance.now(); for (let i = 0; i < n; i++) render(1 / 60); ctx.getImageData(0, 0, 1, 1); return (performance.now() - t0) / n; },
    bench(n) { const t0 = performance.now(); for (let i = 0; i < n; i++) { step(1 / 60); render(1 / 60); } return (performance.now() - t0) / n; },
    setTheta(t) { S.th = t; setTheta(t); render(0); },
    layers() { return { frameLit: frameLit, frameDim: frameDim, fr: fr }; },
    prof() { return PROF; },
    hitAt(x, y) { const h = hit(x * SC, y * SC); return h.t + (h.o ? ':' + (h.o.k || h.o.tex) : ''); },
    dbg() { return PROPS.map(o => ({ k: o.k, st: o.st, cx: +o.cx.toFixed(2), cz: +o.cz.toFixed(2), hx: o.hx, hz: o.hz, pet: o.petOut, bloom: +o.bloom.toFixed(2) })); },
    petalsScr() { return petalsA.filter(p => p.st === 'rest').map(p => { P(p.x, p.y, p.z); return [PX / SC, PY / SC]; }); },
    mouseScr() { setTheta(S.th); PL(MOUSE.cx, 0.4, MOUSE.cz); return [PX / SC, PY / SC]; }
  };
})();
