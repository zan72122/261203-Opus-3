'use strict';
// 遊びの描画：水たまり・溝・穴・池・石のせき・シャベル・ハス・アシ・カモ・太陽・図鑑のバッジ
(function () {
  const U = F85.U, W = F85.W, Rv = F85.Rv;
  const FX = {};
  F85.FX = FX;
  const tmp = {};
  const jumps = [], flyers = [];

  FX.reset = function () { jumps.length = 0; flyers.length = 0; };
  const FLC = ['250,236,120', '245,180,205', '250,250,245'];

  function blob(g, x, y, r, rad, rot) {
    const n = rad.length;
    const px = (k) => x + Math.cos(rot + (k / n) * 6.2832) * r * rad[k % n];
    const py = (k) => y + Math.sin(rot + (k / n) * 6.2832) * r * rad[k % n];
    g.beginPath();
    g.moveTo((px(0) + px(1)) / 2, (py(0) + py(1)) / 2);
    for (let k = 1; k <= n; k++) g.quadraticCurveTo(px(k), py(k), (px(k) + px(k + 1)) / 2, (py(k) + py(k + 1)) / 2);
    g.closePath();
  }
  FX.blob = blob;
  function blobP(ph, x, y, r, rad, rot) {
    const n = rad.length;
    const px = (k) => x + Math.cos(rot + (k / n) * 6.2832) * r * rad[k % n];
    const py = (k) => y + Math.sin(rot + (k / n) * 6.2832) * r * rad[k % n];
    ph.moveTo((px(0) + px(1)) / 2, (py(0) + py(1)) / 2);
    for (let k = 1; k <= n; k++) ph.quadraticCurveTo(px(k), py(k), (px(k) + px(k + 1)) / 2, (py(k) + py(k + 1)) / 2);
    ph.closePath();
  }

  // ---------- 川より下：水びたしのあと・水たまり・溝・穴 ----------
  FX.under = function (g, st, time) {
    const Gm = F85.Gm;
    // 泥のしみ（水が引いたあと）
    for (const pd of Gm.puddles) {
      if (pd.stain < 0.02) continue;
      g.fillStyle = `rgba(96,82,52,${(0.2 * pd.stain).toFixed(3)})`;
      blob(g, pd.x, pd.y, pd.rMax * (0.55 + 0.45 * pd.stain), pd.rad, pd.rot);
      g.fill();
    }
    // 片付けたあとに咲いた花
    for (const b of Gm.blooms) {
      const a = Math.min(1, b.t / 1.2);
      let sd = b.seed;
      for (let k = 0; k < 16; k++) {
        sd = (sd * 9301 + 49297) % 233280;
        const an = (sd / 233280) * 6.283;
        sd = (sd * 9301 + 49297) % 233280;
        const rr = Math.sqrt(sd / 233280) * b.r;
        g.fillStyle = `rgba(${FLC[k % 3]},${(0.9 * a).toFixed(3)})`;
        g.beginPath(); g.arc(b.x + Math.cos(an) * rr, b.y + Math.sin(an) * rr, 1.8 * a + 0.5, 0, 6.283); g.fill();
      }
    }
    // あふれている間は、川のまわりが一面の濁り水になる（雨がやむと川へもどる）
    const ov = U.clamp((Gm.wl - Gm.K.FLOOD) / 0.22, 0, 1);
    if (ov > 0.01) {
      const w = Rv.width(st);
      g.lineCap = 'round'; g.lineJoin = 'round';
      const paths = [W.cur];
      if (st.b > 0.2) paths.push(W.S);
      for (const [ex, col] of [[22, 'rgba(70,74,44,0.3)'], [0, 'rgba(118,114,84,0.88)']]) {
        g.strokeStyle = col;
        g.lineWidth = w + 210 * ov + ex;
        for (const p of paths) {
          g.beginPath(); g.moveTo(p.x[0], p.y[0]);
          for (let i = 3; i < p.n; i += 3) g.lineTo(p.x[i], p.y[i]);
          g.stroke();
        }
      }
    }
    // 水たまり（重なると一枚の水面になる）
    let any = false;
    const rim = new Path2D(), wat = new Path2D(), shn = new Path2D();
    for (const pd of Gm.puddles) {
      if (pd.r < 1) continue;
      any = true;
      blobP(rim, pd.x, pd.y, pd.r + 6, pd.rad, pd.rot);
      blobP(wat, pd.x, pd.y, pd.r, pd.rad, pd.rot);
      blobP(shn, pd.x + pd.r * 0.06, pd.y + pd.r * 0.08, pd.r * 0.6, pd.rad, pd.rot + 1);
    }
    if (any) {
      g.fillStyle = 'rgba(70,74,44,0.22)';
      g.fill(rim);
      g.fillStyle = 'rgba(118,114,84,0.88)';
      g.fill(wat);
      g.fillStyle = 'rgba(84,86,62,0.3)';
      g.fill(shn);
      if (Rv.wpat) {
        g.globalAlpha = 0.35;
        g.fillStyle = Rv.wpat;
        g.fill(wat);
        g.globalAlpha = 1;
      }
    }
    // 水面のふちの光（水に見えるように）
    if (any) {
      g.strokeStyle = 'rgba(230,238,240,0.35)';
      g.lineWidth = 1.6;
      g.beginPath();
      for (const pd of Gm.puddles) {
        if (pd.r < 6) continue;
        const a0 = pd.rot + 3.6, rr = pd.r * 0.78;
        g.moveTo(pd.x + Math.cos(a0) * rr, pd.y + Math.sin(a0) * rr);
        g.arc(pd.x, pd.y, rr, a0, a0 + 1.1);
      }
      g.stroke();
    }
    for (const pd of Gm.puddles) {
      if (pd.r < 1 || pd.drain <= 0) continue;
      // ぬけていく渦
      g.strokeStyle = `rgba(240,235,215,${(0.6 * pd.drain).toFixed(3)})`;
      g.lineWidth = 1.4;
      g.beginPath();
      for (let k = 0; k < 26; k++) {
        const a = k * 0.5 + time * 6, rr = (k / 26) * pd.r * 0.7;
        const x = pd.x + Math.cos(a) * rr, y = pd.y + Math.sin(a) * rr;
        if (k === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.stroke();
    }
    // 掘った溝（まんなか・すみ）：両方の岸から内へのびる
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const s of ['mid', 'corner']) {
      const dg = Gm.digs[s];
      if (dg <= 0.001 || (W.site === s && Gm.phase !== 'meander' && Gm.b > 0.9)) continue;
      const p = W.chutes[s];
      const n = p.n - 1;
      const a1 = Math.floor(n * Math.min(0.5, dg / 2)), b0 = Math.ceil(n * (1 - Math.min(0.5, dg / 2)));
      for (const [i0, i1] of [[0, a1], [b0, n]]) {
        if (i1 - i0 < 1) continue;
        g.strokeStyle = 'rgba(150,122,80,0.9)'; g.lineWidth = 27; strokeP(g, p, i0, i1);
        g.strokeStyle = '#6b5436'; g.lineWidth = 19; strokeP(g, p, i0, i1);
        g.strokeStyle = '#4e3d27'; g.lineWidth = 9; strokeP(g, p, i0, i1);
        // 川から水がしみこむ
        const wi = i0 === 0 ? [0, Math.min(i1, i0 + Math.round((i1 - i0) * 0.7))] : [Math.max(i0, i1 - Math.round((i1 - i0) * 0.7)), i1];
        g.strokeStyle = 'rgba(110,140,140,0.85)'; g.lineWidth = 6; strokeP(g, p, wi[0], wi[1]);
      }
      // 掘った土の山
      g.fillStyle = 'rgba(122,98,62,0.9)';
      for (let i = 3; i < n; i += 7) {
        if (i > a1 && i < b0) continue;
        for (const sd of [-1, 1]) {
          const o = sd * (17 + ((i * 13) % 5));
          g.beginPath(); g.arc(p.x[i] + p.nx[i] * o, p.y[i] + p.ny[i] * o, 3.2 + ((i * 7) % 3), 0, 6.283); g.fill();
        }
      }
    }
    // 首を掘ったあと
    if (Gm.digNeck > 0.01 && Gm.phase === 'meander') {
      const p = W.SN, n = p.n - 1;
      const i0 = Math.floor(n * 0.32), i1 = Math.ceil(n * 0.68);
      g.strokeStyle = `rgba(110,86,54,${(0.85 * Gm.digNeck).toFixed(3)})`;
      g.lineWidth = 8 + 12 * Gm.digNeck;
      strokeP(g, p, i0, i1);
      g.strokeStyle = `rgba(78,61,39,${(0.9 * Gm.digNeck).toFixed(3)})`;
      g.lineWidth = 4 + 6 * Gm.digNeck;
      strokeP(g, p, i0, i1);
    }
    // 川べりの穴
    for (const h of Gm.holes) {
      if (h.pond && h.pond.fill > 0.9) continue;
      g.fillStyle = 'rgba(140,112,72,0.95)';
      g.beginPath(); g.arc(h.x, h.y, h.r + 5, 0, 6.283); g.fill();
      g.fillStyle = '#5a4630';
      g.beginPath(); g.arc(h.x, h.y, h.r, 0, 6.283); g.fill();
      g.fillStyle = '#433320';
      g.beginPath(); g.arc(h.x + 1.5, h.y + 1.5, h.r * 0.6, 0, 6.283); g.fill();
    }
  };

  function strokeP(g, p, i0, i1) {
    g.beginPath();
    g.moveTo(p.x[i0], p.y[i0]);
    for (let i = i0 + 1; i <= i1; i++) g.lineTo(p.x[i], p.y[i]);
    g.stroke();
  }

  // ---------- 池（せき止め池・まる池・まっすぐ池） ----------
  function waterCols(st, calm) {
    const C = Rv.C;
    const m = st.mud * (1 - calm);
    const e = U.mixc(U.mixc(C.edge, C.medge, m), C.ledge, calm);
    const s = U.mixc(U.mixc(C.sh, C.msh, m), C.lsh, calm);
    const d = U.mixc(U.mixc(C.dp, C.mdp, m), C.ldp, calm);
    return [e, s, d];
  }
  FX.ponds = function (g, st, time, tex) {
    const Gm = F85.Gm;
    for (const po of Gm.ponds) {
      if (po.fill <= 0.01) continue;
      const calm = U.smooth(0.3, 1, po.fill) * 0.9;
      const [e, s, d] = waterCols(st, calm);
      if (po.kind === 'straight') { straightPond(g, po, e, s, d, tex); continue; }
      const f = Math.sqrt(po.fill);
      // 川からの水路
      if (po.lx !== undefined) {
        g.lineCap = 'round';
        if (!tex) {
          g.strokeStyle = U.css(Rv.C.mud, 0.6); g.lineWidth = 14 * f + 4;
          g.beginPath(); g.moveTo(po.lx, po.ly); g.lineTo(po.x, po.y); g.stroke();
        }
        g.strokeStyle = U.css(e); g.lineWidth = 10 * f;
        g.beginPath(); g.moveTo(po.lx, po.ly); g.lineTo(po.x, po.y); g.stroke();
        if (tex) {
          g.globalCompositeOperation = 'destination-out';
          g.strokeStyle = 'rgba(0,0,0,0.85)';
          g.stroke();
          g.globalCompositeOperation = 'source-over';
        }
      }
      g.fillStyle = U.css(Rv.C.wet, 0.45);
      blob(g, po.x, po.y, po.r * f + 7, po.rad, po.rot); g.fill();
      g.fillStyle = U.css(Rv.C.mud, 0.6);
      blob(g, po.x, po.y, po.r * f + 3, po.rad, po.rot); g.fill();
      g.fillStyle = U.css(e);
      blob(g, po.x, po.y, po.r * f, po.rad, po.rot); g.fill();
      g.fillStyle = U.css(s);
      blob(g, po.x, po.y, po.r * f * 0.78, po.rad, po.rot); g.fill();
      g.fillStyle = U.css(U.mixc(s, d, 0.75));
      blob(g, po.x + 2, po.y + 2, po.r * f * 0.45, po.rad, po.rot + 0.5); g.fill();
      if (tex) {
        g.globalCompositeOperation = 'destination-out';
        g.fillStyle = 'rgba(0,0,0,0.85)';
        blob(g, po.x, po.y, po.r * f * 0.92, po.rad, po.rot); g.fill();
        g.globalCompositeOperation = 'source-over';
      } else {
        g.fillStyle = 'rgba(205,220,230,0.12)';
        blob(g, po.x - po.r * 0.15, po.y - po.r * 0.2, po.r * f * 0.55, po.rad, po.rot + 2); g.fill();
        if (po.fill < 1) {
          // 水が入ってくるあわ
          g.fillStyle = 'rgba(240,240,225,0.6)';
          for (let k = 0; k < 6; k++) {
            const a = time * 2 + k * 1.05, rr = po.r * f * (0.3 + 0.5 * ((k * 0.37 + time * 0.4) % 1));
            g.beginPath(); g.arc(po.x + Math.cos(a) * rr, po.y + Math.sin(a) * rr, 1.6, 0, 6.283); g.fill();
          }
        }
      }
    }
  };
  function straightPond(g, po, e, s, d, tex) {
    const p = po.path, f = po.fill;
    const i0 = po.i0, i1 = po.i1, n = i1 - i0;
    const hw = (i, k) => W.W0 * k * f * Math.sin(Math.PI * U.clamp((i - i0) / n, 0, 1)) ** 0.5;
    for (const [k, col] of [[0.62, U.css(Rv.C.mud, 0.6)], [0.5, U.css(e)], [0.38, U.css(s)], [0.2, U.css(U.mixc(s, d, 0.7))]]) {
      g.fillStyle = col;
      g.fill(Rv.ribbon(p, i0, i1, (i) => hw(i, k), (i) => hw(i, k)));
    }
    if (tex) {
      g.globalCompositeOperation = 'destination-out';
      g.fillStyle = 'rgba(0,0,0,0.85)';
      g.fill(Rv.ribbon(p, i0, i1, (i) => hw(i, 0.46), (i) => hw(i, 0.46)));
      g.globalCompositeOperation = 'source-over';
    }
  }

  // ---------- 湖の飾り：ハス・アシ ----------
  FX.lakeDeco = function (g, st, time, tau, full) {
    const Gm = F85.Gm;
    const age = full ? 99 : tau - Gm.lakeT;
    for (const l of Gm.lilies) {
      const a = U.smooth(l.d, l.d + 1.2, age);
      if (a <= 0) continue;
      const r = l.r * a;
      g.fillStyle = 'rgb(72,118,50)';
      g.beginPath(); g.moveTo(l.x, l.y); g.arc(l.x, l.y, r, l.a + 0.35, l.a + 6.0); g.closePath(); g.fill();
      g.fillStyle = 'rgba(150,190,100,0.5)';
      g.beginPath(); g.arc(l.x - r * 0.2, l.y - r * 0.2, r * 0.45, 0, 6.283); g.fill();
      if (l.fl && a > 0.8) {
        g.fillStyle = '#f2b8d0';
        g.beginPath(); g.arc(l.x + r * 0.2, l.y + r * 0.1, r * 0.55, 0, 6.283); g.fill();
        g.fillStyle = '#ffe9a8';
        g.beginPath(); g.arc(l.x + r * 0.2, l.y + r * 0.1, r * 0.2, 0, 6.283); g.fill();
      }
    }
    for (const rd of Gm.reeds) {
      const a = U.smooth(rd.d, rd.d + 2, age);
      if (a <= 0) continue;
      g.strokeStyle = `rgba(74,98,44,${a.toFixed(3)})`;
      g.lineWidth = 1.8;
      g.lineCap = 'round';
      g.beginPath();
      for (let k = 0; k < rd.n; k++) {
        const an = rd.s + k * 2.4, l = 6 + ((k * 5) % 5);
        g.moveTo(rd.x, rd.y); g.lineTo(rd.x + Math.cos(an) * l * a, rd.y + Math.sin(an) * l * a);
      }
      g.stroke();
      if (full) continue; // 遠近の地面では穂を描かない（点に見えるため）
      g.fillStyle = `rgba(96,64,36,${a.toFixed(3)})`;
      for (let k = 0; k < rd.n; k += 2) {
        const an = rd.s + k * 2.4, l = 6 + ((k * 5) % 5);
        g.beginPath(); g.ellipse(rd.x + Math.cos(an) * l * a, rd.y + Math.sin(an) * l * a, 1.8, 1.1, an, 0, 6.283); g.fill();
      }
    }
  };

  // ---------- 上にのるもの：石・波・つぶ・シャベル・カモ・魚・鳥 ----------
  FX.top = function (g, st, time, tau) {
    const Gm = F85.Gm;
    const w = Rv.width(st);
    // 決壊の波
    for (const wv of Gm.waves) {
      const p = wv.on === 'S' ? W.S : W.cur;
      if (wv.s > p.s[p.n - 1]) continue;
      U.at(p, wv.s, tmp);
      const nx = -tmp.ty, ny = tmp.tx;
      const a = Math.min(1, wv.life / 1.5);
      g.strokeStyle = `rgba(248,248,238,${(0.85 * a).toFixed(3)})`;
      g.lineWidth = 5;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(tmp.x + nx * w * 0.45 - tmp.tx * 6, tmp.y + ny * w * 0.45 - tmp.ty * 6);
      g.quadraticCurveTo(tmp.x + tmp.tx * 8, tmp.y + tmp.ty * 8, tmp.x - nx * w * 0.45 - tmp.tx * 6, tmp.y - ny * w * 0.45 - tmp.ty * 6);
      g.stroke();
    }
    FX.dams(g, st);
    // つぶ（土・泥・しぶき・流される石）
    for (const q of Gm.bits) {
      const a = Math.min(1, q.life * 2);
      if (q.kind === 'stone') {
        g.globalAlpha = a;
        stoneAt(g, q.x, q.y - q.z, q.r, q.sh || 1);
        g.globalAlpha = 1;
        continue;
      }
      const col = q.kind === 'dirt' ? '118,92,58' : q.kind === 'mud' ? '92,74,46' : q.kind === 'foam' ? '245,245,235'
        : q.kind === 'flower' ? FLC[q.c] : '210,225,235';
      if (q.z > 0.5) { g.fillStyle = 'rgba(20,30,15,0.18)'; g.beginPath(); g.arc(q.x, q.y, q.r, 0, 6.283); g.fill(); }
      g.fillStyle = `rgba(${col},${a.toFixed(3)})`;
      g.beginPath(); g.arc(q.x, q.y - q.z, q.r, 0, 6.283); g.fill();
    }
    // カモ（大成功の湖）
    if (Gm.ducks.length) drawDucks(g, time);
    // 魚がはねる
    for (let k = jumps.length - 1; k >= 0; k--) {
      const j = jumps[k];
      j.t += 1 / 60;
      if (j.t > j.m) { F85.addRipple(j.x + j.dx, j.y + j.dy, 9, 0.9, 1); jumps.splice(k, 1); continue; }
      const u = j.t / j.m;
      const x = j.x + j.dx * u, y = j.y + j.dy * u - Math.sin(u * Math.PI) * 14;
      const ang = Math.atan2(j.dy - Math.cos(u * Math.PI) * 14 * Math.PI, j.dx);
      g.save(); g.translate(x, y); g.rotate(ang);
      g.fillStyle = j.mud ? '#8a7650' : '#c7d2d6';
      g.beginPath(); g.ellipse(0, 0, 5, 2, 0, 0, 6.283); g.fill();
      g.beginPath(); g.moveTo(-4, 0); g.lineTo(-8, -2.5); g.lineTo(-8, 2.5); g.closePath(); g.fill();
      g.restore();
    }
    // シャベル
    drawShovel(g, time, tau);
  };

  FX.dams = function (g, st) {
    const Gm = F85.Gm;
    const w = Rv.width(st);
    for (const d of Gm.dams) {
      Gm.damPos(d, tmp);
      const ww = d.on === 'S' ? w * Math.max(0.4, st.b) : w;
      if (d.full && d.on === 'cur') {
        // せきの下は水が減って、川底の砂が見える
        const p = W.cur, i0 = Math.min(p.n - 1, d.i + 3), i1 = Math.min(p.n - 1, d.i + 80);
        if (i1 > i0) {
          g.lineCap = 'round'; g.lineJoin = 'round';
          g.strokeStyle = 'rgba(190,170,125,0.75)'; g.lineWidth = ww * 0.92; strokeP(g, p, i0, i1);
          g.strokeStyle = U.css(U.mixc(Rv.C.sh, Rv.C.msh, st.mud), 0.95); g.lineWidth = ww * 0.42; strokeP(g, p, i0 + 4, i1);
          g.strokeStyle = U.css(U.mixc(Rv.C.dp, Rv.C.mdp, st.mud), 0.6); g.lineWidth = ww * 0.18; strokeP(g, p, i0 + 6, i1);
        }
      }
      if (d.full) {
        g.strokeStyle = 'rgba(245,245,235,0.75)';
        g.lineWidth = 3;
        g.beginPath();
        const bx = tmp.x - tmp.tx * 9, by = tmp.y - tmp.ty * 9;
        g.moveTo(bx + tmp.nx * ww * 0.46, by + tmp.ny * ww * 0.46);
        g.lineTo(bx - tmp.nx * ww * 0.46, by - tmp.ny * ww * 0.46);
        g.stroke();
      }
      const n = d.stones.length;
      for (let k = 0; k < n; k++) {
        const s = d.stones[k];
        const row = k < 5 ? 0 : 1;
        const o = row ? ((k - 5 + 0.5) / 3 * 2 - 1) * 0.6 + s.o * 0.1 : ((k + 0.5) / 5 * 2 - 1) * 0.86 + s.o * 0.06;
        let x = tmp.x + tmp.nx * o * ww * 0.5 - tmp.tx * row * 8, y = tmp.y + tmp.ny * o * ww * 0.5 - tmp.ty * row * 8;
        const z = s.drop * 120;
        if (z > 0) { g.fillStyle = 'rgba(20,30,20,0.25)'; g.beginPath(); g.arc(x, y, s.r, 0, 6.283); g.fill(); }
        y -= z;
        stoneAt(g, x, y, s.r * (1 + s.drop), s.sh);
      }
    }
  };

  FX.birdsTop = function (g, time) {
    for (let k = flyers.length - 1; k >= 0; k--) {
      const b = flyers[k];
      b.t += 1 / 60;
      if (b.t > 2.4) { flyers.splice(k, 1); continue; }
      const x = b.x + b.vx * b.t, y = b.y + b.vy * b.t;
      const a = 1 - U.smooth(1.8, 2.4, b.t);
      const fl = Math.sin(time * 14 + b.ph);
      const sh = 10 + b.t * 30;
      g.strokeStyle = `rgba(20,30,20,${(0.25 * a).toFixed(3)})`;
      g.lineWidth = 1.6;
      vBird(g, x + sh * 0.32, y - sh * 0.5, 6, fl, Math.atan2(b.vy, b.vx));
      g.strokeStyle = `rgba(250,250,245,${a.toFixed(3)})`;
      g.lineWidth = 2;
      vBird(g, x, y, 6 + b.t * 2, fl, Math.atan2(b.vy, b.vx));
    }
  };
  function vBird(g, x, y, s, fl, ang) {
    g.save(); g.translate(x, y); g.rotate(ang + Math.PI / 2);
    g.beginPath();
    g.moveTo(-s, -s * 0.3 * fl); g.quadraticCurveTo(-s * 0.4, -s * 0.2, 0, 0);
    g.quadraticCurveTo(s * 0.4, -s * 0.2, s, -s * 0.3 * fl);
    g.stroke();
    g.restore();
  }
  FX.birdsUp = function (x, y) {
    const n = 3 + ((Math.random() * 3) | 0);
    for (let k = 0; k < n; k++) {
      const a = Math.random() * 6.283;
      flyers.push({ x, y, vx: Math.cos(a) * 90, vy: Math.sin(a) * 90 - 30, t: 0, ph: k });
    }
  };
  FX.lakeTap = function (x, y) {
    const Gm = F85.Gm;
    if (Gm.grade === 'muddy') { Gm.spray(x, y, 'mud', 4); return; }
    if (Math.random() < 0.75 && jumps.length < 4) {
      const a = Math.random() * 6.283;
      jumps.push({ x, y, dx: Math.cos(a) * 16, dy: Math.sin(a) * 16, t: 0, m: 0.7, mud: false });
      if (F85.A) F85.A.fish();
    }
  };

  function stoneAt(g, x, y, r, sh) {
    const v = 120 * sh;
    g.fillStyle = `rgb(${(v * 0.95) | 0},${(v * 0.93) | 0},${(v * 0.86) | 0})`;
    g.beginPath(); g.ellipse(x, y, r, r * 0.85, 0.3, 0, 6.283); g.fill();
    g.fillStyle = 'rgba(255,255,245,0.35)';
    g.beginPath(); g.ellipse(x - r * 0.3, y - r * 0.3, r * 0.4, r * 0.3, 0.3, 0, 6.283); g.fill();
  }

  function drawDucks(g, time) {
    const Gm = F85.Gm;
    const p = W.cur;
    const s0 = p.s[W.iU], s1 = p.s[W.iD];
    for (const dk of Gm.ducks) {
      if (dk.d > 0) continue;
      U.at(p, s0 + (s1 - s0) * dk.u, tmp);
      const o = dk.o * W.W0 * 0.5;
      const x = tmp.x - tmp.ty * o, y = tmp.y + tmp.tx * o;
      const dir = Math.sign(dk.v);
      const hx = tmp.tx * dir, hy = tmp.ty * dir;
      for (let k = 0; k < (dk.kid ? 3 : 1); k++) {
        const sc = (k ? 0.55 : 1) * 1.8, bx = x - hx * k * 11, by = y - hy * k * 11;
        g.strokeStyle = 'rgba(240,248,250,0.45)'; g.lineWidth = 0.9;
        g.beginPath();
        g.moveTo(bx - hx * 3 * sc - hy * 2, by - hy * 3 * sc + hx * 2); g.lineTo(bx - hx * 12 * sc - hy * 6 * sc, by - hy * 12 * sc + hx * 6 * sc);
        g.moveTo(bx - hx * 3 * sc + hy * 2, by - hy * 3 * sc - hx * 2); g.lineTo(bx - hx * 12 * sc + hy * 6 * sc, by - hy * 12 * sc - hx * 6 * sc);
        g.stroke();
        g.save(); g.translate(bx, by); g.rotate(Math.atan2(hy, hx));
        g.fillStyle = k ? '#d9c38a' : '#efe9dc';
        g.beginPath(); g.ellipse(0, 0, 4.2 * sc, 2.7 * sc, 0, 0, 6.283); g.fill();
        g.fillStyle = k ? '#c8ad6c' : '#2f6b4a';
        g.beginPath(); g.arc(3.8 * sc, 0, 1.7 * sc, 0, 6.283); g.fill();
        g.fillStyle = '#e8a040';
        g.beginPath(); g.moveTo(5.3 * sc, -0.6 * sc); g.lineTo(7 * sc, 0); g.lineTo(5.3 * sc, 0.6 * sc); g.closePath(); g.fill();
        g.restore();
      }
    }
    void time;
  }

  function drawShovel(g, time, tau) {
    const Gm = F85.Gm;
    const sv = Gm.shovel;
    let a = 1;
    if (Gm.phase !== 'meander') a = 1 - U.smooth(0, 1.5, tau - Gm.breachT);
    if (a <= 0) return;
    const dig = sv.t < 0.45 ? Math.sin((sv.t / 0.45) * Math.PI) : 0;
    const idle = sv.home ? Math.sin(time * 2) * 0.04 : 0;
    g.save();
    g.globalAlpha = a;
    g.translate(sv.x, sv.y);
    g.scale(1.6, 1.6);
    g.rotate(-0.35 + dig * 0.7 + idle);
    // 影
    g.fillStyle = 'rgba(20,30,15,0.22)';
    g.fillRect(4, -30, 3.5, 30);
    // 柄
    g.fillStyle = '#a87a48';
    g.fillRect(-1.6, -34 - dig * 6, 3.2, 28);
    g.fillStyle = '#7d5a34';
    g.fillRect(-4.5, -37 - dig * 6, 9, 3.4);
    // 刃
    g.fillStyle = '#b9c0c4';
    g.beginPath();
    g.moveTo(-5, -8 - dig * 6); g.lineTo(5, -8 - dig * 6); g.lineTo(4, 2 - dig * 6); g.lineTo(0, 6 - dig * 6); g.lineTo(-4, 2 - dig * 6); g.closePath();
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.4)';
    g.fillRect(-3.5, -7 - dig * 6, 2, 8);
    g.restore();
  }

  // ---------- 画面の上：太陽・バッジ ----------
  FX.sunGeom = function (G) {
    const R = Math.max(28, Math.min(G.w, G.h) * 0.048);
    return { x: G.w - R * 1.7, y: R * 1.7, R };
  };
  let sunA = 0;
  FX.sunShown = () => sunA > 0.3;
  FX.hitSun = function (sx, sy, G) {
    if (sunA < 0.3) return false;
    const q = FX.sunGeom(G);
    return Math.hypot(sx - q.x, sy - q.y) < q.R * 1.5;
  };
  function drawSun(ctx, G, time) {
    const Gm = F85.Gm;
    let live = 0;
    for (const c of F85.sim.clouds) if (!c.out) live += c.a;
    const want = G.mode === 'top' && Gm.phase !== 'lake' && (live > 0.2 || Gm.flood > 0.005 || Gm.sunT > 0) ? 1 : 0;
    sunA += U.clamp(want - sunA, -0.03, 0.03);
    if (sunA <= 0.01) return;
    const q = FX.sunGeom(G);
    const urge = Gm.flood > 0.05 ? 1 : 0;
    const pulse = 1 + Math.sin(time * 4) * 0.06 * urge + Gm.sunT * 0.05;
    ctx.save();
    ctx.globalAlpha = sunA;
    ctx.translate(q.x, q.y);
    ctx.scale(pulse, pulse);
    const glow = ctx.createRadialGradient(0, 0, q.R * 0.4, 0, 0, q.R * 1.7);
    glow.addColorStop(0, `rgba(255,236,150,${(0.5 + 0.3 * Gm.sunGlow).toFixed(3)})`);
    glow.addColorStop(1, 'rgba(255,236,150,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(0, 0, q.R * 1.7, 0, 6.283); ctx.fill();
    ctx.rotate(time * 0.3 + Gm.sunT * 1.5);
    ctx.strokeStyle = '#ffd24d';
    ctx.lineWidth = q.R * 0.13;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * 6.283;
      ctx.moveTo(Math.cos(a) * q.R * 0.78, Math.sin(a) * q.R * 0.78);
      ctx.lineTo(Math.cos(a) * q.R * (1.05 + 0.12 * (k % 2)), Math.sin(a) * q.R * (1.05 + 0.12 * (k % 2)));
    }
    ctx.stroke();
    ctx.fillStyle = '#ffcf3a';
    ctx.beginPath(); ctx.arc(0, 0, q.R * 0.62, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#ffe58a';
    ctx.beginPath(); ctx.arc(-q.R * 0.15, -q.R * 0.15, q.R * 0.38, 0, 6.283); ctx.fill();
    ctx.restore();
    // 雨のあいだは小さな雲がかかっている
    if (live > 0.2 && Gm.sunT <= 0) {
      ctx.save();
      ctx.globalAlpha = sunA * Math.min(1, live) * 0.9;
      ctx.fillStyle = '#cfd6de';
      const cx = q.x + q.R * 0.45, cy = q.y + q.R * 0.45;
      ctx.beginPath();
      ctx.arc(cx - q.R * 0.35, cy, q.R * 0.32, 0, 6.283);
      ctx.arc(cx, cy - q.R * 0.15, q.R * 0.42, 0, 6.283);
      ctx.arc(cx + q.R * 0.4, cy, q.R * 0.32, 0, 6.283);
      ctx.fill();
      ctx.restore();
    }
  }

  // 図鑑のバッジ（文字なしの小さな絵）
  const BG = { great: '#fff4c8', good: '#eef6ff', meh: '#eef3e2', muddy: '#f3ead8', bowl: '#eef6ff', sliver: '#eef6ff', straight: '#eef6ff',
    dampond: '#eef6ff', sidepond: '#eef6ff', fixed: '#fff6d8', burst: '#eef6ff', washed: '#eef6ff', fast: '#eef6ff' };
  FX.drawBadge = function (ctx, id, x, y, R, on) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = on ? BG[id] : 'rgba(255,255,255,0.16)';
    ctx.strokeStyle = on ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.35)';
    ctx.lineWidth = R * 0.1;
    ctx.beginPath(); ctx.arc(0, 0, R, 0, 6.283); ctx.fill(); ctx.stroke();
    if (!on) { ctx.restore(); return; }
    ctx.scale(R / 20, R / 20);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const blue = '#3d7fb3', river = '#8fa9b6';
    const horse = (col, wd) => { ctx.strokeStyle = col; ctx.lineWidth = wd; ctx.beginPath(); ctx.arc(0, 2, 9, -Math.PI * 0.32, Math.PI * 1.32); ctx.stroke(); };
    const riverTop = () => { ctx.strokeStyle = river; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-15, -11); ctx.lineTo(15, -11); ctx.stroke(); };
    switch (id) {
      case 'great': riverTop(); horse(blue, 5.5); ctx.fillStyle = '#f2a0c0'; dot(-8, 6, 2.4); dot(6, 9, 2); star(10, -3, 3.5); break;
      case 'good': riverTop(); horse(blue, 5); break;
      case 'meh': riverTop(); horse('#88b0a8', 2.6); ctx.strokeStyle = '#5c7a3a'; ctx.lineWidth = 1.2;
        for (const [a, b] of [[-9, 4], [9, 3], [0, 12]]) { ctx.beginPath(); ctx.moveTo(a, b + 3); ctx.lineTo(a - 1.5, b - 3); ctx.moveTo(a, b + 3); ctx.lineTo(a + 1.5, b - 3); ctx.stroke(); } break;
      case 'muddy': riverTop(); horse('#9b7a4c', 5); break;
      case 'bowl': ctx.strokeStyle = river; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, -2, 10, Math.PI, 0); ctx.stroke();
        ctx.strokeStyle = blue; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(0, 1, 10, 0.15, Math.PI - 0.15); ctx.stroke(); break;
      case 'sliver': ctx.fillStyle = blue; ctx.beginPath(); ctx.arc(-2, 0, 12, -1.1, 1.1); ctx.arc(-9, 0, 10, 0.95, -0.95, true); ctx.closePath(); ctx.fill(); break;
      case 'straight': ctx.strokeStyle = river; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, 10, Math.PI * 0.95, Math.PI * 2.05, true); ctx.stroke();
        ctx.strokeStyle = blue; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(-9, -6); ctx.lineTo(9, -6); ctx.stroke(); ctx.fillStyle = '#9a968c'; dot(0, -6, 2.6); break;
      case 'dampond': ctx.strokeStyle = river; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(-15, 9); ctx.quadraticCurveTo(0, 2, 15, 9); ctx.stroke();
        ctx.fillStyle = blue; ctx.beginPath(); ctx.arc(-2, -5, 7.5, 0, 6.283); ctx.fill(); ctx.fillStyle = '#9a968c'; dot(4, 7, 2.2); dot(8, 8, 2.2); dot(0, 6, 2.2); break;
      case 'sidepond': ctx.strokeStyle = river; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(-15, 10); ctx.lineTo(15, 10); ctx.stroke();
        ctx.fillStyle = blue; ctx.beginPath(); ctx.arc(-3, -3, 8, 0, 6.283); ctx.fill();
        ctx.strokeStyle = '#a87a48'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(8, -12); ctx.lineTo(11, -2); ctx.stroke(); ctx.fillStyle = '#b9c0c4'; ctx.beginPath(); ctx.ellipse(11.5, 0, 2.6, 3.6, -0.3, 0, 6.283); ctx.fill(); break;
      case 'fixed': ctx.fillStyle = '#b39a6a'; ctx.beginPath(); ctx.ellipse(0, 8, 13, 5, 0, 0, 6.283); ctx.fill();
        ctx.fillStyle = '#ffcf3a'; dot(0, -4, 7); ctx.strokeStyle = '#ffcf3a'; ctx.lineWidth = 2;
        for (let k = 0; k < 8; k++) { const a = k * 0.785; ctx.beginPath(); ctx.moveTo(Math.cos(a) * 9, -4 + Math.sin(a) * 9); ctx.lineTo(Math.cos(a) * 12, -4 + Math.sin(a) * 12); ctx.stroke(); } break;
      case 'burst': ctx.strokeStyle = blue; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(-15, 8); ctx.lineTo(15, 8); ctx.stroke();
        ctx.fillStyle = '#9a968c'; dot(-6, -6, 3); dot(5, -9, 2.6); dot(9, -1, 2.2); dot(-1, 1, 2.4);
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(-10, 2); ctx.lineTo(-13, -3); ctx.moveTo(12, 3); ctx.lineTo(14, -3); ctx.stroke(); break;
      case 'washed': ctx.strokeStyle = blue; ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(-15, 0); ctx.lineTo(15, 0); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(-12, -2); ctx.lineTo(-4, -2); ctx.moveTo(-10, 2); ctx.lineTo(-2, 2); ctx.stroke();
        ctx.fillStyle = '#9a968c'; dot(6, 0, 3.2); break;
      case 'fast': riverTop(); horse(blue, 5); ctx.fillStyle = '#9a968c'; dot(-9, 4, 2.6); dot(-7.5, 8, 2.6);
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(-2, -16); ctx.lineTo(4, -16); ctx.moveTo(-1, -14); ctx.lineTo(6, -14); ctx.stroke(); break;
      default: break;
    }
    ctx.restore();
    function dot(a, b, r) { ctx.beginPath(); ctx.arc(a, b, r, 0, 6.283); ctx.fill(); }
    function star(a, b, r) {
      ctx.fillStyle = '#ffd84a';
      ctx.beginPath();
      for (let k = 0; k < 10; k++) { const an = -Math.PI / 2 + k * 0.6283, rr = k % 2 ? r * 0.45 : r; ctx.lineTo(a + Math.cos(an) * rr, b + Math.sin(an) * rr); }
      ctx.closePath(); ctx.fill();
    }
  };

  FX.ui = function (ctx, G, time, tau) {
    const Gm = F85.Gm;
    ctx.save();
    ctx.setTransform(G.dpr, 0, 0, G.dpr, 0, 0);
    drawSun(ctx, G, time);
    const R = Math.max(16, Math.min(G.w, G.h) * 0.028);
    // 見つけたときのバッジ
    for (const t of Gm.toasts) {
      const k = Gm.toasts.indexOf(t);
      const sIn = U.smooth(0, 0.35, t.t), sOut = 1 - U.smooth(3.6, 4.5, t.t);
      const bounce = 1 + Math.sin(Math.min(1, t.t / 0.5) * Math.PI) * 0.25;
      const x = G.w / 2 + (k - (Gm.toasts.length - 1) / 2) * R * 4.2, y = R * 2.6;
      ctx.globalAlpha = sIn * sOut;
      if (t.isNew) {
        ctx.fillStyle = 'rgba(255,240,170,0.35)';
        ctx.beginPath(); ctx.arc(x, y, R * 2.1 * bounce, 0, 6.283); ctx.fill();
        ctx.strokeStyle = 'rgba(255,245,200,0.9)'; ctx.lineWidth = 2;
        for (let j = 0; j < 8; j++) {
          const a = j * 0.785 + t.t * 1.5, r0 = R * 2, r1 = R * (2.3 + 0.3 * Math.sin(t.t * 8 + j));
          ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0); ctx.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1); ctx.stroke();
        }
      }
      FX.drawBadge(ctx, t.id, x, y, R * 1.6 * bounce, true);
      ctx.globalAlpha = 1;
    }
    // 図鑑（余韻で）
    if (G.mode !== 'top' && tau > F85.T.REPLAY - 3) {
      const a = U.smooth(F85.T.REPLAY - 3, F85.T.REPLAY - 1, tau);
      ctx.globalAlpha = a;
      const r = Math.max(13, Math.min(G.w, G.h) * 0.024);
      const n = Gm.IDS.length;
      const perRow = G.w < 700 ? 7 : 13;
      Gm.IDS.forEach((id, i) => {
        const row = (i / perRow) | 0, col = i % perRow;
        const x = r * 1.6 + col * r * 2.5, y = r * 1.6 + row * r * 2.5;
        const fresh = Gm.found.has(id);
        if (fresh) {
          ctx.fillStyle = `rgba(255,240,170,${(0.35 + 0.15 * Math.sin(time * 3 + i)).toFixed(3)})`;
          ctx.beginPath(); ctx.arc(x, y, r * 1.35, 0, 6.283); ctx.fill();
        }
        FX.drawBadge(ctx, id, x, y, r, Gm.album.has(id));
      });
      void n;
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  };
})();
