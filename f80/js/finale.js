/* f80 真空成形 — afterglow: the finished containers lined up on a sunny window sill */
(function () {
  'use strict';
  const F = window.F80;
  const U = F.U, R = F.R, D = F.D, A = F.A;
  const Fi = (F.Finale = {});
  let st = null;

  const PHI = (27 * Math.PI) / 180, PSI = 0;

  function shadowMask(m, color) {
    // top-down soft footprint (local units, 1 px = 1/N unit) tinted like light through the cup
    const N = 160, ext = m.bx + 0.16;
    const c = document.createElement('canvas');
    c.width = N; c.height = N;
    const x = c.getContext('2d');
    const id = x.createImageData(N, N);
    const T = color.target;
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const lx = ((i + 0.5) / N - 0.5) * 2 * ext, ly = (0.5 - (j + 0.5) / N) * 2 * ext;
        const d = F.SDF.mold(m, lx + m.cx, ly + m.cy);
        const a = U.sstep(0.07, -0.05, d);
        const core = U.sstep(0.02, -0.12, d);
        const o = (j * N + i) * 4;
        // tinted shadow: darker in the rim, coloured in the middle
        const k = 0.55 + 0.45 * core;
        id.data[o] = 255 * (1 - a * (1 - (T[0] * k + 0.1)));
        id.data[o + 1] = 255 * (1 - a * (1 - (T[1] * k + 0.08)));
        id.data[o + 2] = 255 * (1 - a * (1 - (T[2] * k + 0.08)));
        id.data[o + 3] = 255;
      }
    x.putImageData(id, 0, 0);
    return { cv: c, ext };
  }

  Fi.start = function (S, env) {
    st = {
      S,
      t: 0,
      cups: [],
      motes: [],
      Wc: env.Wc,
      Hc: env.Hc,
      DPR: env.DPR,
      replay: false,
      ready: false,
    };
    // build after the fade-to-light has begun
    st.pending = true;
    for (let i = 0; i < 40; i++)
      st.motes.push({ x: Math.random(), y: Math.random(), r: 0.6 + Math.random() * 1.8, s: 0.2 + Math.random() * 0.6, ph: Math.random() * 6 });
  };

  function build() {
    const S = st.S;
    const Wc = st.Wc, Hc = st.Hc, DPR = st.DPR;
    const cam = new F.Cam(PHI, PSI);
    const n = S.cups.length;
    const land = Wc >= Hc;
    const cols = land ? n : Math.ceil(n / 2);
    const rows = land ? 1 : 2;
    const span = land ? 0.92 : 0.98; // world units per slot
    const rowGap = 1.0;
    // sill (world): back edge at the wall, front edge towards the viewer, lip thickness
    const sill = land ? { yb: 0.62, yf: -0.95, th: 0.11 } : { yb: 0.62 + rowGap, yf: -1.05, th: 0.11 };
    const s = Math.min((Wc * (land ? 0.94 : 0.9)) / (cols * span), (Hc * (land ? 0.34 : 0.5)) / (rows * 0.9));
    cam.s = s;
    cam.ox = Wc / 2;
    cam.oy = land ? Hc * 0.72 : Hc * 0.7;
    st.cam = cam;
    st.sill = sill;
    st.sillY = cam.py(0, sill.yb, 0); // back edge of the sill on screen
    st.frontY = cam.py(0, sill.yf, 0);
    st.lipY = cam.py(0, sill.yf, -sill.th);
    const prevEnv = R.envMode;
    const geos = {};
    st.cups = S.cups.map((c, i) => {
      const m = F.MOLDS[c.mold];
      const key = 'g' + c.mold;
      // portrait: one column per colour, star/heart in a checkerboard
      const col = land ? i : Math.floor(i / 2);
      const row = land ? 0 : (i + col) % 2;
      const x = (col - (cols - 1) / 2) * span + (land ? 0 : (row ? -0.12 : 0.12));
      const y = row * rowGap;
      if (!geos[key]) geos[key] = R.renderSprite({ mold: m, mode: 'cup', cam, scale: s * DPR, ss: 2, envMode: 1, wx: 0, wy: 0, wz: 0 });
      const spr = R.colorSprite(geos[key], F.COLORS[c.colorIdx], { glow: 1 });
      return { m, colorIdx: c.colorIdx, x, y, spr, hop: 0, t: Math.random() * 6, shadow: shadowMask(m, F.COLORS[c.colorIdx]), note: i };
    });
    // draw back row first
    st.cups.sort((a, b) => b.y - a.y);
    R.envMode = prevEnv;
    st.ready = true;
  }

  // screen rotated / resized while the finale is showing: lay the sill out again
  Fi.resize = function (Wc, Hc, DPR) {
    if (!st) return;
    st.Wc = Wc;
    st.Hc = Hc;
    st.DPR = DPR;
    if (st.ready) {
      const hops = st.cups.map((c) => c.hop);
      build();
      st.cups.forEach((c, i) => { c.hop = hops[i] || 0; });
    }
  };

  Fi.covering = function () {
    return st && st.t > 1.2 && st.ready;
  };

  Fi.update = function (dt) {
    if (!st) return;
    st.t += dt;
    if (st.pending && st.t > 0.35) {
      st.pending = false;
      build();
    }
    for (const c of st.cups) {
      c.t += dt;
      if (c.hop > 0) c.hop = Math.max(0, c.hop - dt * 1.4);
    }
    if (st.t > 4.5) st.replay = true;
  };

  Fi.tap = function (x, y) {
    if (!st || !st.ready || st.t < 1.3) return;
    // replay button
    const rb = replayRect();
    if (st.replay && Math.hypot(x - rb.x, y - rb.y) < rb.r * 1.3) {
      A.pick();
      location.reload();
      return;
    }
    let best = null, bd = 1e9;
    for (const c of st.cups) {
      const p = st.cam.p(c.x, c.y, 0.12);
      const d = Math.hypot(x - p[0], y - p[1]);
      if (d < bd) { bd = d; best = c; }
    }
    if (best && bd < st.cam.s * 0.6) {
      best.hop = 1;
      A.note(best.note + 2);
    }
  };

  function replayRect() {
    const r = Math.max(34, Math.min(st.Wc, st.Hc) * 0.055);
    return { x: st.Wc - r * 1.8, y: st.Hc - r * 1.8, r };
  }

  function drawRoom(ctx) {
    const Wc = st.Wc, Hc = st.Hc;
    const sillY = st.sillY;
    // wall
    ctx.fillStyle = '#f3ebdf';
    ctx.fillRect(0, 0, Wc, Hc);
    // window opening
    const wx0 = Wc * 0.06, wx1 = Wc * 0.94, wy0 = Hc * 0.04, wy1 = sillY;
    const sky = ctx.createLinearGradient(0, wy0, 0, wy1);
    sky.addColorStop(0, '#8fc6f2');
    sky.addColorStop(0.55, '#c6e4f7');
    sky.addColorStop(1, '#fff3dc');
    ctx.fillStyle = sky;
    ctx.fillRect(wx0, wy0, wx1 - wx0, wy1 - wy0);
    // soft clouds
    ctx.save();
    ctx.beginPath();
    ctx.rect(wx0, wy0, wx1 - wx0, wy1 - wy0);
    ctx.clip();
    const t = st.t;
    for (let k = 0; k < 6; k++) {
      const cx = wx0 + ((k * 0.23 + t * 0.006 * (1 + k * 0.2)) % 1.2 - 0.1) * (wx1 - wx0);
      const cy = wy0 + (0.15 + 0.12 * ((k * 37) % 3)) * (wy1 - wy0);
      for (let q = 0; q < 5; q++) {
        const g = ctx.createRadialGradient(cx + q * 26 - 50, cy + Math.sin(q) * 8, 2, cx + q * 26 - 50, cy + Math.sin(q) * 8, 46 + q * 3);
        g.addColorStop(0, 'rgba(255,255,255,0.75)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(cx - 120, cy - 70, 260, 140);
      }
    }
    // distant green hills
    ctx.fillStyle = 'rgba(150,200,140,0.55)';
    ctx.beginPath();
    ctx.moveTo(wx0, wy1);
    for (let x = 0; x <= 1.001; x += 0.02) ctx.lineTo(wx0 + x * (wx1 - wx0), wy1 - (wy1 - wy0) * (0.12 + 0.05 * Math.sin(x * 7 + 1) + 0.03 * Math.sin(x * 17)));
    ctx.lineTo(wx1, wy1);
    ctx.fill();
    ctx.restore();
    // window frame (white wood)
    const fw = Math.max(8, Wc * 0.014);
    ctx.fillStyle = '#fbfaf6';
    ctx.fillRect(wx0 - fw, wy0 - fw, wx1 - wx0 + 2 * fw, fw);
    ctx.fillRect(wx0 - fw, wy0, fw, wy1 - wy0);
    ctx.fillRect(wx1, wy0, fw, wy1 - wy0);
    ctx.fillRect((wx0 + wx1) / 2 - fw / 2, wy0, fw, wy1 - wy0);
    ctx.fillRect(wx0, wy0 + (wy1 - wy0) * 0.42, wx1 - wx0, fw * 0.8);
    ctx.fillStyle = 'rgba(0,0,0,0.06)';
    ctx.fillRect(wx0, wy0, wx1 - wx0, fw * 0.5);
    // sill (white painted wood) — top surface, rounded front lip, wall below
    const frontY = st.frontY, lipY = st.lipY;
    const sg = ctx.createLinearGradient(0, sillY, 0, frontY);
    sg.addColorStop(0, '#f2eee6');
    sg.addColorStop(0.35, '#f8f5ef');
    sg.addColorStop(1, '#fbf9f5');
    ctx.fillStyle = sg;
    ctx.fillRect(0, sillY, Wc, frontY - sillY);
    // faint reflection of the bright window in the glossy paint
    const rg = ctx.createLinearGradient(0, sillY, 0, sillY + (frontY - sillY) * 0.45);
    rg.addColorStop(0, 'rgba(200,228,250,0.35)');
    rg.addColorStop(1, 'rgba(200,228,250,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(wx0, sillY, wx1 - wx0, (frontY - sillY) * 0.45);
    // crease where sill meets the window
    ctx.fillStyle = 'rgba(120,100,80,0.18)';
    ctx.fillRect(0, sillY - 1, Wc, 2);
    // front lip (rounded edge catches the light, then the face turns away)
    const lg2 = ctx.createLinearGradient(0, frontY - 3, 0, lipY);
    lg2.addColorStop(0, '#ffffff');
    lg2.addColorStop(0.25, '#f1ece4');
    lg2.addColorStop(1, '#d9d0c2');
    ctx.fillStyle = lg2;
    ctx.fillRect(0, frontY - 3, Wc, lipY - frontY + 3);
    // wall below the sill, in the sill's shadow
    const wg = ctx.createLinearGradient(0, lipY, 0, Hc);
    wg.addColorStop(0, '#c9bba6');
    wg.addColorStop(0.12, '#e3d8c8');
    wg.addColorStop(1, '#ece3d6');
    ctx.fillStyle = wg;
    ctx.fillRect(0, lipY, Wc, Hc - lipY);
    // sunlight spilling over the sill top
    const lg = ctx.createLinearGradient(0, sillY, 0, frontY);
    lg.addColorStop(0, 'rgba(255,240,200,0.0)');
    lg.addColorStop(1, 'rgba(255,240,200,0.25)');
    ctx.fillStyle = lg;
    ctx.fillRect(0, sillY, Wc, frontY - sillY);
  }

  function drawGlare(ctx) {
    // soft diagonal reflections on the glass, drawn over the sky only
    const Wc = st.Wc, Hc = st.Hc;
    const wx0 = Wc * 0.06, wx1 = Wc * 0.94, wy0 = Hc * 0.04, wy1 = st.sillY;
    ctx.save();
    ctx.beginPath();
    ctx.rect(wx0, wy0, wx1 - wx0, wy1 - wy0);
    ctx.clip();
    ctx.globalCompositeOperation = 'lighter';
    const h = wy1 - wy0;
    const bands = [[0.18, 0.09, 0.055], [0.3, 0.03, 0.045], [0.66, 0.07, 0.04], [0.76, 0.025, 0.035]];
    for (const b of bands) {
      const x = wx0 + (wx1 - wx0) * b[0];
      const w = (wx1 - wx0) * b[1];
      const g = ctx.createLinearGradient(x, 0, x + w, 0);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.5, 'rgba(255,255,255,' + b[2] + ')');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(x + h * 0.35, wy0);
      ctx.lineTo(x + w + h * 0.35, wy0);
      ctx.lineTo(x + w - h * 0.1, wy1);
      ctx.lineTo(x - h * 0.1, wy1);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  Fi.draw = function (ctx, DPR) {
    if (!st) return;
    const fade = U.clamp(st.t / 1.2, 0, 1);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (!st.ready || st.t < 1.2) {
      // fade towards bright light
      ctx.fillStyle = 'rgba(255,250,240,' + fade.toFixed(3) + ')';
      ctx.fillRect(0, 0, st.Wc, st.Hc);
      return;
    }
    drawRoom(ctx);
    drawGlare(ctx);
    const cam = st.cam;
    D.dpr = DPR;
    // coloured light pools (cast towards the viewer)
    for (const c of st.cups) {
      const hop = Math.sin(c.hop * Math.PI) * c.hop;
      ctx.save();
      // plane z=0, shifted forward
      D.onXY(ctx, cam, 0);
      ctx.globalCompositeOperation = 'multiply';
      const e = c.shadow.ext;
      const sx = 1 + 0.15 * hop;
      ctx.translate(c.x, c.y - 0.2 - hop * 0.1);
      ctx.scale(sx, 1.35 * sx);
      ctx.globalAlpha = 0.85 - 0.4 * hop;
      ctx.drawImage(c.shadow.cv, -e, -e, 2 * e, 2 * e);
      ctx.restore();
      // caustic glow
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const p = cam.p(c.x, c.y - 0.24, 0);
      const T = F.COLORS[c.colorIdx].target;
      const r = cam.s * 0.2;
      ctx.translate(p[0], p[1]);
      ctx.scale(1, cam.sp * 1.3);
      const g = ctx.createRadialGradient(0, 0, 1, 0, 0, r);
      g.addColorStop(0, D.css([T[0] * 255, T[1] * 255, T[2] * 255], 1, 0.35 * (1 - hop)));
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    for (const c of st.cups) {
      const hop = c.hop;
      const up = Math.sin(hop * Math.PI) * cam.s * 0.25 * hop;
      const breathe = 1 + Math.sin(c.t * 1.3) * 0.006;
      const sq = 1 + Math.sin(hop * Math.PI * 3) * 0.12 * hop;
      const p = cam.p(c.x, c.y, 0);
      R.drawSprite(ctx, c.spr, p[0], p[1] - up, (breathe / sq) / DPR, (breathe * sq) / DPR);
    }
    // dust motes in the sunbeam
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const m of st.motes) {
      const x = ((m.x + Math.sin(st.t * 0.2 * m.s + m.ph) * 0.03) % 1) * st.Wc;
      const y = ((m.y - st.t * 0.01 * m.s + 10) % 1) * st.Hc;
      const a = 0.25 + 0.25 * Math.sin(st.t * m.s * 2 + m.ph);
      ctx.fillStyle = 'rgba(255,250,230,' + a.toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(x, y, m.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    // fade in from light
    const k = 1 - U.clamp((st.t - 1.2) / 1.2, 0, 1);
    if (k > 0) {
      ctx.fillStyle = 'rgba(255,250,240,' + k.toFixed(3) + ')';
      ctx.fillRect(0, 0, st.Wc, st.Hc);
    }
    // replay button
    if (st.replay) {
      const rb = replayRect();
      const a = U.clamp((st.t - 4.5) / 0.6, 0, 1);
      const pulse = 1 + 0.04 * Math.sin(st.t * 3);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(rb.x, rb.y);
      ctx.scale(pulse, pulse);
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.beginPath(); ctx.arc(2, 4, rb.r, 0, Math.PI * 2); ctx.fill();
      const g = ctx.createRadialGradient(-rb.r * 0.3, -rb.r * 0.3, 2, 0, 0, rb.r);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(1, '#e9eef3');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, rb.r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#5a7a96';
      ctx.lineWidth = rb.r * 0.16;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, rb.r * 0.5, -Math.PI * 0.35, Math.PI * 1.25);
      ctx.stroke();
      const an = -Math.PI * 0.35;
      const ax = Math.cos(an) * rb.r * 0.5, ay = Math.sin(an) * rb.r * 0.5;
      ctx.fillStyle = '#5a7a96';
      ctx.beginPath();
      ctx.moveTo(ax + rb.r * 0.24, ay - rb.r * 0.02);
      ctx.lineTo(ax - rb.r * 0.12, ay - rb.r * 0.26);
      ctx.lineTo(ax - rb.r * 0.05, ay + rb.r * 0.2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  };
})();
