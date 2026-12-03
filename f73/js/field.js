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

  // generic billboard strip: img spec {L,H,iw,ih,top?}; z world depth; [xa,xb] world; offset metres; sway px; height scale;
  // yCut (optional): screen y below which the strip is hidden by a nearer opaque row, so it is not drawn there
  FD.billboard = function (ctx, img, spec, z, xa, xb, offset, sway, hk, yCut) {
    const dz = z - cam.z;
    if (dz < 0.5) return 0;
    const s = cam.f / dz;
    const yG = cam.yH + cam.y * s;
    const hp = spec.H * s * (hk || 1);
    if (yG - hp > cam.H || yG < cam.yH - 2) return 0;
    // source rows actually drawn: skip empty headroom at the top and the occluded part at the bottom
    const ih = spec.ih;
    const v0 = spec.top ? Math.floor(spec.top * ih) : 0;
    let v1 = ih;
    if (yCut !== undefined) {
      v1 = Math.min(ih, Math.ceil(((yCut - (yG - hp)) / hp) * ih) + 2);
      if (v1 <= v0 + 1) return 0;
    }
    const y0 = yG - hp + (v0 / ih) * hp, hh = ((v1 - v0) / ih) * hp;
    const wx0 = cam.x + (0 - cam.cx - sway - 4) / s;
    const wx1 = cam.x + (cam.W - cam.cx - sway + 4) / s;
    let a = xa > wx0 ? xa : wx0;
    const b = xb < wx1 ? xb : wx1;
    if (a >= b) return 0;
    const L = spec.L, iw = spec.iw;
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
        ctx.drawImage(img, su, v0, sw, v1 - v0, dx, y0, (e - a) * s + 0.6, hh);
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
        F.groundRect(ctx, l.ca, l.cb, z0, z1, 0, tc(i % 2 ? [184, 160, 108] : [198, 174, 120]));
        if (l.ca > WL.X0) F.groundRect(ctx, WL.X0, l.ca, z0, z1, 0, tc([120, 90, 42]));
        if (l.cb < WL.X1) F.groundRect(ctx, l.cb, WL.X1, z0, z1, 0, tc([120, 90, 42]));
      } else F.groundRect(ctx, WL.X0, WL.X1, z0, z1, 0, tc([120, 90, 42]));
    }
    // extra items: windrows + tracks
    items.length = 0;
    for (const l of FD.lanes) {
      if (l.wb > l.wa) {
        items.push({ z: l.zc + 0.36, k: 'w', l: l, v: 1, h: 0.8 });
        items.push({ z: l.zc, k: 'w', l: l, v: 0, h: 1.25 });
        items.push({ z: l.zc - 0.36, k: 'w', l: l, v: 1, h: 0.75 });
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
      if (cam.f / dz > 400 && cam.y < 2) continue;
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
      // occlusion: the next row drawn in front (same lane, so same uncut range) hides our lower part
      let yCut;
      const kn = k - stride;
      if (kn >= 0 && Math.floor(kn / (WL.LW / ROW)) === li) {
        const dzn = dz - stride * ROW;
        if (dzn >= 0.6 && !(cam.f / dzn > 400 && cam.y < 2)) {
          const wn = waveAt(z - stride * ROW, t);
          const sn = cam.f / dzn;
          yCut = cam.yH + (cam.y - W.opaque * (1 - 0.035 * (wn * 0.5 + 0.5))) * sn;
        }
      }
      const edge = 12 / (cam.f / dz); // uncropped sliver at range ends, where rows sway past each other
      const wheat = (xa, xb) => {
        if (yCut === undefined || xb - xa < 3 * edge) {
          calls += FD.billboard(ctx, img, W, z, xa, xb, off, sway, hk);
          return;
        }
        calls += FD.billboard(ctx, img, W, z, xa, xa + edge, off, sway, hk);
        calls += FD.billboard(ctx, img, W, z, xa + edge, xb - edge, off, sway, hk, yCut);
        calls += FD.billboard(ctx, img, W, z, xb - edge, xb, off, sway, hk);
      };
      if (!hasCut) wheat(WL.X0, WL.X1);
      else {
        if (l.ca > WL.X0) wheat(WL.X0, l.ca);
        if (l.cb < WL.X1) wheat(l.cb, WL.X1);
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
    for (let i = 0; i < 620; i++) {
      const x = -17.4 + r() * 8.4;
      const z = WL.Z0 + 0.03 + r() * 1.25;
      hero.push({ x: x, z: z, h: 0.86 + r() * 0.2, a: (r() - 0.5) * 0.12, ph: r() * 6.28, n: 8 + ((r() * 4) | 0), k: 0.85 + r() * 0.25, lf: r() });
    }
    hero.sort((a, b) => b.z - a.z);
  })();
  // a dense curtain of lower stems in the shade under the ears (world anchored, one path per tone)
  const curtain = [[], [], []];
  (function () {
    const r = F.rng(515);
    for (let i = 0; i < 900; i++) curtain[i % 3].push([-17.6 + r() * 8.8, 0.3 + r() * 0.9, 0.35 + r() * 0.3, (r() - 0.5) * 0.1]);
  })();
  const CURT_C = ['rgb(176,134,62)', 'rgb(146,108,48)', 'rgb(198,160,84)'];
  FD.drawHero = function (ctx, t, alpha) {
    if (alpha <= 0) return;
    const l0 = FD.lanes[0];
    const ears = F.tex.ears;
    const dpr = F.dpr || 1;
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round';
    // deep shade among the stems at the very edge (rows here are replaced by vector stalks)
    if (cam.y < 2) {
      const zr = 0.875 - cam.z;
      const yg = cam.yH + (cam.y * cam.f) / Math.max(0.6, zr);
      if (yg < cam.H) {
        const g = ctx.createLinearGradient(0, yg - 40, 0, cam.H);
        g.addColorStop(0, 'rgba(150,112,52,0)');
        g.addColorStop(0.15, 'rgb(136,102,48)');
        g.addColorStop(0.6, 'rgb(112,84,40)');
        g.addColorStop(1, 'rgb(92,70,34)');
        ctx.fillStyle = g;
        ctx.fillRect(0, yg - 40, cam.W, cam.H - yg + 40);
        const l0c = FD.lanes[0];
        for (let c = 0; c < 3; c++) {
          ctx.strokeStyle = CURT_C[c];
          ctx.lineWidth = Math.max(1, (0.0045 * cam.f) / 1.6);
          ctx.beginPath();
          for (const q of curtain[c]) {
            if (l0c.cb > l0c.ca && q[0] >= l0c.ca && q[0] <= l0c.cb) continue;
            const dz = q[1] - cam.z;
            const s = cam.f / dz;
            const bx = cam.cx + (q[0] - cam.x) * s;
            if (bx < -20 || bx > cam.W + 20) continue;
            const by = cam.yH + cam.y * s;
            ctx.moveTo(bx, by);
            ctx.lineTo(bx + q[3] * q[2] * s, by - q[2] * s);
          }
          ctx.stroke();
        }
      }
    }
    for (const st of hero) {
      if (l0.cb > l0.ca && st.x >= l0.ca && st.x <= l0.cb) continue;
      const dz = st.z - cam.z;
      if (dz < 0.6) continue;
      const s = cam.f / dz;
      if (s < 110) continue;
      const bx = cam.cx + (st.x - cam.x) * s;
      if (bx < -120 || bx > cam.W + 120) continue;
      const by = cam.yH + cam.y * s;
      if (by - st.h * s > cam.H) continue;
      const sw = st.a + (0.05 + 0.04 * FD.wind) * Math.sin(1.7 * t + st.ph) + 0.03 * waveAt(st.z, t);
      const H = st.h * s;
      const tx = bx + Math.sin(sw) * H, ty = by - Math.cos(sw) * H;
      // stem from the ground, darker low down
      const k = st.k;
      ctx.strokeStyle = 'rgb(' + ((200 * k) | 0) + ',' + ((160 * k) | 0) + ',' + ((76 * k) | 0) + ')';
      ctx.lineWidth = Math.max(1, 0.0055 * s);
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(bx + (tx - bx) * 0.35, by - H * 0.55, tx, ty);
      ctx.stroke();
      // a dry leaf hanging off some stems
      if (st.lf > 0.55) {
        const ly = by - H * (0.25 + 0.3 * st.lf), lx = bx + (tx - bx) * (0.15 + 0.2 * st.lf);
        const d = st.lf > 0.78 ? 1 : -1;
        ctx.strokeStyle = 'rgb(' + ((206 * k) | 0) + ',' + ((172 * k) | 0) + ',' + ((98 * k) | 0) + ')';
        ctx.lineWidth = Math.max(1, 0.007 * s);
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.quadraticCurveTo(lx + d * 0.05 * s, ly - 0.01 * s, lx + d * 0.08 * s, ly + 0.1 * s);
        ctx.stroke();
      }
      // ear sprite, nodding a little
      const ang = sw * 1.4 + 0.12 * (st.lf - 0.5);
      const len = (0.1 + 0.02 * st.lf) * s; // ear incl. awns
      const sc = len / 150;
      const ca = Math.cos(ang) * sc * dpr, sa = Math.sin(ang) * sc * dpr;
      ctx.setTransform(ca, sa, -sa, ca, tx * dpr, ty * dpr);
      ctx.drawImage(ears[st.n % 3], -22, -150 + 6);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    ctx.globalAlpha = 1;
  };
})();
