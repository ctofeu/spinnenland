import { DEFAULT_WORLD_CONFIG, type WorldConfig } from '../config/worldConfig';
import {
  BALLOON_ROPE_DROP,
  BALLOON_SPECS,
  CLIMB_SPEED,
  JUMP_HORIZONTAL_SPEED,
  MAX_PLAYER_INSECTS,
  PLAYER_HEIGHT,
  PLAYER_TURN_SPEED,
  WADE_SPEED,
  WORLD_HEIGHT,
  isSolidBlock,
} from '../constants';
import type {
  AirTrick,
  Balloon,
  BlockType,
  BoomerangProjectile,
  NightBalloonState,
  PlayerState,
  SimEvent,
  WorldSpider,
} from '../types';

import { findLocalPlayerPath } from './pathfinding';
export { updateBalloon, updateBoomerang } from './balloonSystem';

export interface PlayerPhysicsContext {
  worldWidthX: number;
  worldWidthZ: number;
  simTimeMs: number;
  dayCount: number;
  nightBalloon: NightBalloonState | null;
  config?: WorldConfig;
  players: Map<string, PlayerState>;
  worldSpiders: Map<string, WorldSpider>;
  balloons: Map<string, Balloon>;
  boomerangs: Map<string, BoomerangProjectile>;
  blockRotations: Map<string, number>;
  moveDirByPlayer: Map<string, { dx: number; dz: number; preserveYaw?: boolean; forward?: number; turn?: number; facingYaw?: number }>;
  movePathByPlayer: Map<string, { x: number; y: number; z: number }[]>;
  moveOptsByPlayer: Map<string, { speedScale: number; avoidChasms: boolean; allowChasmDrop?: boolean }>;
  move3dByPlayer: Map<string, { dx: number; dy: number; dz: number; expiresAtMs: number | null; facingYaw?: number }>;
  flightVelByPlayer: Map<string, { vx: number; vy: number; vz: number }>;
  jumpDirByPlayer: Map<string, { x: number; z: number }>;
  lastNoFanAlertMs: Map<string, number>;
  pendingEvents: SimEvent[];
  getBlock: (x: number, y: number, z: number) => BlockType;
  findFloorBelow: (x: number, z: number, maxBlockY: number, includeLeaves?: boolean) => number;
  findSurfaceY: (x: number, z: number) => number;
  isColumnBlocked: (x: number, feetY: number, z: number) => boolean;
  isColumnBlockedIgnoringDoors: (x: number, feetY: number, z: number) => boolean;
  isDoorOpenAt: (ix: number, iy: number, iz: number) => boolean;
  setDoorOpen: (playerId: string, ix: number, iy: number, iz: number, open: boolean) => void;
  autoOpenedDoorsByPlayer: Map<string, { x: number; y: number; z: number }[]>;
  hasSolidFloorAt: (x: number, feetY: number, z: number) => boolean;
  hasFloorAt: (x: number, feetY: number, z: number) => boolean;
  isLadderAt: (x: number, y: number, z: number) => boolean;
  isWaterAt: (x: number, y: number, z: number) => boolean;
  getTopWaterSurfaceY: (x: number, startY: number, z: number) => number;
  getPlayerInsectCount: (playerId: string) => number;
}

export function getTrampolineCenter(
  ctx: PlayerPhysicsContext,
  ix: number,
  iy: number,
  iz: number
): { cx: number; cz: number } {
  const corner = ctx.blockRotations.get(`${ix},${iy},${iz}`) ?? 0;
  if (corner === 1) return { cx: ix, cz: iz + 1 };
  if (corner === 2) return { cx: ix, cz: iz };
  if (corner === 3) return { cx: ix + 1, cz: iz };
  return { cx: ix + 1, cz: iz + 1 };
}

export function triggerAirTrickNow(
  ctx: PlayerPhysicsContext,
  player: PlayerState,
  trick: AirTrick
): void {
  const seq = (player.airTrickSeq ?? 0) + 1;
  player.airTrick = trick;
  player.airTrickSeq = seq;
  player.pendingAirTrick = null;
  player.vy = Math.max(player.vy, 1.0);
  ctx.pendingEvents.push({ type: 'trickPerformed', playerId: player.id, trick });
}

export function dismountBalloon(ctx: PlayerPhysicsContext, player: PlayerState): void {
  if (!player.ridingBalloonId) return;
  const balloon = ctx.balloons.get(player.ridingBalloonId);
  if (balloon && balloon.riderId === player.id) {
    // Pack the player's own balloon neatly back into inventory on dismount / landing!
    player.inventory.silk_balloon = (player.inventory.silk_balloon ?? 0) + 1;
    ctx.balloons.delete(balloon.id);
    ctx.pendingEvents.push({
      type: 'balloonCollected',
      playerId: player.id,
      kind: balloon.kind,
    });
  }
  ctx.move3dByPlayer.delete(player.id);
  ctx.flightVelByPlayer.delete(player.id);
  player.ridingBalloonId = null;
  player.vy = 0;
}

export function updatePlayerPhysics(
  ctx: PlayerPhysicsContext,
  player: PlayerState,
  dtSec: number
): void {
  // Riding a balloon: silky-smooth velocity-lerped 3D steering (no damage ever)
  if (player.ridingBalloonId) {
    player.gliding = false;
    const balloon = ctx.balloons.get(player.ridingBalloonId);
    if (!balloon) {
      player.ridingBalloonId = null;
      ctx.flightVelByPlayer.delete(player.id);
    } else {
      const spec = BALLOON_SPECS[balloon.kind];
      let dx = 0;
      let dy = 0;
      let dz = 0;
      let flightFacingYaw: number | undefined;
      const m3 = ctx.move3dByPlayer.get(player.id);
      if (m3 && (m3.expiresAtMs === null || ctx.simTimeMs < m3.expiresAtMs)) {
        dx = m3.dx;
        dy = m3.dy;
        dz = m3.dz;
        flightFacingYaw = m3.facingYaw;
      } else if (m3 && m3.expiresAtMs !== null && ctx.simTimeMs >= m3.expiresAtMs) {
        ctx.move3dByPlayer.delete(player.id);
      }
      if (flightFacingYaw !== undefined) {
        let yawDiff = flightFacingYaw - player.yaw;
        while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
        while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
        player.yaw += yawDiff * Math.min(1, dtSec * 8.0);
      }

      // Combine horizontal WASD/moveDir simultaneously with vertical move3d!
      const hd = ctx.moveDirByPlayer.get(player.id);
      if (hd) {
        if (hd.facingYaw !== undefined) {
          player.yaw = hd.facingYaw;
        }
        // Turning with A/D works freely inside the balloon even without a Silk Fan!
        if (hd.turn) {
          player.yaw += hd.turn * PLAYER_TURN_SPEED * dtSec;
        }
        if (Math.abs(dx) < 0.01 && Math.abs(dz) < 0.01) {
          if (hd.forward !== undefined && Math.abs(hd.forward) > 0.01) {
            dx = Math.sin(player.yaw) * hd.forward;
            dz = Math.cos(player.yaw) * hd.forward;
          } else if (Math.abs(hd.dx) > 0.01 || Math.abs(hd.dz) > 0.01) {
            dx = hd.dx;
            dz = hd.dz;
          }
        }
      }

      // Horizontal air steering requires a spider-woven Silk Fan (vertical up/down always works)
      const hasFan = (player.inventory.silk_fan ?? 0) >= 1;
      let hasHoriz = Math.abs(dx) > 0.01 || Math.abs(dz) > 0.01;
      if (hasHoriz && !hasFan) {
        dx = 0;
        dz = 0;
        hasHoriz = false;
        const lastAlert = ctx.lastNoFanAlertMs.get(player.id) ?? -9999;
        if (ctx.simTimeMs - lastAlert >= 1000) {
          ctx.lastNoFanAlertMs.set(player.id, ctx.simTimeMs);
          ctx.pendingEvents.push({
            type: 'rejected',
            playerId: player.id,
            action: 'flyHorizontal',
            reason: 'no_fan',
          });
        }
      }

      const hasManualInput = hasHoriz || Math.abs(dy) > 0.01;

      let targetVx = 0;
      let targetVz = 0;
      if (hasHoriz) {
        const len = Math.hypot(dx, dz);
        dx /= len;
        dz /= len;
        // Align flight facing smoothly with camera direction when moving horizontally
        const flightSpeed = ctx.config?.balloonFlightSpeed ?? spec.flightSpeed;
        targetVx = dx * flightSpeed;
        targetVz = dz * flightSpeed;
      }
      const targetVy = dy > 0.01 ? spec.ascentSpeed * 1.15 : dy < -0.01 ? -spec.descentSpeed * 1.15 : 0;

      let vel = ctx.flightVelByPlayer.get(player.id);
      if (!vel) {
        vel = { vx: 0, vy: 0, vz: 0 };
        ctx.flightVelByPlayer.set(player.id, vel);
      }
      const horizBlend = Math.min(1, dtSec * (hasHoriz ? 7.5 : 5.0));
      const vertBlend = Math.min(1, dtSec * (Math.abs(dy) > 0.01 ? 7.5 : 5.5));
      vel.vx += (targetVx - vel.vx) * horizBlend;
      vel.vy += (targetVy - vel.vy) * vertBlend;
      vel.vz += (targetVz - vel.vz) * horizBlend;

      if (Math.abs(vel.vx) > 0.01 || Math.abs(vel.vz) > 0.01) {
        const nx = Math.max(0.5, Math.min(ctx.worldWidthX - 0.5, balloon.x + vel.vx * dtSec));
        const nz = Math.max(0.5, Math.min(ctx.worldWidthZ - 0.5, balloon.z + vel.vz * dtSec));
        const rideFeetY = Math.max(1, balloon.y - BALLOON_ROPE_DROP);
        if (!ctx.isColumnBlocked(nx, rideFeetY, nz)) {
          balloon.x = nx;
          balloon.z = nz;
          balloon.anchorX = nx;
          balloon.anchorZ = nz;
        } else if (!ctx.isColumnBlocked(nx, rideFeetY, balloon.z)) {
          balloon.x = nx;
          balloon.anchorX = nx;
          vel.vz = 0;
        } else if (!ctx.isColumnBlocked(balloon.x, rideFeetY, nz)) {
          balloon.z = nz;
          balloon.anchorZ = nz;
          vel.vx = 0;
        } else {
          vel.vx = 0;
          vel.vz = 0;
        }
      }

      const groundBelow = ctx.findFloorBelow(
        balloon.x,
        balloon.z,
        Math.floor(balloon.y - PLAYER_HEIGHT),
        false
      );
      const maxBalloonY = Math.min(WORLD_HEIGHT - 1.2, groundBelow + spec.maxHeightOffset + 1.9);
      const minBalloonY = groundBelow + BALLOON_ROPE_DROP;

      if (hasManualInput) {
        balloon.active = false;
      }

      if (!balloon.active) {
        const nextBy = Math.max(minBalloonY, Math.min(maxBalloonY, balloon.y + vel.vy * dtSec));
        balloon.y = nextBy;
        balloon.anchorY = Math.max(1, groundBelow);
        if (dy < -0.01 && balloon.y <= minBalloonY + 0.06) {
          player.x = balloon.x;
          player.z = balloon.z;
          player.y = groundBelow;
          player.onGround = true;
          player.vy = 0;
          ctx.move3dByPlayer.delete(player.id);
          ctx.flightVelByPlayer.delete(player.id);
          dismountBalloon(ctx, player);
          return;
        }
      }

      player.x = balloon.x;
      player.z = balloon.z;
      player.y = Math.max(1, balloon.y - BALLOON_ROPE_DROP);
      player.onGround = false;
      player.moving = hasHoriz || Math.hypot(vel.vx, vel.vz) > 0.2;
      return;
    }
  }

  // Active diving (Q/Shift/PageDown) in deep water (>= 2 blocks deep); calm surface floating otherwise
  const feetWater = ctx.isWaterAt(player.x, player.y + 0.15, player.z);
  const headWater = ctx.isWaterAt(player.x, player.y + PLAYER_HEIGHT - 0.1, player.z);
  const waterBelow = ctx.isWaterAt(player.x, player.y - 0.15, player.z);
  player.inWater = feetWater || waterBelow;

  // Compute contiguous column depth at the player's position
  let waterDepth = 0;
  let topWaterY = player.y;
  if (player.inWater) {
    const startCheckY = feetWater ? player.y + 0.15 : player.y - 0.15;
    topWaterY = ctx.getTopWaterSurfaceY(player.x, startCheckY, player.z);
    for (let cy = topWaterY; cy >= 0; cy--) {
      if (ctx.isWaterAt(player.x, cy + 0.5, player.z)) {
        waterDepth++;
      } else {
        break;
      }
    }
  }

  const m3DiveRaw = ctx.move3dByPlayer.get(player.id);
  const m3Dive =
    m3DiveRaw && (m3DiveRaw.expiresAtMs === null || ctx.simTimeMs < m3DiveRaw.expiresAtMs)
      ? m3DiveRaw
      : null;

  // Never auto-dive at surface: enter diving only on explicit downward input in >= 2-deep water
  if (!player.diving && player.inWater && waterDepth >= 2 && m3Dive && m3Dive.dy < -0.2) {
    player.diving = true;
    player.onGround = false;
    player.moveTarget = null;
    ctx.movePathByPlayer.delete(player.id);
  }

  if (player.diving) {
    player.gliding = false;
    if (!feetWater && !headWater && !waterBelow) {
      player.diving = false;
      player.submerged = false;
    } else {
      let dx = m3Dive?.dx ?? 0;
      let dz = m3Dive?.dz ?? 0;
      const dy = m3Dive?.dy ?? 0;
      const hd = ctx.moveDirByPlayer.get(player.id);
      if (hd && Math.abs(dx) < 0.01 && Math.abs(dz) < 0.01) {
        if (hd.forward !== undefined || hd.turn !== undefined) {
          if (hd.turn) player.yaw -= hd.turn * PLAYER_TURN_SPEED * dtSec;
          if (hd.forward) {
            dx = Math.sin(player.yaw) * hd.forward;
            dz = Math.cos(player.yaw) * hd.forward;
          }
        } else {
          dx = hd.dx;
          dz = hd.dz;
        }
      }

      let vx = 0;
      let vz = 0;
      const horizLen = Math.hypot(dx, dz);
      if (horizLen > 0.01) {
        const speed = WADE_SPEED * 0.95;
        vx = (dx / horizLen) * speed;
        vz = (dz / horizLen) * speed;
        const nx = Math.max(0.4, Math.min(ctx.worldWidthX - 0.4, player.x + vx * dtSec));
        const nz = Math.max(0.4, Math.min(ctx.worldWidthZ - 0.4, player.z + vz * dtSec));
        if (!ctx.isColumnBlocked(nx, player.y, nz)) {
          player.x = nx;
          player.z = nz;
        } else if (!ctx.isColumnBlocked(nx, player.y, player.z)) {
          player.x = nx;
          vz = 0;
        } else if (!ctx.isColumnBlocked(player.x, player.y, nz)) {
          player.z = nz;
          vx = 0;
        } else {
          vx = 0;
          vz = 0;
        }
        if (m3Dive?.facingYaw === undefined) {
          player.yaw = Math.atan2(vx, vz);
        }
      }
      if (m3Dive?.facingYaw !== undefined) {
        let yawDiff = m3Dive.facingYaw - player.yaw;
        while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
        while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
        player.yaw += yawDiff * Math.min(1, dtSec * 8.0);
      }

      const vy = dy > 0.15 ? 2.6 : dy < -0.15 ? -2.4 : 0;
      const floorBelow = ctx.findFloorBelow(player.x, player.z, Math.floor(player.y + 0.5), false);
      const nextTopY = ctx.getTopWaterSurfaceY(
        player.x,
        ctx.isWaterAt(player.x, player.y + 0.15, player.z) ? player.y + 0.15 : player.y - 0.15,
        player.z
      );
      player.y = Math.max(floorBelow, Math.min(nextTopY, player.y + vy * dtSec));
      player.vy = 0;
      player.inWater = true;

      if (dy > 0.2 && player.y >= nextTopY - 0.12) {
        player.y = nextTopY;
        player.diving = false;
        player.submerged = false;
        player.onGround = true;
        player.moving = Math.hypot(vx, vz) > 0.05;
        return;
      }

      const nowHeadWater = ctx.isWaterAt(player.x, player.y + PLAYER_HEIGHT - 0.1, player.z);
      player.submerged = nowHeadWater || player.y < nextTopY - 0.55;
      player.onGround = false;
      player.moving = Math.hypot(vx, vz) > 0.05 || Math.abs(vy) > 0.05;
      return;
    }
  }

  player.submerged = false;

  // If airborne and dropping into water, settle softly onto the water surface
  if (!player.onGround && player.vy <= 0 && feetWater) {
    player.y = ctx.getTopWaterSurfaceY(player.x, player.y + 0.15, player.z);
    player.vy = 0;
    player.onGround = true;
    player.atChasmEdge = false;
    ctx.jumpDirByPlayer.delete(player.id);
  }

  // If resting inside deeper water (2+ blocks), gently float up to the calm top surface
  if (player.inWater && player.onGround) {
    const surfaceY = ctx.getTopWaterSurfaceY(player.x, player.y + 0.15, player.z);
    if (player.y < surfaceY) {
      player.y = Math.min(surfaceY, player.y + 4.0 * dtSec);
      player.vy = 0;
    }
  }

  // Check ladder/rope state (including directly under feet when descending)
  const blockUnderFeet = ctx.getBlock(Math.floor(player.x), Math.floor(player.y - 0.25), Math.floor(player.z));
  const ladderBelow = blockUnderFeet === 'ladder' || blockUnderFeet === 'rope';

  // Bouncy Web Trampoline! Gently centers entry bounces so players land ON the 2x2 web instead of flying over it!
  const feetBlockNow = ctx.getBlock(Math.floor(player.x), Math.floor(player.y + 0.12), Math.floor(player.z));
  if (!player.ridingBalloonId && feetBlockNow === 'web_trampoline' && player.vy <= 0.2) {
    const wasBouncing = Boolean(player.onTrampolineJump);
    const tix = Math.floor(player.x);
    const tiy = Math.floor(player.y + 0.12);
    const tiz = Math.floor(player.z);
    const { cx, cz } = getTrampolineCenter(ctx, tix, tiy, tiz);

    player.sleeping = false;
    player.onGround = false;
    player.onLadder = false;
    player.atChasmEdge = false;
    player.onTrampolineJump = true;
    player.airTrick = null;
    player.airTrick2 = null;
    // Preserve pendingAirTrick/pendingAirTrick2 across bounces so tricks queued while descending
    // fire cleanly at the upcoming apex!
    const cfg = ctx.config ?? DEFAULT_WORLD_CONFIG;
    const launchVy = cfg.jumpVelocity * 1.1;
    const airtime = (2 * launchVy) / (cfg.gravity * 0.62);
    player.vy = launchVy;

    const toCx = cx - player.x;
    const toCz = cz - player.z;
    const distC = Math.hypot(toCx, toCz);

    if (!wasBouncing) {
      if (distC > 0.12) {
        const nudge = Math.min(0.28, distC / (airtime * JUMP_HORIZONTAL_SPEED));
        ctx.jumpDirByPlayer.set(player.id, {
          x: (toCx / distC) * nudge,
          z: (toCz / distC) * nudge,
        });
      } else {
        ctx.jumpDirByPlayer.delete(player.id);
      }
      player.moveTarget = null;
      ctx.moveDirByPlayer.delete(player.id);
    } else {
      const held = ctx.moveDirByPlayer.get(player.id);
      if (held && (Math.abs(held.forward ?? 0) > 0.1 || Math.abs(held.turn ?? 0) > 0.1 || Math.hypot(held.dx, held.dz) > 0.1)) {
        if (held.forward !== undefined || held.turn !== undefined) {
          const sgn = Math.abs(held.forward ?? 0) > 0.01 ? Math.sign(held.forward!) : 1;
          const steerYaw = player.yaw + (held.turn ?? 0) * 0.35;
          ctx.jumpDirByPlayer.set(player.id, { x: Math.sin(steerYaw) * sgn, z: Math.cos(steerYaw) * sgn });
        } else {
          ctx.jumpDirByPlayer.set(player.id, { x: held.dx, z: held.dz });
        }
      } else if (player.moveTarget && Math.hypot(player.moveTarget.x - cx, player.moveTarget.z - cz) > 1.5) {
        const mdx = player.moveTarget.x - player.x;
        const mdz = player.moveTarget.z - player.z;
        const mlen = Math.hypot(mdx, mdz) || 1;
        ctx.jumpDirByPlayer.set(player.id, { x: mdx / mlen, z: mdz / mlen });
      } else if (distC > 0.45) {
        const nudge = Math.min(0.12, distC / (airtime * JUMP_HORIZONTAL_SPEED));
        ctx.jumpDirByPlayer.set(player.id, {
          x: (toCx / distC) * nudge,
          z: (toCz / distC) * nudge,
        });
      } else {
        ctx.jumpDirByPlayer.delete(player.id);
      }
      player.moveTarget = null;
    }

    ctx.pendingEvents.push({ type: 'bounced', playerId: player.id });
    return;
  }

  const heldDirLadder = ctx.moveDirByPlayer.get(player.id);
  const heldVert = ctx.move3dByPlayer.get(player.id)?.dy ?? 0;
  const wantClimbDown =
    (player.moveTarget !== null && player.moveTarget.y < player.y - 0.15) ||
    (heldDirLadder?.dz ?? 0) > 0.5 ||
    (heldDirLadder?.forward ?? 0) < -0.5 ||
    heldVert < -0.2;
  const wantClimbUp =
    (player.moveTarget !== null && player.moveTarget.y > player.y + 0.15) ||
    (heldDirLadder?.dz ?? 0) < -0.5 ||
    (heldDirLadder?.forward ?? 0) > 0.5 ||
    heldVert > 0.2;
  const wantDescendFromTop = ladderBelow && wantClimbDown;
  const onClimbableNow =
    ctx.isLadderAt(player.x, player.y, player.z) ||
    ctx.isLadderAt(player.x, player.y + 0.6, player.z);
  const standingAtBottom =
    player.onGround && ctx.hasSolidFloorAt(player.x, player.y, player.z) && !wantClimbUp;
  const touchingLadder = !standingAtBottom && (onClimbableNow || wantDescendFromTop);

  // Airborne jump / fall physics (with gentle insect-assisted gliding when carrying 1..3 daytime insects!)
  if (!player.onGround && !touchingLadder) {
    const insectCount = player.onTrampolineJump
      ? 0
      : Math.min(MAX_PLAYER_INSECTS, ctx.getPlayerInsectCount(player.id));
    const isGlidingNow = insectCount > 0 && player.vy < 0;
    player.gliding = isGlidingNow;

    const jumpDir = ctx.jumpDirByPlayer.get(player.id);
    if (jumpDir) {
      const nx = player.x + jumpDir.x * JUMP_HORIZONTAL_SPEED * dtSec;
      const nz = player.z + jumpDir.z * JUMP_HORIZONTAL_SPEED * dtSec;
      if (!ctx.isColumnBlocked(nx, player.y, nz)) {
        player.x = Math.max(0.4, Math.min(ctx.worldWidthX - 0.4, nx));
        player.z = Math.max(0.4, Math.min(ctx.worldWidthZ - 0.4, nz));
      } else if (!ctx.isColumnBlocked(nx, player.y + 1, nz)) {
        player.x = Math.max(0.4, Math.min(ctx.worldWidthX - 0.4, nx));
        player.z = Math.max(0.4, Math.min(ctx.worldWidthZ - 0.4, nz));
        player.y = Math.floor(player.y) + 1;
      }
    } else if (isGlidingNow) {
      const heldGlide = ctx.moveDirByPlayer.get(player.id);
      if (heldGlide) {
        let gdx = 0;
        let gdz = 0;
        if (heldGlide.forward !== undefined || heldGlide.turn !== undefined) {
          if (heldGlide.turn) player.yaw += heldGlide.turn * PLAYER_TURN_SPEED * dtSec;
          const fwd = heldGlide.forward ?? 0;
          if (Math.abs(fwd) > 0.01) {
            gdx = Math.sin(player.yaw) * Math.sign(fwd);
            gdz = Math.cos(player.yaw) * Math.sign(fwd);
          }
        } else if (Math.hypot(heldGlide.dx, heldGlide.dz) > 0.01) {
          gdx = heldGlide.dx;
          gdz = heldGlide.dz;
        }
        if (Math.hypot(gdx, gdz) > 0.01) {
          const gLen = Math.hypot(gdx, gdz);
          const nx = player.x + (gdx / gLen) * 2.6 * dtSec;
          const nz = player.z + (gdz / gLen) * 2.6 * dtSec;
          if (!ctx.isColumnBlocked(nx, player.y, nz)) {
            player.x = Math.max(0.4, Math.min(ctx.worldWidthX - 0.4, nx));
            player.z = Math.max(0.4, Math.min(ctx.worldWidthZ - 0.4, nz));
          }
        }
      }
    }

    const prevVy = player.vy;
    const grav = ctx.config?.gravity ?? DEFAULT_WORLD_CONFIG.gravity;
    if (isGlidingNow) {
      const gravScale = insectCount === 1 ? 0.45 : insectCount === 2 ? 0.32 : 0.22;
      const terminalVy = insectCount === 1 ? -3.0 : insectCount === 2 ? -2.1 : -1.45;
      player.vy = Math.max(terminalVy, player.vy - grav * gravScale * dtSec);
    } else {
      const effectiveGravity = player.onTrampolineJump ? grav * 0.62 : grav;
      player.vy -= effectiveGravity * dtSec;
    }
    if (player.onTrampolineJump && player.pendingAirTrick && prevVy > 0 && player.vy <= 1.0) {
      const first = player.pendingAirTrick;
      const second = player.pendingAirTrick2;
      triggerAirTrickNow(ctx, player, first);
      if (second && second !== first) {
        player.airTrick2 = second;
        player.airTrickSeq = (player.airTrickSeq ?? 0) + 1;
        ctx.pendingEvents.push({ type: 'trickPerformed', playerId: player.id, trick: second });
      }
      player.pendingAirTrick = null;
      player.pendingAirTrick2 = null;
    }
    const nextY = player.y + player.vy * dtSec;

    if (player.vy <= 0 && ctx.hasFloorAt(player.x, nextY, player.z)) {
      const supportY = Math.floor(nextY - 0.05) + 1;
      player.y = Math.max(1, supportY);
      player.vy = 0;
      player.onGround = true;
      player.gliding = false;
      player.atChasmEdge = false;
      player.onTrampolineJump = false;
      player.airTrick = null;
      player.airTrick2 = null;
      player.pendingAirTrick = null;
      player.pendingAirTrick2 = null;
      ctx.jumpDirByPlayer.delete(player.id);
    } else {
      player.y = nextY;
    }

    if (player.y < 1) {
      player.y = ctx.findSurfaceY(player.x, player.z);
      player.vy = 0;
      player.onGround = true;
      player.gliding = false;
      ctx.jumpDirByPlayer.delete(player.id);
    }

    player.moving = true;
    return;
  }

  player.gliding = false;

  // Ladder / hanging rope climbing
  if (touchingLadder) {
    player.onLadder = true;
    if (wantClimbDown) {
      const nextY = player.y - CLIMB_SPEED * dtSec;
      const cx = Math.floor(player.x) + 0.5;
      const cz = Math.floor(player.z) + 0.5;
      player.x += (cx - player.x) * Math.min(1, dtSec * 10);
      player.z += (cz - player.z) * Math.min(1, dtSec * 10);
      if (ctx.hasSolidFloorAt(player.x, nextY, player.z)) {
        player.y = Math.max(1, Math.floor(nextY - 0.05) + 1);
        player.vy = 0;
        player.onGround = true;
        player.onLadder = false;
        player.moving = false;
        if (
          player.moveTarget &&
          Math.hypot(player.moveTarget.x - player.x, player.moveTarget.z - player.z) < 0.7
        ) {
          player.moveTarget = null;
        }
      } else if (
        !ctx.isLadderAt(player.x, nextY, player.z) &&
        !ctx.isLadderAt(player.x, nextY + 0.6, player.z)
      ) {
        player.y = Math.max(1, nextY);
        player.vy = 0;
        player.onLadder = false;
        player.onGround = false;
        player.moving = true;
      } else {
        player.y = Math.max(1, nextY);
        player.vy = 0;
        player.onGround = false;
        player.moving = true;
      }
      return;
    }

    if (wantClimbUp) {
      const cx = Math.floor(player.x) + 0.5;
      const cz = Math.floor(player.z) + 0.5;
      player.x += (cx - player.x) * Math.min(1, dtSec * 10);
      player.z += (cz - player.z) * Math.min(1, dtSec * 10);
      const ladderTopClear = !ctx.isLadderAt(player.x, player.y + 0.9, player.z);
      const nextY = player.y + CLIMB_SPEED * dtSec;
      if (
        !isSolidBlock(
          ctx.getBlock(Math.floor(player.x), Math.floor(nextY + PLAYER_HEIGHT), Math.floor(player.z))
        )
      ) {
        player.y = Math.min(WORLD_HEIGHT - 2, nextY);
        player.vy = 0;
        player.onGround = false;
        player.moving = true;
        if (ladderTopClear && player.moveTarget) {
          const stepDirs = [
            [0, -1],
            [0, 1],
            [1, 0],
            [-1, 0],
          ];
          for (const [sdx, sdz] of stepDirs) {
            const lx = Math.floor(player.x) + sdx + 0.5;
            const lz = Math.floor(player.z) + sdz + 0.5;
            if (
              ctx.hasFloorAt(lx, Math.floor(player.y), lz) &&
              !ctx.isColumnBlocked(lx, Math.floor(player.y), lz)
            ) {
              player.x = lx;
              player.z = lz;
              player.y = Math.floor(player.y);
              player.onLadder = false;
              player.onGround = true;
              player.moveTarget = null;
              break;
            }
          }
        } else if (ladderTopClear && !ctx.isLadderAt(player.x, nextY, player.z)) {
          player.y = Math.floor(player.y) + 1;
          player.onGround = true;
          player.onLadder = false;
          player.moving = false;
        }
        return;
      }
    }

    if (
      player.moveTarget &&
      Math.hypot(player.moveTarget.x - player.x, player.moveTarget.z - player.z) > 0.35 &&
      Math.abs(player.moveTarget.y - player.y) <= 0.8
    ) {
      const dx = player.moveTarget.x - player.x;
      const dz = player.moveTarget.z - player.z;
      const len = Math.hypot(dx, dz) || 1;
      const sx = player.x + (dx / len) * 0.65;
      const sz = player.z + (dz / len) * 0.65;
      if (ctx.hasFloorAt(sx, player.y, sz) && !ctx.isColumnBlocked(sx, player.y, sz)) {
        player.x = sx;
        player.z = sz;
        player.onLadder = false;
        player.onGround = true;
        player.moving = true;
        return;
      }
    } else if (heldDirLadder?.turn) {
      player.yaw += heldDirLadder.turn * PLAYER_TURN_SPEED * dtSec;
      const fx = Math.sin(player.yaw);
      const fz = Math.cos(player.yaw);
      const sx = player.x + fx * 0.65;
      const sz = player.z + fz * 0.65;
      if (ctx.hasFloorAt(sx, player.y, sz) && !ctx.isColumnBlocked(sx, player.y, sz)) {
        player.x = sx;
        player.z = sz;
        player.onLadder = false;
        player.onGround = true;
        player.moving = true;
        return;
      }
    }

    if (ctx.hasSolidFloorAt(player.x, player.y, player.z)) {
      player.onLadder = false;
      player.onGround = true;
    } else {
      player.vy = 0;
      player.moving = false;
      return;
    }
  } else {
    player.onLadder = false;
  }

  // Grounded movement
  let dirX = 0;
  let dirZ = 0;
  const playerSpeed = ctx.config?.playerSpeed ?? DEFAULT_WORLD_CONFIG.playerSpeed;
  let stepDist = (player.inWater ? WADE_SPEED : playerSpeed) * dtSec;
  const heldDir = ctx.moveDirByPlayer.get(player.id);

  if (heldDir) {
    if (heldDir.forward !== undefined || heldDir.turn !== undefined) {
      if (heldDir.facingYaw !== undefined) {
        player.yaw = heldDir.facingYaw;
      }
      if (heldDir.turn) {
        player.yaw += heldDir.turn * PLAYER_TURN_SPEED * dtSec;
      }
      const fwd = heldDir.forward ?? 0;
      if (Math.abs(fwd) < 0.01) {
        player.moving = false;
        return;
      }
      const fx = Math.sin(player.yaw);
      const fz = Math.cos(player.yaw);
      dirX = fx * Math.sign(fwd);
      dirZ = fz * Math.sign(fwd);
      stepDist *= Math.min(1, Math.abs(fwd));
    } else {
      dirX = heldDir.dx;
      dirZ = heldDir.dz;
    }
  } else if (player.moveTarget) {
    const path = ctx.movePathByPlayer.get(player.id);
    if (path && path.length > 0) {
      while (path.length > 0 && Math.hypot(path[0].x - player.x, path[0].z - player.z) <= 0.42) {
        path.shift();
      }
      if (path.length === 0) {
        ctx.movePathByPlayer.delete(player.id);
      }
    }
    const activeGoal = path && path.length > 0 ? path[0] : player.moveTarget;
    const dx = activeGoal.x - player.x;
    const dz = activeGoal.z - player.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= 0.12) {
      if (!path || path.length === 0) {
        player.moveTarget = null;
        player.moving = false;
        ctx.movePathByPlayer.delete(player.id);
      }
      return;
    }
    const moveOpts = ctx.moveOptsByPlayer.get(player.id);
    const scale = moveOpts ? Math.max(0.35, Math.min(1.0, moveOpts.speedScale)) : 1.0;
    // Proactive A* before colliding diagonally into a wall ahead!
    if ((!path || path.length === 0) && dist > 1.2) {
      const probeMax = Math.min(dist - 0.35, 6.5);
      let lineBlocked = false;
      for (let d = 0.5; d <= probeMax; d += 0.5) {
        const px = player.x + (dx / dist) * d;
        const pz = player.z + (dz / dist) * d;
        if (ctx.isColumnBlockedIgnoringDoors(px, player.y, pz)) {
          lineBlocked = true;
          break;
        }
      }
      if (lineBlocked) {
        const detour = findLocalPlayerPath(
          ctx,
          player.x,
          player.y,
          player.z,
          player.moveTarget.x,
          player.moveTarget.z
        );
        if (detour && detour.length > 0) {
          ctx.movePathByPlayer.set(player.id, detour);
          const nextWp = detour[0];
          const ndx = nextWp.x - player.x;
          const ndz = nextWp.z - player.z;
          const ndist = Math.hypot(ndx, ndz);
          if (ndist > 0.01) {
            dirX = ndx / ndist;
            dirZ = ndz / ndist;
            stepDist = Math.min(stepDist * scale, ndist);
          } else {
            dirX = dx / dist;
            dirZ = dz / dist;
            stepDist = Math.min(stepDist * scale, dist);
          }
        } else {
          dirX = dx / dist;
          dirZ = dz / dist;
          stepDist = Math.min(stepDist * scale, dist);
        }
      } else {
        dirX = dx / dist;
        dirZ = dz / dist;
        stepDist = Math.min(stepDist * scale, dist);
      }
    } else {
      dirX = dx / dist;
      dirZ = dz / dist;
      stepDist = Math.min(stepDist * scale, dist);
    }
  } else {
    ctx.movePathByPlayer.delete(player.id);
    ctx.moveOptsByPlayer.delete(player.id);
    player.moving = false;
    if (
      !ctx.hasFloorAt(player.x, player.y, player.z) &&
      !ctx.isWaterAt(player.x, player.y, player.z) &&
      !ctx.isWaterAt(player.x, player.y - 0.15, player.z)
    ) {
      player.onGround = false;
      player.vy = 0;
    }
    return;
  }

  if (!heldDir?.preserveYaw) {
    player.yaw = Math.atan2(dirX, dirZ);
  }
  const nx = Math.max(0.4, Math.min(ctx.worldWidthX - 0.4, player.x + dirX * stepDist));
  const nz = Math.max(0.4, Math.min(ctx.worldWidthZ - 0.4, player.z + dirZ * stepDist));

  const enteringNewLadder =
    (Math.floor(nx) !== Math.floor(player.x) || Math.floor(nz) !== Math.floor(player.z)) &&
    ctx.isLadderAt(nx, player.y, nz);
  if (enteringNewLadder) {
    player.x = Math.floor(nx) + 0.5;
    player.z = Math.floor(nz) + 0.5;
    player.onLadder = true;
    player.moving = true;
    return;
  }

  // Auto-close any door this player opened automatically once everyone has cleared the doorway
  const autoDoors = ctx.autoOpenedDoorsByPlayer.get(player.id);
  if (autoDoors && autoDoors.length > 0) {
    for (let i = autoDoors.length - 1; i >= 0; i--) {
      const d = autoDoors[i];
      const selfDist = Math.hypot(player.x - (d.x + 0.5), player.z - (d.z + 0.5));
      if (selfDist <= 1.45) continue;
      let someoneNear = false;
      for (const other of ctx.players.values()) {
        if (other.id === player.id) continue;
        if (Math.hypot(other.x - (d.x + 0.5), other.z - (d.z + 0.5)) <= 1.15) {
          someoneNear = true;
          break;
        }
      }
      if (!someoneNear) {
        if (ctx.getBlock(d.x, d.y, d.z) === 'wood_door') {
          ctx.setDoorOpen(player.id, d.x, d.y, d.z, false);
        }
        autoDoors.splice(i, 1);
      }
    }
    if (autoDoors.length === 0) {
      ctx.autoOpenedDoorsByPlayer.delete(player.id);
    }
  }

  // Automatically open closed doors along our step so doors never trap players or demo figures
  const doorCheckCoords: [number, number][] = [
    [Math.floor(nx), Math.floor(nz)],
    [Math.floor(player.x + dirX * 0.72), Math.floor(player.z + dirZ * 0.72)],
  ];
  const doorFootY = Math.floor(player.y + 0.1);
  for (const [dix, diz] of doorCheckCoords) {
    if (ctx.getBlock(dix, doorFootY, diz) === 'wood_door' && !ctx.isDoorOpenAt(dix, doorFootY, diz)) {
      ctx.setDoorOpen(player.id, dix, doorFootY, diz, true);
      let list = ctx.autoOpenedDoorsByPlayer.get(player.id);
      if (!list) {
        list = [];
        ctx.autoOpenedDoorsByPlayer.set(player.id, list);
      }
      if (!list.some((item) => item.x === dix && item.y === doorFootY && item.z === diz)) {
        list.push({ x: dix, y: doorFootY, z: diz });
      }
    }
  }

  if (ctx.isColumnBlocked(nx, player.y, nz)) {
    const canStepUp =
      !ctx.isColumnBlocked(nx, player.y + 1, nz) &&
      !isSolidBlock(
        ctx.getBlock(Math.floor(player.x), Math.floor(player.y + 2.0), Math.floor(player.z))
      );
    if (canStepUp) {
      player.x = nx;
      player.z = nz;
      player.y = Math.floor(player.y) + 1;
      player.onGround = true;
      player.atChasmEdge = false;
      player.moving = true;
      return;
    }
    // Bounded A* detour FIRST for click-to-move hitting a solid obstacle (instead of diagonal wall-scraping!)
    if (!heldDir && player.moveTarget) {
      const existingPath = ctx.movePathByPlayer.get(player.id);
      if (!existingPath || existingPath.length === 0) {
        const detour = findLocalPlayerPath(
          ctx,
          player.x,
          player.y,
          player.z,
          player.moveTarget.x,
          player.moveTarget.z
        );
        if (detour && detour.length > 0) {
          ctx.movePathByPlayer.set(player.id, detour);
          player.moving = true;
          return;
        }
      } else {
        // Current detour waypoint became blocked -> recompute once cleanly
        const recomputed = findLocalPlayerPath(
          ctx,
          player.x,
          player.y,
          player.z,
          player.moveTarget.x,
          player.moveTarget.z
        );
        if (recomputed && recomputed.length > 0) {
          ctx.movePathByPlayer.set(player.id, recomputed);
          player.moving = true;
          return;
        }
        ctx.movePathByPlayer.delete(player.id);
      }
    }
    const minSlide = Math.max(0.012, stepDist * 0.35);
    const canSlideX =
      Math.abs(nx - player.x) >= minSlide &&
      !ctx.isColumnBlocked(nx, player.y, player.z) &&
      ctx.hasFloorAt(nx, player.y, player.z);
    const canSlideZ =
      Math.abs(nz - player.z) >= minSlide &&
      !ctx.isColumnBlocked(player.x, player.y, nz) &&
      ctx.hasFloorAt(player.x, player.y, nz);
    if (canSlideX) {
      if (!heldDir?.preserveYaw) {
        player.yaw = Math.atan2(nx - player.x, 0);
      }
      player.x = nx;
      player.moving = true;
      return;
    }
    if (canSlideZ) {
      if (!heldDir?.preserveYaw) {
        player.yaw = Math.atan2(0, nz - player.z);
      }
      player.z = nz;
      player.moving = true;
      return;
    }
    player.moveTarget = null;
    player.moving = false;
    ctx.movePathByPlayer.delete(player.id);
    return;
  }

  if (ctx.hasFloorAt(nx, player.y, nz) || ctx.isWaterAt(nx, player.y, nz)) {
    player.x = nx;
    player.z = nz;
    player.onGround = true;
    player.atChasmEdge = false;
    player.moving = true;
  } else if (ctx.hasFloorAt(nx, player.y - 1, nz) || ctx.isWaterAt(nx, player.y - 1, nz)) {
    player.x = nx;
    player.z = nz;
    player.y = Math.max(1, Math.floor(player.y) - 1);
    player.onGround = true;
    player.atChasmEdge = false;
    player.moving = true;
  } else {
    const opts = ctx.moveOptsByPlayer.get(player.id);
    if (opts?.allowChasmDrop) {
      player.x = nx;
      player.z = nz;
      player.onGround = false;
      player.vy = 0;
      player.atChasmEdge = false;
      player.moving = true;
      ctx.jumpDirByPlayer.set(player.id, { x: dirX * 0.45, z: dirZ * 0.45 });
      ctx.moveOptsByPlayer.set(player.id, { ...opts, allowChasmDrop: false });
      return;
    }
    // Allow automatic A* detour around chasms/cliffs when requested or walking long distances
    const remainDist = player.moveTarget
      ? Math.hypot(player.moveTarget.x - player.x, player.moveTarget.z - player.z)
      : 0;
    if (!heldDir && player.moveTarget && (opts?.avoidChasms || remainDist > 6.5)) {
      const detour = findLocalPlayerPath(
        ctx,
        player.x,
        player.y,
        player.z,
        player.moveTarget.x,
        player.moveTarget.z
      );
      if (detour && detour.length > 0) {
        ctx.movePathByPlayer.set(player.id, detour);
        player.atChasmEdge = false;
        player.moving = true;
        return;
      }
    }
    player.moveTarget = null;
    ctx.movePathByPlayer.delete(player.id);
    player.moving = false;
    player.atChasmEdge = true;
    ctx.pendingEvents.push({ type: 'chasmStop', playerId: player.id });
  }
}
