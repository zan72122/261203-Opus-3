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
  layoutTools();
  layoutShelf();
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
    c.fillStyle = shades[4];
    c.fill();
    const lw0 = c.lineWidth;
    c.strokeStyle = 'rgba(255,250,240,0.85)';
    c.lineWidth = Math.max(1.5, lw0 * 2.2);
    c.stroke();
    c.lineWidth = lw0;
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

// --- 追加の効果音（どれもやわらかく短い。こわい音は使わない）
function tone(f0, f1, dur, vol, type, delay) {
  if (!AC) return;
  try {
    const now = AC.currentTime + (delay || 0);
    const o = AC.createOscillator(); o.type = type || 'sine';
    o.frequency.setValueAtTime(f0, now); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), now + dur);
    const g = AC.createGain(); g.gain.setValueAtTime(0.0001, now); g.gain.linearRampToValueAtTime(vol, now + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(g); g.connect(master); o.start(now); o.stop(now + dur + 0.05);
  } catch (e) { /* noop */ }
}
function noiseBurst(type, freq, q, dur, vol, delay) {
  if (!AC) return;
  try {
    const now = AC.currentTime + (delay || 0);
    const src = AC.createBufferSource(); src.buffer = noiseBuf;
    const fl = AC.createBiquadFilter(); fl.type = type; fl.frequency.value = freq; fl.Q.value = q;
    const g = AC.createGain(); g.gain.setValueAtTime(0.0001, now); g.gain.linearRampToValueAtTime(vol, now + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(fl); fl.connect(g); g.connect(master); src.start(now, Math.random() * 1.5, dur + 0.05);
  } catch (e) { /* noop */ }
}
const SFX = {
  squeeze() { noiseBurst('lowpass', 700, 1.2, 0.14, 0.2); tone(380, 240, 0.14, 0.07); },          // ぷちゅ
  drop() { tone(760, 420, 0.1, 0.08); },                                                       // ぽとっ
  wipe() { tone(1500, 2200, 0.07, 0.045); tone(1600, 2400, 0.07, 0.045, 'sine', 0.11); noiseBurst('highpass', 3000, 0.7, 0.18, 0.05); }, // きゅっきゅっ
  sticky() { noiseBurst('lowpass', 420, 2, 0.2, 0.16); tone(190, 130, 0.22, 0.09); },          // ぺと…
  unstick() { noiseBurst('bandpass', 1800, 1.5, 0.12, 0.14); tone(300, 620, 0.16, 0.08); },    // ぺりっ
  boing() { tone(240, 460, 0.22, 0.09); tone(460, 300, 0.25, 0.05, 'sine', 0.2); },            // ぽよん
  tear() { for (let i = 0; i < 6; i++) noiseBurst('highpass', 2500 + i * 300, 0.8, 0.04, 0.07, i * 0.045); tone(520, 380, 0.25, 0.04, 'sine', 0.1); }, // ぴりり（小さく）
  creak() { noiseBurst('bandpass', 1200 + Math.random() * 1500, 4, 0.06, 0.05); },             // きし…
  tape() { noiseBurst('bandpass', 2600, 1, 0.05, 0.12); tone(880, 1320, 0.09, 0.06, 'sine', 0.03); }, // ぺたっ
  squish() { noiseBurst('lowpass', 600, 3, 0.25, 0.1); tone(300, 200, 0.25, 0.05); },          // むぎゅ
  popUp() { tone(520, 1040, 0.13, 0.09); },                                                    // ぴょこっ
  hide() { tone(900, 450, 0.12, 0.07); },                                                      // ひゅっ
  bubble() { for (let i = 0; i < 3; i++) tone(600 + i * 180, 1200 + i * 240, 0.07, 0.05, 'sine', i * 0.08); }, // ぷくぷく
  pito() { tone(620, 360, 0.12, 0.09); noiseBurst('lowpass', 900, 2, 0.08, 0.1); },             // ぴとっ
  flip() { tone(330, 660, 0.18, 0.06); },                                                      // ころん
  sparkle() { for (let i = 0; i < 4; i++) bell(PENTA[4 + (i % 4)] * 2, 0.035, i * 0.07); },
  discover() { [0, 2, 4, 7].forEach((n, i) => bell(PENTA[n % 8] * (n >= 8 ? 2 : 1), 0.07, 0.25 + i * 0.09)); },
};

// ---------------------------------------------------------------- 保存（見つけた結末のコレクション）
const SAVE_KEY = 'f86-honeycomb-v2';
// 結末: きらきら / ふつう / でこぼこ / つぎはぎ / ふにゃふにゃ / かぼちゃ / ちょうちん / さかな / かめ / にじ / わっか
const ENDINGS = ['great', 'normal', 'meh', 'patched', 'floppy', 'pumpkin', 'lantern', 'fish', 'turtle', 'arch', 'ring'];
let saved = { found: [], rounds: 0, log: [] };
try {
  const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
  if (s && Array.isArray(s.found)) saved = { found: s.found.filter((x) => ENDINGS.includes(x)), rounds: s.rounds | 0, log: Array.isArray(s.log) ? s.log.slice(-20) : [] };
} catch (e) { /* 保存できない環境でも遊べる */ }
function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(saved)); } catch (e) { /* noop */ } }

// ---------------------------------------------------------------- state
const S = {
  phase: 'open', t: 0, pt: 0,
  open: 0, target: 0, lastInput: -100, rate: 0,
  yaw: 0, pitch: 0.2, R: 0, cx: 0, cy: 0,
  paletteIdx: saved.rounds % 4, seed: 11 + saved.rounds * 17, fade: 1,
  afterT: 0, startT: 0,
};
function resetRound() {
  Object.assign(S, {
    phase: 'open', pt: 0, open: 0, target: 0, lastInput: S.t, rate: 0, afterT: 0, startT: S.t,
    mode: null, ax: 0, ay: 0, modeK: 0,          // 開く向き（norm: よこ / rev: たて＝さかさ）
    drops: [{ slot: 0, born: -9, wipe: -1 }, { slot: 1, born: -9, wipe: -1 }],   // のり（はじめから 2 つ）
    stuck: false, tug: 0, tugV: 0, dripT: 0, wasStuck: false,
    dragAcc: 0, dsp: 0, manualAmt: 0, autoAmt: 0, roughT: 0, smoothT: 0, strain: 0,
    over: 0, overPeak: 0, calm: 0, sealed: false, freezing: false,
    tears: [], tornDone: 0, tilt: 0,
    grade: null, kind: 'ball', ending: null, extras: [],
    freeze: null, deco: 0, headIn: 0, headTarget: 0, fishFlip: 0, spin: 0, spinV: 0,
    sy: 1, syV: 0, syRest: 1, restoreTaps: 0, dent: 1,
    squeeze: 0, newFound: null, newFoundT: -100, sparkT: 0, glueUsed: false,
  });
}
resetRound();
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
let lastV = null;      // 直前に描いた本体の見え方（当たり判定に使う）

function newMain() {
  const pal = PALETTES[S.paletteIdx % PALETTES.length];
  main = new Ball({ N: tier.N, seed: S.seed, colors: pal });
  main.cv = null;
}
function resetGame() {
  resetRound();
  newMain();
  hangers = [];
  mainHang = null;
  replayIcon = null;
}
const liveDrops = () => { let n = 0; for (const d of S.drops) if (d.wipe < 0) n++; return n; };
const STUCK_N = 5, MAX_DROPS = 9;

// 余韻の配置（画面の向きで切り替え）
function layoutAfter() {
  const land = W >= H;
  // [x/W, y/H, R/MIN]。糸が手前のボールを横切らないように置く
  const list = land ? [
    [0.5, 0.5, 0.235],
    [0.17, 0.36, 0.14], [0.31, 0.71, 0.11], [0.69, 0.69, 0.12], [0.82, 0.35, 0.15], [0.055, 0.72, 0.085], [0.945, 0.78, 0.085],
  ] : [
    [0.5, 0.45, 0.29],
    [0.26, 0.11, 0.1], [0.76, 0.15, 0.12], [0.15, 0.76, 0.14], [0.7, 0.82, 0.12], [0.07, 0.45, 0.07], [0.91, 0.58, 0.075],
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

// ---------------------------------------------------------------- のりボトル（道具）
const tool = { x: 0, y: 0, s: 0, a: 0 };
const DROP_LATS = [0.05, 0.38, -0.3, 0.7, -0.62, 0.95, -0.92, 0.22, -0.14];
function layoutTools() {
  const land = W >= H;
  tool.s = 0.17 * MIN;
  if (land) { tool.x = W - 0.12 * MIN; tool.y = H - 0.2 * MIN; }
  else { tool.x = W - 0.13 * MIN; tool.y = H - 0.13 * MIN; }
}
function hitBottle(x, y) { return tool.a > 0.5 && Math.abs(x - tool.x) < tool.s * 0.42 && y > tool.y - tool.s * 0.62 && y < tool.y + tool.s * 0.6; }
function nozzle() { return { x: tool.x, y: tool.y - tool.s * 0.52 }; }
// 閉じた束の紙のふち（右の弧）の上ののりの位置
function dropPos(v, slot) {
  if (!v) return { x: W / 2, y: H / 2, z: 0 };
  const la = DROP_LATS[slot % DROP_LATS.length];
  const R = v.R * 1.015;
  return projLocal(v, v.m, 0, R * Math.sin(la), R * Math.cos(la));
}
function nearestDrop(x, y) {
  let best = null, bd = 0.06 * MIN;
  for (const d of S.drops) {
    if (d.wipe >= 0) continue;
    const p = dropPos(lastV, d.slot); const dd = Math.hypot(x - p.x, y - p.y);
    if (dd < bd) { bd = dd; best = d; }
  }
  return best;
}
const blobs = [];   // 飛んでいくのり
function launchBlob(x1, y1, onArrive) {
  const n = nozzle();
  blobs.push({ x0: n.x, y0: n.y, x1, y1, t: 0, dur: 0.42, onArrive });
}
function squeezeGlue() {
  S.squeeze = 1; S.glueUsed = true;
  SFX.squeeze();
  const ph = S.phase;
  if (ph === 'open') {
    if (S.freezing) return;
    if (S.open < 0.05) {
      // 閉じているとき: 束にのりが増える（つけすぎると開かなくなる）
      if (S.drops.length >= MAX_DROPS) { addSpark(nozzle().x, nozzle().y, 2); return; }
      const used = new Set(S.drops.map((d) => d.slot));
      let slot = 0; while (used.has(slot)) slot++;
      const d = { slot, born: 1e9, wipe: -1 };
      S.drops.push(d);
      const p = dropPos(lastV, slot);
      launchBlob(p.x, p.y, () => { d.born = S.t; SFX.drop(); if (liveDrops() >= STUCK_N && !S.wasStuck) { S.wasStuck = true; SFX.sticky(); S.tugV += 40; } });
    } else if (S.open < 0.93) {
      // 開いている途中: 表紙がそこでくっついて止まる（イタズラ）
      S.freezing = true;
      const p = coverEdgePos();
      launchBlob(p.x, p.y, () => startFreeze(null, true));
    } else {
      // ほとんど開いたとき: のりでしっかり閉じる
      S.sealed = true;
      const p = coverEdgePos();
      launchBlob(p.x, p.y, () => { SFX.pito(); S.target = Math.max(S.target, 1.02); });
    }
  } else if (ph === 'torn') {
    const t = S.tears.find((q) => !q.taped && !q.pending);
    if (!t) return;
    t.pending = true;
    launchBlob(t.sx || W / 2, t.sy || H / 2, () => fixTear(t, 'glue'));
  } else if (ph === 'stretch') {
    launchBlob(S.cx, S.cy - S.R * 0.6, () => { S.over = Math.max(0, S.over - 0.35); SFX.pito(); });
  }
}
// 表紙のふち（ボトルに近い側）
function coverEdgePos() {
  const v = lastV; if (!v) return { x: W / 2, y: H / 2 };
  const Theta = v.open * TAU; const th = Theta / 2;
  const R = v.R * 0.95;
  const a = projLocal(v, v.m, R * Math.sin(th), 0, R * Math.cos(th));
  const b = projLocal(v, v.m, R * Math.sin(-th), 0, R * Math.cos(-th));
  return Math.hypot(a.x - tool.x, a.y - tool.y) < Math.hypot(b.x - tool.x, b.y - tool.y) ? a : b;
}
function wipeDrop(d) {
  const wasStuck = liveDrops() >= STUCK_N;
  d.wipe = S.t;
  SFX.wipe();
  const p = dropPos(lastV, d.slot);
  addSpark(p.x, p.y, 2);
  if (wasStuck && liveDrops() < STUCK_N) { setTimeout(() => SFX.unstick(), 260); S.tugV -= 50; S.wasStuck = false; }
}
function dripOff() {
  // 放っておいたら、のりが少したれて落ちる（行き止まりにしない）
  let d = null; for (const q of S.drops) if (q.wipe < 0) d = q;
  if (!d) return;
  const p = dropPos(lastV, d.slot);
  d.wipe = S.t;
  addPart({ k: 'goo', x: p.x, y: p.y, vx: 0, vy: 20, life: 0, max: 1.4, s: 0.014 * MIN });
  SFX.drop();
  if (liveDrops() < STUCK_N) { setTimeout(() => SFX.unstick(), 200); S.wasStuck = false; }
}

// ---------------------------------------------------------------- 破れ と なおす
const TAPE_COLS = ['rgba(255,214,102,0.9)', 'rgba(140,214,190,0.9)', 'rgba(250,170,196,0.9)', 'rgba(150,196,245,0.9)'];
function tearIt() {
  S.phase = 'tearing'; S.pt = 0;
  const glue = liveDrops();
  const n = clamp(1 + (S.overPeak > 1.25 || S.dsp > 3.4 ? 1 : 0) + (glue <= 1 ? 1 : 0), 1, 3);
  const base = Math.round(main.N / 2) - 1;
  const spots = [[0, -0.5, 0.36], [-5, 0.2, 0.84], [5, -0.86, -0.22]];
  const r = rng(S.seed + 3);
  S.tears = spots.slice(0, n).map((s, i) => ({ k: base + s[0], l0: s[1], l1: s[2], g: 0, G: 0.26 + r() * 0.05, taped: false, pending: false, style: null, tapeT: 0, col: TAPE_COLS[(i + S.paletteIdx) % 4], rot: (r() - 0.5) * 0.4 }));
  SFX.tear();
  S.tilt = 0;
}
function fixTear(t, style) {
  if (t.taped) return;
  t.taped = true; t.style = style; t.tapeT = S.t; t.pending = false;
  if (style === 'glue') SFX.pito(); else SFX.tape();
  addSpark(t.sx || W / 2, t.sy || H / 2, 5);
}
function nearestTear(x, y) {
  let best = null, bd = 0.11 * MIN;
  for (const t of S.tears) {
    if (t.taped || t.pending || t.sx == null) continue;
    const d = Math.hypot(x - t.sx, y - t.sy);
    if (d < bd) { bd = d; best = t; }
  }
  return best;
}
// 破れの画面上の位置（本体を描いた直後に呼ぶ）
function updateTearScreen(b, v) {
  for (const t of S.tears) {
    const V = b.V; let jm = 0, best = 1e9;
    const lm = (t.l0 + t.l1) / 2;
    for (let j = 0; j < V; j++) { const d = Math.abs(b.lat[j] - lm); if (d < best) { best = d; jm = j; } }
    const a = (t.k + 1) * V + jm, e = (t.k + 2) * V + jm;
    t.sx = (b.sx[0][a] + b.sx[0][e]) / 2; t.sy = (b.sy[0][a] + b.sy[0][e]) / 2;
    t.vis = (b.vis[a] + b.vis[e]) / 2;
    t.jm = jm;
  }
}
// テープ（3D の面に貼った細長い四角）
function drawTapes(c, b, v, tears) {
  const F = v.F || v.R * 5, R = v.R;
  for (const t of tears) {
    if (!t.taped || t.jm == null) continue;
    const V = b.V, jm = t.jm;
    const a = (t.k + 1) * V + jm, e = (t.k + 2) * V + jm;
    const vis = (b.vis[a] + b.vis[e]) / 2;
    if (vis < 0.05) continue;
    const ap = Math.min(1, (S.t - t.tapeT) / 0.25);
    const cx3 = (b.qx[a] + b.qx[e]) / 2, cy3 = (b.qy[a] + b.qy[e]) / 2, cz3 = (b.qz[a] + b.qz[e]) / 2;
    let nx = b.nqx[a] + b.nqx[e], ny = b.nqy[a] + b.nqy[e], nz = b.nqz[a] + b.nqz[e];
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    const a2 = Math.min(V - 1, jm + 2) + (t.k + 1) * V, a0 = Math.max(0, jm - 2) + (t.k + 1) * V;
    let wx = b.qx[a2] - b.qx[a0], wy = b.qy[a2] - b.qy[a0], wz = b.qz[a2] - b.qz[a0];
    const wl = Math.hypot(wx, wy, wz) || 1; wx /= wl; wy /= wl; wz /= wl;
    // u = w × n（よこ向き）
    let ux = wy * nz - wz * ny, uy = wz * nx - wx * nz, uz = wx * ny - wy * nx;
    const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
    const cr = Math.cos(t.rot), sr = Math.sin(t.rot);
    const Ux = ux * cr + wx * sr, Uy = uy * cr + wy * sr, Uz = uz * cr + wz * sr;
    const Wx = wx * cr - ux * sr, Wy = wy * cr - uy * sr, Wz = wz * cr - uz * sr;
    const L = R * (t.style === 'glue' ? 0.2 : 0.34) * (0.6 + 0.4 * ap), Wd = R * (t.style === 'glue' ? 0.16 : 0.11);
    const lift = R * 0.01;
    const pts = [];
    for (const [su, sw] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const X = cx3 + Ux * su * L / 2 + Wx * sw * Wd / 2 + nx * lift;
      const Y = cy3 + Uy * su * L / 2 + Wy * sw * Wd / 2 + ny * lift;
      const Z = cz3 + Uz * su * L / 2 + Wz * sw * Wd / 2 + nz * lift;
      const w = F / (F - Z);
      pts.push(v.cx + X * w, v.cy - Y * w);
    }
    c.save();
    c.globalAlpha = ap;
    if (t.style === 'glue') {
      // のりで貼った: つやのある白いしみ
      const mx = (pts[0] + pts[4]) / 2, my = (pts[1] + pts[5]) / 2;
      const rr = Math.hypot(pts[2] - pts[0], pts[3] - pts[1]) * 0.55;
      const g = c.createRadialGradient(mx - rr * 0.3, my - rr * 0.3, 0, mx, my, rr);
      g.addColorStop(0, 'rgba(255,255,255,0.85)'); g.addColorStop(1, 'rgba(255,255,255,0.25)');
      c.fillStyle = g; c.beginPath(); c.ellipse(mx, my, rr, rr * 0.75, Math.atan2(pts[3] - pts[1], pts[2] - pts[0]), 0, TAU); c.fill();
    } else {
      c.fillStyle = t.col;
      c.beginPath(); c.moveTo(pts[0], pts[1]); c.lineTo(pts[2], pts[3]); c.lineTo(pts[4], pts[5]); c.lineTo(pts[6], pts[7]); c.closePath(); c.fill();
      // しま模様（マスキングテープ風）
      c.strokeStyle = 'rgba(255,255,255,0.55)'; c.lineWidth = Math.max(1, R * 0.012);
      c.beginPath();
      for (let i = 1; i < 5; i++) {
        const u = i / 5;
        c.moveTo(lerp(pts[0], pts[2], u), lerp(pts[1], pts[3], u));
        c.lineTo(lerp(pts[6], pts[4], u), lerp(pts[7], pts[5], u));
      }
      c.stroke();
      c.strokeStyle = 'rgba(120,96,70,0.25)'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(pts[0], pts[1]); c.lineTo(pts[2], pts[3]); c.lineTo(pts[4], pts[5]); c.lineTo(pts[6], pts[7]); c.closePath(); c.stroke();
    }
    c.restore();
  }
}

// ---------------------------------------------------------------- パーティクル（紙ふぶき・きらきら）
const parts = [];
function addPart(p) { if (parts.length < 180) parts.push(p); }
function addSpark(x, y, n, spread) {
  const sp = spread || 0.05 * MIN;
  for (let i = 0; i < n; i++) addPart({ k: 'spark', x: x + (Math.random() - 0.5) * sp * 2, y: y + (Math.random() - 0.5) * sp * 2, vx: 0, vy: -10, life: 0, max: 0.6 + Math.random() * 0.4, s: (0.012 + Math.random() * 0.012) * MIN });
}
function addConfetti(x, y, n, colors) {
  for (let i = 0; i < n; i++) {
    addPart({ k: 'conf', x: x + (Math.random() - 0.5) * 0.06 * MIN, y: y + (Math.random() - 0.5) * 0.06 * MIN, vx: (Math.random() - 0.5) * 0.25 * MIN, vy: -(0.05 + Math.random() * 0.15) * MIN,
      life: 0, max: 2.2 + Math.random() * 1.2, s: (0.008 + Math.random() * 0.008) * MIN, col: colors[(Math.random() * colors.length) | 0], rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 8, ph: Math.random() * 10 });
  }
}
function updateParts(dt) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.life += dt;
    if (p.k === 'conf') {
      p.vy += 0.25 * MIN * dt; p.vy = Math.min(p.vy, 0.09 * MIN); p.vx *= 1 - 1.6 * dt;
      p.x += (p.vx + Math.sin(p.life * 5 + p.ph) * 0.03 * MIN) * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
    } else if (p.k === 'goo') { p.vy += 0.6 * MIN * dt; p.y += p.vy * dt; }
    else { p.x += p.vx * dt; p.y += p.vy * dt; }
    if (p.life > p.max) parts.splice(i, 1);
  }
}
function drawParts(c) {
  for (const p of parts) {
    const a = 1 - smooth((p.life - p.max * 0.7) / (p.max * 0.3));
    if (p.k === 'spark') {
      const u = p.life / p.max, s = p.s * Math.sin(Math.PI * Math.min(1, u * 1.2));
      c.fillStyle = 'rgba(255,248,214,' + (0.95 * a).toFixed(3) + ')';
      c.beginPath();
      c.moveTo(p.x, p.y - s); c.quadraticCurveTo(p.x, p.y, p.x + s, p.y); c.quadraticCurveTo(p.x, p.y, p.x, p.y + s);
      c.quadraticCurveTo(p.x, p.y, p.x - s, p.y); c.quadraticCurveTo(p.x, p.y, p.x, p.y - s); c.fill();
    } else if (p.k === 'conf') {
      c.save(); c.globalAlpha = a; c.translate(p.x, p.y); c.rotate(p.rot); c.scale(1, Math.abs(Math.cos(p.life * 4 + p.ph)) * 0.8 + 0.2);
      c.fillStyle = p.col; c.fillRect(-p.s, -p.s * 0.6, p.s * 2, p.s * 1.2); c.restore();
    } else if (p.k === 'goo') {
      drawGlueDrop(c, p.x, p.y, p.s, a, 0.4);
    }
  }
}
function drawGlueDrop(c, x, y, r, a, drip) {
  c.save(); c.globalAlpha = a;
  c.fillStyle = 'rgba(120,96,70,0.18)';
  c.beginPath(); c.ellipse(x + r * 0.2, y + r * 0.35, r * 1.05, r * 0.9, 0, 0, TAU); c.fill();
  const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r * 1.2);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.7, '#f4f1ea'); g.addColorStop(1, '#dcd6cb');
  c.fillStyle = g;
  c.beginPath();
  if (drip > 0) {
    const L = r * (1 + drip * 1.6);
    c.moveTo(x - r, y);
    c.arc(x, y, r, Math.PI, 0);
    c.quadraticCurveTo(x + r * 0.9, y + L * 0.7, x, y + L + r * 0.4);
    c.quadraticCurveTo(x - r * 0.9, y + L * 0.7, x - r, y);
  } else c.arc(x, y, r, 0, TAU);
  c.fill();
  c.fillStyle = 'rgba(255,255,255,0.95)';
  c.beginPath(); c.ellipse(x - r * 0.35, y - r * 0.4, r * 0.28, r * 0.18, -0.6, 0, TAU); c.fill();
  c.restore();
}

// ---------------------------------------------------------------- input
const pointers = new Map();
function onDown(p) {
  initAudio();
  S.lastInput = S.t;
  const x = p.x, y = p.y, ph = S.phase;
  if (ph === 'after' || ph === 'toAfter') {
    if (replayIcon && S.afterT > REPLAY_DELAY && Math.hypot(x - replayIcon.x, y - replayIcon.y) < replayIcon.R * 1.9) { startReplay(); return; }
    const si = shelfHit(x, y);
    if (si >= 0) { shelfBounce[si] = S.t; bell(PENTA[si % 8], 0.08, 0); return; }
    if (lastV && Math.hypot(x - lastV.cx, y - lastV.cy) < lastV.R * 1.15 * (lastV.hitK || 1)) { p.tgt = 'main'; p.pull = 0; mainPoke(x, y); return; }
    poke(x, y, 0, 0, true);
    return;
  }
  if ((ph === 'open' || ph === 'torn' || ph === 'stretch') && hitBottle(x, y)) {
    p.tgt = 'bottle'; p.holdNext = S.t + 0.45; squeezeGlue(); return;
  }
  if (ph === 'torn') {
    const t = nearestTear(x, y);
    if (t) fixTear(t, 'tape'); else { SFX.creak(); S.tilt += 0.02; }
    return;
  }
  if (ph === 'open') {
    if (S.open < 0.1) {
      const d = nearestDrop(x, y);
      if (d) { p.tgt = 'drop'; wipeDrop(d); return; }
    }
    if (S.stuck) { S.tugV += (x < S.cx ? -1 : 1) * 0.08 * MIN; SFX.sticky(); return; }
    S.target += 0.012; S.manualAmt += 0.012;
    crinkle(0.12);
  }
}
let lastSticky = 0;
function onDrag(p, dx, dy) {
  const d = Math.hypot(dx, dy);
  if (p.tgt === 'bottle' || p.tgt === 'drop') return;
  const ph = S.phase;
  if (ph === 'open') {
    S.lastInput = S.t;
    S.dragAcc += d;
    if (S.open < 0.06) {
      // はじめの動かし方で開く向きが決まる（たてに動かすと、さかさに開く）
      S.ax = S.ax * 0.97 + Math.abs(dx); S.ay = S.ay * 0.97 + Math.abs(dy);
      if (S.ax + S.ay > 0.05 * MIN) {
        const m = S.ay > S.ax * 1.3 ? 'rev' : 'norm';
        if (m !== S.mode) { S.mode = m; if (m === 'rev') SFX.flip(); }
      }
    }
    if (S.stuck) {
      S.tugV += dx * 3; S.tug = clamp(S.tug, -0.05 * MIN, 0.05 * MIN);
      if (S.t - lastSticky > 0.35 && d > 3) { lastSticky = S.t; SFX.sticky(); }
      return;
    }
    const add = d / (2.3 * MIN);
    // 紙は少し先までしか引っぱれない（ゆっくり続けても「のびすぎ」にはならない）
    const nt = Math.min(1.3, S.open + 0.3, S.target + add);
    if (nt > S.target) { S.manualAmt += nt - S.target; S.target = nt; }
    if (Math.random() < d * 0.02) crinkle(0.05 + Math.random() * 0.08);
  } else if (ph === 'stretch') {
    S.lastInput = S.t; S.dragAcc += d;
  } else if (ph === 'torn') {
    S.lastInput = S.t;
  } else if (ph === 'after' || ph === 'toAfter') {
    if (p.tgt === 'main') mainDrag(p, dx, dy);
    else if (d > 2) poke(p.x, p.y, dx, dy, false);
  }
}
function onUp(p) {
  if (p.tgt === 'main') mainRelease(p);
}

let lastPokeSound = 0;
function poke(x, y, dx, dy, tap) {
  let hit = null, hd = 1e9;
  for (const h of hangers) {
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
      bell(PENTA[idx], 0.13, 0);
      crinkle(0.1);
    }
  } else if (tap) {
    // そよ風
    const all = mainHang ? [mainHang, ...hangers] : hangers;
    for (const h of all) {
      const p = h.pos(); const s = p.x > x ? 1 : -1;
      h.av += s * 0.08 * (1 - clamp(Math.abs(p.x - x) / W, 0, 0.8)); h.yv += (Math.random() - 0.5) * 0.4;
    }
    setRustle(0.12); setTimeout(() => setRustle(0), 260);
  }
}
const isBallKind = () => S.kind === 'ball';
let mainTapTimes = [];
function mainPoke(x, y) {
  const h = mainHang; if (!h) return;
  const v = lastV;
  const dir = x < v.cx ? 1 : -1;
  h.av += dir * 0.12; h.yv += (y < v.cy ? 1 : -1) * 0.6 + dir * 0.3;
  mainTapTimes = mainTapTimes.filter((t) => S.t - t < 2); mainTapTimes.push(S.t);
  if (S.kind === 'turtle') {
    if (S.headIn < 0.5) { S.headTarget = 1; SFX.hide(); setTimeout(() => { S.headTarget = 0; SFX.popUp(); }, 1300); }
  } else if (S.kind === 'fish') {
    if (S.fishFlip <= 0) { S.fishFlip = 1; SFX.bubble(); addSpark(v.cx, v.cy, 4, v.R * 0.6); }
  } else if (S.kind === 'ring' || S.kind === 'arch') {
    S.spinV = (S.spinV || 0) + dir * 1.6;
  }
  if (mainTapTimes.length >= 5) { h.yv += 3 * dir; mainTapTimes.length = 0; SFX.sparkle(); }   // たくさんつつくと、くるくる
  if (isBallKind() && S.syRest !== 1) {
    // 形を変えたボールは、つつくと少しずつ戻る
    S.restoreTaps++;
    S.syV += (S.sy < 1 ? 1 : -1) * 1.2;
    if (S.restoreTaps >= 3) { S.syRest = 1; S.restoreTaps = 0; SFX.boing(); }
  }
  bell(PENTA[S.kind === 'ball' ? 2 : 4] * 0.5, 0.12, 0); crinkle(0.1);
}
function mainDrag(p, dx, dy) {
  if (!isBallKind()) { if (Math.hypot(dx, dy) > 2) { mainHang.av += clamp(dx / 18, -1, 1) * 0.04; mainHang.yv += dx * 0.01; } return; }
  p.pull += dy;
  if (p.pull > 0.04 * MIN && Math.abs(dy) >= Math.abs(dx) * 0.6) {
    // 下へひっぱる → たてにのびる（ちょうちん）
    p.stretching = true;
    S.sy = clamp(1 + (p.pull - 0.04 * MIN) / (0.45 * MIN) * 0.6, S.sy, 1.48); S.syV = 0;
    if (Math.random() < 0.15) crinkle(0.06);
  } else if (!p.stretching) {
    // なでなで: でこぼこが少しずつなおる
    const d = Math.hypot(dx, dy);
    if (S.ending === 'meh' && S.dent > 0) {
      const sp = d / Math.max(1e-3, 1 / 60) / MIN;
      S.dent = Math.max(0, S.dent - d / (1.5 * MIN) * (sp < 2.5 ? 1 : 0.3));
      if (Math.random() < 0.08) addSpark(p.x, p.y, 1, 0.02 * MIN);
      if (S.dent <= 0) { S.ending = 'normal'; markFound('normal'); SFX.sparkle(); addSpark(lastV.cx, lastV.cy, 8, lastV.R * 0.7); }
    }
    mainHang.av += clamp(dx / 18, -1, 1) * 0.02;
  }
}
function mainRelease(p) {
  if (!isBallKind()) return;
  if (p.stretching) {
    if (S.sy > 1.22) { if (S.syRest !== 1.38) { S.syRest = 1.38; S.restoreTaps = 0; markFound('lantern'); SFX.popUp(); } }
    else { S.syRest = 1; SFX.boing(); }
  } else if (p.squishing) {
    if (S.sy < 0.8) { if (S.syRest !== 0.64) { S.syRest = 0.64; S.restoreTaps = 0; markFound('pumpkin'); SFX.popUp(); } }
    else { S.syRest = 1; SFX.boing(); }
  }
}
function updateHolds(dt) {
  for (const p of pointers.values()) {
    if (p.tgt === 'bottle' && S.t >= p.holdNext && (S.phase === 'open' || S.phase === 'torn')) {
      p.holdNext += 0.4; squeezeGlue();
    }
    if (p.tgt === 'main' && isBallKind() && !p.stretching && p.moved < 0.02 * MIN && S.t - p.t0 > 0.45 && S.phase === 'after') {
      // 長押し → むぎゅっとつぶれる（かぼちゃ）
      p.squishing = true;
      S.sy = Math.max(0.58, S.sy - dt * 0.55); S.syV = 0;
      if (Math.random() < dt * 4) SFX.squish();
    }
  }
}
cv.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  try { cv.setPointerCapture(e.pointerId); } catch (_) { /* noop */ }
  const p = { x: e.clientX, y: e.clientY, t0: S.t, moved: 0, tgt: null };
  pointers.set(e.pointerId, p);
  onDown(p);
});
cv.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  e.preventDefault();
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY; p.moved += Math.hypot(dx, dy);
  onDrag(p, dx, dy);
});
const up = (e) => { const p = pointers.get(e.pointerId); if (p) { pointers.delete(e.pointerId); onUp(p); } };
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
const ROUGH = 2.6, SMOOTH_MAX = 1.9, FAST_END = 2.2;
const TO_AFTER_DUR = 3.6, REPLAY_DELAY = 16, FREEZE_DUR = 2.3;
const REVEAL = { ball: 7.5, ring: 6.5, arch: 5.5, turtle: 5.5, fish: 5.5 };

function update(dt) {
  if (!(dt > 0)) return;
  S.t += dt; S.pt += dt;
  const inst = S.dragAcc / dt / Math.max(1, MIN); S.dragAcc = 0;
  S.dsp += (inst - S.dsp) * (1 - Math.exp(-dt / 0.18));
  updateParts(dt); updateHolds(dt);
  for (let i = blobs.length - 1; i >= 0; i--) {
    const b = blobs[i]; b.t += dt;
    if (b.t >= b.dur) { blobs.splice(i, 1); b.onArrive && b.onArrive(); }
  }
  for (let i = S.drops.length - 1; i >= 0; i--) if (S.drops[i].wipe >= 0 && S.t - S.drops[i].wipe > 0.45) S.drops.splice(i, 1);
  S.squeeze = Math.max(0, S.squeeze - dt * 4);
  S.tugV += (-S.tug * 70 - S.tugV * 7) * dt; S.tug += S.tugV * dt;
  const toolOn = S.phase === 'open' || S.phase === 'stretch' || S.phase === 'torn' || S.phase === 'tearing';
  tool.a = clamp(tool.a + (toolOn ? dt / 0.5 : -dt / 0.6), 0, 1);
  const ph = S.phase;
  if (ph === 'open') updateOpen(dt);
  else if (ph === 'stretch') updateStretch(dt);
  else if (ph === 'tearing') {
    for (const t of S.tears) t.g = lerp(0, t.G, easeOut(S.pt / 0.5));
    S.tilt = 0.07 * easeOut(S.pt / 0.6);
    if (S.pt > 0.15 && !S.confDone) { S.confDone = true; for (const t of S.tears) addConfetti(t.sx || S.cx, t.sy || S.cy, 5, main.colors.map(css)); }
    if (S.pt > 0.7) { S.phase = 'torn'; S.pt = 0; S.confDone = false; }
  } else if (ph === 'torn') updateTorn(dt);
  else if (ph === 'snap') {
    S.open = lerp(S.openAtSnap, 1, easeOut(S.pt / 0.35));
    if (S.pt > 0.7) beginReveal();
  } else if (ph === 'freeze') {
    if (S.pt > FREEZE_DUR) beginReveal();
  } else if (ph === 'reveal') {
    if (S.pt > REVEAL[S.kind]) beginAfter();
  } else if (ph === 'toAfter' || ph === 'after') {
    S.afterT += dt;
    if (ph === 'toAfter' && S.pt > TO_AFTER_DUR) { S.phase = 'after'; S.pt = 0; }
    updateHangers(dt);
  } else if (ph === 'fadeout') {
    S.fade = 1 - S.pt / 0.7;
    if (S.pt > 0.7) { S.paletteIdx++; S.seed += 17; resetGame(); S.fade = 0; S.fadeIn = true; }
  }
  // 形の戻り（ばね）
  if (!anyPointer('main')) { S.syV += ((S.syRest - S.sy) * 55 - S.syV * 7) * dt; S.sy += S.syV * dt; }
  S.headIn += ((S.headTarget || 0) - S.headIn) * Math.min(1, dt * 10);
  if (S.fishFlip > 0) S.fishFlip = Math.max(0, S.fishFlip - dt / 0.9);
  if (S.spinV) { S.spin = (S.spin || 0) + S.spinV * dt; S.spinV *= Math.exp(-dt * 0.8); }
  if (S.fadeIn) { S.fade = Math.min(1, S.fade + dt / 0.8); if (S.fade >= 1) S.fadeIn = false; }
  // きらきら（大成功）
  if (S.ending === 'great' && (ph === 'reveal' || ph === 'after' || ph === 'toAfter') && lastV) {
    S.sparkT += dt;
    if (S.sparkT > 0.09) { S.sparkT = 0; const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * lastV.R * 0.95; addSpark(lastV.cx + Math.cos(a) * r, lastV.cy + Math.sin(a) * r, 1, 1); if (Math.random() < 0.08) bell(PENTA[4 + ((Math.random() * 4) | 0)] * 2, 0.02, 0); }
  }
}
function anyPointer(tgt) { for (const p of pointers.values()) if (p.tgt === tgt) return true; return false; }

function updateOpen(dt) {
  const idle = S.t - S.lastInput;
  S.modeK = clamp(S.modeK + (S.mode === 'rev' ? dt / 0.6 : -dt / 0.6), 0, 1);
  S.stuck = liveDrops() >= STUCK_N && S.open < 0.1;
  if (S.stuck) {
    S.target = S.open;
    S.rate = 0;
    setRustle(0);
    if (idle > 20) { S.dripT += dt; if (S.dripT > 2.4) { S.dripT = 0; dripOff(); } }
    return;
  }
  if (S.t - S.startT > AUTO_START && idle > 2.2) {
    if (!S.mode) S.mode = 'norm';
    const nt = Math.min(Math.max(1.02, S.target), Math.max(S.target, S.open) + AUTO_RATE * dt);
    if (nt > S.target) { S.autoAmt += nt - S.target; S.target = nt; }
  }
  if (S.sealed) S.target = Math.max(S.target, S.open + 0.2);
  // 引っぱりすぎは、手を止めると少しずつ落ち着く
  if (idle > 0.4 && S.target > 1.0) S.target = Math.max(1.0, S.target - 0.35 * dt);
  const diff = S.target - S.open;
  const step = clamp(diff * 2.2 * dt, 0, (S.sealed ? 2.5 : 1) * MAX_RATE * dt);
  S.open = Math.min(1, S.open + step);
  S.rate = lerp(S.rate || 0, step / dt, 0.2);
  if (!Number.isFinite(S.rate)) S.rate = 0;
  if (idle < 0.3 && S.open > 0.02) {
    if (S.dsp > ROUGH) S.roughT += dt; else if (S.dsp > 0.1 && S.dsp < SMOOTH_MAX) S.smoothT += dt;
  }
  // 終わりぎわに強く速く引くと、紙がきしむ（のびすぎの予告）
  const late = smooth((S.open - 0.75) / 0.15);
  if (idle < 0.25 && S.dsp > 2.2) S.over += (S.dsp - 2.0) * 0.1 * late * dt; else S.over = Math.max(0, S.over - 0.12 * dt);
  S.strain = clamp(late * (S.dsp - 2.0) / 2, 0, 1) * (idle < 0.25 ? 1 : 0);
  setRustle(Math.min(0.32, S.rate * 2.4 + S.strain * 0.05));
  if (S.rate > 0.02 && Math.random() < S.rate * 0.9) crinkle(0.04 + Math.random() * 0.06);
  if (S.strain > 0.2 && Math.random() < dt * 6 * S.strain) SFX.creak();
  if (S.open >= 0.985) meet();
}
function meet() {
  if (S.mode === 'rev') { startFreeze('ring', false); return; }
  if (S.sealed) { doSnap(gradeNow()); return; }
  S.overPeak = S.over;
  if (S.dsp > FAST_END || S.over > 0.3) { S.phase = 'stretch'; S.pt = 0; S.calm = 0; setRustle(0.1); }
  else doSnap(gradeNow());
}
function updateStretch(dt) {
  S.open = 1;
  const glue = liveDrops();
  const k = glue >= 3 ? 0.16 : glue <= 1 ? 0.4 : 0.24;
  S.over += Math.max(0, S.dsp - 0.5) * k * dt;
  S.overPeak = Math.max(S.overPeak, S.over);
  S.target = Math.max(1, S.target - 0.3 * dt);
  if (Math.random() < dt * (4 + 10 * S.over)) SFX.creak();
  setRustle(0.05 + 0.1 * Math.min(1, S.over));
  if (S.over >= 1) { setRustle(0); tearIt(); return; }
  if (S.dsp < 0.45) {
    S.calm += dt; S.over = Math.max(0, S.over - dt * 0.2);
    if (S.calm > 0.7) doSnap(S.overPeak > 0.45 ? 'meh' : gradeNow());
  } else S.calm = 0;
}
function updateTorn(dt) {
  const idle = S.t - S.lastInput;
  let all = true;
  for (const t of S.tears) { t.g += ((t.taped ? 0.008 : t.G) - t.g) * Math.min(1, dt * (t.taped ? 6 : 3)); if (!t.taped) all = false; }
  S.tilt += ((all ? 0 : 0.07) - S.tilt) * Math.min(1, dt * 2);
  if (!all && idle > 25) { const t = S.tears.find((q) => !q.taped && !q.pending); if (t) fixTear(t, 'tape'); S.lastInput = S.t - 22; }
  if (all) { S.tornDone += dt; if (S.tornDone > 0.9) doSnap('patched'); }
}
function gradeNow() {
  const manual = S.manualAmt / Math.max(1e-3, S.manualAmt + S.autoAmt);
  const rough = S.roughT / (S.roughT + S.smoothT + 0.3);
  if (rough > 0.45) return 'meh';
  if (manual > 0.6 && rough < 0.18 && S.smoothT > 2.0) return 'great';
  return 'normal';
}
function doSnap(grade) {
  S.grade = grade;
  S.ending = grade === 'patched' ? 'patched' : liveDrops() <= 1 ? 'floppy' : grade;
  S.kind = 'ball';
  S.phase = 'snap'; S.pt = 0; S.openAtSnap = S.open; pop(); setRustle(0);
}
function startFreeze(kind, viaGlue) {
  if (!kind) {
    const o = S.open;
    if (S.mode === 'rev') kind = o < 0.68 ? 'arch' : 'ring';
    else kind = o < 0.36 ? 'fish' : o < 0.68 ? 'turtle' : null;
  }
  if (!kind) { S.sealed = true; S.freezing = false; SFX.pito(); return; }   // ほとんど開いていたら、そのまま閉じる
  const v = lastV || mainView();
  S.freeze = { m: v.m, cx: v.cx, cy: v.cy, R: v.R, open: S.open, ring: (v.shape && v.shape.ring) || 0, glue: viaGlue };
  S.kind = kind; S.ending = kind;
  S.phase = 'freeze'; S.pt = 0;
  setRustle(0);
  setTimeout(() => { if (S.phase === 'freeze' && lastV) { addSpark(lastV.cx, lastV.cy, 12, lastV.R * 0.8); SFX.sparkle(); } }, 450);
  if (viaGlue) SFX.pito(); else pop();
  setTimeout(() => SFX.popUp(), 1700);
}
function beginReveal() {
  S.phase = 'reveal'; S.pt = 0;
  markFound(S.ending);
  const e = S.ending;
  if (e === 'great') { [0, 2, 4, 5, 7].forEach((n, i) => bell(PENTA[n], 0.1, i * 0.12)); [4, 5, 6, 7].forEach((n, i) => bell(PENTA[n] * 2, 0.05, 0.7 + i * 0.1)); addSpark(S.cx, S.cy, 14, S.R * 0.9); }
  else if (e === 'meh') { [2, 1, 0].forEach((n, i) => bell(PENTA[n], 0.08, i * 0.2)); SFX.boing(); }
  else if (e === 'floppy') { [0, 2, 1].forEach((n, i) => bell(PENTA[n] * 0.75, 0.08, i * 0.25)); SFX.boing(); }
  else if (e === 'patched') { [0, 2, 4, 2, 7].forEach((n, i) => bell(PENTA[n], 0.08, i * 0.13)); }
  else if (e === 'ring' || e === 'arch') { [0, 1, 2, 3, 4, 5, 6, 7].forEach((n, i) => bell(PENTA[n], 0.07, i * 0.09)); }
  else if (e === 'turtle' || e === 'fish') { [4, 2, 4, 7].forEach((n, i) => bell(PENTA[n], 0.08, i * 0.16)); }
  else [0, 2, 4, 5, 7].forEach((n, i) => bell(PENTA[n], 0.09, i * 0.14));
}
function markFound(id) {
  if (!id) return;
  if (!saved.found.includes(id)) { saved.found.push(id); S.newFound = id; S.newFoundT = S.t; SFX.discover(); }
  if (!S.extras.includes(id)) S.extras.push(id);
  saved.log.push(id); if (saved.log.length > 20) saved.log.shift();
  persist();
}

function beginAfter() {
  S.phase = 'toAfter'; S.pt = 0; S.afterT = 0;
  const v = lastV || mainView();
  S.mainFrom = { cx: v.cx, cy: v.cy, R: v.R, m: v.m, oy: kindOffsetY(S.kind) * v.R };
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
  mainHang.yaw = S.yaw; mainHang.yaw0 = S.yaw; mainHang.yv = S.kind === 'ball' ? 0.35 : 0.1;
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
  saved.rounds++; persist();
  bell(PENTA[0], 0.1, 0); bell(PENTA[4], 0.08, 0.1);
}

// ---------------------------------------------------------------- 見え方（形・向き）
function ballShape() {
  const e = S.ending;
  const sh = { ring: 0, sy: S.sy, sag: 0, dent: 0, jit: 1, tears: null };
  if (e === 'meh') { sh.dent = S.dent; sh.jit = 1 + 1.6 * S.dent; }
  else if (e === 'floppy') { sh.sag = 1 + 0.14 * Math.sin(S.t * 2.6) + 0.1 * Math.sin(S.t * 4.1); sh.jit = 1.8; }
  if (S.tears.length) sh.tears = S.tears;
  return sh;
}
function kindOffsetY(kind) { return kind === 'arch' ? 0.42 : kind === 'turtle' ? 0.32 : 0; }
function kindOpen(kind) { return kind === 'fish' ? 0.25 : kind === 'turtle' || kind === 'arch' ? 0.5 : 1; }
function kindTop(kind) { return kind === 'ring' || kind === 'arch' || kind === 'turtle' ? [0, 0, 1] : kind === 'fish' ? [-0.62, 0, 0.62] : null; }
function posePM(kind, t, twist, swing) {
  // 見せ場の向き（t: 経過秒、twist: 糸のよじれ、swing: ふりこの角度）
  const sw = swing || 0, tw = twist || 0;
  if (kind === 'ring') return mMul(mRz(sw), mMul(mRy(0.42 * Math.sin(t * 0.55) + tw), mMul(mRx(0.2 + 0.1 * Math.sin(t * 0.8)), mMul(FACE, mRy((S.spin || 0) + 0.25 * t)))));
  if (kind === 'arch') return mMul(mRz(sw), mMul(mRy(0.38 * Math.sin(t * 0.6) + tw), mMul(mRx(0.16), mMul(FACE, mRy(S.spin ? 0.15 * Math.sin(S.spin) : 0)))));
  if (kind === 'turtle') return mMul(mRz(sw), mMul(mRy(-0.3 + 0.45 * Math.sin(t * 0.45) + tw), mMul(mRx(0.4), TURTLE_MAP)));
  if (kind === 'fish') {
    const flip = S.fishFlip > 0 ? (1 - S.fishFlip) * TAU : 0;
    return mMul(mRz(sw + 0.08 * Math.sin(t * 1.3)), mMul(mRy(0.32 * Math.sin(t * 0.9) + tw + flip), FISH_MAP));
  }
  return null;
}
function viewCommon(v) {
  v.F = v.R * 4.6;
  v.bands = BANDS_K;
  v.lw = Math.max(0.7, v.R * 0.0032);
  v.shadow = 0;      // 影は別レイヤー
  v.overlay = false; // 陰影は色に織り込み済み（重ね塗りしない）
  return v;
}
function mainView() {
  const ph = S.phase;
  const Rbig = 0.385 * MIN;
  const baseCy = H / 2 + 0.035 * MIN;
  let v;
  main.latColors(S.kind === 'arch' && (ph !== 'freeze' || S.pt > 0.45));
  if (ph === 'open' || ph === 'snap' || ph === 'stretch' || ph === 'tearing' || ph === 'torn' || ph === 'fadeout') {
    const o = S.open;
    const wob = (1 - smooth(o * 4)) * (0.05 * Math.sin(S.t * 1.3));
    S.yaw = 0.62 * Math.pow(1 - o, 1.6) + wob;
    S.pitch = 0.2 + 0.03 * Math.sin(S.t * 0.8) * (1 - o);
    let R = Rbig;
    if (ph === 'snap') R *= 1 + 0.045 * Math.sin(Math.min(1, S.pt / 0.55) * Math.PI) * (1 - S.pt / 0.7);
    let cx = W / 2 - 0.5 * R * Math.sin(S.yaw) * (1 - smooth(o * 2.5)), cy = baseCy + (1 - smooth(o * 3)) * Math.sin(S.t * 1.1) * 3;
    // 引っぱりすぎ・のびすぎのふるえ
    const shake = (S.strain * 0.004 + (ph === 'stretch' ? 0.006 * Math.min(1, S.over + 0.3) : 0)) * Math.sin(S.t * 37);
    let m = rotMat(S.yaw + shake, S.pitch, S.tilt + 0.03 * Math.sin(S.t * 1.7) * (S.tilt > 0.01 ? 1 : 0));
    let ring = 0;
    if (S.modeK > 0) {
      // さかさに開く: 束が倒れて、紙が画面の面で扇のように開き、くるっと輪になっていく
      const k = S.modeK * lerp(0.3, 1, smooth(o / 0.3));
      m = mSlerp(m, mMul(mRx(0.16), FACE), k);
      ring = S.modeK * smooth((o - 0.03) / 0.55);
      cy += R * 0.8 * (1 - o) * k * smooth(o / 0.25);
      cx = lerp(cx, W / 2, k);
    }
    cx += S.tug;
    const sh = { ring, sy: 1 + (ph === 'stretch' ? 0.14 * Math.min(1, S.over) : 0) + S.strain * 0.02, sag: 0, dent: 0, jit: 1, tears: S.tears.length ? S.tears : null };
    if (liveDrops() <= 1) { sh.sag = 0.5 * smooth(o); sh.jit = 1.8; }
    if (ph === 'snap') { const b2 = ballShape(); sh.dent = b2.dent; sh.jit = b2.jit; sh.sag = b2.sag; }
    S.R = R; S.cx = cx; S.cy = cy;
    v = { cx, cy, R, m, open: o, closed: 1 - smooth((o * TAU) / (T_REL * 1.4)), shape: sh, top: ring > 0.5 ? [0, 0, 1] : null };
  } else if (ph === 'freeze') {
    const fr = S.freeze, t = S.pt, kind = S.kind;
    const u = easeInOut((t - 0.45) / 1.35);
    const shk = (1 - smooth(t / 0.45)) * 0.012 * MIN * Math.sin(t * 50);
    const R1 = kind === 'turtle' ? Rbig * 0.82 : kind === 'fish' ? Rbig * 0.92 : Rbig;
    S.R = lerp(fr.R, R1, u);
    S.cx = lerp(fr.cx, W / 2, u) + shk;
    S.cy = lerp(fr.cy, baseCy + kindOffsetY(kind) * R1, u);
    const m = mSlerp(fr.m, posePM(kind, 0), u);
    const open = lerp(fr.open, kindOpen(kind), u);
    const ring = lerp(fr.ring, kind === 'ring' || kind === 'arch' ? 1 : 0, u);
    if (kind === 'arch' && t > 0.45) main.latColors(true);
    S.deco = smooth((t - 1.5) / 0.5);
    v = { cx: S.cx, cy: S.cy, R: S.R, m, open, closed: 0, shape: { ring, sy: 1, sag: 0, dent: 0, jit: 1, tears: null }, top: kindTop(kind) };
  } else if (ph === 'reveal') {
    const t = S.pt, kind = S.kind;
    if (kind === 'ball') {
      const spin = 0.55 * (t - 1.2 * (1 - Math.exp(-t / 1.2)));   // ゆっくり回りはじめる
      S.yaw = spin;
      S.pitch = 0.2 + 0.32 * Math.sin(Math.min(1, t / REVEAL.ball) * Math.PI) * smooth(t / 1.5);
      S.R = Rbig * (1 + 0.1 * easeInOut(t / 3));
      S.cx = W / 2; S.cy = baseCy;
      v = { cx: S.cx, cy: S.cy, R: S.R, m: rotMat(S.yaw, S.pitch, 0), open: 1, closed: 0, shape: ballShape() };
    } else {
      const R1 = kind === 'turtle' ? Rbig * 0.82 : kind === 'fish' ? Rbig * 0.92 : Rbig;
      S.R = R1 * (1 + 0.06 * easeInOut(t / 2.5));
      S.cx = W / 2; S.cy = baseCy + kindOffsetY(kind) * S.R;
      S.deco = 1;
      v = { cx: S.cx, cy: S.cy, R: S.R, m: posePM(kind, t), open: kindOpen(kind), closed: 0, shape: { ring: kind === 'ring' || kind === 'arch' ? 1 : 0, sy: 1, sag: 0, dent: 0, jit: 1, tears: null }, top: kindTop(kind) };
      S.yaw = 0;
    }
  } else {
    const u = easeInOut(S.pt / TO_AFTER_DUR);
    const h = mainHang;
    const p = h.pos();
    const fr = S.mainFrom;
    const k = ph === 'after' ? 1 : u;
    const kind = S.kind;
    const R = lerp(fr.R, h.R, k);
    const oy = kindOffsetY(kind) * R;
    S.cx = lerp(fr.cx, p.x, k); S.cy = lerp(fr.cy, p.y + oy, k); S.R = R;
    let pose;
    if (kind === 'ball') { S.yaw = h.yaw; pose = rotMat(h.yaw, h.pitch, h.a); }
    else pose = posePM(kind, S.t, clamp((h.yaw - h.yaw0) * 0.4, -0.5, 0.5), h.a);
    const m = ph === 'after' ? pose : mSlerp(fr.m, pose, k);
    S.deco = 1;
    v = { cx: S.cx, cy: S.cy, R, m, open: kind === 'ball' ? 1 : kindOpen(kind), closed: 0,
      shape: kind === 'ball' ? ballShape() : { ring: kind === 'ring' || kind === 'arch' ? 1 : 0, sy: 1, sag: 0, dent: 0, jit: 1, tears: null }, top: kindTop(kind) };
  }
  v.kind = S.kind;
  v.hitK = S.kind === 'turtle' ? 1.2 : 1;
  return viewCommon(v);
}

// ---------------------------------------------------------------- かざり（かめ・さかな・かぼちゃ・ちょうちん）
function pl(v, x, y, z) { return projLocal(v, v.m, x * v.R, y * v.R, z * v.R); }
function capsule(c, x0, y0, x1, y1, w, fill, edge) {
  c.lineCap = 'round';
  c.strokeStyle = edge; c.lineWidth = w + Math.max(1.5, w * 0.16);
  c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
  c.strokeStyle = fill; c.lineWidth = w;
  c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
}
const SKIN = '#a8d68a', SKIN_E = '#6f9f5c';
function drawTurtle(c, v, layer, a, t) {
  if (a <= 0.01) return;
  const R = v.R;
  c.save(); c.globalAlpha = Math.min(1, a * 1.5);
  const s = a;   // ぴょこっと出てくる
  const parts = [];
  const legs = [[0.52, 0.5, 0], [-0.52, 0.5, 1.6], [0.52, -0.5, 3.1], [-0.52, -0.5, 4.7]];
  for (const L of legs) {
    const ph = t * 3.2 + L[2];
    const p0 = pl(v, L[0] * 0.92, L[1], 0.08);
    const p1 = pl(v, L[0] * (1 + 0.16 * s), L[1] * 1.05 + 0.15 * Math.sin(ph) * s, -0.15 * s - 0.03);
    parts.push({ z: p0.z, draw: () => capsule(c, p0.x, p0.y, p1.x, p1.y, R * 0.23 * s, SKIN, SKIN_E) });
  }
  // しっぽ
  const t0 = pl(v, 0, -0.95, 0.1), t1 = pl(v, 0, -0.95 - 0.2 * s, 0.03 + 0.04 * Math.sin(t * 5));
  parts.push({ z: t0.z, draw: () => capsule(c, t0.x, t0.y, t1.x, t1.y, R * 0.08 * s, SKIN, SKIN_E) });
  // あたま
  const hin = S.headIn;
  const n0 = pl(v, 0, 0.88, 0.14);
  const hp = pl(v, 0, 0.98 + (0.24 - 0.32 * hin) * s, 0.24 - 0.06 * hin + 0.03 * Math.sin(t * 1.3));
  parts.push({ z: hp.z + R * 0.05, draw: () => {
    const hr = R * 0.2 * s * (1 - 0.35 * hin);
    capsule(c, n0.x, n0.y, hp.x, hp.y, hr * 1.1, SKIN, SKIN_E);
    c.fillStyle = SKIN_E; c.beginPath(); c.arc(hp.x, hp.y, hr + Math.max(0.75, hr * 0.08), 0, TAU); c.fill();
    c.fillStyle = SKIN; c.beginPath(); c.arc(hp.x, hp.y, hr, 0, TAU); c.fill();
    if (hin < 0.6) {
      // かお（こちらを見る）
      const dir = hp.x >= n0.x ? 1 : -1;
      const fx = hp.x + dir * hr * 0.18, fy = hp.y + hr * 0.05;
      const blink = (t % 3.7) < 0.12 ? 0.15 : 1;
      for (const ex of [-0.34, 0.34]) {
        c.fillStyle = '#3a2e28'; c.beginPath(); c.ellipse(fx + ex * hr, fy - hr * 0.12, hr * 0.13, hr * 0.16 * blink, 0, 0, TAU); c.fill();
        if (blink > 0.5) { c.fillStyle = '#fff'; c.beginPath(); c.arc(fx + ex * hr - hr * 0.04, fy - hr * 0.18, hr * 0.05, 0, TAU); c.fill(); }
      }
      c.fillStyle = 'rgba(245,140,150,0.55)';
      for (const ex of [-0.6, 0.6]) { c.beginPath(); c.ellipse(fx + ex * hr, fy + hr * 0.18, hr * 0.15, hr * 0.09, 0, 0, TAU); c.fill(); }
      c.strokeStyle = '#3a2e28'; c.lineWidth = Math.max(1, hr * 0.07); c.lineCap = 'round';
      c.beginPath(); c.arc(fx, fy + hr * 0.12, hr * 0.2, 0.2 * Math.PI, 0.8 * Math.PI); c.stroke();
    }
  } });
  for (const p of parts) if ((layer === 'back') === (p.z < 0)) p.draw();
  c.restore();
}
function drawFish(c, v, layer, a, t) {
  if (a <= 0.01) return;
  const R = v.R;
  c.save(); c.globalAlpha = Math.min(1, a * 1.5);
  const sh = main.shades[0];
  if (layer === 'back') {
    // しっぽ（ひらひら）
    const b0 = pl(v, 0, -0.9, 0);
    const w = Math.sin(t * 5) * 0.12;
    const up = pl(v, -0.48 * a, -1.42 - w, 0.05), dn = pl(v, 0.48 * a, -1.42 + w, 0.05), mid = pl(v, 0, -1.22, 0.02);
    c.fillStyle = sh[Math.round(NL * 0.62)];
    c.strokeStyle = sh[Math.round(NL * 0.35)]; c.lineWidth = Math.max(1, R * 0.008);
    c.beginPath(); c.moveTo(b0.x, b0.y); c.quadraticCurveTo((b0.x + up.x) / 2, up.y, up.x, up.y);
    c.quadraticCurveTo(mid.x, mid.y, dn.x, dn.y); c.quadraticCurveTo((b0.x + dn.x) / 2, dn.y, b0.x, b0.y); c.fill(); c.stroke();
    // せびれ
    const f0 = pl(v, -0.66, 0.2, 0.62), f1 = pl(v, -0.86 * (0.6 + 0.4 * a), -0.05, 0.6), f2 = pl(v, -0.62, -0.3, 0.6);
    c.beginPath(); c.moveTo(f0.x, f0.y); c.quadraticCurveTo(f1.x, f1.y - R * 0.05, f2.x, f2.y); c.closePath(); c.fill(); c.stroke();
  } else {
    // め・くち
    const e = pl(v, -0.17, 0.6, 0.78);
    if (e.z > 0) {
      const er = R * 0.11 * a;
      c.fillStyle = '#fff'; c.strokeStyle = 'rgba(60,46,40,0.5)'; c.lineWidth = Math.max(1, er * 0.08);
      c.beginPath(); c.arc(e.x, e.y, er, 0, TAU); c.fill(); c.stroke();
      const blink = (t % 4.1) < 0.12 ? 0.2 : 1;
      c.fillStyle = '#3a2e28'; c.beginPath(); c.ellipse(e.x + er * 0.15, e.y, er * 0.55, er * 0.6 * blink, 0, 0, TAU); c.fill();
      if (blink > 0.5) { c.fillStyle = '#fff'; c.beginPath(); c.arc(e.x, e.y - er * 0.25, er * 0.2, 0, TAU); c.fill(); }
      const mo = pl(v, 0.05, 0.93, 0.3);
      c.strokeStyle = '#3a2e28'; c.lineWidth = Math.max(1, R * 0.012);
      c.beginPath(); c.arc(mo.x, mo.y, R * 0.04, -0.6, 0.9); c.stroke();
      c.fillStyle = 'rgba(245,140,150,0.5)';
      c.beginPath(); c.ellipse(e.x - er * 0.2, e.y + er * 1.5, er * 0.5, er * 0.28, 0, 0, TAU); c.fill();
    }
  }
  c.restore();
}
function drawPumpkin(c, v, a) {
  if (a <= 0.01) return;
  const tp = topPoint(v), R = v.R;
  const ux = tp.ux, uy = tp.uy; const nn = Math.hypot(ux, uy) || 1; const dx = ux / nn, dy = uy / nn;
  c.save(); c.globalAlpha = a;
  const L = R * 0.16 * a;
  capsule(c, tp.x - dx * R * 0.02, tp.y - dy * R * 0.02, tp.x + dx * L, tp.y + dy * L, R * 0.07, '#8a9a4e', '#5e6b33');
  // はっぱ
  c.fillStyle = '#8cc56b'; c.strokeStyle = '#5f9a48'; c.lineWidth = Math.max(1, R * 0.01);
  const lx = tp.x + dx * L * 0.6 + dy * R * 0.1, ly = tp.y + dy * L * 0.6 - dx * R * 0.1;
  c.beginPath(); c.ellipse(lx, ly, R * 0.13 * a, R * 0.06 * a, Math.atan2(dy, dx) + 1.2, 0, TAU); c.fill(); c.stroke();
  c.restore();
}
function drawLantern(c, v, a, layer) {
  if (a <= 0.01) return;
  const R = v.R, sh = v.shape;
  const ytop = profilePoint(HALF_PI, sh)[1], ybot = profilePoint(-HALF_PI, sh)[1];
  if (layer === 'glow') {
    c.save(); c.globalCompositeOperation = 'lighter';
    const g = c.createRadialGradient(v.cx, v.cy, 0, v.cx, v.cy, R * 1.5);
    g.addColorStop(0, 'rgba(255,200,120,' + (0.22 * a).toFixed(3) + ')'); g.addColorStop(1, 'rgba(255,200,120,0)');
    c.fillStyle = g; c.beginPath(); c.arc(v.cx, v.cy, R * 1.5, 0, TAU); c.fill();
    c.restore();
    return;
  }
  c.save(); c.globalAlpha = a;
  // 上下のふた（円柱の輪を 3D で投影）
  const ring = (yy, rr) => {
    const pts = [];
    for (let i = 0; i < 20; i++) { const an = (i / 20) * TAU; const q = pl(v, rr * Math.cos(an), yy, rr * Math.sin(an)); pts.push(q.x, q.y); }
    return pts;
  };
  const poly = (pts) => { c.beginPath(); c.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.closePath(); };
  for (const [yy, dir] of [[ytop * 0.96, 1], [ybot * 0.96, -1]]) {
    const a1 = ring(yy, 0.34), a2 = ring(yy + dir * 0.09, 0.3);
    // 側面
    c.fillStyle = '#7a4532';
    c.beginPath();
    for (let i = 0; i < 20; i++) { const j = i * 2; if (i === 0) c.moveTo(a1[j], a1[j + 1]); else c.lineTo(a1[j], a1[j + 1]); }
    for (let i = 19; i >= 0; i--) { const j = i * 2; c.lineTo(a2[j], a2[j + 1]); }
    c.closePath(); c.fill();
    poly(a1); c.fill();
    c.fillStyle = '#5e3324'; poly(a2); c.fill();
    c.strokeStyle = '#e8c06a'; c.lineWidth = Math.max(1, R * 0.014);
    poly(a1); c.stroke();
  }
  // あかり
  const g = c.createRadialGradient(v.cx, v.cy, 0, v.cx, v.cy, R * 0.9);
  g.addColorStop(0, 'rgba(255,236,180,' + (0.35 * a).toFixed(3) + ')'); g.addColorStop(1, 'rgba(255,236,180,0)');
  c.globalCompositeOperation = 'lighter';
  c.fillStyle = g; c.beginPath(); c.arc(v.cx, v.cy, R * 0.9, 0, TAU); c.fill();
  c.restore();
}

// ---------------------------------------------------------------- 本体を描く（かざりつき）
function drawMainObject(c, v, sc) {
  const kind = v.kind, t = S.t;
  const deco = S.deco;
  const lanA = kind === 'ball' ? smooth((S.sy - 1.15) / 0.15) : 0;
  const pumA = kind === 'ball' ? smooth((0.86 - S.sy) / 0.14) : 0;
  if (lanA > 0) drawLantern(c, v, lanA, 'glow');
  if (S.ending === 'great' && kind === 'ball' && S.phase !== 'open' && S.phase !== 'snap') {
    // 大成功: ふんわりした後光
    const ga = 0.6 + 0.4 * Math.sin(t * 2);
    const g = c.createRadialGradient(v.cx, v.cy, v.R * 0.8, v.cx, v.cy, v.R * 1.35);
    g.addColorStop(0, 'rgba(255,240,190,' + (0.45 * ga).toFixed(3) + ')'); g.addColorStop(1, 'rgba(255,240,190,0)');
    c.fillStyle = g; c.beginPath(); c.arc(v.cx, v.cy, v.R * 1.35, 0, TAU); c.fill();
  }
  if (kind === 'turtle') drawTurtle(c, v, 'back', deco, t);
  if (kind === 'fish') drawFish(c, v, 'back', deco, t);
  const bb = renderBall(c, main, v);
  if (sc && !DBG.noShadow) drawSoftShadow(sc, bb.minX, bb.maxX, bb.minY, bb.maxY, v.R, 1);
  if (S.tears.length) { updateTearScreen(main, v); drawTapes(c, main, v, S.tears); }
  if (kind === 'turtle') drawTurtle(c, v, 'front', deco, t);
  if (kind === 'fish') drawFish(c, v, 'front', deco, t);
  if (pumA > 0) drawPumpkin(c, v, pumA);
  if (lanA > 0) drawLantern(c, v, lanA, 'caps');
  return bb;
}

// ---------------------------------------------------------------- ヒント（文字なし）
function ghostFinger(x, y, a, press) {
  const rr = MIN * 0.036 * (1 - 0.14 * press);
  const sg = ctx.createRadialGradient(x + 3, y + 5, 0, x + 3, y + 5, rr * 1.7);
  sg.addColorStop(0, 'rgba(80,56,36,' + (0.28 * a).toFixed(3) + ')');
  sg.addColorStop(1, 'rgba(80,56,36,0)');
  ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(x + 3, y + 5, rr * 1.7, 0, TAU); ctx.fill();
  const g = ctx.createRadialGradient(x - rr * 0.25, y - rr * 0.3, 0, x, y, rr);
  g.addColorStop(0, 'rgba(255,255,255,' + (0.97 * a).toFixed(3) + ')');
  g.addColorStop(0.8, 'rgba(255,250,244,' + (0.9 * a).toFixed(3) + ')');
  g.addColorStop(1, 'rgba(240,226,212,' + (0.85 * a).toFixed(3) + ')');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rr, 0, TAU); ctx.fill();
}
function tapHint(x, y, show) {
  if (show <= 0.01) return;
  const cyc = (S.t % 1.6) / 1.6;
  const press = cyc > 0.35 && cyc < 0.55 ? 1 : 0;
  const a = show * smooth(cyc / 0.15) * (1 - smooth((cyc - 0.8) / 0.2));
  const lift = (1 - smooth((cyc - 0.1) / 0.25)) * MIN * 0.03;
  ghostFinger(x + MIN * 0.012, y - lift + MIN * 0.012, a, press);
  if (cyc > 0.45) {
    const u = (cyc - 0.45) / 0.55;
    ctx.strokeStyle = 'rgba(255,255,255,' + (0.7 * (1 - u) * show).toFixed(3) + ')';
    ctx.lineWidth = MIN * 0.006;
    ctx.beginPath(); ctx.arc(x, y, MIN * (0.02 + 0.05 * u), 0, TAU); ctx.stroke();
  }
}
function drawHint(v) {
  const idle = S.t - S.lastInput;
  if (S.phase === 'torn') {
    const t = S.tears.find((q) => !q.taped && !q.pending);
    if (t && t.sx != null) tapHint(t.sx, t.sy, smooth((idle - 2.5) / 0.8));
    return;
  }
  if (S.phase !== 'open') return;
  if (S.stuck) {
    let d = null; for (const q of S.drops) if (q.wipe < 0) d = q;
    if (d) { const p = dropPos(v, d.slot); tapHint(p.x, p.y, smooth((idle - 2.5) / 0.8)); }
    return;
  }
  // 「両はしを持って広げる」ゴーストの指
  const show = smooth((idle - 1.4) / 0.8) * (1 - smooth((S.open - 0.35) / 0.15)) * (1 - S.modeK);
  if (show <= 0.01) return;
  const m = v.m;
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
    ghostFinger(x, y, a, cyc > 0.12 && cyc < 0.8 ? 1 : 0);
    if (mv > 0.05) {
      ctx.strokeStyle = 'rgba(255,255,255,' + (0.55 * a).toFixed(3) + ')';
      ctx.lineWidth = r0 * 0.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x - dir * dist * 0.9, y); ctx.lineTo(x - dir * r0 * 0.6, y); ctx.stroke();
    }
  }
}

// ---------------------------------------------------------------- のりボトル・のりの粒を描く
function drawBottle() {
  const a = tool.a;
  if (a <= 0.01) return;
  const s = tool.s, sq = S.squeeze;
  // まだ使っていないときは、ときどき小さくゆれて気づかせる
  const nudge = !S.glueUsed && S.phase === 'open' && S.t > 6 ? Math.sin(S.t * 14) * 0.05 * smooth(1 - Math.abs(((S.t % 7) - 1) / 0.5)) : 0;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.translate(tool.x, tool.y + s * 0.5);
  // かげ
  const g0 = ctx.createRadialGradient(s * 0.06, 0, 0, s * 0.06, 0, s * 0.4);
  g0.addColorStop(0, 'rgba(84,58,36,0.25)'); g0.addColorStop(1, 'rgba(84,58,36,0)');
  ctx.fillStyle = g0; ctx.beginPath(); ctx.ellipse(s * 0.06, 0, s * 0.4, s * 0.1, 0, 0, TAU); ctx.fill();
  ctx.rotate(nudge);
  ctx.scale(1 + 0.1 * sq, 1 - 0.12 * sq);
  ctx.translate(0, -s * 0.5);
  const bw = s * 0.27;
  // からだ
  const g = ctx.createLinearGradient(-bw, 0, bw, 0);
  g.addColorStop(0, '#e9e4dc'); g.addColorStop(0.35, '#ffffff'); g.addColorStop(1, '#d8d1c6');
  ctx.fillStyle = g; ctx.strokeStyle = 'rgba(120,100,80,0.45)'; ctx.lineWidth = Math.max(1, s * 0.012);
  ctx.beginPath();
  ctx.moveTo(-bw, s * 0.45); ctx.lineTo(-bw, -s * 0.06);
  ctx.quadraticCurveTo(-bw, -s * 0.16, -s * 0.11, -s * 0.2); ctx.lineTo(s * 0.11, -s * 0.2);
  ctx.quadraticCurveTo(bw, -s * 0.16, bw, -s * 0.06); ctx.lineTo(bw, s * 0.45);
  ctx.quadraticCurveTo(bw, s * 0.5, bw - s * 0.05, s * 0.5); ctx.lineTo(-bw + s * 0.05, s * 0.5);
  ctx.quadraticCurveTo(-bw, s * 0.5, -bw, s * 0.45); ctx.closePath(); ctx.fill(); ctx.stroke();
  // ラベル（しずくの絵）
  ctx.fillStyle = '#ffb36b'; ctx.fillRect(-bw, s * 0.06, bw * 2, s * 0.24);
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath(); ctx.moveTo(0, s * 0.09); ctx.quadraticCurveTo(s * 0.07, s * 0.18, 0, s * 0.26); ctx.quadraticCurveTo(-s * 0.07, s * 0.18, 0, s * 0.09); ctx.fill();
  // ぼうし
  const g2 = ctx.createLinearGradient(-s * 0.11, 0, s * 0.11, 0);
  g2.addColorStop(0, '#f2884b'); g2.addColorStop(0.4, '#ffa86a'); g2.addColorStop(1, '#dc6f35');
  ctx.fillStyle = g2;
  ctx.beginPath(); ctx.moveTo(-s * 0.12, -s * 0.19); ctx.lineTo(-s * 0.025, -s * 0.48); ctx.quadraticCurveTo(0, -s * 0.52, s * 0.025, -s * 0.48); ctx.lineTo(s * 0.12, -s * 0.19); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(150,70,30,0.4)'; ctx.stroke();
  // 先にのりが少し
  if (sq > 0.2) drawGlueDrop(ctx, 0, -s * 0.53, s * 0.03 * sq, 1, 0);
  ctx.restore();
}
function drawDrops(v) {
  const fadeOpen = 1 - smooth((S.open - 0.06) / 0.05);
  if (fadeOpen <= 0.01 && S.phase === 'open') return;
  if (S.phase !== 'open') return;
  const n = liveDrops();
  const big = n >= STUCK_N;
  for (const d of S.drops) {
    if (d.born > S.t) continue;
    const p = dropPos(v, d.slot);
    let a = fadeOpen, sc = Math.min(1, (S.t - d.born) / 0.2);
    if (d.wipe >= 0) {
      const u = (S.t - d.wipe) / 0.45;
      a *= 1 - smooth(u); sc *= 1 - 0.5 * u;
      // ふきん
      const cr = MIN * 0.03;
      ctx.save(); ctx.globalAlpha = (1 - smooth((u - 0.6) / 0.4)) * 0.95;
      ctx.translate(p.x + Math.sin(u * 18) * cr * 0.6, p.y - cr * 0.2); ctx.rotate(Math.sin(u * 18) * 0.4);
      ctx.fillStyle = '#fbd3dc'; ctx.strokeStyle = 'rgba(200,120,140,0.6)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(-cr, -cr * 0.7); ctx.quadraticCurveTo(0, -cr, cr, -cr * 0.7); ctx.lineTo(cr * 0.9, cr * 0.7); ctx.quadraticCurveTo(0, cr, -cr * 0.9, cr * 0.7); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    const r = MIN * (big ? 0.019 : 0.011 + 0.0015 * n) * sc;
    const drip = big ? 0.6 + 0.3 * Math.sin(S.t * 1.7 + d.slot) : 0;
    drawGlueDrop(ctx, p.x, p.y, r, a, drip);
  }
}
function drawBlobs() {
  for (const b of blobs) {
    const u = clamp(b.t / b.dur, 0, 1);
    const x = lerp(b.x0, b.x1, u), y = lerp(b.y0, b.y1, u) - Math.sin(u * Math.PI) * MIN * 0.12;
    drawGlueDrop(ctx, x, y, MIN * 0.013, 1, 0);
  }
}

// ---------------------------------------------------------------- コレクションの棚（見つけた結末）
const shelfIcons = {};
const shelfBounce = {};
let shelfSlots = [];
function layoutShelf() {
  const n = ENDINGS.length, r = 0.021 * MIN;
  const x0 = 0.02 * MIN, x1 = W / 2 - 0.1 * MIN;
  const sp = clamp((x1 - x0) / n, 0.046 * MIN, 0.056 * MIN);
  const cols = Math.max(1, Math.floor((x1 - x0) / sp));
  const rows = Math.ceil(n / cols);
  shelfSlots = [];
  for (let i = 0; i < n; i++) {
    const col = i % cols, row = Math.floor(i / cols);
    shelfSlots.push({ x: x0 + sp / 2 + col * sp, y: H - 0.04 * MIN - (rows - 1 - row) * sp, r });
  }
}
function shelfHit(x, y) {
  if (S.afterT < 2) return -1;
  for (let i = 0; i < shelfSlots.length; i++) { const s = shelfSlots[i]; if (Math.hypot(x - s.x, y - s.y) < s.r * 1.3 && saved.found.includes(ENDINGS[i])) return i; }
  return -1;
}
function iconFor(id) {
  const r = 0.021 * MIN;
  const key = id + ':' + Math.round(r * DPR);
  if (shelfIcons[key]) return shelfIcons[key];
  const size = Math.ceil(r * 2.6 * DPR);
  const c = document.createElement('canvas'); c.width = c.height = size;
  const cc = c.getContext('2d'); cc.setTransform(DPR, 0, 0, DPR, 0, 0);
  const b = new Ball({ N: 28, seed: 9, colors: PALETTES[0] });
  const half = size / 2 / DPR;
  const kind = ['fish', 'turtle', 'arch', 'ring'].includes(id) ? id : 'ball';
  const v = { cx: half, cy: half, R: r, F: r * 5, open: kindOpen(kind), closed: 0, bands: 1, lw: 0.6, shadow: 0, kind, dpr: DPR,
    shape: { ring: kind === 'ring' || kind === 'arch' ? 1 : 0, sy: id === 'pumpkin' ? 0.64 : id === 'lantern' ? 1.38 : 1, sag: id === 'floppy' ? 1.1 : 0, dent: id === 'meh' ? 1 : 0, jit: id === 'meh' ? 2.5 : 1, tears: null } };
  if (kind === 'ball') v.m = rotMat(0.3, 0.2, 0);
  else { v.m = posePM(kind, 0.8); v.cy += kindOffsetY(kind) * r * 0.8; v.top = kindTop(kind); if (kind === 'turtle' || kind === 'fish') { v.R = r * 0.72; v.F = v.R * 5; } }
  b.latColors(kind === 'arch');
  const save = main; main = b;
  const st = { sy: S.sy, headIn: S.headIn, fishFlip: S.fishFlip, spin: S.spin };
  S.sy = v.shape.sy; S.headIn = 0; S.fishFlip = 0; S.spin = 0;
  try {
    renderBall(cc, b, v);
    if (kind === 'turtle') { drawTurtle(cc, v, 'back', 1, 0.5); renderBall(cc, b, v); drawTurtle(cc, v, 'front', 1, 0.5); }
    if (kind === 'fish') { drawFish(cc, v, 'back', 1, 0.5); renderBall(cc, b, v); drawFish(cc, v, 'front', 1, 0.5); }
    if (id === 'pumpkin') drawPumpkin(cc, v, 1);
    if (id === 'lantern') drawLantern(cc, v, 1, 'caps');
    if (id === 'patched') {
      cc.fillStyle = TAPE_COLS[0]; cc.save(); cc.translate(half + r * 0.1, half); cc.rotate(-0.4); cc.fillRect(-r * 0.4, -r * 0.13, r * 0.8, r * 0.26); cc.restore();
    }
    if (id === 'great') {
      cc.fillStyle = 'rgba(255,248,214,0.95)';
      for (const [sx, sy2, ss] of [[0.55, -0.55, 0.32], [-0.5, 0.35, 0.22]]) {
        const x = half + sx * r, y = half + sy2 * r, s = ss * r;
        cc.beginPath(); cc.moveTo(x, y - s); cc.quadraticCurveTo(x, y, x + s, y); cc.quadraticCurveTo(x, y, x, y + s); cc.quadraticCurveTo(x, y, x - s, y); cc.quadraticCurveTo(x, y, x, y - s); cc.fill();
      }
    }
  } finally { main = save; Object.assign(S, st); }
  shelfIcons[key] = { cv: c, size: size / DPR };
  return shelfIcons[key];
}
function drawShelf() {
  const a = smooth((S.afterT - 2) / 1.2);
  if (a <= 0.01) return;
  ctx.save();
  for (let i = 0; i < ENDINGS.length; i++) {
    const id = ENDINGS[i], s = shelfSlots[i];
    if (!s) continue;
    const got = saved.found.includes(id);
    ctx.globalAlpha = a;
    // 台座
    ctx.fillStyle = got ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.22)';
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r * 1.18, 0, TAU); ctx.fill();
    if (!got) {
      ctx.strokeStyle = 'rgba(140,116,90,0.35)'; ctx.lineWidth = 1.5; ctx.setLineDash([3, 4]);
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r * 0.8, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
      continue;
    }
    const ic = iconFor(id);
    const isNew = S.newFound === id && S.t - S.newFoundT < 6;
    const bt = S.t - (shelfBounce[i] || -100);
    let sc = 1 + (bt < 0.6 ? 0.25 * Math.sin(bt / 0.6 * Math.PI) : 0);
    if (isNew) sc *= 1 + 0.18 * Math.abs(Math.sin(S.t * 4));
    const cur = S.extras.includes(id);
    if (cur) { ctx.fillStyle = 'rgba(255,236,170,0.55)'; ctx.beginPath(); ctx.arc(s.x, s.y, s.r * 1.3, 0, TAU); ctx.fill(); }
    ctx.drawImage(ic.cv, s.x - ic.size / 2 * sc, s.y - ic.size / 2 * sc, ic.size * sc, ic.size * sc);
    if (isNew && Math.random() < 0.1) addSpark(s.x, s.y, 1, s.r);
  }
  ctx.restore();
}

// ---------------------------------------------------------------- render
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
  lastV = v;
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
    if (k > 0) drawString(mainHang.px, mainHang.pivotY(), tp.x, tp.y, k);
    drawMainObject(ctx, v, sctx);
    if (k < 1 && S.kind === 'ball') drawLoop(ctx, v, 1 - k);
  } else {
    drawMainObject(ctx, v, sctx);
    if (ph !== 'freeze' && (S.kind === 'ball' || ph === 'open')) drawLoop(ctx, v, 1);
    drawDrops(v);
    drawHint(v);
  }
  drawBottle();
  drawBlobs();
  drawParts(ctx);
  if (ph === 'after' || ph === 'toAfter') drawShelf();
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
      if (draw) { delete v.m; renderBall(ctx, probe, v); }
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
  if (S.phase === 'snap' || S.phase === 'freeze' || (S.phase === 'reveal' && S.pt < 2.5)) { adapt.list.length = 0; adapt.acc = 0; return; }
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
  S, perf, stats, DBG, saved, ENDINGS,
  get quality() { return { dpr: DPR, bands: BANDS_K, tier: tierName, N: main.N, benchCost: perf.benchCost }; },
  get tool() { return { x: tool.x, y: tool.y, s: tool.s, a: tool.a }; },
  get view() { return lastV && { cx: lastV.cx, cy: lastV.cy, R: lastV.R }; },
  dropPos(slot) { return dropPos(lastV, slot); },
  tears() { return S.tears.map((t) => ({ x: t.sx, y: t.sy, taped: t.taped })); },
  shelf() { return shelfSlots.map((s, i) => ({ id: ENDINGS[i], x: s.x, y: s.y, got: saved.found.includes(ENDINGS[i]) })); },
  setOpen(v) { S.open = v; S.target = v; },
  // 描画せずに時間だけ進める（タイムライン確認用）。転機に入った時刻を返す
  simulate(sec, dragPerSec, dir) {
    let tSnap = null; const n = Math.round(sec * 60);
    const fake = { x: W / 2, y: H / 2, tgt: null, moved: 0 };
    for (let i = 0; i < n; i++) {
      if (dragPerSec) onDrag(fake, dir === 'v' ? 0 : dragPerSec / 60, dir === 'v' ? dragPerSec / 60 : 0);
      update(1 / 60);
      if (tSnap == null && S.phase !== 'open') tSnap = S.t;
    }
    return { tSnap, phase: S.phase, open: S.open, ending: S.ending, kind: S.kind };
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
  resetSave() { saved.found.length = 0; saved.log.length = 0; saved.rounds = 0; persist(); },
  skipTo(ph) {
    if (ph === 'reveal') { S.open = 1; S.ending = S.ending || 'normal'; S.phase = 'reveal'; S.pt = 0; }
    if (ph === 'after') { S.open = 1; S.ending = S.ending || 'normal'; S.phase = 'reveal'; S.pt = 0; lastV = mainView(); beginAfter(); }
  },
};
})();
