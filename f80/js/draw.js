/* f80 真空成形 — vector parts: room, machine, clamp frame, heater lid, sheet stack, shelf, hints */
(function () {
  'use strict';
  const F = window.F80;
  const U = F.U;
  const D = (F.D = {});
  D.dpr = 1;

  // ------------------------------------------------------------------ helpers
  const L = F.LIGHT;
  function css(c, k, a) {
    k = k === undefined ? 1 : k;
    return U.rgba(Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k), a === undefined ? 1 : a);
  }
  D.css = css;
  // simple lambert for a face normal
  function lit(c, nx, ny, nz, amb, a) {
    const d = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
    const k = (amb === undefined ? 0.55 : amb) + (1 - (amb === undefined ? 0.55 : amb)) * d;
    return css(c, k * 1.08, a);
  }
  D.lit = lit;
  D.reset = function (ctx) { ctx.setTransform(D.dpr, 0, 0, D.dpr, 0, 0); };
  // plane transforms (local 2D coords → world plane → screen)
  D.onXY = function (ctx, cam, z) {
    const s = cam.s * D.dpr, d = D.dpr;
    ctx.setTransform(s * cam.cs, s * cam.ss * cam.sp, s * cam.ss, -s * cam.cs * cam.sp, cam.ox * d, (cam.oy - cam.s * z * cam.cp) * d);
  };
  D.onXZ = function (ctx, cam, y) {
    const s = cam.s * D.dpr, d = D.dpr;
    ctx.setTransform(s * cam.cs, s * cam.ss * cam.sp, 0, -s * cam.cp, (cam.ox + cam.s * y * cam.ss) * d, (cam.oy - cam.s * y * cam.cs * cam.sp) * d);
  };
  D.onYZ = function (ctx, cam, x) {
    const s = cam.s * D.dpr, d = D.dpr;
    ctx.setTransform(s * cam.ss, -s * cam.cs * cam.sp, 0, -s * cam.cp, (cam.ox + cam.s * x * cam.cs) * d, (cam.oy + cam.s * x * cam.ss * cam.sp) * d);
  };
  function path(ctx, cam, pts) {
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const p = cam.p(pts[i][0], pts[i][1], pts[i][2]);
      if (i === 0) ctx.moveTo(p[0], p[1]);
      else ctx.lineTo(p[0], p[1]);
    }
    ctx.closePath();
  }
  D.path = path;
  function quad(ctx, cam, pts, fill, stroke, lw) {
    path(ctx, cam, pts);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1; ctx.stroke(); }
  }
  D.quad = quad;
  // axis-aligned box: draws faces that face the camera
  function box(ctx, cam, x0, x1, y0, y1, z0, z1, c, opt) {
    opt = opt || {};
    const V = cam.V;
    const st = opt.stroke;
    if (V[0] > 0) quad(ctx, cam, [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], opt.right || lit(c, 1, 0, 0, opt.amb), st, opt.lw);
    else quad(ctx, cam, [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]], opt.left || lit(c, -1, 0, 0, opt.amb), st, opt.lw);
    quad(ctx, cam, [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], opt.front || lit(c, 0, -1, 0, opt.amb), st, opt.lw);
    quad(ctx, cam, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], opt.top || lit(c, 0, 0, 1, opt.amb), st, opt.lw);
  }
  D.box = box;
  // vertical cylinder (chrome)
  function cylZ(ctx, cam, x, y, z0, z1, r, c) {
    const s = cam.s;
    const p0 = cam.p(x, y, z0), p1 = cam.p(x, y, z1);
    const rx = r * s, ry = r * s * cam.sp;
    const g = ctx.createLinearGradient(p0[0] - rx, 0, p0[0] + rx, 0);
    c = c || [200, 205, 212];
    g.addColorStop(0, css(c, 0.45));
    g.addColorStop(0.22, css(c, 1.15));
    g.addColorStop(0.38, css(c, 0.9));
    g.addColorStop(0.75, css(c, 0.62));
    g.addColorStop(1, css(c, 0.4));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(p1[0] - rx, p1[1]);
    ctx.lineTo(p0[0] - rx, p0[1]);
    ctx.ellipse(p0[0], p0[1], rx, ry, 0, Math.PI, 0, true);
    ctx.lineTo(p1[0] + rx, p1[1]);
    ctx.ellipse(p1[0], p1[1], rx, ry, 0, 0, Math.PI, true);
    ctx.fill();
    ctx.fillStyle = css(c, 1.05);
    ctx.beginPath();
    ctx.ellipse(p1[0], p1[1], rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  D.cylZ = cylZ;
  // round-ended rod between two world points (handles, hinge)
  function rod(ctx, cam, a, b, r, c, hi) {
    const p0 = cam.p(a[0], a[1], a[2]), p1 = cam.p(b[0], b[1], b[2]);
    const w = r * cam.s * 2;
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
    const l = Math.hypot(dx, dy) || 1;
    const nx = -dy / l, ny = dx / l;
    const g = ctx.createLinearGradient(p0[0] + nx * w * 0.5, p0[1] + ny * w * 0.5, p0[0] - nx * w * 0.5, p0[1] - ny * w * 0.5);
    g.addColorStop(0, css(c, 0.5));
    g.addColorStop(0.45, css(c, 1));
    g.addColorStop(0.62, css(c, hi || 1.35));
    g.addColorStop(1, css(c, 0.6));
    ctx.strokeStyle = g;
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p0[0], p0[1]);
    ctx.lineTo(p1[0], p1[1]);
    ctx.stroke();
  }
  D.rod = rod;
  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }
  D.rr = rr;

  // ------------------------------------------------------------------ machine geometry
  const G = (F.GEO = {
    baseX: 1.22, baseY0: -0.84, baseY1: 0.8, baseZ0: -0.46,
    postX: 1.13, postY: 0.71, postR: 0.036, postTop: 1.06,
    hingeY: 0.71, hingeZ: 1.08,
    lidLen: 1.54, lidW: 1.19, lidT0: -0.035, lidT1: 0.075,
    frameX0: 1.1, frameY0: -0.76, frameY1: 0.68, frameH: 0.045,
    frameUp: 0.6,
    table: -0.46,
    gaugeX: -0.68, buttonX: 0.66, panelZ: -0.22, handleX: 0.36,
  });
  const BODY = [196, 214, 230];
  const BODY_DARK = [150, 170, 192];
  const GASKET = [58, 62, 68];

  // ------------------------------------------------------------------ room background
  D.drawRoom = function (ctx, Wd, Hd, cam, lay) {
    // wall
    const g = ctx.createLinearGradient(0, 0, Wd, Hd * 0.6);
    g.addColorStop(0, '#f6efe2');
    g.addColorStop(0.5, '#efe6d6');
    g.addColorStop(1, '#e3d8c6');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, Wd, Hd);
    // soft window light patch on the wall (from the left)
    const wl = ctx.createRadialGradient(Wd * 0.12, Hd * 0.15, 10, Wd * 0.12, Hd * 0.15, Math.max(Wd, Hd) * 0.7);
    wl.addColorStop(0, 'rgba(255,250,235,0.65)');
    wl.addColorStop(1, 'rgba(255,250,235,0)');
    ctx.fillStyle = wl;
    ctx.fillRect(0, 0, Wd, Hd);
    // table top (plane z = table) from the wall line forward
    const wy = 1.75;
    const pL = cam.p(-30, wy, G.table), pR = cam.p(30, wy, G.table);
    // skirting board on wall
    ctx.fillStyle = '#e2d6c2';
    ctx.beginPath();
    const sk = cam.s * 0.07;
    ctx.moveTo(pL[0], pL[1] - sk);
    ctx.lineTo(pR[0], pR[1] - sk);
    ctx.lineTo(pR[0], pR[1]);
    ctx.lineTo(pL[0], pL[1]);
    ctx.fill();
    // table
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pL[0], pL[1]);
    ctx.lineTo(pR[0], pR[1]);
    ctx.lineTo(pR[0], Hd + 10);
    ctx.lineTo(pL[0], Hd + 10);
    ctx.closePath();
    const tg = ctx.createLinearGradient(0, Math.min(pL[1], pR[1]), 0, Hd);
    tg.addColorStop(0, '#d8b48a');
    tg.addColorStop(1, '#c79b6d');
    ctx.fillStyle = tg;
    ctx.fill();
    ctx.clip();
    // wood grain in table plane
    D.onXY(ctx, cam, G.table);
    for (let i = 0; i < 140; i++) {
      const y = wy - i * 0.055;
      const a = 0.05 + 0.06 * U.hash(i, 3);
      ctx.strokeStyle = i % 9 === 0 ? 'rgba(120,70,30,0.12)' : 'rgba(120,75,35,' + a.toFixed(3) + ')';
      ctx.lineWidth = 0.006 + 0.012 * U.hash(i, 7);
      ctx.beginPath();
      ctx.moveTo(-30, y);
      for (let x = -30; x <= 30; x += 0.5) ctx.lineTo(x, y + 0.012 * Math.sin(x * 0.9 + i) + 0.006 * Math.sin(x * 3.1 + i * 2));
      ctx.stroke();
    }
    D.reset(ctx);
    // light falloff toward the front
    const sh = ctx.createLinearGradient(0, Math.min(pL[1], pR[1]), 0, Hd);
    sh.addColorStop(0, 'rgba(60,30,10,0.12)');
    sh.addColorStop(0.25, 'rgba(60,30,10,0)');
    sh.addColorStop(1, 'rgba(60,30,10,0.16)');
    ctx.fillStyle = sh;
    ctx.fillRect(0, 0, Wd, Hd);
    ctx.restore();
    // contact line wall/table
    ctx.strokeStyle = 'rgba(90,60,30,0.25)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pL[0], pL[1]);
    ctx.lineTo(pR[0], pR[1]);
    ctx.stroke();
  };

  // soft shadow on a plane (screen-space blob under an object)
  D.blobShadow = function (ctx, cam, x, y, z, rx, ry, a) {
    const p = cam.p(x, y, z);
    ctx.save();
    ctx.translate(p[0], p[1]);
    ctx.scale(1, (ry * cam.sp) / rx);
    const R = rx * cam.s;
    const g = ctx.createRadialGradient(0, 0, R * 0.2, 0, 0, R);
    g.addColorStop(0, 'rgba(40,25,10,' + a + ')');
    g.addColorStop(1, 'rgba(40,25,10,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // ------------------------------------------------------------------ machine base (static)
  D.drawBase = function (ctx, cam) {
    const bx = G.baseX, y0 = G.baseY0, y1 = G.baseY1, z0 = G.baseZ0;
    // table shadow
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    for (let k = 0; k < 6; k++) {
      const e = 0.05 + k * 0.05;
      quad(ctx, cam, [[-bx - e + 0.12, y0 - e * 0.4 + 0.1, z0], [bx + e + 0.12, y0 - e * 0.4 + 0.1, z0], [bx + e + 0.2, y1 + e + 0.15, z0], [-bx - e + 0.2, y1 + e + 0.15, z0]], 'rgba(120,90,60,0.09)');
    }
    ctx.restore();
    // feet
    for (const fx of [-bx + 0.12, bx - 0.12]) cylZ(ctx, cam, fx, y0 + 0.1, z0 - 0.03, z0, 0.06, [40, 40, 42]);
    // right side face
    const fr = cam.p(bx, y0, z0);
    void fr;
    const sideG = (() => {
      const a = cam.p(bx, y0, 0), b = cam.p(bx, y1, 0);
      const g = ctx.createLinearGradient(a[0], a[1], b[0], b[1]);
      g.addColorStop(0, css(BODY_DARK, 0.95));
      g.addColorStop(1, css(BODY_DARK, 0.75));
      return g;
    })();
    quad(ctx, cam, [[bx, y0, z0], [bx, y1, z0], [bx, y1, 0], [bx, y0, 0]], sideG);
    // front face
    const a = cam.p(0, y0, 0), b = cam.p(0, y0, z0);
    const fg = ctx.createLinearGradient(a[0], a[1], b[0], b[1]);
    fg.addColorStop(0, css(BODY, 1.08));
    fg.addColorStop(0.12, css(BODY, 1.0));
    fg.addColorStop(1, css(BODY, 0.86));
    quad(ctx, cam, [[-bx, y0, z0], [bx, y0, z0], [bx, y0, 0], [-bx, y0, 0]], fg);
    // rounded corner highlight
    const c0 = cam.p(bx, y0, 0), c1 = cam.p(bx, y0, z0);
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = Math.max(1.2, cam.s * 0.012);
    ctx.beginPath();
    ctx.moveTo(c0[0] - 1, c0[1] + 2);
    ctx.lineTo(c1[0] - 1, c1[1] - 2);
    ctx.stroke();
    // top edge lip highlight
    const t0 = cam.p(-bx, y0, 0), t1 = cam.p(bx, y0, 0);
    ctx.beginPath();
    ctx.moveTo(t0[0], t0[1] + 1);
    ctx.lineTo(t1[0], t1[1] + 1);
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = Math.max(1, cam.s * 0.008);
    ctx.stroke();
    // top: gasket ring
    quad(ctx, cam, [[-bx, y0, 0], [bx, y0, 0], [bx, y1, 0], [-bx, y1, 0]], css(BODY, 0.98));
    quad(ctx, cam, [[-1.13, -0.77, 0], [1.13, -0.77, 0], [1.13, 0.68, 0], [-1.13, 0.68, 0]], css(GASKET, 1));
    // gasket texture lines
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1;
    quad(ctx, cam, [[-1.06, -0.68, 0], [1.06, -0.68, 0], [1.06, 0.64, 0], [-1.06, 0.64, 0]], null, 'rgba(255,255,255,0.08)', 1);
    // front panel (dark inset with gauge & button sockets)
    D.onXZ(ctx, cam, y0 - 0.001);
    ctx.fillStyle = '#2b323b';
    rr(ctx, -1.08, -0.4, 2.16, 0.34, 0.05);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 0.008;
    ctx.stroke();
    // vent slots on the left of panel
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    for (let k = 0; k < 4; k++) {
      rr(ctx, -0.34 + k * 0.07, -0.33, 0.035, 0.2, 0.015);
      ctx.fill();
    }
    // gauge bezel
    const gx = G.gaugeX, gz = G.panelZ;
    let rg = ctx.createRadialGradient(gx - 0.03, gz + 0.04, 0.01, gx, gz, 0.16);
    rg.addColorStop(0, '#f4f6f8');
    rg.addColorStop(0.75, '#aab3bd');
    rg.addColorStop(1, '#5d6670');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(gx, gz, 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fbfaf5';
    ctx.beginPath();
    ctx.arc(gx, gz, 0.125, 0, Math.PI * 2);
    ctx.fill();
    // ticks + coloured zone
    ctx.lineWidth = 0.02;
    ctx.strokeStyle = '#7bd389';
    ctx.beginPath();
    ctx.arc(gx, gz, 0.1, Math.PI * 1.25 - Math.PI * 1.0, Math.PI * 1.25 - Math.PI * 0.55, true);
    ctx.stroke();
    ctx.strokeStyle = '#38424d';
    ctx.lineWidth = 0.008;
    for (let k = 0; k <= 10; k++) {
      const an = Math.PI * 1.25 - (k / 10) * Math.PI * 1.5;
      const r0 = k % 5 === 0 ? 0.08 : 0.092;
      ctx.beginPath();
      ctx.moveTo(gx + Math.cos(an) * r0, gz + Math.sin(an) * r0);
      ctx.lineTo(gx + Math.cos(an) * 0.112, gz + Math.sin(an) * 0.112);
      ctx.stroke();
    }
    // button socket (chrome ring)
    const bxx = G.buttonX;
    rg = ctx.createRadialGradient(bxx - 0.03, gz + 0.04, 0.01, bxx, gz, 0.15);
    rg.addColorStop(0, '#ffffff');
    rg.addColorStop(0.7, '#9aa4ae');
    rg.addColorStop(1, '#4c545c');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(bxx, gz, 0.145, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1d2228';
    ctx.beginPath();
    ctx.arc(bxx, gz, 0.118, 0, Math.PI * 2);
    ctx.fill();
    // lamp socket (temperature lamp)
    ctx.fillStyle = '#9aa4ae';
    ctx.beginPath();
    ctx.arc(0.12, gz + 0.03, 0.075, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#4b535c';
    ctx.beginPath();
    ctx.arc(0.12, gz + 0.03, 0.062, 0, Math.PI * 2);
    ctx.fill();
    D.reset(ctx);
  };

  // dynamic panel parts: button (pressed 0..1, glow 0..1), gauge needle (0..1), lamp (0..1)
  // lamp: null (off) or [r,g,b] 0..255 with brightness lampA
  D.drawPanel = function (ctx, cam, btnPress, btnGlow, gauge, lamp, t, lampA) {
    const y0 = G.baseY0 - 0.002;
    D.onXZ(ctx, cam, y0);
    const gz = G.panelZ;
    // temperature lamp
    const lx = 0.12, lz = gz + 0.03;
    const la = lamp ? (lampA === undefined ? 1 : lampA) : 0;
    if (la > 0.02) {
      const hg = ctx.createRadialGradient(lx, lz, 0.03, lx, lz, 0.2);
      hg.addColorStop(0, css(lamp, 1, 0.45 * la));
      hg.addColorStop(1, css(lamp, 1, 0));
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.arc(lx, lz, 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
    const lg = ctx.createRadialGradient(lx - 0.015, lz + 0.02, 0.004, lx, lz, 0.058);
    if (la > 0.02) {
      lg.addColorStop(0, 'rgba(255,255,245,' + (0.4 + 0.6 * la) + ')');
      lg.addColorStop(0.45, css(lamp, 0.6 + 0.5 * la));
      lg.addColorStop(1, css(lamp, 0.35 + 0.3 * la));
    } else {
      lg.addColorStop(0, '#9a8f80');
      lg.addColorStop(1, '#3e3a34');
    }
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.arc(lx, lz, 0.056, 0, Math.PI * 2);
    ctx.fill();
    // gauge needle
    const gx = G.gaugeX;
    const an = Math.PI * 1.25 - U.clamp(gauge, 0, 1) * Math.PI * 1.5 + Math.sin(t * 37) * 0.012 * gauge;
    ctx.strokeStyle = '#d33a2c';
    ctx.lineWidth = 0.012;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(gx - Math.cos(an) * 0.02, gz - Math.sin(an) * 0.02);
    ctx.lineTo(gx + Math.cos(an) * 0.1, gz + Math.sin(an) * 0.1);
    ctx.stroke();
    ctx.fillStyle = '#333';
    ctx.beginPath();
    ctx.arc(gx, gz, 0.018, 0, Math.PI * 2);
    ctx.fill();
    // glass sheen
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath();
    ctx.ellipse(gx - 0.03, gz + 0.05, 0.08, 0.035, -0.4, 0, Math.PI * 2);
    ctx.fill();
    // red mushroom button
    const bx = G.buttonX;
    const pr = U.clamp(btnPress, 0, 1);
    if (btnGlow > 0.01) {
      const hg = ctx.createRadialGradient(bx, gz, 0.08, bx, gz, 0.3);
      hg.addColorStop(0, 'rgba(255,90,70,' + 0.5 * btnGlow + ')');
      hg.addColorStop(1, 'rgba(255,90,70,0)');
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.arc(bx, gz, 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
    D.reset(ctx);
    // the button protrudes towards the viewer: draw as a dome offset along -y
    const out = 0.07 * (1 - 0.75 * pr);
    const c0 = cam.p(bx, y0, gz), c1 = cam.p(bx, y0 - out, gz);
    const R = 0.11 * cam.s;
    // side of the mushroom
    ctx.fillStyle = '#8e1a12';
    ctx.beginPath();
    ctx.ellipse(c0[0], c0[1], R * 0.95, R, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(c0[0] - R * 0.95, c0[1]);
    ctx.lineTo(c1[0] - R * 0.95, c1[1]);
    ctx.lineTo(c1[0] + R * 0.95, c1[1]);
    ctx.lineTo(c0[0] + R * 0.95, c0[1]);
    ctx.fill();
    const bg = ctx.createRadialGradient(c1[0] - R * 0.35, c1[1] - R * 0.4, R * 0.05, c1[0], c1[1], R * 1.05);
    bg.addColorStop(0, '#ff9b8a');
    bg.addColorStop(0.35, '#ee3b2b');
    bg.addColorStop(1, '#a51c12');
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.ellipse(c1[0], c1[1], R * 0.95, R, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.ellipse(c1[0] - R * 0.32, c1[1] - R * 0.42, R * 0.32, R * 0.16, -0.5, 0, Math.PI * 2);
    ctx.fill();
    if (btnGlow > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(255,120,90,' + 0.35 * btnGlow + ')';
      ctx.beginPath();
      ctx.ellipse(c1[0], c1[1], R * 0.95, R, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  };

  // posts + hinge (static)
  D.drawPosts = function (ctx, cam) {
    const px = G.postX, py = G.postY;
    for (const sx of [-1, 1]) {
      // foot block
      box(ctx, cam, sx * px - 0.07, sx * px + 0.07, py - 0.06, py + 0.08, 0, 0.05, [70, 76, 84]);
      cylZ(ctx, cam, sx * px, py, 0.05, G.postTop, G.postR, [208, 214, 222]);
    }
    // hinge block at the top of the posts
    for (const sx of [-1, 1]) box(ctx, cam, sx * px - 0.06, sx * px + 0.06, py - 0.05, py + 0.05, G.postTop - 0.02, G.postTop + 0.07, [60, 64, 70]);
  };

  D.KNOBS = [[-1.05, -0.68], [1.05, -0.68], [-1.05, 0.0], [1.05, 0.0], [0, -0.68], [-0.5, 0.64], [0.5, 0.64]];
  // ------------------------------------------------------------------ clamp frame (dynamic)
  D.drawFrame = function (ctx, cam, fz, opt) {
    opt = opt || {};
    const X0 = G.frameX0, Y0 = G.frameY0, Y1 = G.frameY1, h = G.frameH;
    const ix = 1.0, iy0 = -0.6, iy1 = 0.6;
    const z0 = fz, z1 = fz + h;
    const AL = [204, 210, 218];
    // shadow of the frame on the platen/base below
    if (opt.shadow !== false && fz > 0.02) {
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      const k = fz / L[2];
      const ox = L[0] * k, oy = L[1] * k;
      const a = Math.max(0.15, 0.5 - fz * 0.4);
      ctx.fillStyle = 'rgba(70,75,90,' + a + ')';
      ctx.beginPath();
      const ring = [[-X0, Y0], [X0, Y0], [X0, Y1], [-X0, Y1]];
      const hole = [[-ix, iy0], [-ix, iy1], [ix, iy1], [ix, iy0]];
      for (let i = 0; i < 4; i++) {
        const p = cam.p(ring[i][0] - ox, ring[i][1] - oy, 0);
        if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
      }
      ctx.closePath();
      for (let i = 0; i < 4; i++) {
        const p = cam.p(hole[i][0] - ox, hole[i][1] - oy, 0);
        if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
      }
      ctx.closePath();
      ctx.fill('evenodd');
      ctx.restore();
    }
    // sleeves around posts (behind)
    for (const sx of [-1, 1]) {
      cylZ(ctx, cam, sx * G.postX, G.postY, z0 - 0.03, z1 + 0.05, 0.062, [80, 86, 95]);
    }
    // back bar (inner face visible)
    quad(ctx, cam, [[-X0, iy1, z1], [X0, iy1, z1], [X0, Y1, z1], [-X0, Y1, z1]], css(AL, 1.0));
    quad(ctx, cam, [[-ix, iy1, z0], [ix, iy1, z0], [ix, iy1, z1], [-ix, iy1, z1]], css(AL, 0.7));
    // left bar: inner face (+x) visible
    quad(ctx, cam, [[-X0, Y0, z1], [-ix, Y0, z1], [-ix, Y1, z1], [-X0, Y1, z1]], css(AL, 1.04));
    quad(ctx, cam, [[-ix, iy0, z0], [-ix, iy1, z0], [-ix, iy1, z1], [-ix, iy0, z1]], css(AL, 0.78));
    // right bar: top + outer face
    quad(ctx, cam, [[ix, Y0, z1], [X0, Y0, z1], [X0, Y1, z1], [ix, Y1, z1]], css(AL, 1.04));
    quad(ctx, cam, [[X0, Y0, z0], [X0, Y1, z0], [X0, Y1, z1], [X0, Y0, z1]], css(AL, 0.66));
    // front bar: top + front face
    quad(ctx, cam, [[-X0, Y0, z1], [X0, Y0, z1], [X0, iy0, z1], [-X0, iy0, z1]], css(AL, 1.08));
    const a = cam.p(0, Y0, z1), b = cam.p(0, Y0, z0);
    const fg = ctx.createLinearGradient(a[0], a[1], b[0], b[1]);
    fg.addColorStop(0, css(AL, 1.12));
    fg.addColorStop(1, css(AL, 0.7));
    quad(ctx, cam, [[-X0, Y0, z0], [X0, Y0, z0], [X0, Y0, z1], [-X0, Y0, z1]], fg);
    // edge highlights
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 1;
    const e0 = cam.p(-X0, Y0, z1), e1 = cam.p(X0, Y0, z1);
    ctx.beginPath(); ctx.moveTo(e0[0], e0[1]); ctx.lineTo(e1[0], e1[1]); ctx.stroke();
    // clamp knobs at corners + mid
    const knobs = D.KNOBS;
    const lift = opt.knobLift || 0;
    for (let i = 0; i < knobs.length; i++) {
      if (i === opt.missing) {
        // empty socket
        const p = cam.p(knobs[i][0], knobs[i][1], z1 + 0.001);
        ctx.fillStyle = 'rgba(30,32,36,0.55)';
        ctx.beginPath();
        ctx.ellipse(p[0], p[1], 0.014 * cam.s, 0.014 * cam.s * cam.sp, 0, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      const k = knobs[i];
      const zz = z1 + lift * (0.05 + 0.02 * ((i * 7) % 3));
      cylZ(ctx, cam, k[0], k[1], zz, zz + 0.025, 0.028, [40, 42, 46]);
    }
    // handles at the front
    for (const sx of [-G.handleX, G.handleX]) {
      const hz = z0 + h * 0.5;
      rod(ctx, cam, [sx - 0.0, Y0, hz], [sx, Y0 - 0.14, hz - 0.01], 0.032, [30, 32, 36], 2.4);
      rod(ctx, cam, [sx - 0.1, Y0 - 0.15, hz - 0.01], [sx + 0.1, Y0 - 0.15, hz - 0.01], 0.042, [30, 32, 36], 2.6);
    }
  };

  // ------------------------------------------------------------------ heater lid (dynamic)
  // alpha: 0 = closed over the frame, 1 = fully open (angle G.lidOpen)
  G.lidOpen = (68 * Math.PI) / 180;
  function lidPt(x, u, w, ang) {
    // u = distance from hinge towards the free end, w = thickness offset
    const c = Math.cos(ang), s = Math.sin(ang);
    return [x, G.hingeY - u * c + w * s, G.hingeZ + u * s + w * c];
  }
  D.lidPt = lidPt;
  D.drawLid = function (ctx, cam, ang, heat, t) {
    const W2 = G.lidW, Lh = G.lidLen, w0 = G.lidT0, w1 = G.lidT1;
    const P = (x, u, w) => lidPt(x, u, w, ang);
    const c = Math.cos(ang), s = Math.sin(ang);
    // normals
    const nTop = [0, s, c], nBot = [0, -s, -c], nFront = [0, -c, s];
    const V = cam.V;
    const vis = (n) => n[0] * V[0] + n[1] * V[1] + n[2] * V[2] > 0;
    const SHELL = [222, 228, 234];
    // right side
    quad(ctx, cam, [P(W2, 0, w0), P(W2, Lh, w0), P(W2, Lh, w1), P(W2, 0, w1)], css(SHELL, 0.7));
    if (vis(nBot)) {
      // underside: reflector + coils
      quad(ctx, cam, [P(-W2, 0, w0), P(W2, 0, w0), P(W2, Lh, w0), P(-W2, Lh, w0)], css([70, 74, 80], 1));
      const inner = [P(-W2 + 0.07, 0.07, w0), P(W2 - 0.07, 0.07, w0), P(W2 - 0.07, Lh - 0.07, w0), P(-W2 + 0.07, Lh - 0.07, w0)];
      const a = cam.p(...inner[0]), b = cam.p(...inner[3]);
      const rg = ctx.createLinearGradient(a[0], a[1], b[0], b[1]);
      rg.addColorStop(0, css([150, 155, 162], 1 + heat * 0.2));
      rg.addColorStop(0.5, css([205, 208, 214], 1 + heat * 0.15));
      rg.addColorStop(1, css([140, 145, 152], 1 + heat * 0.2));
      quad(ctx, cam, inner, rg);
      // coils (zig-zag ribbons along x)
      const coilCol = heat > 0.02 ? 'rgb(' + Math.round(90 + 165 * heat) + ',' + Math.round(70 + 90 * heat * heat) + ',' + Math.round(60 + 20 * heat * heat * heat) + ')' : 'rgb(88,80,74)';
      ctx.lineJoin = 'round';
      for (let k = 0; k < 7; k++) {
        const u = 0.17 + k * 0.2;
        ctx.beginPath();
        for (let q = 0; q <= 64; q++) {
          const x = -W2 + 0.14 + (q / 64) * (2 * W2 - 0.28);
          const uu = u + (q % 2 ? 0.035 : -0.035);
          const p = cam.p(...P(x, uu, w0 - 0.004));
          if (q === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
        }
        ctx.strokeStyle = coilCol;
        ctx.lineWidth = Math.max(1, cam.s * 0.012);
        ctx.stroke();
        if (heat > 0.05) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = 'rgba(255,110,30,' + (0.28 * heat) + ')';
          ctx.lineWidth = cam.s * 0.05;
          ctx.stroke();
          ctx.strokeStyle = 'rgba(255,190,90,' + (0.35 * heat) + ')';
          ctx.lineWidth = cam.s * 0.02;
          ctx.stroke();
          ctx.restore();
        }
      }
    }
    // front edge face
    if (vis(nFront)) {
      quad(ctx, cam, [P(-W2, Lh, w0), P(W2, Lh, w0), P(W2, Lh, w1), P(-W2, Lh, w1)], css(SHELL, 0.82));
      // handle on the front edge
      const h0 = P(-0.35, Lh + 0.03, (w0 + w1) / 2), h1 = P(0.35, Lh + 0.03, (w0 + w1) / 2);
      rod(ctx, cam, h0, h1, 0.026, [40, 42, 46], 2.4);
    }
    if (vis(nTop)) {
      const a = cam.p(...P(0, 0, w1)), b = cam.p(...P(0, Lh, w1));
      const tg = ctx.createLinearGradient(a[0], a[1], b[0], b[1]);
      tg.addColorStop(0, css(SHELL, 0.92));
      tg.addColorStop(1, css(SHELL, 1.06));
      quad(ctx, cam, [P(-W2, 0, w1), P(W2, 0, w1), P(W2, Lh, w1), P(-W2, Lh, w1)], tg);
      // vent slots
      ctx.fillStyle = 'rgba(40,45,52,0.55)';
      for (let k = 0; k < 9; k++) {
        const u0 = 0.25 + k * 0.12;
        quad(ctx, cam, [P(-0.6, u0, w1 + 0.001), P(0.6, u0, w1 + 0.001), P(0.6, u0 + 0.035, w1 + 0.001), P(-0.6, u0 + 0.035, w1 + 0.001)], 'rgba(40,45,52,0.5)');
      }
      // warning badge (heat symbol: three wavy lines)
      const bc = cam.p(...P(0.82, Lh - 0.2, w1 + 0.002));
      ctx.fillStyle = '#f2b632';
      ctx.beginPath();
      const r = cam.s * 0.07;
      ctx.moveTo(bc[0], bc[1] - r);
      ctx.lineTo(bc[0] + r * 1.1, bc[1] + r * 0.7);
      ctx.lineTo(bc[0] - r * 1.1, bc[1] + r * 0.7);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#3a2a10';
      ctx.lineWidth = Math.max(1, r * 0.12);
      for (let k = -1; k <= 1; k++) {
        ctx.beginPath();
        for (let q = 0; q <= 6; q++) {
          const yy = bc[1] + r * 0.45 - q * r * 0.12;
          const xx = bc[0] + k * r * 0.32 + Math.sin(q * 1.6) * r * 0.08;
          if (q === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
        }
        ctx.stroke();
      }
      // edge highlight
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 1;
      const e0 = cam.p(...P(-W2, Lh, w1)), e1 = cam.p(...P(W2, Lh, w1));
      ctx.beginPath(); ctx.moveTo(e0[0], e0[1]); ctx.lineTo(e1[0], e1[1]); ctx.stroke();
    }
    // left side if visible
    if (V[0] < 0) quad(ctx, cam, [P(-W2, 0, w0), P(-W2, Lh, w0), P(-W2, Lh, w1), P(-W2, 0, w1)], css(SHELL, 0.7));
    // hinge barrel
    rod(ctx, cam, [-G.postX, G.hingeY, G.hingeZ], [G.postX, G.hingeY, G.hingeZ], 0.03, [120, 126, 134], 1.6);
  };

  // glow & shade under a closed lid
  D.drawLidGlow = function (ctx, cam, closeAmt, heat) {
    if (closeAmt < 0.02) return;
    const z = G.frameUp;
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    quad(ctx, cam, [[-1.15, -0.8, 0], [1.15, -0.8, 0], [1.15, 0.72, 0], [-1.15, 0.72, 0]], 'rgba(150,140,150,' + 0.5 * closeAmt + ')');
    ctx.restore();
    if (heat > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const p = cam.p(0, -0.78, z + 0.2);
      const g = ctx.createRadialGradient(p[0], p[1], 5, p[0], p[1], cam.s * 1.3);
      g.addColorStop(0, 'rgba(255,120,40,' + 0.45 * heat * closeAmt + ')');
      g.addColorStop(0.5, 'rgba(255,90,20,' + 0.16 * heat * closeAmt + ')');
      g.addColorStop(1, 'rgba(255,80,20,0)');
      ctx.fillStyle = g;
      ctx.fillRect(p[0] - cam.s * 1.4, p[1] - cam.s * 1.0, cam.s * 2.8, cam.s * 1.6);
      ctx.restore();
    }
  };

  // ------------------------------------------------------------------ translucent flat sheet (vector)
  // pts: 4 world points (on a plane), colour object; k = extra alpha
  D.plasticQuad = function (ctx, cam, pts, color, a) {
    if (a === undefined) a = 1;
    const T = color.target;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.globalCompositeOperation = 'multiply';
    path(ctx, cam, pts);
    ctx.fillStyle = css([T[0] * 255, T[1] * 255, T[2] * 255], 0.97);
    ctx.fill();
    ctx.globalCompositeOperation = 'lighter';
    const p0 = cam.p(...pts[0]), p2 = cam.p(...pts[2]);
    const g = ctx.createLinearGradient(p0[0], p0[1], p2[0], p2[1]);
    g.addColorStop(0, 'rgba(255,255,255,0.02)');
    g.addColorStop(0.42, 'rgba(255,255,255,0.05)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.28)');
    g.addColorStop(0.58, 'rgba(255,255,255,0.06)');
    g.addColorStop(1, 'rgba(255,255,255,0.03)');
    path(ctx, cam, pts);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = color.edge;
    ctx.lineWidth = Math.max(1.2, cam.s * 0.008);
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
  };

  // ------------------------------------------------------------------ hint hand
  D.drawHand = function (ctx, x, y, size, press, dir) {
    // a friendly pointing hand; fingertip at (x,y). dir: rotation (radians), 0 = pointing up
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(dir || 0);
    const s = size / 100;
    ctx.scale(s, s);
    ctx.translate(0, press * 10);
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath();
    ctx.ellipse(10, 70, 38, 46, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#4a3b33';
    ctx.fillStyle = '#fff8ef';
    ctx.beginPath();
    // index finger
    ctx.moveTo(-9, 2);
    ctx.quadraticCurveTo(-10, -8, 0, -8);
    ctx.quadraticCurveTo(10, -8, 9, 2);
    ctx.lineTo(10, 38);
    // knuckles
    ctx.quadraticCurveTo(14, 28, 22, 30);
    ctx.quadraticCurveTo(30, 32, 30, 42);
    ctx.quadraticCurveTo(36, 36, 42, 42);
    ctx.quadraticCurveTo(48, 48, 46, 58);
    ctx.quadraticCurveTo(52, 56, 54, 64);
    ctx.lineTo(54, 82);
    ctx.quadraticCurveTo(52, 112, 22, 116);
    ctx.lineTo(0, 116);
    ctx.quadraticCurveTo(-22, 110, -26, 88);
    // thumb
    ctx.lineTo(-38, 62);
    ctx.quadraticCurveTo(-42, 50, -32, 48);
    ctx.quadraticCurveTo(-22, 48, -14, 62);
    ctx.lineTo(-10, 40);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // nail
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-4, 0);
    ctx.quadraticCurveTo(0, -4, 4, 0);
    ctx.stroke();
    ctx.restore();
  };
  D.drawRipple = function (ctx, x, y, r, a) {
    if (a <= 0) return;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,' + a + ')';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  };

  // ------------------------------------------------------------------ shelf unit (wall shelf with sides)
  D.drawShelfUnit = function (ctx, cam, sh) {
    const WOOD = [232, 214, 188];
    const hl = sh.len / 2 + 0.06, y0 = -sh.depth / 2, y1 = sh.depth / 2;
    const zTop = (sh.boards - 1) * sh.gap + 0.5;
    const zBot = -0.06;
    // shadow on the wall
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    const s0 = cam.p(-hl + 0.12, y1, zTop - 0.1), s1 = cam.p(hl + 0.16, y1, zBot - 0.2);
    ctx.fillStyle = 'rgba(150,130,110,0.25)';
    D.rr(ctx, s0[0], s0[1], s1[0] - s0[0], s1[1] - s0[1], 10);
    ctx.fill();
    ctx.restore();
    // back panel
    const a = cam.p(0, y1, zTop), b = cam.p(0, y1, zBot);
    const bg = ctx.createLinearGradient(a[0], a[1], b[0], b[1]);
    bg.addColorStop(0, css(WOOD, 0.86));
    bg.addColorStop(1, css(WOOD, 0.74));
    quad(ctx, cam, [[-hl, y1, zBot], [hl, y1, zBot], [hl, y1, zTop], [-hl, y1, zTop]], bg);
    // boards
    for (let k = sh.boards - 1; k >= 0; k--) {
      const z = k * sh.gap;
      // soft shadow under each board on the back panel
      const l = cam.p(-hl, y1, z - 0.05), r = cam.p(hl, y1, z - 0.05);
      const g = ctx.createLinearGradient(0, l[1], 0, l[1] + cam.s * 0.16);
      g.addColorStop(0, 'rgba(80,60,40,0.22)');
      g.addColorStop(1, 'rgba(80,60,40,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(l[0], l[1]); ctx.lineTo(r[0], r[1]);
      ctx.lineTo(r[0], r[1] + cam.s * 0.16); ctx.lineTo(l[0], l[1] + cam.s * 0.16);
      ctx.fill();
      box(ctx, cam, -hl, hl, y0, y1, z - 0.05, z, WOOD, { amb: 0.7 });
      const e0 = cam.p(-hl, y0, z), e1 = cam.p(hl, y0, z);
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(e0[0], e0[1]); ctx.lineTo(e1[0], e1[1]); ctx.stroke();
    }
    // top board
    box(ctx, cam, -hl - 0.06, hl + 0.06, y0, y1, zTop, zTop + 0.05, WOOD, { amb: 0.7 });
    // side panels
    box(ctx, cam, -hl - 0.06, -hl, y0, y1, zBot, zTop, WOOD, { amb: 0.7 });
    box(ctx, cam, hl, hl + 0.06, y0, y1, zBot, zTop, WOOD, { amb: 0.7 });
  };

  // white tray under the sheet stack
  D.drawTray = function (ctx, cam, x0, x1, y0, y1) {
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    for (let k = 0; k < 5; k++) {
      const e = 0.03 + k * 0.035;
      quad(ctx, cam, [[x0 - e + 0.05, y0 - e + 0.02, -0.04], [x1 + e + 0.05, y0 - e + 0.02, -0.04], [x1 + e + 0.08, y1 + e + 0.06, -0.04], [x0 - e + 0.08, y1 + e + 0.06, -0.04]], 'rgba(150,110,80,0.08)');
    }
    ctx.restore();
    box(ctx, cam, x0, x1, y0, y1, -0.04, 0, [248, 247, 244], { amb: 0.75 });
    const e0 = cam.p(x0, y0, 0), e1 = cam.p(x1, y0, 0);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(e0[0], e0[1]); ctx.lineTo(e1[0], e1[1]); ctx.stroke();
  };

  // a clamp knob that popped off, lying on its side (world position, roll angle)
  D.looseKnob = function (ctx, cam, x, y, z, roll, k) {
    k = k || 1;
    const p = cam.p(x, y, z + 0.028 * k);
    const r = 0.028 * cam.s * k, len = 0.03 * cam.s * k;
    ctx.save();
    ctx.translate(p[0], p[1]);
    ctx.rotate(roll || 0);
    ctx.fillStyle = 'rgba(40,25,10,0.25)';
    ctx.beginPath();
    ctx.ellipse(0, r * 0.9, len * 1.2, r * 0.35, 0, 0, Math.PI * 2);
    ctx.fill();
    const g = ctx.createLinearGradient(0, -r, 0, r);
    g.addColorStop(0, '#6a6e76');
    g.addColorStop(0.35, '#2e3136');
    g.addColorStop(1, '#141518');
    ctx.fillStyle = g;
    ctx.fillRect(-len, -r, len * 2, r * 2);
    ctx.fillStyle = '#3a3d43';
    ctx.beginPath();
    ctx.ellipse(len, 0, r * 0.38, r, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  // recycle bin (camS world): wob = wobble 0..1, fill = how many crumpled balls inside
  D.drawBin = function (ctx, cam, x, y, wob, balls, t) {
    const rx = 0.3, h = 0.42;
    const sk = Math.sin(t * 22) * 0.05 * wob;
    const b0 = cam.p(x, y, 0), b1 = cam.p(x + sk, y, h);
    const Rx = rx * cam.s, Ry = rx * cam.s * cam.sp;
    ctx.save();
    // shadow
    ctx.fillStyle = 'rgba(60,40,20,0.18)';
    ctx.beginPath();
    ctx.ellipse(b0[0] + Rx * 0.15, b0[1] + Ry * 0.1, Rx * 1.15, Ry * 1.1, 0, 0, Math.PI * 2);
    ctx.fill();
    // inside (back wall)
    ctx.fillStyle = '#2f7a4f';
    ctx.beginPath();
    ctx.ellipse(b1[0], b1[1], Rx * 1.08, Ry * 1.08, 0, 0, Math.PI * 2);
    ctx.fill();
    // balls inside
    for (let i = 0; i < balls.length; i++) {
      const bl = balls[i];
      const bx = b1[0] + (((i * 37) % 7) - 3) * Rx * 0.14, by = b1[1] + Ry * 0.15 - Math.min(i, 5) * Ry * 0.06;
      ctx.fillStyle = bl;
      ctx.beginPath();
      ctx.arc(bx, by, Rx * 0.32, Math.PI, 0);
      ctx.fill();
    }
    // body
    const g = ctx.createLinearGradient(b0[0] - Rx, 0, b0[0] + Rx, 0);
    g.addColorStop(0, '#3e9a63');
    g.addColorStop(0.3, '#6cc48e');
    g.addColorStop(1, '#2e7a4c');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(b1[0] - Rx * 1.08, b1[1]);
    ctx.lineTo(b0[0] - Rx * 0.9, b0[1]);
    ctx.ellipse(b0[0], b0[1], Rx * 0.9, Ry * 0.9, 0, Math.PI, 0, true);
    ctx.lineTo(b1[0] + Rx * 1.08, b1[1]);
    ctx.ellipse(b1[0], b1[1], Rx * 1.08, Ry * 1.08, 0, 0, Math.PI, false);
    ctx.fill();
    // rim
    ctx.strokeStyle = '#8fd8aa';
    ctx.lineWidth = Math.max(2, cam.s * 0.03);
    ctx.beginPath();
    ctx.ellipse(b1[0], b1[1], Rx * 1.08, Ry * 1.08, 0, 0, Math.PI * 2);
    ctx.stroke();
    // round-arrows badge (no text)
    const c = [(b0[0] + b1[0]) / 2, (b0[1] + b1[1]) / 2 + Ry * 0.3];
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = Math.max(1.5, Rx * 0.09);
    ctx.lineCap = 'round';
    for (let k = 0; k < 3; k++) {
      const a0 = (k / 3) * Math.PI * 2 + 0.3;
      ctx.beginPath();
      ctx.arc(c[0], c[1], Rx * 0.32, a0, a0 + 1.5);
      ctx.stroke();
      const ax = c[0] + Math.cos(a0 + 1.5) * Rx * 0.32, ay = c[1] + Math.sin(a0 + 1.5) * Rx * 0.32;
      const ta = a0 + 1.5 + Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(ax + Math.cos(ta - 0.5) * Rx * 0.12, ay + Math.sin(ta - 0.5) * Rx * 0.12);
      ctx.lineTo(ax, ay);
      ctx.lineTo(ax + Math.cos(ta + 2.3) * Rx * 0.12, ay + Math.sin(ta + 2.3) * Rx * 0.12);
      ctx.stroke();
    }
    ctx.restore();
  };
  // crumpled ball of plastic (screen position, radius px, colour object)
  D.crumpled = function (ctx, x, y, r, color, seed) {
    if (r < 1) return;
    const T = color.target;
    const n = 11;
    const pts = [];
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const rr = r * (0.78 + 0.3 * U.hash(k + seed, 3.1));
      pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.9]);
    }
    ctx.save();
    ctx.fillStyle = 'rgba(40,30,20,0.2)';
    ctx.beginPath();
    ctx.ellipse(x + r * 0.15, y + r * 0.85, r * 0.9, r * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.closePath();
    const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r * 1.1);
    g.addColorStop(0, css([T[0] * 255 * 0.6 + 100, T[1] * 255 * 0.6 + 100, T[2] * 255 * 0.6 + 100]));
    g.addColorStop(1, css([T[0] * 200, T[1] * 200, T[2] * 200]));
    ctx.fillStyle = g;
    ctx.fill();
    // creases
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = Math.max(1, r * 0.06);
    ctx.lineJoin = 'round';
    for (let k = 0; k < 5; k++) {
      const a = U.hash(k, seed) * Math.PI * 2, l = r * (0.4 + 0.4 * U.hash(seed, k));
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * r * 0.1, y + Math.sin(a) * r * 0.1);
      ctx.lineTo(x + Math.cos(a + 0.4) * l * 0.6, y + Math.sin(a + 0.4) * l * 0.6);
      ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      ctx.stroke();
    }
    ctx.restore();
  };

  // sparkles
  D.sparkle = function (ctx, x, y, r, a, rot) {
    if (a <= 0) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot || 0);
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgba(255,255,240,' + a + ')';
    ctx.beginPath();
    for (let k = 0; k < 8; k++) {
      const an = (k / 8) * Math.PI * 2;
      const rr2 = k % 2 ? r * 0.25 : r;
      ctx.lineTo(Math.cos(an) * rr2, Math.sin(an) * rr2);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };
})();
