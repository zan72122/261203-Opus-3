/* f83 ロータリー切削 — core utilities: math, rng, noise, 3D camera + projection */
(function () {
  'use strict';
  const F = (window.F83 = window.F83 || {});

  F.clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  F.lerp = (a, b, t) => a + (b - a) * t;
  F.smooth = (t) => { t = F.clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  F.smoother = (t) => { t = F.clamp(t, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };
  F.TAU = Math.PI * 2;

  // deterministic RNG (mulberry32)
  F.rng = function (seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  // periodic harmonics (for closed outlines etc.)
  F.makeHarm = function (rand, kmin, kmax, ampFn) {
    const h = [];
    for (let k = kmin; k <= kmax; k++) h.push({ k, a: ampFn(k) * (0.4 + 0.9 * rand()), p: rand() * F.TAU });
    return h;
  };
  F.harm = function (h, x) {
    let s = 0;
    for (let i = 0; i < h.length; i++) { const e = h[i]; s += e.a * Math.cos(e.k * x + e.p); }
    return s;
  };

  // 2D value noise
  function hash2(i, j, seed) {
    let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(seed, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  F.hash2 = hash2;
  F.vnoise = function (x, y, seed) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed);
    const c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  F.fbm = function (x, y, seed, oct) {
    let s = 0, a = 0.5, f = 1, n = 0;
    for (let i = 0; i < oct; i++) { s += a * F.vnoise(x * f, y * f, seed + i * 17); n += a; a *= 0.5; f *= 2.03; }
    return s / n;
  };

  // colour helpers -----------------------------------------------------------
  F.rgb = function (r, g, b, a) {
    r = r < 0 ? 0 : r > 255 ? 255 : r | 0;
    g = g < 0 ? 0 : g > 255 ? 255 : g | 0;
    b = b < 0 ? 0 : b > 255 ? 255 : b | 0;
    return a === undefined ? 'rgb(' + r + ',' + g + ',' + b + ')' : 'rgba(' + r + ',' + g + ',' + b + ',' + a.toFixed(3) + ')';
  };
  F.mix3 = (c1, c2, t) => [c1[0] + (c2[0] - c1[0]) * t, c1[1] + (c2[1] - c1[1]) * t, c1[2] + (c2[2] - c1[2]) * t];
  // shade colour c by k, then blend towards haze colour by h
  F.shade = function (c, k, h, hz) {
    let r = c[0] * k, g = c[1] * k, b = c[2] * k;
    if (h > 0) { r += (hz[0] - r) * h; g += (hz[1] - g) * h; b += (hz[2] - b) * h; }
    return F.rgb(r, g, b);
  };

  // ---------------------------------------------------------------------------
  // Camera: left-handed view, +x right, +y up, looking along forward.
  class Camera {
    constructor() {
      this.px = 0; this.py = 0; this.pz = -5;
      this.rx = 1; this.ry = 0; this.rz = 0;
      this.ux = 0; this.uy = 1; this.uz = 0;
      this.wx = 0; this.wy = 0; this.wz = 1;
      this.f = 1000; this.cx = 0; this.cy = 0; this.near = 0.05;
      this.hazeDist = 60;
    }
    lookAt(px, py, pz, tx, ty, tz, roll) {
      this.px = px; this.py = py; this.pz = pz;
      let wx = tx - px, wy = ty - py, wz = tz - pz;
      let l = Math.hypot(wx, wy, wz); wx /= l; wy /= l; wz /= l;
      // right = up x fwd
      let rx = wz, ry = 0, rz = -wx;
      l = Math.hypot(rx, rz) || 1; rx /= l; rz /= l;
      // up = fwd x right
      let ux = wy * rz - wz * ry, uy = wz * rx - wx * rz, uz = wx * ry - wy * rx;
      if (roll) {
        const c = Math.cos(roll), s = Math.sin(roll);
        const nrx = rx * c + ux * s, nry = ry * c + uy * s, nrz = rz * c + uz * s;
        const nux = ux * c - rx * s, nuy = uy * c - ry * s, nuz = uz * c - rz * s;
        rx = nrx; ry = nry; rz = nrz; ux = nux; uy = nuy; uz = nuz;
      }
      this.rx = rx; this.ry = ry; this.rz = rz;
      this.ux = ux; this.uy = uy; this.uz = uz;
      this.wx = wx; this.wy = wy; this.wz = wz;
    }
    // world -> camera space into out[o..o+2]
    toCam(x, y, z, out, o) {
      const dx = x - this.px, dy = y - this.py, dz = z - this.pz;
      out[o] = dx * this.rx + dy * this.ry + dz * this.rz;
      out[o + 1] = dx * this.ux + dy * this.uy + dz * this.uz;
      out[o + 2] = dx * this.wx + dy * this.wy + dz * this.wz;
    }
    depth(x, y, z) {
      return (x - this.px) * this.wx + (y - this.py) * this.wy + (z - this.pz) * this.wz;
    }
    dist(x, y, z) { return Math.hypot(x - this.px, y - this.py, z - this.pz); }
    // project; writes sx,sy into out[0],out[1]; returns depth (<=near means invalid)
    proj(x, y, z, out) {
      const dx = x - this.px, dy = y - this.py, dz = z - this.pz;
      const cz = dx * this.wx + dy * this.wy + dz * this.wz;
      if (cz <= this.near) { out[0] = out[1] = 0; return cz; }
      const cx = dx * this.rx + dy * this.ry + dz * this.rz;
      const cy = dx * this.ux + dy * this.uy + dz * this.uz;
      const k = this.f / cz;
      out[0] = this.cx + cx * k; out[1] = this.cy - cy * k;
      return cz;
    }
    // pixel scale at depth
    scaleAt(cz) { return this.f / cz; }
    facing(nx, ny, nz, x, y, z) {
      return nx * (this.px - x) + ny * (this.py - y) + nz * (this.pz - z) > 0;
    }
  }
  F.Camera = Camera;

  // Polygon path builder with near-plane clipping ------------------------------
  const cbuf = new Float64Array(3 * 64), cbuf2 = new Float64Array(3 * 64);
  // pts: flat array [x,y,z,...] world. Adds path to ctx (moveTo..closePath). Returns true if something drawn.
  F.polyPath = function (ctx, cam, pts, n, noBegin) {
    n = n || pts.length / 3;
    let allIn = true;
    for (let i = 0; i < n; i++) {
      cam.toCam(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2], cbuf, i * 3);
      if (cbuf[i * 3 + 2] < cam.near) allIn = false;
    }
    let src = cbuf, m = n;
    if (!allIn) {
      // Sutherland–Hodgman against z >= near
      m = 0;
      const nr = cam.near;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const az = cbuf[i * 3 + 2], bz = cbuf[j * 3 + 2];
        const ain = az >= nr, bin = bz >= nr;
        if (ain) { cbuf2[m * 3] = cbuf[i * 3]; cbuf2[m * 3 + 1] = cbuf[i * 3 + 1]; cbuf2[m * 3 + 2] = az; m++; }
        if (ain !== bin) {
          const t = (nr - az) / (bz - az);
          cbuf2[m * 3] = cbuf[i * 3] + (cbuf[j * 3] - cbuf[i * 3]) * t;
          cbuf2[m * 3 + 1] = cbuf[i * 3 + 1] + (cbuf[j * 3 + 1] - cbuf[i * 3 + 1]) * t;
          cbuf2[m * 3 + 2] = nr; m++;
        }
      }
      if (m < 3) return false;
      src = cbuf2;
    }
    if (!noBegin) ctx.beginPath();
    for (let i = 0; i < m; i++) {
      const k = cam.f / src[i * 3 + 2];
      const sx = cam.cx + src[i * 3] * k, sy = cam.cy - src[i * 3 + 1] * k;
      if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
    return true;
  };

  F.fillPoly = function (ctx, cam, pts, style) {
    if (F.polyPath(ctx, cam, pts)) { ctx.fillStyle = style; ctx.fill(); return true; }
    return false;
  };

  // quick sprite makers ---------------------------------------------------------
  F.makeCanvas = function (w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  };
  F.radialSprite = function (size, stops) {
    const c = F.makeCanvas(size, size), g = c.getContext('2d');
    const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    for (const s of stops) gr.addColorStop(s[0], s[1]);
    g.fillStyle = gr; g.fillRect(0, 0, size, size);
    return c;
  };
})();
