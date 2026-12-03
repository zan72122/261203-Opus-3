'use strict';
// 進行・入力・ループ
(function () {
  const U = F85.U, W = F85.W, P = F85.P, Rv = F85.Rv, TD = F85.TD;
  const cv = document.getElementById('c');
  const ctx = cv.getContext('2d', { alpha: false });
  const Q = new URLSearchParams(location.search);
  const SPEED = parseFloat(Q.get('speed') || '1');
  const SEEK = parseFloat(Q.get('seek') || '0');

  // 時計 tau（遊びの経過時間）。DESC/REPLAY は湖ができた時刻から決まる
  const T = { RAIN0: 5, DESC: 1e9, DESC_LEN: 13, REPLAY: 1e9 };
  F85.T = T;
  const Gm = F85.Gm;
  const st = { W: 0, E: 0, b: 0, c: 0, calm: 0, veg: 0, mud: 0, riv: 0, dark: 0, lmud: 0, deep: 0 };
  const sim = { parts: [], glints: [], clumps: [], ripples: [], drops: [], clouds: [], trail: 0, postOn: false };
  F85.st = st; F85.sim = sim;
  let tau = 0, lastTap = -99, lastCloud = -99, tapCount = 0, nextAuto = T.RAIN0, baked = false;
  const G = { mode: 'top', descent: 0, w: 0, h: 0, dpr: 1, q: 1 };
  F85.G = G;
  F85.LOG = Q.has('log');
  const rnd = U.rng((Date.now() ^ 0x5f85) >>> 0);

  function initParticles() {
    sim.parts.length = 0;
    const L = W.cur.s[W.cur.n - 1];
    for (let i = 0; i < 190; i++) {
      sim.parts.push({ id: i, post: false, d: rnd() * L, lat: (rnd() * 2 - 1) * 0.78, len: 6 + rnd() * 9, sp: 0.75 + rnd() * 0.5, a: 1 });
    }
  }

  function updateState() {
    Gm.toSt(st);
    let cl = 0;
    for (const c of sim.clouds) cl += c.a * Math.min(2.2, c.s * (c.heavy || 1));
    st.dark = U.clamp(cl * 0.22, 0, 1);
    sim.postOn = st.b > 0;
  }

  function onWater(x, y) {
    const w = Rv.width(st) / 2;
    const p = W.cur;
    let bd = 1e9, bi = 0;
    for (let i = 0; i < p.n; i += 2) {
      const d = (p.x[i] - x) ** 2 + (p.y[i] - y) ** 2;
      if (d < bd) { bd = d; bi = i; }
    }
    bd = Math.sqrt(bd);
    const inLoop = bi > W.iU && bi < W.iD;
    if (inLoop && st.c > 0) { if (bd < w * W.taper(bi, st.c)) return true; }
    else if (bd < w) return true;
    if (st.b > 0.3 && W.distTo(W.S, x, y, 1) < w * st.b) return true;
    for (const po of Gm.ponds) {
      if (po.fill < 0.4) continue;
      if (po.kind === 'straight') { if (W.distTo(po.path, x, y, 2) < W.W0 * 0.4 * po.fill) return true; }
      else if (Math.hypot(po.x - x, po.y - y) < po.r * 0.85 * Math.sqrt(po.fill)) return true;
    }
    for (const pd of Gm.puddles) if (pd.r > 8 && (pd.x - x) ** 2 + (pd.y - y) ** 2 < pd.r * pd.r * 0.8) return true;
    return false;
  }
  F85.onWater = onWater;

  function addCloud(x, y, s, auto) {
    // 雲は多くても 6 つ。いちばん古い雲から消していく
    const live = sim.clouds.filter((c) => !c.out);
    if (live.length >= 6) live[0].out = true;
    // 消えかけの雲がたまりすぎたら、いちばん薄いものをすぐ取りのぞく（重さ対策）
    while (sim.clouds.length >= 9) {
      let k = -1, ka = 2;
      sim.clouds.forEach((c, i) => { if (c.out && c.a < ka) { ka = c.a; k = i; } });
      if (k < 0) break;
      sim.clouds.splice(k, 1);
    }
    const c = { x, y, s: s || 0.8 + rnd() * 0.5, a: 0, v: (rnd() * 3) | 0, vx: 9 + rnd() * 6, life: 0, out: false, heavy: 1, born: tau, pop: 0, auto: !!auto };
    sim.clouds.push(c);
    return c;
  }
  function cloudAt(x, y) {
    let best = null, bd = 1e9;
    for (const c of sim.clouds) {
      if (c.out) continue;
      const d = Math.hypot(c.x - x, c.y - y);
      if (d < 100 * c.s && d < bd) { bd = d; best = c; }
    }
    return best;
  }

  const tmp = {};
  function simulate(dt) {
    const w = Rv.width(st);
    // 雲（近道が切れるまでは、ときどき雲が来る）
    if (Gm.phase === 'meander' && tau >= nextAuto && tau >= Gm.quietUntil) {
      if (sim.clouds.filter((c) => !c.out).length < 4) addCloud(250 + rnd() * 1100, 120 + rnd() * 600, 0, true);
      nextAuto = tau + 4.5;
    }
    for (const c of sim.clouds) {
      c.life += dt;
      c.x += c.vx * dt * (c.blow ? 6 : 1);
      c.pop = Math.max(0, c.pop - dt * 3);
      if (c.out) c.a = Math.max(0, c.a - dt * (c.blow ? 1.1 : sim.clouds.length > 7 ? 1.2 : 0.45));
      else c.a = Math.min(1, c.a + dt * 1.5);
      if (c.life > 16) c.out = true;
    }
    for (let i = sim.clouds.length - 1; i >= 0; i--) if (sim.clouds[i].out && sim.clouds[i].a <= 0) sim.clouds.splice(i, 1);
    // 雨つぶ
    for (const c of sim.clouds) {
      const n = c.a * dt * 90 * c.s * Math.min(2, c.heavy);
      for (let k = 0; k < n || (k === 0 && rnd() < n); k++) {
        if (sim.drops.length > 320) break;
        const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 150 * c.s;
        sim.drops.push({ x: c.x + Math.cos(a) * r - 10, y: c.y + Math.sin(a) * r * 0.8 - 30, life: 0.25 + rnd() * 0.25 });
      }
    }
    for (let i = sim.drops.length - 1; i >= 0; i--) {
      const d = sim.drops[i];
      d.life -= dt; d.x += 22 * dt; d.y += 75 * dt;
      if (d.life <= 0) {
        if (rnd() < 0.45 && onWater(d.x, d.y)) addRipple(d.x, d.y, 5, 0.7, 0.5);
        sim.drops.splice(i, 1);
      }
    }
    // 流れの粒（満杯のせきで止まる）
    const pre = W.cur, L = pre.s[pre.n - 1];
    const sU = pre.s[W.iU], sD = pre.s[W.iD];
    const post = st.b > 0 ? W.getPostRoute() : null;
    const v0 = 16 + 55 * Math.min(1.2, st.W);
    const blkPre = Gm.blockS(false), blkPost = post ? Gm.blockS(true) : null;
    for (const q of sim.parts) {
      const prev = q.d;
      let f = 1;
      if (!q.post && q.d > sU && q.d < sD) {
        f = 1 - 0.97 * st.b;
        q.a = 1 - st.c;
      } else q.a = Math.min(1, q.a + dt);
      q.d += v0 * q.sp * f * dt;
      if (!q.post && prev <= sU && q.d > sU && post && rnd() < st.b) q.post = true;
      const blk = q.post ? blkPost : blkPre;
      let stop = false;
      if (blk) for (const sb of blk) if (prev < sb && q.d >= sb) stop = true;
      const len = q.post && post ? post.s[post.n - 1] : L;
      if (stop || q.d > len || (q.a < 0.02 && st.c > 0.95)) {
        q.d = rnd() * 60; q.post = post ? rnd() < st.b : false; q.a = 0;
      }
      q.len = (6 + 9 * ((q.id * 7) % 10) / 10) * (1 + Math.min(1, st.W));
    }
    // せきの下流は水が止まる：その区間の粒を消す
    if (blkPre.length) {
      for (const q of sim.parts) {
        if (q.post) continue;
        for (const sb of blkPre) if (q.d > sb && q.d < sb + 400) q.a = Math.min(q.a, 0.15);
      }
    }
    // きらめき
    const gRate = (1 - st.dark) * 14 + st.calm * 10;
    if (rnd() < gRate * dt) {
      let x, y;
      if (st.calm > 0.3 && rnd() < 0.55) {
        const i = W.iU + ((rnd() * (W.iD - W.iU)) | 0);
        if (W.taper(i, st.c) > 0.6) {
          const o = (rnd() * 2 - 1) * w * 0.35 * W.lakeK;
          x = pre.x[i] + pre.nx[i] * o; y = pre.y[i] + pre.ny[i] * o;
        }
      } else {
        U.at(post && rnd() < st.b ? post : pre, rnd() * L, tmp);
        x = tmp.x + (rnd() - 0.5) * w * 0.5; y = tmp.y + (rnd() - 0.5) * w * 0.5;
        if (!onWater(x, y)) x = undefined;
      }
      if (x !== undefined) sim.glints.push({ x, y, t: 0, max: 0.5 + rnd() * 0.8, s: 1.5 + rnd() * 2 });
    }
    for (let i = sim.glints.length - 1; i >= 0; i--) { const g = sim.glints[i]; g.t += dt; if (g.t > g.max) sim.glints.splice(i, 1); }
    // 首の岸がくずれる
    if (st.E > 0.05 && st.E < 0.995 && st.W > 0.3 && Gm.phase === 'meander' && rnd() < dt * 5) {
      const p = W.cur;
      const side = rnd() < 0.5 ? 0 : 1;
      const i = (side ? W.iB : W.iA) + (((rnd() * 2 - 1) * 10) | 0);
      const ax = p.x[W.iA], ay = p.y[W.iA], bx = p.x[W.iB], by = p.y[W.iB];
      let ux = bx - ax, uy = by - ay; const l = Math.hypot(ux, uy); ux /= l; uy /= l;
      const sg = side ? -1 : 1;
      const x = p.x[i] + ux * sg * (w / 2 + 4), y = p.y[i] + uy * sg * (w / 2 + 4);
      sim.clumps.push({ x, y, vx: -ux * sg * 14, vy: -uy * sg * 14, r: 1.5 + rnd() * 2.5, life: 0.7 });
    }
    for (let i = sim.clumps.length - 1; i >= 0; i--) {
      const q = sim.clumps[i];
      q.life -= dt; q.x += q.vx * dt; q.y += q.vy * dt;
      if (q.life <= 0) { addRipple(q.x, q.y, 4, 0.45, 0.6); sim.clumps.splice(i, 1); }
    }
    for (let i = sim.ripples.length - 1; i >= 0; i--) {
      const r = sim.ripples[i];
      r.life -= dt; r.rad += r.grow * dt;
      if (r.life <= 0) sim.ripples.splice(i, 1);
    }
    if (Gm.lakeT >= 0 && tau > Gm.lakeT - 0.3) sim.trail = Math.min(2, sim.trail + dt * 0.45);
  }

  function addRipple(x, y, grow, a, max) {
    if (sim.ripples.length > 90) return;
    sim.ripples.push({ x, y, rad: 1, grow: grow * 3, life: max, max, a });
  }
  F85.addRipple = addRipple;

  // ---------- 入力（どこを触っても良い。触る場所・回数・間隔・長押し・順番で変わる） ----------
  const ptrs = new Map();
  function act(sx, sy) {
    const A = F85.A, FX = F85.FX;
    if (FX.hitSun(sx, sy, G)) { Gm.sun(tau, false); return { k: 'sun' }; }
    const [x, y] = TD.toWorld(sx, sy);
    const tg = Gm.classify(x, y);
    tg.x = x; tg.y = y;
    switch (tg.k) {
      case 'puddle': Gm.drain(tg.pd, 1); break;
      case 'stain': Gm.clean(tg.pd, x, y); break;
      case 'lake':
      case 'pond':
        for (let k = 0; k < 3; k++) addRipple(x, y, 10 + k * 6, 0.9, 1.2 + k * 0.3);
        if (Gm.phase === 'lake' && tg.k === 'lake') FX.lakeTap(x, y);
        if (A) A.blip(1);
        break;
      case 'river':
        if (Gm.phase === 'lake') { for (let k = 0; k < 3; k++) addRipple(x, y, 10 + k * 6, 0.9, 1.2 + k * 0.3); if (A) A.blip(1); break; }
        tg.dam = Gm.stone(tg, x, y, tau);
        break;
      case 'dig': { const wet = Gm.dig(tg.site, x, y, 1); if (A) A.dig(wet); break; }
      case 'hole': Gm.digHole(tg, x, y, 1); if (A) A.dig(false); break;
      default: {
        if (Gm.phase === 'lake') { FX.birdsUp(x, y); if (A) A.tweet(0.8); break; }
        const c = cloudAt(x, y + 40);
        if (c) {
          c.heavy = Math.min(3, c.heavy + 0.45); c.pop = 1; c.life = Math.max(0, c.life - 3);
          tg.k = 'cloud'; tg.c = c;
          if (A) A.blip(2);
        } else {
          tg.k = 'cloud'; tg.c = addCloud(U.clamp(x, 100, 1500), U.clamp(y - 60, 0, 1000));
          // 連打すると雨が強くなる
          if (tau - lastCloud < 0.8) tg.c.heavy = 1.6;
          if (A) A.blip(0);
        }
        lastCloud = tau;
      }
    }
    return tg;
  }
  // 長押しの続き
  function hold(p, dt) {
    const tg = p.tg, A = F85.A;
    p.acc += dt;
    switch (tg.k) {
      case 'sun': Gm.sunHot = Math.min(1, Gm.sunHot + dt * 0.5); Gm.sunGlow = 1; break;
      case 'cloud':
        if (tg.c && !tg.c.out) { tg.c.s = Math.min(2.1, tg.c.s + dt * 0.45); tg.c.heavy = Math.min(3, tg.c.heavy + dt * 0.35); tg.c.life = Math.min(tg.c.life, 6); }
        break;
      case 'puddle': if (tg.pd.r > 0) { tg.pd.r = Math.max(0, tg.pd.r - dt * tg.pd.rMax * 0.9); tg.pd.drain = 1; if (p.acc > 0.35) { p.acc = 0; if (A) A.drain(); } } break;
      case 'dig': if (p.acc > 0.22 && Gm.phase === 'meander') { p.acc = 0; const wet = Gm.dig(tg.site, tg.x, tg.y, 0.8); if (A) A.dig(wet); } break;
      case 'hole': if (p.acc > 0.3) { p.acc = 0; Gm.digHole(tg, tg.x, tg.y, 1); if (A) A.dig(false); } break;
      case 'river': if (p.acc > 0.26 && Gm.phase !== 'lake') { p.acc = 0; tg.dam = Gm.stone(tg, tg.x, tg.y, tau); } break;
      case 'lake': case 'pond': if (p.acc > 0.45) { p.acc = 0; addRipple(tg.x, tg.y, 12, 0.8, 1.3); } break;
      default: break;
    }
  }
  function pos(e) { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  function onDown(e) {
    e.preventDefault();
    if (F85.A) F85.A.resume();
    const [sx, sy] = pos(e);
    lastTap = tau; tapCount++;
    if (G.mode === 'persp' || G.mode === 'descent') {
      if (F85.PV && F85.PV.tap) F85.PV.tap(sx, sy, G);
      return;
    }
    const tg = act(sx, sy);
    ptrs.set(e.pointerId, { sx, sy, t0: tau, tg, acc: 0 });
  }
  function onMove(e) {
    const p = ptrs.get(e.pointerId);
    if (!p) return;
    const [sx, sy] = pos(e);
    if (Math.hypot(sx - p.sx, sy - p.sy) > 46) ptrs.delete(e.pointerId);
  }
  function onUp(e) { ptrs.delete(e.pointerId); }
  cv.addEventListener('pointerdown', onDown, { passive: false });
  cv.addEventListener('pointermove', onMove);
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => cv.addEventListener(ev, onUp));
  ['touchstart', 'touchmove', 'gesturestart', 'dblclick', 'contextmenu'].forEach((ev) =>
    document.addEventListener(ev, (e) => e.preventDefault(), { passive: false }));
  function holds(dt) {
    if (G.mode !== 'top') { ptrs.clear(); return; }
    for (const p of ptrs.values()) {
      if (tau - p.t0 > 0.45) { hold(p, dt); lastTap = tau; }
    }
  }
  F85.debugTap = (x, y) => { const [sx, sy] = TD.toScreen(x, y); return act(sx, sy); };

  // ---------- 画面サイズ ----------
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2) * G.q;
    G.w = w; G.h = h; G.dpr = dpr;
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    cv.style.width = w + 'px'; cv.style.height = h + 'px';
    TD.resize(w, h, dpr);
    if (F85.PV) F85.PV.resize(G);
  }
  let rzT = 0;
  window.addEventListener('resize', () => { clearTimeout(rzT); rzT = setTimeout(resize, 150); });

  // ---------- 手のヒント（文字なし） ----------
  // どこを触ればよいか迷っていそうなとき：雨雲の空・首のシャベル・太陽を指す
  function hintTarget() {
    const idle = tau - lastTap;
    if (Gm.phase === 'lake' || tau < 2.5) return null;
    if (Gm.flood > 0.04 && idle > 2.5) {
      let live = 0;
      for (const c of sim.clouds) if (!c.out) live++;
      if (live > 0 || Gm.sunGlow < 0.15) {
        const q = F85.FX.sunGeom(G);
        return [q.x - q.R * 0.2, q.y + q.R * 0.2, U.smooth(2.5, 3.5, idle)];
      }
      // 太陽のあとは、いちばん大きな水たまりを指す
      let big = null;
      for (const pd of Gm.puddles) if (pd.r > 12 && (!big || pd.r > big.r) && pd.x > TD.ox + 40 && pd.y > TD.oy + 40) big = pd;
      if (big) { const s = TD.toScreen(big.x, big.y); return [s[0], s[1], U.smooth(2.5, 3.5, idle)]; }
    }
    if (Gm.phase !== 'meander') return null;
    if (tapCount === 0) {
      const sky = TD.toScreen(800, 175);
      if (tau < 14) return [sky[0], sky[1], U.smooth(2.5, 3.5, tau)];
      const nk = TD.toScreen(W.neck.x, W.neck.y + 6);
      return ((tau / 5) | 0) % 2 ? [nk[0], nk[1], 1] : [sky[0], sky[1], 1];
    }
    if (idle < 7) return null;
    const a = U.smooth(7, 8, idle);
    if (((tau / 5) | 0) % 2) { const nk = TD.toScreen(W.neck.x, W.neck.y + 6); return [nk[0], nk[1], a]; }
    const sky = TD.toScreen(800, 175);
    return [sky[0], sky[1], a];
  }
  function drawHint(time) {
    const tg = hintTarget();
    if (!tg || tg[2] <= 0) return;
    const [hx, hy, a] = tg;
    const ph = (time * 1.1) % 1;
    const press = ph < 0.25 ? Math.sin((ph / 0.25) * Math.PI) : 0;
    const s = Math.min(G.w, G.h) / 700;
    ctx.save();
    ctx.setTransform(G.dpr, 0, 0, G.dpr, 0, 0);
    ctx.globalAlpha = a;
    // 触れた所の輪
    if (ph > 0.1) {
      const rr = (ph - 0.1) * 70 * s;
      ctx.strokeStyle = `rgba(255,255,255,${(0.8 * (1 - ph)).toFixed(3)})`;
      ctx.lineWidth = 4 * s;
      ctx.beginPath(); ctx.arc(hx + 6 * s, hy + 6 * s, rr + 8 * s, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.translate(hx + 6 * s, hy + 6 * s + (1 - press) * 10 * s);
    ctx.scale(s * (1 - press * 0.06), s * (1 - press * 0.06));
    ctx.fillStyle = 'rgba(20,30,20,0.28)';
    ctx.save(); ctx.translate(5, 7); hand(ctx); ctx.fill(); ctx.restore();
    ctx.fillStyle = '#fff6ea';
    hand(ctx);
    ctx.fill();
    ctx.restore();
  }
  function rr(c, x, y, w, h, r) {
    c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  // 指さしの手（ひとつの輪郭で）
  function hand(c) {
    c.beginPath();
    c.moveTo(-8, 4);
    c.arc(0, 4, 8, Math.PI, 0);          // 人さし指の先
    c.lineTo(8, 40);
    c.arc(15, 40, 7, Math.PI, 0);         // 中指
    c.arc(29, 46, 7, Math.PI, 0);         // 薬指
    c.arc(42, 53, 6.5, Math.PI, 0);       // 小指
    c.lineTo(48.5, 80);
    c.quadraticCurveTo(48, 104, 26, 108);
    c.lineTo(8, 108);
    c.quadraticCurveTo(-10, 104, -16, 86);
    c.lineTo(-30, 62);
    c.quadraticCurveTo(-34, 54, -26, 52);
    c.quadraticCurveTo(-18, 52, -8, 66);
    c.closePath();
  }

  // ---------- ループ ----------
  let last = performance.now(), time = 0;
  const perf = { acc: 0, n: 0, slow: 0 };
  F85.perf = perf;
  function frame(now) {
    let dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const fdt = dt;
    dt *= SPEED;
    time += dt;
    tau += dt;
    step(dt);
    if (F85.A) F85.A.update(st, tau, G);
    const PV = F85.PV;
    if (PV && Gm.lakeT >= 0 && !baked && tau >= Gm.lakeT + 2.6) { baked = true; PV.bake(); }
    if (PV && tau >= T.DESC) {
      G.descent = U.clamp((tau - T.DESC) / T.DESC_LEN, 0, 1);
      if (G.mode === 'top') { if (!baked) { baked = true; PV.bake(); } G.mode = 'descent'; PV.begin(G, st); }
      if (G.descent >= 1) G.mode = 'persp';
    }
    if (G.mode === 'top') {
      TD.render(ctx, st, sim, time);
      drawHint(time);
    } else {
      PV.render(ctx, G, st, time, tau);
    }
    F85.FX.ui(ctx, G, time, tau);
    // 重さの見張り：1フレームの処理時間が長いときだけ解像度を下げる
    const work = performance.now() - now;
    perf.acc += fdt; perf.n++; perf.work = (perf.work || 0) + work;
    if (perf.acc > 2.5) {
      const avg = perf.acc / perf.n, wk = perf.work / perf.n;
      F85.fps = 1 / avg; F85.workMs = wk;
      if (wk > 15 && G.q > 0.6 && !Q.has('noadapt')) { G.q = Math.max(0.6, G.q - 0.15); perf.slow++; resize(); }
      perf.acc = 0; perf.n = 0; perf.work = 0;
    }
    requestAnimationFrame(frame);
  }

  // シミュレーションを1こま進める
  function step(dt) {
    holds(dt);
    Gm.update(dt, tau, sim.clouds);
    if (Gm.lakeT >= 0) { T.DESC = Gm.lakeT + 5.5; T.REPLAY = Gm.lakeT + 27; }
    updateState();
    simulate(dt);
  }

  F85.restart = function () {
    tau = 0; lastTap = -99; lastCloud = -99; tapCount = 0; nextAuto = T.RAIN0; baked = false;
    T.DESC = 1e9; T.REPLAY = 1e9;
    sim.clouds.length = 0; sim.drops.length = 0; sim.ripples.length = 0; sim.glints.length = 0; sim.clumps.length = 0;
    sim.trail = 0;
    ptrs.clear();
    G.mode = 'top'; G.descent = 0;
    Gm.reset();
    W.lastE = -1; W.update(0); Rv.invalidate();
    initParticles();
    if (F85.FX) F85.FX.reset();
    if (F85.PV) F85.PV.reset();
  };
  F85.getTau = () => tau;
  F85.ff = function (sec) { // デバッグ：描かずに先へ進める
    const n = Math.round(sec * 30);
    for (let i = 0; i < n; i++) { tau += 1 / 30; step(1 / 30); }
  };

  // ---------- 起動 ----------
  P.init();
  W.build();
  Gm.init();
  Rv.initPattern(ctx);
  initParticles();
  resize();
  // 遠近用の下地は、始まってから少しあとに作る（最初の画面を早く出す）
  if (F85.PV) setTimeout(() => F85.PV.prep(), SEEK > 0 ? 0 : 1500);
  if (SEEK > 0) { F85.ff(SEEK); lastTap = tau; tapCount = 1; }
  requestAnimationFrame((n) => { last = n; requestAnimationFrame(frame); });
})();
