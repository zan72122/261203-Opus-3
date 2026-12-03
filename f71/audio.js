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
  // ---------- 遊びの効果音（どれも穏やかに） ----------
  // 拍子木ひとつ（速さの段で少し高くなる）
  function tick(lv) {
    if (!ok()) return;
    const t = ac.currentTime + 0.01, f = 1500 + (lv || 0) * 110;
    noise(t, { f: f * 1.4, q: 6, v: 0.7, r: 0.05 });
    tone(f, t, { v: 0.3, r: 0.08, type: 'triangle' });
  }
  // 盆の回転音：速さに合わせて連続的に変える
  let spinN = null;
  function spin(w) {
    if (!ok()) return;
    const a = Math.min(1, Math.abs(w) / 1.3), t = ac.currentTime;
    if (a < 0.02) {
      if (spinN && !spinN.off) { spinN.off = true; spinN.g.gain.setTargetAtTime(0.0001, t, 0.25); const n = spinN; setTimeout(() => { try { n.s.stop(); n.lfo.stop(); } catch (e) {} if (spinN === n) spinN = null; }, 1500); }
      return;
    }
    if (!spinN || spinN.off) {
      const s = ac.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
      const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 90; f.Q.value = 0.9;
      const g = ac.createGain(); g.gain.value = 0.0001;
      const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = 2; lg.gain.value = 0.05;
      lfo.connect(lg); lg.connect(g.gain);
      s.connect(f); f.connect(g); g.connect(master); s.start(t); lfo.start(t);
      spinN = { s: s, f: f, g: g, lfo: lfo, off: false };
    }
    spinN.g.gain.setTargetAtTime(0.05 + 0.4 * a, t, 0.15);
    spinN.f.frequency.setTargetAtTime(80 + 160 * a, t, 0.2);
    spinN.lfo.frequency.setTargetAtTime(1.5 + 6 * a, t, 0.2);
  }
  // 回るたびに鳴るハープ（前に回すと上がり、逆に回すと下がる）
  const HARP = [196, 220, 246.9, 293.7, 329.6, 392, 440, 493.9, 587.3, 659.3, 784, 880, 987.8, 1174.7];
  function harp(i, v) {
    if (!ok()) return;
    const n = HARP.length, k = ((i % (n * 2 - 2)) + (n * 2 - 2)) % (n * 2 - 2), j = k < n ? k : n * 2 - 2 - k;
    tone(HARP[j], ac.currentTime + 0.01, { type: 'triangle', v: 0.05 * (v || 1), r: 0.9 });
  }
  function slide() { if (!ok()) return; const t = ac.currentTime + 0.01; noise(t, { type: 'bandpass', f: 500, q: 1.5, v: 0.18, a: 0.05, h: 0.12, r: 0.2 }); tone(300, t, { glide: 180, gt: 0.3, v: 0.06, r: 0.3, type: 'triangle' }); }
  // ころん（木の小道具が倒れる。やわらかい音）
  function thunk(p) {
    if (!ok()) return;
    const t = ac.currentTime + 0.01, f = 180 * (p || 1);
    tone(f, t, { glide: f * 0.6, gt: 0.15, v: 0.35, r: 0.22 });
    noise(t, { f: 900, q: 2, v: 0.12, r: 0.06 });
    tone(f * 2.1, t + 0.18, { glide: f * 1.4, gt: 0.1, v: 0.12, r: 0.15 });
  }
  function boing(i) { if (!ok()) return; const t = ac.currentTime + 0.01, f = 330 * Math.pow(1.19, i || 0); tone(f, t, { glide: f * 1.9, gt: 0.16, v: 0.13, r: 0.28, type: 'sine' }); tone(f * 2, t + 0.02, { v: 0.04, r: 0.2 }); }
  function click() { if (!ok()) return; const t = ac.currentTime + 0.01; noise(t, { type: 'highpass', f: 2500, q: 0.8, v: 0.3, r: 0.03 }); tone(1900, t, { v: 0.12, r: 0.06, type: 'square', lp: 3000 }); }
  function sparkle() { if (!ok()) return; const t = ac.currentTime + 0.01; [1318.5, 1568, 2093, 2637].forEach((n, i) => bell(n, t + i * 0.06, 0.04)); }
  function petals() { if (!ok()) return; const t = ac.currentTime + 0.01; noise(t, { type: 'bandpass', f: 1800, q: 0.7, v: 0.1, a: 0.08, h: 0.1, r: 0.4 }); for (let i = 0; i < 5; i++) tone(1200 + i * 230, t + i * 0.05, { v: 0.03, r: 0.25 }); }
  function petal() { if (!ok()) return; tone(1800 + Math.random() * 900, ac.currentTime + 0.01, { v: 0.035, r: 0.18 }); }
  // ぷしゅー（湯気）とおもちゃの汽笛
  function steam() {
    if (!ok()) return;
    const t = ac.currentTime + 0.01;
    noise(t, { type: 'highpass', f: 2500, q: 0.5, v: 0.12, a: 0.05, h: 0.4, r: 0.8 });
    tone(587, t + 0.1, { v: 0.05, a: 0.08, h: 0.35, r: 0.3, type: 'sine' }); tone(740, t + 0.1, { v: 0.04, a: 0.08, h: 0.35, r: 0.3, type: 'sine' });
  }
  function puff() { if (!ok()) return; const t = ac.currentTime + 0.01; noise(t, { type: 'lowpass', f: 900, q: 0.7, v: 0.22, r: 0.15 }); tone(520, t, { glide: 820, gt: 0.1, v: 0.06, r: 0.12 }); }
  function sputter() { if (!ok()) return; const t = ac.currentTime + 0.01; for (let i = 0; i < 3; i++) noise(t + i * 0.09, { type: 'lowpass', f: 300, q: 1, v: 0.18, r: 0.06 }); tone(150, t, { glide: 80, gt: 0.3, v: 0.08, r: 0.3, type: 'triangle' }); }
  function ding() { if (!ok()) return; const t = ac.currentTime + 0.01; bell(1046.5, t, 0.1); bell(1568, t + 0.15, 0.08); }
  // 背景幕が降りてくる「しゃーっ」→「ぽん」
  function swap() { if (!ok()) return; const t = ac.currentTime + 0.01; noise(t, { type: 'bandpass', f: 1500, q: 0.6, v: 0.12, a: 0.1, h: 0.5, r: 0.2 }); tone(500, t, { glide: 900, gt: 0.7, v: 0.03, h: 0.5, r: 0.2 }); tone(420, t + 0.85, { v: 0.12, r: 0.25, type: 'triangle' }); }
  function bubbles() { if (!ok()) return; const t = ac.currentTime + 0.01; for (let i = 0; i < 4; i++) { const f = 400 + Math.random() * 500; tone(f, t + i * 0.08 + Math.random() * 0.04, { glide: f * 2.2, gt: 0.08, v: 0.06, r: 0.09 }); } }
  function bells() { if (!ok()) return; const t = ac.currentTime + 0.01; for (let i = 0; i < 8; i++) { noise(t + i * 0.11, { type: 'bandpass', f: 5200 + Math.random() * 1500, q: 4, v: 0.1, r: 0.12 }); bell(2637 + (i % 2) * 300, t + i * 0.11, 0.02); } }
  function candy() { if (!ok()) return; const t = ac.currentTime + 0.01; [784, 988, 1175, 1568].forEach((n, i) => tone(n, t + i * 0.07, { type: 'sine', v: 0.06, r: 0.3, glide: n * 1.06, gt: 0.05 })); }
  // 巻き戻し（きゅるるる）
  function rewind() {
    if (!ok()) return;
    const t = ac.currentTime + 0.01;
    for (let i = 0; i < 4; i++) { const f = 1700 - i * 180 + Math.random() * 100; tone(f, t + i * 0.05, { glide: f * 0.55, gt: 0.05, v: 0.04, r: 0.05, type: 'square', lp: 2400 }); }
  }
  function brake() { if (!ok()) return; const t = ac.currentTime + 0.01; const o = { v: 0.05, a: 0.02, h: 0.12, r: 0.12, type: 'sawtooth', lp: 2200 }; tone(1250, t, o); tone(1265, t, o); }
  function dizzy() { if (!ok()) return; const t = ac.currentTime + 0.01; for (let i = 0; i < 6; i++) tone(700 + (i % 2) * 250, t + i * 0.09, { glide: 500 + (i % 2) * 400, gt: 0.09, v: 0.05, r: 0.1, type: 'triangle' }); }
  function squeak() { if (!ok()) return; const t = ac.currentTime + 0.01; tone(2300, t, { glide: 3100, gt: 0.06, v: 0.06, r: 0.08 }); tone(2600, t + 0.11, { glide: 3400, gt: 0.06, v: 0.05, r: 0.08 }); }
  function birds() { if (!ok()) return; const t = ac.currentTime + 0.05; for (let i = 0; i < 7; i++) { const f = 2600 + Math.random() * 900, dt = i * 0.13 + Math.random() * 0.05; tone(f, t + dt, { glide: f * 1.35, gt: 0.05, v: 0.04, r: 0.06 }); } }
  function surprise() { if (!ok()) return; const t = ac.currentTime + 0.01; noise(t, { type: 'bandpass', f: 1200, q: 2, v: 0.2, r: 0.05 }); tone(400, t, { glide: 1200, gt: 0.12, v: 0.12, r: 0.2, type: 'triangle' }); }
  function note(i) { if (!ok()) return; const sc = [523.3, 587.3, 659.3, 784, 880, 1046.5]; bell(sc[Math.max(0, Math.min(5, i))], ac.currentTime + 0.01, 0.07); }
  function lamp(on) { if (!ok()) return; const t = ac.currentTime + 0.01; if (on) tone(880, t, { glide: 1320, gt: 0.06, v: 0.06, r: 0.15 }); else tone(660, t, { glide: 330, gt: 0.1, v: 0.05, r: 0.15 }); }
  function giggle() { if (!ok()) return; const t = ac.currentTime + 0.01, f = 520 + Math.random() * 160; for (let i = 0; i < 4; i++) tone(f * (1 - i * 0.04), t + i * 0.1, { type: 'triangle', v: 0.05, a: 0.01, r: 0.07, lp: 1800 }); }
  function bump() { if (!ok()) return; const t = ac.currentTime + 0.01; tone(110, t, { glide: 60, gt: 0.12, v: 0.25, r: 0.18 }); noise(t, { type: 'lowpass', f: 400, q: 1, v: 0.15, r: 0.08 }); }
  function badge() { if (!ok()) return; const t = ac.currentTime + 0.01; [1046.5, 1318.5, 1568, 2093].forEach((n, i) => bell(n, t + i * 0.08, 0.06)); }
  // 客席のわらい（「は・は・は」の粒）
  function laugh(dur) {
    if (!ok()) return;
    const t0 = ac.currentTime + 0.05, people = 9;
    for (let p = 0; p < people; p++) {
      const st = t0 + Math.random() * (dur || 1.6) * 0.5, n = 3 + (Math.random() * 3 | 0), f = 170 + Math.random() * 200, form = 700 + Math.random() * 500;
      for (let i = 0; i < n; i++) tone(f * (1 - i * 0.03), st + i * 0.14, { type: 'sawtooth', v: 0.035, a: 0.015, r: 0.07, lp: form, q: 3 });
    }
  }
  // おおー（感心の声）
  function ooh() {
    if (!ok()) return;
    const t = ac.currentTime + 0.05;
    for (let i = 0; i < 6; i++) { const f = 160 + Math.random() * 120; tone(f, t + Math.random() * 0.1, { type: 'sawtooth', v: 0.03, a: 0.3, h: 0.5, r: 0.6, glide: f * 1.12, gt: 0.6, lp: 520, q: 2 }); }
  }
  // パラパラ（少しの拍手）／手拍子ひとつ
  function claps(n) {
    if (!ok()) return;
    const t0 = ac.currentTime + 0.05;
    for (let i = 0; i < (n || 6); i++) { const t = t0 + Math.random() * 1.2; noise(t, { type: 'bandpass', f: 1200 + Math.random() * 1200, q: 1.5, v: 0.1, a: 0.002, r: 0.04 }); }
  }
  function handClap() {
    if (!ok()) return;
    const t = ac.currentTime + 0.01;
    for (let i = 0; i < 10; i++) noise(t + Math.random() * 0.03, { type: 'bandpass', f: 1000 + Math.random() * 1500, q: 1.4, v: 0.08, a: 0.002, r: 0.05 });
  }
  function suspend(s) { if (!ac) return; if (s) ac.suspend(); else ac.resume(); }
  return {
    init, clap, rumbleStart, rumbleStop, clunk, fanfare, chime, pop, whoosh, musicBox, roll, applause, suspend, ready: ok,
    tick, spin, harp, slide, thunk, boing, click, sparkle, petals, petal, steam, puff, sputter, ding, swap, bubbles, bells, candy,
    rewind, brake, dizzy, squeak, birds, surprise, note, lamp, giggle, bump, badge, laugh, ooh, claps, handClap
  };
})();
