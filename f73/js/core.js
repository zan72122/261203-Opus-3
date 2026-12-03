// f73 コンバイン収穫機 — core: math, camera, projection, convex-part renderer
(function () {
  'use strict';
  const F = (window.F73 = {});

  // ---------- math ----------
  F.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  F.lerp = (a, b, t) => a + (b - a) * t;
  F.sstep = (a, b, x) => {
    const t = F.clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  F.mixc = (c1, c2, t) => [
    c1[0] + (c2[0] - c1[0]) * t,
    c1[1] + (c2[1] - c1[1]) * t,
    c1[2] + (c2[2] - c1[2]) * t,
  ];
  // piecewise palette lookup: keys = [[t, [r,g,b]], ...]
  F.pal = (keys, t) => {
    if (t <= keys[0][0]) return keys[0][1].slice();
    for (let i = 1; i < keys.length; i++) {
      if (t <= keys[i][0]) {
        const a = keys[i - 1], b = keys[i];
        return F.mixc(a[1], b[1], (t - a[0]) / (b[0] - a[0]));
      }
    }
    return keys[keys.length - 1][1].slice();
  };
  const c255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
  F.rgb = (c) => 'rgb(' + c255(c[0]) + ',' + c255(c[1]) + ',' + c255(c[2]) + ')';
  F.rgba = (c, a) =>
    'rgba(' + c255(c[0]) + ',' + c255(c[1]) + ',' + c255(c[2]) + ',' + (a < 0 ? 0 : a > 1 ? 1 : a).toFixed(3) + ')';
  F.rng = function (seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  F.canvas = (w, h) => {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w));
    c.height = Math.max(1, Math.ceil(h));
    return c;
  };

  // ---------- camera ----------
  // world: x = right (east), y = up, z = depth away from camera (north). Camera looks +z, no pitch;
  // horizon is shifted to screen y = yH (lens shift) so verticals stay vertical.
  const cam = (F.cam = { x: 0, y: 4.5, z: -14, f: 900, cx: 640, yH: 300, W: 1280, H: 720, near: 0.35 });

  F.sx = (x, z) => cam.cx + ((x - cam.x) * cam.f) / (z - cam.z);
  F.sy = (y, z) => cam.yH - ((y - cam.y) * cam.f) / (z - cam.z);

  // add projected polygon (world points [x,y,z]) to current path, clipped at near plane
  F.pathPoly = function (ctx, pts) {
    const nz = cam.z + cam.near;
    const L = pts.length;
    let cnt = 0;
    for (let i = 0; i < L; i++) {
      const a = pts[i];
      const b = pts[i + 1 < L ? i + 1 : 0];
      const ina = a[2] >= nz;
      const inb = b[2] >= nz;
      if (ina) {
        const s = cam.f / (a[2] - cam.z);
        const X = cam.cx + (a[0] - cam.x) * s;
        const Y = cam.yH - (a[1] - cam.y) * s;
        if (cnt === 0) ctx.moveTo(X, Y);
        else ctx.lineTo(X, Y);
        cnt++;
      }
      if (ina !== inb) {
        const t = (nz - a[2]) / (b[2] - a[2]);
        const px = a[0] + (b[0] - a[0]) * t;
        const py = a[1] + (b[1] - a[1]) * t;
        const s = cam.f / cam.near;
        const X = cam.cx + (px - cam.x) * s;
        const Y = cam.yH - (py - cam.y) * s;
        if (cnt === 0) ctx.moveTo(X, Y);
        else ctx.lineTo(X, Y);
        cnt++;
      }
    }
    if (cnt > 0) ctx.closePath();
    return cnt >= 3;
  };
  F.fillPoly = function (ctx, pts, style) {
    ctx.beginPath();
    if (F.pathPoly(ctx, pts)) {
      ctx.fillStyle = style;
      ctx.fill();
      return true;
    }
    return false;
  };
  // ground rectangle at height y
  F.groundRect = function (ctx, x0, x1, z0, z1, y, style) {
    const nz = cam.z + cam.near;
    if (z1 <= nz) return;
    if (z0 < nz) z0 = nz + 0.001;
    F.fillPoly(ctx, [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], style);
  };

  // ---------- lighting ----------
  const light = (F.light = {
    dir: [-0.5, 0.6, -0.6], // toward the sun
    sun: [1, 1, 1],
    amb: [0.5, 0.5, 0.55],
    emis: 0, // work-light strength
  });
  F.shadeArr = function (c, n, out) {
    const L = light.dir;
    let d = n[0] * L[0] + n[1] * L[1] + n[2] * L[2];
    if (d < 0) d = 0;
    const sky = 0.62 + 0.38 * n[1];
    out[0] = c[0] * (light.amb[0] * sky + light.sun[0] * d);
    out[1] = c[1] * (light.amb[1] * sky + light.sun[1] * d);
    out[2] = c[2] * (light.amb[2] * sky + light.sun[2] * d);
    return out;
  };
  const shTmp = [0, 0, 0];
  F.shade = (c, n) => F.rgb(F.shadeArr(c, n, shTmp));

  // ---------- convex part builders (local coords: x fwd, y up, z left) ----------
  // part: {v:[[x,y,z]..], f:[{i:[..], c:[r,g,b], dec:[..], glass}], bias, shadow, name}
  F.part = (v, f, o) => Object.assign({ v: v, f: f, bias: 0, shadow: false }, o || {});

  // box with named faces; colors: single or {px,nx,py,ny,pz,nz}
  F.box = function (x0, x1, y0, y1, z0, z1, col, o) {
    const v = [
      [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
      [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
    ];
    const cc = (k) => (Array.isArray(col) ? col : col[k] || col.def);
    const f = [
      { k: 'nz', i: [0, 1, 2, 3], c: cc('nz') },
      { k: 'pz', i: [5, 4, 7, 6], c: cc('pz') },
      { k: 'nx', i: [4, 0, 3, 7], c: cc('nx') },
      { k: 'px', i: [1, 5, 6, 2], c: cc('px') },
      { k: 'py', i: [3, 2, 6, 7], c: cc('py') },
      { k: 'ny', i: [4, 5, 1, 0], c: cc('ny') },
    ];
    const p = F.part(v, f, o);
    p.bb = [x0, x1, y0, y1, z0, z1];
    return p;
  };
  // general hexahedron from 8 verts (same ordering as box)
  F.hexa = function (v, col, o) {
    const p = F.box(0, 1, 0, 1, 0, 1, col, o);
    p.v = v;
    return p;
  };
  // extrude a profile in x-y plane (convex polygon) along z
  F.prism = function (prof, z0, z1, col, o) {
    const n = prof.length;
    const v = [];
    for (let i = 0; i < n; i++) v.push([prof[i][0], prof[i][1], z0]);
    for (let i = 0; i < n; i++) v.push([prof[i][0], prof[i][1], z1]);
    const f = [];
    const capA = [], capB = [];
    for (let i = 0; i < n; i++) {
      capA.push(i);
      capB.push(n + i);
      const j = (i + 1) % n;
      f.push({ k: 's' + i, i: [i, j, n + j, n + i], c: col });
    }
    f.push({ k: 'nz', i: capA, c: col });
    f.push({ k: 'pz', i: capB, c: col });
    return F.part(v, f, o);
  };
  // cylinder; axis 'x' | 'y' | 'z'; center (cx,cy,cz); radius r; half-length h; n sides
  F.cylVerts = function (axis, cx, cy, cz, r, h, n, rot, out) {
    out = out || [];
    for (let k = 0; k < n; k++) {
      const a = rot + (k * Math.PI * 2) / n;
      const ca = Math.cos(a) * r, sa = Math.sin(a) * r;
      let p0, p1;
      if (axis === 'z') {
        p0 = [cx + ca, cy + sa, cz - h];
        p1 = [cx + ca, cy + sa, cz + h];
      } else if (axis === 'x') {
        p0 = [cx - h, cy + ca, cz + sa];
        p1 = [cx + h, cy + ca, cz + sa];
      } else {
        p0 = [cx + ca, cy - h, cz + sa];
        p1 = [cx + ca, cy + h, cz + sa];
      }
      out[k] = p0;
      out[n + k] = p1;
    }
    return out;
  };
  F.cyl = function (axis, cx, cy, cz, r, h, n, col, o) {
    const v = F.cylVerts(axis, cx, cy, cz, r, h, n, 0);
    const f = [];
    const capA = [], capB = [];
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n;
      capA.push(k);
      capB.push(n + k);
      f.push({ k: 's' + k, i: [k, j, n + j, n + k], c: Array.isArray(col[0]) ? col[k % col.length] : col });
    }
    const cc = Array.isArray(col[0]) ? col[0] : col;
    f.push({ k: 'a', i: capA, c: o && o.capCol ? o.capCol : cc });
    f.push({ k: 'b', i: capB, c: o && o.capCol ? o.capCol : cc });
    const p = F.part(v, f, o);
    p.cyl = { axis: axis, cx: cx, cy: cy, cz: cz, r: r, h: h, n: n };
    return p;
  };

  // decal helpers: returns list of local points on a box face
  // face key: pz/nz -> (u=x, v=y), px/nx -> (u=z, v=y), py/ny -> (u=x, v=z)
  F.faceRect = function (bb, face, u0, u1, v0, v1, off) {
    off = off === undefined ? 0.006 : off;
    const [x0, x1, y0, y1, z0, z1] = bb;
    switch (face) {
      case 'pz': return [[u0, v0, z1 + off], [u1, v0, z1 + off], [u1, v1, z1 + off], [u0, v1, z1 + off]];
      case 'nz': return [[u0, v0, z0 - off], [u1, v0, z0 - off], [u1, v1, z0 - off], [u0, v1, z0 - off]];
      case 'px': return [[x1 + off, v0, u0], [x1 + off, v0, u1], [x1 + off, v1, u1], [x1 + off, v1, u0]];
      case 'nx': return [[x0 - off, v0, u0], [x0 - off, v0, u1], [x0 - off, v1, u1], [x0 - off, v1, u0]];
      case 'py': return [[u0, y1 + off, v0], [u1, y1 + off, v0], [u1, y1 + off, v1], [u0, y1 + off, v1]];
      default: return [[u0, y0 - off, v0], [u1, y0 - off, v0], [u1, y0 - off, v1], [u0, y0 - off, v1]];
    }
  };
  F.facePt = function (bb, face, u, v, off) {
    off = off === undefined ? 0.006 : off;
    const [x0, x1, y0, y1, z0, z1] = bb;
    switch (face) {
      case 'pz': return [u, v, z1 + off];
      case 'nz': return [u, v, z0 - off];
      case 'px': return [x1 + off, v, u];
      case 'nx': return [x0 - off, v, u];
      case 'py': return [u, y1 + off, v];
      default: return [u, y0 - off, v];
    }
  };
  F.faceCircle = function (bb, face, u, v, r, n, off) {
    const pts = [];
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      pts.push(F.facePt(bb, face, u + Math.cos(a) * r, v + Math.sin(a) * r, off));
    }
    return pts;
  };
  F.addDec = function (part, faceKey, dec) {
    for (const f of part.f) if (f.k === faceKey) (f.dec || (f.dec = [])).push(dec);
    return part;
  };

  // ---------- instance renderer ----------
  // instance: {model:{parts:[..]}, x, y, z, th}
  const camP = [0, 0, 0];
  const N = [0, 0, 0];
  const colTmp = [0, 0, 0];

  // local -> world, with optional header rotation (part.hdr) and body pitch (inst.pitch)
  // header assembly rotates about the feeder-house pivot; pitch rotates the whole machine about the front axle
  const HPX = 0.9, HPY = 1.45;
  function loc2w(inst, lx, ly, lz, hdr, out) {
    const st = inst.st;
    if (hdr && st && st.hdrA) {
      const a = st.hdrA, ca = Math.cos(a), sa = Math.sin(a);
      const dx = lx - HPX, dy = ly - HPY;
      lx = HPX + dx * ca - dy * sa;
      ly = HPY + dx * sa + dy * ca;
    }
    const pt = inst.pitch;
    if (pt) {
      const cp = Math.cos(pt), sp = Math.sin(pt);
      const x2 = lx * cp - ly * sp;
      ly = lx * sp + ly * cp;
      lx = x2;
    }
    const c = Math.cos(inst.th), s = Math.sin(inst.th);
    const K = inst.k || 1;
    const px = lx * K;
    out[0] = inst.x + px * c - lz * s;
    out[1] = (inst.y || 0) + ly * K;
    out[2] = inst.z + px * s + lz * c;
    return out;
  }
  F.loc2w = loc2w;

  function xformPart(inst, part) {
    const lv = part.v;
    const wv = part.wv || (part.wv = []);
    const hdr = !!part.hdr;
    let sx = 0, sy = 0, sz = 0;
    for (let k = 0; k < lv.length; k++) {
      const p = lv[k];
      const w = wv[k] || (wv[k] = [0, 0, 0]);
      loc2w(inst, p[0], p[1], p[2], hdr, w);
      sx += w[0]; sy += w[1]; sz += w[2];
    }
    wv.length = lv.length;
    const n = lv.length || 1;
    part.wc = [sx / n, sy / n, sz / n];
    if (part.cLocal) part.wc = loc2w(inst, part.cLocal[0], part.cLocal[1], part.cLocal[2], hdr, []);
  }
  F.xLocal = function (inst, p, out) {
    return loc2w(inst, p[0], p[1], p[2], false, out || [0, 0, 0]);
  };
  // same, but for points on the header assembly (follows header lift)
  F.xLocalH = function (inst, p, out) {
    return loc2w(inst, p[0], p[1], p[2], true, out || [0, 0, 0]);
  };

  function newell(wv, idx, out) {
    let nx = 0, ny = 0, nz = 0;
    const L = idx.length;
    for (let i = 0; i < L; i++) {
      const a = wv[idx[i]], b = wv[idx[(i + 1) % L]];
      nx += (a[1] - b[1]) * (a[2] + b[2]);
      ny += (a[2] - b[2]) * (a[0] + b[0]);
      nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const l = Math.hypot(nx, ny, nz) || 1;
    out[0] = nx / l; out[1] = ny / l; out[2] = nz / l;
    return out;
  }

  const decPts = [];
  function drawDecals(ctx, inst, face, n, hdr) {
    const decs = face.dec;
    for (let d = 0; d < decs.length; d++) {
      const dec = decs[d];
      if (dec.hide && dec.hide()) continue;
      const P = dec.p;
      decPts.length = P.length;
      for (let k = 0; k < P.length; k++) {
        const p = P[k];
        const w = decPts[k] || (decPts[k] = [0, 0, 0]);
        loc2w(inst, p[0], p[1], p[2], hdr, w);
      }
      let col;
      if (dec.emit) {
        const e = typeof dec.emit === 'function' ? dec.emit() : dec.emit;
        F.shadeArr(dec.c, n, colTmp);
        col = F.rgb(F.mixc(colTmp, dec.ec || [255, 240, 200], e));
      } else col = F.shade(dec.c, n);
      if (dec.w) {
        // polyline stroke
        ctx.beginPath();
        let ok = 0, dd = 0;
        for (let k = 0; k < decPts.length; k++) {
          const w = decPts[k];
          const dz = w[2] - cam.z;
          if (dz < cam.near) { ok = 0; continue; }
          const sc = cam.f / dz;
          dd += sc;
          const X = cam.cx + (w[0] - cam.x) * sc, Y = cam.yH - (w[1] - cam.y) * sc;
          if (ok === 0) ctx.moveTo(X, Y);
          else ctx.lineTo(X, Y);
          ok++;
        }
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(0.6, (dec.w * dd) / decPts.length);
        ctx.stroke();
      } else {
        if (dec.a !== undefined) ctx.globalAlpha = dec.a;
        F.fillPoly(ctx, decPts, col);
        if (dec.a !== undefined) ctx.globalAlpha = 1;
      }
    }
  }

  function drawPart(ctx, inst, part) {
    if (part.hide && part.hide()) return;
    // hand-drawn bits project their own points: skip them when they come too close to the lens
    const near = part.wc && part.wc[2] - cam.z < 3;
    if (part.custom) {
      if (!near) part.custom(ctx, inst, part);
      return;
    }
    const wv = part.wv, pc = part.wc;
    const faces = part.f;
    if (part.see) {
      // see-through (cab): draw interior (back faces) first, then inner hook, then front faces
      for (let i = 0; i < faces.length; i++) {
        const f = faces[i];
        newell(wv, f.i, N);
        const p0 = wv[f.i[0]];
        if ((p0[0] - pc[0]) * N[0] + (p0[1] - pc[1]) * N[1] + (p0[2] - pc[2]) * N[2] < 0) { N[0] = -N[0]; N[1] = -N[1]; N[2] = -N[2]; }
        const vis = (cam.x - p0[0]) * N[0] + (cam.y - p0[1]) * N[1] + (cam.z - p0[2]) * N[2] > 0;
        if (vis) continue;
        ctx.beginPath();
        const pts = f.i.map((ix) => wv[ix]);
        if (F.pathPoly(ctx, pts)) {
          ctx.fillStyle = F.shade(part.inC || [40, 42, 46], [-N[0], -N[1], -N[2]]);
          ctx.fill();
        }
      }
      if (part.inner && !near) part.inner(ctx, inst, part);
    }
    for (let i = 0; i < faces.length; i++) {
      const f = faces[i];
      const idx = f.i;
      newell(wv, idx, N);
      const p0 = wv[idx[0]];
      if (f.ds) {
        if ((cam.x - p0[0]) * N[0] + (cam.y - p0[1]) * N[1] + (cam.z - p0[2]) * N[2] < 0) { N[0] = -N[0]; N[1] = -N[1]; N[2] = -N[2]; }
      } else {
        // orient outward using part centre
        let fx = 0, fy = 0, fz = 0;
        for (let k = 0; k < idx.length; k++) { const w = wv[idx[k]]; fx += w[0]; fy += w[1]; fz += w[2]; }
        fx /= idx.length; fy /= idx.length; fz /= idx.length;
        if ((fx - pc[0]) * N[0] + (fy - pc[1]) * N[1] + (fz - pc[2]) * N[2] < 0) { N[0] = -N[0]; N[1] = -N[1]; N[2] = -N[2]; }
        if ((cam.x - fx) * N[0] + (cam.y - fy) * N[1] + (cam.z - fz) * N[2] <= 0) continue;
      }
      ctx.beginPath();
      const L = idx.length;
      const nz = cam.z + cam.near;
      let cnt = 0, y0 = 1e9, y1 = -1e9;
      for (let k = 0; k < L; k++) {
        const w = wv[idx[k]];
        if (w[2] < nz) { cnt = -99; break; }
        const sc = cam.f / (w[2] - cam.z);
        const X = cam.cx + (w[0] - cam.x) * sc, Y = cam.yH - (w[1] - cam.y) * sc;
        if (Y < y0) y0 = Y;
        if (Y > y1) y1 = Y;
        if (k === 0) ctx.moveTo(X, Y);
        else ctx.lineTo(X, Y);
        cnt++;
      }
      if (cnt < 3) continue;
      ctx.closePath();
      let col;
      if (f.glass) {
        // sky reflection on glass: brighter towards the top
        const g = 0.35 + 0.45 * Math.max(0, N[1]) + 0.25 * Math.abs(N[0] * 0.5);
        F.shadeArr(f.c, N, colTmp);
        const sk = F.skyRefl || [180, 200, 220];
        const a = part.see ? 0.62 : 1;
        if (y1 - y0 > 8 && N[1] < 0.5) {
          const gr = ctx.createLinearGradient(0, y0, 0, y1);
          gr.addColorStop(0, F.rgba(F.mixc(colTmp, sk, Math.min(0.85, g * 0.55 + 0.3)), a));
          gr.addColorStop(0.45, F.rgba(F.mixc(colTmp, sk, g * 0.4), a));
          gr.addColorStop(1, F.rgba(colTmp, a));
          col = gr;
        } else col = F.rgba(F.mixc(colTmp, sk, g * 0.55), a);
      } else if (part.grad && N[1] < 0.6 && N[1] > -0.6 && y1 - y0 > 10 && !f.emit) {
        // soft vertical gradient: sky-lit top, occluded bottom
        F.shadeArr(f.c, N, colTmp);
        const gr = ctx.createLinearGradient(0, y0, 0, y1);
        gr.addColorStop(0, F.rgb([colTmp[0] * 1.12 + 6, colTmp[1] * 1.12 + 4, colTmp[2] * 1.12 + 4]));
        gr.addColorStop(0.55, F.rgb(colTmp));
        gr.addColorStop(1, F.rgb([colTmp[0] * 0.74, colTmp[1] * 0.74, colTmp[2] * 0.76]));
        col = gr;
      } else if (f.emit) {
        F.shadeArr(f.c, N, colTmp);
        const e = typeof f.emit === 'function' ? f.emit() : f.emit;
        col = F.rgb(F.mixc(colTmp, f.ec || [255, 240, 200], e));
      } else col = F.shade(f.c, N);
      ctx.fillStyle = col;
      ctx.fill();
      const edge = f.edge || part.edge;
      if (edge) {
        ctx.strokeStyle = edge;
        ctx.lineWidth = 0.9;
        ctx.stroke();
      }
      if (f.dec) drawDecals(ctx, inst, f, N, !!part.hdr);
    }
  }

  F.prepInstances = function (insts) {
    for (const inst of insts) {
      if (!inst || inst.hidden) continue;
      for (const part of inst.model.parts) {
        if (part.hide && part.hide()) continue;
        xformPart(inst, part);
      }
    }
  };
  // collect parts from instances, sort far->near, draw
  const drawList = [];
  F.renderInstances = function (ctx, insts) {
    drawList.length = 0;
    for (const inst of insts) {
      if (!inst || inst.hidden) continue;
      for (const part of inst.model.parts) {
        if (part.hide && part.hide()) continue;
        xformPart(inst, part);
        const c = part.wc;
        const d = Math.hypot(c[0] - cam.x, c[1] - cam.y, c[2] - cam.z);
        drawList.push({ inst: inst, part: part, key: d - (part.bias || 0) });
      }
    }
    drawList.sort((a, b) => b.key - a.key);
    for (let i = 0; i < drawList.length; i++) drawPart(ctx, drawList[i].inst, drawList[i].part);
  };

  // ---------- shadows ----------
  function hull(pts) {
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lower = [], upper = [];
    for (const p of pts) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
      lower.push(p);
    }
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i];
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
      upper.push(p);
    }
    upper.pop();
    lower.pop();
    return lower.concat(upper);
  }
  // shadow plane height function hy(x,z)
  F.drawShadows = function (ctx, insts, alpha, hy) {
    const L = light.dir;
    const ly = Math.max(0.12, L[1]);
    ctx.beginPath();
    let any = false;
    for (const inst of insts) {
      if (!inst || inst.hidden) continue;
      for (const part of inst.model.parts) {
        if (!part.shadow || (part.hide && part.hide())) continue;
        if (!part.wv) continue;
        const pts = [];
        const h0 = hy(part.wc[0], part.wc[2]);
        for (const w of part.wv) {
          const t = (w[1] - h0) / ly;
          pts.push([w[0] - L[0] * t, w[2] - L[2] * t]);
        }
        const hl = hull(pts);
        if (hl.length < 3) continue;
        const wp = hl.map((p) => [p[0], h0, p[1]]);
        if (F.pathPoly(ctx, wp)) any = true;
      }
    }
    if (any) {
      ctx.fillStyle = 'rgba(40,28,20,' + alpha.toFixed(3) + ')';
      ctx.fill('nonzero');
    }
  };
})();
