import { DEFAULT_WORLD_CONFIG, type WorldConfig } from '../config/worldConfig';
import {
  WORLD_HEIGHT,
  isSolidBlock,
  isWaterBlock,
  preservesGrassBelow,
} from '../constants';
import type { BlockType, PlayerState } from '../types';

export interface FoliageSystemContext {
  worldWidthX: number;
  worldWidthZ: number;
  simTimeMs: number;
  tickCount: number;
  exposedDirt: Map<string, number>;
  decayingLeaves: Map<string, number>;
  plantedSaplings: Map<string, number>;
  players: Map<string, PlayerState>;
  config?: WorldConfig;
  inBounds: (x: number, y: number, z: number) => boolean;
  getBlock: (x: number, y: number, z: number) => BlockType;
  setBlock: (x: number, y: number, z: number, block: BlockType) => boolean;
  findSurfaceY: (x: number, z: number) => number;
}

export function stepGrassGrowth(ctx: FoliageSystemContext): void {
  if (ctx.exposedDirt.size === 0) return;
  const delayMs = ctx.config?.grassGrowDelayMs ?? DEFAULT_WORLD_CONFIG.grassGrowDelayMs;
  for (const [key, sinceMs] of ctx.exposedDirt.entries()) {
    if (ctx.simTimeMs - sinceMs < delayMs) continue;
    const [xs, ys, zs] = key.split(',');
    const x = Number(xs);
    const y = Number(ys);
    const z = Number(zs);
    if (ctx.getBlock(x, y, z) !== 'dirt') {
      ctx.exposedDirt.delete(key);
      continue;
    }
    const above = ctx.getBlock(x, y + 1, z);
    if ((!isSolidBlock(above) || preservesGrassBelow(above)) && !isWaterBlock(above)) {
      ctx.setBlock(x, y, z, 'grass');
    }
    ctx.exposedDirt.delete(key);
  }
}

export function hasWoodSupport(
  ctx: FoliageSystemContext,
  sx: number,
  sy: number,
  sz: number
): boolean {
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
      if (!ctx.inBounds(nx, ny, nz)) continue;
      const nb = ctx.getBlock(nx, ny, nz);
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

export function scheduleUnsupportedLeaves(
  ctx: FoliageSystemContext,
  cx: number,
  cy: number,
  cz: number
): number {
  let added = 0;
  for (let dy = -2; dy <= 6; dy++) {
    for (let dz = -3; dz <= 3; dz++) {
      for (let dx = -3; dx <= 3; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        const z = cz + dz;
        if (!ctx.inBounds(x, y, z)) continue;
        if (ctx.getBlock(x, y, z) !== 'leaves') continue;
        const key = `${x},${y},${z}`;
        if (ctx.decayingLeaves.has(key)) continue;
        if (!hasWoodSupport(ctx, x, y, z)) {
          const dist = Math.hypot(dx, dy, dz);
          ctx.decayingLeaves.set(key, ctx.simTimeMs + 350 + Math.round(dist * 180));
          added++;
        }
      }
    }
  }
  return added;
}

export function stepLeafDecay(ctx: FoliageSystemContext): void {
  if (ctx.decayingLeaves.size === 0) return;
  for (const [key, decayAt] of Array.from(ctx.decayingLeaves.entries())) {
    if (ctx.simTimeMs < decayAt) continue;
    ctx.decayingLeaves.delete(key);
    const [xs, ys, zs] = key.split(',');
    const x = Number(xs);
    const y = Number(ys);
    const z = Number(zs);
    if (ctx.getBlock(x, y, z) === 'leaves') {
      ctx.setBlock(x, y, z, 'air');
    }
  }
}

export function stepSaplingGrowth(ctx: FoliageSystemContext): void {
  if (ctx.plantedSaplings.size === 0) return;
  const delayMs = ctx.config?.saplingGrowDelayMs ?? DEFAULT_WORLD_CONFIG.saplingGrowDelayMs;
  for (const [key, plantedAt] of Array.from(ctx.plantedSaplings.entries())) {
    if (ctx.simTimeMs - plantedAt < delayMs) continue;
    const [xs, ys, zs] = key.split(',');
    const x = Number(xs);
    const y = Number(ys);
    const z = Number(zs);
    if (ctx.getBlock(x, y, z) !== 'sapling') {
      ctx.plantedSaplings.delete(key);
      continue;
    }
    const below = y > 0 ? ctx.getBlock(x, y - 1, z) : 'air';
    if (below !== 'grass' && below !== 'dirt') {
      ctx.plantedSaplings.delete(key);
      continue;
    }
    // Wait if headroom is blocked or a player stands right on the sapling
    let clear = true;
    for (let dy = 1; dy <= 4; dy++) {
      if (y + dy >= WORLD_HEIGHT) {
        clear = false;
        break;
      }
      const b = ctx.getBlock(x, y + dy, z);
      if (b !== 'air' && b !== 'leaves') {
        clear = false;
        break;
      }
    }
    if (clear) {
      for (const p of ctx.players.values()) {
        if (Math.hypot(p.x - (x + 0.5), p.z - (z + 0.5)) < 0.75 && Math.abs(p.y - y) < 2) {
          clear = false;
          break;
        }
      }
    }
    if (!clear) continue;

    ctx.plantedSaplings.delete(key);
    const trunkHeight = 3 + ((x + z) & 1);
    for (let i = 0; i < trunkHeight; i++) {
      ctx.setBlock(x, y + i, z, 'tree_trunk');
    }
    const top = y + trunkHeight - 1;
    const sideOffsets: [number, number][] = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const [dx, dz] of sideOffsets) {
      if (ctx.inBounds(x + dx, top, z + dz) && ctx.getBlock(x + dx, top, z + dz) === 'air') {
        ctx.setBlock(x + dx, top, z + dz, 'leaves');
      }
    }
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (Math.abs(dx) === 1 && Math.abs(dz) === 1) continue;
        if (
          ctx.inBounds(x + dx, top + 1, z + dz) &&
          ctx.getBlock(x + dx, top + 1, z + dz) === 'air'
        ) {
          ctx.setBlock(x + dx, top + 1, z + dz, 'leaves');
        }
      }
    }
    if (ctx.inBounds(x, top + 2, z) && ctx.getBlock(x, top + 2, z) === 'air') {
      ctx.setBlock(x, top + 2, z, 'leaves');
    }
  }
}

export function scanSaplingsAndDirt(ctx: FoliageSystemContext): void {
  ctx.plantedSaplings.clear();
  ctx.decayingLeaves.clear();
  ctx.exposedDirt.clear();
  for (let y = 0; y < WORLD_HEIGHT; y++) {
    for (let z = 0; z < ctx.worldWidthZ; z++) {
      for (let x = 0; x < ctx.worldWidthX; x++) {
        const b = ctx.getBlock(x, y, z);
        if (b === 'sapling') {
          ctx.plantedSaplings.set(`${x},${y},${z}`, ctx.simTimeMs);
        } else if (b === 'dirt') {
          const above = ctx.getBlock(x, y + 1, z);
          if ((!isSolidBlock(above) || preservesGrassBelow(above)) && !isWaterBlock(above)) {
            ctx.exposedDirt.set(`${x},${y},${z}`, ctx.simTimeMs);
          }
        }
      }
    }
  }
}

/** Deterministically regrows a picked flower of the exact same color elsewhere on a sunny grass spot. */
export function regrowFlowerElsewhere(
  ctx: FoliageSystemContext,
  flowerBlock: BlockType,
  avoidX: number,
  avoidZ: number
): void {
  let seed = (ctx.tickCount * 2654435761 + avoidX * 73856093 + avoidZ * 19349663) >>> 0;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let attempt = 0; attempt < 48; attempt++) {
    const rx = 4 + Math.floor(rand() * (ctx.worldWidthX - 8));
    const rz = 4 + Math.floor(rand() * (ctx.worldWidthZ - 8));
    if (Math.hypot(rx - avoidX, rz - avoidZ) < 5) continue;
    const gy = ctx.findSurfaceY(rx, rz);
    if (gy < 2 || gy + 1 >= WORLD_HEIGHT) continue;
    if (ctx.getBlock(rx, gy - 1, rz) !== 'grass') continue;
    if (ctx.getBlock(rx, gy, rz) !== 'air') continue;
    const nearWater =
      isWaterBlock(ctx.getBlock(rx + 1, gy - 1, rz)) ||
      isWaterBlock(ctx.getBlock(rx - 1, gy - 1, rz)) ||
      isWaterBlock(ctx.getBlock(rx, gy - 1, rz + 1)) ||
      isWaterBlock(ctx.getBlock(rx, gy - 1, rz - 1));
    if (nearWater) continue;
    ctx.setBlock(rx, gy, rz, flowerBlock);
    return;
  }
}
