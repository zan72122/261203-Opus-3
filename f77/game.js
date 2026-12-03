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
  let tree = {}, people = [], birds = [], houseWins = [], houses = [], dapples = [], stars = [], planets = [], clouds = [];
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

  // big puffy cloud that can be pushed around (rendered at half resolution: clouds are soft)
  function buildBigCloud(cw, seed, top, bottom) {
    const rnd = mulberry32(seed);
    const k = Math.max(0.5, S * 0.5);
    const wd = cw * 1.2, ht = cw * 0.7;
    const c = mk(wd * k, ht * k), g = c.getContext('2d');
    g.setTransform(k, 0, 0, k, 0, 0);
    const cx = wd / 2, cy = ht * 0.52;
    const puffs = [];
    const rows = [[0.13, 6, 0.42, 0.12], [0.0, 5, 0.33, 0.155], [-0.125, 3, 0.19, 0.15]];
    for (const [ry, n, span, rr] of rows) {
      for (let i = 0; i < n; i++) {
        const q = i / (n - 1) * 2 - 1;
        puffs.push([cx + q * span * cw + (rnd() - 0.5) * 0.03 * cw, cy + ry * cw + (rnd() - 0.5) * 0.03 * cw, cw * rr * (0.85 + 0.3 * rnd())]);
      }
    }
    const gr = g.createLinearGradient(0, cy - 0.3 * cw, 0, cy + 0.23 * cw);
    gr.addColorStop(0, rgba(top)); gr.addColorStop(0.5, rgba(mixC(top, bottom, 0.4))); gr.addColorStop(1, rgba(bottom));
    g.save();
    g.beginPath(); g.rect(0, 0, wd, cy + 0.225 * cw); g.clip();
    g.fillStyle = gr;
    g.globalAlpha = 0.3;
    for (const [x, y, r] of puffs) { g.beginPath(); g.arc(x, y, r * 1.12, 0, TAU); g.fill(); }
    g.globalAlpha = 1;
    for (const [x, y, r] of puffs) { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
    g.globalAlpha = 0.12;
    g.fillStyle = rgba(mixC(top, [255, 255, 255], 0.5));
    for (const [x, y, r] of puffs) {
      if (y < cy + 0.05 * cw) { g.beginPath(); g.arc(x - r * 0.18, y - r * 0.24, r * 0.6, 0, TAU); g.fill(); }
    }
    g.restore();
    c.k = k; c.cw = cw; c.cx = cx; c.cy = cy;
    return c;
  }
  function buildComet() {
    const L = m * 0.2, k = Math.max(0.5, S * 0.6);
    const c = mk(L * k, L * 0.3 * k), g = c.getContext('2d');
    g.setTransform(k, 0, 0, k, 0, 0);
    const hy = L * 0.15;
    const gr = g.createLinearGradient(L, hy, 0, hy);
    gr.addColorStop(0, 'rgba(220,240,255,0.75)');
    gr.addColorStop(0.3, 'rgba(180,215,255,0.28)');
    gr.addColorStop(1, 'rgba(160,200,255,0)');
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(L * 0.97, hy - L * 0.012); g.quadraticCurveTo(L * 0.4, hy - L * 0.05, 0, hy - L * 0.11);
    g.lineTo(0, hy + L * 0.05); g.quadraticCurveTo(L * 0.4, hy + L * 0.02, L * 0.97, hy + L * 0.012); g.closePath(); g.fill();
    const hg = g.createRadialGradient(L * 0.96, hy, 0, L * 0.96, hy, L * 0.035);
    hg.addColorStop(0, 'rgba(255,255,255,1)'); hg.addColorStop(1, 'rgba(200,230,255,0)');
    g.fillStyle = hg; g.fillRect(L * 0.9, hy - L * 0.04, L * 0.1, L * 0.08);
    c.k = k;
    return c;
  }
  function buildMilky() {
    const k = Math.max(0.4, S * 0.4);
    const w = W, h = horizonY;
    const c = mk(w * k, h * k), g = c.getContext('2d');
    g.setTransform(k, 0, 0, k, 0, 0);
    const rnd = mulberry32(31);
    g.translate(w * 0.5, h * 0.5); g.rotate(-0.5);
    const len = Math.hypot(w, h);
    const gr = g.createLinearGradient(0, -m * 0.12, 0, m * 0.12);
    gr.addColorStop(0, 'rgba(150,160,220,0)'); gr.addColorStop(0.5, 'rgba(170,175,230,0.22)'); gr.addColorStop(1, 'rgba(150,160,220,0)');
    g.fillStyle = gr; g.fillRect(-len / 2, -m * 0.12, len, m * 0.24);
    for (let i = 0; i < 520; i++) {
      const x = (rnd() - 0.5) * len, y = gauss(rnd) * m * 0.05;
      g.fillStyle = 'rgba(235,240,255,' + (0.15 + rnd() * 0.5).toFixed(2) + ')';
      const r = 0.4 + rnd() * 0.9;
      g.fillRect(x, y, r, r);
    }
    g.fillStyle = 'rgba(20,16,40,0.35)';
    for (let i = 0; i < 14; i++) { g.beginPath(); g.ellipse((rnd() - 0.5) * len * 0.8, gauss(rnd) * m * 0.015, m * (0.03 + rnd() * 0.05), m * 0.008, 0, 0, TAU); g.fill(); }
    c.k = k;
    return c;
  }

  function buildSprites() {
    spr = {};
    spr.bigClouds = [];
    for (const seed of [21, 22, 23]) {
      const cw = Rs * 4.3;
      spr.bigClouds.push({
        day: buildBigCloud(cw, seed, [255, 255, 255], [196, 208, 228]),
        dusk: buildBigCloud(cw, seed, [132, 142, 168], [88, 98, 124]),
        night: buildBigCloud(cw, seed, [46, 48, 78], [104, 76, 88]),
      });
    }
    spr.comet = buildComet();
    spr.milky = buildMilky();
    spr.after = [radialSprite(128, [[0, 0.9], [0.5, 0.55], [1, 0]], '190,140,255'),
      radialSprite(128, [[0, 0.9], [0.5, 0.55], [1, 0]], '130,240,190'),
      radialSprite(128, [[0, 0.9], [0.5, 0.55], [1, 0]], '255,150,220')];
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
    houses = [];
    const houseDefs = [[0.255, 1], [0.29, 0.85], [0.322, 1.1], [0.62, 0.8]];
    for (const [u, sc] of houseDefs) {
      const x = W * u, base = midY(x) + m * 0.006;
      const w = m * 0.026 * sc, h = m * 0.016 * sc;
      houses.push({ x, base, w, h, wins: [houseWins.length, houseWins.length + 1, houseWins.length + 2] });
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
    moonOut: 0.2, moonIn: 0.9, moonCol: [20, 28, 50], direct: 1, lcx: 0, lcy: 0, wow: 0, pose: 0, cover: 0, glare0: 0,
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
    // windows lighting up (automatic at dusk, or switched by the player)
    for (let i = 0; i < houseWins.length; i++) {
      const w = houseWins[i];
      const on = winVis[i];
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
    drawBlanket(s);
    drawPeople(s, clock);
    drawBirds(s, clock);
    drawExtraBirds(s, clock);
  }

  // arm poses: [elbowL x,y, handL x,y, elbowR x,y, handR x,y] in units of the person's height
  const POSE = {
    adult: {
      idle: [-0.18, -0.6, -0.19, -0.45, 0.18, -0.6, 0.19, -0.45],
      glasses: [-0.21, -0.72, -0.07, -0.9, 0.21, -0.72, 0.07, -0.9],
      wow: [-0.22, -0.92, -0.32, -1.08, 0.19, -0.58, 0.2, -0.44],
      cheer: [-0.22, -0.92, -0.3, -1.08, 0.22, -0.92, 0.3, -1.08],
      cover: [-0.21, -0.74, -0.09, -0.88, 0.21, -0.74, 0.09, -0.88],
      shrug: [-0.25, -0.6, -0.33, -0.73, 0.25, -0.6, 0.33, -0.73],
      camera: [-0.17, -0.74, -0.06, -0.86, 0.17, -0.74, 0.06, -0.86],
      wave: [-0.18, -0.6, -0.19, -0.45, 0.24, -0.9, 0.3, -1.06],
      point: [-0.18, -0.6, -0.19, -0.45, 0.17, -0.9, 0.1, -1.1],
      sit: [-0.2, -0.56, -0.12, -0.47, 0.2, -0.56, 0.12, -0.47],
    },
    child: {
      idle: [-0.17, -0.5, -0.18, -0.36, 0.17, -0.5, 0.18, -0.36],
      glasses: [-0.2, -0.62, -0.07, -0.8, 0.2, -0.62, 0.07, -0.8],
      wow: [-0.2, -0.86, -0.3, -1.0, 0.2, -0.86, 0.3, -1.0],
      cheer: [-0.2, -0.86, -0.3, -1.0, 0.2, -0.86, 0.3, -1.0],
      cover: [-0.2, -0.64, -0.1, -0.79, 0.2, -0.64, 0.1, -0.79],
      shrug: [-0.23, -0.5, -0.31, -0.62, 0.23, -0.5, 0.31, -0.62],
      camera: [-0.17, -0.64, -0.06, -0.76, 0.17, -0.64, 0.06, -0.76],
      wave: [-0.17, -0.5, -0.18, -0.36, 0.22, -0.8, 0.28, -0.96],
      point: [-0.17, -0.5, -0.18, -0.36, 0.16, -0.82, 0.08, -1.0],
      sit: [-0.19, -0.46, -0.12, -0.38, 0.19, -0.46, 0.12, -0.38],
    },
  };
  const POSE_KEYS = ['glasses', 'wow', 'cheer', 'cover', 'shrug', 'camera', 'wave', 'point', 'sit'];
  const poseW = {};
  const armJ = new Float32Array(8);
  function personPose(p, s) {
    const isA = p.kind === 'adult';
    const seen = s.T * (1 - s.cover);
    const sleepy = react.sleep;
    poseW.glasses = s.pose * (1 - s.T) * (1 - react.sit);
    poseW.wow = seen * (1 - sleepy) * (1 - react.cheer);
    poseW.cheer = react.cheer;
    poseW.cover = isA ? react.cover * 0.3 : react.cover;
    poseW.shrug = s.T * s.cover * 0.9 + react.shrug;
    poseW.camera = isA ? react.camera : 0;
    poseW.wave = react.wave;
    poseW.point = isA ? react.point * 0.4 : react.point;
    poseW.sit = react.sit * 1.4;
    if (!isA && react.childHop > 0) poseW.cheer += react.childHop;
    let sum = 0;
    for (const k of POSE_KEYS) sum += poseW[k];
    const idle = Math.max(0, 1 - sum);
    const tot = sum + idle;
    const P = POSE[p.kind];
    for (let j = 0; j < 8; j++) armJ[j] = P.idle[j] * idle;
    for (const k of POSE_KEYS) {
      const w = poseW[k];
      if (w < 0.001) continue;
      const a = P[k];
      for (let j = 0; j < 8; j++) armJ[j] += a[j] * w;
    }
    for (let j = 0; j < 8; j++) armJ[j] /= tot;
    if (poseW.wave > 0.05) { // waving hand
      armJ[6] += Math.sin(clock * 9) * 0.05 * Math.min(1, poseW.wave / tot * 2);
    }
    return armJ;
  }

  function drawBlanket(s) {
    if (react.sit < 0.01) return;
    const p0 = people[0];
    const cx = p0.x - m * 0.045, cy = p0.y + m * 0.004;
    const w = m * 0.3, h = m * 0.06;
    ctx.save();
    ctx.globalAlpha = Math.min(1, react.sit * 1.5);
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.42, cy - h * 0.5); ctx.lineTo(cx + w * 0.42, cy - h * 0.5);
    ctx.lineTo(cx + w * 0.5, cy + h * 0.5); ctx.lineTo(cx - w * 0.5, cy + h * 0.5); ctx.closePath();
    const nk = s.night;
    ctx.fillStyle = rgba(mixC([246, 240, 232], [30, 32, 44], nk));
    ctx.fill();
    ctx.clip();
    ctx.fillStyle = rgba(mixC([214, 70, 72], [34, 20, 28], nk));
    const n = 8;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < 3; j++) {
        if ((i + j) & 1) continue;
        const v0 = j / 3, v1 = (j + 1) / 3;
        const xs = (v) => w * (0.42 + 0.08 * v);
        const y0 = cy - h * 0.5 + h * v0, y1 = cy - h * 0.5 + h * v1;
        ctx.beginPath();
        ctx.moveTo(cx - xs(v0) + (2 * xs(v0)) * i / n, y0);
        ctx.lineTo(cx - xs(v0) + (2 * xs(v0)) * (i + 1) / n, y0);
        ctx.lineTo(cx - xs(v1) + (2 * xs(v1)) * (i + 1) / n, y1);
        ctx.lineTo(cx - xs(v1) + (2 * xs(v1)) * i / n, y1);
        ctx.closePath(); ctx.fill();
      }
    }
    ctx.restore();
    // a small basket on the blanket
    ctx.globalAlpha = Math.min(1, react.sit * 1.5) * (1 - react.sleep);
    ctx.fillStyle = rgba(mixC([176, 122, 64], [24, 20, 18], nk));
    const bx = cx + w * 0.3, by = cy - h * 0.05;
    ctx.beginPath(); ctx.ellipse(bx, by, m * 0.018, m * 0.011, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = m * 0.003;
    ctx.beginPath(); ctx.arc(bx, by - m * 0.004, m * 0.013, Math.PI, TAU); ctx.stroke();
    ctx.globalAlpha = 1;
  }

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
    let idx = 0;
    for (const p of people) {
      idx++;
      const isA = p.kind === 'adult';
      const J = personPose(p, s);
      let hop = 0;
      if (!isA && s.wow > 0.5 && react.sleep < 0.3) {
        const since = st.t - tC2;
        if (since > 0.6 && since < 4.4) hop = Math.abs(Math.sin((since - 0.6) * Math.PI * 1.05)) * 0.07;
        if (st.t > tC3 - 2.6 && st.t < tC3) hop = Math.abs(Math.sin((st.t - tC3) * Math.PI * 1.2)) * 0.05;
        hop *= 1 - s.cover;
      }
      if (react.cheerHop > 0.01) hop = Math.max(hop, Math.abs(Math.sin(clock * 5.5 + idx * 1.3)) * 0.07 * react.cheerHop);
      if (!isA && react.childHop > 0.01) hop = Math.max(hop, Math.sin(Math.PI * clamp(react.childHopK, 0, 1)) * 0.12);
      const sit = react.sit;
      const drop = sit * (isA ? 0.32 : 0.25);
      const h = p.h;
      const X = (u) => p.x + u * h;
      const Y = (v) => p.y + (v - hop + drop) * h;
      const col = (c, dk) => rgba(mixC(mixC(c, [0, 0, 0], dk), dark, nightK));
      const legTop = isA ? -0.46 : -0.4;
      const shY = isA ? -0.76 : -0.66;
      const hipW = isA ? 0.12 : 0.115;
      const shW = isA ? 0.15 : 0.13;
      let headY = isA ? -0.885 : -0.8;
      const headR = isA ? 0.085 : 0.12;
      let headX = 0;
      headX += react.sleep * 0.05 + Math.sin(clock * 7 + idx * 2) * 0.025 * react.wobble;
      headY += react.sleep * 0.025;
      ctx.lineCap = 'round';
      // legs (standing) or a lap (sitting)
      if (sit < 0.6) {
        ctx.globalAlpha = 1 - sit / 0.6;
        ctx.strokeStyle = col(p.pants, 0.25);
        ctx.lineWidth = h * (isA ? 0.085 : 0.09);
        ctx.beginPath();
        ctx.moveTo(X(-0.055), Y(legTop + 0.02)); ctx.lineTo(X(-0.06), p.y - 0.03 * h - hop * h);
        ctx.moveTo(X(0.055), Y(legTop + 0.02)); ctx.lineTo(X(0.06), p.y - 0.03 * h - hop * h);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      if (sit > 0.2) {
        ctx.globalAlpha = Math.min(1, (sit - 0.2) / 0.5);
        ctx.fillStyle = col(p.pants, 0.25);
        ctx.beginPath(); ctx.ellipse(X(0), p.y - h * 0.05, h * 0.19, h * 0.065, 0, 0, TAU); ctx.fill();
        ctx.globalAlpha = 1;
      }
      // arms (behind the torso a little)
      ctx.strokeStyle = col(p.shirt, 0.35);
      ctx.lineWidth = h * (isA ? 0.06 : 0.07);
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(X(-shW + 0.03), Y(shY + 0.02)); ctx.lineTo(X(J[0]), Y(J[1])); ctx.lineTo(X(J[2]), Y(J[3]));
      ctx.moveTo(X(shW - 0.03), Y(shY + 0.02)); ctx.lineTo(X(J[4]), Y(J[5])); ctx.lineTo(X(J[6]), Y(J[7]));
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
      ctx.beginPath(); ctx.arc(X(J[2]), Y(J[3]), h * 0.028, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(X(J[6]), Y(J[7]), h * 0.028, 0, TAU); ctx.fill();
      // neck + head (seen from behind: mostly hair)
      ctx.fillRect(X(-0.03), Y(shY - 0.06), h * 0.06, h * 0.05);
      ctx.fillStyle = col(p.hair, 0.1);
      ctx.beginPath(); ctx.ellipse(X(headX), Y(headY), h * headR, h * headR * 0.97, react.sleep * 0.3, 0, TAU); ctx.fill();
      if (!isA) { // child's little ponytail
        ctx.beginPath(); ctx.ellipse(X(headX + 0.1), Y(headY - 0.02), h * 0.045, h * 0.03, -0.6, 0, TAU); ctx.fill();
      }
      // camera held up in front of the face
      if (isA && poseW.camera > 0.3) {
        ctx.globalAlpha = Math.min(1, (poseW.camera - 0.3) * 2);
        ctx.fillStyle = col([40, 40, 46], 0);
        ctx.fillRect(X(-0.075), Y(-0.9), h * 0.15, h * 0.075);
        ctx.fillStyle = col([120, 124, 136], 0);
        ctx.fillRect(X(-0.06), Y(-0.92), h * 0.04, h * 0.02);
        ctx.globalAlpha = 1;
      }
      // sleepy bubbles
      if (react.sleep > 0.3) {
        for (let k = 0; k < 3; k++) {
          const q = ((clock * 0.35 + k / 3 + idx * 0.17) % 1);
          ctx.fillStyle = 'rgba(200,214,255,' + (0.5 * (react.sleep - 0.3) * (1 - q)).toFixed(3) + ')';
          ctx.beginPath(); ctx.arc(X(headX + 0.1 + q * 0.12), Y(headY - 0.1 - q * 0.35), h * (0.015 + q * 0.03), 0, TAU); ctx.fill();
        }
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
        const z = obsZoom();
        ctx.fillStyle = '#050302';
        ctx.beginPath(); ctx.arc(sunX + s.mx * R * z, sunY + s.my * R * z, R * RM * 1.01 * z, 0, TAU); ctx.fill();
      }
      let img = spr.sunFilter;
      if (s.dist < 1 + RM + 0.02) { updateVis(spr.visFilter, spr.sunFilter, s); img = spr.visFilter; }
      const z = obsZoom();
      if (z < 1.001) blitCentered(img, sunX, sunY);
      else {
        // magnified look at the sun through the filter (sunspots become visible)
        const sz = img.width / S * z;
        ctx.drawImage(img, sunX - sz / 2, sunY - sz / 2, sz, sz);
        ctx.strokeStyle = 'rgba(255,190,110,' + (0.35 * (z - 1)).toFixed(3) + ')';
        ctx.lineWidth = m * 0.004;
        ctx.beginPath(); ctx.arc(sunX, sunY, Rs * z * 1.18, 0, TAU); ctx.stroke();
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
    let ac = null, master = null, windGain = null, padGain = null, sfx = null, rainGain = null, noiseBuf = null;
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
          // white noise for puffs, clicks and rain
          const nlen = Math.floor(ac.sampleRate * 1.5);
          noiseBuf = ac.createBuffer(1, nlen, ac.sampleRate);
          const nd = noiseBuf.getChannelData(0);
          for (let i = 0; i < nlen; i++) nd[i] = Math.random() * 2 - 1;
          const rs = ac.createBufferSource(); rs.buffer = noiseBuf; rs.loop = true;
          const rhp = ac.createBiquadFilter(); rhp.type = 'bandpass'; rhp.frequency.value = 2600; rhp.Q.value = 0.5;
          rainGain = ac.createGain(); rainGain.gain.value = 0;
          rs.connect(rhp); rhp.connect(rainGain); rainGain.connect(master);
          rs.start();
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
    function noise(t0, dur, vol, freq, q, type) {
      if (!noiseBuf) return;
      const src = ac.createBufferSource(); src.buffer = noiseBuf;
      const f = ac.createBiquadFilter(); f.type = type || 'bandpass'; f.frequency.value = freq; f.Q.value = q || 1;
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + Math.min(0.02, dur * 0.3));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(f); f.connect(g); g.connect(sfx);
      src.start(t0, Math.random() * 1.0); src.stop(t0 + dur + 0.05);
    }
    function update(s, birdsActive, crickets, padLevel, rain) {
      if (!ac || ac.state !== 'running') return;
      const now = ac.currentTime;
      if (now - lastGainSet > 0.25) {
        lastGainSet = now;
        windGain.gain.setTargetAtTime(0.045 * (0.35 + 0.65 * s.L), now, 0.6);
        padGain.gain.setTargetAtTime(0.055 * padLevel, now, padLevel > 0.5 ? 0.9 : 0.7);
        if (rainGain) rainGain.gain.setTargetAtTime(0.05 * (rain || 0), now, 0.4);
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
    function chime(kind, star) {
      if (!ac || ac.state !== 'running') return;
      const now = ac.currentTime + 0.02;
      if (kind === 'c2') { bell(now, 880, 0.06); bell(now + 0.35, 1318.5, 0.04); bell(now + 0.7, 1760, 0.03); }
      else if (kind === 'c3') { bell(now, 1318.5, 0.035); }
      else if (kind === 'start') { bell(now, 1046.5, 0.025); }
      else if (kind === 'twinkle') { bell(now, [1046.5, 1174.7, 1318.5, 1568, 1760][(Math.random() * 5) | 0], 0.022); }
      else if (kind === 'glasses') { tone(now, 520, 340, 0.07, 0.03, 'triangle', 0); }
      else if (kind === 'glassesOff') { tone(now, 340, 520, 0.07, 0.03, 'triangle', 0); }
      else if (kind === 'soft') { tone(now, 700, 560, 0.08, 0.018, 'sine', 0); }
      else if (kind === 'knock') { tone(now, 260, 200, 0.1, 0.06, 'triangle', 0); tone(now, 520, 400, 0.05, 0.02, 'sine', 0); }
      else if (kind === 'hold') { tone(now, 330, 240, 0.18, 0.045, 'triangle', 0); }
      else if (kind === 'park') { tone(now, 392, 392, 0.12, 0.03, 'sine', 0); tone(now + 0.12, 294, 294, 0.2, 0.03, 'sine', 0); }
      else if (kind === 'go') { tone(now, 294, 440, 0.16, 0.04, 'triangle', 0); }
      else if (kind === 'grab') { tone(now, 300, 360, 0.06, 0.025, 'triangle', 0); }
      else if (kind === 'zoom') { tone(now, 260, 900, 0.3, 0.035, 'triangle', 0); noise(now, 0.3, 0.03, 900, 0.8); }
      else if (kind === 'zoomBack') { tone(now, 900, 260, 0.3, 0.035, 'triangle', 0); noise(now, 0.3, 0.03, 700, 0.8); }
      else if (kind === 'poof') { noise(now, 0.28, 0.09, 520, 0.9); }
      else if (kind === 'push') { noise(now, 0.45, 0.07, 380, 0.7, 'lowpass'); tone(now, 300, 520, 0.25, 0.02, 'sine', 0); }
      else if (kind === 'break') { for (let i = 0; i < 4; i++) noise(now + i * 0.07, 0.22, 0.07, 400 + i * 160, 1.2); }
      else if (kind === 'pop') { tone(now, 700 + Math.random() * 300, 1500, 0.08, 0.04, 'sine', 0); }
      else if (kind === 'rain') { for (let i = 0; i < 5; i++) tone(now + i * 0.09, 1200 + Math.random() * 700, 900, 0.05, 0.015, 'sine', Math.random() - 0.5); }
      else if (kind === 'rainbow') { [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568].forEach((f, i) => bell(now + i * 0.11, f, 0.022)); }
      else if (kind === 'glare') { tone(now, 880, 600, 0.6, 0.035, 'sine', 0); tone(now + 0.05, 1320, 900, 0.55, 0.018, 'sine', 0); }
      else if (kind === 'blink') { tone(now, 600, 900, 0.07, 0.03, 'sine', 0); }
      else if (kind === 'shutter') { noise(now, 0.035, 0.12, 2600, 2); noise(now + 0.09, 0.05, 0.1, 1800, 2); }
      else if (kind === 'click') { noise(now, 0.025, 0.08, 3200, 3); tone(now + 0.01, 1200, 1000, 0.05, 0.02, 'sine', 0); }
      else if (kind === 'giggle') { [660, 880, 740, 990].forEach((f, i) => tone(now + i * 0.08, f, f * 1.1, 0.07, 0.025, 'triangle', 0.3)); }
      else if (kind === 'birds') { birdPhrase(now); birdPhrase(now + 0.25); noise(now, 0.25, 0.04, 1400, 0.6); }
      else if (kind === 'sleepyBird') { tone(now, 1800, 1500, 0.12, 0.02, 'sine', -0.6); tone(now + 0.3, 1600, 1300, 0.14, 0.015, 'sine', -0.6); }
      else if (kind === 'observe') { [784, 988, 1175].forEach((f, i) => bell(now + i * 0.1, f, 0.02)); }
      else if (kind === 'owl') { tone(now, 400, 370, 0.28, 0.035, 'sine', -0.4); tone(now + 0.45, 400, 360, 0.4, 0.035, 'sine', -0.4); }
      else if (kind === 'burner') { noise(now, 0.5, 0.08, 300, 0.6, 'lowpass'); tone(now, 120, 90, 0.4, 0.02, 'triangle', 0); }
      else if (kind === 'yawn') { tone(now, 440, 300, 0.7, 0.025, 'triangle', 0); }
      else if (kind === 'award') { bell(now, 1568, 0.025); bell(now + 0.12, 2093, 0.02); }
      else if (kind === 'star') { bell(now, [784, 880, 988, 1175, 1319, 1568, 1760, 1976, 2349][Math.min(8, star | 0)], 0.03); }
      else if (kind === 'constellation') { [784, 988, 1175, 1568, 1976].forEach((f, i) => bell(now + i * 0.09, f, 0.022)); }
      else if (kind === 'flicker') { for (let i = 0; i < 6; i++) tone(now + i * 0.12, i & 1 ? 660 : 880, i & 1 ? 660 : 880, 0.06, 0.02, 'square', 0); }
      else if (kind === 'chorus') { for (let i = 0; i < 5; i++) birdPhrase(now + i * 0.22); }
      else if (kind === 'fanfare') {
        const seq = star >= 3 ? [523.25, 659.25, 783.99, 1046.5, 1318.5] : star === 2 ? [523.25, 659.25, 783.99] : [523.25, 587.33];
        seq.forEach((f, i) => bell(now + i * 0.16, f, 0.035));
      }
    }
    function suspend() { if (ac && ac.state === 'running') ac.suspend(); }
    function resume() { if (ac && ac.state !== 'running') ac.resume(); }
    function state() { return ac ? ac.state : 'none'; }
    return { unlock, update, chime, suspend, resume, state };
  })();

  // ================================================================ PLAY
  // The eclipse is no longer a fixed movie. The moon can be grabbed (stopped, parked, dragged back
  // and forth, flicked, nudged by taps), clouds drift in and can hide the sun (push them away, break
  // them, make them rain), and the sun, stars, tree, houses and the family all react to touches.

  let started = false, tl = 0, idle = 0, clock = 0, prevTl = 0;
  let glassesAmt = 0, glassesSticky = false, hintGlasses = -99;
  const qT = parseFloat(params.get('t'));
  if (!isNaN(qT)) { started = true; tl = qT; prevTl = qT; }
  const FREEZE = params.has('freeze');
  const SPEED = parseFloat(params.get('speed')) || 1;
  const FORCE_GLASSES = params.has('glasses');
  const NOCLOUD = params.has('noclouds');

  // ------------------------------------------------------- album (saved)
  const SAVE_KEY = 'f77.eclipse.album.v1';
  const RESULT_IDS = ['great', 'normal', 'short', 'cloudy', 'missed', 'sleep', 'flicker',
    'moonHome', 'picnic', 'glare', 'observe', 'cloudAway', 'cloudBreak', 'rainbow', 'photo', 'constellation', 'lights', 'birds', 'balloon'];
  function freshAlbum() { return { found: {}, runs: 0, best: 0, moonTouched: false, cloudTouched: false, endings: {}, photos: [] }; }
  function loadAlbum() {
    let a = null;
    try { a = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch (e) { a = null; }
    const f = freshAlbum();
    if (!a || typeof a !== 'object') return f;
    for (const k in f) if (a[k] === undefined || a[k] === null || typeof a[k] !== typeof f[k]) a[k] = f[k];
    if (!Array.isArray(a.photos)) a.photos = [];
    a.runs = a.runs | 0; a.best = a.best | 0;
    return a;
  }
  function saveAlbum() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(album)); } catch (e) { /* private mode etc. */ } }
  let album = params.has('fresh') ? freshAlbum() : loadAlbum();

  // ------------------------------------------------------- one play-through
  let run = null;
  function newRun() {
    const seed = params.has('seed') ? (parseInt(params.get('seed'), 10) | 0) :
      (((Date.now() & 0xfffffff) ^ Math.imul(album.runs + 7, 2654435761)) >>> 0);
    const rnd = mulberry32(seed);
    run = {
      rnd, found: {}, newFound: [], photos: [],
      seenClear: 0, seenCloud: 0, seenGlasses: 0, curTot: 0,
      sleepy: 0, sleepOn: false, slept: false, wait: 0, picnicOn: false,
      cross: [], flickerT: -99, flicker: false, visitedPartial: false,
      usedGlasses: false, glareN: 0, ended: false, outcome: null, rating: 0, endT: 0, rainbowAt: -1,
      picks: [], nextShoot: 0, comet: 0, moonTaps: 0, cloudsCleared: 0,
      wind: rnd() < 0.5 ? 1 : -1, plan: [],
    };
    if (!NOCLOUD) {
      const first = album.runs === 0;
      // the cloud that wants to hide the totality (on the very first play it comes a few seconds
      // after totality starts, so the corona is seen first)
      if (first || rnd() < 0.8) run.plan.push({ at: tC2 + (first ? 10 : lerp(-4, 12, rnd())), dy: (rnd() - 0.5) * 0.5, seed: 0, threat: true });
      // an early cloud passing above the sun
      if (first || rnd() < 0.5) run.plan.push({ at: lerp(20, 30, rnd()), dy: -(2.3 + rnd() * 0.5), seed: 1 });
      const np = rnd() < 0.6 ? 1 : 2;
      for (let i = 0; i < np; i++) run.plan.push({ at: lerp(52, 95, rnd()), dy: (rnd() < 0.5 ? -1 : 1) * (2.2 + rnd() * 1.0), seed: 2 - i });
      for (const p of run.plan) p.spawned = false;
    }
    // sometimes a hot-air balloon drifts by (not on the very first play)
    run.balloon = null;
    if (album.runs > 0 && rnd() < 0.55) {
      const dir = rnd() < 0.5 ? 1 : -1;
      run.balloon = { at: lerp(8, 30, rnd()), dir, yk: 0.14 + rnd() * 0.12, x: 0, y: 0, vy: 0, burn: 0, on: false, hue: (rnd() * 3) | 0, ph: rnd() * TAU };
    }
  }

  // ------------------------------------------------------- a visiting hot-air balloon
  const BALLOON_COLS = [[[226, 74, 64], [255, 206, 84]], [[70, 140, 220], [250, 250, 250]], [[120, 190, 90], [250, 160, 60]]];
  function updateBalloon(dt) {
    const b = run && run.balloon;
    if (!b) return;
    if (!b.on) {
      if (!started || tl < b.at) return;
      b.on = true; b.x = b.dir > 0 ? -m * 0.08 : W + m * 0.08; b.y = H * b.yk;
    }
    b.x += b.dir * m * 0.022 * dt;
    b.vy = ease(b.vy, m * 0.004, dt, 2.5);
    b.y = clamp(b.y + b.vy * dt, m * 0.08, horizonY - m * 0.2);
    b.burn = Math.max(0, b.burn - dt * 0.7);
    if (b.x < -m * 0.15 || b.x > W + m * 0.15) run.balloon = null;
  }
  function hitBalloon(x, y) {
    const b = run && run.balloon;
    return !!(b && b.on && Math.hypot(x - b.x, y - (b.y - m * 0.012)) < m * 0.06);
  }
  function tapBalloon() {
    const b = run.balloon;
    b.burn = 1; b.vy = -m * 0.05;
    Sound.chime('burner');
    sparkle(b.x, b.y + m * 0.035, 5, [255, 190, 90], 0.4);
    if (st.T > 0.5 || st.night > 0.6) award('balloon', b.x, b.y - m * 0.06);
  }
  function drawBalloon(s) {
    const b = run && run.balloon;
    if (!b || !b.on) return;
    const r = m * 0.042, x = b.x, y = b.y + Math.sin(clock * 0.7 + b.ph) * m * 0.004;
    const [c1, c2] = BALLOON_COLS[b.hue];
    const nk = s.night;
    const glow = b.burn * (0.4 + 0.6 * nk);
    const col = (c) => rgba(mixC(mixC(c, [8, 10, 16], nk * 0.85), [255, 170, 70], glow * 0.55));
    // ropes + basket
    ctx.strokeStyle = col([90, 70, 50]); ctx.lineWidth = Math.max(1, m * 0.0015);
    ctx.beginPath();
    ctx.moveTo(x - r * 0.45, y + r * 0.8); ctx.lineTo(x - r * 0.22, y + r * 1.45);
    ctx.moveTo(x + r * 0.45, y + r * 0.8); ctx.lineTo(x + r * 0.22, y + r * 1.45);
    ctx.stroke();
    ctx.fillStyle = col([150, 104, 60]);
    ctx.fillRect(x - r * 0.24, y + r * 1.42, r * 0.48, r * 0.34);
    // envelope (stripes)
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x - r * 0.42, y + r * 0.85);
    ctx.bezierCurveTo(x - r * 1.25, y + r * 0.2, x - r * 1.05, y - r * 1.15, x, y - r * 1.15);
    ctx.bezierCurveTo(x + r * 1.05, y - r * 1.15, x + r * 1.25, y + r * 0.2, x + r * 0.42, y + r * 0.85);
    ctx.closePath();
    ctx.fillStyle = col(c1); ctx.fill();
    ctx.clip();
    ctx.fillStyle = col(c2);
    for (let i = -2; i <= 2; i += 2) ctx.fillRect(x + i * r * 0.36 - r * 0.15, y - r * 1.3, r * 0.3, r * 2.3);
    ctx.restore();
    // burner flame
    if (b.burn > 0.05) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = b.burn;
      const fr = r * (0.5 + 0.3 * Math.sin(clock * 30));
      ctx.drawImage(spr.glowOrange, x - fr, y + r * 1.2 - fr, fr * 2, fr * 2);
      if (glow > 0.05) {
        ctx.globalAlpha = glow * 0.6;
        ctx.drawImage(spr.glowOrange, x - r * 1.6, y - r * 1.4, r * 3.2, r * 3.2);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  // ------------------------------------------------------- particles & floating icons
  const parts = [];
  const floaters = [];
  function sparkle(x, y, n, col, spd) {
    for (let i = 0; i < n && parts.length < 240; i++) {
      const a = Math.random() * TAU, v = m * (0.05 + Math.random() * 0.22) * (spd || 1);
      parts.push({ kind: 0, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - m * 0.05, life: 0, max: 0.6 + Math.random() * 0.6, r: m * (0.003 + Math.random() * 0.004), col: col || [255, 255, 255], g: m * 0.15 });
    }
  }
  function leafFall() {
    for (let i = 0; i < 10 && parts.length < 240; i++) {
      parts.push({ kind: 1, x: tree.cx + (Math.random() - 0.5) * tree.cr * 1.6, y: tree.cy + (Math.random() - 0.5) * tree.cr * 0.6,
        vy: m * (0.05 + Math.random() * 0.04), life: 0, max: 6 + Math.random() * 2, r: m * 0.006, ph: Math.random() * TAU,
        col: [90 + Math.random() * 70, 150 + Math.random() * 40, 50 + Math.random() * 20], ground: tree.base + Math.random() * m * 0.06 });
    }
  }
  function updateParts(dt) {
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life += dt;
      if (p.life > p.max) { parts.splice(i, 1); continue; }
      if (p.kind === 1) {
        if (p.y < p.ground) { p.y += p.vy * dt; p.x += Math.sin(clock * 2.2 + p.ph) * m * 0.05 * dt; }
      } else {
        p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt;
        p.vx *= Math.exp(-dt * 2); p.vy *= Math.exp(-dt * 1.2);
      }
    }
  }
  function drawParts() {
    for (const p of parts) {
      const q = p.life / p.max;
      if (p.kind === 1) {
        ctx.globalAlpha = (1 - smooth(0.8, 1, q)) * (1 - glassesAmt);
        ctx.fillStyle = rgba(mixC(p.col, [6, 8, 12], st.night));
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(Math.sin(clock * 3 + p.ph) * 0.8);
        ctx.beginPath(); ctx.ellipse(0, 0, p.r * 1.6, p.r * 0.8, 0, 0, TAU); ctx.fill(); ctx.restore();
      } else {
        ctx.globalAlpha = (1 - q) * 0.9;
        ctx.fillStyle = rgba(p.col);
        const r = p.r * (1 - q * 0.5);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - r * 2.2); ctx.lineTo(p.x + r * 0.5, p.y - r * 0.5); ctx.lineTo(p.x + r * 2.2, p.y);
        ctx.lineTo(p.x + r * 0.5, p.y + r * 0.5); ctx.lineTo(p.x, p.y + r * 2.2); ctx.lineTo(p.x - r * 0.5, p.y + r * 0.5);
        ctx.lineTo(p.x - r * 2.2, p.y); ctx.lineTo(p.x - r * 0.5, p.y - r * 0.5); ctx.closePath(); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  // a new result: remembered for this play-through and in the album (saved)
  function award(id, x, y) {
    if (!run || run.found[id]) return false;
    run.found[id] = true;
    run.newFound.push(id);
    const isNew = !album.found[id];
    album.found[id] = true;
    saveAlbum();
    floaters.push({ id, x, y, t0: clock, isNew });
    sparkle(x, y, isNew ? 16 : 8, [255, 226, 120]);
    Sound.chime('award');
    return true;
  }

  // ------------------------------------------------------- reactions of the family
  const react = {
    cover: 0, coverT: -99, camera: 0, cameraT: -99, shrug: 0, wave: 0, waveT: -99, point: 0, pointT: -99,
    cheer: 0, cheerHop: 0, sit: 0, sleep: 0, wobble: 0, wobbleT: -99, childHop: 0, childHopK: 1, childHopT: -99,
  };
  const ease = (cur, target, dt, tau) => cur + (target - cur) * (1 - Math.exp(-dt / tau));
  function updateReact(dt) {
    const end = run && run.ended ? run.outcome : null;
    react.cover = ease(react.cover, clock < react.coverT ? 1 : 0, dt, 0.15);
    react.camera = ease(react.camera, clock < react.cameraT ? 1 : 0, dt, 0.12);
    react.point = ease(react.point, clock < react.pointT ? 1 : 0, dt, 0.2);
    react.wave = ease(react.wave, clock < react.waveT || end === 'normal' ? 1 : 0, dt, 0.25);
    react.shrug = ease(react.shrug, end === 'short' || end === 'cloudy' || end === 'missed' ? 0.9 : 0, dt, 0.4);
    react.cheer = ease(react.cheer, end === 'great' || end === 'sleep' ? 1 : 0, dt, 0.3);
    react.cheerHop = ease(react.cheerHop, end === 'great' ? 1 : 0, dt, 0.3);
    react.wobble = ease(react.wobble, clock < react.wobbleT || end === 'flicker' ? 1 : 0, dt, 0.3);
    react.sit = ease(react.sit, run && (run.picnicOn || run.sleepOn) ? 1 : 0, dt, 0.5);
    react.sleep = ease(react.sleep, run && run.sleepOn ? 1 : 0, dt, 1.0);
    const hk = (clock - react.childHopT) / 0.55;
    react.childHopK = hk;
    react.childHop = hk >= 0 && hk < 1 ? 1 : 0;
  }

  // ------------------------------------------------------- clouds (weather)
  const clouds2 = [];
  const weather = { rainbow: 0, rainbowT: 0, rainbowX: 0, rain: 0 };
  const windV = () => m * 0.03;
  const cloudCW = () => Rs * 4.3;
  function mkCloud(x, y, sc, seed, puff) {
    return { x, y, sc, cw: cloudCW(), seed, puff, vx: 0, vy: 0, a: 0, rain: 0, rainT: 0, taps: [], grab: null,
      dying: false, dead: false, cover: 0, peak: 0, peakT: -99, pushedAt: -99, pushQ: 0, life: 0, rainbowDone: false, threat: false };
  }
  function spawnCloud(p) {
    const c = mkCloud(sunX - run.wind * windV() * (p.at - tl), sunY + p.dy * Rs, 1, p.seed, false);
    c.threat = !!p.threat;
    clouds2.push(c);
    return c;
  }
  function cloudBody(c) {
    const k = c.cw * c.sc;
    return { cx: c.x, cy: c.y - k * 0.03, rx: k * 0.5, ry: k * 0.26 };
  }
  function hitCloud(c, x, y, pad) {
    const b = cloudBody(c);
    const dx = (x - b.cx) / (b.rx + pad), dy = (y - b.cy) / (b.ry + pad);
    return dx * dx + dy * dy < 1;
  }
  function startRainbow(x) {
    weather.rainbowX = clamp(x, W * 0.25, W * 0.75);
    weather.rainbowT = 9;
    Sound.chime('rainbow');
    award('rainbow', weather.rainbowX, horizonY - m * 0.3);
  }
  function updateWeather(dt) {
    if (started && run && !run.ended) {
      for (const p of run.plan) {
        if (p.spawned) continue;
        const lead = (W * 0.5 + cloudCW() * 0.56) / windV();
        if (tl >= p.at - lead) { p.spawned = true; spawnCloud(p); }
      }
    }
    const wv = windV(), wind = run ? run.wind : 1;
    let keep = 1, rainSum = 0;
    for (const c of clouds2) {
      c.life += dt;
      if (!(c.grab && c.grab.moved)) {
        const drift = wind * wv * (c.puff ? 0.5 : 1) * (c.rainT > 0 ? 0.3 : 1);
        c.x += (drift + c.vx) * dt;
        c.y += c.vy * dt;
        const fr = Math.exp(-dt / (c.puff ? 1.4 : 1.0));
        c.vx *= fr; c.vy *= fr;
      }
      const k = c.cw * c.sc;
      const lowY = horizonY - k * 0.3;
      if (c.y > lowY) { c.y = lowY; if (c.vy > 0) c.vy *= -0.3; }
      if (c.dying) { c.a -= dt / (c.puff ? 0.35 : 1.4); if (c.a <= 0) c.dead = true; }
      else c.a = Math.min(1, c.a + dt / 1.2);
      if (c.puff && c.life > 26) c.dying = true;
      if (c.rainT > 0) {
        c.rainT -= dt;
        c.rain = Math.min(1, c.rain + dt * 2);
        if (!c.rainbowDone && c.rainT < 3.8 && st.glare0 > 0.12 && st.T < 0.2) { c.rainbowDone = true; startRainbow(c.x); }
        if (c.rainT <= 0) c.dying = true;
        rainSum = Math.max(rainSum, c.rain * c.a);
      }
      const hw = k * 0.62;
      if (!c.grab && c.life > 1 && (c.x < -hw || c.x > W + hw || c.y < -k * 0.35)) c.dead = true;
      const b = cloudBody(c);
      const dx = (sunX - b.cx) / b.rx, dy = (sunY - b.cy) / b.ry;
      const dn = Math.sqrt(dx * dx + dy * dy);
      c.cover = smooth(1.15, 0.55, dn) * Math.max(0, c.a) * (c.puff ? 0.45 : 0.97);
      keep *= 1 - c.cover;
      if (c.cover > 0.3) { c.peak = c.cover; c.peakT = clock; }
      // a cloud that was hiding the sun has just been pushed off it by the player
      if (run && !c.puff && c.cover < 0.04 && c.peak > 0.3 && clock - c.peakT < 3 && clock - c.pushedAt < 4) {
        c.peak = 0;
        run.cloudsCleared++;
        award('cloudAway', b.cx, b.cy);
        sparkle(sunX, sunY, c.pushQ >= 2 ? 20 : 8, [255, 250, 210], c.pushQ >= 2 ? 1.4 : 0.8);
        if (c.pushQ >= 2) { react.childHopT = clock; Sound.chime('giggle'); }   // a nice, smooth push: the child jumps for joy
      }
    }
    for (let i = clouds2.length - 1; i >= 0; i--) if (clouds2[i].dead) clouds2.splice(i, 1);
    st.cover = 1 - keep;
    weather.rain = rainSum;
    if (weather.rainbowT > 0) { weather.rainbowT -= dt; weather.rainbow = Math.min(1, weather.rainbow + dt / 1.5); }
    else weather.rainbow = Math.max(0, weather.rainbow - dt / 2);
  }
  function tapCloud(c, x, y) {
    const b = cloudBody(c);
    const dx = b.cx - x, dy = b.cy - y, d = Math.hypot(dx, dy) || 1;
    c.vx += dx / d * m * 0.22; c.vy += dy / d * m * 0.1;
    c.pushedAt = clock; c.pushQ = 1;
    c.taps.push(clock);
    while (c.taps.length && clock - c.taps[0] > 1.8) c.taps.shift();
    sparkle(x, y, 5, [255, 255, 255], 0.6);
    if (c.taps.length >= 4 && c.rainT <= 0 && !c.dying && !c.puff) {
      // tapped quickly many times: it turns into a little rain cloud
      c.rainT = 6; c.taps.length = 0; c.vx *= 0.2; c.vy *= 0.2;
      Sound.chime('rain');
    } else Sound.chime('poof');
  }
  function breakCloud(c, vx, vy) {
    c.dead = true;
    const b = cloudBody(c);
    const base = Math.atan2(vy, vx);
    for (let i = 0; i < 5; i++) {
      const a = base + (i - 2) * 0.7 + (Math.random() - 0.5) * 0.3;
      const p = mkCloud(b.cx + Math.cos(a) * b.rx * 0.3, b.cy + Math.sin(a) * b.ry * 0.3, 0.36 + Math.random() * 0.08, c.seed, true);
      const v = m * (0.3 + Math.random() * 0.45);
      p.vx = Math.cos(a) * v; p.vy = Math.sin(a) * v * 0.6; p.a = 1;
      clouds2.push(p);
    }
    sparkle(b.cx, b.cy, 14, [235, 240, 255], 1.3);
    Sound.chime('break');
    award('cloudBreak', b.cx, b.cy);
  }
  function popPuff(c) {
    const b = cloudBody(c);
    c.dying = true; c.a = Math.min(c.a, 0.7);
    sparkle(b.cx, b.cy, 9, [240, 244, 255], 0.7);
    Sound.chime('pop');
  }
  function releaseCloud(g, vx, vy) {
    const c = g.obj;
    if (!c) return;
    c.grab = null;
    if (c.dead) return;
    album.cloudTouched = true;
    if (!g.moved) { tapCloud(c, g.x0, g.y0); return; }
    const sp = Math.hypot(vx, vy);
    c.pushedAt = clock;
    if (sp > m * 2.0 && !c.puff) { breakCloud(c, vx, vy); return; }   // too strong: it falls apart
    c.vx = vx * 0.9; c.vy = vy * 0.9;
    c.pushQ = sp < m * 0.15 ? 0 : sp < m * 1.2 ? 2 : 1;               // placed / nice push / rough push
    if (sp > m * 0.15) Sound.chime('push');
  }
  function drawClouds2(s) {
    if (!clouds2.length) return;
    const kDay = Math.pow(clamp((s.Lp - LP_MIN) / (1 - LP_MIN), 0, 1), 0.8);
    const T = s.T;
    for (const c of clouds2) {
      const set = spr.bigClouds[c.seed % spr.bigClouds.length];
      const img = set.day;
      let sc = c.sc;
      if (c.dying && c.puff) sc *= 1 + (1 - c.a) * 0.6;
      if (c.dying && !c.puff && c.rain > 0) sc *= 0.75 + 0.25 * c.a;
      const wd = img.width / img.k * sc, ht = img.height / img.k * sc;
      const x = c.x - img.cx * sc, y = c.y - img.cy * sc;
      const A = clamp(c.a, 0, 1);
      if (T < 0.999) {
        const dayA = kDay * (1 - c.rain * 0.85);
        if (dayA < 0.999) { ctx.globalAlpha = A * (1 - T); ctx.drawImage(set.dusk, x, y, wd, ht); }
        if (dayA > 0.001) { ctx.globalAlpha = A * (1 - T) * dayA; ctx.drawImage(set.day, x, y, wd, ht); }
      }
      if (T > 0.001) { ctx.globalAlpha = A * T; ctx.drawImage(set.night, x, y, wd, ht); }
      // first time: a soft ring tells that a cloud hiding the sun can be touched
      if (!album.cloudTouched && c.cover > 0.3 && !c.puff) {
        const b = cloudBody(c), k = (clock % 1.8) / 1.8;
        ctx.globalAlpha = 0.5 * (1 - k);
        ctx.strokeStyle = '#fff'; ctx.lineWidth = m * 0.004;
        ctx.beginPath(); ctx.ellipse(b.cx, b.cy, b.rx * (0.9 + 0.25 * k), b.ry * (0.9 + 0.25 * k), 0, 0, TAU); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    // the sun glowing behind the cloud
    if (s.cover > 0.03 && s.glare0 > 0.03) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.38 * s.cover * s.glare0;
      const r = Rs * 2.4;
      ctx.drawImage(spr.glareCore, sunX - r, sunY - r, r * 2, r * 2);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    // rain
    for (const c of clouds2) {
      if (c.rain < 0.02 || c.rainT <= 0) continue;
      const b = cloudBody(c);
      const top = b.cy + b.ry * 0.6, fallH = horizonY + m * 0.06 - top;
      ctx.strokeStyle = 'rgba(205,218,240,' + (0.45 * c.rain * c.a).toFixed(3) + ')';
      ctx.lineWidth = Math.max(1, m * 0.0018);
      ctx.beginPath();
      for (let i = 0; i < 40; i++) {
        const x = b.cx + (((i * 0.618034) % 1) - 0.5) * b.rx * 1.5;
        const y = top + ((clock * 1.6 + i * 0.37) % 1) * fallH;
        ctx.moveTo(x, y); ctx.lineTo(x - m * 0.004, y + m * 0.03);
      }
      ctx.stroke();
    }
  }
  function drawRainbow() {
    const a = weather.rainbow;
    if (a < 0.01) return;
    const cx = weather.rainbowX, cy = horizonY + m * 0.08, R0 = m * 0.36;
    const cols = [[255, 90, 90], [255, 166, 70], [255, 232, 90], [120, 220, 120], [96, 164, 255], [156, 116, 240]];
    ctx.lineWidth = m * 0.012;
    for (let i = 0; i < cols.length; i++) {
      ctx.strokeStyle = rgba(cols[i], 0.32 * a);
      ctx.beginPath(); ctx.arc(cx, cy, R0 - i * m * 0.0112, Math.PI, TAU); ctx.stroke();
    }
  }
  function drawCloudShade(s) {
    const a = 0.2 * s.cover * (1 - s.T);
    if (a < 0.005) return;
    ctx.fillStyle = 'rgba(20,30,52,' + a.toFixed(3) + ')';
    ctx.fillRect(0, horizonY - m * 0.03, W, H - horizonY + m * 0.03);
  }

  // ------------------------------------------------------- the moon you can hold
  const moon = { mode: 'auto', v: SPEED, grab: null, parkT: 0 };
  function moonXY() { return [sunX + st.mx * Rs, sunY + st.my * Rs]; }
  function dtlPerRadius(t) {
    const dd = Math.abs(moonD(t + 0.05) - moonD(t - 0.05)) / 0.1;
    return clamp(1 / Math.max(dd, 1e-4), 2.5, 14);
  }
  function hitMoon(x, y) {
    if (!run || run.ended || st.dist > 3.6) return false;
    const [mx, my] = moonXY();
    return Math.hypot(x - mx, y - my) < Rs * RM * (st.dist < 1 + RM ? 1.0 : 1.35);
  }
  function updateMoon(dt) {
    if (!started || FREEZE) return;
    const g = moon.grab;
    if (g && (moon.mode === 'auto' || moon.mode === 'park') && !g.moved && clock - g.t0 > 0.22) {
      moon.mode = 'hold'; Sound.chime('hold');
    }
    if (moon.mode === 'drag') {
      moon.v *= Math.exp(-dt / 0.1);     // finger resting = moon resting
    } else if (moon.mode === 'hold' || moon.mode === 'park') {
      moon.v = ease(moon.v, 0, dt, 0.12);
      tl += moon.v * dt;
      if (moon.mode === 'park') {
        moon.parkT += dt;
        if (moon.parkT > 30) { moon.mode = 'auto'; Sound.chime('go'); }
      }
    } else {
      moon.v = ease(moon.v, SPEED, dt, 2.0);
      tl += moon.v * dt;
    }
    if (tl < 0) { tl = 0; if (moon.v < 0) moon.v = 0; }
  }
  function park() { moon.mode = 'park'; moon.parkT = 0; Sound.chime('park'); }
  function tapMoon() {
    const [mx, my] = moonXY();
    if (moon.mode === 'park') { moon.mode = 'auto'; moon.v = SPEED * 1.3; Sound.chime('go'); return; }
    moon.mode = 'auto';
    moon.v = Math.min(7, Math.max(moon.v, SPEED) + 1.2);   // every tap pushes it a little faster
    run.moonTaps++;
    sparkle(mx, my, 4, [200, 210, 240], 0.5);
    Sound.chime('knock');
  }
  function releaseMoon(g, stale) {
    moon.grab = null;
    if (!run || run.ended) { moon.mode = 'auto'; return; }
    const dur = clock - g.t0;
    if (moon.mode === 'drag') {
      const v = moon.v * stale;
      if (clock - g.lastMove > 1.2) park();
      else if (Math.abs(v) > 2.5) {               // flicked: it rushes on (or back)
        moon.v = clamp(v, -6, 8); moon.mode = 'auto';
        Sound.chime(v > 0 ? 'zoom' : 'zoomBack');
      } else { moon.mode = 'auto'; moon.v = Math.max(0, v); }
    } else if (moon.mode === 'hold') {
      if (dur > 1.2) park(); else moon.mode = 'auto';
    } else tapMoon();
  }
  function dragMoon(ddx, ddy, dtm) {
    if (moon.mode !== 'drag') { moon.mode = 'drag'; Sound.chime('grab'); }
    const u = (ddx * -CPA + ddy * -SPA) / Rs;     // along the moon's path, in sun radii
    const dtl = u * dtlPerRadius(tl);
    tl = Math.max(0, tl + dtl);
    moon.v += (dtl / dtm - moon.v) * (1 - Math.exp(-dtm / 0.06));
  }
  function drawMoonFx(s) {
    if (!run || run.ended || s.dist > 3.6 || !started) return;
    const [mx, my] = moonXY();
    const R = Rs * RM;
    if (moon.mode !== 'auto') {
      const pulse = 0.5 + 0.5 * Math.sin(clock * 4);
      ctx.strokeStyle = 'rgba(255,255,255,' + (0.2 + 0.22 * pulse).toFixed(3) + ')';
      ctx.lineWidth = m * 0.004;
      ctx.beginPath(); ctx.arc(mx, my, R * (1.08 + 0.03 * pulse), 0, TAU); ctx.stroke();
    }
    const v = moon.v;
    if (Math.abs(v) > 1.8 && moon.mode === 'auto') {
      const dir = v > 0 ? 1 : -1;
      const a = clamp((Math.abs(v) - 1.8) / 3, 0, 1) * 0.55;
      const bx = CPA * dir, by = SPA * dir;       // behind the moon
      ctx.strokeStyle = 'rgba(225,232,255,' + a.toFixed(3) + ')';
      ctx.lineWidth = m * 0.004;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = -1; i <= 1; i++) {
        const ox = -by * i * R * 0.6, oy = bx * i * R * 0.6;
        const l0 = 1.15, l1 = 1.55 + (i === 0 ? 0.3 : 0);
        ctx.moveTo(mx + bx * R * l0 + ox, my + by * R * l0 + oy);
        ctx.lineTo(mx + bx * R * l1 + ox, my + by * R * l1 + oy);
      }
      ctx.stroke();
    }
    // hint for the first plays: soft rings coming out of the moon
    if (!album.moonTouched && tl > 5 && glassesAmt < 0.3) {
      const k = (clock % 2.6) / 1.3;
      if (k < 1) {
        ctx.strokeStyle = 'rgba(255,255,255,' + (0.5 * (1 - k)).toFixed(3) + ')';
        ctx.lineWidth = m * 0.005;
        ctx.beginPath(); ctx.arc(mx, my, R * (1.05 + 0.5 * k), 0, TAU); ctx.stroke();
      }
    }
  }

  // ------------------------------------------------------- the sun: dazzle, look through glasses
  const afters = [];
  let lastGlareT = -99, glareT0 = -99, obsT0 = -99, promPulse = 0;
  function hitSun(x, y) {
    return Math.hypot(x - sunX, y - sunY) < Rs * (st.T > 0.5 ? 2.2 : 1.2);
  }
  function touchSun(x, y) {
    if (st.T > 0.5 || st.glare0 < 0.1) {          // totality: the corona is safe to look at
      promPulse = 1;
      sparkle(x, y, 10, [255, 200, 230], 0.8);
      Sound.chime('twinkle');
      return;
    }
    if (clock - lastGlareT < 2.2) { Sound.chime('soft'); return; }
    // looked straight into the bright sun without glasses: dazzled (soft colour spots float around)
    lastGlareT = clock; glareT0 = clock;
    run.glareN++;
    react.coverT = clock + 2.6;
    hintGlasses = clock + 7;
    const n = 3 + (Math.random() < 0.5 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + Math.random();
      afters.push({ x: sunX + Math.cos(a) * Rs * 0.5, y: sunY + Math.sin(a) * Rs * 0.5,
        vx: Math.cos(a) * m * 0.05, vy: Math.sin(a) * m * 0.035 + m * 0.012,
        r: Rs * (0.7 + Math.random() * 0.5), t0: clock, life: 14, spr: i % 3, ph: Math.random() * TAU });
    }
    Sound.chime('glare');
    award('glare', x, y);
  }
  function updateAfters(dt) {
    for (let i = afters.length - 1; i >= 0; i--) {
      const a = afters[i];
      a.x += (a.vx + Math.sin(clock * 0.8 + a.ph) * m * 0.01) * dt; a.y += a.vy * dt;
      a.vx *= Math.exp(-dt / 3); a.vy *= Math.exp(-dt / 3);
      if (clock - a.t0 > a.life) afters.splice(i, 1);
    }
  }
  function popAfter(x, y) {
    for (let i = afters.length - 1; i >= 0; i--) {
      const a = afters[i];
      if (Math.hypot(x - a.x, y - a.y) < Math.max(a.r * 0.9, m * 0.04)) {
        afters.splice(i, 1);
        sparkle(a.x, a.y, 10, [[210, 170, 255], [150, 250, 200], [255, 170, 230]][a.spr], 0.8);
        Sound.chime(afters.length ? 'pop' : 'blink');
        return true;
      }
    }
    return false;
  }
  function drawGlareFx() {
    const k = clock - glareT0;
    if (k >= 0 && k < 2.5) {
      ctx.fillStyle = 'rgba(255,253,244,' + (0.72 * Math.exp(-k / 0.5)).toFixed(3) + ')';
      ctx.fillRect(0, 0, W, H);
    }
    for (const a of afters) {
      const age = clock - a.t0;
      const al = Math.min(1, age / 0.6) * (1 - smooth(a.life - 2, a.life, age)) * 0.5;
      const r = a.r * (1 + 0.06 * Math.sin(clock * 2 + a.ph));
      ctx.globalAlpha = al;
      ctx.drawImage(spr.after[a.spr], a.x - r, a.y - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
  }
  function obsZoom() {
    const k = clock - obsT0;
    if (k < 0 || k > 3.6) return 1;
    return 1 + 0.7 * smooth(0, 0.5, k) * (1 - smooth(2.8, 3.6, k));
  }
  function observeSun() {
    obsT0 = clock;
    Sound.chime('observe');
    if (st.f > 0.0005 && st.T < 0.5) award('observe', sunX, sunY - Rs * 1.9);
  }
  function drawPromPulse(s) {
    if (promPulse < 0.01 || s.T < 0.3) return;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.25 * promPulse * s.T;
    blitCentered(spr.corona, sunX, sunY);
    ctx.globalAlpha = 0.7 * promPulse * s.T;
    blitCentered(spr.prom, sunX, sunY);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // ------------------------------------------------------- stars: make your own constellation
  function starXY(i) { return i >= 1000 ? planets[i - 1000] : stars[i]; }
  function pickStar(x, y) {
    let best = -1, bd = m * 0.07;
    for (let i = 0; i < stars.length; i++) {
      const d = Math.hypot(stars[i].x - x, stars[i].y - y);
      if (d < bd) { bd = d; best = i; }
    }
    for (let i = 0; i < planets.length; i++) {
      const d = Math.hypot(planets[i].x - x, planets[i].y - y);
      if (d < bd) { bd = d; best = 1000 + i; }
    }
    if (best < 0) return false;
    const picks = run.picks;
    const p = starXY(best);
    if (picks.length && picks[picks.length - 1] === best) { sparkle(p.x, p.y, 4, [230, 236, 255], 0.4); Sound.chime('twinkle'); return true; }
    if (picks.length >= 9) picks.shift();
    picks.push(best);
    sparkle(p.x, p.y, 6, [230, 236, 255], 0.5);
    Sound.chime('star', picks.length - 1);
    if (picks.length === 4 && !run.found.constellation) { Sound.chime('constellation'); award('constellation', p.x, p.y); }
    return true;
  }
  function drawPicks(s) {
    const picks = run ? run.picks : null;
    if (!picks || !picks.length || s.stars < 0.02) return;
    const done = picks.length >= 4;
    ctx.strokeStyle = done ? rgba([255, 226, 140], 0.65 * s.stars) : rgba([220, 230, 255], 0.5 * s.stars);
    ctx.lineWidth = m * 0.0028;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < picks.length; i++) { const p = starXY(picks[i]); if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); }
    ctx.stroke();
    ctx.globalCompositeOperation = 'lighter';
    for (const i of picks) {
      const p = starXY(i), r = m * 0.018 * (1 + 0.15 * Math.sin(clock * 3 + i));
      ctx.globalAlpha = 0.75 * s.stars;
      ctx.drawImage(spr.glareCore, p.x - r, p.y - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // ------------------------------------------------------- a long totality: deeper night
  const shoots = [];
  function updateNight(dt) {
    if (!run) return;
    const clear = st.T > 0.85 && st.cover < 0.5 && glassesAmt < 0.5;
    if (st.T > 0.85) run.curTot += dt; else if (st.T < 0.5) run.curTot = 0;
    if (clear && run.curTot > 13 && clock > run.nextShoot) {
      run.nextShoot = clock + 2 + Math.random() * 2;
      const dir = Math.random() < 0.5 ? -1 : 1;
      shoots.push({ x: W * (0.15 + Math.random() * 0.7), y: H * (0.05 + Math.random() * 0.22), vx: dir * m * 0.9, vy: m * 0.42, t0: clock });
      Sound.chime('twinkle');
    }
    if (clear && run.curTot > 19) run.comet = Math.min(1, run.comet + dt / 3);
    for (let i = shoots.length - 1; i >= 0; i--) if (clock - shoots[i].t0 > 0.9) shoots.splice(i, 1);
  }
  function drawNightExtras(s) {
    if (s.stars < 0.02 || !run) return;
    const deep = Math.max(react.sleep, smooth(14, 22, run.curTot));
    ctx.globalCompositeOperation = 'lighter';
    if (deep > 0.01) {
      ctx.globalAlpha = 0.75 * deep * s.stars;
      ctx.drawImage(spr.milky, 0, 0, W, horizonY);
    }
    if (run.comet > 0.01) {
      const img = spr.comet, w = img.width / img.k, h = img.height / img.k;
      ctx.globalAlpha = run.comet * s.stars;
      ctx.save(); ctx.translate(W * 0.2, H * 0.15); ctx.rotate(0.6);
      ctx.drawImage(img, -w * 0.96, -h * 0.5, w, h);
      ctx.restore();
    }
    for (const sh of shoots) {
      const k = (clock - sh.t0) / 0.9;
      const x = sh.x + sh.vx * k * 0.9, y = sh.y + sh.vy * k * 0.9, L = 0.18;
      const gr = ctx.createLinearGradient(x, y, x - sh.vx * L, y - sh.vy * L);
      gr.addColorStop(0, 'rgba(255,255,255,' + (0.9 * (1 - k) * s.stars).toFixed(3) + ')');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.globalAlpha = 1;
      ctx.strokeStyle = gr; ctx.lineWidth = m * 0.003;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - sh.vx * L, y - sh.vy * L); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // ------------------------------------------------------- the tree and its birds
  const xbirds = [];
  const treeTaps = [];
  function hitTree(x, y) {
    return Math.hypot((x - tree.cx) / 1.15, y - tree.cy) < tree.cr * 1.0 ||
      (Math.abs(x - tree.x) < m * 0.035 && y > tree.cy && y < tree.base);
  }
  function launchBirds(n, mode, x0, y0) {
    for (let i = 0; i < n && xbirds.length < 12; i++) {
      xbirds.push({ x0: x0 + (Math.random() - 0.5) * tree.cr, y0: y0 + (Math.random() - 0.4) * tree.cr * 0.5, t0: clock + i * 0.12,
        mode, dir: Math.random() < 0.3 ? -1 : 1, sz: 0.8 + Math.random() * 0.4, ph: Math.random() * TAU, sp: 0.8 + Math.random() * 0.5 });
    }
  }
  function tapTree() {
    treeTaps.push(clock);
    while (treeTaps.length && clock - treeTaps[0] > 2) treeTaps.shift();
    // the same tap does different things depending on the light
    const mode = st.T > 0.5 ? 2 : st.L < 0.6 ? 1 : 0;   // 0 happy, 1 nervous, 2 sleepy
    launchBirds(mode === 0 ? 3 : 2, mode, tree.cx, tree.cy);
    Sound.chime(mode === 2 ? 'sleepyBird' : 'birds');
    if (treeTaps.length >= 4) { leafFall(); treeTaps.length = 0; Sound.chime('poof'); }
    award('birds', tree.cx, tree.cy - tree.cr);
  }
  function drawExtraBirds(s, clock) {
    if (!xbirds.length) return;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const col = mixC([34, 40, 52], [4, 6, 10], s.night);
    for (let i = xbirds.length - 1; i >= 0; i--) {
      const b = xbirds[i];
      const k = clock - b.t0;
      if (k < 0) continue;
      const dur = b.mode === 0 ? 4.5 : b.mode === 1 ? 3 : 2.6;
      if (k > dur) { xbirds.splice(i, 1); continue; }
      const q = k / dur;
      let x, y, a, fr;
      if (b.mode === 0) { x = b.x0 + b.dir * m * 0.55 * q * b.sp; y = b.y0 - m * 0.4 * (1 - (1 - q) * (1 - q)) + Math.sin(k * 3 + b.ph) * m * 0.01; a = 1 - smooth(0.75, 1, q); fr = 13; }
      else if (b.mode === 1) { x = b.x0 + Math.sin(q * TAU) * m * 0.13 * b.dir; y = b.y0 - Math.sin(q * Math.PI) * m * 0.14; a = smooth(0, 0.1, q) * (1 - smooth(0.9, 1, q)); fr = 15; }
      else { x = b.x0 + Math.sin(k * 2 + b.ph) * m * 0.03; y = b.y0 - Math.sin(q * Math.PI) * m * 0.07; a = smooth(0, 0.15, q) * (1 - smooth(0.85, 1, q)); fr = 5; }
      const sz = m * 0.014 * b.sz, fl = Math.sin(clock * fr + b.ph);
      ctx.strokeStyle = rgba(b.mode === 2 ? mixC(col, [120, 120, 150], 0.4) : col, 0.9 * a);
      ctx.lineWidth = Math.max(1, sz * 0.22);
      ctx.beginPath();
      ctx.moveTo(x - sz, y - sz * 0.35 * fl);
      ctx.quadraticCurveTo(x - sz * 0.45, y - sz * (0.2 + 0.4 * fl), x, y);
      ctx.quadraticCurveTo(x + sz * 0.45, y - sz * (0.2 + 0.4 * fl), x + sz, y - sz * 0.35 * fl);
      ctx.stroke();
    }
  }

  // ------------------------------------------------------- houses: switch the lights
  const winOv = new Int8Array(32).fill(-1);
  const winVis = new Float32Array(32);
  let flickerUntil = -99;
  function hitHouse(x, y) {
    let best = null, bd = 1e9;
    for (const h of houses) {
      const hw = Math.max(h.w * 0.8, m * 0.025), top = h.base - h.h * 1.9 - m * 0.012;
      if (x > h.x - hw && x < h.x + hw && y > top && y < h.base + m * 0.014) {
        const d = Math.abs(x - h.x);
        if (d < bd) { bd = d; best = h; }
      }
    }
    return best;
  }
  function tapHouse(h) {
    const lit = winVis[h.wins[0]] > 0.5;
    for (const i of h.wins) winOv[i] = lit ? 0 : 1;
    Sound.chime('click');
    sparkle(h.x, h.base - h.h, 4, [255, 220, 140], 0.4);
    if (!lit && st.night < 0.35) award('lights', h.x, h.base - h.h * 2.5);
  }
  function updateWindows(dt) {
    const fl = clock < flickerUntil;
    for (let i = 0; i < houseWins.length; i++) {
      const w = houseWins[i];
      let target = winOv[i] >= 0 ? winOv[i] : smooth(w.th, w.th + 0.1, st.night);
      if (fl) target = (Math.floor(clock * 6 + i * 1.7) & 1) ? 1 : 0;
      winVis[i] += (target - winVis[i]) * (1 - Math.exp(-dt / (fl ? 0.03 : 0.25)));
    }
  }

  // ------------------------------------------------------- the family: photos and cheers
  let photoCool = -99, flashT0 = -99;
  function hitPerson(x, y) {
    const a = people[0], c = people[1];
    const inBox = (p, hw) => x > p.x - hw && x < p.x + hw && y > p.y - p.h * 1.1 && y < p.y + p.h * 0.1;
    const ia = inBox(a, a.h * 0.28), ic = inBox(c, c.h * 0.36);
    if (ia && ic) return Math.abs(x - a.x) < Math.abs(x - c.x) ? a : c;
    return ia ? a : ic ? c : null;
  }
  function classifyPhoto(s) {
    if (afters.length && clock - glareT0 < 8) return ['blur', 0];
    if (s.cover > 0.5) return [s.T > 0.3 ? 'cloudNight' : 'cloud', 0];
    if (s.diamond > 0.35) return ['diamond', 3];
    if (s.T > 0.8) return ['corona', 2];
    if (s.f < 0.95) return ['crescent', s.f < 0.4 ? 2 : 1];
    return ['sun', 1];
  }
  function takePhoto() {
    if (clock - photoCool < 0.7) return;
    photoCool = clock; flashT0 = clock;
    react.cameraT = clock + 1.4;
    Sound.chime('shutter');
    const s = st;
    const [type, q] = classifyPhoto(s);
    const d = { type, q, mx: +s.mx.toFixed(3), my: +s.my.toFixed(3), T: +s.T.toFixed(2), dia: +s.diamond.toFixed(2),
      fx: +s.fx.toFixed(3), fy: +s.fy.toFixed(3), cover: +s.cover.toFixed(2), f: +s.f.toFixed(3), Lp: +s.Lp.toFixed(2), dist: +s.dist.toFixed(3) };
    const img = renderPhoto(d, m * 0.14);
    run.photos.push({ d, img });
    if (run.photos.length > 9) run.photos.shift();
    const p0 = people[0];
    floaters.push({ photo: { d, img }, x: p0.x, y: p0.y - p0.h * 1.05, t0: clock });
    if (q === 3) award('photo', p0.x, p0.y - p0.h * 1.3);
    album.photos.push(d);
    album.photos.sort((a, b) => b.q - a.q);
    if (album.photos.length > 3) album.photos.length = 3;
    saveAlbum();
  }
  function tapChild() {
    react.childHopT = clock;
    react.pointT = clock + 1.6;
    Sound.chime('giggle');
  }
  function drawFlash() {
    const k = (clock - flashT0) / 0.3;
    if (k < 0 || k > 1) return;
    const p0 = people[0];
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = (1 - k) * 0.9;
    const r = m * 0.12;
    ctx.drawImage(spr.glareCore, p0.x - r, p0.y - p0.h * 0.88 - r, r * 2, r * 2);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = 'rgba(255,255,255,' + (0.12 * (1 - k)).toFixed(3) + ')';
    ctx.fillRect(0, 0, W, H);
  }
  // a tiny snapshot rebuilt from what was seen at that moment
  function renderPhoto(d, size) {
    const k = clamp(S, 1, 2);
    const c = mk(size * k, size * k), g = c.getContext('2d');
    g.setTransform(k, 0, 0, k, 0, 0);
    const kd = Math.pow(clamp((d.Lp - LP_MIN) / (1 - LP_MIN), 0, 1), 0.8);
    const top = mixC(mixC(SKY_STEEL[0], SKY_DAY[0], kd), SKY_NIGHT[0], d.T);
    const bot = mixC(mixC(SKY_STEEL[2], SKY_DAY[2], kd), SKY_NIGHT[2], d.T);
    const gr = g.createLinearGradient(0, 0, 0, size);
    gr.addColorStop(0, rgba(top)); gr.addColorStop(1, rgba(bot));
    g.fillStyle = gr; g.fillRect(0, 0, size, size);
    const cx = size / 2, cy = size / 2, R = size * 0.13;
    if (d.T > 0.05 || d.dia > 0.05) {
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = Math.max(d.T, d.dia * 0.6);
      const e = R * CORONA_EXT;
      g.drawImage(spr.corona, cx - e, cy - e, e * 2, e * 2);
      g.globalCompositeOperation = 'source-over';
      const pe = R * 1.35;
      g.drawImage(spr.prom, cx - pe, cy - pe, pe * 2, pe * 2);
      g.globalAlpha = 1;
    }
    if (d.T < 0.9 && d.dia < 0.5) {
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.6 * Math.pow(d.f, 0.4);
      g.drawImage(spr.glareCore, cx - R * 2.6, cy - R * 2.6, R * 5.2, R * 5.2);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = '#fff'; g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.fill();
    }
    if (d.dist < 1 + RM) {
      g.fillStyle = d.T > 0.5 ? '#04050a' : rgba(mixC([24, 32, 56], [2, 3, 7], 1 - d.Lp));
      g.beginPath(); g.arc(cx + d.mx * R, cy + d.my * R, R * RM * (d.T < 0.5 ? 0.96 : 1), 0, TAU); g.fill();
    }
    if (d.dia > 0.05) {
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = Math.min(1, d.dia * 1.1);
      const fr = R * 3;
      g.drawImage(spr.flare, cx + d.fx * R - fr, cy + d.fy * R - fr, fr * 2, fr * 2);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    }
    if (d.cover > 0.05) {
      const set = spr.bigClouds[0], img = d.T > 0.5 ? set.night : set.dusk;
      const sc = R / Rs * 1.1;
      g.globalAlpha = Math.min(1, d.cover * 1.1);
      g.drawImage(img, cx - img.cx * sc, cy - img.cy * sc, img.width / img.k * sc, img.height / img.k * sc);
      g.globalAlpha = 1;
    }
    if (d.type === 'blur') {
      g.globalAlpha = 0.6;
      g.drawImage(spr.after[0], cx - R * 2, cy - R * 1.6, R * 3, R * 3);
      g.drawImage(spr.after[1], cx - R * 0.6, cy - R * 0.8, R * 2.6, R * 2.6);
      g.fillStyle = 'rgba(255,255,250,0.35)'; g.fillRect(0, 0, size, size);
      g.globalAlpha = 1;
    }
    // a strip of meadow at the bottom
    g.fillStyle = d.T > 0.5 ? '#141a26' : rgba(mixC([70, 120, 60], [110, 170, 80], kd));
    g.beginPath(); g.moveTo(0, size); g.lineTo(0, size * 0.86);
    g.quadraticCurveTo(size * 0.5, size * 0.8, size, size * 0.88); g.lineTo(size, size); g.closePath(); g.fill();
    return c;
  }

  // ------------------------------------------------------- the flow of one play
  function updateRun(dt) {
    if (!started || !run) return;
    // contacts crossed in either direction
    const c2 = (prevTl < tC2) !== (tl < tC2), c3 = (prevTl < tC3) !== (tl < tC3);
    if (c2) Sound.chime(tl >= tC2 ? 'c2' : 'c3');
    if (c3) Sound.chime(tl >= tC3 ? 'c3' : 'c2');
    if ((c2 || c3) && !run.ended) {
      run.cross.push(clock);
      while (run.cross.length && clock - run.cross[0] > 12) run.cross.shift();
      if (run.cross.length >= 4 && clock - run.flickerT > 8) {
        // the moon was rocked back and forth over the sun: day-night-day-night...
        run.flickerT = clock; run.flicker = true; run.cross.length = 0;
        flickerUntil = clock + 3; react.wobbleT = clock + 3.5;
        launchBirds(3, 1, tree.cx, tree.cy);
        Sound.chime('flicker');
        award('flicker', sunX, sunY + Rs * 2.2);
      }
    }
    prevTl = tl;
    if (run.ended) {
      if (run.rainbowAt > 0 && clock > run.rainbowAt) { run.rainbowAt = -1; weather.rainbowX = W * 0.3; weather.rainbowT = 12; Sound.chime('rainbow'); award('rainbow', W * 0.3, horizonY - m * 0.3); }
      return;
    }
    const s = st;
    // what the family really saw of the totality
    if (s.T > 0.85) {
      if (glassesAmt > 0.5) run.seenGlasses += dt;
      else if (s.cover > 0.5) run.seenCloud += dt;
      else run.seenClear += dt;
    }
    if (glassesAmt > 0.5 && s.T > 0.85) hintGlasses = clock + 0.5;
    if (s.f < 0.85) run.visitedPartial = true;
    // the moon was pushed all the way back: "the moon went home"
    if (run.visitedPartial && tl < tC1 - 0.3) {
      run.visitedPartial = false;
      award('moonHome', sunX, sunY - Rs * 1.9);
      Sound.chime('chorus');
      react.waveT = clock + 3;
      launchBirds(4, 0, tree.cx, tree.cy);
    }
    const still = Math.abs(moon.v) < 0.2;
    // kept in totality for long: everybody thinks it is night and falls asleep
    if (still && s.T > 0.9) {
      run.sleepy += dt;
      if (!run.sleepOn && run.sleepy > 9) {
        run.sleepOn = true; run.slept = true;
        Sound.chime('yawn');
        award('sleep', people[0].x - m * 0.04, people[0].y - people[0].h * 1.3);
      }
      if (run.sleepOn && Math.random() < dt * 0.15) Sound.chime('owl');
    } else if (s.T < 0.6) {
      if (run.sleepOn) { run.sleepOn = false; react.waveT = clock + 2.5; Sound.chime('chorus'); }
      run.sleepy = 0;
    }
    // kept as a partial eclipse for long: the family has a picnic under the crescent sun
    const partial = s.T < 0.05 && s.f < 0.96 && s.f > 0.01;
    if (still && partial) {
      run.wait += dt;
      if (!run.picnicOn && run.wait > 7) {
        run.picnicOn = true;
        Sound.chime('giggle');
        react.pointT = clock + 3;
        award('picnic', people[0].x - m * 0.05, people[0].y - people[0].h);
      }
    } else if (!still) {
      run.wait = Math.max(0, run.wait - dt * 2);
      if (run.picnicOn && (run.wait <= 0 || s.T > 0.3)) run.picnicOn = false;
    }
    if (tl > tC4 + 1.0) finalize();
  }
  function finalize() {
    run.ended = true; run.endT = clock;
    glassesSticky = false;
    run.picnicOn = false; run.sleepOn = false;
    const seen = run.seenClear;
    let out;
    if (run.slept) out = 'sleep';
    else if (seen < 9 && run.seenCloud > seen && run.seenCloud >= run.seenGlasses) out = 'cloudy';
    else if (seen < 9 && run.seenGlasses > seen) out = 'missed';
    else if (run.flicker) out = 'flicker';
    else if (seen >= 24) out = 'great';
    else if (seen >= 9) out = 'normal';
    else out = 'short';
    run.outcome = out;
    run.rating = { great: 3, sleep: 3, normal: 2, flicker: 2, short: 1, cloudy: 1, missed: 1 }[out];
    album.best = Math.max(album.best, run.rating);
    album.endings[out] = (album.endings[out] | 0) + 1;
    award(out, W * 0.5, H * 0.3);
    saveAlbum();
    Sound.chime('fanfare', run.rating);
    if (out === 'cloudy') run.rainbowAt = clock + 2;   // a little consolation after the clouds
    if (out === 'great') sparkle(people[0].x, people[0].y - people[0].h, 24, [255, 226, 120], 1.3);
  }

  // ------------------------------------------------------- icons (no text anywhere)
  const ICON_BG = {
    great: [34, 40, 96], normal: [40, 52, 104], short: [70, 80, 130], cloudy: [124, 134, 156], missed: [64, 50, 36],
    sleep: [22, 26, 64], flicker: [44, 44, 76], moonHome: [86, 150, 228], picnic: [118, 186, 104], glare: [255, 236, 190],
    observe: [44, 28, 14], cloudAway: [96, 168, 238], cloudBreak: [110, 176, 238], rainbow: [132, 192, 248],
    photo: [26, 30, 58], constellation: [16, 22, 54], lights: [118, 176, 236], birds: [112, 172, 92], balloon: [24, 28, 66],
  };
  const IG = {
    disc(g, x, y, r, col) { g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); },
    corona(g, x, y, r, a) {
      const gr = g.createRadialGradient(x, y, r * 0.9, x, y, r * 2.2);
      gr.addColorStop(0, 'rgba(255,255,255,' + a + ')');
      gr.addColorStop(0.3, 'rgba(230,236,255,' + (a * 0.45) + ')');
      gr.addColorStop(1, 'rgba(220,230,255,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r * 2.2, 0, TAU); g.fill();
      IG.disc(g, x, y, r, '#04050a');
    },
    cloud(g, x, y, s, col) {
      g.fillStyle = col;
      for (const [dx, dy, rr] of [[-0.5, 0.1, 0.32], [0, -0.1, 0.42], [0.5, 0.1, 0.32], [0, 0.18, 0.3]]) {
        g.beginPath(); g.arc(x + dx * s, y + dy * s, rr * s, 0, TAU); g.fill();
      }
    },
    star(g, x, y, r, col) {
      g.fillStyle = col; g.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + i * Math.PI / 5, rr = i & 1 ? r * 0.45 : r;
        if (i) g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); else g.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      }
      g.closePath(); g.fill();
    },
    rays(g, x, y, r0, r1, n, col, w) {
      g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.beginPath();
      for (let i = 0; i < n; i++) { const a = i / n * TAU; g.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0); g.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1); }
      g.stroke();
    },
    bird(g, x, y, s, col) {
      g.strokeStyle = col; g.lineWidth = s * 0.25; g.lineCap = 'round'; g.beginPath();
      g.moveTo(x - s, y - s * 0.3); g.quadraticCurveTo(x - s * 0.45, y - s * 0.6, x, y); g.quadraticCurveTo(x + s * 0.45, y - s * 0.6, x + s, y - s * 0.3);
      g.stroke();
    },
    house(g, x, y, s, win) {
      g.fillStyle = '#f2e8d4'; g.fillRect(x - s * 0.5, y - s * 0.35, s, s * 0.7);
      g.fillStyle = '#c4523e'; g.beginPath(); g.moveTo(x - s * 0.65, y - s * 0.33); g.lineTo(x, y - s * 0.85); g.lineTo(x + s * 0.65, y - s * 0.33); g.closePath(); g.fill();
      g.fillStyle = win[0]; g.fillRect(x - s * 0.33, y - s * 0.18, s * 0.26, s * 0.26);
      g.fillStyle = win[1]; g.fillRect(x + s * 0.07, y - s * 0.18, s * 0.26, s * 0.26);
    },
    glasses(g, x, y, s) {
      g.fillStyle = '#ffcf3d'; g.beginPath(); roundRectPath(g, x - s, y - s * 0.4, s * 2, s * 0.8, s * 0.25); g.fill();
      IG.disc(g, x - s * 0.46, y, s * 0.33, '#16161c'); IG.disc(g, x + s * 0.46, y, s * 0.33, '#16161c');
    },
  };
  const ICON_DRAW = {
    great(g) { IG.corona(g, 0, 0.12, 0.34, 0.95); IG.star(g, -0.55, -0.5, 0.17, '#ffd34d'); IG.star(g, 0, -0.68, 0.19, '#ffd34d'); IG.star(g, 0.55, -0.5, 0.17, '#ffd34d'); },
    normal(g) { IG.corona(g, 0, 0, 0.38, 0.9); },
    short(g) {
      IG.corona(g, -0.2, 0, 0.32, 0.5);
      g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 0.09; g.lineCap = 'round'; g.beginPath();
      for (const yy of [-0.3, 0, 0.3]) { g.moveTo(0.3, yy); g.lineTo(0.8, yy); }
      g.stroke();
    },
    cloudy(g) { IG.corona(g, 0, -0.15, 0.32, 0.8); IG.cloud(g, 0, 0.35, 0.95, '#d4d9e2'); },
    missed(g) { IG.corona(g, 0, -0.42, 0.2, 0.5); IG.glasses(g, 0, 0.22, 0.62); },
    sleep(g) {
      IG.disc(g, -0.1, 0, 0.5, '#ffe27a'); IG.disc(g, 0.12, -0.16, 0.45, rgba(ICON_BG.sleep));
      IG.star(g, 0.5, 0.35, 0.12, '#fff'); IG.star(g, 0.55, -0.45, 0.09, '#fff');
      IG.disc(g, -0.55, -0.45, 0.07, 'rgba(200,214,255,0.8)'); IG.disc(g, -0.4, -0.65, 0.1, 'rgba(200,214,255,0.8)');
    },
    flicker(g) {
      const on = (Math.floor(clock * 3) & 1) === 1;
      IG.house(g, 0, 0.3, 1.0, on ? ['#ffd36a', '#2a2e3c'] : ['#2a2e3c', '#ffd36a']);
      IG.rays(g, 0, -0.55, 0.12, 0.3, 6, '#ffd36a', 0.07);
    },
    moonHome(g) {
      IG.rays(g, -0.25, 0.05, 0.45, 0.62, 10, '#fff8d0', 0.08);
      IG.disc(g, -0.25, 0.05, 0.38, '#ffffff');
      IG.disc(g, 0.45, -0.3, 0.3, '#3c4a72');
      g.strokeStyle = '#fff'; g.lineWidth = 0.08; g.lineCap = 'round';
      g.beginPath(); g.moveTo(0.2, -0.05); g.quadraticCurveTo(0.45, 0.05, 0.75, 0.0); g.stroke();
      g.beginPath(); g.moveTo(0.62, -0.1); g.lineTo(0.76, 0); g.lineTo(0.62, 0.1); g.stroke();
    },
    picnic(g) {
      IG.disc(g, 0, -0.35, 0.33, '#fff'); IG.disc(g, 0.15, -0.3, 0.33, rgba(ICON_BG.picnic));
      for (let i = 0; i < 5; i++) for (let j = 0; j < 2; j++) {
        g.fillStyle = (i + j) & 1 ? '#ffffff' : '#d84848';
        g.fillRect(-0.75 + i * 0.3, 0.2 + j * 0.28, 0.3, 0.28);
      }
    },
    glare(g) {
      IG.rays(g, 0, 0, 0.4, 0.85, 12, '#ffffff', 0.12);
      IG.disc(g, 0, 0, 0.4, '#ffffff');
      g.globalAlpha *= 0.8; IG.disc(g, 0.45, 0.45, 0.22, '#c49cff'); IG.disc(g, -0.5, 0.4, 0.16, '#8ef0c0');
    },
    observe(g) {
      g.strokeStyle = '#ffcf3d'; g.lineWidth = 0.16; g.beginPath(); g.arc(0, 0, 0.66, 0, TAU); g.stroke();
      IG.disc(g, 0, 0, 0.5, '#ff9a2c');
      IG.disc(g, 0.2, -0.12, 0.08, '#3a1404'); IG.disc(g, -0.18, 0.18, 0.06, '#3a1404'); IG.disc(g, 0.05, 0.25, 0.045, '#3a1404');
    },
    cloudAway(g) {
      IG.rays(g, -0.32, -0.05, 0.36, 0.5, 10, '#fff8d0', 0.07);
      IG.disc(g, -0.32, -0.05, 0.32, '#fff');
      IG.cloud(g, 0.42, 0.15, 0.6, '#ffffff');
      g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 0.07; g.lineCap = 'round'; g.beginPath();
      g.moveTo(0.2, 0.55); g.lineTo(0.55, 0.55); g.moveTo(0.3, 0.7); g.lineTo(0.6, 0.7); g.stroke();
    },
    cloudBreak(g) { IG.cloud(g, -0.45, -0.3, 0.45, '#fff'); IG.cloud(g, 0.42, -0.15, 0.42, '#fff'); IG.cloud(g, -0.05, 0.42, 0.48, '#fff'); },
    rainbow(g) {
      const cols = ['#ff5a5a', '#ffa646', '#ffe85a', '#78dc78', '#60a4ff', '#9c74f0'];
      g.lineWidth = 0.1;
      cols.forEach((c, i) => { g.strokeStyle = c; g.beginPath(); g.arc(0, 0.5, 0.8 - i * 0.1, Math.PI, TAU); g.stroke(); });
      IG.cloud(g, 0.5, 0.45, 0.4, '#fff');
    },
    photo(g) {
      IG.corona(g, 0, -0.48, 0.16, 0.9); IG.disc(g, -0.12, -0.6, 0.07, '#fff');
      g.fillStyle = '#9aa0ae'; g.beginPath(); roundRectPath(g, -0.62, -0.15, 1.24, 0.72, 0.12); g.fill();
      g.fillRect(-0.4, -0.25, 0.3, 0.12);
      IG.disc(g, 0, 0.21, 0.24, '#2a2e3a'); IG.disc(g, 0, 0.21, 0.13, '#5a6a8c');
    },
    constellation(g) {
      const P = [[-0.6, 0.3], [-0.25, -0.35], [0.2, -0.05], [0.58, -0.5], [0.45, 0.45]];
      g.strokeStyle = 'rgba(255,226,140,0.9)'; g.lineWidth = 0.06; g.beginPath();
      P.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
      for (const [x, y] of P) IG.star(g, x, y, 0.13, '#fff');
    },
    lights(g) {
      IG.rays(g, -0.5, -0.5, 0.2, 0.32, 8, '#ffe27a', 0.07); IG.disc(g, -0.5, -0.5, 0.18, '#ffe27a');
      IG.house(g, 0.1, 0.35, 1.0, ['#ffd36a', '#ffd36a']);
    },
    balloon(g) {
      const gr = g.createRadialGradient(0, -0.1, 0, 0, -0.1, 0.9);
      gr.addColorStop(0, 'rgba(255,190,90,0.7)'); gr.addColorStop(1, 'rgba(255,170,70,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(0, -0.1, 0.9, 0, TAU); g.fill();
      g.fillStyle = '#ff7a4a'; g.beginPath(); g.moveTo(-0.22, 0.3);
      g.bezierCurveTo(-0.7, -0.05, -0.55, -0.7, 0, -0.7); g.bezierCurveTo(0.55, -0.7, 0.7, -0.05, 0.22, 0.3); g.closePath(); g.fill();
      g.fillStyle = '#ffd36a'; g.fillRect(-0.08, -0.7, 0.16, 1.0);
      g.fillStyle = '#9a6a3c'; g.fillRect(-0.14, 0.48, 0.28, 0.2);
      IG.star(g, -0.6, -0.55, 0.09, '#fff'); IG.star(g, 0.62, -0.3, 0.07, '#fff');
    },
    birds(g) {
      IG.disc(g, -0.32, 0.25, 0.5, '#3e7a3a'); IG.disc(g, -0.5, 0.05, 0.3, '#4f9046');
      g.fillStyle = '#5c4230'; g.fillRect(-0.38, 0.6, 0.12, 0.4);
      IG.bird(g, 0.35, -0.35, 0.22, '#1e2430'); IG.bird(g, 0.6, 0.0, 0.17, '#1e2430');
    },
  };
  function drawIcon(id, x, y, r, a, lit) {
    if (a < 0.01) return;
    ctx.save();
    ctx.translate(x, y); ctx.scale(r, r);
    ctx.globalAlpha = a;
    if (!lit) {
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath(); ctx.arc(0, 0, 1, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.32)'; ctx.lineWidth = 0.08;
      ctx.beginPath(); ctx.arc(0, 0, 0.9, 0, TAU); ctx.stroke();
      ctx.restore();
      return;
    }
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.arc(0.05, 0.09, 1, 0, TAU); ctx.fill();
    ctx.fillStyle = rgba(ICON_BG[id] || [80, 80, 80]);
    ctx.beginPath(); ctx.arc(0, 0, 1, 0, TAU); ctx.fill();
    ctx.save();
    ctx.beginPath(); ctx.arc(0, 0, 0.94, 0, TAU); ctx.clip();
    if (ICON_DRAW[id]) ICON_DRAW[id](ctx);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.92)'; ctx.lineWidth = 0.1;
    ctx.beginPath(); ctx.arc(0, 0, 0.95, 0, TAU); ctx.stroke();
    ctx.restore();
  }
  function drawMedal(x, y, r, on, a) {
    if (a < 0.01) return;
    ctx.save(); ctx.translate(x, y); ctx.scale(r, r); ctx.globalAlpha = a;
    if (on) {
      ctx.fillStyle = '#ffcf3d';
      ctx.beginPath();
      for (let i = 0; i < 24; i++) {
        const ang = i / 24 * TAU + clock * 0.4, rr = i & 1 ? 0.92 : 1.22;
        if (i) ctx.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr); else ctx.moveTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
      }
      ctx.closePath(); ctx.fill();
      IG.disc(ctx, 0, 0, 0.85, '#ffe680');
      IG.disc(ctx, 0, 0, 0.62, '#ffbf2a');
      IG.disc(ctx, -0.2, -0.22, 0.16, 'rgba(255,255,255,0.7)');
    } else {
      ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 0.1;
      ctx.setLineDash([0.18, 0.14]);
      ctx.beginPath(); ctx.arc(0, 0, 0.82, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }
  function drawPolaroid(img, x, y, size, rot, a, q) {
    if (a < 0.01) return;
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.globalAlpha = a;
    const pad = size * 0.07;
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(-size / 2 - pad + size * 0.03, -size / 2 - pad + size * 0.04, size + pad * 2, size + pad * 3.4);
    ctx.fillStyle = q >= 3 ? '#ffe38a' : '#fbf8f0';
    ctx.fillRect(-size / 2 - pad, -size / 2 - pad, size + pad * 2, size + pad * 3.4);
    ctx.drawImage(img, -size / 2, -size / 2, size, size);
    if (q >= 3) IG.star(ctx, size * 0.38, size * 0.5 + pad * 1.2, pad * 0.9, '#ff9a2c');
    ctx.restore();
  }
  function bestPhotos(list, n) {
    return list.map((p, i) => ({ p, i })).sort((a, b) => (b.p.d.q - a.p.d.q) || (b.i - a.i)).slice(0, n).map((o) => o.p);
  }
  function drawFloaters() {
    for (let i = floaters.length - 1; i >= 0; i--) {
      const f = floaters[i];
      const k = (clock - f.t0) / 2.2;
      if (k >= 1) { floaters.splice(i, 1); continue; }
      const a = smooth(0, 0.08, k) * (1 - smooth(0.75, 1, k));
      if (f.photo) {
        drawPolaroid(f.photo.img, f.x - k * m * 0.18, f.y - k * m * 0.22, m * 0.085 * (0.6 + 0.4 * smooth(0, 0.2, k)), -0.12 + k * 0.1, a, f.photo.d.q);
      } else {
        const pop = 1 + 0.35 * Math.sin(Math.min(1, k * 4) * Math.PI);
        const x = clamp(f.x, m * 0.07, W - m * 0.07), y = clamp(f.y - k * m * 0.12, m * 0.16, H - m * 0.07);
        if (f.isNew) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 0.5 * a;
          const r = m * 0.09 * pop;
          ctx.drawImage(spr.glareCore, x - r, y - r, r * 2, r * 2);
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = 'source-over';
        }
        drawIcon(f.id, x, y, m * 0.042 * pop, a, 1);
      }
    }
  }
  function drawAlbumStrip(a, highlight) {
    if (a < 0.01) return;
    const n = RESULT_IDS.length;
    const gap = Math.min(m * 0.052, (W * 0.94) / n);
    const r = gap * 0.4;
    const y = Math.max(r * 1.7, m * 0.05);
    const x0 = W / 2 - gap * (n - 1) / 2;
    ctx.globalAlpha = a * 0.4; ctx.fillStyle = '#0a1230';
    ctx.beginPath(); roundRectPath(ctx, x0 - gap * 0.62, y - r * 1.45, gap * (n - 1) + gap * 1.24, r * 2.9, r * 1.45); ctx.fill();
    ctx.globalAlpha = 1;
    for (let i = 0; i < n; i++) {
      const id = RESULT_IDS[i];
      const isNew = highlight && run && run.found[id];
      const b = isNew ? 1 + 0.15 * Math.max(0, Math.sin(clock * 5 + i)) : 1;
      drawIcon(id, x0 + i * gap, y, r * b, a, !!album.found[id]);
    }
  }
  let titlePhotos = null;
  function drawTitlePhotos(a) {
    if (a < 0.01 || !album.photos.length) return;
    if (!titlePhotos) titlePhotos = album.photos.map((d) => ({ d, img: renderPhoto(d, m * 0.14) }));
    const pos = [[0.15, 0.3, -0.1], [0.27, 0.36, 0.08], [0.17, 0.5, -0.03]];
    titlePhotos.forEach((p, i) => drawPolaroid(p.img, W * pos[i][0], H * pos[i][1], m * 0.12, pos[i][2], a, p.d.q));
  }
  function drawBoard() {
    if (!run || !run.ended) return;
    const a = smooth(run.endT + 0.8, run.endT + 2.0, clock);
    if (a < 0.01) return;
    drawAlbumStrip(a, true);
    // the ending and its medals (sun medals)
    const cy = H * 0.17, r = m * 0.055, cx = W * 0.5;
    drawIcon(run.outcome, cx - r * 2.9, cy, r * 1.25, a, 1);
    for (let i = 0; i < 3; i++) {
      const t0 = run.endT + 1.3 + i * 0.35;
      const pop = smooth(t0, t0 + 0.3, clock);
      const on = i < run.rating;
      drawMedal(cx - r * 0.5 + i * r * 2.1, cy, r * 0.78 * (on ? 0.5 + 0.5 * pop + 0.12 * Math.sin(Math.PI * clamp((clock - t0) / 0.3, 0, 1)) : 1), on, a * (on ? Math.max(0.15, pop) : 1));
    }
    // photos taken this time (best three)
    const ph = bestPhotos(run.photos, 3);
    const pos = [[0.14, 0.32, -0.1], [0.26, 0.38, 0.08], [0.16, 0.52, -0.03]];
    ph.forEach((p, i) => drawPolaroid(p.img, W * pos[i][0], H * pos[i][1], m * 0.13, pos[i][2], a, p.d.q));
    // things discovered this time
    const others = run.newFound.filter((id) => id !== run.outcome).slice(0, 8);
    others.forEach((id, i) => {
      const t0 = run.endT + 2.2 + i * 0.18;
      const pop = smooth(t0, t0 + 0.25, clock);
      const col = i & 1, row = i >> 1;
      drawIcon(id, W * 0.8 + col * m * 0.09, H * 0.3 + row * m * 0.09, m * 0.036 * pop, a * pop, 1);
    });
  }

  // ------------------------------------------------------- input
  const gest = new Map();
  const GL_ICON = () => [W - m * 0.1, H - m * 0.085];
  function hitGlassesIcon(x, y) {
    if (!started || (run && run.ended)) return false;
    const [ix, iy] = GL_ICON();
    return Math.hypot(x - ix, y - iy) < m * 0.075;
  }
  function hitReplay(x, y) { return Math.hypot(x - W * 0.5, y - H * 0.62) < m * 0.11; }
  function toggleGlasses() {
    glassesSticky = !glassesSticky;
    if (glassesSticky && run) run.usedGlasses = true;
    Sound.chime(glassesSticky ? 'glasses' : 'glassesOff');
  }
  function start() {
    if (started) return;
    started = true; tl = 0; prevTl = 0;
    album.runs++; saveAlbum();
    Sound.chime('start');
  }
  function restart() {
    album.runs++; saveAlbum();
    newRun();
    tl = 0; prevTl = 0;
    moon.mode = 'auto'; moon.v = SPEED; moon.grab = null;
    clouds2.length = 0; afters.length = 0; xbirds.length = 0; shoots.length = 0; floaters.length = 0; parts.length = 0;
    winOv.fill(-1); weather.rainbowT = 0; weather.rainbow = 0; glassesSticky = false; flickerUntil = -99;
    react.coverT = react.cameraT = react.waveT = react.pointT = react.wobbleT = react.childHopT = -99;
    titlePhotos = null;
    Sound.chime('start');
  }
  function onDown(e) {
    e.preventDefault();
    Sound.unlock();
    const x = e.clientX, y = e.clientY;
    ripples.push({ x, y, t0: clock });
    const g = { id: e.pointerId, x0: x, y0: y, x, y, t0: clock, lx: x, ly: y, lt: performance.now(), lastMove: clock, vx: 0, vy: 0, kind: 'used', obj: null, moved: false };
    gest.set(e.pointerId, g);
    if (!started) { start(); return; }
    if (run.ended && tl > T_END - 1 && hitReplay(x, y)) { restart(); return; }
    if (hitGlassesIcon(x, y)) { toggleGlasses(); return; }
    if (glassesAmt > 0.5) {
      if (Math.hypot(x - sunX, y - sunY) < Rs * 1.6) { observeSun(); return; }
      if (glassesSticky) { glassesSticky = false; Sound.chime('glassesOff'); return; }
    }
    if (popAfter(x, y)) return;
    if (hitBalloon(x, y)) { tapBalloon(); return; }
    for (let i = clouds2.length - 1; i >= 0; i--) {
      const c = clouds2[i];
      if (c.dying || !hitCloud(c, x, y, m * 0.01)) continue;
      if (c.puff) { popPuff(c); return; }
      g.kind = 'cloud'; g.obj = c; c.grab = g;
      return;
    }
    if (hitMoon(x, y)) {
      g.kind = 'moon'; moon.grab = g;
      if (!album.moonTouched) { album.moonTouched = true; saveAlbum(); }
      return;
    }
    if (hitSun(x, y)) { touchSun(x, y); return; }
    if (hitTree(x, y)) { tapTree(); return; }
    const h = hitHouse(x, y);
    if (h) { tapHouse(h); return; }
    const p = hitPerson(x, y);
    if (p) { if (p.kind === 'adult') takePhoto(); else tapChild(); return; }
    if (st.stars > 0.3 && y < horizonY - m * 0.03 && pickStar(x, y)) return;
    g.kind = 'empty';   // keeping a finger on an empty place = eclipse glasses on
    if (st.T > 0.5) { sparkle(x, y, 6, [230, 236, 255], 0.5); Sound.chime('twinkle'); }
    else Sound.chime('soft');
  }
  function onMove(e) {
    const g = gest.get(e.pointerId);
    if (!g) return;
    const now = performance.now();
    const x = e.clientX, y = e.clientY;
    const dtm = Math.max(1, now - g.lt) / 1000;
    const k = 1 - Math.exp(-dtm / 0.03);
    g.vx += ((x - g.lx) / dtm - g.vx) * k;
    g.vy += ((y - g.ly) / dtm - g.vy) * k;
    const ddx = x - g.lx, ddy = y - g.ly;
    g.lx = x; g.ly = y; g.lt = now; g.x = x; g.y = y;
    if (Math.abs(ddx) + Math.abs(ddy) > 1.5) g.lastMove = clock;
    if (!g.moved && Math.hypot(x - g.x0, y - g.y0) > m * 0.014) g.moved = true;
    if (!g.moved) return;
    if (g.kind === 'cloud' && g.obj && !g.obj.dead) {
      g.obj.x += ddx; g.obj.y += ddy; g.obj.vx = 0; g.obj.vy = 0;
    } else if (g.kind === 'moon' && run && !run.ended) {
      dragMoon(ddx, ddy, dtm);
    }
  }
  function onUp(e) {
    const g = gest.get(e.pointerId);
    if (!g) return;
    gest.delete(e.pointerId);
    const stale = Math.exp(-Math.max(0, performance.now() - g.lt - 30) / 60);
    if (g.kind === 'cloud') releaseCloud(g, g.vx * stale, g.vy * stale);
    else if (g.kind === 'moon') releaseMoon(g, stale);
  }
  function onCancel(e) {
    const g = gest.get(e.pointerId);
    if (!g) return;
    gest.delete(e.pointerId);
    if (g.kind === 'cloud' && g.obj) g.obj.grab = null;
    if (g.kind === 'moon') { moon.grab = null; if (moon.mode !== 'park') moon.mode = 'auto'; }
  }
  cvs.addEventListener('pointerdown', onDown, { passive: false });
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  window.addEventListener('blur', () => { for (const g of Array.from(gest.values())) onCancel({ pointerId: g.id }); });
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
    resizeTimer = setTimeout(() => { layout(); titlePhotos = null; }, 120);
  });

  function updateGlasses(dt) {
    let holding = false;
    for (const g of gest.values()) if (g.kind === 'empty' && clock - g.t0 > 0.18) { holding = true; break; }
    if (holding && run) run.usedGlasses = true;
    const demo = started && tl > DEMO0 && tl < DEMO1 && run && !run.usedGlasses && album.runs <= 2 && moon.mode === 'auto';
    const allowed = started && !(run && run.ended);
    const target = FORCE_GLASSES || (allowed && (glassesSticky || holding || demo)) ? 1 : 0;
    glassesAmt += (target - glassesAmt) * (1 - Math.exp(-dt / (target > glassesAmt ? 0.12 : 0.2)));
    if (FORCE_GLASSES) glassesAmt = 1;
  }

  // --------------------------------------------------------------- loop
  let lastNow = performance.now();
  let perfAcc = 0, perfN = 0, renderMsAvg = 0, qualDrops = 0;
  function step(dt) {
    clock += dt;
    if (!started) {
      idle += dt;
      if (idle > 3.5) start();
    } else updateMoon(dt);
    compute(tl);
    updateWeather(dt);
    st.glare0 = st.glare;
    st.glare *= 1 - 0.85 * st.cover;
    st.direct *= 1 - st.cover;
    st.wow = st.T * (1 - st.cover);
    updateRun(dt);
    updateReact(dt);
    updateNight(dt);
    updateWindows(dt);
    updateAfters(dt);
    updateParts(dt);
    updateBalloon(dt);
    updateGlasses(dt);
    promPulse = Math.max(0, promPulse - dt * 0.8);
  }
  function frame(now) {
    requestAnimationFrame(frame);
    const rawDt = (now - lastNow) / 1000;
    lastNow = now;
    if (document.hidden) return;
    const dt = clamp(rawDt, 0, 0.1);
    const t0 = performance.now();
    step(dt);
    render(dt);

    // audio
    const birdsActive = (1 - smooth(tC2 - 14, tC2 - 6, tl) * (1 - smooth(tC3 + 4, tC3 + 12, tl))) * 0.8;
    const crickets = smooth(tC2 - 1, tC2 + 3, tl) * (1 - smooth(tC3 - 1, tC3 + 4, tl));
    Sound.update(st, birdsActive, crickets, st.T * (1 - 0.5 * st.cover), weather.rain);

    const ms = performance.now() - t0;
    renderMsAvg = renderMsAvg * 0.95 + ms * 0.05;
    // adaptive quality: if frames are consistently slow, lower the resolution
    framesSinceLayout++;
    const calm = !started || tl < tC2 - 8 || tl > tC3 + 8;
    if (framesSinceLayout > 40 && rawDt < 0.25 && calm && glassesAmt < 0.01) {
      perfAcc += rawDt; perfN++;
      if (perfN >= 120) {
        const avg = perfAcc / perfN;
        if (avg > 1 / 40 && qual > 0.6) { qual *= 0.82; layout(); titlePhotos = null; qualDrops++; }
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
      drawNightExtras(s);
      drawPicks(s);
      drawRainbow();
      drawPromPulse(s);
      if (!SKIP.sun) drawSunFront(s);
      drawMoonFx(s);
      drawBalloon(s);
      if (!SKIP.clouds) drawClouds2(s);
      if (!SKIP.land) drawLand();
      drawCloudShade(s);
      if (!SKIP.life) drawGroundLife(s, clock);
      if (!SKIP.ghosts) drawLensGhosts(s);
    }
    if (glassesAmt > 0.003) drawGlassesView(s, glassesAmt);
    drawGlareFx();
    drawFlash();
    drawParts();

    // UI (no text: icons only)
    const ended = run && run.ended;
    const boardA = ended ? smooth(run.endT + 0.4, run.endT + 1.4, clock) : 0;
    const demo = started && run && tl > DEMO0 - 1 && tl < DEMO1 && !run.usedGlasses && album.runs <= 2;
    const hint = clock < hintGlasses ? 1 : (s.f < 0.999 && s.T < 0.05 ? 0.6 : 0);
    const iconA = started ? (1 - boardA) * (s.T > 0.5 && glassesAmt < 0.5 ? 0.45 : 1) : 0;
    const [ix, iy] = GL_ICON();
    const sc = m * 0.034 * (1 + 0.08 * hint * Math.sin(clock * (clock < hintGlasses ? 7 : 3.2)) + 0.12 * glassesAmt + (demo ? 0.15 : 0));
    drawGlassesIcon(ix, iy, sc, iconA * (0.85 + 0.15 * glassesAmt), Math.max(glassesAmt, demo ? 0.8 : 0, glassesSticky ? 1 : 0));
    if ((demo || clock < hintGlasses) && started && Math.floor(clock * 1.6) !== Math.floor((clock - dt) * 1.6)) {
      ripples.push({ x: ix, y: iy, t0: clock });
    }
    drawFloaters();
    if (!started) {
      const a = 1 - smooth(2.6, 3.5, idle);
      drawAlbumStrip(a * (Object.keys(album.found).length ? 1 : 0), false);
      drawTitlePhotos(a);
      drawPlay(W * 0.5, H * 0.62, m * 0.075, a, 'play', clock);
    }
    drawBoard();
    if (started && tl > T_END) drawPlay(W * 0.5, H * 0.62, m * 0.07, smooth(T_END, T_END + 1, tl), 'replay', clock);
    drawRipples(clock);

    if (DEBUG) {
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(4, H - 80, 330, 74);
      ctx.fillStyle = '#fff';
      ctx.font = '12px monospace';
      ctx.fillText('t=' + tl.toFixed(2) + ' C2=' + tC2.toFixed(2) + ' C3=' + tC3.toFixed(2) + ' T=' + s.T.toFixed(2), 10, H - 64);
      ctx.fillText('f=' + s.f.toFixed(4) + ' cover=' + s.cover.toFixed(2) + ' moon=' + moon.mode + ' v=' + moon.v.toFixed(2), 10, H - 48);
      ctx.fillText('seen=' + (run ? run.seenClear.toFixed(1) + '/' + run.seenCloud.toFixed(1) + '/' + run.seenGlasses.toFixed(1) : '-'), 10, H - 32);
      ctx.fillText('render ' + renderMsAvg.toFixed(2) + 'ms  px=' + cvs.width + 'x' + cvs.height + ' bg#' + bgRefreshes, 10, H - 16);
    }
  }

  // test hooks for headless checks
  window.__ecl = {
    info: () => ({ tl, tC1, tC2, tC3, tC4, T_END, S, W, H, Rs, qual, qualDrops, renderMs: renderMsAvg, started, glassesAmt, audio: Sound.state() }),
    state: () => ({
      tl, T: st.T, f: st.f, cover: st.cover, moon: moon.mode, moonV: moon.v, glassesAmt, glassesSticky,
      clouds: clouds2.map((c) => ({ x: Math.round(c.x), y: Math.round(c.y), puff: c.puff, cover: +c.cover.toFixed(2), rain: c.rainT > 0, a: +c.a.toFixed(2) })),
      afters: afters.length, sit: react.sit, sleep: react.sleep, rainbow: weather.rainbow, picks: run ? run.picks.length : 0,
      run: run ? { found: Object.keys(run.found), seenClear: run.seenClear, seenCloud: run.seenCloud, seenGlasses: run.seenGlasses,
        ended: run.ended, outcome: run.outcome, rating: run.rating, photos: run.photos.map((p) => p.d.type), flicker: run.flicker, comet: run.comet } : null,
      album: { found: Object.keys(album.found), runs: album.runs, best: album.best, photos: album.photos.length },
      winVis: Array.from(winVis.slice(0, houseWins.length)).map((v) => +v.toFixed(2)),
      balloon: run && run.balloon && run.balloon.on ? { x: Math.round(run.balloon.x), y: Math.round(run.balloon.y), burn: run.balloon.burn } : null,
    }),
    geom: () => {
      const [mx, my] = moonXY();
      return { sunX, sunY, Rs, moonX: mx, moonY: my, horizonY, tree: { x: tree.x, cx: tree.cx, cy: tree.cy, cr: tree.cr },
        houses: houses.map((h) => ({ x: h.x, y: h.base - h.h * 0.8 })), people: people.map((p) => ({ x: p.x, y: p.y - p.h * 0.6 })),
        glasses: GL_ICON(), stars: stars.slice(0, 12).map((p) => ({ x: p.x, y: p.y })) };
    },
    setTime: (t) => { started = true; tl = t; prevTl = t; },
    chime: (k, n) => Sound.chime(k, n),
    press: (on) => { if (on) gest.set(-1, { id: -1, kind: 'empty', t0: clock - 1 }); else gest.delete(-1); },
    cloudAt: (dxR, dyR) => { const c = mkCloud(sunX + (dxR || 0) * Rs, sunY + (dyR || 0) * Rs, 1, 0, false); c.a = 1; clouds2.push(c); return clouds2.length; },
    balloon: (t) => { if (run) { run.balloon = { at: t === undefined ? tl : t, dir: 1, yk: 0.2, x: 0, y: 0, vy: 0, burn: 0, on: false, hue: 0, ph: 0 }; } },
    clearClouds: () => { clouds2.length = 0; if (run) for (const p of run.plan) p.spawned = true; },
    // advance the simulation without rendering (fast-forward for tests)
    sim: (sec, dt) => { dt = dt || 1 / 30; for (let x = 0; x < sec; x += dt) step(dt); },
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

  newRun();
  layout();
  requestAnimationFrame((n) => { lastNow = n; frame(n); });
})();
