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

    // 部屋の壁・天井（あたたかい明るいグレー）。奥の壁は明るめ、カメラ側は暗め。
    const back = 0.5 + 0.5 * Math.cos((az * Math.PI) / 180);
    const wall = 0.09 + 0.26 * back * back;
    const ce = sstep(15, 70, el);
    const base = wall * (1 - ce) + 0.16 * ce;
    let r = base * 1.05,
      g = base * 1.0,
      b = base * 0.92;

    // 左奥の窓（桟つき）。平らな液面にも映り、波で崩れるのが本物らしさの鍵。
    const win = box(az, -64, -18, 1.0) * box(el, 9, 50, 1.0);
    if (win > 0) {
      let m = 1;
      m *= 1 - 0.92 * (1 - sstep(0.5, 1.3, Math.abs(az + 41)));
      m *= 1 - 0.92 * (1 - sstep(0.5, 1.3, Math.abs(el - 29)));
      const sky = 2.6 + 2.6 * sstep(9, 50, el);
      const w = win * m * sky;
      r += w * 0.9;
      g += w * 0.97;
      b += w * 1.06;
    }

    // 天井の大きなソフトボックス（真上〜少し奥）
    if (dz > 0.25) {
      const px = dx / dz,
        py = dy / dz;
      const sb = box(px, -0.55, 0.55, 0.08) * box(py, -0.35, 0.75, 0.08);
      if (sb > 0) {
        const k = sb * 4.2;
        r += k * 1.0;
        g += k * 0.98;
        b += k * 0.94;
      }
    }

    // 右側の暖色ランプ（縦長）
    const lamp = box(az, 58, 74, 2.0) * box(el, 2, 34, 2.0);
    if (lamp > 0) {
      const k = lamp * 1.5;
      r += k * 1.0;
      g += k * 0.78;
      b += k * 0.55;
    }

    // カメラ背後の壁にある淡い白い面（手前向きの斜面に柔らかい反射）
    const front = box(Math.abs(az), 120, 180.5, 6) * box(el, 4, 40, 6);
    if (front > 0) {
      const k = front * 0.35;
      r += k;
      g += k;
      b += k;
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

  F74.Env = {
    ES: ES,
    TONE_N: TONE_N,
    TONE_SCALE: TONE_N / TONE_MAX,
    radiance: radiance,
    build: buildEnv,
    buildTone: buildTone,
  };
})();
