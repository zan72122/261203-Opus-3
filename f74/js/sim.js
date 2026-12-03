// f74 磁性流体 — 液面シミュレーション
// 液面の高さ = 磁石の下の盛り上がり(M) + 突起(S) + さざ波(W) + 縁のメニスカス − 体積補正
// 突起はローゼンスヴァイク不安定（磁場が臨界を超えると六角形に並ぶ尖った山）を
// 「互いに押し合う粒」として扱い、毎フレーム高さ場に円錐を刻む。
(function () {
  'use strict';
  const F74 = (window.F74 = window.F74 || {});

  const MAXS = 520;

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
    this.P = new Float32Array(NN); // なめらかな部分（盛り上がり+波+メニスカス）
    // レンダラ用にまとめた配列 [高さ, 傾きx, 傾きy, 突起の密度] × 格子点
    this.HG = new Float32Array(NN * 4);
    this.M = new Float32Array(NN);
    this.W = new Float32Array(NN);
    this.WV = new Float32Array(NN);
    this.S = new Float32Array(NN);
    this.ACT = new Float32Array(NN);
    this.inside = new Uint8Array(NN);
    this.men = new Float32Array(NN);
    this.wfade = new Float32Array(NN); // 壁ぎわでは波を弱める
    this.edgeZ = new Uint8Array(NN); // 縁の近く（描画を間引かない）
    this.xs = new Float32Array(N);
    for (let i = 0; i < N; i++) this.xs[i] = -this.EXT + i * this.CELL;
    let cnt = 0;
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const x = this.xs[i],
          y = this.xs[j];
        const r = Math.sqrt(x * x + y * y);
        const k = j * N + i;
        // 内側判定は少し外まで（双線形補間の縁で欠けないように）
        this.inside[k] = r < 1.0 && i > 1 && j > 1 && i < N - 2 && j < N - 2 ? 1 : 0;
        if (this.inside[k]) cnt++;
        // ガラスの縁で液がわずかに這い上がる（メニスカス）
        this.men[k] = r < 1 ? 0.014 * Math.exp(-(1 - r) / 0.04) : 0.014;
        this.wfade[k] = r < 1 ? 1 - Math.exp(-(1 - r) / 0.035) : 0;
        this.edgeZ[k] = r > 0.84 ? 1 : 0;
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
    this.DDLOW = 0.42 + 0.065; // 磁石が一番近づいたときの双極子までの距離
    this.BK = 1;
    this.BTOP = 3.4; // 一番近づいたときの中心の磁場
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

  // 棒磁石（縦向きに磁化、x方向に長い）が液面の点に作る磁場の強さ（臨界=1 で正規化）
  // 長さ方向に3つの双極子を並べて近似する。dx,dy は磁石の真下からのずれ。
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

  Sim.prototype.removeSpike = function (i) {
    const n = --this.ns;
    if (i === n) return;
    this.px[i] = this.px[n];
    this.py[i] = this.py[n];
    this.vx[i] = this.vx[n];
    this.vy[i] = this.vy[n];
    this.a[i] = this.a[n];
    this.ph[i] = this.ph[n];
    this.om[i] = this.om[n];
    this.er[i] = this.er[n];
    this.tx[i] = this.tx[n];
    this.ty[i] = this.ty[n];
    this.tvx[i] = this.tvx[n];
    this.tvy[i] = this.tvy[n];
    this.bb[i] = this.bb[n];
    this.sp[i] = this.sp[n];
    this.hs[i] = this.hs[n];
    this.av[i] = this.av[n];
  };

  Sim.prototype.addSpike = function (x, y) {
    if (this.ns >= MAXS) return;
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
  };

  // mag: {x, y, zb, vx, vy}  x,y=磁石の真下の位置, zb=液面から磁石の底までの高さ
  Sim.prototype.step = function (dt, mag) {
    this.t += dt;
    const N = this.N;
    const dd = mag.zb + 0.065; // 双極子の中心（磁石の真ん中）までの距離
    const mx = mag.x,
      my = mag.y;
    const xs = this.xs;
    this.bCenter = this.field(0, 0, dd);

    // --- 1) 盛り上がり M と 突起の密度 ACT（遅れて追従する）
    const kM = 1 - Math.exp(-dt * 3.2);
    const kA = 1 - Math.exp(-dt * 4.0);
    const M = this.M,
      ACT = this.ACT,
      inside = this.inside;
    const BK3 = this.BK / 3,
      L = this.L,
      dd2 = dd * dd,
      dd4 = 4 * dd2;
    for (let j = 0; j < N; j++) {
      const dy = xs[j] - my;
      const dy2 = dy * dy;
      const row = j * N;
      for (let i = 0; i < N; i++) {
        const k = row + i;
        if (!inside[k]) continue;
        const dx = xs[i] - mx;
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
        const b = BK3 * bs;
        // 磁気の圧力で液が磁石のほうへ盛り上がる（弱い磁場ではほとんど平ら）
        let sb = b * 0.6667;
        sb = sb > 1 ? 1 : sb;
        const u = 0.25 * b * b * sb * sb;
        const mt = (0.24 * u) / (1 + u);
        M[k] += (mt - M[k]) * kM;
        let at = (b - 0.75) * 0.8;
        at = at < 0 ? 0 : at > 1 ? 1 : at;
        ACT[k] += (at - ACT[k]) * kA;
      }
    }

    // --- 2) 突起の更新
    this.updateSpikes(dt, mag, dd);

    // --- 3) さざ波（減衰つき波動方程式）
    this.waves(dt);

    // --- 4) 突起を高さ場に刻む
    this.stamp();

    // --- 5) 合成と勾配
    this.compose();
  };

  Sim.prototype.updateSpikes = function (dt, mag, dd) {
    const px = this.px,
      py = this.py,
      vx = this.vx,
      vy = this.vy,
      a = this.a,
      er = this.er,
      bb = this.bb,
      sp = this.sp;
    const mx = mag.x,
      my = mag.y;
    const t = this.t;
    const BC = this.BC,
      BOFF = this.BOFF,
      BSH = this.BSH;
    const bTop = this.BTOP;
    const L = this.L;

    // (a) 新しい突起の芽を探す
    const b0 = this.bCenter;
    let attempts = 0;
    if (b0 > BSH) {
      // b=BSH になる半径の概算
      const q = Math.pow(b0 / BSH, 2 / 3) - 1;
      const rs = dd * Math.sqrt(Math.max(0, q)) * 0.9 + 0.02;
      attempts = 40;
      for (let n = 0; n < attempts; n++) {
        let cx, cy;
        if (this.ns === 0 || this.rand() < 0.25) {
          if (this.ns === 0 && n === 0) {
            cx = mx;
            cy = my;
          } else {
            const ang = this.rand() * Math.PI * 2;
            const rr = Math.sqrt(this.rand()) * rs;
            cx = mx + Math.cos(ang) * (rr + L * 1.2);
            cy = my + Math.sin(ang) * rr;
          }
        } else {
          // 既存の突起の隣に生やす（結晶のように外へ広がる）
          const s = (this.rand() * this.ns) | 0;
          const ang = this.rand() * Math.PI * 2;
          const d = sp[s] * (1.0 + this.rand() * 0.06);
          cx = px[s] + Math.cos(ang) * d;
          cy = py[s] + Math.sin(ang) * d;
        }
        const rr2 = cx * cx + cy * cy;
        if (rr2 > 0.9 * 0.9) continue;
        const b = this.field(cx - mx, cy - my, dd);
        if (b < BSH) continue;
        const spl = this.SP0 * (1 - 0.14 * sat((b - 1) / 2));
        const lim2 = spl * 0.86 * (spl * 0.86);
        let ok = true;
        for (let s = 0; s < this.ns; s++) {
          const ex = px[s] - cx,
            ey = py[s] - cy;
          if (ex * ex + ey * ey < lim2) {
            ok = false;
            break;
          }
        }
        if (ok) this.addSpike(cx, cy);
      }
    }

    // (b) 磁場・目標の高さ・間隔
    let agit = 0,
      nEr = 0;
    for (let i = 0; i < this.ns; i++) {
      const b = this.field(px[i] - mx, py[i] - my, dd);
      bb[i] = b;
      sp[i] = this.SP0 * (1 - 0.14 * sat((b - 1) / 2));
    }

    // (c) 押し合い（近すぎる突起は離れ、六角形に並ぶ）
    for (let i = 0; i < this.ns; i++) {
      vx[i] = 0;
      vy[i] = 0;
    }
    const KR = 1.6;
    for (let i = 0; i < this.ns; i++) {
      const xi = px[i],
        yi = py[i],
        si = sp[i];
      for (let j = i + 1; j < this.ns; j++) {
        const dx = px[j] - xi;
        if (dx > 0.12 || dx < -0.12) continue;
        const dy = py[j] - yi;
        if (dy > 0.12 || dy < -0.12) continue;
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

    // (d) 磁石の動きについていく・中心へ少し寄る・高さの変化
    const mvx = mag.vx,
      mvy = mag.vy;
    const kT = 1 - Math.exp(-dt * 10);
    for (let i = this.ns - 1; i >= 0; i--) {
      const b = bb[i];
      // 棒磁石の軸（線分）上で一番近い点からのずれ
      let dx = px[i] - mx;
      const dy = py[i] - my;
      dx = dx > L ? dx - L : dx < -L ? dx + L : 0;
      const rho = Math.sqrt(dx * dx + dy * dy) + 1e-6;
      const follow = sat((b - 0.5) / 1.6) * 0.85;
      let ux = vx[i] + mvx * follow - (dx / rho) * 0.05 * sat(b / 2);
      let uy = vy[i] + mvy * follow - (dy / rho) * 0.05 * sat(b / 2);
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
      } else if (er[i] && b < BOFF) {
        er[i] = 0;
        this.collapses++;
        this.drop(nx, ny, 0.0018 * Math.min(1, a[i] * 1.5), 0.05);
      }
      let aT;
      if (er[i]) {
        aT = 0.16 + 0.84 * Math.pow(sat((b - BOFF) / (bTop - BOFF)), 0.8);
        nEr++;
      } else {
        // 臨界の手前では高さゼロの見えない「芽」。並び方だけ先に整えておき、
        // 臨界を超えた瞬間にその場所から一斉に立ち上がる。
        aT = 0;
        if (b > BSH) agit += 1;
      }
      // 高さはばねのように追いかける（立ち上がりで少し行き過ぎて、ぴょこっと揺れる）
      const ai = a[i];
      const kk = er[i] ? 150 : 110,
        cc = er[i] ? 13 : 21;
      let av = this.av[i] + ((aT - ai) * kk - this.av[i] * cc) * dt;
      let an = ai + av * dt;
      if (an < 0) {
        an = 0;
        av = 0;
      }
      a[i] = an;
      this.av[i] = av;
      this.hs[i] = this.HS * an;

      // 磁力線に沿って先端が磁石のほうへ傾く（ばねで少し遅れて揺れる）
      const lean = (0.75 * rho * dd) / (dd * dd + rho * rho);
      const tgx = (-dx / rho) * lean * this.hs[i] - ux * 0.02 * a[i];
      const tgy = (-dy / rho) * lean * this.hs[i] - uy * 0.02 * a[i];
      this.tvx[i] += ((tgx - this.tx[i]) * 140 - this.tvx[i] * 14) * dt;
      this.tvy[i] += ((tgy - this.ty[i]) * 140 - this.tvy[i] * 14) * dt;
      this.tx[i] += this.tvx[i] * dt;
      this.ty[i] += this.tvy[i] * dt;
      void kT;

      if (aT === 0 && b < BSH * 0.9 && a[i] < 0.003 && Math.abs(this.av[i]) < 0.05) this.removeSpike(i);
    }
    this.erupted = nEr;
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
    const bx = this.box || (this.box = { on: false, x0: 0, x1: 0, y0: 0, y1: 0 });
    bx.on = x1 > x0;
    bx.x0 = x0 - 0.08;
    bx.x1 = x1 + 0.08;
    bx.y0 = y0 - 0.5;
    bx.y1 = y1 + 0.06;

    // (e) ざわざわ：臨界の手前で液面が細かく震える
    const lvl0 = sat((b0 - BSH) / (BC - BSH));
    const quiet = 1 - sat((nEr - 8) / 30);
    this.agitation = lvl0 * quiet;
    if (b0 > BSH) {
      const q = Math.pow(b0 / BSH, 2 / 3) - 1;
      const rs = dd * Math.sqrt(Math.max(0, q)) + 0.03;
      let nDrops = this.agitation * 30 * dt + (nEr > 0 ? 5 * dt : 0);
      while (nDrops > 0) {
        if (nDrops < 1 && this.rand() > nDrops) break;
        nDrops -= 1;
        const ang = this.rand() * Math.PI * 2;
        const rr = Math.sqrt(this.rand()) * rs;
        const x = mx + Math.cos(ang) * (rr + L),
          y = my + Math.sin(ang) * rr;
        if (x * x + y * y > 0.9) continue;
        // 大きくゆるやかなうねり（小さな丸い粒にならないように）
        this.drop(x, y, (this.rand() - 0.5) * 0.0024, 0.07 + this.rand() * 0.05);
      }
    }
    void agit;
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
      const cx = this.px[s],
        cy = this.py[s];
      const rs = this.sp[s] * 0.64;
      const irs2 = 1 / (rs * rs);
      const tx = this.tx[s],
        ty = this.ty[s];
      const tl = Math.sqrt(tx * tx + ty * ty);
      const bx = cx + tx * 0.4,
        by = cy + ty * 0.4;
      const br = rs + tl * 0.6 + this.CELL;
      const i0 = Math.max(1, Math.floor((bx - br + EXT) * INV)),
        i1 = Math.min(N - 2, Math.ceil((bx + br + EXT) * INV));
      const j0 = Math.max(1, Math.floor((by - br + EXT) * INV)),
        j1 = Math.min(N - 2, Math.ceil((by + br + EXT) * INV));
      for (let j = j0; j <= j1; j++) {
        const dy = xs[j] - cy;
        const row = j * N;
        for (let i = i0; i <= i1; i++) {
          const dx = xs[i] - cx;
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
          S[q] += hs * z;
          const gk = hs * dprof[fi] * irs2;
          SGX[q] += gk * ex;
          SGY[q] += gk * ey;
        }
      }
    }
  };

  Sim.prototype.compose = function () {
    const N = this.N,
      H = this.H,
      M = this.M,
      S = this.S,
      W = this.W,
      P = this.P,
      men = this.men,
      wfade = this.wfade,
      inside = this.inside;
    const vc = this.vol;
    let sum = 0,
      hmax = 0;
    const edge = 0.014;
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
        HG[o + 3] = edgeZ[q] || S[q] > 0.0006 || (gx < 0 ? -gx : gx) + (gy < 0 ? -gy : gy) > 0.05 ? 1 : 0;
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
})();
