/* f76 絞り染め — plain Canvas 2D only. No external assets. */
'use strict';
(() => {
const cv = document.getElementById('c');
const ctx = cv.getContext('2d', { alpha: false });
const TAU = Math.PI * 2;
const Q = new URLSearchParams(location.search);

// ---------------------------------------------------------------- utils
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const easeIO = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = t => 1 - Math.pow(1 - t, 3);
const easeSine = t => 0.5 - 0.5 * Math.cos(Math.PI * clamp(t, 0, 1));
function mkRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function mkCanvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }
// periodic 1D value noise: f(x) for x in [0,1) -> [0,1]
function pnoise(F, rng) {
  const n = Math.max(2, F | 0), a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = rng();
  return x => {
    let f = x * n; f -= Math.floor(f / n) * n;
    const i = f | 0, t = f - i, s = t * t * (3 - 2 * t);
    return a[i % n] * (1 - s) + a[(i + 1) % n] * s;
  };
}
const rgbs = (r, g, b, a) => (a === undefined
  ? 'rgb(' + (r | 0) + ',' + (g | 0) + ',' + (b | 0) + ')'
  : 'rgba(' + (r | 0) + ',' + (g | 0) + ',' + (b | 0) + ',' + a.toFixed(3) + ')');
function rrect(g, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
}

// ---------------------------------------------------------------- dyes
const CLOTH = [247, 245, 239];
const DYES = [
  { rgb: [252, 194, 26] },   // きいろ
  { rgb: [232, 64, 138] },   // もも
  { rgb: [26, 146, 214] },   // そら
  { rgb: [34, 50, 128] },    // あい
].map(d => {
  d.A = d.rgb.map((c, i) => Math.max(0, Math.log(CLOTH[i] / c)));
  const deep = d.A.map(a => 255 * Math.exp(-a * 1.9));
  d.deep = deep;
  d.mid = d.A.map(a => 255 * Math.exp(-a * 1.05));
  d.light = d.A.map(a => 255 * Math.exp(-a * 0.45));
  return d;
});

// ---------------------------------------------------------------- audio (synth only)
const SFX = (() => {
  let ac = null, master = null, nbuf = null, windG = null, windF = null, windOn = false;
  function init() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    try { ac = new AC(); } catch (e) { ac = null; return; }
    master = ac.createGain(); master.gain.value = 0.75;
    const comp = ac.createDynamicsCompressor();
    master.connect(comp); comp.connect(ac.destination);
    nbuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = nbuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const s = ac.createBufferSource(); s.buffer = ac.createBuffer(1, 1, 22050); s.connect(master); s.start(0);
  }
  function env(g, t, a, peak, d) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
  function tone(f0, f1, dur, type, vol, delay) {
    if (!ac) return;
    const t = ac.currentTime + (delay || 0);
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    env(g, t, 0.006, vol, dur); o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.08);
  }
  function noise(dur, vol, type, f0, f1, q, delay) {
    if (!ac) return;
    const t = ac.currentTime + (delay || 0);
    const s = ac.createBufferSource(); s.buffer = nbuf;
    const f = ac.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(f0, t);
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    f.Q.value = q || 0.7;
    const g = ac.createGain(); env(g, t, 0.012, vol, dur);
    s.connect(f); f.connect(g); g.connect(master); s.start(t, Math.random() * 1.4); s.stop(t + dur + 0.08);
  }
  function bell(f, vol, delay) {
    tone(f, 0, 2.4, 'sine', vol, delay); tone(f * 2.0, 0, 1.3, 'sine', vol * 0.22, delay); tone(f * 3.01, 0, 0.6, 'sine', vol * 0.07, delay);
  }
  function startWind() {
    if (!ac || windOn) return; windOn = true;
    const s = ac.createBufferSource(); s.buffer = nbuf; s.loop = true;
    windF = ac.createBiquadFilter(); windF.type = 'lowpass'; windF.frequency.value = 420; windF.Q.value = 0.4;
    windG = ac.createGain(); windG.gain.value = 0.0001;
    s.connect(windF); windF.connect(windG); windG.connect(master); s.start();
  }
  return {
    init,
    plop() { tone(360, 110, 0.24, 'sine', 0.32); noise(0.4, 0.2, 'lowpass', 2400, 380, 0.8); },
    drip() { tone(950 + Math.random() * 650, 420, 0.1, 'sine', 0.06); },
    bubble() { tone(520 + Math.random() * 500, 1500, 0.07, 'sine', 0.035); },
    pop() { tone(330, 85, 0.15, 'triangle', 0.32); noise(0.05, 0.22, 'highpass', 3200, 0, 0.7); },
    swish() { noise(0.9, 0.16, 'bandpass', 420, 2300, 1.1); },
    soft() { noise(0.5, 0.08, 'bandpass', 900, 500, 0.9); },
    chime() {
      const n = [587.3, 659.3, 784.0, 880.0, 987.8, 1174.7, 1318.5, 1568.0];
      n.forEach((f, i) => bell(f, 0.1, i * 0.11));
      tone(293.7, 0, 3.4, 'sine', 0.07, 0); tone(440, 0, 3.0, 'sine', 0.04, 0.05);
    },
    sparkle() { if (ac) bell(1700 + Math.random() * 900, 0.03, 0); },
    wind(level) {
      if (!ac) return; startWind();
      const t = ac.currentTime;
      windG.gain.setTargetAtTime(0.02 + level * 0.07, t, 0.4);
      windF.frequency.setTargetAtTime(300 + level * 500, t, 0.4);
    },
    windOff() { if (windG && ac) windG.gain.setTargetAtTime(0.0001, ac.currentTime, 0.3); },
  };
})();

// ---------------------------------------------------------------- canvas size / layout
let W = 0, H = 0, DPR = 1, quality = 1;
let L = null;
let BG = {};

function computeLayout() {
  const jw = Math.min(W / 5.0, H * 0.25);
  const jh = Math.min(H * 0.42, jw * (W < H ? 2.4 : 1.9));
  const jarBottom = H - Math.max(12, H * 0.05);
  const jarTop = jarBottom - jh;
  const gap = (W - 4 * jw) / 5;
  const margin = Math.max(14, H * 0.035);
  let Lu = jh * 0.6;
  const maxLu = (jarTop - margin - Math.max(8, H * 0.02)) / (0.14 + 1.44);
  if (Lu > maxLu) Lu = maxLu;
  const pinLen = 0.14 * Lu, rodLen = pinLen + 1.44 * Lu;
  const restY = jarTop - margin - rodLen;
  const jars = DYES.map((d, i) => {
    const j = { i, d, cx: gap + jw / 2 + i * (jw + gap), top: jarTop, bottom: jarBottom, w: jw, h: jh };
    j.x0 = j.cx - jw / 2; j.x1 = j.cx + jw / 2;
    j.ry = jw * 0.12; j.ryb = j.ry * 1.18; j.wall = Math.max(2, jw * 0.03);
    j.ly = jarTop + jh * 0.15; j.lrx = jw / 2 - j.wall; j.lry = j.ry * 0.97; j.gb = jh * 0.05;
    return j;
  });
  const Cw = Math.min(W * 0.62, H * 0.64);
  L = {
    jw, jh, jarTop, jarBottom, jars, Lu, pinLen, rodLen, restY, margin,
    horizon: jarBottom - jh * 0.62,
    Sf: Math.max(W, H) / 2 * 1.04, cx: W / 2, cy: H / 2,
    Cw, poleY: H * 0.13, ground: H * 0.64,
  };
  // jar paths
  for (const j of jars) {
    const body = new Path2D();
    body.moveTo(j.x0, j.top); body.lineTo(j.x0, j.bottom - j.ryb);
    body.ellipse(j.cx, j.bottom - j.ryb, jw / 2, j.ryb, 0, Math.PI, 0, true);
    body.lineTo(j.x1, j.top); body.closePath();
    j.body = body;
    const liq = new Path2D();
    const lb = j.bottom - j.ryb - j.gb;
    liq.moveTo(j.x0 + j.wall, j.ly); liq.lineTo(j.x0 + j.wall, lb);
    liq.ellipse(j.cx, lb, j.lrx, j.ryb * 0.95, 0, Math.PI, 0, true);
    liq.lineTo(j.x1 - j.wall, j.ly); liq.closePath();
    j.liq = liq;
    const surf = new Path2D(); surf.ellipse(j.cx, j.ly, j.lrx, j.lry, 0, 0, TAU); j.surf = surf;
    // gradients (main ctx)
    const mg = ctx.createLinearGradient(j.x0, 0, j.x1, 0);
    for (let k = 0; k <= 10; k++) {
      const u = k / 5 - 1, th = Math.sqrt(Math.max(0, 1 - u * u));
      const kk = 0.35 + 1.35 * th + (1 - th) * 0.5;
      mg.addColorStop(k / 10, rgbs(...j.d.A.map(a => 255 * Math.exp(-a * kk))));
    }
    j.mulGrad = mg;
    const scg = ctx.createLinearGradient(0, j.ly, 0, j.bottom);
    const mm = j.d.mid, dd = j.d.deep;
    scg.addColorStop(0, rgbs(mm[0], mm[1], mm[2], 0.5)); scg.addColorStop(1, rgbs(dd[0], dd[1], dd[2], 0.55));
    j.scatGrad = scg;
    const sg = ctx.createLinearGradient(0, j.ly - j.lry, 0, j.ly + j.lry);
    const back = j.d.deep.map((c, i) => lerp(c, [236, 228, 214][i], 0.55));
    const front = j.d.deep.map(c => c * 0.8);
    sg.addColorStop(0, rgbs(...back)); sg.addColorStop(0.45, rgbs(...j.d.deep)); sg.addColorStop(1, rgbs(...front));
    j.surfGrad = sg;
    const hg = ctx.createLinearGradient(j.cx - jw * 0.4, 0, j.cx - jw * 0.27, 0);
    hg.addColorStop(0, 'rgba(255,255,255,0)'); hg.addColorStop(0.5, 'rgba(255,255,255,0.42)'); hg.addColorStop(1, 'rgba(255,255,255,0)');
    j.hiGrad = hg;
    const hg2 = ctx.createLinearGradient(j.cx + jw * 0.28, 0, j.cx + jw * 0.36, 0);
    hg2.addColorStop(0, 'rgba(255,255,255,0)'); hg2.addColorStop(0.5, 'rgba(255,255,255,0.2)'); hg2.addColorStop(1, 'rgba(255,255,255,0)');
    j.hiGrad2 = hg2;
  }
  // rod shading gradient (local coords)
  const Lr = L.Lu;
  const cg = ctx.createLinearGradient(-0.3 * Lr, 0, 0.3 * Lr, 0);
  cg.addColorStop(0, 'rgba(255,255,255,0.26)'); cg.addColorStop(0.25, 'rgba(255,255,255,0.1)');
  cg.addColorStop(0.55, 'rgba(0,0,0,0)'); cg.addColorStop(0.82, 'rgba(10,0,20,0.2)'); cg.addColorStop(1, 'rgba(10,0,20,0.4)');
  L.rodCyl = cg;
}

function resize() {
  W = Math.max(1, window.innerWidth); H = Math.max(1, window.innerHeight);
  const dpr = window.devicePixelRatio || 1;
  const budget = 3.0e6 * quality;
  DPR = Math.max(0.6, Math.min(dpr, 2, Math.sqrt(budget / (W * H))));
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  cv.style.width = W + 'px'; cv.style.height = H + 'px';
  computeLayout();
  buildBackgrounds();
  if (R) {
    R.rod.hx = clamp(R.rod.hx, 0, W);
    if (R.busy) { R.busy.j = L.jars[R.busy.j.i]; R.busy.x0 = R.rod.hx; }
    if (R.phase === 'dip' && !R.busy) R.rod.hy = L.restY;
    if (R.phase === 'untie') { R.rod.hy = L.restY; R.rod.hx = W / 2; }
    R.parts.length = 0; R.drops.length = 0; R.ripples.length = 0; R.bubbles.length = 0;
  }
}

// ---------------------------------------------------------------- background builders
function noiseTile(size, rng, amp) {
  const c = mkCanvas(size, size), g = c.getContext('2d');
  const id = g.createImageData(size, size), d = id.data;
  for (let i = 0; i < d.length; i += 4) { const v = 128 + (rng() - 0.5) * amp * 2; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
  g.putImageData(id, 0, 0); return c;
}
function softLayer(scale) { // low-res canvas for blur-by-upscale
  const c = mkCanvas(W * DPR / scale, H * DPR / scale), g = c.getContext('2d');
  g.scale(DPR / scale, DPR / scale); return { c, g };
}
function vignette(g, a) {
  const vg = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.6);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(20,10,0,' + a + ')');
  g.fillStyle = vg; g.fillRect(0, 0, W, H);
}

function buildFront() {
  const c = mkCanvas(W * DPR, H * DPR), g = c.getContext('2d'); g.scale(DPR, DPR);
  const rng = mkRng(11), hz = L.horizon;
  // wall
  let gr = g.createLinearGradient(0, 0, 0, hz);
  gr.addColorStop(0, '#c9bba2'); gr.addColorStop(0.65, '#dccfb8'); gr.addColorStop(1, '#d3c4aa');
  g.fillStyle = gr; g.fillRect(0, 0, W, hz + 2);
  const nt = noiseTile(96, rng, 30);
  g.save(); g.globalAlpha = 0.07; g.globalCompositeOperation = 'multiply';
  g.fillStyle = g.createPattern(nt, 'repeat'); g.fillRect(0, 0, W, hz + 2); g.restore();
  // window light (soft)
  const sl = softLayer(10);
  {
    const lg = sl.g;
    const wx = W * 0.05, wy = hz * 0.08, ww = Math.min(W * 0.4, hz * 1.15), wh = hz * 0.72;
    const P = [[wx, wy], [wx + ww, wy + ww * 0.04], [wx + ww * 1.1, wy + wh], [wx + ww * 0.08, wy + wh * 0.96]];
    lg.fillStyle = 'rgba(255,238,196,0.62)';
    lg.beginPath(); P.forEach((p, i) => (i ? lg.lineTo(p[0], p[1]) : lg.moveTo(p[0], p[1]))); lg.closePath(); lg.fill();
    lg.globalCompositeOperation = 'destination-out'; lg.fillStyle = 'rgba(0,0,0,0.7)';
    const mx = (t, s) => [lerp(lerp(P[0][0], P[1][0], t), lerp(P[3][0], P[2][0], t), s), lerp(lerp(P[0][1], P[1][1], t), lerp(P[3][1], P[2][1], t), s)];
    const bar = (a, b, c2, d) => { lg.beginPath(); [a, b, c2, d].forEach((p, i) => (i ? lg.lineTo(p[0], p[1]) : lg.moveTo(p[0], p[1]))); lg.closePath(); lg.fill(); };
    bar(mx(0.48, 0), mx(0.53, 0), mx(0.53, 1), mx(0.48, 1));
    bar(mx(0, 0.47), mx(1, 0.47), mx(1, 0.52), mx(0, 0.52));
    // light on table
    lg.globalCompositeOperation = 'source-over';
    lg.fillStyle = 'rgba(255,236,190,0.30)';
    lg.beginPath(); lg.moveTo(W * 0.02, hz + 4); lg.lineTo(W * 0.42, hz + 4); lg.lineTo(W * 0.62, H); lg.lineTo(W * 0.0, H); lg.closePath(); lg.fill();
  }
  // table
  gr = g.createLinearGradient(0, hz, 0, H);
  gr.addColorStop(0, '#9c6d45'); gr.addColorStop(1, '#6e4528');
  g.fillStyle = gr; g.fillRect(0, hz, W, H - hz);
  const vpY = hz - H * 2.4, sc = (hz - vpY) / (H - vpY);
  const pw = Math.max(70, W / 8.5);
  const xb = xf => W / 2 + (xf - W / 2) * sc;
  for (let k = -14; k <= 14; k++) {
    const xf0 = W / 2 + (k - 0.5) * pw, xf1 = xf0 + pw;
    if (xf1 < -pw * 3 || xf0 > W + pw * 3) continue;
    const xb0 = xb(xf0), xb1 = xb(xf1);
    const tone = (rng() - 0.5) * 0.12;
    g.fillStyle = tone > 0 ? 'rgba(255,220,170,' + tone + ')' : 'rgba(40,20,5,' + (-tone) + ')';
    g.beginPath(); g.moveTo(xb0, hz); g.lineTo(xb1, hz); g.lineTo(xf1, H); g.lineTo(xf0, H); g.closePath(); g.fill();
    for (let q = 0; q < 16; q++) {
      const u = rng(), fr = 2 + rng() * 5, ph = rng() * TAU, wob = (rng() - 0.5) * 0.08;
      g.beginPath();
      for (let s = 0; s <= 24; s++) {
        const t = s / 24, y = lerp(hz, H, t);
        const x = lerp(lerp(xb0, xb1, u), lerp(xf0, xf1, u), t) + Math.sin(t * fr + ph) * pw * wob * t;
        s ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.strokeStyle = 'rgba(60,30,10,' + (0.06 + rng() * 0.12).toFixed(3) + ')';
      g.lineWidth = 0.6 + rng() * 1.4; g.stroke();
    }
    g.strokeStyle = 'rgba(35,18,6,0.5)'; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(xb0, hz); g.lineTo(xf0, H); g.stroke();
    g.strokeStyle = 'rgba(255,220,180,0.1)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(xb0 + 1.5, hz); g.lineTo(xf0 + 2, H); g.stroke();
  }
  // light
  g.drawImage(sl.c, 0, 0, W, H);
  // table back edge + contact shadows
  gr = g.createLinearGradient(0, hz - 18, 0, hz); gr.addColorStop(0, 'rgba(60,40,20,0)'); gr.addColorStop(1, 'rgba(60,40,20,0.22)');
  g.fillStyle = gr; g.fillRect(0, hz - 18, W, 18);
  gr = g.createLinearGradient(0, hz, 0, hz + 40); gr.addColorStop(0, 'rgba(20,8,0,0.35)'); gr.addColorStop(1, 'rgba(20,8,0,0)');
  g.fillStyle = gr; g.fillRect(0, hz, W, 40);
  g.fillStyle = 'rgba(255,230,200,0.18)'; g.fillRect(0, hz, W, 1.5);
  // jar shadows & coloured caustics
  const sh = softLayer(6);
  for (const j of L.jars) {
    sh.g.fillStyle = 'rgba(30,12,0,0.42)';
    sh.g.beginPath(); sh.g.ellipse(j.cx + j.w * 0.42, j.bottom - j.ryb * 0.4, j.w * 0.8, j.ryb * 1.25, 0, 0, TAU); sh.g.fill();
    sh.g.fillStyle = 'rgba(20,8,0,0.5)';
    sh.g.beginPath(); sh.g.ellipse(j.cx + j.w * 0.05, j.bottom - j.ryb * 0.8, j.w * 0.56, j.ryb * 1.05, 0, 0, TAU); sh.g.fill();
  }
  g.drawImage(sh.c, 0, 0, W, H);
  const ca = softLayer(4);
  for (const j of L.jars) {
    const cc = j.d.light;
    ca.g.fillStyle = rgbs(cc[0], cc[1], cc[2], 0.55);
    ca.g.beginPath(); ca.g.ellipse(j.cx + j.w * 0.5, j.bottom - j.ryb * 0.25, j.w * 0.34, j.ryb * 0.55, 0, 0, TAU); ca.g.fill();
    ca.g.fillStyle = 'rgba(255,250,230,0.45)';
    ca.g.beginPath(); ca.g.ellipse(j.cx + j.w * 0.52, j.bottom - j.ryb * 0.25, j.w * 0.1, j.ryb * 0.18, 0, 0, TAU); ca.g.fill();
  }
  g.save(); g.globalCompositeOperation = 'screen'; g.drawImage(ca.c, 0, 0, W, H); g.restore();
  vignette(g, 0.28);
  return c;
}

function buildTop() {
  const c = mkCanvas(W * DPR, H * DPR), g = c.getContext('2d'); g.scale(DPR, DPR);
  const rng = mkRng(23);
  g.fillStyle = '#a0714a'; g.fillRect(0, 0, W, H);
  const ph = Math.max(80, Math.min(W, H) / 6.5);
  for (let y0 = -ph * 0.3, k = 0; y0 < H; y0 += ph, k++) {
    const tone = (rng() - 0.5) * 0.16;
    g.fillStyle = tone > 0 ? 'rgba(255,215,160,' + tone + ')' : 'rgba(40,18,4,' + (-tone) + ')';
    g.fillRect(0, y0, W, ph);
    for (let q = 0; q < 22; q++) {
      const u = rng(), fr = (0.002 + rng() * 0.006), p0 = rng() * TAU, amp = ph * (0.02 + rng() * 0.08);
      g.beginPath();
      for (let x = -10; x <= W + 20; x += 16) {
        const y = y0 + u * ph + Math.sin(x * fr + p0) * amp + Math.sin(x * fr * 3.1 + p0 * 2) * amp * 0.25;
        x > -10 ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.strokeStyle = 'rgba(70,36,12,' + (0.05 + rng() * 0.13).toFixed(3) + ')';
      g.lineWidth = 0.6 + rng() * 1.6; g.stroke();
    }
    if (rng() < 0.6) {
      const kx = rng() * W, ky = y0 + ph * (0.3 + rng() * 0.4);
      for (let r = 3; r < 16; r += 3) {
        g.strokeStyle = 'rgba(60,28,8,' + (0.25 - r * 0.012).toFixed(3) + ')'; g.lineWidth = 1.2;
        g.beginPath(); g.ellipse(kx, ky, r * 2.6, r * 0.8, 0, 0, TAU); g.stroke();
      }
    }
    g.fillStyle = 'rgba(30,14,4,0.55)'; g.fillRect(0, y0 + ph - 1.5, W, 2);
    g.fillStyle = 'rgba(255,225,190,0.1)'; g.fillRect(0, y0 + ph + 0.5, W, 1);
  }
  const sl = softLayer(10);
  sl.g.fillStyle = 'rgba(255,238,200,0.32)';
  sl.g.beginPath(); sl.g.moveTo(-W * 0.1, -H * 0.1); sl.g.lineTo(W * 0.55, -H * 0.1); sl.g.lineTo(W * 0.25, H * 0.75); sl.g.lineTo(-W * 0.3, H * 0.75); sl.g.closePath(); sl.g.fill();
  g.save(); g.globalCompositeOperation = 'screen'; g.drawImage(sl.c, 0, 0, W, H); g.restore();
  const lg = g.createLinearGradient(0, 0, W, H);
  lg.addColorStop(0, 'rgba(255,240,210,0.12)'); lg.addColorStop(1, 'rgba(0,0,0,0.2)');
  g.fillStyle = lg; g.fillRect(0, 0, W, H);
  vignette(g, 0.35);
  return c;
}

function buildSky() {
  const c = mkCanvas(W * DPR, H * DPR), g = c.getContext('2d'); g.scale(DPR, DPR);
  const rng = mkRng(37), gy = L.ground;
  let gr = g.createLinearGradient(0, 0, 0, gy);
  gr.addColorStop(0, '#3f8fd8'); gr.addColorStop(0.55, '#86c0ec'); gr.addColorStop(1, '#d6ebf6');
  g.fillStyle = gr; g.fillRect(0, 0, W, gy + 2);
  const sun = g.createRadialGradient(W * 0.1, H * 0.04, 0, W * 0.1, H * 0.04, Math.max(W, H) * 0.6);
  sun.addColorStop(0, 'rgba(255,252,230,0.95)'); sun.addColorStop(0.12, 'rgba(255,248,220,0.5)'); sun.addColorStop(1, 'rgba(255,248,220,0)');
  g.fillStyle = sun; g.fillRect(0, 0, W, gy);
  // far mountains
  const ridge = (base, amp, col, f1, f2, seed) => {
    const n1 = pnoise(f1, mkRng(seed)), n2 = pnoise(f2, mkRng(seed + 1));
    g.fillStyle = col; g.beginPath(); g.moveTo(0, gy + 2);
    for (let x = 0; x <= W; x += 8) { const u = x / W; g.lineTo(x, base - amp * (0.65 * n1(u * 0.999) + 0.35 * n2(u * 0.999))); }
    g.lineTo(W, gy + 2); g.closePath(); g.fill();
  };
  ridge(gy - H * 0.02, H * 0.14, 'rgba(150,182,206,0.9)', 5, 17, 3);
  ridge(gy + 1, H * 0.08, 'rgba(112,150,128,0.95)', 7, 23, 9);
  // tree line
  for (let x = -10; x < W + 20; x += 6 + rng() * 10) {
    const r = 6 + rng() * 12;
    g.fillStyle = rgbs(60 + rng() * 25, 100 + rng() * 30, 62 + rng() * 20, 0.9);
    g.beginPath(); g.ellipse(x, gy - r * 0.3, r, r * 0.8, 0, 0, TAU); g.fill();
  }
  // field
  gr = g.createLinearGradient(0, gy, 0, H);
  gr.addColorStop(0, '#8cbd5f'); gr.addColorStop(0.4, '#6da445'); gr.addColorStop(1, '#4b8530');
  g.fillStyle = gr; g.fillRect(0, gy, W, H - gy);
  for (let i = 0; i < W * H / 900; i++) {
    const y = gy + Math.pow(rng(), 0.8) * (H - gy), x = rng() * W, d = (y - gy) / (H - gy);
    const len = 2 + d * 10, light = rng() < 0.5;
    g.strokeStyle = light ? 'rgba(210,240,150,' + (0.1 + rng() * 0.15).toFixed(3) + ')' : 'rgba(30,70,20,' + (0.1 + rng() * 0.18).toFixed(3) + ')';
    g.lineWidth = 0.6 + d * 1.2;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rng() - 0.5) * len * 0.6, y - len); g.stroke();
  }
  // haze at horizon
  gr = g.createLinearGradient(0, gy - H * 0.06, 0, gy + H * 0.05);
  gr.addColorStop(0, 'rgba(230,242,248,0)'); gr.addColorStop(0.5, 'rgba(230,242,248,0.35)'); gr.addColorStop(1, 'rgba(230,242,248,0)');
  g.fillStyle = gr; g.fillRect(0, gy - H * 0.06, W, H * 0.11);
  return c;
}

function buildPoleLayer() {
  const Cw = L.Cw, py = L.poleY, groundY = H * 0.9;
  const px0 = W / 2 - Cw / 2 - Math.max(40, W * 0.08), px1 = W / 2 + Cw / 2 + Math.max(40, W * 0.08);
  const pw = Math.max(10, Math.min(W, H) * 0.022);
  const bx = Math.max(0, px0 - pw * 3), by = Math.max(0, py - pw * 3), bw = Math.min(W, px1 + pw * 8) - bx, bh = Math.min(H, groundY + pw * 2) - by;
  const c = mkCanvas(bw * DPR, bh * DPR), g = c.getContext('2d'); g.scale(DPR, DPR); g.translate(-bx, -by);
  c.box = [bx, by, bw, bh];
  // post shadows on grass
  for (const x of [px0, px1]) {
    const rg = g.createRadialGradient(x + pw * 2, groundY + 3, 0, x + pw * 2, groundY + 3, pw * 4);
    rg.addColorStop(0, 'rgba(20,45,10,0.35)'); rg.addColorStop(1, 'rgba(20,45,10,0)');
    g.save(); g.translate(0, groundY + 3); g.scale(1, 0.22); g.translate(0, -(groundY + 3));
    g.fillStyle = rg; g.beginPath(); g.arc(x + pw * 2, groundY + 3, pw * 4, 0, TAU); g.fill(); g.restore();
  }
  for (const x of [px0, px1]) {
    const gr = g.createLinearGradient(x - pw / 2, 0, x + pw / 2, 0);
    gr.addColorStop(0, '#8a6440'); gr.addColorStop(0.35, '#b38a5e'); gr.addColorStop(1, '#5e4026');
    g.fillStyle = gr; g.fillRect(x - pw / 2, py - pw * 1.2, pw, groundY - py + pw * 1.2);
    g.fillStyle = 'rgba(40,25,10,0.25)'; g.fillRect(x - pw / 2, groundY - 6, pw, 6);
  }
  // bamboo pole
  const th = Math.max(7, Math.min(W, H) * 0.014);
  const gr = g.createLinearGradient(0, py - th / 2, 0, py + th / 2);
  gr.addColorStop(0, '#efe2b0'); gr.addColorStop(0.35, '#d9c27e'); gr.addColorStop(1, '#8f7a3e');
  g.fillStyle = gr; g.beginPath(); rrect(g, px0 - pw * 1.6, py - th / 2, px1 - px0 + pw * 3.2, th, th / 2); g.fill();
  for (let x = px0 - pw; x < px1 + pw; x += (px1 - px0) / 5.3) {
    g.fillStyle = 'rgba(110,90,40,0.55)'; g.fillRect(x, py - th / 2, 2.2, th);
    g.fillStyle = 'rgba(255,250,220,0.5)'; g.fillRect(x + 2.2, py - th / 2, 1.2, th);
  }
  return c;
}

function buildClouds() {
  const rng = mkRng(91), out = [];
  for (let i = 0; i < 5; i++) {
    const cw = Math.max(160, W * (0.16 + rng() * 0.14)), ch = cw * 0.42;
    const c = mkCanvas(cw * DPR * 0.5, ch * DPR * 0.5), g = c.getContext('2d'); g.scale(DPR * 0.5, DPR * 0.5);
    for (let k = 0; k < 14; k++) {
      const x = cw * (0.15 + rng() * 0.7), y = ch * (0.45 + rng() * 0.25), r = ch * (0.2 + rng() * 0.28);
      const rg = g.createRadialGradient(x, y - r * 0.2, 0, x, y, r);
      rg.addColorStop(0, 'rgba(255,255,255,0.9)'); rg.addColorStop(0.6, 'rgba(250,252,255,0.55)'); rg.addColorStop(1, 'rgba(240,246,252,0)');
      g.fillStyle = rg; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    }
    out.push({ c, w: cw, h: ch, x: rng() * W, y: H * (0.03 + rng() * 0.3), v: 5 + rng() * 9 });
  }
  return out;
}

function buildSprites() {
  const s = mkCanvas(128, 128), g = s.getContext('2d');
  const rg = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  rg.addColorStop(0, 'rgba(25,12,0,0.55)'); rg.addColorStop(0.55, 'rgba(25,12,0,0.25)'); rg.addColorStop(1, 'rgba(25,12,0,0)');
  g.fillStyle = rg; g.fillRect(0, 0, 128, 128);
  return { shadow: s };
}

function buildBackgrounds() {
  BG.front = buildFront();
  BG.top = buildTop();
  BG.sky = buildSky();
  BG.pole = buildPoleLayer();
  BG.clouds = buildClouds();
  BG.spr = buildSprites();
  BG.grass = [];
  const rng = mkRng(55);
  const n = Math.round(W / 7);
  for (let i = 0; i < n; i++) {
    BG.grass.push({ x: rng() * W, y: H * (0.92 + rng() * 0.09), h: 14 + rng() * 30, lean: (rng() - 0.5) * 0.5, c: (rng() * 3) | 0, ph: rng() * TAU });
  }
  BG.shadeT = 0; BG.shade = null;
}

// ---------------------------------------------------------------- run state
let R = null;
const BAND_S = [0.2, 0.42, 0.64, 0.86];

function makeRodGeom(rng) {
  const creases = [];
  for (let i = 0; i < 13; i++) creases.push({ v: (rng() * 2 - 1) * 0.86, a: 0.06 + rng() * 0.12, f: 3 + rng() * 7, p: rng() * TAU, s0: 0.03 + rng() * 0.12, s1: 0.72 + rng() * 0.28 });
  const tails = [
    { u: 0.64 + rng() * 0.06, len: 1.31 + rng() * 0.04 },
    { u: 0.0 + rng() * 0.1, len: 1.39 + rng() * 0.04 },
    { u: -0.62 - rng() * 0.06, len: 1.28 + rng() * 0.05 },
  ];
  const notches = [{ u: 0.34, s: 1.2 + rng() * 0.04 }, { u: -0.3, s: 1.19 + rng() * 0.04 }];
  return { creases, tails, notches, sideN: [pnoise(9, rng), pnoise(9, rng)] };
}

function newRun() {
  const seed = Q.has('seed') ? (parseInt(Q.get('seed'), 10) + (R ? R.seed + 1 : 0)) : ((Math.random() * 2 ** 31) | 0);
  const rng = mkRng(seed);
  R = {
    seed, rng,
    phase: 'dip', pt: 0, T: 0, idle: 0,
    fadeIn: 1, fadeOut: 0, restarting: false,
    bands: BAND_S.map(b => ({ s: b + (rng() - 0.5) * 0.02, pinch: 1, popT: -1 })),
    dips: [], busy: null, queue: -1,
    rod: { hx: W / 2, hy: L.restY, ang: 0.0, av: 0, pvx: 0, phx: W / 2 },
    loose: 0,
    parts: [], drops: [], ripples: [], bubbles: [], fly: [], sparks: [],
    dripT: 0, dripAcc: 0, dripCol: [80, 80, 80],
    geom: makeRodGeom(rng),
    pat: null, texLow: null, gen: null, genLow: null, texLevels: null,
    un: null, bl: null, rv: null, hg: null,
    usedJars: [false, false, false, false],
  };
  R.pat = makePattern(mkRng(seed ^ 0x5bd1e995), R.bands.map(b => b.s));
  BG.front = buildFront(); // clean stains
}

// ---------------------------------------------------------------- dye math (rod)
const tmpA = [0, 0, 0, 0];
function rodAbs(s) {
  let A0 = 0, A1 = 0, A2 = 0, wet = 0;
  for (const dp of R.dips) {
    if (dp.front > 5) continue;
    const dd = s - dp.front;
    const cov = sstep(-0.012, 0.012, dd);
    if (cov <= 0) continue;
    const conc = cov * (1 + 0.6 * Math.exp(-Math.max(0, dd) * 40));
    const keep = 1 - 0.7 * cov;
    A0 = A0 * keep + dp.A[0] * conc; A1 = A1 * keep + dp.A[1] * conc; A2 = A2 * keep + dp.A[2] * conc;
    if (cov > wet) wet = cov;
  }
  tmpA[0] = A0; tmpA[1] = A1; tmpA[2] = A2; tmpA[3] = wet;
  return tmpA;
}
function rodRGB(s) {
  const a = rodAbs(s), w = a[3], k = 1.2;
  return [
    CLOTH[0] * Math.exp(-(a[0] * k + 0.07 * w)) * (1 - 0.03 * w),
    CLOTH[1] * Math.exp(-(a[1] * k + 0.07 * w)) * (1 - 0.03 * w),
    CLOTH[2] * Math.exp(-(a[2] * k + 0.06 * w)) * (1 - 0.03 * w),
  ];
}

// ---------------------------------------------------------------- rod drawing
function rodHalfW(s, side) {
  let w = 0.25 * (1 - Math.exp(-s / 0.15)) * (0.78 + 0.3 * Math.min(s, 1));
  w *= 1 + 0.13 * R.loose;
  const B = R.bands;
  for (let j = 0; j < 4; j++) {
    const p = B[j].pinch; if (p === 0) continue;
    const d = (s - B[j].s) / 0.032; w *= 1 - 0.36 * p * Math.exp(-d * d);
  }
  if (side) w *= 1 + 0.06 * (R.geom.sideN[side > 0 ? 1 : 0](clamp(s, 0, 1) * 0.7) - 0.5);
  return w * L.Lu;
}

function rodPath() {
  const Lu = L.Lu, y0 = L.pinLen, p = new Path2D(), N = 40;
  p.moveTo(0, y0 - 1);
  for (let i = 1; i <= N; i++) { const s = i / N; p.lineTo(rodHalfW(s, 1), y0 + s * Lu); }
  const hwR = rodHalfW(1, 1), hwL = rodHalfW(1, -1), hw1 = (hwR + hwL) / 2, yb = y0 + Lu;
  const T = R.geom.tails, Nn = R.geom.notches;
  const pts = [
    [T[0].u * hw1, y0 + T[0].len * Lu], [Nn[0].u * hw1, y0 + Nn[0].s * Lu],
    [T[1].u * hw1, y0 + T[1].len * Lu], [Nn[1].u * hw1, y0 + Nn[1].s * Lu],
    [T[2].u * hw1, y0 + T[2].len * Lu], [-hwL, yb]];
  // soft hem: smooth curve through the corner/notch points (rounded corners like real cloth)
  const all = [[hwR, yb]].concat(pts);
  for (let k = 1; k < all.length - 1; k++) {
    const c = all[k], n = all[k + 1];
    const mx = (c[0] + n[0]) / 2, my = (c[1] + n[1]) / 2;
    p.quadraticCurveTo(c[0], c[1], mx, my);
  }
  p.lineTo(-hwL, yb);
  for (let i = N; i >= 1; i--) { const s = i / N; p.lineTo(-rodHalfW(s, -1), y0 + s * Lu); }
  p.closePath();
  return p;
}

function drawClothespin(g, len, wid) {
  // local: top at 0, pointing down (+y)
  const pw = wid * 0.47, gap = wid * 0.06;
  for (const sd of [-1, 1]) {
    const x = sd < 0 ? -gap / 2 - pw : gap / 2;
    const gr = g.createLinearGradient(x, 0, x + pw, 0);
    gr.addColorStop(0, sd < 0 ? '#e4c592' : '#d2ad74'); gr.addColorStop(1, sd < 0 ? '#c49a62' : '#a77d48');
    g.fillStyle = gr; g.beginPath(); rrect(g, x, 0, pw, len, pw * 0.45); g.fill();
    g.strokeStyle = 'rgba(80,50,20,0.35)'; g.lineWidth = 1; g.stroke();
  }
  const sy = len * 0.36, sh = wid * 0.32, sw = wid * 1.28;
  const mg = g.createLinearGradient(0, sy, 0, sy + sh);
  mg.addColorStop(0, '#f2f2f2'); mg.addColorStop(0.5, '#8c8c90'); mg.addColorStop(1, '#505058');
  g.fillStyle = mg; g.beginPath(); rrect(g, -sw / 2, sy, sw, sh, sh / 2); g.fill();
  g.strokeStyle = 'rgba(30,30,40,0.35)'; g.lineWidth = 0.8;
  for (let k = 1; k < 5; k++) { const x = -sw / 2 + sw * k / 5; g.beginPath(); g.moveTo(x, sy + 1); g.lineTo(x, sy + sh - 1); g.stroke(); }
}

function drawRod(g) {
  const Lu = L.Lu, y0 = L.pinLen;
  const path = rodPath();
  // dye gradient along the rod
  const grd = g.createLinearGradient(0, y0, 0, y0 + 1.45 * Lu);
  const NS = 36;
  for (let i = 0; i <= NS; i++) { const s = i / NS * 1.45; const c = rodRGB(s); grd.addColorStop(i / NS, rgbs(c[0], c[1], c[2])); }
  g.fillStyle = grd; g.fill(path);
  g.save(); g.clip(path);
  // pinch (segment) shading
  const pg = g.createLinearGradient(0, y0, 0, y0 + 1.45 * Lu);
  pg.addColorStop(0, 'rgba(0,0,0,0.12)');
  for (const b of R.bands) {
    const p = Math.abs(b.pinch); if (p < 0.04) continue;
    const s = b.s / 1.45;
    pg.addColorStop(clamp(s - 0.045, 0, 1), 'rgba(20,0,30,0)');
    pg.addColorStop(clamp(s, 0, 1), 'rgba(20,0,30,' + (0.3 * p).toFixed(3) + ')');
    pg.addColorStop(clamp(s + 0.045, 0, 1), 'rgba(20,0,30,0)');
  }
  pg.addColorStop(1, 'rgba(20,0,30,0.2)');
  g.fillStyle = pg; g.fillRect(-0.45 * Lu, 0, 0.9 * Lu, y0 + 1.5 * Lu);
  g.fillStyle = L.rodCyl; g.fillRect(-0.45 * Lu, 0, 0.9 * Lu, y0 + 1.5 * Lu);
  // creases
  const dark = new Path2D(), light = new Path2D();
  for (const c of R.geom.creases) {
    for (let k = 0; k <= 18; k++) {
      const s = c.s0 + (c.s1 - c.s0) * k / 18, hw = rodHalfW(s, 0);
      const x = hw * (c.v + c.a * Math.sin(c.f * s + c.p)), y = y0 + s * Lu;
      if (k) { dark.lineTo(x, y); light.lineTo(x + 1.3, y + 0.4); } else { dark.moveTo(x, y); light.moveTo(x + 1.3, y + 0.4); }
    }
  }
  {
    const hw1 = rodHalfW(1, 0);
    for (const tl of R.geom.tails) {
      const tx = tl.u * hw1, ty = y0 + tl.len * Lu - 3;
      for (const off of [-0.32, 0.05, 0.3]) {
        const sx = (tl.u + off) * hw1 * 0.9, sy = y0 + 0.9 * Lu;
        dark.moveTo(sx, sy); dark.quadraticCurveTo(lerp(sx, tx, 0.5) + off * 6, lerp(sy, ty, 0.4), tx, ty);
        light.moveTo(sx + 1.3, sy); light.quadraticCurveTo(lerp(sx, tx, 0.5) + off * 6 + 1.3, lerp(sy, ty, 0.4), tx + 1, ty);
      }
    }
  }
  for (const b of R.bands) {
    if (b.pinch < 0.2) continue;
    const hb = rodHalfW(b.s, 0);
    for (let k = 0; k < 7; k++) {
      const v = -0.84 + k * 0.28;
      for (const dir of [-1, 1]) {
        const s1 = b.s + dir * 0.08, h1 = rodHalfW(s1, 0);
        dark.moveTo(v * h1, y0 + s1 * Lu); dark.quadraticCurveTo(v * h1 * 0.8, y0 + (b.s + dir * 0.03) * Lu, v * hb * 0.55, y0 + b.s * Lu);
        light.moveTo(v * h1 + 1.4, y0 + s1 * Lu); light.quadraticCurveTo(v * h1 * 0.8 + 1.4, y0 + (b.s + dir * 0.03) * Lu, v * hb * 0.55 + 1.2, y0 + b.s * Lu);
      }
    }
  }
  g.lineWidth = 1.3; g.strokeStyle = 'rgba(40,15,35,0.2)'; g.stroke(dark);
  g.lineWidth = 1.1; g.strokeStyle = 'rgba(255,255,255,0.18)'; g.stroke(light);
  // wet gloss
  let sw = 9; for (const d of R.dips) if (d.front < sw) sw = d.front;
  if (sw < 1.2) {
    const gl = new Path2D();
    for (let k = 0; k <= 16; k++) { const s = sw + (1.0 - sw) * k / 16; const x = -0.56 * rodHalfW(s, 0), y = y0 + s * Lu; k ? gl.lineTo(x, y) : gl.moveTo(x, y); }
    g.lineCap = 'round';
    g.lineWidth = Math.max(2, 0.03 * Lu); g.strokeStyle = 'rgba(255,255,255,0.16)'; g.stroke(gl);
    g.lineWidth = 1; g.strokeStyle = 'rgba(255,255,255,0.4)'; g.stroke(gl);
  }
  g.lineWidth = 2.5; g.strokeStyle = 'rgba(30,10,30,0.16)'; g.stroke(path);
  g.restore();
  // rubber bands
  for (const b of R.bands) {
    if (b.popT >= 0) continue;
    const hw = rodHalfW(b.s, 0) * 1.05, yb = y0 + b.s * Lu, cc = 0.022 * Lu;
    const a = rodAbs(b.s);
    const rc = [206 * Math.exp(-a[0] * 0.55), 160 * Math.exp(-a[1] * 0.55), 98 * Math.exp(-a[2] * 0.55)];
    for (const off of [-0.011 * Lu, 0.011 * Lu]) {
      g.beginPath(); g.moveTo(-hw, yb + off - cc); g.quadraticCurveTo(0, yb + off + cc * 1.7, hw, yb + off - cc);
      g.lineCap = 'round'; g.lineWidth = Math.max(3, 0.03 * Lu); g.strokeStyle = rgbs(rc[0] * 0.7, rc[1] * 0.7, rc[2] * 0.7); g.stroke();
      g.lineWidth = Math.max(2, 0.022 * Lu); g.strokeStyle = rgbs(rc[0], rc[1], rc[2]); g.stroke();
      g.beginPath(); g.moveTo(-hw * 0.7, yb + off - cc * 0.9 - 1); g.quadraticCurveTo(0, yb + off + cc * 1.1 - 1, hw * 0.4, yb + off - cc * 0.3 - 1);
      g.lineWidth = 1; g.strokeStyle = 'rgba(255,245,225,0.5)'; g.stroke();
    }
  }
  // clothespin
  drawClothespin(g, y0 + 0.07 * Lu, 0.11 * Lu);
}

function drawRodWorld(clipFn) {
  const rod = R.rod;
  ctx.save();
  if (clipFn) clipFn();
  ctx.translate(rod.hx, rod.hy); ctx.rotate(rod.ang);
  drawRod(ctx);
  ctx.restore();
}
function rodToWorld(lx, ly) {
  const r = R.rod, c = Math.cos(r.ang), s = Math.sin(r.ang);
  return [r.hx + lx * c - ly * s, r.hy + lx * s + ly * c];
}

// ---------------------------------------------------------------- jars
function drawJarBack(j) {
  ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.beginPath(); ctx.ellipse(j.cx, j.top, j.w / 2, j.ry, 0, Math.PI, TAU); ctx.stroke();
  ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(80,70,60,0.18)';
  ctx.beginPath(); ctx.ellipse(j.cx, j.top, j.w / 2 - j.wall, j.ry * 0.9, 0, Math.PI, TAU); ctx.stroke();
}
function drawJarLiquid(j) {
  ctx.save(); ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = j.mulGrad; ctx.fill(j.liq); ctx.restore();
  ctx.fillStyle = j.scatGrad; ctx.fill(j.liq);
  // surface
  ctx.fillStyle = j.surfGrad; ctx.fill(j.surf);
  const t = R.T;
  ctx.save(); ctx.clip(j.surf);
  ctx.fillStyle = 'rgba(255,250,240,0.2)';
  ctx.beginPath(); ctx.ellipse(j.cx - j.w * 0.12 + Math.sin(t * 0.7 + j.i) * j.w * 0.03, j.ly - j.lry * 0.42, j.w * 0.24, j.lry * 0.26, 0, 0, TAU); ctx.fill();
  for (const rp of R.ripples) {
    if (rp.j !== j) continue;
    const a = (1 - rp.t / rp.life);
    ctx.strokeStyle = 'rgba(255,255,255,' + (0.55 * a).toFixed(3) + ')'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.ellipse(rp.x, j.ly, rp.r, rp.r * j.lry / j.lrx, 0, 0, TAU); ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,' + (0.18 * a).toFixed(3) + ')'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.ellipse(rp.x, j.ly + 1.5, rp.r * 0.92, rp.r * 0.92 * j.lry / j.lrx, 0, 0, TAU); ctx.stroke();
  }
  ctx.restore();
  ctx.lineWidth = 1.2; ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath(); ctx.ellipse(j.cx, j.ly, j.lrx, j.lry, 0, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
  // bubbles
  for (const b of R.bubbles) {
    if (b.j !== j) continue;
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.beginPath(); ctx.arc(b.x - b.r * 0.35, b.y - b.r * 0.35, b.r * 0.3, 0, TAU); ctx.fill();
  }
}
function drawJarFront(j) {
  const t = j.top, bb = j.bottom - j.ryb;
  ctx.fillStyle = j.hiGrad; ctx.fillRect(j.cx - j.w * 0.4, t + j.ry, j.w * 0.13, bb - t - j.ry * 0.6);
  ctx.fillStyle = j.hiGrad2; ctx.fillRect(j.cx + j.w * 0.28, t + j.ry * 1.5, j.w * 0.08, bb - t - j.ry * 1.6);
  ctx.lineWidth = 1.6; ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.beginPath(); ctx.moveTo(j.x0 + 0.8, t); ctx.lineTo(j.x0 + 0.8, bb); ctx.moveTo(j.x1 - 0.8, t); ctx.lineTo(j.x1 - 0.8, bb); ctx.stroke();
  ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(40,30,30,0.18)';
  ctx.beginPath(); ctx.moveTo(j.x0 + j.wall, t + j.ry); ctx.lineTo(j.x0 + j.wall, bb - j.gb); ctx.moveTo(j.x1 - j.wall, t + j.ry); ctx.lineTo(j.x1 - j.wall, bb - j.gb); ctx.stroke();
  // bottom glass
  ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath(); ctx.ellipse(j.cx, bb - j.gb * 0.6, j.w / 2 - 2, j.ryb * 0.95, 0, 0.1, Math.PI - 0.1); ctx.stroke();
  ctx.lineWidth = 1.4; ctx.strokeStyle = 'rgba(30,20,10,0.3)';
  ctx.beginPath(); ctx.ellipse(j.cx, bb, j.w / 2, j.ryb, 0, 0, Math.PI); ctx.stroke();
  // front rim
  ctx.lineWidth = 2.6; ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath(); ctx.ellipse(j.cx, t, j.w / 2, j.ry, 0, 0, Math.PI); ctx.stroke();
  ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(40,30,20,0.25)';
  ctx.beginPath(); ctx.ellipse(j.cx, t + 2.2, j.w / 2 - 1, j.ry, 0, 0.15, Math.PI - 0.15); ctx.stroke();
}
function rodJar() {
  const rod = R.rod;
  const bottom = rod.hy + L.pinLen + 1.42 * L.Lu;
  for (const j of L.jars) if (Math.abs(rod.hx - j.cx) < j.w * 0.5 && bottom > j.top - 2) return j;
  return null;
}

// ---------------------------------------------------------------- pattern / cloth texture
function makePattern(rng, bands) {
  const NA = 4096;
  const baseN = [6, 7, 8, 8, 10][(rng() * 5) | 0];
  const rings = [];
  const wob = pnoise(4, rng), wob2 = pnoise(9, rng);
  for (let j = 0; j < 4; j++) {
    const N = j < 2 ? baseN : baseN * 2;
    const amp = [0.08, 0.095, 0.075, 0.09][j] * (0.9 + rng() * 0.25);
    const ph = (j % 2) * 0.5 + (rng() - 0.5) * 0.06;
    const warp = pnoise(N * 2, rng), pa = pnoise(N, rng), n1 = pnoise(36, rng), n2 = pnoise(170, rng);
    const nf = pnoise(1100, rng), n3 = pnoise(140, rng), n4 = pnoise(700, rng), n6 = pnoise(90, rng), n5 = pnoise(1600, rng);
    const rho = new Float32Array(NA), bw = new Float32Array(NA), sp = new Float32Array(NA), gq = new Float32Array(NA);
    const roundness = j < 2 ? 0.5 : 0.8;
    for (let a = 0; a < NA; a++) {
      const th = a / NA;
      let f = th * N + ph + (warp(th) - 0.5) * 0.34; f -= Math.floor(f);
      const gg = Math.abs(2 * f - 1);
      const e = Math.pow(Math.max(0, 1 - gg * gg), roundness);
      rho[a] = bands[j] + amp * e * (0.66 + 0.68 * pa(th)) + (wob(th) - 0.5) * 0.028 + (wob2(th) - 0.5) * 0.012
        + (n1(th) - 0.5) * 0.014 + (n2(th) - 0.5) * 0.01 + (nf(th) - 0.5) * 0.012;
      bw[a] = 0.004 + 0.016 * Math.pow(n3(th), 1.6);
      const v = n4(th), v2 = n5(th);
      let spk = v > 0.52 ? Math.pow((v - 0.52) / 0.48, 1.3) * (0.035 + 0.09 * n6(th)) : 0;
      if (v2 > 0.7) spk = Math.max(spk, (v2 - 0.7) / 0.3 * 0.05);
      sp[a] = spk;
      gq[a] = gg;
    }
    rings.push({ rho, bw, sp, gq, b: bands[j] });
  }
  const streak = new Float32Array(NA), crease = new Float32Array(NA), ray = new Float32Array(NA), ray0 = new Float32Array(NA), ray1 = new Float32Array(NA);
  const s1 = pnoise(48, rng), s2 = pnoise(280, rng), s3 = pnoise(900, rng), s4 = pnoise(1300, rng), s5 = pnoise(400, rng), s6 = pnoise(350, rng);
  for (let a = 0; a < NA; a++) {
    const th = a / NA;
    streak[a] = 0.74 + 0.16 * s1(th) + 0.1 * s2(th) + 0.06 * s3(th);
    const v = s4(th); ray[a] = v > 0.8 ? (v - 0.8) / 0.2 * 0.32 : 0;
    ray0[a] = 0.1 + s5(th) * 0.9; ray1[a] = ray0[a] + 0.12 + s6(th) * 0.5;
  }
  for (let l = 0; l < 110; l++) {
    const c = rng() * NA, st = (rng() < 0.5 ? -1 : 1) * (0.015 + rng() * 0.04), w = 0.8 + rng() * 2.2;
    for (let d = -8; d <= 8; d++) { const a = ((Math.round(c) + d) % NA + NA) % NA; crease[a] += st * Math.exp(-(d * d) / (w * w)); }
  }
  const G1 = 13, G2 = 41, G3 = 131;
  const g1 = new Float32Array(G1 * G1), g2 = new Float32Array(G2 * G2), g3 = new Float32Array(G3 * G3);
  for (let i = 0; i < g1.length; i++) g1[i] = rng();
  for (let i = 0; i < g2.length; i++) g2[i] = rng();
  for (let i = 0; i < g3.length; i++) g3[i] = rng();
  return { NA, rings, streak, crease, ray, ray0, ray1, G1, G2, G3, g1, g2, g3, bands: bands.slice() };
}

function noise2(grid, G, x, y) { // x,y in [-1,1]
  const fx = (x + 1) * 0.5 * (G - 1), fy = (y + 1) * 0.5 * (G - 1);
  let ix = fx | 0, iy = fy | 0; if (ix > G - 2) ix = G - 2; if (iy > G - 2) iy = G - 2; if (ix < 0) ix = 0; if (iy < 0) iy = 0;
  let tx = fx - ix, ty = fy - iy; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
  const i = iy * G + ix;
  const a = grid[i] + (grid[i + 1] - grid[i]) * tx, b = grid[i + G] + (grid[i + G + 1] - grid[i + G]) * tx;
  return a + (b - a) * ty;
}

function TexGen(size, pat, dips) {
  this.size = size; this.pat = pat;
  this.dips = dips.map(d => ({ A: d.A.slice(), k: d.k }));
  this.canvas = mkCanvas(size, size); this.g = this.canvas.getContext('2d');
  this.img = this.g.createImageData(size, size);
  this.row = 0; this.done = false; this.flushed = 0;
  this.weave = size >= 1000;
}
TexGen.prototype.rows = function (y0, y1) {
  const S = this.size, P = this.pat, d = this.img.data, NA = P.NA, inv = 1 / S;
  const rings = P.rings, streak = P.streak, crease = P.crease, ray = P.ray, ray0 = P.ray0, ray1 = P.ray1, dips = this.dips, nd = dips.length;
  const INV_TAU = 1 / TAU, wv = this.weave;
  for (let py = y0; py < y1; py++) {
    const y = (py + 0.5) * inv * 2 - 1;
    let o = py * S * 4;
    for (let px = 0; px < S; px++, o += 4) {
      const x = (px + 0.5) * inv * 2 - 1;
      const r = Math.sqrt(x * x + y * y);
      let th = Math.atan2(y, x) * INV_TAU; if (th < 0) th += 1;
      const ai = ((th * NA) | 0) & (NA - 1);
      const mo = (0.82 + 0.3 * noise2(P.g2, P.G2, x, y)) * (0.92 + 0.16 * noise2(P.g3, P.G3, x, y));
      let rv = ray[ai];
      if (rv > 0) { const r0 = ray0[ai], r1 = ray1[ai]; rv *= r < r0 || r > r1 ? 0 : Math.min(1, (r - r0) * 12, (r1 - r) * 6); }
      const st = streak[ai] * mo * (1 + 0.22 * Math.max(0, r - 0.9)) * (1 - rv);
      let A0 = 0, A1 = 0, A2 = 0;
      for (let k = 0; k < nd; k++) {
        const dp = dips[k], rg = rings[dp.k];
        const dd = r - rg.rho[ai];
        if (dd < -0.25) continue;
        let cov, conc;
        if (dd >= 0) {
          cov = dd > 0.004 ? 1 : 0.5 + dd / 0.008;
          conc = cov * (1 + 0.85 * Math.exp(-dd * 70));
        } else {
          cov = dd > -0.004 ? 0.5 + dd / 0.008 : 0;
          conc = cov + 0.1 * Math.exp(dd * 30) + 0.045 * Math.exp(dd * 8);
        }
        conc *= st;
        const keep = 1 - 0.7 * cov;
        A0 = A0 * keep + dp.A[0] * conc; A1 = A1 * keep + dp.A[1] * conc; A2 = A2 * keep + dp.A[2] * conc;
      }
      let q = 0;
      for (let j = 0; j < 4; j++) {
        const rg = rings[j], rj = rg.rho[ai];
        if (r > rj) q = j + 1;
        const dd = r - (rj - 0.01);
        if (dd > -0.06 && dd < 0.15) {
          const w = rg.bw[ai];
          let res = Math.exp(-(dd * dd) / (w * w));
          const spk = rg.sp[ai];
          if (dd > 0 && dd < spk) { const v = 0.92 * (1 - dd / spk); if (v > res) res = v; }
          const kk = 1 - 0.94 * res; A0 *= kk; A1 *= kk; A2 *= kk;
        }
      }
      if (q < 4) { // petal separation lines (lighter notches)
        const rg = rings[q], dn = rg.rho[ai] - r, gq = rg.gq[ai];
        if (dn < 0.11 && gq > 0.86) { const k = 1 - 0.4 * ((gq - 0.86) / 0.14) * (1 - dn / 0.11); A0 *= k; A1 *= k; A2 *= k; }
      }
      // shading: creases, relief, grain, weave
      const lo1 = noise2(P.g1, P.G1, x + 0.02, y + 0.02), lo2 = noise2(P.g1, P.G1, x - 0.02, y - 0.02);
      let sh = 1 + crease[ai] * (r < 0.12 ? r / 0.12 : 1) * (1 + 1.5 * Math.max(0, 0.35 - r)) + (lo1 - lo2) * 0.18 + (lo1 - 0.5) * 0.02;
      const hsh = ((px * 73856093) ^ (py * 19349663)) & 1023;
      sh += (hsh / 1023 - 0.5) * 0.04;
      if (wv) sh -= ((px % 3) === 0 ? 0.018 : 0) + ((py % 3) === 0 ? 0.018 : 0);
      const ex = 1 - Math.abs(x), ey = 1 - Math.abs(y), em = ex < ey ? ex : ey;
      if (em < 0.012) sh *= 0.9;
      let al = em * S * 0.5 + 0.5; al = al > 1 ? 1 : al < 0 ? 0 : al;
      d[o] = CLOTH[0] * Math.exp(-A0) * sh;
      d[o + 1] = CLOTH[1] * Math.exp(-A1) * sh;
      d[o + 2] = CLOTH[2] * Math.exp(-A2) * sh;
      d[o + 3] = al * 255;
    }
  }
};
TexGen.prototype.step = function (budgetMs) {
  if (this.done) return true;
  const t0 = performance.now(), S = this.size;
  const start = this.row;
  const chunk = Math.max(1, Math.round(16384 / S));
  while (this.row < S) {
    const y1 = Math.min(S, this.row + chunk);
    this.rows(this.row, y1); this.row = y1;
    if (performance.now() - t0 > budgetMs) break;
  }
  if (this.row > start) this.g.putImageData(this.img, 0, 0, 0, start, S, this.row - start);
  if (this.row >= S) { this.done = true; this.img = null; }
  return this.done;
};
function genSync(size, pat, dips) { const tg = new TexGen(size, pat, dips); tg.step(1e9); return tg.canvas; }
function mipChain(c) {
  const out = [c]; let cur = c;
  while (cur.width > 300) {
    const n = mkCanvas(cur.width / 2, cur.height / 2), g = n.getContext('2d');
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(cur, 0, 0, n.width, n.height); out.push(n); cur = n;
  }
  return out;
}
function pickTex(devPx) {
  const lv = R.texLevels || [R.texLow];
  let best = lv[0];
  for (const c of lv) if (c.width >= devPx * 0.85) best = c;
  return best;
}
function texSizeFor() {
  const want = 2 * L.Sf * DPR;
  return clamp(Math.ceil(want / 64) * 64, 640, 2048);
}

// ---------------------------------------------------------------- particles
function splash(j, x) {
  const col = j.d.mid;
  for (let i = 0; i < 16; i++) {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2, sp = 120 + Math.random() * 260;
    R.parts.push({ x: x + (Math.random() - 0.5) * j.w * 0.3, y: j.ly, vx: Math.cos(a) * sp * 0.8, vy: Math.sin(a) * sp, r: 1.5 + Math.random() * 3, col, j, life: 2 });
  }
  for (let i = 0; i < 3; i++) R.ripples.push({ j, x, r: 4, v: 40 + i * 28, t: -i * 0.12, life: 1.3 });
  SFX.plop();
}
function updParticles(dt) {
  const gy = 1500;
  for (let i = R.parts.length - 1; i >= 0; i--) {
    const p = R.parts[i]; p.vy += gy * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
    const j = p.j;
    if (p.vy > 0 && j && p.y > j.ly && Math.abs(p.x - j.cx) < j.lrx * 0.95) {
      R.ripples.push({ j, x: p.x, r: 2, v: 30, t: 0, life: 0.6 }); R.parts.splice(i, 1); continue;
    }
    if (p.y > L.jarBottom - 4 || p.life < 0) { if (p.y > L.horizon) stain(p.x, Math.min(p.y, L.jarBottom - 2), p.r * 1.6, p.col); R.parts.splice(i, 1); }
  }
  for (let i = R.drops.length - 1; i >= 0; i--) {
    const p = R.drops[i]; p.vy += gy * dt; p.y += p.vy * dt;
    let hit = null;
    for (const j of L.jars) if (Math.abs(p.x - j.cx) < j.lrx * 0.9 && p.py <= j.ly && p.y > j.ly) hit = j;
    p.py = p.y;
    if (hit) {
      R.ripples.push({ j: hit, x: p.x, r: 2, v: 34, t: 0, life: 0.8 });
      if (Math.random() < 0.5) SFX.drip();
      R.drops.splice(i, 1); continue;
    }
    if (p.y > p.floor) { stain(p.x, p.floor, p.r * 2.2, p.col); R.drops.splice(i, 1); }
  }
  for (let i = R.ripples.length - 1; i >= 0; i--) {
    const r = R.ripples[i]; r.t += dt; if (r.t > 0) r.r += r.v * dt * (1 - r.t / r.life * 0.6);
    if (r.t > r.life || r.r > r.j.lrx * 1.2) R.ripples.splice(i, 1);
  }
  for (let i = R.bubbles.length - 1; i >= 0; i--) {
    const b = R.bubbles[i]; b.y -= b.v * dt; b.x += Math.sin(R.T * 9 + b.ph) * 12 * dt;
    if (b.y < b.j.ly + 2) { R.ripples.push({ j: b.j, x: b.x, r: 1, v: 22, t: 0, life: 0.5 }); if (Math.random() < 0.3) SFX.bubble(); R.bubbles.splice(i, 1); }
  }
  for (let i = R.fly.length - 1; i >= 0; i--) {
    const f = R.fly[i]; f.vy += gy * 0.8 * dt; f.x += f.vx * dt; f.y += f.vy * dt; f.rot += f.vr * dt; f.t += dt;
    if (f.y > H + 60) R.fly.splice(i, 1);
  }
  for (let i = R.sparks.length - 1; i >= 0; i--) { const s = R.sparks[i]; s.t += dt; if (s.t > s.life) R.sparks.splice(i, 1); }
}
function stain(x, y, r, col) {
  const g = BG.front.getContext('2d');
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  g.fillStyle = rgbs(col[0], col[1], col[2], 0.45);
  g.beginPath(); g.ellipse(x, y, r, r * 0.42, 0, 0, TAU); g.fill();
  g.strokeStyle = rgbs(col[0] * 0.6, col[1] * 0.6, col[2] * 0.6, 0.35); g.lineWidth = 0.8; g.stroke();
}

// ---------------------------------------------------------------- phases: dip
function startDip(ji) {
  if (R.dips.length >= 4) return;
  const j = L.jars[ji], k = R.dips.length;
  const dip = { j: ji, A: DYES[ji].A, k, front: 9, level: R.bands[k].s + 0.07, wicking: false };
  R.dips.push(dip); R.usedJars[ji] = true;
  const dx = Math.abs(R.rod.hx - j.cx);
  R.busy = { dip, j, t: 0, stage: 'move', x0: R.rod.hx, dmove: 0.3 + dx / W * 0.9, splashed: false };
  R.idle = 0;
}
function nearestJar(x) {
  let best = 0, bd = 1e9;
  for (const j of L.jars) { const d = Math.abs(j.cx - x); if (d < bd) { bd = d; best = j.i; } }
  return best;
}
function suggestJar() {
  for (let i = 0; i < 4; i++) if (!R.usedJars[i]) return i;
  return nearestJar(R.rod.hx);
}
function stepDip(dt) {
  const b = R.busy, rod = R.rod, j = b.j;
  b.t += dt;
  const dipY = j.ly - L.pinLen - b.dip.level * L.Lu;
  if (b.stage === 'move') {
    const u = Math.min(1, b.t / b.dmove); rod.hx = lerp(b.x0, j.cx, easeIO(u)); rod.hy = L.restY;
    if (u >= 1) { b.stage = 'down'; b.t = 0; }
  } else if (b.stage === 'down') {
    const u = Math.min(1, b.t / 0.7); rod.hx = j.cx; rod.hy = lerp(L.restY, dipY, easeIO(u));
    if (u >= 1) { b.stage = 'soak'; b.t = 0; }
  } else if (b.stage === 'soak') {
    const u = b.t / 1.0;
    rod.hy = dipY - Math.abs(Math.sin(u * Math.PI * 2)) * 0.06 * L.Lu * (1 - u);
    if (Math.random() < dt * 14) {
      const s = b.dip.level + Math.random() * (1.3 - b.dip.level);
      const [wx, wy] = rodToWorld((Math.random() - 0.5) * rodHalfW(s, 0) * 1.6, L.pinLen + s * L.Lu);
      R.bubbles.push({ j, x: wx, y: wy, r: 1.5 + Math.random() * 3, v: 50 + Math.random() * 70, ph: Math.random() * TAU });
    }
    if (u >= 1) { b.stage = 'up'; b.t = 0; }
  } else if (b.stage === 'up') {
    const u = Math.min(1, b.t / 0.75); rod.hy = lerp(dipY, L.restY, easeIO(u));
    if (u >= 1) {
      R.busy = null; b.dip.wicking = true; R.idle = 0; R.dripT = 3.4; R.dripCol = j.d.mid;
    }
  }
  const bottom = rod.hy + L.pinLen + 1.42 * L.Lu;
  if (bottom > j.ly && Math.abs(rod.hx - j.cx) < j.w * 0.45) {
    if (!b.splashed) { b.splashed = true; splash(j, rod.hx); }
    const sSub = (j.ly - rod.hy - L.pinLen) / L.Lu;
    b.dip.front = Math.min(b.dip.front, Math.max(sSub, R.bands[b.dip.k].s + 0.004));
  }
}
function updDip(dt) {
  if (R.busy) stepDip(dt);
  else {
    if (R.queue >= 0 && R.dips.length < 4) { const q = R.queue; R.queue = -1; startDip(q); }
    else if (R.dips.length < 2 && R.idle > (R.dips.length ? 4.5 : 7)) startDip(suggestJar());
    else if (R.dips.length >= 4 && R.idle > 1.0) toUntie();
    else if (R.dips.length >= 2 && R.idle > 5) toUntie();
    else if (R.T > 42 && R.dips.length >= 1) toUntie();
  }
}
function updRod(dt) {
  const rod = R.rod;
  for (const d of R.dips) if (d.wicking) { const tgt = R.bands[d.k].s + 0.004; d.front += (tgt - d.front) * Math.min(1, dt * 1.5); }
  // pendulum
  const vx = (rod.hx - rod.phx) / Math.max(dt, 1e-3); const ax = (vx - rod.pvx) / Math.max(dt, 1e-3);
  rod.phx = rod.hx; rod.pvx = vx;
  const Lp = L.rodLen * 0.6;
  const inJ = rodJar() && rod.hy > L.restY + 4;
  const damp = inJ ? 14 : 1.1;
  rod.av += (-22 * Math.sin(rod.ang) - damp * rod.av - clamp(ax, -6000, 6000) / Lp * Math.cos(rod.ang) * 0.6) * dt;
  rod.ang += rod.av * dt; rod.ang = clamp(rod.ang, -0.5, 0.5);
  // dripping
  if (R.dripT > 0) {
    R.dripT -= dt;
    R.dripAcc += dt * (1.5 + 9 * clamp(R.dripT / 3.4, 0, 1));
    while (R.dripAcc > 1) {
      R.dripAcc -= 1;
      const t = R.geom.tails[(Math.random() * 3) | 0];
      const hw1 = rodHalfW(1, 0);
      const [x, y] = rodToWorld(t.u * hw1 + (Math.random() - 0.5) * 2, L.pinLen + t.len * L.Lu - 1);
      let floor = L.jarBottom - 2 - Math.random() * L.jh * 0.25;
      R.drops.push({ x, y, py: y, vy: 0, r: 1.6 + Math.random() * 1.4, col: R.dripCol, floor });
    }
  }
}

// ---------------------------------------------------------------- phases: untie
function toUntie() {
  R.phase = 'untie'; R.pt = 0; R.idle = 0;
  R.un = { stage: 'center', t: 0, x0: R.rod.hx, next: 3, lastPop: -9 };
  // prepare textures now (low res sync, high res chunked)
  R.genLow = new TexGen(256, R.pat, R.dips);
  R.texLow = R.genLow.canvas;
  R.gen = null; R.genWant = true;
  R.texLevels = null;
}
function popBand() {
  const u = R.un; if (u.stage !== 'pop' || u.next < 0) return;
  const b = R.bands[u.next]; b.popT = R.T; u.lastPop = u.t; u.next--;
  const [x, y] = rodToWorld(0, L.pinLen + b.s * L.Lu);
  const a = rodAbs(b.s);
  const rc = [206 * Math.exp(-a[0] * 0.55), 160 * Math.exp(-a[1] * 0.55), 98 * Math.exp(-a[2] * 0.55)];
  const dir = Math.random() < 0.5 ? -1 : 1;
  R.fly.push({ x, y, vx: dir * (220 + Math.random() * 260), vy: -380 - Math.random() * 200, rot: 0, vr: dir * (6 + Math.random() * 6), rx: rodHalfW(b.s, 0) * 0.9, col: rc, t: 0 });
  R.rod.av += (Math.random() - 0.5) * 1.6;
  SFX.pop(); R.idle = 0;
}
function updUntie(dt) {
  const u = R.un, rod = R.rod; u.t += dt;
  if (u.stage === 'center') {
    const k = Math.min(1, u.t / 0.85); rod.hx = lerp(u.x0, W / 2, easeIO(k)); rod.hy = L.restY;
    if (k >= 1) { u.stage = 'pop'; u.t = 0; u.lastPop = -9; R.idle = 0; }
  } else if (u.stage === 'pop') {
    if (u.next < 0) { if (u.t - u.lastPop > 1.0) toLay(); }
    else if (R.idle > 1.4 && u.t - u.lastPop > 0.3) popBand();
  }
  let popped = 0;
  for (const b of R.bands) if (b.popT >= 0) { const tt = R.T - b.popT; b.pinch = tt > 2 ? 0 : Math.exp(-5 * tt) * Math.cos(13 * tt); popped++; }
  R.loose += (popped / 4 - R.loose) * Math.min(1, dt * 4);
}

// ---------------------------------------------------------------- phases: lay / bloom
function toLay() { R.phase = 'lay'; R.pt = 0; SFX.soft(); initBloom(); }
function initBloom() {
  const rng = mkRng(R.seed ^ 0x1234567), M = 32;
  const jit = new Float32Array(M * 4), shd = new Float32Array(M);
  for (let i = 0; i < jit.length; i++) jit[i] = rng() * 2 - 1;
  for (let i = 0; i < M; i++) shd[i] = rng() * 2 - 1;
  const bandsOnTable = [];
  for (let i = 0; i < 4; i++) {
    const a = rng() * TAU, d = 0.55 + rng() * 0.35;
    bandsOnTable.push({ x: W / 2 + Math.cos(a) * Math.min(W, H) * 0.5 * d * 1.2, y: H / 2 + Math.sin(a) * Math.min(W, H) * 0.5 * d, r: Math.min(W, H) * 0.035, rot: rng() * TAU, col: R.fly[i] ? R.fly[i].col : [200, 160, 100] });
  }
  R.bl = { p: 0, o: 0, boost: 0, flutter: 0, M, jit, shd, onTable: bandsOnTable, swished: false };
}
function toBloom() { R.phase = 'bloom'; R.pt = 0; R.idle = 0; SFX.swish(); }
function updBloom(dt) {
  const bl = R.bl;
  if (!bl.freeze) bl.p += dt / 9 + bl.boost * dt;
  bl.boost *= Math.exp(-dt * 2.5); bl.flutter *= Math.exp(-dt * 2.5);
  if (bl.p >= 1) { bl.p = 1; toReveal(); }
  bl.o = lerp(easeSine(bl.p), 1 - Math.pow(1 - bl.p, 2.2), 0.55);
}

function texTri(img, s0x, s0y, s1x, s1y, s2x, s2y, d0x, d0y, d1x, d1y, d2x, d2y, clipPts, shade, s3x, s3y) {
  if (s3x === undefined) { s3x = s0x; s3y = s0y; }
  const det = (s1x - s0x) * (s2y - s0y) - (s2x - s0x) * (s1y - s0y);
  if (Math.abs(det) < 1e-6) return;
  const a = ((d1x - d0x) * (s2y - s0y) - (d2x - d0x) * (s1y - s0y)) / det;
  const c = ((d2x - d0x) * (s1x - s0x) - (d1x - d0x) * (s2x - s0x)) / det;
  const b = ((d1y - d0y) * (s2y - s0y) - (d2y - d0y) * (s1y - s0y)) / det;
  const d = ((d2y - d0y) * (s1x - s0x) - (d1y - d0y) * (s2x - s0x)) / det;
  const e = d0x - a * s0x - c * s0y, f = d0y - b * s0x - d * s0y;
  ctx.save();
  ctx.beginPath();
  let cx = 0, cy = 0; const n = clipPts.length / 2;
  for (let i = 0; i < n; i++) { cx += clipPts[i * 2]; cy += clipPts[i * 2 + 1]; }
  cx /= n; cy /= n;
  for (let i = 0; i < n; i++) {
    let x = clipPts[i * 2], y = clipPts[i * 2 + 1];
    const dx = x - cx, dy = y - cy, l = Math.hypot(dx, dy) || 1;
    x += dx / l * 0.9; y += dy / l * 0.9;
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.closePath(); ctx.clip();
  // source bbox
  const T = img.width;
  const mnx = Math.min(s0x, s1x, s2x, s3x), mxx = Math.max(s0x, s1x, s2x, s3x), mny = Math.min(s0y, s1y, s2y, s3y), mxy = Math.max(s0y, s1y, s2y, s3y);
  const pad = 3 + 0.35 * Math.max(mxx - mnx, mxy - mny);
  const bx0 = Math.max(0, Math.floor(mnx - pad)), by0 = Math.max(0, Math.floor(mny - pad));
  const bx1 = Math.min(T, Math.ceil(mxx + pad)), by1 = Math.min(T, Math.ceil(mxy + pad));
  if (bx1 > bx0 && by1 > by0) {
    ctx.transform(a, b, c, d, e, f);
    ctx.drawImage(img, bx0, by0, bx1 - bx0, by1 - by0, bx0, by0, bx1 - bx0, by1 - by0);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
  if (shade > 0.005) { ctx.fillStyle = 'rgba(255,250,240,' + shade.toFixed(3) + ')'; ctx.fill(); }
  else if (shade < -0.005) { ctx.fillStyle = 'rgba(30,15,40,' + (-shade).toFixed(3) + ')'; ctx.fill(); }
  ctx.restore();
}

const BL_RS = [0, 0.36, 0.8];
function edgeR(th) { return 1 / Math.max(Math.abs(Math.cos(th)), Math.abs(Math.sin(th))); }
function bloomRadii(o) {
  const a1 = lerp(0.17, 1, easeSine((o - 0.22) / 0.78));
  const a2 = lerp(0.17, 1, easeSine((o - 0.06) / 0.8));
  const a3 = lerp(0.17, 1, easeSine(o / 0.74));
  const P1 = BL_RS[1] * a1, P2 = P1 + (BL_RS[2] - BL_RS[1]) * a2;
  return { P: [0, P1, P2, P2 + (1.414 - BL_RS[2]) * a3], op: [1, a1, a2, a3], a3 };
}
function drawBloom(o, cx, cy, Sf, t) {
  const bl = R.bl, M = bl.M;
  const { P, op, a3 } = bloomRadii(o);
  const tex = pickTex(2 * P[3] / 1.414 * Sf * DPR);
  const T = tex.width, tc = T / 2, tpu = T / 2;
  const vs = bl.vs || (bl.vs = new Float32Array(M * 4 * 2)), ts = bl.ts || (bl.ts = new Float32Array(M * 4 * 2));
  const fl = bl.flutter;
  for (let i = 0; i < M; i++) {
    const th = i / M * TAU;
    const ct = Math.cos(th), sn = Math.sin(th), re = edgeR(th);
    for (let j = 1; j <= 3; j++) {
      const k = (i * 4 + j) * 2;
      const rs = j < 3 ? BL_RS[j] : re;
      const pj = j < 3 ? P[j] : P[2] + (re - BL_RS[2]) * a3;
      const jt = bl.jit[i * 4 + j] * (1 - op[j]) * 0.24 + fl * 0.035 * Math.sin(t * 11 + i * 1.7 + j);
      const rr = pj * (1 + jt) * Sf;
      const an = th + (1 - o) * (0.9 - 0.55 * rs / 1.414);
      vs[k] = cx + rr * Math.cos(an); vs[k + 1] = cy + rr * Math.sin(an);
      ts[k] = tc + rs * tpu * ct; ts[k + 1] = tc + rs * tpu * sn;
    }
  }
  const pl = 0.22;
  const clip = bl.clip || (bl.clip = []);
  const stp = STATS.low ? 2 : 1;
  for (let i = 0; i < M; i += stp) {
    const i2 = (i + stp) % M;
    const alt = ((i / stp) & 1 ? -1 : 1);
    {
      const a = (i * 4 + 1) * 2, b = (i2 * 4 + 1) * 2;
      const sh = alt * pl * (1 - op[1]) * 1.2 + bl.shd[i] * 0.05 * (1 - o) - 0.1 * (1 - op[1]);
      clip.length = 6; clip[0] = cx; clip[1] = cy; clip[2] = vs[a]; clip[3] = vs[a + 1]; clip[4] = vs[b]; clip[5] = vs[b + 1];
      texTri(tex, tc, tc, ts[a], ts[a + 1], ts[b], ts[b + 1], cx, cy, vs[a], vs[a + 1], vs[b], vs[b + 1], clip, sh);
    }
    for (let j = 1; j <= 2; j++) {
      const a = (i * 4 + j) * 2, b = (i * 4 + j + 1) * 2, c = (i2 * 4 + j + 1) * 2, d = (i2 * 4 + j) * 2;
      const sh = alt * pl * (1 - op[j + 1]) + bl.shd[i] * 0.06 * (1 - o) - 0.06 * (1 - op[j + 1]);
      clip.length = 8;
      clip[0] = vs[a]; clip[1] = vs[a + 1]; clip[2] = vs[b]; clip[3] = vs[b + 1]; clip[4] = vs[c]; clip[5] = vs[c + 1]; clip[6] = vs[d]; clip[7] = vs[d + 1];
      texTri(tex, ts[a], ts[a + 1], ts[b], ts[b + 1], ts[c], ts[c + 1], vs[a], vs[a + 1], vs[b], vs[b + 1], vs[c], vs[c + 1], clip, sh, ts[d], ts[d + 1]);
    }
  }
  // centre mound
  if (o < 0.98) {
    const rm = Math.max(10, P[1] * Sf * 1.4), k = 1 - op[1];
    const g1 = ctx.createRadialGradient(cx - rm * 0.25, cy - rm * 0.3, 0, cx, cy, rm);
    g1.addColorStop(0, 'rgba(255,255,250,' + (0.3 * k).toFixed(3) + ')'); g1.addColorStop(0.5, 'rgba(255,255,250,' + (0.08 * k).toFixed(3) + ')');
    g1.addColorStop(0.8, 'rgba(20,10,30,' + (0.12 * k).toFixed(3) + ')'); g1.addColorStop(1, 'rgba(20,10,30,0)');
    ctx.fillStyle = g1; ctx.beginPath(); ctx.arc(cx, cy, rm, 0, TAU); ctx.fill();
  }
}

function drawTopTable(alpha) {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.drawImage(BG.top, 0, 0, W, H);
  if (R.bl) for (const b of R.bl.onTable) {
    ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.rot);
    ctx.strokeStyle = 'rgba(30,15,0,0.25)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.ellipse(3, 4, b.r, b.r * 0.7, 0, 0, TAU); ctx.stroke();
    ctx.strokeStyle = rgbs(b.col[0], b.col[1], b.col[2]); ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.ellipse(0, 0, b.r, b.r * 0.7, 0, 0, TAU); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,240,220,0.4)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(0, -1, b.r, b.r * 0.7, 0, Math.PI * 1.1, Math.PI * 1.7); ctx.stroke();
    ctx.restore();
  }
}
function drawBloomScene() {
  const bl = R.bl, o = bl.o, cx = L.cx, cy = L.cy, Sf = L.Sf;
  drawTopTable();
  const { P } = bloomRadii(o);
  const ext = P[3] / 1.414 * Sf * 1.12;
  ctx.globalAlpha = 0.55 * (1 - o) + 0.25;
  ctx.drawImage(BG.spr.shadow, cx - ext * 1.05 + ext * 0.06, cy - ext * 1.05 + ext * 0.1, ext * 2.1, ext * 2.1);
  ctx.globalAlpha = 1;
  drawBloom(o, cx, cy, Sf, R.T);
}

// ---------------------------------------------------------------- reveal
function toReveal() {
  R.phase = 'reveal'; R.pt = 0; R.idle = 0;
  R.rv = { t: 0 };
  SFX.chime();
  for (let i = 0; i < 18; i++) addSpark(Math.random() * W, Math.random() * H, 0.2 + Math.random() * 1.2);
}
function addSpark(x, y, delay) { R.sparks.push({ x, y, t: -(delay || 0), life: 0.9 + Math.random() * 0.7, s: 6 + Math.random() * 12 }); }
function updReveal(dt) {
  R.rv.t += dt;
  if (Math.random() < dt * 4) addSpark(Math.random() * W, Math.random() * H, 0);
  if (R.rv.t > 6.5) toHang();
}
function drawFlatCloth() {
  const Sf = L.Sf, tex = pickTex(2 * Sf * DPR);
  ctx.drawImage(tex, L.cx - Sf, L.cy - Sf, 2 * Sf, 2 * Sf);
}
function drawRevealScene() {
  drawTopTable();
  drawFlatCloth();
  const t = R.rv.t;
  // drying: wet darkness fades
  const wet = 1 - sstep(0, 1.6, t);
  if (wet > 0.01) { ctx.fillStyle = 'rgba(25,10,35,' + (0.1 * wet).toFixed(3) + ')'; ctx.fillRect(0, 0, W, H); }
  // centre glow
  const gl = Math.exp(-t * 1.6) * 0.5;
  if (gl > 0.01) {
    const rg = ctx.createRadialGradient(L.cx, L.cy, 0, L.cx, L.cy, Math.max(W, H) * 0.6);
    rg.addColorStop(0, 'rgba(255,252,240,' + gl.toFixed(3) + ')'); rg.addColorStop(1, 'rgba(255,252,240,0)');
    ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
  }
  // sheen sweep
  const sp = (t - 0.4) / 2.4;
  if (sp > -0.2 && sp < 1.2) {
    const D = W + H, x = -0.3 * D + sp * 1.6 * D;
    const sg = ctx.createLinearGradient(x - D * 0.18, x * 0.3 - D * 0.1, x + D * 0.18, x * 0.3 + D * 0.1);
    sg.addColorStop(0, 'rgba(255,255,255,0)'); sg.addColorStop(0.5, 'rgba(255,255,250,0.12)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.save(); ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = sg; ctx.fillRect(0, 0, W, H); ctx.restore();
  }
  drawSparks();
}
function drawSparks() {
  for (const s of R.sparks) {
    if (s.t < 0) continue;
    const k = Math.sin(Math.PI * s.t / s.life), r = s.s * k;
    if (r < 0.5) continue;
    ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.t * 0.8);
    const rg = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 1.6);
    rg.addColorStop(0, 'rgba(255,255,255,' + (0.55 * k).toFixed(3) + ')'); rg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(0, 0, r * 1.6, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,' + (0.95 * k).toFixed(3) + ')';
    ctx.beginPath();
    for (let i = 0; i < 8; i++) { const a = i / 8 * TAU, rr = i % 2 ? r * 0.16 : r; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}

// ---------------------------------------------------------------- hang
function toHang() {
  R.phase = 'hang'; R.pt = 0; R.idle = 0;
  R.hg = { t: 0, m: 0, wind: 0.5, gust: 0, ph: 0, sway: 0, sv: 0, btn: 0 };
  SFX.soft();
}
function updHang(dt) {
  const h = R.hg; h.t += dt;
  h.m = easeIO(clamp(h.t / 3.2, 0, 1));
  h.gust *= Math.exp(-dt * 0.7);
  const target = 0.45 + 0.22 * Math.sin(h.t * 0.37) + 0.14 * Math.sin(h.t * 0.93 + 1.3) + h.gust;
  h.wind += (target - h.wind) * Math.min(1, dt * 1.5);
  h.ph += dt * (1.1 + h.wind * 1.7);
  // sway: damped spring driven by wind
  const f = h.wind * (0.8 + 0.4 * Math.sin(h.t * 1.3));
  h.sv += (f * 0.12 - h.sway * 1.0) * dt * 6 - h.sv * dt * 1.2;
  h.sway += h.sv * dt;
  h.btn = sstep(8, 9.5, h.t);
  for (const c of BG.clouds) { c.x += c.v * dt * (0.6 + h.wind); if (c.x > W + 20) c.x = -c.w - 20; }
  if (h.t > 3) SFX.wind(h.wind);
  if (Math.random() < dt * 0.15 * h.m) addSpark(L.cx + (Math.random() - 0.5) * L.Cw, L.poleY + Math.random() * L.Cw, 0);
}
const HG = { grads: {} };
function hangGrads(T) {
  if (HG.grads[T]) return HG.grads[T];
  const lg = ctx.createLinearGradient(0, 0, 0, T);
  lg.addColorStop(0, 'rgba(255,248,230,0.3)'); lg.addColorStop(1, 'rgba(255,248,230,0.95)');
  const dg = ctx.createLinearGradient(0, 0, 0, T);
  dg.addColorStop(0, 'rgba(25,18,45,0.35)'); dg.addColorStop(1, 'rgba(25,18,45,0.95)');
  return (HG.grads[T] = { lg, dg });
}
function hangGeom() {
  const h = R.hg, m = h.m, e = m;
  const side = lerp(2 * L.Sf, L.Cw, e);
  const x0 = lerp(L.cx - L.Sf, W / 2 - L.Cw / 2, e);
  const y0 = lerp(L.cy - L.Sf, L.poleY + 1, e);
  return { side, x0, y0, fm: sstep(0.25, 1, m) };
}
function hangFold(u, ph, wind) {
  const a = 2 * Math.PI * 1.15 * u - ph + 0.3, b = 2 * Math.PI * 2.4 * u - ph * 1.6 + 1.1, c = 2 * Math.PI * 0.55 * u - ph * 0.5;
  const slope = wind * (Math.cos(a) * 1.15 + Math.cos(b) * 0.55 * 1.1) + 0.25 * Math.cos(c);
  return slope;
}
function drawHangCloth() {
  const h = R.hg, { side, x0, y0, fm } = hangGeom();
  const tex = pickTex(side * DPR), T = tex.width;
  const n = Math.round(clamp(side / (STATS.low ? 15 : 10), 24, 100)), sw = T / n;
  const { lg, dg } = hangGrads(T);
  const ph = h.ph, wind = h.wind;
  const X = new Float32Array(n + 1), Y = new Float32Array(n + 1), SH = new Float32Array(n + 1), HS = new Float32Array(n + 1);
  const pins = [0.04, 0.5, 0.96];
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    X[i] = x0 + side * u - fm * side * 0.035 * wind * Math.sin(2 * (2 * Math.PI * 1.15 * u - ph)) * Math.min(1, u * 8, (1 - u) * 8);
    let sag = 0;
    if (u > pins[0] && u < pins[1]) sag = Math.sin(Math.PI * (u - pins[0]) / (pins[1] - pins[0]));
    else if (u > pins[1] && u < pins[2]) sag = Math.sin(Math.PI * (u - pins[1]) / (pins[2] - pins[1]));
    else sag = 0.15;
    Y[i] = y0 + fm * side * 0.022 * sag * (1 + 0.3 * Math.sin(ph * 0.7 + u * 3));
    SH[i] = fm * side * (h.sway * 0.9 + 0.03 * wind * Math.sin(2 * Math.PI * 0.9 * u - ph * 1.3) + 0.02 * Math.sin(2 * Math.PI * 1.7 * u - ph * 2.1));
    HS[i] = side * (1 - fm * (0.04 + 0.05 * wind * (0.5 + 0.5 * Math.sin(2 * Math.PI * 0.8 * u - ph * 1.1))));
  }
  // ground shadow (soft)
  if (fm > 0.01) {
    const yb = y0 + side + H * 0.05, sx = SH[n >> 1];
    ctx.globalAlpha = 0.5 * fm;
    ctx.drawImage(BG.spr.shadow, x0 + sx * 1.3 + side * 0.08, yb, side * 1.05, H * 0.09);
    ctx.globalAlpha = 1;
  }
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n;
    const a = (X[i + 1] - X[i]) / sw, b = (Y[i + 1] - Y[i]) / sw, c = (SH[i] + SH[i + 1]) * 0.5 / T, d = (HS[i] + HS[i + 1]) * 0.5 / T;
    ctx.setTransform(DPR * a, DPR * b, DPR * c, DPR * d, DPR * X[i], DPR * Y[i]);
    const ov = 1.2 + (Math.abs(SH[i + 1] - SH[i]) + Math.abs(Y[i + 1] - Y[i]) * 0.5) / Math.max(0.05, a);
    const sx = i * sw, ww = Math.min(sw + ov, T - sx);
    ctx.drawImage(tex, sx, 0, ww, T, 0, 0, ww, T);
    if (fm > 0.01) {
      const sl = hangFold(u, ph, wind) * 0.5 * fm;
      const sh = clamp(sl, -0.5, 0.36) - 0.05 * fm;
      if (Math.abs(sh) > 0.03) {
        ctx.globalAlpha = Math.abs(sh); ctx.fillStyle = sh > 0 ? lg : dg;
        ctx.fillRect(0, 0, ww, T); ctx.globalAlpha = 1;
      }
    }
  }
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  // pins
  if (fm > 0.01) {
    ctx.globalAlpha = fm;
    const pl = Math.max(22, side * 0.075), pw = pl * 0.32;
    for (const p of pins) {
      const i = Math.round(p * n);
      ctx.save(); ctx.translate(X[i], Y[i] - pl * 0.42); drawClothespin(ctx, pl, pw); ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
}
function drawGrass() {
  const h = R.hg, w = h ? h.wind : 0.4, t = R.T;
  const cols = ['rgba(60,110,35,0.9)', 'rgba(85,140,50,0.9)', 'rgba(40,85,25,0.9)'];
  for (let c = 0; c < 3; c++) {
    ctx.beginPath();
    for (const b of BG.grass) {
      if (b.c !== c) continue;
      const bend = b.lean + w * 0.55 * (0.6 + 0.4 * Math.sin(t * 2.2 + b.ph + b.x * 0.01));
      ctx.moveTo(b.x, b.y);
      ctx.quadraticCurveTo(b.x + bend * b.h * 0.3, b.y - b.h * 0.6, b.x + bend * b.h * 0.8, b.y - b.h);
    }
    ctx.strokeStyle = cols[c]; ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.stroke();
  }
}
function btnRect() { const r = Math.max(30, Math.min(W, H) * 0.055); return { x: W - r * 1.6, y: H - r * 1.6, r }; }
function drawRestartBtn(a) {
  if (a <= 0.01) return;
  const b = btnRect();
  ctx.save(); ctx.globalAlpha = a;
  ctx.fillStyle = 'rgba(0,0,0,0.15)'; ctx.beginPath(); ctx.arc(b.x + 2, b.y + 3, b.r, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.88)'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill();
  ctx.strokeStyle = '#4a6fa8'; ctx.lineWidth = b.r * 0.16; ctx.lineCap = 'round';
  const rr = b.r * 0.5, a0 = -Math.PI * 0.35, a1 = Math.PI * 1.25;
  ctx.beginPath(); ctx.arc(b.x, b.y, rr, a0, a1); ctx.stroke();
  const ex = b.x + Math.cos(a0) * rr, ey = b.y + Math.sin(a0) * rr;
  ctx.fillStyle = '#4a6fa8'; ctx.beginPath();
  ctx.moveTo(ex + b.r * 0.26, ey - b.r * 0.02); ctx.lineTo(ex - b.r * 0.12, ey - b.r * 0.26); ctx.lineTo(ex - b.r * 0.08, ey + b.r * 0.2); ctx.closePath(); ctx.fill();
  ctx.restore();
}
function drawHangScene() {
  const h = R.hg, m = h.m;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  if (m < 1) drawTopTable();
  if (m > 0 && !DBG.noSky) {
    ctx.globalAlpha = m; ctx.drawImage(BG.sky, 0, 0, W, H);
    for (const c of BG.clouds) ctx.drawImage(c.c, c.x, c.y, c.w, c.h);
    const pb = BG.pole.box; ctx.drawImage(BG.pole, pb[0], pb[1], pb[2], pb[3]);
    ctx.globalAlpha = 1;
  }
  if (!DBG.noCloth) drawHangCloth();
  if (m > 0 && !DBG.noGrass) { ctx.globalAlpha = m; drawGrass(); ctx.globalAlpha = 1; }
  drawSparks();
  drawRestartBtn(h.btn);
}

// ---------------------------------------------------------------- front scene
function drawFrontScene() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.drawImage(BG.front, 0, 0, W, H);
  const rod = R.rod, inJ = rodJar();
  // cord
  ctx.strokeStyle = '#6a5845'; ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.moveTo(rod.hx, -4); ctx.lineTo(rod.hx, rod.hy + 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,240,220,0.35)'; ctx.lineWidth = 0.8;
  ctx.beginPath(); ctx.moveTo(rod.hx - 0.6, -4); ctx.lineTo(rod.hx - 0.6, rod.hy); ctx.stroke();
  for (const j of L.jars) {
    if (j === inJ) continue;
    drawJarBack(j); drawJarLiquid(j); drawJarFront(j);
  }
  if (inJ) {
    const j = inJ;
    drawJarBack(j);
    drawRodWorld(() => {
      ctx.beginPath(); ctx.rect(j.x0 + j.wall, j.ly, j.w - 2 * j.wall, j.bottom - j.ly); ctx.clip();
      ctx.translate(j.cx, 0); ctx.scale(1.08, 1); ctx.translate(-j.cx, 0);
    });
    drawJarLiquid(j);
    drawRodWorld(() => { ctx.beginPath(); ctx.rect(-50, -50, W + 100, j.ly + 50); ctx.clip(); });
    drawJarFront(j);
  } else {
    drawRodWorld(null);
  }
  // particles
  for (const p of R.parts) {
    ctx.fillStyle = rgbs(p.col[0], p.col[1], p.col[2], 0.9); ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.beginPath(); ctx.arc(p.x - p.r * 0.3, p.y - p.r * 0.3, p.r * 0.35, 0, TAU); ctx.fill();
  }
  for (const p of R.drops) {
    const st = clamp(p.vy / 600, 1, 2.2);
    ctx.fillStyle = rgbs(p.col[0], p.col[1], p.col[2], 0.9);
    ctx.beginPath(); ctx.ellipse(p.x, p.y, p.r, p.r * st, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.beginPath(); ctx.arc(p.x - p.r * 0.3, p.y - p.r * 0.4, p.r * 0.35, 0, TAU); ctx.fill();
  }
  for (const f of R.fly) {
    ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(f.rot);
    const s = 1 - 0.35 * Math.min(1, f.t * 5);
    ctx.strokeStyle = rgbs(f.col[0], f.col[1], f.col[2]); ctx.lineWidth = Math.max(2.5, L.Lu * 0.025);
    ctx.beginPath(); ctx.ellipse(0, 0, f.rx * s, f.rx * s * 0.45, 0, 0, TAU); ctx.stroke();
    ctx.restore();
  }
  drawHints();
}

// ---------------------------------------------------------------- hints (no text)
function drawHand(x, y, sc, alpha, t) {
  const cyc = (t % 1.4) / 1.4;
  const press = cyc < 0.22 ? easeOut(cyc / 0.22) : cyc < 0.42 ? 1 - easeOut((cyc - 0.22) / 0.2) : 0;
  if (cyc > 0.18 && cyc < 0.85) {
    const rr = (cyc - 0.18) / 0.67;
    ctx.strokeStyle = 'rgba(255,255,255,' + (alpha * 0.8 * (1 - rr)).toFixed(3) + ')'; ctx.lineWidth = 3 * sc;
    ctx.beginPath(); ctx.arc(x, y, (8 + 42 * rr) * sc, 0, TAU); ctx.stroke();
  }
  ctx.save(); ctx.globalAlpha = alpha;
  ctx.translate(x + (1 - press) * 8 * sc, y + (1 - press) * 12 * sc); ctx.rotate(-0.42); ctx.scale(sc, sc);
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.beginPath(); rrect(ctx, -7, 4, 18, 50, 9); rrect(ctx, -10, 38, 46, 52, 18); ctx.fill();
  ctx.beginPath();
  rrect(ctx, -9, 0, 18, 50, 9);
  rrect(ctx, -12, 34, 46, 52, 18);
  ctx.fillStyle = '#fffaf2'; ctx.fill();
  ctx.beginPath(); ctx.ellipse(-12, 54, 8, 16, -0.5, 0, TAU); ctx.fill();
  ctx.strokeStyle = 'rgba(80,70,90,0.55)'; ctx.lineWidth = 2;
  ctx.beginPath(); rrect(ctx, -9, 0, 18, 50, 9); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(9, 40); ctx.quadraticCurveTo(14, 34, 20, 40); ctx.moveTo(20, 42); ctx.quadraticCurveTo(26, 37, 32, 44); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-12, 62); ctx.quadraticCurveTo(-14, 84, 2, 86); ctx.lineTo(24, 86); ctx.quadraticCurveTo(34, 84, 34, 60); ctx.lineTo(34, 46); ctx.stroke();
  ctx.restore();
}
function drawHints() {
  const sc = clamp(Math.min(W, H) / 560, 0.7, 1.7);
  if (R.phase === 'dip' && !R.busy && R.dips.length < 4) {
    const thr = R.dips.length ? 2.8 : 1.6;
    if (R.idle > thr) {
      const a = sstep(thr, thr + 0.6, R.idle);
      const j = L.jars[suggestJar()];
      const pulse = 0.5 + 0.5 * Math.sin(R.T * 5);
      ctx.strokeStyle = 'rgba(255,255,255,' + (a * (0.35 + 0.4 * pulse)).toFixed(3) + ')'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(j.cx, j.ly, j.lrx * (1.05 + 0.08 * pulse), j.lry * (1.05 + 0.08 * pulse) + 2, 0, 0, TAU); ctx.stroke();
      drawHand(j.cx + j.w * 0.05, j.ly + j.h * 0.12, sc, a, R.idle);
    }
  }
  if (R.phase === 'untie' && R.un.stage === 'pop' && R.un.next >= 0 && R.idle > 0.8) {
    const a = sstep(0.8, 1.3, R.idle);
    const b = R.bands[R.un.next];
    const [x, y] = rodToWorld(rodHalfW(b.s, 0) * 0.6, L.pinLen + b.s * L.Lu);
    drawHand(x, y, sc, a, R.idle);
  }
}
function drawHintBloom() {
  if (R.phase !== 'bloom' || R.idle < 2.2) return;
  const sc = clamp(Math.min(W, H) / 560, 0.7, 1.7);
  drawHand(L.cx + Math.min(W, H) * 0.12, L.cy + Math.min(W, H) * 0.1, sc, sstep(2.2, 2.8, R.idle) * 0.85, R.idle);
}

// ---------------------------------------------------------------- input
const ptr = { down: false, x: 0, y: 0, id: -1 };
function onTap(x, y) {
  R.idle = 0;
  switch (R.phase) {
    case 'dip': {
      const ji = nearestJar(x);
      if (R.dips.length >= 4) break;
      if (R.busy) R.queue = ji; else startDip(ji);
      break;
    }
    case 'untie':
      if (R.un.stage === 'pop' && R.un.t - R.un.lastPop > 0.2) popBand();
      else R.rod.av += (Math.random() - 0.5) * 0.8;
      break;
    case 'bloom':
      R.bl.boost += 0.22; R.bl.flutter = 1; SFX.swish();
      break;
    case 'reveal':
      for (let i = 0; i < 6; i++) addSpark(x + (Math.random() - 0.5) * 120, y + (Math.random() - 0.5) * 120, i * 0.05);
      SFX.sparkle();
      break;
    case 'hang': {
      const b = btnRect();
      if (R.hg.btn > 0.5 && Math.hypot(x - b.x, y - b.y) < b.r * 1.4) { restart(); break; }
      R.hg.gust = Math.min(1.4, R.hg.gust + 0.6); R.hg.sv += 0.25; SFX.swish();
      for (let i = 0; i < 3; i++) addSpark(x + (Math.random() - 0.5) * 80, y + (Math.random() - 0.5) * 80, i * 0.08);
      break;
    }
  }
}
function restart() {
  if (R.restarting) return;
  R.restarting = true; R.fadeOut = 0.0001; SFX.windOff();
}
cv.addEventListener('pointerdown', e => {
  e.preventDefault(); SFX.init();
  ptr.down = true; ptr.x = e.clientX; ptr.y = e.clientY; ptr.id = e.pointerId;
  onTap(e.clientX, e.clientY);
}, { passive: false });
cv.addEventListener('pointermove', e => {
  if (!ptr.down || e.pointerId !== ptr.id) return;
  const dx = e.clientX - ptr.x, dy = e.clientY - ptr.y; ptr.x = e.clientX; ptr.y = e.clientY;
  const d = Math.hypot(dx, dy);
  if (R.phase === 'bloom') { R.bl.p = Math.min(0.999, R.bl.p + d / Math.max(W, H) * 0.06); R.bl.flutter = Math.min(1, R.bl.flutter + d * 0.004); R.idle = 0; }
  if (R.phase === 'hang' && d > 4) R.hg.gust = Math.min(1.4, R.hg.gust + d * 0.0015);
}, { passive: true });
const up = e => { SFX.init(); if (e.pointerId === ptr.id) ptr.down = false; };
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
document.addEventListener('touchend', () => SFX.init(), { passive: true });
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('contextmenu', e => e.preventDefault());

// ---------------------------------------------------------------- loop
const DBG = {};
const STATS = { frames: 0, avgDt: 16.7, avgWork: 0, maxWork: 0, lowered: 0, slowAcc: 0, lowAcc: 0, low: false };
function update(dt) {
  R.T += dt; R.pt += dt; R.idle += dt;
  if (R.fadeIn > 0) R.fadeIn = Math.max(0, R.fadeIn - dt * 1.3);
  switch (R.phase) {
    case 'dip': updDip(dt); break;
    case 'untie': updUntie(dt); break;
    case 'lay': if (R.pt >= 1.5) toBloom(); break;
    case 'bloom': updBloom(dt); break;
    case 'reveal': updReveal(dt); break;
    case 'hang': updHang(dt); break;
  }
  if (R.phase === 'dip' || R.phase === 'untie' || R.phase === 'lay') updRod(dt);
  updParticles(dt);
  if (R.genLow && !R.genLow.done) R.genLow.step(R.phase === 'lay' ? 1e9 : 6);
  else if (R.genWant) { R.genWant = false; R.gen = new TexGen(texSizeFor(), R.pat, R.dips); }
  else if (R.gen && !R.gen.done) {
    const busy = R.phase === 'bloom' ? 5 : 7;
    if (R.gen.step(busy)) R.texLevels = mipChain(R.gen.canvas);
  }
  if (R.restarting) {
    R.fadeOut += dt * 1.6;
    if (R.fadeOut >= 1) { newRun(); R.fadeIn = 1; }
  }
}
function draw() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  switch (R.phase) {
    case 'dip': case 'untie': drawFrontScene(); break;
    case 'lay':
      if (R.pt < 0.7) drawFrontScene(); else { drawTopTable(); R.bl.o = 0; drawBloomScene(); }
      break;
    case 'bloom': drawBloomScene(); drawHintBloom(); break;
    case 'reveal': drawRevealScene(); break;
    case 'hang': drawHangScene(); break;
  }
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  let fade = R.fadeIn;
  if (R.phase === 'lay') fade = Math.max(fade, R.pt < 0.7 ? easeIO(R.pt / 0.7) : 1 - easeIO((R.pt - 0.7) / 0.8));
  if (R.restarting) fade = Math.max(fade, clamp(R.fadeOut, 0, 1));
  if (fade > 0.002) { ctx.fillStyle = 'rgba(255,248,236,' + fade.toFixed(3) + ')'; ctx.fillRect(0, 0, W, H); }
}
let last = performance.now(), paused = false;
function frame(now) {
  requestAnimationFrame(frame);
  if (paused) { last = now; return; }
  let dt = (now - last) / 1000; last = now;
  if (dt <= 0) return; if (dt > 0.05) dt = 0.05;
  const t0 = performance.now();
  update(dt); draw();
  if (DBG.sync) ctx.getImageData(0, 0, 1, 1);
  const work = performance.now() - t0;
  STATS.frames++; STATS.avgDt += (dt * 1000 - STATS.avgDt) * 0.05; STATS.avgWork += (work - STATS.avgWork) * 0.05;
  if (work > STATS.maxWork) STATS.maxWork = work;
  // reduced detail when frames are a bit slow (fewer wedges / strips)
  if (STATS.avgDt > 27 && STATS.frames > 120) STATS.lowAcc += dt; else STATS.lowAcc = Math.max(0, STATS.lowAcc - dt * 0.5);
  if (!STATS.low && STATS.lowAcc > 1.5 && !Q.has('noadapt')) STATS.low = true;
  // adaptive resolution: if consistently slow, lower pixel budget (max twice)
  if (STATS.avgDt > 40 && STATS.frames > 120) STATS.slowAcc += dt; else STATS.slowAcc = Math.max(0, STATS.slowAcc - dt);
  if (STATS.slowAcc > 2.5 && STATS.lowered < 2 && !Q.has('noadapt')) {
    STATS.lowered++; STATS.slowAcc = 0; quality *= 0.62; resize(); HG.grads = {};
  }
}
document.addEventListener('visibilitychange', () => { paused = document.hidden; if (paused) SFX.windOff(); });
let rzT = 0;
window.addEventListener('resize', () => { clearTimeout(rzT); rzT = setTimeout(() => { resize(); HG.grads = {}; }, 120); });

resize();
newRun();
requestAnimationFrame(frame);

// test hooks (no UI)
window.__f76 = {
  get phase() { return R.phase; }, get T() { return R.T; }, get R() { return R; }, stats: STATS,
  DBG, get dpr() { return DPR; }, get size() { return [W, H]; }, get BG() { return BG; },
  texReady() { return !!R.texLevels; },
  // debug: set dyes instantly and jump to a phase ('untie' | 'bloom' | 'reveal' | 'hang')
  jump(dyes, phase, p) {
    R.dips = []; R.busy = null;
    dyes.forEach((ji, k) => R.dips.push({ j: ji, A: DYES[ji].A, k, front: R.bands[k].s + 0.004, level: 0, wicking: false }));
    toUntie();
    R.genLow.step(1e9); R.genWant = false; R.gen = new TexGen(texSizeFor(), R.pat, R.dips); R.gen.step(1e9); R.texLevels = mipChain(R.gen.canvas);
    if (phase === 'untie') return;
    R.bands.forEach(b => { b.popT = -5; b.pinch = 0; });
    toLay(); toBloom();
    if (phase === "bloom") { R.bl.p = p || 0; R.bl.freeze = true; return; }
    toReveal(); if (phase === 'reveal') return;
    toHang();
  },
};
})();
