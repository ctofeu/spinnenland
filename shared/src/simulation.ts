import {
  DEFAULT_WORLD_CONFIG,
  mergeWorldConfig,
  type WorldConfig,
} from './config/worldConfig';
import {
  BALLOON_SPECS,
  BLOCK_PALETTE,
  BLOCK_TO_ID,
  CHUNK_SIZE,
  CRAFTING_RECIPES,
  DEFAULT_FOUNTAIN_STRENGTH,
  type FountainStrength,
  INTERACT_RADIUS,
  JUMP_VELOCITY,
  MAX_PERSONAL_SPIDERS_PER_PLAYER,
  MAX_WATER_SOURCES,
  PLACEABLE_BLOCK_ITEMS,
  PLAYER_HEIGHT,
  PLAYER_PALETTE,
  PLAYER_RADIUS,
  PLACE_RADIUS,
  RECIPE_ORDER,
  SPIDER_COLOR_FLOWER,
  SPIDER_COLOR_HEX,
  SPIDER_ROLE_HATS,
  STARTER_INVENTORY,
  WATER_TICK_INTERVAL,
  WORLD_HEIGHT,
  isBlockReplaceable,
  isFlowerBlock,
  isSolidBlock,
  isWaterBlock,
  preservesGrassBelow,
} from './constants';
import { deserializeSave, serializeChunks, serializeSave } from './saveFormat';
import { advanceCloudDrift } from './systems/cloudSystem';
import {
  advanceDayNightCycle,
  clearWildGlowMushrooms,
  spawnNightFireflies as spawnFirefliesForNight,
  spawnWildGlowMushroom as spawnGlowMushroomBlock,
  stepFireflies as updateWorldFireflies,
  updateGlowLights as refreshPlayerGlowLights,
  type DayNightContext,
} from './systems/dayNightSystem';
import {
  regrowFlowerElsewhere as regrowFlowerBlockElsewhere,
  scanSaplingsAndDirt as scanWorldSaplingsAndDirt,
  scheduleUnsupportedLeaves as scheduleDecayingLeaves,
  stepGrassGrowth as advanceGrassGrowth,
  stepLeafDecay as advanceLeafDecay,
  stepSaplingGrowth as advanceSaplingGrowth,
  type FoliageSystemContext,
} from './systems/foliageSystem';
import {
  dismountBalloon as dismountPlayerBalloon,
  triggerAirTrickNow as performAirTrickNow,
  updateBalloon as advanceBalloon,
  updateBoomerang as advanceBoomerang,
  updatePlayerPhysics as advancePlayerPhysics,
  type PlayerPhysicsContext,
} from './systems/playerPhysicsSystem';
import {
  CLEANUP_ALLOWED_BLOCKS,
  adoptWorldSpider as startAdoptWorldSpider,
  ensureAllDaySpiderColorsPresent as repairDaySpiderColors,
  releasePersonalSpiderToWild as releaseSpiderToWild,
  startSpiderWork as beginSpiderWork,
  updatePersonalSpider as advancePersonalSpider,
  updatePlayerLure as advancePlayerLure,
  updateWorldSpider as advanceWorldSpider,
  type SpiderNavState,
  type SpiderSystemContext,
} from './systems/spiderSystem';
import { solveWaterFlow } from './systems/waterSystem';
import type {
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
  SimEvent,
  SpiderColor,
  SpinnenlandSaveFile,
  WorldGenOptions,
  WorldSnapshot,
  WorldSpider,
} from './types';
import { chunkIndex, generateStarterWorld, voxelIndex, type WorldLandmarks } from './worldGen';

interface QueuedCommand {
  playerId: string;
  command: ClientCommand;
}

export function isDualActionTarget(block: BlockType): boolean {
  return (
    block === 'ladder' ||
    block === 'rope' ||
    block === 'water' ||
    block === 'sleeping_bag' ||
    block === 'wood_door' ||
    block === 'flower_vase' ||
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
  waterSourceCount = 0,
  maxRadius = PLACE_RADIUS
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
  if (dist > maxRadius) return { ok: false, reason: 'out_of_range' };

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
  config: WorldConfig = { ...DEFAULT_WORLD_CONFIG };
  worldRevision = 0;
  landmarks: WorldLandmarks;
  tickCount = 0;
  chunks: Map<string, ChunkData>;
  players = new Map<string, PlayerState>();
  personalSpiders = new Map<string, PersonalSpider>();
  worldSpiders = new Map<string, WorldSpider>();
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
  private movePathByPlayer = new Map<string, { x: number; y: number; z: number }[]>();
  private autoOpenedDoorsByPlayer = new Map<string, { x: number; y: number; z: number }[]>();
  private moveOptsByPlayer = new Map<string, { speedScale: number; avoidChasms: boolean; allowChasmDrop?: boolean }>();
  private chasmConfirmByPlayer = new Map<string, { x: number; y: number; z: number; atMs: number; count: number }>();
  private move3dByPlayer = new Map<string, { dx: number; dy: number; dz: number; expiresAtMs: number | null }>();
  private flightVelByPlayer = new Map<string, { vx: number; vy: number; vz: number }>();
  private lastNoFanAlertMs = new Map<string, number>();
  private spiderNavStates = new Map<string, SpiderNavState>();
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
    this.worldRevision++;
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
    player.flowerEmote = null;
    player.vy = 0;
    this.moveDirByPlayer.delete(playerId);
    this.movePathByPlayer.delete(playerId);
    this.autoOpenedDoorsByPlayer.delete(playerId);
    this.moveOptsByPlayer.delete(playerId);
    this.chasmConfirmByPlayer.delete(playerId);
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
        this.movePathByPlayer.delete(id);
        this.autoOpenedDoorsByPlayer.delete(id);
        this.moveOptsByPlayer.delete(id);
        this.chasmConfirmByPlayer.delete(id);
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
      this.countWaterSources(),
      this.config.placeRadius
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
      if (player.flowerEmote) {
        if (player.sleeping || player.ridingBalloonId || player.lure) {
          player.flowerEmote = null;
        } else {
          player.flowerEmote.elapsedMs += dtMs;
          if (player.flowerEmote.elapsedMs >= 1800) {
            player.flowerEmote = null;
          }
        }
      }
      const wasAtEdge = Boolean(player.atChasmEdge);
      this.updatePlayerPhysics(player, dtSec);
      if (!wasAtEdge && player.atChasmEdge) {
        const entry = this.chasmConfirmByPlayer.get(player.id);
        if (entry) entry.atMs = this.simTimeMs;
      }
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
      if (this.cloudDriftTimerMs >= this.config.cloudDriftIntervalMs) {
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

    if (command.type === 'updateWorldConfig') {
      this.config = mergeWorldConfig(this.config, command.patch);
      this.worldRevision++;
      return;
    }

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
        this.setMoveTarget(player, command.x, command.y, command.z, {
          speedScale: command.speedScale,
          avoidChasms: command.avoidChasms,
        });
        return;
      }

      case 'stopMove': {
        player.moveTarget = null;
        player.moving = false;
        this.moveDirByPlayer.delete(playerId);
        this.movePathByPlayer.delete(playerId);
    this.autoOpenedDoorsByPlayer.delete(playerId);
        this.moveOptsByPlayer.delete(playerId);
        this.move3dByPlayer.delete(playerId);
        return;
      }

      case 'move3d': {
        if (Math.abs(command.dx) < 0.01 && Math.abs(command.dy) < 0.01 && Math.abs(command.dz) < 0.01) {
          this.move3dByPlayer.delete(playerId);
          return;
        }
        player.moveTarget = null;
        this.movePathByPlayer.delete(playerId);
    this.autoOpenedDoorsByPlayer.delete(playerId);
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
    this.movePathByPlayer.delete(playerId);
    this.autoOpenedDoorsByPlayer.delete(playerId);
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
    this.movePathByPlayer.delete(playerId);
    this.autoOpenedDoorsByPlayer.delete(playerId);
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
    this.movePathByPlayer.delete(playerId);
    this.autoOpenedDoorsByPlayer.delete(playerId);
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
          player.pendingAirTrick2 = null;
          this.jumpDirByPlayer.set(playerId, { x: dx * 1.15, z: dz * 1.15 });
          return;
        }
        if (player.vy <= 1.8 && player.vy >= -2.4) {
          if (!player.airTrick) {
            this.triggerAirTrickNow(player, command.trick);
          } else if (player.airTrick !== command.trick && !player.airTrick2) {
            player.airTrick2 = command.trick;
            player.airTrickSeq = (player.airTrickSeq ?? 0) + 1;
            player.vy = Math.max(player.vy, 0.75);
            this.pendingEvents.push({ type: 'trickPerformed', playerId, trick: command.trick });
          }
        } else {
          if (!player.pendingAirTrick) {
            player.pendingAirTrick = command.trick;
          } else if (player.pendingAirTrick !== command.trick) {
            player.pendingAirTrick2 = command.trick;
          }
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
        if (dist > this.config.placeRadius + 1) {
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
        if (dist > this.config.mineRadius) {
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
            if (sp.workState !== 'working') {
              sp.workState = 'idle';
              sp.bouquetStage = null;
              sp.carryingItem = null;
              sp.workTarget = null;
              this.spiderNavStates.delete(sp.id);
            }
            const dist = Math.hypot(sp.x - player.x, sp.z - player.z);
            if (dist > 6.5) {
              // Shoot silk thread and zip smoothly to owner!
              sp.tethered = true;
              sp.locomotion = 'tethered';
              sp.rappelAnchor = null;
            }
            this.pendingEvents.push({ type: 'spiderPetted', playerId, spiderId: sp.id });
          }
        }
        return;
      }

      case 'feedSpider': {
        player.flowerEmote = null;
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

      case 'spiderCleanup': {
        const validTargets = command.targets
          .map((t) => ({ x: Math.floor(t.x), y: Math.floor(t.y), z: Math.floor(t.z) }))
          .filter((t) => {
            if (!this.inBounds(t.x, t.y, t.z)) return false;
            return CLEANUP_ALLOWED_BLOCKS.has(this.getBlock(t.x, t.y, t.z));
          });
        if (validTargets.length === 0) return;

        const helpers: WorldSpider[] = [];
        const nb = this.nightBalloon;
        for (const ws of this.worldSpiders.values()) {
          if (ws.nocturnal) continue;
          if ((ws.grumpyUntilDay ?? 0) > this.dayCount) continue;
          if (nb && nb.phase === 'floating' && nb.spiderIds.includes(ws.id)) continue;
          if (Math.hypot(ws.x - player.x, ws.z - player.z) <= 36) {
            helpers.push(ws);
          }
        }
        if (helpers.length === 0) return;
        for (const ws of helpers) {
          ws.cleanupQueue = [];
          ws.cleanupOwnerId = player.id;
          ws.cleanupWorkMs = 0;
          ws.wanderPauseMs = 0;
        }
        validTargets.forEach((tgt, idx) => {
          helpers[idx % helpers.length].cleanupQueue!.push(tgt);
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

      case 'smellFlower': {
        const block = command.flower as BlockType;
        if (!isFlowerBlock(block)) return;
        if ((player.inventory[command.flower] ?? 0) <= 0) return;
        if (player.sleeping || player.ridingBalloonId || player.lure) return;
        const flowerColor: SpiderColor =
          block === 'flower_red'
            ? 'red'
            : block === 'flower_yellow'
              ? 'yellow'
              : block === 'flower_blue'
                ? 'blue'
                : 'purple';
        player.flowerEmote = { flower: command.flower, flowerColor, elapsedMs: 0 };
        return;
      }

      case 'collectBalloon': {
        const balloon = this.balloons.get(command.balloonId);
        if (!balloon) return;
        const dist = Math.hypot(balloon.x - player.x, balloon.z - player.z);
        if (dist > this.config.mineRadius + 1.5) {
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

  private setMoveTarget(
    player: PlayerState,
    x: number,
    y: number,
    z: number,
    opts?: { speedScale?: number; avoidChasms?: boolean }
  ): void {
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
    const wasAtChasmEdge = Boolean(player.atChasmEdge);
    let allowChasmDrop = false;
    if (!opts?.avoidChasms) {
      const isLowerTarget = ty < player.y - 1.1;
      if (isLowerTarget) {
        const prev = this.chasmConfirmByPlayer.get(player.id);
        const sameSpot = Boolean(
          prev &&
            this.simTimeMs - prev.atMs <= 4000 &&
            Math.hypot(tx - prev.x, tz - prev.z) <= 2.5 &&
            Math.abs(ty - prev.y) <= 2.0
        );
        if (wasAtChasmEdge && sameSpot) {
          allowChasmDrop = true;
          this.chasmConfirmByPlayer.delete(player.id);
        } else {
          this.chasmConfirmByPlayer.set(player.id, {
            x: tx,
            y: ty,
            z: tz,
            atMs: this.simTimeMs,
            count: 1,
          });
        }
      } else {
        this.chasmConfirmByPlayer.delete(player.id);
      }
    }
    player.sleeping = false;
    player.lure = null;
    player.moveTarget = { x: tx, y: ty, z: tz };
    player.atChasmEdge = false;
    this.moveDirByPlayer.delete(player.id);
    this.movePathByPlayer.delete(player.id);
    if (allowChasmDrop || (opts && (opts.speedScale !== undefined || opts.avoidChasms !== undefined))) {
      this.moveOptsByPlayer.set(player.id, {
        speedScale: Math.max(0.35, Math.min(1.0, opts?.speedScale ?? 1.0)),
        avoidChasms: Boolean(opts?.avoidChasms),
        allowChasmDrop,
      });
    } else {
      this.moveOptsByPlayer.delete(player.id);
    }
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
    if (block === 'flower_vase') {
      // Clicking a placed flower bouquet calls all nearby happy spiders into a cheerful ring!
      const ix = Math.floor(command.x);
      const iz = Math.floor(command.z);
      const bx = ix + 0.5;
      const bz = iz + 0.5;
      const nb = this.nightBalloon;
      const gathered: WorldSpider[] = [];
      for (const ws of this.worldSpiders.values()) {
        if (ws.nocturnal) continue;
        if ((ws.grumpyUntilDay ?? 0) > this.dayCount) continue;
        if (nb && nb.phase === 'floating' && nb.spiderIds.includes(ws.id)) continue;
        if (Math.hypot(ws.x - bx, ws.z - bz) <= 32) {
          gathered.push(ws);
        }
      }
      gathered.forEach((ws, idx) => {
        const a = (idx / Math.max(1, gathered.length)) * Math.PI * 2;
        const r = 1.85;
        ws.wanderTarget = {
          x: Math.max(1.5, Math.min(this.worldWidthX - 1.5, bx + Math.cos(a) * r)),
          z: Math.max(1.5, Math.min(this.worldWidthZ - 1.5, bz + Math.sin(a) * r)),
        };
        ws.wanderPauseMs = 0;
        this.pendingEvents.push({
          type: 'spiderPetted',
          playerId: player.id,
          spiderId: ws.id,
        });
      });
      return;
    }
    if (block === 'wood_door') {
      const ix = Math.floor(command.x);
      const iy = Math.floor(command.y);
      const iz = Math.floor(command.z);
      const nowOpen = !this.openDoors.has(`${ix},${iy},${iz}`);
      this.setDoorOpenState(player.id, ix, iy, iz, nowOpen);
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
    dismountPlayerBalloon(this.createPlayerPhysicsContext(), player);
  }

  private addInventory(player: PlayerState, item: ItemType, delta: number): void {
    const next = Math.max(0, (player.inventory[item] ?? 0) + delta);
    player.inventory[item] = next;
  }

  private setDoorOpenState(playerId: string, ix: number, iy: number, iz: number, open: boolean): void {
    const dKey = `${ix},${iy},${iz}`;
    if (this.openDoors.has(dKey) === open) return;
    const pairY = this.getDoorPairY(ix, iy, iz);
    const partner = this.getDoubleDoorPartner(ix, iy, iz);
    const partnerPairY = partner ? this.getDoorPairY(partner.x, iy, partner.z) : null;
    const applyDoorOpen = (tx: number, ty: number, tz: number) => {
      const k = `${tx},${ty},${tz}`;
      if (open) this.openDoors.add(k);
      else this.openDoors.delete(k);
      this.dirtyChunks.add(chunkIndex(Math.floor(tx / CHUNK_SIZE), Math.floor(tz / CHUNK_SIZE)));
    };
    applyDoorOpen(ix, iy, iz);
    if (pairY !== null) applyDoorOpen(ix, pairY, iz);
    if (partner) {
      applyDoorOpen(partner.x, iy, partner.z);
      if (partnerPairY !== null) applyDoorOpen(partner.x, partnerPairY, partner.z);
    }
    this.pendingEvents.push({ type: 'doorToggled', playerId, x: ix, y: iy, z: iz, open });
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

  private isColumnBlockedIgnoringDoors(x: number, feetY: number, z: number): boolean {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    if (ix < 0 || ix >= this.worldWidthX || iz < 0 || iz >= this.worldWidthZ) return true;
    const y1 = Math.floor(feetY + 0.1);
    const y2 = Math.floor(feetY + PLAYER_HEIGHT - 0.05);
    const b1 = this.getBlock(ix, y1, iz);
    const b2 = this.getBlock(ix, y2, iz);
    return (isSolidBlock(b1) && b1 !== 'wood_door') || (isSolidBlock(b2) && b2 !== 'wood_door');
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
    const ctx = {
      worldWidthX: this.worldWidthX,
      worldWidthZ: this.worldWidthZ,
      chunks: this.chunks,
      fountainStrengths: this.fountainStrengths,
      waterLevels: this.waterLevels,
      activeFlowCells: this.activeFlowCells,
      packWaterIdx: (x: number, y: number, z: number) => this.packWaterIdx(x, y, z),
      inBounds: (x: number, y: number, z: number) => this.inBounds(x, y, z),
      getBlock: (x: number, y: number, z: number) => this.getBlock(x, y, z),
      setBlock: (x: number, y: number, z: number, block: BlockType) => this.setBlock(x, y, z, block),
    };
    const changed = solveWaterFlow(ctx);
    this.activeFlowCells = ctx.activeFlowCells;
    if (changed) {
      this.waterChangedThisTick = true;
    }
    // Always sleep on equilibrium (setBlock above re-marks waterDirty=true)
    this.waterDirty = false;
  }

  private createFoliageContext(): FoliageSystemContext {
    return {
      worldWidthX: this.worldWidthX,
      worldWidthZ: this.worldWidthZ,
      simTimeMs: this.simTimeMs,
      tickCount: this.tickCount,
      exposedDirt: this.exposedDirt,
      decayingLeaves: this.decayingLeaves,
      plantedSaplings: this.plantedSaplings,
      players: this.players,
      config: this.config,
      inBounds: (x, y, z) => this.inBounds(x, y, z),
      getBlock: (x, y, z) => this.getBlock(x, y, z),
      setBlock: (x, y, z, block) => this.setBlock(x, y, z, block),
      findSurfaceY: (x, z) => this.findSurfaceY(x, z),
    };
  }

  private createSpiderContext(): SpiderSystemContext {
    const sim = this;
    return {
      worldWidthX: this.worldWidthX,
      worldWidthZ: this.worldWidthZ,
      simTimeMs: this.simTimeMs,
      tickCount: this.tickCount,
      dayCount: this.dayCount,
      nightMode: this.nightMode,
      dayTime: this.dayTime,
      get nightBalloon() {
        return sim.nightBalloon;
      },
      config: this.config,
      players: this.players,
      personalSpiders: this.personalSpiders,
      worldSpiders: this.worldSpiders,
      fireflies: this.fireflies,
      navStates: this.spiderNavStates,
      pendingEvents: this.pendingEvents,
      nextId: (prefix) => this.nextId(prefix),
      getBlock: (x, y, z) => this.getBlock(x, y, z),
      setBlock: (x, y, z, block) => this.setBlock(x, y, z, block),
      findSurfaceY: (x, z) => this.findSurfaceY(x, z),
      findFloorBelow: (x, z, maxY, incLeaves) => this.findFloorBelow(x, z, maxY, incLeaves),
      getSpiderSupportY: (x, y, z) => this.getSpiderSupportY(x, y, z),
      getPersonalSpiderCount: (pid) => this.getPersonalSpiderCount(pid),
      addInventory: (p, item, d) => this.addInventory(p, item, d),
      showWorldSpiderWantedFlower: (p, ws) => this.showWorldSpiderWantedFlower(p, ws),
      scheduleUnsupportedLeaves: (cx, cy, cz) => this.scheduleUnsupportedLeaves(cx, cy, cz),
      clearCleanupBlock: (owner, x, y, z) => this.clearCleanupBlock(owner, x, y, z),
      regrowFlowerElsewhere: (flowerBlock, ax, az) => this.regrowFlowerElsewhere(flowerBlock, ax, az),
    };
  }

  private clearCleanupBlock(owner: PlayerState | null, ix: number, iy: number, iz: number): void {
    if (!this.inBounds(ix, iy, iz)) return;
    const block = this.getBlock(ix, iy, iz);
    if (block === 'air' || !CLEANUP_ALLOWED_BLOCKS.has(block)) return;

    const removeMeta = (x: number, y: number, z: number) => {
      const k = `${x},${y},${z}`;
      this.blockColors.delete(k);
      this.blockRotations.delete(k);
      this.openDoors.delete(k);
      this.fountainStrengths.delete(k);
    };

    const pairY = block === 'wood_door' ? this.getDoorPairY(ix, iy, iz) : null;
    this.setBlock(ix, iy, iz, 'air');
    removeMeta(ix, iy, iz);
    if (pairY !== null && this.getBlock(ix, pairY, iz) === 'wood_door') {
      this.setBlock(ix, pairY, iz, 'air');
      removeMeta(ix, pairY, iz);
    }
    if (block === 'water') {
      this.waterDirty = true;
      this.waterChangedThisTick = true;
    }
    const dropped = block as ItemType;
    if (owner) {
      this.addInventory(owner, dropped, 1);
      this.pendingEvents.push({
        type: 'mined',
        playerId: owner.id,
        x: ix,
        y: iy,
        z: iz,
        block,
        dropped,
      });
    }
  }

  private createPlayerPhysicsContext(): PlayerPhysicsContext {
    const sim = this;
    return {
      worldWidthX: this.worldWidthX,
      worldWidthZ: this.worldWidthZ,
      simTimeMs: this.simTimeMs,
      dayCount: this.dayCount,
      get nightBalloon() {
        return sim.nightBalloon;
      },
      set nightBalloon(v: NightBalloonState | null) {
        sim.nightBalloon = v;
      },
      config: this.config,
      players: this.players,
      worldSpiders: this.worldSpiders,
      balloons: this.balloons,
      boomerangs: this.boomerangs,
      blockRotations: this.blockRotations,
      moveDirByPlayer: this.moveDirByPlayer,
      movePathByPlayer: this.movePathByPlayer,
      moveOptsByPlayer: this.moveOptsByPlayer,
      move3dByPlayer: this.move3dByPlayer,
      flightVelByPlayer: this.flightVelByPlayer,
      jumpDirByPlayer: this.jumpDirByPlayer,
      lastNoFanAlertMs: this.lastNoFanAlertMs,
      pendingEvents: this.pendingEvents,
      getBlock: (x, y, z) => this.getBlock(x, y, z),
      findFloorBelow: (x, z, maxY, incLeaves) => this.findFloorBelow(x, z, maxY, incLeaves),
      findSurfaceY: (x, z) => this.findSurfaceY(x, z),
      isColumnBlocked: (x, feetY, z) => this.isColumnBlocked(x, feetY, z),
      isColumnBlockedIgnoringDoors: (x, feetY, z) => this.isColumnBlockedIgnoringDoors(x, feetY, z),
      isDoorOpenAt: (ix, iy, iz) => this.openDoors.has(`${ix},${iy},${iz}`),
      setDoorOpen: (pid, ix, iy, iz, open) => this.setDoorOpenState(pid, ix, iy, iz, open),
      autoOpenedDoorsByPlayer: this.autoOpenedDoorsByPlayer,
      hasSolidFloorAt: (x, feetY, z) => this.hasSolidFloorAt(x, feetY, z),
      hasFloorAt: (x, feetY, z) => this.hasFloorAt(x, feetY, z),
      isLadderAt: (x, y, z) => this.isLadderAt(x, y, z),
      isWaterAt: (x, y, z) => this.isWaterAt(x, y, z),
      getTopWaterSurfaceY: (x, startY, z) => this.getTopWaterSurfaceY(x, startY, z),
    };
  }

  private stepGrassGrowth(): void {
    advanceGrassGrowth(this.createFoliageContext());
  }

  private scheduleUnsupportedLeaves(cx: number, cy: number, cz: number): number {
    return scheduleDecayingLeaves(this.createFoliageContext(), cx, cy, cz);
  }

  private stepLeafDecay(): void {
    advanceLeafDecay(this.createFoliageContext());
  }

  private stepCloudDrift(): void {
    advanceCloudDrift({
      seed: this.seed,
      tickCount: this.tickCount,
      worldChunksX: this.worldChunksX,
      worldWidthX: this.worldWidthX,
      worldWidthZ: this.worldWidthZ,
      blockColors: this.blockColors,
      players: this.players,
      balloons: this.balloons,
      config: this.config,
      inBounds: (x: number, y: number, z: number) => this.inBounds(x, y, z),
      getBlock: (x: number, y: number, z: number) => this.getBlock(x, y, z),
      setBlock: (x: number, y: number, z: number, block: BlockType) => this.setBlock(x, y, z, block),
    });
  }

  private stepSaplingGrowth(): void {
    advanceSaplingGrowth(this.createFoliageContext());
  }

  private scanSaplingsAndDirt(): void {
    scanWorldSaplingsAndDirt(this.createFoliageContext());
  }

  private updatePlayerPhysics(player: PlayerState, dtSec: number): void {
    advancePlayerPhysics(this.createPlayerPhysicsContext(), player, dtSec);
  }

  private startSpiderWork(player: PlayerState, sp: PersonalSpider): boolean {
    return beginSpiderWork(this.createSpiderContext(), player, sp);
  }

  private addGlowMushroom(player: PlayerState): void {
    this.addInventory(player, 'glow_mushroom', 1);
    if (!player.glowMushroomExpiresAt) player.glowMushroomExpiresAt = [];
    player.glowMushroomExpiresAt.push(this.simTimeMs + this.config.glowMushroomDurationMs);
    player.hasGlowLight = true;
  }

  private triggerAirTrickNow(player: PlayerState, trick: AirTrick): void {
    performAirTrickNow(this.createPlayerPhysicsContext(), player, trick);
  }

  private createDayNightContext(): DayNightContext {
    const sim = this;
    return {
      seed: this.seed,
      tickCount: this.tickCount,
      simTimeMs: this.simTimeMs,
      worldWidthX: this.worldWidthX,
      worldWidthZ: this.worldWidthZ,
      nightMode: this.nightMode,
      config: this.config,
      bedtime: this.bedtime,
      players: this.players,
      personalSpiders: this.personalSpiders,
      fireflies: this.fireflies,
      get dayTime() {
        return sim.dayTime;
      },
      set dayTime(v: number) {
        sim.dayTime = v;
      },
      dayCount: this.dayCount,
      get glowMushroomSpawnTimerMs() {
        return sim.glowMushroomSpawnTimerMs;
      },
      set glowMushroomSpawnTimerMs(v: number) {
        sim.glowMushroomSpawnTimerMs = v;
      },
      get glowCocoon() {
        return sim.glowCocoon;
      },
      set glowCocoon(v: GlowCocoonState | null) {
        sim.glowCocoon = v;
      },
      get nightBalloon() {
        return sim.nightBalloon;
      },
      set nightBalloon(v: NightBalloonState | null) {
        sim.nightBalloon = v;
      },
      getBlock: (x, y, z) => this.getBlock(x, y, z),
      setBlock: (x, y, z, block) => this.setBlock(x, y, z, block),
      findSurfaceY: (x, z) => this.findSurfaceY(x, z),
      findFloorBelow: (x, z, maxY) => this.findFloorBelow(x, z, maxY),
      onDuskEntered: () => this.onDuskEntered(),
      onDawnEntered: () => this.onDawnEntered(),
    };
  }

  private updateGlowLights(_dtMs: number): void {
    refreshPlayerGlowLights(this.createDayNightContext());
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
        active: this.dayTime < this.config.duskStart || this.dayTime >= this.config.dawnStart,
      };
    }
    const isNightish = this.dayTime >= this.config.duskStart && this.dayTime < this.config.dawnStart;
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
    releaseSpiderToWild(this.createSpiderContext(), player);
  }

  private spawnNightFireflies(): void {
    spawnFirefliesForNight(this.createDayNightContext());
  }

  private stepFireflies(_dtSec: number): void {
    updateWorldFireflies(this.createDayNightContext());
  }

  private spawnWildGlowMushroom(opts?: { nearPlayer?: boolean; seedOffset?: number }): boolean {
    return spawnGlowMushroomBlock(this.createDayNightContext(), opts);
  }

  private clearWildGlowMushrooms(): void {
    clearWildGlowMushrooms(this.createDayNightContext());
  }

  protected onDuskEntered(): void {
    // Check host-armed Bedtime Mode (Safe-Exit)
    if (this.bedtime && !this.bedtime.triggered) {
      this.bedtime.dusksRemaining -= 1;
      if (this.bedtime.dusksRemaining <= 0) {
        this.bedtime.dusksRemaining = 0;
        this.bedtime.triggered = true;
        this.moveDirByPlayer.clear();
        this.movePathByPlayer.clear();
        this.autoOpenedDoorsByPlayer.clear();
        this.moveOptsByPlayer.clear();
        this.chasmConfirmByPlayer.clear();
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

    // 1-day pet rule in night mode: cancel daytime lures & say goodbye to daytime pets at dusk!
    for (const p of this.players.values()) {
      if (p.lure && p.lure.flowerColor !== 'glow') {
        this.addInventory(p, p.lure.flower, 1);
        p.lure = null;
      }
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
      anchorY: gy,
      phase: 'knitting',
      progress: 0,
      spiderIds: dayIds,
      color: '#9b8cff',
    };
    for (let i = 0; i < 3; i++) {
      this.spawnWildGlowMushroom({ nearPlayer: true, seedOffset: i });
    }
    const globalCount = Math.max(1, Math.floor(this.worldChunksX / 2));
    for (let i = 0; i < globalCount; i++) {
      this.spawnWildGlowMushroom({ nearPlayer: false, seedOffset: 10 + i });
    }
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
    advanceDayNightCycle(this.createDayNightContext(), dtMs);
  }

  private adoptWorldSpider(player: PlayerState, ws: WorldSpider, flower: ItemType): void {
    player.flowerEmote = null;
    startAdoptWorldSpider(this.createSpiderContext(), player, ws, flower);
  }

  private updatePlayerLure(player: PlayerState, dtMs: number, dtSec: number): void {
    advancePlayerLure(this.createSpiderContext(), player, dtMs, dtSec);
  }

  private regrowFlowerElsewhere(flowerBlock: BlockType, avoidX: number, avoidZ: number): void {
    regrowFlowerBlockElsewhere(this.createFoliageContext(), flowerBlock, avoidX, avoidZ);
  }

  private updatePersonalSpider(spider: PersonalSpider, dtMs: number, dtSec: number): void {
    advancePersonalSpider(this.createSpiderContext(), spider, dtMs, dtSec);
  }

  private updateWorldSpider(spider: WorldSpider, dtMs: number, dtSec: number): void {
    advanceWorldSpider(this.createSpiderContext(), spider, dtMs, dtSec);
  }

  private updateBoomerang(b: BoomerangProjectile, dtSec: number): void {
    advanceBoomerang(this.createPlayerPhysicsContext(), b, dtSec);
  }

  private updateBalloon(balloon: Balloon, dtSec: number): void {
    advanceBalloon(balloon, dtSec, this.config);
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
      worldConfig: { ...this.config },
      worldRevision: this.worldRevision,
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
      worldConfig: { ...this.config },
      worldRevision: this.worldRevision,
    });
  }

  loadSave(saveData: string | SpinnenlandSaveFile): void {
    const loaded = deserializeSave(saveData);
    this.seed = loaded.seed;
    this.config = mergeWorldConfig(DEFAULT_WORLD_CONFIG, loaded.worldConfig);
    this.worldRevision = loaded.worldRevision ?? 0;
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
    this.ensureAllDaySpiderColorsPresent();
    for (const key of this.chunks.keys()) {
      this.dirtyChunks.add(key);
    }
  }

  /**
   * Repairs legacy saves where independent RNG left one or more daytime spider colors missing
   * (e.g. zero purple spiders) by reassigning wild duplicates while keeping every spider & role intact.
   */
  private ensureAllDaySpiderColorsPresent(): void {
    repairDaySpiderColors(this.worldSpiders, this.personalSpiders);
  }
}
