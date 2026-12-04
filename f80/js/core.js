/* f80 真空成形 — core: math helpers, shapes (SDF), camera, materials */
(function () {
  'use strict';
  const F = (window.F80 = window.F80 || {});

  // ---------- math helpers ----------
  const U = (F.U = {
    clamp: (v, a, b) => (v < a ? a : v > b ? b : v),
    lerp: (a, b, t) => a + (b - a) * t,
    sstep: (a, b, x) => {
      let t = (x - a) / (b - a);
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      return t * t * (3 - 2 * t);
    },
    easeInOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    easeOut: (t) => 1 - Math.pow(1 - t, 3),
    easeIn: (t) => t * t,
    easeOutBack: (t) => {
      const c1 = 1.70158, c3 = c1 + 1;
      return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    },
    hash: (x, y) => {
      const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
      return h - Math.floor(h);
    },
  });
  U.vnoise = function (x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = U.hash(xi, yi), b = U.hash(xi + 1, yi), c = U.hash(xi, yi + 1), d = U.hash(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  U.fbm = (x, y) => U.vnoise(x, y) * 0.5 + U.vnoise(x * 2.07 + 5.3, y * 2.07 + 1.7) * 0.25 + U.vnoise(x * 4.13 + 9.1, y * 4.13 + 3.3) * 0.125;
  U.rgba = (r, g, b, a) => 'rgba(' + (r | 0) + ',' + (g | 0) + ',' + (b | 0) + ',' + (a === undefined ? 1 : a) + ')';

  // ---------- signed distance functions (2D, plan view; +y = away from viewer) ----------
  const SDF = (F.SDF = {});
  // 5-point star (after Inigo Quilez). r = outer radius, rf = inner/outer ratio
  SDF.star5 = function (px, py, r, rf) {
    const k1x = 0.809016994375, k1y = -0.587785252292;
    const k2x = -k1x, k2y = k1y;
    px = Math.abs(px);
    let d = k1x * px + k1y * py;
    if (d > 0) { px -= 2 * d * k1x; py -= 2 * d * k1y; }
    d = k2x * px + k2y * py;
    if (d > 0) { px -= 2 * d * k2x; py -= 2 * d * k2y; }
    px = Math.abs(px);
    py -= r;
    const bax = rf * -k1y, bay = rf * k1x - 1;
    let h = (px * bax + py * bay) / (bax * bax + bay * bay);
    h = h < 0 ? 0 : h > r ? r : h;
    const qx = px - bax * h, qy = py - bay * h;
    const s = py * bax - px * bay;
    return Math.sqrt(qx * qx + qy * qy) * (s > 0 ? 1 : -1);
  };
  // heart (after Inigo Quilez): tip at (0,0), lobes up to y≈1.10, width ≈1.21
  SDF.heart = function (px, py) {
    px = Math.abs(px);
    if (py + px > 1.0) {
      const dx = px - 0.25, dy = py - 0.75;
      return Math.sqrt(dx * dx + dy * dy) - 0.35355339;
    }
    const ax = px, ay = py - 1.0;
    const m = 0.5 * Math.max(px + py, 0);
    const bx = px - m, by = py - m;
    return Math.sqrt(Math.min(ax * ax + ay * ay, bx * bx + by * by)) * (px - py > 0 ? 1 : -1);
  };
  // --- more primitives ---
  SDF.circle = (x, y, r) => Math.sqrt(x * x + y * y) - r;
  // ellipse (approximate distance, good enough for height fields)
  SDF.ellipse = function (x, y, a, b) {
    const k = Math.sqrt((x * x) / (a * a) + (y * y) / (b * b));
    return (k - 1) * Math.min(a, b);
  };
  SDF.capsule = function (x, y, ax, ay, bx, by, r) {
    const pax = x - ax, pay = y - ay, bax = bx - ax, bay = by - ay;
    let h = (pax * bax + pay * bay) / (bax * bax + bay * bay);
    h = h < 0 ? 0 : h > 1 ? 1 : h;
    const dx = pax - bax * h, dy = pay - bay * h;
    return Math.sqrt(dx * dx + dy * dy) - r;
  };
  // triangle (after Inigo Quilez)
  SDF.tri = function (px, py, x0, y0, x1, y1, x2, y2) {
    const e0x = x1 - x0, e0y = y1 - y0, e1x = x2 - x1, e1y = y2 - y1, e2x = x0 - x2, e2y = y0 - y2;
    const v0x = px - x0, v0y = py - y0, v1x = px - x1, v1y = py - y1, v2x = px - x2, v2y = py - y2;
    const cl = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
    const h0 = cl((v0x * e0x + v0y * e0y) / (e0x * e0x + e0y * e0y));
    const h1 = cl((v1x * e1x + v1y * e1y) / (e1x * e1x + e1y * e1y));
    const h2 = cl((v2x * e2x + v2y * e2y) / (e2x * e2x + e2y * e2y));
    const q0x = v0x - e0x * h0, q0y = v0y - e0y * h0;
    const q1x = v1x - e1x * h1, q1y = v1y - e1y * h1;
    const q2x = v2x - e2x * h2, q2y = v2y - e2y * h2;
    const s = e0x * e2y - e0y * e2x > 0 ? 1 : -1;
    let dd = q0x * q0x + q0y * q0y, sg = s * (v0x * e0y - v0y * e0x);
    let t = q1x * q1x + q1y * q1y;
    if (t < dd) dd = t;
    let u = s * (v1x * e1y - v1y * e1x);
    if (u < sg) sg = u;
    t = q2x * q2x + q2y * q2y;
    if (t < dd) dd = t;
    u = s * (v2x * e2y - v2y * e2x);
    if (u < sg) sg = u;
    return -Math.sqrt(dd) * (sg > 0 ? 1 : -1);
  };

  const smin = (a, b, k) => {
    const h = Math.max(k - Math.abs(a - b), 0) / k;
    return Math.min(a, b) - h * h * k * 0.25;
  };
  const smax = (a, b, k) => {
    const h = Math.max(k - Math.abs(a - b), 0) / k;
    return Math.max(a, b) + h * h * k * 0.25;
  };
  SDF.smin = smin;
  SDF.smax = smax;
  F.T0 = 0.008; // sheet thickness (world units, for optics + offsets)
  F.CUT = 0.075; // trim flange width around each container

  /* ---------- mold shapes ----------
   * A shape is a list of parts. Each part: { f(lx,ly) → signed distance (local, +y = away),
   *   k: 'flat' (extruded block, height H) | 'dome' (rounded object, height H, inner radius R), mat }
   * 'wood' parts are cut-out wooden molds; the other materials are things put on the platen
   * instead of a mold (a rubber duck, an apple, ...). */
  const P = (f, k, H, R, mat) => ({ f, k, H, R: R || 0.1, mat: mat || 'wood' });
  const SH = (F.SHAPES = {});
  SH.star = { parts: [P((x, y) => SDF.star5(x, y + 0.035, 0.315, 0.52) - 0.04, 'flat', 0.21)], bx: 0.38, by: 0.37 };
  SH.heart = { parts: [P((x, y) => SDF.heart(x / 0.54, y / 0.54 + 0.552) * 0.54 - 0.03, 'flat', 0.21)], bx: 0.37, by: 0.35 };
  SH.cat = {
    parts: [P((x, y) => {
      const head = SDF.circle(x, y + 0.05, 0.24);
      const ax = Math.abs(x);
      const ear = SDF.tri(ax, y, 0.21, 0.06, 0.04, 0.16, 0.2, 0.33) - 0.02;
      return smin(head, ear, 0.06) - 0.01;
    }, 'flat', 0.2)],
    bx: 0.28, by: 0.37,
    eyes: [[-0.09, -0.02], [0.09, -0.02]],
  };
  SH.fish = {
    parts: [P((x, y) => {
      const body = SDF.ellipse(x - 0.07, y, 0.25, 0.155);
      const tail = SDF.tri(x, y, -0.13, 0, -0.36, -0.16, -0.36, 0.16) - 0.015;
      return smin(body, tail, 0.05);
    }, 'flat', 0.19)],
    bx: 0.4, by: 0.19,
    eyes: [[0.21, 0.03]],
  };
  SH.bunny = {
    parts: [P((x, y) => {
      const head = SDF.circle(x, y + 0.11, 0.2);
      const ax = Math.abs(x);
      const ear = SDF.capsule(ax, y, 0.08, 0.04, 0.12, 0.33, 0.055);
      return smin(head, ear, 0.05);
    }, 'flat', 0.2)],
    bx: 0.23, by: 0.4,
    eyes: [[-0.07, -0.08], [0.07, -0.08]],
  };
  SH.duck = {
    parts: [
      P((x, y) => SDF.ellipse(x + 0.04, y + 0.01, 0.27, 0.2), 'dome', 0.14, 0.2, 'duck'),
      P((x, y) => SDF.circle(x + 0.27, y - 0.03, 0.06), 'dome', 0.15, 0.06, 'duck'),
      P((x, y) => SDF.circle(x - 0.12, y - 0.01, 0.13), 'dome', 0.27, 0.13, 'duck'),
      P((x, y) => SDF.ellipse(x - 0.26, y - 0.01, 0.085, 0.05), 'dome', 0.19, 0.05, 'beak'),
    ],
    bx: 0.36, by: 0.23,
  };
  SH.apple = {
    parts: [
      P((x, y) => SDF.circle(x, y + 0.02, 0.26), 'dome', 0.22, 0.26, 'apple'),
      P((x, y) => SDF.circle(x, y + 0.02, 0.022), 'flat', 0.27, 0.1, 'stem'),
      P((x, y) => {
        const c = 0.8, s = 0.6, lx = x - 0.07, ly = y - 0.03;
        return SDF.ellipse(lx * c + ly * s, -lx * s + ly * c, 0.075, 0.032);
      }, 'flat', 0.236, 0.1, 'leaf'),
    ],
    bx: 0.28, by: 0.3,
  };
  // banana: thick curved capsule, thinner towards the tips
  function bananaD(x, y) {
    const cx = 0, cy = -0.4, Ra = 0.44;
    const dx = x - cx, dy = y - cy;
    const a = Math.atan2(dy, dx);
    const a0 = (50 * Math.PI) / 180, a1 = (130 * Math.PI) / 180;
    const w = (u) => 0.088 - 0.045 * Math.pow(Math.abs(u * 2 - 1), 2.2);
    if (a >= a0 && a <= a1) {
      const u = (a - a0) / (a1 - a0);
      return Math.abs(Math.sqrt(dx * dx + dy * dy) - Ra) - w(u);
    }
    const p0x = cx + Math.cos(a0) * Ra, p0y = cy + Math.sin(a0) * Ra;
    const p1x = cx + Math.cos(a1) * Ra, p1y = cy + Math.sin(a1) * Ra;
    const d0 = Math.hypot(x - p0x, y - p0y), d1 = Math.hypot(x - p1x, y - p1y);
    return Math.min(d0, d1) - w(0);
  }
  SH.banana = {
    parts: [P((x, y) => bananaD(x, y + 0.03), 'dome', 0.14, 0.088, 'banana')],
    bx: 0.37, by: 0.2,
  };
  SH.donut = {
    parts: [P((x, y) => Math.abs(Math.sqrt(x * x + y * y) - 0.2) - 0.105, 'dome', 0.12, 0.105, 'donut')],
    bx: 0.32, by: 0.32,
  };
  F.SHAPE_ORDER = ['star', 'heart', 'cat', 'fish', 'duck', 'apple', 'bunny', 'banana', 'donut'];
  F.NORMAL_SHAPES = ['star', 'heart'];
  F.OBJECT_SHAPES = ['duck', 'apple', 'banana', 'donut'];

  F.makeMold = function (name, cx, cy) {
    const sh = SH[name];
    let H = 0;
    sh.parts.forEach((p) => { if (p.H > H) H = p.H; });
    return { type: name, shape: sh, parts: sh.parts, cx, cy, h: H, slope: 6.5, kr: 0.06, kf: 0.16, bx: sh.bx, by: sh.by, round: 0 };
  };

  // silhouette distance (union of parts)
  SDF.mold = function (m, x, y) {
    const lx = x - m.cx, ly = y - m.cy;
    const ps = m.parts;
    let d = ps[0].f(lx, ly);
    for (let i = 1; i < ps.length; i++) {
      const v = ps[i].f(lx, ly);
      if (v < d) d = v;
    }
    return d;
  };
  function partH(p, d, m) {
    if (d >= 0) return 0;
    if (p.k === 'flat') return smin(-d * m.slope, p.H, m.kr);
    const u = Math.min(-d / p.R, 1);
    return p.H * Math.sqrt(1 - (1 - u) * (1 - u));
  }
  function partF(p, d, m) {
    // sheet pulled tight over the part: rounded base fillet (+ rounded top edge for blocks)
    if (p.k === 'flat') return smin(smax(-d * m.slope, 0, m.kf), p.H, m.kr);
    const raw = d < 0 ? partH(p, d, m) : -d * m.slope;
    return smax(raw, 0, m.kf);
  }
  /* full evaluation at a world point. out[0]=silhouette distance, out[1]=solid height,
   * out[2]=formed-sheet height (excl. thickness), out[3]=index of the topmost part */
  SDF.evalMold = function (m, x, y, out, noForm) {
    const lx = x - m.cx, ly = y - m.cy;
    const ps = m.parts;
    let d = 9, h = 0, f = 0, top = 0;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      const v = p.f(lx, ly);
      if (v < d) d = v;
      const hh = partH(p, v, m);
      if (hh > h) { h = hh; top = i; }
      if (!noForm) {
        const ff = partF(p, v, m);
        if (ff > f) f = ff;
      }
    }
    out[0] = d; out[1] = h; out[2] = f; out[3] = top;
  };
  const EV = new Float64Array(4);
  SDF.moldHAt = function (m, x, y) {
    SDF.evalMold(m, x, y, EV, true);
    return EV[1];
  };

  F.MOLDS = [F.makeMold('star', -0.5, 0.0), F.makeMold('heart', 0.5, 0.0)];

  // ---------- plastic colours ----------
  // "target" = colour seen through one flat sheet (path ≈ 1.5 t0) over white
  F.COLORS = [
    { name: 'red', target: [0.96, 0.22, 0.24], edge: '#ff7b7b' },
    { name: 'yellow', target: [1.0, 0.86, 0.2], edge: '#ffe36e' },
    { name: 'green', target: [0.3, 0.84, 0.42], edge: '#8be89a' },
    { name: 'blue', target: [0.28, 0.62, 1.0], edge: '#8cc0ff' },
    { name: 'purple', target: [0.68, 0.4, 0.95], edge: '#c9a6ff' },
    { name: 'pink', target: [1.0, 0.52, 0.74], edge: '#ffadcf' },
  ];
  F.COLORS.forEach((c) => {
    c.sigma = c.target.map((v) => -Math.log(Math.max(0.02, v)) / 1.5);
    const h = (v) => Math.round(v * 255);
    c.css = 'rgb(' + h(c.target[0]) + ',' + h(c.target[1]) + ',' + h(c.target[2]) + ')';
  });

  // stacked sheets: absorption adds up, so yellow + blue looks green
  F.mixColors = function (idx) {
    if (idx.length === 1) return F.COLORS[idx[0]];
    const sg = [0, 0, 0];
    idx.forEach((i) => { for (let c = 0; c < 3; c++) sg[c] += F.COLORS[i].sigma[c]; });
    // a stack is thicker: keep the optical path per sheet, scale the absorption a little down
    const k = idx.length === 2 ? 0.8 : 0.62;
    const sigma = sg.map((v) => v * k);
    const target = sigma.map((v) => Math.exp(-v * 1.5));
    const h = (v) => Math.round(Math.min(1, v) * 255);
    const e = (v) => Math.round(Math.min(1, v * 0.6 + 0.4) * 255);
    return {
      name: 'mix' + idx.join(''), mix: idx.slice(), sigma, target,
      css: 'rgb(' + h(target[0]) + ',' + h(target[1]) + ',' + h(target[2]) + ')',
      edge: 'rgb(' + e(target[0]) + ',' + e(target[1]) + ',' + e(target[2]) + ')',
    };
  };

  // ---------- camera: orthographic, yaw psi then pitch phi ----------
  function Cam(phi, psi) {
    this.set(phi, psi);
    this.s = 100;
    this.ox = 0;
    this.oy = 0;
  }
  Cam.prototype.set = function (phi, psi) {
    this.phi = phi;
    this.psi = psi;
    this.sp = Math.sin(phi);
    this.cp = Math.cos(phi);
    this.ss = Math.sin(psi);
    this.cs = Math.cos(psi);
    // unit vector from surface towards camera (world)
    this.V = [this.cp * this.ss, -this.cp * this.cs, this.sp];
  };
  Cam.prototype.X = function (x, y) { return x * this.cs + y * this.ss; };
  Cam.prototype.T = function (x, y) { return -x * this.ss + y * this.cs; };
  Cam.prototype.px = function (x, y, z) { return this.ox + this.s * (x * this.cs + y * this.ss); };
  Cam.prototype.py = function (x, y, z) { return this.oy - this.s * ((-x * this.ss + y * this.cs) * this.sp + z * this.cp); };
  Cam.prototype.p = function (x, y, z) {
    return [this.ox + this.s * (x * this.cs + y * this.ss), this.oy - this.s * ((-x * this.ss + y * this.cs) * this.sp + z * this.cp)];
  };
  // depth along the view direction (bigger = further away)
  Cam.prototype.depth = function (x, y, z) { return (-x * this.ss + y * this.cs) * this.cp - z * this.sp; };
  // does a face with world normal n face the camera?
  Cam.prototype.facing = function (nx, ny, nz) { return nx * this.V[0] + ny * this.V[1] + nz * this.V[2]; };
  F.Cam = Cam;

  // key light (world, pointing towards the light)
  (function () {
    const l = [-0.42, -0.5, 0.86];
    const n = Math.hypot(l[0], l[1], l[2]);
    F.LIGHT = [l[0] / n, l[1] / n, l[2] / n];
  })();
})();
