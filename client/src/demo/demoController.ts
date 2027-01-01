import {
  DAY_PHASE_DAWN_START,
  DAY_PHASE_DUSK_START,
} from '@shared/constants';
import type { PlayerState, WorldSnapshot } from '@shared/types';
import { DEFAULT_CLIENT_CONFIG, type ClientConfig } from '../config/clientConfig';
import { DemoContext, MAJOR_DEMO_IDEAS } from './demoContext';
import { DaySpiderStory, VaseCallStory } from './stories/daySpiderStory';
import { HouseStory } from './stories/houseStory';
import {
  BalloonCloudStory,
  FountainStory,
  TrampolineStory,
} from './stories/leisureStories';
import { NightGlowSpiderStory, NightSleepStory } from './stories/nightStories';
import { NightStrollStory, SkyInterludeStory } from './stories/skyStory';
import { TunnelStory } from './stories/tunnelStory';
import {
  createInitialMemory,
  type DemoControllerDeps,
  type DemoFrameResult,
  type DemoStory,
  type DemoWorldMemory,
} from './types';

export type { DemoControllerDeps, DemoFrameResult } from './types';

/**
 * Slim, calm, modular Demo Mode orchestrator:
 * - Always watches Sunrise (0.935..0.025) & Sunset + Spider Dance in full,
 *   parking & resuming non-spider stories cleanly.
 * - Picks strictly ONE structured Night option per night.
 * - Runs curated, inventory-aware Daytime stories with self-cleanup (no global cleanup!).
 */
export class DemoController {
  private readonly deps: DemoControllerDeps;
  private readonly memory: DemoWorldMemory;
  private readonly ctx: DemoContext;

  private active = false;
  private activeStory: DemoStory | null = null;
  private pausedStory: DemoStory | null = null;
  private pendingStory: DemoStory | null = null;

  private phase: 'ponder' | 'idea' | 'run' = 'ponder';
  private phaseTimer = 0;
  private storyElapsedSec = 0;

  constructor(deps: DemoControllerDeps) {
    this.deps = deps;
    this.memory = createInitialMemory();
    this.ctx = new DemoContext(deps, this.memory);
  }

  isActive(): boolean {
    return this.active;
  }

  getActiveStoryId(): string | null {
    return this.activeStory?.id ?? null;
  }

  getPhase(): 'ponder' | 'idea' | 'run' {
    return this.phase;
  }

  getPausedStoryId(): string | null {
    return this.pausedStory?.id ?? null;
  }

  getMemory(): DemoWorldMemory {
    return this.memory;
  }

  getContext(): DemoContext {
    return this.ctx;
  }

  /** Clean entry point for tests and controlled transitions. */
  startStory(story: DemoStory): void {
    this.activeStory = story;
    this.pendingStory = null;
    this.phase = 'run';
    this.phaseTimer = 0;
    this.storyElapsedSec = 0;
    this.ctx.resetIdeaHistory();
    this.ctx.setIdea(story.idea);
    this.ctx.clearGaze();
  }

  start(): void {
    if (this.active) return;
    this.active = true;
    this.activeStory = null;
    this.pausedStory = null;
    this.pendingStory = null;
    this.phase = 'ponder';
    this.phaseTimer = 0;
    this.storyElapsedSec = 0;
    this.ctx.resetNavigation();
    this.ctx.resetIdeaHistory();
    this.ctx.setIdea(null);
  }

  stop(): void {
    if (!this.active) return;
    this.active = false;
    this.activeStory = null;
    this.pausedStory = null;
    this.pendingStory = null;
    this.ctx.resetNavigation();
    this.ctx.setIdea(null);
    const snap = this.deps.getSnapshot();
    const me = snap?.players.find((p) => p.id === this.deps.getPlayerId());
    if (me) {
      this.ctx.sendStop(me);
      if (me.ridingBalloonId) {
        this.deps.sendCommand({ type: 'dismountBalloon' });
      }
    }
  }

  update(dtSec: number, _timeSec: number): DemoFrameResult {
    if (!this.active) {
      return { demoCameraActive: false, desiredPitch: 0.34, desiredDist: 7.4 };
    }
    const snap = this.deps.getSnapshot();
    const me = snap?.players.find((p) => p.id === this.deps.getPlayerId());
    if (!snap || !me) {
      return this.ctx.calmCam();
    }

    this.ctx.tickCooldown(dtSec);

    // 0. If trapped inside a doorless enclosure by someone else: 30s grumpy -> dig out -> restore!
    const trappedCam = this.ctx.stepTrappedEscape(snap, me, dtSec);
    if (trappedCam) {
      return trappedCam;
    }

    // 1. Always check celestial interrupts (Sunset + Dance, Sunrise)
    const interrupt = this.checkSkyInterrupt(snap, me);
    if (interrupt) {
      if (this.activeStory && this.activeStory.id !== 'sky_interlude') {
        if (!this.activeStory.isSpiderInvolved() && this.activeStory.id !== 'night_sleep') {
          this.pausedStory = this.activeStory;
        } else {
          this.pausedStory = null;
        }
      }
      this.activeStory = interrupt;
      this.pendingStory = null;
      this.phase = 'run';
      this.phaseTimer = 0;
      this.storyElapsedSec = 0;
      this.ctx.resetIdeaHistory();
      this.ctx.clearWalk();
      this.ctx.clearGaze();
    }

    // 2. Active story step
    if (this.phase === 'run' && this.activeStory) {
      this.storyElapsedSec += dtSec;
      const res = this.activeStory.step(this.ctx, snap, me, dtSec);
      if (res !== 'done') {
        return res;
      }

      const finishedId = this.activeStory.id;
      const elapsed = this.storyElapsedSec;
      this.activeStory = null;
      this.storyElapsedSec = 0;
      this.ctx.clearWalk();
      this.ctx.clearGaze();
      this.ctx.resetIdeaHistory();
      // Safety net: dismantle any leftover temporary observation perch before next story
      if (this.ctx.hasPerch()) {
        this.ctx.stepDismantlePerch(snap, me, dtSec);
      }

      // Resume parked non-spider story right after sky interlude finishes!
      if (finishedId === 'sky_interlude' && this.pausedStory) {
        const resume = this.pausedStory;
        this.pausedStory = null;
        this.activeStory = resume;
        this.phase = 'run';
        this.phaseTimer = 0;
        this.storyElapsedSec = 0;
        resume.onResume?.(this.ctx);
        return this.ctx.calmCam();
      }

      // If a chosen night option aborted very early (< 5s), immediately fall back to NightStrollStory!
      if (
        finishedId !== 'sky_interlude' &&
        finishedId !== 'night_stroll' &&
        this.isNight(snap) &&
        elapsed < 5.0
      ) {
        this.memory.nightDecisionDay = -1;
        this.activeStory = new NightStrollStory();
        this.phase = 'run';
        this.phaseTimer = 0;
        this.storyElapsedSec = 0;
        return this.ctx.calmCam(0, 0.24, 7.6);
      }

      this.phase = 'ponder';
      this.phaseTimer = 0;
      this.ctx.setIdea(null);
      return this.ctx.calmCam(0, 0.34, 7.4);
    }

    // 3. Calm beats between stories (zero thinking bubble & zero idle camera wobble!)
    if (this.ctx.ensureDryLand(snap, me, dtSec)) {
      return this.ctx.calmCam(0, 0.34, 7.4);
    }
    this.phaseTimer += dtSec;
    if (this.phase === 'ponder') {
      // Always finish any pending self-restoring pillar/dig blocks while resting!
      this.ctx.flushObstacleRestores(me);
      if (this.isNight(snap)) {
        const next = this.pickNextStory(snap, me);
        if (next) {
          this.ctx.resetIdeaHistory();
          if (MAJOR_DEMO_IDEAS.has(next.idea)) {
            this.pendingStory = next;
            this.phase = 'idea';
            this.phaseTimer = 0;
            this.ctx.setIdea(next.idea);
            return this.ctx.calmCam(0, 0.28, 7.2);
          }
          this.activeStory = next;
          this.pendingStory = null;
          this.phase = 'run';
          this.phaseTimer = 0;
          this.storyElapsedSec = 0;
          this.ctx.setIdea(null);
          return this.ctx.calmCam(0, 0.28, 7.2);
        }
        // Quiet night after completing tonight's main activity -> calmly watch moon until dawn
        this.ctx.setIdea(null);
        const m = this.deps.getMoonDirection();
        return this.ctx.gazeCamera(me, Math.atan2(m.x, m.z), -0.22, 7.6, dtSec);
      }
      if (this.phaseTimer >= 1.4) {
        const next = this.pickNextStory(snap, me);
        if (next) {
          this.ctx.resetIdeaHistory();
          if (MAJOR_DEMO_IDEAS.has(next.idea)) {
            this.pendingStory = next;
            this.phase = 'idea';
            this.phaseTimer = 0;
            this.ctx.setIdea(next.idea);
            return this.ctx.calmCam(0, 0.3, 7.0);
          }
          this.activeStory = next;
          this.pendingStory = null;
          this.phase = 'run';
          this.phaseTimer = 0;
          this.storyElapsedSec = 0;
          this.ctx.setIdea(null);
          return this.ctx.calmCam(0, 0.34, 7.4);
        }
        this.phaseTimer = 0;
      }
      return this.ctx.calmCam(0, 0.34, 7.4);
    }

    // 'idea' pause (brief 1.8s comic popup for major activities only, calm still camera)
    if (this.phaseTimer >= 1.8) {
      if (this.pendingStory) {
        this.activeStory = this.pendingStory;
        this.pendingStory = null;
        this.phase = 'run';
        this.phaseTimer = 0;
        this.storyElapsedSec = 0;
        return this.ctx.calmCam(0, 0.32, 7.4);
      }
      this.phase = 'ponder';
      this.phaseTimer = 0;
    }
    return this.ctx.calmCam(0, 0.28, 7.0);
  }

  private checkSkyInterrupt(snap: WorldSnapshot, me: PlayerState): SkyInterludeStory | null {
    if (!snap.nightMode) return null;
    if (this.activeStory && !this.activeStory.allowsSkyInterrupt(me)) return null;
    if (this.activeStory?.id === 'sky_interlude') return null;

    const dayTime = snap.dayTime ?? 0.25;
    const dayCount = snap.dayCount ?? 1;

    // Sunrise (0.930..0.006) — aligned tightly with real dawn sky colors (0.9375..1.0)!
    if (dayTime >= 0.930 || dayTime < 0.006) {
      const baseTag = `sunrise:${dayTime >= 0.930 ? dayCount : dayCount - 1}`;
      if (this.memory.seenSunriseTag !== baseTag) {
        this.memory.seenSunriseTag = baseTag;
        return new SkyInterludeStory('sunrise', baseTag);
      }
    }

    // Sunset (0.618..0.688) or active Spider Dance (knitting / serenade)
    const nb = snap.nightBalloon;
    const isDance = Boolean(nb && (nb.phase === 'knitting' || nb.phase === 'serenade'));
    if (isDance && nb && this.memory.seenDanceBalloonId !== nb.id) {
      this.memory.seenDanceBalloonId = nb.id;
      this.memory.seenSunsetTag = `sunset:${dayCount}`;
      return new SkyInterludeStory('sunset_dance');
    }
    if (dayTime >= 0.618 && dayTime < 0.688) {
      const tag = `sunset:${dayCount}`;
      if (this.memory.seenSunsetTag !== tag) {
        this.memory.seenSunsetTag = tag;
        return new SkyInterludeStory('sunset_dance');
      }
    }

    return null;
  }

  private isNight(snap: WorldSnapshot): boolean {
    if (!snap.nightMode) return false;
    const t = snap.dayTime ?? 0.25;
    return t >= DAY_PHASE_DUSK_START + 0.02 && t < DAY_PHASE_DAWN_START;
  }

  private pickNextStory(snap: WorldSnapshot, me: PlayerState): DemoStory | null {
    if (this.isNight(snap)) {
      return this.pickNightStory(snap, me);
    }
    return this.pickDayStory(snap, me);
  }

  private getConfig(): ClientConfig {
    return this.deps.getConfig?.() ?? DEFAULT_CLIENT_CONFIG;
  }

  private pickWeighted<T>(
    entries: { weight: number; make: () => T }[],
    seed: number,
    dayCount: number,
    cursor: number
  ): T | null {
    const active = entries.filter((e) => e.weight > 0);
    if (active.length === 0) return null;
    if (active.length === 1) return active[0].make();
    const total = active.reduce((sum, e) => sum + e.weight, 0);
    // Deterministic hash in [0, total) so sessions are varied yet tests stay reproducible
    const h = Math.sin(seed * 12.9898 + dayCount * 78.233 + cursor * 37.719) * 43758.5453;
    const roll = (h - Math.floor(h)) * total;
    let acc = 0;
    for (const entry of active) {
      acc += entry.weight;
      if (roll < acc) return entry.make();
    }
    return active[active.length - 1].make();
  }

  /** Strictly ONE chosen option per night. Returns null once tonight's option has already run. */
  private pickNightStory(snap: WorldSnapshot, me: PlayerState): DemoStory | null {
    const dayCount = snap.dayCount ?? 1;
    if (this.memory.nightDecisionDay === dayCount) {
      return null;
    }
    this.memory.nightDecisionDay = dayCount;
    const cfg = this.getConfig();

    const entries: { weight: number; make: () => DemoStory }[] = [];
    const hasHouseBed = Boolean(this.memory.currentHouse?.bedSpot);
    if ((me.inventory.sleeping_bag ?? 0) >= 1 || hasHouseBed) {
      entries.push({ weight: cfg.demoWeightNightSleep, make: () => new NightSleepStory() });
    }

    const glowAvailable = snap.worldSpiders.some((ws) => ws.nocturnal);
    if (glowAvailable || me.personalSpiderId) {
      const hasLamp = (me.inventory.firefly_lamp ?? 0) >= 1;
      if (!hasLamp && glowAvailable && cfg.demoWeightNightGlow > 0) {
        // Prioritize Glow Spider lamp acquisition early (unless disabled via weight 0)!
        return new NightGlowSpiderStory();
      }
      if (glowAvailable) {
        entries.push({ weight: cfg.demoWeightNightGlow, make: () => new NightGlowSpiderStory() });
      }
    }

    if ((me.inventory.firefly_lamp ?? 0) >= 1) {
      entries.push({ weight: cfg.demoWeightNightTunnel, make: () => new TunnelStory() });
    }

    entries.push({ weight: cfg.demoWeightNightStroll, make: () => new NightStrollStory() });

    const cursor = this.memory.nightOptionCursor++;
    return this.pickWeighted(entries, snap.seed, dayCount, cursor) ?? new NightStrollStory();
  }

  /** Curated, calm, inventory-aware Daytime schedule driven by configurable story weights. */
  private pickDayStory(snap: WorldSnapshot, me: PlayerState): DemoStory {
    const dayCount = snap.dayCount ?? 1;
    const cfg = this.getConfig();

    // If player carries a flower_vase gift and vase story is enabled, place it & call spiders around it!
    if ((me.inventory.flower_vase ?? 0) >= 1 && cfg.demoWeightVase > 0) {
      return new VaseCallStory();
    }

    // Ensure every daytime includes a calm spider friendship (unless disabled via weight 0)
    if (this.memory.lastDaySpiderDay !== dayCount && cfg.demoWeightSpider > 0) {
      return new DaySpiderStory();
    }

    const entries: { weight: number; make: () => DemoStory }[] = [
      { weight: cfg.demoWeightHouse, make: () => new HouseStory() },
      { weight: cfg.demoWeightSpider, make: () => new DaySpiderStory() },
      { weight: cfg.demoWeightFountain, make: () => new FountainStory() },
      { weight: cfg.demoWeightTrampoline, make: () => new TrampolineStory() },
      { weight: cfg.demoWeightBalloon, make: () => new BalloonCloudStory() },
    ];

    const cursor = this.memory.dayActivityCursor++;
    return this.pickWeighted(entries, snap.seed, dayCount, cursor) ?? new DaySpiderStory();
  }
}
