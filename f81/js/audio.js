/* f81 — 効果音（Web Audio で合成。音声ファイルは使わない） */
(function () {
  'use strict';
  const F = window.F81;
  const A = (F.A = {});
  let ac = null, master = null, noiseBuf = null, airGain = null, airFilter = null;
  let unlocked = false;

  A.unlock = function () {
    try {
      if (!ac) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        ac = new AC();
        master = ac.createGain();
        master.gain.value = 0.55;
        const comp = ac.createDynamicsCompressor();
        comp.threshold.value = -18;
        comp.ratio.value = 4;
        master.connect(comp);
        comp.connect(ac.destination);
        // ノイズの素
        const len = ac.sampleRate * 2;
        noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
        const d = noiseBuf.getChannelData(0);
        let b = 0;
        for (let i = 0; i < len; i++) {
          const w = Math.random() * 2 - 1;
          b = 0.97 * b + 0.03 * w; // 少しやわらかいノイズ
          d[i] = w * 0.5 + b * 2.2;
        }
        // 空気（ずっと小さく鳴っている）
        const src = ac.createBufferSource();
        src.buffer = noiseBuf;
        src.loop = true;
        airFilter = ac.createBiquadFilter();
        airFilter.type = 'lowpass';
        airFilter.frequency.value = 500;
        airGain = ac.createGain();
        airGain.gain.value = 0.0;
        src.connect(airFilter);
        airFilter.connect(airGain);
        airGain.connect(master);
        src.start();
      }
      if (ac.state === 'suspended') ac.resume();
      unlocked = true;
    } catch (e) {
      /* 音が出せなくても遊べる */
    }
  };
  A.ok = () => !!(ac && unlocked && ac.state === 'running');

  function noise(t, dur) {
    const s = ac.createBufferSource();
    s.buffer = noiseBuf;
    s.loop = true;
    s.start(t, Math.random() * 1.5, dur + 0.1);
    return s;
  }
  function pan(node, p) {
    if (ac.createStereoPanner) {
      const pn = ac.createStereoPanner();
      pn.pan.value = Math.max(-1, Math.min(1, p));
      node.connect(pn);
      return pn;
    }
    return node;
  }

  // 風の音のベース（0..1）
  A.setAir = function (lvl, bright) {
    if (!A.ok()) return;
    const t = ac.currentTime;
    airGain.gain.setTargetAtTime(0.02 + 0.1 * lvl, t, 0.25);
    airFilter.frequency.setTargetAtTime(380 + 900 * (bright || 0) + 700 * lvl, t, 0.3);
  };

  // しずく（ぽちゃ）
  A.drip = function (vol) {
    if (!A.ok()) return;
    const t = ac.currentTime + 0.01;
    const o = ac.createOscillator();
    o.type = 'sine';
    const f0 = 900 + Math.random() * 700;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f0 * 2.2, t + 0.05);
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.09 * (vol || 1), t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.12);
    o.connect(g);
    pan(g, (Math.random() - 0.5) * 0.4).connect(master);
    o.start(t);
    o.stop(t + 0.15);
  };

  // 風のひと吹き（dir: -1 左へ, +1 右へ）
  A.gust = function (str, dir) {
    if (!A.ok()) return;
    const t = ac.currentTime + 0.01;
    const dur = 1.6 + str * 0.8;
    const s = noise(t, dur);
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.8;
    bp.frequency.setValueAtTime(300, t);
    bp.frequency.exponentialRampToValueAtTime(900 + 600 * str, t + 0.35);
    bp.frequency.exponentialRampToValueAtTime(260, t + dur);
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2200;
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.32 * str, t + 0.28);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(bp);
    bp.connect(lp);
    lp.connect(g);
    const p = ac.createStereoPanner ? ac.createStereoPanner() : null;
    if (p) {
      p.pan.setValueAtTime(-0.6 * dir, t);
      p.pan.linearRampToValueAtTime(0.6 * dir, t + dur);
      g.connect(p);
      p.connect(master);
    } else g.connect(master);
  };

  // 日がさす：あたたかい和音がふくらむ
  A.sunrise = function () {
    if (!A.ok()) return;
    const t = ac.currentTime + 0.02;
    const notes = [261.63, 329.63, 392.0, 523.25];
    notes.forEach((f, i) => {
      const o = ac.createOscillator();
      o.type = i % 2 ? 'triangle' : 'sine';
      o.frequency.value = f;
      const g = ac.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.045, t + 1.2 + i * 0.15);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 4.5);
      o.connect(g);
      g.connect(master);
      o.start(t);
      o.stop(t + 4.6);
    });
  };

  // 小鳥のさえずり
  A.bird = function () {
    if (!A.ok()) return;
    let t = ac.currentTime + 0.02;
    const n = 2 + Math.floor(Math.random() * 4);
    const base = 2600 + Math.random() * 1400;
    const p = (Math.random() - 0.5) * 1.4;
    for (let i = 0; i < n; i++) {
      const o = ac.createOscillator();
      o.type = 'sine';
      const d = 0.06 + Math.random() * 0.06;
      o.frequency.setValueAtTime(base * (0.9 + Math.random() * 0.2), t);
      o.frequency.exponentialRampToValueAtTime(base * (1.3 + Math.random() * 0.4), t + d * 0.6);
      o.frequency.exponentialRampToValueAtTime(base * 0.85, t + d);
      const g = ac.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.022, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0005, t + d);
      o.connect(g);
      pan(g, p).connect(master);
      o.start(t);
      o.stop(t + d + 0.02);
      t += d + 0.03 + Math.random() * 0.05;
    }
  };

  // 鱗片がひらくときの、かすかなパチッという音
  A.crackle = function (vol) {
    if (!A.ok()) return;
    const t = ac.currentTime + 0.005 + Math.random() * 0.02;
    const s = noise(t, 0.03);
    const hp = ac.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = 2500 + Math.random() * 3000;
    hp.Q.value = 3;
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.25 * (vol || 1), t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.025 + Math.random() * 0.02);
    s.connect(hp);
    hp.connect(g);
    pan(g, (Math.random() - 0.5) * 0.6).connect(master);
  };

  // 種がくるくる回る羽音
  A.flutter = function () {
    if (!A.ok()) return;
    const t = ac.currentTime + 0.01;
    const dur = 0.9;
    const s = noise(t, dur);
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1400 + Math.random() * 600;
    bp.Q.value = 2;
    const am = ac.createGain();
    am.gain.value = 0;
    const lfo = ac.createOscillator();
    lfo.frequency.value = 16 + Math.random() * 6;
    const lg = ac.createGain();
    lg.gain.value = 0.5;
    lfo.connect(lg);
    lg.connect(am.gain);
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.06, t + 0.1);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(bp);
    bp.connect(am);
    am.connect(g);
    pan(g, (Math.random() - 0.5) * 0.6).connect(master);
    lfo.start(t);
    lfo.stop(t + dur);
  };

  // 種が板に落ちる「コツ」
  A.tick = function () {
    if (!A.ok()) return;
    const t = ac.currentTime + 0.01;
    const o = ac.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(1300 + Math.random() * 500, t);
    o.frequency.exponentialRampToValueAtTime(700, t + 0.03);
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.05, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.06);
    o.connect(g);
    g.connect(master);
    o.start(t);
    o.stop(t + 0.07);
  };

  // ひらききったとき：やさしい鈴の音
  A.chime = function () {
    if (!A.ok()) return;
    const t0 = ac.currentTime + 0.05;
    [784, 988, 1175, 1568].forEach((f, i) => {
      const t = t0 + i * 0.16;
      [1, 2.76].forEach((m, j) => {
        const o = ac.createOscillator();
        o.type = 'sine';
        o.frequency.value = f * m;
        const g = ac.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(j ? 0.012 : 0.05, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0005, t + (j ? 0.6 : 1.6));
        o.connect(g);
        g.connect(master);
        o.start(t);
        o.stop(t + 1.7);
      });
    });
  };

  // じょうろの水
  A.pour = function (dur) {
    if (!A.ok()) return;
    const t = ac.currentTime + 0.02;
    const s = noise(t, dur);
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1800;
    bp.Q.value = 0.7;
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.25);
    g.gain.setValueAtTime(0.12, t + dur - 0.4);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(bp);
    bp.connect(g);
    g.connect(master);
    for (let i = 0; i < 10; i++) setTimeout(() => A.drip(0.6), 150 + Math.random() * (dur * 1000 - 300));
  };

  // やさしいタップ音
  A.tap = function () {
    if (!A.ok()) return;
    const t = ac.currentTime + 0.01;
    const o = ac.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(660, t);
    o.frequency.exponentialRampToValueAtTime(520, t + 0.1);
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.04, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.2);
    o.connect(g);
    g.connect(master);
    o.start(t);
    o.stop(t + 0.22);
  };
  // ------------------------------------------------------------ 遊びの音（どれも小さく、やさしく）
  function tone(t, f0, f1, dur, vol, type, p) {
    const o = ac.createOscillator();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.8);
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + Math.min(0.02, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(g);
    pan(g, p || 0).connect(master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  function hiss(t, dur, freq, q, vol, type) {
    const s = noise(t, dur);
    const f = ac.createBiquadFilter();
    f.type = type || 'bandpass';
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + Math.min(0.3, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(f);
    f.connect(g);
    g.connect(master);
    return g;
  }
  // 水をふるい落とす（ぷるぷる）
  A.shake = function () {
    if (!A.ok()) return;
    const t = ac.currentTime + 0.01;
    for (let i = 0; i < 4; i++) tone(t + i * 0.045, 700 + Math.random() * 500, 1500 + Math.random() * 600, 0.09, 0.04, 'sine', (Math.random() - 0.5) * 0.8);
  };
  // ぎゅーっとしぼる水
  A.squeeze = function (dur) {
    if (!A.ok()) return;
    hiss(ac.currentTime + 0.01, dur || 0.6, 900, 0.6, 0.06);
  };
  // 種がいっぺんに飛び散る（パラパラ）
  A.burst = function () {
    if (!A.ok()) return;
    const t = ac.currentTime + 0.01;
    for (let i = 0; i < 14; i++) setTimeout(() => A.tick(), 30 + Math.random() * 900);
    for (let i = 0; i < 3; i++) setTimeout(() => A.flutter(), i * 120);
    tone(t, 520, 880, 0.25, 0.03, 'triangle');
  };
  // 氷（ちりん）
  A.tinkle = function () {
    if (!A.ok()) return;
    const t = ac.currentTime + 0.01;
    const f = 2200 + Math.random() * 900;
    tone(t, f, f, 0.6, 0.03, 'sine', (Math.random() - 0.5) * 0.6);
    tone(t + 0.07, f * 1.5, f * 1.5, 0.4, 0.015, 'sine');
  };
  // ゆげ（しゅわー）
  A.steam = function (vol) {
    if (!A.ok()) return;
    hiss(ac.currentTime + 0.01, 1.4, 3800, 0.5, 0.035 * (vol || 1));
  };
  // ころん（木のやわらかい音）
  A.thump = function () {
    if (!A.ok()) return;
    const t = ac.currentTime + 0.01;
    tone(t, 190, 120, 0.22, 0.12, 'triangle');
    tone(t + 0.16, 230, 160, 0.14, 0.05, 'triangle');
  };
  // よいしょ（起き上がる）
  A.boing = function () {
    if (!A.ok()) return;
    const t = ac.currentTime + 0.01;
    tone(t, 330, 520, 0.18, 0.05, 'sine');
    tone(t + 0.16, 440, 700, 0.22, 0.05, 'sine');
  };
  // 色水がじょうろに入る（とぷん）
  A.bloop = function (k) {
    if (!A.ok()) return;
    const t = ac.currentTime + 0.01;
    const f = [520, 600, 680][k || 0] || 560;
    tone(t, f, f * 1.9, 0.14, 0.06, 'sine');
    tone(t + 0.09, f * 0.8, f * 1.4, 0.1, 0.03, 'sine');
  };
  // 種を鉢にうえる（ぽすっ）
  A.plant = function () {
    if (!A.ok()) return;
    const t = ac.currentTime + 0.01;
    tone(t, 260, 150, 0.12, 0.07, 'triangle');
    hiss(t, 0.15, 600, 0.8, 0.03);
  };
  // 芽が出る（ぴょこん）
  A.sprout = function () {
    if (!A.ok()) return;
    const t = ac.currentTime + 0.01;
    tone(t, 520, 1040, 0.18, 0.05, 'sine');
    tone(t + 0.15, 780, 1560, 0.2, 0.04, 'sine');
  };
  // 見つけた！（きらりん）
  A.found = function (first) {
    if (!A.ok()) return;
    const t0 = ac.currentTime + 0.03;
    const ns = first ? [1047, 1319, 1568, 2093] : [1319, 1568];
    ns.forEach((f, i) => tone(t0 + i * 0.08, f, f, 0.5, first ? 0.035 : 0.022, 'sine'));
  };
  // 大成功：長いきらきら
  A.chimeBig = function () {
    if (!A.ok()) return;
    const t0 = ac.currentTime + 0.05;
    [784, 988, 1175, 1568, 1976, 2349].forEach((f, i) => {
      tone(t0 + i * 0.13, f, f, 1.6, 0.045, 'sine');
      tone(t0 + i * 0.13, f * 2.76, f * 2.76, 0.6, 0.01, 'sine');
    });
  };
  // いまいち（ぽこん）
  A.pop = function () {
    if (!A.ok()) return;
    const t = ac.currentTime + 0.01;
    tone(t, 300, 240, 0.25, 0.06, 'sine');
  };
  // ぷるぷる（開こうとしてがんばる）
  A.strain = function () {
    if (!A.ok()) return;
    const t = ac.currentTime + 0.01;
    for (let i = 0; i < 3; i++) tone(t + i * 0.07, 420, 380, 0.06, 0.025, 'triangle');
  };
  // 雨（ずっと鳴る）
  let rainG = null;
  A.setRain = function (lvl) {
    if (!A.ok()) return;
    if (!rainG) {
      const s = ac.createBufferSource();
      s.buffer = noiseBuf;
      s.loop = true;
      const f = ac.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.value = 1800;
      rainG = ac.createGain();
      rainG.gain.value = 0;
      s.connect(f);
      f.connect(rainG);
      rainG.connect(master);
      s.start();
    }
    rainG.gain.setTargetAtTime(0.09 * lvl, ac.currentTime, 0.4);
  };
})();
