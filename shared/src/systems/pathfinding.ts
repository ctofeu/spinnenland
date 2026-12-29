import { WORLD_HEIGHT, isSolidBlock } from '../constants';
import type { BlockType } from '../types';

export interface PathfindingContext {
  readonly worldWidthX: number;
  readonly worldWidthZ: number;
  getBlock(x: number, y: number, z: number): BlockType;
  isColumnBlockedIgnoringDoors(x: number, feetY: number, z: number): boolean;
  hasFloorAt(x: number, feetY: number, z: number): boolean;
  isWaterAt(x: number, y: number, z: number): boolean;
}

/**
 * Local bounded A* pathfinder with closed-door transparency, diagonal corner protection,
 * gentle wall-hugging avoidance, and water penalty.
 */
export function findLocalPlayerPath(
  ctx: PathfindingContext,
  startX: number,
  startY: number,
  startZ: number,
  goalX: number,
  goalZ: number
): { x: number; y: number; z: number }[] | null {
  const sx = Math.floor(startX);
  const sy = Math.max(1, Math.floor(startY + 0.05));
  const sz = Math.floor(startZ);
  let gx = Math.floor(goalX);
  let gz = Math.floor(goalZ);

  const maxRadius = 22;
  const maxExpansions = 420;
  const rawGoalDist = Math.hypot(gx - sx, gz - sz);
  if (rawGoalDist > maxRadius - 2) {
    const scale = 18 / rawGoalDist;
    gx = Math.max(1, Math.min(ctx.worldWidthX - 2, Math.round(sx + (gx - sx) * scale)));
    gz = Math.max(1, Math.min(ctx.worldWidthZ - 2, Math.round(sz + (gz - sz) * scale)));
  }
  const keyOf = (x: number, z: number) => `${x},${z}`;

  const resolveWalkableY = (nx: number, fromY: number, nz: number): number | null => {
    if (nx < 0 || nx >= ctx.worldWidthX || nz < 0 || nz >= ctx.worldWidthZ) return null;
    const cx = nx + 0.5;
    const cz = nz + 0.5;
    if (
      !ctx.isColumnBlockedIgnoringDoors(cx, fromY, cz) &&
      (ctx.hasFloorAt(cx, fromY, cz) || ctx.isWaterAt(cx, fromY, cz))
    ) {
      return fromY;
    }
    const upY = fromY + 1;
    if (
      upY < WORLD_HEIGHT - 1 &&
      !ctx.isColumnBlockedIgnoringDoors(cx, upY, cz) &&
      (ctx.hasFloorAt(cx, upY, cz) || ctx.isWaterAt(cx, upY, cz)) &&
      !isSolidBlock(ctx.getBlock(nx, fromY + 2, nz))
    ) {
      return upY;
    }
    const downY = fromY - 1;
    if (
      downY >= 1 &&
      !ctx.isColumnBlockedIgnoringDoors(cx, downY, cz) &&
      (ctx.hasFloorAt(cx, downY, cz) || ctx.isWaterAt(cx, downY, cz))
    ) {
      return downY;
    }
    return null;
  };

  interface Node {
    x: number;
    y: number;
    z: number;
    g: number;
    f: number;
    parent: string | null;
  }

  const startKey = keyOf(sx, sz);
  const open = new Map<string, Node>();
  const closed = new Map<string, Node>();
  open.set(startKey, {
    x: sx,
    y: sy,
    z: sz,
    g: 0,
    f: Math.hypot(gx - sx, gz - sz),
    parent: null,
  });

  let bestFallback: Node | null = null;
  let bestFallbackDist = Math.hypot(gx - sx, gz - sz);

  const dirs: [number, number, number][] = [
    [1, 0, 1.0],
    [-1, 0, 1.0],
    [0, 1, 1.0],
    [0, -1, 1.0],
    [1, 1, 1.414],
    [1, -1, 1.414],
    [-1, 1, 1.414],
    [-1, -1, 1.414],
  ];

  let expansions = 0;
  let goalNode: Node | null = null;

  while (open.size > 0 && expansions < maxExpansions) {
    let curKey = '';
    let cur: Node | null = null;
    for (const [k, n] of open.entries()) {
      if (!cur || n.f < cur.f) {
        cur = n;
        curKey = k;
      }
    }
    if (!cur) break;
    open.delete(curKey);
    closed.set(curKey, cur);
    expansions++;

    const distGoal = Math.hypot(gx - cur.x, gz - cur.z);
    if (cur.x === gx && cur.z === gz) {
      goalNode = cur;
      break;
    }
    if (curKey !== startKey && distGoal < bestFallbackDist && distGoal < Math.hypot(gx - sx, gz - sz) - 0.5) {
      bestFallbackDist = distGoal;
      bestFallback = cur;
    }

    for (const [dx, dz, stepCost] of dirs) {
      const nx = cur.x + dx;
      const nz = cur.z + dz;
      if (Math.abs(nx - sx) > maxRadius || Math.abs(nz - sz) > maxRadius) continue;
      const nk = keyOf(nx, nz);
      if (closed.has(nk)) continue;

      const ny = resolveWalkableY(nx, cur.y, nz);
      if (ny === null) continue;

      if (dx !== 0 && dz !== 0) {
        if (resolveWalkableY(cur.x + dx, cur.y, cur.z) === null || resolveWalkableY(cur.x, cur.y, cur.z + dz) === null) {
          continue;
        }
      }

      const waterPenalty = ctx.isWaterAt(nx + 0.5, ny, nz + 0.5) ? 1.6 : 0;
      const elevPenalty = ny !== cur.y ? 0.35 : 0;
      let adjWalls = 0;
      const wallNeighbors: [number, number][] = [
        [nx + 1, nz],
        [nx - 1, nz],
        [nx, nz + 1],
        [nx, nz - 1],
      ];
      for (const [wx, wz] of wallNeighbors) {
        const wb0 = ctx.getBlock(wx, ny, wz);
        const wb1 = ctx.getBlock(wx, ny + 1, wz);
        if ((isSolidBlock(wb0) && wb0 !== 'wood_door') || (isSolidBlock(wb1) && wb1 !== 'wood_door')) {
          adjWalls++;
        }
      }
      const wallPenalty = adjWalls * 0.18;
      const g = cur.g + stepCost + waterPenalty + elevPenalty + wallPenalty;
      const existing = open.get(nk);
      if (!existing || g < existing.g) {
        open.set(nk, {
          x: nx,
          y: ny,
          z: nz,
          g,
          f: g + Math.hypot(gx - nx, gz - nz),
          parent: curKey,
        });
      }
    }
  }

  const endNode = goalNode ?? bestFallback;
  if (!endNode) return null;

  const out: { x: number; y: number; z: number }[] = [];
  let trace: Node | undefined = endNode;
  while (trace && trace.parent !== null) {
    out.push({ x: trace.x + 0.5, y: trace.y, z: trace.z + 0.5 });
    trace = closed.get(trace.parent);
  }
  out.reverse();
  if (out.length === 0) return null;
  if (goalNode) {
    out[out.length - 1] = { x: goalX, y: endNode.y, z: goalZ };
  }
  return out;
}
