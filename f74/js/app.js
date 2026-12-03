// f74 磁性流体 — 入力・磁石の動き・おまかせ演出・描画ループ・負荷に応じた画質調整
(function () {
  'use strict';
  const F74 = window.F74;
  const params = new URLSearchParams(location.search);
  const DEBUG = params.has('debug');

  const bg = document.getElementById('bg'),
    fg = document.getElementById('fg');
  const bctx = bg.getContext('2d'),
    fctx = fg.getContext('2d');

  const sim = new F74.Sim(+params.get('n') || 224);
  const ren = new F74.Renderer();
  let view, front, dpr;
  let dprCap = 2;
  let q = +params.get('q') || 0.56;
  const qFixed = params.has('q');
  const Q_MIN = 0.36,
    Q_MAX = 0.9;

  // 磁石：x,y = 真下の液面の位置、zb = 液面から磁石の底までの高さ
  const H_MAG = 0.13;
  const Z_START = 0.93,
    Z_REST = 0.96,
    Z_LOW = 0.42,
    Z_AUTO = 0.47;
  const mag = { x: 0.34, y: 0.18, zb: Z_START, zt: Z_START + H_MAG, hx: 0.24, hy: 0.065, rr: 0.021, vx: 0, vy: 0 };
  const target = { x: mag.x, y: mag.y };
  let zRest = Z_START;

  let time = 0;
  let lastInput = 0;
  let everTouched = false;
  let hold = 0;
  let autoOn = false,
    autoT = 0,
    autoFrom = { x: 0, y: 0 };

  const pointers = new Map();
  let activeId = null;
  let mode = 'abs',
    anchor = null,
    anchorMag = null;

  // ---------- レイアウト ----------
  function resize() {
    const W = Math.max(200, window.innerWidth),
      H = Math.max(200, window.innerHeight);
    dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    for (const c of [bg, fg]) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
      c.style.width = W + 'px';
      c.style.height = H + 'px';
    }
    view = new F74.View(W, H);
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    F74.Scene.drawBackground(bctx, view);
    front = F74.Scene.buildFront(view, dpr);
    setupRenderer();
    prevMag = null;
    fctx.setTransform(1, 0, 0, 1, 0, 0);
    fctx.clearRect(0, 0, fg.width, fg.height);
  }
  function setupRenderer() {
    ren.setup(view, q);
    ren.bindSim(sim);
  }

  // ---------- 入力（どこを触ってもよい。精密さはいらない） ----------
  function clampDish(p, r) {
    const l = Math.hypot(p.x, p.y);
    if (l > r) {
      p.x *= r / l;
      p.y *= r / l;
    }
    return p;
  }
  function magnetScreenHit(sx, sy) {
    const X = view.px(mag.x, mag.y, 0);
    const yt = view.py(mag.x, mag.y + mag.hy, mag.zt),
      yb = view.py(mag.x, mag.y - mag.hy, mag.zb);
    const s = view.s(mag.y);
    const w = mag.hx * s + 30,
      pad = 30;
    return sx > X - w && sx < X + w && sy > yt - pad && sy < yb + pad;
  }
  function groundAt(sx, sy) {
    // 指先より少し奥（画面では上）に山ができるようにして、指で隠れにくくする
    return view.unproject(sx, sy - view.S * 0.07, 0);
  }
  function setFromPointer(sx, sy) {
    if (mode === 'rel') {
      const p = view.unproject(sx, sy, 0);
      target.x = anchorMag.x + (p.x - anchor.x);
      target.y = anchorMag.y + (p.y - anchor.y);
    } else {
      const p = groundAt(sx, sy);
      target.x = p.x;
      target.y = p.y;
    }
    clampDish(target, 0.78);
  }
  function onDown(e) {
    e.preventDefault();
    try {
      fg.setPointerCapture(e.pointerId);
    } catch (err) {}
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    activeId = e.pointerId;
    if (magnetScreenHit(e.clientX, e.clientY)) {
      mode = 'rel';
      anchor = view.unproject(e.clientX, e.clientY, 0);
      anchorMag = { x: mag.x, y: mag.y };
    } else mode = 'abs';
    setFromPointer(e.clientX, e.clientY);
    touchInput();
    F74.Sound && F74.Sound.unlock();
  }
  function onMove(e) {
    if (!pointers.has(e.pointerId)) return;
    e.preventDefault();
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (e.pointerId === activeId) {
      setFromPointer(e.clientX, e.clientY);
      touchInput();
    }
  }
  function onUp(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (e.pointerId === activeId) {
      const it = pointers.entries().next();
      if (!it.done) {
        activeId = it.value[0];
        mode = 'abs';
        setFromPointer(it.value[1].x, it.value[1].y);
      } else {
        activeId = null;
      }
    }
    touchInput();
  }
  function touchInput() {
    lastInput = time;
    everTouched = true;
    hold = 1.8; // 短くタップしても、しばらく磁石は下がり続ける
    if (autoOn) autoOn = false;
    zRest = Z_REST;
  }
  fg.addEventListener('pointerdown', onDown, { passive: false });
  fg.addEventListener('pointermove', onMove, { passive: false });
  fg.addEventListener('pointerup', onUp);
  fg.addEventListener('pointercancel', onUp);
  fg.addEventListener('lostpointercapture', onUp);
  fg.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

  // ---------- 磁石の動き ----------
  function updateControl(dt) {
    const touching = activeId !== null;
    if (!touching && hold > 0) hold -= dt;
    // しばらく誰も触らなければ、磁石がひとりでに近づいてくる（おまかせ演出）
    const idle = time - lastInput;
    if (!touching && !autoOn && idle > (everTouched ? 14 : 5.5)) {
      autoOn = true;
      autoT = 0;
      autoFrom = { x: mag.x, y: mag.y };
    }
    if (autoOn) {
      autoT += dt;
      const px = 0.3 * Math.sin(autoT * 0.31 + 0.3) + 0.08 * Math.sin(autoT * 0.83);
      const py = 0.2 * Math.sin(autoT * 0.47 + 1.9) - 0.04;
      let w = autoT / 5;
      w = w > 1 ? 1 : w * w * (3 - 2 * w);
      target.x = autoFrom.x + (px - autoFrom.x) * w;
      target.y = autoFrom.y + (py - autoFrom.y) * w;
    }
  }

  function updateMagnet(dt) {
    const touching = activeId !== null;
    const k = 1 - Math.exp(-dt * 5.5);
    let dx = (target.x - mag.x) * k,
      dy = (target.y - mag.y) * k;
    const maxStep = 1.4 * dt;
    const l = Math.hypot(dx, dy);
    if (l > maxStep) {
      dx *= maxStep / l;
      dy *= maxStep / l;
    }
    mag.x += dx;
    mag.y += dy;
    const ivx = dx / dt,
      ivy = dy / dt;
    const kv = 1 - Math.exp(-dt * 12);
    mag.vx += (ivx - mag.vx) * kv;
    mag.vy += (ivy - mag.vy) * kv;

    let zT, tau;
    if (touching || hold > 0) {
      zT = Z_LOW;
      tau = 5.0;
    } else if (autoOn) {
      zT = Z_AUTO + 0.05 * Math.sin(autoT * 0.23);
      tau = autoT < 8 ? 6.0 : 3.0;
    } else {
      zT = zRest;
      tau = 6.5;
    }
    mag.zb += (zT - mag.zb) * (1 - Math.exp(-dt / tau));
    // 触られていない間はふわふわ揺れて「さわってね」と誘う
    const bob = !touching && !autoOn && hold <= 0 ? 0.01 * Math.sin(time * 1.7) : 0;
    mag.zb += bob * dt * 1.7;
    mag.zt = mag.zb + H_MAG;
  }

  // ---------- ループ ----------
  let last = performance.now();
  let slowDraw = 0;
  let emaWork = 8,
    emaFrame = 16.7,
    lastAdapt = 0,
    fps = 60;
  const stats = { sim: 0, ren: 0, draw: 0 };
  const dbg = DEBUG ? document.getElementById('dbg') : null;
  if (dbg) dbg.style.display = 'block';

  // 前のフレームで磁石を描いた範囲（そこだけ消せばよい）
  let prevMag = null;
  function magnetRect() {
    const x0 = Math.min(view.px(mag.x - mag.hx, mag.y - mag.hy, 0), view.px(mag.x - mag.hx, mag.y + mag.hy, 0));
    const x1 = Math.max(view.px(mag.x + mag.hx, mag.y - mag.hy, 0), view.px(mag.x + mag.hx, mag.y + mag.hy, 0));
    const y1 = view.py(mag.x, mag.y - mag.hy, mag.zb);
    return [x0 - 4, -2, x1 + 4, y1 + 4];
  }
  function draw() {
    fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const mr = magnetRect();
    fctx.clearRect(ren.bx - 1, ren.by - 1, ren.bwCss + 2, ren.bhCss + 2);
    fctx.clearRect(front.x - 1, front.y - 1, front.w + 2, front.h + 2);
    if (prevMag) fctx.clearRect(prevMag[0], prevMag[1], prevMag[2] - prevMag[0], prevMag[3] - prevMag[1]);
    prevMag = mr;
    fctx.imageSmoothingEnabled = true;
    fctx.drawImage(ren.canvas, ren.bx, ren.by, ren.bwCss, ren.bhCss);
    fctx.drawImage(front.canvas, front.x, front.y, front.w, front.h);
    F74.Scene.drawMagnet(fctx, view, mag);
  }

  function frame(now) {
    // 120Hz の画面（iPad Pro）では 60Hz に間引いて、熱と電池を節約する
    if (now - last < 12.5) {
      requestAnimationFrame(frame);
      return;
    }
    let dt = (now - last) / 1000;
    const rawDt = dt;
    last = now;
    if (dt > 1 / 20) dt = 1 / 20;
    if (dt <= 0) dt = 1 / 60;
    time += dt;
    updateControl(dt);
    updateMagnet(dt);
    const t0 = performance.now();
    sim.step(dt, mag);
    const t1 = performance.now();
    ren.render(mag);
    const t2 = performance.now();
    draw();
    const t3 = performance.now();
    stats.sim = stats.sim * 0.9 + (t1 - t0) * 0.1;
    stats.ren = stats.ren * 0.9 + (t2 - t1) * 0.1;
    stats.draw = stats.draw * 0.9 + (t3 - t2) * 0.1;
    emaWork = emaWork * 0.92 + (t3 - t0) * 0.08;
    emaFrame = emaFrame * 0.95 + Math.min(100, rawDt * 1000) * 0.05;
    fps = 1000 / emaFrame;
    if (F74.Sound) F74.Sound.update(dt, sim);

    // 負荷に応じて液面の解像度を調整（iPad で重くなりすぎないように）
    if (!qFixed && time - lastAdapt > 1.2 && time > 1.5) {
      lastAdapt = time;
      // 計算（JS）が重いときは液面の解像度を下げる
      if (emaWork > 11 && q > Q_MIN) {
        q = Math.max(Q_MIN, q - 0.06);
        setupRenderer();
      } else if (emaWork < 6.5 && emaFrame < 20 && q < Q_MAX) {
        q = Math.min(Q_MAX, q + 0.04);
        setupRenderer();
      }
      // 計算は軽いのに画面の更新が遅いときは、画面の合成が重い → キャンバスの密度を下げる
      if (emaFrame > 26 && emaWork < emaFrame * 0.6 && time > 4) slowDraw++;
      else slowDraw = 0;
      if (slowDraw >= 3 && dprCap > 1) {
        dprCap = Math.max(1, dprCap - 0.25);
        slowDraw = 0;
        resize();
      }
    }
    if (dbg && ((time * 4) | 0) !== (((time - dt) * 4) | 0)) {
      dbg.textContent =
        'fps ' + fps.toFixed(0) +
        ' | sim ' + stats.sim.toFixed(1) + ' ren ' + stats.ren.toFixed(1) + ' draw ' + stats.draw.toFixed(1) +
        ' ms | q ' + q.toFixed(2) + ' ' + ren.bw + 'x' + ren.bh +
        ' | spikes ' + sim.ns + ' up ' + sim.erupted + ' | b ' + sim.bCenter.toFixed(2) +
        ' | z ' + mag.zb.toFixed(2) + (autoOn ? ' auto' : '');
    }
    requestAnimationFrame(frame);
  }

  window.addEventListener('resize', () => {
    resize();
  });
  resize();
  requestAnimationFrame((t) => {
    last = t;
    requestAnimationFrame(frame);
  });

  // テスト用（ヘッドレス確認）
  window.__f74 = {
    sim: sim,
    ren: ren,
    mag: mag,
    get view() {
      return view;
    },
    get q() {
      return q;
    },
    stats: function () {
      return {
        fps: fps,
        work: emaWork,
        sim: stats.sim,
        ren: stats.ren,
        draw: stats.draw,
        q: q,
        dpr: dpr,
        bw: ren.bw,
        bh: ren.bh,
        spikes: sim.ns,
        erupted: sim.erupted,
        b: sim.bCenter,
        zb: mag.zb,
        auto: autoOn,
        time: time,
      };
    },
    screenOf: function (x, y, z) {
      return { x: view.px(x, y, z), y: view.py(x, y, z) };
    },
  };
})();
