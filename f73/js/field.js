// f73 — the wheat field: cut state per lane, billboard rows, stubble, windrows, wheel tracks, hero stalks
(function () {
  'use strict';
  const F = window.F73;
  const cam = F.cam;
  const WL = F.WL;
  const FD = (F.field = {});
  const ROW = 0.25; // metres between billboard rows (= grid row depth)
  const NROWS = Math.round((WL.Z1 - WL.Z0) / ROW);
  const CW = 0.5; // grid cell width along x
  const NC = Math.round((WL.X1 - WL.X0) / CW);
  const NCELL = NROWS * NC;
  FD.ROW = ROW; FD.NR = NROWS; FD.CW = CW; FD.NC = NC; FD.NCELL = NCELL;
  // cell state: 0 standing wheat, 1 harvested stubble, 2 flattened (lodged) wheat
  const ST = (FD.st = new Uint8Array(NCELL));
  const STRAW = (FD.straw = new Uint8Array(NCELL)); // 0..3 windrow straw
  const TRK = (FD.trk = new Uint8Array(NCELL)); // wheel track
  const dirty = new Uint8Array(NROWS);
  let anyDirty = true;
  const rows = [];
  for (let k = 0; k < NROWS; k++) rows.push({ cut: [], wheat: [], flat: [], straw: [], trk: [], pre: new Int16Array(NC + 1) });

  FD.reset = function () {
    ST.fill(0);
    STRAW.fill(0);
    TRK.fill(0);
    dirty.fill(1);
    anyDirty = true;
    FD.nCut = 0;
    FD.nFlat = 0;
    FD.lanes = [];
    for (let i = 0; i < WL.NL; i++) {
      FD.lanes.push({ i: i, zc: WL.Z0 + WL.LW * (i + 0.5), dir: i % 2 === 0 ? 1 : -1 });
    }
    FD.wind = 1;
  };
  FD.reset();

  FD.cellOf = function (x, z) {
    const c = Math.floor((x - WL.X0) / CW), k = Math.floor((z - WL.Z0) / ROW);
    if (c < 0 || c >= NC || k < 0 || k >= NROWS) return -1;
    return k * NC + c;
  };
  FD.stateAt = function (x, z) {
    const i = FD.cellOf(x, z);
    return i < 0 ? -1 : ST[i];
  };
  FD.inField = function (x, z) {
    return x >= WL.X0 && x < WL.X1 && z >= WL.Z0 && z < WL.Z1;
  };
  // fraction of field harvested
  FD.progress = function () {
    return FD.nCut / NCELL;
  };
  FD.isUncut = function (x, z) {
    return FD.stateAt(x, z) === 0;
  };
  function setState(i, v) {
    const o = ST[i];
    if (o === v) return;
    if (o === 1) FD.nCut--;
    if (o === 2) FD.nFlat--;
    if (v === 1) FD.nCut++;
    if (v === 2) FD.nFlat++;
    ST[i] = v;
    dirty[(i / NC) | 0] = 1;
    anyDirty = true;
  }
  FD.setState = setState;
  FD.setTrk = function (i) {
    if (TRK[i]) return;
    TRK[i] = 1;
    dirty[(i / NC) | 0] = 1;
    anyDirty = true;
  };
  FD.setStraw = function (i, v) {
    if (STRAW[i] === v) return;
    STRAW[i] = v;
    dirty[(i / NC) | 0] = 1;
    anyDirty = true;
  };

  // visit cells whose centre lies inside a rectangle in an instance's local frame (x scaled by inst.k)
  const corner = [0, 0, 0];
  FD.forRect = function (inst, lx0, lx1, lz0, lz1, fn) {
    const c = Math.cos(inst.th), s = Math.sin(inst.th), K = inst.k || 1;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const lx of [lx0, lx1]) for (const lz of [lz0, lz1]) {
      const px = lx * K;
      const wx = inst.x + px * c - lz * s, wz = inst.z + px * s + lz * c;
      if (wx < x0) x0 = wx;
      if (wx > x1) x1 = wx;
      if (wz < z0) z0 = wz;
      if (wz > z1) z1 = wz;
    }
    const ca = Math.max(0, Math.floor((x0 - WL.X0) / CW)), cb = Math.min(NC - 1, Math.floor((x1 - WL.X0) / CW));
    const ka = Math.max(0, Math.floor((z0 - WL.Z0) / ROW)), kb = Math.min(NROWS - 1, Math.floor((z1 - WL.Z0) / ROW));
    for (let k = ka; k <= kb; k++) {
      const wz = WL.Z0 + (k + 0.5) * ROW;
      for (let cc = ca; cc <= cb; cc++) {
        const wx = WL.X0 + (cc + 0.5) * CW;
        const dx = wx - inst.x, dz = wz - inst.z;
        const lx = (dx * c + dz * s) / K, lz = -dx * s + dz * c;
        if (lx < lx0 || lx > lx1 || lz < lz0 || lz > lz1) continue;
        fn(k * NC + cc, lx, lz, cc, k);
      }
    }
  };
  // deterministic clumps (about 1 m square) used for wheat left standing when driving too fast
  FD.clumpHash = function (i) {
    const c = (i % NC) >> 1, k = ((i / NC) | 0) >> 2;
    let h = (c * 374761393 + k * 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };

  // connected patches of wheat that is still standing or lying flat
  const seen = new Uint8Array(NCELL);
  const stack = new Int32Array(NCELL);
  FD.patches = function (minCells) {
    seen.fill(0);
    const out = [];
    for (let i = 0; i < NCELL; i++) {
      if (seen[i] || ST[i] === 1) continue;
      let sp = 0, n = 0, sx = 0, sz = 0, flat = 0;
      stack[sp++] = i;
      seen[i] = 1;
      let c0 = 1e9, c1 = -1, k0 = 1e9, k1 = -1;
      while (sp) {
        const j = stack[--sp];
        const c = j % NC, k = (j / NC) | 0;
        n++;
        if (ST[j] === 2) flat++;
        sx += c;
        sz += k;
        if (c < c0) c0 = c;
        if (c > c1) c1 = c;
        if (k < k0) k0 = k;
        if (k > k1) k1 = k;
        if (c > 0 && !seen[j - 1] && ST[j - 1] !== 1) { seen[j - 1] = 1; stack[sp++] = j - 1; }
        if (c < NC - 1 && !seen[j + 1] && ST[j + 1] !== 1) { seen[j + 1] = 1; stack[sp++] = j + 1; }
        if (k > 0 && !seen[j - NC] && ST[j - NC] !== 1) { seen[j - NC] = 1; stack[sp++] = j - NC; }
        if (k < NROWS - 1 && !seen[j + NC] && ST[j + NC] !== 1) { seen[j + NC] = 1; stack[sp++] = j + NC; }
      }
      if (n >= (minCells || 1)) {
        out.push({
          n: n, flat: flat,
          x: WL.X0 + (sx / n + 0.5) * CW, z: WL.Z0 + (sz / n + 0.5) * ROW,
          x0: WL.X0 + c0 * CW, x1: WL.X0 + (c1 + 1) * CW, z0: WL.Z0 + k0 * ROW, z1: WL.Z0 + (k1 + 1) * ROW,
        });
      }
    }
    out.sort((a, b) => b.n - a.n);
    return out;
  };
  FD.leftover = function () {
    return NCELL - FD.nCut;
  };

  // run lists per row (rebuilt only for rows that changed)
  function runs(arr, base, list, skip0) {
    list.length = 0;
    let c0 = 0, cur = arr[base];
    for (let c = 1; c <= NC; c++) {
      const v = c < NC ? arr[base + c] : 255;
      if (v !== cur) {
        if (!(skip0 && cur === 0)) list.push([WL.X0 + c0 * CW, WL.X0 + c * CW, cur, c0, c]);
        c0 = c;
        cur = v;
      }
    }
  }
  const tmpRuns = [];
  function buildRow(k) {
    const R = rows[k];
    const base = k * NC;
    runs(ST, base, tmpRuns, false);
    R.cut.length = 0;
    R.wheat.length = 0;
    R.flat.length = 0;
    for (const r of tmpRuns) (r[2] === 0 ? R.wheat : r[2] === 1 ? R.cut : R.flat).push(r);
    runs(STRAW, base, R.straw, true);
    runs(TRK, base, R.trk, true);
    const pre = R.pre;
    pre[0] = 0;
    for (let c = 0; c < NC; c++) pre[c + 1] = pre[c] + (ST[base + c] === 0 ? 1 : 0);
  }
  function rebuild() {
    for (let k = 0; k < NROWS; k++) if (dirty[k]) { buildRow(k); dirty[k] = 0; }
    anyDirty = false;
  }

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

  // items: [{z, draw(ctx)}] sorted far -> near, drawn interleaved with the rows (stones, straw heaps, piles ...)
  FD.draw = function (ctx, t, items) {
    const W = F.tex.WHEAT, S = F.tex.STUB, WR = F.tex.WROW, FL = F.tex.FLAT;
    if (anyDirty) rebuild();
    // base: harvested ground colour (standing and flattened wheat fully cover it)
    for (let i = WL.NL - 1; i >= 0; i--) {
      const z0 = WL.Z0 + i * WL.LW;
      F.groundRect(ctx, WL.X0, WL.X1, z0, z0 + WL.LW, 0, i % 2 ? 'rgb(184,160,108)' : 'rgb(198,174,120)');
    }
    let it = 0;
    let calls = 0;
    const nItems = items ? items.length : 0;
    const RPL = WL.LW / ROW;
    // rows far -> near
    for (let k = NROWS - 1; k >= 0; k--) {
      const z = WL.Z0 + (k + 0.5) * ROW;
      const dz = z - cam.z;
      if (dz < 0.6) break;
      while (it < nItems && items[it].z > z) { items[it++].draw(ctx); calls++; }
      if (cam.f / dz > 400 && cam.y < 2) continue;
      const sp = (Math.max(0.8, cam.y) * cam.f * ROW) / (dz * dz);
      const stride = sp < 0.7 ? 4 : sp < 1.5 ? 2 : 1;
      if (k % stride) continue;
      const li = Math.floor(k / RPL);
      const R = rows[k];
      const off = (k * 7.31) % 16;
      // wheel tracks: flattened, darker straw
      if (R.trk.length) {
        ctx.globalAlpha = 0.45;
        for (const r of R.trk) F.groundRect(ctx, r[0], r[1], z - ROW * 0.5, z + ROW * 0.5, 0.05, 'rgb(136,112,70)');
        ctx.globalAlpha = 1;
        calls += R.trk.length;
      }
      for (const r of R.cut) calls += FD.billboard(ctx, S.imgs[li & 1], S, z, r[0], r[1], off, 0, 1);
      for (const r of R.straw) {
        const lv = r[2];
        calls += FD.billboard(ctx, WR.imgs[lv === 3 ? 0 : 1], WR, z, r[0], r[1], z * 3.3, 0, lv === 3 ? 1.2 : lv === 2 ? 0.8 : 0.5);
      }
      const w = waveAt(z, t);
      for (const r of R.flat) calls += FD.billboard(ctx, FL.imgs[k & 1], FL, z, r[0], r[1], off, w * 0.008 * (cam.f / dz), 1);
      if (!R.wheat.length) continue;
      let vi = Math.floor((w * 0.5 + 0.5) * 3.999);
      if (vi < 0) vi = 0;
      if (vi > 3) vi = 3;
      const sway = (0.035 + 0.03 * FD.wind) * Math.sin(1.9 * t + z * 0.83 + Math.sin(z * 0.37)) * (cam.f / dz) + w * 0.025 * (cam.f / dz);
      const hk = 1 - 0.035 * (w * 0.5 + 0.5);
      const img = W.imgs[vi];
      // occlusion: the next row drawn in front hides our lower part where it is also standing wheat
      let yCut, Rn = null;
      const kn = k - stride;
      if (kn >= 0) {
        const dzn = dz - stride * ROW;
        if (dzn >= 0.6 && !(cam.f / dzn > 400 && cam.y < 2)) {
          const wn = waveAt(z - stride * ROW, t);
          const sn = cam.f / dzn;
          yCut = cam.yH + (cam.y - W.opaque * (1 - 0.035 * (wn * 0.5 + 0.5))) * sn;
          Rn = rows[kn];
        }
      }
      const edge = 12 / (cam.f / dz); // uncropped sliver at range ends, where rows sway past each other
      for (const r of R.wheat) {
        const xa = r[0], xb = r[1];
        const covered = Rn && Rn.pre[r[4]] - Rn.pre[r[3]] === r[4] - r[3];
        if (!covered || xb - xa < 3 * edge) {
          calls += FD.billboard(ctx, img, W, z, xa, xb, off, sway, hk);
          continue;
        }
        calls += FD.billboard(ctx, img, W, z, xa, xa + edge, off, sway, hk);
        calls += FD.billboard(ctx, img, W, z, xa + edge, xb - edge, off, sway, hk, yCut);
        calls += FD.billboard(ctx, img, W, z, xb - edge, xb, off, sway, hk);
      }
    }
    while (it < nItems) { items[it++].draw(ctx); calls++; }
    FD.calls = calls;
  };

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
        for (let c = 0; c < 3; c++) {
          ctx.strokeStyle = CURT_C[c];
          ctx.lineWidth = Math.max(1, (0.0045 * cam.f) / 1.6);
          ctx.beginPath();
          for (const q of curtain[c]) {
            if (FD.stateAt(q[0], 0.1) > 0) continue;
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
      if (FD.stateAt(st.x, st.z) > 0) continue;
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
