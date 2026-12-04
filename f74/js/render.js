// f74 磁性流体 — 液面のレンダラ（Canvas 2D の ImageData に直接描く）
// 画面の縦の列ごとに、手前から奥へ液面をなぞり、見えている部分だけを塗る（ボクセル地形方式）。
// 投影は「縦の線が縦のまま」になる軽い遠近法なので、この方式が厳密に成り立つ。
// 陰影は法線から反射ベクトルを作り、環境マップ（部屋）を引く。磁石の映り込みも計算する。
(function () {
  'use strict';
  const F74 = (window.F74 = window.F74 || {});

  function Renderer() {
    this.env = F74.Env.build();
    this.tone = F74.Env.buildTone(1.0);
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.bw = 0;
    this.bh = 0;
    this.q = 0.7;
    this.rowK = 0.85; // 1px あたりの奥行きサンプル数
  }

  // view: {S,cx,cy,K,sinT,cosT}（CSS px）, q: CSS px あたりのバッファ px
  Renderer.prototype.setup = function (view, q) {
    this.view = view;
    this.q = q;
    const S = view.S,
      K = view.K,
      sinT = view.sinT,
      cosT = view.cosT;
    const s1 = S / (1 + K),
      sm1 = S / (1 - K);
    const HB = 0.6;
    const x0 = view.cx - sm1 - 3,
      x1 = view.cx + sm1 + 3;
    const y0 = view.cy - (sinT + HB * cosT) * s1 - 3;
    const y1 = view.cy + (sinT + 0.1 * cosT) * sm1 + 3;
    this.bx = x0;
    this.by = y0;
    this.bwCss = x1 - x0;
    this.bhCss = y1 - y0;
    const bw = Math.max(16, Math.ceil(this.bwCss * q));
    const bh = Math.max(16, Math.ceil(this.bhCss * q));
    this.bwCss = bw / q;
    this.bhCss = bh / q;
    this.bw = bw;
    this.bh = bh;
    this.canvas.width = bw;
    this.canvas.height = bh;
    this.img = this.ctx.createImageData(bw, bh);
    this.buf = new Uint32Array(this.img.data.buffer);

    const Sb = S * q;
    this.cxb = (view.cx - x0) * q;
    const cyb = (view.cy - y0) * q;
    // 行（奥行き方向のサンプル）
    const ext = sinT * (s1 + sm1) * q;
    const nY = Math.ceil(ext * this.rowK) + 8;
    this.nY = nY;
    this.ry = new Float32Array(nY);
    this.rA = new Float32Array(nY);
    this.rBase = new Float32Array(nY);
    this.rZs = new Float32Array(nY);
    this.rHW = new Float32Array(nY);
    this.rIY = new Int32Array(nY);
    this.rFY = new Float32Array(nY);
    this.rInvS = new Float32Array(nY);
    this.rVy = new Float32Array(nY);
    this.rVi = new Float32Array(nY);
    this.Sb = Sb;
    this.cyb = cyb;
  };

  Renderer.prototype.bindSim = function (sim) {
    this.sim = sim;
    const nY = this.nY;
    const S = this.view.S * this.q,
      K = this.view.K,
      sinT = this.view.sinT,
      cosT = this.view.cosT;
    const RY = 0.9995;
    for (let j = 0; j < nY; j++) {
      const y = -RY + (2 * RY * (j + 0.5)) / nY;
      const s = S / (1 + K * y);
      this.ry[j] = y;
      this.rInvS[j] = 1 / s;
      this.rA[j] = sim.INV / s;
      this.rBase[j] = this.cyb - y * sinT * s;
      this.rZs[j] = cosT * s;
      this.rHW[j] = Math.sqrt(Math.max(0, RY * RY - y * y)) * s;
      const gy = (y + sim.EXT) * sim.INV;
      const iy = Math.floor(gy);
      this.rIY[j] = iy * sim.N;
      this.rFY[j] = gy - iy;
      // 目からこの行への視線（x と高さの影響は小さいので行ごとに近似）
      const D = 1 / K;
      const vy = y + D * cosT,
        vz = D * sinT;
      this.rVy[j] = vy;
      this.rVi[j] = 1 / Math.sqrt(vy * vy + vz * vz);
    }
    this.Ez = (1 / K) * sinT;
  };

  // mags: [{x,y,zb,zt,hx,hy,rr,ang}]  棒磁石（直方体）と木の棒
  Renderer.prototype.render = function (mags) {
    const sim = this.sim;
    const N = sim.N;
    const HG = sim.HG,
      N4 = N * 4;
    const bw = this.bw,
      bh = this.bh,
      buf = this.buf;
    const env = this.env,
      ES = F74.Env.ES,
      ESh = ES * 0.5,
      ESm = ES - 1;
    const tone = this.tone,
      TS = F74.Env.TONE_SCALE,
      TN1 = F74.Env.TONE_N - 1;
    const nY = this.nY;
    const ry = this.ry,
      rA = this.rA,
      rBase = this.rBase,
      rZs = this.rZs,
      rHW = this.rHW,
      rIY = this.rIY,
      rFY = this.rFY,
      rInvS = this.rInvS,
      rVy = this.rVy,
      rVi = this.rVi;
    const Bx = sim.EXT * sim.INV;
    const cxb = this.cxb;
    const Ez = this.Ez;
    const F0 = 0.06;

    // 磁石の映り込みの対象（何本でも・回転していてもよい）
    const ML = this.ML || (this.ML = []);
    let nm = 0;
    for (let k = 0; k < mags.length; k++) {
      const m = mags[k];
      if (!m || m.hidden) continue;
      const P = ML[nm] || (ML[nm] = {});
      P.x = m.x;
      P.y = m.y;
      P.ca = Math.cos(m.ang || 0);
      P.sa = Math.sin(m.ang || 0);
      P.hx = m.hx;
      P.hy = m.hy;
      P.zb = m.zb;
      P.zt = m.zt;
      P.rr = m.rr;
      P.rr2 = m.rr * m.rr;
      P.R = Math.hypot(m.hx, m.hy) + 0.32;
      P.Rb = Math.hypot(m.hx, m.hy) + 0.02;
      nm++;
    }
    // 隣の突起による映り込みの遮り（反射した光線を少しだけたどる）
    const box = sim.box;
    const doOcc = !!(box && box.on);
    const ox0 = doOcc ? box.x0 : 0,
      ox1 = doOcc ? box.x1 : 0,
      oy0 = doOcc ? box.y0 : 0,
      oy1 = doOcc ? box.y1 : 0;
    const hmax = sim.hmax + 0.005;
    const OT = this.OT || (this.OT = new Float32Array([0.022, 0.045, 0.072, 0.105, 0.145, 0.195, 0.26, 0.34]));
    const NST = OT.length;
    const INVc = sim.INV,
      EXT = sim.EXT;
    const SH = F74.Env.SHARP;
    const TUBES = this.TUBES || (this.TUBES = new Float32Array([].concat.apply([], SH.tubes)));
    const PAN = SH.panel;
    const iSoft = 1 / SH.soft;
    const sE0 = Math.min(TUBES[0], TUBES[5], TUBES[10], PAN[0]) - 0.01,
      sE1 = Math.max(TUBES[0], TUBES[5], TUBES[10], PAN[1]) + 0.01;
    const tmp = this.tmp || (this.tmp = new Float32Array(3));

    buf.fill(0);

    for (let i = 0; i < bw; i++) {
      const X = i + 0.5 - cxb;
      let hz = 1e9; // ここまでに塗った一番上の位置（float）
      let botI = bh; // ここまでに塗った一番上の行
      let pv = false;
      let pr = 0,
        pg = 0,
        pb = 0;
      let started = false;
      let jn = 0;
      for (let j = 0; j < nY; j = jn) {
        jn = j + 1;
        const hw = rHW[j];
        if (X <= -hw || X >= hw) {
          if (started) break;
          continue;
        }
        const gxf = X * rA[j] + Bx;
        const ix = gxf | 0;
        const fx = gxf - ix;
        const k = (rIY[j] + ix) * 4;
        const fy = rFY[j];
        const a00 = HG[k],
          a10 = HG[k + 4],
          a01 = HG[k + N4],
          a11 = HG[k + N4 + 4];
        const h0 = a00 + (a10 - a00) * fx;
        const h = h0 + (a01 + (a11 - a01) * fx - h0) * fy;
        const sy = rBase[j] - h * rZs[j];
        // 平らで何もないところは1行とばす（色は前後の間を補間で埋まる）
        if (HG[k + 3] < 0.5 && HG[k + N4 + 3] < 0.5) jn = j + 2;
        if (sy >= hz) {
          pv = false;
          continue;
        }
        // ---- 見えている：陰影
        let top = Math.ceil(sy - 0.5);
        if (top < 0) top = 0;
        const x = X * rInvS[j];
        const y = ry[j];
        const g00 = HG[k + 1],
          g10 = HG[k + 5],
          g01 = HG[k + N4 + 1],
          g11 = HG[k + N4 + 5];
        const gx0 = g00 + (g10 - g00) * fx;
        const gx = gx0 + (g01 + (g11 - g01) * fx - gx0) * fy;
        const q00 = HG[k + 2],
          q10 = HG[k + 6],
          q01 = HG[k + N4 + 2],
          q11 = HG[k + N4 + 6];
        const gy0 = q00 + (q10 - q00) * fx;
        const gy = gy0 + (q01 + (q11 - q01) * fx - gy0) * fy;
        const il = 1 / Math.sqrt(gx * gx + gy * gy + 1);
        const nx = -gx * il,
          ny = -gy * il,
          nz = il;
        const vi = rVi[j];
        const vx = x * vi,
          vy = rVy[j] * vi,
          vz = (h - Ez) * vi;
        const dn = vx * nx + vy * ny + vz * nz;
        const rx = vx - 2 * dn * nx,
          ryy = vy - 2 * dn * ny,
          rz = vz - 2 * dn * nz;
        let c = -dn;
        if (c < 0) c = 0;
        else if (c > 1) c = 1;
        const c1 = 1 - c;
        const c2 = c1 * c1;
        let Fr = F0 + (1 - F0) * c2 * c2 * c1;
        // 縁（ガラスに接するメニスカス）はすれすれの反射で点々と光りやすいので抑える
        if (x * x + y * y > 0.88) Fr *= 0.35;

        let er = 0,
          eg = 0,
          eb = 0;
        let hit = false;
        // 磁石（直方体）と棒の映り込み
        if (rz > 0 && nm > 0) {
          let tBest = 1e9;
          for (let mi = 0; mi < nm; mi++) {
            const P = ML[mi];
            const ox = x - P.x,
              oy = y - P.y;
            if (ox > P.R || ox < -P.R || oy > P.Rb) continue;
            const ca = P.ca,
              sa = P.sa;
            const lx = ox * ca + oy * sa,
              ly = -ox * sa + oy * ca;
            const lrx = rx * ca + ryy * sa,
              lry = -rx * sa + ryy * ca;
            const hx = P.hx,
              hy = P.hy;
            // スラブ法
            let t0 = 0,
              t1 = 1e9,
              face = -1;
            let ta, tb;
            if (lrx > 1e-6 || lrx < -1e-6) {
              ta = (-hx - lx) / lrx;
              tb = (hx - lx) / lrx;
              if (ta > tb) {
                const tt = ta;
                ta = tb;
                tb = tt;
              }
              if (ta > t0) {
                t0 = ta;
                face = 0;
              }
              if (tb < t1) t1 = tb;
            } else if (lx < -hx || lx > hx) t1 = -1;
            if (t1 > t0) {
              if (lry > 1e-6 || lry < -1e-6) {
                ta = (-hy - ly) / lry;
                tb = (hy - ly) / lry;
                if (ta > tb) {
                  const tt = ta;
                  ta = tb;
                  tb = tt;
                }
                if (ta > t0) {
                  t0 = ta;
                  face = 1;
                }
                if (tb < t1) t1 = tb;
              } else if (ly < -hy || ly > hy) t1 = -1;
            }
            if (t1 > t0) {
              ta = (P.zb - h) / rz;
              tb = (P.zt - h) / rz;
              if (ta > t0) {
                t0 = ta;
                face = 2;
              }
              if (tb < t1) t1 = tb;
            }
            if (t1 > t0 && face >= 0) {
              if (t0 < tBest) {
                tBest = t0;
                hit = true;
                if (face === 2) {
                  // 底面は黒い液を映して暗い
                  er = 0.03;
                  eg = 0.03;
                  eb = 0.032;
                } else {
                  // 側面：ニッケルめっきの鏡面でもう一度反射
                  let qx = lrx,
                    qy = lry;
                  if (face === 0) qx = -lrx;
                  else qy = -lry;
                  const r2x = qx * ca - qy * sa,
                    r2y = qx * sa + qy * ca;
                  const e2 = envLookup(env, ES, ESh, ESm, r2x, r2y, rz);
                  // 上のふちほど明るい（面取りが光る）
                  const zf = (h + t0 * rz - P.zb) / (P.zt - P.zb);
                  const kk = 0.18 + 0.3 * zf * zf;
                  er = env[e2] * kk;
                  eg = env[e2 + 1] * kk;
                  eb = env[e2 + 2] * kk * 0.97;
                }
              }
            } else {
              // 木の棒
              const A = rx * rx + ryy * ryy;
              const Bq = ox * rx + oy * ryy;
              const C2 = ox * ox + oy * oy - P.rr2;
              const disc = Bq * Bq - A * C2;
              if (disc > 0 && Bq < 0) {
                const tt = (-Bq - Math.sqrt(disc)) / A;
                const zh = h + tt * rz;
                if (zh > P.zt && tt < tBest) {
                  tBest = tt;
                  const hxx = (ox + tt * rx) / P.rr;
                  const lit = 0.5 + 0.5 * Math.max(0, -hxx * 0.7 + 0.3);
                  er = 0.36 * lit;
                  eg = 0.23 * lit;
                  eb = 0.12 * lit;
                  hit = true;
                }
              }
            }
          }
        }
        if (!hit) {
          let occl = rz <= 0;
          if (!occl && doOcc && x > ox0 && x < ox1 && y > oy0 && y < oy1 && h < hmax) {
            const rxy = Math.sqrt(rx * rx + ryy * ryy) + 1e-6;
            const ux = (rx / rxy) * INVc,
              uy = (ryy / rxy) * INVc;
            const slope = rz / rxy;
            const gx0 = (x + EXT) * INVc + 0.5,
              gy0 = (y + EXT) * INVc + 0.5;
            for (let st = 0; st < NST; st++) {
              const t = OT[st];
              const z = h + t * slope;
              if (z > hmax) break;
              const gi = (gx0 + ux * t) | 0,
                gj = (gy0 + uy * t) | 0;
              if (gi < 0 || gj < 0 || gi >= N || gj >= N) break;
              if (HG[(gj * N + gi) * 4] > z) {
                occl = true;
                break;
              }
            }
          }
          if (!occl) {
            const e = envLookup(env, ES, ESh, ESm, rx, ryy, rz);
            er = env[e];
            eg = env[e + 1];
            eb = env[e + 2];
            // 天井の蛍光灯・照明パネル（くっきりした映り込み）
            const rr2 = x * x + y * y;
            if (ryy > 0.3 && rr2 < 0.7) {
              const iy = 1 / ryy;
              const te = rz * iy,
                ta = rx * iy;
              if (te > sE0 && te < sE1) {
                let L = 0;
                for (let tb = 0; tb < 15; tb += 5) {
                  const d = TUBES[tb] - te;
                  const ad = d < 0 ? -d : d;
                  if (ad < TUBES[tb + 1] && ta > TUBES[tb + 2] && ta < TUBES[tb + 3]) {
                    let v = (TUBES[tb + 1] - ad) * iSoft;
                    if (v > 1) v = 1;
                    let w = (ta - TUBES[tb + 2]) * 60;
                    if (w > 1) w = 1;
                    let w2 = (TUBES[tb + 3] - ta) * 60;
                    if (w2 > 1) w2 = 1;
                    L += v * w * w2 * TUBES[tb + 4];
                  }
                }
                if (te > PAN[0] && te < PAN[1] && ta > PAN[2] && ta < PAN[3]) {
                  let v = Math.min(te - PAN[0], PAN[1] - te) * iSoft;
                  let w = Math.min(ta - PAN[2], PAN[3] - ta) * iSoft;
                  if (v > 1) v = 1;
                  if (w > 1) w = 1;
                  // 十字の桟
                  const me = te - (PAN[0] + PAN[1]) * 0.5,
                    ma = ta - (PAN[2] + PAN[3]) * 0.5;
                  const bar = (me < 0.0011 && me > -0.0011) || (ma < 0.0011 && ma > -0.0011) ? 0.2 : 1;
                  L += v * w * bar * PAN[4];
                }
                // 縁に近づくと細い線は点々にちらつくので、なめらかに消す
                // （縁のメニスカスで線が釣り針のように曲がるのも目立たせない）
                if (rr2 > 0.48) {
                  const t = (0.7 - rr2) * 4.545;
                  L *= t * t * (3 - 2 * t);
                }
                er += L * 0.97;
                eg += L;
                eb += L * 1.04;
              }
            }
          } else {
            // 黒い液（隣の突起や液面）を映す
            er = 0.008;
            eg = 0.008;
            eb = 0.009;
          }
        }
        // 液そのものはほぼ真っ黒
        const dif = 0.0025 + 0.002 * nz;
        const r = er * Fr + dif * 1.05,
          g = eg * Fr + dif,
          b = eb * Fr + dif * 0.95;

        let ri = (r * TS) | 0,
          gi = (g * TS) | 0,
          bi = (b * TS) | 0;
        if (ri > TN1) ri = TN1;
        if (gi > TN1) gi = TN1;
        if (bi > TN1) bi = TN1;
        const R = tone[ri],
          G = tone[gi],
          B = tone[bi];

        // ---- 塗る
        let bot = botI;
        const edge = !pv && started; // 手前の突起の輪郭のすぐ上から、奥の面が見え始めた
        if (!started) {
          bot = top + 1;
          started = true;
        }
        if (bot > bh) bot = bh;
        if (top < bot) {
          if (pv && hz - sy > 1.0) {
            const inv = 1 / (hz - sy);
            for (let p = top; p < bot; p++) {
              let t = (p + 0.5 - sy) * inv;
              if (t > 1) t = 1;
              else if (t < 0) t = 0;
              const rr = (R + (pr - R) * t) | 0,
                gg = (G + (pg - G) * t) | 0,
                b2 = (B + (pb - B) * t) | 0;
              buf[p * bw + i] = 0xff000000 | (b2 << 16) | (gg << 8) | rr;
            }
          } else {
            const col = 0xff000000 | (B << 16) | (G << 8) | R;
            for (let p = top; p < bot; p++) buf[p * bw + i] = col;
          }
          // 輪郭のなめらか化：境目の1ピクセルを手前と奥の色で面積比に混ぜる
          if (edge && bot < bh) {
            const a0 = bot - hz;
            if (a0 < -0.004) aaMix(buf, bot * bw + i, (bot - 1) * bw + i, 1 + a0);
            else if (a0 > 0.004) aaMix(buf, (bot - 1) * bw + i, bot * bw + i, 1 - a0);
          }
          botI = top;
        }
        hz = sy;
        pv = true;
        pr = R;
        pg = G;
        pb = B;
      }
      // いちばん奥の液面の縁（背景との境目）は半透明にしてなめらかに
      if (started && botI < bh) {
        const a0 = botI - hz;
        const k0 = botI * bw + i;
        if (a0 < -0.004) {
          buf[k0] = (buf[k0] & 0xffffff) | ((((1 + a0) * 255) | 0) << 24);
        } else if (a0 > 0.004 && botI > 0) {
          buf[k0 - bw] = (buf[k0] & 0xffffff) | (((a0 * 255) | 0) << 24);
        }
      }
    }
    void tmp;
    this.ctx.putImageData(this.img, 0, 0);
  };

  // buf[k] = buf[k] の色 × w + buf[o] の色 × (1-w)
  function aaMix(buf, k, o, w) {
    const c1 = buf[k],
      c2 = buf[o];
    const r2 = c2 & 255,
      g2 = (c2 >>> 8) & 255,
      b2 = (c2 >>> 16) & 255;
    const r = (r2 + ((c1 & 255) - r2) * w) | 0,
      g = (g2 + (((c1 >>> 8) & 255) - g2) * w) | 0,
      b = (b2 + (((c1 >>> 16) & 255) - b2) * w) | 0;
    buf[k] = 0xff000000 | (b << 16) | (g << 8) | r;
  }

  function envLookup(env, ES, ESh, ESm, rx, ry, rz) {
    const m = 1 / (1 + rz);
    let u = ((rx * m + 1) * ESh) | 0,
      w = ((ry * m + 1) * ESh) | 0;
    if (u < 0) u = 0;
    else if (u > ESm) u = ESm;
    if (w < 0) w = 0;
    else if (w > ESm) w = ESm;
    return (w * ES + u) * 3;
  }

  F74.Renderer = Renderer;
})();
