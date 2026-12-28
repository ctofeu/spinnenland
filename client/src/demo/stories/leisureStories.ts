import { MINE_RADIUS, PLACE_RADIUS, WORLD_HEIGHT } from '@shared/constants';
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
        this.befriend = new SpiderBefriendTask({ role: 'fountain', orderWork: true });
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

/**
 * Trampoline bounce story with full self-cleanup:
 * 1. Ensures web_trampoline via Trampoline Spider if missing.
 * 2. Places it, hops on, performs air trick combos, exits cleanly.
 * 3. Mines web_trampoline back into inventory!
 */
export class TrampolineStory implements DemoStory {
  readonly id = 'trampoline' as const;
  readonly idea: DemoIdeaKind = 'trampoline';

  private phase: 'ensure' | 'pick_site' | 'walk_site' | 'place' | 'hop_on' | 'bounce' | 'exit' | 'collect' =
    'ensure';
  private phaseTime = 0;
  private befriend: SpiderBefriendTask | null = null;
  private site: IntVec3 | null = null;
  private tricksDone = 0;
  private hopRetries = 0;
  private walkRetries = 0;

  isSpiderInvolved(): boolean {
    return this.phase === 'ensure';
  }

  allowsSkyInterrupt(): boolean {
    return true;
  }

  onResume(ctx: DemoContextLike): void {
    ctx.setIdea('trampoline');
  }

  step(ctx: DemoContextLike, snap: WorldSnapshot, me: PlayerState, dtSec: number): DemoFrameResult | 'done' {
    this.phaseTime += dtSec;
    ctx.setIdea('trampoline');

    if (this.phase === 'ensure') {
      if ((me.inventory.web_trampoline ?? 0) >= 1) {
        this.phase = 'pick_site';
        this.phaseTime = 0;
        return ctx.calmCam();
      }
      if (!this.befriend) {
        this.befriend = new SpiderBefriendTask({ role: 'trampoline', orderWork: true });
      }
      const res = this.befriend.step(ctx, snap, me, dtSec);
      if (res === 'done') {
        this.befriend = null;
        if ((me.inventory.web_trampoline ?? 0) < 1) return 'done';
        this.phase = 'pick_site';
        this.phaseTime = 0;
      }
      return res === 'done' ? ctx.calmCam() : res;
    }

    if (this.phase === 'pick_site') {
      const site = ctx.findFlatMeadow(snap, me, 3);
      if (!site) return 'done';
      this.site = site;
      ctx.startWalk({ x: site.x - 1.2, y: site.y, z: site.z + 0.5 });
      this.phase = 'walk_site';
      this.phaseTime = 0;
      return ctx.calmCam();
    }

    const s = this.site;
    if (!s) return 'done';

    if (this.phase === 'walk_site') {
      const w = ctx.tickWalk(snap, me, dtSec, 1.5);
      if (w !== 'walking' || this.phaseTime > 12) {
        ctx.sendStop(me);
        this.phase = 'place';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.34, 8.0);
    }

    if (this.phase === 'place') {
      if (this.phaseTime > 9) return 'done';
      if (ctx.deps.getBlock(s.x, s.y, s.z) !== 'web_trampoline') {
        if ((me.inventory.web_trampoline ?? 0) < 1) return 'done';
        if (ctx.cooldown > 0) return ctx.calmCam(0, 0.3, 8.0);
        const res = ctx.tryPlaceBlock(snap, me, s.x, s.y, s.z, 'web_trampoline');
        if (res === 'out_of_range') {
          if (this.walkRetries < 2) {
            this.walkRetries++;
            ctx.startWalk({ x: s.x - 1.0, y: s.y, z: s.z + 0.5 });
            this.phase = 'walk_site';
            this.phaseTime = 0;
            return ctx.calmCam();
          }
          return 'done';
        }
        if (res === 'failed') return 'done';
        if (res === 'sent') {
          ctx.setCooldown(0.4);
          return ctx.calmCam(0, 0.3, 8.0);
        }
        if (res === 'cleared') {
          return ctx.calmCam(0, 0.3, 8.0);
        }
      }
      ctx.startWalk({ x: s.x + 1.0, y: s.y, z: s.z + 1.0 });
      this.phase = 'hop_on';
      this.phaseTime = 0;
      return ctx.calmCam(0, 0.24, 9.5);
    }

    if (this.phase === 'hop_on') {
      if (me.onTrampolineJump) {
        ctx.sendStop(me);
        this.tricksDone = 0;
        this.phase = 'bounce';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.2, 10.5);
      }
      const w = ctx.tickWalk(snap, me, dtSec, 0.65, { allowTerrainSkills: false });
      if (w === 'stuck' || this.phaseTime > 8) {
        ctx.sendStop(me);
        this.phase = 'collect';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.24, 9.5);
    }

    if (this.phase === 'bounce') {
      if (me.onGround && !me.onTrampolineJump && this.tricksDone < 3) {
        if (this.hopRetries < 2) {
          this.hopRetries++;
          ctx.startWalk({ x: s.x + 1.0, y: s.y, z: s.z + 1.0 });
          this.phase = 'hop_on';
          this.phaseTime = 0;
          return ctx.calmCam(0, 0.24, 9.5);
        }
      }
      // 3 calm bounces including 2-trick air combos!
      if (this.tricksDone < 3 && me.onTrampolineJump && me.vy > 1.0 && ctx.cooldown <= 0) {
        if (this.tricksDone === 0) {
          ctx.deps.sendCommand({ type: 'performAirTrick', trick: 'frontflip' });
        } else if (this.tricksDone === 1) {
          ctx.deps.sendCommand({ type: 'performAirTrick', trick: 'spin' });
          ctx.deps.sendCommand({ type: 'performAirTrick', trick: 'star' });
        } else {
          ctx.deps.sendCommand({ type: 'performAirTrick', trick: 'frontflip' });
          ctx.deps.sendCommand({ type: 'performAirTrick', trick: 'spin' });
        }
        this.tricksDone++;
        ctx.setCooldown(1.25);
      }
      if ((this.tricksDone >= 3 && me.vy > 0.4) || this.phaseTime > 12) {
        ctx.deps.sendCommand({ type: 'performAirTrick', trick: 'exit', dirX: -1, dirZ: 0 });
        this.phase = 'exit';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.16, 11.2);
    }

    if (this.phase === 'exit') {
      if ((me.onGround && !me.onTrampolineJump) || this.phaseTime >= 4.0) {
        ctx.startWalk({ x: s.x - 1.2, y: s.y, z: s.z + 0.5 });
        this.phase = 'collect';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.26, 9.2);
    }

    // collect trampoline back into inventory!
    const w = ctx.tickWalk(snap, me, dtSec, 1.6);
    if (w !== 'walking' || this.phaseTime > 8) {
      if (ctx.deps.getBlock(s.x, s.y, s.z) === 'web_trampoline') {
        ctx.deps.sendCommand({ type: 'mineBlock', x: s.x, y: s.y, z: s.z });
        return ctx.calmCam(0, 0.3, 7.6);
      }
      return 'done';
    }
    return ctx.calmCam(0, 0.3, 7.8);
  }
}

export interface CloudSculptureBlueprint {
  id: 'arch' | 'heart' | 'tower' | 'spider' | 'crown';
  offsets: IntVec3[];
}

export const CLOUD_SCULPTURES: readonly CloudSculptureBlueprint[] = [
  {
    id: 'arch',
    offsets: [
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 1, z: 0 },
      { x: 0, y: 2, z: 0 },
      { x: 1, y: 2, z: 0 },
      { x: 2, y: 2, z: 0 },
      { x: 2, y: 1, z: 0 },
      { x: 2, y: 0, z: 0 },
    ],
  },
  {
    id: 'heart',
    offsets: [
      { x: 2, y: 0, z: 0 },
      { x: 1, y: 1, z: 0 },
      { x: 2, y: 1, z: 0 },
      { x: 3, y: 1, z: 0 },
      { x: 0, y: 2, z: 0 },
      { x: 1, y: 2, z: 0 },
      { x: 2, y: 2, z: 0 },
      { x: 3, y: 2, z: 0 },
      { x: 4, y: 2, z: 0 },
      { x: 1, y: 3, z: 0 },
      { x: 3, y: 3, z: 0 },
    ],
  },
  {
    id: 'tower',
    offsets: [
      { x: 0, y: 0, z: 0 },
      { x: 2, y: 0, z: 0 },
      { x: 0, y: 1, z: 0 },
      { x: 1, y: 1, z: 0 },
      { x: 2, y: 1, z: 0 },
      { x: 0, y: 2, z: 0 },
      { x: 2, y: 2, z: 0 },
      { x: 1, y: 2, z: 0 },
      { x: 1, y: 3, z: 0 },
    ],
  },
  {
    id: 'spider',
    offsets: [
      { x: 0, y: 0, z: 0 },
      { x: 2, y: 0, z: 0 },
      { x: 0, y: 0, z: 2 },
      { x: 2, y: 0, z: 2 },
      { x: 1, y: 1, z: 1 },
      { x: 0, y: 1, z: 1 },
      { x: 2, y: 1, z: 1 },
      { x: 1, y: 1, z: 0 },
      { x: 1, y: 1, z: 2 },
    ],
  },
  {
    id: 'crown',
    offsets: [
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 0, z: 0 },
      { x: 2, y: 0, z: 0 },
      { x: 3, y: 0, z: 0 },
      { x: 4, y: 0, z: 0 },
      { x: 0, y: 1, z: 0 },
      { x: 2, y: 1, z: 0 },
      { x: 4, y: 1, z: 0 },
    ],
  },
];

/**
 * Expanded balloon flight & drifting pure-cloud sculpture story with full self-cleanup:
 * 1. Ensures silk_balloon & silk_fan.
 * 2. Ascends & flies a wide scenic panoramic loop over the world / buildings.
 * 3. If walkable clouds exist, seeks a cloud island within 48 blocks, flies in 3D, lands ON it.
 * 4. Mines outer cloud voxels & builds a sculpture from the 5-piece CLOUD_SCULPTURES catalog while standing on the cloud.
 * 5. Remounts balloon, flies away so the pure-cloud sculpture drifts free, lands, collects balloon, and watches it drift!
 */
export class BalloonCloudStory implements DemoStory {
  readonly id = 'balloon_clouds' as const;
  readonly idea: DemoIdeaKind = 'balloon';

  private phase:
    | 'ensure_balloon'
    | 'ensure_fan'
    | 'place_balloon'
    | 'mount'
    | 'scenic_flight'
    | 'seek_cloud'
    | 'land_on_cloud'
    | 'mine_clouds'
    | 'build_sculpture'
    | 'remount_depart'
    | 'descend'
    | 'collect'
    | 'watch_drift' = 'ensure_balloon';
  private phaseTime = 0;
  private befriend: SpiderBefriendTask | null = null;
  private balloonId: string | null = null;
  private move3dCooldown = 0;
  private scenicWaypoints: { x: number; y: number; z: number }[] = [];
  private cloudTarget: IntVec3 | null = null;
  private sculptureBase: IntVec3 | null = null;
  private sculptureOffsets: IntVec3[] = [];
  private sculptureIdx = 0;
  private placedCount = 0;
  private departTarget: { x: number; y: number; z: number } | null = null;

  isSpiderInvolved(): boolean {
    return this.phase === 'ensure_balloon' || this.phase === 'ensure_fan';
  }

  allowsSkyInterrupt(): boolean {
    return this.phase === 'watch_drift' || this.phase === 'place_balloon';
  }

  private findCloudIsland(
    ctx: DemoContextLike,
    snap: WorldSnapshot,
    me: PlayerState,
    maxR = 48
  ): IntVec3 | null {
    const { w, d } = ctx.worldBounds(snap);
    const cx = Math.floor(me.x);
    const cz = Math.floor(me.z);
    const minX = Math.max(2, cx - maxR);
    const maxX = Math.min(w - 3, cx + maxR);
    const minZ = Math.max(2, cz - maxR);
    const maxZ = Math.min(d - 3, cz + maxR);
    let best: IntVec3 | null = null;
    let bestD2 = maxR * maxR + 1;
    for (let x = minX; x <= maxX; x++) {
      for (let z = minZ; z <= maxZ; z++) {
        const d2 = (x - cx) * (x - cx) + (z - cz) * (z - cz);
        if (d2 >= bestD2) continue;
        for (let y = WORLD_HEIGHT - 3; y >= 13; y--) {
          if (
            ctx.deps.getBlock(x, y, z) === 'cloud' &&
            ctx.deps.getBlock(x, y + 1, z) === 'air' &&
            ctx.deps.getBlock(x, y + 2, z) === 'air'
          ) {
            bestD2 = d2;
            best = { x, y, z };
            break;
          }
        }
      }
    }
    return best;
  }

  private flyToward3d(
    ctx: DemoContextLike,
    me: PlayerState,
    tx: number,
    ty: number,
    tz: number
  ): number {
    const dx = tx - me.x;
    const dy = ty - me.y;
    const dz = tz - me.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > 0.1 && this.move3dCooldown <= 0) {
      ctx.deps.sendCommand({
        type: 'move3d',
        dx: dx / dist,
        dy: dy / dist,
        dz: dz / dist,
      });
      this.move3dCooldown = 0.14;
    }
    return dist;
  }

  step(ctx: DemoContextLike, snap: WorldSnapshot, me: PlayerState, dtSec: number): DemoFrameResult | 'done' {
    this.phaseTime += dtSec;
    this.move3dCooldown = Math.max(0, this.move3dCooldown - dtSec);
    ctx.setIdea('balloon');

    if (this.phase === 'ensure_balloon') {
      if ((me.inventory.silk_balloon ?? 0) >= 1) {
        this.phase = 'ensure_fan';
        this.phaseTime = 0;
        return ctx.calmCam();
      }
      if (!this.befriend) {
        this.befriend = new SpiderBefriendTask({ role: 'balloon', orderWork: true });
      }
      const res = this.befriend.step(ctx, snap, me, dtSec);
      if (res === 'done') {
        this.befriend = null;
        if ((me.inventory.silk_balloon ?? 0) < 1) return 'done';
        this.phase = 'ensure_fan';
        this.phaseTime = 0;
      }
      return res === 'done' ? ctx.calmCam() : res;
    }

    if (this.phase === 'ensure_fan') {
      if ((me.inventory.silk_fan ?? 0) >= 1) {
        this.phase = 'place_balloon';
        this.phaseTime = 0;
        return ctx.calmCam();
      }
      if (!this.befriend) {
        this.befriend = new SpiderBefriendTask({ role: 'fan', orderWork: true });
      }
      const res = this.befriend.step(ctx, snap, me, dtSec);
      if (res === 'done') {
        this.befriend = null;
        this.phase = 'place_balloon';
        this.phaseTime = 0;
      }
      return res === 'done' ? ctx.calmCam() : res;
    }

    if (this.phase === 'place_balloon') {
      const existing = snap.balloons.find((b) => Math.hypot(b.x - me.x, b.z - me.z) < 4.5);
      if (existing) {
        this.balloonId = existing.id;
        this.phase = 'mount';
        this.phaseTime = 0;
        return ctx.calmCam();
      }
      if ((me.inventory.silk_balloon ?? 0) < 1) return 'done';
      if (ctx.cooldown <= 0) {
        ctx.deps.sendCommand({
          type: 'placeBalloon',
          x: me.x + 1.2,
          y: Math.max(1, Math.floor(me.y)),
          z: me.z,
          kind: 'silk',
        });
        ctx.setCooldown(0.45);
      }
      return ctx.calmCam(0, 0.25, 7.6);
    }

    if (this.phase === 'mount') {
      const b = snap.balloons.find((bl) => bl.id === this.balloonId);
      if (!b) return 'done';
      if (me.ridingBalloonId === b.id) {
        const { w, d } = ctx.worldBounds(snap);
        const hasFan = (me.inventory.silk_fan ?? 0) >= 1;
        this.scenicWaypoints = [];
        if (hasFan) {
          const r = Math.min(18, Math.max(10, Math.min(w, d) * 0.22));
          if (ctx.memory.currentHouse) {
            this.scenicWaypoints.push({
              x: ctx.memory.currentHouse.site.x + 0.5,
              y: 16,
              z: ctx.memory.currentHouse.site.z + 0.5,
            });
          }
          if (ctx.memory.currentFountain) {
            this.scenicWaypoints.push({
              x: ctx.memory.currentFountain.center.x + 0.5,
              y: 16,
              z: ctx.memory.currentFountain.center.z + 0.5,
            });
          }
          for (let i = 0; i < (this.scenicWaypoints.length < 2 ? 3 : 2); i++) {
            const a = (i * Math.PI * 2) / 3 + 0.4;
            this.scenicWaypoints.push({
              x: Math.max(5, Math.min(w - 6, me.x + Math.cos(a) * r)),
              y: 16,
              z: Math.max(5, Math.min(d - 6, me.z + Math.sin(a) * r)),
            });
          }
        }
        this.phase = 'scenic_flight';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.24, 12.0);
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
      if (this.phaseTime > 6) return 'done';
      return ctx.calmCam(0, 0.24, 7.8);
    }

    if (this.phase === 'scenic_flight') {
      const targetAlt = (me.inventory.silk_fan ?? 0) >= 1 ? 15.5 : 13.5;
      if (this.scenicWaypoints.length === 0) {
        if (me.y >= targetAlt || this.phaseTime > 9) {
          this.move3dStop(ctx);
          this.cloudTarget = this.findCloudIsland(ctx, snap, me, 48);
          this.phase = this.cloudTarget ? 'seek_cloud' : 'descend';
          this.phaseTime = 0;
          return ctx.calmCam(0, 0.24, 12.0);
        }
        if (this.move3dCooldown <= 0) {
          ctx.deps.sendCommand({ type: 'move3d', dx: 0, dy: 1, dz: 0 });
          this.move3dCooldown = 0.14;
        }
        return ctx.calmCam(0.05, 0.24, 12.0);
      }

      if (me.y < targetAlt - 1.5 && this.phaseTime < 8) {
        if (this.move3dCooldown <= 0) {
          ctx.deps.sendCommand({ type: 'move3d', dx: 0, dy: 1, dz: 0 });
          this.move3dCooldown = 0.14;
        }
        return ctx.calmCam(0.04, 0.24, 12.0);
      }

      const wp = this.scenicWaypoints[0];
      const dist = this.flyToward3d(ctx, me, wp.x, wp.y, wp.z);
      if (dist <= 2.4 || this.phaseTime > 12) {
        this.scenicWaypoints.shift();
        this.phaseTime = 0;
        if (this.scenicWaypoints.length === 0) {
          this.move3dStop(ctx);
          this.cloudTarget = this.findCloudIsland(ctx, snap, me, 48);
          this.phase = this.cloudTarget ? 'seek_cloud' : 'descend';
          this.phaseTime = 0;
        }
      }
      return ctx.calmCam(0.05, 0.24, 12.0);
    }

    if (this.phase === 'seek_cloud') {
      if (!this.cloudTarget) {
        this.cloudTarget = this.findCloudIsland(ctx, snap, me, 48);
      }
      if (!this.cloudTarget) {
        this.phase = 'descend';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.24, 10.5);
      }
      const hasFan = (me.inventory.silk_fan ?? 0) >= 1;
      const distH = Math.hypot(this.cloudTarget.x + 0.5 - me.x, this.cloudTarget.z + 0.5 - me.z);
      if (!hasFan && distH > 5) {
        this.phase = 'descend';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.24, 10.5);
      }
      const dist = this.flyToward3d(
        ctx,
        me,
        this.cloudTarget.x + 0.5,
        this.cloudTarget.y + 2.2,
        this.cloudTarget.z + 0.5
      );
      if (dist <= 1.8 || this.phaseTime > 16) {
        this.move3dStop(ctx);
        this.phase = 'land_on_cloud';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.22, 10.4);
    }

    if (this.phase === 'land_on_cloud') {
      const ct = this.cloudTarget;
      if (!ct) {
        this.phase = 'descend';
        this.phaseTime = 0;
        return ctx.calmCam();
      }
      if (me.y <= ct.y + 1.35 || this.phaseTime > 6) {
        this.move3dStop(ctx);
        if (me.ridingBalloonId) {
          ctx.deps.sendCommand({ type: 'dismountBalloon' });
        }
        const bp = CLOUD_SCULPTURES[ctx.memory.cloudSculptureIdx % CLOUD_SCULPTURES.length];
        ctx.memory.cloudSculptureIdx++;
        this.sculptureOffsets = [...bp.offsets];
        this.sculptureIdx = 0;
        this.placedCount = 0;
        this.sculptureBase = { x: ct.x + 1, y: ct.y + 1, z: ct.z };
        this.phase = (me.inventory.cloud ?? 0) >= this.sculptureOffsets.length ? 'build_sculpture' : 'mine_clouds';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.2, 8.8);
      }
      if (this.move3dCooldown <= 0) {
        ctx.deps.sendCommand({ type: 'move3d', dx: 0, dy: -1, dz: 0 });
        this.move3dCooldown = 0.14;
      }
      return ctx.calmCam(0, 0.22, 9.6);
    }

    if (this.phase === 'mine_clouds') {
      if ((me.inventory.cloud ?? 0) >= this.sculptureOffsets.length || this.phaseTime > 10) {
        this.phase = 'build_sculpture';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.2, 9.2);
      }
      const px = Math.floor(me.x);
      const py = Math.floor(me.y);
      const pz = Math.floor(me.z);
      const rMine = Math.floor(MINE_RADIUS);
      let cloudPos: IntVec3 | null = null;
      let bestMineD2 = rMine * rMine + 1;
      for (let dx = -rMine; dx <= rMine; dx++) {
        for (let dz = -rMine; dz <= rMine; dz++) {
          const d2 = dx * dx + dz * dz;
          if (d2 >= bestMineD2) continue;
          const x = px + dx;
          const z = pz + dz;
          for (let y = 13; y <= WORLD_HEIGHT - 2; y++) {
            if (x === px && z === pz && y === py - 1) continue;
            if (ctx.deps.getBlock(x, y, z) === 'cloud') {
              bestMineD2 = d2;
              cloudPos = { x, y, z };
              break;
            }
          }
        }
      }
      if (!cloudPos) {
        this.phase = 'build_sculpture';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.2, 9.2);
      }
      if (ctx.cooldown <= 0) {
        ctx.deps.sendCommand({ type: 'mineBlock', x: cloudPos.x, y: cloudPos.y, z: cloudPos.z });
        ctx.setCooldown(0.4);
      }
      return ctx.calmCam(0, 0.2, 8.8);
    }

    if (this.phase === 'build_sculpture') {
      if (
        !this.sculptureBase ||
        this.sculptureIdx >= this.sculptureOffsets.length ||
        (me.inventory.cloud ?? 0) < 1 ||
        this.phaseTime > 18
      ) {
        this.departTarget = { x: me.x + 6, y: me.y + 2.5, z: me.z + 2 };
        this.phase = 'remount_depart';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.22, 10.0);
      }
      if (ctx.cooldown > 0) return ctx.calmCam(0, 0.16, 9.6);
      const off = this.sculptureOffsets[this.sculptureIdx];
      const tx = this.sculptureBase.x + off.x;
      const ty = this.sculptureBase.y + off.y;
      const tz = this.sculptureBase.z + off.z;
      const res = ctx.tryPlaceBlock(snap, me, tx, ty, tz, 'cloud', { clearSoft: false });
      if (res === 'sent' || res === 'placed') {
        this.placedCount++;
        this.sculptureIdx++;
        ctx.setCooldown(0.45);
      } else if (res === 'failed' || res === 'out_of_range') {
        this.sculptureIdx++;
      }
      return ctx.calmCam(0, 0.16, 9.8);
    }

    if (this.phase === 'remount_depart') {
      const b =
        (this.balloonId ? snap.balloons.find((bl) => bl.id === this.balloonId) : undefined) ??
        snap.balloons.find((bl) => Math.hypot(bl.x - me.x, bl.z - me.z) < 8);
      if (!me.ridingBalloonId) {
        if (b) {
          this.balloonId = b.id;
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
          if (this.phaseTime > 5) {
            this.phase = 'descend';
            this.phaseTime = 0;
          }
          return ctx.calmCam(0, 0.24, 9.2);
        }
        if ((me.inventory.silk_balloon ?? 0) >= 1 && this.phaseTime < 3) {
          if (ctx.cooldown <= 0) {
            ctx.deps.sendCommand({
              type: 'placeBalloon',
              x: me.x + 1.0,
              y: Math.max(1, Math.floor(me.y)),
              z: me.z,
              kind: 'silk',
            });
            ctx.setCooldown(0.45);
          }
          return ctx.calmCam(0, 0.24, 9.2);
        }
        this.phase = 'descend';
        this.phaseTime = 0;
        return ctx.calmCam();
      }
      const dtgt = this.departTarget ?? { x: me.x + 6, y: me.y + 2.5, z: me.z };
      const dist = this.flyToward3d(ctx, me, dtgt.x, dtgt.y, dtgt.z);
      if (dist <= 2.0 || this.phaseTime > 10) {
        this.move3dStop(ctx);
        this.phase = 'descend';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.24, 10.8);
    }

    if (this.phase === 'descend') {
      const groundY = ctx.findSurfaceY(Math.floor(me.x), Math.floor(me.z));
      if (!me.ridingBalloonId || me.y <= groundY + 1.8 || this.phaseTime > 16) {
        this.move3dStop(ctx);
        if (me.ridingBalloonId) {
          ctx.deps.sendCommand({ type: 'dismountBalloon' });
        }
        this.phase = 'collect';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.25, 7.6);
      }
      if (this.move3dCooldown <= 0) {
        ctx.deps.sendCommand({ type: 'move3d', dx: 0, dy: -1, dz: 0 });
        this.move3dCooldown = 0.14;
      }
      return ctx.calmCam(0, 0.24, 8.8);
    }

    if (this.phase === 'collect') {
      const b = this.balloonId ? snap.balloons.find((bl) => bl.id === this.balloonId) : undefined;
      if (b && this.phaseTime < 6) {
        if (ctx.cooldown <= 0) {
          ctx.deps.sendCommand({ type: 'collectBalloon', balloonId: b.id });
          ctx.setCooldown(0.45);
        }
        return ctx.calmCam(0, 0.24, 7.4);
      }
      if (this.placedCount > 0 && this.sculptureBase) {
        this.phase = 'watch_drift';
        this.phaseTime = 0;
        return ctx.calmCam(0, -0.22, 8.0);
      }
      return 'done';
    }

    // watch_drift: offset skyward camera to watch the pure-cloud sculpture drift free!
    const sb = this.sculptureBase!;
    const driftX = sb.x + this.phaseTime * 0.45;
    const lookYaw = Math.atan2(driftX - me.x, sb.z - me.z);
    if (this.phaseTime >= 6.5) {
      return 'done';
    }
    ctx.faceToward(me, driftX, sb.z, dtSec);
    return {
      demoCameraActive: true,
      targetYaw: lookYaw + Math.PI + 0.16,
      desiredPitch: -0.2,
      desiredDist: 8.6,
      focusPos: {
        x: me.x + (driftX - me.x) * 0.45,
        y: Math.max(me.y + 1.5, sb.y - 1.0),
        z: me.z + (sb.z - me.z) * 0.45,
      },
    };
  }

  private move3dStop(ctx: DemoContextLike): void {
    ctx.deps.sendCommand({ type: 'move3d', dx: 0, dy: 0, dz: 0 });
  }
}
