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

  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend();
    else ctx.resume();
  });

  F74.Sound = { unlock: unlock, update: update };
})();
