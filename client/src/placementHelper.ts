import { MINE_RADIUS, PLACE_RADIUS, PLAYER_HEIGHT, SPIDER_COLORS } from '@shared/constants';
import { computeAutoBlockRotation, evaluatePlacement } from '@shared/simulation';
import type { BlockRotation, BlockType, ItemType, PlayerState, SpiderColor } from '@shared/types';
import type { GhostShape } from './placementGhost';
import type { RayHitResult } from './scene';

export interface PlacementQueryContext {
  getBlock: (x: number, y: number, z: number) => BlockType;
  getBlockRotation: (x: number, y: number, z: number) => BlockRotation;
  getWaterSourceCount: () => number;
  inWorldBounds: (x: number, y: number, z: number) => boolean;
  intersectHorizontalPlane: (clientX: number, clientY: number, yPlane: number) => { x: number; z: number } | null;
}

export function isPaintableWoodBlock(block: BlockType): boolean {
  return (
    block === 'wood' ||
    block === 'wood_wall' ||
    block === 'wood_door' ||
    block === 'wood_stairs' ||
    block === 'wood_window'
  );
}

export function hasAnyPaint(inv: Partial<Record<ItemType, number>>): boolean {
  return SPIDER_COLORS.some((c) => (inv[`paint_${c}` as ItemType] ?? 0) > 0);
}

export function paintItemToColor(item: ItemType): SpiderColor | null {
  if (
    item === 'paint_red' ||
    item === 'paint_yellow' ||
    item === 'paint_blue' ||
    item === 'paint_purple'
  ) {
    return item.slice(6) as SpiderColor;
  }
  return null;
}

export function ghostShapeForItem(item: ItemType): GhostShape {
  if (item === 'wood_stairs') return 'stairs';
  if (item === 'wood_door') return 'door';
  if (item === 'wood_window') return 'window';
  if (item === 'ladder') return 'ladder';
  if (item === 'web_trampoline') return 'trampoline';
  return 'cube';
}

function hasAdjacentSupport(
  ctx: PlacementQueryContext,
  vx: number,
  vy: number,
  vz: number
): boolean {
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      for (let dy = -1; dy <= 1; dy++) {
        if (dx === 0 && dy === 0 && dz === 0) continue;
        const b = ctx.getBlock(vx + dx, vy + dy, vz + dz);
        if (b !== 'air' && b !== 'water') return true;
      }
    }
  }
  return false;
}

/**
 * Single source of truth for BOTH ghost preview AND click placement.
 * Ensures the block ALWAYS lands exactly where the ghost is displayed.
 */
export function resolvePlacementTarget(
  ctx: PlacementQueryContext,
  clientX: number,
  clientY: number,
  hit: RayHitResult,
  p: PlayerState,
  item: ItemType,
  buildDownMode: boolean
): { x: number; y: number; z: number } | null {
  const isBalloon = item === 'silk_balloon';
  const feetY = Math.floor(p.y + 0.01);

  if (buildDownMode && !isBalloon) {
    if (hit.kind === 'terrain' && hit.voxel) {
      if (item === 'ladder') {
        const below = { x: hit.voxel.x, y: hit.voxel.y - 1, z: hit.voxel.z };
        if (ctx.inWorldBounds(below.x, below.y, below.z) && ctx.getBlock(below.x, below.y, below.z) === 'air') {
          return below;
        }
        if (hit.placeVoxel) {
          return { x: hit.placeVoxel.x, y: Math.max(1, hit.placeVoxel.y - 1), z: hit.placeVoxel.z };
        }
      }
      if (hit.placeVoxel) {
        return { x: hit.placeVoxel.x, y: Math.max(1, hit.placeVoxel.y - 1), z: hit.placeVoxel.z };
      }
    }
    const planePt = ctx.intersectHorizontalPlane(clientX, clientY, feetY);
    if (planePt) {
      const vx = Math.floor(planePt.x);
      const vy = Math.max(1, feetY - 1);
      const vz = Math.floor(planePt.z);
      if (ctx.inWorldBounds(vx, vy, vz)) return { x: vx, y: vy, z: vz };
    }
    return null;
  }

  if (hit.kind === 'terrain' && hit.placeVoxel) {
    const dist = Math.hypot(
      hit.placeVoxel.x + 0.5 - p.x,
      hit.placeVoxel.y + 0.5 - (p.y + 0.6),
      hit.placeVoxel.z + 0.5 - p.z
    );
    if (dist <= PLACE_RADIUS || isBalloon) {
      return hit.placeVoxel;
    }
  }

  if (!isBalloon) {
    const planePt = ctx.intersectHorizontalPlane(clientX, clientY, feetY);
    if (planePt) {
      const vx = Math.floor(planePt.x);
      const vy = Math.max(1, feetY - 1);
      const vz = Math.floor(planePt.z);
      if (
        ctx.inWorldBounds(vx, vy, vz) &&
        ctx.getBlock(vx, vy, vz) === 'air' &&
        hasAdjacentSupport(ctx, vx, vy, vz) &&
        Math.hypot(vx + 0.5 - p.x, vy + 0.5 - (p.y + 0.6), vz + 0.5 - p.z) <= PLACE_RADIUS
      ) {
        return { x: vx, y: vy, z: vz };
      }
    }
  }

  return hit.kind === 'terrain' && hit.placeVoxel ? hit.placeVoxel : null;
}

export function checkPlacementPreview(
  ctx: PlacementQueryContext,
  p: PlayerState,
  vx: number,
  vy: number,
  vz: number,
  item: ItemType
): boolean {
  if (item === 'silk_balloon') {
    return (p.inventory[item] ?? 0) > 0 && Math.hypot(vx + 0.5 - p.x, vz + 0.5 - p.z) <= PLACE_RADIUS + 1;
  }
  return evaluatePlacement(
    p,
    vx,
    vy,
    vz,
    item,
    ctx.getBlock,
    ctx.inWorldBounds,
    ctx.getWaterSourceCount()
  ).ok;
}

export function isVoxelInMineRange(
  getBlock: (x: number, y: number, z: number) => BlockType,
  p: PlayerState | null,
  voxel: { x: number; y: number; z: number }
): boolean {
  if (!p || voxel.y <= 0) return false;
  const block = getBlock(voxel.x, voxel.y, voxel.z);
  if (block === 'air' || block === 'water_flow') return false;
  return (
    Math.hypot(
      voxel.x + 0.5 - p.x,
      voxel.y + 0.5 - (p.y + PLAYER_HEIGHT * 0.5),
      voxel.z + 0.5 - p.z
    ) <= MINE_RADIUS
  );
}

export function resolvePlacementRotation(
  ctx: PlacementQueryContext,
  target: { x: number; y: number; z: number },
  p: PlayerState,
  item: ItemType,
  buildDownMode: boolean,
  ghostRotationOffset: BlockRotation
): BlockRotation {
  const auto = computeAutoBlockRotation(
    item,
    target.x,
    target.y,
    target.z,
    p.yaw,
    buildDownMode,
    ctx.getBlock,
    ctx.getBlockRotation
  );
  return ((auto + ghostRotationOffset) % 4) as BlockRotation;
}
