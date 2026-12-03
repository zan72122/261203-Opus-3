'use strict';
// f87 — 圧縮された段ボールの塊（ベール）とパレット
(function () {
  const F = window.F87;

  F.BALE = { W: 86, D: 78, H: 55 };
  F.PALLET = { W: 98, D: 86, H: 13 };

  const INKS = [
    [232, 128, 30],
    [200, 40, 38],
    [38, 92, 160],
    [40, 128, 72],
    [236, 196, 40],
    [226, 220, 205],
    [110, 50, 120],
  ];

  // 層の色を作る（中に入った箱の色を反映）
  function layerColor(r, src) {
    const p = r();
    if (src.length && p < 0.8) {
      const b = F.pick(r, src);
      if (b.ink && r() < 0.28) return b.ink.map((v) => v * F.rr(r, 0.7, 0.95));
      return b.base.map((v) => v * F.rr(r, 0.72, 1.08));
    }
    if (p < 0.9) return F.pick(r, INKS).map((v) => v * F.rr(r, 0.7, 0.9));
    return [180, 140, 95].map((v) => v * F.rr(r, 0.7, 1.05));
  }

  function layers(g, r, w, h, src, k) {
    // 下から積む（y下向き）
    let y = h;
    while (y > -1) {
      const t = F.rr(r, 0.7, 2.6);
      const c = layerColor(r, src);
      const y2 = y - t;
      g.beginPath();
      g.moveTo(-1, y + 0.3);
      let x = -1;
      const pts = [];
      while (x < w + 1) {
        pts.push([x, y2 + F.rr(r, -0.45, 0.45)]);
        x += F.rr(r, 1.5, 4);
      }
      pts.push([w + 1, y2 + F.rr(r, -0.4, 0.4)]);
      for (const p of pts) g.lineTo(p[0], p[1]);
      g.lineTo(w + 1, y + 0.3);
      g.closePath();
      g.fillStyle = F.col(c, k);
      g.fill();
      // 上端のハイライトと下の影
      g.strokeStyle = 'rgba(255,240,210,0.22)';
      g.lineWidth = 0.18;
      g.beginPath();
      pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1] + 0.15) : g.moveTo(p[0], p[1] + 0.15)));
      g.stroke();
      g.strokeStyle = 'rgba(25,15,5,0.5)';
      g.lineWidth = 0.22;
      g.beginPath();
      pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
      g.stroke();
      // 段ボールの断面（波）
      if (t > 1.3 && r() < 0.45) {
        const x0 = F.rr(r, 0, w * 0.7),
          x1 = Math.min(w, x0 + F.rr(r, 8, 30));
        const ym = (y + y2) / 2;
        g.strokeStyle = F.col(c, k * 0.72, 0.8);
        g.lineWidth = 0.16;
        g.beginPath();
        for (let xx = x0; xx < x1; xx += 0.55) {
          g.moveTo(xx, ym + 0.35);
          g.quadraticCurveTo(xx + 0.27, ym - 0.45, xx + 0.55, ym + 0.35);
        }
        g.stroke();
      }
      // はみ出した切れ端
      if (r() < 0.12) {
        const xx = F.rr(r, 2, w - 6);
        g.fillStyle = F.col(c, k * 1.12);
        g.beginPath();
        g.moveTo(xx, y2);
        g.lineTo(xx + F.rr(r, 2, 5), y2 - F.rr(r, 0.4, 1.5));
        g.lineTo(xx + F.rr(r, 3, 7), y2 + 0.2);
        g.closePath();
        g.fill();
      }
      y = y2;
    }
    // 圧の陰（中央が少し暗い）
    const gr = g.createLinearGradient(0, 0, w, 0);
    gr.addColorStop(0, 'rgba(0,0,0,0.18)');
    gr.addColorStop(0.15, 'rgba(0,0,0,0)');
    gr.addColorStop(0.85, 'rgba(0,0,0,0)');
    gr.addColorStop(1, 'rgba(0,0,0,0.2)');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    const gv = g.createLinearGradient(0, 0, 0, h);
    gv.addColorStop(0, 'rgba(255,240,210,0.08)');
    gv.addColorStop(1, 'rgba(0,0,0,0.18)');
    g.fillStyle = gv;
    g.fillRect(0, 0, w, h);
  }

  function silhouette(g, r, w, h) {
    g.beginPath();
    const j = () => F.rr(r, -0.7, 0.7);
    g.moveTo(1 + j(), 0.6);
    for (let x = 6; x < w - 2; x += 6) g.lineTo(x, 0.2 + Math.abs(j()) * 0.6);
    g.lineTo(w - 1 + j(), 0.6);
    for (let y = 6; y < h - 2; y += 6) g.lineTo(w - 0.2 - Math.abs(j()) * 0.8, y);
    g.lineTo(w - 1, h - 0.3);
    for (let x = w - 6; x > 2; x -= 6) g.lineTo(x, h - 0.1);
    g.lineTo(1, h - 0.3);
    for (let y = h - 6; y > 2; y -= 6) g.lineTo(0.2 + Math.abs(j()) * 0.8, y);
    g.closePath();
  }

  function band(g, x, y, w, h, vertical) {
    const gr = vertical ? g.createLinearGradient(x, 0, x + w, 0) : g.createLinearGradient(0, y, 0, y + h);
    gr.addColorStop(0, '#b8901a');
    gr.addColorStop(0.4, '#f6d64a');
    gr.addColorStop(1, '#c49a1e');
    g.fillStyle = gr;
    g.fillRect(x, y, w, h);
    g.fillStyle = 'rgba(0,0,0,0.18)';
    if (vertical) {
      for (let yy = y; yy < y + h; yy += 1.2) g.fillRect(x, yy, w, 0.15);
    } else {
      for (let xx = x; xx < x + w; xx += 1.2) g.fillRect(xx, y, 0.15, h);
    }
  }

  F.BAND_U = [0.18, 0.5, 0.82];

  // src: [{base:[r,g,b], ink:[r,g,b]|null}]
  F.makeBaleTex = function (seed, src, res, withBands) {
    const BL = F.BALE;
    const r = F.rng(seed);
    const mk = (w, h, k, isTop) => {
      const c = F.canvas(w * res, h * res);
      const g = c.getContext('2d');
      g.scale(res, res);
      g.save();
      silhouette(g, r, w, h);
      g.clip();
      if (!isTop) layers(g, r, w, h, src, k);
      else {
        // 上面：平らに潰れた段ボールの重なり
        g.fillStyle = F.col([150, 112, 72], k);
        g.fillRect(0, 0, w, h);
        for (let i = 0; i < 26; i++) {
          const c2 = layerColor(r, src);
          const cx = F.rr(r, -5, w + 5),
            cy = F.rr(r, -5, h + 5);
          const ww = F.rr(r, 14, 40),
            hh = F.rr(r, 10, 30),
            a = F.rr(r, -0.5, 0.5);
          g.save();
          g.translate(cx, cy);
          g.rotate(a);
          g.fillStyle = 'rgba(20,10,0,0.28)';
          g.fillRect(-ww / 2 + 0.6, -hh / 2 + 0.6, ww, hh);
          g.fillStyle = F.col(c2, k * F.rr(r, 0.95, 1.12));
          g.fillRect(-ww / 2, -hh / 2, ww, hh);
          // 折り目
          g.strokeStyle = 'rgba(40,25,10,0.35)';
          g.lineWidth = 0.25;
          g.beginPath();
          g.moveTo(-ww / 2, F.rr(r, -hh / 3, hh / 3));
          g.lineTo(ww / 2, F.rr(r, -hh / 3, hh / 3));
          g.stroke();
          if (r() < 0.25) {
            g.fillStyle = 'rgba(176,128,66,0.8)';
            g.fillRect(-ww / 2, -2, ww, 4);
          }
          g.restore();
        }
        F.speckle(g, r, 0, 0, w, h, 300, 0.35);
        const gv = g.createRadialGradient(w / 2, h / 2, 5, w / 2, h / 2, w * 0.7);
        gv.addColorStop(0, 'rgba(255,240,210,0.08)');
        gv.addColorStop(1, 'rgba(0,0,0,0.25)');
        g.fillStyle = gv;
        g.fillRect(0, 0, w, h);
      }
      g.restore();
      return { c, g };
    };
    const front = mk(BL.W, BL.H, 1.0, false);
    const top = mk(BL.W, BL.D, 1.1, true);
    const side = mk(BL.D, BL.H, 0.78, false);
    const tex = { front: front.c, top: top.c, side: side.c };
    if (withBands) F.addBaleBands(tex, res);
    return tex;
  };

  F.addBaleBands = function (tex, res) {
    const BL = F.BALE;
    let g = tex.front.getContext('2d');
    g.save();
    g.setTransform(res, 0, 0, res, 0, 0);
    for (const u of F.BAND_U) band(g, BL.W * u - 0.8, 0, 1.6, BL.H, true);
    g.restore();
    g = tex.top.getContext('2d');
    g.save();
    g.setTransform(res, 0, 0, res, 0, 0);
    for (const u of F.BAND_U) band(g, BL.W * u - 0.8, 0, 1.6, BL.D, true);
    // 結び目
    g.fillStyle = '#d9b02a';
    for (const u of F.BAND_U) g.fillRect(BL.W * u - 1.6, BL.D * 0.4, 3.2, 2.2);
    g.restore();
  };

  // ---------- パレット ----------
  F.makePalletTex = function (res) {
    const P = F.PALLET;
    const r = F.rng(515);
    const wood = [196, 160, 112];
    const grain = (g, x, y, w, h, k, vertical) => {
      g.fillStyle = F.col(wood, k * F.rr(r, 0.9, 1.05));
      g.fillRect(x, y, w, h);
      g.strokeStyle = 'rgba(110,75,35,0.25)';
      g.lineWidth = 0.15;
      for (let i = 0; i < 5; i++) {
        g.beginPath();
        if (vertical) {
          const xx = x + r() * w;
          g.moveTo(xx, y);
          g.bezierCurveTo(xx + 0.5, y + h * 0.3, xx - 0.5, y + h * 0.6, xx, y + h);
        } else {
          const yy = y + r() * h;
          g.moveTo(x, yy);
          g.bezierCurveTo(x + w * 0.3, yy + 0.4, x + w * 0.6, yy - 0.4, x + w, yy);
        }
        g.stroke();
      }
      g.fillStyle = 'rgba(255,240,210,0.2)';
      if (vertical) g.fillRect(x, y, 0.3, h);
      else g.fillRect(x, y, w, 0.3);
    };
    const mkSide = (w) => {
      const c = F.canvas(w * res, P.H * res);
      const g = c.getContext('2d');
      g.scale(res, res);
      g.fillStyle = 'rgba(15,12,8,0.92)';
      g.fillRect(0, 2.2, w, P.H - 4.4);
      grain(g, 0, 0, w, 2.2, 1.0, false);
      grain(g, 0, P.H - 2.2, w, 2.2, 0.85, false);
      for (const bx of [0, w / 2 - 5, w - 10]) {
        grain(g, bx, 2.2, 10, P.H - 4.4, 0.92, true);
        g.fillStyle = 'rgba(60,60,60,0.9)';
        g.beginPath();
        g.arc(bx + 5, 1.1, 0.35, 0, Math.PI * 2);
        g.fill();
      }
      return c;
    };
    const top = F.canvas(P.W * res, P.D * res);
    const g = top.getContext('2d');
    g.scale(res, res);
    g.fillStyle = 'rgba(15,12,8,0.9)';
    g.fillRect(0, 0, P.W, P.D);
    const nb = 7;
    const bw = 10;
    for (let i = 0; i < nb; i++) {
      const x = (i * (P.W - bw)) / (nb - 1);
      grain(g, x, 0, bw, P.D, 1.12, true);
      g.fillStyle = 'rgba(60,60,60,0.9)';
      for (const y of [3, P.D / 2, P.D - 3]) {
        g.beginPath();
        g.arc(x + 3, y, 0.4, 0, Math.PI * 2);
        g.arc(x + 7, y, 0.4, 0, Math.PI * 2);
        g.fill();
      }
    }
    return { front: mkSide(P.W), side: mkSide(P.D), top };
  };

  // 直方体スプライトを作る（ベール・パレット共通）
  F.buildCuboidSprite = function (dims, tex, X0, Y0, Z0, ds) {
    const pts = F.boxCorners(dims, X0, Y0, Z0);
    let mnx = 1e9,
      mny = 1e9,
      mxx = -1e9,
      mxy = -1e9;
    for (const p of pts) {
      mnx = Math.min(mnx, p[0]);
      mny = Math.min(mny, p[1]);
      mxx = Math.max(mxx, p[0]);
      mxy = Math.max(mxy, p[1]);
    }
    mnx -= 2;
    mny -= 2;
    mxx += 2;
    mxy += 2;
    const c = F.canvas((mxx - mnx) * ds, (mxy - mny) * ds);
    const g = c.getContext('2d');
    g.setTransform(ds, 0, 0, ds, -mnx * ds, -mny * ds);
    F.drawBox3D(g, dims, tex, X0, Y0, Z0, ds);
    return {
      c,
      x: mnx,
      y: mny,
      w: mxx - mnx,
      h: mxy - mny,
      ax: F.px(X0 + dims.W / 2, Z0),
      ay: F.py(Y0 + dims.H / 2, Z0),
      Z: Z0,
    };
  };

  // スプライトを別の位置に描く（透視の拡大縮小を近似）
  F.drawSpriteAt = function (ctx, spr, dims, X0, Y0, Z0, rot, extraScale, alpha) {
    const k = (spr.Z / Z0) * (extraScale || 1);
    const ax = F.px(X0 + dims.W / 2, Z0),
      ay = F.py(Y0 + dims.H / 2, Z0);
    ctx.save();
    if (alpha !== undefined) ctx.globalAlpha = alpha;
    ctx.translate(ax, ay);
    if (rot) ctx.rotate(rot);
    ctx.scale(k, k);
    ctx.drawImage(spr.c, spr.x - spr.ax, spr.y - spr.ay, spr.w, spr.h);
    ctx.restore();
  };
})();
