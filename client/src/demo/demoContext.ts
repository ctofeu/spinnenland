import {
  CHUNK_SIZE,
  MINE_RADIUS,
  PLACE_RADIUS,
  PLAYER_HEIGHT,
  WORLD_HEIGHT,
  isFlowerBlock,
  isSolidBlock,
  isWaterBlock,
} from '@shared/constants';
import { evaluatePlacement } from '@shared/simulation';
import type {
  BlockRotation,
  BlockType,
  IntVec3,
  ItemType,
  PlacementCheckResult,
  PlayerState,
  WorldSnapshot,
} from '@shared/types';
import type { DemoIdeaKind } from '../thoughtBubbles';
import type {
  DemoContextLike,
  DemoControllerDeps,
  DemoFrameResult,
  DemoWorldMemory,
} from './types';

interface DigUndoEntry {
  pos: IntVec3;
  item: ItemType;
}

const RESTORABLE_TERRAIN_BLOCKS = new Set<BlockType>([
  'dirt',
  'grass',
  'sand',
  'stone',
  'wood',
  'cloud',
]);

/** Minor/navigation/ambient states that should NEVER show distracting thought bubbles. */
export const SILENT_DEMO_IDEAS = new Set<DemoIdeaKind>([
  'thinking',
  'walk',
  'sunrise',
  'moon',
  'night',
  'spider',
  'pet',
  'flower',
  'fireflies',
  'wood',
  'paint',
]);

/** Major story activities that pop briefly (~2s) once at start (Variant B). */
export const MAJOR_DEMO_IDEAS = new Set<DemoIdeaKind>([
  'house',
  'fountain',
  'trampoline',
  'balloon',
  'tunnel',
  'lamp',
  'bouquet',
]);

export class DemoContext implements DemoContextLike {
  readonly deps: DemoControllerDeps;
  readonly memory: DemoWorldMemory;

  private currentIdea: DemoIdeaKind | null = null;
  private ideaTimeLeftSec = 0;
  private lastShownStoryIdea: DemoIdeaKind | null = null;
  private walkTarget: { x: number; y: number; z: number } | null = null;
  private walkStuckSec = 0;
  private walkLastX = 0;
  private walkLastZ = 0;
  private walkSendCooldown = 0;
  private turnSendCooldown = 0;
  private isTurning = false;
  private activeTurnSign = 0;
  private terrainActionCooldown = 0;
  private ledgeEdgeSec = 0;
  private ledgeJumpCooldown = 0;
  private lockedGazeYaw: number | null = null;
  private placeAttempts = new Map<string, number>();
  cooldown = 0;

  // Self-restoring obstacle queues (immediate undo so terrain stays pristine!)
  readonly pillarUndoStack: IntVec3[] = [];
  readonly digUndoQueue: DigUndoEntry[] = [];

  // Trapped-by-others escape state (above-ground: 30s grumpy -> dig out -> restore; underground: immediate non-destructive dig-up!)
  trappedState:
    | 'none'
    | 'grumpy'
    | 'dig_out'
    | 'step_out'
    | 'restore'
    | 'ug_dig_up'
    | 'ug_step_out'
    | 'ug_restore' = 'none';
  trappedTimerSec = 0;
  private trappedExitDir: [number, number] = [1, 0];
  private trappedOrigin: IntVec3 | null = null;
  private trappedTargetY = 6;
  readonly trappedDugBlocks: DigUndoEntry[] = [];

  // Temporary 2-block non-destructive observation perch
  readonly perchBlocks: IntVec3[] = [];
  private perchStepOffStarted = false;

  constructor(deps: DemoControllerDeps, memory: DemoWorldMemory) {
    this.deps = deps;
    this.memory = memory;
  }

  setIdea(idea: DemoIdeaKind | null): void {
    const pid = this.deps.getPlayerId();
    if (idea === null) {
      if (this.currentIdea !== null || this.ideaTimeLeftSec !== 0) {
        this.currentIdea = null;
        this.ideaTimeLeftSec = 0;
        this.deps.setPlayerIdea(pid, null);
      }
      return;
    }
    if (idea === 'grumpy') {
      this.ideaTimeLeftSec = 0;
      if (this.currentIdea !== 'grumpy') {
        this.currentIdea = 'grumpy';
        this.deps.setPlayerIdea(pid, 'grumpy');
      }
      return;
    }
    if (SILENT_DEMO_IDEAS.has(idea) || !MAJOR_DEMO_IDEAS.has(idea)) {
      if (this.currentIdea !== null && this.currentIdea !== 'grumpy') {
        this.currentIdea = null;
        this.ideaTimeLeftSec = 0;
        this.deps.setPlayerIdea(pid, null);
      }
      return;
    }
    // Major idea: show ONCE per story for 2.0s, never re-pop while story continues!
    if (this.lastShownStoryIdea === idea) return;
    this.lastShownStoryIdea = idea;
    this.currentIdea = idea;
    this.ideaTimeLeftSec = 2.0;
    this.deps.setPlayerIdea(pid, idea);
  }

  resetIdeaHistory(): void {
    this.lastShownStoryIdea = null;
    this.ideaTimeLeftSec = 0;
    if (this.currentIdea !== null && this.currentIdea !== 'grumpy') {
      this.currentIdea = null;
      this.deps.setPlayerIdea(this.deps.getPlayerId(), null);
    }
  }

  setCooldown(sec: number): void {
    this.cooldown = Math.max(0, sec);
  }

  tickCooldown(dtSec: number): void {
    this.cooldown = Math.max(0, this.cooldown - dtSec);
    this.turnSendCooldown = Math.max(0, this.turnSendCooldown - dtSec);
    this.walkSendCooldown = Math.max(0, this.walkSendCooldown - dtSec);
    this.terrainActionCooldown = Math.max(0, this.terrainActionCooldown - dtSec);
    this.ledgeJumpCooldown = Math.max(0, this.ledgeJumpCooldown - dtSec);
    if (this.ideaTimeLeftSec > 0 && this.currentIdea !== 'grumpy') {
      this.ideaTimeLeftSec = Math.max(0, this.ideaTimeLeftSec - dtSec);
      if (this.ideaTimeLeftSec <= 0 && this.currentIdea !== null) {
        this.currentIdea = null;
        this.deps.setPlayerIdea(this.deps.getPlayerId(), null);
      }
    }
  }

  isSightlineBlocked(
    me: PlayerState,
    dirX: number,
    dirY: number,
    dirZ: number,
    maxDist = 18
  ): boolean {
    const len = Math.hypot(dirX, dirY, dirZ);
    if (len < 0.001) return false;
    const ux = dirX / len;
    const uy = dirY / len;
    const uz = dirZ / len;
    const ox = me.x;
    const oy = me.y + 1.15;
    const oz = me.z;
    for (let d = 1.2; d <= maxDist; d += 0.75) {
      const bx = Math.floor(ox + ux * d);
      const by = Math.floor(oy + uy * d);
      const bz = Math.floor(oz + uz * d);
      if (by >= WORLD_HEIGHT || by < 0) return false;
      const b = this.deps.getBlock(bx, by, bz);
      if (isSolidBlock(b) || b === 'leaves') {
        return true;
      }
    }
    return false;
  }

  calmCam(yawDelta = 0, desiredPitch = 0.34, desiredDist = 7.4): DemoFrameResult {
    return {
      demoCameraActive: true,
      yawDelta,
      desiredPitch,
      desiredDist,
    };
  }

  lockGaze(yaw: number): void {
    this.lockedGazeYaw = yaw;
  }

  clearGaze(): void {
    this.lockedGazeYaw = null;
  }

  private stepSmoothTurn(me: PlayerState, wantYaw: number): void {
    if (me.sleeping || me.ridingBalloonId || me.lure) {
      // Never emit moveDir while sleeping/luring/riding: simulation treats any moveDir as canceling lure/sleep!
      this.isTurning = false;
      this.activeTurnSign = 0;
      return;
    }
    if (this.walkTarget !== null || me.moveTarget !== null || me.moving) {
      if (this.isTurning) {
        this.isTurning = false;
        this.activeTurnSign = 0;
        if (!me.moveTarget && !me.moving) {
          this.deps.sendCommand({ type: 'moveDir', dx: 0, dz: 0, forward: 0, turn: 0 });
        }
      }
      return;
    }
    let diff = wantYaw - me.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const sign = Math.sign(diff);

    if (this.isTurning) {
      if (Math.abs(diff) <= 0.09 || (this.activeTurnSign !== 0 && sign !== this.activeTurnSign)) {
        this.deps.sendCommand({ type: 'moveDir', dx: 0, dz: 0, forward: 0, turn: 0 });
        this.isTurning = false;
        this.activeTurnSign = 0;
        this.turnSendCooldown = 0.25;
      }
      return;
    }

    if (Math.abs(diff) <= 0.24) return;
    if (this.turnSendCooldown <= 0) {
      const turnMag = Math.min(0.75, Math.max(0.2, Math.abs(diff) / 0.85));
      this.deps.sendCommand({
        type: 'moveDir',
        dx: 0,
        dz: 0,
        forward: 0,
        turn: sign * turnMag,
      });
      this.isTurning = true;
      this.activeTurnSign = sign;
      this.turnSendCooldown = 0.12;
    }
  }

  gazeCamera(
    me: PlayerState,
    targetYaw: number,
    desiredPitch: number,
    desiredDist: number,
    dtSec: number
  ): DemoFrameResult {
    this.stepSmoothTurn(me, targetYaw);
    const camYaw = this.lockedGazeYaw ?? targetYaw;
    void dtSec;
    return {
      demoCameraActive: true,
      targetYaw: camYaw + Math.PI,
      desiredPitch,
      desiredDist,
    };
  }

  faceToward(me: PlayerState, tx: number, tz: number, _dtSec: number): void {
    const dx = tx - me.x;
    const dz = tz - me.z;
    if (Math.hypot(dx, dz) < 0.35) return;
    this.stepSmoothTurn(me, Math.atan2(dx, dz));
  }

  sendStop(me: PlayerState): void {
    this.walkTarget = null;
    this.walkStuckSec = 0;
    const wasTurning = this.isTurning;
    this.isTurning = false;
    this.activeTurnSign = 0;
    if (me.moving || me.moveTarget || wasTurning) {
      this.deps.sendCommand({ type: 'stopMove' });
    }
  }

  startWalk(target: { x: number; y: number; z: number }): void {
    this.walkTarget = { x: target.x, y: target.y, z: target.z };
    this.walkStuckSec = 0;
    this.walkLastX = -999;
    this.walkLastZ = -999;
    this.walkSendCooldown = 0;
  }

  clearWalk(): void {
    this.walkTarget = null;
    this.walkStuckSec = 0;
  }

  resetNavigation(): void {
    this.walkTarget = null;
    this.walkStuckSec = 0;
    this.ledgeEdgeSec = 0;
    this.lockedGazeYaw = null;
    this.pillarUndoStack.length = 0;
    this.digUndoQueue.length = 0;
    this.trappedState = 'none';
    this.trappedTimerSec = 0;
    this.trappedOrigin = null;
    this.trappedDugBlocks.length = 0;
    this.perchBlocks.length = 0;
    this.perchStepOffStarted = false;
    this.isTurning = false;
    this.activeTurnSign = 0;
    this.placeAttempts.clear();
  }

  canPlaceAt(
    snap: WorldSnapshot,
    me: PlayerState,
    x: number,
    y: number,
    z: number,
    item: ItemType
  ): PlacementCheckResult {
    const { w, d } = this.worldBounds(snap);
    const inBounds = (bx: number, by: number, bz: number) =>
      bx >= 0 && bx < w && bz >= 0 && bz < d && by >= 0 && by < WORLD_HEIGHT;
    const waterSourceCount = snap.fountainStrengths ? Object.keys(snap.fountainStrengths).length : 0;
    return evaluatePlacement(
      me,
      x,
      y,
      z,
      item,
      (bx, by, bz) => this.deps.getBlock(bx, by, bz),
      inBounds,
      waterSourceCount
    );
  }

  tryPlaceBlock(
    snap: WorldSnapshot,
    me: PlayerState,
    x: number,
    y: number,
    z: number,
    item: ItemType,
    opts?: { rotation?: BlockRotation; clearSoft?: boolean; maxAttempts?: number }
  ): 'placed' | 'sent' | 'cleared' | 'out_of_range' | 'failed' {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    const key = `${ix},${iy},${iz},${item}`;
    const maxAttempts = opts?.maxAttempts ?? 4;

    if (this.deps.getBlock(ix, iy, iz) === item) {
      this.placeAttempts.delete(key);
      return 'placed';
    }

    const check = this.canPlaceAt(snap, me, ix, iy, iz, item);
    if (!check.ok) {
      if (check.reason === 'out_of_range') {
        return 'out_of_range';
      }
      if (check.reason === 'occupied' && opts?.clearSoft !== false) {
        const requiredCells: IntVec3[] =
          item === 'web_trampoline'
            ? [
                { x: ix, y: iy, z: iz },
                { x: ix + 1, y: iy, z: iz },
                { x: ix + 1, y: iy, z: iz + 1 },
                { x: ix, y: iy, z: iz + 1 },
              ]
            : item === 'wood_door'
              ? [
                  { x: ix, y: iy, z: iz },
                  { x: ix, y: iy + 1, z: iz },
                ]
              : [{ x: ix, y: iy, z: iz }];

        for (const cell of requiredCells) {
          const b = this.deps.getBlock(cell.x, cell.y, cell.z);
          if (isFlowerBlock(b) || b === 'leaves' || b === 'sapling' || b === 'glow_mushroom') {
            const dist3d = Math.hypot(
              cell.x + 0.5 - me.x,
              cell.y + 0.5 - (me.y + PLAYER_HEIGHT * 0.5),
              cell.z + 0.5 - me.z
            );
            if (dist3d <= MINE_RADIUS) {
              const attempts = (this.placeAttempts.get(key) ?? 0) + 1;
              if (attempts > maxAttempts) {
                return 'failed';
              }
              this.placeAttempts.set(key, attempts);
              this.deps.sendCommand({ type: 'mineBlock', x: cell.x, y: cell.y, z: cell.z });
              this.setCooldown(0.3);
              return 'cleared';
            }
            return 'out_of_range';
          }
        }
      }
      return 'failed';
    }

    const attempts = (this.placeAttempts.get(key) ?? 0) + 1;
    if (attempts > maxAttempts) {
      return 'failed';
    }
    this.placeAttempts.set(key, attempts);
    this.deps.sendCommand({
      type: 'placeBlock',
      x: ix,
      y: iy,
      z: iz,
      item,
      rotation: opts?.rotation,
    });
    return 'sent';
  }

  getPendingRestoreCount(): number {
    return this.pillarUndoStack.length + this.digUndoQueue.length;
  }

  worldBounds(snap: WorldSnapshot): { w: number; d: number } {
    return {
      w: snap.worldChunksX * CHUNK_SIZE,
      d: snap.worldChunksZ * CHUNK_SIZE,
    };
  }

  findSurfaceY(ix: number, iz: number): number {
    for (let y = WORLD_HEIGHT - 2; y >= 1; y--) {
      const b = this.deps.getBlock(ix, y, iz);
      if (b === 'grass' || b === 'dirt' || b === 'sand' || b === 'stone') {
        return y + 1;
      }
    }
    return 6;
  }

  isWalkable(ix: number, iz: number, refY: number): boolean {
    const sy = this.findSurfaceY(ix, iz);
    if (Math.abs(sy - refY) > 1) return false;
    const below = this.deps.getBlock(ix, sy - 1, iz);
    if (isWaterBlock(below)) return false;
    const at = this.deps.getBlock(ix, sy, iz);
    if (isWaterBlock(at) || isSolidBlock(at)) return false;
    const head = this.deps.getBlock(ix, sy + 1, iz);
    return !isSolidBlock(head);
  }

  isIndoorCeiling(me: PlayerState): boolean {
    const ix = Math.floor(me.x);
    const iz = Math.floor(me.z);
    const iy = Math.floor(me.y);
    for (let y = iy + 2; y <= Math.min(WORLD_HEIGHT - 1, iy + 6); y++) {
      const b = this.deps.getBlock(ix, y, iz);
      if (isSolidBlock(b) && b !== 'leaves' && b !== 'cloud') {
        return true;
      }
    }
    return false;
  }

  /** True if enclosed on all 4 cardinal sides (solid non-door) with no wood_door nearby. */
  isEnclosedWithoutDoor(me: PlayerState): boolean {
    const px = Math.floor(me.x);
    const py = Math.floor(me.y);
    const pz = Math.floor(me.z);
    const dirs: [number, number][] = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    let blockedSides = 0;
    for (const [dx, dz] of dirs) {
      let sideBlocked = false;
      for (let dist = 1; dist <= 2; dist++) {
        const b0 = this.deps.getBlock(px + dx * dist, py, pz + dz * dist);
        const b1 = this.deps.getBlock(px + dx * dist, py + 1, pz + dz * dist);
        if (b0 === 'wood_door' || b1 === 'wood_door') return false;
        if (isSolidBlock(b0) || isSolidBlock(b1)) {
          sideBlocked = true;
          break;
        }
      }
      if (sideBlocked) blockedSides++;
    }
    if (blockedSides < 4) return false;
    // Check slightly wider area for any door inside the same room
    for (let dx = -4; dx <= 4; dx++) {
      for (let dz = -4; dz <= 4; dz++) {
        if (this.deps.getBlock(px + dx, py, pz + dz) === 'wood_door') {
          return false;
        }
      }
    }
    return true;
  }

  findNearestDryLand(me: PlayerState, maxR = 12): { x: number; y: number; z: number } | null {
    const px = Math.floor(me.x);
    const pz = Math.floor(me.z);
    for (let r = 1; r <= maxR; r++) {
      let best: { x: number; y: number; z: number } | null = null;
      let bestD = Infinity;
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const tx = px + dx;
          const tz = pz + dz;
          const sy = this.findSurfaceY(tx, tz);
          const below = this.deps.getBlock(tx, sy - 1, tz);
          const at = this.deps.getBlock(tx, sy, tz);
          if (isWaterBlock(below) || isWaterBlock(at) || isSolidBlock(at)) continue;
          const head = this.deps.getBlock(tx, sy + 1, tz);
          if (isSolidBlock(head)) continue;
          const d = Math.hypot(dx, dz);
          if (d < bestD) {
            bestD = d;
            best = { x: tx + 0.5, y: sy, z: tz + 0.5 };
          }
        }
      }
      if (best) return best;
    }
    return null;
  }

  /** If currently standing in water and dry land is nearby, gently walks onto land. Returns true while moving out. */
  ensureDryLand(snap: WorldSnapshot, me: PlayerState, dtSec: number): boolean {
    if (!me.inWater) return false;
    const land = this.findNearestDryLand(me, 12);
    if (!land) return false;
    if (
      !this.walkTarget ||
      Math.hypot(this.walkTarget.x - land.x, this.walkTarget.z - land.z) > 1.5
    ) {
      this.startWalk(land);
    }
    const res = this.tickWalk(snap, me, dtSec, 0.85, { allowTerrainSkills: false });
    return res === 'walking';
  }

  /** True if below the local surface without any nearby climbable ladder or rope. */
  isTrappedUnderground(me: PlayerState): boolean {
    const px = Math.floor(me.x);
    const py = Math.floor(me.y);
    const pz = Math.floor(me.z);
    const surfY = this.findSurfaceY(px, pz);
    if (py >= surfY - 1) return false;
    for (let dx = -3; dx <= 3; dx++) {
      for (let dz = -3; dz <= 3; dz++) {
        for (let y = Math.max(1, py); y <= Math.min(surfY, py + 2); y++) {
          const b = this.deps.getBlock(px + dx, y, pz + dz);
          if (b === 'ladder' || b === 'rope') return false;
        }
      }
    }
    return true;
  }

  hasPerch(): boolean {
    return this.perchBlocks.length > 0;
  }

  /** Finds a nearby dry, walkable spot elevated +1..+4 blocks above the baseline near `(nearX, nearZ)`. */
  findElevatedVantage(
    snap: WorldSnapshot,
    nearX: number,
    nearZ: number,
    maxR = 6
  ): { x: number; y: number; z: number; elevationGain: number } | null {
    const { w, d } = this.worldBounds(snap);
    const cx = Math.round(nearX);
    const cz = Math.round(nearZ);
    const baseY = this.findSurfaceY(cx, cz);
    let best: { x: number; y: number; z: number; elevationGain: number } | null = null;
    let bestScore = -Infinity;
    for (let dx = -maxR; dx <= maxR; dx++) {
      for (let dz = -maxR; dz <= maxR; dz++) {
        const tx = cx + dx;
        const tz = cz + dz;
        if (tx < 3 || tz < 3 || tx > w - 4 || tz > d - 4) continue;
        const sy = this.findSurfaceY(tx, tz);
        const gain = sy - baseY;
        if (gain < 1 || gain > 4) continue;
        const below = this.deps.getBlock(tx, sy - 1, tz);
        const at = this.deps.getBlock(tx, sy, tz);
        const head = this.deps.getBlock(tx, sy + 1, tz);
        if (isWaterBlock(below) || isWaterBlock(at) || isSolidBlock(at) || isSolidBlock(head)) continue;
        const score = gain * 2 - Math.hypot(dx, dz) * 0.25;
        if (score > bestScore) {
          bestScore = score;
          best = { x: tx + 0.5, y: sy, z: tz + 0.5, elevationGain: gain };
        }
      }
    }
    return best;
  }

  /**
   * Builds a temporary non-destructive lookout perch (`targetBlocks`, default 2) underfoot.
   * Returns true while still building, false once perched or unable to build higher.
   */
  stepBuildPerch(
    me: PlayerState,
    targetBlocks = 4,
    sightDir?: { x: number; y: number; z: number }
  ): boolean {
    if (sightDir && !this.isSightlineBlocked(me, sightDir.x, sightDir.y, sightDir.z, 18)) {
      return false;
    }
    if (this.perchBlocks.length >= targetBlocks) return false;
    if (this.cooldown > 0) return true;
    const item = this.pickTempBuildItem(me);
    if (!item) return false;
    const px = Math.floor(me.x);
    const py = Math.floor(me.y);
    const pz = Math.floor(me.z);
    if (py + 2 >= WORLD_HEIGHT) return false;
    if (
      isSolidBlock(this.deps.getBlock(px, py + 1, pz)) ||
      isSolidBlock(this.deps.getBlock(px, py + 2, pz))
    ) {
      return false;
    }
    const snap = this.deps.getSnapshot();
    if (snap) {
      const check = this.canPlaceAt(snap, me, px, py, pz, item);
      if (!check.ok || !check.pillarLift) return false;
    }
    this.deps.sendCommand({ type: 'placeBlock', x: px, y: py, z: pz, item });
    this.perchBlocks.push({ x: px, y: py, z: pz });
    this.setCooldown(0.32);
    return true;
  }

  /**
   * Steps sideways off the temporary lookout perch and removes all perch blocks top-to-bottom.
   * Returns true while dismantling, false once completely cleaned up.
   */
  stepDismantlePerch(snap: WorldSnapshot, me: PlayerState, dtSec: number): boolean {
    if (this.perchBlocks.length === 0) {
      this.perchStepOffStarted = false;
      return false;
    }
    const base = this.perchBlocks[0];
    const px = Math.floor(me.x);
    const pz = Math.floor(me.z);
    if (px === base.x && pz === base.z) {
      if (!this.perchStepOffStarted) {
        this.perchStepOffStarted = true;
        const dirs: [number, number][] = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ];
        const { w, d } = this.worldBounds(snap);
        for (const [dx, dz] of dirs) {
          const tx = Math.max(2, Math.min(w - 3, base.x + dx));
          const tz = Math.max(2, Math.min(d - 3, base.z + dz));
          const sy = this.findSurfaceY(tx, tz);
          if (!isWaterBlock(this.deps.getBlock(tx, sy - 1, tz)) && !isSolidBlock(this.deps.getBlock(tx, sy, tz))) {
            this.startWalk({ x: tx + 0.5, y: sy, z: tz + 0.5 });
            break;
          }
        }
      }
      this.tickWalk(snap, me, dtSec, 0.7, { allowTerrainSkills: false });
      return true;
    }
    this.perchStepOffStarted = false;
    if (this.cooldown > 0) return true;
    const top = this.perchBlocks[this.perchBlocks.length - 1];
    if (this.deps.getBlock(top.x, top.y, top.z) === 'air') {
      this.perchBlocks.pop();
      return this.perchBlocks.length > 0;
    }
    this.deps.sendCommand({ type: 'mineBlock', x: top.x, y: top.y, z: top.z });
    this.setCooldown(0.28);
    return true;
  }

  triggerTrappedEscape(me: PlayerState): void {
    if (this.trappedState !== 'none') return;
    // Underground trapped: immediately dig up & pillar up non-destructively (NO grumpy wait!)
    if (this.isTrappedUnderground(me)) {
      const px = Math.floor(me.x);
      const py = Math.floor(me.y);
      const pz = Math.floor(me.z);
      this.trappedOrigin = { x: px, y: py, z: pz };
      this.trappedTargetY = this.findSurfaceY(px, pz);
      this.trappedDugBlocks.length = 0;
      this.trappedTimerSec = 0;
      this.sendStop(me);
      this.trappedState = 'ug_dig_up';
      return;
    }
    if (!this.isEnclosedWithoutDoor(me)) return;
    this.trappedState = 'grumpy';
    this.trappedTimerSec = 0;
    this.trappedOrigin = { x: Math.floor(me.x), y: Math.floor(me.y), z: Math.floor(me.z) };
    this.trappedDugBlocks.length = 0;
    this.sendStop(me);
    this.setIdea('grumpy');
  }

  stepTrappedEscape(snap: WorldSnapshot, me: PlayerState, dtSec: number): DemoFrameResult | null {
    if (this.trappedState === 'none') return null;

    // --- Non-destructive underground escape: dig straight up, pillar up, step aside, restore surface cap! ---
    if (this.trappedState === 'ug_dig_up') {
      const px = this.trappedOrigin?.x ?? Math.floor(me.x);
      const pz = this.trappedOrigin?.z ?? Math.floor(me.z);
      const py = Math.floor(me.y);
      // Clean previous pillar block underneath as soon as we have stacked >= 2 blocks
      if (this.pillarUndoStack.length >= 2 && this.cooldown <= 0) {
        const oldest = this.pillarUndoStack[0];
        if (oldest.y <= py - 2) {
          this.pillarUndoStack.shift();
          if (this.deps.getBlock(oldest.x, oldest.y, oldest.z) !== 'air') {
            this.deps.sendCommand({ type: 'mineBlock', x: oldest.x, y: oldest.y, z: oldest.z });
            this.setCooldown(0.24);
            return this.calmCam(0, 0.2, 6.4);
          }
        }
      }
      if (py >= this.trappedTargetY) {
        const dirs: [number, number][] = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ];
        const { w, d } = this.worldBounds(snap);
        for (const [dx, dz] of dirs) {
          const tx = Math.max(2, Math.min(w - 3, px + dx));
          const tz = Math.max(2, Math.min(d - 3, pz + dz));
          if (!isSolidBlock(this.deps.getBlock(tx, this.trappedTargetY, tz))) {
            this.startWalk({ x: tx + 0.5, y: this.trappedTargetY, z: tz + 0.5 });
            break;
          }
        }
        this.trappedState = 'ug_step_out';
        this.trappedTimerSec = 0;
        return this.calmCam(0, 0.28, 6.8);
      }
      if (this.cooldown > 0) return this.calmCam(0, 0.16, 6.2);
      // Clear headroom (y+2 then y+1), recording blocks so we can restore the top surface cap
      for (const cy of [py + 2, py + 1]) {
        if (cy >= WORLD_HEIGHT) continue;
        const b = this.deps.getBlock(px, cy, pz);
        if (isSolidBlock(b)) {
          const restoreItem: ItemType = b === 'grass' ? 'dirt' : (b as ItemType);
          this.trappedDugBlocks.push({ pos: { x: px, y: cy, z: pz }, item: restoreItem });
          this.deps.sendCommand({ type: 'mineBlock', x: px, y: cy, z: pz });
          this.setCooldown(0.26);
          return this.calmCam(0, 0.15, 6.2);
        }
      }
      const item = this.pickTempBuildItem(me);
      if (!item) {
        this.trappedState = 'none';
        return null;
      }
      this.deps.sendCommand({ type: 'placeBlock', x: px, y: py, z: pz, item });
      this.pillarUndoStack.push({ x: px, y: py, z: pz });
      this.setCooldown(0.3);
      return this.calmCam(0, 0.2, 6.4);
    }

    if (this.trappedState === 'ug_step_out') {
      this.trappedTimerSec += dtSec;
      const wres = this.tickWalk(snap, me, dtSec, 0.7, { allowTerrainSkills: false });
      if (wres !== 'walking' || this.trappedTimerSec > 5.0) {
        this.sendStop(me);
        this.trappedState = 'ug_restore';
        this.trappedTimerSec = 0;
      }
      return this.calmCam(0, 0.3, 6.8);
    }

    if (this.trappedState === 'ug_restore') {
      // 1. Remove any remaining temporary pillar block(s)
      if (this.pillarUndoStack.length > 0) {
        if (this.cooldown <= 0) {
          const top = this.pillarUndoStack.pop()!;
          if (this.deps.getBlock(top.x, top.y, top.z) !== 'air') {
            this.deps.sendCommand({ type: 'mineBlock', x: top.x, y: top.y, z: top.z });
            this.setCooldown(0.24);
          }
        }
        return this.calmCam(0, 0.32, 6.8);
      }
      // 2. Restore the top 1–2 surface cap blocks so the meadow stays intact!
      const capBlocks = this.trappedDugBlocks
        .filter((e) => e.pos.y >= this.trappedTargetY - 2 && e.pos.y < this.trappedTargetY)
        .sort((a, b) => a.pos.y - b.pos.y);
      if (capBlocks.length > 0) {
        const entry = capBlocks[0];
        const idx = this.trappedDugBlocks.indexOf(entry);
        if (this.cooldown <= 0) {
          if (idx >= 0) this.trappedDugBlocks.splice(idx, 1);
          if (this.deps.getBlock(entry.pos.x, entry.pos.y, entry.pos.z) === 'air') {
            const item = (me.inventory[entry.item] ?? 0) >= 1 ? entry.item : this.pickTempBuildItem(me);
            if (item) {
              this.deps.sendCommand({
                type: 'placeBlock',
                x: entry.pos.x,
                y: entry.pos.y,
                z: entry.pos.z,
                item,
              });
              this.setCooldown(0.26);
            }
          }
        }
        return this.calmCam(0, 0.32, 6.8);
      }
      this.trappedDugBlocks.length = 0;
      this.trappedState = 'none';
      this.trappedOrigin = null;
      return null;
    }

    if (this.trappedState === 'grumpy') {
      // If someone freed us (removed a wall or added a door), immediately resume normal play!
      if (!this.isEnclosedWithoutDoor(me)) {
        this.trappedState = 'none';
        this.trappedTimerSec = 0;
        this.setIdea('thinking');
        return null;
      }
      this.setIdea('grumpy');
      this.trappedTimerSec += dtSec;
      if (this.trappedTimerSec >= 30.0) {
        // Pick cardinal exit direction with clearest wall (prefer thin 1-block wall opening to air)
        const px = Math.floor(me.x);
        const py = Math.floor(me.y);
        const pz = Math.floor(me.z);
        const dirs: [number, number][] = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ];
        let bestDir: [number, number] = [1, 0];
        let bestScore = Infinity;
        for (const [dx, dz] of dirs) {
          const b2 = this.deps.getBlock(px + dx * 2, py, pz + dz * 2);
          const b2h = this.deps.getBlock(px + dx * 2, py + 1, pz + dz * 2);
          const score = (isSolidBlock(b2) ? 2 : 0) + (isSolidBlock(b2h) ? 2 : 0);
          if (score < bestScore) {
            bestScore = score;
            bestDir = [dx, dz];
          }
        }
        this.trappedExitDir = bestDir;
        this.trappedOrigin = { x: px, y: py, z: pz };
        this.trappedDugBlocks.length = 0;
        this.trappedState = 'dig_out';
        this.trappedTimerSec = 0;
      }
      return this.calmCam(Math.sin(this.trappedTimerSec * 2.2) * 0.08, 0.28, 6.0);
    }

    if (this.trappedState === 'dig_out' && this.trappedOrigin) {
      const [dx, dz] = this.trappedExitDir;
      const wx = this.trappedOrigin.x + dx;
      const wy = this.trappedOrigin.y;
      const wz = this.trappedOrigin.z + dz;
      for (const cy of [wy + 1, wy]) {
        const b = this.deps.getBlock(wx, cy, wz);
        if (isSolidBlock(b) && b !== 'wood_door') {
          if (this.cooldown <= 0) {
            const restoreItem: ItemType = b === 'grass' ? 'dirt' : (b as ItemType);
            this.trappedDugBlocks.push({ pos: { x: wx, y: cy, z: wz }, item: restoreItem });
            this.deps.sendCommand({ type: 'mineBlock', x: wx, y: cy, z: wz });
            this.setCooldown(0.32);
          }
          return this.calmCam(0, 0.3, 6.2);
        }
      }
      const outsideTarget = {
        x: this.trappedOrigin.x + dx * 2.5 + 0.5,
        y: wy,
        z: this.trappedOrigin.z + dz * 2.5 + 0.5,
      };
      this.startWalk(outsideTarget);
      this.trappedState = 'step_out';
      this.trappedTimerSec = 0;
      return this.calmCam(0, 0.32, 6.8);
    }

    if (this.trappedState === 'step_out') {
      this.trappedTimerSec += dtSec;
      const wres = this.tickWalk(snap, me, dtSec, 0.75, { allowTerrainSkills: false });
      if (wres !== 'walking' || this.trappedTimerSec > 6.0) {
        this.sendStop(me);
        this.trappedState = 'restore';
        this.trappedTimerSec = 0;
      }
      return this.calmCam(0, 0.32, 7.0);
    }

    // restore exact blocks back into the wall from outside!
    while (this.trappedDugBlocks.length > 0) {
      const entry = this.trappedDugBlocks[0];
      const cur = this.deps.getBlock(entry.pos.x, entry.pos.y, entry.pos.z);
      if (cur !== 'air') {
        this.trappedDugBlocks.shift();
        continue;
      }
      const item = (me.inventory[entry.item] ?? 0) >= 1 ? entry.item : this.pickTempBuildItem(me);
      if (!item) {
        this.trappedDugBlocks.shift();
        continue;
      }
      if (this.cooldown <= 0) {
        this.trappedDugBlocks.shift();
        this.deps.sendCommand({
          type: 'placeBlock',
          x: entry.pos.x,
          y: entry.pos.y,
          z: entry.pos.z,
          item,
        });
        this.setCooldown(0.32);
      }
      return this.calmCam(0, 0.3, 6.8);
    }

    this.trappedState = 'none';
    this.trappedTimerSec = 0;
    this.trappedOrigin = null;
    this.setIdea('thinking');
    return null;
  }

  findNearestBlock(
    me: PlayerState,
    pred: (b: BlockType, x: number, y: number, z: number) => boolean,
    maxR: number,
    minDist = 0
  ): IntVec3 | null {
    const cx = Math.floor(me.x);
    const cz = Math.floor(me.z);
    let best: IntVec3 | null = null;
    let bestD2 = maxR * maxR + 1;
    const minD2 = minDist * minDist;
    for (let dx = -maxR; dx <= maxR; dx++) {
      for (let dz = -maxR; dz <= maxR; dz++) {
        const d2xz = dx * dx + dz * dz;
        if (d2xz > bestD2 || d2xz < minD2) continue;
        const ix = cx + dx;
        const iz = cz + dz;
        const sy = this.findSurfaceY(ix, iz);
        for (let y = Math.max(1, sy - 2); y <= Math.min(WORLD_HEIGHT - 1, sy + 4); y++) {
          const b = this.deps.getBlock(ix, y, iz);
          if (pred(b, ix, y, iz)) {
            if (d2xz < bestD2) {
              bestD2 = d2xz;
              best = { x: ix, y, z: iz };
            }
          }
        }
      }
    }
    return best;
  }

  findTreeTrunk(me: PlayerState, maxR: number): IntVec3 | null {
    const cx = Math.floor(me.x);
    const cz = Math.floor(me.z);
    let best: IntVec3 | null = null;
    let bestD = Infinity;
    for (let dx = -maxR; dx <= maxR; dx++) {
      for (let dz = -maxR; dz <= maxR; dz++) {
        const ix = cx + dx;
        const iz = cz + dz;
        const sy = this.findSurfaceY(ix, iz);
        const b = this.deps.getBlock(ix, sy, iz);
        if (b === 'tree_trunk' || b === 'wood') {
          const hasLeavesAbove =
            this.deps.getBlock(ix, sy + 2, iz) === 'leaves' ||
            this.deps.getBlock(ix, sy + 3, iz) === 'leaves' ||
            this.deps.getBlock(ix, sy + 4, iz) === 'leaves';
          if (!hasLeavesAbove) continue;
          const d = Math.hypot(dx, dz);
          if (d < bestD) {
            bestD = d;
            best = { x: ix, y: sy, z: iz };
          }
        }
      }
    }
    return best;
  }

  findFlatMeadow(
    snap: WorldSnapshot,
    me: PlayerState,
    radius: number,
    excludePos?: { x: number; z: number; dist: number } | null
  ): IntVec3 | null {
    const { w, d } = this.worldBounds(snap);
    const margin = Math.max(4, radius + 3);
    const cx = Math.floor(me.x);
    const cz = Math.floor(me.z);

    let best: IntVec3 | null = null;
    let bestScore = Infinity;

    for (let r = 3; r <= 24; r += 2) {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const tx = Math.round(cx + Math.cos(a) * r);
        const tz = Math.round(cz + Math.sin(a) * r);
        if (tx < margin || tz < margin || tx > w - margin || tz > d - margin) continue;
        if (excludePos && Math.hypot(tx - excludePos.x, tz - excludePos.z) < excludePos.dist) {
          continue;
        }
        const sy = this.findSurfaceY(tx, tz);
        if (sy < 3 || sy > WORLD_HEIGHT - 6) continue;
        let flat = true;
        let flowerCount = 0;
        for (let dx = -radius; dx <= radius && flat; dx++) {
          for (let dz = -radius; dz <= radius && flat; dz++) {
            const gx = tx + dx;
            const gz = tz + dz;
            if (this.findSurfaceY(gx, gz) !== sy) {
              flat = false;
              break;
            }
            const gBlock = this.deps.getBlock(gx, sy - 1, gz);
            if (gBlock !== 'grass' && gBlock !== 'dirt' && gBlock !== 'sand') {
              flat = false;
              break;
            }
            const ab = this.deps.getBlock(gx, sy, gz);
            if (ab === 'air') continue;
            if (isFlowerBlock(ab)) {
              flowerCount++;
              continue;
            }
            flat = false;
            break;
          }
        }
        if (!flat) continue;
        const score = Math.hypot(tx - me.x, tz - me.z) + flowerCount * 3;
        if (score < bestScore) {
          bestScore = score;
          best = { x: tx, y: sy, z: tz };
        }
      }
      if (best) return best;
    }
    return best;
  }

  findScenicWaypoint(
    snap: WorldSnapshot,
    me: PlayerState,
    minDist: number,
    maxDist: number
  ): { x: number; y: number; z: number } {
    const { w, d } = this.worldBounds(snap);
    const margin = 4;
    for (let attempt = 0; attempt < 18; attempt++) {
      const a = Math.random() * Math.PI * 2;
      const dist = minDist + Math.random() * Math.max(1, maxDist - minDist);
      const tx = Math.max(margin, Math.min(w - margin, Math.round(me.x + Math.cos(a) * dist)));
      const tz = Math.max(margin, Math.min(d - margin, Math.round(me.z + Math.sin(a) * dist)));
      const sy = this.findSurfaceY(tx, tz);
      const below = this.deps.getBlock(tx, sy - 1, tz);
      if (isWaterBlock(below)) continue;
      if (isSolidBlock(this.deps.getBlock(tx, sy, tz))) continue;
      return { x: tx + 0.5, y: sy, z: tz + 0.5 };
    }
    return {
      x: Math.max(margin, Math.min(w - margin, me.x + 2)),
      y: this.findSurfaceY(Math.floor(me.x + 2), Math.floor(me.z)),
      z: Math.max(margin, Math.min(d - margin, me.z)),
    };
  }

  pickTempBuildItem(me: PlayerState): ItemType | null {
    const order: ItemType[] = ['dirt', 'stone', 'wood', 'sand'];
    for (const item of order) {
      if ((me.inventory[item] ?? 0) >= 1) return item;
    }
    return null;
  }

  /**
   * Immediately restores temporary pillar-up and dig-down blocks once safe:
   * - Pillar-up: removes any block beneath current standing block (length >= 2) or once player steps sideways off the column.
   * - Dig-down: refills overhead blocks that are >= 2 blocks above feet, or all remaining blocks once player steps sideways off the column.
   */
  flushObstacleRestores(me: PlayerState): boolean {
    if (this.terrainActionCooldown > 0) return false;
    const px = Math.floor(me.x);
    const py = Math.floor(me.y);
    const pz = Math.floor(me.z);

    // 1. Self-restoring pillar-up cleanup
    if (this.pillarUndoStack.length >= 2) {
      const oldest = this.pillarUndoStack[0];
      const dist = Math.hypot(oldest.x + 0.5 - me.x, oldest.y + 0.5 - (me.y + 0.6), oldest.z + 0.5 - me.z);
      if (dist <= MINE_RADIUS && !(oldest.x === px && oldest.y === py - 1 && oldest.z === pz)) {
        this.pillarUndoStack.shift();
        const cur = this.deps.getBlock(oldest.x, oldest.y, oldest.z);
        if (cur !== 'air') {
          this.deps.sendCommand({ type: 'mineBlock', x: oldest.x, y: oldest.y, z: oldest.z });
          this.terrainActionCooldown = 0.28;
          return true;
        }
      }
    } else if (this.pillarUndoStack.length === 1) {
      const top = this.pillarUndoStack[0];
      // Once player has stepped 1 block sideways off the pillar column, remove the final top block!
      if (top.x !== px || top.z !== pz) {
        const dist = Math.hypot(top.x + 0.5 - me.x, top.y + 0.5 - (me.y + 0.6), top.z + 0.5 - me.z);
        if (dist <= MINE_RADIUS) {
          this.pillarUndoStack.shift();
          const cur = this.deps.getBlock(top.x, top.y, top.z);
          if (cur !== 'air') {
            this.deps.sendCommand({ type: 'mineBlock', x: top.x, y: top.y, z: top.z });
            this.terrainActionCooldown = 0.28;
            return true;
          }
        }
      }
    }

    // 2. Self-restoring dig-down overhead refill
    for (let i = 0; i < this.digUndoQueue.length; i++) {
      const entry = this.digUndoQueue[i];
      const steppedSideways = entry.pos.x !== px || entry.pos.z !== pz;
      const safelyOverhead = entry.pos.y >= py + 2;
      if (!steppedSideways && !safelyOverhead) continue;
      const dist = Math.hypot(
        entry.pos.x + 0.5 - me.x,
        entry.pos.y + 0.5 - (me.y + 0.6),
        entry.pos.z + 0.5 - me.z
      );
      if (dist > PLACE_RADIUS) continue;
      const cur = this.deps.getBlock(entry.pos.x, entry.pos.y, entry.pos.z);
      if (cur !== 'air') {
        this.digUndoQueue.splice(i, 1);
        i--;
        continue;
      }
      const itemToPlace = (me.inventory[entry.item] ?? 0) >= 1 ? entry.item : this.pickTempBuildItem(me);
      if (!itemToPlace) continue;
      this.digUndoQueue.splice(i, 1);
      this.deps.sendCommand({
        type: 'placeBlock',
        x: entry.pos.x,
        y: entry.pos.y,
        z: entry.pos.z,
        item: itemToPlace,
      });
      this.terrainActionCooldown = 0.28;
      return true;
    }

    return false;
  }

  private tryObstaclePillarUp(me: PlayerState): boolean {
    if (!this.walkTarget || this.terrainActionCooldown > 0) return false;
    if (this.walkTarget.y <= me.y + 0.8) return false;
    const item = this.pickTempBuildItem(me);
    if (!item) return false;
    const px = Math.floor(me.x);
    const py = Math.floor(me.y);
    const pz = Math.floor(me.z);
    if (py + 2 >= WORLD_HEIGHT) return false;
    if (
      isSolidBlock(this.deps.getBlock(px, py + 1, pz)) ||
      isSolidBlock(this.deps.getBlock(px, py + 2, pz))
    ) {
      return false;
    }
    const snap = this.deps.getSnapshot();
    if (snap) {
      const check = this.canPlaceAt(snap, me, px, py, pz, item);
      if (!check.ok || !check.pillarLift) return false;
    }

    this.deps.sendCommand({
      type: 'placeBlock',
      x: px,
      y: py,
      z: pz,
      item,
    });
    this.pillarUndoStack.push({ x: px, y: py, z: pz });
    this.terrainActionCooldown = 0.34;
    this.walkStuckSec = 0;
    return true;
  }

  private hasBottomSideExit(px: number, pz: number, targetY: number): boolean {
    const destY = Math.max(1, targetY);
    const dirs: [number, number][] = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const [dx, dz] of dirs) {
      const nx = px + dx;
      const nz = pz + dz;
      if (
        !isSolidBlock(this.deps.getBlock(nx, destY, nz)) &&
        !isSolidBlock(this.deps.getBlock(nx, destY + 1, nz))
      ) {
        return true;
      }
    }
    return false;
  }

  private tryObstacleDigDown(me: PlayerState): boolean {
    if (!this.walkTarget || this.terrainActionCooldown > 0) return false;
    if (this.walkTarget.y >= me.y - 0.8) return false;
    const px = Math.floor(me.x);
    const py = Math.floor(me.y);
    const pz = Math.floor(me.z);
    if (py <= 1) return false;

    const below = this.deps.getBlock(px, py - 1, pz);
    if (!RESTORABLE_TERRAIN_BLOCKS.has(below)) return false;

    // Only begin digging down if there is a clear side exit at the bottom
    if (this.digUndoQueue.length === 0) {
      const targetFloor = Math.max(1, Math.floor(this.walkTarget.y));
      if (!this.hasBottomSideExit(px, pz, targetFloor)) {
        return false;
      }
    }

    const restoreItem: ItemType = below === 'grass' ? 'dirt' : (below as ItemType);
    this.digUndoQueue.push({ pos: { x: px, y: py - 1, z: pz }, item: restoreItem });
    this.deps.sendCommand({ type: 'mineBlock', x: px, y: py - 1, z: pz });
    this.terrainActionCooldown = 0.34;
    this.walkStuckSec = 0;
    return true;
  }

  private tryObstacleMineAhead(me: PlayerState): boolean {
    if (!this.walkTarget || this.terrainActionCooldown > 0) return false;
    const dx = this.walkTarget.x - me.x;
    const dz = this.walkTarget.z - me.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.6) return false;
    const stepX = Math.abs(dx) >= Math.abs(dz) ? Math.sign(dx) : 0;
    const stepZ = Math.abs(dx) < Math.abs(dz) ? Math.sign(dz) : 0;
    const tx = Math.floor(me.x) + stepX;
    const ty = Math.floor(me.y);
    const tz = Math.floor(me.z) + stepZ;

    for (const checkY of [ty + 1, ty]) {
      if (checkY <= 0) continue;
      const b = this.deps.getBlock(tx, checkY, tz);
      if (isSolidBlock(b) && b !== 'leaves' && b !== 'wood_door' && b !== 'wood_wall' && b !== 'wood_window') {
        this.deps.sendCommand({ type: 'mineBlock', x: tx, y: checkY, z: tz });
        this.terrainActionCooldown = 0.36;
        this.walkStuckSec = 0;
        return true;
      }
    }
    return false;
  }

  tickWalk(
    _snap: WorldSnapshot,
    me: PlayerState,
    dtSec: number,
    arriveRadius = 1.0,
    opts?: { allowTerrainSkills?: boolean; speedScale?: number }
  ): 'walking' | 'arrived' | 'stuck' {
    // Always flush safe pillar-up/dig-down restores promptly as we move!
    this.flushObstacleRestores(me);

    if (!this.walkTarget) return 'arrived';

    const dist = Math.hypot(this.walkTarget.x - me.x, this.walkTarget.z - me.z);
    if (dist <= arriveRadius && Math.abs(this.walkTarget.y - me.y) <= 1.8) {
      this.walkTarget = null;
      this.walkStuckSec = 0;
      this.ledgeEdgeSec = 0;
      return 'arrived';
    }

    // Track progress to detect walls/chasm ledges
    const moved = Math.hypot(me.x - this.walkLastX, me.z - this.walkLastZ);
    if (moved < 0.08) {
      this.walkStuckSec += dtSec;
    } else {
      this.walkStuckSec = 0;
      this.walkLastX = me.x;
      this.walkLastZ = me.z;
    }

    // Ledge escape jump / confirmed drop when stuck at chasm edge
    if (me.atChasmEdge && me.onGround && this.ledgeJumpCooldown <= 0) {
      this.ledgeEdgeSec += dtSec;
      if (this.ledgeEdgeSec >= 0.6) {
        if (this.walkTarget.y < me.y - 1.2) {
          // Send second moveTo to confirm intentional 2-click chasm drop
          this.deps.sendCommand({
            type: 'moveTo',
            x: this.walkTarget.x,
            y: this.walkTarget.y,
            z: this.walkTarget.z,
          });
          this.ledgeEdgeSec = 0;
          this.ledgeJumpCooldown = 1.0;
          return 'walking';
        }
        const len = Math.max(0.01, dist);
        this.deps.sendCommand({
          type: 'doubleClickJump',
          dirX: (this.walkTarget.x - me.x) / len,
          dirZ: (this.walkTarget.z - me.z) / len,
        });
        this.ledgeEdgeSec = 0;
        this.ledgeJumpCooldown = 1.4;
        return 'walking';
      }
    } else {
      this.ledgeEdgeSec = 0;
    }

    const allowSkills = opts?.allowTerrainSkills ?? true;
    if (allowSkills && this.walkStuckSec > 0.75) {
      if (this.tryObstaclePillarUp(me)) return 'walking';
      if (this.tryObstacleDigDown(me)) return 'walking';
    }
    if (allowSkills && this.walkStuckSec > 1.35) {
      if (this.tryObstacleMineAhead(me)) return 'walking';
    }

    if (this.walkStuckSec > 3.8) {
      this.walkTarget = null;
      this.walkStuckSec = 0;
      if (allowSkills && (this.isTrappedUnderground(me) || this.isEnclosedWithoutDoor(me))) {
        this.triggerTrappedEscape(me);
      }
      return 'stuck';
    }

    // Issue calm moveTo commands periodically (avoid spamming 60 Hz)
    if (this.walkSendCooldown <= 0 && (!me.moveTarget || moved < 0.04)) {
      this.deps.sendCommand({
        type: 'moveTo',
        x: this.walkTarget.x,
        y: this.walkTarget.y,
        z: this.walkTarget.z,
        speedScale: opts?.speedScale ?? 0.72,
      });
      this.walkSendCooldown = 0.65;
    }

    return 'walking';
  }
}
