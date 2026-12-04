'use strict';
// f87 — スタンプ台：見つけた「結果」を壁のボードにシールで貼る（localStorage に保存）
(function () {
  const F = window.F87;

  // 並び順（上の段：段ボールの結果・失敗、下の段：イタズラ）
  F.STAMP_IDS = ['great', 'normal', 'loose', 'thin', 'ribbon', 'whiff', 'jam', 'overflow', 'spill', 'burst', 'overload', 'safety', 'sleep', 'cushion', 'ball', 'plush', 'sponge', 'balloon'];
  const KEY = 'f87-stamps-v1';

  const S = (F.stamps = {
    found: new Set(),
    bales: 0,
    load() {
      try {
        const v = JSON.parse(localStorage.getItem(KEY) || '{}');
        if (Array.isArray(v.found)) for (const id of v.found) if (F.STAMP_IDS.includes(id)) S.found.add(id);
        S.bales = v.bales | 0;
      } catch (e) {
        /* 保存できない環境でも遊べる */
      }
    },
    save() {
      try {
        localStorage.setItem(KEY, JSON.stringify({ found: [...S.found], bales: S.bales }));
      } catch (e) {
        /* noop */
      }
    },
    add(id) {
      if (S.found.has(id)) return false;
      S.found.add(id);
      S.save();
      return true;
    },
    reset() {
      S.found.clear();
      S.bales = 0;
      S.save();
    },
  });
  S.load();

  // ボードの位置（奥の壁、時計の上の空いた所）
  const BD = (F.STAMP_BOARD = { X0: -200, X1: 140, Y0: 292, Y1: 374, Z: 799, cols: 9, rows: 2 });

  F.stampSlot = function (i) {
    const c = i % BD.cols,
      r = Math.floor(i / BD.cols);
    const cw = (BD.X1 - BD.X0 - 12) / BD.cols,
      ch = (BD.Y1 - BD.Y0 - 10) / BD.rows;
    const X = BD.X0 + 6 + cw * (c + 0.5),
      Y = BD.Y1 - 5 - ch * (r + 0.5);
    const p = F.P(X, Y, BD.Z);
    return { x: p[0], y: p[1], r: Math.min(cw, ch) * 0.42 * F.sc(BD.Z) };
  };

  F.drawStampBoard = function (g, found, hi) {
    const a = F.P(BD.X0, BD.Y1, BD.Z),
      b = F.P(BD.X1, BD.Y0, BD.Z);
    const w = b[0] - a[0],
      h = b[1] - a[1];
    // 影
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.fillRect(a[0] + 3, a[1] + 4, w, h);
    // 木の枠
    g.fillStyle = '#8a6440';
    g.fillRect(a[0], a[1], w, h);
    g.fillStyle = 'rgba(255,230,190,0.35)';
    g.fillRect(a[0], a[1], w, 1.5);
    // 中（コルク色）
    const m = 4;
    const gr = g.createLinearGradient(0, a[1], 0, b[1]);
    gr.addColorStop(0, '#d9b98a');
    gr.addColorStop(1, '#c9a674');
    g.fillStyle = gr;
    g.fillRect(a[0] + m, a[1] + m, w - m * 2, h - m * 2);
    const r = F.rng(31);
    g.fillStyle = 'rgba(120,80,40,0.25)';
    for (let i = 0; i < 260; i++) g.fillRect(a[0] + m + r() * (w - m * 2), a[1] + m + r() * (h - m * 2), 0.8, 0.8);
    for (let i = 0; i < F.STAMP_IDS.length; i++) {
      const sl = F.stampSlot(i);
      const id = F.STAMP_IDS[i];
      if (found.has(id)) {
        F.drawStampIcon(g, id, sl.x, sl.y, sl.r * (hi === id ? 1.15 : 1));
      } else {
        g.strokeStyle = 'rgba(110,75,40,0.45)';
        g.lineWidth = 1;
        g.setLineDash([2, 2]);
        g.beginPath();
        g.arc(sl.x, sl.y, sl.r * 0.82, 0, Math.PI * 2);
        g.stroke();
        g.setLineDash([]);
      }
    }
  };

  function block(g, x, y, w, h, bands, col) {
    g.fillStyle = col || '#a8784a';
    g.fillRect(x, y, w, h);
    g.fillStyle = 'rgba(70,45,20,0.35)';
    for (let k = 1; k < 4; k++) g.fillRect(x, y + (h * k) / 4, w, Math.max(0.5, h * 0.04));
    g.fillStyle = 'rgba(255,235,200,0.3)';
    g.fillRect(x, y, w, Math.max(0.6, h * 0.06));
    g.fillStyle = '#f0c83a';
    for (let k = 0; k < bands; k++) g.fillRect(x + (w * (k + 1)) / (bands + 1) - w * 0.03, y, w * 0.06, h);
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

  function cloud(g, x, y, r) {
    g.fillStyle = 'rgba(255,255,255,0.95)';
    for (const [dx, dy, rr] of [
      [0, 0, 0.5],
      [-0.45, 0.15, 0.36],
      [0.45, 0.12, 0.38],
      [0.15, -0.3, 0.36],
    ]) {
      g.beginPath();
      g.arc(x + dx * r, y + dy * r, rr * r, 0, Math.PI * 2);
      g.fill();
    }
  }

  // 丸いシール
  F.drawStampIcon = function (g, id, cx, cy, R) {
    const bgs = {
      great: '#fff1b8',
      normal: '#f3e6cf',
      loose: '#f3e6cf',
      thin: '#f3e6cf',
      ribbon: '#ffe0e6',
      whiff: '#dfeefe',
      jam: '#dfeefe',
      overflow: '#f3e6cf',
      spill: '#dfeefe',
      burst: '#f3e6cf',
      overload: '#e6eef2',
      safety: '#fff1c8',
      sleep: '#e4e0f6',
      cushion: '#ffe6ee',
      ball: '#e6f4ff',
      plush: '#fff0e0',
      sponge: '#f0fbe0',
      balloon: '#e6f0ff',
    };
    g.save();
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.beginPath();
    g.arc(cx + R * 0.08, cy + R * 0.1, R, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(cx, cy, R, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = bgs[id] || '#eee';
    g.beginPath();
    g.arc(cx, cy, R * 0.86, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.arc(cx, cy, R * 0.86, 0, Math.PI * 2);
    g.clip();
    const u = R / 10;
    const toy = (kind, sc, dy) => {
      const T = F.TOYS[kind];
      const s = ((R * 1.25) / Math.max(T.W, T.H)) * (sc || 1);
      F.drawToy(g, kind, cx, cy + T.H * s * 0.5 + (dy || 0) * u, s, {});
    };
    switch (id) {
      case 'great':
        block(g, cx - 5 * u, cy - 3 * u, 10 * u, 7 * u, 3);
        star(g, cx + 4.5 * u, cy - 4.5 * u, 3 * u, '#f5b400');
        star(g, cx - 5 * u, cy - 5.5 * u, 1.6 * u, '#f5b400');
        break;
      case 'normal':
        block(g, cx - 5 * u, cy - 3.5 * u, 10 * u, 7 * u, 3);
        break;
      case 'loose':
        block(g, cx - 4.5 * u, cy - 5 * u, 9 * u, 9 * u, 1, '#b88a58');
        g.fillStyle = '#c99c66';
        for (const [x, y, a] of [
          [-5.5, -2, -0.5],
          [5.2, 0, 0.6],
          [-5, 2.5, 0.3],
          [4.8, -4, -0.4],
        ]) {
          g.save();
          g.translate(cx + x * u, cy + y * u);
          g.rotate(a);
          g.fillRect(-2 * u, -0.6 * u, 4 * u, 1.2 * u);
          g.restore();
        }
        break;
      case 'thin':
        block(g, cx - 6.5 * u, cy + 0.5 * u, 13 * u, 2.2 * u, 2);
        break;
      case 'ribbon':
        block(g, cx - 5 * u, cy - 1.5 * u, 10 * u, 6 * u, 5);
        g.fillStyle = '#e04a5c';
        g.beginPath();
        g.moveTo(cx, cy - 2 * u);
        g.lineTo(cx - 3.5 * u, cy - 5 * u);
        g.lineTo(cx - 3.5 * u, cy + 0.5 * u);
        g.closePath();
        g.moveTo(cx, cy - 2 * u);
        g.lineTo(cx + 3.5 * u, cy - 5 * u);
        g.lineTo(cx + 3.5 * u, cy + 0.5 * u);
        g.closePath();
        g.fill();
        break;
      case 'whiff':
        g.fillStyle = '#a8784a';
        g.fillRect(cx - 1.2 * u, cy + 2 * u, 2.4 * u, 2.4 * u);
        g.strokeStyle = '#4a7bc8';
        g.lineWidth = 1.2 * u;
        g.lineCap = 'round';
        g.beginPath();
        g.arc(cx, cy - 1 * u, 5 * u, Math.PI * 1.1, Math.PI * 1.95);
        g.stroke();
        g.beginPath();
        g.moveTo(cx + 4.7 * u, cy - 3.5 * u);
        g.lineTo(cx + 5.5 * u, cy - 0.5 * u);
        g.lineTo(cx + 2.6 * u, cy - 1.6 * u);
        g.stroke();
        break;
      case 'jam':
        g.fillStyle = '#2660aa';
        g.fillRect(cx - 6 * u, cy - 6 * u, 12 * u, 12 * u);
        g.fillStyle = '#1d1d1d';
        g.fillRect(cx - 4.5 * u, cy - 3 * u, 9 * u, 8 * u);
        g.save();
        g.translate(cx + 1 * u, cy - 1 * u);
        g.rotate(-0.4);
        g.fillStyle = '#c4935e';
        g.fillRect(-4 * u, -2.5 * u, 8 * u, 5 * u);
        g.restore();
        g.fillStyle = '#e8b818';
        g.fillRect(cx - 6 * u, cy - 6 * u, 12 * u, 1.6 * u);
        break;
      case 'overflow':
        for (const [x, y, a] of [
          [-3, 3, -0.2],
          [3.2, 3.2, 0.25],
          [0, -2, 0.1],
        ]) {
          g.save();
          g.translate(cx + x * u, cy + y * u);
          g.rotate(a);
          g.fillStyle = '#c4935e';
          g.fillRect(-3 * u, -2.3 * u, 6 * u, 4.6 * u);
          g.fillStyle = 'rgba(140,100,50,0.8)';
          g.fillRect(-0.4 * u, -2.3 * u, 0.8 * u, 4.6 * u);
          g.restore();
        }
        break;
      case 'spill':
        g.fillStyle = '#2660aa';
        g.fillRect(cx - 6.5 * u, cy - 5 * u, 6 * u, 10 * u);
        g.fillStyle = '#1d1d1d';
        g.fillRect(cx - 5 * u, cy - 3 * u, 3 * u, 7 * u);
        g.save();
        g.translate(cx + 3 * u, cy + 2 * u);
        g.rotate(0.5);
        g.fillStyle = '#c4935e';
        g.fillRect(-2.4 * u, -2.4 * u, 4.8 * u, 4.8 * u);
        g.restore();
        g.strokeStyle = '#6a8';
        g.lineWidth = 0.8 * u;
        g.beginPath();
        g.arc(cx + 3 * u, cy + 2 * u, 4.2 * u, Math.PI * 1.2, Math.PI * 1.7);
        g.stroke();
        break;
      case 'burst':
        for (const [x, y, a] of [
          [-3, -3, -0.5],
          [3, -2, 0.4],
          [-2, 2.5, 0.2],
          [3.5, 3, -0.3],
          [0, 0, 0.9],
        ]) {
          g.save();
          g.translate(cx + x * u, cy + y * u);
          g.rotate(a);
          g.fillStyle = '#c4935e';
          g.fillRect(-3 * u, -0.7 * u, 6 * u, 1.4 * u);
          g.restore();
        }
        break;
      case 'overload':
        cloud(g, cx - 0.5 * u, cy - 2 * u, 7 * u);
        g.fillStyle = '#8a9096';
        g.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3;
          g.lineTo(cx + 3.5 * u + Math.cos(a) * 2 * u, cy + 4 * u + Math.sin(a) * 2 * u);
        }
        g.closePath();
        g.fill();
        g.fillStyle = '#4a5056';
        g.beginPath();
        g.arc(cx + 3.5 * u, cy + 4 * u, 0.8 * u, 0, Math.PI * 2);
        g.fill();
        break;
      case 'safety':
        g.fillStyle = 'rgba(255,180,40,0.5)';
        g.beginPath();
        g.moveTo(cx, cy);
        g.arc(cx, cy, 9 * u, -Math.PI * 0.9, -Math.PI * 0.6);
        g.closePath();
        g.moveTo(cx, cy);
        g.arc(cx, cy, 9 * u, -Math.PI * 0.4, -Math.PI * 0.1);
        g.closePath();
        g.fill();
        g.fillStyle = '#ffa31a';
        g.beginPath();
        g.arc(cx, cy + 1 * u, 3.6 * u, Math.PI, 0);
        g.fill();
        g.fillStyle = '#3a3f44';
        g.fillRect(cx - 4.5 * u, cy + 1 * u, 9 * u, 2.4 * u);
        break;
      case 'sleep':
        g.fillStyle = '#e8b818';
        g.beginPath();
        g.arc(cx - 1 * u, cy + 1.5 * u, 4.6 * u, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#c4271f';
        g.beginPath();
        g.arc(cx - 1 * u, cy + 1.5 * u, 3.2 * u, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#f5d76a';
        g.beginPath();
        g.arc(cx + 4.5 * u, cy - 4 * u, 2.6 * u, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = bgs.sleep;
        g.beginPath();
        g.arc(cx + 5.6 * u, cy - 4.8 * u, 2.2 * u, 0, Math.PI * 2);
        g.fill();
        break;
      case 'cushion':
        toy('cushion', 1.05, 0);
        break;
      case 'ball':
        toy('ball', 1, 0);
        break;
      case 'plush':
        toy('plush', 1.15, 0.5);
        break;
      case 'sponge':
        toy('sponge', 1, 1);
        g.strokeStyle = '#7fb24a';
        g.lineWidth = 0.7 * u;
        for (const sx of [-1, 1]) {
          g.beginPath();
          g.arc(cx + sx * 6 * u, cy, 2.5 * u, sx > 0 ? -0.8 : Math.PI - 0.8, sx > 0 ? 0.8 : Math.PI + 0.8);
          g.stroke();
        }
        break;
      case 'balloon':
        toy('balloon', 1.25, 2);
        break;
    }
    g.restore();
  };
})();
