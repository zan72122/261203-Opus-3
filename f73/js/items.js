// f73 — things lying in / on the field: stones, straw heaps (sculptures), spilt grain piles, fallen ears, the "go there" flag
(function () {
  'use strict';
  const F = window.F73;
  const cam = F.cam;
  const WL = F.WL;
  const FD = F.field;
  const IT = (F.items = {});

  IT.reset = function (seed) {
    IT.stones = [];
    IT.heaps = [];
    IT.piles = [];
    IT.ears = [];
    IT.flag = null;
    IT.glints = [];
    IT.cairn = { x: WL.X0 + 3.2, z: WL.Z0 - 1.25, n: 0 };
    IT.lantern = 0;
    const r = F.rng(seed >>> 0);
    // 2 or 3 stones hidden in the crop, never right where the harvest starts
    const n = r() < 0.35 ? 3 : 2;
    const lanes = [0, 1, 2, 3];
    for (let i = 0; i < n; i++) {
      const li = lanes.splice((r() * lanes.length) | 0, 1)[0];
      const l = FD.lanes[li];
      let x = WL.X0 + 14 + r() * (WL.X1 - WL.X0 - 28);
      if (li === 0) x = Math.max(x, WL.X0 + 22);
      IT.stones.push({ x: x, z: l.zc + (r() - 0.5) * 4.5, st: 'field', ph: r() * 6, r: 0.5 + r() * 0.12, wig: 0, seed: r() });
    }
  };

  // ---------------- helpers ----------------
  const lit = () => F.light.amb[0] * 0.75 + F.light.sun[0] * 0.55;
  function proj(x, y, z) {
    const dz = z - cam.z;
    if (dz < 0.6) return null;
    const s = cam.f / dz;
    return [cam.cx + (x - cam.x) * s, cam.yH - (y - cam.y) * s, s];
  }
  IT.nearest = function (list, x, z, r, filt) {
    let best = null, bd = r;
    for (const o of list) {
      if (filt && !filt(o)) continue;
      const d = Math.hypot(o.x - x, o.z - z);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  };
  const strawC = (k, a) => {
    const L = lit();
    return F.rgba([236 * L * k, 204 * L * k, 128 * L * k], a === undefined ? 1 : a);
  };

  // ---------------- stones ----------------
  function drawStone(ctx, o) {
    const p = proj(o.x, 0, o.z);
    if (!p) return;
    const [X, Y, s] = p;
    if (X < -80 || X > cam.W + 80) return;
    const L = lit();
    const wig = o.wig > 0 ? Math.sin(o.wig * 40) * 0.08 * o.wig : 0;
    const r = o.r * s * (o.st === 'field' ? 1.25 : 1), h = (o.st === 'field' ? 1.6 : 0.55) * s; // big enough to peek over the wheat
    ctx.save();
    ctx.translate(X, Y);
    ctx.rotate(wig);
    ctx.fillStyle = 'rgba(40,30,20,0.25)';
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.2, r * 0.35, 0, 0, 6.3);
    ctx.fill();
    // body: a rounded boulder
    const g = ctx.createLinearGradient(0, -h, 0, 0);
    g.addColorStop(0, F.rgb([196 * L, 192 * L, 184 * L]));
    g.addColorStop(0.55, F.rgb([150 * L, 146 * L, 140 * L]));
    g.addColorStop(1, F.rgb([104 * L, 100 * L, 96 * L]));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-r, 0);
    ctx.bezierCurveTo(-r * 1.1, -h * 0.7, -r * 0.4, -h * 1.02, r * 0.1, -h);
    ctx.bezierCurveTo(r * 0.8, -h * 0.98, r * 1.1, -h * 0.5, r, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = F.rgba([236 * L, 234 * L, 226 * L], 0.55);
    ctx.beginPath();
    ctx.ellipse(-r * 0.25, -h * 0.78, r * 0.32, h * 0.1, -0.3, 0, 6.3);
    ctx.fill();
    ctx.restore();
    // a glint so a child notices it in the crop
    if (o.st === 'field') {
      const tw = (cam.clock || 0) * 1.2 + o.ph;
      const k = Math.max(0, Math.sin(tw * 2.2)) ** 6;
      if (k > 0.05) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = k;
        F.fx.drawTwinkle(ctx, X - r * 0.2, Y - h * 0.95, Math.max(9, 0.75 * s) * (0.6 + 0.4 * k), 'rgb(255,250,220)');
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
    }
  }
  function drawCairn(ctx) {
    const c = IT.cairn;
    if (!c.n) return;
    const p = proj(c.x, 0, c.z);
    if (!p) return;
    const [X, Y, s] = p;
    const L = lit();
    const n = Math.min(c.n, 9);
    for (let i = 0; i < n; i++) {
      const row = i < 4 ? 0 : i < 7 ? 1 : 2;
      const inRow = row === 0 ? i : row === 1 ? i - 4 : i - 7;
      const cnt = row === 0 ? 4 : row === 1 ? 3 : 2;
      const x = X + (inRow - (cnt - 1) / 2) * 0.42 * s;
      const y = Y - row * 0.3 * s;
      F.fx.drawRock(ctx, x, y - 0.16 * s, 0.24 * s, L);
    }
  }

  // ---------------- straw heaps ----------------
  // shapes: mound, cone (stook), daruma (straw snowman), bunny, tower, scatter (fallen over)
  IT.addHeap = function (x, z) {
    const h = { x: x, z: z, n: 1, shape: 'mound', size: 0.6, last: 0, k: 0, wob: 0, pop: 1, fall: 0, fallDir: Math.random() < 0.5 ? -1 : 1, seed: Math.random() * 100, lean: 0 };
    IT.heaps.push(h);
    return h;
  };
  // returns the outcome id reached by this tap (or '')
  IT.tapHeap = function (h, now) {
    const dt = now - h.last;
    h.last = now;
    const fast = dt < 0.4;
    h.n++;
    h.pop = 1;
    h.wob = Math.min(1.4, h.wob + 0.6);
    switch (h.shape) {
      case 'mound':
        h.size = Math.min(1, h.size + 0.2);
        if (h.n >= 3) {
          if (fast) { h.shape = 'tower'; h.k = 1; return 'h-tower'; }
          h.shape = 'cone';
          return 'h-cone';
        }
        return 'h-mound';
      case 'cone':
        if (fast) { h.shape = 'tower'; h.k = 1; return 'h-tower'; }
        h.shape = 'daruma';
        return 'h-daruma';
      case 'daruma':
        if (fast) return '';
        h.shape = 'bunny';
        return 'h-bunny';
      case 'bunny':
        h.wob = 1.6;
        return 'h-bunny';
      case 'tower':
        if (fast) {
          h.k++;
          h.lean += 0.06 * h.fallDir;
          if (h.k >= 4) { h.shape = 'falling'; h.fall = 0; return 'h-topple'; }
        } else {
          h.wob = Math.max(0.2, h.wob - 0.8);
          h.lean *= 0.4;
        }
        return 'h-tower';
      case 'falling':
        return '';
      case 'scatter':
        h.shape = 'mound';
        h.n = 1;
        h.size = 0.7;
        return 'h-mound';
    }
    return '';
  };
  // how tall it looks (for tapping it on screen)
  IT.heapH = function (h) {
    switch (h.shape) {
      case 'mound': return Math.max(0.5, h.size * 0.7);
      case 'cone': return 2.0;
      case 'daruma': return 2.2;
      case 'bunny': return 2.6;
      case 'tower': case 'falling': return 0.9 + 0.55 * h.k;
    }
    return 0.4;
  };
  IT.heapSpecial = function (h) {
    return h.shape === 'cone' || h.shape === 'daruma' || h.shape === 'bunny' || h.shape === 'tower';
  };

  function strands(ctx, cx, cy, rx, ry, n, seed, a) {
    const r = F.rng(seed);
    ctx.lineWidth = Math.max(0.8, rx * 0.025);
    ctx.strokeStyle = strawC(1.08, a || 0.7);
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const u = r() * 2 - 1, v = r() * 2 - 1;
      if (u * u + v * v > 1) continue;
      const x = cx + u * rx, y = cy + v * ry;
      const ang = (r() - 0.5) * 1.6;
      const L = rx * (0.15 + r() * 0.2);
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(ang) * L, y + Math.sin(ang) * L * 0.6);
    }
    ctx.stroke();
  }
  function ball(ctx, x, y, r, seed) {
    const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r * 1.05);
    g.addColorStop(0, strawC(1.18));
    g.addColorStop(0.6, strawC(0.95));
    g.addColorStop(1, strawC(0.68));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 6.3);
    ctx.fill();
    strands(ctx, x, y, r * 0.9, r * 0.9, 26, seed);
  }
  function drawHeap(ctx, h) {
    const p = proj(h.x, 0, h.z);
    if (!p) return;
    const [X, Y, s] = p;
    if (X < -150 || X > cam.W + 150) return;
    const t = cam.clock || 0;
    const pop = 1 + 0.12 * Math.sin(h.pop * 12) * h.pop;
    const wob = Math.sin(t * 9 + h.seed) * 0.06 * h.wob;
    ctx.save();
    ctx.translate(X, Y);
    // shadow
    ctx.fillStyle = 'rgba(50,36,20,0.28)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 0.9 * s * (h.shape === 'scatter' ? 1.6 : 1), 0.22 * s, 0, 0, 6.3);
    ctx.fill();
    // lantern glow at the ending
    if (IT.lantern > 0 && h.shape !== 'scatter') {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = IT.lantern * (0.55 + 0.1 * Math.sin(t * 3 + h.seed));
      const r = 2.2 * s;
      ctx.drawImage(F.tex.glow, -r, -r * 1.3, r * 2, r * 2);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.rotate(wob + h.lean);
    ctx.scale(1 / pop, pop);
    const S = s;
    switch (h.shape) {
      case 'mound': {
        const r = h.size * S, hh = h.size * 0.7 * S;
        const g = ctx.createLinearGradient(0, -hh, 0, 0);
        g.addColorStop(0, strawC(1.15));
        g.addColorStop(1, strawC(0.7));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(0, 0, r, hh, 0, Math.PI, 0);
        ctx.fill();
        strands(ctx, 0, -hh * 0.45, r * 0.85, hh * 0.45, 30, h.seed);
        break;
      }
      case 'cone': {
        // stook ("nio"): a fat cone with a tied top knot and a rope band
        const r = 0.85 * S, hh = 1.9 * S;
        const g = ctx.createLinearGradient(-r, 0, r, 0);
        g.addColorStop(0, strawC(1.15));
        g.addColorStop(0.6, strawC(0.95));
        g.addColorStop(1, strawC(0.7));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(-r, 0);
        ctx.quadraticCurveTo(-r * 1.05, -hh * 0.55, 0, -hh);
        ctx.quadraticCurveTo(r * 1.05, -hh * 0.55, r, 0);
        ctx.closePath();
        ctx.fill();
        strands(ctx, 0, -hh * 0.42, r * 0.75, hh * 0.38, 40, h.seed);
        ctx.strokeStyle = F.rgba([150 * lit(), 100 * lit(), 50 * lit()], 0.9);
        ctx.lineWidth = Math.max(1, 0.06 * S);
        ctx.beginPath();
        ctx.ellipse(0, -hh * 0.62, r * 0.45, 0.06 * S, 0, 0, Math.PI);
        ctx.stroke();
        // top knot
        ctx.strokeStyle = strawC(1.1);
        ctx.lineWidth = Math.max(1, 0.04 * S);
        ctx.beginPath();
        for (let i = -2; i <= 2; i++) {
          ctx.moveTo(0, -hh + 0.05 * S);
          ctx.lineTo(i * 0.08 * S, -hh - 0.25 * S);
        }
        ctx.stroke();
        break;
      }
      case 'daruma':
      case 'bunny': {
        const r1 = 0.62 * S, r2 = 0.42 * S;
        ball(ctx, 0, -r1, r1, h.seed);
        const hy = -r1 * 2 - r2 * 0.75;
        if (h.shape === 'bunny') {
          const ew = Math.sin(t * 5 + h.seed) * 0.12 * (0.4 + h.wob);
          for (const sd of [-1, 1]) {
            ctx.save();
            ctx.translate(sd * r2 * 0.45, hy - r2 * 0.7);
            ctx.rotate(sd * 0.18 + ew * sd);
            ctx.fillStyle = strawC(1.0);
            ctx.beginPath();
            ctx.ellipse(0, -r2 * 0.9, r2 * 0.28, r2 * 1.0, 0, 0, 6.3);
            ctx.fill();
            ctx.fillStyle = F.rgba([240 * lit(), 180 * lit(), 160 * lit()], 0.8);
            ctx.beginPath();
            ctx.ellipse(0, -r2 * 0.9, r2 * 0.12, r2 * 0.7, 0, 0, 6.3);
            ctx.fill();
            ctx.restore();
          }
        }
        ball(ctx, 0, hy, r2, h.seed + 7);
        // friendly face: two dot eyes and a smile
        ctx.fillStyle = F.rgb([70 * lit(), 50 * lit(), 30 * lit()]);
        const ey = hy - r2 * 0.1;
        ctx.beginPath();
        ctx.arc(-r2 * 0.32, ey, Math.max(1, r2 * 0.09), 0, 6.3);
        ctx.arc(r2 * 0.32, ey, Math.max(1, r2 * 0.09), 0, 6.3);
        ctx.fill();
        ctx.strokeStyle = F.rgb([70 * lit(), 50 * lit(), 30 * lit()]);
        ctx.lineWidth = Math.max(1, r2 * 0.06);
        ctx.beginPath();
        ctx.arc(0, ey + r2 * 0.12, r2 * 0.25, 0.3, Math.PI - 0.3);
        ctx.stroke();
        if (h.shape === 'daruma') {
          // straw hat
          ctx.fillStyle = strawC(0.85);
          ctx.beginPath();
          ctx.ellipse(0, hy - r2 * 0.75, r2 * 1.15, r2 * 0.22, 0, 0, 6.3);
          ctx.fill();
          ctx.fillStyle = strawC(1.05);
          ctx.beginPath();
          ctx.moveTo(-r2 * 0.6, hy - r2 * 0.78);
          ctx.quadraticCurveTo(0, hy - r2 * 1.6, r2 * 0.6, hy - r2 * 0.78);
          ctx.fill();
          ctx.fillStyle = F.rgba([200 * lit(), 60 * lit(), 40 * lit()], 0.9);
          ctx.fillRect(-r2 * 0.6, hy - r2 * 0.95, r2 * 1.2, r2 * 0.14);
        }
        break;
      }
      case 'tower':
      case 'falling': {
        const hh = (0.9 + 0.55 * h.k) * S, w = 0.42 * S;
        if (h.shape === 'falling') ctx.rotate(h.fallDir * h.fall * h.fall * 1.45);
        const g = ctx.createLinearGradient(-w, 0, w, 0);
        g.addColorStop(0, strawC(1.15));
        g.addColorStop(1, strawC(0.72));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(-w * 1.15, 0);
        ctx.lineTo(-w * 0.85, -hh);
        ctx.quadraticCurveTo(0, -hh - w * 0.6, w * 0.85, -hh);
        ctx.lineTo(w * 1.15, 0);
        ctx.closePath();
        ctx.fill();
        strands(ctx, 0, -hh * 0.5, w * 0.9, hh * 0.48, 34, h.seed);
        ctx.strokeStyle = F.rgba([150 * lit(), 100 * lit(), 50 * lit()], 0.8);
        ctx.lineWidth = Math.max(1, 0.05 * S);
        for (let i = 1; i <= h.k; i++) {
          const y = -hh * (i / (h.k + 1));
          ctx.beginPath();
          ctx.moveTo(-w, y);
          ctx.lineTo(w, y);
          ctx.stroke();
        }
        break;
      }
      case 'scatter': {
        ctx.fillStyle = strawC(0.9, 0.8);
        ctx.beginPath();
        ctx.ellipse(0, -0.05 * S, 1.4 * S, 0.14 * S, 0, 0, 6.3);
        ctx.fill();
        strands(ctx, 0, -0.08 * S, 1.6 * S, 0.18 * S, 60, h.seed, 0.9);
        break;
      }
    }
    ctx.restore();
  }

  // ---------------- spilt grain piles ----------------
  IT.addPile = function (x, z, amt) {
    let p = IT.nearest(IT.piles, x, z, 1.3);
    if (!p) {
      p = { x: x, z: z, amt: 0, seed: Math.random() * 100 };
      IT.piles.push(p);
    }
    p.amt += amt;
    return p;
  };
  IT.pileAmt = function () {
    let a = 0;
    for (const p of IT.piles) a += p.amt;
    return a;
  };
  function drawPile(ctx, o) {
    const p = proj(o.x, 0, o.z);
    if (!p) return;
    const [X, Y, s] = p;
    const L = lit();
    const r = (0.3 + Math.sqrt(o.amt) * 2.4) * s, h = r * 0.42;
    const g = ctx.createLinearGradient(0, Y - h, 0, Y);
    g.addColorStop(0, F.rgb([236 * L, 196 * L, 110 * L]));
    g.addColorStop(1, F.rgb([178 * L, 136 * L, 64 * L]));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(X, Y, r, h, 0, Math.PI, 0);
    ctx.ellipse(X, Y, r, h * 0.3, 0, 0, Math.PI);
    ctx.fill();
    const rr = F.rng(o.seed | 0);
    ctx.fillStyle = F.rgb([250 * L, 220 * L, 140 * L]);
    const n = Math.min(40, 8 + (o.amt * 200) | 0);
    for (let i = 0; i < n; i++) {
      const u = rr() * 2 - 1, v = rr();
      ctx.fillRect(X + u * r * 0.85, Y - v * h * (1 - u * u) * 0.9, Math.max(1, 0.04 * s), Math.max(1, 0.03 * s));
    }
  }

  // ---------------- fallen ears ----------------
  IT.addEar = function (x, z) {
    if (IT.ears.length > 70) return;
    IT.ears.push({ x: x, z: z, a: Math.random() * 6.28 });
  };
  function drawEarItem(ctx, o) {
    const p = proj(o.x, 0.03, o.z);
    if (!p) return;
    F.fx.drawEar(ctx, p[0], p[1], p[2], o.a, lit());
  }

  // ---------------- go-there flag ----------------
  function drawFlag(ctx, o) {
    const p = proj(o.x, 0, o.z);
    if (!p) return;
    const [X, Y, s] = p;
    const k = Math.min(1, o.t * 4) * (o.gone ? Math.max(0, 1 - o.gone * 3) : 1);
    if (k <= 0) return;
    const H = 2.2 * s * k;
    ctx.strokeStyle = 'rgb(240,240,232)';
    ctx.lineWidth = Math.max(1.5, 0.06 * s);
    ctx.beginPath();
    ctx.moveTo(X, Y);
    ctx.lineTo(X, Y - H);
    ctx.stroke();
    const t = cam.clock || 0;
    ctx.fillStyle = 'rgb(226,60,50)';
    ctx.beginPath();
    ctx.moveTo(X, Y - H);
    ctx.quadraticCurveTo(X + 0.4 * s * k, Y - H + 0.1 * s * Math.sin(t * 8), X + 0.85 * s * k, Y - H + 0.25 * s * k + 0.05 * s * Math.sin(t * 8 + 1));
    ctx.lineTo(X, Y - H + 0.55 * s * k);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = Math.max(1, 0.04 * s);
    ctx.beginPath();
    ctx.ellipse(X, Y, 0.5 * s * (1 + 0.15 * Math.sin(t * 5)), 0.14 * s, 0, 0, 6.3);
    ctx.stroke();
  }

  // ---------------- update ----------------
  IT.update = function (dt) {
    for (const o of IT.stones) if (o.wig > 0) o.wig = Math.max(0, o.wig - dt * 1.5);
    for (let i = IT.heaps.length - 1; i >= 0; i--) {
      const h = IT.heaps[i];
      h.pop = Math.max(0, h.pop - dt * 2.5);
      h.wob = Math.max(h.shape === 'tower' ? 0.25 * h.k : 0, h.wob - dt * 0.8);
      if (h.shape === 'falling') {
        h.fall += dt * 1.3;
        if (h.fall >= 1) {
          h.shape = 'scatter';
          h.k = 0;
          h.lean = 0;
          if (IT.onTopple) IT.onTopple(h);
        }
      }
    }
    for (let i = IT.piles.length - 1; i >= 0; i--) if (IT.piles[i].amt < 0.002) IT.piles.splice(i, 1);
    if (IT.flag) {
      IT.flag.t += dt;
      if (IT.flag.gone) {
        IT.flag.gone += dt;
        if (IT.flag.gone > 0.4) IT.flag = null;
      }
    }
  };

  // depth-sorted draw list for the field renderer
  const list = [];
  IT.drawList = function (extra) {
    list.length = 0;
    for (const o of IT.stones) if (o.st === 'field' || o.st === 'loose') list.push({ z: o.z, draw: (c) => drawStone(c, o) });
    for (const h of IT.heaps) list.push({ z: h.z, draw: (c) => drawHeap(c, h) });
    for (const o of IT.piles) list.push({ z: o.z, draw: (c) => drawPile(c, o) });
    for (const o of IT.ears) list.push({ z: o.z, draw: (c) => drawEarItem(c, o) });
    if (IT.flag) list.push({ z: IT.flag.z, draw: (c) => drawFlag(c, IT.flag) });
    if (IT.cairn.n) list.push({ z: IT.cairn.z, draw: drawCairn });
    for (const b of F.fx.groundBirds()) list.push({ z: b.z, draw: (c) => F.fx.drawGroundBird(c, b) });
    if (extra) for (const e of extra) list.push(e);
    list.sort((a, b) => b.z - a.z);
    return list;
  };
  // items in front of the field (z < field start) are drawn by the caller after the verge grass
  IT.drawStuckStone = function (ctx, inst, lz, wig) {
    const w = F.xLocalH(inst, [4.3, 0.5, lz], []);
    const p = proj(w[0], w[1], w[2]);
    if (!p) return;
    const L = lit();
    const r = 0.5 * p[2];
    const t = cam.clock || 0;
    ctx.save();
    ctx.translate(p[0], p[1] - Math.abs(Math.sin(t * 2.2)) * 0.06 * p[2]);
    ctx.rotate(Math.sin(t * 40) * 0.12 * wig + Math.sin(t * 2.2) * 0.06);
    F.fx.drawRock(ctx, 0, 0, r, L);
    ctx.restore();
  };
})();
