'use strict';
// 真上から見た描画（序盤〜転機）
(function () {
  const U = F85.U, W = F85.W, P = F85.P, Rv = F85.Rv;
  const TD = {};
  F85.TD = TD;
  TD.FOC = 1.0; // 焦点距離 / 画面の高さ（遠近カメラと合わせる）
  TD.CX = 800; TD.CY = 535;

  TD.resize = function (cssW, cssH, dpr) {
    TD.w = cssW; TD.h = cssH; TD.dpr = dpr;
    TD.S = Math.min(cssW / (cssW < cssH ? 1250 : 1450), cssH / 900);
    TD.ox = TD.CX - cssW / 2 / TD.S;
    TD.oy = TD.CY - cssH / 2 / TD.S;
    TD.h0 = (cssH * TD.FOC) / TD.S; // 真上カメラの高さ（世界単位）
    const k = TD.S * dpr;
    const bw = Math.round(cssW * dpr), bh = Math.round(cssH * dpr);
    if (!TD.bg || TD.bg.width !== bw || TD.bg.height !== bh) TD.bg = U.canvas(bw, bh);
    P.paintGround(TD.bg.getContext('2d'), { k, ox: TD.ox, oy: TD.oy }, bw, bh);
    // ふちを少し暗く
    TD.vig = U.canvas(cssW / 2, cssH / 2);
    const vg = TD.vig.getContext('2d');
    const gr = vg.createRadialGradient(cssW / 4, cssH / 4, Math.min(cssW, cssH) * 0.25, cssW / 4, cssH / 4, Math.hypot(cssW, cssH) / 4);
    gr.addColorStop(0, 'rgba(0,0,0,0)');
    gr.addColorStop(1, 'rgba(10,20,10,0.28)');
    vg.fillStyle = gr;
    vg.fillRect(0, 0, cssW / 2, cssH / 2);
  };

  TD.toScreen = (x, y) => [(x - TD.ox) * TD.S, (y - TD.oy) * TD.S];
  TD.toWorld = (sx, sy) => [sx / TD.S + TD.ox, sy / TD.S + TD.oy];

  const tmp = {};
  TD.render = function (ctx, st, sim, time) {
    const dpr = TD.dpr, S = TD.S;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(TD.bg, 0, 0);
    const k = S * dpr;
    ctx.setTransform(k, 0, 0, k, -TD.ox * k, -TD.oy * k);
    const FX = F85.FX, tau = F85.getTau();
    FX.under(ctx, st, time);
    const lakeRib = Rv.draw(ctx, st);
    const w = Rv.width(st);
    // 湖に空が映る
    if (lakeRib && st.calm > 0.01) drawLakeSky(ctx, lakeRib, st, time);
    FX.ponds(ctx, st, time, false);
    FX.lakeDeco(ctx, st, time, tau, false);
    // 水面の流れのすじ
    drawFlow(ctx, sim, st, w);
    // きらめき
    drawGlints(ctx, sim, time);
    // 崩れる土
    for (const q of sim.clumps) {
      ctx.fillStyle = `rgba(110,88,58,${Math.min(1, q.life * 2).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(q.x, q.y, q.r, 0, Math.PI * 2); ctx.fill();
    }
    // 波紋
    for (const r of sim.ripples) {
      const a = r.life / r.max;
      ctx.strokeStyle = `rgba(235,245,250,${(a * r.a).toFixed(3)})`;
      ctx.lineWidth = 1.2 + r.rad * 0.04;
      ctx.beginPath(); ctx.ellipse(r.x, r.y, r.rad, r.rad, 0, 0, Math.PI * 2); ctx.stroke();
    }
    FX.top(ctx, st, time, tau);
    // 湖ができた合図：きらめきが三日月をなぞる
    if (sim.trail > 0 && sim.trail < 1.4) drawTrail(ctx, st, sim.trail);
    // 木
    drawTrees(ctx, time);
    FX.birdsTop(ctx, time);
    // 雨雲の影と暗さ
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (st.dark > 0.005) {
      ctx.fillStyle = `rgba(40,52,70,${(0.24 * st.dark).toFixed(3)})`;
      ctx.fillRect(0, 0, TD.w, TD.h);
    }
    ctx.setTransform(k, 0, 0, k, -TD.ox * k, -TD.oy * k);
    for (const c of sim.clouds) {
      const R = 190 * c.s;
      const gr = ctx.createRadialGradient(c.x + 60, c.y + 40, 0, c.x + 60, c.y + 40, R);
      gr.addColorStop(0, `rgba(20,30,40,${(0.22 * c.a * Math.min(1.8, c.heavy || 1)).toFixed(3)})`);
      gr.addColorStop(1, 'rgba(20,30,40,0)');
      ctx.fillStyle = gr;
      ctx.fillRect(c.x + 60 - R, c.y + 40 - R, R * 2, R * 2);
    }
    // 雨
    drawRain(ctx, sim);
    // 雲そのもの（いちばん上）
    for (const c of sim.clouds) {
      const sz = 420 * c.s * (1 + 0.1 * Math.sin(c.pop * Math.PI));
      ctx.globalAlpha = Math.min(1, 0.82 * c.a * (1 + 0.12 * ((c.heavy || 1) - 1)));
      ctx.drawImage(P.clouds[c.v], c.x - sz / 2, c.y - sz / 2, sz, sz);
      if ((c.heavy || 1) > 1.2) {
        // 重い雨雲は灰色が濃くなる
        ctx.globalAlpha = c.a * Math.min(0.5, ((c.heavy || 1) - 1) * 0.22);
        ctx.globalCompositeOperation = 'multiply';
        ctx.drawImage(P.clouds[c.v], c.x - sz / 2, c.y - sz / 2, sz, sz);
        ctx.globalCompositeOperation = 'source-over';
      }
    }
    ctx.globalAlpha = 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.drawImage(TD.vig, 0, 0, TD.w, TD.h);
  };

  function drawLakeSky(ctx, rib, st, time) {
    ctx.save();
    ctx.clip(rib);
    // 湖の範囲
    const p = W.cur;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let i = W.iU; i <= W.iD; i += 4) {
      x0 = Math.min(x0, p.x[i]); x1 = Math.max(x1, p.x[i]);
      y0 = Math.min(y0, p.y[i]); y1 = Math.max(y1, p.y[i]);
    }
    x0 -= 60; y0 -= 60; x1 += 60; y1 += 60;
    const drift = (time * 6) % P.PW;
    const sw = 700, sh = 330;
    ctx.globalAlpha = 0.45 * st.calm * (1 - 0.7 * (st.lmud || 0));
    const sx = drift;
    if (sx + sw <= P.PW) ctx.drawImage(P.pano, sx, 0, sw, sh, x0, y0, x1 - x0, y1 - y0);
    else {
      const a = P.PW - sx;
      ctx.drawImage(P.pano, sx, 0, a, sh, x0, y0, (x1 - x0) * (a / sw), y1 - y0);
      ctx.drawImage(P.pano, 0, 0, sw - a, sh, x0 + (x1 - x0) * (a / sw), y0, (x1 - x0) * (1 - a / sw), y1 - y0);
    }
    // 岸辺の木の映り（暗いふち）
    ctx.globalAlpha = 0.35 * st.calm;
    ctx.strokeStyle = '#26402a';
    ctx.lineWidth = 7;
    ctx.stroke(rib);
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function drawFlow(ctx, sim, st, w) {
    ctx.lineCap = 'round';
    const pre = W.cur;
    const post = sim.postOn ? W.getPostRoute() : null;
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = `rgba(${st.mud > 0.4 ? '228,214,180' : '205,222,215'},${(0.09 + 0.16 * st.W).toFixed(3)})`;
    ctx.beginPath();
    for (const q of sim.parts) {
      if (q.a <= 0.02) continue;
      const route = q.post && post ? post : pre;
      U.at(route, q.d, tmp);
      const i = tmp.i;
      const hw = (q.post && i > W.iU && i < W.iU + W.S.n ? w * 0.5 : w * 0.5) * q.lat;
      const x = tmp.x + route.nx[i] * hw, y = tmp.y + route.ny[i] * hw;
      const L = q.len * 2.2;
      ctx.moveTo(x - tmp.tx * L, y - tmp.ty * L);
      ctx.lineTo(x, y);
    }
    ctx.stroke();
    // 泡（増水時）
    if (st.W > 0.2) {
      ctx.fillStyle = `rgba(235,225,200,${(0.35 * st.W).toFixed(3)})`;
      ctx.beginPath();
      for (const q of sim.parts) {
        if (q.a <= 0.02 || (q.id & 3)) continue;
        const route = q.post && post ? post : pre;
        U.at(route, q.d + 10, tmp);
        const i = tmp.i;
        const x = tmp.x + route.nx[i] * w * 0.5 * q.lat * 0.8, y = tmp.y + route.ny[i] * w * 0.5 * q.lat * 0.8;
        ctx.moveTo(x + 1.6, y); ctx.arc(x, y, 1.6, 0, Math.PI * 2);
      }
      ctx.fill();
    }
  }

  function drawGlints(ctx, sim, time) {
    for (const g of sim.glints) {
      const a = Math.sin((g.t / g.max) * Math.PI);
      if (a <= 0) continue;
      const s = g.s * a;
      ctx.fillStyle = `rgba(255,255,245,${(0.85 * a).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(g.x - s * 2.2, g.y); ctx.lineTo(g.x, g.y - s * 0.4); ctx.lineTo(g.x + s * 2.2, g.y); ctx.lineTo(g.x, g.y + s * 0.4);
      ctx.closePath(); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(g.x, g.y - s * 1.4); ctx.lineTo(g.x + s * 0.35, g.y); ctx.lineTo(g.x, g.y + s * 1.4); ctx.lineTo(g.x - s * 0.35, g.y);
      ctx.closePath(); ctx.fill();
    }
    void time;
  }

  function drawTrail(ctx, st, tr) {
    const p = W.cur;
    const s0 = p.s[W.iU] + W.SEAL + 60, s1 = p.s[W.iD] - W.SEAL - 60;
    const fade = Math.min(1, (1.4 - tr) * 2.5) * Math.min(1, tr * 4);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (let j = 0; j < 24; j++) {
      const u0 = tr - j * 0.012, u1 = u0 + 0.014;
      if (u1 < 0 || u0 > 1) continue;
      const a = (1 - j / 24) * fade;
      ctx.beginPath();
      for (let k = 0; k <= 3; k++) {
        U.at(p, s0 + (s1 - s0) * U.clamp(u0 + (u1 - u0) * (k / 3), 0, 1), tmp);
        if (k === 0) ctx.moveTo(tmp.x, tmp.y); else ctx.lineTo(tmp.x, tmp.y);
      }
      ctx.strokeStyle = `rgba(255,250,225,${(0.06 * a).toFixed(3)})`;
      ctx.lineWidth = 30;
      ctx.stroke();
      ctx.strokeStyle = `rgba(255,255,240,${(0.1 * a).toFixed(3)})`;
      ctx.lineWidth = 10;
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawTrees(ctx, time) {
    const cx = TD.CX, cy = TD.CY, h0 = TD.h0;
    const x0 = TD.ox - 40, y0 = TD.oy - 40, x1 = TD.ox + TD.w / TD.S + 40, y1 = TD.oy + TD.h / TD.S + 40;
    for (const t of W.trees) {
      if (t.gone || t.x < x0 || t.x > x1 || t.y < y0 || t.y > y1) continue;
      const sw = Math.sin(time * 1.3 + t.x * 0.05) * 0.4;
      // 掘った溝・近道にある木は倒れて流される
      const fl = t.fall || 0;
      if (fl > 0) ctx.globalAlpha = 1 - U.smooth(0.4, 1, fl);
      const fx = fl * 26, fs = 1 - fl * 0.5;
      for (const s of t.sp) {
        const f = h0 / (h0 - s.z * fs);
        const x = cx + (t.x + s.dx * fs + fx * (s.z / 20) - cx) * f + sw, y = cy + (t.y + s.dy * fs - cy) * f;
        const r = s.r * f * 1.08 * fs;
        ctx.drawImage(P.treeTop[s.v], x - r, y - r, r * 2, r * 2);
      }
      if (fl > 0) ctx.globalAlpha = 1;
    }
  }

  function drawRain(ctx, sim) {
    if (!sim.drops.length) return;
    ctx.strokeStyle = 'rgba(210,222,235,0.45)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (const d of sim.drops) {
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(d.x - 5, d.y - 17);
    }
    ctx.stroke();
  }
})();
