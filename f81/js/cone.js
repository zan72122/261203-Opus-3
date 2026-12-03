/* f81 — 松ぼっくりの立体モデル（鱗片のらせん配置と、湿り・乾きによる開き具合） */
(function (root) {
  'use strict';
  const F = root.F81 || (root.F81 = {});
  const U = F.U;
  const GOLD = Math.PI * (3 - Math.sqrt(5)); // 137.5°
  const DEG = Math.PI / 180;

  // 鱗片の網目（v: 付け根0→先端1、u: 幅方向 -1..1）
  const VS = [0, 0.24, 0.42, 0.57, 0.72, 0.82, 0.91, 1.0];
  const US = [-1, -0.55, 0, 0.55, 1];
  const NVS = VS.length, NUS = US.length;
  const V_K = 0.72; // りゅう起（へそ）の横すじの位置
  const V_LO = 0.43; // ひし形の下端
  const PER = NVS * NUS * 2 + NVS * 4 + NUS * 2; // 1枚あたりの頂点数
  const RA = 12, RY = 10; // 軸（芯）の分割

  function halfWidth(v) {
    // 付け根は細く、りゅう起で最大、先は丸みのある三角
    if (v <= V_K) return 0.4 + 0.6 * U.smooth(0, V_K, v);
    const t = (v - V_K) / (1 - V_K);
    return Math.max(0.1, (1 - t) * (1 + 0.18 * t));
  }

  // ひし形のりゅう起（アポフィシス）の高さ（0..~1.6）。xu は りゅう起半幅で正規化した横位置
  function apoH(xu, v) {
    const dv = v - V_K;
    const bv = dv > 0 ? 1.03 - V_K : V_K - V_LO;
    const ax = xu < 0 ? -xu : xu;
    const adv = dv < 0 ? -dv : dv;
    const D = 1 - ax - adv / bv;
    if (D <= 0) return 0;
    let h = D * (2 - D);
    const kv = 1 - adv / 0.045;
    if (kv > 0) h += 0.32 * kv * (1 - ax);
    const q = 1 - ((xu * xu) / 0.018 + (dv * dv) / 0.0022);
    if (q > 0) h += 0.2 * q * q;
    return h;
  }
  // 勾配（解析）。out[0]=∂h/∂xu, out[1]=∂h/∂v
  function apoGrad(xu, v, out) {
    const dv = v - V_K;
    const bv = dv > 0 ? 1.03 - V_K : V_K - V_LO;
    const sx = xu < 0 ? -1 : 1, sv = dv < 0 ? -1 : 1;
    const ax = xu * sx, adv = dv * sv;
    const D = 1 - ax - adv / bv;
    out[0] = 0;
    out[1] = 0;
    if (D <= 0) return 0;
    const dh = 2 * (1 - D);
    out[0] = -sx * dh;
    out[1] = (-sv / bv) * dh;
    let h = D * (2 - D);
    const kv = 1 - adv / 0.045;
    if (kv > 0) {
      h += 0.32 * kv * (1 - ax);
      out[0] += -0.32 * kv * sx;
      out[1] += (-0.32 * (1 - ax) * sv) / 0.045;
    }
    const q = 1 - ((xu * xu) / 0.018 + (dv * dv) / 0.0022);
    if (q > 0) {
      h += 0.2 * q * q;
      out[0] += 0.4 * q * ((-2 * xu) / 0.018);
      out[1] += 0.4 * q * ((-2 * dv) / 0.0022);
    }
    return h;
  }

  function Cone(seed) {
    const rnd = U.rng(seed || 11);
    const Rm = (this.Rmax = 0.245);
    const a = 0.55, b = 0.85;
    const ym = a / (a + b);
    const pm = Math.pow(ym, a) * Math.pow(1 - ym, b);
    const env = (y) => (y <= 0 || y >= 1 ? 0 : (Rm * Math.pow(y, a) * Math.pow(1 - y, b)) / pm);
    this.env = env;
    const envSlope = (y) => (env(Math.min(0.999, y + 0.003)) - env(Math.max(0.001, y - 0.003))) / 0.006;
    const rach = (y) => 0.062 * (1 - 0.72 * U.clamp(y, 0, 1)) + 0.012;
    this.rach = rach;

    // 先端（りゅう起）の高さを、らせん格子の間隔に合わせて並べる
    const tips = [];
    const k = 0.0098 * 2 * Math.PI;
    let y = 0.04;
    while (y < 0.962) {
      tips.push(y);
      y += k * (Math.max(env(y), 0.075) + 0.012);
    }
    const N = (this.N = tips.length);
    this.sc = [];
    for (let i = 0; i < N; i++) {
      const yT = tips[i];
      const R = env(yT);
      const s = U.clamp((yT - 0.04) / 0.92, 0, 1);
      const jit = 1 + (rnd() - 0.5) * 0.06;
      const phi = i * GOLD + (rnd() - 0.5) * 3 * DEG;
      const dy = k * (Math.max(R, 0.075) + 0.012);
      const C = 2 * Math.PI * Math.max(R, 0.06);
      const Wm = 0.081 * C * jit;
      const Delta = Math.min(0.85 * (yT - 0.012), 0.27 * (1 - 0.42 * yT));
      const yA = yT - Delta;
      const ra = rach(yA);
      // 閉じたときの形：付け根から外へ、先は外形に沿って立つ
      const thetaEnv = Math.atan(envSlope(yT));
      const tA = 0.04 * (0.5 + 0.5 * Math.min(1, R / 0.2)) * jit;
      const tB = 0.0075 * (0.6 + 0.4 * Math.min(1, R / 0.2));
      const Kr = Math.max(R - tB - tA * 0.9, ra + 0.02);
      // ℓ と付け根角を、りゅう起がちょうど外形に来るよう反復で決める
      let ab = Math.atan2(Kr - ra, Delta);
      let len = Math.hypot(Kr - ra, Delta) / V_K;
      let bendC = 0;
      for (let it = 0; it < 8; it++) {
        bendC = thetaEnv - ab;
        const p = centerAt(ab, bendC, len, V_K);
        const cr = p[0], cy = p[1];
        const wantAng = Math.atan2(Kr - ra, Delta);
        const gotAng = Math.atan2(cr, cy);
        ab += wantAng - gotAng;
        const want = Math.hypot(Kr - ra, Delta), got = Math.hypot(cr, cy);
        len *= want / Math.max(1e-4, got);
      }
      // 開いたときの角度（軸から測る）：根元は下向きに反り、先のほうは斜め上
      let aO = (86 - 50 * Math.pow(s, 1.1)) * DEG + (rnd() - 0.5) * 9 * DEG;
      aO = Math.max(aO, ab + 18 * DEG);
      this.sc.push({
        i, yT, R, s, phi, Wm, len, yA, ra, tA, tB,
        abC: ab, bendC, abO: aO, bendO: 18 * DEG + (rnd() - 0.5) * 8 * DEG,
        tint: rnd(), tint2: rnd(), cup: 0.05 + rnd() * 0.04,
        cphi: Math.cos(phi), sphi: Math.sin(phi),
      });
    }

    // バッファ
    const NVtx = (this.NVtx = N * PER + (RA * RY + 2));
    this.px = new Float32Array(NVtx);
    this.py = new Float32Array(NVtx);
    this.pz = new Float32Array(NVtx);
    this.nx = new Float32Array(NVtx);
    this.ny = new Float32Array(NVtx);
    this.nz = new Float32Array(NVtx);
    this.tx = new Float32Array(NVtx); // v 方向の接線
    this.ty = new Float32Array(NVtx);
    this.tz = new Float32Array(NVtx);
    this.uu = new Float32Array(NVtx);
    this.vv = new Float32Array(NVtx);
    this.buildTopology();
    this.anch = new Float32Array(N * 12); // 鱗片ごとの目印（りゅう起の中心・法線、種の出口）
    this.lift = 0;
  }

  // 中心線（付け根を原点、r: 外向き、y: 上向き）
  function centerAt(ab, bend, len, vEnd) {
    let r = 0, y = 0;
    const n = 12;
    const dv = vEnd / n;
    for (let s = 0; s < n; s++) {
      const v = (s + 0.5) * dv;
      const al = ab + bend * U.smooth(0.3, 0.95, v);
      r += Math.sin(al) * len * dv;
      y += Math.cos(al) * len * dv;
    }
    return [r, y];
  }

  Cone.prototype.buildTopology = function () {
    const N = this.N;
    const tris = [];
    // 種類: 0=外側(背面) 1=内側(腹面) 2=縁 3=芯 ; hid: 閉じていると見えない部分
    for (let i = 0; i < N; i++) {
      const b = i * PER;
      const ab = b, ad = b + NVS * NUS, e1 = b + NVS * NUS * 2, e2 = e1 + NVS * 2, et = e2 + NVS * 2;
      for (let k = 0; k < NVS - 1; k++) {
        const hidAb = VS[k + 1] <= 0.42 ? 1 : 0;
        for (let j = 0; j < NUS - 1; j++) {
          const a0 = ab + k * NUS + j, a1 = a0 + 1, a2 = a0 + NUS, a3 = a2 + 1;
          tris.push(a0, a2, a3, i, 0, hidAb, a0, a3, a1, i, 0, hidAb);
          const d0 = ad + k * NUS + j, d1 = d0 + 1, d2 = d0 + NUS, d3 = d2 + 1;
          tris.push(d0, d3, d2, i, 1, 1, d0, d1, d3, i, 1, 1);
        }
        const hidE = VS[k + 1] <= 0.57 ? 1 : 0;
        for (const e of [e1, e2]) {
          const q0 = e + k * 2, q1 = q0 + 1, q2 = q0 + 2, q3 = q0 + 3;
          tris.push(q0, q1, q3, i, 2, hidE, q0, q3, q2, i, 2, hidE);
        }
      }
      for (let j = 0; j < NUS - 1; j++) {
        const q0 = et + j * 2, q1 = q0 + 1, q2 = q0 + 2, q3 = q0 + 3;
        tris.push(q0, q1, q3, i, 2, 0, q0, q3, q2, i, 2, 0);
      }
    }
    // 芯
    const rb = N * PER;
    for (let yk = 0; yk < RY - 1; yk++) {
      for (let a = 0; a < RA; a++) {
        const a1 = (a + 1) % RA;
        const p0 = rb + yk * RA + a, p1 = rb + yk * RA + a1, p2 = rb + (yk + 1) * RA + a, p3 = rb + (yk + 1) * RA + a1;
        tris.push(p0, p2, p3, -1, 3, 0, p0, p3, p1, -1, 3, 0);
      }
    }
    const nt = (this.NTri = tris.length / 6);
    this.t0 = new Int32Array(nt);
    this.t1 = new Int32Array(nt);
    this.t2 = new Int32Array(nt);
    this.ts = new Int16Array(nt);
    this.tt = new Uint8Array(nt);
    this.th = new Uint8Array(nt);
    for (let t = 0; t < nt; t++) {
      this.t0[t] = tris[t * 6];
      this.t1[t] = tris[t * 6 + 1];
      this.t2[t] = tris[t * 6 + 2];
      this.ts[t] = tris[t * 6 + 3];
      this.tt[t] = tris[t * 6 + 4];
      this.th[t] = tris[t * 6 + 5];
    }
  };

  // 開き具合 open[i] (0..1) から頂点を作る
  // over: 乾かしすぎで、ふだんより大きく反り返る量（0..1）
  Cone.prototype.build = function (open, yaw, over) {
    const ov = over || 0;
    const N = this.N;
    const px = this.px, py = this.py, pz = this.pz;
    const nx = this.nx, ny = this.ny, nz = this.nz;
    const tx = this.tx, ty = this.ty, tz = this.tz;
    const uu = this.uu, vv = this.vv;
    const cr = new Float32Array(NVS), cy = new Float32Array(NVS), ca = new Float32Array(NVS);
    const tmpA = new Float32Array(NVS * NUS * 3);
    const tmpD = new Float32Array(NVS * NUS * 3);
    const cyaw = Math.cos(yaw || 0), syaw = Math.sin(yaw || 0);
    let minY = 1e9;
    for (let i = 0; i < N; i++) {
      const S = this.sc[i];
      const o = U.easeInOut(U.clamp(open[i], 0, 1));
      const ab = U.lerp(S.abC, S.abO, o) + ov * o * (14 + 8 * S.tint) * DEG;
      const bend = U.lerp(S.bendC, S.bendO, o) + ov * o * 12 * DEG;
      // 中心線（細かく積分してステーションで拾う）
      {
        let r = 0, y = 0, k = 1;
        cr[0] = 0; cy[0] = 0; ca[0] = ab;
        const n = 28;
        for (let s = 0; s < n; s++) {
          const v0 = s / n, v1 = (s + 1) / n, vm = (v0 + v1) / 2;
          const al = ab + bend * U.smooth(0.3, 0.95, vm);
          r += Math.sin(al) * S.len / n;
          y += Math.cos(al) * S.len / n;
          while (k < NVS && VS[k] <= v1 + 1e-6) {
            const f = (VS[k] - v0) * n; // 区間内の位置（ほぼ 1）
            cr[k] = r - Math.sin(al) * S.len / n * (1 - f);
            cy[k] = y - Math.cos(al) * S.len / n * (1 - f);
            ca[k] = ab + bend * U.smooth(0.3, 0.95, VS[k]);
            k++;
          }
        }
      }
      // 向き（ヨーを含む）
      const cph = Math.cos(S.phi) * cyaw - Math.sin(S.phi) * syaw;
      const sph = Math.sin(S.phi) * cyaw + Math.cos(S.phi) * syaw;
      // ρ = (cph, 0, sph), τ = (-sph, 0, cph)
      const base = i * PER;
      const Wm = S.Wm, len = S.len;
      for (let k = 0; k < NVS; k++) {
        const v = VS[k];
        const al = ca[k];
        const sa = Math.sin(al), cal = Math.cos(al);
        // 中心（ワールド）
        const rr = S.ra + cr[k];
        const yy = S.yA + cy[k];
        // 外向き法線（背面側） N = cos(al) ρ - sin(al) Y
        const Nr = cal, Ny = -sa;
        // 接線 T = sin(al) ρ + cos(al) Y
        const W = Wm * halfWidth(v);
        const tB = S.tB * (0.7 + 0.3 * v);
        const tD = S.tB * 0.7 + S.tA * 0.55 * U.smooth(0.5, 0.85, v);
        for (let j = 0; j < NUS; j++) {
          const uq = US[j];
          const x = uq * W;
          const cup = S.cup * uq * uq * W * (0.4 + 0.6 * o);
          const xu = x / (Wm * 0.98);
          const edge = 1 - 0.55 * Math.abs(uq) * Math.abs(uq);
          const hA = tB * edge + S.tA * 0.6 * apoH(xu, v) - cup;
          const hD = -(tD * edge) - cup;
          // ρ 成分, Y 成分, τ 成分
          const ia = (k * NUS + j) * 3;
          tmpA[ia] = rr + Nr * hA;
          tmpA[ia + 1] = yy + Ny * hA;
          tmpA[ia + 2] = x;
          tmpD[ia] = rr + Nr * hD;
          tmpD[ia + 1] = yy + Ny * hD;
          tmpD[ia + 2] = x;
        }
      }
      // ワールドへ（ρ, Y, τ）→ xyz
      const ab0 = base, ad0 = base + NVS * NUS;
      for (let q = 0; q < NVS * NUS; q++) {
        const k = (q / NUS) | 0, j = q - k * NUS;
        const ia = q * 3;
        let r = tmpA[ia], t = tmpA[ia + 2];
        px[ab0 + q] = r * cph - t * sph;
        py[ab0 + q] = tmpA[ia + 1];
        pz[ab0 + q] = r * sph + t * cph;
        r = tmpD[ia];
        t = tmpD[ia + 2];
        px[ad0 + q] = r * cph - t * sph;
        py[ad0 + q] = tmpD[ia + 1];
        pz[ad0 + q] = r * sph + t * cph;
        uu[ab0 + q] = uu[ad0 + q] = US[j];
        vv[ab0 + q] = vv[ad0 + q] = VS[k];
        const al = ca[k];
        const Tx = Math.sin(al) * cph, Ty = Math.cos(al), Tz = Math.sin(al) * sph;
        tx[ab0 + q] = tx[ad0 + q] = Tx;
        ty[ab0 + q] = ty[ad0 + q] = Ty;
        tz[ab0 + q] = tz[ad0 + q] = Tz;
        if (py[ab0 + q] < minY) minY = py[ab0 + q];
        if (py[ad0 + q] < minY) minY = py[ad0 + q];
      }
      // 網目の法線（差分）
      for (let side = 0; side < 2; side++) {
        const g0 = side ? ad0 : ab0;
        for (let k = 0; k < NVS; k++) {
          const al = ca[k];
          const Nwx = Math.cos(al) * cph, Nwy = -Math.sin(al), Nwz = Math.cos(al) * sph;
          for (let j = 0; j < NUS; j++) {
            const jm = j > 0 ? j - 1 : j, jp = j < NUS - 1 ? j + 1 : j;
            const km = k > 0 ? k - 1 : k, kp = k < NVS - 1 ? k + 1 : k;
            const iu0 = g0 + k * NUS + jm, iu1 = g0 + k * NUS + jp;
            const iv0 = g0 + km * NUS + j, iv1 = g0 + kp * NUS + j;
            const ux = px[iu1] - px[iu0], uy = py[iu1] - py[iu0], uz = pz[iu1] - pz[iu0];
            const wx = px[iv1] - px[iv0], wy = py[iv1] - py[iv0], wz = pz[iv1] - pz[iv0];
            let cx = uy * wz - uz * wy, cyy = uz * wx - ux * wz, cz = ux * wy - uy * wx;
            const sgn = (cx * Nwx + cyy * Nwy + cz * Nwz) * (side ? -1 : 1) < 0 ? -1 : 1;
            let l = Math.hypot(cx, cyy, cz);
            if (l < 1e-9) {
              cx = Nwx; cyy = Nwy; cz = Nwz; l = 1;
            }
            const id = g0 + k * NUS + j;
            nx[id] = (sgn * cx) / l;
            ny[id] = (sgn * cyy) / l;
            nz[id] = (sgn * cz) / l;
          }
        }
      }
      // 縁（左右・先端）：背面と腹面の外周をつなぐ
      const e1 = base + NVS * NUS * 2, e2 = e1 + NVS * 2, et = e2 + NVS * 2;
      for (let k = 0; k < NVS; k++) {
        for (let sd = 0; sd < 2; sd++) {
          const j = sd ? NUS - 1 : 0;
          const e = sd ? e2 : e1;
          const sgnU = sd ? 1 : -1;
          // 外向き：τ 方向 ± と、幅の変化ぶん T 方向
          const v = VS[k];
          const dW = (halfWidth(Math.min(1, v + 0.02)) - halfWidth(Math.max(0, v - 0.02))) / 0.04;
          const al = ca[k];
          let ox = -sph * sgnU, oy = 0, oz = cph * sgnU;
          const Tx = Math.sin(al) * cph, Ty = Math.cos(al), Tz = Math.sin(al) * sph;
          const m = (-dW * Wm) / len;
          ox += Tx * m; oy += Ty * m; oz += Tz * m;
          const ol = Math.hypot(ox, oy, oz);
          for (let f = 0; f < 2; f++) {
            const src = (f ? ad0 : ab0) + k * NUS + j;
            const dst = e + k * 2 + f;
            px[dst] = px[src]; py[dst] = py[src]; pz[dst] = pz[src];
            nx[dst] = ox / ol; ny[dst] = oy / ol; nz[dst] = oz / ol;
            tx[dst] = Tx; ty[dst] = Ty; tz[dst] = Tz;
            uu[dst] = sgnU; vv[dst] = v;
          }
        }
      }
      {
        const k = NVS - 1, al = ca[k];
        const Tx = Math.sin(al) * cph, Ty = Math.cos(al), Tz = Math.sin(al) * sph;
        for (let j = 0; j < NUS; j++) {
          const uq = US[j];
          let ox = Tx - sph * uq * 0.9, oy = Ty, oz = Tz + cph * uq * 0.9;
          const ol = Math.hypot(ox, oy, oz);
          for (let f = 0; f < 2; f++) {
            const src = (f ? ad0 : ab0) + k * NUS + j;
            const dst = et + j * 2 + f;
            px[dst] = px[src]; py[dst] = py[src]; pz[dst] = pz[src];
            nx[dst] = ox / ol; ny[dst] = oy / ol; nz[dst] = oz / ol;
            tx[dst] = Tx; ty[dst] = Ty; tz[dst] = Tz;
            uu[dst] = uq; vv[dst] = 1;
          }
        }
      }
      // 目印：りゅう起の中心（外面）と法線、種の出口（腹面の中ほど）
      {
        const kk = 4; // v=0.76 付近
        const ia = ab0 + kk * NUS + 2;
        const id = ad0 + 3 * NUS + 2; // v=0.66 腹面
        const A = this.anch, o12 = i * 12;
        A[o12] = px[ia]; A[o12 + 1] = py[ia]; A[o12 + 2] = pz[ia];
        A[o12 + 3] = nx[ia]; A[o12 + 4] = ny[ia]; A[o12 + 5] = nz[ia];
        A[o12 + 6] = px[id]; A[o12 + 7] = py[id]; A[o12 + 8] = pz[id];
        A[o12 + 9] = nx[id]; A[o12 + 10] = ny[id]; A[o12 + 11] = nz[id];
      }
    }
    // 芯（軸と、鱗片の付け根が詰まった暗い中身）。閉じている所ほど太い
    const rb = N * PER;
    for (let yk = 0; yk < RY; yk++) {
      const t = yk / (RY - 1);
      const y = 0.01 + t * 0.95;
      let ow = 0, oo = 0;
      for (let i = 0; i < N; i++) {
        const d = (this.sc[i].yT - 0.08 - y) / 0.12;
        if (d > -1 && d < 1) {
          const w = 1 - d * d;
          ow += w;
          oo += w * open[i];
        }
      }
      const oy = ow > 0 ? oo / ow : 0;
      const rin = this.env(Math.min(0.98, Math.max(0.02, y))) * 0.8 * (1 - U.smooth(0.0, 0.45, oy));
      const r = Math.max(this.rach(y) * 1.25, rin) * (t < 0.06 ? 0.7 : 1) * (t > 0.94 ? 0.5 : 1);
      for (let a = 0; a < RA; a++) {
        const ang = (a / RA) * Math.PI * 2;
        const id = rb + yk * RA + a;
        const c = Math.cos(ang), s = Math.sin(ang);
        px[id] = r * c; py[id] = y; pz[id] = r * s;
        nx[id] = c; ny[id] = 0; nz[id] = s;
        tx[id] = 0; ty[id] = 1; tz[id] = 0;
        uu[id] = 0; vv[id] = t;
      }
    }
    // 一番低い点が台に触れるよう持ち上げる
    if (-0.03 < minY) minY = -0.03;
    const lift = -minY;
    this.lift = lift;
    for (let q = 0; q < this.NVtx; q++) py[q] += lift;
    const A = this.anch;
    for (let i = 0; i < N; i++) {
      A[i * 12 + 1] += lift;
      A[i * 12 + 7] += lift;
    }
    return this.NVtx;
  };

  F.Cone = Cone;
  F.ConeConst = { VS, US, NVS, NUS, V_K, V_LO, PER, halfWidth, apoH, apoGrad };
})(typeof self !== 'undefined' ? self : this);
