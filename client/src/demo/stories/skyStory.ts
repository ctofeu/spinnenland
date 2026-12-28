import { DAY_PHASE_DAWN_START, DAY_PHASE_NIGHT_START } from '@shared/constants';
import type { PlayerState, WorldSnapshot } from '@shared/types';
import type { DemoIdeaKind } from '../../thoughtBubbles';
import type { DemoContextLike, DemoFrameResult, DemoStory } from '../types';

export type SkyInterludeMode = 'sunrise' | 'sunset_dance';

function overShoulderSkyCamera(
  ctx: DemoContextLike,
  me: PlayerState,
  targetYaw: number,
  pitch: number,
  dist: number,
  dtSec: number,
  sideSign = 1
): DemoFrameResult {
  ctx.faceToward(me, me.x + Math.sin(targetYaw) * 6, me.z + Math.cos(targetYaw) * 6, dtSec);
  const fx = Math.sin(targetYaw);
  const fz = Math.cos(targetYaw);
  // Perpendicular offset so the figure's head sits cleanly off to the side, never blocking sun/balloon!
  const px = -fz * sideSign;
  const pz = fx * sideSign;
  return {
    demoCameraActive: true,
    targetYaw: targetYaw + Math.PI + sideSign * 0.12,
    desiredPitch: pitch,
    desiredDist: dist,
    focusPos: {
      x: me.x + fx * 1.6 + px * 1.35,
      y: me.y + 1.3,
      z: me.z + fz * 1.6 + pz * 1.35,
    },
  };
}

/**
 * Watches Sunrise (0.930..0.006 + departing balloon) or Sunset (0.618..0.688) + full Spider Dance.
 * - Positions the figure ±22° off the balloon↔sun axis so the dance circle sits between figure & sunset.
 * - Elevates only when sightline is blocked: prefers silk_balloon hover if owned, otherwise a flexible 1–4 block perch.
 * - Frames the dance circle from slightly above and frames sunrises/sunsets over the shoulder so the figure's head stays clear.
 */
export class SkyInterludeStory implements DemoStory {
  readonly id = 'sky_interlude' as const;
  readonly idea: DemoIdeaKind;
  readonly mode: SkyInterludeMode;

  private phase:
    | 'prep_exit'
    | 'vantage_walk'
    | 'elevate'
    | 'balloon_place'
    | 'balloon_mount'
    | 'balloon_ascend'
    | 'watch_sunrise'
    | 'watch_sunset'
    | 'watch_dance'
    | 'wrap_dance'
    | 'balloon_descend'
    | 'balloon_collect'
    | 'dismantle_perch' = 'watch_sunrise';
  private phaseTime = 0;
  private wrapTimer = 0;
  private vantageTarget: { x: number; y: number; z: number } | null = null;
  private sunriseTag: string | null = null;
  private sideSign = 1;
  private usedBalloonId: string | null = null;
  private elevateStartY = 0;
  private move3dCooldown = 0;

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

  private pickSideOffsetVantage(
    ctx: DemoContextLike,
    snap: WorldSnapshot,
    bx: number,
    bz: number,
    sunDir: { x: number; z: number },
    dist = 8.5
  ): { x: number; y: number; z: number; side: number } {
    const { w, d } = ctx.worldBounds(snap);
    const baseAngle = Math.atan2(-sunDir.z, -sunDir.x); // direction from balloon opposite the sun
    const candidates: number[] = [1, -1];
    for (const s of candidates) {
      const a = baseAngle + s * 0.38; // ~22° left or right off axis!
      const cx = Math.max(4, Math.min(w - 4, Math.round(bx + Math.cos(a) * dist)));
      const cz = Math.max(4, Math.min(d - 4, Math.round(bz + Math.sin(a) * dist)));
      const vy = ctx.findSurfaceY(cx, cz);
      if (ctx.isWalkable(cx, cz, vy)) {
        return { x: cx + 0.5, y: vy, z: cz + 0.5, side: s };
      }
    }
    const fallbackA = baseAngle + 0.38;
    const cx = Math.max(4, Math.min(w - 4, Math.round(bx + Math.cos(fallbackA) * dist)));
    const cz = Math.max(4, Math.min(d - 4, Math.round(bz + Math.sin(fallbackA) * dist)));
    return { x: cx + 0.5, y: ctx.findSurfaceY(cx, cz), z: cz + 0.5, side: 1 };
  }

  private currentTargetSightDir(
    me: PlayerState,
    snap: WorldSnapshot,
    sunDir: { x: number; y: number; z: number }
  ): { x: number; y: number; z: number } {
    const nb = snap.nightBalloon;
    if (nb) {
      return { x: nb.x - me.x, y: nb.y - (me.y + 1.15), z: nb.z - me.z };
    }
    return { x: sunDir.x, y: Math.max(0.08, sunDir.y), z: sunDir.z };
  }

  private finishCleanupPhase(ctx: DemoContextLike): DemoFrameResult | 'done' {
    if (this.usedBalloonId) {
      this.phase = 'balloon_descend';
      this.phaseTime = 0;
      return ctx.calmCam(0, 0.24, 8.2);
    }
    if (ctx.hasPerch()) {
      this.phase = 'dismantle_perch';
      this.phaseTime = 0;
      return ctx.calmCam(0, 0.28, 7.2);
    }
    if (this.mode === 'sunrise' && this.sunriseTag) {
      ctx.memory.seenSunriseTag = this.sunriseTag;
    }
    return 'done';
  }

  step(ctx: DemoContextLike, snap: WorldSnapshot, me: PlayerState, dtSec: number): DemoFrameResult | 'done' {
    this.phaseTime += dtSec;
    this.move3dCooldown = Math.max(0, this.move3dCooldown - dtSec);
    ctx.setIdea(this.idea);

    const dayTime = snap.dayTime ?? 0.25;
    const sunDir = ctx.deps.getSunDirection();
    const sunYaw = Math.atan2(sunDir.x, sunDir.z);
    const nb = snap.nightBalloon;
    const isDancePhase = Boolean(nb && (nb.phase === 'knitting' || nb.phase === 'serenade'));
    const isBalloonDone = Boolean(nb && (nb.phase === 'floating' || nb.phase === 'departing'));

    // --- Shared conditional elevation phases (balloon preferred, otherwise flexible 1–4 block perch) ---
    if (this.phase === 'elevate') {
      const sightDir = this.currentTargetSightDir(me, snap, sunDir);
      if (ctx.isIndoorCeiling(me) || !ctx.isSightlineBlocked(me, sightDir.x, sightDir.y, sightDir.z, 18)) {
        this.phase =
          this.mode === 'sunrise'
            ? 'watch_sunrise'
            : isDancePhase
              ? 'watch_dance'
              : 'watch_sunset';
        this.phaseTime = 0;
      } else if ((me.inventory.silk_balloon ?? 0) >= 1 && !this.usedBalloonId) {
        this.elevateStartY = me.y;
        this.phase = 'balloon_place';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.24, 7.6);
      } else if (ctx.stepBuildPerch(me, 4, sightDir)) {
        return ctx.calmCam(0, 0.24, 7.2);
      } else {
        this.phase =
          this.mode === 'sunrise'
            ? 'watch_sunrise'
            : isDancePhase
              ? 'watch_dance'
              : 'watch_sunset';
        this.phaseTime = 0;
      }
    }

    if (this.phase === 'balloon_place') {
      const existing = snap.balloons.find((b) => Math.hypot(b.x - me.x, b.z - me.z) < 4.5);
      if (existing) {
        this.usedBalloonId = existing.id;
        this.phase = 'balloon_mount';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.24, 7.8);
      }
      if ((me.inventory.silk_balloon ?? 0) < 1 || this.phaseTime > 4) {
        this.phase = this.mode === 'sunrise' ? 'watch_sunrise' : isDancePhase ? 'watch_dance' : 'watch_sunset';
        this.phaseTime = 0;
        return ctx.calmCam();
      }
      if (ctx.cooldown <= 0) {
        ctx.deps.sendCommand({
          type: 'placeBalloon',
          x: me.x + 1.1,
          y: Math.max(1, Math.floor(me.y)),
          z: me.z,
          kind: 'silk',
        });
        ctx.setCooldown(0.45);
      }
      return ctx.calmCam(0, 0.24, 7.8);
    }

    if (this.phase === 'balloon_mount') {
      const b = snap.balloons.find((bl) => bl.id === this.usedBalloonId);
      if (!b || this.phaseTime > 5) {
        this.usedBalloonId = null;
        this.phase = this.mode === 'sunrise' ? 'watch_sunrise' : isDancePhase ? 'watch_dance' : 'watch_sunset';
        this.phaseTime = 0;
        return ctx.calmCam();
      }
      if (me.ridingBalloonId === b.id) {
        this.phase = 'balloon_ascend';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.22, 8.6);
      }
      if (ctx.cooldown <= 0) {
        ctx.deps.sendCommand({
          type: 'interact',
          x: b.x,
          y: b.y,
          z: b.z,
          targetType: 'balloon',
          targetId: b.id,
        });
        ctx.setCooldown(0.45);
      }
      return ctx.calmCam(0, 0.24, 7.8);
    }

    if (this.phase === 'balloon_ascend') {
      const sightDir = this.currentTargetSightDir(me, snap, sunDir);
      if (
        !ctx.isSightlineBlocked(me, sightDir.x, sightDir.y, sightDir.z, 18) ||
        me.y >= this.elevateStartY + 7 ||
        this.phaseTime > 6
      ) {
        ctx.deps.sendCommand({ type: 'move3d', dx: 0, dy: 0, dz: 0 });
        this.phase = this.mode === 'sunrise' ? 'watch_sunrise' : isDancePhase ? 'watch_dance' : 'watch_sunset';
        this.phaseTime = 0;
      } else if (this.move3dCooldown <= 0) {
        ctx.deps.sendCommand({ type: 'move3d', dx: 0, dy: 1, dz: 0 });
        this.move3dCooldown = 0.14;
      }
      return ctx.calmCam(0, 0.2, 8.8);
    }

    if (this.phase === 'balloon_descend') {
      const gy = ctx.findSurfaceY(Math.floor(me.x), Math.floor(me.z));
      if (!me.ridingBalloonId || me.y <= gy + 1.5 || this.phaseTime > 8) {
        ctx.deps.sendCommand({ type: 'move3d', dx: 0, dy: 0, dz: 0 });
        if (me.ridingBalloonId) ctx.deps.sendCommand({ type: 'dismountBalloon' });
        this.phase = 'balloon_collect';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.26, 7.6);
      }
      if (this.move3dCooldown <= 0) {
        ctx.deps.sendCommand({ type: 'move3d', dx: 0, dy: -1, dz: 0 });
        this.move3dCooldown = 0.14;
      }
      return ctx.calmCam(0, 0.24, 8.2);
    }

    if (this.phase === 'balloon_collect') {
      const b = this.usedBalloonId ? snap.balloons.find((bl) => bl.id === this.usedBalloonId) : undefined;
      if (b && this.phaseTime < 5) {
        if (ctx.cooldown <= 0) {
          ctx.deps.sendCommand({ type: 'collectBalloon', balloonId: b.id });
          ctx.setCooldown(0.45);
        }
        return ctx.calmCam(0, 0.26, 7.6);
      }
      this.usedBalloonId = null;
      if (this.mode === 'sunrise' && this.sunriseTag) {
        ctx.memory.seenSunriseTag = this.sunriseTag;
      }
      return 'done';
    }

    if (this.phase === 'dismantle_perch') {
      if (ctx.stepDismantlePerch(snap, me, dtSec)) {
        return ctx.calmCam(0, 0.28, 7.4);
      }
      if (this.mode === 'sunrise' && this.sunriseTag) {
        ctx.memory.seenSunriseTag = this.sunriseTag;
      }
      return 'done';
    }

    // --- Sunrise ---
    if (this.mode === 'sunrise') {
      if (me.sleeping) {
        ctx.deps.sendCommand({ type: 'moveDir', dx: 0, dz: 0, forward: 0, turn: 0 });
      }
      if (this.phase === 'prep_exit') {
        if (ctx.isIndoorCeiling(me) || nb || me.inWater) {
          if (nb) {
            const v = this.pickSideOffsetVantage(ctx, snap, nb.x, nb.z, sunDir, 8.5);
            this.sideSign = v.side;
            ctx.startWalk({ x: v.x, y: v.y, z: v.z });
          } else if (ctx.isIndoorCeiling(me)) {
            ctx.startWalk(ctx.findScenicWaypoint(snap, me, 4.5, 7.5));
          } else {
            const land = ctx.findNearestDryLand(me, 12);
            if (land) ctx.startWalk(land);
          }
          this.phase = 'vantage_walk';
          this.phaseTime = 0;
          return ctx.calmCam(0, 0.24, 7.6);
        }
        ctx.sendStop(me);
        this.phase = 'elevate';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.22, 7.6);
      }

      if (this.phase === 'vantage_walk') {
        const w = ctx.tickWalk(snap, me, dtSec, 1.5);
        if (w !== 'walking' || this.phaseTime > 4.5) {
          ctx.sendStop(me);
          this.phase = 'elevate';
          this.phaseTime = 0;
        }
        return ctx.calmCam(0, 0.2, 7.6);
      }

      if (!me.ridingBalloonId && ctx.ensureDryLand(snap, me, dtSec)) {
        return ctx.calmCam(0, 0.22, 7.4);
      }

      // Watch departing night balloon AND full sunrise colors until morning (0.006..0.5)
      if (nb) {
        this.wrapTimer = 0;
        const yawToBalloon = Math.atan2(nb.x - me.x, nb.z - me.z);
        const pitch = nb.phase === 'departing' ? -0.22 : -0.14;
        return overShoulderSkyCamera(ctx, me, yawToBalloon, pitch, 8.8, dtSec, this.sideSign);
      }
      this.wrapTimer += dtSec;
      if (dayTime >= 0.006 && dayTime < 0.5 && this.phaseTime >= 1.5 && this.wrapTimer >= 1.5) {
        return this.finishCleanupPhase(ctx);
      }
      if (!snap.nightMode && this.phaseTime >= 6.0) {
        return this.finishCleanupPhase(ctx);
      }
      return overShoulderSkyCamera(ctx, me, sunYaw, -0.14, 7.6, dtSec, this.sideSign);
    }

    // --- Sunset + Spider Dance ---
    if (this.phase === 'vantage_walk') {
      if (isBalloonDone && nb) {
        this.phase = 'wrap_dance';
        this.wrapTimer = 0;
        ctx.memory.seenDanceBalloonId = nb.id;
        return this.danceCamera(ctx, me, nb, dtSec);
      }
      if (!this.vantageTarget) {
        const bx = nb ? nb.x : me.x + sunDir.x * 4;
        const bz = nb ? nb.z : me.z + sunDir.z * 4;
        const v = this.pickSideOffsetVantage(ctx, snap, bx, bz, sunDir, 8.5);
        this.sideSign = v.side;
        this.vantageTarget = { x: v.x, y: v.y, z: v.z };
        ctx.startWalk(this.vantageTarget);
      }

      const w = ctx.tickWalk(snap, me, dtSec, 1.8);
      if (w !== 'walking' || this.phaseTime > 4.5) {
        ctx.sendStop(me);
        this.phase = 'elevate';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.25, 8.0);
    }

    if (this.phase === 'watch_sunset') {
      if (!me.ridingBalloonId && ctx.ensureDryLand(snap, me, dtSec)) {
        return ctx.calmCam(0, 0.24, 7.4);
      }
      if (isDancePhase && nb) {
        this.phase = 'watch_dance';
        this.phaseTime = 0;
        return this.danceCamera(ctx, me, nb, dtSec);
      }
      if (isBalloonDone && nb) {
        this.phase = 'wrap_dance';
        this.wrapTimer = 0;
        return this.danceCamera(ctx, me, nb, dtSec);
      }
      if (dayTime >= DAY_PHASE_NIGHT_START && (!nb || this.phaseTime > 4.0)) {
        return this.finishCleanupPhase(ctx);
      }
      if (dayTime < 0.55 && dayTime > 0.05) {
        return this.finishCleanupPhase(ctx);
      }
      return overShoulderSkyCamera(ctx, me, sunYaw, -0.14, 7.6, dtSec, this.sideSign);
    }

    if (this.phase === 'watch_dance') {
      if (nb) {
        if (isBalloonDone) {
          this.phase = 'wrap_dance';
          this.wrapTimer = 0;
          ctx.memory.seenDanceBalloonId = nb.id;
        }
        return this.danceCamera(ctx, me, nb, dtSec);
      }
      return this.finishCleanupPhase(ctx);
    }

    // wrap_dance: admire cocoons gently swaying for ~3.5s, then finish cleanup
    this.wrapTimer += dtSec;
    if (this.wrapTimer >= 3.5) {
      return this.finishCleanupPhase(ctx);
    }
    if (nb) {
      return this.danceCamera(ctx, me, nb, dtSec);
    }
    return overShoulderSkyCamera(ctx, me, sunYaw, -0.14, 7.8, dtSec, this.sideSign);
  }

  private danceCamera(
    ctx: DemoContextLike,
    me: PlayerState,
    nb: NonNullable<WorldSnapshot['nightBalloon']>,
    dtSec: number
  ): DemoFrameResult {
    ctx.faceToward(me, nb.x, nb.z, dtSec);
    const angle = Math.atan2(nb.x - me.x, nb.z - me.z);
    return {
      demoCameraActive: true,
      targetYaw: angle + Math.PI + this.sideSign * 0.24,
      desiredPitch: 0.26,
      desiredDist: 11.0,
      focusPos: {
        x: me.x + (nb.x - me.x) * 0.6,
        y: (nb.anchorY ?? me.y) + 1.8,
        z: me.z + (nb.z - me.z) * 0.6,
      },
    };
  }
}

/**
 * Calm full-night contemplative option: loops Moon watching, Firefly watching, and gentle strolls until Dawn!
 */
export class NightStrollStory implements DemoStory {
  readonly id = 'night_stroll' as const;
  readonly idea: DemoIdeaKind = 'moon';

  private phase: 'walk_clearing' | 'watch_moon' | 'walk_fireflies' | 'watch_fireflies' | 'final_stroll' =
    'walk_clearing';
  private phaseTime = 0;
  private cycleCount = 0;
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
    if (!snap.nightMode && this.cycleCount >= 1) {
      return 'done';
    }

    if (this.phase === 'walk_clearing') {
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
      if (this.phaseTime >= 9.0) {
        this.targetSpot = null;
        this.phase = 'walk_fireflies';
        this.phaseTime = 0;
      }
      return overShoulderSkyCamera(ctx, me, moonYaw, -0.22, 7.2, dtSec, 1);
    }

    if (this.phase === 'walk_fireflies') {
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
      if (this.phaseTime >= 8.0) {
        this.targetSpot = ctx.findScenicWaypoint(snap, me, 5, 11);
        ctx.startWalk(this.targetSpot);
        this.phase = 'final_stroll';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.18, 6.4);
    }

    const w = ctx.tickWalk(snap, me, dtSec, 1.5);
    if (w !== 'walking' || this.phaseTime > 14) {
      ctx.sendStop(me);
      this.cycleCount++;
      this.targetSpot = null;
      this.phase = 'walk_clearing';
      this.phaseTime = 0;
    }
    return ctx.calmCam(0, 0.32, 7.4);
  }
}
