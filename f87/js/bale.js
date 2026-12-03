'use strict';
// f87 — 圧縮された段ボールの塊（ベール）とパレット
(function () {
  const F = window.F87;

  F.BALE = { W: 86, D: 78, H: 55 };
  F.PALLET = { W: 98, D: 86, H: 13 };

  const BROWNS = [
    [150, 112, 72],
    [170, 128, 84],
    [186, 145, 98],
    [132, 98, 62],
    [196, 160, 112],
    [160, 122, 80],
  ];
  function pieceColor(r, src) {
    const p = r();
    if (p < 0.06) return [214, 208, 194].map((v) => v * F.rr(r, 0.8, 1));
    if (p < 0.1 && src.length) {
      const b = F.pick(r, src);
      if (b.ink) return F.mix(b.ink, [170, 130, 90], 0.3).map((v) => v * F.rr(r, 0.75, 0.95));
    }
    if (p < 0.6 && src.length) return F.pick(r, src).base.map((v) => v * F.rr(r, 0.68, 1.0));
    return F.pick(r, BROWNS).map((v) => v * F.rr(r, 0.85, 1.08));
  }

  // 圧縮された段ボールの断面：板の切れ端が層になって重なる
  function layers(g, r, w, h, src, k) {
    g.fillStyle = F.col([70, 50, 30], k);
    g.fillRect(0, 0, w, h);
    let y = h + 0.5;
    while (y > -1) {
      const t = F.rr(r, 0.55, 1.9);
      const y2 = y - t;
      let x = -2;
      while (x < w + 2) {
        const len = F.rr(r, 5, 34);
        const c = pieceColor(r, src);
        const lift = F.rr(r, -0.25, 0.25);
        const x2 = x + len;
        g.beginPath();
        g.moveTo(x, y + 0.1);
        g.lineTo(x + F.rr(r, 0, 0.8), y2 + lift + F.rr(r, -0.2, 0.3));
        const mx = (x + x2) / 2;
        g.quadraticCurveTo(mx, y2 + lift - F.rr(r, 0, 0.5), x2 - F.rr(r, 0, 0.8), y2 + lift + F.rr(r, -0.2, 0.3));
        g.lineTo(x2, y + 0.1);
        g.closePath();
        g.fillStyle = F.col(c, k);
        g.fill();
        // 上の縁の明るさ（折れた板の角）
        g.strokeStyle = 'rgba(255,235,200,0.22)';
        g.lineWidth = 0.14;
        g.beginPath();
        g.moveTo(x + 0.5, y2 + lift + 0.2);
        g.quadraticCurveTo(mx, y2 + lift - 0.2, x2 - 0.5, y2 + lift + 0.2);
        g.stroke();
        // 段ボールの波（断面）
        if (t > 1.1 && r() < 0.3) {
          const ym = (y + y2) / 2;
          g.strokeStyle = F.col(c, k * 0.7, 0.7);
          g.lineWidth = 0.13;
          g.beginPath();
          for (let xx = x + 0.6; xx < x2 - 0.6; xx += 0.5) {
            g.moveTo(xx, ym + 0.3);
            g.quadraticCurveTo(xx + 0.25, ym - 0.38, xx + 0.5, ym + 0.3);
          }
          g.stroke();
        }
        x = x2 + (r() < 0.25 ? F.rr(r, 0.2, 0.8) : 0);
      }
      // 層の間の影
      g.fillStyle = 'rgba(25,15,5,0.35)';
      g.fillRect(0, y2 - 0.12, w, 0.2);
      // はみ出した耳
      if (r() < 0.18) {
        const side = r() < 0.5;
        const c = pieceColor(r, src);
        g.fillStyle = F.col(c, k * 1.05);
        const xx = side ? 0 : w;
        g.beginPath();
        g.moveTo(xx, y2);
        g.lineTo(xx + (side ? -1 : 1) * F.rr(r, 0.6, 1.6), y2 + t * 0.3);
        g.lineTo(xx, y);
        g.closePath();
        g.fill();
      }
      y = y2;
    }
    // しわ（縦方向の細かい折れ）
    g.strokeStyle = 'rgba(30,18,8,0.12)';
    g.lineWidth = 0.2;
    for (let i = 0; i < 18; i++) {
      const x = F.rr(r, 0, w),
        y0 = F.rr(r, 0, h),
        l = F.rr(r, 2, 8);
      g.beginPath();
      g.moveTo(x, y0);
      g.lineTo(x + F.rr(r, -1, 1), y0 + l);
      g.stroke();
    }
    // 圧の陰（端が暗い）
    const gr = g.createLinearGradient(0, 0, w, 0);
    gr.addColorStop(0, 'rgba(0,0,0,0.22)');
    gr.addColorStop(0.12, 'rgba(0,0,0,0)');
    gr.addColorStop(0.88, 'rgba(0,0,0,0)');
    gr.addColorStop(1, 'rgba(0,0,0,0.24)');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    const gv = g.createLinearGradient(0, 0, 0, h);
    gv.addColorStop(0, 'rgba(255,240,210,0.1)');
    gv.addColorStop(0.5, 'rgba(0,0,0,0)');
    gv.addColorStop(1, 'rgba(0,0,0,0.22)');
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
  F.makeBaleTex = function (seed, src, res, withBands, dims) {
    const BL = dims || F.BALE;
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
        for (let i = 0; i < 30; i++) {
          const c2 = pieceColor(r, src);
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
    const tex = { front: front.c, top: top.c, side: side.c, dims: BL };
    if (withBands) F.addBaleBands(tex, res, withBands === true ? 3 : withBands);
    return tex;
  };

  F.bandU = (n) => {
    const out = [];
    for (let i = 0; i < n; i++) out.push((i + 1) / (n + 1));
    return out;
  };

  F.addBaleBands = function (tex, res, n) {
    const BL = tex.dims || F.BALE;
    const us = n === undefined ? F.BAND_U : F.bandU(n);
    let g = tex.front.getContext('2d');
    g.save();
    g.setTransform(res, 0, 0, res, 0, 0);
    for (const u of us) band(g, BL.W * u - 0.8, 0, 1.6, BL.H, true);
    g.restore();
    g = tex.top.getContext('2d');
    g.save();
    g.setTransform(res, 0, 0, res, 0, 0);
    for (const u of us) band(g, BL.W * u - 0.8, 0, 1.6, BL.D, true);
    // 結び目
    g.fillStyle = '#d9b02a';
    for (const u of us) g.fillRect(BL.W * u - 1.6, BL.D * 0.4, 3.2, 2.2);
    g.restore();
  };

  // ベールのスプライト（ふっくら・ゆるゆる・リボンなどの飾りつき）
  // bale: { dims, tex, flags:{puffy, loose, ribbon} }
  F.buildBaleSprite = function (bale, X0, Y0, Z0, ds) {
    const D = bale.dims;
    const pts = F.boxCorners(D, X0, Y0, Z0);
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
    const s = F.sc(Z0);
    const fl = bale.flags || {};
    const pad = fl.puffy || fl.loose || fl.ribbon ? 16 * s : 2;
    mnx -= pad;
    mny -= pad * 1.3;
    mxx += pad;
    mxy += 2;
    const c = F.canvas((mxx - mnx) * ds, (mxy - mny) * ds);
    const g = c.getContext('2d');
    g.setTransform(ds, 0, 0, ds, -mnx * ds, -mny * ds);
    F.drawBox3D(g, D, bale.tex, X0, Y0, Z0, ds);
    const fx0 = F.px(X0, Z0),
      fx1 = F.px(X0 + D.W, Z0),
      fyT = F.py(Y0 + D.H, Z0),
      fyB = F.py(Y0, Z0);
    const r = F.rng(bale.seed || 7);
    if (fl.loose) {
      // 段ボールの耳があちこちから飛び出す
      for (let i = 0; i < 11; i++) {
        const side = i % 3;
        let x, y, a;
        if (side === 0) {
          x = fx0 - 1 * s;
          y = F.lerp(fyT, fyB, F.rr(r, 0.1, 0.9));
          a = Math.PI + F.rr(r, -0.5, 0.5);
        } else if (side === 1) {
          x = fx1 + 1 * s;
          y = F.lerp(fyT, fyB, F.rr(r, 0.1, 0.9));
          a = F.rr(r, -0.5, 0.5);
        } else {
          x = F.lerp(fx0, fx1, F.rr(r, 0.1, 0.9));
          y = fyT + 1 * s;
          a = -Math.PI / 2 + F.rr(r, -0.7, 0.7);
        }
        const len = F.rr(r, 6, 13) * s,
          th = F.rr(r, 2.5, 4.5) * s;
        g.save();
        g.translate(x, y);
        g.rotate(a);
        g.fillStyle = F.col(F.pick(r, [[190, 148, 100], [170, 128, 84], [205, 168, 120]]), 1);
        g.fillRect(-2 * s, -th / 2, len, th);
        g.fillStyle = 'rgba(60,35,10,0.3)';
        g.fillRect(-2 * s, th / 2 - 0.6 * s, len, 0.6 * s);
        g.restore();
      }
    }
    if (fl.puffy) {
      // クッションの布がふくらんで上と横からのぞく
      const col = fl.puffyColor || [236, 118, 150];
      const cx = (fx0 + fx1) / 2;
      const gr = g.createRadialGradient(cx - 8 * s, fyT - 4 * s, 1, cx, fyT, (fx1 - fx0) * 0.5);
      gr.addColorStop(0, F.col(col, 1.2));
      gr.addColorStop(1, F.col(col, 0.8));
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(fx0 + 4 * s, fyT + 3 * s);
      g.bezierCurveTo(fx0 + 2 * s, fyT - 14 * s, fx1 - 2 * s, fyT - 14 * s, fx1 - 4 * s, fyT + 3 * s);
      g.closePath();
      g.fill();
      for (const sx of [-1, 1]) {
        const xx = sx < 0 ? fx0 : fx1;
        g.beginPath();
        g.ellipse(xx, F.lerp(fyT, fyB, 0.45), 4.5 * s, (fyB - fyT) * 0.3, 0, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.beginPath();
      g.ellipse(cx - 10 * s, fyT - 6 * s, 9 * s, 2.5 * s, -0.1, 0, Math.PI * 2);
      g.fill();
    }
    if (fl.ribbon) {
      // プレゼントみたいな赤いリボン
      const cx = (fx0 + fx1) / 2;
      g.fillStyle = '#d83a4e';
      g.fillRect(fx0, F.lerp(fyT, fyB, 0.45), fx1 - fx0, 3 * s);
      g.fillRect(cx - 1.5 * s, fyT, 3 * s, fyB - fyT);
      const by = fyT - 2 * s;
      g.beginPath();
      g.moveTo(cx, by);
      g.bezierCurveTo(cx - 16 * s, by - 14 * s, cx - 18 * s, by + 4 * s, cx, by);
      g.moveTo(cx, by);
      g.bezierCurveTo(cx + 16 * s, by - 14 * s, cx + 18 * s, by + 4 * s, cx, by);
      g.fill();
      g.fillStyle = '#b02236';
      g.beginPath();
      g.arc(cx, by, 2.6 * s, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.beginPath();
      g.ellipse(cx - 8 * s, by - 5 * s, 3 * s, 1.4 * s, -0.5, 0, Math.PI * 2);
      g.fill();
    }
    return {
      c,
      x: mnx,
      y: mny,
      w: mxx - mnx,
      h: mxy - mny,
      ax: F.px(X0 + D.W / 2, Z0),
      ay: F.py(Y0 + D.H / 2, Z0),
      Z: Z0,
    };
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
