import { DAY_PHASE_DAWN_START, MINE_RADIUS } from '@shared/constants';
import type { IntVec3, PlayerState, WorldSnapshot } from '@shared/types';
import type { DemoIdeaKind } from '../../thoughtBubbles';
import { SpiderBefriendTask } from '../tasks';
import type { DemoContextLike, DemoFrameResult, DemoStory } from '../types';

/**
 * Sleeps through the night (18× fast-forward) until dawn (0.935).
 * If a built house exists, walks inside (opening its door) and places the sleeping_bag indoors!
 * Outdoor temporary sleeping bags are reclaimed back into inventory upon waking.
 */
export class NightSleepStory implements DemoStory {
  readonly id = 'night_sleep' as const;
  readonly idea: DemoIdeaKind = 'night';

  private phase: 'choose_spot' | 'walk_spot' | 'open_door' | 'place_bed' | 'sleep' | 'wake_cleanup' =
    'choose_spot';
  private phaseTime = 0;
  private bedSpot: IntVec3 | null = null;
  private isHouseBed = false;
  private walkRetries = 0;

  isSpiderInvolved(): boolean {
    return false;
  }

  allowsSkyInterrupt(): boolean {
    return true;
  }

  step(ctx: DemoContextLike, snap: WorldSnapshot, me: PlayerState, dtSec: number): DemoFrameResult | 'done' {
    this.phaseTime += dtSec;
    ctx.setIdea('night');

    const dayTime = snap.dayTime ?? 0.75;

    if (this.phase === 'choose_spot') {
      const house = ctx.memory.currentHouse;
      if (house) {
        this.isHouseBed = true;
        if (
          house.bedSpot &&
          ctx.deps.getBlock(house.bedSpot.x, house.bedSpot.y, house.bedSpot.z) === 'sleeping_bag'
        ) {
          this.bedSpot = house.bedSpot;
          ctx.startWalk({ x: house.bedSpot.x + 0.5, y: house.bedSpot.y, z: house.bedSpot.z + 0.5 });
          this.phase = 'open_door';
          this.phaseTime = 0;
          return ctx.calmCam();
        }
        if ((me.inventory.sleeping_bag ?? 0) < 1) return 'done';
        this.bedSpot = { ...house.interiorSpot };
        ctx.startWalk({ x: this.bedSpot.x + 0.5, y: this.bedSpot.y, z: this.bedSpot.z + 0.5 });
        this.phase = 'open_door';
        this.phaseTime = 0;
        return ctx.calmCam();
      }

      if ((me.inventory.sleeping_bag ?? 0) < 1) return 'done';
      const meadow = ctx.findFlatMeadow(snap, me, 1);
      if (!meadow) return 'done';
      this.bedSpot = meadow;
      this.isHouseBed = false;
      ctx.startWalk({ x: meadow.x + 1.1, y: meadow.y, z: meadow.z + 0.5 });
      this.phase = 'walk_spot';
      this.phaseTime = 0;
      return ctx.calmCam();
    }

    if (!this.bedSpot) return 'done';

    if (this.phase === 'open_door') {
      const house = ctx.memory.currentHouse;
      const door = house?.placedBlocks.find((b) => b.item === 'wood_door');
      if (door) {
        const dDoor = Math.hypot(door.x + 0.5 - me.x, door.z + 0.5 - me.z);
        if (dDoor <= MINE_RADIUS - 0.3) {
          ctx.deps.sendCommand({
            type: 'interact',
            x: door.x,
            y: door.y,
            z: door.z,
            targetType: 'block',
          });
          this.phase = 'walk_spot';
          this.phaseTime = 0;
          return ctx.calmCam(0, 0.28, 6.2);
        }
        ctx.startWalk({ x: door.x + 0.5, y: door.y, z: door.z + 1.2 });
        const w = ctx.tickWalk(snap, me, dtSec, 1.8);
        if (w !== 'walking' || this.phaseTime > 10) {
          this.phase = 'walk_spot';
          this.phaseTime = 0;
        }
        return ctx.calmCam(0, 0.32, 7.0);
      }
      this.phase = 'walk_spot';
      this.phaseTime = 0;
    }

    if (this.phase === 'walk_spot') {
      const w = ctx.tickWalk(snap, me, dtSec, 1.6);
      if (w !== 'walking' || this.phaseTime > 12) {
        ctx.sendStop(me);
        this.phase = 'place_bed';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.3, 6.4);
    }

    if (this.phase === 'place_bed') {
      if (this.phaseTime > 9) return 'done';
      if (ctx.deps.getBlock(this.bedSpot.x, this.bedSpot.y, this.bedSpot.z) !== 'sleeping_bag') {
        if ((me.inventory.sleeping_bag ?? 0) < 1) return 'done';
        if (ctx.cooldown > 0) return ctx.calmCam(0, 0.28, 5.6);
        const res = ctx.tryPlaceBlock(snap, me, this.bedSpot.x, this.bedSpot.y, this.bedSpot.z, 'sleeping_bag');
        if (res === 'out_of_range') {
          if (this.walkRetries < 2) {
            this.walkRetries++;
            ctx.startWalk({ x: this.bedSpot.x + 1.2, y: this.bedSpot.y, z: this.bedSpot.z + 0.5 });
            this.phase = 'walk_spot';
            this.phaseTime = 0;
            return ctx.calmCam();
          }
          return 'done';
        }
        if (res === 'failed') return 'done';
        if (res === 'sent') {
          ctx.setCooldown(0.4);
          return ctx.calmCam(0, 0.28, 5.6);
        }
        if (res === 'cleared') {
          return ctx.calmCam(0, 0.28, 5.6);
        }
      }
      if (this.isHouseBed && ctx.memory.currentHouse) {
        ctx.memory.currentHouse.bedSpot = { ...this.bedSpot };
      }
      // Go to sleep!
      if (!me.sleeping) {
        ctx.deps.sendCommand({
          type: 'interact',
          x: this.bedSpot.x,
          y: this.bedSpot.y,
          z: this.bedSpot.z,
          targetType: 'block',
        });
      }
      this.phase = 'sleep';
      this.phaseTime = 0;
      return ctx.calmCam(0.04, 0.36, 5.8);
    }

    if (this.phase === 'sleep') {
      if (dayTime >= DAY_PHASE_DAWN_START || dayTime < 0.05 || (!snap.nightMode && this.phaseTime > 8)) {
        if (me.sleeping) {
          ctx.deps.sendCommand({ type: 'moveDir', dx: 0, dz: 0, forward: 0, turn: 0 });
        }
        this.phase = 'wake_cleanup';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0.04, 0.38, 6.2);
    }

    // wake_cleanup: keep house bed permanently in house, reclaim temporary outdoor bed
    if (!this.isHouseBed && ctx.deps.getBlock(this.bedSpot.x, this.bedSpot.y, this.bedSpot.z) === 'sleeping_bag') {
      ctx.deps.sendCommand({
        type: 'mineBlock',
        x: this.bedSpot.x,
        y: this.bedSpot.y,
        z: this.bedSpot.z,
      });
      return ctx.calmCam(0, 0.3, 6.0);
    }
    return 'done';
  }
}

/**
 * Befriends the nocturnal Glow Spider using a glow_mushroom,
 * commissions a firefly_lamp once (if player doesn't own one yet),
 * and enjoys a calm nighttime stroll together.
 */
export class NightGlowSpiderStory implements DemoStory {
  readonly id = 'night_glow_spider' as const;
  readonly idea: DemoIdeaKind = 'lamp';

  private phase: 'befriend' | 'stroll' | 'pet' = 'befriend';
  private phaseTime = 0;
  private befriend: SpiderBefriendTask | null = null;
  private strollLegs = 2;

  isSpiderInvolved(): boolean {
    return true;
  }

  allowsSkyInterrupt(): boolean {
    return true;
  }

  step(ctx: DemoContextLike, snap: WorldSnapshot, me: PlayerState, dtSec: number): DemoFrameResult | 'done' {
    this.phaseTime += dtSec;

    if (this.phase === 'befriend') {
      ctx.setIdea('lamp');
      if (!this.befriend) {
        this.befriend = new SpiderBefriendTask({
          nocturnal: true,
          role: 'firefly_lamp',
          task: 'firefly_lamp',
          orderWork: (me.inventory.firefly_lamp ?? 0) < 1,
          loopWork: false,
        });
      }
      const res = this.befriend.step(ctx, snap, me, dtSec);
      if (res === 'done') {
        if (!me.personalSpiderId) return 'done';
        ctx.setIdea('walk');
        ctx.startWalk(ctx.findScenicWaypoint(snap, me, 5, 10));
        this.phase = 'stroll';
        this.phaseTime = 0;
      }
      return res === 'done' ? ctx.calmCam() : res;
    }

    const myPet = me.personalSpiderId
      ? snap.personalSpiders.find((s) => s.id === me.personalSpiderId) ?? null
      : null;
    if (!myPet) return 'done';

    if (this.phase === 'stroll') {
      const w = ctx.tickWalk(snap, me, dtSec, 1.5);
      if (w !== 'walking' || this.phaseTime > 12) {
        ctx.sendStop(me);
        this.phase = 'pet';
        this.phaseTime = 0;
        ctx.deps.sendCommand({ type: 'petSpider' });
        ctx.setIdea('pet');
      }
      return ctx.calmCam(0.04, 0.3, 7.2);
    }

    ctx.faceToward(me, myPet.x, myPet.z, dtSec);
    if (this.phaseTime >= 3.5) {
      this.strollLegs--;
      const dayTime = snap.dayTime ?? 0.78;
      const keepNightGoing =
        Boolean(snap.nightMode) && dayTime < DAY_PHASE_DAWN_START && dayTime >= 0.05;
      if (!keepNightGoing && this.strollLegs <= 0) return 'done';
      ctx.setIdea('walk');
      ctx.startWalk(ctx.findScenicWaypoint(snap, me, 5, 11));
      this.phase = 'stroll';
      this.phaseTime = 0;
    }
    return ctx.calmCam(0, 0.24, 5.8);
  }
}
