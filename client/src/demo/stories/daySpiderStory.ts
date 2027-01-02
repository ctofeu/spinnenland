import {
  isFlowerBlock,
} from '@shared/constants';
import type {
  IntVec3,
  ItemType,
  PlayerState,
  SpiderRole,
  SpiderTaskId,
  WorldSnapshot,
} from '@shared/types';
import type { DemoIdeaKind } from '../../thoughtBubbles';
import { SpiderBefriendTask } from '../tasks';
import type { DemoContextLike, DemoFrameResult, DemoStory } from '../types';

function pickMissingTaskForRole(role: SpiderRole, me: PlayerState): { task: SpiderTaskId; shouldOrder: boolean } | null {
  const inv = me.inventory;
  if (role === 'woodcutter') {
    if ((inv.sleeping_bag ?? 0) < 1) return { task: 'sleeping_bag', shouldOrder: true };
    if ((inv.wood ?? 0) < 18) return { task: 'wood', shouldOrder: true };
    return { task: 'wood', shouldOrder: false };
  }
  if (role === 'flier') {
    if ((inv.silk_fan ?? 0) < 1) return { task: 'silk_fan', shouldOrder: true };
    if ((inv.silk_balloon ?? 0) < 1) return { task: 'silk_balloon', shouldOrder: true };
    if ((inv.rope ?? 0) < 4) return { task: 'rope', shouldOrder: true };
    return { task: 'rope', shouldOrder: false };
  }
  if (role === 'play') {
    if ((inv.web_trampoline ?? 0) < 1) return { task: 'web_trampoline', shouldOrder: true };
    if ((inv.water ?? 0) < 1) return { task: 'water', shouldOrder: true };
    return { task: 'web_trampoline', shouldOrder: false };
  }
  if (role === 'artist') {
    const totalPaint =
      (inv.paint_red ?? 0) +
      (inv.paint_yellow ?? 0) +
      (inv.paint_blue ?? 0) +
      (inv.paint_purple ?? 0);
    return { task: 'paint_random', shouldOrder: totalPaint < 6 };
  }
  return null;
}

function chooseUsefulDaySpider(
  snap: WorldSnapshot,
  me: PlayerState
): { role: SpiderRole; task?: SpiderTaskId; shouldOrder: boolean } | null {
  const nb = snap.nightBalloon;
  const dayCount = snap.dayCount ?? 1;
  const available = snap.worldSpiders.filter((ws) => {
    if (ws.nocturnal) return false;
    if ((ws.grumpyUntilDay ?? 0) > dayCount) return false;
    if (nb && nb.phase === 'floating' && nb.spiderIds.includes(ws.id)) return false;
    return true;
  });

  // Allow staying with current personal daytime spider if it's helpful
  const myPet = me.personalSpiderId
    ? snap.personalSpiders.find((s) => s.id === me.personalSpiderId && s.spiderColor !== 'glow')
    : null;
  if (myPet?.role) {
    const picked = pickMissingTaskForRole(myPet.role, me);
    if (picked && (picked.shouldOrder || Math.random() < 0.45)) {
      return { role: myPet.role, task: picked.task, shouldOrder: picked.shouldOrder };
    }
  }

  // 1. Prioritize any missing reusable tool across the 4 combined roles
  const priorityChecks: { role: SpiderRole; task: SpiderTaskId; need: boolean }[] = [
    { role: 'woodcutter', task: 'sleeping_bag', need: (me.inventory.sleeping_bag ?? 0) < 1 },
    { role: 'flier', task: 'silk_fan', need: (me.inventory.silk_fan ?? 0) < 1 },
    { role: 'flier', task: 'silk_balloon', need: (me.inventory.silk_balloon ?? 0) < 1 },
    { role: 'play', task: 'water', need: (me.inventory.water ?? 0) < 1 },
    { role: 'play', task: 'web_trampoline', need: (me.inventory.web_trampoline ?? 0) < 1 },
    { role: 'woodcutter', task: 'wood', need: (me.inventory.wood ?? 0) < 18 },
    { role: 'flier', task: 'rope', need: (me.inventory.rope ?? 0) < 4 },
    {
      role: 'artist',
      task: 'paint_random',
      need:
        (me.inventory.paint_red ?? 0) +
          (me.inventory.paint_yellow ?? 0) +
          (me.inventory.paint_blue ?? 0) +
          (me.inventory.paint_purple ?? 0) <
        6,
    },
  ];
  for (const c of priorityChecks) {
    if (c.need && available.some((ws) => ws.role === c.role)) {
      return { role: c.role, task: c.task, shouldOrder: true };
    }
  }

  // 2. Otherwise just befriend any available wild daytime spider for calm companionship
  if (available.length > 0) {
    const pick = available[Math.floor(Math.random() * available.length)];
    return { role: pick.role ?? 'play', shouldOrder: false };
  }

  if (myPet?.role) {
    return { role: myPet.role, shouldOrder: false };
  }
  return null;
}

/**
 * Calm daytime spider friendship:
 * - Inventory-aware role choice (respecting 1× cap on reusable tools).
 * - Smells picked flowers before luring.
 * - Always includes a relaxed shared stroll, occasional order, occasional pet (no forced daily bouquet!).
 */
export class DaySpiderStory implements DemoStory {
  readonly id = 'day_spider' as const;
  readonly idea: DemoIdeaKind = 'spider';

  private phase: 'befriend' | 'stroll_walk' | 'stroll_pause' | 'pick_flower' | 'smell_flower' | 'pet' =
    'befriend';
  private phaseTime = 0;
  private befriend: SpiderBefriendTask | null = null;
  private strollLegsLeft = 2;
  private petDone = false;
  private flowerDone = false;
  private flowerPos: IntVec3 | null = null;
  private pickedFlower: ItemType | null = null;
  private calledOnce = false;

  isSpiderInvolved(): boolean {
    return true;
  }

  allowsSkyInterrupt(): boolean {
    return true;
  }

  step(ctx: DemoContextLike, snap: WorldSnapshot, me: PlayerState, dtSec: number): DemoFrameResult | 'done' {
    this.phaseTime += dtSec;
    ctx.memory.lastDaySpiderDay = snap.dayCount ?? 1;

    if (this.phase === 'befriend') {
      if (!this.befriend) {
        const choice = chooseUsefulDaySpider(snap, me);
        if (!choice) return 'done';
        this.befriend = new SpiderBefriendTask({
          role: choice.role,
          task: choice.task,
          nocturnal: false,
          orderWork: choice.shouldOrder,
          loopWork: false,
        });
      }
      const res = this.befriend.step(ctx, snap, me, dtSec);
      if (res === 'done') {
        if (!me.personalSpiderId) return 'done';
        const nextLeg = ctx.findScenicWaypoint(snap, me, 5, 11);
        ctx.startWalk(nextLeg);
        this.phase = 'stroll_walk';
        this.phaseTime = 0;
        this.calledOnce = false;
        ctx.setIdea('walk');
      }
      return res === 'done' ? ctx.calmCam() : res;
    }

    const myPet = me.personalSpiderId
      ? snap.personalSpiders.find((s) => s.id === me.personalSpiderId) ?? null
      : null;
    if (!myPet) return 'done';

    if (this.phase === 'stroll_walk') {
      const distPet = Math.hypot(myPet.x - me.x, myPet.z - me.z);
      if (distPet > 7.5 && !this.calledOnce) {
        ctx.deps.sendCommand({ type: 'callSpider' });
        this.calledOnce = true;
      }
      const w = ctx.tickWalk(snap, me, dtSec, 1.5);
      if (w !== 'walking' || this.phaseTime > 14) {
        ctx.sendStop(me);
        this.phase = 'stroll_pause';
        this.phaseTime = 0;
        this.calledOnce = false;
      }
      return ctx.calmCam(0.03, 0.34, 7.6);
    }

    if (this.phase === 'stroll_pause') {
      ctx.faceToward(me, myPet.x, myPet.z, dtSec);
      if (this.phaseTime >= 3.2) {
        // Occasionally pick & smell a nearby wild flower during our walk
        if (!this.flowerDone && Math.random() < 0.65) {
          const fl = ctx.findNearestBlock(me, (b) => isFlowerBlock(b), 14);
          if (fl) {
            this.flowerPos = fl;
            this.flowerDone = true;
            ctx.setIdea('flower');
            ctx.startWalk({ x: fl.x + 0.5, y: fl.y, z: fl.z + 0.5 });
            this.phase = 'pick_flower';
            this.phaseTime = 0;
            return ctx.calmCam(0, 0.3, 6.8);
          }
        }
        // Occasionally give our spider a loving pet
        if (!this.petDone && Math.random() < 0.65) {
          this.petDone = true;
          ctx.setIdea('pet');
          ctx.deps.sendCommand({ type: 'petSpider' });
          this.phase = 'pet';
          this.phaseTime = 0;
          return ctx.calmCam(0, 0.24, 5.4);
        }
        this.strollLegsLeft--;
        if (this.strollLegsLeft <= 0) return 'done';
        ctx.setIdea('walk');
        ctx.startWalk(ctx.findScenicWaypoint(snap, me, 5, 11));
        this.phase = 'stroll_walk';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0.06, 0.28, 6.8);
    }

    if (this.phase === 'pick_flower') {
      const fl = this.flowerPos;
      if (!fl || !isFlowerBlock(ctx.deps.getBlock(fl.x, fl.y, fl.z))) {
        this.phase = 'stroll_pause';
        this.phaseTime = 1.5;
        return ctx.calmCam();
      }
      const d = Math.hypot(fl.x + 0.5 - me.x, fl.z + 0.5 - me.z);
      if (d <= 1.35) {
        ctx.sendStop(me);
        const item = ctx.deps.getBlock(fl.x, fl.y, fl.z) as ItemType;
        this.pickedFlower = item;
        ctx.deps.sendCommand({ type: 'interact', x: fl.x, y: fl.y, z: fl.z, targetType: 'block' });
        this.phase = 'smell_flower';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.22, 5.0);
      }
      const w = ctx.tickWalk(snap, me, dtSec, 1.15);
      if (w === 'stuck' || this.phaseTime > 12) {
        this.phase = 'stroll_pause';
        this.phaseTime = 1.5;
      }
      return ctx.calmCam(0, 0.32, 6.8);
    }

    if (this.phase === 'smell_flower') {
      if (this.phaseTime >= 0.2 && this.pickedFlower && !me.flowerEmote) {
        ctx.deps.sendCommand({ type: 'smellFlower', flower: this.pickedFlower });
        this.pickedFlower = null;
      }
      if (this.phaseTime >= 2.2) {
        this.strollLegsLeft--;
        if (this.strollLegsLeft <= 0) return 'done';
        ctx.setIdea('walk');
        ctx.startWalk(ctx.findScenicWaypoint(snap, me, 5, 11));
        this.phase = 'stroll_walk';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0.05, 0.2, 5.0);
    }

    // pet
    ctx.faceToward(me, myPet.x, myPet.z, dtSec);
    if (this.phaseTime >= 2.8) {
      this.strollLegsLeft--;
      if (this.strollLegsLeft <= 0) return 'done';
      ctx.setIdea('walk');
      ctx.startWalk(ctx.findScenicWaypoint(snap, me, 5, 11));
      this.phase = 'stroll_walk';
      this.phaseTime = 0;
    }
    return ctx.calmCam(0.08, 0.22, 5.4);
  }
}

/**
 * Places a flower_vase, calls nearby spiders around it to admire,
 * then mines the vase back into 4 individual flowers.
 */
export class VaseCallStory implements DemoStory {
  readonly id = 'vase_call' as const;
  readonly idea: DemoIdeaKind = 'bouquet';

  private phase: 'find_spot' | 'walk_spot' | 'place' | 'admire' | 'mine_vase' = 'find_spot';
  private phaseTime = 0;
  private spot: IntVec3 | null = null;
  private walkRetries = 0;

  isSpiderInvolved(): boolean {
    return true;
  }

  allowsSkyInterrupt(): boolean {
    return true;
  }

  step(ctx: DemoContextLike, snap: WorldSnapshot, me: PlayerState, dtSec: number): DemoFrameResult | 'done' {
    this.phaseTime += dtSec;
    ctx.setIdea('bouquet');

    if (this.phase === 'find_spot') {
      if ((me.inventory.flower_vase ?? 0) < 1) return 'done';
      const spot = ctx.findFlatMeadow(snap, me, 2);
      if (!spot) return 'done';
      this.spot = spot;
      ctx.startWalk({ x: spot.x + 2.0, y: spot.y, z: spot.z + 0.5 });
      this.phase = 'walk_spot';
      this.phaseTime = 0;
      return ctx.calmCam();
    }

    if (!this.spot) return 'done';

    if (this.phase === 'walk_spot') {
      const w = ctx.tickWalk(snap, me, dtSec, 1.5);
      if (w !== 'walking' || this.phaseTime > 12) {
        ctx.sendStop(me);
        this.phase = 'place';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.32, 7.2);
    }

    if (this.phase === 'place') {
      if (this.phaseTime > 9) return 'done';
      if (ctx.deps.getBlock(this.spot.x, this.spot.y, this.spot.z) !== 'flower_vase') {
        if ((me.inventory.flower_vase ?? 0) < 1) return 'done';
        if (ctx.cooldown > 0) return ctx.calmCam(0, 0.28, 6.2);
        const res = ctx.tryPlaceBlock(snap, me, this.spot.x, this.spot.y, this.spot.z, 'flower_vase');
        if (res === 'out_of_range') {
          if (this.walkRetries < 2) {
            this.walkRetries++;
            ctx.startWalk({ x: this.spot.x + 1.5, y: this.spot.y, z: this.spot.z + 0.5 });
            this.phase = 'walk_spot';
            this.phaseTime = 0;
            return ctx.calmCam();
          }
          return 'done';
        }
        if (res === 'failed') return 'done';
        if (res === 'sent') {
          ctx.setCooldown(0.4);
          return ctx.calmCam(0, 0.28, 6.2);
        }
        if (res === 'cleared') {
          return ctx.calmCam(0, 0.28, 6.2);
        }
      }
      // Call spiders around the flower vase!
      ctx.deps.sendCommand({
        type: 'interact',
        x: this.spot.x,
        y: this.spot.y,
        z: this.spot.z,
        targetType: 'block',
      });
      this.phase = 'admire';
      this.phaseTime = 0;
      return ctx.calmCam(0, 0.26, 7.4);
    }

    if (this.phase === 'admire') {
      ctx.faceToward(me, this.spot.x + 0.5, this.spot.z + 0.5, dtSec);
      if (this.phaseTime >= 7.5) {
        this.phase = 'mine_vase';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0.08, 0.26, 7.8);
    }

    // mine_vase -> breaks back into 4 individual flowers!
    if (ctx.deps.getBlock(this.spot.x, this.spot.y, this.spot.z) === 'flower_vase') {
      ctx.deps.sendCommand({
        type: 'mineBlock',
        x: this.spot.x,
        y: this.spot.y,
        z: this.spot.z,
      });
      return ctx.calmCam(0, 0.28, 6.4);
    }
    if (this.phaseTime >= 0.8) {
      return 'done';
    }
    return ctx.calmCam(0, 0.3, 6.8);
  }
}
