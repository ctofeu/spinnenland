import {
  BLOCK_TO_ID,
  CHUNK_SIZE,
  DEFAULT_FOUNTAIN_STRENGTH,
  FOUNTAIN_BASE_RADIUS,
  FOUNTAIN_LEVEL_CAPS,
  FOUNTAIN_MAX_TOTAL_GROUND_CELLS,
  isSolidBlock,
  type FountainStrength,
} from '../constants';
import type { BlockType, ChunkData } from '../types';

export interface WaterSystemContext {
  readonly worldWidthX: number;
  readonly worldWidthZ: number;
  readonly chunks: Map<string, ChunkData>;
  readonly fountainStrengths: Map<string, FountainStrength>;
  readonly waterLevels: Map<number, number>;
  activeFlowCells: Set<number>;
  packWaterIdx(x: number, y: number, z: number): number;
  inBounds(x: number, y: number, z: number): boolean;
  getBlock(x: number, y: number, z: number): BlockType;
  setBlock(x: number, y: number, z: number, block: BlockType): boolean;
}

interface QueueEntry {
  idx: number;
  fallDrop: number;
}

const MAX_FALL_CELLS_PER_SOURCE = 140;

/**
 * Deterministic gravity-first BFS water solver for Sprudelquellen:
 * - Source emits a 1-3-1 (`+`) cross (4 cardinal neighbors + directly below).
 * - Falling water columns drop straight down without mid-air sideways spread.
 * - Free-fall waterfalls (drop >= 2) form a compact 1-3-1 splash pool independent of strength.
 * - Ground/terrace spread enforces BOTH a per-level block cap (8 / 18 / 32, never growing
 *   on lower levels) AND a horizontal radius R0 (2 / 3 / 5) expanding +1 per 1-block step down
 *   (capped at R0 + 3, hard total ground cap 64). Dug 1-block-wide canals continue freely up
 *   to the level cap.
 */
export function solveWaterFlow(ctx: WaterSystemContext): boolean {
  const layer = ctx.worldWidthX * ctx.worldWidthZ;
  const sources: [number, number, number][] = [];
  const waterId = BLOCK_TO_ID.water;
  const flowId = BLOCK_TO_ID.water_flow;

  for (const chunk of ctx.chunks.values()) {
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
        ctx.activeFlowCells.add(ctx.packWaterIdx(baseX + lx, y, baseZ + lz));
      }
    }
  }

  const isWall = (x: number, y: number, z: number): boolean =>
    ctx.inBounds(x, y, z) && isSolidBlock(ctx.getBlock(x, y, z));

  const isChanneled = (x: number, y: number, z: number): boolean => {
    const w = isWall(x - 1, y, z) ? 1 : 0;
    const e = isWall(x + 1, y, z) ? 1 : 0;
    const n = isWall(x, y, z - 1) ? 1 : 0;
    const s = isWall(x, y, z + 1) ? 1 : 0;
    return w + e + n + s >= 2;
  };

  const desiredFlow = new Set<number>();
  const dirs: [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  for (let s = 0; s < sources.length; s++) {
    const [sx, sy, sz] = sources[s];
    const strength = ctx.fountainStrengths.get(`${sx},${sy},${sz}`) ?? DEFAULT_FOUNTAIN_STRENGTH;
    const levelCap = FOUNTAIN_LEVEL_CAPS[strength];
    const baseR = FOUNTAIN_BASE_RADIUS[strength];
    const visited = new Set<number>([ctx.packWaterIdx(sx, sy, sz)]);
    const perLevelCount = new Map<number, number>();
    let totalGround = 0;
    let totalFall = 0;

    const fallQueue: QueueEntry[] = [];
    let fallHead = 0;
    const spreadQueue: QueueEntry[] = [];
    let spreadHead = 0;

    const canClaimGround = (y: number): boolean =>
      totalGround < FOUNTAIN_MAX_TOTAL_GROUND_CELLS && (perLevelCount.get(y) ?? 0) < levelCap;

    const claimGround = (x: number, y: number, z: number, allowSpread = true): boolean => {
      if (y < 1 || !ctx.inBounds(x, y, z) || !canClaimGround(y)) return false;
      const b = ctx.getBlock(x, y, z);
      if (b !== 'air' && b !== 'water_flow') return false;
      const idx = ctx.packWaterIdx(x, y, z);
      if (visited.has(idx)) return false;
      visited.add(idx);
      desiredFlow.add(idx);
      perLevelCount.set(y, (perLevelCount.get(y) ?? 0) + 1);
      totalGround++;
      if (allowSpread) {
        spreadQueue.push({ idx, fallDrop: 0 });
      }
      return true;
    };

    const claimFall = (x: number, y: number, z: number, fallDrop: number, countAgainstLevel: boolean): boolean => {
      if (y < 1 || !ctx.inBounds(x, y, z)) return false;
      if (countAgainstLevel) {
        if (!canClaimGround(y)) return false;
      } else if (totalFall >= MAX_FALL_CELLS_PER_SOURCE) {
        return false;
      }
      const b = ctx.getBlock(x, y, z);
      if (b !== 'air' && b !== 'water_flow') return false;
      const idx = ctx.packWaterIdx(x, y, z);
      if (visited.has(idx)) return false;
      visited.add(idx);
      desiredFlow.add(idx);
      if (countAgainstLevel) {
        perLevelCount.set(y, (perLevelCount.get(y) ?? 0) + 1);
        totalGround++;
      } else {
        totalFall++;
      }
      fallQueue.push({ idx, fallDrop });
      return true;
    };

    // 1. Source emits a 1-3-1 (`+`) cross + straight down
    if (sy > 1) {
      const underSpring = ctx.getBlock(sx, sy - 1, sz);
      if (underSpring === 'air' || underSpring === 'water_flow') {
        claimFall(sx, sy - 1, sz, 1, false);
      }
    }
    for (let d = 0; d < 4; d++) {
      const nx = sx + dirs[d][0];
      const nz = sz + dirs[d][1];
      const below = sy > 1 ? ctx.getBlock(nx, sy - 1, nz) : 'stone';
      if (below === 'air' || below === 'water_flow') {
        claimFall(nx, sy, nz, 0, false);
      } else {
        claimGround(nx, sy, nz);
      }
    }

    // 2. Gravity-first expansion
    while (fallHead < fallQueue.length || spreadHead < spreadQueue.length) {
      if (fallHead < fallQueue.length) {
        const entry = fallQueue[fallHead++];
        const y = Math.floor(entry.idx / layer);
        const rem = entry.idx - y * layer;
        const z = Math.floor(rem / ctx.worldWidthX);
        const x = rem - z * ctx.worldWidthX;

        const below = y > 1 ? ctx.getBlock(x, y - 1, z) : 'stone';
        if (below === 'air' || below === 'water_flow') {
          claimFall(x, y - 1, z, entry.fallDrop + 1, false);
          continue;
        }

        // Just hit solid ground
        if (entry.fallDrop >= 2) {
          // Sky / high cliff waterfall: compact 1-3-1 splash pool around source column (no further spread)
          for (let d = 0; d < 4; d++) {
            const nx = x + dirs[d][0];
            const nz = z + dirs[d][1];
            if (Math.abs(nx - sx) + Math.abs(nz - sz) <= 1) {
              claimGround(nx, y, nz, false);
            }
          }
        } else {
          // Gentle 1-block terrace step down: continue flowing outward on the lower terrace
          spreadQueue.push({ idx: entry.idx, fallDrop: 0 });
        }
        continue;
      }

      const entry = spreadQueue[spreadHead++];
      const y = Math.floor(entry.idx / layer);
      const rem = entry.idx - y * layer;
      const z = Math.floor(rem / ctx.worldWidthX);
      const x = rem - z * ctx.worldWidthX;

      const stepDrop = Math.max(0, sy - y);
      const maxR = Math.min(baseR + 3, baseR + stepDrop);
      const srcChanneled = isChanneled(x, y, z);

      for (let d = 0; d < 4; d++) {
        const nx = x + dirs[d][0];
        const nz = z + dirs[d][1];
        const distOk = Math.hypot(nx - sx, nz - sz) <= maxR + 0.15;
        if (!distOk && !srcChanneled && !isChanneled(nx, y, nz)) continue;

        const nbBelow = y > 1 ? ctx.getBlock(nx, y - 1, nz) : 'stone';
        if (nbBelow === 'air' || nbBelow === 'water_flow') {
          claimFall(nx, y, nz, 0, true);
        } else {
          claimGround(nx, y, nz);
        }
      }
    }
  }

  let changed = false;

  for (const idx of ctx.activeFlowCells) {
    if (desiredFlow.has(idx)) continue;
    const y = Math.floor(idx / layer);
    const rem = idx - y * layer;
    const z = Math.floor(rem / ctx.worldWidthX);
    const x = rem - z * ctx.worldWidthX;
    if (ctx.getBlock(x, y, z) === 'water_flow') {
      ctx.setBlock(x, y, z, 'air');
      changed = true;
    }
  }

  for (const idx of desiredFlow) {
    const y = Math.floor(idx / layer);
    const rem = idx - y * layer;
    const z = Math.floor(rem / ctx.worldWidthX);
    const x = rem - z * ctx.worldWidthX;
    if (ctx.getBlock(x, y, z) === 'air') {
      ctx.setBlock(x, y, z, 'water_flow');
      changed = true;
    }
  }

  ctx.activeFlowCells = desiredFlow;
  ctx.waterLevels.clear();
  for (const [sx, sy, sz] of sources) {
    ctx.waterLevels.set(ctx.packWaterIdx(sx, sy, sz), 1);
  }
  for (const idx of desiredFlow) {
    ctx.waterLevels.set(idx, 1);
  }

  return changed;
}
