import { MINE_RADIUS, PLACE_RADIUS, isFlowerBlock } from '@shared/constants';
import type { IntVec3, ItemType, PlayerState, RecipeId, SpiderColor, WorldSnapshot } from '@shared/types';
import {
  HOUSE_CATALOG,
  computeBlueprintWoodNeed,
  orderBlueprintBottomUp,
  type HouseBlockSpec,
  type HouseBlueprint,
} from '../../demoHouseCatalog';
import type { DemoIdeaKind } from '../../thoughtBubbles';
import { WoodGatherTask } from '../tasks';
import type { DemoContextLike, DemoFrameResult, DemoStory } from '../types';

const COLOR_TO_PAINT: Record<SpiderColor, ItemType> = {
  red: 'paint_red',
  yellow: 'paint_yellow',
  blue: 'paint_blue',
  purple: 'paint_purple',
  glow: 'paint_yellow',
};

const COLOR_TO_FLOWER: Record<'red' | 'yellow' | 'blue' | 'purple', ItemType> = {
  red: 'flower_red',
  yellow: 'flower_yellow',
  blue: 'flower_blue',
  purple: 'flower_purple',
};

/**
 * Near full-day flagship house-building story:
 * 1. If a previous house exists, dismantles it cleanly first (top-to-bottom, reclaiming bed + blocks).
 * 2. Picks next blueprint from HOUSE_CATALOG & gathers any missing wood (replanting saplings!).
 * 3. Clears meadow (smelling a picked flower once), crafts missing parts, builds bottom-to-top.
 * 4. Optional mid-build pause, optional paint accents, saves record in memory, admires house!
 */
export class HouseStory implements DemoStory {
  readonly id = 'house' as const;
  readonly idea: DemoIdeaKind = 'house';

  private phase:
    | 'dismantle_init'
    | 'dismantle'
    | 'relocate_walk'
    | 'plan'
    | 'gather_wood'
    | 'pick_site'
    | 'clear_site'
    | 'craft_parts'
    | 'build'
    | 'mid_admire'
    | 'paint_accents'
    | 'tour_inside'
    | 'tour_around'
    | 'admire_perch'
    | 'admire'
    | 'admire_cleanup' = 'dismantle_init';
  private phaseTime = 0;

  private dismantleQueue: { x: number; y: number; z: number }[] = [];
  private tourWaypoints: { x: number; y: number; z: number }[] = [];
  private blueprint: HouseBlueprint | null = null;
  private site: IntVec3 | null = null;
  private oldSite: IntVec3 | null = null;
  private targetWood = 0;
  private woodTask: WoodGatherTask | null = null;
  private craftQueue: RecipeId[] = [];
  private buildQueue: HouseBlockSpec[] = [];
  private placedBlocks: { x: number; y: number; z: number; item: ItemType }[] = [];
  private midAdmireDone = false;
  private paintTargets: IntVec3[] = [];
  private paintColor: SpiderColor | null = null;
  private smelledSiteFlower = false;
  private blockWalkSec = 0;
  private buildWalkKey = '';

  isSpiderInvolved(): boolean {
    return false;
  }

  allowsSkyInterrupt(): boolean {
    return true;
  }

  onResume(ctx: DemoContextLike): void {
    ctx.setIdea('house');
  }

  step(ctx: DemoContextLike, snap: WorldSnapshot, me: PlayerState, dtSec: number): DemoFrameResult | 'done' {
    this.phaseTime += dtSec;
    ctx.setIdea(this.phase === 'gather_wood' ? 'wood' : this.phase === 'paint_accents' ? 'paint' : 'house');

    // --- 0. Dismantle previous house first ---
    if (this.phase === 'dismantle_init') {
      const old = ctx.memory.currentHouse;
      if (old && old.placedBlocks.length > 0) {
        this.oldSite = { ...old.site };
        const sorted = [...old.placedBlocks]
          .sort((a, b) => b.y - a.y)
          .map((b) => ({ x: b.x, y: b.y, z: b.z }));
        if (old.bedSpot) {
          sorted.unshift({ x: old.bedSpot.x, y: old.bedSpot.y, z: old.bedSpot.z });
        }
        this.dismantleQueue = sorted;
        this.phase = 'dismantle';
        this.phaseTime = 0;
        return ctx.calmCam();
      }
      this.phase = 'plan';
      this.phaseTime = 0;
    }

    if (this.phase === 'dismantle') {
      while (this.dismantleQueue.length > 0) {
        const target = this.dismantleQueue[0];
        if (ctx.deps.getBlock(target.x, target.y, target.z) === 'air') {
          this.dismantleQueue.shift();
          continue;
        }
        const d = Math.hypot(target.x + 0.5 - me.x, target.z + 0.5 - me.z);
        if (d > MINE_RADIUS - 0.3) {
          ctx.startWalk({ x: target.x + 0.5, y: Math.max(1, target.y), z: target.z + 2.2 });
          const w = ctx.tickWalk(snap, me, dtSec, 2.2);
          if (w === 'stuck') this.dismantleQueue.shift();
          return ctx.calmCam(0, 0.34, 8.2);
        }
        ctx.sendStop(me);
        if (ctx.cooldown <= 0) {
          ctx.deps.sendCommand({ type: 'mineBlock', x: target.x, y: target.y, z: target.z });
          ctx.setCooldown(0.32);
        }
        return ctx.calmCam(0.05, 0.3, 8.0);
      }
      ctx.memory.currentHouse = null;
      if (this.oldSite) {
        ctx.startWalk(ctx.findScenicWaypoint(snap, me, 15, 22));
        this.phase = 'relocate_walk';
      } else {
        this.phase = 'plan';
      }
      this.phaseTime = 0;
      return ctx.calmCam();
    }

    if (this.phase === 'relocate_walk') {
      const w = ctx.tickWalk(snap, me, dtSec, 2.2);
      if (w !== 'walking' || this.phaseTime > 14) {
        ctx.sendStop(me);
        this.phase = 'plan';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.34, 8.2);
    }

    // --- 1. Plan blueprint & wood need ---
    if (this.phase === 'plan') {
      const bp = HOUSE_CATALOG[ctx.memory.houseCatalogIdx % HOUSE_CATALOG.length];
      ctx.memory.houseCatalogIdx++;
      this.blueprint = bp;
      const need = computeBlueprintWoodNeed(bp, me.inventory);
      this.targetWood = need.targetWoodInventory;
      this.craftQueue = [];
      for (const [recipeId, count] of Object.entries(need.craftCounts) as [RecipeId, number][]) {
        for (let i = 0; i < count; i++) this.craftQueue.push(recipeId);
      }
      this.buildQueue = orderBlueprintBottomUp(bp.blocks);
      this.placedBlocks = [];
      this.midAdmireDone = false;

      if ((me.inventory.wood ?? 0) < this.targetWood) {
        this.woodTask = new WoodGatherTask(this.targetWood, 10);
        this.phase = 'gather_wood';
      } else {
        this.phase = 'pick_site';
      }
      this.phaseTime = 0;
      return ctx.calmCam();
    }

    // --- 2. Gather wood ---
    if (this.phase === 'gather_wood') {
      if (!this.woodTask) return 'done';
      const res = this.woodTask.step(ctx, snap, me, dtSec);
      if (res === 'done') {
        this.woodTask = null;
        this.phase = 'pick_site';
        this.phaseTime = 0;
        return ctx.calmCam();
      }
      return res;
    }

    // --- 3. Pick flat meadow & clear flowers ---
    if (this.phase === 'pick_site') {
      if (!this.blueprint) return 'done';
      const exclude = this.oldSite ? { x: this.oldSite.x, z: this.oldSite.z, dist: 14 } : null;
      let site = ctx.findFlatMeadow(snap, me, this.blueprint.radius + 1, exclude);
      if (!site && exclude) {
        site = ctx.findFlatMeadow(snap, me, this.blueprint.radius + 1);
      }
      if (!site) return 'done';
      this.site = site;
      ctx.startWalk({ x: site.x + 0.5, y: site.y, z: site.z + this.blueprint.radius + 2.5 });
      this.phase = 'clear_site';
      this.phaseTime = 0;
      return ctx.calmCam();
    }

    if (!this.blueprint || !this.site) return 'done';

    if (this.phase === 'clear_site') {
      const w = ctx.tickWalk(snap, me, dtSec, 2.0);
      if (w === 'walking' && this.phaseTime < 14) {
        return ctx.calmCam(0, 0.34, 8.2);
      }
      ctx.sendStop(me);
      const r = this.blueprint.radius;
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          const b = ctx.deps.getBlock(this.site.x + dx, this.site.y, this.site.z + dz);
          if (isFlowerBlock(b)) {
            if (ctx.cooldown <= 0) {
              ctx.deps.sendCommand({
                type: 'mineBlock',
                x: this.site.x + dx,
                y: this.site.y,
                z: this.site.z + dz,
              });
              if (!this.smelledSiteFlower) {
                this.smelledSiteFlower = true;
                ctx.deps.sendCommand({ type: 'smellFlower', flower: b as ItemType });
              }
              ctx.setCooldown(0.35);
            }
            return ctx.calmCam(0, 0.32, 7.8);
          }
        }
      }
      this.phase = 'craft_parts';
      this.phaseTime = 0;
      return ctx.calmCam();
    }

    // --- 4. Craft required parts ---
    if (this.phase === 'craft_parts') {
      if (this.craftQueue.length > 0) {
        if (ctx.cooldown <= 0) {
          const recipe = this.craftQueue.shift()!;
          ctx.deps.sendCommand({ type: 'craft', recipeId: recipe });
          ctx.setCooldown(0.22);
        }
        return ctx.calmCam(0.05, 0.28, 6.8);
      }
      this.phase = 'build';
      this.phaseTime = 0;
      return ctx.calmCam();
    }

    // --- 5. Build bottom-to-top calmly ---
    if (this.phase === 'build') {
      if (!this.midAdmireDone && this.placedBlocks.length >= Math.floor(this.blueprint.blocks.length * 0.5)) {
        this.midAdmireDone = true;
        ctx.startWalk({
          x: this.site.x + this.blueprint.admireOffset.dx,
          y: this.site.y,
          z: this.site.z + this.blueprint.admireOffset.dz,
        });
        this.phase = 'mid_admire';
        this.phaseTime = 0;
        return ctx.calmCam();
      }

      while (this.buildQueue.length > 0) {
        const spec = this.buildQueue[0];
        const tx = this.site.x + spec.dx;
        const ty = this.site.y + spec.dy;
        const tz = this.site.z + spec.dz;
        const cur = ctx.deps.getBlock(tx, ty, tz);
        if (cur === spec.item) {
          this.placedBlocks.push({ x: tx, y: ty, z: tz, item: spec.item });
          this.buildQueue.shift();
          this.blockWalkSec = 0;
          this.buildWalkKey = '';
          continue;
        }
        if ((me.inventory[spec.item] ?? 0) < 1) {
          // Skip piece if missing rather than stalling forever
          this.buildQueue.shift();
          this.blockWalkSec = 0;
          this.buildWalkKey = '';
          continue;
        }
        const check = ctx.canPlaceAt(snap, me, tx, ty, tz, spec.item);
        if (!check.ok && check.reason === 'out_of_range') {
          const walkKey = `${tx},${ty},${tz}`;
          if (this.buildWalkKey !== walkKey) {
            this.buildWalkKey = walkKey;
            this.blockWalkSec = 0;
            const dirLen = Math.max(0.1, Math.hypot(spec.dx, spec.dz));
            const standR = Math.max(1.2, Math.min(this.blueprint.radius + 1.4, dirLen + 1.5));
            ctx.startWalk({
              x: this.site.x + (spec.dx / dirLen) * standR,
              y: this.site.y,
              z: this.site.z + (spec.dz / dirLen) * standR,
            });
          }
          this.blockWalkSec += dtSec;
          if (this.blockWalkSec > 6) {
            this.buildQueue.shift();
            this.blockWalkSec = 0;
            this.buildWalkKey = '';
            continue;
          }
          ctx.tickWalk(snap, me, dtSec, 1.4);
          return ctx.calmCam(0, 0.34, 8.6);
        }
        ctx.sendStop(me);
        if (ctx.cooldown <= 0) {
          const res = ctx.tryPlaceBlock(snap, me, tx, ty, tz, spec.item, {
            rotation: spec.rotation,
          });
          if (res === 'cleared') {
            return ctx.calmCam(0.03, 0.3, 8.4);
          }
          if (res === 'sent' || res === 'placed') {
            this.placedBlocks.push({ x: tx, y: ty, z: tz, item: spec.item });
            this.buildQueue.shift();
            this.blockWalkSec = 0;
            this.buildWalkKey = '';
            ctx.setCooldown(0.65);
            return ctx.calmCam(0.03, 0.3, 8.4);
          }
          // Skip unplaceable block cleanly instead of stalling forever
          this.buildQueue.shift();
          this.blockWalkSec = 0;
          this.buildWalkKey = '';
          continue;
        }
        return ctx.calmCam(0.03, 0.3, 8.4);
      }

      // Save house record so future houses dismantle it & sleep story can place a bed inside!
      ctx.memory.currentHouse = {
        blueprint: this.blueprint,
        site: { ...this.site },
        placedBlocks: this.placedBlocks,
        bedSpot: null,
        interiorSpot: { x: this.site.x, y: this.site.y, z: this.site.z },
      };

      // Check optional paint accents
      const paintChoice = this.pickAvailablePaint(ctx, me);
      if (paintChoice) {
        this.paintColor = paintChoice;
        this.paintTargets = this.blueprint.blocks
          .filter((b) => b.paintable)
          .slice(0, 3)
          .map((b) => ({ x: this.site!.x + b.dx, y: this.site!.y + b.dy, z: this.site!.z + b.dz }));
        this.phase = 'paint_accents';
        this.phaseTime = 0;
        return ctx.calmCam();
      }

      ctx.startWalk({
        x: this.site.x + 0.5,
        y: this.site.y,
        z: this.site.z + 0.5,
      });
      this.phase = 'tour_inside';
      this.phaseTime = 0;
      return ctx.calmCam();
    }

    if (this.phase === 'mid_admire') {
      const w = ctx.tickWalk(snap, me, dtSec, 1.5);
      if (w === 'walking' && this.phaseTime < 6) {
        return ctx.calmCam(0, 0.28, 8.6);
      }
      ctx.sendStop(me);
      ctx.faceToward(me, this.site.x + 0.5, this.site.z + 0.5, dtSec);
      if (this.phaseTime >= 9.0) {
        this.phase = 'build';
        this.phaseTime = 0;
      }
      return ctx.gazeCamera(
        me,
        Math.atan2(this.site.x + 0.5 - me.x, this.site.z + 0.5 - me.z),
        0.18,
        9.4,
        dtSec
      );
    }

    if (this.phase === 'paint_accents') {
      if (!this.paintColor || this.paintTargets.length === 0) {
        ctx.startWalk({
          x: this.site.x + 0.5,
          y: this.site.y,
          z: this.site.z + 0.5,
        });
        this.phase = 'tour_inside';
        this.phaseTime = 0;
        return ctx.calmCam();
      }
      const paintItem = COLOR_TO_PAINT[this.paintColor];
      if ((me.inventory[paintItem] ?? 0) < 1) {
        this.paintTargets = [];
        return ctx.calmCam();
      }
      const target = this.paintTargets[0];
      const d = Math.hypot(target.x + 0.5 - me.x, target.z + 0.5 - me.z);
      if (d > PLACE_RADIUS) {
        ctx.startWalk({ x: target.x + 0.5, y: this.site.y, z: target.z + 2.2 });
        ctx.tickWalk(snap, me, dtSec, 1.6);
        return ctx.calmCam(0, 0.3, 8.0);
      }
      if (ctx.cooldown <= 0) {
        ctx.deps.sendCommand({
          type: 'paint',
          targetType: 'block',
          x: target.x,
          y: target.y,
          z: target.z,
          color: this.paintColor,
        });
        this.paintTargets.shift();
        ctx.setCooldown(0.65);
      }
      return ctx.calmCam(0.05, 0.28, 7.6);
    }

    if (this.phase === 'tour_inside') {
      const w = ctx.tickWalk(snap, me, dtSec, 0.9);
      if (w === 'walking' && this.phaseTime < 10) {
        return ctx.calmCam(0, 0.28, 7.6);
      }
      ctx.sendStop(me);
      if (this.phaseTime >= 3.2 || w === 'stuck') {
        const { w: worldW, d: worldD } = ctx.worldBounds(snap);
        const baseR = this.blueprint.radius + 5.0;
        const radii = [baseR, Math.max(this.blueprint.radius + 2.5, baseR - 1.5), baseR + 1.5];
        this.tourWaypoints = [];
        for (let i = 0; i < 8; i++) {
          const angle = (i * Math.PI) / 4;
          let picked: { x: number; y: number; z: number } | null = null;
          for (const r of radii) {
            const tx = Math.max(3, Math.min(worldW - 4, Math.round(this.site.x + Math.cos(angle) * r)));
            const tz = Math.max(3, Math.min(worldD - 4, Math.round(this.site.z + Math.sin(angle) * r)));
            const sy = ctx.findSurfaceY(tx, tz);
            if (ctx.isWalkable(tx, tz, sy)) {
              picked = { x: tx + 0.5, y: sy, z: tz + 0.5 };
              break;
            }
          }
          if (!picked) {
            const tx = Math.max(3, Math.min(worldW - 4, Math.round(this.site.x + Math.cos(angle) * baseR)));
            const tz = Math.max(3, Math.min(worldD - 4, Math.round(this.site.z + Math.sin(angle) * baseR)));
            picked = { x: tx + 0.5, y: ctx.findSurfaceY(tx, tz), z: tz + 0.5 };
          }
          this.tourWaypoints.push(picked);
        }
        ctx.startWalk(this.tourWaypoints.shift()!);
        this.phase = 'tour_around';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0.08, 0.26, 6.2);
    }

    if (this.phase === 'tour_around') {
      const w = ctx.tickWalk(snap, me, dtSec, 1.8, { speedScale: 1.0 });
      if (w !== 'walking' || this.phaseTime > 5.5) {
        const next = this.tourWaypoints.shift();
        if (next) {
          ctx.startWalk(next);
          this.phaseTime = 0;
        } else {
          ctx.startWalk({
            x: this.site.x + this.blueprint.admireOffset.dx,
            y: this.site.y,
            z: this.site.z + this.blueprint.admireOffset.dz,
          });
          this.phase = 'admire';
          this.phaseTime = 0;
        }
      }
      const yawToHouse = Math.atan2(this.site.x + 0.5 - me.x, this.site.z + 0.5 - me.z);
      return {
        demoCameraActive: true,
        targetYaw: yawToHouse + Math.PI,
        desiredPitch: 0.22,
        desiredDist: 10.8,
        focusPos: { x: this.site.x + 0.5, y: this.site.y + 1.5, z: this.site.z + 0.5 },
      };
    }

    // admire finished house from elevated vantage (or temporary 2-block perch)
    if (this.phase === 'admire_perch') {
      if (!ctx.isIndoorCeiling(me) && ctx.stepBuildPerch(me, 2)) {
        return ctx.calmCam(0, 0.28, 8.8);
      }
      this.phase = 'admire';
      this.phaseTime = 0;
    }

    if (this.phase === 'admire_cleanup') {
      if (ctx.stepDismantlePerch(snap, me, dtSec)) {
        return ctx.calmCam(0, 0.28, 8.8);
      }
      return 'done';
    }

    const w = ctx.tickWalk(snap, me, dtSec, 1.4);
    if (w === 'walking' && this.phaseTime < 8) {
      return ctx.calmCam(0, 0.28, 8.8);
    }
    ctx.sendStop(me);
    if (this.phaseTime < 1.0 && !ctx.hasPerch()) {
      const elev = ctx.findElevatedVantage(snap, me.x, me.z, 4);
      if (!elev || elev.elevationGain < 1) {
        this.phase = 'admire_perch';
        this.phaseTime = 0;
      }
    }
    if (this.phaseTime >= 11.5) {
      if (ctx.hasPerch()) {
        this.phase = 'admire_cleanup';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.28, 8.8);
      }
      return 'done';
    }
    return ctx.gazeCamera(
      me,
      Math.atan2(this.site.x + 0.5 - me.x, this.site.z + 0.5 - me.z),
      0.16,
      9.8,
      dtSec
    );
  }

  private pickAvailablePaint(ctx: DemoContextLike, me: PlayerState): SpiderColor | null {
    const colors: ('red' | 'yellow' | 'blue' | 'purple')[] = ['red', 'yellow', 'blue', 'purple'];
    for (const c of colors) {
      if ((me.inventory[COLOR_TO_PAINT[c]] ?? 0) >= 1) return c;
    }
    if ((me.inventory.paint_base ?? 0) >= 1) {
      for (const c of colors) {
        if ((me.inventory[COLOR_TO_FLOWER[c]] ?? 0) >= 1) {
          ctx.deps.sendCommand({ type: 'craft', recipeId: `paint_${c}` as RecipeId });
          return c;
        }
      }
    }
    return null;
  }
}
