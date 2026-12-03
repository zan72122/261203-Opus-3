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

const SUN = (() => { const v = [0.30, -0.46, -0.84]; const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; })();
const KY = -SUN[1] / -SUN[2];   // wall height gained per metre walked toward the far wall
const KX = SUN[0] / -SUN[1];    // x shift per metre of height
const SW = (() => { const hx = SUN[0] * ETA, hz = SUN[2] * ETA; return [hx, -Math.sqrt(1 - hx * hx - hz * hz), hz]; })();
const GX = SW[0] / -SW[1], GZ = SW[2] / -SW[1]; // horizontal travel per metre of depth (in water)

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
let WN = 0, WN0 = 0, interlace = false, field = 0, WIdx, WSx, WSz, WAx, WAz, WJxx, WJxz, WJzx, WJzz, WDx, WDy, WDz, WF0, WFx, WFz, WT, WSun, WAi, WAj, WAu, WAv, WAm, WGq, WGx, WGz, pixAng = 0.004;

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
  WAi = new Int32Array(WN); WAj = new Int32Array(WN); WAu = F32(); WAv = F32(); WAm = F32(); WGq = new Int32Array(WN); WGx = F32(); WGz = F32();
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
    // ripple grid cell + bilinear weights
    const gx = (sx - PX0) * INV_CELL, gz = (sz - PZ0) * INV_CELL;
    const i0 = Math.min(NX - 2, gx | 0), j0 = Math.min(NZ - 2, gz | 0);
    WGq[k] = i0 + j0 * NX; WGx[k] = gx - i0; WGz[k] = gz - j0;
  }
}

// =====================================================================================
// State / progression
// =====================================================================================
let now = 0;                       // seconds since start
const st = {
  D: D_DEEP, v: 0, pending: 0, phase: 0, arriveT: -1, firstTap: -1, lastTap: -1,
  sunI: 0.3, taps: 0, auto: !QS.has('noauto'), nextDrip: 0,
};
if (QS.has('p')) { const p = clamp(parseFloat(QS.get('p')) || 0, 0, 1); st.D = D_DEEP + (D_KIDS - D_DEEP) * p; if (p >= 1) { st.phase = 2; st.arriveT = -10; } }
const progress = () => (D_DEEP - st.D) / (D_DEEP - D_KIDS);

const ball = { x: 2.6, z: 5.2, y: 0.17, vx: 0.02, vz: -0.01, r: 0.25, M: [1, 0, 0, 0, 1, 0, 0, 0, 1], spin: 0.15 };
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
function shadeWater() {
  const t0 = performance.now();
  const D = st.D, sunI = st.sunI;
  const ampA = waveAmp;
  const simOn = !simClean;
  const ballX = ball.x, ballZ = ball.z, bR2 = ball.r * ball.r * 1.05;
  const blobR = 0.32 + 0.22 * D, blobK = 1 / (blobR * blobR);
  const pa = pixAng;
  const ambF = 0.52 + 0.10 * sunI, ambW = 0.40 + 0.08 * sunI;
  const sunK = 1.45 * sunI;
  const scatK = 0.55 + 0.25 * sunI;
  const SCR = 0.008, SCG = 0.072, SCB = 0.19;
  const ka = 0.42;
  const glK = 48 * Math.max(0, sunI - 0.2);
  const lapK = 0.26 * Math.max(D, 1.0);
  const MSK = MASK;
  const lvlOff = COFF;
  const u32 = wU32;
  const fC0 = FLOOR_C[0], fC1 = FLOOR_C[1], fC2 = FLOOR_C[2];
  const lC0 = LANE_C[0], lC1 = LANE_C[1], lC2 = LANE_C[2];
  const tC0 = TILE_C[0], tC1 = TILE_C[1], tC2 = TILE_C[2];
  const gC0 = GROUT_C[0], gC1 = GROUT_C[1], gC2 = GROUT_C[2];
  const swCos = -SW[1], swR = SW[0], swN = -SW[2];
  let kStart = 0, kEnd = WN;
  if (interlace) { field ^= 1; if (field) kEnd = WN0; else kStart = WN0; }
  for (let k = kStart; k < kEnd; k++) {
    const sx = WSx[k], sz = WSz[k];
    // ---- surface slope: ambient waves + ripples
    const ai = WAi[k], pk = WAj[k], oi = (pk & 0xffff) - 1024, oj = (pk >>> 16) - 32768;
    const au = WAu[k], av = WAv[k], am = ampA * WAm[k];
    const a00 = (1 - au) * (1 - av) * am, a10 = au * (1 - av) * am, a01 = (1 - au) * av * am, a11 = au * av * am;
    let hx = SLX[ai] * a00 + SLX[ai + oi] * a10 + SLX[ai + oj] * a01 + SLX[ai + oi + oj] * a11;
    let hz = SLZ[ai] * a00 + SLZ[ai + oi] * a10 + SLZ[ai + oj] * a01 + SLZ[ai + oi + oj] * a11;
    if (simOn) {
      const gq = WGq[k], gfx = WGx[k], gfz = WGz[k];
      const w00 = (1 - gfx) * (1 - gfz), w10 = gfx * (1 - gfz), w01 = (1 - gfx) * gfz, w11 = gfx * gfz;
      hx += SGX[gq] * w00 + SGX[gq + 1] * w10 + SGX[gq + NX] * w01 + SGX[gq + NX + 1] * w11;
      hz += SGZ[gq] * w00 + SGZ[gq + 1] * w10 + SGZ[gq + NX] * w01 + SGZ[gq + NX + 1] * w11;
    }
    // ---- refraction (linearised around the flat surface)
    let ax = WAx[k] + WJxx[k] * hx + WJxz[k] * hz;
    let az = WAz[k] + WJzx[k] * hx + WJzz[k] * hz;
    if (ax > 8) ax = 8; else if (ax < -8) ax = -8;
    if (az > 8) az = 8; else if (az < -8) az = -8;
    // ---- what does the refracted ray hit?
    let s = D, type = 0;
    if (ax > 1e-5) { const q = (PX1 - sx) / ax; if (q < s) { s = q; type = 2; } }
    else if (ax < -1e-5) { const q = (PX0 - sx) / ax; if (q < s) { s = q; type = 3; } }
    if (az > 1e-5) { const q = (PZ1 - sz) / az; if (q < s) { s = q; type = 1; } }
    else if (az < -1e-5) { const q = (PZ0 - sz) / az; if (q < s) { s = q; type = 4; } }
    if (s < 0) s = 0;
    const px = sx + s * ax, pz = sz + s * az;
    const pathK = Math.sqrt(1 + ax * ax + az * az);
    const L = s * pathK;
    let fw = pa * (WT[k] + L) * (type === 0 ? (pathK < 4 ? pathK : 4) : 1.6);
    // ---- albedo
    let r, g, b, ao = 1, amb, sunCos, cu, cvv, hd;
    if (type === 0) {
      hd = D;
      r = fC0; g = fC1; b = fC2;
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
      // edge gap & occlusion near the walls
      let dw = px - PX0; const d2 = PX1 - px, d3 = pz - PZ0, d4 = PZ1 - pz;
      if (d2 < dw) dw = d2; if (d3 < dw) dw = d3; if (d4 < dw) dw = d4;
      if (dw < 0.45) {
        // stainless trim of the movable floor plate, then the dark gap against the wall
        if (dw < 0.09) { const c = clamp((0.09 - dw) / fw + 0.5, 0, 1) * clamp((dw - 0.03) / fw + 0.5, 0, 1); r += (STEEL_C[0] - r) * c; g += (STEEL_C[1] - g) * c; b += (STEEL_C[2] - b) * c; }
        const e = 1 - dw / 0.45; ao = 1 - 0.42 * e * e; if (dw < 0.03) ao *= 0.25 + 0.75 * clamp((dw - 0.012) / fw + 0.5, 0, 1);
      }
      // floating ball: soft occlusion blob
      const bx = px - ballX, bz = pz - ballZ, bd = (bx * bx + bz * bz) * blobK;
      if (bd < 4) ao *= 1 - (0.22 / (1 + D)) * (1 - bd * 0.25) * (1 - bd * 0.25);
      amb = ambF; sunCos = swCos; cu = px; cvv = pz;
    } else {
      hd = s;
      const u = (type === 2 || type === 3) ? pz : px;
      r = tC0; g = tC1; b = tC2;
      if (fw < 0.09) {
        let a = u * 4; a -= Math.floor(a); a = (a < 0.5 ? a : 1 - a) * 0.25;
        let c = s * 4; c -= Math.floor(c); c = (c < 0.5 ? c : 1 - c) * 0.25;
        const du = a < c ? a : c, fwm = fw > 0.008 ? fw : 0.008;
        let gc = 0.009 / fwm * (1 - du / fwm); if (gc < 0) gc = 0; if (gc > 0.8) gc = 0.8;
        gc *= 0.6;
        r += (gC0 - r) * gc; g += (gC1 - g) * gc; b += (gC2 - b) * gc;
      } else { r *= 0.95; g *= 0.96; b *= 0.97; }
      // dark-blue band at the waterline
      if (s < 0.2) { const c = clamp((0.15 - s) / fw + 0.5, 0, 1); r += (BAND_C[0] - r) * c; g += (BAND_C[1] - g) * c; b += (BAND_C[2] - b) * c; }
      if (type === 2 || type === 3) {
        // end-wall lane targets
        const li = Math.round((pz - LANE0) / LANE_P);
        if (li >= 0 && li <= 3) {
          const dv = Math.abs(pz - (LANE0 + li * LANE_P));
          let cov = 0;
          if (s > 0.3) cov = clamp((LANE_HW - dv) / fw + 0.5, 0, 1) * clamp((s - 0.3) / fw + 0.5, 0, 1);
          const dc = Math.abs(s - 0.42);
          if (dc < 0.125 + fw && dv < 0.5 + fw) { const c2 = clamp((0.125 - dc) / fw + 0.5, 0, 1) * clamp((0.5 - dv) / fw + 0.5, 0, 1); if (c2 > cov) cov = c2; }
          if (cov > 0) { r += (lC0 - r) * cov; g += (lC1 - g) * cov; b += (lC2 - b) * cov; }
        }
        amb = ambW; sunCos = type === 2 ? swR : 0; cvv = s * 0.8 + 37.1; cu = pz;
      } else {
        if (type === 1) {
          // ladder on the far wall
          const lx = Math.abs(px - LADDER_X);
          if (lx < LADDER_HW + 0.03 + fw) {
            let cov = clamp((0.03 - Math.abs(lx - LADDER_HW)) / fw + 0.5, 0, 1);
            const sp = s / 0.3; const si = Math.round(sp);
            if (si >= 1 && si <= 6 && lx < LADDER_HW) { const ds = Math.abs(s - si * 0.3); const c2 = clamp((0.028 - ds) / fw + 0.5, 0, 1); if (c2 > cov) cov = c2; }
            if (cov > 0) { r += (STEEL_C[0] - r) * cov; g += (STEEL_C[1] - g) * cov; b += (STEEL_C[2] - b) * cov; }
          }
          sunCos = 0;
        } else sunCos = swN;
        amb = ambW; cu = px; cvv = s * 0.8 + 11.3;
      }
      // occlusion near the floor + the dark gap where the movable floor meets the wall
      const df = D - s;
      if (df < 0.45) { const e = 1 - df / 0.45; ao = 1 - 0.45 * e * e; if (df < 0.035) ao *= 0.2 + 0.8 * clamp((df - 0.015) / fw + 0.5, 0, 1); }
    }
    // ---- caustics
    const lvl = fw < 0.03 ? 0 : fw < 0.06 ? 1 : fw < 0.12 ? 2 : 3;
    const n = CN >> lvl, sc = CS / (1 << lvl), mm = n - 1;
    let caus = CAUS[lvlOff[lvl] + ((((cu + 240) * sc) | 0) & mm) + (((((cvv + 240) * sc) | 0) & mm) * n)];
    if (lvl === 3) caus = 1 + (caus - 1) * 0.5;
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
      const qx = px - hd * GX, qz = pz - hd * GZ;
      let e = qx - PX0; const e2 = PX1 - qx, e3 = qz - PZ0, e4 = PZ1 - qz;
      if (e2 < e) e = e2; if (e3 < e) e = e3; if (e4 < e) e = e4;
      if (e > -0.04) {
        const wy = (WALL_Z - qz) * KY, wx = qx - wy * KX;
        const mi = ((wx - WX0) * MPPM) | 0, mj = (wy * MPPM) | 0;
        if (mi >= 0 && mi < MW && mj >= 0 && mj < MH) {
          let m = MSK[mi + mj * MW];
          if (m > 0.001) {
            if (e < 0.04) m *= (e + 0.04) * 12.5;
            const bx = qx - ballX, bz = qz - ballZ, b2 = bx * bx + bz * bz;
            if (b2 < bR2 * 1.6) m *= smoothB(b2 / bR2);
            sun = m * sunCos * sunK;
          }
        }
      }
    }
    const light = (amb * (1 - ka + ka * caus) + sun * caus) * ao;
    let di = (hd * 120) | 0; if (di >= ABS_N) di = ABS_N - 1;
    r *= light * TR[di]; g *= light * TG[di]; b *= light * TB[di];
    // ---- absorption + in-scattering
    let li = (L * 100) | 0; if (li >= ABS_N) li = ABS_N - 1;
    const tr = TR[li], tg = TG[li], tb = TB[li];
    const scat = scatK * (1 + 1.6 * sunI * WSun[k]);
    r = r * tr + SCR * scat * (1 - tr);
    g = g * tg + SCG * scat * (1 - tg);
    b = b * tb + SCB * scat * (1 - tb);
    // ---- reflection
    const inv = 1 / Math.sqrt(1 + hx * hx + hz * hz);
    const nx = -hx * inv, ny = inv, nz = -hz * inv;
    const dx = WDx[k], dy = WDy[k], dz = WDz[k];
    const dn = 2 * (dx * nx + dy * ny + dz * nz);
    const rx = dx - dn * nx, rz = dz - dn * nz;
    let ry = dy - dn * ny; if (ry < 0.03) ry = 0.03;
    let er, eg, eb;
    if (rz > 0.02) {
      const uu = (WALL_Z - sz) / rz;
      let wy = uu * ry, wx = sx + uu * rx;
      if (wx > RWALL_X) {
        const u2 = (RWALL_X - sx) / rx, y2 = u2 * ry;
        if (y2 < CEIL_Y) { const f = 0.30 + 0.02 * y2; er = f * 0.95; eg = f; eb = f * 0.98; }
        else { er = 0.12; eg = 0.13; eb = 0.14; }
      } else if (wy < CEIL_Y) {
        let ei = ((wx - WX0) * EPPM) | 0; if (ei < 0) ei = 0; else if (ei >= EW) ei = EW - 1;
        const ej = (wy * EPPM) | 0;
        const q = ei + ej * EW; er = ER[q]; eg = EG[q]; eb = EB[q];
        // sun glitter: the reflected ray points at the sun and passes through a window
        const rs = (rx * TSX + ry * TSY + rz * TSZ) * inr(rx, ry, rz);
        if (rs > 0.992 && glK > 0) {
          const mi = ((wx - WX0) * MPPM) | 0, mj = (wy * MPPM) | 0;
          if (mi >= 0 && mi < MW && mj < MH) {
            let t = (rs - 0.992) * 125; t *= t; t *= t;
            const gl = glK * t * MSK[mi + mj * MW];
            er += gl; eg += gl * 0.96; eb += gl * 0.86;
          }
        }
      } else {
        const u3 = CEIL_Y / ry, cx = sx + u3 * rx, cz = sz + u3 * rz;
        // ceiling: soft rows of light (pre-filtered, so reflections do not sparkle)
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
// Floating ball (small per-pixel sphere)
// =====================================================================================
const BALL_COLS = [[226, 46, 40], [250, 250, 246], [36, 104, 214], [250, 206, 40], [250, 250, 246], [40, 170, 96]].map(c => c.map(s2l));
let bCv = mk(8, 8), bCtx = bCv.getContext('2d'), bImg = null;
function drawBall(g) {
  const p = proj(ball.x, ball.y, ball.z);
  const rS = cam.f * ball.r / p[2];
  const size = clamp(Math.ceil(rS * 2 * DPR) + 2, 8, 128);
  if (bCv.width !== size) { bCv = mk(size, size); bCtx = bCv.getContext('2d'); bImg = bCtx.createImageData(size, size); }
  if (!bImg) bImg = bCtx.createImageData(size, size);
  const d = bImg.data, M = ball.M, sp = cam.sp, cp = cam.cp, sunI = st.sunI;
  const half = (size - 2) / 2, c0 = size / 2;
  // light toward the windows (view-ish highlight) and the sun
  const lw = [0, 0.45, 0.89];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + 0.5 - c0) / half, v = (y + 0.5 - c0) / half, rr = u * u + v * v;
    const o = (x + y * size) * 4;
    if (rr > 1.05) { d[o + 3] = 0; continue; }
    const nz = Math.sqrt(Math.max(0, 1 - rr));
    const nwx = u, nwy = -v * cp + nz * sp, nwz = -v * sp - nz * cp;
    const wy = ball.y + ball.r * nwy;
    // local coords (M^T n)
    const lx = M[0] * nwx + M[3] * nwy + M[6] * nwz, ly = M[1] * nwx + M[4] * nwy + M[7] * nwz, lz = M[2] * nwx + M[5] * nwy + M[8] * nwz;
    let col;
    if (Math.abs(ly) > 0.94) col = BALL_COLS[1];
    else { let a = Math.atan2(lz, lx) / TAU + 0.5; col = BALL_COLS[(a * 6 | 0) % 6]; }
    const ndl = -(nwx * SUN[0] + nwy * SUN[1] + nwz * SUN[2]);
    let lit = 0.34 + 0.32 * (nwy * 0.5 + 0.5) + (ndl > 0 ? ndl * 1.5 * sunI : 0);
    // view vector ≈ camera forward
    const vx = 0, vy = -sp, vz = cp; const vn = vx * nwx + vy * nwy + vz * nwz;
    const rx = vx - 2 * vn * nwx, ry = vy - 2 * vn * nwy, rz = vz - 2 * vn * nwz;
    const sw = Math.max(0, rx * lw[0] + ry * lw[1] + rz * lw[2]);
    const spec = Math.pow(sw, 24) * 0.9 + Math.pow(Math.max(0, -(rx * SUN[0] + ry * SUN[1] + rz * SUN[2])), 60) * 2.5 * sunI;
    const fr = 0.04 + 0.5 * Math.pow(1 - nz, 4);
    let r = col[0] * lit + spec + fr * 0.5, gg = col[1] * lit + spec + fr * 0.55, b = col[2] * lit + spec + fr * 0.6;
    let a = rr > 1 ? clamp((1.05 - rr) / 0.05, 0, 1) : 1;
    if (wy < 0) { const dd = clamp(-wy / 0.12, 0, 1); r *= 0.35 - 0.1 * dd; gg *= 0.72 - 0.1 * dd; b *= 0.85; a *= 0.8; }
    d[o] = TONE[Math.min(4095, (r * 1024) | 0)]; d[o + 1] = TONE[Math.min(4095, (gg * 1024) | 0)]; d[o + 2] = TONE[Math.min(4095, (b * 1024) | 0)]; d[o + 3] = (a * 255) | 0;
  }
  bCtx.putImageData(bImg, 0, 0);
  const sz = size / DPR;
  // reflection (faint, mirrored)
  const pr = proj(ball.x, -ball.y, ball.z);
  g.save(); g.globalAlpha = 0.08; g.translate(pr[0], pr[1] - sz * 0.08); g.scale(1, -0.75);
  g.drawImage(bCv, -sz / 2, -sz / 2, sz, sz); g.restore();
  // meniscus ring
  const e = [];
  for (let i = 0; i < 24; i++) { const a = i / 24 * TAU; const rr = ball.r * 0.92; e.push(proj(ball.x + Math.cos(a) * rr, 0, ball.z + Math.sin(a) * rr)); }
  g.beginPath(); e.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); g.closePath();
  g.fillStyle = 'rgba(10,40,60,0.18)'; g.fill();
  g.drawImage(bCv, p[0] - sz / 2, p[1] - sz / 2, sz, sz);
}
function updateBall(dt) {
  // slow drift, gentle bob, keep inside the pool
  ball.vx += (Math.sin(now * 0.13) * 0.012 - ball.vx * 0.25) * dt;
  ball.vz += (Math.cos(now * 0.11 + 1) * 0.010 - ball.vz * 0.25) * dt;
  const m = ball.r + 0.15;
  if (ball.x < PX0 + m) ball.vx += (PX0 + m - ball.x) * dt * 2; if (ball.x > PX1 - m) ball.vx -= (ball.x - PX1 + m) * dt * 2;
  if (ball.z < PZ0 + 1.2) ball.vz += (PZ0 + 1.2 - ball.z) * dt * 2; if (ball.z > PZ1 - m) ball.vz -= (ball.z - PZ1 + m) * dt * 2;
  const sp = Math.hypot(ball.vx, ball.vz); if (sp > 1.2) { ball.vx *= 1.2 / sp; ball.vz *= 1.2 / sp; }
  ball.x += ball.vx * dt; ball.z += ball.vz * dt;
  ball.vx *= Math.exp(-dt * 0.35); ball.vz *= Math.exp(-dt * 0.35);
  const target = 0.165 + simHeight(ball.x, ball.z) * 0.8 + Math.sin(now * 1.7) * 0.006;
  ball.y += (target - ball.y) * Math.min(1, dt * 6);
  rotBall([ball.vz, 0.25, -ball.vx], (sp / ball.r) * dt + ball.spin * dt * 0.2);
}

// =====================================================================================
// Audio (WebAudio synthesis, very quiet)
// =====================================================================================
let AC = null, master = null, humG = null, rushG = null, noiseBuf = null;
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
    const gn = AC.createGain(); gn.gain.value = gain; s.connect(f); f.connect(gn); gn.connect(master); s.start(); return gn;
  };
  noise(0.05, 'lowpass', 420, 0.5);              // hall air / filtration
  rushG = noise(0, 'bandpass', 380, 0.8);         // water pushed by the floor
  const o1 = AC.createOscillator(), o2 = AC.createOscillator(); o1.type = 'sawtooth'; o2.type = 'sawtooth'; o1.frequency.value = 46; o2.frequency.value = 92.6;
  const lp = AC.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 160;
  humG = AC.createGain(); humG.gain.value = 0;
  o1.connect(lp); o2.connect(lp); lp.connect(humG); humG.connect(master); o1.start(); o2.start();
  if (AC.state === 'suspended') AC.resume();
}
function plop(vol) {
  if (!AC) return;
  const t = AC.currentTime;
  const o = AC.createOscillator(); o.type = 'sine';
  const f0 = 700 + Math.random() * 500;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f0 * 0.32, t + 0.12);
  const g = AC.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.25);
  const s = AC.createBufferSource(); s.buffer = noiseBuf; const f = AC.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 1.2;
  const g2 = AC.createGain(); g2.gain.setValueAtTime(vol * 0.5, t); g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
  s.connect(f); f.connect(g2); g2.connect(master); s.start(t, Math.random()); s.stop(t + 0.2);
}
function chime() {
  if (!AC) return;
  const t = AC.currentTime;
  [523.25, 783.99, 1046.5, 1318.5].forEach((fq, i) => {
    const o = AC.createOscillator(); o.type = 'sine'; o.frequency.value = fq;
    const g = AC.createGain(); const t0 = t + i * 0.11;
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.05, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.6);
    o.connect(g); g.connect(master); o.start(t0); o.stop(t0 + 2.7);
  });
}
function updateAudio() {
  if (!AC) return;
  const t = AC.currentTime, m = clamp(st.v / 0.1, 0, 1);
  humG.gain.setTargetAtTime(0.035 * m, t, 0.3);
  rushG.gain.setTargetAtTime(0.10 * m, t, 0.4);
}

// =====================================================================================
// Input
// =====================================================================================
const HINT = { x: -0.8, z: 4.6 };
let hintT = 0;
function onTap(X, Y) {
  initAudio();
  let w = screenToWater(X, Y);
  if (!w) w = [HINT.x, HINT.z];
  const x = clamp(w[0], PX0 + 0.3, PX1 - 0.3), z = clamp(w[1], PZ0 + 0.3, PZ1 - 0.3);
  simImpulse(x, z, -0.07, 0.14);
  rings.push({ x, z, t0: now, k: 1 });
  for (let i = 0; i < 9; i++) {
    const a = Math.random() * TAU, sp = 0.25 + Math.random() * 0.55;
    drops.push({ x, z, y: 0.02, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: 0.9 + Math.random() * 1.3, r: 0.008 + Math.random() * 0.012 });
  }
  plop(0.12);
  // push the ball
  const dx = ball.x - x, dz = ball.z - z, d = Math.hypot(dx, dz);
  if (d < 2.5 && d > 1e-3) { const k = 0.9 * Math.exp(-d * 1.1); ball.vx += dx / d * k; ball.vz += dz / d * k; }
  st.taps++; st.lastTap = now; if (st.firstTap < 0) st.firstTap = now;
  if (st.phase < 2) { st.pending = Math.min(st.pending + 0.17, 0.6); st.phase = 1; }
}
cv.addEventListener('pointerdown', (e) => { e.preventDefault(); onTap(e.clientX, e.clientY); }, { passive: false });
cv.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());

// =====================================================================================
// Progression
// =====================================================================================
const V_TAP = 0.10, V_AUTO = 0.042, T_AUTO = 9, T_DEADLINE = 52;
function updateProgress(dt) {
  if (st.phase < 2) {
    let vt = st.pending > 0 ? V_TAP : 0;
    if (st.auto) {
      if (now > T_AUTO) vt = Math.max(vt, V_AUTO);
      const remain = st.D - D_KIDS;
      if (now > 14) vt = Math.max(vt, remain / Math.max(1.5, T_DEADLINE - now));
    }
    const remain = st.D - D_KIDS;
    vt = Math.min(vt, 0.012 + remain * 0.55);   // ease into the stop
    st.v += (vt - st.v) * Math.min(1, dt * 1.3);
    const dz = Math.min(st.v * dt, remain);
    st.D -= dz; st.pending = Math.max(0, st.pending - dz);
    if (st.v > 0.004 && Math.random() < dt * 3.0) {
      // water pushed up through the floor gaps → gentle swells near the walls
      const side = Math.random();
      const x = side < 0.5 ? PX0 + 0.4 + Math.random() * (PX1 - PX0 - 0.8) : (side < 0.75 ? PX1 - 0.3 : PX0 + 0.3);
      const z = side < 0.5 ? PZ1 - 0.3 : PZ0 + 0.5 + Math.random() * (PZ1 - PZ0 - 1);
      simImpulse(x, z, 0.006 * st.v / 0.1, 0.25);
    }
    if (st.D - D_KIDS < 0.0015) {
      st.D = D_KIDS; st.v = 0; st.phase = 2; st.arriveT = now; chime();
      simImpulse(-1.0, 5.0, 0.012, 0.6);
    }
  } else {
    st.v *= Math.exp(-dt * 4);
    // afterglow: an occasional drop of condensation falls into the shallow water
    if (now > st.nextDrip) {
      if (st.nextDrip > 0) {
        const x = clamp(cam.x - 7 + Math.random() * 14, PX0 + 0.5, PX1 - 0.5), z = 1.2 + Math.random() * 7.5;
        simImpulse(x, z, -0.03, 0.09); rings.push({ x, z, t0: now, k: 0.55 }); plop(0.025);
      }
      st.nextDrip = now + 2.5 + Math.random() * 3.5;
    }
  }
  // light: overcast-ish → sun breaks through after arrival
  const p = progress();
  let target = 0.28 + 0.22 * p + 0.05 * Math.sin(now * 0.23) * Math.sin(now * 0.071 + 1);
  if (st.phase === 2) target = 0.5 + 0.55 * smooth(0, 5, now - st.arriveT);
  st.sunI += (target - st.sunI) * Math.min(1, dt * 0.9);
  waveAmp = 0.85 + 0.15 * p + (st.phase === 2 ? 0.25 * smooth(0, 6, now - st.arriveT) : 0) + st.v * 1.5;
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

// bubbles escaping through the movable floor's seams while it rises
const bubbles = [];
function spawnBubbles(dt) {
  const rate = clamp(st.v / 0.1, 0, 1) * 70;
  let n = rate * dt; while (n > 0) {
    if (Math.random() > n) break; n -= 1;
    // along a panel seam (x multiple of 2 m, or z multiple of 2.5 m) or the wall gap
    let x, z; const r = Math.random();
    if (r < 0.4) { x = PX0 + 2 * Math.round(Math.random() * 10); z = 0.3 + Math.random() * 9.4; }
    else if (r < 0.8) { z = 2.5 * (1 + Math.floor(Math.random() * 3)); x = cam.x - 9 + Math.random() * 18; }
    else { z = PZ1 - 0.03; x = cam.x - 9 + Math.random() * 18; }
    if (x <= PX0 + 0.1 || x >= PX1 - 0.1) continue;
    bubbles.push({ x, z, d: st.D - 0.02, vy: 0.18 + Math.random() * 0.2, ph: Math.random() * TAU, r: 0.7 + Math.random() * 1.1 });
  }
}
function drawBubbles(g, dt) {
  if (st.phase < 2) spawnBubbles(dt);
  if (!bubbles.length) return;
  g.save(); g.globalCompositeOperation = 'lighter';
  for (let i = bubbles.length - 1; i >= 0; i--) {
    const b = bubbles[i];
    b.d -= b.vy * dt; b.vy = Math.min(0.45, b.vy + 0.15 * dt);
    if (b.d <= 0) { bubbles.splice(i, 1); if (Math.random() < 0.25) simImpulse(b.x, b.z, 0.003, 0.08); continue; }
    const x = b.x + Math.sin(now * 7 + b.ph) * 0.015;
    // apparent (refracted) position: roughly 3/4 of the true depth
    const p = proj(x, -b.d * 0.72, b.z);
    const a = 0.55 * (1 - b.d / (D_DEEP + 0.2));
    g.fillStyle = `rgba(215,245,255,${a.toFixed(3)})`;
    g.beginPath(); g.arc(p[0], p[1], b.r * clamp(6 / p[2], 0.5, 1.6), 0, TAU); g.fill();
  }
  g.restore();
}

// tap feedback: light catching on the ripple crests + a little splash
const rings = [], drops = [];
function drawRipples(g, dt) {
  g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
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
        const p = proj(x, 0, z); j ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]);
      }
      const p0 = proj(R.x, 0, R.z);
      g.lineWidth = clamp(cam.f * 0.022 / p0[2], 0.6, 4);
      g.strokeStyle = `rgba(235,250,255,${a.toFixed(3)})`; g.stroke();
    }
  }
  g.fillStyle = 'rgba(240,252,255,0.85)';
  for (let i = drops.length - 1; i >= 0; i--) {
    const d = drops[i];
    d.vy -= 9.8 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
    if (d.y < 0) { drops.splice(i, 1); continue; }
    const p = proj(d.x, d.y, d.z), rr = Math.max(0.8, cam.f * d.r / p[2]);
    g.beginPath(); g.arc(p[0], p[1], rr, 0, TAU); g.fill();
  }
  g.restore();
}

// hint: a soft ring + drop, only while waiting for the first taps
function drawHint(g) {
  if (st.phase === 2) return;
  const idle = now - Math.max(st.lastTap, 0);
  const show = (st.taps === 0 && now > 2.2) || (st.taps > 0 && idle > 7);
  hintT = show ? Math.min(1, hintT + 0.03) : Math.max(0, hintT - 0.05);
  if (hintT <= 0) return;
  const cyc = (now % 2.2) / 2.2;
  if (show && cyc < 0.02 && !drawHint.fired) { simImpulse(HINT.x, HINT.z, -0.012, 0.12); drawHint.fired = true; }
  if (cyc > 0.5) drawHint.fired = false;
  const ring = (rad, a) => {
    g.beginPath();
    for (let i = 0; i <= 40; i++) { const t = i / 40 * TAU; const p = proj(HINT.x + Math.cos(t) * rad, 0, HINT.z + Math.sin(t) * rad); i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); }
    g.strokeStyle = `rgba(255,255,255,${a})`; g.stroke();
  };
  g.save(); g.lineWidth = 3;
  ring(0.15 + cyc * 1.1, (0.55 * (1 - cyc) * hintT).toFixed(3));
  ring(0.15 + ((cyc + 0.5) % 1) * 1.1, (0.35 * (1 - (cyc + 0.5) % 1) * hintT).toFixed(3));
  const p = proj(HINT.x, 0.0, HINT.z), pr = cam.f * 0.13 / p[2] * (1 + 0.15 * Math.sin(now * 5));
  const gr = g.createRadialGradient(p[0], p[1], 0, p[0], p[1], pr * 2);
  gr.addColorStop(0, `rgba(255,255,255,${0.7 * hintT})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.beginPath(); g.ellipse(p[0], p[1], pr * 2, pr * 1.0, 0, 0, TAU); g.fill();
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
}

let last = performance.now(), simAcc = 0, frameN = 0, perfAcc = 0, perfN = 0, lastAdj = 0;
const perf = { shade: 0, caus: 0, frame: 0, scale: 0, fps: 0 };
function frame(tms) {
  const dt = clamp((tms - last) / 1000, 0, 0.05); last = tms;
  now += dt; frameN++;
  const t0 = performance.now();
  updateProgress(dt);
  // ripple sim at 60 Hz
  if (simActiveUntil > now) {
    simAcc += dt; let n = 0;
    while (simAcc > 1 / 60 && n < 3) { simStep(); simAcc -= 1 / 60; n++; }
    simDerive();
  } else if (!simClean) simClear();
  updateBall(dt);
  // caustics (every frame, or every other frame when the device is slow)
  const tc = performance.now();
  if (frameN % 2 === 0) { genCaustics(now, 0.95 + 0.55 * st.D); lastCausMs = performance.now() - tc; }
  shadeWater();
  // composite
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
  drawBubbles(ctx, dt);
  drawBall(ctx);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = clamp((st.sunI - 0.2) * 1.2 + Math.sin(now * 0.31) * 0.05, 0, 1);
  if (rayBox[2] > rayBox[0]) drawBox(rayL);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  drawMotes(ctx, clamp((st.sunI - 0.25) * 1.3, 0, 1));
  drawRipples(ctx, dt);
  drawHint(ctx);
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
  if (DEBUG && QS.get('debug') === 'caus') {
    const c = mk(CN, CN), g = c.getContext('2d'), im = g.createImageData(CN, CN);
    for (let i = 0; i < CN * CN; i++) { const v = clamp(CAUS[i] * 90, 0, 255); im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; }
    g.putImageData(im, 0, 0); ctx.imageSmoothingEnabled = false; ctx.drawImage(c, 0, 30, 384, 384); ctx.drawImage(c, 384, 30, 384, 384);
  }
  if (DEBUG) {
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(4, 4, 330, 20);
    ctx.fillStyle = '#fff'; ctx.font = '12px monospace';
    ctx.fillText(`fps ${perf.fps.toFixed(0)} frm ${perf.frame.toFixed(1)} shade ${perf.shade.toFixed(1)} caus ${perf.caus.toFixed(1)} sc ${scale}${interlace ? 'i' : ''} D ${st.D.toFixed(2)} t ${now.toFixed(0)}`, 8, 18);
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
window.__f79 = { st, perf, ball, tap: onTap, get now() { return now; }, set now(v) { now = v; }, progress };
requestAnimationFrame(frame);
})();
