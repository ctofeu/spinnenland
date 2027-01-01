import {
  MAX_WATER_SOURCES,
  PLACEABLE_BLOCK_ITEMS,
  PLAYER_HEIGHT,
  PLACE_RADIUS,
  isBlockReplaceable,
  isFlowerBlock,
  isSolidBlock,
} from '../constants';
import type {
  BlockRotation,
  BlockType,
  ItemType,
  PlacementCheckResult,
  PlayerState,
} from '../types';

export function isDualActionTarget(block: BlockType): boolean {
  return (
    block === 'ladder' ||
    block === 'rope' ||
    block === 'water' ||
    block === 'sleeping_bag' ||
    block === 'wood_door' ||
    block === 'flower_vase' ||
    block === 'glow_mushroom' ||
    isFlowerBlock(block)
  );
}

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
    if (getBlock(ix, iy - 1, iz) === 'ladder') return getRotation(ix, iy - 1, iz);
    if (getBlock(ix, iy + 1, iz) === 'ladder') return getRotation(ix, iy + 1, iz);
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
    const horizDirs: [number, number][] = [
      [0, 1],
      [1, 0],
      [0, -1],
      [-1, 0],
    ];
    for (const [dx, dz] of horizDirs) {
      if (getBlock(ix + dx, iy, iz + dz) === 'wood_stairs') {
        return getRotation(ix + dx, iy, iz + dz);
      }
    }
    for (const [dx, dz] of horizDirs) {
      if (getBlock(ix + dx, iy - 1, iz + dz) === 'wood_stairs') {
        return getRotation(ix + dx, iy - 1, iz + dz);
      }
      if (getBlock(ix + dx, iy + 1, iz + dz) === 'wood_stairs') {
        return getRotation(ix + dx, iy + 1, iz + dz);
      }
    }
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
    return (buildDown ? ((facingCardinal + 2) % 4) : facingCardinal) as BlockRotation;
  }

  return 0;
}

/**
 * Pure placement validator shared identically by server/simulation and client ghost preview.
 * Pillar-lift ONLY applies when placing directly into the player's exact feet voxel.
 */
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

  if (incoming === 'sapling') {
    const below = iy > 0 ? getBlock(ix, iy - 1, iz) : 'air';
    if (below !== 'grass' && below !== 'dirt') {
      return { ok: false, reason: 'occupied' };
    }
  }

  if (incoming === 'wood_door') {
    if (!inBounds(ix, iy + 1, iz) || !isBlockReplaceable(getBlock(ix, iy + 1, iz), 'wood_door')) {
      return { ok: false, reason: 'occupied' };
    }
  }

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

  if (incoming === 'water' && current !== 'water' && waterSourceCount >= MAX_WATER_SOURCES) {
    return { ok: false, reason: 'water_source_limit' };
  }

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
