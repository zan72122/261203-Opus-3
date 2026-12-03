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
    const nY = Math.ceil(ext * 1.15) + 8;
    this.nY = nY;
    this.ry = new Float32Array(nY);
    this.rA = new Float32Array(nY);
    this.rBase = new Float32Array(nY);
    this.rZs = new Float32Array(nY);
    this.rHW = new Float32Array(nY);
    this.rIY = new Int32Array(nY);
    this.rFY = new Float32Array(nY);
    this.rInvS = new Float32Array(nY);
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
    }
  };

  // mag: {x,y,zb,zt,rm,rr}
  Renderer.prototype.render = function (mag) {
    const sim = this.sim;
    const N = sim.N;
    const H = sim.H,
      GX = sim.GX,
      GY = sim.GY,
      ACT = sim.ACT;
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
      rInvS = this.rInvS;
    const Bx = sim.EXT * sim.INV;
    const cxb = this.cxb;
    const v = this.view;
    // 目の位置（陰影計算用の本当の視線）
    const D = 1 / v.K;
    const Ey = -D * v.cosT,
      Ez = D * v.sinT;
    const F0 = 0.055;

    // 磁石の映り込みの対象範囲
    const mx = mag.x,
      my = mag.y,
      mzb = mag.zb,
      mzt = mag.zt,
      mrm = mag.rm,
      mrr = mag.rr;
    const mbx0 = mx - mrm - 0.25,
      mbx1 = mx + mrm + 0.25,
      mby1 = my + 0.05;
    const mrm2 = mrm * mrm,
      mrr2 = mrr * mrr;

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
      for (let j = 0; j < nY; j++) {
        const hw = rHW[j];
        if (X <= -hw || X >= hw) {
          if (started) break;
          continue;
        }
        const gxf = X * rA[j] + Bx;
        const ix = gxf | 0;
        const fx = gxf - ix;
        const k = rIY[j] + ix;
        const fy = rFY[j];
        const a00 = H[k],
          a10 = H[k + 1],
          a01 = H[k + N],
          a11 = H[k + N + 1];
        const h0 = a00 + (a10 - a00) * fx;
        const h = h0 + (a01 + (a11 - a01) * fx - h0) * fy;
        const sy = rBase[j] - h * rZs[j];
        if (sy >= hz) {
          pv = false;
          continue;
        }
        // ---- 見えている：陰影
        let top = Math.ceil(sy - 0.5);
        if (top < 0) top = 0;
        const x = X * rInvS[j];
        const y = ry[j];
        const g00 = GX[k],
          g10 = GX[k + 1],
          g01 = GX[k + N],
          g11 = GX[k + N + 1];
        const gx0 = g00 + (g10 - g00) * fx;
        const gx = gx0 + (g01 + (g11 - g01) * fx - gx0) * fy;
        const q00 = GY[k],
          q10 = GY[k + 1],
          q01 = GY[k + N],
          q11 = GY[k + N + 1];
        const gy0 = q00 + (q10 - q00) * fx;
        const gy = gy0 + (q01 + (q11 - q01) * fx - gy0) * fy;
        const il = 1 / Math.sqrt(gx * gx + gy * gy + 1);
        const nx = -gx * il,
          ny = -gy * il,
          nz = il;
        let vx = x,
          vy = y - Ey,
          vz = h - Ez;
        const iv = 1 / Math.sqrt(vx * vx + vy * vy + vz * vz);
        vx *= iv;
        vy *= iv;
        vz *= iv;
        const dn = vx * nx + vy * ny + vz * nz;
        const rx = vx - 2 * dn * nx,
          ryy = vy - 2 * dn * ny,
          rz = vz - 2 * dn * nz;
        let c = -dn;
        if (c < 0) c = 0;
        const c1 = 1 - c;
        const c2 = c1 * c1;
        const Fr = F0 + (1 - F0) * c2 * c2 * c1;

        let er, eg, eb;
        let hit = false;
        // 磁石と棒の映り込み
        if (rz > 0 && x > mbx0 && x < mbx1 && y < mby1) {
          const dx = x - mx,
            dy = y - my;
          const A = rx * rx + ryy * ryy;
          const Bq = dx * rx + dy * ryy;
          // 磁石本体
          const C = dx * dx + dy * dy - mrm2;
          let disc = Bq * Bq - A * C;
          if (disc > 0 && Bq < 0) {
            const tt = (-Bq - Math.sqrt(disc)) / A;
            const zh = h + tt * rz;
            if (zh >= mzb && zh <= mzt) {
              // 円柱の側面：ニッケルめっきの鏡面をもう一度反射
              const hx = (dx + tt * rx) / mrm,
                hy = (dy + tt * ryy) / mrm;
              const d2 = rx * hx + ryy * hy;
              const r2x = rx - 2 * d2 * hx,
                r2y = ryy - 2 * d2 * hy;
              const e2 = envLookup(env, ES, ESh, ESm, r2x, r2y, rz);
              er = env[e2] * 0.62;
              eg = env[e2 + 1] * 0.62;
              eb = env[e2 + 2] * 0.6;
              hit = true;
            } else if (zh < mzb) {
              const tc = (mzb - h) / rz;
              const cx2 = dx + tc * rx,
                cy2 = dy + tc * ryy;
              if (cx2 * cx2 + cy2 * cy2 < mrm2) {
                // 磁石の底面（黒い液面を映して暗い）
                er = 0.035;
                eg = 0.035;
                eb = 0.037;
                hit = true;
              }
            }
          }
          if (!hit) {
            // 木の棒
            const C2 = dx * dx + dy * dy - mrr2;
            disc = Bq * Bq - A * C2;
            if (disc > 0 && Bq < 0) {
              const tt = (-Bq - Math.sqrt(disc)) / A;
              const zh = h + tt * rz;
              if (zh > mzt) {
                const hx = (dx + tt * rx) / mrr;
                const lit = 0.55 + 0.45 * Math.max(0, -hx * 0.7 + 0.3);
                er = 0.42 * lit;
                eg = 0.27 * lit;
                eb = 0.14 * lit;
                hit = true;
              }
            }
          }
        }
        if (!hit) {
          if (rz > 0) {
            const e = envLookup(env, ES, ESh, ESm, rx, ryy, rz);
            er = env[e];
            eg = env[e + 1];
            eb = env[e + 2];
          } else {
            // 下向きの反射は黒い液そのものを映す
            er = 0.012;
            eg = 0.012;
            eb = 0.013;
          }
          // 突起どうしの隠し合い：低い角度の反射は隣の黒い突起に遮られる
          const act = ACT[k];
          if (act > 0) {
            let o = (0.62 - rz) * 1.7;
            o = o < 0 ? 0 : o > 1 ? 1 : o;
            const occ = 1 - act * o * 0.92;
            er *= occ;
            eg *= occ;
            eb *= occ;
          }
        }
        // 液そのものはほぼ真っ黒（わずかに茶色がかった黒）
        const dif = 0.006 + 0.006 * nz;
        let r = er * Fr + dif * 1.05,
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
          botI = top;
        }
        hz = sy;
        pv = true;
        pr = R;
        pg = G;
        pb = B;
      }
    }
    this.ctx.putImageData(this.img, 0, 0);
  };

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
