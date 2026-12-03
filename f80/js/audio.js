/* f80 真空成形 — synthesized sounds (Web Audio only, no files) */
(function () {
  'use strict';
  const F = window.F80;
  const A = (F.A = { ctx: null, on: false });
  let master = null, noiseBuf = null;
  let hum = null, motor = null;

  A.unlock = function () {
    try {
      if (!A.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        A.ctx = new AC();
        const comp = A.ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.ratio.value = 4;
        master = A.ctx.createGain();
        master.gain.value = 0.55;
        master.connect(comp);
        comp.connect(A.ctx.destination);
        const n = A.ctx.sampleRate * 2;
        noiseBuf = A.ctx.createBuffer(1, n, A.ctx.sampleRate);
        const d = noiseBuf.getChannelData(0);
        let b = 0;
        for (let i = 0; i < n; i++) {
          const w = Math.random() * 2 - 1;
          b = 0.97 * b + 0.03 * w; // slightly warm noise
          d[i] = w * 0.6 + b * 2.2;
        }
      }
      if (A.ctx.state === 'suspended') A.ctx.resume();
      // iOS: play a silent buffer inside the gesture
      const s = A.ctx.createBufferSource();
      s.buffer = A.ctx.createBuffer(1, 1, 22050);
      s.connect(master);
      s.start(0);
      A.on = true;
    } catch (e) {
      A.on = false;
    }
  };
  const now = () => A.ctx.currentTime;
  function env(g, t, a, peak, d, end) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0001, end || 0.0001), t + a + d);
  }
  function tone(freq, t, dur, type, vol, f2) {
    const o = A.ctx.createOscillator();
    const g = A.ctx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    env(g, t, 0.005, vol, dur);
    o.connect(g);
    g.connect(master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  function noise(t, dur, vol, ftype, f0, f1, q) {
    const s = A.ctx.createBufferSource();
    s.buffer = noiseBuf;
    s.loop = true;
    const f = A.ctx.createBiquadFilter();
    f.type = ftype || 'bandpass';
    f.frequency.setValueAtTime(f0, t);
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    f.Q.value = q || 1;
    const g = A.ctx.createGain();
    env(g, t, Math.min(0.05, dur * 0.3), vol, dur);
    s.connect(f);
    f.connect(g);
    g.connect(master);
    s.start(t, Math.random());
    s.stop(t + dur + 0.05);
  }
  const ok = () => A.on && A.ctx;

  A.pick = function () {
    if (!ok()) return;
    const t = now();
    tone(660, t, 0.12, 'triangle', 0.25, 990);
    noise(t, 0.12, 0.08, 'highpass', 3000);
  };
  A.whoosh = function (vol) {
    if (!ok()) return;
    noise(now(), 0.5, vol || 0.12, 'bandpass', 500, 2400, 0.8);
  };
  A.clamp = function () {
    if (!ok()) return;
    const t = now();
    for (let k = 0; k < 2; k++) {
      tone(1800, t + k * 0.09, 0.04, 'square', 0.06, 900);
      noise(t + k * 0.09, 0.05, 0.18, 'highpass', 2500);
      tone(180, t + k * 0.09, 0.08, 'sine', 0.2, 90);
    }
  };
  A.thunk = function () {
    if (!ok()) return;
    const t = now();
    tone(120, t, 0.25, 'sine', 0.45, 55);
    noise(t, 0.12, 0.15, 'lowpass', 900);
  };
  A.creak = function () {
    if (!ok()) return;
    noise(now(), 0.4, 0.06, 'bandpass', 1200, 700, 6);
  };
  A.humStart = function () {
    if (!ok() || hum) return;
    const t = now();
    const o = A.ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = 100;
    const f = A.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 240;
    const g = A.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.08, t + 0.6);
    const s = A.ctx.createBufferSource();
    s.buffer = noiseBuf;
    s.loop = true;
    const nf = A.ctx.createBiquadFilter();
    nf.type = 'highpass';
    nf.frequency.value = 4000;
    const ng = A.ctx.createGain();
    ng.gain.value = 0.0;
    ng.gain.linearRampToValueAtTime(0.03, t + 2.5);
    o.connect(f); f.connect(g); g.connect(master);
    s.connect(nf); nf.connect(ng); ng.connect(master);
    o.start(t); s.start(t);
    hum = { o, s, g, ng };
  };
  A.humStop = function () {
    if (!hum) return;
    const t = now();
    hum.g.gain.cancelScheduledValues(t);
    hum.g.gain.setValueAtTime(hum.g.gain.value, t);
    hum.g.gain.linearRampToValueAtTime(0.0001, t + 0.4);
    hum.ng.gain.cancelScheduledValues(t);
    hum.ng.gain.setValueAtTime(hum.ng.gain.value, t);
    hum.ng.gain.linearRampToValueAtTime(0.0001, t + 0.4);
    hum.o.stop(t + 0.5);
    hum.s.stop(t + 0.5);
    hum = null;
  };
  A.ding = function () {
    if (!ok()) return;
    const t = now();
    tone(1318, t, 0.9, 'sine', 0.18);
    tone(2637, t, 0.5, 'sine', 0.05);
    tone(1760, t + 0.12, 0.9, 'sine', 0.14);
  };
  A.slide = function () {
    if (!ok()) return;
    noise(now(), 0.9, 0.08, 'bandpass', 900, 350, 2);
  };
  A.vacuum = function () {
    if (!ok()) return;
    const t = now();
    // motor
    const o = A.ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(40, t);
    o.frequency.exponentialRampToValueAtTime(150, t + 0.5);
    const f = A.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 500;
    const g = A.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.15);
    g.gain.setValueAtTime(0.12, t + 1.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
    o.connect(f); f.connect(g); g.connect(master);
    o.start(t); o.stop(t + 2.3);
    motor = o;
    // suction whoosh
    noise(t, 0.9, 0.28, 'bandpass', 2600, 300, 0.7);
    // the snap
    tone(90, t + 0.42, 0.35, 'sine', 0.5, 45);
    noise(t + 0.42, 0.18, 0.2, 'lowpass', 1500);
  };
  A.pop = function (k) {
    if (!ok()) return;
    const t = now() + (k || 0) * 0.15;
    tone(500, t, 0.12, 'sine', 0.35, 1400);
    noise(t, 0.05, 0.1, 'highpass', 2000);
  };
  const PENTA = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5, 1568];
  A.note = function (i, vol) {
    if (!ok()) return;
    const t = now();
    const f = PENTA[((i % PENTA.length) + PENTA.length) % PENTA.length];
    tone(f, t, 1.2, 'sine', vol || 0.22);
    tone(f * 2, t, 0.4, 'sine', (vol || 0.22) * 0.25);
    tone(f * 3.01, t, 0.15, 'triangle', (vol || 0.22) * 0.08);
  };
  A.land = function (i) {
    if (!ok()) return;
    const t = now();
    tone(900 + (i || 0) * 60, t, 0.09, 'triangle', 0.18, 700);
    tone(300, t, 0.06, 'sine', 0.12, 200);
  };
  A.chime = function () {
    if (!ok()) return;
    const seq = [0, 2, 4, 5, 7, 8];
    seq.forEach((n, k) => {
      setTimeout(() => A.note(n, 0.16), k * 170);
    });
  };
  A.puff = function () {
    if (!ok()) return;
    noise(now(), 0.3, 0.06, 'highpass', 1800);
  };
})();
