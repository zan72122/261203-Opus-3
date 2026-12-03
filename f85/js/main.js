'use strict';
// 進行・入力・ループ
(function () {
  const U = F85.U, W = F85.W, P = F85.P, Rv = F85.Rv, TD = F85.TD;
  const cv = document.getElementById('c');
  const ctx = cv.getContext('2d', { alpha: false });
  const Q = new URLSearchParams(location.search);
  const SPEED = parseFloat(Q.get('speed') || '1');
  const SEEK = parseFloat(Q.get('seek') || '0');

  // 物語の時計 tau（雨を呼ぶと少し速く進む）
  const T = {
    RAIN0: 5, FLOOD: [7, 24], ERODE: [12, 29], RIV: [21, 27], BREACH: [28, 33],
    DRY: [34, 46], SEAL: [35, 45], CALM: [39, 47], CLEAR: [34, 42], VEG: [46, 62],
    LAKE: 45, DESC: 50, DESC_LEN: 13, REPLAY: 72,
  };
  F85.T = T;
  const st = { W: 0, E: 0, b: 0, c: 0, calm: 0, veg: 0, mud: 0, riv: 0, dark: 0 };
  const sim = { parts: [], glints: [], clumps: [], ripples: [], drops: [], clouds: [], trail: 0, postOn: false };
  F85.st = st; F85.sim = sim;
  let tau = 0, boost = 0, lastTap = -99, tapCount = 0, nextAuto = T.RAIN0;
  let chimeDone = false, breachDone = false;
  const G = { mode: 'top', descent: 0, w: 0, h: 0, dpr: 1, q: 1 };
  F85.G = G;
  const rnd = U.rng(77);

  function initParticles() {
    sim.parts.length = 0;
    const L = W.cur.s[W.cur.n - 1];
    for (let i = 0; i < 190; i++) {
      sim.parts.push({ id: i, post: false, d: rnd() * L, lat: (rnd() * 2 - 1) * 0.78, len: 6 + rnd() * 9, sp: 0.75 + rnd() * 0.5, a: 1 });
    }
  }

  function updateState() {
    const sm = U.smooth;
    st.W = sm(T.FLOOD[0], T.FLOOD[1], tau) * (1 - sm(T.DRY[0], T.DRY[1], tau));
    st.E = sm(T.ERODE[0], T.ERODE[1], tau);
    st.riv = sm(T.RIV[0], T.RIV[1], tau) * (1 - sm(T.BREACH[0] + 1, T.BREACH[1], tau));
    st.b = sm(T.BREACH[0], T.BREACH[1], tau);
    st.c = sm(T.SEAL[0], T.SEAL[1], tau);
    st.calm = sm(T.CALM[0], T.CALM[1], tau);
    st.veg = sm(T.SEAL[1] - 3, T.VEG[1], tau) * 0.85;
    st.mud = sm(8, 20, tau) * (1 - sm(36, 50, tau));
    const rainAuto = sm(T.RAIN0, T.RAIN0 + 5, tau) * (1 - sm(T.CLEAR[0] - 1, T.CLEAR[0] + 3, tau));
    let cl = 0;
    for (const c of sim.clouds) cl += c.a;
    st.dark = U.clamp(Math.max(rainAuto * 0.7, cl * 0.3), 0, 1) * (1 - sm(T.CLEAR[0], T.CLEAR[1], tau));
    if (W.update(st.E)) Rv.invalidate();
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
    if (inLoop && st.c > 0) return bd < w * W.taper(bi, st.c);
    if (bd < w) return true;
    if (st.b > 0.3 && W.distTo(W.S, x, y, 1) < w * st.b) return true;
    return false;
  }
  F85.onWater = onWater;

  function addCloud(x, y, s) {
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
    sim.clouds.push({ x, y, s: s || 0.8 + rnd() * 0.5, a: 0, v: (rnd() * 3) | 0, vx: 9 + rnd() * 6, life: 0, out: false });
  }

  const tmp = {};
  function simulate(dt) {
    const w = Rv.width(st);
    // 雲
    if (tau >= nextAuto && tau < T.CLEAR[0] - 3) {
      if (sim.clouds.filter((c) => !c.out).length < 4) addCloud(250 + rnd() * 1100, 120 + rnd() * 600);
      nextAuto = tau + 4.5;
    }
    for (const c of sim.clouds) {
      c.life += dt;
      c.x += c.vx * dt;
      const clearing = tau > T.CLEAR[0] - 1;
      if (clearing) { c.out = true; c.x += c.vx * dt * 3; }
      if (c.out) c.a = Math.max(0, c.a - dt * (sim.clouds.length > 7 ? 1.2 : 0.45));
      else c.a = Math.min(1, c.a + dt * 1.5);
      if (c.life > 16) c.out = true;
    }
    for (let i = sim.clouds.length - 1; i >= 0; i--) if (sim.clouds[i].out && sim.clouds[i].a <= 0) sim.clouds.splice(i, 1);
    // 雨つぶ
    for (const c of sim.clouds) {
      const n = c.a * dt * 90 * c.s;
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
    // 流れの粒
    const pre = W.cur, L = pre.s[pre.n - 1];
    const sU = pre.s[W.iU], sD = pre.s[W.iD];
    const post = st.b > 0 ? W.getPostRoute() : null;
    const v0 = 16 + 55 * st.W;
    for (const q of sim.parts) {
      const prev = q.d;
      let f = 1;
      if (!q.post && q.d > sU && q.d < sD) {
        f = 1 - 0.97 * st.b;
        q.a = 1 - st.c;
      } else q.a = Math.min(1, q.a + dt);
      q.d += v0 * q.sp * f * dt;
      if (!q.post && prev <= sU && q.d > sU && post && rnd() < st.b) q.post = true;
      const len = q.post && post ? post.s[post.n - 1] : L;
      if (q.d > len || (q.a < 0.02 && st.c > 0.95)) {
        q.d = rnd() * 60; q.post = post ? rnd() < st.b : false; q.a = 0;
      }
      q.len = (6 + 9 * ((q.id * 7) % 10) / 10) * (1 + st.W);
    }
    // きらめき
    const gRate = (1 - st.dark) * 14 + st.calm * 10;
    if (rnd() < gRate * dt) {
      let x, y;
      if (st.calm > 0.3 && rnd() < 0.55) {
        const i = W.iU + ((rnd() * (W.iD - W.iU)) | 0);
        if (W.taper(i, st.c) > 0.6) {
          const o = (rnd() * 2 - 1) * w * 0.35;
          x = pre.x[i] + pre.nx[i] * o; y = pre.y[i] + pre.ny[i] * o;
        }
      } else {
        U.at(post && rnd() < st.b ? post : pre, rnd() * L, tmp);
        const o = (rnd() * 2 - 1) * w * 0.38;
        x = tmp.x + pre.nx[tmp.i] * o * 0 + (rnd() - 0.5) * w * 0.5; y = tmp.y + (rnd() - 0.5) * w * 0.5;
        if (!onWater(x, y)) x = undefined;
      }
      if (x !== undefined) sim.glints.push({ x, y, t: 0, max: 0.5 + rnd() * 0.8, s: 1.5 + rnd() * 2 });
    }
    for (let i = sim.glints.length - 1; i >= 0; i--) { const g = sim.glints[i]; g.t += dt; if (g.t > g.max) sim.glints.splice(i, 1); }
    // 首の岸がくずれる
    if (st.E > 0.05 && st.E < 0.995 && st.W > 0.4 && rnd() < dt * 5) {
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
    if (tau > T.LAKE - 0.5) sim.trail = Math.min(2, sim.trail + dt * 0.45);
  }

  function addRipple(x, y, grow, a, max) {
    if (sim.ripples.length > 90) return;
    sim.ripples.push({ x, y, rad: 1, grow: grow * 3, life: max, max, a });
  }
  F85.addRipple = addRipple;

  // ---------- 入力（どこを触っても良い） ----------
  function onTap(e) {
    e.preventDefault();
    if (F85.A) F85.A.resume();
    const r = cv.getBoundingClientRect();
    const sx = e.clientX - r.left, sy = e.clientY - r.top;
    lastTap = tau; tapCount++;
    if (G.mode === 'persp' || G.mode === 'descent') {
      if (F85.PV && F85.PV.tap) F85.PV.tap(sx, sy, G);
      return;
    }
    const [x, y] = TD.toWorld(sx, sy);
    if (tau < T.CLEAR[0] - 2) {
      addCloud(U.clamp(x, 100, 1500), U.clamp(y - 60, 0, 1000));
      boost = Math.min(1.5, boost + 0.45);
      if (F85.A) F85.A.blip(0);
    } else {
      for (let k = 0; k < 3; k++) addRipple(x, y, 10 + k * 6, 0.9, 1.2 + k * 0.3);
      if (F85.A) F85.A.blip(1);
    }
  }
  cv.addEventListener('pointerdown', onTap, { passive: false });
  ['touchstart', 'touchmove', 'gesturestart', 'dblclick', 'contextmenu'].forEach((ev) =>
    document.addEventListener(ev, (e) => e.preventDefault(), { passive: false }));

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
  function drawHint(time) {
    const idle = tau - lastTap;
    if (tau > T.CLEAR[0] - 4 || tau < 2.5 || idle < 6 && tapCount > 0) return;
    const a = U.smooth(2.5, 3.5, tau) * (tapCount > 0 ? U.smooth(6, 7, idle) : 1) * (1 - U.smooth(T.CLEAR[0] - 5, T.CLEAR[0] - 4, tau));
    if (a <= 0) return;
    const [hx, hy] = TD.toScreen(800, 175);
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
    boost = Math.max(0, boost - dt * 0.12);
    tau += dt * (tau < T.CLEAR[0] ? 1 + boost : 1);
    updateState();
    simulate(dt);
    if (!chimeDone && tau > T.LAKE) { chimeDone = true; if (F85.A) F85.A.chime(); }
    if (!breachDone && tau > T.BREACH[0] + 1) { breachDone = true; if (F85.A) F85.A.whoosh(); }
    if (F85.A) F85.A.update(st, tau, G);
    const PV = F85.PV;
    if (PV && tau >= T.DESC) {
      G.descent = U.clamp((tau - T.DESC) / T.DESC_LEN, 0, 1);
      if (G.mode === 'top') { PV.init(); G.mode = 'descent'; PV.begin(G, st); }
      if (G.descent >= 1) G.mode = 'persp';
    }
    if (G.mode === 'top') {
      TD.render(ctx, st, sim, time);
      drawHint(time);
    } else {
      PV.render(ctx, G, st, time, tau);
    }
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

  F85.restart = function () {
    tau = 0; boost = 0; lastTap = -99; tapCount = 0; nextAuto = T.RAIN0;
    chimeDone = false; breachDone = false;
    sim.clouds.length = 0; sim.drops.length = 0; sim.ripples.length = 0; sim.glints.length = 0; sim.clumps.length = 0;
    sim.trail = 0;
    G.mode = 'top'; G.descent = 0;
    W.lastE = -1; W.update(0); Rv.invalidate();
    initParticles();
    if (F85.PV) F85.PV.reset();
  };
  F85.getTau = () => tau;

  // ---------- 起動 ----------
  P.init();
  W.build();
  Rv.initPattern(ctx);
  initParticles();
  resize();
  // 遠近用のテクスチャは、始まってから少しあとに作る（最初の画面を早く出す）
  if (F85.PV) setTimeout(() => F85.PV.init(), SEEK > 0 ? 0 : 1500);
  if (SEEK > 0) { tau = SEEK; lastTap = SEEK; tapCount = 1; nextAuto = SEEK; }
  requestAnimationFrame((n) => { last = n; requestAnimationFrame(frame); });
})();
