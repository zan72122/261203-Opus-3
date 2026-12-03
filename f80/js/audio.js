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

  // ---- vacuum pump: runs while the button is held (or for a short pulse per tap)
  let pump = null;
  A.pumpOn = function () {
    if (!ok() || pump) return;
    const t = now();
    const o = A.ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(45, t);
    o.frequency.exponentialRampToValueAtTime(140, t + 0.4);
    const f = A.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 480;
    const g = A.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.11, t + 0.12);
    o.connect(f); f.connect(g); g.connect(master);
    o.start(t);
    pump = { o, g };
    noise(t, 0.5, 0.16, 'bandpass', 2400, 500, 0.7);
  };
  A.pumpOff = function () {
    if (!pump) return;
    const t = now();
    pump.g.gain.cancelScheduledValues(t);
    pump.g.gain.setValueAtTime(pump.g.gain.value, t);
    pump.g.gain.linearRampToValueAtTime(0.0001, t + 0.25);
    pump.o.frequency.cancelScheduledValues(t);
    pump.o.frequency.setValueAtTime(pump.o.frequency.value, t);
    pump.o.frequency.exponentialRampToValueAtTime(40, t + 0.25);
    pump.o.stop(t + 0.3);
    pump = null;
  };
  A.pumpLoad = function (k) {
    // pitch of the running pump: higher while it pulls air through a leak
    if (!pump) return;
    pump.o.frequency.setTargetAtTime(110 + 90 * k, now(), 0.1);
  };
  // the sheet snaps onto the molds
  A.snap = function (k) {
    if (!ok()) return;
    const t = now();
    tone(90, t, 0.35, 'sine', 0.4 * (k || 1), 45);
    noise(t, 0.18, 0.18 * (k || 1), 'lowpass', 1500);
  };
  // soft rubbery bounce (pitch: 0 low/soft .. 1 high/stiff)
  A.boing = function (pitch, vol) {
    if (!ok()) return;
    const t = now();
    const f = 160 + 380 * (pitch || 0);
    const o = A.ctx.createOscillator();
    const g = A.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(f * 0.6, t);
    o.frequency.exponentialRampToValueAtTime(f * 1.5, t + 0.08);
    o.frequency.exponentialRampToValueAtTime(f * 0.8, t + 0.22);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.4);
    env(g, t, 0.01, vol || 0.28, 0.45);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + 0.5);
  };
  // little dent in warm plastic
  A.pokon = function () {
    if (!ok()) return;
    const t = now();
    tone(700, t, 0.08, 'triangle', 0.22, 380);
    tone(1400, t + 0.01, 0.05, 'sine', 0.08, 900);
  };
  // air whistling through holes
  A.whistle = function (dur) {
    if (!ok()) return;
    const t = now();
    tone(1250, t, dur || 0.6, 'sine', 0.06, 1500);
    noise(t, dur || 0.6, 0.1, 'bandpass', 2600, 3200, 9);
  };
  // air leaking past a missing clamp
  A.hiss = function () {
    if (!ok()) return;
    noise(now(), 0.45, 0.12, 'highpass', 3500);
  };
  // warm sheet getting too hot under the lid: soft bubbles
  A.bubble = function () {
    if (!ok()) return;
    const t = now();
    for (let k = 0; k < 3; k++) tone(300 + Math.random() * 300, t + k * 0.09, 0.07, 'sine', 0.1, 700 + Math.random() * 300);
  };
  // a hole opens in the melting sheet
  A.holePop = function () {
    if (!ok()) return;
    const t = now();
    tone(900 + Math.random() * 400, t, 0.06, 'sine', 0.12, 300);
  };
  // the motor gets tired and stops
  A.sputter = function () {
    if (!ok()) return;
    const t = now();
    for (let k = 0; k < 3; k++) tone(110 - k * 18, t + k * 0.16, 0.12, 'sawtooth', 0.07, 60);
    noise(t + 0.45, 0.4, 0.08, 'lowpass', 600);
  };
  A.knock = function (k) {
    if (!ok()) return;
    const t = now();
    tone(520 + (k || 0) * 60, t, 0.09, 'triangle', 0.3, 300);
    noise(t, 0.04, 0.12, 'bandpass', 1800, 0, 3);
  };
  A.restart = function () {
    if (!ok()) return;
    const t = now();
    const o = A.ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(40, t);
    o.frequency.exponentialRampToValueAtTime(160, t + 0.35);
    o.frequency.exponentialRampToValueAtTime(70, t + 0.7);
    const f = A.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 600;
    const g = A.ctx.createGain();
    env(g, t, 0.05, 0.12, 0.7);
    o.connect(f); f.connect(g); g.connect(master);
    o.start(t); o.stop(t + 0.8);
    setTimeout(() => { A.note(4, 0.16); setTimeout(() => A.note(7, 0.16), 120); }, 600);
  };
  A.clack = function () {
    if (!ok()) return;
    const t = now();
    tone(1600, t, 0.04, 'square', 0.06, 1100);
    tone(240, t, 0.07, 'sine', 0.2, 120);
  };
  A.slam = function () {
    if (!ok()) return;
    const t = now();
    tone(100, t, 0.35, 'sine', 0.55, 50);
    noise(t, 0.25, 0.22, 'bandpass', 2200, 900, 2);
    tone(1900, t + 0.02, 0.25, 'triangle', 0.05, 1700);
  };
  A.crumple = function () {
    if (!ok()) return;
    const t = now();
    for (let k = 0; k < 5; k++) noise(t + k * 0.05 + Math.random() * 0.03, 0.05, 0.12, 'highpass', 2500 + Math.random() * 2000);
  };
  A.plop = function () {
    if (!ok()) return;
    const t = now();
    tone(260, t, 0.18, 'sine', 0.3, 130);
    noise(t, 0.08, 0.08, 'lowpass', 800);
  };
  A.swap = function () {
    if (!ok()) return;
    const t = now();
    tone(420, t, 0.12, 'sine', 0.22, 900);
    noise(t, 0.2, 0.08, 'bandpass', 1500, 4000, 1);
    tone(1320, t + 0.12, 0.2, 'sine', 0.08);
  };
  A.nope = function () {
    if (!ok()) return;
    const t = now();
    tone(330, t, 0.07, 'triangle', 0.12, 300);
    tone(300, t + 0.09, 0.07, 'triangle', 0.1, 270);
  };
  A.click = function () {
    if (!ok()) return;
    tone(1300, now(), 0.03, 'square', 0.05, 900);
  };
  // quality jingle: 0 = so-so, 1 = good, 2 = great
  A.fanfare = function (level) {
    if (!ok()) return;
    const seqs = [[2], [2, 4], [0, 2, 4, 7]];
    const seq = seqs[Math.max(0, Math.min(2, level))];
    seq.forEach((n, k) => setTimeout(() => A.note(n + 2, level === 2 ? 0.2 : 0.15), k * 110));
  };
})();
