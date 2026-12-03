'use strict';
/* f71 回転舞台 — 効果音と音楽（WebAudio で合成。外部ファイルなし） */
window.SND = (function () {
  let ac = null, master = null, noiseBuf = null, rumble = null, boxTimer = 0, boxOn = false;
  function init() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { ac = new AC(); } catch (e) { ac = null; return; }
    master = ac.createGain(); master.gain.value = 0.6;
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 4;
    master.connect(comp); comp.connect(ac.destination);
    const len = ac.sampleRate * 2;
    noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // iOS の解錠用に無音を鳴らす
    const b = ac.createBuffer(1, 1, 22050), s = ac.createBufferSource();
    s.buffer = b; s.connect(ac.destination); s.start(0);
    if (ac.state === 'suspended') ac.resume();
  }
  const ok = () => ac && ac.state === 'running';
  function env(param, t, a, peak, hold, rel) {
    param.cancelScheduledValues(t);
    param.setValueAtTime(0.0001, t);
    param.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    param.setValueAtTime(Math.max(0.0002, peak), t + a + hold);
    param.exponentialRampToValueAtTime(0.0001, t + a + hold + rel);
  }
  function tone(f, t, o) {
    o = o || {};
    const osc = ac.createOscillator(), g = ac.createGain();
    osc.type = o.type || 'sine'; osc.frequency.setValueAtTime(f, t);
    if (o.glide) osc.frequency.exponentialRampToValueAtTime(o.glide, t + (o.gt || 0.2));
    if (o.detune) osc.detune.value = o.detune;
    env(g.gain, t, o.a || 0.005, o.v || 0.2, o.h || 0, o.r || 0.4);
    let node = osc;
    if (o.lp) { const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.setValueAtTime(o.lp, t); if (o.lpTo) fl.frequency.exponentialRampToValueAtTime(o.lpTo, t + (o.lpT || 0.3)); fl.Q.value = o.q || 0.7; node.connect(fl); node = fl; }
    node.connect(g); g.connect(o.dest || master);
    osc.start(t); osc.stop(t + (o.a || 0.005) + (o.h || 0) + (o.r || 0.4) + 0.05);
  }
  function noise(t, o) {
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = noiseBuf; s.loop = true;
    f.type = o.type || 'bandpass'; f.frequency.value = o.f || 1000; f.Q.value = o.q || 1;
    env(g.gain, t, o.a || 0.003, o.v || 0.2, o.h || 0, o.r || 0.1);
    s.connect(f); f.connect(g); g.connect(o.dest || master);
    s.start(t, Math.random()); s.stop(t + (o.a || 0.003) + (o.h || 0) + (o.r || 0.1) + 0.05);
  }
  function bell(f, t, v) {
    tone(f, t, { v: v, r: 1.6, a: 0.004 });
    tone(f * 2.76, t, { v: v * 0.35, r: 0.6, a: 0.003 });
    tone(f * 5.4, t, { v: v * 0.12, r: 0.25, a: 0.002 });
  }
  // 拍子木（チョン、チョン）
  function clap() {
    if (!ok()) return;
    const t = ac.currentTime + 0.02;
    for (const dt of [0, 0.42]) {
      noise(t + dt, { f: 2300, q: 6, v: 0.9, r: 0.06 });
      tone(1650, t + dt, { v: 0.35, r: 0.09, type: 'triangle' });
      tone(2470, t + dt, { v: 0.18, r: 0.05 });
    }
  }
  // 回り舞台のゴロゴロ
  function rumbleStart() {
    if (!ok() || rumble) return;
    const t = ac.currentTime;
    const s = ac.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 110; f.Q.value = 0.8;
    const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 2.5);
    const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = 2.2; lg.gain.value = 0.12;
    lfo.connect(lg); lg.connect(g.gain);
    s.connect(f); f.connect(g); g.connect(master); s.start(t); lfo.start(t);
    rumble = { s: s, g: g, lfo: lfo };
    // ゆっくり高まる和音（弦のパッド風）
    const notes = [196, 246.9, 293.7, 392, 493.9];
    notes.forEach((n, i) => {
      tone(n, t + 1 + i * 2.2, { type: 'sawtooth', v: 0.045, a: 2.5, h: 9 - i * 1.5, r: 2.5, lp: 600, lpTo: 1400, lpT: 8, detune: (i % 2 ? 6 : -6) });
    });
    // ハープのつま弾き
    const sc = [392, 440, 493.9, 587.3, 659.3, 784, 880, 987.8];
    for (let i = 0; i < 20; i++) tone(sc[i % 8] * (i >= 8 ? 1 : 1), t + 1.5 + i * 0.62, { type: 'triangle', v: 0.06, r: 0.9 });
  }
  function rumbleStop() {
    if (!rumble || !ac) return;
    const t = ac.currentTime, r = rumble; rumble = null;
    r.g.gain.cancelScheduledValues(t); r.g.gain.setValueAtTime(r.g.gain.value, t); r.g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
    r.s.stop(t + 1.3); r.lfo.stop(t + 1.3);
    noise(t, { type: 'lowpass', f: 160, q: 1, v: 0.5, r: 0.5 });
  }
  // スポットライト点灯の「ガシャン」
  function clunk() {
    if (!ok()) return;
    const t = ac.currentTime + 0.01;
    tone(90, t, { glide: 40, gt: 0.25, v: 0.6, r: 0.35 });
    noise(t, { type: 'highpass', f: 3000, q: 0.7, v: 0.35, r: 0.05 });
    noise(t + 0.02, { f: 700, q: 3, v: 0.25, r: 0.12 });
  }
  // ファンファーレ
  function fanfare() {
    if (!ok()) return;
    const t = ac.currentTime + 0.05;
    const chord = [261.6, 329.6, 392, 523.3];
    chord.forEach((n, i) => {
      for (const d of [-7, 7]) tone(n, t, { type: 'sawtooth', v: 0.06, a: 0.12, h: 1.6, r: 1.8, lp: 500, lpTo: 2600, lpT: 0.5, detune: d });
    });
    [523.3, 659.3, 784, 1046.5].forEach((n, i) => tone(n, t + 0.6 + i * 0.16, { type: 'sawtooth', v: 0.05, a: 0.04, h: 0.25, r: 0.9, lp: 1800 }));
    const gl = [523.3, 587.3, 659.3, 784, 880, 1046.5, 1174.7, 1318.5, 1568, 1760, 2093];
    gl.forEach((n, i) => tone(n, t + 0.1 + i * 0.05, { type: 'triangle', v: 0.07, r: 1.2 }));
    [1568, 2093, 2637].forEach((n, i) => bell(n, t + 1.4 + i * 0.25, 0.08));
  }
  // ティンパニのロール（宮殿が来る直前の高まり）
  function roll(dur) {
    if (!ok()) return;
    const t = ac.currentTime + 0.02;
    const s = ac.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 140; f.Q.value = 1.4;
    const am = ac.createGain(); am.gain.value = 0.5;
    const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = 17; lg.gain.value = 0.5;
    lfo.connect(lg); lg.connect(am.gain);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.7, t + dur); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.35);
    s.connect(f); f.connect(am); am.connect(g); g.connect(master);
    s.start(t); lfo.start(t); s.stop(t + dur + 0.4); lfo.stop(t + dur + 0.4);
    tone(73, t, { type: 'sine', v: 0.12, a: dur, h: 0, r: 0.3 });
  }
  // 拍手（小さな雑音の粒をたくさん）
  function applause(dur) {
    if (!ok()) return;
    const t0 = ac.currentTime + 0.05, n = Math.round(dur * 46);
    for (let i = 0; i < n; i++) {
      const u = Math.random(), t = t0 + u * dur;
      const env = Math.min(1, u * 4) * (1 - u * 0.75);
      noise(t, { type: 'bandpass', f: 900 + Math.random() * 1800, q: 1.2 + Math.random(), v: (0.05 + Math.random() * 0.07) * env, a: 0.002, r: 0.03 + Math.random() * 0.04 });
    }
  }
  const PENTA = [523.3, 587.3, 659.3, 784, 880, 1046.5, 1174.7, 1318.5];
  function chime() {
    if (!ok()) return;
    const t = ac.currentTime + 0.01;
    const n = PENTA[(Math.random() * PENTA.length) | 0];
    bell(n, t, 0.09); bell(n * 1.5, t + 0.09, 0.05);
  }
  function pop() {
    if (!ok()) return;
    const t = ac.currentTime + 0.01;
    tone(880 + Math.random() * 300, t, { type: 'sine', v: 0.08, r: 0.18, glide: 1400, gt: 0.08 });
  }
  function whoosh() {
    if (!ok()) return;
    const t = ac.currentTime + 0.01;
    noise(t, { type: 'bandpass', f: 600, q: 0.6, v: 0.12, a: 0.6, h: 0.6, r: 1.2 });
  }
  // オルゴール（余韻）
  const MEL = [
    [659.3, 1], [784, 1], [880, 2], [784, 1], [659.3, 1], [587.3, 2],
    [523.3, 1], [587.3, 1], [659.3, 1], [784, 1], [659.3, 4],
    [880, 1], [1046.5, 1], [987.8, 2], [880, 1], [784, 1], [659.3, 2],
    [587.3, 1], [659.3, 1], [587.3, 1], [493.9, 1], [523.3, 4]];
  function musicBox(on) {
    boxOn = on;
    if (!on || !ok() || boxTimer) return;
    let i = 0, t = ac.currentTime + 0.3;
    const beat = 0.36;
    const tick = () => {
      if (!boxOn || !ac) { boxTimer = 0; return; }
      while (t < ac.currentTime + 1.0) {
        const [f, d] = MEL[i % MEL.length];
        bell(f * 2, t, 0.045);
        if (i % 4 === 0) tone(f / 2, t, { type: 'triangle', v: 0.04, r: 1.4 });
        t += d * beat; i++;
        if (i % MEL.length === 0) t += beat * 2;
      }
      boxTimer = setTimeout(tick, 300);
    };
    tick();
  }
  function suspend(s) { if (!ac) return; if (s) ac.suspend(); else ac.resume(); }
  return { init, clap, rumbleStart, rumbleStop, clunk, fanfare, chime, pop, whoosh, musicBox, roll, applause, suspend, ready: ok };
})();
