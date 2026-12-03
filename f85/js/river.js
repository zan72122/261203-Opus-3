'use strict';
// 川と湖の描画（上から見たとき・テクスチャ作成の両方で使う）
(function () {
  const U = F85.U, W = F85.W;
  const Rv = {};
  F85.Rv = Rv;

  const C = {
    edge: U.hex('#8a8862'), sh: U.hex('#5e7a62'), dp: U.hex('#35564f'),
    medge: U.hex('#9c8a62'), msh: U.hex('#8a7752'), mdp: U.hex('#6f5f43'),
    ledge: U.hex('#5e7a64'), lsh: U.hex('#3f6070'), ldp: U.hex('#27445a'),
    sand: U.hex('#c9b68c'), veg: U.hex('#6f8a46'), mud: U.hex('#5d5238'), wet: U.hex('#34402a'),
    flood: U.hex('#8d7c55'),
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
    while (zU < W.iD && p.s[zU] - p.s[W.iU] < W.SEAL + 50) zU++;
    while (zD > W.iU && p.s[W.iD] - p.s[zD] < W.SEAL + 50) zD--;
    G.plug = linePath(p, W.iU, zU);
    G.plug2 = linePath(p, zD, W.iD);
    G.cache.clear();
  }
  Rv.invalidate = function () { geomVer = -2; };

  Rv.width = (st) => W.W0 + W.WFLOOD * st.W;

  // 帯（川の各層）を作る：f=川幅に掛ける係数, ex=足す幅, deep=深み側へずらす
  function layer(name, w, bw, c, f, ex, deep) {
    const key = name + '|' + w.toFixed(2) + '|' + bw.toFixed(2) + '|' + c.toFixed(3);
    let L = G.cache.get(key);
    if (L) return L;
    const p = W.cur, S = W.S;
    const ox = deep ? G.ox : null, oy = deep ? G.oy : null;
    const hl = (i) => (w * f * W.kl[i] + ex) / 2, hr = (i) => (w * f * W.kr[i] + ex) / 2;
    L = { A: ribbon(p, 0, W.iU, hl, hr, ox, oy), B: ribbon(p, W.iD, p.n - 1, hl, hr, ox, oy) };
    if (c > 0.001) {
      const tl = (i) => hl(i) * W.taper(i, c), tr = (i) => hr(i) * W.taper(i, c);
      L.L = ribbon(p, W.iU, W.iD, tl, tr, ox, oy);
    } else L.L = ribbon(p, W.iU, W.iD, hl, hr, ox, oy);
    if (bw > 0) {
      const sh = (i) => (bw * f + ex * U.clamp(bw / 20, 0, 1)) / 2 * (0.94 + 0.06 * Math.sin(i * 0.4));
      L.S = ribbon(S, 0, S.n - 1, sh, sh, deep ? G.sx : null, deep ? G.sy : null);
    }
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
      g.fill(Ly.A); g.fill(Ly.B);
      if (Ly.S) g.fill(Ly.S);
      if (lakeStyle) g.fillStyle = lakeStyle;
      g.fill(Ly.L);
      g.globalAlpha = 1;
    };
    // 0) 氾濫：野原にあふれた濁り水
    if (st.W > 0.02) {
      g.strokeStyle = U.css(C.flood);
      for (const [ex, a] of [[22 + 80 * st.W, 0.22], [12 + 44 * st.W, 0.3]]) {
        g.globalAlpha = a * st.W;
        g.lineWidth = w + ex;
        g.stroke(G.A); g.stroke(G.B); g.stroke(G.L);
        if (bw > 0) { g.lineWidth = bw + ex; g.stroke(G.S); }
      }
      g.globalAlpha = 1;
    }
    // 1) 岸（湿った土と影）
    fillL(layer('wet', w, bw, c, 1, 10, false), U.css(C.wet), 0.35);
    fillL(layer('mud', w, bw, c, 1, 3, false), U.css(C.mud), 0.55);
    // 2) 砂州
    g.fillStyle = U.css(C.sand);
    g.fill(G.bars);
    // 3) 栓：砂がたまり、やがて草が生える
    if (lakeMode) {
      const col = U.mixc(C.sand, C.veg, st.veg);
      g.strokeStyle = U.css(col, Math.min(1, c * 1.6));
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
    const le = U.mixc(re, C.ledge, cl), ls = U.mixc(rs, C.lsh, cl), ld = U.mixc(rd, C.ldp, cl);
    fillL(layer('w0', w, bw, c, 1, 0, false), U.css(re), 1, U.css(le));
    fillL(layer('w1', w, bw, c, 0.8, 0, false), U.css(rs), 1, U.css(ls));
    fillL(layer('w2', w, bw, c, 0.5, 0, true), U.css(rd), 0.7, U.css(ld));
    fillL(layer('w3', w, bw, c, 0.26, 0, true), U.css(rd), 0.5, U.css(ld));
    const lakeRib = lakeMode ? layer('w0', w, bw, c, 1, 0, false).L : null;
    // 岸の影：水面を少しずらして重ならない所を暗く
    {
      const a = layer('w0', w, bw, c, 1, 0, false);
      const all = new Path2D();
      all.addPath(a.A); all.addPath(a.B); all.addPath(a.L); if (a.S) all.addPath(a.S);
      g.save();
      g.clip(all);
      const sh = new Path2D();
      sh.rect(-4000, -4000, 9000, 9000);
      sh.addPath(all, new DOMMatrix([1, 0, 0, 1, 2.6, -4]));
      g.fillStyle = 'rgba(15,28,18,0.32)';
      g.fill(sh, 'evenodd');
      const hi = new Path2D();
      hi.rect(-4000, -4000, 9000, 9000);
      hi.addPath(all, new DOMMatrix([1, 0, 0, 1, -1.2, 1.8]));
      g.fillStyle = 'rgba(225,230,200,0.22)';
      g.fill(hi, 'evenodd');
      g.restore();
    }
    // テクスチャ用：水面をくりぬいて空の映り込みを見せる
    if (opt && opt.tex) {
      g.globalCompositeOperation = 'destination-out';
      const a = layer('w1', w, bw, c, 0.9, 0, false);
      g.fillStyle = '#000';
      g.globalAlpha = 0.4;
      g.fill(a.A); g.fill(a.B); if (a.S) g.fill(a.S);
      g.globalAlpha = 0.7;
      g.fill(layer('w0', w, bw, c, 1, -1, false).L);
      g.globalAlpha = 1;
      g.fill(layer('w1', w, bw, c, 0.86, -2, false).L);
      g.globalCompositeOperation = 'source-over';
    }
    return lakeRib;
  };

  // 近道のすじに沿って、細い水の流れがあらわれる
  function drawRivulets(g, st, w) {
    const S = W.S;
    const t = performance.now() / 1000;
    g.strokeStyle = U.css(U.mixc(C.edge, C.medge, st.mud), Math.min(1, st.riv * 1.4));
    for (const [off, ph, wd] of [[-9, 0.3, 3.0], [1, 1.7, 4.4], [10, 3.1, 2.4]]) {
      g.lineWidth = wd * (0.35 + st.riv);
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
