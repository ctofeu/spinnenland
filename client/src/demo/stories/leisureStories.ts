import { MINE_RADIUS, PLACE_RADIUS } from '@shared/constants';
import type { AirTrick, IntVec3, PlayerState, WorldSnapshot } from '@shared/types';
import type { DemoIdeaKind } from '../../thoughtBubbles';
import { SpiderBefriendTask } from '../tasks';
import type { DemoContextLike, DemoFrameResult, DemoStory } from '../types';

/**
 * Fountain & canal mini-story with full self-cleanup:
 * 1. Ensures water source item via Fountain Spider if missing.
 * 2. Excavates 3×3 basin + 4-block canal, places fountain & toggles strength & enjoys.
 * 3. Mines water source back into inventory and refills every excavated voxel with dirt!
 */
export class FountainStory implements DemoStory {
  readonly id = 'fountain' as const;
  readonly idea: DemoIdeaKind = 'fountain';

  private phase: 'ensure' | 'pick_site' | 'walk_site' | 'excavate' | 'place' | 'enjoy' | 'mine_source' | 'drain' | 'refill' =
    'ensure';
  private phaseTime = 0;
  private befriend: SpiderBefriendTask | null = null;
  private center: IntVec3 | null = null;
  private digQueue: IntVec3[] = [];
  private dugBlocks: IntVec3[] = [];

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
      const exclude = ctx.memory.currentHouse
        ? { x: ctx.memory.currentHouse.site.x, z: ctx.memory.currentHouse.site.z, dist: 9 }
        : null;
      const site = ctx.findFlatMeadow(snap, me, 4, exclude);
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
      const d = Math.hypot(c.x + 0.5 - me.x, c.z + 0.5 - me.z);
      if (d > PLACE_RADIUS - 0.5) {
        ctx.startWalk({ x: c.x + 0.5, y: c.y, z: c.z + 2.8 });
        ctx.tickWalk(snap, me, dtSec, 1.6);
        return ctx.calmCam();
      }
      if (ctx.deps.getBlock(c.x, c.y, c.z) !== 'water') {
        if ((me.inventory.water ?? 0) < 1) {
          this.phase = 'refill';
          return ctx.calmCam();
        }
        ctx.deps.sendCommand({ type: 'placeBlock', x: c.x, y: c.y, z: c.z, item: 'water' });
        ctx.setCooldown(0.5);
        return ctx.calmCam(0, 0.3, 7.6);
      }
      // Bump fountain strength to enjoy flowing stream
      ctx.deps.sendCommand({ type: 'interact', x: c.x, y: c.y, z: c.z, targetType: 'block' });
      this.phase = 'enjoy';
      this.phaseTime = 0;
      return ctx.calmCam(0.06, 0.28, 7.8);
    }

    if (this.phase === 'enjoy') {
      ctx.faceToward(me, c.x + 0.5, c.z + 0.5, dtSec);
      if (this.phaseTime >= 7.0) {
        this.phase = 'mine_source';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0.09, 0.26, 8.2);
    }

    if (this.phase === 'mine_source') {
      const d = Math.hypot(c.x + 0.5 - me.x, c.z + 0.5 - me.z);
      if (d > MINE_RADIUS - 0.5) {
        ctx.startWalk({ x: c.x + 0.5, y: c.y, z: c.z + 2.6 });
        ctx.tickWalk(snap, me, dtSec, 1.6);
        return ctx.calmCam();
      }
      if (ctx.deps.getBlock(c.x, c.y, c.z) === 'water') {
        ctx.deps.sendCommand({ type: 'mineBlock', x: c.x, y: c.y, z: c.z });
        return ctx.calmCam();
      }
      this.phase = 'drain';
      this.phaseTime = 0;
      return ctx.calmCam();
    }

    if (this.phase === 'drain') {
      if (this.phaseTime >= 1.5) {
        this.phase = 'refill';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.32, 7.4);
    }

    // refill basin & canal with dirt so meadow heals naturally!
    while (this.dugBlocks.length > 0) {
      const target = this.dugBlocks[0];
      const cur = ctx.deps.getBlock(target.x, target.y, target.z);
      if (cur !== 'air' && cur !== 'water_flow') {
        this.dugBlocks.shift();
        continue;
      }
      const item = ctx.pickTempBuildItem(me);
      if (!item) return 'done';
      const d = Math.hypot(target.x + 0.5 - me.x, target.z + 0.5 - me.z);
      if (d > PLACE_RADIUS - 0.4) {
        ctx.startWalk({ x: target.x + 0.5, y: c.y, z: target.z + 2.2 });
        ctx.tickWalk(snap, me, dtSec, 1.8);
        return ctx.calmCam();
      }
      if (ctx.cooldown <= 0) {
        ctx.deps.sendCommand({
          type: 'placeBlock',
          x: target.x,
          y: target.y,
          z: target.z,
          item,
        });
        this.dugBlocks.shift();
        ctx.setCooldown(0.28);
      }
      return ctx.calmCam(0.04, 0.32, 7.6);
    }

    return 'done';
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
  private tricksLeft = 3;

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
      if (ctx.deps.getBlock(s.x, s.y, s.z) !== 'web_trampoline') {
        if ((me.inventory.web_trampoline ?? 0) < 1) return 'done';
        ctx.deps.sendCommand({
          type: 'placeBlock',
          x: s.x,
          y: s.y,
          z: s.z,
          item: 'web_trampoline',
        });
        return ctx.calmCam(0, 0.3, 8.0);
      }
      ctx.startWalk({ x: s.x + 1.0, y: s.y, z: s.z + 1.0 });
      this.phase = 'hop_on';
      this.phaseTime = 0;
      return ctx.calmCam(0, 0.24, 9.5);
    }

    if (this.phase === 'hop_on') {
      const w = ctx.tickWalk(snap, me, dtSec, 1.0);
      if (me.onTrampolineJump || w !== 'walking' || this.phaseTime > 6) {
        this.phase = 'bounce';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.22, 10.5);
    }

    if (this.phase === 'bounce') {
      const tricks: AirTrick[] = ['frontflip', 'spin', 'star'];
      if (this.tricksLeft > 0 && ctx.cooldown <= 0) {
        const trick = tricks[this.tricksLeft % tricks.length];
        ctx.deps.sendCommand({ type: 'performAirTrick', trick });
        this.tricksLeft--;
        ctx.setCooldown(2.0);
      }
      if (this.tricksLeft <= 0 && this.phaseTime > 6.5) {
        ctx.deps.sendCommand({ type: 'performAirTrick', trick: 'exit', dirX: -1, dirZ: 0 });
        this.phase = 'exit';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0.06, 0.14, 11.2);
    }

    if (this.phase === 'exit') {
      if (this.phaseTime >= 2.2) {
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

/**
 * Balloon flight & drifting pure-cloud sculpture story with full self-cleanup:
 * 1. Ensures silk_balloon (and silk_fan if a fan spider is available).
 * 2. Places balloon, flies up to clouds (y >= 12.5) with throttled move3d.
 * 3. Mines a few cloud blocks, builds a small PURE-CLOUD sculpture (no non-cloud blocks touching!).
 * 4. Flies down, dismounts, collects balloon back into inventory, watches sculpture drift away!
 */
export class BalloonCloudStory implements DemoStory {
  readonly id = 'balloon_clouds' as const;
  readonly idea: DemoIdeaKind = 'balloon';

  private phase:
    | 'ensure_balloon'
    | 'ensure_fan'
    | 'place_balloon'
    | 'mount'
    | 'ascend'
    | 'mine_clouds'
    | 'build_sculpture'
    | 'descend'
    | 'collect'
    | 'watch_drift' = 'ensure_balloon';
  private phaseTime = 0;
  private befriend: SpiderBefriendTask | null = null;
  private balloonId: string | null = null;
  private move3dCooldown = 0;
  private sculptureBase: IntVec3 | null = null;
  private sculptureOffsets: IntVec3[] = [
    { x: 0, y: 0, z: 0 },
    { x: 1, y: 0, z: 0 },
    { x: -1, y: 0, z: 0 },
    { x: 0, y: 1, z: 0 },
    { x: 0, y: 2, z: 0 },
  ];
  private placedCount = 0;

  isSpiderInvolved(): boolean {
    return this.phase === 'ensure_balloon' || this.phase === 'ensure_fan';
  }

  allowsSkyInterrupt(): boolean {
    return this.phase === 'watch_drift' || this.phase === 'place_balloon';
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
      ctx.deps.sendCommand({
        type: 'placeBalloon',
        x: me.x + 1.2,
        y: Math.max(1, Math.floor(me.y)),
        z: me.z,
        kind: 'silk',
      });
      return ctx.calmCam(0, 0.25, 7.6);
    }

    if (this.phase === 'mount') {
      const b = snap.balloons.find((bl) => bl.id === this.balloonId);
      if (!b) return 'done';
      if (me.ridingBalloonId === b.id) {
        this.phase = 'ascend';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.16, 8.6);
      }
      ctx.deps.sendCommand({
        type: 'interact',
        x: b.x,
        y: b.y,
        z: b.z,
        targetType: 'balloon',
        targetId: b.id,
      });
      if (this.phaseTime > 6) return 'done';
      return ctx.calmCam(0, 0.24, 7.8);
    }

    if (this.phase === 'ascend') {
      if (me.y >= 13.0 || this.phaseTime > 12) {
        this.move3dStop(ctx);
        this.sculptureBase = {
          x: Math.floor(me.x) + 2,
          y: 13,
          z: Math.floor(me.z),
        };
        this.placedCount = 0;
        this.phase = (me.inventory.cloud ?? 0) >= 5 ? 'build_sculpture' : 'mine_clouds';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.18, 9.2);
      }
      if (this.move3dCooldown <= 0) {
        ctx.deps.sendCommand({ type: 'move3d', dx: 0, dy: 1, dz: 0 });
        this.move3dCooldown = 0.12;
      }
      return ctx.calmCam(0.06, 0.18, 9.0);
    }

    if (this.phase === 'mine_clouds') {
      if ((me.inventory.cloud ?? 0) >= 5 || this.phaseTime > 14) {
        this.phase = 'build_sculpture';
        this.phaseTime = 0;
        return ctx.calmCam();
      }
      const cloudPos = ctx.findNearestBlock(me, (b, _x, y) => b === 'cloud' && y >= 12, 8);
      if (!cloudPos) {
        this.phase = 'descend';
        this.phaseTime = 0;
        return ctx.calmCam();
      }
      const distC = Math.hypot(cloudPos.x + 0.5 - me.x, cloudPos.z + 0.5 - me.z);
      if (distC > MINE_RADIUS - 0.5 && (me.inventory.silk_fan ?? 0) >= 1) {
        if (this.move3dCooldown <= 0) {
          const dx = Math.sign(cloudPos.x + 0.5 - me.x);
          const dz = Math.sign(cloudPos.z + 0.5 - me.z);
          ctx.deps.sendCommand({ type: 'move3d', dx, dy: 0, dz });
          this.move3dCooldown = 0.12;
        }
        return ctx.calmCam(0, 0.18, 8.8);
      }
      this.move3dStop(ctx);
      if (ctx.cooldown <= 0) {
        ctx.deps.sendCommand({ type: 'mineBlock', x: cloudPos.x, y: cloudPos.y, z: cloudPos.z });
        ctx.setCooldown(0.42);
      }
      return ctx.calmCam(0.05, 0.16, 8.8);
    }

    if (this.phase === 'build_sculpture') {
      if (!this.sculptureBase || this.placedCount >= this.sculptureOffsets.length || (me.inventory.cloud ?? 0) < 1) {
        this.phase = 'descend';
        this.phaseTime = 0;
        return ctx.calmCam();
      }
      const off = this.sculptureOffsets[this.placedCount];
      const tx = this.sculptureBase.x + off.x;
      const ty = this.sculptureBase.y + off.y;
      const tz = this.sculptureBase.z + off.z;
      if (ctx.cooldown <= 0) {
        ctx.deps.sendCommand({ type: 'placeBlock', x: tx, y: ty, z: tz, item: 'cloud' });
        this.placedCount++;
        ctx.setCooldown(0.5);
      }
      return ctx.calmCam(0.08, 0.12, 9.4);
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
        this.move3dCooldown = 0.12;
      }
      return ctx.calmCam(0.05, 0.24, 8.8);
    }

    if (this.phase === 'collect') {
      const b = this.balloonId ? snap.balloons.find((bl) => bl.id === this.balloonId) : undefined;
      if (b) {
        if (ctx.cooldown <= 0) {
          ctx.deps.sendCommand({ type: 'collectBalloon', balloonId: b.id });
          ctx.setCooldown(0.5);
        }
        return ctx.calmCam(0, 0.24, 7.4);
      }
      if (this.placedCount > 0 && this.sculptureBase) {
        this.phase = 'watch_drift';
        this.phaseTime = 0;
        return ctx.calmCam(0, -0.34, 6.8);
      }
      return 'done';
    }

    // watch_drift: tilt camera skyward and watch pure-cloud sculpture drift away!
    const sb = this.sculptureBase!;
    const lookYaw = Math.atan2(sb.x + this.phaseTime * 0.2 - me.x, sb.z - me.z);
    if (this.phaseTime >= 6.5) {
      return 'done';
    }
    return ctx.gazeCamera(me, lookYaw, -0.36, 6.6, dtSec);
  }

  private move3dStop(ctx: DemoContextLike): void {
    ctx.deps.sendCommand({ type: 'move3d', dx: 0, dy: 0, dz: 0 });
  }
}
