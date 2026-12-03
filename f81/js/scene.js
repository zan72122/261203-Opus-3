/* f81 — カメラ、背景（空・ぼけた庭・木の天板）、各種スプライトの下ごしらえ */
(function (root) {
  'use strict';
  const F = root.F81;
  const U = F.U;
  const DEG = Math.PI / 180;

  // ------------------------------------------------------------ カメラ（CSS px）
  function Camera() {
    this.elev = 19 * DEG;
    this.dist = 5.4;
    this.target = [0, 0.48, 0];
  }
  Camera.prototype.setup = function (W, H) {
    const portrait = H > W * 1.05;
    this.W = W;
    this.H = H;
    this.portrait = portrait;
    this.unit = Math.min(H * (portrait ? 0.42 : 0.54), W * (portrait ? 0.62 : 0.44));
    const e = this.elev, d = this.dist, t = this.target;
    this.pos = [0, t[1] + d * Math.sin(e), d * Math.cos(e)];
    this.fwd = [0, -Math.sin(e), -Math.cos(e)];
    this.up = [0, Math.cos(e), -Math.sin(e)];
    this.right = [1, 0, 0];
    this.F = this.unit * d;
    this.baseX = W * 0.5;
    this.baseY = H * (portrait ? 0.7 : 0.82);
    // 原点（台の上の松ぼっくりの根元）が baseX, baseY に来るよう中心を決める
    this.cx = this.baseX;
    this.cy = 0;
    const p = this.project(0, 0, 0);
    this.cy = this.baseY - p[1];
  };
  Camera.prototype.project = function (x, y, z) {
    const dx = x - this.pos[0], dy = y - this.pos[1], dz = z - this.pos[2];
    const zc = dx * this.fwd[0] + dy * this.fwd[1] + dz * this.fwd[2];
    const xc = dx * this.right[0] + dy * this.right[1] + dz * this.right[2];
    const yc = dx * this.up[0] + dy * this.up[1] + dz * this.up[2];
    return [this.cx + (this.F * xc) / zc, this.cy - (this.F * yc) / zc, zc];
  };
  // 画面の点から台（y=0）上の点へ
  Camera.prototype.toPlank = function (sx, sy) {
    const a = (sx - this.cx) / this.F, b = (sy - this.cy) / this.F;
    const dx = this.fwd[0] + a * this.right[0] - b * this.up[0];
    const dy = this.fwd[1] + a * this.right[1] - b * this.up[1];
    const dz = this.fwd[2] + a * this.right[2] - b * this.up[2];
    if (dy >= -1e-4) return null;
    const t = -this.pos[1] / dy;
    return [this.pos[0] + t * dx, this.pos[2] + t * dz];
  };
  F.Camera = Camera;

  function canvas(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  }
  F.canvas = canvas;

  // ------------------------------------------------------------ 背景
  const BOARD_W = 1.55; // 板の幅（松ぼっくりの高さ=1）
  const BOARD_Z0 = -0.78; // 板の継ぎ目
  const TABLE_BACK = -2.7;

  F.buildBackground = function (cam, W, H, DPR) {
    const t0 = performance.now();
    const S = Math.min(1, 1300 / Math.max(W, H)); // 背景は CSS 解像度（大きすぎる時は少し縮める）
    const w = Math.round(W * S), h = Math.round(H * S);
    const edge = cam.project(0, 0, TABLE_BACK)[1];
    const yEdge = Math.max(0, Math.floor(edge * S));
    const far = buildFar(cam, W, H, edge);
    const plank = buildPlankData(cam, w, h, S, yEdge);
    const variants = {};
    const glow = buildGlow(W, H);
    const vignette = buildVignette(W, H);
    for (const key of ['A', 'B', 'C']) {
      const c = canvas(w, h);
      const g = c.getContext('2d');
      g.drawImage(key === 'A' ? far.over : far.sun, 0, 0, w, h);
      paintPlank(g, plank, key, w, h, yEdge, cam, S);
      // 日ざしのかすみと周辺の暗さは、あらかじめ焼きこむ（毎フレームの全画面合成を減らす）
      if (key !== 'A') {
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = 0.42;
        g.drawImage(glow, 0, 0, w, h);
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = 1;
      }
      if (key === 'A') {
        // くもり空の雲（左上の日ざしをかくす）
        const cl = buildClouds(W, H);
        g.globalAlpha = 0.9;
        g.drawImage(cl.c, -w * 0.05, -h * 0.04, cl.w * S, cl.h * S);
        g.globalAlpha = 1;
      }
      g.drawImage(vignette, 0, 0, w, h);
      variants[key] = c;
    }
    // 夕方の色（余韻）
    const G = canvas(w, h);
    {
      const g = G.getContext('2d');
      g.drawImage(variants.C, 0, 0);
      g.globalCompositeOperation = 'soft-light';
      g.fillStyle = 'rgba(255,170,90,0.55)';
      g.fillRect(0, 0, w, h);
      g.globalCompositeOperation = 'source-over';
      const rg = g.createRadialGradient(w * 0.06, -h * 0.06, 0, w * 0.06, -h * 0.06, Math.max(w, h) * 0.8);
      rg.addColorStop(0, 'rgba(255,200,130,0.25)');
      rg.addColorStop(1, 'rgba(255,200,130,0)');
      g.fillStyle = rg;
      g.fillRect(0, 0, w, h);
    }
    // 毎フレームは等倍で貼るだけにするため、端末の解像度に一度だけ広げておく
    const up = (src) => {
      const c = canvas(W * DPR, H * DPR);
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(src, 0, 0, c.width, c.height);
      return c;
    };
    return { A: up(variants.A), B: up(variants.B), C: up(variants.C), G: up(G), glow, vignette, edge, ms: performance.now() - t0 };
  };

  // 遠くの庭：とても低い解像度で描いて拡大（自然なぼけ）。玉ボケだけ少し細かく
  function buildFar(cam, W, H, edge) {
    const rnd = U.rng(42);
    const blobs = [];
    for (let i = 0; i < 90; i++) {
      blobs.push({ x: rnd() * W, y: edge - H * (0.02 + Math.pow(rnd(), 0.8) * 0.4), r: H * (0.04 + rnd() * 0.1), l: rnd(), tone: rnd() });
    }
    const trunks = [];
    for (let i = 0; i < 5; i++) trunks.push({ x: W * (0.05 + 0.9 * rnd()), w: W * (0.01 + rnd() * 0.014), top: edge - H * (0.4 + rnd() * 0.4), l: rnd() });
    const bokeh = [];
    for (let i = 0; i < 70; i++) bokeh.push({ x: rnd() * W, y: edge - H * (0.03 + rnd() * 0.45), r: H * (0.01 + rnd() * 0.026), a: 0.12 + rnd() * 0.4 });
    const mk = (sunny) => {
      const k = 14;
      const lo = canvas(Math.ceil(W / k), Math.ceil(H / k));
      const g = lo.getContext('2d');
      g.scale(1 / k, 1 / k);
      const sky = g.createLinearGradient(0, 0, 0, edge);
      if (sunny) {
        sky.addColorStop(0, '#86aed6');
        sky.addColorStop(0.5, '#b8cfe0');
        sky.addColorStop(1, '#d8e0d6');
      } else {
        sky.addColorStop(0, '#a9b2ba');
        sky.addColorStop(0.6, '#bec5c8');
        sky.addColorStop(1, '#c8cdca');
      }
      g.fillStyle = sky;
      g.fillRect(0, 0, W, H);
      if (sunny) {
        const sg = g.createRadialGradient(W * 0.06, -H * 0.06, 0, W * 0.06, -H * 0.06, H * 0.95);
        sg.addColorStop(0, 'rgba(255,247,222,1)');
        sg.addColorStop(0.3, 'rgba(255,238,204,0.42)');
        sg.addColorStop(1, 'rgba(255,238,204,0)');
        g.fillStyle = sg;
        g.fillRect(0, 0, W, H);
      }
      for (const t of trunks) {
        const d = 0.5 + 0.5 * t.l;
        g.fillStyle = sunny ? `rgba(${Math.round(80 * d)},${Math.round(66 * d)},${Math.round(52 * d)},0.75)` : `rgba(${Math.round(66 * d)},${Math.round(64 * d)},${Math.round(60 * d)},0.7)`;
        g.fillRect(t.x - t.w / 2, t.top, t.w, edge - t.top + 10);
      }
      for (const b of blobs) {
        const dark = 0.5 + 0.5 * b.l;
        let col;
        if (sunny) col = `rgba(${Math.round(58 * dark + 34 * b.tone)},${Math.round(92 * dark + 26)},${Math.round(46 * dark + 6)},0.8)`;
        else col = `rgba(${Math.round(64 * dark + 22)},${Math.round(78 * dark + 20)},${Math.round(68 * dark + 14)},0.78)`;
        g.fillStyle = col;
        g.beginPath();
        g.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        g.fill();
      }
      const gr = g.createLinearGradient(0, edge - H * 0.1, 0, edge + 10);
      gr.addColorStop(0, sunny ? 'rgba(96,112,62,0)' : 'rgba(78,86,74,0)');
      gr.addColorStop(1, sunny ? 'rgba(104,116,66,0.95)' : 'rgba(76,82,72,0.95)');
      g.fillStyle = gr;
      g.fillRect(0, edge - H * 0.1, W, H * 0.1 + 14);
      // 中くらいの解像度に広げてから玉ボケ
      const k2 = 4;
      const c = canvas(Math.ceil(W / k2), Math.ceil(H / k2));
      const g2 = c.getContext('2d');
      g2.imageSmoothingQuality = 'high';
      const mid = canvas(Math.ceil(W / 7), Math.ceil(H / 7));
      const gm = mid.getContext('2d');
      gm.imageSmoothingQuality = 'high';
      gm.drawImage(lo, 0, 0, mid.width, mid.height);
      g2.drawImage(mid, 0, 0, c.width, c.height);
      g2.scale(1 / k2, 1 / k2);
      g2.globalCompositeOperation = sunny ? 'lighter' : 'source-over';
      for (const b of bokeh) {
        const rg = g2.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
        if (sunny) {
          rg.addColorStop(0, `rgba(255,242,196,${b.a * 0.45})`);
          rg.addColorStop(0.8, `rgba(255,238,186,${b.a * 0.4})`);
          rg.addColorStop(1, 'rgba(255,238,186,0)');
        } else {
          rg.addColorStop(0, `rgba(215,222,224,${b.a * 0.18})`);
          rg.addColorStop(0.8, `rgba(215,222,224,${b.a * 0.16})`);
          rg.addColorStop(1, 'rgba(215,222,224,0)');
        }
        g2.fillStyle = rg;
        g2.beginPath();
        g2.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        g2.fill();
      }
      g2.globalCompositeOperation = 'source-over';
      return c;
    };
    return { over: mk(false), sun: mk(true) };
  }

  // 木の天板：1画素ごとに木目を計算（共通部分だけ先に作る）
  function buildPlankData(cam, w, h, S, yEdge) {
    const n = w * (h - yEdge);
    const grain = new Float32Array(n); // 木目の濃さ 0..1
    const tone = new Float32Array(n); // 板ごとの色むら
    const seam = new Float32Array(n); // 継ぎ目（0..1）
    const fres = new Float32Array(n); // 視線の浅さ（ぬれた板の映り込み）
    const zrow = new Float32Array(h);
    const nz1 = U.noiseTex(128, 77, [[16, 4, 1], [32, 8, 0.5], [64, 16, 0.25]]);
    const nz2 = U.noiseTex(128, 91, [[128, 2, 1], [64, 2, 0.6]]);
    const brnd = U.rng(5);
    const boardOff = [], boardTone = [];
    for (let i = 0; i < 12; i++) {
      boardOff.push(brnd() * 50);
      boardTone.push(brnd());
    }
    let q = 0;
    for (let y = yEdge; y < h; y++) {
      const sy = (y + 0.5) / S;
      let zr = 0;
      for (let x = 0; x < w; x++, q++) {
        const sx = (x + 0.5) / S;
        const p = cam.toPlank(sx, sy);
        if (!p) {
          grain[q] = 0.5;
          seam[q] = 0;
          fres[q] = 1;
          continue;
        }
        const X = p[0], Z = p[1];
        if (x === (w >> 1)) zr = Z;
        const bz = (Z - BOARD_Z0) / BOARD_W;
        const bi = Math.floor(bz);
        const lw = bz - bi;
        const bidx = ((bi % 12) + 12) % 12;
        const off = boardOff[bidx];
        // 継ぎ目（すき間）
        const gap = 0.018;
        let sm = 0;
        if (lw < gap) sm = 1 - lw / gap;
        else if (lw > 1 - gap) sm = (lw - (1 - gap)) / gap;
        seam[q] = sm;
        // 木目：板の幅方向の位置に、長手方向にゆらぎを加えた年輪
        const warp = U.sample(nz1, 128, X * 3 + off * 7, lw * 20 + off) * 1.6;
        const ring = lw * 9 + warp + Math.sin(X * 0.9 + off) * 0.25;
        const fr = ring - Math.floor(ring);
        const line = Math.pow(1 - Math.abs(fr * 2 - 1), 6);
        const fine = U.sample(nz2, 128, lw * 220 + off * 3, X * 2.2);
        grain[q] = U.clamp(0.55 * line + 0.6 * (fine - 0.5) + 0.25, 0, 1);
        tone[q] = boardTone[bidx] + 0.25 * (U.sample(nz1, 128, X * 0.6 + off, lw * 4) - 0.5);
        // 浅い角度ほど映り込む
        const dx = X - cam.pos[0], dz = Z - cam.pos[2];
        const cosT = cam.pos[1] / Math.sqrt(dx * dx + dz * dz + cam.pos[1] * cam.pos[1]);
        const f1 = 1 - cosT;
        fres[q] = 0.02 + 0.98 * f1 * f1 * f1 * f1 * f1;
      }
      zrow[y] = zr;
    }
    return { grain, tone, seam, fres, zrow, w, h, yEdge };
  }

  function paintPlank(g, P, key, w, h, yEdge, cam, S) {
    const rows = h - yEdge;
    if (rows <= 0) return;
    const img = g.createImageData(w, rows);
    const d = img.data;
    const wet = key === 'A' || key === 'B';
    const sunny = key !== 'A';
    // 線形の色
    const lin = (hx) => U.hexLin(hx);
    const dry = lin('#9c8b77'), dryDark = lin('#6c5a48');
    const wetC = lin('#5a4535'), wetDark = lin('#3a2a20');
    const light = sunny ? [1.32, 1.18, 0.98] : [0.9, 0.93, 0.98];
    const skyRef = sunny ? [0.75, 0.85, 1.0] : [0.85, 0.88, 0.9];
    const lut = U.makeToneLUT(2048, 3);
    const K = 2047 / 3;
    for (let i = 0, q = 0; i < rows * w; i++, q += 4) {
      const gr = P.grain[i], tn = P.tone[i];
      const base = wet ? wetC : dry, dark = wet ? wetDark : dryDark;
      const k = gr;
      let r = base[0] + (dark[0] - base[0]) * k;
      let gg = base[1] + (dark[1] - base[1]) * k;
      let b = base[2] + (dark[2] - base[2]) * k;
      const tt = 0.86 + 0.28 * tn;
      r *= tt * light[0];
      gg *= tt * light[1];
      b *= (0.9 + 0.2 * tn) * light[2];
      // ぬれた板：空の映り込み
      if (wet) {
        const fr = P.fres[i] * (0.9 - 0.4 * gr);
        r += skyRef[0] * fr * 0.9;
        gg += skyRef[1] * fr * 0.9;
        b += skyRef[2] * fr * 0.9;
      }
      const sm = P.seam[i];
      if (sm > 0) {
        const f = 1 - 0.85 * sm;
        r *= f;
        gg *= f;
        b *= f;
      }
      d[q] = lut[r >= 3 ? 2047 : (r * K) | 0];
      d[q + 1] = lut[gg >= 3 ? 2047 : (gg * K) | 0];
      d[q + 2] = lut[b >= 3 ? 2047 : (b * K) | 0];
      d[q + 3] = 255;
    }
    // 天板の奥の縁はなじませる
    const tmp = canvas(w, rows);
    tmp.getContext('2d').putImageData(img, 0, 0);
    // 被写界深度：ピントは松ぼっくりの位置（Z=0）。奥と手前をぼかす
    const blur = canvas(Math.ceil(w / 5), Math.ceil(rows / 5));
    const bg = blur.getContext('2d');
    bg.imageSmoothingQuality = 'high';
    bg.drawImage(tmp, 0, 0, blur.width, blur.height);
    const blur2 = canvas(Math.ceil(w / 12), Math.ceil(rows / 12));
    blur2.getContext('2d').drawImage(blur, 0, 0, blur2.width, blur2.height);
    g.drawImage(tmp, 0, yEdge);
    const mix = (src, amtFn) => {
      const m = canvas(w, rows);
      const mg = m.getContext('2d');
      mg.drawImage(src, 0, 0, w, rows);
      mg.globalCompositeOperation = 'destination-in';
      const lg = mg.createLinearGradient(0, 0, 0, rows);
      const steps = 24;
      for (let s = 0; s <= steps; s++) {
        const yy = Math.min(h - 1, yEdge + Math.round((s / steps) * (rows - 1)));
        lg.addColorStop(s / steps, `rgba(0,0,0,${U.clamp(amtFn(P.zrow[yy]), 0, 1).toFixed(3)})`);
      }
      mg.fillStyle = lg;
      mg.fillRect(0, 0, w, rows);
      g.drawImage(m, 0, yEdge);
    };
    mix(blur, (z) => U.smooth(0.35, 1.2, Math.abs(z)) * (z < 0 ? 1 : 0.9));
    mix(blur2, (z) => U.smooth(1.4, 2.6, -z) + U.smooth(1.6, 3.2, z));
    // 奥の縁：板の厚みと向こう側への移り変わり
    const eg = g.createLinearGradient(0, yEdge - 6 * S, 0, yEdge + 14 * S);
    eg.addColorStop(0, 'rgba(40,36,30,0)');
    eg.addColorStop(0.45, sunny ? 'rgba(70,56,42,0.55)' : 'rgba(46,42,38,0.6)');
    eg.addColorStop(1, 'rgba(40,36,30,0)');
    g.fillStyle = eg;
    g.fillRect(0, yEdge - 6 * S, w, 20 * S);
    // 光：晴れは左上から暖かく
    if (sunny) {
      const lg = g.createRadialGradient(w * 0.15, yEdge, 0, w * 0.15, yEdge, w * 0.9);
      lg.addColorStop(0, 'rgba(255,230,180,0.16)');
      lg.addColorStop(1, 'rgba(255,230,180,0)');
      g.fillStyle = lg;
      g.fillRect(0, yEdge, w, rows);
    }
  }

  function buildGlow(W, H) {
    const k = 4;
    const c = canvas(W / k, H / k);
    const g = c.getContext('2d');
    g.scale(1 / k, 1 / k);
    const sx = W * 0.07, sy = -H * 0.06;
    const rg = g.createRadialGradient(sx, sy, 0, sx, sy, Math.max(W, H) * 0.75);
    rg.addColorStop(0, 'rgba(255,248,225,0.9)');
    rg.addColorStop(0.08, 'rgba(255,240,200,0.55)');
    rg.addColorStop(0.3, 'rgba(255,220,160,0.16)');
    rg.addColorStop(1, 'rgba(255,210,150,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, W, H);
    // 光の筋
    const rnd = U.rng(3);
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 9; i++) {
      const a = (20 + rnd() * 55) * DEG;
      const wd = (1.5 + rnd() * 3.5) * DEG;
      const len = Math.max(W, H) * (0.8 + rnd() * 0.5);
      const lg = g.createLinearGradient(sx, sy, sx + Math.cos(a) * len, sy + Math.sin(a) * len);
      const al = 0.05 + rnd() * 0.07;
      lg.addColorStop(0, `rgba(255,240,200,${al})`);
      lg.addColorStop(1, 'rgba(255,240,200,0)');
      g.fillStyle = lg;
      g.beginPath();
      g.moveTo(sx, sy);
      g.lineTo(sx + Math.cos(a - wd) * len, sy + Math.sin(a - wd) * len);
      g.lineTo(sx + Math.cos(a + wd) * len, sy + Math.sin(a + wd) * len);
      g.closePath();
      g.fill();
    }
    return c;
  }

  function buildVignette(W, H) {
    const k = 4;
    const c = canvas(W / k, H / k);
    const g = c.getContext('2d');
    g.scale(1 / k, 1 / k);
    const rg = g.createRadialGradient(W / 2, H * 0.55, Math.min(W, H) * 0.35, W / 2, H * 0.55, Math.hypot(W, H) * 0.62);
    rg.addColorStop(0, 'rgba(20,14,8,0)');
    rg.addColorStop(1, 'rgba(20,14,8,0.42)');
    g.fillStyle = rg;
    g.fillRect(0, 0, W, H);
    return c;
  }

  // 雲：やわらかい塊を低解像度で
  function buildClouds(W, H) {
    const k = 5;
    const cw = W * 0.75, ch = H * 0.42;
    const c = canvas(cw / k, ch / k);
    const g = c.getContext('2d');
    g.scale(1 / k, 1 / k);
    const rnd = U.rng(19);
    for (let i = 0; i < 46; i++) {
      const x = cw * (0.08 + 0.84 * rnd()), y = ch * (0.15 + 0.6 * rnd() * rnd());
      const r = ch * (0.1 + 0.2 * rnd());
      const rg = g.createRadialGradient(x, y - r * 0.2, 0, x, y, r);
      const sh = 0.86 + 0.12 * rnd();
      rg.addColorStop(0, `rgba(${Math.round(222 * sh)},${Math.round(226 * sh)},${Math.round(230 * sh)},0.9)`);
      rg.addColorStop(0.7, `rgba(${Math.round(190 * sh)},${Math.round(196 * sh)},${Math.round(202 * sh)},0.55)`);
      rg.addColorStop(1, 'rgba(180,186,192,0)');
      g.fillStyle = rg;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    return { c, w: cw, h: ch };
  }

  // ------------------------------------------------------------ 種（翼つき）のスプライト
  // 横向き：左端に種、右へ翼が伸びる。基準長 L px
  F.buildSeedSprite = function (L, variant) {
    const pad = Math.ceil(L * 0.06);
    const w = Math.ceil(L + pad * 2), h = Math.ceil(L * 0.42 + pad * 2);
    const c = canvas(w, h);
    const g = c.getContext('2d');
    const rnd = U.rng(100 + variant * 7);
    const x0 = pad, cy = h / 2;
    const seedL = L * 0.27, seedW = L * 0.15;
    const sx = x0 + seedL * 0.5, sy = cy + L * 0.01;
    // 翼：種を包むように始まり、上の縁はほぼまっすぐ、下はふくらんで、先は斜めに丸い
    const wing = new Path2D();
    const tipX = x0 + L, topY = cy - L * 0.1;
    wing.moveTo(x0 + seedL * 0.15, sy - seedW * 0.45);
    wing.bezierCurveTo(x0 + L * 0.35, topY - L * 0.01, x0 + L * 0.7, topY - L * 0.03, tipX - L * 0.05, topY + L * 0.0);
    wing.bezierCurveTo(tipX + L * 0.01, topY + L * 0.03, tipX - L * 0.005, topY + L * 0.12, tipX - L * 0.08, topY + L * 0.2);
    wing.bezierCurveTo(x0 + L * 0.62, cy + L * 0.2, x0 + L * 0.38, cy + L * 0.14, x0 + seedL * 0.6, sy + seedW * 0.5);
    wing.bezierCurveTo(x0 + seedL * 0.1, sy + seedW * 0.45, x0, sy, x0 + seedL * 0.15, sy - seedW * 0.45);
    wing.closePath();
    const tone = variant ? [176, 128, 78] : [190, 142, 88];
    const wg = g.createLinearGradient(x0, 0, x0 + L, 0);
    wg.addColorStop(0, `rgba(${tone[0] - 50},${tone[1] - 46},${tone[2] - 34},0.96)`);
    wg.addColorStop(0.35, `rgba(${tone[0]},${tone[1]},${tone[2]},0.86)`);
    wg.addColorStop(1, `rgba(${tone[0] + 28},${tone[1] + 26},${tone[2] + 18},0.72)`);
    g.fillStyle = wg;
    g.fill(wing);
    g.save();
    g.clip(wing);
    // 縦すじ（翼の付け根から先へ流れる）
    g.lineWidth = Math.max(0.6, L * 0.005);
    for (let i = 0; i < 22; i++) {
      const f = i / 21;
      g.strokeStyle = `rgba(110,70,36,${0.1 + 0.16 * rnd()})`;
      g.beginPath();
      const y0 = sy + (f - 0.5) * seedW * 0.8;
      const y1 = topY + f * L * 0.2;
      g.moveTo(x0 + seedL * 0.4, y0);
      g.quadraticCurveTo(x0 + L * 0.55, (y0 + y1) / 2 + L * 0.01, tipX, y1);
      g.stroke();
    }
    // 上の縁（前縁）は濃く厚い
    const eg = g.createLinearGradient(0, topY - L * 0.02, 0, topY + L * 0.05);
    eg.addColorStop(0, 'rgba(96,58,28,0.55)');
    eg.addColorStop(1, 'rgba(96,58,28,0)');
    g.fillStyle = eg;
    g.fillRect(x0, topY - L * 0.03, L, L * 0.08);
    // 先のほうは光を通して明るい
    const lg = g.createRadialGradient(tipX - L * 0.2, cy, 0, tipX - L * 0.2, cy, L * 0.3);
    lg.addColorStop(0, 'rgba(255,232,190,0.22)');
    lg.addColorStop(1, 'rgba(255,232,190,0)');
    g.fillStyle = lg;
    g.fillRect(x0, 0, w, h);
    g.restore();
    g.strokeStyle = 'rgba(110,70,36,0.5)';
    g.lineWidth = Math.max(0.7, L * 0.007);
    g.stroke(wing);
    // 種の本体（翼の膜に半分包まれている）
    g.save();
    g.translate(sx, sy);
    g.rotate(-0.05);
    const sg = g.createRadialGradient(-seedL * 0.12, -seedW * 0.18, 0, 0, 0, seedL * 0.6);
    sg.addColorStop(0, variant ? '#6f5644' : '#7a604b');
    sg.addColorStop(0.55, '#4c392b');
    sg.addColorStop(1, '#2e2219');
    g.fillStyle = sg;
    g.beginPath();
    g.ellipse(0, 0, seedL * 0.5, seedW * 0.5, 0, 0, Math.PI * 2);
    g.fill();
    for (let i = 0; i < 10; i++) {
      g.fillStyle = `rgba(${rnd() < 0.5 ? '28,20,14' : '128,108,86'},${0.14 + rnd() * 0.18})`;
      g.beginPath();
      g.ellipse((rnd() - 0.5) * seedL * 0.7, (rnd() - 0.5) * seedW * 0.5, seedL * (0.04 + rnd() * 0.07), seedW * (0.05 + rnd() * 0.08), rnd() * 3, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = 'rgba(255,240,220,0.22)';
    g.beginPath();
    g.ellipse(-seedL * 0.12, -seedW * 0.18, seedL * 0.2, seedW * 0.1, -0.1, 0, Math.PI * 2);
    g.fill();
    // 膜がかぶさる
    g.fillStyle = `rgba(${tone[0]},${tone[1]},${tone[2]},0.28)`;
    g.beginPath();
    g.ellipse(seedL * 0.18, seedW * 0.05, seedL * 0.34, seedW * 0.42, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
    return { c, w, h, ox: sx, oy: sy, L };
  };

  // ------------------------------------------------------------ 手前のぼけた松の枝
  F.buildBranch = function (size) {
    const k = 3;
    const w = size, h = size * 0.8;
    const c = canvas(w / k, h / k);
    const g = c.getContext('2d');
    g.scale(1 / k, 1 / k);
    const rnd = U.rng(8);
    g.lineCap = 'round';
    // 枝（右上から左下へ）
    const bx0 = w * 1.05, by0 = -h * 0.05, bx1 = w * 0.25, by1 = h * 0.55;
    g.strokeStyle = 'rgba(52,38,28,0.95)';
    g.lineWidth = size * 0.03;
    g.beginPath();
    g.moveTo(bx0, by0);
    g.quadraticCurveTo(w * 0.6, h * 0.12, bx1, by1);
    g.stroke();
    // 針葉（2本ずつ）
    for (let i = 0; i < 260; i++) {
      const t = rnd();
      const x = (1 - t) * (1 - t) * bx0 + 2 * (1 - t) * t * w * 0.6 + t * t * bx1;
      const y = (1 - t) * (1 - t) * by0 + 2 * (1 - t) * t * h * 0.12 + t * t * by1;
      const a = -Math.PI * 0.75 + (rnd() - 0.5) * 2.6 + (rnd() < 0.5 ? Math.PI : 0) * 0.6;
      const len = size * (0.16 + rnd() * 0.12) * (0.6 + 0.4 * (1 - t));
      const sh = 0.5 + rnd() * 0.5;
      g.strokeStyle = `rgba(${Math.round(30 + 25 * sh)},${Math.round(52 + 40 * sh)},${Math.round(30 + 18 * sh)},0.9)`;
      g.lineWidth = size * 0.007;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + Math.cos(a) * len * 0.5 + len * 0.05, y + Math.sin(a) * len * 0.5, x + Math.cos(a) * len, y + Math.sin(a) * len);
      g.stroke();
    }
    return { c, w, h };
  };

  // ------------------------------------------------------------ じょうろ（ブリキ）
  F.buildCan = function (S) {
    const w = S * 1.6, h = S * 1.15;
    const c = canvas(w, h);
    const g = c.getContext('2d');
    const bx = S * 0.45, by = S * 0.3, bw = S * 0.78, bh = S * 0.72;
    // 注ぎ口
    g.save();
    const sp = g.createLinearGradient(bx, 0, w, 0);
    sp.addColorStop(0, '#8fa3ad');
    sp.addColorStop(1, '#c9d6dc');
    g.fillStyle = sp;
    g.beginPath();
    g.moveTo(bx + bw * 0.1, by + bh * 0.75);
    g.lineTo(w - S * 0.28, by - S * 0.06);
    g.lineTo(w - S * 0.22, by + S * 0.02);
    g.lineTo(bx + bw * 0.1, by + bh * 0.92);
    g.closePath();
    g.fill();
    // はす口
    g.translate(w - S * 0.2, by - S * 0.04);
    g.rotate(-0.75);
    const rg = g.createLinearGradient(-S * 0.1, 0, S * 0.1, 0);
    rg.addColorStop(0, '#9fb2bb');
    rg.addColorStop(1, '#e0e9ed');
    g.fillStyle = rg;
    g.beginPath();
    g.ellipse(0, 0, S * 0.09, S * 0.13, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(70,84,92,0.6)';
    for (let i = 0; i < 7; i++) {
      g.beginPath();
      g.arc(Math.cos(i) * S * 0.04, Math.sin(i * 1.7) * S * 0.07, S * 0.008, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
    // 取っ手
    g.strokeStyle = '#7f939c';
    g.lineWidth = S * 0.06;
    g.beginPath();
    g.moveTo(bx + bw * 0.05, by + bh * 0.1);
    g.bezierCurveTo(bx - S * 0.32, by + bh * 0.05, bx - S * 0.3, by + bh * 0.85, bx + bw * 0.05, by + bh * 0.75);
    g.stroke();
    g.beginPath();
    g.moveTo(bx + bw * 0.2, by - S * 0.02);
    g.bezierCurveTo(bx + bw * 0.3, by - S * 0.28, bx + bw * 0.75, by - S * 0.28, bx + bw * 0.85, by - S * 0.02);
    g.stroke();
    // 胴
    const body = g.createLinearGradient(bx, 0, bx + bw, 0);
    body.addColorStop(0, '#6f8792');
    body.addColorStop(0.3, '#c5d3d9');
    body.addColorStop(0.45, '#e9f0f2');
    body.addColorStop(0.7, '#9fb1b9');
    body.addColorStop(1, '#5f747e');
    g.fillStyle = body;
    g.beginPath();
    g.moveTo(bx, by);
    g.lineTo(bx + bw, by);
    g.lineTo(bx + bw * 0.97, by + bh);
    g.lineTo(bx + bw * 0.03, by + bh);
    g.closePath();
    g.fill();
    g.fillStyle = 'rgba(60,74,82,0.35)';
    g.fillRect(bx, by + bh * 0.08, bw, S * 0.03);
    g.fillRect(bx + bw * 0.02, by + bh * 0.9, bw * 0.96, S * 0.03);
    // 口のふち
    g.fillStyle = '#b8c7ce';
    g.beginPath();
    g.ellipse(bx + bw / 2, by, bw / 2, S * 0.07, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#4e5f68';
    g.beginPath();
    g.ellipse(bx + bw / 2, by, bw / 2 - S * 0.04, S * 0.045, 0, 0, Math.PI * 2);
    g.fill();
    return { c, w, h, spout: [w - S * 0.2, by - S * 0.04], base: [bx + bw / 2, by + bh] };
  };
})(this);
