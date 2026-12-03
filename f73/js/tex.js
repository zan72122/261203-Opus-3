// f73 — pre-rendered textures (wheat rows, stubble, windrow straw, grass, sprites, clouds)
(function () {
  'use strict';
  const F = window.F73;
  const T = (F.tex = {});
  const PPM = 128; // pixels per metre in row textures

  // ----- standing wheat: billboard row, 16 m long x 1.25 m tall -----
  // top: empty headroom fraction (not drawn); opaque: height (m) below which every pixel is opaque
  T.WHEAT = { L: 16, H: 1.25, iw: 16 * PPM, ih: Math.round(1.25 * PPM), imgs: [], top: 0.14, opaque: 0.55 };
  function makeWheat(variant, seed) {
    const W = T.WHEAT.iw, H = T.WHEAT.ih;
    const c = F.canvas(W, H);
    const g = c.getContext('2d');
    const R = F.rng(seed);
    const lean = 0.04 + variant * 0.07;
    const bright = 1 + variant * 0.055;
    const drop = 1 - variant * 0.018;
    // dense lower crop (stems + leaves in shade)
    const lowTop = H - 0.7 * PPM;
    const gr = g.createLinearGradient(0, lowTop, 0, H);
    gr.addColorStop(0, 'rgba(176,132,60,0)');
    gr.addColorStop(0.2, 'rgb(168,126,58)');
    gr.addColorStop(0.6, 'rgb(138,102,48)');
    gr.addColorStop(1, 'rgb(96,74,40)');
    g.fillStyle = gr;
    g.fillRect(0, lowTop, W, H - lowTop);
    // stem texture in the dense lower crop (shows as the "wall" at a cut edge)
    for (let i = 0; i < 2600; i++) {
      const x = R() * W;
      const y0 = H - R() * 4;
      const y1 = lowTop + R() * 0.25 * PPM;
      const k = 0.7 + R() * 0.5;
      g.strokeStyle = 'rgba(' + ((206 * k) | 0) + ',' + ((160 * k) | 0) + ',' + ((76 * k) | 0) + ',0.7)';
      g.lineWidth = 0.8 + R() * 0.8;
      g.beginPath();
      g.moveTo(x, y0);
      g.lineTo(x + (R() - 0.5) * 6, y1);
      g.stroke();
    }
    // dry leaves
    for (let i = 0; i < 260; i++) {
      const x = R() * W, y = H - (0.12 + R() * 0.5) * PPM;
      const a = (R() < 0.5 ? -1 : 1) * (0.5 + R() * 0.5);
      const len = 6 + R() * 10;
      g.strokeStyle = 'rgba(196,158,86,0.6)';
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.sin(a) * len, y + len * 0.35);
      g.stroke();
    }
    const stalks = [];
    const n = 2300;
    for (let i = 0; i < n; i++) {
      const x = R() * W;
      const h = (0.8 + R() * 0.24) * drop * PPM;
      const a = lean + (R() - 0.5) * 0.16;
      stalks.push({ x: x, h: h, a: a, r: R(), r2: R(), r3: R() });
    }
    // stems
    g.lineCap = 'round';
    for (const s of stalks) {
      const tx = s.x + Math.sin(s.a) * s.h * 0.85;
      const ty = H - Math.cos(s.a) * s.h * 0.85;
      const k = 0.75 + s.r * 0.35;
      g.strokeStyle = 'rgb(' + ((188 * k * bright) | 0) + ',' + ((146 * k * bright) | 0) + ',' + ((66 * k) | 0) + ')';
      g.lineWidth = 0.9 + s.r2 * 0.6;
      g.beginPath();
      g.moveTo(s.x, H - 0.45 * PPM);
      g.quadraticCurveTo(s.x + (tx - s.x) * 0.4, ty + 0.25 * PPM, tx, ty);
      g.stroke();
    }
    // ears (nodding spikes) + short awns
    for (const s of stalks) {
      const bx = s.x + Math.sin(s.a) * s.h * 0.85;
      const by = H - Math.cos(s.a) * s.h * 0.85;
      const ang = -Math.PI / 2 + s.a + 0.25 + s.r3 * 0.35; // nodding toward lean
      const len = (0.075 + s.r * 0.035) * PPM;
      const wid = 1.25 + s.r2 * 0.6;
      const tx = bx + Math.cos(ang) * len, ty = by + Math.sin(ang) * len;
      const mx = (bx + tx) / 2, my = (by + ty) / 2;
      const px = -Math.sin(ang) * wid, py = Math.cos(ang) * wid;
      const k = (0.86 + s.r * 0.26) * bright;
      g.fillStyle = 'rgb(' + Math.min(255, (214 * k) | 0) + ',' + Math.min(255, (164 * k) | 0) + ',' + ((72 * k) | 0) + ')';
      g.beginPath();
      g.moveTo(bx, by);
      g.quadraticCurveTo(mx + px * 2, my + py * 2, tx, ty);
      g.quadraticCurveTo(mx - px * 2, my - py * 2, bx, by);
      g.fill();
      // lit edge
      g.strokeStyle = 'rgba(255,232,160,' + (0.35 + 0.3 * s.r2) * Math.min(1.2, bright) + ')';
      g.lineWidth = 0.8;
      g.beginPath();
      g.moveTo(bx - px * 0.6, by - py * 0.6);
      g.quadraticCurveTo(mx - px * 1.6, my - py * 1.6, tx, ty);
      g.stroke();
      // awns
      g.strokeStyle = 'rgba(236,206,140,0.55)';
      g.lineWidth = 0.6;
      g.beginPath();
      for (let k2 = 0; k2 < 3; k2++) {
        const aa = ang + (k2 - 1) * 0.18;
        g.moveTo(tx, ty);
        g.lineTo(tx + Math.cos(aa) * 6, ty + Math.sin(aa) * 6);
      }
      g.stroke();
    }
    return c;
  }

  // ----- stubble row: 16 m x 0.375 m -----
  T.STUB = { L: 16, H: 0.375, iw: 16 * PPM, ih: Math.round(0.375 * PPM), imgs: [] };
  function makeStubble(v, seed) {
    const W = T.STUB.iw, H = T.STUB.ih;
    const c = F.canvas(W, H);
    const g = c.getContext('2d');
    const R = F.rng(seed);
    const b = v === 0 ? 1.0 : 0.9;
    const col = (r, gg, bb, k) => 'rgb(' + Math.min(255, (r * k * b) | 0) + ',' + Math.min(255, (gg * k * b) | 0) + ',' + Math.min(255, (bb * k * b) | 0) + ')';
    // ground band
    g.fillStyle = col(176, 150, 98, 1);
    g.fillRect(0, H - 6, W, 6);
    // soil specks
    for (let i = 0; i < 900; i++) {
      g.fillStyle = col(110, 86, 56, 0.9 + R() * 0.3);
      g.fillRect(R() * W, H - 6 + R() * 6, 2 + R() * 4, 1.5);
    }
    // stubble stalks
    g.lineCap = 'butt';
    for (let i = 0; i < 1700; i++) {
      const x = R() * W;
      const h = (0.09 + R() * 0.1) * PPM;
      const a = (R() - 0.5) * 0.25;
      const k = 0.8 + R() * 0.3;
      g.strokeStyle = col(228, 208, 146, k);
      g.lineWidth = 1.2 + R() * 0.9;
      const tx = x + Math.sin(a) * h, ty = H - 2 - Math.cos(a) * h;
      g.beginPath();
      g.moveTo(x, H - 2);
      g.lineTo(tx, ty);
      g.stroke();
      g.fillStyle = col(246, 232, 186, 0.95 + R() * 0.1);
      g.fillRect(tx - 1, ty - 0.5, 2.2, 1.6);
    }
    // loose straw pieces
    for (let i = 0; i < 520; i++) {
      const x = R() * W, y = H - 1 - R() * 0.06 * PPM;
      const len = 8 + R() * 30;
      const a = (R() - 0.5) * 0.5;
      g.strokeStyle = col(240, 218, 156, 0.85 + R() * 0.25);
      g.lineWidth = 1 + R() * 0.8;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len * 0.3);
      g.stroke();
    }
    return c;
  }

  // ----- windrow of straw: 8 m x 0.44 m -----
  T.WROW = { L: 8, H: 0.44, iw: 8 * PPM, ih: Math.round(0.44 * PPM), imgs: [] };
  function makeWindrow(seed, hk) {
    const W = T.WROW.iw, H = T.WROW.ih;
    const c = F.canvas(W, H);
    const g = c.getContext('2d');
    const R = F.rng(seed);
    const prof = [];
    for (let x = 0; x <= W; x += 16) {
      prof.push([x, H - (0.24 + 0.08 * Math.sin(x * 0.013 + seed) + 0.05 * R()) * PPM * hk]);
    }
    const gr = g.createLinearGradient(0, H * 0.2, 0, H);
    gr.addColorStop(0, 'rgb(226,198,126)');
    gr.addColorStop(0.6, 'rgb(178,146,80)');
    gr.addColorStop(1, 'rgb(120,96,52)');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(0, H);
    for (const p of prof) g.lineTo(p[0], p[1]);
    g.lineTo(W, H);
    g.closePath();
    g.fill();
    g.save();
    g.clip();
    for (let i = 0; i < 1600; i++) {
      const x = R() * W, y = H * (0.25 + R() * 0.8);
      const len = 10 + R() * 34;
      const a = (R() - 0.5) * 1.3;
      const k = 0.75 + R() * 0.4;
      g.strokeStyle = 'rgb(' + Math.min(255, (238 * k) | 0) + ',' + Math.min(255, (210 * k) | 0) + ',' + ((140 * k) | 0) + ')';
      g.lineWidth = 1 + R();
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len * 0.5);
      g.stroke();
    }
    g.restore();
    // loose strands sticking out
    for (let i = 0; i < 160; i++) {
      const p = prof[(R() * prof.length) | 0];
      const a = -Math.PI / 2 + (R() - 0.5) * 2.4;
      const len = 6 + R() * 14;
      g.strokeStyle = 'rgba(240,214,150,0.9)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(p[0] + R() * 16, p[1] + 3);
      g.lineTo(p[0] + Math.cos(a) * len, p[1] + 3 + Math.sin(a) * len);
      g.stroke();
    }
    return c;
  }

  // ----- flattened (lodged) wheat: 16 m x 0.5 m, stalks lying over with their ears -----
  T.FLAT = { L: 16, H: 0.5, iw: 16 * PPM, ih: Math.round(0.5 * PPM), imgs: [] };
  function makeFlat(seed) {
    const W = T.FLAT.iw, H = T.FLAT.ih;
    const c = F.canvas(W, H);
    const g = c.getContext('2d');
    const R = F.rng(seed);
    const gr = g.createLinearGradient(0, H * 0.45, 0, H);
    gr.addColorStop(0, 'rgba(170,128,58,0)');
    gr.addColorStop(0.35, 'rgb(164,124,56)');
    gr.addColorStop(1, 'rgb(118,90,46)');
    g.fillStyle = gr;
    g.fillRect(0, H * 0.45, W, H * 0.55);
    g.lineCap = 'round';
    for (let i = 0; i < 1900; i++) {
      const x = R() * W;
      const y0 = H - 2 - R() * 6;
      const dir = R() < 0.82 ? 1 : -1;
      const len = (0.5 + R() * 0.4) * PPM;
      const a = 0.12 + R() * 0.35; // nearly flat
      const tx = x + Math.cos(a) * len * dir, ty = y0 - Math.sin(a) * len;
      const k = 0.75 + R() * 0.4;
      g.strokeStyle = 'rgb(' + Math.min(255, (200 * k) | 0) + ',' + Math.min(255, (156 * k) | 0) + ',' + ((70 * k) | 0) + ')';
      g.lineWidth = 1 + R() * 0.8;
      g.beginPath();
      g.moveTo(x, y0);
      g.quadraticCurveTo(x + (tx - x) * 0.5, y0 - Math.sin(a) * len * 0.75, tx, ty);
      g.stroke();
      if (R() < 0.6) {
        // ear at the tip, drooping on
        const ang = dir > 0 ? -a * 0.4 : Math.PI + a * 0.4;
        const el = (0.07 + R() * 0.03) * PPM;
        const ex = tx + Math.cos(ang) * el, ey = ty - Math.sin(-ang) * 0 + Math.sin(ang) * el;
        g.strokeStyle = 'rgb(' + Math.min(255, (226 * k) | 0) + ',' + Math.min(255, (178 * k) | 0) + ',' + ((82 * k) | 0) + ')';
        g.lineWidth = 3.2;
        g.beginPath();
        g.moveTo(tx, ty);
        g.lineTo(ex, ey);
        g.stroke();
      }
    }
    return c;
  }

  // ----- gravel road strip: 8 m x 0.1 m (seen nearly flat) -----
  T.GRAVEL = { L: 8, H: 0.1, iw: 8 * PPM, ih: Math.round(0.1 * PPM), imgs: [] };
  function makeGravel(seed) {
    const W = T.GRAVEL.iw, H = T.GRAVEL.ih;
    const c = F.canvas(W, H);
    const g = c.getContext('2d');
    const R = F.rng(seed);
    for (let i = 0; i < 1400; i++) {
      const x = R() * W, y = H * (0.35 + R() * 0.65);
      const r = 0.8 + R() * 2.2;
      const k = R();
      const v = 120 + R() * 90;
      g.fillStyle = k < 0.6 ? 'rgb(' + (v | 0) + ',' + ((v * 0.92) | 0) + ',' + ((v * 0.8) | 0) + ')' : 'rgb(' + ((v * 0.8) | 0) + ',' + ((v * 0.8) | 0) + ',' + ((v * 0.78) | 0) + ')';
      g.beginPath();
      g.ellipse(x, y, r * 1.4, r * 0.7, 0, 0, Math.PI * 2);
      g.fill();
    }
    return c;
  }

  // ----- grass verge row: 8 m x 0.6 m -----
  T.GRASS = { L: 8, H: 0.6, iw: 8 * PPM, ih: Math.round(0.6 * PPM), imgs: [] };
  function makeGrass(seed) {
    const W = T.GRASS.iw, H = T.GRASS.ih;
    const c = F.canvas(W, H);
    const g = c.getContext('2d');
    const R = F.rng(seed);
    const bg = g.createLinearGradient(0, H, 0, H - 12);
    bg.addColorStop(0, 'rgba(80,110,46,1)');
    bg.addColorStop(1, 'rgba(80,110,46,0)');
    g.fillStyle = bg;
    g.fillRect(0, H - 12, W, 12);
    for (let i = 0; i < 2200; i++) {
      const x = R() * W;
      const h = (0.1 + R() * 0.28 + R() * R() * 0.16) * PPM;
      const a = (R() - 0.5) * 0.8;
      const k = 0.7 + R() * 0.5;
      g.strokeStyle = 'rgb(' + ((88 * k) | 0) + ',' + ((128 * k) | 0) + ',' + ((52 * k) | 0) + ')';
      g.lineWidth = 1 + R() * 1.2;
      g.beginPath();
      g.moveTo(x, H - 2);
      g.quadraticCurveTo(x + Math.sin(a) * h * 0.3, H - h * 0.6, x + Math.sin(a) * h, H - Math.cos(a) * h);
      g.stroke();
    }
    // a few seed heads & small flowers
    for (let i = 0; i < 90; i++) {
      const x = R() * W, y = H - (0.25 + R() * 0.25) * PPM;
      const kind = R();
      if (kind < 0.55) {
        g.fillStyle = 'rgb(176,168,110)';
        g.fillRect(x, y, 2, 7);
      } else if (kind < 0.8) {
        g.fillStyle = 'rgb(250,250,240)';
        g.beginPath();
        g.arc(x, y + 8, 2.2, 0, 6.3);
        g.fill();
      } else {
        g.fillStyle = 'rgb(240,210,60)';
        g.beginPath();
        g.arc(x, y + 8, 2, 0, 6.3);
        g.fill();
      }
    }
    return c;
  }

  // ----- soft sprites -----
  function radial(size, rgb, stops) {
    const c = F.canvas(size, size);
    const g = c.getContext('2d');
    const r = size / 2;
    const gr = g.createRadialGradient(r, r, 0, r, r, r);
    for (const s of stops) gr.addColorStop(s[0], 'rgba(' + rgb + ',' + s[1] + ')');
    g.fillStyle = gr;
    g.fillRect(0, 0, size, size);
    return c;
  }
  // lumpy dust puff
  function puff(size, rgb, seed) {
    const c = F.canvas(size, size);
    const g = c.getContext('2d');
    const R = F.rng(seed);
    for (let i = 0; i < 7; i++) {
      const x = size * (0.3 + R() * 0.4), y = size * (0.3 + R() * 0.4), r = size * (0.18 + R() * 0.16);
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(' + rgb + ',0.5)');
      gr.addColorStop(1, 'rgba(' + rgb + ',0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, size, size);
    }
    return c;
  }

  // ----- clouds (soft cumulus) -----
  function makeCloud(seed, w, h, sunset) {
    const c = F.canvas(w, h);
    const g = c.getContext('2d');
    const R = F.rng(seed);
    const base = h * 0.82;
    for (let i = 0; i < 46; i++) {
      const t = R();
      const hump = Math.pow(Math.sin(t * Math.PI), 0.7);
      const r = h * (0.08 + (0.12 + 0.18 * hump) * (0.5 + R() * 0.7));
      const x = w * (0.08 + 0.84 * t);
      const y = base - r * 0.55 - R() * hump * h * 0.32;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(255,255,255,0.9)');
      gr.addColorStop(0.55, 'rgba(255,255,255,0.75)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // light from above, shade below
    const gb = g.createLinearGradient(0, h * 0.15, 0, base);
    if (!sunset) {
      gb.addColorStop(0, 'rgb(255,255,255)');
      gb.addColorStop(0.55, 'rgb(242,245,250)');
      gb.addColorStop(1, 'rgb(176,190,214)');
    } else {
      gb.addColorStop(0, 'rgb(255,226,186)');
      gb.addColorStop(0.5, 'rgb(250,170,140)');
      gb.addColorStop(1, 'rgb(150,100,140)');
    }
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = gb;
    g.fillRect(0, 0, w, h);
    // soft flat base
    g.globalCompositeOperation = 'destination-out';
    const ge = g.createLinearGradient(0, base - h * 0.06, 0, base + h * 0.04);
    ge.addColorStop(0, 'rgba(0,0,0,0)');
    ge.addColorStop(1, 'rgba(0,0,0,1)');
    g.fillStyle = ge;
    g.fillRect(0, base - h * 0.06, w, h);
    g.globalCompositeOperation = 'source-over';
    return c;
  }

  // ----- wheat ear sprite (pointing up, base at bottom centre) -----
  function makeEar(seed, k) {
    const W = 44, H = 150;
    const c = F.canvas(W, H);
    const g = c.getContext('2d');
    const R = F.rng(seed);
    const cx = W / 2;
    const n = 11;
    const top = 30, bot = H - 14;
    // short stem stub
    g.strokeStyle = 'rgb(190,150,70)';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(cx, H);
    g.lineTo(cx, bot);
    g.stroke();
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1);
      const y = bot - (bot - top) * f;
      const side = i % 2 ? 1 : -1;
      const w = 7.5 - 3 * f;
      const x = cx + side * (3.2 - f);
      // awn
      g.strokeStyle = 'rgba(236,206,140,0.75)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, y - 4);
      g.quadraticCurveTo(x + side * 4, y - 16, x + side * (6 + R() * 4), y - 24 - R() * 8);
      g.stroke();
      // glume
      const bright = k * (0.92 + R() * 0.12);
      g.fillStyle = 'rgb(' + Math.min(255, (222 * bright) | 0) + ',' + Math.min(255, (170 * bright) | 0) + ',' + ((74 * bright) | 0) + ')';
      g.beginPath();
      g.ellipse(x, y, w * 0.62, w * 1.15, side * 0.35, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255,240,186,0.6)';
      g.beginPath();
      g.ellipse(x - side * 1.2, y - 2, w * 0.25, w * 0.75, side * 0.35, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = 'rgba(140,96,40,0.5)';
      g.lineWidth = 0.8;
      g.beginPath();
      g.ellipse(x, y, w * 0.62, w * 1.15, side * 0.35, 0, Math.PI * 2);
      g.stroke();
    }
    // tip awns
    g.strokeStyle = 'rgba(240,214,150,0.8)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(cx, top);
    g.lineTo(cx + (R() - 0.5) * 4, 2);
    g.stroke();
    return c;
  }

  T.init = function () {
    for (let v = 0; v < 4; v++) T.WHEAT.imgs.push(makeWheat(v, 1234));
    T.STUB.imgs.push(makeStubble(0, 77));
    T.STUB.imgs.push(makeStubble(1, 91));
    T.WROW.imgs.push(makeWindrow(5, 1));
    T.WROW.imgs.push(makeWindrow(9, 0.7));
    T.FLAT.imgs.push(makeFlat(61));
    T.FLAT.imgs.push(makeFlat(67));
    T.GRAVEL.imgs.push(makeGravel(51));
    T.GRAVEL.imgs.push(makeGravel(52));
    T.GRASS.imgs.push(makeGrass(31));
    T.GRASS.imgs.push(makeGrass(47));
    T.dust = [puff(96, '214,190,140', 3), puff(96, '222,200,150', 8), puff(96, '200,176,130', 13)];
    T.smoke = puff(64, '120,120,126', 21);
    T.glow = radial(128, '255,236,190', [[0, 1], [0.25, 0.55], [1, 0]]);
    T.amber = radial(64, '255,170,40', [[0, 1], [0.3, 0.5], [1, 0]]);
    T.ears = [makeEar(3, 1.0), makeEar(9, 0.9), makeEar(17, 1.08)];
    T.clouds = [];
    const specs = [[11, 520, 190], [23, 420, 150], [37, 640, 210], [41, 360, 120]];
    for (const s of specs) T.clouds.push({ day: makeCloud(s[0], s[1], s[2], false), eve: makeCloud(s[0], s[1], s[2], true), w: s[1], h: s[2] });
  };
})();
