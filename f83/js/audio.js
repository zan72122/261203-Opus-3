/* f83 ロータリー切削 — synthesized sound (WebAudio only, no files) */
(function () {
  'use strict';
  const F = window.F83;

  class Sound {
    constructor() { this.ac = null; this.ready = false; }

    init() {
      if (this.ac) { if (this.ac.state !== 'running') this.ac.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ac = (this.ac = new AC());
      const master = (this.master = ac.createGain());
      master.gain.value = 0.0;
      master.gain.setTargetAtTime(0.85, ac.currentTime, 0.4);
      const comp = ac.createDynamicsCompressor();
      comp.threshold.value = -18; comp.ratio.value = 4; comp.attack.value = 0.01; comp.release.value = 0.25;
      master.connect(comp); comp.connect(ac.destination);

      // shared noise buffer
      const len = ac.sampleRate * 2;
      const buf = (this.noise = ac.createBuffer(1, len, ac.sampleRate));
      const ch = buf.getChannelData(0);
      let b = 0;
      for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = b * 0.6 + w * 0.4; ch[i] = w * 0.6 + b * 0.4; }

      const loopNoise = () => { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; s.loopStart = Math.random(); s.start(0, Math.random() * 1.5); return s; };

      // room tone
      const room = loopNoise(), roomF = ac.createBiquadFilter(), roomG = ac.createGain();
      roomF.type = 'lowpass'; roomF.frequency.value = 260; roomG.gain.value = 0.05;
      room.connect(roomF); roomF.connect(roomG); roomG.connect(master);

      // motor
      const m1 = ac.createOscillator(), m2 = ac.createOscillator(), mF = ac.createBiquadFilter(), mG = ac.createGain();
      m1.type = 'sawtooth'; m2.type = 'triangle';
      m1.frequency.value = 40; m2.frequency.value = 80;
      mF.type = 'lowpass'; mF.frequency.value = 240; mF.Q.value = 0.7;
      mG.gain.value = 0;
      m1.connect(mF); m2.connect(mF); mF.connect(mG); mG.connect(master);
      m1.start(); m2.start();
      this.m1 = m1; this.m2 = m2; this.mG = mG; this.mF = mF;

      // hydraulic whine
      const h = ac.createOscillator(), hG = ac.createGain();
      h.type = 'sine'; h.frequency.value = 310; hG.gain.value = 0;
      h.connect(hG); hG.connect(master); h.start();
      this.h = h; this.hG = hG;

      // cutting: wet peeling hiss + roll rumble
      const c1 = loopNoise(), cF = ac.createBiquadFilter(), cG = ac.createGain();
      cF.type = 'bandpass'; cF.frequency.value = 1700; cF.Q.value = 0.6; cG.gain.value = 0;
      c1.connect(cF); cF.connect(cG); cG.connect(master);
      const c2 = loopNoise(), c2F = ac.createBiquadFilter(), c2G = ac.createGain();
      c2F.type = 'lowpass'; c2F.frequency.value = 320; c2G.gain.value = 0;
      c2.connect(c2F); c2F.connect(c2G); c2G.connect(master);
      const c3 = loopNoise(), c3F = ac.createBiquadFilter(), c3G = ac.createGain();
      c3F.type = 'highpass'; c3F.frequency.value = 5200; c3G.gain.value = 0;
      c3.connect(c3F); c3F.connect(c3G); c3G.connect(master);
      this.cG = cG; this.cF = cF; this.c2G = c2G; this.c3G = c3G;

      this.ready = true;
    }

    // continuous parameters, call every frame
    update(p) {
      if (!this.ready) return;
      const t = this.ac.currentTime, tc = 0.08;
      const run = p.motor; // 0..1
      this.mG.gain.setTargetAtTime(0.075 * run, t, 0.3);
      const f = 34 + 26 * p.spin;
      this.m1.frequency.setTargetAtTime(f, t, 0.2);
      this.m2.frequency.setTargetAtTime(f * 2.01, t, 0.2);
      this.mF.frequency.setTargetAtTime(180 + 160 * p.spin, t, 0.3);
      this.hG.gain.setTargetAtTime(0.012 * p.feed, t, 0.15);
      this.h.frequency.setTargetAtTime(260 + 140 * p.feed, t, 0.2);
      const cut = p.cut * (0.85 + 0.15 * Math.sin(p.theta));
      this.cG.gain.setTargetAtTime(0.22 * cut, t, tc);
      this.cF.frequency.setTargetAtTime(1300 + 900 * p.speed, t, 0.2);
      this.c2G.gain.setTargetAtTime(0.18 * Math.max(cut, run * 0.25), t, tc);
      this.c3G.gain.setTargetAtTime(0.025 * cut, t, tc);
    }

    _burst(freq, q, dur, gain, type, when) {
      const ac = this.ac, t = (when || ac.currentTime);
      const s = ac.createBufferSource(); s.buffer = this.noise;
      const fl = ac.createBiquadFilter(); fl.type = type || 'bandpass'; fl.frequency.value = freq; fl.Q.value = q;
      const g = ac.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(gain, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      s.connect(fl); fl.connect(g); g.connect(this.master);
      s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
    }
    _tone(freq, dur, gain, type, when, sweep) {
      const ac = this.ac, t = (when || ac.currentTime);
      const o = ac.createOscillator(); o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
      if (sweep) o.frequency.exponentialRampToValueAtTime(freq * sweep, t + dur);
      const g = ac.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(gain, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
      o.connect(g); g.connect(this.master);
      o.start(t); o.stop(t + dur + 0.05);
    }

    chip(size) { // a rounding chip breaking off
      if (!this.ready) return;
      const k = F.clamp(size, 0.2, 1);
      this._burst(700 + Math.random() * 900, 1.2, 0.07 + 0.08 * k, 0.25 * k, 'bandpass');
      this._tone(110 + Math.random() * 60, 0.12, 0.18 * k, 'sine', 0, 0.6);
    }
    land(size) {
      if (!this.ready) return;
      const k = F.clamp(size, 0.15, 1);
      this._burst(380 + Math.random() * 300, 2.5, 0.06, 0.16 * k, 'bandpass');
    }
    clunk() {
      if (!this.ready) return;
      this._tone(62, 0.45, 0.3, 'sine', 0, 0.7);
      this._burst(180, 0.8, 0.25, 0.22, 'lowpass');
    }
    knock() { // dry wooden knock
      if (!this.ready) return;
      const t = this.ac.currentTime;
      this._tone(410, 0.28, 0.16, 'sine', t);
      this._tone(950, 0.13, 0.07, 'sine', t);
      this._tone(1580, 0.06, 0.04, 'sine', t);
      this._burst(2200, 1.0, 0.03, 0.08, 'bandpass', t);
    }
    whoosh() {
      if (!this.ready) return;
      const ac = this.ac, t = ac.currentTime;
      const s = ac.createBufferSource(); s.buffer = this.noise;
      const fl = ac.createBiquadFilter(); fl.type = 'bandpass'; fl.Q.value = 1.2;
      fl.frequency.setValueAtTime(380, t); fl.frequency.exponentialRampToValueAtTime(1500, t + 0.35);
      const g = ac.createGain();
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.12, t + 0.08); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
      s.connect(fl); fl.connect(g); g.connect(this.master);
      s.start(t, Math.random()); s.stop(t + 0.55);
    }
    rollIn() { // log rolling down the deck
      if (!this.ready) return;
      const t = this.ac.currentTime;
      for (let i = 0; i < 5; i++) this._burst(160 + i * 20, 0.9, 0.18, 0.12, 'lowpass', t + i * 0.12);
      this._tone(55, 0.6, 0.25, 'sine', t + 0.7, 0.8);
      this._burst(220, 0.7, 0.3, 0.2, 'lowpass', t + 0.7);
    }
  }
  F.Sound = Sound;
})();
