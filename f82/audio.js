// f82 カードスタント — 音（Web Audio で合成。音声ファイルは使わない）
(function () {
  'use strict';
  const AU = {};
  let ctx = null, out = null, rev = null, pink = null, white = null;
  const crowd = [];
  let crowdBase = 0.3, boost = 0, modT = 0;
  let rustleG = null, rustleF = null, rate = 0, pendingStarts = 0;
  let panOK = false;

  function makePink(sec) {
    const len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
    return buf;
  }
  function makeWhite(sec) {
    const len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }
  // スタジアムの残響（指数減衰ノイズ＋屋根からの反射）
  function makeImpulse(sec) {
    const len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) {
        const tt = i / len;
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - tt, 3.2) * 0.6;
      }
      const echo = Math.floor(ctx.sampleRate * (0.21 + c * 0.03));
      for (let i = 0; i < 2000 && echo + i < len; i++) d[echo + i] += (Math.random() * 2 - 1) * 0.35 * (1 - i / 2000);
    }
    return buf;
  }
  function loopSrc(buf) {
    const s = ctx.createBufferSource();
    s.buffer = buf; s.loop = true;
    s.start(0, Math.random() * buf.duration);
    return s;
  }
  function panner(p) {
    if (!panOK) return null;
    const n = ctx.createStereoPanner();
    n.pan.value = Math.max(-1, Math.min(1, p || 0));
    return n;
  }
  function route(node, dry, wet, pan) {
    const pn = panner(pan);
    let last = node;
    if (pn) { node.connect(pn); last = pn; }
    if (dry > 0) { const g = ctx.createGain(); g.gain.value = dry; last.connect(g); g.connect(out); }
    if (wet > 0) { const g = ctx.createGain(); g.gain.value = wet; last.connect(g); g.connect(rev); }
  }

  AU.ok = function () { return !!ctx && ctx.state === 'running'; };

  AU.init = function () {
    if (ctx) { if (ctx.state !== 'running') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { ctx = new AC(); } catch (e) { ctx = null; return; }
    panOK = typeof ctx.createStereoPanner === 'function';
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 4;
    comp.attack.value = 0.01; comp.release.value = 0.25;
    comp.connect(ctx.destination);
    out = ctx.createGain(); out.gain.value = 0.7; out.connect(comp);
    rev = ctx.createConvolver(); rev.buffer = makeImpulse(2.6);
    const rg = ctx.createGain(); rg.gain.value = 0.42; rev.connect(rg); rg.connect(out);
    pink = makePink(4); white = makeWhite(2); clapBuf = makeApplause(6);

    // 観客のざわめき（3層）
    const layers = [
      ['lowpass', 380, 0.7, 0.5],
      ['bandpass', 820, 0.8, 0.55],
      ['bandpass', 1750, 1.8, 0.28],
    ];
    for (let i = 0; i < layers.length; i++) {
      const L = layers[i];
      const src = loopSrc(pink);
      const f = ctx.createBiquadFilter(); f.type = L[0]; f.frequency.value = L[1]; f.Q.value = L[2];
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f); f.connect(g);
      g.connect(out);
      const w = ctx.createGain(); w.gain.value = 0.25; g.connect(w); w.connect(rev);
      crowd.push({ g: g, f: f, base: L[3], freq: L[1] });
    }
    // カードのバサバサ音（連続）
    const rs = loopSrc(white);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1400;
    rustleF = ctx.createBiquadFilter(); rustleF.type = 'bandpass'; rustleF.frequency.value = 3000; rustleF.Q.value = 0.6;
    rustleG = ctx.createGain(); rustleG.gain.value = 0;
    rs.connect(hp); hp.connect(rustleF); rustleF.connect(rustleG);
    rustleG.connect(out);
    const rw = ctx.createGain(); rw.gain.value = 0.5; rustleG.connect(rw); rw.connect(rev);
  };

  AU.suspend = function () { if (ctx && ctx.state === 'running') ctx.suspend(); };
  AU.resume = function () { if (ctx && ctx.state !== 'running') ctx.resume(); };

  AU.setCrowd = function (v) { crowdBase = v; };
  AU.cheer = function (v) { boost = Math.min(1.2, boost + v); };
  AU.cards = function (n) { pendingStarts += n; };

  AU.update = function (dt) {
    if (!ctx || ctx.state !== 'running') { pendingStarts = 0; return; }
    const now = ctx.currentTime;
    boost *= Math.exp(-dt / 2.6);
    // カードの音量
    rate = rate * Math.exp(-dt / 0.12) + pendingStarts;
    const n = pendingStarts; pendingStarts = 0;
    const rg = Math.min(0.5, 0.022 * Math.sqrt(rate * 8));
    rustleG.gain.setTargetAtTime(rg, now, 0.04);
    rustleF.frequency.setTargetAtTime(2600 + Math.min(1600, rate * 30), now, 0.1);
    if (n > 0) {
      const k = Math.min(3, Math.ceil(Math.sqrt(n) * 0.6));
      for (let i = 0; i < k; i++) if (Math.random() < 0.75) flap(Math.random() * 0.03);
    }
    // ざわめきを揺らす
    modT -= dt;
    if (modT <= 0) {
      modT = 0.06 + Math.random() * 0.05;
      const lvl = crowdBase + boost;
      for (let i = 0; i < crowd.length; i++) {
        const c = crowd[i];
        const wob = i === 0 ? 0.85 + 0.3 * Math.random() : 0.55 + 0.9 * Math.random();
        c.g.gain.setTargetAtTime(c.base * lvl * wob, now, 0.05);
        if (i > 0) c.f.frequency.setTargetAtTime(c.freq * (1 + boost * 0.45) * (0.9 + Math.random() * 0.2), now, 0.08);
      }
    }
  };

  // 紙をはじく短い音
  function flap(delay) {
    const t = ctx.currentTime + delay;
    const s = ctx.createBufferSource(); s.buffer = white;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800 + Math.random() * 2600; f.Q.value = 1.4;
    const g = ctx.createGain();
    const d = 0.018 + Math.random() * 0.03, v = 0.05 + Math.random() * 0.08;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.003); g.gain.exponentialRampToValueAtTime(0.001, t + d);
    s.connect(f); f.connect(g);
    route(g, 1, 0.4, Math.random() * 1.4 - 0.7);
    s.start(t, Math.random() * 1.5, d + 0.02);
  }

  // 笛「ピッ ピーッ」
  AU.whistle = function (short) {
    if (!ctx) return;
    const t0 = ctx.currentTime + 0.01;
    const blasts = short ? [[0, 0.13]] : [[0, 0.12], [0.2, 0.42]];
    for (let i = 0; i < blasts.length; i++) {
      const st = t0 + blasts[i][0], du = blasts[i][1];
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 2750;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 26 + Math.random() * 6;
      const lg = ctx.createGain(); lg.gain.value = 110; lfo.connect(lg); lg.connect(o.frequency);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, st); g.gain.linearRampToValueAtTime(0.075, st + 0.015);
      g.gain.setValueAtTime(0.075, st + du - 0.03); g.gain.linearRampToValueAtTime(0, st + du);
      o.connect(g); route(g, 1, 0.5, 0);
      o.start(st); lfo.start(st); o.stop(st + du + 0.05); lfo.stop(st + du + 0.05);
      const n = ctx.createBufferSource(); n.buffer = white;
      const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 2900; nf.Q.value = 3;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0, st); ng.gain.linearRampToValueAtTime(0.03, st + 0.01); ng.gain.linearRampToValueAtTime(0, st + du);
      n.connect(nf); nf.connect(ng); route(ng, 1, 0.3, 0);
      n.start(st, Math.random(), du + 0.05);
    }
  };

  // 大太鼓「ドン」
  AU.drum = function (vol) {
    if (!ctx) return;
    const t = ctx.currentTime + 0.01, v = vol || 0.5;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.18);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.008); g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    o.connect(g); route(g, 1, 0.6, 0);
    o.start(t); o.stop(t + 0.75);
    const n = ctx.createBufferSource(); n.buffer = white;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 600;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(v * 0.5, t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    n.connect(f); f.connect(ng); route(ng, 1, 0.4, 0);
    n.start(t, Math.random(), 0.15);
  };

  // タップした時の小さな「ポン」
  let lastPop = 0;
  AU.pop = function (pan) {
    if (!ctx) return;
    if (ctx.currentTime - lastPop < 0.06) return;
    lastPop = ctx.currentTime;
    const t = ctx.currentTime + 0.005;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(880, t); o.frequency.exponentialRampToValueAtTime(420, t + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.09, t + 0.008); g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    o.connect(g); route(g, 1, 0.3, pan);
    o.start(t); o.stop(t + 0.25);
  };

  // 拍手: 最初に一度だけ「たくさんの拍手」を波形として作っておき、再生はノード3つで済ませる（重くならない）
  let clapBuf = null;
  function makeApplause(sec) {
    const sr = ctx.sampleRate, len = Math.floor(sr * sec);
    const buf = ctx.createBuffer(2, len, sr);
    const L = buf.getChannelData(0), R = buf.getChannelData(1);
    const n = Math.floor(sec * 90);
    for (let k = 0; k < n; k++) {
      const start = Math.floor(Math.random() * (len - sr * 0.06));
      const dl = Math.floor(sr * (0.01 + Math.random() * 0.018));
      const amp = 0.35 + Math.random() * 0.65;
      const pan = Math.random();
      const a1 = 0.45 + Math.random() * 0.35, a2 = 0.05 + Math.random() * 0.08;
      let lp1 = 0, lp2 = 0;
      for (let i = 0; i < dl; i++) {
        const w = Math.random() * 2 - 1;
        lp1 += a1 * (w - lp1); lp2 += a2 * (w - lp2);
        const v = (lp1 - lp2) * amp * Math.exp(-i / (dl * 0.28));
        L[start + i] += v * (1 - pan * 0.6); R[start + i] += v * (0.4 + pan * 0.6);
      }
    }
    return buf;
  }
  AU.applause = function (dur, dens) {
    if (!ctx) return;
    if (!clapBuf) clapBuf = makeApplause(6);
    const t = ctx.currentTime + 0.02;
    const s = ctx.createBufferSource(); s.buffer = clapBuf; s.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 500;
    const g = ctx.createGain();
    const v = 0.8 * Math.min(1.3, dens / 46);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.25);
    g.gain.setValueAtTime(v, t + dur * 0.35); g.gain.linearRampToValueAtTime(0, t + dur);
    s.connect(f); f.connect(g); g.connect(out);
    const w = ctx.createGain(); w.gain.value = 0.35; g.connect(w); w.connect(rev);
    s.start(t, Math.random() * 5); s.stop(t + dur + 0.05);
  };

  // 場内のファンファーレ（ブラス風）
  AU.fanfare = function () {
    if (!ctx) return;
    const t0 = ctx.currentTime + 0.05;
    const notes = [[392, 0, 0.16], [523.25, 0.18, 0.16], [659.25, 0.36, 0.16], [783.99, 0.54, 0.9], [659.25, 1.5, 0.16], [783.99, 1.68, 1.1]];
    for (let i = 0; i < notes.length; i++) {
      const fr = notes[i][0], st = t0 + notes[i][1], du = notes[i][2];
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 1;
      lp.frequency.setValueAtTime(700, st); lp.frequency.linearRampToValueAtTime(3200, st + 0.06); lp.frequency.linearRampToValueAtTime(1800, st + du);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, st); g.gain.linearRampToValueAtTime(0.07, st + 0.03);
      g.gain.setValueAtTime(0.06, st + du); g.gain.linearRampToValueAtTime(0, st + du + 0.12);
      lp.connect(g); route(g, 1, 0.8, 0);
      const dets = [-6, 0, 7];
      for (let k = 0; k < dets.length; k++) {
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fr; o.detune.value = dets[k];
        o.connect(lp); o.start(st); o.stop(st + du + 0.15);
      }
      const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = fr / 2;
      const g2 = ctx.createGain(); g2.gain.value = 0.35; o2.connect(g2); g2.connect(lp);
      o2.start(st); o2.stop(st + du + 0.15);
    }
  };

  // 花火「ヒュ〜 ドン パチパチ」
  AU.firework = function (pan, delay) {
    if (!ctx) return;
    const t = ctx.currentTime + (delay || 0);
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(700, t); o.frequency.exponentialRampToValueAtTime(1900, t + 0.7);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.02, t + 0.1); g.gain.linearRampToValueAtTime(0, t + 0.75);
    o.connect(g); route(g, 1, 0.4, pan); o.start(t); o.stop(t + 0.8);
    const tb = t + 0.75;
    const n = ctx.createBufferSource(); n.buffer = pink;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(900, tb); f.frequency.exponentialRampToValueAtTime(140, tb + 0.9);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0, tb); ng.gain.linearRampToValueAtTime(0.7, tb + 0.01); ng.gain.exponentialRampToValueAtTime(0.001, tb + 1.2);
    n.connect(f); f.connect(ng); route(ng, 1, 0.9, pan);
    n.start(tb, Math.random() * 2, 1.3);
    for (let i = 0; i < 14; i++) {
      const tc = tb + 0.25 + Math.random() * 0.9;
      const s = ctx.createBufferSource(); s.buffer = white;
      const hf = ctx.createBiquadFilter(); hf.type = 'highpass'; hf.frequency.value = 2500;
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0, tc); cg.gain.linearRampToValueAtTime(0.04, tc + 0.002); cg.gain.exponentialRampToValueAtTime(0.001, tc + 0.03);
      s.connect(hf); hf.connect(cg); route(cg, 1, 0.5, pan + Math.random() * 0.4 - 0.2);
      s.start(tc, Math.random(), 0.04);
    }
  };

  // 観客の「わーっ」という声（たくさんの声を母音フォルマントで合成）
  AU.woo = function (dur, vol) {
    if (!ctx) return;
    const t0 = ctx.currentTime + 0.02;
    const n = 14;
    for (let i = 0; i < n; i++) {
      const st = t0 + Math.random() * 0.35;
      const du = dur * (0.6 + Math.random() * 0.4);
      const f0 = Math.random() < 0.4 ? 260 + Math.random() * 160 : 150 + Math.random() * 90;
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(f0 * 0.92, st);
      o.frequency.linearRampToValueAtTime(f0 * 1.12, st + du * 0.3);
      o.frequency.linearRampToValueAtTime(f0 * 0.85, st + du);
      const vib = ctx.createOscillator(); vib.frequency.value = 4.5 + Math.random() * 2;
      const vg = ctx.createGain(); vg.gain.value = f0 * 0.025; vib.connect(vg); vg.connect(o.frequency);
      const g = ctx.createGain();
      const v = (vol || 0.03) * 6 * (0.6 + Math.random() * 0.4);
      g.gain.setValueAtTime(0, st); g.gain.linearRampToValueAtTime(v, st + 0.12);
      g.gain.setValueAtTime(v, st + du * 0.5); g.gain.linearRampToValueAtTime(0, st + du);
      // 「あ」の母音: F1≈800Hz, F2≈1250Hz
      const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 760 + Math.random() * 80; f1.Q.value = 6;
      const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 1200 + Math.random() * 120; f2.Q.value = 8;
      const g2 = ctx.createGain(); g2.gain.value = 0.6;
      o.connect(f1); o.connect(f2); f1.connect(g); f2.connect(g2); g2.connect(g);
      route(g, 0.9, 0.8, Math.random() * 1.6 - 0.8);
      o.start(st); vib.start(st); o.stop(st + du + 0.05); vib.stop(st + du + 0.05);
    }
  };

  // 紙吹雪の大砲「ポンッ」
  AU.cannon = function (pan) {
    if (!ctx) return;
    const t = ctx.currentTime + 0.01;
    const n = ctx.createBufferSource(); n.buffer = white;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(2400, t); f.frequency.exponentialRampToValueAtTime(200, t + 0.25);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.35, t + 0.005); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    n.connect(f); f.connect(g); route(g, 1, 0.7, pan);
    n.start(t, Math.random(), 0.4);
  };

  // ---------------------------------------------------------------- 分岐の音（どれもやさしく、こわくない音）
  // 風「ひゅ〜」: 強いほど大きく長く、音程も高く
  AU.wind = function (s, pan) {
    if (!ctx) return;
    const t = ctx.currentTime + 0.01, du = 0.6 + s * 1.3;
    const n = ctx.createBufferSource(); n.buffer = pink; n.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2.2 + s * 2;
    f.frequency.setValueAtTime(380 + s * 200, t);
    f.frequency.linearRampToValueAtTime(900 + s * 1300, t + du * 0.35);
    f.frequency.linearRampToValueAtTime(500 + s * 300, t + du);
    const g = ctx.createGain(), v = 0.28 + 0.9 * s;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + du * 0.25);
    g.gain.setValueAtTime(v * 0.85, t + du * 0.55); g.gain.linearRampToValueAtTime(0, t + du);
    n.connect(f); f.connect(g); route(g, 1, 0.5, pan || 0);
    n.start(t, Math.random() * 2); n.stop(t + du + 0.05);
  };
  // かぜぐもの「ふーっ」
  AU.puff = function (s) {
    if (!ctx) return;
    const t = ctx.currentTime + 0.01, du = 0.35 + s * 0.5;
    const n = ctx.createBufferSource(); n.buffer = white;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(1800, t); f.frequency.linearRampToValueAtTime(700, t + du);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.06 + 0.1 * s, t + 0.04); g.gain.linearRampToValueAtTime(0, t + du);
    n.connect(f); f.connect(g); route(g, 1, 0.3, -0.6);
    n.start(t, Math.random(), du + 0.05);
  };
  // かぜぐもがふくらむ「ぷく」（長押し中、だんだん高く）
  AU.blip = function (lv) {
    if (!ctx) return;
    const t = ctx.currentTime + 0.005, fr = 300 + lv * 500;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(fr, t); o.frequency.exponentialRampToValueAtTime(fr * 1.25, t + 0.08);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.075, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    o.connect(g); route(g, 1, 0.2, -0.6); o.start(t); o.stop(t + 0.14);
  };
  // 観客の声（母音フォルマント）。amHz>0 で「は・は・は」と区切る
  function voices(n, dur, vol, f1, f2, glide, amHz) {
    const t0 = ctx.currentTime + 0.02;
    for (let i = 0; i < n; i++) {
      const st = t0 + Math.random() * 0.2, du = dur * (0.7 + Math.random() * 0.3);
      const f0 = Math.random() < 0.45 ? 240 + Math.random() * 160 : 140 + Math.random() * 80;
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(f0 * (1 + glide * 0.5), st);
      o.frequency.linearRampToValueAtTime(f0 * (1 - glide * 0.5), st + du);
      const g = ctx.createGain();
      const v = vol * (0.6 + Math.random() * 0.4);
      g.gain.setValueAtTime(0, st); g.gain.linearRampToValueAtTime(v, st + 0.06);
      g.gain.setValueAtTime(v, st + du * 0.6); g.gain.linearRampToValueAtTime(0, st + du);
      const a = ctx.createBiquadFilter(); a.type = 'bandpass'; a.frequency.value = f1 * (0.92 + Math.random() * 0.16); a.Q.value = 6;
      const b = ctx.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f2 * (0.92 + Math.random() * 0.16); b.Q.value = 8;
      const bg = ctx.createGain(); bg.gain.value = 0.6;
      o.connect(a); o.connect(b); a.connect(g); b.connect(bg); bg.connect(g);
      let last = g;
      if (amHz > 0) {
        const am = ctx.createGain(); am.gain.value = 0.5;
        const lfo = ctx.createOscillator(); lfo.type = 'square'; lfo.frequency.value = amHz * (0.9 + Math.random() * 0.2);
        const lg = ctx.createGain(); lg.gain.value = 0.5; lfo.connect(lg); lg.connect(am.gain);
        g.connect(am); last = am; lfo.start(st); lfo.stop(st + du + 0.05);
      }
      route(last, 0.9, 0.7, Math.random() * 1.6 - 0.8);
      o.start(st); o.stop(st + du + 0.05);
    }
  }
  // 「あはは」
  AU.laugh = function (v) { if (!ctx) return; voices(10, 1.3, 0.13 * (v || 0.5), 760, 1250, 0.25, 6.5); AU.cheer(0.15 * (v || 0.5)); };
  // 「おっとっと / おー」（下がっていく声）
  AU.oops = function (v) { if (!ctx) return; voices(8, 0.8, 0.12 * (v || 0.5), 480, 880, 0.5, 0); };
  // スライドホイッスル「ひゅるる〜」（倒れていく合図）
  AU.slide = function () {
    if (!ctx) return;
    const t = ctx.currentTime + 0.02;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(1300, t); o.frequency.exponentialRampToValueAtTime(380, t + 0.9);
    const vib = ctx.createOscillator(); vib.frequency.value = 6;
    const vg = ctx.createGain(); vg.gain.value = 25; vib.connect(vg); vg.connect(o.frequency);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 0.05);
    g.gain.setValueAtTime(0.05, t + 0.7); g.gain.linearRampToValueAtTime(0, t + 0.95);
    o.connect(g); route(g, 1, 0.4, 0);
    o.start(t); vib.start(t); o.stop(t + 1); vib.stop(t + 1);
  };
  // きらきらのチャイム（0=小さく 1=ふつう 2〜3=大きく）
  AU.chime = function (lvl) {
    if (!ctx) return;
    const t0 = ctx.currentTime + 0.01;
    const seq = lvl >= 2 ? [1046.5, 1318.5, 1568, 2093] : lvl >= 1 ? [1318.5, 1568, 2093] : [1568, 2093];
    const v = lvl >= 2 ? 0.05 : lvl >= 1 ? 0.04 : 0.028;
    for (let i = 0; i < seq.length; i++) {
      const st = t0 + i * 0.075;
      for (let h = 1; h <= 2; h++) {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = seq[i] * (h === 1 ? 1 : 2.76);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, st); g.gain.linearRampToValueAtTime(v / h, st + 0.005); g.gain.exponentialRampToValueAtTime(0.001, st + 0.9);
        o.connect(g); route(g, 1, 0.6, (i - seq.length / 2) * 0.2);
        o.start(st); o.stop(st + 0.95);
      }
    }
  };
  // 足ぶみの「ドドン」（低く短い）
  AU.thud = function (v) {
    if (!ctx) return;
    for (let k = 0; k < 2; k++) {
      const t = ctx.currentTime + 0.01 + k * 0.09;
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.2);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime((v || 0.3) * (k ? 0.5 : 0.7), t + 0.008); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      o.connect(g); route(g, 1, 0.3, 0);
      o.start(t); o.stop(t + 0.32);
    }
  };
  // 「あれれ？」の「ぽよ〜ん」（いまいちの時。こわくない、とぼけた音）
  AU.boing = function () {
    if (!ctx) return;
    const notes = [[660, 0, 0.18], [495, 0.2, 0.45]];
    for (let i = 0; i < notes.length; i++) {
      const st = ctx.currentTime + 0.03 + notes[i][1], du = notes[i][2];
      const o = ctx.createOscillator(); o.type = 'triangle';
      o.frequency.setValueAtTime(notes[i][0], st); o.frequency.linearRampToValueAtTime(notes[i][0] * 0.94, st + du);
      const vib = ctx.createOscillator(); vib.frequency.value = 7;
      const vg = ctx.createGain(); vg.gain.value = i ? 12 : 0; vib.connect(vg); vg.connect(o.frequency);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, st); g.gain.linearRampToValueAtTime(0.08, st + 0.02); g.gain.exponentialRampToValueAtTime(0.001, st + du + 0.1);
      o.connect(g); route(g, 1, 0.4, 0);
      o.start(st); vib.start(st); o.stop(st + du + 0.15); vib.stop(st + du + 0.15);
    }
  };

  window.F82 = window.F82 || {};
  window.F82.audio = AU;
})();
