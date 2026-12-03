/* f77 皆既日食 — Total Solar Eclipse
 * Plain Canvas 2D only. No external images / fonts / libraries.
 * Timeline (seconds after start):
 *   0      bright daytime sky and sun
 *   ~5     first contact: the moon starts to cover the sun
 *   ~42    second contact: diamond ring -> TOTALITY (sky turns night, silver corona)
 *   ~60    third contact: diamond ring, light starts to come back
 *   ~88    fourth contact: the moon leaves the sun
 * Touch & hold anywhere = look through eclipse glasses (during partial phases).
 */
(() => {
  'use strict';

  // ------------------------------------------------------------------ utils
  const TAU = Math.PI * 2;
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const mixC = (c1, c2, t) => [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
  const rgba = (c, a) => {
    const al = a === undefined ? 1 : clamp(a, 0, 1);
    return 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + al.toFixed(4) + ')';
  };
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function gauss(rnd) {
    return (rnd() + rnd() + rnd() + rnd() - 2) * 0.8660254; // approx N(0,1)
  }
  function mk(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w));
    c.height = Math.max(1, Math.ceil(h));
    return c;
  }
  function roundRectPath(g, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    g.moveTo(x + r, y);
    g.lineTo(x + w - r, y);
    g.quadraticCurveTo(x + w, y, x + w, y + r);
    g.lineTo(x + w, y + h - r);
    g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    g.lineTo(x + r, y + h);
    g.quadraticCurveTo(x, y + h, x, y + h - r);
    g.lineTo(x, y + r);
    g.quadraticCurveTo(x, y, x + r, y);
    g.closePath();
  }

  const params = new URLSearchParams(location.search);
  const DEBUG = params.has('debug');
  const SKIP = {};
  (params.get('skip') || '').split(',').forEach((k) => { if (k) SKIP[k] = true; });

  // ------------------------------------------------------- eclipse geometry
  // All in units of the sun radius. Sun at origin.
  const RM = 1.05;              // moon radius (slightly larger than the sun -> total eclipse)
  const LIMB_N = 240;           // samples of the (bumpy) lunar limb
  const LIMB_AMP = 0.02;        // depth of lunar valleys (makes Baily's beads)
  const PATH_ANG = -10 * Math.PI / 180;
  const PATH_OFF = 0.012;
  // moon displacement d(t) along its path: d = A*s + B*s^P (slow near totality)
  const T_MID = 51, S1 = 9, D1 = 0.04, S2 = 46, D2 = 2.05, PW = 3, EGRESS = 1.3;
  const MB = (D2 - D1 * S2 / S1) / (Math.pow(S2, PW) - Math.pow(S1, PW) * S2 / S1);
  const MA = (D1 - MB * Math.pow(S1, PW)) / S1;

  const limbR = new Float32Array(LIMB_N);
  const cosT = new Float32Array(LIMB_N);
  const sinT = new Float32Array(LIMB_N);
  const thArr = new Float32Array(LIMB_N);
  (function buildLimb() {
    const r = mulberry32(1234);
    const comps = [];
    for (let k = 0; k < 14; k++) comps.push({ f: 4 + ((r() * 60) | 0), p: r() * TAU, a: 1 / (1 + k * 0.35) });
    const sumA = comps.reduce((s, c) => s + c.a, 0);
    for (let i = 0; i < LIMB_N; i++) {
      const ph = (i / LIMB_N) * TAU;
      let n = 0;
      for (const c of comps) n += c.a * Math.sin(c.f * ph + c.p);
      n = clamp(n / (sumA * 0.55), -1, 1);
      const v = n > 0.15 ? Math.pow((n - 0.15) / 0.85, 1.3) : 0;
      limbR[i] = RM * (1 - LIMB_AMP * v);
      cosT[i] = Math.cos(ph);
      sinT[i] = Math.sin(ph);
    }
  })();

  function moonD(t) {
    const tau = t - T_MID;
    let s = Math.abs(tau);
    if (tau > S1) s = S1 + (tau - S1) * EGRESS;
    const d = MA * s + MB * Math.pow(s, PW);
    return tau < 0 ? d : -d;
  }
  const CPA = Math.cos(PATH_ANG), SPA = Math.sin(PATH_ANG);
  function moonPos(t, out) {
    const d = moonD(t);
    out.mx = d * CPA - PATH_OFF * SPA;
    out.my = d * SPA + PATH_OFF * CPA;
    out.dist = Math.hypot(out.mx, out.my);
    return out;
  }
  function overlapArea(r1, r2, d) {
    if (d >= r1 + r2) return 0;
    if (d <= Math.abs(r1 - r2)) return Math.PI * Math.min(r1, r2) * Math.min(r1, r2);
    const a = r1 * r1 * Math.acos(clamp((d * d + r1 * r1 - r2 * r2) / (2 * d * r1), -1, 1));
    const b = r2 * r2 * Math.acos(clamp((d * d + r2 * r2 - r1 * r1) / (2 * d * r2), -1, 1));
    const c = 0.5 * Math.sqrt(Math.max(0, (-d + r1 + r2) * (d + r1 - r2) * (d - r1 + r2) * (d + r1 + r2)));
    return a + b - c;
  }
  // thickness of sunlight just outside each lunar limb point (>0 = light visible there)
  function limbScan(mx, my) {
    let best = -9, bi = 0;
    for (let i = 0; i < LIMB_N; i++) {
      const px = mx + cosT[i] * limbR[i], py = my + sinT[i] * limbR[i];
      const th = 1 - Math.sqrt(px * px + py * py);
      thArr[i] = th;
      if (th > best) { best = th; bi = i; }
    }
    return { thMax: best, idx: bi };
  }
  function beadPoint(mx, my, i) {
    const th = Math.max(thArr[i], 0);
    const r = limbR[i] + th * 0.5;
    return [mx + cosT[i] * r, my + sinT[i] * r];
  }
  // grid inside the unit disc for light centroid
  const GRID = [];
  (function () {
    const n = 21;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = -1 + (2 * (i + 0.5)) / n, y = -1 + (2 * (j + 0.5)) / n;
      if (x * x + y * y <= 1) GRID.push(x, y);
    }
  })();

  // contact times (computed numerically from the same model)
  let tC1 = 0, tC2 = 0, tC3 = 0, tC4 = 0;
  let flareC2 = [-1, 0], flareC3 = [1, 0];
  (function contacts() {
    const o = {};
    let c1 = null, c2 = null, c3 = null, c4 = null;
    for (let t = 0; t < 110; t += 0.01) {
      moonPos(t, o);
      if (o.dist < 1 + RM) { if (c1 === null) c1 = t; c4 = t; }
      if (o.dist < 0.5) {
        const r = limbScan(o.mx, o.my);
        if (r.thMax <= 0) { if (c2 === null) c2 = t; c3 = t; }
      }
    }
    tC1 = c1; tC2 = c2; tC3 = c3; tC4 = c4;
    moonPos(tC2 - 0.02, o); let r = limbScan(o.mx, o.my); flareC2 = beadPoint(o.mx, o.my, r.idx);
    moonPos(tC3 + 0.02, o); r = limbScan(o.mx, o.my); flareC3 = beadPoint(o.mx, o.my, r.idx);
  })();
  const T_END = tC4 + 4.5;
  const DEMO0 = 13.5, DEMO1 = 16.8; // automatic "glasses" demonstration

  // ------------------------------------------------------------- palettes
  const SKY_DAY = [[34, 98, 204], [78, 148, 230], [184, 218, 244]];
  const SKY_STEEL = [[20, 44, 96], [46, 80, 134], [104, 126, 154]];
  const SKY_NIGHT = [[4, 8, 24], [14, 24, 58], [48, 44, 84]];
  const LP_MIN = 0.3;

  const PAL_DAY = {
    far2: [[156, 182, 210], [140, 168, 198]],
    far: [[114, 144, 178], [98, 130, 164]],
    mid: [[112, 162, 84], [84, 136, 62]],
    treeline: [[50, 96, 52], [66, 118, 62]],
    near: [[122, 184, 80], [78, 142, 52]],
    grass: [[66, 122, 44], [150, 204, 96], [96, 160, 62]],
    flowers: [[255, 255, 250], [255, 226, 90], [255, 170, 200]],
    trunk: [[92, 66, 46], [64, 46, 32]],
    canopy: [[30, 70, 34], [42, 90, 42], [58, 112, 50], [80, 138, 62], [108, 164, 78]],
    leaf: [[130, 180, 90], [24, 58, 28]],
    wall: [234, 224, 204], wall2: [206, 194, 172], roof: [178, 74, 58], roof2: [96, 108, 130], win: [72, 82, 98],
  };
  const PAL_NIGHT = {
    far2: [[42, 38, 66], [34, 32, 58]],
    far: [[28, 28, 48], [22, 22, 40]],
    mid: [[17, 21, 33], [14, 18, 28]],
    treeline: [[10, 13, 21], [12, 15, 24]],
    near: [[19, 23, 34], [10, 13, 20]],
    grass: [[9, 12, 18], [26, 31, 44], [15, 19, 28]],
    flowers: [[22, 26, 36], [22, 26, 36], [22, 26, 36]],
    trunk: [[7, 8, 12], [6, 7, 10]],
    canopy: [[5, 7, 11], [6, 8, 12], [7, 9, 13], [8, 11, 15], [10, 13, 18]],
    leaf: [[14, 17, 24], [3, 4, 7]],
    wall: [16, 17, 25], wall2: [14, 15, 22], roof: [10, 10, 15], roof2: [10, 11, 16], win: [10, 10, 14],
  };

  // ------------------------------------------------------------- canvas
  const cvs = document.getElementById('c');
  const mainCtx = cvs.getContext('2d', { alpha: false });
  let ctx = mainCtx;
  // Layer caches (re-rendered only when their slowly-changing state changes):
  //   skyC  = sky gradient, stars, horizon glow, glare, corona, prominences  (opaque, full screen)
  //   landC = landscape day/night composite                                   (transparent, lower part)
  const bgC = document.createElement('canvas');
  const bgCtx = bgC.getContext('2d', { alpha: false });
  const landC = document.createElement('canvas');
  const landCtx = landC.getContext('2d');
  const bgSig = new Float32Array(20).fill(-99);
  let bgDirty = true, bgRefreshes = 0, landNightCached = -9, landRefreshes = 0, landTopDev = 0;
  const sigHits = new Int32Array(20);

  let W = 0, H = 0, S = 1, m = 1, Rs = 40, sunX = 0, sunY = 0, horizonY = 0, landTop = 0;
  let qual = 1;
  let spr = {};            // sprites
  let land = { day: null, night: null };
  let tree = {}, people = [], birds = [], houseWins = [], dapples = [], stars = [], planets = [], clouds = [];
  let horizonGrad = null;
  let framesSinceLayout = 0;

  function farY(x) {
    const u = x / W;
    const n = 0.55 * Math.sin(u * 6.3 + 1.1) + 0.28 * Math.sin(u * 15.7 + 0.3) + 0.14 * Math.sin(u * 37 + 2.2) + 0.06 * Math.sin(u * 83 + 1);
    return horizonY - m * (0.028 + 0.042 * (n * 0.5 + 0.5));
  }
  function far2Y(x) {
    const u = x / W;
    const n = 0.6 * Math.sin(u * 4.1 + 2.6) + 0.3 * Math.sin(u * 11.3 + 0.9) + 0.1 * Math.sin(u * 29 + 0.5);
    return horizonY - m * (0.05 + 0.06 * (n * 0.5 + 0.5));
  }
  function midY(x) {
    const u = x / W;
    return horizonY + m * 0.014 - m * 0.022 * (0.5 + 0.5 * Math.sin(u * 4.6 + 0.4)) - m * 0.007 * Math.sin(u * 13 + 1.7);
  }
  function nearY(x) {
    const u = x / W;
    return horizonY + m * 0.072 - m * 0.026 * (0.5 + 0.5 * Math.sin(u * 2.7 + 2.3));
  }

  function layout() {
    W = Math.max(1, window.innerWidth);
    H = Math.max(1, window.innerHeight);
    const dpr = window.devicePixelRatio || 1;
    const cap = 2.4e6 * qual * qual;           // pixel budget (iPad Pro 12.9" ~ 1.33x)
    S = Math.min(dpr, 2 * qual);
    if (W * H * S * S > cap) S = Math.sqrt(cap / (W * H));
    S = Math.max(S, 0.5);
    cvs.width = Math.round(W * S);
    cvs.height = Math.round(H * S);
    cvs.style.width = W + 'px';
    cvs.style.height = H + 'px';
    bgC.width = cvs.width;
    bgC.height = cvs.height;
    bgDirty = true;
    landNightCached = -9;

    m = Math.min(W, H);
    const portrait = H > W * 1.05;
    Rs = clamp(Math.max(m * 0.078, Math.min(m * 0.1, Math.max(W, H) * 0.045)), 20, 140);
    sunX = W * 0.5;
    sunY = H * (portrait ? 0.33 : 0.355);
    horizonY = H * (portrait ? 0.72 : 0.70);

    buildScene();
    buildSprites();
    buildLand();
    framesSinceLayout = 0;
  }

  // -------------------------------------------------------- scene objects
  function buildScene() {
    const rnd = mulberry32(99);
    // tree on the left
    const tx = W * 0.085;
    tree = { x: tx, base: nearY(tx) + m * 0.06, cr: m * 0.15 };
    tree.cx = tree.x + m * 0.015;
    tree.cy = tree.base - m * 0.29;
    tree.top = tree.cy - tree.cr * 1.25;
    tree.sx = tree.x + m * 0.03;            // shadow ellipse
    tree.sy = tree.base + m * 0.055;
    tree.srx = tree.cr * 1.25;
    tree.sry = tree.cr * 0.3;

    landTop = Math.floor(Math.min(horizonY - m * 0.13, tree.top - 6));
    landTopDev = Math.floor(landTop * S);
    landC.width = cvs.width;
    landC.height = Math.max(1, cvs.height - landTopDev);

    // light spots under the tree (pinhole images of the sun)
    dapples = [];
    for (let i = 0; i < 26; i++) {
      const a = rnd() * TAU, r = Math.sqrt(rnd()) * 0.9;
      dapples.push({
        x: tree.sx + Math.cos(a) * r * tree.srx,
        y: tree.sy + Math.sin(a) * r * tree.sry,
        r: m * (0.006 + 0.007 * rnd()) * (0.8 + 0.4 * (Math.sin(a) * r * 0.5 + 0.5)),
        a: 0.55 + 0.45 * rnd(),
      });
    }

    // people (from behind)
    const px = W * 0.8;
    const py = H - m * 0.055;
    people = [
      { x: px, y: py, h: m * 0.2, kind: 'adult', shirt: [56, 90, 146], pants: [40, 44, 58], hair: [46, 34, 26], skin: [214, 160, 120] },
      { x: px - m * 0.085, y: py + m * 0.008, h: m * 0.13, kind: 'child', shirt: [218, 78, 66], pants: [58, 82, 132], hair: [76, 52, 32], skin: [228, 174, 134] },
    ];

    // birds
    birds = [];
    for (let i = 0; i < 5; i++) {
      birds.push({
        sp: 0.05 + rnd() * 0.05, ph: rnd() * TAU, ph2: rnd() * TAU,
        yo: rnd(), size: 0.75 + rnd() * 0.5, fr: 9 + rnd() * 5, d: rnd() * 3,
        rx: tree.cx + (rnd() - 0.5) * tree.cr * 1.2,
        ry: tree.cy + (rnd() - 0.3) * tree.cr * 0.6,
      });
    }

    // stars & planets
    stars = [];
    for (let i = 0; i < 70; i++) {
      const sz = Math.pow(rnd(), 3);
      stars.push({
        x: rnd() * W, y: rnd() * (horizonY - m * 0.1),
        r: 0.45 + sz * 1.2, a: 0.35 + 0.65 * rnd(), tw: 1 + rnd() * 3, ph: rnd() * TAU,
      });
    }
    planets = [
      { x: clamp(sunX + m * 0.3, 20, W - 20), y: clamp(sunY + m * 0.1, 20, horizonY - 20), r: 2.4, early: 1 },   // Venus
      { x: clamp(sunX - m * 0.36, 20, W - 20), y: clamp(sunY - m * 0.13, 20, horizonY - 20), r: 1.7, early: 0 }, // Jupiter
    ];

    // a few low clouds near the horizon (day / dusk / totality versions)
    clouds = [];
    for (const [u, v, w, seed] of [[0.2, 0.075, 0.15, 11], [0.58, 0.06, 0.11, 12], [0.9, 0.085, 0.13, 13]]) {
      const cw = m * w;
      const c = { x: W * u, y: horizonY - m * v, w: cw };
      c.day = buildCloud(cw, seed, [255, 255, 255], [206, 216, 232]);
      c.dusk = buildCloud(cw, seed, [126, 138, 164], [92, 102, 126]);
      c.night = buildCloud(cw, seed, [36, 36, 64], [206, 118, 92]);
      clouds.push(c);
    }

    // cached gradients
    const top = horizonY - m * 0.34;
    horizonGrad = bgCtx.createLinearGradient(0, top, 0, horizonY);
    horizonGrad.addColorStop(0, 'rgba(70,50,110,0)');
    horizonGrad.addColorStop(0.45, 'rgba(118,72,124,0.26)');
    horizonGrad.addColorStop(0.75, 'rgba(218,118,82,0.55)');
    horizonGrad.addColorStop(0.92, 'rgba(250,176,104,0.8)');
    horizonGrad.addColorStop(1, 'rgba(255,206,130,0.9)');
    horizonGrad.top = top;
  }

  // -------------------------------------------------------------- sprites
  function radialSprite(size, stops, color) {
    const c = mk(size, size), g = c.getContext('2d');
    const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    for (const [p, a] of stops) gr.addColorStop(p, 'rgba(' + color + ',' + a + ')');
    g.fillStyle = gr;
    g.fillRect(0, 0, size, size);
    return c;
  }

  function buildSunSprite(stops, spots) {
    const R = Rs * S;
    const size = Math.ceil(2 * R + 6);
    const c = mk(size, size), g = c.getContext('2d');
    const cx = size / 2;
    const gr = g.createRadialGradient(cx, cx, 0, cx, cx, R);
    for (const [p, col] of stops) gr.addColorStop(p, rgba(col));
    g.fillStyle = gr;
    g.beginPath(); g.arc(cx, cx, R, 0, TAU); g.fill();
    if (spots) {
      const list = [[0.32, -0.22, 0.045], [0.38, -0.16, 0.025], [-0.42, 0.28, 0.03], [-0.1, 0.5, 0.02]];
      for (const [x, y, r] of list) {
        g.fillStyle = 'rgba(120,50,10,0.55)';
        g.beginPath(); g.arc(cx + x * R, cx + y * R, r * R * 1.8, 0, TAU); g.fill();
        g.fillStyle = 'rgba(40,12,2,0.9)';
        g.beginPath(); g.arc(cx + x * R, cx + y * R, r * R, 0, TAU); g.fill();
      }
    }
    return c;
  }

  function buildCloud(cw, seed, top, bottom) {
    const rnd = mulberry32(seed);
    const wd = Math.ceil(cw * 1.2 * S), ht = Math.ceil(cw * 0.5 * S);
    const c = mk(wd, ht), g = c.getContext('2d');
    g.setTransform(S, 0, 0, S, 0, 0);
    const cx = cw * 0.6, base = cw * 0.46;
    const gr = g.createLinearGradient(0, base - cw * 0.3, 0, base);
    gr.addColorStop(0, rgba(top)); gr.addColorStop(0.55, rgba(mixC(top, bottom, 0.45))); gr.addColorStop(1, rgba(bottom));
    g.save();
    g.beginPath(); g.rect(0, 0, cw * 1.2, base); g.clip();
    const puffs = [];
    for (let i = 0; i < 13; i++) {
      const q = i / 12 - 0.5;
      const r = cw * (0.07 + 0.09 * (1 - Math.abs(q) * 1.6) * (0.7 + 0.6 * rnd()));
      puffs.push([cx + q * cw * 0.9, base - r * (0.55 + 0.5 * rnd()), Math.max(r, cw * 0.04)]);
    }
    g.globalAlpha = 0.35;
    g.fillStyle = gr;
    for (const [x, y, r] of puffs) { g.beginPath(); g.arc(x, y, r * 1.12, 0, TAU); g.fill(); }
    g.globalAlpha = 1;
    for (const [x, y, r] of puffs) { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
    g.restore();
    return c;
  }
  function drawClouds(s) {
    const a = Math.pow(clamp((s.Lp - LP_MIN) / (1 - LP_MIN), 0, 1), 0.8);
    for (const c of clouds) {
      const x = c.x - c.w * 0.6, y = c.y - c.w * 0.46;
      const w = c.day.width / S, h = c.day.height / S;
      if (s.T < 0.999) {
        ctx.globalAlpha = 0.9 * (a < 0.999 ? 1 : 0);
        if (a < 0.999) ctx.drawImage(c.dusk, x, y, w, h);
        ctx.globalAlpha = 0.9 * a;
        if (a > 0.001) ctx.drawImage(c.day, x, y, w, h);
      }
      if (s.T > 0.001) { ctx.globalAlpha = 0.9 * s.T; ctx.drawImage(c.night, x, y, w, h); }
    }
    ctx.globalAlpha = 1;
  }

  function buildFlare() {
    const size = 512, c = mk(size, size), g = c.getContext('2d');
    const cx = size / 2;
    g.globalCompositeOperation = 'lighter';
    let gr = g.createRadialGradient(cx, cx, 0, cx, cx, cx * 0.55);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.08, 'rgba(255,255,255,0.95)');
    gr.addColorStop(0.22, 'rgba(240,246,255,0.45)');
    gr.addColorStop(0.5, 'rgba(220,232,255,0.12)');
    gr.addColorStop(1, 'rgba(220,232,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, size, size);
    const spikes = [[0, 1], [Math.PI / 2, 0.8], [Math.PI, 1], [Math.PI * 1.5, 0.8],
      [Math.PI / 4, 0.5], [Math.PI * 3 / 4, 0.45], [Math.PI * 5 / 4, 0.5], [Math.PI * 7 / 4, 0.45]];
    for (const [a, l] of spikes) {
      const len = cx * l;
      gr = g.createRadialGradient(cx, cx, 0, cx, cx, len);
      gr.addColorStop(0, 'rgba(255,255,255,0.95)');
      gr.addColorStop(0.25, 'rgba(240,248,255,0.4)');
      gr.addColorStop(1, 'rgba(230,240,255,0)');
      g.fillStyle = gr;
      const w = 0.018;
      g.beginPath();
      g.moveTo(cx + Math.cos(a - Math.PI / 2) * 5, cx + Math.sin(a - Math.PI / 2) * 5);
      g.lineTo(cx + Math.cos(a - w) * len * 0.1, cx + Math.sin(a - w) * len * 0.1);
      g.lineTo(cx + Math.cos(a) * len, cx + Math.sin(a) * len);
      g.lineTo(cx + Math.cos(a + w) * len * 0.1, cx + Math.sin(a + w) * len * 0.1);
      g.lineTo(cx + Math.cos(a + Math.PI / 2) * 5, cx + Math.sin(a + Math.PI / 2) * 5);
      g.closePath(); g.fill();
    }
    return c;
  }

  const CORONA_EXT = 4.6;
  function buildCorona() {
    const R = Rs * S;
    const ext = CORONA_EXT;
    const size = Math.ceil(R * ext * 2);
    const c = mk(size, size), g = c.getContext('2d');
    const cx = size / 2, cy = size / 2;
    const rnd = mulberry32(2024);
    const tilt = -0.42; // solar equator
    const P = (a, r) => [cx + Math.cos(a) * r * R, cy + Math.sin(a) * r * R];
    g.globalCompositeOperation = 'lighter';

    // (a) anisotropic base glow (power-law-ish falloff)
    const profile = (r) => Math.min(1, 0.9 * Math.exp(-(r - 1) * 4.2) + 0.24 * Math.exp(-(r - 1) * 1.15));
    g.save();
    g.translate(cx, cy); g.rotate(tilt); g.scale(1.2, 0.86);
    {
      const rMax = (ext * 0.98) / 1.2;
      const gr = g.createRadialGradient(0, 0, R, 0, 0, rMax * R);
      for (let i = 0; i <= 20; i++) {
        const q = Math.pow(i / 20, 2);
        const rr = 1 + (rMax - 1) * q;
        const a = i === 20 ? 0 : profile(rr) * 0.7;
        gr.addColorStop(q, 'rgba(226,232,250,' + a.toFixed(4) + ')');
      }
      g.fillStyle = gr;
      g.fillRect(-size, -size, size * 2, size * 2);
    }
    g.restore();

    // (b) bright inner ring hugging the limb
    {
      const gr = g.createRadialGradient(cx, cy, R * 0.99, cx, cy, R * 1.7);
      gr.addColorStop(0, 'rgba(255,255,255,0.75)');
      gr.addColorStop(0.08, 'rgba(250,252,255,0.45)');
      gr.addColorStop(0.3, 'rgba(236,242,255,0.14)');
      gr.addColorStop(1, 'rgba(230,236,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, size, size);
    }

    // (c) helmet streamers
    const streamers = [
      { a: tilt + 0.05, w: 0.42, L: 4.4, b: 0.1 },
      { a: tilt + Math.PI - 0.08, w: 0.4, L: 4.1, b: -0.12 },
      { a: tilt + 0.78, w: 0.26, L: 2.9, b: -0.2 },
      { a: tilt - 0.64, w: 0.3, L: 3.4, b: 0.16 },
      { a: tilt + Math.PI + 0.72, w: 0.28, L: 3.2, b: 0.2 },
      { a: tilt + Math.PI - 0.86, w: 0.22, L: 2.6, b: -0.16 },
      { a: tilt + 1.4, w: 0.14, L: 2.0, b: -0.1 },
    ];
    for (const st of streamers) {
      for (let k = 0; k < 6; k++) {
        const wk = st.w * (1.15 - 0.15 * k);
        const Lk = Math.min(ext * 0.97, st.L * (0.55 + 0.09 * k));
        const pts = [];
        const N = 24;
        for (let i = 0; i <= N; i++) {
          const s = i / N, r = 0.99 + (Lk - 0.99) * s, hw = wk * Math.pow(1 - s, 1.5), ca = st.a + st.b * s * s;
          pts.push(P(ca - hw, r));
        }
        for (let i = N; i >= 0; i--) {
          const s = i / N, r = 0.99 + (Lk - 0.99) * s, hw = wk * Math.pow(1 - s, 1.5), ca = st.a + st.b * s * s;
          pts.push(P(ca + hw, r));
        }
        const gr = g.createRadialGradient(cx, cy, R, cx, cy, Lk * R);
        gr.addColorStop(0, 'rgba(240,244,255,0.11)');
        gr.addColorStop(0.12, 'rgba(236,240,255,0.08)');
        gr.addColorStop(0.35, 'rgba(230,236,255,0.038)');
        gr.addColorStop(1, 'rgba(230,236,255,0)');
        g.fillStyle = gr;
        g.beginPath();
        g.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
        g.closePath();
        g.fill();
      }
    }

    // (d) fine rays / striations / polar plumes
    const wsum = streamers.reduce((s, x) => s + x.w, 0);
    g.lineCap = 'round';
    for (let i = 0; i < 560; i++) {
      const u = rnd();
      let a0, a1, len, alpha, lw;
      if (u < 0.5) {
        let pick = rnd() * wsum, st = streamers[0];
        for (const s of streamers) { pick -= s.w; if (pick <= 0) { st = s; break; } }
        a0 = st.a + gauss(rnd) * st.w * 0.6;
        len = Math.min(ext * 0.97, 1.3 + rnd() * (st.L - 1.1));
        a1 = a0 + (st.a - a0) * 0.55 * ((len - 1) / st.L) + st.b * ((len - 1) / st.L);
        alpha = 0.04 + rnd() * 0.08;
        lw = R * (0.006 + rnd() * 0.016);
      } else if (u < 0.78) {
        const pole = tilt + (rnd() < 0.5 ? -Math.PI / 2 : Math.PI / 2);
        a0 = pole + gauss(rnd) * 0.42;
        len = 1.2 + rnd() * 0.75;
        a1 = a0 + (a0 - pole) * 0.35;
        alpha = 0.07 + rnd() * 0.1;
        lw = R * (0.004 + rnd() * 0.01);
      } else {
        a0 = rnd() * TAU;
        len = 1.15 + rnd() * 1.1;
        a1 = a0 + (rnd() - 0.5) * 0.06;
        alpha = 0.04 + rnd() * 0.07;
        lw = R * (0.004 + rnd() * 0.012);
      }
      const p0 = P(a0, 0.995), p2 = P(a1, len), p1 = P(a0 + (a1 - a0) * 0.3, (1 + len) * 0.5);
      const gr = g.createLinearGradient(p0[0], p0[1], p2[0], p2[1]);
      gr.addColorStop(0, 'rgba(255,255,255,' + alpha.toFixed(3) + ')');
      gr.addColorStop(0.35, 'rgba(245,248,255,' + (alpha * 0.45).toFixed(3) + ')');
      gr.addColorStop(1, 'rgba(240,245,255,0)');
      g.strokeStyle = gr;
      g.lineWidth = Math.max(0.6, lw);
      g.beginPath();
      g.moveTo(p0[0], p0[1]);
      g.quadraticCurveTo(p1[0], p1[1], p2[0], p2[1]);
      g.stroke();
    }

    // (e) very faint outer corona
    {
      const gr = g.createRadialGradient(cx, cy, R, cx, cy, ext * R);
      gr.addColorStop(0, 'rgba(220,228,255,0.07)');
      gr.addColorStop(0.4, 'rgba(220,228,255,0.025)');
      gr.addColorStop(1, 'rgba(220,228,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, size, size);
    }
    return c;
  }

  function buildProm() {
    const R = Rs * S;
    const size = Math.ceil(R * 2.7);
    const c = mk(size, size), g = c.getContext('2d');
    const cx = size / 2;
    const rnd = mulberry32(555);
    g.globalCompositeOperation = 'lighter';
    // chromosphere (thin pink layer)
    g.lineWidth = R * 0.05; g.strokeStyle = 'rgba(255,60,110,0.22)';
    g.beginPath(); g.arc(cx, cx, R * 1.02, 0, TAU); g.stroke();
    g.lineWidth = R * 0.02; g.strokeStyle = 'rgba(255,90,130,0.85)';
    g.beginPath(); g.arc(cx, cx, R * 1.008, 0, TAU); g.stroke();
    g.globalCompositeOperation = 'source-over';
    const blob = (x, y, r, a) => {
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(255,120,160,' + a.toFixed(3) + ')');
      gr.addColorStop(0.45, 'rgba(250,64,112,' + (a * 0.6).toFixed(3) + ')');
      gr.addColorStop(1, 'rgba(240,40,90,0)');
      g.fillStyle = gr;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    };
    const proms = [
      { a: 3.3, h: 0.15, type: 'loop', w: 0.09 },
      { a: 2.62, h: 0.12, type: 'flame' },
      { a: 0.18, h: 0.13, type: 'flame' },
      { a: 5.65, h: 0.16, type: 'loop', w: 0.07 },
      { a: 4.35, h: 0.1, type: 'flame' },
      { a: 1.25, h: 0.1, type: 'flame' },
      { a: 3.85, h: 0.12, type: 'flame' },
    ];
    for (const p of proms) {
      if (p.type === 'loop') {
        const n = 22;
        for (let i = 0; i < n; i++) {
          const s = i / (n - 1);
          const ang = p.a - p.w + 2 * p.w * s + (rnd() - 0.5) * 0.01;
          const r = 1 + p.h * Math.sin(Math.PI * s) * (0.85 + rnd() * 0.2);
          blob(cx + Math.cos(ang) * r * R, cx + Math.sin(ang) * r * R, R * (0.028 + rnd() * 0.018), 0.4 + rnd() * 0.25);
        }
      } else {
        const n = 16;
        for (let i = 0; i < n; i++) {
          const q = Math.pow(rnd(), 0.8);
          const r = 1 + p.h * q;
          const ang = p.a + gauss(rnd) * 0.03 * (0.5 + q) + Math.sin(q * 5) * 0.015;
          blob(cx + Math.cos(ang) * r * R, cx + Math.sin(ang) * r * R, R * (0.02 + 0.035 * (1 - q)), 0.45 + rnd() * 0.3);
        }
      }
    }
    return c;
  }

  function buildGlasses() {
    // small pinhole "dapple" canvas updated per frame
    const ds = Math.max(24, Math.ceil(40 * Math.min(S, 1.5)));
    spr.dapple = mk(ds, ds);
  }

  function buildSprites() {
    spr = {};
    spr.sunWhite = buildSunSprite([[0, [255, 255, 255]], [1, [255, 255, 255]]], false);
    spr.sunFilter = buildSunSprite([[0, [255, 178, 72]], [0.55, [250, 150, 50]], [0.85, [236, 118, 30]], [1, [196, 78, 16]]], true);
    spr.visSun = mk(spr.sunWhite.width, spr.sunWhite.height);
    spr.visFilter = mk(spr.sunWhite.width, spr.sunWhite.height);
    spr.glareCore = radialSprite(256, [[0, 1], [0.35, 0.95], [0.48, 0.62], [0.65, 0.22], [0.82, 0.06], [1, 0]], '255,255,250');
    spr.glowOrange = radialSprite(256, [[0, 0.9], [0.4, 0.5], [0.6, 0.15], [1, 0]], '255,140,40');
    spr.flare = buildFlare();
    spr.corona = buildCorona();
    spr.prom = buildProm();
    buildGlasses();
  }

  // ------------------------------------------------------------ landscape
  function buildLandWith(pal) {
    const c = mk(landC.width, landC.height), g = c.getContext('2d');
    g.setTransform(S, 0, 0, S, 0, -landTopDev);
    const rnd = mulberry32(4242);
    const vgrad = (y0, y1, c0, c1) => {
      const gr = g.createLinearGradient(0, y0, 0, y1);
      gr.addColorStop(0, rgba(c0)); gr.addColorStop(1, rgba(c1));
      return gr;
    };
    const ridge = (fn, col) => {
      g.fillStyle = col;
      g.beginPath(); g.moveTo(-2, H + 2);
      for (let x = -2; x <= W + 6; x += 3) g.lineTo(x, fn(x));
      g.lineTo(W + 6, H + 2); g.closePath(); g.fill();
    };
    // distant mountains (two ranges, aerial perspective)
    ridge(far2Y, vgrad(horizonY - m * 0.12, horizonY, pal.far2[0], pal.far2[1]));
    ridge(farY, vgrad(horizonY - m * 0.07, horizonY + m * 0.02, pal.far[0], pal.far[1]));
    // mid hills
    ridge(midY, vgrad(horizonY - m * 0.01, horizonY + m * 0.08, pal.mid[0], pal.mid[1]));
    // treeline on the hills
    for (let x = W * 0.44; x < W * 1.02; x += m * (0.006 + rnd() * 0.01)) {
      const r = m * (0.006 + rnd() * 0.008);
      const y = midY(x) + r * 0.6;
      g.fillStyle = rgba(rnd() < 0.5 ? pal.treeline[0] : pal.treeline[1]);
      g.beginPath(); g.ellipse(x, y - r * 0.6, r * 0.8, r * 1.1, 0, 0, TAU); g.fill();
    }
    // small village
    houseWins = [];
    const houses = [[0.255, 1], [0.29, 0.85], [0.322, 1.1], [0.62, 0.8]];
    for (const [u, sc] of houses) {
      const x = W * u, base = midY(x) + m * 0.006;
      const w = m * 0.026 * sc, h = m * 0.016 * sc;
      g.fillStyle = rgba(pal.wall);
      g.fillRect(x - w / 2, base - h, w, h);
      g.fillStyle = rgba(pal.wall2);
      g.fillRect(x + w * 0.15, base - h, w * 0.35, h);
      g.fillStyle = rgba(u > 0.3 ? pal.roof2 : pal.roof);
      g.beginPath();
      g.moveTo(x - w * 0.6, base - h); g.lineTo(x - w * 0.1, base - h * 1.75); g.lineTo(x + w * 0.4, base - h * 1.75); g.lineTo(x + w * 0.62, base - h);
      g.closePath(); g.fill();
      const ww = w * 0.16, wh = h * 0.3;
      for (const wx of [x - w * 0.32, x - w * 0.05, x + w * 0.24]) {
        g.fillStyle = rgba(pal.win);
        g.fillRect(wx, base - h * 0.68, ww, wh);
        houseWins.push({ x: wx, y: base - h * 0.68, w: ww, h: wh, th: 0.45 + rnd() * 0.3 });
      }
    }
    // near meadow
    ridge(nearY, vgrad(horizonY + m * 0.04, H, pal.near[0], pal.near[1]));
    // grass tufts
    g.lineCap = 'round';
    for (let i = 0; i < 360; i++) {
      const x = rnd() * W;
      const y0 = nearY(x) + 3;
      const y = y0 + Math.pow(rnd(), 0.8) * (H - y0);
      const k = (y - y0) / Math.max(1, H - y0);
      const len = m * (0.006 + 0.016 * k) * (0.7 + rnd() * 0.6);
      g.strokeStyle = rgba(pal.grass[(rnd() * 3) | 0], 0.55);
      g.lineWidth = Math.max(0.8, m * 0.0018 * (0.6 + k));
      for (let j = -1; j <= 1; j++) {
        g.beginPath();
        g.moveTo(x + j * len * 0.15, y);
        g.quadraticCurveTo(x + j * len * 0.3, y - len * 0.6, x + j * len * 0.45 + (rnd() - 0.5) * len * 0.3, y - len);
        g.stroke();
      }
    }
    for (let i = 0; i < 80; i++) {
      const x = rnd() * W;
      const y0 = nearY(x) + 6;
      const y = y0 + Math.pow(rnd(), 0.7) * (H - y0);
      const k = (y - y0) / Math.max(1, H - y0);
      const col = pal.flowers[(rnd() * 3) | 0];
      g.fillStyle = rgba(col, 0.9);
      g.beginPath(); g.arc(x, y, m * (0.0018 + 0.003 * k), 0, TAU); g.fill();
    }
    // the big tree
    const T = tree;
    g.fillStyle = vgrad(T.cy, T.base, pal.trunk[0], pal.trunk[1]);
    const tw = m * 0.022;
    g.beginPath();
    g.moveTo(T.x - tw * 1.9, T.base + m * 0.006);
    g.quadraticCurveTo(T.x - tw * 0.9, T.base - m * 0.02, T.x - tw * 0.8, T.base - m * 0.08);
    g.lineTo(T.x - tw * 0.55, T.cy + T.cr * 0.2);
    g.lineTo(T.x + tw * 0.65, T.cy + T.cr * 0.2);
    g.lineTo(T.x + tw * 0.9, T.base - m * 0.08);
    g.quadraticCurveTo(T.x + tw * 1.0, T.base - m * 0.02, T.x + tw * 2.1, T.base + m * 0.006);
    g.closePath(); g.fill();
    g.strokeStyle = rgba(pal.trunk[1]);
    g.lineCap = 'round';
    g.lineWidth = tw * 0.5;
    g.beginPath(); g.moveTo(T.x, T.cy + T.cr * 0.35); g.quadraticCurveTo(T.x + T.cr * 0.3, T.cy + T.cr * 0.1, T.x + T.cr * 0.55, T.cy - T.cr * 0.05); g.stroke();
    g.beginPath(); g.moveTo(T.x - tw * 0.2, T.cy + T.cr * 0.3); g.quadraticCurveTo(T.x - T.cr * 0.25, T.cy + T.cr * 0.05, T.x - T.cr * 0.5, T.cy - T.cr * 0.1); g.stroke();
    // canopy: clustered blobs, lit from the upper right
    const blobs = [];
    for (let i = 0; i < 120; i++) {
      const a = rnd() * TAU, rr = Math.sqrt(rnd());
      const x = T.cx + Math.cos(a) * rr * T.cr * 1.12;
      const y = T.cy + Math.sin(a) * rr * T.cr * 0.8;
      const r = T.cr * (0.13 + 0.15 * rnd());
      const l = clamp(0.5 + 0.55 * ((x - T.cx) / T.cr * 0.45 - (y - T.cy) / T.cr * 0.85) + (rnd() - 0.5) * 0.25, 0, 0.999);
      blobs.push({ x, y, r, l });
    }
    blobs.sort((a, b) => a.l - b.l);
    for (const b of blobs) {
      g.fillStyle = rgba(pal.canopy[(b.l * pal.canopy.length) | 0]);
      g.beginPath(); g.arc(b.x, b.y, b.r, 0, TAU); g.fill();
    }
    for (let i = 0; i < 420; i++) {
      const a = rnd() * TAU, rr = Math.sqrt(rnd());
      const x = T.cx + Math.cos(a) * rr * T.cr * 1.2;
      const y = T.cy + Math.sin(a) * rr * T.cr * 0.9;
      const up = (x - T.cx) * 0.4 - (y - T.cy) * 0.9 > 0;
      g.fillStyle = rgba(up ? pal.leaf[0] : pal.leaf[1], 0.35);
      g.beginPath(); g.arc(x, y, T.cr * (0.02 + rnd() * 0.03), 0, TAU); g.fill();
    }
    // soft vignette on the ground (baked)
    const big = Math.max(W, H);
    const vg = g.createRadialGradient(W * 0.5, H * 0.45, big * 0.32, W * 0.5, H * 0.45, big * 0.8);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.34)');
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = vg;
    g.fillRect(0, landTop, W, H - landTop);
    g.globalCompositeOperation = 'source-over';
    return c;
  }
  function buildLand() {
    land.day = buildLandWith(PAL_DAY);
    land.night = buildLandWith(PAL_NIGHT);
  }

  // ------------------------------------------------------------- state
  const st = {
    t: 0, mx: 3, my: 0, dist: 3, f: 1, thMax: -1, thIdx: 0, beads: [],
    T: 0, Lp: 1, L: 1, night: 0, glare: 1, diamond: 0, fx: 0, fy: 0,
    corona: 0, prom: 0, stars: 0, venus: 0, horizon: 0, umbraIn: 0, umbraOut: 0, bands: 0,
    moonOut: 0.2, moonIn: 0.9, moonCol: [20, 28, 50], direct: 1, lcx: 0, lcy: 0, wow: 0, pose: 0,
  };
  const tmpPos = {};

  function compute(t) {
    st.t = t;
    moonPos(t, tmpPos);
    const mx = tmpPos.mx, my = tmpPos.my, dist = tmpPos.dist;
    st.mx = mx; st.my = my; st.dist = dist;
    const f = 1 - overlapArea(1, RM, dist) / Math.PI;
    st.f = f;
    // limb scan for Baily's beads
    const near = dist < 0.6;
    if (near) {
      const r = limbScan(mx, my);
      st.thMax = r.thMax; st.thIdx = r.idx;
      st.beads.length = 0;
      if (r.thMax > 0 && r.thMax < 0.035) {
        const cand = [];
        for (let i = 0; i < LIMB_N; i++) {
          const v = thArr[i];
          if (v > 0 && v >= thArr[(i + 1) % LIMB_N] && v >= thArr[(i + LIMB_N - 1) % LIMB_N]) cand.push(i);
        }
        cand.sort((a, b) => thArr[b] - thArr[a]);
        for (let k = 0; k < Math.min(7, cand.length); k++) {
          const i = cand[k];
          const p = beadPoint(mx, my, i);
          st.beads.push({ x: p[0], y: p[1], th: thArr[i] });
        }
      }
    } else {
      st.thMax = 1; st.beads.length = 0;
    }
    // light centroid (for glare position)
    if (f > 0.003) {
      if (dist >= 1 + RM) { st.lcx = 0; st.lcy = 0; }
      else {
        let sx = 0, sy = 0, n = 0;
        const rm2 = RM * RM;
        for (let i = 0; i < GRID.length; i += 2) {
          const x = GRID[i], y = GRID[i + 1];
          const dx = x - mx, dy = y - my;
          if (dx * dx + dy * dy > rm2) { sx += x; sy += y; n++; }
        }
        if (n > 0) { st.lcx = sx / n; st.lcy = sy / n; }
        else { const p = beadPoint(mx, my, st.thIdx); st.lcx = p[0]; st.lcy = p[1]; }
      }
    } else if (near && st.thMax > 0) {
      const p = beadPoint(mx, my, st.thIdx); st.lcx = p[0]; st.lcy = p[1];
    }

    const T = smooth(tC2 - 0.1, tC2 + 0.9, t) * (1 - smooth(tC3 - 0.05, tC3 + 0.6, t));
    st.T = T;
    const Lp = LP_MIN + (1 - LP_MIN) * Math.pow(f, 0.55);
    st.Lp = Lp;
    st.L = Lp * (1 - T);
    st.night = Math.pow(clamp(1 - st.L, 0, 1), 1.25);
    st.glare = (1 - T) * Math.pow(f, 0.28) * smooth(0, 0.004, f + 0.001 * (st.thMax > 0 ? 1 : 0));
    st.direct = (1 - T) * smooth(0, 0.04, f);

    // diamond ring
    let dia = 0;
    if (near) {
      if (st.thMax > 0) dia = smooth(0.032, 0.004, st.thMax);
      else if (t < T_MID) dia = 1 - smooth(tC2, tC2 + 0.45, t);
      if (t > T_MID) dia *= smooth(tC3 - 0.02, tC3 + 0.2, t);
    }
    st.diamond = dia;
    if (near && st.thMax > 0) { const p = beadPoint(mx, my, st.thIdx); st.fx = p[0]; st.fy = p[1]; }
    else if (t < T_MID) { st.fx = flareC2[0]; st.fy = flareC2[1]; }
    else { st.fx = flareC3[0]; st.fy = flareC3[1]; }

    const pre = near && st.thMax > 0 ? smooth(0.022, 0.0, st.thMax) : (near ? 1 : 0);
    const preP = near && st.thMax > 0 ? smooth(0.012, 0.0, st.thMax) : (near ? 1 : 0);
    st.corona = clamp(Math.max(T, 0.6 * pre), 0, 1);
    st.prom = clamp(Math.max(T * 0.95, 0.6 * preP), 0, 1);
    st.stars = smooth(tC2 + 0.2, tC2 + 2.5, t) * (1 - smooth(tC3 - 0.6, tC3 + 1.0, t));
    st.venus = Math.max(st.stars, 0.8 * smooth(0.5, 0.3, st.L));
    st.horizon = Math.max(T, 0.45 * smooth(0.45, 0.25, st.L));
    st.umbraIn = t < tC2 + 2 ? smooth(tC2 - 4.5, tC2 + 0.3, t) : 0;
    st.umbraOut = t > tC3 - 1 && t < tC3 + 8 ? smooth(tC3 - 0.2, tC3 + 6, t) : 0;
    st.bands = smooth(tC2 - 5, tC2 - 2.2, t) * (1 - smooth(tC2 - 0.6, tC2 + 0.2, t)) +
      smooth(tC3 - 0.1, tC3 + 0.7, t) * (1 - smooth(tC3 + 2.5, tC3 + 5.5, t));
    st.moonOut = 0.17 + 0.83 * Math.max(T, smooth(0.45, 0.02, f));
    st.moonIn = Math.max(0.93, st.moonOut);
    st.moonCol = mixC([24, 32, 56], [2, 3, 7], Math.max(T, 1 - Lp));
    // poses for the people
    st.wow = T;
    st.pose = smooth(1, 4, t) * (1 - smooth(tC4 - 1, tC4 + 2, t));
  }

  // --------------------------------------------------------------- render
  function updateVis(canvas, sprite, s) {
    const g = canvas.getContext('2d');
    const sz = canvas.width;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, sz, sz);
    g.drawImage(sprite, 0, 0);
    g.globalCompositeOperation = 'destination-out';
    const R = Rs * S;
    moonPath(g, sz / 2 + s.mx * R, sz / 2 + s.my * R, R);
    g.fillStyle = '#000';
    g.fill();
    g.globalCompositeOperation = 'source-over';
  }
  function moonPath(g, cx, cy, R) {
    g.beginPath();
    for (let i = 0; i < LIMB_N; i++) {
      const r = limbR[i] * R;
      const x = cx + cosT[i] * r, y = cy + sinT[i] * r;
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.closePath();
  }

  function drawSky(s) {
    const k = Math.pow(clamp((s.Lp - LP_MIN) / (1 - LP_MIN), 0, 1), 0.8);
    const c0 = mixC(mixC(SKY_STEEL[0], SKY_DAY[0], k), SKY_NIGHT[0], s.T);
    const c1 = mixC(mixC(SKY_STEEL[1], SKY_DAY[1], k), SKY_NIGHT[1], s.T);
    const c2 = mixC(mixC(SKY_STEEL[2], SKY_DAY[2], k), SKY_NIGHT[2], s.T);
    const gr = ctx.createLinearGradient(0, 0, 0, horizonY);
    gr.addColorStop(0, rgba(c0));
    gr.addColorStop(0.55, rgba(c1));
    gr.addColorStop(1, rgba(c2));
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, W, horizonY + 2);
  }

  function drawUmbra(s) {
    // the moon's shadow rushing in from the west (right) and leaving to the east (left)
    if (s.umbraIn > 0.001 && s.T < 0.999) {
      const fx = lerp(W * 1.3, -W * 0.7, s.umbraIn);
      const gr = ctx.createLinearGradient(fx, 0, fx + W * 0.6, 0);
      gr.addColorStop(0, 'rgba(8,12,34,0)');
      gr.addColorStop(1, rgba([8, 12, 34], 0.42 * (1 - s.T)));
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, W, horizonY + 2);
    }
    if (s.umbraOut > 0.001 && s.umbraOut < 0.999) {
      const fx = lerp(W * 1.0, -W * 0.7, s.umbraOut);
      const a = 0.45 * (1 - s.umbraOut) * (1 - s.T);
      const gr = ctx.createLinearGradient(fx - W * 0.6, 0, fx, 0);
      gr.addColorStop(0, rgba([8, 12, 34], a));
      gr.addColorStop(1, 'rgba(8,12,34,0)');
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, W, horizonY + 2);
    }
  }

  function drawStars(s, clock) {
    if (s.stars > 0.005) {
      for (const p of stars) {
        const a = s.stars * p.a;
        ctx.fillStyle = 'rgba(235,240,255,' + a.toFixed(3) + ')';
        if (p.r < 1) ctx.fillRect(p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
        else { ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill(); }
      }
    }
    for (const p of planets) {
      const a = p.early ? s.venus : s.stars;
      if (a < 0.005) continue;
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = a * 0.5;
      const gr = p.r * 6;
      ctx.drawImage(spr.glareCore, p.x - gr, p.y - gr, gr * 2, gr * 2);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = 'rgba(255,252,236,' + a.toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
    }
  }

  function drawHorizonGlow(s) {
    if (s.horizon < 0.005) return;
    ctx.globalAlpha = s.horizon;
    ctx.fillStyle = horizonGrad;
    ctx.fillRect(0, horizonGrad.top, W, horizonY - horizonGrad.top + 2);
    ctx.globalAlpha = 1;
  }

  // draw a device-resolution sprite 1:1 at integer device pixels (fast path, no resampling)
  function blitCentered(img, cx, cy) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(img, Math.round(cx * S - img.width / 2), Math.round(cy * S - img.height / 2));
    ctx.setTransform(S, 0, 0, S, 0, 0);
  }
  function radialFill(x, y, r, color, stops, alpha) {
    const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
    for (const [p, a] of stops) gr.addColorStop(p, 'rgba(' + color + ',' + clamp(a * alpha, 0, 1).toFixed(4) + ')');
    ctx.fillStyle = gr;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const GLARE_WIDE = [[0, 1], [0.17, 0.62], [0.33, 0.26], [0.5, 0.11], [0.7, 0.045], [1, 0]];
  const GLARE_CORE = [[0, 1], [0.35, 0.95], [0.48, 0.62], [0.65, 0.22], [0.82, 0.06], [1, 0]];
  const RAYS = (() => {
    const rnd = mulberry32(7), out = [];
    for (let i = 0; i < 18; i++) out.push({ a: (i / 18) * TAU + 0.1 + (rnd() - 0.5) * 0.15, l: 0.45 + 0.55 * rnd(), w: 0.012 + rnd() * 0.02 });
    return out;
  })();

  function drawSunBack(s) {
    const R = Rs;
    // glare (behind the moon so the bite stays visible)
    if (s.glare > 0.003) {
      // white haze laid over the sky (source-over keeps it white instead of cyan)
      ctx.globalCompositeOperation = 'source-over';
      const gx = sunX + s.lcx * R, gy = sunY + s.lcy * R;
      radialFill(gx, gy, R * (3 + 3 * s.glare), '255,255,250', GLARE_WIDE, 0.85 * s.glare);
      radialFill(gx, gy, R * (1.6 + 1.5 * s.glare), '255,255,250', GLARE_CORE, Math.min(1, 1.1 * Math.pow(s.glare, 0.6)));
      // glare rays (thin triangles: small area, cheap)
      const rad = R * 6 * (0.45 + 0.55 * s.glare);
      const gr = ctx.createRadialGradient(gx, gy, 0, gx, gy, rad);
      const ra = 0.6 * Math.pow(s.glare, 1.3);
      gr.addColorStop(0, 'rgba(255,255,245,' + (0.9 * ra).toFixed(4) + ')');
      gr.addColorStop(0.3, 'rgba(255,252,235,' + (0.5 * ra).toFixed(4) + ')');
      gr.addColorStop(1, 'rgba(255,250,230,0)');
      ctx.fillStyle = gr;
      ctx.beginPath();
      for (const r of RAYS) {
        const len = rad * r.l, c0 = R * 0.03;
        ctx.moveTo(gx + Math.cos(r.a - r.w) * c0, gy + Math.sin(r.a - r.w) * c0);
        ctx.lineTo(gx + Math.cos(r.a) * len, gy + Math.sin(r.a) * len);
        ctx.lineTo(gx + Math.cos(r.a + r.w) * c0, gy + Math.sin(r.a + r.w) * c0);
        ctx.closePath();
      }
      ctx.fill();
    }
    // corona
    if (s.corona > 0.003) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = s.corona;
      blitCentered(spr.corona, sunX, sunY);
    }
    // diamond-ring flare (behind the moon: the moon stays black)
    if (s.diamond > 0.005) {
      const x = sunX + s.fx * R, y = sunY + s.fy * R;
      const rad = R * (1.2 + 3.4 * s.diamond);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(1, s.diamond * 1.1);
      ctx.drawImage(spr.flare, x - rad, y - rad, rad * 2, rad * 2);
    }
    ctx.globalCompositeOperation = 'source-over';
    // prominences: pink on top of the white inner corona
    if (s.prom > 0.003) {
      ctx.globalAlpha = s.prom;
      blitCentered(spr.prom, sunX, sunY);
    }
    ctx.globalAlpha = 1;
  }

  function drawSunFront(s) {
    const R = Rs;
    const mxp = sunX + s.mx * R, myp = sunY + s.my * R;
    // the moon (smooth disc; the bumpy limb is used for the sunlight cut-out)
    if (s.dist < 4) {
      ctx.fillStyle = rgba(s.moonCol);
      ctx.globalAlpha = s.moonOut;
      ctx.beginPath(); ctx.arc(mxp, myp, R * RM, 0, TAU);
      ctx.fill();
      if (s.moonOut < 0.995 && s.dist < 1 + RM) {
        ctx.save();
        ctx.beginPath(); ctx.arc(sunX, sunY, R + 1, 0, TAU); ctx.clip();
        ctx.globalAlpha = 1 - (1 - s.moonIn) / (1 - s.moonOut);
        ctx.beginPath(); ctx.arc(mxp, myp, R * RM, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
      // faint earthshine
      if (s.T > 0.01) {
        ctx.globalAlpha = 0.5 * s.T;
        const gr = ctx.createRadialGradient(mxp - R * 0.3, myp - R * 0.3, 0, mxp, myp, R * RM);
        gr.addColorStop(0, 'rgba(24,30,44,0.6)');
        gr.addColorStop(1, 'rgba(10,12,18,0)');
        ctx.fillStyle = gr;
        ctx.beginPath(); ctx.arc(mxp, myp, R * RM * 0.97, 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    // visible sun (sun minus bumpy moon)
    if (s.dist >= 1 + RM + 0.02) {
      blitCentered(spr.sunWhite, sunX, sunY);
    } else if (s.f > 0 || s.thMax > 0) {
      updateVis(spr.visSun, spr.sunWhite, s);
      blitCentered(spr.visSun, sunX, sunY);
    }
    ctx.globalCompositeOperation = 'lighter';
    // bloom over the bright crescent
    if (s.glare > 0.01) {
      const gx = sunX + s.lcx * R, gy = sunY + s.lcy * R;
      const rad = R * (0.45 + 0.6 * s.glare);
      ctx.globalAlpha = 0.26 * Math.pow(s.glare, 0.9);
      ctx.drawImage(spr.glareCore, gx - rad, gy - rad, rad * 2, rad * 2);
    }
    // Baily's beads
    if (s.beads.length) {
      for (const b of s.beads) {
        const rad = R * (0.1 + 1.5 * Math.sqrt(b.th));
        ctx.globalAlpha = clamp(0.4 + b.th * 40, 0, 1);
        ctx.drawImage(spr.glareCore, sunX + b.x * R - rad, sunY + b.y * R - rad, rad * 2, rad * 2);
      }
    }
    // diamond: brilliant point spilling just over the lunar edge
    if (s.diamond > 0.005) {
      const x = sunX + s.fx * R, y = sunY + s.fy * R;
      const rad = R * 0.32 * s.diamond;
      ctx.globalAlpha = Math.min(1, s.diamond * 1.2);
      ctx.drawImage(spr.glareCore, x - rad, y - rad, rad * 2, rad * 2);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawLensGhosts(s) {
    const a = 0.06 * s.glare;
    if (a < 0.004) return;
    const cx = W * 0.5, cy = H * 0.5;
    const gx = sunX + s.lcx * Rs, gy = sunY + s.lcy * Rs;
    const ghosts = [[0.35, 0.3, [130, 200, 255]], [0.7, 0.55, [255, 200, 130]], [1.05, 0.18, [170, 255, 200]]];
    ctx.globalCompositeOperation = 'lighter';
    for (const [k, r, col] of ghosts) {
      const x = cx + (cx - gx) * k, y = cy + (cy - gy) * k;
      const rr = Rs * r;
      const gr = ctx.createRadialGradient(x, y, 0, x, y, rr);
      gr.addColorStop(0, rgba(col, a * 0.5));
      gr.addColorStop(0.8, rgba(col, a));
      gr.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = gr;
      ctx.beginPath(); ctx.arc(x, y, rr, 0, TAU); ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  function refreshLand(s) {
    const n = s.night < 0.003 ? 0 : s.night > 0.997 ? 1 : s.night;
    if (n === landNightCached) return;
    if (n !== 0 && n !== 1 && landNightCached >= 0 && Math.abs(n - landNightCached) < 0.005) return;
    landNightCached = n;
    landRefreshes++;
    const g = landCtx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.clearRect(0, 0, landC.width, landC.height);
    if (n < 1) g.drawImage(land.day, 0, 0);
    if (n > 0) { g.globalAlpha = n; g.drawImage(land.night, 0, 0); g.globalAlpha = 1; }
  }
  function drawLand() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(landC, 0, landTopDev);
    ctx.setTransform(S, 0, 0, S, 0, 0);
  }

  function updateDapple(s) {
    const c = spr.dapple, g = c.getContext('2d');
    const sz = c.width, r = sz * 0.375, cx = sz / 2;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, sz, sz);
    const gr = g.createRadialGradient(cx, cx, r * 0.6, cx, cx, r * 1.1);
    gr.addColorStop(0, 'rgba(255,246,206,1)');
    gr.addColorStop(1, 'rgba(255,246,206,0)');
    g.fillStyle = gr;
    g.beginPath(); g.arc(cx, cx, r * 1.1, 0, TAU); g.fill();
    if (s.dist < 1 + RM) {
      g.globalCompositeOperation = 'destination-out';
      g.fillStyle = '#000';
      g.beginPath(); g.arc(cx + s.mx * r, cx + s.my * r, RM * r * 1.03, 0, TAU); g.fill();
      g.globalCompositeOperation = 'source-over';
    }
  }

  function drawGroundLife(s, clock) {
    // tree shadow + pinhole crescents
    if (s.direct > 0.01) {
      ctx.fillStyle = rgba([16, 38, 12], 0.34 * s.direct);
      ctx.beginPath(); ctx.ellipse(tree.sx, tree.sy, tree.srx, tree.sry, 0, 0, TAU); ctx.fill();
      updateDapple(s);
      ctx.globalCompositeOperation = 'lighter';
      const k = (spr.dapple.width / 2) / (spr.dapple.width * 0.375);
      for (const d of dapples) {
        ctx.globalAlpha = 0.55 * s.direct * d.a;
        ctx.save();
        ctx.translate(d.x, d.y);
        ctx.scale(d.r, d.r * 0.5);
        ctx.rotate(Math.PI); // pinhole images are upside-down
        ctx.drawImage(spr.dapple, -k, -k, 2 * k, 2 * k);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    // windows lighting up
    for (const w of houseWins) {
      const on = smooth(w.th, w.th + 0.1, s.night);
      if (on < 0.01) continue;
      ctx.fillStyle = rgba([255, 214, 128], on * 0.95);
      ctx.fillRect(w.x, w.y, w.w, w.h);
      ctx.fillStyle = rgba([255, 190, 100], on * 0.18);
      ctx.beginPath(); ctx.arc(w.x + w.w / 2, w.y + w.h / 2, w.w * 2.2, 0, TAU); ctx.fill();
    }
    // shadow bands rippling over the ground
    if (s.bands > 0.01) {
      ctx.save();
      ctx.beginPath(); ctx.rect(0, horizonY, W, H - horizonY); ctx.clip();
      ctx.translate(W * 0.5, (horizonY + H) * 0.5);
      ctx.rotate(-0.38);
      const sp = m * 0.028, len = Math.hypot(W, H);
      const off = (clock * m * 0.42) % (sp * 2);
      for (let i = -40; i <= 40; i++) {
        const y0 = i * sp + off;
        const a = s.bands * (0.035 + 0.025 * Math.sin(clock * 13 + i * 1.7));
        ctx.fillStyle = (i & 1) ? rgba([255, 255, 236], a) : rgba([0, 0, 0], a * 0.8);
        ctx.beginPath();
        for (let k = 0; k <= 10; k++) {
          const x = -len / 2 + (len * k) / 10;
          const y = y0 + Math.sin(k * 1.3 + clock * 3 + i) * sp * 0.2;
          if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        }
        for (let k = 10; k >= 0; k--) {
          const x = -len / 2 + (len * k) / 10;
          const y = y0 + sp * 0.42 + Math.sin(k * 1.1 + clock * 3.4 + i) * sp * 0.2;
          ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
    drawPeople(s, clock);
    drawBirds(s, clock);
  }

  const POSE = {
    adult: {
      idle: [[-0.18, -0.6], [-0.19, -0.45], [0.18, -0.6], [0.19, -0.45]],
      glasses: [[-0.21, -0.72], [-0.07, -0.9], [0.21, -0.72], [0.07, -0.9]],
      wow: [[-0.22, -0.92], [-0.32, -1.08], [0.19, -0.58], [0.2, -0.44]],
    },
    child: {
      idle: [[-0.17, -0.5], [-0.18, -0.36], [0.17, -0.5], [0.18, -0.36]],
      glasses: [[-0.2, -0.62], [-0.07, -0.8], [0.2, -0.62], [0.07, -0.8]],
      wow: [[-0.2, -0.86], [-0.3, -1.0], [0.2, -0.86], [0.3, -1.0]],
    },
  };
  function drawPeople(s, clock) {
    if (s.direct > 0.01) {
      ctx.fillStyle = rgba([14, 32, 10], 0.3 * s.direct);
      for (const p of people) {
        ctx.beginPath();
        ctx.ellipse(p.x + p.h * 0.03, p.y + p.h * 0.05, p.h * 0.17, p.h * 0.06, 0.1, 0, TAU);
        ctx.fill();
      }
    }
    const nightK = s.night;
    const dark = [4, 5, 8];
    const wow = s.wow;
    const gl = s.pose * (1 - wow);
    for (const p of people) {
      const P = POSE[p.kind];
      const wIdle = clamp(1 - gl - wow, 0, 1);
      const pt = (j) => [
        P.idle[j][0] * wIdle + P.glasses[j][0] * gl + P.wow[j][0] * wow,
        P.idle[j][1] * wIdle + P.glasses[j][1] * gl + P.wow[j][1] * wow,
      ];
      let hop = 0;
      if (p.kind === 'child' && wow > 0.5) {
        const since = st.t - tC2;
        if (since > 0.6 && since < 4.4) hop = Math.abs(Math.sin((since - 0.6) * Math.PI * 1.05)) * 0.07;
        if (st.t > tC3 - 2.6 && st.t < tC3) hop = Math.abs(Math.sin((st.t - tC3) * Math.PI * 1.2)) * 0.05;
      }
      const h = p.h;
      const X = (u) => p.x + u * h;
      const Y = (v) => p.y + (v - hop) * h;
      const col = (c, dk) => rgba(mixC(mixC(c, [0, 0, 0], dk), dark, nightK));
      const isA = p.kind === 'adult';
      const legTop = isA ? -0.46 : -0.4;
      const shY = isA ? -0.76 : -0.66;
      const hipW = isA ? 0.12 : 0.115;
      const shW = isA ? 0.15 : 0.13;
      const headY = isA ? -0.885 : -0.8;
      const headR = isA ? 0.085 : 0.12;
      ctx.lineCap = 'round';
      // legs
      ctx.strokeStyle = col(p.pants, 0.25);
      ctx.lineWidth = h * (isA ? 0.085 : 0.09);
      ctx.beginPath();
      ctx.moveTo(X(-0.055), Y(legTop + 0.02)); ctx.lineTo(X(-0.06), Y(-0.03));
      ctx.moveTo(X(0.055), Y(legTop + 0.02)); ctx.lineTo(X(0.06), Y(-0.03));
      ctx.stroke();
      // arms (behind the torso a little)
      ctx.strokeStyle = col(p.shirt, 0.35);
      ctx.lineWidth = h * (isA ? 0.06 : 0.07);
      const e1 = pt(0), h1 = pt(1), e2 = pt(2), h2 = pt(3);
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(X(-shW + 0.03), Y(shY + 0.02)); ctx.lineTo(X(e1[0]), Y(e1[1])); ctx.lineTo(X(h1[0]), Y(h1[1]));
      ctx.moveTo(X(shW - 0.03), Y(shY + 0.02)); ctx.lineTo(X(e2[0]), Y(e2[1])); ctx.lineTo(X(h2[0]), Y(h2[1]));
      ctx.stroke();
      // torso
      ctx.fillStyle = col(p.shirt, 0.25);
      ctx.beginPath();
      ctx.moveTo(X(-hipW), Y(legTop + 0.03));
      ctx.lineTo(X(-shW), Y(shY + 0.04));
      ctx.quadraticCurveTo(X(-shW), Y(shY - 0.02), X(-shW + 0.06), Y(shY - 0.03));
      ctx.lineTo(X(shW - 0.06), Y(shY - 0.03));
      ctx.quadraticCurveTo(X(shW), Y(shY - 0.02), X(shW), Y(shY + 0.04));
      ctx.lineTo(X(hipW), Y(legTop + 0.03));
      ctx.closePath(); ctx.fill();
      // hands
      ctx.fillStyle = col(p.skin, 0.3);
      ctx.beginPath(); ctx.arc(X(h1[0]), Y(h1[1]), h * 0.028, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(X(h2[0]), Y(h2[1]), h * 0.028, 0, TAU); ctx.fill();
      // neck + head (seen from behind: mostly hair)
      ctx.fillRect(X(-0.03), Y(shY - 0.06), h * 0.06, h * 0.05);
      ctx.fillStyle = col(p.hair, 0.1);
      ctx.beginPath(); ctx.ellipse(X(0), Y(headY), h * headR, h * headR * 0.97, 0, 0, TAU); ctx.fill();
      if (!isA) { // child's little ponytail
        ctx.beginPath(); ctx.ellipse(X(0.1), Y(headY - 0.02), h * 0.045, h * 0.03, -0.6, 0, TAU); ctx.fill();
      }
    }
  }

  function birdPos(b, clock, t) {
    const wx = W * (0.5 + 0.44 * Math.sin(clock * b.sp + b.ph));
    const y0 = sunY + Rs * 2.2, y1 = horizonY - m * 0.09;
    const wy = y0 + b.yo * Math.max(0, y1 - y0) + m * 0.02 * Math.sin(clock * b.sp * 2.3 + b.ph2);
    const k = smooth(tC2 - 16 + b.d, tC2 - 8 + b.d, t) * (1 - smooth(tC3 + 3 + b.d, tC3 + 10 + b.d, t));
    const e = k;
    return {
      x: lerp(wx, b.rx, e),
      y: lerp(wy, b.ry, e) - Math.sin(Math.PI * e) * m * 0.06,
      a: 1 - smooth(0.86, 1, k),
      k,
    };
  }
  function drawBirds(s, clock) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const col = mixC([34, 40, 52], [4, 6, 10], s.night);
    for (const b of birds) {
      const p = birdPos(b, clock, s.t);
      if (p.a < 0.02) continue;
      const sz = m * 0.014 * b.size * (1 - 0.4 * p.k);
      const fl = Math.sin(clock * b.fr + b.ph);
      ctx.strokeStyle = rgba(col, 0.9 * p.a);
      ctx.lineWidth = Math.max(1, sz * 0.22);
      ctx.beginPath();
      ctx.moveTo(p.x - sz, p.y - sz * 0.35 * fl);
      ctx.quadraticCurveTo(p.x - sz * 0.45, p.y - sz * (0.2 + 0.4 * fl), p.x, p.y);
      ctx.quadraticCurveTo(p.x + sz * 0.45, p.y - sz * (0.2 + 0.4 * fl), p.x + sz, p.y - sz * 0.35 * fl);
      ctx.stroke();
    }
  }


  function drawGlassesView(s, g) {
    // looking through solar-filter glasses: everything black except the sun
    ctx.globalAlpha = g * 0.985;
    ctx.fillStyle = '#050302';
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = g;
    const R = Rs;
    if (s.f > 0.0005 || (s.dist < 0.6 && s.thMax > 0)) {
      ctx.globalCompositeOperation = 'lighter';
      const gx = sunX + s.lcx * R, gy = sunY + s.lcy * R;
      const rad = R * 2.0;
      ctx.globalAlpha = g * 0.22 * Math.sqrt(Math.max(s.f, 0.02));
      ctx.drawImage(spr.glowOrange, gx - rad, gy - rad, rad * 2, rad * 2);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = g;
      if (s.dist < 1 + RM + 0.3) { // the moon is pitch black through the filter
        ctx.fillStyle = '#050302';
        ctx.beginPath(); ctx.arc(sunX + s.mx * R, sunY + s.my * R, R * RM * 1.01, 0, TAU); ctx.fill();
      }
      if (s.dist >= 1 + RM + 0.02) blitCentered(spr.sunFilter, sunX, sunY);
      else {
        updateVis(spr.visFilter, spr.sunFilter, s);
        blitCentered(spr.visFilter, sunX, sunY);
      }
    }
    // cardboard frame of the glasses
    const ins = m * 0.035;
    ctx.globalAlpha = g * 0.95;
    ctx.fillStyle = '#1b1712';
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    roundRectPath(ctx, ins, ins, W - ins * 2, H - ins * 2, m * 0.09);
    ctx.fill('evenodd');
    // nose notch
    ctx.beginPath();
    ctx.ellipse(W / 2, H - ins, m * 0.07, m * 0.06, 0, Math.PI, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // ----------------------------------------------------------------- UI
  function drawGlassesIcon(x, y, s, a, glow) {
    if (a < 0.01) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.globalAlpha = a;
    if (glow > 0.01) {
      ctx.fillStyle = 'rgba(255,230,140,' + (0.35 * glow).toFixed(3) + ')';
      ctx.beginPath(); ctx.ellipse(0, 0, 1.75, 1.05, 0, 0, TAU); ctx.fill();
    }
    // frame (cardboard)
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); roundRectPath(ctx, -1.18, -0.42, 2.36, 0.94, 0.3); ctx.fill();
    ctx.fillStyle = '#ffcf3d';
    ctx.beginPath(); roundRectPath(ctx, -1.2, -0.5, 2.4, 0.94, 0.3); ctx.fill();
    // temples
    ctx.strokeStyle = '#e8b52a'; ctx.lineWidth = 0.12; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-1.15, -0.35); ctx.lineTo(-1.45, -0.6); ctx.moveTo(1.15, -0.35); ctx.lineTo(1.45, -0.6); ctx.stroke();
    // lenses
    ctx.fillStyle = '#16161c';
    ctx.beginPath(); ctx.ellipse(-0.55, -0.04, 0.42, 0.3, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0.55, -0.04, 0.42, 0.3, 0, 0, TAU); ctx.fill();
    // nose notch
    ctx.fillStyle = '#e8b52a';
    ctx.beginPath(); ctx.ellipse(0, 0.44, 0.16, 0.16, 0, Math.PI, TAU); ctx.fill();
    // tiny orange crescents in the lenses
    for (const lx of [-0.55, 0.55]) {
      ctx.fillStyle = '#ff9a2c';
      ctx.beginPath(); ctx.arc(lx, -0.04, 0.13, 0, TAU); ctx.fill();
      ctx.fillStyle = '#16161c';
      ctx.beginPath(); ctx.arc(lx + 0.08, -0.08, 0.13, 0, TAU); ctx.fill();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function drawPlay(x, y, r, a, kind, clock) {
    if (a < 0.01) return;
    const pulse = 1 + 0.06 * Math.sin(clock * 4);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(r * pulse, r * pulse);
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(0,20,60,0.22)';
    ctx.beginPath(); ctx.arc(0.04, 0.06, 1, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.beginPath(); ctx.arc(0, 0, 1, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,214,90,0.95)';
    ctx.lineWidth = 0.08;
    ctx.beginPath(); ctx.arc(0, 0, 1.0, 0, TAU); ctx.stroke();
    ctx.fillStyle = '#2f6fd6';
    ctx.strokeStyle = '#2f6fd6';
    if (kind === 'play') {
      ctx.beginPath(); ctx.moveTo(-0.3, -0.45); ctx.lineTo(0.5, 0); ctx.lineTo(-0.3, 0.45); ctx.closePath();
      ctx.lineJoin = 'round'; ctx.lineWidth = 0.12; ctx.fill(); ctx.stroke();
    } else {
      ctx.lineWidth = 0.15; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(0, 0, 0.5, -Math.PI * 0.35, Math.PI * 1.35); ctx.stroke();
      const a2 = -Math.PI * 0.35;
      const ex = Math.cos(a2) * 0.5, ey = Math.sin(a2) * 0.5;
      ctx.beginPath(); ctx.moveTo(ex + 0.25, ey - 0.12); ctx.lineTo(ex - 0.02, ey + 0.02); ctx.lineTo(ex + 0.06, ey + 0.3); ctx.closePath(); ctx.fill();
      ctx.lineWidth = 0.08; ctx.lineJoin = 'round'; ctx.stroke();
      // small sun in the middle
      ctx.fillStyle = '#ffb52e';
      ctx.beginPath(); ctx.arc(0, 0, 0.18, 0, TAU); ctx.fill();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  const ripples = [];
  function drawRipples(clock) {
    for (let i = ripples.length - 1; i >= 0; i--) {
      const r = ripples[i];
      const k = (clock - r.t0) / 0.8;
      if (k >= 1) { ripples.splice(i, 1); continue; }
      ctx.strokeStyle = 'rgba(255,255,255,' + (0.5 * (1 - k)).toFixed(3) + ')';
      ctx.lineWidth = m * 0.008 * (1 - k) + 1;
      ctx.beginPath(); ctx.arc(r.x, r.y, m * (0.02 + 0.08 * k), 0, TAU); ctx.stroke();
    }
  }

  // -------------------------------------------------------------- audio
  const Sound = (() => {
    let ac = null, master = null, windGain = null, padGain = null, sfx = null;
    let nextBird = 0, nextCricket = 0, lastGainSet = 0;
    function unlock() {
      try {
        if (!ac) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return;
          ac = new AC();
          master = ac.createGain(); master.gain.value = 0.85; master.connect(ac.destination);
          sfx = ac.createGain(); sfx.gain.value = 1; sfx.connect(master);
          // soft wind (brown noise, low-passed)
          const len = Math.floor(ac.sampleRate * 2.5);
          const buf = ac.createBuffer(1, len, ac.sampleRate);
          const d = buf.getChannelData(0);
          let last = 0;
          for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.2; }
          // crossfade loop ends
          for (let i = 0; i < 2000; i++) { const k = i / 2000; d[len - 1 - i] = d[len - 1 - i] * k + d[i] * (1 - k); }
          const src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
          const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520;
          windGain = ac.createGain(); windGain.gain.value = 0;
          src.connect(lp); lp.connect(windGain); windGain.connect(master);
          src.start();
          // totality pad
          padGain = ac.createGain(); padGain.gain.value = 0;
          const plp = ac.createBiquadFilter(); plp.type = 'lowpass'; plp.frequency.value = 1300;
          plp.connect(padGain); padGain.connect(master);
          const notes = [[196.0, 'triangle', 0.5], [293.66, 'triangle', 0.36], [392.0, 'triangle', 0.3], [493.88, 'sine', 0.16], [587.33, 'sine', 0.12]];
          notes.forEach(([f, type, v], i) => {
            const o = ac.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = i % 2 ? 5 : -5;
            const g = ac.createGain(); g.gain.value = v;
            o.connect(g); g.connect(plp); o.start();
          });
        }
        if (ac.state !== 'running') ac.resume();
        const b = ac.createBuffer(1, 1, 22050);
        const s = ac.createBufferSource(); s.buffer = b; s.connect(ac.destination); s.start(0);
      } catch (e) { /* audio is optional */ }
    }
    function pan(node, p) {
      if (ac.createStereoPanner) { const sp = ac.createStereoPanner(); sp.pan.value = p; node.connect(sp); sp.connect(sfx); }
      else node.connect(sfx);
    }
    function tone(t0, f0, f1, dur, vol, type, p) {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(f0, t0);
      o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + Math.min(0.012, dur * 0.3));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); pan(g, p || 0);
      o.start(t0); o.stop(t0 + dur + 0.03);
    }
    function birdPhrase(t0) {
      const p = Math.random() * 1.6 - 0.8;
      const type = (Math.random() * 3) | 0;
      const base = 2600 + Math.random() * 1800;
      const n = 2 + ((Math.random() * 4) | 0);
      let t = t0;
      for (let i = 0; i < n; i++) {
        if (type === 0) { tone(t, base, base * 1.45, 0.07, 0.035, 'sine', p); t += 0.11; }
        else if (type === 1) { tone(t, base * 1.3, base * 0.85, 0.09, 0.03, 'sine', p); t += 0.13 + Math.random() * 0.05; }
        else { tone(t, base * 0.9, base * 1.2, 0.04, 0.03, 'sine', p); tone(t + 0.05, base * 1.25, base * 0.95, 0.05, 0.025, 'sine', p); t += 0.16; }
      }
    }
    function cricket(t0, f, p) {
      for (let i = 0; i < 3; i++) tone(t0 + i * 0.045, f, f * 0.995, 0.028, 0.012, 'sine', p);
    }
    function bell(t0, base, vol) {
      [[1, 1], [2, 0.35], [3.01, 0.15], [4.2, 0.06]].forEach(([r, a], i) => {
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = 'sine'; o.frequency.value = base * r;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(vol * a, t0 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 3.2 / (1 + i * 0.6));
        o.connect(g); g.connect(sfx);
        o.start(t0); o.stop(t0 + 3.5);
      });
    }
    function update(s, birdsActive, crickets, padLevel) {
      if (!ac || ac.state !== 'running') return;
      const now = ac.currentTime;
      if (now - lastGainSet > 0.25) {
        lastGainSet = now;
        windGain.gain.setTargetAtTime(0.045 * (0.35 + 0.65 * s.L), now, 0.6);
        padGain.gain.setTargetAtTime(0.055 * padLevel, now, padLevel > 0.5 ? 0.9 : 0.7);
      }
      if (now > nextBird) {
        if (Math.random() < birdsActive) birdPhrase(now + 0.03);
        nextBird = now + 0.35 + Math.random() * 1.5;
      }
      if (crickets > 0.2 && now > nextCricket) {
        const k = (Math.random() * 3) | 0;
        cricket(now + 0.02, [4400, 4700, 4950][k], [-0.6, 0.3, 0.7][k]);
        nextCricket = now + (0.25 + Math.random() * 0.45) / crickets;
      }
    }
    function chime(kind) {
      if (!ac || ac.state !== 'running') return;
      const now = ac.currentTime + 0.02;
      if (kind === 'c2') { bell(now, 880, 0.06); bell(now + 0.35, 1318.5, 0.04); bell(now + 0.7, 1760, 0.03); }
      else if (kind === 'c3') { bell(now, 1318.5, 0.035); }
      else if (kind === 'start') { bell(now, 1046.5, 0.025); }
      else if (kind === 'twinkle') { bell(now, [1046.5, 1174.7, 1318.5, 1568, 1760][(Math.random() * 5) | 0], 0.022); }
      else if (kind === 'glasses') { tone(now, 520, 340, 0.07, 0.03, 'triangle', 0); }
    }
    function suspend() { if (ac && ac.state === 'running') ac.suspend(); }
    function resume() { if (ac && ac.state !== 'running') ac.resume(); }
    function state() { return ac ? ac.state : 'none'; }
    return { unlock, update, chime, suspend, resume, state };
  })();

  // -------------------------------------------------------------- input
  let started = false, tl = 0, idle = 0, clock = 0, prevTl = 0;
  let glassesAmt = 0;
  const pointers = new Set();
  const consumed = new Set();
  const qT = parseFloat(params.get('t'));
  if (!isNaN(qT)) { started = true; tl = qT; prevTl = qT; }
  const FREEZE = params.has('freeze');
  const SPEED = parseFloat(params.get('speed')) || 1;
  const FORCE_GLASSES = params.has('glasses');

  function start() {
    if (started) return;
    started = true; tl = 0; prevTl = 0;
    Sound.chime('start');
  }
  function restart() {
    tl = 0; prevTl = 0;
    Sound.chime('start');
  }
  function onDown(e) {
    e.preventDefault();
    Sound.unlock();
    ripples.push({ x: e.clientX, y: e.clientY, t0: clock });
    if (!started) { start(); consumed.add(e.pointerId); }
    else if (tl > T_END) { restart(); consumed.add(e.pointerId); }
    else if (st.T > 0.5) Sound.chime('twinkle');
    else Sound.chime('glasses');
    pointers.add(e.pointerId);
  }
  function onUp(e) {
    pointers.delete(e.pointerId);
    consumed.delete(e.pointerId);
  }
  cvs.addEventListener('pointerdown', onDown, { passive: false });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
  window.addEventListener('blur', () => { pointers.clear(); consumed.clear(); });
  document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('touchend', () => Sound.unlock(), { passive: true });
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) Sound.suspend(); else Sound.resume();
  });

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(layout, 120);
  });

  // --------------------------------------------------------------- loop
  let lastNow = performance.now();
  let perfAcc = 0, perfN = 0, renderMsAvg = 0, qualDrops = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const rawDt = (now - lastNow) / 1000;
    lastNow = now;
    if (document.hidden) return;
    const dt = clamp(rawDt, 0, 0.1);
    clock += dt;
    if (!started) {
      idle += dt;
      if (idle > 3.5) start();
    } else if (!FREEZE) {
      tl += dt * SPEED;
    }
    const t0 = performance.now();
    compute(tl);

    // events
    if (prevTl < tC2 && tl >= tC2) Sound.chime('c2');
    if (prevTl < tC3 && tl >= tC3) Sound.chime('c3');
    prevTl = tl;

    // glasses
    let pressing = false;
    for (const id of pointers) if (!consumed.has(id)) { pressing = true; break; }
    const demo = started && tl > DEMO0 && tl < DEMO1;
    const canUse = started && tl < T_END && st.T < 0.35;
    const target = (FORCE_GLASSES || ((pressing || demo) && canUse)) ? 1 : 0;
    glassesAmt += (target - glassesAmt) * (1 - Math.exp(-dt / (target > glassesAmt ? 0.12 : 0.2)));
    if (FORCE_GLASSES) glassesAmt = 1;

    render(dt);

    // audio
    const birdsActive = (1 - smooth(tC2 - 14, tC2 - 6, tl) * (1 - smooth(tC3 + 4, tC3 + 12, tl))) * 0.8;
    const crickets = smooth(tC2 - 1, tC2 + 3, tl) * (1 - smooth(tC3 - 1, tC3 + 4, tl));
    Sound.update(st, birdsActive, crickets, st.T);

    const ms = performance.now() - t0;
    renderMsAvg = renderMsAvg * 0.95 + ms * 0.05;
    // adaptive quality: if frames are consistently slow, lower the resolution
    framesSinceLayout++;
    const calm = !started || tl < tC2 - 8 || tl > tC3 + 8;
    if (framesSinceLayout > 40 && rawDt < 0.25 && calm && glassesAmt < 0.01) {
      perfAcc += rawDt; perfN++;
      if (perfN >= 120) {
        const avg = perfAcc / perfN;
        if (avg > 1 / 40 && qual > 0.6) { qual *= 0.82; layout(); qualDrops++; }
        perfAcc = 0; perfN = 0;
      }
    }
  }

  // signature of the slowly-changing state; the background is re-rendered only when it changes
  const sigV = new Float32Array(16);
  const sigTol = new Float32Array([0.006, 0.004, 0.008, 0, 0, 0.004, 0.008, 0.004, 0, 0, 0.006, 0.006, 0.006, 1, 0.02, 0.008]);
  function bgChanged(s) {
    const pos = 1.5 / Rs;
    sigTol[3] = sigTol[4] = sigTol[8] = sigTol[9] = pos;
    const gOn = s.glare > 0.003, dOn = s.diamond > 0.005;
    const v = sigV, tol = sigTol;
    v[0] = s.Lp; v[1] = s.T; v[2] = s.glare; v[3] = gOn ? s.lcx : 0; v[4] = gOn ? s.lcy : 0;
    v[5] = s.corona; v[6] = s.prom; v[7] = s.diamond; v[8] = dOn ? s.fx : 0; v[9] = dOn ? s.fy : 0;
    v[10] = s.umbraIn; v[11] = s.umbraOut; v[12] = s.horizon; v[13] = 0; v[14] = s.venus; v[15] = s.stars;
    let changed = bgDirty;
    for (let i = 0; i < v.length && !changed; i++) {
      if (Math.abs(v[i] - bgSig[i]) > tol[i]) { changed = true; sigHits[i]++; }
    }
    if (changed) { for (let i = 0; i < v.length; i++) bgSig[i] = v[i]; bgDirty = false; }
    return changed;
  }
  function renderBackground(s) {
    bgRefreshes++;
    ctx = bgCtx;
    ctx.setTransform(S, 0, 0, S, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    if (!SKIP.sky) drawSky(s);
    if (!SKIP.umbra) drawUmbra(s);
    if (!SKIP.stars) drawStars(s);
    if (!SKIP.horizon) drawHorizonGlow(s);
    if (!SKIP.clouds) drawClouds(s);
    if (!SKIP.sun) drawSunBack(s);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx = mainCtx;
  }

  function render(dt) {
    const s = st;
    ctx.setTransform(S, 0, 0, S, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    if (glassesAmt < 0.995) {
      if (bgChanged(s)) renderBackground(s);
      refreshLand(s);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(bgC, 0, 0);
      ctx.setTransform(S, 0, 0, S, 0, 0);
      if (!SKIP.sun) drawSunFront(s);
      if (!SKIP.land) drawLand();
      if (!SKIP.life) drawGroundLife(s, clock);
      if (!SKIP.ghosts) drawLensGhosts(s);
    }
    if (glassesAmt > 0.003) drawGlassesView(s, glassesAmt);

    // UI (no text: icons only)
    const iconA = started ? smooth(0.3, 1.5, tl) * (1 - smooth(0.05, 0.4, s.T)) * (1 - smooth(tC4, tC4 + 2.5, tl)) : 0;
    const demo = tl > DEMO0 - 1 && tl < DEMO1;
    const hint = s.f < 0.999 && s.T < 0.05 ? 1 : 0;
    const ix = W - m * 0.1, iy = H - m * 0.085;
    const sc = m * 0.034 * (1 + 0.07 * hint * Math.sin(clock * 3.2) + 0.12 * glassesAmt + (demo ? 0.15 : 0));
    drawGlassesIcon(ix, iy, sc, iconA * (0.85 + 0.15 * glassesAmt), Math.max(glassesAmt, demo ? 0.8 : 0));
    if (demo && started && Math.floor(clock * 1.6) !== Math.floor((clock - dt) * 1.6)) {
      ripples.push({ x: ix, y: iy, t0: clock });
    }
    if (!started) drawPlay(W * 0.5, H * 0.62, m * 0.075, 1 - smooth(2.6, 3.5, idle), 'play', clock);
    if (started && tl > T_END) drawPlay(W * 0.5, H * 0.62, m * 0.07, smooth(T_END, T_END + 1, tl), 'replay', clock);
    drawRipples(clock);

    if (DEBUG) {
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(4, 4, 270, 54);
      ctx.fillStyle = '#fff';
      ctx.font = '12px monospace';
      ctx.fillText('t=' + tl.toFixed(2) + ' C2=' + tC2.toFixed(2) + ' C3=' + tC3.toFixed(2) + ' T=' + s.T.toFixed(2), 10, 20);
      ctx.fillText('f=' + s.f.toFixed(4) + ' th=' + s.thMax.toFixed(4) + ' S=' + S.toFixed(2), 10, 36);
      ctx.fillText('render ' + renderMsAvg.toFixed(2) + 'ms  px=' + cvs.width + 'x' + cvs.height + ' bg#' + bgRefreshes, 10, 52);
    }
  }

  // test hooks for headless checks
  window.__ecl = {
    info: () => ({ tl, tC1, tC2, tC3, tC4, T_END, S, W, H, Rs, qual, qualDrops, renderMs: renderMsAvg, started, glassesAmt, audio: Sound.state() }),
    setTime: (t) => { started = true; tl = t; prevTl = t; },
    press: (on) => { if (on) pointers.add(-1); else pointers.delete(-1); },
    // synchronous benchmark: render n frames and force rasterization each time
    bench: (n, t, force) => {
      if (t !== undefined) { started = true; tl = t; }
      const t0 = performance.now();
      for (let i = 0; i < n; i++) { if (force) { bgDirty = true; landNightCached = -9; } compute(tl); render(1 / 60); ctx.getImageData(0, 0, 1, 1); }
      return (performance.now() - t0) / n;
    },
    setSkip: (list) => { for (const k in SKIP) delete SKIP[k]; list.forEach((k) => { SKIP[k] = true; }); bgDirty = true; },
    bgRefreshes: () => bgRefreshes,
    landRefreshes: () => landRefreshes,
    sigHits: () => Array.from(sigHits),
  };

  layout();
  requestAnimationFrame((n) => { lastNow = n; frame(n); });
})();
