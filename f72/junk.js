/* f72 化石発掘 — 岩の中から出てくる「変な物」と小さな本物の化石の絵（素の Canvas 2D）
 * どれも原点中心・半径 s ぐらいに収まるように描く。光は左上から。
 */
'use strict';
var F72JUNK = (function () {
  const TAU = Math.PI * 2;
  function lin(c, x0, y0, x1, y1, st) { const g = c.createLinearGradient(x0, y0, x1, y1); st.forEach(s => g.addColorStop(s[0], s[1])); return g; }
  function rad(c, x0, y0, r0, x1, y1, r1, st) { const g = c.createRadialGradient(x0, y0, r0, x1, y1, r1); st.forEach(s => g.addColorStop(s[0], s[1])); return g; }
  function ell(c, x, y, rx, ry, rot) { c.beginPath(); c.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot || 0, 0, TAU); }
  let noShadow = false;
  function shadow(c, s, w, y) { if (noShadow) return; c.fillStyle = 'rgba(22,12,5,0.32)'; ell(c, s * 0.08, y, w, s * 0.16); c.fill(); }
  // 土がついたような点々
  function dirt(c, s, n, seed) {
    c.save(); c.globalCompositeOperation = 'source-atop';
    let a = seed * 9301 + 49297;
    const r = () => { a = (a * 9301 + 49297) % 233280; return a / 233280; };
    for (let i = 0; i < n; i++) {
      const x = (r() - 0.5) * s * 1.3, y = (r() - 0.5) * s * 1.1, rr = s * (0.03 + r() * 0.07);
      c.fillStyle = `rgba(${110 + r() * 40 | 0},${84 + r() * 30 | 0},${58 + r() * 20 | 0},${0.25 + r() * 0.3})`;
      ell(c, x, y, rr, rr * (0.6 + r() * 0.5), r() * 3); c.fill();
    }
    c.restore();
  }

  const T = {};
  // 空き缶（横倒し・少しへこんでいる）
  T.can = {
    real: false, draw(c, s) {
      const L = s * 0.92, H = s * 0.56, e = H * 0.34;
      shadow(c, s, L * 1.05, H * 1.02);
      c.save();
      c.beginPath(); c.moveTo(-L, -H); c.lineTo(L, -H); c.lineTo(L, H); c.lineTo(-L, H); c.ellipse(-L, 0, e, H, 0, Math.PI / 2, Math.PI * 1.5); c.closePath();
      c.clip();
      c.fillStyle = lin(c, 0, -H, 0, H, [[0, '#7a1a16'], [0.18, '#e2483c'], [0.32, '#f6a090'], [0.45, '#d83a30'], [0.85, '#8e2018'], [1, '#5c120e']]);
      c.fillRect(-L - e, -H, L * 2 + e, H * 2);
      // 白い帯
      c.fillStyle = lin(c, 0, -H, 0, H, [[0, '#9a948c'], [0.3, '#fffaf0'], [0.5, '#e8e2d6'], [1, '#77716a']]);
      c.fillRect(-L * 0.38, -H, L * 0.5, H * 2);
      c.fillStyle = 'rgba(200,40,30,0.85)';
      ell(c, -L * 0.13, 0, L * 0.11, H * 0.45); c.fill();
      // 銀色のふち
      c.fillStyle = lin(c, 0, -H, 0, H, [[0, '#6c6c6c'], [0.3, '#f0f0f0'], [0.6, '#a8a8a8'], [1, '#505050']]);
      c.fillRect(-L - e, -H, e + L * 0.08, H * 2);
      c.fillRect(L * 0.9, -H, L * 0.1, H * 2);
      // へこみ
      c.fillStyle = 'rgba(60,10,8,0.35)'; ell(c, L * 0.45, -H * 0.25, L * 0.16, H * 0.32, 0.4); c.fill();
      c.fillStyle = 'rgba(255,220,210,0.35)'; ell(c, L * 0.5, -H * 0.05, L * 0.09, H * 0.12, 0.4); c.fill();
      c.restore();
      // 飲み口側（右）：中は空っぽ
      c.fillStyle = lin(c, L - e, -H, L + e, H, [[0, '#e8e8e8'], [0.5, '#9a9a9a'], [1, '#585858']]);
      ell(c, L, 0, e, H); c.fill();
      c.fillStyle = rad(c, L + e * 0.2, H * 0.2, 0, L, 0, H, [[0, '#4a3a30'], [1, '#1c1410']]);
      ell(c, L, 0, e * 0.78, H * 0.86); c.fill();
      dirt(c, s, 7, 3);
    }
  };
  // ゴムのアヒル
  T.duck = {
    real: false, draw(c, s) {
      shadow(c, s, s * 0.85, s * 0.72);
      const Y = [[0, '#fff6b0'], [0.45, '#ffd53a'], [1, '#c98a08']];
      c.fillStyle = rad(c, -s * 0.3, -s * 0.05, s * 0.05, 0, s * 0.2, s * 0.95, Y);
      c.beginPath(); c.moveTo(-s * 0.9, -s * 0.15); c.quadraticCurveTo(-s * 0.7, s * 0.05, -s * 0.55, s * 0.05);
      c.ellipse(0, s * 0.22, s * 0.8, s * 0.48, 0, Math.PI * 0.95, Math.PI * 2.05, true);
      c.quadraticCurveTo(s * 0.2, -s * 0.1, -s * 0.2, -s * 0.05); c.quadraticCurveTo(-s * 0.6, -s * 0.05, -s * 0.9, -s * 0.15); c.fill();
      ell(c, 0, s * 0.22, s * 0.8, s * 0.48); c.fill();
      // 頭
      c.fillStyle = rad(c, s * 0.15, -s * 0.62, s * 0.03, s * 0.32, -s * 0.4, s * 0.48, Y);
      ell(c, s * 0.32, -s * 0.4, s * 0.38, s * 0.36); c.fill();
      // くちばし
      c.fillStyle = lin(c, 0, -s * 0.45, 0, -s * 0.15, [[0, '#ffb04a'], [1, '#e06a10']]);
      c.beginPath(); c.moveTo(s * 0.62, -s * 0.42); c.quadraticCurveTo(s * 0.98, -s * 0.38, s * 0.95, -s * 0.24); c.quadraticCurveTo(s * 0.8, -s * 0.16, s * 0.6, -s * 0.24); c.closePath(); c.fill();
      // 目
      c.fillStyle = '#2a1a10'; ell(c, s * 0.42, -s * 0.5, s * 0.065, s * 0.075); c.fill();
      c.fillStyle = '#fff'; ell(c, s * 0.44, -s * 0.53, s * 0.022, s * 0.022); c.fill();
      // 羽
      c.strokeStyle = 'rgba(190,120,0,0.6)'; c.lineWidth = s * 0.05; c.lineCap = 'round';
      c.beginPath(); c.moveTo(-s * 0.35, s * 0.1); c.quadraticCurveTo(-s * 0.05, s * 0.4, s * 0.3, s * 0.16); c.stroke();
      dirt(c, s, 5, 7);
    }
  };
  // 古いながぐつ
  T.boot = {
    real: false, draw(c, s) {
      shadow(c, s, s * 0.85, s * 0.86);
      c.fillStyle = lin(c, -s * 0.5, 0, s * 0.3, 0, [[0, '#7fae62'], [0.35, '#4f8a3a'], [1, '#26501c']]);
      c.beginPath();
      c.moveTo(-s * 0.5, -s * 0.85); c.lineTo(s * 0.12, -s * 0.85); c.lineTo(s * 0.14, s * 0.18);
      c.quadraticCurveTo(s * 0.86, s * 0.22, s * 0.86, s * 0.6); c.lineTo(s * 0.86, s * 0.72); c.lineTo(-s * 0.52, s * 0.72); c.closePath(); c.fill();
      // 口のふち
      c.fillStyle = lin(c, 0, -s * 0.95, 0, -s * 0.72, [[0, '#9ccc7a'], [1, '#3c6a2a']]);
      ell(c, -s * 0.19, -s * 0.85, s * 0.33, s * 0.09); c.fill();
      c.fillStyle = '#18300f'; ell(c, -s * 0.19, -s * 0.85, s * 0.27, s * 0.055); c.fill();
      // 底
      c.fillStyle = '#3a2a1c'; c.fillRect(-s * 0.54, s * 0.66, s * 1.42, s * 0.12);
      // 光
      c.strokeStyle = 'rgba(230,255,210,0.45)'; c.lineWidth = s * 0.07; c.lineCap = 'round';
      c.beginPath(); c.moveTo(-s * 0.38, -s * 0.68); c.lineTo(-s * 0.38, s * 0.45); c.stroke();
      dirt(c, s, 10, 11);
    }
  };
  // ばね
  T.spring = {
    real: false, draw(c, s) {
      shadow(c, s, s * 0.5, s * 0.86);
      const n = 7, top = -s * 0.8, bot = s * 0.75, rx = s * 0.42, ry = s * 0.12;
      c.lineCap = 'round';
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < n; i++) {
          const y = top + (bot - top) * (i + 0.5) / n;
          c.beginPath();
          if (pass === 0) c.ellipse(0, y, rx, ry, -0.12, Math.PI, TAU);
          else c.ellipse(0, y, rx, ry, -0.12, 0, Math.PI);
          c.strokeStyle = pass === 0 ? '#5e5e62' : lin(c, -rx, 0, rx, 0, [[0, '#d8d8dc'], [0.3, '#ffffff'], [0.7, '#9a9aa0'], [1, '#606066']]);
          c.lineWidth = s * 0.1; c.stroke();
        }
      }
    }
  };
  // 王冠（びんのふた）
  T.cap = {
    real: false, draw(c, s) {
      shadow(c, s, s * 0.7, s * 0.6);
      const n = 21, R0 = s * 0.7, R1 = s * 0.6;
      c.beginPath();
      for (let i = 0; i <= n * 2; i++) { const a = i / (n * 2) * TAU, r = i % 2 ? R1 : R0; c.lineTo(Math.cos(a) * r, Math.sin(a) * r * 0.92); }
      c.fillStyle = lin(c, -R0, -R0, R0, R0, [[0, '#f4f4f0'], [0.5, '#a4a29c'], [1, '#5a5852']]); c.fill();
      c.fillStyle = rad(c, -s * 0.15, -s * 0.18, 0, 0, 0, R1 * 0.9, [[0, '#ff8a6a'], [0.6, '#d0281c'], [1, '#8a1610']]);
      ell(c, 0, 0, R1 * 0.86, R1 * 0.8); c.fill();
      c.strokeStyle = 'rgba(255,250,235,0.9)'; c.lineWidth = s * 0.07;
      ell(c, 0, 0, R1 * 0.5, R1 * 0.46); c.stroke();
      c.fillStyle = 'rgba(255,255,255,0.5)'; ell(c, -s * 0.2, -s * 0.24, s * 0.16, s * 0.08, -0.6); c.fill();
    }
  };
  // コイン
  T.coin = {
    real: false, draw(c, s) {
      shadow(c, s, s * 0.66, s * 0.62);
      const r = s * 0.62;
      c.fillStyle = lin(c, -r, -r, r, r, [[0, '#fff2b0'], [0.35, '#e6b840'], [0.7, '#b07a10'], [1, '#6e4a08']]);
      ell(c, 0, 0, r, r); c.fill();
      c.strokeStyle = 'rgba(110,70,8,0.7)'; c.lineWidth = s * 0.05; ell(c, 0, 0, r * 0.82, r * 0.82); c.stroke();
      // ほしの浮き彫り
      c.beginPath();
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i / 10 * TAU, rr = i % 2 ? r * 0.24 : r * 0.55; c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      c.closePath();
      c.fillStyle = 'rgba(150,100,10,0.55)'; c.fill();
      c.save(); c.translate(-s * 0.03, -s * 0.03); c.fillStyle = 'rgba(255,240,170,0.55)'; c.fill(); c.restore();
      c.fillStyle = 'rgba(255,255,240,0.6)'; ell(c, -r * 0.4, -r * 0.45, r * 0.25, r * 0.1, -0.7); c.fill();
    }
  };
  // ビー玉
  T.marble = {
    real: false, draw(c, s) {
      shadow(c, s, s * 0.55, s * 0.55);
      const r = s * 0.55;
      c.fillStyle = rad(c, -r * 0.3, -r * 0.35, r * 0.1, 0, 0, r, [[0, 'rgba(230,250,255,0.95)'], [0.6, 'rgba(120,200,230,0.85)'], [1, 'rgba(40,110,150,0.95)']]);
      ell(c, 0, 0, r, r); c.fill();
      c.save(); ell(c, 0, 0, r * 0.95, r * 0.95); c.clip();
      c.lineCap = 'round';
      c.strokeStyle = 'rgba(20,90,200,0.8)'; c.lineWidth = r * 0.22;
      c.beginPath(); c.moveTo(-r, r * 0.2); c.bezierCurveTo(-r * 0.3, -r * 0.5, r * 0.2, r * 0.6, r, -r * 0.2); c.stroke();
      c.strokeStyle = 'rgba(255,255,255,0.7)'; c.lineWidth = r * 0.08;
      c.beginPath(); c.moveTo(-r, r * 0.35); c.bezierCurveTo(-r * 0.3, -r * 0.3, r * 0.2, r * 0.75, r, 0); c.stroke();
      c.restore();
      c.fillStyle = 'rgba(255,255,255,0.9)'; ell(c, -r * 0.38, -r * 0.42, r * 0.22, r * 0.13, -0.7); c.fill();
      c.fillStyle = 'rgba(200,250,255,0.4)'; ell(c, r * 0.3, r * 0.45, r * 0.3, r * 0.12, -0.5); c.fill();
    }
  };
  // 恐竜のおもちゃ
  T.dino = {
    real: false, draw(c, s) {
      shadow(c, s, s * 0.9, s * 0.78);
      const G = lin(c, 0, -s, 0, s * 0.7, [[0, '#9be07a'], [0.5, '#4cae3c'], [1, '#22661c']]);
      c.fillStyle = G;
      // しっぽ
      c.beginPath(); c.moveTo(-s * 0.2, -s * 0.05); c.quadraticCurveTo(-s * 0.7, s * 0.0, -s * 0.98, s * 0.3); c.quadraticCurveTo(-s * 0.6, s * 0.3, -s * 0.2, s * 0.32); c.closePath(); c.fill();
      // あし
      for (const lx of [-s * 0.32, -s * 0.12, s * 0.16, s * 0.34]) { c.beginPath(); c.roundRect ? c.roundRect(lx - s * 0.08, s * 0.2, s * 0.16, s * 0.5, s * 0.06) : c.rect(lx - s * 0.08, s * 0.2, s * 0.16, s * 0.5); c.fill(); }
      // からだ
      ell(c, 0, s * 0.12, s * 0.5, s * 0.32); c.fill();
      // くび・あたま
      c.beginPath(); c.moveTo(s * 0.25, s * 0.05); c.quadraticCurveTo(s * 0.45, -s * 0.4, s * 0.52, -s * 0.72); c.lineTo(s * 0.7, -s * 0.66); c.quadraticCurveTo(s * 0.6, -s * 0.3, s * 0.46, s * 0.15); c.closePath(); c.fill();
      ell(c, s * 0.68, -s * 0.74, s * 0.2, s * 0.13, 0.15); c.fill();
      c.fillStyle = '#1c2a10'; ell(c, s * 0.72, -s * 0.78, s * 0.035, s * 0.04); c.fill();
      c.strokeStyle = 'rgba(20,60,10,0.7)'; c.lineWidth = s * 0.025; c.beginPath(); c.arc(s * 0.74, -s * 0.72, s * 0.08, 0.3, 1.4); c.stroke();
      // せなかのとげ
      c.fillStyle = '#e8c640';
      for (let i = 0; i < 4; i++) { const x = -s * 0.3 + i * s * 0.17, y = -s * 0.18 + Math.abs(i - 1.5) * s * 0.03; c.beginPath(); c.moveTo(x - s * 0.06, y + s * 0.04); c.lineTo(x, y - s * 0.1); c.lineTo(x + s * 0.06, y + s * 0.04); c.fill(); }
      c.fillStyle = 'rgba(230,255,210,0.35)'; ell(c, -s * 0.1, -s * 0.02, s * 0.3, s * 0.08, -0.15); c.fill();
      dirt(c, s, 5, 5);
    }
  };
  // サメの歯（本物の化石）：幅の広い三角の歯と、茶色い根
  T.tooth = {
    real: true, draw(c, s) {
      shadow(c, s, s * 0.62, s * 0.74);
      // 根
      c.fillStyle = lin(c, 0, s * 0.25, 0, s * 0.72, [[0, '#b89068'], [1, '#6e5034']]);
      c.beginPath(); c.moveTo(-s * 0.66, s * 0.3); c.quadraticCurveTo(-s * 0.66, s * 0.7, -s * 0.28, s * 0.66); c.quadraticCurveTo(0, s * 0.48, s * 0.28, s * 0.66); c.quadraticCurveTo(s * 0.66, s * 0.7, s * 0.66, s * 0.3); c.closePath(); c.fill();
      // 歯の部分（ふちに細かいぎざぎざ）
      const tipX = s * 0.08, tipY = -s * 0.86, n = 14;
      c.beginPath(); c.moveTo(-s * 0.62, s * 0.34);
      for (let i = 1; i < n; i++) {
        const u = i / n, x = -s * 0.62 + (tipX + s * 0.62) * u - Math.sin(u * Math.PI) * s * 0.08, y = s * 0.34 + (tipY - s * 0.34) * u;
        c.lineTo(x + (i % 2 ? -s * 0.025 : 0), y);
      }
      c.lineTo(tipX, tipY);
      for (let i = n - 1; i > 0; i--) {
        const u = i / n, x = s * 0.62 + (tipX - s * 0.62) * u + Math.sin(u * Math.PI) * s * 0.04, y = s * 0.34 + (tipY - s * 0.34) * u;
        c.lineTo(x + (i % 2 ? s * 0.025 : 0), y);
      }
      c.lineTo(s * 0.62, s * 0.34); c.quadraticCurveTo(0, s * 0.22, -s * 0.62, s * 0.34); c.closePath();
      c.fillStyle = lin(c, -s * 0.6, -s * 0.6, s * 0.6, s * 0.4, [[0, '#9aa0ae'], [0.4, '#5c6070'], [0.75, '#3a3c48'], [1, '#22232c']]); c.fill();
      c.strokeStyle = 'rgba(20,20,28,0.55)'; c.lineWidth = s * 0.03; c.stroke();
      // つや
      c.fillStyle = 'rgba(235,240,255,0.5)';
      c.beginPath(); c.moveTo(-s * 0.36, s * 0.2); c.quadraticCurveTo(-s * 0.2, -s * 0.3, tipX - s * 0.02, tipY + s * 0.18); c.quadraticCurveTo(-s * 0.08, -s * 0.2, -s * 0.2, s * 0.2); c.closePath(); c.fill();
    }
  };
  // 三葉虫（本物の化石）
  T.trilobite = {
    real: true, draw(c, s) {
      shadow(c, s, s * 0.58, s * 0.86);
      const S = lin(c, -s, -s, s, s, [[0, '#cbb89a'], [0.5, '#8c7658'], [1, '#54442e']]);
      c.fillStyle = S;
      ell(c, 0, s * 0.05, s * 0.55, s * 0.82); c.fill();
      // 頭
      c.fillStyle = lin(c, 0, -s * 0.8, 0, -s * 0.3, [[0, '#d8c6a6'], [1, '#8a7456']]);
      c.beginPath(); c.ellipse(0, -s * 0.42, s * 0.6, s * 0.38, 0, Math.PI, TAU); c.closePath(); c.fill();
      // 目
      c.fillStyle = '#5a4a34'; ell(c, -s * 0.26, -s * 0.5, s * 0.08, s * 0.06); c.fill(); ell(c, s * 0.26, -s * 0.5, s * 0.08, s * 0.06); c.fill();
      // 中央の盛り上がり
      c.fillStyle = lin(c, -s * 0.15, 0, s * 0.15, 0, [[0, '#e6d6b8'], [1, '#8a7658']]);
      ell(c, 0, s * 0.08, s * 0.14, s * 0.62); c.fill();
      // 体節
      c.strokeStyle = 'rgba(60,44,26,0.65)'; c.lineWidth = s * 0.035;
      for (let i = 0; i < 8; i++) {
        const y = -s * 0.28 + i * s * 0.12, w = s * 0.55 * Math.sqrt(Math.max(0, 1 - Math.pow((y - s * 0.05) / (s * 0.82), 2)));
        c.beginPath(); c.moveTo(-w * 0.95, y + s * 0.04); c.quadraticCurveTo(0, y - s * 0.04, w * 0.95, y + s * 0.04); c.stroke();
      }
      c.strokeStyle = 'rgba(255,245,220,0.35)'; c.lineWidth = s * 0.02;
      for (let i = 0; i < 8; i++) { const y = -s * 0.3 + i * s * 0.12; c.beginPath(); c.moveTo(-s * 0.35, y + s * 0.03); c.quadraticCurveTo(0, y - s * 0.05, s * 0.35, y + s * 0.03); c.stroke(); }
    }
  };
  // 骨（本物の化石）
  T.bone = {
    real: true, draw(c, s) {
      shadow(c, s, s * 0.95, s * 0.5);
      c.save(); c.rotate(-0.35);
      const shape = (g) => {
        c.beginPath(); c.rect(-s * 0.7, -s * 0.13 - g, s * 1.4, s * 0.26 + g * 2); c.fill();
        for (const ex of [-s * 0.72, s * 0.72]) for (const ey of [-s * 0.16, s * 0.16]) { ell(c, ex, ey, s * 0.2 + g, s * 0.2 + g); c.fill(); }
      };
      c.fillStyle = 'rgba(110,86,52,0.85)'; shape(s * 0.035);   // ふち
      c.fillStyle = lin(c, 0, -s * 0.38, 0, s * 0.38, [[0, '#fff8e6'], [0.4, '#eadabb'], [0.8, '#c2aa80'], [1, '#9a8258']]);
      shape(0);
      c.fillStyle = 'rgba(255,255,255,0.5)';
      c.fillRect(-s * 0.6, -s * 0.09, s * 1.2, s * 0.05);
      ell(c, -s * 0.78, -s * 0.24, s * 0.07, s * 0.05); c.fill(); ell(c, s * 0.66, -s * 0.24, s * 0.07, s * 0.05); c.fill();
      c.strokeStyle = 'rgba(120,96,60,0.55)'; c.lineWidth = s * 0.025;
      c.beginPath(); c.moveTo(-s * 0.2, -s * 0.12); c.lineTo(-s * 0.12, 0); c.lineTo(-s * 0.18, s * 0.1); c.stroke();
      c.restore();
    }
  };

  const LIST = ['can', 'duck', 'boot', 'spring', 'cap', 'coin', 'marble', 'dino', 'tooth', 'trilobite', 'bone'];
  // 種類ごとの、叩いたときの動き
  const REACT = { can: 'roll', duck: 'squeak', boot: 'hop', spring: 'boing', cap: 'spin', coin: 'flip', marble: 'roll', dino: 'wobble', tooth: 'shine', trilobite: 'shine', bone: 'shine' };

  // withShadow=false なら地面の影を描かない（影は動きに合わせて別に描く）
  function sprite(type, s, withShadow) {
    const n = Math.ceil(s * 2.4) + 4;
    const cv = document.createElement('canvas'); cv.width = cv.height = n;
    const c = cv.getContext('2d');
    c.translate(n / 2, n / 2);
    noShadow = !withShadow;
    T[type].draw(c, s);
    noShadow = false;
    return cv;
  }
  // 収集棚用：シルエット（まだ見つけていない物）
  function silhouette(src) {
    const cv = document.createElement('canvas'); cv.width = src.width; cv.height = src.height;
    const c = cv.getContext('2d');
    c.drawImage(src, 0, 0);
    c.globalCompositeOperation = 'source-in';
    c.fillStyle = 'rgba(255,238,210,0.75)'; c.fillRect(0, 0, cv.width, cv.height);
    return cv;
  }
  return { LIST, REACT, T, sprite, silhouette, isReal: t => !!(T[t] && T[t].real) };
})();
