'use strict';
// 大型洗車機 — 効果音 (WebAudio で合成。外部音源なし)
(function () {
  const A = G.audio = { ctx: null, ok: false, muted: false };
  let master, noiseBuf;
  const loops = {};

  function noise(seconds) {
    const len = Math.floor(A.ctx.sampleRate * seconds);
    const b = A.ctx.createBuffer(1, len, A.ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  function noiseSrc() {
    const s = A.ctx.createBufferSource();
    s.buffer = noiseBuf; s.loop = true;
    s.loopStart = Math.random() * 1.5;
    return s;
  }
  function gainNode(v) { const g = A.ctx.createGain(); g.gain.value = v; return g; }
  function filter(type, f, q) { const n = A.ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; if (q) n.Q.value = q; return n; }

  A.init = function () {
    if (A.ctx) { if (A.ctx.state !== 'running') A.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { A.ctx = new AC(); } catch (e) { return; }
    const c = A.ctx;
    noiseBuf = noise(2);
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    master = gainNode(0.9);
    master.connect(comp); comp.connect(c.destination);

    // 水しぶき (シャワー)
    { const s = noiseSrc(), f = filter('bandpass', 2600, 0.6), f2 = filter('highshelf', 6000), g = gainNode(0);
      f2.gain.value = -6; s.connect(f); f.connect(f2); f2.connect(g); g.connect(master); s.start();
      loops.water = g; }
    // ブラシ (ばさばさ: ノイズ + 振幅変調)
    { const s = noiseSrc(), f = filter('lowpass', 900, 0.8), am = gainNode(0.5), g = gainNode(0);
      const lfo = c.createOscillator(); lfo.frequency.value = 9; const depth = gainNode(0.45);
      lfo.connect(depth); depth.connect(am.gain); lfo.start();
      s.connect(f); f.connect(am); am.connect(g); g.connect(master); s.start();
      loops.brush = g; loops.brushLfo = lfo; }
    // 泡 (しゅわしゅわ)
    { const s = noiseSrc(), f = filter('highpass', 3500, 0.5), am = gainNode(0.5), g = gainNode(0);
      const lfo = c.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 23; const depth = gainNode(0.35);
      lfo.connect(depth); depth.connect(am.gain); lfo.start();
      s.connect(f); f.connect(am); am.connect(g); g.connect(master); s.start();
      loops.fizz = g; }
    // ドライヤー (ごーっ)
    { const s = noiseSrc(), f = filter('lowpass', 1400, 0.5), f2 = filter('highpass', 160), g = gainNode(0);
      s.connect(f); f.connect(f2); f2.connect(g); g.connect(master); s.start();
      loops.dryer = g; }
    // エンジン (ぶるるる)
    { const o1 = c.createOscillator(), o2 = c.createOscillator(), f = filter('lowpass', 220, 1.2), g = gainNode(0);
      o1.type = 'sawtooth'; o2.type = 'square'; o1.frequency.value = 42; o2.frequency.value = 21.3;
      const g2 = gainNode(0.35); o2.connect(g2); g2.connect(f); o1.connect(f); f.connect(g); g.connect(master);
      o1.start(); o2.start();
      loops.engine = g; loops.eng1 = o1; loops.eng2 = o2; loops.engF = f; }
    A.ok = true;
    // iOS の解錠用: 無音を一瞬だけ鳴らす
    try { const b = c.createBuffer(1, 1, 22050), src = c.createBufferSource(); src.buffer = b; src.connect(c.destination); src.start(0); } catch (e) { }
    if (c.state !== 'running') c.resume();
  };

  function setT(param, v, tc) { param.setTargetAtTime(v, A.ctx.currentTime, tc || 0.08); }

  // 毎フレーム: 各ループ音の音量
  A.levels = function (L) {
    if (!A.ok) return;
    const m = A.muted ? 0 : 1;
    setT(loops.water.gain, 0.22 * L.water * m);
    setT(loops.brush.gain, 0.42 * L.brush * m);
    setT(loops.fizz.gain, 0.12 * L.fizz * m);
    setT(loops.dryer.gain, 0.30 * L.dryer * m, 0.2);
    setT(loops.engine.gain, 0.16 * L.engine * m, 0.15);
    const p = 1 + (L.rev || 0) * 0.9;
    setT(loops.eng1.frequency, 42 * p, 0.12);
    setT(loops.eng2.frequency, 21.3 * p, 0.12);
    setT(loops.engF.frequency, 220 + 500 * (L.rev || 0), 0.12);
    setT(loops.brushLfo.frequency, 6 + 6 * (L.brushRate || 1), 0.2);
  };

  function env(g, t, a, peak, d) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
  function tone(type, freq, t, a, peak, d, dest) {
    const c = A.ctx, o = c.createOscillator(), g = gainNode(0);
    o.type = type; o.frequency.setValueAtTime(freq, t);
    o.connect(g); g.connect(dest || master);
    env(g, t, a, peak, d); o.start(t); o.stop(t + a + d + 0.05);
    return o;
  }

  // ぷっぷー (やさしいクラクション)
  A.horn = function () {
    if (!A.ok || A.muted) return;
    const c = A.ctx, t = c.currentTime;
    const f = filter('lowpass', 1600, 0.7), g = gainNode(0.5); f.connect(g); g.connect(master);
    [[0, 0.13], [0.2, 0.32]].forEach(([dt, len]) => {
      [415, 523].forEach(fr => {
        const o = c.createOscillator(), e = gainNode(0);
        o.type = 'square'; o.frequency.value = fr; o.connect(e); e.connect(f);
        e.gain.setValueAtTime(0.0001, t + dt);
        e.gain.exponentialRampToValueAtTime(0.25, t + dt + 0.02);
        e.gain.setValueAtTime(0.25, t + dt + len - 0.04);
        e.gain.exponentialRampToValueAtTime(0.0001, t + dt + len);
        o.start(t + dt); o.stop(t + dt + len + 0.05);
      });
    });
  };
  // キラキラーン (ピカピカの瞬間)
  A.chime = function (big) {
    if (!A.ok || A.muted) return;
    const t = A.ctx.currentTime;
    const notes = big ? [1047, 1319, 1568, 2093, 2637, 3136] : [1568, 2093, 2637];
    notes.forEach((f, i) => {
      const tt = t + i * (big ? 0.085 : 0.06);
      tone('sine', f, tt, 0.005, big ? 0.22 : 0.12, 1.4);
      tone('sine', f * 2.76, tt, 0.003, 0.05, 0.5);
    });
  };
  A.sparkle = function () {
    if (!A.ok || A.muted) return;
    const t = A.ctx.currentTime, f = G.rand(1800, 3400);
    tone('triangle', f, t, 0.004, 0.09, 0.35);
    tone('sine', f * 1.5, t + 0.05, 0.004, 0.05, 0.3);
  };
  // ぽこっ (泡がはじける)
  A.pop = function () {
    if (!A.ok || A.muted) return;
    const c = A.ctx, t = c.currentTime, o = c.createOscillator(), g = gainNode(0);
    const f0 = G.rand(700, 1300);
    o.type = 'sine'; o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f0 * 0.35, t + 0.07);
    o.connect(g); g.connect(master); env(g, t, 0.004, 0.16, 0.08);
    o.start(t); o.stop(t + 0.12);
  };
  // ぶるるん (アクセル)
  A.rev = function () {
    if (!A.ok || A.muted) return;
    const c = A.ctx, t = c.currentTime, o = c.createOscillator(), f = filter('lowpass', 500, 1), g = gainNode(0);
    o.type = 'sawtooth'; o.frequency.setValueAtTime(55, t);
    o.frequency.exponentialRampToValueAtTime(120, t + 0.18);
    o.frequency.exponentialRampToValueAtTime(60, t + 0.6);
    o.connect(f); f.connect(g); g.connect(master); env(g, t, 0.04, 0.2, 0.55);
    o.start(t); o.stop(t + 0.7);
  };
  // ぽたっ (しずく)
  A.drip = function (vol) {
    if (!A.ok || A.muted) return;
    const c = A.ctx, t = c.currentTime, o = c.createOscillator(), g = gainNode(0);
    const f0 = G.rand(900, 1500);
    o.type = 'sine'; o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f0 * 1.8, t + 0.05);
    o.connect(g); g.connect(master); env(g, t, 0.003, 0.06 * (vol || 1), 0.07);
    o.start(t); o.stop(t + 0.1);
  };
  // ぷしゅー (エアー)
  A.whoosh = function () {
    if (!A.ok || A.muted) return;
    const c = A.ctx, t = c.currentTime, s = noiseSrc(), f = filter('bandpass', 1200, 0.8), g = gainNode(0);
    f.frequency.setValueAtTime(600, t); f.frequency.exponentialRampToValueAtTime(3000, t + 0.4);
    s.connect(f); f.connect(g); g.connect(master); env(g, t, 0.05, 0.25, 0.45);
    s.start(t); s.stop(t + 0.6);
  };
  // ちゃぷっ (泥の水たまり)
  A.splat = function () {
    if (!A.ok || A.muted) return;
    const c = A.ctx, t = c.currentTime, s = noiseSrc(), f = filter('lowpass', 700, 1.5), g = gainNode(0);
    s.connect(f); f.connect(g); g.connect(master); env(g, t, 0.01, 0.18, 0.2);
    s.start(t); s.stop(t + 0.3);
  };
  // ---- 遊びの分岐用の音 (どれも小さく、やさしい音) ----
  function ok() { return A.ok && !A.muted; }
  // わん (ぬれているときは少し低い)
  A.bark = function (wet) {
    if (!ok()) return;
    const c = A.ctx, t = c.currentTime;
    for (let k = 0; k < 2; k++) {
      const tt = t + k * 0.22, o = c.createOscillator(), f = filter('lowpass', 1400, 1), g = gainNode(0);
      const f0 = (wet ? 520 : 680) * (k ? 0.95 : 1);
      o.type = 'triangle'; o.frequency.setValueAtTime(f0 * 0.8, tt);
      o.frequency.exponentialRampToValueAtTime(f0, tt + 0.03); o.frequency.exponentialRampToValueAtTime(f0 * 0.55, tt + 0.13);
      o.connect(f); f.connect(g); g.connect(master); env(g, tt, 0.01, 0.2, 0.13);
      o.start(tt); o.stop(tt + 0.2);
    }
  };
  // くしゅん
  A.sneeze = function () {
    if (!ok()) return;
    const c = A.ctx, t = c.currentTime;
    tone('sine', 900, t, 0.03, 0.06, 0.2);
    const s = noiseSrc(), f = filter('bandpass', 2200, 1.2), g = gainNode(0);
    s.connect(f); f.connect(g); g.connect(master); env(g, t + 0.22, 0.01, 0.18, 0.18);
    s.start(t + 0.2); s.stop(t + 0.5);
  };
  // ぶるぶる (体をふる)
  A.shake = function () {
    if (!ok()) return;
    const c = A.ctx, t = c.currentTime, s = noiseSrc(), f = filter('bandpass', 900, 0.9), am = gainNode(0.5), g = gainNode(0);
    const lfo = c.createOscillator(); lfo.frequency.value = 16; const dp = gainNode(0.5); lfo.connect(dp); dp.connect(am.gain);
    s.connect(f); f.connect(am); am.connect(g); g.connect(master); env(g, t, 0.05, 0.16, 0.7);
    lfo.start(t); s.start(t); s.stop(t + 0.8); lfo.stop(t + 0.8);
  };
  // 窓 (うぃーん)
  A.window = function (open) {
    if (!ok()) return;
    const c = A.ctx, t = c.currentTime, o = c.createOscillator(), f = filter('lowpass', 900), g = gainNode(0);
    o.type = 'sawtooth'; o.frequency.setValueAtTime(open ? 260 : 200, t); o.frequency.linearRampToValueAtTime(open ? 200 : 260, t + 0.45);
    o.connect(f); f.connect(g); g.connect(master); env(g, t, 0.05, 0.05, 0.42);
    o.start(t); o.stop(t + 0.55);
  };
  // きゅっきゅっ (かわいたままこする)
  A.squeak = function () {
    if (!ok()) return;
    const t = A.ctx.currentTime, o = A.ctx.createOscillator(), g = gainNode(0);
    const f0 = G.rand(1500, 2000);
    o.type = 'sine'; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f0 * 1.5, t + 0.07);
    o.connect(g); g.connect(master); env(g, t, 0.005, 0.07, 0.07); o.start(t); o.stop(t + 0.1);
  };
  // ぼよよん (ばね)
  A.boing = function () {
    if (!ok()) return;
    const c = A.ctx, t = c.currentTime, o = c.createOscillator(), g = gainNode(0), lfo = c.createOscillator(), d = gainNode(40);
    o.type = 'sine'; o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(330, t + 0.4);
    lfo.frequency.setValueAtTime(14, t); lfo.connect(d); d.connect(o.frequency);
    o.connect(g); g.connect(master); env(g, t, 0.01, 0.16, 0.45);
    o.start(t); lfo.start(t); o.stop(t + 0.5); lfo.stop(t + 0.5);
  };
  // かちん (部品がはまる)
  A.kachin = function () {
    if (!ok()) return;
    const t = A.ctx.currentTime;
    tone('triangle', 2600, t, 0.002, 0.12, 0.12); tone('sine', 3900, t + 0.01, 0.002, 0.06, 0.18);
    tone('sine', 1568, t + 0.12, 0.004, 0.1, 0.4); tone('sine', 2093, t + 0.2, 0.004, 0.1, 0.5);
  };
  // ぷしゅー (小さなけむり)
  A.puff = function () {
    if (!ok()) return;
    const c = A.ctx, t = c.currentTime, s = noiseSrc(), f = filter('lowpass', 600, 0.7), g = gainNode(0);
    s.connect(f); f.connect(g); g.connect(master); env(g, t, 0.04, 0.2, 0.6);
    s.start(t); s.stop(t + 0.75);
    tone('sine', 420, t, 0.01, 0.06, 0.25);
  };
  // ぽんっ (部品がはずれる)
  A.ponk = function () {
    if (!ok()) return;
    const c = A.ctx, t = c.currentTime, o = c.createOscillator(), g = gainNode(0);
    o.type = 'sine'; o.frequency.setValueAtTime(380, t); o.frequency.exponentialRampToValueAtTime(900, t + 0.08);
    o.connect(g); g.connect(master); env(g, t, 0.005, 0.18, 0.15); o.start(t); o.stop(t + 0.2);
  };
  // しゅるしゅる (タオルがほどける)
  A.unwind = function (k) {
    if (!ok()) return;
    const c = A.ctx, t = c.currentTime, s = noiseSrc(), f = filter('bandpass', 1200, 2), g = gainNode(0);
    f.frequency.setValueAtTime(800 + (k || 0) * 300, t); f.frequency.exponentialRampToValueAtTime(2400 + (k || 0) * 300, t + 0.18);
    s.connect(f); f.connect(g); g.connect(master); env(g, t, 0.01, 0.16, 0.18);
    s.start(t); s.stop(t + 0.25);
  };
  // ピッ (バックの合図。小さく)
  A.beep = function () {
    if (!ok()) return;
    const t = A.ctx.currentTime;
    tone('sine', 1180, t, 0.01, 0.07, 0.12);
  };
  // ぽわん (いまいち / あれれ)
  A.powan = function () {
    if (!ok()) return;
    const c = A.ctx, t = c.currentTime, o = c.createOscillator(), g = gainNode(0), lfo = c.createOscillator(), d = gainNode(12);
    o.type = 'sine'; o.frequency.setValueAtTime(620, t); o.frequency.exponentialRampToValueAtTime(440, t + 0.5);
    lfo.frequency.value = 7; lfo.connect(d); d.connect(o.frequency);
    o.connect(g); g.connect(master); env(g, t, 0.02, 0.14, 0.6);
    o.start(t); lfo.start(t); o.stop(t + 0.7); lfo.stop(t + 0.7);
  };
  // ぴこぴこ (水玉・しましま など、おもしろい仕上がり)
  A.piko = function () {
    if (!ok()) return;
    const t = A.ctx.currentTime;
    [784, 988, 784, 1175].forEach((f, i) => tone('square', f, t + i * 0.11, 0.005, 0.035, 0.09));
  };
  // ファンファーレ (大成功)
  A.fanfare = function () {
    if (!ok()) return;
    const t = A.ctx.currentTime;
    [[523, 0], [659, 0.12], [784, 0.24], [1047, 0.38], [784, 0.56], [1047, 0.68]].forEach(([f, d], i) => {
      tone('triangle', f, t + d, 0.01, i === 5 ? 0.16 : 0.12, i === 5 ? 0.9 : 0.2);
      tone('sine', f * 2, t + d, 0.01, 0.03, 0.2);
    });
  };
  // シールがもらえた音
  A.sticker = function () {
    if (!ok()) return;
    const t = A.ctx.currentTime;
    tone('sine', 1319, t, 0.005, 0.1, 0.18); tone('sine', 1760, t + 0.09, 0.005, 0.1, 0.35);
  };
  // ボタン (ことっ)
  A.click = function () {
    if (!ok()) return;
    const t = A.ctx.currentTime;
    tone('triangle', 520, t, 0.003, 0.1, 0.07);
  };
  A.setMuted = function (m) { A.muted = m; };
})();
