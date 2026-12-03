// f74 磁性流体 — 液面シミュレーション
// 液面の高さ = 磁石の下の盛り上がり(M) + 突起(S) + さざ波(W) + 縁のメニスカス
//            + 壁に張り付いた液(wall) + 鉄の玉・ちぎれた塊のこぶ(X) + 揺れ(slosh) − 体積補正
// 突起はローゼンスヴァイク不安定（磁場が臨界を超えると六角形に並ぶ尖った山）を
// 「互いに押し合う粒」として扱い、毎フレーム高さ場に円錐を刻む。
// 磁場の源は複数（棒磁石を何本でも・回転も可）＋液に沈めた鉄の玉（磁石の磁場で磁化して磁場を集める）。
(function () {
  'use strict';
  const F74 = (window.F74 = window.F74 || {});

  const MAXS = 560;
  const NB = 72; // 壁のまわりの区画数
  const RB = 0.05; // 鉄の玉の半径（磁場の広がり）
  const RD = 0.075; // 玉を包む液のこぶの半径
  const B_WALL = 1.75; // これより強い磁場が壁にかかると液が壁を這い上がる

  function sat(x) {
    return x < 0 ? 0 : x > 1 ? 1 : x;
  }

  function Sim(N) {
    this.N = N;
    this.EXT = 1.04;
    this.CELL = (2 * this.EXT) / (N - 1);
    this.INV = 1 / this.CELL;
    const NN = N * N;
    this.H = new Float32Array(NN);
    this.GX = new Float32Array(NN);
    this.GY = new Float32Array(NN);
    this.SGX = new Float32Array(NN); // 突起の傾き（解析的に計算）
    this.SGY = new Float32Array(NN);
    this.P = new Float32Array(NN); // なめらかな部分（盛り上がり+波+メニスカス+こぶ）
    // レンダラ用にまとめた配列 [高さ, 傾きx, 傾きy, 描画の細かさ] × 格子点
    this.HG = new Float32Array(NN * 4);
    this.M = new Float32Array(NN);
    this.W = new Float32Array(NN);
    this.WV = new Float32Array(NN);
    this.S = new Float32Array(NN);
    this.X = new Float32Array(NN); // 玉・ちぎれた塊のこぶ
    this.inside = new Uint8Array(NN);
    this.men = new Float32Array(NN);
    this.wfade = new Float32Array(NN); // 壁ぎわでは波を弱める
    this.edgeZ = new Uint8Array(NN); // 縁の近く（描画を間引かない）
    this.wShape = new Float32Array(NN); // 壁に張り付いた液の形（壁ぎわほど高い）
    this.wBin = new Float32Array(NN); // その点の壁の区画（小数）
    this.rr = new Float32Array(NN);
    this.xs = new Float32Array(N);
    for (let i = 0; i < N; i++) this.xs[i] = -this.EXT + i * this.CELL;
    let cnt = 0;
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const x = this.xs[i],
          y = this.xs[j];
        const r = Math.sqrt(x * x + y * y);
        const k = j * N + i;
        this.rr[k] = r;
        // 内側判定は少し外まで（双線形補間の縁で欠けないように）
        this.inside[k] = r < 1.0 && i > 1 && j > 1 && i < N - 2 && j < N - 2 ? 1 : 0;
        if (this.inside[k]) cnt++;
        // ガラスの縁で液がわずかに這い上がる（メニスカス）
        this.men[k] = r < 1 ? 0.014 * Math.exp(-(1 - r) / 0.04) : 0.014;
        this.wfade[k] = r < 1 ? 1 - Math.exp(-(1 - r) / 0.035) : 0;
        this.edgeZ[k] = r > 0.84 ? 1 : 0;
        const t = sat((r - 0.72) / 0.25);
        this.wShape[k] = t * t * (3 - 2 * t);
        let a = Math.atan2(y, x);
        if (a < 0) a += Math.PI * 2;
        this.wBin[k] = (a / (Math.PI * 2)) * NB;
      }
    }
    this.insideCount = cnt;

    // 突起（粒）の配列
    this.ns = 0;
    this.px = new Float32Array(MAXS);
    this.py = new Float32Array(MAXS);
    this.vx = new Float32Array(MAXS);
    this.vy = new Float32Array(MAXS);
    this.a = new Float32Array(MAXS);
    this.ph = new Float32Array(MAXS);
    this.om = new Float32Array(MAXS);
    this.er = new Uint8Array(MAXS);
    this.tx = new Float32Array(MAXS);
    this.ty = new Float32Array(MAXS);
    this.tvx = new Float32Array(MAXS);
    this.tvy = new Float32Array(MAXS);
    this.bb = new Float32Array(MAXS);
    this.sp = new Float32Array(MAXS);
    this.hs = new Float32Array(MAXS);
    this.av = new Float32Array(MAXS);
    this.hm = new Float32Array(MAXS); // 高さのばらつき（急に近づけると不ぞろいになる）
    this.tr = new Int16Array(MAXS); // ちぎれた塊に属する（塊の番号+1）
    this.dom = new Int8Array(MAXS); // いちばん効いている磁場の源（0..=磁石, -1-k=玉k）
    this.fvx = new Float32Array(MAXS); // 源の動きにつられる速度
    this.fvy = new Float32Array(MAXS);

    // 突起の断面形状 f(u)  u=r/半径。先端が尖り、裾はなめらかに谷へつながる。
    this.PROF_N = 1024;
    this.prof = new Float32Array(this.PROF_N + 2);
    this.dprof = new Float32Array(this.PROF_N + 2); // f'(u)/u
    for (let i = 0; i <= this.PROF_N + 1; i++) {
      const u2 = Math.min(1, i / this.PROF_N);
      const u = Math.sqrt(u2);
      this.prof[i] = Math.pow(1 - u, 1.75) * (1 + 0.75 * u);
      const d = Math.pow(1 - u, 0.75) * (-1 - 2.0625 * u);
      this.dprof[i] = d / Math.max(u, 0.03);
    }

    // パラメータ
    this.SP0 = 0.088; // 突起の間隔（皿の半径=1）
    this.HS = 0.15; // 突起の最大高さ
    this.L = 0.16; // 棒磁石の長さ方向に並べた双極子の間隔
    this.DDLOW = 0.42 + 0.065; // 基準：磁石がこの高さのときの双極子までの距離
    this.BK = 1;
    this.BTOP = 3.4; // 基準の高さのときの中心の磁場
    this.BK = this.BTOP / this.field(0, 0, this.DDLOW);
    this.BC = 1.0; // 臨界磁場
    this.BOFF = 0.86; // 一度立った突起が消える磁場（ヒステリシス）
    this.BSH = 0.45; // ざわざわが始まる磁場
    this.vol = 0;
    this.t = 0;
    this.rng = 12345;
    this.bCenter = 0;
    this.agitation = 0; // ざわざわ量（音や演出用）
    this.erupted = 0; // 立っている突起の数
    this.events = 0; // 立ち上がりイベント数（音用）
    this.collapses = 0; // 崩れたイベント数（音用）

    // 磁場の源（step のたびに app から渡される磁石）
    this.src = [];
    for (let k = 0; k < 3; k++)
      this.src.push({ on: false, x: 0, y: 0, ca: 1, sa: 0, dd: 1, dd2: 1, dd4: 4, k: 0, str: 0, vx: 0, vy: 0, om: 0, reach: 0, b0: 0, nEr: 0, sp2: 0, mi: 0 });
    this.nsrc = 0;
    // 鉄の玉
    this.balls = [];
    // ちぎれた塊
    this.pieces = [];
    this.tearCool = 0;
    this.tears = 0;
    // 壁に張り付いた液
    this.NB = NB;
    this.wall = new Float32Array(NB);
    this.wallVis = new Float32Array(NB);
    this.wallTmp = new Float32Array(NB);
    this.wallHot = 0; // 壁にかかっている一番強い磁場
    this.wallFrac = 0; // 張り付いた量の合計（0..1）
    this.wallGrow = 0; // いま這い上がっている勢い
    // 磁石に吸い取られた液（失った量 0..1）
    this.loss = 0;
    this.avail = 1; // 形づくりに使える液の量
    this.abrupt = 0; // 磁石が急に近づいた度合い（app が設定）
    // 揺れ（ガラスをたたいたとき）
    this.slA = 0;
    this.slPh = 0;
    this.slDx = 1;
    this.slDy = 0;
    this.availB = 1;
  }

  Sim.prototype.rand = function () {
    // xorshift
    let x = this.rng | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rng = x;
    return ((x >>> 0) % 1000003) / 1000003;
  };

  // 棒磁石（縦向きに磁化、長さ方向 = 磁石のローカル x）が液面の点に作る磁場の強さ（臨界=1 で正規化）
  // 長さ方向に3つの双極子を並べて近似する。dx,dy は磁石の真下からのずれ（磁石のローカル座標）。
  Sim.prototype.field = function (dx, dy, dd) {
    const L = this.L,
      d2 = dd * dd,
      d4 = 4 * d2,
      dy2 = dy * dy;
    let r = dx * dx + dy2;
    let r2 = d2 + r;
    let s = Math.sqrt(d4 + r) / (r2 * r2);
    let e = dx - L;
    r = e * e + dy2;
    r2 = d2 + r;
    s += Math.sqrt(d4 + r) / (r2 * r2);
    e = dx + L;
    r = e * e + dy2;
    r2 = d2 + r;
    s += Math.sqrt(d4 + r) / (r2 * r2);
    return (this.BK * s) / 3;
  };

  // 源 s が世界座標 (x,y) に作る磁場
  Sim.prototype.fieldSrc = function (S, x, y) {
    const ex = x - S.x,
      ey = y - S.y;
    const dx = ex * S.ca + ey * S.sa,
      dy = -ex * S.sa + ey * S.ca;
    return this.field(dx, dy, S.dd) * S.str;
  };
  // 磁石だけの磁場の合計
  Sim.prototype.fieldMags = function (x, y) {
    let b = 0;
    for (let s = 0; s < this.nsrc; s++) b += this.fieldSrc(this.src[s], x, y);
    return b;
  };
  // 磁石＋鉄の玉の磁場（形づくりに使える液の量も反映）
  Sim.prototype.fieldAt = function (x, y) {
    let b = this.fieldMags(x, y);
    const balls = this.balls;
    for (let k = 0; k < balls.length; k++) {
      const B = balls[k];
      const ex = x - B.x,
        ey = y - B.y;
      const r2 = ex * ex + ey * ey;
      const t = (RB * RB) / (r2 + RB * RB);
      b += B.bm * t * Math.sqrt(t);
    }
    return b * this.availB;
  };

  // 小さなガウス状のしずくを波の場に加える
  Sim.prototype.drop = function (x, y, amp, sigma) {
    const N = this.N,
      INV = this.INV,
      EXT = this.EXT;
    const rad = Math.ceil((sigma * 2.5) / this.CELL);
    const ci = Math.round((x + EXT) * INV),
      cj = Math.round((y + EXT) * INV);
    const is2 = 1 / (2 * sigma * sigma);
    for (let j = cj - rad; j <= cj + rad; j++) {
      if (j < 1 || j >= N - 1) continue;
      const dy = this.xs[j] - y;
      for (let i = ci - rad; i <= ci + rad; i++) {
        if (i < 1 || i >= N - 1) continue;
        const k = j * N + i;
        if (!this.inside[k]) continue;
        const dx = this.xs[i] - x;
        this.W[k] += amp * Math.exp(-(dx * dx + dy * dy) * is2);
      }
    }
  };

  // 液面の高さ（だいたい）
  Sim.prototype.heightAt = function (x, y) {
    const N = this.N;
    const i = Math.round((x + this.EXT) * this.INV),
      j = Math.round((y + this.EXT) * this.INV);
    if (i < 0 || j < 0 || i >= N || j >= N) return 0;
    return this.H[j * N + i];
  };

  Sim.prototype.removeSpike = function (i) {
    const n = --this.ns;
    if (i === n) return;
    const A = [this.px, this.py, this.vx, this.vy, this.a, this.ph, this.om, this.er, this.tx, this.ty, this.tvx, this.tvy, this.bb, this.sp, this.hs, this.av, this.hm, this.tr, this.dom, this.fvx, this.fvy];
    for (let k = 0; k < A.length; k++) A[k][i] = A[k][n];
  };

  Sim.prototype.addSpike = function (x, y) {
    if (this.ns >= MAXS) return -1;
    const i = this.ns++;
    this.px[i] = x;
    this.py[i] = y;
    this.vx[i] = 0;
    this.vy[i] = 0;
    this.a[i] = 0;
    this.ph[i] = this.rand() * Math.PI * 2;
    this.om[i] = 5 + this.rand() * 5;
    this.er[i] = 0;
    this.tx[i] = 0;
    this.ty[i] = 0;
    this.tvx[i] = 0;
    this.tvy[i] = 0;
    this.bb[i] = 0;
    this.sp[i] = this.SP0;
    this.hs[i] = 0;
    this.av[i] = 0;
    this.hm[i] = 1;
    this.tr[i] = 0;
    this.dom[i] = 0;
    this.fvx[i] = 0;
    this.fvy[i] = 0;
    return i;
  };

  // ---- 外からの操作 ----
  Sim.prototype.addBall = function (x, y) {
    const B = { x: x, y: y, vx: 0, vy: 0, bm: 0, bext: 0, h: 0, sink: 0, spk: 0, spkV: 0, id: Math.random() };
    this.balls.push(B);
    this.drop(x, y, -0.006, 0.05);
    this.drop(x, y, 0.003, 0.11);
    return B;
  };
  Sim.prototype.removeBall = function (B) {
    const i = this.balls.indexOf(B);
    if (i < 0) return;
    this.balls.splice(i, 1);
    this.drop(B.x, B.y, -0.004, 0.05);
    // 玉にくっついていた突起は崩れる
    for (let s = 0; s < this.ns; s++) if (this.dom[s] === -1 - i) this.av[s] -= 1.5;
  };
  // ガラスをたたく：その場所から波、全体が揺れる、壁に張り付いた液がずり落ちる
  Sim.prototype.knock = function (x, y, strength) {
    const r = Math.hypot(x, y) || 1;
    const ux = x / r,
      uy = y / r;
    this.drop(ux * 0.9, uy * 0.9, -0.004 * strength, 0.05);
    this.slA = Math.min(0.03, this.slA + 0.0065 * strength);
    if (this.slA < 0.012 || Math.abs(Math.sin(this.slPh)) < 0.3) {
      this.slDx = ux;
      this.slDy = uy;
    }
    let a = Math.atan2(uy, ux);
    if (a < 0) a += Math.PI * 2;
    const c = (a / (Math.PI * 2)) * NB;
    let moved = 0;
    for (let k = 0; k < NB; k++) {
      let d = Math.abs(k + 0.5 - c);
      if (d > NB / 2) d = NB - d;
      // たたいた所に近いほどよく落ちる。遠くても少しは落ちる
      const f = 0.12 + 0.5 * Math.exp(-(d * d) / 40);
      const before = this.wall[k];
      this.wall[k] = Math.max(0, before - f * strength);
      moved += before - this.wall[k];
    }
    return moved;
  };
  // ガラスをこする（指でなでる）
  Sim.prototype.rub = function (x, y, amt) {
    let a = Math.atan2(y, x);
    if (a < 0) a += Math.PI * 2;
    const c = (a / (Math.PI * 2)) * NB;
    let moved = 0;
    for (let k = 0; k < NB; k++) {
      let d = Math.abs(k + 0.5 - c);
      if (d > NB / 2) d = NB - d;
      if (d > 6) continue;
      const f = Math.exp(-(d * d) / 8) * amt;
      const before = this.wall[k];
      this.wall[k] = Math.max(0, before - f);
      moved += before - this.wall[k];
    }
    return moved;
  };
  // 液が磁石に飛びつく：磁石の下の突起は消え（磁石へ移る）、液面がへこむ
  Sim.prototype.jumpTo = function (si) {
    const S = this.src[si];
    let n = 0;
    for (let i = this.ns - 1; i >= 0; i--) {
      const ex = this.px[i] - S.x,
        ey = this.py[i] - S.y;
      let dx = ex * S.ca + ey * S.sa;
      const dy = -ex * S.sa + ey * S.ca;
      dx = dx > this.L ? dx - this.L : dx < -this.L ? dx + this.L : 0;
      if (dx * dx + dy * dy < 0.2 * 0.2) {
        n++;
        this.a[i] = 0;
        this.av[i] = 0;
        this.hs[i] = 0;
        this.er[i] = 0;
      }
    }
    this.drop(S.x, S.y, -0.02, 0.13);
    return n;
  };
  // 磁石から液が落ちてくる
  Sim.prototype.splash = function (x, y, size) {
    this.drop(x, y, -0.006 * size, 0.035);
    this.drop(x, y, 0.003 * size, 0.08);
  };

  // mags: [{x, y, zb, ang, str, vx, vy, om}]  x,y=磁石の真下の位置, zb=液面から磁石の底までの高さ
  Sim.prototype.step = function (dt, mags) {
    this.t += dt;
    const N = this.N;
    const xs = this.xs;
    const BK3 = this.BK / 3,
      L = this.L;

    // --- 0) 磁場の源をそろえる
    let ns = 0;
    let bTop = 0;
    for (let m = 0; m < mags.length && ns < this.src.length; m++) {
      const g = mags[m];
      if (!g || g.str <= 0.001 || g.zb > 1.5) continue;
      const S = this.src[ns++];
      S.on = true;
      S.x = g.x;
      S.y = g.y;
      S.ca = Math.cos(g.ang || 0);
      S.sa = Math.sin(g.ang || 0);
      S.dd = g.zb + 0.065;
      S.dd2 = S.dd * S.dd;
      S.dd4 = 4 * S.dd2;
      S.str = g.str;
      S.k = BK3 * g.str;
      S.vx = g.vx || 0;
      S.vy = g.vy || 0;
      S.om = g.om || 0;
      S.reach = sat((0.39 - g.zb) / 0.09) * Math.min(1, g.str);
      S.mi = m;
      S.b0 = this.field(0, 0, S.dd) * g.str;
      S.sp2 = S.vx * S.vx + S.vy * S.vy;
      if (S.b0 > bTop) bTop = S.b0;
    }
    for (let s = ns; s < this.src.length; s++) this.src[s].on = false;
    this.nsrc = ns;
    this.bCenter = bTop;
    // 形づくりに使える液：壁に張り付いたり磁石に吸い取られると減る
    this.avail = Math.max(0.25, 1 - 2.6 * this.wallFrac - 0.45 * this.loss);
    this.availB = 0.3 + 0.7 * this.avail;

    // --- 鉄の玉：磁石の磁場で磁化する・磁場の強いほうへ底をすべる
    this.updateBalls(dt);

    // --- 1) 盛り上がり M（遅れて追従する）。重い計算なので1行おきに交互に更新する
    this.par = (this.par || 0) ^ 1;
    const par = this.par;
    const kM = 1 - Math.exp(-dt * 2 * 3.2);
    const M = this.M,
      inside = this.inside;
    const src = this.src;
    const balls = this.balls,
      nb = balls.length;
    const av = this.avail,
      avB = this.availB;
    const RB2 = RB * RB;
    // 源のパラメータを型付き配列に並べる（内側のループを速くするため）
    const SPm = this.SPm || (this.SPm = new Float64Array(3 * 8));
    let anyReach = false;
    for (let s = 0; s < ns; s++) {
      const S = src[s],
        o = s * 8;
      SPm[o] = S.x;
      SPm[o + 1] = S.y;
      SPm[o + 2] = S.ca;
      SPm[o + 3] = S.sa;
      SPm[o + 4] = S.dd2;
      SPm[o + 5] = S.dd4;
      SPm[o + 6] = S.k;
      SPm[o + 7] = S.reach;
      if (S.reach > 0) anyReach = true;
    }
    if (ns === 1 && !anyReach && nb === 0) {
      // いちばんよくある場合（磁石1本だけ）の速い道
      const x0 = SPm[0],
        y0 = SPm[1],
        ca = SPm[2],
        sa = SPm[3],
        dd2 = SPm[4],
        dd4 = SPm[5],
        kk = SPm[6] * avB;
      for (let j = par; j < N; j += 2) {
        const ey = xs[j] - y0;
        const eyc = ey * ca,
          eys = ey * sa;
        const row = j * N;
        for (let i = 0; i < N; i++) {
          const k = row + i;
          if (!inside[k]) continue;
          const ex = xs[i] - x0;
          const dx = ex * ca + eys,
            dy = eyc - ex * sa;
          const dy2 = dy * dy;
          let rho2 = dx * dx + dy2;
          let r2 = dd2 + rho2;
          let bs = Math.sqrt(dd4 + rho2) / (r2 * r2);
          let e = dx - L;
          rho2 = e * e + dy2;
          r2 = dd2 + rho2;
          bs += Math.sqrt(dd4 + rho2) / (r2 * r2);
          e = dx + L;
          rho2 = e * e + dy2;
          r2 = dd2 + rho2;
          bs += Math.sqrt(dd4 + rho2) / (r2 * r2);
          const b = kk * bs;
          let sb = b * 0.6667;
          sb = sb > 1 ? 1 : sb;
          const u = 0.25 * b * b * sb * sb;
          const mt = ((0.24 * u) / (1 + u)) * av;
          M[k] += (mt - M[k]) * kM;
        }
      }
    } else
    for (let j = par; j < N; j += 2) {
      const yy = xs[j];
      const row = j * N;
      for (let i = 0; i < N; i++) {
        const k = row + i;
        if (!inside[k]) continue;
        const xx = xs[i];
        let b = 0,
          rch = 0;
        for (let s = 0, o = 0; s < ns; s++, o += 8) {
          const ex = xx - SPm[o],
            ey = yy - SPm[o + 1];
          const ca = SPm[o + 2],
            sa = SPm[o + 3];
          const dx = ex * ca + ey * sa,
            dy = ey * ca - ex * sa;
          const dy2 = dy * dy,
            dd2 = SPm[o + 4],
            dd4 = SPm[o + 5];
          let rho2 = dx * dx + dy2;
          let r2 = dd2 + rho2;
          let bs = Math.sqrt(dd4 + rho2) / (r2 * r2);
          let e = dx - L;
          rho2 = e * e + dy2;
          r2 = dd2 + rho2;
          bs += Math.sqrt(dd4 + rho2) / (r2 * r2);
          e = dx + L;
          rho2 = e * e + dy2;
          r2 = dd2 + rho2;
          bs += Math.sqrt(dd4 + rho2) / (r2 * r2);
          b += SPm[o + 6] * bs;
          if (anyReach && SPm[o + 7] > 0) {
            // 近づけすぎ：磁石へ向かって液が背伸びする
            const ax = dx > L ? dx - L : dx < -L ? dx + L : 0;
            const q = (ax * ax + dy2) * 55;
            if (q < 6) rch += SPm[o + 7] * Math.exp(-q);
          }
        }
        if (nb > 0) {
          for (let n = 0; n < nb; n++) {
            const B = balls[n];
            const ex = xx - B.x,
              ey = yy - B.y;
            const r2 = ex * ex + ey * ey;
            if (r2 < 0.1) {
              const t = RB2 / (r2 + RB2);
              b += B.bm * t * Math.sqrt(t);
            }
          }
        }
        b *= avB;
        // 磁気の圧力で液が磁石のほうへ盛り上がる（弱い磁場ではほとんど平ら）
        let sb = b * 0.6667;
        sb = sb > 1 ? 1 : sb;
        const u = 0.25 * b * b * sb * sb;
        const mt = ((0.24 * u) / (1 + u)) * av + rch * 0.12;
        M[k] += (mt - M[k]) * kM;
      }
    }

    // --- 2) 突起の更新
    this.updateSpikes(dt);
    this.updatePieces(dt);

    // --- 3) 壁に張り付く液
    this.updateWall(dt);

    // --- 4) さざ波（減衰つき波動方程式）
    this.waves(dt);
    this.slPh += dt * 7.2;
    this.slA *= Math.exp(-dt / 2.2);

    // --- 5) 突起を高さ場に刻む・こぶ
    this.stamp();
    this.bumps();

    // --- 6) 合成と勾配
    this.compose();
  };

  Sim.prototype.updateBalls = function (dt) {
    const balls = this.balls;
    const h = 0.012;
    for (let k = 0; k < balls.length; k++) {
      const B = balls[k];
      const b = this.fieldMags(B.x, B.y);
      B.bext = b;
      // 玉は磁場を集める（磁石が少し遠くても、玉のまわりだけ突起が立つ）
      const bmT = Math.min(3.0, 2.3 * b);
      B.bm += (bmT - B.bm) * (1 - Math.exp(-dt * 6));
      // 磁場の強いほうへすべる（液が重いのでゆっくり）
      // （液の中で底にのっているので、磁場がかなり強くならないと動き出さない）
      if (b > 0.9) {
        const gx = (this.fieldMags(B.x + h, B.y) - this.fieldMags(B.x - h, B.y)) / (2 * h);
        const gy = (this.fieldMags(B.x, B.y + h) - this.fieldMags(B.x, B.y - h)) / (2 * h);
        const gl = Math.hypot(gx, gy);
        const push = Math.max(0, gl - 4) / (gl + 1e-6);
        B.vx += gx * push * 0.03 * dt;
        B.vy += gy * push * 0.03 * dt;
      }
      // ほかの玉とはぶつかる
      for (let n = 0; n < balls.length; n++) {
        if (n === k) continue;
        const C = balls[n];
        const ex = B.x - C.x,
          ey = B.y - C.y;
        const d = Math.hypot(ex, ey);
        if (d < RD * 1.9 && d > 1e-5) {
          const f = (RD * 1.9 - d) * 6;
          B.vx += (ex / d) * f * dt * 10;
          B.vy += (ey / d) * f * dt * 10;
        }
      }
      const fr = Math.exp(-dt * 3.0);
      B.vx *= fr;
      B.vy *= fr;
      const sp = Math.hypot(B.vx, B.vy);
      if (sp > 0.6) {
        B.vx *= 0.6 / sp;
        B.vy *= 0.6 / sp;
      }
      B.x += B.vx * dt;
      B.y += B.vy * dt;
      const r = Math.hypot(B.x, B.y);
      if (r > 0.86) {
        B.x *= 0.86 / r;
        B.y *= 0.86 / r;
        B.vx *= 0.5;
        B.vy *= 0.5;
      }
      // 入れた直後は少し沈んでから浮かぶ
      B.sink = Math.min(1, B.sink + dt * 1.6);
      // 玉のとげ（はりねずみ）：玉が磁化すると、まわりの磁場がうすくても玉にだけとげが立つ
      const I = sat((B.bm + b - 1.1) / 1.6) * this.avail;
      B.spkV = (B.spkV || 0) + ((I - (B.spk || 0)) * 160 - (B.spkV || 0) * 12) * dt;
      B.spk = Math.max(0, (B.spk || 0) + B.spkV * dt);
    }
  };

  Sim.prototype.updateSpikes = function (dt) {
    const px = this.px,
      py = this.py,
      vx = this.vx,
      vy = this.vy,
      a = this.a,
      er = this.er,
      bb = this.bb,
      sp = this.sp,
      hm = this.hm,
      tr = this.tr,
      dom = this.dom,
      fvx = this.fvx,
      fvy = this.fvy;
    const BC = this.BC,
      BOFF = this.BOFF,
      BSH = this.BSH;
    const bTopRef = this.BTOP;
    const L = this.L;
    const src = this.src,
      ns = this.nsrc;
    const balls = this.balls,
      nb = balls.length;
    const avB = this.availB;
    const RB2 = RB * RB;

    // (a) 新しい突起の芽を探す（磁石ごと・玉ごと）
    for (let s = 0; s < ns; s++) {
      const S = src[s];
      const b0 = S.b0 * avB;
      if (b0 <= BSH) continue;
      // 磁石が何本もあるときは、突起の数に上限（重くなりすぎないように）
      if (this.ns > 340) break;
      const q = Math.pow(b0 / BSH, 2 / 3) - 1;
      const rs = S.dd * Math.sqrt(Math.max(0, q)) * 0.9 + 0.02;
      const attempts = ns > 1 ? 26 : 40;
      for (let n = 0; n < attempts; n++) {
        let cx, cy;
        if (S.nEr === 0 || this.rand() < 0.25) {
          if (S.nEr === 0 && n === 0) {
            cx = S.x;
            cy = S.y;
          } else {
            const ang = this.rand() * Math.PI * 2;
            const rr = Math.sqrt(this.rand()) * rs;
            const lx = Math.cos(ang) * (rr + L * 1.2),
              ly = Math.sin(ang) * rr;
            cx = S.x + lx * S.ca - ly * S.sa;
            cy = S.y + lx * S.sa + ly * S.ca;
          }
        } else {
          // 既存の突起の隣に生やす（結晶のように外へ広がる）
          const k = (this.rand() * this.ns) | 0;
          const ang = this.rand() * Math.PI * 2;
          const d = sp[k] * (1.0 + this.rand() * 0.06);
          cx = px[k] + Math.cos(ang) * d;
          cy = py[k] + Math.sin(ang) * d;
        }
        this.trySeed(cx, cy);
      }
    }
    // (b) 磁場・どの源につられるか・間隔
    for (let i = 0; i < this.ns; i++) {
      const x = px[i],
        y = py[i];
      let b = 0,
        best = 0,
        bi = 0,
        wvx = 0,
        wvy = 0;
      for (let s = 0; s < ns; s++) {
        const S = src[s];
        const f = this.fieldSrc(S, x, y);
        b += f;
        if (f > best) {
          best = f;
          bi = s;
        }
        // 源の動き（平行移動＋回転）につられる
        wvx += f * (S.vx - S.om * (y - S.y));
        wvy += f * (S.vy + S.om * (x - S.x));
      }
      for (let k = 0; k < nb; k++) {
        const B = balls[k];
        const ex = x - B.x,
          ey = y - B.y;
        const t = RB2 / (ex * ex + ey * ey + RB2);
        const f = B.bm * t * Math.sqrt(t);
        b += f;
        if (f > best) {
          best = f;
          bi = -1 - k;
        }
        wvx += f * B.vx;
        wvy += f * B.vy;
      }
      fvx[i] = b > 1e-6 ? wvx / b : 0;
      fvy[i] = b > 1e-6 ? wvy / b : 0;
      b *= avB;
      bb[i] = b;
      dom[i] = bi;
      sp[i] = this.SP0 * (1 - 0.14 * sat((b - 1) / 2));
    }

    // (c) 押し合い（近すぎる突起は離れ、六角形に並ぶ）
    for (let i = 0; i < this.ns; i++) {
      vx[i] = 0;
      vy[i] = 0;
    }
    const KR = 1.6;
    // 近い突起どうしだけを調べるための升目（0.12 四方）
    const GN = 18,
      GS = 0.12,
      G0 = -1.08;
    const gHead = this.gHead || (this.gHead = new Int32Array(GN * GN));
    const gNext = this.gNext || (this.gNext = new Int32Array(MAXS));
    const gCell = this.gCell || (this.gCell = new Int32Array(MAXS));
    gHead.fill(-1);
    for (let i = 0; i < this.ns; i++) {
      let cx = ((px[i] - G0) / GS) | 0,
        cy = ((py[i] - G0) / GS) | 0;
      cx = cx < 0 ? 0 : cx >= GN ? GN - 1 : cx;
      cy = cy < 0 ? 0 : cy >= GN ? GN - 1 : cy;
      const c = cy * GN + cx;
      gCell[i] = c;
      gNext[i] = gHead[c];
      gHead[c] = i;
    }
    for (let i = 0; i < this.ns; i++) {
      const xi = px[i],
        yi = py[i],
        si = sp[i];
      const c = gCell[i];
      const cx = c % GN,
        cy = (c / GN) | 0;
      for (let oy = -1; oy <= 1; oy++) {
        const yy = cy + oy;
        if (yy < 0 || yy >= GN) continue;
        for (let ox = -1; ox <= 1; ox++) {
          const xx = cx + ox;
          if (xx < 0 || xx >= GN) continue;
          for (let j = gHead[yy * GN + xx]; j >= 0; j = gNext[j]) {
            if (j <= i) continue;
            const dx = px[j] - xi;
            const dy = py[j] - yi;
            const rr = (si + sp[j]) * 0.5 * 1.04;
            const d2 = dx * dx + dy * dy;
            if (d2 >= rr * rr || d2 < 1e-10) continue;
            const d = Math.sqrt(d2);
            // 小さい（芽の）突起ほど押される
            const wi = 1.3 - 0.6 * Math.min(1, a[i] * 2),
              wj = 1.3 - 0.6 * Math.min(1, a[j] * 2);
            const f = (KR * (1 - d / rr)) / d;
            vx[i] -= dx * f * wi;
            vy[i] -= dy * f * wi;
            vx[j] += dx * f * wj;
            vy[j] += dy * f * wj;
          }
        }
      }
    }

    // (d) 源の動きについていく・中心へ少し寄る・高さの変化
    for (let s = 0; s < ns; s++) src[s].nEr = 0;
    let nEr = 0;
    const abrupt = this.abrupt;
    const slw = this.slA * Math.sin(this.slPh);
    const pieces = this.pieces;
    for (let i = this.ns - 1; i >= 0; i--) {
      let b = bb[i];
      const di = dom[i];
      let ex, ey, lean, rho;
      let pullx = 0,
        pully = 0,
        reach = 0;
      if (di >= 0) {
        // 棒磁石の軸（線分）上で一番近い点からのずれ
        const S = src[di];
        const wx = px[i] - S.x,
          wy = py[i] - S.y;
        let dx = wx * S.ca + wy * S.sa;
        const dy = -wx * S.sa + wy * S.ca;
        dx = dx > L ? dx - L : dx < -L ? dx + L : 0;
        // 世界座標に戻す
        ex = dx * S.ca - dy * S.sa;
        ey = dx * S.sa + dy * S.ca;
        rho = Math.sqrt(ex * ex + ey * ey) + 1e-6;
        lean = (0.75 * rho * S.dd) / (S.dd2 + rho * rho);
        pullx = (-ex / rho) * 0.05 * sat(b / 2);
        pully = (-ey / rho) * 0.05 * sat(b / 2);
        if (S.reach > 0) reach = S.reach * Math.exp(-rho * rho * 70);
        // 先端は磁石のほうへ傾く
        ex = -ex;
        ey = -ey;
      } else {
        // 玉のそば：玉から外向きに傾き、玉の上からは押し出される
        const B = balls[-1 - di];
        ex = px[i] - B.x;
        ey = py[i] - B.y;
        rho = Math.sqrt(ex * ex + ey * ey) + 1e-6;
        lean = 0.35;
        const dr = rho - RD * 1.4;
        if (dr < 0) {
          pullx = (ex / rho) * -dr * 4;
          pully = (ey / rho) * -dr * 4;
        }
      }
      // ちぎれた塊に属する突起は、塊と一緒に動き、しばらく立ったまま揺れる
      const ti = tr[i];
      let rem = 0;
      if (ti > 0) {
        const P = pieces[ti - 1];
        if (P && P.alive) {
          rem = P.rem;
          if (rem > b) b = rem;
        } else tr[i] = 0;
      }
      const follow = ti > 0 ? 0 : sat((b - 0.5) / 1.6) * 0.85;
      let ux = vx[i] + fvx[i] * follow + pullx;
      let uy = vy[i] + fvy[i] * follow + pully;
      if (ti > 0 && pieces[ti - 1]) {
        const P = pieces[ti - 1];
        ux += P.vx;
        uy += P.vy;
      }
      const sp2 = ux * ux + uy * uy;
      if (sp2 > 2.25) {
        const s = 1.5 / Math.sqrt(sp2);
        ux *= s;
        uy *= s;
      }
      vx[i] = ux;
      vy[i] = uy;
      let nx = px[i] + ux * dt,
        ny = py[i] + uy * dt;
      const r2 = nx * nx + ny * ny;
      if (r2 > 0.93 * 0.93) {
        const s = 0.93 / Math.sqrt(r2);
        nx *= s;
        ny *= s;
      }
      px[i] = nx;
      py[i] = ny;

      // 臨界を超えたら一気に立ち上がる（ヒステリシスあり）
      if (!er[i] && b >= BC) {
        er[i] = 1;
        this.events++;
        this.drop(nx, ny, -0.0018, 0.045);
        // 急に近づけると、高さも向きも不ぞろいに立つ
        if (abrupt > 0.28) {
          hm[i] = 0.35 + this.rand() * 1.15;
          this.tvx[i] += (this.rand() - 0.5) * 1.6;
          this.tvy[i] += (this.rand() - 0.5) * 1.6;
        } else hm[i] = 0.93 + this.rand() * 0.14;
      } else if (er[i] && b < BOFF) {
        er[i] = 0;
        this.collapses++;
        this.drop(nx, ny, 0.0018 * Math.min(1, a[i] * 1.5), 0.05);
      }
      // 落ち着いていると、不ぞろいな突起も少しずつそろう
      if (abrupt < 0.06) hm[i] += (1 - hm[i]) * dt * 0.13;
      let aT;
      if (er[i]) {
        aT = (0.16 + 0.84 * Math.pow(sat((b - BOFF) / (bTopRef - BOFF)), 0.8)) * hm[i] * Math.pow(this.avail, 1.5);
        // 近づけすぎ：磁石の真下の突起が背伸びして震える
        if (reach > 0.01) {
          aT *= 1 + 1.1 * reach;
          this.av[i] += (this.rand() - 0.5) * reach * 40 * dt;
        }
        if (ti > 0) aT *= 0.6 + 0.4 * Math.sin(this.t * 9 + this.ph[i]) * 0.5;
        nEr++;
        if (di >= 0) src[di].nEr++;
      } else {
        // 臨界の手前では高さゼロの見えない「芽」。並び方だけ先に整えておき、
        // 臨界を超えた瞬間にその場所から一斉に立ち上がる。
        aT = 0;
      }
      // 高さはばねのように追いかける（立ち上がりで少し行き過ぎて、ぴょこっと揺れる）
      const ai = a[i];
      const kk = er[i] ? 150 : 110,
        cc = er[i] ? 13 : 21;
      let avv = this.av[i] + ((aT - ai) * kk - this.av[i] * cc) * dt;
      let an = ai + avv * dt;
      if (an < 0) {
        an = 0;
        avv = 0;
      }
      a[i] = an;
      this.av[i] = avv;
      this.hs[i] = this.HS * an;

      // 磁力線に沿って先端が傾く（ばねで少し遅れて揺れる）。ガラスをたたいた揺れでも揺れる。
      const tgx = (ex / rho) * lean * this.hs[i] - ux * 0.02 * a[i] + this.slDx * slw * 2.5 * a[i];
      const tgy = (ey / rho) * lean * this.hs[i] - uy * 0.02 * a[i] + this.slDy * slw * 2.5 * a[i];
      this.tvx[i] += ((tgx - this.tx[i]) * 140 - this.tvx[i] * 14) * dt;
      this.tvy[i] += ((tgy - this.ty[i]) * 140 - this.tvy[i] * 14) * dt;
      this.tx[i] += this.tvx[i] * dt;
      this.ty[i] += this.tvy[i] * dt;

      if (aT === 0 && b < BSH * 0.9 && a[i] < 0.003 && Math.abs(this.av[i]) < 0.05) this.removeSpike(i);
    }
    this.erupted = nEr;

    // (d2) ちぎれる：磁石を速く動かすと、後ろの山が置いていかれる
    this.tearCool -= dt;
    if (this.tearCool <= 0) {
      for (let s = 0; s < ns; s++) {
        const S = src[s];
        if (S.sp2 < 0.8 * 0.8 || S.nEr < 12) continue;
        const sp = Math.sqrt(S.sp2);
        const ux = S.vx / sp,
          uy = S.vy / sp;
        let cnt = 0,
          cx = 0,
          cy = 0;
        for (let i = 0; i < this.ns; i++) {
          if (!er[i] || tr[i] || dom[i] !== s) continue;
          const along = (px[i] - S.x) * ux + (py[i] - S.y) * uy;
          if (along < -0.13) {
            cnt++;
            cx += px[i];
            cy += py[i];
          }
        }
        if (cnt >= 4 && pieces.length < 6) {
          cx /= cnt;
          cy /= cnt;
          const P = {
            x: cx,
            y: cy,
            vx: S.vx * 0.25,
            vy: S.vy * 0.25,
            h: 0.022 + Math.min(0.03, 0.0016 * cnt),
            r: 0.07 + 0.012 * Math.sqrt(cnt),
            age: 0,
            rem: 1.6 + Math.min(1.2, cnt * 0.05),
            alive: true,
            n: cnt,
          };
          pieces.push(P);
          const id = pieces.length;
          for (let i = 0; i < this.ns; i++) {
            if (!er[i] || tr[i] || dom[i] !== s) continue;
            const along = (px[i] - S.x) * ux + (py[i] - S.y) * uy;
            if (along < -0.13) tr[i] = id;
          }
          // ちぎれた所はくびれる
          this.drop(cx + (S.x - cx) * 0.5, cy + (S.y - cy) * 0.5, -0.006, 0.05);
          this.tears++;
          this.lastTear = P;
          this.tearCool = 1.4;
          break;
        }
      }
    }

    // 突起がある範囲（レンダラの「隣の突起に映り込みが遮られる」計算に使う）
    let x0 = 9,
      x1 = -9,
      y0 = 9,
      y1 = -9;
    for (let i = 0; i < this.ns; i++) {
      if (this.hs[i] < 0.012) continue;
      const x = px[i],
        y = py[i];
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    for (let k = 0; k < nb; k++) {
      const B = balls[k];
      if (B.x - RD < x0) x0 = B.x - RD;
      if (B.x + RD > x1) x1 = B.x + RD;
      if (B.y - RD < y0) y0 = B.y - RD;
      if (B.y + RD > y1) y1 = B.y + RD;
    }
    const bx = this.box || (this.box = { on: false, x0: 0, x1: 0, y0: 0, y1: 0 });
    bx.on = x1 > x0;
    bx.x0 = x0 - 0.08;
    bx.x1 = x1 + 0.08;
    bx.y0 = y0 - 0.5;
    bx.y1 = y1 + 0.06;

    // (e) ざわざわ：臨界の手前で液面が細かく震える
    let ag = 0;
    for (let s = 0; s < ns; s++) {
      const S = src[s];
      const b0 = S.b0 * avB;
      const lvl0 = sat((b0 - BSH) / (BC - BSH));
      const quiet = 1 - sat((S.nEr - 8) / 30);
      const agS = lvl0 * quiet;
      if (agS > ag) ag = agS;
      if (b0 > BSH) {
        const q = Math.pow(b0 / BSH, 2 / 3) - 1;
        const rs = S.dd * Math.sqrt(Math.max(0, q)) + 0.03;
        let nDrops = agS * 30 * dt + (S.nEr > 0 ? 5 * dt : 0);
        while (nDrops > 0) {
          if (nDrops < 1 && this.rand() > nDrops) break;
          nDrops -= 1;
          const ang = this.rand() * Math.PI * 2;
          const rr = Math.sqrt(this.rand()) * rs;
          const lx = Math.cos(ang) * (rr + L),
            ly = Math.sin(ang) * rr;
          const x = S.x + lx * S.ca - ly * S.sa,
            y = S.y + lx * S.sa + ly * S.ca;
          if (x * x + y * y > 0.9) continue;
          // 大きくゆるやかなうねり（小さな丸い粒にならないように）
          this.drop(x, y, (this.rand() - 0.5) * 0.0024, 0.07 + this.rand() * 0.05);
        }
      }
    }
    this.agitation = ag;
  };

  Sim.prototype.trySeed = function (cx, cy, small) {
    const rr2 = cx * cx + cy * cy;
    if (rr2 > 0.9 * 0.9) return;
    // 鉄の玉の上には、ふつうの突起は生えない（玉自身のとげで描く）
    for (let k = 0; k < this.balls.length; k++) {
      const B = this.balls[k];
      const ex = cx - B.x,
        ey = cy - B.y;
      if (ex * ex + ey * ey < RD * RD * 1.9) return;
    }
    const b = this.fieldAt(cx, cy);
    if (b < this.BSH) return;
    const spl = small ? this.SP0 * small : this.SP0 * (1 - 0.14 * sat((b - 1) / 2));
    const lim2 = spl * 0.86 * (spl * 0.86);
    const px = this.px,
      py = this.py;
    for (let s = 0; s < this.ns; s++) {
      const ex = px[s] - cx,
        ey = py[s] - cy;
      if (ex * ex + ey * ey < lim2) return;
    }
    this.addSpike(cx, cy);
  };

  Sim.prototype.updatePieces = function (dt) {
    const pieces = this.pieces;
    let any = false;
    for (let k = 0; k < pieces.length; k++) {
      const P = pieces[k];
      if (!P.alive) continue;
      any = true;
      P.age += dt;
      // 近くに磁石が来ると引き寄せられて、もとの山に戻る
      let best = 0,
        bs = null;
      for (let s = 0; s < this.nsrc; s++) {
        const f = this.fieldSrc(this.src[s], P.x, P.y);
        if (f > best) {
          best = f;
          bs = this.src[s];
        }
      }
      if (bs && best > 1.1) {
        const ex = bs.x - P.x,
          ey = bs.y - P.y;
        const d = Math.hypot(ex, ey) + 1e-6;
        P.vx += (ex / d) * 1.2 * dt;
        P.vy += (ey / d) * 1.2 * dt;
        P.h *= Math.exp(-dt / 0.7);
        P.rem *= Math.exp(-dt / 0.5);
        P.merging = true;
      } else {
        P.h *= Math.exp(-dt / 3.2);
        P.rem *= Math.exp(-dt / 1.6);
        P.r += dt * 0.012;
      }
      const fr = Math.exp(-dt * 2.5);
      P.vx *= fr;
      P.vy *= fr;
      P.x += P.vx * dt;
      P.y += P.vy * dt;
      const r = Math.hypot(P.x, P.y);
      if (r > 0.85) {
        P.x *= 0.85 / r;
        P.y *= 0.85 / r;
      }
      if (P.h < 0.0025 && P.rem < 0.5) {
        P.alive = false;
      }
    }
    if (!any && pieces.length) pieces.length = 0;
  };

  Sim.prototype.updateWall = function (dt) {
    const NB = this.NB,
      wall = this.wall,
      vis = this.wallVis,
      tmp = this.wallTmp;
    let hot = 0,
      grow = 0;
    if (this.nsrc > 0) {
      for (let k = 0; k < NB; k++) {
        const a = ((k + 0.5) / NB) * Math.PI * 2;
        const x = Math.cos(a) * 0.975,
          y = Math.sin(a) * 0.975;
        const b = this.fieldMags(x, y);
        if (b > hot) hot = b;
        if (b > B_WALL) {
          const g = (b - B_WALL) * 0.9 * dt;
          wall[k] = Math.min(1, wall[k] + g);
          grow += g;
        } else if (b < 0.9) wall[k] = Math.max(0, wall[k] - 0.0035 * dt);
      }
    } else {
      for (let k = 0; k < NB; k++) wall[k] = Math.max(0, wall[k] - 0.0035 * dt);
    }
    this.wallHot = hot;
    this.wallGrow = grow / dt;
    let sum = 0;
    for (let k = 0; k < NB; k++) {
      const l = wall[(k + NB - 1) % NB],
        r = wall[(k + 1) % NB],
        l2 = wall[(k + NB - 2) % NB],
        r2 = wall[(k + 2) % NB];
      tmp[k] = (l2 + 2 * l + 3 * wall[k] + 2 * r + r2) / 9;
      sum += wall[k];
    }
    // 見た目はゆっくり這い上がり、ゆっくりずり落ちる
    const kv = 1 - Math.exp(-dt * 2.6);
    for (let k = 0; k < NB; k++) vis[k] += (Math.max(tmp[k], wall[k] * 0.8) - vis[k]) * kv;
    this.wallFrac = sum / NB;
  };

  Sim.prototype.waves = function (dt) {
    const N = this.N,
      W = this.W,
      WV = this.WV,
      inside = this.inside;
    const c = 0.7;
    // 安定条件（粘り気つき）: 8·(2·vis + (c·h/dx)²) ≤ 4 → c·h/dx ≤ 0.45 なら vis=0.12 で余裕あり
    const sub = Math.max(1, Math.ceil((dt * c * this.INV) / 0.45));
    const h = dt / sub;
    const k = c * c * this.INV * this.INV * h;
    const damp = Math.exp(-2.8 * h);
    // 粘り気：細かい波ほど早く消える（ギザギザの波紋を防ぐ）
    // （前のステップの速度 V0 から計算する。上書きしながら計算すると、
    //   斜めに進む細かい波だけが少しずつ増幅されてしまう）
    const vis = 0.12;
    const V0 = this.WV0 || (this.WV0 = new Float32Array(WV.length));
    for (let s = 0; s < sub; s++) {
      V0.set(WV);
      for (let j = 1; j < N - 1; j++) {
        const row = j * N;
        for (let i = 1; i < N - 1; i++) {
          const q = row + i;
          if (!inside[q]) continue;
          const w = W[q];
          const lap = W[q - 1] + W[q + 1] + W[q - N] + W[q + N] - 4 * w;
          const v = V0[q];
          const lv = V0[q - 1] + V0[q + 1] + V0[q - N] + V0[q + N] - 4 * v;
          WV[q] = (v + lap * k + lv * vis) * damp;
        }
      }
      for (let q = 0; q < W.length; q++) {
        if (inside[q]) W[q] += WV[q] * h;
      }
    }
  };

  Sim.prototype.stamp = function () {
    const N = this.N,
      S = this.S,
      INV = this.INV,
      EXT = this.EXT,
      xs = this.xs;
    const prof = this.prof,
      dprof = this.dprof,
      PN = this.PROF_N;
    const SGX = this.SGX,
      SGY = this.SGY;
    S.fill(0);
    SGX.fill(0);
    SGY.fill(0);
    for (let s = 0; s < this.ns; s++) {
      const hs = this.hs[s];
      // ごく低い突起は刻まない（細かいざらつきの映り込みを防ぐ）
      if (hs < 0.003) continue;
      this.cone(this.px[s], this.py[s], this.sp[s] * 0.64, hs, this.tx[s], this.ty[s], 0);
    }
    // 鉄の玉のとげ（はりねずみ）：てっぺんに1本、まわりに外向きに傾いた2重の輪。玉のこぶの上に立つ
    for (let k = 0; k < this.balls.length; k++) {
      const B = this.balls[k];
      const I = B.spk;
      if (I < 0.02) continue;
      const wob = Math.sin(this.t * 5 + k) * 0.003;
      this.cone(B.x, B.y, 0.024, 0.05 * I, wob, 0, 0);
      for (let n = 0; n < 7; n++) {
        const a = (n / 7) * Math.PI * 2 + k * 0.7;
        const ca = Math.cos(a),
          sa = Math.sin(a);
        const l = 0.045 * I;
        this.cone(B.x + ca * 0.042, B.y + sa * 0.042, 0.021, l, ca * l * 0.7, sa * l * 0.7, 0);
      }
      for (let n = 0; n < 10; n++) {
        const a = ((n + 0.5) / 10) * Math.PI * 2 + k * 0.7;
        const ca = Math.cos(a),
          sa = Math.sin(a);
        const l = 0.034 * I;
        this.cone(B.x + ca * 0.079, B.y + sa * 0.079, 0.019, l, ca * l * 1.1, sa * l * 1.1, 0);
      }
    }
  };

  // 傾いた円錐をひとつ刻む（cx,cy=根元, rs=半径, hs=高さ, tx,ty=先端の傾き, z0=根元の高さ）
  Sim.prototype.cone = function (cx, cy, rs, hs, tx, ty, z0) {
    const N = this.N,
      S = this.S,
      INV = this.INV,
      EXT = this.EXT,
      xs = this.xs;
    const prof = this.prof,
      dprof = this.dprof,
      PN = this.PROF_N;
    const SGX = this.SGX,
      SGY = this.SGY;
    const irs2 = 1 / (rs * rs);
    const tl = Math.sqrt(tx * tx + ty * ty);
    const bx = cx + tx * 0.4,
      by = cy + ty * 0.4;
    const br = rs + tl * 0.6 + this.CELL;
    const br2 = br * br;
    const i0 = Math.max(1, Math.floor((bx - br + EXT) * INV)),
      i1 = Math.min(N - 2, Math.ceil((bx + br + EXT) * INV));
    const j0 = Math.max(1, Math.floor((by - br + EXT) * INV)),
      j1 = Math.min(N - 2, Math.ceil((by + br + EXT) * INV));
    for (let j = j0; j <= j1; j++) {
      const dy = xs[j] - cy;
      const row = j * N;
      const qy = xs[j] - by;
      const qy2 = qy * qy;
      for (let i = i0; i <= i1; i++) {
        const dx = xs[i] - cx;
        const qx = xs[i] - bx;
        if (qx * qx + qy2 > br2) continue;
        // 傾いた円錐：高さ z の断面は c + T*z を中心とする円
        let ex = dx - tx * 0.35,
          ey = dy - ty * 0.35;
        let u2 = (ex * ex + ey * ey) * irs2;
        if (u2 >= 1 && tl < 0.002) continue;
        let z = u2 < 1 ? prof[(u2 * PN) | 0] : 0;
        ex = dx - tx * z;
        ey = dy - ty * z;
        u2 = (ex * ex + ey * ey) * irs2;
        z = u2 < 1 ? prof[(u2 * PN) | 0] : 0;
        ex = dx - tx * z;
        ey = dy - ty * z;
        u2 = (ex * ex + ey * ey) * irs2;
        if (u2 >= 1) continue;
        // 双線形でなめらかに
        const f = u2 * PN;
        const fi = f | 0;
        const fr = f - fi;
        z = prof[fi] + (prof[fi + 1] - prof[fi]) * fr;
        const q = row + i;
        // 玉のとげは、玉のこぶの上に立つ（高い方をとる）
        if (z0 > 0) {
          const zz = z0 * (1 - Math.min(1, u2)) + hs * z;
          if (zz > S[q]) {
            const gk = hs * dprof[fi] * irs2;
            SGX[q] = gk * ex;
            SGY[q] = gk * ey;
            S[q] = zz;
          }
          continue;
        }
        S[q] += hs * z;
        const gk = hs * dprof[fi] * irs2;
        SGX[q] += gk * ex;
        SGY[q] += gk * ey;
      }
    }
  };

  // 玉を包む液のこぶ・ちぎれた塊のこぶ（なめらかな部分に足す）
  Sim.prototype.bumps = function () {
    const X = this.X;
    const had = this.hadX;
    const nb = this.balls.length;
    let any = false;
    for (let k = 0; k < this.pieces.length; k++) if (this.pieces[k].alive) any = true;
    if (!nb && !any) {
      if (had) X.fill(0);
      this.hadX = false;
      return;
    }
    X.fill(0);
    this.hadX = true;
    const N = this.N,
      INV = this.INV,
      EXT = this.EXT,
      xs = this.xs;
    const add = (cx, cy, R, h, kind) => {
      const i0 = Math.max(1, Math.floor((cx - R + EXT) * INV)),
        i1 = Math.min(N - 2, Math.ceil((cx + R + EXT) * INV));
      const j0 = Math.max(1, Math.floor((cy - R + EXT) * INV)),
        j1 = Math.min(N - 2, Math.ceil((cy + R + EXT) * INV));
      const iR2 = 1 / (R * R);
      for (let j = j0; j <= j1; j++) {
        const dy = xs[j] - cy;
        const row = j * N;
        for (let i = i0; i <= i1; i++) {
          const dx = xs[i] - cx;
          const u = (dx * dx + dy * dy) * iR2;
          if (u >= 1) continue;
          let v;
          if (kind === 0) {
            // 玉：まるい頭（球のふくらみ）＋すそ
            const w = 1 - u;
            v = h * w * Math.sqrt(w);
          } else {
            // 塊：ぷるんとしたガウス
            v = h * Math.exp(-u * 3.2) * (1 - u);
          }
          X[row + i] += v;
        }
      }
    };
    for (let k = 0; k < nb; k++) {
      const B = this.balls[k];
      const s = B.sink;
      // 入れた直後はしずんでいて、ゆっくり頭を出す
      const h = 0.065 * (0.35 + 0.65 * s);
      add(B.x, B.y, RD * 1.3, h, 0);
    }
    for (let k = 0; k < this.pieces.length; k++) {
      const P = this.pieces[k];
      if (!P.alive) continue;
      const jig = 1 + 0.25 * Math.sin(P.age * 11) * Math.exp(-P.age * 1.2);
      add(P.x, P.y, P.r * 1.6, P.h * jig, 1);
    }
  };

  Sim.prototype.compose = function () {
    const N = this.N,
      H = this.H,
      M = this.M,
      S = this.S,
      W = this.W,
      P = this.P,
      X = this.X,
      men = this.men,
      wfade = this.wfade,
      inside = this.inside,
      wShape = this.wShape,
      wBin = this.wBin,
      wallVis = this.wallVis,
      xs = this.xs;
    const NB = this.NB;
    // 磁石に吸い取られた分だけ全体の水位が下がる
    const vc = this.vol + this.loss * 0.012;
    let sum = 0,
      hmax = 0;
    const edge = 0.014;
    let anyWall = false;
    for (let k = 0; k < NB; k++) if (wallVis[k] > 0.002) anyWall = true;
    const sl = this.slA * Math.sin(this.slPh);
    const slx = this.slDx * sl,
      sly = this.slDy * sl;
    const doSl = sl > 1e-5 || sl < -1e-5;
    const hadX = this.hadX;
    if (!anyWall && !doSl && !hadX) {
      // 何もないときの速い道
      for (let q = 0; q < H.length; q++) {
        if (inside[q]) {
          const ms = M[q] + S[q];
          sum += ms;
          const pq = M[q] + W[q] * wfade[q] + men[q];
          P[q] = pq;
          const hq = pq + S[q] - vc;
          H[q] = hq;
          if (hq > hmax) hmax = hq;
        } else {
          P[q] = edge;
          H[q] = edge - vc;
        }
      }
    } else
    for (let j = 0; j < N; j++) {
      const row = j * N;
      const y = xs[j];
      for (let i = 0; i < N; i++) {
        const q = row + i;
        if (inside[q]) {
          let ex = X[q];
          if (anyWall && wShape[q] > 0.001) {
            const bf = wBin[q] - 0.5;
            let b0 = Math.floor(bf);
            const fr = bf - b0;
            b0 = (b0 + NB) % NB;
            const b1 = (b0 + 1) % NB;
            const wv = wallVis[b0] + (wallVis[b1] - wallVis[b0]) * fr;
            ex += wShape[q] * wv * 0.115;
          }
          const ms = M[q] + S[q] + ex;
          sum += ms;
          let pq = M[q] + W[q] * wfade[q] + men[q] + ex;
          if (doSl) pq += (xs[i] * slx + y * sly) * wfade[q];
          P[q] = pq;
          const hq = pq + S[q] - vc;
          H[q] = hq;
          if (hq > hmax) hmax = hq;
        } else {
          let pq = edge;
          if (anyWall && this.rr[q] < 1.06) {
            const bf = wBin[q] - 0.5;
            let b0 = Math.floor(bf);
            const fr = bf - b0;
            b0 = (b0 + NB) % NB;
            const b1 = (b0 + 1) % NB;
            pq += (wallVis[b0] + (wallVis[b1] - wallVis[b0]) * fr) * 0.115;
          }
          P[q] = pq;
          H[q] = pq - vc;
        }
      }
    }
    this.hmax = hmax;
    // 体積を保つ：盛り上がった分だけ全体の水位が下がる
    const target = (sum / this.insideCount) * 0.85;
    this.vol += (target - this.vol) * 0.5;

    // 傾き = なめらかな部分の差分 + 突起の解析的な傾き
    const GX = this.GX,
      GY = this.GY,
      SGX = this.SGX,
      SGY = this.SGY,
      edgeZ = this.edgeZ,
      HG = this.HG;
    const h2 = 0.5 * this.INV;
    for (let j = 1; j < N - 1; j++) {
      const row = j * N;
      for (let i = 1; i < N - 1; i++) {
        const q = row + i;
        const gx = (P[q + 1] - P[q - 1]) * h2 + SGX[q];
        const gy = (P[q + N] - P[q - N]) * h2 + SGY[q];
        GX[q] = gx;
        GY[q] = gy;
        const o = q * 4;
        HG[o] = H[q];
        HG[o + 1] = gx;
        HG[o + 2] = gy;
        // 描画の細かさの目印：平らなところは奥行きを1行おきに間引いてよい
        HG[o + 3] = edgeZ[q] || S[q] > 0.0006 || (gx < 0 ? -gx : gx) + (gy < 0 ? -gy : gy) > 0.05 || (hadX && X[q] > 0.0006) ? 1 : 0;
      }
    }
    // 端の行・列（高さだけ）
    for (let i = 0; i < N; i++) {
      HG[i * 4] = H[i];
      HG[((N - 1) * N + i) * 4] = H[(N - 1) * N + i];
      HG[i * N * 4] = H[i * N];
      HG[(i * N + N - 1) * 4] = H[i * N + N - 1];
    }
  };

  F74.Sim = Sim;
  F74.SIMK = { NB: NB, RB: RB, RD: RD, B_WALL: B_WALL };
})();
