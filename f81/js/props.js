/* f81 — 遊び道具のスプライト（色水のびん、氷のお皿、あったかい石、植木鉢、芽、見つけたものバッジ） */
(function (root) {
  'use strict';
  const F = root.F81;
  const U = F.U;
  const TAU = Math.PI * 2;
  const canvas = (w, h) => F.canvas(w, h);

  // ------------------------------------------------------------ 色水のびん（丸いガラスびん・コルクのふた）
  // S: びんの高さ(px)。base: 底の中心、mouth: 口
  F.buildBottle = function (S, css) {
    const w = Math.ceil(S * 0.78), h = Math.ceil(S * 1.08);
    const c = canvas(w, h);
    const g = c.getContext('2d');
    const cx = w / 2, by = h - S * 0.04;
    const r = S * 0.31;
    const bodyY = by - r;
    const neckW = S * 0.15, neckTop = bodyY - r - S * 0.17;
    // 影
    g.fillStyle = 'rgba(20,14,8,0.25)';
    g.beginPath();
    g.ellipse(cx + S * 0.03, by, r * 0.95, r * 0.22, 0, 0, TAU);
    g.fill();
    const body = new Path2D();
    body.moveTo(cx - neckW / 2, neckTop + S * 0.04);
    body.lineTo(cx - neckW / 2, bodyY - r * 0.82);
    body.bezierCurveTo(cx - r * 1.08, bodyY - r * 0.62, cx - r * 1.08, by, cx, by);
    body.bezierCurveTo(cx + r * 1.08, by, cx + r * 1.08, bodyY - r * 0.62, cx + neckW / 2, bodyY - r * 0.82);
    body.lineTo(cx + neckW / 2, neckTop + S * 0.04);
    body.closePath();
    // ガラス
    g.fillStyle = 'rgba(225,238,240,0.32)';
    g.fill(body);
    // 中の色水
    g.save();
    g.clip(body);
    const lv = bodyY - r * 0.35;
    const lg = g.createLinearGradient(cx - r, 0, cx + r, 0);
    lg.addColorStop(0, css[2]);
    lg.addColorStop(0.45, css[0]);
    lg.addColorStop(1, css[1]);
    g.fillStyle = lg;
    g.fillRect(0, lv, w, h);
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.beginPath();
    g.ellipse(cx, lv, r * 0.95, r * 0.12, 0, 0, TAU);
    g.fill();
    // 光が色水を通って明るい所
    const rg = g.createRadialGradient(cx + r * 0.25, by - r * 0.45, 0, cx + r * 0.25, by - r * 0.45, r * 0.7);
    rg.addColorStop(0, 'rgba(255,255,255,0.28)');
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, w, h);
    g.restore();
    g.strokeStyle = 'rgba(255,255,255,0.6)';
    g.lineWidth = Math.max(1, S * 0.02);
    g.stroke(body);
    // ハイライト
    g.strokeStyle = 'rgba(255,255,255,0.75)';
    g.lineWidth = Math.max(1.2, S * 0.035);
    g.lineCap = 'round';
    g.beginPath();
    g.arc(cx, bodyY, r * 0.72, Math.PI * 1.08, Math.PI * 1.38);
    g.stroke();
    // コルク
    const ck = g.createLinearGradient(cx - neckW, 0, cx + neckW, 0);
    ck.addColorStop(0, '#8a6038');
    ck.addColorStop(0.5, '#c79a63');
    ck.addColorStop(1, '#7a5230');
    g.fillStyle = ck;
    g.beginPath();
    g.moveTo(cx - neckW * 0.62, neckTop - S * 0.08);
    g.lineTo(cx + neckW * 0.62, neckTop - S * 0.08);
    g.lineTo(cx + neckW * 0.5, neckTop + S * 0.06);
    g.lineTo(cx - neckW * 0.5, neckTop + S * 0.06);
    g.closePath();
    g.fill();
    return { c, w, h, base: [cx, by], mouth: [cx, neckTop - S * 0.08] };
  };

  // ------------------------------------------------------------ 氷のお皿（すきとおった厚い板）
  // S: 幅(px)。anchor: 上面の中心
  F.buildIce = function (S) {
    const rx = S / 2, ry = S * 0.17, th = S * 0.1;
    const pad = Math.ceil(S * 0.06);
    const w = Math.ceil(S + pad * 2), h = Math.ceil(ry * 2 + th + pad * 2);
    const c = canvas(w, h);
    const g = c.getContext('2d');
    const cx = w / 2, cy = pad + ry;
    // 側面
    const sg = g.createLinearGradient(0, cy, 0, cy + ry + th);
    sg.addColorStop(0, 'rgba(150,196,222,0.85)');
    sg.addColorStop(1, 'rgba(96,150,186,0.8)');
    g.fillStyle = sg;
    g.beginPath();
    g.ellipse(cx, cy + th, rx, ry, 0, 0, Math.PI);
    g.lineTo(cx - rx, cy);
    g.ellipse(cx, cy, rx, ry, 0, Math.PI, 0, true);
    g.closePath();
    g.fill();
    // 上面
    const tg = g.createRadialGradient(cx - rx * 0.3, cy - ry * 0.4, 0, cx, cy, rx);
    tg.addColorStop(0, 'rgba(250,254,255,0.95)');
    tg.addColorStop(0.5, 'rgba(214,236,248,0.9)');
    tg.addColorStop(1, 'rgba(170,210,232,0.9)');
    g.fillStyle = tg;
    g.beginPath();
    g.ellipse(cx, cy, rx, ry, 0, 0, TAU);
    g.fill();
    // ひびと気泡
    const rnd = U.rng(31);
    g.strokeStyle = 'rgba(255,255,255,0.7)';
    g.lineWidth = Math.max(1, S * 0.008);
    for (let i = 0; i < 5; i++) {
      const a = rnd() * TAU, l = 0.3 + rnd() * 0.5;
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * rx * 0.15, cy + Math.sin(a) * ry * 0.15);
      g.lineTo(cx + Math.cos(a + 0.2) * rx * l * 0.6, cy + Math.sin(a + 0.2) * ry * l * 0.6);
      g.lineTo(cx + Math.cos(a) * rx * l, cy + Math.sin(a) * ry * l);
      g.stroke();
    }
    for (let i = 0; i < 9; i++) {
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.beginPath();
      g.arc(cx + (rnd() - 0.5) * rx * 1.4, cy + (rnd() - 0.5) * ry * 1.2, S * (0.006 + rnd() * 0.01), 0, TAU);
      g.fill();
    }
    // ふちの光
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.lineWidth = Math.max(1.2, S * 0.012);
    g.beginPath();
    g.ellipse(cx, cy, rx * 0.97, ry * 0.94, 0, Math.PI * 1.05, Math.PI * 1.7);
    g.stroke();
    return { c, w, h, ax: cx, ay: cy, rx, ry, th };
  };

  // ------------------------------------------------------------ あったかい石（平たい石。まん中がほんのり赤い）
  F.buildStone = function (S) {
    const rx = S / 2, ry = S * 0.18, th = S * 0.11;
    const pad = Math.ceil(S * 0.06);
    const w = Math.ceil(S + pad * 2), h = Math.ceil(ry * 2 + th + pad * 2);
    const c = canvas(w, h);
    const g = c.getContext('2d');
    const cx = w / 2, cy = pad + ry;
    const sg = g.createLinearGradient(0, cy, 0, cy + ry + th);
    sg.addColorStop(0, '#6d625a');
    sg.addColorStop(1, '#3f3732');
    g.fillStyle = sg;
    g.beginPath();
    g.ellipse(cx, cy + th * 0.8, rx * 0.98, ry * 1.05, 0, 0, Math.PI);
    g.lineTo(cx - rx, cy);
    g.ellipse(cx, cy, rx, ry, 0, Math.PI, 0, true);
    g.closePath();
    g.fill();
    const tg = g.createRadialGradient(cx - rx * 0.25, cy - ry * 0.5, 0, cx, cy, rx);
    tg.addColorStop(0, '#b4a597');
    tg.addColorStop(0.6, '#8d7f73');
    tg.addColorStop(1, '#6e6259');
    g.fillStyle = tg;
    g.beginPath();
    g.ellipse(cx, cy, rx, ry, 0, 0, TAU);
    g.fill();
    // あたたかさ（まん中がほんのり橙）
    g.save();
    g.beginPath();
    g.ellipse(cx, cy, rx, ry, 0, 0, TAU);
    g.clip();
    g.translate(cx, cy);
    g.scale(1, ry / rx);
    const wg = g.createRadialGradient(0, 0, 0, 0, 0, rx * 0.8);
    wg.addColorStop(0, 'rgba(255,150,70,0.55)');
    wg.addColorStop(0.6, 'rgba(255,120,60,0.18)');
    wg.addColorStop(1, 'rgba(255,120,60,0)');
    g.fillStyle = wg;
    g.fillRect(-rx, -rx, rx * 2, rx * 2);
    g.restore();
    // 石のまだら
    const rnd = U.rng(57);
    for (let i = 0; i < 26; i++) {
      g.fillStyle = rnd() < 0.5 ? 'rgba(60,50,44,0.18)' : 'rgba(230,220,205,0.16)';
      g.beginPath();
      g.ellipse(cx + (rnd() - 0.5) * rx * 1.6, cy + (rnd() - 0.5) * ry * 1.4, S * (0.01 + rnd() * 0.03), S * (0.005 + rnd() * 0.01), 0, 0, TAU);
      g.fill();
    }
    return { c, w, h, ax: cx, ay: cy, rx, ry, th };
  };

  // ------------------------------------------------------------ 植木鉢（素焼き）。anchor: 土の中心
  F.buildPot = function (S) {
    const w = Math.ceil(S * 1.2), h = Math.ceil(S * 1.05);
    const c = canvas(w, h);
    const g = c.getContext('2d');
    const cx = w / 2;
    const topY = S * 0.18, rimH = S * 0.13, botY = h - S * 0.06;
    const rT = S * 0.5, rB = S * 0.34, ry = S * 0.11;
    g.fillStyle = 'rgba(20,14,8,0.28)';
    g.beginPath();
    g.ellipse(cx + S * 0.04, botY, rB * 1.25, ry * 0.9, 0, 0, TAU);
    g.fill();
    const bg = g.createLinearGradient(cx - rT, 0, cx + rT, 0);
    bg.addColorStop(0, '#8e4a2c');
    bg.addColorStop(0.35, '#c8784c');
    bg.addColorStop(0.6, '#b56a42');
    bg.addColorStop(1, '#7a3c22');
    g.fillStyle = bg;
    g.beginPath();
    g.moveTo(cx - rT * 0.9, topY + rimH);
    g.lineTo(cx - rB, botY - ry * 0.3);
    g.ellipse(cx, botY - ry * 0.3, rB, ry * 0.7, 0, Math.PI, 0, true);
    g.lineTo(cx + rT * 0.9, topY + rimH);
    g.closePath();
    g.fill();
    // ふち
    const rg = g.createLinearGradient(cx - rT, 0, cx + rT, 0);
    rg.addColorStop(0, '#9a5432');
    rg.addColorStop(0.35, '#dc8c5e');
    rg.addColorStop(1, '#86432a');
    g.fillStyle = rg;
    g.beginPath();
    g.moveTo(cx - rT, topY);
    g.lineTo(cx - rT * 0.97, topY + rimH);
    g.ellipse(cx, topY + rimH, rT * 0.97, ry, 0, Math.PI, 0, true);
    g.lineTo(cx + rT, topY);
    g.closePath();
    g.fill();
    g.fillStyle = '#b8714a';
    g.beginPath();
    g.ellipse(cx, topY, rT, ry, 0, 0, TAU);
    g.fill();
    // 土
    const sg = g.createRadialGradient(cx - rT * 0.2, topY - ry * 0.3, 0, cx, topY, rT);
    sg.addColorStop(0, '#5b4130');
    sg.addColorStop(1, '#2f2018');
    g.fillStyle = sg;
    g.beginPath();
    g.ellipse(cx, topY + ry * 0.1, rT * 0.86, ry * 0.78, 0, 0, TAU);
    g.fill();
    const rnd = U.rng(12);
    for (let i = 0; i < 30; i++) {
      g.fillStyle = rnd() < 0.5 ? 'rgba(120,90,66,0.5)' : 'rgba(20,12,8,0.4)';
      g.beginPath();
      g.arc(cx + (rnd() - 0.5) * rT * 1.5, topY + ry * 0.1 + (rnd() - 0.5) * ry * 1.1, S * (0.006 + rnd() * 0.01), 0, TAU);
      g.fill();
    }
    return { c, w, h, ax: cx, ay: topY + ry * 0.1, rT, ry };
  };

  // ------------------------------------------------------------ 芽（松の芽生え：細い茎の先に、針のような子葉が輪になって開く）
  F.drawSprout = function (g, x, y, s, grow, sway) {
    const k = U.clamp(grow, 0, 1);
    const hgt = s * (0.25 + 0.75 * k);
    const tx = x + sway * hgt * 0.25, ty = y - hgt;
    g.lineCap = 'round';
    g.strokeStyle = '#b76a4a';
    g.lineWidth = Math.max(1, s * 0.07);
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x, y - hgt * 0.5, tx, ty);
    g.stroke();
    const n = 7;
    const L = s * (0.18 + 0.34 * k);
    g.strokeStyle = '#6aa548';
    g.lineWidth = Math.max(1, s * 0.05);
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + ((i - (n - 1) / 2) / (n - 1)) * 2.6 * (0.55 + 0.45 * k) + sway * 0.2;
      g.beginPath();
      g.moveTo(tx, ty);
      g.quadraticCurveTo(tx + Math.cos(a) * L * 0.6, ty + Math.sin(a) * L * 0.6 - L * 0.1, tx + Math.cos(a) * L, ty + Math.sin(a) * L + L * 0.15);
      g.stroke();
    }
    if (k > 0.55) {
      g.strokeStyle = '#4f8a36';
      const m = (k - 0.55) / 0.45;
      for (let i = 0; i < 4; i++) {
        const a = -Math.PI / 2 + (i - 1.5) * 0.35;
        g.beginPath();
        g.moveTo(tx, ty);
        g.lineTo(tx + Math.cos(a) * L * 0.6 * m, ty + Math.sin(a) * L * 0.6 * m);
        g.stroke();
      }
    }
    // 種の殻をかぶったまま（小さいうち）
    if (k < 0.35) {
      g.fillStyle = '#5a4030';
      g.beginPath();
      g.ellipse(tx, ty - s * 0.03, s * 0.06, s * 0.09, sway * 0.3, 0, TAU);
      g.fill();
    }
  };

  // ------------------------------------------------------------ 見つけたものバッジの絵
  // 松ぼっくりの小さな絵（open: 0 閉じ .. 1 開き）
  function coneIcon(g, cx, cy, s, open, col, opt) {
    opt = opt || {};
    const rows = 6;
    const base = col || [122, 82, 50];
    const dark = `rgb(${base[0] * 0.55 | 0},${base[1] * 0.55 | 0},${base[2] * 0.55 | 0})`;
    const H = s * 0.95;
    const top = cy - H / 2, bot = cy + H / 2;
    for (let r = rows - 1; r >= 0; r--) {
      const t = r / (rows - 1); // 0 下 .. 1 上
      const y = bot - t * H * 0.86 - H * 0.07;
      const env = Math.sin(Math.PI * (0.15 + 0.8 * (1 - t) * 0.85 + 0.05)) * (0.5 + 0.5 * (1 - t));
      const o = opt.half ? (t > 0.45 ? 0 : 1) : opt.crook ? open * (r % 2 ? 0.55 : 1) : open;
      const wid = s * (0.16 + 0.22 * env) * (1 + 0.55 * o);
      const n = 3;
      let rc = base;
      if (opt.rainbow) rc = opt.rainbow[r % opt.rainbow.length];
      const fill = `rgb(${rc[0]},${rc[1]},${rc[2]})`;
      for (let k = 0; k < n; k++) {
        const fx = (k - (n - 1) / 2) / ((n - 1) / 2);
        const x = cx + fx * wid * 0.62;
        const ang = fx * (0.2 + 0.9 * o) * (opt.crook && r % 2 ? -0.6 : 1);
        g.save();
        g.translate(x, y);
        g.rotate(ang);
        g.fillStyle = fill;
        g.beginPath();
        const sw = s * 0.12 * (0.7 + 0.5 * env), sh = s * (0.1 + 0.07 * o);
        g.moveTo(-sw, 0);
        g.lineTo(0, sh);
        g.lineTo(sw, 0);
        g.lineTo(0, -sh * 0.9);
        g.closePath();
        g.fill();
        g.strokeStyle = dark;
        g.lineWidth = Math.max(0.6, s * 0.02);
        g.stroke();
        g.restore();
      }
    }
    void top;
  }
  function drop(g, x, y, r, col) {
    g.fillStyle = col || '#5aa0d8';
    g.beginPath();
    g.moveTo(x, y - r * 1.5);
    g.quadraticCurveTo(x + r, y - r * 0.2, x + r, y + r * 0.2);
    g.arc(x, y + r * 0.2, r, 0, Math.PI);
    g.quadraticCurveTo(x - r, y - r * 0.2, x, y - r * 1.5);
    g.fill();
  }
  function star(g, x, y, r, col) {
    g.fillStyle = col;
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 ? r * 0.45 : r;
      g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    g.closePath();
    g.fill();
  }
  function seedIcon(g, x, y, s, a) {
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.fillStyle = '#d2a56c';
    g.beginPath();
    g.ellipse(s * 0.35, 0, s * 0.45, s * 0.16, 0, 0, TAU);
    g.fill();
    g.fillStyle = '#4c3626';
    g.beginPath();
    g.ellipse(0, 0, s * 0.14, s * 0.1, 0, 0, TAU);
    g.fill();
    g.restore();
  }
  function snow(g, x, y, r) {
    g.strokeStyle = '#7fb8e6';
    g.lineWidth = Math.max(1, r * 0.22);
    g.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI) / 3;
      g.beginPath();
      g.moveTo(x - Math.cos(a) * r, y - Math.sin(a) * r);
      g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      g.stroke();
    }
  }

  const BADGE_DRAW = {
    great: (g, s) => {
      coneIcon(g, 0, s * 0.05, s * 0.8, 1);
      star(g, s * 0.27, -s * 0.27, s * 0.17, '#f2c23a');
      star(g, -s * 0.3, -s * 0.18, s * 0.09, '#f2c23a');
    },
    normal: (g, s) => coneIcon(g, 0, s * 0.03, s * 0.8, 1),
    meh: (g, s) => coneIcon(g, 0, s * 0.03, s * 0.8, 1, null, { crook: true }),
    half: (g, s) => coneIcon(g, 0, s * 0.03, s * 0.8, 1, null, { half: true }),
    slow: (g, s) => {
      g.fillStyle = '#bfe0f2';
      g.beginPath();
      g.ellipse(0, s * 0.33, s * 0.34, s * 0.09, 0, 0, TAU);
      g.fill();
      coneIcon(g, 0, -s * 0.02, s * 0.66, 0.8);
      snow(g, s * 0.3, -s * 0.28, s * 0.09);
    },
    soak: (g, s) => {
      g.fillStyle = 'rgba(80,140,200,0.45)';
      g.beginPath();
      g.ellipse(0, s * 0.33, s * 0.4, s * 0.1, 0, 0, TAU);
      g.fill();
      coneIcon(g, 0, 0, s * 0.72, 0, [70, 46, 30]);
      drop(g, s * 0.3, -s * 0.18, s * 0.08);
      drop(g, -s * 0.3, -s * 0.05, s * 0.06);
    },
    burst: (g, s) => {
      coneIcon(g, 0, s * 0.06, s * 0.6, 1, [150, 120, 92]);
      const a = [-2.5, -1.9, -1.2, -0.6, 0.2, 2.9];
      a.forEach((q, i) => seedIcon(g, Math.cos(q) * s * 0.36, Math.sin(q) * s * 0.33, s * 0.22, q + (i % 2 ? 0.6 : -0.4)));
    },
    tidy: (g, s) => {
      for (let i = 0; i < 4; i++) seedIcon(g, -s * 0.28 + i * s * 0.16, s * 0.18, s * 0.22, -1.2);
      star(g, s * 0.22, -s * 0.22, s * 0.12, '#f2c23a');
      star(g, -s * 0.2, -s * 0.12, s * 0.08, '#f2c23a');
    },
    ice: (g, s) => {
      coneIcon(g, 0, -s * 0.02, s * 0.7, 0, [120, 110, 112]);
      g.fillStyle = 'rgba(200,230,250,0.95)';
      for (const x of [-0.14, 0, 0.13]) {
        g.beginPath();
        g.moveTo(s * (x - 0.04), s * 0.26);
        g.lineTo(s * (x + 0.04), s * 0.26);
        g.lineTo(s * x, s * 0.42);
        g.fill();
      }
      snow(g, s * 0.3, -s * 0.27, s * 0.09);
    },
    steam: (g, s) => {
      coneIcon(g, 0, s * 0.12, s * 0.6, 0);
      g.strokeStyle = 'rgba(150,160,170,0.9)';
      g.lineWidth = s * 0.05;
      g.lineCap = 'round';
      for (const x of [-0.15, 0.05, 0.22]) {
        g.beginPath();
        g.moveTo(s * x, -s * 0.15);
        g.bezierCurveTo(s * (x - 0.08), -s * 0.24, s * (x + 0.08), -s * 0.3, s * x, -s * 0.4);
        g.stroke();
      }
    },
    tip: (g, s) => {
      g.save();
      g.rotate(-1.35);
      coneIcon(g, 0, 0, s * 0.72, 0.4);
      g.restore();
      g.strokeStyle = 'rgba(120,90,60,0.6)';
      g.lineWidth = s * 0.03;
      g.beginPath();
      g.moveTo(-s * 0.4, s * 0.25);
      g.lineTo(s * 0.4, s * 0.25);
      g.stroke();
    },
    color: (g, s) => coneIcon(g, 0, s * 0.03, s * 0.8, 0.8, [214, 58, 52]),
    mix: (g, s) => coneIcon(g, 0, s * 0.03, s * 0.8, 0.8, [70, 160, 70]),
    rainbow: (g, s) => coneIcon(g, 0, s * 0.03, s * 0.8, 0.8, null, { rainbow: [[220, 60, 50], [240, 150, 40], [235, 210, 60], [80, 170, 80], [60, 120, 210], [140, 80, 180]] }),
    mud: (g, s) => {
      coneIcon(g, 0, s * 0.03, s * 0.8, 0.8, [92, 68, 40]);
      g.fillStyle = 'rgba(110,80,50,0.8)';
      g.beginPath();
      g.arc(s * 0.3, -s * 0.25, s * 0.06, 0, TAU);
      g.arc(s * 0.22, -s * 0.36, s * 0.04, 0, TAU);
      g.fill();
    },
    sprout: (g, s) => {
      g.fillStyle = '#c0703f';
      g.beginPath();
      g.moveTo(-s * 0.28, s * 0.05);
      g.lineTo(s * 0.28, s * 0.05);
      g.lineTo(s * 0.2, s * 0.4);
      g.lineTo(-s * 0.2, s * 0.4);
      g.closePath();
      g.fill();
      g.fillStyle = '#3d2a1e';
      g.beginPath();
      g.ellipse(0, s * 0.05, s * 0.27, s * 0.06, 0, 0, TAU);
      g.fill();
      F.drawSprout(g, 0, s * 0.05, s * 0.55, 0.8, 0);
    },
    forest: (g, s) => {
      g.fillStyle = '#c0703f';
      g.beginPath();
      g.moveTo(-s * 0.36, s * 0.12);
      g.lineTo(s * 0.36, s * 0.12);
      g.lineTo(s * 0.27, s * 0.42);
      g.lineTo(-s * 0.27, s * 0.42);
      g.closePath();
      g.fill();
      g.fillStyle = '#3d2a1e';
      g.beginPath();
      g.ellipse(0, s * 0.12, s * 0.35, s * 0.06, 0, 0, TAU);
      g.fill();
      for (const x of [-0.22, 0, 0.22]) F.drawSprout(g, s * x, s * 0.12, s * 0.5, 1, x);
      star(g, s * 0.32, -s * 0.32, s * 0.1, '#f2c23a');
    },
    rain: (g, s) => {
      g.fillStyle = '#9aa6b0';
      g.beginPath();
      g.arc(-s * 0.15, -s * 0.12, s * 0.17, 0, TAU);
      g.arc(s * 0.08, -s * 0.18, s * 0.2, 0, TAU);
      g.arc(s * 0.25, -s * 0.06, s * 0.13, 0, TAU);
      g.fill();
      g.fillRect(-s * 0.3, -s * 0.1, s * 0.66, s * 0.08);
      for (const x of [-0.18, 0.02, 0.22]) drop(g, s * x, s * 0.2 + (x > 0 ? s * 0.06 : 0), s * 0.06);
    },
  };

  // ids の順に横に並べた絵（1つ size px の正方形）
  F.buildBadgeAtlas = function (ids, size) {
    const c = canvas(size * ids.length, size);
    const g = c.getContext('2d');
    ids.forEach((id, i) => {
      g.save();
      g.translate(size * i + size / 2, size / 2);
      const r = size * 0.46;
      const bg = g.createRadialGradient(-r * 0.3, -r * 0.3, 0, 0, 0, r);
      bg.addColorStop(0, 'rgba(255,252,240,0.97)');
      bg.addColorStop(1, 'rgba(236,224,200,0.97)');
      g.fillStyle = bg;
      g.beginPath();
      g.arc(0, 0, r, 0, TAU);
      g.fill();
      g.strokeStyle = 'rgba(150,110,70,0.8)';
      g.lineWidth = Math.max(1, size * 0.04);
      g.stroke();
      g.beginPath();
      g.arc(0, 0, r * 0.94, 0, TAU);
      g.clip();
      const f = BADGE_DRAW[id];
      if (f) f(g, size * 0.8);
      g.restore();
    });
    return c;
  };

  // 色の変換：絵の具の混ざり方（RYB）→ RGB（0..1）
  F.ryb2rgb = function (r, y, b) {
    // Gosset & Chen の立方体の8隅を三重線形補間
    const C = [
      [1, 1, 1], // 000 白
      [0.163, 0.373, 0.6], // 001 青
      [1, 1, 0], // 010 黄
      [0.0, 0.66, 0.2], // 011 緑
      [1, 0, 0], // 100 赤
      [0.5, 0.0, 0.5], // 101 紫
      [1, 0.5, 0], // 110 橙
      [0.2, 0.094, 0.0], // 111 黒っぽい茶
    ];
    const out = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      const c00 = C[0][k] * (1 - r) + C[4][k] * r;
      const c01 = C[1][k] * (1 - r) + C[5][k] * r;
      const c10 = C[2][k] * (1 - r) + C[6][k] * r;
      const c11 = C[3][k] * (1 - r) + C[7][k] * r;
      const c0 = c00 * (1 - y) + c10 * y;
      const c1 = c01 * (1 - y) + c11 * y;
      out[k] = c0 * (1 - b) + c1 * b;
    }
    return out;
  };
})(this);
