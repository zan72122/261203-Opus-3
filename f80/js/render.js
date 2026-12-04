/* f80 真空成形 — per-pixel renderer for the forming area (platen + molds + translucent sheet)
 *
 * Orthographic camera with yaw+pitch. For a fixed screen column every view ray lies in the same
 * vertical plane, so a heightfield can be rasterised column by column ("voxel space" style).
 * The translucent sheet is handled by counting ray/sheet crossings per pixel and summing the
 * optical path through the plastic, so hollow shells (lifted containers) look doubly coloured.
 */
(function () {
  'use strict';
  const F = window.F80;
  const U = F.U, SDF = F.SDF;
  const R = (F.R = {});
  const BIG = 1e9;
  const F0 = 0.05;

  // ---------------------------------------------------------------- environment (reflections)
  // envMode 0 = studio (machine), 1 = window (finale)
  R.envMode = 0;
  let HC = 0, HH = 0, HZ = 1.0, HY0 = -0.78, HY1 = 0.72;
  R.setHeater = function (close, heat, z) {
    HC = close; HH = heat; if (z !== undefined) HZ = z;
  };
  const EO = new Float64Array(3);
  function env(px, py, pz, dx, dy, dz) {
    if (R.envMode === 1) { envWindow(px, py, pz, dx, dy, dz); return; }
    // room ambient
    if (dz >= 0) {
      EO[0] = 0.42 + 0.3 * dz; EO[1] = 0.41 + 0.3 * dz; EO[2] = 0.4 + 0.34 * dz;
    } else {
      EO[0] = 0.36 + 0.12 * dz; EO[1] = 0.32 + 0.12 * dz; EO[2] = 0.28 + 0.12 * dz;
    }
    if (dz > 0.02) {
      if (HC > 0.01) {
        const k = (HZ - pz) / dz;
        if (k > 0) {
          const qx = px + dx * k, qy = py + dy * k;
          if (qx > -1.15 && qx < 1.15 && qy > HY0 && qy < HY1) {
            const c = (qy - HY0 - 0.12) / 0.2;
            const f = c - Math.round(c);
            const line = Math.exp(-f * f * 55);
            const r = 0.3 + line * (0.2 + HH * 2.8) + HH * 0.45;
            const g = 0.3 + line * (0.18 + HH * 1.0) + HH * 0.14;
            const b = 0.31 + line * (0.16 + HH * 0.25) + HH * 0.03;
            EO[0] = EO[0] * (1 - HC) + r * HC; EO[1] = EO[1] * (1 - HC) + g * HC; EO[2] = EO[2] * (1 - HC) + b * HC;
            if (HC > 0.98) return;
          }
        }
      }
      const open = 1 - 0.6 * HC;
      // ceiling light tubes (long along x) behind the machine
      let k = (3.0 - pz) / dz;
      const qx = px + dx * k, qy = py + dy * k;
      if (qx > -3.2 && qx < 3.2) {
        const ex = qx < -2.6 ? (qx + 3.2) / 0.6 : qx > 2.6 ? (3.2 - qx) / 0.6 : 1;
        let m = 0;
        let d = Math.abs(qy - 2.75);
        if (d < 0.32) m += d < 0.14 ? 1 : 1 - (d - 0.14) / 0.18;
        d = Math.abs(qy - 3.95);
        if (d < 0.32) m += d < 0.14 ? 0.8 : 0.8 * (1 - (d - 0.14) / 0.18);
        m *= ex * open;
        EO[0] += 1.9 * m; EO[1] += 1.9 * m; EO[2] += 1.95 * m;
      }
      // big soft box overhead, front-left
      k = (3.6 - pz) / dz;
      const sx = Math.abs(px + dx * k + 0.9), sy = Math.abs(py + dy * k + 1.1);
      if (sx < 2.0 && sy < 1.4) {
        const m = (sx < 1.3 ? 1 : 1 - (sx - 1.3) / 0.7) * (sy < 0.8 ? 1 : 1 - (sy - 0.8) / 0.6) * open;
        EO[0] += 2.3 * m; EO[1] += 2.25 * m; EO[2] += 2.15 * m;
      }
    }
    // window on the left wall
    if (dx < -0.02) {
      const k = (-3.4 - px) / dx;
      const qy = py + dy * k, qz = pz + dz * k;
      if (qy > -1.6 && qy < 1.8 && qz > 0.1 && qz < 2.6) {
        let m = 1.25;
        if (Math.abs(qy - 0.1) < 0.05 || Math.abs(qz - 1.35) < 0.05) m = 0.15;
        EO[0] += m * 0.95; EO[1] += m * 1.0; EO[2] += m * 1.1;
      }
    }
    // warm wall behind the camera (gives front-facing walls a gentle sheen)
    if (dy < -0.3 && dz > -0.2) {
      const m = (-dy - 0.3) * 0.5;
      EO[0] += m * 0.5; EO[1] += m * 0.45; EO[2] += m * 0.38;
    }
  }
  function envWindow(px, py, pz, dx, dy, dz) {
    if (dz >= 0) {
      EO[0] = 0.36 + 0.25 * dz; EO[1] = 0.36 + 0.26 * dz; EO[2] = 0.38 + 0.3 * dz;
    } else {
      // white window sill below
      EO[0] = 0.72; EO[1] = 0.7; EO[2] = 0.66;
    }
    if (dy > 0.02) {
      const k = (2.2 - py) / dy;
      const qx = px + dx * k, qz = pz + dz * k;
      if (qx > -3.5 && qx < 3.5 && qz > -0.2 && qz < 3.4) {
        let m = 1.9;
        if (Math.abs(qx) < 0.06 || Math.abs(qz - 1.6) < 0.06) m = 0.25;
        EO[0] += m * 0.95; EO[1] += m * 1.0; EO[2] += m * 1.08;
      }
    }
    if (dz > 0.2) {
      const m = (dz - 0.2) * 1.2;
      EO[0] += m; EO[1] += m; EO[2] += m * 1.02;
    }
  }
  R.env = env;
  R.envOut = () => [EO[0], EO[1], EO[2]];

  // ---------------------------------------------------------------- transmission LUTs
  const LUTN = 512, PMAX = 12; // path in units of t0
  const LUTS = (LUTN - 1) / PMAX;
  R.makeLUT = function (color) {
    const L = new Float32Array(LUTN * 3);
    for (let k = 0; k < LUTN; k++) {
      const p = k / LUTS;
      L[k * 3] = Math.exp(-color.sigma[0] * p);
      L[k * 3 + 1] = Math.exp(-color.sigma[1] * p);
      L[k * 3 + 2] = Math.exp(-color.sigma[2] * p);
    }
    return L;
  };

  // ---------------------------------------------------------------- work area
  const SHEET_X = 1.02, SHEET_Y = 0.62, PLATEN_X = 1.0, PLATEN_Y = 0.6;
  F.SHEET_X = SHEET_X; F.SHEET_Y = SHEET_Y; F.PLATEN_X = PLATEN_X; F.PLATEN_Y = PLATEN_Y;

  // intersection of the vertical line X=const (rotated coords) with a world rect |x|<=ax,|y|<=ay  →  t range
  function tRange(cam, X, ax, ay) {
    let lo = -BIG, hi = BIG;
    const cs = cam.cs, ss = cam.ss;
    if (Math.abs(ss) > 1e-9) {
      const a = (X * cs - ax) / ss, b = (X * cs + ax) / ss;
      lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b));
    } else if (Math.abs(X * cs) > ax) return null;
    const a2 = (-ay - X * ss) / cs, b2 = (ay - X * ss) / cs;
    lo = Math.max(lo, Math.min(a2, b2)); hi = Math.min(hi, Math.max(a2, b2));
    if (hi <= lo) return null;
    return [lo, hi];
  }

  /* Build a column grid over the sheet footprint.
   *   lite = true  → only fields needed for the (static) solid image
   * Fine fields are column-major (index = i*NT + j). */
  const EVB = new Float64Array(4);
  R.buildWork = function (cam, Rs, molds, maxZ, lite) {
    const s = cam.s;
    const W = { cam, s, Rs, molds, lite: !!lite };
    let minX = BIG, maxX = -BIG, minY = BIG, maxY = -BIG;
    for (const sx of [-SHEET_X, SHEET_X])
      for (const sy of [-SHEET_Y, SHEET_Y])
        for (const z of [0, maxZ]) {
          const p = cam.p(sx, sy, z);
          minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
          minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
        }
    const rx = Math.floor(minX) - 1, ry = Math.floor(minY) - 2;
    const rw = Math.ceil(maxX) + 1 - rx, rh = Math.ceil(maxY) + 2 - ry;
    W.rect = { x: rx, y: ry, w: rw, h: rh };
    const BW = (W.BW = Math.ceil(rw * Rs));
    const BH = (W.BH = Math.ceil(rh * Rs));
    W.A = (cam.oy - ry) * Rs;
    W.B = s * Rs;
    W.dX = 1 / (s * Rs);
    W.X0 = (rx - cam.ox) / s + 0.5 * W.dX;
    let tMin = BIG, tMax = -BIG;
    for (const sx of [-SHEET_X, SHEET_X])
      for (const sy of [-SHEET_Y, SHEET_Y]) {
        const t = cam.T(sx, sy);
        tMin = Math.min(tMin, t); tMax = Math.max(tMax, t);
      }
    W.dt = 0.85 / (W.B * cam.sp);
    W.tS = tMin - W.dt;
    W.NT = Math.ceil((tMax - tMin) / W.dt) + 3;
    const NT = W.NT;
    W.rowBase = new Float32Array(NT);
    for (let j = 0; j < NT; j++) W.rowBase[j] = W.A - W.B * cam.sp * (W.tS + j * W.dt);
    W.sjS = new Int32Array(BW).fill(-1); W.sjE = new Int32Array(BW).fill(-1);
    W.pjS = new Int32Array(BW).fill(-1); W.pjE = new Int32Array(BW).fill(-1);
    for (let i = 0; i < BW; i++) {
      const X = W.X0 + i * W.dX;
      const r1 = tRange(cam, X, SHEET_X, SHEET_Y);
      if (r1) {
        W.sjS[i] = Math.max(1, Math.ceil((r1[0] - W.tS) / W.dt));
        W.sjE[i] = Math.min(NT - 2, Math.floor((r1[1] - W.tS) / W.dt));
        if (W.sjE[i] - W.sjS[i] < 2) { W.sjS[i] = -1; W.sjE[i] = -1; }
      }
      const r2 = tRange(cam, X, PLATEN_X, PLATEN_Y);
      if (r2) {
        W.pjS[i] = Math.max(1, Math.ceil((r2[0] - W.tS) / W.dt));
        W.pjE[i] = Math.min(NT - 2, Math.floor((r2[1] - W.tS) / W.dt));
        if (W.pjE[i] - W.pjS[i] < 2) { W.pjS[i] = -1; W.pjE[i] = -1; }
      }
    }
    const N = BW * NT;
    W.dMin = new Float32Array(N).fill(9);
    W.mId = new Uint8Array(N).fill(255);
    W.MHt = new Float32Array(N);
    W.wx = new Float32Array(N);
    W.wy = new Float32Array(N);
    if (!lite) {
      W.Sfin = new Float32Array(N);
      W.Dm = new Float32Array(N);
      W.S = new Float32Array(N);
      W.Sdr = new Float32Array(N);
      W.holeF = new Float32Array(N); // 0 = sheet, 1 = hole (smooth edge)
      W.thk = new Float32Array(N).fill(1); // relative sheet thickness
      W.holeOn = false;
    }
    const T0 = F.T0;
    const cs = cam.cs, ss = cam.ss;
    for (let i = 0; i < BW; i++) {
      const jS = W.sjS[i];
      if (jS < 0) continue;
      const jE = W.sjE[i];
      const X = W.X0 + i * W.dX;
      const lo = jS - 1, hi = jE + 1;
      for (let j = lo; j <= hi; j++) {
        const t = W.tS + j * W.dt;
        const x = X * cs - t * ss, y = X * ss + t * cs;
        const idx = i * NT + j;
        W.wx[idx] = x; W.wy[idx] = y;
        let dm = 9, id = 255, mh = 0, sf = 0;
        for (let k = 0; k < molds.length; k++) {
          const m = molds[k];
          if (Math.abs(x - m.cx) > m.bx + 0.35 || Math.abs(y - m.cy) > m.by + 0.35) continue;
          SDF.evalMold(m, x, y, EVB, lite);
          const d = EVB[0];
          if (d < dm) { dm = d; id = k; }
          if (EVB[1] > mh) mh = EVB[1];
          if (!lite && EVB[2] > sf) sf = EVB[2];
        }
        const onPlaten = Math.abs(x) <= PLATEN_X && Math.abs(y) <= PLATEN_Y;
        if (!onPlaten) { mh = 0; sf = 0; }
        W.dMin[idx] = dm;
        W.mId[idx] = id;
        W.MHt[idx] = mh + T0;
        if (!lite) {
          W.Sfin[idx] = sf + T0;
          W.Dm[idx] = Math.exp(-Math.max(dm, 0) / 0.2);
        }
      }
    }
    W.solidT = new Float32Array(BW * BH).fill(BIG);
    W.solidZ = new Float32Array(BW * BH);
    W.sTop = new Int32Array(BW).fill(BH);
    W.sBot = new Int32Array(BW).fill(-1);
    if (!lite) {
      W.cPath = new Float32Array(BH);
      W.cHit = new Uint8Array(BH);
      W.cNx = new Float32Array(BH); W.cNy = new Float32Array(BH); W.cNz = new Float32Array(BH);
      W.cT = new Float32Array(BH); W.cZ = new Float32Array(BH);
      W.tintCv = document.createElement('canvas');
      W.tintCv.width = BW; W.tintCv.height = BH;
      W.tintCtx = W.tintCv.getContext('2d');
      W.tintImg = W.tintCtx.createImageData(BW, BH);
      W.glossCv = document.createElement('canvas');
      W.glossCv.width = BW; W.glossCv.height = BH;
      W.glossCtx = W.glossCv.getContext('2d');
      W.glossImg = W.glossCtx.createImageData(BW, BH);
      marchSolid(W, false);
      // light-ray footprint of each solid pixel on the z=0 plane
      W.q0x = new Float32Array(BW * BH);
      W.q0y = new Float32Array(BW * BH);
      const L = F.LIGHT;
      for (let i = 0; i < BW; i++) {
        const X = W.X0 + i * W.dX;
        for (let r = W.sTop[i]; r <= W.sBot[i]; r++) {
          const k = i * BH + r;
          const t = W.solidT[k];
          if (t >= BIG) continue;
          const z = W.solidZ[k];
          W.q0x[k] = X * cs - t * ss - (L[0] * z) / L[2];
          W.q0y[k] = X * ss + t * cs - (L[1] * z) / L[2];
        }
      }
    }
    return W;
  };

  // ---------------------------------------------------------------- mold materials
  // out: r, g, b (albedo 0..1), spec strength, spec exponent
  const MC = new Float64Array(5);
  function matColor(m, part, lx, ly, mh, out) {
    const mat = part.mat;
    let r, g, b, ks = 0.12, ke = 30;
    if (mat === 'wood') {
      const gr = Math.sin((ly * 5.5 + U.fbm(lx * 3.0 + 7, ly * 9.0) * 1.6 + lx * 0.35) * 26.0);
      const fine = U.vnoise(lx * 70, ly * 220) * 0.06;
      const tone = 0.9 + 0.06 * gr - fine + 0.04 * U.vnoise(lx * 6 + 3, ly * 6);
      r = 0.88 * tone; g = 0.73 * tone; b = 0.52 * tone;
      // painted eyes on the wooden animal molds
      const eyes = m.shape.eyes;
      if (eyes && mh > part.H - 0.01) {
        for (const e of eyes) {
          const dd = Math.hypot(lx - e[0], ly - e[1]);
          if (dd < 0.028) { r = 0.22; g = 0.16; b = 0.12; if (dd < 0.01 && lx < e[0]) { r = g = b = 0.9; } }
        }
      }
    } else if (mat === 'duck') {
      r = 1.0; g = 0.8; b = 0.16; ks = 0.4; ke = 45;
      // eyes on the head
      for (const sy of [-0.065, 0.065]) {
        const dd = Math.hypot(lx - 0.17, ly - 0.01 - sy);
        if (dd < 0.022) { r = 0.12; g = 0.1; b = 0.1; }
      }
    } else if (mat === 'beak') {
      r = 1.0; g = 0.48; b = 0.12; ks = 0.35; ke = 40;
    } else if (mat === 'apple') {
      const st = U.vnoise(lx * 9 + 2, ly * 32) * 0.18;
      r = 0.88 - st * 0.2; g = 0.14 + st * 0.5; b = 0.1 + st * 0.1; ks = 0.55; ke = 60;
    } else if (mat === 'stem') {
      r = 0.42; g = 0.28; b = 0.15; ks = 0.05;
    } else if (mat === 'leaf') {
      r = 0.32; g = 0.68; b = 0.22; ks = 0.25;
    } else if (mat === 'banana') {
      const tip = U.sstep(0.22, 0.31, Math.abs(lx));
      const ln = 0.04 * Math.sin((Math.hypot(lx, ly + 0.43) - 0.44) * 90);
      r = 1.0 - tip * 0.55 + ln; g = 0.86 - tip * 0.6 + ln; b = 0.28 - tip * 0.15; ks = 0.3; ke = 35;
    } else if (mat === 'donut') {
      const icing = U.sstep(part.H * 0.55, part.H * 0.62, mh + 0.004 * Math.sin(Math.atan2(ly, lx) * 9));
      r = 0.82 - 0.05 * icing; g = 0.56 + 0.04 * icing; b = 0.3 + 0.4 * icing;
      if (icing > 0.5) {
        r = 1.0; g = 0.62; b = 0.78; ks = 0.4; ke = 50;
        // sprinkles
        const cs2 = 0.035, ix = Math.floor(lx / cs2), iy = Math.floor(ly / cs2);
        const hh = U.hash(ix, iy);
        if (hh > 0.55) {
          const ox = (ix + 0.2 + 0.6 * U.hash(ix + 7, iy)) * cs2, oy = (iy + 0.2 + 0.6 * U.hash(ix, iy + 3)) * cs2;
          if (Math.hypot(lx - ox, ly - oy) < 0.008) {
            const c = Math.floor(U.hash(ix + 1, iy + 9) * 4);
            const pal = [[1, 1, 1], [0.3, 0.6, 1], [1, 0.9, 0.2], [0.4, 0.85, 0.4]][c];
            r = pal[0]; g = pal[1]; b = pal[2];
          }
        }
      } else ks = 0.08;
    } else {
      r = 0.8; g = 0.8; b = 0.8;
    }
    out[0] = r; out[1] = g; out[2] = b; out[3] = ks; out[4] = ke;
  }

  // ---------------------------------------------------------------- solid layer (platen + wooden molds)
  function marchSolid(W, wantImage) {
    const g = marchSolidGen(W, wantImage);
    while (!g.next().done);
  }
  // generator form: yields now and then so a caller can spread the work over frames
  function* marchSolidGen(W, wantImage) {
    const { BW, BH, NT, cam } = W;
    const sp = cam.sp, cp = cam.cp, cs = cam.cs, ss = cam.ss;
    const L = F.LIGHT;
    const LX = L[0] * cs + L[1] * ss, LT = -L[0] * ss + L[1] * cs, LZ = L[2];
    const img = wantImage ? new Uint8ClampedArray(BW * BH * 4) : null;
    const molds = W.molds;
    let shadowAt = null;
    if (wantImage) {
      const SG = 0.012, SNX = Math.ceil((2 * PLATEN_X) / SG) + 1, SNY = Math.ceil((2 * PLATEN_Y) / SG) + 1;
      const shadow = new Float32Array(SNX * SNY);
      const lxy = Math.hypot(L[0], L[1]);
      const ldx = L[0] / lxy, ldy = L[1] / lxy, rise = L[2] / lxy;
      const hAt = (x, y) => {
        let h = 0;
        for (const m of molds) {
          if (Math.abs(x - m.cx) > m.bx + 0.05 || Math.abs(y - m.cy) > m.by + 0.05) continue;
          const v = SDF.moldHAt(m, x, y);
          if (v > h) h = v;
        }
        return h;
      };
      for (let b = 0; b < SNY; b++)
        for (let a = 0; a < SNX; a++) {
          const x = -PLATEN_X + a * SG, y = -PLATEN_Y + b * SG;
          const h0 = hAt(x, y);
          let lit = 1;
          for (let k = 1; k <= 14; k++) {
            const st = k * 0.022;
            const hz = h0 + st * rise;
            if (hz > 0.26) break;
            const hh = hAt(x + ldx * st, y + ldy * st);
            const occ = (hh - hz) / (0.06 * st + 0.004);
            if (occ > 0) lit = Math.min(lit, 1 - U.clamp(occ, 0, 1));
          }
          shadow[b * SNX + a] = lit;
          if (a === SNX - 1 && (b & 7) === 7) yield;
        }
      shadowAt = (x, y) => {
        const fx = U.clamp((x + PLATEN_X) / SG, 0, SNX - 1.001), fy = U.clamp((y + PLATEN_Y) / SG, 0, SNY - 1.001);
        const ix = fx | 0, iy = fy | 0, ux = fx - ix, uy = fy - iy;
        const k = iy * SNX + ix;
        return (shadow[k] * (1 - ux) + shadow[k + 1] * ux) * (1 - uy) + (shadow[k + SNX] * (1 - ux) + shadow[k + SNX + 1] * ux) * uy;
      };
    }
    const pix = 1 / W.B;
    const holeSp = 0.052, holeR = 0.0085;
    const hx0 = LX, ht0 = LT - cp, hz0 = LZ + sp;
    const hl0 = 1 / Math.hypot(hx0, ht0, hz0);
    const shade = (i, j, out) => {
      const idx = i * NT + j;
      const x = W.wx[idx], y = W.wy[idx];
      const mh = W.MHt[idx] - F.T0;
      const iL = i > 0 && W.pjS[i - 1] >= 0 && j >= W.pjS[i - 1] && j <= W.pjE[i - 1] ? i - 1 : i;
      const iR = i < BW - 1 && W.pjS[i + 1] >= 0 && j >= W.pjS[i + 1] && j <= W.pjE[i + 1] ? i + 1 : i;
      const jD = j > W.pjS[i] ? j - 1 : j, jU = j < W.pjE[i] ? j + 1 : j;
      const dzdX = iR === iL ? 0 : (W.MHt[iR * NT + j] - W.MHt[iL * NT + j]) / ((iR - iL) * W.dX);
      const dzdt = jU === jD ? 0 : (W.MHt[i * NT + jU] - W.MHt[i * NT + jD]) / ((jU - jD) * W.dt);
      let nX = -dzdX, nT = -dzdt, nZ = 1;
      const nl = 1 / Math.sqrt(nX * nX + nT * nT + 1);
      nX *= nl; nT *= nl; nZ *= nl;
      const ndl = Math.max(0, nX * LX + nT * LT + nZ * LZ);
      const d = W.dMin[idx];
      let r, g, b;
      const sh = shadowAt(x, y);
      if (mh > 0.0005 || d < 0) {
        const m = molds[W.mId[idx]] || molds[0];
        const lx = x - m.cx, ly = y - m.cy;
        SDF.evalMold(m, x, y, EVB, true);
        const part = m.parts[EVB[3]] || m.parts[0];
        matColor(m, part, lx, ly, mh, MC);
        const top = part.k === 'flat' ? U.sstep(part.H - 0.02, part.H - 0.002, mh) : 1;
        const ao = 0.72 + 0.28 * U.sstep(0.0, 0.12, mh);
        const light = (0.44 + 0.68 * ndl * (0.55 + 0.45 * sh)) * ao;
        r = MC[0] * light; g = MC[1] * light; b = MC[2] * light;
        const wall = 1 - top;
        r *= 1 - 0.05 * wall; g *= 1 - 0.09 * wall; b *= 1 - 0.13 * wall;
        const nh = Math.max(0, (nX * hx0 + nT * ht0 + nZ * hz0) * hl0);
        const spec = Math.pow(nh, MC[4]) * MC[3];
        r += spec; g += spec; b += spec;
      } else {
        const ao = 1 - 0.45 * Math.exp(-Math.max(d, 0) / 0.045) - 0.18 * Math.exp(-Math.max(d, 0) / 0.16);
        const edge = Math.min(PLATEN_X - Math.abs(x), PLATEN_Y - Math.abs(y));
        const edgeAo = 0.82 + 0.18 * U.sstep(0, 0.05, edge);
        const brushed = 0.025 * Math.sin(y * 1400 + U.vnoise(x * 3, y * 60) * 8) + 0.02 * (U.vnoise(x * 2, y * 300) - 0.5);
        const base = 0.68 + brushed;
        const hx = x / holeSp - Math.round(x / holeSp), hy = y / holeSp - Math.round(y / holeSp);
        const hd = Math.hypot(hx, hy) * holeSp;
        const hole = U.sstep(holeR + pix * 0.8, holeR - pix * 0.8, hd);
        const rim = U.sstep(holeR + pix * 2.5, holeR + pix * 0.6, hd) * (1 - hole);
        const light = (0.5 + 0.6 * ndl * (0.4 + 0.6 * sh)) * ao * edgeAo;
        r = base * light * 0.99; g = base * light * 1.0; b = base * light * 1.04;
        r += rim * 0.06; g += rim * 0.06; b += rim * 0.06;
        r = r * (1 - hole) + 0.07 * hole; g = g * (1 - hole) + 0.07 * hole; b = b * (1 - hole) + 0.08 * hole;
        r += 0.05 * sh; g += 0.05 * sh; b += 0.055 * sh;
      }
      out[0] = r; out[1] = g; out[2] = b;
    };
    const cur = [0, 0, 0], prv = [0, 0, 0];
    for (let i = 0; i < BW; i++) {
      if (wantImage && (i & 15) === 15) yield;
      const jS = W.pjS[i];
      if (jS < 0) continue;
      const jE = W.pjE[i];
      let top = BH, prow = 0, pz = 0, pt = 0;
      for (let j = jS; j <= jE; j++) {
        const idx = i * NT + j;
        const z = W.MHt[idx] - F.T0;
        const t = W.tS + j * W.dt;
        const row = W.A - W.B * (t * sp + z * cp);
        if (wantImage) shade(i, j, cur);
        if (j === jS) {
          top = row;
        } else if (row < top) {
          const rs = Math.max(0, Math.ceil(row - 0.5)), re = Math.min(BH - 1, Math.ceil(top - 0.5) - 1);
          const inv = row !== prow ? 1 / (row - prow) : 0;
          for (let r = rs; r <= re; r++) {
            let u = (r + 0.5 - prow) * inv;
            u = u < 0 ? 0 : u > 1 ? 1 : u;
            if (wantImage) {
              const o = (r * BW + i) * 4;
              img[o] = (prv[0] + (cur[0] - prv[0]) * u) * 255;
              img[o + 1] = (prv[1] + (cur[1] - prv[1]) * u) * 255;
              img[o + 2] = (prv[2] + (cur[2] - prv[2]) * u) * 255;
              img[o + 3] = 255;
            }
            W.solidT[i * BH + r] = pt + u * W.dt;
            W.solidZ[i * BH + r] = pz + (z - pz) * u;
            if (r < W.sTop[i]) W.sTop[i] = r;
            if (r > W.sBot[i]) W.sBot[i] = r;
          }
          top = row;
        }
        prow = row; pz = z; pt = t;
        if (wantImage) { prv[0] = cur[0]; prv[1] = cur[1]; prv[2] = cur[2]; }
      }
    }
    if (wantImage) W.solidImg = new ImageData(img, BW, BH);
  }
  // high resolution image of platen + molds (for the static background)
  R.renderSolidJob = function* (cam, Rs, molds) {
    const W2 = R.buildWork(cam, Rs, molds, 0.3, true);
    yield;
    yield* marchSolidGen(W2, true);
    return { img: W2.solidImg, rect: W2.rect, BW: W2.BW, BH: W2.BH };
  };
  R.renderSolidImage = function (cam, Rs, molds) {
    const g = R.renderSolidJob(cam, Rs, molds);
    let r;
    while (!(r = g.next()).done);
    return r.value;
  };

  // ---------------------------------------------------------------- sheet layer (per frame)
  /* Writes two layers:  tint (multiply)  and  gloss (lighter)
   * st = { lut, color, alpha, cutR, lightZ, frameZ, barShadow, heatGlow } */
  R.renderSheet = function (W, st) {
    const { BW, BH, NT, cam } = W;
    const sp = cam.sp, cp = cam.cp, cs = cam.cs, ss = cam.ss;
    const B = W.B, dt = W.dt, tS = W.tS, dX = W.dX;
    const Bcp = B * cp;
    const rowBase = W.rowBase;
    const S = W.S, solidT = W.solidT, q0x = W.q0x, q0y = W.q0y;
    const cPath = W.cPath, cHit = W.cHit, cNx = W.cNx, cNy = W.cNy, cNz = W.cNz, cT = W.cT, cZ = W.cZ;
    const td = W.tintImg.data, gd = W.glossImg.data;
    // clear only the rows used last time
    const y0p = W.lastY0 === undefined ? 0 : W.lastY0, y1p = W.lastY1 === undefined ? BH - 1 : W.lastY1;
    if (y1p >= y0p) {
      td.fill(0, y0p * BW * 4, (y1p + 1) * BW * 4);
      gd.fill(0, y0p * BW * 4, (y1p + 1) * BW * 4);
    }
    let yMin = BH, yMax = -1;
    const lut = st.lut;
    const alpha = st.alpha;
    const cutR = st.cutR || 0;
    const dMin = W.dMin;
    const L = F.LIGHT;
    const kL = 1 / L[2];
    const tl = Math.min(LUTN - 1, (kL * LUTS) | 0);
    const LT = 0.5;
    const tlR = 1 - alpha * (1 - lut[tl * 3]) * LT, tlG = 1 - alpha * (1 - lut[tl * 3 + 1]) * LT, tlB = 1 - alpha * (1 - lut[tl * 3 + 2]) * LT;
    const lightZ = st.lightZ;
    const offX = L[0] * lightZ * kL, offY = L[1] * lightZ * kL;
    const VT = -cp, VZ = sp;
    const heatGlow = st.heatGlow || 0;
    const col = st.color.target;
    const holeF = W.holeF, thk = W.thk, holeOn = W.holeOn;
    for (let i = 0; i < BW; i++) {
      const jS = W.sjS[i];
      const X = W.X0 + i * dX;
      const base = i * NT;
      const sb = i * BH;
      let rMin = BH, rMax = -1;
      if (jS >= 0) {
        const jE = W.sjE[i];
        const iL = i > 0 && W.sjS[i - 1] >= 0 ? i - 1 : i;
        const iR = i < BW - 1 && W.sjS[i + 1] >= 0 ? i + 1 : i;
        const jLs = W.sjS[iL], jLe = W.sjE[iL], jRs = W.sjS[iR], jRe = W.sjE[iR];
        const invdXs = iR > iL ? 1 / ((iR - iL) * dX) : 0;
        const bL = iL * NT, bR = iR * NT;
        let pz = S[base + jS], pt = tS + jS * dt;
        let prow = rowBase[jS] - Bcp * pz;
        let pvalid = (cutR <= 0 || dMin[base + jS] >= cutR) && (!holeOn || holeF[base + jS] < 0.5);
        let pnx = 0, pnt = 0, pnz = 1, havePrevN = false;
        for (let j = jS + 1; j <= jE; j++) {
          const idx = base + j;
          const z = S[idx];
          const t = pt + dt;
          const row = rowBase[j] - Bcp * z;
          const valid = (cutR <= 0 || dMin[idx] >= cutR) && (!holeOn || holeF[idx] < 0.5);
          let lo, hi;
          if (row < prow) { lo = row; hi = prow; } else { lo = prow; hi = row; }
          let r0 = Math.ceil(lo - 0.5), r1 = Math.ceil(hi - 0.5) - 1;
          if (valid && pvalid && r0 <= r1) {
            if (r0 < 0) r0 = 0;
            if (r1 > BH - 1) r1 = BH - 1;
            // normal at j
            const dzdt = (S[idx + 1] - pz) / (2 * dt);
            let dzdX = 0;
            if (invdXs > 0) {
              const zl = j >= jLs && j <= jLe ? S[bL + j] : z;
              const zr = j >= jRs && j <= jRe ? S[bR + j] : z;
              dzdX = (zr - zl) * invdXs;
            }
            const nl = 1 / Math.sqrt(1 + dzdX * dzdX + dzdt * dzdt);
            const nx = -dzdX * nl, nt = -dzdt * nl, nz = nl;
            if (!havePrevN) { pnx = nx; pnt = nt; pnz = nz; }
            const gp = Math.abs((prow - row) / B / dt);
            const St = (z - pz) / dt;
            let path = ((0.45 * Math.sqrt(1 + St * St + dzdX * dzdX) + 0.55) / (gp > 0.07 ? gp : 0.07)) * thk[idx];
            if (path > PMAX) path = PMAX;
            const inv = 1 / (row - prow);
            for (let r = r0; r <= r1; r++) {
              const u = (r + 0.5 - prow) * inv;
              const tc = pt + u * dt;
              if (tc >= solidT[sb + r]) continue;
              cPath[r] += path;
              if (cHit[r] === 0) {
                cHit[r] = 1;
                cNx[r] = pnx + (nx - pnx) * u;
                cNy[r] = pnt + (nt - pnt) * u;
                cNz[r] = pnz + (nz - pnz) * u;
                cT[r] = tc;
                cZ[r] = pz + (z - pz) * u;
              }
            }
            if (r0 < rMin) rMin = r0;
            if (r1 > rMax) rMax = r1;
            pnx = nx; pnt = nt; pnz = nz; havePrevN = true;
          } else {
            havePrevN = false;
          }
          pz = z; pt = t; prow = row; pvalid = valid;
        }
      }
      if (rMin < yMin) yMin = rMin;
      if (rMax > yMax) yMax = rMax;
      for (let r = rMin; r <= rMax; r++) {
        if (cHit[r] === 0) continue;
        const k2 = sb + r;
        let lr = 1, lg = 1, lb = 1;
        if (solidT[k2] < BIG) {
          const qx = q0x[k2] + offX, qy = q0y[k2] + offY;
          const ax = qx < 0 ? -qx : qx, ay = qy < 0 ? -qy : qy;
          if (ax < SHEET_X && ay < SHEET_Y) {
            const e = Math.min(SHEET_X - ax, SHEET_Y - ay);
            const m = e > 0.02 ? 1 : e / 0.02;
            lr = 1 - (1 - tlR) * m; lg = 1 - (1 - tlG) * m; lb = 1 - (1 - tlB) * m;
          }
        }
        const o = (r * BW + i) * 4;
        let k = (cPath[r] * LUTS) | 0;
        if (k > LUTN - 1) k = LUTN - 1;
        let nx = cNx[r], nt = cNy[r], nz = cNz[r];
        const nl = 1 / Math.sqrt(nx * nx + nt * nt + nz * nz);
        nx *= nl; nt *= nl; nz *= nl;
        let ndv = nt * VT + nz * VZ;
        if (ndv < 0) { nx = -nx; nt = -nt; nz = -nz; ndv = -ndv; }
        const om = 1 - ndv;
        const om2 = om * om;
        const Fr = F0 + (1 - F0) * om2 * om2 * om;
        const rX = 2 * ndv * nx, rT = 2 * ndv * nt - VT, rZ = 2 * ndv * nz - VZ;
        const rx = rX * cs - rT * ss, ry = rX * ss + rT * cs;
        const t = cT[r];
        env(X * cs - t * ss, X * ss + t * cs, cZ[r], rx, ry, rZ);
        const tr = 1 - Fr;
        const sc = 0.05 * (1 - lut[k * 3] * 0.5);
        td[o] = (1 - alpha * (1 - lut[k * 3] * tr)) * lr * 255;
        td[o + 1] = (1 - alpha * (1 - lut[k * 3 + 1] * tr)) * lg * 255;
        td[o + 2] = (1 - alpha * (1 - lut[k * 3 + 2] * tr)) * lb * 255;
        td[o + 3] = 255;
        gd[o] = alpha * 255 * (Fr * EO[0] + col[0] * sc + heatGlow * 0.2);
        gd[o + 1] = alpha * 255 * (Fr * EO[1] + col[1] * sc + heatGlow * 0.075);
        gd[o + 2] = alpha * 255 * (Fr * EO[2] + col[2] * sc + heatGlow * 0.02);
        gd[o + 3] = 255;
      }
      for (let r = rMin; r <= rMax; r++) { cPath[r] = 0; cHit[r] = 0; }
    }
    if (yMax < yMin) { yMin = 0; yMax = -1; }
    const u0 = Math.min(yMin, y0p), u1 = Math.max(yMax, y1p);
    W.lastY0 = yMin; W.lastY1 = yMax;
    if (u1 >= u0) {
      W.tintCtx.putImageData(W.tintImg, 0, 0, 0, u0, BW, u1 - u0 + 1);
      W.glossCtx.putImageData(W.glossImg, 0, 0, 0, u0, BW, u1 - u0 + 1);
    }
  };
  // draw the two sheet layers into a context whose transform is in CSS px
  R.drawSheet = function (ctx, W) {
    const r = W.rect;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.globalCompositeOperation = 'multiply';
    ctx.drawImage(W.tintCv, r.x, r.y, W.BW / W.Rs, W.BH / W.Rs);
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(W.glossCv, r.x, r.y, W.BW / W.Rs, W.BH / W.Rs);
    ctx.restore();
  };

  // ---------------------------------------------------------------- sampling the work grid at a world point
  R.sampleW = function (W, arr, x, y, def) {
    const cam = W.cam;
    const X = x * cam.cs + y * cam.ss, t = -x * cam.ss + y * cam.cs;
    const fi = (X - W.X0) / W.dX, fj = (t - W.tS) / W.dt;
    const i = Math.floor(fi), j = Math.floor(fj);
    if (i < 0 || i >= W.BW - 1) return def;
    const s0 = W.sjS[i], s1 = W.sjS[i + 1];
    if (s0 < 0 || s1 < 0) return def;
    const lo = Math.max(s0, s1) - 1, hi = Math.min(W.sjE[i], W.sjE[i + 1]) + 1;
    if (j < lo || j + 1 > hi) return def;
    const u = fi - i, v = fj - j, NT = W.NT;
    const k = i * NT + j;
    const a = arr[k] + (arr[k + 1] - arr[k]) * v;
    const b = arr[k + NT] + (arr[k + NT + 1] - arr[k + NT]) * v;
    return a + (b - a) * u;
  };

  /* Cut one container out of the formed sheet (world height field W.S) around mold m.
   * The product is a small local grid: h (height incl. thickness), e (trim: >0 inside),
   * o (hole: >0.5 open), k (relative thickness). */
  R.captureProduct = function (W, m, others) {
    const ext = F.CUT + 0.03;
    const ex = m.bx + ext, ey = m.by + ext;
    const step = 0.008;
    const NX = Math.ceil((2 * ex) / step) + 1, NY = Math.ceil((2 * ey) / step) + 1;
    const N = NX * NY;
    const h = new Float32Array(N), e = new Float32Array(N), o = new Float32Array(N), k = new Float32Array(N);
    let hMax = F.T0, hMin = 1;
    for (let b = 0; b < NY; b++)
      for (let a = 0; a < NX; a++) {
        const lx = -ex + a * step, ly = -ey + b * step;
        const x = m.cx + lx, y = m.cy + ly;
        const q = b * NX + a;
        let tr = F.CUT - SDF.mold(m, x, y);
        // stay clear of the platen edge and of the neighbouring container
        tr = Math.min(tr, PLATEN_X - 0.02 - Math.abs(x), PLATEN_Y - 0.02 - Math.abs(y));
        if (others) for (const m2 of others) { const d2 = SDF.mold(m2, x, y); if (d2 < F.CUT + 0.02) tr = Math.min(tr, d2 - F.CUT - 0.02); }
        e[q] = tr;
        const hv = R.sampleW(W, W.S, x, y, F.T0);
        h[q] = hv;
        o[q] = W.holeOn ? R.sampleW(W, W.holeF, x, y, 0) : 0;
        k[q] = R.sampleW(W, W.thk, x, y, 1);
        if (tr > 0 && o[q] < 0.5) { if (hv > hMax) hMax = hv; if (hv < hMin) hMin = hv; }
      }
    // rest the product on its own rim (the frame may have been lifted)
    const base = Math.min(hMin, hMax) - F.T0;
    if (base > 0) for (let q = 0; q < N; q++) h[q] = Math.max(F.T0, h[q] - base);
    hMax -= Math.max(0, base);
    return { NX, NY, ex, ey, step, h, e, o, k, hMax, type: m.type };
  };
  function prodSample(pr, arr, x, y) {
    let fx = (x + pr.ex) / pr.step, fy = (y + pr.ey) / pr.step;
    if (fx < 0) fx = 0; else if (fx > pr.NX - 1.001) fx = pr.NX - 1.001;
    if (fy < 0) fy = 0; else if (fy > pr.NY - 1.001) fy = pr.NY - 1.001;
    const a = fx | 0, b = fy | 0, u = fx - a, v = fy - b;
    const q = b * pr.NX + a;
    const t0 = arr[q] + (arr[q + 1] - arr[q]) * u;
    const t1 = arr[q + pr.NX] + (arr[q + pr.NX + 1] - arr[q + pr.NX]) * u;
    return t0 + (t1 - t0) * v;
  }
  R.prodSample = prodSample;

  // ---------------------------------------------------------------- product shell sprite (containers)
  /* Renders a product as two layers:
   *   tint  : RGB = transmittance, drawn with 'multiply'
   *   gloss : RGB = reflected light, drawn with 'lighter'
   * opts: {mode:'bump'|'cup', cam (phi/psi only), scale (px/unit), envMode, ss (supersample), wx, wy, wz}
   * Returned geometry has anchor (ax, ay) = pixel of local origin (mold centre, z=0) at output scale. */
  R.renderSprite = function (pr, opts) {
    const cam = opts.cam;
    const sup = opts.ss || 2;
    const scale = opts.scale * sup;
    const sp = cam.sp, cp = cam.cp, cs = cam.cs, ss = cam.ss;
    const bx = pr.ex, by = pr.ey;
    const zTop = pr.hMax + 0.04;
    let minX = BIG, maxX = -BIG, minG = BIG, maxG = -BIG;
    for (const sx of [-bx, bx])
      for (const sy of [-by, by])
        for (const z of [-0.02, zTop]) {
          const X = sx * cs + sy * ss, t = -sx * ss + sy * cs;
          const g = t * sp + z * cp;
          minX = Math.min(minX, X); maxX = Math.max(maxX, X);
          minG = Math.min(minG, g); maxG = Math.max(maxG, g);
        }
    const BW = Math.ceil((maxX - minX) * scale) + 4;
    const BH = Math.ceil((maxG - minG) * scale) + 4;
    const X0 = minX - 2 / scale;
    const gTop = maxG + 2 / scale;
    let tMin = BIG, tMax = -BIG;
    for (const sx of [-bx, bx])
      for (const sy of [-by, by]) {
        const t = -sx * ss + sy * cs;
        tMin = Math.min(tMin, t); tMax = Math.max(tMax, t);
      }
    const dt = 0.8 / (scale * sp);
    const NT = Math.ceil((tMax - tMin) / dt) + 3;
    const tS = tMin - dt;
    const T0 = F.T0;
    const cup = opts.mode === 'cup';
    const top = pr.hMax + T0;
    const Sg = new Float32Array(BW * NT);
    const Vd = new Uint8Array(BW * NT);
    const Kt = new Float32Array(BW * NT);
    for (let i = 0; i < BW; i++) {
      const X = X0 + (i + 0.5) / scale;
      for (let j = 0; j < NT; j++) {
        const t = tS + j * dt;
        const x = X * cs - t * ss, y = X * ss + t * cs;
        const k = i * NT + j;
        if (Math.abs(x) > bx || Math.abs(y) > by) { Vd[k] = 0; Sg[k] = cup ? top - T0 : T0; continue; }
        const hv = prodSample(pr, pr.h, x, y);
        Sg[k] = cup ? top - hv : hv;
        Kt[k] = prodSample(pr, pr.k, x, y);
        Vd[k] = prodSample(pr, pr.e, x, y) > 0 && prodSample(pr, pr.o, x, y) < 0.5 ? 1 : 0;
      }
    }
    const P = new Float32Array(BW * BH);
    const Rr = new Float32Array(BW * BH), Rg = new Float32Array(BW * BH), Rb = new Float32Array(BW * BH), Fa = new Float32Array(BW * BH);
    const cPath = new Float32Array(BH), cHit = new Uint8Array(BH);
    const cN = new Float32Array(BH * 3), cTz = new Float32Array(BH * 2);
    const A = gTop * scale, Bk = scale;
    const prevEnv = R.envMode;
    R.envMode = opts.envMode || 0;
    for (let i = 0; i < BW; i++) {
      const base = i * NT;
      const X = X0 + (i + 0.5) / scale;
      let pz = Sg[base], pt = tS;
      let prow = A - Bk * (pt * sp + pz * cp);
      let pv = Vd[base];
      let pnx = 0, pnt = 0, pnz = 1;
      let rMin = BH, rMax = -1;
      for (let j = 1; j < NT; j++) {
        const idx = base + j;
        const z = Sg[idx], t = pt + dt;
        const row = A - Bk * (t * sp + z * cp);
        const v = Vd[idx];
        const zU = j < NT - 1 ? Sg[idx + 1] : z;
        const dzdt = (zU - pz) / (2 * dt);
        const zl = i > 0 ? Sg[idx - NT] : z, zr = i < BW - 1 ? Sg[idx + NT] : z;
        const dzdX = (zr - zl) / (2 / scale);
        const nl = 1 / Math.sqrt(1 + dzdX * dzdX + dzdt * dzdt);
        const nx = -dzdX * nl, nt = -dzdt * nl, nz = nl;
        if (v && pv && row !== prow) {
          let lo, hi;
          if (row < prow) { lo = row; hi = prow; } else { lo = prow; hi = row; }
          let r0 = Math.ceil(lo - 0.5), r1 = Math.ceil(hi - 0.5) - 1;
          if (r0 < 0) r0 = 0;
          if (r1 > BH - 1) r1 = BH - 1;
          if (r0 <= r1) {
            const gp = Math.abs((prow - row) / Bk / dt);
            const St = (z - pz) / dt;
            let path = ((0.45 * Math.sqrt(1 + St * St + dzdX * dzdX) + 0.55) / (gp > 0.07 ? gp : 0.07)) * Kt[idx];
            if (path > PMAX) path = PMAX;
            const inv = 1 / (row - prow);
            for (let r = r0; r <= r1; r++) {
              const u = (r + 0.5 - prow) * inv;
              cPath[r] += path;
              if (!cHit[r]) {
                cHit[r] = 1;
                cN[r * 3] = pnx + (nx - pnx) * u;
                cN[r * 3 + 1] = pnt + (nt - pnt) * u;
                cN[r * 3 + 2] = pnz + (nz - pnz) * u;
                cTz[r * 2] = pt + u * dt;
                cTz[r * 2 + 1] = pz + (z - pz) * u;
              }
            }
            if (r0 < rMin) rMin = r0;
            if (r1 > rMax) rMax = r1;
          }
        }
        pz = z; pt = t; prow = row; pv = v; pnx = nx; pnt = nt; pnz = nz;
      }
      for (let r = rMin; r <= rMax; r++) {
        if (!cHit[r]) continue;
        const o = r * BW + i;
        let nx = cN[r * 3], nt = cN[r * 3 + 1], nz = cN[r * 3 + 2];
        const nl = 1 / Math.sqrt(nx * nx + nt * nt + nz * nz);
        nx *= nl; nt *= nl; nz *= nl;
        let ndv = -nt * cp + nz * sp;
        if (ndv < 0) { nx = -nx; nt = -nt; nz = -nz; ndv = -ndv; }
        const om = 1 - ndv, om2 = om * om;
        const Fr = F0 + (1 - F0) * om2 * om2 * om;
        const rX = 2 * ndv * nx, rT = 2 * ndv * nt + cp, rZ = 2 * ndv * nz - sp;
        const rx = rX * cs - rT * ss, ry = rX * ss + rT * cs;
        const t = cTz[r * 2];
        const wx = X * cs - t * ss + (opts.wx || 0), wy = X * ss + t * cs + (opts.wy || 0);
        env(wx, wy, cTz[r * 2 + 1] + (opts.wz || 0), rx, ry, rZ);
        P[o] = cPath[r];
        Fa[o] = Fr;
        Rr[o] = Fr * EO[0]; Rg[o] = Fr * EO[1]; Rb[o] = Fr * EO[2];
        cPath[r] = 0; cHit[r] = 0;
      }
    }
    R.envMode = prevEnv;
    return { BW, BH, P, Rr, Rg, Rb, Fa, sup, ax: (-X0) * scale, ay: gTop * scale };
  };

  // colourise sprite geometry -> {tint, gloss, w, h, ax, ay}
  R.colorSprite = function (geo, color, opts) {
    opts = opts || {};
    const { BW, BH, P, Rr, Rg, Rb, Fa, sup } = geo;
    const lut = R.makeLUT(color);
    const big = document.createElement('canvas');
    big.width = BW; big.height = BH;
    const bctx = big.getContext('2d');
    const ti = bctx.createImageData(BW, BH);
    const gl = bctx.createImageData(BW, BH);
    const td = ti.data, gd = gl.data;
    const col = color.target;
    const glow = opts.glow || 0;
    for (let o = 0; o < BW * BH; o++) {
      const p = P[o];
      if (p <= 0) continue;
      let k = (p * LUTS) | 0;
      if (k > LUTN - 1) k = LUTN - 1;
      const tr = 1 - Fa[o];
      const q = o * 4;
      td[q] = lut[k * 3] * tr * 255;
      td[q + 1] = lut[k * 3 + 1] * tr * 255;
      td[q + 2] = lut[k * 3 + 2] * tr * 255;
      td[q + 3] = 255;
      const sc = 0.05 * (1 - lut[k * 3] * 0.5) + glow * (1 - lut[k * 3 + 1]) * 0.25;
      gd[q] = (Rr[o] + col[0] * sc) * 255;
      gd[q + 1] = (Rg[o] + col[1] * sc) * 255;
      gd[q + 2] = (Rb[o] + col[2] * sc) * 255;
      gd[q + 3] = 255;
    }
    const w = Math.ceil(BW / sup), h = Math.ceil(BH / sup);
    const mk = (id) => {
      const c1 = document.createElement('canvas');
      c1.width = BW; c1.height = BH;
      c1.getContext('2d').putImageData(id, 0, 0);
      if (sup === 1) return c1;
      const c2 = document.createElement('canvas');
      c2.width = w; c2.height = h;
      const x2 = c2.getContext('2d');
      x2.imageSmoothingEnabled = true;
      x2.imageSmoothingQuality = 'high';
      x2.drawImage(c1, 0, 0, w, h);
      return c2;
    };
    return { tint: mk(ti), gloss: mk(gl), w, h, ax: geo.ax / sup, ay: geo.ay / sup };
  };

  // draw a coloured sprite at screen position (x,y) = local origin, with scale k (1 = native)
  R.drawSprite = function (ctx, spr, x, y, kx, ky, alpha) {
    if (alpha === undefined) alpha = 1;
    if (kx === undefined) kx = 1;
    if (ky === undefined) ky = kx;
    if (Math.abs(kx) < 0.002 || Math.abs(ky) < 0.002 || alpha <= 0.002) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(kx, ky);
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = 'multiply';
    ctx.drawImage(spr.tint, -spr.ax, -spr.ay, spr.w, spr.h);
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(spr.gloss, -spr.ax, -spr.ay, spr.w, spr.h);
    ctx.restore();
  };
})();
