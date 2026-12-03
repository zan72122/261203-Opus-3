'use strict';
// 大型洗車機 — 背景と洗車トンネルの建物
(function () {
  const W = G.world = {};
  const CFG = G.CFG, ST = G.ST;
  const GY = CFG.GROUND, E = CFG.E, X = CFG.X;
  G.cam = { x: 300, y: 390, zoom: 0.82 };

  G.setCam = function (ctx, p) {
    const k = G.rs * G.scale * G.cam.zoom;
    ctx.setTransform(k, 0, 0, k, G.rs * G.W / 2 - G.cam.x * (p === undefined ? 1 : p) * k, G.rs * G.H / 2 - G.cam.y * k);
  };
  // 見えている範囲 (ワールド座標)
  W.view = function (p) {
    const k = G.scale * G.cam.zoom, hw = G.W / 2 / k, hh = G.H / 2 / k;
    const cx = G.cam.x * (p === undefined ? 1 : p);
    return { x0: cx - hw, x1: cx + hw, y0: G.cam.y - hh, y1: G.cam.y + hh };
  };

  // ---- スプライト ----
  W.init = function () {
    G.spr.shadow = G.makeGlow(64, [[0, 'rgba(0,0,0,0.85)'], [0.5, 'rgba(0,0,0,0.45)'], [1, 'rgba(0,0,0,0)']]);
    G.spr.sun = G.makeGlow(128, [[0, 'rgba(255,255,250,1)'], [0.12, 'rgba(255,253,235,1)'], [0.2, 'rgba(255,244,200,0.55)'], [0.5, 'rgba(255,240,200,0.15)'], [1, 'rgba(255,240,200,0)']]);
    G.spr.glow = G.makeGlow(32, [[0, 'rgba(255,255,255,1)'], [0.3, 'rgba(255,255,255,0.5)'], [1, 'rgba(255,255,255,0)']]);
    // 雲
    W.clouds = [];
    for (let v = 0; v < 3; v++) {
      const c = G.mkCanvas(300, 150), x = c.getContext('2d'), r = G.rng(11 + v * 7);
      for (let i = 0; i < 14; i++) {
        const cx = 55 + r() * 190, cy = 92 + (r() - 0.5) * 24 - Math.sin((cx - 55) / 190 * Math.PI) * 18, rr = 18 + r() * 24;
        const g = x.createRadialGradient(cx - rr * 0.3, cy - rr * 0.4, 2, cx, cy, rr);
        g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.7, 'rgba(246,250,255,0.95)'); g.addColorStop(1, 'rgba(225,236,248,0)');
        x.fillStyle = g; x.beginPath(); x.arc(cx, cy, rr, 0, Math.PI * 2); x.fill();
      }
      W.clouds.push(c);
    }
    // 木
    W.trees = [];
    for (let v = 0; v < 3; v++) {
      const c = G.mkCanvas(200, 240), x = c.getContext('2d'), r = G.rng(31 + v * 13);
      x.fillStyle = '#5b4630'; x.fillRect(94, 150, 12, 90);
      const base = [[64, 120, 52], [104, 92, 60], [140, 124, 50], [100, 136, 54]];
      for (const b of base) {
        const g = x.createRadialGradient(b[0] - 14, b[1] - 18, 4, b[0], b[1], b[2]);
        const h = 100 + v * 12;
        g.addColorStop(0, G.hsl(h, 45, 52)); g.addColorStop(0.7, G.hsl(h, 50, 36)); g.addColorStop(1, G.hsl(h, 55, 27));
        x.fillStyle = g; x.beginPath(); x.arc(b[0], b[1], b[2], 0, Math.PI * 2); x.fill();
      }
      for (let i = 0; i < 40; i++) {
        x.fillStyle = `rgba(255,255,220,${0.05 + r() * 0.08})`;
        x.beginPath(); x.arc(40 + r() * 120, 50 + r() * 100, 3 + r() * 8, 0, Math.PI * 2); x.fill();
      }
      W.trees.push(c);
    }
    // 壁タイル
    const t = G.mkCanvas(48, 48), tx = t.getContext('2d');
    tx.fillStyle = '#d5dee8'; tx.fillRect(0, 0, 48, 48);
    tx.fillStyle = '#bfcad6'; tx.fillRect(0, 46, 48, 2); tx.fillRect(46, 0, 2, 48);
    tx.fillStyle = 'rgba(255,255,255,0.5)'; tx.fillRect(0, 0, 48, 1); tx.fillRect(0, 0, 1, 48);
    W.tileCanvas = t;
  };

  // ---- 空と遠景 ----
  let skyGrad = null, groundGrad = null, fasciaGrad = null;
  W.drawSky = function (ctx, t) {
    G.setCam(ctx, 0);
    const v = W.view(0);
    if (!skyGrad) {
      skyGrad = ctx.createLinearGradient(0, -500, 0, 480);
      skyGrad.addColorStop(0, '#2f7fd6'); skyGrad.addColorStop(0.45, '#5aa5ea'); skyGrad.addColorStop(0.85, '#a9d6f6'); skyGrad.addColorStop(1, '#d9eefb');
    }
    ctx.fillStyle = skyGrad;
    // 建物が画面の横幅いっぱいを覆っているときは、屋根より上の空だけ描く (重ね塗りを減らす)
    const v1 = W.view(1), covered = v1.x0 > E - 90 && v1.x1 < X + 90;
    ctx.fillRect(v.x0 - 5, v.y0 - 5, v.x1 - v.x0 + 10, (covered ? 60 : 480) - v.y0 + 10);

    // 太陽
    G.setCam(ctx, 0.05);
    ctx.drawImage(G.spr.sun, 470 - 150, 10 - 150, 300, 300);
    // 雲 (建物で隠れるときは屋根より上だけ)
    G.setCam(ctx, 0.1);
    const cv = W.view(0.1);
    ctx.save();
    if (covered) { ctx.beginPath(); ctx.rect(cv.x0 - 10, cv.y0 - 10, cv.x1 - cv.x0 + 20, 70 - cv.y0); ctx.clip(); }
    for (let i = 0; i < 9; i++) {
      const span = 2200;
      let cx = ((i * 431 + t * (4 + (i % 3) * 2)) % span) - 600;
      cx += Math.floor((cv.x0 + 600 - cx) / span + 1) * span - span; // 画面内へ折り返し
      if (cx > cv.x1 + 50 || cx + 300 < cv.x0 - 50) continue;
      const cy = 40 + (i * 97 % 160) - 60;
      const s = 0.7 + (i * 37 % 10) / 15;
      ctx.globalAlpha = 0.92;
      ctx.drawImage(W.clouds[i % 3], cx, cy - 30 * s, 300 * s, 150 * s);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    if (covered) return; // 山・街・木は建物に隠れている
    // 遠くの山
    G.setCam(ctx, 0.22);
    let hv = W.view(0.22);
    ctx.fillStyle = '#9cbfd8';
    ridge(ctx, hv, 430, 46, 0.0031, 0.0087, 1.3);
    // 遠くの街
    G.setCam(ctx, 0.32);
    hv = W.view(0.32);
    const bw = 90;
    for (let i = Math.floor(hv.x0 / bw) - 1; i <= Math.floor(hv.x1 / bw) + 1; i++) {
      const h = 40 + ((i * 7919) % 97 + 97) % 97, w = 50 + ((i * 131) % 30 + 30) % 30;
      const bx = i * bw;
      ctx.fillStyle = (i & 1) ? '#b7cad9' : '#a9bfd1';
      ctx.fillRect(bx, 470 - h, w, h + 10);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      for (let wy = 470 - h + 8; wy < 462; wy += 12) ctx.fillRect(bx + 6, wy, w - 12, 3);
    }
    // 手前の丘
    G.setCam(ctx, 0.45);
    hv = W.view(0.45);
    ctx.fillStyle = '#86b48a';
    ridge(ctx, hv, 468, 26, 0.0052, 0.013, 0.4);
    // 木
    G.setCam(ctx, 0.7);
    hv = W.view(0.7);
    const tw = 150;
    for (let i = Math.floor(hv.x0 / tw) - 2; i <= Math.floor(hv.x1 / tw) + 1; i++) {
      const hsh = ((i * 2654435761) >>> 0) % 1000 / 1000;
      if (hsh < 0.25) continue;
      const s = 0.8 + hsh * 0.45;
      ctx.drawImage(W.trees[i % 3 < 0 ? 0 : i % 3], i * tw + hsh * 60, 486 - 240 * s, 200 * s, 240 * s);
    }
  };
  function ridge(ctx, v, base, amp, f1, f2, ph) {
    ctx.beginPath();
    ctx.moveTo(v.x0 - 20, 490);
    for (let x = v.x0 - 20; x <= v.x1 + 40; x += 30) {
      ctx.lineTo(x, base - amp * (0.6 + 0.4 * Math.sin(x * f1 + ph)) - amp * 0.5 * Math.sin(x * f2 + ph * 2));
    }
    ctx.lineTo(v.x1 + 40, 490); ctx.closePath(); ctx.fill();
  }

  // ---- 地面 ----
  W.drawGround = function (ctx, t, st) {
    G.setCam(ctx, 1);
    const v = W.view(1);
    // 敷地の奥の塀と植えこみ
    ctx.fillStyle = '#c9c4ba'; ctx.fillRect(v.x0 - 5, 470, v.x1 - v.x0 + 10, 14);
    ctx.fillStyle = '#a8a39a'; ctx.fillRect(v.x0 - 5, 482, v.x1 - v.x0 + 10, 4);
    ctx.fillStyle = '#4f8a4a';
    ctx.beginPath(); ctx.moveTo(v.x0 - 5, 472);
    for (let x = Math.floor(v.x0 / 26) * 26 - 26; x < v.x1 + 30; x += 26) ctx.quadraticCurveTo(x + 13, 452 + ((x * 13) % 7), x + 26, 472);
    ctx.lineTo(v.x1 + 30, 474); ctx.lineTo(v.x0 - 5, 474); ctx.fill();
    // アスファルト
    if (!groundGrad) {
      groundGrad = ctx.createLinearGradient(0, 486, 0, 900);
      groundGrad.addColorStop(0, '#9a9da2'); groundGrad.addColorStop(0.25, '#85888e'); groundGrad.addColorStop(1, '#5d6066');
    }
    ctx.fillStyle = groundGrad;
    ctx.fillRect(v.x0 - 5, 486, v.x1 - v.x0 + 10, Math.max(10, v.y1 - 486 + 5));
    // 粒
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    for (let i = Math.floor(v.x0 / 37); i < v.x1 / 37; i++) {
      const h = ((i * 2246822519) >>> 0);
      ctx.fillRect(i * 37 + (h % 30), 500 + (h >>> 8) % 180, 3, 1.5);
    }
    // 白線
    ctx.fillStyle = 'rgba(245,245,240,0.85)';
    for (let x = Math.floor(v.x0 / 120) * 120; x < v.x1; x += 120) {
      if (x > E - 100 && x < X + 60) continue;
      ctx.fillRect(x, 628, 70, 5);
    }
    // 入口へ向かう矢印 (床のペイント)
    for (const ax of [E - 470, E - 250]) arrow(ctx, ax, 600, 1);
    // 泥の水たまりとタイヤのあと (はじまり)
    if (v.x0 < 300) {
      ctx.fillStyle = 'rgba(96,66,36,0.85)';
      ctx.beginPath(); ctx.ellipse(-330, 566, 130, 13, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(70,46,24,0.9)';
      ctx.beginPath(); ctx.ellipse(-330, 567, 104, 9, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(190,220,250,0.35)';
      ctx.beginPath(); ctx.ellipse(-350, 564, 60, 3, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(92,62,34,0.45)';
      for (let x = -200; x < (st.trackEnd || 0); x += 22) {
        ctx.fillRect(x, 557, 14, 4); ctx.fillRect(x + 6, 571, 12, 3);
      }
    }
    // 手前の縁石と芝
    ctx.fillStyle = '#c3c0b8'; ctx.fillRect(v.x0 - 5, 690, v.x1 - v.x0 + 10, 12);
    ctx.fillStyle = '#e3e0d8'; ctx.fillRect(v.x0 - 5, 690, v.x1 - v.x0 + 10, 3);
    if (v.y1 > 702) {
      // 歩道
      ctx.fillStyle = '#cfccc4'; ctx.fillRect(v.x0 - 5, 702, v.x1 - v.x0 + 10, 60);
      ctx.strokeStyle = 'rgba(90,85,75,0.18)'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let x = Math.floor(v.x0 / 64) * 64; x < v.x1 + 64; x += 64) { ctx.moveTo(x, 702); ctx.lineTo(x - 12, 762); }
      ctx.moveTo(v.x0 - 5, 731); ctx.lineTo(v.x1 + 5, 731);
      ctx.stroke();
      ctx.fillStyle = 'rgba(0,0,0,0.08)'; ctx.fillRect(v.x0 - 5, 702, v.x1 - v.x0 + 10, 4);
    }
    if (v.y1 > 762) {
      ctx.fillStyle = '#5f9b4f'; ctx.fillRect(v.x0 - 5, 762, v.x1 - v.x0 + 10, v.y1 - 762 + 5);
      ctx.fillStyle = '#76b25f';
      for (let x = Math.floor(v.x0 / 18) * 18; x < v.x1; x += 18) {
        const h = ((x * 2654435761) >>> 0) % 100;
        ctx.fillRect(x, 762, 3, 6 + h % 8);
        if (h < 9) { // 小さな花
          ctx.fillStyle = h < 3 ? '#ffd84a' : h < 6 ? '#ffffff' : '#ff9ec4';
          ctx.beginPath(); ctx.arc(x + 8, 778 + h, 4.5, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#76b25f';
        }
      }
    }
    // 出口の先の濡れた床
    ctx.fillStyle = 'rgba(40,55,70,0.12)';
    ctx.beginPath(); ctx.ellipse(X + 380, 590, 560, 70, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(170,205,240,0.16)';
    ctx.beginPath(); ctx.ellipse(X + 380, 596, 470, 44, 0, 0, Math.PI * 2); ctx.fill();
  };
  function arrow(ctx, x, y, a) {
    ctx.fillStyle = `rgba(250,250,245,${0.75 * a})`;
    ctx.beginPath();
    ctx.moveTo(x, y - 6); ctx.lineTo(x + 60, y - 6); ctx.lineTo(x + 60, y - 13); ctx.lineTo(x + 95, y);
    ctx.lineTo(x + 60, y + 13); ctx.lineTo(x + 60, y + 6); ctx.lineTo(x, y + 6); ctx.closePath(); ctx.fill();
  }
  W.arrow = arrow;

  // ---- トンネル (奥側: 車より後ろ) ----
  W.drawTunnelBack = function (ctx, t, st) {
    G.setCam(ctx, 1);
    const v = W.view(1);
    if (v.x1 < E - 200 || v.x0 > X + 200) return;
    // 奥の壁・床・天井 (一度だけ低めの解像度で描いてキャッシュ)
    if (!W.wallCv) W.wallCv = renderWall();
    ctx.drawImage(W.wallCv, E - 70, 150, X - E + 140, 455);
    ctx.save();
    // コンベア溝
    ctx.fillStyle = '#23282e'; ctx.fillRect(E - 220, 548, X - E + 220, 14);
    ctx.fillStyle = '#9aa4ae';
    const ro = (st.conveyor || 0) % 30;
    ctx.beginPath();
    for (let x = Math.max(E - 220 + ro, Math.floor((v.x0 - E) / 30) * 30 + E + ro); x < Math.min(X, v.x1 + 10); x += 30) { ctx.moveTo(x + 4.5, 555); ctx.arc(x, 555, 4.5, 0, Math.PI * 2); }
    ctx.fill();
    ctx.restore();

    // ステーションの奥側の柱と梁
    for (const k of ['pre', 'foam', 'rinse', 'dry']) {
      const sx = ST[k];
      ctx.fillStyle = '#41566d'; ctx.fillRect(sx - 9, 190, 18, 318);
      ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(sx - 7, 190, 3, 318);
      ctx.fillStyle = '#2c3c4d'; ctx.fillRect(sx - 14, 500, 28, 8);
    }
    // トップブラシのレール
    ctx.fillStyle = '#5d6f82';
    ctx.fillRect(ST.top - 128, 178, 14, 330); ctx.fillRect(ST.top + 114, 178, 14, 330);
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.fillRect(ST.top - 126, 178, 3, 330); ctx.fillRect(ST.top + 116, 178, 3, 330);
    // 信号 (入口の手前、奥側)
    drawSignal(ctx, E - 150, st.signal, t);
  };

  function renderWall() {
    const d = 1.6, w = X - E + 140, h = 455, c = G.mkCanvas(w * d, h * d), x = c.getContext('2d');
    x.setTransform(d, 0, 0, d, 70 * d, -150 * d); // ワールド座標 (E を 0 に)
    const x0 = 0, L = X - E;
    x.fillStyle = x.createPattern(W.tileCanvas, 'repeat');
    x.fillRect(x0, 160, L, 350);
    let g = x.createLinearGradient(0, 160, 0, 510);
    g.addColorStop(0, 'rgba(20,40,70,0.55)'); g.addColorStop(0.3, 'rgba(20,40,70,0.18)');
    g.addColorStop(0.75, 'rgba(20,40,70,0.08)'); g.addColorStop(1, 'rgba(20,40,70,0.3)');
    x.fillStyle = g; x.fillRect(x0, 160, L, 350);
    x.fillStyle = '#2f6fb3'; x.fillRect(x0, 438, L, 70);
    x.fillStyle = 'rgba(255,255,255,0.25)'; x.fillRect(x0, 438, L, 3);
    const rb = ['#ff5a5a', '#ffa23a', '#ffe04a', '#4fd06b', '#3fa8ff', '#9a6bff'];
    for (let i = 0; i < rb.length; i++) { x.fillStyle = rb[i]; x.fillRect(x0, 300 + i * 6, L, 6); }
    // 床
    g = x.createLinearGradient(0, 505, 0, 610);
    g.addColorStop(0, '#4c5763'); g.addColorStop(0.5, '#5f6a75'); g.addColorStop(1, '#717c86');
    x.fillStyle = g; x.fillRect(-70, 505, L + 140, 100);
    x.fillStyle = 'rgba(190,215,240,0.10)';
    for (let xx = 40; xx < L; xx += 160) x.fillRect(xx, 520, 70, 4);
    // 排水溝
    x.fillStyle = '#2b3138'; x.fillRect(x0, 586, L, 8);
    x.fillStyle = '#6d7782';
    for (let xx = 4; xx < L; xx += 12) x.fillRect(xx, 587, 5, 6);
    // 天井と照明
    x.fillStyle = '#39444f'; x.fillRect(x0, 150, L, 30);
    x.fillStyle = '#2a333c'; x.fillRect(x0, 176, L, 6);
    for (let xx = 60; xx < L - 40; xx += 180) { x.fillStyle = '#eef6ff'; x.fillRect(xx, 166, 90, 8); }
    return c;
  }

  function drawSignal(ctx, x, sig, t) {
    ctx.fillStyle = '#5b6672'; ctx.fillRect(x - 5, 300, 10, 205);
    ctx.fillStyle = '#3b444e'; ctx.fillRect(x - 12, 500, 24, 8);
    // 箱
    ctx.fillStyle = '#1f2429';
    roundRect(ctx, x - 46, 210, 92, 92, 12); ctx.fill();
    ctx.fillStyle = '#2d343b'; roundRect(ctx, x - 40, 216, 80, 80, 9); ctx.fill();
    const go = sig === 'go', blink = go ? 1 : 0;
    // 緑の矢印 / 赤い丸
    if (go) {
      ctx.fillStyle = blink ? '#38f07a' : '#1d5a34';
      ctx.beginPath();
      ctx.moveTo(x - 26, 248); ctx.lineTo(x + 2, 248); ctx.lineTo(x + 2, 234); ctx.lineTo(x + 28, 256);
      ctx.lineTo(x + 2, 278); ctx.lineTo(x + 2, 264); ctx.lineTo(x - 26, 264); ctx.closePath(); ctx.fill();
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.3 + 0.3 * Math.sin(t * 5);
      ctx.drawImage(G.spr.glow, x - 50, 206, 100, 100);
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = '#ff3b3b';
      ctx.beginPath(); ctx.arc(x, 256, 22, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.beginPath(); ctx.arc(x - 7, 248, 6, 0, Math.PI * 2); ctx.fill();
    }
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }
  W.roundRect = roundRect;

  // ---- トンネル (手前側: 車より前) ----
  W.drawTunnelFront = function (ctx, t, st) {
    G.setCam(ctx, 1);
    const v = W.view(1);
    if (v.x1 < E - 200 || v.x0 > X + 200) return;
    // 手前の柱
    for (const px of [E + 490, E + 935, E + 1298]) {
      const g = ctx.createLinearGradient(px - 13, 0, px + 13, 0);
      g.addColorStop(0, '#9aa7b4'); g.addColorStop(0.35, '#eef3f7'); g.addColorStop(1, '#7b8896');
      ctx.fillStyle = g; ctx.fillRect(px - 13, 150, 26, 462);
      ctx.fillStyle = '#5b6672'; ctx.fillRect(px - 18, 600, 36, 12);
    }
    // 両端の壁 (入口・出口)
    for (const [x0, dir] of [[E - 70, 1], [X, -1]]) {
      const g = ctx.createLinearGradient(x0, 0, x0 + 70, 0);
      if (dir > 0) { g.addColorStop(0, '#dfe5ea'); g.addColorStop(0.8, '#f7f9fb'); g.addColorStop(1, '#aab4be'); }
      else { g.addColorStop(0, '#aab4be'); g.addColorStop(0.2, '#f7f9fb'); g.addColorStop(1, '#dfe5ea'); }
      ctx.fillStyle = g; ctx.fillRect(x0, 120, 70, 492);
      ctx.fillStyle = '#2f6fb3'; ctx.fillRect(x0, 438, 70, 70);
      ctx.fillStyle = '#c4ccd4'; ctx.fillRect(x0, 600, 70, 12);
    }
    // 床の前縁 (黄色ライン)
    ctx.fillStyle = '#7d8790'; ctx.fillRect(E - 70, 604, X - E + 140, 10);
    ctx.fillStyle = '#ffd23a'; ctx.fillRect(E, 600, X - E, 5);
    // 看板帯 (屋根)
    if (!fasciaGrad) {
      fasciaGrad = ctx.createLinearGradient(0, 56, 0, 152);
      fasciaGrad.addColorStop(0, '#ffffff'); fasciaGrad.addColorStop(0.8, '#e9eef3'); fasciaGrad.addColorStop(1, '#c9d2db');
    }
    ctx.fillStyle = '#9aa6b2'; ctx.fillRect(E - 96, 46, X - E + 192, 12);
    ctx.fillStyle = fasciaGrad; ctx.fillRect(E - 90, 56, X - E + 180, 96);
    // 青い帯と波
    ctx.fillStyle = '#1f6fd0'; ctx.fillRect(E - 90, 116, X - E + 180, 22);
    ctx.fillStyle = '#4fb6ff';
    ctx.beginPath(); ctx.moveTo(E - 90, 116);
    for (let x = E - 90; x <= X + 50; x += 40) ctx.quadraticCurveTo(x + 10, 104, x + 20, 116), ctx.quadraticCurveTo(x + 30, 128, x + 40, 116);
    ctx.lineTo(X + 90, 122); ctx.lineTo(E - 90, 122); ctx.fill();
    // 虹のライン
    const rb = ['#ff5a5a', '#ffa23a', '#ffe04a', '#4fd06b', '#3fa8ff', '#9a6bff'];
    for (let i = 0; i < rb.length; i++) { ctx.fillStyle = rb[i]; ctx.fillRect(E - 90, 138 + i * 2.4, X - E + 180, 2.4); }
    // アイコン看板 (車と泡)
    for (const ix of [E + 160, (E + X) / 2, X - 160]) badge(ctx, ix, 84);
    // 屋上の機械
    ctx.fillStyle = '#b9c2ca'; ctx.fillRect(E + 600, 26, 90, 22); ctx.fillRect(X - 300, 30, 60, 18);
    ctx.fillStyle = '#8a959f'; ctx.fillRect(E + 610, 32, 70, 3); ctx.fillRect(E + 610, 38, 70, 3);
    // 天井下の虹色LED (流れる)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const n = Math.floor((X - E) / 34);
    for (let i = 0; i < n; i++) {
      const x = E + 17 + i * 34;
      if (x < v.x0 - 20 || x > v.x1 + 20) continue;
      const h = (i * 18 - t * 160) % 360;
      ctx.fillStyle = G.hsl((h + 360) % 360, 100, 62, 0.9);
      ctx.fillRect(x - 6, 150, 12, 5);
      ctx.globalAlpha = 0.35; ctx.drawImage(G.spr.glow, x - 18, 136, 36, 36); ctx.globalAlpha = 1;
    }
    ctx.restore();
  };

  function badge(ctx, x, y) {
    ctx.fillStyle = '#1f6fd0';
    ctx.beginPath(); ctx.arc(x, y, 26, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(x, y, 22, 0, Math.PI * 2); ctx.fill();
    // 車のシルエット
    ctx.fillStyle = '#1f6fd0';
    ctx.beginPath();
    ctx.moveTo(x - 15, y + 8); ctx.lineTo(x - 15, y + 1); ctx.lineTo(x - 9, y - 6); ctx.lineTo(x + 5, y - 6);
    ctx.lineTo(x + 10, y); ctx.lineTo(x + 16, y + 2); ctx.lineTo(x + 16, y + 8); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(x - 8, y + 9, 3.5, 0, Math.PI * 2); ctx.arc(x + 9, y + 9, 3.5, 0, Math.PI * 2); ctx.fill();
    // 泡
    ctx.strokeStyle = '#4fb6ff'; ctx.lineWidth = 1.6;
    for (const b of [[-6, -14, 4], [3, -16, 3], [10, -11, 2.5]]) { ctx.beginPath(); ctx.arc(x + b[0], y + b[1], b[2], 0, Math.PI * 2); ctx.stroke(); }
  }
})();
