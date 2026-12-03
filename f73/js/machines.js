// f73 — combine harvester + tractor with grain trailer, built from convex parts
(function () {
  'use strict';
  const F = window.F73;
  const cam = F.cam;
  const M = (F.mach = {});

  const RED = [190, 40, 30], RED_D = [150, 30, 24], RED_L = [206, 58, 44];
  const GREY = [126, 128, 130], DGREY = [58, 60, 63], BLACK = [30, 30, 32], STEEL = [168, 170, 172];
  const WHITE = [236, 236, 230], CREAM = [226, 218, 196], GLASS = [34, 58, 70], TIRE = [34, 34, 36], TIRE_L = [52, 52, 54];
  const RIM = [178, 180, 176], AMBER = [240, 150, 30], GRAIN = [214, 172, 92];
  M.COL = { RED: RED };
  M.CK = 1.12; // combine is modelled slightly compact; scaled up in length & height

  // ---------------- wheel (dynamic cylinder along z) ----------------
  function makeWheel(x, r, w, z, left, nSides) {
    const n = nSides || 20;
    const p = { v: [], f: [], bias: 0.05, shadow: true, wheel: { x: x, r: r, w: w, z: z, left: left, n: n } };
    const outer = left ? 'b' : 'a';
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n;
      p.f.push({ k: 's' + k, i: [k, j, n + j, n + k], c: k % 2 ? TIRE : TIRE_L });
    }
    const capA = [], capB = [];
    for (let k = 0; k < n; k++) { capA.push(k); capB.push(n + k); }
    const fa = { k: 'a', i: capA, c: [26, 26, 28] }, fb = { k: 'b', i: capB, c: [26, 26, 28] };
    p.f.push(fa, fb);
    p.outerFace = outer === 'b' ? fb : fa;
    p.update = function (rot) {
      F.cylVerts('z', x, r, z, r, w / 2, n, rot, p.v);
      // rim decals on the outer sidewall
      const zo = z + (left ? w / 2 + 0.01 : -w / 2 - 0.01);
      const ring = (rr, m, ph) => {
        const pts = [];
        for (let k = 0; k < m; k++) {
          const a = ph + (k / m) * Math.PI * 2;
          pts.push([x + Math.cos(a) * rr, r + Math.sin(a) * rr, zo]);
        }
        return pts;
      };
      const dec = [
        { p: ring(r * 0.86, 20, rot), c: [44, 44, 46] },
        { p: ring(r * 0.62, 18, rot), c: RIM },
        { p: ring(r * 0.5, 16, rot), c: [150, 152, 148] },
        { p: ring(r * 0.24, 10, rot), c: [96, 98, 96] },
      ];
      // rotating holes in the rim so rotation is visible
      for (let h = 0; h < 6; h++) {
        const a = rot + (h / 6) * Math.PI * 2;
        const hx = x + Math.cos(a) * r * 0.37, hy = r + Math.sin(a) * r * 0.37;
        const hp = [];
        for (let k = 0; k < 6; k++) {
          const b = (k / 6) * Math.PI * 2;
          hp.push([hx + Math.cos(b) * r * 0.07, hy + Math.sin(b) * r * 0.07, zo + (left ? 0.002 : -0.002)]);
        }
        dec.push({ p: hp, c: [70, 70, 70] });
      }
      p.outerFace.dec = dec;
    };
    p.update(0);
    return p;
  }

  // ---------------- reel segment (custom draw) ----------------
  function makeReelSeg(z0, z1, st, endA, endB) {
    const cx = 4.0, cy = 1.42, R = 0.64;
    const p = { v: [], f: [], bias: 0.25, cLocal: [cx, cy, (z0 + z1) / 2], hdr: true };
    const W = [0, 0, 0], W2 = [0, 0, 0];
    const LP = [0, 0, 0];
    function pr(inst, lx, ly, lz, out) {
      LP[0] = lx; LP[1] = ly; LP[2] = lz;
      F.xLocalH(inst, LP, out);
      const dz = out[2] - cam.z;
      const s = cam.f / dz;
      return [cam.cx + (out[0] - cam.x) * s, cam.yH - (out[1] - cam.y) * s, s];
    }
    p.custom = function (ctx, inst) {
      const rot = st.reelRot;
      const nb = 6;
      const bats = [];
      for (let b = 0; b < nb; b++) {
        const a = rot + (b / nb) * Math.PI * 2;
        const bx = cx + Math.cos(a) * R, by = cy + Math.sin(a) * R;
        const A = pr(inst, bx, by, z0, W), B = pr(inst, bx, by, z1, W2);
        const d = Math.hypot(W[0] + W2[0] - 2 * cam.x, W[2] + W2[2] - 2 * cam.z);
        bats.push({ a: a, bx: bx, by: by, A: A, B: B, d: d });
      }
      const C0 = pr(inst, cx, cy, z0, W), C1 = pr(inst, cx, cy, z1, W2);
      const lit = F.light.sun[0] * 0.6 + F.light.amb[0] * 0.7;
      const steel = F.rgb([150 * lit, 152 * lit, 154 * lit]);
      // spider arms at segment ends (only at given ends)
      const spokes = (C, z) => {
        ctx.beginPath();
        for (const b of bats) {
          const P = pr(inst, b.bx, b.by, z, W);
          ctx.moveTo(C[0], C[1]);
          ctx.lineTo(P[0], P[1]);
        }
        ctx.strokeStyle = steel;
        ctx.lineWidth = Math.max(1, 0.05 * C[2]);
        ctx.stroke();
      };
      const farFirst = Math.abs(C0[2]) < Math.abs(C1[2]); // smaller scale = farther
      if (endA && farFirst) spokes(C0, z0);
      if (endB && !farFirst) spokes(C1, z1);
      // shaft
      ctx.strokeStyle = F.rgb([RED_D[0] * lit, RED_D[1] * lit, RED_D[2] * lit]);
      ctx.lineWidth = Math.max(1.5, 0.12 * (C0[2] + C1[2]) * 0.5);
      ctx.beginPath();
      ctx.moveTo(C0[0], C0[1]);
      ctx.lineTo(C1[0], C1[1]);
      ctx.stroke();
      bats.sort((a, b) => b.d - a.d);
      for (const b of bats) {
        const sA = b.A[2], sB = b.B[2];
        // slat as quad (radial thickness)
        const ox = Math.cos(b.a), oy = Math.sin(b.a);
        ctx.beginPath();
        ctx.moveTo(b.A[0], b.A[1]);
        ctx.lineTo(b.B[0], b.B[1]);
        ctx.lineTo(b.B[0] - ox * 0.07 * sB * Math.cos(inst.th), b.B[1] + oy * 0.07 * sB);
        ctx.lineTo(b.A[0] - ox * 0.07 * sA * Math.cos(inst.th), b.A[1] + oy * 0.07 * sA);
        ctx.closePath();
        const up = 0.55 + 0.45 * Math.max(0, oy);
        ctx.fillStyle = F.rgb([RED_L[0] * lit * up * 1.1, RED_L[1] * lit * up, RED_L[2] * lit * up]);
        ctx.fill();
        // tines hanging from the bat
        ctx.strokeStyle = F.rgb([200 * lit, 200 * lit, 196 * lit]);
        ctx.lineWidth = Math.max(0.6, 0.012 * (sA + sB) * 0.5);
        ctx.beginPath();
        const nt = Math.max(2, Math.round(Math.abs(z1 - z0) / 0.45));
        for (let t = 0; t <= nt; t++) {
          const f = t / nt;
          const lz = z0 + (z1 - z0) * f;
          const P = pr(inst, b.bx, b.by, lz, W);
          const Q = pr(inst, b.bx - 0.08, b.by - 0.26, lz, W);
          ctx.moveTo(P[0], P[1]);
          ctx.lineTo(Q[0], Q[1]);
        }
        ctx.stroke();
      }
      if (endA && !farFirst) spokes(C0, z0);
      if (endB && farFirst) spokes(C1, z1);
      // reel support arms + hydraulic cylinder at true ends
      for (const [e, zz] of [[endA && Math.abs(z0) > 3, z0], [endB && Math.abs(z1) > 3, z1]]) {
        if (!e) continue;
        const zz2 = zz + (zz > 0 ? 0.12 : -0.12);
        const P = pr(inst, 2.5, 1.38, zz2, W), Q = pr(inst, cx, cy, zz2, W2);
        ctx.strokeStyle = F.rgb([RED[0] * lit, RED[1] * lit, RED[2] * lit]);
        ctx.lineWidth = Math.max(1.5, 0.1 * P[2]);
        ctx.beginPath();
        ctx.moveTo(P[0], P[1]);
        ctx.lineTo(Q[0], Q[1]);
        ctx.stroke();
        const H1 = pr(inst, 2.5, 0.75, zz2, W), H2 = pr(inst, 3.3, 1.38, zz2, W2);
        ctx.strokeStyle = steel;
        ctx.lineWidth = Math.max(1, 0.05 * P[2]);
        ctx.beginPath();
        ctx.moveTo(H1[0], H1[1]);
        ctx.lineTo(H2[0], H2[1]);
        ctx.stroke();
      }
    };
    return p;
  }

  // ---------------- combine ----------------
  M.makeCombine = function () {
    const st = { reelRot: 0, wheelRot: 0, augerRot: 0, swing: 0, fill: 0.05, lights: 0, beacon: 0, beaconOn: true, operatorWave: 0, augerSpin: 0, hdrA: 0, reelOn: 1, pose: '', poseT: 0, clock: 0 };
    const parts = [];
    const add = (p) => (parts.push(p), p);
    const addH = (p) => ((p.hdr = true), parts.push(p), p);

    // lower body / threshing housing (two sections)
    const bf = add(F.box(-1.6, 0.9, 0.62, 2.6, -1.05, 1.05, RED, { shadow: true, bias: 0 }));
    const br = add(F.box(-4.4, -1.6, 0.62, 2.6, -1.05, 1.05, RED, { shadow: true, bias: 0 }));
    // decals: dark belt line, panel seams, vents
    for (const [b, f] of [[bf, 'pz'], [bf, 'nz'], [br, 'pz'], [br, 'nz']]) {
      const x0 = b.bb[0], x1 = b.bb[1];
      F.addDec(b, f, { p: F.faceRect(b.bb, f, x0, x1, 1.92, 2.02), c: [36, 36, 38] });
      F.addDec(b, f, { p: F.faceRect(b.bb, f, x0, x1, 0.62, 0.78), c: [60, 60, 62] });
      F.addDec(b, f, { p: F.faceRect(b.bb, f, x1 - 0.03, x1, 0.8, 1.9), c: RED_D });
    }
    for (const f of ['pz', 'nz']) {
      // louvered vent on rear section
      F.addDec(br, f, { p: F.faceRect(br.bb, f, -3.9, -2.4, 1.0, 1.75), c: [44, 44, 46] });
      for (let k = 0; k < 6; k++) {
        const y = 1.06 + k * 0.115;
        F.addDec(br, f, { p: F.faceRect(br.bb, f, -3.86, -2.44, y, y + 0.045, 0.01), c: [110, 110, 112] });
      }
      // access door outline on front section
      F.addDec(bf, f, { p: F.faceRect(bf.bb, f, -1.4, -0.2, 0.95, 1.8), c: RED_D });
      F.addDec(bf, f, { p: F.faceRect(bf.bb, f, -1.36, -0.24, 0.99, 1.76, 0.008), c: RED });
      // white pin-stripe
      F.addDec(bf, f, { p: F.faceRect(bf.bb, f, -1.6, 0.9, 2.08, 2.12), c: WHITE });
      F.addDec(br, f, { p: F.faceRect(br.bb, f, -4.4, -1.6, 2.08, 2.12), c: WHITE });
    }
    // straw hood + chopper
    add(F.prism([[-4.4, 0.85], [-4.4, 2.58], [-4.95, 2.35], [-5.45, 1.45], [-5.3, 0.85]], -0.98, 0.98, RED_D, { shadow: true, bias: 0 }));
    const chop = add(F.box(-5.6, -4.65, 0.62, 1.15, -1.0, 1.0, DGREY, { shadow: true, bias: 0.1 }));
    F.addDec(chop, 'nx', { p: F.faceRect(chop.bb, 'nx', -0.9, 0.9, 0.66, 0.8), c: [20, 20, 20] });
    // axles
    add(F.box(-0.45, 0.45, 0.55, 0.95, -1.25, 1.25, DGREY, { bias: -0.1 }));
    add(F.box(-3.8, -3.4, 0.42, 0.72, -1.12, 1.12, DGREY, { bias: -0.1 }));
    // engine deck
    const eng = add(F.box(-4.3, -2.3, 2.6, 3.3, -1.0, 1.0, RED, { shadow: true, bias: 0.4 }));
    F.addDec(eng, 'py', { p: F.faceRect(eng.bb, 'py', -4.1, -2.5, -0.8, 0.8), c: [40, 40, 42] });
    for (let k = 0; k < 7; k++) {
      const x = -4.0 + k * 0.22;
      F.addDec(eng, 'py', { p: F.faceRect(eng.bb, 'py', x, x + 0.06, -0.78, 0.78, 0.01), c: [96, 96, 98] });
    }
    // rotary dust screen (left) & louvers (right)
    F.addDec(eng, 'pz', { p: F.faceCircle(eng.bb, 'pz', -3.3, 2.95, 0.32, 18), c: [50, 50, 52] });
    F.addDec(eng, 'pz', { p: F.faceCircle(eng.bb, 'pz', -3.3, 2.95, 0.25, 16, 0.01), c: [86, 88, 90] });
    F.addDec(eng, 'pz', { p: F.faceCircle(eng.bb, 'pz', -3.3, 2.95, 0.06, 8, 0.014), c: [40, 40, 40] });
    for (let k = 0; k < 4; k++) {
      const y = 2.7 + k * 0.13;
      F.addDec(eng, 'nz', { p: F.faceRect(eng.bb, 'nz', -4.1, -2.6, y, y + 0.06), c: [52, 52, 54] });
    }
    // exhaust stack
    add(F.cyl('y', -2.58, 3.68, -0.5, 0.075, 0.38, 8, BLACK, { bias: 0.9 }));
    // grain tank (flared)
    const tk = add(F.hexa([
      [-2.3, 2.6, -1.0], [0.3, 2.6, -1.0], [0.42, 3.58, -1.34], [-2.42, 3.58, -1.34],
      [-2.3, 2.6, 1.0], [0.3, 2.6, 1.0], [0.42, 3.58, 1.34], [-2.42, 3.58, 1.34],
    ], { def: RED, py: [70, 52, 36] }, { shadow: true, bias: 0.6 }));
    // tank rim band & grain surface
    for (const f of ['nz', 'pz']) {
      const s = f === 'pz' ? 1 : -1;
      F.addDec(tk, f, { p: [[-2.4, 3.46, 1.32 * s + 0.01 * s], [0.4, 3.46, 1.32 * s + 0.01 * s], [0.42, 3.58, 1.345 * s], [-2.42, 3.58, 1.345 * s]], c: CREAM });
    }
    const grainDec = { p: [], c: GRAIN, hide: () => st.fill < 0.12 };
    tk.f.find((f) => f.k === 'py').dec = [grainDec];
    // grain heap above rim when nearly full
    const heap = add({ v: [], f: [{ i: [0, 1, 4], c: GRAIN }, { i: [1, 2, 4], c: GRAIN }, { i: [2, 3, 4], c: GRAIN }, { i: [3, 0, 4], c: GRAIN }], bias: 0.75, hide: () => st.fill < 0.78 });
    // cab platform + cab + roof
    const plat = add(F.box(0.1, 2.3, 2.42, 2.6, -1.2, 1.2, DGREY, { shadow: true, bias: 0.3 }));
    const cab = add(F.hexa([
      [0.25, 2.6, -0.86], [1.88, 2.6, -0.86], [2.04, 3.84, -0.86], [0.25, 3.84, -0.86],
      [0.25, 2.6, 0.86], [1.88, 2.6, 0.86], [2.04, 3.84, 0.86], [0.25, 3.84, 0.86],
    ], GLASS, { shadow: true, bias: 0.7, see: true, inC: [46, 48, 52] }));
    for (const f of cab.f) {
      if (f.k !== 'ny' && f.k !== 'py') f.glass = true;
      if (f.k === 'ny') f.c = DGREY;
    }
    // pillars as decals on glass faces
    for (const f of ['nz', 'pz']) {
      const zz = f === 'pz' ? 0.87 : -0.87;
      F.addDec(cab, f, { p: [[0.25, 2.6, zz], [0.36, 2.6, zz], [0.36, 3.84, zz], [0.25, 3.84, zz]], c: [30, 30, 32] });
      F.addDec(cab, f, { p: [[1.8, 2.6, zz], [1.92, 2.6, zz], [2.08, 3.84, zz], [1.96, 3.84, zz]], c: [30, 30, 32] });
      F.addDec(cab, f, { p: [[0.25, 2.6, zz], [1.88, 2.6, zz], [1.9, 2.82, zz], [0.25, 2.82, zz]], c: [30, 30, 32] });
      F.addDec(cab, f, { p: [[0.9, 2.6, zz], [0.96, 2.6, zz], [0.96, 3.84, zz], [0.9, 3.84, zz]], c: [30, 30, 32] });
    }
    // operator inside the cab
    cab.inner = function (ctx, inst) {
      const head = F.xLocal(inst, [1.05, 3.38, 0], []);
      const dz = head[2] - cam.z;
      const s = cam.f / dz;
      const bob = st.pose === 'dance' ? Math.sin(st.clock * 6) * 0.06 : 0;
      const X = cam.cx + (head[0] - cam.x) * s + bob * s, Y = cam.yH - (head[1] - cam.y) * s - Math.abs(bob) * 0.5 * s;
      const lit = F.light.amb[0] + F.light.sun[0] * 0.3;
      ctx.fillStyle = F.rgb([40 * lit, 70 * lit, 120 * lit]); // shirt
      ctx.beginPath();
      ctx.ellipse(X, Y + 0.3 * s, 0.24 * s, 0.2 * s, 0, Math.PI, 0);
      ctx.lineTo(X + 0.24 * s, Y + 0.5 * s);
      ctx.lineTo(X - 0.24 * s, Y + 0.5 * s);
      ctx.fill();
      ctx.fillStyle = F.rgb([200 * lit, 160 * lit, 130 * lit]);
      ctx.beginPath();
      ctx.arc(X, Y, 0.11 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = F.rgb([235 * lit, 235 * lit, 225 * lit]); // cap
      ctx.beginPath();
      ctx.arc(X, Y - 0.03 * s, 0.115 * s, Math.PI, 0);
      ctx.fill();
      const arm = (sx, sy, ex, ey) => {
        ctx.strokeStyle = F.rgb([40 * lit, 70 * lit, 120 * lit]);
        ctx.lineWidth = 0.08 * s;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        ctx.fillStyle = F.rgb([200 * lit, 160 * lit, 130 * lit]);
        ctx.beginPath();
        ctx.arc(ex, ey, 0.05 * s, 0, 6.3);
        ctx.fill();
      };
      const side = inst.th > 1.5 && inst.th < 4.7 ? -1 : 1;
      if (st.pose === 'oops') {
        // hand on the cap: "oh dear"
        arm(X + side * 0.18 * s, Y + 0.25 * s, X + side * 0.06 * s, Y - 0.12 * s);
      } else if (st.pose === 'thumb') {
        arm(X + side * 0.18 * s, Y + 0.25 * s, X + side * 0.26 * s, Y - 0.16 * s);
      } else if (st.pose === 'dance') {
        const b = Math.sin(st.clock * 12);
        arm(X - 0.18 * s, Y + 0.25 * s, X - (0.3 + 0.08 * b) * s, Y - 0.1 * s);
        arm(X + 0.18 * s, Y + 0.25 * s, X + (0.3 - 0.08 * b) * s, Y - 0.1 * s);
      } else if (st.operatorWave > 0) {
        const w = Math.sin(st.operatorWave * 14) * 0.5;
        const sx = X + side * 0.18 * s;
        arm(sx, Y + 0.25 * s, sx + Math.sin(w) * 0.3 * s, Y - 0.05 * s);
      }
    };
    const roof = add(F.box(0.12, 2.16, 3.84, 3.98, -0.96, 0.96, WHITE, { shadow: true, bias: 1.0 }));
    // work lights on roof front edge (glow at dusk)
    for (const zz of [-0.7, -0.35, 0.35, 0.7]) {
      F.addDec(roof, 'px', { p: F.faceRect(roof.bb, 'px', zz - 0.1, zz + 0.1, 3.86, 3.95), c: [190, 190, 180], emit: () => st.lights, ec: [255, 246, 210] });
    }
    F.addDec(roof, 'py', { p: F.faceRect(roof.bb, 'py', 0.3, 1.9, -0.8, 0.8), c: [222, 222, 216] });
    // beacon
    const bc = add(F.cyl('y', 0.45, 4.06, 0.6, 0.09, 0.08, 8, AMBER, { bias: 1.3 }));
    for (const f of bc.f) {
      f.emit = () => (st.beaconOn ? 0.35 + 0.65 * Math.max(0, Math.sin(st.beacon * 7)) : 0);
      f.ec = [255, 200, 80];
    }
    // mirrors
    for (const zz of [-1, 1]) {
      add(F.box(1.86, 1.92, 3.25, 3.62, zz * 1.12 - 0.1, zz * 1.12 + 0.1, BLACK, { bias: 0.8 }));
      add(F.box(1.8, 1.86, 3.5, 3.54, zz * 0.86, zz * 1.05, BLACK, { bias: 0.8 }));
    }
    // feeder house
    const fh = addH(F.hexa([
      [0.9, 0.95, -0.7], [2.45, 0.42, -0.7], [2.45, 1.3, -0.7], [0.9, 1.95, -0.7],
      [0.9, 0.95, 0.7], [2.45, 0.42, 0.7], [2.45, 1.3, 0.7], [0.9, 1.95, 0.7],
    ], RED, { shadow: true, bias: 0 }));
    for (const f of ['nz', 'pz']) {
      const zz = f === 'pz' ? 0.71 : -0.71;
      F.addDec(fh, f, { p: [[1.05, 1.62, zz], [2.3, 1.1, zz], [2.3, 1.16, zz], [1.05, 1.69, zz]], c: RED_D });
    }
    // lift cylinders
    for (const zz of [-0.78, 0.78]) {
      add({ v: [], f: [], bias: 0.05, cLocal: [1.2, 1.0, zz], custom: (ctx, inst) => {
        const a = F.xLocal(inst, [0.7, 0.7, zz], []), b = F.xLocalH(inst, [1.7, 1.15, zz], []);
        const sa = cam.f / (a[2] - cam.z), sb = cam.f / (b[2] - cam.z);
        ctx.strokeStyle = F.shade(STEEL, [0, 1, 0]);
        ctx.lineWidth = Math.max(1, 0.1 * sa);
        ctx.beginPath();
        ctx.moveTo(cam.cx + (a[0] - cam.x) * sa, cam.yH - (a[1] - cam.y) * sa);
        ctx.lineTo(cam.cx + (b[0] - cam.x) * sb, cam.yH - (b[1] - cam.y) * sb);
        ctx.stroke();
      } });
    }
    // header: back wall, pan, auger, cutter bar split into 3 along z
    const segs = [[-4.1, -1.4], [-1.4, 1.4], [1.4, 4.1]];
    for (const [za, zb] of segs) {
      const bw = addH(F.box(2.4, 2.58, 0.18, 1.38, za, zb, RED, { shadow: true, bias: 0 }));
      F.addDec(bw, 'nx', { p: F.faceRect(bw.bb, 'nx', za, zb, 1.2, 1.28), c: RED_D });
      addH(F.hexa([
        [2.58, 0.12, za], [4.05, 0.08, za], [4.05, 0.16, za], [2.58, 0.22, za],
        [2.58, 0.12, zb], [4.05, 0.08, zb], [4.05, 0.16, zb], [2.58, 0.22, zb],
      ], [150, 150, 146], { shadow: true, bias: -0.15 }));
      const aug = addH(F.cyl('z', 2.95, 0.5, (za + zb) / 2, 0.27, (zb - za) / 2 - 0.02, 10, [RED, RED_D], { bias: 0.02 }));
      aug.spin = true;
      const cb = addH(F.box(4.0, 4.2, 0.07, 0.15, za, zb, DGREY, { bias: 0.05 }));
      // knife guards (teeth)
      const teeth = [];
      for (let z = za + 0.04; z < zb - 0.04; z += 0.076) teeth.push([z]);
      cb.f.find((f) => f.k === 'py').dec = teeth.map((t) => ({ p: [[4.2, 0.152, t[0] - 0.025], [4.32, 0.135, t[0]], [4.2, 0.152, t[0] + 0.025]], c: STEEL }));
    }
    // end plates with crop dividers
    for (const zz of [-4.1, 4.1]) {
      const z0 = zz < 0 ? zz - 0.06 : zz, z1 = zz < 0 ? zz : zz + 0.06;
      const ep = addH(F.prism([[2.4, 0.1], [4.1, 0.07], [4.85, 0.2], [4.3, 0.6], [3.4, 1.18], [2.4, 1.4]], z0, z1, RED, { shadow: true, bias: 0.12 }));
      const outer = zz < 0 ? 'nz' : 'pz', zo = zz < 0 ? z0 - 0.006 : z1 + 0.006;
      F.addDec(ep, outer, { p: [[2.45, 0.1, zo], [4.1, 0.08, zo], [4.3, 0.2, zo], [2.45, 0.24, zo]], c: [70, 70, 72] });
      F.addDec(ep, outer, { p: [[2.6, 0.95, zo], [2.85, 0.95, zo], [2.85, 1.12, zo], [2.6, 1.12, zo]], c: [245, 150, 30] });
      F.addDec(ep, outer, { p: [[3.0, 0.55, zo], [3.9, 0.45, zo], [3.75, 0.62, zo], [3.0, 0.7, zo]], c: [236, 236, 228] });
    }
    // reel in 3 segments
    add(makeReelSeg(-3.95, -1.35, st, true, false));
    add(makeReelSeg(-1.35, 1.35, st, true, true));
    add(makeReelSeg(1.35, 3.95, st, false, true));
    // slot for something stuck in the header (a stone): drawn by whoever sets st.stuckDraw
    add({ v: [], f: [], bias: 0.4, cLocal: [4.3, 0.4, 0], hdr: true, custom: (ctx, inst) => { if (st.stuckDraw) st.stuckDraw(ctx, inst); } });
    // wheels
    const wheels = [
      makeWheel(0, 0.88, 0.68, 1.5, true, 22),
      makeWheel(0, 0.88, 0.68, -1.5, false, 22),
      makeWheel(-3.6, 0.58, 0.44, 1.26, true, 16),
      makeWheel(-3.6, 0.58, 0.44, -1.26, false, 16),
    ];
    wheels.forEach(add);
    // fenders over front wheels
    for (const zz of [-1.5, 1.5]) {
      add(F.box(-0.85, 0.85, 1.84, 1.92, zz - 0.36, zz + 0.36, DGREY, { bias: 0.1 }));
    }
    // ladder + handrail (left side)
    add({ v: [], f: [], bias: 0.2, cLocal: [1.3, 1.5, 1.35], custom: (ctx, inst) => {
      const lit = F.light.amb[0] + F.light.sun[0] * 0.4;
      ctx.strokeStyle = F.rgb([60 * lit, 60 * lit, 62 * lit]);
      const P = (x, y, z) => {
        const w = F.xLocal(inst, [x, y, z], []);
        const s = cam.f / (w[2] - cam.z);
        return [cam.cx + (w[0] - cam.x) * s, cam.yH - (w[1] - cam.y) * s, s];
      };
      const a = P(1.3, 2.42, 1.3), b = P(1.0, 0.55, 1.42), c = P(1.55, 2.42, 1.3), d = P(1.25, 0.55, 1.42);
      ctx.lineWidth = Math.max(1, 0.04 * a[2]);
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
      ctx.moveTo(c[0], c[1]); ctx.lineTo(d[0], d[1]);
      for (let k = 1; k < 7; k++) {
        const f = k / 7;
        const y = 2.42 - (2.42 - 0.55) * f, x = 1.3 - 0.3 * f, zz = 1.3 + 0.12 * f;
        const p1 = P(x, y, zz), p2 = P(x + 0.25, y, zz);
        ctx.moveTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]);
      }
      // handrail around platform
      const h1 = P(0.15, 3.25, 1.18), h2 = P(2.25, 3.25, 1.18), h3 = P(2.25, 2.6, 1.18), h4 = P(0.15, 2.6, 1.18);
      ctx.moveTo(h4[0], h4[1]); ctx.lineTo(h1[0], h1[1]); ctx.lineTo(h2[0], h2[1]); ctx.lineTo(h3[0], h3[1]);
      ctx.stroke();
    } });
    // unloading auger (swings out to the left)
    const augA = add({ v: [], f: [], bias: 0.85, shadow: true });
    const augB = add({ v: [], f: [], bias: 0.85, shadow: true });
    const spout = add({ v: [], f: [], bias: 0.86 });
    function tubeFaces(p, n, col) {
      p.f = [];
      for (let k = 0; k < n; k++) {
        const j = (k + 1) % n;
        p.f.push({ i: [k, j, n + j, n + k], c: col });
      }
      const a = [], b = [];
      for (let k = 0; k < n; k++) { a.push(k); b.push(n + k); }
      p.f.push({ i: a, c: col }, { i: b, c: col });
    }
    tubeFaces(augA, 8, RED);
    tubeFaces(augB, 8, RED);
    spout.f = F.box(0, 1, 0, 1, 0, 1, DGREY).f;
    const pivot = [-2.05, 3.3, 1.18];
    function tube(p, a, b, r, n) {
      // circle around axis a->b
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
      const L = Math.hypot(dx, dy, dz);
      const ax = [dx / L, dy / L, dz / L];
      let u = [ax[1] * 0 - ax[2] * 1, ax[2] * 0 - ax[0] * 0, ax[0] * 1 - ax[1] * 0]; // ax x (0,1,0)
      let ul = Math.hypot(u[0], u[1], u[2]) || 1;
      u = [u[0] / ul, u[1] / ul, u[2] / ul];
      const v = [ax[1] * u[2] - ax[2] * u[1], ax[2] * u[0] - ax[0] * u[2], ax[0] * u[1] - ax[1] * u[0]];
      for (let k = 0; k < n; k++) {
        const t = (k / n) * Math.PI * 2;
        const c = Math.cos(t) * r, s = Math.sin(t) * r;
        p.v[k] = [a[0] + u[0] * c + v[0] * s, a[1] + u[1] * c + v[1] * s, a[2] + u[2] * c + v[2] * s];
        p.v[n + k] = [b[0] + u[0] * c + v[0] * s, b[1] + u[1] * c + v[1] * s, b[2] + u[2] * c + v[2] * s];
      }
      p.v.length = 2 * n;
    }
    function updateAuger() {
      const ps = st.swing * (Math.PI / 2) * 0.98;
      const L = 5.6;
      const dir = [Math.cos(ps), 0.09, Math.sin(ps)];
      const mid = [pivot[0] + dir[0] * L * 0.5, pivot[1] + dir[1] * L * 0.5, pivot[2] + dir[2] * L * 0.5];
      const end = [pivot[0] + dir[0] * L, pivot[1] + dir[1] * L, pivot[2] + dir[2] * L];
      tube(augA, pivot, mid, 0.17, 8);
      tube(augB, mid, end, 0.17, 8);
      const e = end;
      const bb = [e[0] - 0.16, e[0] + 0.16, e[1] - 0.45, e[1] + 0.05, e[2] - 0.16, e[2] + 0.16];
      spout.v = F.box(bb[0], bb[1], bb[2], bb[3], bb[4], bb[5], DGREY).v;
      st.spoutLocal = [e[0], e[1] - 0.45, e[2]];
    }
    // vertical riser tube at pivot
    add(F.cyl('y', pivot[0], 3.05, pivot[2], 0.2, 0.3, 8, RED, { bias: 0.8 }));

    function updateHeap() {
      const f = st.fill;
      const k = F.clamp((f - 0.12) / 0.88, 0, 1);
      const y = 2.75 + 0.82 * Math.min(1, k * 1.05);
      const ix = 0.12 + 0.1 * (1 - k), iz = 0.1 + 0.12 * (1 - k);
      const x0 = -2.3 - 0.12 * k + ix, x1 = 0.3 + 0.12 * k - ix, zz = 1.0 + 0.34 * k - iz;
      grainDec.p = [[x0, Math.min(3.585, y), -zz], [x1, Math.min(3.585, y), -zz], [x1, Math.min(3.585, y), zz], [x0, Math.min(3.585, y), zz]];
      const hk = F.clamp((f - 0.78) / 0.22, 0, 1);
      heap.v = [[-2.2, 3.59, -1.2], [0.25, 3.59, -1.2], [0.25, 3.59, 1.2], [-2.2, 3.59, 1.2], [-1.0, 3.6 + 0.55 * hk, 0]];
    }

    // lamps & reflectors on the rear
    F.addDec(chop, 'nx', { p: F.faceRect(chop.bb, 'nx', -0.95, -0.75, 0.92, 1.08, 0.01), c: [200, 30, 24], emit: () => st.lights * 0.8, ec: [255, 80, 60] });
    F.addDec(chop, 'nx', { p: F.faceRect(chop.bb, 'nx', 0.75, 0.95, 0.92, 1.08, 0.01), c: [200, 30, 24], emit: () => st.lights * 0.8, ec: [255, 80, 60] });
    F.addDec(chop, 'nx', { p: F.faceRect(chop.bb, 'nx', -0.7, -0.6, 0.94, 1.06, 0.01), c: [240, 150, 30] });
    F.addDec(chop, 'nx', { p: F.faceRect(chop.bb, 'nx', 0.6, 0.7, 0.94, 1.06, 0.01), c: [240, 150, 30] });
    // panel edges + soft gradients on the big painted panels
    for (const p of parts) {
      if (p.custom || p.wheel || !p.f.length) continue;
      p.edge = 'rgba(40,12,8,0.32)';
      if (p.shadow) p.grad = true;
    }
    const model = { parts: parts };
    const inst = { model: model, x: 0, y: 0, z: 0, th: 0, st: st, k: M.CK };
    inst.update = function (dt, speed) {
      st.wheelRot -= (speed * dt) / (0.88 * M.CK);
      st.reelRot += dt * (0.9 + 1.25 * speed) * -1 * st.reelOn;
      st.beacon += dt;
      st.clock += dt;
      if (st.poseT > 0) { st.poseT -= dt; if (st.poseT <= 0) st.pose = ''; }
      if (st.operatorWave > 0) st.operatorWave = Math.max(0, st.operatorWave - dt);
      for (const w of wheels) w.update(st.wheelRot * (0.88 / w.wheel.r));
      for (const p of parts) if (p.spin) {
        const c = p.cyl;
        st.augerSpin += dt * 0.0;
        st.augerRot += dt * 3 * st.reelOn;
        F.cylVerts('z', c.cx, c.cy, c.cz, c.r, c.h, c.n, st.augerRot, p.v);
      }
      updateAuger();
      updateHeap();
    };
    inst.update(0, 0);
    return inst;
  };

  // ---------------- tractor + grain trailer ----------------
  M.makeTractor = function () {
    const BLUE = [44, 92, 160], BLUE_D = [32, 66, 120];
    const parts = [];
    const add = (p) => (parts.push(p), p);
    const st = { wheelRot: 0, fill: 0, wave: 0 };
    // tractor (reference: rear axle at x=0)
    add(F.box(0.2, 3.1, 0.75, 1.75, -0.48, 0.48, BLUE, { shadow: true }));
    const grille = add(F.box(3.1, 3.25, 0.8, 1.7, -0.45, 0.45, [40, 40, 44], { shadow: true }));
    F.addDec(grille, 'px', { p: F.faceRect(grille.bb, 'px', -0.4, -0.18, 1.45, 1.6), c: [230, 230, 220] });
    F.addDec(grille, 'px', { p: F.faceRect(grille.bb, 'px', 0.18, 0.4, 1.45, 1.6), c: [230, 230, 220] });
    add(F.box(-0.6, 0.4, 0.75, 1.6, -0.7, 0.7, BLUE_D, { shadow: true }));
    const tc = add(F.hexa([
      [-0.85, 1.6, -0.72], [0.55, 1.6, -0.72], [0.65, 2.85, -0.72], [-0.75, 2.85, -0.72],
      [-0.85, 1.6, 0.72], [0.55, 1.6, 0.72], [0.65, 2.85, 0.72], [-0.75, 2.85, 0.72],
    ], GLASS, { shadow: true, bias: 0.5, see: true, inC: [40, 42, 46] }));
    for (const f of tc.f) if (f.k !== 'ny' && f.k !== 'py') f.glass = true;
    tc.inner = function (ctx, inst) {
      const head = F.xLocal(inst, [-0.15, 2.3, 0], []);
      const s = cam.f / (head[2] - cam.z);
      const X = cam.cx + (head[0] - cam.x) * s, Y = cam.yH - (head[1] - cam.y) * s;
      const lit = F.light.amb[0] + F.light.sun[0] * 0.3;
      ctx.fillStyle = F.rgb([170 * lit, 60 * lit, 50 * lit]);
      ctx.beginPath();
      ctx.ellipse(X, Y + 0.28 * s, 0.22 * s, 0.18 * s, 0, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = F.rgb([200 * lit, 160 * lit, 130 * lit]);
      ctx.beginPath();
      ctx.arc(X, Y, 0.1 * s, 0, 6.3);
      ctx.fill();
      if (st.wave > 0) {
        const w = Math.sin(st.wave * 14) * 0.5;
        ctx.strokeStyle = F.rgb([170 * lit, 60 * lit, 50 * lit]);
        ctx.lineWidth = 0.08 * s;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(X + 0.15 * s, Y + 0.22 * s);
        ctx.lineTo(X + 0.15 * s + Math.sin(w) * 0.28 * s, Y - 0.08 * s);
        ctx.stroke();
      }
    };
    add(F.box(-0.95, 0.75, 2.85, 2.97, -0.82, 0.82, WHITE, { shadow: true, bias: 0.8 }));
    add(F.cyl('y', 2.5, 2.15, -0.3, 0.06, 0.45, 6, BLACK, { bias: 0.6 }));
    // fenders
    for (const zz of [-1, 1]) add(F.box(-0.85, 0.85, 1.55, 1.68, zz * 0.98 - 0.32, zz * 0.98 + 0.32, BLUE, { bias: 0.2 }));
    const tw = [
      makeWheel(0, 0.82, 0.55, 0.98, true, 18),
      makeWheel(0, 0.82, 0.55, -0.98, false, 18),
      makeWheel(2.6, 0.52, 0.36, 0.86, true, 14),
      makeWheel(2.6, 0.52, 0.36, -0.86, false, 14),
    ];
    tw.forEach(add);
    // drawbar
    add(F.box(-2.4, -0.6, 0.55, 0.65, -0.08, 0.08, DGREY, {}));
    // trailer (open-top box)
    const TCOL = [128, 146, 108];
    const tb = add(F.box(-8.4, -2.6, 0.95, 2.75, -1.2, 1.2, { def: TCOL, py: [52, 46, 40] }, { shadow: true, bias: 0.15 }));
    for (const f of ['nz', 'pz']) {
      for (let k = 0; k < 6; k++) {
        const x = -8.2 + k * 1.1;
        F.addDec(tb, f, { p: F.faceRect(tb.bb, f, x, x + 0.08, 0.95, 2.75), c: [104, 120, 88] });
      }
      F.addDec(tb, f, { p: F.faceRect(tb.bb, f, -8.4, -2.6, 2.62, 2.75), c: [96, 110, 82] });
      F.addDec(tb, f, { p: F.faceRect(tb.bb, f, -8.3, -8.1, 1.05, 1.2), c: [220, 60, 40] });
      F.addDec(tb, f, { p: F.faceRect(tb.bb, f, -2.9, -2.7, 1.05, 1.2), c: [240, 150, 30] });
    }
    const tgrain = { p: [], c: GRAIN, hide: () => st.fill < 0.05 };
    tb.f.find((f) => f.k === 'py').dec = [tgrain];
    const theap = add({ v: [], f: [{ i: [0, 1, 4], c: GRAIN }, { i: [1, 2, 4], c: GRAIN }, { i: [2, 3, 4], c: GRAIN }, { i: [3, 0, 4], c: GRAIN }], bias: 0.3, hide: () => st.fill < 0.55 });
    add(F.box(-7.5, -3.5, 0.55, 0.95, -0.9, 0.9, DGREY, {}));
    const trw = [
      makeWheel(-6.1, 0.55, 0.4, 1.32, true, 14),
      makeWheel(-6.1, 0.55, 0.4, -1.32, false, 14),
      makeWheel(-4.9, 0.55, 0.4, 1.32, true, 14),
      makeWheel(-4.9, 0.55, 0.4, -1.32, false, 14),
    ];
    trw.forEach(add);
    const model = { parts: parts };
    const inst = { model: model, x: 0, y: 0, z: 0, th: 0, st: st, hidden: true };
    inst.update = function (dt, speed) {
      st.wheelRot -= (speed * dt) / 0.82;
      for (const w of tw.concat(trw)) w.update(st.wheelRot * (0.82 / w.wheel.r));
      const k = F.clamp(st.fill, 0, 1);
      const y = Math.min(2.74, 1.0 + 1.8 * k);
      tgrain.p = [[-8.3, y + 0.012, -1.1], [-2.7, y + 0.012, -1.1], [-2.7, y + 0.012, 1.1], [-8.3, y + 0.012, 1.1]];
      const hk = F.clamp((k - 0.55) / 0.45, 0, 1);
      theap.v = [[-8.25, 2.76, -1.1], [-2.75, 2.76, -1.1], [-2.75, 2.76, 1.1], [-8.25, 2.76, 1.1], [-5.5, 2.77 + 0.6 * hk, 0]];
    };
    inst.update(0, 0);
    inst.trailerCenter = [-5.5, 2.4, 0];
    return inst;
  };
})();
