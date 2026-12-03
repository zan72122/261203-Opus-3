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
  // circle / rounded square could be added later
  SDF.mold = function (m, x, y) {
    const lx = x - m.cx, ly = y - m.cy;
    if (m.type === 'star') return SDF.star5(lx, ly + m.oy, m.r, m.rf) - m.round;
    // heart
    const k = m.k;
    return SDF.heart(lx / k, ly / k + 0.552) * k - m.round;
  };

  // mold & formed-sheet profiles as a function of signed distance d to the base outline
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
  SDF.moldH = function (d, m) {
    // solid mold height (sharp base corner)
    if (d >= 0) return 0;
    return smin(-d * m.slope, m.h, m.kr);
  };
  SDF.formH = function (d, m) {
    // sheet pulled tight on the mold: rounded base fillet + rounded top edge (excl. thickness)
    const w = -d * m.slope;
    return smin(smax(w, 0, m.kf), m.h, m.kr);
  };

  F.MOLDS = [
    { type: 'star', cx: -0.5, cy: 0.0, oy: 0.035, r: 0.315, rf: 0.52, round: 0.04, h: 0.21, slope: 6.5, kr: 0.06, kf: 0.16 },
    { type: 'heart', cx: 0.5, cy: 0.0, k: 0.54, round: 0.03, h: 0.21, slope: 6.5, kr: 0.06, kf: 0.16 },
  ];
  // bounding radius (plan) for each mold, used for sprites/cutting
  F.MOLDS.forEach((m) => {
    m.bx = m.type === 'star' ? 0.38 : 0.37;
    m.by = m.type === 'star' ? 0.37 : 0.35;
  });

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
