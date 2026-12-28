import { MINE_RADIUS, PLACE_RADIUS, isSolidBlock } from '@shared/constants';
import type { ItemType, PlayerState, WorldSnapshot } from '@shared/types';
import type { DemoIdeaKind } from '../../thoughtBubbles';
import { WoodGatherTask } from '../tasks';
import type { DemoContextLike, DemoFrameResult, DemoStory, TunnelBranch } from '../types';

/**
 * Checks whether carved y=1 air cells touch all 4 near-border corridors,
 * indicating an underground perimeter ring around the world edge.
 */
export function hasUndergroundPerimeterRing(
  getBlock: (x: number, y: number, z: number) => string,
  w: number,
  d: number
): boolean {
  const margin = 6;
  let north = false;
  let south = false;
  let west = false;
  let east = false;
  for (let x = 2; x < w - 2; x++) {
    if (getBlock(x, 1, margin) === 'air') north = true;
    if (getBlock(x, 1, d - 1 - margin) === 'air') south = true;
  }
  for (let z = 2; z < d - 2; z++) {
    if (getBlock(margin, 1, z) === 'air') west = true;
    if (getBlock(w - 1 - margin, 1, z) === 'air') east = true;
  }
  return north && south && west && east;
}

/**
 * Underground tunnel system story:
 * - Strictly gated on owning a firefly_lamp (>= 1) unless refilling an existing branch.
 * - Dig/Expand: builds a ladder shaft down to y=1, carves branched tunnels (aiming toward border corridors),
 *   places a firefly_lamp, climbs ladders back to the surface.
 * - Refill: ONLY when underground is densely tunneled AND a perimeter ring exists, walks backwards along
 *   a chosen branch refilling it completely with stone/dirt instead of digging more!
 */
export class TunnelStory implements DemoStory {
  readonly id = 'night_tunnel' as const;
  readonly idea: DemoIdeaKind = 'tunnel';

  private phase:
    | 'init'
    | 'gather_wood'
    | 'craft_ladders'
    | 'walk_shaft'
    | 'dig_shaft'
    | 'descend'
    | 'carve_branch'
    | 'place_lamp'
    | 'refill_walk_end'
    | 'refill_branch'
    | 'return_shaft'
    | 'climb_out' = 'init';
  private phaseTime = 0;

  private woodTask: WoodGatherTask | null = null;
  private digQueue: { x: number; z: number }[] = [];
  private activeBranch: TunnelBranch | null = null;
  private refillBranchIdx = -1;
  private refillIdx = 0;
  private needLadders = 0;
  private branchCountThisRun = 0;

  isSpiderInvolved(): boolean {
    return false;
  }

  allowsSkyInterrupt(me: PlayerState): boolean {
    // Never yank camera underground during sky interrupts
    return me.y >= 4;
  }

  step(ctx: DemoContextLike, snap: WorldSnapshot, me: PlayerState, dtSec: number): DemoFrameResult | 'done' {
    this.phaseTime += dtSec;
    ctx.setIdea(this.phase === 'gather_wood' ? 'wood' : 'tunnel');

    const { w, d } = ctx.worldBounds(snap);

    if (this.phase === 'init') {
      const totalCells = ctx.memory.tunnelBranches.reduce((acc, b) => acc + b.cells.length, 0);
      const ringExists =
        ctx.memory.tunnelPerimeterRingDone ||
        hasUndergroundPerimeterRing(ctx.deps.getBlock, w, d);
      if (ringExists) ctx.memory.tunnelPerimeterRingDone = true;

      // Dense tunnels + perimeter ring -> refill one entire branch instead of digging more!
      if (ctx.memory.tunnelShaft && ctx.memory.tunnelBranches.length >= 3 && totalCells >= 32 && ringExists) {
        this.refillBranchIdx = 0;
        this.activeBranch = ctx.memory.tunnelBranches[0];
        this.refillIdx = this.activeBranch.cells.length - 1;
        const sh = ctx.memory.tunnelShaft;
        ctx.startWalk({ x: sh.x + 0.5, y: sh.surfaceY, z: sh.z + 0.5 });
        this.phase = 'walk_shaft';
        this.phaseTime = 0;
        return ctx.calmCam();
      }

      // Gate digging on owning a firefly_lamp!
      if ((me.inventory.firefly_lamp ?? 0) < 1) {
        return 'done';
      }

      if (!ctx.memory.tunnelShaft) {
        const spot = ctx.findFlatMeadow(snap, me, 2);
        if (!spot) return 'done';
        ctx.memory.tunnelShaft = { x: spot.x, z: spot.z, surfaceY: spot.y };
        this.needLadders = Math.max(2, spot.y - 1);
      } else {
        this.needLadders = 0;
      }

      const sh = ctx.memory.tunnelShaft;
      const missingLadders = Math.max(0, this.needLadders - (me.inventory.ladder ?? 0));
      if (missingLadders > 0) {
        const needWood = Math.ceil(missingLadders / 3) * 2;
        if ((me.inventory.wood ?? 0) < needWood) {
          this.woodTask = new WoodGatherTask(needWood, 4);
          this.phase = 'gather_wood';
          this.phaseTime = 0;
          return ctx.calmCam();
        }
        this.phase = 'craft_ladders';
        this.phaseTime = 0;
        return ctx.calmCam();
      }

      ctx.startWalk({ x: sh.x + 0.5, y: sh.surfaceY, z: sh.z + 0.5 });
      this.phase = 'walk_shaft';
      this.phaseTime = 0;
      return ctx.calmCam();
    }

    if (this.phase === 'gather_wood') {
      if (!this.woodTask) return 'done';
      const res = this.woodTask.step(ctx, snap, me, dtSec);
      if (res === 'done') {
        this.woodTask = null;
        this.phase = 'craft_ladders';
        this.phaseTime = 0;
      }
      return res === 'done' ? ctx.calmCam() : res;
    }

    if (this.phase === 'craft_ladders') {
      if ((me.inventory.ladder ?? 0) < this.needLadders && (me.inventory.wood ?? 0) >= 2) {
        if (ctx.cooldown <= 0) {
          ctx.deps.sendCommand({ type: 'craft', recipeId: 'ladder' });
          ctx.setCooldown(0.25);
        }
        return ctx.calmCam();
      }
      const sh = ctx.memory.tunnelShaft!;
      ctx.startWalk({ x: sh.x + 0.5, y: sh.surfaceY, z: sh.z + 0.5 });
      this.phase = 'walk_shaft';
      this.phaseTime = 0;
      return ctx.calmCam();
    }

    const sh = ctx.memory.tunnelShaft;
    if (!sh) return 'done';

    if (this.phase === 'walk_shaft') {
      const wres = ctx.tickWalk(snap, me, dtSec, 1.4);
      if (wres === 'stuck' || this.phaseTime > 16) return 'done';
      if (wres === 'arrived') {
        ctx.sendStop(me);
        const alreadyDug =
          ctx.deps.getBlock(sh.x, 1, sh.z) !== 'stone' ||
          ctx.deps.getBlock(sh.x, 2, sh.z) === 'ladder';
        this.phase = alreadyDug ? 'descend' : 'dig_shaft';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.34, 7.2);
    }

    if (this.phase === 'dig_shaft') {
      if (ctx.cooldown > 0) return ctx.calmCam(0, 0.42, 6.2);
      const curY = Math.floor(me.y);
      if (curY <= 1) {
        // Ensure reachable shaft cells from y=1..surfaceY-1 have a climbable ladder (skip out-of-range upper rungs!)
        if (this.phaseTime <= 20) {
          for (let y = 1; y < sh.surfaceY; y++) {
            if (
              ctx.deps.getBlock(sh.x, y, sh.z) === 'air' &&
              (me.inventory.ladder ?? 0) >= 1 &&
              ctx.canPlaceAt(snap, me, sh.x, y, sh.z, 'ladder').ok
            ) {
              const res = ctx.tryPlaceBlock(snap, me, sh.x, y, sh.z, 'ladder');
              if (res === 'sent' || res === 'cleared') {
                ctx.setCooldown(0.22);
                return ctx.calmCam(0, 0.38, 6.0);
              }
            }
          }
        }
        this.beginNextBranch(ctx, w, d);
        return ctx.calmCam(0, 0.34, 6.0);
      }

      // Place ladder rung at current shaft level BEFORE mining beneath feet
      if (curY < sh.surfaceY && ctx.deps.getBlock(sh.x, curY, sh.z) === 'air' && (me.inventory.ladder ?? 0) >= 1) {
        ctx.deps.sendCommand({ type: 'placeBlock', x: sh.x, y: curY, z: sh.z, item: 'ladder' });
        ctx.setCooldown(0.24);
        return ctx.calmCam(0, 0.4, 6.0);
      }
      // Mine block directly beneath feet in shaft
      const bBelow = ctx.deps.getBlock(sh.x, curY - 1, sh.z);
      if (bBelow !== 'air' && bBelow !== 'ladder') {
        ctx.deps.sendCommand({ type: 'mineBlock', x: sh.x, y: curY - 1, z: sh.z });
        ctx.setCooldown(0.28);
        return ctx.calmCam(0, 0.44, 6.0);
      }
      // Step down into shaft
      ctx.deps.sendCommand({ type: 'moveTo', x: sh.x + 0.5, y: Math.max(1, curY - 1), z: sh.z + 0.5 });
      ctx.setCooldown(0.32);
      return ctx.calmCam(0, 0.42, 6.0);
    }

    if (this.phase === 'descend') {
      if (me.y <= 1.6) {
        if (this.refillBranchIdx >= 0 && this.activeBranch) {
          this.phase = 'refill_walk_end';
          this.phaseTime = 0;
          const endCell = this.activeBranch.cells[this.activeBranch.cells.length - 1];
          if (endCell) ctx.startWalk({ x: endCell.x + 0.5, y: 1, z: endCell.z + 0.5 });
          return ctx.calmCam();
        }
        this.beginNextBranch(ctx, w, d);
        return ctx.calmCam(0, 0.34, 6.0);
      }
      if (ctx.cooldown <= 0 && (!me.moveTarget || me.moveTarget.y > 1.5)) {
        ctx.deps.sendCommand({
          type: 'moveTo',
          x: sh.x + 0.5,
          y: 1,
          z: sh.z + 0.5,
        });
        ctx.setCooldown(0.5);
      }
      return ctx.calmCam(0, 0.42, 6.0);
    }

    // --- Refill branch completely with stone/dirt ---
    if (this.phase === 'refill_walk_end') {
      const br = this.activeBranch;
      if (!br || br.cells.length === 0) {
        this.finishToSurface(ctx, sh);
        return ctx.calmCam();
      }
      const wres = ctx.tickWalk(snap, me, dtSec, 1.8, { allowTerrainSkills: false });
      if (wres !== 'walking' || this.phaseTime > 16) {
        ctx.sendStop(me);
        if (br.lampSpot && ctx.deps.getBlock(br.lampSpot.x, br.lampSpot.y, br.lampSpot.z) === 'firefly_lamp') {
          ctx.deps.sendCommand({
            type: 'mineBlock',
            x: br.lampSpot.x,
            y: br.lampSpot.y,
            z: br.lampSpot.z,
          });
        }
        this.phase = 'refill_branch';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.34, 6.2);
    }

    if (this.phase === 'refill_branch') {
      const br = this.activeBranch;
      if (!br || this.refillIdx < 0) {
        if (this.refillBranchIdx >= 0) {
          ctx.memory.tunnelBranches.splice(this.refillBranchIdx, 1);
          this.refillBranchIdx = -1;
        }
        this.finishToSurface(ctx, sh);
        return ctx.calmCam();
      }
      const cell = br.cells[this.refillIdx];
      // Step one cell back toward shaft before plugging cell behind us
      const prevCell = this.refillIdx > 0 ? br.cells[this.refillIdx - 1] : { x: sh.x, z: sh.z };
      const distCell = Math.hypot(cell.x + 0.5 - me.x, cell.z + 0.5 - me.z);
      if (distCell < 0.85 || distCell > PLACE_RADIUS - 0.4) {
        ctx.deps.sendCommand({ type: 'moveTo', x: prevCell.x + 0.5, y: 1, z: prevCell.z + 0.5 });
        return ctx.calmCam(0, 0.32, 6.0);
      }
      if (ctx.cooldown > 0) {
        return ctx.calmCam(0, 0.32, 6.0);
      }
      const fillItem: ItemType = (me.inventory.stone ?? 0) >= 1 ? 'stone' : 'dirt';
      if (this.phaseTime > 12) {
        this.refillIdx--;
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.32, 6.0);
      }
      if ((me.inventory[fillItem] ?? 0) >= 1) {
        for (const ry of [2, 1]) {
          if (ctx.deps.getBlock(cell.x, ry, cell.z) === 'air') {
            const res = ctx.tryPlaceBlock(snap, me, cell.x, ry, cell.z, fillItem);
            if (res === 'sent' || res === 'cleared') {
              ctx.setCooldown(0.24);
              return ctx.calmCam(0, 0.32, 6.0);
            }
            if (res === 'out_of_range') {
              ctx.deps.sendCommand({ type: 'moveTo', x: prevCell.x + 0.5, y: 1, z: prevCell.z + 0.5 });
              return ctx.calmCam(0, 0.32, 6.0);
            }
          }
        }
      }
      this.refillIdx--;
      this.phaseTime = 0;
      return ctx.calmCam(0, 0.32, 6.0);
    }

    // --- Carve branched y=1 tunnel ---
    if (this.phase === 'carve_branch') {
      if (this.digQueue.length === 0) {
        if (this.branchCountThisRun < 2) {
          this.beginNextBranch(ctx, w, d);
          return ctx.calmCam(0, 0.32, 6.0);
        }
        this.phase = 'place_lamp';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.3, 6.0);
      }
      const cell = this.digQueue[0];
      const dCell = Math.hypot(cell.x + 0.5 - me.x, cell.z + 0.5 - me.z);
      if (dCell > MINE_RADIUS - 0.8) {
        ctx.startWalk({ x: cell.x + 0.5, y: 1, z: cell.z + 0.5 });
        ctx.tickWalk(snap, me, dtSec, 1.5, { allowTerrainSkills: false });
        return ctx.calmCam(0, 0.32, 6.0);
      }
      if (ctx.cooldown <= 0) {
        for (const y of [2, 1]) {
          const b = ctx.deps.getBlock(cell.x, y, cell.z);
          if (isSolidBlock(b) && b !== 'ladder' && b !== 'firefly_lamp') {
            ctx.deps.sendCommand({ type: 'mineBlock', x: cell.x, y, z: cell.z });
            ctx.setCooldown(0.26);
            return ctx.calmCam(0, 0.3, 5.8);
          }
        }
        ctx.deps.sendCommand({ type: 'moveTo', x: cell.x + 0.5, y: 1, z: cell.z + 0.5 });
        if (this.activeBranch && !this.activeBranch.cells.some((c) => c.x === cell.x && c.z === cell.z)) {
          this.activeBranch.cells.push({ x: cell.x, z: cell.z });
        }
        this.digQueue.shift();
        ctx.setCooldown(0.28);
      }
      return ctx.calmCam(0, 0.32, 6.0);
    }

    if (this.phase === 'place_lamp') {
      const cells = this.activeBranch?.cells ?? [];
      const lampCell = cells[cells.length - 1] ?? { x: sh.x + 1, z: sh.z };
      const distLamp = Math.hypot(lampCell.x + 0.5 - me.x, lampCell.z + 0.5 - me.z);
      if (
        (me.inventory.firefly_lamp ?? 0) >= 1 &&
        distLamp <= PLACE_RADIUS &&
        ctx.deps.getBlock(lampCell.x, 1, lampCell.z) === 'air'
      ) {
        ctx.deps.sendCommand({
          type: 'placeBlock',
          x: lampCell.x,
          y: 1,
          z: lampCell.z,
          item: 'firefly_lamp',
        });
        if (this.activeBranch) {
          this.activeBranch.lampSpot = { x: lampCell.x, y: 1, z: lampCell.z };
        }
      }
      this.finishToSurface(ctx, sh);
      return ctx.calmCam(0, 0.28, 6.2);
    }

    if (this.phase === 'return_shaft') {
      const wres = ctx.tickWalk(snap, me, dtSec, 0.55, { allowTerrainSkills: false });
      if (wres !== 'walking' || this.phaseTime > 18) {
        ctx.sendStop(me);
        this.phase = 'climb_out';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.32, 6.0);
    }

    // climb_out: move straight up the ladder column to surfaceY, placing any missing reachable rungs!
    if (me.y >= sh.surfaceY - 0.3) {
      ctx.sendStop(me);
      return 'done';
    }
    const climbY = Math.floor(me.y);
    if (
      ctx.cooldown <= 0 &&
      climbY >= 1 &&
      climbY < sh.surfaceY &&
      ctx.deps.getBlock(sh.x, climbY, sh.z) === 'air' &&
      (me.inventory.ladder ?? 0) >= 1 &&
      ctx.canPlaceAt(snap, me, sh.x, climbY, sh.z, 'ladder').ok
    ) {
      const res = ctx.tryPlaceBlock(snap, me, sh.x, climbY, sh.z, 'ladder');
      if (res === 'sent' || res === 'cleared') {
        ctx.setCooldown(0.22);
        return ctx.calmCam(0, 0.15, 6.4);
      }
    }
    if (ctx.cooldown <= 0 && (!me.moveTarget || me.moveTarget.y < sh.surfaceY - 0.5)) {
      ctx.deps.sendCommand({
        type: 'moveTo',
        x: sh.x + 0.5,
        y: sh.surfaceY,
        z: sh.z + 0.5,
      });
      ctx.setCooldown(0.6);
    }
    if (this.phaseTime > 16) return 'done';
    return ctx.calmCam(0, 0.15, 6.4);
  }

  private beginNextBranch(ctx: DemoContextLike, w: number, d: number): void {
    const sh = ctx.memory.tunnelShaft!;
    const dirs: [number, number][] = [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ];
    const dirIdx = (ctx.memory.tunnelBranches.length + this.branchCountThisRun) % dirs.length;
    const [dx, dz] = dirs[dirIdx];
    const length = 5;
    const queue: { x: number; z: number }[] = [];
    for (let i = 1; i <= length; i++) {
      const tx = Math.max(3, Math.min(w - 4, sh.x + dx * i));
      const tz = Math.max(3, Math.min(d - 4, sh.z + dz * i));
      queue.push({ x: tx, z: tz });
    }
    const branch: TunnelBranch = { cells: [], lampSpot: null };
    ctx.memory.tunnelBranches.push(branch);
    this.activeBranch = branch;
    this.digQueue = queue;
    this.branchCountThisRun++;
    this.phase = 'carve_branch';
    this.phaseTime = 0;
  }

  private finishToSurface(ctx: DemoContextLike, sh: { x: number; z: number; surfaceY: number }): void {
    ctx.startWalk({ x: sh.x + 0.5, y: 1, z: sh.z + 0.5 });
    this.phase = 'return_shaft';
    this.phaseTime = 0;
  }
}
