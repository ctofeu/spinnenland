import {
  MINE_RADIUS,
  PLACE_RADIUS,
  SPIDER_COLOR_FLOWER,
} from '@shared/constants';
import type {
  IntVec3,
  ItemType,
  PlayerState,
  SpiderRole,
  SpiderTaskId,
  WorldSnapshot,
  WorldSpider,
} from '@shared/types';
import type { DemoContextLike, DemoFrameResult } from './types';

export interface SpiderBefriendOptions {
  role?: SpiderRole;
  task?: SpiderTaskId;
  spiderId?: string;
  nocturnal?: boolean;
  orderWork?: boolean;
  loopWork?: boolean;
}

/**
 * Shared reusable task for loving pet farewell, matching-flower/mushroom picking
 * (with flower-smell emote!), wild spider tracking, feeding, and optional work order.
 */
export class SpiderBefriendTask {
  private opts: SpiderBefriendOptions;
  private phase:
    | 'init'
    | 'farewell_call'
    | 'farewell_wait'
    | 'pick_flower'
    | 'smell_wait'
    | 'approach'
    | 'watch_lure'
    | 'order'
    | 'wait_work'
    | 'done' = 'init';
  private phaseTime = 0;
  private workElapsed = 0;
  private targetSpiderId: string | null = null;
  private targetFlower: ItemType | null = null;
  private targetFlowerPos: IntVec3 | null = null;
  private success = false;
  private pickedFlowerSmelled = false;
  private watchingPositioned = false;
  private lastWatchGoal: { x: number; z: number } | null = null;

  constructor(opts: SpiderBefriendOptions) {
    this.opts = opts;
  }

  didSucceed(): boolean {
    return this.success;
  }

  isDone(): boolean {
    return this.phase === 'done';
  }

  isSpiderInvolved(): boolean {
    return this.phase !== 'init' && this.phase !== 'pick_flower' && this.phase !== 'smell_wait';
  }

  private findCandidateSpider(snap: WorldSnapshot, me: PlayerState): WorldSpider | null {
    const nb = snap.nightBalloon;
    const dayCount = snap.dayCount ?? 1;
    let best: WorldSpider | null = null;
    let bestD = Infinity;

    for (const ws of snap.worldSpiders) {
      if (this.opts.spiderId && ws.id !== this.opts.spiderId) continue;
      if (this.opts.nocturnal) {
        if (!ws.nocturnal) continue;
      } else {
        if (ws.nocturnal) continue;
      }
      if ((ws.grumpyUntilDay ?? 0) > dayCount) continue;
      if (nb && nb.phase === 'floating' && nb.spiderIds.includes(ws.id)) continue;
      if (this.opts.role && ws.role !== this.opts.role) continue;
      const d = Math.hypot(ws.x - me.x, ws.z - me.z);
      if (d < bestD) {
        bestD = d;
        best = ws;
      }
    }
    return best;
  }

  step(ctx: DemoContextLike, snap: WorldSnapshot, me: PlayerState, dtSec: number): DemoFrameResult | 'done' {
    this.phaseTime += dtSec;

    if (this.phase === 'done') return 'done';

    const myPet = me.personalSpiderId
      ? snap.personalSpiders.find((s) => s.id === me.personalSpiderId) ?? null
      : null;

    if (this.phase === 'init') {
      // Check if current pet already matches what we want
      if (myPet) {
        const matchesRole = !this.opts.role || myPet.role === this.opts.role;
        const matchesNocturnal = Boolean(this.opts.nocturnal) === (myPet.spiderColor === 'glow');
        const matchesId = !this.opts.spiderId || myPet.id === this.opts.spiderId;
        if (matchesRole && matchesNocturnal && matchesId) {
          this.targetSpiderId = myPet.id;
          this.phase = this.opts.orderWork ? 'order' : 'done';
          this.phaseTime = 0;
          if (this.phase === 'done') {
            this.success = true;
            return 'done';
          }
          return ctx.calmCam();
        }
        // Loving farewell before befriending a different spider!
        this.phase = 'farewell_call';
        this.phaseTime = 0;
        ctx.deps.sendCommand({ type: 'callSpider' });
        return ctx.calmCam();
      }

      const candidate = this.findCandidateSpider(snap, me);
      if (!candidate) {
        this.phase = 'done';
        return 'done';
      }
      this.targetSpiderId = candidate.id;
      const color = candidate.spiderColor ?? (this.opts.nocturnal ? 'glow' : 'purple');
      this.targetFlower = SPIDER_COLOR_FLOWER[color];
      this.phase = (me.inventory[this.targetFlower] ?? 0) >= 1 ? 'approach' : 'pick_flower';
      this.phaseTime = 0;
      this.pickedFlowerSmelled = false;
      return ctx.calmCam();
    }

    if (this.phase === 'farewell_call') {
      if (!myPet) {
        this.phase = 'init';
        this.phaseTime = 0;
        return ctx.calmCam();
      }
      const d = Math.hypot(myPet.x - me.x, myPet.z - me.z);
      ctx.faceToward(me, myPet.x, myPet.z, dtSec);
      if (d <= 4.2 || this.phaseTime > 4.5) {
        ctx.deps.sendCommand({ type: 'petSpider' });
        this.phase = 'farewell_wait';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.28, 6.2);
    }

    if (this.phase === 'farewell_wait') {
      if (myPet) ctx.faceToward(me, myPet.x, myPet.z, dtSec);
      if (this.phaseTime >= 2.2) {
        ctx.deps.sendCommand({ type: 'releaseSpider' });
        this.phase = 'init';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.28, 6.2);
    }

    if (this.phase === 'pick_flower') {
      const flower = this.targetFlower;
      if (!flower) {
        this.phase = 'done';
        return 'done';
      }
      if ((me.inventory[flower] ?? 0) >= 1) {
        if (!this.pickedFlowerSmelled && flower !== 'glow_mushroom') {
          ctx.deps.sendCommand({ type: 'smellFlower', flower });
          this.pickedFlowerSmelled = true;
          this.phase = 'smell_wait';
          this.phaseTime = 0;
          return ctx.calmCam(0, 0.22, 5.2);
        }
        this.phase = 'approach';
        this.phaseTime = 0;
        return ctx.calmCam();
      }

      if (!this.targetFlowerPos || ctx.deps.getBlock(this.targetFlowerPos.x, this.targetFlowerPos.y, this.targetFlowerPos.z) !== flower) {
        const found = ctx.findNearestBlock(me, (b) => b === flower, 48);
        if (!found) {
          this.phase = 'done';
          return 'done';
        }
        this.targetFlowerPos = found;
        ctx.startWalk({ x: found.x + 0.5, y: found.y, z: found.z + 0.5 });
      }

      const d = Math.hypot(this.targetFlowerPos.x + 0.5 - me.x, this.targetFlowerPos.z + 0.5 - me.z);
      if (d <= 1.35) {
        ctx.sendStop(me);
        ctx.deps.sendCommand({
          type: 'interact',
          x: this.targetFlowerPos.x,
          y: this.targetFlowerPos.y,
          z: this.targetFlowerPos.z,
          targetType: 'block',
        });
        this.targetFlowerPos = null;
        return ctx.calmCam(0, 0.28, 5.8);
      }

      const w = ctx.tickWalk(snap, me, dtSec, 1.15);
      if (w === 'stuck' || this.phaseTime > 28) {
        this.phase = 'done';
        return 'done';
      }
      return ctx.calmCam(0, 0.34, 7.2);
    }

    if (this.phase === 'smell_wait') {
      if (this.phaseTime >= 1.9) {
        this.phase = 'approach';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0.06, 0.2, 5.0);
    }

    if (this.phase === 'approach') {
      if (myPet && myPet.id === this.targetSpiderId) {
        this.phase = this.opts.orderWork ? 'order' : 'done';
        this.phaseTime = 0;
        if (this.phase === 'done') {
          this.success = true;
          return 'done';
        }
        return ctx.calmCam();
      }
      const ws = snap.worldSpiders.find((s) => s.id === this.targetSpiderId);
      if (!ws || !this.targetFlower) {
        this.phase = 'done';
        return 'done';
      }
      const nb = snap.nightBalloon;
      if (nb && nb.phase === 'floating' && nb.spiderIds.includes(ws.id)) {
        this.phase = 'done';
        return 'done';
      }
      const d = Math.hypot(ws.x - me.x, ws.z - me.z);
      if (d <= 3.2) {
        ctx.sendStop(me);
        ctx.faceToward(me, ws.x, ws.z, dtSec);
        ctx.deps.sendCommand({ type: 'feedSpider', spiderId: ws.id, flower: this.targetFlower });
        this.phase = 'watch_lure';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.22, 5.2);
      }
      // Track wandering spider gently
      if (this.phaseTime % 0.8 < dtSec + 0.02 || !me.moveTarget) {
        ctx.startWalk({ x: ws.x, y: Math.max(1, ws.y), z: ws.z });
      }
      const w = ctx.tickWalk(snap, me, dtSec, 2.8);
      if (w === 'stuck' || this.phaseTime > 32) {
        this.phase = 'done';
        return 'done';
      }
      return ctx.calmCam(0, 0.34, 7.0);
    }

    if (this.phase === 'watch_lure') {
      if (myPet && myPet.id === this.targetSpiderId && !me.lure) {
        this.success = true;
        if (this.opts.orderWork) {
          this.phase = 'order';
          this.phaseTime = 0;
          return ctx.calmCam(0, 0.22, 5.4);
        }
        this.phase = 'done';
        return 'done';
      }
      if (!me.lure && this.phaseTime > 6.5) {
        this.phase = 'done';
        return 'done';
      }
      if (me.lure) {
        const ws = snap.worldSpiders.find((s) => s.id === me.lure!.spiderId);
        if (ws) ctx.faceToward(me, ws.x, ws.z, dtSec);
      }
      return ctx.calmCam(0.05, 0.2, 4.9);
    }

    if (this.phase === 'order') {
      if (!myPet) {
        this.phase = 'done';
        return 'done';
      }
      ctx.faceToward(me, myPet.x, myPet.z, dtSec);
      if (this.phaseTime >= 0.4) {
        ctx.deps.sendCommand({
          type: 'commandSpiderWork',
          task: this.opts.task,
          loop: Boolean(this.opts.loopWork),
        });
        this.phase = 'wait_work';
        this.phaseTime = 0;
        this.workElapsed = 0;
      }
      return ctx.calmCam(0, 0.24, 5.6);
    }

    if (this.phase === 'wait_work') {
      if (!myPet) {
        this.phase = 'done';
        return 'done';
      }
      const ws = myPet.workState ?? 'idle';
      const active =
        ws === 'briefing' ||
        ws === 'going_to_work' ||
        ws === 'working' ||
        ws === 'delivering';
      if (active) {
        this.workElapsed = 0;
      } else if (this.phaseTime > 1.2) {
        this.success = true;
        this.phase = 'done';
        return 'done';
      }
      this.workElapsed += dtSec;
      const distSp = Math.hypot(myPet.x - me.x, myPet.z - me.z);
      if (distSp > 9.5) {
        this.watchingPositioned = false;
      }
      if (!this.watchingPositioned && distSp > 6.5) {
        if (
          !this.lastWatchGoal ||
          Math.hypot(myPet.x - this.lastWatchGoal.x, myPet.z - this.lastWatchGoal.z) > 2.5
        ) {
          const ux = (me.x - myPet.x) / distSp;
          const uz = (me.z - myPet.z) / distSp;
          const gx = myPet.x + ux * 5.2;
          const gz = myPet.z + uz * 5.2;
          this.lastWatchGoal = { x: myPet.x, z: myPet.z };
          ctx.startWalk({
            x: gx,
            y: ctx.findSurfaceY(Math.floor(gx), Math.floor(gz)),
            z: gz,
          });
        }
        const w = ctx.tickWalk(snap, me, dtSec, 1.5);
        if (w !== 'walking') {
          this.watchingPositioned = true;
          this.lastWatchGoal = null;
          ctx.sendStop(me);
        }
      } else if (ctx.ensureDryLand(snap, me, dtSec)) {
        // Step onto dry land instead of standing in water while watching
      } else {
        if (!this.watchingPositioned) {
          this.watchingPositioned = true;
          this.lastWatchGoal = null;
          ctx.sendStop(me);
        }
        ctx.faceToward(me, myPet.x, myPet.z, dtSec);
      }
      if (this.workElapsed > 12 || this.phaseTime > 75) {
        this.phase = 'done';
        return 'done';
      }
      // Side-on camera framing BOTH the calm watching player AND the spider's active 3D work!
      const focusX = me.x + (myPet.x - me.x) * 0.62;
      const focusY = Math.max(me.y, myPet.y) + 0.55;
      const focusZ = me.z + (myPet.z - me.z) * 0.62;
      const angleToSpider = Math.atan2(myPet.x - me.x, myPet.z - me.z);
      const sideCamYaw = angleToSpider + Math.PI * 0.48;
      return {
        demoCameraActive: true,
        targetYaw: sideCamYaw,
        desiredPitch: 0.3,
        desiredDist: Math.max(8.0, Math.min(14.5, distSp * 1.1 + 5.0)),
        focusPos: { x: focusX, y: focusY, z: focusZ },
      };
    }

    return 'done';
  }
}

/**
 * Shared reusable task for gathering raw wood from trees and replanting saplings.
 */
export class WoodGatherTask {
  private targetWood: number;
  private treeBase: IntVec3 | null = null;
  private minedAny = false;
  private treesDone = 0;
  private maxTrees: number;

  constructor(targetWood: number, maxTrees = 8) {
    this.targetWood = targetWood;
    this.maxTrees = maxTrees;
  }

  isDone(me: PlayerState): boolean {
    return (me.inventory.wood ?? 0) >= this.targetWood || this.treesDone >= this.maxTrees;
  }

  step(ctx: DemoContextLike, snap: WorldSnapshot, me: PlayerState, dtSec: number): DemoFrameResult | 'done' {
    if (this.isDone(me)) {
      return 'done';
    }

    if (!this.treeBase) {
      const tree = ctx.findTreeTrunk(me, 36);
      if (!tree) {
        return 'done';
      }
      this.treeBase = tree;
      this.minedAny = false;
      ctx.startWalk({ x: tree.x + 0.5, y: tree.y, z: tree.z + 0.5 });
    }

    const base = this.treeBase;
    const d = Math.hypot(base.x + 0.5 - me.x, base.z + 0.5 - me.z);
    if (d > MINE_RADIUS - 0.5) {
      const w = ctx.tickWalk(snap, me, dtSec, 2.6);
      if (w === 'stuck') {
        this.treeBase = null;
        this.treesDone++;
      }
      return ctx.calmCam(0, 0.34, 7.4);
    }

    ctx.sendStop(me);
    ctx.faceToward(me, base.x + 0.5, base.z + 0.5, dtSec);
    if (ctx.cooldown > 0) {
      return ctx.calmCam(0, 0.28, 6.4);
    }

    // Mine trunk bottom-to-top
    for (let y = base.y; y <= base.y + 5; y++) {
      const b = ctx.deps.getBlock(base.x, y, base.z);
      if (b === 'tree_trunk' || b === 'wood') {
        ctx.deps.sendCommand({ type: 'mineBlock', x: base.x, y, z: base.z });
        this.minedAny = true;
        ctx.setCooldown(0.45);
        return ctx.calmCam(0.05, 0.26, 6.4);
      }
    }

    // Replant sapling at tree base if we felled the tree and own one!
    if (
      this.minedAny &&
      (me.inventory.sapling ?? 0) >= 1 &&
      ctx.deps.getBlock(base.x, base.y, base.z) === 'air' &&
      Math.hypot(base.x + 0.5 - me.x, base.z + 0.5 - me.z) <= PLACE_RADIUS
    ) {
      ctx.deps.sendCommand({
        type: 'placeBlock',
        x: base.x,
        y: base.y,
        z: base.z,
        item: 'sapling',
      });
      ctx.setCooldown(0.5);
    }

    this.treeBase = null;
    this.treesDone++;
    return ctx.calmCam(0, 0.32, 7.0);
  }
}
