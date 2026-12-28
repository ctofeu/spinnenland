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

/**
 * Finds voxels tightly between the camera and player so only genuine occluders fade away.
 * - Uses camera-relative horizontal offsets (±0.20 * camRight) instead of world ±X.
 * - Only enters `inCave` when truly enclosed (ceiling + ≥2 adjacent solid side walls).
 * - Fades tree `leaves` directly on the sightline or hugging the camera lens.
 */
export function computeOccludingVoxelsCore(
  playerPos: Vec3Like,
  camPos: Vec3Like,
  camYaw: number,
  getBlock: BlockGetter
): Set<string> {
  const out = new Set<string>();
  const minY = Math.floor(playerPos.y);
  const px = Math.floor(playerPos.x);
  const pz = Math.floor(playerPos.z);

  // Strict enclosed-interior / cave detection: ceiling directly overhead AND >= 2 solid side walls
  let hasCeiling = false;
  for (let dy = 2; dy <= 4; dy++) {
    if (isHardCollisionBlock(getBlock(px, minY + dy, pz))) {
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
        isHardCollisionBlock(getBlock(px + dx, minY + 1, pz + dz)) ||
        isHardCollisionBlock(getBlock(px + dx, minY + 2, pz + dz))
      ) {
        wallCount++;
      }
    }
  }
  const inCave = hasCeiling && wallCount >= 2;

  // Camera-right horizontal unit vector (perpendicular to camera forward on XZ plane)
  const rightX = Math.cos(camYaw);
  const rightZ = -Math.sin(camYaw);
  const sampleTargets: Vec3Like[] = [
    { x: playerPos.x, y: playerPos.y + 0.78, z: playerPos.z },
    { x: playerPos.x + rightX * 0.2, y: playerPos.y + 0.8, z: playerPos.z + rightZ * 0.2 },
    { x: playerPos.x - rightX * 0.2, y: playerPos.y + 0.8, z: playerPos.z - rightZ * 0.2 },
  ];

  const step = 0.3;
  for (const tgt of sampleTargets) {
    const vx = tgt.x - camPos.x;
    const vy = tgt.y - camPos.y;
    const vz = tgt.z - camPos.z;
    const len = Math.hypot(vx, vy, vz);
    if (len < 0.85) continue;
    const dx = vx / len;
    const dy = vy / len;
    const dz = vz / len;

    // Stop well before player (len - 0.65) so blocks right beside/behind the player stay opaque
    for (let d = 0.25; d < len - 0.65; d += step) {
      const sx = Math.floor(camPos.x + dx * d);
      const sy = Math.floor(camPos.y + dy * d);
      const sz = Math.floor(camPos.z + dz * d);
      if (sy < minY) continue;
      const b = getBlock(sx, sy, sz);
      if (!isCameraBlockingBlock(b)) continue;
      out.add(`${sx},${sy},${sz}`);
      if (b === 'leaves') {
        // Widen peephole slightly inside foliage ONLY (never fades neighboring walls!)
        for (let ox = -1; ox <= 1; ox++) {
          for (let oz = -1; oz <= 1; oz++) {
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
  const camIx = Math.floor(camPos.x);
  const camIy = Math.floor(camPos.y);
  const camIz = Math.floor(camPos.z);
  for (let ox = -1; ox <= 1; ox++) {
    for (let oy = -1; oy <= 1; oy++) {
      for (let oz = -1; oz <= 1; oz++) {
        if (getBlock(camIx + ox, camIy + oy, camIz + oz) === 'leaves') {
          out.add(`${camIx + ox},${camIy + oy},${camIz + oz}`);
        }
      }
    }
  }

  // In true enclosed caves/interiors, only fade overhead ceiling directly above player + 1 step toward camera
  if (inCave) {
    const toCamX = camPos.x - playerPos.x;
    const toCamZ = camPos.z - playerPos.z;
    const toCamLen = Math.hypot(toCamX, toCamZ) || 1;
    const stepX = Math.round(toCamX / toCamLen);
    const stepZ = Math.round(toCamZ / toCamLen);
    for (let dy = 2; dy <= 3; dy++) {
      const cy = minY + dy;
      if (isHardCollisionBlock(getBlock(px, cy, pz))) {
        out.add(`${px},${cy},${pz}`);
      }
      if ((stepX !== 0 || stepZ !== 0) && isHardCollisionBlock(getBlock(px + stepX, cy, pz + stepZ))) {
        out.add(`${px + stepX},${cy},${pz + stepZ}`);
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
  minDist = 2.3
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
      return Math.max(minDist, Math.min(desiredDist, d - 0.55));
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
