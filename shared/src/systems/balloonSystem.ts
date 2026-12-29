import { BALLOON_SPECS, WORLD_HEIGHT } from '../constants';
import type { WorldConfig } from '../config/worldConfig';
import type {
  Balloon,
  BoomerangProjectile,
  NightBalloonState,
  PlayerState,
  SimEvent,
  WorldSpider,
} from '../types';

export interface BalloonSystemContext {
  readonly dayCount: number;
  nightBalloon: NightBalloonState | null;
  readonly players: Map<string, PlayerState>;
  readonly worldSpiders: Map<string, WorldSpider>;
  readonly balloons: Map<string, Balloon>;
  readonly boomerangs: Map<string, BoomerangProjectile>;
  readonly pendingEvents: SimEvent[];
}

export function updateBoomerang(
  ctx: BalloonSystemContext,
  b: BoomerangProjectile,
  dtSec: number
): void {
  b.progress += dtSec / 1.5;
  b.spin += dtSec * 22;
  const owner = ctx.players.get(b.ownerId);
  const endX = owner ? owner.x : b.startX;
  const endY = owner ? owner.y + 0.85 : b.startY;
  const endZ = owner ? owner.z : b.startZ;

  const p = Math.min(1, b.progress);
  const baseX = b.startX + (endX - b.startX) * p;
  const baseY = b.startY + (endY - b.startY) * p;
  const baseZ = b.startZ + (endZ - b.startZ) * p;
  const reach = Math.sin(p * Math.PI) * 9.5;
  const side = Math.sin(p * Math.PI * 2) * 0.85;
  const horizLen = Math.hypot(b.dirX, b.dirZ) || 1;
  const perpX = -b.dirZ / horizLen;
  const perpZ = b.dirX / horizLen;

  b.x = baseX + b.dirX * reach + perpX * side;
  b.y = Math.max(1.0, baseY + b.dirY * reach);
  b.z = baseZ + b.dirZ * reach + perpZ * side;

  if (
    ctx.nightBalloon &&
    (ctx.nightBalloon.phase === 'knitting' ||
      ctx.nightBalloon.phase === 'serenade' ||
      ctx.nightBalloon.phase === 'floating')
  ) {
    const nb = ctx.nightBalloon;
    if (Math.hypot(nb.x - b.x, nb.y - b.y, nb.z - b.z) < 2.2) {
      ctx.pendingEvents.push({
        type: 'balloonPopped',
        playerId: b.ownerId,
        balloonId: nb.id,
        x: nb.x,
        y: nb.y,
        z: nb.z,
        color: nb.color,
      });
      for (const sid of nb.spiderIds) {
        const ws = ctx.worldSpiders.get(sid);
        if (ws) {
          ws.grumpyUntilDay = ctx.dayCount + 2;
          ws.locomotion = 'rappel_down';
          ws.rappelAnchor = { x: ws.x, y: Math.max(ws.y, nb.y), z: ws.z };
        }
      }
      ctx.nightBalloon = null;
      ctx.boomerangs.delete(b.id);
      return;
    }
  }

  for (const [bid, balloon] of Array.from(ctx.balloons.entries())) {
    const dist = Math.hypot(balloon.x - b.x, balloon.y - b.y, balloon.z - b.z);
    if (dist < 1.35) {
      if (balloon.riderId) {
        const rider = ctx.players.get(balloon.riderId);
        if (rider) {
          rider.ridingBalloonId = null;
          rider.vy = 0;
        }
      }
      ctx.balloons.delete(bid);
      ctx.pendingEvents.push({
        type: 'balloonPopped',
        playerId: b.ownerId,
        balloonId: bid,
        x: balloon.x,
        y: balloon.y,
        z: balloon.z,
        color: balloon.color,
      });
    }
  }

  if (b.progress >= 1) {
    ctx.boomerangs.delete(b.id);
  }
}

export function updateBalloon(balloon: Balloon, dtSec: number, config?: WorldConfig): void {
  const spec = BALLOON_SPECS[balloon.kind];
  if (balloon.riderId && !balloon.active) {
    return;
  }
  const maxOffset = config?.balloonMaxHeightOffset ?? spec.maxHeightOffset;
  const targetY = balloon.active
    ? Math.min(WORLD_HEIGHT - 1.5, balloon.anchorY + maxOffset)
    : balloon.anchorY + 1.2;

  if (balloon.y < targetY) {
    balloon.y = Math.min(targetY, balloon.y + spec.ascentSpeed * dtSec);
  } else if (balloon.y > targetY) {
    balloon.y = Math.max(targetY, balloon.y - spec.descentSpeed * dtSec);
  }
}
