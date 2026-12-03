/*
 * f86 ハニカムペーパー
 * 素の Canvas 2D のみで描画（外部画像・フォント・ライブラリなし）。
 *
 * 紙のモデル:
 *   半円の薄紙 N 枚を背（直径の辺 = 軸）でまとめ、隣り合う紙どうしを
 *   放射状ののり線で互い違いに貼り合わせたもの（ハニカムボール）。
 *   表紙を持って軸のまわりに 360° 開くと、紙の間が六角形の筒（中心へ向かう錐）になる。
 *   sheet k の方位角 θ_k(λ) = θs + (k + f(k,λ))·Δθ,  f ∈ {0,1} は貼り合わせ相手の切り替え。
 */
(() => {
'use strict';

// ---------------------------------------------------------------- utils
const TAU = Math.PI * 2, HALF_PI = Math.PI / 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const easeInOut = (t) => { t = clamp(t, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
const easeOut = (t) => { t = clamp(t, 0, 1); return 1 - Math.pow(1 - t, 3); };
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- colors
function hexRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
function rgb2hsl(c) {
  const r = c[0], g = c[1], b = c[2];
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  let h = 0, s = 0; const l = (mx + mn) / 2;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  return [h, s, l];
}
function hsl2rgb(h, s, l) {
  if (s === 0) return [l, l, l];
  const hue = (p, q, t) => {
    if (t < 0) t += 1; if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  return [hue(p, q, h + 1 / 3), hue(p, q, h), hue(p, q, h - 1 / 3)];
}
const NL = 18;          // 明るさの段階数
const LUM_MAX = 1.6;
const lumLevel = (m) => { const i = Math.round((m / LUM_MAX) * (NL - 1)); return i < 0 ? 0 : i >= NL ? NL - 1 : i; };
function css(c) { return 'rgb(' + Math.round(c[0] * 255) + ',' + Math.round(c[1] * 255) + ',' + Math.round(c[2] * 255) + ')'; }
// 薄紙の色: 暗い側は「重なった薄紙越しの濃い色」（黒にしない）、明るい側は光を透かした淡い色
function makeShades(rgb) {
  const hsl = rgb2hsl(rgb);
  const deep = hsl2rgb(hsl[0], Math.min(1, hsl[1] * 1.1 + 0.08), hsl[2] * 0.34);
  const light = hsl2rgb(hsl[0], hsl[1] * 0.6, Math.min(0.97, hsl[2] + (1 - hsl[2]) * 0.8));
  const out = [];
  for (let i = 0; i < NL; i++) {
    const m = (i / (NL - 1)) * LUM_MAX;
    let c;
    if (m <= 1) { const t = Math.pow(m, 0.8); c = [0, 1, 2].map((x) => deep[x] + (rgb[x] - deep[x]) * t); }
    else { const t = (m - 1) / (LUM_MAX - 1); c = [0, 1, 2].map((x) => rgb[x] + (light[x] - rgb[x]) * t); }
    out.push(css(c));
  }
  return out;
}

const PALETTES = [
  // 虹色（メイン）
  ['#e8414f', '#f7843a', '#f9cd3a', '#72c15a', '#27b4a6', '#3a8fe0', '#8761cf', '#ee66a6'],
  // パステル
  ['#f59ab0', '#ffbf86', '#ffe48a', '#a6dc94', '#8fd8d0', '#93c2f2', '#b9a3e6', '#f5a6d6'],
  // あたたかい色
  ['#e33b4c', '#f26b3a', '#f99b2b', '#fbcb3c', '#f47aa6', '#e8505c'],
  // すずしい色
  ['#2f9fe4', '#29b9b0', '#62c46c', '#8a6fd6', '#5ac8f0', '#3b7bd8'],
];
const SOLIDS = ['#f48fb1', '#ffd447', '#7fd6ad', '#64bdf2', '#b59be0', '#ff9a57', '#ef5b64', '#4fc7c0', '#f7b2d0', '#a8d86e'];

// ---------------------------------------------------------------- canvas
const bgCv = document.getElementById('bg');
const shCv = document.getElementById('sh');   // 影だけの低解像度レイヤー（ぼけた影なので粗くてよい）
const cv = document.getElementById('cv');
const bctx = bgCv.getContext('2d');
const sctx = shCv.getContext('2d');
const SH_DPR = 0.5;
const ctx = cv.getContext('2d');
let W = 0, H = 0, MIN = 0, DPR = 1;
// 大きな画面では描画ピクセル数に上限を設ける（iPad Pro 12.9" で DPR≈1.73、11" は 2 のまま）
const PIXEL_BUDGET = 4.2e6;
let qualityDpr = Math.min(window.devicePixelRatio || 1, 2,
  Math.max(1, Math.sqrt(PIXEL_BUDGET / Math.max(1, window.innerWidth * window.innerHeight))));
let BANDS_K = 3;

function resize() {
  W = Math.max(1, window.innerWidth); H = Math.max(1, window.innerHeight); MIN = Math.min(W, H);
  DPR = Math.min(window.devicePixelRatio || 1, qualityDpr);
  for (const c of [bgCv, cv]) {
    c.width = Math.round(W * DPR); c.height = Math.round(H * DPR);
    c.style.width = W + 'px'; c.style.height = H + 'px';
  }
  shCv.width = Math.round(W * SH_DPR); shCv.height = Math.round(H * SH_DPR);
  shCv.style.width = W + 'px'; shCv.style.height = H + 'px';
  drawBackground();
  layoutAfter();
  for (const h of hangers) h.rYaw = 1e9;   // 古いスプライトは描き直すまで使い続ける（消えないように）
  replayIcon = null;
}

let noisePattern = null;
function drawBackground() {
  const c = bctx;
  c.setTransform(DPR, 0, 0, DPR, 0, 0);
  // 漆喰の壁: 左上から柔らかい光
  const g = c.createLinearGradient(0, 0, W * 0.3, H);
  g.addColorStop(0, '#f6efe5');
  g.addColorStop(1, '#e3d5c3');
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  const pool = c.createRadialGradient(W * 0.3, H * 0.15, 0, W * 0.3, H * 0.15, Math.max(W, H) * 0.85);
  pool.addColorStop(0, 'rgba(255,252,244,0.75)');
  pool.addColorStop(0.45, 'rgba(255,248,236,0.25)');
  pool.addColorStop(1, 'rgba(255,248,236,0)');
  c.fillStyle = pool; c.fillRect(0, 0, W, H);
  const vg = c.createRadialGradient(W * 0.5, H * 0.45, MIN * 0.35, W * 0.5, H * 0.5, Math.max(W, H) * 0.78);
  vg.addColorStop(0, 'rgba(90,66,44,0)');
  vg.addColorStop(1, 'rgba(90,66,44,0.2)');
  c.fillStyle = vg; c.fillRect(0, 0, W, H);
  // 細かいざらつき
  if (!noisePattern) {
    const n = document.createElement('canvas'); n.width = n.height = 160;
    const nc = n.getContext('2d'); const img = nc.createImageData(160, 160); const r = rng(7);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = r();
      const s = v > 0.5 ? 255 : 60;
      img.data[i] = s; img.data[i + 1] = s - 8; img.data[i + 2] = s - 20; img.data[i + 3] = Math.floor(Math.abs(v - 0.5) * 22);
    }
    nc.putImageData(img, 0, 0);
    noisePattern = c.createPattern(n, 'repeat');
  }
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = noisePattern; c.fillRect(0, 0, bgCv.width, bgCv.height);
  c.setTransform(DPR, 0, 0, DPR, 0, 0);
}

// ---------------------------------------------------------------- 3x3 行列・クォータニオン
// 行優先 [m00 m01 m02 m10 m11 m12 m20 m21 m22]
function mMul(A, B) {
  const o = new Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c];
  return o;
}
function mRx(a) { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; }
function mRy(a) { const c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c]; }
function mRz(a) { const c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, s, c, 0, 0, 0, 1]; }
function m2q(m) {
  const tr = m[0] + m[4] + m[8]; let w, x, y, z, s;
  if (tr > 0) { s = Math.sqrt(tr + 1) * 2; w = 0.25 * s; x = (m[7] - m[5]) / s; y = (m[2] - m[6]) / s; z = (m[3] - m[1]) / s; }
  else if (m[0] > m[4] && m[0] > m[8]) { s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2; w = (m[7] - m[5]) / s; x = 0.25 * s; y = (m[1] + m[3]) / s; z = (m[2] + m[6]) / s; }
  else if (m[4] > m[8]) { s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2; w = (m[2] - m[6]) / s; x = (m[1] + m[3]) / s; y = 0.25 * s; z = (m[5] + m[7]) / s; }
  else { s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2; w = (m[3] - m[1]) / s; x = (m[2] + m[6]) / s; y = (m[5] + m[7]) / s; z = 0.25 * s; }
  return [w, x, y, z];
}
function q2m(q) {
  const w = q[0], x = q[1], y = q[2], z = q[3];
  return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
}
function mSlerp(A, B, t) {
  if (t <= 0) return A; if (t >= 1) return B;
  const a = m2q(A); let b = m2q(B);
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (d < 0) { b = b.map((x) => -x); d = -d; }
  let q;
  if (d > 0.9995) q = a.map((x, i) => x + (b[i] - x) * t);
  else {
    const th = Math.acos(d), s = Math.sin(th);
    const wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
    q = a.map((x, i) => x * wa + b[i] * wb);
  }
  const n = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return q2m(q.map((x) => x / n));
}
function rotMat(yaw, pitch, roll) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  // Rz(roll) * Rx(pitch) * Ry(yaw)
  const a = [cy, 0, sy, sp * sy, cp, -sp * cy, -cp * sy, sp, cp * cy];
  return [
    cr * a[0] - sr * a[3], cr * a[1] - sr * a[4], cr * a[2] - sr * a[5],
    sr * a[0] + cr * a[3], sr * a[1] + cr * a[4], sr * a[2] + cr * a[5],
    a[6], a[7], a[8],
  ];
}
// よく使う向き
const FACE = mRx(-HALF_PI);                 // 軸を奥へ倒す: 紙が画面の面で扇のように開く（わっか・にじ）
const TURTLE_MAP = [0, 1, 0, 0, 0, 1, 1, 0, 0]; // 半球のドームを上に、極を左右に（かめ）
const FISH_MAP = [0, 1, 0, -1, 0, 0, 0, 0, 1];  // くさびを横長に（さかな）

// ---------------------------------------------------------------- honeycomb ball geometry
const T_REL = 0.1;        // 閉じた束の厚み（半径比）
const COVER_R = 0.985;    // 表紙の半径（薄紙より少し小さい）
const SCALES = [1, 0.95, 0.87, 0.74];   // 奥行きの層（面の内側へ向かう錐）
const DEPTHF = [1.0, 0.78, 0.58];
const LIGHT = (() => { const v = [-0.42, 0.6, 0.68]; const n = Math.hypot(v[0], v[1], v[2]); return v.map((x) => x / n); })();
const LX = LIGHT[0], LY = LIGHT[1], LZ = LIGHT[2];
const F_EVEN = [1, 1, 0, 0];   // 偶数番目の紙: 頂点タイプごとの貼り合わせ側
const RING_C = 0.6, RING_A = 0.4;   // ドーナツ形の断面（中心までの距離・太さ）
const NO_SHAPE = { ring: 0, sy: 1, sag: 0, dent: 0, jit: 1, tears: null };

class Ball {
  constructor(opt) {
    const N = opt.N; this.N = N;
    const r = rng(opt.seed || 1);
    this.colors = opt.colors.map(hexRgb);
    this.shades = this.colors.map(makeShades);
    this.nC = this.colors.length;
    this.sc = new Uint8Array(N + 2);
    this.lc = null;   // 緯度で色分けするとき（にじ）の色番号
    for (let k = -1; k <= N; k++) {
      const kk = clamp(k, 0, N - 1);
      this.sc[k + 1] = opt.sheetColor ? opt.sheetColor(kk, r) : Math.floor((kk * this.nC) / N);
    }
    // 緯度方向ののり線の周期（全開時に赤道で正六角形）
    const P = 2 * Math.sqrt(3) * (TAU / N);
    this.P = P;
    const FR = [0, 1 / 3, 1 / 2, 5 / 6];
    const lats = [], types = [];
    const m0 = Math.floor(-HALF_PI / P + 2 / 3) - 3, m1 = Math.ceil(HALF_PI / P + 2 / 3) + 3;
    for (let m = m0; m <= m1; m++) for (let t = 0; t < 4; t++) { lats.push(P * (m + FR[t] - 2 / 3)); types.push(t); }
    // 極を越えて一周期ぶんだけ残す
    let s = 0; while (s + 1 < lats.length && lats[s + 1] <= -HALF_PI - P) s++;
    let e = lats.length - 1; while (e - 1 > 0 && lats[e - 1] >= HALF_PI + P) e--;
    const L2 = lats.slice(s, e + 1), T2 = types.slice(s, e + 1);
    const V = L2.length; this.V = V;
    this.lat = new Float32Array(V); this.cl = new Float32Array(V); this.sl = new Float32Array(V); this.type = new Uint8Array(V);
    for (let j = 0; j < V; j++) {
      let la = L2[j];
      if (Math.abs(la) < HALF_PI - P * 0.2) la += (r() - 0.5) * P * 0.05;   // 手仕事のわずかな揺らぎ
      la = clamp(la, -HALF_PI, HALF_PI);
      this.lat[j] = la; this.cl[j] = Math.max(0, Math.cos(la)); this.sl[j] = Math.sin(la); this.type[j] = T2[j];
    }
    this.j1 = this.type.indexOf(1); this.j3 = this.type.indexOf(3);
    const NV = (N + 2) * V; this.NV = NV;
    this.f = new Uint8Array(NV);
    for (let k = -1; k <= N; k++) {
      const odd = k & 1;
      for (let j = 0; j < V; j++) { const fe = F_EVEN[this.type[j]]; this.f[(k + 1) * V + j] = odd ? 1 - fe : fe; }
    }
    this.jit = new Float32Array(N);
    const ph = r() * 10;
    for (let k = 0; k < N; k++) this.jit[k] = 0.06 * Math.sin(k * 0.9 + ph) + (r() - 0.5) * 0.08;
    this.qx = new Float32Array(NV); this.qy = new Float32Array(NV); this.qz = new Float32Array(NV); this.vis = new Float32Array(NV);
    this.nqx = new Float32Array(NV); this.nqy = new Float32Array(NV); this.nqz = new Float32Array(NV);
    this.sx = []; this.sy = [];
    for (let b = 0; b < SCALES.length; b++) { this.sx.push(new Float32Array(NV)); this.sy.push(new Float32Array(NV)); }
    // 断面（毎フレーム形に合わせて作る）
    this.pr = new Float32Array(V); this.py = new Float32Array(V); this.pdr = new Float32Array(V); this.pdy = new Float32Array(V); this.pin = new Float32Array(V);
    this.tlw = [new Float32Array(V), new Float32Array(V), new Float32Array(V), new Float32Array(V)];
  }
  // にじ: 断面の内側→外側で色を変える（外が赤）
  latColors(on) {
    if (!on) { this.lc = null; return; }
    if (this.lc) return;
    this.lc = new Uint8Array(this.V);
    for (let j = 0; j < this.V; j++) {
      const la = this.lat[j];
      const u = la <= 0 ? (la + HALF_PI) / HALF_PI : (HALF_PI - la) / HALF_PI;   // 0: 内側, 1: 外側
      this.lc[j] = clamp(Math.floor((1 - u) * this.nC * 0.999), 0, this.nC - 1);
    }
  }
}

// 断面の 1 点（半径 r・高さ y・接線 dr,dy）。球 → ドーナツ、縦横比、しずく形のたれ
const PP = new Float64Array(4);
function profilePoint(la, sh) {
  const cs = Math.cos(la), sn = Math.sin(la);
  let r = cs < 0 ? 0 : cs, y = sn, dr = -sn, dy = cs;
  const ring = sh.ring || 0;
  if (ring > 0) {
    const c2 = Math.cos(2 * la), s2 = Math.sin(2 * la);
    r += (RING_C + RING_A * c2 - r) * ring; y += (RING_A * s2 - y) * ring;
    dr += (-2 * RING_A * s2 - dr) * ring; dy += (2 * RING_A * c2 - dy) * ring;
  }
  const sy = sh.sy || 1;
  if (sy !== 1) { const rs = Math.pow(sy, -0.35); r *= rs; dr *= rs; y *= sy; dy *= sy; }
  if (sh.sag) {
    const kk = 0.16 * sh.sag, f1 = 1 - kk * y;
    dr = dr * f1 - kk * r * dy; r *= f1; y -= 0.05 * sh.sag;
  }
  PP[0] = r; PP[1] = y; PP[2] = dr; PP[3] = dy;
  return PP;
}
function buildProfile(b, sh) {
  const V = b.V;
  for (let j = 0; j < V; j++) {
    const p = profilePoint(b.lat[j], sh);
    b.pr[j] = p[0]; b.py[j] = p[1]; b.pdr[j] = p[2]; b.pdy[j] = p[3];
    b.pin[j] = 1 / (Math.sqrt(p[2] * p[2] + p[3] * p[3]) + 1e-9);
  }
}
// 破れ: 継ぎ目 ks の両側の紙が角度方向に開く（近くの紙ほど大きく）
const TEAR_M = 5;
function tearSheetW(k, ks) {
  if (k <= ks) { const d = ks - k; return d < TEAR_M ? -0.5 * (1 - d / TEAR_M) : 0; }
  const d = k - ks - 1; return d < TEAR_M ? 0.5 * (1 - d / TEAR_M) : 0;
}
function tearLatW(la, l0, l1) {
  const u = (la - l0) / (l1 - l0);
  return u <= 0 || u >= 1 ? 0 : Math.pow(Math.sin(Math.PI * u), 0.8);
}

// --- 描画バケット（色×明るさごとにまとめて1回で塗る）
class Bucket { constructor() { this.buf = new Float32Array(512); this.n = 0; }
  ensure(k) { if (this.n + k > this.buf.length) { const nb = new Float32Array(Math.max(this.buf.length * 2, this.n + k)); nb.set(this.buf.subarray(0, this.n)); this.buf = nb; } } }
class BucketSet {
  constructor() { this.b = []; this.used = []; }
  get(key) { let b = this.b[key]; if (!b) b = this.b[key] = new Bucket(); if (b.n === 0) this.used.push(key); return b; }
  reset() { for (let i = 0; i < this.used.length; i++) this.b[this.used[i]].n = 0; this.used.length = 0; }
}
// [奥, 手前] の 2 組（ドーナツのように凸でない形は奥→手前の順に塗る）
const BK_IN = [new BucketSet(), new BucketSet()], BK_EDGE = [new BucketSet(), new BucketSet()];
const BK_BAND = [SCALES.slice(0, -1).map(() => new BucketSet()), SCALES.slice(0, -1).map(() => new BucketSet())];

const stats = { verts: 0, quads: 0, hexes: 0, calls: 0 };
const DBG = { noShadow: false, noOverlay: false, noBody: false, noEdges: false, noBands: false, noHex: false };

function fillBucketSet(c, set, stride, shades) {
  const used = set.used;
  for (let u = 0; u < used.length; u++) {
    const key = used[u];
    const bk = set.b[key];
    const buf = bk.buf, n = bk.n;
    if (!n) continue;
    c.fillStyle = shades[(key / NL) | 0][key % NL];
    c.beginPath();
    for (let i = 0; i < n; i += stride) {
      c.moveTo(buf[i], buf[i + 1]);
      for (let q = 2; q < stride; q += 2) c.lineTo(buf[i + q], buf[i + q + 1]);
      c.closePath();
    }
    c.fill();
    stats.calls++;
  }
}
function strokeEdgeSet(c, set, shades) {
  const used = set.used;
  for (let u = 0; u < used.length; u++) {
    const key = used[u]; const bk = set.b[key]; const buf = bk.buf, n = bk.n;
    if (!n) continue;
    c.strokeStyle = shades[(key / NL) | 0][key % NL];
    c.beginPath();
    let lx = NaN, ly = NaN;
    for (let i = 0; i < n; i += 4) {
      if (buf[i] !== lx || buf[i + 1] !== ly) c.moveTo(buf[i], buf[i + 1]);
      lx = buf[i + 2]; ly = buf[i + 3];
      c.lineTo(lx, ly);
    }
    c.stroke();
    stats.calls++;
  }
}

function drawSoftShadow(c, minX, maxX, minY, maxY, R, alpha) {
  const sw = (maxX - minX) * 0.55 + R * 0.04, sh = (maxY - minY) * 0.52;
  if (sh <= 0) return;
  const scx = (minX + maxX) / 2 + R * 0.1, scy = (minY + maxY) / 2 + R * 0.13;
  c.save();
  c.translate(scx, scy); c.scale(sw / sh, 1);
  const g = c.createRadialGradient(0, 0, sh * 0.2, 0, 0, sh * 1.12);
  g.addColorStop(0, 'rgba(84,58,36,' + (0.26 * alpha).toFixed(3) + ')');
  g.addColorStop(0.6, 'rgba(84,58,36,' + (0.12 * alpha).toFixed(3) + ')');
  g.addColorStop(1, 'rgba(84,58,36,0)');
  c.fillStyle = g; c.beginPath(); c.arc(0, 0, sh * 1.12, 0, TAU); c.fill();
  c.restore();
}

// ローカル座標（R 倍済み）の点を画面へ
function projLocal(v, m, px, py, pz) {
  const F = v.F || v.R * 5;
  const X = m[0] * px + m[1] * py + m[2] * pz, Y = m[3] * px + m[4] * py + m[5] * pz, Z = m[6] * px + m[7] * py + m[8] * pz;
  const w = F / (F - Z);
  return { x: v.cx + X * w, y: v.cy - Y * w, z: Z, w };
}

const tearKw = new Float32Array(4);
/**
 * v: { cx, cy, R, m | (yaw, pitch, roll), F, open(0..1), closed(0..1), bands, lw, shadow, overlay, rim, shape }
 * shape: { ring(0..1), sy, sag, dent, jit, tears:[{k,l0,l1,g}] }
 */
function renderBall(c, b, v) {
  const N = b.N, V = b.V, R = v.R, F = v.F || R * 5;
  const K = DBG.K != null ? DBG.K : v.bands;
  const Theta = Math.max(1e-5, v.open * TAU);
  const dth = Theta / N, th0 = -Theta / 2;
  const m = v.m || rotMat(v.yaw, v.pitch, v.roll);
  v.m = m;
  const sh = v.shape || NO_SHAPE;
  buildProfile(b, sh);
  const m0 = m[0], m1 = m[1], m2 = m[2], m3 = m[3], m4 = m[4], m5 = m[5], m6 = m[6], m7 = m[7], m8 = m[8];
  const closed = v.closed, T = T_REL * R;
  const qx = b.qx, qy = b.qy, qz = b.qz, vis = b.vis, sl = b.sl, f = b.f, lat = b.lat;
  const nqx = b.nqx, nqy = b.nqy, nqz = b.nqz;
  const pr = b.pr, pyA = b.py, pdr = b.pdr, pdy = b.pdy, pin = b.pin;
  const cx = v.cx, cy = v.cy;
  const sx0 = b.sx[0], sy0 = b.sy[0];
  const jitK = sh.jit == null ? 1 : sh.jit;
  const dent = sh.dent || 0;
  const tears = sh.tears && sh.tears.length ? sh.tears : null;
  const nT = tears ? Math.min(4, tears.length) : 0;
  for (let ti = 0; ti < nT; ti++) {
    const t = tears[ti], lw = b.tlw[ti];
    for (let j = 0; j < V; j++) lw[j] = tearLatW(lat[j], t.l0, t.l1);
  }
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;

  // ---- 頂点（外側の表面）と面の向き
  for (let k = -1; k <= N; k++) {
    const row = (k + 1) * V;
    const jt = k >= 0 && k < N ? b.jit[k] * (1 - closed) * jitK : 0;
    let a0 = (k + jt) * dth, a1 = (k + 1 + jt) * dth;
    a0 = a0 < 0 ? 0 : a0 > Theta ? Theta : a0;
    a1 = a1 < 0 ? 0 : a1 > Theta ? Theta : a1;
    const t0 = th0 + a0, t1 = th0 + a1;
    const s0 = Math.sin(t0), c0 = Math.cos(t0), s1 = Math.sin(t1), c1 = Math.cos(t1);
    let ox = ((k - (N - 1) / 2) / N) * T * closed;
    if (k < 0) ox -= 0.01 * R * closed; else if (k >= N) ox += 0.01 * R * closed;
    let anyT = false;
    for (let ti = 0; ti < nT; ti++) { tearKw[ti] = tearSheetW(k, tears[ti].k) * tears[ti].g; if (tearKw[ti]) anyT = true; }
    const slow = anyT || dent > 0;
    for (let j = 0; j < V; j++) {
      const i = row + j;
      const on = f[i];
      let st, ct, rr = R * pr[j];
      if (slow) {
        let t = on ? t1 : t0;
        if (anyT) for (let ti = 0; ti < nT; ti++) t += tearKw[ti] * b.tlw[ti][j];
        st = Math.sin(t); ct = Math.cos(t);
        if (dent > 0) {
          const la = lat[j];
          rr *= 1 + dent * (0.05 * Math.sin(3 * t + 1.3) * b.cl[j] + 0.035 * Math.sin(5 * t + 3 * la + 0.7) + 0.025 * Math.sin(7 * la - 2 * t));
        }
      } else { st = on ? s1 : s0; ct = on ? c1 : c0; }
      const px = rr * st + ox, py = R * pyA[j], pz = rr * ct;
      const X = m0 * px + m1 * py + m2 * pz, Y = m3 * px + m4 * py + m5 * pz, Z = m6 * px + m7 * py + m8 * pz;
      qx[i] = X; qy[i] = Y; qz[i] = Z;
      const nl = pin[j], nxl = pdy[j] * st * nl, nyl = -pdr[j] * nl, nzl = pdy[j] * ct * nl;
      const NX = m0 * nxl + m1 * nyl + m2 * nzl, NY = m3 * nxl + m4 * nyl + m5 * nzl, NZ = m6 * nxl + m7 * nyl + m8 * nzl;
      nqx[i] = NX; nqy[i] = NY; nqz[i] = NZ;
      const tz = F - Z;
      const vv = (-NX * X - NY * Y + NZ * tz) / Math.sqrt(X * X + Y * Y + tz * tz);
      vis[i] = vv;
      const w = F / tz;
      const X2 = cx + X * w, Y2 = cy - Y * w;
      sx0[i] = X2; sy0[i] = Y2;
      if (vv > -0.05) { if (X2 < minX) minX = X2; if (X2 > maxX) maxX = X2; if (Y2 < minY) minY = Y2; if (Y2 > maxY) maxY = Y2; }
    }
  }
  // ---- 奥の層（面の内側へ。表から見える頂点だけ）
  for (let bd = 1; bd <= K; bd++) {
    const d = R * (1 - SCALES[bd]), sxb = b.sx[bd], syb = b.sy[bd];
    for (let i = 0, NV = b.NV; i < NV; i++) {
      if (vis[i] <= 0) continue;
      const X = qx[i] - nqx[i] * d, Y = qy[i] - nqy[i] * d, Z = qz[i] - nqz[i] * d;
      const w = F / (F - Z);
      sxb[i] = cx + X * w; syb[i] = cy - Y * w;
    }
  }
  stats.verts += b.NV;

  // ---- 壁の影（スプライト内に焼き込むときだけここで描く）
  if (v.shadow && maxX > minX && !DBG.noShadow) drawSoftShadow(c, minX, maxX, minY, maxY, R, v.shadow);

  const coversBehind = Theta > Math.PI;
  const dpr = v.dpr || DPR;
  const minArea = 1.4 / (dpr * dpr);     // これより小さい細片は描かない（画面上でほぼ見えない）
  const minLen2 = 0.5 / (dpr * dpr);
  const edgeVis = DBG.edgeVis != null ? DBG.edgeVis : Theta > 4 ? 0.06 : -0.05;   // 全開に近いときは真横向きの密集した縁を省く
  const rimK = v.rim == null ? 1 : v.rim;   // ふちの暗さ（球のへり）
  const twoPass = (sh.ring || 0) > 0.02;
  if (coversBehind) drawCovers(c, b, v, m, Theta, th0, T, F, sh);

  // ---- 1) 筒の奥（六角形の口）
  BK_IN[0].reset(); BK_IN[1].reset();
  const hexStride = Math.max(1, Math.floor(Math.max(dth * R, (T * closed) / N) * dpr >= 0.35 ? 1 : 2));
  for (let k = -1; k < N; k += (k < 0 || k + hexStride >= N) ? 1 : hexStride) {
    const ci0 = b.sc[k + 1] * NL, lc = b.lc;
    const rA = (k + 1) * V, rB = rA + V;
    let tk = null;
    for (let ti = 0; ti < nT; ti++) if (tears[ti].k === k && tears[ti].g > 0.012) tk = tears[ti];
    for (let j = k & 1 ? b.j3 : b.j1; j + 3 < V; j += 4) {
      const i0 = rA + j, i1 = i0 + 1, i2 = i0 + 2, i3 = i0 + 3, i4 = rB + j + 2, i5 = rB + j + 1;
      const vv = vis[i1] + vis[i2] + vis[i4] + vis[i5];
      if (vv < -0.2) continue;
      if (sl[j] === sl[j + 3]) continue;
      if (tk && lat[j + 1] < tk.l1 && lat[j + 2] > tk.l0) continue;   // 破れたところは穴
      const nx = nqx[i1] + nqx[i2] + nqx[i4] + nqx[i5], ny = nqy[i1] + nqy[i2] + nqy[i4] + nqy[i5], nz = nqz[i1] + nqz[i2] + nqz[i4] + nqz[i5];
      const d = (nx * LX + ny * LY + nz * LZ) / (Math.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6);
      const vq = vv * 0.25;
      const lum = (0.25 + 0.26 * (d > 0 ? d : d * 0.3)) * (1 - rimK * 0.3 * (1 - (vq > 0 ? Math.sqrt(vq) : 0)));
      const pass = twoPass && qz[i1] + qz[i4] < 0 ? 0 : 1;
      const ci = lc ? lc[j + 1] * NL : ci0;
      const bk = BK_IN[pass].get(ci + lumLevel(lum));
      bk.ensure(12);
      const buf = bk.buf; let n = bk.n;
      // 向きをそろえる（nonzero で穴が開かないように）
      const ax = sx0[i0], ay = sy0[i0];
      const area = (sx0[i2] - ax) * (sy0[i4] - ay) - (sx0[i4] - ax) * (sy0[i2] - ay);
      if (area < minArea * 0.5 && area > -minArea * 0.5) { stats.culled = (stats.culled || 0) + 1; continue; }
      if (area >= 0) {
        buf[n++] = ax; buf[n++] = ay; buf[n++] = sx0[i1]; buf[n++] = sy0[i1]; buf[n++] = sx0[i2]; buf[n++] = sy0[i2];
        buf[n++] = sx0[i3]; buf[n++] = sy0[i3]; buf[n++] = sx0[i4]; buf[n++] = sy0[i4]; buf[n++] = sx0[i5]; buf[n++] = sy0[i5];
      } else {
        buf[n++] = sx0[i5]; buf[n++] = sy0[i5]; buf[n++] = sx0[i4]; buf[n++] = sy0[i4]; buf[n++] = sx0[i3]; buf[n++] = sy0[i3];
        buf[n++] = sx0[i2]; buf[n++] = sy0[i2]; buf[n++] = sx0[i1]; buf[n++] = sy0[i1]; buf[n++] = ax; buf[n++] = ay;
      }
      bk.n = n;
      stats.hexes++;
    }
  }

  // ---- 2) 紙の壁（奥へ向かう帯）と 3) 切り口のふち
  for (let p = 0; p < 2; p++) { for (let bd = 0; bd < K; bd++) BK_BAND[p][bd].reset(); BK_EDGE[p].reset(); }
  const sxs = b.sx, sys = b.sy;
  // 紙どうしが画面上で 1px 未満しか離れていないときは間引く（閉じた束・開きはじめ）
  const sep = Math.max(dth * R, (T * closed) / N) * dpr;
  const stride = sep >= 0.7 ? 1 : Math.min(6, Math.ceil(0.7 / Math.max(sep, 0.05)));
  const lcw = b.lc;
  for (let k = 0; k < N; k += (k + stride < N || k === N - 1) ? stride : N - 1 - k) {
    const ci0 = b.sc[k + 1] * NL;
    const row = (k + 1) * V;
    for (let j = 0; j < V - 1; j++) {
      if (sl[j] === sl[j + 1]) continue;
      const ci = lcw ? lcw[j] * NL : ci0;
      const a = row + j, e = a + 1;
      const va = vis[a], ve = vis[e];
      const vmin = va < ve ? va : ve;
      if (vmin < -0.05) continue;
      const ax = qx[a], ay = qy[a], az = qz[a], ex = qx[e], ey = qy[e], ez = qz[e];
      // 面の向き（平均）
      let gx = nqx[a] + nqx[e], gy = nqy[a] + nqy[e], gz = nqz[a] + nqz[e];
      const gl = Math.sqrt(gx * gx + gy * gy + gz * gz) + 1e-9;
      gx /= gl; gy /= gl; gz /= gl;
      const sdot = gx * LX + gy * LY + gz * LZ;
      const pass = twoPass && az + ez < 0 ? 0 : 1;
      // ふち（光をひろう薄紙の切り口）
      const vr = 1 - rimK * 0.28 * (1 - (vmin > 0 ? Math.sqrt(vmin) : 0));
      const elum = (0.8 + 0.7 * (sdot > 0 ? sdot : 0) + 0.32 * (sdot < 0 ? sdot : 0)) * vr;
      const ex0 = sx0[a], ey0 = sy0[a], ex1 = sx0[e], ey1 = sy0[e];
      if (vmin > edgeVis && (ex1 - ex0) * (ex1 - ex0) + (ey1 - ey0) * (ey1 - ey0) > minLen2) {
        const ebk = BK_EDGE[pass].get(ci + lumLevel(elum));
        ebk.ensure(4);
        ebk.buf[ebk.n++] = ex0; ebk.buf[ebk.n++] = ey0; ebk.buf[ebk.n++] = ex1; ebk.buf[ebk.n++] = ey1;
      }
      if (vmin <= 0.015 || K === 0) continue;
      // 壁の法線（壁は線分 a→e と面の内向きを含む平面）
      const dx = ex - ax, dy = ey - ay, dz = ez - az;
      let nx = dy * gz - dz * gy, ny = dz * gx - dx * gz, nz = dx * gy - dy * gx;
      const nl = Math.sqrt(nx * nx + ny * ny + nz * nz) + 1e-9;
      nx /= nl; ny /= nl; nz /= nl;
      const mx = (ax + ex) * 0.5, my = (ay + ey) * 0.5, mz = (az + ez) * 0.5;
      if (-nx * mx - ny * my + nz * (F - mz) < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const nd = nx * LX + ny * LY + nz * LZ;
      let g = (0.64 + 0.52 * sdot) * vr; if (g < 0.3) g = 0.3;
      let lum = (0.44 + 0.62 * (nd > 0 ? nd : 0) + 0.34 * (nd < 0 ? -nd : 0)) * g;   // 裏からの光も透ける
      if (f[a] === f[e]) lum *= 0.9;   // のりで二重になった壁
      const clm = (pr[j] + pr[j + 1]) * 0.5;
      const wcell = 2 * dth * R * clm + 0.004 * R;
      const dmax = (wcell * vmin) / Math.sqrt(1 - vmin * vmin + 1e-4);
      for (let bd = 0; bd < K; bd++) {
        const d0 = R * (1 - SCALES[bd]);
        if (d0 >= dmax) break;
        // セルの口から見える深さまでで帯を切る（それより奥は手前の壁に隠れる）
        let tt = (dmax - d0) / (R * (1 - SCALES[bd + 1]) - d0);
        if (tt > 1) tt = 1;
        const s0x = sxs[bd], s0y = sys[bd], s1x = sxs[bd + 1], s1y = sys[bd + 1];
        const p0x = s0x[a], p0y = s0y[a], p1x = s0x[e], p1y = s0y[e];
        const p2x = p1x + (s1x[e] - p1x) * tt, p2y = p1y + (s1y[e] - p1y) * tt;
        const p3x = p0x + (s1x[a] - p0x) * tt, p3y = p0y + (s1y[a] - p0y) * tt;
        const area = (p1x - p0x) * (p3y - p0y) - (p3x - p0x) * (p1y - p0y);
        if (area < minArea && area > -minArea) continue;
        const bk = BK_BAND[pass][bd].get(ci + lumLevel(lum * DEPTHF[bd]));
        bk.ensure(8);
        const buf = bk.buf; let n = bk.n;
        if (area >= 0) { buf[n++] = p0x; buf[n++] = p0y; buf[n++] = p1x; buf[n++] = p1y; buf[n++] = p2x; buf[n++] = p2y; buf[n++] = p3x; buf[n++] = p3y; }
        else { buf[n++] = p3x; buf[n++] = p3y; buf[n++] = p2x; buf[n++] = p2y; buf[n++] = p1x; buf[n++] = p1y; buf[n++] = p0x; buf[n++] = p0y; }
        bk.n = n;
        stats.quads++;
      }
    }
  }

  const shades = b.shades;
  c.lineWidth = v.lw; c.lineCap = 'butt';
  for (let p = twoPass ? 0 : 1; p < 2; p++) {
    if (p === 1 && nT) drawTearHoles(c, b, tears, nT);
    if (!DBG.noHex) fillBucketSet(c, BK_IN[p], 12, shades);
    if (!DBG.noBands) for (let bd = K - 1; bd >= 0; bd--) fillBucketSet(c, BK_BAND[p][bd], 8, shades);
    if (!DBG.noEdges) strokeEdgeSet(c, BK_EDGE[p], shades);
  }

  if (!coversBehind) drawCovers(c, b, v, m, Theta, th0, T, F, sh);
  // 球としての陰影（全開のときだけ。光の当たる側をほんのり明るく、ふちを少し暗く）
  const full = smooth((v.open - 0.95) / 0.05);
  if (full > 0 && v.overlay && !DBG.noOverlay && !(sh.ring > 0.02)) {
    const Rs = R * F / Math.sqrt(F * F - R * R);
    const Re = Rs * 0.985;
    c.save();
    c.translate(cx, cy);
    const sy = sh.sy || 1;
    c.scale(Math.pow(sy, -0.35), sy);
    const lg = c.createRadialGradient(Rs * 0.08, Rs * 0.1, Rs * 0.45, 0, 0, Re);
    lg.addColorStop(0, 'rgba(60,36,24,0)');
    lg.addColorStop(0.75, 'rgba(60,36,24,' + (0.1 * full).toFixed(3) + ')');
    lg.addColorStop(1, 'rgba(60,36,24,' + (0.22 * full).toFixed(3) + ')');
    c.fillStyle = lg; c.beginPath(); c.arc(0, 0, Re, 0, TAU); c.fill();
    const hx = -Rs * 0.36, hy = -Rs * 0.42;
    const hg = c.createRadialGradient(hx, hy, 0, hx, hy, Rs * 0.95);
    hg.addColorStop(0, 'rgba(255,251,242,' + (0.2 * full).toFixed(3) + ')');
    hg.addColorStop(1, 'rgba(255,251,242,0)');
    c.fillStyle = hg; c.beginPath(); c.arc(0, 0, Re, 0, TAU); c.fill();
    c.restore();
  }
  return { minX, maxX, minY, maxY };
}

// 破れた穴: 継ぎ目の両側の紙の頂点を結んだ多角形を、紙の奥の濃い色で塗る（ふちはギザギザ）
function drawTearHoles(c, b, tears, nT) {
  const V = b.V, sx0 = b.sx[0], sy0 = b.sy[0], vis = b.vis, lat = b.lat;
  for (let ti = 0; ti < nT; ti++) {
    const t = tears[ti];
    if (t.g <= 0.012) continue;
    const rA = (t.k + 1) * V, rB = rA + V;
    let j0 = -1, j1 = -1;
    for (let j = 0; j < V; j++) { if (lat[j] > t.l0 && j0 < 0) j0 = j; if (lat[j] < t.l1) j1 = j; }
    if (j0 < 0 || j1 <= j0) continue;
    let vs = 0;
    for (let j = j0; j <= j1; j++) vs += vis[rA + j];
    if (vs <= 0) continue;
    const shades = b.shades[b.sc[t.k + 1]];
    c.beginPath();
    c.moveTo(sx0[rA + j0], sy0[rA + j0]);
    for (let j = j0 + 1; j <= j1; j++) c.lineTo(sx0[rA + j], sy0[rA + j]);
    for (let j = j1; j >= j0; j--) c.lineTo(sx0[rB + j], sy0[rB + j]);
    c.closePath();
    c.fillStyle = shades[2];
    c.fill();
    c.strokeStyle = 'rgba(255,250,240,0.7)';
    c.lineWidth = Math.max(0.8, c.lineWidth);
    c.stroke();
  }
}

// 表紙（厚紙。形は断面に合わせる）
const coverPts = new Float32Array(2 * 40);
const coverProf = new Float32Array(2 * 40);
// 厚紙の細かい繊維（一度だけ作ってパターンで重ねる）
let grainCanvas = null;
const grainCache = new WeakMap();
function grainPattern(c) {
  if (!grainCanvas) {
    grainCanvas = document.createElement('canvas'); grainCanvas.width = grainCanvas.height = 128;
    const g = grainCanvas.getContext('2d'); const r = rng(42);
    for (let i = 0; i < 900; i++) {
      const x = r() * 128, y = r() * 128, a = r() * Math.PI, l = 2 + r() * 7;
      const dark = r() < 0.55;
      g.strokeStyle = dark ? 'rgba(120,96,70,' + (0.05 + r() * 0.07).toFixed(3) + ')' : 'rgba(255,252,246,' + (0.08 + r() * 0.1).toFixed(3) + ')';
      g.lineWidth = 0.6 + r() * 0.6;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l * 0.4); g.stroke();
    }
  }
  let p = grainCache.get(c);
  if (!p) { p = c.createPattern(grainCanvas, 'repeat'); grainCache.set(c, p); }
  return p;
}
function drawCovers(c, b, v, m, Theta, th0, T, F, sh) {
  const R = v.R, Rc = R * COVER_R, closed = v.closed, N = b.N;
  const n = 20;
  let rMid = 0, yMid = 0;
  for (let i = 0; i <= n; i++) {
    const p = profilePoint(-HALF_PI + (Math.PI * i) / n, sh);
    coverProf[i * 2] = p[0]; coverProf[i * 2 + 1] = p[1]; rMid += p[0]; yMid += p[1];
  }
  rMid /= n + 1; yMid /= n + 1;
  for (let side = 0; side < 2; side++) {
    const th = side === 0 ? th0 : th0 + Theta;
    const ox = side === 0 ? (((-1 - (N - 1) / 2) / N) * T - 0.01 * R) * closed : (((N - (N - 1) / 2) / N) * T + 0.01 * R) * closed;
    const sgn = side === 0 ? -1 : 1;
    const st = Math.sin(th), ct = Math.cos(th);
    // 外向き法線
    const lnx = sgn * ct, lnz = -sgn * st;
    const nx = m[0] * lnx + m[2] * lnz, ny = m[3] * lnx + m[5] * lnz, nz = m[6] * lnx + m[8] * lnz;
    // 中心付近の点
    const pcx = Rc * rMid * 0.85 * st + ox, pcy = Rc * yMid, pcz = Rc * rMid * 0.85 * ct;
    const X = m[0] * pcx + m[1] * pcy + m[2] * pcz, Y = m[3] * pcx + m[4] * pcy + m[5] * pcz, Z = m[6] * pcx + m[7] * pcy + m[8] * pcz;
    if (-nx * X - ny * Y + nz * (F - Z) <= 0) continue;
    const nd = nx * LX + ny * LY + nz * LZ;
    const lum = 0.7 + 0.3 * Math.max(0, nd) - 0.1 * Math.max(0, -nd);
    const thick = 0.009 * R;
    for (let pass = 0; pass < 2; pass++) {
      const off = pass === 0 ? -thick : 0;
      for (let i = 0; i <= n; i++) {
        const rc = Rc * coverProf[i * 2];
        const px = rc * st + ox + lnx * off, py = Rc * coverProf[i * 2 + 1], pz = rc * ct + lnz * off;
        const XX = m[0] * px + m[1] * py + m[2] * pz, YY = m[3] * px + m[4] * py + m[5] * pz, ZZ = m[6] * px + m[7] * py + m[8] * pz;
        const w = F / (F - ZZ);
        coverPts[i * 2] = v.cx + XX * w; coverPts[i * 2 + 1] = v.cy - YY * w;
      }
      c.beginPath();
      c.moveTo(coverPts[0], coverPts[1]);
      for (let i = 1; i <= n; i++) c.lineTo(coverPts[i * 2], coverPts[i * 2 + 1]);
      c.closePath();
      if (pass === 0) { c.fillStyle = 'rgb(150,128,102)'; c.fill(); }
      else {
        // 厚紙: 上ほど明るい（上からの光）
        const base = [0.94, 0.895, 0.82];
        const gr = c.createLinearGradient(coverPts[2 * n], coverPts[2 * n + 1], coverPts[0], coverPts[1]);
        gr.addColorStop(0, css(base.map((x) => clamp(x * (lum + 0.07), 0, 1))));
        gr.addColorStop(1, css(base.map((x) => clamp(x * (lum - 0.1), 0, 1))));
        c.fillStyle = gr;
        c.fill();
        c.fillStyle = grainPattern(c);
        c.fill();
        c.strokeStyle = 'rgba(128,104,78,0.6)'; c.lineWidth = Math.max(0.6, v.lw * 0.8); c.stroke();
      }
    }
  }
}

// 糸（吊り下げる点。v.top はローカル座標の向き、R 倍して使う）
function topLocal(v) {
  if (v.top) return v.top;
  const sh = v.shape || NO_SHAPE;
  return [0, profilePoint(HALF_PI, sh)[1], 0];
}
function topPoint(v) {
  const m = v.m || rotMat(v.yaw, v.pitch, v.roll);
  const R = v.R, F = v.F || R * 5;
  const t = topLocal(v);
  const X = (m[0] * t[0] + m[1] * t[1] + m[2] * t[2]) * R, Y = (m[3] * t[0] + m[4] * t[1] + m[5] * t[2]) * R, Z = (m[6] * t[0] + m[7] * t[1] + m[8] * t[2]) * R;
  const w = F / (F - Z);
  const L = Math.hypot(t[0], t[1], t[2]) || 1;
  return { x: v.cx + X * w, y: v.cy - Y * w, ux: X / R / L, uy: -Y / R / L };
}
function drawLoop(c, v, alpha) {
  const tp = topPoint(v);
  const L = v.R * 0.16;
  const ux = tp.ux, uy = tp.uy; const nn = Math.hypot(ux, uy) || 1;
  const dx = ux / nn, dy = uy / nn;
  c.strokeStyle = 'rgba(120,104,88,' + (0.75 * alpha).toFixed(3) + ')';
  c.lineWidth = Math.max(1, v.R * 0.004);
  c.beginPath();
  c.moveTo(tp.x, tp.y);
  c.bezierCurveTo(tp.x + dx * L - dy * L * 0.55, tp.y + dy * L + dx * L * 0.55, tp.x + dx * L * 1.25 + dy * L * 0.5, tp.y + dy * L * 1.25 - dx * L * 0.5, tp.x + dy * 1, tp.y - dx * 1);
  c.stroke();
}

// ---------------------------------------------------------------- audio (WebAudio で合成)
let AC = null, master = null, noiseBuf = null, rustle = null;
function initAudio() {
  if (AC) { if (AC.state === 'suspended') AC.resume(); return; }
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return;
  try {
    AC = new Ctor();
    master = AC.createGain(); master.gain.value = 0.8;
    const comp = AC.createDynamicsCompressor();
    master.connect(comp); comp.connect(AC.destination);
    const len = Math.floor(AC.sampleRate * 2);
    noiseBuf = AC.createBuffer(1, len, AC.sampleRate);
    const d = noiseBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = last * 0.6 + w * 0.4; d[i] = (w * 0.6 + last * 0.4); }
    const src = AC.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const hp = AC.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 700;
    const bp = AC.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3000; bp.Q.value = 0.7;
    const g = AC.createGain(); g.gain.value = 0;
    src.connect(hp); hp.connect(bp); bp.connect(g); g.connect(master); src.start();
    rustle = { g, bp };
  } catch (e) { AC = null; }
}
function setRustle(level) {
  if (!AC || !rustle || !Number.isFinite(level)) return;
  try {
    const now = AC.currentTime;
    rustle.g.gain.setTargetAtTime(clamp(level, 0, 0.5), now, 0.05);
    rustle.bp.frequency.setTargetAtTime(2200 + Math.random() * 2400, now, 0.04);
  } catch (e) { /* 音が出なくても進行は止めない */ }
}
function crinkle(vol) {
  if (!AC) return;
  const now = AC.currentTime;
  const src = AC.createBufferSource(); src.buffer = noiseBuf;
  const hp = AC.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2200 + Math.random() * 3500;
  const g = AC.createGain();
  const dur = 0.015 + Math.random() * 0.05;
  g.gain.setValueAtTime(0.0001, now); g.gain.linearRampToValueAtTime(vol, now + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  src.connect(hp); hp.connect(g); g.connect(master);
  src.start(now, Math.random() * 1.6, dur + 0.03);
}
function pop() {
  if (!AC) return;
  const now = AC.currentTime;
  const o = AC.createOscillator(); o.type = 'sine';
  o.frequency.setValueAtTime(170, now); o.frequency.exponentialRampToValueAtTime(70, now + 0.18);
  const g = AC.createGain(); g.gain.setValueAtTime(0.0001, now); g.gain.linearRampToValueAtTime(0.5, now + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
  o.connect(g); g.connect(master); o.start(now); o.stop(now + 0.3);
  const src = AC.createBufferSource(); src.buffer = noiseBuf;
  const lp = AC.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800;
  const g2 = AC.createGain(); g2.gain.setValueAtTime(0.25, now); g2.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
  src.connect(lp); lp.connect(g2); g2.connect(master); src.start(now, 0.3, 0.15);
}
function bell(freq, vol, delay) {
  if (!AC) return;
  const now = AC.currentTime + (delay || 0);
  const g = AC.createGain(); g.gain.setValueAtTime(0.0001, now); g.gain.linearRampToValueAtTime(vol, now + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, now + 2.4);
  g.connect(master);
  const parts = [[1, 1], [2.01, 0.35], [3.98, 0.12]];
  for (const p of parts) {
    const o = AC.createOscillator(); o.type = 'sine'; o.frequency.value = freq * p[0];
    const gg = AC.createGain(); gg.gain.value = p[1];
    o.connect(gg); gg.connect(g); o.start(now); o.stop(now + 2.5);
  }
}
const PENTA = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5];

// ---------------------------------------------------------------- state
const S = {
  phase: 'open', t: 0, pt: 0,
  open: 0, target: 0, lastInput: -100, rate: 0,
  yaw: 0, pitch: 0.2, R: 0, cx: 0, cy: 0,
  paletteIdx: 0, seed: 11, fade: 1, fadeDir: 0,
  hintT: 0, afterT: 0,
};
let main = null;
let hangers = [];      // 余韻で吊るされるボール
// 品質ティア（起動直後のベンチで決める。?q=hi|mid|lo で固定も可）
const TIERS = { hi: { N: 80, K: 3, sub: 64 }, mid: { N: 72, K: 3, sub: 56 }, lo: { N: 64, K: 2, sub: 48 } };
const qParam = (location.search.match(/[?&]q=(hi|mid|lo)/) || [])[1];
let tier = TIERS[qParam || 'hi'];
let tierName = qParam || 'hi';
let benchDone = !!qParam;
let replayIcon = null;
let afterLayout = null;

function newMain() {
  const pal = PALETTES[S.paletteIdx % PALETTES.length];
  main = new Ball({ N: tier.N, seed: S.seed, colors: pal });
  main.cv = null;
}

function resetGame() {
  S.phase = 'open'; S.pt = 0; S.open = 0; S.target = 0; S.lastInput = S.t; S.rate = 0;
  S.afterT = 0; S.startT = S.t;
  newMain();
  hangers = [];
  mainHang = null;
  replayIcon = null;
}

// 余韻の配置（画面の向きで切り替え）
function layoutAfter() {
  const land = W >= H;
  // [x/W, y/H, R/MIN]。糸が手前のボールを横切らないように置く
  const list = land ? [
    [0.5, 0.5, 0.235],
    [0.17, 0.36, 0.14], [0.31, 0.71, 0.11], [0.69, 0.69, 0.12], [0.82, 0.35, 0.15], [0.055, 0.75, 0.085], [0.945, 0.8, 0.085],
  ] : [
    [0.5, 0.45, 0.29],
    [0.26, 0.11, 0.1], [0.76, 0.15, 0.12], [0.15, 0.78, 0.14], [0.7, 0.84, 0.12], [0.07, 0.45, 0.07], [0.91, 0.58, 0.075],
  ];
  afterLayout = list.map((p) => ({ x: p[0] * W, y: p[1] * H, R: p[2] * MIN }));
  for (let i = 0; i < hangers.length; i++) {
    const h = hangers[i], p = afterLayout[i + 1];
    if (!p) continue;
    h.px = p.x; h.L = p.y - h.pivotY(); h.R = p.R;
  }
  if (mainHang) { const p = afterLayout[0]; mainHang.px = p.x; mainHang.L = p.y - mainHang.pivotY(); mainHang.R = p.R; }
}

class Hanger {
  constructor(ball, idx, isMain) {
    this.ball = ball; this.idx = idx; this.isMain = !!isMain;
    const p = afterLayout[idx];
    this.px = p.x; this.R = p.R;
    this.L = p.y - this.pivotY();
    this.ls = isMain ? this.L : -this.R * 2.5 - 40;   // 糸の長さ（降りてくる）
    this.lv = 0;
    this.drop = isMain ? 0 : 0.35 + idx * 0.32;      // 降りはじめの遅れ
    const r = rng(idx * 977 + S.seed);
    this.a = 0; this.av = (r() - 0.5) * 0.1;
    this.yaw = r() * TAU; this.yv = (r() - 0.5) * 0.4; this.yaw0 = this.yaw;
    this.ph = r() * 100;
    this.pitch = 0.1 + r() * 0.08;
    this.cv = null; this.rYaw = 1e9; this.age = 0;
    this.k = 9.8 / Math.max(1.2, (this.L / MIN) * 4.2);
  }
  pivotY() { return -0.04 * H; }
  pos() {
    const py = this.pivotY();
    return { x: this.px + Math.sin(this.a) * this.ls, y: py + Math.cos(this.a) * this.ls };
  }
}
let mainHang = null;

// ---------------------------------------------------------------- input
const pointers = new Map();
function onDown(x, y) {
  initAudio();
  S.lastInput = S.t;
  if (S.phase === 'after' || S.phase === 'toAfter') {
    if (replayIcon && S.afterT > REPLAY_DELAY && Math.hypot(x - replayIcon.x, y - replayIcon.y) < replayIcon.R * 1.9) {
      startReplay(); return;
    }
    poke(x, y, 0, 0, true);
  } else if (S.phase === 'open') {
    S.target += 0.012;
    crinkle(0.12);
  }
}
function onDrag(dx, dy, x, y) {
  const d = Math.hypot(dx, dy);
  if (S.phase === 'open') {
    S.target = Math.min(1.02, S.target + d / (2.3 * MIN));
    S.lastInput = S.t;
    if (Math.random() < d * 0.02) crinkle(0.05 + Math.random() * 0.08);
  } else if (S.phase === 'after' || S.phase === 'toAfter') {
    if (d > 2) poke(x, y, dx, dy, false);
  }
}
let lastPokeSound = 0;
function poke(x, y, dx, dy, tap) {
  const all = mainHang ? [mainHang, ...hangers] : hangers;
  let hit = null, hd = 1e9;
  for (const h of all) {
    const p = h.pos(); const d = Math.hypot(x - p.x, y - p.y);
    if (d < h.R * 1.25 && d < hd) { hd = d; hit = h; }
  }
  if (hit) {
    const p = hit.pos();
    const dir = tap ? (x < p.x ? 1 : -1) : clamp(dx / 18, -1, 1);
    hit.av += dir * (tap ? 0.35 : 0.12) * (0.12 / Math.max(0.08, hit.R / MIN)) * 0.6;
    hit.yv += (tap ? (y < p.y ? 1 : -1) * 0.9 : clamp(dy / 25, -1, 1) * 0.3) + dir * 0.4;
    if (S.t - lastPokeSound > 0.12) {
      lastPokeSound = S.t;
      const idx = clamp(Math.round(7 - (hit.R / MIN) * 26), 0, PENTA.length - 1);
      bell(PENTA[idx] * (hit.isMain ? 0.5 : 1), 0.13, 0);
      crinkle(0.1);
    }
  } else if (tap) {
    // そよ風
    for (const h of all) {
      const p = h.pos(); const s = p.x > x ? 1 : -1;
      h.av += s * 0.08 * (1 - clamp(Math.abs(p.x - x) / W, 0, 0.8)); h.yv += (Math.random() - 0.5) * 0.4;
    }
    setRustle(0.12); setTimeout(() => setRustle(0), 260);
  }
}
cv.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  try { cv.setPointerCapture(e.pointerId); } catch (_) { /* noop */ }
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  onDown(e.clientX, e.clientY);
});
cv.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  e.preventDefault();
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  onDrag(dx, dy, e.clientX, e.clientY);
});
const up = (e) => { pointers.delete(e.pointerId); };
cv.addEventListener('pointerup', up);
cv.addEventListener('pointercancel', up);
cv.addEventListener('lostpointercapture', up);
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
document.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------------------------------------------------------------- update
const AUTO_START = 3.0;      // 何もしなくても少しずつ開く（60秒以内に必ず転機）
const AUTO_RATE = 1 / 36;
const MAX_RATE = 1 / 8;      // どんなに速く動かしても、ゆっくり開く（最短 約8秒）
const REVEAL_DUR = 7.5, TO_AFTER_DUR = 3.6, REPLAY_DELAY = 16;

function update(dt) {
  if (!(dt > 0)) return;
  S.t += dt; S.pt += dt;
  const ph = S.phase;
  if (ph === 'open') {
    const idle = S.t - S.lastInput;
    if (S.t - S.startT > AUTO_START && idle > 2.2) S.target = Math.min(1.02, Math.max(S.target, S.open) + AUTO_RATE * dt);
    const diff = S.target - S.open;
    let step = clamp(diff * 2.2 * dt, 0, MAX_RATE * dt);
    S.open = Math.min(1, S.open + step);
    S.rate = lerp(S.rate || 0, step / dt, 0.2);
    if (!Number.isFinite(S.rate)) S.rate = 0;
    setRustle(Math.min(0.32, S.rate * 2.4));
    if (S.rate > 0.02 && Math.random() < S.rate * 0.9) crinkle(0.04 + Math.random() * 0.06);
    if (S.open >= 0.985) { S.phase = 'snap'; S.pt = 0; S.openAtSnap = S.open; pop(); setRustle(0); }
  } else if (ph === 'snap') {
    S.open = lerp(S.openAtSnap, 1, easeOut(S.pt / 0.35));
    if (S.pt > 0.7) {
      S.phase = 'reveal'; S.pt = 0;
      [0, 2, 4, 5, 7].forEach((n, i) => bell(PENTA[n], 0.09, i * 0.14));
    }
  } else if (ph === 'reveal') {
    if (S.pt > REVEAL_DUR) beginAfter();
  } else if (ph === 'toAfter' || ph === 'after') {
    S.afterT += dt;
    if (ph === 'toAfter' && S.pt > TO_AFTER_DUR) { S.phase = 'after'; S.pt = 0; }
    updateHangers(dt);
  } else if (ph === 'fadeout') {
    S.fade = 1 - S.pt / 0.7;
    if (S.pt > 0.7) { S.paletteIdx++; S.seed += 17; resetGame(); S.fade = 0; S.phase = 'open'; S.fadeIn = true; }
  }
  if (S.fadeIn) { S.fade = Math.min(1, S.fade + dt / 0.8); if (S.fade >= 1) S.fadeIn = false; }
}

function beginAfter() {
  S.phase = 'toAfter'; S.pt = 0; S.afterT = 0;
  S.mainFrom = { cx: S.cx, cy: S.cy, R: S.R, yaw: S.yaw, pitch: S.pitch };
  const r = rng(S.seed * 3 + 1);
  const used = new Set();
  hangers = [];
  for (let i = 1; i < afterLayout.length; i++) {
    let ci; do { ci = Math.floor(r() * SOLIDS.length); } while (used.has(ci) && used.size < SOLIDS.length);
    used.add(ci);
    const base = hexRgb(SOLIDS[ci]);
    const hsl = rgb2hsl(base);
    const alt = hsl2rgb(hsl[0], hsl[1], clamp(hsl[2] * 0.93, 0, 1));
    const altHex = '#' + alt.map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
    const ball = new Ball({ N: tier.sub, seed: S.seed + i * 31, colors: [SOLIDS[ci], altHex], sheetColor: (k, rr) => (rr() < 0.3 ? 1 : 0) });
    hangers.push(new Hanger(ball, i, false));
  }
  mainHang = new Hanger(main, 0, true);
  mainHang.yaw = S.yaw; mainHang.yaw0 = S.yaw; mainHang.yv = 0.35;
  mainHang.pitch = 0.14;
}

function updateHangers(dt) {
  const all = mainHang ? [mainHang, ...hangers] : hangers;
  const t = S.t;
  for (const h of all) {
    // 降りてくる（糸のばね）
    if (!h.isMain) {
      if (S.afterT > h.drop) {
        const acc = -(h.ls - h.L) * 30 - h.lv * 5.2 + (h.ls < h.L * 0.7 ? 900 : 0);
        h.lv += acc * dt; h.ls += h.lv * dt;
      }
    }
    // ふりこ
    const wind = 0.05 * Math.sin(t * 0.37 + h.ph) + 0.03 * Math.sin(t * 0.71 + h.ph * 1.7);
    const acc = -h.k * Math.sin(h.a) - 0.22 * h.av + wind;
    h.av += acc * dt; h.a += h.av * dt;
    h.a = clamp(h.a, -0.6, 0.6);
    // ねじれ（糸のよじれでゆっくり戻る）
    const tgt = h.yaw0 + 0.7 * Math.sin(t * 0.09 + h.ph);
    h.yv += (-(h.yaw - tgt) * 0.35 - h.yv * 0.18) * dt;
    h.yaw += h.yv * dt;
    h.age++;
  }
}

function startReplay() {
  if (S.phase === 'fadeout') return;
  S.phase = 'fadeout'; S.pt = 0;
  bell(PENTA[0], 0.1, 0); bell(PENTA[4], 0.08, 0.1);
}

// ---------------------------------------------------------------- render
function mainView() {
  const ph = S.phase;
  const Rbig = 0.385 * MIN;
  let v;
  if (ph === 'open' || ph === 'snap' || ph === 'fadeout') {
    const o = S.open;
    const idle = S.t - S.lastInput;
    const wob = (1 - smooth(o * 4)) * (0.05 * Math.sin(S.t * 1.3));
    S.yaw = 0.62 * Math.pow(1 - o, 1.6) + wob;
    S.pitch = 0.2 + 0.03 * Math.sin(S.t * 0.8) * (1 - o);
    let R = Rbig;
    if (ph === 'snap') R *= 1 + 0.045 * Math.sin(Math.min(1, S.pt / 0.55) * Math.PI) * (1 - S.pt / 0.7);
    S.R = R; S.cx = W / 2 - 0.5 * R * Math.sin(S.yaw) * (1 - smooth(o * 2.5)); S.cy = H / 2 + 0.035 * MIN + (1 - smooth(o * 3)) * Math.sin(S.t * 1.1) * 3;
    v = { cx: S.cx, cy: S.cy, R, yaw: S.yaw, pitch: S.pitch, roll: 0, open: o, closed: 1 - smooth((o * TAU) / (T_REL * 1.4)) };
    void idle;
  } else if (ph === 'reveal') {
    const t = S.pt;
    const spin = 0.55 * (t - 1.2 * (1 - Math.exp(-t / 1.2)));   // ゆっくり回りはじめる
    S.yaw = spin;
    S.pitch = 0.2 + 0.32 * Math.sin(Math.min(1, t / REVEAL_DUR) * Math.PI) * smooth(t / 1.5);
    S.R = Rbig * (1 + 0.1 * easeInOut(t / 3));
    S.cx = W / 2; S.cy = H / 2 + 0.035 * MIN;
    v = { cx: S.cx, cy: S.cy, R: S.R, yaw: S.yaw, pitch: S.pitch, roll: 0, open: 1, closed: 0 };
  } else {
    const u = easeInOut(S.pt / TO_AFTER_DUR);
    const h = mainHang;
    const p = h.pos();
    const fr = S.mainFrom;
    const tgtR = h.R;
    const k = ph === 'after' ? 1 : u;
    S.cx = lerp(fr.cx, p.x, k); S.cy = lerp(fr.cy, p.y, k); S.R = lerp(fr.R, tgtR, k);
    S.yaw = h.yaw; S.pitch = lerp(fr.pitch, h.pitch, k);
    v = { cx: S.cx, cy: S.cy, R: S.R, yaw: S.yaw, pitch: S.pitch, roll: ph === 'after' ? h.a : h.a * k, open: 1, closed: 0 };
  }
  v.F = v.R * 4.6;
  v.bands = BANDS_K;
  v.lw = Math.max(0.7, v.R * 0.0032);
  v.shadow = 0;      // 影は別レイヤー
  v.overlay = false; // 陰影は色に織り込み済み（重ね塗りしない）
  return v;
}

function drawHint(v) {
  // 「両はしを持って広げる」ゴーストの指（文字なし）
  if (S.phase !== 'open') return;
  const idle = S.t - S.lastInput;
  const show = smooth((idle - 1.4) / 0.8) * (1 - smooth((S.open - 0.35) / 0.15));
  if (show <= 0.01) return;
  const m = rotMat(v.yaw, v.pitch, v.roll);
  const Theta = Math.max(1e-5, v.open * TAU), th0 = -Theta / 2;
  const R = v.R * COVER_R, F = v.F;
  const tips = [];
  for (let side = 0; side < 2; side++) {
    const th = side === 0 ? th0 : th0 + Theta;
    const px = R * Math.sin(th), pz = R * Math.cos(th);
    const X = m[0] * px + m[2] * pz, Y = m[3] * px + m[5] * pz, Z = m[6] * px + m[8] * pz;
    const w = F / (F - Z);
    tips.push({ x: v.cx + X * w, y: v.cy - Y * w });
  }
  const cyc = (S.t % 2.0) / 2.0;
  const mv = easeInOut(clamp((cyc - 0.15) / 0.6, 0, 1));
  const dist = MIN * 0.13 * mv;
  const a = show * smooth(cyc / 0.12) * (1 - smooth((cyc - 0.8) / 0.2));
  const r0 = MIN * 0.036;
  for (let s = 0; s < 2; s++) {
    const tip = tips[s];
    const dir = s === 0 ? -1 : 1;
    const x = tip.x + dir * (dist + MIN * 0.015), y = tip.y;
    // 指先のようなやわらかい丸（押している間は少し小さく）
    const rr = r0 * (1 - 0.12 * (cyc > 0.12 && cyc < 0.8 ? 1 : 0));
    // うしろの影
    const sg = ctx.createRadialGradient(x + 3, y + 5, 0, x + 3, y + 5, rr * 1.7);
    sg.addColorStop(0, 'rgba(80,56,36,' + (0.28 * a).toFixed(3) + ')');
    sg.addColorStop(1, 'rgba(80,56,36,0)');
    ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(x + 3, y + 5, rr * 1.7, 0, TAU); ctx.fill();
    const g = ctx.createRadialGradient(x - rr * 0.25, y - rr * 0.3, 0, x, y, rr);
    g.addColorStop(0, 'rgba(255,255,255,' + (0.97 * a).toFixed(3) + ')');
    g.addColorStop(0.8, 'rgba(255,250,244,' + (0.9 * a).toFixed(3) + ')');
    g.addColorStop(1, 'rgba(240,226,212,' + (0.85 * a).toFixed(3) + ')');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rr, 0, TAU); ctx.fill();
    // 引っぱる向きの小さな軌跡
    if (mv > 0.05) {
      ctx.strokeStyle = 'rgba(255,255,255,' + (0.55 * a).toFixed(3) + ')';
      ctx.lineWidth = rr * 0.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x - dir * dist * 0.9, y); ctx.lineTo(x - dir * rr * 0.6, y); ctx.stroke();
    }
  }
}

function spriteFor(h) {
  const size = Math.ceil(h.R * 2 * 1.12 * DPR) + 4;
  if (!h.cv || h.cv.width !== size) {
    h.cv = document.createElement('canvas'); h.cv.width = h.cv.height = size;
    h.cctx = h.cv.getContext('2d'); h.rYaw = 1e9;
  }
  const c = h.cctx;
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, size, size);
  c.setTransform(DPR, 0, 0, DPR, 0, 0);
  const half = size / 2 / DPR;
  renderBall(c, h.ball, { cx: half, cy: half, R: h.R, yaw: h.yaw, pitch: h.pitch, roll: 0, F: h.R * 6, open: 1, closed: 0, bands: Math.min(3, BANDS_K), lw: Math.max(0.6, h.R * 0.004), shadow: 0, overlay: true });
  h.rYaw = h.yaw; h.rPitch = h.pitch; h.age = 0; h.cvDpr = DPR;
}

function drawHangerShadow(x, y, R, alpha) {
  const sx = x + R * 0.16, sy = y + R * 0.2;
  const g = sctx.createRadialGradient(sx, sy, R * 0.2, sx, sy, R * 1.2);
  g.addColorStop(0, 'rgba(84,58,36,' + (0.22 * alpha).toFixed(3) + ')');
  g.addColorStop(0.6, 'rgba(84,58,36,' + (0.1 * alpha).toFixed(3) + ')');
  g.addColorStop(1, 'rgba(84,58,36,0)');
  sctx.fillStyle = g; sctx.beginPath(); sctx.arc(sx, sy, R * 1.2, 0, TAU); sctx.fill();
}

function drawString(x0, y0, x1, y1, alpha) {
  ctx.strokeStyle = 'rgba(112,98,84,' + (0.6 * alpha).toFixed(3) + ')';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
}

function drawHanger(h) {
  const p = h.pos();
  if (p.y + h.R < -10) return;
  const top = { x: p.x - Math.sin(h.a) * h.R, y: p.y - Math.cos(h.a) * h.R };
  drawHangerShadow(p.x, p.y, h.R, 1);
  drawString(h.px, h.pivotY(), top.x, top.y, 1);
  const size = h.cv.width / (h.cvDpr || DPR);
  ctx.save();
  ctx.translate(p.x, p.y); ctx.rotate(-h.a);
  ctx.drawImage(h.cv, -size / 2, -size / 2, size, size);
  ctx.restore();
}

let spriteTick = 0;
function render() {
  stats.verts = stats.quads = stats.hexes = stats.calls = stats.culled = 0;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.lineJoin = 'round';
  sctx.setTransform(SH_DPR, 0, 0, SH_DPR, 0, 0);
  sctx.clearRect(0, 0, W, H);
  const ph = S.phase;
  const v = mainView();
  if (ph === 'toAfter' || ph === 'after') {
    // スプライトの更新（1フレームに1つずつ、古いものから）
    let best = null, bestScore = 0.004;
    spriteTick++;
    for (const h of hangers) {
      if (h.cv && (spriteTick & 1)) break;
      if (!h.cv) { best = h; break; }
      const sc = Math.abs(h.yaw - h.rYaw) * h.R + h.age * 0.002;
      if (sc > bestScore) { bestScore = sc; best = h; }
    }
    if (best) spriteFor(best);
    const order = hangers.slice().sort((a, b) => a.R - b.R);
    for (const h of order) if (h.cv) drawHanger(h);
    // メイン
    const k = ph === 'after' ? 1 : smooth(S.pt / TO_AFTER_DUR * 1.6 - 0.3);
    const tp = topPoint(v);
    if (k > 0) drawString(mainHang.px, mainHang.pivotY(), lerp(tp.x, tp.x, 1), tp.y, k);
    const bb = renderBall(ctx, main, v);
    if (!DBG.noShadow) drawSoftShadow(sctx, bb.minX, bb.maxX, bb.minY, bb.maxY, v.R, 1);
    if (k < 1) drawLoop(ctx, v, 1 - k);
  } else {
    const bb = renderBall(ctx, main, v);
    if (!DBG.noShadow) drawSoftShadow(sctx, bb.minX, bb.maxX, bb.minY, bb.maxY, v.R, 1);
    drawLoop(ctx, v, 1);
    drawHint(v);
  }
  // もう一度（たたまれた束のアイコン）
  if ((ph === 'after' || ph === 'toAfter') && S.afterT > REPLAY_DELAY) drawReplayIcon();
  if (S.fade < 1) {
    ctx.fillStyle = 'rgba(239,230,218,' + (1 - clamp(S.fade, 0, 1)).toFixed(3) + ')';
    ctx.fillRect(0, 0, W, H);
  }
}

function drawReplayIcon() {
  const R = 0.06 * MIN;
  const x = W / 2, y = H - R * 1.45;
  const a = smooth((S.afterT - REPLAY_DELAY) / 1.2);
  if (!replayIcon || replayIcon.R !== R) {
    const size = Math.ceil(R * 2.6 * DPR);
    const c = document.createElement('canvas'); c.width = c.height = size;
    const cc = c.getContext('2d'); cc.setTransform(DPR, 0, 0, DPR, 0, 0);
    const b = new Ball({ N: 40, seed: 5, colors: PALETTES[(S.paletteIdx + 1) % PALETTES.length] });
    renderBall(cc, b, { cx: size / 2 / DPR, cy: size / 2 / DPR + R * 0.05, R, yaw: 0.8, pitch: 0.2, roll: 0, F: R * 5, open: 0, closed: 1, bands: 0, lw: 0.7, shadow: 0.8 });
    replayIcon = { cv: c, R, x, y, size: size / DPR };
  }
  replayIcon.x = x; replayIcon.y = y;
  const bob = Math.sin(S.t * 2.2) * R * 0.08;
  const rot = Math.sin(S.t * 1.4) * 0.08;
  ctx.save();
  ctx.globalAlpha = a;
  // やわらかい丸い台座
  const g = ctx.createRadialGradient(x, y, R * 0.3, x, y, R * 1.6);
  g.addColorStop(0, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R * 1.6, 0, TAU); ctx.fill();
  ctx.translate(x, y + bob); ctx.rotate(rot);
  ctx.drawImage(replayIcon.cv, -replayIcon.size / 2, -replayIcon.size / 2, replayIcon.size, replayIcon.size);
  ctx.restore();
}

// ---------------------------------------------------------------- 起動時ベンチ
// 開き途中（いちばん図形が多い状態）を実際に描いて、ラスタまで含めた時間を測る。
function startupBench() {
  benchDone = true;
  try {
    const R = 0.385 * MIN;
    const v = { cx: W / 2, cy: H / 2, R, yaw: 0.2, pitch: 0.2, roll: 0, F: R * 4.6, open: 0.5, closed: 0, bands: 3, lw: 1, shadow: 0, overlay: false };
    const probe = new Ball({ N: 80, seed: 3, colors: PALETTES[0] });
    const once = (draw) => {
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.clearRect(0, 0, W, H);
      const t0 = performance.now();
      if (draw) renderBall(ctx, probe, v);
      ctx.getImageData(0, 0, 1, 1);
      return performance.now() - t0;
    };
    once(true); once(false);
    const base = Math.min(once(false), once(false));
    const cost = Math.min(once(true), once(true), once(true)) - base;
    perf.benchCost = cost;
    const name = cost <= 14 ? 'hi' : cost <= 22 ? 'mid' : 'lo';
    perf.tier = name;
    if (name !== tierName) {
      tierName = name; tier = TIERS[name];
      BANDS_K = Math.min(BANDS_K, tier.K);
      if (name === 'lo' && qualityDpr > 1.5) { qualityDpr = 1.5; resize(); }
      if (S.phase === 'open' && S.open < 0.02) newMain();
    }
  } catch (e) { /* 測れなくても続行 */ }
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.clearRect(0, 0, W, H);
}

// ---------------------------------------------------------------- loop & perf
const perf = { frames: 0, renderMs: 0, intervalMs: 0, maxRender: 0, hist: [], slow: 0 };
let lastT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (!lastT) lastT = now;
  let dt = (now - lastT) / 1000; lastT = now;
  const interval = dt * 1000;
  dt = clamp(dt, 0, 1 / 20);
  if (!benchDone && S.t > 1.0) { startupBench(); lastT = performance.now(); }
  update(dt);
  if (DBG.freeze) return;
  const t0 = performance.now();
  render();
  const ms = performance.now() - t0;
  perf.frames++;
  perf.renderMs = perf.renderMs * 0.95 + ms * 0.05;
  perf.intervalMs = perf.intervalMs * 0.95 + interval * 0.05;
  perf.maxRender = Math.max(perf.maxRender * 0.995, ms);
  adaptQuality(interval);
}
// 重いときは解像度と奥行き層を下げる
// 直近 1 秒の平均フレーム間隔が 22ms を超えたら一段下げる（上げ直しはしない）
// （一時的な引っかかりで下げないよう、1秒ごとの中央値が 2 回続けて遅いときだけ）
const adapt = { list: [], acc: 0, strikes: 0 };
function adaptQuality(interval) {
  if (document.hidden || perf.frames < 30) return;
  // パチンと鳴る瞬間〜見せ場の頭では解像度を切り替えない
  if (S.phase === 'snap' || (S.phase === 'reveal' && S.pt < 2.5)) { adapt.list.length = 0; adapt.acc = 0; return; }
  adapt.list.push(interval); adapt.acc += Math.min(interval, 100);
  if (adapt.acc < 1000) return;
  const sorted = adapt.list.slice().sort((x, y) => x - y);
  const med = sorted[sorted.length >> 1];
  adapt.list.length = 0; adapt.acc = 0;
  perf.lastMedian = med;
  if (med <= 22) { adapt.strikes = 0; return; }
  if (++adapt.strikes < 2) return;
  adapt.strikes = 0;
  if (qualityDpr <= 1 && BANDS_K <= 2) return;
  perf.downgrades = (perf.downgrades || 0) + 1;
  if (qualityDpr > 1.5) { qualityDpr = Math.max(1.5, qualityDpr - 0.25); resize(); }
  else if (qualityDpr > 1.25) { qualityDpr = 1.25; resize(); }
  else if (BANDS_K > 2) BANDS_K = 2;
  else if (qualityDpr > 1) { qualityDpr = 1; resize(); }
}

window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 200));
document.addEventListener('visibilitychange', () => { lastT = 0; if (document.hidden) setRustle(0); });

S.startT = 0;
newMain();
resize();
requestAnimationFrame(frame);

// テスト用フック（画面には出ない）
window.__f86 = {
  S, perf, stats, DBG,
  get quality() { return { dpr: DPR, bands: BANDS_K, tier: tierName, N: main.N, benchCost: perf.benchCost }; },
  setOpen(v) { S.open = v; S.target = v; },
  // 描画せずに時間だけ進める（タイムライン確認用）。転機に入った時刻を返す
  simulate(sec, dragPerSec) {
    let tSnap = null; const n = Math.round(sec * 60);
    for (let i = 0; i < n; i++) {
      if (dragPerSec) onDrag(dragPerSec / 60, 0, W / 2, H / 2);
      update(1 / 60);
      if (tSnap == null && S.phase !== 'open') tSnap = S.t;
    }
    return { tSnap, phase: S.phase, open: S.open };
  },
  // 強制ラスタライズ込みで n フレーム描画して平均 ms を返す（性能確認用）
  bench(n) {
    const t0 = performance.now();
    for (let i = 0; i < n; i++) { update(1 / 60); render(); ctx.getImageData(0, 0, 1, 1); }
    return (performance.now() - t0) / n;
  },
  // 任意の形を描いて確認する（テスト用）
  drawTest(list) {
    DBG.freeze = true;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.clearRect(0, 0, W, H);
    sctx.setTransform(SH_DPR, 0, 0, SH_DPR, 0, 0); sctx.clearRect(0, 0, W, H);
    for (const it of list) {
      const b = new Ball({ N: it.N || tier.N, seed: 5, colors: PALETTES[it.pal || 0] }); b.latColors(!!it.lat);
      const v = Object.assign({ F: it.R * 4.6, bands: 3, lw: Math.max(0.7, it.R * 0.0032), closed: 0, open: 1, shadow: 0 }, it);
      if (it.mm) v.m = it.mm.reduce((a, x) => mMul(a, x.t === 'x' ? mRx(x.a) : x.t === 'y' ? mRy(x.a) : x.t === 'z' ? mRz(x.a) : x.t === 'face' ? FACE : x.t === 'turtle' ? TURTLE_MAP : FISH_MAP), [1, 0, 0, 0, 1, 0, 0, 0, 1]);
      renderBall(ctx, b, v);
      drawLoop(ctx, v, 1);
    }
  },
  skipTo(ph) {
    if (ph === 'reveal') { S.open = 1; S.phase = 'reveal'; S.pt = 0; }
    if (ph === 'after') { S.open = 1; S.phase = 'reveal'; S.pt = 0; mainView(); beginAfter(); }
  },
};
})();
