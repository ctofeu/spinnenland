import { DEFAULT_WORLD_CONFIG, type WorldConfig } from '../config/worldConfig';
import { WORLD_HEIGHT } from '../constants';
import type { Balloon, BlockType, PlayerState } from '../types';

export interface CloudSystemContext {
  readonly seed: number;
  readonly tickCount: number;
  readonly worldChunksX: number;
  readonly worldWidthX: number;
  readonly worldWidthZ: number;
  readonly blockColors: Map<string, string>;
  readonly players: Map<string, PlayerState>;
  readonly balloons: Map<string, Balloon>;
  readonly config?: WorldConfig;
  inBounds(x: number, y: number, z: number): boolean;
  getBlock(x: number, y: number, z: number): BlockType;
  setBlock(x: number, y: number, z: number, block: BlockType): boolean;
}

const DIRS_6: [number, number, number][] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

/**
 * Drifts unanchored cloud cells (+1 X), preserving cells within a 5-block BFS radius of
 * built blocks, standing players, or balloons. Colliding clouds fuse cleanly; depleted skies respawn.
 */
export function advanceCloudDrift(ctx: CloudSystemContext): void {
  const allClouds = new Map<string, { x: number; y: number; z: number; color: string | null }>();
  const anchorSeeds: { x: number; y: number; z: number }[] = [];

  for (let y = 12; y < WORLD_HEIGHT; y++) {
    for (let z = 0; z < ctx.worldWidthZ; z++) {
      for (let x = 0; x < ctx.worldWidthX; x++) {
        if (ctx.getBlock(x, y, z) !== 'cloud') continue;
        const k = `${x},${y},${z}`;
        allClouds.set(k, { x, y, z, color: ctx.blockColors.get(k) ?? null });

        let isAnchor = false;
        for (const [dx, dy, dz] of DIRS_6) {
          const nx = x + dx;
          const ny = y + dy;
          const nz = z + dz;
          if (!ctx.inBounds(nx, ny, nz)) continue;
          const nb = ctx.getBlock(nx, ny, nz);
          if (nb !== 'air' && nb !== 'cloud') {
            isAnchor = true;
            break;
          }
        }
        if (!isAnchor) {
          for (const p of ctx.players.values()) {
            if (Math.floor(p.x) === x && Math.floor(p.z) === z && Math.abs(p.y - (y + 1)) < 1.3) {
              isAnchor = true;
              break;
            }
          }
        }
        if (!isAnchor) {
          for (const b of ctx.balloons.values()) {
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

  // Multi-source BFS: cloud voxels within <= anchorRadius blocks of an anchor stay stuck; beyond detach & drift!
  const cfg = ctx.config ?? DEFAULT_WORLD_CONFIG;
  const anchorRadius = Math.max(1, Math.round(cfg.cloudAnchorRadius));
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
    if (cur.dist >= anchorRadius) continue;
    for (const [dx, dy, dz] of DIRS_6) {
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
      for (const [dx, dy, dz] of DIRS_6) {
        const nk = `${cx + dx},${cy + dy},${cz + dz}`;
        if (allClouds.has(nk) && !seen.has(nk)) {
          seen.add(nk);
          cq.push([cx + dx, cy + dy, cz + dz]);
        }
      }
    }
  }

  // Atomically shift detached cells +1 X; colliding with an existing cloud cleanly fuses!
  for (const c of movingCells) {
    ctx.setBlock(c.x, c.y, c.z, 'air');
  }
  for (const c of movingCells) {
    const nx = c.x + 1;
    if (nx < ctx.worldWidthX - 1 && ctx.getBlock(nx, c.y, c.z) === 'air') {
      ctx.setBlock(nx, c.y, c.z, 'cloud');
      if (c.color) {
        ctx.blockColors.set(`${nx},${c.y},${c.z}`, c.color);
      }
    }
  }

  const targetClusters = Math.max(2, Math.floor(ctx.worldChunksX * 0.7));
  if (totalClusters < targetClusters) {
    // Well-mixed deterministic PRNG so consecutive spawns scatter evenly across Z and Y
    let s = Math.imul(ctx.seed ^ Math.imul(ctx.tickCount + 1, 2654435761), 2246822519) >>> 0;
    const rand = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    rand();
    rand();

    const isLaneClear = (cz: number, cy: number, maxX: number): boolean => {
      for (let y = Math.max(12, cy - 2); y <= Math.min(WORLD_HEIGHT - 1, cy + 2); y++) {
        for (let z = Math.max(0, cz - 5); z <= Math.min(ctx.worldWidthZ - 1, cz + 5); z++) {
          for (let x = 0; x <= Math.min(ctx.worldWidthX - 1, maxX); x++) {
            if (ctx.getBlock(x, y, z) === 'cloud') return false;
          }
        }
      }
      return true;
    };

    // Rare scenic long cloud ribbon; normally a cozy puffy cloud.
    // Always wait for a clear spawn lane so new clouds never glue onto the tail of existing ones!
    const wantRibbon = rand() < cfg.cloudRibbonChance;
    const requiredClearX = wantRibbon ? 13 : 10;
    for (let attempt = 0; attempt < 12; attempt++) {
      const cz = 6 + Math.floor(rand() * Math.max(4, ctx.worldWidthZ - 12));
      const cy = 15 + Math.floor(rand() * 3);
      if (!isLaneClear(cz, cy, requiredClearX)) continue;

      if (wantRibbon) {
        for (let dx = -1; dx <= 6; dx++) {
          const wave = Math.round(Math.sin(dx * 0.75) * 0.7);
          const halfZ = dx >= 1 && dx <= 4 ? 1 : 0;
          for (let dz = -halfZ; dz <= halfZ; dz++) {
            const tx = 2 + dx;
            const tz = cz + wave + dz;
            if (ctx.inBounds(tx, cy, tz) && ctx.getBlock(tx, cy, tz) === 'air') {
              ctx.setBlock(tx, cy, tz, 'cloud');
              if (dz === 0 && dx >= 1 && dx <= 4 && ctx.inBounds(tx, cy + 1, tz)) {
                ctx.setBlock(tx, cy + 1, tz, 'cloud');
              }
            }
          }
        }
      } else {
        for (let dz = -2; dz <= 2; dz++) {
          for (let dx = -1; dx <= 2; dx++) {
            const norm = (dx * dx) / 4.5 + (dz * dz) / 4.5;
            if (norm <= 1.0 && ctx.inBounds(2 + dx, cy, cz + dz) && ctx.getBlock(2 + dx, cy, cz + dz) === 'air') {
              ctx.setBlock(2 + dx, cy, cz + dz, 'cloud');
              if (norm <= 0.35 && ctx.inBounds(2 + dx, cy + 1, cz + dz)) {
                ctx.setBlock(2 + dx, cy + 1, cz + dz, 'cloud');
              }
            }
          }
        }
      }
      break;
    }
  }
}
