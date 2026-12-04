/* f79 昇降床プール — plain Canvas 2D only (no external images / fonts / libraries)
 *
 * Rendering is a hybrid:
 *  - a low-resolution per-pixel "ray traced" water body (refraction through a rippling
 *    surface, absorption by path length, Fresnel reflection of the hall, real-time caustics,
 *    sunlight through the windows, a tap ripple simulation),
 *  - composited between crisp pre-rendered vector layers (hall, windows, deck, gutters, ladder),
 *  - plus light shafts, dust motes, a floating ball and a hint ring drawn every frame.
 */
(() => {
'use strict';

const TAU = Math.PI * 2;
const QS = new URLSearchParams(location.search);
const DEBUG = QS.has('debug');
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0; let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const s2l = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
function mk(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, w | 0); c.height = Math.max(1, h | 0); return c; }

// =====================================================================================
// World (metres).  x → right, y → up, z → away from the viewer.  Water surface is y = 0.
// =====================================================================================
const PX0 = -11, PX1 = 9, PZ0 = 0, PZ1 = 10;       // pool interior
const GUT = 0.34, DECK_Y = 0.03;                   // overflow grating width, deck height
const WALL_Z = 13.6, RWALL_X = 13.2, CEIL_Y = 8.6;  // hall
const WIN_Y0 = 1.0, WIN_Y1 = 6.9, TRANSOM_Y = 3.95;
const COL_P = 6.8, COL_W = 0.56, COL_OFF = 1.3, MUL_W = 0.075;
const D_DEEP = 2.0, D_KIDS = 0.42;                 // movable-floor depth: start → kids
const N_W = 1.333, ETA = 1 / N_W;
const LADDER_X = 4.6, LADDER_HW = 0.27;
const LANE0 = 1.25, LANE_P = 2.5, LANE_HW = 0.125;
const WX0 = -36, WX1 = 36;                         // far-wall texture span
const LX = PX1 - PX0;
// movable floor: depth below the deck at the left (x=PX0) and right (x=PX1) jack.  Stops on a grid.
const LEVELS = [0.025, 0.42, 0.815, 1.21, 1.605, 2.0, 2.395, 2.79];
const F_TOP = LEVELS[0], F_BOT = LEVELS[LEVELS.length - 1];
const F_RAMP = -0.75;       // while tilting up, the leading (right) end may lift out of the pool: a slide
const GUT_RATE = 0.15;      // what the overflow gutter swallows (m of pool depth / s)
const HOSE_RATE = 0.085;    // per strength unit
const DRAIN_RATE = 0.11;
const DRX = -1.7, DRZ = 5.2, DR_R = 0.3;           // drain in the floor
const REACH = 0.5;                                 // the hook pole reaches this far below the deck

const SUN = (() => { const v = [0.30, -0.46, -0.84]; const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; })();
const KY = -SUN[1] / -SUN[2];   // wall height gained per metre walked toward the far wall
const KX = SUN[0] / -SUN[1];    // x shift per metre of height
const SW = (() => { const hx = SUN[0] * ETA, hz = SUN[2] * ETA; return [hx, -Math.sqrt(1 - hx * hx - hz * hz), hz]; })();
const GX = SW[0] / -SW[1], GZ = SW[2] / -SW[1]; // horizontal travel per metre of depth (in water)
const GAX = SUN[0] / -SUN[1], GAZ = SUN[2] / -SUN[1]; // same, in air

// window opening (analytic, 0/1)
function winFn(wx, wy) {
  if (wy < WIN_Y0 || wy > WIN_Y1) return 0;
  if (Math.abs(wy - TRANSOM_Y) < 0.06) return 0;
  let u = (wx - COL_OFF) / COL_P; u = (u - Math.floor(u)) * COL_P;
  if (u < COL_W / 2 || u > COL_P - COL_W / 2) return 0;
  const mp = COL_P / 4;
  let m = (wx - COL_OFF) / mp; m = (m - Math.floor(m)) * mp;
  if (m < MUL_W / 2 || m > mp - MUL_W / 2) return 0;
  return 1;
}

// =====================================================================================
// Canvas / camera
// =====================================================================================
const cv = document.getElementById('c');
const ctx = cv.getContext('2d');
let W = 0, H = 0, DPR = 1;
const cam = { x: -1.2, y: 3.2, z: -4.0, pitch: 0.47, f: 700, cx: 0, cy: 0, sp: 0, cp: 1 };

function setupCamera() {
  const land = W >= H * 1.05;
  cam.x = land ? -1.0 : 0.8;
  cam.y = land ? 3.3 : 3.9;
  cam.z = land ? -2.2 : -1.6;
  cam.pitch = land ? 0.55 : 0.62;
  cam.f = land ? Math.min(W / (2 * Math.tan(41 * Math.PI / 180)), H / (2 * Math.tan(36 * Math.PI / 180)))
               : W / (2 * Math.tan(36 * Math.PI / 180));
  cam.cx = W / 2; cam.cy = H * (land ? 0.47 : 0.5);
  cam.sp = Math.sin(cam.pitch); cam.cp = Math.cos(cam.pitch);
}
// world → camera  (yaw 0:  R=(1,0,0) U=(0,cp,sp) F=(0,-sp,cp))
function proj(x, y, z, o) {
  const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
  const yc = dy * cam.cp + dz * cam.sp, zc = -dy * cam.sp + dz * cam.cp;
  o = o || [0, 0, 0];
  o[0] = cam.cx + cam.f * dx / zc; o[1] = cam.cy - cam.f * yc / zc; o[2] = zc;
  return o;
}
// nearest z on the plane at height y that is still in front of the camera
function nearZ(y) { return cam.z - ((cam.y - y) * cam.sp - 0.08) / cam.cp; }
function zcOf(y, z) { return -(y - cam.y) * cam.sp + (z - cam.z) * cam.cp; }
function screenY(y, z) { const yc = (y - cam.y) * cam.cp + (z - cam.z) * cam.sp; return cam.cy - cam.f * yc / zcOf(y, z); }
function screenX(x, y, z) { return cam.cx + cam.f * (x - cam.x) / zcOf(y, z); }
// screen → ray (world dir, not normalised)
function rayDir(X, Y, o) {
  const xc = (X - cam.cx) / cam.f, yc = (cam.cy - Y) / cam.f;
  o[0] = xc; o[1] = yc * cam.cp - cam.sp; o[2] = yc * cam.sp + cam.cp; return o;
}
// screen → point on the water plane (or null)
function screenToWater(X, Y) {
  const d = rayDir(X, Y, [0, 0, 0]);
  if (d[1] >= -1e-4) return null;
  const t = -cam.y / d[1];
  return [cam.x + t * d[0], cam.z + t * d[2]];
}
// polygon (3D points) → clipped screen polygon
const NEAR = 0.05;
function projPoly(pts) {
  const c = pts.map(p => { const dx = p[0] - cam.x, dy = p[1] - cam.y, dz = p[2] - cam.z; return [dx, dy * cam.cp + dz * cam.sp, -dy * cam.sp + dz * cam.cp]; });
  const out = [];
  for (let i = 0; i < c.length; i++) {
    const a = c[i], b = c[(i + 1) % c.length];
    const ia = a[2] > NEAR, ib = b[2] > NEAR;
    if (ia) out.push(a);
    if (ia !== ib) { const t = (NEAR - a[2]) / (b[2] - a[2]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, NEAR]); }
  }
  return out.map(q => [cam.cx + cam.f * q[0] / q[2], cam.cy - cam.f * q[1] / q[2]]);
}
function pathPoly(g, sp) { g.beginPath(); for (let i = 0; i < sp.length; i++) { if (i) g.lineTo(sp[i][0], sp[i][1]); else g.moveTo(sp[i][0], sp[i][1]); } g.closePath(); }
function fillPoly3(g, pts, style) { const sp = projPoly(pts); if (sp.length < 3) return; pathPoly(g, sp); g.fillStyle = style; g.fill(); }

// =====================================================================================
// Far wall texture (wall coordinates) — used both for the direct view and for reflections
// =====================================================================================
const WPPM = 40;
let wallCv = null, cloudCv = null;
function paintWall() {
  const w = (WX1 - WX0) * WPPM, h = Math.ceil(CEIL_Y * WPPM);
  const c = mk(w, h), g = c.getContext('2d');
  const X = (x) => (x - WX0) * WPPM, Y = (y) => (CEIL_Y - y) * WPPM;
  const R = rng(79);
  // upper wall
  let gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, '#8f9799'); gr.addColorStop(0.18, '#b9bfbf'); gr.addColorStop(1, '#c9ccc8');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  // panel seams above the windows
  g.fillStyle = 'rgba(70,78,80,0.25)';
  for (let x = WX0; x < WX1; x += 1.2) g.fillRect(X(x), 0, 2, Y(WIN_Y1 + 0.4));
  // lower wall: pale tiles
  g.fillStyle = '#b8cdd3'; g.fillRect(0, Y(WIN_Y0), w, WIN_Y0 * WPPM + 1);
  g.fillStyle = 'rgba(80,100,110,0.28)';
  for (let y = 0.2; y < WIN_Y0; y += 0.2) g.fillRect(0, Y(y), w, 1);
  for (let x = WX0; x < WX1; x += 0.2) g.fillRect(X(x), Y(WIN_Y0), 1, WIN_Y0 * WPPM);
  g.fillStyle = '#6f7f86'; g.fillRect(0, Y(0.12), w, 0.12 * WPPM + 1);
  // sky
  const sky = g.createLinearGradient(0, Y(WIN_Y1), 0, Y(WIN_Y0));
  sky.addColorStop(0, '#6fa9db'); sky.addColorStop(0.45, '#a9d0ee'); sky.addColorStop(0.85, '#e3eff4'); sky.addColorStop(1, '#f1f5f2');
  g.fillStyle = sky; g.fillRect(0, Y(WIN_Y1), w, (WIN_Y1 - WIN_Y0) * WPPM);
  // clouds
  for (let i = 0; i < 70; i++) {
    const cx = X(WX0 + R() * (WX1 - WX0)), cy = Y(WIN_Y0 + 1.4 + R() * 5.2), rx = (0.8 + R() * 2.4) * WPPM, ry = rx * (0.22 + R() * 0.2);
    const cg = g.createRadialGradient(cx, cy, 0, cx, cy, rx);
    cg.addColorStop(0, 'rgba(255,255,255,0.55)'); cg.addColorStop(0.6, 'rgba(250,252,255,0.22)'); cg.addColorStop(1, 'rgba(255,255,255,0)');
    g.save(); g.translate(cx, cy); g.scale(1, ry / rx); g.translate(-cx, -cy);
    g.fillStyle = cg; g.beginPath(); g.arc(cx, cy, rx, 0, TAU); g.fill(); g.restore();
  }
  // distant trees (hazy) + nearer row
  const rows = [['rgba(150,178,170,0.85)', 0.75, 0.55], ['rgba(108,138,118,0.92)', 0.45, 0.42]];
  for (const [col, base, amp] of rows) {
    g.fillStyle = col; g.beginPath(); g.moveTo(0, Y(WIN_Y0));
    for (let x = WX0; x <= WX1; x += 0.25) {
      const hh = base + amp * (0.5 + 0.5 * Math.sin(x * 1.7 + base * 9) * Math.sin(x * 0.53 + 1.1)) + 0.12 * R();
      g.lineTo(X(x), Y(WIN_Y0 + hh));
    }
    g.lineTo(w, Y(WIN_Y0)); g.closePath(); g.fill();
  }
  // glass sheen
  const sh = g.createLinearGradient(0, Y(WIN_Y1), 0, Y(WIN_Y0));
  sh.addColorStop(0, 'rgba(255,255,255,0.10)'); sh.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = sh; g.fillRect(0, Y(WIN_Y1), w, (WIN_Y1 - WIN_Y0) * WPPM);
  // frames: head, sill, transom, mullions, columns
  g.fillStyle = '#58616a';
  g.fillRect(0, Y(WIN_Y1 + 0.08), w, 0.16 * WPPM);
  g.fillRect(0, Y(WIN_Y0 + 0.05), w, 0.1 * WPPM);
  g.fillRect(0, Y(TRANSOM_Y + 0.06), w, 0.12 * WPPM);
  g.fillStyle = '#7a8389'; g.fillRect(0, Y(WIN_Y1 + 0.42), w, 0.34 * WPPM);  // header beam
  const mp = COL_P / 4;
  for (let x = COL_OFF + Math.floor((WX0 - COL_OFF) / mp) * mp; x < WX1; x += mp) {
    g.fillStyle = '#4f585f'; g.fillRect(X(x - MUL_W / 2), Y(WIN_Y1), MUL_W * WPPM, (WIN_Y1 - WIN_Y0) * WPPM);
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(X(x - MUL_W / 2), Y(WIN_Y1), 1, (WIN_Y1 - WIN_Y0) * WPPM);
  }
  for (let x = COL_OFF + Math.floor((WX0 - COL_OFF) / COL_P) * COL_P; x < WX1; x += COL_P) {
    const cg = g.createLinearGradient(X(x - COL_W / 2), 0, X(x + COL_W / 2), 0);
    cg.addColorStop(0, '#9aa1a2'); cg.addColorStop(0.35, '#c7cbca'); cg.addColorStop(1, '#868d8f');
    g.fillStyle = cg; g.fillRect(X(x - COL_W / 2), 0, COL_W * WPPM, Y(0));
    g.fillStyle = '#6f7f86'; g.fillRect(X(x - COL_W / 2), Y(0.12), COL_W * WPPM, 0.12 * WPPM + 1);
  }
  // soft ceiling shadow at the top
  const top = g.createLinearGradient(0, 0, 0, Y(CEIL_Y - 1.2));
  top.addColorStop(0, 'rgba(40,46,50,0.55)'); top.addColorStop(1, 'rgba(40,46,50,0)');
  g.fillStyle = top; g.fillRect(0, 0, w, Y(CEIL_Y - 1.2));
  wallCv = c;
  // overcast version of the glass only (cross-faded away when the sun comes out)
  const c2 = mk(w, h), g2 = c2.getContext('2d');
  g2.save(); g2.beginPath();
  paneList((xa, xb, ya, yb) => g2.rect(X(xa), Y(yb), (xb - xa) * WPPM, (yb - ya) * WPPM));
  g2.clip();
  const oc = g2.createLinearGradient(0, Y(WIN_Y1), 0, Y(WIN_Y0));
  oc.addColorStop(0, '#b9c3cb'); oc.addColorStop(0.6, '#d3d9dc'); oc.addColorStop(1, '#e1e4e3');
  g2.fillStyle = oc; g2.fillRect(0, Y(WIN_Y1), w, (WIN_Y1 - WIN_Y0) * WPPM);
  for (let i = 0; i < 90; i++) {
    const cx = X(WX0 + R() * (WX1 - WX0)), cy = Y(WIN_Y0 + 1.0 + R() * 5.8), rx = (1.2 + R() * 3) * WPPM;
    const cg = g2.createRadialGradient(cx, cy, 0, cx, cy, rx);
    const v = R() < 0.5 ? '160,170,178' : '236,238,238';
    cg.addColorStop(0, `rgba(${v},0.45)`); cg.addColorStop(1, `rgba(${v},0)`);
    g2.save(); g2.translate(cx, cy); g2.scale(1, 0.35); g2.translate(-cx, -cy);
    g2.fillStyle = cg; g2.beginPath(); g2.arc(cx, cy, rx, 0, TAU); g2.fill(); g2.restore();
  }
  g2.restore();
  cloudCv = c2;
}

// sun mask on the far wall (soft, 5cm texels) and the reflection environment (10cm texels)
const MPPM = 20, MW = (WX1 - WX0) * MPPM, MH = Math.ceil(CEIL_Y * MPPM);
const MASK = new Float32Array(MW * MH);
function buildMask() {
  const tmp = new Float32Array(MW * MH);
  for (let j = 0; j < MH; j++) {
    for (let i = 0; i < MW; i++) {
      let s = 0;
      for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) s += winFn(WX0 + (i + 0.25 + a * 0.5) / MPPM, (j + 0.25 + b * 0.5) / MPPM);
      tmp[i + j * MW] = s * 0.25;
    }
  }
  // box blur r=2 (≈ sun penumbra over ~10 m)
  const r = 2, n = 2 * r + 1;
  for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) {
    let s = 0; for (let k = -r; k <= r; k++) s += tmp[clamp(i + k, 0, MW - 1) + j * MW]; MASK[i + j * MW] = s / n;
  }
  for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) {
    let s = 0; for (let k = -r; k <= r; k++) s += MASK[i + clamp(j + k, 0, MH - 1) * MW]; tmp[i + j * MW] = s / n;
  }
  MASK.set(tmp);
}
const EPPM = 10, EW = (WX1 - WX0) * EPPM, EH = Math.ceil(CEIL_Y * EPPM);
const ER = new Float32Array(EW * EH), EG = new Float32Array(EW * EH), EB = new Float32Array(EW * EH);
function buildEnv() {
  const c = mk(EW, EH), g = c.getContext('2d');
  g.imageSmoothingEnabled = true; g.drawImage(wallCv, 0, 0, EW, EH);
  const d = g.getImageData(0, 0, EW, EH).data;
  for (let j = 0; j < EH; j++) {
    const wy = (j + 0.5) / EPPM; const row = EH - 1 - j;  // stored bottom-up
    for (let i = 0; i < EW; i++) {
      const p = (i + row * EW) * 4, q = i + j * EW;
      const m = MASK[clamp(((i + 0.5) / EPPM * MPPM) | 0, 0, MW - 1) + clamp((wy * MPPM) | 0, 0, MH - 1) * MW];
      const boost = 0.75 + 1.5 * m;
      ER[q] = s2l(d[p]) * boost; EG[q] = s2l(d[p + 1]) * boost; EB[q] = s2l(d[p + 2]) * boost;
    }
  }
  // pre-filter: reflections on moving water smear (mostly vertically) — avoids sparkling mullions
  const tmp = new Float32Array(EW * EH);
  for (const A of [ER, EG, EB]) {
    for (let j = 0; j < EH; j++) for (let i = 0; i < EW; i++) {
      const r = j * EW; tmp[r + i] = (A[r + Math.max(0, i - 1)] + 2 * A[r + i] + A[r + Math.min(EW - 1, i + 1)]) * 0.25;
    }
    for (let j = 0; j < EH; j++) for (let i = 0; i < EW; i++) {
      let s = 0, w = 0;
      for (let k = -3; k <= 3; k++) { const jj = j + k; if (jj < 0 || jj >= EH) continue; const ww = 4 - Math.abs(k); s += tmp[i + jj * EW] * ww; w += ww; }
      A[i + j * EW] = s / w;
    }
  }
}

// =====================================================================================
// Caustics: tileable wave field (2.4 m) → photon splatting every frame
// =====================================================================================
const CN = 128, CT = 2.4, CS = CN / CT;
const COS = new Float32Array(4096); for (let i = 0; i < 4096; i++) COS[i] = Math.cos(i * TAU / 4096);
const SLX = new Float32Array(CN * CN + 64 * 64 + 32 * 32 + 16 * 16), SLZ = new Float32Array(CN * CN + 64 * 64 + 32 * 32 + 16 * 16);
const ACC = new Float32Array(CN * CN), CTMP = new Float32Array(CN * CN);
const CAUS = new Float32Array(CN * CN + 64 * 64 + 32 * 32 + 16 * 16);
const COFF = [0, CN * CN, CN * CN + 64 * 64, CN * CN + 64 * 64 + 32 * 32];
const WAVES = [];
(function makeWaves() {
  const R = rng(7);
  const seen = new Set();
  const main = 0.6;
  while (WAVES.length < 15) {
    const ang = main + (R() - 0.5) * (WAVES.length < 9 ? 1.8 : 6.0);
    const m = 2.2 + Math.pow(R(), 1.3) * 10.5;
    const a = Math.round(m * Math.cos(ang)), b = Math.round(m * Math.sin(ang));
    const key = a + ',' + b;
    if ((a === 0 && b === 0) || seen.has(key)) continue;
    seen.add(key);
    const kk = TAU * Math.hypot(a, b) / CT;
    const omega = Math.sqrt(9.81 * kk + 0.0000728 * kk * kk * kk) * 0.55;
    const slope = 0.028 * (0.55 + 0.45 * R());
    WAVES.push({ a, b, A: slope / kk, kx: TAU * a / CT, kz: TAU * b / CT, w: omega, ph: R() * TAU });
  }
})();
let waveAmp = 1;
function genCaustics(t, deff) {
  SLX.fill(0, 0, CN * CN); SLZ.fill(0, 0, CN * CN);
  for (const wv of WAVES) {
    const A = wv.A * waveAmp, sxA = A * wv.kx, szA = A * wv.kz;
    let ph = (wv.ph - wv.w * t) / TAU; ph -= Math.floor(ph);
    const base = (ph * 4096) | 0, da = wv.a * 32, db = wv.b * 32;
    let p = 0;
    for (let j = 0; j < CN; j++) {
      let idx = base + db * j;
      for (let i = 0; i < CN; i++, p++, idx += da) { const c = COS[idx & 4095]; SLX[p] += sxA * c; SLZ[p] += szA * c; }
    }
  }
  ACC.fill(0);
  const disp = deff * (1 - ETA) * CS;
  const M = CN - 1;
  for (let j2 = 0; j2 < CN * 2; j2++) {
    const zs = j2 * 0.5 - 0.25; const zi = Math.floor(zs); const fz = zs - zi;
    const r0 = (zi & M) * CN, r1 = ((zi + 1) & M) * CN;
    for (let i2 = 0; i2 < CN * 2; i2++) {
      const xs = i2 * 0.5 - 0.25; const xi = Math.floor(xs); const fx = xs - xi;
      const c0 = xi & M, c1 = (xi + 1) & M;
      const w00 = (1 - fx) * (1 - fz), w10 = fx * (1 - fz), w01 = (1 - fx) * fz, w11 = fx * fz;
      const hx = SLX[r0 + c0] * w00 + SLX[r0 + c1] * w10 + SLX[r1 + c0] * w01 + SLX[r1 + c1] * w11;
      const hz = SLZ[r0 + c0] * w00 + SLZ[r0 + c1] * w10 + SLZ[r1 + c0] * w01 + SLZ[r1 + c1] * w11;
      const tx = xs + 0.25 + disp * hx + 512, tz = zs + 0.25 + disp * hz + 512;
      const ti = tx | 0, tj = tz | 0, gx = tx - ti, gz = tz - tj;
      const a0 = ti & M, a1 = (ti + 1) & M, b0 = (tj & M) * CN, b1 = ((tj + 1) & M) * CN;
      ACC[b0 + a0] += (1 - gx) * (1 - gz); ACC[b0 + a1] += gx * (1 - gz);
      ACC[b1 + a0] += (1 - gx) * gz; ACC[b1 + a1] += gx * gz;
    }
  }
  // [1 2 1] blur, normalise (4 photons / texel)
  for (let j = 0; j < CN; j++) {
    const r = j * CN;
    for (let i = 0; i < CN; i++) CTMP[r + i] = ACC[r + ((i - 1) & M)] + 2 * ACC[r + i] + ACC[r + ((i + 1) & M)];
  }
  for (let j = 0; j < CN; j++) {
    const ru = ((j - 1) & M) * CN, r = j * CN, rd = ((j + 1) & M) * CN;
    for (let i = 0; i < CN; i++) CAUS[r + i] = (CTMP[ru + i] + 2 * CTMP[r + i] + CTMP[rd + i]) * (1 / 64);
  }
  mips(CAUS); mips(SLX); mips(SLZ);
}
function mips(A) {
  let src = 0, n = CN;
  for (let l = 1; l < 4; l++) {
    const dst = COFF[l], m = n >> 1;
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
      const s = src + (2 * j) * n + 2 * i;
      A[dst + j * m + i] = (A[s] + A[s + 1] + A[s + n] + A[s + n + 1]) * 0.25;
    }
    src = dst; n = m;
  }
}

// =====================================================================================
// Ripple simulation over the pool surface
// =====================================================================================
const CELL = 0.08, INV_CELL = 1 / CELL;
const NX = Math.round((PX1 - PX0) / CELL) + 1, NZ = Math.round((PZ1 - PZ0) / CELL) + 1;
let hA = new Float32Array(NX * NZ), hB = new Float32Array(NX * NZ);
const SGX = new Float32Array(NX * NZ), SGZ = new Float32Array(NX * NZ), LAP = new Float32Array(NX * NZ);
let simActiveUntil = -1, simClean = true;
const SIM_C2 = 0.02, SIM_DAMP = 0.997;
const RIPPLE_V = Math.sqrt(SIM_C2) * CELL * 60;   // wave-front speed (m/s)
function simImpulse(x, z, amp, rad) {
  const ci = (x - PX0) * INV_CELL, cj = (z - PZ0) * INV_CELL, rr = Math.ceil(rad * 3 * INV_CELL);
  const i0 = Math.max(1, Math.floor(ci - rr)), i1 = Math.min(NX - 2, Math.ceil(ci + rr));
  const j0 = Math.max(1, Math.floor(cj - rr)), j1 = Math.min(NZ - 2, Math.ceil(cj + rr));
  const k = 1 / (2 * rad * rad);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const dx = (i - ci) * CELL, dz = (j - cj) * CELL;
    const v = amp * Math.exp(-(dx * dx + dz * dz) * k);
    hA[i + j * NX] += v; hB[i + j * NX] += v * 0.6;
  }
  simActiveUntil = Math.max(simActiveUntil, now + 14);
  simClean = false;
}
function simStep() {
  const h = hA, p = hB;
  for (let j = 1; j < NZ - 1; j++) {
    let q = j * NX + 1;
    for (let i = 1; i < NX - 1; i++, q++) {
      const lap = h[q - 1] + h[q + 1] + h[q - NX] + h[q + NX] - 4 * h[q];
      p[q] = (2 * h[q] - p[q] + SIM_C2 * lap) * SIM_DAMP;
    }
  }
  // reflecting walls
  for (let i = 0; i < NX; i++) { p[i] = p[i + NX]; p[i + (NZ - 1) * NX] = p[i + (NZ - 2) * NX]; }
  for (let j = 0; j < NZ; j++) { p[j * NX] = p[j * NX + 1]; p[j * NX + NX - 1] = p[j * NX + NX - 2]; }
  hA = p; hB = h;
}
function simDerive() {
  const h = hA, k1 = 0.5 * INV_CELL, k2 = INV_CELL * INV_CELL;
  for (let j = 1; j < NZ - 1; j++) {
    let q = j * NX + 1;
    for (let i = 1; i < NX - 1; i++, q++) {
      SGX[q] = (h[q + 1] - h[q - 1]) * k1;
      SGZ[q] = (h[q + NX] - h[q - NX]) * k1;
      LAP[q] = (h[q - 1] + h[q + 1] + h[q - NX] + h[q + NX] - 4 * h[q]) * k2;
    }
  }
}
function simClear() { hA.fill(0); hB.fill(0); SGX.fill(0); SGZ.fill(0); LAP.fill(0); simClean = true; }
function simHeight(x, z) {
  const i = clamp(Math.round((x - PX0) * INV_CELL), 0, NX - 1), j = clamp(Math.round((z - PZ0) * INV_CELL), 0, NZ - 1);
  return hA[i + j * NX];
}

// =====================================================================================
// Look-up tables: tone curve, absorption
// =====================================================================================
const TONE = new Uint8Array(4096);
for (let i = 0; i < 4096; i++) {
  let x = i / 1024; if (x > 0.72) x = 0.72 + 0.28 * (1 - Math.exp(-(x - 0.72) / 0.28));
  const s = x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
  TONE[i] = clamp(Math.round(s * 255), 0, 255);
}
const ABS_N = 4000;
const TR = new Float32Array(ABS_N), TG = new Float32Array(ABS_N), TB = new Float32Array(ABS_N);
for (let i = 0; i < ABS_N; i++) { const L = i / 100; TR[i] = Math.exp(-0.62 * L); TG[i] = Math.exp(-0.165 * L); TB[i] = Math.exp(-0.058 * L); }

// colours (linear)
const FLOOR_C = [s2l(178), s2l(222), s2l(232)];
const LANE_C = [s2l(22), s2l(44), s2l(104)];
const TILE_C = [s2l(208), s2l(228), s2l(234)];
const GROUT_C = [s2l(150), s2l(175), s2l(186)];
const BAND_C = [s2l(46), s2l(104), s2l(168)];
const STEEL_C = [s2l(200), s2l(206), s2l(210)];

// =====================================================================================
// Water buffer (low-res, per pixel)
// =====================================================================================
let scale = 3, minScale = 2, maxScale = 5.5;
let wCv = mk(1, 1), wCtx = wCv.getContext('2d'), wImg = null, wU32 = null, bw = 1, bh = 1;
let WN = 0, WN0 = 0, interlace = false, field = 0, WIdx, WSx, WSz, WAx, WAz, WJxx, WJxz, WJzx, WJzz, WDx, WDy, WDz, WF0, WFx, WFz, WT, WSun, WAi, WAj, WAu, WAv, WAm, WIY, pixAng = 0.004;

function refr(dx, dy, dz, nx, ny, nz, o) {
  const c1 = -(dx * nx + dy * ny + dz * nz);
  const k = 1 - ETA * ETA * (1 - c1 * c1);
  const c2 = Math.sqrt(Math.max(0, k));
  const f = ETA * c1 - c2;
  o[0] = ETA * dx + f * nx; o[1] = ETA * dy + f * ny; o[2] = ETA * dz + f * nz; return o;
}
function fresnel(ci) {
  ci = clamp(ci, 0, 1);
  const st = ETA * Math.sqrt(1 - ci * ci); if (st >= 1) return 1;
  const ct = Math.sqrt(1 - st * st);
  const rs = (ci - N_W * ct) / (ci + N_W * ct), rp = (N_W * ci - ct) / (N_W * ci + ct);
  return 0.5 * (rs * rs + rp * rp);
}
function sunMaskAt(qx, qz) {
  const wy = (WALL_Z - qz) * KY, wx = qx - wy * KX;
  const mi = ((wx - WX0) * MPPM) | 0, mj = (wy * MPPM) | 0;
  if (mi < 0 || mi >= MW || mj < 0 || mj >= MH) return 0;
  return MASK[mi + mj * MW];
}

function buildWater() {
  bw = Math.ceil(W / scale); bh = Math.ceil(H / scale);
  wCv = mk(bw, bh); wCtx = wCv.getContext('2d');
  wImg = wCtx.createImageData(bw, bh); wU32 = new Uint32Array(wImg.data.buffer);
  pixAng = scale / cam.f;
  const list = [], listO = [];
  const d = [0, 0, 0], r = [0, 0, 0];
  const margin = 0.12;
  for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) {
    rayDir((i + 0.5) * scale, (j + 0.5) * scale, d);
    if (d[1] > -1e-3) continue;
    const t = -cam.y / d[1];
    const sx = cam.x + t * d[0], sz = cam.z + t * d[2];
    if (sx < PX0 - margin || sx > PX1 + margin || sz < PZ0 - margin || sz > PZ1 + margin) continue;
    (j & 1 ? listO : list).push(i + j * bw, sx, sz, d[0], d[1], d[2], t);
  }
  WN0 = list.length / 7;
  for (let i = 0; i < listO.length; i++) list.push(listO[i]);
  WN = list.length / 7;
  const F32 = () => new Float32Array(WN);
  WIdx = new Int32Array(WN); WSx = F32(); WSz = F32(); WAx = F32(); WAz = F32();
  WJxx = F32(); WJxz = F32(); WJzx = F32(); WJzz = F32(); WDx = F32(); WDy = F32(); WDz = F32();
  WF0 = F32(); WFx = F32(); WFz = F32(); WT = F32(); WSun = F32();
  WAi = new Int32Array(WN); WAj = new Int32Array(WN); WAu = F32(); WAv = F32(); WAm = F32(); WIY = F32();
  const eps = 0.02, ne = 1 / Math.sqrt(1 + eps * eps);
  for (let k = 0; k < WN; k++) {
    const o = k * 7;
    WIdx[k] = list[o];
    const sx = clamp(list[o + 1], PX0 + 0.002, PX1 - 0.002), sz = clamp(list[o + 2], PZ0 + 0.002, PZ1 - 0.002);
    let dx = list[o + 3], dy = list[o + 4], dz = list[o + 5];
    const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
    WSx[k] = sx; WSz[k] = sz; WDx[k] = dx; WDy[k] = dy; WDz[k] = dz; WT[k] = list[o + 6] * l;
    refr(dx, dy, dz, 0, 1, 0, r); const ax = r[0] / -r[1], az = r[2] / -r[1];
    WAx[k] = ax; WAz[k] = az;
    // normal tilted by slope hx=eps:  n ∝ (-hx, 1, -hz)
    refr(dx, dy, dz, -eps * ne, ne, 0, r); WJxx[k] = (r[0] / -r[1] - ax) / eps; WJzx[k] = (r[2] / -r[1] - az) / eps;
    refr(dx, dy, dz, 0, ne, -eps * ne, r); WJxz[k] = (r[0] / -r[1] - ax) / eps; WJzz[k] = (r[2] / -r[1] - az) / eps;
    const f0 = fresnel(-dy);
    WF0[k] = f0;
    WFx[k] = (fresnel(-(dx * -eps + dy) * ne) - f0) / eps;
    WFz[k] = (fresnel(-(dz * -eps + dy) * ne) - f0) / eps;
    WSun[k] = sunMaskAt(sx, sz);
    // ambient-wave slope texel (mip level from the surface footprint, stretched at grazing angles)
    const fs = pixAng * WT[k] / Math.sqrt(Math.max(0.04, -dy));
    const lv = fs < 0.035 ? 0 : fs < 0.07 ? 1 : fs < 0.14 ? 2 : 3;
    const n = CN >> lv, sc = CS / (1 << lv);
    // bilinear: WAi = top-left index, WAj = packed (dx | dz<<16) offsets with wrap-around
    const tx = (sx + 240) * sc - 0.5, tz = (sz + 240) * sc - 0.5;
    const ti = Math.floor(tx), tj = Math.floor(tz);
    const a0 = ti & (n - 1), a1 = (ti + 1) & (n - 1), b0 = tj & (n - 1), b1 = (tj + 1) & (n - 1);
    WAi[k] = COFF[lv] + a0 + b0 * n;
    WAj[k] = ((a1 - a0 + 1024) | (((b1 - b0) * n + 32768) << 16)) >>> 0;
    WAu[k] = tx - ti; WAv[k] = tz - tj;
    WAm[k] = clamp(1.2 - fs * 3.2, 0.38, 1);   // distant water: average out the glitter (footprint filtering)
    WIY[k] = 1 / Math.max(1e-3, -dy);
  }
}

// =====================================================================================
// State / progression
// =====================================================================================
let now = 0;                       // seconds since start
const st = {
  phase: 0, arriveT: -1, sunI: 0.3, auto: !QS.has('noauto'), autoOn: false, nextDrip: 0,
  D: D_DEEP,            // mean water depth (caustic focus, bubbles)
  lastInput: -1, grade: -1, firstCmd: -1,
};
// the pool: two jacks under the movable floor, water volume (m of depth over the whole pool)
const pool = {
  Fl: D_DEEP, Fr: D_DEEP, Tl: D_DEEP, Tr: D_DEEP, vl: 0, vr: 0,
  V: D_DEEP, Ls: 0, fa: D_DEEP, fb: 0, wetTop: 0,
  hose: 0, hoseK: 1, wild: 0, plug: false, whirl: 0,
  A1: 0, P1: 0, A2: 0, P2: 0, spillRate: 0, spillVis: 0,
};
function setFloor() { pool.fb = (pool.Fr - pool.Fl) / LX; pool.fa = pool.Fl - pool.fb * PX0; }
function floorAt(x) { return pool.fa + pool.fb * x; }
// water surface depth below the deck for the current volume (negative = too much water)
function volumeAt(L) {
  const Fl = pool.Fl, Fr = pool.Fr, lo = Math.min(Fl, Fr), hi = Math.max(Fl, Fr);
  if (L <= lo) return (Fl + Fr) / 2 - L;
  if (L >= hi) return 0;
  return (hi - L) * (hi - L) / (2 * Math.max(1e-6, hi - lo));
}
function solveLevel() {
  const Fl = pool.Fl, Fr = pool.Fr, lo = Math.min(Fl, Fr), hi = Math.max(Fl, Fr), mean = (Fl + Fr) / 2;
  if (pool.V >= mean - lo) return mean - pool.V;
  if (pool.V <= 0) return hi;
  return hi - Math.sqrt(2 * pool.V * Math.max(1e-6, hi - lo));
}
(function debugStart() {
  let F = D_DEEP;
  if (QS.has('p')) { const p = clamp(parseFloat(QS.get('p')) || 0, 0, 1); F = D_DEEP + (D_KIDS - D_DEEP) * p; if (p >= 1) { st.phase = 2; st.arriveT = -10; } }
  pool.Fl = pool.Fr = pool.Tl = pool.Tr = F; pool.V = F;
  if (QS.has('fl')) pool.Fl = pool.Tl = parseFloat(QS.get('fl'));
  if (QS.has('fr')) pool.Fr = pool.Tr = parseFloat(QS.get('fr'));
  if (QS.has('v')) pool.V = parseFloat(QS.get('v'));
  else if (QS.has('fl') || QS.has('fr')) pool.V = (pool.Fl + pool.Fr) / 2;
  if (QS.has('plug')) pool.plug = true;
  if (QS.has('fl') || QS.has('v')) { st.phase = 2; st.arriveT = -10; }
  setFloor(); pool.Ls = Math.max(0, solveLevel()); pool.wetTop = pool.Ls;
})();
const meanFloor = () => (pool.Fl + pool.Fr) / 2;
const progress = () => clamp((D_DEEP - meanFloor()) / (D_DEEP - D_KIDS), 0, 1);
// slow sloshing modes along the pool (2 standing waves) → slope table for the shader
const SEI_N = 128, SEI = new Float32Array(SEI_N + 1), SEI_K = SEI_N / LX;
function seicheH(x) {
  const u = (x - PX0) / LX;
  return pool.A1 * Math.cos(Math.PI * u) * Math.cos(pool.P1) + pool.A2 * Math.cos(TAU * u) * Math.cos(pool.P2);
}
function buildSeiche() {
  const c1 = -pool.A1 * Math.PI / LX * Math.cos(pool.P1), c2 = -pool.A2 * TAU / LX * Math.cos(pool.P2);
  for (let i = 0; i <= SEI_N; i++) { const u = i / SEI_N; SEI[i] = c1 * Math.sin(Math.PI * u) + c2 * Math.sin(TAU * u); }
}
// whirlpool over the open drain: surface dip
function whirlH(x, z) {
  if (pool.whirl < 0.01) return 0;
  const e2 = (x - DRX) * (x - DRX) + (z - DRZ) * (z - DRZ);
  return -0.12 * pool.whirl / (1 + e2 * 2.8);
}
// height of the water surface (y) at a point, including waves
function surfY(x, z) { return -pool.Ls + seicheH(x) * 0.6 + simHeight(x, z) * 0.8 + whirlH(x, z); }

const ball = { kind: 'ball', x: 2.6, z: 5.2, y: 0.17, vx: 0.02, vz: -0.01, vy: 0, r: 0.25, M: [1, 0, 0, 0, 1, 0, 0, 0, 1], spin: 0.15,
  state: 'swim', draft: 0.2, rest: 0.25, lift: 0.165, wy: 0, t: 0, ph: 0.4, dunk: 0, beached: false, slideV: 0 };
(function initBallRot() { rotBall([0.3, 0.8, 0.5], 1.1); })();
function rotBall(axis, ang) {
  const l = Math.hypot(axis[0], axis[1], axis[2]); if (l < 1e-9) return;
  const x = axis[0] / l, y = axis[1] / l, z = axis[2] / l, c = Math.cos(ang), s = Math.sin(ang), t = 1 - c;
  const R = [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
  const M = ball.M, o = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = R[i * 3] * M[j] + R[i * 3 + 1] * M[3 + j] + R[i * 3 + 2] * M[6 + j];
  ball.M = o;
}

// =====================================================================================
// Water shading (the heavy loop)
// =====================================================================================
let lastShadeMs = 0, lastCausMs = 0;
// albedo helpers write here (avoids allocations in the hot loop)
let aR = 0, aG = 0, aB = 0;
const fC0 = FLOOR_C[0], fC1 = FLOOR_C[1], fC2 = FLOOR_C[2];
const lC0 = LANE_C[0], lC1 = LANE_C[1], lC2 = LANE_C[2];
const tC0 = TILE_C[0], tC1 = TILE_C[1], tC2 = TILE_C[2];
const gC0 = GROUT_C[0], gC1 = GROUT_C[1], gC2 = GROUT_C[2];
// movable floor at (px, pz); returns the ambient occlusion near the walls
function floorAlb(px, pz, fw) {
  let r = fC0, g = fC1, b = fC2;
  // tiles (0.25 m) — thin grout, box-filtered
  if (fw < 0.09) {
    let u = px * 4; u -= Math.floor(u); u = (u < 0.5 ? u : 1 - u) * 0.25;
    let v = pz * 4; v -= Math.floor(v); v = (v < 0.5 ? v : 1 - v) * 0.25;
    const fwm = fw > 0.008 ? fw : 0.008;
    const du = u < v ? u : v;
    let gc = 0.008 / fwm * (1 - du / fwm); if (gc < 0) gc = 0; if (gc > 0.8) gc = 0.8;
    gc *= 0.55;
    r += (gC0 - r) * gc; g += (gC1 - g) * gc; b += (gC2 - b) * gc;
  } else { r *= 0.96; g *= 0.965; b *= 0.97; }
  // movable floor panel seams (every 2.5 m in z between lanes, every 2 m in x)
  {
    let u = (px - PX0) * 0.5; u -= Math.floor(u); u = (u < 0.5 ? u : 1 - u) * 2;
    let v = pz * 0.4; v -= Math.floor(v); v = (v < 0.5 ? v : 1 - v) * 2.5;
    const du = u < v ? u : v, fwm = fw > 0.012 ? fw : 0.012;
    let sc = 0.014 / fwm * (1 - du / fwm); if (sc > 0) { if (sc > 0.9) sc = 0.9; r *= 1 - 0.55 * sc; g *= 1 - 0.5 * sc; b *= 1 - 0.45 * sc; }
  }
  // lane lines with T ends
  const li = Math.round((pz - LANE0) / LANE_P);
  if (li >= 0 && li <= 3) {
    const dv = Math.abs(pz - (LANE0 + li * LANE_P));
    const xa = PX0 + 2.0, xb = PX1 - 2.0;
    let cov = 0;
    if (px > xa - 0.125 && px < xb + 0.125 && dv < 0.125 + fw) {
      cov = clamp((LANE_HW - dv) / fw + 0.5, 0, 1);
      cov *= clamp((px - (xa - 0.125)) / fw + 0.5, 0, 1) * clamp(((xb + 0.125) - px) / fw + 0.5, 0, 1);
    }
    const dt1 = Math.min(Math.abs(px - xa), Math.abs(px - xb));
    if (dv < 0.5 + fw && dt1 < 0.125 + fw) {
      const ct = clamp((0.125 - dt1) / fw + 0.5, 0, 1) * clamp((0.5 - dv) / fw + 0.5, 0, 1);
      if (ct > cov) cov = ct;
    }
    if (cov > 0) { r += (lC0 - r) * cov; g += (lC1 - g) * cov; b += (lC2 - b) * cov; }
  }
  // drain: steel ring + white stopper (or the dark open hole)
  const ex = px - DRX, ez = pz - DRZ, e2 = ex * ex + ez * ez, eR = DR_R + 0.06 + fw;
  if (e2 < eR * eR) {
    const e = Math.sqrt(e2);
    if (e < DR_R) {
      if (pool.plug) {
        const c = clamp((DR_R - 0.04 - e) / fw + 0.5, 0, 1), k = 1 - 0.8 * c;
        r *= k; g *= k * 1.02; b *= k * 1.05;
        // cross bar
        const bar = clamp((0.025 - Math.min(Math.abs(ex), Math.abs(ez))) / fw + 0.5, 0, 1) * c;
        r += (STEEL_C[0] * 0.7 - r) * bar; g += (STEEL_C[1] * 0.7 - g) * bar; b += (STEEL_C[2] * 0.7 - b) * bar;
      } else {
        const c = clamp((DR_R - 0.05 - e) / fw + 0.5, 0, 1);
        r += (0.86 - r) * c; g += (0.88 - g) * c; b += (0.9 - b) * c;
      }
    }
    const ring = clamp((0.035 - Math.abs(e - DR_R)) / fw + 0.5, 0, 1);
    r += (STEEL_C[0] - r) * ring; g += (STEEL_C[1] - g) * ring; b += (STEEL_C[2] - b) * ring;
  }
  // edge gap & occlusion near the walls
  let ao = 1;
  let dw = px - PX0; const d2 = PX1 - px, d3 = pz - PZ0, d4 = PZ1 - pz;
  if (d2 < dw) dw = d2; if (d3 < dw) dw = d3; if (d4 < dw) dw = d4;
  if (dw < 0.45) {
    if (dw < 0.09) { const c = clamp((0.09 - dw) / fw + 0.5, 0, 1) * clamp((dw - 0.03) / fw + 0.5, 0, 1); r += (STEEL_C[0] - r) * c; g += (STEEL_C[1] - g) * c; b += (STEEL_C[2] - b) * c; }
    const e = 1 - dw / 0.45; ao = 1 - 0.42 * e * e; if (dw < 0.03) ao *= 0.25 + 0.75 * clamp((dw - 0.012) / fw + 0.5, 0, 1);
  }
  aR = r; aG = g; aB = b;
  return ao;
}
// pool wall tiles: u = horizontal coordinate along the wall, dd = depth below the deck
function wallAlb(type, u, dd, fw) {
  let r = tC0, g = tC1, b = tC2;
  if (fw < 0.09) {
    let a = u * 4; a -= Math.floor(a); a = (a < 0.5 ? a : 1 - a) * 0.25;
    let c = dd * 4; c -= Math.floor(c); c = (c < 0.5 ? c : 1 - c) * 0.25;
    const du = a < c ? a : c, fwm = fw > 0.008 ? fw : 0.008;
    let gc = 0.009 / fwm * (1 - du / fwm); if (gc < 0) gc = 0; if (gc > 0.8) gc = 0.8;
    gc *= 0.6;
    r += (gC0 - r) * gc; g += (gC1 - g) * gc; b += (gC2 - b) * gc;
  } else { r *= 0.95; g *= 0.96; b *= 0.97; }
  // dark-blue band at the top of the wall
  if (dd < 0.2) { const c = clamp((0.15 - dd) / fw + 0.5, 0, 1); r += (BAND_C[0] - r) * c; g += (BAND_C[1] - g) * c; b += (BAND_C[2] - b) * c; }
  if (type === 2 || type === 3) {
    // end-wall lane targets (u = z)
    const li = Math.round((u - LANE0) / LANE_P);
    if (li >= 0 && li <= 3) {
      const dv = Math.abs(u - (LANE0 + li * LANE_P));
      let cov = 0;
      if (dd > 0.3) cov = clamp((LANE_HW - dv) / fw + 0.5, 0, 1) * clamp((dd - 0.3) / fw + 0.5, 0, 1);
      const dc = Math.abs(dd - 0.42);
      if (dc < 0.125 + fw && dv < 0.5 + fw) { const c2 = clamp((0.125 - dc) / fw + 0.5, 0, 1) * clamp((0.5 - dv) / fw + 0.5, 0, 1); if (c2 > cov) cov = c2; }
      if (cov > 0) { r += (lC0 - r) * cov; g += (lC1 - g) * cov; b += (lC2 - b) * cov; }
    }
  } else if (type === 1) {
    // ladder on the far wall (u = x)
    const lx = Math.abs(u - LADDER_X);
    if (lx < LADDER_HW + 0.03 + fw) {
      let cov = clamp((0.03 - Math.abs(lx - LADDER_HW)) / fw + 0.5, 0, 1);
      const si = Math.round(dd / 0.3);
      if (si >= 1 && si <= 6 && lx < LADDER_HW) { const ds = Math.abs(dd - si * 0.3); const c2 = clamp((0.028 - ds) / fw + 0.5, 0, 1); if (c2 > cov) cov = c2; }
      if (cov > 0) { r += (STEEL_C[0] - r) * cov; g += (STEEL_C[1] - g) * cov; b += (STEEL_C[2] - b) * cov; }
    }
  }
  aR = r; aG = g; aB = b;
}
// direct sun through the windows reaching (qx, qz) on the deck plane (after travelling up from the point)
function sunAt(qx, qz) {
  let e = qx - PX0; const e2 = PX1 - qx, e3 = qz - PZ0, e4 = PZ1 - qz;
  if (e2 < e) e = e2; if (e3 < e) e = e3; if (e4 < e) e = e4;
  if (e <= -0.04) return 0;
  const wy = (WALL_Z - qz) * KY, wx = qx - wy * KX;
  const mi = ((wx - WX0) * MPPM) | 0, mj = (wy * MPPM) | 0;
  if (mi < 0 || mi >= MW || mj < 0 || mj >= MH) return 0;
  let m = MASK[mi + mj * MW];
  if (m > 0.001 && e < 0.04) m *= (e + 0.04) * 12.5;
  return m;
}
function shadeWater() {
  const t0 = performance.now();
  const Ls = pool.Ls, fa = pool.fa, fb = pool.fb, sunI = st.sunI;
  const ampA = waveAmp;
  const simOn = !simClean;
  const ballX = ball.x, ballZ = ball.z, bR2 = ball.r * ball.r * 1.05;
  const Dm = Math.max(0.05, st.D);
  const blobR = 0.32 + 0.22 * Dm, blobK = 1 / (blobR * blobR);
  const pa = pixAng;
  const ambF = 0.52 + 0.10 * sunI, ambW = 0.40 + 0.08 * sunI, ambD = 0.5 + 0.14 * sunI;
  const sunK = 1.45 * sunI;
  const scatK = 0.55 + 0.25 * sunI;
  const SCR = 0.008, SCG = 0.072, SCB = 0.19;
  const ka = 0.42;
  const glK = 48 * Math.max(0, sunI - 0.2);
  const lapK = 0.26 * Math.max(Dm, 1.0);
  const lvlOff = COFF;
  const u32 = wU32;
  const swCos = -SW[1], swR = SW[0], swN = -SW[2];
  const dryCheck = Ls > 0.001 || Math.min(pool.Fl, pool.Fr) < Ls + 0.003;
  const wetTop = pool.wetTop;
  const seiOn = pool.A1 + pool.A2 > 0.002;
  const whOn = pool.whirl > 0.01 && Dm > 0.05, whA = 2 * 0.12 * pool.whirl * 2.8, whS = 0.05 * pool.whirl, whT = now * 7;
  let kStart = 0, kEnd = WN;
  if (interlace) { field ^= 1; if (field) kEnd = WN0; else kStart = WN0; }
  for (let k = kStart; k < kEnd; k++) {
    const sx = WSx[k], sz = WSz[k];
    const vdx = WDx[k], vdy = WDy[k], vdz = WDz[k];
    const uW = Ls * WIY[k];
    if (dryCheck) {
      // does the view ray meet a dry wall / dry floor before the water surface?
      let u = 1e9, ty = -1;
      if (vdx > 1e-5) { const q = (PX1 - sx) / vdx; if (q < u) { u = q; ty = 2; } }
      else if (vdx < -1e-5) { const q = (PX0 - sx) / vdx; if (q < u) { u = q; ty = 3; } }
      if (vdz > 1e-5) { const q = (PZ1 - sz) / vdz; if (q < u) { u = q; ty = 1; } }
      else if (vdz < -1e-5) { const q = (PZ0 - sz) / vdz; if (q < u) { u = q; ty = 4; } }
      const den = -vdy - fb * vdx;
      if (den > 1e-6) { const q = (fa + fb * sx) / den; if (q < u) { u = q; ty = 0; } }
      if (u < 0) u = 0;
      if (u < uW) {
        const px = sx + vdx * u, db = -vdy * u, pz = sz + vdz * u;
        const fw = pa * (WT[k] + u) * (ty === 0 ? Math.min(4, WIY[k]) : 1.6);
        let ao, sc;
        if (ty === 0) {
          ao = floorAlb(px, pz, fw); sc = -SUN[1];
          const bx = px - ballX, bz = pz - ballZ, bd = (bx * bx + bz * bz) * 6;
          if (bd < 4) ao *= 1 - 0.3 * (1 - bd * 0.25) * (1 - bd * 0.25);
        } else {
          wallAlb(ty, (ty === 2 || ty === 3) ? pz : px, db, fw);
          sc = ty === 2 ? SUN[0] : ty === 4 ? -SUN[2] : 0;
          const df = (fa + fb * px) - db;
          ao = 1;
          if (df < 0.45) { const e = 1 - df / 0.45; ao = 1 - 0.45 * e * e; if (df < 0.035) ao *= 0.2 + 0.8 * clamp((df - 0.015) / fw + 0.5, 0, 1); }
        }
        let sun = 0;
        if (sc > 0 && sunK > 0.001) {
          sun = sunAt(px - db * GAX, pz - db * GAZ);
          if (sun > 0) {
            const bx = px - db * GAX - ballX, bz = pz - db * GAZ - ballZ, b2 = bx * bx + bz * bz;
            if (b2 < bR2 * 1.6) sun *= smoothB(b2 / bR2);
            sun *= sc * sunK;
          }
        }
        // damp just above the water (where it was recently)
        let dk = 1;
        if (db > wetTop) dk = 1 - 0.22 * clamp((db - wetTop) / 0.06, 0, 1);
        const occ = 1 - 0.4 * smooth(0.3, 3.0, db);
        const light = (ambD * occ + sun) * ao * dk;
        let ir = (aR * light * 1024) | 0, ig = (aG * light * 1024) | 0, ib = (aB * light * (dk < 1 ? 1.04 : 1) * 1024) | 0;
        if (ir > 4095) ir = 4095; if (ig > 4095) ig = 4095; if (ib > 4095) ib = 4095;
        u32[WIdx[k]] = 0xff000000 | (TONE[ib] << 16) | (TONE[ig] << 8) | TONE[ir];
        continue;
      }
    }
    // ---- the water surface point
    let wx = sx, wz = sz;
    if (uW > 0) { wx = sx + vdx * uW; wz = sz + vdz * uW; }
    // ---- surface slope: ambient waves + ripples + sloshing + whirlpool
    const ai = WAi[k], pk = WAj[k], oi = (pk & 0xffff) - 1024, oj = (pk >>> 16) - 32768;
    const au = WAu[k], av = WAv[k], am = ampA * WAm[k];
    const a00 = (1 - au) * (1 - av) * am, a10 = au * (1 - av) * am, a01 = (1 - au) * av * am, a11 = au * av * am;
    let hx = SLX[ai] * a00 + SLX[ai + oi] * a10 + SLX[ai + oj] * a01 + SLX[ai + oi + oj] * a11;
    let hz = SLZ[ai] * a00 + SLZ[ai + oi] * a10 + SLZ[ai + oj] * a01 + SLZ[ai + oi + oj] * a11;
    if (simOn) {
      const gx = (wx - PX0) * INV_CELL, gz = (wz - PZ0) * INV_CELL;
      let i0 = gx | 0, j0 = gz | 0;
      if (i0 < 0) i0 = 0; else if (i0 > NX - 2) i0 = NX - 2;
      if (j0 < 0) j0 = 0; else if (j0 > NZ - 2) j0 = NZ - 2;
      const gfx = clamp(gx - i0, 0, 1), gfz = clamp(gz - j0, 0, 1), gq = i0 + j0 * NX;
      const w00 = (1 - gfx) * (1 - gfz), w10 = gfx * (1 - gfz), w01 = (1 - gfx) * gfz, w11 = gfx * gfz;
      hx += SGX[gq] * w00 + SGX[gq + 1] * w10 + SGX[gq + NX] * w01 + SGX[gq + NX + 1] * w11;
      hz += SGZ[gq] * w00 + SGZ[gq + 1] * w10 + SGZ[gq + NX] * w01 + SGZ[gq + NX + 1] * w11;
    }
    if (seiOn) { let si = ((wx - PX0) * SEI_K) | 0; if (si < 0) si = 0; else if (si > SEI_N) si = SEI_N; hx += SEI[si]; }
    if (whOn) {
      const ex = wx - DRX, ez = wz - DRZ, e2 = ex * ex + ez * ez;
      if (e2 < 7.3) {
        const q = 1 + e2 * 2.8, gg = whA / (q * q);
        hx += gg * ex; hz += gg * ez;
        const e = Math.sqrt(e2) + 1e-3;
        const sp = whS * Math.sin(3 * Math.atan2(ez, ex) + e * 5 - whT) * (1 - e2 / 7.3) / (0.4 + e);
        hx -= ez / e * sp; hz += ex / e * sp;
      }
    }
    // ---- refraction (linearised around the flat surface)
    let ax = WAx[k] + WJxx[k] * hx + WJxz[k] * hz;
    let az = WAz[k] + WJzx[k] * hx + WJzz[k] * hz;
    if (ax > 8) ax = 8; else if (ax < -8) ax = -8;
    if (az > 8) az = 8; else if (az < -8) az = -8;
    // ---- what does the refracted ray hit?  (s = depth below the water surface)
    let fden = 1 - fb * ax; if (fden < 0.3) fden = 0.3;
    let s = (fa + fb * wx - Ls) / fden, type = 0;
    if (ax > 1e-5) { const q = (PX1 - wx) / ax; if (q < s) { s = q; type = 2; } }
    else if (ax < -1e-5) { const q = (PX0 - wx) / ax; if (q < s) { s = q; type = 3; } }
    if (az > 1e-5) { const q = (PZ1 - wz) / az; if (q < s) { s = q; type = 1; } }
    else if (az < -1e-5) { const q = (PZ0 - wz) / az; if (q < s) { s = q; type = 4; } }
    if (s < 0) s = 0;
    const px = wx + s * ax, pz = wz + s * az;
    const pathK = Math.sqrt(1 + ax * ax + az * az);
    const L = s * pathK;
    let fw = pa * (WT[k] + uW + L) * (type === 0 ? (pathK < 4 ? pathK : 4) : 1.6);
    // ---- albedo
    let r, g, b, ao = 1, amb, sunCos, cu, cvv;
    const hd = s;
    if (type === 0) {
      ao = floorAlb(px, pz, fw);
      r = aR; g = aG; b = aB;
      const bx = px - ballX, bz = pz - ballZ, bd = (bx * bx + bz * bz) * blobK;
      if (bd < 4) ao *= 1 - (0.22 / (1 + Dm)) * (1 - bd * 0.25) * (1 - bd * 0.25);
      amb = ambF; sunCos = swCos; cu = px; cvv = pz;
    } else {
      const dd = s + Ls;
      wallAlb(type, (type === 2 || type === 3) ? pz : px, dd, fw);
      r = aR; g = aG; b = aB;
      if (type === 2 || type === 3) { amb = ambW; sunCos = type === 2 ? swR : 0; cvv = s * 0.8 + 37.1; cu = pz; }
      else { sunCos = type === 1 ? 0 : swN; amb = ambW; cu = px; cvv = s * 0.8 + 11.3; }
      const df = (fa + fb * px) - dd;
      if (df < 0.45) { const e = 1 - df / 0.45; ao = 1 - 0.45 * e * e; if (df < 0.035) ao *= 0.2 + 0.8 * clamp((df - 0.015) / fw + 0.5, 0, 1); }
    }
    if (Ls > 0.05) amb *= 1 - 0.35 * smooth(0.2, 3.0, Ls);
    // ---- caustics
    const lvl = fw < 0.03 ? 0 : fw < 0.06 ? 1 : fw < 0.12 ? 2 : 3;
    const n = CN >> lvl, sc = CS / (1 << lvl), mm = n - 1;
    let caus = CAUS[lvlOff[lvl] + ((((cu + 240) * sc) | 0) & mm) + (((((cvv + 240) * sc) | 0) & mm) * n)];
    if (lvl === 3) caus = 1 + (caus - 1) * 0.5;
    if (hd < 0.25) caus = 1 + (caus - 1) * (0.3 + 2.8 * hd);   // very thin water: weak focus
    if (simOn && type === 0) {
      const gx = (px - PX0) * INV_CELL, gz = (pz - PZ0) * INV_CELL;
      if (gx > 0 && gz > 0 && gx < NX - 1 && gz < NZ - 1) {
        let rf = 1 - lapK * LAP[(gx + 0.5 | 0) + (gz + 0.5 | 0) * NX];
        if (rf < 0.25) rf = 0.25; else if (rf > 3) rf = 3;
        caus *= rf;
      }
    }
    // ---- sunlight through the windows (with shadow of the pool edge + ball)
    let sun = 0;
    if (sunCos > 0 && sunK > 0.001) {
      const qx = px - hd * GX - Ls * GAX, qz = pz - hd * GZ - Ls * GAZ;
      let m = sunAt(qx, qz);
      if (m > 0.001) {
        const bx = qx - ballX, bz = qz - ballZ, b2 = bx * bx + bz * bz;
        if (b2 < bR2 * 1.6) m *= smoothB(b2 / bR2);
        sun = m * sunCos * sunK;
      }
    }
    const light = (amb * (1 - ka + ka * caus) + sun * caus) * ao;
    let di = (hd * 120) | 0; if (di >= ABS_N) di = ABS_N - 1;
    r *= light * TR[di]; g *= light * TG[di]; b *= light * TB[di];
    // ---- absorption + in-scattering
    let li = (L * 100) | 0; if (li >= ABS_N) li = ABS_N - 1;
    const tr = TR[li], tg = TG[li], tb = TB[li];
    const scat = scatK * (1 + 1.6 * sunI * WSun[k]) * (Ls > 0.05 ? 1 - 0.3 * smooth(0.2, 3.0, Ls) : 1);
    r = r * tr + SCR * scat * (1 - tr);
    g = g * tg + SCG * scat * (1 - tg);
    b = b * tb + SCB * scat * (1 - tb);
    // ---- reflection
    const inv = 1 / Math.sqrt(1 + hx * hx + hz * hz);
    const nx = -hx * inv, ny = inv, nz = -hz * inv;
    const dn = 2 * (vdx * nx + vdy * ny + vdz * nz);
    const rx = vdx - dn * nx, rz = vdz - dn * nz;
    let ry = vdy - dn * ny; if (ry < 0.03) ry = 0.03;
    let er, eg, eb;
    let ox = wx, oz = wz, poolWall = false;
    if (Ls > 0.004) { const ur = Ls / ry; ox = wx + rx * ur; oz = wz + rz * ur; poolWall = ox < PX0 || ox > PX1 || oz > PZ1 || oz < PZ0; }
    if (poolWall) { er = 0.42 * ambW; eg = 0.5 * ambW; eb = 0.54 * ambW; }
    else if (rz > 0.02) {
      const uu = (WALL_Z - oz) / rz;
      const wy = uu * ry, wxx = ox + uu * rx;
      if (wxx > RWALL_X) {
        const u2 = (RWALL_X - ox) / rx, y2 = u2 * ry;
        if (y2 < CEIL_Y) { const f = 0.30 + 0.02 * y2; er = f * 0.95; eg = f; eb = f * 0.98; }
        else { er = 0.12; eg = 0.13; eb = 0.14; }
      } else if (wy < CEIL_Y) {
        let ei = ((wxx - WX0) * EPPM) | 0; if (ei < 0) ei = 0; else if (ei >= EW) ei = EW - 1;
        const ej = (wy * EPPM) | 0;
        const q = ei + ej * EW; er = ER[q]; eg = EG[q]; eb = EB[q];
        // sun glitter: the reflected ray points at the sun and passes through a window
        const rs = (rx * TSX + ry * TSY + rz * TSZ) * inr(rx, ry, rz);
        if (rs > 0.992 && glK > 0) {
          const mi = ((wxx - WX0) * MPPM) | 0, mj = (wy * MPPM) | 0;
          if (mi >= 0 && mi < MW && mj < MH) {
            let t = (rs - 0.992) * 125; t *= t; t *= t;
            const gl = glK * t * MASK[mi + mj * MW];
            er += gl; eg += gl * 0.96; eb += gl * 0.86;
          }
        }
      } else {
        const u3 = CEIL_Y / ry, cz = oz + u3 * rz;
        let a = (cz + 40) / 3.4; a -= Math.floor(a); a = a < 0.5 ? a : 1 - a;
        let l = 1 - a * a * 30; l = l > 0 ? 0.16 + 0.55 * l * l : 0.16;
        er = l * 0.97; eg = l; eb = l * 1.02;
      }
    } else { er = 0.12; eg = 0.13; eb = 0.14; }
    let F = WF0[k] + WFx[k] * hx + WFz[k] * hz; if (F < 0.02) F = 0.02; else if (F > 1) F = 1;
    r += (er - r) * F; g += (eg - g) * F; b += (eb - b) * F;
    // ---- write
    let ir = (r * 1024) | 0, ig = (g * 1024) | 0, ib = (b * 1024) | 0;
    if (ir > 4095) ir = 4095; if (ig > 4095) ig = 4095; if (ib > 4095) ib = 4095;
    u32[WIdx[k]] = 0xff000000 | (TONE[ib] << 16) | (TONE[ig] << 8) | TONE[ir];
  }
  wCtx.putImageData(wImg, 0, 0);
  lastShadeMs = performance.now() - t0;
}
const TSX = -SUN[0], TSY = -SUN[1], TSZ = -SUN[2];
function inr(x, y, z) { return 1 / Math.sqrt(x * x + y * y + z * z); }
function smoothB(x) { // 0 inside the ball's shadow → 1 outside (x = d²/r²)
  if (x < 0.55) return 0.12; if (x > 1.6) return 1; const t = (x - 0.55) / 1.05; return 0.12 + 0.88 * t * t * (3 - 2 * t);
}

// =====================================================================================
// Static layers
// =====================================================================================
let bgL, fgL, sunL, rayL, rayBox = [0, 0, 1, 1], sunBox = [0, 0, 1, 1];
function boxOf(pts) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const p of pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
  return [x0, y0, x1, y1];
}
function growBox(b, c) { if (c[0] < b[0]) b[0] = c[0]; if (c[1] < b[1]) b[1] = c[1]; if (c[2] > b[2]) b[2] = c[2]; if (c[3] > b[3]) b[3] = c[3]; }
// keep only the bounding box of a full-screen layer (saves canvas memory on iPad)
function crop(L, b) {
  const x0 = clamp(Math.floor((b[0] - 2) * DPR), 0, L.width - 1), y0 = clamp(Math.floor((b[1] - 2) * DPR), 0, L.height - 1);
  const x1 = clamp(Math.ceil((b[2] + 2) * DPR), x0 + 1, L.width), y1 = clamp(Math.ceil((b[3] + 2) * DPR), y0 + 1, L.height);
  const c = mk(x1 - x0, y1 - y0); c.getContext('2d').drawImage(L, x0, y0, x1 - x0, y1 - y0, 0, 0, x1 - x0, y1 - y0);
  L.width = L.height = 0;
  return { cv: c, x: x0, y: y0 };
}
function drawBox(C) { ctx.drawImage(C.cv, C.x, C.y); }
function freeLayers() { for (const L of [bgL, fgL]) if (L) L.width = L.height = 0; for (const C of [sunL, rayL, cloudL]) if (C) C.cv.width = C.cv.height = 0; }
function layer() { const c = mk(W * DPR, H * DPR); const g = c.getContext('2d'); g.setTransform(DPR, 0, 0, DPR, 0, 0); return [c, g]; }

// tiled horizontal plane (yaw 0 ⇒ rows of constant z are horizontal lines)
function paintPlane(g, x0, x1, z0, z1, y, tile, base, varAmt, grout, seed) {
  const R = rng(seed);
  const zStart = Math.max(z0, nearZ(y));
  if (zStart >= z1) return;
  fillPoly3(g, [[x0, y, zStart], [x1, y, zStart], [x1, y, z1], [x0, y, z1]], `rgb(${base[0]},${base[1]},${base[2]})`);
  const zi0 = Math.floor(zStart / tile), zi1 = Math.ceil(z1 / tile);
  for (let zi = zi0; zi < zi1; zi++) {
    const za = Math.max(zi * tile, zStart), zb = Math.min((zi + 1) * tile, z1);
    if (zb <= za) continue;
    const Ya = screenY(y, za), Yb = screenY(y, zb);
    const hpx = Ya - Yb;
    const zcA = zcOf(y, za), zcB = zcOf(y, zb);
    // visible x span
    const xl = Math.max(x0, cam.x + (-40 - cam.cx) * zcA / cam.f), xr = Math.min(x1, cam.x + (W + 40 - cam.cx) * zcA / cam.f);
    const xi0 = Math.floor(xl / tile), xi1 = Math.ceil(xr / tile);
    if (hpx > 1.3) {
      for (let xi = xi0; xi < xi1; xi++) {
        const xa = Math.max(xi * tile, x0), xb = Math.min((xi + 1) * tile, x1);
        if (xb <= xa) continue;
        const v = (R() - 0.5) * varAmt;
        const c0 = clamp(base[0] * (1 + v), 0, 255) | 0, c1 = clamp(base[1] * (1 + v), 0, 255) | 0, c2 = clamp(base[2] * (1 + v), 0, 255) | 0;
        g.fillStyle = `rgb(${c0},${c1},${c2})`;
        g.beginPath();
        g.moveTo(cam.cx + cam.f * (xa - cam.x) / zcA, Ya); g.lineTo(cam.cx + cam.f * (xb - cam.x) / zcA, Ya);
        g.lineTo(cam.cx + cam.f * (xb - cam.x) / zcB, Yb); g.lineTo(cam.cx + cam.f * (xa - cam.x) / zcB, Yb);
        g.closePath(); g.fill();
      }
    }
    // grout
    const a = clamp((hpx - 0.8) / 6, 0, 1) * grout[3];
    if (a > 0.02) {
      g.strokeStyle = `rgba(${grout[0]},${grout[1]},${grout[2]},${a})`;
      g.lineWidth = clamp(cam.f * 0.006 / zcA, 0.35, 2.5);
      g.beginPath();
      if (za === zi * tile) { g.moveTo(-50, Ya); g.lineTo(W + 50, Ya); }
      for (let xi = xi0; xi <= xi1; xi++) {
        const x = xi * tile; if (x < x0 || x > x1) continue;
        g.moveTo(cam.cx + cam.f * (x - cam.x) / zcA, Ya); g.lineTo(cam.cx + cam.f * (x - cam.x) / zcB, Yb);
      }
      g.stroke();
    }
  }
}

// overflow grating strip.  dir 'x': slats run across z (strip along x); 'z': strip along z
function paintGrating(g, x0, x1, z0, z1, along) {
  const y = DECK_Y - 0.005;
  const zS = Math.max(z0, nearZ(y)); if (zS >= z1) return;
  fillPoly3(g, [[x0, y, zS], [x1, y, zS], [x1, y, z1], [x0, y, z1]], '#9ea9ad');
  const pitch = 0.035;
  if (along === 'x') {
    // slats perpendicular to the edge (lines of constant x)
    const Ya = screenY(y, zS), Yb = screenY(y, z1);
    const zcA = zcOf(y, zS), zcB = zcOf(y, z1);
    const spacing = cam.f * pitch / zcA;
    if (spacing > 2.2) {
      g.fillStyle = '#e4e9ea';
      const xl = Math.max(x0, cam.x + (-40 - cam.cx) * zcA / cam.f), xr = Math.min(x1, cam.x + (W + 40 - cam.cx) * zcA / cam.f);
      for (let x = Math.floor(xl / pitch) * pitch; x < xr; x += pitch) {
        const xa = x + pitch * 0.18, xb = x + pitch * 0.82;
        g.beginPath();
        g.moveTo(cam.cx + cam.f * (xa - cam.x) / zcA, Ya); g.lineTo(cam.cx + cam.f * (xb - cam.x) / zcA, Ya);
        g.lineTo(cam.cx + cam.f * (xb - cam.x) / zcB, Yb); g.lineTo(cam.cx + cam.f * (xa - cam.x) / zcB, Yb);
        g.closePath(); g.fill();
      }
    } else {
      fillPoly3(g, [[x0, y, zS], [x1, y, zS], [x1, y, z1], [x0, y, z1]], 'rgba(222,228,230,0.72)');
    }
  } else {
    // strip along z: slats are lines of constant z → horizontal bands
    for (let z = Math.floor(zS / pitch) * pitch; z < z1; z += pitch) {
      const za = Math.max(z + pitch * 0.18, zS), zb = Math.min(z + pitch * 0.82, z1); if (zb <= za) continue;
      const Ya = screenY(y, za), Yb = screenY(y, zb);
      if (Ya - Yb < 0.5) { fillPoly3(g, [[x0, y, za], [x1, y, za], [x1, y, zb], [x0, y, zb]], 'rgba(222,228,230,0.7)'); continue; }
      fillPoly3(g, [[x0, y, za], [x1, y, za], [x1, y, zb], [x0, y, zb]], '#e4e9ea');
    }
  }
}

// strip-blit a far-wall texture: rows of constant height map to horizontal screen lines
function blitWall(g, src, ya, yb) {
  const rows = Math.ceil((yb - ya) * WPPM / 2);
  for (let k = 0; k < rows; k++) {
    const y0 = ya + k * 2 / WPPM, y1 = Math.min(yb, ya + (k + 1) * 2 / WPPM);
    const Y0 = screenY(y0, WALL_Z), Y1 = screenY(y1, WALL_Z);
    if (Y0 < -2 || Y1 > H + 2) continue;
    const zc = zcOf((y0 + y1) / 2, WALL_Z);
    const xl = cam.cx + cam.f * (WX0 - cam.x) / zc, xr = cam.cx + cam.f * (WX1 - cam.x) / zc;
    g.drawImage(src, 0, (CEIL_Y - y1) * WPPM, src.width, (y1 - y0) * WPPM, xl, Y1 - 0.4, xr - xl, Y0 - Y1 + 0.8);
  }
}
let cloudL, cloudBox = [0, 0, 1, 1];
function paintClouds() {
  const [c, g] = layer();
  blitWall(g, cloudCv, WIN_Y0 - 0.05, WIN_Y1 + 0.05);
  cloudBox = [0, Math.max(0, screenY(WIN_Y1 + 0.1, WALL_Z)), W, Math.min(H, screenY(WIN_Y0 - 0.1, WALL_Z))];
  cloudL = crop(c, cloudBox);
}
function paintBackground() {
  const [c, g] = layer();
  // ceiling (rarely visible)
  fillPoly3(g, [[-60, CEIL_Y, cam.z + 0.5], [RWALL_X, CEIL_Y, cam.z + 0.5], [RWALL_X, CEIL_Y, WALL_Z], [-60, CEIL_Y, WALL_Z]], '#8a9294');
  // far wall: strip-blit the wall texture (rows of constant height are horizontal on screen)
  blitWall(g, wallCv, 0, CEIL_Y);
  // right hall wall
  {
    const z0 = cam.z - 6;
    fillPoly3(g, [[RWALL_X, 0, z0], [RWALL_X, 0, WALL_Z], [RWALL_X, CEIL_Y, WALL_Z], [RWALL_X, CEIL_Y, z0]], '#b4b9b8');
    fillPoly3(g, [[RWALL_X, 0, z0], [RWALL_X, 0, WALL_Z], [RWALL_X, 1.0, WALL_Z], [RWALL_X, 1.0, z0]], '#aac0c7');
    fillPoly3(g, [[RWALL_X, 0, z0], [RWALL_X, 0, WALL_Z], [RWALL_X, 0.12, WALL_Z], [RWALL_X, 0.12, z0]], '#66767d');
    g.strokeStyle = 'rgba(70,80,84,0.3)'; g.lineWidth = 1;
    for (let z = Math.ceil(z0 / 1.2) * 1.2; z < WALL_Z; z += 1.2) {
      const sp = projPoly([[RWALL_X, 1.0, z], [RWALL_X, CEIL_Y, z]]);
      if (sp.length === 2) { g.beginPath(); g.moveTo(sp[0][0], sp[0][1]); g.lineTo(sp[1][0], sp[1][1]); g.stroke(); }
    }
    // corner shading
    const a = proj(RWALL_X, 0, WALL_Z), b = proj(RWALL_X, CEIL_Y, WALL_Z);
    const sh = g.createLinearGradient(a[0], 0, a[0] + 60, 0);
    sh.addColorStop(0, 'rgba(40,50,55,0.25)'); sh.addColorStop(1, 'rgba(40,50,55,0)');
    g.fillStyle = sh; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.lineTo(b[0] + 80, b[1]); g.lineTo(a[0] + 80, a[1]); g.closePath(); g.fill();
  }
  // decks (water-side band darker = wet)
  const deck = [196, 190, 178], grout = [140, 134, 124, 0.55];
  paintPlane(g, -60, RWALL_X, PZ1 + GUT, WALL_Z, DECK_Y, 0.3, deck, 0.07, grout, 11);
  paintPlane(g, PX1 + GUT, RWALL_X, PZ0 - GUT, PZ1 + GUT, DECK_Y, 0.3, deck, 0.07, grout, 12);
  paintPlane(g, -60, PX0 - GUT, PZ0 - GUT, PZ1 + GUT, DECK_Y, 0.3, deck, 0.07, grout, 14);
  paintPlane(g, -60, RWALL_X, cam.z - 6, PZ0 - GUT, DECK_Y, 0.3, deck, 0.07, grout, 13);
  // wet sheen near the pool on the far deck
  {
    const Ya = screenY(DECK_Y, PZ1 + GUT), Yb = screenY(DECK_Y, PZ1 + GUT + 1.0);
    const wg = g.createLinearGradient(0, Ya, 0, Yb);
    wg.addColorStop(0, 'rgba(70,90,100,0.28)'); wg.addColorStop(1, 'rgba(70,90,100,0)');
    fillPoly3(g, [[-60, DECK_Y, PZ1 + GUT], [PX1 + GUT, DECK_Y, PZ1 + GUT], [PX1 + GUT + 1, DECK_Y, PZ1 + GUT + 1], [-60, DECK_Y, PZ1 + GUT + 1]], wg);
  }
  // wet patches (splashed water) on the decks
  {
    const R = rng(23);
    const blob = (x, z, r, a) => {
      const pts = []; const n = 40, p1 = R() * TAU, p2 = R() * TAU, k1 = 0.18 + 0.12 * R(), k2 = 0.1 * R();
      for (let i = 0; i < n; i++) { const t = i / n * TAU; const rr = r * (1 + k1 * Math.sin(2 * t + p1) + k2 * Math.sin(3 * t + p2)); pts.push([x + Math.cos(t) * rr * 1.5, DECK_Y, z + Math.sin(t) * rr]); }
      fillPoly3(g, pts, `rgba(90,96,98,${a})`);
      // faint sheen inside the puddle
      fillPoly3(g, pts.map(q => [x + (q[0] - x) * 0.55, DECK_Y, z + (q[2] - z) * 0.55 - r * 0.15]), `rgba(235,240,240,${a * 0.6})`);
    };
    for (let i = 0; i < 9; i++) blob(cam.x - 6 + R() * 12, PZ0 - GUT - 0.25 - R() * 1.1, 0.08 + R() * 0.16, 0.06);
    for (let i = 0; i < 20; i++) blob(PX0 + R() * (PX1 - PX0 + 2), PZ1 + GUT + 0.1 + R() * 1.0, 0.08 + R() * 0.2, 0.08);
    for (let i = 0; i < 6; i++) blob(PX1 + GUT + 0.1 + R() * 1.0, R() * 10, 0.08 + R() * 0.15, 0.08);
  }
  // wall/deck contact shadow
  {
    const Ya = screenY(DECK_Y, WALL_Z), Yb = screenY(DECK_Y, WALL_Z - 0.8);
    const wg = g.createLinearGradient(0, Ya, 0, Yb);
    wg.addColorStop(0, 'rgba(40,45,48,0.35)'); wg.addColorStop(1, 'rgba(40,45,48,0)');
    fillPoly3(g, [[-60, DECK_Y, WALL_Z - 0.8], [RWALL_X, DECK_Y, WALL_Z - 0.8], [RWALL_X, DECK_Y, WALL_Z], [-60, DECK_Y, WALL_Z]], wg);
  }
  // under-water region placeholder (deep blue) — hidden by the water layer
  fillPoly3(g, [[PX0, 0, PZ0], [PX1, 0, PZ0], [PX1, 0, PZ1], [PX0, 0, PZ1]], '#1b5e86');
  bgL = c;
}

function paintForeground() {
  const [c, g] = layer();
  // gratings
  paintGrating(g, PX0 - GUT, PX1 + GUT, PZ1, PZ1 + GUT, 'x');
  paintGrating(g, PX1, PX1 + GUT, PZ0 - GUT, PZ1 + GUT, 'z');
  paintGrating(g, PX0 - GUT, PX0, PZ0 - GUT, PZ1 + GUT, 'z');
  paintGrating(g, PX0 - GUT, PX1 + GUT, PZ0 - GUT, PZ0, 'x');
  // white lip along the water edge + thin shadow line on the water side
  const lip = (pts, w) => { const sp = projPoly(pts); if (sp.length < 2) return; g.beginPath(); g.moveTo(sp[0][0], sp[0][1]); for (let i = 1; i < sp.length; i++) g.lineTo(sp[i][0], sp[i][1]); g.lineWidth = w; g.stroke(); };
  g.lineCap = 'round';
  g.strokeStyle = 'rgba(245,248,248,0.95)';
  lip([[PX0 - 0.01, DECK_Y, PZ1 + 0.01], [PX1 + 0.01, DECK_Y, PZ1 + 0.01]], 1.6);
  lip([[PX1 + 0.01, DECK_Y, PZ1 + 0.01], [PX1 + 0.01, DECK_Y, PZ0 - 0.01]], 2.0);
  lip([[PX0 - 0.01, DECK_Y, PZ1 + 0.01], [PX0 - 0.01, DECK_Y, PZ0 - 0.01]], 2.0);
  // near lip (closer → thicker)
  {
    const sp = projPoly([[PX0 - 0.06, DECK_Y, PZ0 - 0.06], [PX1 + 0.06, DECK_Y, PZ0 - 0.06], [PX1 + 0.06, DECK_Y, PZ0], [PX0 - 0.06, DECK_Y, PZ0]]);
    if (sp.length > 2) { pathPoly(g, sp); g.fillStyle = '#f2f5f5'; g.fill(); }
  }
  // ladder hand rails (stainless) on the far side
  for (const sgn of [-1, 1]) {
    const x = LADDER_X + sgn * LADDER_HW;
    const pts = [];
    const zBase = PZ1 + GUT + 0.28, zDrop = PZ1 - 0.12, top = 0.92;
    for (let i = 0; i <= 10; i++) pts.push([x, DECK_Y + (top - 0.18 - DECK_Y) * (i / 10), zBase]);
    for (let i = 0; i <= 16; i++) { const a = Math.PI * i / 16; const zc = (zBase + zDrop) / 2, rz = (zBase - zDrop) / 2; pts.push([x, top - 0.18 + Math.sin(a) * 0.18, zc + Math.cos(a) * rz]); }
    for (let i = 0; i <= 10; i++) pts.push([x, top - 0.18 - (top - 0.18) * (i / 10), zDrop]);
    const sp = pts.map(p => proj(p[0], p[1], p[2]));
    const wpx = cam.f * 0.042 / sp[0][2];
    const draw = (col, w, off) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); sp.forEach((p, i) => i ? g.lineTo(p[0] + off, p[1]) : g.moveTo(p[0] + off, p[1])); g.stroke(); };
    draw('rgba(40,48,52,0.55)', wpx + 1.4, 0.6);
    draw('#9aa3a7', wpx, 0);
    draw('rgba(255,255,255,0.85)', Math.max(0.6, wpx * 0.3), -wpx * 0.18);
    // base plate
    const bp = proj(x, DECK_Y, zBase);
    g.fillStyle = 'rgba(150,158,160,0.9)'; g.beginPath(); g.ellipse(bp[0], bp[1], wpx * 1.6, wpx * 0.5, 0, 0, TAU); g.fill();
  }
  fgL = c;
}

// sunlight patches on the far deck (alpha follows sun intensity)
function paneList(fn) {
  const mp = COL_P / 4;
  for (let bay = Math.floor((WX0 - COL_OFF) / COL_P); bay * COL_P + COL_OFF < WX1; bay++) {
    const bx = COL_OFF + bay * COL_P;
    for (let m = 0; m < 4; m++) {
      let xa = bx + m * mp + MUL_W / 2, xb = bx + (m + 1) * mp - MUL_W / 2;
      if (m === 0) xa = bx + COL_W / 2; if (m === 3) xb = bx + COL_P - COL_W / 2;
      fn(xa, xb, WIN_Y0 + 0.05, TRANSOM_Y - 0.06); fn(xa, xb, TRANSOM_Y + 0.06, WIN_Y1 - 0.08);
    }
  }
}
function onPlane(x, y, z, py) { const l = (y - py) / -SUN[1]; return [x + l * SUN[0], py, z + l * SUN[2]]; }
function paintSunDeck() {
  const [c, g] = layer();
  // clip to the far deck + right deck
  g.save();
  const clipA = projPoly([[-60, DECK_Y, PZ1], [PX1 + GUT, DECK_Y, PZ1], [PX1 + GUT, DECK_Y, PZ0 - GUT], [RWALL_X, DECK_Y, PZ0 - GUT], [RWALL_X, DECK_Y, WALL_Z], [-60, DECK_Y, WALL_Z]]);
  pathPoly(g, clipA); g.clip();
  sunBox = boxOf(clipA);
  paneList((xa, xb, ya, yb) => {
    const q = [onPlane(xa, ya, WALL_Z, DECK_Y), onPlane(xb, ya, WALL_Z, DECK_Y), onPlane(xb, yb, WALL_Z, DECK_Y), onPlane(xa, yb, WALL_Z, DECK_Y)];
    if (Math.max(q[0][0], q[1][0], q[2][0], q[3][0]) < cam.x - 40) return;
    fillPoly3(g, q, 'rgba(255,236,200,0.55)');
  });
  g.restore();
  sunBox[1] = Math.max(sunBox[1], screenY(DECK_Y, WALL_Z) - 2);
  sunL = crop(c, sunBox);
}
function hull(pts) {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  up.pop(); lo.pop(); return lo.concat(up);
}
function paintRays() {
  const [c, g] = layer();
  g.globalCompositeOperation = 'lighter';
  rayBox = [1e9, 1e9, -1e9, -1e9];
  paneList((xa, xb, ya, yb) => {
    const w = [[xa, ya, WALL_Z], [xb, ya, WALL_Z], [xb, yb, WALL_Z], [xa, yb, WALL_Z]];
    const f = w.map(p => onPlane(p[0], p[1], p[2], 0));
    const all = w.concat(f).map(p => { const s = proj(p[0], p[1], p[2]); return [s[0], s[1], s[2]]; });
    if (all.some(p => p[2] <= 0.1)) return;
    const hs = hull(all.map(p => [p[0], p[1]]));
    const xs = hs.map(p => p[0]); if (Math.max(...xs) < -50 || Math.min(...xs) > W + 50) return;
    const cw = proj((xa + xb) / 2, (ya + yb) / 2, WALL_Z);
    const fm = onPlane((xa + xb) / 2, (ya + yb) / 2, WALL_Z, 0); const cf = proj(fm[0], fm[1], fm[2]);
    const gr = g.createLinearGradient(cw[0], cw[1], cf[0], cf[1]);
    gr.addColorStop(0, 'rgba(255,244,218,0.095)'); gr.addColorStop(0.6, 'rgba(255,244,218,0.05)'); gr.addColorStop(1, 'rgba(255,244,218,0.0)');
    g.fillStyle = gr; pathPoly(g, hs); g.fill();
    growBox(rayBox, boxOf(hs));
  });
  rayBox = [Math.max(0, rayBox[0]), Math.max(0, rayBox[1]), Math.min(W, rayBox[2]), Math.min(H, rayBox[3])];
  rayL = crop(c, rayBox[2] > rayBox[0] ? rayBox : [0, 0, 1, 1]);
}

// =====================================================================================
// Toys: beach ball (small per-pixel sphere), float rings, rubber ducks, the drain's bobber
// =====================================================================================
const BALL_COLS = [[226, 46, 40], [250, 250, 246], [36, 104, 214], [250, 206, 40], [250, 250, 246], [40, 170, 96]].map(c => c.map(s2l));
let bCv = mk(8, 8), bCtx = bCv.getContext('2d'), bImg = null;
function drawBall(g) {
  const p = proj(ball.x, ball.y, ball.z);
  if (p[2] < 0.3) return;
  const rS = cam.f * ball.r / p[2];
  const size = clamp(Math.ceil(rS * 2 * DPR) + 2, 8, 160);
  if (bCv.width !== size) { bCv = mk(size, size); bCtx = bCv.getContext('2d'); bImg = bCtx.createImageData(size, size); }
  if (!bImg) bImg = bCtx.createImageData(size, size);
  const d = bImg.data, M = ball.M, sp = cam.sp, cp = cam.cp, sunI = st.sunI;
  const half = (size - 2) / 2, c0 = size / 2;
  const wsy = ball.wy;   // water surface at the ball (-1e9 when dry)
  const lw = [0, 0.45, 0.89];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + 0.5 - c0) / half, v = (y + 0.5 - c0) / half, rr = u * u + v * v;
    const o = (x + y * size) * 4;
    if (rr > 1.05) { d[o + 3] = 0; continue; }
    const nz = Math.sqrt(Math.max(0, 1 - rr));
    const nwx = u, nwy = -v * cp + nz * sp, nwz = -v * sp - nz * cp;
    const wy = ball.y + ball.r * nwy;
    const lx = M[0] * nwx + M[3] * nwy + M[6] * nwz, ly = M[1] * nwx + M[4] * nwy + M[7] * nwz, lz = M[2] * nwx + M[5] * nwy + M[8] * nwz;
    let col;
    if (Math.abs(ly) > 0.94) col = BALL_COLS[1];
    else { const a = Math.atan2(lz, lx) / TAU + 0.5; col = BALL_COLS[(a * 6 | 0) % 6]; }
    const ndl = -(nwx * SUN[0] + nwy * SUN[1] + nwz * SUN[2]);
    const lit = 0.34 + 0.32 * (nwy * 0.5 + 0.5) + (ndl > 0 ? ndl * 1.5 * sunI : 0);
    const vy = -sp, vz = cp; const vn = vy * nwy + vz * nwz;
    const rx = -2 * vn * nwx, ry = vy - 2 * vn * nwy, rz = vz - 2 * vn * nwz;
    const sw = Math.max(0, rx * lw[0] + ry * lw[1] + rz * lw[2]);
    const spec = Math.pow(sw, 24) * 0.9 + Math.pow(Math.max(0, -(rx * SUN[0] + ry * SUN[1] + rz * SUN[2])), 60) * 2.5 * sunI;
    const fr = 0.04 + 0.5 * Math.pow(1 - nz, 4);
    let r = col[0] * lit + spec + fr * 0.5, gg = col[1] * lit + spec + fr * 0.55, b = col[2] * lit + spec + fr * 0.6;
    let a = rr > 1 ? clamp((1.05 - rr) / 0.05, 0, 1) : 1;
    if (wy < wsy) { const dd = clamp((wsy - wy) / 0.12, 0, 1); r *= 0.35 - 0.1 * dd; gg *= 0.72 - 0.1 * dd; b *= 0.85; a *= 0.8; }
    d[o] = TONE[Math.min(4095, (r * 1024) | 0)]; d[o + 1] = TONE[Math.min(4095, (gg * 1024) | 0)]; d[o + 2] = TONE[Math.min(4095, (b * 1024) | 0)]; d[o + 3] = (a * 255) | 0;
  }
  bCtx.putImageData(bImg, 0, 0);
  const sz = size / DPR;
  if (wsy > -50 && ball.state === 'swim' && !ball.beached) {
    // reflection (faint, mirrored) + meniscus ring
    const pr = proj(ball.x, 2 * wsy - ball.y, ball.z);
    g.save(); g.globalAlpha = 0.08; g.translate(pr[0], pr[1] - sz * 0.08); g.scale(1, -0.75);
    g.drawImage(bCv, -sz / 2, -sz / 2, sz, sz); g.restore();
    ellipseOn(g, ball.x, wsy, ball.z, ball.r * 0.92, 'rgba(10,40,60,0.18)');
  } else if (ball.state !== 'air') {
    ellipseOn(g, ball.x, ball.y - ball.r + 0.01, ball.z, ball.r * 0.8, 'rgba(20,40,50,0.22)');
  } else {
    // flying: soft shadow on whatever is below
    const gy = groundY(ball.x, ball.z);
    if (gy > -50) ellipseOn(g, ball.x, gy, ball.z, ball.r * clamp(0.9 - (ball.y - gy) * 0.2, 0.3, 0.9), 'rgba(20,40,50,0.16)');
  }
  g.drawImage(bCv, p[0] - sz / 2, p[1] - sz / 2, sz, sz);
}
// filled horizontal circle (world) — shadows, meniscus rings
function ellipseOn(g, x, y, z, r, col) {
  g.beginPath();
  for (let i = 0; i < 20; i++) { const a = i / 20 * TAU; const q = proj(x + Math.cos(a) * r, y, z + Math.sin(a) * r); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }
  g.closePath(); g.fillStyle = col; g.fill();
}
// top surface under a point: water, floor or deck
function groundY(x, z) {
  if (x > PX0 && x < PX1 && z > PZ0 && z < PZ1) {
    const fy = -floorAt(x);
    if (pool.V > 0.004) return Math.max(fy, surfY(x, z));
    return fy;
  }
  return DECK_Y;
}

const RING_COLS = ['#ff6f9f', '#ffc21f', '#35c27a'];
const toys = [ball];
[[-3.4, 3.0], [0.9, 2.3], [-5.8, 6.2]].forEach((p, i) => toys.push({
  kind: 'ring', x: p[0], z: p[1], y: 0.02, vx: 0, vz: 0, vy: 0, r: 0.42, draft: 0.12, rest: 0.06, lift: 0.02,
  col: RING_COLS[i], ang: i * 0.7, state: 'swim', t: 0, wy: 0, ph: i * 2.1 + 1, dunk: 0, beached: false, slideV: 0,
}));
const ducks = [];
const DUCK_MAX = 6;
let ducksHome = DUCK_MAX;
function newDuck() {
  return { kind: 'duck', x: 0, z: 0, y: 0, vx: 0, vz: 0, vy: 0, r: 0.19, draft: 0.05, rest: 0.0, lift: 0.0, face: 1, tilt: 0,
    state: 'air', t: 0, wy: 0, ph: Math.random() * TAU, dunk: 0, beached: false, slideV: 0, hop: 0 };
}
const bob = { x: DRX + 0.35, z: DRZ - 0.15, y: 0, vx: 0, vz: 0, pop: 0 };

function seicheSlope(x) { let i = ((x - PX0) * SEI_K) | 0; if (i < 0) i = 0; else if (i > SEI_N) i = SEI_N; return SEI[i]; }

function stepToy(o, dt) {
  o.t += dt;
  if (o.kind === 'duck' && o.hop > 0) o.hop = Math.max(0, o.hop - dt);
  if (o.state === 'air') {
    o.vy -= 9.8 * dt; o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt;
    if (o.kind === 'ball') rotBall([o.vz, 0.3, -o.vx], 6 * dt);
    if (o.kind === 'ring') o.ang += dt * 3;
    const inPool = o.x > PX0 + 0.05 && o.x < PX1 - 0.05 && o.z > PZ0 + 0.05 && o.z < PZ1 - 0.05;
    if (inPool) {
      const fy = -floorAt(o.x), wet = pool.V > 0.004;
      const wy = wet ? surfY(o.x, o.z) : -1e9;
      const top = Math.max(fy + o.rest, wy + o.lift);
      if (o.vy < 0 && o.y <= top) {
        if (wy > fy + 0.03) {
          splashAt(o.x, o.z, o.kind === 'duck' ? 0.55 : o.kind === 'ring' ? 0.8 : 1.0);
          o.vy = 0; o.y = top; o.state = 'swim'; o.vx *= 0.3; o.vz *= 0.3;
        } else if (o.kind === 'ball' && o.vy < -2.2) {
          o.y = top; o.vy = -o.vy * 0.6; boing(0.5 + Math.min(0.5, -o.vy * 0.05)); sparkAt(o.x, fy, o.z, 4, '255,250,220');
        } else {
          o.y = top; o.vy = 0; o.state = 'swim'; o.vx *= 0.5; o.vz *= 0.5; tok(0.05);
        }
      }
    } else if (o.z < PZ0 - GUT * 0.5 || o.z > PZ1 + GUT * 0.5 || o.x < PX0 - GUT * 0.5 || o.x > PX1 + GUT * 0.5) {
      if (o.vy < 0 && o.y <= DECK_Y + o.rest) {
        o.y = DECK_Y + (o.kind === 'ball' ? o.r : 0); o.vx = o.vz = o.vy = 0; o.state = 'deck'; o.t = 0; tok(0.06);
        if (o.kind === 'duck') o.homeT = 1.6;
      }
    } else if (o.vy < 0 && o.y < DECK_Y + 0.05) {
      // landed on the gutter: hop over it into the pool
      o.vy = 1.2; o.vz = o.z < PZ0 + 0.5 ? 0.8 : o.z > PZ1 - 0.5 ? -0.8 : o.vz; o.vx = o.x < PX0 + 0.5 ? 0.8 : o.x > PX1 - 0.5 ? -0.8 : o.vx;
    }
    return;
  }
  if (o.state === 'deck') {
    if (o.kind === 'duck') { o.homeT -= dt; if (o.homeT <= 0) duckHome(o); }
    return;
  }
  if (o.state !== 'swim') return;
  const F = floorAt(o.x), fy = -F;
  const wet = pool.V > 0.004;
  const wy = wet ? surfY(o.x, o.z) : -1e9;
  o.wy = wy;
  if (o.dunk > 0) {
    // ball pushed under: sink a little, then shoot up out of the water
    o.dunk += dt;
    o.y += (wy - 0.42 - o.y) * Math.min(1, dt * 9);
    if (o.dunk > 0.42) {
      o.dunk = 0; o.state = 'air'; o.vy = 6.2 + Math.random() * 0.8; o.vx = (Math.random() - 0.5) * 0.6; o.vz = (Math.random() - 0.5) * 0.6;
      splashAt(o.x, o.z, 1.6); award('dunk', o.x, wy + 0.6, o.z);
    }
    return;
  }
  const depth = wy - fy;
  const sp = Math.hypot(o.vx, o.vz);
  if (depth > o.draft) {
    if (o.beached) {
      o.beached = false;
      if (o.slideV > 0.55) { splashAt(o.x, o.z, 0.9); award('slide', o.x, wy, o.z); whee(); }
      o.slideV = 0;
    }
    o.y += (wy + o.lift - o.y) * Math.min(1, dt * 6);
    o.vx += (Math.sin(now * 0.13 + o.ph) * 0.012 - o.vx * 0.25) * dt;
    o.vz += (Math.cos(now * 0.11 + o.ph * 1.3) * 0.010 - o.vz * 0.25) * dt;
    // floats slide down the sloshing water
    o.vx += -seicheSlope(o.x) * 9.8 * 0.9 * dt;
    if (pool.whirl > 0.02) {
      const ex = o.x - DRX, ez = o.z - DRZ, e = Math.hypot(ex, ez) + 1e-3;
      if (e < 4.5) {
        const k = pool.whirl * clamp(1.2 - e / 4.5, 0, 1);
        const tv = 1.3 * k / (0.5 + e * 0.5);                     // swirl
        const rv = e > 1.0 ? -0.35 * k : 0.5 * k * (1.0 - e);      // drawn in, but kept circling
        const wx = -ez / e * tv + ex / e * rv, wz = ex / e * tv + ez / e * rv;
        o.vx += (wx - o.vx) * Math.min(1, dt * 2.2); o.vz += (wz - o.vz) * Math.min(1, dt * 2.2);
      }
    }
    o.vx *= Math.exp(-dt * 0.35); o.vz *= Math.exp(-dt * 0.35);
  } else {
    // resting on the movable floor: slides down a tilted floor
    o.beached = true;
    const gy = fy + o.rest;
    if (o.y > gy + 0.005) { o.vy -= 9.8 * dt; o.y += o.vy * dt; if (o.y < gy) { o.y = gy; o.vy = 0; } }
    else { o.y = gy; o.vy = 0; }
    o.vx += 9.8 * pool.fb * 3.2 * dt;
    o.vx *= Math.exp(-dt * 0.35); o.vz *= Math.exp(-dt * 2.0);
    o.slideV = Math.max(o.slideV * Math.exp(-dt * 0.5), Math.abs(o.vx));
    if (Math.abs(o.vx) > 0.5 && Math.random() < dt * 20) sparkAt(o.x, gy - o.rest, o.z, 1, '255,255,240');
    if (o.kind === 'ball') { const s2 = Math.hypot(o.vx, o.vz); rotBall([o.vz, 0, -o.vx], s2 / o.r * dt); }
  }
  // walls
  const m = o.r + 0.05;
  if (o.x < PX0 + m) { o.x = PX0 + m; o.vx = Math.abs(o.vx) * 0.5; }
  if (o.x > PX1 - m) { o.x = PX1 - m; o.vx = -Math.abs(o.vx) * 0.5; }
  if (o.z < PZ0 + m) { o.z = PZ0 + m; o.vz = Math.abs(o.vz) * 0.5; }
  if (o.z > PZ1 - m) { o.z = PZ1 - m; o.vz = -Math.abs(o.vz) * 0.5; }
  if (sp > 3) { o.vx *= 3 / sp; o.vz *= 3 / sp; }
  o.x += o.vx * dt; o.z += o.vz * dt;
  if (o.kind === 'ball' && !o.beached) rotBall([o.vz, 0.25, -o.vx], (sp / o.r) * dt + o.spin * dt * 0.2);
  if (o.kind === 'ring') o.ang += (o.vx * 0.3 + pool.whirl * 0.8) * dt;
  if (o.kind === 'duck') {
    if (Math.abs(o.vx) > 0.03) o.face += ((o.vx > 0 ? 1 : -1) - o.face) * Math.min(1, dt * 4);
    o.tilt = -seicheSlope(o.x) * 4 + Math.sin(now * 2.1 + o.ph) * 0.05 + (o.beached ? pool.fb * 2.5 : 0);
  }
}
// keep floating things apart
function separateToys() {
  const list = toys.concat(ducks).filter(o => o.state === 'swim');
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j], dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), m = (a.r + b.r) * 0.85;
    if (d < m && d > 1e-4) { const k = (m - d) * 0.5 / d; a.x -= dx * k; a.z -= dz * k; b.x += dx * k; b.z += dz * k; const rv = (b.vx - a.vx) * dx + (b.vz - a.vz) * dz; if (rv < 0) { const q = rv / (d * d) * 0.5; a.vx += dx * q; a.vz += dz * q; b.vx -= dx * q; b.vz -= dz * q; } }
  }
}
// throw a toy along an arc to (tx, ty, tz) in time T
function launch(o, tx, ty, tz, T) {
  o.vx = (tx - o.x) / T; o.vz = (tz - o.z) / T; o.vy = (ty - o.y + 0.5 * 9.8 * T * T) / T; o.state = 'air'; o.t = 0; o.beached = false;
}
function duckHome(o) {
  const i = ducks.indexOf(o); if (i >= 0) ducks.splice(i, 1);
  ducksHome = Math.min(DUCK_MAX, ducksHome + 1); squeak(0.7);
  const b = UI.basket; sparks.push({ x: b.x, y: b.y - b.r, vx: 0, vy: -40, life: 0.6, t: 0, col: '255,240,150', s: 3 });
}

// float ring: a torus drawn as coloured strokes around its centre line
function drawRing(g, o) {
  const yTop = o.y + 0.05;
  const pc = proj(o.x, yTop, o.z); if (pc[2] < 0.3) return;
  const R = 0.3, N = 32, lw = cam.f * 0.2 / pc[2];
  const pts = [];
  for (let i = 0; i <= N; i++) { const a = i / N * TAU + o.ang; pts.push(proj(o.x + Math.cos(a) * R, yTop, o.z + Math.sin(a) * R)); }
  const path = (i0, i1, dy) => { g.beginPath(); for (let i = i0; i <= i1; i++) { const q = pts[i]; i === i0 ? g.moveTo(q[0], q[1] + dy) : g.lineTo(q[0], q[1] + dy); } };
  g.save(); g.lineJoin = 'round';
  // contact shadow / dark ring on the water
  g.strokeStyle = o.state === 'swim' && !o.beached ? 'rgba(10,45,75,0.25)' : 'rgba(30,40,45,0.25)'; g.lineWidth = lw * 1.05;
  path(0, N, lw * 0.32); g.stroke();
  // body
  g.lineCap = 'butt';
  for (let s = 0; s < 8; s++) { g.strokeStyle = s % 2 ? '#fff8ee' : o.col; g.lineWidth = lw; path(s * 4, s * 4 + 4, 0); g.stroke(); }
  // shading: darker lower rim, bright upper highlight
  g.lineCap = 'round';
  g.strokeStyle = 'rgba(40,20,40,0.16)'; g.lineWidth = lw * 0.32; path(0, N, lw * 0.3); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = Math.max(1, lw * 0.16); path(0, N, -lw * 0.24); g.stroke();
  g.restore();
}
function drawDuck(g, o) {
  const p = proj(o.x, o.y, o.z); if (p[2] < 0.3) return;
  const s = cam.f * 0.36 / p[2];
  const hop = o.hop > 0 ? Math.sin(o.hop / 0.4 * Math.PI) * s * 0.4 : 0;
  g.save(); g.translate(p[0], p[1]);
  g.fillStyle = o.state === 'swim' && !o.beached ? 'rgba(10,45,75,0.22)' : 'rgba(30,40,45,0.2)';
  g.beginPath(); g.ellipse(0, 0, s * 0.52, s * 0.12, 0, 0, TAU); g.fill();
  g.translate(0, -hop); g.scale(o.face >= 0 ? 1 : -1, 1); g.rotate(o.tilt || 0);
  const by = g.createLinearGradient(0, -s * 0.5, 0, 0);
  by.addColorStop(0, '#ffe866'); by.addColorStop(1, '#f2b400');
  g.fillStyle = by;
  g.beginPath(); g.moveTo(-s * 0.38, -s * 0.28); g.lineTo(-s * 0.62, -s * 0.52); g.lineTo(-s * 0.26, -s * 0.44); g.closePath(); g.fill();
  g.beginPath(); g.ellipse(0, -s * 0.2, s * 0.48, s * 0.25, 0, 0, TAU); g.fill();
  g.beginPath(); g.arc(s * 0.25, -s * 0.58, s * 0.21, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(205,140,0,0.7)'; g.lineWidth = Math.max(1, s * 0.035);
  g.beginPath(); g.arc(-s * 0.02, -s * 0.24, s * 0.2, 0.2, 2.2); g.stroke();
  g.fillStyle = '#ff8a1f'; g.beginPath(); g.ellipse(s * 0.48, -s * 0.54, s * 0.13, s * 0.06, 0.1, 0, TAU); g.fill();
  g.fillStyle = '#2b2b33'; g.beginPath(); g.arc(s * 0.3, -s * 0.64, s * 0.038, 0, TAU); g.fill();
  g.fillStyle = '#fff'; g.beginPath(); g.arc(s * 0.312, -s * 0.652, s * 0.013, 0, TAU); g.fill();
  g.fillStyle = 'rgba(255,130,120,0.45)'; g.beginPath(); g.ellipse(s * 0.2, -s * 0.5, s * 0.05, s * 0.03, 0, 0, TAU); g.fill();
  g.restore();
}
// drain plug: red/white bobber on the surface + chain down to the stopper
function updateBob(dt) {
  const wet = pool.V > 0.004;
  const fy = -floorAt(bob.x);
  const wy = wet ? surfY(bob.x, bob.z) : -1e9;
  const top = Math.max(fy + 0.1, wy + 0.04);
  bob.y += (top - bob.y) * Math.min(1, dt * 5);
  const tx = DRX + 0.3 + Math.sin(now * 0.4) * 0.12, tz = DRZ - 0.1 + Math.cos(now * 0.33) * 0.1;
  bob.vx += ((tx - bob.x) * 0.8 - bob.vx * 0.9) * dt; bob.vz += ((tz - bob.z) * 0.8 - bob.vz * 0.9) * dt;
  if (pool.whirl > 0.02) { const ex = bob.x - DRX, ez = bob.z - DRZ, e = Math.hypot(ex, ez) + 1e-3; bob.vx += -ez / e * pool.whirl * 0.8 * dt; bob.vz += ex / e * pool.whirl * 0.8 * dt; }
  bob.x += bob.vx * dt; bob.z += bob.vz * dt;
  bob.pop = Math.max(0, bob.pop - dt);
}
function apparentY(y, wy) { return y < wy ? wy + (y - wy) * 0.75 : y; }
function drawBob(g) {
  const wet = pool.V > 0.004, wy = wet ? surfY(bob.x, bob.z) : -1e9;
  const fy = -floorAt(DRX);
  // chain: to the drain (closed) or to the lifted stopper hanging below the bobber (open)
  const endY = pool.plug ? Math.max(fy + 0.03, bob.y - 0.45) : fy;
  const ex = pool.plug ? bob.x : DRX, ez = pool.plug ? bob.z : DRZ;
  g.save();
  g.strokeStyle = 'rgba(200,210,215,0.55)'; g.lineWidth = 1.4; g.setLineDash([3, 3]);
  g.beginPath();
  for (let i = 0; i <= 10; i++) {
    const t = i / 10, x = bob.x + (ex - bob.x) * t + Math.sin(t * Math.PI) * 0.05, y = bob.y + (endY - bob.y) * t, z = bob.z + (ez - bob.z) * t;
    const q = proj(x, apparentY(y, wy), z); i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]);
  }
  g.stroke(); g.setLineDash([]);
  if (pool.plug) { // the stopper hanging on the chain
    const q = proj(ex, apparentY(endY, wy), ez), rr = cam.f * 0.12 / q[2];
    g.fillStyle = endY < wy ? 'rgba(220,235,240,0.75)' : '#e8eef0';
    g.beginPath(); g.ellipse(q[0], q[1], rr, rr * 0.45, 0, 0, TAU); g.fill();
  }
  const p = proj(bob.x, bob.y, bob.z), r = cam.f * 0.1 / p[2] * (1 + bob.pop * 0.8);
  if (wy > -50 && bob.y < wy + 0.1) { g.fillStyle = 'rgba(10,45,75,0.25)'; g.beginPath(); g.ellipse(p[0], p[1] + r * 0.7, r * 1.25, r * 0.4, 0, 0, TAU); g.fill(); }
  g.fillStyle = '#f4f4f0'; g.beginPath(); g.arc(p[0], p[1], r, 0, TAU); g.fill();
  g.fillStyle = '#e8352d'; g.beginPath(); g.arc(p[0], p[1], r, Math.PI, TAU); g.closePath(); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.7)'; g.beginPath(); g.arc(p[0] - r * 0.35, p[1] - r * 0.4, r * 0.22, 0, TAU); g.fill();
  g.restore();
}
// =====================================================================================
// Audio (WebAudio synthesis, very quiet, nothing harsh)
// =====================================================================================
let AC = null, master = null, humG = null, rushG = null, pourG = null, pourF = null, gurgG = null, noiseBuf = null;
function initAudio() {
  if (AC) { if (AC.state === 'suspended') AC.resume(); return; }
  try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { AC = null; return; }
  master = AC.createGain(); master.gain.value = 0.8; master.connect(AC.destination);
  const len = AC.sampleRate * 2; noiseBuf = AC.createBuffer(1, len, AC.sampleRate);
  const ch = noiseBuf.getChannelData(0); let last = 0;
  for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; ch[i] = last * 3.5 + w * 0.08; }
  const noise = (gain, type, freq, q) => {
    const s = AC.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    const f = AC.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const gn = AC.createGain(); gn.gain.value = gain; s.connect(f); f.connect(gn); gn.connect(master); s.start(); return [gn, f];
  };
  noise(0.05, 'lowpass', 420, 0.5);                 // hall air / filtration
  rushG = noise(0, 'bandpass', 380, 0.8)[0];         // water pushed by the floor
  [pourG, pourF] = noise(0, 'bandpass', 1100, 0.7);  // hose
  gurgG = noise(0, 'lowpass', 260, 2.5)[0];          // drain
  const o1 = AC.createOscillator(), o2 = AC.createOscillator(); o1.type = 'sawtooth'; o2.type = 'sawtooth'; o1.frequency.value = 46; o2.frequency.value = 92.6;
  const lp = AC.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 160;
  humG = AC.createGain(); humG.gain.value = 0;
  o1.connect(lp); o2.connect(lp); lp.connect(humG); humG.connect(master); o1.start(); o2.start();
  humG.o1 = o1; humG.o2 = o2;
  if (AC.state === 'suspended') AC.resume();
}
function tone(type, f0, f1, t0, dur, vol) {
  if (!AC) return;
  const t = AC.currentTime + t0;
  const o = AC.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = AC.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
}
function burst(type, freq, q, vol, dur, t0 = 0) {
  if (!AC) return;
  const t = AC.currentTime + t0;
  const s = AC.createBufferSource(); s.buffer = noiseBuf; const f = AC.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = AC.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(master); s.start(t, Math.random()); s.stop(t + dur + 0.02);
}
function plop(vol) { const f0 = 700 + Math.random() * 500; tone('sine', f0, f0 * 0.32, 0, 0.22, vol); burst('bandpass', 1800, 1.2, vol * 0.5, 0.16); }
function splashSnd(k) { burst('bandpass', 1300, 0.6, 0.06 * k, 0.35); burst('lowpass', 500, 0.7, 0.05 * k, 0.4); tone('sine', 520, 190, 0, 0.2, 0.04 * k); }
function click() { tone('sine', 880, 660, 0, 0.07, 0.06); burst('highpass', 3000, 0.7, 0.015, 0.03); }
function dud() { tone('triangle', 180, 150, 0, 0.18, 0.06); }
function squeak(k = 1) { const f = 1100 + Math.random() * 300; tone('sine', f, f * 1.45, 0, 0.09, 0.035 * k); tone('sine', f * 1.4, f * 1.1, 0.09, 0.1, 0.03 * k); }
function boing(k = 1) { tone('sine', 260, 520, 0, 0.18, 0.06 * k); tone('sine', 520, 300, 0.12, 0.2, 0.03 * k); }
function tok(v) { tone('sine', 420, 300, 0, 0.06, v); }
function kyu() { tone('sine', 1300, 1900, 0, 0.12, 0.03); burst('bandpass', 2600, 2, 0.02, 0.1); }
function pshh() { burst('highpass', 2600, 0.5, 0.05, 0.9); burst('bandpass', 900, 0.6, 0.02, 0.7, 0.05); }
function kachi() { burst('bandpass', 2400, 3, 0.07, 0.05); tone('square', 1500, 1400, 0, 0.03, 0.015); }
function whee() { tone('sine', 500, 1100, 0, 0.35, 0.03); }
function slosh(k) { burst('lowpass', 700, 0.5, 0.07 * k, 0.6); burst('bandpass', 1500, 0.8, 0.03 * k, 0.4, 0.05); }
function pon() { tone('sine', 520, 500, 0, 0.3, 0.05); tone('sine', 392, 380, 0.22, 0.4, 0.045); }
function kirin() { tone('sine', 1568, 1568, 0, 0.5, 0.03); tone('sine', 2093, 2093, 0.08, 0.6, 0.025); }
function chime(n = 4, vol = 0.05) {
  if (!AC) return;
  [523.25, 659.25, 783.99, 1046.5, 1318.5].slice(0, n).forEach((fq, i) => tone('sine', fq, fq, i * 0.11, 2.4, vol));
}
function updateAudio() {
  if (!AC) return;
  const t = AC.currentTime, m = clamp((Math.abs(pool.vl) + Math.abs(pool.vr)) / 0.2, 0, 1);
  humG.gain.setTargetAtTime(0.035 * m + (mach.stall > 0 ? 0 : mach.strain * 0.012), t, 0.3);
  humG.o1.frequency.setTargetAtTime(46 * (1 + mach.strain * 0.12), t, 0.2);
  rushG.gain.setTargetAtTime(0.10 * m, t, 0.4);
  const hose = pool.hose > 0 ? 0.03 + 0.025 * pool.hoseK : 0;
  pourG.gain.setTargetAtTime(hose, t, 0.15); pourF.frequency.setTargetAtTime(900 + pool.hoseK * 250 + (pool.wild > 0 ? Math.sin(now * 9) * 300 : 0), t, 0.1);
  gurgG.gain.setTargetAtTime(pool.whirl * (0.09 + 0.05 * Math.sin(now * 13) * Math.sin(now * 5.3)), t, 0.08);
}
// =====================================================================================
// Machine: two jacks under the movable floor.  ▲ / ▼ (tap = one notch, hold = keep going), ■ stop.
// Going up the right jack leads, going down the left one does → the floor leans while moving.
// =====================================================================================
const T_AUTO = 9, T_DEADLINE = 50;
const mach = {
  hold: 0, holdT: 0, sp: 0.12, taps: [], stall: 0, fix: 0, strain: 0, lastDir: 0, lastDirT: -10, revs: 0,
  shake: 0, press: { up: 0, down: 0, stop: 0 }, used: { up: 0, down: 0, stop: 0, hose: 0, basket: 0, bob: 0, toy: 0 },
  bolt: null, steamT: 0, wrenchAng: 0, lampBlink: 0, waveAcc: 0,
};
function levelUp(F) { for (let i = LEVELS.length - 1; i >= 0; i--) if (LEVELS[i] < F - 0.03) return LEVELS[i]; return F_TOP; }
function levelDown(F) { for (const L of LEVELS) if (L > F + 0.03) return L; return F_BOT; }
function machMoving() { return Math.abs(pool.vl) + Math.abs(pool.vr) > 0.004 || Math.abs(pool.Tl - pool.Fl) > 0.002 || Math.abs(pool.Tr - pool.Fr) > 0.002; }
function userCmd() { st.lastInput = now; if (st.firstCmd < 0) st.firstCmd = now; st.autoOn = false; }
function noteDir(d) {
  // ▲▼▲▼ in rhythm rocks the water (resonance)
  if (mach.lastDir && d !== mach.lastDir && now - mach.lastDirT < 2.6 && st.D > 0.1) {
    const k = clamp(1.4 - Math.abs(now - mach.lastDirT - 1.1) * 0.6, 0.35, 1);
    pool.A1 += 0.08 * k; pool.A2 += 0.045 * k; mach.revs++;
    slosh(0.5 + k * 0.5);
  }
  mach.lastDir = d; mach.lastDirT = now;
}
function tapCount() { mach.taps = mach.taps.filter(t => now - t < 2.4); return mach.taps.length; }
function cmdMove(dir) {
  userCmd();
  if (dir < 0) { mach.press.up = 0.25; mach.used.up++; } else { mach.press.down = 0.25; mach.used.down++; }
  if (mach.stall) { dud(); mach.shake = 0.35; return; }
  click();
  const quick = mach.taps.length && now - mach.taps[mach.taps.length - 1] < 0.5;
  mach.taps.push(now);
  if (tapCount() >= 9) { stallMachine(); return; }          // hammering the button: the motor overheats
  if (dir < 0 ? Math.max(pool.Tl, pool.Tr) <= F_TOP + 0.01 : Math.min(pool.Tl, pool.Tr) >= F_BOT - 0.01) { strain(1.15); return; }
  mach.sp = quick ? Math.min(0.34, Math.max(mach.sp, 0.14) + 0.06) : 0.14;
  // a leaning floor straightens out toward the next stop
  const t = dir < 0 ? levelUp(Math.max(pool.Tl, pool.Tr)) : levelDown(Math.min(pool.Tl, pool.Tr));
  pool.Tl = pool.Tr = t; noteDir(dir);
  approach.cmds++;
}
function holdStart(dir) { if (mach.stall) return; mach.hold = dir; mach.holdT = 0; }
function holdEnd() {
  if (!mach.hold) return;
  const dir = mach.hold; mach.hold = 0;
  if (mach.stall) return;
  // finish at the next stop in the direction of travel
  const m = meanFloor();
  if (dir < 0) pool.Tl = pool.Tr = Math.max(F_TOP, levelUp(m + 0.031));
  else pool.Tl = pool.Tr = Math.min(F_BOT, levelDown(m - 0.031));
}
function cmdStop() {
  userCmd(); mach.press.stop = 0.3; mach.used.stop++;
  if (mach.stall) { dud(); mach.shake = 0.3; return; }
  click();
  const moving = machMoving();
  mach.hold = 0;
  pool.Tl = pool.Fl; pool.Tr = pool.Fr;
  if (moving) {
    const jolt = Math.abs(pool.vl) + Math.abs(pool.vr);
    pool.vl = pool.vr = 0;
    pool.A1 += jolt * 0.3;            // the water keeps going for a moment
    tone('sine', 300, 200, 0, 0.15, 0.05);
  } else { tone('sine', 1200, 1200, 0, 0.08, 0.03); mach.lampBlink = 0.8; }
}
function strain(k) {
  mach.strain += k; mach.shake = Math.max(mach.shake, 0.25);
  tone('sawtooth', 70, 60, 0, 0.3, 0.025);
  for (let i = 0; i < 2; i++) puffs.push(newPuff(0.5));
  if (mach.strain >= 3) stallMachine();
}
function stallMachine() {
  if (mach.stall) return;
  mach.stall = 1; mach.fix = 0; mach.hold = 0; mach.strain = 0; mach.steamT = 3.2; mach.shake = 0.6;
  pool.Tr = pool.Fr; pool.Tl = clamp(pool.Fl + 0.18, F_TOP, F_BOT);   // one jack sags: the floor leans
  mach.sp = 0.05;
  approach.stall = true;
  pshh(); dud();
  const P = UI.post;   // a nut pops out of the panel and rolls on the deck
  mach.bolt = { x: P.x - P.w * 0.25, y: P.y - P.h * 0.5, vx: -110 - Math.random() * 70, vy: -240, rot: 0, rest: false, back: 0 };
  award('stall', null);
}
function repairTap() {
  if (!mach.stall) return;
  userCmd();
  mach.fix++; mach.wrenchAng += Math.PI / 2; kachi(); mach.shake = 0.12;
  const W0 = UI.wrench;
  for (let i = 0; i < 6; i++) sparks.push({ x: W0.x, y: W0.y, vx: (Math.random() - 0.5) * 160, vy: -Math.random() * 160, life: 0.5, t: 0, col: '255,236,160', s: 2.5 });
  if (mach.steamT < 0.8) mach.steamT = 0.8;
  if (mach.fix >= 3) {
    mach.stall = 0; mach.fix = 0; mach.steamT = 0; mach.sp = 0.1;
    let best = LEVELS[0]; for (const L of LEVELS) if (Math.abs(L - meanFloor()) < Math.abs(best - meanFloor())) best = L;
    pool.Tl = pool.Tr = best;
    if (mach.bolt) mach.bolt.back = 0.001;
    chime(3, 0.04);
  }
}
function updateMachine(dt) {
  for (const k in mach.press) mach.press[k] = Math.max(0, mach.press[k] - dt);
  mach.shake = Math.max(0, mach.shake - dt);
  mach.lampBlink = Math.max(0, mach.lampBlink - dt);
  mach.strain = Math.max(0, mach.strain - dt * 0.35);
  if (mach.steamT > 0) { mach.steamT -= dt; if (Math.random() < dt * 14) puffs.push(newPuff(1)); }
  else if (mach.stall && Math.random() < dt * 1.5) puffs.push(newPuff(0.6));
  // opening: if nobody presses anything the machine starts by itself (turning point within 60 s)
  if (st.auto && st.phase < 2 && st.firstCmd < 0 && now > T_AUTO && !mach.stall) {
    st.autoOn = true;
    pool.Tl = pool.Tr = D_KIDS;
    mach.sp = clamp((meanFloor() - D_KIDS) / Math.max(2, T_DEADLINE - now), 0.06, 0.14);
  }
  if (mach.hold && !mach.stall) {
    mach.holdT += dt;
    if (mach.hold < 0) { pool.Tl = F_TOP; pool.Tr = F_RAMP; } else pool.Tl = pool.Tr = F_BOT;
    mach.sp = Math.min(0.36, 0.16 + mach.holdT * 0.08);
    const atLim = mach.hold < 0 ? pool.Fr <= F_RAMP + 0.005 && pool.Fl <= F_TOP + 0.005 : Math.min(pool.Fl, pool.Fr) >= F_BOT - 0.005;
    if (atLim) { mach.strain += dt * 1.6; mach.shake = Math.max(mach.shake, 0.1); if (Math.random() < dt * 4) puffs.push(newPuff(0.4)); if (mach.strain >= 3) stallMachine(); }
  }
  const lag = mach.hold ? 1.3 : st.autoOn ? 0.16 : 0.34;
  const sp = mach.sp;
  let wantR = 0, wantL = 0;
  const dR = pool.Tr - pool.Fr, dL = pool.Tl - pool.Fl;
  if (Math.abs(dR) > 1e-4) wantR = Math.sign(dR) * Math.min(sp * (mach.hold < 0 ? 1.3 : 1), Math.abs(dR) * 2.2 + 0.015);
  if (Math.abs(dL) > 1e-4) wantL = Math.sign(dL) * Math.min(sp, Math.abs(dL) * 2.2 + 0.015);
  // one jack leads, the other follows a little later (the floor tilts while it moves);
  // for a short trip the follower waits for less so a single notch does not drag on
  const lagU = mach.hold ? lag : Math.min(lag, 0.45 * Math.abs(dL) + 0.02), lagD = mach.hold ? lag : Math.min(lag, 0.45 * Math.abs(dR) + 0.02);
  if (wantL < 0 && wantR < 0 && pool.Fl - pool.Fr < lagU) wantL = 0;   // up: right jack first
  if (wantR > 0 && wantL > 0 && pool.Fl - pool.Fr < lagD) wantR = 0;   // down: left jack first
  const kv = Math.min(1, dt * 4);
  pool.vr += (wantR - pool.vr) * kv; pool.vl += (wantL - pool.vl) * kv;
  const mv = (F, T, v, lo) => { let n = F + v * dt; if ((v > 0 && n > T && F <= T) || (v < 0 && n < T && F >= T)) n = T; return clamp(n, lo, F_BOT); };
  pool.Fr = mv(pool.Fr, pool.Tr, pool.vr, F_RAMP); pool.Fl = mv(pool.Fl, pool.Tl, pool.vl, F_TOP);
  // the nut that popped out
  const b = mach.bolt;
  if (b) {
    if (b.back > 0) {
      b.back += dt; const P = UI.post, k = smooth(0, 0.6, b.back);
      b.x += (P.x - P.w * 0.25 - b.x) * k; b.y += (P.y - P.h * 0.5 - b.y) * k; b.rot += dt * 20;
      if (b.back > 0.6) mach.bolt = null;
    } else if (!b.rest) {
      b.vy += 900 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.rot += b.vx * dt * 0.08;
      const floorY = H - UI.u * 3;
      if (b.y > floorY) { b.y = floorY; b.vy *= -0.4; b.vx *= 0.7; tok(0.03); if (Math.abs(b.vy) < 40) { b.rest = true; } }
    }
  }
}

// =====================================================================================
// Water: volume, level, overflow, hose, drain, sloshing
// =====================================================================================
const approach = { maxSp: 0, spill: 0, maxA: 0, stall: false, cmds: 0, auto: false };
let spillAcc = 0, spillEpisode = 0, mopCount = 0, washT = 0;
const puddles = [];
function updateWater(dt) {
  const prevTilt = pool.Fr - pool.Fl, prevMean = meanFloor();
  updateMachine(dt);
  setFloor();
  const tiltRate = dt > 0 ? (pool.Fr - pool.Fl - prevTilt) / dt : 0, meanRate = dt > 0 ? (meanFloor() - prevMean) / dt : 0;
  // hose
  if (pool.hose > 0) {
    pool.hose -= dt;
    if (!(pool.wild > 0 && hoseOnDeck)) pool.V += HOSE_RATE * pool.hoseK * dt;
    if (pool.hoseHeld) pool.hoseK = Math.min(2.2, pool.hoseK + dt * 0.5);
    if (pool.hose <= 0) { pool.hose = 0; pool.wild = 0; }
  } else pool.hoseK += (1 - pool.hoseK) * Math.min(1, dt * 0.5);
  if (pool.wild > 0) { pool.wild -= dt; if (pool.wild <= 0) { pool.wild = 0; pool.hose = Math.min(pool.hose, 0.3); } }
  // drain
  if (pool.plug && pool.V > 0) pool.V = Math.max(0, pool.V - DRAIN_RATE * dt);
  // level: too much water goes into the gutter, and over the deck when the gutter can't keep up
  let spill = 0;
  const capV = volumeAt(0);
  if (pool.V > capV) {
    const excess = pool.V - capV; pool.V = capV;
    const cap = GUT_RATE * dt * smooth(0.2, 0.5, meanFloor());
    spill = Math.max(0, excess - cap);
  }
  const Ls = Math.max(0, solveLevel());
  pool.Ls = Ls;
  if (spill > 0) addSpill(spill, 'rise');
  pool.spillRate += ((dt > 0 ? spill / dt : 0) - pool.spillRate) * Math.min(1, dt * 3);
  pool.spillVis += (clamp(pool.spillRate * 5, 0, 1) - pool.spillVis) * Math.min(1, dt * (pool.spillRate > 0.01 ? 6 : 1.2));
  if (Ls < pool.wetTop) pool.wetTop = Ls; else pool.wetTop = Math.min(Ls, pool.wetTop + dt * 0.01);
  st.D = clamp(floorAt(cam.x) - Ls, 0, 4);
  const Dw = pool.V > 0.004 ? Math.max(0, meanFloor() - Ls) : 0;
  // whirlpool over the open drain
  const whT = pool.plug && pool.V > 0.01 ? clamp((floorAt(DRX) - Ls) / 0.35, 0, 1) : 0;
  pool.whirl += (whT - pool.whirl) * Math.min(1, dt * 1.2);
  if (pool.whirl > 0.3) { mach.whirlT = (mach.whirlT || 0) + dt; if (mach.whirlT > 1.2) award('whirl', DRX, -Ls, DRZ); } else mach.whirlT = 0;
  if (pool.whirl > 0.2 && Math.random() < dt * 3) { simImpulse(DRX + (Math.random() - 0.5) * 0.8, DRZ + (Math.random() - 0.5) * 0.8, -0.01 * pool.whirl, 0.12); if (Math.random() < 0.3) plop(0.02); }
  // sloshing: a moving / tilting floor pushes the water around
  if (Dw > 0.04) {
    pool.A1 += (Math.abs(tiltRate) * 0.12 + Math.abs(meanRate) * 0.05) * dt;
    pool.A2 += Math.abs(meanRate) * 0.06 * dt;
  }
  const capA = 0.34 * clamp(Dw / 0.5, 0, 1);
  pool.A1 = Math.min(pool.A1, capA) * Math.exp(-dt * 0.26); pool.A2 = Math.min(pool.A2, capA * 0.6) * Math.exp(-dt * 0.4);
  pool.P1 += dt * TAU / 2.6; pool.P2 += dt * TAU / 1.6;
  buildSeiche();
  approach.maxA = Math.max(approach.maxA, pool.A1);
  if (pool.A1 > 0.16) award('wave', ball.x, -Ls, ball.z);
  // crests at the end walls splash over when the pool is full
  for (const side of [1, -1]) {
    const xe = side > 0 ? PX1 - 0.2 : PX0 + 0.2, h = seicheH(xe), key = side > 0 ? 'crR' : 'crL';
    if (Ls < 0.05 && Dw > 0.1 && h > 0.13 && !pool[key]) {
      pool[key] = true;
      if (side > 0) addSpill(0.006 + (h - 0.13) * 0.12, 'right');
      for (let i = 0; i < 14; i++) drops.push({ x: xe, z: 1 + Math.random() * 8, y: 0.05, vx: side * (0.5 + Math.random()), vz: (Math.random() - 0.5) * 0.5, vy: 1 + Math.random() * 1.6, r: 0.01 + Math.random() * 0.012 });
      for (let z = 0.6; z < PZ1; z += 1.1) simImpulse(xe - side * 0.2, z, 0.02, 0.3);
      slosh(0.6);
    } else if (h < 0.05) pool[key] = false;
  }
  // moving floor: swells along the walls + wave fronts from the end walls, bubbles through the seams
  const mvK = (Math.abs(pool.vl) + Math.abs(pool.vr)) / 2;
  if (mvK > 0.004 && Dw > 0.05 && Math.random() < dt * 3.0) {
    const r = Math.random();
    const x = r < 0.5 ? PX0 + 0.4 + Math.random() * (LX - 0.8) : (r < 0.75 ? PX1 - 0.3 : PX0 + 0.3);
    const z = r < 0.5 ? PZ1 - 0.3 : PZ0 + 0.5 + Math.random() * (PZ1 - PZ0 - 1);
    simImpulse(x, z, 0.006 * mvK / 0.1, 0.25);
  }
  if (mvK > 0.05 && Dw > 0.08) {
    mach.waveAcc += dt;
    if (mach.waveAcc > 0.5) { mach.waveAcc = 0; const a = 0.004 * mvK / 0.1 + Math.abs(tiltRate) * 0.04; for (let z = 0.5; z < PZ1; z += 0.9) { simImpulse(PX1 - 0.4, z, a, 0.3); simImpulse(PX0 + 0.4, z, -a, 0.3); } }
  }
  // a strong overflow washes floating toys out onto the deck
  if (pool.spillRate > 0.06 && Ls < 0.03) {
    washT += dt;
    if (washT > 0.8) {
      washT = 0;
      const c = toys.concat(ducks).filter(o => o.state === 'swim' && o.z < 2.6 && !o.beached);
      if (c.length) { const o = c[(Math.random() * c.length) | 0]; const s = deckSlot(o); launch(o, s[0], DECK_Y + 0.02, s[1], 0.75); o.state = 'air'; }
    }
  } else washT = 0;
  // puddles slowly run into the gutter by themselves
  for (let i = puddles.length - 1; i >= 0; i--) {
    const p = puddles[i];
    p.tr -= dt * 0.0025; p.r += (p.tr - p.r) * Math.min(1, dt * 2.5);
    if (p.tr < 0.04 && p.r < 0.05) { puddles.splice(i, 1); checkClean(); }
  }
  // hose stream hitting the water
  if (pool.hose > 0 && !hoseOnDeck && pool.V > 0.004 && Math.random() < dt * (4 + pool.hoseK * 3)) {
    simImpulse(hoseHit[0] + (Math.random() - 0.5) * 0.2, hoseHit[1] + (Math.random() - 0.5) * 0.2, -0.012 * pool.hoseK, 0.1);
  }
  if (pool.hose > 0 && hoseOnDeck) { pool.deckAcc = (pool.deckAcc || 0) + dt; if (pool.deckAcc > 0.3) { pool.deckAcc = 0; growPuddle('at', hoseHit[0], hoseHit[1]); spillEpisode += 0.012; if (spillEpisode > 0.05) award('over', hoseHit[0], DECK_Y, hoseHit[1]); } }
}
function addSpill(a, where) {
  spillEpisode += a; approach.spill += a; spillAcc += a;
  let n = 0;
  while (spillAcc > 0.012 && n < 6) { spillAcc -= 0.012; n++; growPuddle(where); }
  if (n && Math.random() < 0.5) slosh(0.35);
  // water sheeting over the lip
  if (where === 'rise') for (let i = 0; i < 2 + n * 2; i++) {
    const x = clamp(cam.x - 5 + Math.random() * 10, PX0, PX1), z = Math.random() < 0.7 ? PZ0 - 0.05 : PZ1 + 0.05;
    drops.push({ x, z, y: 0.04, vx: (Math.random() - 0.5) * 0.4, vz: (z < 1 ? -1 : 1) * (0.3 + Math.random() * 0.6), vy: 0.4 + Math.random() * 0.9, r: 0.008 + Math.random() * 0.012 });
  }
  if (spillEpisode > 0.05) award('over', cam.x, DECK_Y, PZ0 - 0.4);
}
function deckSpot(side) {
  for (let tries = 0; tries < 6; tries++) {
    if (side === 'near' || tries > 3) {
      const top = screenY(DECK_Y, PZ0 - GUT) + 6;
      const X = W * (0.04 + 0.92 * Math.random()), Y = top + (H - 4 - top) * Math.pow(Math.random(), 0.8);
      if (Y >= H - 2) continue;
      let bad = false;
      for (const o of [UI.post, UI.tapBox, UI.basket]) if (o && Math.abs(X - o.cx) < o.hw && Math.abs(Y - o.cy) < o.hh) bad = true;
      if (bad) continue;
      const q = screenToPlane(X, Y, DECK_Y); if (q && q[1] < PZ0 - GUT - 0.04) return q;
    } else if (side === 'far') {
      const z = PZ1 + GUT + 0.15 + Math.random() * 1.3, zc = zcOf(DECK_Y, z);
      const xa = Math.max(PX0 - 0.5, cam.x + (20 - cam.cx) * zc / cam.f), xb = Math.min(PX1 + 1, cam.x + (W - 20 - cam.cx) * zc / cam.f);
      if (xb > xa) return [xa + (xb - xa) * Math.random(), z];
    } else if (side === 'right') {
      const x = PX1 + GUT + 0.15 + Math.random() * 1.1, z = 0.4 + Math.random() * 9;
      if (screenX(x, DECK_Y, z) < W - 20) return [x, z];
      side = 'near';
    }
  }
  return null;
}
function growPuddle(where, px, pz) {
  let side = where;
  if (where === 'rise') { const r = Math.random(); side = r < 0.5 ? 'near' : r < 0.85 ? 'far' : 'right'; }
  if (where === 'at') {
    const near = puddles.find(p => Math.hypot(p.x - px, p.z - pz) < p.r + 0.25);
    if (near) { near.tr = Math.min(0.85, near.tr + 0.05); return; }
    if (puddles.length < 26) puddles.push(makePuddle(px, pz, 'near'));
    return;
  }
  const cand = puddles.filter(p => p.side === side && p.tr < (side === 'near' ? 0.5 : 0.8));
  if (cand.length && (Math.random() < 0.6 || puddles.length >= 14)) { const p = cand[(Math.random() * cand.length) | 0]; p.tr = Math.min(p.side === 'near' ? 0.55 : 0.95, p.tr + 0.06); return; }
  if (puddles.length >= 14) return;
  const q = deckSpot(side); if (!q) return;
  puddles.push(makePuddle(q[0], q[1], side));
}
function makePuddle(x, z, side) {
  const pts = []; const p1 = Math.random() * TAU, p2 = Math.random() * TAU, k1 = 0.15 + 0.12 * Math.random(), k2 = 0.1 * Math.random();
  for (let i = 0; i < 16; i++) { const t = i / 16 * TAU; pts.push(1 + k1 * Math.sin(2 * t + p1) + k2 * Math.sin(3 * t + p2)); }
  return { x, z, r: 0.04, tr: 0.16 + Math.random() * 0.14, side, pts, ph: Math.random() * TAU };
}
function checkClean() {
  if (puddles.length === 0 && spillEpisode > 0.03) {
    if (mopCount > 0) {
      award('clean', cam.x, DECK_Y, PZ0 - 0.6); chime(3, 0.045);
      for (let i = 0; i < 24; i++) { const q = deckSpot('near'); if (q) sparkAt(q[0], DECK_Y + 0.02, q[1], 1, '255,255,235'); }
      st.mood = Math.max(st.mood, 0.92);
    }
    spillEpisode = 0; mopCount = 0;
  }
}
function mopAt(p) {
  st.lastInput = now; mopCount++;
  p.tr *= 0.5; p.r *= 0.82;
  // push the water a bit toward the pool (the squeegee sweeps that way)
  p.z += 0.08; kyu();
  squeegees.push({ x: p.x, z: p.z, t: 0, w: Math.max(0.35, p.r * 1.6) });
  if (p.tr < 0.08) { puddles.splice(puddles.indexOf(p), 1); sparkAt(p.x, DECK_Y + 0.02, p.z, 6, '255,255,240'); checkClean(); }
}

// =====================================================================================
// Hose (tap handle), drain plug (red bobber), basket of ducks, hook pole
// =====================================================================================
let hoseHit = [0, 0], hoseOnDeck = false;
pool.hoseTaps = []; pool.lastHoseTap = -10; pool.hoseHeld = false;
function hoseTap() {
  st.lastInput = now; mach.used.hose++;
  const quick = now - pool.lastHoseTap < 0.6; pool.lastHoseTap = now;
  pool.hoseTaps = pool.hoseTaps.filter(t => now - t < 2.4); pool.hoseTaps.push(now);
  click(); UI.handleSpin = 0.5;
  if (pool.wild > 0) { pool.wild = 0; pool.hose = Math.min(pool.hose, 0.4); pool.hoseK = 1; return; }   // catch the hose
  if (pool.hoseTaps.length >= 5) { pool.wild = 4.5; pool.hose = 4.6; pool.hoseK = 3; pool.hoseTaps = []; award('wild', null); return; }
  pool.hose = Math.min(14, Math.max(pool.hose, 0) + 3.5);
  pool.hoseK = quick ? Math.min(3, pool.hoseK + 0.7) : Math.max(1, pool.hoseK);
}
function plugTap() {
  st.lastInput = now; mach.used.bob++;
  pool.plug = !pool.plug; bob.pop = 0.35;
  if (pool.plug) { tone('sine', 300, 600, 0, 0.12, 0.06); burst('lowpass', 400, 1, 0.05, 0.3); }
  else { tone('sine', 500, 260, 0, 0.12, 0.05); }
  splashAt(bob.x, bob.z, 0.4);
}
function basketTap() {
  st.lastInput = now; mach.used.basket++; UI.basketShake = 0.35;
  const b = UI.basket, start = screenToPlane(b.x, b.y - b.r * 0.6, 0.3) || [cam.x - 2, PZ0 - 0.6];
  if (ducksHome <= 0) {
    // all out: call them back home, one after another
    let k = 0;
    for (const d of ducks) if (d.state === 'swim') { const dd = d; setTimeout(() => { if (dd.state === 'swim') { launch(dd, start[0], DECK_Y, start[1], 0.8); dd.homing = true; } }, 120 * k++); }
    squeak(1); return;
  }
  ducksHome--;
  const d = newDuck(); d.x = start[0]; d.z = start[1]; d.y = 0.35;
  let tx, tz;
  const dry = pool.V > 0.004 && Math.min(pool.Fl, pool.Fr) < pool.Ls - 0.04;
  if (dry) {
    // a dry high end: drop the duck at the top of the slide
    const hiRight = pool.Fr < pool.Fl;
    const xw = clamp((pool.Ls - pool.fa) / pool.fb, PX0, PX1);  // where the floor meets the water
    tx = hiRight ? clamp(xw + 1.5 + Math.random() * 2.5, xw + 0.6, PX1 - 0.6) : clamp(xw - 1.5 - Math.random() * 2.5, PX0 + 0.6, xw - 0.6);
    tz = 1.8 + Math.random() * 4;
  } else {
    tx = clamp(cam.x - 3 + Math.random() * 7.5, PX0 + 0.8, PX1 - 0.8); tz = 1.4 + Math.random() * 5;
  }
  launch(d, tx, groundY(tx, tz) + 0.05, tz, 0.95);
  ducks.push(d); squeak(0.9);
}
function deckSlot(o) {
  const S = Math.min(W, H);
  const xs = [0.36, 0.47, 0.58, 0.69, 0.3, 0.75];
  for (const fx of xs) {
    const q = screenToPlane(W * fx, H - S * 0.12, DECK_Y); if (!q) continue;
    if (!toys.some(t => t !== o && (t.state === 'deck' || t.state === 'hook') && Math.hypot(t.x - q[0], t.z - q[1]) < 0.5)) return q;
  }
  return screenToPlane(W * 0.5, H - S * 0.11, DECK_Y) || [cam.x, PZ0 - 0.6];
}
function tossBack(o) {
  st.lastInput = now;
  const tx = clamp(o.x + (Math.random() - 0.5) * 2, PX0 + 1, PX1 - 1), tz = 1.6 + Math.random() * 3;
  o.y = Math.max(o.y, 0.1);
  launch(o, tx, groundY(tx, tz) + 0.05, tz, 0.9);
  if (o.kind === 'duck') squeak(0.8); else whee();
}
const hook = { on: false, t: 0, o: null, ok: false, phase: 0, s: [0, 0, 0], g: [0, 0, 0], d: [0, 0, 0], tip: [0, 0, 0] };
function hookTo(o) {
  if (hook.on) return;
  st.lastInput = now; mach.used.toy++;
  hook.on = true; hook.t = 0; hook.o = o; hook.phase = 0;
  hook.ok = o.y >= -REACH;
  hook.s = [o.x * 0.4 + cam.x * 0.6, 0.9, PZ0 - 0.5];
  hook.g = hook.ok ? [o.x, o.y + 0.08, o.z] : [o.x, -REACH + 0.05, o.z];
  const q = deckSlot(o); hook.d = [q[0], 0.4, q[1]];
  hook.tip = hook.s.slice();
  tone('sine', 400, 700, 0, 0.25, 0.03);
}
const lerp3 = (a, b, k, arc) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k + Math.sin(k * Math.PI) * arc, a[2] + (b[2] - a[2]) * k];
function updateHook(dt) {
  if (!hook.on) return;
  hook.t += dt; const o = hook.o;
  if (hook.phase === 0) {
    if (hook.ok) hook.g = [o.x, o.y + 0.08, o.z];
    hook.tip = lerp3(hook.s, hook.g, smooth(0, 0.7, hook.t), 0.4);
    if (hook.t >= 0.7) {
      hook.t = 0;
      if (hook.ok) { hook.phase = 1; o.state = 'hook'; tok(0.06); }
      else { hook.phase = 3; tone('sine', 330, 300, 0, 0.25, 0.04); tone('sine', 262, 250, 0.25, 0.35, 0.04); award('reach', o.x, o.y, o.z); }
    }
  } else if (hook.phase === 1) {
    const k = smooth(0, 1.0, hook.t);
    hook.tip = lerp3(hook.g, hook.d, k, 0.5);
    if (pool.Ls > 0.25) hook.tip[0] += Math.sin(hook.t * 18) * 0.05 * (1 - k);   // just barely: the pole wobbles
    o.x = hook.tip[0]; o.y = hook.tip[1] - 0.1; o.z = hook.tip[2];
    if (Math.random() < dt * 25) drops.push({ x: o.x + (Math.random() - 0.5) * 0.5, z: o.z, y: o.y, vx: 0, vz: 0, vy: 0, r: 0.008 + Math.random() * 0.01 });
    if (hook.t >= 1.0) {
      o.state = 'deck'; o.y = DECK_Y; o.x = hook.d[0]; o.z = hook.d[2]; o.vx = o.vz = o.vy = 0;
      hook.on = false; tok(0.07);
      award('rescue', o.x, DECK_Y, o.z);
      sparkAt(o.x, DECK_Y + 0.1, o.z, pool.Ls < 0.15 ? 10 : 5, '255,250,220');
    }
  } else if (hook.phase === 3) {
    hook.tip = [hook.g[0] + Math.sin(hook.t * 9) * 0.12 * (1.2 - hook.t), hook.g[1] + Math.abs(Math.sin(hook.t * 6)) * 0.05, hook.g[2]];
    if (hook.t > 1.1) { hook.phase = 4; hook.t = 0; }
  } else {
    hook.tip = lerp3(hook.g, hook.s, smooth(0, 0.5, hook.t), 0.1);
    if (hook.t >= 0.5) hook.on = false;
  }
}

// =====================================================================================
// Outcomes: what state did the pool settle in?  (graded results, badges, saved)
// =====================================================================================
const BADGES = ['kidsA', 'kidsB', 'kidsC', 'splash', 'deep', 'dunk', 'over', 'clean', 'reach', 'rescue', 'empty', 'slide', 'wave', 'whirl', 'stall', 'wild'];
const SAVE_KEY = 'f79-pool-v2';
let saved = { found: {}, plays: 0 };
try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); if (s && s.found) saved = s; } catch (e) { /* private mode */ }
if (QS.has('fresh')) saved = { found: {}, plays: 0 };
saved.plays = (saved.plays || 0) + 1;
function persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(saved)); } catch (e) { /* ignore */ } }
persist();
const pops = [], slotFlash = {}, lastAward = {};
const sessionFound = {};
function award(id, x, y, z) {
  if (lastAward[id] !== undefined && now - lastAward[id] < 5) return;
  lastAward[id] = now;
  const first = !saved.found[id];
  saved.found[id] = (saved.found[id] || 0) + 1; saved.last = id; persist();
  sessionFound[id] = (sessionFound[id] || 0) + 1;
  let sx = W / 2, sy = H * 0.35;
  if (x !== null && x !== undefined) { const p = proj(x, y, z); if (p[2] > 0.2) { sx = clamp(p[0], 60, W - 60); sy = clamp(p[1] - 40, 60, H - 60); } }
  pops.push({ id, t: 0, sx, sy, first });
  if (first) kirin(); else slotFlash[id] = 1;
}
let settleT = 0, evaluated = true, lastState = 'deep';
st.mood = 0.85; let rainbowT = 0;
function classify() {
  const flat = Math.abs(pool.Fr - pool.Fl) < 0.06, Ls = pool.Ls, Dw = meanFloor() - Ls;
  if (pool.V < 0.02) return 'empty';
  if (!flat && Math.min(pool.Fl, pool.Fr) < Ls - 0.02) return 'slide';
  if (Ls > 0.6) return 'pit';
  if (!flat) return 'tilt';
  if (Ls < 0.3) return Dw < 0.27 ? 'splash' : Dw <= 0.62 ? 'kids' : Dw < 1.5 ? 'mid' : 'deep';
  return 'low';
}
lastState = classify();
function updateOutcome(dt) {
  // anything still changing the water counts as "busy": the result is judged once all is calm
  const busy = machMoving() || pool.hose > 0 || pool.wild > 0 || hook.on || mach.stall || (pool.plug && pool.V > 0.005);
  if (busy) {
    settleT = 0; evaluated = false;
    approach.maxSp = Math.max(approach.maxSp, Math.abs(pool.vl), Math.abs(pool.vr));
    if (st.autoOn) approach.auto = true;
  } else settleT += dt;
  if (!evaluated && settleT > 1.0) {
    evaluated = true;
    const s = classify();
    if (s !== lastState || s === 'kids') enterState(s, lastState);
    lastState = s;
    approach.maxSp = 0; approach.spill = 0; approach.maxA = pool.A1; approach.stall = false; approach.cmds = 0; approach.auto = false;
  }
}
function enterState(s, prev) {
  const c = [cam.x, -pool.Ls, 4];
  if (s === 'kids') {
    if (prev === 'kids' && approach.cmds === 0) return;
    let gr;
    if (approach.auto) gr = 1;
    else if (approach.spill < 0.004 && approach.maxSp <= 0.16 && pool.A1 < 0.09 && puddles.length < 3 && !approach.stall) gr = 0;
    else if (approach.spill > 0.05 || pool.A1 > 0.18 || approach.maxSp > 0.27 || puddles.length > 8 || approach.stall) gr = 2;
    else gr = 1;
    st.grade = gr;
    if (st.phase < 2) { st.phase = 2; st.arriveT = now; }
    if (gr === 0) { award('kidsA', c[0], c[1], c[2]); chime(5, 0.055); rainbowT = 10; st.mood = 1.08; for (let i = 0; i < 30; i++) sparkAt(cam.x - 5 + Math.random() * 10, -pool.Ls + 0.05, 0.8 + Math.random() * 7, 1, '255,252,225'); setTimeout(() => squeak(0.8), 600); }
    else if (gr === 1) { award('kidsB', c[0], c[1], c[2]); chime(4, 0.05); st.mood = 0.92; }
    else { award('kidsC', c[0], c[1], c[2]); pon(); st.mood = 0.6; }
    simImpulse(-1.0, 5.0, 0.012, 0.6);
  } else if (s === 'splash') { award('splash', c[0], c[1], c[2]); chime(3, 0.04); st.mood = Math.max(st.mood, 0.9); for (let i = 0; i < 4; i++) setTimeout(() => fountain(cam.x - 3 + Math.random() * 6, 1.5 + Math.random() * 4, 1.2), i * 250); }
  else if (s === 'deep' && st.phase >= 2) { award('deep', c[0], c[1], c[2]); chime(3, 0.04); }
  else if (s === 'empty') { award('empty', DRX, -floorAt(DRX), DRZ); tone('sine', 660, 640, 0, 0.3, 0.04); tone('sine', 880, 860, 0.2, 0.4, 0.035); }
  else if (s === 'slide') { award('slide', PX1 - 3, -pool.Fr, 4); whee(); }
  else if (s === 'pit') { pon(); }
}
// =====================================================================================
// Props on the near deck (screen-anchored so they stay big for small hands): control post,
// hose tap, basket of ducks.  Plus the hook pole, puddles, squeegee and little effects.
// =====================================================================================
const UI = { u: 8, handleAng: 0, handleSpin: 0, basketShake: 0 };
function screenToPlane(X, Y, y0) {
  const d = rayDir(X, Y, [0, 0, 0]);
  if (Math.abs(d[1]) < 1e-6) return null;
  const t = (y0 - cam.y) / d[1]; if (t <= 0) return null;
  return [cam.x + t * d[0], cam.z + t * d[2]];
}
function layoutUI() {
  const S = Math.min(W, H), u = S / 100; UI.u = u;
  const P = UI.post = { x: W - 11.5 * u, y: H - 1.5 * u, w: 19 * u, h: 35 * u };
  P.cx = P.x; P.cy = P.y - P.h / 2; P.hw = P.w / 2 + 1.5 * u; P.hh = P.h / 2 + 1.5 * u;
  UI.screen = { x: P.x - 7.8 * u, y: P.y - P.h + 2.2 * u, w: 15.6 * u, h: 7.6 * u };
  UI.up = { x: P.x - 3.2 * u, y: P.y - 21.2 * u, r: 4.7 * u };
  UI.down = { x: P.x - 3.2 * u, y: P.y - 10.4 * u, r: 4.7 * u };
  UI.stop = { x: P.x + 5.4 * u, y: P.y - 15.8 * u, r: 3.3 * u };
  UI.lamp = { x: P.x + 5.4 * u, y: P.y - 22.6 * u, r: 1.4 * u };
  UI.wrench = { x: P.x + 5.4 * u, y: P.y - 6.4 * u, r: 3.4 * u };
  const T = UI.tap = { x: 8 * u, y: H - 17 * u, r: 4.6 * u, base: H - 1 * u };
  UI.tapBox = { cx: T.x + 3 * u, cy: H - 10 * u, hw: 9 * u, hh: 11 * u };
  const B = UI.basket = { x: 24.5 * u, y: H - 6.2 * u, r: 6.2 * u };
  B.cx = B.x; B.cy = B.y - B.r * 0.2; B.hw = B.r * 1.2; B.hh = B.r * 1.1;
  const ly = screenY(DECK_Y, PZ0);
  const q = screenToPlane(T.x + 28 * u, ly, DECK_Y);
  UI.nozzleW = [q ? clamp(q[0], PX0 + 0.5, PX1 - 0.5) : cam.x - 2.5, DECK_Y + 0.06, PZ0 - 0.03];
  UI.hole = projPoly([[PX0, 0, PZ0], [PX1, 0, PZ0], [PX1, 0, PZ1], [PX0, 0, PZ1]]);
}
function rrect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function btn(g, B, cols, pressed, glyph) {
  const u = UI.u, dn = pressed ? 0.6 * u : 0;
  g.fillStyle = 'rgba(40,50,58,0.55)'; g.beginPath(); g.arc(B.x, B.y + 0.9 * u, B.r * 1.13, 0, TAU); g.fill();
  g.fillStyle = '#dfe5e8'; g.beginPath(); g.arc(B.x, B.y + 0.3 * u, B.r * 1.13, 0, TAU); g.fill();
  g.fillStyle = cols[2]; g.beginPath(); g.arc(B.x, B.y + 0.8 * u, B.r, 0, TAU); g.fill();
  const cg = g.createRadialGradient(B.x - B.r * 0.3, B.y + dn - B.r * 0.4, B.r * 0.1, B.x, B.y + dn, B.r);
  cg.addColorStop(0, cols[0]); cg.addColorStop(1, cols[1]);
  g.globalAlpha = mach.stall ? 0.6 : 1;
  g.fillStyle = cg; g.beginPath(); g.arc(B.x, B.y + dn, B.r, 0, TAU); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.95)';
  const s = B.r * 0.48, y = B.y + dn;
  g.beginPath();
  if (glyph < 0) { g.moveTo(B.x, y - s); g.lineTo(B.x + s * 1.05, y + s * 0.62); g.lineTo(B.x - s * 1.05, y + s * 0.62); }
  else if (glyph > 0) { g.moveTo(B.x, y + s); g.lineTo(B.x + s * 1.05, y - s * 0.62); g.lineTo(B.x - s * 1.05, y - s * 0.62); }
  else rrect(g, B.x - s * 0.62, y - s * 0.62, s * 1.24, s * 1.24, s * 0.2);
  g.closePath(); g.fill();
  g.globalAlpha = 1;
}
function drawSection(g) {
  const S = UI.screen, u = UI.u;
  g.fillStyle = '#33424b'; rrect(g, S.x - 0.6 * u, S.y - 0.6 * u, S.w + 1.2 * u, S.h + 1.2 * u, 1.4 * u); g.fill();
  g.fillStyle = mach.stall && Math.sin(now * 6) > 0 ? '#3a2a18' : '#0e2532'; rrect(g, S.x, S.y, S.w, S.h, 0.8 * u); g.fill();
  const pad = 0.8 * u, x0 = S.x + pad, x1 = S.x + S.w - pad, yTop = S.y + pad * 1.6, yBot = S.y + S.h - pad;
  const DY = (d) => yTop + d / 2.9 * (yBot - yTop);
  const XX = (x) => x0 + (x - PX0) / LX * (x1 - x0);
  if (pool.V > 0.004) {
    g.fillStyle = '#3aa8f0';
    g.beginPath();
    const n = 16;
    for (let i = 0; i <= n; i++) { const x = PX0 + LX * i / n; g.lineTo(XX(x), DY(Math.min(floorAt(x), pool.Ls - seicheH(x) * 1.5))); }
    for (let i = n; i >= 0; i--) { const x = PX0 + LX * i / n; g.lineTo(XX(x), DY(floorAt(x))); }
    g.closePath(); g.fill();
  }
  // kids line marks
  g.fillStyle = '#ffb02e';
  g.fillRect(x0 - 0.5 * u, DY(D_KIDS) - 0.25 * u, 1.1 * u, 0.5 * u); g.fillRect(x1 - 0.6 * u, DY(D_KIDS) - 0.25 * u, 1.1 * u, 0.5 * u);
  // walls
  g.strokeStyle = '#9fb0b8'; g.lineWidth = 0.45 * u; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(x0 - 1.0 * u, yTop); g.lineTo(x0, yTop); g.lineTo(x0, yBot); g.lineTo(x1, yBot); g.lineTo(x1, yTop); g.lineTo(x1 + 1.0 * u, yTop); g.stroke();
  // the movable floor
  g.strokeStyle = '#f4f7f7'; g.lineWidth = 0.9 * u; g.lineCap = 'round';
  g.beginPath(); g.moveTo(XX(PX0) + 0.4 * u, DY(Math.max(-0.5, pool.Fl))); g.lineTo(XX(PX1) - 0.4 * u, DY(Math.max(-0.5, pool.Fr))); g.stroke();
  // little float on the water
  if (pool.V > 0.004) {
    const fx = XX(PX0 + LX * 0.62);
    g.strokeStyle = '#ff6f9f'; g.lineWidth = 0.55 * u;
    g.beginPath(); g.ellipse(fx, DY(Math.min(floorAt(PX0 + LX * 0.62), pool.Ls)) - 0.3 * u, 1.0 * u, 0.45 * u, 0, 0, TAU); g.stroke();
  }
}
function drawPost(g) {
  const u = UI.u, P = UI.post;
  const sh = mach.shake > 0 ? Math.sin(now * 70) * mach.shake * u * 0.9 : 0;
  g.save(); g.translate(sh, 0);
  g.fillStyle = 'rgba(30,35,40,0.22)'; g.beginPath(); g.ellipse(P.x + 2 * u, P.y, P.w * 0.62, 2.2 * u, 0, 0, TAU); g.fill();
  const x0 = P.x - P.w / 2, y0 = P.y - P.h;
  const gr = g.createLinearGradient(x0, 0, x0 + P.w, 0);
  gr.addColorStop(0, '#c3ccd1'); gr.addColorStop(0.35, '#f3f6f7'); gr.addColorStop(1, '#aab4ba');
  g.fillStyle = gr; rrect(g, x0, y0, P.w, P.h, 3 * u); g.fill();
  g.strokeStyle = 'rgba(60,70,80,0.35)'; g.lineWidth = 1; g.stroke();
  g.fillStyle = '#2f7fc4'; g.fillRect(x0, P.y - 4.2 * u, P.w, 1.6 * u);
  drawSection(g);
  // lamp: green = ready, amber blinking = moving, orange = needs fixing
  const L = UI.lamp, mv = machMoving();
  let lc = '#4fd36b';
  if (mach.stall) lc = Math.sin(now * 8) > 0 ? '#ff8a2a' : '#7a3a10';
  else if (mv || mach.lampBlink > 0) lc = Math.sin(now * 10) > 0 ? '#ffd04a' : '#8a7020';
  g.fillStyle = '#3d474d'; g.beginPath(); g.arc(L.x, L.y, L.r * 1.35, 0, TAU); g.fill();
  g.fillStyle = lc; g.beginPath(); g.arc(L.x, L.y, L.r, 0, TAU); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.6)'; g.beginPath(); g.arc(L.x - L.r * 0.3, L.y - L.r * 0.3, L.r * 0.3, 0, TAU); g.fill();
  btn(g, UI.up, ['#ffd36b', '#f59a1b', '#b86a08'], mach.press.up > 0 || mach.hold < 0, -1);
  btn(g, UI.down, ['#8cc8ff', '#2b84d8', '#185a9c'], mach.press.down > 0 || mach.hold > 0, 1);
  btn(g, UI.stop, ['#ff9a8f', '#e8433a', '#a3231c'], mach.press.stop > 0, 0);
  if (mach.stall) drawWrench(g, UI.wrench);
  // empty socket where the nut came out
  if (mach.bolt && !mach.bolt.back) { g.fillStyle = '#4a555c'; g.beginPath(); g.arc(P.x - P.w * 0.25, P.y - P.h * 0.5, 1.0 * u, 0, TAU); g.fill(); }
  g.restore();
}
function drawWrench(g, Wr) {
  const u = UI.u, pulse = 0.5 + 0.5 * Math.sin(now * 5);
  g.save();
  g.fillStyle = `rgba(255,220,120,${0.25 + 0.25 * pulse})`; g.beginPath(); g.arc(Wr.x, Wr.y, Wr.r * (1.25 + 0.15 * pulse), 0, TAU); g.fill();
  g.translate(Wr.x, Wr.y); g.rotate(-0.6 + mach.wrenchAng * 0.5 + Math.sin(now * 3) * 0.08);
  g.fillStyle = '#8f9aa0'; rrect(g, -0.7 * u, -0.4 * u, 4.2 * u, 1.5 * u, 0.6 * u); g.fill();
  g.beginPath(); g.arc(-1.4 * u, 0.35 * u, 1.6 * u, 0, TAU); g.fill();
  g.fillStyle = '#dfe5e8'; g.beginPath(); g.moveTo(-1.4 * u, 0.35 * u); g.lineTo(-3.2 * u, -0.5 * u); g.lineTo(-3.2 * u, 1.2 * u); g.closePath(); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(0, -0.2 * u, 3.2 * u, 0.3 * u);
  g.restore();
  // repair progress dots
  for (let i = 0; i < 3; i++) { g.fillStyle = i < mach.fix ? '#4fd36b' : 'rgba(80,90,95,0.5)'; g.beginPath(); g.arc(Wr.x - 2 * u + i * 2 * u, Wr.y + Wr.r + 1.3 * u, 0.7 * u, 0, TAU); g.fill(); }
}
function drawBolt(g) {
  const b = mach.bolt; if (!b) return;
  const r = UI.u * 1.1;
  g.save(); g.translate(b.x, b.y); g.rotate(b.rot);
  g.fillStyle = '#9aa4aa'; g.beginPath(); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); g.fill();
  g.fillStyle = '#5c666c'; g.beginPath(); g.arc(0, 0, r * 0.45, 0, TAU); g.fill();
  g.restore();
}
function hoseNozzle() {
  const p = proj(UI.nozzleW[0], UI.nozzleW[1], UI.nozzleW[2]);
  if (pool.wild > 0) { const u = UI.u; return [p[0] + Math.sin(now * 7.3) * 4 * u, p[1] - 3 * u - Math.abs(Math.sin(now * 5.1)) * 6 * u]; }
  return [p[0], p[1]];
}
function updateHoseAim() {
  const nw = UI.nozzleW;
  if (pool.wild > 0) {
    const a = Math.sin(now * 2.6) * 1.3 + Math.sin(now * 4.1) * 0.4, L = 1.7 + Math.sin(now * 3.3) * 0.9;
    hoseHit = [nw[0] + Math.sin(a) * L * 1.5, nw[2] + Math.cos(a) * L - 1.0];
  } else hoseHit = [nw[0] + 0.5 + 0.2 * pool.hoseK, 1.0 + 0.4 * pool.hoseK];
  hoseOnDeck = !(hoseHit[0] > PX0 && hoseHit[0] < PX1 && hoseHit[1] > PZ0 && hoseHit[1] < PZ1);
  if (pool.hose > 0 && Math.random() < 0.5) {
    const gy = groundY(hoseHit[0], hoseHit[1]);
    drops.push({ x: hoseHit[0], z: hoseHit[1], y: gy + 0.02, vx: (Math.random() - 0.5) * 0.8, vz: (Math.random() - 0.5) * 0.8, vy: 0.5 + Math.random() * 0.8 * pool.hoseK, r: 0.008 + Math.random() * 0.01 });
  }
}
function drawHose(g) {
  const u = UI.u, T = UI.tap, N = hoseNozzle();
  // standpipe + tap body
  g.fillStyle = 'rgba(30,35,40,0.2)'; g.beginPath(); g.ellipse(T.x + 1.2 * u, T.base, 3.2 * u, 1.1 * u, 0, 0, TAU); g.fill();
  const pg = g.createLinearGradient(T.x - 1.3 * u, 0, T.x + 1.3 * u, 0); pg.addColorStop(0, '#7c878c'); pg.addColorStop(0.4, '#c9d1d4'); pg.addColorStop(1, '#6e797e');
  g.fillStyle = pg; g.fillRect(T.x - 1.3 * u, T.y, 2.6 * u, T.base - T.y);
  g.fillStyle = '#aab3b7'; rrect(g, T.x - 2.4 * u, T.y - 1.2 * u, 4.8 * u, 4.2 * u, 1.1 * u); g.fill();
  g.fillStyle = '#9aa4a9'; rrect(g, T.x + 1.5 * u, T.y + 0.6 * u, 3.6 * u, 1.8 * u, 0.6 * u); g.fill();
  // hose: from the spout down onto the deck, a lazy loop lying on the tiles, up over the lip
  const sx = T.x + 5 * u, sy = T.y + 1.5 * u;
  const c1x = sx + 7 * u, c1y = sy + 3 * u, c2x = N[0] - 11 * u, c2y = N[1] + 8 * u;
  const hosePath = (dy) => { g.beginPath(); g.moveTo(sx, sy + dy); g.bezierCurveTo(c1x, c1y + dy, c2x, c2y + dy, N[0], N[1] + dy); };
  g.lineCap = 'round';
  g.strokeStyle = 'rgba(30,40,30,0.18)'; g.lineWidth = 2.6 * u; hosePath(1.1 * u); g.stroke();   // shadow on the deck
  g.strokeStyle = '#2f8a3c'; g.lineWidth = 2.3 * u; hosePath(0); g.stroke();
  g.strokeStyle = 'rgba(190,240,180,0.55)'; g.lineWidth = 0.6 * u; hosePath(-0.6 * u); g.stroke();
  // brass nozzle pointing at the pool
  const ang = Math.atan2(N[1] - c2y, N[0] - c2x);
  g.save(); g.translate(N[0], N[1]); g.rotate(ang);
  g.fillStyle = '#c98a16'; rrect(g, -1.2 * u, -1.25 * u, 3.4 * u, 2.5 * u, 0.7 * u); g.fill();
  g.fillStyle = '#f1bf45'; rrect(g, -1.0 * u, -1.05 * u, 3.0 * u, 1.0 * u, 0.5 * u); g.fill();
  g.restore();
  // handle wheel (spins when used)
  UI.handleAng += (pool.hose > 0 ? 2 + pool.hoseK : 0) * 0.016 + UI.handleSpin * 0.3;
  g.save(); g.translate(T.x, T.y - 1.6 * u); g.scale(1, 0.55); g.rotate(UI.handleAng);
  g.strokeStyle = '#1f6fc0'; g.lineWidth = 1.2 * u;
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * T.r * 0.95, Math.sin(a) * T.r * 0.95); g.stroke(); }
  g.beginPath(); g.arc(0, 0, T.r, 0, TAU); g.lineWidth = 1.5 * u; g.strokeStyle = '#2a86e0'; g.stroke();
  g.fillStyle = '#e8433a'; g.beginPath(); g.arc(0, 0, 1.2 * u, 0, TAU); g.fill();
  g.restore();
  if (pool.hose > 0) drawStream(g, N);
}
function drawStream(g, N) {
  const u = UI.u, k = pool.hoseK;
  const gy = groundY(hoseHit[0], hoseHit[1]);
  const I = proj(hoseHit[0], gy, hoseHit[1]);
  const mx = (N[0] + I[0]) / 2, my = Math.min(N[1], I[1]) - (2.5 + 2 * k) * u;
  g.save(); g.lineCap = 'round';
  g.strokeStyle = 'rgba(200,235,255,0.45)'; g.lineWidth = (0.9 + 0.45 * k) * u;
  g.beginPath(); g.moveTo(N[0], N[1]); g.quadraticCurveTo(mx, my, I[0], I[1]); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = (0.3 + 0.12 * k) * u;
  g.beginPath(); g.moveTo(N[0], N[1] - 0.2 * u); g.quadraticCurveTo(mx, my - 0.2 * u, I[0], I[1]); g.stroke();
  // beads along the stream
  g.fillStyle = 'rgba(255,255,255,0.8)';
  for (let i = 0; i < 8; i++) { const t = ((now * 2.5 + i / 8) % 1), a = 1 - t; const x = a * a * N[0] + 2 * a * t * mx + t * t * I[0], y = a * a * N[1] + 2 * a * t * my + t * t * I[1]; g.beginPath(); g.arc(x + Math.sin(i * 7 + now * 9) * u * 0.3, y, 0.35 * u, 0, TAU); g.fill(); }
  // splash at the impact
  g.fillStyle = 'rgba(240,250,255,0.5)'; g.beginPath(); g.ellipse(I[0], I[1], (1.5 + k) * u, (0.5 + 0.3 * k) * u, 0, 0, TAU); g.fill();
  // a little rainbow in the spray when it is sunny and the hose is wild
  if (pool.wild > 0 && st.sunI > 0.6) {
    const cols = ['255,90,90', '255,170,70', '255,230,100', '110,220,120', '80,170,250', '150,120,250'];
    for (let i = 0; i < 6; i++) { g.strokeStyle = `rgba(${cols[i]},0.28)`; g.lineWidth = 0.5 * u; g.beginPath(); g.arc(mx, my + 5 * u, (6 - i * 0.55) * u, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); }
  }
  g.restore();
}
function drawBasket(g) {
  const B = UI.basket, u = UI.u, sh = UI.basketShake > 0 ? Math.sin(now * 50) * UI.basketShake * u * 1.5 : 0;
  g.save(); g.translate(B.x + sh, B.y);
  g.fillStyle = 'rgba(30,35,40,0.2)'; g.beginPath(); g.ellipse(1 * u, B.r * 0.4, B.r * 1.05, 1.3 * u, 0, 0, TAU); g.fill();
  // duck heads peeking out
  const n = Math.min(3, ducksHome);
  for (let i = 0; i < n; i++) {
    const hx = (-2.6 + i * 2.6) * u, hy = -B.r * 0.62 - Math.abs(Math.sin(now * 2 + i)) * 0.3 * u, s = 2.1 * u;
    g.fillStyle = '#ffd52e'; g.beginPath(); g.arc(hx, hy, s, 0, TAU); g.fill();
    g.fillStyle = '#ff8a1f'; g.beginPath(); g.ellipse(hx + s * 0.95, hy + s * 0.1, s * 0.55, s * 0.28, 0, 0, TAU); g.fill();
    g.fillStyle = '#2b2b33'; g.beginPath(); g.arc(hx + s * 0.35, hy - s * 0.25, s * 0.16, 0, TAU); g.fill();
  }
  const tg = g.createLinearGradient(0, -B.r * 0.6, 0, B.r * 0.4); tg.addColorStop(0, '#6cc0ff'); tg.addColorStop(1, '#2a74bf');
  g.fillStyle = tg;
  g.beginPath(); g.moveTo(-B.r, -B.r * 0.55); g.lineTo(B.r, -B.r * 0.55); g.lineTo(B.r * 0.8, B.r * 0.38); g.lineTo(-B.r * 0.8, B.r * 0.38); g.closePath(); g.fill();
  g.fillStyle = '#8fd0ff'; rrect(g, -B.r * 1.06, -B.r * 0.66, B.r * 2.12, B.r * 0.24, B.r * 0.1); g.fill();
  g.fillStyle = 'rgba(20,60,110,0.35)';
  for (let j = 0; j < 2; j++) for (let i = 0; i < 4; i++) { g.beginPath(); g.ellipse((-0.55 + i * 0.37) * B.r * (1 - j * 0.1), (-0.15 + j * 0.3) * B.r, B.r * 0.09, B.r * 0.06, 0, 0, TAU); g.fill(); }
  g.restore();
}
function drawHook(g) {
  if (!hook.on) return;
  const u = UI.u, tp = proj(hook.tip[0], hook.tip[1], hook.tip[2]);
  const bx = W * 0.5 + (tp[0] - W * 0.5) * 0.3, by = H + 6 * u;
  g.save(); g.lineCap = 'round';
  g.strokeStyle = '#69757b'; g.lineWidth = 1.5 * u; g.beginPath(); g.moveTo(bx, by); g.lineTo(tp[0], tp[1]); g.stroke();
  g.strokeStyle = 'rgba(240,245,248,0.8)'; g.lineWidth = 0.45 * u; g.beginPath(); g.moveTo(bx - 0.3 * u, by); g.lineTo(tp[0] - 0.2 * u, tp[1]); g.stroke();
  const hs = Math.max(1.4 * u, cam.f * 0.14 / Math.max(0.5, tp[2]));
  g.strokeStyle = '#c3ccd0'; g.lineWidth = Math.max(2, hs * 0.22);
  g.beginPath(); g.arc(tp[0] + hs * 0.45, tp[1] + hs * 0.2, hs * 0.45, Math.PI, Math.PI * 0.05, true); g.stroke();
  g.restore();
}
// smooth blob outline through the puddle's 16 wobbly radii (midpoint quadratic curves)
function puddlePath(g, p, sc, dx, dz, y) {
  const P = [];
  for (let i = 0; i < 16; i++) { const t = i / 16 * TAU, k = p.pts[i] * sc; P.push(proj(p.x + dx + Math.cos(t) * p.r * k * 1.4, y, p.z + dz + Math.sin(t) * p.r * k)); }
  g.beginPath(); g.moveTo((P[15][0] + P[0][0]) / 2, (P[15][1] + P[0][1]) / 2);
  for (let i = 0; i < 16; i++) { const a = P[i], b = P[(i + 1) & 15]; g.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); }
  g.closePath();
}
function drawPuddles(g) {
  for (const p of puddles) {
    if (p.r < 0.015) continue;
    const c = proj(p.x, DECK_Y, p.z); if (c[2] < 0.3) continue;
    puddlePath(g, p, 1.13, 0, 0, DECK_Y + 0.003);                 // wet, darker tiles around it
    g.fillStyle = 'rgba(70,84,92,0.13)'; g.fill();
    puddlePath(g, p, 1, 0, 0, DECK_Y + 0.004);                    // the water itself
    g.fillStyle = 'rgba(140,196,226,0.36)'; g.fill();
    g.strokeStyle = 'rgba(250,254,255,0.45)'; g.lineWidth = Math.max(1, cam.f * 0.012 / c[2]); g.stroke();
    puddlePath(g, p, 0.52, -p.r * 0.2, p.r * 0.25, DECK_Y + 0.005); // sky reflected in it
    g.fillStyle = `rgba(238,249,255,${(0.24 + 0.1 * Math.sin(now * 1.7 + p.ph)).toFixed(3)})`; g.fill();
    const s = proj(p.x - p.r * 0.45, DECK_Y + 0.006, p.z + p.r * 0.45), tw = 0.5 + 0.5 * Math.sin(now * 2.3 + p.ph * 3);
    const rr = Math.max(1.2, cam.f * 0.03 / s[2]) * (0.6 + 0.5 * tw);
    g.fillStyle = `rgba(255,255,250,${(0.55 + 0.4 * tw).toFixed(3)})`;
    g.beginPath(); g.ellipse(s[0], s[1], rr * 1.8, rr * 0.7, 0, 0, TAU); g.fill();
  }
}
const squeegees = [];
function drawSqueegees(g, dt) {
  for (let i = squeegees.length - 1; i >= 0; i--) {
    const s = squeegees[i]; s.t += dt;
    if (s.t > 0.45) { squeegees.splice(i, 1); continue; }
    const k = s.t / 0.45, z = s.z - 0.3 + k * 0.55;
    const a = proj(s.x - s.w / 2, DECK_Y + 0.02, z), b = proj(s.x + s.w / 2, DECK_Y + 0.02, z), h = proj(s.x + 0.15, 0.85, z - 0.7);
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    g.save(); g.globalAlpha = k > 0.8 ? (1 - k) * 5 : 1; g.lineCap = 'round';
    g.strokeStyle = '#ffb02e'; g.lineWidth = UI.u * 0.9; g.beginPath(); g.moveTo(m[0], m[1]); g.lineTo(h[0], h[1]); g.stroke();
    g.strokeStyle = '#3c4a52'; g.lineWidth = UI.u * 1.3; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
    g.restore();
  }
}
// water sheeting over the lip while it overflows; the gutter glinting when it is brim-full
function drawSpillSheet(g) {
  const a = pool.spillVis;
  if (a > 0.02) {
    g.save();
    for (const [z0, z1] of [[PZ0 + 0.03, PZ0 - GUT - 0.22], [PZ1 - 0.03, PZ1 + GUT + 0.22]]) {
      const sp = projPoly([[PX0 - GUT, DECK_Y + 0.01, z0], [PX1 + GUT, DECK_Y + 0.01, z0], [PX1 + GUT, DECK_Y + 0.01, z1], [PX0 - GUT, DECK_Y + 0.01, z1]]);
      if (sp.length > 2) { pathPoly(g, sp); g.fillStyle = `rgba(150,205,235,${(0.38 * a).toFixed(3)})`; g.fill(); }
      g.strokeStyle = `rgba(245,252,255,${(0.75 * a).toFixed(3)})`; g.lineCap = 'round';
      for (let i = 0; i < 34; i++) {
        const x = cam.x - 8 + i * 0.5 + Math.sin(i * 3.7) * 0.2, ph = (now * 1.4 + i * 0.37) % 1, z = z0 + (z1 - z0) * ph;
        const p = proj(x, DECK_Y + 0.012, z), q = proj(x, DECK_Y + 0.012, z + (z1 - z0) * 0.12);
        if (p[2] < 0.3) continue;
        g.globalAlpha = 1 - ph; g.lineWidth = Math.max(1, cam.f * 0.02 / p[2]);
        g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke();
      }
      g.globalAlpha = 1;
    }
    g.restore();
  } else if (meanFloor() < 0.6 && pool.Ls < 0.01 && pool.V > 0.01) {
    // brim-full gutter: little glints along the near grating (a gentle "careful" sign)
    g.save(); g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 18; i++) {
      const x = cam.x - 6 + ((i * 0.618) % 1) * 12, tw = Math.sin(now * 3 + i * 1.7);
      if (tw < 0.6) continue;
      const p = proj(x, DECK_Y + 0.01, PZ0 - GUT * 0.5); if (p[2] < 0.3) continue;
      g.fillStyle = `rgba(255,255,255,${((tw - 0.6) * 1.6).toFixed(3)})`; g.beginPath(); g.arc(p[0], p[1], 1.6, 0, TAU); g.fill();
    }
    g.restore();
  }
}
// whirlpool: bright spiral streaks over the drain
function drawWhirl(g) {
  const w = pool.whirl; if (w < 0.03) return;
  const wy = -pool.Ls;
  g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
  for (let arm = 0; arm < 3; arm++) {
    g.beginPath();
    for (let i = 0; i <= 24; i++) {
      const t = i / 24, r = 0.15 + t * 1.8, a = arm * TAU / 3 + t * 4.2 - now * 3.2;
      const p = proj(DRX + Math.cos(a) * r, wy + whirlH(DRX + Math.cos(a) * r, DRZ + Math.sin(a) * r), DRZ + Math.sin(a) * r);
      i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]);
    }
    g.strokeStyle = `rgba(235,250,255,${(0.32 * w).toFixed(3)})`; g.lineWidth = 2; g.stroke();
  }
  g.restore();
}
// the end of the movable floor lifted out of the pool (a tiled slide)
function drawRamp(g) {
  if (Math.min(pool.Fl, pool.Fr) >= -0.004 || Math.abs(pool.fb) < 1e-5) return;
  const fb = pool.fb, fa = pool.fa;
  const x0 = clamp(-fa / fb, PX0, PX1), xe = fb < 0 ? PX1 : PX0, ye = -floorAt(xe);
  const yAt = (x) => Math.max(0, -(fa + fb * x));
  const lit = 0.72 + 0.28 * st.sunI;
  const c = (r, g2, b) => `rgb(${Math.round(r * lit)},${Math.round(g2 * lit)},${Math.round(b * lit)})`;
  // near edge of the plate (stainless), seen from the front
  {
    const pts = [];
    for (let i = 0; i <= 8; i++) { const x = x0 + (xe - x0) * i / 8; pts.push([x, yAt(x), PZ0]); }
    for (let i = 8; i >= 0; i--) { const x = x0 + (xe - x0) * i / 8; pts.push([x, Math.max(0, yAt(x) - 0.22), PZ0]); }
    fillPoly3(g, pts, c(150, 160, 166));
  }
  // top face: wet near the water, dry higher up
  const top = [[x0, 0, PZ0], [xe, ye, PZ0], [xe, ye, PZ1], [x0, 0, PZ1]];
  const sp = projPoly(top); if (sp.length < 3) return;
  const a = proj(x0, 0, 5), b = proj(xe, ye, 5);
  const gr = g.createLinearGradient(a[0], a[1], b[0], b[1]);
  gr.addColorStop(0, c(128, 178, 192)); gr.addColorStop(0.35, c(178, 214, 222)); gr.addColorStop(1, c(204, 230, 234));
  pathPoly(g, sp); g.fillStyle = gr; g.fill();
  g.save(); pathPoly(g, sp); g.clip();
  const line = (p, q, col, w) => { const P = proj(p[0], p[1], p[2]), Q = proj(q[0], q[1], q[2]); if (P[2] < 0.2 || Q[2] < 0.2) return; g.strokeStyle = col; g.lineWidth = Math.max(0.6, cam.f * w / Math.min(P[2], Q[2])); g.beginPath(); g.moveTo(P[0], P[1]); g.lineTo(Q[0], Q[1]); g.stroke(); };
  const xa = Math.min(x0, xe), xb = Math.max(x0, xe);
  // tile grout (0.5 m) + panel seams (2 m × 2.5 m)
  for (let x = Math.ceil(xa * 2) / 2; x < xb; x += 0.5) line([x, yAt(x), PZ0], [x, yAt(x), PZ1], (Math.abs(((x - PX0) / 2) % 1) < 0.01) ? 'rgba(70,95,105,0.45)' : 'rgba(120,150,160,0.28)', 0.012);
  for (let z = 0.5; z < PZ1; z += 0.5) line([x0, 0, z], [xe, ye, z], (z % 2.5 < 0.01) ? 'rgba(70,95,105,0.45)' : 'rgba(120,150,160,0.28)', 0.012);
  // lane lines with T ends
  for (let i = 0; i < 4; i++) {
    const z = LANE0 + i * LANE_P, la = Math.max(xa, PX0 + 2), lb = Math.min(xb, PX1 - 2);
    if (lb > la) fillPoly3(g, [[la, yAt(la) + 0.002, z - LANE_HW], [lb, yAt(lb) + 0.002, z - LANE_HW], [lb, yAt(lb) + 0.002, z + LANE_HW], [la, yAt(la) + 0.002, z + LANE_HW]], 'rgba(22,44,104,0.85)');
    const xt = PX1 - 2;
    if (xt > xa && xt < xb) fillPoly3(g, [[xt - 0.125, yAt(xt) + 0.003, z - 0.5], [xt + 0.125, yAt(xt) + 0.003, z - 0.5], [xt + 0.125, yAt(xt) + 0.003, z + 0.5], [xt - 0.125, yAt(xt) + 0.003, z + 0.5]], 'rgba(22,44,104,0.85)');
  }
  // water running down the slide
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 22; i++) {
    const z = 0.3 + ((i * 0.618) % 1) * 9.4, ph = (now * 0.6 + i * 0.37) % 1, x = xe + (x0 - xe) * ph;
    line([x, yAt(x) + 0.004, z], [x + (x0 - xe) * 0.06, yAt(x + (x0 - xe) * 0.06) + 0.004, z], `rgba(220,245,255,${(0.35 * Math.sin(ph * Math.PI)).toFixed(3)})`, 0.02);
  }
  g.restore();
  // stainless trim along the raised end
  g.strokeStyle = 'rgba(235,240,242,0.9)'; g.lineWidth = 1.5;
  const t1 = proj(xe, ye, PZ0), t2 = proj(xe, ye, PZ1), n1 = proj(x0, 0, PZ0);
  g.beginPath(); g.moveTo(n1[0], n1[1]); g.lineTo(t1[0], t1[1]); g.lineTo(t2[0], t2[1]); g.stroke();
}
// sparkles in the world (glints) and on screen (sparks), steam puffs
const glints = [], sparks = [], puffs = [];
function sparkAt(x, y, z, n, col) {
  for (let i = 0; i < n; i++) glints.push({ x: x + (Math.random() - 0.5) * 0.3, y, z: z + (Math.random() - 0.5) * 0.3, vx: (Math.random() - 0.5) * 0.5, vy: 0.3 + Math.random() * 0.6, vz: (Math.random() - 0.5) * 0.5, life: 0.7 + Math.random() * 0.6, t: 0, col });
}
function newPuff(k) {
  const P = UI.post, u = UI.u;
  return { x: P.x + (Math.random() - 0.5) * P.w * 0.5, y: P.y - P.h * 0.55, vx: (Math.random() - 0.5) * 30, vy: -(30 + Math.random() * 40), r: (1.4 + Math.random()) * u, life: 1.8, t: 0, k };
}
function star(g, x, y, s) { g.beginPath(); g.moveTo(x, y - s); g.lineTo(x + s * 0.28, y - s * 0.28); g.lineTo(x + s, y); g.lineTo(x + s * 0.28, y + s * 0.28); g.lineTo(x, y + s); g.lineTo(x - s * 0.28, y + s * 0.28); g.lineTo(x - s, y); g.lineTo(x - s * 0.28, y - s * 0.28); g.closePath(); g.fill(); }
function drawParticles(g, dt) {
  g.save(); g.globalCompositeOperation = 'lighter';
  for (let i = glints.length - 1; i >= 0; i--) {
    const q = glints[i]; q.t += dt; if (q.t > q.life) { glints.splice(i, 1); continue; }
    q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; q.vy -= 0.4 * dt;
    const p = proj(q.x, q.y, q.z); if (p[2] < 0.3) continue;
    const a = Math.sin(q.t / q.life * Math.PI);
    g.fillStyle = `rgba(${q.col},${(0.9 * a).toFixed(3)})`; star(g, p[0], p[1], Math.max(2, cam.f * 0.05 / p[2]) * (0.6 + 0.4 * a));
  }
  for (let i = sparks.length - 1; i >= 0; i--) {
    const q = sparks[i]; q.t += dt; if (q.t > q.life) { sparks.splice(i, 1); continue; }
    q.x += q.vx * dt; q.y += q.vy * dt; q.vy += 200 * dt;
    g.fillStyle = `rgba(${q.col},${(1 - q.t / q.life).toFixed(3)})`; star(g, q.x, q.y, q.s * 1.6);
  }
  g.restore();
  for (let i = puffs.length - 1; i >= 0; i--) {
    const q = puffs[i]; q.t += dt; if (q.t > q.life) { puffs.splice(i, 1); continue; }
    q.x += q.vx * dt; q.y += q.vy * dt; q.vy *= Math.exp(-dt * 0.8); q.r += dt * 9 * UI.u * 0.3;
    const a = 0.5 * q.k * (1 - q.t / q.life);
    const gr = g.createRadialGradient(q.x, q.y, 0, q.x, q.y, q.r);
    gr.addColorStop(0, `rgba(250,252,255,${a.toFixed(3)})`); gr.addColorStop(1, 'rgba(250,252,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(q.x, q.y, q.r, 0, TAU); g.fill();
  }
}
function drawRainbow(g) {
  if (rainbowT <= 0) return;
  const a = Math.min(1, rainbowT / 2) * Math.min(1, (10 - rainbowT) * 1.5);
  const cols = ['255,90,90', '255,170,70', '255,230,100', '110,220,120', '80,170,250', '150,120,250'];
  const cx = W * 0.55, cy = H * 1.05, R = Math.max(W, H) * 0.78, u = UI.u;
  g.save();
  for (let i = 0; i < 6; i++) { g.strokeStyle = `rgba(${cols[i]},${(0.2 * a).toFixed(3)})`; g.lineWidth = 1.3 * u; g.beginPath(); g.arc(cx, cy, R - i * 1.25 * u, Math.PI * 1.08, Math.PI * 1.92); g.stroke(); }
  g.restore();
}
// =====================================================================================
// Badges (found results, saved) — little picture icons, no words
// =====================================================================================
function drawIcon(g, id, x, y, r) {
  const L = (c, w) => { g.strokeStyle = c; g.lineWidth = Math.max(1, r * w); g.lineCap = 'round'; g.lineJoin = 'round'; };
  const sun = (sx, sy, sr) => {
    g.fillStyle = '#ffc928'; g.beginPath(); g.arc(sx, sy, sr, 0, TAU); g.fill();
    L('#ffb000', 0.09); for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; g.beginPath(); g.moveTo(sx + Math.cos(a) * sr * 1.3, sy + Math.sin(a) * sr * 1.3); g.lineTo(sx + Math.cos(a) * sr * 1.65, sy + Math.sin(a) * sr * 1.65); g.stroke(); }
  };
  const U = (h, fill, lvl) => { // pool cross-section
    if (fill) { g.fillStyle = '#3aa8f0'; g.fillRect(x - r * 0.55, y + r * 0.55 - h * lvl, r * 1.1, h * lvl); }
    L('#5b6b74', 0.1); g.beginPath(); g.moveTo(x - r * 0.55, y + r * 0.55 - h); g.lineTo(x - r * 0.55, y + r * 0.55); g.lineTo(x + r * 0.55, y + r * 0.55); g.lineTo(x + r * 0.55, y + r * 0.55 - h); g.stroke();
  };
  const ring = (rx, ry, rr) => { L('#ff6f9f', 0.16); g.beginPath(); g.ellipse(rx, ry, rr, rr * 0.5, 0, 0, TAU); g.stroke(); };
  const drop = (dx, dy, s) => { g.fillStyle = '#3aa8f0'; g.beginPath(); g.moveTo(dx, dy - s); g.quadraticCurveTo(dx + s * 0.8, dy + s * 0.2, dx, dy + s * 0.6); g.quadraticCurveTo(dx - s * 0.8, dy + s * 0.2, dx, dy - s); g.fill(); };
  const duck = (dx, dy, s) => { g.fillStyle = '#ffd52e'; g.beginPath(); g.ellipse(dx, dy, s, s * 0.6, 0, 0, TAU); g.fill(); g.beginPath(); g.arc(dx + s * 0.55, dy - s * 0.6, s * 0.45, 0, TAU); g.fill(); g.fillStyle = '#ff8a1f'; g.beginPath(); g.ellipse(dx + s * 1.05, dy - s * 0.55, s * 0.28, s * 0.14, 0, 0, TAU); g.fill(); };
  const ballI = (bx, by, br) => { const c = ['#e22e28', '#fafaf6', '#2468d6', '#face28']; for (let i = 0; i < 4; i++) { g.fillStyle = c[i]; g.beginPath(); g.moveTo(bx, by); g.arc(bx, by, br, i * Math.PI / 2, (i + 1) * Math.PI / 2); g.fill(); } };
  switch (id) {
    case 'kidsA': sun(x, y, r * 0.36); g.fillStyle = '#fff6b0'; star(g, x + r * 0.55, y - r * 0.5, r * 0.25); star(g, x - r * 0.55, y + r * 0.45, r * 0.18); break;
    case 'kidsB': sun(x, y, r * 0.36); break;
    case 'kidsC': sun(x - r * 0.2, y - r * 0.15, r * 0.3); g.fillStyle = '#e8eef2'; g.beginPath(); g.arc(x, y + r * 0.25, r * 0.28, 0, TAU); g.arc(x + r * 0.3, y + r * 0.15, r * 0.3, 0, TAU); g.arc(x + r * 0.5, y + r * 0.35, r * 0.22, 0, TAU); g.fill(); break;
    case 'splash': L('#3aa8f0', 0.1); g.beginPath(); g.moveTo(x - r * 0.6, y + r * 0.45); g.quadraticCurveTo(x, y + r * 0.25, x + r * 0.6, y + r * 0.45); g.stroke(); drop(x, y - r * 0.25, r * 0.28); drop(x - r * 0.4, y - r * 0.05, r * 0.2); drop(x + r * 0.4, y - r * 0.05, r * 0.2); break;
    case 'deep': U(r * 1.0, true, 0.95); g.fillStyle = '#1f6fb0'; g.fillRect(x - r * 0.55, y + r * 0.05, r * 1.1, r * 0.5); break;
    case 'dunk': L('#3aa8f0', 0.12); g.beginPath(); g.moveTo(x - r * 0.6, y + r * 0.5); g.quadraticCurveTo(x, y + r * 0.3, x + r * 0.6, y + r * 0.5); g.stroke(); ballI(x, y - r * 0.15, r * 0.3); L('rgba(90,110,120,0.7)', 0.07); for (const d of [-0.2, 0, 0.2]) { g.beginPath(); g.moveTo(x + d * r, y + r * 0.25); g.lineTo(x + d * r, y + r * 0.42); g.stroke(); } break;
    case 'over': U(r * 0.7, true, 1); drop(x - r * 0.75, y - r * 0.2, r * 0.18); drop(x + r * 0.75, y - r * 0.2, r * 0.18); drop(x, y - r * 0.4, r * 0.2); break;
    case 'clean': L('#ffb02e', 0.12); g.beginPath(); g.moveTo(x + r * 0.35, y - r * 0.5); g.lineTo(x, y + r * 0.15); g.stroke(); L('#3c4a52', 0.18); g.beginPath(); g.moveTo(x - r * 0.4, y + r * 0.2); g.lineTo(x + r * 0.3, y + r * 0.35); g.stroke(); g.fillStyle = '#ffe680'; star(g, x - r * 0.4, y - r * 0.3, r * 0.22); star(g, x + r * 0.5, y + r * 0.1, r * 0.15); break;
    case 'reach': U(r * 1.0, true, 0.25); ring(x, y + r * 0.22, r * 0.22); L('#8f9aa0', 0.1); g.beginPath(); g.moveTo(x + r * 0.3, y - r * 0.75); g.lineTo(x + r * 0.05, y - r * 0.2); g.stroke(); g.beginPath(); g.arc(x + r * 0.13, y - r * 0.15, r * 0.1, Math.PI, 0.2 * Math.PI, true); g.stroke(); break;
    case 'rescue': ring(x - r * 0.05, y + r * 0.25, r * 0.32); L('#8f9aa0', 0.1); g.beginPath(); g.moveTo(x + r * 0.45, y - r * 0.6); g.lineTo(x, y + r * 0.05); g.stroke(); g.fillStyle = '#ffe680'; star(g, x - r * 0.5, y - r * 0.35, r * 0.18); break;
    case 'empty': U(r * 0.8, false, 0); g.fillStyle = '#5b6b74'; g.beginPath(); g.arc(x, y + r * 0.45, r * 0.08, 0, TAU); g.fill(); break;
    case 'slide': g.fillStyle = '#3aa8f0'; g.beginPath(); g.moveTo(x - r * 0.6, y + r * 0.55); g.lineTo(x - r * 0.6, y + r * 0.25); g.lineTo(x, y + r * 0.25); g.lineTo(x - r * 0.15, y + r * 0.55); g.fill(); L('#7d8a92', 0.1); g.beginPath(); g.moveTo(x - r * 0.65, y + r * 0.55); g.lineTo(x + r * 0.65, y - r * 0.3); g.stroke(); duck(x + r * 0.15, y - r * 0.12, r * 0.2); break;
    case 'wave': g.fillStyle = '#3aa8f0'; g.beginPath(); g.moveTo(x - r * 0.65, y + r * 0.5); g.quadraticCurveTo(x - r * 0.3, y - r * 0.6, x + r * 0.35, y - r * 0.35); g.quadraticCurveTo(x + r * 0.05, y - r * 0.1, x + r * 0.3, y + r * 0.15); g.quadraticCurveTo(x + r * 0.5, y + r * 0.35, x + r * 0.65, y + r * 0.5); g.closePath(); g.fill(); L('#fff', 0.07); g.beginPath(); g.moveTo(x - r * 0.35, y - r * 0.05); g.quadraticCurveTo(x - r * 0.15, y - r * 0.4, x + r * 0.25, y - r * 0.33); g.stroke(); break;
    case 'whirl': L('#2a86e0', 0.1); g.beginPath(); for (let i = 0; i <= 40; i++) { const t = i / 40, a = t * 3.2 * TAU, rr = r * 0.62 * t; i ? g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.75) : g.moveTo(x, y); } g.stroke(); break;
    case 'stall': g.fillStyle = '#dfe6ea'; g.beginPath(); g.arc(x - r * 0.2, y - r * 0.2, r * 0.3, 0, TAU); g.arc(x + r * 0.15, y - r * 0.35, r * 0.25, 0, TAU); g.arc(x + r * 0.3, y - r * 0.05, r * 0.22, 0, TAU); g.fill(); g.fillStyle = '#8f9aa0'; g.beginPath(); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; g.lineTo(x - r * 0.25 + Math.cos(a) * r * 0.22, y + r * 0.4 + Math.sin(a) * r * 0.22); } g.fill(); g.fillStyle = '#4a555c'; g.beginPath(); g.arc(x - r * 0.25, y + r * 0.4, r * 0.08, 0, TAU); g.fill(); break;
    case 'wild': L('#2f8a3c', 0.16); g.beginPath(); g.moveTo(x - r * 0.6, y + r * 0.5); g.bezierCurveTo(x - r * 0.1, y + r * 0.6, x - r * 0.5, y - r * 0.1, x - r * 0.1, y - r * 0.1); g.stroke(); for (let i = 0; i < 5; i++) drop(x + r * (0.1 + i * 0.12), y - r * (0.35 - i * 0.14), r * 0.11); break;
  }
}
function slotPos(i) { const u = UI.u, r = 2.4 * u; return [1.6 * u + r + (i % 8) * 5.4 * u, 1.6 * u + r + Math.floor(i / 8) * 5.4 * u, r]; }
function drawBadges(g, dt) {
  for (let i = 0; i < BADGES.length; i++) {
    const id = BADGES[i], [x, y, r] = slotPos(i), have = saved.found[id];
    const fl = slotFlash[id] || 0; if (fl > 0) slotFlash[id] = Math.max(0, fl - dt);
    const rr = r * (1 + 0.25 * Math.sin(fl * Math.PI));
    if (have) {
      g.fillStyle = 'rgba(255,255,255,0.85)'; g.beginPath(); g.arc(x, y, rr, 0, TAU); g.fill();
      g.strokeStyle = sessionFound[id] ? 'rgba(255,190,60,0.9)' : 'rgba(120,150,170,0.5)'; g.lineWidth = 1.5; g.stroke();
      drawIcon(g, id, x, y, rr * 0.85);
    } else {
      g.fillStyle = 'rgba(255,255,255,0.22)'; g.beginPath(); g.arc(x, y, r * 0.8, 0, TAU); g.fill();
    }
  }
  for (let i = pops.length - 1; i >= 0; i--) {
    const P = pops[i]; P.t += dt;
    const T = P.first ? 2.2 : 1.3;
    if (P.t > T) { pops.splice(i, 1); slotFlash[P.id] = 0.5; continue; }
    const [tx, ty, tr] = slotPos(BADGES.indexOf(P.id)), u = UI.u;
    const grow = smooth(0, 0.3, P.t), fly = smooth(T - 0.7, T, P.t);
    const R = (P.first ? 7 : 5) * u * grow * (1 - fly) + tr * fly;
    const x = P.sx + (tx - P.sx) * fly, y = P.sy + (ty - P.sy) * fly - Math.sin(fly * Math.PI) * 4 * u;
    if (P.first && P.t < T - 0.7) { g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = `rgba(255,240,180,${(0.35 * (1 - P.t / T)).toFixed(3)})`; for (let k = 0; k < 8; k++) { const a = k / 8 * TAU + P.t * 2; star(g, x + Math.cos(a) * R * 1.5, y + Math.sin(a) * R * 1.5, u * 1.3); } g.restore(); }
    g.fillStyle = 'rgba(255,255,255,0.95)'; g.beginPath(); g.arc(x, y, R, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(255,190,60,0.95)'; g.lineWidth = Math.max(1.5, R * 0.08); g.stroke();
    drawIcon(g, P.id, x, y, R * 0.85);
  }
}

// =====================================================================================
// Hints: soft rings on something worth touching (first ▲, then whatever was not tried yet)
// =====================================================================================
let hintA = 0, hintPos = null, hintCycle = 0;
function hintTarget() {
  if (now < 2.2) return null;
  if (st.firstCmd < 0 && !st.autoOn && mach.used.up === 0) return [UI.up.x, UI.up.y, UI.up.r];
  if (now - st.lastInput < 8) return null;
  if (mach.stall) return [UI.wrench.x, UI.wrench.y, UI.wrench.r];
  if (puddles.length) { const p = puddles.reduce((a, b) => (b.r > a.r ? b : a)); const q = proj(p.x, DECK_Y, p.z); return [q[0], q[1], UI.u * 4]; }
  if (pool.Ls > 0.6 || pool.V < 0.02) return [UI.tap.x, UI.tap.y, UI.tap.r];
  const c = [['up', UI.up], ['basket', UI.basket], ['bob', null], ['hose', UI.tap], ['down', UI.down], ['stop', UI.stop], ['toy', null]];
  c.sort((a, b) => mach.used[a[0]] - mach.used[b[0]]);
  const pick = c[Math.floor((now - st.lastInput - 8) / 6) % 3];
  if (pick[0] === 'bob') { const p = proj(bob.x, bob.y, bob.z); return [p[0], p[1], UI.u * 3.5]; }
  if (pick[0] === 'toy') { const o = toys[1 + (Math.floor(now / 20) % 3)]; if (o.state !== 'swim') return null; const p = proj(o.x, o.y, o.z); return [p[0], p[1], UI.u * 4]; }
  return [pick[1].x, pick[1].y, pick[1].r];
}
function drawHint(g) {
  const t = hintTarget();
  hintA = t ? Math.min(1, hintA + 0.03) : Math.max(0, hintA - 0.05);
  if (t) hintPos = t;
  if (hintA <= 0 || !hintPos) return;
  const [x, y, r] = hintPos, cyc = (now % 1.8) / 1.8;
  g.save(); g.lineWidth = 3;
  for (const c of [cyc, (cyc + 0.5) % 1]) { g.strokeStyle = `rgba(255,255,255,${(0.7 * (1 - c) * hintA).toFixed(3)})`; g.beginPath(); g.arc(x, y, r * (1.1 + c * 0.9), 0, TAU); g.stroke(); }
  g.restore();
}

// =====================================================================================
// Input
// =====================================================================================
const ptrs = new Map();
const tapHist = [];
function inBox(B, X, Y) { return B && Math.abs(X - B.cx) < B.hw && Math.abs(Y - B.cy) < B.hh; }
function hitC(B, X, Y, k) { return B && Math.hypot(X - B.x, Y - B.y) < B.r * k; }
function pick(X, Y) {
  if (mach.stall && (hitC(UI.wrench, X, Y, 1.6) || inBox(UI.post, X, Y) && !hitC(UI.up, X, Y, 1.1) && !hitC(UI.down, X, Y, 1.1) && !hitC(UI.stop, X, Y, 1.1))) return { k: 'wrench' };
  if (hitC(UI.up, X, Y, 1.3)) return { k: 'up' };
  if (hitC(UI.down, X, Y, 1.3)) return { k: 'down' };
  if (hitC(UI.stop, X, Y, 1.45)) return { k: 'stop' };
  if (inBox(UI.post, X, Y)) return { k: 'post' };
  if (hitC(UI.tap, X, Y, 1.7) || inBox(UI.tapBox, X, Y)) return { k: 'hose' };
  if (inBox(UI.basket, X, Y)) return { k: 'basket' };
  let best = null, bd = 1;
  for (const o of toys.concat(ducks)) {
    if (o.state === 'hook' || o.state === 'air') continue;
    const p = proj(o.x, o.y + (o.kind === 'duck' ? 0.08 : 0.02), o.z); if (p[2] < 0.3) continue;
    const rr = Math.max(cam.f * o.r * 1.3 / p[2], UI.u * 4.2);
    const d = Math.hypot(X - p[0], Y - p[1]) / rr;
    if (d < bd) { bd = d; best = o; }
  }
  if (best) return { k: 'toy', o: best };
  { const p = proj(bob.x, bob.y, bob.z); if (Math.hypot(X - p[0], Y - p[1]) < Math.max(cam.f * 0.25 / p[2], UI.u * 3.8)) return { k: 'bob' }; }
  const dp = screenToPlane(X, Y, DECK_Y);
  if (dp) for (const p of puddles) if (Math.hypot((dp[0] - p.x) / 1.4, dp[1] - p.z) < p.r * 1.2 + 0.15) return { k: 'puddle', p };
  // the pool (or the nearest bit of water)
  let w = screenToPlane(X, Y, 0);
  let inside = w && w[0] > PX0 && w[0] < PX1 && w[1] > PZ0 && w[1] < PZ1;
  if (inside && pool.Ls > 0.01) { const w2 = screenToPlane(X, Y, -pool.Ls); if (w2) w = w2; }
  if (!w) w = [cam.x, 4.6];
  return { k: 'water', x: clamp(w[0], PX0 + 0.3, PX1 - 0.3), z: clamp(w[1], PZ0 + 0.3, PZ1 - 0.3) };
}
function toyTap(o) {
  mach.used.toy++; st.lastInput = now;
  if (o.state === 'deck') { if (o.kind === 'duck') duckHome(o); else tossBack(o); return; }
  if (o.state !== 'swim') return;
  if (o.kind === 'ring') { hookTo(o); return; }
  const wet = pool.V > 0.004, wy = wet ? surfY(o.x, o.z) : -1e9, depth = wy + floorAt(o.x);
  if (o.kind === 'duck') {
    o.hop = 0.4; squeak(1);
    if (depth > o.draft) splashAt(o.x, o.z, 0.3);
    o.vx += (Math.random() - 0.5) * 0.7 + (o.beached ? pool.fb * 6 : 0); o.vz += (Math.random() - 0.5) * 0.4;
    return;
  }
  // the ball: dunk it in deep water, hop in shallow water, bounce on a dry floor
  if (depth > 1.2) { o.dunk = 0.0001; plop(0.1); simImpulse(o.x, o.z, -0.05, 0.2); }
  else if (depth > o.draft) { o.state = 'air'; o.vy = 2.8; o.vx += (Math.random() - 0.5) * 0.8; o.vz += (Math.random() - 0.5) * 0.8; splashAt(o.x, o.z, 0.6); }
  else { o.state = 'air'; o.vy = 4.0; o.y += 0.01; o.vx += (Math.random() - 0.5) * 0.6; boing(1); }
}
function waterTap(x, z, power) {
  st.lastInput = now;
  tapHist.push({ t: now, x, z });
  while (tapHist.length && now - tapHist[0].t > 1.4) tapHist.shift();
  const rapid = tapHist.filter(h => Math.hypot(h.x - x, h.z - z) < 2.5).length;
  const wet = pool.V > 0.004, depth = wet ? floorAt(x) - pool.Ls : 0;
  if (!wet || depth < 0.02) {
    // dry tiles: just a little "tap" and a sparkle; nudge whatever sits there
    sparkAt(x, -floorAt(x) + 0.02, z, 4, '255,250,230'); tok(0.05);
    for (const o of toys.concat(ducks)) if (o.state === 'swim') { const dx = o.x - x, dz = o.z - z, d = Math.hypot(dx, dz); if (d < 1.5 && d > 1e-3) { o.vx += dx / d * 0.8; o.vz += dz / d * 0.5; } }
    return;
  }
  const wy = surfY(x, z);
  let amp = -0.07 * power, n = 9 * power, up = 1;
  if (depth < 0.3) { n += 8; up = 1.5; }                // shallow: big splashes
  if (rapid >= 4) { n += 10; amp *= 1.5; up *= 1.4; }    // splashing again and again: a fountain
  simImpulse(x, z, amp, 0.14 * (power > 1 ? 1.7 : 1));
  rings.push({ x, z, t0: now, k: Math.min(1.6, power) });
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, sp = (0.25 + Math.random() * 0.55) * (power > 1 ? 1.4 : 1);
    drops.push({ x, z, y: wy + 0.02, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: (0.9 + Math.random() * 1.3) * up * (power > 1 ? 1.3 : 1), r: 0.008 + Math.random() * 0.012 });
  }
  if (power > 1 || depth < 0.3 || rapid >= 4) splashSnd(Math.min(1.5, power * (depth < 0.3 ? 1.2 : 0.9))); else plop(0.12);
  const reach = 2.5 * power;
  for (const o of toys.concat(ducks)) {
    if (o.state !== 'swim') continue;
    const dx = o.x - x, dz = o.z - z, d = Math.hypot(dx, dz);
    if (d < reach && d > 1e-3) { const k = 0.9 * power * Math.exp(-d * 1.1 / power); o.vx += dx / d * k; o.vz += dz / d * k; }
  }
  if (bob) { const dx = bob.x - x, dz = bob.z - z, d = Math.hypot(dx, dz); if (d < 2 && d > 1e-3) { bob.vx += dx / d * 0.4; bob.vz += dz / d * 0.4; } }
}
function splashAt(x, z, k) {
  const wet = pool.V > 0.004, wy = wet ? surfY(x, z) : -floorAt(x);
  if (wet) { simImpulse(x, z, -0.06 * k, 0.14 + 0.05 * k); rings.push({ x, z, t0: now, k: Math.min(1.5, k) }); }
  for (let i = 0; i < 6 + 10 * k; i++) {
    const a = Math.random() * TAU, sp = (0.25 + Math.random() * 0.6) * (0.7 + k * 0.4);
    drops.push({ x, z, y: wy + 0.02, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: (0.9 + Math.random() * 1.4) * (0.6 + 0.5 * k), r: 0.008 + Math.random() * 0.014 });
  }
  splashSnd(Math.min(1.5, k));
}
function fountain(x, z, k) {
  const wy = pool.V > 0.004 ? surfY(x, z) : -floorAt(x);
  for (let i = 0; i < 24; i++) drops.push({ x, z, y: wy + 0.02, vx: (Math.random() - 0.5) * 0.5, vz: (Math.random() - 0.5) * 0.5, vy: (2.2 + Math.random() * 2) * k, r: 0.01 + Math.random() * 0.012 });
  simImpulse(x, z, -0.05, 0.15); rings.push({ x, z, t0: now, k: 1 }); plop(0.08);
}
cv.addEventListener('pointerdown', (e) => {
  e.preventDefault(); initAudio();
  const X = e.clientX, Y = e.clientY;
  st.lastInput = now;
  const h = pick(X, Y); h.t0 = now; h.held = false;
  ptrs.set(e.pointerId, h);
  switch (h.k) {
    case 'up': cmdMove(-1); break;
    case 'down': cmdMove(1); break;
    case 'stop': cmdStop(); break;
    case 'wrench': repairTap(); break;
    case 'post': mach.shake = 0.12; tok(0.03); break;
    case 'hose': hoseTap(); pool.hoseHeld = true; break;
    case 'basket': basketTap(); break;
    case 'toy': toyTap(h.o); break;
    case 'bob': plugTap(); break;
    case 'puddle': mopAt(h.p); break;
    case 'water': waterTap(h.x, h.z, 1); break;
  }
}, { passive: false });
function release(e) {
  const h = ptrs.get(e.pointerId); if (!h) return;
  ptrs.delete(e.pointerId);
  if ((h.k === 'up' || h.k === 'down') && h.held) holdEnd();
  if (h.k === 'hose') pool.hoseHeld = false;
  if (h.k === 'water') { const dur = now - h.t0; if (dur > 0.4) waterTap(h.x, h.z, 1 + Math.min(1.6, dur) * 0.9); }
}
cv.addEventListener('pointerup', release);
cv.addEventListener('pointercancel', release);
cv.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());
function updatePointers() {
  for (const h of ptrs.values()) {
    const dur = now - h.t0;
    if ((h.k === 'up' || h.k === 'down') && !h.held && dur > 0.4) { h.held = true; holdStart(h.k === 'up' ? -1 : 1); }
    if (h.k === 'hose') pool.hose = Math.max(pool.hose, 0.4);
  }
}
function drawCharge(g) {
  for (const h of ptrs.values()) {
    if (h.k !== 'water') continue;
    const dur = now - h.t0; if (dur < 0.25) continue;
    const k = Math.min(1, (dur - 0.25) / 1.4), wy = pool.V > 0.004 ? -pool.Ls : -floorAt(h.x);
    g.save(); g.strokeStyle = `rgba(255,255,255,${(0.35 + 0.4 * k).toFixed(3)})`; g.lineWidth = 2 + 3 * k;
    g.beginPath();
    for (let i = 0; i <= 32; i++) { const a = i / 32 * TAU, r = 0.2 + 0.9 * k; const p = proj(h.x + Math.cos(a) * r, wy, h.z + Math.sin(a) * r); i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); }
    g.stroke(); g.restore();
  }
}

// =====================================================================================
// Light, drips
// =====================================================================================
function updateLight(dt) {
  const fl = Math.sin(now * 0.23) * Math.sin(now * 0.071 + 1);
  const target = st.phase < 2 ? 0.28 + 0.22 * progress() + 0.05 * fl : st.mood + 0.04 * fl;
  st.sunI += (target - st.sunI) * Math.min(1, dt * 0.9);
  if (st.mood > 0.95) st.mood -= dt * 0.004;
  const thin = clamp(0.35 + st.D * 2, 0.35, 1);
  waveAmp = (0.85 + 0.15 * progress() + (st.phase === 2 ? 0.25 * smooth(0, 6, now - st.arriveT) : 0)) * thin + (Math.abs(pool.vl) + Math.abs(pool.vr)) * 0.75 + pool.whirl * 0.25 + pool.A1 * 1.2;
  rainbowT = Math.max(0, rainbowT - dt);
  UI.handleSpin = Math.max(0, UI.handleSpin - dt); UI.basketShake = Math.max(0, UI.basketShake - dt);
  if (st.phase === 2 && pool.V > 0.004 && now > st.nextDrip) {
    if (st.nextDrip > 0) {
      const x = clamp(cam.x - 7 + Math.random() * 14, PX0 + 0.5, PX1 - 0.5), z = 1.2 + Math.random() * 7.5;
      if (floorAt(x) - pool.Ls > 0.02) { simImpulse(x, z, -0.03, 0.09); rings.push({ x, z, t0: now, k: 0.55 }); plop(0.025); }
    }
    st.nextDrip = now + 2.5 + Math.random() * 3.5;
  }
}

// =====================================================================================
// Dust motes in the light shafts
// =====================================================================================
const motes = [];
(function makeMotes() {
  const R = rng(5);
  while (motes.length < 90) {
    const wx = cam.x - 14 + R() * 28, wy = WIN_Y0 + R() * (WIN_Y1 - WIN_Y0);
    if (!winFn(wx, wy)) continue;
    const l = R() * (wy / -SUN[1]) * 0.95;
    motes.push({ x: wx + l * SUN[0], y: wy + l * SUN[1], z: WALL_Z + l * SUN[2], ph: R() * TAU, s: 0.5 + R() * 0.9 });
  }
})();
function drawMotes(g, a) {
  if (a < 0.02) return;
  g.save(); g.globalCompositeOperation = 'lighter';
  for (const m of motes) {
    const x = m.x + Math.sin(now * 0.11 + m.ph) * 0.25, y = m.y + Math.sin(now * 0.07 + m.ph * 2) * 0.18, z = m.z + Math.cos(now * 0.09 + m.ph) * 0.2;
    const p = proj(x, y, z); if (p[2] < 0.5) continue;
    const tw = 0.5 + 0.5 * Math.sin(now * (0.8 + m.s) + m.ph * 3);
    g.fillStyle = `rgba(255,248,230,${(a * 0.55 * tw).toFixed(3)})`;
    const rr = Math.max(0.6, m.s * 14 / p[2]);
    g.beginPath(); g.arc(p[0], p[1], rr, 0, TAU); g.fill();
  }
  g.restore();
}

// bubbles escaping through the movable floor's seams while it moves
const bubbles = [];
function spawnBubbles(dt) {
  const rate = clamp((Math.abs(pool.vl) + Math.abs(pool.vr)) / 0.2, 0, 1) * 70;
  let n = rate * dt; while (n > 0) {
    if (Math.random() > n) break; n -= 1;
    let x, z; const r = Math.random();
    if (r < 0.4) { x = PX0 + 2 * Math.round(Math.random() * 10); z = 0.3 + Math.random() * 9.4; }
    else if (r < 0.8) { z = 2.5 * (1 + Math.floor(Math.random() * 3)); x = cam.x - 9 + Math.random() * 18; }
    else { z = PZ1 - 0.03; x = cam.x - 9 + Math.random() * 18; }
    if (x <= PX0 + 0.1 || x >= PX1 - 0.1) continue;
    const d = floorAt(x) - pool.Ls - 0.02; if (d < 0.05) continue;
    bubbles.push({ x, z, d, vy: 0.18 + Math.random() * 0.2, ph: Math.random() * TAU, r: 0.7 + Math.random() * 1.1 });
  }
}
function drawBubbles(g, dt) {
  if (pool.V > 0.004) spawnBubbles(dt);
  if (!bubbles.length) return;
  g.save(); g.globalCompositeOperation = 'lighter';
  for (let i = bubbles.length - 1; i >= 0; i--) {
    const b = bubbles[i];
    b.d -= b.vy * dt; b.vy = Math.min(0.45, b.vy + 0.15 * dt);
    if (b.d <= 0 || pool.V < 0.004) { bubbles.splice(i, 1); if (Math.random() < 0.25 && pool.V > 0.004) simImpulse(b.x, b.z, 0.003, 0.08); continue; }
    const x = b.x + Math.sin(now * 7 + b.ph) * 0.015;
    const p = proj(x, -pool.Ls - b.d * 0.72, b.z);
    const a = 0.55 * (1 - b.d / (D_DEEP + 0.8));
    g.fillStyle = `rgba(215,245,255,${clamp(a, 0, 1).toFixed(3)})`;
    g.beginPath(); g.arc(p[0], p[1], b.r * clamp(6 / p[2], 0.5, 1.6), 0, TAU); g.fill();
  }
  g.restore();
}

// tap feedback: light catching on the ripple crests
const rings = [], drops = [];
function drawRings(g) {
  g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
  const wy = -pool.Ls;
  for (let i = rings.length - 1; i >= 0; i--) {
    const R = rings[i], age = now - R.t0;
    if (age > 3.2) { rings.splice(i, 1); continue; }
    for (let k = 0; k < 3; k++) {
      const rad = RIPPLE_V * age - k * 0.11; if (rad <= 0.04) continue;
      const a = 0.42 * R.k * Math.exp(-age * 1.15) * (1 - k * 0.3) / Math.sqrt(1 + rad * 2);
      if (a < 0.01) continue;
      g.beginPath();
      for (let j = 0; j <= 48; j++) {
        const t = j / 48 * TAU;
        const x = clamp(R.x + Math.cos(t) * rad, PX0, PX1), z = clamp(R.z + Math.sin(t) * rad, PZ0, PZ1);
        if (floorAt(x) < pool.Ls) { j = 49; break; }
        const p = proj(x, wy, z); j ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]);
      }
      const p0 = proj(R.x, wy, R.z);
      g.lineWidth = clamp(cam.f * 0.022 / p0[2], 0.6, 4);
      g.strokeStyle = `rgba(235,250,255,${a.toFixed(3)})`; g.stroke();
    }
  }
  g.restore();
}
function drawDrops(g, dt) {
  g.save(); g.fillStyle = 'rgba(240,252,255,0.85)';
  for (let i = drops.length - 1; i >= 0; i--) {
    const d = drops[i];
    d.vy -= 9.8 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
    if (d.vy < 0 && d.y < groundY(d.x, d.z)) { drops.splice(i, 1); continue; }
    if (d.y < -4) { drops.splice(i, 1); continue; }
    const p = proj(d.x, d.y, d.z); if (p[2] < 0.3) { drops.splice(i, 1); continue; }
    const rr = Math.max(0.8, cam.f * d.r / p[2]);
    g.beginPath(); g.arc(p[0], p[1], rr, 0, TAU); g.fill();
  }
  if (drops.length > 600) drops.splice(0, drops.length - 600);
  g.restore();
}

// =====================================================================================
// Resize / main loop
// =====================================================================================
function resize() {
  W = Math.max(320, window.innerWidth); H = Math.max(240, window.innerHeight);
  DPR = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  setupCamera();
  if (!QS.has('scale')) scale = Math.round(clamp(Math.sqrt(W * H / 110000), 2.25, 4.5) * 4) / 4; else scale = parseFloat(QS.get('scale'));
  interlace = QS.has('il') ? QS.get('il') === '1' : true;
  buildWater();
  freeLayers();
  paintBackground(); paintClouds(); paintForeground(); paintSunDeck(); paintRays();
  layoutUI();
}

let last = performance.now(), simAcc = 0, frameN = 0, perfAcc = 0, perfN = 0, lastAdj = 0;
const perf = { shade: 0, caus: 0, frame: 0, scale: 0, fps: 0 };
function frame(tms) {
  const dt = clamp((tms - last) / 1000, 0, 0.05); last = tms;
  now += dt; frameN++;
  const t0 = performance.now();
  updatePointers();
  updateWater(dt);
  updateHoseAim();
  updateHook(dt);
  updateLight(dt);
  // ripple sim at 60 Hz
  if (simActiveUntil > now) {
    simAcc += dt; let n = 0;
    while (simAcc > 1 / 60 && n < 3) { simStep(); simAcc -= 1 / 60; n++; }
    simDerive();
  } else if (!simClean) simClear();
  for (const o of toys) stepToy(o, dt);
  for (let i = ducks.length - 1; i >= 0; i--) { const d = ducks[i]; if (d.homing && d.state === 'deck') { duckHome(d); continue; } stepToy(d, dt); }
  separateToys(); updateBob(dt);
  ball.wy = ball.state === 'swim' && pool.V > 0.004 ? surfY(ball.x, ball.z) : -1e9;
  updateOutcome(dt);
  // caustics (every other frame)
  const tc = performance.now();
  if (frameN % 2 === 0) { genCaustics(now, 0.95 + 0.55 * clamp(st.D, 0.05, 3)); lastCausMs = performance.now() - tc; }
  shadeWater();
  // ---- composite
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(bgL, 0, 0);
  const overcast = clamp((0.8 - st.sunI) / 0.5, 0, 1) * 0.85;
  if (overcast > 0.01 && cloudBox[3] > cloudBox[1]) { ctx.globalAlpha = overcast; drawBox(cloudL); ctx.globalAlpha = 1; }
  ctx.globalAlpha = clamp((st.sunI - 0.15) * 1.05, 0, 1); drawBox(sunL); ctx.globalAlpha = 1;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(wCv, 0, 0, bw, bh, 0, 0, bw * scale * DPR, bh * scale * DPR);
  ctx.drawImage(fgL, 0, 0);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  drawSpillSheet(ctx);
  drawRamp(ctx);
  // things inside the pool (clipped to the opening when the water is low)
  const clip = (pool.Ls > 0.1 || pool.V < 0.02) && Math.min(pool.Fl, pool.Fr) > 0;
  ctx.save();
  if (clip && UI.hole.length > 2) { pathPoly(ctx, UI.hole); ctx.clip(); }
  drawBubbles(ctx, dt);
  drawWhirl(ctx);
  drawRings(ctx);
  drawBob(ctx);
  const inPool = toys.concat(ducks).filter(o => o.state === 'swim').sort((a, b) => b.z - a.z);
  for (const o of inPool) { if (o.kind === 'ball') drawBall(ctx); else if (o.kind === 'ring') drawRing(ctx, o); else drawDuck(ctx, o); }
  ctx.restore();
  drawPuddles(ctx);
  // light shafts + motes
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = clamp((st.sunI - 0.2) * 1.2 + Math.sin(now * 0.31) * 0.05, 0, 1);
  if (rayBox[2] > rayBox[0]) drawBox(rayL);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  drawMotes(ctx, clamp((st.sunI - 0.25) * 1.3, 0, 1));
  drawRainbow(ctx);
  // the near deck
  drawSqueegees(ctx, dt);
  const onDeck = toys.concat(ducks).filter(o => o.state === 'deck').sort((a, b) => b.z - a.z);
  for (const o of onDeck) { if (o.kind === 'ball') drawBall(ctx); else if (o.kind === 'ring') drawRing(ctx, o); else drawDuck(ctx, o); }
  drawHose(ctx);
  drawBasket(ctx);
  drawPost(ctx);
  drawBolt(ctx);
  // things in the air / held up
  for (const o of toys.concat(ducks)) if (o.state === 'air' || o.state === 'hook') { if (o.kind === 'ball') drawBall(ctx); else if (o.kind === 'ring') drawRing(ctx, o); else drawDuck(ctx, o); }
  drawHook(ctx);
  drawDrops(ctx, dt);
  drawParticles(ctx, dt);
  drawCharge(ctx);
  drawHint(ctx);
  drawBadges(ctx, dt);
  updateAudio();
  const ft = performance.now() - t0;
  perf.shade = perf.shade * 0.9 + lastShadeMs * 0.1; perf.caus = perf.caus * 0.9 + lastCausMs * 0.1; perf.frame = perf.frame * 0.9 + ft * 0.1;
  perf.fps = perf.fps * 0.95 + (dt > 0 ? 1 / dt : 60) * 0.05; perf.scale = scale; perf.il = interlace; perf.shadeRaw = lastShadeMs; perf.causRaw = lastCausMs;
  // adaptive resolution of the water buffer
  perfAcc += lastShadeMs + lastCausMs * 0.5; perfN++;
  if (!QS.has('scale') && perfN >= 40 && now - lastAdj > 2) {
    const avg = perfAcc / perfN; perfAcc = 0; perfN = 0;
    if (avg > 9.5) {
      if (!interlace) interlace = true;
      else if (scale < maxScale) { scale = Math.min(maxScale, scale + 0.5); buildWater(); }
      lastAdj = now;
    } else if (avg < 3.6 && now > 6) {
      if (scale > minScale) { scale = Math.max(minScale, scale - 0.25); buildWater(); }
      else if (interlace) interlace = false;
      lastAdj = now;
    }
  }
  if (DEBUG) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(4, H * DPR - 24, 560, 20);
    ctx.fillStyle = '#fff'; ctx.font = '12px monospace';
    ctx.fillText(`fps ${perf.fps.toFixed(0)} frm ${perf.frame.toFixed(1)} shade ${perf.shade.toFixed(1)} sc ${scale}${interlace ? 'i' : ''} Fl ${pool.Fl.toFixed(2)} Fr ${pool.Fr.toFixed(2)} V ${pool.V.toFixed(2)} Ls ${pool.Ls.toFixed(2)} A ${pool.A1.toFixed(2)} ${lastState}`, 8, H * DPR - 10);
  }
  requestAnimationFrame(frame);
}

paintWall(); buildMask(); buildEnv();
resize();
let rzT = 0;
window.addEventListener('resize', () => { clearTimeout(rzT); rzT = setTimeout(resize, 150); });
document.addEventListener('visibilitychange', () => {
  if (!AC) return;
  if (document.hidden) AC.suspend(); else AC.resume();
});
// test hooks for the headless checks (tools/)
window.__f79 = {
  st, pool, perf, ball, toys, ducks, puddles, mach, saved, hook, UI,
  get now() { return now; }, get state() { return lastState; }, progress,
  press(k) { const B = UI[k]; return B ? [B.x, B.y] : null; },
  toyPos(i) { const o = toys[i]; const p = proj(o.x, o.y, o.z); return [p[0], p[1]]; },
  bobPos() { const p = proj(bob.x, bob.y, bob.z); return [p[0], p[1]]; },
  puddlePos() { if (!puddles.length) return null; const p = puddles[0]; const q = proj(p.x, DECK_Y, p.z); return [q[0], q[1]]; },
};
requestAnimationFrame(frame);
})();
