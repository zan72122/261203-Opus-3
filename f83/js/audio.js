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
      this.c3G.gain.setTargetAtTime(0.025 * cut + 0.05 * (p.rough || 0) * cut, t, tc);
      // straining motor sounds lower ("うーん")
      if (p.strain > 0.3) this.m1.frequency.setTargetAtTime(f * (1 - 0.25 * Math.min(1, p.strain)), t, 0.2);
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
    _ok() { return this.ready && this.ac.state === 'running'; }
    click(k) { if (!this.ready) return; this._tone(1400, 0.04, 0.06 * (k || 1), 'square'); this._burst(3000, 2, 0.03, 0.05 * (k || 1), 'bandpass'); }
    lever(k) { // chunky lever / switch
      if (!this.ready) return;
      const t = this.ac.currentTime;
      this._burst(900, 1.5, 0.05, 0.12, 'bandpass', t);
      this._tone(220 + 80 * (k || 0), 0.08, 0.1, 'triangle', t + 0.03);
    }
    beep() { if (!this.ready) return; this._tone(880, 0.12, 0.07, 'sine'); this._tone(1320, 0.1, 0.04, 'sine', this.ac.currentTime + 0.1); }
    slow() { if (!this.ready) return; this._tone(300, 0.3, 0.07, 'sine', 0, 0.6); }
    squeak() { if (!this.ready) return; this._tone(1500 + Math.random() * 300, 0.12, 0.035, 'sine', 0, 1.25); }
    stopHiss() { // air release, soft
      if (!this.ready) return;
      this._burst(2600, 0.5, 0.7, 0.09, 'highpass');
      this._tone(180, 0.4, 0.12, 'sine', 0, 0.6);
    }
    rip() { // soft paper tear "ぴりりっ"
      if (!this.ready) return;
      const t = this.ac.currentTime;
      for (let i = 0; i < 7; i++) this._burst(1800 + Math.random() * 1600, 3, 0.03, 0.09, 'bandpass', t + i * 0.022 + Math.random() * 0.01);
      this._tone(520, 0.2, 0.05, 'triangle', t, 0.6);
    }
    swish() { if (!this.ready) return; this.whoosh(); this._tone(660, 0.15, 0.05, 'sine', this.ac.currentTime + 0.05, 1.5); }
    flap() { if (!this.ready) return; this._burst(600, 1.2, 0.12, 0.07, 'bandpass'); }
    pop() { // cork-like "ポン!"
      if (!this.ready) return;
      const t = this.ac.currentTime;
      this._tone(520, 0.12, 0.25, 'sine', t, 2.2);
      this._burst(1200, 1.5, 0.04, 0.12, 'bandpass', t);
    }
    wiggle() { if (!this.ready) return; const t = this.ac.currentTime; this._tone(330, 0.07, 0.1, 'sine', t); this._tone(300, 0.07, 0.1, 'sine', t + 0.08); }
    hone() { // whetstone "しゃーっ"
      if (!this.ready) return;
      const ac = this.ac, t = ac.currentTime;
      const s = ac.createBufferSource(); s.buffer = this.noise;
      const fl = ac.createBiquadFilter(); fl.type = 'bandpass'; fl.Q.value = 2;
      fl.frequency.setValueAtTime(3000, t); fl.frequency.linearRampToValueAtTime(5200, t + 0.5);
      const g = ac.createGain();
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.08, t + 0.05); g.gain.linearRampToValueAtTime(0.0, t + 0.52);
      s.connect(fl); fl.connect(g); g.connect(this.master);
      s.start(t, Math.random()); s.stop(t + 0.55);
    }
    ting() { if (!this.ready) return; const t = this.ac.currentTime; this._tone(2093, 0.5, 0.06, 'sine', t); this._tone(3136, 0.35, 0.03, 'sine', t + 0.02); }
    stall() { // motor runs down "ぷしゅるる…ぽすん" — soft, not scary
      if (!this.ready) return;
      const t = this.ac.currentTime;
      this._tone(150, 0.9, 0.14, 'triangle', t, 0.4);
      this._burst(400, 0.7, 0.6, 0.12, 'lowpass', t + 0.1);
      this._tone(240, 0.25, 0.08, 'sine', t + 0.85, 0.6);
      this._burst(900, 1.0, 0.3, 0.06, 'bandpass', t + 0.9);
    }
    cough() { // "ぷすっ"
      if (!this.ready) return;
      const t = this.ac.currentTime;
      this._burst(320, 1.0, 0.18, 0.18, 'lowpass', t);
      this._tone(110, 0.2, 0.12, 'sine', t, 0.7);
    }
    boing(k) { // a hop back into place
      if (!this.ready) return;
      const ac = this.ac, t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(520, t + 0.18); o.frequency.exponentialRampToValueAtTime(380, t + 0.32);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.12 * (k || 1), t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.45);
    }
    ping(k) { if (!this.ready) return; const t = this.ac.currentTime; this._tone(1568, 0.3, 0.07 * (k || 1), 'sine', t); this._tone(2349, 0.4, 0.05 * (k || 1), 'sine', t + 0.09); }
    // result jingle: great = rising fanfare, normal = two bright notes, poor = soft "ぽわん"
    result(grade, kind) {
      if (!this.ready) return;
      const t = this.ac.currentTime;
      const N = (n) => 440 * Math.pow(2, n / 12);
      let seq;
      if (kind === 'stripe') seq = [0, 2, 4, 5, 7, 9, 11, 12, 11, 12];
      else if (kind === 'polka') seq = [7, 7, 12, 12, 7];
      else if (kind === 'cake') seq = [12, 16, 19, 24];
      else if (kind === 'daikon') seq = [5, 9, 12, 9, 17];
      else if (kind === 'patch') seq = [0, 4, 0, 7];
      else if (kind === 'rewind') seq = [12, 9, 7, 4, 7, 12];
      else if (grade === 2) seq = [0, 4, 7, 12, 7, 12, 16];
      else if (grade === 1) seq = [4, 9];
      else seq = null;
      if (!seq) { this._tone(330, 0.6, 0.1, 'sine', t, 0.8); this._tone(247, 0.7, 0.07, 'sine', t + 0.3, 0.9); return; }
      const dtn = kind === 'stripe' ? 0.07 : 0.13;
      seq.forEach((n, i) => { this._tone(N(n + 3), 0.35, 0.08, 'triangle', t + i * dtn); this._tone(N(n + 15), 0.2, 0.025, 'sine', t + i * dtn); });
      if (grade === 2) this._tone(N(15), 1.2, 0.05, 'sine', t + seq.length * dtn);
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
