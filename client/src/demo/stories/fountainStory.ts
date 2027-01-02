import { MINE_RADIUS, PLACE_RADIUS } from '@shared/constants';
import type { IntVec3, PlayerState, WorldSnapshot } from '@shared/types';
import type { DemoIdeaKind } from '../../thoughtBubbles';
import { SpiderBefriendTask } from '../tasks';
import type { DemoContextLike, DemoFrameResult, DemoStory } from '../types';

/**
 * Fountain & canal story (persistent, like houses!):
 * 1. If a previous demo fountain exists, dismantles it first (mines source at c.y - 1 & refills trench with dirt).
 * 2. Ensures water source item via Fountain Spider if missing.
 * 3. Excavates 3×3 basin + 4-block canal, places water source INSIDE the basin (c.y - 1),
 *    toggles strength & enjoys calmly on dry land, leaving it flowing until the next fountain!
 */
export class FountainStory implements DemoStory {
  readonly id = 'fountain' as const;
  readonly idea: DemoIdeaKind = 'fountain';

  private phase:
    | 'dismantle_old'
    | 'drain_old'
    | 'refill_old'
    | 'relocate_walk'
    | 'ensure'
    | 'pick_site'
    | 'walk_site'
    | 'excavate'
    | 'place'
    | 'enjoy' = 'dismantle_old';
  private phaseTime = 0;
  private placeWalkStarted = false;
  private befriend: SpiderBefriendTask | null = null;
  private center: IntVec3 | null = null;
  private oldCenter: IntVec3 | null = null;
  private digQueue: IntVec3[] = [];
  private dugBlocks: IntVec3[] = [];
  private refillQueue: IntVec3[] = [];

  isSpiderInvolved(): boolean {
    return this.phase === 'ensure';
  }

  allowsSkyInterrupt(): boolean {
    return true;
  }

  onResume(ctx: DemoContextLike): void {
    ctx.setIdea('fountain');
  }

  step(ctx: DemoContextLike, snap: WorldSnapshot, me: PlayerState, dtSec: number): DemoFrameResult | 'done' {
    this.phaseTime += dtSec;
    ctx.setIdea('fountain');

    // --- 0. Dismantle previous demo fountain first ---
    if (this.phase === 'dismantle_old') {
      const old = ctx.memory.currentFountain;
      if (!old) {
        this.phase = 'ensure';
        this.phaseTime = 0;
      } else {
        this.oldCenter = { ...old.center };
        const sx = old.center.x;
        const sy = old.center.y - 1;
        const sz = old.center.z;
        if (ctx.deps.getBlock(sx, sy, sz) === 'water') {
          const d = Math.hypot(sx + 0.5 - me.x, sz + 0.5 - me.z);
          if (d > MINE_RADIUS - 0.4) {
            ctx.startWalk({ x: sx + 0.5, y: old.center.y, z: sz + 2.6 });
            ctx.tickWalk(snap, me, dtSec, 1.8);
            return ctx.calmCam(0, 0.32, 7.8);
          }
          ctx.deps.sendCommand({ type: 'mineBlock', x: sx, y: sy, z: sz });
          return ctx.calmCam(0, 0.32, 7.6);
        }
        this.refillQueue = [...old.dugBlocks];
        this.center = old.center;
        this.phase = 'drain_old';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.32, 7.4);
      }
    }

    if (this.phase === 'drain_old') {
      if (this.phaseTime >= 1.5) {
        this.phase = 'refill_old';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.32, 7.4);
    }

    if (this.phase === 'refill_old') {
      const old = ctx.memory.currentFountain;
      const baseY = old?.center.y ?? me.y;
      while (this.refillQueue.length > 0) {
        const target = this.refillQueue[0];
        const cur = ctx.deps.getBlock(target.x, target.y, target.z);
        if (cur !== 'air' && cur !== 'water_flow') {
          this.refillQueue.shift();
          continue;
        }
        const item = ctx.pickTempBuildItem(me);
        if (!item) break;
        const d = Math.hypot(target.x + 0.5 - me.x, target.z + 0.5 - me.z);
        if (d > PLACE_RADIUS - 0.4) {
          ctx.startWalk({ x: target.x + 0.5, y: baseY, z: target.z + 2.2 });
          ctx.tickWalk(snap, me, dtSec, 1.8);
          return ctx.calmCam();
        }
        if (ctx.cooldown <= 0) {
          ctx.deps.sendCommand({ type: 'placeBlock', x: target.x, y: target.y, z: target.z, item });
          this.refillQueue.shift();
          ctx.setCooldown(0.28);
        }
        return ctx.calmCam(0.04, 0.32, 7.6);
      }
      ctx.memory.currentFountain = null;
      this.center = null;
      if (this.oldCenter) {
        ctx.startWalk(ctx.findScenicWaypoint(snap, me, 14, 22));
        this.phase = 'relocate_walk';
      } else {
        this.phase = 'ensure';
      }
      this.phaseTime = 0;
      return ctx.calmCam();
    }

    if (this.phase === 'relocate_walk') {
      const w = ctx.tickWalk(snap, me, dtSec, 2.2);
      if (w !== 'walking' || this.phaseTime > 14) {
        ctx.sendStop(me);
        this.phase = 'ensure';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.34, 8.2);
    }

    if (this.phase === 'ensure') {
      if ((me.inventory.water ?? 0) >= 1) {
        this.phase = 'pick_site';
        this.phaseTime = 0;
        return ctx.calmCam();
      }
      if (!this.befriend) {
        this.befriend = new SpiderBefriendTask({ role: 'play', task: 'water', orderWork: true });
      }
      const res = this.befriend.step(ctx, snap, me, dtSec);
      if (res === 'done') {
        this.befriend = null;
        if ((me.inventory.water ?? 0) < 1) return 'done';
        this.phase = 'pick_site';
        this.phaseTime = 0;
      }
      return res === 'done' ? ctx.calmCam() : res;
    }

    if (this.phase === 'pick_site') {
      const excludeOld = this.oldCenter
        ? { x: this.oldCenter.x, z: this.oldCenter.z, dist: 14 }
        : ctx.memory.currentHouse
          ? { x: ctx.memory.currentHouse.site.x, z: ctx.memory.currentHouse.site.z, dist: 9 }
          : null;
      let site = ctx.findFlatMeadow(snap, me, 4, excludeOld);
      if (!site && excludeOld) {
        const fallbackExclude = ctx.memory.currentHouse
          ? { x: ctx.memory.currentHouse.site.x, z: ctx.memory.currentHouse.site.z, dist: 9 }
          : null;
        site = ctx.findFlatMeadow(snap, me, 4, fallbackExclude);
      }
      if (!site) return 'done';
      this.center = site;
      this.digQueue = [];
      this.dugBlocks = [];
      // 3×3 basin
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          this.digQueue.push({ x: site.x + dx, y: site.y - 1, z: site.z + dz });
        }
      }
      // 4-block canal extending +X
      for (let i = 2; i <= 5; i++) {
        this.digQueue.push({ x: site.x + i, y: site.y - 1, z: site.z });
      }
      ctx.startWalk({ x: site.x + 0.5, y: site.y, z: site.z + 3.2 });
      this.phase = 'walk_site';
      this.phaseTime = 0;
      return ctx.calmCam();
    }

    const c = this.center;
    if (!c) return 'done';

    if (this.phase === 'walk_site') {
      const w = ctx.tickWalk(snap, me, dtSec, 2.0);
      if (w !== 'walking' || this.phaseTime > 12) {
        ctx.sendStop(me);
        this.phase = 'excavate';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.34, 8.2);
    }

    if (this.phase === 'excavate') {
      if (this.digQueue.length === 0) {
        this.phase = 'place';
        this.phaseTime = 0;
        return ctx.calmCam();
      }
      const target = this.digQueue[0];
      const d = Math.hypot(target.x + 0.5 - me.x, target.z + 0.5 - me.z);
      if (d > MINE_RADIUS - 0.5) {
        ctx.startWalk({ x: target.x + 0.5, y: c.y, z: target.z + 2.2 });
        ctx.tickWalk(snap, me, dtSec, 1.8);
        return ctx.calmCam(0, 0.32, 7.6);
      }
      if (ctx.cooldown <= 0) {
        if (ctx.deps.getBlock(target.x, target.y, target.z) !== 'air') {
          ctx.deps.sendCommand({ type: 'mineBlock', x: target.x, y: target.y, z: target.z });
          this.dugBlocks.push(target);
        }
        this.digQueue.shift();
        ctx.setCooldown(0.32);
      }
      return ctx.calmCam(0.04, 0.34, 7.8);
    }

    if (this.phase === 'place') {
      if (this.phaseTime > 9) return 'done';
      // Place water source directly INSIDE the excavated basin (c.y - 1), NOT floating above it!
      const basinY = c.y - 1;
      if (ctx.deps.getBlock(c.x, basinY, c.z) !== 'water') {
        if ((me.inventory.water ?? 0) < 1) return 'done';
        if (ctx.cooldown > 0) return ctx.calmCam(0, 0.3, 7.6);
        const res = ctx.tryPlaceBlock(snap, me, c.x, basinY, c.z, 'water');
        if (res === 'out_of_range') {
          if (this.phaseTime > 8) return 'done';
          if (!this.placeWalkStarted) {
            ctx.startWalk({ x: c.x + 0.5, y: c.y, z: c.z + 2.0 });
            this.placeWalkStarted = true;
          }
          const w = ctx.tickWalk(snap, me, dtSec, 1.4);
          if (w !== 'walking') {
            this.placeWalkStarted = false;
          }
          return ctx.calmCam();
        }
        this.placeWalkStarted = false;
        if (res === 'failed') return 'done';
        if (res === 'sent') {
          ctx.setCooldown(0.45);
          return ctx.calmCam(0, 0.3, 7.6);
        }
        if (res === 'cleared') {
          return ctx.calmCam(0, 0.3, 7.6);
        }
      }
      // Bump fountain strength to enjoy flowing stream & persist in memory until next fountain!
      ctx.deps.sendCommand({ type: 'interact', x: c.x, y: basinY, z: c.z, targetType: 'block' });
      ctx.memory.currentFountain = { center: { ...c }, dugBlocks: [...this.dugBlocks] };
      this.placeWalkStarted = false;
      this.phase = 'enjoy';
      this.phaseTime = 0;
      return ctx.calmCam(0.06, 0.28, 7.8);
    }

    // enjoy calmly on dry bank; fountain stays active until a new fountain is built!
    if (ctx.ensureDryLand(snap, me, dtSec)) {
      return ctx.calmCam(0.04, 0.28, 8.0);
    }
    ctx.faceToward(me, c.x + 0.5, c.z + 0.5, dtSec);
    if (this.phaseTime >= 7.5) {
      return 'done';
    }
    return ctx.calmCam(0.08, 0.26, 8.4);
  }
}

