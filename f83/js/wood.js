/* f83 ロータリー切削 — wood model: log geometry, growth rings, end-face texture, veneer sheet texture */
(function () {
  'use strict';
  const F = window.F83;
  const TAU = F.TAU;

  // Three believable peeler species. Colours are for conditioned (soaked / steamed) wet wood.
  F.SPECIES = [
    { // カラマツ風: reddish heartwood, strong latewood
      key: 'larch',
      sapE: [236, 214, 172], sapL: [196, 150, 98],
      heartE: [200, 154, 116], heartL: [152, 102, 70],
      heartFrac: 0.62, late: 0.34,
      barkO: [92, 66, 52], barkO2: [52, 38, 31], barkI: [150, 98, 66], barkT: 0.012,
      ringIn: 0.0078, ringOut: 0.0034, pith: [110, 62, 40], knotC: [112, 82, 54],
      barkStyle: 0
    },
    { // シラカバ風: pale, white bark with dark lenticels
      key: 'birch',
      sapE: [240, 226, 198], sapL: [222, 200, 162],
      heartE: [232, 210, 172], heartL: [212, 186, 146],
      heartFrac: 0.28, late: 0.16,
      barkO: [228, 224, 214], barkO2: [58, 52, 50], barkI: [184, 128, 84], barkT: 0.007,
      ringIn: 0.0062, ringOut: 0.0036, pith: [170, 130, 96], knotC: [118, 92, 66],
      barkStyle: 1
    },
    { // スギ風: deep red-brown heartwood, fibrous red bark
      key: 'sugi',
      sapE: [240, 222, 186], sapL: [206, 168, 116],
      heartE: [186, 112, 84], heartL: [140, 72, 52],
      heartFrac: 0.72, late: 0.3,
      barkO: [128, 82, 58], barkO2: [80, 50, 38], barkI: [160, 110, 80], barkT: 0.010,
      ringIn: 0.0088, ringOut: 0.0040, pith: [100, 50, 36], knotC: [98, 66, 46],
      barkStyle: 2
    }
  ];

  // "something else" to put into the lathe (mischief): a giant daikon radish and a baumkuchen cake
  F.SPECIAL = {
    daikon: {
      key: 'daikon', kind: 'daikon', R0: 0.255,
      sapE: [248, 248, 240], sapL: [234, 238, 226],
      heartE: [242, 245, 234], heartL: [230, 236, 220],
      heartFrac: 0.45, late: 0.1,
      barkO: [244, 243, 232], barkO2: [212, 220, 196], barkI: [238, 242, 228], barkT: 0.004,
      ringIn: 0.016, ringOut: 0.016, pith: [226, 232, 214], knotC: [200, 210, 180],
      barkStyle: 3
    },
    cake: {
      key: 'cake', kind: 'cake', R0: 0.305,
      sapE: [246, 210, 128], sapL: [176, 104, 46],
      heartE: [246, 210, 128], heartL: [176, 104, 46],
      heartFrac: 0.0, late: 0.32,
      barkO: [252, 248, 240], barkO2: [236, 226, 210], barkI: [230, 190, 120], barkT: 0.011,
      ringIn: 0.0105, ringOut: 0.0105, pith: [86, 54, 32], knotC: [176, 104, 46],
      barkStyle: 4
    }
  };

  const NR = 256; // angular samples around the log
  F.NR = NR;

  F.makeLog = function (seed, sp) {
    const rand = F.rng(seed);
    const L = { seed, sp, NR, kind: sp.kind || 'wood' };
    const special = !!sp.kind;
    const sk = special ? 0.22 : 1;
    L.LZ = 1.3;
    L.R0 = special ? sp.R0 + rand() * 0.012 : 0.335 + rand() * 0.03;
    L.shape = F.makeHarm(rand, 2, 9, (k) => sk * (k === 2 ? 0.02 : k === 3 ? 0.011 : 0.0055 / k));
    L.barkH = F.makeHarm(rand, 1, 6, (k) => 0.22 * sk / k);
    L.seedN = (rand() * 9000) | 0;
    L.e0 = [(rand() - 0.5) * 0.034 * sk, (rand() - 0.5) * 0.034 * sk];
    L.e1 = [(rand() - 0.5) * 0.034 * sk, (rand() - 0.5) * 0.034 * sk];

    // outline + bark arrays
    L.Rorig = new Float32Array(NR);
    L.bark = new Float32Array(NR);
    L.furrow = new Float32Array(NR); // fine ragged outer bark profile (texture only)
    let mn = 9, mx = 0;
    for (let i = 0; i < NR; i++) {
      const a = (i / NR) * TAU;
      L.Rorig[i] = L.R0 * (1 + F.harm(L.shape, a));
      L.bark[i] = sp.barkT * (1 + F.harm(L.barkH, a));
      const fn = F.vnoise(i * 0.55, 3.1, L.seedN) * 0.7 + F.vnoise(i * 1.9, 7.7, L.seedN + 3) * 0.3;
      L.furrow[i] = (fn - 0.5) * sp.barkT * (sp.barkStyle === 1 ? 0.25 : special ? 0.15 : 0.9);
      if (L.Rorig[i] < mn) mn = L.Rorig[i];
      if (L.Rorig[i] > mx) mx = L.Rorig[i];
    }
    L.minR = mn; L.maxR = mx;
    let mi = 9;
    for (let i = 0; i < NR; i++) mi = Math.min(mi, L.Rorig[i] - L.bark[i] * 0.75);
    L.minInner = mi;

    // ring wobble around the pith (LUT over angle)
    const wobH = F.makeHarm(rand, 1, 5, (k) => 0.028 * (special ? 0.5 : 1) / k);
    const heartH = F.makeHarm(rand, 1, 4, (k) => 0.07 / k);
    L.wobLUT = new Float32Array(512);
    L.heartLUT = new Float32Array(512);
    for (let i = 0; i < 512; i++) {
      const a = (i / 512) * TAU;
      L.wobLUT[i] = 1 + F.harm(wobH, a);
      L.heartLUT[i] = L.R0 * sp.heartFrac * (1 + F.harm(heartH, a));
    }

    // growth rings: ring coordinate LUT over radius from pith
    const RMAX = 0.5, NL = 4096;
    L.ringLUT = new Float32Array(NL + 1);
    const bounds = [0.0016];
    let rho = 0.0016, walk = 0;
    while (rho < RMAX + 0.02) {
      walk = walk * 0.75 + (rand() - 0.5) * 0.9 * (sp.kind === 'cake' ? 0.12 : 1);
      const base = F.lerp(sp.ringIn, sp.ringOut, F.clamp(rho / 0.33, 0, 1));
      rho += base * F.clamp(1 + walk * 0.55, 0.45, 1.8);
      bounds.push(rho);
    }
    let k = 0;
    for (let i = 0; i <= NL; i++) {
      const r = (i / NL) * RMAX;
      while (k < bounds.length - 2 && bounds[k + 1] < r) k++;
      const r0 = bounds[k], r1 = bounds[k + 1];
      L.ringLUT[i] = r < r0 ? r / r0 - 1 : k + (r - r0) / (r1 - r0);
    }
    L.RMAX = RMAX; L.NL = NL;

    // knots (branches growing from the pith)
    // knots (branches growing from the pith). They reach the surface part-way through peeling,
    // show on the log as dark spots (tap to pop them out) and print a figure on the veneer.
    L.knots = [];
    const nk = special ? 0 : 3 + ((rand() * 3) | 0);
    for (let i = 0; i < nk; i++) {
      L.knots.push({
        z: 0.18 + ((i + rand() * 0.8) / nk) * (L.LZ - 0.5),
        a: rand() * TAU,
        rEnd: i === 0 ? 0.305 + rand() * 0.01 : 0.25 + rand() * 0.06,
        slope: 0.1 + rand() * 0.18,
        size: 0.85 + rand() * 0.5,
        dead: rand() < 0.45,
        popR: 0, wob: 0, hits: 0
      });
    }
    // end-face checks (radial cracks)
    L.checks = [];
    const nc = special ? 0 : 2 + ((rand() * 4) | 0);
    for (let i = 0; i < nc; i++) L.checks.push({ a: rand() * TAU, r0: rand() * 0.02, r1: 0.05 + rand() * 0.16 * (L.R0 / 0.35) });
    // sheet splits along the grain (across the ribbon) at random spots
    L.splits = [];
    let m = 1.5 + rand() * 3;
    while (m < 140 && !special) {
      const side = rand() < 0.5 ? 0 : 1;
      L.splits.push({ m, side, len: 0.04 + rand() * 0.22, w: 0.0015 + rand() * 0.0025 });
      m += 2.5 + rand() * 7;
    }
    L.sawA = rand() * TAU;
    return L;
  };

  // knot cross-section radius at radius r from the pith
  F.knotBR = (kn, r) => (0.012 + r * 0.07) * kn.size;

  // radius of original outline at local angle (interpolated)
  F.logR = function (L, a) {
    let f = (a / TAU) * NR; f -= Math.floor(f / NR) * NR;
    const i = f | 0, t = f - i, j = (i + 1) % NR;
    return L.Rorig[i] + (L.Rorig[j] - L.Rorig[i]) * t;
  };
  F.logBark = function (L, a) {
    let f = (a / TAU) * NR; f -= Math.floor(f / NR) * NR;
    const i = f | 0, t = f - i, j = (i + 1) % NR;
    return L.bark[i] + (L.bark[j] - L.bark[i]) * t;
  };

  // wood colour at local cross-section coordinate (x,y) and axial z. writes out[0..2], returns latewood amount
  F.woodAt = function (L, x, y, z, out) {
    const sp = L.sp;
    const t = z / L.LZ;
    const ex = L.e0[0] + (L.e1[0] - L.e0[0]) * t;
    const ey = L.e0[1] + (L.e1[1] - L.e0[1]) * t;
    const dx = x - ex, dy = y - ey;
    const rho = Math.sqrt(dx * dx + dy * dy);
    let ai = (Math.atan2(dy, dx) / TAU) * 512;
    if (ai < 0) ai += 512;
    const ii = (ai | 0) & 511;
    const wob = L.wobLUT[ii & 511];
    const rr = rho / wob;
    let fl = (rr / L.RMAX) * L.NL;
    if (fl > L.NL) fl = L.NL;
    const li = fl | 0, lt = fl - li;
    const rc = L.ringLUT[li] + ((L.ringLUT[li < L.NL ? li + 1 : li] - L.ringLUT[li]) * lt);
    const f = rc - Math.floor(rc);
    const late = sp.late, s = 1 - late;
    let lw;
    if (f < s) { const q = f / s; lw = q * q * q * 0.32; }
    else lw = 0.32 + 0.68 * Math.min(1, (f - s) / (late * 0.4));
    const hr = L.heartLUT[ii & 511];
    let hm = (hr + 0.012 - rr) / 0.024;
    hm = hm < 0 ? 0 : hm > 1 ? 1 : hm * hm * (3 - 2 * hm);
    const Er = sp.sapE[0] + (sp.heartE[0] - sp.sapE[0]) * hm;
    const Eg = sp.sapE[1] + (sp.heartE[1] - sp.sapE[1]) * hm;
    const Eb = sp.sapE[2] + (sp.heartE[2] - sp.sapE[2]) * hm;
    const Lr = sp.sapL[0] + (sp.heartL[0] - sp.sapL[0]) * hm;
    const Lg = sp.sapL[1] + (sp.heartL[1] - sp.sapL[1]) * hm;
    const Lb = sp.sapL[2] + (sp.heartL[2] - sp.sapL[2]) * hm;
    out[0] = Er + (Lr - Er) * lw;
    out[1] = Eg + (Lg - Eg) * lw;
    out[2] = Eb + (Lb - Eb) * lw;
    const pr = sp.kind === 'cake' ? 0.024 : 0.006;
    if (rr < pr) {
      const p = sp.kind === 'cake' ? F.clamp((pr - rr) / 0.002, 0, 1) : 1 - rr / pr;
      out[0] += (sp.pith[0] - out[0]) * p; out[1] += (sp.pith[1] - out[1]) * p; out[2] += (sp.pith[2] - out[2]) * p;
    }
    if (sp.kind === 'daikon') { // pale green towards the leaf end
      const gk = F.smooth((t - 0.62) / 0.38) * 0.6;
      out[0] += (196 - out[0]) * gk; out[1] += (226 - out[1]) * gk; out[2] += (168 - out[2]) * gk;
    }
    return lw;
  };

  // bark colour (outer surface / cross-section)
  F.barkAt = function (L, a, depthFrac, n, out) {
    const sp = L.sp;
    if (depthFrac > 0.72) { // inner bark (phloem)
      out[0] = sp.barkI[0] * (0.9 + 0.2 * n); out[1] = sp.barkI[1] * (0.9 + 0.2 * n); out[2] = sp.barkI[2] * (0.9 + 0.2 * n);
      return;
    }
    let m;
    if (sp.barkStyle === 3) m = n > 0.8 ? 0.5 : 0.1 * n; // daikon skin: smooth, faint lines
    else if (sp.barkStyle === 4) m = n > 0.7 ? 0.6 : 0.15 * n; // cake icing: white sugar
    else if (sp.barkStyle === 1) m = n > 0.78 ? 0.9 : 0.06 * n; // birch: white with dark lenticels
    else m = F.clamp((n - 0.35) * 1.6, 0, 1);
    out[0] = sp.barkO[0] + (sp.barkO2[0] - sp.barkO[0]) * m;
    out[1] = sp.barkO[1] + (sp.barkO2[1] - sp.barkO[1]) * m;
    out[2] = sp.barkO[2] + (sp.barkO2[2] - sp.barkO[2]) * m;
  };

  // ---------------------------------------------------------------------------
  // End-face texture (incremental generator so it can be spread over frames)
  F.faceTexture = function (L, size) {
    const N = size;
    const Rm = L.maxR + 0.02;
    const c = F.makeCanvas(N, N);
    const g = c.getContext('2d');
    const img = g.createImageData(N, N);
    const d = img.data;
    const px = (2 * Rm) / N;
    const col = [0, 0, 0], bc = [0, 0, 0];
    const sp = L.sp;
    const sawC = Math.cos(L.sawA), sawS = Math.sin(L.sawA);
    let row = 0;
    const job = {
      canvas: c, Rm, done: false,
      step(rows) {
        const end = Math.min(N, row + rows);
        for (; row < end; row++) {
          const y = (N / 2 - row - 0.5) * px;
          for (let colI = 0; colI < N; colI++) {
            const x = (colI + 0.5 - N / 2) * px;
            const ra = Math.sqrt(x * x + y * y);
            if (ra > Rm) continue;
            let a = Math.atan2(y, x); if (a < 0) a += TAU;
            let fi = (a / TAU) * NR; const i0 = fi | 0, ft = fi - i0, i1 = (i0 + 1) % NR;
            const Ro = L.Rorig[i0] + (L.Rorig[i1] - L.Rorig[i0]) * ft;
            const fu = L.furrow[i0] + (L.furrow[i1] - L.furrow[i0]) * ft;
            const bk = L.bark[i0] + (L.bark[i1] - L.bark[i0]) * ft;
            const Rout = Ro + fu;
            let alpha = (Rout - ra) / px + 0.5;
            if (alpha <= 0) continue;
            if (alpha > 1) alpha = 1;
            const o = (row * N + colI) * 4;
            const inner = Ro - bk;
            if (ra > inner) {
              const n = F.vnoise(a * 90, ra * 260, L.seedN + 5);
              const df = (Rout - ra) / (Rout - inner + 1e-6);
              F.barkAt(L, a, df, n, bc);
              // cambium: thin darker line at the wood boundary
              const cam = Math.max(0, 1 - Math.abs(ra - inner) / 0.0014);
              d[o] = bc[0] * (1 - cam * 0.35); d[o + 1] = bc[1] * (1 - cam * 0.4); d[o + 2] = bc[2] * (1 - cam * 0.4);
            } else {
              F.woodAt(L, x, y, 0, col);
              // end-grain pores / fine noise
              const nn = F.vnoise(x * 900, y * 900, L.seedN) * 0.6 + F.vnoise(x * 260, y * 260, L.seedN + 1) * 0.4;
              // chainsaw cross-cut marks (faint parallel arcs)
              const u = x * sawC + y * sawS, v = -x * sawS + y * sawC;
              const saw = Math.sin((u + v * v * 1.6) * 260 + F.vnoise(u * 20, v * 20, 4) * 6);
              const k = L.kind !== 'wood' ? 0.95 + nn * 0.06 : 0.9 + nn * 0.13 + (saw > 0.82 ? -0.05 : 0);
              // wet darkening toward the outside edge
              const edge = F.clamp((ra - (inner - 0.02)) / 0.02, 0, 1) * 0.06;
              d[o] = col[0] * (k - edge); d[o + 1] = col[1] * (k - edge); d[o + 2] = col[2] * (k - edge * 1.1);
            }
            d[o + 3] = alpha * 255;
          }
        }
        if (row >= N) {
          g.putImageData(img, 0, 0);
          // radial checks
          g.save();
          g.translate(N / 2, N / 2);
          g.scale(1 / px, -1 / px);
          g.lineCap = 'round';
          const rr = F.rng(L.seed + 99);
          for (const ck of L.checks) {
            g.beginPath();
            let r = ck.r0, a = ck.a;
            const ex = L.e0[0], ey = L.e0[1];
            g.moveTo(ex + Math.cos(a) * r, ey + Math.sin(a) * r);
            while (r < ck.r1) {
              r += 0.006; a += (rr() - 0.5) * 0.05;
              g.lineTo(ex + Math.cos(a) * r, ey + Math.sin(a) * r);
            }
            g.strokeStyle = 'rgba(40,24,14,0.75)';
            g.lineWidth = px * 1.6 * (sp.barkStyle === 1 ? 0.8 : 1.1);
            g.stroke();
            g.strokeStyle = 'rgba(40,24,14,0.25)';
            g.lineWidth = px * 4;
            g.stroke();
          }
          g.restore();
          this.done = true;
        }
        return this.done;
      }
    };
    return job;
  };

  // ---------------------------------------------------------------------------
  // Veneer sheet texture: unrolled ribbon. u = material distance from leading edge, v = axial z.
  // Tiles are TILE columns wide plus 1 texel of padding on each side (copied from the neighbours)
  // so that the bilinear filter never sees transparent texels at a tile seam.
  F.SHEET_PX = 200; // texels per metre along the ribbon
  F.SHEET_H = 256;  // texels across the width
  F.SHEET_TILE = 1024;

  F.makeSheet = function (L) {
    const S = { L, cols: 0, maxCols: Math.ceil(150 * F.SHEET_PX), tiles: [] };
    S.r = new Float32Array(S.maxCols);
    S.phi = new Float32Array(S.maxCols);
    S.avg = new Uint8ClampedArray(S.maxCols * 3);
    // current cutting state, set by the game before each append:
    // rough 0..1 (fast / dull knife), thick 0 thin / 1 normal / 2 thick, mark 1 step line / 2 stop line
    S.cur = { rough: 0, thick: 1, mark: 0, markUntil: -1 };
    S.starts = [0];            // material positions where a (ragged) leading edge begins
    S.knotCols = [0, 0, 0];    // columns that showed a knot, by thickness
    S.knotNow = 0;             // 1 while the knife is going through a knot
    S.barkNow = 0;             // 1 while the knife still catches bark
    return S;
  };

  function getTile(S, ti) {
    let t = S.tiles[ti];
    if (!t) {
      const c = F.makeCanvas(F.SHEET_TILE + 2, F.SHEET_H);
      t = S.tiles[ti] = { canvas: c, ctx: c.getContext('2d'), pattern: null, dirty: true, ver: 0, mips: null };
    }
    return t;
  }
  F.sheetTile = getTile;

  const colA = [0, 0, 0], colB = [0, 0, 0];
  // compute one texel column (RGBA into d at stride 'stride', offset 'o0'); returns nothing, fills S.avg
  function sheetColumn(S, uu, r, phi, d, stride, o0) {
    const PX = F.SHEET_PX, H = F.SHEET_H, L = S.L, sp = L.sp, LZ = L.LZ;
    const m = (uu + 0.5) / PX;
    const cur = S.cur, ro = cur.rough, th = cur.thick;
    const Ro = F.logR(L, phi), bk = F.logBark(L, phi);
    const barkDepth = r - (Ro - bk); // >0 -> bark on this part of the sheet
    let e0 = 0.004 + 0.016 * F.fbm(m * 3.1, 1.7, L.seedN, 3) * F.fbm(m * 0.7, 9.1, L.seedN, 2) * 1.6;
    let e1 = 0.004 + 0.016 * F.fbm(m * 3.3, 5.3, L.seedN, 3) * F.fbm(m * 0.6, 2.2, L.seedN, 2) * 1.6;
    if (ro > 0) { e0 += ro * 0.045 * F.vnoise(m * 38, 1.5, L.seedN + 40); e1 += ro * 0.045 * F.vnoise(m * 41, 6.5, L.seedN + 41); }
    const dphi = 0.25 / (PX * Math.max(r, 0.02));
    const dz = 0.25 * LZ / H;
    const ca = Math.cos(phi - dphi), sa = Math.sin(phi - dphi), cb = Math.cos(phi + dphi), sb = Math.sin(phi + dphi);
    // ragged leading edge after the latest start (first sheet, or re-threaded after a tear)
    let ms = 0;
    for (let q = S.starts.length - 1; q >= 0; q--) if (S.starts[q] <= m + 1e-6) { ms = S.starts[q]; break; }
    const ml = m - ms;
    const special = L.kind !== 'wood';
    const alphaBase = L.kind === 'daikon' ? 226 : 255;
    // thickness tint: thin = paler, thick = deeper
    const tk = th === 0 ? 0.34 : 0, dk = th === 2 ? 0.8 : 1;
    const mark = m < cur.markUntil ? cur.mark : 0;
    let knotHit = 0;
    let sr = 0, sg = 0, sb2 = 0, sn = 0;
    for (let j = 0; j < H; j++) {
      const z = ((j + 0.5) / H) * LZ;
      const o = o0 + j * stride;
      let a = 1;
      if (z < e0 || z > LZ - e1) a = 0;
      if (ml < 0.35) { const tl = 0.03 + 0.3 * F.fbm(z * 5.0, 2.0 + ms * 7.3, L.seedN + 11, 3); if (ml < tl) a = 0; }
      if (a > 0) {
        for (let q = 0; q < L.splits.length; q++) {
          const s = L.splits[q];
          const dm = m - s.m;
          if (dm > -0.01 && dm < 0.01) {
            const zz = s.side ? LZ - z : z;
            const w = s.w * (1 - zz / s.len) * (1 + ro * 2);
            if (zz < s.len * (1 + ro) && Math.abs(dm + 0.004 * Math.sin(zz * 40)) < w) a = 0;
          }
        }
      }
      let R, G, B;
      if (a > 0) {
        const bz = barkDepth + (F.vnoise(z * 7, m * 4, L.seedN + 21) - 0.5) * 0.006;
        if (bz > 0) {
          const n2 = F.vnoise(z * 40, m * 30, L.seedN + 5);
          F.barkAt(L, phi, bz > bk * 0.28 ? 0.2 : 0.9, n2, colA);
          if (special) { R = colA[0]; G = colA[1]; B = colA[2]; }
          else {
            // dried inner-bark patches read as dull brown on the ribbon
            const kc = sp.knotC;
            R = colA[0] * 0.45 + kc[0] * 0.55; G = colA[1] * 0.45 + kc[1] * 0.55; B = colA[2] * 0.45 + kc[2] * 0.55;
          }
        } else {
          // 2x2 supersampled growth-ring colour (anti-aliased figure)
          F.woodAt(L, r * ca, r * sa, z - dz, colA);
          F.woodAt(L, r * cb, r * sb, z + dz, colB);
          R = colA[0] + colB[0]; G = colA[1] + colB[1]; B = colA[2] + colB[2];
          F.woodAt(L, r * ca, r * sa, z + dz, colA);
          F.woodAt(L, r * cb, r * sb, z - dz, colB);
          R = (R + colA[0] + colB[0]) * 0.25; G = (G + colA[1] + colB[1]) * 0.25; B = (B + colA[2] + colB[2]) * 0.25;
          for (let q = 0; q < L.knots.length; q++) {
            const kn = L.knots[q];
            if (r > kn.rEnd || r < 0.07) continue;
            let da = phi - kn.a; da -= Math.round(da / TAU) * TAU;
            const ds = da * r;
            const dzk = z - (kn.z + r * kn.slope);
            const br = F.knotBR(kn, r);
            if (Math.abs(dzk) > br * 3 || Math.abs(ds) > br * 4.5) continue;
            const kc = sp.knotC, dkn = kn.dead ? 0.7 : 1;
            if (kn.popR > 0 && r <= kn.popR) {
              // the knot was popped out: a round hole every turn (polka dots)
              const q2 = (ds * ds + dzk * dzk) / (br * br);
              const jag = 0.85 + 0.12 * F.vnoise(Math.atan2(dzk, ds) * 3 + 9, r * 40, L.seedN + q);
              if (q2 < jag * jag) { a = 0; knotHit = 1; break; }
              if (q2 < 1.5) { const t = 1 - (q2 - jag * jag) / (1.5 - jag * jag); R *= 1 - 0.35 * t; G *= 1 - 0.4 * t; B *= 1 - 0.42 * t; }
              continue;
            }
            if (th === 0) {
              // thin cut through a knot: small sharp "bird's eye" dots
              const b2 = br * 0.62;
              const q2 = (ds * ds + dzk * dzk) / (b2 * b2);
              if (q2 < 1) {
                const kr = Math.sqrt(q2);
                const ring = kr > 0.7 ? 0.62 : kr < 0.3 ? 0.55 : 0.92;
                const ke = Math.min(1, (1 - kr) * 8);
                R += (kc[0] * ring * dkn - R) * ke; G += (kc[1] * ring * dkn - G) * ke; B += (kc[2] * ring * dkn - B) * ke;
                knotHit = 1;
              } else if (q2 < 7) {
                const v = F.vnoise(ds / b2 * 2.6 + q * 5, dzk / b2 * 2.6, L.seedN + 50);
                if (v > 0.74) { const t = Math.min(1, (v - 0.74) * 9); R *= 1 - 0.38 * t; G *= 1 - 0.42 * t; B *= 1 - 0.45 * t; knotHit = 1; }
              }
            } else if (th === 2) {
              // thick cut through a knot: stretched, swirling "flame"
              const q2 = (ds * ds * 0.1 + dzk * dzk) / (br * br);
              if (q2 < 1.8) {
                const kr = Math.sqrt(q2);
                const sw = Math.sin(kr * 13 + ds / br * 1.6 + dzk / br * 2);
                const ke = Math.min(1, (1.34 - kr) * 3);
                const k = (0.78 + 0.2 * sw) * dkn;
                R += (kc[0] * k * 1.08 - R) * ke; G += (kc[1] * k * 0.88 - G) * ke; B += (kc[2] * k * 0.8 - B) * ke;
                knotHit = 1;
              }
            } else {
              const q2 = (ds * ds * 0.45 + dzk * dzk) / (br * br);
              if (q2 < 1.6) {
                if (q2 < 1) {
                  const kr = Math.sqrt(q2);
                  const ring = 0.84 + 0.16 * Math.sin(kr * 16) - (kr > 0.82 ? 0.22 : 0);
                  const ke = Math.min(1, (1 - kr) * 6); // soft edge
                  R += (kc[0] * ring * dkn - R) * ke; G += (kc[1] * ring * dkn - G) * ke; B += (kc[2] * ring * dkn - B) * ke;
                  knotHit = 1;
                } else {
                  const t = 1 - (q2 - 1) / 0.6;
                  R *= 1 - 0.14 * t; G *= 1 - 0.18 * t; B *= 1 - 0.2 * t;
                }
              }
            }
          }
        }
      }
      if (a === 0) { d[o] = 0; d[o + 1] = 0; d[o + 2] = 0; d[o + 3] = 0; continue; }
      // fibre streaks run across the ribbon (along the log axis)
      const fs = 0.965 + 0.05 * F.vnoise(m * 110, z * 3.2, L.seedN + 3) + 0.02 * F.vnoise(m * 420, z * 9, L.seedN + 4);
      R *= fs * dk; G *= fs * dk * (th === 2 ? 0.95 : 1); B *= fs * dk * (th === 2 ? 0.86 : 1);
      if (th === 2 && !special) { R = Math.min(255, R * 1.06); }
      if (tk > 0) { R += (255 - R) * tk; G += (250 - G) * tk; B += (236 - B) * tk; }
      let al = alphaBase;
      if (ro > 0.02) {
        // rough, torn-up surface: fuzz, raised fibres, small lathe checks
        const h = F.hash2(uu, j, 77);
        let k = 1 + (h - 0.5) * 0.5 * ro;
        if (h > 1 - 0.05 * ro) k = 1.2;
        const cr = F.vnoise(m * 60, z * 7, L.seedN + 31);
        if (cr > 1 - 0.16 * ro) { k *= 0.72; if (cr > 1 - 0.05 * ro) al = 0; }
        const g = (R + G + B) / 3;
        R = (R + (g - R) * 0.25 * ro) * k * (1 - 0.08 * ro); G = (G + (g - G) * 0.25 * ro) * k * (1 - 0.08 * ro); B = (B + (g - B) * 0.25 * ro) * k * (1 - 0.1 * ro);
      }
      if (mark) {
        const mk = mark === 2 ? 0.62 : 0.6;
        R *= mk; G *= mk; B *= mk * 0.96;
      }
      d[o] = R; d[o + 1] = G; d[o + 2] = B; d[o + 3] = al;
      if (al > 0) { sr += R; sg += G; sb2 += B; sn++; }
    }
    if (knotHit) S.knotCols[th]++;
    S.knotNow = knotHit;
    S.barkNow = barkDepth > 0 ? 1 : 0;
    if (sn > 0) { S.avg[uu * 3] = sr / sn; S.avg[uu * 3 + 1] = sg / sn; S.avg[uu * 3 + 2] = sb2 / sn; }
    else if (uu > 0) { S.avg[uu * 3] = S.avg[uu * 3 - 3]; S.avg[uu * 3 + 1] = S.avg[uu * 3 - 2]; S.avg[uu * 3 + 2] = S.avg[uu * 3 - 1]; }
  }

  // tear the ribbon at material position m: erase a ragged strip so the end of the piece looks torn
  F.sheetTearEnd = function (S, m) {
    const PX = F.SHEET_PX, H = F.SHEET_H, TILE = F.SHEET_TILE, L = S.L;
    const u1 = m * PX;
    const pts = [];
    for (let j = 0; j <= H; j += 4) {
      const z = (j / H) * L.LZ;
      const back = 0.015 + 0.16 * F.fbm(z * 6.0, m * 3.7, L.seedN + 61, 3) + 0.03 * F.vnoise(z * 40, m, L.seedN + 62);
      pts.push([u1 - back * PX, j]);
    }
    const tiA = Math.max(0, Math.floor((u1 - 0.3 * PX) / TILE)), tiB = Math.floor(u1 / TILE);
    for (let ti = tiA; ti <= tiB; ti++) {
      const t = S.tiles[ti];
      if (!t) continue;
      const ox = -ti * TILE + 1;
      const g = t.ctx;
      g.save();
      g.globalCompositeOperation = 'destination-out';
      g.beginPath();
      g.moveTo(u1 + ox + 4, -2);
      for (const p of pts) g.lineTo(p[0] + ox, p[1]);
      g.lineTo(u1 + ox + 4, H + 2);
      g.closePath();
      g.fillStyle = '#000';
      g.fill();
      g.restore();
      t.dirty = true; t.ver++;
    }
  };

  // material wound back onto the log: forget the columns past m so they are recut later
  F.sheetRewind = function (S, m) {
    const c = Math.max(0, Math.floor(m * F.SHEET_PX));
    if (c < S.cols) S.cols = c;
  };

  let padImg = null;
  // append columns up to material length m1 (metres); cut radius r and local angle phi are interpolated
  // between (r0,phi0) at m0 and (r1,phi1) at m1
  F.sheetAppend = function (S, m0, m1, r0, r1, phi0, phi1) {
    const PX = F.SHEET_PX, H = F.SHEET_H, TILE = F.SHEET_TILE;
    const target = Math.min(S.maxCols, Math.floor(m1 * PX));
    if (target <= S.cols) return;
    let u = S.cols;
    while (u < target) {
      const ti = (u / TILE) | 0;
      const tEnd = Math.min(target, (ti + 1) * TILE);
      const n = tEnd - u;
      const tile = getTile(S, ti);
      const img = tile.ctx.createImageData(n, H);
      for (let k = 0; k < n; k++) {
        const uu = u + k;
        const m = (uu + 0.5) / PX;
        const t = m1 > m0 ? F.clamp((m - m0) / (m1 - m0), 0, 1) : 1;
        const r = r0 + (r1 - r0) * t, phi = phi0 + (phi1 - phi0) * t;
        S.r[uu] = r; S.phi[uu] = phi;
        sheetColumn(S, uu, r, phi, img.data, n * 4, k * 4);
      }
      tile.ctx.putImageData(img, u - ti * TILE + 1, 0);
      tile.dirty = true; tile.ver++;
      // padding copies across tile seams
      if (!padImg) padImg = tile.ctx.createImageData(1, H);
      if (u === ti * TILE && ti > 0) {
        for (let j = 0; j < H; j++) for (let c = 0; c < 4; c++) padImg.data[j * 4 + c] = img.data[j * n * 4 + c];
        const prev = getTile(S, ti - 1); prev.ctx.putImageData(padImg, TILE + 1, 0); prev.dirty = true; prev.ver++;
      }
      if (tEnd === (ti + 1) * TILE) {
        const k = n - 1;
        for (let j = 0; j < H; j++) for (let c = 0; c < 4; c++) padImg.data[j * 4 + c] = img.data[(j * n + k) * 4 + c];
        const nx = getTile(S, ti + 1); nx.ctx.putImageData(padImg, 0, 0); nx.dirty = true; nx.ver++;
      }
      u = tEnd;
    }
    S.cols = target;
  };
})();
