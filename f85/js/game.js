'use strict';
// 遊びの中身：水の量・岸のけずれ・掘る・せき止め・あふれ・片付け・湖の出来ばえ・図鑑
(function () {
  const U = F85.U, W = F85.W;
  const Gm = {};
  F85.Gm = Gm;
  let rnd = U.rng((Date.now() & 0xffffff) >>> 0);

  // ---------- 調整値 ----------
  const K = {
    BASE: 0.3,        // ふだんの水位
    KIN: 0.0187,      // 雨 → 水位
    KOUT: 0.2,        // 水が引く速さ
    FLOOD: 0.92,      // これを越えるとあふれる
    ERO: 0.36,        // 首のけずれる速さ
    ERO0: 0.42,       // けずれはじめる水位
    GREAT: 0.72,      // 近道が切れたときの水位：大成功
    OK: 0.5,          //                         ふつう（これ未満はいまいち）
    DIG_NECK: 0.07, DIG_CHUTE: 0.1, DIG_HOLE: 0.36,
    STONE: 0.22, BURST: 1.75,
  };
  Gm.K = K;

  // 図鑑（見つけた結果）。文字なしのバッジで表示する
  Gm.IDS = ['great', 'good', 'meh', 'muddy', 'bowl', 'sliver', 'straight', 'dampond', 'sidepond', 'fixed', 'burst', 'washed', 'fast'];
  const KEY = 'f85.album.v1';
  Gm.album = new Set();
  try {
    const a = JSON.parse(localStorage.getItem(KEY) || '[]');
    for (const id of a) if (Gm.IDS.includes(id)) Gm.album.add(id);
  } catch (e) { /* 保存できなくても遊べる */ }
  Gm.discover = function (id) {
    if (Gm.found.has(id)) return;
    Gm.found.add(id);
    const isNew = !Gm.album.has(id);
    Gm.album.add(id);
    Gm.toasts.push({ id, t: 0, isNew });
    try { localStorage.setItem(KEY, JSON.stringify([...Gm.album])); } catch (e) { /* なし */ }
    if (F85.A) F85.A.badge(isNew);
    log('found', id);
  };

  function log(...a) { if (F85.LOG) console.log('[f85]', (F85.getTau ? F85.getTau() : 0).toFixed(2), ...a); }
  Gm.log = log;

  // ---------- あふれた水たまりの場所（起動時に一度だけ） ----------
  let spots = [];
  Gm.init = function () {
    const r = U.rng(4242);
    const b = W.base;
    spots = [];
    for (let i = 6; i < b.n; i += 19) {
      for (const sd of [-1, 1]) {
        const o = sd * (W.W0 / 2 + 52 + r() * 46);
        const x = b.x[i] + b.nx[i] * o, y = b.y[i] + b.ny[i] * o;
        if (x < -120 || x > 1720 || y < -80 || y > 1140) continue;
        if (W.riverDist(x, y) < W.W0 / 2 + 40) continue;
        if (W.distTo(W.chutes.mid, x, y, 2) < 40 || W.distTo(W.chutes.corner, x, y, 2) < 40) continue;
        let close = false;
        for (const s of spots) if ((s.x - x) ** 2 + (s.y - y) ** 2 < 82 * 82) { close = true; break; }
        if (close) continue;
        const rad = [];
        for (let k = 0; k < 10; k++) rad.push(0.72 + r() * 0.5);
        spots.push({ x, y, rMax: 42 + r() * 34, rad, rot: r() * 6.28, d: Math.hypot(x - 800, y - 520) });
      }
    }
    Gm.reset();
  };

  Gm.reset = function () {
    rnd = U.rng(((Date.now() * 7) & 0xffffff) >>> 0);
    Object.assign(Gm, {
      wl: K.BASE, E: 0, digNeck: 0, digs: { mid: 0, corner: 0 },
      phase: 'meander', b: 0, bRate: 0.3, c: 0, calm: 0, veg: 0, mud: 0, lmud: 0, deep: 0, riv: 0,
      breachWl: 0, floodMax: 0, flood: 0, floodOn: false, grade: null, kind: null, lakeT: -1, breachT: -1,
      sunT: 0, sunGlow: 0, sunHot: 0, quietUntil: 0, clearAt: -1, loopDamAtBreach: false,
      dams: [], ponds: [], holes: [], bits: [], blooms: [], waves: [], ducks: [], lilies: [], reeds: [],
      found: new Set(), toasts: [], shovel: { x: W.neck.x - 6, y: W.neck.y + 12, t: 9, home: true }, washedN: 0,
    });
    Gm.puddles = spots.map((s) => ({ ...s, r: 0, stain: 0, drain: 0, bloom: false }));
    W.lakeK = 1;
    W.lastE = -1;
    W.setSite('neck');
    for (const t of W.trees) { t.fall = 0; t.gone = false; }
    if (F85.Rv) F85.Rv.invalidate();
  };

  // ---------- 便利 ----------
  const tmp = {};
  function nearestOn(p, x, y, stride) {
    let bd = 1e18, bi = 0;
    for (let i = 0; i < p.n; i += stride) {
      const d = (p.x[i] - x) ** 2 + (p.y[i] - y) ** 2;
      if (d < bd) { bd = d; bi = i; }
    }
    // まわりを細かく
    for (let i = Math.max(0, bi - stride); i <= Math.min(p.n - 1, bi + stride); i++) {
      const d = (p.x[i] - x) ** 2 + (p.y[i] - y) ** 2;
      if (d < bd) { bd = d; bi = i; }
    }
    return [bi, Math.sqrt(bd)];
  }
  Gm.nearestOn = nearestOn;
  function segOf(i) { return i < W.iU ? 'up' : i > W.iD ? 'down' : 'loop'; }
  Gm.width = () => W.W0 + W.WFLOOD * Math.min(1, Gm.stW());
  Gm.stW = () => U.clamp((Gm.wl - K.BASE) / 0.62, 0, 1.2);
  Gm.lakeOn = () => Gm.c > 0.25 && Gm.phase !== 'return';
  Gm.damPos = function (d, out) {
    const p = d.on === 'S' ? W.S : W.cur;
    const i = Math.min(d.i, p.n - 1);
    out.x = p.x[i]; out.y = p.y[i]; out.nx = p.nx[i]; out.ny = p.ny[i]; out.tx = p.tx[i]; out.ty = p.ty[i];
    return out;
  };

  // ---------- 触ったときの判定 ----------
  // 返り値：何に触ったか（長押しの続きに使う）
  Gm.classify = function (x, y) {
    const w = Gm.width();
    const ph = Gm.phase;
    // 水たまり
    for (const pd of Gm.puddles) if (pd.r > 10 && (pd.x - x) ** 2 + (pd.y - y) ** 2 < (pd.r * 1.05 + 8) ** 2) return { k: 'puddle', pd };
    // 水が引いたあとの泥：触ると片付いて花が咲く
    for (const pd of Gm.puddles) if (pd.stain > 0.15 && (pd.x - x) ** 2 + (pd.y - y) ** 2 < (pd.rMax * 0.95) ** 2) return { k: 'stain', pd };
    if (ph === 'lake') return F85.onWater(x, y) ? { k: 'lake' } : { k: 'field' };
    // 池
    for (const po of Gm.ponds) if (po.fill > 0.4 && po.kind !== 'straight' && Math.hypot(po.x - x, po.y - y) < po.r) return { k: 'pond', po };
    // 川（本流）
    const [ci, cd] = nearestOn(W.cur, x, y, 3);
    const inLoop = ci > W.iU && ci < W.iD;
    if (ph !== 'meander' && W.S && Gm.b > 0.35) {
      const [si, sd] = nearestOn(W.S, x, y, 2);
      if (sd < w * Math.max(0.3, Gm.b) / 2 + 6 && si > 4 && si < W.S.n - 5) return { k: 'river', on: 'S', i: si };
    }
    if (cd < w / 2 + 6) {
      if (inLoop && Gm.lakeOn()) return { k: 'lake' };
      return { k: 'river', on: 'cur', i: ci };
    }
    // 掘る：首・まんなか・すみ
    if (ph === 'meander') {
      if (Math.hypot(x - W.neck.x, y - (W.neck.y + 10)) < 72) return { k: 'dig', site: 'neck' };
      for (const s of ['mid', 'corner']) {
        const [, d] = nearestOn(W.chutes[s], x, y, 2);
        if (d < 46) return { k: 'dig', site: s };
      }
    }
    // 川べりの土：穴を掘る（水が入ってまるい池になる）
    if (cd > w / 2 + 6 && cd < w / 2 + 64 && Gm.holes.length < 5) {
      for (const h of Gm.holes) if (Math.hypot(h.x - x, h.y - y) < 36) return { k: 'hole', h };
      let bad = false;
      for (const po of Gm.ponds) if (Math.hypot(po.x - x, po.y - y) < po.r + 30) bad = true;
      if (!bad) return { k: 'hole', h: null, ci };
    }
    return { k: 'field' };
  };

  // ---------- 掘る ----------
  Gm.dig = function (site, x, y, amt) {
    const wet = Gm.wl > 0.85 || Gm.flood > 0.15;
    const f = wet ? 0.5 : 1; // ぬれていると泥がもどって掘りにくい
    if (site === 'neck') {
      Gm.E = Math.min(1, Gm.E + K.DIG_NECK * amt * f);
      Gm.digNeck = Math.min(1, Gm.digNeck + 0.12 * amt);
    } else {
      Gm.digs[site] = Math.min(1, Gm.digs[site] + K.DIG_CHUTE * amt * f);
    }
    spray(x, y, wet ? 'mud' : 'dirt', Math.round(6 * amt) + 2);
    Gm.shovel = { x, y, t: 0, home: false };
    return wet;
  };

  Gm.digHole = function (tg, x, y, amt) {
    let h = tg.h;
    if (!h) {
      h = { x, y, d: 0, r: 16, pond: null };
      Gm.holes.push(h);
      tg.h = h;
    }
    if (h.pond) return;
    h.d = Math.min(1, h.d + K.DIG_HOLE * amt);
    h.r = 14 + 16 * h.d;
    spray(h.x, h.y, 'dirt', Math.round(6 * amt) + 2);
    Gm.shovel = { x: h.x, y: h.y, t: 0, home: false };
    if (h.d >= 1) {
      const [ci] = nearestOn(W.cur, h.x, h.y, 3);
      h.pond = addPond('side', h.x, h.y, 30 + rnd() * 8, W.cur.x[ci], W.cur.y[ci]);
      log('hole connected');
      if (F85.A) F85.A.fill();
    }
  };

  function spray(x, y, kind, n) {
    for (let k = 0; k < n; k++) {
      const a = rnd() * Math.PI * 2, v = 18 + rnd() * 34;
      Gm.bits.push({ kind, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, z: 0, vz: 30 + rnd() * 40, r: 1.6 + rnd() * 2.2, life: 0.9 + rnd() * 0.4 });
    }
    if (Gm.bits.length > 160) Gm.bits.splice(0, Gm.bits.length - 160);
  }
  Gm.spray = spray;

  // ---------- 石を落とす（せき止め） ----------
  Gm.stone = function (tg, x, y, tau) {
    const p = tg.on === 'S' ? W.S : W.cur;
    let d = null;
    for (const q of Gm.dams) {
      if (q.on !== tg.on) continue;
      if (Math.abs(p.s[Math.min(q.i, p.n - 1)] - p.s[tg.i]) < 34) { d = q; break; }
    }
    if (!d) {
      if (Gm.dams.length >= 3) { const old = Gm.dams.shift(); washAll(old); }
      d = { on: tg.on, i: tg.i, h: 0, full: false, last: tau, stones: [], pond: null, seg: tg.on === 'S' ? 'cut' : segOf(tg.i), born: tau };
      Gm.dams.push(d);
    }
    d.h += K.STONE;
    d.last = tau;
    d.stones.push({ o: (rnd() * 2 - 1) * 0.85, r: 7 + rnd() * 2.6, drop: 0.25, sh: 0.75 + rnd() * 0.35 });
    if (F85.A) F85.A.plop(d.h);
    if (F85.addRipple) F85.addRipple(x, y, 6, 0.8, 0.6);
    if (d.h >= K.BURST) burst(d);
    return d;
  };

  function washAll(d) {
    Gm.damPos(d, tmp);
    for (let k = 0; k < d.stones.length; k++) washStone(d, tmp);
  }
  function washStone(d, pos) {
    const st = d.stones.pop();
    if (!st) return;
    const w = Gm.width();
    Gm.bits.push({ kind: 'stone', x: pos.x + pos.nx * st.o * w * 0.4, y: pos.y + pos.ny * st.o * w * 0.4, vx: pos.tx * 60, vy: pos.ty * 60, z: 0, vz: 0, r: st.r, life: 1.2, sh: st.sh });
  }

  function burst(d) {
    Gm.damPos(d, tmp);
    const w = Gm.width();
    for (const st of d.stones) {
      const a = Math.atan2(tmp.ty, tmp.tx) + (rnd() - 0.5) * 1.6;
      Gm.bits.push({ kind: 'stone', x: tmp.x + tmp.nx * st.o * w * 0.4, y: tmp.y + tmp.ny * st.o * w * 0.4, vx: Math.cos(a) * (70 + rnd() * 60), vy: Math.sin(a) * (70 + rnd() * 60), z: 0, vz: 50 + rnd() * 40, r: st.r, life: 1.4, sh: st.sh, fly: true });
    }
    spray(tmp.x, tmp.y, 'foam', 18);
    const p = d.on === 'S' ? W.S : W.cur;
    Gm.waves.push({ on: d.on, s: p.s[Math.min(d.i, p.n - 1)], life: 2.6 });
    Gm.dams.splice(Gm.dams.indexOf(d), 1);
    Gm.wl = Math.min(1.3, Gm.wl + 0.12);
    if (d.pond && d.pond.fill < 0.5) d.pond.dam = null;
    if (F85.A) F85.A.splash();
    Gm.discover('burst');
    log('burst');
  }

  // ---------- 池 ----------
  function addPond(kind, x, y, r, lx, ly) {
    const rad = [];
    for (let k = 0; k < 12; k++) rad.push(0.8 + rnd() * 0.35);
    const po = { kind, x, y, r, rad, rot: rnd() * 6.28, fill: 0, lx, ly, done: false };
    Gm.ponds.push(po);
    return po;
  }

  function damPond(d) {
    const p = W.cur;
    const w = Gm.width();
    let best = null, bs = -1;
    for (const back of [26, 40, 14]) {
      const j = Math.max(3, d.i - back);
      for (const sd of [-1, 1]) {
        const o = sd * (w / 2 + 68);
        const x = p.x[j] + p.nx[j] * o, y = p.y[j] + p.ny[j] * o;
        let sc = Math.min(W.riverDist(x, y), W.distTo(W.cur, x, y, 3));
        if (W.site !== 'neck') sc = Math.min(sc, W.distTo(W.S, x, y, 2));
        for (const po of Gm.ponds) sc = Math.min(sc, Math.hypot(po.x - x, po.y - y) - po.r);
        if (x < 20 || x > 1580 || y < 20 || y > 1060) sc -= 100;
        if (sc > bs) { bs = sc; best = [x, y, j]; }
      }
      if (bs > 62) break;
    }
    if (!best) return null;
    const [x, y, j] = best;
    const po = addPond('dam', x, y, Math.min(64, Math.max(34, bs - 6)) * (0.9 + rnd() * 0.15), p.x[j], p.y[j]);
    po.dam = d;
    return po;
  }

  // 近道をふさいで川がもどる：近道がまっすぐな池になる
  function returnRiver(d) {
    Gm.phase = 'return';
    Gm.kind = 'straight';
    const S = W.S;
    const po = { kind: 'straight', x: S.x[S.n >> 1], y: S.y[S.n >> 1], r: 60, fill: 0, done: false, path: S, i0: Math.floor(S.n * 0.2), i1: Math.ceil(S.n * 0.8) };
    Gm.ponds.push(po);
    d.ret = true;
    // もどってきた水が、輪のせきを押し流す
    for (let k = Gm.dams.length - 1; k >= 0; k--) {
      const q = Gm.dams[k];
      if (q.seg !== 'loop') continue;
      washAll(q);
      if (q.pond && q.pond.fill >= 0.5) q.pond.dam = null;
      Gm.dams.splice(k, 1);
    }
    if (F85.A) F85.A.thunk();
    log('return river');
  }

  // ---------- 太陽（雨をやめる・水たまりを乾かす） ----------
  Gm.sun = function (tau, hot) {
    Gm.sunT = 3;
    Gm.sunGlow = 1;
    if (hot) Gm.sunHot = Math.min(1, Gm.sunHot + 0.6);
    Gm.quietUntil = tau + 9;
    const cl = F85.sim.clouds;
    for (const c of cl) { c.out = true; c.blow = 1; }
    if (F85.A) F85.A.sun();
    log('sun');
  };

  // 水たまりをぬく
  Gm.drain = function (pd, amt) {
    pd.r = Math.max(0, pd.r - pd.rMax * 0.34 * amt);
    pd.drain = 1;
    spray(pd.x, pd.y, 'drop', 5);
    if (F85.A) F85.A.drain();
  };

  // 泥を片付ける：花が咲く
  Gm.clean = function (pd, x, y) {
    pd.stain = Math.max(0, pd.stain - 0.4);
    for (let k = 0; k < 7; k++) {
      const a = rnd() * Math.PI * 2, v = 10 + rnd() * 25;
      Gm.bits.push({ kind: 'flower', c: (k % 3), x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, z: 0, vz: 25 + rnd() * 25, r: 2 + rnd() * 1.6, life: 1.1 + rnd() * 0.5 });
    }
    if (pd.stain <= 0.02 && !pd.bloom) { pd.bloom = true; Gm.blooms.push({ x: pd.x, y: pd.y, r: pd.rMax * 0.6, t: 0, seed: (rnd() * 1000) | 0 }); }
    if (F85.A) F85.A.blip(1);
  };

  // ---------- 近道が切れる ----------
  function breach(site, tau) {
    if (site !== 'neck') {
      W.setSite(site);
      if (F85.Rv) F85.Rv.invalidate();
      for (const t of W.trees) if (t.cut === site && !t.gone) t.fall = Math.max(t.fall, 0.01);
    }
    Gm.phase = 'breach';
    Gm.breachT = tau;
    Gm.breachWl = Gm.wl;
    const wv = U.clamp((Gm.wl - K.BASE) / 0.6, 0, 1);
    Gm.bRate = 1 / (2.2 + 2.6 * (1 - wv));
    Gm.clearAt = tau + 1.6;
    Gm.loopDamAtBreach = Gm.dams.some((d) => d.full && d.seg === 'loop');
    if (Gm.loopDamAtBreach) Gm.discover('fast');
    if (F85.A) F85.A.whoosh();
    log('breach', site, 'wl', Gm.wl.toFixed(2));
  }

  function complete(tau) {
    Gm.phase = 'lake';
    Gm.lakeT = tau;
    let g;
    if (Gm.kind === 'straight') g = 'straight';
    else if (Gm.floodMax > 0.16) g = 'muddy';
    else if (Gm.breachWl >= K.GREAT) g = 'great';
    else if (Gm.breachWl >= K.OK) g = 'good';
    else g = 'meh';
    Gm.grade = g;
    Gm.discover(g);
    if (g !== 'straight' && W.site === 'mid') Gm.discover('bowl');
    if (g !== 'straight' && W.site === 'corner') Gm.discover('sliver');
    // 出来ばえの飾り
    if (g === 'great') { makeLilies(16); makeDucks(3); }
    if (g === 'good') makeLilies(5);
    if (g === 'meh' || g === 'muddy') makeReeds(g === 'meh' ? 26 : 14);
    if (F85.A) F85.A.chime(g);
    log('complete', g, W.site, 'breachWl', Gm.breachWl.toFixed(2), 'floodMax', Gm.floodMax.toFixed(2));
  }

  function lakePoint(minTaper, latF) {
    const p = W.cur;
    for (let tries = 0; tries < 40; tries++) {
      const i = W.iU + ((rnd() * (W.iD - W.iU)) | 0);
      if (W.taper(i, 1) < minTaper) continue;
      const o = (rnd() * 2 - 1) * W.W0 * 0.5 * latF * W.lakeK;
      return { i, o, x: p.x[i] + p.nx[i] * o, y: p.y[i] + p.ny[i] * o };
    }
    return null;
  }
  function makeLilies(n) {
    Gm.lilies = [];
    for (let k = 0; k < n; k++) {
      const q = lakePoint(0.8, 0.75);
      if (!q) continue;
      const m = 1 + ((rnd() * 3) | 0);
      for (let j = 0; j < m; j++) {
        Gm.lilies.push({ x: q.x + (rnd() - 0.5) * 14, y: q.y + (rnd() - 0.5) * 14, r: 4.2 + rnd() * 2.8, a: rnd() * 6.28, fl: rnd() < 0.35, d: k * 0.25 + rnd() });
      }
    }
  }
  function makeReeds(n) {
    Gm.reeds = [];
    const p = W.cur;
    for (let k = 0; k < n; k++) {
      const i = W.iU + ((rnd() * (W.iD - W.iU)) | 0);
      const tp = W.taper(i, 1);
      if (tp < 0.2) continue;
      const sd = rnd() < 0.5 ? -1 : 1;
      const o = sd * (W.W0 * 0.5 * W.lakeK * tp - 2 - rnd() * 4);
      Gm.reeds.push({ x: p.x[i] + p.nx[i] * o, y: p.y[i] + p.ny[i] * o, n: 4 + ((rnd() * 5) | 0), s: rnd() * 100, d: rnd() * 2 });
    }
  }
  function makeDucks(n) {
    Gm.ducks = [];
    for (let k = 0; k < n; k++) {
      Gm.ducks.push({ u: 0.3 + rnd() * 0.4, v: (rnd() < 0.5 ? -1 : 1) * (0.006 + rnd() * 0.005), o: (rnd() - 0.5) * 0.4, d: 2 + k * 1.6, kid: k > 0 && rnd() < 0.6 });
    }
  }

  // ---------- 毎フレーム ----------
  Gm.update = function (dt, tau, clouds) {
    const ph = Gm.phase;
    // 雨の強さ
    let R = 0;
    for (const c of clouds) R += c.a * c.s * (c.heavy || 1);
    Gm.R = R;
    let base = K.BASE - 0.1 * Gm.sunHot;
    let fullDown = false;
    for (const d of Gm.dams) if (d.full && d.seg === 'down') fullDown = true;
    if (fullDown) base += 0.14; // 下流をせき止めると水位が上がる
    Gm.wl += (K.KIN * R - K.KOUT * (Gm.wl - base)) * dt;
    Gm.wl = U.clamp(Gm.wl, 0.18, 1.45);
    Gm.sunHot = Math.max(0, Gm.sunHot - dt * 0.08);
    Gm.sunGlow = Math.max(0, Gm.sunGlow - dt / 12);
    Gm.sunT = Math.max(0, Gm.sunT - dt);
    // 雨がやむ（近道が切れたあと、そのときの雲は流れていく）
    if (Gm.clearAt > 0 && tau >= Gm.clearAt) {
      for (const c of clouds) if (c.born < Gm.clearAt) c.out = true;
      Gm.clearAt = -1;
    }
    // 濁り
    const mt = U.smooth(0.42, 0.78, Gm.wl);
    Gm.mud += (mt - Gm.mud) * Math.min(1, dt * 0.6);

    // せき止め
    let loopFull = false, upFull = false;
    for (let k = Gm.dams.length - 1; k >= 0; k--) {
      const d = Gm.dams[k];
      for (const st of d.stones) st.drop = Math.max(0, st.drop - dt);
      if (!d.full) {
        // 流れが強いと、すぐに次の石を置かないと流される
        const dec = Math.max(0, Gm.wl - 0.4) * 0.55;
        if (tau - d.last > 0.35) d.h -= dec * dt;
        const want = Math.ceil(d.h / K.STONE - 0.01);
        if (d.stones.length > Math.max(0, want)) {
          Gm.damPos(d, tmp);
          washStone(d, tmp);
          if (F85.A) F85.A.roll();
          Gm.washedN++;
          if (Gm.washedN >= 2) Gm.discover('washed');
        }
        if (d.h <= 0.001 && !d.stones.length) { Gm.dams.splice(k, 1); continue; }
        if (d.h >= 1) {
          d.full = true;
          if (F85.A) F85.A.thunk();
          log('dam full', d.seg);
          if (d.seg === 'cut') {
            if (Gm.phase === 'breach' || Gm.phase === 'seal') returnRiver(d);
          } else if (!d.pond) d.pond = damPond(d);
        }
      } else {
        // 大水だと少しずつ崩れる
        if (Gm.wl > K.FLOOD + 0.05) d.h -= dt * 0.07;
        if (d.h < 0.85) { d.full = false; d.last = tau; }
      }
      if (d.full && d.seg === 'loop') loopFull = true;
      if (d.full && d.seg === 'up') upFull = true;
    }

    // 池
    for (const po of Gm.ponds) {
      if (po.kind === 'dam') {
        const on = po.dam && po.dam.full && Gm.dams.includes(po.dam);
        if (on) po.fill = Math.min(1, po.fill + dt / 5.5);
        else if (po.fill < 0.5) po.fill = Math.max(0, po.fill - dt / 3);
        if (po.fill >= 0.98 && !po.done) { po.done = true; Gm.discover('dampond'); if (F85.A) F85.A.fill(); }
      } else if (po.kind === 'side') {
        po.fill = Math.min(1, po.fill + dt / 3.2);
        if (po.fill >= 0.98 && !po.done) { po.done = true; Gm.discover('sidepond'); }
      } else if (po.kind === 'straight') {
        po.fill = Math.min(1, po.fill + dt / 4.5);
      }
    }
    for (let k = Gm.ponds.length - 1; k >= 0; k--) if (Gm.ponds[k].kind === 'dam' && Gm.ponds[k].fill <= 0 && !(Gm.ponds[k].dam && Gm.dams.includes(Gm.ponds[k].dam))) Gm.ponds.splice(k, 1);

    // あふれ（水びたし）と片付け
    let a = 0, amax = 0;
    const over = Gm.wl - K.FLOOD;
    for (const pd of Gm.puddles) {
      if (over > 0) {
        const near = 1 - U.smooth(250, 900, pd.d) * 0.6;
        pd.r = Math.min(pd.rMax, pd.r + dt * 170 * over * near * (1 - 0.6 * pd.r / pd.rMax));
      } else {
        pd.r = Math.max(0, pd.r - dt * (1.5 + 3.5 * Gm.sunGlow + 5 * Gm.sunHot));
      }
      pd.drain = Math.max(0, pd.drain - dt * 1.5);
      pd.stain = Math.max(pd.stain, (pd.r / pd.rMax) * 0.9);
      if (pd.r <= 0.5) pd.stain = Math.max(0, pd.stain - dt * (0.018 + 0.05 * Gm.sunGlow));
      a += pd.r * pd.r; amax += pd.rMax * pd.rMax;
    }
    Gm.flood = amax > 0 ? a / amax : 0;
    Gm.floodMax = Math.max(Gm.floodMax, Gm.flood);
    if (!Gm.floodOn && Gm.flood > 0.07) { Gm.floodOn = true; if (F85.A) F85.A.slosh(); log('flood!'); }
    if (Gm.floodOn && Gm.flood < 0.01 && Gm.wl < K.FLOOD) { Gm.floodOn = false; Gm.discover('fixed'); log('flood fixed'); }

    // 首がけずれる → 近道が切れる
    if (ph === 'meander') {
      let mult = 1;
      if (loopFull) mult *= 2.6;  // 輪をせき止めると、水が首へ押しよせる
      if (upFull) mult *= 0.3;    // 上流をせき止めると、首へ来る水が少ない
      Gm.E = Math.min(1, Gm.E + dt * K.ERO * Math.max(0, Gm.wl - K.ERO0) * mult);
      if (W.update(Gm.E) && F85.Rv) F85.Rv.invalidate();
      Gm.riv = U.smooth(0.55, 0.92, Gm.E) * U.smooth(0.38, 0.6, Gm.wl);
      if (Gm.E >= 1) breach('neck', tau);
      else for (const s of ['mid', 'corner']) if (Gm.digs[s] >= 1) { breach(s, tau); break; }
    } else {
      Gm.riv = Math.max(0, Gm.riv - dt * 0.5);
    }
    if (Gm.phase === 'breach') {
      Gm.b = Math.min(1, Gm.b + dt * Gm.bRate);
      if (Gm.b >= 1) Gm.phase = 'seal';
    }
    if (Gm.phase === 'breach' || Gm.phase === 'seal') {
      if (Gm.b > 0.55) {
        if (Gm.wl < 0.56) Gm.c = Math.min(1, Gm.c + dt * 0.105 * (1 + 0.7 * Gm.sunGlow) * (loopFull ? 1.5 : 1));
        else if (Gm.wl > 0.74) Gm.c = Math.max(0, Gm.c - dt * 0.07);
      }
      // 水びたしが残っているうちは、湖のふちが落ち着かない
      if (Gm.c >= 1 && Gm.flood < 0.07 && Gm.phase === 'seal') complete(tau);
      else if (Gm.c >= 1) Gm.c = 0.999;
    }
    if (Gm.phase === 'return') {
      Gm.b = Math.max(0, Gm.b - dt / 4);
      Gm.c = Math.max(0, Gm.c - dt / 2.5);
      const sp = Gm.ponds.find((p) => p.kind === 'straight');
      if (Gm.b <= 0 && sp && sp.fill >= 1 && Gm.flood < 0.07) complete(tau);
    }
    // 湖が落ち着く・草が生える
    const calmT = Gm.phase === 'lake' ? 1 : U.smooth(0.45, 1, Gm.c);
    Gm.calm += U.clamp(calmT - Gm.calm, -dt * 0.3, dt * 0.13);
    if (Gm.phase === 'lake') {
      Gm.veg = Math.min(0.85, Gm.veg + dt * 0.05);
      const lt = Gm.grade === 'muddy' ? 1 : 0;
      Gm.lmud += (lt * (1 - 0.5 * U.smooth(4, 30, tau - Gm.lakeT)) - Gm.lmud) * Math.min(1, dt * 0.8);
      Gm.deep = Math.min(1, Gm.deep + dt * (Gm.grade === 'great' ? 0.15 : 0));
      W.lakeK += ((Gm.grade === 'meh' ? 0.66 : 1) - W.lakeK) * Math.min(1, dt * 0.5);
      if (Math.abs(W.lakeK - (Gm.grade === 'meh' ? 0.66 : 1)) > 0.004 && F85.Rv) F85.Rv.invalidate();
    } else if (Gm.phase === 'seal' || Gm.phase === 'breach') {
      // 水びたしのまま湖ができかけると濁る
      Gm.lmud += ((Gm.floodMax > 0.16 ? 0.8 : 0) - Gm.lmud) * Math.min(1, dt * 0.4);
    }

    // 木が倒れて流される
    for (const t of W.trees) {
      if (t.cut && !t.gone) {
        const dg = W.site === t.cut && Gm.phase !== 'meander' ? 1 : Gm.digs[t.cut];
        if (t.fall === 0 && dg > 0 && covered(t, dg)) t.fall = 0.01;
        if (t.fall > 0) { t.fall += dt * 0.7; if (t.fall >= 1) t.gone = true; }
      }
    }
    // つぶ
    for (let k = Gm.bits.length - 1; k >= 0; k--) {
      const q = Gm.bits[k];
      q.life -= dt;
      q.x += q.vx * dt; q.y += q.vy * dt;
      if (q.kind !== 'stone' || q.fly) { q.vz -= 160 * dt; q.z = Math.max(0, q.z + q.vz * dt); q.vx *= 1 - dt * 1.5; q.vy *= 1 - dt * 1.5; }
      if (q.life <= 0) Gm.bits.splice(k, 1);
    }
    for (let k = Gm.waves.length - 1; k >= 0; k--) {
      const wv = Gm.waves[k];
      wv.s += dt * 230; wv.life -= dt;
      if (wv.life <= 0) Gm.waves.splice(k, 1);
    }
    for (let k = Gm.toasts.length - 1; k >= 0; k--) { Gm.toasts[k].t += dt; if (Gm.toasts[k].t > 4.5) Gm.toasts.splice(k, 1); }
    Gm.shovel.t += dt;
    for (const b of Gm.blooms) b.t += dt;
    for (const dk of Gm.ducks) {
      dk.d = Math.max(0, dk.d - dt);
      dk.u += dk.v * dt;
      if (dk.u < 0.22 || dk.u > 0.78) dk.v = -dk.v;
    }
  };

  function covered(t, dg) {
    if (t.cu === undefined) {
      const p = W.chutes[t.cut];
      const [i] = nearestOn(p, t.x, t.y, 1);
      t.cu = i / (p.n - 1);
    }
    return t.cu < dg / 2 + 0.03 || t.cu > 1 - dg / 2 - 0.03;
  }

  // 粒子が止まる場所（満杯のせき）：route の弧長で返す
  Gm.blockS = function (post) {
    const out = [];
    for (const d of Gm.dams) {
      if (!d.full) continue;
      if (!post) { if (d.on === 'cur') out.push(W.cur.s[d.i]); continue; }
      const R = W.getPostRoute();
      let j;
      if (d.on === 'S') j = W.iU + d.i;
      else if (d.i <= W.iU) j = d.i;
      else if (d.i >= W.iD) j = W.iU + W.S.n - 1 + (d.i - W.iD);
      else continue;
      out.push(R.s[Math.min(R.n - 1, j)]);
    }
    return out;
  };

  // 状態から描画用の値を作る
  Gm.toSt = function (st) {
    st.W = Math.round(Gm.stW() * 60) / 60;
    st.E = Gm.E; st.b = Gm.b; st.c = Gm.c; st.calm = Gm.calm; st.veg = Gm.veg;
    st.mud = Gm.mud; st.riv = Gm.riv; st.lmud = Gm.lmud; st.deep = Gm.deep;
  };
})();
