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
    fws.length = 0;
    flies.length = 0;
  };

  X.add = function (type, x, y, z, vx, vy, vz, life, size, extra) {
    if (P.length >= MAXP) {
      // recycle the oldest particle that has no callback waiting
      let j = 0;
      while (j < P.length - 1 && (P[j].onDone || P[j].onLand)) j++;
      P.splice(j, 1);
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
        if (p.onDone) { const cb = p.onDone; p.onDone = null; cb(p); }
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
      } else if (p.t === 'grain' || p.t === 'ear' || p.t === 'rock') {
        p.vy -= 9.8 * dt;
        if (p.t === 'ear') p.spin += dt * p.vs;
      } else if (p.t === 'arc') {
        // flies from a to b along a parabola, then calls back
        const f = 1 - p.life / p.max;
        p.x = p.ax + (p.bx - p.ax) * f;
        p.z = p.az + (p.bz - p.az) * f;
        p.y = p.ay + (p.by - p.ay) * f + p.h * 4 * f * (1 - f);
        continue;
      } else if (p.t === 'spark') {
        p.vy *= 1 - dt * 2;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.02 && p.t !== 'dust' && p.t !== 'smoke' && p.t !== 'spark') {
        if (p.onLand) { const cb = p.onLand; p.onLand = null; cb(p); p.life = 0.001; }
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
      } else if (p.t === 'ear') {
        X.drawEar(ctx, sx, sy, s, p.spin, lit);
      } else if (p.t === 'rock') {
        ctx.fillStyle = F.rgb([150 * lit, 146 * lit, 140 * lit]);
        ctx.beginPath();
        ctx.ellipse(sx, sy, p.size * s, p.size * s * 0.8, 0, 0, 6.3);
        ctx.fill();
      } else if (p.t === 'arc') {
        if (p.k === 'grain') {
          ctx.fillStyle = grainCol;
          const w = Math.max(1.5, 0.06 * s);
          for (let j = 0; j < 3; j++) ctx.fillRect(sx + (j - 1) * w * 1.3, sy + ((j * 7) % 3) * w * 0.5, w, w * 1.3);
        } else if (p.k === 'ear') {
          X.drawEar(ctx, sx, sy, s, p.r * 6 + p.life * 8, lit);
        } else if (p.k === 'rock') {
          X.drawRock(ctx, sx, sy, p.size * s, lit);
        } else if (p.k === 'straw') {
          ctx.strokeStyle = chaffCol;
          ctx.lineWidth = Math.max(1, 0.03 * s);
          ctx.beginPath();
          const a = p.r * 6 + p.life * 9, L = 0.3 * s;
          ctx.moveTo(sx - Math.cos(a) * L, sy - Math.sin(a) * L * 0.5);
          ctx.lineTo(sx + Math.cos(a) * L, sy + Math.sin(a) * L * 0.5);
          ctx.stroke();
        }
      }
    }
    // twinkles on top (additive)
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < P.length; i++) {
      const p = P[i];
      if (p.t !== 'spark') continue;
      const dz = p.z - cam.z;
      if (dz < 1) continue;
      const s = cam.f / dz;
      const sx = cam.cx + (p.x - cam.x) * s, sy = cam.yH - (p.y - cam.y) * s;
      const f = p.life / p.max;
      const r = Math.max(3, p.size * s) * (0.4 + 0.6 * Math.sin(f * Math.PI));
      ctx.globalAlpha = Math.min(1, f * 2);
      X.drawTwinkle(ctx, sx, sy, r, p.col || 'rgb(255,236,150)');
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  };

  // 4-point sparkle
  X.drawTwinkle = function (ctx, x, y, r, col) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.quadraticCurveTo(x, y, x, y + r);
    ctx.quadraticCurveTo(x, y, x - r, y);
    ctx.quadraticCurveTo(x, y, x, y - r);
    ctx.fill();
  };
  // a single wheat ear (lying or tumbling)
  X.drawEar = function (ctx, sx, sy, s, ang, lit) {
    const L = 0.13 * s, Wd = Math.max(1.2, 0.028 * s);
    const c = Math.cos(ang), sn = Math.sin(ang) * 0.6;
    ctx.strokeStyle = F.rgb([190 * lit, 150 * lit, 70 * lit]);
    ctx.lineWidth = Math.max(1, 0.01 * s);
    ctx.beginPath();
    ctx.moveTo(sx - c * L * 1.2, sy - sn * L * 1.2);
    ctx.lineTo(sx, sy);
    ctx.stroke();
    ctx.fillStyle = F.rgb([226 * lit, 178 * lit, 84 * lit]);
    ctx.beginPath();
    ctx.ellipse(sx + c * L * 0.5, sy + sn * L * 0.5, L * 0.55, Wd, Math.atan2(sn, c), 0, 6.3);
    ctx.fill();
  };
  X.drawRock = function (ctx, sx, sy, r, lit) {
    ctx.fillStyle = F.rgb([142 * lit, 138 * lit, 132 * lit]);
    ctx.beginPath();
    ctx.ellipse(sx, sy, r, r * 0.82, 0, 0, 6.3);
    ctx.fill();
    ctx.fillStyle = F.rgb([186 * lit, 182 * lit, 176 * lit]);
    ctx.beginPath();
    ctx.ellipse(sx - r * 0.25, sy - r * 0.3, r * 0.45, r * 0.3, -0.3, 0, 6.3);
    ctx.fill();
  };
  // fly something from a to b in an arc
  X.arc = function (kind, a, b, h, T, onDone, size) {
    const p = X.add('arc', a[0], a[1], a[2], 0, 0, 0, T, size || 0.2);
    p.k = kind;
    p.ax = a[0]; p.ay = a[1]; p.az = a[2];
    p.bx = b[0]; p.by = b[1]; p.bz = b[2];
    p.h = h;
    p.onDone = onDone;
    return p;
  };
  X.sparks = function (x, y, z, n, spread, col) {
    for (let i = 0; i < n; i++) {
      const p = X.add('spark', x + (Math.random() - 0.5) * spread, y + Math.random() * spread * 0.5, z + (Math.random() - 0.5) * spread * 0.4, (Math.random() - 0.5) * 1.2, 0.8 + Math.random() * 1.4, (Math.random() - 0.5) * 0.6, 0.6 + Math.random() * 0.5, 0.16 + Math.random() * 0.1);
      if (col) p.col = col;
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
      } else if (b.kind === 'sparrow') {
        updSparrow(b, dt, i);
      } else if (b.kind === 'bfly') {
        b.life -= dt;
        b.ph += dt;
        b.x += (Math.sin(b.ph * 1.3 + b.seed) * 1.2 + b.vx) * dt;
        b.z += (Math.cos(b.ph * 0.9 + b.seed) * 0.8) * dt;
        b.y = Math.max(0.3, b.y + (0.25 + Math.sin(b.ph * 2.1 + b.seed) * 0.9) * dt);
        if (b.life <= 0) birds.splice(i, 1);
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

  // ---------------- sparrows: fly in, hop & peck, fly away ----------------
  // target: {x, z, eat(dt) -> bool still food}
  X.addSparrow = function (x, z, eat) {
    const side = Math.random() < 0.5 ? -1 : 1;
    const b = { kind: 'sparrow', st: 'in', x: x + side * (14 + Math.random() * 8), y: 7 + Math.random() * 4, z: z + 6 + Math.random() * 6, tx: x + (Math.random() - 0.5) * 1.2, tz: z + (Math.random() - 0.5) * 0.8, flap: Math.random() * 6, t: 0, eat: eat, hopT: 0.5, peck: 0, dir: -side };
    b.sx = b.x; b.sy = b.y; b.sz = b.z;
    b.T = 1.6 + Math.random() * 0.8;
    birds.push(b);
    return b;
  };
  X.scare = function (x, z, r) {
    for (const b of birds) if (b.kind === 'sparrow' && b.st === 'ground' && Math.hypot(b.x - x, b.z - z) < r) { b.st = 'out'; b.t = 0; }
  };
  X.sparrowCount = function () {
    let n = 0;
    for (const b of birds) if (b.kind === 'sparrow') n++;
    return n;
  };
  function updSparrow(b, dt, i) {
    b.t += dt;
    if (b.st === 'in') {
      const f = Math.min(1, b.t / b.T);
      const e = 1 - (1 - f) * (1 - f);
      b.x = b.sx + (b.tx - b.sx) * e;
      b.z = b.sz + (b.tz - b.sz) * e;
      b.y = b.sy * (1 - e) + Math.sin(f * Math.PI) * 1.5;
      b.dir = b.tx > b.sx ? 1 : -1;
      if (f >= 1) { b.st = 'ground'; b.t = 0; b.y = 0; }
    } else if (b.st === 'ground') {
      b.hopT -= dt;
      b.peck = Math.max(0, b.peck - dt * 3);
      if (b.hopT < 0) {
        if (Math.random() < 0.6) b.peck = 1;
        else {
          b.dir = Math.random() < 0.5 ? -1 : 1;
          b.hx = b.x + b.dir * (0.15 + Math.random() * 0.25);
          b.hz = b.z + (Math.random() - 0.5) * 0.2;
          b.hop = 0.25;
        }
        b.hopT = 0.35 + Math.random() * 0.7;
      }
      if (b.hop > 0) {
        b.hop -= dt;
        b.x += (b.hx - b.x) * Math.min(1, dt * 10);
        b.z += (b.hz - b.z) * Math.min(1, dt * 10);
        b.y = Math.sin(Math.max(0, b.hop) / 0.25 * Math.PI) * 0.12;
      } else b.y = 0;
      if (b.eat && !b.eat(dt, b)) { b.st = 'out'; b.t = 0; }
      if (b.t > 40) { b.st = 'out'; b.t = 0; }
    } else {
      b.y += dt * 3.5;
      b.x += b.dir * dt * 6;
      b.z += dt * 3;
      if (b.t > 4) birds.splice(i, 1);
    }
  }
  function drawSparrowPerched(ctx, sx, sy, sz, dir, peck, lit) {
    const body = F.rgb([140 * lit, 104 * lit, 70 * lit]);
    const belly = F.rgb([214 * lit, 196 * lit, 170 * lit]);
    const head = F.rgb([120 * lit, 76 * lit, 50 * lit]);
    const d = dir;
    const pk = peck * 0.5;
    // tail
    ctx.fillStyle = head;
    ctx.beginPath();
    ctx.moveTo(sx - d * sz * 0.25, sy - sz * 0.32);
    ctx.lineTo(sx - d * sz * 0.62, sy - sz * 0.52);
    ctx.lineTo(sx - d * sz * 0.58, sy - sz * 0.38);
    ctx.closePath();
    ctx.fill();
    // body
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.ellipse(sx, sy - sz * 0.34, sz * 0.34, sz * 0.24, d * (0.15 + pk), 0, 6.3);
    ctx.fill();
    ctx.fillStyle = belly;
    ctx.beginPath();
    ctx.ellipse(sx + d * sz * 0.06, sy - sz * 0.26, sz * 0.2, sz * 0.13, d * 0.2, 0, 6.3);
    ctx.fill();
    // head
    const hx = sx + d * sz * (0.3 + pk * 0.25), hy = sy - sz * (0.56 - pk * 0.4);
    ctx.fillStyle = head;
    ctx.beginPath();
    ctx.arc(hx, hy, sz * 0.17, 0, 6.3);
    ctx.fill();
    ctx.fillStyle = belly;
    ctx.beginPath();
    ctx.arc(hx + d * sz * 0.04, hy + sz * 0.07, sz * 0.09, 0, 6.3);
    ctx.fill();
    ctx.fillStyle = 'rgb(30,26,24)';
    ctx.beginPath();
    ctx.arc(hx + d * sz * 0.08, hy - sz * 0.03, Math.max(0.8, sz * 0.035), 0, 6.3);
    ctx.fill();
    ctx.fillStyle = F.rgb([90 * lit, 80 * lit, 60 * lit]);
    ctx.beginPath();
    ctx.moveTo(hx + d * sz * 0.15, hy - sz * 0.03);
    ctx.lineTo(hx + d * sz * 0.27, hy + sz * 0.01);
    ctx.lineTo(hx + d * sz * 0.15, hy + sz * 0.05);
    ctx.fill();
    // legs
    ctx.strokeStyle = 'rgb(110,80,60)';
    ctx.lineWidth = Math.max(0.7, sz * 0.03);
    ctx.beginPath();
    ctx.moveTo(sx - sz * 0.05, sy - sz * 0.14);
    ctx.lineTo(sx - sz * 0.06, sy);
    ctx.moveTo(sx + sz * 0.07, sy - sz * 0.14);
    ctx.lineTo(sx + sz * 0.08, sy);
    ctx.stroke();
  }
  // perched sparrows are drawn with the field (depth-sorted); flying ones with the other birds
  X.groundBirds = function () {
    const out = [];
    for (const b of birds) if (b.kind === 'sparrow' && b.st === 'ground') out.push(b);
    return out;
  };
  X.drawGroundBird = function (ctx, b) {
    const dz = b.z - cam.z;
    if (dz < 1) return;
    const s = cam.f / dz;
    const sx = cam.cx + (b.x - cam.x) * s, sy = cam.yH - (b.y - cam.y) * s;
    if (sx < -30 || sx > cam.W + 30 || sy < -30 || sy > cam.H + 30) return;
    const lit = F.light.amb[0] * 0.8 + F.light.sun[0] * 0.5;
    drawSparrowPerched(ctx, sx, sy, Math.max(5, 0.3 * s), b.dir, b.peck, lit);
  };

  // ---------------- butterflies (meadow) ----------------
  const BCOL = ['rgb(250,250,240)', 'rgb(250,226,90)', 'rgb(190,210,250)', 'rgb(250,200,120)'];
  X.addButterfly = function (x, z) {
    birds.push({ kind: 'bfly', x: x, y: 0.4, z: z, ph: Math.random() * 6, seed: Math.random() * 6, vx: (Math.random() - 0.5) * 1.5, life: 6 + Math.random() * 4, col: BCOL[(Math.random() * BCOL.length) | 0], flap: 0 });
  };
  function drawButterfly(ctx, sx, sy, sz, flap, col) {
    const w = 0.35 + 0.65 * Math.abs(Math.sin(flap));
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.ellipse(sx - sz * 0.32 * w, sy - sz * 0.1, sz * 0.32 * w, sz * 0.3, 0.3, 0, 6.3);
    ctx.ellipse(sx + sz * 0.32 * w, sy - sz * 0.1, sz * 0.32 * w, sz * 0.3, -0.3, 0, 6.3);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(sx - sz * 0.22 * w, sy + sz * 0.18, sz * 0.2 * w, sz * 0.18, -0.3, 0, 6.3);
    ctx.ellipse(sx + sz * 0.22 * w, sy + sz * 0.18, sz * 0.2 * w, sz * 0.18, 0.3, 0, 6.3);
    ctx.fill();
    ctx.fillStyle = 'rgb(60,50,50)';
    ctx.fillRect(sx - Math.max(0.6, sz * 0.04), sy - sz * 0.3, Math.max(1.2, sz * 0.08), sz * 0.6);
  }

  // ---------------- fireworks (ending) & fireflies (night) ----------------
  const fws = [];
  const FWC = [[255, 150, 170], [255, 220, 120], [150, 220, 255], [190, 255, 170], [230, 170, 255]];
  X.firework = function (x, y, z) {
    const col = FWC[(Math.random() * FWC.length) | 0];
    const col2 = FWC[(Math.random() * FWC.length) | 0];
    const n = 34;
    const parts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, e = (Math.random() - 0.5) * 1.2;
      const sp = 9 + Math.random() * 2;
      parts.push([Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp + Math.sin(a) * 1.5, Math.sin(a) * Math.cos(e) * sp * 0.6, i % 3 ? col : col2]);
    }
    fws.push({ x: x, y: y, z: z, t: 0, parts: parts, rise: 1.2 });
  };
  const flies = [];
  X.addFireflies = function (n, x0, x1, z0, z1) {
    for (let i = 0; i < n; i++) flies.push({ x: x0 + Math.random() * (x1 - x0), y: 0.5 + Math.random() * 1.6, z: z0 + Math.random() * (z1 - z0), ph: Math.random() * 6, sp: 0.6 + Math.random() * 0.8 });
  };
  X.updateSky = function (dt) {
    for (let i = fws.length - 1; i >= 0; i--) {
      const f = fws[i];
      f.t += dt;
      if (f.t > f.rise + 2.6) fws.splice(i, 1);
    }
    for (const q of flies) {
      q.ph += dt * q.sp;
      q.x += Math.sin(q.ph * 1.3) * dt * 0.4;
      q.y += Math.cos(q.ph * 0.9) * dt * 0.15;
      q.z += Math.sin(q.ph * 0.7 + 1) * dt * 0.3;
    }
  };
  X.drawSky = function (ctx) {
    if (!fws.length && !flies.length) return;
    ctx.globalCompositeOperation = 'lighter';
    for (const f of fws) {
      const dz = f.z - cam.z;
      if (dz < 5) continue;
      const s = cam.f / dz;
      if (f.t < f.rise) {
        // rising trail
        const y = f.y - 14 * (1 - f.t / f.rise);
        ctx.globalAlpha = 0.7;
        ctx.fillStyle = 'rgb(255,230,190)';
        const X0 = cam.cx + (f.x - cam.x) * s, Y0 = cam.yH - (y - cam.y) * s;
        ctx.fillRect(X0 - 1, Y0, 2, 8);
        continue;
      }
      const tt = f.t - f.rise;
      const k = Math.max(0, 1 - tt / 2.6);
      // a soft flash at the centre right after the burst
      if (tt < 0.5) {
        const X0 = cam.cx + (f.x - cam.x) * s, Y0 = cam.yH - (f.y - cam.y) * s, R = 9 * s * (0.4 + tt);
        ctx.globalAlpha = 0.5 * (1 - tt / 0.5);
        ctx.drawImage(F.tex.glow, X0 - R, Y0 - R, R * 2, R * 2);
      }
      const pos = (p, u) => {
        const e = (1 - Math.exp(-u * 2.2)) / 1.4, fall = 2.2 * u * u;
        const z = f.z + p[2] * e, ss = cam.f / (z - cam.z);
        return [cam.cx + (f.x + p[0] * e - cam.x) * ss, cam.yH - (f.y + p[1] * e - fall - cam.y) * ss, ss];
      };
      ctx.lineCap = 'round';
      for (const p of f.parts) {
        const a = pos(p, Math.max(0, tt - 0.25)), b = pos(p, tt);
        const r = Math.max(2, 0.4 * b[2]) * (0.6 + 0.4 * k);
        ctx.globalAlpha = k * (0.65 + 0.35 * Math.sin(tt * 20 + p[0]));
        ctx.strokeStyle = F.rgb(p[3]);
        ctx.lineWidth = r;
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.stroke();
      }
    }
    for (const q of flies) {
      const dz = q.z - cam.z;
      if (dz < 1) continue;
      const s = cam.f / dz;
      const b = Math.max(0, Math.sin(q.ph * 3));
      if (b < 0.05) continue;
      const X1 = cam.cx + (q.x - cam.x) * s, Y1 = cam.yH - (q.y - cam.y) * s;
      const r = Math.max(4, 0.5 * s);
      ctx.globalAlpha = 0.8 * b;
      ctx.drawImage(F.tex.glow, X1 - r, Y1 - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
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
      if (b.kind === 'sparrow') {
        if (b.st === 'ground') continue;
        drawBird(ctx, sx, sy, Math.max(5, 0.36 * s), b.flap, b.dir || 1, 'rgb(130,96,66)', false);
        continue;
      }
      if (b.kind === 'bfly') {
        drawButterfly(ctx, sx, sy, Math.max(5, 0.3 * s), b.flap * 1.6, b.col);
        continue;
      }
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
