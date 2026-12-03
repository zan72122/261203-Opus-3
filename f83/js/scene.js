/* f83 ロータリー切削 — factory environment + lathe machine drawing (Canvas 2D, hand-projected 3D) */
(function () {
  'use strict';
  const F = window.F83;
  const TAU = F.TAU;

  // world constants ----------------------------------------------------------
  F.AY = 1.05;          // log axis height
  F.LZ = 1.3;           // log length (along z)
  F.YC = 0.785;         // conveyor top
  F.XC0 = 0.80;         // conveyor start
  F.XC1 = 74;           // conveyor end
  F.BIN = { x0: 0.44, x1: 0.77, y1: 0.5 };
  F.LIGHT = (function () { const l = Math.hypot(-0.32, 1, -0.5); return [-0.32 / l, 1 / l, -0.5 / l]; })();
  F.HAZE = [54, 49, 44];

  const C = {
    frame: [58, 92, 96], frameDark: [40, 64, 68], yellow: [206, 164, 42], steel: [150, 156, 162],
    steelDark: [86, 90, 96], rubber: [46, 48, 46], conc: [104, 99, 92], wall: [70, 70, 72], blk: [30, 30, 32]
  };
  F.COL = C;

  const P = new Float64Array(2), Q = new Float64Array(2);
  const pts = new Float64Array(3 * 40);

  function lamb(nx, ny, nz) {
    const d = nx * F.LIGHT[0] + ny * F.LIGHT[1] + nz * F.LIGHT[2];
    return 0.46 + 0.62 * (d > 0 ? d : 0);
  }
  F.lamb = lamb;
  function haze(cam, x, y, z) {
    const d = cam.dist(x, y, z);
    return 0.88 * (1 - Math.exp(-d / cam.hazeDist));
  }
  F.hazeAt = haze;

  // lighting falloff: a work lamp over the lathe and a row of lamps along the line
  F.LAMPX = 0.3; F.LAMPSTEP = 8;
  F.spot = function (x, y, z) {
    const dx = x - 0.35, dz = z - 0.55;
    let s = 0.6 + 0.55 * Math.exp(-(dx * dx + dz * dz) / 7.0);
    if (x > 3) {
      let lx = (x - F.LAMPX) % F.LAMPSTEP; if (lx < 0) lx += F.LAMPSTEP;
      const ddx = Math.min(lx, F.LAMPSTEP - lx);
      s += 0.22 * Math.exp(-(ddx * ddx + dz * dz) / 10);
    }
    return s * (0.78 + 0.22 * Math.min(1, Math.max(0, y) / 1.4));
  };
  const GP = new Float64Array(2), GQ = new Float64Array(2);
  // fill the current-path polygon pts (n verts) with a vertical light gradient
  function fillLit(ctx, cam, arr, n, col, k, h) {
    if (!F.polyPath(ctx, cam, arr, n)) return false;
    let ymin = 1e9, ymax = -1e9, cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < n; i++) {
      const y = arr[i * 3 + 1];
      if (y < ymin) ymin = y; if (y > ymax) ymax = y;
      cx += arr[i * 3]; cy += y; cz += arr[i * 3 + 2];
    }
    cx /= n; cy /= n; cz /= n;
    if (ymax - ymin < 0.03) {
      ctx.fillStyle = F.shade(col, k * F.spot(cx, cy, cz), h, F.HAZE);
    } else {
      const d1 = cam.proj(cx, ymax, cz, GP), d2 = cam.proj(cx, ymin, cz, GQ);
      if (d1 <= cam.near || d2 <= cam.near || Math.abs(GP[1] - GQ[1]) < 1) {
        ctx.fillStyle = F.shade(col, k * F.spot(cx, cy, cz), h, F.HAZE);
      } else {
        const g = ctx.createLinearGradient(GP[0], GP[1], GQ[0], GQ[1]);
        g.addColorStop(0, F.shade(col, k * F.spot(cx, ymax, cz) * 1.07, h, F.HAZE));
        g.addColorStop(1, F.shade(col, k * F.spot(cx, ymin, cz) * 0.8, h, F.HAZE));
        ctx.fillStyle = g;
      }
    }
    ctx.fill();
    return true;
  }
  F.fillLit = fillLit;

  // ---- wear / grime texture for painted metal (tileable, 512px = 2 m, world-anchored) ----
  const GRIME_PX = 256; // texels per metre
  let grimePat = null;
  function makeGrime() {
    const N = 512, c = F.makeCanvas(N, N), g = c.getContext('2d');
    const img = g.createImageData(N, N), d = img.data;
    // periodic value noise
    const pn = (x, y, per, seed) => {
      const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
      const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
      const i0 = ((xi % per) + per) % per, j0 = ((yi % per) + per) % per, i1 = (i0 + 1) % per, j1 = (j0 + 1) % per;
      const a = F.hash2(i0, j0, seed), b = F.hash2(i1, j0, seed), cc = F.hash2(i0, j1, seed), dd = F.hash2(i1, j1, seed);
      return a + (b - a) * u + (cc - a) * v + (a - b - cc + dd) * u * v;
    };
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        // broad mottling (oily dirt) and lighter wood dust
        let m = 0, m2 = 0, amp = 0.5, f = 4, n = 0;
        for (let o = 0; o < 4; o++) { m += amp * pn(x * f / N, y * f / N, f, 31 + o); m2 += amp * pn(x * f / N, y * f / N, f, 71 + o); n += amp; amp *= 0.5; f *= 2; }
        m /= n; m2 /= n;
        let ad = 0.22 * F.smooth((m - 0.44) / 0.34);
        let al = 0.20 * F.smooth((m2 - 0.5) / 0.32);
        // vertical drip streaks (texture y = down)
        const col = pn(x * 64 / N, 0.5, 64, 47);
        const st = Math.pow(col, 6);
        const len = pn(x * 64 / N, y * 4 / N, 64, 53);
        ad += 0.26 * st * F.smooth((len - 0.3) / 0.4);
        // tiny specks: dark grit and light paint chips
        const h = F.hash2(x, y, 61);
        if (h > 0.997) ad += 0.25; else if (h < 0.0007) al += 0.3;
        const at = Math.min(1, ad + al), o4 = (y * N + x) * 4;
        const wd = at > 0 ? ad / (ad + al) : 1;
        d[o4] = 30 * wd + 176 * (1 - wd); d[o4 + 1] = 25 * wd + 166 * (1 - wd); d[o4 + 2] = 20 * wd + 146 * (1 - wd);
        d[o4 + 3] = at * 255;
      }
    }
    g.putImageData(img, 0, 0);
    return c;
  }
  const gO = new Float64Array(2), gU = new Float64Array(2), gV = new Float64Array(2);
  // overlay grime on the current path. O: world point on the face, U/V: unit world vectors (V points "down" the face)
  function grime(ctx, cam, ox, oy, oz, ux, uy, uz, vx, vy, vz, h) {
    if (F.noGrime) return;
    if (!grimePat) {
      grimePat = Scene.mipChain(makeGrime(), 3).map((c) => ctx.createPattern(c, 'repeat'));
      if (!grimePat[0].setTransform) { F.noGrime = true; return; }
    }
    const L = 0.25;
    if (cam.proj(ox, oy, oz, gO) <= cam.near) return;
    if (cam.proj(ox + ux * L, oy + uy * L, oz + uz * L, gU) <= cam.near) return;
    if (cam.proj(ox + vx * L, oy + vy * L, oz + vz * L, gV) <= cam.near) return;
    const fp = Math.min(Math.hypot(gU[0] - gO[0], gU[1] - gO[1]), Math.hypot(gV[0] - gO[0], gV[1] - gO[1])) / (L * GRIME_PX);
    if (fp < 0.04) return;
    const lv = fp < 0.11 ? 3 : fp < 0.22 ? 2 : fp < 0.45 ? 1 : 0;
    const pat = grimePat[lv], k = (1 << lv) / (L * GRIME_PX);
    pat.setTransform(new DOMMatrix([(gU[0] - gO[0]) * k, (gU[1] - gO[1]) * k, (gV[0] - gO[0]) * k, (gV[1] - gO[1]) * k, gO[0], gO[1]]));
    ctx.globalAlpha = (1 - h) * Math.min(1, (fp - 0.04) / 0.06);
    ctx.fillStyle = pat;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  F.grime = grime;

  // generic extruded convex polygon along z. poly = [[x,y],...] CCW
  F.prism = function (ctx, cam, poly, z0, z1, col, opt) {
    const n = poly.length;
    const k = opt && opt.k ? opt.k : 1;
    const gr = !(opt && opt.grime === false);
    let cxm = 0, cym = 0;
    for (let i = 0; i < n; i++) { cxm += poly[i][0]; cym += poly[i][1]; }
    cxm /= n; cym /= n;
    const h = haze(cam, cxm, cym, (z0 + z1) / 2);
    // sides
    for (let i = 0; i < n; i++) {
      const a = poly[i], b = poly[(i + 1) % n];
      let nx = b[1] - a[1], ny = -(b[0] - a[0]);
      const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      if (nx * (cam.px - mx) + ny * (cam.py - my) <= 0) continue;
      pts[0] = a[0]; pts[1] = a[1]; pts[2] = z0;
      pts[3] = b[0]; pts[4] = b[1]; pts[5] = z0;
      pts[6] = b[0]; pts[7] = b[1]; pts[8] = z1;
      pts[9] = a[0]; pts[10] = a[1]; pts[11] = z1;
      if (!fillLit(ctx, cam, pts, 4, col, lamb(nx, ny, 0) * k, h)) continue;
      if (gr) {
        // wall-like faces: drips run down the face; floor/roof-like faces: plain mottling
        const ex = b[0] - a[0], ey = b[1] - a[1], el = Math.hypot(ex, ey) || 1;
        if (Math.abs(ey) > Math.abs(ex)) { const sg = ey > 0 ? 1 : -1; grime(ctx, cam, (sg > 0 ? b[0] : a[0]), (sg > 0 ? b[1] : a[1]), z0, 0, 0, 1, -ex / el * sg, -ey / el * sg, 0, h); }
        else grime(ctx, cam, a[0], a[1], z0, ex / el, ey / el, 0, 0, 0, 1, h);
      }
      // catch-light on upward edges
      if (ny > 0.7 && opt && opt.hi !== false) {
        ctx.strokeStyle = 'rgba(255,240,220,' + (0.10 * (1 - h)).toFixed(3) + ')';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
    // caps
    const front = cam.pz < z0, back = cam.pz > z1;
    if (front || back) {
      const z = front ? z0 : z1;
      for (let i = 0; i < n; i++) { pts[i * 3] = poly[i][0]; pts[i * 3 + 1] = poly[i][1]; pts[i * 3 + 2] = z; }
      if (fillLit(ctx, cam, pts, n, col, lamb(0, 0, front ? -1 : 1) * k * (opt && opt.capK ? opt.capK : 1), h)) {
        if (gr) { let ty = -1e9; for (let i = 0; i < n; i++) if (poly[i][1] > ty) ty = poly[i][1]; grime(ctx, cam, poly[0][0], ty, z, 1, 0, 0, 0, -1, 0, h); }
        ctx.strokeStyle = (opt && opt.edge) || 'rgba(0,0,0,0.18)';
        ctx.lineWidth = Math.max(1, cam.f * 0.002 / Math.max(0.5, cam.depth(cxm, cym, z)));
        ctx.stroke();
      }
    }
  };
  F.box = function (ctx, cam, x0, x1, y0, y1, z0, z1, col, opt) {
    F.prism(ctx, cam, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], z0, z1, col, opt);
  };
  // box along any axis but with y-up faces only (for x-long things like rails)
  F.boxX = function (ctx, cam, x0, x1, y0, y1, z0, z1, col0) {
    const h = haze(cam, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    const sp = F.spot((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    const col = [col0[0] * sp, col0[1] * sp, col0[2] * sp];
    // top
    if (cam.py > y1) {
      pts.set([x0, y1, z0, x1, y1, z0, x1, y1, z1, x0, y1, z1]);
      F.fillPoly(ctx, cam, pts.subarray(0, 12), F.shade(col, lamb(0, 1, 0), h, F.HAZE));
    }
    // front (-z)
    if (cam.pz < z0) {
      pts.set([x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0]);
      F.fillPoly(ctx, cam, pts.subarray(0, 12), F.shade(col, lamb(0, 0, -1), h, F.HAZE));
    } else if (cam.pz > z1) {
      pts.set([x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1]);
      F.fillPoly(ctx, cam, pts.subarray(0, 12), F.shade(col, lamb(0, 0, 1), h, F.HAZE));
    }
    // end (-x / +x)
    if (cam.px < x0) {
      pts.set([x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0]);
      F.fillPoly(ctx, cam, pts.subarray(0, 12), F.shade(col, lamb(-1, 0, 0), h, F.HAZE));
    } else if (cam.px > x1) {
      pts.set([x1, y0, z0, x1, y0, z1, x1, y1, z1, x1, y1, z0]);
      F.fillPoly(ctx, cam, pts.subarray(0, 12), F.shade(col, lamb(1, 0, 0), h, F.HAZE));
    }
  };

  // cylinder along z (rolls). rot = rotation angle; knurl = stripe pattern
  F.cylZ = function (ctx, cam, cx, cy, r, z0, z1, rot, col, opt) {
    const N = (opt && opt.n) || 28;
    const h = haze(cam, cx, cy, (z0 + z1) / 2);
    const spt = F.spot(cx, cy, (z0 + z1) / 2);
    col = [col[0] * spt, col[1] * spt, col[2] * spt];
    const knurl = opt && opt.knurl;
    const step = TAU / N;
    for (let i = 0; i < N; i++) {
      const a0 = i * step + rot, a1 = a0 + step * 1.12;
      const am = a0 + step * 0.5;
      const nx = Math.cos(am), ny = Math.sin(am);
      if (nx * (cam.px - (cx + nx * r)) + ny * (cam.py - (cy + ny * r)) + 0 <= 0) continue;
      const x0 = cx + Math.cos(a0) * r, y0 = cy + Math.sin(a0) * r;
      const x1 = cx + Math.cos(a1) * r, y1 = cy + Math.sin(a1) * r;
      pts[0] = x0; pts[1] = y0; pts[2] = z0; pts[3] = x1; pts[4] = y1; pts[5] = z0;
      pts[6] = x1; pts[7] = y1; pts[8] = z1; pts[9] = x0; pts[10] = y0; pts[11] = z1;
      let k = lamb(nx, ny, 0);
      // specular streak
      const sp = Math.max(0, nx * F.LIGHT[0] + ny * F.LIGHT[1]);
      k += Math.pow(sp, 8) * 0.5;
      if (knurl && (i & 1)) k *= 0.72;
      F.fillPoly(ctx, cam, pts.subarray(0, 12), F.shade(col, k, h, F.HAZE));
    }
    if (cam.pz < z0) {
      const M = 24;
      for (let i = 0; i < M; i++) { const a = (i / M) * TAU; pts[i * 3] = cx + Math.cos(a) * r; pts[i * 3 + 1] = cy + Math.sin(a) * r; pts[i * 3 + 2] = z0; }
      F.fillPoly(ctx, cam, pts.subarray(0, M * 3), F.shade(opt && opt.cap ? opt.cap : col, lamb(0, 0, -1) * 0.9, h, F.HAZE));
      // hub + bolts (show rotation)
      const hr = r * 0.42;
      for (let i = 0; i < M; i++) { const a = (i / M) * TAU; pts[i * 3] = cx + Math.cos(a) * hr; pts[i * 3 + 1] = cy + Math.sin(a) * hr; pts[i * 3 + 2] = z0 - 0.01; }
      F.fillPoly(ctx, cam, pts.subarray(0, M * 3), F.shade(C.steelDark, 0.9, h, F.HAZE));
      const nb = opt && opt.bolts ? opt.bolts : 4;
      ctx.fillStyle = F.shade(C.steel, 1.15, h, F.HAZE);
      for (let b = 0; b < nb; b++) {
        const a = rot + (b / nb) * TAU;
        const bx = cx + Math.cos(a) * r * 0.7, by = cy + Math.sin(a) * r * 0.7;
        const dpt = cam.proj(bx, by, z0 - 0.005, P);
        if (dpt <= cam.near) continue;
        const rr = Math.max(1, cam.f * r * 0.09 / dpt);
        ctx.beginPath(); ctx.arc(P[0], P[1], rr, 0, TAU); ctx.fill();
      }
      // mark line so the spin reads clearly
      const a = rot;
      cam.proj(cx + Math.cos(a) * hr, cy + Math.sin(a) * hr, z0 - 0.012, P);
      cam.proj(cx + Math.cos(a) * r * 0.95, cy + Math.sin(a) * r * 0.95, z0 - 0.012, Q);
      ctx.strokeStyle = F.shade(C.yellow, 1, h, F.HAZE);
      ctx.lineWidth = Math.max(1.2, cam.f * r * 0.12 / Math.max(0.3, cam.depth(cx, cy, z0)));
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(P[0], P[1]); ctx.lineTo(Q[0], Q[1]); ctx.stroke();
    }
  };

  // thick projected rod (cylinder) from a to b — cheap, for hydraulic rods / pipes
  F.rod = function (ctx, cam, ax, ay, az, bx, by, bz, r, col, shine) {
    const da = cam.proj(ax, ay, az, P), db = cam.proj(bx, by, bz, Q);
    if (da <= cam.near || db <= cam.near) return;
    const w = cam.f * r * 2 / ((da + db) / 2);
    const h = haze(cam, (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    ctx.lineCap = 'round';
    ctx.strokeStyle = F.shade(col, 0.7, h, F.HAZE); ctx.lineWidth = w;
    ctx.beginPath(); ctx.moveTo(P[0], P[1]); ctx.lineTo(Q[0], Q[1]); ctx.stroke();
    ctx.strokeStyle = F.shade(col, 1.0, h, F.HAZE); ctx.lineWidth = w * 0.6;
    ctx.beginPath(); ctx.moveTo(P[0], P[1] - w * 0.12); ctx.lineTo(Q[0], Q[1] - w * 0.12); ctx.stroke();
    if (shine) {
      ctx.strokeStyle = 'rgba(255,255,255,' + (0.5 * (1 - h)).toFixed(3) + ')'; ctx.lineWidth = Math.max(1, w * 0.16);
      ctx.beginPath(); ctx.moveTo(P[0], P[1] - w * 0.25); ctx.lineTo(Q[0], Q[1] - w * 0.25); ctx.stroke();
    }
  };

  // ---------------------------------------------------------------------------
  const Scene = {};
  F.Scene = Scene;

  Scene.init = function () {
    Scene.glow = F.radialSprite(128, [[0, 'rgba(255,236,200,0.9)'], [0.2, 'rgba(255,220,170,0.35)'], [0.55, 'rgba(255,200,140,0.08)'], [1, 'rgba(255,200,140,0)']]);
    Scene.shadow = F.radialSprite(64, [[0, 'rgba(0,0,0,0.55)'], [0.6, 'rgba(0,0,0,0.25)'], [1, 'rgba(0,0,0,0)']]);
    // concrete speckle pattern
    const c = F.makeCanvas(128, 128), g = c.getContext('2d');
    const im = g.createImageData(128, 128);
    for (let i = 0; i < 128 * 128; i++) {
      const x = i & 127, y = i >> 7;
      const n = F.fbm(x / 9, y / 9, 7, 3) * 0.7 + F.hash2(x, y, 3) * 0.3;
      const v = 255 * (0.5 + (n - 0.5) * 0.5);
      im.data[i * 4] = v; im.data[i * 4 + 1] = v; im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    Scene.concrete = c;
    // stacked veneer edge texture
    const st = F.makeCanvas(128, 256), sg = st.getContext('2d');
    const sim = sg.createImageData(128, 256);
    const rr = F.rng(5);
    let y = 0;
    while (y < 256) {
      const hgt = 2 + ((rr() * 3) | 0);
      const base = 0.82 + rr() * 0.25;
      const off = rr() * 40;
      for (let yy = y; yy < Math.min(256, y + hgt); yy++) {
        for (let x = 0; x < 128; x++) {
          const edge = yy === y ? 0.62 : 1;
          const n = 0.92 + 0.1 * F.vnoise((x + off) / 6, yy * 0.3, 9);
          const v = base * edge * n;
          const o = (yy * 128 + x) * 4;
          sim.data[o] = 222 * v; sim.data[o + 1] = 190 * v; sim.data[o + 2] = 146 * v; sim.data[o + 3] = 255;
        }
      }
      y += hgt;
    }
    sg.putImageData(sim, 0, 0);
    Scene.stackTex = st;
    // veneer stacks in background (positions)
    const r = F.rng(77);
    Scene.stacks = [];
    for (let i = 0; i < 9; i++) {
      Scene.stacks.push({ x: 4.5 + i * 3.6 + r() * 0.8, z: 4.6 + r() * 0.8, h: 0.6 + r() * 0.9, w: 2.5, d: 1.3, hue: r() });
    }
  };

  // building: floor, walls, windows, columns, lamps
  Scene.drawEnv = function (ctx, cam, W, H, tm, light) {
    // ceiling / void
    const g0 = ctx.createLinearGradient(0, 0, 0, H);
    g0.addColorStop(0, '#16140f'); g0.addColorStop(0.5, '#25221d'); g0.addColorStop(1, '#2c2924');
    ctx.fillStyle = g0; ctx.fillRect(0, 0, W, H);

    const BZ = 10, BX0 = -16, BX1 = 92, CY = 10;
    // back wall
    pts.set([BX0, 0, BZ, BX1, 0, BZ, BX1, CY, BZ, BX0, CY, BZ]);
    F.fillPoly(ctx, cam, pts.subarray(0, 12), F.shade(C.wall, 0.8, haze(cam, 6, 4, BZ) * 0.8, F.HAZE));
    // lower wall band
    pts.set([BX0, 0, BZ - 0.01, BX1, 0, BZ - 0.01, BX1, 2.4, BZ - 0.01, BX0, 2.4, BZ - 0.01]);
    F.fillPoly(ctx, cam, pts.subarray(0, 12), F.shade([84, 82, 78], 0.75, haze(cam, 6, 1, BZ) * 0.8, F.HAZE));
    // windows (daylight)
    for (let i = 0; i < 13; i++) {
      const x0 = BX0 + 2 + i * 8.2, x1 = x0 + 5.2;
      const dpt = cam.depth(x0 + 2.6, 6.5, BZ);
      if (dpt < 0.5) continue;
      pts.set([x0, 5.2, BZ - 0.02, x1, 5.2, BZ - 0.02, x1, 8.0, BZ - 0.02, x0, 8.0, BZ - 0.02]);
      const hz = haze(cam, x0, 6.5, BZ) * 0.5;
      if (F.polyPath(ctx, cam, pts.subarray(0, 12))) {
        ctx.fillStyle = F.rgb(F.lerp(196, F.HAZE[0], hz) * light, F.lerp(210, F.HAZE[1], hz) * light, F.lerp(220, F.HAZE[2], hz) * light);
        ctx.fill();
        // mullions
        ctx.strokeStyle = 'rgba(30,32,34,0.8)';
        ctx.lineWidth = Math.max(1, cam.f * 0.06 / dpt);
        ctx.beginPath();
        for (let m = 1; m < 4; m++) {
          cam.proj(x0 + m * 1.3, 5.2, BZ - 0.03, P); cam.proj(x0 + m * 1.3, 8.0, BZ - 0.03, Q);
          ctx.moveTo(P[0], P[1]); ctx.lineTo(Q[0], Q[1]);
        }
        cam.proj(x0, 6.6, BZ - 0.03, P); cam.proj(x1, 6.6, BZ - 0.03, Q);
        ctx.moveTo(P[0], P[1]); ctx.lineTo(Q[0], Q[1]);
        ctx.stroke();
      }
    }
    // left wall
    pts.set([BX0, 0, -16, BX0, 0, BZ, BX0, CY, BZ, BX0, CY, -16]);
    F.fillPoly(ctx, cam, pts.subarray(0, 12), F.shade(C.wall, 0.62, 0.2, F.HAZE));

    // floor
    pts.set([BX0, 0, -16, BX1, 0, -16, BX1, 0, BZ, BX0, 0, BZ]);
    if (F.polyPath(ctx, cam, pts.subarray(0, 12))) {
      ctx.fillStyle = F.shade(C.conc, 0.78, 0, F.HAZE);
      ctx.fill();
      // depth-based haze gradient on floor (screen-space approximation)
      cam.proj(30, 0, 4, P);
      const hy = P[1];
      const gg = ctx.createLinearGradient(0, Math.min(hy, H), 0, H);
      gg.addColorStop(0, F.rgb(F.HAZE[0], F.HAZE[1], F.HAZE[2], 0.85));
      gg.addColorStop(0.35, F.rgb(F.HAZE[0], F.HAZE[1], F.HAZE[2], 0.25));
      gg.addColorStop(1, F.rgb(F.HAZE[0], F.HAZE[1], F.HAZE[2], 0.0));
      ctx.fillStyle = gg; ctx.fill();
    }
    // work-light pool and contact shadows on the floor
    Scene.floorPool(ctx, cam, 0.4, 0.55, 3.2, 'rgba(255,214,160,0.13)');
    Scene.footShadow(ctx, cam, -0.85, 0.47, -0.3, F.LZ + 0.3, 0.55);
    Scene.footShadow(ctx, cam, 0.42, 0.8, -0.25, F.LZ + 0.25, 0.4);
    // floor joints
    ctx.strokeStyle = 'rgba(40,36,32,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = -12; x <= 90; x += 6) {
      if (cam.proj(x, 0, -6, P) > cam.near && cam.proj(x, 0, BZ, Q) > cam.near) { ctx.moveTo(P[0], P[1]); ctx.lineTo(Q[0], Q[1]); }
    }
    for (let z = -6; z <= BZ; z += 6) {
      const xa = Math.max(BX0, cam.px - 2);
      if (cam.proj(xa, 0, z, P) > cam.near && cam.proj(BX1, 0, z, Q) > cam.near) { ctx.moveTo(P[0], P[1]); ctx.lineTo(Q[0], Q[1]); }
    }
    ctx.stroke();
    // walkway lines (yellow)
    for (const zl of [-1.0, F.LZ + 1.05]) {
      pts.set([-6, 0.002, zl, 80, 0.002, zl, 80, 0.002, zl + 0.08, -6, 0.002, zl + 0.08]);
      F.fillPoly(ctx, cam, pts.subarray(0, 12), F.shade(C.yellow, 0.75, haze(cam, 6, 0, zl) * 0.6, F.HAZE));
    }

    // columns
    for (let i = 0; i < 13; i++) {
      const x = BX0 + 7.6 + i * 8.2;
      F.box(ctx, cam, x - 0.2, x + 0.2, 0, CY, BZ - 0.6, BZ - 0.2, [72, 76, 80]);
    }

    // background veneer stacks
    for (const s of Scene.stacks) {
      Scene.stack(ctx, cam, s);
    }
  };

  const tmpP = new Float64Array(2), tmpQ = new Float64Array(2), tmpR = new Float64Array(2);
  Scene.floorPool = function (ctx, cam, x, z, r, color) {
    if (cam.proj(x, 0, z, tmpP) <= cam.near) return;
    cam.proj(x + r, 0, z, tmpQ); cam.proj(x, 0, z + r, tmpR);
    const ax = Math.hypot(tmpQ[0] - tmpP[0], tmpQ[1] - tmpP[1]), az = Math.hypot(tmpR[0] - tmpP[0], tmpR[1] - tmpP[1]);
    const rx = Math.max(ax, az), ry = Math.max(4, Math.min(ax, az) * 0.9 + Math.abs(tmpR[1] - tmpP[1]) * 0.4);
    ctx.save();
    ctx.translate(tmpP[0], tmpP[1]);
    ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, color); g.addColorStop(1, 'rgba(255,214,160,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
    ctx.restore();
  };
  // soft contact shadow for a rectangular footprint
  Scene.footShadow = function (ctx, cam, x0, x1, z0, z1, a) {
    const m = 0.18;
    const c = [[x0 - m, z0 - m], [x1 + m, z0 - m], [x1 + m, z1 + m], [x0 - m, z1 + m]];
    for (let i = 0; i < 4; i++) { pts[i * 3] = c[i][0]; pts[i * 3 + 1] = 0.001; pts[i * 3 + 2] = c[i][1]; }
    if (!F.polyPath(ctx, cam, pts.subarray(0, 12))) return;
    ctx.fillStyle = 'rgba(10,8,6,' + (a * 0.45).toFixed(3) + ')';
    ctx.fill();
    const c2 = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
    for (let i = 0; i < 4; i++) { pts[i * 3] = c2[i][0]; pts[i * 3 + 1] = 0.002; pts[i * 3 + 2] = c2[i][1]; }
    if (!F.polyPath(ctx, cam, pts.subarray(0, 12))) return;
    ctx.fillStyle = 'rgba(10,8,6,' + (a * 0.6).toFixed(3) + ')';
    ctx.fill();
  };

  // map pattern onto a planar quad A(u0,v0) B(u1,v0) D(u0,v1); C = B + D - A in world space.
  // The outline is the true projected (near-clipped) quad; only the texture mapping is affine.
  const qa = new Float64Array(2), qb = new Float64Array(2), qd = new Float64Array(2), qpts = new Float64Array(12);
  Scene.texQuad = function (ctx, cam, pats, A, B, D, tw, th, fallback) {
    qpts[0] = A[0]; qpts[1] = A[1]; qpts[2] = A[2];
    qpts[3] = B[0]; qpts[4] = B[1]; qpts[5] = B[2];
    qpts[6] = B[0] + D[0] - A[0]; qpts[7] = B[1] + D[1] - A[1]; qpts[8] = B[2] + D[2] - A[2];
    qpts[9] = D[0]; qpts[10] = D[1]; qpts[11] = D[2];
    if (!F.polyPath(ctx, cam, qpts, 4)) return;
    const ok = cam.proj(A[0], A[1], A[2], qa) > cam.near && cam.proj(B[0], B[1], B[2], qb) > cam.near && cam.proj(D[0], D[1], D[2], qd) > cam.near;
    if (ok && pats) {
      // pick a pre-filtered level so distant faces do not shimmer
      const sv = Math.hypot(qd[0] - qa[0], qd[1] - qa[1]) / th, su = Math.hypot(qb[0] - qa[0], qb[1] - qa[1]) / tw;
      const mn = Math.min(su, sv);
      const lv = mn < 0.22 ? 2 : mn < 0.45 ? 1 : 0;
      const pat = pats[lv], s = 1 << lv;
      if (pat && pat.setTransform) {
        pat.setTransform(new DOMMatrix([(qb[0] - qa[0]) / tw * s, (qb[1] - qa[1]) / tw * s, (qd[0] - qa[0]) / th * s, (qd[1] - qa[1]) / th * s, qa[0], qa[1]]));
        ctx.fillStyle = pat;
      } else ctx.fillStyle = fallback;
    } else ctx.fillStyle = fallback;
    ctx.fill();
  };
  // half / quarter resolution copies of a texture (box-filtered by the browser)
  Scene.mipChain = function (src, levels) {
    const out = [src];
    for (let i = 1; i <= levels; i++) {
      const p = out[i - 1];
      const c = F.makeCanvas(Math.max(1, Math.ceil(p.width / 2)), Math.max(1, Math.ceil(p.height / 2)));
      const g = c.getContext('2d');
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      g.drawImage(p, 0, 0, p.width / 2, p.height / 2);
      out.push(c);
    }
    return out;
  };

  Scene.stack = function (ctx, cam, s) {
    const h = haze(cam, s.x + s.w / 2, 0.5, s.z);
    const sp = F.spot(s.x + s.w / 2, 0.6, s.z);
    // pallet
    F.box(ctx, cam, s.x, s.x + s.w, 0, 0.14, s.z, s.z + s.d, [84, 68, 50]);
    const x0 = s.x + 0.03, x1 = s.x + s.w - 0.03, y0 = 0.14, y1 = 0.14 + s.h, z0 = s.z + 0.03, z1 = s.z + s.d - 0.03;
    const col = F.mix3([214, 186, 140], [196, 150, 104], s.hue);
    // top sheet
    pts.set([x0, y1, z0, x1, y1, z0, x1, y1, z1, x0, y1, z1]);
    F.fillPoly(ctx, cam, pts.subarray(0, 12), F.shade(col, 1.0 * sp, h, F.HAZE));
    if (!Scene.stackPat) Scene.stackPat = Scene.mipChain(Scene.stackTex, 2).map((c) => ctx.createPattern(c, 'repeat'));
    const tw = Scene.stackTex.width, th = Scene.stackTex.height;
    const k = Math.min(1, 0.62 * sp);
    ctx.save();
    // front face (veneer edges)
    if (cam.pz < z0) Scene.texQuad(ctx, cam, Scene.stackPat, [x0, y1, z0], [x1, y1, z0], [x0, y0, z0], tw * (s.w / 1.2), th * (s.h / 1.0), F.shade(col, 0.8, h, F.HAZE));
    // side face
    if (cam.px < x0) Scene.texQuad(ctx, cam, Scene.stackPat, [x0, y1, z1], [x0, y1, z0], [x0, y0, z1], tw * (s.d / 1.2), th * (s.h / 1.0), F.shade(col, 0.7, h, F.HAZE));
    else if (cam.px > x1) Scene.texQuad(ctx, cam, Scene.stackPat, [x1, y1, z0], [x1, y1, z1], [x1, y0, z0], tw * (s.d / 1.2), th * (s.h / 1.0), F.shade(col, 0.7, h, F.HAZE));
    ctx.restore();
    // darken by light falloff + haze over the textured faces
    const dark = 1 - k;
    if (dark > 0.02 || h > 0.02) {
      ctx.fillStyle = F.rgb(F.HAZE[0] * h, F.HAZE[1] * h, F.HAZE[2] * h, Math.min(0.85, dark * 0.8 + h * 0.8));
      if (cam.pz < z0) { pts.set([x0, y1, z0, x1, y1, z0, x1, y0, z0, x0, y0, z0]); if (F.polyPath(ctx, cam, pts.subarray(0, 12))) ctx.fill(); }
      if (cam.px < x0) { pts.set([x0, y1, z1, x0, y1, z0, x0, y0, z0, x0, y0, z1]); if (F.polyPath(ctx, cam, pts.subarray(0, 12))) ctx.fill(); }
      else if (cam.px > x1) { pts.set([x1, y1, z0, x1, y1, z1, x1, y0, z1, x1, y0, z0]); if (F.polyPath(ctx, cam, pts.subarray(0, 12))) ctx.fill(); }
    }
    // strapping bands
    ctx.strokeStyle = F.rgb(30 * sp, 30 * sp, 34 * sp, 0.8 * (1 - h));
    ctx.lineWidth = Math.max(1, cam.f * 0.02 / Math.max(1, cam.depth(s.x, 0.5, s.z)));
    ctx.beginPath();
    for (const fx of [0.25, 0.75]) {
      const xb = x0 + (x1 - x0) * fx;
      cam.proj(xb, y0, z0 - 0.002, P); cam.proj(xb, y1 + 0.002, z0 - 0.002, Q);
      ctx.moveTo(P[0], P[1]); ctx.lineTo(Q[0], Q[1]);
      cam.proj(xb, y1 + 0.002, z1, P);
      ctx.lineTo(P[0], P[1]);
    }
    ctx.stroke();
  };


  // overhead lamps & window light shafts (drawn late, additive feel)
  Scene.drawLights = function (ctx, cam, W, H, light) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 10; i++) {
      const x = F.LAMPX + i * F.LAMPSTEP, y = 6.6, z = 0.65;
      const d = cam.proj(x, y, z, P);
      if (d <= cam.near) continue;
      const s = cam.f * 1.6 / d;
      if (P[0] < -s || P[0] > W + s || P[1] < -s || P[1] > H + s) continue;
      ctx.globalAlpha = 0.55 * light;
      ctx.drawImage(Scene.glow, P[0] - s, P[1] - s, s * 2, s * 2);
      // pool of light on the floor
      const d2 = cam.proj(x, 0.01, z, Q);
      if (d2 > cam.near) {
        const s2 = cam.f * 3.2 / d2;
        ctx.globalAlpha = 0.11 * light;
        ctx.save();
        ctx.translate(Q[0], Q[1]);
        ctx.scale(1, 0.38);
        ctx.drawImage(Scene.glow, -s2, -s2, s2 * 2, s2 * 2);
        ctx.restore();
      }
    }
    ctx.restore();
  };

  Scene.drawLampBodies = function (ctx, cam) {
    for (let i = 0; i < 10; i++) {
      const x = F.LAMPX + i * F.LAMPSTEP, y = 6.6, z = 0.65;
      const d = cam.proj(x, y + 0.35, z, P);
      if (d <= cam.near) continue;
      cam.proj(x, 10, z, Q);
      ctx.strokeStyle = 'rgba(20,20,20,0.8)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(P[0], P[1]); ctx.lineTo(Q[0], Q[1]); ctx.stroke();
      pts.set([x - 0.12, y + 0.35, z, x + 0.12, y + 0.35, z, x + 0.42, y, z, x - 0.42, y, z]);
      F.fillPoly(ctx, cam, pts.subarray(0, 12), '#2a2c2e');
      const s = cam.f * 0.34 / d;
      cam.proj(x, y, z, P);
      ctx.fillStyle = '#fff4dc';
      ctx.beginPath(); ctx.ellipse(P[0], P[1], s, s * 0.28, 0, 0, TAU); ctx.fill();
    }
  };

  // window light shafts
  Scene.drawShafts = function (ctx, cam, amount) {
    if (amount <= 0.01) return;
    ctx.save();
    for (let i = 1; i < 9; i++) {
      const x0 = -16 + 2 + i * 8.2, x1 = x0 + 5.2;
      // shaft from window down toward the floor in front (sun from behind the wall, high)
      pts.set([x0, 8.0, 9.9, x1, 8.0, 9.9, x1 - 2.2, 0.01, 1.5, x0 - 2.2, 0.01, 1.5]);
      if (F.polyPath(ctx, cam, pts.subarray(0, 12))) {
        cam.proj(x0, 8, 9.9, P); cam.proj(x0 - 2.2, 0, 1.5, Q);
        const g = ctx.createLinearGradient(P[0], P[1], Q[0], Q[1]);
        g.addColorStop(0, 'rgba(255,236,200,' + (0.10 * amount).toFixed(3) + ')');
        g.addColorStop(1, 'rgba(255,236,200,0)');
        ctx.fillStyle = g; ctx.fill();
      }
    }
    ctx.restore();
  };

  // ---------------------------------------------------------------------------
  // Conveyor (strap belt veneer tray) along +x
  Scene.drawConveyor = function (ctx, cam, beltPos, W) {
    const y = F.YC, z0 = -0.12, z1 = F.LZ + 0.12, x0 = F.XC0, x1 = F.XC1;
    // legs + shadows (near first is fine: they don't overlap much)
    for (let x = x0 + 0.6; x < x1; x += 2.4) {
      const d = cam.depth(x, 0.4, z0);
      if (d < cam.near) continue;
      if (d > 45 && (Math.round(x / 2.4) % 2)) continue;
      // floor shadow
      const ds = cam.proj(x + 0.3, 0.002, F.LZ / 2, P);
      if (ds > cam.near) {
        const s = cam.f * 1.0 / ds;
        ctx.globalAlpha = 0.5;
        ctx.save(); ctx.translate(P[0], P[1]); ctx.scale(1, 0.45);
        ctx.drawImage(Scene.shadow, -s * 1.3, -s, s * 2.6, s * 2);
        ctx.restore(); ctx.globalAlpha = 1;
      }
      F.box(ctx, cam, x, x + 0.06, 0, y - 0.07, z1 - 0.06, z1, C.frameDark);
      F.box(ctx, cam, x, x + 0.06, 0, y - 0.07, z0, z0 + 0.06, C.frameDark);
      if (d < 20) F.boxX(ctx, cam, x, x + 0.06, 0.18, 0.23, z0, z1, C.frameDark);
    }
    // belt bed (dark)
    pts.set([x0, y - 0.004, z0, x1, y - 0.004, z0, x1, y - 0.004, z1, x0, y - 0.004, z1]);
    F.fillPoly(ctx, cam, pts.subarray(0, 12), F.shade([34, 36, 36], 1, 0, F.HAZE));
    // straps
    const NS = 7;
    for (let s = 0; s < NS; s++) {
      const za = 0.02 + s * ((F.LZ - 0.04) / (NS - 1)) - 0.04, zb = za + 0.08;
      pts.set([x0, y, za, x1, y, za, x1, y, zb, x0, y, zb]);
      F.fillPoly(ctx, cam, pts.subarray(0, 12), F.shade(C.rubber, 1.05, 0, F.HAZE));
    }
    // strap splice marks (show motion) - only near
    ctx.fillStyle = 'rgba(160,160,150,0.5)';
    for (let s = 0; s < NS; s++) {
      const za = 0.02 + s * ((F.LZ - 0.04) / (NS - 1)) - 0.04, zb = za + 0.08;
      for (let k = 0; k < 12; k++) {
        let xm = x0 + ((beltPos * 1 + s * 0.71 + k * 1.9) % 22.8);
        if (xm > x1) continue;
        pts.set([xm, y + 0.001, za, xm + 0.05, y + 0.001, za, xm + 0.05, y + 0.001, zb, xm, y + 0.001, zb]);
        F.polyPath(ctx, cam, pts.subarray(0, 12)) && ctx.fill();
      }
    }
    // far haze over belt (screen-space gradient by depth would be costly; overlay quad strips)
    for (let xa = 8; xa < x1; xa += 8) {
      const h = haze(cam, xa + 4, y, F.LZ / 2);
      pts.set([xa, y + 0.002, z0, xa + 8, y + 0.002, z0, xa + 8, y + 0.002, z1, xa, y + 0.002, z1]);
      F.fillPoly(ctx, cam, pts.subarray(0, 12), F.rgb(F.HAZE[0], F.HAZE[1], F.HAZE[2], h * 0.9));
    }
  };

  // side rails of the conveyor drawn after the sheet so they overlap it
  Scene.drawConveyorRails = function (ctx, cam) {
    const y = F.YC, x0 = F.XC0 - 0.02, x1 = F.XC1;
    // near rail (z<0) is in front of sheet
    for (let xa = x0; xa < x1; xa += 6) {
      const xb = Math.min(x1, xa + 6);
      F.boxX(ctx, cam, xa, xb, y - 0.09, y + 0.025, -0.17, -0.11, C.frame);
    }
    // conveyor end housing
    F.box(ctx, cam, x1, x1 + 1.6, 0, 1.9, -0.6, F.LZ + 0.6, [60, 70, 74]);
  };
  Scene.drawConveyorRailFar = function (ctx, cam) {
    const y = F.YC, x0 = F.XC0 - 0.02, x1 = F.XC1;
    for (let xa = x0; xa < x1; xa += 6) {
      const xb = Math.min(x1, xa + 6);
      F.boxX(ctx, cam, xa, xb, y - 0.09, y + 0.025, F.LZ + 0.11, F.LZ + 0.17, C.frame);
    }
  };

  // waste bin under the knife (closed box with a dark opening on top)
  Scene.drawBin = function (ctx, cam) {
    const b = F.BIN, z0 = -0.22, z1 = F.LZ + 0.22;
    F.box(ctx, cam, b.x0, b.x1, 0, b.y1, z0, z1, [86, 92, 66]);
    pts.set([b.x0 + 0.025, b.y1 + 0.001, z0 + 0.025, b.x1 - 0.025, b.y1 + 0.001, z0 + 0.025, b.x1 - 0.025, b.y1 + 0.001, z1 - 0.025, b.x0 + 0.025, b.y1 + 0.001, z1 - 0.025]);
    F.fillPoly(ctx, cam, pts.subarray(0, 12), '#1a1815');
  };
})();
