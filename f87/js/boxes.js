'use strict';
// f87 — 段ボール箱（テクスチャ生成・透視描画・山積み）
(function () {
  const F = window.F87;

  const KRAFT = [
    [194, 150, 101],
    [183, 139, 92],
    [204, 163, 115],
    [172, 128, 84],
    [190, 152, 108],
  ];
  const WHITE = [226, 220, 205];

  // テクスチャ用の作業キャンバスを使い回す（iPad のキャンバスメモリ対策）
  const pool = [];
  F.scratch = function (i, w, h) {
    let c = pool[i];
    if (!c) c = pool[i] = document.createElement('canvas');
    w = Math.max(1, Math.ceil(w));
    h = Math.max(1, Math.ceil(h));
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    } else {
      const g = c.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, w, h);
    }
    const g = c.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    return c;
  };
  F.freeCanvas = function (c) {
    if (c) {
      c.width = 0;
      c.height = 0;
    }
  };

  F.newBoxLook = function (r, W, H, D) {
    const white = r() < 0.12;
    const look = {
      base: white ? WHITE.slice() : F.pick(r, KRAFT).map((v) => v + F.rr(r, -6, 6)),
      white,
      seamX: W >= D ? r() < 0.85 : r() < 0.25,
      tape: r() < 0.6 ? 'kraft' : r() < 0.7 ? 'clear' : 'none',
      print: null,
      marks: [],
      label: r() < 0.35,
      handhole: r() < 0.4,
      joint: r() < 0.5,
      dents: F.ri(r, 0, 3),
      hTape: r() < 0.15,
      inkDark: r() < 0.5 ? [40, 30, 25] : [25, 45, 90],
    };
    const p = r();
    if (p < 0.2) look.print = { type: 'fruit', fruit: F.pick(r, ['orange', 'apple', 'tomato', 'banana', 'cabbage', 'grape']) };
    else if (p < 0.4) look.print = { type: 'band', color: F.pick(r, [[38, 92, 160], [40, 128, 72], [196, 52, 40], [230, 150, 30]]), icon: F.pick(r, ['fish', 'leaf', 'drop', 'cup', 'star']) };
    else if (p < 0.55) look.print = { type: 'logo', color: F.pick(r, [[38, 92, 160], [176, 40, 40], [40, 110, 70], [60, 50, 45]]), shape: F.pick(r, ['wave', 'mount', 'ring', 'sun']) };
    else if (p < 0.66) look.print = { type: 'frame' };
    if (look.white && !look.print) look.print = { type: 'band', color: [196, 52, 40], icon: 'star' };
    const mk = ['up', 'umbrella', 'glass'];
    for (const m of mk) if (r() < 0.3) look.marks.push(m);
    return look;
  };

  // ---------- 印刷・マーク ----------
  function drawFruit(g, kind, cx, cy, R) {
    const C = {
      orange: [[232, 128, 30], [60, 130, 50]],
      apple: [[200, 40, 38], [70, 120, 40]],
      tomato: [[214, 52, 36], [50, 120, 45]],
      cabbage: [[120, 170, 70], [70, 120, 40]],
      grape: [[110, 50, 120], [70, 120, 40]],
      banana: [[236, 196, 40], [90, 120, 40]],
    }[kind];
    g.save();
    if (kind === 'banana') {
      g.fillStyle = F.col(C[0]);
      for (let i = 0; i < 3; i++) {
        g.beginPath();
        const o = (i - 1) * R * 0.28;
        g.ellipse(cx + o, cy, R * 0.32, R * 0.95, -0.5 + i * 0.25, Math.PI * 0.1, Math.PI * 1.1);
        g.fill();
      }
      g.fillStyle = F.col(C[1]);
      g.fillRect(cx - R * 0.1, cy - R * 1.0, R * 0.25, R * 0.3);
    } else if (kind === 'grape') {
      g.fillStyle = F.col(C[0]);
      const rr = R * 0.24;
      for (let row = 0; row < 4; row++) {
        for (let k = 0; k < 4 - row; k++) {
          g.beginPath();
          g.arc(cx + (k - (3 - row) / 2) * rr * 1.9, cy - R * 0.5 + row * rr * 1.7, rr, 0, Math.PI * 2);
          g.fill();
        }
      }
      g.fillStyle = F.col(C[1]);
      g.beginPath();
      g.ellipse(cx + R * 0.3, cy - R * 0.85, R * 0.35, R * 0.15, -0.4, 0, Math.PI * 2);
      g.fill();
    } else {
      const gr = g.createRadialGradient(cx - R * 0.35, cy - R * 0.35, R * 0.1, cx, cy, R);
      gr.addColorStop(0, F.col(C[0], 1.25));
      gr.addColorStop(1, F.col(C[0], 0.92));
      g.fillStyle = gr;
      g.beginPath();
      g.arc(cx, cy, R, 0, Math.PI * 2);
      g.fill();
      if (kind === 'cabbage') {
        g.strokeStyle = F.col(C[1], 1, 0.7);
        g.lineWidth = R * 0.06;
        for (let i = 0; i < 4; i++) {
          g.beginPath();
          g.arc(cx + R * 0.2, cy + R * 0.1, R * (0.3 + i * 0.17), Math.PI * 0.9, Math.PI * 1.9);
          g.stroke();
        }
      } else {
        g.fillStyle = F.col(C[1]);
        g.beginPath();
        g.ellipse(cx + R * 0.32, cy - R * 0.9, R * 0.38, R * 0.16, -0.5, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = 'rgba(70,45,20,0.9)';
        g.fillRect(cx - R * 0.04, cy - R * 1.05, R * 0.08, R * 0.25);
      }
      if (kind === 'orange') {
        g.fillStyle = 'rgba(255,255,255,0.18)';
        for (let i = 0; i < 14; i++) {
          const a = i * 2.4,
            d = R * 0.7 * ((i * 37) % 10) / 10;
          g.fillRect(cx + Math.cos(a) * d, cy + Math.sin(a) * d, R * 0.05, R * 0.05);
        }
      }
    }
    g.restore();
  }

  function drawIcon(g, icon, cx, cy, s, color) {
    g.save();
    g.fillStyle = color;
    g.strokeStyle = color;
    g.translate(cx, cy);
    g.scale(s, s);
    g.lineWidth = 0.14;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    if (icon === 'fish') {
      g.beginPath();
      g.ellipse(-0.1, 0, 0.6, 0.32, 0, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.moveTo(0.45, 0);
      g.lineTo(0.85, -0.32);
      g.lineTo(0.85, 0.32);
      g.closePath();
      g.fill();
    } else if (icon === 'leaf') {
      g.beginPath();
      g.moveTo(-0.6, 0.5);
      g.quadraticCurveTo(-0.6, -0.6, 0.6, -0.6);
      g.quadraticCurveTo(0.6, 0.5, -0.6, 0.5);
      g.fill();
    } else if (icon === 'drop') {
      g.beginPath();
      g.moveTo(0, -0.7);
      g.quadraticCurveTo(0.55, 0.05, 0.4, 0.3);
      g.arc(0, 0.25, 0.42, 0.1, Math.PI - 0.1);
      g.quadraticCurveTo(-0.55, 0.05, 0, -0.7);
      g.fill();
    } else if (icon === 'cup') {
      g.beginPath();
      g.moveTo(-0.45, -0.5);
      g.lineTo(0.45, -0.5);
      g.lineTo(0.35, 0.55);
      g.lineTo(-0.35, 0.55);
      g.closePath();
      g.fill();
      g.beginPath();
      g.arc(0.5, 0, 0.22, -1.4, 1.4);
      g.stroke();
    } else if (icon === 'star') {
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rad = i % 2 ? 0.3 : 0.7;
        g.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      g.closePath();
      g.fill();
    }
    g.restore();
  }

  function drawMark(g, m, x, y, s, ink) {
    g.save();
    g.translate(x, y);
    g.scale(s, s);
    g.strokeStyle = ink;
    g.fillStyle = ink;
    g.lineWidth = 0.09;
    g.strokeRect(-0.5, -0.5, 1, 1);
    if (m === 'up') {
      for (const o of [-0.18, 0.18]) {
        g.beginPath();
        g.moveTo(o, 0.25);
        g.lineTo(o, -0.15);
        g.stroke();
        g.beginPath();
        g.moveTo(o - 0.12, -0.12);
        g.lineTo(o, -0.32);
        g.lineTo(o + 0.12, -0.12);
        g.closePath();
        g.fill();
      }
      g.fillRect(-0.32, 0.3, 0.64, 0.07);
    } else if (m === 'umbrella') {
      g.beginPath();
      g.arc(0, 0, 0.3, Math.PI, 0);
      g.closePath();
      g.fill();
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(0, 0.28);
      g.arc(-0.07, 0.28, 0.07, 0, Math.PI);
      g.stroke();
      for (const d of [[-0.3, -0.38], [0.05, -0.42], [0.3, -0.36]]) g.fillRect(d[0], d[1], 0.04, 0.08);
    } else if (m === 'glass') {
      g.beginPath();
      g.moveTo(-0.2, -0.35);
      g.lineTo(0.2, -0.35);
      g.quadraticCurveTo(0.22, 0.02, 0, 0.05);
      g.quadraticCurveTo(-0.22, 0.02, -0.2, -0.35);
      g.fill();
      g.fillRect(-0.025, 0.05, 0.05, 0.22);
      g.fillRect(-0.15, 0.27, 0.3, 0.06);
    }
    g.restore();
  }

  function drawLabel(g, r, x, y, w, h) {
    g.save();
    g.translate(x + w / 2, y + h / 2);
    g.rotate(F.rr(r, -0.06, 0.06));
    g.fillStyle = 'rgba(0,0,0,0.15)';
    g.fillRect(-w / 2 + 0.3, -h / 2 + 0.4, w, h);
    g.fillStyle = '#f6f4ee';
    g.fillRect(-w / 2, -h / 2, w, h);
    g.fillStyle = 'rgba(120,120,120,0.55)';
    for (let i = 0; i < 4; i++) g.fillRect(-w / 2 + 0.8, -h / 2 + 0.9 + i * 1.1, F.rr(r, w * 0.3, w * 0.75), 0.45);
    // バーコード
    let bx = -w / 2 + 0.8;
    const by = h / 2 - 2.8;
    g.fillStyle = '#222';
    while (bx < w / 2 - 0.8) {
      const bw = F.pick(r, [0.12, 0.12, 0.25, 0.35]);
      g.fillRect(bx, by, bw, 2.1);
      bx += bw + F.pick(r, [0.12, 0.2, 0.3]);
    }
    g.restore();
  }

  function drawTapeStrip(g, r, x, y, w, h, kind, vertical) {
    if (kind === 'none') return;
    g.save();
    if (kind === 'kraft') {
      g.fillStyle = 'rgba(176,128,66,0.88)';
      g.fillRect(x, y, w, h);
      g.fillStyle = 'rgba(255,230,180,0.22)';
      if (vertical) g.fillRect(x + w * 0.15, y, w * 0.12, h);
      else g.fillRect(x, y + h * 0.15, w, h * 0.12);
    } else {
      g.fillStyle = 'rgba(255,248,225,0.22)';
      g.fillRect(x, y, w, h);
      g.fillStyle = 'rgba(255,255,255,0.42)';
      if (vertical) g.fillRect(x + w * 0.2, y, w * 0.18, h);
      else g.fillRect(x, y + h * 0.2, w, h * 0.18);
    }
    // 縁
    g.fillStyle = 'rgba(80,50,20,0.25)';
    if (vertical) {
      g.fillRect(x, y, 0.15, h);
      g.fillRect(x + w - 0.15, y, 0.15, h);
    } else {
      g.fillRect(x, y, w, 0.15);
      g.fillRect(x, y + h - 0.15, w, 0.15);
    }
    // しわ
    g.strokeStyle = 'rgba(255,255,255,0.25)';
    g.lineWidth = 0.12;
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      if (vertical) {
        const yy = y + r() * h;
        g.moveTo(x, yy);
        g.lineTo(x + w, yy + F.rr(r, -1, 1));
      } else {
        const xx = x + r() * w;
        g.moveTo(xx, y);
        g.lineTo(xx + F.rr(r, -1, 1), y + h);
      }
      g.stroke();
    }
    g.restore();
  }

  function baseFace(g, r, w, h, base, k, flutesVertical) {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, F.col(base, k * 1.04));
    gr.addColorStop(1, F.col(base, k * 0.95));
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    // 中芯の段（うっすら）
    g.fillStyle = 'rgba(90,60,30,0.035)';
    if (flutesVertical) for (let x = 0; x < w; x += 0.8) g.fillRect(x, 0, 0.3, h);
    else for (let y = 0; y < h; y += 0.8) g.fillRect(0, y, w, 0.3);
    // ムラ
    for (let i = 0; i < 6; i++) {
      const cx = r() * w,
        cy = r() * h,
        rad = F.rr(r, 3, 14);
      const rg = g.createRadialGradient(cx, cy, 0, cx, cy, rad);
      const dark = r() < 0.6;
      rg.addColorStop(0, dark ? 'rgba(80,50,20,0.07)' : 'rgba(255,240,210,0.07)');
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = rg;
      g.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
    }
    F.speckle(g, r, 0, 0, w, h, Math.min(500, w * h * 0.12), 0.35);
  }

  function edgeShade(g, w, h, a) {
    const e = 1.6;
    let gr = g.createLinearGradient(0, 0, e, 0);
    gr.addColorStop(0, `rgba(60,35,15,${a})`);
    gr.addColorStop(1, 'rgba(60,35,15,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, e, h);
    gr = g.createLinearGradient(w, 0, w - e, 0);
    gr.addColorStop(0, `rgba(60,35,15,${a})`);
    gr.addColorStop(1, 'rgba(60,35,15,0)');
    g.fillStyle = gr;
    g.fillRect(w - e, 0, e, h);
    gr = g.createLinearGradient(0, h, 0, h - e * 1.6);
    gr.addColorStop(0, `rgba(50,30,12,${a * 1.2})`);
    gr.addColorStop(1, 'rgba(50,30,12,0)');
    g.fillStyle = gr;
    g.fillRect(0, h - e * 1.6, w, e * 1.6);
    gr = g.createLinearGradient(0, 0, 0, e);
    gr.addColorStop(0, 'rgba(255,245,220,0.35)');
    gr.addColorStop(1, 'rgba(255,245,220,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, e);
  }

  function dents(g, r, w, h, n) {
    for (let i = 0; i < n; i++) {
      const x = F.rr(r, 2, w - 2),
        y = F.rr(r, 2, h - 2),
        len = F.rr(r, 3, 12),
        a = F.rr(r, 0, Math.PI);
      g.lineWidth = 0.35;
      g.strokeStyle = 'rgba(70,40,15,0.28)';
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
      g.stroke();
      g.strokeStyle = 'rgba(255,240,210,0.25)';
      g.beginPath();
      g.moveTo(x + 0.35, y + 0.35);
      g.lineTo(x + Math.cos(a) * len + 0.35, y + Math.sin(a) * len + 0.35);
      g.stroke();
    }
    // 角のつぶれ
    if (r() < 0.5) {
      const cx = r() < 0.5 ? 0 : w;
      const rg = g.createRadialGradient(cx, 0, 0, cx, 0, 6);
      rg.addColorStop(0, 'rgba(60,35,15,0.25)');
      rg.addColorStop(1, 'rgba(60,35,15,0)');
      g.fillStyle = rg;
      g.fillRect(cx - 6, 0, 12, 6);
    }
  }

  // 3面テクスチャを作る（res: px/cm）
  F.makeBoxTex = function (b, res) {
    const L = b.look;
    const r = F.rng(b.seed);
    const ink = L.white ? 'rgba(40,40,40,0.9)' : F.col(L.inkDark, 1, 0.82);
    // 正面 W x H
    const fc = F.scratch(0, b.W * res, b.H * res);
    let g = fc.getContext('2d');
    g.scale(res, res);
    baseFace(g, r, b.W, b.H, L.base, 1.0, true);
    const pr = L.print;
    if (pr) {
      g.save();
      if (!L.white) g.globalAlpha = 0.9;
      if (pr.type === 'fruit') {
        const R = Math.min(b.W, b.H) * 0.27;
        if (r() < 0.5) {
          g.fillStyle = L.white ? 'rgba(40,120,60,0.9)' : 'rgba(40,110,60,0.75)';
          g.fillRect(0, b.H * 0.62, b.W, b.H * 0.12);
        }
        drawFruit(g, pr.fruit, b.W * 0.42, b.H * 0.45, R);
        if (r() < 0.6) drawFruit(g, pr.fruit, b.W * 0.42 + R * 1.5, b.H * 0.45 + R * 0.4, R * 0.7);
      } else if (pr.type === 'band') {
        const by = b.H * F.rr(r, 0.35, 0.55),
          bh = b.H * 0.22;
        g.fillStyle = F.col(pr.color, 1, L.white ? 1 : 0.85);
        g.fillRect(0, by, b.W, bh);
        g.fillStyle = 'rgba(255,255,255,0.9)';
        g.fillRect(0, by - 0.8, b.W, 0.4);
        drawIcon(g, pr.icon, b.W * 0.3, by + bh / 2, bh * 0.38, 'rgba(250,248,240,0.95)');
        g.fillStyle = 'rgba(250,248,240,0.9)';
        g.fillRect(b.W * 0.45, by + bh * 0.38, b.W * 0.35, bh * 0.1);
        g.fillRect(b.W * 0.45, by + bh * 0.56, b.W * 0.22, bh * 0.08);
      } else if (pr.type === 'logo') {
        const cx = b.W * 0.5,
          cy = b.H * 0.45,
          R = Math.min(b.W, b.H) * 0.22;
        g.fillStyle = F.col(pr.color, 1, 0.85);
        g.strokeStyle = F.col(pr.color, 1, 0.85);
        g.lineWidth = R * 0.14;
        if (pr.shape === 'ring') {
          g.beginPath();
          g.arc(cx, cy, R, 0, Math.PI * 2);
          g.stroke();
          g.beginPath();
          g.arc(cx, cy, R * 0.45, 0, Math.PI * 2);
          g.fill();
        } else if (pr.shape === 'mount') {
          g.beginPath();
          g.moveTo(cx - R * 1.3, cy + R * 0.6);
          g.lineTo(cx - R * 0.3, cy - R * 0.7);
          g.lineTo(cx + R * 0.2, cy - R * 0.1);
          g.lineTo(cx + R * 0.6, cy - R * 0.5);
          g.lineTo(cx + R * 1.3, cy + R * 0.6);
          g.closePath();
          g.fill();
        } else if (pr.shape === 'wave') {
          for (let k = 0; k < 3; k++) {
            g.beginPath();
            for (let i = 0; i <= 20; i++) {
              const x = cx - R * 1.3 + (i / 20) * R * 2.6;
              const y = cy - R * 0.4 + k * R * 0.45 + Math.sin(i * 0.8) * R * 0.15;
              if (i === 0) g.moveTo(x, y);
              else g.lineTo(x, y);
            }
            g.stroke();
          }
        } else {
          g.beginPath();
          g.arc(cx, cy, R * 0.5, 0, Math.PI * 2);
          g.fill();
          for (let i = 0; i < 10; i++) {
            const a = (i / 10) * Math.PI * 2;
            g.beginPath();
            g.moveTo(cx + Math.cos(a) * R * 0.68, cy + Math.sin(a) * R * 0.68);
            g.lineTo(cx + Math.cos(a) * R * 1.0, cy + Math.sin(a) * R * 1.0);
            g.stroke();
          }
        }
        g.fillRect(cx - R * 1.1, cy + R * 1.05, R * 2.2, R * 0.16);
      } else if (pr.type === 'frame') {
        g.strokeStyle = ink;
        g.lineWidth = 0.35;
        g.strokeRect(3, 3, b.W - 6, b.H - 6);
        g.lineWidth = 0.15;
        g.strokeRect(4, 4, b.W - 8, b.H - 8);
        g.fillStyle = ink;
        g.fillRect(b.W * 0.3, b.H * 0.4, b.W * 0.4, 1.0);
        g.fillRect(b.W * 0.35, b.H * 0.5, b.W * 0.3, 0.7);
      }
      g.restore();
    }
    // 取扱いマーク
    let mx = b.W - 5;
    for (const m of L.marks) {
      if (mx < b.W * 0.5) break;
      drawMark(g, m, mx, 5.5, 6, ink);
      mx -= 7.5;
    }
    if (L.label && b.W > 30 && b.H > 22) drawLabel(g, r, F.rr(r, 3, b.W * 0.25), b.H - 12, 12, 8.5);
    // 上フラップのテープの端（継ぎ目が奥行き方向の箱）
    if (!L.seamX) drawTapeStrip(g, r, b.W / 2 - 2.4, 0, 4.8, F.rr(r, 6, 9), L.tape, true);
    dents(g, r, b.W, b.H, L.dents);
    edgeShade(g, b.W, b.H, 0.3);

    // 上面 W x D（y=0 が奥）
    const tc = F.scratch(1, b.W * res, b.D * res);
    g = tc.getContext('2d');
    g.scale(res, res);
    baseFace(g, r, b.W, b.D, L.base, 1.1, false);
    // フラップ
    if (L.seamX) {
      const m = b.D / 2;
      let gr = g.createLinearGradient(0, 0, 0, m);
      gr.addColorStop(0, 'rgba(255,245,220,0.15)');
      gr.addColorStop(1, 'rgba(80,50,20,0.06)');
      g.fillStyle = gr;
      g.fillRect(0, 0, b.W, m);
      gr = g.createLinearGradient(0, m, 0, b.D);
      gr.addColorStop(0, 'rgba(255,245,220,0.1)');
      gr.addColorStop(1, 'rgba(80,50,20,0.06)');
      g.fillStyle = gr;
      g.fillRect(0, m, b.W, b.D - m);
      g.fillStyle = 'rgba(50,30,10,0.55)';
      g.fillRect(0, m - 0.2, b.W, 0.4);
      drawTapeStrip(g, r, -1, m - 2.4, b.W + 2, 4.8, L.tape, false);
      if (L.hTape && L.tape !== 'none') {
        drawTapeStrip(g, r, 0, 0, 4.8, b.D, L.tape, true);
        drawTapeStrip(g, r, b.W - 4.8, 0, 4.8, b.D, L.tape, true);
      }
    } else {
      const m = b.W / 2;
      g.fillStyle = 'rgba(50,30,10,0.55)';
      g.fillRect(m - 0.2, 0, 0.4, b.D);
      drawTapeStrip(g, r, m - 2.4, -1, 4.8, b.D + 2, L.tape, true);
    }
    // 折り目のハイライト
    g.fillStyle = 'rgba(255,245,220,0.3)';
    g.fillRect(0, b.D - 0.8, b.W, 0.8);
    g.fillStyle = 'rgba(60,35,15,0.2)';
    g.fillRect(0, 0, b.W, 0.5);
    g.fillRect(0, 0, 0.5, b.D);
    g.fillRect(b.W - 0.5, 0, 0.5, b.D);
    dents(g, r, b.W, b.D, Math.max(0, L.dents - 1));

    // 側面 D x H（x=0 が手前）
    const sc = F.scratch(2, b.D * res, b.H * res);
    g = sc.getContext('2d');
    g.scale(res, res);
    baseFace(g, r, b.D, b.H, L.base, 0.8, true);
    if (L.joint) {
      g.fillStyle = 'rgba(60,35,15,0.12)';
      g.fillRect(b.D - 3.5, 0, 3.5, b.H);
      g.fillStyle = 'rgba(60,35,15,0.35)';
      g.fillRect(b.D - 3.5, 0, 0.25, b.H);
    }
    if (L.handhole && b.H > 25) {
      const hx = b.D / 2,
        hy = b.H * 0.26;
      g.fillStyle = 'rgba(40,24,10,0.9)';
      F.roundRect(g, hx - 5, hy - 1.7, 10, 3.4, 1.7);
      g.fill();
      g.fillStyle = 'rgba(255,240,210,0.25)';
      g.fillRect(hx - 4, hy + 1.7, 8, 0.4);
    }
    if (L.seamX) drawTapeStrip(g, r, b.D / 2 - 2.4, 0, 4.8, F.rr(r, 6, 9), L.tape, true);
    if (L.print && L.print.type === 'band') {
      g.fillStyle = F.col(L.print.color, 0.8, 0.8);
      g.fillRect(0, b.H * 0.45, b.D, b.H * 0.12);
    }
    dents(g, r, b.D, b.H, Math.max(0, L.dents - 1));
    edgeShade(g, b.D, b.H, 0.35);
    return { front: fc, top: tc, side: sc };
  };

  // 透視で箱を描く（ワールドpx）
  F.drawBox3D = function (ctx, b, tex, X0, Y0, Z0, ds) {
    const cam = F.cam;
    const x0 = X0,
      x1 = X0 + b.W,
      y0 = Y0,
      y1 = Y0 + b.H,
      z0 = Z0,
      z1 = Z0 + b.D;
    const s0 = F.sc(z0);
    // 側面
    if (x1 < 0 || x0 > 0) {
      const X = x1 < 0 ? x1 : x0;
      const w = Math.abs(F.px(X, z1) - F.px(X, z0)) * ds;
      const n = F.clamp(Math.ceil(w / 1.5), 1, 40);
      F.texSide(ctx, tex.side, X, y0, y1, z0, z1, n);
      // 側面の陰
      ctx.fillStyle = 'rgba(30,18,8,0.12)';
      F.poly(ctx, [F.P(X, y1, z0), F.P(X, y1, z1), F.P(X, y0, z1), F.P(X, y0, z0)]);
      ctx.fill();
    }
    // 上面
    if (y1 < cam.H - 0.5) {
      const h = (F.py(y1, z0) - F.py(y1, z1)) * ds;
      const n = F.clamp(Math.ceil(h / 1.5), 1, 40);
      F.texTop(ctx, tex.top, x0, x1, y1, z0, z1, n);
    }
    // 正面
    const fx = F.px(x0, z0),
      fy = F.py(y1, z0);
    ctx.drawImage(tex.front, fx, fy, b.W * s0, b.H * s0);
    // 稜線
    ctx.fillStyle = 'rgba(255,240,215,0.35)';
    ctx.fillRect(fx, fy, b.W * s0, Math.max(0.6, 0.35 * s0));
  };

  F.boxCorners = function (b, X0, Y0, Z0) {
    const out = [];
    for (const X of [X0, X0 + b.W]) for (const Y of [Y0, Y0 + b.H]) for (const Z of [Z0, Z0 + b.D]) out.push(F.P(X, Y, Z));
    return out;
  };

  // スプライト化（静止時の見た目をキャッシュ）
  F.buildBoxSprite = function (b, ds, texRes) {
    if (b.spr) F.freeCanvas(b.spr.c);
    const pts = F.boxCorners(b, b.X0, b.restY, b.Z0);
    let mnx = 1e9,
      mny = 1e9,
      mxx = -1e9,
      mxy = -1e9;
    for (const p of pts) {
      if (p[0] < mnx) mnx = p[0];
      if (p[1] < mny) mny = p[1];
      if (p[0] > mxx) mxx = p[0];
      if (p[1] > mxy) mxy = p[1];
    }
    mnx -= 1;
    mny -= 1;
    mxx += 1;
    mxy += 1;
    const c = F.canvas((mxx - mnx) * ds, (mxy - mny) * ds);
    const g = c.getContext('2d');
    g.setTransform(ds, 0, 0, ds, -mnx * ds, -mny * ds);
    const tex = F.makeBoxTex(b, texRes);
    F.drawBox3D(g, b, tex, b.X0, b.restY, b.Z0, ds);
    // 位置による明るさ（奥・左・低い所ほど暗い）
    const dk = F.clamp((b.Z0 - 330) / 360, 0, 1) * 0.16 + F.clamp((-b.X0 - 250) / 500, 0, 1) * 0.1 + (b.restY < 60 && b.Z0 > 480 ? 0.06 : 0) - F.clamp((b.restY - 150) / 200, 0, 1) * 0.05;
    if (dk > 0.005) {
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = `rgba(28,20,12,${dk})`;
      g.fillRect(mnx, mny, mxx - mnx, mxy - mny);
      g.globalCompositeOperation = 'source-over';
    }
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

  // ---------- 山積みの生成 ----------
  F.makePile = function (seed, vr) {
    const r = F.rng(seed);
    const leftPx = vr ? Math.max(-340, vr.x0 - 30) : -30;
    // 奥の列ほど高く、大きな箱を下に
    const rows = [
      { z: 690, depth: 72, lv: [4, 6], hmax: 330, big: 1 },
      { z: 604, depth: 74, lv: [3, 5], hmax: 275, big: 0.8 },
      { z: 518, depth: 74, lv: [2, 4], hmax: 215, big: 0.55 },
      { z: 432, depth: 74, lv: [2, 3], hmax: 150, big: 0.3 },
      { z: 346, depth: 74, lv: [1, 2], hmax: 100, big: 0 },
      { z: 282, depth: 50, lv: [1, 2], hmax: 90, big: 0, right: 720 },
      { z: 296, depth: 50, lv: [1, 2], hmax: 80, big: 0, from: 214, to: 400 },
    ];
    // 縦長の画面は足もとの床が広く見えるので、すぐ手前にも少し置く
    if (vr && vr.y1 > 1150) {
      rows.push({ z: 226, depth: 46, lv: [1, 2], hmax: 85, big: 0, right: 930 });
      rows.push({ z: 236, depth: 46, lv: [1, 2], hmax: 80, big: 0, from: 130, to: 236 });
    }
    const boxes = [];
    const stacks = [];
    let id = 0;
    rows.forEach((row, ri) => {
      let xLeft = ((leftPx - F.cam.cx) * row.z) / F.cam.f;
      let xRight = ((row.right || (ri === 4 ? 860 : 902)) - F.cam.cx) * row.z / F.cam.f;
      if (row.from !== undefined) {
        xLeft = row.from;
        xRight = row.to;
      }
      let x = xLeft + F.rr(r, -10, 10);
      while (x < xRight - 34) {
        const W = Math.round(F.rr(r, 50, 78) + row.big * F.rr(r, 0, 22));
        if (x + W > xRight + 8) break;
        const st = { row: ri, x, boxes: [], z: row.z };
        // 右側ほど低く（圧縮機の前をあける）
        const t = (x - xLeft) / Math.max(1, xRight - xLeft);
        let lv = F.ri(r, row.lv[0], row.lv[1]);
        if (t > 0.72) lv = Math.max(1, lv - 1);
        let hmax = row.hmax * (t > 0.72 ? 0.75 : 1);
        let y = 0;
        for (let k = 0; k < lv; k++) {
          const w = k === 0 ? W : Math.round(F.clamp(W + F.rr(r, -18, 4), 36, W + 2));
          const bigK = k === 0 ? row.big : row.big * 0.4;
          const H = Math.round(F.rr(r, 30, 52) + bigK * F.rr(r, 6, 28));
          const D = Math.round(F.clamp(F.rr(r, 42, row.depth), 36, row.depth));
          if (y + H > hmax) break;
          const b = {
            id: id++,
            seed: Math.floor(r() * 1e9),
            W: w,
            H,
            D,
            X0: x + (W - w) / 2 + F.rr(r, -3, 3),
            Z0: row.z + F.rr(r, 0, 4),
            restY: y,
            y,
            vy: 0,
            state: 'pile',
            stack: st,
            level: k,
          };
          b.look = F.newBoxLook(F.rng(b.seed ^ 0x5bd1e995), w, H, D);
          st.boxes.push(b);
          boxes.push(b);
          y += H;
        }
        stacks.push(st);
        x += W + F.rr(r, 1, 6);
      }
    });
    return { boxes, stacks };
  };

  // 描画順：奥の列から、同じ列では中心から遠い順、下から
  F.sortPile = function (boxes) {
    return boxes.slice().sort((a, b) => {
      if (a.stack.row !== b.stack.row) return a.stack.row - b.stack.row;
      if (a.stack !== b.stack) {
        const ca = Math.abs(a.stack.x + 30),
          cb = Math.abs(b.stack.x + 30);
        return cb - ca;
      }
      return a.level - b.level;
    });
  };
})();
