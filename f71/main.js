'use strict';
/* f71 回転舞台 — 劇場の回り舞台を Canvas 2D だけで再現する。
   座標はメートル。x 右、y 上、z 奥（客席→舞台）。観客の目は (0,5,-17)。
   画面は鉛直な投影面なので、鉛直な線は鉛直のまま映る。 */
(function () {
  const cv = document.getElementById('c');
  const ctx = cv.getContext('2d', { alpha: false });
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
  const AUTO_START = 24, TURN_DELAY = 0.9, TURN_DUR = 15;
  const S = { t: 0, phase: 'curtain', curtain: 0, queued: false, turnT: 0, theta0: 0, revealT: 0, afterT: 0, idle: 0, ev: {} };
  const L = {
    wash: [1, 0.93, 0.82], cycT: [0.33, 0.52, 0.78], cycB: [0.98, 0.72, 0.45],
    sun: 1, lamps: 1, spot: 0, pal: 0, stars: 0, foot: 0.75, house: 1, hint: 0
  };
  const LS = {
    street: { wash: [1.0, 0.93, 0.82], cycT: [0.3, 0.48, 0.76], cycB: [0.96, 0.7, 0.45], sun: 1, lamps: 1, spot: 0, pal: 0, stars: 0, foot: 0.75 },
    change: { wash: [0.42, 0.48, 0.74], cycT: [0.05, 0.08, 0.24], cycB: [0.16, 0.2, 0.42], sun: 0, lamps: 0.85, spot: 0, pal: 0, stars: 0.25, foot: 0.25 },
    dark: { wash: [0.17, 0.18, 0.3], cycT: [0.03, 0.04, 0.14], cycB: [0.08, 0.08, 0.22], sun: 0, lamps: 0.5, spot: 0, pal: 0, stars: 0.4, foot: 0.08 },
    palace: { wash: [1.0, 0.91, 0.79], cycT: [0.05, 0.07, 0.24], cycB: [0.36, 0.22, 0.5], sun: 0, lamps: 0.2, spot: 1, pal: 1, stars: 1, foot: 0.85 }
  };
  const tgt = { wash: [0, 0, 0], cycT: [0, 0, 0], cycB: [0, 0, 0] };
  function mixState(a, b, t) {
    for (const k of ['wash', 'cycT', 'cycB']) for (let i = 0; i < 3; i++) tgt[k][i] = lerp(a[k][i], b[k][i], t);
    for (const k of ['sun', 'lamps', 'spot', 'pal', 'stars', 'foot']) tgt[k] = lerp(a[k], b[k], t);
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
  function prop(k, x, z, hw, hd, top, extra) {
    const o = { k: k, flat: false, cx: x, cz: z, x0: x - hw, x1: x + hw, z0: z - hd, z1: z + hd, top: top };
    if (extra) for (const kk in extra) o[kk] = extra[kk];
    OB.push(o); return o;
  }
  const DIV = { k: 'div', flat: true, ax: -5, az: 0, bx: 5, bz: 0, nx: 0, nz: -1, cx: 0, cz: 0, h: 7.4 };
  OB.push(DIV);
  const A42 = 42 * PI / 180;
  flatAt(-3.85, -1.25, A42, 2.45, 'houseA');
  flatAt(3.85, -1.25, -A42, 2.45, 'houseB');
  const PAL = flatAt(0, 1.3, PI, 9, 'palace');
  prop('lamp', -2.3, -2.85, 0.16, 0.16, 3.7);
  prop('lamp', 2.4, -3.05, 0.16, 0.16, 3.7);
  prop('bench', 1.35, -1.05, 0.72, 0.26, 0.95);
  prop('barrel', -2.35, -0.95, 0.28, 0.28, 0.82);
  prop('barrel', -1.75, -1.45, 0.28, 0.28, 0.82);
  prop('crate', 2.45, -0.85, 0.3, 0.3, 0.6);
  prop('tub', -1.0, -3.75, 0.32, 0.32, 0.95, { fl: ['#e94a6a', '#ffd23f', '#ffffff'] });
  prop('tub', 0.85, -3.9, 0.32, 0.32, 0.95, { fl: ['#b05cd6', '#ff7f50', '#ffffff'] });
  prop('stairs', 0, 2.25, 1.5, 0.9, 0.9);
  prop('gpost', -2.1, 2.95, 0.2, 0.2, 2.9);
  prop('gpost', 2.1, 2.95, 0.2, 0.2, 2.9);
  prop('topi', -3.5, 2.35, 0.42, 0.42, 2.1);
  prop('topi', 3.5, 2.35, 0.42, 0.42, 2.1);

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
    PL(o.cx, 0, o.cz); o.d = WZ;
    o.bx0 = x0; o.bx1 = x1; o.by0 = y0; o.by1 = y1;
  }
  function sortObjects() {
    const n = OB.length;
    for (const o of OB) bboxOf(o);
    adj.fill(0, 0, n * n); indeg.fill(0, 0, n); used.fill(0, 0, n);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = OB[i], b = OB[j];
      if (a.bx1 < b.bx0 || b.bx1 < a.bx0 || a.by1 < b.by0 || b.by1 < a.by0) continue;
      if (cmp(a, b) < 0) { adj[i * n + j] = 1; indeg[j]++; } else { adj[j * n + i] = 1; indeg[i]++; }
    }
    order.length = 0;
    for (let s = 0; s < n; s++) {
      let best = -1;
      for (let i = 0; i < n; i++) if (!used[i] && indeg[i] === 0 && (best < 0 || OB[i].d > OB[best].d)) best = i;
      if (best < 0) for (let i = 0; i < n; i++) if (!used[i] && (best < 0 || OB[i].d > OB[best].d)) best = i;
      used[best] = 1; order.push(OB[best]);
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
  function drawTex(tx, ax, az, bx, bz, nx, nz, mult) {
    const n = strips(ax, az, bx, bz, tx.h);
    const avgA = (SXa[n] - SXa[0]) / tx.cv.width;
    const mip = avgA < 0.3 ? 2 : avgA < 0.62 ? 1 : 0;
    const img = tx.mips[mip], tw = img.width, th = img.height;
    for (let i = 0; i < n; i++) {
      const sx0 = tw * i / n, sw = tw / n;
      const x0 = SXa[i], x1 = SXa[i + 1];
      if (x1 <= x0) continue;
      const a = (x1 - x0) / sw, b = (SYT[i + 1] - SYT[i]) / sw;
      const d = ((SYB[i] - SYT[i]) + (SYB[i + 1] - SYT[i + 1])) * 0.5 / th;
      const ext = i < n - 1 ? Math.min(1.2 / a, tw - sx0 - sw) : 0;
      ctx.setTransform(a, b, 0, d, x0 - a * sx0, SYT[i] - b * sx0);
      ctx.drawImage(img, sx0, 0, sw + ext, th, sx0, 0, sw + ext, th);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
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
      const ly = yb - w(3.1), on = L.lamps;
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
      for (const gp of globes) { PL(o.cx, 2.35, o.cz); ctx.moveTo(PX, PY); PL(o.cx + gp[0] * CT0(), gp[1] - 0.08, o.cz); ctx.lineTo(PX, PY); }
      ctx.stroke();
      const on = 0.45 + 0.55 * L.pal;
      for (const gp of globes) {
        const k2 = PL(o.cx + gp[0] * CT0(), gp[1], o.cz);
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
      for (let i = 0; i < 16; i++) {
        const a = R() * TAU, d = Math.sqrt(R()) * 0.85;
        const c = o.fl[i % 3];
        const cr = parseInt(c.slice(1, 3), 16), cg = parseInt(c.slice(3, 5), 16), cb = parseInt(c.slice(5, 7), 16);
        ctx.fillStyle = shadeCol(cr, cg, cb, 1); ctx.beginPath(); ctx.arc(x + Math.cos(a) * r * d, y + Math.sin(a) * r * 0.55 * d - r * 0.25, r * 0.15, 0, TAU); ctx.fill();
      }
    } else if (k === 'bench') {
      const list = [];
      const x0 = o.cx - 0.7, x1 = o.cx + 0.7, z0 = o.cz - 0.22, z1 = o.cz + 0.22;
      boxFaces(x0, x1, 0.4, 0.46, z0, z1, [150, 100, 58], list);
      boxFaces(x0, x1, 0.55, 0.92, z1 - 0.05, z1, [150, 100, 58], list);
      for (const lx of [x0 + 0.08, x1 - 0.12]) boxFaces(lx, lx + 0.04, 0, 0.4, z0 + 0.04, z1 - 0.02, [40, 44, 40], list);
      drawFaces(list);
    } else if (k === 'crate') {
      const list = [];
      boxFaces(o.cx - 0.3, o.cx + 0.3, 0, 0.6, o.cz - 0.3, o.cz + 0.3, [178, 140, 92], list);
      for (const f of list) f.after = (ff) => {
        const pts = ff.p; ctx.strokeStyle = shadeCol(90, 64, 36, 0.9); const kk = PL(pts[0][0], pts[0][1], pts[0][2]); ctx.lineWidth = Math.max(1, kk * 0.03);
        ctx.beginPath(); for (let i = 0; i < 4; i++) { PL(pts[i][0], pts[i][1], pts[i][2]); if (i === 0) ctx.moveTo(PX, PY); else ctx.lineTo(PX, PY); } ctx.closePath(); ctx.stroke();
        PL(pts[0][0], pts[0][1], pts[0][2]); ctx.beginPath(); ctx.moveTo(PX, PY); PL(pts[2][0], pts[2][1], pts[2][2]); ctx.lineTo(PX, PY); ctx.stroke();
      };
      drawFaces(list);
    } else if (k === 'stairs') {
      drawFaces(STAIR);
    }
  }
  function CT0() { return 1; }

  function drawObj(o) {
    if (o.k === 'div') {
      const front = camLz < 0;
      if (front) drawTex(T.street, -5, -0.15, 5, -0.15, 0, -1);
      else drawTex(T.night, 5, 0.15, -5, 0.15, 0, 1, 0.95);
      if (Math.abs(camLx) > 5) {
        const ex = camLx > 0 ? 5 : -5;
        const pts = [[ex, 0, -0.15], [ex, 0, 0.15], [ex, 7.4, 0.15], [ex, 7.4, -0.15]];
        ctx.fillStyle = shadeCol(150, 116, 74, faceS(camLx > 0 ? 1 : -1, 0, 0));
        ctx.beginPath(); for (let i = 0; i < 4; i++) { PL(pts[i][0], pts[i][1], pts[i][2]); if (i === 0) ctx.moveTo(PX, PY); else ctx.lineTo(PX, PY); } ctx.closePath(); ctx.fill();
      }
      if (!front && L.stars > 0.02) {
        const tx = T.night, t = S.t;
        for (let i = 0; i < tx.stars.length; i++) {
          const st = tx.stars[i], u = st[0] / tx.w;
          const tw = 0.5 + 0.5 * Math.sin(t * (1.3 + (i % 7) * 0.37) + i * 2.1);
          const k = PL(5 - 10 * u, st[1], 0.15);
          glow(PX, PY, k * (0.12 + 0.1 * tw), SPR.star, L.stars * (0.3 + 0.7 * tw * tw));
        }
      }
      return;
    }
    if (o.flat) {
      const tx = T[o.tex];
      const vis = side(o, camLx, camLz) > 0;
      if (vis) drawTex(tx, o.ax, o.az, o.bx, o.bz, o.nx, o.nz);
      else drawBack(o, tx);
      if (vis && o === PAL) palaceFx(tx);
      return;
    }
    drawProp(o);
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
    const k = PL(0, 2.25, 1.6);
    return { x: PX, y: PY, r: k * 2.75, k: k };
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
  function confetti(n, x0, x1) {
    for (let i = 0; i < n && conf.length < 320; i++) {
      conf.push({
        x: lerp(x0, x1, Math.random()), y: 7.6 + Math.random() * 3.5, z: 0.8 + Math.random() * 6.5,
        vy: -(0.45 + Math.random() * 0.4), sw: Math.random() * TAU, sws: 1 + Math.random() * 2, spin: Math.random() * TAU, sps: 4 + Math.random() * 8,
        c: CONF_COL[(Math.random() * CONF_COL.length) | 0], life: 0, land: 0
      });
    }
  }
  function stepConf(dt) {
    for (let i = conf.length - 1; i >= 0; i--) {
      const c = conf[i];
      c.life += dt;
      if (c.y > 0.01) {
        c.y += c.vy * dt; c.sw += c.sws * dt; c.spin += c.sps * dt;
        c.x += Math.sin(c.sw) * 0.35 * dt;
        if (c.y <= 0.01) { c.y = 0.01; c.land = 0; }
      } else { c.land += dt; }
      if (c.land > 6 || c.life > 30) conf.splice(i, 1);
    }
  }
  function drawConf() {
    if (!conf.length) return;
    for (const c of conf) {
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

  // ---------------- 進行 ----------------
  function startTurn() {
    if (S.phase !== 'street' && S.phase !== 'curtain') return;
    S.phase = 'turning'; S.turnT = 0; S.theta0 = theta;
    SND.clap();
  }
  function step(dt) {
    S.t += dt;
    if (S.t > 0.6) S.curtain = Math.min(1, S.curtain + dt / 3.4);
    const rates = { wash: 1.6, def: 1.5 };
    switch (S.phase) {
      case 'curtain':
        mixState(LS.street, LS.street, 0);
        if (S.curtain >= 1) { S.phase = 'street'; S.idle = 0; }
        break;
      case 'street': {
        S.idle += dt;
        mixState(LS.street, LS.street, 0);
        // しばらく触らなければ、盆がほんの少し揺れて「回るよ」と誘う
        const h = S.idle > 3 ? 1 : 0;
        L.hint += (h - L.hint) * (1 - Math.exp(-dt * 2));
        const wig = S.idle > 3 ? Math.sin((S.idle - 3) * 1.6) * 0.03 * Math.min(1, (S.idle - 3) / 2) : 0;
        setTheta(wig);
        if (S.t >= AUTO_START || (S.queued && S.idle > 1.5)) startTurn();
        break;
      }
      case 'turning': {
        S.turnT += dt;
        L.hint += (0 - L.hint) * (1 - Math.exp(-dt * 4));
        const u = clamp((S.turnT - TURN_DELAY) / TURN_DUR, 0, 1);
        if (S.turnT > TURN_DELAY && !S.ev.rumble) { S.ev.rumble = 1; SND.rumbleStart(); }
        setTheta(S.theta0 + (PI - S.theta0) * easeIO(u));
        if (u < 0.75) mixState(LS.street, LS.change, sm((u - 0.06) / 0.36));
        else mixState(LS.change, LS.dark, sm((u - 0.75) / 0.25));
        rates.wash = 1.2;
        if (u > 0.84 && !S.ev.roll) { S.ev.roll = 1; SND.roll(TURN_DUR * 0.16 + 0.5); }
        if (u >= 1) { S.phase = 'reveal'; S.revealT = 0; SND.rumbleStop(); }
        break;
      }
      case 'reveal': {
        S.revealT += dt;
        const r = S.revealT;
        setTheta(PI);
        if (r < 0.55) { mixState(LS.dark, LS.dark, 0); tgt.wash[0] = 0.09; tgt.wash[1] = 0.09; tgt.wash[2] = 0.16; rates.wash = 5; }
        else {
          if (!S.ev.clunk) { S.ev.clunk = 1; SND.clunk(); }
          mixState(LS.dark, LS.palace, 1);
          if (r < 1.0) { tgt.wash[0] = 0.12; tgt.wash[1] = 0.12; tgt.wash[2] = 0.2; tgt.pal = 0.2; tgt.foot = 0; }
          rates.spot = 22; rates.wash = 1.1; rates.pal = 0.9; rates.stars = 0.8; rates.foot = 0.8;
          if (r > 0.75 && !S.ev.fan) { S.ev.fan = 1; SND.fanfare(); }
          if (r > 1.3 && !S.ev.conf) { S.ev.conf = 1; confetti(170, -5.5, 5.5); }
          if (r > 2.2 && !S.ev.clap) { S.ev.clap = 1; SND.applause(4.5); }
        }
        if (r > 5) { S.phase = 'after'; S.afterT = 0; SND.musicBox(true); }
        break;
      }
      case 'after': {
        S.afterT += dt;
        mixState(LS.palace, LS.palace, 0);
        const amp = 0.42 * sm(S.afterT / 9);
        setTheta(PI + amp * Math.sin(S.afterT * TAU / 26));
        break;
      }
    }
    if (S.phase === 'curtain' || S.phase === 'street') { setTheta(theta); }
    approach(dt, rates);
    // 客電
    const hT = S.t < 0.6 ? 1 : 0.12;
    L.house += (hT - L.house) * (1 - Math.exp(-dt * 0.9));
    stepConf(dt);
    stepTaps(dt);
  }

  const PROF = Q.has('prof') ? {} : null; let pt0 = 0;
  function PT(name) { if (!PROF) return; ctx.getImageData(0, 0, 1, 1); const t = performance.now(); PROF[name] = (PROF[name] || 0) + (t - pt0); pt0 = t; }
  function render(dt) {
    if (PROF) { ctx.getImageData(0, 0, 1, 1); pt0 = performance.now(); }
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
    drawFloor(); PT('floor');
    floorLight(); reflections(); PT('floorLight');
    shadows(); PT('shadows');
    drawHint();
    sortObjects(); PT('sort');
    for (const o of order) { drawObj(o); if (glows.length) drawGlows(); PT(o.k === 'flat' ? 'flat:' + o.tex : o.k); }
    drawSpots();
    drawConf();
    drawDust(dt); PT('fx');
    drawSunBeam(); PT('sunbeam');
    if (cg) ctx.restore();
    drawCurtains(); PT('curtains');
    drawFootlights(false);
    drawFrame(); PT('frame');
    drawFootlights(true);
    drawSpotBeams();
    drawTaps(); PT('beams');
  }

  // ---------------- 入力 ----------------
  function onTap(x, y) {
    taps.push({ x: x, y: y, t: 0, a: Math.random() * TAU });
    if (S.phase === 'curtain') { S.queued = true; SND.chime(); }
    else if (S.phase === 'street') startTurn();
    else if (S.phase === 'turning') SND.pop();
    else {
      SND.chime();
      // タップした辺りの上から紙吹雪
      const k = F / (DC.z - CAM.z);
      const wx = clamp((x - CX) / k, -5, 5);
      confetti(36, wx - 1.6, wx + 1.6);
    }
  }
  window.addEventListener('pointerdown', e => {
    SND.init();
    onTap(e.clientX * SC, e.clientY * SC);
    if (e.cancelable) e.preventDefault();
  }, { passive: false });
  window.addEventListener('touchend', () => SND.init(), { passive: true });
  window.addEventListener('touchstart', e => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  document.addEventListener('gesturestart', e => e.preventDefault());
  document.addEventListener('contextmenu', e => e.preventDefault());
  document.addEventListener('visibilitychange', () => SND.suspend(document.hidden));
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
  layout();
  requestAnimationFrame(frame);

  // 確認用フック（ヘッドレス撮影）
  window.__f71 = {
    advance(sec, fps) { const n = Math.round(sec * (fps || 30)); for (let i = 0; i < n; i++) step(1 / (fps || 30)); render(1 / 30); },
    tap(x, y) { SND.init(); onTap(x == null ? W / 2 : x * SC, y == null ? H * 0.6 : y * SC); },
    state() { return { t: S.t, phase: S.phase, theta: theta, SC: SC, W: W, H: H, cost: cost, ppm: ppmBuilt }; },
    bench(n) { const t0 = performance.now(); for (let i = 0; i < n; i++) { step(1 / 60); render(1 / 60); } return (performance.now() - t0) / n; },
    setTheta(t) { setTheta(t); render(0); },
    layers() { return { frameLit: frameLit, frameDim: frameDim, fr: fr }; },
    prof() { return PROF; }
  };
})();
