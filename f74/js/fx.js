// f74 磁性流体 — 演出（しずく・星・きらきら）と「見つけた結果」のスタンプ帳（保存つき）、机の上の道具
(function () {
  'use strict';
  const F74 = (window.F74 = window.F74 || {});

  // ---------- 見つけられる結果（文字は使わず、絵のスタンプで並べる） ----------
  // kind: good=うまくいった / meh=いまいち / fail=失敗（直せる） / fun=イタズラ・発見
  const OUT = [
    { id: 'great', kind: 'good' }, // きれいにそろった大きな山（大成功）
    { id: 'good', kind: 'good' }, // ふつうの山
    { id: 'poor', kind: 'meh' }, // ちょぼちょぼ（遠すぎ・短すぎ）
    { id: 'messy', kind: 'meh' }, // でこぼこ（急に近づけた）
    { id: 'stuck', kind: 'fail' }, // 液が磁石に飛びついた（近づけすぎ）
    { id: 'wall', kind: 'fail' }, // 液が壁にべったり（壁に近づけすぎ）
    { id: 'fixed', kind: 'good' }, // 失敗をなおした
    { id: 'tear', kind: 'fun' }, // 速く動かしてちぎれた
    { id: 'bridge', kind: 'fun' }, // 2本の磁石のあいだに橋
    { id: 'snap', kind: 'fun' }, // 2本の磁石がカチッとくっついて変な形
    { id: 'swirl', kind: 'fun' }, // 磁石を回して、うずまき
    { id: 'dance', kind: 'fun' }, // リズムよくたたいて、ダンス
    { id: 'jump', kind: 'fun' }, // さっと引き上げて、ぴょん
    { id: 'hedgehog', kind: 'fun' }, // 鉄の玉のはりねずみ
    { id: 'ballmag', kind: 'fun' }, // 玉が磁石に飛びついた
    { id: 'slosh', kind: 'fun' }, // ガラスをたくさんたたいて、じゃぶじゃぶ
  ];
  const KEY = 'f74-stamps-v1';

  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (s && s.found) return s;
    } catch (e) {}
    return { found: {}, plays: 0, done: false };
  }
  const book = load();
  book.plays = (book.plays || 0) + 1;
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(book));
    } catch (e) {}
  }
  save();

  // ---------- 机の上の配置（画面座標） ----------
  const UI = {
    W: 0,
    H: 0,
    u: 40,
    stamps: { x: 0, y: 0, cell: 40, cols: 4, rows: 4 },
    tray: { x: 0, y: 0, r: 50 },
    spare: { x: 0, y: 0, w: 100, h: 30 },
  };
  function layout(W, H) {
    const u = Math.max(30, Math.min(54, Math.min(W, H) * 0.062));
    UI.W = W;
    UI.H = H;
    UI.u = u;
    const cell = u;
    UI.stamps = { x: W - 10 - 4 * cell, y: 10, cell: cell, cols: 4, rows: 4 };
    UI.tray = { x: 12 + u * 1.5, y: 16 + u * 1.0, r: u * 1.35 };
    UI.spare = { x: 14 + u * 1.6, y: H - 18 - u * 0.8, w: u * 2.5, h: u * 0.62 };
  }
  function slotPos(i) {
    const S = UI.stamps;
    const c = i % S.cols,
      r = (i / S.cols) | 0;
    return { x: S.x + (c + 0.5) * S.cell, y: S.y + (r + 0.5) * S.cell };
  }
  function trayBallPos(k) {
    const T = UI.tray;
    const a = [-0.38, 0.0, 0.38][k];
    return { x: T.x + a * T.r * 1.05, y: T.y + (k === 1 ? -0.1 : 0.05) * T.r, r: T.r * 0.2 };
  }
  function hitTray(x, y) {
    const T = UI.tray;
    const dx = (x - T.x) / (T.r * 1.15),
      dy = (y - T.y) / (T.r * 0.75);
    return dx * dx + dy * dy < 1;
  }
  function hitSpare(x, y) {
    const P = UI.spare;
    return Math.abs(x - P.x) < P.w * 0.62 && Math.abs(y - P.y) < P.h * 1.3 + 12;
  }
  function hitStamps(x, y) {
    const S = UI.stamps;
    return x > S.x - 6 && y < S.y + S.rows * S.cell + 6;
  }

  // ---------- スタンプの絵 ----------
  function spike(ctx, x, y, w, h, lean) {
    ctx.beginPath();
    ctx.moveTo(x - w, y);
    ctx.quadraticCurveTo(x - w * 0.25, y - h * 0.35, x + (lean || 0), y - h);
    ctx.quadraticCurveTo(x + w * 0.25, y - h * 0.35, x + w, y);
    ctx.closePath();
    ctx.fill();
  }
  function star(ctx, x, y, R, rot) {
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = rot - Math.PI / 2 + (k * Math.PI) / 5;
      const r = k % 2 === 0 ? R : R * 0.45;
      const X = x + Math.cos(a) * r,
        Y = y + Math.sin(a) * r;
      if (k === 0) ctx.moveTo(X, Y);
      else ctx.lineTo(X, Y);
    }
    ctx.closePath();
  }
  function bar(ctx, x, y, w, h, rot) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot || 0);
    const g = ctx.createLinearGradient(0, -h, 0, h);
    g.addColorStop(0, '#f2f4f5');
    g.addColorStop(0.5, '#9aa0a6');
    g.addColorStop(1, '#5b6066');
    ctx.fillStyle = g;
    ctx.fillRect(-w, -h, 2 * w, 2 * h);
    ctx.restore();
  }
  function drawIcon(ctx, id, x, y, R) {
    const k = R / 20;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(k, k);
    ctx.fillStyle = '#111';
    ctx.strokeStyle = '#111';
    ctx.lineCap = 'round';
    switch (id) {
      case 'great':
        spike(ctx, -8, 9, 5, 15);
        spike(ctx, 0, 9, 6, 20);
        spike(ctx, 8, 9, 5, 15);
        ctx.fillStyle = '#f2b51c';
        star(ctx, 9, -10, 6, 0);
        ctx.fill();
        break;
      case 'good':
        spike(ctx, -5, 9, 6, 15);
        spike(ctx, 6, 9, 6, 13);
        break;
      case 'poor':
        for (let i = -1; i <= 1; i++) spike(ctx, i * 8, 8, 4, 4);
        ctx.fillRect(-14, 8, 28, 2);
        break;
      case 'messy':
        spike(ctx, -10, 9, 4, 8, -3);
        spike(ctx, -3, 9, 4, 17, 3);
        spike(ctx, 4, 9, 4, 6, 2);
        spike(ctx, 10, 9, 4, 13, -4);
        break;
      case 'stuck':
        bar(ctx, 0, -8, 13, 4);
        for (let i = -2; i <= 2; i++) spike(ctx, i * 5, -4, 2.6, -(6 + (i & 1 ? 3 : 7)));
        ctx.fillRect(-14, 12, 28, 2);
        break;
      case 'wall':
        ctx.fillStyle = 'rgba(150,190,200,0.6)';
        ctx.fillRect(9, -15, 4, 28);
        ctx.fillStyle = '#111';
        ctx.beginPath();
        ctx.moveTo(-14, 13);
        ctx.lineTo(9, 13);
        ctx.lineTo(9, -10);
        ctx.quadraticCurveTo(2, 5, -14, 9);
        ctx.closePath();
        ctx.fill();
        break;
      case 'fixed':
        ctx.fillRect(-14, 9, 28, 3);
        ctx.fillStyle = '#f2b51c';
        star(ctx, 0, -3, 9, 0.2);
        ctx.fill();
        ctx.fillStyle = '#fff';
        star(ctx, -10, -11, 3.5, 0);
        ctx.fill();
        break;
      case 'tear':
        ctx.beginPath();
        ctx.ellipse(-6, 6, 8, 6, 0, 0, Math.PI * 2);
        ctx.fill();
        spike(ctx, -6, 2, 4, 10);
        ctx.beginPath();
        ctx.ellipse(9, 9, 4.5, 3.5, 0, 0, Math.PI * 2);
        ctx.fill();
        spike(ctx, 9, 7, 2.5, 6);
        break;
      case 'bridge':
        bar(ctx, -9, -12, 6, 3);
        bar(ctx, 9, -12, 6, 3);
        for (let i = -2; i <= 2; i++) spike(ctx, i * 5.5, 11, 3, 10 + (2 - Math.abs(i)) * 1.5);
        break;
      case 'snap':
        bar(ctx, 0, -10, 12, 3.5);
        bar(ctx, 0, -2, 3.5, 7);
        spike(ctx, -6, 13, 4, 7);
        spike(ctx, 0, 13, 4, 11);
        spike(ctx, 6, 13, 4, 7);
        break;
      case 'swirl':
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let t = 0; t < 13; t += 0.3) {
          const r = t * 1.15,
            a = t * 1.05;
          const X = Math.cos(a) * r,
            Y = Math.sin(a) * r;
          if (t === 0) ctx.moveTo(X, Y);
          else ctx.lineTo(X, Y);
        }
        ctx.stroke();
        break;
      case 'dance':
        spike(ctx, -7, 12, 5, 14);
        spike(ctx, 5, 12, 5, 9);
        ctx.fillStyle = '#c0392b';
        ctx.beginPath();
        ctx.ellipse(8, -6, 3.5, 2.6, -0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(10.5, -17, 1.8, 11);
        break;
      case 'jump':
        spike(ctx, 0, 13, 6, 12);
        ctx.beginPath();
        ctx.arc(-6, -8, 2.6, 0, Math.PI * 2);
        ctx.arc(3, -13, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(8, -5, 1.8, 0, Math.PI * 2);
        ctx.fill();
        break;
      case 'hedgehog':
        for (let i = 0; i < 9; i++) {
          const a = Math.PI + (i / 8) * Math.PI;
          ctx.save();
          ctx.translate(Math.cos(a) * 7, 6 + Math.sin(a) * 7);
          ctx.rotate(a + Math.PI / 2);
          spike(ctx, 0, 0, 2.6, 7);
          ctx.restore();
        }
        ctx.beginPath();
        ctx.arc(0, 6, 8, Math.PI, 0);
        ctx.fill();
        ctx.fillRect(-15, 6, 30, 3);
        break;
      case 'ballmag':
        bar(ctx, 0, -11, 13, 4);
        ctx.beginPath();
        ctx.arc(0, 1, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.beginPath();
        ctx.arc(-2.5, -1.5, 1.8, 0, Math.PI * 2);
        ctx.fill();
        break;
      case 'slosh':
        ctx.lineWidth = 3;
        for (let r = 0; r < 2; r++) {
          ctx.beginPath();
          for (let i = 0; i <= 28; i++) {
            const X = -14 + i,
              Y = -2 + r * 9 + Math.sin(i * 0.45 + r) * 3.5;
            if (i === 0) ctx.moveTo(X, Y);
            else ctx.lineTo(X, Y);
          }
          ctx.stroke();
        }
        break;
    }
    ctx.restore();
  }

  // ---------- 机の上の道具とスタンプ帳（ui キャンバス） ----------
  function drawUI(ctx, st) {
    const W = UI.W,
      H = UI.H;
    ctx.clearRect(0, 0, W, H);
    // スタンプ帳
    const S = UI.stamps;
    const R = S.cell * 0.42;
    for (let i = 0; i < OUT.length; i++) {
      const p = slotPos(i);
      const o = OUT[i];
      const n = book.found[o.id] || 0;
      const flying = st.flying && st.flying[o.id];
      if (n > 0 && !flying) {
        const bg = o.kind === 'good' ? '#fff3d6' : o.kind === 'fail' ? '#e3eef7' : o.kind === 'meh' ? '#ece8e2' : '#f4e3f0';
        ctx.fillStyle = 'rgba(60,45,30,0.18)';
        ctx.beginPath();
        ctx.arc(p.x + 1.5, p.y + 2, R, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(p.x, p.y, R, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = book.done ? '#e0a614' : 'rgba(255,255,255,0.9)';
        ctx.stroke();
        drawIcon(ctx, o.id, p.x, p.y, R * 0.82);
      } else {
        ctx.setLineDash([3, 4]);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = 'rgba(80,70,60,0.28)';
        ctx.beginPath();
        ctx.arc(p.x, p.y, R * 0.8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    // 鉄の玉のおさら（左上）
    const T = UI.tray;
    ctx.save();
    ctx.translate(T.x, T.y);
    ctx.fillStyle = 'rgba(50,35,20,0.22)';
    ctx.beginPath();
    ctx.ellipse(T.r * 0.06, T.r * 0.12, T.r * 1.1, T.r * 0.56, 0, 0, Math.PI * 2);
    ctx.fill();
    let g = ctx.createLinearGradient(-T.r, 0, T.r, 0);
    g.addColorStop(0, '#8a5b31');
    g.addColorStop(0.35, '#c99a63');
    g.addColorStop(1, '#7a4f29');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, 0, T.r * 1.05, T.r * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#6e4624';
    ctx.beginPath();
    ctx.ellipse(0, -T.r * 0.04, T.r * 0.86, T.r * 0.36, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    for (let k = 0; k < 3; k++) {
      if (k >= st.trayBalls) continue;
      const b = trayBallPos(k);
      F74.Scene.drawBall(ctx, b.x, b.y, b.r, st.trayCoat > k ? 1 : 0, 0);
    }
    // 予備の磁石（左下、フェルトの上に寝かせてある）
    const P = UI.spare;
    ctx.fillStyle = 'rgba(40,60,50,0.55)';
    roundRect(ctx, P.x - P.w * 0.62, P.y - P.h * 1.05, P.w * 1.24, P.h * 2.1, P.h * 0.4);
    ctx.fill();
    if (st.spareHome) {
      drawLyingMagnet(ctx, P.x, P.y, P.w, P.h);
    }
  }
  function drawLyingMagnet(ctx, x, y, w, h) {
    // 上面
    let g = ctx.createLinearGradient(0, y - h * 0.5, 0, y + h * 0.1);
    g.addColorStop(0, '#f3f5f6');
    g.addColorStop(1, '#b9bec3');
    ctx.fillStyle = 'rgba(30,25,20,0.3)';
    ctx.fillRect(x - w * 0.5 + 3, y - h * 0.3 + 5, w, h * 0.9);
    ctx.fillStyle = g;
    ctx.fillRect(x - w * 0.5, y - h * 0.5, w, h * 0.6);
    g = ctx.createLinearGradient(0, y + h * 0.1, 0, y + h * 0.5);
    g.addColorStop(0, '#9da3a9');
    g.addColorStop(1, '#4d5257');
    ctx.fillStyle = g;
    ctx.fillRect(x - w * 0.5, y + h * 0.1, w, h * 0.4);
    // 持ち手の棒（寝かせてある）
    const sw = h * 0.22;
    const gw = ctx.createLinearGradient(0, y - sw, 0, y + sw);
    gw.addColorStop(0, '#d2a571');
    gw.addColorStop(1, '#6a4423');
    ctx.fillStyle = gw;
    ctx.fillRect(x - w * 0.12, y - h * 0.32 - sw, w * 0.75, sw * 2);
    ctx.fillStyle = '#d0473a';
    ctx.fillRect(x + w * 0.4, y - h * 0.32 - sw, w * 0.06, sw * 2);
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // ---------- 動く演出（fg キャンバスに描く） ----------
  const FX = {
    drops: [], // 世界座標のしずく
    stars: [], // 評価の星
    glints: [], // きらきら
    flyers: [], // スタンプ帳へ飛んでいく絵
    notes: [], // 音符
    columns: [], // 液が磁石へ飛びつく柱
    rings: [], // 「ここをたたいた」波紋（画面座標）
  };
  FX.drop = function (x, y, z, vx, vy, vz, r, onLand, opt) {
    if (FX.drops.length > 60 && !(opt && opt.ball)) return;
    FX.drops.push({ x: x, y: y, z: z, vx: vx, vy: vy, vz: vz, r: r, onLand: onLand, t: 0, ball: !!(opt && opt.ball), coat: opt && opt.coat ? 1 : 0 });
  };
  FX.rate = function (sx, sy, n) {
    for (let k = 0; k < n; k++) FX.stars.push({ x: sx + (k - (n - 1) / 2) * 34, y: sy, t: -k * 0.12, n: n });
  };
  FX.glint = function (sx, sy, size, delay) {
    FX.glints.push({ x: sx, y: sy, s: size, t: -(delay || 0) });
  };
  FX.note = function (sx, sy, hue) {
    FX.notes.push({ x: sx, y: sy, t: 0, hue: hue || 0, dx: (Math.random() - 0.5) * 30 });
  };
  FX.ring = function (sx, sy, col) {
    FX.rings.push({ x: sx, y: sy, t: 0, col: col || '255,255,255' });
  };
  FX.column = function (m) {
    FX.columns.push({ m: m, t: 0 });
  };
  FX.fly = function (id, sx, sy, st) {
    const i = OUT.findIndex((o) => o.id === id);
    if (i < 0) return;
    const p = slotPos(i);
    st.flying = st.flying || {};
    st.flying[id] = true;
    FX.flyers.push({ id: id, x0: sx, y0: sy, x1: p.x, y1: p.y, t: 0, st: st });
  };
  FX.busy = function () {
    return FX.drops.length + FX.stars.length + FX.glints.length + FX.flyers.length + FX.notes.length + FX.columns.length + FX.rings.length > 0;
  };

  FX.update = function (dt, sim, onLanded) {
    const D = FX.drops;
    for (let i = D.length - 1; i >= 0; i--) {
      const d = D[i];
      d.t += dt;
      d.vz -= 2.6 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      const r = Math.hypot(d.x, d.y);
      const ground = r < 0.98 ? sim.heightAt(d.x, d.y) : -0.1;
      if (d.vz < 0 && d.z <= ground) {
        if (r < 0.98 && onLanded && !d.ball) onLanded(d);
        if (d.onLand) d.onLand(d);
        D.splice(i, 1);
      } else if (d.t > 4) {
        if (d.onLand) d.onLand(d);
        D.splice(i, 1);
      }
    }
    for (const L of [FX.stars, FX.glints, FX.notes, FX.columns, FX.rings]) {
      for (let i = L.length - 1; i >= 0; i--) {
        L[i].t += dt;
        if (L[i].t > (L === FX.stars ? 2.2 : L === FX.notes ? 1.4 : L === FX.columns ? 0.35 : L === FX.rings ? 0.6 : 0.9)) L.splice(i, 1);
      }
    }
    for (let i = FX.flyers.length - 1; i >= 0; i--) {
      const f = FX.flyers[i];
      f.t += dt;
      if (f.t > 1.1) {
        if (f.st.flying) delete f.st.flying[f.id];
        f.st.uiDirty = true;
        FX.flyers.splice(i, 1);
        FX.glint(f.x1, f.y1, 18, 0);
      }
    }
  };

  // 描いた範囲を返す（次のフレームで消すため）
  FX.draw = function (ctx, view, t) {
    let x0 = 1e9,
      y0 = 1e9,
      x1 = -1e9,
      y1 = -1e9;
    const ext = (x, y, r) => {
      if (x - r < x0) x0 = x - r;
      if (y - r < y0) y0 = y - r;
      if (x + r > x1) x1 = x + r;
      if (y + r > y1) y1 = y + r;
    };
    // 飛びつく柱
    for (const c of FX.columns) {
      const m = c.m;
      const k = c.t / 0.35;
      const s = view.s(m.y);
      const X = view.px(m.x, m.y, 0),
        Yb = view.py(m.x, m.y, 0.02),
        Yt = view.py(m.x, m.y, m.zb);
      const w0 = (0.09 * (1 - k) + 0.03) * s,
        w1 = (0.05 + 0.05 * k) * s;
      const Ym = Yb + (Yt - Yb) * Math.min(1, k * 2.2);
      ctx.beginPath();
      ctx.moveTo(X - w0, Yb);
      ctx.quadraticCurveTo(X - w1 * 0.4, (Yb + Ym) / 2, X - w1, Ym);
      ctx.lineTo(X + w1, Ym);
      ctx.quadraticCurveTo(X + w1 * 0.4, (Yb + Ym) / 2, X + w0, Yb);
      ctx.closePath();
      ctx.fillStyle = F74.Scene.blackGloss(ctx, X - w0, X + w0, 1 - k * 0.6);
      ctx.fill();
      ext(X, (Yb + Yt) / 2, Math.abs(Yb - Yt) / 2 + w0 + 4);
    }
    // しずく
    for (const d of FX.drops) {
      const s = view.s(d.y);
      const X = view.px(d.x, d.y, d.z),
        Y = view.py(d.x, d.y, d.z);
      const r = Math.max(1.5, d.r * s);
      if (d.ball) {
        F74.Scene.drawBall(ctx, X, Y, r, d.coat, 0);
        ext(X, Y, r + 3);
        continue;
      }
      const sp = Math.min(2.2, 1 + Math.abs(d.vz) * 0.5);
      ctx.save();
      ctx.translate(X, Y);
      ctx.scale(1 / Math.sqrt(sp), sp);
      const g = ctx.createRadialGradient(-r * 0.35, -r * 0.35, r * 0.05, 0, 0, r);
      g.addColorStop(0, '#8c9096');
      g.addColorStop(0.25, '#1d1d20');
      g.addColorStop(1, '#050506');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ext(X, Y, r * sp + 3);
    }
    // 波紋（たたいた所）
    for (const R of FX.rings) {
      const k = R.t / 0.6;
      const rr = 8 + k * 40;
      ctx.lineWidth = 3 * (1 - k);
      ctx.strokeStyle = 'rgba(' + R.col + ',' + (0.75 * (1 - k)).toFixed(3) + ')';
      ctx.beginPath();
      ctx.ellipse(R.x, R.y, rr, rr * 0.6, 0, 0, Math.PI * 2);
      ctx.stroke();
      ext(R.x, R.y, rr + 4);
    }
    // 音符
    for (const n of FX.notes) {
      const k = n.t / 1.4;
      const X = n.x + n.dx * k + Math.sin(n.t * 6) * 5,
        Y = n.y - k * 70;
      ctx.globalAlpha = 1 - k;
      ctx.fillStyle = 'hsl(' + n.hue + ',70%,55%)';
      ctx.beginPath();
      ctx.ellipse(X, Y, 7, 5, -0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(X + 4.5, Y - 22, 2.6, 22);
      ctx.fillRect(X + 4.5, Y - 22, 9, 3);
      ctx.globalAlpha = 1;
      ext(X + 4, Y - 10, 18);
    }
    // 評価の星
    for (const s of FX.stars) {
      if (s.t < 0) continue;
      const k = s.t / 2.2;
      const pop = s.t < 0.25 ? s.t / 0.25 : 1;
      const R = 15 * (0.4 + 0.6 * pop) * (1 + 0.15 * Math.sin(s.t * 9) * (1 - k));
      const X = s.x,
        Y = s.y - 40 * Math.min(1, s.t * 1.5) - k * 25;
      ctx.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
      star(ctx, X, Y, R, Math.sin(s.t * 3) * 0.2);
      const g = ctx.createRadialGradient(X - R * 0.3, Y - R * 0.3, 1, X, Y, R);
      g.addColorStop(0, '#fff6c8');
      g.addColorStop(0.5, '#f7c63a');
      g.addColorStop(1, '#d99a0f');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.stroke();
      ctx.globalAlpha = 1;
      ext(X, Y, R + 4);
    }
    // きらきら
    for (const g of FX.glints) {
      if (g.t < 0) continue;
      const k = g.t / 0.9;
      const a = Math.sin(Math.PI * k);
      const R = g.s * (0.4 + 0.6 * a);
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.rotate(k * 0.8);
      ctx.fillStyle = 'rgba(255,255,255,' + (0.95 * a).toFixed(3) + ')';
      ctx.beginPath();
      ctx.moveTo(0, -R);
      ctx.quadraticCurveTo(0, 0, R, 0);
      ctx.quadraticCurveTo(0, 0, 0, R);
      ctx.quadraticCurveTo(0, 0, -R, 0);
      ctx.quadraticCurveTo(0, 0, 0, -R);
      ctx.fill();
      ctx.restore();
      ext(g.x, g.y, R + 3);
    }
    // スタンプ帳へ飛んでいく絵
    const cell = UI.stamps.cell;
    for (const f of FX.flyers) {
      const k = Math.min(1, f.t / 1.1);
      const e = k < 0.25 ? 0 : (k - 0.25) / 0.75;
      const ee = e * e * (3 - 2 * e);
      const X = f.x0 + (f.x1 - f.x0) * ee,
        Y = f.y0 + (f.y1 - f.y0) * ee - Math.sin(Math.PI * ee) * 60;
      const R = cell * 0.42 * (k < 0.25 ? 0.5 + 2.6 * k : 1.15 - 0.15 * ee) * 1.3;
      ctx.fillStyle = 'rgba(255,250,235,0.97)';
      ctx.beginPath();
      ctx.arc(X, Y, R, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#f2b51c';
      ctx.stroke();
      drawIcon(ctx, f.id, X, Y, R * 0.82);
      ext(X, Y, R + 4);
    }
    return x1 > x0 ? [x0, y0, x1, y1] : null;
  };

  // ---------- 記録 ----------
  const Book = {
    OUT: OUT,
    book: book,
    has: (id) => (book.found[id] || 0) > 0,
    count: () => OUT.filter((o) => (book.found[o.id] || 0) > 0).length,
    // 新しく見つけたら true
    hit: function (id) {
      const n = book.found[id] || 0;
      book.found[id] = n + 1;
      let fresh = n === 0;
      let complete = false;
      if (fresh && !book.done && Book.count() === OUT.length) {
        book.done = true;
        complete = true;
      }
      save();
      return { fresh: fresh, complete: complete };
    },
    reset: function () {
      book.found = {};
      book.done = false;
      save();
    },
  };

  F74.FX = FX;
  F74.Book = Book;
  F74.UI = {
    layout: layout,
    draw: drawUI,
    L: UI,
    hitTray: hitTray,
    hitSpare: hitSpare,
    hitStamps: hitStamps,
    trayBallPos: trayBallPos,
    slotPos: slotPos,
    drawIcon: drawIcon,
    drawLyingMagnet: drawLyingMagnet,
    star: star,
  };
})();
