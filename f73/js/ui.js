// f73 — wordless UI: speed dial, row stars, hint rings, outcome icons, the sticker shelf, saving discoveries
(function () {
  'use strict';
  const F = window.F73;
  const cam = F.cam;
  const UI = (F.ui = {});

  // ---------------- outcome catalogue (order = shelf order) ----------------
  UI.CATALOG = [
    'star3', 'star2', 'star1', 'glean', 'stone', 'jam', 'unjam', 'cough', 'spin', 'flat', 'off', 'munch',
    'h-mound', 'h-cone', 'h-daruma', 'h-bunny', 'h-tower', 'h-topple',
    'unload', 'empty', 'spill', 'scoop', 'sparrow', 'call', 'melody',
    'end-normal', 'end-perfect', 'end-sparrow', 'end-art', 'end-night',
  ];

  // ---------------- save ----------------
  const KEY = 'f73-found-v1';
  UI.found = {};
  UI.plays = 0;
  UI.load = function () {
    try {
      const d = JSON.parse(localStorage.getItem(KEY) || '{}');
      UI.found = d.found || {};
      UI.plays = d.plays || 0;
      UI.last = d.last || [];
    } catch (e) {
      UI.found = {};
    }
  };
  UI.save = function (lastRun) {
    if (lastRun) UI.last = lastRun.slice(0, 40);
    try {
      localStorage.setItem(KEY, JSON.stringify({ found: UI.found, plays: UI.plays, last: UI.last || [] }));
    } catch (e) {}
  };
  // returns true if this is the first time ever
  UI.mark = function (id) {
    const isNew = !UI.found[id];
    UI.found[id] = (UI.found[id] || 0) + 1;
    return isNew;
  };

  // ---------------- small drawing helpers ----------------
  function star(ctx, x, y, r, col) {
    ctx.fillStyle = col;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 ? r * 0.45 : r;
      ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
  }
  UI.star = star;
  function rock(ctx, x, y, r) {
    ctx.fillStyle = 'rgb(150,146,140)';
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.78, 0, 0, 6.3);
    ctx.fill();
    ctx.fillStyle = 'rgb(200,198,192)';
    ctx.beginPath();
    ctx.ellipse(x - r * 0.3, y - r * 0.3, r * 0.4, r * 0.25, -0.3, 0, 6.3);
    ctx.fill();
  }
  function puffC(ctx, x, y, r, col) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(x - r * 0.45, y + r * 0.1, r * 0.45, 0, 6.3);
    ctx.arc(x + r * 0.05, y - r * 0.2, r * 0.55, 0, 6.3);
    ctx.arc(x + r * 0.5, y + r * 0.12, r * 0.4, 0, 6.3);
    ctx.fill();
  }
  function ear(ctx, x, y, r, a) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.strokeStyle = 'rgb(170,130,60)';
    ctx.lineWidth = r * 0.08;
    ctx.beginPath();
    ctx.moveTo(0, r * 0.9);
    ctx.lineTo(0, 0);
    ctx.stroke();
    ctx.fillStyle = 'rgb(226,176,76)';
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.ellipse((i % 2 ? 1 : -1) * r * 0.1, -i * r * 0.2, r * 0.13, r * 0.2, (i % 2 ? 1 : -1) * 0.4, 0, 6.3);
      ctx.fill();
    }
    ctx.restore();
  }
  function bird(ctx, x, y, r, col) {
    ctx.fillStyle = col || 'rgb(140,100,66)';
    ctx.beginPath();
    ctx.ellipse(x, y, r * 0.55, r * 0.38, 0.15, 0, 6.3);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x + r * 0.45, y - r * 0.32, r * 0.28, 0, 6.3);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x - r * 0.4, y - r * 0.1);
    ctx.lineTo(x - r * 0.95, y - r * 0.4);
    ctx.lineTo(x - r * 0.85, y + r * 0.05);
    ctx.fill();
    ctx.fillStyle = 'rgb(230,210,180)';
    ctx.beginPath();
    ctx.ellipse(x + r * 0.1, y + r * 0.12, r * 0.3, r * 0.16, 0.1, 0, 6.3);
    ctx.fill();
    ctx.fillStyle = 'rgb(240,170,60)';
    ctx.beginPath();
    ctx.moveTo(x + r * 0.7, y - r * 0.35);
    ctx.lineTo(x + r * 0.95, y - r * 0.28);
    ctx.lineTo(x + r * 0.7, y - r * 0.2);
    ctx.fill();
    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.arc(x + r * 0.52, y - r * 0.38, r * 0.06, 0, 6.3);
    ctx.fill();
  }
  function combineMini(ctx, x, y, r, tilt) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt || 0);
    ctx.fillStyle = 'rgb(200,50,36)';
    ctx.fillRect(-r * 0.7, -r * 0.35, r * 0.95, r * 0.45);
    ctx.fillStyle = 'rgb(50,70,84)';
    ctx.fillRect(-r * 0.05, -r * 0.7, r * 0.35, r * 0.35);
    ctx.fillStyle = 'rgb(236,236,230)';
    ctx.fillRect(-r * 0.08, -r * 0.76, r * 0.42, r * 0.08);
    ctx.fillStyle = 'rgb(200,50,36)';
    ctx.beginPath();
    ctx.moveTo(r * 0.25, r * 0.0);
    ctx.lineTo(r * 0.85, r * 0.12);
    ctx.lineTo(r * 0.85, r * 0.3);
    ctx.lineTo(r * 0.25, r * 0.2);
    ctx.fill();
    ctx.fillStyle = '#333';
    ctx.beginPath();
    ctx.arc(-r * 0.05, r * 0.15, r * 0.2, 0, 6.3);
    ctx.arc(-r * 0.55, r * 0.2, r * 0.14, 0, 6.3);
    ctx.fill();
    ctx.restore();
  }
  function strawShape(ctx, id, x, y, r) {
    const c1 = 'rgb(236,206,132)', c2 = 'rgb(196,160,90)';
    ctx.fillStyle = c1;
    const b = y + r * 0.6;
    switch (id) {
      case 'h-mound':
        ctx.beginPath();
        ctx.ellipse(x, b, r * 0.7, r * 0.55, 0, Math.PI, 0);
        ctx.fill();
        break;
      case 'h-cone':
        ctx.beginPath();
        ctx.moveTo(x - r * 0.5, b);
        ctx.quadraticCurveTo(x - r * 0.5, y - r * 0.4, x, y - r * 0.8);
        ctx.quadraticCurveTo(x + r * 0.5, y - r * 0.4, x + r * 0.5, b);
        ctx.fill();
        ctx.fillStyle = c2;
        ctx.fillRect(x - r * 0.25, y - r * 0.25, r * 0.5, r * 0.08);
        break;
      case 'h-daruma':
      case 'h-bunny':
        ctx.beginPath();
        ctx.arc(x, b - r * 0.38, r * 0.38, 0, 6.3);
        ctx.arc(x, b - r * 0.98, r * 0.26, 0, 6.3);
        ctx.fill();
        if (id === 'h-bunny') {
          ctx.beginPath();
          ctx.ellipse(x - r * 0.12, b - r * 1.45, r * 0.07, r * 0.25, -0.15, 0, 6.3);
          ctx.ellipse(x + r * 0.12, b - r * 1.45, r * 0.07, r * 0.25, 0.15, 0, 6.3);
          ctx.fill();
        } else {
          ctx.fillStyle = c2;
          ctx.beginPath();
          ctx.ellipse(x, b - r * 1.18, r * 0.36, r * 0.07, 0, 0, 6.3);
          ctx.fill();
        }
        ctx.fillStyle = '#5a4026';
        ctx.beginPath();
        ctx.arc(x - r * 0.09, b - r * 1.0, r * 0.04, 0, 6.3);
        ctx.arc(x + r * 0.09, b - r * 1.0, r * 0.04, 0, 6.3);
        ctx.fill();
        break;
      case 'h-tower':
        ctx.fillRect(x - r * 0.22, y - r * 0.85, r * 0.44, r * 1.45);
        ctx.fillStyle = c2;
        for (let i = 1; i < 4; i++) ctx.fillRect(x - r * 0.22, y - r * 0.85 + i * r * 0.36, r * 0.44, r * 0.05);
        break;
      case 'h-topple':
        ctx.save();
        ctx.translate(x, b);
        ctx.rotate(1.1);
        ctx.fillRect(-r * 0.2, -r * 1.1, r * 0.4, r * 1.1);
        ctx.restore();
        ctx.fillStyle = c2;
        for (let i = 0; i < 6; i++) ctx.fillRect(x - r * 0.7 + i * r * 0.25, b - r * 0.05, r * 0.2, r * 0.05);
        break;
    }
  }

  // icon for an outcome, inside a disc of radius r
  UI.icon = function (ctx, id, x, y, r) {
    const R = r * 0.62;
    switch (id) {
      case 'star3': star(ctx, x - R * 0.62, y + R * 0.2, R * 0.42, 'rgb(250,200,40)'); star(ctx, x, y - R * 0.25, R * 0.5, 'rgb(250,200,40)'); star(ctx, x + R * 0.62, y + R * 0.2, R * 0.42, 'rgb(250,200,40)'); break;
      case 'star2': star(ctx, x - R * 0.35, y, R * 0.48, 'rgb(250,200,40)'); star(ctx, x + R * 0.35, y, R * 0.48, 'rgb(250,200,40)'); break;
      case 'star1': star(ctx, x - R * 0.2, y - R * 0.1, R * 0.55, 'rgb(250,200,40)'); ear(ctx, x + R * 0.55, y + R * 0.35, R * 0.5, 1.2); break;
      case 'glean': ear(ctx, x - R * 0.2, y + R * 0.1, R * 0.8, -0.3); ear(ctx, x + R * 0.25, y + R * 0.15, R * 0.7, 0.4); star(ctx, x + R * 0.55, y - R * 0.55, R * 0.25, 'rgb(255,240,150)'); break;
      case 'stone':
        ctx.strokeStyle = 'rgba(120,120,120,0.8)';
        ctx.setLineDash([R * 0.15, R * 0.12]);
        ctx.lineWidth = R * 0.08;
        ctx.beginPath();
        ctx.arc(x, y + R * 0.6, R * 0.8, Math.PI * 1.1, Math.PI * 1.9);
        ctx.stroke();
        ctx.setLineDash([]);
        rock(ctx, x + R * 0.55, y - R * 0.15, R * 0.32);
        break;
      case 'jam': combineMini(ctx, x - R * 0.1, y + R * 0.15, R * 0.9, 0.15); rock(ctx, x + R * 0.6, y + R * 0.35, R * 0.22); puffC(ctx, x + R * 0.45, y - R * 0.45, R * 0.35, 'rgba(150,150,150,0.9)'); break;
      case 'unjam': rock(ctx, x + R * 0.35, y - R * 0.45, R * 0.3); combineMini(ctx, x - R * 0.15, y + R * 0.25, R * 0.85, 0); break;
      case 'cough': puffC(ctx, x, y, R * 0.7, 'rgb(160,160,166)'); ctx.fillStyle = 'rgb(110,110,116)'; for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(x - R * 0.3 + i * R * 0.3, y + R * 0.05, R * 0.07, 0, 6.3); ctx.fill(); } break;
      case 'spin':
        combineMini(ctx, x, y - R * 0.1, R * 0.85, 0);
        puffC(ctx, x - R * 0.45, y + R * 0.45, R * 0.3, 'rgba(200,176,130,0.95)');
        puffC(ctx, x + R * 0.2, y + R * 0.5, R * 0.25, 'rgba(200,176,130,0.95)');
        break;
      case 'flat':
        ctx.strokeStyle = 'rgb(206,160,72)';
        ctx.lineWidth = R * 0.1;
        for (let i = 0; i < 4; i++) {
          ctx.beginPath();
          ctx.moveTo(x - R * 0.8 + i * R * 0.3, y + R * 0.5);
          ctx.lineTo(x - R * 0.1 + i * R * 0.3, y + R * 0.15);
          ctx.stroke();
        }
        ear(ctx, x + R * 0.5, y + R * 0.05, R * 0.4, 1.3);
        break;
      case 'off': {
        ctx.fillStyle = 'rgb(110,160,70)';
        ctx.fillRect(x - R, y + R * 0.4, R * 2, R * 0.5);
        ctx.fillStyle = 'rgb(250,226,90)';
        ctx.beginPath();
        ctx.ellipse(x - R * 0.25, y - R * 0.15, R * 0.3, R * 0.38, 0.4, 0, 6.3);
        ctx.ellipse(x + R * 0.25, y - R * 0.15, R * 0.3, R * 0.38, -0.4, 0, 6.3);
        ctx.ellipse(x - R * 0.18, y + R * 0.25, R * 0.2, R * 0.22, -0.3, 0, 6.3);
        ctx.ellipse(x + R * 0.18, y + R * 0.25, R * 0.2, R * 0.22, 0.3, 0, 6.3);
        ctx.fill();
        ctx.fillStyle = '#433';
        ctx.fillRect(x - R * 0.04, y - R * 0.4, R * 0.08, R * 0.75);
        break;
      }
      case 'munch': strawShape(ctx, 'h-mound', x - R * 0.2, y, R); ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.beginPath(); ctx.arc(x + R * 0.45, y + R * 0.05, R * 0.35, 0, 6.3); ctx.fill(); break;
      case 'h-mound': case 'h-cone': case 'h-daruma': case 'h-bunny': case 'h-tower': case 'h-topple': strawShape(ctx, id, x, y, R); break;
      case 'unload':
        ctx.fillStyle = 'rgb(128,146,108)';
        ctx.fillRect(x - R * 0.85, y - R * 0.05, R * 1.7, R * 0.6);
        ctx.fillStyle = 'rgb(226,180,90)';
        ctx.beginPath();
        ctx.ellipse(x, y - R * 0.05, R * 0.85, R * 0.4, 0, Math.PI, 0);
        ctx.fill();
        ctx.fillStyle = '#333';
        ctx.beginPath();
        ctx.arc(x - R * 0.35, y + R * 0.62, R * 0.18, 0, 6.3);
        ctx.arc(x + R * 0.35, y + R * 0.62, R * 0.18, 0, 6.3);
        ctx.fill();
        break;
      case 'empty':
        ctx.strokeStyle = 'rgb(190,50,36)';
        ctx.lineWidth = R * 0.18;
        ctx.beginPath();
        ctx.moveTo(x - R * 0.7, y + R * 0.2);
        ctx.lineTo(x + R * 0.5, y - R * 0.3);
        ctx.stroke();
        puffC(ctx, x + R * 0.55, y + R * 0.2, R * 0.3, 'rgba(210,190,150,0.95)');
        break;
      case 'spill': ctx.fillStyle = 'rgb(226,180,90)'; ctx.beginPath(); ctx.ellipse(x, y + R * 0.45, R * 0.85, R * 0.55, 0, Math.PI, 0); ctx.fill(); ctx.fillStyle = 'rgb(250,220,140)'; for (let i = 0; i < 6; i++) ctx.fillRect(x - R * 0.5 + i * R * 0.18, y - R * 0.4 + (i % 2) * R * 0.2, R * 0.08, R * 0.1); break;
      case 'scoop': ctx.fillStyle = 'rgb(226,180,90)'; ctx.beginPath(); ctx.ellipse(x - R * 0.3, y + R * 0.5, R * 0.55, R * 0.35, 0, Math.PI, 0); ctx.fill(); ctx.strokeStyle = 'rgba(200,150,60,0.9)'; ctx.setLineDash([R * 0.12, R * 0.1]); ctx.lineWidth = R * 0.08; ctx.beginPath(); ctx.arc(x + R * 0.1, y + R * 0.3, R * 0.6, Math.PI * 1.1, Math.PI * 1.85); ctx.stroke(); ctx.setLineDash([]); break;
      case 'sparrow': bird(ctx, x, y, R * 0.85); break;
      case 'call':
        ctx.fillStyle = 'rgb(44,92,160)';
        ctx.fillRect(x - R * 0.65, y - R * 0.1, R * 1.0, R * 0.45);
        ctx.fillRect(x - R * 0.45, y - R * 0.5, R * 0.42, R * 0.42);
        ctx.fillStyle = '#333';
        ctx.beginPath();
        ctx.arc(x - R * 0.35, y + R * 0.4, R * 0.26, 0, 6.3);
        ctx.arc(x + R * 0.25, y + R * 0.45, R * 0.17, 0, 6.3);
        ctx.fill();
        ctx.strokeStyle = 'rgb(250,200,40)';
        ctx.lineWidth = R * 0.08;
        for (let i = 0; i < 2; i++) {
          ctx.beginPath();
          ctx.arc(x + R * 0.35, y - R * 0.3, R * (0.25 + i * 0.22), -0.7, 0.5);
          ctx.stroke();
        }
        break;
      case 'melody':
        ctx.fillStyle = 'rgb(200,70,50)';
        ctx.strokeStyle = 'rgb(200,70,50)';
        ctx.lineWidth = R * 0.1;
        for (const [ox, oy] of [[-0.35, 0.35], [0.35, 0.2]]) {
          ctx.beginPath();
          ctx.ellipse(x + R * ox, y + R * oy, R * 0.22, R * 0.16, -0.4, 0, 6.3);
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(x + R * (ox + 0.2), y + R * oy);
          ctx.lineTo(x + R * (ox + 0.2), y + R * (oy - 0.8));
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(x - R * 0.15, y - R * 0.45);
        ctx.lineTo(x + R * 0.55, y - R * 0.6);
        ctx.stroke();
        break;
      case 'end-normal': {
        ctx.fillStyle = 'rgb(250,150,80)';
        ctx.beginPath();
        ctx.arc(x, y + R * 0.2, R * 0.55, Math.PI, 0);
        ctx.fill();
        ctx.fillStyle = 'rgb(130,90,120)';
        ctx.fillRect(x - R, y + R * 0.2, R * 2, R * 0.5);
        break;
      }
      case 'end-perfect':
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * 6.28;
          ctx.strokeStyle = i % 2 ? 'rgb(255,150,170)' : 'rgb(255,220,110)';
          ctx.lineWidth = R * 0.1;
          ctx.beginPath();
          ctx.moveTo(x + Math.cos(a) * R * 0.25, y + Math.sin(a) * R * 0.25);
          ctx.lineTo(x + Math.cos(a) * R * 0.8, y + Math.sin(a) * R * 0.8);
          ctx.stroke();
        }
        break;
      case 'end-sparrow': bird(ctx, x - R * 0.4, y + R * 0.2, R * 0.5); bird(ctx, x + R * 0.35, y - R * 0.2, R * 0.5); bird(ctx, x + R * 0.3, y + R * 0.5, R * 0.4); break;
      case 'end-art':
        strawShape(ctx, 'h-bunny', x - R * 0.35, y + R * 0.1, R * 0.7);
        strawShape(ctx, 'h-cone', x + R * 0.4, y + R * 0.15, R * 0.65);
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = 'rgba(255,200,100,0.35)';
        ctx.beginPath();
        ctx.arc(x, y, R * 0.9, 0, 6.3);
        ctx.fill();
        ctx.globalCompositeOperation = 'source-over';
        break;
      case 'end-night':
        ctx.fillStyle = 'rgb(255,240,180)';
        ctx.beginPath();
        ctx.arc(x - R * 0.1, y - R * 0.05, R * 0.55, 0, 6.3);
        ctx.fill();
        ctx.fillStyle = 'rgb(40,46,90)';
        ctx.beginPath();
        ctx.arc(x + R * 0.15, y - R * 0.2, R * 0.48, 0, 6.3);
        ctx.fill();
        star(ctx, x + R * 0.55, y + R * 0.45, R * 0.18, 'rgb(255,250,220)');
        break;
    }
  };
  // background colour of the icon disc
  UI.iconBg = function (id) {
    if (id === 'end-night') return 'rgb(40,46,90)';
    if (id === 'end-perfect') return 'rgb(50,40,90)';
    if (id.startsWith('end')) return 'rgb(255,226,190)';
    if (id === 'jam' || id === 'cough' || id === 'spin' || id === 'h-topple' || id === 'spill' || id === 'star1' || id === 'flat' || id === 'empty') return 'rgb(236,232,250)';
    return 'rgb(255,250,236)';
  };
  UI.disc = function (ctx, id, x, y, r, alpha, glow) {
    ctx.globalAlpha = alpha;
    if (glow) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(F.tex.glow, x - r * 2, y - r * 2, r * 4, r * 4);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.beginPath();
    ctx.arc(x + r * 0.06, y + r * 0.1, r, 0, 6.3);
    ctx.fill();
    ctx.fillStyle = UI.iconBg(id);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 6.3);
    ctx.fill();
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r * 0.96, 0, 6.3);
    ctx.clip();
    UI.icon(ctx, id, x, y, r);
    ctx.restore();
    ctx.globalAlpha = 1;
  };

  // shelf of every outcome: found ones in colour, unfound as faint empty discs
  UI.drawShelf = function (ctx, y0, alpha, hi) {
    const n = UI.CATALOG.length;
    const perRow = Math.ceil(n / 2);
    const r = Math.min(cam.W / (perRow * 2.6), cam.H * 0.028);
    const gap = r * 2.5;
    for (let i = 0; i < n; i++) {
      const row = i < perRow ? 0 : 1;
      const col = row ? i - perRow : i;
      const cnt = row ? n - perRow : perRow;
      const x = cam.W / 2 + (col - (cnt - 1) / 2) * gap;
      const y = y0 + row * gap;
      const id = UI.CATALOG[i];
      if (UI.found[id]) UI.disc(ctx, id, x, y, r, alpha, hi && hi[id]);
      else {
        ctx.globalAlpha = alpha * 0.5;
        ctx.strokeStyle = 'rgba(255,255,255,0.8)';
        ctx.lineWidth = Math.max(1.5, r * 0.1);
        ctx.setLineDash([r * 0.3, r * 0.25]);
        ctx.beginPath();
        ctx.arc(x, y, r * 0.9, 0, 6.3);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }
    }
  };

  // ---------------- speed dial (slow / just right / too fast) ----------------
  UI.drawDial = function (ctx, v, a, zones) {
    if (a <= 0.01) return;
    const r = Math.min(cam.W, cam.H) * 0.075;
    const x = r * 1.35, y = cam.H - r * 0.5;
    const vmax = 6;
    const ang = (vv) => Math.PI + (Math.min(vmax, Math.max(0, vv)) / vmax) * Math.PI;
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath();
    ctx.arc(x, y, r * 1.12, Math.PI, 0);
    ctx.fill();
    const segs = [[0, zones[0], 'rgb(120,170,230)'], [zones[0], zones[1], 'rgb(110,200,90)'], [zones[1], vmax, 'rgb(240,110,80)']];
    ctx.lineWidth = r * 0.28;
    for (const [s0, s1, c] of segs) {
      ctx.strokeStyle = c;
      ctx.beginPath();
      ctx.arc(x, y, r * 0.8, ang(s0), ang(s1));
      ctx.stroke();
    }
    // needle
    const na = ang(v);
    ctx.strokeStyle = 'rgb(60,50,50)';
    ctx.lineWidth = r * 0.09;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(na) * r * 0.85, y + Math.sin(na) * r * 0.85);
    ctx.stroke();
    ctx.fillStyle = 'rgb(60,50,50)';
    ctx.beginPath();
    ctx.arc(x, y, r * 0.13, 0, 6.3);
    ctx.fill();
    ctx.globalAlpha = 1;
    UI.dialBox = [x - r * 1.2, y - r * 1.2, x + r * 1.2, y + r * 0.2];
  };

  // ---------------- floating stars / pops ----------------
  const pops = [];
  UI.pops = pops;
  UI.starPop = function (n, wpos) {
    pops.push({ k: 'stars', n: n, w: wpos, t: 0 });
  };
  UI.iconPop = function (id, wpos, isNew) {
    pops.push({ k: 'icon', id: id, w: wpos, t: 0, isNew: isNew });
    if (pops.length > 6) pops.splice(0, 1);
  };
  UI.updatePops = function (dt) {
    for (let i = pops.length - 1; i >= 0; i--) {
      pops[i].t += dt;
      if (pops[i].t > (pops[i].k === 'stars' ? 3 : 2.2)) pops.splice(i, 1);
    }
  };
  UI.drawPops = function (ctx) {
    for (const p of pops) {
      const w = p.w();
      if (!w) continue;
      const dz = w[2] - cam.z;
      if (dz < 1) continue;
      const s = cam.f / dz;
      let X = cam.cx + (w[0] - cam.x) * s, Y = cam.yH - (w[1] - cam.y) * s;
      X = F.clamp(X, 60, cam.W - 60);
      Y = F.clamp(Y, 70, cam.H - 60);
      const rise = Math.min(1, p.t * 1.5);
      const fade = p.t > (p.k === 'stars' ? 2.4 : 1.6) ? Math.max(0, 1 - (p.t - (p.k === 'stars' ? 2.4 : 1.6)) * 1.7) : 1;
      const R = Math.min(cam.W, cam.H) * 0.045;
      if (p.k === 'stars') {
        for (let i = 0; i < 3; i++) {
          const ti = p.t - i * 0.16;
          if (ti < 0) continue;
          const pop = Math.min(1, ti * 4);
          const sc = pop * (1 + 0.25 * Math.sin(Math.min(1, ti * 3) * Math.PI));
          const x = X + (i - 1) * R * 2.2, y = Y - R * 1.5 - rise * R * 1.2 - (i === 1 ? R * 0.4 : 0);
          ctx.globalAlpha = fade;
          star(ctx, x + 2, y + 3, R * sc, 'rgba(0,0,0,0.2)');
          star(ctx, x, y, R * sc, i < p.n ? 'rgb(255,204,40)' : 'rgba(255,255,255,0.55)');
          if (i < p.n) star(ctx, x - R * 0.15 * sc, y - R * 0.2 * sc, R * 0.35 * sc, 'rgba(255,250,210,0.8)');
        }
      } else {
        const pop = Math.min(1, p.t * 5);
        ctx.globalAlpha = fade;
        UI.disc(ctx, p.id, X, Y - R * 1.6 - rise * R, R * 0.85 * pop, fade, p.isNew);
        if (p.isNew) {
          ctx.globalCompositeOperation = 'lighter';
          for (let i = 0; i < 5; i++) {
            const a = p.t * 2 + (i / 5) * 6.28;
            F.fx.drawTwinkle(ctx, X + Math.cos(a) * R * 1.3, Y - R * 1.6 - rise * R + Math.sin(a) * R * 1.3, R * 0.25, 'rgb(255,236,150)');
          }
          ctx.globalCompositeOperation = 'source-over';
        }
      }
      ctx.globalAlpha = 1;
    }
  };

  // ---------------- hint ring (pulsing circle around something to touch) ----------------
  UI.ring = function (ctx, X, Y, r, t, a) {
    const k = (t * 1.2) % 1;
    ctx.globalAlpha = (a === undefined ? 1 : a) * (1 - k) * 0.9;
    ctx.strokeStyle = 'rgb(255,255,255)';
    ctx.lineWidth = Math.max(2, r * 0.08);
    ctx.beginPath();
    ctx.arc(X, Y, r * (0.6 + 0.6 * k), 0, 6.3);
    ctx.stroke();
    ctx.globalAlpha = 1;
  };
  // a small pointing hand (drawn shapes only)
  UI.hand = function (ctx, X, Y, r, t) {
    const b = Math.sin(t * 6) * r * 0.15;
    ctx.save();
    ctx.translate(X, Y + b);
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath();
    ctx.ellipse(r * 0.08, r * 0.95, r * 0.45, r * 0.5, 0, 0, 6.3);
    ctx.fill();
    ctx.fillStyle = 'rgb(255,232,206)';
    ctx.strokeStyle = 'rgb(170,120,90)';
    ctx.lineWidth = Math.max(1, r * 0.06);
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(-r * 0.14, 0, r * 0.28, r * 0.7, r * 0.14) : ctx.rect(-r * 0.14, 0, r * 0.28, r * 0.7);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(r * 0.05, r * 0.9, r * 0.42, r * 0.42, 0, 0, 6.3);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  };
})();
