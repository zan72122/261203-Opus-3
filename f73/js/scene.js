// f73 — sky, sun, clouds, mountains, tree lines, ground, road, farm (everything except our wheat field)
(function () {
  'use strict';
  const F = window.F73;
  const cam = F.cam;
  const S = (F.scene = {});

  // world layout of our field
  const WL = (F.WL = { X0: -30, X1: 30, Z0: 0, LW: 8, NL: 4 });
  WL.Z1 = WL.Z0 + WL.LW * WL.NL;

  // ---------------- time of day ----------------
  const SKY_TOP = [[0, [64, 128, 208]], [0.55, [72, 122, 198]], [0.85, [84, 104, 176]], [1.0, [74, 82, 150]], [1.14, [34, 38, 88]]];
  const SKY_MID = [[0, [138, 188, 234]], [0.55, [160, 190, 226]], [0.85, [226, 180, 156]], [1.0, [242, 150, 108]], [1.14, [150, 92, 110]]];
  const SKY_HOR = [[0, [218, 230, 236]], [0.55, [236, 228, 208]], [0.85, [255, 206, 146]], [1.0, [255, 172, 96]], [1.14, [214, 112, 78]]];
  const SUN_C = [[0, [1.1, 1.04, 0.94]], [0.55, [1.1, 0.98, 0.84]], [0.85, [1.12, 0.84, 0.6]], [1.0, [1.05, 0.62, 0.38]], [1.14, [0.42, 0.28, 0.28]]];
  const AMB_C = [[0, [0.5, 0.54, 0.62]], [0.6, [0.5, 0.52, 0.58]], [1.0, [0.42, 0.36, 0.44]], [1.14, [0.28, 0.26, 0.38]]];
  const TINT = [[0, [255, 255, 255]], [0.55, [255, 250, 238]], [0.85, [255, 222, 186]], [1.0, [255, 186, 140]], [1.14, [150, 120, 160]]];

  S.tod = 0;
  S.sky = { top: [0, 0, 0], mid: [0, 0, 0], hor: [0, 0, 0] };
  S.setTOD = function (tod) {
    S.tod = tod;
    const t = F.clamp(tod, 0, 1);
    const A = ((222 + 111 * Math.pow(t, 2.1)) * Math.PI) / 180;
    let E;
    if (tod <= 1) E = F.lerp(44, 1.0, Math.pow(t, 0.85));
    else E = F.lerp(1.0, -3.5, F.clamp((tod - 1) / 0.14, 0, 1));
    E = (E * Math.PI) / 180;
    const L = F.light;
    L.dir = [Math.sin(A) * Math.cos(E), Math.sin(E), Math.cos(A) * Math.cos(E)];
    L.sun = F.pal(SUN_C, tod);
    L.amb = F.pal(AMB_C, tod);
    // keep a little light even when the sun is very low
    if (L.dir[1] < 0.05) {
      const k = F.clamp((L.dir[1] + 0.06) / 0.11, 0, 1);
      L.sun = L.sun.map((v) => v * (0.35 + 0.65 * k));
    }
    S.sky.top = F.pal(SKY_TOP, tod);
    S.sky.mid = F.pal(SKY_MID, tod);
    S.sky.hor = F.pal(SKY_HOR, tod);
    S.tint = F.pal(TINT, tod);
    F.skyRefl = F.mixc(S.sky.mid, S.sky.hor, 0.4);
    S.sunE = E;
  };

  // haze blend for distant things
  S.haze = function (c, dz, k) {
    const h = 1 - Math.exp(-dz / (k || 900));
    return F.mixc(c, S.sky.hor, F.clamp(h, 0, 0.92));
  };

  // ---------------- precomputed geometry ----------------
  const R = F.rng(4242);
  const ranges = [];
  function mkRange(z, x0, x1, step, base, amp, seed) {
    const r = F.rng(seed);
    const pts = [];
    const p1 = r() * 6, p2 = r() * 6, p3 = r() * 6;
    const xv = -0.5 * (z + 46);
    const wv = z * 0.16;
    for (let x = x0; x <= x1; x += step) {
      let h = base + amp * (0.5 + 0.32 * Math.sin(x * 0.0019 + p1) + 0.2 * Math.sin(x * 0.0047 + p2) + 0.06 * Math.sin(x * 0.013 + p3) + 0.02 * r());
      h *= 1 - 0.8 * Math.exp(-Math.pow((x - xv) / wv, 2));
      pts.push([x, Math.max(0, h)]);
    }
    return { z: z, pts: pts };
  }
  ranges.push(mkRange(5200, -9000, 9000, 70, 120, 520, 7));
  ranges.push(mkRange(2600, -5000, 5000, 50, 20, 190, 13));
  ranges.push(mkRange(1300, -3000, 3000, 30, 4, 60, 29));

  // shelterbelt tree lines (larch): segments [x0,x1]
  const treeLines = [];
  function mkTrees(z, segs, hMin, hMax, spacing, seed) {
    const r = F.rng(seed);
    const lines = [];
    for (const [x0, x1] of segs) {
      const pts = [[x0, 0]];
      for (let x = x0; x <= x1; x += spacing * (0.8 + r() * 0.4)) {
        const h = hMin + (hMax - hMin) * r();
        pts.push([x - spacing * 0.45, h * 0.62]);
        pts.push([x, h]);
      }
      pts.push([x1, hMin * 0.6]);
      pts.push([x1, 0]);
      lines.push(pts);
    }
    return { z: z, lines: lines };
  }
  treeLines.push(mkTrees(620, [[-1400, -420], [-160, 700], [900, 1800]], 12, 19, 7, 3));
  treeLines.push(mkTrees(260, [[-700, -200], [-40, 260], [420, 900]], 10, 17, 4.5, 5));
  treeLines.push(mkTrees(WL.Z1 + 70, [[-260, -120], [40, 200]], 11, 16, 3.2, 9));

  // patchwork of distant fields [x0,x1,z0,z1,color]
  const patches = [];
  (function () {
    const cols = [[214, 176, 86], [96, 140, 58], [150, 174, 84], [178, 150, 98], [226, 192, 104], [120, 156, 70], [196, 170, 110]];
    const r = F.rng(88);
    let z = WL.Z1 + 8;
    const rows = [[WL.Z1 + 8, WL.Z1 + 60], [WL.Z1 + 64, WL.Z1 + 150], [WL.Z1 + 156, 330], [336, 560], [566, 900], [906, 1500]];
    for (const [za, zb] of rows) {
      let x = -2400;
      while (x < 2400) {
        const w = 60 + r() * 160 * (za > 300 ? 2 : 1);
        patches.push([x, x + w - 2, za, zb, cols[(r() * cols.length) | 0], null, r() < 0.7 ? (r() < 0.5 ? 1 : 2) : 0]);
        x += w;
      }
    }
    // side neighbours of our field
    patches.push([-400, WL.X0 - 20, WL.Z0 - 1, WL.Z1 + 6, [92, 136, 58], 'ridge']);
    patches.push([WL.X1 + 20, 420, WL.Z0 - 1, WL.Z1 + 6, [138, 170, 74], 'pasture']);
  })();

  // ---------------- sky ----------------
  S.drawSky = function (ctx) {
    const W = cam.W, H = cam.H, yH = cam.yH;
    const g = ctx.createLinearGradient(0, 0, 0, yH);
    g.addColorStop(0, F.rgb(S.sky.top));
    g.addColorStop(0.62, F.rgb(S.sky.mid));
    g.addColorStop(1, F.rgb(S.sky.hor));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, yH + 2);
    // stars at dusk
    if (S.tod > 1.03) {
      const a = F.clamp((S.tod - 1.03) / 0.1, 0, 1);
      const r = F.rng(5);
      for (let i = 0; i < 26; i++) {
        const x = r() * W, y = r() * yH * 0.55;
        const tw = 0.6 + 0.4 * Math.sin(S.time * 2 + i * 1.7);
        ctx.fillStyle = 'rgba(255,250,235,' + (a * tw * (i === 0 ? 1 : 0.55)).toFixed(3) + ')';
        const s = i === 0 ? 2.6 : 1.3;
        ctx.fillRect(x, y, s, s);
      }
    }
    // sun
    const L = F.light.dir;
    if (L[2] > 0.05) {
      const sx = cam.cx + (L[0] / L[2]) * cam.f;
      const sy = cam.yH - (L[1] / L[2]) * cam.f;
      S.sunScreen = [sx, sy];
      if (sx > -cam.W && sx < cam.W * 2) {
        const r0 = cam.f * 0.022;
        const gl = ctx.createRadialGradient(sx, sy, 0, sx, sy, cam.f * 0.9);
        const hc = F.mixc([255, 220, 150], S.sky.hor, 0.3);
        gl.addColorStop(0, F.rgba(hc, 0.75));
        gl.addColorStop(0.08, F.rgba(hc, 0.4));
        gl.addColorStop(0.35, F.rgba(hc, 0.12));
        gl.addColorStop(1, F.rgba(hc, 0));
        ctx.fillStyle = gl;
        ctx.fillRect(0, 0, W, yH + 4);
        const dc = S.tod > 0.9 ? [255, 214, 150] : [255, 250, 230];
        ctx.fillStyle = F.rgb(dc);
        ctx.beginPath();
        ctx.arc(sx, sy, r0, 0, Math.PI * 2);
        ctx.fill();
      }
    } else S.sunScreen = null;
  };

  // ---------------- clouds ----------------
  const clouds = [];
  (function () {
    const r = F.rng(17);
    for (let i = 0; i < 7; i++) {
      clouds.push({ x: -2600 + i * 900 + r() * 400, y: 900 + r() * 700, z: 4200 + r() * 2600, k: i % 4, s: 1.6 + r() * 1.2 });
    }
  })();
  S.drawClouds = function (ctx, time) {
    const eve = F.sstep(0.7, 1.0, S.tod);
    const dusk = F.sstep(1.02, 1.14, S.tod);
    for (const c of clouds) {
      const dz = c.z - cam.z;
      let x = c.x + time * 3.5;
      x = ((x + 4000) % 8000) - 4000;
      const sc = cam.f / dz;
      const sx = cam.cx + (x - cam.x) * sc;
      const sy = cam.yH - (c.y - cam.y) * sc;
      const tc = F.tex.clouds[c.k];
      const w = tc.w * c.s * sc * 2.2, h = tc.h * c.s * sc * 2.2;
      if (sx + w / 2 < 0 || sx - w / 2 > cam.W) continue;
      ctx.globalAlpha = 0.95 * (1 - dusk * 0.5);
      if (eve < 1) ctx.drawImage(tc.day, sx - w / 2, sy - h, w, h);
      if (eve > 0) {
        ctx.globalAlpha = eve * (1 - dusk * 0.4);
        ctx.drawImage(tc.eve, sx - w / 2, sy - h, w, h);
      }
    }
    ctx.globalAlpha = 1;
  };

  // ---------------- far land ----------------
  const MCOL = [
    [[0, [150, 172, 200]], [0.85, [176, 150, 170]], [1.0, [166, 116, 140]], [1.14, [70, 58, 96]]],
    [[0, [118, 146, 162]], [0.85, [150, 126, 140]], [1.0, [136, 92, 112]], [1.14, [56, 46, 78]]],
    [[0, [96, 128, 120]], [0.85, [118, 110, 104]], [1.0, [104, 76, 86]], [1.14, [44, 38, 60]]],
  ];
  S.drawRanges = function (ctx) {
    for (let i = 0; i < ranges.length; i++) {
      const rg = ranges[i];
      const dz = rg.z - cam.z;
      const sc = cam.f / dz;
      ctx.beginPath();
      let first = true;
      for (const p of rg.pts) {
        const X = cam.cx + (p[0] - cam.x) * sc;
        if (X < -200 || X > cam.W + 200) continue;
        const Y = cam.yH - (p[1] - cam.y) * sc;
        if (first) { ctx.moveTo(X, cam.yH + 2); first = false; }
        ctx.lineTo(X, Y);
      }
      if (first) continue;
      ctx.lineTo(cam.W + 200, cam.yH + 2);
      ctx.lineTo(-200, cam.yH + 2);
      ctx.closePath();
      ctx.fillStyle = F.rgb(F.pal(MCOL[i], S.tod));
      ctx.fill();
    }
  };

  const TCOL = [[0, [52, 84, 50]], [0.85, [62, 66, 46]], [1.0, [56, 46, 46]], [1.14, [26, 24, 34]]];
  S.drawTreeLines = function (ctx) {
    const base = F.pal(TCOL, S.tod);
    for (let i = 0; i < treeLines.length; i++) {
      const tl = treeLines[i];
      const dz = tl.z - cam.z;
      if (dz < 5) continue;
      const sc = cam.f / dz;
      ctx.fillStyle = F.rgb(S.haze(base, dz, 700));
      for (const line of tl.lines) {
        ctx.beginPath();
        for (let k = 0; k < line.length; k++) {
          const p = line[k];
          const X = cam.cx + (p[0] - cam.x) * sc;
          const Y = cam.yH - (p[1] - cam.y) * sc;
          if (k === 0) ctx.moveTo(X, Y);
          else ctx.lineTo(X, Y);
        }
        ctx.closePath();
        ctx.fill();
      }
    }
  };

  // ground base gradient + distant patchwork
  const GBASE = [[0, [104, 140, 66]], [0.85, [110, 120, 62]], [1.0, [104, 92, 60]], [1.14, [46, 44, 52]]];
  S.drawGround = function (ctx) {
    const yH = cam.yH;
    const g = ctx.createLinearGradient(0, yH, 0, cam.H);
    const base = F.pal(GBASE, S.tod);
    g.addColorStop(0, F.rgb(F.mixc(base, S.sky.hor, 0.75)));
    g.addColorStop(0.08, F.rgb(F.mixc(base, S.sky.hor, 0.35)));
    g.addColorStop(0.3, F.rgb(base));
    g.addColorStop(1, F.rgb(F.mixc(base, [60, 80, 40], 0.4)));
    ctx.fillStyle = g;
    ctx.fillRect(0, yH, cam.W, cam.H - yH);
    // patchwork far->near
    for (let i = patches.length - 1; i >= 0; i--) {
      const p = patches[i];
      const dz = p[2] - cam.z;
      if (p[3] - cam.z < 1) continue;
      const c = S.haze(p[4], Math.max(1, dz), 650);
      const sx0 = F.sx(p[0], Math.max(p[2], cam.z + 1)), sx1 = F.sx(p[1], Math.max(p[2], cam.z + 1));
      if (Math.max(sx0, sx1) < -50 || Math.min(sx0, sx1) > cam.W + 50) {
        const fx0 = F.sx(p[0], p[3]), fx1 = F.sx(p[1], p[3]);
        if (Math.max(fx0, fx1) < -50 || Math.min(fx0, fx1) > cam.W + 50) continue;
      }
      F.groundRect(ctx, p[0], p[1], p[2], p[3], 0, F.rgb(c));
      if (p[5] === 'ridge') drawRidges(ctx, p);
      else if (p[6] && dz < 700) drawStripes(ctx, p, c);
    }
  };
  // crop rows / mowing stripes on distant fields
  function drawStripes(ctx, p, c) {
    const zA = Math.max(p[2], cam.z + 2), zB = p[3];
    ctx.strokeStyle = F.rgba(F.mixc(c, [40, 50, 20], 0.35), 0.45);
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (p[6] === 1) {
      // rows along x (horizontal on screen)
      for (let z = zA; z < zB; z += 5) {
        const y = F.sy(0, z);
        ctx.moveTo(Math.max(-10, F.sx(p[0], z)), y);
        ctx.lineTo(Math.min(cam.W + 10, F.sx(p[1], z)), y);
      }
    } else {
      // rows along z (converging)
      const step = Math.max(2.5, (p[1] - p[0]) / 40);
      for (let x = p[0] + step / 2; x < p[1]; x += step) {
        const xa = F.sx(x, zA), xb = F.sx(x, zB);
        if (Math.max(xa, xb) < 0 || Math.min(xa, xb) > cam.W) continue;
        ctx.moveTo(xa, F.sy(0, zA));
        ctx.lineTo(xb, F.sy(0, zB));
      }
    }
    ctx.stroke();
  }
  function drawRidges(ctx, p) {
    // potato ridges running along z
    ctx.strokeStyle = 'rgba(40,70,30,0.35)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    const zA = Math.max(p[2], cam.z + 1.5), zB = p[3];
    for (let x = p[1] - 0.4; x > p[0]; x -= 0.9) {
      const xa = F.sx(x, zA);
      const xb = F.sx(x, zB);
      if (Math.max(xa, xb) < 0 || Math.min(xa, xb) > cam.W) continue;
      ctx.moveTo(xa, F.sy(0, zA));
      ctx.lineTo(xb, F.sy(0, zB));
    }
    ctx.stroke();
  }

  // near surroundings: headlands, back road, front road
  S.drawSurround = function (ctx) {
    const tint = (c) => F.rgb(c);
    // mown headlands left/right (stripes) + far margin
    for (let k = 0; k < 10; k++) {
      const c = k % 2 ? [112, 146, 64] : [128, 160, 76];
      F.groundRect(ctx, WL.X0 - 20 + k * 2, WL.X0 - 18 + k * 2, WL.Z0 - 1, WL.Z1 + 3, 0, tint(c));
      F.groundRect(ctx, WL.X1 + k * 2, WL.X1 + 2 + k * 2, WL.Z0 - 1, WL.Z1 + 3, 0, tint(c));
    }
    F.groundRect(ctx, WL.X0 - 20, WL.X1 + 20, WL.Z1, WL.Z1 + 3, 0, tint([112, 146, 66]));
    // farm track behind the field
    F.groundRect(ctx, -1000, 1000, WL.Z1 + 3, WL.Z1 + 6, 0, tint([176, 158, 118]));
    // front gravel road
    F.groundRect(ctx, -1000, 1000, WL.Z0 - 6.5, WL.Z0 - 2.4, 0, tint([168, 150, 112]));
    // ruts
    F.groundRect(ctx, -1000, 1000, WL.Z0 - 6.0, WL.Z0 - 5.3, 0.003, tint([178, 161, 124]));
    F.groundRect(ctx, -1000, 1000, WL.Z0 - 3.7, WL.Z0 - 3.0, 0.003, tint([178, 161, 124]));
    F.groundRect(ctx, -1000, 1000, WL.Z0 - 4.7, WL.Z0 - 4.3, 0.003, tint([150, 146, 100]));
    // verge between road and field
    F.groundRect(ctx, -1000, 1000, WL.Z0 - 2.4, WL.Z0, 0, tint([86, 116, 50]));
    // near meadow below the road, with soft mowing stripes running away from us
    F.groundRect(ctx, -1000, 1000, WL.Z0 - 40, WL.Z0 - 6.5, 0, tint([92, 124, 54]));
    const dzF = WL.Z0 - 6.5 - cam.z;
    if (dzF > 1) {
      const half = ((cam.W / 2 + 40) * dzF) / cam.f, BW = 2.4;
      const zn = Math.max(WL.Z0 - 40, cam.z + 0.5);
      for (let x = Math.floor((cam.x - half) / (2 * BW)) * 2 * BW; x < cam.x + half; x += 2 * BW) {
        F.groundRect(ctx, x, x + BW, zn, WL.Z0 - 6.5, 0.001, 'rgba(120,150,70,0.38)');
      }
    }
  };

  // gravel texture strips on the front road
  const roadRows = [];
  for (let z = WL.Z0 - 6.35; z < WL.Z0 - 2.5; z += 0.21) roadRows.push(z);
  S.drawRoad = function (ctx) {
    const G = F.tex.GRAVEL;
    for (let i = roadRows.length - 1; i >= 0; i--) {
      F.field.billboard(ctx, G.imgs[i % 2], G, roadRows[i], -1000, 1000, i * 2.9, 0, 1);
    }
  };

  // grass billboards on the verges
  const vergeRows = [];
  for (let z = WL.Z0 - 2.2; z < WL.Z0 - 0.1; z += 0.35) vergeRows.push(z);
  const nearRows = [];
  for (let z = WL.Z0 - 6.8; z > WL.Z0 - 22; z -= z > WL.Z0 - 12 ? 0.3 : 0.45) nearRows.push(z);
  S.drawVergeGrass = function (ctx, which) {
    const G = F.tex.GRASS;
    if (which === 'near' && cam.y > 8) return;
    const rows = which === 'near' ? nearRows : vergeRows;
    for (let i = rows.length - 1; i >= 0; i--) {
      const z = rows[i];
      F.field.billboard(ctx, G.imgs[i & 1], G, z, -1000, 1000, i * 3.7, 0, 1);
    }
  };

  // ---------------- farmstead (convex parts) ----------------
  const farm = (S.farm = { parts: [] });
  (function () {
    const red = [150, 52, 40], wall = [214, 206, 188], roofG = [70, 92, 78], silo = [200, 200, 196];
    // barn body + gambrel-ish roof (two prisms)
    farm.parts.push(F.box(-9, 9, 0, 6, -6, 6, { def: red, py: red }, { bias: 0 }));
    farm.parts.push(F.prism([[-9.6, 6], [9.6, 6], [6.5, 9.2], [-6.5, 9.2]].map((p) => [p[0], p[1]]), -6.6, 6.6, roofG, { bias: 1 }));
    // roof as gable along z: use prism profile in x-y extruded along z
    // silo
    farm.parts.push(F.cyl('y', 13, 7.5, -2, 3, 7.5, 12, silo, { bias: 0.5 }));
    farm.parts.push(F.cyl('y', 13, 15.6, -2, 3.1, 0.6, 12, roofG, { bias: 1 }));
    // house
    farm.parts.push(F.box(-30, -20, 0, 5, -5, 3, wall, {}));
    farm.parts.push(F.prism([[-30.6, 5], [-19.4, 5], [-25, 8]], -5.6, 3.6, [120, 60, 50], { bias: 1 }));
  })();
  const farmInst = { model: farm, x: 120, y: 0, z: WL.Z1 + 110, th: 0.35 };
  const farmTrees = [];
  (function () {
    const r = F.rng(66);
    for (let i = 0; i < 14; i++) farmTrees.push([farmInst.x - 50 + r() * 100, farmInst.z + 12 + r() * 22, 7 + r() * 7]);
    for (let i = 0; i < 6; i++) farmTrees.push([farmInst.x - 70 + r() * 30, farmInst.z - 6 + r() * 10, 6 + r() * 5]);
  })();
  S.drawFarm = function (ctx) {
    // trees behind
    const tc = F.pal(TCOL, S.tod);
    for (const t of farmTrees) {
      if (t[1] < farmInst.z) continue;
      drawTree(ctx, t, tc);
    }
    F.renderInstances(ctx, [farmInst]);
    for (const t of farmTrees) {
      if (t[1] >= farmInst.z) continue;
      drawTree(ctx, t, tc);
    }
  };
  function drawTree(ctx, t, tc) {
    const dz = t[1] - cam.z;
    if (dz < 2) return;
    const sc = cam.f / dz;
    const X = cam.cx + (t[0] - cam.x) * sc;
    if (X < -100 || X > cam.W + 100) return;
    const Yg = cam.yH + cam.y * sc;
    const h = t[2] * sc;
    const c = S.haze(F.mixc(tc, [70, 110, 60], 0.35), dz, 700);
    ctx.fillStyle = F.rgb(F.mixc(c, [40, 30, 20], 0.3));
    ctx.fillRect(X - 0.25 * sc, Yg - h * 0.45, 0.5 * sc, h * 0.45);
    ctx.fillStyle = F.rgb(c);
    ctx.beginPath();
    ctx.arc(X, Yg - h * 0.62, h * 0.33, 0, 6.3);
    ctx.arc(X - h * 0.2, Yg - h * 0.5, h * 0.24, 0, 6.3);
    ctx.arc(X + h * 0.22, Yg - h * 0.52, h * 0.25, 0, 6.3);
    ctx.fill();
  }

  // wrapped silage bales on the pasture
  const bales = (S.bales = { parts: [] });
  (function () {
    const r = F.rng(12);
    for (let i = 0; i < 7; i++) {
      const x = WL.X1 + 26 + r() * 40, z = WL.Z0 + 2 + r() * 26;
      const p = F.cyl('z', x, 0.62, z, 0.62, 0.6, 12, [236, 236, 230], { bias: 0, shadow: false });
      bales.parts.push(p);
    }
  })();
  const balesInst = { model: bales, x: 0, y: 0, z: 0, th: 0 };
  S.drawBales = function (ctx) {
    F.renderInstances(ctx, [balesInst]);
  };

  S.time = 0;
})();
