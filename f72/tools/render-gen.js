// 開発用: gen.js の出力を PNG に書き出して見た目と生成時間を確認する
// 使い方: node f72/tools/render-gen.js <outDir> [cssW cssH scale seed]
'use strict';
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');
const GEN = require('../gen.js');

const CRC = new Int32Array(256);
for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c; }
function crc32(buf) { let c = -1; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(file, rgba, w, h) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 3 })), chunk('IEND', Buffer.alloc(0))]));
}

const outDir = process.argv[2] || '.';
const cssW = +(process.argv[3] || 1366), cssH = +(process.argv[4] || 1024), scale = +(process.argv[5] || 1.5), seed = +(process.argv[6] || 12345);
const w = Math.round(cssW * scale), h = Math.round(cssH * scale);
const minD = Math.min(w, h);
const P = { w, h, U: minD / 1000, seed, cx: w / 2, cy: h / 2, R: minD * 0.36 };
let t = Date.now();
const c1 = GEN.run('cover', Object.assign({}, P, { layer: 1 }));
const t1 = Date.now() - t; t = Date.now();
const c2 = GEN.run('cover', Object.assign({}, P, { layer: 2 }));
const t2 = Date.now() - t; t = Date.now();
const b = GEN.run('base', P);
const t3 = Date.now() - t;
console.log(`size ${w}x${h} (${(w * h / 1e6).toFixed(2)}MP)  cover1 ${t1}ms  cover2 ${t2}ms  base ${t3}ms`, JSON.stringify(c1.prof), JSON.stringify(c2.prof), JSON.stringify(b.prof));
png(path.join(outDir, 'cover1.png'), c1.rgba, w, h);
png(path.join(outDir, 'cover2.png'), c2.rgba, w, h);
png(path.join(outDir, 'base.png'), b.rgba, w, h);
png(path.join(outDir, 'litB.png'), b.fx.litB, b.fx.w, b.fx.h);
png(path.join(outDir, 'specA.png'), b.fx.specA, b.fx.w, b.fx.h);
