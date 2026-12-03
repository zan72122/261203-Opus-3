// f73 — particles (dust, chaff, straw, grain, exhaust) and birds
(function () {
  'use strict';
  const F = window.F73;
  const cam = F.cam;
  const X = (F.fx = {});
  const P = [];
  const MAXP = 520;
  X.list = P;

  X.reset = function () {
    P.length = 0;
    birds.length = 0;
    flock.active = false;
  };

  X.add = function (type, x, y, z, vx, vy, vz, life, size, extra) {
    if (P.length >= MAXP) {
      // recycle the oldest small particle
      P.splice(0, 1);
    }
    const p = { t: type, x: x, y: y, z: z, vx: vx, vy: vy, vz: vz, life: life, max: life, size: size, k: (Math.random() * 3) | 0, r: Math.random() };
    if (extra) Object.assign(p, extra);
    P.push(p);
    return p;
  };

  X.update = function (dt, wind) {
    const wx = (wind || 1) * 0.9;
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i];
      p.life -= dt;
      if (p.life <= 0) {
        P.splice(i, 1);
        continue;
      }
      if (p.t === 'dust' || p.t === 'smoke') {
        p.vx += (wx * 0.8 - p.vx) * dt * 0.6;
        p.vz += (0.5 - p.vz) * dt * 0.4;
        p.vy += (0.25 - p.vy) * dt * 0.8;
        p.size += p.grow * dt;
      } else if (p.t === 'chaff') {
        p.vy -= 4.5 * dt;
        p.vx += (wx - p.vx) * dt * 1.6;
        p.vz *= 1 - dt * 1.2;
        p.vy *= 1 - dt * 1.1;
      } else if (p.t === 'straw') {
        p.vy -= 7 * dt;
        p.vx *= 1 - dt * 1.5;
        p.vz *= 1 - dt * 1.5;
      } else if (p.t === 'grain') {
        p.vy -= 9.8 * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.02 && p.t !== 'dust' && p.t !== 'smoke') {
        if (p.t === 'grain' || p.floorY !== undefined) { p.life = Math.min(p.life, 0.05); }
        p.y = 0.02;
        p.vx = p.vy = p.vz = 0;
        if (p.t === 'chaff' || p.t === 'straw') p.life = Math.min(p.life, 0.6);
      }
      if (p.floorY !== undefined && p.y < p.floorY && p.vy < 0) p.life = 0.001;
    }
  };

  X.draw = function (ctx, layer) {
    const T = F.tex;
    const tint = F.scene.tint;
    const lit = F.light.amb[0] * 0.7 + F.light.sun[0] * 0.5;
    // soft sprites first
    for (let i = 0; i < P.length; i++) {
      const p = P[i];
      if (p.t !== 'dust' && p.t !== 'smoke') continue;
      const dz = p.z - cam.z;
      if (dz < 1) continue;
      const s = cam.f / dz;
      const r = p.size * s;
      const sx = cam.cx + (p.x - cam.x) * s, sy = cam.yH - (p.y - cam.y) * s;
      if (sx + r < 0 || sx - r > cam.W || sy + r < 0 || sy - r > cam.H) continue;
      const f = p.life / p.max;
      const a = (p.t === 'dust' ? p.alpha || 0.32 : 0.18) * Math.min(1, (1 - f) * 6) * f;
      ctx.globalAlpha = a;
      ctx.drawImage(p.t === 'dust' ? T.dust[p.k] : T.smoke, sx - r, sy - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
    // small solid bits
    const chaffCol = F.rgb([226 * lit * tint[0] / 255, 200 * lit * tint[1] / 255, 140 * lit * tint[2] / 255]);
    const chaffCol2 = F.rgb([196 * lit * tint[0] / 255, 166 * lit * tint[1] / 255, 108 * lit * tint[2] / 255]);
    const grainCol = F.rgb([222 * lit, 178 * lit, 96 * lit]);
    for (let i = 0; i < P.length; i++) {
      const p = P[i];
      if (p.t === 'dust' || p.t === 'smoke') continue;
      const dz = p.z - cam.z;
      if (dz < 1) continue;
      const s = cam.f / dz;
      const sx = cam.cx + (p.x - cam.x) * s, sy = cam.yH - (p.y - cam.y) * s;
      if (sx < -10 || sx > cam.W + 10 || sy < -10 || sy > cam.H + 10) continue;
      if (p.t === 'chaff') {
        ctx.fillStyle = p.r > 0.5 ? chaffCol : chaffCol2;
        const w = Math.max(1, p.size * s);
        ctx.fillRect(sx, sy, w, w * (0.4 + p.r * 0.6));
      } else if (p.t === 'straw') {
        ctx.strokeStyle = p.r > 0.4 ? chaffCol : chaffCol2;
        ctx.lineWidth = Math.max(1, 0.025 * s);
        const L = p.size * s;
        const a = p.r * 6.28 + p.life * 3;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + Math.cos(a) * L, sy + Math.sin(a) * L * 0.5);
        ctx.stroke();
      } else if (p.t === 'grain') {
        ctx.fillStyle = grainCol;
        const w = Math.max(1, 0.045 * s);
        ctx.fillRect(sx, sy, w, w * 1.3);
      }
    }
  };

  // ---------------- grain stream ribbon ----------------
  X.drawStream = function (ctx, a, b, amt, time) {
    if (amt <= 0.01) return;
    // a: spout world pos, b: landing world pos
    const n = 10;
    const lit = F.light.amb[0] * 0.7 + F.light.sun[0] * 0.5;
    ctx.fillStyle = F.rgba([214 * lit, 168 * lit, 86 * lit], 0.85 * amt);
    ctx.beginPath();
    const L = [], Rr = [];
    for (let i = 0; i <= n; i++) {
      const f = i / n;
      const x = a[0] + (b[0] - a[0]) * f;
      const z = a[2] + (b[2] - a[2]) * f;
      const y = a[1] + (b[1] - a[1]) * f * f;
      const dz = z - cam.z;
      const s = cam.f / dz;
      const sx = cam.cx + (x - cam.x) * s, sy = cam.yH - (y - cam.y) * s;
      const w = (0.1 + 0.08 * f + 0.02 * Math.sin(time * 30 + i)) * s * amt;
      L.push([sx - w, sy]);
      Rr.push([sx + w, sy]);
    }
    ctx.moveTo(L[0][0], L[0][1]);
    for (const p of L) ctx.lineTo(p[0], p[1]);
    for (let i = Rr.length - 1; i >= 0; i--) ctx.lineTo(Rr[i][0], Rr[i][1]);
    ctx.closePath();
    ctx.fill();
  };

  // ---------------- birds ----------------
  const birds = [];
  X.birds = birds;
  // swallows swooping around a moving target
  X.addSwallows = function (n) {
    for (let i = 0; i < n; i++) birds.push({ kind: 'swallow', ph: Math.random() * 6.28, sp: 0.7 + Math.random() * 0.5, r: 6 + Math.random() * 6, h: 2 + Math.random() * 3, x: 0, y: 3, z: 0, flap: Math.random() * 6 });
  };
  // skylark rising from a point (tap)
  X.addLark = function (x, z) {
    birds.push({ kind: 'lark', x: x, y: 0.6, z: z, vx: (Math.random() - 0.5) * 3, vy: 3.5, vz: 2 + Math.random() * 2, life: 7, flap: 0 });
  };
  const flock = { active: false };
  X.startFlock = function () {
    flock.active = true;
    flock.t = 0;
    flock.list = [];
    for (let i = 0; i < 7; i++) {
      const row = Math.ceil(i / 2), side = i % 2 ? 1 : -1;
      flock.list.push({ dx: -row * 9, dz: side * row * 6, dy: (Math.random() - 0.5) * 2, flap: Math.random() * 6 });
    }
  };

  X.updateBirds = function (dt, target, time) {
    for (let i = birds.length - 1; i >= 0; i--) {
      const b = birds[i];
      b.flap += dt * (b.kind === 'lark' ? 22 : 14);
      if (b.kind === 'swallow') {
        if (!target) continue;
        b.ph += dt * b.sp;
        const tx = target.x + Math.cos(b.ph) * b.r + Math.sin(b.ph * 2.3) * 2;
        const tz = target.z + Math.sin(b.ph * 0.8) * 5 - 2;
        const ty = b.h + Math.sin(b.ph * 1.7) * 1.2;
        b.x += (tx - b.x) * Math.min(1, dt * 2.5);
        b.y += (ty - b.y) * Math.min(1, dt * 2.5);
        b.z += (tz - b.z) * Math.min(1, dt * 2.5);
        b.dir = Math.cos(b.ph) < 0 ? 1 : -1;
      } else if (b.kind === 'lark') {
        b.life -= dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
        b.vy *= 1 - dt * 0.15;
        b.dir = b.vx >= 0 ? 1 : -1;
        if (b.life <= 0) birds.splice(i, 1);
      }
    }
    if (flock.active) {
      flock.t += dt;
      if (flock.t > 40) flock.active = false;
    }
  };

  // side-view bird silhouette: swept wings that flap, small body, (forked) tail
  function drawBird(ctx, sx, sy, sz, flap, dir, col, swallow) {
    const w = Math.sin(flap); // -1..1 wing stroke
    const d = dir;
    ctx.fillStyle = col;
    // body
    ctx.beginPath();
    ctx.ellipse(sx, sy, sz * 0.34, sz * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();
    // head
    ctx.beginPath();
    ctx.arc(sx + sz * 0.3 * d, sy - sz * 0.03, sz * 0.085, 0, Math.PI * 2);
    ctx.fill();
    // tail
    ctx.beginPath();
    if (swallow) {
      ctx.moveTo(sx - sz * 0.25 * d, sy - sz * 0.03);
      ctx.lineTo(sx - sz * 0.78 * d, sy - sz * 0.13);
      ctx.lineTo(sx - sz * 0.5 * d, sy);
      ctx.lineTo(sx - sz * 0.78 * d, sy + sz * 0.11);
      ctx.lineTo(sx - sz * 0.25 * d, sy + sz * 0.04);
    } else {
      ctx.moveTo(sx - sz * 0.25 * d, sy - sz * 0.05);
      ctx.lineTo(sx - sz * 0.55 * d, sy - sz * 0.07);
      ctx.lineTo(sx - sz * 0.55 * d, sy + sz * 0.07);
      ctx.lineTo(sx - sz * 0.25 * d, sy + sz * 0.05);
    }
    ctx.fill();
    // two wings (far wing a little behind & paler)
    for (let k = 0; k < 2; k++) {
      const off = k === 0 ? -0.06 : 0.04;
      const span = (swallow ? 0.95 : 0.8) * (k === 0 ? 0.85 : 1);
      const tipX = sx - sz * (swallow ? 0.45 : 0.25) * d + sz * off * d;
      const tipY = sy - sz * span * w;
      const shX = sx + sz * 0.08 * d, shY = sy - sz * 0.04;
      ctx.globalAlpha = k === 0 ? 0.75 : 1;
      ctx.beginPath();
      ctx.moveTo(shX, shY);
      ctx.quadraticCurveTo(shX - sz * 0.05 * d, (shY + tipY) / 2 - sz * 0.12 * Math.abs(w), tipX, tipY);
      ctx.quadraticCurveTo(sx - sz * 0.12 * d, (shY + tipY) / 2 + sz * 0.05, sx - sz * 0.16 * d, sy);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  X.drawBirds = function (ctx, time) {
    const dark = F.rgb(F.mixc([34, 34, 44], F.scene.sky.hor, 0.05));
    for (const b of birds) {
      const dz = b.z - cam.z;
      if (dz < 1) continue;
      const s = cam.f / dz;
      const sx = cam.cx + (b.x - cam.x) * s, sy = cam.yH - (b.y - cam.y) * s;
      if (sx < -30 || sx > cam.W + 30 || sy < -30 || sy > cam.H + 30) continue;
      const size = Math.max(4, (b.kind === 'lark' ? 0.32 : 0.36) * s);
      drawBird(ctx, sx, sy, size, b.flap, b.dir || 1, b.kind === 'lark' ? 'rgb(96,78,58)' : dark, b.kind === 'swallow');
    }
    if (flock.active) {
      const t = flock.t;
      const bx = -180 + t * 11, by = 70 + t * 0.4, bz = 260;
      const sil = F.rgb(F.mixc([30, 26, 34], F.scene.sky.hor, 0.15));
      for (const m of flock.list) {
        const x = bx + m.dx, y = by + m.dy, z = bz + m.dz;
        const dz = z - cam.z;
        const s = cam.f / dz;
        const sx = cam.cx + (x - cam.x) * s, sy = cam.yH - (y - cam.y) * s;
        drawBird(ctx, sx, sy, Math.max(3, 1.1 * s), m.flap + time * 7, 1, sil, false);
      }
    }
  };
})();
