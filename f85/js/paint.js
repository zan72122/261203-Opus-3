'use strict';
// 地面・木・雲・空パノラマの絵づくり（すべて Canvas 2D で手続き生成）
(function () {
  const U = F85.U, W = F85.W;
  const P = {};
  F85.P = P;

  // ---------- 草のタイル ----------
  function grassTile() {
    const N = 256;
    const c = U.canvas(N, N), g = c.getContext('2d');
    const img = g.createImageData(N, N), d = img.data;
    const n1 = U.makeNoise(11, 16), n2 = U.makeNoise(12, 32), n3 = U.makeNoise(13, 128), n4 = U.makeNoise(14, 8);
    const dark = U.hex('#4a6131'), mid = U.hex('#647a3f'), lite = U.hex('#879a55'), dry = U.hex('#a19c68');
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const a = n1((x / N) * 16, (y / N) * 16) * 0.5 + n2((x / N) * 32, (y / N) * 32) * 0.3 + n3((x / N) * 128, (y / N) * 128) * 0.35;
        const aa = 0.5 + (a - 0.55) * 0.75;
        let col = aa < 0.5 ? U.mixc(dark, mid, aa / 0.5) : U.mixc(mid, lite, (aa - 0.5) / 0.5);
        const dd = n4((x / N) * 8, (y / N) * 8);
        col = U.mixc(col, dry, Math.max(0, dd - 0.5) * 0.25);
        const i = (y * N + x) * 4;
        d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  // ---------- 木の冠（球）スプライト ----------
  // light: 画面上の光の方向（x右, y下, z手前）
  const TREE_COLS = ['#4a6b2a', '#557a30', '#3f5f28', '#5f7f35', '#6b8a3a', '#47652f'];
  function sphereSprite(hex, light, seed) {
    const N = 96, c = U.canvas(N, N), g = c.getContext('2d');
    const img = g.createImageData(N, N), d = img.data;
    const base = U.hex(hex);
    const nz = U.makeNoise(seed, 32), nz2 = U.makeNoise(seed + 7, 32);
    const L = light, ll = Math.hypot(L[0], L[1], L[2]);
    const lx = L[0] / ll, ly = L[1] / ll, lz = L[2] / ll;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const px = (x + 0.5) / N * 2 - 1, py = (y + 0.5) / N * 2 - 1;
        const r = Math.hypot(px, py);
        const ang = Math.atan2(py, px);
        const edge = 0.8 + 0.16 * nz(Math.cos(ang) * 3 + 5, Math.sin(ang) * 3 + 5) + 0.08 * nz2(px * 7, py * 7);
        if (r > edge + 0.04) continue;
        const rr = Math.min(0.999, r / edge);
        const nzv = Math.sqrt(1 - rr * rr);
        const cl = nz(px * 6 + 10, py * 6 + 10), cl2 = nz2(px * 14, py * 14);
        // 葉の房：法線を揺らす
        const bx = px / edge + (cl - 0.5) * 0.5, by = py / edge + (cl2 - 0.5) * 0.5;
        let dif = bx * lx + by * ly + nzv * lz;
        dif = Math.max(0, dif);
        let sh = 0.38 + 0.75 * dif;
        sh *= 0.82 + 0.35 * cl2;
        if (cl > 0.7) sh *= 0.8;
        const col = [base[0] * sh, base[1] * sh * 1.02, base[2] * sh * 0.95];
        const a = U.smooth(edge + 0.04, edge - 0.03, r);
        const i = (y * N + x) * 4;
        d[i] = Math.min(255, col[0]); d[i + 1] = Math.min(255, col[1]); d[i + 2] = Math.min(255, col[2]);
        d[i + 3] = 255 * a;
      }
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  // ---------- 雨雲スプライト（上から見た雲） ----------
  function cloudSprite(seed, dark) {
    const N = 320, c = U.canvas(N, N), g = c.getContext('2d');
    const r = U.rng(seed);
    for (let k = 0; k < 46; k++) {
      const a = r() * Math.PI * 2, d = Math.pow(r(), 0.7) * N * 0.3;
      const x = N / 2 + Math.cos(a) * d, y = N / 2 + Math.sin(a) * d * 0.8;
      const rad = N * (0.08 + r() * 0.12);
      const gr = g.createRadialGradient(x - rad * 0.2, y - rad * 0.25, 0, x, y, rad);
      const lite = dark ? [200, 205, 212] : [252, 252, 255];
      const sh = dark ? [120, 128, 140] : [205, 214, 228];
      gr.addColorStop(0, U.css(lite, 0.5));
      gr.addColorStop(0.55, U.css(U.mixc(lite, sh, 0.5), 0.32));
      gr.addColorStop(1, U.css(sh, 0));
      g.fillStyle = gr;
      g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
    }
    return c;
  }

  // ---------- 空パノラマ（仰角0〜90°） ----------
  P.PW = 2048; P.PH = 1024;
  P.PK = P.PH / (Math.PI / 2); // 1ラジアンあたりのピクセル
  function skyPano() {
    const PW = P.PW, PH = P.PH;
    const c = U.canvas(PW, PH), g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, PH);
    const ys = (deg) => 1 - deg / 90;
    gr.addColorStop(0, '#2c64b4');
    gr.addColorStop(ys(60), '#3f7ccb');
    gr.addColorStop(ys(30), '#6ea2db');
    gr.addColorStop(ys(12), '#9cc3e8');
    gr.addColorStop(ys(4), '#c3dbef');
    gr.addColorStop(1, '#dfe9ef');
    g.fillStyle = gr;
    g.fillRect(0, 0, PW, PH);
    // 積雲：高度一定の雲を投影して描く
    const r = U.rng(4242);
    const clouds = [];
    for (let k = 0; k < 46; k++) {
      const dist = 0.5 + Math.pow(r(), 0.9) * 13; // 雲の高さを1とした水平距離
      clouds.push({ dist, u: r() * PW, sz: 0.55 + r() * 0.8, seed: (r() * 1e6) | 0 });
    }
    // 真上近くの雲（上から見た湖にも映るように）
    for (let k = 0; k < 7; k++) clouds.push({ dist: 0.12 + r() * 0.4, u: r() * PW, sz: 0.3 + r() * 0.3, seed: (r() * 1e6) | 0 });
    clouds.sort((a, b) => b.dist - a.dist);
    const tmpC = U.canvas(512, 256), tg = tmpC.getContext('2d');
    for (const cl of clouds) {
      const el = Math.atan(1 / cl.dist);
      const y0 = PH * (1 - el / (Math.PI / 2));
      const scale = (P.PK / Math.hypot(1, cl.dist)) * cl.sz; // 世界1単位→px
      const squash = 0.35 + 0.65 * Math.sin(el);
      // 小さく描いてから拡大すると、ふちがやわらかくなる
      const bw = scale * 5.2, bh = scale * 2.4 * squash + 4;
      const ds = Math.min(0.42, 510 / bw, 254 / bh);
      const cw = Math.min(512, Math.ceil(bw * ds)), ch = Math.min(256, Math.ceil(bh * ds));
      tg.setTransform(1, 0, 0, 1, 0, 0);
      tg.clearRect(0, 0, cw + 2, ch + 2);
      tg.setTransform(ds, 0, 0, ds, 0, 0);
      drawCumulus(tg, bw / 2, bh - scale * 0.5 * squash - 2, scale, squash, cl.seed, 1e9, U.smooth(0.25, 1.0, el));
      for (const off of [-PW, 0, PW]) {
        const x = cl.u + off - bw / 2;
        if (x + bw < 0 || x > PW) continue;
        g.drawImage(tmpC, 0, 0, cw, ch, x, y0 - bh + scale * 0.5 * squash + 2, bw, bh);
      }
    }
    // 地平近くの薄いすじ雲
    for (let k = 0; k < 14; k++) {
      const el = (1.5 + r() * 7) * Math.PI / 180;
      const y = PH * (1 - el / (Math.PI / 2));
      const x = r() * PW, ww = 120 + r() * 260, hh = 3 + r() * 5;
      for (const off of [-PW, 0, PW]) {
        const gr = g.createRadialGradient(x + off, y, 0, x + off, y, ww);
        gr.addColorStop(0, 'rgba(250,250,255,0.35)');
        gr.addColorStop(1, 'rgba(250,250,255,0)');
        g.fillStyle = gr;
        g.save(); g.translate(x + off, y); g.scale(1, hh / ww); g.translate(-(x + off), -y);
        g.beginPath(); g.arc(x + off, y, ww, 0, Math.PI * 2); g.fill();
        g.restore();
      }
    }
    // 遠い山なみと森の帯（地平線）
    const rm = U.rng(77);
    for (let layer = 0; layer < 2; layer++) {
      g.beginPath();
      g.moveTo(0, PH);
      const amp = layer === 0 ? 26 : 12, base = layer === 0 ? 8 : 3;
      let ph = rm() * 10;
      for (let x = 0; x <= PW; x += 8) {
        const t = (x / PW) * Math.PI * 2;
        const h = base + amp * (0.5 + 0.3 * Math.sin(t * 3 + ph) + 0.15 * Math.sin(t * 7 + ph * 2) + 0.06 * Math.sin(t * 19));
        g.lineTo(x, PH - h);
      }
      g.lineTo(PW, PH); g.closePath();
      g.fillStyle = layer === 0 ? 'rgba(140,165,185,0.75)' : 'rgba(95,125,110,0.8)';
      g.fill();
    }
    // 地平のかすみ
    const hz = g.createLinearGradient(0, PH - 60, 0, PH);
    hz.addColorStop(0, 'rgba(223,233,239,0)');
    hz.addColorStop(1, 'rgba(223,233,239,0.55)');
    g.fillStyle = hz;
    g.fillRect(0, PH - 60, PW, 60);
    return c;
  }

  // ふわっとした積雲：やわらかい玉をたくさん重ねる（上は白く、下は青灰色）
  function drawCumulus(g, u, y0, sc, squash, seed, PW, lit) {
    const r = U.rng(seed);
    const w = (2.2 + r() * 2.2) * sc, hgt = (0.7 + r() * 0.9) * sc;
    const puffs = [];
    const m = 26 + ((r() * 18) | 0);
    for (let k = 0; k < m; k++) {
      const t = r() * 2 - 1;
      const env = Math.sqrt(Math.max(0, 1 - t * t));
      const py = -Math.pow(r(), 0.8) * hgt * env;
      const rad = (0.12 + r() * 0.17) * sc * (0.55 + 0.45 * env);
      puffs.push([t * w * 0.5, py, rad]);
    }
    puffs.sort((a, b) => a[1] - b[1]);
    for (const off of [-PW, 0, PW]) {
      const cx = u + off;
      if (cx + w < -50 || cx - w > PW + 50) continue;
      // 雲底の影
      for (let k = puffs.length - 1; k >= 0; k--) {
        const [px, py, rad] = puffs[k];
        const x = cx + px, y = y0 + py * squash + rad * 0.35 * squash;
        const gr = g.createRadialGradient(x, y, 0, x, y, rad * 1.1);
        gr.addColorStop(0, `rgba(${150 + 30 * lit | 0},${162 + 28 * lit | 0},${186 + 20 * lit | 0},0.55)`);
        gr.addColorStop(1, 'rgba(160,172,195,0)');
        g.fillStyle = gr;
        g.beginPath(); g.ellipse(x, y, rad * 1.1, rad * 1.1 * squash, 0, 0, Math.PI * 2); g.fill();
      }
      // 光の当たるふくらみ
      for (const [px, py, rad] of puffs) {
        const x = cx + px, y = y0 + py * squash - rad * 0.15 * squash;
        const hgtN = U.clamp(-py / (hgt + 1e-6), 0, 1);
        const wv = 225 + 30 * hgtN;
        const gr = g.createRadialGradient(x - rad * 0.15, y - rad * 0.3 * squash, 0, x, y, rad);
        gr.addColorStop(0, `rgba(${wv | 0},${wv | 0},${Math.min(255, wv + 6) | 0},0.9)`);
        gr.addColorStop(0.6, `rgba(${wv - 12 | 0},${wv - 8 | 0},${wv | 0},0.55)`);
        gr.addColorStop(1, `rgba(${wv - 25 | 0},${wv - 18 | 0},${wv - 5 | 0},0)`);
        g.fillStyle = gr;
        g.beginPath(); g.ellipse(x, y, rad, rad * squash, 0, 0, Math.PI * 2); g.fill();
      }
    }
  }

  // ポプラ（横から見た細長い木）
  function poplarSprite(hex, seed) {
    const Wd = 40, Ht = 128, c = U.canvas(Wd, Ht), g = c.getContext('2d');
    const img = g.createImageData(Wd, Ht), d = img.data;
    const base = U.hex(hex);
    const nz = U.makeNoise(seed, 32), nz2 = U.makeNoise(seed + 3, 32);
    for (let y = 0; y < Ht; y++) {
      const t = y / Ht; // 0=上
      const half = 0.5 * Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.92) * (0.75 + 0.25 * t);
      for (let x = 0; x < Wd; x++) {
        const px = (x + 0.5) / Wd - 0.5;
        const edge = half * (0.85 + 0.3 * nz(t * 12, 3.1 + px));
        const r = Math.abs(px) / Math.max(0.01, edge);
        if (r > 1.05) continue;
        const cl = nz2(x * 0.5, y * 0.35);
        let sh = 0.55 + 0.45 * (-px * 1.2 + 0.4) + 0.25 * (cl - 0.5);
        sh *= 0.9 + 0.2 * (1 - t);
        const i = (y * Wd + x) * 4;
        d[i] = base[0] * sh; d[i + 1] = base[1] * sh; d[i + 2] = base[2] * sh * 0.95;
        d[i + 3] = 255 * U.smooth(1.05, 0.9, r);
      }
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  P.init = function () {
    P.poplar = TREE_COLS.map((h, i) => poplarSprite(h, 700 + i));
    P.grass = grassTile();
    P.treeTop = TREE_COLS.map((h, i) => sphereSprite(h, [-0.55, 0.45, 0.75], 300 + i));
    P.treeSide = TREE_COLS.map((h, i) => sphereSprite(h, [-0.25, -0.75, 0.65], 300 + i));
    P.clouds = [cloudSprite(5, true), cloudSprite(6, true), cloudSprite(7, true)];
    P.pano = skyPano();
  };

  // ---------- 地面を描く ----------
  // tf: {k, ox, oy}  world→canvas = (X-ox)*k
  P.paintGround = function (g, tf, wpx, hpx, opt) {
    const k = tf.k;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#66813f';
    g.fillRect(0, 0, wpx, hpx);
    g.setTransform(k, 0, 0, k, -tf.ox * k, -tf.oy * k);
    const x0 = tf.ox, y0 = tf.oy, x1 = tf.ox + wpx / k, y1 = tf.oy + hpx / k;
    const pat = g.createPattern(P.grass, 'repeat');
    if (pat.setTransform) pat.setTransform(new DOMMatrix().scale(0.55));
    // 畑
    for (const f of W.fields) {
      if (f.cx < x0 - 400 || f.cx > x1 + 400 || f.cy < y0 - 400 || f.cy > y1 + 400) continue;
      g.beginPath();
      g.moveTo(f.pts[0][0], f.pts[0][1]);
      for (let i = 1; i < 4; i++) g.lineTo(f.pts[i][0], f.pts[i][1]);
      g.closePath();
      g.fillStyle = f.col;
      g.fill();
      if (k * f.sp > 2.2) {
        g.save();
        g.clip();
        g.strokeStyle = f.sh < 0.5 ? 'rgba(40,50,20,0.13)' : 'rgba(255,250,210,0.10)';
        g.lineWidth = f.sp * 0.45;
        const ca = Math.cos(f.st), sa = Math.sin(f.st);
        g.beginPath();
        for (let d = -260; d <= 260; d += f.sp) {
          g.moveTo(f.cx + -sa * d - ca * 300, f.cy + ca * d - sa * 300);
          g.lineTo(f.cx + -sa * d + ca * 300, f.cy + ca * d + sa * 300);
        }
        g.stroke();
        g.restore();
      }
    }
    // 畑の上に草の質感を薄く
    g.globalAlpha = 0.28;
    g.fillStyle = pat;
    g.fillRect(x0, y0, x1 - x0, y1 - y0);
    g.globalAlpha = 1;
    // 氾濫原の草地（川に沿った帯）
    g.lineJoin = 'round'; g.lineCap = 'round';
    const paths = opt && opt.far ? [W.base, W.far, W.far2] : [W.base];
    const widths = [[720, 0.35], [680, 0.6], [640, 1]];
    for (const [wd, a] of widths) {
      g.globalAlpha = a;
      g.strokeStyle = pat;
      g.lineWidth = wd;
      for (const p of paths) strokePath(g, p, 0, p.n - 1, 3);
    }
    g.globalAlpha = 1;
    const pat2 = g.createPattern(P.grass, 'repeat');
    if (pat2.setTransform) {
      pat2.setTransform(new DOMMatrix().rotate(37).scale(1.37));
      g.globalAlpha = 0.33;
      g.strokeStyle = pat2;
      g.lineWidth = 660;
      for (const p of paths) strokePath(g, p, 0, p.n - 1, 3);
      g.globalAlpha = 1;
    }
    // 大きなムラ
    const r = U.rng(9);
    const b = W.base;
    for (let k2 = 0; k2 < 420; k2++) {
      const i = (r() * b.n) | 0;
      const a = r() * Math.PI * 2, d = 40 + r() * 290;
      const x = b.x[i] + Math.cos(a) * d, y = b.y[i] + Math.sin(a) * d;
      const rad = 25 + r() * 110;
      if (x + rad < x0 || x - rad > x1 || y + rad < y0 || y - rad > y1) continue;
      if (W.riverDist(x, y) > 330) continue;
      const t = r();
      const col = t < 0.4 ? [120, 145, 70] : t < 0.75 ? [55, 80, 35] : [150, 150, 90];
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, U.css(col, 0.16 + r() * 0.1));
      gr.addColorStop(1, U.css(col, 0));
      g.fillStyle = gr;
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    // 昔の流れのあと
    g.strokeStyle = 'rgba(45,70,30,0.13)';
    g.lineWidth = 42;
    for (const s of W.scars) strokePath(g, s, 0, s.n - 1, 1);
    g.strokeStyle = 'rgba(45,70,30,0.10)';
    g.lineWidth = 22;
    for (const s of W.scars) strokePath(g, s, 0, s.n - 1, 1);
    // 川ぞいの湿った濃い草
    const rw = U.rng(19);
    for (let i = 0; i < b.n; i += 3) {
      for (const sd of [-1, 1]) {
        if (rw() < 0.35) continue;
        const o = sd * (W.W0 / 2 + 4 + rw() * 40);
        const x = b.x[i] + b.nx[i] * o, y = b.y[i] + b.ny[i] * o;
        if (x < x0 - 60 || x > x1 + 60 || y < y0 - 60 || y > y1 + 60) continue;
        const rad = 10 + rw() * 26;
        const dark = rw() < 0.7;
        const gr = g.createRadialGradient(x, y, 0, x, y, rad);
        const col = dark ? [42, 64, 26] : [118, 128, 70];
        gr.addColorStop(0, U.css(col, dark ? 0.28 : 0.2));
        gr.addColorStop(1, U.css(col, 0));
        g.fillStyle = gr;
        g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
      }
    }
    if (opt && opt.far) {
      for (const p of [W.far, W.far2]) {
        g.strokeStyle = 'rgba(48,70,28,0.3)';
        g.lineWidth = W.W0 + 70;
        strokePath(g, p, 0, p.n - 1, 1);
      }
    }
    // 野の花（ごく小さな点）
    if (k > 0.8) {
      const rf = U.rng(31);
      for (let q = 0; q < 2600; q++) {
        const i = (rf() * b.n) | 0;
        const a = rf() * Math.PI * 2, d = 45 + rf() * 260;
        const x = b.x[i] + Math.cos(a) * d, y = b.y[i] + Math.sin(a) * d;
        if (x < x0 || x > x1 || y < y0 || y > y1) continue;
        g.fillStyle = rf() < 0.6 ? 'rgba(250,250,240,0.55)' : 'rgba(240,215,90,0.55)';
        g.fillRect(x, y, 1.1, 1.1);
      }
    }
    // 木の影（北東へ落ちる）
    P.treeShadows(g, x0, y0, x1, y1);
    g.setTransform(1, 0, 0, 1, 0, 0);
  };

  P.SHX = 0.32; P.SHY = -0.5; // 高さ1あたりの影のずれ
  P.treeShadows = function (g, x0, y0, x1, y1) {
    const sp = new Path2D(), sp2 = new Path2D();
    for (const t of W.trees) {
      if (t.x < x0 - 60 || t.x > x1 + 60 || t.y < y0 - 60 || t.y > y1 + 60) continue;
      for (const s of t.sp) {
        const x = t.x + s.dx + P.SHX * s.z, y = t.y + s.dy + P.SHY * s.z;
        sp.moveTo(x + s.r, y); sp.arc(x, y, s.r * 0.95, 0, Math.PI * 2);
        sp2.moveTo(x + s.r * 1.25, y); sp2.arc(x, y, s.r * 1.25, 0, Math.PI * 2);
      }
      // 幹の影
      sp.moveTo(t.x, t.y);
    }
    g.fillStyle = 'rgba(25,40,15,0.13)';
    g.fill(sp2);
    g.fillStyle = 'rgba(22,36,12,0.32)';
    g.fill(sp);
  };

  function strokePath(g, p, i0, i1, st) {
    g.beginPath();
    g.moveTo(p.x[i0], p.y[i0]);
    for (let i = i0 + st; i < i1; i += st) g.lineTo(p.x[i], p.y[i]);
    g.lineTo(p.x[i1], p.y[i1]);
    g.stroke();
  }
  P.strokePath = strokePath;
})();
