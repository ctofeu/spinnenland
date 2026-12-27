import {
  BALLOON_SPECS,
  BLOCK_PALETTE,
  BLOCK_TO_ID,
  BOUQUET_IDLE_DELAY_MS,
  CHUNK_SIZE,
  CLIMB_SPEED,
  CLOUD_DRIFT_INTERVAL_MS,
  CRAFTING_RECIPES,
  DAY_NIGHT_CYCLE_MS,
  DAY_PHASE_DAWN_START,
  DAY_PHASE_DUSK_START,
  DAY_PHASE_NIGHT_START,
  DEFAULT_FOUNTAIN_STRENGTH,
  FOUNTAIN_STRENGTH_BUDGETS,
  GLOW_MUSHROOM_DURATION_MS,
  GRASS_GROW_DELAY_MS,
  GRAVITY,
  type FountainStrength,
  INTERACT_RADIUS,
  JUMP_HORIZONTAL_SPEED,
  JUMP_VELOCITY,
  MAX_PERSONAL_SPIDERS_PER_PLAYER,
  MAX_WATER_SOURCES,
  MAX_WILD_GLOW_MUSHROOMS,
  MINE_RADIUS,
  PLACEABLE_BLOCK_ITEMS,
  PLAYER_HEIGHT,
  PLAYER_PALETTE,
  PLAYER_RADIUS,
  PLAYER_SPEED,
  PLAYER_TURN_SPEED,
  PLACE_RADIUS,
  RECIPE_ORDER,
  SAPLING_GROW_DELAY_MS,
  SPIDER_BRIEF_DURATION_MS,
  SPIDER_CLIMB_SPEED,
  SPIDER_COLOR_FLOWER,
  SPIDER_COLOR_HEX,
  SPIDER_LOOP_COOLDOWN_MS,
  SPIDER_LURE_DURATION_MS,
  SPIDER_RAPPEL_SPEED,
  SPIDER_ROLE_HATS,
  SPIDER_WALK_SPEED,
  SPIDER_WORK_SPECS,
  STARTER_INVENTORY,
  WADE_SPEED,
  WATER_TICK_INTERVAL,
  WORLD_HEIGHT,
  isBlockReplaceable,
  isFlowerBlock,
  isSolidBlock,
  isWaterBlock,
  preservesGrassBelow,
} from './constants';
import { deserializeSave, serializeChunks, serializeSave } from './saveFormat';
import type {
  ActionMode,
  AirTrick,
  Balloon,
  BlockRotation,
  BlockType,
  BoomerangProjectile,
  ChunkData,
  ClientCommand,
  Firefly,
  GlowCocoonState,
  ItemType,
  NightBalloonState,
  PersonalSpider,
  PlacementCheckResult,
  PlayerLook,
  PlayerState,
  RecipeId,
  SilkBall,
  SimEvent,
  SpiderBase,
  SpinnenlandSaveFile,
  ToolType,
  WorldGenOptions,
  WorldSnapshot,
  WorldSpider,
} from './types';
import { chunkIndex, generateStarterWorld, voxelIndex, type WorldLandmarks } from './worldGen';

interface QueuedCommand {
  playerId: string;
  command: ClientCommand;
}

export function getAutoTool(targetBlock: BlockType, actionMode: ActionMode): ToolType {
  if (actionMode === 'interact') return 'hand';
  switch (targetBlock) {
    case 'stone':
      return 'pickaxe';
    case 'grass':
    case 'dirt':
    case 'sand':
      return 'shovel';
    case 'tree_trunk':
    case 'wood':
    case 'wood_wall':
    case 'wood_window':
    case 'wood_door':
    case 'wood_stairs':
      return 'axe';
    default:
      return 'hand';
  }
}

export function isDualActionTarget(block: BlockType): boolean {
  return (
    block === 'ladder' ||
    block === 'rope' ||
    block === 'water' ||
    block === 'sleeping_bag' ||
    block === 'wood_door' ||
    isFlowerBlock(block)
  );
}

/**
 * Pure placement validator shared identically by server/simulation and client ghost preview.
 * Pillar-lift ONLY applies when placing directly into the player's exact feet voxel
 * (`ix === Math.floor(player.x) && iz === Math.floor(player.z) && iy === feetY`).
 * Adjacent voxels never redirect under the player or trigger pillar-lift.
 */
export function isRotatableBlock(block: BlockType): boolean {
  return (
    block === 'wood_door' ||
    block === 'wood_window' ||
    block === 'ladder' ||
    block === 'wood_stairs'
  );
}

/**
 * Pure placement-time alignment helper (shared by server simulation & client 3D ghost preview).
 * Orientation is computed ONLY once at placement and frozen in `blockRotations`.
 */
export function computeAutoBlockRotation(
  item: ItemType,
  ix: number,
  iy: number,
  iz: number,
  playerYaw: number,
  buildDown: boolean,
  getBlock: (x: number, y: number, z: number) => BlockType,
  getRotation: (x: number, y: number, z: number) => BlockRotation
): BlockRotation {
  const sx = Math.sin(playerYaw);
  const cz = Math.cos(playerYaw);
  const facingCardinal: BlockRotation =
    Math.abs(sx) >= Math.abs(cz) ? (sx >= 0 ? 1 : 3) : cz >= 0 ? 0 : 2;

  const isWallNeighbor = (b: BlockType): boolean =>
    b === 'wood_wall' ||
    b === 'wood_window' ||
    b === 'wood_door' ||
    (isSolidBlock(b) && b !== 'wood_stairs' && b !== 'cloud');

  if (item === 'wood_door' || item === 'wood_window') {
    const hasX = isWallNeighbor(getBlock(ix + 1, iy, iz)) || isWallNeighbor(getBlock(ix - 1, iy, iz));
    const hasZ = isWallNeighbor(getBlock(ix, iy, iz + 1)) || isWallNeighbor(getBlock(ix, iy, iz - 1));
    if (hasX && !hasZ) return 0; // spans along X (faces Z)
    if (hasZ && !hasX) return 1; // spans along Z (faces X)
    // Fallback: span perpendicular to player facing direction
    return Math.abs(sx) > Math.abs(cz) ? 1 : 0;
  }

  if (item === 'ladder') {
    // Inherit vertical ladder orientation if stacking above/below an existing ladder
    if (getBlock(ix, iy - 1, iz) === 'ladder') return getRotation(ix, iy - 1, iz);
    if (getBlock(ix, iy + 1, iz) === 'ladder') return getRotation(ix, iy + 1, iz);
    // Attach flush against solid wall: 0 -> back on -Z, 1 -> +X, 2 -> +Z, 3 -> -X
    const walls: BlockRotation[] = [];
    if (isSolidBlock(getBlock(ix, iy, iz - 1))) walls.push(0);
    if (isSolidBlock(getBlock(ix + 1, iy, iz))) walls.push(1);
    if (isSolidBlock(getBlock(ix, iy, iz + 1))) walls.push(2);
    if (isSolidBlock(getBlock(ix - 1, iy, iz))) walls.push(3);
    if (walls.length === 1) return walls[0];
    if (walls.length > 1) {
      const backByFacing: BlockRotation =
        Math.abs(sx) >= Math.abs(cz) ? (sx >= 0 ? 1 : 3) : cz >= 0 ? 2 : 0;
      if (walls.includes(backByFacing)) return backByFacing;
      return walls[0];
    }
    return Math.abs(sx) >= Math.abs(cz) ? (sx >= 0 ? 1 : 3) : cz >= 0 ? 2 : 0;
  }

  if (item === 'wood_stairs') {
    // 0 = ascends +Z, 1 = ascends +X, 2 = ascends -Z, 3 = ascends -X
    const horizDirs: [number, number][] = [
      [0, 1],
      [1, 0],
      [0, -1],
      [-1, 0],
    ];
    // 1. Copy adjacent same-level stairs (wide staircases)
    for (const [dx, dz] of horizDirs) {
      if (getBlock(ix + dx, iy, iz + dz) === 'wood_stairs') {
        return getRotation(ix + dx, iy, iz + dz);
      }
    }
    // 2. Copy diagonal step-up/down stairs (continuing a staircase up/down)
    for (const [dx, dz] of horizDirs) {
      if (getBlock(ix + dx, iy - 1, iz + dz) === 'wood_stairs') {
        return getRotation(ix + dx, iy - 1, iz + dz);
      }
      if (getBlock(ix + dx, iy + 1, iz + dz) === 'wood_stairs') {
        return getRotation(ix + dx, iy + 1, iz + dz);
      }
    }
    // 3. Lean high side against a unique neighboring solid ledge
    const solidSides: BlockRotation[] = [];
    for (let dir = 0; dir < 4; dir++) {
      const [dx, dz] = horizDirs[dir];
      const nb = getBlock(ix + dx, iy, iz + dz);
      if (isSolidBlock(nb) && nb !== 'wood_stairs') {
        solidSides.push(dir as BlockRotation);
      }
    }
    if (solidSides.length === 1) {
      return solidSides[0];
    }
    // 4. Fallback: ascend in player facing direction (reversed in build-down mode)
    return (buildDown ? ((facingCardinal + 2) % 4) : facingCardinal) as BlockRotation;
  }

  return 0;
}

export function evaluatePlacement(
  player: PlayerState,
  x: number,
  y: number,
  z: number,
  item: ItemType,
  getBlock: (bx: number, by: number, bz: number) => BlockType,
  inBounds: (bx: number, by: number, bz: number) => boolean,
  waterSourceCount = 0
): PlacementCheckResult {
  if (player.frozen) return { ok: false, reason: 'player_frozen' };
  if (!PLACEABLE_BLOCK_ITEMS.has(item)) return { ok: false, reason: 'invalid_item' };

  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);

  if (!inBounds(ix, iy, iz)) return { ok: false, reason: 'out_of_bounds' };
  if ((player.inventory[item] ?? 0) <= 0) return { ok: false, reason: 'no_item' };

  const dist = Math.hypot(
    ix + 0.5 - player.x,
    iy + 0.5 - (player.y + PLAYER_HEIGHT * 0.5),
    iz + 0.5 - player.z
  );
  if (dist > PLACE_RADIUS) return { ok: false, reason: 'out_of_range' };

  const incoming = item as BlockType;
  const current = getBlock(ix, iy, iz);
  if (!isBlockReplaceable(current, incoming)) {
    return { ok: false, reason: 'occupied' };
  }

  // Saplings can only be planted on top of grass or dirt
  if (incoming === 'sapling') {
    const below = iy > 0 ? getBlock(ix, iy - 1, iz) : 'air';
    if (below !== 'grass' && below !== 'dirt') {
      return { ok: false, reason: 'occupied' };
    }
  }

  // Doors are 2 blocks tall: ensure the upper voxel (iy + 1) is also free!
  if (incoming === 'wood_door') {
    if (!inBounds(ix, iy + 1, iz) || !isBlockReplaceable(getBlock(ix, iy + 1, iz), 'wood_door')) {
      return { ok: false, reason: 'occupied' };
    }
  }

  // Trampoline is 2×2: ensure all 4 horizontal cells are in bounds and replaceable
  if (incoming === 'web_trampoline') {
    const cells: [number, number][] = [
      [ix, iz],
      [ix + 1, iz],
      [ix, iz + 1],
      [ix + 1, iz + 1],
    ];
    for (const [tx, tz] of cells) {
      if (!inBounds(tx, iy, tz) || !isBlockReplaceable(getBlock(tx, iy, tz), 'web_trampoline')) {
        return { ok: false, reason: 'occupied' };
      }
    }
  }

  // Enforce hard limit on placed water sources (flowing water does not count)
  if (incoming === 'water' && current !== 'water' && waterSourceCount >= MAX_WATER_SOURCES) {
    return { ok: false, reason: 'water_source_limit' };
  }

  // Note: Other players' figures NEVER block placement!
  // Only check pillar collision for the placing player's exact OWN feet cell.
  if (isSolidBlock(incoming)) {
    const pxCell = Math.floor(player.x);
    const pzCell = Math.floor(player.z);
    const feetY = Math.floor(player.y + 0.01);
    const headY = Math.floor(player.y + PLAYER_HEIGHT - 0.01);

    if (ix === pxCell && iz === pzCell && iy >= feetY && iy <= headY) {
      if (iy === feetY) {
        const above1 = getBlock(ix, iy + 1, iz);
        const above2 = getBlock(ix, iy + 2, iz);
        const headroomOk =
          inBounds(ix, iy + 2, iz) && !isSolidBlock(above1) && !isSolidBlock(above2);
        if (!headroomOk) {
          return { ok: false, reason: 'pillar_blocked' };
        }
        return { ok: true, pillarLift: true };
      }
      return { ok: false, reason: 'pillar_blocked' };
    }
  }

  return { ok: true, pillarLift: false };
}

export class WorldSimulation {
  seed: number;
  worldChunksX: number;
  worldChunksZ: number;
  worldWidthX: number;
  worldWidthZ: number;
  walkableClouds: boolean;
  nightMode: boolean;
  dayTime = 0.15;
  dayCount = 1;
  nightBalloon: NightBalloonState | null = null;
  glowCocoon: GlowCocoonState | null = null;
  bedtime: { dusksRemaining: number; triggered: boolean } | null = null;
  landmarks: WorldLandmarks;
  tickCount = 0;
  chunks: Map<string, ChunkData>;
  players = new Map<string, PlayerState>();
  personalSpiders = new Map<string, PersonalSpider>();
  worldSpiders = new Map<string, WorldSpider>();
  silkBalls = new Map<string, SilkBall>();
  balloons = new Map<string, Balloon>();
  boomerangs = new Map<string, BoomerangProjectile>();
  fireflies = new Map<string, Firefly>();
  waterLevels = new Map<number, number>();
  fountainStrengths = new Map<string, FountainStrength>();
  blockColors = new Map<string, string>();
  blockRotations = new Map<string, BlockRotation>();
  openDoors = new Set<string>();
  private exposedDirt = new Map<string, number>();
  private decayingLeaves = new Map<string, number>();
  private plantedSaplings = new Map<string, number>();
  private activeFlowCells = new Set<number>();
  spawnPoint: { x: number; y: number; z: number };

  private commandQueue: QueuedCommand[] = [];
  private pendingEvents: SimEvent[] = [];
  private pendingChunkUpdates: { x: number; y: number; z: number; block: BlockType }[] = [];
  private dirtyChunks = new Set<string>();
  private waterDirty = true;
  private waterChangedThisTick = true;
  private simTimeMs = 0;
  private nextEntitySeq = 1;
  private jumpDirByPlayer = new Map<string, { x: number; z: number }>();
  private moveDirByPlayer = new Map<
    string,
    { dx: number; dz: number; preserveYaw: boolean; forward?: number; turn?: number }
  >();
  private move3dByPlayer = new Map<string, { dx: number; dy: number; dz: number; expiresAtMs: number | null }>();
  private flightVelByPlayer = new Map<string, { vx: number; vy: number; vz: number }>();
  private lastNoFanAlertMs = new Map<string, number>();
  private cloudDriftTimerMs = 0;
  private glowMushroomSpawnTimerMs = 0;

  constructor(seed = 421337, options: WorldGenOptions = {}) {
    const generated = generateStarterWorld(seed, options);
    this.seed = generated.seed;
    this.worldChunksX = generated.worldChunksX;
    this.worldChunksZ = generated.worldChunksZ;
    this.worldWidthX = generated.worldChunksX * CHUNK_SIZE;
    this.worldWidthZ = generated.worldChunksZ * CHUNK_SIZE;
    this.walkableClouds = generated.walkableClouds;
    this.nightMode = options.nightMode ?? true;
    this.landmarks = generated.landmarks;
    this.chunks = generated.chunks;
    this.spawnPoint = generated.spawnPoint;
    for (const s of generated.worldSpiders) {
      this.worldSpiders.set(s.id, s);
    }
    if (this.nightMode) {
      this.ensureGlowSpiderAndCocoon();
    }
    this.initWaterLevels();
    this.stepWaterPhysics();
  }

  private packWaterIdx(x: number, y: number, z: number): number {
    return (y * this.worldWidthZ + z) * this.worldWidthX + x;
  }

  private serializeWaterLevels(): Record<string, number> {
    const out: Record<string, number> = {};
    const layer = this.worldWidthX * this.worldWidthZ;
    for (const [idx, lvl] of this.waterLevels.entries()) {
      const y = Math.floor(idx / layer);
      const rem = idx - y * layer;
      const z = Math.floor(rem / this.worldWidthX);
      const x = rem - z * this.worldWidthX;
      out[`${x},${y},${z}`] = lvl;
    }
    return out;
  }

  isWaterDirty(): boolean {
    return this.waterDirty;
  }

  private initWaterLevels(): void {
    this.waterLevels.clear();
    this.activeFlowCells.clear();
    for (let y = 0; y < WORLD_HEIGHT; y++) {
      for (let z = 0; z < this.worldWidthZ; z++) {
        for (let x = 0; x < this.worldWidthX; x++) {
          const b = this.getBlock(x, y, z);
          if (b === 'water' || b === 'water_flow') {
            const idx = this.packWaterIdx(x, y, z);
            this.waterLevels.set(idx, 1);
            if (b === 'water_flow') this.activeFlowCells.add(idx);
          }
        }
      }
    }
    this.waterDirty = true;
    this.waterChangedThisTick = true;
  }

  private markWaterDirtyIfAdjacent(x: number, y: number, z: number): void {
    if (this.waterDirty) return;
    if (
      isWaterBlock(this.getBlock(x, y + 1, z)) ||
      isWaterBlock(this.getBlock(x, y - 1, z)) ||
      isWaterBlock(this.getBlock(x + 1, y, z)) ||
      isWaterBlock(this.getBlock(x - 1, y, z)) ||
      isWaterBlock(this.getBlock(x, y, z + 1)) ||
      isWaterBlock(this.getBlock(x, y, z - 1))
    ) {
      this.waterDirty = true;
    }
  }

  getWaterLevel(x: number, y: number, z: number): number {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    if (!this.inBounds(ix, iy, iz)) return 0;
    const b = this.getBlock(ix, iy, iz);
    if (b === 'water') return 1;
    if (b === 'water_flow') return this.waterLevels.get(this.packWaterIdx(ix, iy, iz)) ?? 1;
    return 0;
  }

  countWaterSources(): number {
    let count = 0;
    for (const chunk of this.chunks.values()) {
      const waterId = BLOCK_TO_ID.water;
      for (let i = 0; i < chunk.blocks.length; i++) {
        if (chunk.blocks[i] === waterId) count++;
      }
    }
    return count;
  }

  private nextId(prefix: string): string {
    return `${prefix}-${this.nextEntitySeq++}`;
  }

  inBounds(x: number, y: number, z: number): boolean {
    return x >= 0 && x < this.worldWidthX && z >= 0 && z < this.worldWidthZ && y >= 0 && y < WORLD_HEIGHT;
  }

  getBlock(x: number, y: number, z: number): BlockType {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    if (!this.inBounds(ix, iy, iz)) return 'air';
    const cx = Math.floor(ix / CHUNK_SIZE);
    const cz = Math.floor(iz / CHUNK_SIZE);
    const lx = ix - cx * CHUNK_SIZE;
    const lz = iz - cz * CHUNK_SIZE;
    const chunk = this.chunks.get(chunkIndex(cx, cz));
    if (!chunk) return 'air';
    return BLOCK_PALETTE[chunk.blocks[voxelIndex(lx, iy, lz)]] ?? 'air';
  }

  setBlock(x: number, y: number, z: number, block: BlockType): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    if (!this.inBounds(ix, iy, iz)) return false;
    const cx = Math.floor(ix / CHUNK_SIZE);
    const cz = Math.floor(iz / CHUNK_SIZE);
    const lx = ix - cx * CHUNK_SIZE;
    const lz = iz - cz * CHUNK_SIZE;
    const key = chunkIndex(cx, cz);
    const chunk = this.chunks.get(key);
    if (!chunk) return false;
    const nextId = BLOCK_TO_ID[block];
    const idx = voxelIndex(lx, iy, lz);
    const prevId = chunk.blocks[idx];
    const keyW = this.packWaterIdx(ix, iy, iz);
    const touchesWater =
      block === 'water' ||
      block === 'water_flow' ||
      prevId === BLOCK_TO_ID.water ||
      prevId === BLOCK_TO_ID.water_flow;
    if (block === 'water') {
      this.waterLevels.set(keyW, 1);
      const fk = `${ix},${iy},${iz}`;
      if (!this.fountainStrengths.has(fk)) {
        this.fountainStrengths.set(fk, DEFAULT_FOUNTAIN_STRENGTH);
      }
    } else if (block !== 'water_flow') {
      this.waterLevels.delete(keyW);
      this.fountainStrengths.delete(`${ix},${iy},${iz}`);
    } else {
      this.fountainStrengths.delete(`${ix},${iy},${iz}`);
    }
    if (block === 'air') {
      this.blockColors.delete(`${ix},${iy},${iz}`);
    }
    if (block !== 'wood_door') {
      this.openDoors.delete(`${ix},${iy},${iz}`);
    }
    if (!isRotatableBlock(block) && block !== 'web_trampoline') {
      this.blockRotations.delete(`${ix},${iy},${iz}`);
    }
    if (block !== 'leaves') {
      this.decayingLeaves.delete(`${ix},${iy},${iz}`);
    }
    if (block === 'sapling') {
      this.plantedSaplings.set(`${ix},${iy},${iz}`, this.simTimeMs);
    } else {
      this.plantedSaplings.delete(`${ix},${iy},${iz}`);
    }
    if (prevId === nextId) return false;
    chunk.blocks[idx] = nextId;
    const voxelKey = `${ix},${iy},${iz}`;
    if (block === 'dirt') {
      const above = this.getBlock(ix, iy + 1, iz);
      if ((!isSolidBlock(above) || preservesGrassBelow(above)) && !isWaterBlock(above)) {
        this.exposedDirt.set(voxelKey, this.simTimeMs);
      } else {
        this.exposedDirt.delete(voxelKey);
      }
    } else {
      this.exposedDirt.delete(voxelKey);
    }
    if (iy > 0) {
      const belowKey = `${ix},${iy - 1},${iz}`;
      const below = this.getBlock(ix, iy - 1, iz);
      const smothersGrass = (isSolidBlock(block) && !preservesGrassBelow(block)) || isWaterBlock(block);
      if (smothersGrass) {
        if (below === 'grass') {
          this.setBlock(ix, iy - 1, iz, 'dirt');
        }
        this.exposedDirt.delete(belowKey);
      } else if (below === 'dirt' && !this.exposedDirt.has(belowKey)) {
        this.exposedDirt.set(belowKey, this.simTimeMs);
      }
    }
    if (touchesWater) {
      this.waterDirty = true;
      this.waterChangedThisTick = true;
    } else {
      this.markWaterDirtyIfAdjacent(ix, iy, iz);
    }
    this.dirtyChunks.add(key);
    if (
      block === 'wood_door' ||
      block === 'wood_window' ||
      prevId === BLOCK_TO_ID.wood_door ||
      prevId === BLOCK_TO_ID.wood_window
    ) {
      if (lx === 0 && cx > 0) this.dirtyChunks.add(chunkIndex(cx - 1, cz));
      if (lx === CHUNK_SIZE - 1 && cx + 1 < this.worldChunksX) this.dirtyChunks.add(chunkIndex(cx + 1, cz));
      if (lz === 0 && cz > 0) this.dirtyChunks.add(chunkIndex(cx, cz - 1));
      if (lz === CHUNK_SIZE - 1 && cz + 1 < this.worldChunksZ) this.dirtyChunks.add(chunkIndex(cx, cz + 1));
    }
    if (
      block === 'firefly_lamp' ||
      block === 'glow_mushroom' ||
      prevId === BLOCK_TO_ID.firefly_lamp ||
      prevId === BLOCK_TO_ID.glow_mushroom
    ) {
      // Rebuild adjacent chunks so warm indoor/tunnel lighting updates immediately!
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const ncx = cx + dx;
          const ncz = cz + dz;
          if (ncx >= 0 && ncx < this.worldChunksX && ncz >= 0 && ncz < this.worldChunksZ) {
            this.dirtyChunks.add(chunkIndex(ncx, ncz));
          }
        }
      }
    }
    this.pendingChunkUpdates.push({ x: ix, y: iy, z: iz, block });
    return true;
  }

  consumeDirtyChunks(): string[] {
    const list = Array.from(this.dirtyChunks);
    this.dirtyChunks.clear();
    return list;
  }

  consumeChunkUpdates(): { x: number; y: number; z: number; block: BlockType }[] {
    const list = this.pendingChunkUpdates;
    this.pendingChunkUpdates = [];
    return list;
  }

  private getDoorPairY(ix: number, iy: number, iz: number): number | null {
    if (iy > 0 && this.getBlock(ix, iy - 1, iz) === 'wood_door') return iy - 1;
    if (iy + 1 < WORLD_HEIGHT && this.getBlock(ix, iy + 1, iz) === 'wood_door') return iy + 1;
    return null;
  }

  private getDoubleDoorPartner(ix: number, iy: number, iz: number): { x: number; z: number } | null {
    const rot = this.blockRotations.get(`${ix},${iy},${iz}`) ?? 0;
    const isUpper = iy > 0 && this.getBlock(ix, iy - 1, iz) === 'wood_door';
    const dx = rot % 2 === 1 ? 0 : 1;
    const dz = rot % 2 === 1 ? 1 : 0;
    const matchesDoor = (cx: number, cz: number): boolean => {
      if (this.getBlock(cx, iy, cz) !== 'wood_door') return false;
      const r = this.blockRotations.get(`${cx},${iy},${cz}`) ?? 0;
      if (r % 2 !== rot % 2) return false;
      const up = iy > 0 && this.getBlock(cx, iy - 1, cz) === 'wood_door';
      return up === isUpper;
    };
    let back = 0;
    while (back < 32 && matchesDoor(ix - dx * (back + 1), iz - dz * (back + 1))) {
      back++;
    }
    if (back % 2 === 1) {
      return { x: ix - dx, z: iz - dz };
    }
    if (matchesDoor(ix + dx, iz + dz)) {
      return { x: ix + dx, z: iz + dz };
    }
    return null;
  }

  private isSpiderClimbableWall(block: BlockType): boolean {
    return isSolidBlock(block) && block !== 'cloud';
  }

  findFloorBelow(x: number, z: number, maxBlockY: number, includeLeaves = false): number {
    const ix = Math.max(0, Math.min(this.worldWidthX - 1, Math.floor(x)));
    const iz = Math.max(0, Math.min(this.worldWidthZ - 1, Math.floor(z)));
    const startY = Math.max(0, Math.min(WORLD_HEIGHT - 1, Math.floor(maxBlockY)));
    for (let y = startY; y >= 0; y--) {
      const b = this.getBlock(ix, y, iz);
      if (isSolidBlock(b) || (includeLeaves && b === 'leaves')) {
        return y + 1;
      }
    }
    return 1;
  }

  private getSpiderSupportY(x: number, y: number, z: number): number {
    const curY = Math.max(1, Math.floor(y + 0.01));
    if (this.getBlock(Math.floor(x), curY, Math.floor(z)) === 'leaves') {
      return curY;
    }
    return this.findFloorBelow(x, z, y - 0.05, true);
  }

  findSurfaceY(x: number, z: number): number {
    const ix = Math.max(0, Math.min(this.worldWidthX - 1, Math.floor(x)));
    const iz = Math.max(0, Math.min(this.worldWidthZ - 1, Math.floor(z)));
    for (let y = WORLD_HEIGHT - 1; y >= 0; y--) {
      const b = this.getBlock(ix, y, iz);
      if (isSolidBlock(b) && b !== 'cloud') {
        return y + 1;
      }
    }
    return 1;
  }

  connectPlayer(playerId: string, look?: Partial<PlayerLook>): PlayerState {
    const existing = this.players.get(playerId);
    if (existing) {
      existing.connected = true;
      existing.frozen = false;
      if (look?.colorIndex !== undefined) {
        const preset = PLAYER_PALETTE[Math.abs(look.colorIndex) % PLAYER_PALETTE.length];
        existing.look = { ...preset };
      }
      this.pendingEvents.push({ type: 'playerReconnected', playerId });
      return existing;
    }

    const idx = this.players.size;
    const preset =
      look?.colorIndex !== undefined
        ? PLAYER_PALETTE[Math.abs(look.colorIndex) % PLAYER_PALETTE.length]
        : PLAYER_PALETTE[idx % PLAYER_PALETTE.length];

    // Slight spiral offset so new players don't stack identically
    const offsetAngle = idx * 1.4;
    const offsetDist = idx === 0 ? 0 : Math.min(2.0, 0.8 + idx * 0.3);
    const sx = this.spawnPoint.x + Math.cos(offsetAngle) * offsetDist;
    const sz = this.spawnPoint.z + Math.sin(offsetAngle) * offsetDist;
    const sy = this.findSurfaceY(sx, sz);

    const player: PlayerState = {
      id: playerId,
      x: sx,
      y: sy,
      z: sz,
      vy: 0,
      yaw: 0,
      onGround: true,
      onLadder: false,
      inWater: false,
      submerged: false,
      atChasmEdge: false,
      connected: true,
      frozen: false,
      look: { ...preset },
      inventory: { ...STARTER_INVENTORY },
      moveTarget: null,
      ridingBalloonId: null,
      moving: false,
      lastActionTick: this.tickCount,
      personalSpiderId: null,
    };
    this.players.set(playerId, player);
    return player;
  }

  disconnectPlayer(playerId: string): boolean {
    const player = this.players.get(playerId);
    if (!player) return false;
    player.connected = false;
    player.frozen = true;
    player.moveTarget = null;
    player.moving = false;
    player.lure = null;
    player.vy = 0;
    this.moveDirByPlayer.delete(playerId);
    this.jumpDirByPlayer.delete(playerId);
    this.pendingEvents.push({ type: 'playerFrozen', playerId });
    return true;
  }

  /** Explicit host cleanup of frozen disconnected players. */
  cleanupDisconnectedPlayers(): string[] {
    const removed: string[] = [];
    for (const [id, player] of this.players.entries()) {
      if (!player.connected && player.frozen) {
        if (player.ridingBalloonId) {
          const balloon = this.balloons.get(player.ridingBalloonId);
          if (balloon && balloon.riderId === id) {
            balloon.riderId = null;
            balloon.active = false;
          }
        }
        if (player.personalSpiderId) {
          this.personalSpiders.delete(player.personalSpiderId);
        }
        this.players.delete(id);
        this.moveDirByPlayer.delete(id);
        this.jumpDirByPlayer.delete(id);
        removed.push(id);
      }
    }
    return removed;
  }

  getPersonalSpiderCount(playerId: string): number {
    let count = 0;
    for (const spider of this.personalSpiders.values()) {
      if (spider.ownerId === playerId) count++;
    }
    return count;
  }

  getAvailableRecipes(playerId: string): RecipeId[] {
    const player = this.players.get(playerId);
    if (!player) return [];
    return RECIPE_ORDER.filter((recipeId) => {
      const def = CRAFTING_RECIPES[recipeId];
      for (const [item, needed] of Object.entries(def.inputs)) {
        if ((player.inventory[item as ItemType] ?? 0) < (needed ?? 0)) {
          return false;
        }
      }
      return true;
    });
  }

  canPlaceBlock(
    playerId: string,
    x: number,
    y: number,
    z: number,
    item: ItemType
  ): PlacementCheckResult {
    const player = this.players.get(playerId);
    if (!player) return { ok: false, reason: 'player_missing' };
    return evaluatePlacement(
      player,
      x,
      y,
      z,
      item,
      (bx, by, bz) => this.getBlock(bx, by, bz),
      (bx, by, bz) => this.inBounds(bx, by, bz),
      this.countWaterSources()
    );
  }

  enqueueCommand(playerId: string, command: ClientCommand): void {
    this.commandQueue.push({ playerId, command });
  }

  tick(dtMs: number): SimEvent[] {
    const dtSec = Math.min(0.1, Math.max(0.001, dtMs / 1000));
    this.tickCount++;
    this.simTimeMs += dtMs;

    // 1. Process commands strictly in arrival order ("wer zuerst am Server ankommt, gewinnt")
    const queued = this.commandQueue;
    this.commandQueue = [];
    for (const item of queued) {
      this.executeCommand(item.playerId, item.command);
    }

    // 2. Step players (movement, auto-step, chasm edge stop, jump, ladder, balloon riding, luring)
    for (const player of this.players.values()) {
      if (player.frozen) continue;
      this.updatePlayerLure(player, dtMs, dtSec);
      this.updatePlayerPhysics(player, dtSec);
    }

    // 3. Step personal spiders (gently follow their owners)
    for (const spider of this.personalSpiders.values()) {
      this.updatePersonalSpider(spider, dtMs, dtSec);
    }

    // 4. Step world spiders (free-roaming wandering spiders with distinct hats & flower colors)
    for (const spider of this.worldSpiders.values()) {
      this.updateWorldSpider(spider, dtMs, dtSec);
    }

    // 5. Step balloons (smooth lift/bobbing according to BalloonKind specs)
    for (const balloon of this.balloons.values()) {
      this.updateBalloon(balloon, dtSec);
    }

    // 5b. Step flying boomerangs (returning arc + balloon popping!)
    for (const b of Array.from(this.boomerangs.values())) {
      this.updateBoomerang(b, dtSec);
    }

    // 6. Step flowing water physics (sources limited; flow falls down & spreads gently)
    if (this.tickCount % WATER_TICK_INTERVAL === 0) {
      this.stepWaterPhysics();
    }

    // 6b. Step unsupported leaf decay after tree trunks are removed
    if (this.tickCount % 3 === 0) {
      this.stepLeafDecay();
    }

    // 7. Auto-grow grass on exposed dirt & grow planted saplings into slim trees
    if (this.tickCount % 15 === 0) {
      this.stepGrassGrowth();
      this.stepSaplingGrowth();
    }

    // 7b. Gently drift untouched walkable clouds across the sky
    if (this.walkableClouds) {
      this.cloudDriftTimerMs += dtMs;
      if (this.cloudDriftTimerMs >= CLOUD_DRIFT_INTERVAL_MS) {
        this.cloudDriftTimerMs = 0;
        this.stepCloudDrift();
      }
    }

    // 8. Optional night mode cycle, sleep fast-forward, glow mushrooms, world fireflies & spider night balloon ritual
    this.updateGlowLights(dtMs);
    this.stepFireflies(dtSec);
    if (this.nightMode) {
      this.stepDayNightCycle(dtMs);
    }

    const events = this.pendingEvents;
    this.pendingEvents = [];
    return events;
  }

  private executeCommand(playerId: string, command: ClientCommand): void {
    const player = this.players.get(playerId);
    if (!player || player.frozen) return;

    if (command.type === 'setBedtimeMode') {
      if (command.dusks === 0) {
        this.bedtime = null;
        for (const p of this.players.values()) {
          if (p.sleeping) p.sleeping = false;
        }
      } else {
        this.bedtime = { dusksRemaining: command.dusks, triggered: false };
        if (!this.nightMode) {
          this.nightMode = true;
          this.ensureGlowSpiderAndCocoon();
        }
      }
      return;
    }

    if (this.bedtime?.triggered) {
      return;
    }

    player.lastActionTick = this.tickCount;

    switch (command.type) {
      case 'moveTo': {
        this.setMoveTarget(player, command.x, command.y, command.z);
        return;
      }

      case 'stopMove': {
        player.moveTarget = null;
        player.moving = false;
        this.moveDirByPlayer.delete(playerId);
        this.move3dByPlayer.delete(playerId);
        return;
      }

      case 'move3d': {
        if (Math.abs(command.dx) < 0.01 && Math.abs(command.dy) < 0.01 && Math.abs(command.dz) < 0.01) {
          this.move3dByPlayer.delete(playerId);
          return;
        }
        player.moveTarget = null;
        this.move3dByPlayer.set(playerId, {
          dx: command.dx,
          dy: command.dy,
          dz: command.dz,
          expiresAtMs: command.step ? this.simTimeMs + 280 : null,
        });
        return;
      }

      case 'dismountBalloon': {
        this.dismountBalloon(player);
        return;
      }

      case 'moveDir': {
        // While airborne on a trampoline bounce, allow directional steering to hop right off!
        if (player.onTrampolineJump && !player.onGround && !player.ridingBalloonId) {
          const fwd = command.forward ?? 0;
          const turn = command.turn ?? 0;
          if (Math.abs(fwd) < 0.01 && Math.abs(turn) < 0.01 && Math.abs(command.dx) < 0.01 && Math.abs(command.dz) < 0.01) {
            this.moveDirByPlayer.delete(playerId);
            return;
          }
          if (command.forward !== undefined || command.turn !== undefined) {
            const steerYaw = player.yaw + turn * 0.45;
            const sgn = Math.abs(fwd) > 0.01 ? Math.sign(fwd) : 1;
            this.jumpDirByPlayer.set(playerId, { x: Math.sin(steerYaw) * sgn, z: Math.cos(steerYaw) * sgn });
            this.moveDirByPlayer.set(playerId, { dx: 0, dz: 0, preserveYaw: true, forward: fwd, turn });
          } else {
            const len = Math.hypot(command.dx, command.dz) || 1;
            this.jumpDirByPlayer.set(playerId, { x: command.dx / len, z: command.dz / len });
            this.moveDirByPlayer.set(playerId, { dx: command.dx / len, dz: command.dz / len, preserveYaw: Boolean(command.preserveYaw) });
          }
          return;
        }
        if (!player.onGround && !player.onLadder && !player.inWater && !player.ridingBalloonId) {
          return;
        }
        player.sleeping = false;
        player.lure = null;
        if (command.forward !== undefined || command.turn !== undefined) {
          const fwd = command.forward ?? 0;
          const turn = command.turn ?? 0;
          if (Math.abs(fwd) < 0.01 && Math.abs(turn) < 0.01) {
            this.moveDirByPlayer.delete(playerId);
            player.moving = false;
            return;
          }
          this.moveDirByPlayer.set(playerId, {
            dx: 0,
            dz: 0,
            preserveYaw: true,
            forward: fwd,
            turn,
          });
          player.moveTarget = null;
          if (!player.ridingBalloonId) {
            this.move3dByPlayer.delete(playerId);
          }
          return;
        }
        if (Math.abs(command.dx) < 0.01 && Math.abs(command.dz) < 0.01) {
          this.moveDirByPlayer.delete(playerId);
          player.moving = false;
          return;
        }
        const len = Math.hypot(command.dx, command.dz);
        this.moveDirByPlayer.set(playerId, {
          dx: command.dx / len,
          dz: command.dz / len,
          preserveYaw: Boolean(command.preserveYaw),
        });
        player.moveTarget = null;
        if (!player.ridingBalloonId) {
          this.move3dByPlayer.delete(playerId);
        }
        return;
      }

      case 'doubleClickJump': {
        // Mid-air on a trampoline bounce -> queue cycling air trick for the highest point (apex)!
        if (player.onTrampolineJump && !player.onGround && !player.onLadder && !player.ridingBalloonId) {
          const tricks: AirTrick[] = ['frontflip', 'spin', 'star'];
          const nextSeq = (player.airTrickSeq ?? 0) + 1;
          const trick = tricks[(nextSeq - 1) % tricks.length];
          if (player.vy <= 2.4 && player.vy >= -2.4) {
            this.triggerAirTrickNow(player, trick);
          } else {
            player.pendingAirTrick = trick;
          }
          return;
        }
        // While airborne, clicks have NO effect per SPECS.md
        if (!player.onGround && !player.onLadder && !player.inWater) {
          return;
        }
        player.sleeping = false;
        player.lure = null;
        player.onGround = false;
        player.onLadder = false;
        player.atChasmEdge = false;
        player.vy = JUMP_VELOCITY;

        let dirX = command.dirX ?? Math.sin(player.yaw);
        let dirZ = command.dirZ ?? Math.cos(player.yaw);
        const len = Math.hypot(dirX, dirZ);
        if (len > 0.001) {
          dirX /= len;
          dirZ /= len;
          player.yaw = Math.atan2(dirX, dirZ);
          this.jumpDirByPlayer.set(playerId, { x: dirX, z: dirZ });
        } else {
          this.jumpDirByPlayer.set(playerId, { x: 0, z: 0 });
        }
        player.moveTarget = null;
        this.pendingEvents.push({ type: 'jumped', playerId });
        return;
      }

      case 'performAirTrick': {
        if (!player.onTrampolineJump || player.onGround || player.ridingBalloonId) {
          return;
        }
        if (command.trick === 'exit') {
          let dx = command.dirX ?? Math.sin(player.yaw);
          let dz = command.dirZ ?? Math.cos(player.yaw);
          const len = Math.hypot(dx, dz) || 1;
          dx /= len;
          dz /= len;
          player.yaw = Math.atan2(dx, dz);
          player.pendingAirTrick = null;
          this.jumpDirByPlayer.set(playerId, { x: dx * 1.15, z: dz * 1.15 });
          return;
        }
        if (player.vy <= 2.4 && player.vy >= -2.4) {
          this.triggerAirTrickNow(player, command.trick);
        } else {
          player.pendingAirTrick = command.trick;
        }
        return;
      }

      case 'placeBlock': {
        let targetX = Math.floor(command.x);
        let targetY = Math.floor(command.y);
        let targetZ = Math.floor(command.z);
        // Effortless hanging rope: clicking an existing rope extends it straight downward!
        if (command.item === 'rope' && this.getBlock(targetX, targetY, targetZ) === 'rope') {
          let sy = targetY - 1;
          while (sy >= 1 && this.getBlock(targetX, sy, targetZ) === 'rope') {
            sy--;
          }
          if (sy >= 1 && this.getBlock(targetX, sy, targetZ) === 'air') {
            targetY = sy;
          }
        }
        const check = this.canPlaceBlock(playerId, targetX, targetY, targetZ, command.item);
        if (!check.ok) {
          this.pendingEvents.push({
            type: 'rejected',
            playerId,
            action: 'placeBlock',
            reason: check.reason ?? 'occupied',
            x: targetX,
            y: targetY,
            z: targetZ,
          });
          return;
        }
        const ix = targetX;
        const iy = targetY;
        const iz = targetZ;
        const block = command.item as BlockType;
        const rot: BlockRotation | null = isRotatableBlock(block)
          ? command.rotation !== undefined
            ? ((command.rotation % 4) as BlockRotation)
            : computeAutoBlockRotation(
                command.item,
                ix,
                iy,
                iz,
                player.yaw,
                Boolean(command.buildDown),
                (bx, by, bz) => this.getBlock(bx, by, bz),
                (bx, by, bz) => this.blockRotations.get(`${bx},${by},${bz}`) ?? 0
              )
          : null;
        this.setBlock(ix, iy, iz, block);
        if (rot !== null) {
          this.blockRotations.set(`${ix},${iy},${iz}`, rot);
        }
        // Doors are 2 blocks tall from a single wood_door item!
        if (block === 'wood_door') {
          this.setBlock(ix, iy + 1, iz, 'wood_door');
          this.blockRotations.set(`${ix},${iy + 1},${iz}`, rot ?? 0);
          const partner = this.getDoubleDoorPartner(ix, iy, iz);
          if (partner) {
            const pKey = `${partner.x},${iy},${partner.z}`;
            const partnerOpen = this.openDoors.has(pKey);
            if (partnerOpen) {
              this.openDoors.add(`${ix},${iy},${iz}`);
              this.openDoors.add(`${ix},${iy + 1},${iz}`);
            }
            this.dirtyChunks.add(
              chunkIndex(Math.floor(partner.x / CHUNK_SIZE), Math.floor(partner.z / CHUNK_SIZE))
            );
          }
        }
        // Trampolines are 2×2 from a single web_trampoline item!
        // Store corner code in blockRotations: 0=(0,0), 1=(1,0), 2=(1,1), 3=(0,1)
        if (block === 'web_trampoline') {
          this.blockRotations.set(`${ix},${iy},${iz}`, 0);
          this.setBlock(ix + 1, iy, iz, 'web_trampoline');
          this.blockRotations.set(`${ix + 1},${iy},${iz}`, 1);
          this.setBlock(ix + 1, iy, iz + 1, 'web_trampoline');
          this.blockRotations.set(`${ix + 1},${iy},${iz + 1}`, 2);
          this.setBlock(ix, iy, iz + 1, 'web_trampoline');
          this.blockRotations.set(`${ix},${iy},${iz + 1}`, 3);
        }
        // Auto-drop full available rope downward until hitting solid ground, cloud, water, or y=1!
        let placedCount = 1;
        if (block === 'rope') {
          const available = player.inventory.rope ?? 1;
          let ry = iy - 1;
          while (placedCount < available && ry >= 1 && this.getBlock(ix, ry, iz) === 'air') {
            this.setBlock(ix, ry, iz, 'rope');
            placedCount++;
            ry--;
          }
        }
        this.addInventory(player, command.item, -placedCount);

        if (check.pillarLift) {
          player.y = iy + 1;
          player.vy = 0;
          player.onGround = true;
        } else if (isSolidBlock(block)) {
          // If player's horizontal radius slightly clipped an adjacent newly placed block,
          // gently nudge them horizontally outside without changing Y.
          const pCellX = Math.floor(player.x);
          const pCellZ = Math.floor(player.z);
          const feetY = Math.floor(player.y + 0.01);
          if ((ix !== pCellX || iz !== pCellZ) && iy >= feetY && iy <= Math.floor(player.y + PLAYER_HEIGHT - 0.01)) {
            const minClearX = ix - PLAYER_RADIUS;
            const maxClearX = ix + 1 + PLAYER_RADIUS;
            const minClearZ = iz - PLAYER_RADIUS;
            const maxClearZ = iz + 1 + PLAYER_RADIUS;
            if (player.x > minClearX && player.x < maxClearX && player.z > minClearZ && player.z < maxClearZ) {
              const dxLeft = player.x - minClearX;
              const dxRight = maxClearX - player.x;
              const dzBack = player.z - minClearZ;
              const dzFront = maxClearZ - player.z;
              const minPush = Math.min(dxLeft, dxRight, dzBack, dzFront);
              if (minPush === dxLeft) player.x = minClearX - 0.01;
              else if (minPush === dxRight) player.x = maxClearX + 0.01;
              else if (minPush === dzBack) player.z = minClearZ - 0.01;
              else player.z = maxClearZ + 0.01;
            }
          }
        }
        this.pendingEvents.push({
          type: 'placed',
          playerId,
          x: ix,
          y: iy,
          z: iz,
          block,
          pillarLift: Boolean(check.pillarLift),
        });
        return;
      }

      case 'placeBalloon': {
        const item: ItemType = 'silk_balloon';
        if ((player.inventory[item] ?? 0) <= 0) {
          this.pendingEvents.push({
            type: 'rejected',
            playerId,
            action: 'placeBalloon',
            reason: 'no_item',
          });
          return;
        }
        const dist = Math.hypot(command.x - player.x, command.z - player.z);
        if (dist > PLACE_RADIUS + 1) {
          this.pendingEvents.push({
            type: 'rejected',
            playerId,
            action: 'placeBalloon',
            reason: 'out_of_range',
          });
          return;
        }
        this.addInventory(player, item, -1);
        const spec = BALLOON_SPECS.silk;
        const id = this.nextId('balloon');
        const anchorY = Math.max(1, command.y);
        const balloon: Balloon = {
          id,
          kind: 'silk',
          x: command.x,
          y: anchorY + 1.2,
          z: command.z,
          anchorX: command.x,
          anchorY,
          anchorZ: command.z,
          color: spec.color,
          riderId: null,
          active: false,
        };
        this.balloons.set(id, balloon);
        this.pendingEvents.push({
          type: 'balloonPlaced',
          playerId,
          balloonId: id,
          kind: 'silk',
        });
        return;
      }

      case 'mineBlock': {
        const ix = Math.floor(command.x);
        const iy = Math.floor(command.y);
        const iz = Math.floor(command.z);
        if (!this.inBounds(ix, iy, iz)) {
          this.pendingEvents.push({
            type: 'rejected',
            playerId,
            action: 'mineBlock',
            reason: 'out_of_bounds',
            x: ix,
            y: iy,
            z: iz,
          });
          return;
        }
        const dist = Math.hypot(
          ix + 0.5 - player.x,
          iy + 0.5 - (player.y + PLAYER_HEIGHT * 0.5),
          iz + 0.5 - player.z
        );
        if (dist > MINE_RADIUS) {
          this.setMoveTarget(player, ix + 0.5, Math.max(1, iy), iz + 0.5);
          return;
        }
        if (iy === 0) {
          this.pendingEvents.push({
            type: 'rejected',
            playerId,
            action: 'mineBlock',
            reason: 'out_of_bounds',
            x: ix,
            y: iy,
            z: iz,
          });
          return;
        }
        const block = this.getBlock(ix, iy, iz);
        if (block === 'air' || block === 'water_flow') {
          this.pendingEvents.push({
            type: 'rejected',
            playerId,
            action: 'mineBlock',
            reason: 'occupied',
            x: ix,
            y: iy,
            z: iz,
          });
          return;
        }
        const trampolineCorner =
          block === 'web_trampoline' ? (this.blockRotations.get(`${ix},${iy},${iz}`) ?? 0) : 0;
        this.setBlock(ix, iy, iz, 'air');
        if (block === 'wood_door') {
          const pairY = this.getDoorPairY(ix, iy, iz);
          if (pairY !== null) {
            this.setBlock(ix, pairY, iz, 'air');
          }
        }
        if (block === 'web_trampoline') {
          // Clear all 4 cells of the 2×2 trampoline footprint using its stored corner code
          const ax = trampolineCorner === 1 || trampolineCorner === 2 ? ix - 1 : ix;
          const az = trampolineCorner === 2 || trampolineCorner === 3 ? iz - 1 : iz;
          const footprint: [number, number][] = [
            [ax, az],
            [ax + 1, az],
            [ax + 1, az + 1],
            [ax, az + 1],
          ];
          const allMatch = footprint.every(([tx, tz]) =>
            (tx === ix && tz === iz) || this.getBlock(tx, iy, tz) === 'web_trampoline'
          );
          if (allMatch) {
            for (const [tx, tz] of footprint) {
              this.setBlock(tx, iy, tz, 'air');
            }
          }
        }
        if (isFlowerBlock(block)) {
          this.regrowFlowerElsewhere(block, ix, iz);
        }
        if (block === 'tree_trunk' || block === 'wood') {
          const newlyDecaying = this.scheduleUnsupportedLeaves(ix, iy, iz);
          if (newlyDecaying > 0) {
            this.addInventory(player, 'sapling', 1);
            this.pendingEvents.push({ type: 'saplingDropped', playerId, x: ix, y: iy, z: iz });
          }
        }
        if (block === 'leaves') {
          this.scheduleUnsupportedLeaves(ix, iy, iz);
          if (((ix + iy + iz) & 3) === 0) {
            this.addInventory(player, 'sapling', 1);
            this.pendingEvents.push({
              type: 'mined',
              playerId,
              x: ix,
              y: iy,
              z: iz,
              block,
              dropped: 'sapling',
            });
          } else {
            this.pendingEvents.push({ type: 'mined', playerId, x: ix, y: iy, z: iz, block });
          }
          return;
        }
        if (block === 'flower_vase') {
          // Breaking a decorative flower vase splits it back into all 4 flowers!
          this.addInventory(player, 'flower_red', 1);
          this.addInventory(player, 'flower_yellow', 1);
          this.addInventory(player, 'flower_blue', 1);
          this.addInventory(player, 'flower_purple', 1);
          this.pendingEvents.push({
            type: 'mined',
            playerId,
            x: ix,
            y: iy,
            z: iz,
            block,
            dropped: 'flower_red',
          });
          return;
        }
        if (block === 'glow_mushroom') {
          this.addGlowMushroom(player);
          this.pendingEvents.push({
            type: 'mined',
            playerId,
            x: ix,
            y: iy,
            z: iz,
            block,
            dropped: 'glow_mushroom',
          });
          return;
        }
        // Mining grass drops dirt; mining living tree trunks drops wood blocks!
        const dropped: ItemType =
          block === 'grass' ? 'dirt' : block === 'tree_trunk' ? 'wood' : (block as ItemType);
        this.addInventory(player, dropped, 1);
        this.pendingEvents.push({
          type: 'mined',
          playerId,
          x: ix,
          y: iy,
          z: iz,
          block,
          dropped,
        });
        return;
      }

      case 'interact': {
        this.handleInteract(player, command);
        return;
      }

      case 'craft': {
        const def = CRAFTING_RECIPES[command.recipeId];
        if (!def) return;
        for (const [item, needed] of Object.entries(def.inputs)) {
          if ((player.inventory[item as ItemType] ?? 0) < (needed ?? 0)) {
            this.pendingEvents.push({
              type: 'rejected',
              playerId,
              action: 'craft',
              reason: 'no_item',
            });
            return;
          }
        }
        for (const [item, needed] of Object.entries(def.inputs)) {
          this.addInventory(player, item as ItemType, -(needed ?? 0));
        }
        this.addInventory(player, def.output.item, def.output.count);
        this.pendingEvents.push({
          type: 'crafted',
          playerId,
          recipeId: command.recipeId,
          item: def.output.item,
          count: def.output.count,
        });
        return;
      }

      case 'setLook': {
        if (command.colorIndex !== undefined) {
          const preset = PLAYER_PALETTE[Math.abs(command.colorIndex) % PLAYER_PALETTE.length];
          player.look = { ...player.look, ...preset };
        }
        if (command.bodyColor) player.look.bodyColor = command.bodyColor;
        if (command.accentColor) player.look.accentColor = command.accentColor;
        if (command.skinColor) player.look.skinColor = command.skinColor;
        if (command.hatStyle) player.look.hatStyle = command.hatStyle;
        if (command.faceStyle) player.look.faceStyle = command.faceStyle;
        return;
      }

      case 'callSpider': {
        if (!player.personalSpiderId) {
          this.pendingEvents.push({
            type: 'rejected',
            playerId,
            action: 'callSpider',
            reason: 'no_spider',
          });
        } else {
          const sp = this.personalSpiders.get(player.personalSpiderId);
          if (sp) {
            sp.happyTimerMs = 1800;
            sp.mode = 'follow';
            sp.workState = sp.workState === 'working' ? 'working' : 'idle';
            const dist = Math.hypot(sp.x - player.x, sp.z - player.z);
            if (dist > 16) {
              sp.x = player.x + 1.4;
              sp.z = player.z + 0.6;
              sp.y = this.findFloorBelow(sp.x, sp.z, player.y + 0.5, true);
              sp.locomotion = 'walk';
              sp.rappelAnchor = null;
            }
            this.pendingEvents.push({ type: 'spiderPetted', playerId, spiderId: sp.id });
          }
        }
        return;
      }

      case 'feedSpider': {
        const ws = this.worldSpiders.get(command.spiderId);
        if (!ws) return;
        const dist = Math.hypot(ws.x - player.x, ws.z - player.z);
        if (dist > INTERACT_RADIUS + 1.5) {
          this.setMoveTarget(player, ws.x, Math.max(1, ws.y), ws.z);
          const wantedColor = ws.spiderColor ?? 'purple';
          const neededFlower = SPIDER_COLOR_FLOWER[wantedColor];
          if (
            this.getPersonalSpiderCount(player.id) < MAX_PERSONAL_SPIDERS_PER_PLAYER &&
            (command.flower !== neededFlower || (player.inventory[neededFlower] ?? 0) <= 0)
          ) {
            this.showWorldSpiderWantedFlower(player, ws);
          }
          return;
        }
        this.adoptWorldSpider(player, ws, command.flower);
        return;
      }

      case 'releaseSpider': {
        if (!player.personalSpiderId) return;
        const ps = this.personalSpiders.get(player.personalSpiderId);
        player.personalSpiderId = null;
        if (!ps) return;
        this.personalSpiders.delete(ps.id);
        const spiderColor = ps.spiderColor ?? 'purple';
        const role = ps.role ?? 'trampoline';
        const groundY = this.getSpiderSupportY(ps.x, ps.y, ps.z);
        // Face each other warmly during the farewell pause
        player.yaw = Math.atan2(ps.x - player.x, ps.z - player.z);
        const wsYaw = Math.atan2(player.x - ps.x, player.z - ps.z);
        const ws: WorldSpider = {
          id: ps.id,
          x: ps.x,
          y: groundY,
          z: ps.z,
          yaw: wsYaw,
          homeX: ps.x,
          homeY: groundY,
          homeZ: ps.z,
          dropTimerMs: 0,
          spiderColor,
          role,
          hat: ps.hat ?? SPIDER_ROLE_HATS[role],
          color: SPIDER_COLOR_HEX[spiderColor],
          locomotion: 'walk',
          rappelAnchor: null,
          wanderTarget: null,
          wanderPauseMs: 1500,
        };
        this.worldSpiders.set(ws.id, ws);
        this.pendingEvents.push({ type: 'spiderReleased', playerId, spiderId: ws.id });
        return;
      }

      case 'commandSpiderWork': {
        const sp = player.personalSpiderId ? this.personalSpiders.get(player.personalSpiderId) : null;
        if (!sp) return;
        if (command.loop !== undefined) {
          sp.loopWork = command.loop;
        }
        if (sp.workState && sp.workState !== 'idle' && sp.workState !== 'bouquet_gathering') return;
        this.startSpiderWork(player, sp);
        return;
      }

      case 'setSpiderLoop': {
        const sp = player.personalSpiderId ? this.personalSpiders.get(player.personalSpiderId) : null;
        if (!sp) return;
        sp.loopWork = command.loop;
        if (!command.loop) {
          sp.loopCooldownMs = 0;
        } else if (!sp.workState || sp.workState === 'idle') {
          this.startSpiderWork(player, sp);
        }
        return;
      }

      case 'petSpider': {
        const sp = player.personalSpiderId ? this.personalSpiders.get(player.personalSpiderId) : null;
        if (!sp) return;
        sp.happyTimerMs = 1800;
        sp.petCount = (sp.petCount ?? 0) + 1;
        this.pendingEvents.push({
          type: 'spiderPetted',
          playerId,
          spiderId: sp.id,
        });
        return;
      }

      case 'setSpiderMode': {
        const sp = player.personalSpiderId ? this.personalSpiders.get(player.personalSpiderId) : null;
        if (!sp) return;
        sp.mode = command.mode;
        sp.happyTimerMs = 900;
        return;
      }

      case 'paint': {
        const dist = Math.hypot(command.x - player.x, command.z - player.z);
        if (dist > INTERACT_RADIUS + 1.5) {
          this.pendingEvents.push({
            type: 'rejected',
            playerId,
            action: 'paint',
            reason: 'out_of_range',
          });
          return;
        }
        const paintItem = `paint_${command.color}` as ItemType;
        if ((player.inventory[paintItem] ?? 0) < 1) {
          this.pendingEvents.push({
            type: 'rejected',
            playerId,
            action: 'paint',
            reason: 'no_item',
          });
          return;
        }
        const hex = SPIDER_COLOR_HEX[command.color];
        if (command.targetType === 'balloon' && command.targetId) {
          const balloon = this.balloons.get(command.targetId);
          if (!balloon) return;
          balloon.color = hex;
          this.addInventory(player, paintItem, -1);
          this.pendingEvents.push({ type: 'painted', playerId, color: command.color });
          return;
        }
        const ix = Math.floor(command.x);
        const iy = Math.floor(command.y);
        const iz = Math.floor(command.z);
        if (!this.inBounds(ix, iy, iz)) return;
        const b = this.getBlock(ix, iy, iz);
        if (b === 'air' || b === 'water_flow') return;
        this.blockColors.set(`${ix},${iy},${iz}`, hex);
        if (b === 'wood_door') {
          const pairY = this.getDoorPairY(ix, iy, iz);
          if (pairY !== null) {
            this.blockColors.set(`${ix},${pairY},${iz}`, hex);
          }
        }
        const cx = Math.floor(ix / CHUNK_SIZE);
        const cz = Math.floor(iz / CHUNK_SIZE);
        this.dirtyChunks.add(chunkIndex(cx, cz));
        this.addInventory(player, paintItem, -1);
        this.pendingEvents.push({ type: 'painted', playerId, color: command.color });
        return;
      }

      case 'throwBoomerang': {
        if ((player.inventory.boomerang ?? 0) < 1) {
          this.pendingEvents.push({
            type: 'rejected',
            playerId,
            action: 'throwBoomerang',
            reason: 'no_item',
          });
          return;
        }
        // Only 1 flying boomerang per player at a time (it returns automatically!)
        for (const existing of this.boomerangs.values()) {
          if (existing.ownerId === playerId) return;
        }
        const len = Math.hypot(command.dirX, command.dirY, command.dirZ) || 1;
        const dx = command.dirX / len;
        const dy = command.dirY / len;
        const dz = command.dirZ / len;
        player.yaw = Math.atan2(dx, dz);
        const id = this.nextId('boomerang');
        this.boomerangs.set(id, {
          id,
          ownerId: playerId,
          x: player.x,
          y: player.y + 0.85,
          z: player.z,
          startX: player.x,
          startY: player.y + 0.85,
          startZ: player.z,
          dirX: dx,
          dirY: dy,
          dirZ: dz,
          progress: 0,
          spin: 0,
        });
        this.pendingEvents.push({ type: 'boomerangThrown', playerId });
        return;
      }

      case 'collectBalloon': {
        const balloon = this.balloons.get(command.balloonId);
        if (!balloon) return;
        const dist = Math.hypot(balloon.x - player.x, balloon.z - player.z);
        if (dist > MINE_RADIUS + 1.5) {
          this.setMoveTarget(player, balloon.x, Math.max(1, balloon.anchorY), balloon.z);
          return;
        }
        if (balloon.riderId) {
          const rider = this.players.get(balloon.riderId);
          if (rider) {
            rider.ridingBalloonId = null;
            rider.vy = 0;
          }
        }
        this.balloons.delete(balloon.id);
        this.addInventory(player, 'silk_balloon', 1);
        this.pendingEvents.push({
          type: 'balloonCollected',
          playerId,
          kind: balloon.kind,
        });
        return;
      }
    }
  }

  private setMoveTarget(player: PlayerState, x: number, y: number, z: number): void {
    // While airborne on a trampoline bounce, allow steering cleanly off the trampoline!
    if (player.onTrampolineJump && !player.onGround && !player.ridingBalloonId) {
      const tdx = x - player.x;
      const tdz = z - player.z;
      const len = Math.hypot(tdx, tdz);
      if (len > 0.25) {
        this.jumpDirByPlayer.set(player.id, { x: tdx / len, z: tdz / len });
        player.yaw = Math.atan2(tdx, tdz);
      }
      return;
    }
    // While airborne (and not on ladder or in water), clicks have NO effect per SPECS.md
    if (!player.onGround && !player.onLadder && !player.inWater && !player.ridingBalloonId) {
      return;
    }
    // Dismount balloon if clicking somewhere on ground
    if (player.ridingBalloonId) {
      this.dismountBalloon(player);
    }
    const tx = Math.max(0.5, Math.min(this.worldWidthX - 0.5, x));
    const ty = Math.max(1, Math.min(WORLD_HEIGHT - 2, y));
    const tz = Math.max(0.5, Math.min(this.worldWidthZ - 0.5, z));
    player.sleeping = false;
    player.lure = null;
    player.moveTarget = { x: tx, y: ty, z: tz };
    player.atChasmEdge = false;
    this.moveDirByPlayer.delete(player.id);
    this.move3dByPlayer.delete(player.id);
  }

  private showWorldSpiderWantedFlower(player: PlayerState, ws: WorldSpider): void {
    ws.yaw = Math.atan2(player.x - ws.x, player.z - ws.z);
    ws.wanderTarget = null;
    ws.wanderPauseMs = Math.max(ws.wanderPauseMs ?? 0, 2200);
    if ((ws.grumpyUntilDay ?? 0) > this.dayCount) {
      this.pendingEvents.push({
        type: 'spiderGrumpy',
        playerId: player.id,
        spiderId: ws.id,
      });
      return;
    }
    this.pendingEvents.push({
      type: 'spiderWantedFlower',
      playerId: player.id,
      spiderId: ws.id,
      color: ws.spiderColor ?? 'purple',
    });
  }

  private handleInteract(
    player: PlayerState,
    command: Extract<ClientCommand, { type: 'interact' }>
  ): void {
    const dist = Math.hypot(command.x - player.x, command.z - player.z);
    if (dist > INTERACT_RADIUS + 1) {
      this.setMoveTarget(player, command.x, Math.max(1, command.y), command.z);
      if (command.targetType === 'world_spider' && command.targetId) {
        const ws = this.worldSpiders.get(command.targetId);
        if (ws) {
          const wantedColor = ws.spiderColor ?? 'purple';
          const neededFlower = SPIDER_COLOR_FLOWER[wantedColor];
          if (
            this.getPersonalSpiderCount(player.id) < MAX_PERSONAL_SPIDERS_PER_PLAYER &&
            (player.inventory[neededFlower] ?? 0) < 1
          ) {
            this.showWorldSpiderWantedFlower(player, ws);
          }
        }
      }
      return;
    }

    if (command.targetType === 'balloon' && command.targetId) {
      const balloon = this.balloons.get(command.targetId);
      if (!balloon) return;
      if (player.ridingBalloonId === balloon.id) {
        this.dismountBalloon(player);
        this.pendingEvents.push({
          type: 'balloonToggled',
          playerId: player.id,
          balloonId: balloon.id,
          riding: false,
        });
      } else if (!balloon.riderId) {
        balloon.riderId = player.id;
        balloon.active = true;
        player.ridingBalloonId = balloon.id;
        player.moveTarget = null;
        player.vy = 0;
        this.pendingEvents.push({
          type: 'balloonToggled',
          playerId: player.id,
          balloonId: balloon.id,
          riding: true,
        });
      }
      return;
    }

    if (command.targetType === 'world_spider' && command.targetId) {
      const ws = this.worldSpiders.get(command.targetId);
      if (ws) {
        if ((ws.grumpyUntilDay ?? 0) > this.dayCount) {
          this.showWorldSpiderWantedFlower(player, ws);
          return;
        }
        // Auto-feed if matching flower is already in inventory (no need to select it!)
        const wantedColor = ws.spiderColor ?? 'purple';
        const neededFlower = SPIDER_COLOR_FLOWER[wantedColor];
        if (
          this.getPersonalSpiderCount(player.id) < MAX_PERSONAL_SPIDERS_PER_PLAYER &&
          (player.inventory[neededFlower] ?? 0) >= 1
        ) {
          this.adoptWorldSpider(player, ws, neededFlower);
        } else if (this.getPersonalSpiderCount(player.id) >= MAX_PERSONAL_SPIDERS_PER_PLAYER) {
          this.pendingEvents.push({
            type: 'rejected',
            playerId: player.id,
            action: 'feedSpider',
            reason: 'already_has_spider',
          });
        } else {
          this.showWorldSpiderWantedFlower(player, ws);
        }
      }
      return;
    }

    if (command.targetType === 'personal_spider') {
      if (player.personalSpiderId) {
        const sp = this.personalSpiders.get(player.personalSpiderId);
        if (sp) sp.happyTimerMs = 1500;
        this.pendingEvents.push({
          type: 'spiderPetted',
          playerId: player.id,
          spiderId: player.personalSpiderId,
        });
      }
      return;
    }

    // Block interactions
    const block = this.getBlock(command.x, command.y, command.z);
    if (isFlowerBlock(block)) {
      const ix = Math.floor(command.x);
      const iy = Math.floor(command.y);
      const iz = Math.floor(command.z);
      this.setBlock(ix, iy, iz, 'air');
      this.regrowFlowerElsewhere(block, ix, iz);
      const dropped = block as ItemType;
      this.addInventory(player, dropped, 1);
      this.pendingEvents.push({
        type: 'mined',
        playerId: player.id,
        x: ix,
        y: iy,
        z: iz,
        block,
        dropped,
      });
      return;
    }
    if (block === 'glow_mushroom') {
      const ix = Math.floor(command.x);
      const iy = Math.floor(command.y);
      const iz = Math.floor(command.z);
      this.setBlock(ix, iy, iz, 'air');
      this.addGlowMushroom(player);
      this.pendingEvents.push({
        type: 'mined',
        playerId: player.id,
        x: ix,
        y: iy,
        z: iz,
        block,
        dropped: 'glow_mushroom',
      });
      return;
    }
    if (block === 'water') {
      const ix = Math.floor(command.x);
      const iy = Math.floor(command.y);
      const iz = Math.floor(command.z);
      const key = `${ix},${iy},${iz}`;
      const cur = this.fountainStrengths.get(key) ?? DEFAULT_FOUNTAIN_STRENGTH;
      const next: FountainStrength = cur === 1 ? 2 : cur === 2 ? 3 : 1;
      this.fountainStrengths.set(key, next);
      this.waterDirty = true;
      this.waterChangedThisTick = true;
      this.pendingEvents.push({ type: 'fountainToggled', playerId: player.id, x: ix, y: iy, z: iz, strength: next });
      return;
    }
    if (block === 'wood_door') {
      const ix = Math.floor(command.x);
      const iy = Math.floor(command.y);
      const iz = Math.floor(command.z);
      const dKey = `${ix},${iy},${iz}`;
      const pairY = this.getDoorPairY(ix, iy, iz);
      const partner = this.getDoubleDoorPartner(ix, iy, iz);
      const partnerPairY = partner ? this.getDoorPairY(partner.x, iy, partner.z) : null;
      const nowOpen = !this.openDoors.has(dKey);
      const applyDoorOpen = (tx: number, ty: number, tz: number) => {
        const k = `${tx},${ty},${tz}`;
        if (nowOpen) this.openDoors.add(k);
        else this.openDoors.delete(k);
        this.dirtyChunks.add(chunkIndex(Math.floor(tx / CHUNK_SIZE), Math.floor(tz / CHUNK_SIZE)));
      };
      applyDoorOpen(ix, iy, iz);
      if (pairY !== null) applyDoorOpen(ix, pairY, iz);
      if (partner) {
        applyDoorOpen(partner.x, iy, partner.z);
        if (partnerPairY !== null) applyDoorOpen(partner.x, partnerPairY, partner.z);
      }
      this.pendingEvents.push({ type: 'doorToggled', playerId: player.id, x: ix, y: iy, z: iz, open: nowOpen });
      return;
    }
    if (block === 'sleeping_bag') {
      const ix = Math.floor(command.x);
      const iy = Math.floor(command.y);
      const iz = Math.floor(command.z);
      player.sleeping = !player.sleeping;
      if (player.sleeping) {
        player.x = ix + 0.5;
        player.y = iy;
        player.z = iz + 0.5;
        player.vy = 0;
        player.onGround = true;
        player.moveTarget = null;
        player.moving = false;
        this.moveDirByPlayer.delete(player.id);
      }
      return;
    }
    if (block === 'ladder' || block === 'rope') {
      const ix = Math.floor(command.x);
      const iy = Math.floor(command.y);
      const iz = Math.floor(command.z);
      let bottomY = iy;
      while (bottomY > 0) {
        const b = this.getBlock(ix, bottomY - 1, iz);
        if (b !== 'ladder' && b !== 'rope') break;
        bottomY--;
      }
      let topY = iy;
      while (topY < WORLD_HEIGHT - 1) {
        const b = this.getBlock(ix, topY + 1, iz);
        if (b !== 'ladder' && b !== 'rope') break;
        topY++;
      }
      const sameColumn = Math.floor(player.x) === ix && Math.floor(player.z) === iz;
      const wantDown =
        iy < Math.floor(player.y) || (sameColumn && Math.floor(player.y) >= topY);
      player.moveTarget = {
        x: ix + 0.5,
        y: wantDown ? bottomY : topY + 1,
        z: iz + 0.5,
      };
      return;
    }

    // Otherwise fall back to click-to-move for friendly 1-button UX
    if (player.onGround || player.onLadder) {
      player.moveTarget = {
        x: Math.max(0.5, Math.min(this.worldWidthX - 0.5, command.x)),
        y: command.y,
        z: Math.max(0.5, Math.min(this.worldWidthZ - 0.5, command.z)),
      };
    }
  }

  private dismountBalloon(player: PlayerState): void {
    if (!player.ridingBalloonId) return;
    const balloon = this.balloons.get(player.ridingBalloonId);
    if (balloon && balloon.riderId === player.id) {
      balloon.riderId = null;
      balloon.active = false;
    }
    player.ridingBalloonId = null;
    player.vy = 0;
  }

  private addInventory(player: PlayerState, item: ItemType, delta: number): void {
    const next = Math.max(0, (player.inventory[item] ?? 0) + delta);
    player.inventory[item] = next;
  }

  private isColumnBlocked(x: number, feetY: number, z: number): boolean {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    if (ix < 0 || ix >= this.worldWidthX || iz < 0 || iz >= this.worldWidthZ) return true;
    const y1 = Math.floor(feetY + 0.1);
    const y2 = Math.floor(feetY + PLAYER_HEIGHT - 0.05);
    const b1 = this.getBlock(ix, y1, iz);
    const b2 = this.getBlock(ix, y2, iz);
    const solid1 = isSolidBlock(b1) && !(b1 === 'wood_door' && this.openDoors.has(`${ix},${y1},${iz}`));
    const solid2 = isSolidBlock(b2) && !(b2 === 'wood_door' && this.openDoors.has(`${ix},${y2},${iz}`));
    return solid1 || solid2;
  }

  private hasSolidFloorAt(x: number, feetY: number, z: number): boolean {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const belowY = Math.floor(feetY - 0.05);
    if (belowY < 0) return true;
    return isSolidBlock(this.getBlock(ix, belowY, iz));
  }

  private hasFloorAt(x: number, feetY: number, z: number): boolean {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const belowY = Math.floor(feetY - 0.05);
    if (belowY < 0) return true;
    const b = this.getBlock(ix, belowY, iz);
    return isSolidBlock(b) || b === 'ladder' || b === 'rope';
  }

  private isLadderAt(x: number, y: number, z: number): boolean {
    const b = this.getBlock(Math.floor(x), Math.floor(y + 0.2), Math.floor(z));
    return b === 'ladder' || b === 'rope';
  }

  private isWaterAt(x: number, y: number, z: number): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    if (!this.inBounds(ix, iy, iz)) return false;
    return isWaterBlock(this.getBlock(ix, iy, iz));
  }

  private getTopWaterSurfaceY(x: number, startY: number, z: number): number {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    let topY = Math.floor(startY);
    while (topY + 1 < WORLD_HEIGHT && isWaterBlock(this.getBlock(ix, topY + 1, iz))) {
      topY++;
    }
    return topY;
  }

  /**
   * Deterministic Sprudelquellen (fountain-spring) gravity-first BFS budget flood-fill:
   * - Returns immediately when `waterDirty === false` (0 CPU at equilibrium).
   * - Each `'water'` source gets a fixed budget (`WATER_BUDGET_PER_SOURCE`) so narrow canals
   *   flow far and evenly while deep pits/caves NEVER flood endlessly.
   * - Falling columns drop straight down before spreading horizontally on solid support.
   * - Always resets `waterDirty = false` AFTER reconciling blocks so equilibrium sleeps immediately.
   */
  stepWaterPhysics(): void {
    if (!this.waterDirty) return;

    const layer = this.worldWidthX * this.worldWidthZ;
    const sources: [number, number, number][] = [];
    const waterId = BLOCK_TO_ID.water;
    const flowId = BLOCK_TO_ID.water_flow;

    for (const chunk of this.chunks.values()) {
      const baseX = chunk.cx * CHUNK_SIZE;
      const baseZ = chunk.cz * CHUNK_SIZE;
      const blocks = chunk.blocks;
      for (let i = 0; i < blocks.length; i++) {
        const id = blocks[i];
        if (id === waterId) {
          const y = Math.floor(i / (CHUNK_SIZE * CHUNK_SIZE));
          const rem = i - y * CHUNK_SIZE * CHUNK_SIZE;
          const lz = Math.floor(rem / CHUNK_SIZE);
          const lx = rem - lz * CHUNK_SIZE;
          sources.push([baseX + lx, y, baseZ + lz]);
        } else if (id === flowId) {
          const y = Math.floor(i / (CHUNK_SIZE * CHUNK_SIZE));
          const rem = i - y * CHUNK_SIZE * CHUNK_SIZE;
          const lz = Math.floor(rem / CHUNK_SIZE);
          const lx = rem - lz * CHUNK_SIZE;
          this.activeFlowCells.add(this.packWaterIdx(baseX + lx, y, baseZ + lz));
        }
      }
    }

    const desiredFlow = new Set<number>();
    const dirs: [number, number][] = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];

    for (let s = 0; s < sources.length; s++) {
      const [sx, sy, sz] = sources[s];
      const strength = this.fountainStrengths.get(`${sx},${sy},${sz}`) ?? DEFAULT_FOUNTAIN_STRENGTH;
      let remaining = FOUNTAIN_STRENGTH_BUDGETS[strength];
      const visited = new Set<number>([this.packWaterIdx(sx, sy, sz)]);
      const fallQueue: number[] = [];
      let fallHead = 0;
      const spreadQueue: number[] = [];
      let spreadHead = 0;

      const tryClaim = (x: number, y: number, z: number, isFall: boolean): void => {
        if (remaining <= 0 || y < 1 || !this.inBounds(x, y, z)) return;
        const b = this.getBlock(x, y, z);
        if (b !== 'air' && b !== 'water_flow') return;
        const idx = this.packWaterIdx(x, y, z);
        if (visited.has(idx)) return;
        visited.add(idx);
        desiredFlow.add(idx);
        remaining--;
        if (isFall) fallQueue.push(idx);
        else spreadQueue.push(idx);
      };

      // If open underneath the spring, fill directly below so no dry pocket floats under it
      if (sy > 1) {
        const underSpring = this.getBlock(sx, sy - 1, sz);
        if (underSpring === 'air' || underSpring === 'water_flow') {
          tryClaim(sx, sy - 1, sz, true);
        }
      }

      // Seed fountain landing on the 4 orthogonal cells around the spring
      for (let d = 0; d < 4; d++) {
        const nx = sx + dirs[d][0];
        const nz = sz + dirs[d][1];
        const below = sy > 1 ? this.getBlock(nx, sy - 1, nz) : 'stone';
        const drops = below === 'air' || below === 'water_flow';
        tryClaim(nx, sy, nz, drops);
      }

      // Gravity-first BFS expansion along ditches/canals and down drops
      while (remaining > 0 && (fallHead < fallQueue.length || spreadHead < spreadQueue.length)) {
        const idx =
          fallHead < fallQueue.length ? fallQueue[fallHead++] : spreadQueue[spreadHead++];
        const y = Math.floor(idx / layer);
        const rem = idx - y * layer;
        const z = Math.floor(rem / this.worldWidthX);
        const x = rem - z * this.worldWidthX;

        const below = y > 1 ? this.getBlock(x, y - 1, z) : 'stone';
        if (below === 'air' || below === 'water_flow') {
          tryClaim(x, y - 1, z, true);
          continue;
        }

        for (let d = 0; d < 4; d++) {
          const nx = x + dirs[d][0];
          const nz = z + dirs[d][1];
          const nbBelow = y > 1 ? this.getBlock(nx, y - 1, nz) : 'stone';
          tryClaim(nx, y, nz, nbBelow === 'air' || nbBelow === 'water_flow');
        }
      }
    }

    let changed = false;

    // Remove water_flow cells no longer supported by any spring budget
    for (const idx of this.activeFlowCells) {
      if (desiredFlow.has(idx)) continue;
      const y = Math.floor(idx / layer);
      const rem = idx - y * layer;
      const z = Math.floor(rem / this.worldWidthX);
      const x = rem - z * this.worldWidthX;
      if (this.getBlock(x, y, z) === 'water_flow') {
        this.setBlock(x, y, z, 'air');
        changed = true;
      }
    }

    // Fill newly claimed air cells with uniform canal water_flow
    for (const idx of desiredFlow) {
      const y = Math.floor(idx / layer);
      const rem = idx - y * layer;
      const z = Math.floor(rem / this.worldWidthX);
      const x = rem - z * this.worldWidthX;
      if (this.getBlock(x, y, z) === 'air') {
        this.setBlock(x, y, z, 'water_flow');
        changed = true;
      }
    }

    this.activeFlowCells = desiredFlow;
    this.waterLevels.clear();
    for (const [sx, sy, sz] of sources) {
      this.waterLevels.set(this.packWaterIdx(sx, sy, sz), 1);
    }
    for (const idx of desiredFlow) {
      this.waterLevels.set(idx, 1);
    }

    if (changed) {
      this.waterChangedThisTick = true;
    }
    // Always sleep on equilibrium (setBlock above re-marks waterDirty=true)
    this.waterDirty = false;
  }

  private stepGrassGrowth(): void {
    if (this.exposedDirt.size === 0) return;
    for (const [key, sinceMs] of this.exposedDirt.entries()) {
      if (this.simTimeMs - sinceMs < GRASS_GROW_DELAY_MS) continue;
      const [xs, ys, zs] = key.split(',');
      const x = Number(xs);
      const y = Number(ys);
      const z = Number(zs);
      if (this.getBlock(x, y, z) !== 'dirt') {
        this.exposedDirt.delete(key);
        continue;
      }
      const above = this.getBlock(x, y + 1, z);
      if ((!isSolidBlock(above) || preservesGrassBelow(above)) && !isWaterBlock(above)) {
        this.setBlock(x, y, z, 'grass');
      }
      this.exposedDirt.delete(key);
    }
  }

  private hasWoodSupport(sx: number, sy: number, sz: number): boolean {
    const queue: [number, number, number][] = [[sx, sy, sz]];
    const visited = new Set<string>([`${sx},${sy},${sz}`]);
    const dirs: [number, number, number][] = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ];
    while (queue.length > 0 && visited.size <= 64) {
      const [x, y, z] = queue.shift()!;
      for (const [dx, dy, dz] of dirs) {
        const nx = x + dx;
        const ny = y + dy;
        const nz = z + dz;
        if (!this.inBounds(nx, ny, nz)) continue;
        const nb = this.getBlock(nx, ny, nz);
        if (nb === 'tree_trunk' || nb === 'wood') return true;
        if (nb !== 'leaves') continue;
        if (Math.abs(nx - sx) > 3 || Math.abs(nz - sz) > 3 || ny - sy < -4 || ny - sy > 2) continue;
        const key = `${nx},${ny},${nz}`;
        if (!visited.has(key)) {
          visited.add(key);
          queue.push([nx, ny, nz]);
        }
      }
    }
    return false;
  }

  private scheduleUnsupportedLeaves(cx: number, cy: number, cz: number): number {
    let added = 0;
    for (let dy = -2; dy <= 6; dy++) {
      for (let dz = -3; dz <= 3; dz++) {
        for (let dx = -3; dx <= 3; dx++) {
          const x = cx + dx;
          const y = cy + dy;
          const z = cz + dz;
          if (!this.inBounds(x, y, z)) continue;
          if (this.getBlock(x, y, z) !== 'leaves') continue;
          const key = `${x},${y},${z}`;
          if (this.decayingLeaves.has(key)) continue;
          if (!this.hasWoodSupport(x, y, z)) {
            const dist = Math.hypot(dx, dy, dz);
            this.decayingLeaves.set(key, this.simTimeMs + 350 + Math.round(dist * 180));
            added++;
          }
        }
      }
    }
    return added;
  }

  private stepLeafDecay(): void {
    if (this.decayingLeaves.size === 0) return;
    for (const [key, decayAt] of Array.from(this.decayingLeaves.entries())) {
      if (this.simTimeMs < decayAt) continue;
      this.decayingLeaves.delete(key);
      const [xs, ys, zs] = key.split(',');
      const x = Number(xs);
      const y = Number(ys);
      const z = Number(zs);
      if (this.getBlock(x, y, z) === 'leaves') {
        this.setBlock(x, y, z, 'air');
      }
    }
  }

  private stepCloudDrift(): void {
    const dirs6: [number, number, number][] = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ];
    const allClouds = new Map<string, { x: number; y: number; z: number; color: string | null }>();
    const anchorSeeds: { x: number; y: number; z: number }[] = [];

    for (let y = 12; y < WORLD_HEIGHT; y++) {
      for (let z = 0; z < this.worldWidthZ; z++) {
        for (let x = 0; x < this.worldWidthX; x++) {
          if (this.getBlock(x, y, z) !== 'cloud') continue;
          const k = `${x},${y},${z}`;
          allClouds.set(k, { x, y, z, color: this.blockColors.get(k) ?? null });

          let isAnchor = false;
          for (const [dx, dy, dz] of dirs6) {
            const nx = x + dx;
            const ny = y + dy;
            const nz = z + dz;
            if (!this.inBounds(nx, ny, nz)) continue;
            const nb = this.getBlock(nx, ny, nz);
            if (nb !== 'air' && nb !== 'cloud') {
              isAnchor = true;
              break;
            }
          }
          if (!isAnchor) {
            for (const p of this.players.values()) {
              if (Math.floor(p.x) === x && Math.floor(p.z) === z && Math.abs(p.y - (y + 1)) < 1.3) {
                isAnchor = true;
                break;
              }
            }
          }
          if (!isAnchor) {
            for (const b of this.balloons.values()) {
              if (Math.floor(b.anchorX) === x && Math.floor(b.anchorZ) === z && Math.abs(b.anchorY - (y + 1)) < 1.6) {
                isAnchor = true;
                break;
              }
            }
          }
          if (isAnchor) {
            anchorSeeds.push({ x, y, z });
          }
        }
      }
    }

    // Multi-source BFS: cloud voxels within <= 5 blocks of an anchor stay stuck; beyond 5 detach & drift!
    const anchoredSet = new Set<string>();
    const queue: { x: number; y: number; z: number; dist: number }[] = [];
    for (const seed of anchorSeeds) {
      const k = `${seed.x},${seed.y},${seed.z}`;
      if (!anchoredSet.has(k)) {
        anchoredSet.add(k);
        queue.push({ x: seed.x, y: seed.y, z: seed.z, dist: 0 });
      }
    }
    let head = 0;
    while (head < queue.length) {
      const cur = queue[head++];
      if (cur.dist >= 5) continue;
      for (const [dx, dy, dz] of dirs6) {
        const nx = cur.x + dx;
        const ny = cur.y + dy;
        const nz = cur.z + dz;
        const nk = `${nx},${ny},${nz}`;
        if (allClouds.has(nk) && !anchoredSet.has(nk)) {
          anchoredSet.add(nk);
          queue.push({ x: nx, y: ny, z: nz, dist: cur.dist + 1 });
        }
      }
    }

    const movingCells: { x: number; y: number; z: number; color: string | null }[] = [];
    for (const [k, cell] of allClouds.entries()) {
      if (!anchoredSet.has(k)) movingCells.push(cell);
    }

    // Count connected cloud islands for respawning
    const seen = new Set<string>();
    let totalClusters = 0;
    for (const cell of allClouds.values()) {
      const sk = `${cell.x},${cell.y},${cell.z}`;
      if (seen.has(sk)) continue;
      totalClusters++;
      const cq: [number, number, number][] = [[cell.x, cell.y, cell.z]];
      seen.add(sk);
      while (cq.length > 0) {
        const [cx, cy, cz] = cq.pop()!;
        for (const [dx, dy, dz] of dirs6) {
          const nk = `${cx + dx},${cy + dy},${cz + dz}`;
          if (allClouds.has(nk) && !seen.has(nk)) {
            seen.add(nk);
            cq.push([cx + dx, cy + dy, cz + dz]);
          }
        }
      }
    }

    // Atomically shift detached cells +1 X; colliding with an existing cloud cleanly fuses (absorbs one part)!
    for (const c of movingCells) {
      this.setBlock(c.x, c.y, c.z, 'air');
    }
    for (const c of movingCells) {
      const nx = c.x + 1;
      if (nx < this.worldWidthX - 1 && this.getBlock(nx, c.y, c.z) === 'air') {
        this.setBlock(nx, c.y, c.z, 'cloud');
        if (c.color) {
          this.blockColors.set(`${nx},${c.y},${c.z}`, c.color);
        }
      }
    }

    // Spawn a fresh random puffy cloud island entering from x = 1..3 if count dropped
    const targetClusters = Math.max(2, Math.floor(this.worldChunksX * 0.7));
    if (totalClusters < targetClusters) {
      let s = (this.seed + this.tickCount * 1664525) >>> 0;
      const rand = () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        return s / 4294967296;
      };
      const cz = 6 + Math.floor(rand() * Math.max(4, this.worldWidthZ - 12));
      const cy = 15 + Math.floor(rand() * 3);
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -1; dx <= 2; dx++) {
          const norm = (dx * dx) / 4.5 + (dz * dz) / 4.5;
          if (norm <= 1.0 && this.inBounds(2 + dx, cy, cz + dz) && this.getBlock(2 + dx, cy, cz + dz) === 'air') {
            this.setBlock(2 + dx, cy, cz + dz, 'cloud');
            if (norm <= 0.35 && this.inBounds(2 + dx, cy + 1, cz + dz)) {
              this.setBlock(2 + dx, cy + 1, cz + dz, 'cloud');
            }
          }
        }
      }
    }
  }

  private stepSaplingGrowth(): void {
    if (this.plantedSaplings.size === 0) return;
    for (const [key, plantedAt] of Array.from(this.plantedSaplings.entries())) {
      if (this.simTimeMs - plantedAt < SAPLING_GROW_DELAY_MS) continue;
      const [xs, ys, zs] = key.split(',');
      const x = Number(xs);
      const y = Number(ys);
      const z = Number(zs);
      if (this.getBlock(x, y, z) !== 'sapling') {
        this.plantedSaplings.delete(key);
        continue;
      }
      const below = y > 0 ? this.getBlock(x, y - 1, z) : 'air';
      if (below !== 'grass' && below !== 'dirt') {
        this.plantedSaplings.delete(key);
        continue;
      }
      // Wait if headroom is blocked or a player stands right on the sapling
      let clear = true;
      for (let dy = 1; dy <= 4; dy++) {
        if (y + dy >= WORLD_HEIGHT) {
          clear = false;
          break;
        }
        const b = this.getBlock(x, y + dy, z);
        if (b !== 'air' && b !== 'leaves') {
          clear = false;
          break;
        }
      }
      if (clear) {
        for (const p of this.players.values()) {
          if (Math.hypot(p.x - (x + 0.5), p.z - (z + 0.5)) < 0.75 && Math.abs(p.y - y) < 2) {
            clear = false;
            break;
          }
        }
      }
      if (!clear) continue;

      this.plantedSaplings.delete(key);
      const trunkHeight = 3 + ((x + z) & 1);
      for (let i = 0; i < trunkHeight; i++) {
        this.setBlock(x, y + i, z, 'tree_trunk');
      }
      const top = y + trunkHeight - 1;
      const sideOffsets: [number, number][] = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ];
      for (const [dx, dz] of sideOffsets) {
        if (this.inBounds(x + dx, top, z + dz) && this.getBlock(x + dx, top, z + dz) === 'air') {
          this.setBlock(x + dx, top, z + dz, 'leaves');
        }
      }
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (Math.abs(dx) === 1 && Math.abs(dz) === 1) continue;
          if (
            this.inBounds(x + dx, top + 1, z + dz) &&
            this.getBlock(x + dx, top + 1, z + dz) === 'air'
          ) {
            this.setBlock(x + dx, top + 1, z + dz, 'leaves');
          }
        }
      }
      if (this.inBounds(x, top + 2, z) && this.getBlock(x, top + 2, z) === 'air') {
        this.setBlock(x, top + 2, z, 'leaves');
      }
    }
  }

  private scanSaplingsAndDirt(): void {
    this.plantedSaplings.clear();
    this.decayingLeaves.clear();
    this.exposedDirt.clear();
    for (let y = 0; y < WORLD_HEIGHT; y++) {
      for (let z = 0; z < this.worldWidthZ; z++) {
        for (let x = 0; x < this.worldWidthX; x++) {
          const b = this.getBlock(x, y, z);
          if (b === 'sapling') {
            this.plantedSaplings.set(`${x},${y},${z}`, this.simTimeMs);
          } else if (b === 'dirt') {
            const above = this.getBlock(x, y + 1, z);
            if ((!isSolidBlock(above) || preservesGrassBelow(above)) && !isWaterBlock(above)) {
              this.exposedDirt.set(`${x},${y},${z}`, this.simTimeMs);
            }
          }
        }
      }
    }
  }

  private updatePlayerPhysics(player: PlayerState, dtSec: number): void {
    // Riding a balloon: silky-smooth velocity-lerped 3D steering (no damage ever)
    if (player.ridingBalloonId) {
      const balloon = this.balloons.get(player.ridingBalloonId);
      if (!balloon) {
        player.ridingBalloonId = null;
        this.flightVelByPlayer.delete(player.id);
      } else {
        const spec = BALLOON_SPECS[balloon.kind];
        let dx = 0;
        let dy = 0;
        let dz = 0;

        const m3 = this.move3dByPlayer.get(player.id);
        if (m3 && (m3.expiresAtMs === null || this.simTimeMs < m3.expiresAtMs)) {
          dx = m3.dx;
          dy = m3.dy;
          dz = m3.dz;
        } else if (m3 && m3.expiresAtMs !== null && this.simTimeMs >= m3.expiresAtMs) {
          this.move3dByPlayer.delete(player.id);
        }

        // Combine horizontal WASD/moveDir simultaneously with vertical move3d!
        const hd = this.moveDirByPlayer.get(player.id);
        if (hd) {
          if (Math.abs(dx) < 0.01 && Math.abs(dz) < 0.01) {
            dx = hd.dx;
            dz = hd.dz;
          }
        }

        // Horizontal air steering requires a spider-woven Silk Fan (vertical up/down always works)
        const hasFan = (player.inventory.silk_fan ?? 0) >= 1;
        let hasHoriz = Math.abs(dx) > 0.01 || Math.abs(dz) > 0.01;
        if (hasHoriz && !hasFan) {
          dx = 0;
          dz = 0;
          hasHoriz = false;
          const lastAlert = this.lastNoFanAlertMs.get(player.id) ?? -9999;
          if (this.simTimeMs - lastAlert >= 1000) {
            this.lastNoFanAlertMs.set(player.id, this.simTimeMs);
            this.pendingEvents.push({
              type: 'rejected',
              playerId: player.id,
              action: 'flyHorizontal',
              reason: 'no_fan',
            });
          }
        }

        const hasManualInput = hasHoriz || Math.abs(dy) > 0.01;

        let targetVx = 0;
        let targetVz = 0;
        if (hasHoriz) {
          const len = Math.hypot(dx, dz);
          dx /= len;
          dz /= len;
          // Body orientation (player.yaw) stays fixed during balloon flight
          targetVx = dx * spec.flightSpeed;
          targetVz = dz * spec.flightSpeed;
        }
        const targetVy = dy > 0.01 ? spec.ascentSpeed * 1.15 : dy < -0.01 ? -spec.descentSpeed * 1.15 : 0;

        let vel = this.flightVelByPlayer.get(player.id);
        if (!vel) {
          vel = { vx: 0, vy: 0, vz: 0 };
          this.flightVelByPlayer.set(player.id, vel);
        }
        const horizBlend = Math.min(1, dtSec * (hasHoriz ? 7.5 : 5.0));
        const vertBlend = Math.min(1, dtSec * (Math.abs(dy) > 0.01 ? 7.5 : 5.5));
        vel.vx += (targetVx - vel.vx) * horizBlend;
        vel.vy += (targetVy - vel.vy) * vertBlend;
        vel.vz += (targetVz - vel.vz) * horizBlend;

        if (Math.abs(vel.vx) > 0.01 || Math.abs(vel.vz) > 0.01) {
          const nx = Math.max(0.5, Math.min(this.worldWidthX - 0.5, balloon.x + vel.vx * dtSec));
          const nz = Math.max(0.5, Math.min(this.worldWidthZ - 0.5, balloon.z + vel.vz * dtSec));
          const rideFeetY = Math.max(1, balloon.y - PLAYER_HEIGHT - 0.4);
          if (!this.isColumnBlocked(nx, rideFeetY, nz)) {
            balloon.x = nx;
            balloon.z = nz;
            balloon.anchorX = nx;
            balloon.anchorZ = nz;
          } else if (!this.isColumnBlocked(nx, rideFeetY, balloon.z)) {
            balloon.x = nx;
            balloon.anchorX = nx;
            vel.vz = 0;
          } else if (!this.isColumnBlocked(balloon.x, rideFeetY, nz)) {
            balloon.z = nz;
            balloon.anchorZ = nz;
            vel.vx = 0;
          } else {
            vel.vx = 0;
            vel.vz = 0;
          }
        }

        const groundBelow = this.findFloorBelow(
          balloon.x,
          balloon.z,
          Math.floor(balloon.y - PLAYER_HEIGHT),
          false
        );
        const maxBalloonY = Math.min(WORLD_HEIGHT - 1.2, groundBelow + spec.maxHeightOffset + 1.2);
        const minBalloonY = groundBelow + PLAYER_HEIGHT + 0.4;

        if (hasManualInput) {
          balloon.active = false;
        }

        if (!balloon.active) {
          const nextBy = Math.max(minBalloonY, Math.min(maxBalloonY, balloon.y + vel.vy * dtSec));
          balloon.y = nextBy;
          balloon.anchorY = Math.max(1, groundBelow);
          if (dy < -0.01 && balloon.y <= minBalloonY + 0.06) {
            player.x = balloon.x;
            player.z = balloon.z;
            player.y = groundBelow;
            player.onGround = true;
            player.vy = 0;
            this.move3dByPlayer.delete(player.id);
            this.flightVelByPlayer.delete(player.id);
            this.dismountBalloon(player);
            return;
          }
        }

        player.x = balloon.x;
        player.z = balloon.z;
        player.y = Math.max(1, balloon.y - PLAYER_HEIGHT - 0.4);
        player.onGround = false;
        player.moving = hasHoriz || Math.hypot(vel.vx, vel.vz) > 0.2;
        return;
      }
    }

    // Simple wading & calm surface floating (no diving mode, no submerged overlay)
    const feetWater = this.isWaterAt(player.x, player.y + 0.15, player.z);
    const waterBelow = this.isWaterAt(player.x, player.y - 0.15, player.z);
    player.inWater = feetWater || waterBelow;
    player.submerged = false;

    // If airborne and dropping into water, settle softly onto the water surface
    if (!player.onGround && player.vy <= 0 && feetWater) {
      player.y = this.getTopWaterSurfaceY(player.x, player.y + 0.15, player.z);
      player.vy = 0;
      player.onGround = true;
      player.atChasmEdge = false;
      this.jumpDirByPlayer.delete(player.id);
    }

    // If resting inside deeper water (2+ blocks), gently float up to the calm top surface
    if (player.inWater && player.onGround) {
      const topWaterY = this.getTopWaterSurfaceY(player.x, player.y + 0.15, player.z);
      if (player.y < topWaterY) {
        player.y = Math.min(topWaterY, player.y + 4.0 * dtSec);
        player.vy = 0;
      }
    }

    // Check ladder/rope state (including directly under feet when descending)
    const blockUnderFeet = this.getBlock(Math.floor(player.x), Math.floor(player.y - 0.25), Math.floor(player.z));
    const ladderBelow = blockUnderFeet === 'ladder' || blockUnderFeet === 'rope';

    // Bouncy Web Trampoline! Gently centers entry bounces so players land ON the 2x2 web instead of flying over it!
    const feetBlockNow = this.getBlock(Math.floor(player.x), Math.floor(player.y + 0.12), Math.floor(player.z));
    if (
      !player.ridingBalloonId &&
      feetBlockNow === 'web_trampoline' &&
      player.vy <= 0.2
    ) {
      const wasBouncing = Boolean(player.onTrampolineJump);
      const tix = Math.floor(player.x);
      const tiy = Math.floor(player.y + 0.12);
      const tiz = Math.floor(player.z);
      const { cx, cz } = this.getTrampolineCenter(tix, tiy, tiz);

      player.sleeping = false;
      player.onGround = false;
      player.onLadder = false;
      player.atChasmEdge = false;
      player.onTrampolineJump = true;
      player.airTrick = null;
      player.vy = JUMP_VELOCITY * 1.48;

      if (!wasBouncing) {
        // Entry bounce: gently pull inward toward the 2x2 center so the player doesn't overshoot!
        const toCx = cx - player.x;
        const toCz = cz - player.z;
        const distC = Math.hypot(toCx, toCz);
        if (distC > 0.15) {
          const nudge = Math.min(0.35, distC * 0.45);
          this.jumpDirByPlayer.set(player.id, {
            x: (toCx / distC) * nudge,
            z: (toCz / distC) * nudge,
          });
        } else {
          this.jumpDirByPlayer.delete(player.id);
        }
        player.moveTarget = null;
        this.moveDirByPlayer.delete(player.id);
      } else {
        // Rebound bounce: keep calm vertical bounce unless player actively steered off in mid-air
        const held = this.moveDirByPlayer.get(player.id);
        if (held && (Math.abs(held.forward ?? 0) > 0.1 || Math.abs(held.turn ?? 0) > 0.1 || Math.hypot(held.dx, held.dz) > 0.1)) {
          if (held.forward !== undefined || held.turn !== undefined) {
            const sgn = Math.abs(held.forward ?? 0) > 0.01 ? Math.sign(held.forward!) : 1;
            const steerYaw = player.yaw + (held.turn ?? 0) * 0.35;
            this.jumpDirByPlayer.set(player.id, { x: Math.sin(steerYaw) * sgn, z: Math.cos(steerYaw) * sgn });
          } else {
            this.jumpDirByPlayer.set(player.id, { x: held.dx, z: held.dz });
          }
        } else if (player.moveTarget && Math.hypot(player.moveTarget.x - cx, player.moveTarget.z - cz) > 1.5) {
          const mdx = player.moveTarget.x - player.x;
          const mdz = player.moveTarget.z - player.z;
          const mlen = Math.hypot(mdx, mdz) || 1;
          this.jumpDirByPlayer.set(player.id, { x: mdx / mlen, z: mdz / mlen });
        } else {
          this.jumpDirByPlayer.delete(player.id);
        }
        player.moveTarget = null;
      }

      this.pendingEvents.push({ type: 'bounced', playerId: player.id });
      return;
    }
    const heldDirLadder = this.moveDirByPlayer.get(player.id);
    const heldVert = this.move3dByPlayer.get(player.id)?.dy ?? 0;
    const wantClimbDown =
      (player.moveTarget !== null && player.moveTarget.y < player.y - 0.15) ||
      (heldDirLadder?.dz ?? 0) > 0.5 ||
      (heldDirLadder?.forward ?? 0) < -0.5 ||
      heldVert < -0.2;
    const wantClimbUp =
      (player.moveTarget !== null && player.moveTarget.y > player.y + 0.15) ||
      (heldDirLadder?.dz ?? 0) < -0.5 ||
      (heldDirLadder?.forward ?? 0) > 0.5 ||
      heldVert > 0.2;
    const wantDescendFromTop = ladderBelow && wantClimbDown;
    const onClimbableNow =
      this.isLadderAt(player.x, player.y, player.z) ||
      this.isLadderAt(player.x, player.y + 0.6, player.z);
    // Avoid trapping the player on a rope/ladder when standing on solid ground at the bottom!
    const standingAtBottom =
      player.onGround && this.hasSolidFloorAt(player.x, player.y, player.z) && !wantClimbUp;
    const touchingLadder = !standingAtBottom && (onClimbableNow || wantDescendFromTop);

    // Airborne jump physics (ignore click-to-move while in air!)
    if (!player.onGround && !touchingLadder) {
      const jumpDir = this.jumpDirByPlayer.get(player.id);
      if (jumpDir) {
        const nx = player.x + jumpDir.x * JUMP_HORIZONTAL_SPEED * dtSec;
        const nz = player.z + jumpDir.z * JUMP_HORIZONTAL_SPEED * dtSec;
        if (!this.isColumnBlocked(nx, player.y, nz)) {
          player.x = Math.max(0.4, Math.min(this.worldWidthX - 0.4, nx));
          player.z = Math.max(0.4, Math.min(this.worldWidthZ - 0.4, nz));
        } else if (!this.isColumnBlocked(nx, player.y + 1, nz)) {
          // Allow landing on a 1-block ledge during jump
          player.x = Math.max(0.4, Math.min(this.worldWidthX - 0.4, nx));
          player.z = Math.max(0.4, Math.min(this.worldWidthZ - 0.4, nz));
          player.y = Math.floor(player.y) + 1;
        }
      }

      const prevVy = player.vy;
      player.vy -= GRAVITY * dtSec;
      // Execute queued trampoline trick cleanly right at the highest point (apex)!
      if (player.onTrampolineJump && player.pendingAirTrick && prevVy > 0 && player.vy <= 1.2) {
        this.triggerAirTrickNow(player, player.pendingAirTrick);
      }
      const nextY = player.y + player.vy * dtSec;

      if (player.vy <= 0 && this.hasFloorAt(player.x, nextY, player.z)) {
        const supportY = Math.floor(nextY - 0.05) + 1;
        player.y = Math.max(1, supportY);
        player.vy = 0;
        player.onGround = true;
        player.atChasmEdge = false;
        player.onTrampolineJump = false;
        player.airTrick = null;
        player.pendingAirTrick = null;
        this.jumpDirByPlayer.delete(player.id);
      } else {
        player.y = nextY;
      }

      // Safety clamp: no void death ever!
      if (player.y < 1) {
        player.y = this.findSurfaceY(player.x, player.z);
        player.vy = 0;
        player.onGround = true;
        this.jumpDirByPlayer.delete(player.id);
      }

      player.moving = true;
      return;
    }

    // Ladder / hanging rope climbing (UP, DOWN, calm HOLD, and effortless dismounting!)
    if (touchingLadder) {
      player.onLadder = true;
      if (wantClimbDown) {
        const nextY = player.y - CLIMB_SPEED * dtSec;
        const cx = Math.floor(player.x) + 0.5;
        const cz = Math.floor(player.z) + 0.5;
        player.x += (cx - player.x) * Math.min(1, dtSec * 10);
        player.z += (cz - player.z) * Math.min(1, dtSec * 10);
        if (this.hasSolidFloorAt(player.x, nextY, player.z)) {
          player.y = Math.max(1, Math.floor(nextY - 0.05) + 1);
          player.vy = 0;
          player.onGround = true;
          player.onLadder = false;
          player.moving = false;
          if (
            player.moveTarget &&
            Math.hypot(player.moveTarget.x - player.x, player.moveTarget.z - player.z) < 0.7
          ) {
            player.moveTarget = null;
          }
        } else if (
          !this.isLadderAt(player.x, nextY, player.z) &&
          !this.isLadderAt(player.x, nextY + 0.6, player.z)
        ) {
          // Reached the end of a mid-air hanging rope -> drop gently downward
          player.y = Math.max(1, nextY);
          player.vy = 0;
          player.onLadder = false;
          player.onGround = false;
          player.moving = true;
        } else {
          player.y = Math.max(1, nextY);
          player.vy = 0;
          player.onGround = false;
          player.moving = true;
        }
        return;
      }

      if (wantClimbUp) {
        const cx = Math.floor(player.x) + 0.5;
        const cz = Math.floor(player.z) + 0.5;
        player.x += (cx - player.x) * Math.min(1, dtSec * 10);
        player.z += (cz - player.z) * Math.min(1, dtSec * 10);
        const ladderTopClear = !this.isLadderAt(player.x, player.y + 0.9, player.z);
        const nextY = player.y + CLIMB_SPEED * dtSec;
        if (
          !isSolidBlock(
            this.getBlock(Math.floor(player.x), Math.floor(nextY + PLAYER_HEIGHT), Math.floor(player.z))
          )
        ) {
          player.y = Math.min(WORLD_HEIGHT - 2, nextY);
          player.vy = 0;
          player.onGround = false;
          player.moving = true;
          if (ladderTopClear && player.moveTarget) {
            // Step smoothly onto top edge behind the ladder
            const stepDirs = [
              [0, -1],
              [0, 1],
              [1, 0],
              [-1, 0],
            ];
            for (const [sdx, sdz] of stepDirs) {
              const lx = Math.floor(player.x) + sdx + 0.5;
              const lz = Math.floor(player.z) + sdz + 0.5;
              if (
                this.hasFloorAt(lx, Math.floor(player.y), lz) &&
                !this.isColumnBlocked(lx, Math.floor(player.y), lz)
              ) {
                player.x = lx;
                player.z = lz;
                player.y = Math.floor(player.y);
                player.onLadder = false;
                player.onGround = true;
                player.moveTarget = null;
                break;
              }
            }
          } else if (ladderTopClear && !this.isLadderAt(player.x, nextY, player.z)) {
            // Stop neatly standing on top of the rope/ladder instead of floating endlessly
            player.y = Math.floor(player.y) + 1;
            player.onGround = true;
            player.onLadder = false;
            player.moving = false;
          }
          return;
        }
      }

      // Idle or horizontal dismount intent on a rope/ladder
      if (
        player.moveTarget &&
        Math.hypot(player.moveTarget.x - player.x, player.moveTarget.z - player.z) > 0.35 &&
        Math.abs(player.moveTarget.y - player.y) <= 0.8
      ) {
        const dx = player.moveTarget.x - player.x;
        const dz = player.moveTarget.z - player.z;
        const len = Math.hypot(dx, dz) || 1;
        const sx = player.x + (dx / len) * 0.65;
        const sz = player.z + (dz / len) * 0.65;
        if (this.hasFloorAt(sx, player.y, sz) && !this.isColumnBlocked(sx, player.y, sz)) {
          player.x = sx;
          player.z = sz;
          player.onLadder = false;
          player.onGround = true;
          player.moving = true;
          return;
        }
      } else if (heldDirLadder?.turn) {
        player.yaw += heldDirLadder.turn * PLAYER_TURN_SPEED * dtSec;
        const fx = Math.sin(player.yaw);
        const fz = Math.cos(player.yaw);
        const sx = player.x + fx * 0.65;
        const sz = player.z + fz * 0.65;
        if (this.hasFloorAt(sx, player.y, sz) && !this.isColumnBlocked(sx, player.y, sz)) {
          player.x = sx;
          player.z = sz;
          player.onLadder = false;
          player.onGround = true;
          player.moving = true;
          return;
        }
      }

      if (this.hasSolidFloorAt(player.x, player.y, player.z)) {
        player.onLadder = false;
        player.onGround = true;
      } else {
        // Hold calmly in place on the rope without shooting back up!
        player.vy = 0;
        player.moving = false;
        return;
      }
    } else {
      player.onLadder = false;
    }

    // Grounded movement (either click-to-move target or directional key input)
    let dirX = 0;
    let dirZ = 0;
    let stepDist = (player.inWater ? WADE_SPEED : PLAYER_SPEED) * dtSec;
    const heldDir = this.moveDirByPlayer.get(player.id);

    if (heldDir) {
      if (heldDir.forward !== undefined || heldDir.turn !== undefined) {
        if (heldDir.turn) {
          // +1 = smooth left curve, -1 = smooth right curve
          player.yaw += heldDir.turn * PLAYER_TURN_SPEED * dtSec;
        }
        const fwd = heldDir.forward ?? 0;
        if (Math.abs(fwd) < 0.01) {
          player.moving = true;
          return;
        }
        const fx = Math.sin(player.yaw);
        const fz = Math.cos(player.yaw);
        dirX = fx * Math.sign(fwd);
        dirZ = fz * Math.sign(fwd);
        stepDist *= Math.min(1, Math.abs(fwd));
      } else {
        dirX = heldDir.dx;
        dirZ = heldDir.dz;
      }
    } else if (player.moveTarget) {
      const dx = player.moveTarget.x - player.x;
      const dz = player.moveTarget.z - player.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= 0.12) {
        player.moveTarget = null;
        player.moving = false;
        return;
      }
      dirX = dx / dist;
      dirZ = dz / dist;
      stepDist = Math.min(stepDist, dist);
    } else {
      player.moving = false;
      // Check if floor vanished underneath (e.g. mined away)
      if (
        !this.hasFloorAt(player.x, player.y, player.z) &&
        !this.isWaterAt(player.x, player.y, player.z) &&
        !this.isWaterAt(player.x, player.y - 0.15, player.z)
      ) {
        player.onGround = false;
        player.vy = 0;
      }
      return;
    }

    if (!heldDir?.preserveYaw) {
      player.yaw = Math.atan2(dirX, dirZ);
    }
    const nx = Math.max(0.4, Math.min(this.worldWidthX - 0.4, player.x + dirX * stepDist));
    const nz = Math.max(0.4, Math.min(this.worldWidthZ - 0.4, player.z + dirZ * stepDist));

    // Check if next step enters a NEW ladder/rope voxel (never trap player while walking off the bottom!)
    const enteringNewLadder =
      (Math.floor(nx) !== Math.floor(player.x) || Math.floor(nz) !== Math.floor(player.z)) &&
      this.isLadderAt(nx, player.y, nz);
    if (enteringNewLadder) {
      player.x = Math.floor(nx) + 0.5;
      player.z = Math.floor(nz) + 0.5;
      player.onLadder = true;
      player.moving = true;
      return;
    }

    // Check blocked / 1-block auto-step-up / smooth wall-sliding
    if (this.isColumnBlocked(nx, player.y, nz)) {
      const canStepUp =
        !this.isColumnBlocked(nx, player.y + 1, nz) &&
        !isSolidBlock(
          this.getBlock(Math.floor(player.x), Math.floor(player.y + 2.0), Math.floor(player.z))
        );
      if (canStepUp) {
        player.x = nx;
        player.z = nz;
        player.y = Math.floor(player.y) + 1;
        player.onGround = true;
        player.atChasmEdge = false;
        player.moving = true;
        return;
      }
      // Smooth wall-sliding along X or Z axis so diagonal WASD/clicks never snag on grid edges
      const canSlideX = Math.abs(nx - player.x) > 0.001 && !this.isColumnBlocked(nx, player.y, player.z) && this.hasFloorAt(nx, player.y, player.z);
      const canSlideZ = Math.abs(nz - player.z) > 0.001 && !this.isColumnBlocked(player.x, player.y, nz) && this.hasFloorAt(player.x, player.y, nz);
      if (canSlideX) {
        player.x = nx;
        player.moving = true;
        return;
      }
      if (canSlideZ) {
        player.z = nz;
        player.moving = true;
        return;
      }
      // Obstacle >= 2 blocks: stop movement
      player.moveTarget = null;
      player.moving = false;
      return;
    }

    // Check ground depth at next position (solid floor OR calm water counts as support):
    // - 0 drop: flat walk / wade / float
    // - 1 block drop: gentle step down (e.g. from dry shore into canal)
    // - >= 2 block dry drop: chasm edge stop! (double-click jumps across)
    if (this.hasFloorAt(nx, player.y, nz) || this.isWaterAt(nx, player.y, nz)) {
      player.x = nx;
      player.z = nz;
      player.onGround = true;
      player.atChasmEdge = false;
      player.moving = true;
    } else if (this.hasFloorAt(nx, player.y - 1, nz) || this.isWaterAt(nx, player.y - 1, nz)) {
      player.x = nx;
      player.z = nz;
      player.y = Math.max(1, Math.floor(player.y) - 1);
      player.onGround = true;
      player.atChasmEdge = false;
      player.moving = true;
    } else {
      // Stop safely at the edge of the chasm!
      player.moveTarget = null;
      player.moving = false;
      player.atChasmEdge = true;
      this.pendingEvents.push({ type: 'chasmStop', playerId: player.id });
    }
  }

  private findNearbyMaterialSpot(
    originX: number,
    originZ: number,
    preferredBlocks: BlockType[]
  ): { x: number; y: number; z: number } {
    const ox = Math.floor(originX);
    const oz = Math.floor(originZ);
    const preferred = new Set<BlockType>(preferredBlocks);
    let bestX = -1;
    let bestY = 0;
    let bestZ = -1;
    let bestDist = Infinity;
    for (let r = 2; r <= 14; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const x = ox + dx;
          const z = oz + dz;
          if (x < 2 || x >= this.worldWidthX - 2 || z < 2 || z >= this.worldWidthZ - 2) continue;
          const surfY = this.findSurfaceY(x, z);
          const onTop = this.getBlock(x, surfY, z);
          const below = this.getBlock(x, surfY - 1, z);
          if (preferred.has(onTop) || preferred.has(below)) {
            const dist = Math.hypot(dx, dz);
            if (dist < bestDist) {
              bestX = x + 0.5;
              bestY = surfY;
              bestZ = z + 0.5;
              bestDist = dist;
            }
          }
        }
      }
      if (bestX >= 0) return { x: bestX, y: bestY, z: bestZ };
    }
    const fx = Math.max(2, Math.min(this.worldWidthX - 2, originX + 3.2));
    const fz = Math.max(2, Math.min(this.worldWidthZ - 2, originZ + 2.2));
    return { x: fx, y: this.findSurfaceY(fx, fz), z: fz };
  }

  private startSpiderWork(player: PlayerState, sp: PersonalSpider): boolean {
    const role = sp.role ?? 'trampoline';
    const spec = SPIDER_WORK_SPECS[role];
    if (role === 'fan' && (player.inventory.silk_fan ?? 0) >= 1) {
      sp.loopWork = false;
      this.pendingEvents.push({
        type: 'rejected',
        playerId: player.id,
        action: 'commandSpiderWork',
        reason: 'invalid_item',
      });
      return false;
    }
    let spot = this.findNearbyMaterialSpot(sp.x, sp.z, spec.preferredBlocks);
    sp.chopBase = null;
    sp.targetFireflyId = null;
    if (role === 'firefly_lamp') {
      let bestFf: Firefly | null = null;
      let bestDist = Infinity;
      for (const ff of this.fireflies.values()) {
        if (ff.caughtBySpiderId) continue;
        const d = Math.hypot(ff.x - sp.x, ff.z - sp.z);
        if (d < bestDist) {
          bestDist = d;
          bestFf = ff;
        }
      }
      if (!bestFf) {
        const fx = Math.max(3, Math.min(this.worldWidthX - 3, sp.x + 3.5));
        const fz = Math.max(3, Math.min(this.worldWidthZ - 3, sp.z + 2.5));
        const fy = this.findSurfaceY(fx, fz) + 1.4;
        const id = this.nextId('firefly');
        bestFf = { id, x: fx, y: fy, z: fz, homeX: fx, homeY: fy, homeZ: fz, caughtBySpiderId: null };
        this.fireflies.set(id, bestFf);
      }
      sp.targetFireflyId = bestFf.id;
      spot = { x: bestFf.x, y: bestFf.y, z: bestFf.z };
    }
    if (role === 'woodcutter') {
      const ix = Math.floor(spot.x);
      const iz = Math.floor(spot.z);
      let baseY = -1;
      for (let y = 1; y < WORLD_HEIGHT; y++) {
        if (this.getBlock(ix, y, iz) === 'tree_trunk') {
          baseY = y;
          break;
        }
      }
      if (baseY > 0) {
        let count = 0;
        while (baseY + count < WORLD_HEIGHT && this.getBlock(ix, baseY + count, iz) === 'tree_trunk') {
          count++;
        }
        sp.chopBase = { x: ix, y: baseY, z: iz, remaining: count, initialCount: count, planted: false };
      }
    }
    player.yaw = Math.atan2(sp.x - player.x, sp.z - player.z);
    sp.yaw = Math.atan2(player.x - sp.x, player.z - sp.z);
    sp.mode = 'follow';
    sp.workState = 'briefing';
    sp.briefTimerMs = SPIDER_BRIEF_DURATION_MS;
    sp.workTarget = spot;
    sp.workProgress = 0;
    sp.carryingItem = null;
    sp.bouquetStage = null;
    sp.loopCooldownMs = 0;
    sp.idleSinceMs = this.simTimeMs;
    sp.happyTimerMs = SPIDER_BRIEF_DURATION_MS + 300;
    this.pendingEvents.push({
      type: 'spiderOrdered',
      playerId: player.id,
      spiderId: sp.id,
      item: spec.outputItem,
    });
    return true;
  }

  private addGlowMushroom(player: PlayerState): void {
    this.addInventory(player, 'glow_mushroom', 1);
    if (!player.glowMushroomExpiresAt) player.glowMushroomExpiresAt = [];
    player.glowMushroomExpiresAt.push(this.simTimeMs + GLOW_MUSHROOM_DURATION_MS);
    player.hasGlowLight = true;
  }

  private triggerAirTrickNow(player: PlayerState, trick: AirTrick): void {
    const seq = (player.airTrickSeq ?? 0) + 1;
    player.airTrick = trick;
    player.airTrickSeq = seq;
    player.pendingAirTrick = null;
    player.vy = Math.max(player.vy, 1.0);
    this.pendingEvents.push({ type: 'trickPerformed', playerId: player.id, trick });
  }

  private getTrampolineCenter(ix: number, iy: number, iz: number): { cx: number; cz: number } {
    const corner = this.blockRotations.get(`${ix},${iy},${iz}`) ?? 0;
    if (corner === 1) return { cx: ix, cz: iz + 1 };
    if (corner === 2) return { cx: ix, cz: iz };
    if (corner === 3) return { cx: ix + 1, cz: iz };
    return { cx: ix + 1, cz: iz + 1 };
  }

  private isPlayerInDarkness(p: PlayerState): boolean {
    if (this.nightMode && (this.dayTime >= DAY_PHASE_DUSK_START || this.dayTime < 0.04)) {
      return true;
    }
    const px = Math.floor(p.x);
    const pz = Math.floor(p.z);
    const startY = Math.max(1, Math.floor(p.y) + 2);
    for (let y = startY; y < WORLD_HEIGHT; y++) {
      const b = this.getBlock(px, y, pz);
      if (
        isSolidBlock(b) &&
        b !== 'leaves' &&
        b !== 'cloud' &&
        b !== 'wood_window' &&
        b !== 'wood_door' &&
        b !== 'wood_stairs' &&
        b !== 'wood_wall' &&
        b !== 'sapling' &&
        b !== 'web_trampoline' &&
        b !== 'sleeping_bag' &&
        b !== 'flower_vase' &&
        b !== 'glow_mushroom' &&
        b !== 'firefly_lamp'
      ) {
        return true;
      }
    }
    return false;
  }

  private updateGlowLights(_dtMs: number): void {
    for (const p of this.players.values()) {
      if (p.glowMushroomExpiresAt && p.glowMushroomExpiresAt.length > 0) {
        let expired = 0;
        const kept: number[] = [];
        for (const exp of p.glowMushroomExpiresAt) {
          if (this.simTimeMs >= exp) expired++;
          else kept.push(exp);
        }
        p.glowMushroomExpiresAt = kept;
        if (expired > 0) {
          p.inventory.glow_mushroom = Math.max(0, (p.inventory.glow_mushroom ?? 0) - expired);
        }
      }
      const hasLamp = (p.inventory.firefly_lamp ?? 0) > 0;
      const hasMush = (p.glowMushroomExpiresAt?.length ?? 0) > 0;
      p.hasGlowLight = (hasLamp && this.isPlayerInDarkness(p)) || hasMush;
    }
  }

  protected findTreeCocoonSpot(): { x: number; y: number; z: number } {
    const sx = Math.floor(this.spawnPoint.x);
    const sz = Math.floor(this.spawnPoint.z);
    for (let r = 2; r <= 18; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const tx = sx + dx;
          const tz = sz + dz;
          if (tx < 2 || tx >= this.worldWidthX - 2 || tz < 2 || tz >= this.worldWidthZ - 2) continue;
          for (let y = 4; y < WORLD_HEIGHT - 2; y++) {
            if (this.getBlock(tx, y, tz) === 'leaves' && this.getBlock(tx, y - 1, tz) === 'air') {
              return { x: tx + 0.5, y: y - 0.15, z: tz + 0.5 };
            }
          }
        }
      }
    }
    const gy = this.findSurfaceY(sx + 4, sz + 3);
    return { x: sx + 4.5, y: gy, z: sz + 3.5 };
  }

  protected ensureGlowSpiderAndCocoon(): void {
    const spot = this.findTreeCocoonSpot();
    const glowId = 'glow-spider';
    if (!this.glowCocoon) {
      this.glowCocoon = {
        spiderId: glowId,
        x: spot.x,
        y: spot.y,
        z: spot.z,
        onGround: this.getBlock(Math.floor(spot.x), Math.floor(spot.y + 0.25), Math.floor(spot.z)) !== 'leaves',
        active: this.dayTime < DAY_PHASE_DUSK_START || this.dayTime >= DAY_PHASE_DAWN_START,
      };
    }
    const isNightish = this.dayTime >= DAY_PHASE_DUSK_START && this.dayTime < DAY_PHASE_DAWN_START;
    if (isNightish && !this.worldSpiders.has(glowId) && !this.personalSpiders.has(glowId)) {
      const groundY = this.findFloorBelow(this.glowCocoon.x, this.glowCocoon.z, this.glowCocoon.y + 0.5);
      this.worldSpiders.set(glowId, {
        id: glowId,
        x: this.glowCocoon.x,
        y: groundY,
        z: this.glowCocoon.z,
        yaw: 0,
        homeX: this.glowCocoon.x,
        homeY: groundY,
        homeZ: this.glowCocoon.z,
        dropTimerMs: 0,
        spiderColor: 'glow',
        role: 'firefly_lamp',
        hat: 'glow_halo',
        color: SPIDER_COLOR_HEX.glow,
        nocturnal: true,
        wanderTarget: null,
        wanderPauseMs: 900,
      });
    }
  }

  private releasePersonalSpiderToWild(player: PlayerState): void {
    if (!player.personalSpiderId) return;
    const ps = this.personalSpiders.get(player.personalSpiderId);
    player.personalSpiderId = null;
    if (!ps) return;
    this.personalSpiders.delete(ps.id);
    const spiderColor = ps.spiderColor ?? 'purple';
    const role = ps.role ?? 'trampoline';
    const groundY = this.getSpiderSupportY(ps.x, ps.y, ps.z);
    const ws: WorldSpider = {
      id: ps.id,
      x: ps.x,
      y: groundY,
      z: ps.z,
      yaw: Math.atan2(player.x - ps.x, player.z - ps.z),
      homeX: ps.x,
      homeY: groundY,
      homeZ: ps.z,
      dropTimerMs: 0,
      spiderColor,
      role,
      hat: ps.hat ?? SPIDER_ROLE_HATS[role],
      color: SPIDER_COLOR_HEX[spiderColor],
      nocturnal: ps.spiderColor === 'glow',
      locomotion: 'walk',
      rappelAnchor: null,
      wanderTarget: null,
      wanderPauseMs: 1200,
    };
    this.worldSpiders.set(ws.id, ws);
    this.pendingEvents.push({ type: 'spiderReleased', playerId: player.id, spiderId: ws.id });
  }

  private spawnNightFireflies(): void {
    this.fireflies.clear();
    let s = (this.seed ^ Math.imul(this.dayCount + 17, 2246822519)) >>> 0;
    const rand = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < 24; i++) {
      const fx = 5 + rand() * Math.max(4, this.worldWidthX - 10);
      const fz = 5 + rand() * Math.max(4, this.worldWidthZ - 10);
      const fy = this.findSurfaceY(fx, fz) + 1.0 + rand() * 1.6;
      const id = `firefly-${this.dayCount}-${i}`;
      this.fireflies.set(id, { id, x: fx, y: fy, z: fz, homeX: fx, homeY: fy, homeZ: fz, caughtBySpiderId: null });
    }
  }

  private stepFireflies(_dtSec: number): void {
    if (this.fireflies.size === 0) return;
    const t = this.simTimeMs * 0.001;
    for (const ff of this.fireflies.values()) {
      if (ff.caughtBySpiderId) {
        const sp = this.personalSpiders.get(ff.caughtBySpiderId);
        if (!sp) {
          ff.caughtBySpiderId = null;
          continue;
        }
        const phase = ff.homeX * 1.3;
        ff.x = sp.x + Math.cos(t * 7 + phase) * 0.36;
        ff.y = sp.y + 0.65 + Math.sin(t * 9 + phase) * 0.1;
        ff.z = sp.z + Math.sin(t * 7 + phase) * 0.36;
        continue;
      }
      // Drift freely in a gentle figure-8 around a FIXED world home spot (never follows players!)
      const phase = ff.homeX * 0.71 + ff.homeZ * 0.43;
      ff.x = ff.homeX + Math.sin(t * 0.85 + phase) * 2.1;
      ff.z = ff.homeZ + Math.sin(t * 1.7 + phase) * 1.2;
      ff.y = ff.homeY + Math.sin(t * 2.1 + phase * 1.3) * 0.38;
    }
  }

  private spawnWildGlowMushroom(): void {
    let count = 0;
    for (let y = 1; y < WORLD_HEIGHT; y++) {
      for (let z = 0; z < this.worldWidthZ; z++) {
        for (let x = 0; x < this.worldWidthX; x++) {
          if (this.getBlock(x, y, z) === 'glow_mushroom') count++;
        }
      }
    }
    if (count >= MAX_WILD_GLOW_MUSHROOMS) return;
    let s = (this.seed ^ Math.imul(this.tickCount + 1, 2654435761)) >>> 0;
    const rand = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let attempt = 0; attempt < 36; attempt++) {
      const mx = 4 + Math.floor(rand() * (this.worldWidthX - 8));
      const mz = 4 + Math.floor(rand() * (this.worldWidthZ - 8));
      const gy = this.findSurfaceY(mx, mz);
      if (gy < 2 || gy >= WORLD_HEIGHT - 1) continue;
      if (this.getBlock(mx, gy - 1, mz) === 'grass' && this.getBlock(mx, gy, mz) === 'air') {
        this.setBlock(mx, gy, mz, 'glow_mushroom');
        return;
      }
    }
  }

  private clearWildGlowMushrooms(): void {
    for (let y = 1; y < WORLD_HEIGHT; y++) {
      for (let z = 0; z < this.worldWidthZ; z++) {
        for (let x = 0; x < this.worldWidthX; x++) {
          if (this.getBlock(x, y, z) === 'glow_mushroom') {
            this.setBlock(x, y, z, 'air');
          }
        }
      }
    }
  }

  protected onDuskEntered(): void {
    // Check host-armed Bedtime Mode (Safe-Exit)
    if (this.bedtime && !this.bedtime.triggered) {
      this.bedtime.dusksRemaining -= 1;
      if (this.bedtime.dusksRemaining <= 0) {
        this.bedtime.dusksRemaining = 0;
        this.bedtime.triggered = true;
        this.moveDirByPlayer.clear();
        this.move3dByPlayer.clear();
        this.jumpDirByPlayer.clear();
        for (const p of this.players.values()) {
          if (p.ridingBalloonId) this.dismountBalloon(p);
          p.sleeping = true;
          p.moving = false;
          p.moveTarget = null;
          p.lure = null;
        }
        this.pendingEvents.push({ type: 'bedtimeReached' });
      }
    }

    // 1-day pet rule in night mode: daytime pet spiders say goodbye at dusk!
    for (const p of this.players.values()) {
      if (p.personalSpiderId) {
        const sp = this.personalSpiders.get(p.personalSpiderId);
        if (sp && sp.spiderColor !== 'glow') {
          this.releasePersonalSpiderToWild(p);
        }
      }
    }
    // Wake the nocturnal Glow Spider from her cocoon!
    this.ensureGlowSpiderAndCocoon();
    if (this.glowCocoon) {
      this.glowCocoon.active = false;
      const glowId = this.glowCocoon.spiderId;
      if (!this.worldSpiders.has(glowId) && !this.personalSpiders.has(glowId)) {
        const groundY = this.findFloorBelow(this.glowCocoon.x, this.glowCocoon.z, this.glowCocoon.y + 0.5);
        this.worldSpiders.set(glowId, {
          id: glowId,
          x: this.glowCocoon.x,
          y: groundY,
          z: this.glowCocoon.z,
          yaw: 0,
          homeX: this.glowCocoon.x,
          homeY: groundY,
          homeZ: this.glowCocoon.z,
          dropTimerMs: 0,
          spiderColor: 'glow',
          role: 'firefly_lamp',
          hat: 'glow_halo',
          color: SPIDER_COLOR_HEX.glow,
          nocturnal: true,
          wanderTarget: null,
          wanderPauseMs: 600,
        });
      }
    }
    // Daytime wild spiders gather centrally and begin knitting the big night balloon!
    const dayIds = Array.from(this.worldSpiders.values())
      .filter((s) => !s.nocturnal)
      .map((s) => s.id);
    const gx = Math.floor(this.spawnPoint.x) + 3.5;
    const gz = Math.floor(this.spawnPoint.z) + 3.5;
    const gy = this.findSurfaceY(gx, gz);
    this.nightBalloon = {
      id: `night-balloon-${this.dayCount}`,
      x: gx,
      y: gy + 1.8,
      z: gz,
      phase: 'knitting',
      progress: 0,
      spiderIds: dayIds,
      color: '#9b8cff',
    };
    this.spawnWildGlowMushroom();
    this.spawnNightFireflies();
  }

  private onDawnEntered(): void {
    this.dayCount++;
    // Depart night balloon gracefully upward
    if (this.nightBalloon && this.nightBalloon.phase !== 'popped') {
      this.nightBalloon.phase = 'departing';
      this.nightBalloon.progress = 0;
    }
    // Release nocturnal Glow Spider back into her tree cocoon!
    for (const p of this.players.values()) {
      if (p.personalSpiderId) {
        const sp = this.personalSpiders.get(p.personalSpiderId);
        if (sp && sp.spiderColor === 'glow') {
          this.releasePersonalSpiderToWild(p);
        }
      }
    }
    const glowId = this.glowCocoon?.spiderId ?? 'glow-spider';
    this.worldSpiders.delete(glowId);
    const spot = this.findTreeCocoonSpot();
    this.glowCocoon = {
      spiderId: glowId,
      x: spot.x,
      y: spot.y,
      z: spot.z,
      onGround: this.getBlock(Math.floor(spot.x), Math.floor(spot.y + 0.25), Math.floor(spot.z)) !== 'leaves',
      active: true,
    };
    // Wild glow mushrooms & fireflies fade softly at dawn
    this.clearWildGlowMushrooms();
    this.fireflies.clear();
    // Wake sleeping players gently at dawn
    for (const p of this.players.values()) {
      if (p.sleeping) p.sleeping = false;
    }
  }

  private stepDayNightCycle(dtMs: number): void {
    if (this.bedtime?.triggered) {
      return;
    }
    // Check if daytime Glow Cocoon's supporting tree leaf was chopped -> fall gently with gravity!
    if (this.glowCocoon && this.glowCocoon.active && !this.glowCocoon.onGround) {
      if (!this.glowCocoon.falling) {
        const cx = Math.floor(this.glowCocoon.x);
        const cy = Math.floor(this.glowCocoon.y + 0.25);
        const cz = Math.floor(this.glowCocoon.z);
        if (
          this.getBlock(cx, cy, cz) !== 'leaves' &&
          this.getBlock(cx, cy, cz) !== 'tree_trunk' &&
          this.getBlock(cx, cy, cz) !== 'wood'
        ) {
          this.glowCocoon.falling = true;
          this.glowCocoon.vy = 0;
        }
      }
      if (this.glowCocoon.falling) {
        const dtSec = Math.min(0.1, dtMs / 1000);
        this.glowCocoon.vy = Math.max(-10, (this.glowCocoon.vy ?? 0) - GRAVITY * 0.55 * dtSec);
        this.glowCocoon.y += this.glowCocoon.vy * dtSec;
        const gy = this.findFloorBelow(this.glowCocoon.x, this.glowCocoon.z, this.glowCocoon.y + 0.5);
        if (this.glowCocoon.y <= gy) {
          this.glowCocoon.y = gy;
          this.glowCocoon.vy = 0;
          this.glowCocoon.falling = false;
          this.glowCocoon.onGround = true;
        }
      }
    }

    // Fast-forward night (18×) when ALL connected players are sleeping in dusk/night!
    const connected = Array.from(this.players.values()).filter((p) => p.connected && !p.frozen);
    const allSleeping = connected.length > 0 && connected.every((p) => Boolean(p.sleeping));
    const speedMult =
      allSleeping && this.dayTime >= DAY_PHASE_DUSK_START && this.dayTime < 0.96 ? 18 : 1;
    const prev = this.dayTime;
    const rawNext = prev + (dtMs * speedMult) / DAY_NIGHT_CYCLE_MS;
    const next = rawNext % 1;
    this.dayTime = next;

    // Dusk transition (including single-tick wrap-around)
    const crossedDusk =
      (prev < DAY_PHASE_DUSK_START && rawNext >= DAY_PHASE_DUSK_START) ||
      (rawNext >= 1 && next >= DAY_PHASE_DUSK_START);
    // Dawn transition (including single-tick wrap-around)
    const crossedDawn =
      (prev < DAY_PHASE_DAWN_START && rawNext >= DAY_PHASE_DAWN_START) ||
      (rawNext >= 1 && next >= DAY_PHASE_DAWN_START);

    if (prev < DAY_PHASE_DUSK_START && crossedDusk) {
      this.onDuskEntered();
    }
    // Night transition & periodic mushroom sprouts
    if (next >= DAY_PHASE_NIGHT_START && next < DAY_PHASE_DAWN_START) {
      this.glowMushroomSpawnTimerMs += dtMs * speedMult;
      if (this.glowMushroomSpawnTimerMs >= 15000) {
        this.glowMushroomSpawnTimerMs = 0;
        this.spawnWildGlowMushroom();
      }
    }
    if (crossedDawn) {
      this.onDawnEntered();
    }
    if (prev >= DAY_PHASE_DUSK_START && rawNext >= 1 && next >= DAY_PHASE_DUSK_START) {
      this.onDuskEntered();
    }

    // Update big knitted spider night balloon
    if (this.nightBalloon) {
      const nb = this.nightBalloon;
      if (nb.phase === 'knitting') {
        nb.progress = Math.min(1, nb.progress + (dtMs * speedMult) / 14000);
        if (nb.progress >= 1) {
          nb.phase = 'floating';
          nb.progress = 0;
        }
      } else if (nb.phase === 'floating') {
        const groundY = this.findSurfaceY(nb.x, nb.z);
        const targetY = Math.min(WORLD_HEIGHT - 2.2, groundY + 5.6);
        nb.y += (targetY - nb.y) * Math.min(1, (dtMs * speedMult) / 2500);
      } else if (nb.phase === 'departing') {
        nb.progress = Math.min(1, nb.progress + (dtMs * speedMult) / 10000);
        nb.y += (dtMs * speedMult) * 0.0012;
        if (nb.progress >= 1 || nb.y > WORLD_HEIGHT + 6) {
          this.nightBalloon = null;
        }
      }
    }
  }

  private adoptWorldSpider(player: PlayerState, ws: WorldSpider, flower: ItemType): void {
    if (this.getPersonalSpiderCount(player.id) >= MAX_PERSONAL_SPIDERS_PER_PLAYER) {
      this.pendingEvents.push({
        type: 'rejected',
        playerId: player.id,
        action: 'feedSpider',
        reason: 'already_has_spider',
      });
      return;
    }
    if (player.lure) return;
    if ((ws.grumpyUntilDay ?? 0) > this.dayCount) {
      this.showWorldSpiderWantedFlower(player, ws);
      return;
    }
    const wantedColor = ws.spiderColor ?? 'purple';
    const neededFlower = SPIDER_COLOR_FLOWER[wantedColor];
    if (flower !== neededFlower || (player.inventory[neededFlower] ?? 0) <= 0) {
      this.showWorldSpiderWantedFlower(player, ws);
      return;
    }
    this.addInventory(player, neededFlower, -1);
    player.moveTarget = null;
    player.moving = false;
    player.sleeping = false;
    player.yaw = Math.atan2(ws.x - player.x, ws.z - player.z);
    ws.wanderTarget = null;
    ws.wanderPauseMs = SPIDER_LURE_DURATION_MS + 500;
    ws.yaw = Math.atan2(player.x - ws.x, player.z - ws.z);
    player.lure = {
      spiderId: ws.id,
      flower: neededFlower,
      flowerColor: wantedColor,
      stage: 'approach',
      stageMs: 0,
      totalMs: 0,
    };
  }

  private updatePlayerLure(player: PlayerState, dtMs: number, dtSec: number): void {
    const lure = player.lure;
    if (!lure) return;
    const ws = this.worldSpiders.get(lure.spiderId);
    if (!ws || this.getPersonalSpiderCount(player.id) >= MAX_PERSONAL_SPIDERS_PER_PLAYER) {
      player.lure = null;
      return;
    }
    lure.totalMs += dtMs;
    lure.stageMs += dtMs;
    player.yaw = Math.atan2(ws.x - player.x, ws.z - player.z);
    ws.yaw = Math.atan2(player.x - ws.x, player.z - ws.z);
    ws.wanderTarget = null;
    ws.wanderPauseMs = 1500;

    if (lure.totalMs < 900) {
      lure.stage = 'approach';
      const dist = Math.hypot(player.x - ws.x, player.z - ws.z);
      if (dist > 0.95) {
        this.stepSpiderTowards(ws, player.x, player.z, 1.4, dtSec);
      }
    } else if (lure.totalMs < 1500) {
      lure.stage = 'sniff';
    } else if (lure.totalMs < 1900) {
      lure.stage = 'eat';
    } else if (lure.totalMs < SPIDER_LURE_DURATION_MS) {
      lure.stage = 'joy';
    } else {
      // Complete adoption warmly!
      player.lure = null;
      this.worldSpiders.delete(ws.id);
      const role = ws.role ?? 'trampoline';
      const ps: PersonalSpider = {
        id: ws.id,
        ownerId: player.id,
        x: ws.x,
        y: ws.y,
        z: ws.z,
        yaw: Math.atan2(player.x - ws.x, player.z - ws.z),
        color: ws.color ?? SPIDER_COLOR_HEX[lure.flowerColor],
        spiderColor: lure.flowerColor,
        role,
        hat: ws.hat ?? SPIDER_ROLE_HATS[role],
        locomotion: 'walk',
        rappelAnchor: null,
        happyTimerMs: 2400,
        level: 0,
        xp: 0,
        mode: 'follow',
        workState: 'idle',
        petCount: 0,
        idleSinceMs: this.simTimeMs,
        bouquetStage: null,
        loopWork: false,
      };
      this.personalSpiders.set(ps.id, ps);
      player.personalSpiderId = ps.id;
      this.pendingEvents.push({
        type: 'spiderAdopted',
        playerId: player.id,
        spiderId: ps.id,
        flowerColor: lure.flowerColor,
      });
    }
  }

  /** Deterministically regrows a picked flower of the exact same color elsewhere on a sunny grass spot. */
  private regrowFlowerElsewhere(flowerBlock: BlockType, avoidX: number, avoidZ: number): void {
    let seed = (this.tickCount * 2654435761 + avoidX * 73856093 + avoidZ * 19349663) >>> 0;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let attempt = 0; attempt < 48; attempt++) {
      const rx = 4 + Math.floor(rand() * (this.worldWidthX - 8));
      const rz = 4 + Math.floor(rand() * (this.worldWidthZ - 8));
      if (Math.hypot(rx - avoidX, rz - avoidZ) < 5) continue;
      const gy = this.findSurfaceY(rx, rz);
      if (gy < 2 || gy + 1 >= WORLD_HEIGHT) continue;
      if (this.getBlock(rx, gy - 1, rz) !== 'grass') continue;
      if (this.getBlock(rx, gy, rz) !== 'air') continue;
      const nearWater =
        isWaterBlock(this.getBlock(rx + 1, gy - 1, rz)) ||
        isWaterBlock(this.getBlock(rx - 1, gy - 1, rz)) ||
        isWaterBlock(this.getBlock(rx, gy - 1, rz + 1)) ||
        isWaterBlock(this.getBlock(rx, gy - 1, rz - 1));
      if (nearWater) continue;
      this.setBlock(rx, gy, rz, flowerBlock);
      return;
    }
  }

  /**
   * Unified grounded spider movement with vertical wall climbing UP and silk-thread rappelling DOWN.
   * Spiders NEVER jump or teleport vertically across cliffs or drops!
   */
  private stepSpiderTowards(
    spider: SpiderBase,
    targetX: number,
    targetZ: number,
    speed: number,
    dtSec: number
  ): { arrived: boolean; blocked: boolean } {
    // Active vertical wall climb UP
    if (spider.locomotion === 'climb_up' && spider.climbTargetY !== undefined && spider.climbTargetXZ) {
      spider.y = Math.min(spider.climbTargetY, spider.y + SPIDER_CLIMB_SPEED * dtSec);
      if (spider.y >= spider.climbTargetY - 0.01) {
        spider.x = spider.climbTargetXZ.x;
        spider.z = spider.climbTargetXZ.z;
        spider.y = spider.climbTargetY;
        spider.locomotion = 'walk';
        spider.climbTargetY = undefined;
        spider.climbTargetXZ = null;
      }
      return { arrived: false, blocked: false };
    }

    // Active vertical silk-thread rappel DOWN
    if (spider.locomotion === 'rappel_down' && spider.rappelAnchor) {
      const targetY = this.findFloorBelow(spider.x, spider.z, spider.y - 0.05, true);
      spider.y = Math.max(targetY, spider.y - SPIDER_RAPPEL_SPEED * dtSec);
      if (spider.y <= targetY + 0.01) {
        spider.y = targetY;
        spider.locomotion = 'walk';
        spider.rappelAnchor = null;
      }
      return { arrived: false, blocked: false };
    }

    const dx = targetX - spider.x;
    const dz = targetZ - spider.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= 0.25) {
      spider.locomotion = 'walk';
      return { arrived: true, blocked: false };
    }

    const step = Math.min(dist, speed * dtSec);
    const nx = Math.max(1.2, Math.min(this.worldWidthX - 1.2, spider.x + (dx / dist) * step));
    const nz = Math.max(1.2, Math.min(this.worldWidthZ - 1.2, spider.z + (dz / dist) * step));
    const ix = Math.floor(nx);
    const iz = Math.floor(nz);
    const sx = Math.floor(spider.x);
    const sz = Math.floor(spider.z);
    const curY = Math.max(1, Math.floor(spider.y + 0.01));

    const atCur = this.getBlock(ix, curY, iz);
    const atSpider = this.getBlock(sx, curY, sz);
    const belowSpider = curY > 0 ? this.getBlock(sx, curY - 1, sz) : 'stone';
    const onCloud = belowSpider === 'cloud' || atSpider === 'cloud';
    const inCanopyOrOnTrunk =
      belowSpider === 'leaves' ||
      atSpider === 'leaves' ||
      belowSpider === 'tree_trunk' ||
      belowSpider === 'wood';

    spider.yaw = Math.atan2(dx, dz);

    // Case A: Cloud ahead — spiders may walk freely ON clouds once up there, NEVER climb up onto clouds!
    if (atCur === 'cloud') {
      if (!onCloud) {
        return { arrived: false, blocked: true };
      }
      if (curY + 1 < WORLD_HEIGHT && !isSolidBlock(this.getBlock(ix, curY + 1, iz))) {
        spider.locomotion = 'walk';
        spider.rappelAnchor = null;
        spider.x = nx;
        spider.z = nz;
        spider.y = curY + 1;
        return { arrived: Math.hypot(targetX - spider.x, targetZ - spider.z) <= 0.25, blocked: false };
      }
      return { arrived: false, blocked: true };
    }

    // Case B: Solid climbable non-cloud wall ahead (stone, dirt, grass, wood trunk, etc.)
    if (this.isSpiderClimbableWall(atCur)) {
      let topY = curY;
      while (topY < WORLD_HEIGHT && this.isSpiderClimbableWall(this.getBlock(ix, topY, iz))) {
        topY++;
      }
      if (topY >= WORLD_HEIGHT || isSolidBlock(this.getBlock(ix, topY, iz))) {
        return { arrived: false, blocked: true };
      }
      if (
        isWaterBlock(this.getBlock(ix, topY, iz)) ||
        isWaterBlock(this.getBlock(ix, topY - 1, iz))
      ) {
        return { arrived: false, blocked: true };
      }
      // Require an unobstructed vertical climb shaft along the spider's side of the wall
      for (let y = curY; y < topY; y++) {
        if (isSolidBlock(this.getBlock(sx, y, sz))) {
          return { arrived: false, blocked: true };
        }
      }
      // Snap yaw perpendicularly INTO the wall face so head points straight UP and belly lies flat against the wall
      const cxDelta = ix - sx;
      const czDelta = iz - sz;
      if (cxDelta !== 0 && czDelta === 0) {
        spider.yaw = cxDelta > 0 ? Math.PI / 2 : -Math.PI / 2;
      } else if (czDelta !== 0 && cxDelta === 0) {
        spider.yaw = czDelta > 0 ? 0 : Math.PI;
      } else if (Math.abs(dx) >= Math.abs(dz)) {
        spider.yaw = dx >= 0 ? Math.PI / 2 : -Math.PI / 2;
      } else {
        spider.yaw = dz >= 0 ? 0 : Math.PI;
      }
      spider.locomotion = 'climb_up';
      spider.climbTargetY = topY;
      spider.climbTargetXZ = { x: nx, z: nz };
      return { arrived: false, blocked: false };
    }

    // Case C: Non-solid ahead (air, leaves, flowers, etc.) — free movement inside non-wood tree canopy!
    if (atCur === 'leaves' && inCanopyOrOnTrunk) {
      spider.locomotion = 'walk';
      spider.rappelAnchor = null;
      spider.x = nx;
      spider.z = nz;
      spider.y = curY;
      return { arrived: Math.hypot(targetX - spider.x, targetZ - spider.z) <= 0.25, blocked: false };
    }

    // Strictly scan downward from current level (never teleport upward onto clouds/overhangs/canopies!)
    const nextFloor = this.findFloorBelow(nx, nz, curY - 1, inCanopyOrOnTrunk);

    if (
      isWaterBlock(this.getBlock(ix, nextFloor, iz)) ||
      isWaterBlock(this.getBlock(ix, nextFloor - 1, iz))
    ) {
      return { arrived: false, blocked: true };
    }

    if (nextFloor < spider.y - 0.15) {
      // Attach silk thread at the upper ledge and rappel straight down!
      spider.locomotion = 'rappel_down';
      spider.rappelAnchor = { x: nx, y: spider.y + 0.15, z: nz };
      spider.x = nx;
      spider.z = nz;
      return { arrived: false, blocked: false };
    }

    spider.locomotion = 'walk';
    spider.rappelAnchor = null;
    spider.x = nx;
    spider.z = nz;
    spider.y = nextFloor;
    return { arrived: Math.hypot(targetX - spider.x, targetZ - spider.z) <= 0.25, blocked: false };
  }

  private updatePersonalSpider(spider: PersonalSpider, dtMs: number, dtSec: number): void {
    if (spider.happyTimerMs > 0) {
      spider.happyTimerMs = Math.max(0, spider.happyTimerMs - dtMs);
    }
    const owner = this.players.get(spider.ownerId);
    if (!owner) return;

    const workState = spider.workState ?? 'idle';
    const role = spider.role ?? 'trampoline';
    const spec = SPIDER_WORK_SPECS[role];

    // Loving briefing pause before walking off to craft
    if (workState === 'briefing') {
      spider.tethered = false;
      spider.locomotion = 'walk';
      spider.yaw = Math.atan2(owner.x - spider.x, owner.z - spider.z);
      spider.briefTimerMs = Math.max(0, (spider.briefTimerMs ?? SPIDER_BRIEF_DURATION_MS) - dtMs);
      if (spider.briefTimerMs <= 0) {
        spider.workState = 'going_to_work';
      }
      return;
    }

    // Visible crafting state machine: walk/climb/rappel to material (or chase live firefly!) -> work -> deliver happily!
    if (workState === 'going_to_work' && spider.workTarget && !owner.ridingBalloonId) {
      spider.tethered = false;
      if (role === 'firefly_lamp' && spider.targetFireflyId) {
        const ff = this.fireflies.get(spider.targetFireflyId);
        if (ff) {
          spider.workTarget = { x: ff.x, y: ff.y, z: ff.z };
        }
      }
      const dist = Math.hypot(spider.workTarget.x - spider.x, spider.workTarget.z - spider.z);
      const catchRadius = role === 'firefly_lamp' ? 0.9 : 0.65;
      if (dist <= catchRadius && spider.locomotion !== 'climb_up' && spider.locomotion !== 'rappel_down') {
        if (role === 'firefly_lamp' && spider.targetFireflyId) {
          const ff = this.fireflies.get(spider.targetFireflyId);
          if (ff) ff.caughtBySpiderId = spider.id;
        }
        spider.workState = 'working';
        spider.workProgress = 0;
        spider.happyTimerMs = 400;
        spider.locomotion = 'walk';
      } else {
        this.stepSpiderTowards(spider, spider.workTarget.x, spider.workTarget.z, 3.2, dtSec);
      }
      return;
    }

    if (workState === 'working' && spider.workTarget) {
      spider.tethered = false;
      spider.locomotion = 'walk';
      const nextProgress = Math.min(1, (spider.workProgress ?? 0) + dtMs / spec.durationMs);
      spider.workProgress = nextProgress;
      spider.y = this.getSpiderSupportY(spider.x, spider.y, spider.z);

      // Woodcutter spider: chop trunk (0..0.64), pause respectfully (0.64..0.82), then gently plant a sapling (0.82..1.0)!
      if (role === 'woodcutter' && spider.chopBase) {
        const cb = spider.chopBase;
        spider.yaw = Math.atan2(cb.x + 0.5 - spider.x, cb.z + 0.5 - spider.z);
        if (nextProgress < 0.64) {
          spider.plantingPhase = null;
          const init = cb.initialCount ?? Math.max(1, cb.remaining);
          const targetRemaining = Math.max(0, Math.ceil((1 - nextProgress / 0.64) * init));
          if (cb.remaining > targetRemaining) {
            const topY = cb.y + cb.remaining - 1;
            if (this.getBlock(cb.x, topY, cb.z) === 'tree_trunk') {
              this.setBlock(cb.x, topY, cb.z, 'air');
              this.scheduleUnsupportedLeaves(cb.x, topY, cb.z);
            }
            cb.remaining--;
          }
        } else if (nextProgress < 0.82) {
          // Ensure trunk is fully felled before pausing
          while (cb.remaining > 0) {
            const topY = cb.y + cb.remaining - 1;
            if (this.getBlock(cb.x, topY, cb.z) === 'tree_trunk') {
              this.setBlock(cb.x, topY, cb.z, 'air');
              this.scheduleUnsupportedLeaves(cb.x, topY, cb.z);
            }
            cb.remaining--;
          }
          spider.plantingPhase = 'pause';
        } else {
          while (cb.remaining > 0) {
            const topY = cb.y + cb.remaining - 1;
            if (this.getBlock(cb.x, topY, cb.z) === 'tree_trunk') {
              this.setBlock(cb.x, topY, cb.z, 'air');
              this.scheduleUnsupportedLeaves(cb.x, topY, cb.z);
            }
            cb.remaining--;
          }
          spider.plantingPhase = 'plant';
          if (!cb.planted) {
            cb.planted = true;
            const ground = cb.y > 0 ? this.getBlock(cb.x, cb.y - 1, cb.z) : 'air';
            if ((ground === 'grass' || ground === 'dirt') && this.getBlock(cb.x, cb.y, cb.z) === 'air') {
              this.setBlock(cb.x, cb.y, cb.z, 'sapling');
              this.pendingEvents.push({
                type: 'spiderPlantedSapling',
                spiderId: spider.id,
                x: cb.x,
                y: cb.y,
                z: cb.z,
              });
            }
          }
        }
      } else {
        spider.plantingPhase = null;
        spider.yaw = (spider.yaw + dtSec * 3.8) % (Math.PI * 2);
      }

      if (nextProgress >= 1) {
        if (role === 'firefly_lamp' && spider.targetFireflyId) {
          this.fireflies.delete(spider.targetFireflyId);
          spider.targetFireflyId = null;
        }
        spider.plantingPhase = null;
        spider.workState = 'delivering';
        spider.carryingItem = spec.outputItem;
        spider.happyTimerMs = 1000;
      }
      return;
    }

    // Autonomous 4-flower bouquet & water-vase surprise gift for loved idle pet spiders!
    if (workState === 'bouquet_gathering') {
      spider.tethered = false;
      const stage = spider.bouquetStage ?? 'flower_red';
      if (stage === 'deliver') {
        const dist = Math.hypot(owner.x - spider.x, owner.z - spider.z);
        if (
          (dist <= 1.25 && spider.locomotion !== 'climb_up' && spider.locomotion !== 'rappel_down') ||
          owner.ridingBalloonId
        ) {
          this.addInventory(owner, 'flower_vase', 1);
          spider.workState = 'idle';
          spider.bouquetStage = null;
          spider.workTarget = null;
          spider.carryingItem = null;
          spider.idleSinceMs = this.simTimeMs;
          spider.happyTimerMs = 2400;
          this.pendingEvents.push({
            type: 'spiderWorkDone',
            playerId: owner.id,
            spiderId: spider.id,
            item: 'flower_vase',
            count: 1,
          });
        } else {
          this.stepSpiderTowards(spider, owner.x, owner.z, 4.2, dtSec);
        }
        return;
      }
      if (!spider.workTarget) {
        const blocks: BlockType[] =
          stage === 'vase' ? ['water', 'stone'] : [stage];
        spider.workTarget = this.findNearbyMaterialSpot(spider.x, spider.z, blocks);
      }
      const dist = Math.hypot(spider.workTarget.x - spider.x, spider.workTarget.z - spider.z);
      if (dist <= 0.75 && spider.locomotion !== 'climb_up' && spider.locomotion !== 'rappel_down') {
        spider.workTarget = null;
        spider.happyTimerMs = 500;
        const order: NonNullable<PersonalSpider['bouquetStage']>[] = [
          'flower_red',
          'flower_yellow',
          'flower_blue',
          'flower_purple',
          'vase',
          'deliver',
        ];
        const nextStage = order[order.indexOf(stage) + 1] ?? 'deliver';
        spider.bouquetStage = nextStage;
        spider.carryingItem = nextStage === 'deliver' ? 'flower_vase' : stage === 'vase' ? 'flower_vase' : stage;
      } else {
        this.stepSpiderTowards(spider, spider.workTarget.x, spider.workTarget.z, 2.9, dtSec);
      }
      return;
    }

    if (workState === 'delivering') {
      const dist = Math.hypot(owner.x - spider.x, owner.z - spider.z);
      if (
        (dist <= 1.25 && spider.locomotion !== 'climb_up' && spider.locomotion !== 'rappel_down') ||
        owner.ridingBalloonId
      ) {
        this.addInventory(owner, spec.outputItem, spec.outputCount);
        owner.yaw = Math.atan2(spider.x - owner.x, spider.z - owner.z);
        spider.yaw = Math.atan2(owner.x - spider.x, owner.z - spider.z);
        spider.workState = 'idle';
        spider.workTarget = null;
        spider.workProgress = 0;
        spider.carryingItem = null;
        spider.chopBase = null;
        spider.locomotion = 'walk';
        spider.rappelAnchor = null;
        spider.idleSinceMs = this.simTimeMs;
        spider.loopCooldownMs = spider.loopWork ? SPIDER_LOOP_COOLDOWN_MS : 0;
        spider.happyTimerMs = 1800;
        this.pendingEvents.push({
          type: 'spiderWorkDone',
          playerId: owner.id,
          spiderId: spider.id,
          item: spec.outputItem,
          count: spec.outputCount,
        });
      } else {
        this.stepSpiderTowards(spider, owner.x, owner.z, 4.6, dtSec);
      }
      return;
    }

    // Looped task auto-restart after short happy pause
    if (spider.loopWork && (spider.loopCooldownMs ?? 0) > 0 && !owner.ridingBalloonId) {
      spider.loopCooldownMs = Math.max(0, (spider.loopCooldownMs ?? 0) - dtMs);
      if (spider.loopCooldownMs <= 0) {
        this.startSpiderWork(owner, spider);
        return;
      }
    }

    const mode = spider.mode ?? 'follow';
    if (mode === 'stay') {
      spider.tethered = false;
      spider.locomotion = 'walk';
      spider.y = this.getSpiderSupportY(spider.x, spider.y, spider.z);
      return;
    }

    // Start autonomous 4-flower bouquet surprise if petted & idle for a while!
    if (
      !spider.loopWork &&
      !owner.ridingBalloonId &&
      (spider.petCount ?? 0) >= 1 &&
      this.simTimeMs - (spider.idleSinceMs ?? 0) >= BOUQUET_IDLE_DELAY_MS
    ) {
      spider.workState = 'bouquet_gathering';
      spider.bouquetStage = 'flower_red';
      spider.workTarget = this.findNearbyMaterialSpot(spider.x, spider.z, ['flower_red']);
      spider.happyTimerMs = 800;
      return;
    }

    const groundY = this.findFloorBelow(spider.x, spider.z, owner.y - 0.05, true);
    if (owner.ridingBalloonId) {
      // Throw a silk thread up to the flying rider and dangle gently underneath!
      spider.tethered = true;
      spider.locomotion = 'tethered';
      spider.rappelAnchor = null;
      const blendXZ = Math.min(1, dtSec * 4.5);
      const blendY = Math.min(1, dtSec * 5.5);
      spider.x += (owner.x - spider.x) * blendXZ;
      spider.z += (owner.z - spider.z) * blendXZ;
      const targetY = Math.max(groundY + 0.12, owner.y - 1.35);
      spider.y += (targetY - spider.y) * blendY;
      spider.yaw = owner.yaw;
      return;
    }

    spider.tethered = false;
    const targetX = owner.x - Math.sin(owner.yaw) * 1.1 + 0.5;
    const targetZ = owner.z - Math.cos(owner.yaw) * 1.1;
    const dist = Math.hypot(targetX - spider.x, targetZ - spider.z);
    if (dist > 0.6 || spider.locomotion === 'climb_up' || spider.locomotion === 'rappel_down') {
      this.stepSpiderTowards(spider, targetX, targetZ, Math.min(3.8, Math.max(SPIDER_WALK_SPEED, dist * 2.2)), dtSec);
    }
  }

  private updateWorldSpider(spider: WorldSpider, dtMs: number, dtSec: number): void {
    // During Night Mode, participating daytime spiders gather to knit and hang in cocoons on the big night balloon!
    if (
      this.nightBalloon &&
      (this.nightBalloon.phase === 'knitting' || this.nightBalloon.phase === 'floating')
    ) {
      const nb = this.nightBalloon;
      const idx = nb.spiderIds.indexOf(spider.id);
      if (idx !== -1) {
        const count = Math.max(1, nb.spiderIds.length);
        const angle = (idx / count) * Math.PI * 2;
        if (nb.phase === 'knitting') {
          const rx = nb.x + Math.cos(angle) * 1.45;
          const rz = nb.z + Math.sin(angle) * 1.45;
          const dist = Math.hypot(rx - spider.x, rz - spider.z);
          if (dist > 0.35) {
            this.stepSpiderTowards(spider, rx, rz, 2.2, dtSec);
          } else {
            spider.x += (rx - spider.x) * Math.min(1, dtSec * 8);
            spider.z += (rz - spider.z) * Math.min(1, dtSec * 8);
            spider.y = this.getSpiderSupportY(spider.x, spider.y, spider.z);
            spider.yaw = Math.atan2(nb.x - spider.x, nb.z - spider.z);
            spider.locomotion = 'walk';
            spider.rappelAnchor = null;
          }
        } else {
          // Floating in cozy real silk cocoons suspended cleanly BELOW the big knitted balloon!
          const cx = nb.x + Math.cos(angle) * 1.1;
          const cz = nb.z + Math.sin(angle) * 1.1;
          const cy = nb.y - 2.65;
          spider.x += (cx - spider.x) * Math.min(1, dtSec * 6);
          spider.y += (cy - spider.y) * Math.min(1, dtSec * 6);
          spider.z += (cz - spider.z) * Math.min(1, dtSec * 6);
          spider.yaw = angle + Math.PI;
          spider.locomotion = 'walk';
          spider.rappelAnchor = null;
        }
        return;
      }
    }

    // Finish active vertical climb or silk rappel even during pauses
    if (spider.locomotion === 'climb_up' || spider.locomotion === 'rappel_down') {
      this.stepSpiderTowards(spider, spider.wanderTarget?.x ?? spider.x, spider.wanderTarget?.z ?? spider.z, 1.6, dtSec);
      return;
    }

    // Free-roaming gentle wandering around home area
    if ((spider.wanderPauseMs ?? 0) > 0) {
      spider.wanderPauseMs = Math.max(0, (spider.wanderPauseMs ?? 0) - dtMs);
      spider.y = this.getSpiderSupportY(spider.x, spider.y, spider.z);
      return;
    }

    if (!spider.wanderTarget) {
      const seedAngle = (this.tickCount * 0.6180339 + spider.homeX * 1.7 + spider.homeZ * 2.3) % (Math.PI * 2);
      const dist = 2.2 + ((Math.floor(this.simTimeMs / 137) + Math.floor(spider.homeX * 3)) % 5);
      const tx = Math.max(2, Math.min(this.worldWidthX - 2, spider.homeX + Math.cos(seedAngle) * dist));
      const tz = Math.max(2, Math.min(this.worldWidthZ - 2, spider.homeZ + Math.sin(seedAngle) * dist));
      const ty = this.findFloorBelow(tx, tz, spider.y + 2, false);
      if (!isWaterBlock(this.getBlock(Math.floor(tx), ty, Math.floor(tz)))) {
        spider.wanderTarget = { x: tx, z: tz };
      } else {
        spider.wanderPauseMs = 1200;
      }
      return;
    }

    const res = this.stepSpiderTowards(spider, spider.wanderTarget.x, spider.wanderTarget.z, 1.6, dtSec);
    if (res.arrived || res.blocked) {
      spider.wanderTarget = null;
      spider.wanderPauseMs = res.blocked ? 1000 : 1500 + ((this.tickCount * 173) % 2000);
    }
  }

  private updateBoomerang(b: BoomerangProjectile, dtSec: number): void {
    b.progress += dtSec / 1.5;
    b.spin += dtSec * 22;
    const owner = this.players.get(b.ownerId);
    const endX = owner ? owner.x : b.startX;
    const endY = owner ? owner.y + 0.85 : b.startY;
    const endZ = owner ? owner.z : b.startZ;

    const p = Math.min(1, b.progress);
    // Smooth returning curve with gentle sideways arc
    const baseX = b.startX + (endX - b.startX) * p;
    const baseY = b.startY + (endY - b.startY) * p;
    const baseZ = b.startZ + (endZ - b.startZ) * p;
    const reach = Math.sin(p * Math.PI) * 9.5;
    const side = Math.sin(p * Math.PI * 2) * 0.85;
    const horizLen = Math.hypot(b.dirX, b.dirZ) || 1;
    const perpX = -b.dirZ / horizLen;
    const perpZ = b.dirX / horizLen;

    b.x = baseX + b.dirX * reach + perpX * side;
    b.y = Math.max(1.0, baseY + b.dirY * reach);
    b.z = baseZ + b.dirZ * reach + perpZ * side;

    // Pop the big knitted night balloon if hit by a boomerang -> wakes spiders grumpy for next day!
    if (
      this.nightBalloon &&
      (this.nightBalloon.phase === 'knitting' || this.nightBalloon.phase === 'floating')
    ) {
      const nb = this.nightBalloon;
      if (Math.hypot(nb.x - b.x, nb.y - b.y, nb.z - b.z) < 2.2) {
        this.pendingEvents.push({
          type: 'balloonPopped',
          playerId: b.ownerId,
          balloonId: nb.id,
          x: nb.x,
          y: nb.y,
          z: nb.z,
          color: nb.color,
        });
        for (const sid of nb.spiderIds) {
          const ws = this.worldSpiders.get(sid);
          if (ws) {
            ws.grumpyUntilDay = this.dayCount + 2; // Grumpy through the rest of tonight & tomorrow!
            ws.locomotion = 'rappel_down';
            ws.rappelAnchor = { x: ws.x, y: Math.max(ws.y, nb.y), z: ws.z };
          }
        }
        this.nightBalloon = null;
        this.boomerangs.delete(b.id);
        return;
      }
    }

    // Pop any balloon hit along the flight path (safely dismounts any rider!)
    for (const [bid, balloon] of Array.from(this.balloons.entries())) {
      const dist = Math.hypot(balloon.x - b.x, balloon.y - b.y, balloon.z - b.z);
      if (dist < 1.35) {
        if (balloon.riderId) {
          const rider = this.players.get(balloon.riderId);
          if (rider) {
            rider.ridingBalloonId = null;
            rider.vy = 0;
          }
        }
        this.balloons.delete(bid);
        this.pendingEvents.push({
          type: 'balloonPopped',
          playerId: b.ownerId,
          balloonId: bid,
          x: balloon.x,
          y: balloon.y,
          z: balloon.z,
          color: balloon.color,
        });
      }
    }

    if (b.progress >= 1) {
      this.boomerangs.delete(b.id);
    }
  }

  private updateBalloon(balloon: Balloon, dtSec: number): void {
    const spec = BALLOON_SPECS[balloon.kind];
    if (balloon.riderId && !balloon.active) {
      // Hover smoothly where piloted
      return;
    }
    const targetY = balloon.active
      ? Math.min(WORLD_HEIGHT - 1.5, balloon.anchorY + spec.maxHeightOffset)
      : balloon.anchorY + 1.2;

    if (balloon.y < targetY) {
      balloon.y = Math.min(targetY, balloon.y + spec.ascentSpeed * dtSec);
    } else if (balloon.y > targetY) {
      balloon.y = Math.max(targetY, balloon.y - spec.descentSpeed * dtSec);
    }
  }

  getSnapshot(includeChunks: boolean, events: SimEvent[] = []): WorldSnapshot {
    return {
      tick: this.tickCount,
      seed: this.seed,
      chunkSize: CHUNK_SIZE,
      worldChunksX: this.worldChunksX,
      worldChunksZ: this.worldChunksZ,
      worldHeight: WORLD_HEIGHT,
      palette: [...BLOCK_PALETTE],
      chunks: includeChunks ? serializeChunks(this.chunks) : undefined,
      players: Array.from(this.players.values()).map((p) => ({
        ...p,
        look: { ...p.look },
        inventory: { ...p.inventory },
        moveTarget: p.moveTarget ? { ...p.moveTarget } : null,
      })),
      personalSpiders: Array.from(this.personalSpiders.values()).map((s) => ({ ...s })),
      worldSpiders: Array.from(this.worldSpiders.values()).map((s) => ({ ...s })),
      silkBalls: Array.from(this.silkBalls.values()).map((b) => ({ ...b })),
      balloons: Array.from(this.balloons.values()).map((b) => ({ ...b })),
      boomerangs: Array.from(this.boomerangs.values()).map((bm) => ({ ...bm })),
      waterLevels:
        includeChunks || this.waterChangedThisTick ? this.serializeWaterLevels() : undefined,
      fountainStrengths: Object.fromEntries(this.fountainStrengths.entries()),
      blockColors: Object.fromEntries(this.blockColors.entries()),
      blockRotations: Object.fromEntries(this.blockRotations.entries()),
      openDoors: Array.from(this.openDoors),
      nightMode: this.nightMode,
      dayTime: this.dayTime,
      dayCount: this.dayCount,
      nightBalloon: this.nightBalloon ? { ...this.nightBalloon, spiderIds: [...this.nightBalloon.spiderIds] } : null,
      glowCocoon: this.glowCocoon ? { ...this.glowCocoon } : null,
      fireflies: Array.from(this.fireflies.values()).map((f) => ({ ...f })),
      bedtime: this.bedtime ? { ...this.bedtime } : null,
      events,
    };
  }

  consumeWaterChanged(): boolean {
    const changed = this.waterChangedThisTick;
    this.waterChangedThisTick = false;
    return changed;
  }

  exportSave(): SpinnenlandSaveFile {
    return serializeSave({
      seed: this.seed,
      worldChunksX: this.worldChunksX,
      worldChunksZ: this.worldChunksZ,
      chunks: this.chunks,
      players: Array.from(this.players.values()),
      personalSpiders: Array.from(this.personalSpiders.values()),
      worldSpiders: Array.from(this.worldSpiders.values()),
      silkBalls: Array.from(this.silkBalls.values()),
      balloons: Array.from(this.balloons.values()),
      waterLevels: this.serializeWaterLevels(),
      fountainStrengths: Object.fromEntries(this.fountainStrengths.entries()),
      blockColors: Object.fromEntries(this.blockColors.entries()),
      blockRotations: Object.fromEntries(this.blockRotations.entries()),
      openDoors: Array.from(this.openDoors),
      nightMode: this.nightMode,
      dayTime: this.dayTime,
      dayCount: this.dayCount,
      nightBalloon: this.nightBalloon ? { ...this.nightBalloon, spiderIds: [...this.nightBalloon.spiderIds] } : null,
      glowCocoon: this.glowCocoon ? { ...this.glowCocoon } : null,
    });
  }

  loadSave(saveData: string | SpinnenlandSaveFile): void {
    const loaded = deserializeSave(saveData);
    this.seed = loaded.seed;
    this.nightMode = loaded.nightMode ?? true;
    this.dayTime = loaded.dayTime ?? 0.15;
    this.dayCount = loaded.dayCount ?? 1;
    this.nightBalloon = loaded.nightBalloon ?? null;
    this.glowCocoon = loaded.glowCocoon ?? null;
    this.worldChunksX = loaded.worldChunksX;
    this.worldChunksZ = loaded.worldChunksZ;
    this.worldWidthX = loaded.worldChunksX * CHUNK_SIZE;
    this.worldWidthZ = loaded.worldChunksZ * CHUNK_SIZE;
    this.chunks = loaded.chunks;
    // Ensure any missing chunks inside the loaded world grid fill cleanly with grassy terrain
    for (let cz = 0; cz < this.worldChunksZ; cz++) {
      for (let cx = 0; cx < this.worldChunksX; cx++) {
        const key = chunkIndex(cx, cz);
        if (!this.chunks.has(key)) {
          const blocks = new Uint8Array(CHUNK_SIZE * WORLD_HEIGHT * CHUNK_SIZE);
          for (let y = 0; y <= 5; y++) {
            const bId =
              y <= 1 ? BLOCK_TO_ID.stone : y <= 4 ? BLOCK_TO_ID.dirt : BLOCK_TO_ID.grass;
            for (let lz = 0; lz < CHUNK_SIZE; lz++) {
              for (let lx = 0; lx < CHUNK_SIZE; lx++) {
                blocks[voxelIndex(lx, y, lz)] = bId;
              }
            }
          }
          this.chunks.set(key, { cx, cz, blocks });
        }
      }
    }
    this.openDoors.clear();
    if (loaded.openDoors) {
      for (const k of loaded.openDoors) this.openDoors.add(k);
    }
    this.blockColors.clear();
    if (loaded.blockColors) {
      for (const [k, v] of Object.entries(loaded.blockColors)) {
        if (typeof v === 'string' && v.startsWith('#')) {
          this.blockColors.set(k, v);
        }
      }
    }
    this.blockRotations.clear();
    if (loaded.blockRotations) {
      for (const [k, v] of Object.entries(loaded.blockRotations)) {
        if (v === 0 || v === 1 || v === 2 || v === 3) {
          this.blockRotations.set(k, v);
        }
      }
    }
    this.fountainStrengths.clear();
    if (loaded.fountainStrengths) {
      for (const [k, v] of Object.entries(loaded.fountainStrengths)) {
        if (v === 1 || v === 2 || v === 3) {
          this.fountainStrengths.set(k, v);
        }
      }
    }
    this.players.clear();
    for (const p of loaded.players) this.players.set(p.id, p);
    this.personalSpiders.clear();
    for (const s of loaded.personalSpiders) this.personalSpiders.set(s.id, s);
    this.worldSpiders.clear();
    for (const s of loaded.worldSpiders) this.worldSpiders.set(s.id, s);
    this.silkBalls.clear();
    for (const b of loaded.silkBalls) {
      this.silkBalls.set(b.id, b);
      if (b.seq >= this.nextEntitySeq) this.nextEntitySeq = b.seq + 1;
    }
    this.balloons.clear();
    for (const b of loaded.balloons) this.balloons.set(b.id, b);
    this.waterLevels.clear();
    this.activeFlowCells.clear();
    if (loaded.waterLevels && Object.keys(loaded.waterLevels).length > 0) {
      for (const [k, v] of Object.entries(loaded.waterLevels)) {
        const [xs, ys, zs] = k.split(',');
        const x = Number(xs);
        const y = Number(ys);
        const z = Number(zs);
        if (this.inBounds(x, y, z)) {
          const idx = this.packWaterIdx(x, y, z);
          this.waterLevels.set(idx, v);
          if (this.getBlock(x, y, z) === 'water_flow') {
            this.activeFlowCells.add(idx);
          }
        }
      }
      this.waterDirty = true;
      this.waterChangedThisTick = true;
    } else {
      this.initWaterLevels();
    }
    this.commandQueue = [];
    this.pendingEvents = [];
    this.pendingChunkUpdates = [];
    this.scanSaplingsAndDirt();
    for (const key of this.chunks.keys()) {
      this.dirtyChunks.add(key);
    }
  }
}
