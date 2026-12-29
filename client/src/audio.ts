import type { BlockType, SpiderColor, SpiderRole } from '@shared/types';
import { DEFAULT_CLIENT_CONFIG, type ClientConfig } from './config/clientConfig';

export type AudioChannel = 'sfx' | 'music' | 'ambience';

export interface VolumeSettings {
  sfx: number;
  music: number;
  ambience: number;
}

const VOLUMES_STORAGE_KEY = 'spinnenland_volumes';

function clampVolume(v: number): number {
  if (!Number.isFinite(v)) return 1;
  return Math.max(0, Math.min(1, v));
}

function loadStoredVolumes(): VolumeSettings {
  try {
    if (typeof localStorage === 'undefined') return { sfx: 1, music: 1, ambience: 1 };
    const raw = localStorage.getItem(VOLUMES_STORAGE_KEY);
    if (!raw) return { sfx: 1, music: 1, ambience: 1 };
    const parsed = JSON.parse(raw) as Partial<VolumeSettings>;
    return {
      sfx: clampVolume(parsed.sfx ?? 1),
      music: clampVolume(parsed.music ?? 1),
      ambience: clampVolume(parsed.ambience ?? 1),
    };
  } catch {
    return { sfx: 1, music: 1, ambience: 1 };
  }
}

export interface AmbientSpiderInfo {
  id: string;
  x: number;
  y: number;
  z: number;
  color: SpiderColor;
  role?: SpiderRole;
  sleeping?: boolean;
  serenading?: boolean;
  grumpy?: boolean;
}

type MusicalStyle = 'drone' | 'rhythmic' | 'melodic';

function roleStyleFor(role?: SpiderRole): MusicalStyle {
  switch (role) {
    case 'sleeping_bag':
    case 'balloon':
      return 'drone';
    case 'woodcutter':
    case 'rope':
    case 'trampoline':
      return 'rhythmic';
    default:
      return 'melodic';
  }
}

// Shared F-major pentatonic registers so happy nearby spiders always harmonize gently
export const SPIDER_SCALES: Record<'yellow' | 'red' | 'blue', readonly number[]> = {
  yellow: [523.25, 587.33, 698.46, 783.99, 880.0], // C5–A5 delicate kalimba/glockenspiel soprano
  red: [349.23, 392.0, 440.0, 523.25, 587.33],     // F4–D5 warm wooden marimba/plucked alto
  blue: [174.61, 196.0, 220.0, 261.63, 293.66],    // F3–D4 velvet bowed cello/vocal humming bass
};

// Shared F-minor pentatonic (F, Ab, Bb, C, Eb) for disgruntled/grumpy spiders
export const SPIDER_SCALES_MINOR: Record<'yellow' | 'red' | 'blue', readonly number[]> = {
  yellow: [466.16, 523.25, 622.25, 698.46, 830.61],
  red: [349.23, 415.3, 466.16, 523.25, 622.25],
  blue: [174.61, 207.65, 233.08, 261.63, 311.13],
};

export function getSpiderScale(
  color: 'yellow' | 'red' | 'blue',
  grumpy?: boolean
): readonly number[] {
  return grumpy ? SPIDER_SCALES_MINOR[color] : SPIDER_SCALES[color];
}

export type SpiderMusicalStep =
  | { kind: 'glow' }
  | { kind: 'beatbox'; hit: 'kick' | 'hat' | 'pop' | 'bup' }
  | { kind: 'hum'; freq: number; prevFreq: number; durSteps: number };

function fnv1a32(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function hashUnit(seed: number, idHash: number, a: number, b: number): number {
  let h = (Math.floor(seed) ^ idHash ^ Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca77)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

/**
 * Pure deterministic musical step generator keyed on (worldSeed, spiderId, stepIdx)
 * so every connected client hears the exact same synchronized spider melody & groove.
 */
export function computeSpiderMusicalStep(opts: {
  worldSeed: number;
  spiderId: string;
  stepIdx: number;
  color: SpiderColor;
  role?: SpiderRole;
  ensemble: boolean;
  grumpy: boolean;
  soloParticipation?: number;
  ensembleParticipation?: number;
}): SpiderMusicalStep | null {
  const { worldSeed, spiderId, stepIdx, color, role, ensemble, grumpy } = opts;
  const barIdx = Math.floor(stepIdx / 8);
  const barStep = ((stepIdx % 8) + 8) % 8;
  const isDownbeat = barStep === 0 || barStep === 4;
  const idHash = fnv1a32(spiderId);

  if (color === 'glow') {
    if (hashUnit(worldSeed, idHash, barIdx, 2) >= 0.42) return null;
    const targetStep = Math.floor(hashUnit(worldSeed, idHash, barIdx, 3) * 8);
    return barStep === targetStep ? { kind: 'glow' } : null;
  }

  // Bar-level participation shared identically across all clients
  const soloRate = opts.soloParticipation ?? DEFAULT_CLIENT_CONFIG.spiderSoloParticipation;
  const ensembleRate = opts.ensembleParticipation ?? DEFAULT_CLIENT_CONFIG.spiderEnsembleParticipation;
  if (hashUnit(worldSeed, idHash, barIdx, 1) >= (ensemble ? ensembleRate : soloRate)) {
    return null;
  }

  const style = roleStyleFor(role);

  if (color === 'purple') {
    const patterns: Record<MusicalStyle, ('kick' | 'hat' | 'pop' | 'bup' | null)[]> = {
      drone: ['kick', null, null, null, 'bup', null, null, null],
      rhythmic: ['kick', null, 'hat', 'pop', 'kick', 'hat', null, 'pop'],
      melodic: ['kick', 'hat', null, 'bup', null, 'hat', 'pop', null],
    };
    let hit = patterns[style][barStep];
    const v = hashUnit(worldSeed, idHash, stepIdx, 10);
    if (hit && !isDownbeat && v < (ensemble ? 0.12 : 0.22)) hit = null;
    else if (!hit && v < (ensemble ? 0.18 : 0.1)) hit = 'hat';
    return hit ? { kind: 'beatbox', hit } : null;
  }

  const scale = getSpiderScale(color, grumpy);

  if (style === 'drone') {
    const trigger = barStep === 0 || (barStep === 4 && hashUnit(worldSeed, idHash, barIdx, 11) < 0.35);
    if (!trigger) return null;
    const dronePool = grumpy ? [0, 1, 0, 2, 1, 0] : [0, 2, 0, 3, 2, 1];
    const noteIdx =
      barStep === 0
        ? hashUnit(worldSeed, idHash, barIdx, 13) < 0.65
          ? 0
          : grumpy
          ? 1
          : 2
        : dronePool[Math.floor(hashUnit(worldSeed, idHash, stepIdx, 14) * dronePool.length)];
    const durSteps = 4 + Math.floor(hashUnit(worldSeed, idHash, stepIdx, 12) * 4);
    const freq = scale[noteIdx];
    return { kind: 'hum', freq, prevFreq: freq, durSteps };
  }

  if (style === 'rhythmic') {
    const hitMask = [true, false, true, true, true, false, true, false];
    if (!hitMask[barStep]) return null;
    let noteIdx = color === 'blue' ? 0 : hashUnit(worldSeed, idHash, barIdx, 15) < 0.6 ? 0 : grumpy ? 1 : 2;
    let prevIdx = noteIdx;
    for (let k = 1; k <= barStep; k++) {
      if (!hitMask[k]) continue;
      prevIdx = noteIdx;
      noteIdx = Math.max(0, Math.min(scale.length - 1, noteIdx + (k % 2 === 0 ? 1 : -1)));
    }
    return {
      kind: 'hum',
      freq: scale[noteIdx],
      prevFreq: scale[prevIdx],
      durSteps: 0.62,
    };
  }

  // Melodic style: deterministic 8-step lyrical phrase resolving cleanly to tonic/fifth/minor-third
  const isBass = color === 'blue';
  if (isBass && barStep % 2 !== 0) return null;
  if (!isBass && barStep === 7) return null;

  let noteIdx = Math.floor(hashUnit(worldSeed, idHash, barIdx, 19) * scale.length);
  let prevIdx = noteIdx;
  const endStep = isBass ? 6 : 6;
  for (let k = 1; k <= barStep; k++) {
    prevIdx = noteIdx;
    if (k === endStep) {
      noteIdx = hashUnit(worldSeed, idHash, barIdx, 20 + k * 2) < 0.65 ? 0 : grumpy ? 1 : 2;
    } else {
      const r = hashUnit(worldSeed, idHash, barIdx, 20 + k * 2);
      const dirPick = hashUnit(worldSeed, idHash, barIdx, 21 + k * 2);
      if (r < 0.65) {
        const pull = noteIdx > 2 ? -1 : noteIdx < 2 ? 1 : dirPick < 0.5 ? 1 : -1;
        noteIdx = Math.max(0, Math.min(scale.length - 1, noteIdx + (dirPick < 0.62 ? pull : -pull)));
      } else if (r >= 0.85) {
        noteIdx = Math.max(0, Math.min(scale.length - 1, noteIdx + (dirPick < 0.5 ? 2 : -2)));
      }
    }
  }
  const durSteps = isBass ? 2 : barStep === 6 ? 2 : 1;
  return {
    kind: 'hum',
    freq: scale[noteIdx],
    prevFreq: scale[prevIdx],
    durSteps,
  };
}

export class SoundFX {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private fountainGain: GainNode | null = null;
  private fountainFilter: BiquadFilterNode | null = null;
  private nextDropCooldownSec = 0.35;
  private lastMusicStepIdx = -1;
  private lastMusicSeed = -1;
  private audioCfg: ClientConfig = DEFAULT_CLIENT_CONFIG;
  private volumes: VolumeSettings = loadStoredVolumes();
  muted = false;

  setAudioConfig(cfg: ClientConfig): void {
    this.audioCfg = cfg;
  }

  getVolumes(): VolumeSettings {
    return { ...this.volumes };
  }

  setVolume(channel: AudioChannel, value: number): void {
    this.volumes[channel] = clampVolume(value);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(VOLUMES_STORAGE_KEY, JSON.stringify(this.volumes));
      }
    } catch {
      // Ignore blocked storage
    }
    if (channel === 'ambience' && this.fountainGain && this.ctx && this.volumes.ambience <= 0.001) {
      this.fountainGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
    }
  }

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
    if (muted && this.fountainGain && this.ctx) {
      this.fountainGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
    } else if (!muted) {
      this.unlock();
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
    const v = Math.max(0, Math.min(1, volume)) * this.volumes.sfx;
    if (v <= 0.02 || this.muted || !this.ctx) return;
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
    dtSec: number,
    online = true
  ): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this.ensureAmbientNodes();
    if (!this.fountainGain || !this.fountainFilter) return;

    const ambVol = this.volumes.ambience;
    if (!online || this.muted || ambVol <= 0.001 || !listenerPos || fountains.length === 0) {
      this.fountainGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.16);
      return;
    }

    const maxDist = this.audioCfg.fountainHearingRange;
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
    this.fountainGain.gain.setTargetAtTime(Math.min(0.028, 0.028 * bestLevel) * ambVol, this.ctx.currentTime, 0.18);

    if (bestLevel > 0.06) {
      this.nextDropCooldownSec -= dtSec;
      if (this.nextDropCooldownSec <= 0) {
        this.nextDropCooldownSec = 0.25 + Math.random() * 0.3;
        const fStart = 580 + Math.random() * 400;
        this.tone(fStart, fStart * 1.28, 0.065, 'sine', Math.min(0.02, 0.018 * bestLevel) * ambVol);
      }
    }
  }

  private humNote(
    freq: number,
    durSec: number,
    timbre: 'yellow' | 'red' | 'blue',
    gainVal: number,
    prevFreq?: number
  ): void {
    if (this.muted || !this.ctx || gainVal <= 0.0008) return;
    const now = this.ctx.currentTime;

    if (timbre === 'yellow') {
      // Delicate Kalimba / Wooden Glockenspiel: crisp soft attack + fast-decaying harmonic shimmer
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 3600;
      filter.Q.value = 0.6;
      filter.connect(this.ctx.destination);

      const partials: { mult: number; amp: number; decayRatio: number }[] = [
        { mult: 1, amp: 1.0, decayRatio: 1.0 },
        { mult: 2, amp: 0.36, decayRatio: 0.45 },
        { mult: 3, amp: 0.14, decayRatio: 0.28 },
      ];
      for (const p of partials) {
        const osc = this.ctx.createOscillator();
        const env = this.ctx.createGain();
        const pDur = Math.max(0.08, durSec * p.decayRatio);
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq * p.mult, now);
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(gainVal * p.amp, now + 0.008);
        env.gain.exponentialRampToValueAtTime(0.0001, now + pDur + 0.08);
        osc.connect(env);
        env.connect(filter);
        osc.start(now);
        osc.stop(now + pDur + 0.1);
      }
      return;
    }

    if (timbre === 'red') {
      // Warm Wooden Marimba / Plucked Harp: soft mallet click + dynamic filter sweep + natural decay
      this.noiseBurst(0.014, 1150, 2.2, 'bandpass', gainVal * 0.45);
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const mix2 = this.ctx.createGain();
      const filter = this.ctx.createBiquadFilter();
      const env = this.ctx.createGain();

      osc1.type = 'triangle';
      osc1.frequency.setValueAtTime(freq, now);
      osc2.type = 'square';
      osc2.frequency.setValueAtTime(freq, now);
      mix2.gain.value = 0.22;

      filter.type = 'lowpass';
      filter.Q.value = 1.4;
      filter.frequency.setValueAtTime(1900, now);
      filter.frequency.exponentialRampToValueAtTime(520, now + 0.11);

      const attack = 0.006;
      const tail = Math.max(0.16, durSec * 0.92);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(gainVal, now + attack);
      env.gain.exponentialRampToValueAtTime(0.0001, now + tail + 0.04);

      osc1.connect(filter);
      osc2.connect(mix2);
      mix2.connect(filter);
      filter.connect(env);
      env.connect(this.ctx.destination);

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + tail + 0.06);
      osc2.stop(now + tail + 0.06);
      return;
    }

    // Blue: Velvet Bowed Cello / Vocal Humming ("Mmm/Ooo") with portamento & parallel formant filters
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const mix2 = this.ctx.createGain();
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const form1 = this.ctx.createBiquadFilter();
    const form1Gain = this.ctx.createGain();
    const form2 = this.ctx.createBiquadFilter();
    const form2Gain = this.ctx.createGain();
    const env = this.ctx.createGain();

    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    sub.type = 'sine';
    const startFreq = prevFreq && prevFreq > 40 ? prevFreq : freq;
    osc1.frequency.setValueAtTime(startFreq, now);
    osc2.frequency.setValueAtTime(startFreq, now);
    sub.frequency.setValueAtTime(startFreq, now);
    if (startFreq !== freq) {
      osc1.frequency.exponentialRampToValueAtTime(freq, now + 0.075);
      osc2.frequency.exponentialRampToValueAtTime(freq, now + 0.075);
      sub.frequency.exponentialRampToValueAtTime(freq, now + 0.075);
    }

    mix2.gain.value = 0.82;
    subGain.gain.value = 0.35;

    lfo.type = 'sine';
    lfo.frequency.value = 3.2;
    lfoGain.gain.value = freq * 0.008;
    lfo.connect(lfoGain);
    lfoGain.connect(osc1.frequency);
    lfoGain.connect(osc2.frequency);

    form1.type = 'bandpass';
    form1.frequency.value = 360;
    form1.Q.value = 3.0;
    form1Gain.gain.value = 0.9;

    form2.type = 'bandpass';
    form2.frequency.value = 780;
    form2.Q.value = 3.8;
    form2Gain.gain.value = 0.55;

    const attack = Math.min(0.14, durSec * 0.32);
    const release = Math.min(0.22, durSec * 0.42);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(gainVal, now + attack);
    env.gain.setValueAtTime(gainVal * 0.86, Math.max(now + attack, now + durSec - release));
    env.gain.exponentialRampToValueAtTime(0.0001, now + durSec + 0.05);

    osc1.connect(form1);
    osc1.connect(form2);
    osc2.connect(mix2);
    mix2.connect(form1);
    mix2.connect(form2);
    form1.connect(form1Gain);
    form2.connect(form2Gain);
    form1Gain.connect(env);
    form2Gain.connect(env);
    sub.connect(subGain);
    subGain.connect(env);
    env.connect(this.ctx.destination);

    osc1.start(now);
    osc2.start(now);
    sub.start(now);
    lfo.start(now);
    osc1.stop(now + durSec + 0.07);
    osc2.stop(now + durSec + 0.07);
    sub.stop(now + durSec + 0.07);
    lfo.stop(now + durSec + 0.07);
  }

  private beatboxHit(kind: 'kick' | 'hat' | 'pop' | 'bup', gainVal: number, grumpy = false): void {
    if (this.muted || !this.ctx || gainVal <= 0.0008) return;
    if (kind === 'kick') {
      // Cozy deep mouth-kick ("bm")
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(145, now);
      osc.frequency.exponentialRampToValueAtTime(48, now + 0.095);
      filter.type = 'lowpass';
      filter.frequency.value = 260;
      gain.gain.setValueAtTime(gainVal * 1.35, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.115);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.125);
    } else if (kind === 'hat') {
      // Crisp airy mouth brush ("ts")
      this.noiseBurst(0.042, 5200, 1.4, 'highpass', gainVal * 0.55);
    } else if (kind === 'bup') {
      // Warm vocal bass-pop (F-major tonic/fifth, or minor Ab3/F3 drooping gently when grumpy)
      const freq = grumpy
        ? Math.random() < 0.6
          ? 207.65
          : 174.61
        : Math.random() < 0.65
        ? 174.61
        : 261.63;
      const endFreq = grumpy ? freq * 0.88 : freq * 0.96;
      this.tone(freq * (grumpy ? 1.08 : 1.2), endFreq, grumpy ? 0.15 : 0.115, 'sine', gainVal * 0.85);
    } else {
      // Woody tongue-click ("tk/pk")
      this.noiseBurst(0.028, 1450, 4.0, 'bandpass', gainVal * 0.9);
      this.tone(420, 280, 0.045, 'triangle', gainVal * 0.48);
    }
  }

  /** Soft, soothing nocturnal purring-coo paired with a delicate cricket micro-chirp ("gurrendes Zirpen"). */
  private glowCooChirp(gainVal: number): void {
    if (this.muted || !this.ctx || gainVal <= 0.0005) return;
    const now = this.ctx.currentTime;

    // 1. Warm muted purring coo (gentle descending sine with 19 Hz purr flutter)
    const cooBase = Math.random() < 0.5 ? 392.0 : 440.0;
    const cooDur = 0.34;
    const osc1 = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoFreqGain = this.ctx.createGain();
    const lfoAmpGain = this.ctx.createGain();
    const cooAmp = this.ctx.createGain();
    const cooFilter = this.ctx.createBiquadFilter();
    const cooEnv = this.ctx.createGain();

    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(cooBase, now);
    osc1.frequency.exponentialRampToValueAtTime(cooBase * 0.9, now + cooDur);

    lfo.type = 'sine';
    lfo.frequency.value = 19;
    lfoFreqGain.gain.value = 4.0;
    lfoAmpGain.gain.value = 0.22;

    cooAmp.gain.value = 0.78;
    cooFilter.type = 'lowpass';
    cooFilter.frequency.value = 850;
    cooFilter.Q.value = 0.8;

    cooEnv.gain.setValueAtTime(0.0001, now);
    cooEnv.gain.linearRampToValueAtTime(gainVal, now + 0.06);
    cooEnv.gain.setValueAtTime(gainVal * 0.85, now + cooDur - 0.12);
    cooEnv.gain.exponentialRampToValueAtTime(0.0001, now + cooDur + 0.03);

    lfo.connect(lfoFreqGain);
    lfoFreqGain.connect(osc1.frequency);
    lfo.connect(lfoAmpGain);
    lfoAmpGain.connect(cooAmp.gain);
    osc1.connect(cooAmp);
    cooAmp.connect(cooFilter);
    cooFilter.connect(cooEnv);
    cooEnv.connect(this.ctx.destination);

    osc1.start(now);
    lfo.start(now);
    osc1.stop(now + cooDur + 0.05);
    lfo.stop(now + cooDur + 0.05);

    // 2. Delicate nocturnal cricket double/triple micro-chirp layered softly after (+0.12 s)
    const chirpPool = [2093.0, 2349.32, 2637.02]; // C7, D7, E7 (soft F-major pentatonic shimmer)
    const chirpFreq = chirpPool[Math.floor(Math.random() * chirpPool.length)];
    const pulses = Math.random() < 0.55 ? 2 : 3;
    const chirpGain = gainVal * 0.42;

    for (let p = 0; p < pulses; p++) {
      const t0 = now + 0.12 + p * 0.068;
      const dur = 0.045;
      const osc2 = this.ctx.createOscillator();
      const filter2 = this.ctx.createBiquadFilter();
      const env2 = this.ctx.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(chirpFreq, t0);
      filter2.type = 'lowpass';
      filter2.frequency.value = 3200;
      filter2.Q.value = 0.7;
      env2.gain.setValueAtTime(0.0001, t0);
      env2.gain.linearRampToValueAtTime(chirpGain, t0 + 0.009);
      env2.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc2.connect(filter2);
      filter2.connect(env2);
      env2.connect(this.ctx.destination);
      osc2.start(t0);
      osc2.stop(t0 + dur + 0.01);
    }
  }

  /**
   * Gentle, spatialized musical improvisation locked to one shared 84 BPM 8th-note beat:
   * - Color sets timbre & register (yellow=flute soprano, red=woody alto, blue=velvet bass, purple=beatbox).
   * - Talent/role sets melodic style (drone=long sustained notes, rhythmic=crisp beat figures, melodic=flowing phrases).
   * - Pre-sleep serenade unites all 4 colors in a calm circle concert around the night balloon.
   * - Awake nocturnal glow spider softly coos and chirps ("gurrendes Zirpen") at peaceful intervals.
   * - Sleeping cocoons remain completely silent.
   */
  updateAmbientSpiders(
    listenerPos: { x: number; y: number; z: number } | null,
    spiders: AmbientSpiderInfo[],
    worldSeed: number,
    simTick: number,
    online = true
  ): void {
    const musicVol = this.volumes.music;
    if (!online || !this.ctx || this.ctx.state !== 'running' || this.muted || musicVol <= 0.001 || !listenerPos) {
      return;
    }
    if (spiders.length === 0) return;

    const stepSec = 30 / Math.max(30, this.audioCfg.musicBpm); // 8th-note grid from configured BPM
    const stepIdx = Math.floor((simTick * (1 / 15)) / stepSec); // driven by authoritative simTick
    if (worldSeed !== this.lastMusicSeed) {
      this.lastMusicSeed = worldSeed;
      this.lastMusicStepIdx = stepIdx;
      return;
    }
    if (stepIdx === this.lastMusicStepIdx) return;
    this.lastMusicStepIdx = stepIdx;

    const anySerenading = spiders.some((s) => s.serenading);
    const maxDist = anySerenading
      ? Math.max(this.audioCfg.spiderHearingRange, 16)
      : this.audioCfg.spiderHearingRange;
    const glowMaxDist = Math.max(11, this.audioCfg.spiderHearingRange * 0.7);
    const nearestByColor = new Map<'yellow' | 'red' | 'blue' | 'purple', { sp: AmbientSpiderInfo; vol: number }>();
    let glowBest: { sp: AmbientSpiderInfo; vol: number } | null = null;
    for (let i = 0; i < spiders.length; i++) {
      const sp = spiders[i];
      if (sp.sleeping) continue;
      const d = Math.hypot(sp.x - listenerPos.x, sp.y - listenerPos.y, sp.z - listenerPos.z);
      if (sp.color === 'glow') {
        if (d < glowMaxDist) {
          const att = 1 - d / glowMaxDist;
          const vol = att * att;
          if (!glowBest || vol > glowBest.vol) {
            glowBest = { sp, vol };
          }
        }
        continue;
      }
      if (d >= maxDist) continue;
      const att = 1 - d / maxDist;
      const vol = att * att;
      const prev = nearestByColor.get(sp.color);
      if (!prev || vol > prev.vol) {
        nearestByColor.set(sp.color, { sp, vol });
      }
    }

    if (glowBest) {
      const gNote = computeSpiderMusicalStep({
        worldSeed,
        spiderId: glowBest.sp.id,
        stepIdx,
        color: 'glow',
        role: glowBest.sp.role,
        ensemble: false,
        grumpy: false,
      });
      if (gNote?.kind === 'glow') {
        this.glowCooChirp(Math.min(0.014, 0.014 * glowBest.vol) * musicVol);
      }
    }

    if (nearestByColor.size === 0) return;

    const maxVoices = anySerenading ? 4 : 3;
    const active = Array.from(nearestByColor.entries())
      .sort((a, b) => b[1].vol - a[1].vol)
      .slice(0, maxVoices);

    for (const [color, { sp, vol }] of active) {
      const isGrumpy = Boolean(sp.grumpy);
      const step = computeSpiderMusicalStep({
        worldSeed,
        spiderId: sp.id,
        stepIdx,
        color,
        role: sp.role,
        ensemble: Boolean(sp.serenading),
        grumpy: isGrumpy,
        soloParticipation: this.audioCfg.spiderSoloParticipation,
        ensembleParticipation: this.audioCfg.spiderEnsembleParticipation,
      });
      if (!step) continue;

      if (step.kind === 'beatbox') {
        this.beatboxHit(step.hit, Math.min(0.036, 0.036 * vol) * musicVol, isGrumpy);
        continue;
      }
      if (step.kind === 'hum' && color !== 'purple') {
        const baseGain = (color === 'yellow' ? 0.022 : color === 'red' ? 0.026 : 0.032) * musicVol;
        const durMult = isGrumpy ? 1.15 : 1.0;
        this.humNote(
          step.freq,
          step.durSteps * (30 / Math.max(30, this.audioCfg.musicBpm)) * 0.94 * durMult,
          color,
          Math.min(baseGain, baseGain * vol),
          step.prevFreq
        );
      }
    }
  }

  playPlace(volume = 1): void {
    this.tone(360, 520, 0.09, 'triangle', 0.1 * volume * this.volumes.sfx);
  }

  playMine(volume = 1): void {
    this.tone(240, 120, 0.1, 'sine', 0.09 * volume * this.volumes.sfx);
  }

  playJump(): void {
    this.tone(260, 540, 0.16, 'sine', 0.09 * this.volumes.sfx);
  }

  playCraft(): void {
    const v = this.volumes.sfx;
    this.tone(523, 784, 0.12, 'triangle', 0.1 * v);
    setTimeout(() => this.tone(659, 1046, 0.18, 'triangle', 0.09 * v), 90);
  }

  playSpider(): void {
    const v = this.volumes.sfx;
    this.tone(680, 960, 0.09, 'sine', 0.07 * v);
    setTimeout(() => this.tone(760, 1120, 0.09, 'sine', 0.06 * v), 75);
  }

  playReject(): void {
    this.tone(180, 120, 0.12, 'square', 0.04 * this.volumes.sfx);
  }

  playPickup(): void {
    this.tone(600, 900, 0.11, 'sine', 0.07 * this.volumes.sfx);
  }

  playSplash(volume = 1): void {
    const v = volume * this.volumes.sfx;
    this.tone(320, 560, 0.09, 'sine', 0.06 * v);
    setTimeout(() => this.tone(420, 260, 0.11, 'triangle', 0.05 * v), 55);
  }

  playBounce(): void {
    const v = this.volumes.sfx;
    this.tone(200, 620, 0.18, 'sine', 0.12 * v);
    setTimeout(() => this.tone(420, 740, 0.1, 'triangle', 0.06 * v), 80);
  }

  playTrick(): void {
    const v = this.volumes.sfx;
    this.tone(520, 880, 0.1, 'triangle', 0.09 * v);
    setTimeout(() => this.tone(720, 1180, 0.14, 'sine', 0.08 * v), 65);
  }

  playWhoosh(): void {
    const v = this.volumes.sfx;
    this.tone(420, 190, 0.16, 'sine', 0.08 * v);
    setTimeout(() => this.tone(240, 380, 0.12, 'triangle', 0.05 * v), 80);
  }

  playPop(volume = 1): void {
    const v = volume * this.volumes.sfx;
    this.tone(680, 180, 0.07, 'square', 0.11 * v);
    setTimeout(() => this.tone(920, 1280, 0.09, 'sine', 0.08 * v), 40);
  }
}
