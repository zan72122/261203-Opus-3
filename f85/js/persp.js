'use strict';
// 余韻：上空から湖のほとりへ降りていく遠近描画（行ごとの drawImage による地面の透視）
(function () {
  const U = F85.U, W = F85.W, P = F85.P, Rv = F85.Rv, TD = F85.TD;
  const PV = {};
  F85.PV = PV;

  const RN = { x0: -350, y0: -450, x1: 1950, y1: 1650 };
  const RF = { x0: -3400, y0: -5600, x1: 5000, y1: 2400 };
  let levels = null;       // 地面テクスチャ（細かい順）
  let panoW = null;        // 横につなげた空パノラマ
  let iv = null, ig = null; // 内部キャンバス
  let grassFG = null;
  const cam = { x: 0, y: 0, h: 1, th: Math.PI / 2, f: 1 };
  const V = { Wi: 0, Hi: 0, ri: 1 };
  let start = null;
  let detail = null, gl = null, gctx = null, tuftSpr = null, rl = null, rctx = null, cacheOK = false;
  const tufts = [];
  const TUFT_N = 5;
  const birds = [], ripples = [];
  let nearTrees = [];

  // ---------- 地面テクスチャ ----------
  // prep：結果に関係ない下地（起動して少しあと）／bake：できた湖の形で仕上げる（湖ができたとき）
  PV.ready = false;
  let nearBase = null, farBase = null, nearC = null, farC = null;
  PV.prep = function () {
    if (PV.ready) return;
    PV.ready = true;
    const t0 = performance.now();
    const kn = 1.0;
    nearBase = U.canvas((RN.x1 - RN.x0) * kn, (RN.y1 - RN.y0) * kn);
    P.paintGround(nearBase.getContext('2d'), { k: kn, ox: RN.x0, oy: RN.y0 }, nearBase.width, nearBase.height, { far: true });
    const kf = 0.16;
    farBase = U.canvas((RF.x1 - RF.x0) * kf, (RF.y1 - RF.y0) * kf);
    const gf = farBase.getContext('2d');
    P.paintGround(gf, { k: kf, ox: RF.x0, oy: RF.y0 }, farBase.width, farBase.height, { far: true });
    gf.setTransform(kf, 0, 0, kf, -RF.x0 * kf, -RF.y0 * kf);
    woods(gf);
    farRivers(gf);
    gf.setTransform(1, 0, 0, 1, 0, 0);
    nearC = U.canvas(nearBase.width, nearBase.height);
    farC = U.canvas(farBase.width, farBase.height);
    // 空を横につなげる
    panoW = U.canvas(P.PW + 1600, P.PH);
    const gp = panoW.getContext('2d');
    gp.drawImage(P.pano, 0, 0);
    gp.drawImage(P.pano, P.PW, 0);
    // 近くの地面の細かい草の模様（透明な明暗）
    detail = makeDetail();
    // 足もとの草むら（カメラの前の野原）
    tufts.length = 0;
    const rt = U.rng(515);
    const E = W.CAM_END;
    const tn = U.makeNoise(77, 64);
    for (let k = 0; k < 6000 && tufts.length < 900; k++) {
      const y = E.y - 12 - Math.pow(rt(), 0.8) * 170;
      const x = E.x + (rt() * 2 - 1) * (40 + (E.y - y) * 0.75);
      const dens = tn(x / 9, y / 9);
      if (rt() > Math.pow(dens, 3) * 2.2) continue;
      if (W.distTo(W.base, x, y, 2) < W.W0 / 2 + 6) continue;
      tufts.push({ x, y, v: (rt() * TUFT_N) | 0, s: 0.35 + rt() * 0.6 });
    }
    tuftSpr = makeTufts();
    PV.prepMs = performance.now() - t0;
  };

  PV.bake = function () {
    if (!PV.ready) PV.prep();
    const t0 = performance.now();
    const Gm = F85.Gm, st = F85.st, FX = F85.FX;
    const stF = { W: 0, E: st.E, b: st.b, c: st.c, calm: 1, mud: 0, riv: 0, dark: 0,
      veg: Math.max(st.veg, 0.3), lmud: st.lmud, deep: Math.max(st.deep, Gm.grade === 'great' ? 0.8 : 0) };
    Rv.invalidate();
    const kn = 1.0;
    const gn = nearC.getContext('2d');
    gn.setTransform(1, 0, 0, 1, 0, 0);
    gn.globalCompositeOperation = 'copy';
    gn.drawImage(nearBase, 0, 0);
    gn.globalCompositeOperation = 'source-over';
    gn.setTransform(kn, 0, 0, kn, -RN.x0 * kn, -RN.y0 * kn);
    FX.under(gn, stF, 0);
    Rv.draw(gn, stF, { tex: true });
    FX.ponds(gn, stF, 0, true);
    FX.lakeDeco(gn, stF, 0, 0, true);
    FX.dams(gn, stF);
    gn.setTransform(1, 0, 0, 1, 0, 0);
    Rv.invalidate();
    const kf = 0.16;
    const gf = farC.getContext('2d');
    gf.setTransform(1, 0, 0, 1, 0, 0);
    gf.globalCompositeOperation = 'copy';
    gf.drawImage(farBase, 0, 0);
    gf.globalCompositeOperation = 'source-over';
    gf.drawImage(nearC, (RN.x0 - RF.x0) * kf, (RN.y0 - RF.y0) * kf, (RN.x1 - RN.x0) * kf, (RN.y1 - RN.y0) * kf);
    const n1 = U.half(nearC), n2 = U.half(n1), f1 = U.half(farC), f2 = U.half(f1);
    levels = [
      { c: nearC, R: RN, k: kn }, { c: n1, R: RN, k: kn / 2 }, { c: n2, R: RN, k: kn / 4 },
      { c: farC, R: RF, k: kf, far: true }, { c: f1, R: RF, k: kf / 2, far: true }, { c: f2, R: RF, k: kf / 4, far: true },
    ];
    // 水辺の木（映り込み用）
    nearTrees = W.trees.filter((t) => !t.gone && t.kind !== 'bush' && W.distTo(W.cur, t.x, t.y, 3) < 120);
    cacheOK = false;
    PV.buildMs = performance.now() - t0;
    if (F85.LOG) console.log('[f85] bake ms', PV.buildMs.toFixed(0), 'prep ms', (PV.prepMs || 0).toFixed(0));
  };

  function woods(g) {
    const r = U.rng(606);
    for (let k = 0; k < 160; k++) {
      const x = RF.x0 + r() * (RF.x1 - RF.x0), y = RF.y0 + r() * (RF.y1 - RF.y0);
      if (x > RN.x0 - 100 && x < RN.x1 + 100 && y > RN.y0 - 100 && y < RN.y1 + 100) continue;
      const m = 6 + ((r() * 14) | 0), rad = 40 + r() * 110;
      g.fillStyle = 'rgba(38,58,28,0.9)';
      g.beginPath();
      for (let q = 0; q < m; q++) {
        const a = r() * Math.PI * 2, d = r() * rad;
        const cx = x + Math.cos(a) * d, cy = y + Math.sin(a) * d * 0.7, rr = 25 + r() * 45;
        g.moveTo(cx + rr, cy); g.arc(cx, cy, rr, 0, Math.PI * 2);
      }
      g.fill();
    }
  }
  function farRivers(g) {
    g.lineJoin = 'round'; g.lineCap = 'round';
    for (const p of [W.far, W.far2]) {
      g.strokeStyle = 'rgba(52,64,40,0.8)'; g.lineWidth = W.W0 + 10; P.strokePath(g, p, 0, p.n - 1, 1);
      g.strokeStyle = '#4f6c63'; g.lineWidth = W.W0; P.strokePath(g, p, 0, p.n - 1, 1);
    }
  }

  PV.reset = function () { start = null; birds.length = 0; ripples.length = 0; cacheOK = false; };

  PV.resize = function (G) {
    V.ri = Math.min(G.dpr, (860 * G.q) / G.h);
    V.Wi = Math.round(G.w * V.ri); V.Hi = Math.round(G.h * V.ri);
    iv = U.canvas(V.Wi, V.Hi);
    ig = iv.getContext('2d');
    grassFG = makeGrass(V.Wi, Math.round(V.Hi * 0.2));
    gl = U.canvas(V.Wi, V.Hi);
    gctx = gl.getContext('2d');
    rl = U.canvas(V.Wi, V.Hi);
    rctx = rl.getContext('2d');
    cacheOK = false;
    start = null;
  };

  PV.begin = function () { start = null; };

  // ---------- カメラの道すじ ----------
  function camAt(u, G) {
    if (!start) {
      start = { tx: TD.CX, ty: TD.CY, D: TD.h0 };
    }
    const E = W.CAM_END;
    const t1 = { x: E.x, y: E.y - E.h / Math.tan(E.th) };
    const D1 = E.h / Math.sin(E.th);
    const eT = U.ease(U.smooth(0, 0.75, u));
    const eD = U.smooth(0, 0.9, u);
    const eA = U.ease(U.smooth(0.22, 1, u));
    const th = U.lerp(Math.PI / 2 - 1e-4, E.th, eA);
    const D = Math.exp(U.lerp(Math.log(start.D), Math.log(D1), eD));
    const tx = U.lerp(start.tx, t1.x, eT), ty = U.lerp(start.ty, t1.y, eT);
    cam.th = th;
    cam.x = tx; cam.y = ty + D * Math.cos(th); cam.h = D * Math.sin(th);
    cam.f = V.Hi * TD.FOC;
    void G;
  }

  function proj(X, Y, Z, out) {
    const ct = Math.cos(cam.th), st = Math.sin(cam.th);
    const dX = X - cam.x, dY = Y - cam.y, dZ = Z - cam.h;
    const zc = -dY * ct - dZ * st;
    const yu = -dY * st + dZ * ct;
    out[0] = V.Wi / 2 + (cam.f * dX) / zc;
    out[1] = V.Hi / 2 - (cam.f * yu) / zc;
    out[2] = zc;
    return out;
  }

  // ---------- 描画 ----------
  const pr = [0, 0, 0], pr2 = [0, 0, 0];
  PV.render = function (ctx, G, st, time, tau) {
    const u = G.descent;
    camAt(u, G);
    const Wi = V.Wi, Hi = V.Hi, f = cam.f, th = cam.th, h = cam.h;
    const ct = Math.cos(th), sn = Math.sin(th);
    const g = ig;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.imageSmoothingEnabled = true;
    g.fillStyle = '#9fb6c4';
    g.fillRect(0, 0, V.Wi, V.Hi);
    // 地平線の行
    const hr = Hi / 2 - f * Math.tan(th);
    const drift = (time * 5) % P.PW;
    const PK = P.PK, PH = P.PH;
    const sw = (Wi / f) * PK;
    const sx0 = drift + P.PW / 2 - sw / 2;
    const sxw = ((sx0 % P.PW) + P.PW) % P.PW;
    const elevY = (a) => PH * (1 - U.clamp(a, 0, Math.PI / 2) / (Math.PI / 2));
    // 1) 空
    if (hr > 0) {
      const top = Math.min(Hi, Math.ceil(hr));
      for (let r = 0; r < top; r += 3) {
        const a0 = -(th + Math.atan((r - Hi / 2) / f)), a1 = -(th + Math.atan((r + 3 - Hi / 2) / f));
        const y0 = elevY(a0), y1 = elevY(a1);
        g.drawImage(panoW, sxw, y0, sw, Math.max(0.5, y1 - y0), 0, r, Wi, 3);
      }
    }
    // 2) 水に映る空（地面の下に敷く）
    const rs = Math.max(0, Math.floor(hr) + 1);
    const calmRip = 1.2 + 1.2 * Math.sin(time * 0.3);
    for (let r = rs; r < Hi; r += 2) {
      let b0 = th + Math.atan((r - Hi / 2) / f), b1 = th + Math.atan((r + 2 - Hi / 2) / f);
      if (b0 > Math.PI / 2) b0 = Math.PI - b0;
      if (b1 > Math.PI / 2) b1 = Math.PI - b1;
      const y0 = elevY(b0), y1 = elevY(b1);
      const near = U.clamp((r - hr) / Hi, 0, 1);
      const rip = (Math.sin(r * 0.83 + time * 2.6) + 0.6 * Math.sin(r * 0.31 - time * 1.7)) * calmRip * (0.4 + 2 * near);
      const sxr = (((sxw + rip) % P.PW) + P.PW) % P.PW;
      g.drawImage(panoW, sxr, Math.max(0, Math.min(y0, y1)), sw, Math.max(0.5, Math.abs(y1 - y0)), 0, r, Wi, 2);
    }
    // 映る鳥
    drawBirds(g, time, hr, true);
    // 映る木（止まったら絵をとっておく）
    const still = u >= 1;
    if (!still || !cacheOK) {
      rctx.setTransform(1, 0, 0, 1, 0, 0);
      rctx.clearRect(0, 0, Wi, Hi);
      if (th < 1.25) drawTrees(rctx, time, true);
    }
    g.drawImage(rl, 0, 0);
    // 水の色（真上ほど水の色、斜めほど空が映る）
    if (rs < Hi) {
      const gr = g.createLinearGradient(0, rs, 0, Hi);
      for (let k = 0; k <= 8; k++) {
        const r = rs + ((Hi - rs) * k) / 8;
        let b = th + Math.atan((r - Hi / 2) / f);
        if (b > Math.PI / 2) b = Math.PI - b;
        const R = 0.45 + 0.55 * Math.pow(1 - Math.sin(Math.max(0.001, b)), 4);
        gr.addColorStop(k / 8, `rgba(36,66,78,${(1 - R).toFixed(3)})`);
      }
      g.fillStyle = gr;
      g.fillRect(0, rs, Wi, Hi - rs);
    }
    // 3) 地面（湖の所は透明なので、下の空が見える）
    if (!still || !cacheOK) buildGround(time, hr, rs, f, th, h, ct, sn, Wi, Hi, u);
    g.drawImage(gl, 0, 0);
    // 4) 波紋・きらめき・鳥
    drawRipples(g, time);
    if (u > 0.6) drawSparkles(g, time, u);
    drawBirds(g, time, hr, false);
    // 6) 手前の草
    const fgA = U.smooth(0.55, 0.95, u);
    if (fgA > 0 && grassFG) {
      const sway = Math.sin(time * 0.9) * 3;
      g.globalAlpha = fgA;
      g.drawImage(grassFG, sway - 6, Hi - grassFG.height + (1 - fgA) * 40, Wi + 12, grassFG.height);
      g.globalAlpha = 1;
    }
    cacheOK = still;
    finish(ctx, G, st, time, tau, u);
  };

  function buildGround(time, hr, rs, f, th, h, ct, sn, Wi, Hi, u) {
    const gg = gctx;
    gg.setTransform(1, 0, 0, 1, 0, 0);
    gg.globalCompositeOperation = 'source-over';
    gg.clearRect(0, 0, Wi, Hi);
    const rowsD = [];
    for (let r = rs; r < Hi;) {
      const step = r - hr < 50 ? 1 : 2;
      const v0 = r - Hi / 2, v1 = r + step - Hi / 2;
      const d0 = f * sn + v0 * ct, d1 = f * sn + v1 * ct;
      if (d0 <= 0.0001) { r += step; continue; }
      const F0 = (h * (f * ct - v0 * sn)) / d0, F1 = (h * (f * ct - v1 * sn)) / d1;
      const sm = (2 * h) / (d0 + d1);
      const Y0 = cam.y - F0, Y1 = cam.y - F1;
      const xL = cam.x - (sm * Wi) / 2, xR = cam.x + (sm * Wi) / 2;
      // 細かすぎず粗すぎない段を選ぶ
      let L = null;
      for (const lv of levels) {
        if (Y0 < lv.R.y0 || Y1 > lv.R.y1) continue;
        L = lv;
        if (sm * lv.k <= 1.5) break;
      }
      if (L) {
        const full = xL >= L.R.x0 && xR <= L.R.x1;
        if (!full && !L.far) {
          let FL = null;
          for (const lv of levels) {
            if (!lv.far || Y0 < lv.R.y0 || Y1 > lv.R.y1) continue;
            FL = lv;
            if (sm * lv.k <= 1.5) break;
          }
          if (FL) strip(gg, FL, xL, xR, Y0, Y1, sm, r, step);
        }
        strip(gg, L, xL, xR, Y0, Y1, sm, r, step);
        if (sm < 0.6) rowsD.push(r, step, sm, xL, xR, Y0, Y1);
      }
      r += step;
    }
    // 近くの地面に細かい草の質感（陸の上だけ）
    if (rowsD.length) {
      gg.globalCompositeOperation = 'source-atop';
      for (let q = 0; q < rowsD.length; q += 7) {
        const r = rowsD[q], step = rowsD[q + 1], sm = rowsD[q + 2];
        const xL = rowsD[q + 3], xR = rowsD[q + 4], Y0 = rowsD[q + 5], Y1 = rowsD[q + 6];
        const kd = Math.min(6, 740 / (sm * Wi));
        gg.globalAlpha = U.smooth(0.6, 0.25, sm) * 0.8;
        const sx = (((xL * kd) % 256) + 256) % 256, sy = (((Y0 * kd) % 256) + 256) % 256;
        gg.drawImage(detail, sx, sy, (xR - xL) * kd, Math.max(0.35, (Y1 - Y0) * kd), 0, r, Wi, step);
      }
      gg.globalAlpha = 1;
      gg.globalCompositeOperation = 'source-over';
    }
    // かすみ（陸の上だけ）
    gg.globalCompositeOperation = 'source-atop';
    fog(gg, hr, f, th, h, Hi, Wi);
    gg.globalCompositeOperation = 'source-over';
    // 木と草むら
    drawTrees(gg, time, false);
    if (th < 0.6) drawTufts(gg, time, 1 - U.smooth(0.3, 0.6, th));
    void u;
  }

  function finish(ctx, G, st, time, tau, u) {
    // 画面へ
    const fade = U.smooth(0, 0.05, u);
    if (fade < 1) TD.render(ctx, st, F85.sim, time);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = fade;
    ctx.drawImage(iv, 0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.globalAlpha = 1;
    ctx.setTransform(G.dpr, 0, 0, G.dpr, 0, 0);
    ctx.drawImage(TD.vig, 0, 0, G.w, G.h);
    if (tau > F85.T.REPLAY) drawReplay(ctx, G, time, tau);
    simulate(1 / 60);
  };

  function strip(g, L, xL, xR, Y0, Y1, sm, r, step) {
    const R = L.R, k = L.k;
    const xa = Math.max(xL, R.x0), xb = Math.min(xR, R.x1);
    if (xb <= xa) return;
    const dx = (xa - xL) / sm, dw = (xb - xa) / sm;
    const sy = (Y0 - R.y0) * k, sh = Math.max(0.35, (Y1 - Y0) * k);
    g.drawImage(L.c, (xa - R.x0) * k, sy, (xb - xa) * k, sh, dx, r, dw, step);
  }

  function fog(g, hr, f, th, h, Hi, Wi) {
    const r0 = Math.max(0, hr);
    if (r0 >= Hi) return;
    const ct = Math.cos(th), sn = Math.sin(th);
    const rowOf = (F) => Hi / 2 + (f * (h * ct - F * sn)) / (F * ct + h * sn);
    const gr = g.createLinearGradient(0, r0, 0, Hi);
    const Fs = [1e9, 9000, 6000, 4000, 2600, 1600, 900, 450];
    let any = false;
    for (const F of Fs) {
      const r = rowOf(F);
      if (r < r0 || r > Hi) continue;
      const a = F > 1e8 ? 1 : 1 - Math.exp(-F / 3800);
      gr.addColorStop((r - r0) / (Hi - r0), `rgba(186,202,206,${Math.min(1, a * 1.02).toFixed(3)})`);
      any = true;
    }
    if (!any) return;
    gr.addColorStop(1, 'rgba(186,202,206,0)');
    g.fillStyle = gr;
    g.fillRect(0, r0, Wi, Hi - r0);
  }

  // ---------- 木（球の集まり：上からでも横からでも木に見える） ----------
  const order = [];
  function drawTrees(g, time, refl) {
    const list = refl ? nearTrees : W.trees;
    const th = cam.th;
    const side = 1 - U.smooth(0.55, 1.15, th);
    order.length = 0;
    for (const t of list) {
      if (t.gone) continue;
      proj(t.x, t.y, 0, pr);
      if (pr[2] < 4) continue;
      const m = (60 * cam.f) / pr[2];
      if (pr[0] < -m || pr[0] > V.Wi + m || pr[1] < -m * 2 || pr[1] > V.Hi + m * 2) continue;
      order.push([pr[2], t]);
    }
    order.sort((a, b) => b[0] - a[0]);
    const sg = refl ? -1 : 1;
    for (const [z, t] of order) {
      const sw = Math.sin(time * 1.3 + t.x * 0.05) * 0.35;
      // 遠くて小さい木は球ひとつで
      const rm = (t.sp[0].r * cam.f) / z;
      if (rm < 2.6 && t.sp.length > 1) {
        let mx = 0, my = 0, mz = 0, mr = 0;
        for (const s of t.sp) { mx += s.dx; my += s.dy; mz += s.z; mr = Math.max(mr, s.r); }
        const n = t.sp.length;
        proj(t.x + mx / n, t.y + my / n, sg * (mz / n), pr);
        const r = (mr * 1.5 * cam.f) / pr[2];
        if (r < 0.4) continue;
        g.globalAlpha = refl ? 0.75 : 1;
        g.drawImage(side > 0.5 ? P.treeSide[t.sp[0].v] : P.treeTop[t.sp[0].v], pr[0] - r, pr[1] - r, r * 2, r * 2);
        g.globalAlpha = 1;
        continue;
      }
      // ポプラは横から見ると細長い一本の形
      if (t.kind === 'poplar' && side > 0.05) {
        const top = t.top, s0 = t.sp[0];
        proj(t.x, t.y, sg * t.trunk * 0.6, pr);
        proj(t.x, t.y, sg * top, pr2);
        const hgt = Math.abs(pr[1] - pr2[1]);
        const wd = (s0.r * 2.1 * cam.f) / pr[2];
        g.globalAlpha = (refl ? 0.75 : 1) * side;
        if (refl) { g.save(); g.translate(pr[0], pr2[1]); g.scale(1, -1); g.drawImage(P.poplar[s0.v], -wd / 2, 0, wd, hgt); g.restore(); }
        else g.drawImage(P.poplar[s0.v], pr[0] - wd / 2 + sw * 0, pr2[1], wd, hgt);
        g.globalAlpha = 1;
        if (side > 0.95) continue;
      }
      // 幹
      if (side > 0.05 && t.trunk > 0) {
        proj(t.x, t.y, 0, pr);
        proj(t.x, t.y, sg * t.trunk, pr2);
        g.strokeStyle = refl ? 'rgba(40,40,30,0.5)' : '#4a3f30';
        g.lineWidth = Math.max(1, (1.1 * cam.f) / pr[2]);
        g.globalAlpha = side;
        g.beginPath(); g.moveTo(pr[0], pr[1]); g.lineTo(pr2[0], pr2[1]); g.stroke();
        g.globalAlpha = 1;
      }
      for (const s of t.sp) {
        proj(t.x + s.dx + sw, t.y + s.dy, sg * s.z, pr);
        if (pr[2] < 2) continue;
        const r = (s.r * cam.f * 1.08) / pr[2];
        if (r < 0.4) continue;
        if (refl) g.globalAlpha = 0.75;
        if (side < 1) {
          g.globalAlpha = (refl ? 0.75 : 1) * (side > 0 ? 1 : 1);
          g.drawImage(P.treeTop[s.v], pr[0] - r, pr[1] - r, r * 2, r * 2);
        }
        if (side > 0 && t.kind !== 'poplar') {
          g.globalAlpha = (refl ? 0.75 : 1) * side;
          if (refl) { g.save(); g.translate(pr[0], pr[1]); g.scale(1, -1); g.drawImage(P.treeSide[s.v], -r, -r, r * 2, r * 2); g.restore(); }
          else g.drawImage(P.treeSide[s.v], pr[0] - r, pr[1] - r, r * 2, r * 2);
        }
        g.globalAlpha = 1;
      }
    }
  }

  // ---------- 鳥（空を横切る。湖にも映る） ----------
  function drawBirds(g, time, hr, refl) {
    if (!birds.length) return;
    g.strokeStyle = refl ? 'rgba(40,50,60,0.45)' : 'rgba(35,40,48,0.85)';
    g.lineCap = 'round';
    for (const b of birds) {
      const x = b.x * V.Wi, y0 = hr - b.e * V.Hi;
      const y = refl ? 2 * hr - y0 : y0;
      if (!refl && y > hr) continue;
      const s = b.s * V.Hi * (refl ? 1 : 1);
      const fl = Math.sin(time * 9 + b.ph) * 0.6;
      g.lineWidth = Math.max(1, s * 0.12);
      const dir = refl ? -1 : 1;
      g.beginPath();
      g.moveTo(x - s, y - s * fl * dir);
      g.quadraticCurveTo(x - s * 0.45, y - s * 0.25 * dir, x, y);
      g.quadraticCurveTo(x + s * 0.45, y - s * 0.25 * dir, x + s, y - s * fl * dir);
      g.stroke();
    }
  }

  function drawRipples(g, time) {
    for (const rp of ripples) {
      proj(rp.x, rp.y, 0, pr);
      if (pr[2] < 3) continue;
      const v = pr[1] - V.Hi / 2;
      const b = cam.th + Math.atan(v / cam.f);
      const rx = (rp.r * cam.f) / pr[2], ry = rx * Math.max(0.08, Math.sin(b));
      const a = (rp.life / rp.max) * 0.8;
      g.strokeStyle = `rgba(240,248,255,${a.toFixed(3)})`;
      g.lineWidth = Math.max(1, rx * 0.05);
      g.beginPath(); g.ellipse(pr[0], pr[1], rx, ry, 0, 0, Math.PI * 2); g.stroke();
    }
    void time;
  }

  // 湖面のきらめき（手前の湖面にだけ）
  const sparks = [];
  function drawSparkles(g, time, u) {
    const p = W.cur;
    if (Math.random() < 0.5 && sparks.length < 40) {
      const i = W.iU + ((Math.random() * (W.iD - W.iU)) | 0);
      if (W.taper(i, 1) > 0.7) {
        const o = (Math.random() * 2 - 1) * W.W0 * 0.4;
        const x = p.x[i] + p.nx[i] * o, y = p.y[i] + p.ny[i] * o;
        if (y > W.CAM_END.y - 160) sparks.push({ x, y, t: 0, m: 0.4 + Math.random() * 0.6 });
      }
    }
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (let k = sparks.length - 1; k >= 0; k--) {
      const sp = sparks[k];
      sp.t += 1 / 60;
      if (sp.t > sp.m) { sparks.splice(k, 1); continue; }
      proj(sp.x, sp.y, 0, pr);
      if (pr[2] < 3) continue;
      const a = Math.sin((sp.t / sp.m) * Math.PI) * U.smooth(0.6, 1, u);
      const s = Math.max(1, (0.9 * cam.f) / pr[2]);
      g.fillStyle = `rgba(255,252,235,${(0.75 * a).toFixed(3)})`;
      g.fillRect(pr[0] - s * 2, pr[1] - 0.6, s * 4, 1.2);
      g.fillRect(pr[0] - 0.6, pr[1] - s * 0.8, 1.2, s * 1.6);
    }
    g.restore();
    void time;
  }

  let birdT = 3;
  function simulate(dt) {
    birdT -= dt;
    if (birdT <= 0 && F85.G.descent > 0.7) {
      birdT = 9 + Math.random() * 8;
      spawnBirds();
    }
    for (let i = birds.length - 1; i >= 0; i--) {
      const b = birds[i];
      b.x += b.vx * dt; b.e += Math.sin(b.x * 6) * 0.0004;
      if (b.x < -0.2 || b.x > 1.2) birds.splice(i, 1);
    }
    for (let i = ripples.length - 1; i >= 0; i--) {
      const r = ripples[i];
      r.life -= dt; r.r += r.g * dt;
      if (r.life <= 0) ripples.splice(i, 1);
    }
  }
  function spawnBirds(x) {
    const n = 2 + ((Math.random() * 3) | 0);
    const dir = Math.random() < 0.5 ? 1 : -1;
    const bx = x !== undefined ? x : dir > 0 ? -0.1 : 1.1;
    const be = 0.06 + Math.random() * 0.16;
    for (let k = 0; k < n; k++) {
      birds.push({ x: bx - dir * k * 0.04, e: be + (Math.random() - 0.5) * 0.04 + k * 0.012, vx: dir * (0.05 + Math.random() * 0.01),
        s: 0.012 + Math.random() * 0.005, ph: Math.random() * 6 });
    }
  }

  // ---------- 触ったとき ----------
  PV.tap = function (sx, sy, G) {
    const T = F85.T;
    if (F85.getTau() > T.REPLAY && hitReplay(sx, sy, G)) { F85.restart(); return; }
    const xi = sx * V.ri, yi = sy * V.ri;
    const v = yi - V.Hi / 2;
    const ct = Math.cos(cam.th), sn = Math.sin(cam.th);
    const den = cam.f * sn + v * ct;
    if (den <= 0) {
      spawnBirds(xi / V.Wi);
      if (F85.A) F85.A.tweet();
      return;
    }
    const s = cam.h / den, F = s * (cam.f * ct - v * sn);
    const X = cam.x + (xi - V.Wi / 2) * s, Y = cam.y - F;
    if (F85.onWater(X, Y)) {
      for (let k = 0; k < 3; k++) ripples.push({ x: X, y: Y, r: 1 + k * 3, g: 9 + k * 3, life: 2 + k * 0.4, max: 2 + k * 0.4 });
      if (F85.A) F85.A.blip(1);
    } else {
      spawnBirds(xi / V.Wi);
      if (F85.A) F85.A.tweet();
    }
  };

  // ---------- もういちど（くるっと矢印） ----------
  function replayGeom(G) {
    const R = Math.max(34, Math.min(G.w, G.h) * 0.055);
    return { x: G.w - R * 1.6, y: G.h - R * 1.6, R };
  }
  function hitReplay(sx, sy, G) {
    const q = replayGeom(G);
    return Math.hypot(sx - q.x, sy - q.y) < q.R * 1.5;
  }
  function drawReplay(ctx, G, time, tau) {
    const q = replayGeom(G);
    const a = U.smooth(F85.T.REPLAY, F85.T.REPLAY + 2, tau);
    const pulse = 1 + Math.sin(time * 2.2) * 0.04;
    ctx.save();
    ctx.globalAlpha = a * 0.9;
    ctx.translate(q.x, q.y);
    ctx.scale(pulse, pulse);
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath(); ctx.arc(0, 0, q.R, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = q.R * 0.16;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 0, q.R * 0.52, -Math.PI * 0.35, Math.PI * 1.25); ctx.stroke();
    const ax = Math.cos(-Math.PI * 0.35) * q.R * 0.52, ay = Math.sin(-Math.PI * 0.35) * q.R * 0.52;
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.beginPath();
    ctx.moveTo(ax + q.R * 0.26, ay + q.R * 0.02);
    ctx.lineTo(ax - q.R * 0.12, ay - q.R * 0.22);
    ctx.lineTo(ax - q.R * 0.06, ay + q.R * 0.24);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function makeDetail() {
    const N = 256, t = U.canvas(N, N), x = t.getContext('2d');
    const img = x.createImageData(N, N), d = img.data;
    const n1 = U.makeNoise(61, 64), n2 = U.makeNoise(62, 128);
    for (let y = 0; y < N; y++) for (let i = 0; i < N; i++) {
      const v = n1((i / N) * 64, (y / N) * 64) * 0.6 + n2((i / N) * 128, (y / N) * 128) * 0.4;
      const k = (y * N + i) * 4;
      const lite = v > 0.52;
      d[k] = lite ? 170 : 25; d[k + 1] = lite ? 190 : 45; d[k + 2] = lite ? 110 : 15;
      d[k + 3] = Math.min(255, Math.abs(v - 0.52) * 2 * 150);
    }
    x.putImageData(img, 0, 0);
    const c = U.canvas(1024, 1024), g = c.getContext('2d');
    for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) g.drawImage(t, a * N, b * N);
    return c;
  }

  function makeTufts() {
    const out = [];
    for (let v = 0; v < TUFT_N; v++) {
      const w = 64, h = 48, c = U.canvas(w, h), g = c.getContext('2d');
      const r = U.rng(900 + v);
      const n = 14 + ((r() * 10) | 0);
      for (let k = 0; k < n; k++) {
        const x = w / 2 + (r() - 0.5) * w * 0.55, hh = h * (0.35 + r() * 0.6), lean = (r() - 0.5) * 22;
        const sh = 0.6 + r() * 0.55;
        g.strokeStyle = `rgb(${(74 * sh) | 0},${(98 * sh) | 0},${(44 * sh) | 0})`;
        g.lineWidth = 1.2 + r() * 1.6;
        g.lineCap = 'round';
        g.beginPath(); g.moveTo(x, h); g.quadraticCurveTo(x + lean * 0.3, h - hh * 0.6, x + lean, h - hh); g.stroke();
      }
      if (v % 2 === 0) {
        const col = v === 0 ? '#f4f1e6' : v === 2 ? '#f0d35a' : '#c6a8dc';
        for (let k = 0; k < 3; k++) {
          g.fillStyle = col;
          g.beginPath(); g.arc(w / 2 + (r() - 0.5) * 30, h * (0.2 + r() * 0.3), 2.6, 0, Math.PI * 2); g.fill();
        }
      }
      out.push(c);
    }
    return out;
  }

  const tOrder = [];
  function drawTufts(g, time, a) {
    tOrder.length = 0;
    for (const t of tufts) {
      proj(t.x, t.y, 0, pr);
      if (pr[2] < 3 || pr[0] < -80 || pr[0] > V.Wi + 80 || pr[1] > V.Hi + 60) continue;
      tOrder.push(pr[2], pr[0], pr[1], t.v, t.s);
    }
    g.globalAlpha = a;
    for (let q = 0; q < tOrder.length; q += 5) {
      const z = tOrder[q], x = tOrder[q + 1], y = tOrder[q + 2], v = tOrder[q + 3], s = tOrder[q + 4];
      const w = (3.2 * s * cam.f) / z, h = w * 0.75;
      if (w < 1.5) continue;
      g.drawImage(tuftSpr[v], x - w / 2 + Math.sin(time * 1.4 + x * 0.02) * w * 0.03, y - h, w, h);
    }
    g.globalAlpha = 1;
  }

  // ---------- 手前の草むら ----------
  function makeGrass(w, h) {
    const c = U.canvas(w + 12, h), g = c.getContext('2d');
    const r = U.rng(88);
    const n = Math.round(w * 0.9);
    for (let k = 0; k < n; k++) {
      const x = r() * (w + 12);
      const hh = h * (0.25 + Math.pow(r(), 1.5) * 0.75);
      const lean = (r() - 0.5) * h * 0.35;
      const sh = 0.55 + r() * 0.5;
      g.strokeStyle = `rgb(${(58 * sh) | 0},${(86 * sh) | 0},${(34 * sh) | 0})`;
      g.lineWidth = 1 + r() * 2.2;
      g.beginPath();
      g.moveTo(x, h + 2);
      g.quadraticCurveTo(x + lean * 0.3, h - hh * 0.6, x + lean, h - hh);
      g.stroke();
    }
    // 小さな野の花
    for (let k = 0; k < w * 0.03; k++) {
      const x = r() * w, y = h - h * (0.3 + r() * 0.6);
      const col = r() < 0.5 ? '#f4f1e6' : r() < 0.6 ? '#f0d35a' : '#b9a3d8';
      g.strokeStyle = 'rgba(60,85,35,0.9)'; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(x, h + 2); g.lineTo(x + (r() - 0.5) * 6, y); g.stroke();
      g.fillStyle = col;
      g.beginPath(); g.arc(x, y, 2 + r() * 2, 0, Math.PI * 2); g.fill();
    }
    // 下ほど暗く
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, 'rgba(20,35,15,0)');
    gr.addColorStop(1, 'rgba(20,35,15,0.35)');
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = gr; g.fillRect(0, 0, w + 12, h);
    return c;
  }
})();
