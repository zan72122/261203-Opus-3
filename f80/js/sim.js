/* f80 真空成形 — hot sheet as a damped membrane on a coarse grid, plus the fine-grid
 * surface used by the renderer (drape → vacuum snap → formed). */
(function () {
  'use strict';
  const F = window.F80;
  const U = F.U;

  const NX = 97, NY = 59;
  const SX = 1.02, SY = 0.62;
  const HX = (2 * SX) / (NX - 1), HY = (2 * SY) / (NY - 1);

  function Sheet() {
    this.z = new Float32Array(NX * NY);
    this.v = new Float32Array(NX * NY);
    this.ob = new Float32Array(NX * NY);
    this.frameZ = 0.6;
    this.frameV = 0;
    this.load = 0; // gravity-like load (heat softened)
    this.vmax = 1;
    this.c2 = 34; // tension / density
    this.damp = 6.5;
    this.reset(0.6);
  }
  Sheet.prototype.setMolds = function (molds) {
    const T0 = F.T0;
    for (let b = 0; b < NY; b++)
      for (let a = 0; a < NX; a++) {
        const x = -SX + a * HX, y = -SY + b * HY;
        let h = 0;
        if (Math.abs(x) <= F.PLATEN_X && Math.abs(y) <= F.PLATEN_Y)
          for (const m of molds) {
            if (Math.abs(x - m.cx) > m.bx + 0.05 || Math.abs(y - m.cy) > m.by + 0.05) continue;
            const v = F.SDF.moldHAt(m, x, y);
            if (v > h) h = v;
          }
        this.ob[b * NX + a] = h + T0;
      }
  };
  Sheet.prototype.reset = function (fz) {
    this.frameZ = fz;
    this.z.fill(fz);
    this.v.fill(0);
    this.load = 0;
  };
  Sheet.prototype.step = function (dt) {
    if (dt > 0.05) dt = 0.05;
    const n = Math.max(1, Math.ceil(dt / 0.0021));
    const h = dt / n;
    const z = this.z, v = this.v, ob = this.ob;
    const ix2 = 1 / (HX * HX), iy2 = 1 / (HY * HY);
    const c2 = this.c2, damp = this.damp, load = this.load;
    const fz = this.frameZ;
    let vm = 0;
    for (let s = 0; s < n; s++) {
      for (let b = 1; b < NY - 1; b++) {
        let k = b * NX + 1;
        for (let a = 1; a < NX - 1; a++, k++) {
          const zk = z[k];
          const lap = (z[k - 1] + z[k + 1] - 2 * zk) * ix2 + (z[k - NX] + z[k + NX] - 2 * zk) * iy2;
          v[k] += (c2 * lap - load - damp * v[k]) * h;
        }
      }
      for (let b = 1; b < NY - 1; b++) {
        let k = b * NX + 1;
        for (let a = 1; a < NX - 1; a++, k++) {
          let zk = z[k] + v[k] * h;
          if (zk < ob[k]) {
            zk = ob[k];
            if (v[k] < 0) v[k] = 0;
          }
          const vk = v[k];
          if (vk > vm) vm = vk; else if (-vk > vm) vm = -vk;
          z[k] = zk;
        }
      }
      // clamped edges follow the frame
      for (let a = 0; a < NX; a++) {
        z[a] = fz; z[(NY - 1) * NX + a] = fz;
      }
      for (let b = 0; b < NY; b++) {
        z[b * NX] = fz; z[b * NX + NX - 1] = fz;
      }
    }
    this.vmax = vm; // fastest point this step (world units / s)
  };
  // poke: push the membrane down around world point (x,y)
  Sheet.prototype.impulse = function (x, y, amp, r) {
    const a0 = Math.max(1, Math.floor((x - 3 * r + SX) / HX)), a1 = Math.min(NX - 2, Math.ceil((x + 3 * r + SX) / HX));
    const b0 = Math.max(1, Math.floor((y - 3 * r + SY) / HY)), b1 = Math.min(NY - 2, Math.ceil((y + 3 * r + SY) / HY));
    for (let b = b0; b <= b1; b++)
      for (let a = a0; a <= a1; a++) {
        const dx = -SX + a * HX - x, dy = -SY + b * HY - y;
        this.v[b * NX + a] -= amp * Math.exp(-(dx * dx + dy * dy) / (r * r));
      }
  };
  Sheet.prototype.maxSag = function () {
    let m = 0;
    const fz = this.frameZ;
    for (let k = 0; k < this.z.length; k++) { const d = fz - this.z[k]; if (d > m) m = d; }
    return m;
  };
  // centre sag (for shadows etc.)
  Sheet.prototype.centerZ = function () {
    return this.z[((NY / 2) | 0) * NX + ((NX / 2) | 0)];
  };

  // ---- fine grid update modes ----
  // mode: 'flat' | 'sim' | 'vac' | 'formed'
  Sheet.prototype.fill = function (W, mode, o) {
    o = o || {};
    const S = W.S, NT = W.NT;
    const BW = W.BW;
    if (mode === 'flat') {
      const fz = this.frameZ;
      for (let i = 0; i < BW; i++) {
        const jS = W.sjS[i];
        if (jS < 0) continue;
        const lo = Math.max(0, jS - 1), hi = Math.min(NT - 1, W.sjE[i] + 1);
        S.fill(fz, i * NT + lo, i * NT + hi + 1);
      }
      return;
    }
    if (mode === 'sim') {
      const z = this.z, wx = W.wx, wy = W.wy, MHt = W.MHt;
      for (let i = 0; i < BW; i++) {
        const jS = W.sjS[i];
        if (jS < 0) continue;
        const lo = Math.max(0, jS - 1), hi = Math.min(NT - 1, W.sjE[i] + 1);
        for (let k = i * NT + lo, ke = i * NT + hi; k <= ke; k++) {
          let fx = (wx[k] + SX) / HX, fy = (wy[k] + SY) / HY;
          if (fx < 0) fx = 0; else if (fx > NX - 1.0001) fx = NX - 1.0001;
          if (fy < 0) fy = 0; else if (fy > NY - 1.0001) fy = NY - 1.0001;
          const ia = fx | 0, ib = fy | 0;
          const ux = fx - ia, uy = fy - ib;
          const c = ib * NX + ia;
          const top = z[c] + (z[c + 1] - z[c]) * ux;
          const bot = z[c + NX] + (z[c + NX + 1] - z[c + NX]) * ux;
          const h = top + (bot - top) * uy;
          const m = MHt[k];
          S[k] = h > m ? h : m;
        }
      }
      return;
    }
    if (mode === 'snap') {
      // copy current surface as drape start
      W.Sdr.set(S);
      return;
    }
    if (mode === 'form') {
      /* p: 0..1 progress of the vacuum pull (blend drape → fully formed, the sheet near the
       * platen goes first, the mold walls last). o.spring: 0..1 elastic spring-back of a sheet
       * that was never soft (goes flat again once lifted). o.lift: frame lift. o.dents. */
      const p = o.p || 0, spring = o.spring || 0, lift = o.lift || 0;
      const T0 = F.T0;
      const Sdr = W.Sdr, Sfin = W.Sfin, Dm = W.Dm, wx = W.wx, wy = W.wy;
      const dents = o.dents || [];
      for (let i = 0; i < BW; i++) {
        const jS = W.sjS[i];
        if (jS < 0) continue;
        const lo = Math.max(0, jS - 1), hi = Math.min(NT - 1, W.sjE[i] + 1);
        for (let k = i * NT + lo, ke = i * NT + hi; k <= ke; k++) {
          let q = (p - 0.42 * Dm[k]) / 0.58;
          q = q < 0 ? 0 : q > 1 ? 1 : q;
          q = q * q * (2.2 - 1.2 * q); // accelerate, then settle
          const a = Sdr[k];
          let v = a + (Sfin[k] - a) * q;
          if (spring > 0) v += (T0 - v) * spring;
          for (let n = 0; n < dents.length; n++) {
            const dn = dents[n];
            const dx = wx[k] - dn.x, dy = wy[k] - dn.y;
            const e = (dx * dx + dy * dy) / (dn.r * dn.r);
            if (e < 6) v -= dn.d * Math.exp(-e) * U.sstep(T0, T0 + 0.06, v);
          }
          if (v < T0) v = T0;
          S[k] = v + lift;
        }
      }
    }
  };

  F.Sheet = Sheet;
  F.SheetGrid = { NX, NY, SX, SY, HX, HY };
})();
