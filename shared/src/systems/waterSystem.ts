import {
  BLOCK_TO_ID,
  CHUNK_SIZE,
  DEFAULT_FOUNTAIN_STRENGTH,
  FOUNTAIN_STRENGTH_BUDGETS,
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

/**
 * Deterministic gravity-first BFS water budget solver for Sprudelquellen.
 * Each fountain distributes its strength budget (8 / 20 / 36 cells) evenly across canals
 * while capping pit flooding. Returns true if any block changed.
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
    let remaining = FOUNTAIN_STRENGTH_BUDGETS[strength];
    const visited = new Set<number>([ctx.packWaterIdx(sx, sy, sz)]);
    const fallQueue: number[] = [];
    let fallHead = 0;
    const spreadQueue: number[] = [];
    let spreadHead = 0;

    const tryClaim = (x: number, y: number, z: number, isFall: boolean): void => {
      if (remaining <= 0 || y < 1 || !ctx.inBounds(x, y, z)) return;
      const b = ctx.getBlock(x, y, z);
      if (b !== 'air' && b !== 'water_flow') return;
      const idx = ctx.packWaterIdx(x, y, z);
      if (visited.has(idx)) return;
      visited.add(idx);
      desiredFlow.add(idx);
      remaining--;
      if (isFall) fallQueue.push(idx);
      else spreadQueue.push(idx);
    };

    if (sy > 1) {
      const underSpring = ctx.getBlock(sx, sy - 1, sz);
      if (underSpring === 'air' || underSpring === 'water_flow') {
        tryClaim(sx, sy - 1, sz, true);
      }
    }

    for (let d = 0; d < 4; d++) {
      const nx = sx + dirs[d][0];
      const nz = sz + dirs[d][1];
      const below = sy > 1 ? ctx.getBlock(nx, sy - 1, nz) : 'stone';
      const drops = below === 'air' || below === 'water_flow';
      tryClaim(nx, sy, nz, drops);
    }

    while (remaining > 0 && (fallHead < fallQueue.length || spreadHead < spreadQueue.length)) {
      const idx =
        fallHead < fallQueue.length ? fallQueue[fallHead++] : spreadQueue[spreadHead++];
      const y = Math.floor(idx / layer);
      const rem = idx - y * layer;
      const z = Math.floor(rem / ctx.worldWidthX);
      const x = rem - z * ctx.worldWidthX;

      const below = y > 1 ? ctx.getBlock(x, y - 1, z) : 'stone';
      if (below === 'air' || below === 'water_flow') {
        tryClaim(x, y - 1, z, true);
        continue;
      }

      for (let d = 0; d < 4; d++) {
        const nx = x + dirs[d][0];
        const nz = z + dirs[d][1];
        const nbBelow = y > 1 ? ctx.getBlock(nx, y - 1, nz) : 'stone';
        tryClaim(nx, y, nz, nbBelow === 'air' || nbBelow === 'water_flow');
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
