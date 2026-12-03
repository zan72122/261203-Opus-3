'use strict';
// 川と湖の描画（上から見たとき・テクスチャ作成の両方で使う）
(function () {
  const U = F85.U, W = F85.W;
  const Rv = {};
  F85.Rv = Rv;

  const C = {
    edge: U.hex('#8a8862'), sh: U.hex('#5e7a62'), dp: U.hex('#35564f'),
    medge: U.hex('#ad9466'), msh: U.hex('#9d7f50'), mdp: U.hex('#86683f'),
    ledge: U.hex('#5e7a64'), lsh: U.hex('#3f6070'), ldp: U.hex('#27445a'),
    sand: U.hex('#c9b68c'), silt: U.hex('#9d9670'), veg: U.hex('#6b8442'), mud: U.hex('#5d5238'), wet: U.hex('#34402a'),
    flood: U.hex('#9a8a60'),
  };
  Rv.C = C;

  let geomVer = -1;
  const G = { cache: new Map() };

  function linePath(p, i0, i1) {
    const ph = new Path2D();
    ph.moveTo(p.x[i0], p.y[i0]);
    for (let i = i0 + 1; i <= i1; i++) ph.lineTo(p.x[i], p.y[i]);
    return ph;
  }
  // 中心線のまわりの帯（左右で幅が違ってよい）
  function ribbon(p, i0, i1, hl, hr, ox, oy) {
    const ph = new Path2D();
    for (let i = i0; i <= i1; i++) {
      const h = hl(i);
      const cx = p.x[i] + (ox ? ox[i] : 0), cy = p.y[i] + (oy ? oy[i] : 0);
      if (i === i0) ph.moveTo(cx + p.nx[i] * h, cy + p.ny[i] * h);
      else ph.lineTo(cx + p.nx[i] * h, cy + p.ny[i] * h);
    }
    for (let i = i1; i >= i0; i--) {
      const h = hr(i);
      const cx = p.x[i] + (ox ? ox[i] : 0), cy = p.y[i] + (oy ? oy[i] : 0);
      ph.lineTo(cx - p.nx[i] * h, cy - p.ny[i] * h);
    }
    ph.closePath();
    return ph;
  }
  Rv.ribbon = ribbon;

  // 深いところ（外側のカーブ寄り）へのずれ
  function deepOffset(p) {
    const ox = new Float32Array(p.n), oy = new Float32Array(p.n);
    for (let i = 0; i < p.n; i++) {
      let k = 0, m = 0;
      for (let j = Math.max(0, i - 6); j <= Math.min(p.n - 1, i + 6); j++) { k += p.k[j]; m++; }
      k /= m;
      const o = -Math.sign(k) * Math.min(1, Math.abs(k) * 90) * W.W0 * 0.17;
      ox[i] = p.nx[i] * o; oy[i] = p.ny[i] * o;
    }
    return [ox, oy];
  }

  // 内側のカーブの砂州
  function bars(p, i0, i1) {
    const ph = new Path2D();
    const n = p.n;
    const bw = new Float32Array(n), sg = new Int8Array(n);
    for (let i = i0; i <= i1; i++) {
      let k = 0, m = 0;
      for (let j = Math.max(0, i - 8); j <= Math.min(n - 1, i + 8); j++) { k += p.k[j]; m++; }
      k /= m;
      bw[i] = U.clamp((Math.abs(k) - 1 / 330) * 4200, 0, 24);
      sg[i] = k > 0 ? 1 : -1;
    }
    let i = i0;
    while (i <= i1) {
      if (bw[i] < 1.5) { i++; continue; }
      const s = sg[i];
      let j = i;
      while (j + 1 <= i1 && bw[j + 1] >= 1.5 && sg[j + 1] === s) j++;
      if (j - i > 6) {
        const kk = s > 0 ? W.kl : W.kr;
        const hw0 = W.W0 / 2 - 7;
        ph.moveTo(p.x[i] + p.nx[i] * s * hw0, p.y[i] + p.ny[i] * s * hw0);
        for (let q = i; q <= j; q++) {
          const o = (W.W0 * kk[q]) / 2 + bw[q] * (0.75 + 0.25 * Math.sin(q * 0.31));
          ph.lineTo(p.x[q] + p.nx[q] * s * o, p.y[q] + p.ny[q] * s * o);
        }
        for (let q = j; q >= i; q--) ph.lineTo(p.x[q] + p.nx[q] * s * hw0, p.y[q] + p.ny[q] * s * hw0);
        ph.closePath();
      }
      i = j + 1;
    }
    return ph;
  }

  function rebuild() {
    const p = W.cur, S = W.S;
    G.A = linePath(p, 0, W.iU);
    G.B = linePath(p, W.iD, p.n - 1);
    G.L = linePath(p, W.iU, W.iD);
    G.S = linePath(S, 0, S.n - 1);
    const [ox, oy] = deepOffset(p);
    G.ox = ox; G.oy = oy;
    const [sx, sy] = deepOffset(S);
    G.sx = sx; G.sy = sy;
    G.bars = bars(p, 0, p.n - 1);
    let zU = W.iU, zD = W.iD;
    const pl = W.SEAL + W.SEALR * 0.62;
    while (zU < W.iD && p.s[zU] - p.s[W.iU] < pl) zU++;
    while (zD > W.iU && p.s[W.iD] - p.s[zD] < pl) zD--;
    G.plug = linePath(p, W.iU, zU);
    G.plug2 = linePath(p, zD, W.iD);
    G.cache.clear();
  }
  Rv.invalidate = function () { geomVer = -2; };

  Rv.width = (st) => W.W0 + W.WFLOOD * Math.min(1, st.W);

  // さざなみタイル（明暗のまだら・透明）
  Rv.initPattern = function (g) {
    const N = 128, c = U.canvas(N, N), x = c.getContext('2d');
    const img = x.createImageData(N, N), d = img.data;
    const n1 = U.makeNoise(41, 16), n2 = U.makeNoise(42, 32);
    for (let y = 0; y < N; y++) for (let i = 0; i < N; i++) {
      const v = n1((i / N) * 16, (y / N) * 16) * 0.6 + n2((i / N) * 32, (y / N) * 32) * 0.4;
      const k = (y * N + i) * 4;
      const l = v > 0.5 ? 255 : 0;
      d[k] = l; d[k + 1] = l; d[k + 2] = l; d[k + 3] = Math.min(255, Math.abs(v - 0.5) * 2 * 70);
    }
    x.putImageData(img, 0, 0);
    Rv.wpat = g.createPattern(c, 'repeat');
  };

  // 帯（川の各層）を作る：f=川幅に掛ける係数, ex=足す幅, deep=深み側へずらす
  function layer(name, w, bw, c, f, ex, deep) {
    const key = name + '|' + w.toFixed(2) + '|' + bw.toFixed(2) + '|' + c.toFixed(3);
    let L = G.cache.get(key);
    if (L) return L;
    const p = W.cur, S = W.S;
    const ox = deep ? G.ox : null, oy = deep ? G.oy : null;
    const hl = (i) => (w * f * W.kl[i] + ex) / 2, hr = (i) => (w * f * W.kr[i] + ex) / 2;
    if (name === 'full') {
      L = { F: ribbon(p, 0, p.n - 1, hl, hr) };
      G.cache.set(key, L);
      return L;
    }
    if (name === 'post') {
      const R = W.getPostRoute(), nU = W.iU, nS = W.S.n;
      const map = (i) => (i <= nU ? i : i < nU + nS - 1 ? -1 : i - nU - nS + 1 + W.iD);
      const fl = (i) => { const j = map(i); return j < 0 ? w / 2 : (w * W.kl[j]) / 2; };
      const fr = (i) => { const j = map(i); return j < 0 ? w / 2 : (w * W.kr[j]) / 2; };
      L = { P: ribbon(R, 0, R.n - 1, fl, fr) };
      G.cache.set(key, L);
      return L;
    }
    L = { A: ribbon(p, 0, W.iU, hl, hr, ox, oy), B: ribbon(p, W.iD, p.n - 1, hl, hr, ox, oy) };
    if (c > 0.001) {
      const tl = (i) => hl(i) * W.taper(i, c), tr = (i) => hr(i) * W.taper(i, c);
      L.L = ribbon(p, W.iU, W.iD, tl, tr, ox, oy);
    } else L.L = ribbon(p, W.iU, W.iD, hl, hr, ox, oy);
    if (bw > 0) {
      const sh = (i) => (bw * f + ex * U.clamp(bw / 20, 0, 1)) / 2 * (0.94 + 0.06 * Math.sin(i * 0.4));
      L.S = ribbon(S, 0, S.n - 1, sh, sh, deep ? G.sx : null, deep ? G.sy : null);
    }
    L.M = new Path2D(); L.M.addPath(L.A); L.M.addPath(L.B); if (L.S) L.M.addPath(L.S);
    L.all = new Path2D(); L.all.addPath(L.M); L.all.addPath(L.L);
    if (G.cache.size > 80) G.cache.clear();
    G.cache.set(key, L);
    return L;
  }

  // st: {W, b, c, calm, veg, mud, riv}
  Rv.draw = function (g, st, opt) {
    if (geomVer !== W.lastE) { rebuild(); geomVer = W.lastE; }
    const w = Rv.width(st);
    const bw = st.b > 0.001 ? U.lerp(3, w, U.smooth(0, 1, st.b)) : 0; // 近道の幅
    const c = st.c;
    const lakeMode = c > 0.001;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    const fillL = (Ly, style, alpha, lakeStyle) => {
      g.globalAlpha = alpha === undefined ? 1 : alpha;
      g.fillStyle = style;
      if (lakeStyle) { g.fill(Ly.M); g.fillStyle = lakeStyle; g.fill(Ly.L); }
      else g.fill(Ly.all);
      g.globalAlpha = 1;
    };
    // 0) 氾濫：野原にあふれた濁り水
    if (st.W > 0.02) {
      g.strokeStyle = U.css(C.flood);
      for (const [ex, a] of [[20 + 96 * st.W, 0.1], [16 + 72 * st.W, 0.12], [12 + 50 * st.W, 0.14], [8 + 30 * st.W, 0.16]]) {
        g.globalAlpha = a * st.W;
        g.lineWidth = w + ex;
        g.beginPath();
        const p = W.cur;
        g.moveTo(p.x[0], p.y[0]);
        for (let i = 2; i < p.n; i += 2) g.lineTo(p.x[i], p.y[i]);
        g.stroke();
        if (bw > 0) { g.lineWidth = bw + ex; g.stroke(G.S); }
      }
      g.globalAlpha = 1;
    }
    // 1) 岸（湿った土）
    const bankA = 1 - 0.85 * st.W;
    fillL(layer('wet', w, bw, c, 1, 10, false), U.css(C.wet), 0.35 * bankA);
    fillL(layer('mud', w, bw, c, 1, 3, false), U.css(C.mud), 0.55 * bankA);
    // 2) 砂州
    g.fillStyle = U.css(C.sand);
    g.fill(G.bars);
    // 3) 栓：砂がたまり、やがて草が生える
    if (lakeMode) {
      const col = U.mixc(C.silt, C.veg, st.veg);
      g.strokeStyle = U.css(col, Math.min(0.9, c * 1.4));
      g.lineWidth = w * 1.05 + 6;
      g.stroke(G.plug); g.stroke(G.plug2);
      if (st.veg > 0) {
        g.strokeStyle = U.css(U.mixc(C.veg, [80, 110, 50], 0.5), st.veg * 0.5);
        g.lineWidth = w * 0.6;
        g.stroke(G.plug); g.stroke(G.plug2);
      }
    }
    // 4) 首を越えて流れはじめる細い水すじ
    if (st.riv > 0.01) drawRivulets(g, st, w);
    // 5) 水
    const m = st.mud, cl = st.calm;
    const re = U.mixc(C.edge, C.medge, m), rs = U.mixc(C.sh, C.msh, m), rd = U.mixc(C.dp, C.mdp, m);
    let le = U.mixc(re, C.ledge, cl), ls = U.mixc(rs, C.lsh, cl), ld = U.mixc(rd, C.ldp, cl);
    // 湖の出来ばえ：にごり（茶色）・すきとおった深い青
    const lm = st.lmud || 0, dp = st.deep || 0;
    if (lm > 0.001) { le = U.mixc(le, [168, 140, 92], lm); ls = U.mixc(ls, [150, 118, 70], lm); ld = U.mixc(ld, [122, 92, 52], lm); }
    if (dp > 0.001) { ls = U.mixc(ls, [52, 104, 132], dp * 0.45); ld = U.mixc(ld, [22, 58, 96], dp * 0.5); }
    const lk = lakeMode;
    fillL(layer('w0', w, bw, c, 1, 0, false), U.css(re), 1, lk ? U.css(le) : null);
    fillL(layer('w1', w, bw, c, 0.8, 0, false), U.css(rs), 1, lk ? U.css(ls) : null);
    fillL(layer('w2', w, bw, c, 0.5, 0, true), U.css(U.mixc(rs, rd, 0.7)), 1, lk ? U.css(U.mixc(ls, ld, 0.7)) : null);
    fillL(layer('w3', w, bw, c, 0.26, 0, true), U.css(U.mixc(rs, rd, 0.85)), 1, lk ? U.css(U.mixc(ls, ld, 0.88)) : null);
    const top = layer('w0', w, bw, c, 1, 0, false);
    const lakeRib = lakeMode ? top.L : null;
    // 空の映り（水面のつや）
    if (!(opt && opt.tex)) {
      const sheen = layer('w2', w, bw, c, 0.5, 0, true);
      g.globalAlpha = (0.1 - 0.04 * st.mud) * (1 - 0.6 * (st.lmud || 0));
      g.fillStyle = st.mud > 0.5 ? 'rgb(225,212,180)' : 'rgb(200,215,225)';
      g.fill(lakeMode ? sheen.M : sheen.all);
      g.globalAlpha = 1;
    }
    // 水面のさざなみの質感
    if (Rv.wpat && !(opt && opt.tex)) {
      const t = performance.now() / 1000;
      if (Rv.wpat.setTransform) Rv.wpat.setTransform(new DOMMatrix([0.5, 0, 0, 0.5, (t * 7) % 64, (t * 2) % 64]));
      g.globalAlpha = 0.28 * (1 - st.mud);
      g.fillStyle = Rv.wpat;
      g.fill(lakeMode ? top.M : top.all);
      if (lakeMode) { g.globalAlpha = 0.5 * (1 - st.calm); g.fill(top.L); }
      g.globalAlpha = 1;
    }
    // 岸の影：水面を少しずらして重ならない所を暗く（形がかんたんな時だけ）
    const sa = ((1 - U.smooth(0, 0.1, st.b)) + U.smooth(0.9, 1, c)) * (1 - st.W);
    if (sa > 0.01) {
      const groups = lakeMode ? [layer('post', w, 0, 0, 1, 0, false).P, top.L] : [layer('full', w, 0, 0, 1, 0, false).F];
      for (const grp of groups) {
        g.save();
        g.clip(grp);
        const sh = new Path2D();
        sh.rect(-4000, -4000, 9000, 9000);
        sh.addPath(grp, new DOMMatrix([1, 0, 0, 1, 2.6, -4]));
        g.fillStyle = `rgba(15,28,18,${(0.3 * sa).toFixed(3)})`;
        g.fill(sh, 'evenodd');
        const hi = new Path2D();
        hi.rect(-4000, -4000, 9000, 9000);
        hi.addPath(grp, new DOMMatrix([1, 0, 0, 1, -1.2, 1.8]));
        g.fillStyle = `rgba(225,230,200,${(0.16 * sa).toFixed(3)})`;
        g.fill(hi, 'evenodd');
        g.restore();
      }
    }
    // テクスチャ用：水面をくりぬいて空の映り込みを見せる
    if (opt && opt.tex) {
      g.globalCompositeOperation = 'destination-out';
      g.fillStyle = '#000';
      const lc = 1 - 0.62 * (st.lmud || 0); // にごった湖は空があまり映らない
      g.globalAlpha = 0.4;
      g.fill(layer('w1', w, bw, c, 0.9, 0, false).M);
      g.globalAlpha = 0.7 * lc;
      g.fill(layer('w0', w, bw, c, 1, -1, false).L);
      g.globalAlpha = lc;
      g.fill(layer('w1', w, bw, c, 0.86, -2, false).L);
      g.globalCompositeOperation = 'source-over';
    }
    return lakeRib;
  };

  // 近道のすじに沿って、細い水の流れがあらわれる
  function drawRivulets(g, st, w) {
    const S = W.SN;
    const t = performance.now() / 1000;
    g.strokeStyle = U.css(U.mixc(C.edge, C.medge, st.mud), Math.min(1, st.riv * 1.4));
    for (const [off, ph, wd] of [[-10, 0.3, 4.5], [1, 1.7, 7], [11, 3.1, 4]]) {
      g.lineWidth = wd * (0.3 + st.riv);
      g.beginPath();
      const i0 = Math.floor(S.n * 0.08), i1 = Math.ceil(S.n * 0.92);
      for (let i = i0; i <= i1; i += 2) {
        const u = i / S.n;
        const wig = Math.sin(u * 23 + ph) * 3 + Math.sin(u * 51 + ph * 2 + t * 0.5) * 1.5;
        const x = S.x[i] + S.nx[i] * (off + wig), y = S.y[i] + S.ny[i] * (off + wig);
        if (i === i0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.stroke();
    }
  }
})();
