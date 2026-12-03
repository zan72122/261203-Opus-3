// f74 磁性流体 — 環境マップ（周囲の部屋の明るさ）とトーンマップ
// 黒い磁性流体は「鏡のような黒」なので、見た目のほとんどは周囲の映り込みで決まる。
// ここでは上半球を放物面マッピングした小さなHDRテクスチャを一度だけ作る。
(function () {
  'use strict';
  const F74 = (window.F74 = window.F74 || {});

  const ES = 256; // 環境テクスチャの一辺

  function sstep(a, b, x) {
    let t = (x - a) / (b - a);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return t * t * (3 - 2 * t);
  }
  function box(v, a, b, soft) {
    return sstep(a - soft, a + soft, v) * (1 - sstep(b - soft, b + soft, v));
  }

  // 方向 (dx,dy,dz) 上半球の放射輝度（リニア）。
  // 座標: x 右, y 奥（カメラから遠ざかる向き）, z 上。
  function radiance(dx, dy, dz, out) {
    const horiz = Math.sqrt(dx * dx + dy * dy);
    const el = (Math.atan2(dz, horiz) * 180) / Math.PI; // 仰角
    const az = (Math.atan2(dx, dy) * 180) / Math.PI; // 0=奥, +右, -左

    // 部屋はやや暗め。奥の壁の低いところだけ少し明るい。
    const back = 0.5 + 0.5 * Math.cos((az * Math.PI) / 180);
    const low = 1 - sstep(4, 40, el);
    const base = 0.025 + 0.085 * back * back * low + 0.035 * sstep(35, 85, el) + 0.3 * sstep(62, 80, el);
    let r = base * 1.04,
      g = base * 1.0,
      b = base * 0.95;

    // ※ 天井の細い蛍光灯と照明パネルは、鏡のような液面にくっきり映るよう
    //   レンダラ側で直接（解析的に）計算する。ここには含めない。

    // 左側の大きな窓（突起の左の斜面に白い光の筋をつくる）
    const w2 = box(az, -118, -52, 1.2) * box(el, 5, 48, 1.2);
    if (w2 > 0) {
      let m = 1;
      m *= 1 - 0.9 * (1 - sstep(0.6, 1.4, Math.abs(az + 85)));
      m *= 1 - 0.9 * (1 - sstep(0.6, 1.4, Math.abs(el - 26)));
      const sky = 3.2 + 3.0 * sstep(5, 48, el);
      const w = w2 * m * sky;
      r += w * 0.92;
      g += w * 0.97;
      b += w * 1.05;
    }

    // 天井のソフトボックス（真上、小さめ）
    if (dz > 0.3) {
      const px = dx / dz,
        py = dy / dz;
      const sb = box(px, -0.42, 0.42, 0.06) * box(py, -0.12, 0.5, 0.06);
      if (sb > 0) {
        const k = sb * 2.6;
        r += k * 1.0;
        g += k * 0.98;
        b += k * 0.95;
      }
    }

    // 右側のスタンドライト（ほんのり暖色）
    const lamp = box(az, 60, 76, 2.0) * box(el, 3, 36, 2.0);
    if (lamp > 0) {
      const k = lamp * 1.3;
      r += k * 1.0;
      g += k * 0.9;
      b += k * 0.76;
    }

    // カメラの後ろにある大きな窓（突起の手前の斜面がやわらかく光り、一本一本が見分けられる）
    const front = box(Math.abs(az), 132, 181, 9) * box(el, 8, 52, 7);
    if (front > 0) {
      const k = front * (0.55 + 1.1 * sstep(8, 52, el));
      r += k * 0.95;
      g += k * 0.99;
      b += k * 1.06;
    }

    out[0] = r;
    out[1] = g;
    out[2] = b;
  }

  function buildEnv() {
    const env = new Float32Array(ES * ES * 3);
    const tmp = [0, 0, 0];
    for (let j = 0; j < ES; j++) {
      for (let i = 0; i < ES; i++) {
        let u = ((i + 0.5) / ES) * 2 - 1;
        let w = ((j + 0.5) / ES) * 2 - 1;
        let q = u * u + w * w;
        if (q > 1) {
          const l = Math.sqrt(q);
          u /= l;
          w /= l;
          q = 1;
        }
        const inv = 1 / (1 + q);
        const dx = 2 * u * inv,
          dy = 2 * w * inv,
          dz = Math.max(0, (1 - q) * inv);
        radiance(dx, dy, dz, tmp);
        const o = (j * ES + i) * 3;
        env[o] = tmp[0];
        env[o + 1] = tmp[1];
        env[o + 2] = tmp[2];
      }
    }
    return env;
  }

  // ACES近似 + sRGB を 0..16 の範囲で 4096 段のテーブルに
  const TONE_N = 4096,
    TONE_MAX = 16;
  function buildTone(exposure) {
    const lut = new Uint8Array(TONE_N);
    for (let i = 0; i < TONE_N; i++) {
      const x = (i / TONE_N) * TONE_MAX * exposure;
      let y = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
      y = y < 0 ? 0 : y > 1 ? 1 : y;
      const s = y <= 0.0031308 ? 12.92 * y : 1.055 * Math.pow(y, 1 / 2.4) - 0.055;
      lut[i] = Math.max(0, Math.min(255, Math.round(s * 255)));
    }
    return lut;
  }

  // 天井の細い蛍光灯（e=仰角の正接, a=方位の正接 の帯）と照明パネル
  // 液面の奥行きぜんぶに3本の光の線が映るように配置する。
  const SHARP = {
    tubes: [
      // [e中心, e半幅, a左, a右, 明るさ]
      [Math.tan((37.6 * Math.PI) / 180), 0.0032, -0.17, 0.12, 3.6],
      [Math.tan((39.8 * Math.PI) / 180), 0.0032, -0.11, 0.17, 3.6],
      [Math.tan((42.2 * Math.PI) / 180), 0.0034, -0.16, 0.09, 3.3],
    ],
    panel: [0.856, 0.876, -0.078, -0.046, 3.0],
    soft: 0.0012,
  };

  F74.Env = {
    SHARP: SHARP,
    ES: ES,
    TONE_N: TONE_N,
    TONE_SCALE: TONE_N / TONE_MAX,
    radiance: radiance,
    build: buildEnv,
    buildTone: buildTone,
  };
})();
