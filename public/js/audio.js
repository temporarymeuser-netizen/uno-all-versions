/**
 * Web Audio API 即時合成音效（免外部音檔）
 */
class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('uno.muted') === '1';
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  toggle() {
    this.muted = !this.muted;
    localStorage.setItem('uno.muted', this.muted ? '1' : '0');
    return this.muted;
  }

  ready() {
    if (this.muted) return false;
    this.unlock();
    return !!this.ctx;
  }

  tone(freq, dur, type = 'sine', gainVal = 0.16, freqEnd = null, delay = 0) {
    if (!this.ready()) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (freqEnd) osc.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainVal, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  noise(dur, filterFreq = 1800, gainVal = 0.14, delay = 0) {
    if (!this.ready()) return;
    const t = this.ctx.currentTime + delay;
    const size = Math.floor(this.ctx.sampleRate * dur);
    const buf = this.ctx.createBuffer(1, size, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < size; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / size);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(filterFreq, t);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.ctx.destination);
    src.start(t);
  }

  playCard() {
    this.noise(0.075, 2200, 0.22);
    this.tone(360, 0.08, 'triangle', 0.14, 180);
  }

  drawCard() {
    this.noise(0.09, 1400, 0.15);
    this.tone(240, 0.07, 'sine', 0.08, 340);
  }

  shuffle() {
    for (let i = 0; i < 6; i++) this.noise(0.04, 1600 + i * 160, 0.12, i * 0.045);
  }

  reverse() {
    this.tone(260, 0.22, 'sawtooth', 0.1, 680);
    this.tone(520, 0.18, 'triangle', 0.12, 260, 0.1);
  }

  skip() {
    this.tone(440, 0.09, 'square', 0.09, 320);
    this.tone(260, 0.14, 'square', 0.1, 180, 0.09);
  }

  heavyHit() {
    this.tone(150, 0.28, 'sawtooth', 0.22, 48);
    this.noise(0.18, 600, 0.25);
  }

  flip() {
    this.tone(220, 0.35, 'triangle', 0.14, 880);
    this.tone(440, 0.35, 'sine', 0.12, 1320, 0.05);
  }

  uno() {
    this.tone(523.25, 0.14, 'triangle', 0.18);
    this.tone(659.25, 0.14, 'triangle', 0.18, null, 0.09);
    this.tone(783.99, 0.26, 'triangle', 0.22, 1046.5, 0.18);
  }

  penalty() {
    this.tone(290, 0.16, 'sawtooth', 0.14, 200);
    this.tone(200, 0.24, 'sawtooth', 0.14, 120, 0.14);
  }

  myTurn() {
    this.tone(660, 0.12, 'sine', 0.11);
    this.tone(880, 0.16, 'sine', 0.12, null, 0.08);
  }

  win() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => this.tone(n, 0.25, 'triangle', 0.18, null, i * 0.11));
  }

  emote(tone = 'chat') {
    if (tone === 'laugh') {
      this.tone(540, 0.08, 'triangle', 0.12, 680);
      this.tone(620, 0.08, 'triangle', 0.12, 760, 0.09);
      this.tone(700, 0.11, 'triangle', 0.12, 840, 0.18);
    } else if (tone === 'cry' || tone === 'plead') {
      this.tone(480, 0.18, 'sine', 0.12, 320);
      this.tone(360, 0.22, 'sine', 0.12, 230, 0.16);
    } else if (tone === 'taunt' || tone === 'angry') {
      this.tone(320, 0.1, 'sawtooth', 0.09, 460);
      this.tone(420, 0.14, 'sawtooth', 0.09, 280, 0.1);
    } else if (tone === 'clap' || tone === 'cool') {
      this.tone(587, 0.09, 'triangle', 0.12);
      this.tone(880, 0.14, 'triangle', 0.13, null, 0.08);
    } else {
      this.tone(520, 0.09, 'sine', 0.1, 660);
    }
  }

  launcherBlank() {
    this.tone(190, 0.07, 'square', 0.1, 130);
    this.noise(0.06, 900, 0.1, 0.06);
  }

  launcherBurst(count = 3) {
    this.tone(120, 0.25, 'sawtooth', 0.16, 280);
    const n = Math.min(count, 7);
    for (let i = 0; i < n; i++) {
      this.noise(0.055, 2000 + i * 180, 0.18, 0.08 + i * 0.065);
      this.tone(320 + i * 45, 0.05, 'triangle', 0.11, 200, 0.08 + i * 0.065);
    }
  }
}

export const sound = new SoundEngine();
