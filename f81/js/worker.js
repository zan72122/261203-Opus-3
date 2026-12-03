/* f81 — 松ぼっくりの描画を別スレッドで行う */
/* global importScripts, F81 */
importScripts('util.js', 'cone.js', 'raster.js');
let cone = null, R = null;
self.onmessage = function (e) {
  const m = e.data;
  if (m.type === 'init') {
    cone = new F81.Cone(m.seed);
    R = new F81.Renderer(cone);
    self.postMessage({ type: 'ready', N: cone.N });
    return;
  }
  if (m.type === 'render') {
    const P = m.P;
    let buf = m.buf;
    if (!buf || buf.byteLength < P.w * P.h * 4) buf = new ArrayBuffer(P.w * P.h * 4);
    P.out = new Uint8ClampedArray(buf, 0, P.w * P.h * 4);
    const anch = new Float32Array(cone.N * 16);
    P.anchOut = anch;
    const res = R.render(P);
    const mask = res.smInfo ? R.smMask.slice() : null;
    const tr = [buf, anch.buffer];
    if (mask) tr.push(mask.buffer);
    self.postMessage(
      { type: 'frame', id: m.id, w: P.w, h: P.h, buf, anch, smInfo: res.smInfo, mask, lift: res.lift, bbox: res.bbox, stats: R.stats, meta: m.meta },
      tr
    );
  }
};
