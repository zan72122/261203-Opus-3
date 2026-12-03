// f73 — the wheat field: cut state per lane, billboard rows, stubble, windrows, wheel tracks, hero stalks
(function () {
  'use strict';
  const F = window.F73;
  const cam = F.cam;
  const WL = F.WL;
  const FD = (F.field = {});
  const ROW = 0.25; // metres between billboard rows
  const NROWS = Math.round((WL.Z1 - WL.Z0) / ROW);

  FD.reset = function () {
    FD.lanes = [];
    for (let i = 0; i < WL.NL; i++) {
      const zc = WL.Z0 + WL.LW * (i + 0.5);
      const dir = i % 2 === 0 ? 1 : -1;
      const e = dir > 0 ? WL.X0 : WL.X1; // empty interval at the starting edge
      FD.lanes.push({ i: i, zc: zc, dir: dir, ca: e, cb: e, wa: e, wb: e, ta: e, tb: e, cut: false });
    }
    FD.wind = 1;
    FD.gusts = [];
  };
  FD.reset();

  // fraction of field harvested
  FD.progress = function () {
    let s = 0;
    for (const l of FD.lanes) s += Math.max(0, l.cb - l.ca);
    return s / ((WL.X1 - WL.X0) * WL.NL);
  };
  FD.isUncut = function (x, z) {
    const i = Math.floor((z - WL.Z0) / WL.LW);
    if (i < 0 || i >= WL.NL || x < WL.X0 || x > WL.X1) return false;
    const l = FD.lanes[i];
    return !(x >= l.ca && x <= l.cb && l.cb > l.ca);
  };

  // generic billboard strip: img spec {L,H,iw,ih}; z world depth; [xa,xb] world; offset metres; sway px; height scale
  FD.billboard = function (ctx, img, spec, z, xa, xb, offset, sway, hk) {
    const dz = z - cam.z;
    if (dz < 0.5) return 0;
    const s = cam.f / dz;
    const yG = cam.yH + cam.y * s;
    const hp = spec.H * s * (hk || 1);
    if (yG - hp > cam.H || yG < cam.yH - 2) return 0;
    const wx0 = cam.x + (0 - cam.cx - sway - 4) / s;
    const wx1 = cam.x + (cam.W - cam.cx - sway + 4) / s;
    let a = xa > wx0 ? xa : wx0;
    const b = xb < wx1 ? xb : wx1;
    if (a >= b) return 0;
    const L = spec.L, iw = spec.iw, ih = spec.ih;
    let n = 0;
    while (a < b - 1e-4) {
      let u = (a + offset) % L;
      if (u < 0) u += L;
      if (L - u < 1e-4) u = 0;
      let e = a + (L - u);
      if (e > b) e = b;
      if (e <= a) break;
      let su = (u / L) * iw;
      let sw = ((e - a) / L) * iw;
      if (su + sw > iw) sw = iw - su;
      if (sw >= 0.5) {
        const dx = cam.cx + (a - cam.x) * s + sway;
        ctx.drawImage(img, su, 0, sw, ih, dx, yG - hp, (e - a) * s + 0.6, hp);
        n++;
      }
      a = e;
    }
    return n;
  };

  // wave & sway
  function waveAt(z, t) {
    const w = 0.62 * Math.sin(0.42 * z + 1.35 * t) + 0.38 * Math.sin(0.19 * z + 0.7 * t + 1.3);
    return w * FD.wind;
  }

  const items = [];
  FD.draw = function (ctx, t) {
    const W = F.tex.WHEAT, S = F.tex.STUB, WR = F.tex.WROW;
    const tc = (c) => F.rgb(c);
    // base quads
    for (let i = WL.NL - 1; i >= 0; i--) {
      const l = FD.lanes[i];
      const z0 = WL.Z0 + i * WL.LW, z1 = z0 + WL.LW;
      if (l.cb > l.ca) {
        F.groundRect(ctx, l.ca, l.cb, z0, z1, 0, tc(i % 2 ? [168, 142, 92] : [182, 156, 104]));
        if (l.ca > WL.X0) F.groundRect(ctx, WL.X0, l.ca, z0, z1, 0, tc([120, 90, 42]));
        if (l.cb < WL.X1) F.groundRect(ctx, l.cb, WL.X1, z0, z1, 0, tc([120, 90, 42]));
      } else F.groundRect(ctx, WL.X0, WL.X1, z0, z1, 0, tc([120, 90, 42]));
    }
    // extra items: windrows + tracks
    items.length = 0;
    for (const l of FD.lanes) {
      if (l.wb > l.wa) {
        items.push({ z: l.zc + 0.32, k: 'w', l: l, v: 1, h: 0.62 });
        items.push({ z: l.zc, k: 'w', l: l, v: 0, h: 1 });
        items.push({ z: l.zc - 0.32, k: 'w', l: l, v: 1, h: 0.55 });
      }
      if (l.tb > l.ta) {
        items.push({ z: l.zc + 1.45, k: 't', l: l });
        items.push({ z: l.zc - 1.45, k: 't', l: l });
      }
    }
    items.sort((a, b) => b.z - a.z);
    let it = 0;
    let calls = 0;
    // rows far -> near
    for (let k = NROWS - 1; k >= 0; k--) {
      const z = WL.Z0 + (k + 0.5) * ROW;
      const dz = z - cam.z;
      if (dz < 0.6) break;
      while (it < items.length && items[it].z > z) calls += drawItem(ctx, items[it++], t, WR);
      const sp = (Math.max(0.8, cam.y) * cam.f * ROW) / (dz * dz);
      const stride = sp < 0.7 ? 4 : sp < 1.5 ? 2 : 1;
      if (k % stride) continue;
      const li = Math.floor(k / (WL.LW / ROW));
      const l = FD.lanes[li];
      const off = (k * 7.31) % 16;
      const hasCut = l.cb > l.ca;
      if (hasCut) calls += FD.billboard(ctx, S.imgs[li & 1], S, z, l.ca, l.cb, off, 0, 1);
      const w = waveAt(z, t);
      let vi = Math.floor((w * 0.5 + 0.5) * 3.999);
      if (vi < 0) vi = 0;
      if (vi > 3) vi = 3;
      const sway = (0.035 + 0.03 * FD.wind) * Math.sin(1.9 * t + z * 0.83 + Math.sin(z * 0.37)) * (cam.f / dz) + w * 0.025 * (cam.f / dz);
      const hk = 1 - 0.035 * (w * 0.5 + 0.5);
      const img = W.imgs[vi];
      if (!hasCut) calls += FD.billboard(ctx, img, W, z, WL.X0, WL.X1, off, sway, hk);
      else {
        if (l.ca > WL.X0) calls += FD.billboard(ctx, img, W, z, WL.X0, l.ca, off, sway, hk);
        if (l.cb < WL.X1) calls += FD.billboard(ctx, img, W, z, l.cb, WL.X1, off, sway, hk);
      }
    }
    while (it < items.length) calls += drawItem(ctx, items[it++], t, WR);
    FD.calls = calls;
  };

  function drawItem(ctx, item, t, WR) {
    const l = item.l;
    if (item.k === 'w') {
      return FD.billboard(ctx, WR.imgs[item.v], WR, item.z, l.wa, l.wb, item.z * 3.3, 0, item.h);
    }
    // wheel track: flattened, darker straw
    ctx.globalAlpha = 0.5;
    F.groundRect(ctx, l.ta, l.tb, item.z - 0.33, item.z + 0.33, 0.06, 'rgb(136,112,70)');
    ctx.globalAlpha = 1;
    return 1;
  }

  // ---------- hero stalks: big vector wheat right at the field edge (intro close-up) ----------
  const hero = [];
  (function () {
    const r = F.rng(555);
    for (let i = 0; i < 300; i++) {
      const x = -19.5 + r() * 12.5;
      const z = WL.Z0 + 0.04 + r() * 1.3;
      hero.push({ x: x, z: z, h: 0.86 + r() * 0.2, a: (r() - 0.5) * 0.12, ph: r() * 6.28, n: 8 + ((r() * 4) | 0), k: 0.85 + r() * 0.25, lf: r() });
    }
    hero.sort((a, b) => b.z - a.z);
  })();
  FD.drawHero = function (ctx, t, alpha) {
    if (alpha <= 0) return;
    const l0 = FD.lanes[0];
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round';
    for (const st of hero) {
      if (l0.cb > l0.ca && st.x >= l0.ca && st.x <= l0.cb) continue;
      const dz = st.z - cam.z;
      if (dz < 0.6) continue;
      const s = cam.f / dz;
      if (s < 90) continue;
      const bx = cam.cx + (st.x - cam.x) * s;
      if (bx < -200 || bx > cam.W + 200) continue;
      const by = cam.yH + cam.y * s;
      const sw = st.a + (0.05 + 0.04 * FD.wind) * Math.sin(1.7 * t + st.ph) + 0.03 * waveAt(st.z, t);
      const H = st.h * s;
      const tx = bx + Math.sin(sw) * H, ty = by - Math.cos(sw) * H;
      // stem
      const k = st.k;
      ctx.strokeStyle = 'rgb(' + ((196 * k) | 0) + ',' + ((156 * k) | 0) + ',' + ((72 * k) | 0) + ')';
      ctx.lineWidth = Math.max(1, 0.0045 * s);
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(bx + (tx - bx) * 0.3, by - H * 0.5, tx, ty);
      ctx.stroke();
      // a dry leaf
      if (st.lf > 0.4) {
        const ly = by - H * 0.45, lx = bx + (tx - bx) * 0.25;
        ctx.strokeStyle = 'rgb(' + ((206 * k) | 0) + ',' + ((172 * k) | 0) + ',' + ((96 * k) | 0) + ')';
        ctx.lineWidth = Math.max(1, 0.008 * s);
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        const dir = st.lf > 0.7 ? 1 : -1;
        ctx.quadraticCurveTo(lx + dir * 0.12 * s, ly - 0.08 * s, lx + dir * 0.2 * s, ly + 0.02 * s);
        ctx.stroke();
      }
      // ear made of spikelets
      const ang = -Math.PI / 2 + sw * 1.4 + 0.2;
      const len = 0.095 * s;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const n = st.n;
      for (let j = 0; j < n; j++) {
        const f = j / (n - 1);
        const cx = tx + ca * len * f, cy = ty + sa * len * f;
        const side = j % 2 ? 1 : -1;
        const w = (0.0085 - 0.003 * f) * s;
        const ox = -sa * w * 0.6 * side, oy = ca * w * 0.6 * side;
        ctx.fillStyle = 'rgb(' + Math.min(255, (226 * k) | 0) + ',' + Math.min(255, (178 * k) | 0) + ',' + ((80 * k) | 0) + ')';
        ctx.beginPath();
        ctx.ellipse(cx + ox, cy + oy, w * 1.15, w * 0.62, ang + side * 0.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,236,170,0.55)';
        ctx.beginPath();
        ctx.ellipse(cx + ox - sa * w * 0.2, cy + oy + ca * w * 0.2 - w * 0.15, w * 0.6, w * 0.28, ang + side * 0.5, 0, Math.PI * 2);
        ctx.fill();
        // awn
        ctx.strokeStyle = 'rgba(240,214,150,0.6)';
        ctx.lineWidth = Math.max(0.6, 0.0012 * s);
        ctx.beginPath();
        ctx.moveTo(cx + ox, cy + oy);
        const aa = ang + side * 0.35;
        ctx.lineTo(cx + ox + Math.cos(aa) * w * 3.2, cy + oy + Math.sin(aa) * w * 3.2);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  };
})();
