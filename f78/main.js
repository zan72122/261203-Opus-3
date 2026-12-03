/* f78 硬貨選別機 — Canvas 2D only, no external assets. */
(() => {
'use strict';

const cv = document.getElementById('c');
const ctx = cv.getContext('2d');
const cvBg = document.getElementById('bg');      // static room + machine body, drawn once per resize
const ctxBg = cvBg.getContext('2d', { alpha: false });
const Q = new URLSearchParams(location.search);
const SPEED = Math.max(0.1, parseFloat(Q.get('speed')) || 1);

// ---------------------------------------------------------------- utils
const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
function hex(h) { h = h.replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
function mix(a, b, t) { const x = hex(a), y = hex(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join(''); }
function rgba(h, a) { const x = hex(h); return `rgba(${x[0]},${x[1]},${x[2]},${a})`; }
function mkCanvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; }
function rrect(g, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
}
function vgrad(g, y0, y1, stops) { const gr = g.createLinearGradient(0, y0, 0, y1); stops.forEach(([o, c]) => gr.addColorStop(o, c)); return gr; }
function hgrad(g, x0, x1, stops) { const gr = g.createLinearGradient(x0, 0, x1, 0); stops.forEach(([o, c]) => gr.addColorStop(o, c)); return gr; }

// ---------------------------------------------------------------- coin data
const A = 0.5;            // projected aspect of a flat disc (camera looks down ~30deg)
const K = 2.6;            // scene px per mm
const T0 = 5.6;           // coin thickness (scene px, slightly exaggerated)
const TH = T0 * Math.sqrt(1 - A * A);  // projected thickness of a flat coin

const MET = {
  alu:       { l: '#f4f5f6', m: '#c3c7cb', d: '#80868c' },
  brass:     { l: '#fff0b8', m: '#d2a043', d: '#7a5616' },
  bronze:    { l: '#f9c6a2', m: '#c27443', d: '#673015' },
  bronzeOld: { l: '#d6a582', m: '#94603e', d: '#4a2a16' },
  cn:        { l: '#ffffff', m: '#bfc4c9', d: '#6d737b' },
  nb:        { l: '#fcebb4', m: '#cda653', d: '#7b5d24' },
  cnW:       { l: '#fffefa', m: '#cfccc3', d: '#7f7c74' },
};

// sorted by diameter: this is also the order of the holes / tubes
const TYPES = [
  { k: '1',   mm: 20.0, hole: 0,     met: ['alu'],               reed: false, n: 22, glow: '#e9f2ff', snd: { f: 2100, d: 0.05, v: 0.45, nz: 0.9 } },
  { k: '50',  mm: 21.0, hole: 0.19,  met: ['cn'],                reed: true,  n: 12, glow: '#eef4ff', snd: { f: 3900, d: 0.42, v: 0.45, nz: 0.3 } },
  { k: '5',   mm: 22.0, hole: 0.227, met: ['brass'],             reed: false, n: 15, glow: '#ffd36e', snd: { f: 3250, d: 0.32, v: 0.45, nz: 0.35 } },
  { k: '100', mm: 22.6, hole: 0,     met: ['cn'],                reed: true,  n: 17, glow: '#f2f7ff', snd: { f: 3600, d: 0.46, v: 0.45, nz: 0.3 } },
  { k: '10',  mm: 23.5, hole: 0,     met: ['bronze', 'bronzeOld'], reed: false, n: 20, glow: '#ffa36b', snd: { f: 2950, d: 0.28, v: 0.45, nz: 0.4 } },
  { k: '500', mm: 26.5, hole: 0,     met: ['nb'], bi: true,      reed: true,  n: 10, glow: '#ffe08a', snd: { f: 2550, d: 0.55, v: 0.5, nz: 0.3 } },
];
TYPES.forEach((T, i) => {
  T.i = i;
  T.r = T.mm * K / 2;
  T.rh = (T.mm + (i === 5 ? 1.0 : 0.5)) * K / 2; // hole radius on the sorting track
  T.ro = T.rh + 4;                                  // tube outer radius
});
const TOTAL = TYPES.reduce((s, T) => s + T.n, 0);

// ---------------------------------------------------------------- machine geometry (machine space)
const MC = {
  bowl: { cx: 480, cy: 332, R: 124, wallH: 64 },
  housing: { x0: 345, x1: 615, top: 262, front: 398, bottom: 612 },
  plinth: { x0: 333, x1: 1182, top: 586, front: 636, bottom: 684 },
  track: { x0: 588, x1: 1172, xs: 600, yb0: 320, slope: 0.1, D: 46, lip: 9, wall: 24 },
  panelX1: 1168,
  tubeBottom: 596,
};
const yb = (x) => MC.track.yb0 + (x - MC.track.xs) * MC.track.slope;     // back edge of track floor
const yf = (x) => yb(x) + MC.track.D;                                    // front edge of track floor
const HX = [], HY = [], YB = [], TTOP = [];
(function layoutHoles() {
  let x = 702;
  TYPES.forEach((T, i) => {
    if (i > 0) x += TYPES[i - 1].ro + 14 + T.ro;
    HX[i] = x;
    HY[i] = yb(x) + T.rh * A + 2;
    YB[i] = MC.tubeBottom + T.rh * A;
    TTOP[i] = yf(x) + MC.track.lip + 7;
  });
})();
const coinTrackY = (x, T) => yb(x) + T.r * A + 2;
const EXIT_X = MC.bowl.cx + MC.bowl.R - 4;

// ---------------------------------------------------------------- layout / scaling
let W = 0, H = 0, dpr = 1, s = 1, sd = 1, ox = 0, oy = 0;
let LAY = null;
function computeLayout() {
  W = Math.max(1, window.innerWidth); H = Math.max(1, window.innerHeight);
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  const portrait = H > W * 1.05;
  if (!portrait) {
    LAY = { SW: 1200, SH: 840, mx: 0, my: 0, tableY: 500,
      pile: { cx: 190, cy: 734, sx: 150, sy: 64, hm: 74 }, btn: { x: 1122, y: 772 }, portrait };
  } else {
    LAY = { SW: 860, SH: 1200, mx: -330, my: 110, tableY: 610,
      pile: { cx: 430, cy: 990, sx: 150, sy: 64, hm: 74 }, btn: { x: 772, y: 1120 }, portrait };
  }
  s = Math.min(W / LAY.SW, H / LAY.SH);
  ox = (W - LAY.SW * s) / 2; oy = (H - LAY.SH * s) / 2;
  sd = s * dpr;
}
function toScene(cx, cy) { return { x: (cx - ox) / s, y: (cy - oy) / s }; }

// ---------------------------------------------------------------- coin sprite painting
const FONT_N = '700 {S}px "Helvetica Neue", Helvetica, Arial, sans-serif';
const FONT_K = '600 {S}px "Hiragino Mincho ProN", "Yu Mincho", YuMincho, "Noto Serif CJK JP", "Noto Serif JP", serif';

function txt(g, str, x, y, size, style) {
  const m = g.getTransform(); const R = m.a;
  g.save(); g.setTransform(1, 0, 0, 1, m.e, m.f);
  g.font = FONT_N.replace('{S}', (size * R).toFixed(2));
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = style;
  g.fillText(str, x * R, y * R);
  g.restore();
}
function arcTxt(g, str, rad, center, step, size, style, bottom) {
  const m = g.getTransform(); const R = m.a;
  g.save(); g.setTransform(1, 0, 0, 1, m.e, m.f);
  g.font = FONT_K.replace('{S}', (size * R).toFixed(2));
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = style;
  const n = str.length;
  for (let i = 0; i < n; i++) {
    const k = i - (n - 1) / 2;
    const ang = bottom ? center - k * step : center + k * step;
    g.save();
    g.translate(Math.cos(ang) * rad * R, Math.sin(ang) * rad * R);
    g.rotate(bottom ? ang - Math.PI / 2 : ang + Math.PI / 2);
    g.fillText(str[i], 0, 0);
    g.restore();
  }
  g.restore();
}
function mkPal(g, b) {
  const top = g.createRadialGradient(-0.42, -0.48, 0.02, -0.12, -0.15, 1.5);
  top.addColorStop(0, mix(b.l, '#ffffff', 0.3));
  top.addColorStop(0.45, mix(b.m, b.l, 0.45));
  top.addColorStop(1, mix(b.m, b.d, 0.25));
  return { sh: mix(b.d, '#000000', 0.3), hi: mix(b.l, '#ffffff', 0.5), top, topS: mix(b.m, b.l, 0.4), b };
}
// draws a raised design: dark offset, light offset, then the top surface
function relief(g, P, fn, solid) {
  g.save(); g.translate(0.022, 0.026); g.globalAlpha = 0.55; fn(P.sh); g.restore();
  g.save(); g.translate(-0.015, -0.017); g.globalAlpha = 0.8; fn(P.hi); g.restore();
  g.save(); fn(solid ? P.topS : P.top); g.restore();
}
function leaf(g, x, y, ang, len, wid) {
  g.save(); g.translate(x, y); g.rotate(ang);
  g.beginPath(); g.moveTo(0, 0);
  g.quadraticCurveTo(len * 0.5, -wid, len, 0);
  g.quadraticCurveTo(len * 0.5, wid, 0, 0);
  g.fill(); g.restore();
}
function heartLeaf(g, x, y, sz, rot) {
  g.save(); g.translate(x, y); g.rotate(rot);
  g.beginPath(); g.moveTo(0, -sz * 0.55);
  g.bezierCurveTo(-sz * 0.75, -sz * 0.35, -sz * 0.6, sz * 0.35, 0, sz * 0.5);
  g.bezierCurveTo(sz * 0.6, sz * 0.35, sz * 0.75, -sz * 0.35, 0, -sz * 0.55);
  g.fill(); g.restore();
}
function sakura(g, x, y, R, rot) {
  g.save(); g.translate(x, y); g.rotate(rot);
  for (let i = 0; i < 5; i++) {
    g.save(); g.rotate(i * TAU / 5);
    g.beginPath(); g.moveTo(0, -R * 0.08);
    g.bezierCurveTo(-R * 0.55, -R * 0.3, -R * 0.52, -R * 0.95, -R * 0.13, -R * 0.98);
    g.lineTo(0, -R * 0.84); g.lineTo(R * 0.13, -R * 0.98);
    g.bezierCurveTo(R * 0.52, -R * 0.95, R * 0.55, -R * 0.3, 0, -R * 0.08);
    g.fill(); g.restore();
  }
  g.restore();
}
function kiku(g, x, y, R) {
  for (let i = 0; i < 18; i++) {
    const a = i / 18 * TAU;
    g.beginPath(); g.ellipse(x + Math.cos(a) * R * 0.56, y + Math.sin(a) * R * 0.56, R * 0.42, R * 0.12, a, 0, TAU); g.fill();
  }
  g.beginPath(); g.arc(x, y, R * 0.22, 0, TAU); g.fill();
}

// --- designs (unit space, radius 1). Each gets (g, P main, PR ring)
const DESIGN = {
  '1': [
    (g, P) => {
      relief(g, P, (st) => {
        g.fillStyle = st; g.strokeStyle = st; g.lineCap = 'round'; g.lineJoin = 'round';
        g.lineWidth = 0.05;
        g.beginPath(); g.moveTo(0, 0.5); g.bezierCurveTo(0.03, 0.3, -0.02, 0.1, 0, -0.14); g.stroke();
        g.lineWidth = 0.03;
        const br = [[0, 0.2, -0.3, 0.0], [0, 0.12, 0.32, 0.02], [0, 0.0, -0.22, -0.3], [0, -0.04, 0.24, -0.3], [0, -0.12, -0.02, -0.46]];
        for (const b of br) { g.beginPath(); g.moveTo(b[0], b[1]); g.quadraticCurveTo((b[0] + b[2]) / 2, (b[1] + b[3]) / 2 + 0.06, b[2], b[3]); g.stroke(); }
        const lv = [[-0.3, 0, -2.6], [-0.3, 0, -1.9], [0.32, 0.02, -0.5], [0.32, 0.02, -1.2], [-0.22, -0.3, -2.3], [-0.22, -0.3, -1.6],
          [0.24, -0.3, -0.8], [0.24, -0.3, -1.5], [-0.02, -0.46, -1.9], [-0.02, -0.46, -1.2], [-0.15, 0.08, -2.4], [0.16, 0.07, -0.7]];
        for (const l of lv) leaf(g, l[0], l[1], l[2], 0.17, 0.065);
        g.lineWidth = 0.025; g.beginPath(); g.moveTo(-0.22, 0.52); g.quadraticCurveTo(0, 0.47, 0.22, 0.52); g.stroke();
      });
      relief(g, P, (st) => { arcTxt(g, '日本国', 0.72, -Math.PI / 2, 0.36, 0.2, st, false); arcTxt(g, '一円', 0.72, Math.PI / 2, 0.42, 0.2, st, true); }, true);
    },
    (g, P) => {
      relief(g, P, (st) => { txt(g, '1', 0, -0.02, 1.0, st); }, true);
      relief(g, P, (st) => { arcTxt(g, '令和七年', 0.73, Math.PI / 2, 0.3, 0.17, st, true); }, true);
    },
  ],
  '5': [
    (g, P) => {
      relief(g, P, (st) => {
        g.fillStyle = st; g.strokeStyle = st; g.lineCap = 'round';
        // gear around the hole
        const n = 16; g.beginPath();
        for (let i = 0; i < n; i++) {
          const a0 = i / n * TAU, a1 = (i + 0.22) / n * TAU, a2 = (i + 0.5) / n * TAU, a3 = (i + 0.72) / n * TAU;
          const ri = 0.31, ro = 0.37;
          if (i === 0) g.moveTo(Math.cos(a0) * ri, Math.sin(a0) * ri); else g.lineTo(Math.cos(a0) * ri, Math.sin(a0) * ri);
          g.lineTo(Math.cos(a1) * ro, Math.sin(a1) * ro); g.lineTo(Math.cos(a2) * ro, Math.sin(a2) * ro); g.lineTo(Math.cos(a3) * ri, Math.sin(a3) * ri);
        }
        g.closePath(); g.moveTo(0.26, 0); g.arc(0, 0, 0.26, 0, TAU, true); g.fill('evenodd');
        // rice ear arching over the top
        g.lineWidth = 0.028; g.beginPath(); g.arc(0, 0.06, 0.58, Math.PI * 1.17, Math.PI * 1.83); g.stroke();
        for (let k = 0; k <= 14; k++) {
          const a = Math.PI * 1.17 + k * (Math.PI * 0.66 / 14);
          const off = (k % 2 ? 0.05 : -0.04);
          const rr = 0.58 + off;
          g.beginPath(); g.ellipse(Math.cos(a) * rr, 0.06 + Math.sin(a) * rr, 0.075, 0.034, a + Math.PI / 2 + (k % 2 ? 0.5 : -0.5), 0, TAU); g.fill();
        }
        // water lines
        g.lineWidth = 0.03;
        for (const y of [0.5, 0.59, 0.68]) {
          const hw = Math.sqrt(0.8 * 0.8 - y * y) - 0.04;
          g.beginPath(); g.moveTo(-hw, y);
          g.bezierCurveTo(-hw / 3, y - 0.03, hw / 3, y + 0.03, hw, y); g.stroke();
        }
      });
      relief(g, P, (st) => { txt2k(g, '五', -0.53, 0.16, 0.2, st); txt2k(g, '円', 0.53, 0.16, 0.2, st); }, true);
    },
    (g, P) => {
      relief(g, P, (st) => {
        g.fillStyle = st; g.strokeStyle = st; g.lineCap = 'round'; g.lineWidth = 0.035;
        g.beginPath(); g.moveTo(0, 0.68); g.lineTo(0, 0.42); g.stroke();
        leaf(g, 0, 0.44, -2.45, 0.34, 0.11);
        leaf(g, 0, 0.44, -0.69, 0.34, 0.11);
      });
      relief(g, P, (st) => { arcTxt(g, '日本国', 0.6, -Math.PI / 2, 0.42, 0.2, st, false); arcTxt(g, '令和元年', 0.76, Math.PI / 2, 0.36, 0.13, st, true); }, true);
    },
  ],
  '10': [
    (g, P) => {
      relief(g, P, (st) => {
        g.fillStyle = st; g.strokeStyle = st; g.lineJoin = 'round'; g.lineCap = 'round';
        g.lineWidth = 0.025;
        for (const y of [0.37, 0.45]) { g.beginPath(); g.moveTo(-0.55, y); g.bezierCurveTo(-0.2, y - 0.03, 0.2, y + 0.03, 0.55, y); g.stroke(); }
        g.fillRect(-0.62, 0.22, 1.24, 0.06);
        // corridors
        g.fillRect(-0.56, 0.1, 0.38, 0.12); g.fillRect(0.18, 0.1, 0.38, 0.12);
        roof(g, -0.62, -0.16, 0.1, 0.03);
        roof(g, 0.16, 0.62, 0.1, 0.03);
        // corner towers
        g.fillRect(-0.62, -0.04, 0.1, 0.14); g.fillRect(0.52, -0.04, 0.1, 0.14);
        roof(g, -0.67, -0.47, -0.04, -0.13); roof(g, 0.47, 0.67, -0.04, -0.13);
        // central hall
        g.fillRect(-0.18, -0.04, 0.36, 0.26);
        roof(g, -0.3, 0.3, 0.06, 0.0);
        roof(g, -0.38, 0.38, -0.06, -0.24);
        // phoenixes
        g.beginPath(); g.moveTo(-0.15, -0.24); g.lineTo(-0.11, -0.33); g.lineTo(-0.08, -0.24); g.fill();
        g.beginPath(); g.moveTo(0.08, -0.24); g.lineTo(0.11, -0.33); g.lineTo(0.15, -0.24); g.fill();
      });
      // columns cut back into the field
      g.save(); g.fillStyle = rgba(P.b.d, 0.45);
      for (let i = -2; i <= 2; i++) g.fillRect(i * 0.065 - 0.012, 0.03, 0.024, 0.17);
      for (const x0 of [-0.52, 0.22]) for (let i = 0; i < 5; i++) g.fillRect(x0 + i * 0.07, 0.135, 0.02, 0.08);
      g.restore();
      relief(g, P, (st) => { arcTxt(g, '日本国', 0.74, -Math.PI / 2, 0.34, 0.19, st, false); arcTxt(g, '十円', 0.74, Math.PI / 2, 0.4, 0.19, st, true); }, true);
    },
    (g, P) => {
      relief(g, P, (st) => {
        g.fillStyle = st; g.strokeStyle = st; g.lineWidth = 0.025;
        for (const side of [-1, 1]) {
          g.beginPath();
          for (let k = 0; k <= 20; k++) {
            const a = Math.PI / 2 + side * (0.25 + k * 0.045);
            const x = Math.cos(a) * 0.67, y = Math.sin(a) * 0.67;
            if (k === 0) g.moveTo(x, y); else g.lineTo(x, y);
          }
          g.stroke();
          for (let k = 1; k <= 9; k++) {
            const a = Math.PI / 2 + side * (0.28 + k * 0.1);
            const x = Math.cos(a) * 0.67, y = Math.sin(a) * 0.67;
            const tan = a + side * Math.PI / 2;
            leaf(g, x, y, tan + 0.7 * side, 0.15, 0.05);
            leaf(g, x, y, tan - 0.7 * side + Math.PI, -0.15, 0.05);
          }
        }
      });
      relief(g, P, (st) => { txt(g, '10', 0, -0.02, 0.62, st); }, true);
      relief(g, P, (st) => { arcTxt(g, '令和三年', 0.74, -Math.PI / 2, 0.28, 0.16, st, false); }, true);
    },
  ],
  '50': [
    (g, P) => {
      relief(g, P, (st) => {
        g.fillStyle = st; g.strokeStyle = st;
        kiku(g, -0.45, 0.1, 0.2); kiku(g, 0.45, 0.1, 0.2); kiku(g, 0, 0.5, 0.2);
        leaf(g, -0.28, 0.42, 2.4, 0.2, 0.07); leaf(g, 0.28, 0.42, 0.7, 0.2, 0.07);
      });
      relief(g, P, (st) => { arcTxt(g, '日本国', 0.68, -Math.PI * 0.72, 0.3, 0.17, st, false); arcTxt(g, '五十円', 0.68, -Math.PI * 0.28, 0.3, 0.17, st, false); }, true);
    },
    (g, P) => {
      relief(g, P, (st) => { txt(g, '50', 0, 0.5, 0.38, st); }, true);
      relief(g, P, (st) => { arcTxt(g, '令和四年', 0.68, -Math.PI / 2, 0.3, 0.16, st, false); }, true);
    },
  ],
  '100': [
    (g, P) => {
      relief(g, P, (st) => {
        g.fillStyle = st;
        sakura(g, -0.27, -0.16, 0.26, 0.2); sakura(g, 0.3, -0.07, 0.24, -0.3); sakura(g, -0.02, 0.32, 0.25, 0.6);
      });
      g.save(); g.strokeStyle = rgba(P.b.d, 0.5); g.lineWidth = 0.012;
      for (const [x, y, R, r0] of [[-0.27, -0.16, 0.26, 0.2], [0.3, -0.07, 0.24, -0.3], [-0.02, 0.32, 0.25, 0.6]]) {
        for (let i = 0; i < 5; i++) { const a = r0 + i * TAU / 5 + TAU / 10 - Math.PI / 2; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * R * 0.62, y + Math.sin(a) * R * 0.62); g.stroke(); }
        g.fillStyle = rgba(P.b.d, 0.5); g.beginPath(); g.arc(x, y, R * 0.12, 0, TAU); g.fill();
      }
      g.restore();
      relief(g, P, (st) => { arcTxt(g, '日本国', 0.77, -Math.PI / 2, 0.3, 0.16, st, false); arcTxt(g, '百円', 0.77, Math.PI / 2, 0.34, 0.16, st, true); }, true);
    },
    (g, P) => {
      relief(g, P, (st) => { txt(g, '100', 0, -0.02, 0.56, st); }, true);
      relief(g, P, (st) => { arcTxt(g, '令和三年', 0.74, Math.PI / 2, 0.28, 0.16, st, true); }, true);
    },
  ],
  '500': [
    (g, P, PR) => {
      relief(g, P, (st) => {
        g.fillStyle = st; g.strokeStyle = st; g.lineCap = 'round';
        heartLeaf(g, 0, 0.36, 0.3, Math.PI); heartLeaf(g, -0.27, 0.27, 0.24, Math.PI + 0.6); heartLeaf(g, 0.27, 0.27, 0.24, Math.PI - 0.6);
        g.lineWidth = 0.025;
        const spikes = [[0, 0.16, 0, -0.5, 7], [-0.1, 0.14, -0.36, -0.3, 5], [0.1, 0.14, 0.36, -0.3, 5]];
        for (const [x0, y0, x1, y1, n] of spikes) {
          g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
          for (let k = 0; k < n; k++) {
            const t = (k + 0.6) / (n + 0.2);
            const x = lerp(x0, x1, t), y = lerp(y0, y1, t), rr = 0.05 * (1 - t * 0.45);
            g.beginPath(); g.arc(x - rr * 0.9, y, rr, 0, TAU); g.arc(x + rr * 0.9, y, rr, 0, TAU); g.fill();
          }
        }
      });
      relief(g, PR, (st) => { arcTxt(g, '日本国', 0.85, -Math.PI / 2, 0.24, 0.14, st, false); arcTxt(g, '五百円', 0.85, Math.PI / 2, 0.24, 0.14, st, true); }, true);
    },
    (g, P, PR) => {
      relief(g, P, (st) => { txt(g, '500', 0, 0.0, 0.42, st); }, true);
      relief(g, PR, (st) => {
        g.fillStyle = st;
        for (const sd2 of [-1, 1]) for (let k = 0; k < 4; k++) {
          const a = Math.PI / 2 + sd2 * (0.9 + k * 0.22);
          leaf(g, Math.cos(a) * 0.85, Math.sin(a) * 0.85, a + sd2 * 1.2, 0.12, 0.04);
        }
        arcTxt(g, '令和五年', 0.85, -Math.PI / 2, 0.22, 0.13, st, false);
      }, true);
    },
  ],
};
function txt2k(g, str, x, y, size, style) {
  const m = g.getTransform(); const R = m.a;
  g.save(); g.setTransform(1, 0, 0, 1, m.e, m.f);
  g.font = FONT_K.replace('{S}', (size * R).toFixed(2));
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = style;
  g.fillText(str, x * R, y * R);
  g.restore();
}
function roof(g, x0, x1, yEave, yRidge) {
  const w = x1 - x0, inset = w * 0.22;
  g.beginPath();
  g.moveTo(x0 - 0.03, yEave - 0.025);
  g.quadraticCurveTo(x0 + inset * 0.4, yEave, x0 + inset, yRidge);
  g.lineTo(x1 - inset, yRidge);
  g.quadraticCurveTo(x1 - inset * 0.4, yEave, x1 + 0.03, yEave - 0.025);
  g.lineTo(x1 - 0.02, yEave + 0.02); g.lineTo(x0 + 0.02, yEave + 0.02);
  g.closePath(); g.fill();
}

function discGrad(g, b) {
  const gr = g.createRadialGradient(-0.38, -0.45, 0.04, -0.1, -0.12, 1.4);
  gr.addColorStop(0, b.l); gr.addColorStop(0.5, b.m); gr.addColorStop(1, b.d);
  return gr;
}
function fieldGrad(g, b) {
  const gr = g.createRadialGradient(-0.3, -0.36, 0.05, 0, 0, 1.0);
  gr.addColorStop(0, mix(b.l, b.m, 0.45)); gr.addColorStop(0.6, b.m); gr.addColorStop(1, mix(b.m, b.d, 0.45));
  return gr;
}
function ringStroke(g, r, w, cTL, cBR) {
  const gr = g.createLinearGradient(-1, -1, 1, 1);
  gr.addColorStop(0, cTL); gr.addColorStop(1, cBR);
  g.lineWidth = w; g.strokeStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke();
}

function renderFace(T, side, variant, R) {
  const S = Math.ceil(R * 2 + 2);
  const c = mkCanvas(S, S); const g = c.getContext('2d');
  g.translate(S / 2, S / 2); g.scale(R, R);
  const base = MET[T.met[variant]];
  const ring = T.bi ? MET.nb : base;
  const center = T.bi ? MET.cnW : base;
  // body
  g.beginPath(); g.arc(0, 0, 1, 0, TAU); g.fillStyle = discGrad(g, ring); g.fill();
  // field
  if (T.bi) {
    g.beginPath(); g.arc(0, 0, 0.9, 0, TAU); g.arc(0, 0, 0.72, 0, TAU, true); g.fillStyle = fieldGrad(g, ring); g.fill('evenodd');
    g.beginPath(); g.arc(0, 0, 0.7, 0, TAU); g.fillStyle = fieldGrad(g, center); g.fill();
    g.lineWidth = 0.022; g.strokeStyle = '#b06a3e'; g.beginPath(); g.arc(0, 0, 0.71, 0, TAU); g.stroke();
    ringStroke(g, 0.695, 0.018, rgba(center.d, 0.6), rgba(center.l, 0.8));
  } else {
    g.beginPath(); g.arc(0, 0, 0.88, 0, TAU); g.fillStyle = fieldGrad(g, base); g.fill();
  }
  // rim
  ringStroke(g, 0.94, 0.1, rgba(ring.l, 0.95), rgba(ring.d, 0.95));
  ringStroke(g, T.bi ? 0.9 : 0.885, 0.022, rgba(ring.d, 0.8), rgba(ring.l, 0.9));
  // design
  const P = mkPal(g, center), PR = mkPal(g, ring);
  g.save(); DESIGN[T.k][side](g, P, PR); g.restore();
  // hole
  if (T.hole) {
    g.globalCompositeOperation = 'destination-out';
    g.beginPath(); g.arc(0, 0, T.hole, 0, TAU); g.fill();
    g.globalCompositeOperation = 'source-over';
    ringStroke(g, T.hole + 0.022, 0.044, rgba(base.d, 0.9), rgba(base.l, 0.9));
  }
  // satin sheen + wear
  g.globalCompositeOperation = 'source-atop';
  const sh = g.createLinearGradient(-1, -1, 1, 1);
  sh.addColorStop(0, 'rgba(255,255,255,0.0)'); sh.addColorStop(0.32, 'rgba(255,255,255,0.20)');
  sh.addColorStop(0.42, 'rgba(255,255,255,0.0)'); sh.addColorStop(0.62, 'rgba(255,255,255,0.07)');
  sh.addColorStop(1, 'rgba(0,0,0,0.16)');
  g.fillStyle = sh; g.fillRect(-1, -1, 2, 2);
  g.lineWidth = 0.008;
  const nScr = T.met[variant] === 'alu' ? 10 : 6;
  for (let i = 0; i < nScr; i++) {
    g.strokeStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.12)';
    g.beginPath(); const r0 = rnd(0.2, 0.85), a0 = rnd(0, TAU); g.arc(0, 0, r0, a0, a0 + rnd(0.1, 0.5)); g.stroke();
  }
  if (T.met[variant] === 'alu' || T.met[variant] === 'bronzeOld') {
    for (let i = 0; i < 260; i++) {
      g.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.08)';
      const a = rnd(0, TAU), r = Math.sqrt(Math.random()) * 0.98;
      g.fillRect(Math.cos(a) * r, Math.sin(a) * r, 0.02, 0.02);
    }
  }
  if (T.met[variant] === 'bronzeOld') {
    const tone = g.createRadialGradient(0.3, 0.3, 0.1, 0.2, 0.2, 1.1);
    tone.addColorStop(0, 'rgba(60,30,10,0.0)'); tone.addColorStop(1, 'rgba(50,25,10,0.28)');
    g.fillStyle = tone; g.fillRect(-1, -1, 2, 2);
  }
  g.globalCompositeOperation = 'source-over';
  return c;
}
function renderEdge(T, variant, R) {
  const S = Math.ceil(R * 2 + 2);
  const c = mkCanvas(S, S); const g = c.getContext('2d');
  g.translate(S / 2, S / 2); g.scale(R, R);
  const b = T.bi ? MET.nb : MET[T.met[variant]];
  const gr = g.createLinearGradient(-1, -1, 0.6, 1);
  gr.addColorStop(0, mix(b.m, b.l, 0.2)); gr.addColorStop(0.55, mix(b.m, b.d, 0.45)); gr.addColorStop(1, mix(b.d, '#000000', 0.35));
  g.beginPath(); g.arc(0, 0, 1, 0, TAU); g.fillStyle = gr; g.fill();
  if (T.reed) {
    g.lineWidth = 0.022;
    const n = T.bi ? 90 : 110;
    for (let i = 0; i < n; i++) {
      const a = i / n * TAU;
      g.strokeStyle = i % 2 ? 'rgba(0,0,0,0.38)' : 'rgba(255,255,255,0.28)';
      const sk = T.bi ? 0.04 : 0;
      g.beginPath(); g.moveTo(Math.cos(a) * 0.86, Math.sin(a) * 0.86); g.lineTo(Math.cos(a + sk) * 1, Math.sin(a + sk) * 1); g.stroke();
    }
  }
  if (T.hole) {
    g.globalCompositeOperation = 'destination-out';
    g.beginPath(); g.arc(0, 0, T.hole, 0, TAU); g.fill();
    g.globalCompositeOperation = 'source-over';
  }
  return c;
}

let SPR = [];
let SHADOW = null;
function freeCanvas(c) { if (c) { c.width = 0; c.height = 0; } }
function buildSprites() {
  SPR.forEach((sp) => { sp.face.forEach((arr) => arr.forEach(freeCanvas)); sp.edge.forEach(freeCanvas); });
  freeCanvas(SHADOW);
  SPR = TYPES.map((T) => {
    const R = Math.max(8, T.r * sd);
    const S = Math.ceil(R * 2 + 2);
    const face = [[], []], edge = [];
    T.met.forEach((_, v) => {
      face[0][v] = renderFace(T, 0, v, R);
      face[1][v] = renderFace(T, 1, v, R);
      edge[v] = renderEdge(T, v, R);
    });
    return { face, edge, k: S / (2 * R) };
  });
  SHADOW = mkCanvas(64, 64);
  const g = SHADOW.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  gr.addColorStop(0, 'rgba(30,15,5,0.55)'); gr.addColorStop(0.55, 'rgba(30,15,5,0.25)'); gr.addColorStop(1, 'rgba(30,15,5,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
}

// co: {t, side, v, spin}
function drawCoin(g, co, x, y, asp, rot, shear, thick, alpha) {
  const T = TYPES[co.t], sp = SPR[co.t];
  const rr = T.r * sp.k;
  let a = asp, side = co.side;
  if (a < 0) { a = -a; side = 1 - side; }
  if (a < 0.03) a = 0.03;
  g.save();
  if (alpha !== undefined) g.globalAlpha = alpha;
  g.translate(x, y);
  if (rot) g.rotate(rot);
  if (thick > 0.5) {
    const ry = T.r * a;
    const n = Math.min(6, Math.max(1, Math.ceil(thick / Math.max(1.5, ry * 0.8))));
    const img = sp.edge[co.v];
    for (let k = n; k >= 1; k--) {
      g.save(); g.transform(1, shear, 0, a, 0, thick * k / n); g.rotate(co.spin);
      g.drawImage(img, -rr, -rr, 2 * rr, 2 * rr); g.restore();
    }
  }
  g.transform(1, shear, 0, a, 0, 0); g.rotate(co.spin);
  g.drawImage(sp.face[side][co.v], -rr, -rr, 2 * rr, 2 * rr);
  g.restore();
}

// ---------------------------------------------------------------- audio (Web Audio synthesis)
const AU = {
  ac: null, out: null, nb: null, motorG: null, motorO: null, slideG: null, lastMotor: -1, lastSlide: -1,
  unlock() {
    try {
      if (!this.ac) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ac = new AC();
        this.setup();
      }
      if (this.ac.state !== 'running') this.ac.resume();
    } catch (e) { /* audio is optional */ }
  },
  ok() { return this.ac && this.ac.state === 'running'; },
  setup() {
    const ac = this.ac;
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 10; comp.ratio.value = 5; comp.attack.value = 0.003; comp.release.value = 0.2;
    comp.connect(ac.destination);
    this.out = ac.createGain(); this.out.gain.value = 0.9; this.out.connect(comp);
    const len = ac.sampleRate | 0;
    const b = ac.createBuffer(1, len, ac.sampleRate); const d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.nb = b;
    // motor: low buzzy hum + gear whine
    const o1 = ac.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 30;
    const o2 = ac.createOscillator(); o2.type = 'square'; o2.frequency.value = 60.5;
    const o2g = ac.createGain(); o2g.gain.value = 0.25;
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 280; lp.Q.value = 1.5;
    const ns = ac.createBufferSource(); ns.buffer = b; ns.loop = true;
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 4;
    const nsg = ac.createGain(); nsg.gain.value = 0.25;
    const mg = ac.createGain(); mg.gain.value = 0;
    o1.connect(lp); o2.connect(o2g); o2g.connect(lp); lp.connect(mg);
    ns.connect(bp); bp.connect(nsg); nsg.connect(mg);
    mg.connect(this.out);
    o1.start(); o2.start(); ns.start();
    this.motorG = mg; this.motorO = [o1, o2]; this.motorBP = bp;
    // sliding coins: soft metallic hiss
    const ns2 = ac.createBufferSource(); ns2.buffer = b; ns2.loop = true; ns2.loopStart = 0.3;
    const bp2 = ac.createBiquadFilter(); bp2.type = 'bandpass'; bp2.frequency.value = 3400; bp2.Q.value = 0.8;
    const sg = ac.createGain(); sg.gain.value = 0;
    ns2.connect(bp2); bp2.connect(sg); sg.connect(this.out); ns2.start();
    this.slideG = sg;
  },
  motor(level) {
    if (!this.ac || !this.motorG) return;
    if (Math.abs(level - this.lastMotor) < 0.01) return;
    this.lastMotor = level;
    const t = this.ac.currentTime;
    this.motorG.gain.setTargetAtTime(level * 0.11, t, 0.06);
    this.motorO[0].frequency.setTargetAtTime(22 + 26 * level, t, 0.08);
    this.motorO[1].frequency.setTargetAtTime(44.5 + 52 * level, t, 0.08);
    this.motorBP.frequency.setTargetAtTime(500 + 600 * level, t, 0.08);
  },
  slide(n) {
    if (!this.ac || !this.slideG) return;
    const v = Math.min(n, 4) * 0.012;
    if (Math.abs(v - this.lastSlide) < 0.001) return;
    this.lastSlide = v;
    this.slideG.gain.setTargetAtTime(v, this.ac.currentTime, 0.05);
  },
  noiseHit(t, vol, f, q, dur, type) {
    const ac = this.ac;
    const src = ac.createBufferSource(); src.buffer = this.nb;
    const fl = ac.createBiquadFilter(); fl.type = type || 'bandpass'; fl.frequency.value = f; fl.Q.value = q;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(fl); fl.connect(g); g.connect(this.out);
    src.start(t, Math.random() * 0.8); src.stop(t + dur + 0.02);
  },
  clink(ti, vol = 1, pm = 1, delay = 0) {
    if (!this.ok()) return;
    const ac = this.ac, t = ac.currentTime + 0.005 + delay, S = TYPES[ti].snd;
    const f = S.f * pm * rnd(0.95, 1.05);
    const ratios = [1, 1.52, 2.31, 3.17, 4.4];
    const amps = [0.5, 0.36, 0.24, 0.14, 0.08];
    const out = ac.createGain(); out.gain.value = vol * S.v; out.connect(this.out);
    for (let i = 0; i < ratios.length; i++) {
      const o = ac.createOscillator(); o.type = 'sine';
      o.frequency.value = f * ratios[i] * rnd(0.995, 1.005) * 0.5;
      const g = ac.createGain();
      const dec = S.d * (1 - i * 0.14) * rnd(0.85, 1.1);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(amps[i], t + 0.0015); g.gain.exponentialRampToValueAtTime(0.0001, t + dec);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + dec + 0.02);
    }
    this.noiseHit(t, vol * S.nz * 0.35, 5200, 0.9, 0.025);
  },
  thud(vol = 1, delay = 0) {
    if (!this.ok()) return;
    this.noiseHit(this.ac.currentTime + 0.003 + delay, vol * 0.25, 420, 0.8, 0.07, 'lowpass');
  },
  tick() {
    if (!this.ok()) return;
    this.noiseHit(this.ac.currentTime + 0.002, 0.08, 1900, 3, 0.03);
  },
  click() {
    if (!this.ok()) return;
    const t = this.ac.currentTime + 0.002;
    this.noiseHit(t, 0.35, 2500, 2, 0.03);
    this.noiseHit(t + 0.04, 0.2, 1200, 2, 0.04);
  },
  bell(f, vol, dur, delay = 0) {
    if (!this.ok()) return;
    const ac = this.ac, t = ac.currentTime + 0.005 + delay;
    const ratios = [1, 2.0, 2.76, 5.4], amps = [0.5, 0.18, 0.12, 0.05];
    const out = ac.createGain(); out.gain.value = vol; out.connect(this.out);
    for (let i = 0; i < 4; i++) {
      const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = f * ratios[i];
      const g = ac.createGain(); const d = dur * (1 - i * 0.2);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(amps[i], t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + d + 0.05);
    }
  },
};
const NOTES = [1046.5, 1174.7, 1318.5, 1568.0, 1760.0, 2093.0];

// ---------------------------------------------------------------- game state
const G = {
  t: 0, phase: 'play', running: false, motor: 0, discA: 0,
  pile: [], bowl: [], flying: [], track: [], falling: [], stacks: TYPES.map(() => []),
  exiting: null, firstBowlT: -1, lastUser: -1, lastGhost: -99, ghostOn: false,
  finishT: 0, glowT: 0, lit: TYPES.map(() => -1), sorted: 0, startT: -1,
  fx: [], ripples: [], fade: 0, fadeDir: 0, pileDirty: true, sweep: -1, btnT: -1, rattleT: 0,
  tubeFirst: TYPES.map(() => false), pops: [], hintCycle: -1, ping: TYPES.map(() => -9),
};

const OVL = 0.8;  // fraction of (r1+r2) under which two pile coins touch
function overlaps(c, d) {
  const lim = (TYPES[c.t].r + TYPES[d.t].r) * OVL;
  const dx = c.x - d.x, dy = (c.y - d.y) / A;
  return dx * dx + dy * dy < lim * lim;
}
// a heap built by dropping coins one by one: each rests on the coins already under it
function genPile() {
  const P = LAY.pile;
  const drops = [];
  TYPES.forEach((T, ti) => { for (let i = 0; i < T.n; i++) drops.push(ti); });
  for (let i = drops.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [drops[i], drops[j]] = [drops[j], drops[i]]; }
  const placed = [];
  drops.forEach((ti, n) => {
    const T = TYPES[ti];
    // later coins land nearer the middle -> mound
    const spread = 1 - 0.55 * (n / drops.length);
    const u = Math.random(), a = rnd(0, TAU);
    const rr = Math.pow(u, 0.62) * spread;
    const c = {
      t: ti, side: Math.random() < 0.5 ? 0 : 1, v: (Math.random() * T.met.length) | 0, spin: rnd(0, TAU),
      nx: Math.cos(a) * rr, ny: Math.sin(a) * rr, rot: rnd(-0.42, 0.42), below: [],
    };
    c.x = c.nx * P.sx; c.y = c.ny * P.sy;
    let h = 0;
    for (const d of placed) if (overlaps(c, d)) { c.below.push(d); h = Math.max(h, d.h + T0 * 0.85); }
    c.h = Math.min(h, P.hm);
    c.asp = c.below.length ? rnd(0.3, 0.8) : rnd(0.42, 0.58);
    if (c.below.length && Math.random() < 0.1) c.asp = rnd(0.17, 0.27);
    placed.push(c);
  });
  // draw order: a coin is drawn after the coins it rests on; otherwise back to front
  const indeg = new Map(), kids = new Map();
  placed.forEach((c) => { indeg.set(c, c.below.length); kids.set(c, []); });
  placed.forEach((c) => c.below.forEach((d) => kids.get(d).push(c)));
  const key = (c) => c.y + 0.29 * c.h;
  let ready = placed.filter((c) => indeg.get(c) === 0);
  const list = [];
  while (ready.length) {
    let bi = 0;
    for (let i = 1; i < ready.length; i++) if (key(ready[i]) < key(ready[bi])) bi = i;
    const c = ready.splice(bi, 1)[0];
    list.push(c);
    for (const k of kids.get(c)) { indeg.set(k, indeg.get(k) - 1); if (indeg.get(k) === 0) ready.push(k); }
  }
  list.forEach((c, i) => { c.order = i; c.hT = c.h; c.hh = c.h / P.hm; delete c.below; });
  return list;
}
// target height of each pile coin = top of the coins it lies on (only ever lowers)
function pileSupport(list) {
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    let sup = 0;
    for (let j = 0; j < i; j++) {
      const d = list[j];
      if (overlaps(c, d)) { const hs = d.hT + T0 * 0.85; if (hs > sup) sup = hs; }
    }
    c.hT = Math.min(c.h, sup);
  }
}
function relayoutPile() {
  const P = LAY.pile;
  G.pile.forEach((c) => { c.x = c.nx * P.sx; c.y = c.ny * P.sy; c.h = c.hh * P.hm; c.hT = c.h; });
}

function resetGame() {
  G.phase = 'play'; G.running = false;
  G.pile = genPile(); G.bowl = []; G.flying = []; G.track = []; G.falling = [];
  G.stacks = TYPES.map(() => []); G.exiting = null; G.firstBowlT = -1;
  G.lit = TYPES.map(() => -1); G.sorted = 0; G.startT = -1; G.fx = []; G.pops = [];
  G.tubeFirst = TYPES.map(() => false); G.btnT = -1; G.sweep = -1; G.ping = TYPES.map(() => -9);
  G.lastUser = G.t; G.lastGhost = -99; G.ghostOn = false;
  G.pileDirty = true;
  if (L.stack) renderStacksAll();
}

// ---------------------------------------------------------------- layers
const L = { stack: null, track: null, glass: null, bowlGlass: null, pile: null };
function mkLayer(x0, y0, w, h, space) {
  const c = mkCanvas(w * sd, h * sd);
  const g = c.getContext('2d');
  g.setTransform(sd, 0, 0, sd, -x0 * sd, -y0 * sd);
  return { c, g, x0, y0, space };
}
function clearLayer(Ly) {
  Ly.g.save(); Ly.g.setTransform(1, 0, 0, 1, 0, 0); Ly.g.clearRect(0, 0, Ly.c.width, Ly.c.height); Ly.g.restore();
}
function blit(Ly) {
  const offX = Ly.space === 'm' ? LAY.mx : 0, offY = Ly.space === 'm' ? LAY.my : 0;
  const dx = Math.round((Ly.x0 + offX) * sd + ox * dpr), dy = Math.round((Ly.y0 + offY) * sd + oy * dpr);
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(Ly.c, dx, dy);
  ctx.restore();
}

function buildLayers() {
  Object.keys(L).forEach((k) => { if (L[k]) freeCanvas(L[k].c); L[k] = null; });
  // background: its own DOM canvas, composited by the browser (no per-frame blit)
  const g = ctxBg;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#2a221c'; g.fillRect(0, 0, cvBg.width, cvBg.height);
  g.setTransform(sd, 0, 0, sd, ox * dpr, oy * dpr);
  drawRoom(g);
  g.save(); g.translate(LAY.mx, LAY.my); drawMachineBack(g); g.restore();
  g.setTransform(1, 0, 0, 1, 0, 0);
  L.stack = mkLayer(630, 300, 545, 330, 'm');
  L.track = mkLayer(580, 280, 600, 150, 'm');
  L.glass = mkLayer(640, 370, 535, 280, 'm');      // tube fronts
  L.bowlGlass = mkLayer(345, 190, 280, 210, 'm');  // bowl front wall + gate
  drawTrack(L.track.g);
  drawTubeGlass(L.glass.g);
  drawBowlGlass(L.bowlGlass.g);
  const P = LAY.pile;
  L.pile = mkLayer(P.cx - P.sx - 70, P.cy - P.sy - P.hm - 70, 2 * P.sx + 140, 2 * P.sy + P.hm + 140, 's');
  renderStacksAll();
  G.pileDirty = true;
}

// ---------------------------------------------------------------- static drawing: room
function drawRoom(g) {
  const x0 = -ox / s - 2, y0 = -oy / s - 2, x1 = (W - ox) / s + 2, y1 = (H - oy) / s + 2;
  const ty = LAY.tableY;
  // wall
  g.fillStyle = vgrad(g, y0, ty, [[0, '#cbc1b2'], [0.6, '#ddd4c6'], [1, '#d3c9ba']]);
  g.fillRect(x0, y0, x1 - x0, ty - y0);
  const wl = g.createRadialGradient(LAY.portrait ? 120 : 160, ty - 520, 40, LAY.portrait ? 120 : 160, ty - 420, 900);
  wl.addColorStop(0, 'rgba(255,248,232,0.55)'); wl.addColorStop(0.5, 'rgba(255,244,225,0.18)'); wl.addColorStop(1, 'rgba(255,244,225,0)');
  g.fillStyle = wl; g.fillRect(x0, y0, x1 - x0, ty - y0);
  // soft window light patches on the wall (blurred via shadow)
  const wx = LAY.portrait ? 30 : 60, wy = ty - 470;
  softShadow(g, 34, 'rgba(255,246,223,0.32)', () => {
    g.fillStyle = '#000';
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 2; j++) {
        const px = wx + i * 118, py = wy + j * 150;
        g.beginPath(); g.moveTo(px, py); g.lineTo(px + 104, py + 26); g.lineTo(px + 104, py + 160); g.lineTo(px, py + 134); g.closePath(); g.fill();
      }
    }
  });
  // faint wallpaper texture
  g.save(); g.globalAlpha = 0.05;
  for (let x = Math.floor(x0 / 22) * 22; x < x1; x += 22) { g.fillStyle = (x / 22) % 2 ? '#ffffff' : '#9c8f7c'; g.fillRect(x, y0, 1, ty - y0); }
  g.restore();
  // table
  const tg = vgrad(g, ty, y1, [[0, '#a8744a'], [0.25, '#9a663e'], [1, '#6f4426']]);
  g.fillStyle = tg; g.fillRect(x0, ty, x1 - x0, y1 - ty);
  // planks & grain
  const plank = 86;
  g.save();
  g.beginPath(); g.rect(x0, ty, x1 - x0, y1 - ty); g.clip();
  let seed = 7;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let py = ty, pi = 0; py < y1; py += plank, pi++) {
    // plank tone variation
    g.fillStyle = `rgba(${pi % 2 ? '60,30,10' : '255,220,180'},${0.04 + rand() * 0.04})`;
    g.fillRect(x0, py, x1 - x0, plank);
    for (let k = 0; k < 26; k++) {
      const yy = py + rand() * plank;
      const amp = 0.6 + rand() * 2.2, fr = 0.004 + rand() * 0.01, ph = rand() * 10;
      g.strokeStyle = rand() < 0.75 ? `rgba(60,28,10,${0.05 + rand() * 0.09})` : `rgba(255,215,170,${0.04 + rand() * 0.05})`;
      g.lineWidth = 0.6 + rand() * 1.4;
      g.beginPath();
      for (let x = x0; x <= x1 + 20; x += 20) {
        const y = yy + Math.sin(x * fr + ph) * amp + Math.sin(x * fr * 3.1 + ph * 2) * amp * 0.3;
        if (x === x0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.stroke();
    }
    // knots
    if (rand() < 0.6) {
      const kx = x0 + rand() * (x1 - x0), ky = py + plank * (0.3 + rand() * 0.4);
      for (let r = 1; r < 5; r++) { g.strokeStyle = `rgba(70,35,12,${0.12 - r * 0.02})`; g.lineWidth = 1; g.beginPath(); g.ellipse(kx, ky, 6 + r * 7, 2 + r * 2.2, 0, 0, TAU); g.stroke(); }
    }
    // seam
    g.fillStyle = 'rgba(40,18,6,0.45)'; g.fillRect(x0, py, x1 - x0, 1.6);
    g.fillStyle = 'rgba(255,220,180,0.12)'; g.fillRect(x0, py + 1.6, x1 - x0, 1.2);
  }
  // varnish sheen (window reflection)
  const sh = g.createRadialGradient(LAY.portrait ? 200 : 260, ty + 60, 10, LAY.portrait ? 200 : 260, ty + 60, 520);
  sh.addColorStop(0, 'rgba(255,235,200,0.22)'); sh.addColorStop(1, 'rgba(255,235,200,0)');
  g.fillStyle = sh; g.fillRect(x0, ty, x1 - x0, y1 - ty);
  g.restore();
  // wall/table contact shadow
  g.fillStyle = vgrad(g, ty, ty + 22, [[0, 'rgba(40,20,8,0.35)'], [1, 'rgba(40,20,8,0)']]);
  g.fillRect(x0, ty, x1 - x0, 22);
  g.fillStyle = 'rgba(255,240,220,0.25)'; g.fillRect(x0, ty - 1, x1 - x0, 1);
  // vignette
  const vg = g.createRadialGradient(LAY.SW / 2, LAY.SH * 0.48, Math.min(LAY.SW, LAY.SH) * 0.45, LAY.SW / 2, LAY.SH * 0.5, Math.max(LAY.SW, LAY.SH) * 0.85);
  vg.addColorStop(0, 'rgba(20,10,0,0)'); vg.addColorStop(1, 'rgba(20,10,0,0.35)');
  g.fillStyle = vg; g.fillRect(x0, y0, x1 - x0, y1 - y0);
}

function softShadow(g, blur, color, fn) {
  g.save();
  g.shadowColor = color; g.shadowBlur = blur * sd; g.shadowOffsetX = 10000 * sd; g.shadowOffsetY = 0;
  g.translate(-10000, 0); fn(); g.restore();
}

function screw(g, x, y, r) {
  g.fillStyle = hgrad(g, x - r, x + r, [[0, '#f4f4f4'], [1, '#8d9196']]);
  g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 0.8; g.stroke();
  g.strokeStyle = 'rgba(50,50,50,0.7)'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(x - r * 0.6, y - r * 0.2); g.lineTo(x + r * 0.6, y + r * 0.2); g.stroke();
}

function ellPath(g, cx, cy, rx, ry, a0, a1, ccw) { g.ellipse(cx, cy, rx, ry, 0, a0, a1, ccw); }

function drawMachineBack(g) {
  const Hh = MC.housing, Pl = MC.plinth, B = MC.bowl, Tr = MC.track;
  // cast shadow on the table
  softShadow(g, 26, 'rgba(30,14,4,0.6)', () => { g.fillStyle = '#000'; g.fillRect(Pl.x0 + 14, Pl.bottom - 34, Pl.x1 - Pl.x0 + 6, 46); });
  softShadow(g, 10, 'rgba(20,8,2,0.7)', () => { g.fillStyle = '#000'; g.fillRect(Pl.x0 + 4, Pl.bottom - 6, Pl.x1 - Pl.x0 - 4, 10); });

  // ---- back panel behind the tubes
  const px0 = Hh.x1 - 10, px1 = MC.panelX1;
  g.beginPath(); g.moveTo(px0, yb(px0) - 4); g.lineTo(px1, yb(px1) - 4); g.lineTo(px1, Pl.top + 10); g.lineTo(px0, Pl.top + 10); g.closePath();
  g.fillStyle = vgrad(g, 330, Pl.top, [[0, '#bdb7ad'], [0.35, '#d3cdc3'], [1, '#c9c3b8']]);
  g.fill();
  // under-track shadow on the panel
  g.save(); g.clip();
  g.beginPath(); g.moveTo(px0, yf(px0)); g.lineTo(px1, yf(px1)); g.lineTo(px1, yf(px1) + 70); g.lineTo(px0, yf(px0) + 70); g.closePath();
  g.fillStyle = vgrad(g, 360, 450, [[0, 'rgba(40,30,20,0.38)'], [1, 'rgba(40,30,20,0)']]); g.fill();
  // horizontal groove & screws
  g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(px0, 548, px1 - px0, 2);
  g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(px0, 550, px1 - px0, 1);
  g.restore();
  for (let x = px0 + 30; x < px1 - 10; x += 92) screw(g, x + 16, 568, 3.2);
  // right edge highlight
  g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(px1 - 3, yb(px1), 2, Pl.top - yb(px1));
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(px1 - 1, yb(px1), 1.5, Pl.top - yb(px1));

  // ---- plinth
  rrect(g, Pl.x0, Pl.top, Pl.x1 - Pl.x0, Pl.bottom - Pl.top, 12);
  g.fillStyle = vgrad(g, Pl.top, Pl.bottom, [[0, '#62666b'], [0.48, '#73777c'], [0.5, '#3e4145'], [1, '#26282b']]);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.28)'; g.fillRect(Pl.x0 + 8, Pl.front - 1, Pl.x1 - Pl.x0 - 16, 1.3);
  g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(Pl.x0 + 10, Pl.top + 1, Pl.x1 - Pl.x0 - 20, 1);
  // feet
  g.fillStyle = '#1b1c1e';
  for (const fx of [Pl.x0 + 24, Pl.x1 - 64]) rrect(g, fx, Pl.bottom - 2, 40, 7, 3), g.fill();
  // tube labels on plinth front
  TYPES.forEach((T, i) => {
    const ly = (Pl.front + Pl.bottom) / 2;
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.arc(HX[i] + 1, ly + 1.5, T.r * 0.64 + 1.5, 0, TAU); g.fill();
    g.save(); g.translate(HX[i], ly); g.scale(0.64, 0.64);
    drawCoin(g, { t: i, side: 0, v: 0, spin: 0 }, 0, 0, 1, 0, 0, 0);
    g.restore();
  });

  // ---- left housing
  const hw = Hh.x1 - Hh.x0;
  // top face
  rrect(g, Hh.x0, Hh.top, hw, Hh.front - Hh.top + 14, 18);
  g.fillStyle = vgrad(g, Hh.top, Hh.front, [[0, '#e2ddd4'], [1, '#f2efe9']]);
  g.fill();
  // front face
  rrect(g, Hh.x0, Hh.front, hw, Hh.bottom - Hh.front, 10);
  g.fillStyle = vgrad(g, Hh.front, Hh.bottom, [[0, '#e9e5dd'], [0.15, '#dcd7ce'], [1, '#c8c2b7']]);
  g.fill();
  // bevel line between top and front
  g.fillStyle = vgrad(g, Hh.front - 5, Hh.front + 5, [[0, 'rgba(255,255,255,0)'], [0.5, 'rgba(255,255,255,0.85)'], [1, 'rgba(0,0,0,0.08)']]);
  g.fillRect(Hh.x0 + 6, Hh.front - 5, hw - 12, 10);
  g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(Hh.x1 - 1.5, Hh.front, 1.5, Hh.bottom - Hh.front);
  // control recess
  rrect(g, Hh.x0 + 16, 420, hw - 32, 60, 10);
  g.fillStyle = vgrad(g, 420, 480, [[0, '#c9c3b9'], [1, '#d9d4cb']]); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.12)'; g.lineWidth = 1.2; g.stroke();
  // grille slots
  for (let i = 0; i < 8; i++) {
    const x = 478 + i * 14;
    rrect(g, x, 432, 6, 36, 3); g.fillStyle = '#3a3835'; g.fill();
    g.fillStyle = 'rgba(255,255,255,0.4)'; g.fillRect(x + 1, 467, 5, 1);
  }
  // LED socket
  g.fillStyle = '#6a6660'; g.beginPath(); g.arc(440, 450, 9, 0, TAU); g.fill();
  g.fillStyle = '#2d2b29'; g.beginPath(); g.arc(440, 450, 6.5, 0, TAU); g.fill();
  // switch socket
  rrect(g, 370, 430, 40, 40, 6); g.fillStyle = '#4a4744'; g.fill();
  // nameplate (brushed metal, no letters)
  rrect(g, Hh.x0 + 34, 506, hw - 68, 64, 8);
  g.fillStyle = vgrad(g, 506, 570, [[0, '#d9dcdf'], [0.5, '#b4b8bd'], [1, '#c8ccd0']]); g.fill();
  g.save(); g.clip();
  for (let i = 0; i < 40; i++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.06)'; g.fillRect(Hh.x0 + 34, 506 + Math.random() * 64, hw - 68, 0.6); }
  g.restore();
  g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 1; rrect(g, Hh.x0 + 34, 506, hw - 68, 64, 8); g.stroke();
  // nameplate: arrow of growing circles (small -> big), suggests sorting by size
  for (let i = 0; i < 6; i++) {
    const cx = Hh.x0 + 62 + i * 30, r = 6 + i * 1.6;
    g.fillStyle = 'rgba(40,44,48,0.55)'; g.beginPath(); g.arc(cx, 538, r, 0, TAU); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.5)'; g.beginPath(); g.arc(cx, 538 + 0.8, r, 0.1 * Math.PI, 0.9 * Math.PI); g.lineWidth = 1; g.strokeStyle = 'rgba(255,255,255,0.6)'; g.stroke();
  }
  for (const [x, y] of [[Hh.x0 + 14, Hh.front + 14], [Hh.x1 - 14, Hh.front + 14], [Hh.x0 + 14, Hh.bottom - 14], [Hh.x1 - 14, Hh.bottom - 14]]) screw(g, x, y, 3.4);

  // ---- bowl (back half + disc)
  const rimY = B.cy - B.wallH;
  // collar on housing top
  g.fillStyle = vgrad(g, B.cy - 70, B.cy + 70, [[0, '#9b9890'], [1, '#6e6b66']]);
  g.beginPath(); g.ellipse(B.cx, B.cy + 5, B.R + 10, (B.R + 10) * A, 0, 0, TAU); g.fill();
  // disc
  const dg = g.createRadialGradient(B.cx - 30, B.cy - 18, 10, B.cx, B.cy, B.R);
  dg.addColorStop(0, '#5d6166'); dg.addColorStop(1, '#2a2d30');
  g.fillStyle = dg; g.beginPath(); g.ellipse(B.cx, B.cy, B.R - 2, (B.R - 2) * A, 0, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 2; g.stroke();
  // inner back wall (clear, tinted)
  g.beginPath();
  g.ellipse(B.cx, rimY, B.R, B.R * A, 0, Math.PI, TAU);
  g.lineTo(B.cx + B.R, B.cy);
  g.ellipse(B.cx, B.cy, B.R, B.R * A, 0, 0, Math.PI, true);
  g.closePath();
  g.fillStyle = vgrad(g, rimY - B.R * A, B.cy, [[0, 'rgba(70,90,105,0.10)'], [1, 'rgba(40,55,65,0.30)']]);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 2.5;
  g.beginPath(); g.ellipse(B.cx, rimY, B.R, B.R * A, 0, Math.PI, TAU); g.stroke();
  g.strokeStyle = 'rgba(60,80,90,0.35)'; g.lineWidth = 1;
  g.beginPath(); g.ellipse(B.cx, rimY + 3, B.R - 4, (B.R - 4) * A, 0, Math.PI, TAU); g.stroke();
  // gate slot in the bowl wall
  g.fillStyle = 'rgba(20,20,22,0.55)'; rrect(g, B.cx + B.R - 6, B.cy - 30, 12, 26, 3); g.fill();

  // ---- track guide wall (back)
  g.beginPath();
  g.moveTo(Tr.x0, yb(Tr.x0) - Tr.wall); g.lineTo(Tr.x1, yb(Tr.x1) - Tr.wall); g.lineTo(Tr.x1, yb(Tr.x1)); g.lineTo(Tr.x0, yb(Tr.x0)); g.closePath();
  g.fillStyle = vgrad(g, yb(800) - Tr.wall, yb(800), [[0, '#f2f4f6'], [0.25, '#c7ccd1'], [1, '#9aa0a6']]);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = 1.2;
  g.beginPath(); g.moveTo(Tr.x0, yb(Tr.x0) - Tr.wall + 0.6); g.lineTo(Tr.x1, yb(Tr.x1) - Tr.wall + 0.6); g.stroke();
  g.strokeStyle = 'rgba(0,0,0,0.2)'; g.lineWidth = 1;
  for (let x = Tr.x0 + 60; x < Tr.x1; x += 120) screw(g, x, yb(x) - Tr.wall / 2, 2.6);

  // ---- tubes: inside (back half)
  TYPES.forEach((T, i) => {
    const x = HX[i], ro = T.ro;
    const top = HY[i], bot = YB[i];
    // socket on plinth
    g.fillStyle = '#2b2d30'; g.beginPath(); g.ellipse(x, bot + 2, ro + 6, (ro + 6) * A, 0, 0, TAU); g.fill();
    g.fillStyle = '#4a4d51'; g.beginPath(); g.ellipse(x, bot, ro, ro * A, 0, 0, TAU); g.fill();
    // tube interior
    g.save();
    g.beginPath(); g.rect(x - ro, top, ro * 2, bot - top); g.clip();
    g.fillStyle = 'rgba(215,232,245,0.10)'; g.fillRect(x - ro, top, ro * 2, bot - top);
    g.fillStyle = vgrad(g, top, top + 80, [[0, 'rgba(15,15,20,0.75)'], [0.45, 'rgba(15,15,20,0.25)'], [1, 'rgba(15,15,20,0)']]);
    g.fillRect(x - ro, top, ro * 2, 80);
    g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(x - ro + 3, top); g.lineTo(x - ro + 3, bot); g.moveTo(x + ro - 3, top); g.lineTo(x + ro - 3, bot); g.stroke();
    g.restore();
    // contact shadow at stack base
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(x + 2, bot + 1, ro - 3, (ro - 3) * A, 0, 0, TAU); g.fill();
  });
}

// ---------------------------------------------------------------- track (stainless sorting rail with holes)
function trackFloorPath(g) {
  const Tr = MC.track;
  g.beginPath(); g.moveTo(Tr.x0, yb(Tr.x0)); g.lineTo(Tr.x1, yb(Tr.x1)); g.lineTo(Tr.x1, yf(Tr.x1)); g.lineTo(Tr.x0, yf(Tr.x0)); g.closePath();
}
function holePath(g, i, dy, rAdd) {
  const T = TYPES[i];
  g.save(); g.translate(HX[i], HY[i] + (dy || 0)); g.transform(1, MC.track.slope, 0, A, 0, 0);
  g.moveTo(T.rh + (rAdd || 0), 0); g.arc(0, 0, T.rh + (rAdd || 0), 0, TAU);
  g.restore();
}
function drawTrack(g) {
  const Tr = MC.track;
  // floor
  trackFloorPath(g);
  g.fillStyle = vgrad(g, yb(800), yf(800), [[0, '#d5d9dd'], [0.5, '#e3e6e9'], [1, '#bfc4c9']]);
  g.fill();
  g.save(); trackFloorPath(g); g.clip();
  for (let k = 0; k < 70; k++) {
    const o = Math.random() * Tr.D;
    g.strokeStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.22)' : 'rgba(60,70,80,0.08)';
    g.lineWidth = 0.6;
    const xa = Tr.x0 + Math.random() * 200, xb = xa + 150 + Math.random() * 400;
    g.beginPath(); g.moveTo(xa, yb(xa) + o); g.lineTo(xb, yb(xb) + o); g.stroke();
  }
  // shadow cast by the guide wall onto the floor
  g.beginPath(); g.moveTo(Tr.x0, yb(Tr.x0)); g.lineTo(Tr.x1, yb(Tr.x1)); g.lineTo(Tr.x1, yb(Tr.x1) + 6); g.lineTo(Tr.x0, yb(Tr.x0) + 6); g.closePath();
  g.fillStyle = 'rgba(40,50,60,0.18)'; g.fill();
  g.restore();
  // holes
  for (let i = 0; i < TYPES.length; i++) {
    // bevel ring (slightly larger, darker)
    g.beginPath(); holePath(g, i, 0, 2.2); g.fillStyle = 'rgba(70,78,86,0.55)'; g.fill();
    g.save(); g.globalCompositeOperation = 'destination-out';
    g.beginPath(); holePath(g, i, 0, 0); g.fill(); g.restore();
    // far inner wall of the hole (plate thickness)
    g.save(); g.beginPath(); holePath(g, i, 0, 0); g.clip();
    g.beginPath(); holePath(g, i, 0, 0); holePath(g, i, 5, 0);
    g.fillStyle = vgrad(g, HY[i] - 20, HY[i], [[0, '#5b6066'], [1, '#868c92']]);
    g.fill('evenodd');
    g.restore();
    // near rim highlight
    g.save(); g.translate(HX[i], HY[i]); g.transform(1, Tr.slope, 0, A, 0, 0);
    g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 1.4;
    g.beginPath(); g.arc(0, 0, TYPES[i].rh + 0.6, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke();
    g.restore();
  }
  // front lip
  g.beginPath(); g.moveTo(Tr.x0, yf(Tr.x0)); g.lineTo(Tr.x1, yf(Tr.x1)); g.lineTo(Tr.x1, yf(Tr.x1) + Tr.lip); g.lineTo(Tr.x0, yf(Tr.x0) + Tr.lip); g.closePath();
  g.fillStyle = vgrad(g, yf(800), yf(800) + Tr.lip, [[0, '#a9afb5'], [1, '#6c7178']]); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 1.2;
  g.beginPath(); g.moveTo(Tr.x0, yf(Tr.x0)); g.lineTo(Tr.x1, yf(Tr.x1)); g.stroke();
  // collars where tubes hang
  TYPES.forEach((T, i) => {
    const x = HX[i], y = yf(x) + Tr.lip;
    rrect(g, x - T.ro - 3, y - 1, (T.ro + 3) * 2, 8, 2);
    g.fillStyle = vgrad(g, y, y + 8, [[0, '#7d838a'], [1, '#4c5055']]); g.fill();
  });
  // end stop
  rrect(g, Tr.x1 - 8, yb(Tr.x1) - Tr.wall - 2, 10, Tr.D + Tr.wall + Tr.lip + 2, 3);
  g.fillStyle = hgrad(g, Tr.x1 - 8, Tr.x1 + 2, [[0, '#c9ced3'], [1, '#7f858c']]); g.fill();
}

// ---------------------------------------------------------------- glass (tube fronts, bowl front)
function drawTubeGlass(g) {
  TYPES.forEach((T, i) => {
    const x = HX[i], ro = T.ro, top = TTOP[i], bot = YB[i];
    g.save();
    g.beginPath(); g.rect(x - ro, top, ro * 2, bot - top);
    g.ellipse(x, bot, ro, ro * A, 0, 0, Math.PI);
    g.clip();
    g.fillStyle = 'rgba(235,245,255,0.05)'; g.fillRect(x - ro, top, ro * 2, bot - top + ro);
    g.fillStyle = hgrad(g, x - ro * 0.7, x - ro * 0.35, [[0, 'rgba(255,255,255,0)'], [0.5, 'rgba(255,255,255,0.30)'], [1, 'rgba(255,255,255,0)']]);
    g.fillRect(x - ro * 0.7, top, ro * 0.35, bot - top + ro);
    g.fillStyle = hgrad(g, x + ro * 0.45, x + ro * 0.62, [[0, 'rgba(255,255,255,0)'], [0.5, 'rgba(255,255,255,0.14)'], [1, 'rgba(255,255,255,0)']]);
    g.fillRect(x + ro * 0.45, top, ro * 0.17, bot - top + ro);
    g.restore();
    g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(x - ro + 1, top); g.lineTo(x - ro + 1, bot); g.stroke();
    g.strokeStyle = 'rgba(30,40,50,0.28)'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(x + ro - 0.8, top); g.lineTo(x + ro - 0.8, bot); g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = 1.2;
    g.beginPath(); g.ellipse(x, bot, ro - 0.5, (ro - 0.5) * A, 0, 0.05, Math.PI - 0.05); g.stroke();
    // socket front lip
    g.beginPath(); g.ellipse(x, bot + 2, ro + 6, (ro + 6) * A, 0, 0, Math.PI); g.ellipse(x, bot + 2, ro + 1, (ro + 1) * A, 0, Math.PI, 0, true); g.closePath();
    g.fillStyle = vgrad(g, bot, bot + 22, [[0, '#55595e'], [1, '#2a2c2f']]); g.fill();
  });
}
function drawBowlGlass(g) {
  // bowl front wall
  const B = MC.bowl, rimY = B.cy - B.wallH;
  g.save();
  g.beginPath();
  g.ellipse(B.cx, rimY, B.R, B.R * A, 0, Math.PI, 0, true);
  g.lineTo(B.cx + B.R, B.cy);
  g.ellipse(B.cx, B.cy, B.R, B.R * A, 0, 0, Math.PI, false);
  g.closePath();
  g.clip();
  g.fillStyle = hgrad(g, B.cx - B.R, B.cx + B.R, [[0, 'rgba(255,255,255,0.22)'], [0.18, 'rgba(255,255,255,0.05)'], [0.55, 'rgba(230,240,250,0.04)'], [0.9, 'rgba(255,255,255,0.14)'], [1, 'rgba(255,255,255,0.05)']]);
  g.fillRect(B.cx - B.R, rimY - 10, B.R * 2, B.wallH + B.R);
  g.fillStyle = hgrad(g, B.cx - B.R * 0.62, B.cx - B.R * 0.5, [[0, 'rgba(255,255,255,0)'], [0.5, 'rgba(255,255,255,0.35)'], [1, 'rgba(255,255,255,0)']]);
  g.fillRect(B.cx - B.R * 0.62, rimY, B.R * 0.12, B.wallH + B.R);
  g.fillStyle = hgrad(g, B.cx + B.R * 0.55, B.cx + B.R * 0.6, [[0, 'rgba(255,255,255,0)'], [0.5, 'rgba(255,255,255,0.22)'], [1, 'rgba(255,255,255,0)']]);
  g.fillRect(B.cx + B.R * 0.55, rimY, B.R * 0.05, B.wallH + B.R);
  g.restore();
  g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 3;
  g.beginPath(); g.ellipse(B.cx, rimY, B.R, B.R * A, 0, 0, Math.PI); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.3)'; g.lineWidth = 1.2;
  g.beginPath(); g.ellipse(B.cx, rimY + 4, B.R - 1, (B.R - 1) * A, 0, 0.1, Math.PI - 0.1); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 1.2;
  g.beginPath(); g.ellipse(B.cx, B.cy, B.R, B.R * A, 0, 0.05, Math.PI - 0.05); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.4)'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(B.cx - B.R, rimY); g.lineTo(B.cx - B.R, B.cy); g.stroke();
  g.beginPath(); g.moveTo(B.cx + B.R, rimY); g.lineTo(B.cx + B.R, B.cy - 32); g.stroke();
  // gate bridge (steel) over the exit
  const gx = B.cx + B.R;
  rrect(g, gx - 14, rimY - 8, 28, B.cy - rimY - 22, 4);
  g.fillStyle = hgrad(g, gx - 14, gx + 14, [[0, '#e4e7ea'], [0.5, '#b6bbc1'], [1, '#8a9097']]); g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 1; g.stroke();
  screw(g, gx, rimY + 4, 2.6);
}

// ---------------------------------------------------------------- stacks & pile layers
function stackCoinY(i, k) { return YB[i] - TH * (k + 1); }
function drawStackCoin(i, k) {
  const c = G.stacks[i][k];
  drawCoin(L.stack.g, c, HX[i] + c.jx, stackCoinY(i, k), A, 0, 0, TH);
}
function renderStacksAll() {
  clearLayer(L.stack);
  for (let i = 0; i < TYPES.length; i++) for (let k = 0; k < G.stacks[i].length; k++) drawStackCoin(i, k);
}
function renderPile() {
  const Ly = L.pile; clearLayer(Ly);
  const g = Ly.g, P = LAY.pile;
  g.save(); g.translate(P.cx, P.cy);
  // contact shadow of the whole heap (fades as the heap shrinks)
  if (G.pile.length) {
    const k = G.pile.length / TOTAL;
    g.save(); g.translate(8, 12); g.scale(1, (P.sy + 22) / (P.sx + 40));
    const ps = g.createRadialGradient(0, 0, 10, 0, 0, P.sx + 40);
    ps.addColorStop(0, `rgba(35,15,5,${0.42 * Math.sqrt(k)})`); ps.addColorStop(0.7, `rgba(35,15,5,${0.16 * Math.sqrt(k)})`); ps.addColorStop(1, 'rgba(35,15,5,0)');
    g.fillStyle = ps; g.beginPath(); g.arc(0, 0, (P.sx + 40) * (0.6 + 0.4 * k), 0, TAU); g.fill();
    g.restore();
  }
  // shadows of coins resting on the table
  for (const c of G.pile) {
    if (c.h > 14) continue;
    const T = TYPES[c.t];
    g.globalAlpha = 0.5;
    g.drawImage(SHADOW, c.x - T.r * 1.15 + 3, c.y - c.h - T.r * 0.62 + 5, T.r * 2.3, T.r * 1.3);
  }
  g.globalAlpha = 1;
  for (const c of G.pile) {
    const th = T0 * Math.sqrt(1 - c.asp * c.asp);
    drawCoin(g, c, c.x, c.y - c.h, c.asp, c.rot, 0, th);
  }
  g.restore();
  G.pileDirty = false;
}

// ---------------------------------------------------------------- interaction
const BOWL_MAXR = (T) => MC.bowl.R - T.r - 8;
function layerOf(i) { return Math.floor(i / 8); }
function grab(p, ghost) {
  if (!G.pile.length) return;
  const P = LAY.pile;
  const n = Math.min(G.pile.length, 5);
  // prefer coins with nothing on top of them, near the tap, high on the heap
  const L0 = G.pile;
  const sc = L0.map((c, idx) => {
    let covered = false;
    for (let j = idx + 1; j < L0.length && !covered; j++) if (L0[j].hT > c.hT && overlaps(c, L0[j])) covered = true;
    const sx = P.cx + c.x, sy = P.cy + c.y - c.h;
    const d = Math.hypot(sx - p.x, (sy - p.y) * 1.3);
    return { c, s: (covered ? 0 : 1) + c.h / 120 - Math.min(d, 400) / 400 * 0.7 + Math.random() * 0.06 };
  });
  sc.sort((a, b) => b.s - a.s);
  const chosen = sc.slice(0, n).map((o) => o.c);
  const set = new Set(chosen);
  G.pile = G.pile.filter((c) => !set.has(c));
  pileSupport(G.pile);
  G.pileDirty = true;
  const B = MC.bowl;
  let qi = G.bowl.length + G.flying.length;
  chosen.forEach((c, j) => {
    const T = TYPES[c.t];
    const layer = layerOf(qi++);
    const rmax = BOWL_MAXR(T) * (1 - Math.min(layer, 5) * 0.12);
    const tr = Math.sqrt(Math.random()) * rmax, ta = rnd(0, TAU);
    const dur = rnd(0.62, 0.78);
    G.flying.push({
      c, tt: -j * 0.055, T: dur,
      sx: P.cx + c.x, sy: P.cy + c.y - c.h,
      tr, ta, th: layer * 5.5,
      arc: rnd(230, 290), cdx: rnd(-40, 5), phi0: Math.acos(clamp(c.asp, -1, 1)), w: rnd(11, 16) * (Math.random() < 0.5 ? -1 : 1),
      rot0: c.rot, spinW: rnd(-6, 6),
    });
  });
  // rattle of coins being scooped
  for (let j = 0; j < 3; j++) AU.clink(pick(chosen).t, 0.18, rnd(0.9, 1.1), j * 0.035);
  if (!ghost) G.ripples.push({ x: p.x, y: p.y, t: 0 });
}

function onDown(e) {
  e.preventDefault();
  AU.unlock();
  const p = toScene(e.clientX, e.clientY);
  if (G.fadeDir) return;
  if (G.phase === 'glow') {
    if (G.btnT >= 0 && G.t - G.btnT > 0.3 && Math.hypot(p.x - LAY.btn.x, p.y - LAY.btn.y) < 90) {
      AU.click(); G.fadeDir = 1; return;
    }
    // sparkle on the nearest stack
    let best = 0, bd = 1e9;
    for (let i = 0; i < TYPES.length; i++) { const d = Math.abs(HX[i] + LAY.mx - p.x); if (d < bd) { bd = d; best = i; } }
    burst(best, 8);
    AU.bell(NOTES[best] * 2, 0.12, 0.6);
    G.ripples.push({ x: p.x, y: p.y, t: 0 });
    return;
  }
  if (G.phase === 'play' && G.pile.length) {
    G.lastUser = G.t; G.ghostOn = false;
    grab(p, false);
    drag.on = true; drag.x = p.x; drag.y = p.y; drag.acc = 0; drag.id = e.pointerId;
  } else {
    G.ripples.push({ x: p.x, y: p.y, t: 0 });
  }
}
const drag = { on: false, x: 0, y: 0, acc: 0, id: -1 };
function onMove(e) {
  if (!drag.on || e.pointerId !== drag.id) return;
  const p = toScene(e.clientX, e.clientY);
  drag.acc += Math.hypot(p.x - drag.x, p.y - drag.y);
  drag.x = p.x; drag.y = p.y;
  if (drag.acc > 80 && G.phase === 'play' && G.pile.length) { drag.acc = 0; G.lastUser = G.t; grab(p, false); }
}
function onUp(e) { if (e.pointerId === drag.id) drag.on = false; }

// ---------------------------------------------------------------- update
const V0 = 300, ACC = 650, VMAX = 600, GRAV = 2300;
function bowlXY(r, a, h) { return [MC.bowl.cx + r * Math.cos(a), MC.bowl.cy + r * Math.sin(a) * A - h]; }
function hintPoint() { const P = LAY.pile; return { x: P.cx + 12, y: P.cy - P.hm * 0.55 }; }

function startMachine() {
  G.running = true; G.startT = G.t; G.sweep = 0;
  AU.click();
}

function update(dt) {
  G.t += dt;
  const t = G.t, B = MC.bowl;

  // ghost hand: if nobody touches for a while, the hand helps (keeps the story moving)
  if (G.phase === 'play' && G.pile.length) {
    const idle = t - Math.max(G.lastUser, 0);
    if (idle > 12 && t - G.lastGhost > 1.5) { G.ghostOn = true; G.lastGhost = t; grab(hintPoint(), true); G.ripples.push({ x: hintPoint().x, y: hintPoint().y, t: 0, soft: true }); }
  }

  // pile: coins whose support was taken away slide down
  let moving = false;
  for (const c of G.pile) {
    if (c.h > c.hT + 0.05) {
      c.vh = (c.vh || 0) + 900 * dt;
      c.h = Math.max(c.hT, c.h - c.vh * dt);
      c.hh = c.h / LAY.pile.hm;
      if (c.h <= c.hT + 0.05) { c.vh = 0; if (Math.random() < 0.5) AU.clink(c.t, 0.08, 0.9); }
      moving = true;
    }
  }
  if (moving) G.pileDirty = true;

  // flying coins
  for (let i = G.flying.length - 1; i >= 0; i--) {
    const f = G.flying[i];
    f.tt += dt;
    if (f.tt >= f.T) {
      G.flying.splice(i, 1);
      const c = f.c;
      G.bowl.push({ t: c.t, side: c.side, v: c.v, spin: c.spin + f.spinW * f.T, r: f.tr, a: f.ta, h: f.th + 6, jit: rnd(0, TAU) });
      if (G.firstBowlT < 0) G.firstBowlT = t;
      AU.clink(c.t, 0.42, 0.97);
      AU.thud(0.5);
    }
  }

  // turning point: the machine switches itself on once coins are in the bowl
  if (!G.running && G.phase === 'play' && G.bowl.length > 0 && (G.bowl.length >= 12 || t - G.firstBowlT > 2.2)) startMachine();

  const target = G.running ? 1 : 0;
  G.motor += (target - G.motor) * Math.min(1, dt * (target ? 2.2 : 1.4));
  if (G.motor < 0.002 && !G.running) G.motor = 0;
  AU.motor(G.motor);
  const w = G.motor * 2.4;
  G.discA += w * dt;

  // bowl coins: settle into a heap, ride the turning disc
  for (let i = 0; i < G.bowl.length; i++) {
    const c = G.bowl[i];
    const ly = layerOf(i);
    c.layer = ly;
    const hT = ly * 5.5;
    c.h += (hT - c.h) * Math.min(1, dt * 9);
    const f = ly === 0 ? 1 : 0.35 / ly;
    c.a += w * f * dt; c.spin += w * f * dt;
    if (ly === 0 && G.motor > 0.2) { const rm = BOWL_MAXR(TYPES[c.t]); c.r += (rm - c.r) * Math.min(1, dt * 1.2 * G.motor); }
  }
  if (G.running && G.bowl.length && Math.random() < dt * 6 * G.motor) AU.clink(pick(G.bowl).t, 0.07, rnd(0.95, 1.05));

  // feeding: one coin at a time through the gate onto the track
  if (G.running && G.motor > 0.5) {
    const last = G.track.length ? G.track[G.track.length - 1] : null;
    if (!G.exiting && G.bowl.length) {
      const room = !last || (last.x - EXIT_X) > 26;
      if (room) {
        // nearest bottom coin to the gate
        let bi = 0, best = 1e9;
        for (let i = 0; i < Math.min(G.bowl.length, 8); i++) {
          const c = G.bowl[i];
          const da = ((c.a % TAU) + TAU) % TAU;
          const d = Math.min(da, TAU - da) + i * 0.05;
          if (d < best) { best = d; bi = i; }
        }
        const c = G.bowl.splice(bi, 1)[0];
        const [x, y] = bowlXY(c.r, c.a, c.h);
        G.exiting = { c, x0: x, y0: y, tt: 0, T: 0.13 };
      }
    }
    if (G.exiting) {
      const e = G.exiting; e.tt += dt;
      const T = TYPES[e.c.t];
      const clear = !last || (last.x - T.r - TYPES[last.c.t].r - 6) > EXIT_X;
      if (e.tt >= e.T && clear) {
        G.track.push({ c: e.c, x: EXIT_X, v: V0, sd: Math.random() < 0.5 ? -1 : 1 });
        G.exiting = null;
        AU.tick();
      }
    }
  }

  // sliding along the track; drop at the first hole that is big enough
  for (let i = G.track.length - 1; i >= 0; i--) {
    const k = G.track[i];
    k.v = Math.min(VMAX, k.v + ACC * dt);
    k.x += k.v * dt;
    k.c.spin += k.v * dt * 0.006 * k.sd;
    const ti = k.c.t;
    if (k.x >= HX[ti]) {
      G.track.splice(i, 1);
      G.falling.push({ c: k.c, x: HX[ti], y: coinTrackY(HX[ti], TYPES[ti]), vy: 40, tt: 0 });
      AU.clink(ti, 0.16, 1.15);
      if (!G.tubeFirst[ti]) { G.tubeFirst[ti] = true; G.pops.push({ i: ti, t: 0 }); }
    }
  }
  AU.slide(G.track.length);

  // falling into the tubes
  for (let i = G.falling.length - 1; i >= 0; i--) {
    const f = G.falling[i];
    f.tt += dt; f.vy += GRAV * dt; f.y += f.vy * dt;
    const ti = f.c.t, n = G.stacks[ti].length;
    const ty = stackCoinY(ti, n);
    if (f.y >= ty) {
      G.falling.splice(i, 1);
      const sc = { t: ti, side: f.c.side, v: f.c.v, spin: f.c.spin, jx: rnd(-1.2, 1.2) };
      G.stacks[ti].push(sc);
      drawStackCoin(ti, n);
      G.sorted++;
      AU.clink(ti, 0.5, 1.04);
      G.ping[ti] = t;
      G.fx.push({ x: HX[ti] + rnd(-8, 8), y: ty - 2, t: 0, life: 0.45, s: rnd(5, 8), kind: 'glint' });
    }
  }

  // end of sorting
  if (G.phase === 'play' && G.running && !G.pile.length && !G.flying.length && !G.bowl.length && !G.exiting && !G.track.length && !G.falling.length) {
    G.phase = 'finish'; G.finishT = t; G.running = false;
  }
  if (G.phase === 'finish' && t - G.finishT > 1.2) { G.phase = 'glow'; G.glowT = t; }
  if (G.phase === 'glow') {
    for (let i = 0; i < TYPES.length; i++) {
      const lt = G.glowT + 0.3 + i * 0.36;
      if (G.lit[i] < 0 && t >= lt) { G.lit[i] = t; AU.bell(NOTES[i], 0.32, 2.4); burst(i, 14); }
    }
    if (G.btnT < 0 && t > G.glowT + 0.3 + 6 * 0.36 + 2.2) G.btnT = t;
    if (Math.random() < dt * 9) { const i = (Math.random() * 6) | 0; if (G.lit[i] >= 0) burst(i, 1); }
  }

  // effects
  for (let i = G.fx.length - 1; i >= 0; i--) { const f = G.fx[i]; f.t += dt; if (f.vy) { f.y += f.vy * dt; } if (f.t > f.life) G.fx.splice(i, 1); }
  for (let i = G.ripples.length - 1; i >= 0; i--) { const r = G.ripples[i]; r.t += dt; if (r.t > 0.7) G.ripples.splice(i, 1); }
  for (let i = G.pops.length - 1; i >= 0; i--) { const r = G.pops[i]; r.t += dt; if (r.t > 0.8) G.pops.splice(i, 1); }
  if (G.sweep >= 0) { G.sweep += dt; if (G.sweep > 1.4) G.sweep = -1; }

  // restart fade
  if (G.fadeDir) {
    G.fade = clamp(G.fade + G.fadeDir * dt * 2.4, 0, 1);
    if (G.fadeDir > 0 && G.fade >= 1) { resetGame(); G.fadeDir = -1; }
    else if (G.fadeDir < 0 && G.fade <= 0) G.fadeDir = 0;
  }
}

function burst(i, n) {
  const st = G.stacks[i]; const T = TYPES[i];
  const h = st.length * TH;
  for (let k = 0; k < n; k++) {
    G.fx.push({
      x: HX[i] + rnd(-T.r * 0.85, T.r * 0.85), y: YB[i] - rnd(0, h + T.r * A),
      t: 0, life: rnd(0.5, 1.1), s: rnd(5, 11), kind: 'star', vy: rnd(-14, -4), col: T.glow,
    });
  }
}

// ---------------------------------------------------------------- dynamic drawing
function drawDisc(g) {
  const B = MC.bowl;
  g.save();
  g.lineCap = 'round';
  for (let k = 0; k < 8; k++) {
    const a = G.discA + k * TAU / 8;
    const x0 = B.cx + Math.cos(a) * B.R * 0.3, y0 = B.cy + Math.sin(a) * B.R * 0.3 * A;
    const x1 = B.cx + Math.cos(a) * B.R * 0.9, y1 = B.cy + Math.sin(a) * B.R * 0.9 * A;
    g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(x0, y0 + 1.5); g.lineTo(x1, y1 + 1.5); g.stroke();
    g.strokeStyle = 'rgba(150,156,162,0.55)'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
  }
  const hg = g.createRadialGradient(B.cx - 6, B.cy - 4, 1, B.cx, B.cy, 22);
  hg.addColorStop(0, '#e8eaec'); hg.addColorStop(1, '#5b5f64');
  g.fillStyle = hg; g.beginPath(); g.ellipse(B.cx, B.cy, 22, 11, 0, 0, TAU); g.fill();
  g.restore();
}
function drawBowlCoins(g) {
  const list = G.bowl.map((c, i) => ({ c, i, k: (c.layer || 0) * 1000 + Math.sin(c.a) }));
  list.sort((a, b) => a.k - b.k);
  const jit = G.motor * 0.7;
  for (const o of list) {
    const c = o.c;
    const [x, y] = bowlXY(c.r, c.a, c.h);
    const jx = jit ? Math.sin(G.t * 53 + c.jit) * jit : 0, jy = jit ? Math.cos(G.t * 61 + c.jit) * jit : 0;
    drawCoin(g, c, x + jx, y + jy, A, 0, 0, TH);
  }
  if (G.exiting) {
    const e = G.exiting, T = TYPES[e.c.t];
    const u = smooth(e.tt / e.T);
    const x = lerp(e.x0, EXIT_X, u), y = lerp(e.y0, coinTrackY(EXIT_X, T), u);
    drawCoin(g, e.c, x, y, A, 0, MC.track.slope * u, TH);
  }
}
function drawTrackCoins(g) {
  g.save(); g.globalAlpha = 0.35;
  for (const k of G.track) {
    const T = TYPES[k.c.t], y = coinTrackY(k.x, T);
    g.drawImage(SHADOW, k.x - T.r * 1.05 + 3, y - T.r * A * 1.05 + TH + 2, T.r * 2.1, T.r * A * 2.1);
  }
  g.restore();
  for (const k of G.track) {
    const T = TYPES[k.c.t];
    let bump = 0;
    for (let j = 0; j < k.c.t; j++) { const d = Math.abs(k.x - HX[j]); if (d < TYPES[j].rh) bump = Math.max(bump, (1 - d / TYPES[j].rh) * 0.06); }
    drawCoin(g, k.c, k.x, coinTrackY(k.x, T) + bump * 8, A + bump, 0, MC.track.slope, TH);
  }
}
function drawFalling(g) {
  for (const f of G.falling) {
    const sh = MC.track.slope * Math.max(0, 1 - f.tt * 8);
    const wob = Math.sin(f.tt * 30) * 0.05 * Math.max(0, 1 - f.tt * 2);
    drawCoin(g, f.c, f.x, f.y, A + wob, 0, sh, TH);
  }
}
function flyPos(f, u) {
  const [ex0, ey0] = bowlXY(f.tr, f.ta, f.th + 6);
  const ex = ex0 + LAY.mx, ey = ey0 + LAY.my;
  const cx = ex + f.cdx, cy = ey - f.arc;
  const a = (1 - u) * (1 - u), b = 2 * u * (1 - u), c = u * u;
  return [a * f.sx + b * cx + c * ex, a * f.sy + b * cy + c * ey];
}
// late = true: coins already dropping into the bowl (drawn behind the bowl's front glass)
function drawFlying(g, late) {
  for (const f of G.flying) {
    const c = f.c;
    if (f.tt < 0) {
      if (late) continue;
      // waiting its turn: still lying on the pile
      const th = T0 * Math.sqrt(1 - c.asp * c.asp);
      drawCoin(g, c, f.sx, f.sy, c.asp, c.rot, 0, th);
      continue;
    }
    const u = clamp(f.tt / f.T, 0, 1);
    if ((u > 0.62) !== late) continue;
    const [x, y] = flyPos(f, u);
    const phi = f.phi0 + f.w * f.tt;
    const blend = smooth((u - 0.6) / 0.4);
    const asp = lerp(Math.cos(phi), A, blend);
    const th = lerp(T0 * Math.abs(Math.sin(phi)), TH, blend);
    const rot = lerp(f.rot0, 0, smooth(u * 1.5));
    const cc = { t: c.t, side: c.side, v: c.v, spin: c.spin + f.spinW * f.tt };
    drawCoin(g, cc, x, y, asp, rot, 0, th);
  }
}
function star(g, x, y, r, rot) {
  g.save(); g.translate(x, y); g.rotate(rot);
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const rr = i % 2 ? r * 0.22 : r;
    const a = i * Math.PI / 4;
    g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  g.closePath(); g.fill(); g.restore();
}
function drawFx(g) {
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (const f of G.fx) {
    const u = f.t / f.life;
    const a = Math.sin(u * Math.PI);
    if (f.kind === 'glint') {
      g.fillStyle = `rgba(255,255,240,${a * 0.85})`;
      star(g, f.x, f.y, f.s * (0.6 + a * 0.6), 0.3);
    } else {
      g.fillStyle = rgba(f.col || '#ffffff', a * 0.9);
      star(g, f.x, f.y, f.s * (0.5 + a * 0.7), u * 2);
      g.fillStyle = `rgba(255,255,255,${a * 0.8})`;
      star(g, f.x, f.y, f.s * 0.45 * (0.5 + a * 0.7), u * 2);
    }
  }
  g.restore();
}
function drawLED(g) {
  const on = G.motor > 0.05 || G.running;
  const x = 440, y = 450;
  if (on) {
    const lv = Math.max(G.motor, 0.4);
    g.save(); g.globalCompositeOperation = 'lighter';
    const gl = g.createRadialGradient(x, y, 1, x, y, 26);
    gl.addColorStop(0, `rgba(120,255,140,${0.55 * lv})`); gl.addColorStop(1, 'rgba(60,255,90,0)');
    g.fillStyle = gl; g.beginPath(); g.arc(x, y, 26, 0, TAU); g.fill();
    g.restore();
    g.fillStyle = '#8dff9c'; g.beginPath(); g.arc(x, y, 5.5, 0, TAU); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(x - 1.5, y - 1.8, 1.8, 0, TAU); g.fill();
  } else {
    g.fillStyle = '#3c4a3e'; g.beginPath(); g.arc(x, y, 5.5, 0, TAU); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.arc(x - 1.5, y - 1.8, 1.5, 0, TAU); g.fill();
  }
  // rocker switch
  const on2 = G.running || G.motor > 0.3;
  rrect(g, 373, 433, 34, 34, 5);
  g.fillStyle = on2 ? vgrad(g, 433, 467, [[0, '#1d1d1f'], [0.5, '#3a3a3d'], [1, '#56565a']]) : vgrad(g, 433, 467, [[0, '#56565a'], [0.5, '#3a3a3d'], [1, '#1d1d1f']]);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(377, on2 ? 462 : 436, 26, 1.5);
}
function drawPops(g) {
  for (const p of G.pops) {
    const u = p.t / 0.8, T = TYPES[p.i];
    g.save(); g.translate(HX[p.i], HY[p.i]); g.transform(1, MC.track.slope, 0, A, 0, 0);
    g.strokeStyle = `rgba(255,250,220,${(1 - u) * 0.8})`; g.lineWidth = 3;
    g.beginPath(); g.arc(0, 0, T.rh + 4 + u * 26, 0, TAU); g.stroke();
    g.restore();
  }
}
function drawPings(g) {
  const ly = (MC.plinth.front + MC.plinth.bottom) / 2;
  g.save(); g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < TYPES.length; i++) {
    const u = (G.t - G.ping[i]) / 0.45;
    if (u < 0 || u > 1) continue;
    const T = TYPES[i], R = T.r * 0.64 + 10;
    const gr = g.createRadialGradient(HX[i], ly, 2, HX[i], ly, R);
    gr.addColorStop(0, rgba(T.glow, 0.55 * (1 - u))); gr.addColorStop(1, rgba(T.glow, 0));
    g.fillStyle = gr; g.beginPath(); g.arc(HX[i], ly, R, 0, TAU); g.fill();
  }
  g.restore();
}
function drawSweep(g) {
  if (G.sweep < 0) return;
  const u = G.sweep / 1.4, Tr = MC.track;
  const x = lerp(Tr.x0 - 80, Tr.x1 + 80, u);
  g.save(); trackFloorPath(g); g.clip();
  g.globalCompositeOperation = 'lighter';
  g.fillStyle = hgrad(g, x - 60, x + 60, [[0, 'rgba(255,255,255,0)'], [0.5, 'rgba(255,255,255,0.45)'], [1, 'rgba(255,255,255,0)']]);
  g.fillRect(x - 60, yb(x) - 40, 120, 160);
  g.restore();
}
function stackPath(g, i) {
  const T = TYPES[i], n = G.stacks[i].length;
  const topY = stackCoinY(i, Math.max(0, n - 1)), botY = YB[i];
  g.beginPath();
  g.ellipse(HX[i], topY, T.r, T.r * A, 0, Math.PI, 0, false);
  g.lineTo(HX[i] + T.r, botY);
  g.ellipse(HX[i], botY, T.r, T.r * A, 0, 0, Math.PI, false);
  g.closePath();
}
function drawGlow(g) {
  const t = G.t;
  for (let i = 0; i < TYPES.length; i++) {
    if (G.lit[i] < 0) continue;
    const T = TYPES[i];
    const silver = T.met[0] === 'alu' || T.met[0] === 'cn';
    const k = smooth((t - G.lit[i]) / 0.7) * (0.82 + 0.18 * Math.sin(t * 2.2 + i)) * (silver ? 0.6 : 1);
    const n = G.stacks[i].length;
    const topY = stackCoinY(i, Math.max(0, n - 1)) - T.r * A, botY = YB[i] + T.r * A * 0.4;
    const cy = (topY + botY) / 2, hh = (botY - topY) / 2 + 40;
    g.save(); g.globalCompositeOperation = 'lighter';
    // halo
    g.save(); g.translate(HX[i], cy); g.scale(1, hh / (T.r + 46));
    const hg = g.createRadialGradient(0, 0, 4, 0, 0, T.r + 46);
    hg.addColorStop(0, rgba(T.glow, 0.4 * k)); hg.addColorStop(0.55, rgba(T.glow, 0.15 * k)); hg.addColorStop(1, rgba(T.glow, 0));
    g.fillStyle = hg; g.beginPath(); g.arc(0, 0, T.r + 46, 0, TAU); g.fill();
    g.restore();
    // light spilling onto the base in front of the tube
    g.save(); g.translate(HX[i], MC.plinth.front + 4); g.scale(1, 0.35);
    const sp = g.createRadialGradient(0, 0, 2, 0, 0, T.r + 30);
    sp.addColorStop(0, rgba(T.glow, 0.3 * k)); sp.addColorStop(1, rgba(T.glow, 0));
    g.fillStyle = sp; g.beginPath(); g.arc(0, 0, T.r + 30, 0, TAU); g.fill();
    g.restore();
    // shimmer band climbing the stack, clipped to the stack's own shape
    if (n) {
      stackPath(g, i); g.clip();
      const span = botY - topY + 60;
      const by = botY + 20 - ((t * 70 + i * 37) % span);
      g.fillStyle = vgrad(g, by - 18, by + 18, [[0, 'rgba(255,255,255,0)'], [0.5, `rgba(255,255,250,${0.55 * k})`], [1, 'rgba(255,255,255,0)']]);
      g.fillRect(HX[i] - T.r, by - 18, T.r * 2, 36);
    }
    g.restore();
  }
}
function drawHand(g, x, y, press) {
  g.save(); g.translate(x + 4, y - (1 - press) * 24); g.rotate(-0.28);
  // shadow at the fingertip
  g.fillStyle = `rgba(0,0,0,${0.1 + press * 0.12})`;
  g.beginPath(); g.ellipse(2, 8 + (1 - press) * 20, 13, 5, 0, 0, TAU); g.fill();
  const shapes = () => {
    rrect(g, -11, -66, 22, 70, 11); g.fill(); g.stroke();
    rrect(g, -14, -104, 70, 54, 22); g.fill(); g.stroke();
    g.beginPath(); g.ellipse(-12, -78, 12, 21, 0.25, 0, TAU); g.fill(); g.stroke();
    rrect(g, -6, -128, 60, 26, 8); g.fill(); g.stroke();
  };
  g.lineJoin = 'round';
  g.strokeStyle = '#5d5047'; g.lineWidth = 7; g.fillStyle = '#5d5047';
  shapes();
  g.lineWidth = 0.01; g.strokeStyle = 'rgba(0,0,0,0)';
  g.fillStyle = '#fff8ef'; shapes();
  // cuff
  g.fillStyle = '#7fc0e6'; rrect(g, -6, -128, 60, 26, 8); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.45)'; rrect(g, -2, -125, 52, 6, 3); g.fill();
  // knuckles & nail
  g.strokeStyle = 'rgba(93,80,71,0.55)'; g.lineWidth = 2.5; g.lineCap = 'round';
  g.beginPath();
  g.moveTo(14, -52); g.lineTo(14, -64); g.moveTo(29, -52); g.lineTo(29, -64); g.moveTo(43, -54); g.lineTo(43, -64);
  g.stroke();
  g.fillStyle = 'rgba(255,214,200,0.9)'; rrect(g, -6, -14, 12, 13, 5); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.7)'; rrect(g, -7, -62, 5, 40, 3); g.fill();
  g.restore();
}
function drawRipples(g) {
  for (const r of G.ripples) {
    const u = r.t / 0.7;
    g.strokeStyle = `rgba(255,255,255,${(1 - u) * (r.soft ? 0.5 : 0.8)})`;
    g.lineWidth = 4 * (1 - u) + 1;
    g.beginPath(); g.ellipse(r.x, r.y, 14 + u * 46, (14 + u * 46) * 0.6, 0, 0, TAU); g.stroke();
  }
}
function drawButton(g) {
  if (G.btnT < 0) return;
  const k = smooth((G.t - G.btnT) / 0.6);
  const p = 1 + Math.sin(G.t * 3) * 0.05;
  const { x, y } = LAY.btn;
  g.save(); g.translate(x, y); g.scale(k * p, k * p);
  g.globalAlpha = k;
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.ellipse(3, 6, 46, 44, 0, 0, TAU); g.fill();
  g.fillStyle = vgrad(g, -44, 44, [[0, '#fffaf0'], [1, '#e8dcc8']]); g.beginPath(); g.arc(0, 0, 44, 0, TAU); g.fill();
  g.strokeStyle = '#c9b796'; g.lineWidth = 3; g.stroke();
  g.strokeStyle = '#2f8f6a'; g.lineWidth = 9; g.lineCap = 'round';
  g.beginPath(); g.arc(0, 0, 22, -Math.PI * 0.35, Math.PI * 1.25); g.stroke();
  const a = -Math.PI * 0.35;
  g.fillStyle = '#2f8f6a';
  g.beginPath();
  const ax = Math.cos(a) * 22, ay = Math.sin(a) * 22;
  g.moveTo(ax + 13, ay + 2); g.lineTo(ax - 4, ay - 14); g.lineTo(ax - 6, ay + 10); g.closePath(); g.fill();
  g.restore();
}

// ---------------------------------------------------------------- render
function render() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  if (G.pileDirty) renderPile();
  ctx.setTransform(sd, 0, 0, sd, ox * dpr, oy * dpr);
  ctx.save(); ctx.translate(LAY.mx, LAY.my);
  drawDisc(ctx);
  drawLED(ctx);
  drawPings(ctx);
  ctx.restore();
  blit(L.stack);
  ctx.save(); ctx.translate(LAY.mx, LAY.my);
  drawFalling(ctx);
  ctx.restore();
  blit(L.track);
  ctx.save(); ctx.translate(LAY.mx, LAY.my);
  drawSweep(ctx);
  drawPops(ctx);
  drawTrackCoins(ctx);
  drawBowlCoins(ctx);
  ctx.restore();
  drawFlying(ctx, true);
  blit(L.bowlGlass);
  blit(L.glass);
  blit(L.pile);
  ctx.setTransform(sd, 0, 0, sd, ox * dpr, oy * dpr);
  // afterglow: dim the room, then the sorted stacks shine
  if (G.phase === 'glow') {
    const dk = smooth((G.t - G.glowT) / 1.5) * 0.42;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = `rgba(24,15,12,${dk})`; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.restore();
    blit(L.stack);
    blit(L.glass);
    ctx.save(); ctx.translate(LAY.mx, LAY.my); drawGlow(ctx); ctx.restore();
  }
  drawFlying(ctx, false);
  ctx.save(); ctx.translate(LAY.mx, LAY.my); drawFx(ctx); ctx.restore();
  drawRipples(ctx);
  // hint hand
  if (G.phase === 'play' && G.pile.length) {
    const idle = G.t - Math.max(G.lastUser, 0);
    const show = (G.lastUser < 0 && G.t > 0.8) || idle > 6;
    if (show) {
      const hp = hintPoint();
      const start = G.lastUser < 0 ? 0.8 : G.lastUser + 6;
      let ph;
      if (G.ghostOn) ph = clamp((G.t - G.lastGhost) / 1.5, 0, 1);
      else {
        const cyc = (G.t - start) * 0.75;
        ph = cyc - Math.floor(cyc);
        const ci = Math.floor(cyc);
        if (ci !== G.hintCycle) { G.hintCycle = ci; G.ripples.push({ x: hp.x, y: hp.y, t: 0, soft: true }); }
      }
      const press = ph < 0.12 ? 1 : ph < 0.4 ? 1 - (ph - 0.12) / 0.28 : ph < 0.88 ? 0 : (ph - 0.88) / 0.12;
      ctx.save(); ctx.globalAlpha = smooth((G.t - start) / 0.5);
      drawHand(ctx, hp.x, hp.y, press);
      ctx.restore();
    }
  }
  drawButton(ctx);
  if (G.fade > 0) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = `rgba(20,14,10,${G.fade})`; ctx.fillRect(0, 0, cv.width, cv.height);
  }
}

// ---------------------------------------------------------------- boot / loop
function sizeCanvases() {
  for (const c of [cv, cvBg]) {
    c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
    c.style.width = W + 'px'; c.style.height = H + 'px';
  }
}
function resize() {
  const oldPortrait = LAY ? LAY.portrait : null;
  computeLayout();
  sizeCanvases();
  buildSprites();
  if (oldPortrait !== null && oldPortrait !== LAY.portrait) relayoutPile();
  buildLayers();
}
let rzT = 0;
window.addEventListener('resize', () => { clearTimeout(rzT); rzT = setTimeout(resize, 120); });
window.addEventListener('orientationchange', () => { clearTimeout(rzT); rzT = setTimeout(resize, 250); });
cv.addEventListener('pointerdown', onDown, { passive: false });
cv.addEventListener('pointermove', onMove);
window.addEventListener('pointerup', (e) => { AU.unlock(); onUp(e); });
window.addEventListener('pointercancel', onUp);
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('touchend', () => AU.unlock(), { passive: true });
document.addEventListener('visibilitychange', () => {
  if (!AU.ac) return;
  if (document.hidden) AU.ac.suspend(); else AU.ac.resume();
});

computeLayout();
sizeCanvases();
G.pile = genPile();
buildSprites();
buildLayers();

const perf = { n: 0, sum: 0, max: 0, slow: 0, hist: [] };
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  // cap at ~60fps (iPad Pro panels run at 120Hz; twice the work for no visible gain)
  if (now - last < 13) return;
  let dt = (now - last) / 1000; last = now;
  if (dt > 0.1) dt = 0.1;
  const ft0 = performance.now();
  let rem = dt * SPEED;
  while (rem > 1e-6) { const st = Math.min(rem, 1 / 60); update(st); rem -= st; }
  render();
  const ft = performance.now() - ft0;
  perf.n++; perf.sum += ft; if (ft > perf.max) perf.max = ft; if (ft > 16) perf.slow++;
}
requestAnimationFrame(frame);

window.__f78 = { G, perf, AU, LAY: () => LAY, HX, TYPES, grabAt: (x, y) => { G.lastUser = G.t; grab({ x, y }, false); } };
})();
