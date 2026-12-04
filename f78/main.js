/* f78 硬貨選別機 — Canvas 2D only, no external assets. */
(() => {
'use strict';

const cv = document.getElementById('c');
const ctx = cv.getContext('2d');
const cvRoom = document.getElementById('room');  // static room, drawn once per resize
const ctxRoom = cvRoom.getContext('2d', { alpha: false });
const cvBg = document.getElementById('bg');      // static machine body; rocks with a CSS transform when knocked
const ctxBg = cvBg.getContext('2d');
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
TYPES.forEach((T) => { T.sth = TH; });   // height each one adds to a stack in a tube

// things that are not money, waiting on a little dish (a child will want to drop them in)
const JUNK = [
  { k: 'button', mm: 18.0, sth: 6.0 },   // light, small: falls into the first hole
  { k: 'cap', mm: 30.0, sth: 26 },       // a bottle cap: too tall for the gate, it gets flung out
  { k: 'marble', mm: 16.0, sth: 36 },    // rolls over the holes unless the machine goes slowly
  { k: 'acorn', mm: 17.0, sth: 30 },     // wedges itself into a hole and blocks the rail
  { k: 'medal', mm: 25.0, sth: 5.2 },    // a game token: looks like money, rings like an arcade
];
JUNK.forEach((J, j) => { J.i = TYPES.length + j; J.junk = true; J.r = J.mm * K / 2; });
const ALL = TYPES.concat(JUNK);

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
      pile: { cx: 190, cy: 734, sx: 150, sy: 64, hm: 74 }, btn: { x: 1122, y: 772 }, portrait,
      dish: { x: 492, y: 772, rx: 112, ry: 42 }, scat: [{ x0: 640, x1: 1040, y0: 716, y1: 805 }], board: { x: 896, y: 22 } };
  } else {
    LAY = { SW: 860, SH: 1200, mx: -330, my: 110, tableY: 610,
      pile: { cx: 430, cy: 990, sx: 150, sy: 64, hm: 74 }, btn: { x: 772, y: 1120 }, portrait,
      dish: { x: 150, y: 1112, rx: 112, ry: 42 }, scat: [{ x0: 620, x1: 830, y0: 826, y1: 930 }, { x0: 40, x1: 250, y0: 826, y1: 930 }], board: { x: 556, y: 30 } };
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
let SHADOW = null, PUFF = null;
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
  // soft steam puff (white-grey, never dark)
  freeCanvas(PUFF);
  PUFF = mkCanvas(96, 96);
  const pg = PUFF.getContext('2d');
  // a soft grey underside first, so the white puff still reads against the cream wall
  for (const [cx, cy, rr] of [[48, 58, 32], [32, 50, 22], [64, 48, 24]]) {
    const q = pg.createRadialGradient(cx, cy + 4, 2, cx, cy, rr);
    q.addColorStop(0, 'rgba(150,158,170,0.35)'); q.addColorStop(0.7, 'rgba(160,168,180,0.18)'); q.addColorStop(1, 'rgba(170,176,186,0)');
    pg.fillStyle = q; pg.beginPath(); pg.arc(cx, cy, rr, 0, TAU); pg.fill();
  }
  for (const [cx, cy, rr, al] of [[48, 52, 28, 0.6], [34, 44, 19, 0.55], [62, 42, 21, 0.55], [48, 32, 19, 0.6], [52, 48, 13, 0.5]]) {
    const q = pg.createRadialGradient(cx - rr * 0.3, cy - rr * 0.35, 1, cx, cy, rr);
    q.addColorStop(0, `rgba(255,255,255,${al})`); q.addColorStop(0.55, `rgba(232,235,240,${al * 0.7})`); q.addColorStop(1, 'rgba(200,205,214,0)');
    pg.fillStyle = q; pg.beginPath(); pg.arc(cx, cy, rr, 0, TAU); pg.fill();
  }
}

// co: {t, side, v, spin}
function drawCoin(g, co, x, y, asp, rot, shear, thick, alpha) {
  if (co.t >= TYPES.length) { drawJunk(g, co, x, y, asp, rot, shear, alpha); return; }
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


// the odd things, drawn directly (there are at most five of them)
// (x, y) = where it touches the surface for cap and marble, the centre for the flat ones
function drawJunk(g, o, x, y, asp, rot, shear, alpha) {
  const J = ALL[o.t], r = J.r, k = J.k;
  let a = Math.abs(asp); if (a < 0.06) a = 0.06; if (a > 1) a = 1;
  g.save();
  if (alpha !== undefined) g.globalAlpha *= alpha;
  g.translate(x, y); if (rot) g.rotate(rot);
  if (k === 'marble') {
    g.translate(0, -r * 0.75);
    const gr = g.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.08, 0, 0, r);
    gr.addColorStop(0, 'rgba(240,252,255,0.97)'); gr.addColorStop(0.45, 'rgba(130,205,235,0.92)'); gr.addColorStop(1, 'rgba(35,105,160,0.97)');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
    g.save(); g.beginPath(); g.arc(0, 0, r * 0.92, 0, TAU); g.clip(); g.rotate(o.spin || 0);
    g.lineCap = 'round'; g.lineWidth = r * 0.24;
    g.strokeStyle = 'rgba(255,140,60,0.85)'; g.beginPath(); g.moveTo(-r * 0.9, r * 0.2); g.bezierCurveTo(-r * 0.3, -r * 0.6, r * 0.3, r * 0.6, r * 0.9, -r * 0.2); g.stroke();
    g.strokeStyle = 'rgba(255,230,80,0.75)'; g.lineWidth = r * 0.14; g.beginPath(); g.moveTo(-r * 0.8, -r * 0.4); g.bezierCurveTo(-r * 0.2, r * 0.3, r * 0.2, -r * 0.5, r * 0.8, r * 0.3); g.stroke();
    g.restore();
    g.fillStyle = 'rgba(255,255,255,0.88)'; g.beginPath(); g.ellipse(-r * 0.36, -r * 0.42, r * 0.22, r * 0.13, -0.6, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(20,60,90,0.5)'; g.lineWidth = 1; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke();
  } else if (k === 'acorn') {
    g.rotate(o.stand ? 0 : (o.spin || 0));
    const bg = g.createLinearGradient(-r * 0.6, 0, r * 0.6, 0);
    bg.addColorStop(0, '#e6ad68'); bg.addColorStop(0.45, '#bb7631'); bg.addColorStop(1, '#6e3f17');
    g.fillStyle = bg;
    g.beginPath(); g.moveTo(-r * 0.62, -r * 0.2);
    g.bezierCurveTo(-r * 0.68, r * 0.55, -r * 0.22, r * 0.95, 0, r * 1.05);
    g.bezierCurveTo(r * 0.22, r * 0.95, r * 0.68, r * 0.55, r * 0.62, -r * 0.2);
    g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,240,210,0.45)'; g.beginPath(); g.ellipse(-r * 0.28, r * 0.22, r * 0.1, r * 0.34, 0.1, 0, TAU); g.fill();
    g.fillStyle = '#8a6a42';
    g.beginPath(); g.ellipse(0, -r * 0.26, r * 0.76, r * 0.44, 0, Math.PI, TAU);
    g.quadraticCurveTo(r * 0.4, -r * 0.08, 0, -r * 0.06); g.quadraticCurveTo(-r * 0.4, -r * 0.08, -r * 0.76, -r * 0.26);
    g.closePath(); g.fill();
    g.strokeStyle = 'rgba(60,40,20,0.5)'; g.lineWidth = 1;
    for (let i = -3; i <= 3; i++) { g.beginPath(); g.moveTo(i * r * 0.2 - r * 0.08, -r * 0.6); g.lineTo(i * r * 0.2 + r * 0.1, -r * 0.14); g.stroke(); }
    g.fillStyle = '#5b4026'; g.fillRect(-r * 0.06, -r * 0.9, r * 0.12, r * 0.24);
  } else if (k === 'cap') {
    const hh = 30 * Math.sqrt(Math.max(0, 1 - a * a));
    g.transform(1, shear || 0, 0, 1, 0, 0);
    g.beginPath(); g.moveTo(-r, -hh); g.lineTo(-r, 0); g.ellipse(0, 0, r, r * a, 0, Math.PI, 0, true); g.lineTo(r, -hh); g.closePath();
    g.fillStyle = hgrad(g, -r, r, [[0, '#1f4f9c'], [0.3, '#5c9cf2'], [0.55, '#3a78d6'], [1, '#183c7a']]); g.fill();
    g.lineWidth = 1.2;
    for (let i = 1; i < 18; i++) {
      const th = i / 18 * Math.PI, xx = -Math.cos(th) * r, yy = Math.sin(th) * r * a;
      g.strokeStyle = i % 2 ? 'rgba(255,255,255,0.22)' : 'rgba(0,20,60,0.25)';
      g.beginPath(); g.moveTo(xx, yy - hh + 2); g.lineTo(xx, yy - 1); g.stroke();
    }
    g.beginPath(); g.ellipse(0, -hh, r, r * a, 0, 0, TAU);
    g.fillStyle = vgrad(g, -hh - r * a, -hh + r * a, [[0, '#a6ccff'], [1, '#4a86e0']]); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.6)'; g.lineWidth = 1.5; g.beginPath(); g.ellipse(0, -hh, r * 0.78, r * 0.78 * a, 0, 0, TAU); g.stroke();
  } else {
    // flat discs: button, medal
    const thick = (k === 'button' ? 7 : 6.2) * Math.sqrt(Math.max(0, 1 - a * a));
    const edge = k === 'button' ? '#8f2620' : '#8a6514';
    if (thick > 0.4) for (let s2 = 3; s2 >= 1; s2--) { g.save(); g.transform(1, shear || 0, 0, a, 0, thick * s2 / 3); g.fillStyle = edge; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill(); g.restore(); }
    g.transform(1, shear || 0, 0, a, 0, 0); g.rotate(o.spin || 0);
    if (k === 'button') {
      const fg = g.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.05, 0, 0, r * 1.1);
      fg.addColorStop(0, '#ff9a8c'); fg.addColorStop(0.5, '#e2493d'); fg.addColorStop(1, '#a72a22');
      g.fillStyle = fg; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
      g.strokeStyle = 'rgba(120,20,15,0.6)'; g.lineWidth = r * 0.1; g.beginPath(); g.arc(0, 0, r * 0.78, 0, TAU); g.stroke();
      g.strokeStyle = 'rgba(255,200,190,0.55)'; g.lineWidth = r * 0.06; g.beginPath(); g.arc(0, 0, r * 0.9, 3.6, 5.2); g.stroke();
      g.fillStyle = '#5c1410';
      for (const hp of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { g.beginPath(); g.arc(hp[0] * r * 0.2, hp[1] * r * 0.2, r * 0.1, 0, TAU); g.fill(); }
    } else {
      const fg = g.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.05, 0, 0, r * 1.1);
      fg.addColorStop(0, '#fff6c0'); fg.addColorStop(0.5, '#e8bb44'); fg.addColorStop(1, '#9a7016');
      g.fillStyle = fg; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
      g.strokeStyle = '#b88a22'; g.lineWidth = r * 0.08; g.beginPath(); g.arc(0, 0, r * 0.86, 0, TAU); g.stroke();
      g.fillStyle = 'rgba(120,80,10,0.55)';
      for (let i = 0; i < 14; i++) { const aa = i / 14 * TAU; g.beginPath(); g.arc(Math.cos(aa) * r * 0.7, Math.sin(aa) * r * 0.7, r * 0.035, 0, TAU); g.fill(); }
      const st5 = (dx, dy, col) => {
        g.beginPath();
        for (let i = 0; i < 10; i++) { const aa = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.21 : r * 0.5; g.lineTo(dx + Math.cos(aa) * rr, dy + Math.sin(aa) * rr); }
        g.closePath(); g.fillStyle = col; g.fill();
      };
      st5(r * 0.03, r * 0.04, '#8a6514'); st5(0, 0, '#fff0a8');
    }
  }
  g.restore();
}

// ---------------------------------------------------------------- audio (Web Audio synthesis)
const AU = {
  ac: null, out: null, nb: null, motorG: null, motorO: null, slideG: null, lastMotor: -1, lastPitch: -1, lastSlide: -1,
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
  motor(level, pitch) {
    if (!this.ac || !this.motorG) return;
    pitch = pitch || 1;
    if (Math.abs(level - this.lastMotor) < 0.01 && Math.abs(pitch - this.lastPitch) < 0.01) return;
    this.lastMotor = level; this.lastPitch = pitch;
    const t = this.ac.currentTime;
    this.motorG.gain.setTargetAtTime(level * 0.11, t, 0.06);
    this.motorO[0].frequency.setTargetAtTime((22 + 26 * level) * pitch, t, 0.08);
    this.motorO[1].frequency.setTargetAtTime((44.5 + 52 * level) * pitch, t, 0.08);
    this.motorBP.frequency.setTargetAtTime((500 + 600 * level) * pitch, t, 0.08);
  },
  tone(f0, f1, dur, vol, type, delay) {
    if (!this.ok()) return;
    const ac = this.ac, t = ac.currentTime + 0.005 + (delay || 0);
    const o = ac.createOscillator(); o.type = type || 'sine';
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.out); o.start(t); o.stop(t + dur + 0.03);
  },
  nz(vol, f, q, dur, type, delay) { if (this.ok()) this.noiseHit(this.ac.currentTime + 0.003 + (delay || 0), vol, f, q, dur, type); },
  // small friendly sounds (all soft; nothing scary)
  plastic(vol, delay) { vol = vol || 1; this.tone(1250, 760, 0.07, 0.25 * vol, 'triangle', delay); this.nz(0.12 * vol, 2600, 1.2, 0.03, 'bandpass', delay); },
  glass(vol, delay) { vol = vol || 1; this.tone(4800, 4700, 0.22, 0.1 * vol, 'sine', delay); this.tone(7300, 7200, 0.12, 0.05 * vol, 'sine', delay); },
  wood(vol, delay) { vol = vol || 1; this.tone(520, 430, 0.08, 0.3 * vol, 'sine', delay); this.nz(0.15 * vol, 900, 1, 0.04, 'bandpass', delay); },
  roll() { this.nz(0.05, 4200, 5, 0.02, 'bandpass'); },
  bonk() { this.wood(0.9); this.plastic(0.6, 0.03); },
  pop() { this.tone(340, 980, 0.11, 0.3, 'sine'); this.nz(0.12, 1500, 0.8, 0.05, 'bandpass'); },
  boing() { this.tone(240, 640, 0.16, 0.2, 'sine'); this.tone(640, 320, 0.22, 0.16, 'sine', 0.15); },
  hop() { this.tone(520, 1250, 0.11, 0.15, 'sine'); },
  hic() { this.tone(320, 720, 0.09, 0.2, 'triangle'); this.tone(360, 800, 0.08, 0.14, 'triangle', 0.14); },
  knock() { this.tone(760, 640, 0.07, 0.38, 'sine'); this.tone(1580, 1450, 0.035, 0.1, 'sine'); this.nz(0.2, 600, 0.8, 0.05, 'lowpass'); },
  hollow() { this.tone(620, 590, 0.16, 0.3, 'sine'); this.tone(1240, 1200, 0.06, 0.08, 'sine'); },
  puff() { this.nz(0.14, 650, 0.6, 0.35, 'lowpass'); },
  puffPop() { this.nz(0.1, 900, 0.7, 0.12, 'lowpass'); this.bell(2637, 0.05, 0.35, 0.03); },
  whoosh() { this.nz(0.14, 1400, 0.7, 0.45, 'bandpass'); },
  clunk() { this.nz(0.26, 300, 0.8, 0.12, 'lowpass'); this.tone(200, 140, 0.16, 0.14, 'triangle'); },
  pshu() { this.nz(0.09, 2400, 0.5, 0.7, 'highpass'); },
  arcade(delay) { [1046.5, 1318.5, 1568, 2093].forEach((f, i) => this.tone(f, f, 0.07, 0.05, 'square', (delay || 0) + i * 0.065)); },
  pyoko(delay) { this.tone(660, 990, 0.1, 0.12, 'triangle', delay); this.tone(990, 1320, 0.08, 0.08, 'triangle', (delay || 0) + 0.09); },
  tin() { this.tone(2600, 2500, 0.12, 0.08, 'sine'); this.nz(0.08, 4000, 2, 0.03, 'bandpass'); },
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
const JAM_N = 32;          // this many things in the bowl and the disc cannot turn
const JAM_FLOW = 22;       // ...or this many dropped in within 2 seconds
const CLEAR_N = 18;        // take things out until the bowl holds this many, then it can turn again
const BOWL_CAP = 46;       // past this the heap is full and new coins bounce off onto the table
const AH = 2;              // the acorn wedges itself into this hole
const SWITCH = { x: 390, y: 450 }, DIAL = { x: 552, y: 536 }, GRILLE = { x: 530, y: 450 };
const DIAL_ANG = [-1.75, -0.6, 0.6, 1.75];
const SPEED_COL = ['#7cc8ff', '#7be08a', '#ffd34d', '#ff8a4d'];
// speed dial: 0 slow (turtle) / 1 normal / 2 fast (rabbit) / 3 turbo (long press, too much)
const SPD = [
  { w: 1.35, v0: 190, acc: 330, vmax: 300, skip: 0, fly: 0, jx: 0.25, gap: 34, exitT: 0.22, pitch: 0.75 },
  { w: 2.4, v0: 300, acc: 650, vmax: 600, skip: 0, fly: 0, jx: 1.1, gap: 26, exitT: 0.13, pitch: 1 },
  { w: 3.6, v0: 420, acc: 1000, vmax: 860, skip: 0.05, fly: 0, jx: 2.6, gap: 22, exitT: 0.1, pitch: 1.22 },
  { w: 5.4, v0: 560, acc: 1500, vmax: 1200, skip: 0.32, fly: 0.55, jx: 4.0, gap: 18, exitT: 0.08, pitch: 1.5 },
];
// sticker board: everything that can happen, kept between visits
const FOUND_KEYS = ['button', 'cap', 'marble', 'acorn', 'medal', 'pour', 'rev', 'hiccup',
  'knock', 'scatter', 'over', 'jam', 'fix', 'fixgood', 'smoke', 'turbo',
  'slow', 'fast', 'wrong', 'end1', 'end2', 'end3', 'endjunk', 'rainbow'];
const SAVE_KEY = 'f78.found.v1';
function loadFound() {
  try {
    const a = JSON.parse(localStorage.getItem(SAVE_KEY) || '[]');
    return new Set(Array.isArray(a) ? a.filter((k) => FOUND_KEYS.indexOf(k) >= 0) : []);
  } catch (e) { return new Set(); }
}
function saveFound() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(Array.from(G.found))); } catch (e) { /* private mode */ } }

const G = {
  t: 0, phase: 'play', sw: false, swTouched: false, running: false, motor: 0, discA: 0, spd: 1, dialA: DIAL_ANG[1],
  pile: [], bowl: [], flying: [], track: [], falling: [], stacks: TYPES.map(() => []), stackH: TYPES.map(() => 0),
  scatter: [], puffs: [], items: [], inflow: [],
  exiting: null, firstBowlT: -1, lastUser: -1, lastGhost: -99, ghostOn: false, runT: 0,
  finishT: 0, glowT: 0, lit: TYPES.map(() => -1), fx: [], ripples: [], fade: 0, fadeDir: 0, pileDirty: true,
  sweep: -1, btnT: -1, tubeFirst: TYPES.map(() => false), pops: [], hintCycle: -1, ping: TYPES.map(() => -9),
  jam: null, heat: 0, over: false, rev: false, revAcc: 0, acorn: null, hicT: -9, swPress: -9, gateBonk: -9,
  tilt: 0, tiltV: 0, shake: 0, swTaps: [], dialTaps: [], knocks: [], lastPileTap: -9, puffAcc: 0, lastRoll: 0,
  result: null, found: null, newFound: [], boardDirty: true, partyT: 0, trackBump: -9, overT: -9,
};
G.found = loadFound();

function resetItems() {
  G.items = JUNK.map((J, j) => ({ t: J.i, home: true, slot: j, spin: J.k === 'acorn' ? -1.25 : rnd(0, TAU) }));
}

const OVL = 0.8;  // fraction of (r1+r2) under which two pile coins touch
function overlaps(c, d) {
  const lim = (ALL[c.t].r + ALL[d.t].r) * OVL;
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
function pileHeightAt(x, y, t) {
  let h = 0; const o = { t, x, y };
  for (const d of G.pile) if (overlaps(o, d)) h = Math.max(h, d.hT + T0 * 0.85);
  return Math.min(h, LAY.pile.hm);
}
// a coin coming home to the heap lands on top of whatever is under it
function addToPile(c, spot) {
  const P = LAY.pile;
  const o = { t: c.t, side: c.side || 0, v: c.v || 0, spin: c.spin || 0, nx: spot.nx, ny: spot.ny, rot: rnd(-0.42, 0.42) };
  o.x = o.nx * P.sx; o.y = o.ny * P.sy;
  o.h = pileHeightAt(o.x, o.y, o.t); o.hT = o.h; o.hh = o.h / P.hm;
  o.asp = o.h > 0 ? rnd(0.34, 0.7) : rnd(0.42, 0.58);
  G.pile.push(o);
  G.pileDirty = true;
}

function resetGame() {
  G.phase = 'play'; G.sw = false; G.swTouched = false; G.running = false; G.rev = false; G.runT = 0;
  G.pile = genPile(); G.bowl = []; G.flying = []; G.track = []; G.falling = []; G.scatter = []; G.puffs = []; G.inflow = [];
  G.stacks = TYPES.map(() => []); G.stackH = TYPES.map(() => 0); G.exiting = null; G.firstBowlT = -1;
  G.lit = TYPES.map(() => -1); G.fx = []; G.pops = [];
  G.tubeFirst = TYPES.map(() => false); G.btnT = -1; G.sweep = -1; G.ping = TYPES.map(() => -9);
  G.lastUser = G.t; G.lastGhost = -99; G.ghostOn = false;
  G.jam = null; G.heat = 0; G.over = false; G.acorn = null; G.spd = 1; G.result = null;
  G.tilt = 0; G.tiltV = 0; G.shake = 0; G.swTaps = []; G.dialTaps = []; G.knocks = [];
  resetItems();
  G.pileDirty = true;
  if (L.stack) renderStacksAll();
}
// ---------------------------------------------------------------- layers
const L = { stack: null, track: null, glass: null, bowlGlass: null, pile: null, board: null };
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
  if (Ly.space === 'm' && MT.on) {
    // the machine is rocking: draw the layer with the same tilt
    ctx.save(); setM(ctx); ctx.drawImage(Ly.c, Ly.x0, Ly.y0, Ly.c.width / sd, Ly.c.height / sd); ctx.restore();
    return;
  }
  const offX = Ly.space === 'm' ? LAY.mx : 0, offY = Ly.space === 'm' ? LAY.my : 0;
  const dx = Math.round((Ly.x0 + offX) * sd + ox * dpr), dy = Math.round((Ly.y0 + offY) * sd + oy * dpr);
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(Ly.c, dx, dy);
  ctx.restore();
}

function buildLayers() {
  Object.keys(L).forEach((k) => { if (L[k]) freeCanvas(L[k].c); L[k] = null; });
  // room: its own DOM canvas, composited by the browser (no per-frame blit)
  const r = ctxRoom;
  r.setTransform(1, 0, 0, 1, 0, 0);
  r.fillStyle = '#2a221c'; r.fillRect(0, 0, cvRoom.width, cvRoom.height);
  r.setTransform(sd, 0, 0, sd, ox * dpr, oy * dpr);
  drawRoom(r);
  r.setTransform(1, 0, 0, 1, 0, 0);
  // machine body: another DOM canvas, so it can rock with a cheap CSS transform
  const g = ctxBg;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, cvBg.width, cvBg.height);
  g.setTransform(sd, 0, 0, sd, ox * dpr, oy * dpr);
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
  L.board = mkLayer(LAY.board.x - 10, LAY.board.y - 10, BW + 24, BH + 24, 's');
  G.boardDirty = true;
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
  const npw = 496 - (Hh.x0 + 34);
  rrect(g, Hh.x0 + 34, 506, npw, 64, 8);
  g.fillStyle = vgrad(g, 506, 570, [[0, '#d9dcdf'], [0.5, '#b4b8bd'], [1, '#c8ccd0']]); g.fill();
  g.save(); g.clip();
  for (let i = 0; i < 30; i++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.06)'; g.fillRect(Hh.x0 + 34, 506 + Math.random() * 64, npw, 0.6); }
  g.restore();
  g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 1; rrect(g, Hh.x0 + 34, 506, npw, 64, 8); g.stroke();
  // speed dial: dark bezel, four coloured marks (slow -> turbo), a turtle and a rabbit
  g.fillStyle = 'rgba(0,0,0,0.18)'; g.beginPath(); g.arc(DIAL.x + 1, DIAL.y + 2, 26, 0, TAU); g.fill();
  g.fillStyle = vgrad(g, DIAL.y - 25, DIAL.y + 25, [[0, '#4a4744'], [1, '#6a6660']]); g.beginPath(); g.arc(DIAL.x, DIAL.y, 25, 0, TAU); g.fill();
  g.fillStyle = '#2d2b29'; g.beginPath(); g.arc(DIAL.x, DIAL.y, 21, 0, TAU); g.fill();
  DIAL_ANG.forEach((a, i) => {
    const x = DIAL.x + Math.sin(a) * 31, y = DIAL.y - Math.cos(a) * 31;
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.beginPath(); g.arc(x + 0.6, y + 0.8, 3.4 + i * 0.4, 0, TAU); g.fill();
    g.fillStyle = mix(SPEED_COL[i], '#888888', 0.45); g.beginPath(); g.arc(x, y, 3.4 + i * 0.4, 0, TAU); g.fill();
  });
  drawIcon(g, 'slow', DIAL.x - 40, DIAL.y + 30, 8.5);
  drawIcon(g, 'fast', DIAL.x + 41, DIAL.y + 29, 8.5);
  // nameplate: arrow of growing circles (small -> big), suggests sorting by size
  for (let i = 0; i < 4; i++) {
    const cx = Hh.x0 + 56 + i * 26, r = 6 + i * 2;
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
// each stack entry remembers its own height (e.y = top face); odd things are thicker or thinner than coins
function drawStackEntry(i, e) {
  const J = ALL[e.t];
  if (J.k === 'marble') drawJunk(L.stack.g, e, HX[i], e.y + J.sth, 1, 0, 0);
  else drawCoin(L.stack.g, e, HX[i] + e.jx, e.y, A, 0, 0, TH);
}
function renderStacksAll() {
  clearLayer(L.stack);
  for (let i = 0; i < TYPES.length; i++) for (const e of G.stacks[i]) drawStackEntry(i, e);
}
function redrawTube(i) {
  const g = L.stack.g, T = TYPES[i], x0 = HX[i] - T.ro - 5, w = (T.ro + 5) * 2;
  g.save(); g.beginPath(); g.rect(x0, L.stack.y0, w, 400); g.clip();
  g.clearRect(x0, L.stack.y0, w, 400);
  for (const e of G.stacks[i]) drawStackEntry(i, e);
  g.restore();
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


// ---------------------------------------------------------------- small helpers
const mToS = (x, y) => ({ x: x + LAY.mx, y: y + LAY.my });
function bowlXY(r, a, h) { return [MC.bowl.cx + r * Math.cos(a), MC.bowl.cy + r * Math.sin(a) * A - h]; }
const BOWL_MAXR = (T) => Math.max(6, MC.bowl.R - T.r - 8);
function layerOf(i) { return Math.floor(i / 8); }
function trackY(x, r) { return yb(x) + r * A + 2; }
function nextHole(J, from) {
  if (J.k === 'acorn' || J.k === 'cap') return 6;
  for (let j = from; j < 6; j++) if (J.r < TYPES[j].rh) return j;
  return 6;
}
// where each odd thing rests on the little dish: button, cap, marble, acorn, medal
const DISH_SLOTS = [[40, 18], [-58, -2], [-20, 18], [74, -6], [12, -14]];
function dishSlot(j) { const D = LAY.dish, o = DISH_SLOTS[j]; return { x: D.x + o[0], y: D.y + o[1] }; }
function pickZone() {
  const Z = LAY.scat; let tot = 0;
  Z.forEach((z) => { tot += (z.x1 - z.x0) * (z.y1 - z.y0); });
  let r = Math.random() * tot;
  for (const z of Z) { r -= (z.x1 - z.x0) * (z.y1 - z.y0); if (r <= 0) return z; }
  return Z[0];
}
function hitSound(ti, vol, pm, delay) {
  const J = ALL[ti];
  if (!J.junk) { AU.clink(ti, vol, pm, delay); return; }
  if (J.k === 'button' || J.k === 'cap') AU.plastic(vol * 1.6, delay);
  else if (J.k === 'marble') AU.glass(vol * 2, delay);
  else if (J.k === 'acorn') AU.wood(vol * 1.5, delay);
  else AU.clink(3, vol, 0.8, delay);
}

// ---------------------------------------------------------------- discoveries (sticker board, saved)
const BW = 8 * 34 + 16, BH = 3 * 34 + 16;
function slotPos(i) { const B = LAY.board; return { x: B.x + 25 + (i % 8) * 34, y: B.y + 25 + ((i / 8) | 0) * 34 }; }
function found(k) {
  if (G.found.has(k)) return;
  G.found.add(k); saveFound();
  G.newFound.push({ k, t: G.t });
  G.boardDirty = true;
  AU.bell(2093, 0.09, 0.5, 0.1); AU.bell(2637, 0.09, 0.7, 0.2);
}

// ---------------------------------------------------------------- flights (everything that moves through the air)
function bowlSpot(J) {
  let n = G.bowl.length;
  for (const f of G.flying) if (f.dest === 'bowl') n++;
  const layer = layerOf(n);
  const rmax = BOWL_MAXR(J) * (1 - Math.min(layer, 5) * 0.12);
  return { r: Math.sqrt(Math.random()) * rmax, a: rnd(0, TAU), h: Math.min(layer, 7) * 5.5 };
}
function launch(c, sx, sy, dest, o) {
  o = o || {};
  const J = ALL[c.t];
  const f = {
    c, tt: -(o.delay || 0), T: o.T || rnd(0.62, 0.78), sx, sy, dest, wait: o.wait || null,
    phi0: o.phi0 !== undefined ? o.phi0 : Math.acos(A), w: rnd(11, 16) * (Math.random() < 0.5 ? -1 : 1),
    rot0: o.rot0 || 0, spinW: rnd(-6, 6), endAsp: A, endRot: 0,
  };
  let ex, ey, arc = o.arc;
  if (dest === 'bowl') {
    const sp = bowlSpot(J); f.spot = sp;
    const b = bowlXY(sp.r, sp.a, sp.h + 6); ex = b[0] + LAY.mx; ey = b[1] + LAY.my;
    if (arc === undefined) arc = rnd(230, 290);
    f.cx = ex + rnd(-40, 5); f.cy = ey - arc;
  } else {
    if (dest === 'pile') {
      const P = LAY.pile, a = rnd(0, TAU), rr = Math.sqrt(Math.random()) * 0.78;
      f.spot = { nx: Math.cos(a) * rr, ny: Math.sin(a) * rr };
      const h = pileHeightAt(f.spot.nx * P.sx, f.spot.ny * P.sy, c.t);
      ex = P.cx + f.spot.nx * P.sx; ey = P.cy + f.spot.ny * P.sy - h;
      f.endAsp = rnd(0.42, 0.58); f.endRot = rnd(-0.4, 0.4);
    } else if (dest === 'table') {
      const z = pickZone(); ex = rnd(z.x0, z.x1); ey = rnd(z.y0, z.y1);
      f.endAsp = rnd(0.42, 0.56); f.endRot = rnd(-0.5, 0.5);
    } else { // dish
      const s2 = dishSlot(c.t - TYPES.length); ex = s2.x; ey = s2.y; f.endAsp = 0.5;
    }
    if (arc === undefined) arc = rnd(120, 180);
    f.cx = (sx + ex) / 2 + rnd(-20, 20); f.cy = Math.min(sy, ey) - arc;
  }
  f.ex = ex; f.ey = ey;
  G.flying.push(f);
  return f;
}
function flyPos(f, u) {
  const a = (1 - u) * (1 - u), b = 2 * u * (1 - u), c = u * u;
  return [a * f.sx + b * f.cx + c * f.ex, a * f.sy + b * f.cy + c * f.ey];
}
function land(f) {
  const c = f.c, J = ALL[c.t], t = G.t;
  if (f.dest === 'bowl') {
    if (G.bowl.length >= BOWL_CAP) {
      // the heap is full: it bounces off the top and spills onto the table
      found('over'); hitSound(c.t, 0.4, 1.1);
      launch(c, f.ex, f.ey - 10, 'table', { T: 0.6, arc: rnd(60, 110) });
      return;
    }
    G.bowl.push({ t: c.t, side: c.side || 0, v: c.v || 0, spin: (c.spin || 0) + f.spinW * f.T, r: f.spot.r, a: f.spot.a, h: f.spot.h + 6, jit: rnd(0, TAU), bonk: 0, hz: 0, vz: 0 });
    G.inflow.push(t);
    if (G.firstBowlT < 0) G.firstBowlT = t;
    hitSound(c.t, 0.42, 0.97); AU.thud(0.5);
  } else if (f.dest === 'pile') {
    addToPile(c, f.spot); AU.clink(c.t, 0.22, 0.95);
  } else if (f.dest === 'table') {
    hitSound(c.t, 0.35, 1);
    if (J.junk) { launch(c, f.ex, f.ey, 'dish', { T: 0.7, arc: rnd(30, 60) }); return; }
    G.scatter.push({ c: { t: c.t, side: c.side || 0, v: c.v || 0, spin: c.spin || 0 }, x: f.ex, y: f.ey, rot: f.endRot, asp: f.endAsp, t0: t });
    G.scatter.sort((p, q) => p.y - q.y);
    found('scatter');
  } else if (f.dest === 'dish') {
    const it = G.items[c.t - TYPES.length]; it.home = true; it.spin = J.k === 'acorn' ? -1.25 : (c.spin || 0);
    hitSound(c.t, 0.3, 1);
  }
}

// ---------------------------------------------------------------- actions
const BOWL_HINT = () => mToS(MC.bowl.cx, MC.bowl.cy - 30);
function grab(p, ghost, mode) {
  if (!G.pile.length) return;
  mode = mode || 'tap';
  const P = LAY.pile;
  const n = Math.min(G.pile.length, mode === 'hand' ? 12 : mode === 'rapid' ? 4 : 5);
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
  chosen.forEach((c, j) => {
    const sx = P.cx + c.x, sy = P.cy + c.y - c.h;
    const base = { delay: j * (mode === 'hand' ? 0.075 : 0.055), wait: { asp: c.asp, rot: c.rot, th: T0 * Math.sqrt(1 - c.asp * c.asp) }, phi0: Math.acos(clamp(c.asp, -1, 1)), rot0: c.rot };
    // tapping too fast: thrown too hard, some miss the hopper and land on the table
    if (mode === 'rapid' && Math.random() < 0.42) launch(c, sx, sy, 'table', Object.assign(base, { T: rnd(0.5, 0.62), arc: rnd(170, 240) }));
    else launch(c, sx, sy, 'bowl', Object.assign(base, { T: mode === 'rapid' ? rnd(0.46, 0.56) : rnd(0.62, 0.78) }));
  });
  // rattle of coins being scooped
  for (let j = 0; j < (mode === 'hand' ? 6 : 3); j++) AU.clink(pick(chosen).t, 0.18, rnd(0.9, 1.1), j * 0.035);
  if (!ghost) G.ripples.push({ x: p.x, y: p.y, t: 0 });
}
function toggleSwitch(ghost) {
  G.sw = !G.sw; G.swTouched = true; G.swPress = G.t;
  AU.click();
  if (G.sw) { G.sweep = 0; G.runT = 0; }
  if (ghost) return;
  // flicking it on and off quickly makes the machine hiccup
  const t = G.t;
  G.swTaps = G.swTaps.filter((x) => t - x < 1.4); G.swTaps.push(t);
  if (G.swTaps.length >= 3) hiccup();
}
function hiccup() {
  G.hicT = G.t; found('hiccup'); AU.hic();
  for (const c of G.bowl) c.vz = rnd(120, 230);
  if (G.bowl.length && Math.random() < 0.45) ejectBowl(1, true);
}
function setSpeed(s) {
  if (G.over && s === 3) s = 1;          // too hot to go faster
  G.spd = s;
  AU.tick(); AU.tone(500 + s * 180, 520 + s * 190, 0.05, 0.1, 'triangle');
  if (s === 3) { found('turbo'); AU.tone(300, 900, 0.45, 0.08, 'triangle', 0.05); }
}
function tapDial() {
  const t = G.t;
  G.dialTaps = G.dialTaps.filter((x) => t - x < 1.6); G.dialTaps.push(t);
  // spinning the dial round and round: turbo
  if (G.dialTaps.length >= 5) { G.dialTaps = []; setSpeed(3); return; }
  setSpeed(G.spd >= 2 ? 0 : G.spd + 1);
}
function startReverse() {
  G.rev = true; G.revAcc = 0; found('rev');
  AU.tone(520, 200, 0.5, 0.1, 'triangle');
  if (G.jam) {
    G.jam.off = true;
    // turning backwards pulls the wedged coin back into the bowl
    const s2 = G.jam.stuck;
    if (s2) { G.jam.stuck = null; s2.a = 0.5; s2.h = 6; s2.hz = 0; s2.vz = 120; G.bowl.push(s2); }
  }
}
function ejectBowl(n, toTable) {
  for (let k = 0; k < n && G.bowl.length; k++) {
    const idx = G.bowl.length - 1 - ((Math.random() * Math.min(8, G.bowl.length)) | 0);
    const c = G.bowl.splice(idx, 1)[0];
    const [x, y] = bowlXY(c.r, c.a, c.h);
    const dest = ALL[c.t].junk ? 'dish' : toTable ? 'table' : 'pile';
    launch(c, x + LAY.mx, y + LAY.my, dest, { delay: k * 0.05, T: rnd(0.6, 0.8), arc: rnd(110, 170) });
  }
}
function tapBowl() {
  if (!G.bowl.length && !(G.jam && G.jam.stuck)) {
    AU.knock(); G.discA += 0.15; G.ripples.push(Object.assign(BOWL_HINT(), { t: 0 }));
    return;
  }
  // a wedged bottle cap comes out first
  if (G.jam && G.jam.stuck && ALL[G.jam.stuck.t].junk) {
    const s2 = G.jam.stuck; G.jam.stuck = null;
    const p = mToS(EXIT_X - 10, trackY(EXIT_X, ALL[s2.t].r) - 10);
    launch(s2, p.x, p.y, 'dish', { T: 0.8, arc: 200 });
    AU.pop();
    return;
  }
  // take a handful out of the top (odd things first); coins go back to the heap
  const picks = [];
  for (let i = G.bowl.length - 1; i >= 0 && picks.length < 4; i--) if (ALL[G.bowl[i].t].junk) picks.push(i);
  for (let i = G.bowl.length - 1; i >= 0 && picks.length < 4; i--) if (!ALL[G.bowl[i].t].junk) picks.push(i);
  picks.sort((a, b) => b - a);
  picks.forEach((idx, j) => {
    const c = G.bowl.splice(idx, 1)[0];
    const [x, y] = bowlXY(c.r, c.a, c.h);
    launch(c, x + LAY.mx, y + LAY.my, ALL[c.t].junk ? 'dish' : 'pile', { delay: j * 0.06, T: rnd(0.6, 0.75), arc: rnd(120, 170) });
  });
  AU.hop();
}
function knock(x) {
  const t = G.t;
  G.knocks = G.knocks.filter((k) => t - k < 1.2); G.knocks.push(t);
  const dir = x < (MC.housing.x0 + MC.plinth.x1) / 2 ? -1 : 1;
  G.tiltV += dir * (0.1 + 0.05 * Math.min(G.knocks.length, 5));
  AU.knock();
  for (const c of G.bowl) if (Math.random() < 0.6) c.vz = rnd(40, 90);
  if (G.knocks.length >= 4) {
    // knocked too much: the machine rocks and something hops out
    found('knock');
    if (G.bowl.length && Math.random() < 0.6) ejectBowl(1, true);
  }
  if (G.jam && G.bowl.length) ejectBowl(Math.random() < 0.5 ? 2 : 1, true);
}
function tapTrack(q) {
  AU.tin();
  if (G.acorn && Math.abs(q.x - HX[AH]) < 90) { freeAcorn(); return; }
  // the rail jumps: coins in the air fly over their hole
  for (const k of G.track) if (k.hz <= 0) k.vz = rnd(260, 330);
  G.trackBump = G.t;
}
function freeAcorn() {
  const a = G.acorn; if (!a) return;
  G.acorn = null;
  const p = mToS(HX[AH], HY[AH] - 16);
  a.c.stand = false;
  launch(a.c, p.x, p.y, 'dish', { T: 0.85, arc: 240 });
  AU.pop();
  for (let k = 0; k < 6; k++) G.fx.push({ x: HX[AH] + rnd(-20, 20), y: HY[AH] - rnd(0, 30), t: 0, life: rnd(0.4, 0.8), s: rnd(5, 9), kind: 'star', vy: rnd(-30, -10), col: '#ffe9a8' });
}
function pourTube(i) {
  const st = G.stacks[i];
  if (!st.length) { AU.hollow(); G.ripples.push(Object.assign(mToS(HX[i], (TTOP[i] + YB[i]) / 2), { t: 0 })); return; }
  const n = st.length;
  for (let k = n - 1; k >= 0; k--) {
    const e = st[k], J = ALL[e.t];
    const c = { t: e.t, side: e.side, v: e.v, spin: e.spin };
    const yy = J.k === 'marble' ? e.y + J.sth : e.y;
    launch(c, HX[i] + e.jx + LAY.mx, yy + LAY.my, J.junk ? 'dish' : 'bowl',
      { delay: (n - 1 - k) * 0.045, T: rnd(0.55, 0.7), arc: rnd(200, 260), wait: { asp: A, rot: 0, th: TH, layer: 'tube' } });
  }
  G.stacks[i] = []; G.stackH[i] = 0;
  redrawTube(i);
  AU.whoosh(); found('pour');
  for (let k = 0; k < 6; k++) G.fx.push({ x: HX[i] + rnd(-14, 14), y: TTOP[i] + rnd(-10, 10), t: 0, life: rnd(0.4, 0.8), s: rnd(5, 9), kind: 'star', vy: rnd(-40, -10), col: TYPES[i].glow });
}
function throwItem(j) {
  const it = G.items[j]; if (!it || !it.home) return;
  it.home = false;
  const s2 = dishSlot(j);
  launch({ t: it.t, side: 0, v: 0, spin: it.spin }, s2.x, s2.y, 'bowl', { T: 0.75, phi0: Math.acos(0.5) });
  hitSound(it.t, 0.3, 1.1);
}
function pickScatter(i) {
  const s0 = G.scatter[i]; if (!s0) return;
  const near = G.scatter.filter((s2) => Math.hypot(s2.x - s0.x, s2.y - s0.y) < 46).slice(0, 3);
  G.scatter = G.scatter.filter((s2) => near.indexOf(s2) < 0);
  near.forEach((s2, j) => launch(s2.c, s2.x, s2.y, 'bowl', {
    delay: j * 0.06, wait: { asp: s2.asp, rot: s2.rot, th: T0 * Math.sqrt(1 - s2.asp * s2.asp) }, phi0: Math.acos(s2.asp), rot0: s2.rot,
  }));
  AU.clink(s0.c.t, 0.3, 1);
}
function spawnPuff(big) {
  if (G.puffs.length > 10) return;
  const p = mToS(GRILLE.x + rnd(-44, 44), GRILLE.y - 8);
  G.puffs.push({ x: p.x, y: p.y, r: rnd(14, 20) * (big ? 1.3 : 1), t: 0, life: rnd(3.4, 4.4), vx: rnd(-9, 9), vy: rnd(-26, -15) });
  AU.puff();
}
function popPuff(i) {
  const u = G.puffs[i]; if (!u) return;
  G.puffs.splice(i, 1);
  G.heat = Math.max(0, G.heat - 0.12);
  AU.puffPop();
  for (let k = 0; k < 7; k++) {
    const a = rnd(0, TAU);
    G.fx.push({ x: u.x - LAY.mx + Math.cos(a) * u.r * 0.6, y: u.y - LAY.my + Math.sin(a) * u.r * 0.6, t: 0, life: rnd(0.35, 0.7), s: rnd(4, 8), kind: 'star', vx: Math.cos(a) * 40, vy: Math.sin(a) * 40 - 10, col: '#ffffff' });
  }
}
function startJam(cause, stuck) {
  if (!stuck) {
    if (G.exiting) { stuck = G.exiting.c; G.exiting = null; }
    else if (G.bowl.length) {
      let bi = 0, best = 1e9;
      for (let i = 0; i < Math.min(G.bowl.length, 8); i++) {
        const da = ((G.bowl[i].a % TAU) + TAU) % TAU, d = Math.min(da, TAU - da);
        if (d < best) { best = d; bi = i; }
      }
      stuck = G.bowl.splice(bi, 1)[0];
    }
  }
  G.jam = { t: G.t, cause, stuck: stuck || null, off: false };
  AU.clunk(); spawnPuff(true);
  G.shake = Math.max(G.shake, 1.6);
  found('jam');
}
function canClear() {
  const j = G.jam;
  if (!j || G.rev) return false;
  if (j.stuck && ALL[j.stuck.t].junk) return false;
  return G.bowl.length <= (j.cause === 'cap' ? JAM_N - 8 : CLEAR_N);
}
function unjam() {
  const j = G.jam; G.jam = null;
  G.runT = 0;
  if (j.stuck) {
    const R = ALL[j.stuck.t].r;
    G.exiting = { c: j.stuck, x0: EXIT_X - 6, y0: trackY(EXIT_X, R) - 4, tt: 0, T: 0.06 };
  }
  AU.pop();
  for (let k = 0; k < 8; k++) G.fx.push({ x: EXIT_X + rnd(-14, 14), y: 300 + rnd(-24, 10), t: 0, life: rnd(0.4, 0.9), s: rnd(5, 10), kind: 'star', vy: rnd(-30, -8), col: '#fff3c0' });
  found('fix');
  if (j.off) {
    // switched off, emptied, switched on again: the careful way. a little tune.
    found('fixgood');
    [0, 2, 4, 5].forEach((n, i) => AU.bell(NOTES[n], 0.16, 0.9, i * 0.11));
    for (let k = 0; k < 14; k++) {
      const a = rnd(0, TAU);
      G.fx.push({ x: MC.bowl.cx + Math.cos(a) * MC.bowl.R, y: MC.bowl.cy - 30 + Math.sin(a) * MC.bowl.R * A, t: 0, life: rnd(0.6, 1.1), s: rnd(6, 11), kind: 'star', vy: rnd(-30, -10), col: '#d8ffd8' });
    }
  } else {
    // forced loose while the motor was straining: a couple of coins splash out
    ejectBowl(2, true);
  }
}
function finish() {
  G.phase = 'finish'; G.finishT = G.t; G.sw = false;
  let wrong = 0, junk = 0, slow = 0, coins = 0;
  G.stacks.forEach((st, i) => st.forEach((e) => {
    if (ALL[e.t].junk) junk++;
    else { coins++; if (e.t !== i) wrong++; if (e.q === 0) slow++; }
  }));
  const grade = wrong === 0 ? 3 : wrong <= 6 ? 2 : 1;
  G.result = { wrong, junk, grade, rainbow: grade === 3 && slow >= coins * 0.7, starT: [-1, -1, -1], done: false, rbT: -1 };
}

// what would help right now (for the pointing hand and the helping ghost hand)
function nextAction() {
  if (G.phase !== 'play') return null;
  if (G.jam && !G.rev) {
    if (canClear() && !G.sw) return { k: 'switch', p: mToS(SWITCH.x, SWITCH.y) };
    return { k: 'bowl', p: BOWL_HINT() };
  }
  if (G.over && G.puffs.length) { const i = G.puffs.length - 1; return { k: 'puff', i, p: { x: G.puffs[i].x, y: G.puffs[i].y } }; }
  if (G.acorn) return { k: 'acorn', p: mToS(HX[AH], HY[AH] - 14) };
  if (!G.sw && !G.over && G.bowl.length) return { k: 'switch', p: mToS(SWITCH.x, SWITCH.y) };
  if (G.pile.length) return { k: 'pile', p: hintPoint() };
  if (G.scatter.length) { const s2 = G.scatter[0]; return { k: 'scatter', i: 0, p: { x: s2.x, y: s2.y } }; }
  if (!G.sw && !G.over && (G.track.length || G.flying.length)) return { k: 'switch', p: mToS(SWITCH.x, SWITCH.y) };
  return null;
}
function doGhost(a) {
  G.ghostOn = true; G.lastGhost = G.t;
  G.ripples.push({ x: a.p.x, y: a.p.y, t: 0, soft: true });
  if (a.k === 'switch') { if (!G.sw) toggleSwitch(true); }
  else if (a.k === 'bowl') tapBowl();
  else if (a.k === 'puff') popPuff(a.i);
  else if (a.k === 'acorn') freeAcorn();
  else if (a.k === 'pile') grab(a.p, true, 'tap');
  else if (a.k === 'scatter') pickScatter(a.i);
}
function hintPoint() { const P = LAY.pile; return { x: P.cx + 12, y: P.cy - P.hm * 0.55 }; }

// ---------------------------------------------------------------- input
const press = { on: false, id: -1, k: null, i: -1, x0: 0, t0: 0, x: 0, y: 0, fired: false, acc: 0 };
function hitTest(p) {
  for (let i = G.puffs.length - 1; i >= 0; i--) { const u = G.puffs[i]; if (Math.hypot(p.x - u.x, p.y - u.y) < u.r + 26) return { k: 'puff', i }; }
  const q = { x: p.x - LAY.mx, y: p.y - LAY.my };
  if (Math.hypot(q.x - SWITCH.x, q.y - SWITCH.y) < 36) return { k: 'switch' };
  if (Math.hypot(q.x - DIAL.x, q.y - DIAL.y) < 42) return { k: 'dial' };
  if (G.acorn && Math.hypot(q.x - HX[AH], q.y - (HY[AH] - 14)) < 62) return { k: 'acorn' };
  for (let i = 0; i < TYPES.length; i++) {
    const T = TYPES[i];
    if (Math.abs(q.x - HX[i]) < T.ro + 6 && q.y > TTOP[i] - 2 && q.y < YB[i] + 26) return { k: 'tube', i };
  }
  const Tr = MC.track;
  if (q.x > Tr.x0 + 4 && q.x < Tr.x1 + 12 && q.y > yb(q.x) - 42 && q.y < yf(q.x) + 24) return { k: 'track', x: q.x };
  const B = MC.bowl;
  if (Math.abs(q.x - B.cx) < B.R + 14 && q.y > B.cy - B.wallH - B.R * A - 24 && q.y < B.cy + B.R * A + 14) return { k: 'bowl' };
  const Hh = MC.housing, Pl = MC.plinth;
  if (q.x > Hh.x0 && q.x < Hh.x1 && q.y > Hh.front - 12 && q.y < Pl.bottom) return { k: 'body', x: q.x };
  if (q.x > Hh.x1 && q.x < Pl.x1 && q.y > yf(q.x) + 10 && q.y < Pl.bottom) return { k: 'body', x: q.x };
  // the little dish of odd things
  let bi = -1, bd = 1e9;
  G.items.forEach((it, j) => { if (!it.home) return; const s2 = dishSlot(j); const d = Math.hypot(p.x - s2.x, p.y - s2.y + 8); if (d < bd) { bd = d; bi = j; } });
  if (bi >= 0 && bd < 50) return { k: 'item', i: bi };
  const D = LAY.dish, dx = (p.x - D.x) / (D.rx + 16), dy = (p.y - D.y) / (D.ry + 26);
  if (dx * dx + dy * dy < 1) return { k: 'dish' };
  // coins lying on the table
  let si = -1, sdist = 1e9;
  G.scatter.forEach((s2, i) => { const d = Math.hypot(p.x - s2.x, p.y - s2.y); if (d < sdist) { sdist = d; si = i; } });
  if (si >= 0 && sdist < 60) return { k: 'scatter', i: si };
  const Bd = LAY.board;
  if (p.x > Bd.x && p.x < Bd.x + BW && p.y > Bd.y && p.y < Bd.y + BH) return { k: 'board' };
  return { k: 'none' };
}
function act(h, p) {
  switch (h.k) {
    case 'puff': popPuff(h.i); break;
    case 'switch': G.swPress = G.t; break;            // toggles on release (holding it turns the disc backwards)
    case 'dial': break;                                // turns on release (holding it = turbo)
    case 'acorn': freeAcorn(); break;
    case 'tube': pourTube(h.i); break;
    case 'track': tapTrack({ x: h.x }); break;
    case 'bowl': tapBowl(); break;
    case 'body': knock(h.x); break;
    case 'item': throwItem(h.i); break;
    case 'dish': AU.plastic(0.4); AU.glass(0.3, 0.04); G.ripples.push({ x: p.x, y: p.y, t: 0 }); break;
    case 'scatter': pickScatter(h.i); break;
    case 'board': {
      let bi = -1, bd = 1e9;
      FOUND_KEYS.forEach((k, i) => { const sp = slotPos(i); const d = Math.hypot(p.x - sp.x, p.y - sp.y); if (d < bd) { bd = d; bi = i; } });
      if (bi >= 0 && G.found.has(FOUND_KEYS[bi])) { G.newFound.push({ k: FOUND_KEYS[bi], t: G.t, again: true }); AU.bell(NOTES[bi % 6] * 2, 0.08, 0.5); }
      else AU.tick();
      break;
    }
    default:
      if (G.pile.length) {
        const mode = G.t - G.lastPileTap < 0.33 ? 'rapid' : 'tap';
        G.lastPileTap = G.t;
        grab(p, false, mode);
      } else if (G.scatter.length) {
        let si = 0, sd2 = 1e9;
        G.scatter.forEach((s2, i) => { const d = Math.hypot(p.x - s2.x, p.y - s2.y); if (d < sd2) { sd2 = d; si = i; } });
        pickScatter(si);
      } else G.ripples.push({ x: p.x, y: p.y, t: 0 });
  }
  if (h.k !== 'none' && h.k !== 'switch' && h.k !== 'dial') G.ripples.push({ x: p.x, y: p.y, t: 0, small: true });
}
function glowTap(p) {
  if (G.btnT >= 0 && G.t - G.btnT > 0.3 && Math.hypot(p.x - LAY.btn.x, p.y - LAY.btn.y) < 90) {
    AU.click(); G.fadeDir = 1; return;
  }
  // sparkle on the nearest stack
  let best = 0, bd = 1e9;
  for (let i = 0; i < TYPES.length; i++) { const d = Math.abs(HX[i] + LAY.mx - p.x); if (d < bd) { bd = d; best = i; } }
  burst(best, 8);
  AU.bell(NOTES[best] * 2, 0.12, 0.6);
  G.ripples.push({ x: p.x, y: p.y, t: 0 });
}
function onDown(e) {
  e.preventDefault();
  AU.unlock();
  const p = toScene(e.clientX, e.clientY);
  if (G.fadeDir) return;
  if (press.on) release(press.id);
  if (G.phase !== 'play') { glowTap(p); return; }
  G.lastUser = G.t; G.ghostOn = false;
  const h = hitTest(p);
  press.on = true; press.id = e.pointerId; press.k = h.k; press.i = h.i; press.t0 = G.t;
  press.x = p.x; press.y = p.y; press.fired = false; press.acc = 0;
  act(h, p);
}
function onMove(e) {
  if (!press.on || e.pointerId !== press.id) return;
  const p = toScene(e.clientX, e.clientY);
  press.acc += Math.hypot(p.x - press.x, p.y - press.y);
  press.x = p.x; press.y = p.y;
  // dragging over the heap keeps scooping (as before)
  if (press.k === 'none' && press.acc > 80 && G.phase === 'play' && G.pile.length) {
    press.acc = 0; press.fired = true; G.lastUser = G.t; grab(p, false, 'tap');
  }
}
function release(id) {
  if (!press.on || id !== press.id) return;
  press.on = false;
  if (G.phase !== 'play') { G.rev = false; return; }
  if (press.k === 'switch') { if (press.fired) G.rev = false; else toggleSwitch(false); }
  else if (press.k === 'dial') { if (!press.fired) tapDial(); }
}
function holdUpdate() {
  if (!press.on || press.fired) return;
  const held = G.t - press.t0;
  if (press.k === 'switch' && held > 0.6) { press.fired = true; startReverse(); }
  else if (press.k === 'dial' && held > 0.6) { press.fired = true; setSpeed(3); }
  else if (press.k === 'none' && held > 0.45 && G.pile.length) { press.fired = true; grab({ x: press.x, y: press.y }, false, 'hand'); }
}

// ---------------------------------------------------------------- update
const GRAV = 2300;
function update(dt) {
  G.t += dt;
  const t = G.t, SP = SPD[G.spd];
  holdUpdate();

  // the hand helps when nobody touches for a while (keeps the story moving, and shows how to fix things)
  if (G.phase === 'play') {
    const idle = t - Math.max(G.lastUser, 0);
    if (idle > 12 && t - G.lastGhost > 1.5) { const a = nextAction(); if (a) doGhost(a); }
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

  // things in the air
  for (let i = G.flying.length - 1; i >= 0; i--) {
    const f = G.flying[i];
    f.tt += dt;
    if (f.tt >= f.T) { G.flying.splice(i, 1); land(f); }
  }
  while (G.inflow.length && t - G.inflow[0] > 2) G.inflow.shift();

  // turning point: the first time, the machine switches itself on once coins are in the bowl
  if (!G.swTouched && !G.sw && G.phase === 'play' && G.bowl.length > 0 && (G.bowl.length >= 12 || t - G.firstBowlT > 2.2)) {
    G.sw = true; G.sweep = 0; G.runT = 0; AU.click();
  }

  // heat: a jammed motor or turbo warms up; puffs of steam come out of the vents
  if (G.sw && G.jam) G.heat += 0.085 * dt;
  else if (G.sw && G.spd === 3 && !G.over && G.motor > 0.5) G.heat += 0.16 * dt;
  else G.heat -= (G.sw && !G.over ? 0.04 : 0.12) * dt;
  G.heat = clamp(G.heat, 0, 1.05);
  if (!G.over && G.heat >= 1) {
    G.over = true; G.overT = t; found('smoke'); AU.pshu();
    for (let k = 0; k < 3; k++) spawnPuff(true);
    if (G.spd === 3) G.spd = 1;            // the dial springs back
  }
  if (G.over && G.heat < 0.32) {
    G.over = false;
    if (G.sw) { G.sweep = 0; AU.bell(NOTES[3], 0.12, 0.7); }
  }
  if (G.heat > 0.55) {
    G.puffAcc += dt * (0.7 + (G.heat - 0.55) * 4);
    if (G.puffAcc > 1) { G.puffAcc = 0; spawnPuff(false); }
  }
  for (let i = G.puffs.length - 1; i >= 0; i--) {
    const u = G.puffs[i]; u.t += dt; u.x += u.vx * dt; u.y += u.vy * dt; u.r += 5 * dt;
    if (u.t > u.life) G.puffs.splice(i, 1);
  }

  // motor
  const can = G.sw && !G.over && !G.jam;
  const target = G.rev || can ? 1 : 0;
  G.motor += (target - G.motor) * Math.min(1, dt * (target ? 2.2 : 1.4));
  if (G.motor < 0.002 && !target) G.motor = 0;
  G.running = can && G.motor > 0.5;
  if (G.running) G.runT += dt; else if (!G.sw) G.runT = 0;
  const w = G.rev ? -G.motor * 2.2 : G.jam ? 0 : G.motor * SP.w;
  if (G.jam && G.sw && !G.over) {
    // straining: the disc twitches, the motor groans softly
    G.discA += Math.sin(t * 23) * 0.004;
    AU.motor(0.55 + 0.25 * Math.max(0, Math.sin(t * 11)), 0.55);
  } else AU.motor(G.motor, G.rev ? 0.75 : SP.pitch);
  G.discA += w * dt;
  G.dialA += (DIAL_ANG[G.spd] - G.dialA) * Math.min(1, dt * 12);
  if (G.jam && !G.sw) G.jam.off = true;

  // too many at once: the disc cannot turn
  if (!G.jam && G.running && !G.rev && G.phase === 'play' &&
      (G.bowl.length >= JAM_N || (G.inflow.length >= JAM_FLOW && G.runT > 2.5))) startJam('many');
  if (G.jam && G.sw && canClear()) unjam();

  // bowl things ride the turning disc
  for (let i = 0; i < G.bowl.length; i++) {
    const c = G.bowl[i], J = ALL[c.t];
    const ly = layerOf(i);
    c.layer = ly;
    c.h += (ly * 5.5 - c.h) * Math.min(1, dt * 9);
    if (c.vz || c.hz > 0) { c.vz -= 1600 * dt; c.hz = (c.hz || 0) + c.vz * dt; if (c.hz <= 0) { c.hz = 0; c.vz = 0; } }
    const f = ly === 0 ? 1 : 0.35 / ly;
    const boost = J.k === 'marble' ? 1.7 : 1;
    c.a += w * f * boost * dt; c.spin += w * f * dt;
    if (ly === 0 && G.motor > 0.2 && !G.jam) { const rm = BOWL_MAXR(J); c.r += (rm - c.r) * Math.min(1, dt * 1.2 * G.motor); }
    if (J.k === 'marble' && Math.abs(w) > 0.5 && t - G.lastRoll > 0.09) { G.lastRoll = t; AU.roll(); }
  }
  if (Math.abs(w) > 0.3 && G.bowl.length && Math.random() < dt * 6 * G.motor) hitSound(pick(G.bowl).t, 0.07, rnd(0.95, 1.05));

  // turning backwards: coins hop out and go home to the heap
  if (G.rev && G.motor > 0.4) {
    G.revAcc += dt;
    if (G.revAcc > 0.26 && G.bowl.length) {
      G.revAcc = 0;
      const c = G.bowl.splice(G.bowl.length - 1, 1)[0];
      const [x, y] = bowlXY(c.r, c.a, c.h);
      launch(c, x + LAY.mx, y + LAY.my, ALL[c.t].junk ? 'dish' : 'pile', { T: rnd(0.6, 0.75), arc: rnd(140, 190) });
      AU.hop();
    }
  }

  // feeding: one thing at a time through the gate onto the rail
  const last = G.track.length ? G.track[G.track.length - 1] : null;
  if (G.running && !G.rev && G.motor > 0.5) {
    if (!G.exiting && G.bowl.length) {
      const room = !last || (last.x - EXIT_X) > SP.gap;
      if (room) {
        let bi = 0, best = 1e9;
        for (let i = 0; i < Math.min(G.bowl.length, 8); i++) {
          const c = G.bowl[i];
          const da = ((c.a % TAU) + TAU) % TAU;
          const d = Math.min(da, TAU - da) + i * 0.05;
          if (d < best) { best = d; bi = i; }
        }
        const c = G.bowl[bi];
        if (ALL[c.t].k === 'cap') {
          // too tall for the gate: it knocks against it...
          if (t - G.gateBonk > 0.2) {
            G.gateBonk = t; c.a -= 0.7; c.vz = 150; c.bonk++; AU.bonk();
            if (G.bowl.length >= 16) { G.bowl.splice(bi, 1); startJam('cap', c); }
            else if (c.bonk >= 3) {
              // ...and is flung out of the hopper. boing.
              G.bowl.splice(bi, 1);
              const [x, y] = bowlXY(c.r, c.a, c.h);
              launch(c, x + LAY.mx, y + LAY.my - 20, 'table', { T: 0.95, arc: 320 });
              AU.boing(); found('cap');
            }
          }
        } else {
          G.bowl.splice(bi, 1);
          const [x, y] = bowlXY(c.r, c.a, c.h);
          G.exiting = { c, x0: x, y0: y, tt: 0, T: SP.exitT };
        }
      }
    }
  }
  if (G.exiting && (G.running || G.exiting.T < 0.07)) {
    const e = G.exiting; e.tt += dt;
    const R = ALL[e.c.t].r;
    const clear = !last || (last.x - ALL[last.c.t].r - R - 6) > EXIT_X;
    if (e.tt >= e.T && clear) {
      G.track.push({ c: e.c, x: EXIT_X, v: SP.v0, sd: Math.random() < 0.5 ? -1 : 1, hz: 0, vz: 0, hole: nextHole(ALL[e.c.t], 0) });
      G.exiting = null;
      AU.tick();
    }
  }

  // sliding along the rail (it keeps sliding even when the motor is off: it is a slope)
  const Tr = MC.track;
  for (let i = 0; i < G.track.length; i++) {
    const k = G.track[i], J = ALL[k.c.t], R = J.r;
    if (k.vz || k.hz > 0) { k.vz -= 2000 * dt; k.hz += k.vz * dt; if (k.hz <= 0) { k.hz = 0; k.vz = 0; } }
    k.v = Math.min(SP.vmax * (J.k === 'marble' ? 1.25 : 1), k.v + SP.acc * dt);
    let lim = 1e9;
    if (i > 0) { const pr = G.track[i - 1]; lim = pr.x - ALL[pr.c.t].r - R - 2; }
    if (G.acorn && k.hole >= AH) lim = Math.min(lim, HX[AH] - 18 - R);
    let nx = k.x + k.v * dt;
    if (nx > lim) { nx = Math.max(k.x, lim); if (k.v > 150) { hitSound(k.c.t, 0.12, 1.2); if (G.acorn && k.hole >= AH) G.acorn.wob = t; } k.v = 0; }
    k.x = nx;
    k.c.spin += k.v * dt * (J.k === 'marble' ? 0.05 : 0.006) * k.sd;
  }
  for (let i = G.track.length - 1; i >= 0; i--) {
    const k = G.track[i], J = ALL[k.c.t], R = J.r;
    if (J.k === 'acorn') {
      if (G.spd < 3 && !G.acorn && k.x >= HX[AH] - 6) {
        // the acorn falls nose first into a hole and gets stuck there
        G.track.splice(i, 1); k.c.stand = true;
        G.acorn = { c: k.c, t, wob: t };
        AU.wood(0.8); AU.tone(420, 300, 0.12, 0.12, 'triangle', 0.05); found('acorn');
        continue;
      }
    } else if (k.hole < 6 && k.x >= HX[k.hole]) {
      const j = k.hole;
      let skip = k.hz > 3;                                  // in the air: flies over the hole
      if (!skip && J.k === 'marble') skip = G.spd > 0;      // a marble rolls right over unless it goes slowly
      if (!skip && !J.junk && SP.skip && Math.random() < SP.skip) skip = true;
      if (!skip && G.stackH[j] + J.sth > YB[j] - TTOP[j] - 8) skip = true;   // tube full
      if (!skip) {
        G.track.splice(i, 1);
        G.falling.push({ c: k.c, x: HX[j], y: trackY(HX[j], R), vy: 40, tt: 0, tube: j, q: G.spd });
        hitSound(k.c.t, 0.16, 1.15);
        if (!G.tubeFirst[j]) { G.tubeFirst[j] = true; G.pops.push({ i: j, t: 0 }); }
        continue;
      }
      k.hole = nextHole(J, j + 1);
      if (J.k === 'marble') { k.vz = Math.max(k.vz, 110); AU.roll(); }
    }
    if (k.x + R >= Tr.x1 - 8) {
      // nothing fit: it hits the end stop and jumps off onto the table
      G.track.splice(i, 1);
      const p = mToS(k.x, trackY(k.x, R) - k.hz);
      launch(k.c, p.x, p.y, 'table', { T: rnd(0.55, 0.7), arc: G.spd === 3 ? rnd(140, 200) : rnd(50, 90) });
      AU.tin();
      if (J.k === 'marble') found('marble');
      continue;
    }
    if (SP.fly && k.v > SP.vmax * 0.75 && Math.random() < SP.fly * dt) {
      // turbo: coins fly off the front of the rail
      G.track.splice(i, 1);
      const p = mToS(k.x, trackY(k.x, R) - k.hz);
      launch(k.c, p.x, p.y, 'table', { T: rnd(0.5, 0.65), arc: rnd(60, 120) });
    }
  }
  AU.slide(G.track.length);

  // falling into the tubes
  for (let i = G.falling.length - 1; i >= 0; i--) {
    const f = G.falling[i];
    f.tt += dt; f.vy += GRAV * dt; f.y += f.vy * dt;
    const j = f.tube, J = ALL[f.c.t];
    const ty = YB[j] - G.stackH[j] - J.sth;
    if (f.y >= ty) {
      G.falling.splice(i, 1);
      const e = { t: f.c.t, side: f.c.side || 0, v: f.c.v || 0, spin: f.c.spin || 0, jx: J.junk ? 0 : rnd(-1, 1) * SPD[f.q].jx, q: f.q, y: ty };
      G.stacks[j].push(e); G.stackH[j] += J.sth;
      drawStackEntry(j, e);
      G.ping[j] = t;
      if (J.junk) {
        hitSound(f.c.t, 0.5, 1);
        found(J.k);
        if (J.k === 'medal') {
          // a game token rings like an arcade machine
          AU.arcade(0.05);
          for (let k = 0; k < 12; k++) G.fx.push({ x: HX[j] + rnd(-30, 30), y: ty - rnd(0, 40), t: 0, life: rnd(0.5, 1.0), s: rnd(5, 10), kind: 'star', vy: rnd(-50, -15), col: pick(['#ff9ad5', '#9ae0ff', '#fff07a', '#a8ff9a']) });
        } else AU.pyoko(0.06);
      } else {
        AU.clink(f.c.t, 0.5, 1.04);
        if (f.c.t !== j) { found('wrong'); AU.pyoko(0.05); }
        else if (f.q === 0) { found('slow'); AU.bell(NOTES[j] * 2, 0.05, 0.4, 0.03); G.fx.push({ x: HX[j], y: ty - 2, t: 0, life: 0.6, s: 10, kind: 'glint' }); }
        else if (f.q >= 2) found('fast');
      }
      G.fx.push({ x: HX[j] + rnd(-8, 8), y: ty - 2, t: 0, life: 0.45, s: rnd(5, 8), kind: 'glint' });
    }
  }

  // shaking and rocking
  const shakeT = (G.spd === 3 && G.running) ? 1.4 : (G.jam && G.sw && !G.over) ? 0.5 : 0;
  G.shake += (shakeT - G.shake) * Math.min(1, dt * 6);
  if (G.shake < 0.02) G.shake = 0;
  const prevTilt = G.tilt;
  G.tiltV += (-70 * G.tilt - 5.5 * G.tiltV) * dt;
  G.tilt = clamp(G.tilt + G.tiltV * dt, -0.045, 0.045);
  if (prevTilt * G.tilt < 0 && Math.abs(G.tiltV) > 0.25) AU.thud(Math.min(1, Math.abs(G.tiltV)));
  if (Math.abs(G.tilt) < 1e-4 && Math.abs(G.tiltV) < 1e-3) { G.tilt = 0; G.tiltV = 0; }

  // end of sorting: every coin is in a tube and nothing is moving
  if (G.phase === 'play' && !G.pile.length && !G.scatter.length && !G.flying.length && !G.bowl.length && !G.exiting &&
      !G.track.length && !G.falling.length && !G.jam && !G.acorn) {
    let n = 0;
    G.stacks.forEach((st) => st.forEach((e) => { if (!ALL[e.t].junk) n++; }));
    if (n >= TOTAL) finish();
  }
  if (G.phase === 'finish' && t - G.finishT > 1.2) { G.phase = 'glow'; G.glowT = t; }
  if (G.phase === 'glow') glowUpdate(dt);

  // effects
  for (let i = G.fx.length - 1; i >= 0; i--) {
    const f = G.fx[i]; f.t += dt;
    if (f.vx) f.x += f.vx * dt;
    if (f.vy) f.y += f.vy * dt;
    if (f.g) f.vy += f.g * dt;
    if (f.t > f.life) G.fx.splice(i, 1);
  }
  for (let i = G.ripples.length - 1; i >= 0; i--) { const r = G.ripples[i]; r.t += dt; if (r.t > 0.7) G.ripples.splice(i, 1); }
  for (let i = G.pops.length - 1; i >= 0; i--) { const r = G.pops[i]; r.t += dt; if (r.t > 0.8) G.pops.splice(i, 1); }
  for (let i = G.newFound.length - 1; i >= 0; i--) if (t - G.newFound[i].t > 1.2) G.newFound.splice(i, 1);
  if (G.sweep >= 0) { G.sweep += dt; if (G.sweep > 1.4) G.sweep = -1; }

  // restart fade
  if (G.fadeDir) {
    G.fade = clamp(G.fade + G.fadeDir * dt * 2.4, 0, 1);
    if (G.fadeDir > 0 && G.fade >= 1) { resetGame(); G.fadeDir = -1; }
    else if (G.fadeDir < 0 && G.fade <= 0) G.fadeDir = 0;
  }
}

function glowUpdate(dt) {
  const t = G.t, R = G.result;
  for (let i = 0; i < TYPES.length; i++) {
    const lt = G.glowT + 0.3 + i * 0.36;
    if (G.lit[i] < 0 && t >= lt) { G.lit[i] = t; AU.bell(NOTES[i], 0.32, 2.4); burst(i, 14); }
  }
  const st0 = G.glowT + 0.3 + 6 * 0.36 + 0.4;
  for (let k = 0; k < 3; k++) {
    if (R.starT[k] < 0 && t >= st0 + k * 0.5) {
      R.starT[k] = t;
      if (k < R.grade) AU.bell(NOTES[k * 2] * 0.5, 0.28, 1.4); else AU.tone(520, 470, 0.16, 0.05, 'sine');
    }
  }
  if (!R.done && t >= st0 + 1.6) {
    R.done = true;
    found('end' + R.grade);
    if (R.junk) found('endjunk');
    if (R.rainbow) { found('rainbow'); R.rbT = t; }
    if (R.grade === 3) [0, 2, 4, 5, 4, 5].forEach((n, i) => AU.bell(NOTES[n], 0.2, 1.2, i * 0.13));
    else if (R.grade === 2) [0, 2, 4].forEach((n, i) => AU.bell(NOTES[n], 0.16, 1.0, i * 0.16));
    else [4, 2, 3].forEach((n, i) => AU.bell(NOTES[n] * 0.5, 0.14, 0.9, i * 0.2));   // a gentle "oh well" (major, never sad)
  }
  // fireworks for a perfect sort
  if (R.grade === 3 && t > st0 + 1.6 && t < st0 + 6 && Math.random() < dt * 4) firework();
  // the odd things that ended up in the tubes take a bow, one after another
  if (R.junk && t > st0 + 1.8) {
    G.partyT += dt;
    if (G.partyT > 1.1) {
      G.partyT = 0;
      const list = [];
      G.stacks.forEach((st, i) => st.forEach((e) => { if (ALL[e.t].junk) list.push({ i, e }); }));
      if (list.length) {
        const o = pick(list); hitSound(o.e.t, 0.5, 1);
        if (ALL[o.e.t].k === 'medal') AU.arcade();
        for (let k = 0; k < 6; k++) G.fx.push({ x: HX[o.i] + rnd(-20, 20), y: o.e.y - rnd(0, 20), t: 0, life: rnd(0.5, 0.9), s: rnd(5, 9), kind: 'star', vy: rnd(-40, -10), col: '#ffd0f0' });
      }
    }
  }
  if (G.btnT < 0 && t > st0 + 3.2) G.btnT = t;
  if (Math.random() < dt * 9) { const i = (Math.random() * 6) | 0; if (G.lit[i] >= 0) burst(i, 1); }
}
function firework() {
  const cx = rnd(HX[0], HX[5]), cy = rnd(120, 240);
  const cols = ['#ffd36e', '#ffa36b', '#eef4ff', '#a8e8ff', '#ffb0e0', '#b8ffb0'];
  const col = pick(cols);
  for (let k = 0; k < 16; k++) {
    const a = k / 16 * TAU, sp = rnd(90, 150);
    G.fx.push({ x: cx, y: cy, t: 0, life: rnd(0.8, 1.2), s: rnd(5, 8), kind: 'star', vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 90, col });
  }
  AU.bell(pick(NOTES) * 2, 0.06, 0.5);
}

function burst(i, n) {
  const T = TYPES[i];
  const h = G.stackH[i];
  for (let k = 0; k < n; k++) {
    G.fx.push({
      x: HX[i] + rnd(-T.r * 0.85, T.r * 0.85), y: YB[i] - rnd(0, h + T.r * A),
      t: 0, life: rnd(0.5, 1.1), s: rnd(5, 11), kind: 'star', vy: rnd(-14, -4), col: T.glow,
    });
  }
}

// ---------------------------------------------------------------- machine transform (rocking / shaking)
const MT = { on: false, th: 0, px: 0, py: 0, sx: 0, sy: 0, css: null };
function updateMT() {
  const th = G.tilt, sh = G.shake;
  MT.th = th; MT.sx = sh ? rnd(-1, 1) * sh : 0; MT.sy = sh ? rnd(-1, 1) * sh * 0.6 : 0;
  const Pl = MC.plinth;
  // rocking lifts one side: it pivots on the foot that stays down
  MT.px = th >= 0 ? Pl.x1 - 40 : Pl.x0 + 40; MT.py = Pl.bottom;
  MT.on = Math.abs(th) > 0.0003 || Math.abs(MT.sx) > 0.05 || Math.abs(MT.sy) > 0.05;
  // the static machine canvas follows with a CSS transform (composited by the browser, no redraw)
  const css = MT.on ? 'translate(' + (MT.sx * s).toFixed(2) + 'px,' + (MT.sy * s).toFixed(2) + 'px) rotate(' + th.toFixed(5) + 'rad)' : 'none';
  if (css !== MT.css) {
    MT.css = css;
    cvBg.style.transformOrigin = (ox + (MT.px + LAY.mx) * s).toFixed(1) + 'px ' + (oy + (MT.py + LAY.my) * s).toFixed(1) + 'px';
    cvBg.style.transform = css;
  }
}
function setS(g) { g.setTransform(sd, 0, 0, sd, ox * dpr, oy * dpr); }
function setM(g) {
  g.setTransform(sd, 0, 0, sd, ox * dpr, oy * dpr);
  g.translate(LAY.mx + MT.sx, LAY.my + MT.sy);
  if (MT.th) { g.translate(MT.px, MT.py); g.rotate(MT.th); g.translate(-MT.px, -MT.py); }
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
    const [x, y] = bowlXY(c.r, c.a, c.h + (c.hz || 0));
    const jx = jit ? Math.sin(G.t * 53 + c.jit) * jit : 0, jy = jit ? Math.cos(G.t * 61 + c.jit) * jit : 0;
    drawCoin(g, c, x + jx, y + jy, A, 0, 0, TH);
  }
  if (G.exiting) {
    const e = G.exiting, R = ALL[e.c.t].r;
    const u = smooth(e.tt / e.T);
    const x = lerp(e.x0, EXIT_X, u), y = lerp(e.y0, trackY(EXIT_X, R), u);
    drawCoin(g, e.c, x, y, A, 0, MC.track.slope * u, TH);
  }
}
function drawJamCoin(g) {
  if (!G.jam || !G.jam.stuck) return;
  const c = G.jam.stuck, J = ALL[c.t], t = G.t;
  const tr = G.sw && !G.over ? Math.sin(t * 31) * 1.3 : 0;
  // wedged sideways in the gate
  drawCoin(g, c, EXIT_X + 6 + tr, trackY(EXIT_X, J.r) - 10, J.k === 'cap' ? 0.55 : 0.3, -0.45 + tr * 0.03, 0.1, TH);
}
function drawAcorn(g) {
  if (!G.acorn) return;
  const t = G.t, J = ALL[G.acorn.c.t];
  const wob = Math.sin(t * 5) * 0.06 + Math.sin((t - G.acorn.wob) * 30) * 0.15 * Math.max(0, 1 - (t - G.acorn.wob) * 2);
  g.save();
  g.beginPath(); g.rect(HX[AH] - 60, HY[AH] - 90, 120, 90 + 3); g.clip();   // the lower half is down in the hole
  g.translate(HX[AH], HY[AH] + 2); g.rotate(wob);
  drawJunk(g, G.acorn.c, 0, -J.r * 0.35, 1, 0, 0);
  g.restore();
}
function drawTrackCoins(g) {
  g.save(); g.globalAlpha = 0.35;
  for (const k of G.track) {
    const R = ALL[k.c.t].r, y = trackY(k.x, R);
    g.drawImage(SHADOW, k.x - R * 1.05 + 3, y - R * A * 1.05 + TH + 2, R * 2.1, R * A * 2.1);
  }
  g.restore();
  for (const k of G.track) {
    const J = ALL[k.c.t], R = J.r;
    let bump = 0;
    if (!J.junk) for (let j = 0; j < k.c.t; j++) { const d = Math.abs(k.x - HX[j]); if (d < TYPES[j].rh) bump = Math.max(bump, (1 - d / TYPES[j].rh) * 0.06); }
    const flutter = J.k === 'button' ? Math.sin(G.t * 40 + k.x * 0.1) * 0.05 : 0;
    drawCoin(g, k.c, k.x, trackY(k.x, R) + bump * 8 - k.hz, A + bump + flutter, 0, MC.track.slope, TH);
  }
}
function drawFalling(g) {
  for (const f of G.falling) {
    const sh = MC.track.slope * Math.max(0, 1 - f.tt * 8);
    const wob = Math.sin(f.tt * 30) * 0.05 * Math.max(0, 1 - f.tt * 2);
    drawCoin(g, f.c, f.x, f.y, A + wob, 0, sh, TH);
  }
}
// pass: 'tube' (waiting inside a tube, behind the glass) / 'late' (dropping into the bowl, behind its front wall) / 'front'
function drawFlying(g, pass) {
  for (const f of G.flying) {
    const c = f.c;
    if (f.tt < 0) {
      if (!f.wait) continue;
      if ((f.wait.layer === 'tube' ? 'tube' : 'front') !== pass) continue;
      drawCoin(g, c, f.sx, f.sy, f.wait.asp, f.wait.rot, 0, f.wait.th);
      continue;
    }
    const u = clamp(f.tt / f.T, 0, 1);
    const pp = (f.dest === 'bowl' && u > 0.62) ? 'late' : (f.wait && f.wait.layer === 'tube' && u < 0.16) ? 'tube' : 'front';
    if (pp !== pass) continue;
    const [x, y] = flyPos(f, u);
    const phi = f.phi0 + f.w * f.tt;
    const blend = smooth((u - 0.6) / 0.4);
    const asp = lerp(Math.cos(phi), f.endAsp, blend);
    const th = lerp(T0 * Math.abs(Math.sin(phi)), TH, blend);
    const rot = lerp(f.rot0, f.endRot, smooth(u * 1.5));
    const cc = { t: c.t, side: c.side, v: c.v, spin: (c.spin || 0) + f.spinW * f.tt };
    drawCoin(g, cc, x, y, asp, rot, 0, th);
  }
}
function drawScatter(g) {
  const t = G.t;
  for (const s2 of G.scatter) {
    const R = ALL[s2.c.t].r, age = t - s2.t0;
    const hop = age < 0.35 ? Math.sin(age / 0.35 * Math.PI) * 9 : 0;
    g.globalAlpha = 0.45;
    g.drawImage(SHADOW, s2.x - R * 1.15 + 3, s2.y - R * 0.62 + 5, R * 2.3, R * 1.3);
    g.globalAlpha = 1;
    drawCoin(g, s2.c, s2.x, s2.y - hop, s2.asp, s2.rot, 0, T0 * Math.sqrt(1 - s2.asp * s2.asp));
  }
}
function drawDish(g) {
  const D = LAY.dish;
  g.fillStyle = 'rgba(40,20,8,0.3)'; g.beginPath(); g.ellipse(D.x + 6, D.y + 10, D.rx + 6, D.ry + 7, 0, 0, TAU); g.fill();
  g.fillStyle = vgrad(g, D.y - D.ry, D.y + D.ry, [[0, '#ffffff'], [1, '#d3d8de']]);
  g.beginPath(); g.ellipse(D.x, D.y, D.rx, D.ry, 0, 0, TAU); g.fill();
  g.strokeStyle = '#7fa6d6'; g.lineWidth = 2.5; g.beginPath(); g.ellipse(D.x, D.y, D.rx - 7, D.ry - 4, 0, 0, TAU); g.stroke();
  g.fillStyle = vgrad(g, D.y - D.ry, D.y + D.ry, [[0, '#dfe4e9'], [1, '#f7f8fa']]);
  g.beginPath(); g.ellipse(D.x, D.y + 2, D.rx - 17, D.ry - 10, 0, 0, TAU); g.fill();
  const order = G.items.map((it, j) => j).sort((a, b) => DISH_SLOTS[a][1] - DISH_SLOTS[b][1]);
  for (const j of order) {
    const it = G.items[j]; if (!it.home) continue;
    const s2 = dishSlot(j), J = ALL[it.t];
    g.fillStyle = 'rgba(40,30,20,0.22)'; g.beginPath(); g.ellipse(s2.x + 3, s2.y + 4, J.r * 0.95, J.r * 0.42, 0, 0, TAU); g.fill();
    drawJunk(g, { t: it.t, side: 0, v: 0, spin: it.spin }, s2.x, s2.y, 0.5, 0, 0);
  }
}
function drawPuffs(g) {
  for (const u of G.puffs) {
    const a = smooth(u.t / 0.4) * (1 - smooth((u.t - u.life + 1.2) / 1.2));
    g.globalAlpha = a * 0.9;
    g.drawImage(PUFF, u.x - u.r * 1.5, u.y - u.r * 1.5, u.r * 3, u.r * 3);
  }
  g.globalAlpha = 1;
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
function drawControls(g) {
  const t = G.t;
  // the vents glow warm when the motor is hot
  if (G.heat > 0.25) {
    const k = clamp((G.heat - 0.25) / 0.75, 0, 1);
    g.save(); g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 8; i++) { g.fillStyle = `rgba(255,${(150 - 60 * k) | 0},50,${0.5 * k})`; rrect(g, 479 + i * 14, 434, 4, 32, 2); g.fill(); }
    g.restore();
  }
  // lamp: green = working, blinking orange = stuck or too hot, blue = turning backwards
  const x = 440, y = 450;
  const blink = Math.sin(t * 9) > 0;
  let col = null;
  if ((G.jam && G.sw) || G.over) col = blink ? [255, 170, 60] : null;
  else if (G.rev) col = blink ? [120, 205, 255] : [70, 150, 230];
  else if (G.motor > 0.05 || G.sw) col = [120, 255, 140];
  if (t - G.hicT < 0.7 && Math.sin(t * 45) > 0) col = null;
  if (col) {
    g.save(); g.globalCompositeOperation = 'lighter';
    const gl = g.createRadialGradient(x, y, 1, x, y, 26);
    gl.addColorStop(0, `rgba(${col[0]},${col[1]},${col[2]},0.55)`); gl.addColorStop(1, `rgba(${col[0]},${col[1]},${col[2]},0)`);
    g.fillStyle = gl; g.beginPath(); g.arc(x, y, 26, 0, TAU); g.fill();
    g.restore();
    g.fillStyle = `rgb(${Math.min(255, col[0] + 30)},${Math.min(255, col[1] + 20)},${Math.min(255, col[2] + 20)})`; g.beginPath(); g.arc(x, y, 5.5, 0, TAU); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(x - 1.5, y - 1.8, 1.8, 0, TAU); g.fill();
  } else {
    g.fillStyle = '#3c4a3e'; g.beginPath(); g.arc(x, y, 5.5, 0, TAU); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.arc(x - 1.5, y - 1.8, 1.5, 0, TAU); g.fill();
  }
  // rocker switch
  const on2 = G.sw || G.rev;
  const dn = (press.on && press.k === 'switch') ? 1.5 : 0;
  rrect(g, 373, 433 + dn, 34, 34, 5);
  g.fillStyle = on2 ? vgrad(g, 433, 467, [[0, '#1d1d1f'], [0.5, '#3a3a3d'], [1, '#56565a']]) : vgrad(g, 433, 467, [[0, '#56565a'], [0.5, '#3a3a3d'], [1, '#1d1d1f']]);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(377, (on2 ? 462 : 436) + dn, 26, 1.5);
  // speed dial knob
  const D = DIAL;
  const jit = G.spd === 3 && G.motor > 0.3 ? Math.sin(t * 50) * 0.06 : 0;
  const ai = DIAL_ANG[G.spd];
  g.save(); g.globalCompositeOperation = 'lighter';
  const lx = D.x + Math.sin(ai) * 31, ly = D.y - Math.cos(ai) * 31;
  const lg = g.createRadialGradient(lx, ly, 1, lx, ly, 13);
  lg.addColorStop(0, rgba(SPEED_COL[G.spd], 0.9)); lg.addColorStop(1, rgba(SPEED_COL[G.spd], 0));
  g.fillStyle = lg; g.beginPath(); g.arc(lx, ly, 13, 0, TAU); g.fill();
  g.restore();
  g.fillStyle = SPEED_COL[G.spd]; g.beginPath(); g.arc(lx, ly, 4.2, 0, TAU); g.fill();
  g.save(); g.translate(D.x, D.y);
  g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.arc(1.5, 2.5, 19, 0, TAU); g.fill();
  const kg = g.createRadialGradient(-6, -7, 2, 0, 0, 19);
  kg.addColorStop(0, '#74787d'); kg.addColorStop(1, '#232527');
  g.fillStyle = kg; g.beginPath(); g.arc(0, 0, 18, 0, TAU); g.fill();
  g.rotate(G.dialA + jit);
  g.strokeStyle = 'rgba(255,255,255,0.16)'; g.lineWidth = 1.2;
  for (let i = 0; i < 16; i++) { const a = i / 16 * TAU; g.beginPath(); g.moveTo(Math.cos(a) * 14, Math.sin(a) * 14); g.lineTo(Math.cos(a) * 17.5, Math.sin(a) * 17.5); g.stroke(); }
  g.strokeStyle = SPEED_COL[G.spd]; g.lineWidth = 4; g.lineCap = 'round';
  g.beginPath(); g.moveTo(0, -3); g.lineTo(0, -14); g.stroke();
  g.restore();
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
function stackTop(i) { return YB[i] - Math.max(G.stackH[i], TH); }
function stackPath(g, i) {
  const T = TYPES[i];
  const topY = stackTop(i), botY = YB[i];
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
    const topY = stackTop(i) - T.r * A, botY = YB[i] + T.r * A * 0.4;
    const cy = (topY + botY) / 2, hh = (botY - topY) / 2 + 40;
    g.save(); g.globalCompositeOperation = 'lighter';
    g.save(); g.translate(HX[i], cy); g.scale(1, hh / (T.r + 46));
    const hg = g.createRadialGradient(0, 0, 4, 0, 0, T.r + 46);
    hg.addColorStop(0, rgba(T.glow, 0.4 * k)); hg.addColorStop(0.55, rgba(T.glow, 0.15 * k)); hg.addColorStop(1, rgba(T.glow, 0));
    g.fillStyle = hg; g.beginPath(); g.arc(0, 0, T.r + 46, 0, TAU); g.fill();
    g.restore();
    g.save(); g.translate(HX[i], MC.plinth.front + 4); g.scale(1, 0.35);
    const sp = g.createRadialGradient(0, 0, 2, 0, 0, T.r + 30);
    sp.addColorStop(0, rgba(T.glow, 0.3 * k)); sp.addColorStop(1, rgba(T.glow, 0));
    g.fillStyle = sp; g.beginPath(); g.arc(0, 0, T.r + 30, 0, TAU); g.fill();
    g.restore();
    if (n) {
      stackPath(g, i); g.clip();
      const span = botY - topY + 60;
      const by = botY + 20 - ((t * 70 + i * 37) % span);
      g.fillStyle = vgrad(g, by - 18, by + 18, [[0, 'rgba(255,255,255,0)'], [0.5, `rgba(255,255,250,${0.55 * k})`], [1, 'rgba(255,255,255,0)']]);
      g.fillRect(HX[i] - T.r, by - 18, T.r * 2, 36);
    }
    g.restore();
    // things that are not where they belong blink gently (a coin in the wrong tube, a button...)
    const pulse = 0.5 + 0.5 * Math.sin(t * 5 + i);
    for (const e of G.stacks[i]) {
      const J = ALL[e.t];
      if (!J.junk && e.t === i) continue;
      const ey = J.k === 'marble' ? e.y + J.sth - J.r * 0.75 : e.y;
      g.strokeStyle = J.junk ? `rgba(255,170,230,${0.4 + 0.5 * pulse})` : `rgba(255,225,120,${0.3 + 0.5 * pulse})`;
      g.lineWidth = 2.5;
      g.beginPath(); g.ellipse(HX[i] + e.jx, ey, J.r + 4, (J.r + 4) * (J.k === 'marble' ? 1 : A), 0, 0, TAU); g.stroke();
    }
  }
}
function starShape(g, x, y, R, r2) {
  g.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r2 : R; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  g.closePath();
}
function drawResult(g) {
  const R = G.result; if (!R) return;
  const t = G.t, cx = (HX[0] + HX[5]) / 2, cy = 200;
  // rainbow for a slow, careful, perfect sort
  if (R.rbT >= 0) {
    const k = smooth((t - R.rbT) / 1.5);
    const cols = ['#ff6b6b', '#ffa94d', '#ffe066', '#8ce99a', '#74c0fc', '#9775fa'];
    g.save(); g.globalCompositeOperation = 'lighter'; g.lineWidth = 9;
    cols.forEach((c, i) => { g.strokeStyle = rgba(c, 0.42 * k); g.beginPath(); g.arc(cx, cy + 330, 330 - i * 9, Math.PI * 1.08, Math.PI * 1.92); g.stroke(); });
    g.restore();
  }
  for (let k = 0; k < 3; k++) {
    if (R.starT[k] < 0) continue;
    const u = (t - R.starT[k]) / 0.4;
    const sc = u < 1 ? smooth(u) * (1 + 0.35 * Math.sin(u * Math.PI)) : 1 + 0.04 * Math.sin(t * 3 + k);
    const x = cx + (k - 1) * 96, y = cy;
    g.save(); g.translate(x, y); g.scale(sc, sc);
    if (k < R.grade) {
      g.save(); g.globalCompositeOperation = 'lighter';
      const gl = g.createRadialGradient(0, 0, 4, 0, 0, 62); gl.addColorStop(0, 'rgba(255,220,120,0.55)'); gl.addColorStop(1, 'rgba(255,220,120,0)');
      g.fillStyle = gl; g.beginPath(); g.arc(0, 0, 62, 0, TAU); g.fill(); g.restore();
      starShape(g, 0, 3, 36, 15); g.fillStyle = 'rgba(80,50,0,0.35)'; g.fill();
      starShape(g, 0, 0, 36, 15); g.fillStyle = vgrad(g, -36, 30, [[0, '#fff3b0'], [0.5, '#ffd03c'], [1, '#e29a10']]); g.fill();
      g.strokeStyle = '#fffbe8'; g.lineWidth = 3; g.stroke();
    } else {
      starShape(g, 0, 0, 34, 14); g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 3; g.setLineDash([6, 6]); g.stroke(); g.setLineDash([]);
    }
    g.restore();
  }
}
function drawHand(g, x, y, press2) {
  g.save(); g.translate(x + 4, y - (1 - press2) * 24); g.rotate(-0.28);
  g.fillStyle = `rgba(0,0,0,${0.1 + press2 * 0.12})`;
  g.beginPath(); g.ellipse(2, 8 + (1 - press2) * 20, 13, 5, 0, 0, TAU); g.fill();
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
  g.fillStyle = '#7fc0e6'; rrect(g, -6, -128, 60, 26, 8); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.45)'; rrect(g, -2, -125, 52, 6, 3); g.fill();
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
    const u = r.t / 0.7, k = r.small ? 0.6 : 1;
    g.strokeStyle = `rgba(255,255,255,${(1 - u) * (r.soft ? 0.5 : 0.8)})`;
    g.lineWidth = 4 * (1 - u) + 1;
    g.beginPath(); g.ellipse(r.x, r.y, (14 + u * 46) * k, (14 + u * 46) * 0.6 * k, 0, 0, TAU); g.stroke();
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

// ---------------------------------------------------------------- sticker board
function miniCoin(g, x, y, r, c) {
  g.fillStyle = c[1]; g.beginPath(); g.arc(x, y + 1, r, 0, TAU); g.fill();
  g.fillStyle = c[0]; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  g.strokeStyle = c[1]; g.lineWidth = 0.9; g.beginPath(); g.arc(x, y, r * 0.68, 0, TAU); g.stroke();
}
const GOLD = ['#f3c955', '#a07818'], SILV = ['#e9ecef', '#858b93'], COPP = ['#e29a6a', '#8a4a24'];
function drawIcon(g, k, x, y, R) {
  g.save(); g.translate(x, y); const u = R / 12; g.scale(u, u);
  g.lineCap = 'round'; g.lineJoin = 'round';
  const J = JUNK.filter((j) => j.k === k)[0];
  if (J) {
    const sc = (k === 'cap' ? 9.5 : k === 'acorn' ? 10 : 10.5) / J.r;
    g.scale(sc, sc);
    const yref = k === 'cap' ? 12 : k === 'marble' ? J.r * 0.75 : 0;
    drawJunk(g, { t: J.i, side: 0, v: 0, spin: k === 'acorn' ? -0.5 : 0.6 }, 0, yref, k === 'marble' ? 1 : 0.62, 0, 0);
    g.restore(); return;
  }
  switch (k) {
    case 'pour':
      g.fillStyle = 'rgba(200,226,244,0.95)'; g.fillRect(-1, -1, 10, 12); g.strokeStyle = '#6f8a9e'; g.lineWidth = 1.2; g.strokeRect(-1, -1, 10, 12);
      miniCoin(g, 4, 8, 3.6, GOLD); miniCoin(g, 4, 4.5, 3.6, GOLD); miniCoin(g, -7, -6, 3.4, GOLD);
      g.strokeStyle = '#3d9a5a'; g.lineWidth = 2; g.beginPath(); g.moveTo(4, -3); g.quadraticCurveTo(2, -11, -3, -10); g.stroke();
      break;
    case 'rev': {
      g.strokeStyle = '#2f8fd0'; g.lineWidth = 2.8; g.beginPath(); g.arc(0, 0, 7.5, -0.3, Math.PI * 1.45); g.stroke();
      const a = -0.3, px = Math.cos(a) * 7.5, py = Math.sin(a) * 7.5, tx = Math.sin(a), ty = -Math.cos(a), nx2 = Math.cos(a), ny2 = Math.sin(a);
      g.fillStyle = '#2f8fd0'; g.beginPath(); g.moveTo(px + tx * 5, py + ty * 5); g.lineTo(px + nx2 * 4, py + ny2 * 4); g.lineTo(px - nx2 * 4, py - ny2 * 4); g.closePath(); g.fill();
      break;
    }
    case 'hiccup':
      rrect(g, -5, -7, 10, 14, 2); g.fillStyle = '#3a3a3d'; g.fill();
      g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(-3, -5, 6, 1.2);
      g.strokeStyle = '#f29a3a'; g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(7, -7); g.lineTo(10, -4); g.lineTo(7, -1); g.lineTo(10, 2); g.stroke();
      g.beginPath(); g.moveTo(-7, -7); g.lineTo(-10, -4); g.lineTo(-7, -1); g.lineTo(-10, 2); g.stroke();
      break;
    case 'knock':
      g.strokeStyle = '#8d6a48'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-11, 9); g.lineTo(11, 9); g.stroke();
      g.save(); g.translate(8, 8); g.rotate(-0.3); rrect(g, -18, -11, 18, 11, 2); g.fillStyle = '#e6e1d7'; g.fill(); g.strokeStyle = '#8d877c'; g.lineWidth = 1.2; g.stroke();
      g.fillStyle = '#7be08a'; g.beginPath(); g.arc(-12, -6, 1.8, 0, TAU); g.fill(); g.restore();
      g.strokeStyle = '#999'; g.lineWidth = 1.2; g.beginPath(); g.arc(-4, -2, 11, -2.4, -1.9); g.stroke(); g.beginPath(); g.arc(-4, -2, 14, -2.4, -1.9); g.stroke();
      break;
    case 'scatter': miniCoin(g, -6, 4, 4, GOLD); miniCoin(g, 3, 7, 4, SILV); miniCoin(g, 6, -3, 4, COPP); miniCoin(g, -2, -5, 3.6, SILV); break;
    case 'over':
      g.fillStyle = 'rgba(170,205,230,0.9)'; g.beginPath(); g.moveTo(-9, 0); g.lineTo(9, 0); g.lineTo(6, 10); g.lineTo(-6, 10); g.closePath(); g.fill();
      miniCoin(g, -4, -3, 3.6, GOLD); miniCoin(g, 3, -5, 3.6, SILV); miniCoin(g, -1, -9, 3.2, COPP); miniCoin(g, 10, 6, 3, GOLD);
      break;
    case 'jam':
      miniCoin(g, -5, 6, 4, SILV); miniCoin(g, 2, 3, 4, GOLD); miniCoin(g, -2, -2, 4, COPP); miniCoin(g, 4, -6, 4, SILV);
      g.fillStyle = '#ff9a3a'; g.beginPath(); g.arc(8, 8, 2.8, 0, TAU); g.fill();
      break;
    case 'fix':
      miniCoin(g, -2, 3, 6.5, GOLD);
      g.fillStyle = '#fff6c8'; star(g, 6, -6, 6, 0.3); g.fillStyle = '#ffd03c'; star(g, 6, -6, 3, 0.3);
      break;
    case 'fixgood':
      rrect(g, -10, -3, 8, 11, 2); g.fillStyle = '#3a3a3d'; g.fill();
      g.fillStyle = '#7be08a'; g.beginPath(); g.arc(-6, -6, 2.2, 0, TAU); g.fill();
      starShape(g, 4, 1, 8, 3.5); g.fillStyle = '#ffd03c'; g.fill();
      break;
    case 'smoke':
      g.fillStyle = '#cfd3d8';
      for (const [cx, cy, r] of [[-4, 3, 5], [3, 1, 6], [0, -5, 5], [-6, -3, 3.5]]) { g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.fill(); }
      g.fillStyle = '#f2f4f6'; g.beginPath(); g.arc(1, -2, 3, 0, TAU); g.fill();
      break;
    case 'turbo':
      g.beginPath(); g.moveTo(2, -11); g.lineTo(-6, 1); g.lineTo(-1, 1); g.lineTo(-3, 11); g.lineTo(6, -2); g.lineTo(1, -2); g.lineTo(4, -11); g.closePath();
      g.fillStyle = '#ffcc33'; g.fill(); g.strokeStyle = '#c98a00'; g.lineWidth = 1; g.stroke();
      break;
    case 'slow': // turtle
      g.fillStyle = '#9fd18a';
      g.beginPath(); g.arc(9, 2, 2.8, 0, TAU); g.fill();
      for (const lx of [-5, 4]) { g.beginPath(); g.ellipse(lx, 5.5, 2, 1.6, 0, 0, TAU); g.fill(); }
      g.beginPath(); g.moveTo(-9, 4); g.lineTo(-11, 5); g.lineTo(-8, 5.5); g.fill();
      g.fillStyle = '#5fae5a'; g.beginPath(); g.ellipse(0, 3, 8.5, 7, 0, Math.PI, TAU); g.closePath(); g.fill();
      g.strokeStyle = '#3d7d3a'; g.lineWidth = 1; g.beginPath(); g.moveTo(-4, 3); g.lineTo(-2, -1); g.lineTo(2, -1); g.lineTo(4, 3); g.moveTo(-2, -1); g.lineTo(-3, -4); g.moveTo(2, -1); g.lineTo(3, -4); g.stroke();
      g.fillStyle = '#333'; g.beginPath(); g.arc(10, 1.2, 0.7, 0, TAU); g.fill();
      break;
    case 'fast': // rabbit
      g.fillStyle = '#ffffff'; g.strokeStyle = '#bdb2aa'; g.lineWidth = 1;
      for (const s2 of [-1, 1]) { g.save(); g.translate(s2 * 3, -4); g.rotate(s2 * 0.18); g.beginPath(); g.ellipse(0, -3, 2.4, 6.5, 0, 0, TAU); g.fill(); g.stroke(); g.fillStyle = '#ffc4d0'; g.beginPath(); g.ellipse(0, -3, 1.1, 4.5, 0, 0, TAU); g.fill(); g.restore(); }
      g.fillStyle = '#ffffff'; g.beginPath(); g.arc(0, 5, 6.2, 0, TAU); g.fill(); g.stroke();
      g.fillStyle = '#333'; g.beginPath(); g.arc(-2.2, 4, 0.9, 0, TAU); g.arc(2.2, 4, 0.9, 0, TAU); g.fill();
      g.fillStyle = '#ff9fb2'; g.beginPath(); g.arc(0, 6.6, 0.9, 0, TAU); g.fill();
      break;
    case 'wrong':
      g.fillStyle = 'rgba(200,226,244,0.95)'; g.fillRect(-7, -11, 14, 22); g.strokeStyle = '#6f8a9e'; g.lineWidth = 1.2; g.strokeRect(-7, -11, 14, 22);
      for (const [yy, c] of [[8, GOLD], [5, GOLD], [2, SILV], [-1, GOLD]]) { g.fillStyle = c[1]; g.beginPath(); g.ellipse(0, yy + 1, 5.2, 2.2, 0, 0, TAU); g.fill(); g.fillStyle = c[0]; g.beginPath(); g.ellipse(0, yy, 5.2, 2.2, 0, 0, TAU); g.fill(); }
      g.strokeStyle = '#ff9a3a'; g.lineWidth = 1.3; g.beginPath(); g.ellipse(0, 2, 7.5, 3.4, 0, 0, TAU); g.stroke();
      break;
    case 'end1': case 'end2': case 'end3': {
      const n = +k[3];
      const pos = n === 1 ? [[0, 0, 9]] : n === 2 ? [[-5.5, 0, 6.2], [5.5, 0, 6.2]] : [[-7, 3, 5.2], [0, -4, 5.8], [7, 3, 5.2]];
      for (const [sx2, sy2, r] of pos) { starShape(g, sx2, sy2, r, r * 0.42); g.fillStyle = '#ffcf33'; g.fill(); g.strokeStyle = '#c98a00'; g.lineWidth = 0.8; g.stroke(); }
      break;
    }
    case 'endjunk':
      g.save(); g.scale(6.5 / JUNK[0].r, 6.5 / JUNK[0].r);
      drawJunk(g, { t: JUNK[0].i, side: 0, v: 0, spin: 0.4 }, -3 * JUNK[0].r / 6.5, 3 * JUNK[0].r / 6.5, 0.8, 0, 0);
      g.restore();
      starShape(g, 6, -5, 5.5, 2.3); g.fillStyle = '#ffcf33'; g.fill();
      break;
    case 'rainbow': {
      const cols = ['#ff6b6b', '#ffd43b', '#69db7c', '#4dabf7'];
      g.lineWidth = 2.2;
      cols.forEach((c, i) => { g.strokeStyle = c; g.beginPath(); g.arc(0, 6, 10 - i * 2.3, Math.PI, TAU); g.stroke(); });
      break;
    }
    default: break;
  }
  g.restore();
}
function renderBoard() {
  const Ly = L.board; clearLayer(Ly);
  const g = Ly.g, B = LAY.board;
  g.fillStyle = 'rgba(40,20,8,0.25)'; rrect(g, B.x + 4, B.y + 6, BW, BH, 10); g.fill();
  rrect(g, B.x, B.y, BW, BH, 10);
  g.fillStyle = vgrad(g, B.y, B.y + BH, [[0, '#d2ab7e'], [1, '#bc9466']]); g.fill();
  g.lineWidth = 6; g.strokeStyle = '#8a6646'; g.stroke();
  g.lineWidth = 1.2; g.strokeStyle = 'rgba(255,235,205,0.5)'; rrect(g, B.x + 4, B.y + 4, BW - 8, BH - 8, 7); g.stroke();
  let seed = 11;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 160; i++) { g.fillStyle = rand() < 0.5 ? 'rgba(110,70,35,0.22)' : 'rgba(255,240,210,0.22)'; g.fillRect(B.x + 6 + rand() * (BW - 12), B.y + 6 + rand() * (BH - 12), 1.6, 1.6); }
  FOUND_KEYS.forEach((k, i) => {
    const p = slotPos(i);
    if (G.found.has(k)) {
      g.fillStyle = 'rgba(60,30,10,0.3)'; g.beginPath(); g.arc(p.x + 1.5, p.y + 2.5, 14.5, 0, TAU); g.fill();
      g.fillStyle = '#fffdf7'; g.beginPath(); g.arc(p.x, p.y, 14.5, 0, TAU); g.fill();
      drawIcon(g, k, p.x, p.y, 10.5);
    } else {
      g.strokeStyle = 'rgba(95,60,30,0.38)'; g.lineWidth = 1.5; g.setLineDash([3, 4]);
      g.beginPath(); g.arc(p.x, p.y, 12, 0, TAU); g.stroke(); g.setLineDash([]);
    }
  });
  G.boardDirty = false;
}
function drawNewStickers(g) {
  for (const nf of G.newFound) {
    const i = FOUND_KEYS.indexOf(nf.k); if (i < 0) continue;
    const p = slotPos(i), u = (G.t - nf.t) / 1.2;
    const sc = 1 + 0.7 * Math.sin(Math.min(1, u * 1.6) * Math.PI) * (1 - u * 0.5);
    g.save(); g.globalCompositeOperation = 'lighter';
    g.strokeStyle = `rgba(255,240,180,${(1 - u) * 0.9})`; g.lineWidth = 3;
    g.beginPath(); g.arc(p.x, p.y, 16 + u * 30, 0, TAU); g.stroke();
    g.restore();
    g.save(); g.translate(p.x, p.y); g.scale(sc, sc);
    g.fillStyle = '#fffdf7'; g.beginPath(); g.arc(0, 0, 14.5, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(255,200,80,0.9)'; g.lineWidth = 2; g.stroke();
    drawIcon(g, nf.k, 0, 0, 10.5);
    g.restore();
  }
}

// ---------------------------------------------------------------- render
function render() {
  updateMT();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  if (G.pileDirty) renderPile();
  if (G.boardDirty) renderBoard();
  blit(L.board);
  ctx.save(); setM(ctx); drawDisc(ctx); drawControls(ctx); drawPings(ctx); ctx.restore();
  blit(L.stack);
  ctx.save(); setS(ctx); drawFlying(ctx, 'tube'); ctx.restore();
  ctx.save(); setM(ctx); drawFalling(ctx); ctx.restore();
  blit(L.track);
  ctx.save(); setM(ctx);
  drawSweep(ctx); drawPops(ctx); drawAcorn(ctx); drawTrackCoins(ctx); drawBowlCoins(ctx);
  ctx.restore();
  ctx.save(); setS(ctx); drawFlying(ctx, 'late'); ctx.restore();
  blit(L.bowlGlass);
  blit(L.glass);
  ctx.save(); setM(ctx); drawJamCoin(ctx); ctx.restore();
  ctx.save(); setS(ctx); drawDish(ctx); drawScatter(ctx); ctx.restore();
  blit(L.pile);
  setS(ctx);
  // afterglow: dim the room, then the sorted stacks shine
  if (G.phase === 'glow') {
    const dk = smooth((G.t - G.glowT) / 1.5) * 0.42;
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = `rgba(24,15,12,${dk})`; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.restore();
    blit(L.stack);
    blit(L.glass);
    ctx.save(); setM(ctx); drawGlow(ctx); drawResult(ctx); ctx.restore();
  }
  ctx.save(); setS(ctx); drawFlying(ctx, 'front'); drawPuffs(ctx); ctx.restore();
  ctx.save(); setM(ctx); drawFx(ctx); ctx.restore();
  setS(ctx);
  drawRipples(ctx);
  drawNewStickers(ctx);
  // pointing hand: shows what would help now (the heap, the switch, the stuck bowl...)
  if (G.phase === 'play') {
    const idle = G.t - Math.max(G.lastUser, 0);
    // something needs fixing: point at it after a moment even while the child keeps tapping elsewhere
    const trouble = G.jam ? G.jam.t : G.over ? G.overT : G.acorn ? G.acorn.t : -1;
    const urgent = trouble >= 0 && G.t - trouble > 2;
    const show = (G.lastUser < 0 && G.t > 0.8) || idle > 6 || urgent;
    const a = show ? nextAction() : null;
    if (a) {
      const hp = a.p;
      const start = urgent && idle <= 6 ? trouble + 2 : G.lastUser < 0 ? 0.8 : G.lastUser + 6;
      let ph;
      if (G.ghostOn) ph = clamp((G.t - G.lastGhost) / 1.5, 0, 1);
      else {
        const cyc = (G.t - start) * 0.75;
        ph = cyc - Math.floor(cyc);
        const ci = Math.floor(cyc);
        if (ci !== G.hintCycle) { G.hintCycle = ci; G.ripples.push({ x: hp.x, y: hp.y, t: 0, soft: true }); }
      }
      const pr = ph < 0.12 ? 1 : ph < 0.4 ? 1 - (ph - 0.12) / 0.28 : ph < 0.88 ? 0 : (ph - 0.88) / 0.12;
      ctx.save(); ctx.globalAlpha = smooth((G.t - start) / 0.5);
      drawHand(ctx, hp.x, hp.y, pr);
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
  for (const c of [cv, cvBg, cvRoom]) {
    c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
    c.style.width = W + 'px'; c.style.height = H + 'px';
  }
}
function resize() {
  const oldPortrait = LAY ? LAY.portrait : null;
  computeLayout();
  sizeCanvases();
  buildSprites();
  if (oldPortrait !== null && oldPortrait !== LAY.portrait) {
    relayoutPile();
    // coins lying on the table move to the new table area
    G.scatter.forEach((s2) => { const z = pickZone(); s2.x = rnd(z.x0, z.x1); s2.y = rnd(z.y0, z.y1); });
    G.scatter.sort((p, q) => p.y - q.y);
  }
  buildLayers();
  MT.css = null;
}
let rzT = 0;
window.addEventListener('resize', () => { clearTimeout(rzT); rzT = setTimeout(resize, 120); });
window.addEventListener('orientationchange', () => { clearTimeout(rzT); rzT = setTimeout(resize, 250); });
cv.addEventListener('pointerdown', onDown, { passive: false });
cv.addEventListener('pointermove', onMove);
window.addEventListener('pointerup', (e) => { AU.unlock(); release(e.pointerId); });
window.addEventListener('pointercancel', (e) => release(e.pointerId));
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
resetItems();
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

// test hooks (used by the headless checks): screen position of a target in CSS px
function client(x, y) { return { x: ox + x * s, y: oy + y * s }; }
function where(k, i) {
  const m = (x, y) => client(x + LAY.mx, y + LAY.my);
  switch (k) {
    case 'switch': return m(SWITCH.x, SWITCH.y);
    case 'dial': return m(DIAL.x, DIAL.y);
    case 'bowl': return m(MC.bowl.cx, MC.bowl.cy - 20);
    case 'tube': return m(HX[i], (TTOP[i] + YB[i]) / 2 + 20);
    case 'track': return m(i || 660, yb(i || 660) + 20);
    case 'acorn': return m(HX[AH], HY[AH] - 14);
    case 'body': return m(i || 400, 560);
    case 'item': { const s2 = dishSlot(i); return client(s2.x, s2.y); }
    case 'pile': { const h = hintPoint(); return client(h.x, h.y); }
    case 'scatter': return G.scatter[i || 0] ? client(G.scatter[i || 0].x, G.scatter[i || 0].y) : null;
    case 'puff': return G.puffs[i || 0] ? client(G.puffs[i || 0].x, G.puffs[i || 0].y) : null;
    case 'btn': return client(LAY.btn.x, LAY.btn.y);
    default: return null;
  }
}
window.__f78 = {
  G, perf, AU, LAY: () => LAY, HX, TYPES, ALL, where, nextAction,
  grabAt: (x, y) => { G.lastUser = G.t; grab({ x, y }, false); },
  fn: { grab, tapBowl, toggleSwitch, setSpeed, throwItem, pourTube, freeAcorn, pickScatter, tapTrack, knock, popPuff },
};
})();
