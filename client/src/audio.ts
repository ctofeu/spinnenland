export class SoundFX {
  private ctx: AudioContext | null = null;
  muted = false;

  unlock(): void {
    if (this.muted) return;
    if (!this.ctx && typeof AudioContext !== 'undefined') {
      this.ctx = new AudioContext();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private tone(freq: number, endFreq: number, dur: number, type: OscillatorType, gainVal = 0.08): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + dur);
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + dur);
  }

  playPlace(): void {
    this.tone(360, 520, 0.09, 'triangle', 0.1);
  }

  playMine(): void {
    this.tone(240, 120, 0.1, 'sine', 0.09);
  }

  playJump(): void {
    this.tone(260, 540, 0.16, 'sine', 0.09);
  }

  playCraft(): void {
    this.tone(523, 784, 0.12, 'triangle', 0.1);
    setTimeout(() => this.tone(659, 1046, 0.18, 'triangle', 0.09), 90);
  }

  playSpider(): void {
    this.tone(680, 960, 0.09, 'sine', 0.07);
    setTimeout(() => this.tone(760, 1120, 0.09, 'sine', 0.06), 75);
  }

  playReject(): void {
    this.tone(180, 120, 0.12, 'square', 0.04);
  }

  playPickup(): void {
    this.tone(600, 900, 0.11, 'sine', 0.07);
  }

  playSplash(): void {
    this.tone(320, 560, 0.09, 'sine', 0.06);
    setTimeout(() => this.tone(420, 260, 0.11, 'triangle', 0.05), 55);
  }

  playBounce(): void {
    this.tone(200, 620, 0.18, 'sine', 0.12);
    setTimeout(() => this.tone(420, 740, 0.1, 'triangle', 0.06), 80);
  }

  playTrick(): void {
    this.tone(520, 880, 0.1, 'triangle', 0.09);
    setTimeout(() => this.tone(720, 1180, 0.14, 'sine', 0.08), 65);
  }

  playWhoosh(): void {
    this.tone(420, 190, 0.16, 'sine', 0.08);
    setTimeout(() => this.tone(240, 380, 0.12, 'triangle', 0.05), 80);
  }

  playPop(): void {
    this.tone(680, 180, 0.07, 'square', 0.11);
    setTimeout(() => this.tone(920, 1280, 0.09, 'sine', 0.08), 40);
  }
}
