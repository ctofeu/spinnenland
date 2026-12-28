import {
  MINE_RADIUS,
  SPIDER_WORK_SPECS,
  isFlowerBlock,
} from '@shared/constants';
import type { IntVec3, ItemType, PlayerState, SpiderRole, WorldSnapshot } from '@shared/types';
import type { DemoIdeaKind } from '../../thoughtBubbles';
import { SpiderBefriendTask } from '../tasks';
import type { DemoContextLike, DemoFrameResult, DemoStory } from '../types';

const SINGLE_OWN_ROLES: readonly SpiderRole[] = [
  'sleeping_bag',
  'fan',
  'balloon',
  'fountain',
  'trampoline',
];

function chooseUsefulDaySpider(
  snap: WorldSnapshot,
  me: PlayerState
): { role: SpiderRole; shouldOrder: boolean } | null {
  const nb = snap.nightBalloon;
  const dayCount = snap.dayCount ?? 1;
  const available = snap.worldSpiders.filter((ws) => {
    if (ws.nocturnal) return false;
    if ((ws.grumpyUntilDay ?? 0) > dayCount) return false;
    if (nb && nb.phase === 'floating' && nb.spiderIds.includes(ws.id)) return false;
    return true;
  });

  // Also allow staying with current personal daytime spider if it's helpful
  const myPet = me.personalSpiderId
    ? snap.personalSpiders.find((s) => s.id === me.personalSpiderId && s.spiderColor !== 'glow')
    : null;
  if (myPet?.role) {
    const outItem = SPIDER_WORK_SPECS[myPet.role].outputItem;
    const isSingle = SINGLE_OWN_ROLES.includes(myPet.role);
    const needItem = isSingle
      ? (me.inventory[outItem] ?? 0) < 1
      : myPet.role === 'woodcutter'
        ? (me.inventory.wood ?? 0) < 18
        : myPet.role === 'paint_base'
          ? (me.inventory.paint_base ?? 0) < 2
          : (me.inventory.rope ?? 0) < 4;
    if (needItem || Math.random() < 0.45) {
      return { role: myPet.role, shouldOrder: needItem };
    }
  }

  // 1. Prioritize any missing 1× reusable tool (never re-order already-owned 1× tools!)
  for (const role of SINGLE_OWN_ROLES) {
    const outItem = SPIDER_WORK_SPECS[role].outputItem;
    if ((me.inventory[outItem] ?? 0) >= 1) continue;
    if (available.some((ws) => ws.role === role)) {
      return { role, shouldOrder: true };
    }
  }

  // 2. Otherwise pick helpful multi-use roles when stock is low
  const multiNeeds: { role: SpiderRole; want: boolean }[] = [
    { role: 'woodcutter', want: (me.inventory.wood ?? 0) < 18 },
    { role: 'paint_base', want: (me.inventory.paint_base ?? 0) < 2 },
    { role: 'rope', want: (me.inventory.rope ?? 0) < 4 },
  ];
  for (const m of multiNeeds) {
    if (m.want && available.some((ws) => ws.role === m.role)) {
      return { role: m.role, shouldOrder: true };
    }
  }

  // 3. Otherwise just befriend any available wild daytime spider for calm companionship (no forced order!)
  if (available.length > 0) {
    const pick = available[Math.floor(Math.random() * available.length)];
    return { role: pick.role ?? 'trampoline', shouldOrder: false };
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
      if (d <= MINE_RADIUS - 0.4) {
        ctx.sendStop(me);
        const item = ctx.deps.getBlock(fl.x, fl.y, fl.z) as ItemType;
        this.pickedFlower = item;
        ctx.deps.sendCommand({ type: 'interact', x: fl.x, y: fl.y, z: fl.z, targetType: 'block' });
        this.phase = 'smell_flower';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.22, 5.0);
      }
      const w = ctx.tickWalk(snap, me, dtSec, 2.0);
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
