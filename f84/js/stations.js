'use strict';
// 大型洗車機 — 洗車ステーション (さわると動く)
// タップ = 少しだけ動く / 長押し = ずっと同じ強さ / 連打 = 強くなる (ブラシは回しすぎると部品が ぽろっ)
(function () {
  const F = G.fx, ST = G.ST, GY = G.CFG.GROUND, C = G.car, Wsh = G.wash;
  const S = F.st = {};
  const KEYS = ['pre', 'foam', 'brushA', 'top', 'brushB', 'wheel', 'rinse', 'dry'];
  const BRUSH = { brushA: 1, brushB: 1, top: 1 };
  F.KEYS = KEYS;
  const FLOOR_X0 = G.CFG.E - 120, FLOOR_DX = 28, FLOOR_N = Math.ceil((G.CFG.X - G.CFG.E + 240) / FLOOR_DX);

  F.resetStations = function () {
    S.act = {}; S.ctl = {};
    for (const k of KEYS) {
      S.act[k] = 0;
      S.ctl[k] = { kick: 0, hold: 0, power: 0, last: -99, idle: 0, jam: null, unwind: 0, over: 0, dirt: 0, wob: 0, squeakT: 0, partOff: false, uses: 0, hint: 0 };
    }
    S.wheelSpin = 0; S.spinA = 0; S.spinB = 0; S.topSpin = 0; S.topY = 418; S.dryY = 232;
    S.acc = { foam: 0, foamSide: 0, drops: 0, air: 0, fleck: 0, bead: 0 };
    S.floor = new Float32Array(FLOOR_N);
    S.floorMax = 0;
    S.loose = [];
    S.events = [];
  };
  F.resetStations();
  // もう一回洗うときは、ブラシの状態だけ戻す (床の泡は片付ける)
  F.softResetStations = function () {
    const keepDirt = {};
    for (const k of KEYS) keepDirt[k] = S.ctl[k].dirt;
    F.resetStations();
    for (const k of KEYS) S.ctl[k].dirt = keepDirt[k] * 0.5;
  };

  function carTopWorld(car, wx) {
    const t = C.topAt(wx - car.x);
    return t > 50 ? GY + 40 : GY + car.bob + t;
  }
  F.carTopWorld = carTopWorld;
  function present(car, sx, pad) { return Math.abs(sx - car.x) < 262 + (pad || 0); }
  F.present = present;

  // ---- 入力 ----
  F.tap = function (k, car, t) {
    const c = S.ctl[k];
    c.last = t; c.idle = 0; c.uses++;
    if (c.jam === 'towel') { unwindTap(k, car); return 'unwind'; }
    if (c.jam === 'part') {
      c.wob = 0.6; G.audio.boing();
      for (const L of S.loose) if (L.k === k) L.call = 1.2; // 落ちた部品が「ここだよ」と光る
      return 'jammed';
    }
    c.kick = Math.min(2.4, c.kick + (BRUSH[k] ? 0.5 : 0.55));
    if (k === 'foam') foamPuff(car);
    G.audio.click();
    return 'ok';
  };
  F.hold = function (k, on) { S.ctl[k].hold = on ? 1 : 0; };

  // タオルをほどく (ブラシを何回かタップ)
  function unwindTap(k, car) {
    const c = S.ctl[k];
    c.unwind++;
    G.audio.unwind(c.unwind);
    const p = brushPos(k);
    for (let i = 0; i < 3; i++) F.add({ t: 'drop', x: p.x + G.rand(-50, 50), y: p.y + G.rand(-30, 30), vx: G.rand(-200, 200), vy: G.rand(-200, -40), r: 2.2, life: 1.2 });
    if (k === 'top') S.topSpin += 0.9; else if (k === 'brushA') S.spinA += 0.9; else S.spinB += 0.9;
    if (c.unwind >= 5) {
      c.jam = null; c.unwind = 0; c.kick = 0; c.over = 0;
      G.props.flyTowelFrom(car, p.x, p.y - 20);
      G.audio.kachin();
      for (let i = 0; i < 8; i++) F.sparkle(p.x + G.rand(-70, 70), p.y + G.rand(-80, 60), G.rand(12, 22));
      S.events.push('towelFixed');
    }
  }
  function brushPos(k) {
    if (k === 'top') return { x: ST.top, y: S.topY };
    return { x: ST[k], y: GY + (k === 'brushA' || k === 'brushB' ? -170 : -60) };
  }
  F.brushPos = brushPos;

  // 落ちた部品をタップすると、もとに戻る
  F.tapLoose = function (wx, wy) {
    for (const L of S.loose) {
      if (L.state === 'back') continue;
      if (Math.hypot(wx - L.x, wy - L.y) < 60) {
        L.state = 'back'; L.t = 0; L.fx = L.x; L.fy = L.y;
        G.audio.ponk();
        return true;
      }
    }
    return false;
  };
  function partHome(k) {
    if (k === 'top') return { x: ST.top + 124, y: S.topY - 4 };
    return { x: ST[k], y: 170 };
  }
  function partOff(k) {
    const c = S.ctl[k];
    c.jam = 'part'; c.partOff = true; c.kick = 0; c.over = 0;
    const h = partHome(k);
    S.loose.push({ k: k, x: h.x, y: h.y, vx: G.rand(-160, 160), vy: -380, rot: 0, vr: G.rand(-9, 9), state: 'fall', t: 0, call: 0 });
    G.audio.ponk(); setTimeout(() => G.audio.puff(), 150);
    for (let i = 0; i < 5; i++) F.add({ t: 'smoke', x: h.x + G.rand(-20, 20), y: h.y + G.rand(-10, 10), vx: G.rand(-20, 20), vy: G.rand(-50, -20), r: G.rand(10, 18), life: G.rand(1.2, 1.8) });
    S.events.push('partOff');
  }

  // 床の泡
  F.addFloorFoam = function (x, r) {
    const b = Math.round((x - FLOOR_X0) / FLOOR_DX);
    if (b < 0 || b >= FLOOR_N) return;
    S.floor[b] = Math.min(3, S.floor[b] + r * 0.014);
  };
  F.popFloor = function (wx, wy) {
    if (wy < GY - 30 || wy > GY + 90) return false;
    const b = Math.round((wx - FLOOR_X0) / FLOOR_DX);
    let hit = false;
    for (let d = -2; d <= 2; d++) {
      const j = b + d;
      if (j < 0 || j >= FLOOR_N || S.floor[j] < 0.05) continue;
      const before = S.floor[j];
      S.floor[j] = Math.max(0, before - (d === 0 ? 0.8 : 0.35));
      hit = true;
      const x = FLOOR_X0 + j * FLOOR_DX;
      for (let i = 0; i < 2; i++) F.bubble(x + G.rand(-10, 10), GY + 24 - before * 20, G.rand(8, 16));
    }
    if (hit) G.audio.pop();
    return hit;
  };
  F.floorTotal = function () { let s = 0; for (let i = 0; i < FLOOR_N; i++) s += S.floor[i]; return s; };
  function washFloor(sx, half, amt) {
    const b0 = Math.floor((sx - half - FLOOR_X0) / FLOOR_DX), b1 = Math.ceil((sx + half - FLOOR_X0) / FLOOR_DX);
    for (let j = Math.max(0, b0); j <= Math.min(FLOOR_N - 1, b1); j++) S.floor[j] = Math.max(0, S.floor[j] - amt);
  }

  // 泡を一気に出す (1 タップ分)
  function foamPuff(car) {
    for (let i = 0; i < 10; i++) {
      F.add({ t: 'foamFall', x: ST.foam + G.rand(-50, 50), y: 222, vx: G.rand(-14, 14), vy: G.rand(40, 120), r: G.rand(12, 21), life: 3, soap: 0.04 });
    }
    G.audio.pop();
  }

  // ---- 更新 ----
  F.updateStations = function (dt, car, t, washing) {
    const A = S.act;
    for (const k of KEYS) {
      const c = S.ctl[k];
      // タップの勢いは時間とともに弱まる (1 秒に 2 回 ≒ ふつう、4 回以上 ≒ 回しすぎ)
      c.kick = Math.max(0, c.kick - c.kick * dt * 1.2 - dt * 0.03);
      c.power = c.jam ? 0 : Math.max(c.kick, c.hold ? 1 : 0);
      if (!washing) c.power = 0;
      const target = c.power > 0.06 ? Math.min(1, 0.55 + c.power * 0.45) : 0;
      A[k] = G.damp(A[k], target, BRUSH[k] ? 3 : 6, dt);
      c.wob = Math.max(0, c.wob - dt);
      c.call = 0;
      // 車が来ているのに使われていないと、ランプが「さわって」と光る
      if (washing && present(car, ST[k], 10) && c.power < 0.05 && !c.jam) c.idle += dt; else c.idle = 0;
      c.hint = G.damp(c.hint, c.idle > 1.0 || c.jam === 'towel' ? 1 : 0, 4, dt);
    }
    const ctl = S.ctl;
    S.wheelSpin += dt * (0.1 + ctl.wheel.power * 4.5) * Math.PI * 2;
    S.spinA += dt * (0.12 + ctl.brushA.power * 2.4) * Math.PI * 2;
    S.spinB += dt * (0.12 + ctl.brushB.power * 2.4) * Math.PI * 2;
    S.topSpin -= dt * (0.1 + ctl.top.power * 2.6) * Math.PI * 2;
    const lowFx = G.lowFx;

    // トップブラシの高さ (車の形をなぞる)
    {
      const R = 104;
      let target = 418;
      for (let dx = -R; dx <= R; dx += 13) {
        const top = carTopWorld(car, ST.top + dx);
        const need = top - Math.sqrt(R * R - dx * dx) * 0.86;
        if (need < target) target = need;
      }
      S.topY = target < S.topY ? G.damp(S.topY, target, 14, dt) : G.damp(S.topY, target, 3, dt);
    }
    // ドライヤーの高さ
    {
      let target = 300;
      for (let dx = -90; dx <= 90; dx += 15) {
        const top = carTopWorld(car, ST.dry + dx) - 70;
        if (top < target) target = top;
      }
      target = Math.max(214, target);
      S.dryY = target < S.dryY ? G.damp(S.dryY, target, 10, dt) : G.damp(S.dryY, target, 2.5, dt);
    }
    // 落ちた部品
    for (let i = S.loose.length - 1; i >= 0; i--) {
      const L = S.loose[i];
      L.t += dt; L.call = Math.max(0, (L.call || 0) - dt);
      if (L.state === 'fall') {
        L.vy += 1100 * dt; L.x += L.vx * dt; L.y += L.vy * dt; L.rot += L.vr * dt;
        if (L.y > GY + 34) { L.y = GY + 34; L.vy *= -0.4; L.vx *= 0.6; L.vr *= 0.5; if (Math.abs(L.vy) < 40) { L.state = 'floor'; L.vy = 0; } else G.audio.drip(0.8); }
      } else if (L.state === 'floor') {
        L.rot = G.damp(L.rot, Math.round(L.rot / Math.PI) * Math.PI, 6, dt);
      } else if (L.state === 'back') {
        const h = partHome(L.k), u = G.smooth(0, 0.55, L.t);
        L.x = G.lerp(L.fx, h.x, u); L.y = G.lerp(L.fy, h.y, u) - Math.sin(u * Math.PI) * 120; L.rot *= 0.9;
        if (L.t > 0.55) {
          const c = S.ctl[L.k]; c.jam = null; c.partOff = false; c.kick = 0;
          G.audio.kachin();
          for (let j = 0; j < 7; j++) F.sparkle(h.x + G.rand(-40, 40), h.y + G.rand(-30, 30), G.rand(12, 22));
          S.events.push('partFixed');
          S.loose.splice(i, 1);
        }
      }
    }
    // 床の泡は少しずつ消える
    for (let j = 0; j < FLOOR_N; j++) if (S.floor[j] > 0) S.floor[j] = Math.max(0, S.floor[j] - dt * 0.004);
    const ft = F.floorTotal(); if (ft > S.floorMax) S.floorMax = ft;

    if (!washing) return;
    const P = G.props, tw = car.towel;

    // 予備すすぎ (水)
    if (A.pre > 0.03) {
      const pw = ctl.pre.power;
      if (pw > 0.02) waterOver(car, ST.pre, 46, pw * dt * 0.9, false);
      sprayDrops(car, ST.pre, 46, A.pre * Math.min(1.7, 0.6 + pw * 0.55), dt, lowFx ? 25 : 55);
      if (pw > 0.02 && !present(car, ST.pre, -40)) washFloor(ST.pre, 60, dt * pw * 1.2);
    }
    // 泡
    if (A.foam > 0.03) {
      const pw = ctl.foam.power;
      S.acc.foam += dt * pw * (lowFx ? 24 : 34);
      while (S.acc.foam > 1) {
        S.acc.foam--;
        F.add({ t: 'foamFall', x: ST.foam + G.rand(-50, 50), y: 222, vx: G.rand(-10, 10), vy: G.rand(20, 80), r: G.rand(11, 20), life: 3, soap: 0.035 * (lowFx ? 34 / 24 : 1) });
      }
      if (present(car, ST.foam, -10) && pw > 0.02) {
        S.acc.foamSide += dt * pw * (lowFx ? 26 : 40);
        while (S.acc.foamSide > 1) {
          S.acc.foamSide--;
          const fx = ST.foam - car.x + G.rand(-45, 45);
          const top = C.topAt(fx), bot = C.botAt(fx);
          if (top < 50 && bot - top > 8) {
            C.addFoam(car, fx, G.rand(top + 6, bot - 4), G.rand(15, 27));
            const si = Wsh.segAt(fx);
            Wsh.soap(car, si, 0.03 * (lowFx ? 40 / 26 : 1));
            if (P.WIN_SEGS.indexOf(si) >= 0) P.splash(car, 'foam', 0.04);
          }
        }
      }
    }
    // サイドブラシ
    for (const k of ['brushA', 'brushB']) {
      const c = ctl[k], pw = c.power;
      overspin(k, c, dt);
      if (pw > 0.05 && present(car, ST[k], 70)) scrubWith(car, k, c, ST[k], 62, pw, dt, false, t);
      else if (pw > 0.3) airSpin(k, ST[k], pw, dt);
    }
    // トップブラシ
    {
      const c = ctl.top, pw = c.power;
      overspin('top', c, dt);
      if (pw > 0.05 && present(car, ST.top, 80)) scrubWith(car, 'top', c, ST.top, 92, pw, dt, true, t);
    }
    // ホイールブラシ
    if (ctl.wheel.power > 0.05) {
      const pw = ctl.wheel.power;
      for (const wx of C.WHEELS) {
        if (Math.abs(car.x + wx - ST.wheel) < 52) {
          car.tireMud = Math.max(0, car.tireMud - dt * 0.9 * pw);
          if (Math.random() < dt * 20 * pw) F.add({ t: car.tireMud > 0.3 ? 'mud' : 'drop', x: ST.wheel + G.rand(-30, 30), y: GY - G.rand(20, 70), vx: G.rand(-200, 200), vy: G.rand(-250, -60), r: G.rand(2, 4), life: 1.5, floor: GY + 20 });
        }
      }
    }
    // すすぎ
    if (A.rinse > 0.03) {
      const pw = ctl.rinse.power;
      sprayDrops(car, ST.rinse, 56, A.rinse * Math.min(1.7, 0.6 + pw * 0.55), dt, lowFx ? 30 : 70);
      if (pw > 0.02) {
        waterOver(car, ST.rinse, 56, pw * dt * 1.3, true);
        if (!present(car, ST.rinse, -40)) washFloor(ST.rinse, 70, dt * pw * 1.5);
      }
      if (present(car, ST.rinse, -10) && pw > 0.02) {
        const bx = ST.rinse - car.x;
        for (let i = 0; i < car.foam.length; i++) {
          const f = car.foam[i];
          if (!f.gone && f.x > bx - 50 && f.x < bx + 50 && Math.random() < dt * 6 * pw) {
            f.gone = true;
            if (Math.random() < 0.3) F.add({ t: 'fleck', x: car.x + f.x, y: GY + f.y, vx: G.rand(-30, 30), vy: 20, r: f.r * 0.6, life: 1.5, floor: GY + 24 });
          }
        }
        S.acc.bead += dt * 40 * Math.min(1.5, pw);
        while (S.acc.bead > 1) {
          S.acc.bead--;
          const fx = bx - G.rand(10, 60), top = C.topAt(fx), bot = C.botAt(fx);
          if (top < 50) C.addBead(car, fx, G.rand(top + 4, bot - 8));
        }
      }
    }
    // ドライヤー
    if (A.dry > 0.03) {
      const pw = ctl.dry.power;
      S.acc.air += dt * A.dry * (lowFx ? 20 : 40) * Math.min(1.6, 0.5 + pw * 0.5);
      while (S.acc.air > 1) {
        S.acc.air--;
        F.add({ t: 'air', x: ST.dry + G.rand(-70, 70), y: S.dryY + 50, vx: G.rand(-200, -80) * (0.6 + pw * 0.4), vy: G.rand(380, 600), life: 0.35 });
      }
      if (present(car, ST.dry, -10) && pw > 0.02) {
        const bx = ST.dry - car.x;
        for (let i = 0; i < Wsh.N; i++) {
          const w = Wsh.weight(car, i, ST.dry, 80);
          if (w <= 0) continue;
          Wsh.dry(car, i, w * pw * dt * 0.75);
          if (P.WIN_SEGS.indexOf(i) >= 0) P.splash(car, 'air', w * pw * dt);
        }
        car.wet = Math.max(0, car.wet - dt * 0.3 * pw);
        // 残った泡は乾いて消える (白い水玉になる)
        for (let i = 0; i < car.foam.length; i++) {
          const f = car.foam[i];
          if (!f.gone && Math.abs(f.x - bx) < 75 && Math.random() < dt * 3 * pw) { f.gone = true; f.vy = -20; }
        }
        for (let i = car.beads.length - 1; i >= 0; i--) {
          const b = car.beads[i];
          if (Math.abs(b.x - bx) < 70 && Math.random() < dt * 1.6 * pw && car.beads.length > 10) {
            F.add({ t: 'drop', x: car.x + b.x, y: GY + b.y, vx: G.rand(-320, -150), vy: G.rand(-120, 20), r: 2.2, life: 2 });
            car.beads[i] = car.beads[car.beads.length - 1]; car.beads.pop();
          }
        }
        if (Math.random() < dt * 25 * Math.min(1, pw)) {
          const fx = bx + G.rand(-60, 60), top = C.topAt(fx);
          if (top < 50 && Wsh.segAt(fx) >= 0 && car.segs[Wsh.segAt(fx)].wet > 0.15) F.add({ t: 'drop', x: car.x + fx, y: GY + top, vx: G.rand(-380, -160), vy: G.rand(-160, -30), r: 2.4, life: 2 });
        }
        // タオルが風でぱたぱた。強い風だと飛んでいく
        if (tw.state === 'car') {
          const w = Wsh.weight(car, P.TOWEL[tw.pos].seg, ST.dry, 90);
          if (w > 0) {
            tw.wind = Math.min(1.3, tw.wind + dt * pw * 3 * w);
            tw.wet = Math.max(0, tw.wet - dt * pw * 0.5);
            S.events.push('towelWind');
            if (pw > 1.5 && w > 0.5) {
              const a = P.TOWEL[tw.pos];
              P.flyTowelFrom(car, car.x + a.ax, GY + a.ay + 10);
              tw.fly.vx = -260;
              G.audio.whoosh();
            }
          }
        }
      }
    }
  };

  // 水をかける (予備すすぎ / すすぎ 共通)
  function waterOver(car, sx, half, amt, strong) {
    if (!present(car, sx, half)) return;
    const P = G.props, tw = car.towel;
    let any = false;
    for (let i = 0; i < Wsh.N; i++) {
      const w = Wsh.weight(car, i, sx, half);
      if (w <= 0) continue;
      any = true;
      Wsh.water(car, i, w * amt, strong);
      if (P.WIN_SEGS.indexOf(i) >= 0) P.splash(car, 'water', w * amt * (strong ? 0.8 : 0.6));
      if (tw.state === 'car' && P.TOWEL[tw.pos].seg === i) tw.wet = Math.min(1, tw.wet + w * amt * 2);
    }
    if (any) car.wet = Math.max(car.wet, 0.6);
  }

  // ブラシでこする
  function scrubWith(car, k, c, sx, half, pw, dt, upperOnly, t) {
    let dryN = 0, soapN = 0, mudN = 0, touched = 0;
    for (let i = 0; i < Wsh.N; i++) {
      const w = Wsh.weight(car, i, sx, half);
      if (w <= 0) continue;
      if (upperOnly && C.topAt(Wsh.cx(i)) > 40) continue;
      touched++;
      const m = Wsh.scrub(car, i, upperOnly, w * pw * dt * (upperOnly ? 0.55 : 0.45), c);
      if (m === 'dry') dryN++;
      if (car.segs[i].soap > 0.15) { soapN++; car.segs[i].soap = Math.max(0, car.segs[i].soap - w * pw * dt * 0.08); }
      if ((car.segs[i].mudU + car.segs[i].mudL) > 0.6) mudN++;
      // 泡の山をかきまぜると、泡がとびちる
      if (Wsh.excess(car, i) > 0.2 && Math.random() < dt * 8 * pw) {
        car.segs[i].soap -= 0.04;
        F.add({ t: 'fleck', x: sx + G.rand(-60, 60), y: GY - G.rand(80, 220), vx: G.rand(-300, 300), vy: G.rand(-320, -80), r: G.rand(8, 16), life: 2, floor: GY + 24 });
        if (Math.random() < 0.3) F.addFloorFoam(sx + G.rand(-120, 120), 12);
      }
    }
    if (!touched) return;
    if (!upperOnly) car.tireMud = Math.max(0, car.tireMud - dt * 0.12 * pw);
    // 泡があれば、ブラシで泡がふえる
    if (soapN) churnFoam(car, sx - car.x, 80, dt, (upperOnly ? 8 : 14) * Math.min(1.5, pw), upperOnly);
    // とびちるもの (泥・泡・水)
    S.acc.fleck += dt * (G.lowFx ? 10 : 22) * Math.min(2, pw);
    while (S.acc.fleck > 1) {
      S.acc.fleck--;
      const dir = Math.random() < 0.5 ? -1 : 1;
      const kind = mudN && (dryN || Math.random() < 0.4) ? 'mud' : soapN ? 'fleck' : 'drop';
      if (upperOnly) F.add({ t: kind, x: sx + G.rand(-100, 100), y: S.topY - G.rand(0, 80), vx: G.rand(-260, -60), vy: G.rand(-260, -80), r: G.rand(3, 6), life: 2, floor: GY + 20 });
      else F.add({ t: kind, x: sx + dir * G.rand(60, 90), y: G.rand(300, 540), vx: dir * G.rand(80, 220) * Math.min(1.6, pw), vy: G.rand(-220, -40), r: G.rand(3, 7), life: 2, floor: GY + 20 });
    }
    if (dryN && !soapN) {
      c.squeakT -= dt;
      if (c.squeakT <= 0) { c.squeakT = 0.32 / Math.max(0.5, pw); G.audio.squeak(); }
      S.events.push('dryScrub');
    }
    // タオルがからまる
    const tw = car.towel, P = G.props;
    if (tw.state === 'car' && pw > 0.25) {
      const a = P.TOWEL[tw.pos];
      const reach = upperOnly ? (tw.pos === 'roof') : (tw.pos !== 'roof' || true);
      if (reach && Wsh.weight(car, a.seg, sx, half * 0.7) > 0.3) {
        tw.state = 'brush'; tw.brush = k;
        c.jam = 'towel'; c.unwind = 0; c.kick = 0; c.wob = 1;
        G.audio.unwind(0); setTimeout(() => G.audio.puff(), 220);
        const p = brushPos(k);
        for (let i = 0; i < 4; i++) F.add({ t: 'smoke', x: (k === 'top' ? p.x + 100 : p.x) + G.rand(-20, 20), y: (k === 'top' ? p.y : 178) + G.rand(-10, 10), vx: G.rand(-20, 20), vy: G.rand(-40, -15), r: G.rand(10, 16), life: 1.6 });
        S.events.push('towelTangle');
      }
    }
  }
  function airSpin(k, sx, pw, dt) {
    if (Math.random() < dt * 6 * pw) F.add({ t: 'drop', x: sx + G.rand(-90, 90), y: G.rand(260, 520), vx: G.rand(-220, 220), vy: G.rand(-160, -20), r: 2, life: 1.2 });
  }
  // 回しすぎ: ぶるぶる → 部品が ぽろっ
  function overspin(k, c, dt) {
    if (c.power > 1.65) { c.over += dt; c.wob = Math.max(c.wob, 0.3 + c.over * 0.5); }
    else c.over = Math.max(0, c.over - dt * 1.5);
    if (c.over > 0.9 && !c.jam) partOff(k);
  }

  function sprayDrops(car, sx, half, a, dt, n) {
    S.acc.drops += dt * a * n;
    while (S.acc.drops > 1) {
      S.acc.drops--;
      const x = sx + G.rand(-half, half);
      const top = carTopWorld(car, x);
      F.add({ t: 'drop', x: x, y: top - 2, vx: G.rand(-160, 160) * a, vy: G.rand(-260, -60) * Math.min(1.4, a), r: G.rand(1.6, 3), life: 1.6 });
      if (Math.random() < 0.12) F.add({ t: 'mist', x: x, y: top - G.rand(0, 30), vx: G.rand(-20, 20), vy: G.rand(-30, -5), r: G.rand(14, 24), life: G.rand(0.7, 1.1), a: 0.55 });
    }
  }
  function churnFoam(car, bx, half, dt, add, topOnly) {
    for (const f of car.foam) {
      if (f.x > bx - half && f.x < bx + half) {
        f.x += G.rand(-40, 40) * dt; f.y += G.rand(-30, 30) * dt;
        const tp = C.topAt(f.x); if (f.y < tp + 3) f.y = tp + 3;
      }
    }
    if (Math.random() < dt * add) {
      const fx = bx + G.rand(-half, half), top = C.topAt(fx), bot = C.botAt(fx);
      if (top < 50) C.addFoam(car, fx, topOnly ? top + G.rand(4, 20) : G.rand(top + 6, bot - 6), G.rand(14, 26));
    }
  }

  // ---- 描画 (車より奥) ----
  F.drawStationsBack = function (ctx, t, car) {
    const v = G.world.view(1);
    if (v.x1 < ST.pre - 300 || v.x0 > ST.dry + 300) return;
    ctx.fillStyle = '#4b5b6c'; ctx.fillRect(ST.top - 124, S.topY - 9, 248, 18);
    ctx.fillStyle = 'rgba(255,255,255,0.2)'; ctx.fillRect(ST.top - 124, S.topY - 9, 248, 3);
    const dx = ST.dry + 70;
    ctx.fillStyle = '#56687a'; W_round(ctx, dx - 24, 196, 48, 300, 14); ctx.fill();
    ctx.fillStyle = '#2b3642';
    for (let y = 230; y < 480; y += 16) ctx.fillRect(dx - 14, y, 28, 6);
  };
  function W_round(ctx, x, y, w, h, r) { G.world.roundRect(ctx, x, y, w, h, r); }

  function drawSideBrush(ctx, set, sx, spin, sxScale, lean) {
    if (!set) return;
    const SB = F.SB;
    const per = set.per;
    const fi = Math.floor((((spin % per) + per) % per) / per * SB.frames) % SB.frames;
    const img = set.frames[fi];
    ctx.save();
    ctx.translate(sx, SB.top);
    if (lean) ctx.rotate(lean);
    ctx.drawImage(img, -set.w / 2 * sxScale, -10, set.w * sxScale, set.h);
    ctx.restore();
  }
  // ブラシについた泥 (かわいたままこすったとき)
  function brushMud(ctx, x, y, w, h, dirt, seed) {
    if (dirt < 0.05) return;
    const r = G.rng(seed);
    ctx.fillStyle = `rgba(110,74,40,${Math.min(0.75, dirt * 0.85)})`;
    ctx.beginPath();
    for (let i = 0; i < 14; i++) {
      const px = x + (r() - 0.5) * w, py = y + r() * h, rr = 8 + r() * 14;
      ctx.moveTo(px + rr, py); ctx.ellipse(px, py, rr, rr * 0.6, 0, 0, Math.PI * 2);
    }
    ctx.fill();
  }
  // ブラシにからまったタオル (しま模様の帯がぐるぐる)
  function towelBand(ctx, car, cx, cy, w, h, spin, unwind, t) {
    const tw = car.towel, k = 1 - unwind / 5;
    ctx.save();
    ctx.translate(cx, cy);
    const hh = h * (0.5 + 0.5 * k);
    ctx.fillStyle = tw.col[0];
    W_round(ctx, -w / 2, -hh / 2, w, hh, hh * 0.45); ctx.fill();
    ctx.save(); W_round(ctx, -w / 2, -hh / 2, w, hh, hh * 0.45); ctx.clip();
    ctx.fillStyle = tw.col[1];
    const off = ((spin * 20) % 28 + 28) % 28;
    for (let x = -w / 2 - 28 + off; x < w / 2 + 28; x += 28) { ctx.beginPath(); ctx.moveTo(x, -hh / 2); ctx.lineTo(x + 8, -hh / 2); ctx.lineTo(x + 2, hh / 2); ctx.lineTo(x - 6, hh / 2); ctx.fill(); }
    ctx.fillStyle = 'rgba(0,20,50,0.18)'; ctx.fillRect(-w / 2, hh * 0.1, w, hh * 0.4);
    ctx.restore();
    // ひらひらのはし
    ctx.fillStyle = tw.col[0];
    const fl = Math.sin(t * 14) * 8;
    ctx.beginPath(); ctx.moveTo(w / 2 - 6, -hh / 2 + 2); ctx.quadraticCurveTo(w / 2 + 22, fl - 4, w / 2 + 30 * k + 8, fl + 10);
    ctx.lineTo(w / 2 + 24 * k, fl + 22); ctx.quadraticCurveTo(w / 2 + 6, hh / 2, w / 2 - 6, hh / 2 - 2); ctx.fill();
    ctx.restore();
  }

  // ---- 描画 (車より手前) ----
  F.drawStationsFront = function (ctx, t, car) {
    const v = G.world.view(1);
    if (v.x1 < ST.pre - 300 || v.x0 > ST.dry + 300) return;
    const A = S.act, ctl = S.ctl;
    // 床の泡
    drawFloorFoam(ctx, v, t);
    // シャワー (予備すすぎ)
    if (A.pre > 0.03) sprayFan(ctx, car, ST.pre, 50, A.pre, t, 'rgba(190,225,255,', 0.3 * Math.min(1.5, 0.7 + ctl.pre.power * 0.3));
    // すすぎのカーテン
    if (A.rinse > 0.03) sprayFan(ctx, car, ST.rinse, 64, A.rinse, t, 'rgba(210,240,255,', 0.42 * Math.min(1.5, 0.7 + ctl.rinse.power * 0.3));
    // ゲート梁 (ノズル)
    beam(ctx, ST.pre, '#3fa8ff', t, A.pre, ctl.pre.hint, 'water');
    beam(ctx, ST.foam, '#ff8fc8', t, A.foam, ctl.foam.hint, 'foam');
    beam(ctx, ST.rinse, '#7ee0ff', t, A.rinse, ctl.rinse.hint, 'rinse');
    // 泡の滝
    if (A.foam > 0.05) {
      ctx.globalAlpha = A.foam;
      const fs = C.foamSpr;
      for (let col = -2; col <= 2; col++) {
        const cx = ST.foam + col * 22;
        const bottom = Math.min(GY + 20, carTopWorld(car, cx) + 6);
        const len = bottom - 218;
        for (let i = 0; i < 9; i++) {
          const ph = ((t * 0.9 + i / 9 + col * 0.13) % 1 + 1) % 1;
          const y = 218 + ph * len;
          const s = 13 + 5 * Math.sin(i * 2.1 + col) + ph * 4;
          ctx.drawImage(fs[(i + col + 9) % 3], cx - s + Math.sin(t * 3 + i) * 3, y - s, s * 2, s * 2);
        }
      }
      for (let i = -2; i <= 2; i++) {
        const s = 15 + 3 * Math.sin(t * 7 + i);
        ctx.drawImage(fs[(i + 2) % 3], ST.foam + i * 24 - s, 212 - s * 0.5, s * 2, s * 2);
      }
      ctx.globalAlpha = 1;
    }
    // 手前のサイドブラシ
    for (const [k, spin, set] of [['brushA', S.spinA, F.brushSetA], ['brushB', S.spinB, F.brushSetB]]) {
      const sx = ST[k], c = ctl[k];
      const touching = present(car, sx, -10) ? 1 : 0;
      const sq = 1 - 0.1 * A[k] * touching;
      let lean = touching ? Math.sin(t * 9) * 0.012 * A[k] : 0;
      if (c.wob > 0) lean += Math.sin(t * 31) * 0.035 * Math.min(1, c.wob);
      if (c.jam) lean += 0.05;
      drawSideBrush(ctx, set, sx, spin, sq, lean);
      brushMud(ctx, sx, 230, 140, 270, c.dirt, k === 'brushA' ? 11 : 23);
      if (c.jam === 'towel') {
        const a = G.props.TOWEL[car.towel.pos];
        const y = G.clamp(GY + a.ay + 34, 250, 470);
        towelBand(ctx, car, sx + (y - 196) * 0.05, y, 170, 34, spin + t * 0.5, c.unwind, t);
      }
      motor(ctx, sx, c, t);
      hintRing(ctx, sx, 330, 110, c.hint, t);
    }
    // トップブラシ
    {
      const R = 110, y = S.topY, c = ctl.top;
      ctx.save(); ctx.translate(ST.top, y); ctx.rotate(S.topSpin + (c.wob > 0 ? Math.sin(t * 33) * 0.05 : 0));
      const sq = 1 + 0.03 * Math.sin(t * 20) * A.top;
      ctx.drawImage(F.topDisk, -R * sq, -R / sq, R * 2 * sq, R * 2 / sq);
      ctx.restore();
      brushMud(ctx, ST.top, y - 80, 150, 150, c.dirt, 37);
      if (c.jam === 'towel') {
        ctx.save(); ctx.translate(ST.top, y); ctx.rotate(S.topSpin);
        const tw = car.towel, k = 1 - c.unwind / 5;
        ctx.strokeStyle = tw.col[0]; ctx.lineWidth = 22 * (0.5 + 0.5 * k);
        ctx.beginPath(); ctx.arc(0, 0, 46, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = tw.col[1]; ctx.lineWidth = 5; ctx.setLineDash([10, 16]);
        ctx.beginPath(); ctx.arc(0, 0, 46, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = tw.col[0]; ctx.beginPath(); ctx.moveTo(46, -8); ctx.quadraticCurveTo(80, Math.sin(t * 13) * 10, 96 * k + 20, 14); ctx.lineTo(50, 12); ctx.fill();
        ctx.restore();
      }
      // 台車の端のキャップ (回しすぎると外れる)
      if (!c.partOff) cap(ctx, ST.top + 124, y - 4, 0);
      else { ctx.fillStyle = '#2b333b'; ctx.beginPath(); ctx.arc(ST.top + 124, y - 4, 6, 0, Math.PI * 2); ctx.fill(); }
      hintRing(ctx, ST.top, y, 100, c.hint * (present(car, ST.top, 40) || c.jam ? 1 : 0), t);
    }
    // ホイールブラシ
    {
      const x = ST.wheel, y = GY - 44;
      ctx.fillStyle = '#56687a'; G.world.roundRect(ctx, x - 30, GY + 8, 60, 30, 6); ctx.fill();
      ctx.fillStyle = '#ff7a2e'; ctx.fillRect(x - 30, GY + 16, 60, 4);
      ctx.fillStyle = '#7d8a97'; ctx.fillRect(x - 6, y, 12, GY + 10 - y);
      ctx.save(); ctx.translate(x, y); ctx.rotate(S.wheelSpin);
      ctx.drawImage(F.wheelDisk, -46, -46, 92, 92);
      ctx.restore();
      lamp(ctx, x, GY + 24, 7, '#ffb02e', A.wheel, t);
      let near = false;
      for (const wx of C.WHEELS) if (Math.abs(car.x + wx - x) < 60) near = true;
      hintRing(ctx, x, y, 56, ctl.wheel.hint * (near ? 1 : 0), t);
    }
    // ドライヤーのフード
    {
      const y = S.dryY, x = ST.dry, c = ctl.dry;
      const shake = c.power > 1.4 ? Math.sin(t * 40) * 1.5 : 0;
      ctx.fillStyle = '#6d7c8b'; ctx.fillRect(x - 54, 178, 8, y - 178); ctx.fillRect(x + 46, 178, 8, y - 178);
      const g = ctx.createLinearGradient(0, y, 0, y + 52);
      g.addColorStop(0, '#e9eef2'); g.addColorStop(0.6, '#b8c3cd'); g.addColorStop(1, '#8a97a4');
      ctx.fillStyle = g; W_round(ctx, x - 86 + shake, y, 172, 52, 20); ctx.fill();
      ctx.fillStyle = '#27313b'; W_round(ctx, x - 70 + shake, y + 40, 140, 9, 4); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      for (let i = -3; i <= 3; i++) ctx.fillRect(x + i * 18 - 5 + shake, y + 12, 10, 18);
      // 風マーク
      ctx.strokeStyle = A.dry > 0.1 ? '#4fb6ff' : '#8a97a4'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x - 30, y + 10); ctx.quadraticCurveTo(x + 10, y + 4, x + 18, y + 12);
      ctx.moveTo(x - 24, y + 22); ctx.quadraticCurveTo(x + 4, y + 18, x + 26, y + 26); ctx.stroke(); ctx.lineCap = 'butt';
      lamp(ctx, x + 70, y + 14, 6, '#ffb02e', A.dry, t);
      hintRing(ctx, x, y + 26, 100, c.hint, t);
    }
    // 落ちた部品
    for (const L of S.loose) {
      ctx.save(); ctx.translate(L.x, L.y); ctx.rotate(L.rot);
      if (L.state === 'floor') {
        const pulse = 0.5 + 0.5 * Math.sin(t * 5);
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.35 + 0.35 * pulse + (L.call || 0) * 0.4;
        ctx.drawImage(G.spr.glow, -46, -46, 92, 92);
        ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
      }
      cap(ctx, 0, 0, 1);
      ctx.restore();
    }
  };
  function cap(ctx, x, y, big) {
    const w = big ? 46 : 26, h = big ? 18 : 12;
    ctx.fillStyle = '#ff7a2e'; W_round(ctx, x - w / 2, y - h / 2, w, h, h * 0.45); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.fillRect(x - w / 2 + 4, y - h / 2 + 2, w - 8, 2);
    ctx.fillStyle = '#d7dde3'; ctx.beginPath(); ctx.arc(x, y, h * 0.32, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#6d757e'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x - h * 0.2, y); ctx.lineTo(x + h * 0.2, y); ctx.stroke();
  }
  function lamp(ctx, x, y, r, col, act, t) {
    ctx.fillStyle = act > 0.1 ? col : '#5b6672';
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    if (act > 0.1) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = act * (0.6 + 0.4 * Math.sin(t * 12));
      ctx.drawImage(G.spr.glow, x - r * 3, y - r * 3, r * 6, r * 6); ctx.restore();
    }
  }
  // 「さわってね」の輪 (使われずに車が来ているとき)
  function hintRing(ctx, x, y, r, a, t) {
    if (a < 0.03) return;
    const ph = (t * 1.1) % 1;
    ctx.save();
    ctx.strokeStyle = `rgba(255,255,255,${a * (1 - ph) * 0.85})`; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(x, y, r * (0.55 + ph * 0.45), 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = `rgba(255,230,120,${a * 0.55})`; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x, y, r * 0.5, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }
  function drawFloorFoam(ctx, v, t) {
    const fs = C.foamSpr;
    for (let j = 0; j < FLOOR_N; j++) {
      const h = S.floor[j];
      if (h < 0.04) continue;
      const x = FLOOR_X0 + j * FLOOR_DX;
      if (x < v.x0 - 60 || x > v.x1 + 60) continue;
      const n = 1 + Math.min(3, Math.floor(h * 1.4));
      for (let i = 0; i < n; i++) {
        const s = (13 + h * 10) * (1 - i * 0.18);
        const yy = GY + 34 - i * s * 0.9 - h * 4;
        ctx.drawImage(fs[(j + i) % 3], x - s + Math.sin(j * 1.7 + i) * 6, yy - s * 0.8, s * 2, s * 1.6);
      }
    }
  }

  function motor(ctx, sx, c, t) {
    const g = ctx.createLinearGradient(sx - 30, 0, sx + 30, 0);
    g.addColorStop(0, '#7f8c99'); g.addColorStop(0.4, '#eef2f5'); g.addColorStop(1, '#6c7986');
    const sh = c.wob > 0 ? Math.sin(t * 37) * 2 * Math.min(1, c.wob) : 0;
    ctx.fillStyle = '#5a6672'; ctx.fillRect(sx - 6 + sh, 176, 12, 22);
    ctx.fillStyle = g; W_round(ctx, sx - 28 + sh, 172, 56, 30, 8); ctx.fill();
    ctx.fillStyle = '#ff7a2e'; ctx.fillRect(sx - 28 + sh, 188, 56, 4);
    // 上のキャップ
    if (!c.partOff) cap(ctx, sx + sh, 170, 0);
    else { ctx.fillStyle = '#2b333b'; W_round(ctx, sx - 9, 166, 18, 8, 3); ctx.fill(); }
    lamp(ctx, sx + 18 + sh, 181, 4.5, c.over > 0.3 ? '#ff9d1c' : '#ffd23a', S.act[c === S.ctl.brushA ? 'brushA' : 'brushB'] || (c.over > 0.3 ? 1 : 0), t);
  }

  function beam(ctx, sx, accent, t, act, hint, kind) {
    ctx.fillStyle = '#3d4f63'; W_round(ctx, sx - 34, 180, 68, 34, 6); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(sx - 30, 183, 60, 3);
    ctx.fillStyle = accent; ctx.fillRect(sx - 34, 196, 68, 5);
    ctx.fillStyle = '#1e2731';
    for (let i = -2; i <= 2; i++) ctx.fillRect(sx + i * 12 - 3, 212, 6, 6);
    // 何が出るかのマーク (しずく / あわ)
    ctx.fillStyle = '#ffffff';
    if (kind === 'foam') {
      for (const b of [[-8, -1, 5], [3, -3, 4], [10, 1, 3]]) { ctx.beginPath(); ctx.arc(sx + b[0], 189 + b[1], b[2], 0, Math.PI * 2); ctx.fill(); }
    } else {
      ctx.fillStyle = kind === 'rinse' ? '#bff0ff' : '#cfe8ff';
      ctx.beginPath(); ctx.moveTo(sx, 181); ctx.quadraticCurveTo(sx + 7, 189, sx + 6, 192); ctx.arc(sx, 191, 6, 0.1, Math.PI - 0.1); ctx.quadraticCurveTo(sx - 7, 189, sx, 181); ctx.fill();
      if (kind === 'rinse') { ctx.beginPath(); ctx.arc(sx + 13, 191, 3.5, 0, Math.PI * 2); ctx.arc(sx - 13, 191, 3.5, 0, Math.PI * 2); ctx.fill(); }
    }
    if (act > 0.05) {
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = act * (0.6 + 0.4 * Math.sin(t * 12));
      ctx.drawImage(G.spr.glow, sx - 30, 168, 60, 60);
      ctx.restore();
    }
    hintRing(ctx, sx, 197, 70, hint, t);
  }

  function sprayFan(ctx, car, sx, half, a, t, rgb, alpha) {
    const pts = [];
    for (let i = 0; i <= 6; i++) {
      const x = sx - half + i * (half * 2 / 6);
      pts.push([x, Math.min(GY + 40, carTopWorld(car, x))]);
    }
    const g = ctx.createLinearGradient(0, 214, 0, GY);
    g.addColorStop(0, rgb + (alpha * a) + ')'); g.addColorStop(1, rgb + (alpha * 0.45 * a) + ')');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(sx - 26, 216); ctx.lineTo(sx + 26, 216);
    for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,' + (0.55 * a) + ')'; ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (let i = 0; i < 14; i++) {
      const u = (i + 0.5) / 14, x0 = sx - 24 + u * 48, idx = Math.min(6, Math.floor(u * 7));
      const x1 = pts[idx][0], y1 = pts[idx][1];
      const ph = ((t * 3.2 + i * 0.37) % 1);
      const ya = 216 + (y1 - 216) * ph, yb = Math.min(y1, ya + 40);
      const xa = x0 + (x1 - x0) * ph, xb = x0 + (x1 - x0) * Math.min(1, ph + 40 / (y1 - 216));
      ctx.moveTo(xa, ya); ctx.lineTo(xb, yb);
    }
    ctx.stroke();
  }

  // ---- タップの当たり判定 (ワールド座標)。手前に描いたものから順に ----
  F.hitStation = function (car, wx, wy) {
    // サイドブラシ (車より手前)
    for (const k of ['brushA', 'brushB']) if (Math.abs(wx - ST[k]) < 92 && wy > 160 && wy < 535) return k;
    if (Math.abs(wx - ST.wheel) < 52 && wy > GY - 96 && wy < GY + 40) return 'wheel';
    if (Math.abs(wx - ST.dry) < 92 && wy > 150 && wy < S.dryY + 64) return 'dry';
    if (Math.hypot(wx - ST.top, wy - S.topY) < 118 || (Math.abs(wx - ST.top) < 130 && wy > 150 && wy < S.topY)) return 'top';
    for (const k of ['pre', 'foam', 'rinse']) {
      if (Math.abs(wx - ST[k]) < 78 && wy > 150 && wy < Math.max(232, carTopWorld(car, wx) + 6)) return k;
    }
    return null;
  };
})();
