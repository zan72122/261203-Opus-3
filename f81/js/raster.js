/* f81 — 松ぼっくりのソフトウェア描画（Zバッファ＋遅延シェーディング＋影マップ）
   ワーカーでもメインスレッドでも動く。出力は RGBA のピクセル列。 */
(function (root) {
  'use strict';
  const F = root.F81 || (root.F81 = {});
  const U = F.U;
  const CC = F.ConeConst;

  function Renderer(cone) {
    this.cone = cone;
    this.W = 0;
    this.H = 0;
    this.fiber = U.noiseTex(128, 5, [[64, 3, 1], [128, 6, 0.7], [32, 2, 0.5], [16, 16, 0.25]]);
    this.mott = U.noiseTex(128, 9, [[8, 8, 1], [16, 16, 0.7], [32, 32, 0.45], [64, 64, 0.3]]);
    this.lut = U.makeToneLUT(4096, 4);
    this.SM = 224;
    this.sm = new Float32Array(this.SM * this.SM);
    this.smMask = new Uint8Array(this.SM * this.SM);
    const nt = cone.NTri, nv = cone.NVtx;
    this.fa = new Int32Array(nt);
    this.fb = new Int32Array(nt);
    this.SX = new Float32Array(nv);
    this.SY = new Float32Array(nv);
    this.SZ = new Float32Array(nv); // 1/z
    this.VD = new Float32Array(nv); // 法線と視線の内積
    this.g = new Float32Array(2);
    this.mat = makeMaterials();
  }

  function makeMaterials() {
    const h = U.hexLin;
    return {
      apo: h('#78573a'),
      apoLow: h('#5e3d27'),
      keel: h('#a28058'),
      umbo: h('#54402f'),
      blade: h('#5a3520'),
      adax: h('#a8744a'),
      adaxBase: h('#6a3f22'),
      adaxTip: h('#7a4b2c'),
      edge: h('#4f2e1a'),
      core: h('#24160e'),
      wing: h('#b88d5c'),
      seed: h('#5a4030'),
      scar: h('#c99d6c'),
      weath: h('#8d7e6c'),
    };
  }

  Renderer.prototype.resize = function (w, h) {
    if (w === this.W && h === this.H) return;
    this.W = w;
    this.H = h;
    const n = w * h;
    this.IZ = new Float32Array(n);
    this.TID = new Int32Array(n);
    this.B1 = new Float32Array(n);
    this.B2 = new Float32Array(n);
  };

  // P: { w,h, cam:{pos,right,up,fwd,F,cx,cy}, open(Float32Array N), seeds(Uint8Array N), wet, sun, sunDir, sunCol, skyCol, bounceCol, yaw, exposure, out(Uint8ClampedArray) }
  Renderer.prototype.render = function (P) {
    const t0 = now();
    const cone = this.cone;
    const N = cone.N;
    this.resize(P.w, P.h);
    cone.build(P.open, P.yaw || 0, P.over || 0);
    const W = this.W, H = this.H;
    const cam = P.cam;
    const cpx = cam.pos[0], cpy = cam.pos[1], cpz = cam.pos[2];
    const rx = cam.right[0], ry = cam.right[1], rz = cam.right[2];
    const ux = cam.up[0], uy = cam.up[1], uz = cam.up[2];
    const fx = cam.fwd[0], fy = cam.fwd[1], fz = cam.fwd[2];
    const FL = cam.F, CX = cam.cx, CY = cam.cy;
    const px = cone.px, py = cone.py, pz = cone.pz, nx = cone.nx, ny = cone.ny, nz = cone.nz;
    const SX = this.SX, SY = this.SY, SZ = this.SZ, VD = this.VD;
    const nv = cone.NVtx;
    for (let i = 0; i < nv; i++) {
      const dx = px[i] - cpx, dy = py[i] - cpy, dz = pz[i] - cpz;
      const zc = dx * fx + dy * fy + dz * fz;
      const xc = dx * rx + dy * ry + dz * rz;
      const yc = dx * ux + dy * uy + dz * uz;
      const iz = 1 / zc;
      SX[i] = CX + FL * xc * iz;
      SY[i] = CY - FL * yc * iz;
      SZ[i] = iz;
      VD[i] = -(nx[i] * dx + ny[i] * dy + nz[i] * dz) * iz;
    }
    // 目印をスクリーンへ
    const A = cone.anch;
    const anchOut = P.anchOut;
    if (anchOut) {
      for (let i = 0; i < N; i++) {
        for (let q = 0; q < 2; q++) {
          const o = i * 12 + q * 6;
          const dx = A[o] - cpx, dy = A[o + 1] - cpy, dz = A[o + 2] - cpz;
          const zc = dx * fx + dy * fy + dz * fz;
          const xc = dx * rx + dy * ry + dz * rz;
          const yc = dx * ux + dy * uy + dz * uz;
          const dl = Math.sqrt(dx * dx + dy * dy + dz * dz);
          const facing = -(A[o + 3] * dx + A[o + 4] * dy + A[o + 5] * dz) / dl;
          const oo = i * 16 + q * 8;
          anchOut[oo] = CX + (FL * xc) / zc;
          anchOut[oo + 1] = CY - (FL * yc) / zc;
          anchOut[oo + 2] = zc;
          anchOut[oo + 3] = facing;
          anchOut[oo + 4] = A[o];
          anchOut[oo + 5] = A[o + 1];
          anchOut[oo + 6] = A[o + 2];
          anchOut[oo + 7] = A[o + 4];
        }
      }
    }
    const t1 = now();
    // ---- 可視バッファ
    const IZ = this.IZ, TID = this.TID, B1 = this.B1, B2 = this.B2;
    IZ.fill(0);
    TID.fill(-1);
    const open = P.open;
    let maxOpen = 0;
    for (let i = 0; i < N; i++) if (open[i] > maxOpen) maxOpen = open[i];
    const T0 = cone.t0, T1 = cone.t1, T2 = cone.t2, TS = cone.ts, TH = cone.th;
    const FA = this.fa, FB = this.fb;
    const NT = cone.NTri;
    let drawn = 0;
    let bx0 = W, bx1 = -1, by0 = H, by1 = -1;
    for (let t = 0; t < NT; t++) {
      const sid = TS[t];
      if (TH[t]) {
        if (sid >= 0 ? open[sid] < 0.02 : maxOpen < 0.03) continue;
      }
      const a = T0[t];
      let b = T1[t], c = T2[t];
      if (VD[a] + VD[b] + VD[c] < -0.05) continue;
      let x0 = SX[a], y0 = SY[a], x1 = SX[b], y1 = SY[b], x2 = SX[c], y2 = SY[c];
      let area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
      if (area < 0) {
        const tb = b; b = c; c = tb;
        let tmp = x1; x1 = x2; x2 = tmp;
        tmp = y1; y1 = y2; y2 = tmp;
        area = -area;
      }
      if (area < 1e-6) continue;
      FA[t] = b;
      FB[t] = c;
      let minX = Math.floor(Math.min(x0, x1, x2)), maxX = Math.ceil(Math.max(x0, x1, x2));
      let minY = Math.floor(Math.min(y0, y1, y2)), maxY = Math.ceil(Math.max(y0, y1, y2));
      if (minX < 0) minX = 0;
      if (minY < 0) minY = 0;
      if (maxX > W - 1) maxX = W - 1;
      if (maxY > H - 1) maxY = H - 1;
      if (minX > maxX || minY > maxY) continue;
      drawn++;
      if (minX < bx0) bx0 = minX;
      if (maxX > bx1) bx1 = maxX;
      if (minY < by0) by0 = minY;
      if (maxY > by1) by1 = maxY;
      const inv = 1 / area;
      const z0 = SZ[a], z1 = SZ[b], z2 = SZ[c];
      const a0 = -(y2 - y1), b0 = x2 - x1;
      const a1 = -(y0 - y2), b1 = x0 - x2;
      const a2 = -(y1 - y0), b2 = x1 - x0;
      const sx0 = minX + 0.5, sy0 = minY + 0.5;
      let r0 = b0 * (sy0 - y1) + a0 * (sx0 - x1);
      let r1 = b1 * (sy0 - y2) + a1 * (sx0 - x2);
      let r2 = b2 * (sy0 - y0) + a2 * (sx0 - x0);
      for (let yy = minY; yy <= maxY; yy++) {
        let e0 = r0, e1 = r1, e2 = r2;
        let idx = yy * W + minX;
        for (let xx = minX; xx <= maxX; xx++, idx++) {
          if (e0 >= 0 && e1 >= 0 && e2 >= 0) {
            const z = (e0 * z0 + e1 * z1 + e2 * z2) * inv;
            if (z > IZ[idx]) {
              IZ[idx] = z;
              TID[idx] = t;
              B1[idx] = e1 * inv;
              B2[idx] = e2 * inv;
            }
          }
          e0 += a0;
          e1 += a1;
          e2 += a2;
        }
        r0 += b0;
        r1 += b1;
        r2 += b2;
      }
    }
    this.bbx0 = bx0; this.bbx1 = bx1; this.bby0 = by0; this.bby1 = by1;
    this.bbox = [bx0, by0, bx1, by1];
    const t2 = now();
    // ---- 影マップ（太陽から見た深さ）
    const sun = P.sun || 0;
    const L = P.sunDir;
    const SMs = this.SM;
    const sm = this.sm;
    const R0 = 0.78, ccy = 0.48;
    // 光の座標軸
    const lzx = -L[0], lzy = -L[1], lzz = -L[2];
    let lxx = lzz, lxy = 0, lxz = -lzx; // cross(lz, up) の向き
    {
      const l = Math.hypot(lxx, lxz) || 1;
      lxx /= l;
      lxz /= l;
    }
    const lyx = lxy * lzz - lxz * lzy, lyy = lxz * lzx - lxx * lzz, lyz = lxx * lzy - lxy * lzx;
    const smK = SMs / (2 * R0);
    const smInfo = { lx: [lxx, lxy, lxz], ly: [lyx, lyy, lyz], lz: [lzx, lzy, lzz], cy: ccy, R0, S: SMs };
    let useShadow = sun > 0.01;
    if (useShadow) {
      sm.fill(1e9);
      const SA = this.SX, SB = this.SY, SD = this.SZ; // 再利用（可視判定のあとは不要）
      for (let i = 0; i < nv; i++) {
        const dx = px[i], dy = py[i] - ccy, dz = pz[i];
        SA[i] = (dx * lxx + dy * lxy + dz * lxz + R0) * smK;
        SB[i] = (R0 - (dx * lyx + dy * lyy + dz * lyz)) * smK;
        SD[i] = dx * lzx + dy * lzy + dz * lzz;
      }
      for (let t = 0; t < NT; t++) {
        const sid = TS[t];
        if (TH[t]) {
          if (sid >= 0 ? open[sid] < 0.02 : maxOpen < 0.03) continue;
        }
        const a = T0[t];
        let b = T1[t], c = T2[t];
        let x0 = SA[a], y0 = SB[a], x1 = SA[b], y1 = SB[b], x2 = SA[c], y2 = SB[c];
        let area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
        if (area < 0) {
          const tb = b; b = c; c = tb;
          let tmp = x1; x1 = x2; x2 = tmp;
          tmp = y1; y1 = y2; y2 = tmp;
          area = -area;
        }
        if (area < 1e-6) continue;
        let minX = Math.floor(Math.min(x0, x1, x2)), maxX = Math.ceil(Math.max(x0, x1, x2));
        let minY = Math.floor(Math.min(y0, y1, y2)), maxY = Math.ceil(Math.max(y0, y1, y2));
        if (minX < 0) minX = 0;
        if (minY < 0) minY = 0;
        if (maxX > SMs - 1) maxX = SMs - 1;
        if (maxY > SMs - 1) maxY = SMs - 1;
        if (minX > maxX || minY > maxY) continue;
        const inv = 1 / area;
        const z0 = SD[a], z1 = SD[b], z2 = SD[c];
        const a0 = -(y2 - y1), b0 = x2 - x1;
        const a1 = -(y0 - y2), b1 = x0 - x2;
        const a2 = -(y1 - y0), b2 = x1 - x0;
        const sx0 = minX + 0.5, sy0 = minY + 0.5;
        let r0 = b0 * (sy0 - y1) + a0 * (sx0 - x1);
        let r1 = b1 * (sy0 - y2) + a1 * (sx0 - x2);
        let r2 = b2 * (sy0 - y0) + a2 * (sx0 - x0);
        for (let yy = minY; yy <= maxY; yy++) {
          let e0 = r0, e1 = r1, e2 = r2;
          let idx = yy * SMs + minX;
          for (let xx = minX; xx <= maxX; xx++, idx++) {
            if (e0 >= 0 && e1 >= 0 && e2 >= 0) {
              const z = (e0 * z0 + e1 * z1 + e2 * z2) * inv;
              if (z < sm[idx]) sm[idx] = z;
            }
            e0 += a0;
            e1 += a1;
            e2 += a2;
          }
          r0 += b0;
          r1 += b1;
          r2 += b2;
        }
      }
      // 台に落ちる影のマスク
      const mk = this.smMask;
      for (let i = 0; i < sm.length; i++) mk[i] = sm[i] < 1e8 ? 255 : 0;
    }
    const t3 = now();
    // 陰影付けは別の関数に分ける（1つの関数が大きすぎると、ブラウザの JS エンジンが最適化をあきらめて何倍も遅くなるため）
    this._shade(P, { W, H, N, L, R0, SMs, sm, smK, sun, useShadow, ccy, cone, cpx, cpy, cpz, lxx, lxy, lxz, lyx, lyy, lyz, lzx, lzy, lzz, open, px, py, pz, nx, ny, nz, TID, B1, B2, FA, FB, T0, T1, T2, TS, bx0, bx1, by0, by1 });
    const t4 = now();
    this.stats = { geo: t1 - t0, vis: t2 - t1, sm: t3 - t2, shade: t4 - t3, total: t4 - t0, tris: drawn };
    return { smInfo: useShadow ? smInfo : null, lift: cone.lift, bbox: this.bbox };
  };

  Renderer.prototype._shade = function (P, C) {
    const { W, H, N, L, R0, SMs, sm, smK, sun, useShadow, ccy, cone, cpx, cpy, cpz, lxx, lxy, lxz, lyx, lyy, lyz, lzx, lzy, lzz, open, px, py, pz, nx, ny, nz, TID, B1, B2, FA, FB, T0, T1, T2, TS, bx0, bx1, by0, by1 } = C;
    // ---- 陰影
    const out = P.out;
    new Uint32Array(out.buffer, out.byteOffset, W * H).fill(0);
    const lut = this.lut;
    const LUTK = 4095 / 4;
    const M = this.mat;
    const fib = this.fiber, mot = this.mott;
    const UU = cone.uu, VV = cone.vv;
    const tX = cone.tx, tY = cone.ty, tZ = cone.tz;
    const TT = cone.tt;
    const wet = P.wet || 0;
    const seeds = P.seeds;
    const Lx = L[0], Ly = L[1], Lz = L[2];
    const sc = P.sunCol, kc = P.skyCol, bc = P.bounceCol;
    const sunR = sc[0] * sun, sunG = sc[1] * sun, sunB = sc[2] * sun;
    const kcR = kc[0], kcG = kc[1], kcB = kc[2], bcR = bc[0], bcG = bc[1], bcB = bc[2];
    const exposure = P.exposure || 1;
    const g = this.g;
    const apoGrad = CC.apoGrad;
    const V_K = CC.V_K;
    const cyaw = Math.cos(P.yaw || 0), syaw = Math.sin(P.yaw || 0);
    const tauX = this.tauX || (this.tauX = new Float32Array(N)), tauZ = this.tauZ || (this.tauZ = new Float32Array(N));
    const sWm = this.sWm || (this.sWm = new Float32Array(N));
    const sLen = this.sLen || (this.sLen = new Float32Array(N));
    const sTA = this.sTA || (this.sTA = new Float32Array(N));
    const sT1 = this.sT1 || (this.sT1 = new Float32Array(N));
    const sT2 = this.sT2 || (this.sT2 = new Float32Array(N));
    for (let i = 0; i < N; i++) {
      const S = cone.sc[i];
      tauX[i] = -(Math.sin(S.phi) * cyaw + Math.cos(S.phi) * syaw);
      tauZ[i] = Math.cos(S.phi) * cyaw - Math.sin(S.phi) * syaw;
      sWm[i] = S.Wm * 0.98;
      sLen[i] = S.len;
      sTA[i] = S.tA * 0.6;
      sT1[i] = 0.85 + 0.3 * S.tint;
      sT2[i] = 0.9 + 0.2 * S.tint2;
    }
    const mApo = M.apo, mLow = M.apoLow, mKeel = M.keel, mUmbo = M.umbo, mBlade = M.blade;
    const mAd = M.adax, mAdB = M.adaxBase, mAdT = M.adaxTip, mEdge = M.edge, mCore = M.core;
    const mWing = M.wing, mSeed = M.seed, mScar = M.scar, mWea = M.weath;
    const smBias = 0.016;
    // 色水（鱗片ごと：外側 dO / 内側 dI、rgb+量）・霜・からから
    const dO = P.dyeO || null, dI = P.dyeI || null;
    const hasDye = !!(dO && dI);
    const frost = P.frost || 0, parch = P.parch || 0;

    for (let yy = by0; yy <= by1; yy++) {
      let idx = yy * W + bx0;
      for (let xx = bx0; xx <= bx1; xx++, idx++) {
        const t = TID[idx];
        if (t < 0) continue;
        const o4 = idx * 4;
        const a = T0[t], b = FA[t], c = FB[t];
        const w1 = B1[idx], w2 = B2[idx], w0 = 1 - w1 - w2;
        const PX = w0 * px[a] + w1 * px[b] + w2 * px[c];
        const PY = w0 * py[a] + w1 * py[b] + w2 * py[c];
        const PZ = w0 * pz[a] + w1 * pz[b] + w2 * pz[c];
        let NX = w0 * nx[a] + w1 * nx[b] + w2 * nx[c];
        let NY = w0 * ny[a] + w1 * ny[b] + w2 * ny[c];
        let NZ = w0 * nz[a] + w1 * nz[b] + w2 * nz[c];
        let nl = 1 / Math.sqrt(NX * NX + NY * NY + NZ * NZ + 1e-12);
        NX *= nl;
        NY *= nl;
        NZ *= nl;
        const u = w0 * UU[a] + w1 * UU[b] + w2 * UU[c];
        const v = w0 * VV[a] + w1 * VV[b] + w2 * VV[c];
        const sid = TS[t];
        const surf = TT[t];
        let ar, ag, ab, ao = 1, gloss = 10, specK = 0.05, op = 0, patch = 0.6;
        if (sid >= 0) {
          op = open[sid];
          const au = u < 0 ? -u : u;
          if (surf === 0) {
            // 背面（外側）：先はひし形のりゅう起、根元側は繊維のすじ
            const hw = v <= V_K ? 0.4 + 0.6 * ss(0, V_K, v) : Math.max(0.1, (1 - (v - V_K) / (1 - V_K)) * (1 + 0.18 * (v - V_K) / (1 - V_K)));
            const xu = (u * hw) / 0.98;
            const dv = v - V_K;
            const f = samp(fib, u * 34 + sid * 13.1, v * 5 + sid * 7.3);
            const btex = 0.7 + 0.55 * f;
            const t1 = sT1[sid];
            if (v > 0.41) {
              apoGrad(xu, v, g);
              const k = sTA[sid];
              const gu = (g[0] / sWm[sid]) * k;
              const gv = (g[1] / sLen[sid]) * k;
              const TVx = w0 * tX[a] + w1 * tX[b] + w2 * tX[c];
              const TVy = w0 * tY[a] + w1 * tY[b] + w2 * tY[c];
              const TVz = w0 * tZ[a] + w1 * tZ[b] + w2 * tZ[c];
              NX -= gu * tauX[sid] + gv * TVx;
              NY -= gv * TVy;
              NZ -= gu * tauZ[sid] + gv * TVz;
              nl = 1 / Math.sqrt(NX * NX + NY * NY + NZ * NZ);
              NX *= nl;
              NY *= nl;
              NZ *= nl;
              const apo = ss(0.4, 0.5, v);
              const ue = (xu * xu) / 0.018 + (dv * dv) / 0.0022;
              const umb = ue < 0.3 ? 1 : ue > 1.1 ? 0 : 1 - ss(0.3, 1.1, ue);
              const adv = dv < 0 ? -dv : dv;
              const kl = adv < 0.05 ? (1 - adv / 0.05) * (1 - au) : 0;
              const low = dv < 0 ? ss(0, 0.2, -dv) * 0.8 : 0;
              const mx = xu * 40 + sid * 9.7, my = v * 70 + sid * 5.1;
              const m = samp(mot, mx, my);
              patch = m;
              // 表面の細かなざらつき（模様の濃淡を高さとみなして法線をゆらす）
              {
                const bk = 0.55 * apo;
                const du = (samp(mot, mx + 0.7, my) - m) * bk;
                const dw = (samp(mot, mx, my + 0.7) - m) * bk;
                NX -= du * tauX[sid] + dw * TVx;
                NY -= dw * TVy;
                NZ -= du * tauZ[sid] + dw * TVz;
                nl = 1 / Math.sqrt(NX * NX + NY * NY + NZ * NZ);
                NX *= nl;
                NY *= nl;
                NZ *= nl;
              }
              let r = mApo[0] + (mLow[0] - mApo[0]) * low;
              let gg = mApo[1] + (mLow[1] - mApo[1]) * low;
              let bb = mApo[2] + (mLow[2] - mApo[2]) * low;
              r += (mKeel[0] - r) * kl * 0.6;
              gg += (mKeel[1] - gg) * kl * 0.6;
              bb += (mKeel[2] - bb) * kl * 0.6;
              r += (mUmbo[0] - r) * umb * 0.75;
              gg += (mUmbo[1] - gg) * umb * 0.75;
              bb += (mUmbo[2] - bb) * umb * 0.75;
              // 風雨にさらされた上面は、灰色がかって白っぽい（まだら）
              const wz = samp(mot, xu * 6 + sid * 3.3, v * 9 + sid * 1.7);
              // ぬれると灰色は消えて、こげ茶にもどる
              let wea = (ss(0.42, 0.72, wz) * (dv > 0 ? 0.75 : 0.25) + 0.45 * parch) * (1 - umb) * (1 - 0.8 * wet);
              if (wea > 1) wea = 1;
              r += (mWea[0] - r) * wea;
              gg += (mWea[1] - gg) * wea;
              bb += (mWea[2] - bb) * wea;
              const tex = 0.66 + 0.6 * m + 0.18 * (f - 0.5);
              ar = (mBlade[0] * btex + (r * tex - mBlade[0] * btex) * apo) * t1;
              ag = (mBlade[1] * btex + (gg * tex - mBlade[1] * btex) * apo) * t1;
              ab = (mBlade[2] * btex + (bb * tex - mBlade[2] * btex) * apo) * sT2[sid];
              specK = 0.025 + 0.035 * kl;
            } else {
              ar = mBlade[0] * btex * t1;
              ag = mBlade[1] * btex * t1;
              ab = mBlade[2] * btex * sT2[sid];
            }
            // 合わせ目の暗がり（閉じているほど強い）
            const cl = 1 - op;
            if (au > 0.78) ao *= 1 - 0.6 * ss(0.78, 1.0, au) * (0.3 + 0.7 * cl);
            if (cl > 0.3) ao *= 1 - (1 - (0.4 + 0.6 * ss(0.43, 0.58, v))) * ss(0.3, 0.8, cl);
            ao *= 0.15 + 0.85 * ss(0.05, 0.7, v);
            gloss = 9;
          } else if (surf === 1) {
            // 腹面（内側）：明るい木肌。種がついていれば翼が見える
            const f = samp(fib, u * 30 + sid * 5.9, v * 4 + sid * 3.7);
            let r = mAd[0], gg = mAd[1], bb = mAd[2];
            if (v < 0.35) {
              const bse = ss(0.35, 0.0, v);
              r += (mAdB[0] - r) * bse;
              gg += (mAdB[1] - gg) * bse;
              bb += (mAdB[2] - bb) * bse;
            }
            if (v > 0.68) {
              const tip = ss(0.68, 0.86, v);
              r += (mAdT[0] - r) * tip;
              gg += (mAdT[1] - gg) * tip;
              bb += (mAdT[2] - bb) * tip;
            }
            const tex = 0.78 + 0.4 * f;
            ar = r * tex;
            ag = gg * tex;
            ab = bb * tex;
            // 種（左右に1つずつ）：翼が付け根側に重なる
            if (v < 0.72 && au > 0.06) {
              const sd = seeds ? seeds[sid] : 0;
              const q = u > 0 ? 1 : 0;
              const cu = q ? 0.42 : -0.42;
              const du = (u - cu) / 0.34;
              const dvv = (v - 0.38) / 0.32;
              const e = du * du + dvv * dvv;
              if (e < 1) {
                const has = (sd >> q) & 1;
                const k = e < 0.75 ? 1 : 1 - ss(0.75, 1, e);
                if (has) {
                  const st = 0.85 + 0.3 * samp(fib, (u - cu) * 50 + q * 31, v * 3);
                  ar += (mWing[0] * st - ar) * k * 0.7;
                  ag += (mWing[1] * st - ag) * k * 0.7;
                  ab += (mWing[2] * st - ab) * k * 0.7;
                  const be = ((u - cu) * (u - cu)) / 0.03 + ((v - 0.12) * (v - 0.12)) / 0.005;
                  if (be < 1) {
                    const body = 0.7 * (1 - ss(0.5, 1, be));
                    ar += (mSeed[0] - ar) * body;
                    ag += (mSeed[1] - ag) * body;
                    ab += (mSeed[2] - ab) * body;
                  }
                } else {
                  ar += (mScar[0] - ar) * k * 0.45;
                  ag += (mScar[1] - ag) * k * 0.45;
                  ab += (mScar[2] - ab) * k * 0.45;
                }
              }
            }
            ar *= sT1[sid];
            ag *= sT1[sid];
            ab *= sT2[sid];
            const av = ss(0.15, 1.0, v);
            ao *= 0.08 + 0.92 * av * av;
            ao *= 0.35 + 0.65 * ss(0.0, 0.8, op);
            gloss = 14;
            specK = 0.06;
          } else {
            // 縁
            const f = samp(fib, v * 40 + sid * 4.1, u * 3 + sid);
            const tex = 0.75 + 0.5 * f;
            ar = mEdge[0] * tex;
            ag = mEdge[1] * tex;
            ab = mEdge[2] * tex;
            ao *= 0.2 + 0.8 * ss(0.1, 0.9, v);
            ao *= 0.35 + 0.65 * ss(0.0, 0.5, op);
            gloss = 8;
            specK = 0.04;
            if (wet > 0) ao *= 1 - 0.35 * wet;
          }
          // からから：白っぽく色があせる
          if (parch > 0) {
            const lm = 0.3 * ar + 0.55 * ag + 0.15 * ab;
            const pk = 0.45 * parch;
            ar += (lm * 1.32 - ar) * pk;
            ag += (lm * 1.22 - ag) * pk;
            ab += (lm * 1.05 - ab) * pk;
          }
          // 色水がしみた鱗片：木の濃淡はそのままに色をのせる
          if (hasDye) {
            const dd = surf === 1 ? dI : dO;
            const o4d = sid * 4;
            const k = surf === 2 ? dd[o4d + 3] * 0.75 : dd[o4d + 3];
            if (k > 0.003) {
              const lm = 0.3 * ar + 0.55 * ag + 0.15 * ab;
              const br = lm * 4.2 + 0.015;
              ar += (dd[o4d] * br - ar) * k;
              ag += (dd[o4d + 1] * br - ag) * k;
              ab += (dd[o4d + 2] * br - ab) * k;
            }
          }
          // 霜：上を向いた面から白くなる
          if (frost > 0) {
            const up = NY > 0 ? NY : 0;
            const fk = frost * (0.12 + 0.88 * up * up) * (surf === 1 ? 0.35 : 1) * (0.55 + 0.45 * patch);
            ar += (0.62 - ar) * fk;
            ag += (0.7 - ag) * fk;
            ab += (0.82 - ab) * fk;
            if (fk > 0.15) {
              gloss = 50;
              specK = specK > 0.35 * fk ? specK : 0.35 * fk;
            }
          }
          // 芯に近いほど奥まって暗い
          const rxy = Math.sqrt(PX * PX + PZ * PZ);
          ao *= 0.3 + 0.7 * ss(0.04, 0.24 + 0.1 * op, rxy);
        } else {
          ar = mCore[0];
          ag = mCore[1];
          ab = mCore[2];
          ao = 0.18;
        }
        const ndl = NX * Lx + NY * Ly + NZ * Lz;
        // 湿り：暗く・鮮やかに・つややか（溝ほど乾きにくい）
        let wl = 0;
        if (wet > 0) {
          const expo = ndl * sun;
          // 日の当たる面から先に乾く
          wl = wet * 1.35 - 0.42 * (expo > 0 ? expo : 0) - 0.12 * (1 - ao);
          wl = wl < 0 ? 0 : wl > 1 ? 1 : wl;
          if (wl > 0) {
            const lum = 0.3 * ar + 0.55 * ag + 0.15 * ab;
            const dk = 1 - 0.68 * wl;
            const sat = 1 + 0.18 * wl;
            ar = (lum + (ar - lum) * sat) * dk;
            ag = (lum + (ag - lum) * sat) * dk;
            ab = (lum + (ab - lum) * sat) * dk;
            // 水の膜は薄いので、ハイライトは小さく鋭く（半乾きでは弱く：金属のように見えないように）
            gloss = gloss + (150 - gloss) * wl;
            // 水の膜はまだら：ハイライトが面全体に広がらず、ところどころで光る
            const pk = patch <= 0.42 ? 0.15 : patch >= 0.68 ? 1 : 0.15 + 0.85 * ((patch - 0.42) / 0.26);
            specK = specK + ((surf === 2 ? 0.4 : 0.85 * pk) - specK) * wl * wl;
          }
        }
        // 影
        let shadow = 1;
        if (useShadow && ndl > -0.1) {
          const qx = PX + NX * smBias, qy = PY - ccy + NY * smBias, qz = PZ + NZ * smBias;
          const sa = (qx * lxx + qy * lxy + qz * lxz + R0) * smK - 0.5;
          const sb = (R0 - (qx * lyx + qy * lyy + qz * lyz)) * smK - 0.5;
          const sdp = qx * lzx + qy * lzy + qz * lzz - 0.012;
          const ia = sa | 0, ib = sb | 0;
          if (ia >= 0 && ib >= 0 && ia < SMs - 1 && ib < SMs - 1) {
            const fa = sa - ia, fb = sb - ib;
            const o = ib * SMs + ia;
            const s00 = sm[o] < sdp ? 0 : 1, s10 = sm[o + 1] < sdp ? 0 : 1;
            const s01 = sm[o + SMs] < sdp ? 0 : 1, s11 = sm[o + SMs + 1] < sdp ? 0 : 1;
            shadow = (s00 + (s10 - s00) * fa) * (1 - fb) + (s01 + (s11 - s01) * fa) * fb;
          }
        }
        // 光
        const dif = ndl > -0.1 ? (ndl + 0.1) / 1.1 : 0;
        const sunK = dif * shadow;
        const skyK = (0.62 + 0.38 * NY) * ao;
        const bncK = (0.5 - 0.5 * NY) * ao * 0.9;
        let cr = ar * (sunR * sunK + kcR * skyK + bcR * bncK);
        let cg = ag * (sunG * sunK + kcG * skyK + bcG * bncK);
        let cb = ab * (sunB * sunK + kcB * skyK + bcB * bncK);
        // 鏡面（太陽）と、ぬれた面への空の映り込み
        if (sun > 0 && sunK > 0 || wl > 0.02) {
          let VX = cpx - PX, VY = cpy - PY, VZ = cpz - PZ;
          const vl = 1 / Math.sqrt(VX * VX + VY * VY + VZ * VZ);
          VX *= vl;
          VY *= vl;
          VZ *= vl;
          if (sun > 0 && sunK > 0) {
            const hx = Lx + VX, hy = Ly + VY, hz = Lz + VZ;
            const nh = (NX * hx + NY * hy + NZ * hz) / Math.sqrt(hx * hx + hy * hy + hz * hz);
            if (nh > 0.6) {
              const sp = Math.pow(nh, gloss) * specK * sunK;
              cr += sp * sunR;
              cg += sp * sunG;
              cb += sp * sunB;
            }
          }
          if (wl > 0.02) {
            const ndv = NX * VX + NY * VY + NZ * VZ;
            const ry2 = 2 * ndv * NY - VY; // 反射ベクトルの上向き成分
            const fr = 1 - (ndv > 0 ? ndv : 0);
            const fr2 = fr * fr;
            const fres = 0.04 + 0.96 * fr2 * fr2 * fr;
            // 空が映るのは上を向いた反射だけ：鱗片の上のふくらみに、やわらかな光の帯ができる
            // （横向きの反射は奥の木々を映すので暗い。全体を灰色でうすめない）
            const rk = ry2 <= 0.25 ? 0 : ry2 >= 0.85 ? 1 : ((ry2 - 0.25) / 0.6) * ((ry2 - 0.25) / 0.6) * (3 - 2 * ((ry2 - 0.25) / 0.6));
            const env = rk * (0.04 + 0.6 * fres) * wl * (0.3 + 0.7 * ao) * (surf === 2 ? 0.4 : 1);
            cr += env * kcR;
            cg += env * kcG;
            cb += env * kcB;
          }
        }
        cr *= exposure;
        cg *= exposure;
        cb *= exposure;
        out[o4] = lut[cr >= 4 ? 4095 : (cr * LUTK) | 0];
        out[o4 + 1] = lut[cg >= 4 ? 4095 : (cg * LUTK) | 0];
        out[o4 + 2] = lut[cb >= 4 ? 4095 : (cb * LUTK) | 0];
        out[o4 + 3] = 255;
      }
    }
    // 輪郭のなめらかさ（外周の画素を少し透かす）
    for (let yy = Math.max(1, by0); yy <= Math.min(H - 2, by1); yy++) {
      let idx = yy * W + Math.max(1, bx0);
      for (let xx = Math.max(1, bx0); xx <= Math.min(W - 2, bx1); xx++, idx++) {
        if (TID[idx] < 0) continue;
        const c = (TID[idx - 1] >= 0) + (TID[idx + 1] >= 0) + (TID[idx - W] >= 0) + (TID[idx + W] >= 0);
        if (c < 4) out[idx * 4 + 3] = 120 + c * 30;
      }
    }
  };

  function ss(e0, e1, x) {
    let t = (x - e0) / (e1 - e0);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return t * t * (3 - 2 * t);
  }
  // 128x128 タイルの双線形サンプル（座標は大きな正の値を足して扱う）
  function samp(tex, x, y) {
    x += 8192;
    y += 8192;
    const ix = x | 0, iy = y | 0;
    const tx = x - ix, ty = y - iy;
    const x0 = ix & 127, y0 = (iy & 127) << 7;
    const x1 = (ix + 1) & 127, y1 = ((iy + 1) & 127) << 7;
    const a = tex[y0 + x0], b = tex[y0 + x1], c = tex[y1 + x0], d = tex[y1 + x1];
    return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
  }

  function now() {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  F.Renderer = Renderer;
})(typeof self !== 'undefined' ? self : this);
