import type { BlockType } from '@shared/types';

export class SoundFX {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private fountainGain: GainNode | null = null;
  private fountainFilter: BiquadFilterNode | null = null;
  private nextDropCooldownSec = 0.35;
  muted = false;

  unlock(): void {
    if (this.muted) return;
    if (!this.ctx && typeof AudioContext !== 'undefined') {
      this.ctx = new AudioContext();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    this.ensureAmbientNodes();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.fountainGain && this.ctx) {
      this.fountainGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
    }
  }

  private ensureNoiseBuffer(): AudioBuffer | null {
    if (!this.ctx) return null;
    if (this.noiseBuffer) return this.noiseBuffer;
    const sampleRate = this.ctx.sampleRate;
    const length = Math.max(1, Math.floor(sampleRate * 0.25));
    const buf = this.ctx.createBuffer(1, length, sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
    return buf;
  }

  private ensureAmbientNodes(): void {
    if (!this.ctx || this.fountainGain || this.ctx.state !== 'running') return;
    const sampleRate = this.ctx.sampleRate;
    const length = Math.max(1, Math.floor(sampleRate * 2.0));
    const buf = this.ctx.createBuffer(1, length, sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 820;
    filter.Q.value = 1.6;

    const gain = this.ctx.createGain();
    gain.gain.value = 0;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start();

    this.fountainFilter = filter;
    this.fountainGain = gain;
  }

  private tone(freq: number, endFreq: number, dur: number, type: OscillatorType, gainVal = 0.08): void {
    if (this.muted || !this.ctx || gainVal <= 0.001) return;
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

  private noiseBurst(
    dur: number,
    filterFreq: number,
    filterQ: number,
    filterType: BiquadFilterType,
    gainVal: number
  ): void {
    if (this.muted || !this.ctx || gainVal <= 0.001) return;
    const buf = this.ensureNoiseBuffer();
    if (!buf) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, now);
    filter.Q.setValueAtTime(filterQ, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);
    src.stop(now + dur);
  }

  playBlockSound(kind: 'mine' | 'place', block: BlockType, volume = 1): void {
    if (volume <= 0.02 || this.muted || !this.ctx) return;
    const v = Math.max(0, Math.min(1, volume));
    const isPlace = kind === 'place';

    if (block === 'stone' || block === 'water') {
      // Crisp stony clack + brief high click
      this.tone(isPlace ? 460 : 620, isPlace ? 640 : 360, 0.065, 'triangle', 0.075 * v);
      this.noiseBurst(0.045, 2200, 1.4, 'highpass', 0.045 * v);
      return;
    }

    if (
      block === 'tree_trunk' ||
      block === 'wood' ||
      block === 'wood_wall' ||
      block === 'wood_door' ||
      block === 'wood_stairs' ||
      block === 'ladder' ||
      block === 'firefly_lamp'
    ) {
      // Warm hollow wood knock + woody bandpass thock
      this.tone(isPlace ? 280 : 240, isPlace ? 390 : 150, 0.085, 'triangle', 0.09 * v);
      this.noiseBurst(0.06, 520, 2.2, 'bandpass', 0.055 * v);
      return;
    }

    if (block === 'wood_window' || block === 'flower_vase') {
      // Delicate crystalline glass/ceramic chime
      this.tone(isPlace ? 1040 : 1120, isPlace ? 1240 : 980, 0.09, 'sine', 0.045 * v);
      this.tone(isPlace ? 1560 : 1680, isPlace ? 1820 : 1480, 0.075, 'sine', 0.03 * v);
      return;
    }

    if (block === 'dirt' || block === 'grass' || block === 'sand') {
      // Soft earthy crunch/rustle + gentle low thump
      const freq = block === 'sand' ? 1050 : block === 'grass' ? 880 : 750;
      this.noiseBurst(0.095, freq, 1.1, 'bandpass', 0.065 * v);
      this.tone(isPlace ? 155 : 145, isPlace ? 115 : 95, 0.08, 'sine', 0.055 * v);
      return;
    }

    // Soft / organic (leaves, flowers, sapling, glow_mushroom, rope, web_trampoline, sleeping_bag, cloud)
    this.noiseBurst(0.08, 1600, 0.9, 'highpass', 0.035 * v);
    this.tone(isPlace ? 360 : 420, isPlace ? 520 : 300, 0.07, 'sine', 0.055 * v);
  }

  updateAmbientFountains(
    listenerPos: { x: number; y: number; z: number } | null,
    fountains: { x: number; y: number; z: number; strength: 1 | 2 | 3 }[],
    dtSec: number
  ): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this.ensureAmbientNodes();
    if (!this.fountainGain || !this.fountainFilter) return;

    if (this.muted || !listenerPos || fountains.length === 0) {
      this.fountainGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.16);
      return;
    }

    const maxDist = 12;
    let bestLevel = 0;
    for (let i = 0; i < fountains.length; i++) {
      const f = fountains[i];
      const d = Math.hypot(
        f.x + 0.5 - listenerPos.x,
        f.y + 0.5 - listenerPos.y,
        f.z + 0.5 - listenerPos.z
      );
      if (d >= maxDist) continue;
      const att = 1 - d / maxDist;
      const strengthScale = 0.65 + f.strength * 0.25;
      const level = att * att * strengthScale;
      if (level > bestLevel) bestLevel = level;
    }

    this.fountainFilter.frequency.setTargetAtTime(760 + bestLevel * 220, this.ctx.currentTime, 0.2);
    this.fountainGain.gain.setTargetAtTime(Math.min(0.028, 0.028 * bestLevel), this.ctx.currentTime, 0.18);

    if (bestLevel > 0.06) {
      this.nextDropCooldownSec -= dtSec;
      if (this.nextDropCooldownSec <= 0) {
        this.nextDropCooldownSec = 0.25 + Math.random() * 0.3;
        const fStart = 580 + Math.random() * 400;
        this.tone(fStart, fStart * 1.28, 0.065, 'sine', Math.min(0.02, 0.018 * bestLevel));
      }
    }
  }

  playPlace(volume = 1): void {
    this.tone(360, 520, 0.09, 'triangle', 0.1 * volume);
  }

  playMine(volume = 1): void {
    this.tone(240, 120, 0.1, 'sine', 0.09 * volume);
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

  playSplash(volume = 1): void {
    this.tone(320, 560, 0.09, 'sine', 0.06 * volume);
    setTimeout(() => this.tone(420, 260, 0.11, 'triangle', 0.05 * volume), 55);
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

  playPop(volume = 1): void {
    this.tone(680, 180, 0.07, 'square', 0.11 * volume);
    setTimeout(() => this.tone(920, 1280, 0.09, 'sine', 0.08 * volume), 40);
  }
}
