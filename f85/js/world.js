'use strict';
// 世界の形：川の中心線・首（ネック）・近道・木・畑
(function () {
  const U = F85.U;
  const W = {};
  F85.W = W;

  W.W0 = 46;      // ふだんの川幅
  W.WFLOOD = 30;  // 増水で増える幅

  const LOOP = [
    [762, 390], [748, 455], [688, 525], [615, 600], [588, 700], [628, 800], [720, 862],
    [832, 878], [944, 832], [1012, 730], [1012, 610], [962, 510], [900, 455], [866, 405],
  ];
  const CTRL = [
    [-700, 300], [-420, 250], [-160, 300], [40, 420], [150, 560], [270, 625], [390, 565],
    [470, 445], [560, 365], [650, 336],
    [725, 345], // 首・左
    ...LOOP,
    [886, 350], // 首・右
    [950, 330], [1035, 330], [1140, 362], [1230, 440], [1290, 560], [1360, 680], [1480, 742],
    [1640, 702], [1760, 602], [1900, 540], [2150, 520], [2400, 560],
  ];
  const NL = [725, 345], NR = [886, 350];
  const FAR = [
    [-3600, 700], [-2800, 420], [-2000, 560], [-1300, 260], [-900, 320], [-700, 300],
    null,
    [2400, 520], [2800, 430], [3400, 650], [4200, 420], [5000, 600],
  ];

  // 最終カメラ（低い視点）：湖の南側から北を見る
  W.CAM_END = { x: 790, y: 958, h: 24, th: 0.2 };

  function nearestIdx(p, pt) {
    let bi = 0, bd = 1e18;
    for (let i = 0; i < p.n; i++) {
      const d = (p.x[i] - pt[0]) ** 2 + (p.y[i] - pt[1]) ** 2;
      if (d < bd) { bd = d; bi = i; }
    }
    return bi;
  }
  function idxAtS(p, s) {
    let i = 0;
    while (i < p.n - 1 && p.s[i] < s) i++;
    return i;
  }

  W.build = function () {
    const base = U.spline(CTRL, 4);
    {
      const nz = U.makeNoise(23, 256);
      const cx = (NL[0] + NR[0]) / 2, cy = (NL[1] + NR[1]) / 2 + 30;
      for (let i = 0; i < base.n; i++) {
        const wgt = U.smooth(140, 320, Math.hypot(base.x[i] - cx, base.y[i] - cy));
        const o = ((nz(base.s[i] / 170, 0.5) * 2 - 1) * 16 + (nz(base.s[i] / 60, 9.5) * 2 - 1) * 4) * wgt;
        base.x[i] += base.nx[i] * o; base.y[i] += base.ny[i] * o;
      }
      U.frames(base);
    }
    W.base = base;
    W.iNL = nearestIdx(base, NL);
    W.iNR = nearestIdx(base, NR);
    W.iU = idxAtS(base, base.s[W.iNL] - 40);
    W.iD = idxAtS(base, base.s[W.iNR] + 40);
    W.LC = [800, 640]; // 輪のまんなか
    {
      const nk = W.SITES.neck;
      nk.iU = W.iU; nk.iD = W.iD;
      for (const k of ['mid', 'corner']) {
        const st = W.SITES[k];
        st.iU = nearestIdx(base, st.p0); st.iD = nearestIdx(base, st.p1);
      }
      W.SEAL = nk.seal; W.SEALR = nk.ramp;
    }
    // 首でいちばん近い左右の点
    let bd = 1e9, iA = 0, iB = 0;
    for (let i = W.iNL; i < W.iNL + 50; i++) {
      for (let j = W.iNR - 50; j <= W.iNR; j++) {
        const d = Math.hypot(base.x[i] - base.x[j], base.y[i] - base.y[j]);
        if (d < bd) { bd = d; iA = i; iB = j; }
      }
    }
    W.iA = iA; W.iB = iB; W.gap = bd;
    const n = base.n;
    W.ex = new Float32Array(n);
    W.ey = new Float32Array(n);
    const ux = (base.x[iB] - base.x[iA]) / bd, uy = (base.y[iB] - base.y[iA]) / bd;
    const del = Math.max(0, 0.5 * (bd - 92));
    for (let i = 0; i < n; i++) {
      const a = Math.exp(-(((base.s[i] - base.s[iA]) / 45) ** 2));
      const b = Math.exp(-(((base.s[i] - base.s[iB]) / 45) ** 2));
      W.ex[i] = (a - b) * ux * del;
      W.ey[i] = (a - b) * uy * del;
    }
    // 川幅のゆらぎ（左右べつべつ）
    const nz = U.makeNoise(5, 256);
    W.kl = new Float32Array(n); W.kr = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const s = base.s[i];
      W.kl[i] = 1 + 0.13 * (nz(s / 95, 3.3) * 2 - 1) + 0.06 * (nz(s / 21, 1.1) * 2 - 1);
      W.kr[i] = 1 + 0.13 * (nz(s / 95, 7.7) * 2 - 1) + 0.06 * (nz(s / 21, 5.5) * 2 - 1);
    }
    W.cur = U.makePath(new Float32Array(base.x), new Float32Array(base.y));
    W.lastE = -1;
    W.update(0);
    W.far = U.spline(FAR.slice(0, 6), 10);
    W.far2 = U.spline(FAR.slice(7), 10);
    W.neck = { x: (base.x[W.iA] + base.x[W.iB]) / 2, y: (base.y[W.iA] + base.y[W.iB]) / 2 - 20 };
    // 最終形の近道（木の配置判定用）
    W.update(1);
    W.finalS = W.S;
    W.update(0);
    // 掘る溝（まんなか・すみ）の道すじ
    W.chutes = {};
    for (const k of ['mid', 'corner']) {
      const st = W.SITES[k];
      W.chutes[k] = cutPath(base, st.iU, st.iD, st);
    }
    buildTrees();
    buildFields();
  };

  // 近道（切れる場所）の候補：首・まんなか・すみ
  // iU〜iD の間が取り残されて湖になる。seal/ramp は湖の両端に砂がたまる長さ
  W.SITES = {
    neck: { L: 0.34, seal: 112, ramp: 80 },
    mid: { p0: [619, 600], p1: [1001, 603], L: 0.12, seal: 60, ramp: 55 },
    corner: { p0: [751, 868], p1: [1009, 621], bow: 0.3, seal: 34, ramp: 36 },
  };
  W.site = 'neck';
  W.lakeK = 1; // 湖の幅（浅いと細くなる）

  function cutPath(c, iU, iD, site) {
    const P0 = [c.x[iU], c.y[iU]], P3 = [c.x[iD], c.y[iD]];
    const dist = Math.hypot(P3[0] - P0[0], P3[1] - P0[1]);
    let P1, P2;
    if (site.bow !== undefined) {
      const mx = (P0[0] + P3[0]) / 2, my = (P0[1] + P3[1]) / 2;
      const M = [mx + (W.LC[0] - mx) * site.bow, my + (W.LC[1] - my) * site.bow];
      P1 = [P0[0] + (M[0] - P0[0]) * 0.66, P0[1] + (M[1] - P0[1]) * 0.66];
      P2 = [P3[0] + (M[0] - P3[0]) * 0.66, P3[1] + (M[1] - P3[1]) * 0.66];
    } else {
      const L = site.L * dist;
      P1 = [P0[0] + c.tx[iU] * L, P0[1] + c.ty[iU] * L];
      P2 = [P3[0] - c.tx[iD] * L, P3[1] - c.ty[iD] * L];
    }
    const pts = [];
    for (let j = 0; j <= 40; j++) {
      const t = j / 40, m = 1 - t;
      pts.push([
        m * m * m * P0[0] + 3 * m * m * t * P1[0] + 3 * m * t * t * P2[0] + t * t * t * P3[0],
        m * m * m * P0[1] + 3 * m * m * t * P1[1] + 3 * m * t * t * P2[1] + t * t * t * P3[1],
      ]);
    }
    return U.spline(pts, 4);
  }

  W.setSite = function (name) {
    const s = W.SITES[name];
    W.site = name;
    W.iU = s.iU; W.iD = s.iD; W.SEAL = s.seal; W.SEALR = s.ramp;
    const E = W.lastE < 0 ? 0 : W.lastE;
    W.lastE = -1;
    W.update(E);
  };

  // 浸食量 E に応じて中心線を更新
  W.update = function (E) {
    if (Math.abs(E - W.lastE) < 0.0015) return false;
    W.lastE = E;
    const b = W.base, c = W.cur;
    for (let i = 0; i < b.n; i++) {
      c.x[i] = b.x[i] + W.ex[i] * E;
      c.y[i] = b.y[i] + W.ey[i] * E;
    }
    U.frames(c);
    // 首を横切る近道（細い水すじ用にいつも作る）
    const nk = W.SITES.neck;
    W.SN = cutPath(c, nk.iU, nk.iD, nk);
    W.S = W.site === 'neck' ? W.SN : cutPath(c, W.iU, W.iD, W.SITES[W.site]);
    W.postRoute = null;
    return true;
  };

  // 近道ができた後の本流ルート（粒子用）
  W.getPostRoute = function () {
    if (W.postRoute) return W.postRoute;
    const c = W.cur, S = W.S;
    const xs = [], ys = [];
    for (let i = 0; i <= W.iU; i++) { xs.push(c.x[i]); ys.push(c.y[i]); }
    for (let i = 1; i < S.n; i++) { xs.push(S.x[i]); ys.push(S.y[i]); }
    for (let i = W.iD + 1; i < c.n; i++) { xs.push(c.x[i]); ys.push(c.y[i]); }
    W.postRoute = U.makePath(new Float32Array(xs), new Float32Array(ys));
    return W.postRoute;
  };

  // 点から川（本流の中心線）までの距離
  W.distTo = function (p, x, y, stride) {
    let bd = 1e18;
    const st = stride || 2;
    for (let i = 0; i < p.n; i += st) {
      const d = (p.x[i] - x) ** 2 + (p.y[i] - y) ** 2;
      if (d < bd) bd = d;
    }
    return Math.sqrt(bd);
  };
  W.riverDist = function (x, y) {
    return Math.min(W.distTo(W.base, x, y, 2), W.distTo(W.finalS, x, y, 1));
  };

  // 湖（取り残された輪）のテーパー：両端から sealLen だけ水が引く
  W.SEAL = 112; W.SEALR = 80;
  W.taper = function (i, c) {
    const p = W.cur;
    const d = Math.min(p.s[i] - p.s[W.iU], p.s[W.iD] - p.s[i]);
    if (c <= 0) return 1;
    const a = W.SEAL * c, b = a + W.SEALR * c;
    return U.smooth(a, b, d) * (1 - (1 - W.lakeK) * c);
  };

  function inCamCone(x, y) {
    const C = W.CAM_END;
    if (y > C.y + 40 || y < 895) return false;
    return Math.abs(x - C.x) < (C.y + 40 - y) * 0.62 + 30;
  }

  function buildTrees() {
    const r = U.rng(85);
    const trees = [];
    const ok = (x, y, minRiver) => {
      if (W.riverDist(x, y) < minRiver) return false;
      if (Math.hypot(x - W.neck.x, y - (W.neck.y - 10)) < 105) return false;
      if (inCamCone(x, y)) return false;
      for (const t of trees) if ((t.x - x) ** 2 + (t.y - y) ** 2 < 150) return false;
      return true;
    };
    const add = (x, y, kind) => {
      const t = { x, y, sp: [], kind };
      const v = (r() * 6) | 0;
      if (kind === 'poplar') {
        const rr = 4.6 + r() * 1.5, h = 4 + r() * 2;
        for (let k = 0; k < 6; k++) t.sp.push({ dx: (r() - 0.5) * 1.2, dy: (r() - 0.5) * 1.2, z: h + rr * 0.8 + k * rr * 0.72, r: rr * (1 - k * 0.11), v });
        t.trunk = h + rr;
      } else {
        const rr = 6 + r() * 7, h = 4 + r() * 5;
        t.sp.push({ dx: 0, dy: 0, z: h + rr * 0.85, r: rr * 0.85, v });
        const m = 4 + ((r() * 4) | 0);
        for (let k = 0; k < m; k++) {
          const a = r() * Math.PI * 2, d = rr * (0.45 + r() * 0.4);
          t.sp.push({ dx: Math.cos(a) * d, dy: Math.sin(a) * d, z: h + rr * (0.45 + r() * 0.9), r: rr * (0.45 + r() * 0.25), v: (v + (r() < 0.5 ? 1 : 0)) % 6 });
        }
        t.trunk = h + rr * 0.5;
      }
      t.top = Math.max(...t.sp.map((s) => s.z + s.r));
      trees.push(t);
    };
    // 川沿いの木（河畔林）
    const b = W.base;
    for (let i = 0; i < b.n; i += 5) {
      for (const side of [-1, 1]) {
        if (r() > 0.42) continue;
        const off = W.W0 / 2 + 16 + r() * 50;
        const x = b.x[i] + b.nx[i] * off * side + (r() - 0.5) * 8;
        const y = b.y[i] + b.ny[i] * off * side + (r() - 0.5) * 8;
        if (x < -400 || x > 2200 || y < -400 || y > 1500) continue;
        if (ok(x, y, W.W0 / 2 + 16)) add(x, y, r() < 0.12 ? 'poplar' : 'round');
      }
    }
    // 岸のやぶ（小さな低木）
    for (let i = 0; i < b.n; i += 3) {
      for (const side of [-1, 1]) {
        if (r() > 0.3) continue;
        const off = W.W0 / 2 + 6 + r() * 20;
        const x = b.x[i] + b.nx[i] * off * side, y = b.y[i] + b.ny[i] * off * side;
        if (x < -400 || x > 2200 || y < -400 || y > 1500) continue;
        if (W.riverDist(x, y) < W.W0 / 2 + 4) continue;
        if (Math.hypot(x - W.neck.x, y - (W.neck.y - 10)) < 100 || inCamCone(x, y)) continue;
        let close = false;
        for (const t of trees) if ((t.x - x) ** 2 + (t.y - y) ** 2 < 40) { close = true; break; }
        if (close) continue;
        const rr = 2.8 + r() * 3, v = (r() * 6) | 0;
        const t = { x, y, kind: 'bush', sp: [{ dx: 0, dy: 0, z: rr * 0.7, r: rr, v }, { dx: (r() - 0.5) * rr, dy: (r() - 0.5) * rr, z: rr * 0.5, r: rr * 0.7, v }], trunk: 0 };
        t.top = rr * 1.7;
        trees.push(t);
      }
    }
    // 野原のこだち
    const clusters = [[700, 790], [905, 770], [800, 700], [300, 960], [1180, 900], [520, 430], [1130, 520], [110, 300], [1500, 330], [-100, 1000],
      [1650, 950], [800, 640], [420, 1150], [1250, 1150], [1550, 80], [80, 80], [760, 60]];
    for (const [cx, cy] of clusters) {
      const m = 3 + ((r() * 6) | 0);
      for (let k = 0; k < m; k++) {
        const x = cx + (r() - 0.5) * 120, y = cy + (r() - 0.5) * 90;
        if (ok(x, y, 60)) add(x, y, r() < 0.25 ? 'poplar' : 'round');
      }
    }
    // 掘る溝の上にある木（掘ると倒れて流される）
    for (const t of trees) {
      for (const k of ['mid', 'corner']) {
        if (W.distTo(W.chutes[k], t.x, t.y, 1) < W.W0 / 2 + 14) t.cut = k;
      }
    }
    W.trees = trees;
  }

  // 氾濫原の外は畑のパッチワーク
  function buildFields() {
    const r = U.rng(1203);
    const pal = ['#6c8448', '#7f9356', '#b0a26e', '#857458', '#58703f', '#a49a70', '#64793f', '#8f9f62', '#968660'];
    const ang = 0.13, ca = Math.cos(ang), sa = Math.sin(ang);
    const fields = [];
    let v = -5600;
    while (v < 2600) {
      const hh = 170 + r() * 120;
      let u = -3600;
      while (u < 5600) {
        const ww = 160 + r() * 200;
        const corners = [[u + 5, v + 5], [u + ww - 5, v + 5], [u + ww - 5, v + hh - 5], [u + 5, v + hh - 5]]
          .map(([a, b2]) => [a * ca - b2 * sa, a * sa + b2 * ca]);
        const cx = (corners[0][0] + corners[2][0]) / 2, cy = (corners[0][1] + corners[2][1]) / 2;
        fields.push({ pts: corners, cx, cy, col: pal[(r() * pal.length) | 0], st: r() < 0.5 ? ang : ang + Math.PI / 2, sp: 5 + r() * 5, sh: r() });
        u += ww;
      }
      v += hh;
    }
    W.fields = fields;
    // 昔の川のあと（うっすら）
    W.scars = [
      U.spline([[-60, 1000], [120, 1080], [330, 1050], [420, 940], [390, 830]], 8),
      U.spline([[1380, 980], [1500, 1060], [1660, 1030], [1700, 900]], 8),
      U.spline([[400, 80], [520, 40], [660, 90], [700, 170]], 8),
    ];
  }
})();
