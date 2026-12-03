/* f83 ロータリー切削 — operator console (2D, drawn on the same canvas) + sample tray that is kept in localStorage */
(function () {
  'use strict';
  const F = window.F83;
  const TAU = F.TAU;

  // the collection: one slot per kind of result
  const SLOTS = ['great', 'plain', 'rough', 'patch', 'stripe', 'polka', 'birdseye', 'flame', 'rewind', 'fixed', 'daikon', 'cake'];
  const KEY = 'f83_tray_v1';

  const H = {
    h: 0, y0: 0, W: 0, Hh: 0, sc: 1,
    ctl: {}, bg: null, sw: {}, counts: {}, runs: 0,
    pressId: null, pressT: -9, fly: [], glowSlot: {}, reveal: null, lastT: 0
  };
  F.HUD = H;

  function load() {
    try {
      const o = JSON.parse(localStorage.getItem(KEY) || '{}');
      H.counts = o.counts || {}; H.runs = o.runs || 0;
    } catch (e) { H.counts = {}; H.runs = 0; }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ counts: H.counts, runs: H.runs })); } catch (e) { /* private mode */ }
  }

  H.init = function () {
    load();
    for (const k of SLOTS) H.sw[k] = swatch(k, 96);
  };

  // ---------------------------------------------------------------- layout
  function layout(W, Hh, sc) {
    if (W === H.W && Hh === H.Hh && sc === H.sc && H.bg) return;
    H.W = W; H.Hh = Hh; H.sc = sc;
    const h = Math.round(F.clamp(Hh * 0.17, 104 * sc, 176 * sc));
    H.h = h; H.y0 = Hh - h;
    const y0 = H.y0, cy = y0 + h * 0.56;
    const rb = Math.min(h * 0.3, W * 0.048);
    H.ctl = {
      lever: { x: W * 0.07, y0: y0 + h * 0.16, y1: y0 + h * 0.86, w: Math.min(W * 0.1, h * 0.8) },
      turtle: { x: W * 0.185, y: cy, r: rb },
      gauge: { x: W * 0.3, y: y0 + h * 0.78, r: Math.min(h * 0.56, W * 0.068) },
      rabbit: { x: W * 0.415, y: cy, r: rb },
      dir: { x: W * 0.53, y: cy, r: rb * 1.05 },
      go: { x: W * 0.645, y: cy, r: rb * 1.08 },
      stop: { x: W * 0.745, y: cy, r: rb * 1.0 },
      tray: { x0: W * 0.815, x1: W * 0.988, y0: y0 + h * 0.14, y1: y0 + h * 0.92 }
    };
    const t = H.ctl.tray, cols = 6, rows = 2;
    const cw = (t.x1 - t.x0) / cols, rh = (t.y1 - t.y0) / rows;
    t.r = Math.min(cw, rh) * 0.4;
    t.pos = SLOTS.map((k, i) => ({ k, x: t.x0 + cw * ((i % cols) + 0.5), y: t.y0 + rh * (((i / cols) | 0) + 0.5) }));
    H.bg = makeBg(W, h, sc);
  }

  // ---------------------------------------------------------------- static console background
  function makeBg(W, h, sc) {
    const c = F.makeCanvas(W, h), g = c.getContext('2d');
    // slanted desk top, darker body
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#4b5558'); gr.addColorStop(0.08, '#3a4447'); gr.addColorStop(1, '#22292b');
    g.fillStyle = gr; g.fillRect(0, 0, W, h);
    // brushed texture
    const rnd = F.rng(5);
    g.globalAlpha = 0.05;
    for (let i = 0; i < 260; i++) { g.fillStyle = rnd() < 0.5 ? '#ffffff' : '#000000'; g.fillRect(rnd() * W, rnd() * h, 20 + rnd() * 120, 1 * sc); }
    g.globalAlpha = 1;
    // yellow/black hazard edge
    const eh = Math.max(4, h * 0.045);
    g.save();
    g.beginPath(); g.rect(0, 0, W, eh); g.clip();
    g.fillStyle = '#d4a62a'; g.fillRect(0, 0, W, eh);
    g.fillStyle = '#26221c';
    for (let x = -eh * 2; x < W + eh * 2; x += eh * 3) { g.beginPath(); g.moveTo(x, eh); g.lineTo(x + eh * 1.4, 0); g.lineTo(x + eh * 2.4, 0); g.lineTo(x + eh, eh); g.fill(); }
    g.restore();
    g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(0, eh, W, 1.5 * sc);
    // panel plates with rivets
    const plate = (x0, x1) => {
      const y0 = h * 0.1, y1 = h * 0.97;
      g.fillStyle = 'rgba(0,0,0,0.25)'; rr(g, x0, y0, x1 - x0, y1 - y0, h * 0.08); g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.07)'; g.lineWidth = 1.5 * sc; g.stroke();
      g.fillStyle = 'rgba(200,205,210,0.35)';
      for (const [x, y] of [[x0 + h * 0.07, y0 + h * 0.07], [x1 - h * 0.07, y0 + h * 0.07], [x0 + h * 0.07, y1 - h * 0.07], [x1 - h * 0.07, y1 - h * 0.07]]) { g.beginPath(); g.arc(x, y, 2.2 * sc, 0, TAU); g.fill(); }
    };
    const C = H.ctl;
    plate(W * 0.012, W * 0.128);
    plate(W * 0.135, W * 0.468);
    plate(W * 0.475, W * 0.8);
    plate(W * 0.806, W * 0.996);
    // thickness lever slot + notch icons (thin slice / normal / thick plank)
    const lv = C.lever, ly0 = lv.y0 - H.y0, ly1 = lv.y1 - H.y0;
    g.fillStyle = '#121617'; rr(g, lv.x - 7 * sc, ly0 - 6 * sc, 14 * sc, ly1 - ly0 + 12 * sc, 7 * sc); g.fill();
    for (let k = 0; k < 3; k++) {
      const y = ly0 + (ly1 - ly0) * (k / 2);
      g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(lv.x - 13 * sc, y - 1 * sc, 26 * sc, 2 * sc);
      const th = [3, 8, 15][k] * sc, wv = lv.w * 0.34;
      const ix = lv.x + 18 * sc;
      g.fillStyle = '#e7c58f'; g.fillRect(ix, y - th / 2, wv, th);
      g.fillStyle = 'rgba(120,80,40,0.55)';
      for (let q = 1; q < 4; q++) g.fillRect(ix + (wv * q) / 4, y - th / 2, 1.2 * sc, th);
      g.strokeStyle = 'rgba(60,40,20,0.6)'; g.lineWidth = 1 * sc; g.strokeRect(ix, y - th / 2, wv, th);
    }
    // speed gauge face: turtle zone, normal, green sweet zone, yellow, red
    const gg = C.gauge, gx = gg.x, gy = gg.y - H.y0, R = gg.r;
    g.fillStyle = '#e8e2d4';
    g.beginPath(); g.arc(gx, gy, R, Math.PI, TAU); g.closePath(); g.fill();
    const zone = (a, b, col) => { g.strokeStyle = col; g.lineWidth = R * 0.2; g.beginPath(); g.arc(gx, gy, R * 0.8, spdAng(a), spdAng(b)); g.stroke(); };
    zone(0.4, 1.0, '#7fa6c0'); zone(1.0, 1.18, '#cfd6c0'); zone(1.18, 1.9, '#5fbf62'); zone(1.9, 2.45, '#f0c83c'); zone(2.45, 3.0, '#e8734a');
    g.strokeStyle = '#2a2a2a'; g.lineWidth = 2 * sc;
    g.beginPath(); g.arc(gx, gy, R, Math.PI, TAU); g.closePath(); g.stroke();
    for (let v = 0.5; v <= 3.0; v += 0.25) {
      const a = spdAng(v), r0 = R * (Math.abs(v - Math.round(v)) < 0.01 ? 0.56 : 0.64);
      g.beginPath(); g.moveTo(gx + Math.cos(a) * r0, gy + Math.sin(a) * r0); g.lineTo(gx + Math.cos(a) * R * 0.68, gy + Math.sin(a) * R * 0.68); g.stroke();
    }
    // little turtle / rabbit at the gauge ends
    turtleIcon(g, gx - R * 0.78, gy + R * 0.12, R * 0.17, '#cfd8dc');
    rabbitIcon(g, gx + R * 0.8, gy + R * 0.1, R * 0.17, '#cfd8dc');
    return c;
  }
  function spdAng(v) { return Math.PI + F.clamp((v - 0.4) / 2.6, 0, 1) * Math.PI; }
  function rr(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
    g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
    g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
  }

  // ---------------------------------------------------------------- icons
  function turtleIcon(g, x, y, s, col) {
    g.save(); g.translate(x, y);
    g.fillStyle = col;
    g.beginPath(); g.ellipse(s * 1.25, -s * 0.15, s * 0.42, s * 0.34, 0, 0, TAU); g.fill(); // head
    for (const lx of [-0.7, 0.6]) { g.beginPath(); g.ellipse(lx * s, s * 0.28, s * 0.22, s * 0.3, 0, 0, TAU); g.fill(); } // legs
    g.beginPath(); g.ellipse(0, 0, s * 1.05, s * 0.72, 0, Math.PI, TAU); g.lineTo(s * 1.05, s * 0.12); g.lineTo(-s * 1.05, s * 0.12); g.closePath(); g.fill(); // shell
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = Math.max(1, s * 0.1);
    g.beginPath(); g.moveTo(-s * 0.5, -s * 0.05); g.lineTo(-s * 0.2, -s * 0.5); g.lineTo(s * 0.25, -s * 0.5); g.lineTo(s * 0.5, -s * 0.05); g.stroke();
    g.fillStyle = 'rgba(0,0,0,0.7)'; g.beginPath(); g.arc(s * 1.38, -s * 0.24, s * 0.07, 0, TAU); g.fill();
    g.restore();
  }
  function rabbitIcon(g, x, y, s, col) {
    g.save(); g.translate(x, y);
    g.fillStyle = col;
    g.beginPath(); g.ellipse(-s * 0.2, s * 0.1, s * 0.85, s * 0.6, 0, 0, TAU); g.fill(); // body
    g.beginPath(); g.ellipse(s * 0.7, -s * 0.3, s * 0.45, s * 0.4, 0, 0, TAU); g.fill(); // head
    g.beginPath(); g.ellipse(s * 0.55, -s * 1.05, s * 0.15, s * 0.55, -0.25, 0, TAU); g.fill(); // ears
    g.beginPath(); g.ellipse(s * 0.85, -s * 1.0, s * 0.15, s * 0.55, 0.2, 0, TAU); g.fill();
    g.beginPath(); g.arc(-s * 1.05, 0, s * 0.22, 0, TAU); g.fill(); // tail
    g.fillStyle = 'rgba(0,0,0,0.7)'; g.beginPath(); g.arc(s * 0.85, -s * 0.38, s * 0.07, 0, TAU); g.fill();
    g.restore();
  }
  function arrowArc(g, x, y, r, cw, col, w) {
    g.save();
    g.strokeStyle = col; g.fillStyle = col; g.lineWidth = w; g.lineCap = 'round';
    const a0 = -Math.PI * 0.85, a1 = Math.PI * 0.55;
    g.beginPath();
    if (cw) g.arc(x, y, r, a0, a1, false); else g.arc(x, y, r, -a0 + Math.PI, -a1 + Math.PI, true);
    g.stroke();
    const ae = cw ? a1 : -a1 + Math.PI;
    const ex = x + Math.cos(ae) * r, ey = y + Math.sin(ae) * r;
    const tx = cw ? -Math.sin(ae) : Math.sin(ae), ty = cw ? Math.cos(ae) : -Math.cos(ae);
    const nx = Math.cos(ae), ny = Math.sin(ae), hs = w * 2.1;
    g.beginPath();
    g.moveTo(ex + tx * hs * 1.2, ey + ty * hs * 1.2);
    g.lineTo(ex + nx * hs, ey + ny * hs);
    g.lineTo(ex - nx * hs, ey - ny * hs);
    g.closePath(); g.fill();
    g.restore();
  }

  // procedural swatches for the tray (and the big result medallion)
  function grain(g, s, base, dark, seed, freq, amp) {
    g.fillStyle = base; g.fillRect(0, 0, s, s);
    g.strokeStyle = dark; g.lineWidth = s * 0.03;
    const r = F.rng(seed);
    for (let y = -s * 0.2; y < s * 1.2; y += s * (0.07 + r() * 0.06)) {
      g.beginPath();
      for (let x = 0; x <= s; x += s / 16) {
        const yy = y + Math.sin(x / s * TAU * freq + y * 0.07) * s * amp + Math.sin(x / s * 9 + y) * s * 0.01;
        x ? g.lineTo(x, yy) : g.moveTo(x, yy);
      }
      g.stroke();
    }
  }
  function swatch(k, s) {
    const c = F.makeCanvas(s, s), g = c.getContext('2d');
    g.save();
    g.beginPath(); g.arc(s / 2, s / 2, s / 2, 0, TAU); g.clip();
    const wood = '#e9c996', dk = 'rgba(160,104,60,0.75)';
    switch (k) {
      case 'great':
        grain(g, s, '#f0d29a', 'rgba(176,118,64,0.7)', 3, 0.7, 0.06);
        g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.ellipse(s * 0.35, s * 0.3, s * 0.3, s * 0.1, -0.5, 0, TAU); g.fill();
        g.fillStyle = '#ffd24a'; starPath(g, s * 0.68, s * 0.66, s * 0.2); g.fill();
        break;
      case 'plain': grain(g, s, wood, dk, 7, 0.6, 0.05); break;
      case 'rough': {
        grain(g, s, '#d8b98a', 'rgba(130,90,50,0.7)', 11, 0.9, 0.08);
        const r = F.rng(4);
        for (let i = 0; i < 260; i++) { g.fillStyle = r() < 0.5 ? 'rgba(90,60,30,0.5)' : 'rgba(255,240,210,0.6)'; g.fillRect(r() * s, r() * s, s * 0.05, s * 0.015); }
        break;
      }
      case 'patch':
        g.fillStyle = '#3a3a3c'; g.fillRect(0, 0, s, s);
        for (let i = 0; i < 3; i++) {
          g.save(); g.translate(s * (0.2 + i * 0.33), s * 0.5); g.rotate((i - 1) * 0.15);
          g.fillStyle = ['#ecca94', '#e2bb84', '#efd2a2'][i];
          g.beginPath(); g.moveTo(-s * 0.13, -s * 0.5);
          for (let y = -0.5; y <= 0.5; y += 0.1) g.lineTo(s * (0.13 + 0.03 * Math.sin(y * 31 + i)), y * s);
          for (let y = 0.5; y >= -0.5; y -= 0.1) g.lineTo(-s * (0.13 + 0.03 * Math.sin(y * 27 + i * 2)), y * s);
          g.fill(); g.restore();
        }
        break;
      case 'stripe':
        for (let i = 0; i < 6; i++) { g.fillStyle = i % 2 ? '#b97f4c' : '#f2d7a8'; g.fillRect((i * s) / 6, 0, s / 6 + 1, s); }
        g.strokeStyle = 'rgba(90,60,30,0.35)'; g.lineWidth = s * 0.02;
        for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo((i + 0.5) * s / 6, 0); g.quadraticCurveTo((i + 0.9) * s / 6, s / 2, (i + 0.5) * s / 6, s); g.stroke(); }
        break;
      case 'polka':
        grain(g, s, wood, dk, 13, 0.5, 0.05);
        g.fillStyle = '#2b2622';
        for (const [x, y] of [[0.3, 0.3], [0.7, 0.35], [0.35, 0.72], [0.72, 0.75], [0.5, 0.52]]) { g.beginPath(); g.arc(x * s, y * s, s * 0.09, 0, TAU); g.fill(); }
        break;
      case 'birdseye': {
        grain(g, s, '#efd6aa', 'rgba(170,120,70,0.5)', 17, 0.5, 0.04);
        const r = F.rng(9);
        for (let i = 0; i < 16; i++) { const x = r() * s, y = r() * s; g.fillStyle = 'rgba(120,80,45,0.85)'; g.beginPath(); g.arc(x, y, s * 0.028, 0, TAU); g.fill(); g.strokeStyle = 'rgba(120,80,45,0.4)'; g.lineWidth = s * 0.012; g.beginPath(); g.arc(x, y, s * 0.055, 0, TAU); g.stroke(); }
        break;
      }
      case 'flame':
        g.fillStyle = '#e0b07a'; g.fillRect(0, 0, s, s);
        g.strokeStyle = 'rgba(150,70,36,0.8)'; g.lineWidth = s * 0.035;
        for (let i = 0; i < 7; i++) {
          g.beginPath();
          g.ellipse(s * 0.5, s * 0.55, s * (0.08 + i * 0.065), s * (0.05 + i * 0.03), 0.2, 0, TAU);
          g.stroke();
        }
        break;
      case 'rewind':
        grain(g, s, wood, dk, 21, 0.5, 0.04);
        arrowArc(g, s / 2, s / 2, s * 0.28, false, '#7a4aa8', s * 0.08);
        break;
      case 'fixed':
        g.fillStyle = '#9fb4bf'; g.fillRect(0, 0, s, s);
        g.fillStyle = '#d7dde0'; g.fillRect(s * 0.12, s * 0.38, s * 0.76, s * 0.24);
        g.fillStyle = 'rgba(0,0,0,0.25)';
        for (let i = 0; i < 7; i++) g.fillRect(s * (0.16 + i * 0.1), s * 0.38, s * 0.03, s * 0.24);
        g.fillStyle = '#ffe27a'; starPath(g, s * 0.75, s * 0.25, s * 0.13); g.fill(); starPath(g, s * 0.27, s * 0.78, s * 0.09); g.fill();
        break;
      case 'daikon':
        g.fillStyle = '#f6f6ee'; g.fillRect(0, 0, s, s);
        g.fillStyle = '#bfe0a0'; g.fillRect(0, 0, s, s * 0.28);
        g.fillStyle = '#5faa4a';
        for (const x of [0.3, 0.45, 0.6, 0.72]) { g.beginPath(); g.ellipse(x * s, s * 0.08, s * 0.06, s * 0.16, (x - 0.5) * 1.5, 0, TAU); g.fill(); }
        g.strokeStyle = 'rgba(200,205,190,0.8)'; g.lineWidth = s * 0.015;
        for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(s * 0.15, s * (0.45 + i * 0.13)); g.lineTo(s * 0.85, s * (0.43 + i * 0.13)); g.stroke(); }
        break;
      case 'cake':
        for (let i = 7; i >= 0; i--) { g.fillStyle = i % 2 ? '#b8743a' : '#f3cf80'; g.beginPath(); g.arc(s / 2, s / 2, (s / 2) * (0.25 + i * 0.11), 0, TAU); g.fill(); }
        g.fillStyle = '#5a3a22'; g.beginPath(); g.arc(s / 2, s / 2, s * 0.1, 0, TAU); g.fill();
        g.strokeStyle = '#fffaf0'; g.lineWidth = s * 0.07; g.beginPath(); g.arc(s / 2, s / 2, s * 0.47, 0, TAU); g.stroke();
        break;
    }
    g.restore();
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = s * 0.03;
    g.beginPath(); g.arc(s / 2, s / 2, s / 2 - s * 0.015, 0, TAU); g.stroke();
    return c;
  }
  function starPath(g, x, y, r) {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5, rr2 = i % 2 ? r * 0.45 : r;
      i ? g.lineTo(x + Math.cos(a) * rr2, y + Math.sin(a) * rr2) : g.moveTo(x + Math.cos(a) * rr2, y + Math.sin(a) * rr2);
    }
    g.closePath();
  }

  // ---------------------------------------------------------------- dynamic drawing
  function button(g, x, y, r, col, pressed, glow, t) {
    const dy = pressed ? r * 0.08 : 0;
    // collar
    g.fillStyle = '#15191a'; g.beginPath(); g.arc(x, y + r * 0.1, r * 1.12, 0, TAU); g.fill();
    g.fillStyle = '#596468'; g.beginPath(); g.arc(x, y, r * 1.08, 0, TAU); g.fill();
    if (glow > 0) {
      const p = 0.5 + 0.5 * Math.sin(t * 5);
      g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = glow * (0.25 + 0.3 * p);
      g.drawImage(F.Scene.glow, x - r * 2.2, y - r * 2.2, r * 4.4, r * 4.4); g.restore();
    }
    const gr = g.createRadialGradient(x - r * 0.3, y - r * 0.4 + dy, r * 0.1, x, y + dy, r);
    gr.addColorStop(0, F.rgb(Math.min(255, col[0] + 80), Math.min(255, col[1] + 80), Math.min(255, col[2] + 80)));
    gr.addColorStop(0.6, F.rgb(col[0], col[1], col[2]));
    gr.addColorStop(1, F.rgb(col[0] * 0.6, col[1] * 0.6, col[2] * 0.6));
    g.fillStyle = gr; g.beginPath(); g.arc(x, y + dy, r * (pressed ? 0.94 : 1), 0, TAU); g.fill();
    return dy;
  }

  // called right after a canvas resize so taps never hit a stale layout
  H.relayout = function (W, Hh, sc) { layout(W, Hh, sc); };
  H.draw = function (g, S, W, Hh, sc) {
    layout(W, Hh, sc);
    const t = S.t, C = H.ctl, y0 = H.y0;
    H.lastT = t;
    g.drawImage(H.bg, 0, y0);
    const pressed = (id) => H.pressId === id && t - H.pressT < 0.18;
    const run = S.phase === 'spin' || S.phase === 'round' || S.phase === 'peel';

    // thickness lever
    const lv = C.lever;
    H.lvY = H.lvY == null ? 1 : H.lvY;
    H.lvY += (S.ctl.thick - H.lvY) * 0.25;
    const ky = lv.y0 + (lv.y1 - lv.y0) * (H.lvY / 2);
    // warning blink on the thin notch while the sheet is about to tear
    if (S.stress > 0.3 && S.ctl.thick === 0 && Math.sin(t * 14) > 0) {
      g.fillStyle = 'rgba(255,200,90,0.5)'; g.beginPath(); g.arc(lv.x, lv.y0, 16 * sc, 0, TAU); g.fill();
    }
    g.strokeStyle = '#9aa4a8'; g.lineWidth = 7 * sc; g.lineCap = 'round';
    g.beginPath(); g.moveTo(lv.x, ky); g.lineTo(lv.x - lv.w * 0.18, ky); g.stroke();
    const kr = 13 * sc;
    const kg = g.createRadialGradient(lv.x - lv.w * 0.18 - kr * 0.3, ky - kr * 0.3, 1, lv.x - lv.w * 0.18, ky, kr);
    kg.addColorStop(0, '#ff9a7a'); kg.addColorStop(1, '#a8321e');
    g.fillStyle = kg; g.beginPath(); g.arc(lv.x - lv.w * 0.18, ky, kr, 0, TAU); g.fill();

    // turtle / rabbit buttons
    const tu = C.turtle, ra = C.rabbit;
    let dy = button(g, tu.x, tu.y, tu.r, [70, 130, 168], pressed('turtle') || S.ctl.turtle > 0, 0, t);
    turtleIcon(g, tu.x - tu.r * 0.12, tu.y + dy + tu.r * 0.05, tu.r * 0.42, '#f4f7f8');
    dy = button(g, ra.x, ra.y, ra.r, [226, 150, 60], pressed('rabbit') || S.ctl.rabbit > 0, 0, t);
    rabbitIcon(g, ra.x - ra.r * 0.05, ra.y + dy + ra.r * 0.18, ra.r * 0.38, '#fffaf2');

    // gauge needle (trembles when the motor strains)
    const gg = C.gauge;
    let a = spdAng(S.ctl.spd);
    if (S.strain > 0.4) a += Math.sin(t * 47) * 0.04 * S.strain;
    if (S.halt === 2) a = spdAng(0.4) + Math.sin(t * 3) * 0.02;
    g.strokeStyle = '#c0392b'; g.lineWidth = 3.5 * sc; g.lineCap = 'round';
    g.beginPath(); g.moveTo(gg.x, gg.y); g.lineTo(gg.x + Math.cos(a) * gg.r * 0.86, gg.y + Math.sin(a) * gg.r * 0.86); g.stroke();
    g.fillStyle = '#333'; g.beginPath(); g.arc(gg.x, gg.y, 6 * sc, 0, TAU); g.fill();
    if (S.strain > 0.5 && Math.sin(t * 12) > 0) {
      g.fillStyle = 'rgba(255,120,80,0.35)';
      g.beginPath(); g.arc(gg.x, gg.y, gg.r, spdAng(2.45), TAU); g.lineTo(gg.x, gg.y); g.fill();
    }

    // direction knob: green clockwise arrow / purple backwards arrow
    const dr = C.dir, fwd = S.ctl.dir > 0;
    H.dirA = H.dirA == null ? 0 : H.dirA;
    H.dirA += ((fwd ? 0 : Math.PI) - H.dirA) * 0.2;
    button(g, dr.x, dr.y, dr.r, fwd ? [70, 150, 90] : [130, 90, 170], pressed('dir'), fwd ? 0 : 0.8, t);
    g.save(); g.translate(dr.x, dr.y); g.rotate(H.dirA * 0.15);
    arrowArc(g, 0, 0, dr.r * 0.5, fwd, '#fbfbf5', dr.r * 0.14);
    g.restore();

    // start (green) / stop (red)
    const go = C.go, st = C.stop;
    const goGlow = (S.phase === 'idle' && S.cycle === 0 && t > 2) || S.halt === 1 || (S.halt === 2 && S.brk && S.brk.fixed) ? 1 : 0;
    dy = button(g, go.x, go.y, go.r, run && !S.halt ? [70, 200, 96] : [54, 150, 74], pressed('go'), goGlow, t);
    g.fillStyle = '#f6fff6';
    g.beginPath(); g.moveTo(go.x - go.r * 0.25, go.y + dy - go.r * 0.36); g.lineTo(go.x + go.r * 0.4, go.y + dy); g.lineTo(go.x - go.r * 0.25, go.y + dy + go.r * 0.36); g.closePath(); g.fill();
    dy = button(g, st.x, st.y, st.r, [206, 52, 40], pressed('stop'), 0, t);
    g.fillStyle = '#fff4f0';
    rr(g, st.x - st.r * 0.3, st.y + dy - st.r * 0.3, st.r * 0.6, st.r * 0.6, st.r * 0.08); g.fill();
    // status lamp between them: green running / amber stopped / blinking amber broken
    const lx = (go.x + st.x) / 2, ly = y0 + H.h * 0.16;
    let lc = run ? (S.halt === 2 ? (Math.sin(t * 6) > 0 ? '#ffb43a' : '#6a4a20') : S.halt === 1 ? '#e0a040' : '#7cf08a') : '#3a4a40';
    g.fillStyle = lc; g.beginPath(); g.arc(lx, ly, 6 * sc, 0, TAU); g.fill();

    // sample tray
    const tr = C.tray;
    for (let i = 0; i < tr.pos.length; i++) {
      const p = tr.pos[i];
      g.fillStyle = '#111516'; g.beginPath(); g.arc(p.x, p.y, tr.r * 1.12, 0, TAU); g.fill();
      const n = H.counts[p.k] || 0;
      const gl = H.glowSlot[p.k] ? Math.max(0, 1 - (t - H.glowSlot[p.k]) / 4) : 0;
      if (n > 0) {
        const s = tr.r * (1 + 0.25 * Math.sin(Math.min(1, gl * 3) * Math.PI) * gl);
        g.drawImage(H.sw[p.k], p.x - s, p.y - s, s * 2, s * 2);
        if (gl > 0) {
          g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = gl * 0.7;
          g.drawImage(F.Scene.glow, p.x - s * 2, p.y - s * 2, s * 4, s * 4); g.restore();
        }
        // a tiny pip for each time beyond the first (up to 3)
        for (let q = 1; q < Math.min(4, n); q++) { g.fillStyle = '#ffd86a'; g.beginPath(); g.arc(p.x - tr.r * 0.5 + q * tr.r * 0.25, p.y + tr.r * 1.0, 1.8 * sc, 0, TAU); g.fill(); }
      } else {
        g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 1.5 * sc;
        g.beginPath(); g.arc(p.x, p.y, tr.r * 0.8, 0, TAU); g.stroke();
      }
    }

    // big result medallion (stars = how well it went), then tokens fly into the tray
    const rv = H.reveal;
    if (rv) {
      const age = t - rv.t0;
      const cx = W / 2, cy = y0 * 0.42, R0 = Math.min(W, y0) * 0.11;
      if (age < 5.3) {
        const k = F.smooth(age / 0.5) * (1 - F.smooth((age - 4.8) / 0.5));
        const R = R0 * (0.6 + 0.4 * F.smooth(age / 0.5));
        g.save(); g.globalAlpha = k;
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = k * 0.5;
        g.drawImage(F.Scene.glow, cx - R * 3, cy - R * 3, R * 6, R * 6);
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = k;
        g.fillStyle = 'rgba(30,24,18,0.55)'; g.beginPath(); g.arc(cx, cy, R * 1.12, 0, TAU); g.fill();
        g.translate(cx, cy); g.rotate(Math.sin(age * 2) * 0.05);
        g.drawImage(H.sw[rv.res.main], -R, -R, R * 2, R * 2);
        g.rotate(-Math.sin(age * 2) * 0.05);
        const ns = rv.res.grade + 1;
        for (let i = 0; i < 3; i++) {
          const on = i < ns, pop = F.smooth((age - 0.6 - i * 0.35) / 0.3);
          const sx = (i - 1) * R * 0.75, sy = R * 1.45 - (i === 1 ? R * 0.12 : 0);
          g.fillStyle = on ? '#ffd24a' : 'rgba(255,255,255,0.18)';
          starPath(g, sx, sy, R * 0.3 * (on ? pop : 1)); g.fill();
          if (on) { g.strokeStyle = 'rgba(140,90,10,0.8)'; g.lineWidth = 2 * sc; g.stroke(); }
        }
        g.restore();
      } else if (!rv.flown) { rv.flown = true; }
    }
    for (let i = H.fly.length - 1; i >= 0; i--) {
      const f = H.fly[i];
      const q = (t - f.t0) / 0.9;
      if (q < 0) continue;
      const p = tr.pos[SLOTS.indexOf(f.k)];
      if (q >= 1) {
        H.fly.splice(i, 1);
        H.counts[f.k] = (H.counts[f.k] || 0) + 1;
        H.glowSlot[f.k] = t;
        save();
        continue;
      }
      const e = F.smooth(q);
      const x = f.x + (p.x - f.x) * e, y = f.y + (p.y - f.y) * e - Math.sin(e * Math.PI) * Hh * 0.12;
      const s = f.s + (tr.r - f.s) * e;
      g.drawImage(H.sw[f.k], x - s, y - s, s * 2, s * 2);
    }
  };

  H.reveal = null;
  H.showResult = function (res, t) { H.reveal = { res, t0: t, flown: false }; };
  H.award = function (res, now) {
    const t = now != null ? now : H.lastT;
    const cx = H.W / 2, cy = H.y0 * 0.42, R0 = Math.min(H.W, H.y0) * 0.11;
    H.runs++;
    res.badges.forEach((k, i) => { if (SLOTS.indexOf(k) >= 0) H.fly.push({ k, t0: t + i * 0.3, x: cx, y: cy, s: i === 0 ? R0 : R0 * 0.5 }); });
    if (H.reveal) H.reveal.t0 = Math.min(H.reveal.t0, t - 4.8);
    save();
  };

  // ---------------------------------------------------------------- input
  H.hit = function (x, y) {
    if (!H.bg || y < H.y0) return null;
    const C = H.ctl;
    const inC = (c, k) => Math.hypot(x - c.x, y - c.y) < c.r * (k || 1.25);
    const lv = C.lever;
    if (Math.abs(x - lv.x) < lv.w * 0.6) {
      const k = F.clamp(Math.round(((y - lv.y0) / (lv.y1 - lv.y0)) * 2), 0, 2);
      return ['thin', 'mid', 'thick'][k];
    }
    if (inC(C.turtle)) return 'turtle';
    if (inC(C.rabbit)) return 'rabbit';
    if (inC(C.dir)) return 'dir';
    if (inC(C.go)) return 'go';
    if (inC(C.stop)) return 'stop';
    const tr = C.tray;
    if (x > tr.x0) {
      let bi = -1, bd = 1e9;
      tr.pos.forEach((p, i) => { const d = Math.hypot(x - p.x, y - p.y); if (d < bd) { bd = d; bi = i; } });
      if (bi >= 0) { H.glowSlot[tr.pos[bi].k] = H.lastT - 2.5; return 'slot' + bi; }
    }
    return 'pad';
  };
  H.press = function (id) { H.pressId = id; H.pressT = H.lastT; };
  H.release = function () {};
  H.SLOTS = SLOTS;
})();
