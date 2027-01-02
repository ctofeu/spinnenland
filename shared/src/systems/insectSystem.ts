import {
  DAY_INSECT_TYPES,
  MAX_PLAYER_INSECTS,
  PLAYER_INSECT_HOLD_MS,
  SPIDER_INSECT_HOLD_MS,
  WORLD_HEIGHT,
  isFlowerBlock,
  isWaterBlock,
} from '../constants';
import type {
  BlockType,
  DayInsect,
  DayInsectType,
  NightBalloonState,
  PersonalSpider,
  PlayerState,
  WorldSpider,
} from '../types';

export interface InsectSystemContext {
  readonly seed: number;
  readonly tickCount: number;
  readonly simTimeMs: number;
  readonly worldChunksX: number;
  readonly worldWidthX: number;
  readonly worldWidthZ: number;
  readonly nightMode: boolean;
  readonly dayTime: number;
  readonly nightBalloon: NightBalloonState | null;
  readonly dayInsects: Map<string, DayInsect>;
  readonly players: Map<string, PlayerState>;
  readonly worldSpiders: Map<string, WorldSpider>;
  readonly personalSpiders: Map<string, PersonalSpider>;
  readonly insectCatchCooldownBySpider: Map<string, number>;
  nextId: (prefix: string) => string;
  getBlock: (x: number, y: number, z: number) => BlockType;
  findSurfaceY: (x: number, z: number) => number;
  isDaytimeSleepTime: () => boolean;
}

const SPIDER_RELEASE_COOLDOWN_MS = 25000;
const PET_GIFT_MIN_HOLD_MS = 6000;

function pickSpawnSpot(
  ctx: InsectSystemContext,
  kind: DayInsectType,
  salt: number
): { x: number; y: number; z: number } {
  let s = (Math.imul(ctx.seed ^ Math.imul(salt + 1, 2654435761), 2246822519) >>> 0) || 1;
  const rand = (): number => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const margin = 4;
  const spanX = Math.max(4, ctx.worldWidthX - margin * 2);
  const spanZ = Math.max(4, ctx.worldWidthZ - margin * 2);
  let fallback = {
    x: margin + rand() * spanX,
    y: 6.5,
    z: margin + rand() * spanZ,
  };
  fallback.y = Math.min(WORLD_HEIGHT - 2, ctx.findSurfaceY(fallback.x, fallback.z) + (kind === 'ladybug' ? 0.35 : 1.0));

  for (let attempt = 0; attempt < 24; attempt++) {
    const wx = margin + rand() * spanX;
    const wz = margin + rand() * spanZ;
    const ix = Math.floor(wx);
    const iz = Math.floor(wz);
    const sy = ctx.findSurfaceY(ix, iz);
    const bAt = ctx.getBlock(ix, sy, iz);
    const bBelow = ctx.getBlock(ix, Math.max(0, sy - 1), iz);
    const isWater = isWaterBlock(bAt) || isWaterBlock(bBelow);

    if (kind === 'dragonfly' && isWater) {
      return { x: ix + 0.5, y: Math.min(WORLD_HEIGHT - 2, sy + 1.05), z: iz + 0.5 };
    }
    if ((kind === 'butterfly' || kind === 'bumblebee') && isFlowerBlock(bAt)) {
      return { x: ix + 0.5, y: Math.min(WORLD_HEIGHT - 2, sy + 1.05), z: iz + 0.5 };
    }
    if (kind === 'ladybug' && !isWater && (bBelow === 'grass' || bBelow === 'dirt')) {
      return { x: ix + 0.5, y: Math.min(WORLD_HEIGHT - 2, sy + 0.35), z: iz + 0.5 };
    }
    if (attempt === 0) {
      fallback = { x: ix + 0.5, y: Math.min(WORLD_HEIGHT - 2, sy + (kind === 'ladybug' ? 0.35 : 1.0)), z: iz + 0.5 };
    }
  }
  return fallback;
}

export function maintainDayInsects(ctx: InsectSystemContext): void {
  if (ctx.isDaytimeSleepTime()) {
    // At dusk/night release spider-held insects and clear wild daytime insects; player helpers stay until expiry
    for (const [id, ins] of Array.from(ctx.dayInsects.entries())) {
      if (ins.holderKind === 'player') continue;
      if (ins.holderKind === 'spider') {
        ins.holderKind = 'wild';
        ins.holderId = null;
        ins.releaseAtMs = undefined;
      }
      ctx.dayInsects.delete(id);
    }
    return;
  }

  const counts: Record<DayInsectType, number> = {
    ladybug: 0,
    butterfly: 0,
    dragonfly: 0,
    bumblebee: 0,
  };
  for (const ins of ctx.dayInsects.values()) {
    counts[ins.kind]++;
  }

  let salt = ctx.tickCount * 13 + ctx.dayInsects.size * 7;
  // Guarantee at least 2 of every daytime insect species exist
  for (const kind of DAY_INSECT_TYPES) {
    while (counts[kind] < 2) {
      const spot = pickSpawnSpot(ctx, kind, salt++);
      const id = ctx.nextId('insect');
      ctx.dayInsects.set(id, {
        id,
        kind,
        x: spot.x,
        y: spot.y,
        z: spot.z,
        yaw: (salt * 1.3) % (Math.PI * 2),
        homeX: spot.x,
        homeY: spot.y,
        homeZ: spot.z,
        holderKind: 'wild',
        holderId: null,
        phase: (salt * 0.77) % (Math.PI * 2),
      });
      counts[kind]++;
    }
  }

  const targetTotal = Math.max(8, Math.min(16, ctx.worldChunksX * 2));
  let idx = 0;
  while (ctx.dayInsects.size < targetTotal) {
    const kind = DAY_INSECT_TYPES[(ctx.dayInsects.size + idx++) % DAY_INSECT_TYPES.length];
    const spot = pickSpawnSpot(ctx, kind, salt++);
    const id = ctx.nextId('insect');
    ctx.dayInsects.set(id, {
      id,
      kind,
      x: spot.x,
      y: spot.y,
      z: spot.z,
      yaw: (salt * 1.1) % (Math.PI * 2),
      homeX: spot.x,
      homeY: spot.y,
      homeZ: spot.z,
      holderKind: 'wild',
      holderId: null,
      phase: (salt * 0.91) % (Math.PI * 2),
    });
  }
}

export function getPlayerInsectCount(ctx: InsectSystemContext, playerId: string): number {
  let count = 0;
  for (const ins of ctx.dayInsects.values()) {
    if (ins.holderKind === 'player' && ins.holderId === playerId) count++;
  }
  return count;
}

export function transferSpiderInsectOnAdoption(
  ctx: InsectSystemContext,
  player: PlayerState,
  spiderId: string
): boolean {
  if (getPlayerInsectCount(ctx, player.id) >= MAX_PLAYER_INSECTS) return false;
  let held: DayInsect | null = null;
  for (const ins of ctx.dayInsects.values()) {
    if (ins.holderKind === 'spider' && ins.holderId === spiderId) {
      held = ins;
      break;
    }
  }
  if (!held) return false;
  const lastCode = spiderId.charCodeAt(spiderId.length - 1) || 0;
  const roll = ((ctx.seed ^ (ctx.tickCount * 31) ^ lastCode) >>> 0) % 100;
  if (roll >= 65) return false;

  held.holderKind = 'player';
  held.holderId = player.id;
  held.releaseAtMs = ctx.simTimeMs + PLAYER_INSECT_HOLD_MS;
  return true;
}

function releaseInsectToWild(ctx: InsectSystemContext, ins: DayInsect, spiderId?: string): void {
  ins.holderKind = 'wild';
  ins.holderId = null;
  ins.releaseAtMs = undefined;
  ins.homeX = ins.x;
  ins.homeY = Math.max(ctx.findSurfaceY(ins.x, ins.z) + 0.35, ins.y);
  ins.homeZ = ins.z;
  if (spiderId) {
    ctx.insectCatchCooldownBySpider.set(spiderId, ctx.simTimeMs + SPIDER_RELEASE_COOLDOWN_MS);
  }
}

export function updateDayInsects(ctx: InsectSystemContext, _dtMs: number, dtSec: number): void {
  const sleepTime = ctx.isDaytimeSleepTime();
  if (sleepTime) {
    maintainDayInsects(ctx);
  } else if (ctx.tickCount % 20 === 0 || ctx.dayInsects.size < 8) {
    maintainDayInsects(ctx);
  }

  const playerHeldCounts = new Map<string, number>();
  const playerSlotIdx = new Map<string, number>();
  const spiderHeld = new Map<string, DayInsect>();

  for (const ins of ctx.dayInsects.values()) {
    if (ins.holderKind === 'player' && ins.holderId) {
      playerHeldCounts.set(ins.holderId, (playerHeldCounts.get(ins.holderId) ?? 0) + 1);
    } else if (ins.holderKind === 'spider' && ins.holderId) {
      spiderHeld.set(ins.holderId, ins);
    }
  }

  const timeSec = ctx.simTimeMs / 1000;
  const nb = ctx.nightBalloon;

  for (const ins of ctx.dayInsects.values()) {
    const ph = ins.phase ?? 0;

    if (ins.holderKind === 'wild') {
      const sy = ctx.findSurfaceY(ins.homeX, ins.homeZ);
      let tx = ins.homeX;
      let ty = ins.homeY;
      let tz = ins.homeZ;
      if (ins.kind === 'ladybug') {
        tx = ins.homeX + Math.sin(timeSec * 0.75 + ph) * 1.1;
        tz = ins.homeZ + Math.cos(timeSec * 0.55 + ph * 1.3) * 1.1;
        ty = ctx.findSurfaceY(tx, tz) + 0.15 + Math.abs(Math.sin(timeSec * 2.2 + ph)) * 0.4;
      } else if (ins.kind === 'butterfly') {
        tx = ins.homeX + Math.sin(timeSec * 0.9 + ph) * 2.1;
        tz = ins.homeZ + Math.sin(timeSec * 1.8 + ph * 0.7) * 1.3;
        ty = sy + 1.15 + Math.sin(timeSec * 2.6 + ph) * 0.45;
      } else if (ins.kind === 'dragonfly') {
        tx = ins.homeX + Math.cos(timeSec * 1.55 + ph) * 2.2;
        tz = ins.homeZ + Math.sin(timeSec * 1.1 + ph) * 1.5;
        ty = sy + 1.05 + Math.sin(timeSec * 3.1 + ph) * 0.35;
      } else {
        // bumblebee
        tx = ins.homeX + Math.cos(timeSec * 1.05 + ph) * 1.45;
        tz = ins.homeZ + Math.sin(timeSec * 1.05 + ph) * 1.45;
        ty = sy + 0.95 + Math.sin(timeSec * 3.8 + ph) * 0.25;
      }
      const dx = tx - ins.x;
      const dz = tz - ins.z;
      if (Math.hypot(dx, dz) > 0.01) {
        ins.yaw = Math.atan2(dx, dz);
      }
      const blend = Math.min(1, dtSec * 3.2);
      ins.x += (tx - ins.x) * blend;
      ins.y += (ty - ins.y) * blend;
      ins.z += (tz - ins.z) * blend;
      continue;
    }

    if (ins.holderKind === 'spider') {
      const sid = ins.holderId;
      const ws = sid ? ctx.worldSpiders.get(sid) : undefined;
      const ps = sid ? ctx.personalSpiders.get(sid) : undefined;
      const holder = ws ?? ps;
      const inNightBalloon = Boolean(
        nb &&
          (nb.phase === 'knitting' || nb.phase === 'serenade' || nb.phase === 'floating') &&
          sid &&
          nb.spiderIds.includes(sid)
      );
      if (!holder || !sid || inNightBalloon || ctx.simTimeMs >= (ins.releaseAtMs ?? Infinity)) {
        releaseInsectToWild(ctx, ins, sid ?? undefined);
        spiderHeld.delete(sid ?? '');
        continue;
      }

      // Organic gift from idle personal spider to its nearby owner!
      if (
        ps &&
        (ps.workState ?? 'idle') === 'idle' &&
        (ps.mode ?? 'follow') !== 'stay'
      ) {
        const owner = ctx.players.get(ps.ownerId);
        const heldSinceMs = (ins.releaseAtMs ?? ctx.simTimeMs + SPIDER_INSECT_HOLD_MS) - SPIDER_INSECT_HOLD_MS;
        if (
          owner &&
          !owner.ridingBalloonId &&
          Math.hypot(owner.x - ps.x, owner.z - ps.z) <= 2.4 &&
          (playerHeldCounts.get(owner.id) ?? 0) < MAX_PLAYER_INSECTS &&
          ctx.simTimeMs - heldSinceMs >= PET_GIFT_MIN_HOLD_MS
        ) {
          ins.holderKind = 'player';
          ins.holderId = owner.id;
          ins.releaseAtMs = ctx.simTimeMs + PLAYER_INSECT_HOLD_MS;
          playerHeldCounts.set(owner.id, (playerHeldCounts.get(owner.id) ?? 0) + 1);
          ps.happyTimerMs = 1500;
          spiderHeld.delete(sid);
          continue;
        }
      }

      const yaw = holder.yaw ?? 0;
      const tx = holder.x - Math.sin(yaw) * 0.28 + Math.sin(timeSec * 2.2 + ph) * 0.16;
      const tz = holder.z - Math.cos(yaw) * 0.28 + Math.cos(timeSec * 2.2 + ph) * 0.16;
      const ty = holder.y + 0.92 + Math.sin(timeSec * 3.4 + ph) * 0.1;
      const blend = Math.min(1, dtSec * 6.0);
      ins.x += (tx - ins.x) * blend;
      ins.y += (ty - ins.y) * blend;
      ins.z += (tz - ins.z) * blend;
      ins.yaw = yaw;
      continue;
    }

    if (ins.holderKind === 'player') {
      const pid = ins.holderId;
      const player = pid ? ctx.players.get(pid) : undefined;
      if (!player || !pid || ctx.simTimeMs >= (ins.releaseAtMs ?? Infinity)) {
        releaseInsectToWild(ctx, ins);
        continue;
      }
      const slot = playerSlotIdx.get(pid) ?? 0;
      playerSlotIdx.set(pid, slot + 1);
      const count = Math.max(1, playerHeldCounts.get(pid) ?? 1);
      const angle = (slot / count) * Math.PI * 2 + timeSec * 1.15 + ph * 0.15;
      const radius = player.gliding ? 0.42 : 0.62;
      const heightOff = player.gliding ? 1.92 + Math.sin(timeSec * 4.5 + slot) * 0.08 : 1.52 + Math.sin(timeSec * 2.8 + slot * 1.3) * 0.12;
      const tx = player.x + Math.cos(angle) * radius;
      const tz = player.z + Math.sin(angle) * radius;
      const ty = player.y + heightOff;
      const blend = Math.min(1, dtSec * 7.5);
      ins.x += (tx - ins.x) * blend;
      ins.y += (ty - ins.y) * blend;
      ins.z += (tz - ins.z) * blend;
      ins.yaw = angle + Math.PI * 0.5;
    }
  }

  // Organic catching by wild & idle personal daytime spiders (up to 1 matching insect per spider)
  if (!sleepTime) {
    const lureIds = new Set<string>();
    for (const p of ctx.players.values()) {
      if (p.lure?.spiderId) lureIds.add(p.lure.spiderId);
    }

    const tryCatchForSpider = (
      sp: WorldSpider | PersonalSpider,
      isWild: boolean
    ): void => {
      if (!sp.insectType) return;
      if (sp.spiderColor === 'glow') return;
      if (isWild && (sp as WorldSpider).nocturnal) return;
      if (spiderHeld.has(sp.id)) return;
      if (lureIds.has(sp.id)) return;
      if (sp.locomotion === 'climb_up' || sp.locomotion === 'rappel_down' || sp.locomotion === 'tethered') return;
      if (!isWild && (sp as PersonalSpider).workState && (sp as PersonalSpider).workState !== 'idle') return;
      if (isWild && (sp as WorldSpider).cleanupQueue && (sp as WorldSpider).cleanupQueue!.length > 0) return;
      if (
        nb &&
        (nb.phase === 'knitting' || nb.phase === 'serenade' || nb.phase === 'floating') &&
        nb.spiderIds.includes(sp.id)
      ) {
        return;
      }
      const cd = ctx.insectCatchCooldownBySpider.get(sp.id) ?? 0;
      if (ctx.simTimeMs < cd) return;

      let nearest: DayInsect | null = null;
      let nearestDist = Infinity;
      for (const ins of ctx.dayInsects.values()) {
        if (ins.holderKind !== 'wild' || ins.kind !== sp.insectType) continue;
        const d = Math.hypot(ins.x - sp.x, ins.z - sp.z);
        if (d < nearestDist) {
          nearestDist = d;
          nearest = ins;
        }
      }
      if (!nearest) return;

      if (nearestDist <= 3.2) {
        nearest.holderKind = 'spider';
        nearest.holderId = sp.id;
        nearest.releaseAtMs = ctx.simTimeMs + SPIDER_INSECT_HOLD_MS + ((ctx.tickCount * 97) % 15000);
        spiderHeld.set(sp.id, nearest);
        if (!isWild) {
          (sp as PersonalSpider).happyTimerMs = 1200;
        }
      } else if (isWild && nearestDist <= 8.0 && !(sp as WorldSpider).wanderTarget) {
        (sp as WorldSpider).wanderTarget = { x: nearest.x, z: nearest.z };
      }
    };

    for (const ws of ctx.worldSpiders.values()) tryCatchForSpider(ws, true);
    for (const ps of ctx.personalSpiders.values()) tryCatchForSpider(ps, false);
  }
}
