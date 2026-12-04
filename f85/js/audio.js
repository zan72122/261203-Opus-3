'use strict';
// 音（すべて WebAudio で合成。最初に触ったときに鳴りはじめる）
(function () {
  const A = {};
  F85.A = A;
  let ac = null, master = null, riverG = null, rainG = null, nb = null, bb = null;
  let nextBird = 0;

  function init() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ac = new AC();
    master = ac.createGain();
    master.gain.value = 0.55;
    master.connect(ac.destination);
    const len = ac.sampleRate * 2;
    nb = ac.createBuffer(1, len, ac.sampleRate);
    bb = ac.createBuffer(1, len, ac.sampleRate);
    const d = nb.getChannelData(0), e = bb.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      d[i] = Math.random() * 2 - 1;
      last = (last + 0.02 * d[i]) / 1.02;
      e[i] = last * 3.5;
    }
    // 川のせせらぎ（低いノイズ）
    riverG = ac.createGain(); riverG.gain.value = 0;
    const rs = ac.createBufferSource(); rs.buffer = bb; rs.loop = true;
    const rf = ac.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 650;
    rs.connect(rf); rf.connect(riverG); riverG.connect(master); rs.start();
    // 雨（高いノイズ）
    rainG = ac.createGain(); rainG.gain.value = 0;
    const ns = ac.createBufferSource(); ns.buffer = nb; ns.loop = true;
    const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1400;
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 7000;
    ns.connect(hp); hp.connect(lp); lp.connect(rainG); rainG.connect(master); ns.start();
  }

  A.resume = function () {
    try {
      if (!ac) init();
      if (ac && ac.state === 'suspended') ac.resume();
    } catch (e) { /* 音が出なくても遊べる */ }
  };

  A.update = function (st, tau, G) {
    if (!ac) return;
    const t = ac.currentTime;
    const persp = G.mode !== 'top';
    const river = persp ? 0.05 * (1 - G.descent) + 0.03 : 0.1 + 0.32 * Math.min(1.2, st.W);
    riverG.gain.setTargetAtTime(river, t, 0.4);
    rainG.gain.setTargetAtTime(0.22 * st.dark, t, 0.5);
    // 余韻では小鳥がときどき鳴く
    if (persp && G.descent > 0.5 && t > nextBird) {
      nextBird = t + 3 + Math.random() * 6;
      A.tweet(0.5);
    }
  };

  function tone(freq, f2, dur, vol, type, when) {
    const t = (when || ac.currentTime) + 0.01;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.03, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  A.blip = function (kind) {
    if (!ac) return;
    if (kind === 0) { tone(520, 360, 0.35, 0.12); tone(780, 540, 0.3, 0.04); }
    else if (kind === 2) { tone(400, 300, 0.4, 0.12); tone(600, 450, 0.35, 0.05); }
    else { tone(700, 1500, 0.12, 0.1); tone(1100, 1900, 0.09, 0.04, 'sine', ac.currentTime + 0.05); }
  };

  // 雑音を短く鳴らす（土・水しぶき）
  function noise(dur, f0, f1, vol, q, when) {
    const t = (when || ac.currentTime) + 0.01;
    const s = ac.createBufferSource(); s.buffer = nb;
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = q || 1;
    bp.frequency.setValueAtTime(f0, t);
    bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.03, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(bp); bp.connect(g); g.connect(master);
    s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  // 石がぽちゃん（積むほど音が高くなる）
  A.plop = function (h) {
    if (!ac) return;
    const f = 300 + Math.min(1.8, h) * 160;
    tone(f * 1.6, f * 0.7, 0.16, 0.13);
    noise(0.12, 1800, 700, 0.05, 1.5);
  };
  A.roll = function () { if (!ac) return; tone(500, 260, 0.25, 0.05); noise(0.3, 900, 400, 0.03, 2); };
  A.thunk = function () {
    if (!ac) return;
    tone(392, 0, 0.5, 0.09); tone(523.25, 0, 0.6, 0.07, 'sine', ac.currentTime + 0.12);
  };
  A.splash = function () {
    if (!ac) return;
    noise(1.1, 2400, 300, 0.22, 0.7);
    [784, 659, 523, 440].forEach((f, i) => tone(f, f * 1.2, 0.18, 0.05, 'sine', ac.currentTime + 0.1 + i * 0.07));
  };
  A.dig = function (wet) {
    if (!ac) return;
    if (wet) { noise(0.22, 600, 250, 0.12, 2); tone(220, 160, 0.15, 0.05); }
    else { noise(0.16, 1400, 500, 0.12, 1.2); tone(180, 120, 0.08, 0.04); }
  };
  // あふれた：ちゃぷちゃぷ（こわくない音）
  A.slosh = function () {
    if (!ac) return;
    [660, 587, 523, 587, 523, 440].forEach((f, i) => tone(f, f * 0.85, 0.22, 0.06, 'sine', ac.currentTime + i * 0.16));
    noise(1.2, 700, 400, 0.08, 1);
  };
  A.drain = function () {
    if (!ac) return;
    tone(300, 900, 0.28, 0.08); tone(450, 1200, 0.22, 0.03, 'sine', ac.currentTime + 0.05);
  };
  A.sun = function () {
    if (!ac) return;
    [523.25, 659.25, 783.99].forEach((f, i) => tone(f, 0, 1.4, 0.05, 'triangle', ac.currentTime + i * 0.06));
    noise(0.9, 400, 2400, 0.06, 0.6);
  };
  A.fill = function () {
    if (!ac) return;
    for (let i = 0; i < 4; i++) tone(500 + i * 140, 800 + i * 160, 0.12, 0.05, 'sine', ac.currentTime + i * 0.1);
  };
  A.fish = function () { if (!ac) return; tone(900, 1300, 0.1, 0.05); noise(0.15, 2000, 900, 0.05, 1.5, ac.currentTime + 0.55); };
  A.badge = function (isNew) {
    if (!ac) return;
    const n = isNew ? [1046.5, 1318.5, 1568, 2093] : [1046.5, 1318.5];
    n.forEach((f, i) => tone(f, 0, 0.5, 0.035, 'sine', ac.currentTime + 0.4 + i * 0.09));
  };

  // できた合図：出来ばえで和音が変わる
  A.chime = function (grade) {
    if (!ac) return;
    let notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    let gap = 0.22, vol = 0.07;
    if (grade === 'great') { notes = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568, 2093]; gap = 0.16; }
    else if (grade === 'meh') { notes = [523.25, 587.33, 659.25]; vol = 0.06; }
    else if (grade === 'muddy') { notes = [392, 493.88, 587.33, 783.99]; vol = 0.06; }
    else if (grade === 'straight') { notes = [587.33, 739.99, 880, 1174.7]; }
    notes.forEach((f, i) => {
      tone(f, 0, 2.2, vol, 'sine', ac.currentTime + i * gap);
      tone(f * 2, 0, 1.2, vol * 0.2, 'sine', ac.currentTime + i * gap);
    });
  };

  A.whoosh = function () {
    if (!ac) return;
    const t = ac.currentTime + 0.01;
    const s = ac.createBufferSource(); s.buffer = nb;
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.8;
    bp.frequency.setValueAtTime(250, t);
    bp.frequency.exponentialRampToValueAtTime(1100, t + 1.6);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.25, t + 0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
    s.connect(bp); bp.connect(g); g.connect(master);
    s.start(t); s.stop(t + 2.5);
  };

  A.tweet = function (vol) {
    if (!ac) return;
    const v = vol || 1;
    const base = 2600 + Math.random() * 900;
    const n = 2 + ((Math.random() * 3) | 0);
    for (let i = 0; i < n; i++) {
      const w = ac.currentTime + i * 0.13;
      tone(base, base * 1.35, 0.09, 0.035 * v, 'sine', w);
      tone(base * 1.3, base * 0.95, 0.06, 0.02 * v, 'sine', w + 0.07);
    }
  };
})();
