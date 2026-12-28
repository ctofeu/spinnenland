import { DAY_PHASE_DAWN_START, DAY_PHASE_DUSK_START } from '@shared/constants';
import type { PlayerState, WorldSnapshot } from '@shared/types';
import type { DemoIdeaKind } from '../../thoughtBubbles';
import type { DemoContextLike, DemoFrameResult, DemoStory } from '../types';

export type SkyInterludeMode = 'sunrise' | 'sunset_dance';

/**
 * Watches Sunrise or Sunset + Spider Dance in full.
 * During sunset_dance, walks to a vantage point opposite the sun from the night balloon
 * so the Spider Dance circle is framed in the foreground with the glowing sunset behind it.
 */
export class SkyInterludeStory implements DemoStory {
  readonly id = 'sky_interlude' as const;
  readonly idea: DemoIdeaKind;
  readonly mode: SkyInterludeMode;

  private phase:
    | 'prep_exit'
    | 'vantage_walk'
    | 'build_perch'
    | 'watch_sunrise'
    | 'watch_sunset'
    | 'watch_dance'
    | 'wrap_dance'
    | 'dismantle_perch' = 'watch_sunrise';
  private phaseTime = 0;
  private wrapTimer = 0;
  private vantageTarget: { x: number; y: number; z: number } | null = null;
  private sunriseTag: string | null = null;

  constructor(mode: SkyInterludeMode, sunriseTag?: string) {
    this.mode = mode;
    this.idea = mode === 'sunrise' ? 'sunrise' : 'night';
    this.sunriseTag = sunriseTag ?? null;
    this.phase = mode === 'sunrise' ? 'prep_exit' : 'vantage_walk';
  }

  isSpiderInvolved(): boolean {
    return false;
  }

  allowsSkyInterrupt(): boolean {
    return false;
  }

  onResume(ctx: DemoContextLike): void {
    ctx.setIdea(this.idea);
  }

  step(ctx: DemoContextLike, snap: WorldSnapshot, me: PlayerState, dtSec: number): DemoFrameResult | 'done' {
    this.phaseTime += dtSec;
    ctx.setIdea(this.idea);

    const dayTime = snap.dayTime ?? 0.25;
    const sunDir = ctx.deps.getSunDirection();
    const sunYaw = Math.atan2(sunDir.x, sunDir.z);

    if (this.mode === 'sunrise') {
      if (me.sleeping) {
        ctx.deps.sendCommand({ type: 'moveDir', dx: 0, dz: 0, forward: 0, turn: 0 });
      }
      const nbNow = snap.nightBalloon;
      if (this.phase === 'prep_exit') {
        if (ctx.isIndoorCeiling(me) || nbNow || me.inWater) {
          if (nbNow) {
            const horizLen = Math.max(0.01, Math.hypot(sunDir.x, sunDir.z));
            const vx = nbNow.x - (sunDir.x / horizLen) * 8.0;
            const vz = nbNow.z - (sunDir.z / horizLen) * 8.0;
            const { w, d } = ctx.worldBounds(snap);
            const cx = Math.max(4, Math.min(w - 4, Math.round(vx)));
            const cz = Math.max(4, Math.min(d - 4, Math.round(vz)));
            ctx.startWalk({ x: cx + 0.5, y: ctx.findSurfaceY(cx, cz), z: cz + 0.5 });
          } else if (ctx.isIndoorCeiling(me)) {
            ctx.startWalk(ctx.findScenicWaypoint(snap, me, 4.5, 7.5));
          } else {
            const land = ctx.findNearestDryLand(me, 12);
            if (land) ctx.startWalk(land);
          }
          this.phase = 'vantage_walk';
          this.phaseTime = 0;
          return ctx.calmCam(0, 0.28, 6.8);
        }
        ctx.sendStop(me);
        this.phase = 'watch_sunrise';
        this.phaseTime = 0;
      }

      if (this.phase === 'vantage_walk') {
        const w = ctx.tickWalk(snap, me, dtSec, 1.5);
        if (w !== 'walking' || this.phaseTime > 5.0) {
          ctx.sendStop(me);
          const elev = ctx.findElevatedVantage(snap, me.x, me.z, 5);
          this.phase = elev && elev.elevationGain >= 1 ? 'watch_sunrise' : 'build_perch';
          this.phaseTime = 0;
        }
        return ctx.calmCam(0, 0.2, 6.6);
      }

      if (this.phase === 'build_perch') {
        if (!ctx.isIndoorCeiling(me) && ctx.stepBuildPerch(me, 2)) {
          return ctx.calmCam(0, 0.24, 6.8);
        }
        this.phase = 'watch_sunrise';
        this.phaseTime = 0;
      }

      if (this.phase === 'dismantle_perch') {
        if (ctx.stepDismantlePerch(snap, me, dtSec)) {
          return ctx.calmCam(0, 0.28, 7.2);
        }
        if (this.sunriseTag) ctx.memory.seenSunriseTag = this.sunriseTag;
        return 'done';
      }

      if (ctx.ensureDryLand(snap, me, dtSec)) {
        return ctx.calmCam(0, 0.22, 6.8);
      }

      // Watch BOTH departing night balloon AND full sunrise until morning (0.025..0.5)
      if (nbNow) {
        this.wrapTimer = 0;
        const yawToBalloon = Math.atan2(nbNow.x - me.x, nbNow.z - me.z);
        const pitch = nbNow.phase === 'departing' ? -0.38 : -0.26;
        return ctx.gazeCamera(me, yawToBalloon, pitch, 8.6, dtSec);
      }
      this.wrapTimer += dtSec;
      if (dayTime >= 0.025 && dayTime < 0.5 && this.phaseTime >= 1.5 && this.wrapTimer >= 2.0) {
        if (ctx.hasPerch()) {
          this.phase = 'dismantle_perch';
          this.phaseTime = 0;
          return ctx.calmCam(0, 0.28, 7.2);
        }
        if (this.sunriseTag) ctx.memory.seenSunriseTag = this.sunriseTag;
        return 'done';
      }
      if (!snap.nightMode && this.phaseTime >= 6.0) {
        if (ctx.hasPerch()) {
          this.phase = 'dismantle_perch';
          this.phaseTime = 0;
          return ctx.calmCam(0, 0.28, 7.2);
        }
        return 'done';
      }
      return ctx.gazeCamera(me, sunYaw, -0.34, 6.2, dtSec);
    }

    // --- sunset_dance ---
    const nb = snap.nightBalloon;
    const isDancePhase = Boolean(nb && (nb.phase === 'knitting' || nb.phase === 'serenade'));
    const isBalloonDone = Boolean(nb && (nb.phase === 'floating' || nb.phase === 'departing'));

    if (this.phase === 'vantage_walk') {
      if (isBalloonDone && nb) {
        this.phase = 'wrap_dance';
        this.wrapTimer = 0;
        ctx.memory.seenDanceBalloonId = nb.id;
        return ctx.gazeCamera(me, Math.atan2(nb.x - me.x, nb.z - me.z), -0.22, 8.2, dtSec);
      }
      if (!this.vantageTarget) {
        const bx = nb ? nb.x : me.x + sunDir.x * 4;
        const bz = nb ? nb.z : me.z + sunDir.z * 4;
        const horizLen = Math.max(0.01, Math.hypot(sunDir.x, sunDir.z));
        // Stand ~7 blocks opposite the sun from the balloon so sunset glows behind the dance circle!
        const vx = bx - (sunDir.x / horizLen) * 7.0;
        const vz = bz - (sunDir.z / horizLen) * 7.0;
        const { w, d } = ctx.worldBounds(snap);
        const cx = Math.max(4, Math.min(w - 4, Math.round(vx)));
        const cz = Math.max(4, Math.min(d - 4, Math.round(vz)));
        const vy = ctx.findSurfaceY(cx, cz);
        this.vantageTarget = { x: cx + 0.5, y: vy, z: cz + 0.5 };
        ctx.startWalk(this.vantageTarget);
      }

      const w = ctx.tickWalk(snap, me, dtSec, 1.8);
      if (w !== 'walking' || this.phaseTime > 5.0) {
        ctx.sendStop(me);
        this.phase = 'build_perch';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.25, 7.6);
    }

    if (this.phase === 'build_perch') {
      if (!ctx.isIndoorCeiling(me) && ctx.stepBuildPerch(me, 2)) {
        return ctx.calmCam(0, 0.24, 7.4);
      }
      this.phase = isDancePhase ? 'watch_dance' : 'watch_sunset';
      this.phaseTime = 0;
    }

    if (this.phase === 'dismantle_perch') {
      if (ctx.stepDismantlePerch(snap, me, dtSec)) {
        return ctx.calmCam(0, 0.28, 7.6);
      }
      return 'done';
    }

    if (this.phase === 'watch_sunset') {
      if (ctx.ensureDryLand(snap, me, dtSec)) {
        return ctx.calmCam(0, 0.24, 7.0);
      }
      if (isDancePhase) {
        this.phase = 'watch_dance';
        this.phaseTime = 0;
        return ctx.gazeCamera(me, Math.atan2(nb!.x - me.x, nb!.z - me.z), -0.18, 7.8, dtSec);
      }
      if (dayTime >= DAY_PHASE_DUSK_START + 0.04 && !nb && this.phaseTime > 8.0) {
        return 'done';
      }
      if (isBalloonDone) {
        this.phase = 'wrap_dance';
        this.wrapTimer = 0;
        return ctx.gazeCamera(me, Math.atan2(nb!.x - me.x, nb!.z - me.z), -0.22, 8.2, dtSec);
      }
      if (dayTime < 0.55 && dayTime > 0.05) {
        return 'done';
      }
      return ctx.gazeCamera(me, sunYaw, -0.32, 6.4, dtSec);
    }

    if (this.phase === 'watch_dance') {
      if (nb) {
        const yawToBalloon = Math.atan2(nb.x - me.x, nb.z - me.z);
        if (isBalloonDone) {
          this.phase = 'wrap_dance';
          this.wrapTimer = 0;
          ctx.memory.seenDanceBalloonId = nb.id;
        }
        return ctx.gazeCamera(me, yawToBalloon, -0.2, 8.2, dtSec);
      }
      return 'done';
    }

    // wrap_dance: admire cocoons gently swaying for ~3.5s, then dismantle temporary perch
    this.wrapTimer += dtSec;
    const lookYaw = nb ? Math.atan2(nb.x - me.x, nb.z - me.z) : sunYaw;
    if (this.wrapTimer >= 3.5) {
      if (ctx.hasPerch()) {
        this.phase = 'dismantle_perch';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.28, 7.6);
      }
      return 'done';
    }
    return ctx.gazeCamera(me, lookYaw, -0.28, 8.4, dtSec);
  }
}

/**
 * Calm contemplative nighttime option: watch the Moon, watch Fireflies, and stroll gently.
 */
export class NightStrollStory implements DemoStory {
  readonly id = 'night_stroll' as const;
  readonly idea: DemoIdeaKind = 'moon';

  private phase: 'walk_clearing' | 'watch_moon' | 'walk_fireflies' | 'watch_fireflies' | 'final_stroll' =
    'walk_clearing';
  private phaseTime = 0;
  private targetSpot: { x: number; y: number; z: number } | null = null;

  isSpiderInvolved(): boolean {
    return false;
  }

  allowsSkyInterrupt(): boolean {
    return true;
  }

  step(ctx: DemoContextLike, snap: WorldSnapshot, me: PlayerState, dtSec: number): DemoFrameResult | 'done' {
    this.phaseTime += dtSec;
    const dayTime = snap.dayTime ?? 0.78;
    if (dayTime >= DAY_PHASE_DAWN_START || dayTime < 0.05) {
      return 'done';
    }

    if (this.phase === 'walk_clearing') {
      ctx.setIdea('moon');
      if (!this.targetSpot) {
        this.targetSpot = ctx.findScenicWaypoint(snap, me, 4, 10);
        ctx.startWalk(this.targetSpot);
      }
      const w = ctx.tickWalk(snap, me, dtSec, 1.5);
      if (w !== 'walking' || this.phaseTime > 12) {
        ctx.sendStop(me);
        this.phase = 'watch_moon';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.28, 7.2);
    }

    if (this.phase === 'watch_moon') {
      if (ctx.ensureDryLand(snap, me, dtSec)) {
        return ctx.calmCam(0, 0.26, 7.0);
      }
      const m = ctx.deps.getMoonDirection();
      const moonYaw = Math.atan2(m.x, m.z);
      if (this.phaseTime >= 7.5) {
        this.targetSpot = null;
        this.phase = 'walk_fireflies';
        this.phaseTime = 0;
      }
      return ctx.gazeCamera(me, moonYaw, -0.38, 6.2, dtSec);
    }

    if (this.phase === 'walk_fireflies') {
      ctx.setIdea('fireflies');
      const ff = snap.fireflies?.[0];
      if (!ff) {
        this.targetSpot = ctx.findScenicWaypoint(snap, me, 5, 11);
        ctx.startWalk(this.targetSpot);
        this.phase = 'final_stroll';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.3, 7.2);
      }
      if (!this.targetSpot) {
        this.targetSpot = {
          x: ff.x,
          y: ctx.findSurfaceY(Math.floor(ff.x), Math.floor(ff.z)),
          z: ff.z,
        };
        ctx.startWalk(this.targetSpot);
      }
      const w = ctx.tickWalk(snap, me, dtSec, 2.5);
      if (w !== 'walking' || this.phaseTime > 12) {
        ctx.sendStop(me);
        this.phase = 'watch_fireflies';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.26, 7.0);
    }

    if (this.phase === 'watch_fireflies') {
      const ff = snap.fireflies?.[0];
      if (ff) ctx.faceToward(me, ff.x, ff.z, dtSec);
      if (this.phaseTime >= 7.0) {
        this.targetSpot = ctx.findScenicWaypoint(snap, me, 5, 11);
        ctx.startWalk(this.targetSpot);
        this.phase = 'final_stroll';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0.08, 0.16, 6.2);
    }

    ctx.setIdea('walk');
    const w = ctx.tickWalk(snap, me, dtSec, 1.5);
    if (w !== 'walking' || this.phaseTime > 14) {
      ctx.sendStop(me);
      return 'done';
    }
    return ctx.calmCam(0.04, 0.32, 7.4);
  }
}
