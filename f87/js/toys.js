'use strict';
// f87 — 段ボールでない柔らかい物（イタズラ用）：クッション・ビーチボール・ぬいぐるみ・スポンジ・風船
(function () {
  const F = window.F87;

  // W/H/D は cm。mass は圧縮後に残る量（段ボール1箱≒1）、spring は押した後に戻る高さ
  F.TOYS = {
    cushion: { W: 40, H: 32, D: 16, mass: 0.3, spring: 7, color: [236, 118, 150] },
    ball: { W: 32, H: 32, D: 32, mass: 0, spring: 0, color: [226, 60, 52] },
    plush: { W: 30, H: 36, D: 22, mass: 0.15, spring: 4, color: [206, 160, 108] },
    sponge: { W: 34, H: 22, D: 26, mass: 0.3, spring: 9, color: [250, 210, 64] },
    balloon: { W: 30, H: 62, D: 30, mass: 0, spring: 0, color: [64, 140, 230] },
  };
  F.TOY_KINDS = Object.keys(F.TOYS);

  function blob(g, x0, y0, w, h, bulge) {
    // 角がとがり、辺がふくらんだクッション形
    const b = bulge;
    g.beginPath();
    g.moveTo(x0, y0);
    g.quadraticCurveTo(x0 + w / 2, y0 - h * b, x0 + w, y0);
    g.quadraticCurveTo(x0 + w + w * b * 0.7, y0 + h / 2, x0 + w, y0 + h);
    g.quadraticCurveTo(x0 + w / 2, y0 + h + h * b, x0, y0 + h);
    g.quadraticCurveTo(x0 - w * b * 0.7, y0 + h / 2, x0, y0);
    g.closePath();
  }

  function face(g, cx, cy, r, o) {
    // ぬいぐるみの顔（にっこり）
    const sq = o.flat || 0;
    g.fillStyle = '#2a1d14';
    if (sq > 0.5) {
      // ぺったんこ：目は横線（にっこり目）
      g.lineWidth = r * 0.09;
      g.strokeStyle = '#2a1d14';
      g.lineCap = 'round';
      for (const sx of [-1, 1]) {
        g.beginPath();
        g.arc(cx + sx * r * 0.36, cy + r * 0.02, r * 0.13, Math.PI * 1.1, Math.PI * 1.9);
        g.stroke();
      }
    } else {
      for (const sx of [-1, 1]) {
        g.beginPath();
        g.ellipse(cx + sx * r * 0.34, cy - r * 0.05, r * 0.1, r * 0.12, 0, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = 'rgba(255,255,255,0.9)';
      for (const sx of [-1, 1]) {
        g.beginPath();
        g.arc(cx + sx * r * 0.34 - r * 0.03, cy - r * 0.09, r * 0.035, 0, Math.PI * 2);
        g.fill();
      }
    }
    // 口もと
    g.fillStyle = '#f0dcc0';
    g.beginPath();
    g.ellipse(cx, cy + r * 0.3, r * 0.3, r * 0.22, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#3a2618';
    g.beginPath();
    g.ellipse(cx, cy + r * 0.2, r * 0.09, r * 0.065, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#3a2618';
    g.lineWidth = r * 0.05;
    g.lineCap = 'round';
    g.beginPath();
    g.arc(cx, cy + r * 0.27, r * 0.13, Math.PI * 0.2, Math.PI * 0.8);
    g.stroke();
    // ほっぺ
    g.fillStyle = 'rgba(240,120,120,0.45)';
    for (const sx of [-1, 1]) {
      g.beginPath();
      g.ellipse(cx + sx * r * 0.55, cy + r * 0.18, r * 0.12, r * 0.08, 0, 0, Math.PI * 2);
      g.fill();
    }
  }

  // (cx, by) = 下端の中心(px)、s = 1cm あたりの px
  F.drawToy = function (g, kind, cx, by, s, o) {
    o = o || {};
    const T = F.TOYS[kind];
    const flat = o.flat || 0; // 0..1 つぶれ具合
    const sy = 1 - flat * 0.72,
      sx = 1 + flat * 0.35;
    const W = T.W * s * sx,
      H = T.H * s * sy;
    g.save();
    // 接地の影
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.beginPath();
    g.ellipse(cx, by - 0.5 * s, W * 0.5, 2.2 * s, 0, 0, Math.PI * 2);
    g.fill();
    if (kind === 'cushion') {
      const x0 = cx - W / 2,
        y0 = by - H;
      blob(g, x0, y0, W, H, 0.12);
      const gr = g.createRadialGradient(cx - W * 0.15, y0 + H * 0.35, 1, cx, y0 + H / 2, W * 0.7);
      gr.addColorStop(0, F.col(T.color, 1.18));
      gr.addColorStop(1, F.col(T.color, 0.78));
      g.fillStyle = gr;
      g.fill();
      g.strokeStyle = F.col(T.color, 0.6, 0.7);
      g.lineWidth = Math.max(0.6, 0.5 * s);
      g.stroke();
      // ふち飾り（パイピング）
      g.strokeStyle = 'rgba(255,255,255,0.35)';
      g.lineWidth = Math.max(0.5, 0.35 * s);
      blob(g, x0 + 1.6 * s, y0 + 1.6 * s * sy, W - 3.2 * s, H - 3.2 * s * sy, 0.1);
      g.stroke();
      // まん中のボタンとタフティング
      const bx = cx,
        bY = y0 + H / 2;
      g.strokeStyle = F.col(T.color, 0.62, 0.6);
      g.lineWidth = Math.max(0.5, 0.3 * s);
      for (const [dx, dy] of [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ]) {
        g.beginPath();
        g.moveTo(bx, bY);
        g.quadraticCurveTo(bx + dx * W * 0.2, bY + dy * H * 0.05, bx + dx * W * 0.38, bY + dy * H * 0.36);
        g.stroke();
      }
      g.fillStyle = F.col(T.color, 0.6);
      g.beginPath();
      g.arc(bx, bY, 2.2 * s, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.5)';
      g.beginPath();
      g.arc(bx - 0.6 * s, bY - 0.6 * s, 0.7 * s, 0, Math.PI * 2);
      g.fill();
      // 房
      g.fillStyle = '#f7d36a';
      for (const [px, py] of [
        [x0, y0],
        [x0 + W, y0],
        [x0, y0 + H],
        [x0 + W, y0 + H],
      ]) {
        g.beginPath();
        g.arc(px, py, 1.8 * s, 0, Math.PI * 2);
        g.fill();
      }
    } else if (kind === 'ball') {
      const r = (T.W / 2) * s;
      const ry = r * sy;
      const cy = by - ry;
      g.translate(cx, cy);
      g.scale(sx, sy);
      g.rotate(o.rot || 0);
      g.beginPath();
      g.arc(0, 0, r, 0, Math.PI * 2);
      g.save();
      g.clip();
      const cols = ['#e23c34', '#f4f1ea', '#2f78d4', '#f4c22a', '#f4f1ea', '#3aa65a'];
      // 子午線の帯
      for (let i = 0; i < 6; i++) {
        const a0 = -Math.PI / 2 + (i * Math.PI) / 6,
          a1 = a0 + Math.PI / 6;
        g.beginPath();
        for (let k = 0; k <= 12; k++) {
          const yy = -r + (2 * r * k) / 12;
          const q = Math.sqrt(Math.max(0, 1 - (yy / r) * (yy / r)));
          const xx = r * Math.sin(a0) * q;
          if (k === 0) g.moveTo(xx, yy);
          else g.lineTo(xx, yy);
        }
        for (let k = 12; k >= 0; k--) {
          const yy = -r + (2 * r * k) / 12;
          const q = Math.sqrt(Math.max(0, 1 - (yy / r) * (yy / r)));
          g.lineTo(r * Math.sin(a1) * q, yy);
        }
        g.closePath();
        g.fillStyle = cols[i];
        g.fill();
      }
      // てっぺんの白い丸
      g.fillStyle = '#f7f5ee';
      g.beginPath();
      g.ellipse(0, -r * 0.92, r * 0.22, r * 0.08, 0, 0, Math.PI * 2);
      g.fill();
      const sh = g.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r);
      sh.addColorStop(0, 'rgba(255,255,255,0.35)');
      sh.addColorStop(0.5, 'rgba(255,255,255,0)');
      sh.addColorStop(1, 'rgba(0,0,0,0.28)');
      g.fillStyle = sh;
      g.fillRect(-r, -r, r * 2, r * 2);
      g.restore();
      g.strokeStyle = 'rgba(0,0,0,0.25)';
      g.lineWidth = Math.max(0.5, 0.3 * s);
      g.beginPath();
      g.arc(0, 0, r, 0, Math.PI * 2);
      g.stroke();
    } else if (kind === 'plush') {
      const c = T.color;
      const hr = T.W * 0.42 * s; // 頭の半径
      g.translate(cx, by);
      g.scale(sx, sy);
      const body = -T.H * s * 0.27;
      const head = -T.H * s * 0.66;
      const furG = (x, y, rx, ry) => {
        const gr = g.createRadialGradient(x - rx * 0.3, y - ry * 0.35, 1, x, y, Math.max(rx, ry));
        gr.addColorStop(0, F.col(c, 1.15));
        gr.addColorStop(1, F.col(c, 0.78));
        return gr;
      };
      // 足
      g.fillStyle = F.col(c, 0.92);
      for (const sxx of [-1, 1]) {
        g.beginPath();
        g.ellipse(sxx * T.W * 0.22 * s, -T.H * 0.06 * s, T.W * 0.16 * s, T.H * 0.08 * s, 0, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = '#f0dcc0';
      for (const sxx of [-1, 1]) {
        g.beginPath();
        g.ellipse(sxx * T.W * 0.22 * s, -T.H * 0.06 * s, T.W * 0.09 * s, T.H * 0.05 * s, 0, 0, Math.PI * 2);
        g.fill();
      }
      // 体
      g.fillStyle = furG(0, body, T.W * 0.36 * s, T.H * 0.27 * s);
      g.beginPath();
      g.ellipse(0, body, T.W * 0.36 * s, T.H * 0.27 * s, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255,240,220,0.5)';
      g.beginPath();
      g.ellipse(0, body + 1 * s, T.W * 0.2 * s, T.H * 0.16 * s, 0, 0, Math.PI * 2);
      g.fill();
      // 腕
      g.fillStyle = F.col(c, 0.95);
      for (const sxx of [-1, 1]) {
        g.beginPath();
        g.ellipse(sxx * T.W * 0.38 * s, body - T.H * 0.05 * s, T.W * 0.11 * s, T.H * 0.14 * s, sxx * 0.5, 0, Math.PI * 2);
        g.fill();
      }
      // 耳
      for (const sxx of [-1, 1]) {
        g.fillStyle = F.col(c, 0.9);
        g.beginPath();
        g.arc(sxx * hr * 0.72, head - hr * 0.72, hr * 0.34, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#e8a8a0';
        g.beginPath();
        g.arc(sxx * hr * 0.72, head - hr * 0.72, hr * 0.18, 0, Math.PI * 2);
        g.fill();
      }
      // 頭
      g.fillStyle = furG(0, head, hr, hr);
      g.beginPath();
      g.arc(0, head, hr, 0, Math.PI * 2);
      g.fill();
      // 顔は縦につぶれても丸く見えるよう逆補正
      g.save();
      g.translate(0, head);
      g.scale(1 / sx, 1 / sy);
      face(g, 0, 0, hr * Math.min(sx, 1.2), o);
      g.restore();
      // リボン
      g.fillStyle = '#e04a5c';
      const rbY = head + hr * 0.92;
      g.beginPath();
      g.moveTo(0, rbY);
      g.lineTo(-hr * 0.35, rbY - hr * 0.16);
      g.lineTo(-hr * 0.35, rbY + hr * 0.16);
      g.closePath();
      g.moveTo(0, rbY);
      g.lineTo(hr * 0.35, rbY - hr * 0.16);
      g.lineTo(hr * 0.35, rbY + hr * 0.16);
      g.closePath();
      g.fill();
    } else if (kind === 'sponge') {
      const x0 = cx - W / 2,
        y0 = by - H;
      const hs = H * 0.3; // 緑のたわし面
      F.roundRect(g, x0, y0 + hs, W, H - hs, 1.5 * s);
      const gr = g.createLinearGradient(0, y0 + hs, 0, by);
      gr.addColorStop(0, '#fbe27a');
      gr.addColorStop(1, '#e0b632');
      g.fillStyle = gr;
      g.fill();
      F.roundRect(g, x0, y0, W, hs + 1 * s, 1.5 * s);
      const gg = g.createLinearGradient(0, y0, 0, y0 + hs);
      gg.addColorStop(0, '#5cbf6a');
      gg.addColorStop(1, '#2f8a44');
      g.fillStyle = gg;
      g.fill();
      // 穴
      const r = F.rng(77);
      g.fillStyle = 'rgba(150,110,20,0.35)';
      for (let i = 0; i < 26; i++) {
        g.beginPath();
        g.ellipse(x0 + F.rr(r, 2, W / s - 2) * s, y0 + hs + F.rr(r, 1.5, (H - hs) / s - 1.2) * s, F.rr(r, 0.4, 1.1) * s * sx, F.rr(r, 0.3, 0.8) * s * sy, 0, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = 'rgba(20,60,25,0.35)';
      for (let i = 0; i < 30; i++) g.fillRect(x0 + F.rr(r, 1, W / s - 1) * s, y0 + F.rr(r, 0.6, hs / s - 0.4) * s, 0.5 * s, 0.4 * s);
      g.fillStyle = 'rgba(255,255,255,0.3)';
      g.fillRect(x0 + 1 * s, y0 + 0.5 * s, W - 2 * s, 0.6 * s);
    } else if (kind === 'balloon') {
      const rx = (T.W / 2) * s * sx,
        ry = T.W * 0.6 * s * sy;
      const cy = by - T.H * s * sy + ry;
      const sway = o.sway || 0;
      // ひも
      g.strokeStyle = 'rgba(240,240,240,0.9)';
      g.lineWidth = Math.max(0.5, 0.25 * s);
      g.beginPath();
      g.moveTo(cx + sway, cy + ry + 2 * s);
      g.bezierCurveTo(cx + sway - 4 * s, cy + ry + 10 * s, cx + 4 * s, by - 10 * s, cx + (o.stringEnd || 0), by);
      g.stroke();
      g.translate(cx + sway, cy);
      g.rotate(sway * 0.01);
      // 結び目
      g.fillStyle = F.col(T.color, 0.75);
      g.beginPath();
      g.moveTo(0, ry - 0.5 * s);
      g.lineTo(-1.6 * s, ry + 2.2 * s);
      g.lineTo(1.6 * s, ry + 2.2 * s);
      g.closePath();
      g.fill();
      const gr = g.createRadialGradient(-rx * 0.35, -ry * 0.4, 1, 0, 0, Math.max(rx, ry));
      gr.addColorStop(0, F.col(T.color, 1.45));
      gr.addColorStop(0.45, F.col(T.color, 1));
      gr.addColorStop(1, F.col(T.color, 0.65));
      g.fillStyle = gr;
      g.beginPath();
      g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.beginPath();
      g.ellipse(-rx * 0.38, -ry * 0.45, rx * 0.14, ry * 0.22, -0.4, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  };

  // 山に置いたおもちゃのスプライト（箱と同じ形式: c,x,y,w,h,ax,ay,Z）
  F.buildToySprite = function (b, ds) {
    if (b.spr) F.freeCanvas(b.spr.c);
    const s = F.sc(b.Z0);
    const cx = F.px(b.X0 + b.W / 2, b.Z0),
      by = F.py(b.restY, b.Z0);
    const mnx = cx - b.W * s * 0.75,
      mxx = cx + b.W * s * 0.75,
      mny = by - b.H * s * 1.12,
      mxy = by + 3 * s;
    const c = F.canvas((mxx - mnx) * ds, (mxy - mny) * ds);
    const g = c.getContext('2d');
    g.setTransform(ds, 0, 0, ds, -mnx * ds, -mny * ds);
    F.drawToy(g, b.kind, cx, by, s, {});
    b.spr = {
      c,
      x: mnx,
      y: mny,
      w: mxx - mnx,
      h: mxy - mny,
      ax: F.px(b.X0 + b.W / 2, b.Z0),
      ay: F.py(b.restY + b.H / 2, b.Z0),
      Z: b.Z0,
    };
    b.sprY = b.restY;
  };

  // おもちゃを箱と同じ形のオブジェクトにする
  F.makeToy = function (kind, id) {
    const T = F.TOYS[kind];
    return {
      id,
      toy: true,
      kind,
      W: T.W,
      H: T.H,
      D: T.D,
      mass: T.mass,
      look: { base: T.color, print: null },
      y: 0,
      vy: 0,
      restY: 0,
      state: 'pile',
      level: 0,
      phase: Math.random() * 6,
    };
  };
})();
