/* f75 進水式 — 素の Canvas 2D のみ（外部画像・フォント・ライブラリなし） */
'use strict';
(function () {
  // ================================================================
  //  utils
  // ================================================================
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = t => t * t * (3 - 2 * t);
  const R = (a, b) => a + (b - a) * Math.random();
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function pl(pts, x) { // piecewise linear lookup
    if (x <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) {
      if (x <= pts[i][0]) { const a = pts[i - 1], b = pts[i]; return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); }
    }
    return pts[pts.length - 1][1];
  }
  function rrect(g, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  const QS = location.search;
  const DEBUG = /debug/.test(QS);
  const PROF = /prof/.test(QS);
  const PT = {}; let pLast = 0;
  function pmark(label) { ctx.getImageData(0, 0, 1, 1); const n = performance.now(); if (label) PT[label] = (PT[label] || 0) + (n - pLast); pLast = n; }

  // ================================================================
  //  world constants (world unit ≒ 0.13 m, y は下向き正、海面 y=0)
  // ================================================================
  const SLOPE = 0.13, SN = Math.sin(SLOPE), CS = Math.cos(SLOPE), TN = Math.tan(SLOPE);
  const XW = 980;                       // 船台上面が海面と交わる x
  const slipY = x => (x - XW) * TN;     // 船台(滑走路)上面
  const WAYS0 = 205, WAYS1 = 1330;      // 滑走路の範囲
  const GROUND = -20, QUAY = 830, HORIZON = -160;
  const CRADLE = 18;                    // 進水台(クレードル)の高さ
  const SHIP0X = 700;                   // 船(キール中央)の初期 x
  const CGY = -36;                      // 重心の局所 y
  const REFX = 640;                     // 視差の基準
  const CAM0X = 630, CAM0Y = -215;      // 開始時のカメラ
  const ZOOM_RES = 1.6;                 // 寄りの場面で使うスプライトの解像度倍率
  const WORLD_R = 3300;
  const POST = [266, -118];             // 支綱台
  const ANCHOR_L = [-401, -85];         // 支綱の船側の結び目(局所)
  const KUSU_L = [-439, -114];          // くす玉中心(局所)
  // 止め具（つっかい棒）: 船首側から ●→●●→●●● の順に外すのが正しい
  const PROPS = [
    { lx: -238, col: '#2f8de4', dk: '#1b5c9e' },
    { lx: -8, col: '#f5b800', dk: '#a87a00' },
    { lx: 212, col: '#3fb455', dk: '#257a36' },
  ];
  const PROP_TOP_LY = -36;              // つっかい棒が船体に当たる高さ(局所 y)
  const PIVOT_LX = -25;                 // 傾くときの支点(局所 x)
  const TILT_S = 0.055, TILT_B = -0.042; // 船尾下がり / 船首下がり
  const TRIM_K = 1600;                  // 傾き → 水上での重心ずれ
  const SLAP_V0 = 132;                  // 何もしないときの着水速度（基準）
  const STAMP_KEYS = ['great', 'good', 'meh', 'zoom', 'tiltS', 'tiltB', 'rope', 'axe', 'bottle', 'kusu', 'umbrella', 'wave', 'bath', 'gulls'];

  // ================================================================
  //  canvas / resize
  // ================================================================
  const cv = document.getElementById('c');
  const ctx = cv.getContext('2d', { alpha: false });
  let W = 0, H = 0, DPR = 1, Z0 = 1, cssW = 0, cssH = 0, quality = 1;
  let SP = null; // sprites

  function resize() {
    cssW = window.innerWidth; cssH = window.innerHeight;
    DPR = Math.min(window.devicePixelRatio || 1, 2) * quality;
    W = Math.max(1, Math.round(cssW * DPR)); H = Math.max(1, Math.round(cssH * DPR));
    cv.width = W; cv.height = H;
    cv.style.width = cssW + 'px'; cv.style.height = cssH + 'px';
    const aspect = cssW / cssH;
    const boxW = aspect >= 1.25 ? 1350 : aspect <= 0.8 ? 1140 : lerp(1140, 1350, (aspect - 0.8) / 0.45);
    Z0 = Math.min(W / boxW, H / 1000);
    buildSprites();
  }

  function makeSprite(x0, y0, x1, y1, scale, fn) {
    const maxDim = 4000;
    scale = Math.min(scale, maxDim / (x1 - x0), maxDim / (y1 - y0));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil((x1 - x0) * scale));
    c.height = Math.max(1, Math.ceil((y1 - y0) * scale));
    const g = c.getContext('2d');
    g.setTransform(scale, 0, 0, scale, -x0 * scale, -y0 * scale);
    g.lineJoin = 'round'; g.lineCap = 'round';
    fn(g, scale);
    return { c, x0, y0, w: x1 - x0, h: y1 - y0 };
  }
  const blit = (g, s) => g.drawImage(s.c, s.x0, s.y0, s.w, s.h);

  // ================================================================
  //  ship geometry (局所座標: キール中央が原点、船首が -x、上が -y)
  // ================================================================
  const HULL = new Path2D();
  HULL.moveTo(-414, -114);
  HULL.quadraticCurveTo(-360, -112.5, -300, -111);
  HULL.lineTo(-294, -96);
  HULL.lineTo(238, -96);
  HULL.lineTo(244, -104);
  HULL.lineTo(402, -104);
  HULL.lineTo(399, -66);
  HULL.quadraticCurveTo(388, -46, 352, -41);
  HULL.lineTo(320, -37);
  HULL.quadraticCurveTo(303, -33, 299, -20);
  HULL.quadraticCurveTo(294, -1, 274, 0);
  HULL.lineTo(-318, 0);
  HULL.quadraticCurveTo(-356, 0, -378, -4);
  HULL.quadraticCurveTo(-404, -9, -409, -24);
  HULL.quadraticCurveTo(-411, -38, -398, -42);
  HULL.quadraticCurveTo(-387, -45, -387, -52);
  HULL.closePath();

  const BOW_POLY = [[-414, -114], [-387, -52], [-387, -45], [-398, -42], [-409, -30], [-409, -20], [-400, -9], [-378, -4], [-340, 0], [-330, 0], [-330, -114]];
  const BOW_EDGES = 8;

  const HATCH = [[-282, -198], [-178, -94], [-74, 10], [30, 114], [134, 218]];
  const CRANES = [-188, -84, 20, 124];

  // buoyancy stations
  const BOTP = [[-414, -114], [-409, -30], [-400, -10], [-378, -4], [-340, 0], [274, 0], [299, -20], [320, -37], [352, -41], [399, -66], [402, -104]];
  const TOPP = [[-414, -114], [-300, -111], [-294, -96], [238, -96], [244, -104], [402, -104]];
  const WIDP = [[-414, 0.1], [-392, 0.45], [-340, 0.82], [-280, 1], [220, 1], [300, 0.8], [360, 0.55], [402, 0.45]];
  const DXS = 12;
  const STX = [], STB = [], STH = [], STW = [];
  for (let x = -408; x <= 398; x += DXS) {
    const b = pl(BOTP, x), t = pl(TOPP, x);
    STX.push(x); STB.push(b); STH.push(Math.max(0, b - t)); STW.push(pl(WIDP, x));
  }
  const NST = STX.length;
  let SUMW = 0; for (let i = 0; i < NST; i++) SUMW += STW[i] * DXS;
  const CPX = []; for (let x = -300; x <= 250; x += 25) CPX.push(x);
  const NCP = CPX.length;

  // physics constants
  const G = 260, MU = 0.022;
  const T_DES = 34;
  // 喫水 T_DES で水平に浮くよう、重心 x を浮心に合わせる
  let VOL0 = 0, MX0 = 0;
  for (let i = 0; i < NST; i++) { const sub = clamp(T_DES + STB[i], 0, STH[i]); VOL0 += STW[i] * sub * DXS; MX0 += STW[i] * sub * DXS * STX[i]; }
  const CGX = MX0 / VOL0;
  const KB = G / VOL0;
  const CDY = 0.75 / SUMW;
  const CX1 = 0.10 / SUMW, CX2 = 0.0016 / SUMW;
  const KC = 45, CC = 2.2;
  const IZ = 780 * 780 / 12 * 0.9;

  // ================================================================
  //  state
  // ================================================================
  const S = {};
  const ship = { x: 0, y: 0, a: SLOPE, vx: 0, vy: 0, va: 0, c: CS, s: SN, held: true, onWays: true, sub: new Float32Array(NST), emit: new Float32Array(NST), slap: false, touched: false, freeT: -1, contacts: 0, press: new Float32Array(NCP), tilt: 0 };
  let PIV0 = [0, 0];                    // 傾きの支点（世界座標、傾く前）
  const cam = { x: 630, y: -215, z: 1, sx: 0, sy: 0, shake: 0 };

  // water heightfield along the launch plane
  const HF = { x0: QUAY, dx: 8, n: 0, h: null, v: null };
  HF.n = Math.ceil((WORLD_R - QUAY) / HF.dx) + 1;
  HF.h = new Float32Array(HF.n); HF.v = new Float32Array(HF.n);

  // particles etc.
  let blobs = [], jets = [], drops = [], mists = [], foams = [], rings = [], smokes = [], confetti = [], balloons = [], birds = [], timbers = [], glints = [], streamers = [], steams = [];
  const rope = { n: 18, px: new Float32Array(18), py: new Float32Array(18), qx: new Float32Array(18), qy: new Float32Array(18), seg: 0, cut: false, bottle: true, acc: 0 };
  let crowd = [], gulls = [], tugs = [];
  let ducks = [], perched = [], fallen = [], bubbles = [], fireworks = [], crowdWaves = [];

  function shipOrigin() { return L2W(0, 0); } // world position of local (0,0)
  function L2W(lx, ly) {
    const dx = lx - CGX, dy = ly - CGY;
    return [ship.x + dx * ship.c - dy * ship.s, ship.y + dx * ship.s + dy * ship.c];
  }
  function W2L(wx, wy) {
    const dx = wx - ship.x, dy = wy - ship.y;
    return [dx * ship.c + dy * ship.s + CGX, -dx * ship.s + dy * ship.c + CGY];
  }
  function setShipOrigin(ox, oy, a) {
    ship.a = a; ship.c = Math.cos(a); ship.s = Math.sin(a);
    ship.x = ox + CGX * ship.c - CGY * ship.s; ship.y = oy + CGX * ship.s + CGY * ship.c;
  }

  function resetState() {
    S.t = 0; S.phase = 'ready'; S.idle = 0; S.tCut = -1; S.ropeCutT = -1; S.tBreak = -1; S.kusuT = -1; S.tRelease = -1;
    S.cheer = 0; S.cheerTarget = 0; S.fade = 1; S.fadeOut = -1; S.calmT = -1; S.replay = 0; S.flash = 0;
    S.splashZoom = 0; S.axe = 0; S.hornT = -10; S.slideSnd = false; S.userTapped = false; S.slapT = 0;
    const sx = SHIP0X - CRADLE * SN;
    ship.tilt = 0;
    setShipOrigin(SHIP0X, slipY(sx) - CRADLE * CS, SLOPE);
    PIV0 = L2W(PIVOT_LX, CRADLE);
    ship.vx = ship.vy = ship.va = 0; ship.held = true; ship.onWays = true; ship.slap = false; ship.touched = false; ship.freeT = -1;
    ship.sub.fill(0); ship.emit.fill(0);
    HF.h.fill(0); HF.v.fill(0);
    blobs = []; jets = []; drops = []; mists = []; foams = []; rings = []; smokes = []; confetti = []; balloons = []; birds = []; timbers = []; glints = []; streamers = []; steams = [];
    ducks = []; perched = []; fallen = []; bubbles = []; fireworks = []; crowdWaves = [];
    timers.length = 0;
    // ---- 分岐用の状態 ----
    S.props = PROPS.map(p => {
      const top = L2W(p.lx, PROP_TOP_LY);
      const fx = top[0] + 64;
      return { state: 'in', ft: 0, fx, fy: slipY(fx) - 0.5, ang: 0, wob: 0 };
    });
    S.tiltTarget = 0; S.tilt0 = 0; S.trimD = 0; S.trim0 = 0; S.tiltSlid = 0;
    S.ropeFirst = false; S.cutPower = 1; S.soft = false; S.charge = -1; S.chargeLv = 0;
    S.axeStuck = 0; S.axeStuckT = -10; S.axeWob = 0;
    S.bottleArmed = false; S.bounceT = -10; S.bottleGood = false;
    S.kusuTaps = 0; S.kusuWob = 0; S.kusuEarly = false; S.kusuPeek = 0; S.kusuPeekT = -10; S.kusuZoomT = -10; S.kusuKind = (Math.random() * 3) | 0; S.emptyPopT = -1; S.bannerT = -1;
    S.seaE = 0; S.lastSeaT = -10; S.seaHold = null; S.wet = 0; S.umbT = -100; S.umbCrowd = false;
    S.rainbow = null; S.saluteT = -100; S.saluteDur = 0;
    S.pushN = 0; S.lastPushT = -10; S.pushFx = 0; S.brake = false; S.brakeUsed = false; S.bathT = 0; S.bath = false; S.squeakT = 0;
    S.zoom = false; S.fetched = false; S.chainSnap = false; S.towT = -10; S.far = false;
    S.grade = 0; S.slapV = 0; S.tags = {}; S.doneT = -1; S.board = null;
    S.hornN = 0; S.hornLastT = -10; S.perchFly = -1;
    S.cheerOffT = -1; S.gullLand = null; S.wrongN = 0; S.autoNext = 0; S.waitT = -1; S.releaseAt = -1; S.fixFlash = 0;
    cam.x = cam0x(); cam.y = CAM0Y; cam.z = 1; cam.shake = 0;
    ropeInit();
    initGulls(); initTugs();
    Snd.stopSlide();
  }

  // ================================================================
  //  sprites
  // ================================================================
  function buildSprites() {
    const s = Z0;
    SP = {};
    SP.ship = makeSprite(-446, -224, 414, 8, s * ZOOM_RES, drawShipSprite);
    SP.shipR = makeSprite(-446, -224, 414, 8, s * 0.45, drawShipSprite);
    SP.cradle = makeSprite(-312, -2, 262, 20, s * ZOOM_RES, drawCradleSprite);
    SP.slip = makeSprite(150, -126, 1345, 140, s * ZOOM_RES, drawSlipwaySprite);
    SP.stand = makeSprite(60, -160, 300, -18, s * ZOOM_RES, drawStandSprite);
    SP.yard = makeSprite(-1500, -480, 1000, -18, s, drawYardSprite);
    SP.hills = makeSprite(-1600, -330, 2900, HORIZON + 3, s * 0.55, drawHillsSprite);
    SP.clouds = [0, 1, 2, 3].map(i => makeSprite(-230, -130, 230, 50, s * 0.5, g => drawCloud(g, i)));
    SP.blobs = [0, 1, 2].map(i => makeLumpSprite(i));
    SP.shade = makeShadeSprite();
    SP.sun = (() => { const n = 256, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d');
      const gr = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
      gr.addColorStop(0, 'rgba(255,253,235,0.95)'); gr.addColorStop(0.08, 'rgba(255,250,225,0.6)'); gr.addColorStop(0.35, 'rgba(255,245,220,0.15)'); gr.addColorStop(1, 'rgba(255,245,220,0)');
      g.fillStyle = gr; g.fillRect(0, 0, n, n); return c; })();
    SP.mist = makeBlobSprite(true);
    SP.crowd = [0, 1, 2].map(pose => buildCrowdSprite(pose));
    SP.tug = makeSprite(-46, -50, 46, 16, s, drawTugSprite);
  }

  function makeBlobSprite(soft) {
    const n = 96;
    const c = document.createElement('canvas'); c.width = c.height = n;
    const g = c.getContext('2d');
    if (soft) {
      const gr = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
      gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.5, 'rgba(250,252,255,0.45)'); gr.addColorStop(1, 'rgba(245,250,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, n, n);
    } else {
      // 白い塊（左上から光、右下にうっすら影）
      let gr = g.createRadialGradient(n * 0.5, n * 0.5, 0, n * 0.5, n * 0.5, n * 0.5);
      gr.addColorStop(0, 'rgba(236,242,246,1)'); gr.addColorStop(0.62, 'rgba(226,235,241,0.95)'); gr.addColorStop(0.85, 'rgba(220,230,238,0.5)'); gr.addColorStop(1, 'rgba(215,226,235,0)');
      g.fillStyle = gr; g.fillRect(0, 0, n, n);
      gr = g.createRadialGradient(n * 0.4, n * 0.36, 0, n * 0.4, n * 0.36, n * 0.42);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.7, 'rgba(255,255,255,0.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, n, n);
    }
    return c;
  }

  function makeLumpSprite(i) {
    // 粒状の飛沫テクスチャ（中心は濃く、縁はまだら）
    const n = 128;
    const c = document.createElement('canvas'); c.width = c.height = n;
    const g = c.getContext('2d');
    const r = rng(300 + i * 31);
    let gr = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n * 0.34);
    gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, n, n);
    for (let k = 0; k < 170; k++) {
      const a = r() * TAU;
      const d = Math.abs((r() + r() + r()) / 3 - 0.5) * 2 * n * 0.44;
      const x = n / 2 + Math.cos(a) * d * (1 + (r() - 0.5) * 0.3), y = n / 2 + Math.sin(a) * d;
      const f = 1 - d / (n * 0.46);
      const rad = f * (1.5 + r() * 7) + 0.8;
      g.fillStyle = `rgba(255,255,255,${(0.3 + 0.65 * f).toFixed(2)})`;
      g.beginPath(); g.arc(x, y, rad, 0, TAU); g.fill();
    }
    return c;
  }
  function makeShadeSprite() {
    const n = 64;
    const c = document.createElement('canvas'); c.width = c.height = n;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
    gr.addColorStop(0, 'rgba(118,142,162,0.6)'); gr.addColorStop(0.6, 'rgba(130,152,170,0.35)'); gr.addColorStop(1, 'rgba(140,160,178,0)');
    g.fillStyle = gr; g.fillRect(0, 0, n, n);
    return c;
  }

  // ---------------- ship ----------------
  function drawCrane(g, xc) {
    // 台座
    let gr = g.createLinearGradient(xc - 6, 0, xc + 6, 0);
    gr.addColorStop(0, '#f6f1df'); gr.addColorStop(1, '#c9c2a8');
    g.fillStyle = gr; g.fillRect(xc - 5, -130, 10, 36);
    // ハウス
    gr = g.createLinearGradient(0, -148, 0, -128);
    gr.addColorStop(0, '#f8f4e6'); gr.addColorStop(1, '#d6cfb4');
    g.fillStyle = gr; g.beginPath(); rrect(g, xc - 12, -148, 24, 19, 2); g.fill();
    g.fillStyle = '#2a3a4a'; g.fillRect(xc - 11, -144, 6, 5);
    g.fillStyle = 'rgba(160,200,230,0.6)'; g.fillRect(xc - 10.5, -143.5, 2, 2);
    // Aフレーム
    g.strokeStyle = '#d9d2b8'; g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(xc + 4, -148); g.lineTo(xc + 8, -160); g.lineTo(xc + 11, -148); g.stroke();
    // ジブ（船首側に倒して格納）
    g.fillStyle = '#ece4c4';
    g.beginPath(); g.moveTo(xc - 6, -134); g.lineTo(xc - 6, -140); g.lineTo(xc - 92, -131); g.lineTo(xc - 92, -128); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(120,110,80,0.6)'; g.lineWidth = 0.6;
    g.beginPath();
    for (let k = 0; k < 9; k++) { const x = xc - 10 - k * 9; g.moveTo(x, -138.5 + k * 0.95); g.lineTo(x - 4.5, -130); }
    g.stroke();
    g.strokeStyle = '#6b6248'; g.lineWidth = 0.5;
    g.beginPath(); g.moveTo(xc + 8, -160); g.lineTo(xc - 90, -131); g.stroke();
    // フック
    g.strokeStyle = '#444'; g.lineWidth = 0.6;
    g.beginPath(); g.moveTo(xc - 90, -129); g.lineTo(xc - 90, -122); g.stroke();
    g.fillStyle = '#e8b400'; g.fillRect(xc - 92, -123, 4, 3);
  }

  function drawShipSprite(g) {
    // ---- 甲板上の構造物（船体より先に描く） ----
    // ハッチカバー
    for (const [a, b] of HATCH) {
      const gr = g.createLinearGradient(0, -115, 0, -96);
      gr.addColorStop(0, '#a65543'); gr.addColorStop(0.2, '#8a3f30'); gr.addColorStop(1, '#5a281e');
      g.fillStyle = gr; g.beginPath(); rrect(g, a, -115, b - a, 21, 3); g.fill();
      g.strokeStyle = 'rgba(40,10,5,0.35)'; g.lineWidth = 0.6;
      g.beginPath(); for (let x = a + 6; x < b - 3; x += 6) { g.moveTo(x, -113); g.lineTo(x, -97); } g.stroke();
      g.fillStyle = 'rgba(255,215,190,0.35)'; g.fillRect(a + 2, -114.5, b - a - 4, 1.1);
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect((a + b) / 2 - 0.4, -115, 0.8, 19);
    }
    // デッキクレーン
    for (const xc of CRANES) drawCrane(g, xc);

    // 船首楼のマスト
    g.fillStyle = '#e9ecee'; g.fillRect(-352, -182, 2.6, 70);
    g.fillRect(-358, -170, 14, 1.6);
    g.fillStyle = '#f5d76e'; g.beginPath(); g.arc(-350.7, -184, 1.6, 0, TAU); g.fill();
    // 船首旗竿
    g.strokeStyle = '#ddd'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(-413, -114); g.lineTo(-417, -142); g.stroke();
    // くす玉の腕木
    g.strokeStyle = '#8a6a3a'; g.lineWidth = 2; g.beginPath(); g.moveTo(-406, -134); g.lineTo(-442, -137); g.stroke();
    g.strokeStyle = '#999'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(-417, -142); g.lineTo(-441, -137); g.stroke();

    // ---- 居住区（上部構造） ----
    const sx0 = 250, sx1 = 350;
    const tiers = [[-117, -104], [-130, -117], [-143, -130], [-156, -143], [-169, -156]];
    for (let i = 0; i < tiers.length; i++) {
      const [t, b] = tiers[i];
      const gr = g.createLinearGradient(0, t, 0, b);
      gr.addColorStop(0, '#fbfcfc'); gr.addColorStop(0.8, '#e9edef'); gr.addColorStop(1, '#c9d1d7');
      g.fillStyle = gr; g.fillRect(sx0, t, sx1 - sx0, b - t);
      // 窓
      g.fillStyle = '#2b3f55';
      for (let x = sx0 + 7; x < sx1 - 6; x += 9.5) g.fillRect(x, t + 4.5, 4.2, 4.2);
      g.fillStyle = 'rgba(170,210,235,0.55)';
      for (let x = sx0 + 7; x < sx1 - 6; x += 9.5) g.fillRect(x, t + 4.5, 4.2, 1.2);
      // デッキの縁
      g.fillStyle = 'rgba(90,100,110,0.45)'; g.fillRect(sx0 - 3, t - 0.8, sx1 - sx0 + 6, 1.3);
      g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 0.5;
      g.beginPath(); g.moveTo(sx0 - 3, t - 4); g.lineTo(sx1 + 3, t - 4); g.stroke();
    }
    // 右端の陰影（立体感）
    let gr = g.createLinearGradient(sx1 - 14, 0, sx1, 0);
    gr.addColorStop(0, 'rgba(120,135,150,0)'); gr.addColorStop(1, 'rgba(120,135,150,0.35)');
    g.fillStyle = gr; g.fillRect(sx1 - 14, -169, 14, 65);
    // 船橋
    gr = g.createLinearGradient(0, -185, 0, -169);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#dbe1e5');
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(sx0 - 8, -169); g.lineTo(sx0 - 6, -185); g.lineTo(sx1 + 6, -185); g.lineTo(sx1 + 6, -169); g.closePath(); g.fill();
    g.fillStyle = '#1c2a3a'; g.beginPath(); g.moveTo(sx0 - 6.6, -180); g.lineTo(sx0 - 6, -182.5); g.lineTo(sx1 + 4, -182.5); g.lineTo(sx1 + 4, -177); g.lineTo(sx0 - 7, -177); g.closePath(); g.fill();
    g.fillStyle = 'rgba(150,200,235,0.5)'; g.fillRect(sx0 - 5, -182, sx1 - sx0 + 8, 1.4);
    g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 0.5;
    g.beginPath(); for (let x = sx0 - 2; x < sx1 + 4; x += 7) { g.moveTo(x, -182.5); g.lineTo(x, -177); } g.stroke();
    g.fillStyle = '#9aa5ad'; g.fillRect(sx0 - 8, -186.5, sx1 - sx0 + 15, 1.6);
    // レーダーマスト
    g.fillStyle = '#eef0f1'; g.fillRect(290, -214, 2.4, 29);
    g.fillRect(283, -204, 16, 1.6);
    g.fillStyle = '#222'; g.fillRect(279, -212, 24, 1.8);
    g.fillStyle = '#f5d76e'; g.beginPath(); g.arc(291.2, -216, 1.5, 0, TAU); g.fill();
    // 煙突
    gr = g.createLinearGradient(318, 0, 352, 0);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#cdd5da');
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(319, -169); g.lineTo(323, -206); g.lineTo(349, -207); g.lineTo(353, -169); g.closePath(); g.fill();
    g.save(); g.beginPath(); g.moveTo(319, -169); g.lineTo(323, -206); g.lineTo(349, -207); g.lineTo(353, -169); g.closePath(); g.clip();
    g.fillStyle = '#1f5fa8'; g.fillRect(315, -195, 42, 8);
    g.fillStyle = '#d0262e'; g.fillRect(315, -192.2, 42, 2.4);
    g.fillStyle = '#202326'; g.fillRect(315, -208, 42, 5);
    g.restore();
    g.fillStyle = '#3a3d40'; g.fillRect(329, -212, 4, 6); g.fillRect(337, -210.5, 4, 4.5);
    // 自由降下式救命艇
    g.save(); g.translate(380, -116); g.rotate(0.28);
    g.strokeStyle = '#6a737a'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(-18, 7); g.lineTo(18, 7); g.moveTo(-14, 7); g.lineTo(-10, 14); g.moveTo(12, 7); g.lineTo(10, 12); g.stroke();
    gr = g.createLinearGradient(0, -6, 0, 6);
    gr.addColorStop(0, '#ff9a3c'); gr.addColorStop(1, '#d9600e');
    g.fillStyle = gr; g.beginPath(); rrect(g, -18, -5, 36, 11, 5); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.55)'; g.fillRect(-12, -3.5, 22, 1.2);
    g.fillStyle = '#334'; for (let k = 0; k < 4; k++) g.fillRect(-9 + k * 5, -1, 2.2, 2);
    g.restore();
    // 救命いかだ
    g.fillStyle = '#f1f1ee';
    for (const x of [262, 276, 290]) { g.beginPath(); g.ellipse(x, -108.5, 4.5, 3, 0, 0, TAU); g.fill(); }
    // 船尾旗竿
    g.strokeStyle = '#ddd'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(401, -104); g.lineTo(405, -138); g.stroke();

    // ---- 手すり ----
    g.strokeStyle = 'rgba(245,248,250,0.85)'; g.lineWidth = 0.55;
    g.beginPath();
    g.moveTo(-412, -121); g.lineTo(-300, -118.5);
    g.moveTo(-294, -103); g.lineTo(238, -103);
    g.moveTo(244, -111); g.lineTo(400, -111);
    for (let x = -405; x < -300; x += 9) { const y = -114 + (x + 414) * 0.026; g.moveTo(x, y); g.lineTo(x, y - 7); }
    for (let x = -290; x < 238; x += 10) { g.moveTo(x, -96); g.lineTo(x, -103); }
    for (let x = 248; x < 400; x += 10) { g.moveTo(x, -104); g.lineTo(x, -111); }
    g.stroke();

    // ---- プロペラと舵 ----
    gr = g.createLinearGradient(300, -40, 330, 0);
    gr.addColorStop(0, '#e9c27a'); gr.addColorStop(1, '#9a6c2c');
    g.fillStyle = gr;
    g.beginPath(); g.ellipse(311, -30, 4.5, 11, 0.15, 0, TAU); g.fill();
    g.beginPath(); g.ellipse(310, -10, 4.5, 10, -0.15, 0, TAU); g.fill();
    g.beginPath(); g.ellipse(313, -20, 3, 6, 0, 0, TAU); g.fill();
    g.fillStyle = '#7a5520'; g.beginPath(); g.ellipse(306, -20, 5, 4, 0, 0, TAU); g.fill();
    gr = g.createLinearGradient(334, 0, 376, 0);
    gr.addColorStop(0, '#8e3a2c'); gr.addColorStop(1, '#6a2a20');
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(330, -40); g.lineTo(370, -42); g.lineTo(374, -6); g.quadraticCurveTo(352, -2, 334, -6); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 0.6; g.beginPath(); g.moveTo(334, -24); g.lineTo(372, -24); g.stroke();

    // ---- 船体 ----
    gr = g.createLinearGradient(0, -115, 0, 0);
    gr.addColorStop(0, '#34537a'); gr.addColorStop(0.18, '#263f5f'); gr.addColorStop(0.5, '#1b2f49'); gr.addColorStop(1, '#14233a');
    g.fillStyle = gr; g.fill(HULL);
    g.save(); g.clip(HULL);
    // 船底塗装（赤）
    gr = g.createLinearGradient(0, -50, 0, 2);
    gr.addColorStop(0, '#b4442f'); gr.addColorStop(0.5, '#9a3626'); gr.addColorStop(1, '#6d241a');
    g.fillStyle = gr; g.fillRect(-430, -50, 840, 60);
    g.fillStyle = '#17181c'; g.fillRect(-430, -54, 840, 4.2);
    // 外板の継ぎ目
    g.strokeStyle = 'rgba(0,0,0,0.16)'; g.lineWidth = 0.5;
    g.beginPath();
    for (let x = -400; x < 400; x += 26) { g.moveTo(x, -114); g.lineTo(x, 0); }
    g.moveTo(-430, -78); g.lineTo(410, -78);
    g.moveTo(-430, -30); g.lineTo(410, -30);
    g.moveTo(-430, -14); g.lineTo(410, -14);
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.05)'; g.lineWidth = 0.5;
    g.beginPath(); for (let x = -399; x < 400; x += 26) { g.moveTo(x, -114); g.lineTo(x, 0); } g.stroke();
    // 両端の丸み陰影
    gr = g.createLinearGradient(-414, 0, -350, 0);
    gr.addColorStop(0, 'rgba(0,0,0,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(-430, -120, 80, 125);
    gr = g.createLinearGradient(340, 0, 402, 0);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.3)');
    g.fillStyle = gr; g.fillRect(340, -120, 70, 125);
    // ビルジ部の陰
    gr = g.createLinearGradient(0, -22, 0, 0);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.35)');
    g.fillStyle = gr; g.fillRect(-430, -22, 840, 24);
    // バルバスバウのハイライト
    gr = g.createRadialGradient(-398, -30, 1, -398, -26, 14);
    gr.addColorStop(0, 'rgba(255,190,160,0.35)'); gr.addColorStop(1, 'rgba(255,190,160,0)');
    g.fillStyle = gr; g.fillRect(-415, -45, 30, 40);
    // 喫水標（目盛り）
    g.fillStyle = 'rgba(255,255,255,0.85)';
    for (let y = -8; y > -70; y -= 6) { const x = -389 - (-52 - y) * 0.0; const xs = y < -52 ? -387 - (-(y + 52)) * 0.43 : -388; g.fillRect(xs + 3, y, (y % 12 === 0) ? 4 : 2.5, 0.9); }
    for (let y = -8; y > -60; y -= 6) g.fillRect(290, y, (y % 12 === 0) ? 4 : 2.5, 0.9);
    g.restore();
    // 舷縁のハイライト
    g.strokeStyle = 'rgba(160,190,220,0.7)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(-413, -113.4); g.quadraticCurveTo(-360, -112, -300, -110.4); g.moveTo(-293, -95.4); g.lineTo(238, -95.4); g.moveTo(245, -103.4); g.lineTo(401, -103.4); g.stroke();
    // 錨
    g.fillStyle = '#0d1522'; g.beginPath(); g.ellipse(-381, -92, 9, 6, -0.3, 0, TAU); g.fill();
    g.fillStyle = '#4a4f55';
    g.fillRect(-382.5, -94, 3, 10);
    g.beginPath(); g.moveTo(-388, -85); g.quadraticCurveTo(-381, -80, -374, -85); g.lineTo(-376, -83); g.quadraticCurveTo(-381, -82, -386, -83); g.closePath(); g.fill();
    // バウスラスター表示 / 満載喫水線マーク
    g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 0.8;
    g.beginPath(); g.arc(-360, -66, 4.2, 0, TAU); g.moveTo(-363, -69); g.lineTo(-357, -63); g.moveTo(-357, -69); g.lineTo(-363, -63); g.stroke();
    g.beginPath(); g.arc(0, -66, 5, 0, TAU); g.moveTo(-8, -66); g.lineTo(8, -66); g.moveTo(10, -76); g.lineTo(10, -58); g.moveTo(10, -72); g.lineTo(16, -72); g.moveTo(10, -66); g.lineTo(16, -66); g.stroke();
  }

  function drawCradleSprite(g) {
    // 滑走台（スライディングウェイ）
    let gr = g.createLinearGradient(0, 7, 0, 18);
    gr.addColorStop(0, '#a8784a'); gr.addColorStop(1, '#6e4626');
    g.fillStyle = gr; g.fillRect(-306, 7, 562, 11);
    g.strokeStyle = 'rgba(60,35,15,0.5)'; g.lineWidth = 0.5;
    g.beginPath(); for (let x = -300; x < 256; x += 30) { g.moveTo(x, 7); g.lineTo(x, 18); } g.moveTo(-306, 12.5); g.lineTo(256, 12.5); g.stroke();
    // かませ木
    g.fillStyle = '#c4935e';
    for (let x = -298; x < 250; x += 19) g.fillRect(x, 0, 11, 7);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    for (let x = -298; x < 250; x += 19) g.fillRect(x + 9, 0, 2, 7);
    // 前部ポペット
    g.fillStyle = '#9c6c40';
    g.beginPath(); g.moveTo(-306, 7); g.lineTo(-306, -2); g.lineTo(-296, 0); g.lineTo(-290, 7); g.closePath(); g.fill();
    // 鎖
    g.strokeStyle = '#555'; g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(-306, 14); g.lineTo(-312, 16); g.stroke();
  }

  // ---------------- slipway / land ----------------
  function drawSlipwaySprite(g) {
    const xa = 205, xq = QUAY, xe = WAYS1 + 10;
    // 台の下の地面の影
    let gr = g.createLinearGradient(0, GROUND - 6, 0, GROUND + 2);
    gr.addColorStop(0, 'rgba(40,40,40,0)'); gr.addColorStop(1, 'rgba(40,40,40,0.28)');
    g.fillStyle = gr; g.fillRect(xa - 30, GROUND - 6, xq - xa + 30, 8);
    // 奥側の橋脚（暗め）
    for (let x = xa + 48; x < xq - 10; x += 56) {
      const yt = slipY(x) + 16;
      g.fillStyle = '#8e8b84'; g.fillRect(x + 14, yt, 9, GROUND - yt + 1);
    }
    // 筋交い
    g.strokeStyle = 'rgba(95,92,86,0.9)'; g.lineWidth = 2.2;
    g.beginPath();
    for (let x = xa + 20; x < xq - 60; x += 56) {
      const x2 = x + 56, y1 = slipY(x) + 18, y2 = slipY(x2) + 18;
      if (y1 > GROUND - 14) continue;
      g.moveTo(x + 6, y1 + 4); g.lineTo(x2 - 6, Math.min(GROUND - 4, y1 + (GROUND - y1) * 0.85));
      g.moveTo(x2 - 6, y2 + 4); g.lineTo(x + 6, Math.min(GROUND - 4, y2 + (GROUND - y2) * 0.85));
    }
    g.stroke();
    // 手前の橋脚
    for (let x = xa + 20; x < xq - 10; x += 56) {
      const yt = slipY(x) + 16;
      if (yt > GROUND - 2) continue;
      gr = g.createLinearGradient(x - 7, 0, x + 7, 0);
      gr.addColorStop(0, '#d2cfc6'); gr.addColorStop(0.5, '#bcb9b0'); gr.addColorStop(1, '#93908a');
      g.fillStyle = gr; g.fillRect(x - 7, yt, 14, GROUND - yt + 1);
      g.fillStyle = 'rgba(60,55,50,0.25)'; g.fillRect(x - 7, GROUND - 6, 14, 6);
      g.fillStyle = '#d9d6cd'; g.fillRect(x - 9, yt, 18, 3);
    }
    // 頭部の橋台（いちばん高いところ）
    const yh = slipY(xa);
    gr = g.createLinearGradient(xa - 26, 0, xa + 10, 0);
    gr.addColorStop(0, '#a9a69d'); gr.addColorStop(0.6, '#c9c6bd'); gr.addColorStop(1, '#b3b0a7');
    g.fillStyle = gr; g.fillRect(xa - 24, yh + 2, 34, GROUND - yh - 1);
    g.strokeStyle = 'rgba(70,65,60,0.3)'; g.lineWidth = 0.7;
    g.beginPath(); for (let y = yh + 14; y < GROUND; y += 14) { g.moveTo(xa - 24, y); g.lineTo(xa + 10, y); } g.stroke();
    // 床版（斜めの台）
    gr = g.createLinearGradient(0, -110, 0, 0);
    gr.addColorStop(0, '#d8d5cc'); gr.addColorStop(1, '#bfbcb3');
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(xa - 24, yh + 2); g.lineTo(xe, slipY(xe) + 4); g.lineTo(xe, slipY(xe) + 16); g.lineTo(xa - 24, yh + 16); g.closePath(); g.fill();
    // 床版の紅白幕（陸上部）
    const sw = 9;
    for (let x = xa - 24, k = 0; x < xq; x += sw, k++) {
      const y0 = slipY(x) + 5.5;
      g.fillStyle = k % 2 ? '#ffffff' : '#cc1530';
      g.beginPath(); g.moveTo(x, y0); g.lineTo(x + sw, y0 + sw * TN); g.lineTo(x + sw, y0 + sw * TN + 9); g.lineTo(x, y0 + 9); g.closePath(); g.fill();
    }
    g.strokeStyle = '#2b2f6a'; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(xa - 24, slipY(xa - 24) + 5.5); g.lineTo(xq, slipY(xq) + 5.5); g.stroke();
    // 桟橋部の杭
    for (let x = xq + 30; x < xe; x += 46) {
      const yt = slipY(x) + 16;
      gr = g.createLinearGradient(x - 4, 0, x + 4, 0);
      gr.addColorStop(0, '#77736b'); gr.addColorStop(1, '#4e4b46');
      g.fillStyle = gr; g.fillRect(x - 4, yt, 8, 140 - yt);
      g.fillStyle = 'rgba(40,55,45,0.55)'; g.fillRect(x - 4, -3, 8, 10);
    }
    // 滑走路の木（グランドウェイ）＋グリース
    g.fillStyle = '#7a5434';
    g.beginPath(); g.moveTo(WAYS0, slipY(WAYS0)); g.lineTo(xe, slipY(xe)); g.lineTo(xe, slipY(xe) + 4.2); g.lineTo(WAYS0, slipY(WAYS0) + 4.2); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(30,20,10,0.6)'; g.lineWidth = 0.7;
    g.beginPath(); g.moveTo(WAYS0, slipY(WAYS0) + 0.4); g.lineTo(xe, slipY(xe) + 0.4); g.stroke();
    g.strokeStyle = 'rgba(255,240,200,0.3)'; g.lineWidth = 0.5;
    g.beginPath(); g.moveTo(WAYS0, slipY(WAYS0) - 0.2); g.lineTo(xe, slipY(xe) - 0.2); g.stroke();
    // 頭部の手すり
    g.strokeStyle = '#e8e8e8'; g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(xa - 24, yh - 6); g.lineTo(xa - 2, yh - 3); for (let x = xa - 24; x <= xa; x += 8) { g.moveTo(x, yh + 2); g.lineTo(x, yh - 6 + (x - xa + 24) * 0.12); } g.stroke();
    // 岸壁の面
    g.fillStyle = '#7d7a72'; g.fillRect(xq - 2, GROUND, 4, 40);
    g.fillStyle = 'rgba(30,45,40,0.6)'; g.fillRect(xq - 2, -4, 4, 6);
  }

  function drawStandSprite(g) {
    const x0 = 132, x1 = 292, top = -106;
    // 紅白幕
    const sw = 8;
    for (let x = x0, k = 0; x < x1; x += sw, k++) {
      const gr = g.createLinearGradient(x, 0, x + sw, 0);
      if (k % 2 === 0) { gr.addColorStop(0, '#e8323f'); gr.addColorStop(0.5, '#c8102e'); gr.addColorStop(1, '#9c0c24'); }
      else { gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.5, '#f1f1ef'); gr.addColorStop(1, '#cfcfcc'); }
      g.fillStyle = gr; g.fillRect(x, top + 3, Math.min(sw, x1 - x), GROUND - top - 3);
    }
    // 幕の上縁
    g.fillStyle = '#2b2f6a'; g.fillRect(x0, top + 1.5, x1 - x0, 3);
    g.fillStyle = '#f0c040'; for (let x = x0 + 6; x < x1; x += 20) { g.beginPath(); g.arc(x, top + 4.5, 1.3, 0, TAU); g.fill(); }
    // 床
    g.fillStyle = '#7b5a3c'; g.fillRect(x0 - 2, top - 1, x1 - x0 + 4, 3);
    // 手すり
    g.strokeStyle = '#f2f2f2'; g.lineWidth = 0.9;
    g.beginPath(); g.moveTo(x0, top - 8); g.lineTo(x1, top - 8);
    for (let x = x0; x <= x1; x += 10) { g.moveTo(x, top - 1); g.lineTo(x, top - 8); }
    g.stroke();
    // テント（左側の来賓席）
    const tx0 = x0 - 2, tx1 = 240;
    g.strokeStyle = '#d7d7d7'; g.lineWidth = 1.4;
    g.beginPath(); for (const x of [tx0 + 3, (tx0 + tx1) / 2, tx1 - 2]) { g.moveTo(x, top); g.lineTo(x, top - 34); } g.stroke();
    let gr = g.createLinearGradient(0, top - 46, 0, top - 32);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#dcdcdc');
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(tx0 - 6, top - 34); g.lineTo((tx0 + tx1) / 2, top - 46); g.lineTo(tx1 + 6, top - 34); g.closePath(); g.fill();
    for (let x = tx0 - 6, k = 0; x < tx1 + 6; x += 6, k++) {
      g.fillStyle = k % 2 ? '#ffffff' : '#c8102e';
      g.beginPath(); g.moveTo(x, top - 34); g.lineTo(x + 6, top - 34); g.lineTo(x + 6, top - 30); g.quadraticCurveTo(x + 3, top - 28, x, top - 30); g.closePath(); g.fill();
    }
    // 階段
    g.strokeStyle = '#5f6a72'; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(x0 - 50, GROUND); g.lineTo(x0 - 2, top); g.moveTo(x0 - 44, GROUND); g.lineTo(x0 + 4, top);
    g.stroke();
    g.lineWidth = 0.9; g.beginPath();
    for (let k = 1; k < 16; k++) { const t = k / 16; g.moveTo(lerp(x0 - 50, x0 - 2, t), lerp(GROUND, top, t)); g.lineTo(lerp(x0 - 44, x0 + 4, t), lerp(GROUND, top, t)); }
    g.moveTo(x0 - 50, GROUND - 9); g.lineTo(x0 - 2, top - 9);
    g.stroke();
    // 支綱台
    const [px] = POST;
    g.fillStyle = '#5b3a1e'; g.fillRect(px - 5, top - 9, 10, 9);
    g.fillStyle = '#c8102e'; g.fillRect(px - 5, top - 7, 10, 2);
    g.fillStyle = '#fff'; g.fillRect(px - 5, top - 4.5, 10, 2);
  }

  // ---------------- background yard ----------------
  function latticeTower(g, x, yb, yt, w, colA, colB) {
    const bands = 10;
    for (let k = 0; k < bands; k++) {
      const y0 = lerp(yb, yt, k / bands), y1 = lerp(yb, yt, (k + 1) / bands);
      g.strokeStyle = k % 2 ? colA : colB; g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(x - w / 2, y0); g.lineTo(x - w / 2, y1); g.moveTo(x + w / 2, y0); g.lineTo(x + w / 2, y1); g.stroke();
      g.lineWidth = 0.6;
      g.beginPath(); g.moveTo(x - w / 2, y0); g.lineTo(x + w / 2, (y0 + y1) / 2); g.lineTo(x - w / 2, y1); g.stroke();
    }
  }
  function drawYardSprite(g) {
    // 奥の陸地
    let gr = g.createLinearGradient(0, HORIZON, 0, GROUND);
    gr.addColorStop(0, '#c7cbc5'); gr.addColorStop(1, '#a9a79e');
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(-1500, HORIZON); g.lineTo(745, HORIZON); g.lineTo(QUAY, GROUND); g.lineTo(-1500, GROUND); g.closePath(); g.fill();
    // 奥の岸線
    g.strokeStyle = 'rgba(90,100,100,0.5)'; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(745, HORIZON); g.lineTo(QUAY, GROUND); g.stroke();

    // 遠景の工場
    const bld = (x, yb, w, h, wall, roof, saw) => {
      const gr2 = g.createLinearGradient(0, yb - h, 0, yb);
      gr2.addColorStop(0, wall[0]); gr2.addColorStop(1, wall[1]);
      g.fillStyle = gr2; g.fillRect(x, yb - h, w, h);
      g.fillStyle = 'rgba(70,80,90,0.18)';
      for (let xx = x + 8; xx < x + w - 4; xx += 12) g.fillRect(xx, yb - h + 4, 1, h - 4);
      g.fillStyle = roof;
      if (saw) {
        const n = Math.max(3, Math.round(w / 60)), sw = w / n;
        g.beginPath(); g.moveTo(x, yb - h);
        for (let k = 0; k < n; k++) { g.lineTo(x + k * sw, yb - h - 14); g.lineTo(x + (k + 1) * sw, yb - h); }
        g.closePath(); g.fill();
        g.fillStyle = 'rgba(200,225,240,0.6)';
        for (let k = 0; k < n; k++) { g.beginPath(); g.moveTo(x + k * sw + 1, yb - h - 13); g.lineTo(x + k * sw + 1, yb - h - 1); g.lineTo(x + k * sw + 6, yb - h - 1); g.closePath(); g.fill(); }
      } else {
        g.fillRect(x - 2, yb - h - 4, w + 4, 5);
      }
      g.fillStyle = 'rgba(40,55,70,0.35)'; g.fillRect(x, yb - h * 0.42, w, 4);
    };
    bld(-1450, -150, 520, 70, ['#c6cdd3', '#b1b9c0'], '#8f99a2', true);
    bld(-860, -125, 560, 120, ['#dfe5e9', '#c5ccd1'], '#99a4ad', true);
    // 大扉
    g.fillStyle = '#8c97a0'; g.fillRect(-420, -110, 90, 85 - 90 + 90); g.fillStyle = 'rgba(0,0,0,0.12)';
    for (let y = -108; y < -20; y += 5) g.fillRect(-420, y, 90, 1);
    bld(-260, -110, 360, 92, ['#cbd6cf', '#b3c0b8'], '#8e9c94', false);
    bld(140, -140, 300, 70, ['#c9d0d6', '#b6bec5'], '#909aa3', true);
    // 事務所棟
    g.fillStyle = '#e9e7e1'; g.fillRect(-1250, -80, 210, 58);
    g.fillStyle = '#5a7088';
    for (let r2 = 0; r2 < 4; r2++) for (let c2 = 0; c2 < 14; c2++) g.fillRect(-1243 + c2 * 14.5, -74 + r2 * 13, 9, 6);
    // 木々
    const rt = rng(5);
    for (let i = 0; i < 26; i++) {
      const x = -1400 + rt() * 1300, y = -24 - rt() * 8, rr = 7 + rt() * 9;
      g.fillStyle = ['#4d7a4a', '#5c8a52', '#3f6b40'][i % 3];
      g.beginPath(); g.arc(x, y - rr, rr, 0, TAU); g.arc(x + rr * 0.8, y - rr * 0.7, rr * 0.75, 0, TAU); g.fill();
    }

    // ゴライアスクレーン（門型クレーン）
    const gx0 = 360, gx1 = 740, gb = -150, gt = -372;
    g.fillStyle = '#eef1f3';
    for (const lx of [gx0, gx1]) {
      g.beginPath(); g.moveTo(lx - 18, gb); g.lineTo(lx - 6, gt + 20); g.lineTo(lx + 6, gt + 20); g.lineTo(lx + 18, gb); g.lineTo(lx + 11, gb); g.lineTo(lx, gt + 40); g.lineTo(lx - 11, gb); g.closePath(); g.fill();
      g.fillStyle = 'rgba(120,130,140,0.25)'; g.fillRect(lx + 2, gt + 22, 4, gb - gt - 22); g.fillStyle = '#eef1f3';
    }
    gr = g.createLinearGradient(0, gt, 0, gt + 22);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#cfd6db');
    g.fillStyle = gr; g.fillRect(gx0 - 40, gt, gx1 - gx0 + 80, 22);
    g.fillStyle = '#d23a2a'; g.fillRect(gx0 - 40, gt, gx1 - gx0 + 80, 4);
    g.fillStyle = '#c83a2a'; g.fillRect(500, gt + 22, 46, 12);
    g.strokeStyle = '#555'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(515, gt + 34); g.lineTo(515, gt + 120); g.moveTo(531, gt + 34); g.lineTo(531, gt + 120); g.stroke();
    g.fillStyle = '#e0a020'; g.fillRect(510, gt + 118, 26, 6);

    // ジブクレーン
    const jib = (x, yb, yt, ang, len, flip) => {
      latticeTower(g, x, yb, yt, 12, '#d8372a', '#f3f3f1');
      g.fillStyle = '#e9ecee'; g.fillRect(x - 14, yt - 16, 28, 16);
      g.fillStyle = '#2b3b4c'; g.fillRect(x - 12 * flip - (flip > 0 ? 0 : 6), yt - 13, 6, 6);
      const ex = x + Math.cos(ang) * len * flip, ey = yt - 8 - Math.sin(ang) * len;
      g.strokeStyle = '#d8372a'; g.lineWidth = 2.2;
      g.beginPath(); g.moveTo(x, yt - 6); g.lineTo(ex, ey); g.moveTo(x, yt - 12); g.lineTo(ex, ey); g.stroke();
      g.strokeStyle = 'rgba(240,240,240,0.8)'; g.lineWidth = 0.6;
      g.beginPath();
      for (let k = 1; k < 14; k++) { const t = k / 14; g.moveTo(lerp(x, ex, t), lerp(yt - 6, ey, t)); g.lineTo(lerp(x, ex, t + 0.035), lerp(yt - 12, ey, t + 0.035)); }
      g.stroke();
      g.strokeStyle = '#444'; g.lineWidth = 0.6;
      g.beginPath(); g.moveTo(x, yt - 30); g.lineTo(ex, ey); g.moveTo(ex, ey); g.lineTo(ex, ey + 60); g.stroke();
      g.fillStyle = '#444'; g.fillRect(x - 1, yt - 30, 2, 14);
    };
    jib(-40, -40, -300, 0.62, 230, 1);
    jib(770, -100, -330, 0.5, 210, -1);

    // 照明塔
    g.strokeStyle = '#7c868e'; g.lineWidth = 1.4;
    g.beginPath(); for (const x of [-560, 60, 620]) { g.moveTo(x, -22); g.lineTo(x, -150); } g.stroke();
    g.fillStyle = '#9aa4ab'; for (const x of [-560, 60, 620]) g.fillRect(x - 6, -156, 12, 6);
    // 旗竿
    g.strokeStyle = '#ddd'; g.lineWidth = 1;
    g.beginPath(); for (const x of [40, 70, 100]) { g.moveTo(x, -22); g.lineTo(x, -110); } g.stroke();
    const flagCols = [['#1f5fa8', '#ffffff'], ['#ffffff', '#c8102e'], ['#0d8a5a', '#ffffff']];
    [40, 70, 100].forEach((x, i) => {
      g.fillStyle = flagCols[i][0]; g.fillRect(x, -110, 20, 13);
      g.fillStyle = flagCols[i][1];
      if (i === 1) { g.beginPath(); g.arc(x + 10, -103.5, 4, 0, TAU); g.fill(); } else g.fillRect(x, -105, 20, 3);
    });
    // かすみ
    gr = g.createLinearGradient(0, -480, 0, HORIZON + 40);
    gr.addColorStop(0, 'rgba(200,220,235,0.0)'); gr.addColorStop(1, 'rgba(200,220,235,0.22)');
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = gr; g.fillRect(-1500, -480, 2500, HORIZON + 520);
    g.globalCompositeOperation = 'source-over';
  }

  function drawHillsSprite(g) {
    const x0 = -1600, x1 = 2900;
    const ridge = (base, amp, seed, col, step) => {
      g.beginPath(); g.moveTo(x0, HORIZON + 3);
      for (let x = x0; x <= x1; x += step) {
        const y = base - amp * (0.55 + 0.45 * Math.sin(x * 0.0019 + seed)) * (0.65 + 0.35 * Math.sin(x * 0.0051 + seed * 2.1)) - 9 * Math.sin(x * 0.017 + seed * 3.7) - 4 * Math.sin(x * 0.041 + seed);
        g.lineTo(x, y);
      }
      g.lineTo(x1, HORIZON + 3); g.closePath(); g.fillStyle = col; g.fill();
    };
    ridge(HORIZON - 20, 150, 1.3, '#a9bccb', 12);
    ridge(HORIZON - 6, 95, 4.1, '#8fa8b4', 8);
    ridge(HORIZON + 2, 40, 7.7, '#7f9ca2', 6);
    // 町並み
    const r = rng(3);
    const cols = ['#e5e8e8', '#cdd4d8', '#efece4', '#b9c5cd', '#d9dcd2'];
    for (let x = x0; x < x1; x += 3 + r() * 9) {
      if (Math.sin(x * 0.004) < -0.3) continue;
      const h = 2 + r() * 7, w = 3 + r() * 7;
      g.fillStyle = cols[(r() * cols.length) | 0];
      g.fillRect(x, HORIZON + 2 - h, w, h);
    }
    // 遠くの橋
    g.strokeStyle = 'rgba(235,240,245,0.85)'; g.lineWidth = 1.2;
    const bx0 = 1500, bx1 = 2350, by = HORIZON - 8;
    g.beginPath(); g.moveTo(bx0, by); g.quadraticCurveTo((bx0 + bx1) / 2, by - 10, bx1, by); g.stroke();
    for (const px of [1780, 2070]) {
      g.lineWidth = 2; g.beginPath(); g.moveTo(px, HORIZON + 2); g.lineTo(px, by - 52); g.stroke();
      g.lineWidth = 0.5; g.beginPath();
      for (let k = 1; k <= 7; k++) { g.moveTo(px, by - 50 + k * 2); g.lineTo(px - k * 18, by - 3 + k * 0.1); g.moveTo(px, by - 50 + k * 2); g.lineTo(px + k * 18, by - 3); }
      g.stroke();
    }
    // かすみ
    const gr = g.createLinearGradient(0, -330, 0, HORIZON + 3);
    gr.addColorStop(0, 'rgba(220,235,245,0.1)'); gr.addColorStop(1, 'rgba(220,235,245,0.45)');
    g.fillStyle = gr; g.fillRect(x0, -330, x1 - x0, HORIZON + 333);
  }

  function drawCloud(g, i) {
    const r = rng(100 + i * 17);
    const puffs = [];
    const n = 9 + ((r() * 6) | 0);
    for (let k = 0; k < n; k++) {
      const t = k / (n - 1);
      const x = lerp(-120, 120, t) + (r() - 0.5) * 30;
      const rad = (28 + r() * 26) * (1 - Math.abs(t - 0.5) * 0.9);
      const y = 6 - rad * 0.6 - r() * 14;
      puffs.push([x, y, rad]);
    }
    for (let k = 0; k < 4; k++) puffs.push([(r() - 0.5) * 80, -40 - r() * 14, 22 + r() * 16]);
    // 影
    for (const [x, y, rad] of puffs) {
      const gr = g.createRadialGradient(x, y + rad * 0.35, 0, x, y + rad * 0.35, rad * 1.05);
      gr.addColorStop(0, 'rgba(170,185,205,0.55)'); gr.addColorStop(1, 'rgba(170,185,205,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y + rad * 0.35, rad * 1.05, 0, TAU); g.fill();
    }
    for (const [x, y, rad] of puffs) {
      const gr = g.createRadialGradient(x - rad * 0.25, y - rad * 0.3, 0, x, y, rad);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.6, 'rgba(250,252,255,0.85)'); gr.addColorStop(1, 'rgba(245,248,252,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, TAU); g.fill();
    }
  }

  function drawTugSprite(g) {
    // タグボート（局所: 喫水線 y=0）
    let gr = g.createLinearGradient(0, -12, 0, 14);
    gr.addColorStop(0, '#1d2a3a'); gr.addColorStop(1, '#0f1824');
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(-44, -12); g.lineTo(40, -14); g.quadraticCurveTo(46, -14, 44, -6); g.lineTo(38, 8); g.lineTo(-36, 8); g.quadraticCurveTo(-44, 0, -44, -12); g.closePath(); g.fill();
    g.fillStyle = '#a63a2a'; g.fillRect(-40, 2, 78, 6);
    g.fillStyle = '#e8e8e4'; g.fillRect(-44, -13.5, 88, 1.5);
    // 防舷材
    g.fillStyle = '#222'; for (let x = -38; x < 38; x += 9) { g.beginPath(); g.arc(x, -6, 2.4, 0, TAU); g.fill(); }
    // 上部構造
    gr = g.createLinearGradient(0, -34, 0, -14);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#d5dbe0');
    g.fillStyle = gr; g.fillRect(-14, -26, 30, 12); g.fillRect(-10, -36, 22, 10);
    g.fillStyle = '#263646'; for (let x = -8; x < 10; x += 5) g.fillRect(x, -33, 3.4, 3.5);
    g.fillStyle = '#d8a020'; g.fillRect(16, -32, 6, 18); g.fillStyle = '#222'; g.fillRect(16, -34, 6, 2.5);
    g.strokeStyle = '#ddd'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, -36); g.lineTo(0, -48); g.moveTo(-5, -44); g.lineTo(5, -44); g.stroke();
  }

  // ---------------- crowd ----------------
  function genCrowd() {
    const r = rng(42);
    const shirts = ['#e94b3c', '#f6f6f2', '#3a6fb7', '#f2c14e', '#5aa469', '#e98ab0', '#7c5cbf', '#2d3e50', '#ffffff', '#f08a2c', '#4aa3c9', '#c7d66d', '#d8d2c0', '#8a9aa8', '#b8384a'];
    const hairs = ['#1d1612', '#2a1e17', '#3b2a1e', '#151515', '#4a3a30', '#6a6a6a'];
    const rowsY = [24, 42, 62, 85, 111, 140, 173, 210, 252, 300, 355, 418, 490, 570];
    const out = [];
    for (const fy0 of rowsY) {
      const base = 19 + fy0 * 0.118;
      let x = -440 + r() * base * 0.4;
      const xmax = QUAY + (fy0 - GROUND) * 0.12 - base * 0.35;
      while (x < xmax) {
        const kid = r() < 0.13;
        const h = base * (kid ? 0.62 : 0.86 + r() * 0.24);
        if (r() > 0.06) {
          const p = {
            x, fy: fy0 + (r() - 0.5) * base * 0.25, h, kid,
            shirt: shirts[(r() * shirts.length) | 0], hair: hairs[(r() * (kid ? 4 : hairs.length)) | 0],
            hat: r() < 0.22 ? ['#f4f1e6', '#e8c547', '#d33', '#3a6fb7', '#ffffff'][(r() * 5) | 0] : null,
            flag: r() < 0.32, act: r() < 0.14 ? 3 : (r() * 3) | 0, ph: r(),
            balloon: kid && r() < 0.35 ? ['#e8323f', '#ffd23f', '#3fa7ff', '#ff8fb8'][(r() * 4) | 0] : null,
          };
          out.push(p);
          if (!kid && r() < 0.035) out.push({ ...p, x: x + (r() - 0.5) * 2, fy: p.fy - h * 0.8, h: h * 0.56, kid: true, shoulder: true, shirt: shirts[(r() * shirts.length) | 0], hair: hairs[0], hat: null, act: 0, flag: r() < 0.6, balloon: null });
        }
        x += base * (0.36 + r() * 0.16);
      }
    }
    out.sort((a, b) => (a.fy + (a.shoulder ? a.h * 1.5 : 0)) - (b.fy + (b.shoulder ? b.h * 1.5 : 0)));
    return out;
  }
  function buildCrowdSprite(pose) {
    const maxFy = CAM0Y + H / (2 * Z0) + 30 + (cssW < cssH ? 0 : 0);
    const list = crowd.filter(p => p.fy - p.h * 1.5 < maxFy);
    let minY = 1e9, maxY = -1e9;
    for (const p of list) { minY = Math.min(minY, p.fy - p.h * 1.55); maxY = Math.max(maxY, p.fy); }
    maxY = Math.min(maxY, maxFy + 10);
    return makeSprite(-450, minY - 2, QUAY + 90, maxY + 2, Z0, g => {
      for (const p of list) drawPersonBack(g, p, pose);
    });
  }
  function drawPersonBack(g, p, pose) {
    const { x, fy, h } = p;
    const skin = '#e0b48f';
    // 脚
    if (!p.shoulder) {
      g.fillStyle = p.kid ? '#3b4a66' : '#2f3540';
      g.fillRect(x - h * 0.11, fy - h * 0.46, h * 0.095, h * 0.46);
      g.fillRect(x + h * 0.015, fy - h * 0.46, h * 0.095, h * 0.46);
    }
    // 風船（子ども）
    if (p.balloon) {
      const bx = x + h * 0.32, by = fy - h * 1.55;
      g.strokeStyle = 'rgba(240,240,240,0.8)'; g.lineWidth = h * 0.012;
      g.beginPath(); g.moveTo(x + h * 0.2, fy - h * 0.5); g.lineTo(bx, by + h * 0.18); g.stroke();
      g.fillStyle = p.balloon; g.beginPath(); g.ellipse(bx, by, h * 0.15, h * 0.19, 0, 0, TAU); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.5)'; g.beginPath(); g.ellipse(bx - h * 0.05, by - h * 0.07, h * 0.03, h * 0.06, -0.4, 0, TAU); g.fill();
    }
    // 胴
    g.fillStyle = p.shirt;
    g.beginPath(); rrect(g, x - h * 0.175, fy - h * 0.85, h * 0.35, h * 0.43, h * 0.08); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.13)'; g.fillRect(x + h * 0.06, fy - h * 0.81, h * 0.1, h * 0.37);
    g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x - h * 0.16, fy - h * 0.83, h * 0.07, h * 0.3);
    // 首と頭（後ろ姿）
    g.fillStyle = skin; g.fillRect(x - h * 0.04, fy - h * 0.91, h * 0.08, h * 0.08);
    g.fillStyle = p.hair; g.beginPath(); g.arc(x, fy - h * 0.96, h * 0.105, 0, TAU); g.fill();
    g.fillStyle = skin; g.beginPath(); g.ellipse(x - h * 0.103, fy - h * 0.95, h * 0.022, h * 0.032, 0, 0, TAU); g.ellipse(x + h * 0.103, fy - h * 0.95, h * 0.022, h * 0.032, 0, 0, TAU); g.fill();
    if (p.hat) {
      g.fillStyle = p.hat;
      g.beginPath(); g.ellipse(x, fy - h * 1.0, h * 0.115, h * 0.075, 0, Math.PI, TAU); g.fill();
      g.fillRect(x - h * 0.15, fy - h * 1.005, h * 0.3, h * 0.028);
    }
    // 腕
    const sh = fy - h * 0.79;
    const arm = (side, ang, len1, len2, bend, holdFlag) => {
      // ang: 0=下, π=上（左右対称に side で反転）
      const sx = x + side * h * 0.16;
      const ex = sx + side * Math.sin(ang) * h * len1, ey = sh + Math.cos(ang) * h * len1;
      const a2 = ang + bend;
      const hx = ex + side * Math.sin(a2) * h * len2, hy = ey + Math.cos(a2) * h * len2;
      g.strokeStyle = p.shirt; g.lineWidth = h * 0.085;
      g.beginPath(); g.moveTo(sx, sh); g.lineTo(ex, ey); g.stroke();
      g.strokeStyle = skin; g.lineWidth = h * 0.065;
      g.beginPath(); g.moveTo(ex, ey); g.lineTo(hx, hy); g.stroke();
      if (holdFlag) {
        g.strokeStyle = '#6b5030'; g.lineWidth = h * 0.022;
        g.beginPath(); g.moveTo(hx, hy + h * 0.04); g.lineTo(hx, hy - h * 0.32); g.stroke();
        const lean = side * (pose === 1 ? 0.03 : -0.03) * h;
        g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(hx, hy - h * 0.32); g.lineTo(hx + h * 0.26, hy - h * 0.32 + lean); g.lineTo(hx + h * 0.26, hy - h * 0.15 + lean); g.lineTo(hx, hy - h * 0.15); g.closePath(); g.fill();
        g.fillStyle = '#d0102c'; g.beginPath(); g.arc(hx + h * 0.13, hy - h * 0.235 + lean * 0.5, h * 0.048, 0, TAU); g.fill();
      }
    };
    const act = pose === 0 ? 3 : p.act;
    const alt = (pose === 1) !== (p.ph > 0.5);
    if (act === 3) { arm(-1, 0.18, 0.2, 0.2, 0.02, false); arm(1, 0.18, 0.2, 0.2, 0.02, p.flag && pose === 0 && p.ph < 0.3); }
    else if (act === 0) { const a = alt ? 2.75 : 2.45; arm(-1, a, 0.22, 0.2, alt ? 0.15 : 0.35, false); arm(1, a, 0.22, 0.2, alt ? 0.15 : 0.35, p.flag); }
    else if (act === 1) { arm(-1, 0.2, 0.2, 0.2, 0.0, false); arm(1, alt ? 2.9 : 2.4, 0.22, 0.2, alt ? -0.1 : 0.45, p.flag); }
    else { const a = alt ? 1.9 : 2.2; arm(-1, a, 0.2, 0.17, alt ? 1.0 : 0.6, false); arm(1, a, 0.2, 0.17, alt ? 1.0 : 0.6, p.flag); }
  }

  // ================================================================
  //  init helpers
  // ================================================================
  function ropeAnchorW() { return L2W(ANCHOR_L[0], ANCHOR_L[1]); }
  function ropeInit() {
    const A = ropeAnchorW();
    const len = Math.hypot(POST[0] - A[0], POST[1] - A[1]) * 1.03;
    rope.seg = len / (rope.n - 1); rope.cut = false; rope.bottle = true; rope.acc = 0;
    for (let i = 0; i < rope.n; i++) {
      const t = i / (rope.n - 1);
      const x = lerp(A[0], POST[0], t), y = lerp(A[1], POST[1], t) + Math.sin(t * Math.PI) * 4;
      rope.px[i] = rope.qx[i] = x; rope.py[i] = rope.qy[i] = y;
    }
  }
  function initGulls() {
    gulls = [];
    for (let i = 0; i < 6; i++) gulls.push({ cx: R(300, 2400), cy: R(-520, -300), rx: R(60, 160), ry: R(15, 40), sp: R(0.15, 0.3) * (Math.random() < 0.5 ? -1 : 1), ph: R(0, TAU), s: R(0.8, 1.2) });
  }
  function initTugs() {
    tugs = [
      { x: 2350, tx: 2350, y: 34, s: 1.0, flip: -1, ph: 0 },
      { x: 2620, tx: 2620, y: 70, s: 1.15, flip: -1, ph: 1.7 },
    ];
  }

  // ================================================================
  //  water
  // ================================================================
  function hfAt(x) {
    const f = (x - HF.x0) / HF.dx;
    if (f <= 0) return HF.h[0];
    if (f >= HF.n - 1) return 0;
    const i = f | 0, t = f - i;
    return HF.h[i] * (1 - t) + HF.h[i + 1] * t;
  }
  function swell(x, t) { return 2.0 * Math.sin(t * 0.85 - x * 0.0042) + 1.3 * Math.sin(t * 1.27 + x * 0.0069 + 1.3); }
  function surfY(x) { return hfAt(x) + swell(x, S.t); }
  function waterForShip(x) { return hfAt(x) * 0.35 + swell(x, S.t); }
  function hfImpulse(x, dh, spread) {
    const i0 = Math.round((x - HF.x0) / HF.dx);
    const sp = spread || 2;
    for (let k = -sp; k <= sp; k++) {
      const i = i0 + k; if (i < 1 || i >= HF.n - 1) continue;
      HF.h[i] += dh * (1 - Math.abs(k) / (sp + 1)) / (sp + 1) * 1.0;
    }
  }
  function hfStep(dt) {
    const c2 = 150 * 150 / (HF.dx * HF.dx), h = HF.h, v = HF.v, n = HF.n;
    for (let i = 1; i < n - 1; i++) v[i] += c2 * (h[i - 1] + h[i + 1] - 2 * h[i]) * dt;
    const dv = Math.exp(-0.35 * dt), dh = Math.exp(-0.05 * dt);
    for (let i = 1; i < n - 1; i++) { v[i] *= dv; h[i] = (h[i] + v[i] * dt) * dh; }
    h[0] = h[1]; v[0] = v[1];
    h[n - 1] = h[n - 2] * 0.9; v[n - 1] = 0;
  }

  // ================================================================
  //  ship physics
  // ================================================================
  function shipStep(h) {
    if (ship.held) return;
    const c = Math.cos(ship.a), s = Math.sin(ship.a); ship.c = c; ship.s = s;
    let fx = 0, fy = G, tq = 0;
    for (let i = 0; i < NST; i++) {
      const lx = STX[i] - CGX, w = STW[i];
      const dy = STB[i] - CGY;
      const rx = lx * c - dy * s, ry = lx * s + dy * c;
      const wx = ship.x + rx, wy = ship.y + ry;
      const depth = wy - waterForShip(wx);
      let sub = 0;
      if (depth > 0) sub = Math.min(depth, STH[i]);
      const d = sub - ship.sub[i];
      if (d > 0) { ship.emit[i] += d * w; hfImpulse(wx, -d * w * 0.5, 2); }
      ship.sub[i] = sub;
      if (sub <= 0) continue;
      const pvx = ship.vx - ship.va * ry, pvy = ship.vy + ship.va * rx;
      const f = Math.min(1, sub / 10);
      const Fy = -KB * w * sub * DXS - CDY * w * DXS * f * pvy;
      const Fx = -(CX1 * pvx + CX2 * pvx * Math.abs(pvx)) * w * DXS * Math.min(1, sub / T_DES);
      fx += Fx; fy += Fy; tq += rx * Fy - ry * Fx;
    }
    if (S.trimD) tq += G * S.trimD * c; // 傾いたまま（重心のずれ）
    let contacts = 0;
    if (ship.onWays) {
      let any = false;
      // 濡れた滑走路はよく滑る / 長押しのブレーキ
      const mu = MU * (1 - 0.7 * S.wet) + (S.brake ? 0.42 : 0);
      for (let k = 0; k < NCP; k++) {
        const lx = CPX[k] - CGX;
        const dy = CRADLE - (CPX[k] - PIVOT_LX) * ship.tilt - CGY;
        const rx = lx * c - dy * s, ry = lx * s + dy * c;
        const wx = ship.x + rx, wy = ship.y + ry;
        ship.press[k] = 0;
        if (wx < WAYS0 || wx > WAYS1) continue;
        any = true;
        const dd = (wx - XW) * SN - wy * CS;
        if (dd >= 0) continue;
        contacts++;
        const pvx = ship.vx - ship.va * ry, pvy = ship.vy + ship.va * rx;
        const vn = pvx * SN - pvy * CS, vt = pvx * CS + pvy * SN;
        let fn = KC * (-dd) - CC * vn; if (fn < 0) fn = 0;
        const ft = -mu * fn * clamp(vt / 1.5, -1, 1);
        const Fx = fn * SN + ft * CS, Fy = -fn * CS + ft * SN;
        fx += Fx; fy += Fy; tq += rx * Fy - ry * Fx;
        ship.press[k] = fn;
      }
      if (!any) leaveWays();
    } else {
      if (S.zoom && !S.fetched) {
        // 勢いがよすぎて引き鎖が外れた → ゆっくり遠くまで流れていく
        fx -= ship.vx * (ship.x > 2380 ? 0.5 : 0.075);
        if (S.t - S.towT < 1.3 && ship.vx > -62) fx -= 48; // タグボートが押してくれている
        if (ship.x > 2520 && ship.vx > 0) fx -= ship.vx * 1.2;
      } else {
        // 引き鎖とタグの減速
        if (ship.vx > 0) fx -= Math.min(ship.vx * 0.32, 19);
        fx += (shipRestX() - ship.x) * 0.006 - ship.vx * 0.03 * (S.calmT >= 0 || S.fetched ? 1 : 0);
      }
    }
    ship.contacts = contacts;
    ship.vx += fx * h; ship.vy += fy * h; ship.va += tq / IZ * h;
    ship.x += ship.vx * h; ship.y += ship.vy * h; ship.a += ship.va * h;

    // 船尾が水を叩く瞬間 → 大しぶき
    if (!ship.slap && Math.hypot(ship.vx, ship.vy) > 22) {
      for (let i = NST - 1; i >= 0 && STX[i] > 330; i--) {
        if (ship.sub[i] > 0.5) { const [wx] = L2W(STX[i], STB[i]); triggerSlap(wx); break; }
      }
    }
    if (!ship.touched) {
      for (let i = NST - 1; i >= 0; i--) if (ship.sub[i] > 0) { ship.touched = true; const [wx] = L2W(STX[i], STB[i]); firstTouch(wx); break; }
    }
  }
  function shipRestX() { return 1780; }

  function release() {
    if (!ship.held) return;
    ship.held = false; S.tRelease = S.t; S.phase = 'slide'; S.releaseAt = -1;
    // 傾いたまま滑り出す
    if (Math.abs(ship.tilt) > 0.02) {
      S.tiltSlid = ship.tilt > 0 ? 1 : -1;
      tag(ship.tilt > 0 ? 'tiltS' : 'tiltB');
      S.trimD = S.trim0 = TRIM_K * ship.tilt;
      setTimeout0(() => Snd.oops(), 0.5);
    }
    // 強く切ったときは最初のひと押しがある
    const kick = S.cutPower > 1.2 ? 26 : 0;
    ship.vx = kick * CS; ship.vy = kick * SN;
    if (S.wet > 0.2) for (let i = 0; i < 20; i++) { const [wx, wy] = L2W(R(-300, 250), CRADLE); drops.push({ x: wx, y: wy, vx: R(-20, 40), vy: R(-60, 0), life: 0, max: R(0.5, 1), s: R(1.2, 2.2) }); }
    perchFly();
    Snd.startSlide();
  }
  function leaveWays() {
    ship.onWays = false; ship.freeT = S.t; S.phase = 'free';
    if (!ship.slap) { const [wx] = L2W(380, -20); triggerSlap(wx); }
    if (S.zoom && !S.chainSnap) { S.chainSnap = true; const [cx] = L2W(-330, 0); setTimeout0(() => { addRing(cx - 40, 0.5); Snd.plop(); }, 0.6); }
    // 船首が滑走路から落ちる → 第二のしぶき
    const [bx] = L2W(-330, 0);
    setTimeout0(() => { splashBurst(bx + 30, 0, 0.55, -1); Snd.splash(0.55); addRing(bx, 1.0); cam.shake = Math.max(cam.shake, 5); }, 0.25);
    // 進水台の木材が浮かぶ
    for (let i = 0; i < 9; i++) timbers.push({ x: lerp(WAYS1 - 260, WAYS1 + 120, Math.random()), z: R(4, 60), len: R(14, 34), rot: R(-0.1, 0.1), ph: R(0, TAU), delay: R(0.5, 4), vx: R(-4, 6) });
  }
  const timers = [];
  function setTimeout0(fn, d) { timers.push({ t: S.t + d, fn }); }

  function firstTouch(x) {
    for (let i = 0; i < 40; i++) drops.push({ x: x + R(-10, 20), y: R(-2, 2), vx: R(-40, 120), vy: R(-180, -60), life: 0, max: R(0.8, 1.6), s: R(1.4, 2.6) });
    addRing(x, 0.5);
  }
  function triggerSlap(x) {
    ship.slap = true; S.slapT = S.t;
    const v = Math.hypot(ship.vx, ship.vy); S.slapV = v;
    const r = v / SLAP_V0;
    // 結果の段階：1=いまいち 2=ふつう 3=大成功 4=やりすぎ
    let grade = r < 0.72 ? 1 : r < 1.2 ? 2 : 3;
    if (S.pushN >= 15 && r > 1.4) grade = 4; // 連打しすぎ
    if (grade === 3 && (rope.bottle || Math.abs(ship.tilt) > 0.02 || S.ropeFirst)) grade = 2;
    S.grade = grade;
    let pw = [0, 0.38, 1.0, 1.2, 1.4][grade];
    if (S.seaE > 1.6) { pw += 0.2; tag('wave'); }
    if (grade === 4) S.zoom = true;
    splashBurst(x - 20, 0, pw, 1);
    Snd.splash(Math.min(1.2, pw));
    cam.shake = 4 + 8 * Math.min(1.3, pw); S.splashZoom = grade === 1 ? 0.3 : 1;
    addRing(x, 0.6 + pw); addRing(x - 60, 0.4 + pw * 0.8);
    S.cheerTarget = grade === 1 ? 0.5 : 1; S.cheer = Math.max(S.cheer, grade === 1 ? 0.35 : 0.6);
    setTimeout0(() => Snd.applause(grade === 1 ? 4 : grade === 3 ? 12 : 9), 0.6);
    if (grade >= 3 || S.seaE > 1.6) {
      setTimeout0(() => { S.rainbow = { x: x + 40, t0: S.t, dur: 11 }; }, 1.4);
    }
    if (grade === 3) {
      const pick = Math.random();
      if (pick < 0.7) setTimeout0(() => { S.saluteT = S.t; S.saluteDur = 9; }, 3.5);
      if (pick > 0.35) for (let i = 0; i < 5; i++) setTimeout0(() => launchFirework(), 2 + i * 0.7 + Math.random() * 0.4);
      setTimeout0(() => Snd.horn(), 4.5);
    }
    if (grade === 4) {
      setTimeout0(() => { openUmbrellas(true); }, 0.7);
    }
    if (grade === 1) setTimeout0(() => { const [vx0, vy0, vx1] = view(); perched.push({ lx: -351, ly: -186, sx: vx1, sy: vy0, t0: S.t, dur: 2.2, dir: 1, ph: 0 }); Snd.gulls(); }, 5);
  }

  // ================================================================
  //  splash particles
  // ================================================================
  function splashBurst(x, y, power, dir) {
    const sq = Math.sqrt(power);
    const pc = Math.min(power, 1.1) * (blobs.length > LIM.blobs * 0.6 ? 0.5 : 1); // 粒の数は上限つき（大きさは速さで出す）
    const nb = Math.round(120 * pc), nj = Math.round(140 * pc), nd = Math.round(260 * pc), nm = Math.round(14 * pc);
    // 白い塊（水の本体）
    for (let i = 0; i < nb; i++) {
      const u = (Math.random() * 2 - 1);
      const cf = 1 - 0.55 * u * u;
      blobs.push({
        x: x + u * 130 * power + dir * R(-10, 40), y: y + R(-6, 6),
        vx: u * R(40, 160) * power + dir * R(10, 110) * power,
        vy: -R(0.4, 1.0) * 650 * sq * cf,
        r: R(18, 34) * (0.7 + power * 0.5) * (Math.random() < 0.15 ? 1.5 : 1), gr: R(16, 36), life: 0, max: R(2.6, 4.0), delay: R(0, 0.5), v: (Math.random() * 3) | 0, ft: 0,
      });
    }
    // 噴流（放射状の筋）
    for (let i = 0; i < nj; i++) {
      const u = (Math.random() * 2 - 1);
      const ang = -Math.PI / 2 + u * 0.95 + dir * 0.12;
      const sp = R(0.45, 1.0) * 860 * sq * (1 - 0.35 * u * u);
      jets.push({ x: x + u * 90 * power + R(-10, 10), y: y + R(-4, 4), vx: Math.cos(ang) * sp + dir * R(0, 60), vy: Math.sin(ang) * sp, life: 0, max: R(1.4, 2.6), w: (Math.random() * 3) | 0, delay: R(0, 0.35) });
    }
    for (let i = 0; i < nd; i++) {
      const u = (Math.random() * 2 - 1);
      drops.push({
        x: x + u * 170 * power, y: y + R(-4, 4),
        vx: u * R(60, 260) * power + dir * R(0, 140) * power, vy: -R(0.3, 1.0) * 760 * sq * (1 - 0.5 * u * u),
        life: -R(0, 0.5), max: R(1.6, 3.2), s: R(1.2, 3.2),
      });
    }
    // 水面に広がる白い泡の盛り上がり
    for (let i = 0; i < 26 * pc; i++) {
      const u = (Math.random() * 2 - 1);
      blobs.push({ x: x + u * 120 * power, y: y, vx: u * R(60, 190) * power + dir * R(0, 50), vy: 0, r: R(30, 60) * (0.6 + power * 0.5), gr: R(14, 30), life: 0, max: R(3.5, 6.5), delay: R(0, 0.6), v: (Math.random() * 3) | 0, ft: 0, surf: true });
    }
    for (let i = 0; i < nm; i++) {
      mists.push({ x: x + R(-170, 170) * power, y: y - R(60, 320) * power, vx: R(-20, 30), vy: R(-30, -8), r: R(70, 130) * power, life: -R(0.4, 1.6), max: R(6, 9) });
    }
    for (let i = 0; i < 16 * pc; i++) foams.push({ x: x + R(-220, 220) * power, z: R(-6, 46), r: R(24, 70), a: 0.9, life: 0, max: R(14, 24), vx: R(-6, 10) });
  }
  function addRing(x, power) { rings.push({ x, r: 10, a: 0.5 * power + 0.2, v: 70 + 30 * power, life: 0, max: 7 + power * 3 }); }

  function emitSpray(dt) {
    const sp = Math.hypot(ship.vx, ship.vy);
    let lead = -1;
    for (let i = 0; i < NST; i++) {
      const e = ship.emit[i];
      if (ship.sub[i] > 0 && STX[i] > lead) lead = STX[i];
      if (e <= 0.02) { ship.emit[i] = 0; continue; }
      ship.emit[i] = 0;
      const [wx] = L2W(STX[i], STB[i]);
      const sy = surfY(wx);
      const n = e * 0.9 * Math.min(1, sp / 60);
      let cnt = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0);
      cnt = Math.min(cnt, 6);
      for (let k = 0; k < cnt; k++) {
        if (blobs.length < LIM.blobs - 60 && Math.random() < 0.55) blobs.push({ x: wx + R(-8, 8), y: sy, vx: ship.vx * R(0.2, 0.9) + R(-40, 40), vy: -R(60, 140 + sp * 1.3), r: R(8, 16), gr: R(10, 22), life: 0, max: R(1.2, 2.2), delay: 0, v: k % 3, ft: 0 });
        if (drops.length < LIM.drops) drops.push({ x: wx + R(-8, 8), y: sy, vx: ship.vx * R(0.2, 1.1) + R(-60, 60), vy: -R(80, 160 + sp * 1.8), life: 0, max: R(0.8, 1.8), s: R(1.2, 2.6) });
      }
      if (Math.random() < e * 0.05 && foams.length < 160) foams.push({ x: wx, z: R(-4, 20), r: R(14, 34), a: 0.8, life: 0, max: R(8, 16), vx: R(-4, 4) });
    }
    // 船尾が押す白い水の壁
    if (lead > -999 && ship.sub[NST - 1] >= 0 && sp > 35 && ship.slap && S.t - S.slapT < 4.5) {
      const [wx] = L2W(lead, -40);
      const k = Math.min(1, (sp - 35) / 90) * (1 - (S.t - S.slapT) / 4.5);
      const n = 26 * k * dt * 10;
      for (let i = 0; i < n; i++) {
        if (blobs.length > LIM.blobs) break;
        blobs.push({ x: wx + R(-20, 70), y: surfY(wx) + R(-4, 4), vx: ship.vx * R(0.9, 1.4) + R(-30, 50), vy: -R(120, 330) * (0.4 + k), r: R(14, 26), gr: R(14, 30), life: 0, max: R(1.4, 2.6), delay: 0, v: i % 3, ft: 0 });
        if (Math.random() < 0.5 && jets.length < 400) jets.push({ x: wx + R(0, 30), y: surfY(wx), vx: ship.vx * R(0.8, 1.5) + R(0, 80), vy: -R(150, 420) * (0.4 + k), life: 0, max: R(0.8, 1.6), w: (Math.random() * 3) | 0, delay: 0 });
      }
    }
  }

  function stepParticles(dt) {
    // blobs
    for (let i = blobs.length - 1; i >= 0; i--) {
      const b = blobs[i];
      if (b.delay > 0) { b.delay -= dt; continue; }
      b.life += dt;
      if (b.surf) {
        b.vx *= Math.exp(-0.9 * dt); b.x += b.vx * dt; b.r += b.gr * dt * 0.6;
        b.y = surfY(b.x) - b.r * 0.18;
        if (b.life > b.max) { blobs[i] = blobs[blobs.length - 1]; blobs.pop(); }
        continue;
      }
      b.vy += 330 * dt;
      const k = Math.exp(-0.55 * dt);
      b.vx *= k; b.vy *= Math.exp(-0.3 * dt);
      b.x += b.vx * dt; b.y += b.vy * dt; b.r += b.gr * dt;
      if (b.vy > 0) b.ft = (b.ft || 0) + dt;
      if (b.life > b.max || b.ft > 1.6 || (b.vy > 0 && b.y > surfY(b.x) + 6)) {
        if (b.y > -20 && Math.random() < 0.08 && foams.length < 160) foams.push({ x: b.x, z: R(0, 30), r: R(12, 30), a: 0.7, life: 0, max: R(6, 12), vx: R(-4, 4) });
        blobs[i] = blobs[blobs.length - 1]; blobs.pop();
      }
    }
    for (let i = jets.length - 1; i >= 0; i--) {
      const j = jets[i];
      if (j.delay > 0) { j.delay -= dt; continue; }
      j.life += dt;
      j.vy += 380 * dt; j.vx *= Math.exp(-0.35 * dt); j.vy *= Math.exp(-0.2 * dt);
      j.x += j.vx * dt; j.y += j.vy * dt;
      if (Math.random() < dt * 6 && drops.length < LIM.drops) drops.push({ x: j.x, y: j.y, vx: j.vx * 0.6 + R(-30, 30), vy: j.vy * 0.6 + R(-30, 30), life: 0, max: R(0.6, 1.4), s: R(1.2, 2.4) });
      if (j.life > j.max || (j.vy > 0 && j.y > surfY(j.x))) { jets[i] = jets[jets.length - 1]; jets.pop(); }
    }
    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i];
      d.life += dt; if (d.life < 0) continue;
      d.vy += 420 * dt; d.vx *= Math.exp(-0.4 * dt);
      d.x += d.vx * dt; d.y += d.vy * dt;
      if (d.life > d.max || (d.vy > 0 && d.y > surfY(d.x) + 2)) { drops[i] = drops[drops.length - 1]; drops.pop(); }
    }
    for (let i = mists.length - 1; i >= 0; i--) {
      const m = mists[i];
      m.life += dt; if (m.life < 0) continue;
      m.x += (m.vx + 12) * dt; m.y += m.vy * dt; m.r += 14 * dt; m.vy *= Math.exp(-0.3 * dt);
      if (m.life > m.max) { mists[i] = mists[mists.length - 1]; mists.pop(); }
    }
    for (let i = foams.length - 1; i >= 0; i--) {
      const f = foams[i]; f.life += dt; f.r += 3 * dt; f.x += f.vx * dt;
      if (f.life > f.max) { foams[i] = foams[foams.length - 1]; foams.pop(); }
    }
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i]; r.life += dt; r.r += r.v * dt; r.v *= Math.exp(-0.15 * dt);
      if (r.life > r.max) { rings[i] = rings[rings.length - 1]; rings.pop(); }
    }
    for (let i = smokes.length - 1; i >= 0; i--) {
      const s = smokes[i]; s.life += dt; s.x += s.vx * dt; s.y += s.vy * dt; s.r += s.gr * dt; s.vy *= Math.exp(-0.5 * dt);
      if (s.life > s.max) { smokes[i] = smokes[smokes.length - 1]; smokes.pop(); }
    }
    for (let i = steams.length - 1; i >= 0; i--) {
      const s = steams[i]; s.life += dt; s.x += s.vx * dt; s.y += s.vy * dt; s.r += s.gr * dt;
      if (s.life > s.max) { steams[i] = steams[steams.length - 1]; steams.pop(); }
    }
    for (let i = glints.length - 1; i >= 0; i--) {
      const q = glints[i]; q.life += dt; q.vy += 380 * dt; q.x += q.vx * dt; q.y += q.vy * dt;
      if (q.life > q.max) { glints[i] = glints[glints.length - 1]; glints.pop(); }
    }
    // 船台の摩擦煙
    if (!ship.held && ship.onWays) {
      const sp = Math.hypot(ship.vx, ship.vy);
      for (let k = 0; k < NCP; k += 2) {
        if (ship.press[k] <= 0) continue;
        if (Math.random() < 0.06 * Math.min(1, sp / 50) * Math.min(2, ship.press[k] / 10)) {
          const [wx, wy] = L2W(CPX[k], CRADLE);
          if (wy > -2) continue;
          smokes.push({ x: wx, y: wy, vx: R(-10, 10) - sp * 0.1, vy: R(-30, -12), r: R(5, 9), gr: R(10, 18), life: 0, max: R(1.5, 2.8) });
        }
      }
    }
  }

  // ================================================================
  //  rope / kusudama / celebration
  // ================================================================
  function stepRope(dt) {
    rope.acc += dt;
    const h = 1 / 120;
    while (rope.acc >= h) {
      rope.acc -= h;
      const n = rope.n;
      for (let i = 1; i < n; i++) {
        const vx = (rope.px[i] - rope.qx[i]) * 0.992, vy = (rope.py[i] - rope.qy[i]) * 0.992;
        rope.qx[i] = rope.px[i]; rope.qy[i] = rope.py[i];
        rope.px[i] += vx; rope.py[i] += vy + 520 * h * h * (i === n - 1 && rope.bottle ? 1.6 : 1);
      }
      const A = ropeAnchorW();
      for (let it = 0; it < 12; it++) {
        rope.px[0] = A[0]; rope.py[0] = A[1];
        if (!rope.cut) { rope.px[n - 1] = POST[0]; rope.py[n - 1] = POST[1]; }
        for (let i = 0; i < n - 1; i++) {
          const dx = rope.px[i + 1] - rope.px[i], dy = rope.py[i + 1] - rope.py[i];
          const d = Math.hypot(dx, dy) || 1e-6;
          const diff = (d - rope.seg) / d;
          const wa = i === 0 ? 0 : 0.5, wb = (i + 1 === n - 1 && !rope.cut) ? 0 : 0.5;
          const sw = wa + wb || 1;
          rope.px[i] += dx * diff * (wa / sw); rope.py[i] += dy * diff * (wa / sw);
          rope.px[i + 1] -= dx * diff * (wb / sw); rope.py[i + 1] -= dy * diff * (wb / sw);
        }
      }
      // 船首との衝突
      if (rope.cut) {
        for (let i = 2; i < n; i++) {
          const [lx, ly] = W2L(rope.px[i], rope.py[i]);
          if (lx > -330 || ly < -114 || ly > 0) continue;
          if (!pointInPoly(lx, ly, BOW_POLY)) continue;
          const [nx, ny] = nearestOnPoly(lx, ly);
          const ox = nx - 1.2, oy = ny + (ny > -40 ? 0.8 : 0);
          const [wx, wy] = L2W(ox, oy);
          const sp = Math.hypot(rope.px[i] - rope.qx[i], rope.py[i] - rope.qy[i]) * 120;
          rope.px[i] = wx; rope.py[i] = wy;
          rope.qx[i] = lerp(rope.qx[i], wx, 0.6); rope.qy[i] = lerp(rope.qy[i], wy, 0.6);
          if (i === n - 1 && rope.bottle && sp > 40) {
            if (!S.soft || S.bottleArmed) breakBottle(wx, wy);
            else if (S.t - S.bounceT > 0.5 && ship.held) {
              // そっと切ると瓶が割れずに「ぼよん」と跳ね返る
              S.bounceT = S.t; Snd.boing();
              rope.qx[i] = wx + 1.6; rope.qy[i] = wy + 0.3;
              for (let k = 0; k < 6; k++) glints.push({ x: wx, y: wy, vx: R(-60, 0), vy: R(-80, -20), life: 0, max: 0.4, c: '#ffffff' });
            }
          }
        }
      }
    }
    if (rope.cut && rope.bottle && !S.soft && S.t - S.ropeCutT > 1.1) {
      breakBottle(rope.px[rope.n - 1], rope.py[rope.n - 1]);
    }
  }
  function bottleTap() {
    const n = rope.n;
    const vx = (rope.px[n - 1] - rope.qx[n - 1]) * 120;
    // 船首へ向かっているときに押すと勢いよく当たる（タイミング）
    S.bottleGood = vx > 15;
    S.bottleArmed = true;
    rope.qx[n - 1] = rope.px[n - 1] - (S.bottleGood ? 2.2 : 1.2); rope.qy[n - 1] = rope.py[n - 1] + 0.4;
    Snd.whoosh();
  }
  function pointInPoly(x, y, P) {
    let inside = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const xi = P[i][0], yi = P[i][1], xj = P[j][0], yj = P[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }
  function nearestOnPoly(x, y) {
    let best = 1e9, bx = x, by = y;
    for (let i = 0; i < BOW_EDGES; i++) {
      const [ax, ay] = BOW_POLY[i], [cx, cy] = BOW_POLY[i + 1];
      const vx = cx - ax, vy = cy - ay;
      const t = clamp(((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy), 0, 1);
      const px = ax + vx * t, py = ay + vy * t;
      const d = (px - x) ** 2 + (py - y) ** 2;
      if (d < best) { best = d; bx = px; by = py; }
    }
    return [bx, by];
  }
  function cutRope() {
    rope.cut = true; S.ropeCutT = S.t; S.flash = 1;
    const n = rope.n;
    // 切断の勢い（強さで変わる）
    const k = S.soft ? 0.35 : S.cutPower > 1.2 ? 2.8 : 2.0;
    rope.qx[n - 1] = rope.px[n - 1] + k; rope.qy[n - 1] = rope.py[n - 1] + k * 0.5;
    Snd.cut();
    if (S.cutPower > 1.2) for (let i = 0; i < 20; i++) glints.push({ x: POST[0], y: POST[1], vx: R(-160, 160), vy: R(-220, -40), life: 0, max: R(0.5, 1.0), c: '#ffd84a' });
    for (let i = 0; i < 14; i++) glints.push({ x: POST[0], y: POST[1], vx: R(-120, 120), vy: R(-160, -20), life: 0, max: R(0.3, 0.7), c: '#fff8d0' });
  }
  function breakBottle(x, y) {
    if (!rope.bottle) return;
    rope.bottle = false; S.tBreak = S.t;
    Snd.glass();
    if (S.cutPower > 1.2 || S.bottleGood) {
      // 会心の一撃：金色のきらきらとシャンパンの泡
      for (let i = 0; i < 40; i++) glints.push({ x, y, vx: R(-200, 120), vy: R(-240, 20), life: 0, max: R(0.8, 1.6), c: i % 2 ? '#ffd84a' : '#fff6c0' });
      for (let i = 0; i < 30; i++) blobs.push({ x: x + R(-4, 4), y: y + R(-4, 4), vx: R(-120, 40), vy: R(-150, 0), r: R(3, 8), gr: R(8, 16), life: 0, max: R(0.8, 1.6), delay: 0, v: i % 3, ft: 0 });
      Snd.chime();
    }
    for (let i = 0; i < 26; i++) glints.push({ x, y, vx: R(-140, 60), vy: R(-170, 30), life: 0, max: R(0.5, 1.1), c: i % 3 ? '#e9fff0' : '#7fc89a' });
    for (let i = 0; i < 26; i++) blobs.push({ x: x + R(-4, 4), y: y + R(-4, 4), vx: R(-90, 30), vy: R(-110, 10), r: R(3, 7), gr: R(6, 14), life: 0, max: R(0.7, 1.4), delay: 0, v: i % 3, ft: 0 });
    for (let i = 0; i < 30; i++) drops.push({ x, y, vx: R(-150, 60), vy: R(-180, 20), life: 0, max: R(0.6, 1.2), s: R(1, 2), gold: true });
  }
  function kusuW() { return L2W(KUSU_L[0], KUSU_L[1]); }
  function kusuLeak(n) {
    const [kx, ky] = kusuW();
    const cols = ['#e8323f', '#ffd23f', '#ffffff', '#ff8fb8', '#3fa7ff', '#5fd068'];
    for (let i = 0; i < n; i++) confetti.push({ x: kx + R(-5, 5), y: ky + 12, vx: R(-30, 30), vy: R(0, 30), c: cols[i % cols.length], w: R(2.4, 4), h: R(3.5, 5.5), rot: R(0, TAU), vr: R(-8, 8), flip: R(0, TAU), vf: R(6, 14), life: 0 });
  }
  function kusuTap() {
    if (S.kusuT >= 0) { kusuLeak(6); Snd.pop(); S.kusuWob = 0.6; return; }
    S.kusuTaps++; S.kusuWob = 1; S.kusuZoomT = S.t;
    if (S.kusuTaps === 1) { kusuLeak(8); Snd.boing(); }
    else if (S.kusuTaps === 2) { kusuLeak(20); Snd.boing(); S.kusuPeekT = S.t; }
    else openKusudama(true);
  }
  function emptyPop() {
    // 先に割ってしまったので、本番ではからっぽ… 小さな風船がひとつだけ
    S.emptyPopT = S.t;
    const [kx, ky] = kusuW();
    Snd.pff();
    kusuLeak(4);
    balloons.push({ x: kx, y: ky + 6, vy: -22, ph: 0, sw: 6, c: '#ff8fb8', r: 4.5, delay: 0.2 });
    S.kusuWob = 0.8;
  }
  function openKusudama(early) {
    S.kusuT = S.t;
    const [kx, ky] = kusuW();
    Snd.pop(); setTimeout0(() => Snd.fanfare(), 0.15);
    S.cheerTarget = 0.85; S.cheer = 0.5;
    if (early && !rope.cut) {
      // くす玉フライング：みんな拍手するけど、船はまだ動かない
      S.kusuEarly = true; tag('kusu'); S.kusuZoomT = S.t;
      S.cheerOffT = S.t + 4.5;
    }
    if (S.kusuKind === 2) S.bannerT = S.t + 0.3;
    const cols = ['#e8323f', '#ffd23f', '#ffffff', '#ff8fb8', '#3fa7ff', '#5fd068', '#ff9a2e', '#c8a0ff'];
    for (let i = 0; i < 260; i++) {
      const a = R(0, TAU), sp = R(20, 170);
      confetti.push({ x: kx + R(-6, 6), y: ky + R(-6, 6), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.7 - R(10, 60), c: cols[i % cols.length], w: R(2.4, 4.2), h: R(3.5, 6), rot: R(0, TAU), vr: R(-8, 8), flip: R(0, TAU), vf: R(6, 14), life: 0 });
    }
    for (let i = 0; i < 8; i++) {
      const len = R(40, 70), n = 9;
      const st = { col: cols[i % cols.length], n, seg: len / (n - 1), px: new Float32Array(n), py: new Float32Array(n), qx: new Float32Array(n), qy: new Float32Array(n), off: (i - 3.5) * 2.2 };
      for (let k = 0; k < n; k++) { st.px[k] = st.qx[k] = kx + st.off; st.py[k] = st.qy[k] = ky + k * 0.5; st.qx[k] -= (i - 3.5) * 0.6 * k * 0.15; }
      streamers.push(st);
    }
    const bc = ['#e8323f', '#ffd23f', '#3fa7ff', '#5fd068', '#ff8fb8', '#ffffff', '#ff9a2e', '#9b6bff'];
    const nBal = S.kusuKind === 1 ? 120 : 70;
    for (let i = 0; i < nBal; i++) {
      balloons.push({ x: kx + R(-60, 40) + (i < 30 ? R(-120, 0) : 0), y: ky + R(-10, 60) + (i < 30 ? R(40, 110) : 0), vy: -R(38, 70), ph: R(0, TAU), sw: R(6, 16), c: bc[i % bc.length], r: R(6.5, 9), delay: R(0, 1.6) });
    }
    const nDove = S.kusuKind === 1 ? 2 : 9;
    for (let i = 0; i < nDove; i++) {
      const dir = i % 2 ? 1 : -1;
      birds.push({ x: kx + R(-10, 10), y: ky + R(-5, 5), vx: dir * R(50, 120), vy: -R(60, 110), ph: R(0, TAU), s: R(0.9, 1.3), dove: true, delay: R(0, 0.4) });
    }
  }
  function stepCelebration(dt) {
    for (let i = confetti.length - 1; i >= 0; i--) {
      const c = confetti[i];
      c.life += dt;
      c.vx *= Math.exp(-2.2 * dt); c.vy += 160 * dt; c.vy *= Math.exp(-2.6 * dt);
      c.x += (c.vx + Math.sin(c.life * 2.3 + c.flip) * 18 + 10) * dt; c.y += c.vy * dt;
      c.rot += c.vr * dt; c.flip += c.vf * dt;
      if (c.y > 600 || c.life > 30 || (c.x > QUAY && c.y > surfY(c.x) + 3)) { confetti[i] = confetti[confetti.length - 1]; confetti.pop(); }
    }
    for (let i = balloons.length - 1; i >= 0; i--) {
      const b = balloons[i];
      if (b.delay > 0) { b.delay -= dt; continue; }
      b.ph += dt; b.y += b.vy * dt; b.x += (Math.sin(b.ph * 1.3) * b.sw * 0.6 + 14) * dt;
      if (b.y < -1400) { balloons[i] = balloons[balloons.length - 1]; balloons.pop(); }
    }
    for (let i = birds.length - 1; i >= 0; i--) {
      const b = birds[i];
      if (b.delay > 0) { b.delay -= dt; continue; }
      b.ph += dt * 13; b.x += b.vx * dt; b.y += b.vy * dt; b.vy *= Math.exp(-0.25 * dt);
      if (b.y < -1500 || Math.abs(b.x) > 5000) { birds[i] = birds[birds.length - 1]; birds.pop(); }
    }
    const [kx, ky] = kusuW();
    for (const st of streamers) {
      const n = st.n;
      for (let k = 1; k < n; k++) {
        const vx = (st.px[k] - st.qx[k]) * 0.97, vy = (st.py[k] - st.qy[k]) * 0.97;
        st.qx[k] = st.px[k]; st.qy[k] = st.py[k];
        st.px[k] += vx + Math.sin(S.t * 2 + k * 0.6 + st.off) * 0.02; st.py[k] += vy + 300 * dt * dt;
      }
      for (let it = 0; it < 6; it++) {
        st.px[0] = kx + st.off; st.py[0] = ky + 2;
        for (let k = 0; k < n - 1; k++) {
          const dx = st.px[k + 1] - st.px[k], dy = st.py[k + 1] - st.py[k];
          const d = Math.hypot(dx, dy) || 1e-6, diff = (d - st.seg) / d;
          const wa = k === 0 ? 0 : 0.5, wb = k === 0 ? 1 : 0.5;
          st.px[k] += dx * diff * wa; st.py[k] += dy * diff * wa;
          st.px[k + 1] -= dx * diff * wb; st.py[k + 1] -= dy * diff * wb;
        }
      }
    }
    for (const g of gulls) g.ph += g.sp * dt;
  }

  // ================================================================
  //  update
  // ================================================================
  const AUTO_IDLE = 16, AUTO_T = 40;   // 放っておいても 60 秒以内に進水する
  const LIM = { blobs: 440, drops: 800 };
  function tag(k) { S.tags[k] = true; }
  function propsLeft() { let n = 0; for (const p of S.props) if (p.state === 'in') n++; return n; }
  function nextProp() { for (let i = 0; i < S.props.length; i++) if (S.props[i].state === 'in') return i; return -1; }

  // ---------------- 止め具 ----------------
  function propTop(i) { return L2W(PROPS[i].lx, PROP_TOP_LY); }
  function removeProp(i, auto) {
    const p = S.props[i];
    if (!p || p.state !== 'in' || !ship.held) return;
    let wrong = false;
    for (let j = 0; j < i; j++) if (S.props[j].state === 'in') wrong = true;
    const [tx, ty] = propTop(i);
    p.state = 'fall'; p.ft = 0; p.tx = tx; p.ty = ty;
    Snd.knock();
    for (let k = 0; k < 8; k++) smokes.push({ x: p.fx + R(-6, 6), y: p.fy - 2, vx: R(-20, 20), vy: R(-20, -6), r: R(3, 6), gr: R(8, 14), life: 0, max: R(0.8, 1.4) });
    if (wrong) {
      // 順番ちがい：船がギギッと少し傾く（こわくない・直せる）
      S.wrongN++;
      const t = i === 2 ? TILT_S : TILT_B;
      setTimeout0(() => {
        S.tiltTarget = t; S.tilt0 = t;
        Snd.creak(); Snd.oops(); cam.shake = Math.max(cam.shake, 3);
        const lowX = t > 0 ? 230 : -290;
        for (let k = 0; k < 14; k++) { const [wx, wy] = L2W(lowX + R(-40, 40), CRADLE); smokes.push({ x: wx, y: wy, vx: R(-25, 25), vy: R(-25, -8), r: R(4, 8), gr: R(10, 18), life: 0, max: R(1, 1.8) }); }
      }, 0.35);
    } else if (!auto) {
      for (let k = 0; k < 6; k++) glints.push({ x: tx, y: ty, vx: R(-60, 60), vy: R(-90, -20), life: 0, max: 0.5, c: PROPS[i].col });
    }
    if (propsLeft() === 0) {
      if (rope.cut) S.releaseAt = S.t + (wrong ? 1.4 : 0.7);
      else setTimeout0(() => Snd.chime(), 0.4);
    }
  }
  function tiltFixTap() {
    // 傾いた側をトントン：くさびを打ち込んで水平に戻す（3回）
    const step = Math.abs(S.tilt0) / 3, sg = Math.sign(S.tiltTarget);
    const m = Math.max(0, Math.abs(S.tiltTarget) - step - 1e-6);
    S.tiltTarget = m < 1e-4 ? 0 : sg * m;
    Snd.knock();
    const lowX = sg > 0 ? 230 : -290;
    for (let k = 0; k < 8; k++) { const [wx, wy] = L2W(lowX + R(-40, 40), CRADLE); smokes.push({ x: wx, y: wy, vx: R(-20, 20), vy: R(-20, -6), r: R(3, 6), gr: R(8, 12), life: 0, max: R(0.7, 1.2) }); }
    if (S.tiltTarget === 0) { S.tilt0 = 0; Snd.fix(); S.fixFlash = 1; sparkleAt(L2W(lowX, 0)); }
  }
  function trimFixTap() {
    // 水の上：低い側から水をピュッと出して水平にする（4回）
    const step = Math.abs(S.trim0) / 4, sg = Math.sign(S.trimD);
    const m = Math.max(0, Math.abs(S.trimD) - step - 1e-6);
    S.trimD = m < 0.5 ? 0 : sg * m;
    ship.va -= sg * 0.006;
    Snd.squirt();
    const lowX = sg > 0 ? 300 : -300;
    for (let k = 0; k < 26; k++) {
      const [wx, wy] = L2W(lowX + R(-30, 30), -46);
      drops.push({ x: wx, y: wy, vx: R(-50, 50) + (sg > 0 ? 40 : -40), vy: -R(120, 220), life: 0, max: R(0.8, 1.4), s: R(1.4, 2.6) });
    }
    if (S.trimD === 0) {
      Snd.fix(); S.fixFlash = 1; sparkleAt(L2W(0, -120));
      S.cheerTarget = 0.9; S.cheer = 0.8; setTimeout0(() => Snd.applause(5), 0.3); setTimeout0(() => Snd.horn(), 1.0);
    }
  }
  function fetchTap() {
    // 遠くへ行きすぎた船をタグボートで連れもどす
    ship.vx = Math.max(ship.vx - 10, -62); S.towT = S.t; Snd.toot();
    for (const tg of tugs) { tg.push = 1; tg.spray = S.t; }
  }
  function fetchDone() {
    S.fetched = true; Snd.fix(); S.fixFlash = 1; sparkleAt(L2W(0, -120));
    S.cheerTarget = 0.9; setTimeout0(() => Snd.applause(5), 0.3); setTimeout0(() => Snd.horn(), 1.0);
  }
  function sparkleAt(p) {
    for (let k = 0; k < 30; k++) glints.push({ x: p[0] + R(-20, 20), y: p[1] + R(-20, 20), vx: R(-90, 90), vy: R(-160, -30), life: 0, max: R(0.6, 1.2), c: k % 2 ? '#fff6a0' : '#ffffff' });
  }

  // ---------------- 支綱と斧 ----------------
  function doCut(power) {
    if (rope.cut || S.axeStuck > 0 || S.tCut >= 0) return;
    S.cutPower = power || 1; S.soft = S.cutPower < 0.8;
    S.ropeFirst = propsLeft() > 0;
    if (S.ropeFirst) tag('rope');
    if (S.soft) S.softT = S.t;
    S.phase = 'cut'; S.tCut = S.t; S.axe = 0;
  }
  function axeStick() {
    // 長く持ちすぎ：重たい斧が台にささってしまう（3回トントンで抜ける）
    S.axeStuck = 3; S.axeStuckT = S.t; S.axe = 1; S.axeWob = 1;
    tag('axe'); Snd.knock(); Snd.oops();
    for (let k = 0; k < 10; k++) glints.push({ x: POST[0] - 4, y: POST[1] + 2, vx: R(-60, 60), vy: R(-80, -10), life: 0, max: 0.5, c: '#e8d0a0' });
  }
  function axeTug() {
    S.axeStuck--; S.axeWob = 1; Snd.knock();
    if (S.axeStuck <= 0) {
      // すぽんと抜けた勢いで、そのまま綱が切れる
      S.axeStuck = 0; S.axe = 0; Snd.pop();
      doCut(1);
    }
  }
  function ropeRelease(d) {
    S.charge = -1;
    if (d > 2.6) axeStick();
    else if (d >= 1.0) doCut(1.6);
    else if (d >= 0.3) doCut(0.6);
    else doCut(1);
  }

  // ---------------- 汽笛・かもめ ----------------
  function hornTap() {
    if (S.t - S.hornLastT < 1.6) S.hornN++; else S.hornN = 1;
    S.hornLastT = S.t;
    const [fx, fy] = L2W(334, -212);
    if (S.hornN >= 3 && !perched.length && ship.held) {
      S.hornN = 0; Snd.horn(); tag('gulls');
      for (let i = 0; i < 18; i++) steams.push({ x: fx + R(-3, 3), y: fy, vx: R(10, 30), vy: -R(30, 70), r: R(4, 8), gr: R(12, 22), life: -i * 0.06, max: R(1.6, 2.6) });
      gullsCome();
    } else {
      Snd.tootShip();
      for (let i = 0; i < 6; i++) steams.push({ x: fx + R(-3, 3), y: fy, vx: R(8, 20), vy: -R(25, 50), r: R(3, 6), gr: R(8, 14), life: -i * 0.05, max: R(1, 1.6) });
    }
  }
  const PERCH = [[-351, -186], [-300, -120], [-188, -150], [-84, -150], [20, -150], [124, -150], [291, -218], [330, -213], [380, -112]];
  function gullsCome() {
    const [vx0, vy0, vx1] = view();
    for (let i = 0; i < PERCH.length; i++) {
      perched.push({ lx: PERCH[i][0] + R(-6, 6), ly: PERCH[i][1], sx: R(vx0, vx1), sy: vy0 - R(20, 120), t0: S.t + i * 0.18, dur: R(1.3, 2.0), dir: Math.random() < 0.5 ? -1 : 1, ph: R(0, TAU) });
    }
    setTimeout0(() => Snd.gulls(), 0.8);
  }
  function perchFly() {
    if (!perched.length) return;
    const list = perched; perched = [];
    setTimeout0(() => {
      for (const p of list) { const [wx, wy] = L2W(p.lx, p.ly); birds.push({ x: wx, y: wy, vx: R(-120, 120), vy: -R(80, 150), ph: R(0, TAU), s: R(0.8, 1.1), dove: true, delay: R(0, 0.4) }); }
      Snd.gulls();
    }, 0.9);
  }

  // ---------------- 海 ----------------
  function seaTap(wx) {
    const rough = 1 + S.seaE * 0.45;
    addRing(wx, Math.min(1.4, 0.35 * rough)); Snd.plop();
    const sy = surfY(wx);
    for (let i = 0; i < 10 * rough; i++) drops.push({ x: wx, y: sy, vx: R(-50, 50), vy: R(-140, -50) * Math.min(2, rough), life: 0, max: 1.2, s: R(1.2, 2.4) });
    hfImpulse(wx, -14 * rough, 3);
    const rapid = S.t - S.lastSeaT < 0.45; S.lastSeaT = S.t;
    S.seaE = Math.min(4, S.seaE + (rapid ? 0.5 : 0.28));
  }
  function seaSpout(wx, p) {
    // 長押しで大きな水しぶき（船を滑らせる前にしぶきだけ先に！）
    splashBurst(wx, 0, 0.25 + 0.75 * p, 0);
    Snd.splash(0.3 + 0.7 * p); addRing(wx, 0.5 + p); cam.shake = Math.max(cam.shake, 3 + 7 * p);
    S.seaE = Math.min(4, S.seaE + p * 1.4);
    hfImpulse(wx, -40 * p, 4);
    if (p > 0.55) {
      setTimeout0(() => openUmbrellas(false), 0.8);
      setTimeout0(() => { S.rainbow = { x: wx, t0: S.t, dur: 8 }; }, 1.4);
      if (ship.held) {
        tag('umbrella');
        S.wet = 1;
        // まちがえて拍手 → あれ？船はまだ…
        S.cheerTarget = 0.9; S.cheer = Math.max(S.cheer, 0.6); S.cheerOffT = S.t + 3.2;
        setTimeout0(() => Snd.applause(2.5), 0.4);
      }
    }
  }
  function openUmbrellas(crowdAll) {
    if (S.t - S.umbT < 6) { S.umbT = S.t - 1; return; }
    S.umbT = S.t; S.umbCrowd = crowdAll; Snd.umbrella();
  }

  // ---------------- 観客 ----------------
  function crowdTap(wx) {
    crowdWaves.push({ x: wx, t: S.t });
    if (crowdWaves.length > 4) crowdWaves.shift();
    S.cheer = Math.max(S.cheer, 0.55); Snd.cheer();
  }

  // ---------------- タグボート ----------------
  function tugTap(i) {
    const tg = tugs[i];
    tg.spray = S.t; Snd.toot();
    if (S.zoom && !S.fetched && !ship.onWays) fetchTap();
  }

  // ---------------- 滑走中 ----------------
  function pushShip() {
    const rapid = S.t - S.lastPushT < 0.4; S.lastPushT = S.t;
    const dv = rapid ? 9 : 6.5;
    ship.vx += dv * CS; ship.vy += dv * SN;
    S.pushN++; S.pushFx = 1;
    S.cheer = Math.max(S.cheer, 0.6); S.cheerTarget = Math.max(S.cheerTarget, 0.6);
    Snd.whoosh();
    const [bx, by] = L2W(-300, -60);
    for (let k = 0; k < 5; k++) steams.push({ x: bx - R(0, 20), y: by + R(-30, 30), vx: R(30, 80), vy: R(-10, 10), r: R(3, 6), gr: R(6, 10), life: 0, max: 0.5 });
  }
  function startBath() {
    S.bath = true; tag('bath'); Snd.quack();
    const [sx] = L2W(400, 0);
    for (let i = 0; i < 5; i++) ducks.push({ x: sx + R(-120, 90), z: R(4, 40), ph: R(0, TAU), s: i === 0 ? 1.3 : R(0.7, 1), vx: R(-6, 6), t0: S.t + i * 0.25 });
    for (let i = 0; i < 14; i++) steams.push({ x: sx + R(-140, 60), y: -2, vx: R(-6, 6), vy: -R(14, 30), r: R(8, 14), gr: R(8, 14), life: -i * 0.15, max: R(2.5, 3.5) });
  }

  function heldPose() {
    const a = SLOPE + ship.tilt, c = Math.cos(a), s = Math.sin(a);
    const ox = PIV0[0] - (PIVOT_LX * c - CRADLE * s), oy = PIV0[1] - (PIVOT_LX * s + CRADLE * c);
    setShipOrigin(ox, oy, a);
  }

  function update(dt) {
    S.t += dt;
    S.idle += dt;
    for (let i = timers.length - 1; i >= 0; i--) if (S.t >= timers[i].t) { const f = timers[i].fn; timers.splice(i, 1); f(); }
    if (S.fade > 0 && S.fadeOut < 0) S.fade = Math.max(0, S.fade - dt * 1.2);
    if (S.fadeOut >= 0) { S.fadeOut += dt; S.fade = Math.min(1, S.fadeOut * 2.2); if (S.fadeOut > 0.6) { resetState(); S.fade = 1; } }

    // 長押しの進行
    if (ptr.tg) holdAct(ptr.tg, S.t - ptr.t0);

    // ---- 進水前 ----
    if (ship.held) {
      ship.tilt += (S.tiltTarget - ship.tilt) * (1 - Math.exp(-dt * 5));
      heldPose();
      // 放っておくと係の人が順番どおりに外して、綱を切る（60秒以内に必ず進水）
      const auto = (S.idle > AUTO_IDLE || S.t > AUTO_T) && S.charge < 0 && !ptr.tg;
      if (auto && S.t > S.autoNext) {
        S.autoNext = S.t + 1.3;
        const i = nextProp();
        if (i >= 0) removeProp(i, true);
        else if (S.axeStuck > 0) axeTug();
        else if (!rope.cut && S.tCut < 0) doCut(1);
      }
      if (S.releaseAt >= 0 && S.t >= S.releaseAt) release();
    }
    for (const p of S.props) {
      if (p.state === 'fall') { p.ft += dt; if (p.ft > 1.1) p.state = 'gone'; }
    }
    if (S.tCut >= 0) {
      const tc = S.t - S.tCut;
      S.axe = clamp(tc / 0.2, 0, 1);
      if (!rope.cut && tc >= 0.2) cutRope();
      if (S.kusuT < 0 && ((S.tBreak >= 0 && S.t - S.tBreak > 0.12) || tc > 1.5)) openKusudama();
      else if (S.kusuEarly && S.emptyPopT < 0 && ((S.tBreak >= 0 && S.t - S.tBreak > 0.12) || tc > 1.5)) emptyPop();
      if (ship.held && tc >= 2.2 && S.releaseAt < 0 && (!S.soft || !rope.bottle || tc > 6)) {
        if (propsLeft() === 0) release();
        else if (S.phase !== 'wait') {
          // 止め具が残っている：ギシッと動きかけて止まる
          S.phase = 'wait'; S.waitT = S.t; Snd.creak(); cam.shake = Math.max(cam.shake, 4);
          S.cheerOffT = S.t + 1.2;
          for (const p of S.props) if (p.state === 'in') p.wob = 1;
        }
      }
    }
    if (S.cheerOffT >= 0 && S.t > S.cheerOffT) { S.cheerOffT = -1; S.cheerTarget = 0; }
    for (const p of S.props) p.wob = Math.max(0, p.wob - dt * 1.5);
    S.kusuWob = Math.max(0, S.kusuWob - dt * 1.4);
    S.axeWob = Math.max(0, S.axeWob - dt * 2);
    S.pushFx = Math.max(0, S.pushFx - dt * 3);
    S.fixFlash = Math.max(0, S.fixFlash - dt * 0.8);
    S.seaE *= Math.exp(-dt / 11);
    S.wet *= Math.exp(-dt / 45);

    // ---- 滑走中のブレーキ（途中で止める） ----
    if (S.brake) {
      S.brakeUsed = true;
      if (S.t - S.squeakT > 0.3) { S.squeakT = S.t; Snd.squeak(); }
      const sp = Math.hypot(ship.vx, ship.vy);
      let wetStern = 0; for (let i = NST - 1; i >= 0 && STX[i] > 150; i--) wetStern = Math.max(wetStern, ship.sub[i]);
      if (ship.onWays && sp < 8 && wetStern > 2) { S.bathT += dt; if (S.bathT > 0.5 && !S.bath) startBath(); }
      if (Math.random() < 0.5 && ship.onWays) { const [wx, wy] = L2W(R(-280, 240), CRADLE); smokes.push({ x: wx, y: wy, vx: R(-10, 10), vy: R(-26, -10), r: R(4, 7), gr: R(10, 16), life: 0, max: R(1, 1.8) }); }
    }

    let rem = dt;
    while (rem > 1e-6) { const h = Math.min(rem, 1 / 240); shipStep(h); rem -= h; }
    if (!ship.held) { ship.c = Math.cos(ship.a); ship.s = Math.sin(ship.a); }
    rem = dt;
    while (rem > 1e-6) { const h = Math.min(rem, 1 / 120); hfStep(h); rem -= h; }
    emitSpray(dt);
    stepParticles(dt);
    stepRope(dt);
    stepCelebration(dt);
    stepExtras(dt);
    // 浮いた木材
    for (const tb of timbers) { if (tb.delay > 0) tb.delay -= dt; else tb.x += tb.vx * dt * 0.3; }

    // 余韻
    if (S.phase === 'free' && S.t - ship.freeT > 5 && Math.abs(ship.vx) < 8) { S.phase = 'calm'; S.calmT = S.t; }
    if (S.phase === 'calm') {
      if (!pendingFix() && S.doneT < 0) finishRound();
      if (S.doneT >= 0) S.replay = Math.min(1, Math.max(0, (S.t - S.doneT - 3.5) * 0.8));
      else S.replay = Math.min(1, Math.max(0, (S.t - S.calmT - 20) * 0.8)); // 直さなくても、もう一回はできる
    }
    if (S.zoom && !S.fetched && !ship.onWays) {
      if (ship.x > shipRestX() + 330) S.far = true;
      if (S.far && ship.x < shipRestX() + 300) { fetchDone(); ship.vx *= 0.5; }
    }
    // タグボートが寄ってくる
    if (S.phase === 'free' || S.phase === 'calm') {
      if (S.zoom && !S.fetched) { tugs[0].tx = ship.x + 470; tugs[1].tx = ship.x + 420; }
      else { tugs[0].tx = ship.x + 470; tugs[1].tx = ship.x + 150; }
    }
    for (const tg of tugs) {
      tg.x += clamp((tg.tx - tg.x) * 0.5, -55, 55) * dt * (tg.push ? 2 : 1); tg.ph += dt;
      if (tg.push) tg.push = Math.max(0, tg.push - dt * 1.5);
    }

    // 歓声
    S.cheer += (S.cheerTarget - S.cheer) * (1 - Math.exp(-dt * 2));
    if (S.cheerTarget > 0 && S.slapT && S.t - S.slapT > 12 && S.cheerTarget > 0.35) S.cheerTarget = 0.35;
    S.flash = Math.max(0, S.flash - dt * 3);
    S.splashZoom = Math.max(0, S.splashZoom - dt * 0.08);
    if (ship.onWays && !ship.held) Snd.slideLevel(Math.hypot(ship.vx, ship.vy));
    if (!ship.onWays && S.slideSnd !== 'off') { Snd.stopSlide(); S.slideSnd = 'off'; }
    updateCam(dt);
  }
  function pendingFix() { return Math.abs(S.trimD) > 0.5 || (S.zoom && !S.fetched && S.far); }

  // ---------------- 追加の演出（傘・虹・放水・花火・あひる・かもめ） ----------------
  function stepExtras(dt) {
    // 放水（大成功のお祝い）
    if (S.t - S.saluteT < S.saluteDur) {
      for (const tg of tugs) {
        const y = surfY(tg.x) + tg.y - 36 * tg.s;
        const dir = ship.x < tg.x ? -1 : 1;
        for (let k = 0; k < 2; k++) if (drops.length < LIM.drops) drops.push({ x: tg.x + 6 * tg.flip * tg.s, y, vx: dir * R(70, 120), vy: -R(250, 310), life: 0, max: R(1.4, 1.8), s: R(1.4, 2.6) });
      }
    }
    for (const tg of tugs) {
      if (tg.spray && S.t - tg.spray < 1.2) {
        const y = surfY(tg.x) + tg.y - 36 * tg.s;
        for (let k = 0; k < 2; k++) drops.push({ x: tg.x + 6 * tg.flip * tg.s, y, vx: R(-90, -50), vy: -R(200, 260), life: 0, max: R(1.2, 1.6), s: R(1.2, 2.2) });
      }
    }
    // 濡れた船からしずく
    if (S.wet > 0.15 && ship.held && Math.random() < S.wet * 0.6) {
      const [wx, wy] = L2W(R(-380, 380), R(-6, 0));
      drops.push({ x: wx, y: wy, vx: 0, vy: R(0, 20), life: 0, max: 0.7, s: R(1, 1.8) });
    }
    // 長押し中の海のふくらみ（泡）
    if (S.seaHold) {
      const p = S.seaHold.p;
      if (Math.random() < 0.3 + p) bubbles.push({ x: S.seaHold.x + R(-14, 14) * (1 + p * 2), y: surfY(S.seaHold.x) + R(0, 30), vy: -R(30, 70), r: R(1.5, 4), life: 0 });
      hfImpulse(S.seaHold.x, -2.0 * p * dt * 60 * 0.12, 2);
    }
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i]; b.life += dt; b.y += b.vy * dt;
      if (b.y < surfY(b.x) - 2 || b.life > 2) { bubbles[i] = bubbles[bubbles.length - 1]; bubbles.pop(); }
    }
    // 花火
    for (let i = fireworks.length - 1; i >= 0; i--) { const f = fireworks[i]; f.life += dt; if (f.life > 3) fireworks.splice(i, 1); }
    // あひる
    for (const d of ducks) { d.x += d.vx * dt; d.ph += dt; }
    // かもめが止まりに来る
    // 失敗の修理の目印は描画側で
  }
  function launchFirework() {
    const x = ship.x + R(-500, 500), y = R(-620, -420);
    const cols = ['#ff5a6a', '#ffd23f', '#6ad0ff', '#7dff9a', '#ff9af0'];
    const col = cols[(Math.random() * cols.length) | 0];
    fireworks.push({ x, y, col, life: 0 });
    for (let k = 0; k < 46; k++) { const a = k / 46 * TAU, sp = R(110, 150); glints.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40, life: 0, max: R(0.9, 1.3), c: col }); }
    for (let k = 0; k < 4; k++) steams.push({ x: x + R(-10, 10), y: y + R(-10, 10), vx: R(-8, 8), vy: R(-4, 4), r: R(14, 22), gr: R(16, 26), life: 0, max: R(2, 3) });
    Snd.firework();
  }

  // ---------------- 結果（スタンプ帳） ----------------
  function finishRound() {
    S.doneT = S.t;
    if (S.zoom) tag('zoom');
    else if (S.grade >= 3) tag('great');
    else if (S.grade === 2) tag('good');
    else tag('meh');
    if (rope.bottle) tag('bottle');
    const got = STAMP_KEYS.filter(k => S.tags[k]);
    const book = loadBook();
    const fresh = got.filter(k => !book[k]);
    for (const k of got) book[k] = (book[k] || 0) + 1;
    book._plays = (book._plays || 0) + 1;
    saveBook(book);
    const stars = S.zoom ? 2 : clamp(S.grade, 1, 3);
    S.board = { t0: S.t + 1.2, got, fresh, book, stars };
    setTimeout0(() => Snd.stamp(), 1.4);
  }
  const BOOK_KEY = 'f75_launch_book_v1';
  function loadBook() { try { return JSON.parse(localStorage.getItem(BOOK_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function saveBook(b) { try { localStorage.setItem(BOOK_KEY, JSON.stringify(b)); } catch (e) {} }

  function cam0x() { return cssW < cssH ? CAM0X - 30 : CAM0X; } // 縦向きは式台の階段まで入れる
  function viewHalf() { const z = Z0 * cam.z; return [W / 2 / z, H / 2 / z]; }
  function updateCam(dt) {
    const portrait = cssW < cssH;
    const c0 = cam0x();
    let tx = c0, ty = CAM0Y, tz = 1, rate = 0.9;
    const tc = S.tCut >= 0 ? S.t - S.tCut : -1;
    const cutTy = portrait ? -205 : -182, cutTz = portrait ? 1.75 : 1.7;
    if (S.charge >= 0 && !rope.cut) {
      // 斧を長押ししている間、だんだん式台に寄っていく
      const k = smooth(clamp(S.charge / 0.9, 0, 1));
      tx = lerp(c0, 312, k); ty = lerp(CAM0Y, cutTy, k); tz = lerp(1, cutTz, k); rate = 3.0;
    } else if (tc >= 0 && tc < 2.9) { tx = 312; ty = cutTy; tz = cutTz; rate = 3.0; }
    else if (S.axeStuck > 0 && S.t - S.axeStuckT < 2.6) { tx = 300; ty = cutTy; tz = cutTz * 0.9; rate = 3.0; }
    else if (S.t - S.kusuZoomT < 2.6) { tx = 300; ty = portrait ? -215 : -200; tz = portrait ? 1.6 : 1.55; rate = 3.0; }
    else if (S.soft && rope.bottle && ship.held && tc < 6) { tx = 312; ty = cutTy; tz = cutTz * 0.85; rate = 2.0; }
    else if (!ship.held) {
      tx = Math.max(c0, ship.x + (portrait ? 90 : 190));
      if (S.phase === 'calm' || S.phase === 'free') tx = ship.x + (portrait ? 10 : -110);
      rate = S.phase === 'slide' ? 1.4 : 0.8;
    }
    tz *= 1 - 0.08 * smooth(clamp(S.splashZoom * 1.4, 0, 1));
    const k = 1 - Math.exp(-dt * rate);
    cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k;
    cam.z += (tz - cam.z) * (1 - Math.exp(-dt * (tz > cam.z ? 3.2 : 1.1)));
    const [hw] = viewHalf();
    cam.x = clamp(cam.x, -600 + hw, WORLD_R - 200 - hw);
    cam.shake *= Math.exp(-dt * 3);
    cam.sx = (Math.random() - 0.5) * cam.shake; cam.sy = (Math.random() - 0.5) * cam.shake;
  }

  // ================================================================
  //  render
  // ================================================================
  let curP = 1;
  function applyCam(p) {
    curP = p;
    const z = Z0 * cam.z;
    const cx = REFX + (cam.x + cam.sx - REFX) * p;
    ctx.setTransform(z, 0, 0, z, W / 2 - cx * z, H / 2 - (cam.y + cam.sy) * z);
  }
  function view() { // world rect for parallax 1
    const [hw, hh] = viewHalf();
    return [cam.x - hw - 20, cam.y - hh - 20, cam.x + hw + 20, cam.y + hh + 20];
  }
  function w2s(x, y) { const z = Z0 * cam.z; return [W / 2 + (x - cam.x - cam.sx) * z, H / 2 + (y - cam.y - cam.sy) * z]; }

  // 遠景の水面のきらめき
  const GLIT = []; { const r = rng(9); for (let i = 0; i < 110; i++) GLIT.push([r() * 2 - 1, r(), r() * TAU, 0.5 + r()]); }
  const NRIP = []; { const r = rng(21); for (let i = 0; i < 520; i++) { const v = r(); NRIP.push([QUAY - 100 + r() * (WORLD_R - QUAY + 100), 4 + v * v * 700, 10 + r() * 40, r() * TAU, r() < 0.5]); } }

  function render() {
    if (PROF) pmark(null);
    const z = Z0 * cam.z;
    const [vx0, vy0, vx1, vy1] = view();
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    // ---- sky ----
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const hy = H / 2 + (HORIZON - cam.y - cam.sy) * z;
    let gr = ctx.createLinearGradient(0, hy - 1150 * z, 0, hy);
    gr.addColorStop(0, '#2a66ad'); gr.addColorStop(0.45, '#5a97d2'); gr.addColorStop(0.8, '#a9cbe6'); gr.addColorStop(1, '#dde9ef');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, W, Math.max(0, hy + 4));
    // sun
    applyCam(0.04);
    const sunX = REFX - 520, sunY = -620;
    ctx.drawImage(SP.sun, sunX - 420, sunY - 420, 840, 840);
    // clouds
    applyCam(0.1);
    drawClouds();
    if (PROF) pmark('drawClouds');
    // gulls far
    // hills
    applyCam(0.35);
    blit(ctx, SP.hills);
    if (PROF) pmark('blitSP.hills');
    // far sea (screen space fill)
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const y0s = H / 2 + (0 - cam.y - cam.sy) * z;
    gr = ctx.createLinearGradient(0, hy, 0, Math.max(hy + 1, y0s + 300 * z));
    gr.addColorStop(0, '#b9cfd8'); gr.addColorStop(0.12, '#8fb4c4'); gr.addColorStop(0.45, '#5f91a6'); gr.addColorStop(1, '#3a6f86');
    ctx.fillStyle = gr; ctx.fillRect(0, hy, W, H - hy);
    drawGlitter(hy, y0s, z);
    if (PROF) pmark('drawGlitter');
    // 遠くの物
    applyCam(0.6);
    drawDistant();
    if (PROF) pmark('drawDistant');
    applyCam(1);
    drawFarWaves(vx0, vx1);
    if (PROF) pmark('drawFarWaves');
    drawRainbow();
    drawRingsHalf(false);
    if (PROF) pmark('drawRingsHalf');
    // yard
    blit(ctx, SP.yard);
    if (PROF) pmark('blitSP.yard');
    drawGulls();
    if (PROF) pmark('drawGulls');
    // slipway
    blit(ctx, SP.slip);
    if (PROF) pmark('blitSP.slip');
    // smoke behind ship
    // ship
    drawShip();
    if (PROF) pmark('drawShip');
    drawProps();
    drawPerched();
    drawRope();
    if (PROF) pmark('drawRope');
    drawNearWater(vx0, vx1, vy1);
    if (PROF) pmark('drawNearWater');
    drawSeaCharge();
    drawTimbers();
    drawDucks();
    if (PROF) pmark('drawTimbers');
    drawTugs();
    if (PROF) pmark('drawTugs');
    drawSmoke();
    if (PROF) pmark('drawSmoke');
    // ceremony stand + people
    blit(ctx, SP.stand);
    if (PROF) pmark('blitSP.stand');
    drawStandPeople();
    drawStandUmbrellas();
    drawBigAxe();
    drawChargeRing();
    if (PROF) pmark('drawStandPeople');
    drawForeground(vx0, vx1, vy1);
    if (PROF) pmark('drawForeground');
    drawCrowd(vx0, vx1);
    drawCrowdUmbrellas();
    if (PROF) pmark('drawCrowd');
    // celebration & splash on top
    drawStreamers();
    if (PROF) pmark('drawStreamers');
    drawSplash();
    if (PROF) pmark('drawSplash');
    drawConfetti();
    if (PROF) pmark('drawConfetti');
    drawBalloons();
    if (PROF) pmark('drawBalloons');
    drawBirds();
    if (PROF) pmark('drawBirds');
    drawGlints();
    if (PROF) pmark('drawGlints');
    drawSteam();
    if (PROF) pmark('drawSteam');
    // UI
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
    drawHint();
    if (PROF) pmark('drawHint');
    drawBoard();
    drawReplay();
    if (PROF) pmark('drawReplay');
    if (S.fade > 0) { ctx.globalAlpha = S.fade; ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
  }

  const CLOUDS = [[-500, -640, 1.25, 0], [200, -560, 1.0, 1], [780, -700, 1.4, 2], [1300, -600, 1.1, 3], [-1000, -520, 0.9, 1], [1850, -690, 1.3, 0], [480, -860, 1.5, 3], [-200, -900, 1.2, 2], [1500, -930, 1.3, 1]];
  function drawClouds() {
    const drift = S.t * 3;
    for (const [x, y, s, i] of CLOUDS) {
      const sp = SP.clouds[i];
      let xx = x + drift * s; xx = ((xx + 1500) % 3800) - 1500;
      ctx.drawImage(sp.c, xx + sp.x0 * s, y + sp.y0 * s, sp.w * s, sp.h * s);
    }
  }
  function drawGlitter(hy, y0s, z) {
    const sunSX = W / 2 + ((REFX - 520) - (REFX + (cam.x - REFX) * 0.04)) * z;
    ctx.fillStyle = '#ffffff';
    for (const [u, v, ph, s] of GLIT) {
      const a = Math.sin(S.t * 2.6 + ph * 3) ;
      if (a < 0.4) continue;
      const vy = Math.pow(v, 1.7);
      const y = lerp(hy + 2, y0s + 40 * z, vy);
      const x = sunSX + u * (60 + 520 * vy) * z;
      ctx.globalAlpha = (a - 0.4) * 1.2 * (0.35 + 0.65 * (1 - vy));
      ctx.fillRect(x, y, (3 + 14 * vy) * s * z, Math.max(1, 0.9 * z));
    }
    ctx.globalAlpha = 1;
  }
  function drawDistant() {
    // 防波堤と灯台
    ctx.fillStyle = '#9aa7ad'; ctx.fillRect(1650, HORIZON + 10, 520, 4);
    ctx.fillStyle = '#e04030'; ctx.fillRect(2150, HORIZON - 14, 6, 24);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(2150, HORIZON - 6, 6, 3);
    ctx.fillStyle = '#444'; ctx.fillRect(2149, HORIZON - 17, 8, 3);
    // 停泊中の船
    ctx.fillStyle = '#5d6a74';
    ctx.beginPath(); ctx.moveTo(1250, HORIZON + 22); ctx.lineTo(1395, HORIZON + 22); ctx.lineTo(1400, HORIZON + 14); ctx.lineTo(1245, HORIZON + 14); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e2e6e8'; ctx.fillRect(1370, HORIZON + 4, 18, 10);
    ctx.fillStyle = '#6d7a84'; ctx.fillRect(500, HORIZON + 30, 60, 3); ctx.fillRect(545, HORIZON + 24, 8, 6);
  }
  function drawFarWaves(vx0, vx1) {
    ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let k = 0; k < 9; k++) {
      const y = lerp(HORIZON + 8, -6, (k / 8) ** 1.4);
      const off = (S.t * (8 + k * 3) + k * 137) % 90;
      for (let x = Math.max(QUAY - 100, vx0) - off; x < vx1; x += 90) { ctx.moveTo(x, y); ctx.lineTo(x + 18 + k * 3, y); }
    }
    ctx.stroke();
  }
  function drawRingsHalf(near) {
    if (!rings.length) return;
    for (const r of rings) {
      const a = r.a * (1 - r.life / r.max) * Math.min(1, r.life * 2);
      if (a <= 0.01) continue;
      for (let k = 0; k < 3; k++) {
        const rr = r.r * (1 - k * 0.07);
        ctx.lineWidth = (near ? 3.2 : 1.8) * (1 - k * 0.25);
        ctx.strokeStyle = `rgba(235,248,255,${(a * (near ? 0.32 : 0.22) * (1 - k * 0.3)).toFixed(3)})`;
        ctx.beginPath();
        if (near) ctx.ellipse(r.x, surfY(r.x) + 2, rr, rr * 0.22, 0, 0.05, Math.PI - 0.05);
        else ctx.ellipse(r.x, 0, rr, rr * 0.08, 0, Math.PI + 0.05, TAU - 0.05);
        ctx.stroke();
      }
    }
  }

  function drawShip() {
    const [ox, oy] = shipOrigin();
    ctx.save();
    ctx.translate(ox, oy); ctx.rotate(ship.a);
    if (ship.onWays) { if (Math.abs(ship.tilt) < 0.002) blit(ctx, SP.cradle); else drawTiltCradle(); }
    blit(ctx, SP.ship);
    if (S.wet > 0.15) { ctx.globalAlpha = S.wet * 0.14; ctx.fillStyle = '#cfe8ff'; ctx.fill(HULL); ctx.globalAlpha = S.wet * 0.5; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.2; ctx.beginPath(); for (let x = -380; x < 380; x += 47) { ctx.moveTo(x, -90 + (x % 3) * 4); ctx.lineTo(x + 3, -60 + (x % 5) * 3); } ctx.stroke(); ctx.globalAlpha = 1; }
    drawFlags();
    drawBanner();
    drawKusudama();
    drawEnsign();
    ctx.restore();
  }
  function drawTiltCradle() {
    // 傾いた船の下の進水台（片側がつぶれ、反対側がすき間）
    const yb = x => Math.max(1.5, CRADLE - (x - PIVOT_LX) * ship.tilt);
    const x0 = -306, x1 = 256;
    const gr = ctx.createLinearGradient(0, 0, 0, 24);
    gr.addColorStop(0, '#a8784a'); gr.addColorStop(1, '#6e4626');
    ctx.fillStyle = gr;
    ctx.beginPath(); ctx.moveTo(x0, 6); ctx.lineTo(x1, 6); ctx.lineTo(x1, yb(x1)); ctx.lineTo(x0, yb(x0)); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#c4935e';
    for (let x = -298; x < 250; x += 19) { const h = Math.min(7, yb(x) * 0.45); ctx.fillRect(x, 0, 11, h); }
    // つぶれた側の木くず
    ctx.fillStyle = 'rgba(70,40,15,0.55)';
    for (let x = -298; x < 250; x += 19) { if (yb(x) < 9) ctx.fillRect(x - 2, yb(x) - 2, 15, 2); }
  }
  function drawBanner() {
    if (S.bannerT < 0 || S.t < S.bannerT) return;
    // くす玉から垂れ幕（文字なし：船と太陽の絵）
    const [cx, cy] = KUSU_L;
    const e = smooth(clamp((S.t - S.bannerT) / 1.0, 0, 1));
    const len = 108 * e, w = 24, x = cx - w / 2, y = cy + 2;
    const sw = Math.sin(S.t * 2.2) * 1.2;
    ctx.save(); ctx.translate(cx, y); ctx.rotate(sw * 0.02); ctx.translate(-cx, -y);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, w, len);
    ctx.fillStyle = '#e8323f'; ctx.fillRect(x, y, 2.4, len); ctx.fillRect(x + w - 2.4, y, 2.4, len);
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, len); ctx.clip();
    ctx.fillStyle = '#e8323f'; ctx.beginPath(); ctx.arc(cx, y + 20, 7, 0, TAU); ctx.fill();
    ctx.fillStyle = '#1f3f6a'; ctx.beginPath(); ctx.moveTo(x + 4, y + 52); ctx.lineTo(x + w - 3, y + 50); ctx.lineTo(x + w - 6, y + 60); ctx.lineTo(x + 6, y + 60); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.fillRect(x + w - 10, y + 44, 5, 6);
    ctx.fillStyle = '#3fa7ff'; for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.ellipse(x + 5 + k * 7, y + 64, 3.5, 1.4, 0, 0, TAU); ctx.fill(); }
    ctx.fillStyle = '#ffd23f'; for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.arc(x + 6 + k * 6, y + 80 + (k % 2) * 6, 2.4, 0, TAU); ctx.fill(); }
    ctx.fillStyle = '#ff8fb8'; for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.arc(x + 8 + k * 5, y + 95 + (k % 2) * 4, 2.2, 0, TAU); ctx.fill(); }
    ctx.restore();
    ctx.fillStyle = '#c8a050'; ctx.fillRect(x - 1, y + len - 2, w + 2, 3);
    ctx.restore();
  }
  // 満艦飾
  const FLAGLINE = [[-417, -142], [-351, -184], [-188, -160], [20, -160], [124, -160], [291, -216], [405, -138]];
  const FLAGC = [['#e8323f', '#ffffff'], ['#ffd23f', '#1f5fa8'], ['#1f5fa8', '#ffffff'], ['#ffffff', '#e8323f'], ['#ffd23f', '#e8323f'], ['#000000', '#ffd23f'], ['#e8323f', '#ffd23f'], ['#1f5fa8', '#e8323f']];
  let FLAGS = null;
  function buildFlags() {
    FLAGS = [];
    let k = 0;
    for (let s = 0; s < FLAGLINE.length - 1; s++) {
      const [ax, ay] = FLAGLINE[s], [bx, by] = FLAGLINE[s + 1];
      const len = Math.hypot(bx - ax, by - ay), n = Math.floor(len / 11);
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        const sag = Math.sin(t * Math.PI) * len * 0.05;
        FLAGS.push({ x: lerp(ax, bx, t), y: lerp(ay, by, t) + sag, ci: k % FLAGC.length, type: (k * 7 + (k >> 3)) % 4, ph: k * 0.7 });
        k++;
      }
    }
  }
  function drawFlags() {
    if (!FLAGS) buildFlags();
    ctx.strokeStyle = 'rgba(60,60,60,0.7)'; ctx.lineWidth = 0.5;
    ctx.beginPath();
    for (let s = 0; s < FLAGLINE.length - 1; s++) {
      const [ax, ay] = FLAGLINE[s], [bx, by] = FLAGLINE[s + 1];
      const len = Math.hypot(bx - ax, by - ay);
      ctx.moveTo(ax, ay); ctx.quadraticCurveTo((ax + bx) / 2, (ay + by) / 2 + len * 0.1, bx, by);
    }
    ctx.stroke();
    const wind = Math.min(1, 0.4 + Math.abs(ship.vx) / 80);
    const w = 7, hgt = 8.5;
    for (let pass = 0; pass < 2; pass++) {
      for (let ci = 0; ci < FLAGC.length; ci++) {
        ctx.fillStyle = FLAGC[ci][pass];
        ctx.beginPath();
        for (const f of FLAGS) {
          if (f.ci !== ci) continue;
          const sw = Math.sin(S.t * 6 + f.ph) * 1.2 * wind;
          const x0 = f.x - w / 2, y0 = f.y;
          if (pass === 0) { ctx.moveTo(x0, y0); ctx.lineTo(x0 + w, y0); ctx.lineTo(x0 + w + sw, y0 + hgt); ctx.lineTo(x0 + sw, y0 + hgt); }
          else if (f.type === 0) { ctx.moveTo(x0, y0 + hgt * 0.5); ctx.lineTo(x0 + w, y0 + hgt * 0.5); ctx.lineTo(x0 + w + sw, y0 + hgt); ctx.lineTo(x0 + sw, y0 + hgt); }
          else if (f.type === 1) { ctx.moveTo(x0 + w * 0.5, y0); ctx.lineTo(x0 + w, y0); ctx.lineTo(x0 + w + sw, y0 + hgt); ctx.lineTo(x0 + w * 0.5 + sw, y0 + hgt); }
          else if (f.type === 2) { ctx.moveTo(x0 + w * 0.3, y0 + hgt * 0.3); ctx.lineTo(x0 + w * 0.7, y0 + hgt * 0.3); ctx.lineTo(x0 + w * 0.7 + sw * 0.7, y0 + hgt * 0.7); ctx.lineTo(x0 + w * 0.3 + sw * 0.7, y0 + hgt * 0.7); }
          else { ctx.moveTo(x0, y0); ctx.lineTo(x0 + w, y0 + hgt); ctx.lineTo(x0 + sw, y0 + hgt); }
          ctx.closePath();
        }
        ctx.fill();
      }
    }
  }
  function drawEnsign() {
    // 船尾の日の丸
    const x = 405, y = -138, sw = Math.sin(S.t * 5) * 1.2;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 9, y + sw, x + 18, y + 1 + sw); ctx.lineTo(x + 18, y + 13 + sw); ctx.quadraticCurveTo(x + 9, y + 12 + sw, x, y + 12); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#d0102c'; ctx.beginPath(); ctx.arc(x + 9, y + 6.5 + sw * 0.6, 3.6, 0, TAU); ctx.fill();
  }
  function drawKusudama() {
    const [cx, cy] = KUSU_L, r = 15;
    ctx.strokeStyle = '#ccc'; ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.moveTo(cx, -137); ctx.lineTo(cx, cy - r); ctx.stroke();
    const tk = S.kusuT >= 0 ? S.t - S.kusuT : -1;
    ctx.save();
    if (S.kusuWob > 0) { const w = Math.sin(S.t * 15) * 0.32 * S.kusuWob; ctx.translate(cx, -137); ctx.rotate(w); ctx.translate(-cx, 137); }
    const peek = tk < 0 ? Math.max(S.kusuPeek, S.t - S.kusuPeekT < 1.3 ? Math.sin(clamp((S.t - S.kusuPeekT) / 1.3, 0, 1) * Math.PI) : 0) : 0;
    if (peek > 0.02) { drawKusuOpen(cx, cy, r, peek * 0.42, true); ctx.restore(); return; }
    const ballGrad = (x0, y0) => {
      const gr = ctx.createRadialGradient(x0 - r * 0.4, y0 - r * 0.45, 1, x0, y0, r);
      gr.addColorStop(0, '#fff6c8'); gr.addColorStop(0.35, '#f1c64a'); gr.addColorStop(0.8, '#c48e1c'); gr.addColorStop(1, '#8a5f10');
      return gr;
    };
    if (tk < 0) {
      // 房
      ctx.lineWidth = 1.1;
      for (let k = -3; k <= 3; k++) {
        ctx.strokeStyle = k % 2 ? '#ffffff' : '#e8323f';
        const sw = Math.sin(S.t * 2 + k) * 1.2;
        ctx.beginPath(); ctx.moveTo(cx + k * 1.4, cy + r - 1); ctx.quadraticCurveTo(cx + k * 1.8 + sw, cy + r + 8, cx + k * 2 + sw * 1.5, cy + r + 16); ctx.stroke();
      }
      ctx.fillStyle = ballGrad(cx, cy); ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#e8323f'; ctx.lineWidth = 2.2;
      ctx.beginPath(); ctx.ellipse(cx, cy, r * 0.32, r, 0, 0, TAU); ctx.stroke();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(cx - r, cy); ctx.quadraticCurveTo(cx, cy + 5, cx + r, cy); ctx.stroke();
      ctx.strokeStyle = 'rgba(80,50,0,0.6)'; ctx.lineWidth = 0.6;
      ctx.beginPath(); ctx.moveTo(cx, cy - r); ctx.lineTo(cx, cy + r); ctx.stroke();
    } else {
      const e = Math.min(1, tk / 0.5);
      const ang = (1 - Math.pow(1 - e, 3)) * 1.35 + Math.sin(tk * 7) * Math.exp(-tk * 2.5) * 0.12;
      drawKusuOpen(cx, cy, r, ang, false);
    }
    ctx.restore();
  }
  function drawKusuOpen(cx, cy, r, ang, dove) {
    const ballGrad = (x0, y0) => {
      const gr = ctx.createRadialGradient(x0 - r * 0.4, y0 - r * 0.45, 1, x0, y0, r);
      gr.addColorStop(0, '#fff6c8'); gr.addColorStop(0.35, '#f1c64a'); gr.addColorStop(0.8, '#c48e1c'); gr.addColorStop(1, '#8a5f10');
      return gr;
    };
    {
      if (dove) {
        // すき間からハトがのぞく
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(cx, cy + 2 - ang * 10, 6, 0, TAU); ctx.fill();
        ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(cx - 2, cy - ang * 10, 1, 0, TAU); ctx.fill();
        ctx.fillStyle = '#f0a030'; ctx.beginPath(); ctx.moveTo(cx - 5.5, cy + 1.5 - ang * 10); ctx.lineTo(cx - 9, cy + 2.6 - ang * 10); ctx.lineTo(cx - 5.5, cy + 3.6 - ang * 10); ctx.fill();
      }
      const hx = cx, hy = cy - r;
      for (const side of [-1, 1]) {
        ctx.save(); ctx.translate(hx, hy); ctx.rotate(-side * ang); ctx.translate(-hx, -hy);
        // 内側
        ctx.fillStyle = '#f7ecd0';
        ctx.beginPath(); ctx.ellipse(cx, cy, r * 0.3, r, 0, side < 0 ? Math.PI / 2 : -Math.PI / 2, side < 0 ? Math.PI * 1.5 : Math.PI / 2); ctx.fill();
        ctx.fillStyle = ballGrad(cx, cy);
        ctx.beginPath();
        if (side < 0) { ctx.arc(cx, cy, r, Math.PI / 2, Math.PI * 1.5); ctx.ellipse(cx, cy, r * 0.3, r, 0, -Math.PI / 2, Math.PI / 2, false); }
        else { ctx.arc(cx, cy, r, -Math.PI / 2, Math.PI / 2); ctx.ellipse(cx, cy, r * 0.3, r, 0, Math.PI / 2, Math.PI * 1.5, false); }
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#e8323f'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(cx, cy, r - 1, side < 0 ? Math.PI * 0.6 : -Math.PI * 0.4, side < 0 ? Math.PI * 1.4 : Math.PI * 0.4); ctx.stroke();
        ctx.restore();
      }
    }
  }
  function drawRope() {
    const n = rope.n;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = '#f4efe2'; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(rope.px[0], rope.py[0]);
    for (let i = 1; i < n; i++) ctx.lineTo(rope.px[i], rope.py[i]);
    ctx.stroke();
    ctx.strokeStyle = '#d0202e'; ctx.lineWidth = 2.6; ctx.setLineDash([2.2, 2.6]);
    ctx.stroke(); ctx.setLineDash([]);
    // ヒントの光（止め具をぜんぶ外したら綱が光る）
    if (S.phase === 'ready' && S.idle > 1.5 && propsLeft() === 0 && S.axeStuck === 0 && S.charge < 0) {
      const p = 0.5 + 0.5 * Math.sin(S.t * 4);
      ctx.strokeStyle = `rgba(255,250,200,${0.15 + 0.3 * p})`; ctx.lineWidth = 7 + p * 4;
      ctx.beginPath(); ctx.moveTo(rope.px[0], rope.py[0]); for (let i = 1; i < n; i++) ctx.lineTo(rope.px[i], rope.py[i]); ctx.stroke();
    }
    // 切れ端（支綱台）
    if (rope.cut) {
      ctx.strokeStyle = '#f4efe2'; ctx.lineWidth = 2.6;
      ctx.beginPath(); ctx.moveTo(POST[0], POST[1]); ctx.lineTo(POST[0] + 3, POST[1] - 5); ctx.stroke();
    }
    // シャンパン
    if (rope.bottle) {
      const x = rope.px[n - 1], y = rope.py[n - 1];
      const ang = Math.atan2(rope.py[n - 1] - rope.py[n - 2], rope.px[n - 1] - rope.px[n - 2]);
      ctx.save(); ctx.translate(x, y); ctx.rotate(ang - Math.PI / 2);
      ctx.fillStyle = '#c9c9c9'; ctx.fillRect(-1.2, -1, 2.4, 4);
      ctx.fillStyle = '#1f5a34'; ctx.beginPath(); ctx.moveTo(-1.6, 3); ctx.lineTo(1.6, 3); ctx.lineTo(3.6, 7); ctx.lineTo(3.6, 15); ctx.lineTo(-3.6, 15); ctx.lineTo(-3.6, 7); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(200,255,220,0.5)'; ctx.fillRect(-2.6, 7, 1, 7);
      ctx.fillStyle = '#e8323f'; ctx.fillRect(-3.6, 9, 7.2, 1.6);
      ctx.fillStyle = '#fff'; ctx.fillRect(-3.6, 10.6, 7.2, 1.2);
      ctx.restore();
    }
  }

  function drawNearWater(vx0, vx1, vy1) {
    const xa = Math.max(QUAY, vx0 - 10), xb = Math.min(WORLD_R, vx1 + 10);
    if (xb <= xa) return;
    const step = HF.dx;
    const yb = vy1 + 40;
    ctx.beginPath();
    let x = Math.floor(xa / step) * step;
    ctx.moveTo(x, surfY(x));
    for (; x <= xb + step; x += step) ctx.lineTo(x, surfY(x));
    ctx.lineTo(x, yb); ctx.lineTo(Math.floor(xa / step) * step, yb); ctx.closePath();
    let gr = ctx.createLinearGradient(0, -6, 0, 520);
    gr.addColorStop(0, 'rgba(66,124,146,0.78)'); gr.addColorStop(0.03, 'rgba(56,112,134,0.88)'); gr.addColorStop(0.25, 'rgba(44,96,120,0.96)'); gr.addColorStop(1, 'rgba(26,66,90,1)');
    ctx.fillStyle = gr; ctx.fill();
    // 反射（船）
    drawReflection(xa, xb);
    // さざ波
    ctx.lineCap = 'round';
    for (let pass = 0; pass < 2; pass++) {
      ctx.strokeStyle = pass ? 'rgba(220,240,250,0.16)' : 'rgba(10,40,60,0.18)';
      ctx.beginPath();
      for (let i = 0; i < NRIP.length; i++) {
        const [rx, ry, rl, ph, light] = NRIP[i];
        if (light !== !!pass) continue;
        if (rx < xa - 60 || rx > xb + 60 || ry > yb) continue;
        const sc = 0.4 + ry / 260;
        const ox = Math.sin(S.t * 0.7 + ph) * 6 * sc;
        const y = ry + surfY(rx) * Math.max(0, 1 - ry / 200);
        ctx.moveTo(rx + ox, y); ctx.lineTo(rx + ox + rl * sc, y + Math.sin(ph) * 0.5);
      }
      ctx.lineWidth = 1.4; ctx.stroke();
    }
    // 水面の縁のハイライト
    ctx.strokeStyle = 'rgba(210,235,245,0.35)'; ctx.lineWidth = 1.2;
    ctx.beginPath();
    x = Math.floor(xa / step) * step; ctx.moveTo(x, surfY(x) + 0.6);
    for (; x <= xb + step; x += step) ctx.lineTo(x, surfY(x) + 0.6);
    ctx.stroke();
    // 船体まわりの白波
    if (!ship.held) {
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      let wake = Math.min(1, Math.hypot(ship.vx, ship.vy) / 40) * 0.6 + 0.25;
      ctx.lineWidth = 2.2 * wake + 1;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < NST; i += 1) {
        if (ship.sub[i] <= 0.5 || ship.sub[i] >= STH[i] - 0.5) { started = false; continue; }
        const [wx] = L2W(STX[i], STB[i]);
        const y = surfY(wx) + 0.5 + Math.sin(S.t * 9 + i) * 0.6;
        if (!started) { ctx.moveTo(wx, y); started = true; } else ctx.lineTo(wx, y);
      }
      ctx.stroke();
    }
    drawRingsHalf(true);
    drawFoam(xa, xb);
  }
  function drawReflection(xa, xb) {
    if (ship.held || ship.onWays) return;
    const ra = Math.min(1, (S.t - ship.freeT) * 0.3);
    const [sx0] = L2W(-430, 0), [sx1] = L2W(410, 0);
    if (sx1 < xa || sx0 > xb) return;
    const [ox, oy] = shipOrigin();
    const sp = SP.shipR, k = sp.c.height / sp.h;
    ctx.save();
    ctx.translate(ox, -oy); ctx.scale(1, -1);
    // 喫水線（局所 y ≒ -T）から上を、薄く・揺らして映す
    const wl = -(oy + 2), top = Math.max(sp.y0, wl - 190), sh = 9;
    let n = 0;
    for (let y = wl; y > top; y -= sh, n++) {
      const y0 = Math.max(top, y - sh);
      const d = (wl - y0) / 190;
      ctx.globalAlpha = 0.22 * ra * (1 - d);
      const off = Math.sin(S.t * 1.6 + n * 0.9) * (0.6 + n * 0.45);
      const syp = (y0 - sp.y0) * k, shp = (y - y0) * k;
      if (shp < 1 || syp < 0) continue;
      ctx.drawImage(sp.c, 0, syp, sp.c.width, Math.min(shp, sp.c.height - syp), sp.x0 + off, y0, sp.w, y - y0);
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }
  function drawFoam(xa, xb) {
    for (const f of foams) {
      if (f.x < xa - 80 || f.x > xb + 80) continue;
      const a = f.a * (1 - f.life / f.max);
      if (a < 0.02) continue;
      ctx.globalAlpha = a * 0.55;
      const y = surfY(f.x) + 2 + f.z;
      ctx.drawImage(SP.mist, f.x - f.r, y - f.r * 0.22, f.r * 2, f.r * 0.44);
    }
    ctx.globalAlpha = 1;
  }
  function drawTimbers() {
    if (!timbers.length) return;
    for (const tb of timbers) {
      if (tb.delay > 0) continue;
      const y = surfY(tb.x) + tb.z * 0.15 + Math.sin(S.t * 1.5 + tb.ph) * 0.6;
      ctx.save(); ctx.translate(tb.x, y); ctx.rotate(tb.rot + Math.sin(S.t + tb.ph) * 0.04);
      ctx.fillStyle = '#8a5d36'; ctx.fillRect(-tb.len / 2, -2.4, tb.len, 3);
      ctx.fillStyle = '#b07a48'; ctx.fillRect(-tb.len / 2, -2.4, tb.len, 1);
      ctx.restore();
    }
  }
  function drawTugs() {
    const [vx0, , vx1] = view();
    for (const tg of tugs) {
      if (tg.x < vx0 - 80 || tg.x > vx1 + 80) continue;
      const y = surfY(tg.x) + tg.y;
      const bob = Math.sin(S.t * 1.7 + tg.ph) * 0.8, roll = Math.sin(S.t * 1.3 + tg.ph) * 0.025;
      ctx.save(); ctx.translate(tg.x, y + bob); ctx.rotate(roll); ctx.scale(tg.s * tg.flip, tg.s);
      ctx.save(); ctx.beginPath(); ctx.rect(-60, -60, 120, 60.5); ctx.clip();
      blit(ctx, SP.tug);
      ctx.restore();
      ctx.restore();
      // 喫水の白波
      const moving = Math.abs(tg.tx - tg.x) > 3;
      ctx.fillStyle = `rgba(255,255,255,${moving ? 0.6 : 0.3})`;
      ctx.beginPath(); ctx.ellipse(tg.x - 40 * tg.s * tg.flip, y + 1, (moving ? 18 : 8) * tg.s, 2.2, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.beginPath(); ctx.ellipse(tg.x, y + 1.2, 46 * tg.s, 1.6, 0, 0, TAU); ctx.fill();
    }
  }
  function drawSmoke() {
    for (const s of smokes) {
      const a = (1 - s.life / s.max) * 0.45;
      ctx.globalAlpha = a;
      ctx.drawImage(SP.mist, s.x - s.r, s.y - s.r, s.r * 2, s.r * 2);
    }
    ctx.globalAlpha = 1;
  }
  function drawSteam() {
    for (const s of steams) {
      const a = (1 - s.life / s.max) * 0.8;
      ctx.globalAlpha = a;
      ctx.drawImage(SP.mist, s.x - s.r, s.y - s.r, s.r * 2, s.r * 2);
    }
    ctx.globalAlpha = 1;
  }

  const STAND_PEOPLE = [[150, '#22262e', 0], [164, '#2a2f3a', 0], [178, '#ffffff', 1], [192, '#22262e', 0], [206, '#3a3f4a', 0], [220, '#22262e', 0], [252, '#22262e', 2]];
  function drawStandPeople() {
    const top = -106;
    const cheer = S.cheer;
    for (const [x, col, kind] of STAND_PEOPLE) {
      const h = 13;
      const bob = kind === 2 ? 0 : Math.max(0, Math.sin(S.t * 8 + x)) * cheer * 1.2;
      const fy = top - bob;
      ctx.fillStyle = kind === 1 ? '#c8d0d8' : '#2b2f36';
      ctx.fillRect(x - 1.6, fy - h * 0.45, 1.5, h * 0.45); ctx.fillRect(x + 0.4, fy - h * 0.45, 1.5, h * 0.45);
      ctx.fillStyle = col;
      ctx.beginPath(); rrect(ctx, x - 2.6, fy - h * 0.86, 5.2, h * 0.45, 1.2); ctx.fill();
      if (kind === 1) { ctx.fillStyle = '#f0f0f0'; ctx.beginPath(); ctx.moveTo(x - 3, fy - h * 0.45); ctx.lineTo(x + 3, fy - h * 0.45); ctx.lineTo(x + 4, fy - h * 0.1); ctx.lineTo(x - 4, fy - h * 0.1); ctx.fill(); }
      ctx.fillStyle = '#e2b892'; ctx.beginPath(); ctx.arc(x + 0.3, fy - h * 0.95, 1.7, 0, TAU); ctx.fill();
      ctx.fillStyle = '#1b1b1b'; ctx.beginPath(); ctx.arc(x - 0.2, fy - h * 1.0, 1.6, Math.PI * 0.9, Math.PI * 2.1); ctx.fill();
      // 腕
      ctx.strokeStyle = col; ctx.lineWidth = 1.3;
      ctx.beginPath();
      if (kind === 2) {
        // 斧
        let ang = lerp(-2.3, 0.35, smooth(S.axe));
        if (S.charge >= 0 && S.tCut < 0) {
          // ためている間は斧をもっと振りかぶる（持ちすぎるとぷるぷる）
          ang -= 0.7 * smooth(clamp(S.charge / 1.0, 0, 1)) + (S.charge > 2.6 ? Math.sin(S.t * 40) * 0.08 : 0);
        }
        if (S.axeStuck > 0) ang = 0.55 + Math.sin(S.t * 30) * 0.12 * S.axeWob;
        const sx = x + 1.5, sy = fy - h * 0.78;
        const ex = sx + Math.cos(ang) * 7, ey = sy + Math.sin(ang) * 7;
        ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.stroke();
        ctx.strokeStyle = '#7a4a22'; ctx.lineWidth = 1;
        const hx = ex + Math.cos(ang) * 6, hy = ey + Math.sin(ang) * 6;
        ctx.beginPath(); ctx.moveTo(ex - Math.cos(ang) * 2, ey - Math.sin(ang) * 2); ctx.lineTo(hx, hy); ctx.stroke();
        ctx.save(); ctx.translate(hx, hy); ctx.rotate(ang);
        ctx.fillStyle = '#e8eef2'; ctx.beginPath(); ctx.moveTo(-1, -1); ctx.lineTo(2.5, -3.2); ctx.lineTo(3, 3.2); ctx.lineTo(-1, 1.2); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.fillRect(2.2, -3, 0.8, 6);
        ctx.restore();
      } else if (cheer > 0.3 && kind === 0) {
        const w = Math.sin(S.t * 9 + x) * 1.5;
        ctx.moveTo(x - 1.8, fy - h * 0.8); ctx.lineTo(x - 3.5 + w, fy - h * 1.2);
        ctx.moveTo(x + 1.8, fy - h * 0.8); ctx.lineTo(x + 3.5 - w, fy - h * 1.2);
        ctx.stroke();
      } else {
        ctx.moveTo(x - 2, fy - h * 0.8); ctx.lineTo(x - 2.6, fy - h * 0.48); ctx.moveTo(x + 2, fy - h * 0.8); ctx.lineTo(x + 2.6, fy - h * 0.48); ctx.stroke();
      }
    }
    // 切断の閃光
    if (S.flash > 0) {
      const a = S.flash;
      ctx.strokeStyle = `rgba(255,250,210,${a})`; ctx.lineWidth = 2;
      ctx.beginPath();
      for (let k = 0; k < 10; k++) {
        const an = k / 10 * TAU + 0.2, r0 = 4, r1 = 10 + (1 - a) * 22;
        ctx.moveTo(POST[0] + Math.cos(an) * r0, POST[1] + Math.sin(an) * r0); ctx.lineTo(POST[0] + Math.cos(an) * r1, POST[1] + Math.sin(an) * r1);
      }
      ctx.stroke();
      ctx.fillStyle = `rgba(255,255,240,${a * 0.8})`; ctx.beginPath(); ctx.arc(POST[0], POST[1], 5 + (1 - a) * 6, 0, TAU); ctx.fill();
    }
  }

  function drawForeground(vx0, vx1, vy1) {
    if (vx0 > QUAY + (vy1 + 20) * 0.12 + 10) return;
    const yb = vy1 + 40;
    const qx = y => QUAY + (y - GROUND) * 0.12;
    ctx.beginPath();
    ctx.moveTo(vx0 - 10, GROUND); ctx.lineTo(QUAY, GROUND); ctx.lineTo(qx(yb), yb); ctx.lineTo(vx0 - 10, yb); ctx.closePath();
    let gr = ctx.createLinearGradient(0, GROUND, 0, 600);
    gr.addColorStop(0, '#b3afa5'); gr.addColorStop(0.3, '#a29e94'); gr.addColorStop(1, '#8a867c');
    ctx.fillStyle = gr; ctx.fill();
    // 黄色い通路線
    ctx.strokeStyle = 'rgba(230,190,40,0.8)'; ctx.lineWidth = 2;
    ctx.beginPath();
    for (const y of [6, 30]) { ctx.moveTo(vx0 - 10, y); ctx.lineTo(qx(y) - 14, y); }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(60,55,50,0.15)'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let y = 40; y < yb; y += 40 + y * 0.15) { ctx.moveTo(vx0 - 10, y); ctx.lineTo(qx(y) - 4, y); }
    ctx.stroke();
    // 岸壁の縁石
    ctx.strokeStyle = '#d8d4ca'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(QUAY, GROUND); ctx.lineTo(qx(yb), yb); ctx.stroke();
    ctx.strokeStyle = 'rgba(30,40,40,0.5)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(QUAY + 2.5, GROUND + 2); ctx.lineTo(qx(yb) + 2.5, yb); ctx.stroke();
    // ボラード
    for (const y of [10, 70, 160, 290, 460]) {
      const x = qx(y) - 8 - y * 0.02, s = 0.6 + y / 300;
      ctx.fillStyle = '#3a3c40';
      ctx.beginPath(); ctx.ellipse(x, y - 6 * s, 5 * s, 2.5 * s, 0, 0, TAU); ctx.fill();
      ctx.fillRect(x - 3 * s, y - 6 * s, 6 * s, 6 * s);
      ctx.beginPath(); ctx.ellipse(x, y, 4 * s, 2 * s, 0, 0, TAU); ctx.fill();
    }
    // 紅白の柵（観覧エリア）
    const fy = 14, fx0 = -420, fx1 = 760;
    if (fx1 > vx0) {
      for (let x = fx0, k = 0; x < fx1; x += 7, k++) {
        ctx.fillStyle = k % 2 ? '#ffffff' : '#d0102c';
        ctx.fillRect(x, fy - 11, 7, 11);
      }
      ctx.fillStyle = '#2b2f6a'; ctx.fillRect(fx0, fy - 12, fx1 - fx0, 1.6);
      ctx.fillStyle = 'rgba(0,0,0,0.15)'; ctx.fillRect(fx0, fy - 1, fx1 - fx0, 2);
    }
  }

  function drawCrowd(vx0, vx1) {
    if (!SP.crowd || vx0 > QUAY + 80) return;
    const ch = S.cheer;
    let idx = 0;
    if (ch > 0.3) idx = 1 + (Math.floor(S.t * 3.4) & 1);
    blit(ctx, SP.crowd[idx]);
    // さわった所から左右へ広がるウェーブ
    if (idx === 0 && crowdWaves.length) {
      ctx.save(); ctx.beginPath();
      let any = false;
      for (const w of crowdWaves) {
        const t = S.t - w.t; if (t > 2.6) continue;
        const d = t * 520;
        for (const x of [w.x - d, w.x + d]) { ctx.rect(x - 55, -400, 110, 1200); any = true; }
      }
      if (any) { ctx.clip(); blit(ctx, SP.crowd[1 + (Math.floor(S.t * 6) & 1)]); }
      ctx.restore();
    }
  }

  function drawStreamers() {
    if (!streamers.length) return;
    ctx.lineWidth = 1.8; ctx.lineCap = 'round';
    for (const st of streamers) {
      ctx.strokeStyle = st.col;
      ctx.beginPath(); ctx.moveTo(st.px[0], st.py[0]);
      for (let k = 1; k < st.n; k++) ctx.lineTo(st.px[k], st.py[k]);
      ctx.stroke();
    }
  }
  function drawSplash() {
    // 霧
    for (const m of mists) {
      if (m.life < 0) continue;
      const t = m.life / m.max;
      const a = Math.min(1, m.life * 1.5) * (1 - t) * 0.36;
      if (a < 0.01) continue;
      ctx.globalAlpha = a;
      ctx.drawImage(SP.mist, m.x - m.r, m.y - m.r, m.r * 2, m.r * 2);
    }
    // 噴流
    ctx.lineCap = 'round';
    const JW = [2.6, 4.6, 7.5];
    for (let pass = 0; pass < 2; pass++) {
      for (let wb = 0; wb < 3; wb++) {
        ctx.strokeStyle = pass === 0 ? 'rgba(255,255,255,0.85)' : 'rgba(245,250,252,0.38)';
        ctx.lineWidth = JW[wb];
        ctx.beginPath();
        let any = false;
        for (const j of jets) {
          if (j.delay > 0 || j.w !== wb || ((j.vy > 0) !== (pass === 1))) continue;
          const t = Math.min(1, j.life * 5);
          ctx.moveTo(j.x, j.y); ctx.lineTo(j.x - j.vx * 0.05 * t, j.y - j.vy * 0.05 * t); any = true;
        }
        if (any) ctx.stroke();
      }
    }
    // 白い塊（先に陰、次に白：陰は外縁にだけ残る）
    const blobAlpha = b => {
      const t = b.life / b.max;
      let a = Math.min(1, b.life * 8) * (t < 0.55 ? 1 : 1 - (t - 0.55) / 0.45);
      if (b.ft > 0) a *= Math.max(0, 1 - b.ft / 1.6) * 0.9;
      return a;
    };
    for (let i = 0; i < blobs.length; i += 2) {
      const b = blobs[i];
      if (b.delay > 0 || b.surf || b.r < 14) continue;
      const a = blobAlpha(b);
      if (a < 0.2) continue;
      ctx.globalAlpha = a * 0.7;
      ctx.drawImage(SP.shade, b.x - b.r * 0.75, b.y - b.r * 0.6, b.r * 1.9, b.r * 1.9);
    }
    for (const b of blobs) {
      if (b.delay > 0) continue;
      const a = blobAlpha(b);
      if (a < 0.02) continue;
      ctx.globalAlpha = a;
      const img = SP.blobs[b.v || 0];
      if (b.surf) ctx.drawImage(img, b.x - b.r * 1.4, b.y - b.r * 0.55, b.r * 2.8, b.r * 1.1);
      else {
        const st = b.vy < 0 ? Math.min(0.28, -b.vy / 1100) : 0;
        const w = b.r * 2 * (1 - st * 0.45), h = b.r * 2 * (1 + st);
        ctx.drawImage(img, b.x - w / 2, b.y - h / 2, w, h);
      }
    }
    // 水滴
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    for (const d of drops) {
      if (d.life < 0 || d.gold) continue;
      ctx.rect(d.x - d.s / 2, d.y - d.s / 2, d.s, d.s);
    }
    ctx.fill();
    ctx.fillStyle = '#fff2b8';
    ctx.beginPath();
    for (const d of drops) { if (d.gold && d.life >= 0) ctx.rect(d.x - d.s / 2, d.y - d.s / 2, d.s, d.s); }
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  function drawConfetti() {
    if (!confetti.length) return;
    const byC = {};
    for (const c of confetti) (byC[c.c] || (byC[c.c] = [])).push(c);
    for (const col in byC) {
      ctx.fillStyle = col;
      ctx.beginPath();
      for (const c of byC[col]) {
        const sx = Math.cos(c.flip);
        const cr = Math.cos(c.rot), sr = Math.sin(c.rot);
        const hw = c.w / 2 * sx, hh = c.h / 2;
        ctx.moveTo(c.x + (-hw) * cr - (-hh) * sr, c.y + (-hw) * sr + (-hh) * cr);
        ctx.lineTo(c.x + (hw) * cr - (-hh) * sr, c.y + (hw) * sr + (-hh) * cr);
        ctx.lineTo(c.x + (hw) * cr - (hh) * sr, c.y + (hw) * sr + (hh) * cr);
        ctx.lineTo(c.x + (-hw) * cr - (hh) * sr, c.y + (-hw) * sr + (hh) * cr);
        ctx.closePath();
      }
      ctx.fill();
    }
  }
  function drawBalloons() {
    if (!balloons.length) return;
    for (const b of balloons) {
      if (b.delay > 0) continue;
      const sw = Math.sin(b.ph * 1.3) * 0.12;
      ctx.strokeStyle = 'rgba(240,240,240,0.7)'; ctx.lineWidth = 0.5;
      ctx.beginPath(); ctx.moveTo(b.x, b.y + b.r * 1.15); ctx.quadraticCurveTo(b.x + 3 - sw * 20, b.y + b.r * 2, b.x - sw * 30, b.y + b.r * 3.2); ctx.stroke();
      ctx.fillStyle = b.c;
      ctx.beginPath(); ctx.ellipse(b.x, b.y, b.r * 0.86, b.r * 1.08, sw, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.moveTo(b.x - 1.2, b.y + b.r * 1.2); ctx.lineTo(b.x + 1.2, b.y + b.r * 1.2); ctx.lineTo(b.x, b.y + b.r * 1.02); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath(); ctx.ellipse(b.x - b.r * 0.3, b.y - b.r * 0.4, b.r * 0.18, b.r * 0.3, -0.4, 0, TAU); ctx.fill();
    }
  }
  function drawBirdShape(x, y, s, ph, col) {
    const f = Math.sin(ph);
    ctx.strokeStyle = col; ctx.lineWidth = 1.6 * s;
    ctx.beginPath();
    ctx.moveTo(x - 8 * s, y - f * 5 * s); ctx.quadraticCurveTo(x - 4 * s, y - 2 * s - f * 2 * s, x, y);
    ctx.quadraticCurveTo(x + 4 * s, y - 2 * s - f * 2 * s, x + 8 * s, y - f * 5 * s);
    ctx.stroke();
  }
  function drawBirds() {
    for (const b of birds) {
      if (b.delay > 0) continue;
      drawBirdShape(b.x, b.y, b.s * 1.2, b.ph, '#ffffff');
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.ellipse(b.x, b.y + 0.6, 2.4 * b.s, 1.4 * b.s, 0, 0, TAU); ctx.fill();
    }
  }
  function drawGulls() {
    for (const g of gulls) {
      const x = g.cx + Math.cos(g.ph) * g.rx, y = g.cy + Math.sin(g.ph * 2) * g.ry;
      drawBirdShape(x, y, g.s, S.t * 7 + g.cx, 'rgba(250,250,250,0.9)');
    }
  }
  function drawGlints() {
    for (const q of glints) {
      const a = 1 - q.life / q.max;
      ctx.globalAlpha = a;
      ctx.fillStyle = q.c;
      ctx.fillRect(q.x - 1, q.y - 1, 2.2, 2.2);
    }
    ctx.globalAlpha = 1;
  }

  // ---------------- 止め具（つっかい棒） ----------------
  function drawPole(fx, fy, tx, ty, i, glow) {
    const P = PROPS[i];
    ctx.lineCap = 'round';
    const line = () => { ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(tx, ty); ctx.stroke(); };
    if (glow > 0) { ctx.strokeStyle = `rgba(255,250,200,${(0.25 + 0.35 * glow).toFixed(3)})`; ctx.lineWidth = 17 + glow * 4; line(); }
    ctx.strokeStyle = '#6b4424'; ctx.lineWidth = 10; line();
    ctx.strokeStyle = '#c99358'; ctx.lineWidth = 7.4; line();
    const dx = tx - fx, dy = ty - fy, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
    ctx.strokeStyle = 'rgba(255,236,200,0.55)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(fx + nx * 1.8, fy + ny * 1.8); ctx.lineTo(tx + nx * 1.8, ty + ny * 1.8); ctx.stroke();
    // 色の帯
    ctx.strokeStyle = P.col; ctx.lineWidth = 7.6;
    for (const u of [0.12, 0.82]) { ctx.beginPath(); ctx.moveTo(fx + dx * u, fy + dy * u); ctx.lineTo(fx + dx * (u + 0.06), fy + dy * (u + 0.06)); ctx.stroke(); }
    // 足元のくさび
    ctx.fillStyle = '#8a5a30';
    ctx.beginPath(); ctx.moveTo(fx - 7, fy + 1); ctx.lineTo(fx + 9, fy + 1); ctx.lineTo(fx + 9, fy - 6); ctx.closePath(); ctx.fill();
    // 丸い札（●の数が順番）
    const cx = fx + dx * 0.5, cy = fy + dy * 0.5, r = 14;
    ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.beginPath(); ctx.arc(cx + 1.2, cy + 1.6, r, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill();
    ctx.fillStyle = P.col; ctx.beginPath(); ctx.arc(cx, cy, r - 2.4, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ffffff';
    const D = [[[0, 0]], [[-4.6, 0], [4.6, 0]], [[0, -4.6], [-5, 3.6], [5, 3.6]]][i];
    for (const [ox, oy] of D) { ctx.beginPath(); ctx.arc(cx + ox, cy + oy, 3, 0, TAU); ctx.fill(); }
  }
  function drawProps() {
    if (!S.props) return;
    const nx = ship.held && S.axeStuck === 0 && Math.abs(S.tiltTarget) < 1e-4 ? nextProp() : -1;
    for (let i = 0; i < S.props.length; i++) {
      const p = S.props[i];
      if (p.state === 'in') {
        let [tx, ty] = propTop(i);
        let fx = p.fx;
        if (p.wob > 0) fx += Math.sin(S.t * 32) * p.wob * 2;
        const glow = i === nx && S.idle > 1.2 ? 0.5 + 0.5 * Math.sin(S.t * 4) : 0;
        drawPole(fx, p.fy, tx, ty, i, glow);
      } else {
        // 倒れて下に落ちる → 横になって残る（3本目は海にぽちゃん）
        const f = p.state === 'gone' ? 1.1 : p.ft;
        const a0 = Math.atan2(p.ty - p.fy, p.tx - p.fx), L = Math.hypot(p.tx - p.fx, p.ty - p.fy);
        const a1 = -Math.PI + SLOPE;
        const a = lerp(a0, a1, smooth(clamp(f / 0.42, 0, 1)));
        const floor = i === 2 ? 4 : GROUND - 2;
        const dropMax = Math.max(0, floor - p.fy);
        const drop = f > 0.42 ? Math.min(dropMax, 0.5 * 500 * (f - 0.42) ** 2) : 0;
        if (i === 2 && drop >= dropMax && !p.splashed) {
          p.splashed = true; addRing(p.fx - 40, 0.5); Snd.plop();
          timbers.push({ x: p.fx - 40, z: 6, len: 70, rot: 0.02, ph: 0, delay: 0, vx: 3 });
        }
        if (i === 2 && p.splashed) continue;
        const fy = p.fy + drop;
        drawPole(p.fx, fy, p.fx + Math.cos(a) * L, fy + Math.sin(a) * L, i, 0);
      }
    }
  }

  // ---------------- 式台の銀の斧（大きく見せる） ----------------
  const AXE_P = [POST[0] + 13, POST[1] - 21], AXE_L = 24, AXE_REST = -2.0, AXE_HIT = -4.07;
  function drawBigAxe() {
    let a = AXE_REST, alpha = 1, glow = 0;
    if (S.charge >= 0 && S.tCut < 0) {
      const k = smooth(clamp(S.charge / 1.0, 0, 1));
      a = AXE_REST + 0.75 * k + (S.charge > 2.6 ? Math.sin(S.t * 38) * 0.07 : 0);
      glow = S.chargeLv >= 2 ? 1 : k * 0.4;
    } else if (S.axeStuck > 0) {
      a = AXE_HIT + 0.05 + Math.sin(S.t * 30) * 0.08 * S.axeWob;
    } else if (S.tCut >= 0) {
      const tc = S.t - S.tCut;
      const back = smooth(clamp((tc - 0.9) / 0.6, 0, 1));
      a = lerp(lerp(AXE_REST + 0.6 * (S.cutPower > 1.2 ? 1 : 0.4), AXE_HIT, smooth(S.axe)), AXE_REST - TAU, back);
      alpha = 1 - clamp((tc - 2.4) / 0.8, 0, 1);
    }
    if (alpha <= 0) return;
    ctx.save(); ctx.globalAlpha = alpha;
    ctx.translate(AXE_P[0], AXE_P[1]); ctx.rotate(a);
    const L = AXE_L;
    if (glow > 0) {
      ctx.fillStyle = `rgba(255,225,120,${(0.35 * glow + 0.15 * Math.sin(S.t * 12) * glow).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(L - 1, -6, 15, 0, TAU); ctx.fill();
    }
    ctx.fillStyle = '#8a5a2e'; ctx.fillRect(-2, -1.4, L + 2, 2.8);
    ctx.fillStyle = '#e8323f'; ctx.fillRect(2, -1.6, 3, 3.2); ctx.fillStyle = '#ffffff'; ctx.fillRect(5, -1.6, 2.4, 3.2); ctx.fillStyle = '#e8323f'; ctx.fillRect(7.4, -1.6, 3, 3.2);
    const gr = ctx.createLinearGradient(L - 6, -2, L + 4, -12);
    gr.addColorStop(0, '#9aa6ae'); gr.addColorStop(0.5, '#eef3f6'); gr.addColorStop(1, '#c4ced5');
    ctx.fillStyle = gr;
    ctx.beginPath(); ctx.moveTo(L - 4, 2); ctx.lineTo(L + 2.5, 2); ctx.lineTo(L + 3.5, -3); ctx.quadraticCurveTo(L + 8, -9, L + 6, -13); ctx.quadraticCurveTo(L - 1, -10.5, L - 8, -13); ctx.quadraticCurveTo(L - 9, -8, L - 4.5, -3); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(L + 6, -13); ctx.quadraticCurveTo(L - 1, -10.5, L - 8, -13); ctx.stroke();
    ctx.strokeStyle = '#d9a520'; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(L - 4.2, -2.6); ctx.lineTo(L + 3.2, -2.6); ctx.stroke();
    ctx.restore();
    if (S.axeStuck > 0) {
      // 刃が台に食いこんでいる
      ctx.fillStyle = '#5b3a1e'; ctx.fillRect(POST[0] - 7, POST[1] + 3, 14, 6);
      ctx.fillStyle = '#c8102e'; ctx.fillRect(POST[0] - 7, POST[1] + 5, 14, 2);
      // 汗のしずく（こまった感じ・こわくない）
      const sw = 0.5 + 0.5 * Math.sin(S.t * 5);
      ctx.fillStyle = `rgba(120,200,255,${(0.6 + 0.4 * sw).toFixed(2)})`;
      for (const [dx, dy] of [[-16, -30], [-22, -24]]) { const x = POST[0] + dx, y = POST[1] + dy + sw * 2; ctx.beginPath(); ctx.moveTo(x, y - 4); ctx.quadraticCurveTo(x + 3, y + 1, x, y + 2); ctx.quadraticCurveTo(x - 3, y + 1, x, y - 4); ctx.fill(); }
    }
  }

  // ---------------- 傘（しぶきがかかる！） ----------------
  const UMB = (() => {
    const r = rng(77), a = [];
    const cols = [['#e8323f', '#ffffff'], ['#ffd23f', '#ff8a2a'], ['#3fa7ff', '#ffffff'], ['#5fd068', '#ffffff'], ['#ff8fb8', '#ffffff'], ['#9b6bff', '#ffd23f']];
    for (let i = 0; i < 46; i++) {
      const fy = 26 + Math.pow(r(), 1.5) * 260;
      const near = i < 22;
      const x = near ? lerp(420, QUAY + (fy - GROUND) * 0.12 - 20, r()) : lerp(-420, 420, r());
      a.push({ x, fy, c: cols[(r() * cols.length) | 0], d: r() * 0.5, all: !near });
    }
    a.sort((p, q) => p.fy - q.fy);
    return a;
  })();
  function umbScale(d) {
    const t = S.t - S.umbT - d;
    if (t < 0 || t > 9.5) return 0;
    const e = clamp(t / 0.35, 0, 1);
    const pop = e < 1 ? smooth(e) * (1 + 0.25 * Math.sin(e * Math.PI)) : 1;
    return pop * (t > 9 ? 1 - (t - 9) / 0.5 : 1);
  }
  function drawUmbrella(x, y, rr, c, sc) {
    if (sc <= 0.01) return;
    const rx = rr * (0.25 + 0.75 * Math.min(1.25, sc)), ry = rr * 0.62 * Math.min(1.1, 0.5 + 0.5 * sc);
    // 柄
    ctx.strokeStyle = '#3a3a3a'; ctx.lineWidth = Math.max(0.6, rr * 0.08);
    ctx.beginPath(); ctx.moveTo(x, y - ry); ctx.lineTo(x, y + rr * 0.55); ctx.quadraticCurveTo(x, y + rr * 0.72, x + rr * 0.16, y + rr * 0.64); ctx.stroke();
    // かさ（上は半だ円、下はなみなみ）
    const n = 6, w = rx * 2 / n;
    ctx.save();
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, Math.PI, TAU);
    for (let k = n - 1; k >= 0; k--) { const x0 = x - rx + (k + 1) * w, x1 = x - rx + k * w; ctx.quadraticCurveTo((x0 + x1) / 2, y - ry * 0.22, x1, y); }
    ctx.closePath();
    ctx.fillStyle = c[0]; ctx.fill(); ctx.clip();
    ctx.fillStyle = c[1];
    ctx.beginPath();
    for (let k = 1; k < n; k += 2) { ctx.moveTo(x, y - ry); ctx.lineTo(x - rx + k * w, y + 1); ctx.lineTo(x - rx + (k + 1) * w, y + 1); ctx.closePath(); }
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.beginPath(); ctx.ellipse(x - rx * 0.3, y - ry * 0.6, rx * 0.35, ry * 0.25, -0.3, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#444'; ctx.beginPath(); ctx.arc(x, y - ry, Math.max(0.6, rr * 0.07), 0, TAU); ctx.fill();
  }
  function drawCrowdUmbrellas() {
    if (S.t - S.umbT > 9.6) return;
    for (const u of UMB) {
      if (u.all && !S.umbCrowd) continue;
      const base = 19 + u.fy * 0.118;
      drawUmbrella(u.x, u.fy - base * 1.05, base * 0.78, u.c, umbScale(u.d));
    }
  }
  function drawStandUmbrellas() {
    if (S.t - S.umbT > 9.6) return;
    const top = -106;
    [[152, 0.1], [178, 0.25], [204, 0.05], [230, 0.18]].forEach(([x, d], k) => drawUmbrella(x, top - 15, 11, UMB[k * 3].c, umbScale(d)));
  }

  // ---------------- 虹 ----------------
  function drawRainbow() {
    const rb = S.rainbow; if (!rb) return;
    const t = S.t - rb.t0;
    if (t > rb.dur) { S.rainbow = null; return; }
    const a = Math.min(1, t / 1.6) * Math.min(1, (rb.dur - t) / 2.5) * 0.3;
    const cols = ['#ff4b4b', '#ff9a3a', '#ffe24a', '#5fd068', '#4aa8ff', '#7a6bff'];
    ctx.lineWidth = 10;
    for (let k = 0; k < cols.length; k++) {
      ctx.globalAlpha = a; ctx.strokeStyle = cols[k];
      ctx.beginPath(); ctx.arc(rb.x, 30, 360 - k * 9.5, Math.PI + 0.22, TAU - 0.22); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // ---------------- あひる・かもめ・泡 ----------------
  function drawDucks() {
    for (const d of ducks) {
      const t = S.t - d.t0; if (t < 0) continue;
      const sc = d.s * Math.min(1, t * 3) * 3.2;
      const y = surfY(d.x) + d.z * 0.12 + Math.sin(S.t * 2.2 + d.ph) * 0.8;
      ctx.save(); ctx.translate(d.x, y); ctx.scale(sc, sc); ctx.rotate(Math.sin(S.t * 1.7 + d.ph) * 0.08);
      ctx.fillStyle = '#ffd21f';
      ctx.beginPath(); ctx.ellipse(0, -3, 7, 4.2, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.moveTo(5, -5); ctx.lineTo(9, -8); ctx.lineTo(7, -3); ctx.fill();
      ctx.beginPath(); ctx.arc(-4, -9, 3.6, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ff8a1a'; ctx.beginPath(); ctx.ellipse(-8, -8.4, 2.2, 1.1, 0.1, 0, TAU); ctx.fill();
      ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(-4.8, -9.8, 0.7, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.beginPath(); ctx.ellipse(-1, -5, 3, 1.2, -0.2, 0, TAU); ctx.fill();
      ctx.restore();
    }
  }
  function drawPerched() {
    for (const p of perched) {
      if (S.t < p.t0) continue;
      const [px, py] = L2W(p.lx, p.ly);
      const f = (S.t - p.t0) / p.dur;
      if (f < 1) {
        const e = smooth(f);
        const x = lerp(p.sx, px, e), y = lerp(p.sy, py, e) - Math.sin(e * Math.PI) * 40;
        drawBirdShape(x, y, 1.6, S.t * 12 + p.ph, '#ffffff');
        continue;
      }
      const bob = Math.sin(S.t * 3 + p.ph) * 0.3;
      ctx.save(); ctx.translate(px, py - 5 + bob); ctx.scale(p.dir * 1.9, 1.9);
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.ellipse(0, 0, 5, 2.8, 0.1, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(-4, -2.6, 2.1, 0, TAU); ctx.fill();
      ctx.fillStyle = '#9aa4ad'; ctx.beginPath(); ctx.ellipse(1.5, -0.6, 4, 1.6, 0.2, 0, TAU); ctx.fill();
      ctx.fillStyle = '#f2b33a'; ctx.beginPath(); ctx.moveTo(-5.8, -2.8); ctx.lineTo(-8, -2.2); ctx.lineTo(-5.8, -1.8); ctx.fill();
      ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(-4.6, -3.1, 0.5, 0, TAU); ctx.fill();
      ctx.restore();
    }
  }
  function drawSeaCharge() {
    if (bubbles.length) {
      ctx.strokeStyle = 'rgba(240,250,255,0.8)'; ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (const b of bubbles) { ctx.moveTo(b.x + b.r, b.y); ctx.arc(b.x, b.y, b.r, 0, TAU); }
      ctx.stroke();
    }
    if (!S.seaHold) return;
    const { x, p } = S.seaHold, y = surfY(x);
    const w = 16 + 46 * p, h = 5 + 22 * p + Math.sin(S.t * 18) * p * 2;
    const gr = ctx.createRadialGradient(x, y - h * 0.4, 1, x, y, w);
    gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.6, 'rgba(210,240,250,0.75)'); gr.addColorStop(1, 'rgba(160,215,235,0)');
    ctx.fillStyle = gr; ctx.beginPath(); ctx.ellipse(x, y, w, h, 0, Math.PI, TAU); ctx.fill();
  }
  function drawChargeRing() {
    if (S.charge < 0 || S.tCut >= 0) return;
    const c = S.charge, lv = S.chargeLv;
    const k = clamp(c / 1.0, 0, 1);
    const rr = 10 + 24 * k + (lv === 3 ? Math.sin(S.t * 30) * 2 : 0);
    const col = ['255,255,255', '200,235,255', '255,215,80', '255,170,90'][lv];
    ctx.strokeStyle = `rgba(${col},${0.55 + 0.3 * Math.sin(S.t * 10)})`; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(POST[0], POST[1] - 6, rr, 0, TAU); ctx.stroke();
    if (lv >= 2) {
      ctx.fillStyle = lv === 2 ? '#ffe680' : '#ffb070';
      for (let j = 0; j < 6; j++) { const a = S.t * 3 + j / 6 * TAU; ctx.beginPath(); ctx.arc(POST[0] + Math.cos(a) * rr, POST[1] - 6 + Math.sin(a) * rr, 2.2, 0, TAU); ctx.fill(); }
    }
  }

  // ---------------- UI (screen space) ----------------
  function hintTarget() {
    if (S.fadeOut >= 0 || S.board || S.fade > 0.5) return null;
    const n = rope.n;
    if (ship.held) {
      if (S.idle < 2.4 || S.charge >= 0) return null;
      if (S.axeStuck > 0) return { p: [POST[0] - 4, POST[1] - 8], mode: 'tap' };
      if (Math.abs(S.tiltTarget) > 1e-4) return { p: L2W(S.tiltTarget > 0 ? 230 : -290, -24), mode: 'tap' };
      if (S.soft && rope.cut && rope.bottle) return { p: [rope.px[n - 1], rope.py[n - 1]], mode: 'tap' };
      const i = nextProp();
      if (i >= 0) { const [tx, ty] = propTop(i), p = S.props[i]; return { p: [lerp(tx, p.fx, 0.5), lerp(ty, p.fy, 0.5)], mode: 'tap' }; }
      if (!rope.cut && S.tCut < 0) { const A = ropeAnchorW(); return { p: [lerp(A[0], POST[0], 0.45), lerp(A[1], POST[1], 0.45)], mode: 'tap' }; }
      return null;
    }
    if (ship.onWays) return S.t - S.tRelease > 0.5 && S.pushN < 3 && !S.brake ? { p: L2W(-80, -70), mode: 'rapid' } : null;
    if (S.idle < 2.4) return null;
    if (Math.abs(S.trimD) > 0.5) return { p: L2W(S.trimD > 0 ? 300 : -300, -60), mode: 'tap' };
    if (S.zoom && !S.fetched) return { p: [tugs[1].x, surfY(tugs[1].x) + tugs[1].y - 20], mode: 'tap' };
    return null;
  }
  function drawHint() {
    const h = hintTarget();
    if (!h) { S.hintA = 0; return; }
    S.hintA = Math.min(1, (S.hintA || 0) + 0.06);
    const t = S.t;
    const [sx, sy] = w2s(h.p[0], h.p[1]);
    const u = DPR;
    const cyc = (t * (h.mode === 'rapid' ? 2.6 : 0.9)) % 1;
    const press = cyc < 0.25 ? Math.sin(cyc / 0.25 * Math.PI) : 0;
    const appear = S.hintA;
    // 波紋
    if (cyc < 0.6) {
      const rr = (cyc / 0.6) * 46 * u;
      ctx.strokeStyle = `rgba(255,255,255,${(0.7 * (1 - cyc / 0.6) * appear).toFixed(3)})`; ctx.lineWidth = 3 * u;
      ctx.beginPath(); ctx.arc(sx, sy, rr, 0, TAU); ctx.stroke();
    }
    ctx.save();
    ctx.globalAlpha = appear;
    ctx.translate(sx + 6 * u, sy + 8 * u + press * 6 * u);
    ctx.rotate(-0.35);
    const s = u * 1.25;
    ctx.scale(s, s);
    ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 8 * s; ctx.shadowOffsetY = 3 * s;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    rrect(ctx, -6, 0, 12, 34, 6);
    rrect(ctx, -15, 22, 32, 30, 11);
    ctx.fill();
    ctx.beginPath(); ctx.ellipse(-15, 36, 6, 11, -0.5, 0, TAU); ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(60,70,80,0.55)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); rrect(ctx, -6, 0, 12, 34, 6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(6, 24); ctx.lineTo(6, 32); ctx.moveTo(-1, 3); ctx.lineTo(-1, 0); ctx.stroke();
    if (h.mode === 'rapid') { // 連打の印（指のまわりの線）
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 2.4;
      ctx.beginPath(); for (const a of [-2.4, -1.57, -0.7]) { ctx.moveTo(Math.cos(a) * 10, Math.sin(a) * 10 - 2); ctx.lineTo(Math.cos(a) * 17, Math.sin(a) * 17 - 2); } ctx.stroke();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // ---------------- スタンプ帳（文字なし） ----------------
  function miniShip(g, rot, col) {
    g.save(); g.rotate(rot || 0);
    g.fillStyle = col || '#1f3f6a';
    g.beginPath(); g.moveTo(-17, -3); g.lineTo(15, -3); g.lineTo(13, 5); g.lineTo(-13, 5); g.closePath(); g.fill();
    g.fillStyle = '#c0402e'; g.beginPath(); g.moveTo(-15, 2); g.lineTo(14, 2); g.lineTo(13, 5); g.lineTo(-13, 5); g.closePath(); g.fill();
    g.fillStyle = '#ffffff'; g.fillRect(7, -10, 7, 7);
    g.fillStyle = '#1f5fa8'; g.fillRect(10, -13, 3, 3);
    g.restore();
  }
  function starPath(g, x, y, r) {
    g.beginPath();
    for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    g.closePath();
  }
  function drawIcon(key, s) {
    const g = ctx;
    g.save(); g.scale(s / 20, s / 20);
    g.lineCap = 'round'; g.lineJoin = 'round';
    const water = (y) => { g.fillStyle = '#4aa3c9'; g.beginPath(); g.moveTo(-18, y); for (let x = -18; x <= 18; x += 6) g.quadraticCurveTo(x + 1.5, y - 2, x + 3, y); g.lineTo(18, y + 7); g.lineTo(-18, y + 7); g.closePath(); g.fill(); };
    switch (key) {
      case 'great': {
        const cs = ['#ff4b4b', '#ffb03a', '#ffe24a', '#5fd068', '#4aa8ff'];
        g.lineWidth = 2.6; cs.forEach((c, k) => { g.strokeStyle = c; g.beginPath(); g.arc(0, 8, 17 - k * 2.6, Math.PI, TAU); g.stroke(); });
        g.translate(0, 6); miniShip(g, 0); g.translate(0, -6); water(11); break;
      }
      case 'good': g.fillStyle = '#ffffff'; for (const [x, y, r] of [[8, -4, 6], [13, -9, 4], [4, -10, 4]]) { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
        g.translate(-3, 4); miniShip(g, 0); g.translate(3, -4); water(9); break;
      case 'meh': g.translate(0, 4); miniShip(g, 0); g.translate(0, -4);
        g.fillStyle = '#7fd0f0'; g.beginPath(); g.moveTo(15, -14); g.quadraticCurveTo(19, -8, 15, -6); g.quadraticCurveTo(11, -8, 15, -14); g.fill(); water(9); break;
      case 'zoom': g.translate(2, 2); miniShip(g, 0);
        g.strokeStyle = '#ffffff'; g.lineWidth = 2; g.beginPath(); for (const y of [-6, 0, 5]) { g.moveTo(-19, y); g.lineTo(-24 + 0, y); } g.stroke();
        g.strokeStyle = '#2a66ad'; g.lineWidth = 1.6; g.beginPath(); for (const y of [-6, 0, 5]) { g.moveTo(-18, y); g.lineTo(-22, y); } g.stroke(); g.translate(-2, -2); water(9); break;
      case 'tiltS': g.translate(0, 2); miniShip(g, 0.32); g.translate(0, -2); water(10); break;
      case 'tiltB': g.translate(0, 2); miniShip(g, -0.32); g.translate(0, -2); water(10); break;
      case 'rope':
        g.strokeStyle = '#8a5a30'; g.lineWidth = 6; g.beginPath(); g.moveTo(10, 16); g.lineTo(-8, -14); g.stroke();
        g.fillStyle = '#ffffff'; g.beginPath(); g.arc(1, 1, 6, 0, TAU); g.fill(); g.fillStyle = '#2f8de4'; g.beginPath(); g.arc(1, 1, 4.4, 0, TAU); g.fill();
        g.strokeStyle = '#e8323f'; g.lineWidth = 2; g.setLineDash([2, 2]); g.beginPath(); g.moveTo(-18, -4); g.quadraticCurveTo(-10, 8, 16, -12); g.stroke(); g.setLineDash([]); break;
      case 'axe':
        g.strokeStyle = '#7a4a22'; g.lineWidth = 3.2; g.beginPath(); g.moveTo(-12, 14); g.lineTo(8, -8); g.stroke();
        g.fillStyle = '#cfd8de'; g.beginPath(); g.moveTo(4, -14); g.quadraticCurveTo(18, -14, 18, -2); g.lineTo(9, -5); g.lineTo(6, -10); g.closePath(); g.fill();
        g.fillStyle = '#8a6a40'; g.fillRect(-18, 12, 20, 6); break;
      case 'bottle':
        g.save(); g.rotate(0.5);
        g.fillStyle = '#1f5a34'; g.beginPath(); g.moveTo(-2.5, -16); g.lineTo(2.5, -16); g.lineTo(2.5, -9); g.lineTo(6, -4); g.lineTo(6, 14); g.lineTo(-6, 14); g.lineTo(-6, -4); g.lineTo(-2.5, -9); g.closePath(); g.fill();
        g.fillStyle = '#e8323f'; g.fillRect(-6, 0, 12, 4); g.fillStyle = '#ffffff'; g.fillRect(-6, 4, 12, 3);
        g.fillStyle = 'rgba(200,255,220,0.5)'; g.fillRect(-4, -3, 1.6, 14);
        g.restore(); water(12); break;
      case 'kusu': {
        const cs = ['#e8323f', '#ffd23f', '#3fa7ff', '#5fd068', '#ff8fb8'];
        for (let k = 0; k < 12; k++) { g.fillStyle = cs[k % 5]; g.fillRect(-14 + (k * 7.3) % 28, -2 + ((k * 5.1) % 18), 3, 4); }
        for (const sd of [-1, 1]) { g.save(); g.translate(0, -10); g.rotate(-sd * 0.9); g.fillStyle = '#e8b43a'; g.beginPath(); g.arc(0, 8, 9, sd < 0 ? Math.PI / 2 : -Math.PI / 2, sd < 0 ? Math.PI * 1.5 : Math.PI / 2); g.fill(); g.restore(); }
        break;
      }
      case 'umbrella': drawUmbrella(0, 2, 16, ['#e8323f', '#ffffff'], 1);
        g.fillStyle = '#7fd0f0'; for (const [x, y] of [[-14, -16], [0, -19], [13, -15]]) { g.beginPath(); g.moveTo(x, y - 4); g.quadraticCurveTo(x + 3, y + 1, x, y + 2); g.quadraticCurveTo(x - 3, y + 1, x, y - 4); g.fill(); } break;
      case 'wave':
        g.fillStyle = '#3f8fc0'; g.beginPath(); g.moveTo(-18, 16); g.quadraticCurveTo(-14, -4, 2, -14); g.quadraticCurveTo(16, -18, 16, -6); g.quadraticCurveTo(8, -12, 4, -4); g.quadraticCurveTo(2, 8, 18, 16); g.closePath(); g.fill();
        g.fillStyle = '#ffffff'; g.beginPath(); g.arc(13, -8, 3, 0, TAU); g.arc(8, -13, 2.4, 0, TAU); g.fill(); break;
      case 'bath':
        water(10);
        g.fillStyle = '#ffd21f'; g.beginPath(); g.ellipse(2, 4, 12, 7, 0, 0, TAU); g.fill(); g.beginPath(); g.arc(-6, -6, 6.5, 0, TAU); g.fill();
        g.fillStyle = '#ff8a1a'; g.beginPath(); g.ellipse(-13, -5, 4, 2, 0.1, 0, TAU); g.fill();
        g.fillStyle = '#222'; g.beginPath(); g.arc(-7.5, -8, 1.2, 0, TAU); g.fill(); break;
      case 'gulls':
        g.strokeStyle = '#8a9aa8'; g.lineWidth = 2; g.beginPath(); g.moveTo(-6, 16); g.lineTo(-6, 2); g.stroke();
        g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(0, -2, 11, 6, 0.1, 0, TAU); g.fill(); g.beginPath(); g.arc(-9, -8, 5, 0, TAU); g.fill();
        g.fillStyle = '#9aa4ad'; g.beginPath(); g.ellipse(3, -3, 8, 3.4, 0.2, 0, TAU); g.fill();
        g.fillStyle = '#f2b33a'; g.beginPath(); g.moveTo(-13, -8); g.lineTo(-18, -6.5); g.lineTo(-13, -5.5); g.fill();
        g.fillStyle = '#222'; g.beginPath(); g.arc(-10, -9, 1, 0, TAU); g.fill(); break;
    }
    g.restore();
  }
  function drawBoard() {
    const b = S.board; if (!b || S.t < b.t0) return;
    const u = DPR;
    const e = clamp((S.t - b.t0) / 0.45, 0, 1);
    const sc = e < 1 ? smooth(e) * (1 + 0.12 * Math.sin(e * Math.PI)) : 1;
    const cols = 7, slot = 56 * u, pad = 14 * u, top = 46 * u;
    const bw = cols * slot + pad * 2, bh = 2 * slot + pad * 2 + top;
    const fit = Math.min(1, (W - 20 * u) / bw, (H * 0.36) / bh);
    ctx.save();
    ctx.translate(W / 2, 12 * u + bh * fit / 2); ctx.scale(sc * fit, sc * fit); ctx.translate(-bw / 2, -bh / 2);
    ctx.shadowColor = 'rgba(0,0,0,0.25)'; ctx.shadowBlur = 14 * u; ctx.shadowOffsetY = 4 * u;
    ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.beginPath(); rrect(ctx, 0, 0, bw, bh, 18 * u); ctx.fill();
    ctx.shadowColor = 'transparent';
    // 星（大成功 3 / ふつう 2 / いまいち 1）
    for (let k = 0; k < 3; k++) {
      const pe = clamp((S.t - b.t0 - 0.3 - k * 0.25) / 0.3, 0, 1);
      const on = k < b.stars;
      const r = 17 * u * (on ? (pe < 1 ? smooth(pe) * (1 + 0.3 * Math.sin(pe * Math.PI)) : 1) : 1);
      starPath(ctx, bw / 2 + (k - 1) * 46 * u, pad + 18 * u, r);
      ctx.fillStyle = on ? '#ffc61a' : 'rgba(180,190,200,0.45)'; ctx.fill();
      if (on) { ctx.strokeStyle = '#e09a00'; ctx.lineWidth = 2 * u; ctx.stroke(); }
    }
    for (let i = 0; i < STAMP_KEYS.length; i++) {
      const key = STAMP_KEYS[i];
      const x = pad + (i % cols) * slot + slot / 2, y = pad + top + ((i / cols) | 0) * slot + slot / 2;
      const got = b.got.indexOf(key) >= 0, known = !!b.book[key], fresh = b.fresh.indexOf(key) >= 0;
      const pe = got ? clamp((S.t - b.t0 - 0.9 - b.got.indexOf(key) * 0.22) / 0.35, 0, 1) : 1;
      if (got && pe <= 0) { ctx.fillStyle = 'rgba(200,210,220,0.35)'; ctx.beginPath(); ctx.arc(x, y, slot * 0.42, 0, TAU); ctx.fill(); continue; }
      const bounce = got ? (pe < 1 ? smooth(pe) * (1 + 0.35 * Math.sin(pe * Math.PI)) : 1 + Math.sin(S.t * 4 + i) * 0.04) : 1;
      ctx.save(); ctx.translate(x, y); ctx.scale(bounce, bounce);
      ctx.fillStyle = got ? '#fff1b8' : known ? '#e6f0f7' : 'rgba(200,210,220,0.35)';
      ctx.beginPath(); ctx.arc(0, 0, slot * 0.42, 0, TAU); ctx.fill();
      if (got) { ctx.strokeStyle = '#f0b400'; ctx.lineWidth = 3 * u; ctx.stroke(); }
      if (known) { ctx.globalAlpha = got ? 1 : 0.6; drawIcon(key, slot * 0.34); ctx.globalAlpha = 1; }
      if (fresh && pe >= 1) { // はじめて見つけた印
        const a = S.t * 2 + i;
        ctx.fillStyle = '#ffd23f'; starPath(ctx, Math.cos(a) * slot * 0.4, Math.sin(a) * slot * 0.4, 6 * u); ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }
  function replayRect() { const r = 34 * DPR; return [W - r - 22 * DPR, H - r - 22 * DPR, r]; }
  function drawReplay() {
    if (S.replay <= 0) return;
    const [x, y, r] = replayRect();
    const p = 1 + Math.sin(S.t * 3) * 0.04;
    ctx.save(); ctx.globalAlpha = S.replay; ctx.translate(x, y); ctx.scale(p, p);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.shadowColor = 'rgba(0,0,0,0.3)'; ctx.shadowBlur = 10 * DPR;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = '#2a66ad'; ctx.lineWidth = r * 0.16; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 0, r * 0.5, -Math.PI * 0.35, Math.PI * 1.35); ctx.stroke();
    const a = -Math.PI * 0.35, ax = Math.cos(a) * r * 0.5, ay = Math.sin(a) * r * 0.5;
    ctx.fillStyle = '#2a66ad';
    ctx.beginPath(); ctx.moveTo(ax + r * 0.24, ay - r * 0.05); ctx.lineTo(ax - r * 0.1, ay - r * 0.28); ctx.lineTo(ax - r * 0.06, ay + r * 0.18); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  // ================================================================
  //  input
  // ================================================================
  const ptr = { id: -1, t0: 0, tg: null, wx: 0, wy: 0 };
  function toWorld(px, py) { const z = Z0 * cam.z; return [cam.x + cam.sx + (px - W / 2) / z, cam.y + cam.sy + (py - H / 2) / z]; }
  function segDist(x, y, ax, ay, bx, by) {
    const vx = bx - ax, vy = by - ay, t = clamp(((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy || 1), 0, 1);
    return Math.hypot(ax + vx * t - x, ay + vy * t - y);
  }
  function pickTarget(wx, wy) {
    const hr = k => Math.max(k, 30 * DPR / (Z0 * cam.z)); // 指で押しやすい最小の大きさ
    const [kx, ky] = kusuW();
    if (Math.hypot(wx - kx, wy - ky) < hr(30)) return { type: 'kusu' };
    const n = rope.n;
    if (rope.cut && rope.bottle && Math.hypot(wx - rope.px[n - 1], wy - rope.py[n - 1]) < hr(30)) return { type: 'bottle' };
    if (!rope.cut || S.axeStuck > 0) {
      const A = ropeAnchorW();
      if (segDist(wx, wy, A[0], A[1], POST[0], POST[1]) < hr(24) || (wx > 225 && wx < 300 && wy > -150 && wy < -96)) return { type: 'rope' };
    }
    if (ship.held) {
      for (let i = 0; i < S.props.length; i++) {
        if (S.props[i].state !== 'in') continue;
        const [tx, ty] = propTop(i), p = S.props[i];
        if (segDist(wx, wy, tx, ty, p.fx, p.fy) < hr(22)) return { type: 'prop', i };
      }
    }
    for (let i = 0; i < tugs.length; i++) {
      const tg = tugs[i], y = surfY(tg.x) + tg.y;
      if (Math.abs(wx - tg.x) < 52 * tg.s && wy > y - 52 * tg.s && wy < y + 16) return { type: 'tug', i };
    }
    const [lx, ly] = W2L(wx, wy);
    if (lx > -440 && lx < 420 && ly > -230 && ly < 24) return { type: 'ship', lx, ly };
    if (wx > QUAY && wy > surfY(wx) - 30) return { type: 'sea' };
    if (wx < QUAY + 30 && wy > GROUND - 4) return { type: 'crowd' };
    return { type: 'none' };
  }
  function downAct(tg, wx, wy) {
    switch (tg.type) {
      case 'kusu': break; // 離したときに判定（長押しはのぞき見）
      case 'bottle': bottleTap(); break;
      case 'rope':
        if (S.axeStuck > 0) axeTug();
        else if (!rope.cut && S.tCut < 0) { S.charge = 0; S.chargeLv = 0; Snd.tick(0); }
        break;
      case 'prop': removeProp(tg.i); break;
      case 'tug': tugTap(tg.i); break;
      case 'ship':
        if (ship.held) { if (Math.abs(S.tiltTarget) > 1e-4) tiltFixTap(); else hornTap(); }
        else if (ship.onWays) pushShip();
        else if (Math.abs(S.trimD) > 0.5) trimFixTap();
        else if (S.zoom && !S.fetched) fetchTap();
        else shipHorn();
        break;
      case 'sea': seaTap(wx); break;
      case 'crowd': crowdTap(wx); break;
      default:
        // なにもない所：次にさわる所を手で教える
        S.idle = Math.max(S.idle, 3);
        for (let k = 0; k < 6; k++) glints.push({ x: wx, y: wy, vx: R(-50, 50), vy: R(-60, 10), life: 0, max: 0.4, c: '#ffffff' });
    }
  }
  function holdAct(tg, d) {
    if (tg.type === 'rope' && S.charge >= 0) {
      S.charge = d;
      const lv = d < 0.3 ? 0 : d < 1.0 ? 1 : d <= 2.6 ? 2 : 3;
      if (lv !== S.chargeLv) { S.chargeLv = lv; Snd.tick(lv); }
    } else if (tg.type === 'kusu' && S.kusuT < 0) {
      if (d > 0.35) { S.kusuPeek = Math.min(1, (d - 0.35) / 0.6); S.kusuZoomT = S.t; }
      if (d > 2.6) { tg.done = true; S.kusuPeek = 0; openKusudama(true); }
    } else if (tg.type === 'ship' && !ship.held && ship.onWays) {
      if (d > 0.28) S.brake = true;
    } else if (tg.type === 'sea' && d > 0.3) {
      S.seaHold = { x: ptr.wx, p: Math.min(1, (d - 0.3) / 1.4) };
    }
  }
  function upAct(tg, d) {
    if (tg.type === 'rope' && S.charge >= 0) ropeRelease(d);
    else if (tg.type === 'kusu' && !tg.done) {
      if (d < 0.35 || S.kusuT >= 0) kusuTap();
      else { S.kusuPeek = 0; Snd.pop(); } // のぞいて、ぱたん
    } else if (tg.type === 'ship') S.brake = false;
    else if (tg.type === 'sea' && S.seaHold) { const p = S.seaHold.p; S.seaHold = null; seaSpout(ptr.wx, p); }
  }
  function onDown(e) {
    e.preventDefault();
    Snd.init();
    const px = e.clientX * DPR, py = e.clientY * DPR;
    S.userTapped = true; S.idle = 0;
    if (S.fadeOut >= 0) return;
    if (S.replay > 0.5) {
      const [x, y, r] = replayRect();
      if (Math.hypot(px - x, py - y) < r * 1.6) { S.fadeOut = 0; Snd.chime(); return; }
    }
    const [wx, wy] = toWorld(px, py);
    const tg = pickTarget(wx, wy);
    if (ptr.tg) { downAct(tg, wx, wy); return; } // 2本目の指は短いタップ扱い
    ptr.id = e.pointerId; ptr.t0 = S.t; ptr.tg = tg; ptr.wx = wx; ptr.wy = wy;
    try { cv.setPointerCapture(e.pointerId); } catch (err) {}
    downAct(tg, wx, wy);
  }
  function onUp(e) {
    if (e.pointerId !== ptr.id || !ptr.tg) return;
    const tg = ptr.tg, d = S.t - ptr.t0;
    ptr.tg = null; ptr.id = -1; S.idle = 0;
    upAct(tg, d);
  }
  function shipHorn() {
    if (S.t - S.hornT > 2.2) {
      S.hornT = S.t; Snd.horn();
      const [fx, fy] = L2W(334, -212);
      for (let i = 0; i < 18; i++) steams.push({ x: fx + R(-3, 3), y: fy, vx: R(10, 30), vy: -R(30, 70), r: R(4, 8), gr: R(12, 22), life: -i * 0.06, max: R(1.6, 2.6) });
    }
  }
  cv.addEventListener('pointerdown', onDown, { passive: false });
  cv.addEventListener('pointerup', onUp);
  cv.addEventListener('pointercancel', onUp);
  cv.addEventListener('contextmenu', e => e.preventDefault()); // 長押しでメニューが出ないように
  document.addEventListener('gesturestart', e => e.preventDefault());
  document.addEventListener('touchmove', e => e.preventDefault(), { passive: false });

  // ================================================================
  //  sound (Web Audio 合成)
  // ================================================================
  const Snd = (function () {
    let ac = null, master = null, noise = null, brown = null, slide = null;
    function init() {
      try {
        if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
        const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
        ac = new AC();
        master = ac.createGain(); master.gain.value = 0.85;
        const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
        master.connect(comp); comp.connect(ac.destination);
        const len = ac.sampleRate * 2;
        noise = ac.createBuffer(1, len, ac.sampleRate);
        const d = noise.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        brown = ac.createBuffer(1, len, ac.sampleRate);
        const b = brown.getChannelData(0); let last = 0;
        for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; b[i] = last * 3.5; }
        ambient();
      } catch (e) { ac = null; }
    }
    function src(buf, loop) { const s = ac.createBufferSource(); s.buffer = buf; s.loop = !!loop; return s; }
    function env(g, t0, a, peak, d, end) { g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(peak, t0 + a); g.gain.exponentialRampToValueAtTime(end || 0.0001, t0 + a + d); }
    function nburst(t0, dur, type, f, q, peak, a, f2) {
      a = a || 0.005;
      const s = src(noise); const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, t0); if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t0 + dur); fl.Q.value = q;
      const g = ac.createGain(); env(g, t0, a, peak, dur);
      s.connect(fl); fl.connect(g); g.connect(master); s.start(t0, Math.random() * 1.5); s.stop(t0 + dur + a + 0.05);
    }
    function tone(t0, type, f, f2, dur, peak, a) {
      const o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t0); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
      const g = ac.createGain(); env(g, t0, a || 0.005, peak, dur);
      o.connect(g); g.connect(master); o.start(t0); o.stop(t0 + dur + (a || 0) + 0.05);
    }
    function ambient() {
      const s = src(brown, true); const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 500;
      const g = ac.createGain(); g.gain.value = 0.05;
      const lfo = ac.createOscillator(); lfo.frequency.value = 0.13; const lg = ac.createGain(); lg.gain.value = 0.03; lfo.connect(lg); lg.connect(g.gain);
      s.connect(fl); fl.connect(g); g.connect(master); s.start(); lfo.start();
    }
    const api = {
      init,
      cut() { if (!ac) return; const t = ac.currentTime; nburst(t, 0.12, 'bandpass', 1800, 1.2, 0.6); tone(t, 'triangle', 260, 90, 0.5, 0.25); tone(t + 0.01, 'sine', 900, 400, 0.15, 0.12); },
      glass() { if (!ac) return; const t = ac.currentTime; nburst(t, 0.25, 'highpass', 3000, 0.7, 0.4); for (let i = 0; i < 7; i++) tone(t + Math.random() * 0.08, 'sine', 2400 + Math.random() * 3800, 0, 0.18 + Math.random() * 0.3, 0.06); nburst(t + 0.02, 0.5, 'lowpass', 2500, 0.7, 0.15, 0.01, 600); },
      pop() { if (!ac) return; const t = ac.currentTime; nburst(t, 0.15, 'lowpass', 900, 1, 0.5); tone(t, 'sine', 200, 70, 0.2, 0.3); },
      fanfare() {
        if (!ac) return;
        const t0 = ac.currentTime + 0.05, b = 0.21;
        const mel = [[-5, 1], [0, 1], [4, 1], [7, 3], [4, 1], [7, 5], [9, 1], [7, 1], [4, 1], [0, 1], [2, 1], [4, 1], [0, 6]];
        let t = t0;
        const brass = (st, beats, tt, vol) => {
          const f = 523.25 * Math.pow(2, st / 12), dur = beats * b;
          for (const det of [-6, 6]) {
            const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det;
            const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.setValueAtTime(500, tt); fl.frequency.exponentialRampToValueAtTime(2600, tt + 0.05); fl.frequency.exponentialRampToValueAtTime(1500, tt + dur);
            const g = ac.createGain(); g.gain.setValueAtTime(0.0001, tt); g.gain.exponentialRampToValueAtTime(vol, tt + 0.03); g.gain.setValueAtTime(vol, tt + dur * 0.8); g.gain.exponentialRampToValueAtTime(0.0001, tt + dur);
            o.connect(fl); fl.connect(g); g.connect(master); o.start(tt); o.stop(tt + dur + 0.05);
          }
        };
        for (const [st, beats] of mel) { brass(st, beats, t, 0.06); brass(st - (st >= 4 ? 4 : 3), beats, t, 0.035); t += beats * b; }
        brass(-24, 9, t0, 0.04); brass(-17, 8, t0 + 9 * b, 0.04); brass(-24, 9, t0 + 17 * b, 0.04);
        nburst(t0 + 13 * b, 1.2, 'highpass', 6000, 0.5, 0.08, 0.01);
      },
      startSlide() {
        if (!ac || slide) return;
        const s = src(brown, true); const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 170;
        const g = ac.createGain(); g.gain.value = 0.0001;
        s.connect(fl); fl.connect(g); g.connect(master); s.start();
        slide = { s, g, last: 0 };
      },
      slideLevel(v) {
        if (!slide) return;
        const t = ac.currentTime;
        slide.g.gain.setTargetAtTime(Math.min(0.9, 0.05 + v / 160), t, 0.2);
        if (t - slide.last > 0.35 && Math.random() < 0.08 + v / 400) { slide.last = t; nburst(t, 0.25, 'bandpass', 250 + Math.random() * 300, 9, 0.15 + Math.random() * 0.1, 0.03); }
      },
      stopSlide() { if (!slide) return; const t = ac.currentTime; slide.g.gain.setTargetAtTime(0.0001, t, 0.6); const s = slide.s; setTimeout(() => { try { s.stop(); } catch (e) {} }, 3000); slide = null; },
      splash(p) {
        if (!ac) return; const t = ac.currentTime;
        nburst(t, 3.2 * p + 0.6, 'lowpass', 4200, 0.6, 0.9 * p, 0.06, 380);
        nburst(t + 0.05, 2.2 * p, 'bandpass', 900, 0.8, 0.5 * p, 0.12, 300);
        tone(t, 'sine', 70, 38, 1.4, 0.6 * p, 0.02);
        nburst(t + 0.6, 4 * p, 'highpass', 2500, 0.5, 0.12 * p, 0.3);
      },
      applause(dur) {
        if (!ac) return; const t0 = ac.currentTime;
        const n = Math.round(dur * 70);
        for (let i = 0; i < n; i++) {
          const u = i / n, tt = t0 + Math.pow(u, 1.3) * dur;
          nburst(tt, 0.025, 'bandpass', 1000 + Math.random() * 1800, 1.5, (0.05 + Math.random() * 0.1) * (1 - u * 0.8), 0.002);
        }
      },
      horn() { if (!ac) return; const t = ac.currentTime; for (const f of [87, 130.5]) { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 650; const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22, t + 0.18); g.gain.setValueAtTime(0.22, t + 1.6); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.1); o.connect(fl); fl.connect(g); g.connect(master); o.start(t); o.stop(t + 2.2); } },
      plop() { if (!ac) return; const t = ac.currentTime; tone(t, 'sine', 600, 180, 0.15, 0.15); nburst(t, 0.12, 'lowpass', 1200, 1, 0.1); },
      chime() { if (!ac) return; const t = ac.currentTime; tone(t, 'sine', 880, 0, 0.5, 0.1); tone(t + 0.1, 'sine', 1318, 0, 0.6, 0.08); },
      // ---- 追加の音（どれもやさしい音量・高すぎない音程） ----
      knock() { if (!ac) return; const t = ac.currentTime; tone(t, 'triangle', 420, 170, 0.09, 0.3); nburst(t, 0.06, 'bandpass', 1300, 3, 0.25); },
      creak() { if (!ac) return; const t = ac.currentTime; tone(t, 'sawtooth', 120, 92, 0.55, 0.04, 0.08); tone(t + 0.05, 'sine', 240, 180, 0.5, 0.05, 0.05); },
      oops() { if (!ac) return; const t = ac.currentTime; tone(t, 'sine', 660, 470, 0.17, 0.1); tone(t + 0.18, 'sine', 560, 330, 0.28, 0.1); },
      fix() { if (!ac) return; const t = ac.currentTime; [523, 659, 784, 1046].forEach((f, i) => tone(t + i * 0.09, 'sine', f, 0, 0.35, 0.1)); },
      squirt() { if (!ac) return; const t = ac.currentTime; nburst(t, 0.25, 'bandpass', 2200, 1.2, 0.18, 0.01, 1200); tone(t, 'sine', 700, 1300, 0.12, 0.06); },
      toot() { if (!ac) return; const t = ac.currentTime; for (const f of [330, 415]) { const o = ac.createOscillator(); o.type = 'square'; o.frequency.value = f; const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 1100; const g = ac.createGain(); env(g, t, 0.03, 0.05, 0.35); o.connect(fl); fl.connect(g); g.connect(master); o.start(t); o.stop(t + 0.45); } },
      tootShip() { if (!ac) return; const t = ac.currentTime; const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 110; const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 600; const g = ac.createGain(); env(g, t, 0.06, 0.14, 0.4); o.connect(fl); fl.connect(g); g.connect(master); o.start(t); o.stop(t + 0.55); },
      boing() { if (!ac) return; const t = ac.currentTime; tone(t, 'sine', 220, 520, 0.1, 0.14); tone(t + 0.1, 'sine', 520, 200, 0.3, 0.12); },
      pff() { if (!ac) return; const t = ac.currentTime; nburst(t, 0.3, 'lowpass', 700, 0.7, 0.2, 0.02); tone(t + 0.05, 'sine', 400, 300, 0.25, 0.05); },
      umbrella() { if (!ac) return; const t = ac.currentTime; for (let i = 0; i < 6; i++) { const tt = t + i * 0.07 + Math.random() * 0.03; nburst(tt, 0.05, 'bandpass', 1800, 2, 0.12); tone(tt, 'sine', 500, 900, 0.07, 0.05); } },
      tick(lv) { if (!ac) return; const t = ac.currentTime; tone(t, 'sine', [500, 700, 980, 620][lv] || 500, 0, 0.12, 0.08); if (lv === 2) tone(t + 0.08, 'sine', 1300, 0, 0.2, 0.06); },
      squeak() { if (!ac) return; const t = ac.currentTime; tone(t, 'sine', 900, 780, 0.2, 0.025, 0.04); nburst(t, 0.2, 'bandpass', 2600, 4, 0.03, 0.04); },
      quack() { if (!ac) return; const t = ac.currentTime; for (let i = 0; i < 2; i++) { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(560, t + i * 0.22); o.frequency.exponentialRampToValueAtTime(380, t + i * 0.22 + 0.12); const fl = ac.createBiquadFilter(); fl.type = 'bandpass'; fl.frequency.value = 1100; fl.Q.value = 2; const g = ac.createGain(); env(g, t + i * 0.22, 0.01, 0.12, 0.12); o.connect(fl); fl.connect(g); g.connect(master); o.start(t + i * 0.22); o.stop(t + i * 0.22 + 0.2); } },
      stamp() { if (!ac) return; const t = ac.currentTime; tone(t, 'triangle', 784, 0, 0.3, 0.1); tone(t + 0.12, 'triangle', 1175, 0, 0.5, 0.08); tone(t + 0.24, 'sine', 1568, 0, 0.6, 0.05); },
      whoosh() { if (!ac) return; const t = ac.currentTime; nburst(t, 0.22, 'bandpass', 500, 1.2, 0.16, 0.03, 1400); },
      cheer() { if (!ac) return; const t = ac.currentTime; nburst(t, 0.9, 'bandpass', 750, 0.9, 0.12, 0.12); nburst(t + 0.05, 0.8, 'bandpass', 1500, 1.2, 0.06, 0.12); },
      gulls() { if (!ac) return; const t = ac.currentTime; for (let i = 0; i < 4; i++) tone(t + i * 0.18 + Math.random() * 0.05, 'sine', 1500 + Math.random() * 300, 1000, 0.16, 0.04); },
      firework() { if (!ac) return; const t = ac.currentTime; nburst(t, 0.18, 'lowpass', 1400, 0.8, 0.22); tone(t, 'sine', 160, 70, 0.25, 0.12); for (let i = 0; i < 6; i++) nburst(t + 0.15 + Math.random() * 0.5, 0.03, 'highpass', 4000, 0.5, 0.04); },
      suspend() { if (ac && ac.state === 'running') ac.suspend(); },
      resume() { if (ac && ac.state === 'suspended') ac.resume(); },
    };
    // 音の失敗でゲームが止まらないよう、すべて保護する
    const safe = {};
    for (const k in api) safe[k] = function () { try { return api[k].apply(null, arguments); } catch (e) { if (DEBUG) console.warn('snd', k, e); } };
    return safe;
  })();
  document.addEventListener('visibilitychange', () => { if (document.hidden) Snd.suspend(); else Snd.resume(); });

  // ================================================================
  //  loop
  // ================================================================
  let last = performance.now();
  const perf = { acc: 0, n: 0, slow: 0, downs: 0, renderMs: 0 };
  function frame(now) {
    let dt = (now - last) / 1000; last = now;
    if (dt > 0.1) dt = 0.1;
    if (dt < 0) dt = 0;
    const t0 = performance.now();
    try { update(dt); render(); } catch (e) { if (!perf.err) { perf.err = String(e && e.stack || e); console.error(e); } }
    perf.renderMs = perf.renderMs * 0.95 + (performance.now() - t0) * 0.05;
    // 品質の自動調整
    perf.acc += dt; perf.n++;
    if (perf.acc > 3) {
      const avg = perf.acc / perf.n;
      if (avg > 0.026 && perf.downs < 2 && !DEBUG) { perf.downs++; quality *= 0.8; resize(); }
      perf.acc = 0; perf.n = 0;
    }
    if (!DEBUG || !window.__f75.paused) requestAnimationFrame(frame);
  }

  crowd = genCrowd();
  resetState();
  resize();
  cam.x = cam0x();
  window.addEventListener('resize', () => { resize(); });

  window.__f75 = {
    S, ship, cam, perf, paused: false, PT,
    get counts() { return { blobs: blobs.length, jets: jets.length, drops: drops.length, mists: mists.length, foams: foams.length, confetti: confetti.length, balloons: balloons.length }; },
    cut: doCut,
    w2s, zoom: () => Z0 * cam.z,
    step(sec, dt) { dt = dt || 1 / 60; const n = Math.round(sec / dt); for (let i = 0; i < n; i++) update(dt); render(); },
    render,
    pause() { this.paused = true; },
    // ヘッドレス確認用：世界座標を押して dur 秒後に離す
    tapW(wx, wy, dur) {
      const tg = pickTarget(wx, wy);
      ptr.tg = tg; ptr.t0 = S.t; ptr.wx = wx; ptr.wy = wy; ptr.id = 1; S.idle = 0;
      downAct(tg, wx, wy);
      this.step(dur || 0.05);
      ptr.tg = null; ptr.id = -1; upAct(tg, S.t - ptr.t0);
      return tg.type;
    },
    holdStart(wx, wy) { const tg = pickTarget(wx, wy); ptr.tg = tg; ptr.t0 = S.t; ptr.wx = wx; ptr.wy = wy; ptr.id = 1; S.idle = 0; downAct(tg, wx, wy); return tg.type; },
    holdEnd() { const tg = ptr.tg; if (!tg) return; ptr.tg = null; ptr.id = -1; upAct(tg, S.t - ptr.t0); },
    propPt(i) { const [tx, ty] = propTop(i), p = S.props[i]; return [lerp(tx, p.fx, 0.5), lerp(ty, p.fy, 0.5)]; },
    ropePt() { const A = ropeAnchorW(); return [lerp(A[0], POST[0], 0.6), lerp(A[1], POST[1], 0.6)]; },
    kusuPt: () => kusuW(), L2W, rope, tugs: () => tugs, surfY: x => surfY(x), toWorld, loadBook,
    bottlePt() { return [rope.px[rope.n - 1], rope.py[rope.n - 1]]; },
  };
  if (DEBUG && /pause/.test(QS)) window.__f75.paused = true;
  if (!window.__f75.paused) requestAnimationFrame(frame); else render();
})();
