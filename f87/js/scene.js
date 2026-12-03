'use strict';
// f87 — カメラ（一点透視）と部屋（バックヤード）の描画
(function () {
  const F = window.F87;

  // 単位: 3D は cm、画面は「ワールドpx」(1600x1000 が基準枠)
  const cam = (F.cam = { cx: 800, hy: 400, f: 900, H: 200 });
  F.px = (X, Z) => cam.cx + (X * cam.f) / Z;
  F.py = (Y, Z) => cam.hy + ((cam.H - Y) * cam.f) / Z;
  F.sc = (Z) => cam.f / Z;
  F.P = (X, Y, Z) => [cam.cx + (X * cam.f) / Z, cam.hy + ((cam.H - Y) * cam.f) / Z];

  const R = (F.ROOM = { wallZ: 800, ceilY: 430, rightX: 560, nearZ: 60 });

  // 平面へのテクスチャ貼り（帯に分割して透視を正しく）
  // 上面 (Y一定): z 方向に横帯。tex の y=0 が奥(z1)、y=texH が手前(z0)
  F.texTop = function (ctx, tex, x0, x1, y, z0, z1, n) {
    const th = tex.height,
      tw = tex.width;
    for (let i = 0; i < n; i++) {
      const za = z1 - ((z1 - z0) * i) / n;
      const zb = z1 - ((z1 - z0) * (i + 1)) / n;
      const ya = F.py(y, za),
        yb = F.py(y, zb);
      const zm = (za + zb) * 0.5;
      const lx = F.px(x0, zm),
        rx = F.px(x1, zm);
      const sy = (th * i) / n,
        sh = th / n;
      ctx.drawImage(tex, 0, sy, tw, Math.max(0.5, sh), lx, ya - 0.3, rx - lx, yb - ya + 0.6);
    }
  };
  // 側面 (X一定): z 方向に縦帯。tex の x=0 が手前(z0)
  F.texSide = function (ctx, tex, X, y0, y1, z0, z1, n) {
    const th = tex.height,
      tw = tex.width;
    for (let i = 0; i < n; i++) {
      const za = z0 + ((z1 - z0) * i) / n;
      const zb = z0 + ((z1 - z0) * (i + 1)) / n;
      const xa = F.px(X, za),
        xb = F.px(X, zb);
      const zm = (za + zb) * 0.5;
      const ytop = F.py(y1, zm);
      const ybot = F.py(y0, zm);
      const sx = (tw * i) / n,
        sw = tw / n;
      const l = Math.min(xa, xb),
        w = Math.abs(xb - xa);
      ctx.drawImage(tex, sx, 0, Math.max(0.5, sw), th, l - 0.3, ytop, w + 0.6, ybot - ytop);
    }
  };

  // ------------------------------------------------------------
  // 部屋（静的背景）
  // ------------------------------------------------------------
  F.renderRoom = function (ctx, vr) {
    const r = F.rng(8701);
    const wz = R.wallZ;
    const s = F.sc(wz);
    const xL = Math.min(-2400, (vr.x0 - cam.cx) / s);
    const wallTop = F.py(R.ceilY, wz);
    const wallBot = F.py(0, wz);
    const cornerX = F.px(R.rightX, wz);

    // ---- 天井 ----
    {
      const g = ctx.createLinearGradient(0, vr.y0, 0, wallTop);
      g.addColorStop(0, '#3e3b37');
      g.addColorStop(1, '#6d6a64');
      ctx.fillStyle = g;
      ctx.fillRect(vr.x0, vr.y0, vr.x1 - vr.x0, wallTop - vr.y0 + 1);
      // 梁（H形鋼）
      for (let z = wz - 10; z > 120; z -= 150) {
        const yb = R.ceilY - 28;
        const pts = [F.P(xL, yb, z), F.P(R.rightX, yb, z), F.P(R.rightX, yb, z + 22), F.P(xL, yb, z + 22)];
        ctx.fillStyle = '#4a4741';
        F.poly(ctx, pts);
        ctx.fill();
        const a = F.P(xL, R.ceilY, z),
          b = F.P(R.rightX, yb, z);
        ctx.fillStyle = '#5a5650';
        ctx.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(a[0], b[1] - 2, b[0] - a[0], 2);
      }
      // 配管
      ctx.strokeStyle = '#7d7a72';
      ctx.lineWidth = 3;
      ctx.beginPath();
      const p1 = F.P(-300, R.ceilY - 45, 130),
        p2 = F.P(-300, R.ceilY - 45, wz);
      ctx.moveTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.stroke();
    }

    // ---- 床 ----
    {
      const g = ctx.createLinearGradient(0, wallBot, 0, vr.y1);
      g.addColorStop(0, '#8f8c85');
      g.addColorStop(0.25, '#9a978f');
      g.addColorStop(1, '#77746d');
      ctx.fillStyle = g;
      ctx.fillRect(vr.x0, wallBot, vr.x1 - vr.x0, vr.y1 - wallBot);
      // まだら（コンクリートの汚れ）
      for (let i = 0; i < 700; i++) {
        const X = F.rr(r, -1400, R.rightX);
        const Z = F.rr(r, 140, wz);
        const rad = F.rr(r, 3, 26);
        const sx = F.px(X, Z),
          sy = F.py(0, Z);
        const rx = (rad * cam.f) / Z,
          ry = (rx * cam.H) / Z;
        const dark = r() < 0.65;
        const near = F.clamp((Z - 150) / 350, 0.25, 1);
        ctx.fillStyle = dark ? `rgba(40,38,34,${F.rr(r, 0.015, 0.05) * near})` : `rgba(255,252,240,${F.rr(r, 0.015, 0.045) * near})`;
        ctx.beginPath();
        ctx.ellipse(sx, sy, rx * F.rr(r, 1, 2.2), Math.max(0.5, ry), 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // 細かい粒
      for (let i = 0; i < 2600; i++) {
        const X = F.rr(r, -1400, R.rightX);
        const Z = F.rr(r, 140, wz);
        const sx = F.px(X, Z),
          sy = F.py(0, Z);
        const sz = F.clamp(160 / Z, 0.4, 2);
        ctx.fillStyle = r() < 0.5 ? 'rgba(30,28,25,0.18)' : 'rgba(255,255,250,0.12)';
        ctx.fillRect(sx, sy, sz, sz * 0.6);
      }
      // 目地
      ctx.lineWidth = 1.2;
      for (let X = -1500; X <= R.rightX; X += 300) {
        const a = F.P(X, 0, wz),
          b = F.P(X, 0, 120);
        ctx.strokeStyle = 'rgba(40,38,34,0.35)';
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.stroke();
      }
      for (const Z of [640, 430, 280, 190]) {
        const a = F.P(xL, 0, Z),
          b = F.P(R.rightX, 0, Z);
        ctx.strokeStyle = 'rgba(40,38,34,0.32)';
        ctx.lineWidth = Math.max(1, 300 / Z);
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.1)';
        ctx.beginPath();
        ctx.moveTo(a[0], a[1] + 1.5);
        ctx.lineTo(b[0], b[1] + 1.5);
        ctx.stroke();
      }
      // ひび
      ctx.strokeStyle = 'rgba(35,32,28,0.4)';
      ctx.lineWidth = 0.8;
      for (let k = 0; k < 7; k++) {
        let X = F.rr(r, -700, 500),
          Z = F.rr(r, 250, 760);
        ctx.beginPath();
        let p = F.P(X, 0, Z);
        ctx.moveTo(p[0], p[1]);
        for (let j = 0; j < 8; j++) {
          X += F.rr(r, -12, 12);
          Z += F.rr(r, -10, 10);
          p = F.P(X, 0, Z);
          ctx.lineTo(p[0], p[1]);
        }
        ctx.stroke();
      }
      // タイヤ跡（台車）
      ctx.strokeStyle = 'rgba(30,28,24,0.07)';
      for (let k = 0; k < 6; k++) {
        const X0 = F.rr(r, -500, 350);
        ctx.lineWidth = F.rr(r, 3, 7);
        ctx.beginPath();
        for (let j = 0; j <= 20; j++) {
          const Z = 180 + j * 30;
          const X = X0 + Math.sin(j * 0.25 + k) * 60;
          const p = F.P(X, 0, Z);
          if (j === 0) ctx.moveTo(p[0], p[1]);
          else ctx.lineTo(p[0], p[1]);
        }
        ctx.stroke();
      }
      // 壁際の汚れ
      const g2 = ctx.createLinearGradient(0, wallBot, 0, wallBot + 40);
      g2.addColorStop(0, 'rgba(30,28,24,0.35)');
      g2.addColorStop(1, 'rgba(30,28,24,0)');
      ctx.fillStyle = g2;
      ctx.fillRect(vr.x0, wallBot, cornerX - vr.x0, 40);
    }

    // ---- 奥の壁（コンクリートブロック、塗装） ----
    {
      const top = wallTop,
        bot = wallBot;
      const x0 = vr.x0 - 2,
        x1 = cornerX;
      ctx.fillStyle = '#c9c5ba';
      ctx.fillRect(x0, top, x1 - x0, bot - top);
      const bw = 40 * s,
        bh = 20 * s;
      for (let row = 0; row * 20 < R.ceilY; row++) {
        const y = bot - (row + 1) * bh;
        const off = row % 2 ? bw / 2 : 0;
        for (let x = x1 - off; x > x0 - bw; x -= bw) {
          const v = F.rr(r, -0.035, 0.035);
          ctx.fillStyle = v < 0 ? `rgba(0,0,0,${-v})` : `rgba(255,255,255,${v})`;
          ctx.fillRect(x - bw, y, bw, bh);
          ctx.fillStyle = 'rgba(80,74,64,0.28)';
          ctx.fillRect(x - bw, y, bw, 1);
          ctx.fillRect(x - 1, y, 1, bh);
          ctx.fillStyle = 'rgba(255,255,255,0.18)';
          ctx.fillRect(x - bw, y + 1, bw, 1);
        }
      }
      // 腰壁（緑灰色の塗装）
      const wy = F.py(105, wz);
      ctx.fillStyle = 'rgba(78,104,92,0.82)';
      ctx.fillRect(x0, wy, x1 - x0, bot - wy);
      ctx.fillStyle = 'rgba(40,58,50,0.9)';
      ctx.fillRect(x0, wy - 1.5, x1 - x0, 2.5);
      // 擦れ傷
      for (let i = 0; i < 60; i++) {
        const X = F.rr(r, -900, R.rightX);
        const Y = F.rr(r, 8, 95);
        const p = F.P(X, Y, wz);
        ctx.fillStyle = r() < 0.5 ? 'rgba(30,30,30,0.12)' : 'rgba(220,225,215,0.12)';
        ctx.fillRect(p[0], p[1], F.rr(r, 4, 24), F.rr(r, 0.6, 1.6));
      }
      // 上部のすす
      const g3 = ctx.createLinearGradient(0, top, 0, top + 60);
      g3.addColorStop(0, 'rgba(40,36,30,0.35)');
      g3.addColorStop(1, 'rgba(40,36,30,0)');
      ctx.fillStyle = g3;
      ctx.fillRect(x0, top, x1 - x0, 60);
      // 下部の汚れ
      const g4 = ctx.createLinearGradient(0, bot - 30, 0, bot);
      g4.addColorStop(0, 'rgba(30,28,22,0)');
      g4.addColorStop(1, 'rgba(30,28,22,0.35)');
      ctx.fillStyle = g4;
      ctx.fillRect(x0, bot - 30, x1 - x0, 30);

      // 電線管と分電盤
      const pb = F.P(250, 300, wz),
        pb2 = F.P(330, 210, wz);
      ctx.fillStyle = '#b8b9b2';
      ctx.fillRect(pb[0], pb[1], pb2[0] - pb[0], pb2[1] - pb[1]);
      ctx.strokeStyle = 'rgba(60,60,55,0.6)';
      ctx.lineWidth = 1;
      ctx.strokeRect(pb[0] + 0.5, pb[1] + 0.5, pb2[0] - pb[0] - 1, pb2[1] - pb[1] - 1);
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.fillRect(pb[0], pb[1], pb2[0] - pb[0], 1.5);
      ctx.fillStyle = '#6d6e68';
      const kh = F.P(318, 262, wz);
      ctx.fillRect(kh[0], kh[1], 2.5, 8);
      // 縦の電線管
      const c1 = F.P(290, R.ceilY, wz),
        c2 = F.P(290, 300, wz);
      ctx.fillStyle = '#a9aaa3';
      ctx.fillRect(c1[0] - 2, c1[1], 4, c2[1] - c1[1]);
      ctx.fillStyle = 'rgba(255,255,255,0.3)';
      ctx.fillRect(c1[0] - 1, c1[1], 1, c2[1] - c1[1]);

      // 時計（数字なし）
      const cc = F.P(40, 330, wz);
      const cr = 17 * s;
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.beginPath();
      ctx.arc(cc[0] + 2, cc[1] + 3, cr, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2d2d2d';
      ctx.beginPath();
      ctx.arc(cc[0], cc[1], cr, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f4f1e8';
      ctx.beginPath();
      ctx.arc(cc[0], cc[1], cr * 0.86, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#222';
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        ctx.lineWidth = i % 3 === 0 ? 2 : 1;
        ctx.beginPath();
        ctx.moveTo(cc[0] + Math.cos(a) * cr * 0.7, cc[1] + Math.sin(a) * cr * 0.7);
        ctx.lineTo(cc[0] + Math.cos(a) * cr * 0.8, cc[1] + Math.sin(a) * cr * 0.8);
        ctx.stroke();
      }
      ctx.lineCap = 'round';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(cc[0], cc[1]);
      ctx.lineTo(cc[0] + Math.cos(-0.55) * cr * 0.45, cc[1] + Math.sin(-0.55) * cr * 0.45 + cr * 0.2);
      ctx.stroke();
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cc[0], cc[1]);
      ctx.lineTo(cc[0] + Math.cos(Math.PI * 0.62) * cr * 0.68, cc[1] + Math.sin(Math.PI * 0.62) * cr * 0.68);
      ctx.stroke();
      ctx.lineCap = 'butt';
      const gl = ctx.createLinearGradient(cc[0] - cr, cc[1] - cr, cc[0] + cr, cc[1] + cr);
      gl.addColorStop(0, 'rgba(255,255,255,0.35)');
      gl.addColorStop(0.5, 'rgba(255,255,255,0)');
      ctx.fillStyle = gl;
      ctx.beginPath();
      ctx.arc(cc[0], cc[1], cr * 0.86, 0, Math.PI * 2);
      ctx.fill();
    }

    // ---- 右の壁 ----
    {
      const zn = R.nearZ;
      const X = R.rightX;
      const pts = [F.P(X, R.ceilY, wz), F.P(X, 0, wz), F.P(X, 0, zn), F.P(X, R.ceilY, zn)];
      const g = ctx.createLinearGradient(cornerX, 0, vr.x1, 0);
      g.addColorStop(0, '#b3afa5');
      g.addColorStop(1, '#d4d0c5');
      ctx.fillStyle = g;
      F.poly(ctx, pts);
      ctx.fill();
      // ブロック目地（透視）
      ctx.save();
      F.poly(ctx, pts);
      ctx.clip();
      ctx.lineWidth = 1;
      for (let row = 0; row * 20 <= R.ceilY; row++) {
        const Y = row * 20;
        const a = F.P(X, Y, wz),
          b = F.P(X, Y, zn);
        ctx.strokeStyle = 'rgba(80,74,64,0.25)';
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.stroke();
        const off = row % 2 ? 20 : 0;
        for (let Z = wz - off; Z > 200; Z -= 40) {
          const t = F.P(X, Y + 20, Z),
            u = F.P(X, Y, Z);
          ctx.beginPath();
          ctx.moveTo(t[0], t[1]);
          ctx.lineTo(u[0], u[1]);
          ctx.stroke();
        }
      }
      // 腰壁
      const w1 = [F.P(X, 105, wz), F.P(X, 0, wz), F.P(X, 0, zn), F.P(X, 105, zn)];
      ctx.fillStyle = 'rgba(78,104,92,0.8)';
      F.poly(ctx, w1);
      ctx.fill();
      ctx.restore();
      // 奥の角の陰
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.fillRect(cornerX - 1, wallTop, 3, wallBot - wallTop);

      // 鉄扉
      const d = [F.P(X, 205, 690), F.P(X, 0, 690), F.P(X, 0, 590), F.P(X, 205, 590)];
      const df = [F.P(X, 212, 696), F.P(X, 0, 696), F.P(X, 0, 584), F.P(X, 212, 584)];
      ctx.fillStyle = '#7d827f';
      F.poly(ctx, df);
      ctx.fill();
      const gd = ctx.createLinearGradient(d[0][0], 0, d[2][0], 0);
      gd.addColorStop(0, '#9ea39f');
      gd.addColorStop(1, '#b7bcb7');
      ctx.fillStyle = gd;
      F.poly(ctx, d);
      ctx.fill();
      // 取っ手
      const hd1 = F.P(X, 100, 604),
        hd2 = F.P(X, 100, 614);
      ctx.strokeStyle = '#444';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(hd1[0], hd1[1]);
      ctx.lineTo(hd2[0], hd2[1]);
      ctx.stroke();
      // 非常口ピクトグラム（緑）
      const e = [F.P(X, 245, 668), F.P(X, 222, 668), F.P(X, 222, 612), F.P(X, 245, 612)];
      ctx.fillStyle = '#1f9a4d';
      F.poly(ctx, e);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      // 走る人（簡略）
      const m = F.P(X, 233, 628);
      const ms = F.sc(628) * 0.9;
      ctx.save();
      ctx.translate(m[0], m[1]);
      ctx.scale(ms * 0.75, ms);
      ctx.beginPath();
      ctx.arc(2, -8, 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(1, -5);
      ctx.lineTo(-1, 2);
      ctx.moveTo(-1, 2);
      ctx.lineTo(4, 5);
      ctx.lineTo(4, 9);
      ctx.moveTo(-1, 2);
      ctx.lineTo(-5, 8);
      ctx.moveTo(0, -3);
      ctx.lineTo(5, -1);
      ctx.moveTo(0, -3);
      ctx.lineTo(-5, -2);
      ctx.stroke();
      ctx.restore();
      // 窓
      const wpts = [F.P(X, 360, 780), F.P(X, 255, 780), F.P(X, 255, 700), F.P(X, 360, 700)];
      const wf = [F.P(X, 366, 786), F.P(X, 249, 786), F.P(X, 249, 694), F.P(X, 366, 694)];
      ctx.fillStyle = '#8b8d88';
      F.poly(ctx, wf);
      ctx.fill();
      const gw = ctx.createLinearGradient(0, wpts[0][1], 0, wpts[1][1]);
      gw.addColorStop(0, '#dfeefa');
      gw.addColorStop(1, '#f8f6ee');
      ctx.fillStyle = gw;
      F.poly(ctx, wpts);
      ctx.fill();
      const mid1 = F.P(X, 360, 740),
        mid2 = F.P(X, 255, 740);
      ctx.strokeStyle = '#8b8d88';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(mid1[0], mid1[1]);
      ctx.lineTo(mid2[0], mid2[1]);
      ctx.stroke();
      // 消火器（床置き）
      F.drawExtinguisher(ctx, X - 22, 735);
    }

    // ---- 照明（天井の蛍光灯の列） ----
    {
      for (const LX of [-330, 330]) {
        for (let z = 230; z < wz - 30; z += 130) {
          const z0 = z,
            z1 = z + 110;
          const y = R.ceilY - 30;
          const hw = 9;
          const body = [F.P(LX - hw - 3, y + 4, z0), F.P(LX + hw + 3, y + 4, z0), F.P(LX + hw + 3, y + 4, z1), F.P(LX - hw - 3, y + 4, z1)];
          ctx.fillStyle = '#d9d8d2';
          F.poly(ctx, body);
          ctx.fill();
          const tube = [F.P(LX - hw, y, z0), F.P(LX + hw, y, z0), F.P(LX + hw, y, z1), F.P(LX - hw, y, z1)];
          ctx.fillStyle = '#fffef6';
          F.poly(ctx, tube);
          ctx.fill();
          // 吊り
          const h1 = F.P(LX, R.ceilY, z0 + 10),
            h2 = F.P(LX, y + 4, z0 + 10);
          ctx.strokeStyle = 'rgba(40,40,40,0.5)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(h1[0], h1[1]);
          ctx.lineTo(h2[0], h2[1]);
          ctx.stroke();
        }
      }
      // 光のにじみ
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const LX of [-330, 330]) {
        for (let z = 230; z < wz - 30; z += 130) {
          const c = F.P(LX, R.ceilY - 30, z + 55);
          const rad = 70 * F.sc(z + 55);
          const g = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], rad);
          g.addColorStop(0, 'rgba(255,250,230,0.22)');
          g.addColorStop(1, 'rgba(255,250,230,0)');
          ctx.fillStyle = g;
          ctx.fillRect(c[0] - rad, c[1] - rad, rad * 2, rad * 2);
        }
      }
      ctx.restore();
    }

    // ---- 床の黄色い安全線（圧縮機の作業エリア） ----
    {
      const L = F.BALER;
      if (L) {
        const x0 = L.X0 - 40,
          x1 = L.X1 + 34,
          z0 = L.Z0 - 105,
          z1 = L.Z0 + L.D + 15;
        const lw = 6;
        ctx.fillStyle = 'rgba(214,176,32,0.78)';
        const seg = (ax, az, bx, bz) => {
          // 床上の帯
          const dx = bx - ax,
            dz = bz - az;
          const len = Math.hypot(dx, dz);
          const nx = (-dz / len) * lw * 0.5,
            nz = (dx / len) * lw * 0.5;
          F.poly(ctx, [F.P(ax + nx, 0, az + nz), F.P(bx + nx, 0, bz + nz), F.P(bx - nx, 0, bz - nz), F.P(ax - nx, 0, az - nz)]);
          ctx.fill();
        };
        seg(x0, z1, x0, z0);
        seg(x0, z0, x1, z0);
        seg(x1, z0, x1, z1);
        // 擦れ
        for (let i = 0; i < 90; i++) {
          const t = r();
          const side = Math.floor(r() * 3);
          let X, Z;
          if (side === 0) {
            X = x0;
            Z = F.lerp(z0, z1, t);
          } else if (side === 1) {
            X = F.lerp(x0, x1, t);
            Z = z0;
          } else {
            X = x1;
            Z = F.lerp(z0, z1, t);
          }
          const p = F.P(X + F.rr(r, -3, 3), 0, Z + F.rr(r, -3, 3));
          ctx.fillStyle = 'rgba(140,136,126,0.55)';
          ctx.fillRect(p[0], p[1], F.rr(r, 1, 5), 1);
        }
        // 油じみ
        const oc = F.P((L.X0 + L.X1) / 2 - 10, 0, L.Z0 - 30);
        const og = ctx.createRadialGradient(oc[0], oc[1], 0, oc[0], oc[1], 50);
        og.addColorStop(0, 'rgba(35,30,22,0.28)');
        og.addColorStop(1, 'rgba(35,30,22,0)');
        ctx.fillStyle = og;
        ctx.save();
        ctx.translate(oc[0], oc[1]);
        ctx.scale(1, 0.32);
        ctx.translate(-oc[0], -oc[1]);
        ctx.fillRect(oc[0] - 50, oc[1] - 50, 100, 100);
        ctx.restore();
      }
    }
  };

  F.drawExtinguisher = function (ctx, X, Z) {
    const s = F.sc(Z);
    const b = F.P(X, 0, Z);
    const w = 16 * s,
      h = 52 * s;
    // 影
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(b[0], b[1], w * 0.7, w * 0.18, 0, 0, Math.PI * 2);
    ctx.fill();
    const g = ctx.createLinearGradient(b[0] - w / 2, 0, b[0] + w / 2, 0);
    g.addColorStop(0, '#7d1010');
    g.addColorStop(0.35, '#e0392b');
    g.addColorStop(0.55, '#f06a5a');
    g.addColorStop(1, '#8a1410');
    ctx.fillStyle = g;
    F.roundRect(ctx, b[0] - w / 2, b[1] - h, w, h, w * 0.45);
    ctx.fill();
    // ラベル帯（文字なし）
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillRect(b[0] - w * 0.38, b[1] - h * 0.62, w * 0.76, h * 0.22);
    ctx.fillStyle = 'rgba(200,40,30,0.8)';
    ctx.fillRect(b[0] - w * 0.3, b[1] - h * 0.56, w * 0.6, h * 0.04);
    // バルブ
    ctx.fillStyle = '#333';
    ctx.fillRect(b[0] - w * 0.18, b[1] - h - 6 * s, w * 0.36, 7 * s);
    ctx.strokeStyle = '#222';
    ctx.lineWidth = 2.2 * s;
    ctx.beginPath();
    ctx.moveTo(b[0] + w * 0.15, b[1] - h - 2 * s);
    ctx.quadraticCurveTo(b[0] + w * 0.9, b[1] - h * 0.8, b[0] + w * 0.55, b[1] - h * 0.35);
    ctx.stroke();
  };

  // ------------------------------------------------------------
  // シャッター（配達で開く）
  // ------------------------------------------------------------
  F.SHUTTER = { X0: -560, X1: -230, H: 270 };
  F.makeShutterTex = function () {
    const S = F.SHUTTER;
    const W = S.X1 - S.X0,
      H = S.H;
    const k = 3;
    const c = F.canvas(W * k, H * k);
    const g = c.getContext('2d');
    g.scale(k, k);
    const base = [178, 182, 180];
    g.fillStyle = F.col(base);
    g.fillRect(0, 0, W, H);
    for (let y = 0; y < H; y += 7) {
      const gr = g.createLinearGradient(0, y, 0, y + 7);
      gr.addColorStop(0, 'rgba(255,255,255,0.35)');
      gr.addColorStop(0.45, 'rgba(255,255,255,0.05)');
      gr.addColorStop(0.8, 'rgba(0,0,0,0.12)');
      gr.addColorStop(1, 'rgba(0,0,0,0.35)');
      g.fillStyle = gr;
      g.fillRect(0, y, W, 7);
    }
    const rr = F.rng(33);
    for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(60,55,45,${F.rr(rr, 0.03, 0.1)})`;
      g.fillRect(F.rr(rr, 0, W), F.rr(rr, 0, H), F.rr(rr, 4, 30), F.rr(rr, 1, 3));
    }
    // 下部の汚れ
    const gd = g.createLinearGradient(0, H - 60, 0, H);
    gd.addColorStop(0, 'rgba(60,50,40,0)');
    gd.addColorStop(1, 'rgba(60,50,40,0.35)');
    g.fillStyle = gd;
    g.fillRect(0, H - 60, W, 60);
    // 座板
    g.fillStyle = '#6f726f';
    g.fillRect(0, H - 6, W, 6);
    g.fillStyle = '#4a4c4a';
    g.fillRect(W / 2 - 10, H - 18, 20, 5);
    return c;
  };

  // 開き具合 open: 0(閉)〜1(全開)
  F.drawShutter = function (ctx, tex, open, outside) {
    const S = F.SHUTTER,
      wz = R.wallZ;
    const a = F.P(S.X0, S.H, wz),
      b = F.P(S.X1, 0, wz);
    const w = b[0] - a[0],
      h = b[1] - a[1];
    // 開口部の向こう（屋外の光）
    if (open > 0.001) {
      const g = ctx.createLinearGradient(0, a[1], 0, b[1]);
      g.addColorStop(0, '#e9f2f7');
      g.addColorStop(0.55, '#fbf7ea');
      g.addColorStop(1, '#cfc6b4');
      ctx.fillStyle = g;
      ctx.fillRect(a[0], a[1], w, h);
      // 外の荷台（トラックの影）
      ctx.fillStyle = 'rgba(90,92,96,0.35)';
      ctx.fillRect(a[0] + w * 0.1, b[1] - h * 0.32, w * 0.8, h * 0.06);
    }
    const vis = h * (1 - open);
    if (vis > 0.5) {
      ctx.drawImage(tex, 0, tex.height * open, tex.width, tex.height * (1 - open), a[0], a[1], w, vis);
    }
    // ガイドレール
    ctx.fillStyle = '#80837f';
    const rw = 6 * F.sc(wz);
    ctx.fillRect(a[0] - rw, a[1], rw, h);
    ctx.fillRect(b[0], a[1], rw, h);
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(a[0] - rw, a[1], 1, h);
    // シャッターボックス
    const t1 = F.P(S.X0 - 10, S.H + 32, wz),
      t2 = F.P(S.X1 + 10, S.H, wz);
    ctx.fillStyle = '#9a9d99';
    ctx.fillRect(t1[0], t1[1], t2[0] - t1[0], t2[1] - t1[1]);
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.fillRect(t1[0], t1[1], t2[0] - t1[0], 1.5);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(t1[0], t2[1] - 2, t2[0] - t1[0], 2);
    // 閉まっている時の隙間の光
    if (open < 0.02) {
      ctx.fillStyle = 'rgba(255,250,225,0.55)';
      ctx.fillRect(a[0] + 2, b[1] - 1.2, w - 4, 1.2);
    }
    // 外光が床へ
    if (outside > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const fl = [F.P(S.X0, 0, wz), F.P(S.X1, 0, wz), F.P(S.X1 + 60, 0, wz - 260), F.P(S.X0 - 60, 0, wz - 260)];
      const g = ctx.createLinearGradient(0, fl[0][1], 0, fl[2][1]);
      g.addColorStop(0, `rgba(255,245,215,${0.35 * outside})`);
      g.addColorStop(1, 'rgba(255,245,215,0)');
      ctx.fillStyle = g;
      F.poly(ctx, fl);
      ctx.fill();
      ctx.restore();
    }
  };

  // ------------------------------------------------------------
  // 窓からの日差し（余韻で強くなる）
  // ------------------------------------------------------------
  F.drawSunbeam = function (ctx, k, t) {
    if (k <= 0.01) return;
    const X = R.rightX;
    const dir = [-0.5, -1, -0.34];
    const corners = [
      [X, 360, 700],
      [X, 360, 780],
      [X, 255, 780],
      [X, 255, 700],
    ];
    const proj = (p) => {
      const tt = p[1] / -dir[1];
      return [p[0] + dir[0] * tt, 0, p[2] + dir[2] * tt];
    };
    const fl = corners.map(proj);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // 光の柱
    const top = corners.map((p) => F.P(p[0], p[1], p[2]));
    const bot = fl.map((p) => F.P(p[0], p[1], p[2]));
    const hull = [top[0], top[1], bot[1], bot[2], bot[3], top[3]];
    const g = ctx.createLinearGradient(top[0][0], top[0][1], bot[3][0], bot[3][1]);
    g.addColorStop(0, `rgba(255,214,150,${0.16 * k})`);
    g.addColorStop(1, `rgba(255,190,120,${0.05 * k})`);
    ctx.fillStyle = g;
    F.poly(ctx, [top[1], top[0], top[3], bot[3], bot[0], bot[1]]);
    ctx.fill();
    // 床の日だまり
    ctx.fillStyle = `rgba(255,200,130,${0.22 * k})`;
    F.poly(ctx, bot);
    ctx.fill();
    ctx.restore();
    // 舞うほこり
    const rr = F.rng(77);
    ctx.fillStyle = `rgba(255,236,200,${0.55 * k})`;
    for (let i = 0; i < 26; i++) {
      const u = rr(),
        v = rr();
      const ph = rr() * 6.28;
      const a = F.lerp(F.lerp(top[1][0], top[0][0], u), F.lerp(bot[1][0], bot[0][0], u), v);
      const b = F.lerp(F.lerp(top[1][1], top[3][1], u), F.lerp(bot[1][1], bot[3][1], u), v);
      const x = a + Math.sin(t * 0.3 + ph) * 12;
      const y = b + Math.sin(t * 0.21 + ph * 2) * 10;
      const s = 0.8 + rr() * 1.4;
      ctx.globalAlpha = 0.4 + 0.6 * Math.abs(Math.sin(t * 0.8 + ph));
      ctx.fillRect(x, y, s, s);
    }
    ctx.globalAlpha = 1;
  };
})();
