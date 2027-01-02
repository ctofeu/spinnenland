import { isSolidBlock } from '@shared/constants';
import type { BlockType } from '@shared/types';

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export type BlockGetter = (x: number, y: number, z: number) => BlockType;

/** Solid blocks AND tree canopies (`leaves`) can visually obstruct the camera sightline. */
export function isCameraBlockingBlock(block: BlockType): boolean {
  return isSolidBlock(block) || block === 'leaves';
}

function isHardCollisionBlock(block: BlockType): boolean {
  return isSolidBlock(block) && block !== 'cloud';
}

export interface CameraOcclusionOptions {
  /** Front: stop well before player along camera->player ray (blocks behind/beside stay opaque). */
  frontMargin?: number;
  /** Front: spring-arm minimum distance when pulled in by a wall. */
  springArmMinDist?: number;
  /** Front: spring-arm wall backoff distance. */
  springArmBackoff?: number;
  /** Back: rear clearance behind player target / wall margin. */
  backClearance?: number;
  /** Top: overhead ceiling cutaway max dy above player feet. */
  topMaxDy?: number;
  /** Top: minimum adjacent solid side walls to trigger cave/interior ceiling fade. */
  caveWallThreshold?: number;
  /** Top/Sides: peephole radius when fading tree leaves. */
  foliageRadius?: number;
  /** Left: horizontal ray offset toward camera-left. */
  leftOffset?: number;
  /** Right: horizontal ray offset toward camera-right. */
  rightOffset?: number;
  /** Bottom: floor protection offset relative to player feet (`minY + bottomMargin`). */
  bottomMargin?: number;
}

/**
 * Finds voxels tightly between the camera and player so only genuine occluders fade away.
 * All 6 directions (front, back, top, left, right, bottom) are configurable via `opts`.
 */
export function computeOccludingVoxelsCore(
  playerPos: Vec3Like,
  camPos: Vec3Like,
  camYaw: number,
  getBlock: BlockGetter,
  opts: CameraOcclusionOptions = {}
): Set<string> {
  const out = new Set<string>();
  const minY = Math.floor(playerPos.y) + (opts.bottomMargin ?? 0);
  const baseMinY = Math.floor(playerPos.y);
  const px = Math.floor(playerPos.x);
  const pz = Math.floor(playerPos.z);
  const topMaxDy = Math.max(1, Math.round(opts.topMaxDy ?? 3));
  const caveWallThreshold = Math.max(1, Math.round(opts.caveWallThreshold ?? 2));
  const foliageRadius = Math.max(0, Math.round(opts.foliageRadius ?? 1));
  const leftOffset = Math.max(0, opts.leftOffset ?? 0.2);
  const rightOffset = Math.max(0, opts.rightOffset ?? 0.2);
  const frontMargin = Math.max(0.05, opts.frontMargin ?? 0.65);

  // Strict enclosed-interior / cave detection: ceiling directly overhead AND >= threshold solid side walls
  let hasCeiling = false;
  for (let dy = 2; dy <= Math.max(4, topMaxDy + 1); dy++) {
    if (isHardCollisionBlock(getBlock(px, baseMinY + dy, pz))) {
      hasCeiling = true;
      break;
    }
  }
  let wallCount = 0;
  if (hasCeiling) {
    const cardinals: [number, number][] = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const [dx, dz] of cardinals) {
      if (
        isHardCollisionBlock(getBlock(px + dx, baseMinY + 1, pz + dz)) ||
        isHardCollisionBlock(getBlock(px + dx, baseMinY + 2, pz + dz))
      ) {
        wallCount++;
      }
    }
  }
  const inCave = hasCeiling && wallCount >= caveWallThreshold;

  // Camera-right horizontal unit vector (perpendicular to camera forward on XZ plane)
  const rightX = Math.cos(camYaw);
  const rightZ = -Math.sin(camYaw);
  const sampleTargets: Vec3Like[] = [
    { x: playerPos.x, y: playerPos.y + 0.78, z: playerPos.z },
    { x: playerPos.x + rightX * rightOffset, y: playerPos.y + 0.8, z: playerPos.z + rightZ * rightOffset },
    { x: playerPos.x - rightX * leftOffset, y: playerPos.y + 0.8, z: playerPos.z - rightZ * leftOffset },
  ];

  const step = 0.3;
  for (const tgt of sampleTargets) {
    const vx = tgt.x - camPos.x;
    const vy = tgt.y - camPos.y;
    const vz = tgt.z - camPos.z;
    const len = Math.hypot(vx, vy, vz);
    if (len < Math.max(0.4, frontMargin + 0.2)) continue;
    const dx = vx / len;
    const dy = vy / len;
    const dz = vz / len;

    // Stop before player (`len - frontMargin`) so blocks right beside/behind the player stay opaque
    const maxD = len - frontMargin;
    for (let d = 0.25; d < maxD; d += step) {
      const sx = Math.floor(camPos.x + dx * d);
      const sy = Math.floor(camPos.y + dy * d);
      const sz = Math.floor(camPos.z + dz * d);
      if (sy < minY) continue;
      const b = getBlock(sx, sy, sz);
      if (!isCameraBlockingBlock(b)) continue;
      out.add(`${sx},${sy},${sz}`);
      if (b === 'leaves' && foliageRadius > 0) {
        // Widen peephole slightly inside foliage ONLY (never fades neighboring walls!)
        for (let ox = -foliageRadius; ox <= foliageRadius; ox++) {
          for (let oz = -foliageRadius; oz <= foliageRadius; oz++) {
            if (ox === 0 && oz === 0) continue;
            if (getBlock(sx + ox, sy, sz + oz) === 'leaves') {
              out.add(`${sx + ox},${sy},${sz + oz}`);
            }
          }
        }
      }
    }
  }

  // Also fade any leaves right around the camera lens itself
  if (foliageRadius > 0) {
    const camIx = Math.floor(camPos.x);
    const camIy = Math.floor(camPos.y);
    const camIz = Math.floor(camPos.z);
    for (let ox = -foliageRadius; ox <= foliageRadius; ox++) {
      for (let oy = -foliageRadius; oy <= foliageRadius; oy++) {
        for (let oz = -foliageRadius; oz <= foliageRadius; oz++) {
          if (getBlock(camIx + ox, camIy + oy, camIz + oz) === 'leaves') {
            out.add(`${camIx + ox},${camIy + oy},${camIz + oz}`);
          }
        }
      }
    }
  }

  // In true enclosed caves/interiors, only fade overhead ceiling directly above player + back clearance steps toward camera
  if (inCave) {
    const toCamX = camPos.x - playerPos.x;
    const toCamZ = camPos.z - playerPos.z;
    const toCamLen = Math.hypot(toCamX, toCamZ) || 1;
    const stepX = Math.round(toCamX / toCamLen);
    const stepZ = Math.round(toCamZ / toCamLen);
    const backSteps = Math.max(0, Math.round(opts.backClearance ?? 0.65));
    for (let dy = 2; dy <= topMaxDy; dy++) {
      const cy = baseMinY + dy;
      if (isHardCollisionBlock(getBlock(px, cy, pz))) {
        out.add(`${px},${cy},${pz}`);
      }
      for (let bs = 1; bs <= backSteps; bs++) {
        if ((stepX !== 0 || stepZ !== 0) && isHardCollisionBlock(getBlock(px + stepX * bs, cy, pz + stepZ * bs))) {
          out.add(`${px + stepX * bs},${cy},${pz + stepZ * bs}`);
        }
      }
    }
  }

  return out;
}

/** Computes spring-arm pulled-in distance so the camera avoids sitting inside solid terrain/walls. */
export function computeSpringArmDistance(
  origin: Vec3Like,
  idealCam: Vec3Like,
  desiredDist: number,
  getBlock: BlockGetter,
  minDist = 2.3,
  wallBackoff = 0.55
): number {
  const vx = idealCam.x - origin.x;
  const vy = idealCam.y - origin.y;
  const vz = idealCam.z - origin.z;
  const len = Math.hypot(vx, vy, vz);
  if (len < 0.2) return desiredDist;
  const dx = vx / len;
  const dy = vy / len;
  const dz = vz / len;

  for (let d = 0.5; d <= len; d += 0.25) {
    const sx = Math.floor(origin.x + dx * d);
    const sy = Math.floor(origin.y + dy * d);
    const sz = Math.floor(origin.z + dz * d);
    if (isHardCollisionBlock(getBlock(sx, sy, sz))) {
      return Math.max(minDist, Math.min(desiredDist, d - wallBackoff));
    }
  }
  return desiredDist;
}

/** Scores how obstructed a candidate camera orbit angle is (0 = completely clear sightline). */
export function scoreCameraSightline(
  target: Vec3Like,
  yaw: number,
  pitch: number,
  dist: number,
  getBlock: BlockGetter
): number {
  const horiz = Math.cos(pitch) * dist;
  const camX = target.x + Math.sin(yaw) * horiz;
  const rawCamY = target.y + Math.sin(pitch) * dist;
  const camY = Math.max(rawCamY, Math.max(1.25, target.y - 0.35));
  const camZ = target.z + Math.cos(yaw) * horiz;

  let score = 0;
  // Penalize camera lens sitting directly inside foliage or solid rock
  const lensBlock = getBlock(Math.floor(camX), Math.floor(camY), Math.floor(camZ));
  if (isHardCollisionBlock(lensBlock)) score += 6;
  else if (lensBlock === 'leaves') score += 4;

  const vx = camX - target.x;
  const vy = camY - (target.y + 0.15);
  const vz = camZ - target.z;
  const len = Math.hypot(vx, vy, vz);
  if (len < 0.5) return score;
  const dx = vx / len;
  const dy = vy / len;
  const dz = vz / len;

  for (let d = 0.7; d < len; d += 0.4) {
    const b = getBlock(
      Math.floor(target.x + dx * d),
      Math.floor(target.y + 0.15 + dy * d),
      Math.floor(target.z + dz * d)
    );
    if (isHardCollisionBlock(b)) score += 3;
    else if (b === 'leaves') score += 1.5;
  }
  return score;
}

const DEMO_YAW_OFFSETS = [
  0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4, 1.8, -1.8, 2.25, -2.25, 2.7, -2.7, Math.PI,
];

function wrapAngleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Finds the nearest unobstructed camera yaw around `nominalYaw` for calm Demo framing. */
export function findClearDemoYaw(
  target: Vec3Like,
  nominalYaw: number,
  currentYaw: number,
  pitch: number,
  dist: number,
  getBlock: BlockGetter
): { yaw: number; cleared: boolean } {
  const nominalScore = scoreCameraSightline(target, nominalYaw, pitch, dist, getBlock);
  if (nominalScore === 0) {
    return { yaw: nominalYaw, cleared: true };
  }
  let bestYaw = nominalYaw;
  let bestCost = nominalScore * 10 + Math.abs(wrapAngleDiff(nominalYaw, currentYaw));
  for (const off of DEMO_YAW_OFFSETS) {
    const cand = nominalYaw + off;
    const s = scoreCameraSightline(target, cand, pitch, dist, getBlock);
    const cost = s * 10 + Math.abs(wrapAngleDiff(cand, currentYaw)) * 0.8 + Math.abs(off) * 0.4;
    if (cost < bestCost) {
      bestCost = cost;
      bestYaw = cand;
    }
  }
  return { yaw: bestYaw, cleared: false };
}

/**
 * Converts analog stick / directional inputs (stickX: right +, stickY: forward +)
 * strictly relative to the figure's facing direction (playerYaw), independent of camera yaw.
 */
export function computeBalloonFacingMoveVec(
  playerYaw: number,
  stickX: number,
  stickY: number
): { dx: number; dz: number } {
  const fwdX = Math.sin(playerYaw);
  const fwdZ = Math.cos(playerYaw);
  const rightX = -fwdZ;
  const rightZ = fwdX;
  return {
    dx: fwdX * stickY + rightX * stickX,
    dz: fwdZ * stickY + rightZ * stickX,
  };
}
