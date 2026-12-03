/* f72 化石発掘 — 手続き的テクスチャ生成
 * 画像ファイルを使わず、高さマップ → 法線 → 光源計算でピクセルを作る。
 * Web Worker 内でも、メインスレッドでも動く（DOM 非依存）。
 */
'use strict';
var F72GEN = (function () {
  const TAU = Math.PI * 2;

  // ---------- 乱数・補助 ----------
  function rngOf(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash2(x, y, s) {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  function sm(e0, e1, x) {
    let t = (x - e0) / (e1 - e0);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return t * t * (3 - 2 * t);
  }
  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  function timer() { const t0 = Date.now(); let last = t0; const prof = {}; return { mark(k) { const t = Date.now(); prof[k] = t - last; last = t; }, prof }; }
  function nrm(v) { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; }

  // 光源（左上から）と、余韻で使う右上からの光
  const LA = nrm([-0.55, -0.62, 0.56]);
  const LB = nrm([0.58, -0.55, 0.60]);

  // ---------- ノイズ ----------
  // 値ノイズのオクターブを dst（w×h, フル解像度）に加算。lam は px 単位の波長。
  function addNoise(dst, w, h, lamMin, lamMax, amp, pers, rng, aniso, ya, yb) {
    aniso = aniso || 1;
    if (ya === undefined) { ya = 0; yb = h; }
    const rowA = new Float32Array(w), rowB = new Float32Array(w);
    const xi = new Int32Array(w), xf = new Float32Array(w);
    for (let lam = lamMax; lam >= lamMin * 0.999; lam *= 0.5, amp *= pers) {
      const sx = 1 / lam, sy = 1 / (lam * aniso);
      const gw = Math.ceil(w * sx) + 3, gh = Math.ceil(h * sy) + 3;
      const g = new Float32Array(gw * gh);
      for (let i = 0; i < g.length; i++) g[i] = (rng() * 2 - 1) * amp;
      const ox = rng(), oy = rng();
      for (let x = 0; x < w; x++) {
        const v = x * sx + ox, i = v | 0, f = v - i;
        xi[x] = i; xf[x] = f * f * (3 - 2 * f);
      }
      let last = -1;
      for (let y = ya; y < yb; y++) {
        const v = y * sy + oy, iy = v | 0;
        let fy = v - iy; fy = fy * fy * (3 - 2 * fy);
        if (iy !== last) {
          const r0 = iy * gw, r1 = r0 + gw;
          for (let x = 0; x < w; x++) {
            const i = xi[x], f = xf[x];
            const a0 = g[r0 + i], a1 = g[r1 + i];
            rowA[x] = a0 + (g[r0 + i + 1] - a0) * f;
            rowB[x] = a1 + (g[r1 + i + 1] - a1) * f;
          }
          last = iy;
        }
        let o = (y - ya) * w;
        for (let x = 0; x < w; x++, o++) dst[o] += rowA[x] + (rowB[x] - rowA[x]) * fy;
      }
    }
  }

  function normalize(d) {
    let s = 0, s2 = 0;
    for (let i = 0; i < d.length; i++) { s += d[i]; s2 += d[i] * d[i]; }
    const m = s / d.length, sd = Math.sqrt(Math.max(1e-9, s2 / d.length - m * m));
    for (let i = 0; i < d.length; i++) d[i] = (d[i] - m) / sd;
  }

  // 粗い格子上のノイズ場（平均0・標準偏差1）。行ごとに双一次補間で読み出す。
  function coarse(w, h, step, lamMin, lamMax, pers, rng, aniso) {
    step = Math.max(1, step);
    const fw = Math.ceil(w / step) + 2, fh = Math.ceil(h / step) + 2;
    const d = new Float32Array(fw * fh);
    addNoise(d, fw, fh, Math.max(lamMin / step, 1.5), Math.max(lamMax / step, 1.5), 1, pers, rng, aniso);
    normalize(d);
    return { d, fw, fh, step, x0: 0 };
  }

  function rowSampler(F, w, x0) {
    x0 = x0 || 0;
    const out = new Float32Array(w), xi = new Int32Array(w), xf = new Float32Array(w);
    const inv = 1 / F.step;
    for (let x = 0; x < w; x++) {
      const v = (x + x0) * inv, i = v | 0;
      xi[x] = i; xf[x] = v - i;
    }
    const d = F.d, fw = F.fw;
    return {
      out,
      fill(y) {
        const v = y * inv, iy = v | 0, fy = v - iy;
        const r0 = iy * fw, r1 = r0 + fw;
        for (let x = 0; x < w; x++) {
          const i = xi[x], f = xf[x];
          const a = d[r0 + i] + (d[r0 + i + 1] - d[r0 + i]) * f;
          const b = d[r1 + i] + (d[r1 + i + 1] - d[r1 + i]) * f;
          out[x] = a + (b - a) * fy;
        }
        return out;
      }
    };
  }

  // 箱型ぼかし（横→縦）
  function boxBlur(src, dst, tmp, w, h, r) {
    const inv = 1 / (2 * r + 1);
    for (let y = 0; y < h; y++) {
      const o = y * w;
      let s = 0;
      for (let k = -r; k <= r; k++) s += src[o + (k < 0 ? 0 : k >= w ? w - 1 : k)];
      for (let x = 0; x < w; x++) {
        tmp[o + x] = s * inv;
        const a = x + r + 1, b = x - r;
        s += src[o + (a >= w ? w - 1 : a)] - src[o + (b < 0 ? 0 : b)];
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += tmp[(k < 0 ? 0 : k >= h ? h - 1 : k) * w + x];
      for (let y = 0; y < h; y++) {
        dst[y * w + x] = s * inv;
        const a = y + r + 1, b = y - r;
        s += tmp[(a >= h ? h - 1 : a) * w + x] - tmp[(b < 0 ? 0 : b) * w + x];
      }
    }
  }

  function lerp3(out, pal, t) {
    // pal: [[t, r,g,b], ...] 昇順
    if (t <= pal[0][0]) { out[0] = pal[0][1]; out[1] = pal[0][2]; out[2] = pal[0][3]; return; }
    for (let i = 1; i < pal.length; i++) {
      if (t <= pal[i][0]) {
        const a = pal[i - 1], b = pal[i], f = (t - a[0]) / (b[0] - a[0]);
        out[0] = a[1] + (b[1] - a[1]) * f; out[1] = a[2] + (b[2] - a[2]) * f; out[2] = a[3] + (b[3] - a[3]) * f;
        return;
      }
    }
    const z = pal[pal.length - 1]; out[0] = z[1]; out[1] = z[2]; out[2] = z[3];
  }

  function palLut(pal) {
    const L = new Float32Array(256 * 3), c = [0, 0, 0];
    for (let i = 0; i < 256; i++) { lerp3(c, pal, i / 255); L[i * 3] = c[0]; L[i * 3 + 1] = c[1]; L[i * 3 + 2] = c[2]; }
    return L;
  }
  const SIN = new Float32Array(4096);
  for (let i = 0; i < 4096; i++) SIN[i] = Math.sin(i / 4096 * TAU);
  function fsin(a) { return SIN[((a * 651.8986469) | 0) & 4095]; } // 4096/TAU

  // ---------- 地層（表層と内層で共有） ----------
  function geology(P) {
    const U = P.U, rng = rngOf(P.seed * 9973 + 17);
    const strataH = (50 + rng() * 24) * U;
    const dip = (rng() - 0.5) * 0.10;
    const ymin = -700 * U, ymax = P.h + 700 * U;
    const layers = [];
    let tone = rng(), yy = ymin;
    while (yy < ymax + strataH * 3) {
      tone = clamp01(tone * 0.55 + rng() * 0.45 + (rng() - 0.5) * 0.15);
      const th = strataH * (0.35 + rng() * 1.3);
      const gr = rng() < 0.45 ? rng() * 0.15 : 0.35 + rng() * 0.65;
      layers.push({
        top: yy, th, tone,
        recess: rng(),
        groove: gr,
        xbed: 0, _x: rng() + rng() + rng(),
        xsp: (7 + rng() * 7) * U,
        rough: 0.5 + rng() * 1.0,
        stain: rng()
      });
      yy += th;
    }
    const lut = new Int16Array(Math.ceil(yy - ymin) + 2);
    let li = 0;
    for (let k = 0; k < lut.length; k++) {
      const yv = ymin + k;
      while (li < layers.length - 1 && layers[li].top + layers[li].th <= yv) li++;
      lut[k] = li;
    }
    return { strataH, dip, layers, lut, ymin, rng };
  }

  // ---------- 岩壁（layer 1: 風化した表層 / layer 2: 割れたばかりの内層） ----------
  function genCover(P) {
    const w = P.w, h = P.h, U = P.U, layer = P.layer;
    const y0 = P.y0 || 0, y1 = P.y1 || h;
    const mg = Math.round(7 * U) + 3;
    const ya = Math.max(0, y0 - mg), yb = Math.min(h, y1 + mg), nh = yb - ya, n = w * nh;
    const tm = timer();
    const G = geology(P);
    const rng = G.rng; // 共有ストリーム（両層で同じ場が作られる）
    const Fwarp = coarse(w, h, 8 * U, 160 * U, 900 * U, 0.5, rng);
    const Fcol = coarse(w, h, 5 * U, 24 * U, 380 * U, 0.6, rng);
    const Fstain = coarse(w, h, 8 * U, 60 * U, 480 * U, 0.5, rng);
    const Fstreak = coarse(w, h, 2.5 * U, 6 * U, 40 * U, 0.6, rng, 9);
    const FstreakM = coarse(w, h, 8 * U, 90 * U, 500 * U, 0.5, rng, 2.5);
    const Fjoint = coarse(w, h, 3 * U, 120 * U, 520 * U, 0.45, rng, 3.5);
    const FjM = coarse(w, h, 8 * U, 160 * U, 700 * U, 0.5, rng);
    const Fpit = coarse(w, h, 2 * U, 9 * U, 36 * U, 0.55, rng);
    const FpitM = coarse(w, h, 8 * U, 120 * U, 520 * U, 0.5, rng);
    const Fgm = coarse(w, h, 8 * U, 70 * U, 420 * U, 0.55, rng, 0.5);

    tm.mark('fields');
    const H = new Float32Array(n);
    addNoise(H, w, h, 60 * U, 480 * U, 9 * U, 0.55, rngOf(P.seed * 13 + 5), 1, ya, yb);
    const lr = rngOf(P.seed * 31 + layer * 7919);
    if (layer === 1) {
      addNoise(H, w, h, 12 * U, 48 * U, 3.2 * U, 0.55, lr, 1, ya, yb);
      addNoise(H, w, h, 3 * U, 6 * U, 0.7 * U, 0.6, lr, 1, ya, yb);
      addNoise(H, w, h, 1.4, 3, 0.5, 0.7, lr, 1, ya, yb);
    } else {
      addNoise(H, w, h, 14 * U, 110 * U, 5 * U, 0.5, lr, 1, ya, yb);
      addNoise(H, w, h, 3 * U, 8 * U, 0.6 * U, 0.6, lr, 1, ya, yb);
      addNoise(H, w, h, 1.4, 3, 0.35, 0.7, lr, 1, ya, yb);
    }

    tm.mark('noise');
    const pal1 = [[0, 78, 52, 36], [0.25, 104, 70, 46], [0.5, 128, 88, 58], [0.75, 150, 108, 70], [1, 172, 130, 88]];
    const pal2 = [[0, 136, 98, 64], [0.3, 158, 116, 76], [0.6, 178, 136, 92], [1, 198, 158, 112]];
    const pal = layer === 1 ? pal1 : pal2;
    const PL = palLut(pal);
    const out = new Uint8ClampedArray(n * 4);
    const S = [Fwarp, Fcol, Fstain, Fstreak, FstreakM, Fjoint, FjM, Fpit, FpitM, Fgm].map(F => rowSampler(F, w));
    const c = [0, 0, 0];
    const cx = P.cx, cy = P.cy, Rb = P.R * 1.2;
    const layers = G.layers, dip = G.dip, lut = G.lut;
    const seedL = (P.seed * 3 + layer) | 0;
    for (let y = ya; y < yb; y++) {
      const warp = S[0].fill(y), col = S[1].fill(y), stn = S[2].fill(y), stk = S[3].fill(y), stkM = S[4].fill(y);
      const jt = S[5].fill(y), jm = S[6].fill(y), pit = S[7].fill(y), pitM = S[8].fill(y), gm = S[9].fill(y);
      const dyc = (y - cy) / Rb;
      const colRow = y >= y0 && y < y1;
      for (let x = 0; x < w; x++) {
        const i = (y - ya) * w + x;
        const yw = y + warp[x] * 46 * U + (x - w * 0.5) * dip;
        let lk = (yw - G.ymin) | 0;
        lk = lk < 0 ? 0 : lk >= lut.length ? lut.length - 1 : lk;
        const li = Math.max(1, Math.min(layers.length - 2, lut[lk]));
        const L = layers[li];
        const f = clamp01((yw - L.top) / L.th);
        const eW = 6 * U / L.th, gW = (5 + 6 * L.groove) * U / L.th;
        // 層ごとの出っ張り・引っ込み（境界で連続）
        // 層の性質は境界の両側で同じ値になるようにぼかす（段差が細い線に見えないように）
        const Lp = layers[li - 1], Ln = layers[li + 1];
        let rec = L.recess, gq = L.groove, tone = L.tone;
        if (f < eW) {
          const k = 0.5 + 0.5 * sm(0, eW, f);
          rec = Lp.recess + (L.recess - Lp.recess) * k; gq = Lp.groove + (L.groove - Lp.groove) * k; tone = Lp.tone + (L.tone - Lp.tone) * k;
        } else if (f > 1 - eW) {
          const k = 0.5 + 0.5 * sm(0, eW, 1 - f);
          rec = Ln.recess + (L.recess - Ln.recess) * k; gq = Ln.groove + (L.groove - Ln.groove) * k; tone = Ln.tone + (L.tone - Ln.tone) * k;
        }
        const gmod = sm(-0.9, 0.9, gm[x] + gq - 0.5);
        // 層理面の溝：境界で上下とも同じ深さ（下側は広く、上側は狭く）
        const gWn = (2.5 + 3 * Ln.groove) * U / L.th;
        const groove = ((1 - sm(0, gW, f)) * L.groove + (1 - sm(0, gWn, 1 - f)) * Ln.groove) * gmod;
        let hg = -rec * 7 * U * (0.45 + 0.55 * gmod) - groove * 2.6 * U;
        // 斜交葉理（クロスラミナ）
        let xline = 0;
        if (L.xbed !== 0) {
          const cb = (x * L.xbed + yw) / L.xsp;
          const fr = cb - Math.floor(cb);
          const dd = Math.min(fr, 1 - fr);
          xline = (1 - sm(0.02, 0.08, dd)) * (0.5 + 0.5 * col[x] * col[x] * 0.5);
          hg -= xline * 0.35 * U;
        }
        // 節理（縦の割れ目）
        const jmask = sm(0.2, 0.9, jm[x]);
        // 幅のあるV字の割れ目（細い線に見えないよう、幅と深さをゆっくり変える）
        let crack = 0;
        if (jmask > 0) {
          // 場の値÷横方向の傾き ≒ 割れ目の中心線までの画素距離（傾きが小さい所で太い染みにならない）
          const xa = x > 0 ? x - 1 : x, xb = x < w - 1 ? x + 1 : x;
          const gx = Math.abs(jt[xb] - jt[xa]) / (xb - xa) + 1e-5;
          const cw = (1.6 + 2.6 * jmask + 0.8 * Math.max(-1, Math.min(1, col[x]))) * U;
          const v = 1 - Math.abs(jt[x] + pit[x] * 0.03) / gx / cw;
          if (v > 0) crack = v * v * (3 - 2 * v) * jmask; // cw>0 なので v≤1
        }
        hg -= crack * 6 * U;
        // 風化の小さな穴（タフォニ）
        const thr = 2.25 - 0.9 * sm(-0.2, 1.2, pitM[x]) - 0.55 * (L.rough - 0.5);
        const pd = sm(thr, thr + 0.6, pit[x]);
        hg -= pd * 5 * U;
        // 化石を包むノジュールのわずかな膨らみ
        const dxc = (x - cx) / Rb, d2 = dxc * dxc + dyc * dyc;
        if (d2 < 4) hg += 9 * U * Math.exp(-d2 * 1.6);
        H[i] += hg * (layer === 1 ? 1 : 0.6);
        if (!colRow) continue;

        // ---- 色（アルベド） ----
        let t = tone + col[x] * 0.07 + (layer === 2 ? 0.05 : 0);
        let ti = (t * 255) | 0; ti = ti < 0 ? 0 : ti > 255 ? 255 : ti; ti *= 3;
        let r = PL[ti], g = PL[ti + 1], b = PL[ti + 2];
        // 鉄さびの染み
        const st = sm(0.4, 1.6, stn[x] + (L.stain - 0.5) * 0.8);
        r += st * 22; g += st * 2; b -= st * 10;
        if (layer === 1) {
          // 雨だれの黒い筋（デザートワニス）
          const sk = sm(0.2, 1.0, stkM[x]) * sm(0.1, 1.4, stk[x]);
          r -= sk * 30; g -= sk * 24; b -= sk * 16;
        }
        // 層境界・割れ目・穴は暗く
        const dk = groove * 0.10 + crack * 0.34 + pd * (layer === 1 ? 0.38 : 0.24) + xline * 0.06;
        r *= 1 - dk; g *= 1 - dk; b *= 1 - dk * 0.9;
        // 砂粒
        const hs = hash2(x, y, seedL);
        if (hs < 0.06) { const k = (hs < 0.025 ? -0.22 : 0.16) * (layer === 1 ? 1 : 0.8); r += r * k; g += g * k; b += b * k; }
        else { const k2 = (hs - 0.5) * 0.08; r += r * k2; g += g * k2; b += b * k2; }
        const o = i * 4;
        out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = 255;
      }
    }
    tm.mark('pixels');
    shadeSimple(H, out, w, nh, U, layer === 1 ? 1 : 0.85, layer === 1 ? [182, 150, 114] : [205, 172, 132], y0 - ya, y1 - ya);
    tm.mark('shade');
    return { rgba: out.slice((y0 - ya) * w * 4, (y1 - ya) * w * 4), y0, y1, prof: tm.prof };
  }

  // 高さマップから陰影（拡散光＋AO＋上向き面の砂ぼこり）
  function shadeSimple(H, out, w, h, U, strength, dust, r0, r1) {
    const n = w * h;
    const B = new Float32Array(n), T = new Float32Array(n);
    boxBlur(H, B, T, w, h, Math.max(2, Math.round(7 * U)));
    const Lx = LA[0], Ly = LA[1], Lz = LA[2];
    const amb = 0.36, kd = 0.64 / Lz;
    const aoK = 0.09 / U;
    for (let y = r0; y < r1; y++) {
      const ym = y > 0 ? -w : 0, yp = y < h - 1 ? w : 0;
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const xm = x > 0 ? -1 : 0, xp = x < w - 1 ? 1 : 0;
        const nx = (H[i + xm] - H[i + xp]) * 0.5 * strength, ny = (H[i + ym] - H[i + yp]) * 0.5 * strength;
        const il = 1 / Math.sqrt(nx * nx + ny * ny + 1);
        let d = (nx * Lx + ny * Ly + Lz) * il;
        if (d < 0) d = 0;
        const cav = B[i] - H[i];
        const ao = cav > 0 ? 1 - Math.min(0.55, cav * aoK) : 1 + Math.min(0.07, -cav * aoK * 0.3);
        const s = (amb + kd * d) * ao;
        const up = sm(0.18, 0.55, -ny * il) * 0.35;
        const o = i * 4;
        const r = out[o] + (dust[0] - out[o]) * up, g = out[o + 1] + (dust[1] - out[o + 1]) * up, b = out[o + 2] + (dust[2] - out[o + 2]) * up;
        out[o] = r * s; out[o + 1] = g * s; out[o + 2] = b * s;
      }
    }
  }

  // ---------- 母岩＋アンモナイト ----------
  function fossilParams(P) {
    const rng = rngOf(P.seed * 7 + 3);
    const W = 2.0 + rng() * 0.25;
    return {
      W,
      lnW: Math.log(W),
      dir: rng() < 0.5 ? 1 : -1,
      th0: rng() * TAU,
      phiMax: 12 * Math.PI,
      Nrib: 27 + rng() * 9,
      bend: 1.6 + rng() * 1.6,
      ub: 0.46 + rng() * 0.1,
      nsep: 17 + rng() * 6,
      bodyLen: (0.58 + rng() * 0.12) * TAU,
      apA: rng() * 6, apB: rng() * 6,
      crackA: rng() * Math.PI, crackOff: (rng() - 0.5) * 0.5,
      shellBias: 0.15 + rng() * 0.2,
      s1: rng() * 6, s2: rng() * 6, s3: rng() * 6,
      rng
    };
  }

  // 化石の外形（画面上の角度ごとの外縁半径）。殻口の段差は円錐状にならして連続にする。
  function outline(F, R, NA) {
    NA = NA || 360;
    const raw = new Float32Array(NA), out = new Float32Array(NA);
    for (let i = 0; i < NA; i++) {
      const a = i / NA * TAU;
      const th = (F.dir > 0 ? a : Math.PI - a) - F.th0;
      const k = Math.floor((F.phiMax - th) / TAU);
      const phi = th + TAU * k;
      raw[i] = R * Math.pow(F.W, (phi - F.phiMax) / TAU);
    }
    const slope = 0.9 * R * TAU / NA;
    for (let i = 0; i < NA; i++) {
      let m = 0;
      for (let j = 0; j < NA; j++) {
        let d = Math.abs(i - j); if (d > NA / 2) d = NA - d;
        const v = raw[j] - slope * d;
        if (v > m) m = v;
      }
      out[i] = m;
    }
    return out;
  }
  function outlineAt(tab, a) {
    const NA = tab.length;
    let f = (a / TAU) * NA; f = ((f % NA) + NA) % NA;
    const i = f | 0, t = f - i;
    return tab[i] * (1 - t) + tab[(i + 1) % NA] * t;
  }

  // 縫合線の形 S(u) と導関数（u: 0=へそ側, 1=外側）
  function suture(u, F, outD) {
    const a1 = TAU * 2.2 * u + 0.35 + F.s1, a2 = TAU * 4.6 * u + 1.6 + F.s2, a3 = TAU * 9.5 * u + F.s3, a4 = TAU * 19 * u + 2.1;
    const base = Math.sin(a1);
    const env = 0.35 + 0.65 * Math.abs(base);
    const s = 0.6 * base + 0.2 * Math.sin(a2) + 0.08 * env * Math.sin(a3) + 0.03 * env * Math.sin(a4);
    outD[0] = 0.6 * TAU * 2.2 * Math.cos(a1) + 0.2 * TAU * 4.6 * Math.cos(a2) + 0.08 * env * TAU * 9.5 * Math.cos(a3) + 0.03 * env * TAU * 19 * Math.cos(a4);
    return s;
  }

  function genBase(P) {
    const w = P.w, h = P.h, U = P.U, cx = P.cx, cy = P.cy, R = P.R;
    // 行範囲 [y0, y1) を出力。陰影（AO・上方向への光線マーチ）のために上下に余白を計算する
    const y0 = P.y0 || 0, y1 = P.y1 || h;
    const rBlur = Math.max(2, Math.round(9 * U));
    const ya = Math.max(0, y0 - Math.ceil(100 * U) - rBlur - 6), yb = Math.min(h, y1 + rBlur + 6);
    const nh = yb - ya, n = w * nh;
    const F = fossilParams(P);
    const tm = timer();
    const rng = rngOf(P.seed * 101 + 9);
    const H = new Float32Array(n);
    // 母岩：きめの細かい泥岩
    addNoise(H, w, h, 50 * U, 320 * U, 4 * U, 0.5, rng, 1, ya, yb);
    addNoise(H, w, h, 6 * U, 36 * U, 1.3 * U, 0.6, rng, 1, ya, yb);
    addNoise(H, w, h, 1.4, 3, 0.3, 0.7, rng, 1, ya, yb);
    const Fcol = coarse(w, h, 5 * U, 20 * U, 320 * U, 0.6, rng);
    const Fstain = coarse(w, h, 6 * U, 40 * U, 300 * U, 0.55, rng);
    const Fshell = coarse(w, h, 3 * U, 14 * U, 120 * U, 0.6, rng);
    const Fero = coarse(w, h, 2 * U, 6 * U, 40 * U, 0.6, rng);
    const Fjit = coarse(w, h, 6 * U, 40 * U, 300 * U, 0.5, rng);
    const Fir = coarse(w, h, 3 * U, 20 * U, 160 * U, 0.6, rng);

    const out = new Uint8ClampedArray(n * 4);
    // 化石の外接矩形（余韻用の別ライティング画像に使う）
    const bx0 = Math.max(0, Math.floor(cx - R * 1.12)), bx1 = Math.min(w, Math.ceil(cx + R * 1.12));
    const by0 = Math.max(0, Math.floor(cy - R * 1.12)), by1 = Math.min(h, Math.ceil(cy + R * 1.12));
    const bw = bx1 - bx0, bh = by1 - by0;
    const gloss = new Uint8Array(bw * bh), irid = new Uint8Array(bw * bh);

    const Sc = rowSampler(Fcol, w), Ss = rowSampler(Fstain, w), Sj = rowSampler(Fjit, w);
    const Ssh = rowSampler(Fshell, w), Ser = rowSampler(Fero, w), Sir = rowSampler(Fir, w);
    const seedM = (P.seed * 5 + 11) | 0;
    const palM = [[0, 98, 78, 58], [0.5, 124, 100, 76], [1, 150, 124, 94]];
    const c = [0, 0, 0];
    // 化石を横切るひび
    const ca = F.crackA, cnx = Math.cos(ca), cny = Math.sin(ca);
    const cpx = cx + Math.cos(ca + 1.57) * R * F.crackOff, cpy = cy + Math.sin(ca + 1.57) * R * F.crackOff;

    tm.mark('noise');
    // --- 母岩の色 ---
    const Flam = coarse(w, h, 6 * U, 80 * U, 500 * U, 0.5, rng);
    const Sl = rowSampler(Flam, w);
    const crR0 = R * 0.95, crR1 = R * 1.7;
    const PM = palLut(palM), iL1 = 1 / (3.2 * U), iL2 = 1 / (11 * U);
    for (let y = ya; y < yb; y++) {
      const col = Sc.fill(y), stn = Ss.fill(y), jit = Sj.fill(y), lam = Sl.fill(y), ero = Ser.fill(y);
      for (let x = 0; x < w; x++) {
        const i = (y - ya) * w + x, o = i * 4;
        // うっすらとした葉理（細い縞）
        const yl = y + lam[x] * 30 * U + 100000;
        const lb = fsin(yl * iL1) * 0.5 + fsin(yl * iL2 + 1.3) * 0.5;
        let ti = ((0.5 + col[x] * 0.24 + lb * 0.07) * 255) | 0; ti = ti < 0 ? 0 : ti > 255 ? 255 : ti; ti *= 3;
        let r = PM[ti], g = PM[ti + 1], b = PM[ti + 2];
        const st = sm(0.5, 1.8, stn[x]);
        r += st * 22; g += st * 8; b -= st * 8;
        // 粗い粒・小石のくぼみ
        const gp = sm(2.0, 2.8, ero[x]) * 0.8;
        H[i] -= gp * 1.2 * U; r *= 1 - gp * 0.12; g *= 1 - gp * 0.12; b *= 1 - gp * 0.1;
        const hs = hash2(x, y, seedM);
        if (hs < 0.0012) { // 細かな貝殻片
          r = 172; g = 162; b = 142; H[i] += 0.6;
        } else if (hs < 0.03) {
          const k = -0.15; r += r * k; g += g * k; b += b * k;
        } else { const k2 = (hs - 0.5) * 0.07; r += r * k2; g += g * k2; b += b * k2; }
        // ひび（化石の近くだけ。母岩と化石をまとめて横切る）
        const dc = (x - cpx) * cny - (y - cpy) * cnx + jit[x] * 7 * U + ero[x] * 0.6 * U;
        const ad = Math.abs(dc);
        if (ad < 2.6 * U) {
          const dd = Math.hypot(x - cx, y - cy);
          const fade = 1 - sm(crR0, crR1, dd);
          if (fade > 0) {
            const k = (1 - ad / (2.6 * U)) * fade;
            H[i] -= k * k * 3.2 * U;
            r *= 1 - 0.5 * k; g *= 1 - 0.5 * k; b *= 1 - 0.45 * k;
          }
        }
        out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = 255;
      }
    }

    tm.mark('matrix');
    // --- アンモナイト ---
    const W = F.W, lnW = F.lnW, invW = 1 / W, dir = F.dir, th0 = F.th0, phiMax = F.phiMax;
    const phiBC = phiMax - F.bodyLen, dSep = TAU / F.nsep;
    const Nrib = F.Nrib, bend = F.bend, ub = F.ub;
    const rMin = R * 0.004, R2 = (R * 1.04) * (R * 1.04);
    const dS = [0];
    const edgeCol = [156, 128, 92];
    for (let y = Math.max(by0, ya); y < Math.min(by1, yb); y++) {
      const shl = Ssh.fill(y), ero = Ser.fill(y), stn = Ss.fill(y), ir = Sir.fill(y), jit = Sj.fill(y);
      for (let x = bx0; x < bx1; x++) {
        const dx = (x - cx) * dir, dy = y - cy, r2 = dx * dx + dy * dy;
        if (r2 > R2) continue;
        const i = (y - ya) * w + x, o = i * 4, bi = (y - by0) * bw + (x - bx0);
        const r = Math.sqrt(r2);
        if (r < rMin) continue; // 中心は母岩
        const th = Math.atan2(dy, dx) - th0;
        const s = Math.log(r / R) / lnW;
        const q = (phiMax - th) / TAU + s;
        const k = Math.ceil(q);
        const u = q - k + 1;
        const phi = th + TAU * k;
        const rOut = r * Math.exp((1 - u) * lnW);
        const ww = rOut * (1 - invW);
        const dOut = rOut - r, dIn = r - rOut * invW;
        const brk = 0.05 + 0.035 * Math.sin(u * 9 + F.apA) + 0.025 * Math.sin(u * 23 + F.apB);
        const phiEnd = phiMax - brk;
        if (phi > phiEnd) {
          // 殻の外側（母岩）— 内側の巻きとの境界をなめらかに
          const eA = (phi - phiEnd) * r;
          let cov = 0;
          if (phi - TAU <= phiEnd) cov = clamp01(0.5 - dIn);
          const cA = clamp01(0.5 - eA);
          if (cA > cov && phi - TAU < phiEnd) cov = Math.max(cov, cA * clamp01(0.5 - dIn + 3));
          // 殻のまわりの掘り跡：少し暗く・低く
          const ring = Math.min(dIn, eA);
          if (ring < 6 * U) {
            const kk = 1 - ring / (6 * U);
            H[i] -= kk * 1.2 * U;
            out[o] *= 1 - 0.18 * kk; out[o + 1] *= 1 - 0.18 * kk; out[o + 2] *= 1 - 0.16 * kk;
          }
          if (cov > 0) {
            out[o] += (edgeCol[0] - out[o]) * cov; out[o + 1] += (edgeCol[1] - out[o + 1]) * cov; out[o + 2] += (edgeCol[2] - out[o + 2]) * cov;
          }
          continue;
        }
        const isLast = phi + TAU > phiEnd;
        const eOut = isLast ? dOut : 1e9;
        const eAp = (phiEnd - phi) * r;
        const eMin = eOut < eAp ? eOut : eAp;
        let cov = clamp01(eMin + 0.5);
        cov *= sm(0.5 * U, 1.6 * U, ww); // ごく内側の巻きは母岩に溶ける
        if (cov <= 0) continue;
        const kf = (phiMax - phi) / TAU; // 外から何巻き目か（連続値）
        // 断面（丸みのある巻き）
        const sn = Math.sin(Math.PI * u);
        const prof = Math.sqrt(sn) * (0.72 + 0.28 * sn);
        const hd = 0.2 * ww;
        let hh = hd * prof;
        // 母岩から一段浮き上がる
        hh += 0.028 * R * sm(0, 6 * U, eMin) * (isLast ? 1 : 1);
        // 肋（リブ）：内側で1本、外側で二股に分かれる
        const bodyF = 1 - 0.45 * sm(phiMax - 1.2, phiMax, phi);
        const ribA = 0.065 * ww * sm(0.03, 0.13, u) * (1 - sm(0.92, 0.995, u)) * bodyF;
        const ben = -bend * (1.5 * u * u - 0.35 * u);
        const psi = Nrib * phi + ben;
        let rib;
        const cp = 0.5 + 0.5 * Math.cos(psi);
        if (u < ub) {
          rib = cp * cp * cp;
        } else {
          const dl = 1.5708 * sm(ub, ub + 0.26, u);
          const c1 = 0.5 + 0.5 * Math.cos(psi - dl), c2 = 0.5 + 0.5 * Math.cos(psi + dl);
          const a = c1 * c1 * c1, b = c2 * c2 * c2;
          rib = (a > b ? a : b) * (1 - 0.15 * sm(ub, 1, u));
        }
        // 浸食
        const er = ero[x];
        hh -= Math.max(0, er - 0.7) * 0.03 * ww;
        // 殻（真珠層）が残っている部分
        const shellP = sm(0.15, 0.55, shl[x] + F.shellBias - 0.75 * sm(0.55, 1.15, kf) - 0.2 * kf);
        const growth = Math.sin((Nrib * 4.1) * phi + ben * 4.1) * 0.0025 * ww * shellP;
        hh += ribA * rib + growth + shellP * 1.1 * U;

        // ---- 色 ----
        const stain = sm(-0.2, 1.6, stn[x] + 0.35 * Math.sin(phi * 0.7));
        let cr = 222 - stain * 30, cg = 190 - stain * 52, cb = 138 - stain * 60;
        const grey = Math.min(1, Math.max(0, kf - 0.4) * 0.17);
        cr += (168 - cr) * grey; cg += (142 - cg) * grey; cb += (108 - cb) * grey;
        const seam = (1 - sm(0, 0.09, u)) + (1 - sm(0.91, 1, u)) * 0.7;
        cr *= 1 - 0.22 * seam; cg *= 1 - 0.25 * seam; cb *= 1 - 0.27 * seam;
        cr *= 1 - Math.max(0, er - 0.9) * 0.08; cg *= 1 - Math.max(0, er - 0.9) * 0.08;
        // 縫合線（気室の境目）— 殻のはがれた内形にだけ見える
        if (phi < phiBC && ww > 9 * U && shellP < 0.95) {
          const As = 0.13 * ww / r;
          const S = suture(u, F, dS);
          const ph = (phi + As * S) / dSep;
          const fr = ph - Math.round(ph);
          const arc = Math.abs(fr * dSep) * r;
          const sl = r * As * dS[0] / ww;
          const dist = arc / Math.sqrt(1 + sl * sl);
          const sut = (1 - sm(0.45 * U, 1.5 * U, dist)) * (1 - shellP) * sm(9 * U, 22 * U, ww) * sm(0.02, 0.08, u) * (1 - sm(0.94, 0.99, u));
          cr *= 1 - 0.3 * sut; cg *= 1 - 0.36 * sut; cb *= 1 - 0.4 * sut;
          hh -= sut * 0.3 * U;
        }
        // 殻の色（灰褐色・つや）
        const sr = 162 + ir[x] * 10, sg = 132 + ir[x] * 6, sb = 98;
        cr += (sr - cr) * shellP; cg += (sg - cg) * shellP; cb += (sb - cb) * shellP;
        // ひびは化石の上も通る
        const dc = (x - cpx) * cny - (y - cpy) * cnx + jit[x] * 7 * U;
        const ad = Math.abs(dc + er * 0.6 * U);
        if (ad < 2.6 * U) { const kk = 1 - ad / (2.6 * U); cr *= 1 - 0.55 * kk; cg *= 1 - 0.55 * kk; cb *= 1 - 0.5 * kk; hh -= kk * kk * 3 * U; }
        // 粒
        const hs = hash2(x, y, seedM + 7);
        const kg = (hs - 0.5) * 0.07; cr += cr * kg; cg += cg * kg; cb += cb * kg;

        H[i] += hh * cov;
        out[o] += (cr - out[o]) * cov; out[o + 1] += (cg - out[o + 1]) * cov; out[o + 2] += (cb - out[o + 2]) * cov;
        gloss[bi] = (0.12 + 0.75 * shellP) * cov * 255;
        irid[bi] = ((ir[x] * 0.35 + phi * 0.05 + u * 0.4) % 1 + 1) % 1 * 255;
      }
    }

    tm.mark('fossil');
    // --- 小さな二枚貝 ---
    const shells = [];
    const minD = Math.min(w, h);
    for (let tries = 0; tries < 60 && shells.length < 3; tries++) {
      const sx = w * (0.08 + rng() * 0.84), sy = h * (0.1 + rng() * 0.8);
      const sz = minD * (0.035 + rng() * 0.03);
      if (Math.hypot(sx - cx, sy - cy) < R * 1.32 + sz) continue;
      if (shells.some(s => Math.hypot(s.x - sx, s.y - sy) < s.sz + sz + 30 * U)) continue;
      shells.push({ x: sx, y: sy, sz, a: rng() * TAU, n: 13 + Math.floor(rng() * 8), bro: rng() });
    }
    for (const s of shells) stampBivalve(H, out, w, h, U, s, ya, yb);

    // --- 陰影 ---
    tm.mark('shells');
    const fx = shadeBase(H, out, w, nh, ya, y0, y1, rBlur, U, R, cx, cy, bx0, by0, bw, bh, gloss, irid, P.seed);
    tm.mark('shade');
    return { rgba: out.slice((y0 - ya) * w * 4, (y1 - ya) * w * 4), y0, y1, fx, prof: tm.prof };
  }

  function stampBivalve(H, out, w, h, U, s, ya, yb) {
    const ca = Math.cos(s.a), sa = Math.sin(s.a), sz = s.sz;
    const x0 = Math.max(0, Math.floor(s.x - sz * 1.2)), x1 = Math.min(w, Math.ceil(s.x + sz * 1.2));
    const y0 = Math.max(ya, Math.floor(s.y - sz * 1.2)), y1 = Math.min(yb, Math.ceil(s.y + sz * 1.2));
    // 蝶番を原点とし、扇形に広がる貝殻
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const px = x - s.x, py = y - s.y;
        const lx = px * ca + py * sa, ly = -px * sa + py * ca; // ly: 殻頂→腹縁方向
        const hy = ly + sz * 0.45;
        const rho = Math.hypot(lx, hy);
        const al = Math.atan2(lx, hy);
        const aa = Math.abs(al);
        let Rb = sz * (0.95 - 0.22 * al * al);
        let inside = rho < Rb && aa < 1.25;
        // 耳（蝶番の両側）
        const ear = Math.abs(lx) < sz * 0.42 && hy > -sz * 0.02 && hy < sz * 0.16;
        if (!inside && !ear) continue;
        const i = y * w + x, o = (i - ya * w) * 4;
        let e = inside ? (Rb - rho) : Math.min(sz * 0.42 - Math.abs(lx), hy + sz * 0.02, sz * 0.16 - hy);
        const cov = clamp01(e / Math.max(1, 0.8 * U) + 0.2);
        const t = inside ? rho / Rb : 0.1;
        let hh = inside ? sz * 0.17 * Math.sqrt(Math.max(0, 1 - t * t)) * (1 - 0.25 * aa) : sz * 0.03;
        const rb = 0.5 + 0.5 * Math.cos(al * s.n * 2.0);
        hh += sz * 0.022 * rb * rb * sm(0.08, 0.3, t);
        hh += sz * 0.006 * Math.sin(rho / (sz * 0.045));
        let cr = 190, cg = 178, cb = 154;
        const band = 0.5 + 0.5 * Math.sin(rho / (sz * 0.09));
        cr -= band * 16; cg -= band * 16; cb -= band * 14;
        const tint = 0.5 + 0.5 * Math.sin(lx * 0.07 + ly * 0.05 + s.a * 3);
        cr -= tint * 14; cg -= tint * 18; cb -= tint * 20;
        // 欠け
        if (s.bro > 0.5 && lx > sz * 0.35 && ly > sz * 0.15) continue;
        H[i - ya * w] += hh * cov;
        out[o] += (cr - out[o]) * cov; out[o + 1] += (cg - out[o + 1]) * cov; out[o + 2] += (cb - out[o + 2]) * cov;
      }
    }
  }

  function shadeBase(H, out, w, nh, ya, y0, y1, rBlur, U, R, cx, cy, bx0, by0, bw, bh, gloss, irid, seedF) {
    const n = w * nh, yb = ya + nh;
    const B = new Float32Array(n), T = new Float32Array(n);
    boxBlur(H, B, T, w, nh, rBlur);
    let maxH = -1e9;
    for (let y = Math.max(by0, ya); y < Math.min(by0 + bh, yb); y++) for (let x = bx0; x < bx0 + bw; x++) { const v = H[(y - ya) * w + x]; if (v > maxH) maxH = v; }
    const amb = 0.34;
    // 影を落とす方向（光源へ向かう方向）
    const la = Math.hypot(LA[0], LA[1]), lb = Math.hypot(LB[0], LB[1]);
    const tA = LA[2] / la, tB = LB[2] / lb;
    const dAx = LA[0] / la, dAy = LA[1] / la, dBx = LB[0] / lb, dBy = LB[1] / lb;
    const steps = [2, 4, 6.5, 9.5, 13, 17.5, 23, 30, 38, 48, 60, 75, 92, 112].map(v => v * U);
    const HA = nrm([LA[0], LA[1], LA[2] + 1]), HB = nrm([LB[0], LB[1], LB[2] + 1]);
    const fy0 = Math.max(0, Math.min(bh, y0 - by0)), fy1 = Math.max(fy0, Math.min(bh, y1 - by0)), fh = fy1 - fy0;
    const litB = new Uint8ClampedArray(bw * fh * 4), specA = new Uint8ClampedArray(bw * fh * 4), specB = new Uint8ClampedArray(bw * fh * 4);
    const aoK = 0.075 / U;
    const OT = outline(fossilParams({ seed: seedF }), R, 360);

    // 影は半分の解像度で求めて補間する（やわらかい影なので十分）
    const hw = (bw >> 1) + 2, hh = (bh >> 1) + 2;
    const H2 = new Float32Array(hw * hh), SA = new Float32Array(hw * hh), SB = new Float32Array(hw * hh);
    for (let yy = 0; yy < hh; yy++) {
      const ga = by0 + yy * 2;
      if (ga < ya || ga >= yb) continue;
      const r0 = ga - ya, r1 = Math.min(nh - 1, r0 + 1);
      for (let xx = 0; xx < hw; xx++) {
        const x0 = Math.min(w - 1, bx0 + xx * 2), x1 = Math.min(w - 1, x0 + 1);
        H2[yy * hw + xx] = (H[r0 * w + x0] + H[r0 * w + x1] + H[r1 * w + x0] + H[r1 * w + x1]) * 0.25;
      }
    }
    // 出力する行に必要な範囲だけ影を求める
    const sy0 = Math.max(0, ((y0 - by0) >> 1) - 2), sy1 = Math.min(hh, ((y1 - by0) >> 1) + 3);
    const st2 = steps.map(v => v * 0.5);
    function shadow2(dst, dx, dy, tE) {
      for (let yy = sy0; yy < sy1; yy++) {
        for (let xx = 0; xx < hw; xx++) {
          const i = yy * hw + xx, h0 = H2[i];
          let occ = 0;
          for (let k = 0; k < steps.length; k++) {
            const d = steps[k], need = d * tE;
            if (maxH - h0 < need) break;
            const sx = (xx + dx * st2[k] + 0.5) | 0, sy = (yy + dy * st2[k] + 0.5) | 0;
            if (sx < 0 || sy < 0 || sx >= hw || sy >= hh) break;
            const v = (H2[sy * hw + sx] - h0 - need) / (1.6 * U + d * 0.22);
            if (v > occ) { occ = v; if (occ >= 1) { occ = 1; break; } }
          }
          dst[i] = 1 - 0.78 * occ;
        }
      }
    }
    shadow2(SA, dAx, dAy, tA);
    shadow2(SB, dBx, dBy, tB);
    function samp2(S, x, y) {
      const fx = (x - bx0) * 0.5, fy = (y - by0) * 0.5;
      const ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy, i = iy * hw + ix;
      const a = S[i] + (S[i + 1] - S[i]) * tx, b = S[i + hw] + (S[i + hw + 1] - S[i + hw]) * tx;
      return a + (b - a) * ty;
    }

    for (let y = y0; y < y1; y++) {
      const ly = y - ya;
      const ym = ly > 0 ? -w : 0, yp = ly < nh - 1 ? w : 0;
      const inBy = y >= by0 && y < by0 + bh;
      for (let x = 0; x < w; x++) {
        const i = ly * w + x, o = i * 4;
        const xm = x > 0 ? -1 : 0, xp = x < w - 1 ? 1 : 0;
        const nx = (H[i + xm] - H[i + xp]) * 0.5, ny = (H[i + ym] - H[i + yp]) * 0.5;
        const il = 1 / Math.sqrt(nx * nx + ny * ny + 1);
        const Nx = nx * il, Ny = ny * il, Nz = il;
        let dA = Nx * LA[0] + Ny * LA[1] + Nz * LA[2]; if (dA < 0) dA = 0;
        const cav = B[i] - H[i];
        const ao = cav > 0 ? 1 - Math.min(0.6, cav * aoK) : 1 + Math.min(0.06, -cav * aoK * 0.3);
        const inBox = inBy && x >= bx0 && x < bx0 + bw;
        let shA = 1;
        if (inBox) shA = samp2(SA, x, y);
        const sA = (amb + (0.66 / LA[2]) * dA * shA) * ao;
        const ar = out[o], ag = out[o + 1], ab = out[o + 2];
        if (inBox) {
          const bi = (y - by0) * bw + (x - bx0), bo = ((y - by0 - fy0) * bw + (x - bx0)) * 4;
          let dB = Nx * LB[0] + Ny * LB[1] + Nz * LB[2]; if (dB < 0) dB = 0;
          const shB = samp2(SB, x, y);
          const sB = (amb + (0.66 / LB[2]) * dB * shB) * ao;
          const dx = x - cx, dy = y - cy, rr = Math.sqrt(dx * dx + dy * dy);
          const ro = outlineAt(OT, Math.atan2(dy, dx));
          const fe = 1 - sm(ro + 0.015 * R, ro + 0.06 * R, rr);
          litB[bo] = ar * sB; litB[bo + 1] = ag * sB; litB[bo + 2] = ab * sB; litB[bo + 3] = fe * 255;
          const gl = gloss[bi] / 255;
          if (gl > 0.01 && fe > 0) {
            let hA = Nx * HA[0] + Ny * HA[1] + Nz * HA[2]; if (hA < 0) hA = 0;
            let hB = Nx * HB[0] + Ny * HB[1] + Nz * HB[2]; if (hB < 0) hB = 0;
            // 光沢：殻は鋭く、内形はにぶく
            const sharp = gl > 0.4;
            let pA = hA * hA; pA *= pA; pA *= pA; // ^8
            let pB = hB * hB; pB *= pB; pB *= pB;
            if (sharp) { pA *= pA; pA *= pA * hA; pB *= pB; pB *= pB * hB; }
            const iA = Math.min(1, pA * gl * 1.6) * shA * fe, iB = Math.min(1, pB * gl * 1.6) * shB * fe;
            // 真珠層の虹色（殻の部分のみ）
            const t = irid[bi] / 255, m = sm(0.35, 0.8, gl) * 0.7;
            const hr = 0.5 + 0.5 * Math.cos(TAU * (t + 0.0)), hg = 0.5 + 0.5 * Math.cos(TAU * (t + 0.33)), hbl = 0.5 + 0.5 * Math.cos(TAU * (t + 0.67));
            const r = 255 * (1 - m) + (170 + 85 * hr) * m, g = 236 * (1 - m) + (165 + 85 * hg) * m, b = 200 * (1 - m) + (160 + 85 * hbl) * m;
            specA[bo] = r; specA[bo + 1] = g; specA[bo + 2] = b; specA[bo + 3] = iA * 255;
            specB[bo] = r; specB[bo + 1] = g; specB[bo + 2] = b; specB[bo + 3] = iB * 255;
          }
        }
        out[o] = ar * sA; out[o + 1] = ag * sA; out[o + 2] = ab * sA;
      }
    }
    return { x: bx0, y: by0, w: bw, h: bh, fy0, fh, litB, specA, specB };
  }

  function run(type, P) {
    if (type === 'cover') return genCover(P);
    if (type === 'base') return genBase(P);
    throw new Error('unknown job ' + type);
  }

  return { run, genCover, genBase, fossilParams, outline, outlineAt, LA, LB };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = F72GEN;

// Worker として読み込まれた場合
if (typeof window === 'undefined' && typeof self !== 'undefined' && typeof importScripts === 'function') {
  self.onmessage = function (e) {
    const t0 = Date.now();
    const res = F72GEN.run(e.data.type, e.data.P);
    const transfer = [res.rgba.buffer];
    if (res.fx) transfer.push(res.fx.litB.buffer, res.fx.specA.buffer, res.fx.specB.buffer);
    res.ms = Date.now() - t0;
    self.postMessage({ id: e.data.id, res }, transfer);
  };
}
