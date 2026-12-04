// f74 磁性流体 — 小さな効果音（WebAudio で合成。音源ファイルは使わない）
// ・ざわざわ: 液面が震えるあいだ、ごく小さなノイズ
// ・しゅわっ: 突起が立ち上がるとき、細かいパチパチ／シュワシュワ
// ・ぽとん: 突起がまとめて崩れるとき、やわらかい低い音
(function () {
  'use strict';
  const F74 = (window.F74 = window.F74 || {});

  let ctx = null,
    master = null,
    noiseBuf = null,
    hiss = null,
    hissGain = null,
    hissFilter = null;
  let lastEvents = 0,
    lastCollapses = 0,
    burstBudget = 0,
    thumpCool = 0;

  function makeNoise(c, sec) {
    const n = Math.floor(c.sampleRate * sec);
    const b = c.createBuffer(1, n, c.sampleRate);
    const d = b.getChannelData(0);
    let p = 0;
    for (let i = 0; i < n; i++) {
      // 少しだけ低域寄りのノイズ
      const w = Math.random() * 2 - 1;
      p = p * 0.6 + w * 0.4;
      d[i] = p;
    }
    return b;
  }

  function unlock() {
    try {
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.55;
        master.connect(ctx.destination);
        noiseBuf = makeNoise(ctx, 2.0);
        hiss = ctx.createBufferSource();
        hiss.buffer = noiseBuf;
        hiss.loop = true;
        hissFilter = ctx.createBiquadFilter();
        hissFilter.type = 'bandpass';
        hissFilter.frequency.value = 1400;
        hissFilter.Q.value = 0.7;
        hissGain = ctx.createGain();
        hissGain.gain.value = 0;
        hiss.connect(hissFilter);
        hissFilter.connect(hissGain);
        hissGain.connect(master);
        hiss.start();
      }
      if (ctx.state !== 'running') ctx.resume();
    } catch (e) {
      ctx = null;
    }
  }

  function burst(strength) {
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.playbackRate.value = 0.8 + Math.random() * 0.6;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 2200 + Math.random() * 2500;
    const g = ctx.createGain();
    const a = 0.05 + 0.08 * strength;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(a, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09 + Math.random() * 0.08);
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start(t, Math.random() * 1.5, 0.25);
  }

  function thump(strength) {
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(70, t + 0.25);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.06 + 0.08 * strength, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    o.connect(g);
    g.connect(master);
    o.start(t);
    o.stop(t + 0.4);
  }

  function update(dt, sim) {
    if (!ctx || ctx.state !== 'running') {
      lastEvents = sim.events;
      lastCollapses = sim.collapses;
      return;
    }
    // ざわざわ
    const ag = sim.agitation;
    const target = 0.012 + 0.05 * ag + Math.min(0.03, sim.erupted * 0.0003);
    hissGain.gain.setTargetAtTime(sim.bCenter > 0.4 ? target : 0, ctx.currentTime, 0.25);
    hissFilter.frequency.setTargetAtTime(900 + 900 * ag + Math.min(1200, sim.erupted * 8), ctx.currentTime, 0.3);
    // 立ち上がり
    const ne = sim.events - lastEvents;
    lastEvents = sim.events;
    burstBudget = Math.min(6, burstBudget + ne * 0.6);
    if (burstBudget >= 1 && Math.random() < 0.6) {
      burst(Math.min(1, ne / 6));
      burstBudget -= 1;
    }
    // 崩れ
    thumpCool -= dt;
    const nc = sim.collapses - lastCollapses;
    lastCollapses = sim.collapses;
    if (nc >= 4 && thumpCool <= 0) {
      thump(Math.min(1, nc / 20));
      thumpCool = 0.6;
    }
  }

  // ---- 出来事の音（どれもやさしく、短く） ----
  function ok() {
    return ctx && ctx.state === 'running';
  }
  function tone(freq, type, t0, dur, vol, f1) {
    const t = ctx.currentTime + (t0 || 0);
    const o = ctx.createOscillator();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  function noise(t0, dur, vol, type, freq, q, f1) {
    const t = ctx.currentTime + (t0 || 0);
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type || 'lowpass';
    f.frequency.setValueAtTime(freq || 800, t);
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    f.Q.value = q || 0.7;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start(t, Math.random() * 1.2, dur + 0.1);
  }
  const PENTA = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.5];
  const fx = {
    // ガラスをコン（液が多い・揺れているほど少し低い）
    knock: function (p) {
      if (!ok()) return;
      const f = 1500 * (p || 1);
      tone(f, 'sine', 0, 0.35, 0.09);
      tone(f * 2.76, 'sine', 0, 0.18, 0.025);
      noise(0, 0.04, 0.04, 'highpass', 3000);
    },
    // 机をトン
    tok: function () {
      if (!ok()) return;
      tone(220, 'triangle', 0, 0.12, 0.08, 160);
      noise(0, 0.05, 0.03, 'lowpass', 900);
    },
    // ぽちゃ（しずくが落ちる）
    drip: function (size) {
      if (!ok()) return;
      const f = 700 + Math.random() * 300;
      tone(f, 'sine', 0, 0.14, 0.05 + 0.05 * (size || 0.5), f * 0.45);
    },
    // ぺたっ（液が磁石に飛びつく）
    stick: function () {
      if (!ok()) return;
      noise(0, 0.22, 0.12, 'lowpass', 1600, 1.2, 300);
      tone(140, 'sine', 0, 0.25, 0.09, 260);
    },
    // ずずっ（壁を這い上がる）
    creep: function (v) {
      if (!ok()) return;
      noise(0, 0.5, 0.025 + 0.04 * (v || 0.5), 'bandpass', 500, 2, 900);
    },
    // するる（壁からずり落ちる）
    slide: function () {
      if (!ok()) return;
      noise(0, 0.45, 0.05, 'bandpass', 900, 1.5, 300);
    },
    // ぷちっ（ちぎれる）
    tear: function () {
      if (!ok()) return;
      tone(900, 'sine', 0, 0.08, 0.08, 400);
      tone(500, 'sine', 0.05, 0.12, 0.05, 260);
    },
    // カチッ（磁石どうしがくっつく）
    click: function () {
      if (!ok()) return;
      tone(2400, 'square', 0, 0.03, 0.04);
      tone(1200, 'triangle', 0, 0.12, 0.07);
      noise(0, 0.03, 0.06, 'highpass', 4000);
    },
    // ぽん（はなれる）
    pop: function () {
      if (!ok()) return;
      tone(400, 'sine', 0, 0.12, 0.08, 800);
    },
    // くるっ（回る）
    whirl: function (n) {
      if (!ok()) return;
      noise(0, 0.3 + 0.1 * (n || 1), 0.05, 'bandpass', 600, 3, 2200);
    },
    // リズムの音（たたくたびに音階を上がる）
    beat: function (i) {
      if (!ok()) return;
      const f = PENTA[i % PENTA.length];
      tone(f, 'triangle', 0, 0.3, 0.08);
      tone(f * 2, 'sine', 0, 0.15, 0.02);
    },
    // ぴょん
    boing: function () {
      if (!ok()) return;
      tone(260, 'sine', 0, 0.35, 0.09, 620);
    },
    // 鉄の玉がちりん
    clink: function () {
      if (!ok()) return;
      tone(2900, 'sine', 0, 0.25, 0.05);
      tone(4100, 'sine', 0.02, 0.18, 0.03);
    },
    // ぽちゃん（玉を入れる）
    plop: function () {
      if (!ok()) return;
      tone(420, 'sine', 0, 0.22, 0.1, 160);
      noise(0, 0.12, 0.04, 'lowpass', 1200);
    },
    // 星（1〜3）
    stars: function (n) {
      if (!ok()) return;
      const seq = n >= 3 ? [0, 2, 4, 5] : n === 2 ? [0, 2, 4] : [2, 0];
      seq.forEach((k, i) => tone(PENTA[k], 'sine', i * 0.11, 0.5, n === 1 ? 0.05 : 0.08));
    },
    // 新しいスタンプ
    found: function () {
      if (!ok()) return;
      [4, 5, 7].forEach((k, i) => tone(PENTA[k], 'triangle', 0.05 + i * 0.08, 0.35, 0.05));
    },
    // なおった
    fixed: function () {
      if (!ok()) return;
      [0, 2, 4, 7].forEach((k, i) => tone(PENTA[k], 'sine', i * 0.09, 0.45, 0.07));
    },
    // ぜんぶ見つけた
    fanfare: function () {
      if (!ok()) return;
      [0, 2, 4, 5, 4, 5, 7].forEach((k, i) => tone(PENTA[k], 'triangle', i * 0.14, 0.5, 0.08));
    },
    // あぶない（近すぎ）ときの、小さく上がっていく音
    strain: function (v) {
      if (!ok()) return;
      tone(500 + 500 * v, 'sine', 0, 0.12, 0.02 + 0.02 * v);
    },
  };

  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend();
    else ctx.resume();
  });

  F74.Sound = { unlock: unlock, update: update, fx: fx };
})();
