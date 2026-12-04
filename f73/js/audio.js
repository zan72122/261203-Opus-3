// f73 — synthesized sound (WebAudio): diesel engine + threshing, wind & rustle, skylark, horn, grain pouring
(function () {
  'use strict';
  const F = window.F73;
  const A = (F.audio = { ok: false });
  let ac = null, master, eng = {}, wind = {}, pour = {};

  function noiseBuffer(sec) {
    const len = Math.floor(ac.sampleRate * sec);
    const b = ac.createBuffer(1, len, ac.sampleRate);
    const d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      d[i] = w;
    }
    // soften the loop seam
    for (let i = 0; i < 256; i++) {
      const k = i / 256;
      d[i] *= k;
      d[len - 1 - i] *= k;
    }
    return b;
  }
  function brownBuffer(sec) {
    const len = Math.floor(ac.sampleRate * sec);
    const b = ac.createBuffer(1, len, ac.sampleRate);
    const d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = last * 3.5;
    }
    for (let i = 0; i < 512; i++) {
      const k = i / 512;
      d[i] *= k;
      d[len - 1 - i] *= k;
    }
    return b;
  }
  function loopSrc(buf) {
    const s = ac.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.start();
    return s;
  }
  function panner() {
    if (ac.createStereoPanner) return ac.createStereoPanner();
    const g = ac.createGain();
    g.pan = { value: 0, setTargetAtTime: () => {} };
    return g;
  }

  A.init = function () {
    if (ac) {
      if (ac.state === 'suspended') ac.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      ac = new AC();
    } catch (e) {
      return;
    }
    // iOS unlock: play a silent buffer within the gesture
    const sb = ac.createBuffer(1, 1, 22050);
    const ss = ac.createBufferSource();
    ss.buffer = sb;
    ss.connect(ac.destination);
    ss.start(0);
    if (ac.state === 'suspended') ac.resume();

    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 3;
    master = ac.createGain();
    master.gain.value = 0.9;
    master.connect(comp);
    comp.connect(ac.destination);
    const nb = noiseBuffer(2.3);
    const bb = brownBuffer(3.1);

    // ---- engine ----
    eng.pan = panner();
    eng.out = ac.createGain();
    eng.out.gain.value = 0;
    eng.out.connect(eng.pan);
    eng.pan.connect(master);
    eng.lp = ac.createBiquadFilter();
    eng.lp.type = 'lowpass';
    eng.lp.frequency.value = 320;
    eng.lp.Q.value = 0.9;
    eng.am = ac.createGain();
    eng.am.gain.value = 0.8;
    eng.lp.connect(eng.am);
    eng.am.connect(eng.out);
    eng.o1 = ac.createOscillator();
    eng.o1.type = 'sawtooth';
    eng.o2 = ac.createOscillator();
    eng.o2.type = 'square';
    eng.o3 = ac.createOscillator();
    eng.o3.type = 'sine';
    const g1 = ac.createGain(), g2 = ac.createGain(), g3 = ac.createGain();
    g1.gain.value = 0.32;
    g2.gain.value = 0.1;
    g3.gain.value = 0.45;
    eng.o1.connect(g1); g1.connect(eng.lp);
    eng.o2.connect(g2); g2.connect(eng.lp);
    eng.o3.connect(g3); g3.connect(eng.out);
    // chug LFO
    eng.lfo = ac.createOscillator();
    eng.lfo.frequency.value = 9;
    const lg = ac.createGain();
    lg.gain.value = 0.18;
    eng.lfo.connect(lg);
    lg.connect(eng.am.gain);
    // threshing / fan whoosh
    const tn = loopSrc(nb);
    eng.th = ac.createBiquadFilter();
    eng.th.type = 'bandpass';
    eng.th.frequency.value = 850;
    eng.th.Q.value = 0.7;
    eng.thg = ac.createGain();
    eng.thg.gain.value = 0.0;
    tn.connect(eng.th);
    eng.th.connect(eng.thg);
    eng.thg.connect(eng.out);
    // rumble
    const rn = loopSrc(bb);
    const rl = ac.createBiquadFilter();
    rl.type = 'lowpass';
    rl.frequency.value = 160;
    const rg = ac.createGain();
    rg.gain.value = 0.5;
    rn.connect(rl); rl.connect(rg); rg.connect(eng.out);
    eng.o1.start(); eng.o2.start(); eng.o3.start(); eng.lfo.start();

    // ---- wind + rustle ----
    const wn = loopSrc(bb);
    wind.lp = ac.createBiquadFilter();
    wind.lp.type = 'lowpass';
    wind.lp.frequency.value = 500;
    wind.g = ac.createGain();
    wind.g.gain.value = 0;
    wn.connect(wind.lp); wind.lp.connect(wind.g); wind.g.connect(master);
    const rs = loopSrc(nb);
    wind.bp = ac.createBiquadFilter();
    wind.bp.type = 'bandpass';
    wind.bp.frequency.value = 3200;
    wind.bp.Q.value = 0.5;
    wind.rg = ac.createGain();
    wind.rg.gain.value = 0;
    rs.connect(wind.bp); wind.bp.connect(wind.rg); wind.rg.connect(master);

    // ---- grain pouring ----
    const pn = loopSrc(nb);
    pour.bp = ac.createBiquadFilter();
    pour.bp.type = 'bandpass';
    pour.bp.frequency.value = 2200;
    pour.bp.Q.value = 0.6;
    pour.g = ac.createGain();
    pour.g.gain.value = 0;
    pn.connect(pour.bp); pour.bp.connect(pour.g); pour.g.connect(master);

    A.ok = true;
  };

  A.suspend = function (on) {
    if (!ac) return;
    if (on && ac.state === 'running') ac.suspend();
    if (!on && ac.state === 'suspended') ac.resume();
  };

  // level 0..1 (distance), rpm 0..1.3, load 0..1 (threshing), pan -1..1
  A.engine = function (level, rpm, load, pan) {
    if (!A.ok) return;
    const t = ac.currentTime;
    const f0 = 30 + 18 * rpm;
    eng.o1.frequency.setTargetAtTime(f0, t, 0.25);
    eng.o2.frequency.setTargetAtTime(f0 * 2.004, t, 0.25);
    eng.o3.frequency.setTargetAtTime(f0 * 0.5, t, 0.25);
    eng.lfo.frequency.setTargetAtTime(6 + 5 * rpm, t, 0.3);
    eng.lp.frequency.setTargetAtTime(220 + 260 * rpm, t, 0.3);
    eng.thg.gain.setTargetAtTime(0.22 * load, t, 0.4);
    eng.th.frequency.setTargetAtTime(700 + 400 * rpm, t, 0.4);
    eng.out.gain.setTargetAtTime(0.55 * level, t, 0.3);
    eng.pan.pan.setTargetAtTime(F.clamp(pan, -0.8, 0.8), t, 0.3);
  };
  A.wind = function (amt, rustle) {
    if (!A.ok) return;
    const t = ac.currentTime;
    wind.g.gain.setTargetAtTime(0.16 * amt, t, 0.6);
    wind.lp.frequency.setTargetAtTime(300 + 400 * amt, t, 0.8);
    wind.rg.gain.setTargetAtTime(0.03 * rustle, t, 0.5);
  };
  A.pour = function (amt) {
    if (!A.ok) return;
    pour.g.gain.setTargetAtTime(0.09 * amt, ac.currentTime, 0.2);
  };

  A.horn = function () {
    if (!A.ok) return;
    const t = ac.currentTime + 0.02;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1600;
    const g = ac.createGain();
    g.gain.value = 0;
    lp.connect(g);
    g.connect(master);
    const o1 = ac.createOscillator(), o2 = ac.createOscillator();
    o1.type = 'square'; o2.type = 'square';
    o1.frequency.value = 330; o2.frequency.value = 415;
    o1.connect(lp); o2.connect(lp);
    const env = (t0, d) => {
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.11, t0 + 0.02);
      g.gain.setValueAtTime(0.11, t0 + d - 0.04);
      g.gain.linearRampToValueAtTime(0, t0 + d);
    };
    env(t, 0.2);
    env(t + 0.3, 0.38);
    o1.start(t); o2.start(t);
    o1.stop(t + 0.75); o2.stop(t + 0.75);
  };

  A.lark = function (pan, vol) {
    if (!A.ok) return;
    const p = panner();
    p.pan.value = F.clamp(pan || 0, -0.9, 0.9);
    const g = ac.createGain();
    g.gain.value = 0.05 * (vol === undefined ? 1 : vol);
    g.connect(p);
    p.connect(master);
    let t = ac.currentTime + 0.05;
    const n = 14 + ((Math.random() * 12) | 0);
    for (let i = 0; i < n; i++) {
      const o = ac.createOscillator();
      o.type = 'sine';
      const e = ac.createGain();
      e.gain.value = 0;
      o.connect(e);
      e.connect(g);
      const f1 = 2400 + Math.random() * 2600;
      const f2 = f1 * (0.75 + Math.random() * 0.6);
      const d = 0.035 + Math.random() * 0.07;
      o.frequency.setValueAtTime(f1, t);
      o.frequency.exponentialRampToValueAtTime(f2, t + d);
      e.gain.setValueAtTime(0, t);
      e.gain.linearRampToValueAtTime(1, t + 0.008);
      e.gain.linearRampToValueAtTime(0, t + d);
      o.start(t);
      o.stop(t + d + 0.02);
      t += d + 0.015 + Math.random() * 0.06;
    }
  };

  // little bird "chirp" for swallows
  A.chirp = function (pan) {
    if (!A.ok) return;
    const t = ac.currentTime + 0.01;
    const o = ac.createOscillator();
    const e = ac.createGain();
    const p = panner();
    p.pan.value = F.clamp(pan || 0, -0.9, 0.9);
    o.type = 'sine';
    o.frequency.setValueAtTime(3800, t);
    o.frequency.exponentialRampToValueAtTime(2600, t + 0.07);
    e.gain.setValueAtTime(0, t);
    e.gain.linearRampToValueAtTime(0.025, t + 0.01);
    e.gain.linearRampToValueAtTime(0, t + 0.08);
    o.connect(e); e.connect(p); p.connect(master);
    o.start(t);
    o.stop(t + 0.1);
  };

  // soft evening chime (end)
  A.chime = function () {
    if (!A.ok) return;
    const t0 = ac.currentTime + 0.05;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      const o = ac.createOscillator();
      const e = ac.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      const t = t0 + i * 0.32;
      e.gain.setValueAtTime(0, t);
      e.gain.linearRampToValueAtTime(0.035, t + 0.02);
      e.gain.exponentialRampToValueAtTime(0.0005, t + 2.2);
      o.connect(e); e.connect(master);
      o.start(t);
      o.stop(t + 2.3);
    });
  };

  // ---------------- small sound effects (all soft, short, never harsh) ----------------
  let nbuf = null;
  function noise() {
    if (!nbuf) nbuf = noiseBuffer(1.2);
    const s = ac.createBufferSource();
    s.buffer = nbuf;
    return s;
  }
  function tone(type, f0, f1, t0, d, vol, dest) {
    const o = ac.createOscillator();
    const e = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t0 + d);
    e.gain.setValueAtTime(0, t0);
    e.gain.linearRampToValueAtTime(vol, t0 + Math.min(0.015, d * 0.2));
    e.gain.exponentialRampToValueAtTime(0.0004, t0 + d);
    o.connect(e);
    e.connect(dest || master);
    o.start(t0);
    o.stop(t0 + d + 0.03);
  }
  function burst(f, q, t0, d, vol, type) {
    const n = noise();
    const bp = ac.createBiquadFilter();
    bp.type = type || 'bandpass';
    bp.frequency.value = f;
    bp.Q.value = q;
    const e = ac.createGain();
    e.gain.setValueAtTime(0, t0);
    e.gain.linearRampToValueAtTime(vol, t0 + 0.01);
    e.gain.exponentialRampToValueAtTime(0.0004, t0 + d);
    n.connect(bp);
    bp.connect(e);
    e.connect(master);
    n.start(t0, Math.random() * 0.5);
    n.stop(t0 + d + 0.05);
  }
  const T0 = () => ac.currentTime + 0.01;
  // a stone gets into the header: a dull "gakon"
  A.clunk = function () {
    if (!A.ok) return;
    const t = T0();
    tone('sine', 150, 70, t, 0.35, 0.22);
    tone('triangle', 420, 300, t + 0.02, 0.18, 0.06);
    burst(700, 1.2, t, 0.25, 0.08);
  };
  // tapping on the stuck stone: woody "kon" (pitch rises with each tap)
  A.knock = function (i) {
    if (!A.ok) return;
    const t = T0();
    const f = 520 * Math.pow(1.12, i || 0);
    tone('sine', f, f * 0.92, t, 0.12, 0.12);
    tone('triangle', f * 2.01, f * 1.9, t, 0.06, 0.03);
  };
  // something pops out / hops away: "pon"
  A.pop = function (hi) {
    if (!A.ok) return;
    const t = T0();
    tone('sine', hi ? 500 : 330, hi ? 1100 : 760, t, 0.16, 0.12);
  };
  // engine refuses: soft "pusun"
  A.cough = function () {
    if (!A.ok) return;
    const t = T0();
    burst(260, 0.8, t, 0.22, 0.16, 'lowpass');
    tone('sine', 90, 55, t, 0.3, 0.12);
    burst(200, 0.8, t + 0.28, 0.15, 0.08, 'lowpass');
  };
  // engine starts: "burun!"
  A.restart = function () {
    if (!A.ok) return;
    const t = T0();
    for (let i = 0; i < 3; i++) tone('sawtooth', 40 + i * 6, 50 + i * 8, t + i * 0.13, 0.12, 0.05);
    tone('sawtooth', 45, 95, t + 0.4, 0.5, 0.06);
  };
  // hydraulics: header up / down
  A.hydraulic = function (up) {
    if (!A.ok) return;
    const t = T0();
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    lp.connect(master);
    tone('sawtooth', up ? 180 : 260, up ? 260 : 170, t, 0.55, 0.035, lp);
  };
  // straw rustle
  A.rustle = function (k) {
    if (!A.ok) return;
    const t = T0();
    burst(3000 + (k || 0) * 300, 0.7, t, 0.18, 0.09, 'highpass');
    tone('sine', 300 + (k || 0) * 60, 420 + (k || 0) * 60, t, 0.1, 0.04);
  };
  // a straw tower slumps over: soft "dosa"
  A.topple = function () {
    if (!A.ok) return;
    const t = T0();
    burst(1800, 0.6, t, 0.5, 0.12, 'bandpass');
    tone('sine', 160, 90, t + 0.15, 0.3, 0.1);
  };
  // collected (grains, ears): little rising "poko"
  A.collect = function (i) {
    if (!A.ok) return;
    const t = T0();
    const f = 660 * Math.pow(1.06, Math.min(12, i || 0));
    tone('sine', f, f * 1.5, t, 0.09, 0.07);
  };
  // stars for a finished row: one note per star
  A.stars = function (n) {
    if (!A.ok) return;
    const t = T0();
    const notes = [659.25, 783.99, 1046.5];
    for (let i = 0; i < n; i++) {
      tone('sine', notes[i], notes[i], t + i * 0.16, 0.6, 0.06);
      tone('sine', notes[i] * 2, notes[i] * 2, t + i * 0.16, 0.25, 0.015);
    }
  };
  // short horn note for every tap on the cab
  A.hornBlip = function (i) {
    if (!A.ok) return;
    const t = T0();
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1500;
    lp.connect(master);
    const f = [330, 370, 415, 494, 554][Math.min(4, i || 0)];
    tone('square', f, f, t, 0.18, 0.05, lp);
    tone('square', f * 1.26, f * 1.26, t, 0.18, 0.035, lp);
  };
  // the horn plays a little tune
  A.melody = function () {
    if (!A.ok) return;
    const t = T0();
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1600;
    lp.connect(master);
    const seq = [[392, 0.14], [392, 0.14], [440, 0.14], [494, 0.14], [587, 0.4], [494, 0.18], [587, 0.5]];
    let tt = t + 0.1;
    for (const [f, d] of seq) {
      tone('square', f, f, tt, d, 0.045, lp);
      tone('square', f * 1.5, f * 1.5, tt, d, 0.02, lp);
      tt += d + 0.04;
    }
  };
  // tractor answers: high "pip-pip"
  A.tractorHorn = function () {
    if (!A.ok) return;
    const t = T0() + 0.25;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2200;
    lp.connect(master);
    tone('square', 620, 620, t, 0.12, 0.04, lp);
    tone('square', 620, 620, t + 0.18, 0.16, 0.04, lp);
  };
  // spilt grain hiss (one shot)
  A.spill = function () {
    if (!A.ok) return;
    burst(2600, 0.6, T0(), 0.4, 0.05);
  };
  // gentle fireworks: low soft thump + glittery tail (quiet)
  A.firework = function (pan) {
    if (!A.ok) return;
    const t = T0();
    const p = panner();
    p.pan.value = F.clamp(pan || 0, -0.8, 0.8);
    p.connect(master);
    tone('sine', 110, 60, t, 0.4, 0.07, p);
    for (let i = 0; i < 6; i++) tone('sine', 1800 + Math.random() * 1600, 1500, t + 0.15 + i * 0.07 + Math.random() * 0.05, 0.08, 0.012, p);
  };
  // little "hooray" chime for a new discovery
  A.sparkle = function () {
    if (!A.ok) return;
    const t = T0();
    [1046.5, 1318.5, 1568].forEach((f, i) => tone('sine', f, f, t + i * 0.07, 0.35, 0.03));
  };
  // something gets munched by the header (a straw heap): "mogu mogu"
  A.munch = function () {
    if (!A.ok) return;
    const t = T0();
    for (let i = 0; i < 4; i++) {
      burst(900 + i * 100, 1.5, t + i * 0.12, 0.1, 0.08);
      tone('sine', 200 + (i % 2) * 40, 150, t + i * 0.12, 0.1, 0.05);
    }
  };
})();
