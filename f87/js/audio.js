'use strict';
// f87 — 効果音（WebAudio で合成。外部ファイルなし）
(function () {
  const F = window.F87;
  let ac = null,
    master = null,
    noiseBuf = null,
    motor = null,
    ambient = null;

  function init() {
    if (ac) {
      if (ac.state !== 'running') ac.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      ac = new AC();
    } catch (e) {
      ac = null;
      return;
    }
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    master = ac.createGain();
    master.gain.value = 0.85;
    master.connect(comp);
    comp.connect(ac.destination);
    const len = ac.sampleRate * 2;
    noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // iOS のロック解除用の無音
    const b = ac.createBuffer(1, 1, 22050);
    const s = ac.createBufferSource();
    s.buffer = b;
    s.connect(master);
    s.start(0);
    if (ac.state !== 'running') ac.resume();
    startAmbient();
  }

  const now = () => ac.currentTime;
  function noise(t0, dur, type, freq, q, gainPeak, attack, decay, dest) {
    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const f = ac.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gainPeak, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
    src.connect(f);
    f.connect(g);
    g.connect(dest || master);
    src.start(t0, Math.random() * 1.5);
    src.stop(t0 + attack + decay + 0.05);
    return { src, f, g };
  }
  function tone(t0, type, f0, f1, gainPeak, attack, decay, dest) {
    const o = ac.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t0 + attack + decay);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gainPeak, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
    o.connect(g);
    g.connect(dest || master);
    o.start(t0);
    o.stop(t0 + attack + decay + 0.05);
    return o;
  }

  function startAmbient() {
    // 店舗裏の空調のかすかな音
    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const f = ac.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 380;
    const g = ac.createGain();
    g.gain.value = 0.018;
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start();
    ambient = { src, g };
  }

  const A = (F.audio = {
    init,
    ok: () => !!ac && ac.state === 'running',
    suspend() {
      if (ac && ac.state === 'running') ac.suspend();
    },
    resume() {
      if (ac && ac.state !== 'running') ac.resume();
    },
    // 段ボールの「ボスッ」
    thud(v) {
      if (!A.ok()) return;
      v = F.clamp(v === undefined ? 1 : v, 0.05, 1.4);
      const t = now();
      noise(t, 0.2, 'lowpass', 520 + Math.random() * 200, 0.8, 0.5 * v, 0.004, 0.16);
      noise(t, 0.1, 'bandpass', 1500 + Math.random() * 900, 1.2, 0.12 * v, 0.002, 0.05);
      tone(t, 'sine', 110 + Math.random() * 30, 55, 0.35 * v, 0.004, 0.14);
    },
    tap() {
      if (!A.ok()) return;
      const t = now();
      noise(t, 0.08, 'bandpass', 900, 1.5, 0.12, 0.002, 0.06);
      tone(t, 'sine', 180, 120, 0.12, 0.003, 0.08);
    },
    pop() {
      if (!A.ok()) return;
      const t = now();
      tone(t, 'triangle', 420, 820, 0.08, 0.004, 0.08);
      noise(t, 0.1, 'bandpass', 2200, 2, 0.05, 0.002, 0.05);
    },
    whoosh() {
      if (!A.ok()) return;
      const t = now();
      const n = noise(t, 0.4, 'bandpass', 500, 1.2, 0.09, 0.12, 0.26);
      n.f.frequency.setValueAtTime(450, t);
      n.f.frequency.exponentialRampToValueAtTime(1600, t + 0.35);
    },
    // 金属の「ガシャン」
    clank(v) {
      if (!A.ok()) return;
      v = v || 1;
      const t = now();
      noise(t, 0.1, 'highpass', 1800, 0.7, 0.25 * v, 0.001, 0.07);
      for (const [f, a, d] of [
        [233, 0.18, 0.5],
        [611, 0.1, 0.35],
        [1187, 0.06, 0.25],
        [1980, 0.04, 0.18],
      ])
        tone(t, 'sine', f, f * 0.99, a * v, 0.002, d);
      tone(t, 'sine', 80, 50, 0.3 * v, 0.003, 0.18);
    },
    slide(dur) {
      if (!A.ok()) return;
      const t = now();
      const n = noise(t, dur, 'bandpass', 700, 2.5, 0.07, 0.05, dur);
      n.f.frequency.setValueAtTime(600, t);
      n.f.frequency.linearRampToValueAtTime(950, t + dur);
    },
    creak() {
      if (!A.ok()) return;
      const t = now();
      const o = ac.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(140, t);
      o.frequency.linearRampToValueAtTime(95, t + 0.5);
      const f = ac.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 900;
      f.Q.value = 6;
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.05, t + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
      o.connect(f);
      f.connect(g);
      g.connect(master);
      o.start(t);
      o.stop(t + 0.6);
    },
    // 油圧モーター
    motorOn() {
      if (!A.ok() || motor) return;
      const t = now();
      const out = ac.createGain();
      out.gain.setValueAtTime(0.0001, t);
      out.gain.exponentialRampToValueAtTime(0.22, t + 0.35);
      out.connect(master);
      const o1 = ac.createOscillator();
      o1.type = 'sawtooth';
      o1.frequency.setValueAtTime(30, t);
      o1.frequency.exponentialRampToValueAtTime(49, t + 0.4);
      const lp = ac.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 320;
      o1.connect(lp);
      lp.connect(out);
      const o2 = ac.createOscillator();
      o2.type = 'sine';
      o2.frequency.setValueAtTime(400, t);
      o2.frequency.exponentialRampToValueAtTime(820, t + 0.4);
      const g2 = ac.createGain();
      g2.gain.value = 0.12;
      o2.connect(g2);
      g2.connect(out);
      const src = ac.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      const bp = ac.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 420;
      bp.Q.value = 0.8;
      const g3 = ac.createGain();
      g3.gain.value = 0.5;
      src.connect(bp);
      bp.connect(g3);
      g3.connect(out);
      o1.start(t);
      o2.start(t);
      src.start(t);
      motor = { out, o1, o2, src, lp };
    },
    motorLoad(k) {
      if (!motor) return;
      const t = now();
      motor.o1.frequency.setTargetAtTime(49 - 9 * k, t, 0.08);
      motor.o2.frequency.setTargetAtTime(820 - 180 * k, t, 0.08);
      motor.lp.frequency.setTargetAtTime(320 + 260 * k, t, 0.1);
    },
    motorOff() {
      if (!motor) return;
      const t = now();
      const m = motor;
      motor = null;
      m.out.gain.cancelScheduledValues(t);
      m.out.gain.setValueAtTime(m.out.gain.value, t);
      m.out.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
      m.o1.frequency.exponentialRampToValueAtTime(20, t + 0.45);
      m.o2.frequency.exponentialRampToValueAtTime(250, t + 0.45);
      m.o1.stop(t + 0.5);
      m.o2.stop(t + 0.5);
      m.src.stop(t + 0.5);
    },
    // 潰れる音（バリバリ）
    crunch(v) {
      if (!A.ok()) return;
      const t = now();
      const n = 1 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) {
        const tt = t + Math.random() * 0.05;
        noise(tt, 0.05, 'bandpass', 700 + Math.random() * 2800, 1.5 + Math.random() * 3, (0.06 + Math.random() * 0.18) * v, 0.001, 0.015 + Math.random() * 0.04);
      }
      if (Math.random() < 0.3) tone(t, 'triangle', 70 + Math.random() * 60, 45, 0.18 * v, 0.004, 0.1);
    },
    hiss() {
      if (!A.ok()) return;
      const t = now();
      noise(t, 0.8, 'highpass', 3500, 0.7, 0.07, 0.03, 0.7);
    },
    zip() {
      if (!A.ok()) return;
      const t = now();
      const src = ac.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      const f = ac.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.setValueAtTime(1800, t);
      f.frequency.exponentialRampToValueAtTime(3600, t + 0.25);
      f.Q.value = 3;
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      const am = ac.createGain();
      const lfo = ac.createOscillator();
      lfo.type = 'square';
      lfo.frequency.value = 55;
      const lg = ac.createGain();
      lg.gain.value = 0.5;
      am.gain.value = 0.5;
      lfo.connect(lg);
      lg.connect(am.gain);
      src.connect(f);
      f.connect(am);
      am.connect(g);
      g.connect(master);
      src.start(t);
      lfo.start(t);
      src.stop(t + 0.32);
      lfo.stop(t + 0.32);
      noise(t + 0.28, 0.05, 'highpass', 3000, 1, 0.12, 0.001, 0.03);
    },
    heavy(v) {
      if (!A.ok()) return;
      v = v || 1;
      const t = now();
      tone(t, 'sine', 75, 38, 0.6 * v, 0.004, 0.35);
      noise(t, 0.3, 'lowpass', 300, 0.8, 0.5 * v, 0.003, 0.25);
      noise(t, 0.1, 'bandpass', 1200, 1, 0.08 * v, 0.002, 0.06);
    },
    chime(i) {
      if (!A.ok()) return;
      const notes = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.7, 1318.5];
      const f = notes[i % notes.length];
      const t = now();
      tone(t, 'sine', f, f, 0.1, 0.01, 1.4);
      tone(t, 'sine', f * 2.01, f * 2.01, 0.03, 0.005, 0.7);
      tone(t, 'triangle', f * 0.5, f * 0.5, 0.03, 0.02, 1.0);
    },
    fanfare() {
      if (!A.ok()) return;
      const t = now();
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
        tone(t + i * 0.16, 'sine', f, f, 0.08, 0.01, 1.6);
        tone(t + i * 0.16, 'sine', f * 2, f * 2, 0.02, 0.01, 0.8);
      });
    },
    rattle(dur) {
      if (!A.ok()) return;
      const t = now();
      const src = ac.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      const f = ac.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 650;
      f.Q.value = 1.2;
      const am = ac.createGain();
      am.gain.value = 0.5;
      const lfo = ac.createOscillator();
      lfo.frequency.value = 16;
      const lg = ac.createGain();
      lg.gain.value = 0.5;
      lfo.connect(lg);
      lg.connect(am.gain);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.09, t + 0.15);
      g.gain.setValueAtTime(0.09, t + dur - 0.2);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f);
      f.connect(am);
      am.connect(g);
      g.connect(master);
      src.start(t);
      lfo.start(t);
      src.stop(t + dur + 0.05);
      lfo.stop(t + dur + 0.05);
    },
    rumble(dur) {
      if (!A.ok()) return;
      const t = now();
      const n = noise(t, dur, 'lowpass', 160, 0.7, 0.18, 0.2, dur);
      return n;
    },
    // ---- ここから分岐用の音（どれもやさしい音量・音色） ----
    // 「ぶっぶー」（低くやわらかい二音）
    buzz() {
      if (!A.ok()) return;
      const t = now();
      for (const [dt, f] of [
        [0, 262],
        [0.22, 220],
      ]) {
        const o = tone(t + dt, 'triangle', f, f, 0.07, 0.02, 0.18);
        void o;
      }
    },
    // 「ぽよーん」
    boing(v) {
      if (!A.ok()) return;
      v = v || 1;
      const t = now();
      const o = ac.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(160, t);
      o.frequency.exponentialRampToValueAtTime(520, t + 0.12);
      o.frequency.exponentialRampToValueAtTime(240, t + 0.45);
      const lfo = ac.createOscillator();
      lfo.frequency.value = 14;
      const lg = ac.createGain();
      lg.gain.value = 18;
      lfo.connect(lg);
      lg.connect(o.frequency);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.16 * v, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      o.connect(g);
      g.connect(master);
      o.start(t);
      lfo.start(t);
      o.stop(t + 0.55);
      lfo.stop(t + 0.55);
    },
    // おもちゃの「きゅっ」
    squeak() {
      if (!A.ok()) return;
      const t = now();
      const o = tone(t, 'sine', 900, 900, 0.06, 0.01, 0.12);
      o.frequency.linearRampToValueAtTime(1500, t + 0.06);
      o.frequency.linearRampToValueAtTime(1100, t + 0.13);
    },
    // 「ぽん」
    pon(f) {
      if (!A.ok()) return;
      const t = now();
      f = f || 620;
      tone(t, 'sine', f, f * 0.55, 0.12, 0.004, 0.12);
      noise(t, 0.05, 'bandpass', 2400, 2, 0.03, 0.002, 0.03);
    },
    // 湯気「しゅー」
    steam(dur) {
      if (!A.ok()) return;
      const t = now();
      noise(t, dur, 'highpass', 2600, 0.6, 0.05, 0.08, dur);
    },
    // あおいで「ふーっ」
    fan() {
      if (!A.ok()) return;
      const t = now();
      const n = noise(t, 0.4, 'bandpass', 900, 0.8, 0.08, 0.05, 0.32);
      n.f.frequency.setValueAtTime(1200, t);
      n.f.frequency.exponentialRampToValueAtTime(400, t + 0.35);
    },
    // 電源が落ちる「ひゅーん」
    powerDown() {
      if (!A.ok()) return;
      const t = now();
      tone(t, 'sine', 640, 110, 0.07, 0.02, 0.8);
    },
    // 電源が入る「ぴろりん」
    powerUp() {
      if (!A.ok()) return;
      const t = now();
      [523.25, 659.25, 783.99].forEach((f, i) => tone(t + i * 0.08, 'sine', f, f, 0.07, 0.01, 0.3));
    },
    // 金属をたたく「コンコン」
    knock() {
      if (!A.ok()) return;
      const t = now();
      for (const dt of [0, 0.13]) {
        tone(t + dt, 'sine', 420, 380, 0.1, 0.002, 0.12);
        tone(t + dt, 'sine', 1130, 1100, 0.03, 0.002, 0.08);
        noise(t + dt, 0.04, 'bandpass', 2000, 2, 0.04, 0.001, 0.03);
      }
    },
    // バンドがすべる「ぴよーん」
    spring() {
      if (!A.ok()) return;
      const t = now();
      const o = ac.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(380, t);
      o.frequency.exponentialRampToValueAtTime(950, t + 0.15);
      o.frequency.exponentialRampToValueAtTime(500, t + 0.4);
      const lfo = ac.createOscillator();
      lfo.frequency.value = 22;
      const lg = ac.createGain();
      lg.gain.value = 40;
      lfo.connect(lg);
      lg.connect(o.frequency);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.07, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
      o.connect(g);
      g.connect(master);
      o.start(t);
      lfo.start(t);
      o.stop(t + 0.45);
      lfo.stop(t + 0.45);
    },
    // ボルトがはまる「カチッ」
    click() {
      if (!A.ok()) return;
      const t = now();
      noise(t, 0.04, 'highpass', 3000, 1, 0.12, 0.001, 0.025);
      tone(t, 'sine', 2600, 2500, 0.04, 0.001, 0.06);
    },
    // 大成功「きらりん」
    sparkle() {
      if (!A.ok()) return;
      const t = now();
      [1318.5, 1568, 2093, 2637].forEach((f, i) => {
        tone(t + i * 0.07, 'sine', f, f, 0.05, 0.005, 0.5);
      });
    },
    // 「ぽふっ」
    poof() {
      if (!A.ok()) return;
      const t = now();
      noise(t, 0.3, 'lowpass', 420, 0.7, 0.25, 0.01, 0.22);
      tone(t, 'sine', 160, 90, 0.12, 0.005, 0.18);
    },
    // 空振り「スカッ」
    whiff() {
      if (!A.ok()) return;
      const t = now();
      const n = noise(t, 0.25, 'bandpass', 500, 1.5, 0.12, 0.01, 0.18);
      n.f.frequency.setValueAtTime(400, t);
      n.f.frequency.exponentialRampToValueAtTime(2400, t + 0.18);
    },
    // 「ばさばさ」
    rustle(k) {
      if (!A.ok()) return;
      const t = now();
      const n = Math.round(4 + (k || 1) * 4);
      for (let i = 0; i < n; i++) noise(t + i * 0.07 + Math.random() * 0.04, 0.1, 'bandpass', 1200 + Math.random() * 1400, 1.2, 0.09, 0.005, 0.07);
    },
    // シールを貼る「ぺたっ」
    stamp() {
      if (!A.ok()) return;
      const t = now();
      noise(t, 0.08, 'lowpass', 900, 0.8, 0.18, 0.003, 0.06);
      tone(t + 0.02, 'sine', 1046.5, 1046.5, 0.06, 0.005, 0.35);
      tone(t + 0.1, 'sine', 1568, 1568, 0.05, 0.005, 0.4);
    },
    // 風船が「きゅきゅっ」
    stretch() {
      if (!A.ok()) return;
      const t = now();
      for (let i = 0; i < 3; i++) {
        const tt = t + i * 0.12;
        const o = tone(tt, 'square', 700 + i * 140, 900 + i * 160, 0.018, 0.01, 0.09);
        void o;
      }
    },
    // 圧力計がくるくる「ぴゅるる」
    needle() {
      if (!A.ok()) return;
      const t = now();
      const o = tone(t, 'sine', 500, 1600, 0.05, 0.01, 0.5);
      void o;
    },
    // ゴムのようにぷるぷる
    jelly() {
      if (!A.ok()) return;
      const t = now();
      const o = ac.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(220, t);
      const lfo = ac.createOscillator();
      lfo.frequency.setValueAtTime(9, t);
      lfo.frequency.linearRampToValueAtTime(4, t + 0.8);
      const lg = ac.createGain();
      lg.gain.value = 60;
      lfo.connect(lg);
      lg.connect(o.frequency);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.09, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
      o.connect(g);
      g.connect(master);
      o.start(t);
      lfo.start(t);
      o.stop(t + 0.95);
      lfo.stop(t + 0.95);
    },
  });
})();
