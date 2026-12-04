/* f81 — 見つけたもの（結果のバッジ）と植木鉢の芽の保存。文字は使わず、小さな絵のバッジを並べる */
(function (root) {
  'use strict';
  const F = root.F81;
  const U = F.U;
  const KEY = 'f81-matsubokkuri-v2';
  // 並び順＝画面の並び（2段×9）
  const IDS = ['normal', 'great', 'meh', 'half', 'slow', 'steam', 'color', 'mix', 'rainbow', 'soak', 'burst', 'tidy', 'ice', 'tip', 'mud', 'rain', 'sprout', 'forest'];
  const Book = {
    IDS,
    found: {}, // id -> 回数
    pot: { planted: 0, water: 0, sprouts: [] },
    fly: [], // 新しく見つけたバッジが枠へ飛んでいく演出
    atlas: null, size: 0, x0: 0, y0: 0, gap: 0, cols: 9,
    dirty: false, lastSave: 0,
  };

  Book.load = function () {
    try {
      const raw = root.localStorage && root.localStorage.getItem(KEY);
      if (!raw) return;
      const d = JSON.parse(raw);
      if (d && d.found) for (const k of IDS) if (d.found[k]) Book.found[k] = d.found[k] | 0;
      if (d && d.pot) {
        Book.pot.planted = U.clamp(d.pot.planted | 0, 0, 9);
        Book.pot.water = U.clamp(+d.pot.water || 0, 0, 1);
        if (Array.isArray(d.pot.sprouts)) {
          Book.pot.sprouts = d.pot.sprouts.slice(0, 5).map((s) => ({ g: U.clamp(+s.g || 0, 0, 1), x: U.clamp(+s.x || 0, -1, 1), ph: Math.random() * 6 }));
        }
      }
    } catch (e) {
      /* 保存できない環境でも遊べる */
    }
  };

  Book.save = function (force) {
    const now = performance.now();
    if (!force && (!Book.dirty || now - Book.lastSave < 1500)) return;
    Book.dirty = false;
    Book.lastSave = now;
    try {
      const d = {
        found: Book.found,
        pot: { planted: Book.pot.planted, water: +Book.pot.water.toFixed(2), sprouts: Book.pot.sprouts.map((s) => ({ g: +s.g.toFixed(3), x: +s.x.toFixed(3) })) },
      };
      root.localStorage && root.localStorage.setItem(KEY, JSON.stringify(d));
    } catch (e) {
      /* 無視 */
    }
  };

  Book.count = () => IDS.reduce((n, k) => n + (Book.found[k] ? 1 : 0), 0);

  // 見つけた！ x,y はその出来事が起きた画面の位置。初めてなら true
  Book.unlock = function (id, x, y, delay) {
    if (IDS.indexOf(id) < 0) return false;
    const first = !Book.found[id];
    Book.found[id] = (Book.found[id] || 0) + 1;
    Book.dirty = true;
    Book.save(first);
    Book.fly.push({ id, x, y, t: -(delay || 0), first });
    return first;
  };

  Book.layout = function (W, H, DPR) {
    const s = Math.round(Math.max(24, Math.min(34, Math.min(W, H) * 0.036)));
    Book.size = s;
    Book.gap = Math.round(s * 0.22);
    Book.x0 = Math.round(Math.max(10, W * 0.012));
    Book.y0 = Math.round(Math.max(10, H * 0.014));
    Book.atlas = F.buildBadgeAtlas(IDS, Math.round(s * DPR));
  };

  Book.slotXY = function (id) {
    const i = IDS.indexOf(id);
    const col = i % Book.cols, row = (i / Book.cols) | 0;
    return [Book.x0 + col * (Book.size + Book.gap) + Book.size / 2, Book.y0 + row * (Book.size + Book.gap) + Book.size / 2];
  };

  Book.update = function (dt) {
    for (let i = Book.fly.length - 1; i >= 0; i--) {
      Book.fly[i].t += dt;
      if (Book.fly[i].t > 2.2) Book.fly.splice(i, 1);
    }
    Book.save(false);
  };

  // 枠（まだ見つけていない所はうすい丸）と、見つけたバッジ
  Book.draw = function (g, t, DPR) {
    if (!Book.atlas) return;
    const s = Book.size;
    const A = Book.atlas, as = A.height;
    const flying = {};
    for (const f of Book.fly) if (f.t < 1.6) flying[f.id] = true;
    for (let i = 0; i < IDS.length; i++) {
      const id = IDS[i];
      const p = Book.slotXY(id);
      if (Book.found[id] && !flying[id]) {
        g.globalAlpha = 0.92;
        g.drawImage(A, i * as, 0, as, as, p[0] - s / 2, p[1] - s / 2, s, s);
      } else {
        g.globalAlpha = 0.3;
        g.strokeStyle = 'rgba(255,255,255,0.9)';
        g.lineWidth = 1.5;
        g.beginPath();
        g.arc(p[0], p[1], s * 0.4, 0, Math.PI * 2);
        g.stroke();
      }
    }
    g.globalAlpha = 1;
    // 飛んでいくバッジ：出来事の場所でふくらんでから、枠へ
    for (const f of Book.fly) {
      if (f.t < 0) continue;
      const i = IDS.indexOf(f.id);
      const p = Book.slotXY(f.id);
      let x, y, sc, a = 1;
      if (f.t < 0.6) {
        const k = U.easeInOut(f.t / 0.6);
        x = f.x;
        y = f.y - k * s * 0.8;
        sc = 0.5 + 1.6 * k;
      } else if (f.t < 1.6) {
        const k = U.easeInOut((f.t - 0.6) / 1.0);
        x = U.lerp(f.x, p[0], k);
        y = U.lerp(f.y - s * 0.8, p[1], k) - Math.sin(k * Math.PI) * s * 1.5;
        sc = U.lerp(2.1, 1, k);
      } else {
        // 枠に入ったあとのきらめき
        const k = (f.t - 1.6) / 0.6;
        x = p[0];
        y = p[1];
        sc = 1 + 0.25 * Math.sin(k * Math.PI);
        if (f.first) {
          g.strokeStyle = `rgba(255,236,160,${0.9 * (1 - k)})`;
          g.lineWidth = 2;
          for (let q = 0; q < 8; q++) {
            const ang = (q / 8) * Math.PI * 2 + t;
            const r0 = s * (0.55 + 0.4 * k), r1 = s * (0.75 + 0.7 * k);
            g.beginPath();
            g.moveTo(x + Math.cos(ang) * r0, y + Math.sin(ang) * r0);
            g.lineTo(x + Math.cos(ang) * r1, y + Math.sin(ang) * r1);
            g.stroke();
          }
        }
      }
      // 光の輪
      if (f.t < 1.6) {
        const rg = g.createRadialGradient(x, y, 0, x, y, s * sc * 0.9);
        rg.addColorStop(0, `rgba(255,244,200,${0.55 * a})`);
        rg.addColorStop(1, 'rgba(255,244,200,0)');
        g.fillStyle = rg;
        g.beginPath();
        g.arc(x, y, s * sc * 0.9, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = a;
      g.drawImage(A, i * as, 0, as, as, x - (s * sc) / 2, y - (s * sc) / 2, s * sc, s * sc);
      g.globalAlpha = 1;
    }
    void DPR;
  };

  Book.load();
  F.Book = Book;
})(this);
