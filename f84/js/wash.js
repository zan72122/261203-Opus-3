'use strict';
// 大型洗車機 — 洗いの状態
// 車を前後 10 区画に分け、区画ごとに「水 → 泡 → ブラシ → すすぎ → 乾燥」の順番と量を記録する。
// 同じブラシでも、先に水と泡があるかどうかで落ち方が変わる (順番違いは汚れが残る)。
(function () {
  const Wsh = G.wash = {};
  const N = 10, L0 = -262, SW = 524 / N;
  Wsh.N = N; Wsh.SW = SW; Wsh.L0 = L0;
  Wsh.cx = i => L0 + SW * (i + 0.5);
  Wsh.segAt = lx => G.clamp(Math.floor((lx - L0) / SW), 0, N - 1);
  Wsh.SOAP_MAX = 2.2; // これより多い泡は「泡の山」になる

  Wsh.create = function () {
    const a = [];
    for (let i = 0; i < N; i++) {
      a.push({
        mudU: 1, mudL: 1,   // 上半分 / 下半分の泥 (1 = まっくろ)
        visU: 1, visL: 1,   // 泥テクスチャを実際に消したところまで
        soft: 0,            // 水でふやけた度合い
        soap: 0, soapQ: 1,  // 泡の量 / 泡の質 (先に水があったか)
        streak: 0,          // 落ちきらなかった しま模様
        spots: 0,           // 泡が乾いた白い水玉
        wet: 0, dried: 0,
        badFoam: 0, dryScrub: 0, scrub: 0
      });
    }
    return a;
  };

  // 区画 i がステーション (中心 sx, 半幅 half) にどれだけ入っているか (0..1)
  Wsh.weight = function (car, i, sx, half) {
    const d = Math.abs(car.x + Wsh.cx(i) - sx);
    return G.clamp((half + SW / 2 - d) / SW, 0, 1);
  };

  // 泥の量を下げ、テクスチャも少しずつ消す (8bit の丸めで止まらないよう、まとめて消す)
  function setMud(car, i, key, nv) {
    const s = car.segs[i];
    if (nv >= s[key]) return;
    s[key] = Math.max(0, nv);
    const vk = key === 'mudU' ? 'visU' : 'visL';
    const vis = s[vk], m = s[key];
    if (m < 0.03 && vis > 0) {
      G.car.eraseSeg(car, Wsh.cx(i), key === 'mudU', 1, true);
      s[vk] = 0;
    } else if (m < vis * 0.95) {
      G.car.eraseSeg(car, Wsh.cx(i), key === 'mudU', Math.min(1, (1 - m / vis) / 0.75), false);
      s[vk] = m;
    }
  }
  Wsh.setMud = setMud;

  // 水 (予備すすぎ / すすぎ)。strong はすすぎのカーテン
  Wsh.water = function (car, i, amt, strong) {
    if (amt <= 0) return;
    const s = car.segs[i];
    s.soft = Math.min(1, s.soft + amt * 1.6);
    s.wet = Math.min(1, s.wet + amt * 2.2);
    s.dried = Math.max(0, s.dried - amt * 3);
    // ゆるい泥は水だけでも落ちる。よい泡と一緒なら、もう少し落ちる
    const goodSoap = s.soap > 0.15 && s.soapQ >= 0.6;
    const fl = goodSoap ? 0.3 : 0.76;
    const r = amt * (strong ? 0.75 : 0.4);
    for (const key of ['mudU', 'mudL']) {
      const m = s[key];
      if (m > fl) setMud(car, i, key, m - (m - fl) * Math.min(1, r * 2));
      // ブラシでゆるんだ汚れは、すすぎで流れ切る
      else if (strong && s.scrub > 0.3 && goodSoap && m > 0) setMud(car, i, key, m - Math.min(m, r * 0.5));
    }
    if (s.soap > 0) {
      s.soap = Math.max(0, s.soap - amt * (strong ? 2.6 : 1.4));
      if (s.soap === 0) s.soapQ = 1;
    }
    s.spots = Math.max(0, s.spots - amt * (strong ? 1.6 : 0.9));
  };

  // 泡。先に水でふやけていないと、泡は泥と混ざってうまく働かない
  Wsh.soap = function (car, i, amt) {
    const s = car.segs[i];
    const q = s.soft >= 0.35 ? 1 : 0.25;
    if (q < 1) s.badFoam += amt;
    s.soapQ = s.soap <= 0.01 ? q : (s.soap * s.soapQ + amt * q) / (s.soap + amt);
    s.soap += amt;
    s.dried = 0;
  };

  // ブラシでこする。返り値: good / drysoap / wet / dry
  Wsh.scrub = function (car, i, upperOnly, amt, brush) {
    if (amt <= 0) return 'none';
    const s = car.segs[i];
    let floor, eff, mode;
    const soapy = s.soap > 0.15;
    if (soapy && s.soapQ >= 0.6) { if (s.soap < 0.45) { floor = 0.08; eff = 0.8; } else { floor = 0; eff = 1; } mode = 'good'; }
    else if (soapy) { floor = 0.3; eff = 0.75; mode = 'drysoap'; }
    else if (s.soft > 0.35 || s.wet > 0.4) { floor = 0.2; eff = 0.65; mode = 'wet'; }
    else { floor = 0.45; eff = 0.45; mode = 'dry'; }
    const k = Math.min(1, amt * eff);
    const keys = upperOnly ? ['mudU'] : ['mudU', 'mudL'];
    for (const key of keys) {
      const m = s[key];
      if (m > floor) setMud(car, i, key, Math.max(floor, m - k * (m - floor + 0.15)));
    }
    const mudAvg = (s.mudU + s.mudL) / 2;
    if (mode === 'good') s.streak = Math.max(0, s.streak - amt * 1.3);
    else if (mode === 'wet') s.streak = Math.max(0, s.streak - amt * 0.45);
    else if (mode === 'drysoap') s.streak = Math.min(0.85, s.streak + amt * 0.5 * (mudAvg > 0.25 ? 1 : 0.3));
    else if (mode === 'dry') { s.streak = Math.min(0.9, s.streak + amt * 0.65 * (mudAvg > 0.3 ? 1 : 0.3)); s.dryScrub += amt; }
    if (brush) {
      if (mode === 'dry') brush.dirt = Math.min(1, brush.dirt + amt * 0.9 * mudAvg);
      else brush.dirt = Math.max(0, brush.dirt - amt * (mode === 'good' ? 1.6 : 0.7));
      // よごれたブラシできれいな所をこすると、しま模様がつく
      if (brush.dirt > 0.4 && mudAvg < 0.35 && mode !== 'good') s.streak = Math.min(0.9, s.streak + amt * brush.dirt * 0.6);
    }
    s.scrub += amt;
    return mode;
  };

  // 乾燥。泡が残っていると白い水玉になる
  Wsh.dry = function (car, i, amt) {
    if (amt <= 0) return;
    const s = car.segs[i];
    if (s.soap > 0.08) {
      const d = Math.min(s.soap, amt * 1.4);
      s.soap -= d;
      s.spots = Math.min(1, s.spots + d * 0.7);
    }
    s.wet = Math.max(0, s.wet - amt * 1.3);
    if (s.wet < 0.2) s.dried = Math.min(1, s.dried + amt * 1.6);
  };

  // 時間がたつと少しずつ乾く。多すぎる泡はとなりへ広がり、はしからは床へこぼれる
  Wsh.tick = function (car, dt) {
    const segs = car.segs;
    for (let i = 0; i < N; i++) {
      const s = segs[i];
      if (s.wet > 0) s.wet = Math.max(0, s.wet - dt * 0.012);
      if (s.wet < 0.2 && s.soft > 0) s.soft = Math.max(0, s.soft - dt * 0.02);
      const over = s.soap - (Wsh.SOAP_MAX + 0.6);
      if (over > 0) {
        const d = over * Math.min(1, dt * 0.8);
        s.soap -= d;
        for (const j of [i - 1, i + 1]) {
          if (j < 0 || j >= N) { if (Math.random() < dt * 12) G.fx.addFloorFoam(car.x + (j < 0 ? -270 : 270) + G.rand(-20, 20), 16); continue; }
          const t = segs[j];
          if (t.soap === 0) t.soapQ = s.soapQ;
          t.soap += d / 2;
        }
      }
    }
  };

  // 泡の山 (多すぎる泡) の高さ
  Wsh.excess = function (car, i) { return Math.max(0, car.segs[i].soap - Wsh.SOAP_MAX); };
  Wsh.mountain = function (car) {
    let e = 0, full = 0;
    for (let i = 0; i < N; i++) { const x = Wsh.excess(car, i); e += x; if (x > 0.9) full++; }
    return { avg: e / N, full: full };
  };

  // 区画の見た目の汚れ (0 = きれい)
  Wsh.dirtOf = function (s) { return Math.max((s.mudU + s.mudL) / 2, s.streak * 0.85); };

  // まとめ
  Wsh.summary = function (car) {
    let dirt = 0, streak = 0, spots = 0, soap = 0, wet = 0, dried = 0, mud = 0, badFoam = 0, dryScrub = 0;
    for (const s of car.segs) {
      dirt += Wsh.dirtOf(s); mud += (s.mudU + s.mudL) / 2;
      streak += s.streak; spots += s.spots; soap += Math.min(2, s.soap); wet += s.wet; dried += s.dried;
      badFoam += s.badFoam; dryScrub += s.dryScrub;
    }
    const n = N;
    return { clean: 1 - dirt / n, mud: mud / n, streak: streak / n, spots: spots / n, soap: soap / n, wet: wet / n, dried: dried / n,
      badFoam: badFoam, dryScrub: dryScrub, tire: car.tireMud };
  };

  // 仕上がりの判定 (出口を抜けたとき)
  // gold=ピカピカ大成功 silver=ふつう bronze=いまいち / mud=どろんこ stripe=しましま dots=みずたま foamcar=あわあわ drip=びしょびしょ
  Wsh.grade = function (car) {
    const m = Wsh.summary(car);
    let key;
    if (m.soap > 0.3) key = 'foamcar';
    else if (m.mud > 0.58) key = 'mud';
    else if (m.spots > 0.2) key = 'dots';
    else if (m.streak > 0.2) key = 'stripe';
    else if (m.clean >= 0.95 && m.wet < 0.3 && m.spots < 0.08 && m.tire < 0.5) key = 'gold';
    else if (m.clean >= 0.76 && m.wet >= 0.3) key = 'drip';
    else if (m.clean >= 0.76) key = 'silver';
    else key = 'bronze';
    // 光り方 (鏡面の強さ)
    let q = Math.pow(G.clamp(m.clean, 0, 1), 2.2) * (1 - m.spots * 0.8) * (1 - Math.min(1, m.soap) * 0.7) * (m.wet > 0.3 ? 0.8 : 1);
    if (key === 'gold') q = 1;
    m.key = key; m.q = G.clamp(q, 0, 1);
    return m;
  };
})();
