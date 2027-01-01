import { DEFAULT_WORLD_CONFIG, type WorldConfig } from '../config/worldConfig';
import {
  CHUNK_SIZE,
  GRAVITY,
  MAX_WILD_GLOW_MUSHROOMS,
  WORLD_HEIGHT,
  isSolidBlock,
} from '../constants';
import type {
  BlockType,
  Firefly,
  GlowCocoonState,
  NightBalloonState,
  PlayerState,
} from '../types';

export interface DayNightContext {
  readonly seed: number;
  readonly tickCount: number;
  readonly simTimeMs: number;
  readonly worldWidthX: number;
  readonly worldWidthZ: number;
  readonly nightMode: boolean;
  readonly bedtime: { dusksRemaining: number; triggered: boolean } | null;
  readonly players: Map<string, PlayerState>;
  readonly personalSpiders: Map<string, { x: number; y: number; z: number; workProgress?: number }>;
  readonly fireflies: Map<string, Firefly>;
  dayTime: number;
  readonly dayCount: number;
  glowMushroomSpawnTimerMs: number;
  readonly glowCocoon: GlowCocoonState | null;
  readonly config?: WorldConfig;
  nightBalloon: NightBalloonState | null;
  getBlock(x: number, y: number, z: number): BlockType;
  setBlock(x: number, y: number, z: number, block: BlockType): boolean;
  findSurfaceY(x: number, z: number): number;
  findFloorBelow(x: number, z: number, maxBlockY: number): number;
  onDuskEntered(): void;
  onDawnEntered(): void;
}

export function isPlayerInDarkness(
  ctx: Pick<DayNightContext, 'nightMode' | 'dayTime' | 'getBlock' | 'config'>,
  p: PlayerState
): boolean {
  const duskStart = ctx.config?.duskStart ?? DEFAULT_WORLD_CONFIG.duskStart;
  if (ctx.nightMode && (ctx.dayTime >= duskStart || ctx.dayTime < 0.04)) {
    return true;
  }
  const px = Math.floor(p.x);
  const pz = Math.floor(p.z);
  const startY = Math.max(1, Math.floor(p.y) + 2);
  for (let y = startY; y < WORLD_HEIGHT; y++) {
    const b = ctx.getBlock(px, y, pz);
    if (
      isSolidBlock(b) &&
      b !== 'leaves' &&
      b !== 'cloud' &&
      b !== 'wood_window' &&
      b !== 'wood_door' &&
      b !== 'wood_stairs' &&
      b !== 'wood_wall' &&
      b !== 'sapling' &&
      b !== 'web_trampoline' &&
      b !== 'sleeping_bag' &&
      b !== 'flower_vase' &&
      b !== 'glow_mushroom' &&
      b !== 'firefly_lamp'
    ) {
      return true;
    }
  }
  return false;
}

export function updateGlowLights(ctx: DayNightContext): void {
  for (const p of ctx.players.values()) {
    if (p.glowMushroomExpiresAt && p.glowMushroomExpiresAt.length > 0) {
      let expired = 0;
      const kept: number[] = [];
      for (const exp of p.glowMushroomExpiresAt) {
        if (ctx.simTimeMs >= exp) expired++;
        else kept.push(exp);
      }
      p.glowMushroomExpiresAt = kept;
      if (expired > 0) {
        p.inventory.glow_mushroom = Math.max(0, (p.inventory.glow_mushroom ?? 0) - expired);
      }
    }
    const hasLamp = (p.inventory.firefly_lamp ?? 0) > 0;
    const hasMush = (p.glowMushroomExpiresAt?.length ?? 0) > 0;
    p.hasGlowLight = (hasLamp && isPlayerInDarkness(ctx, p)) || hasMush;
  }
}

export function spawnNightFireflies(ctx: DayNightContext): void {
  ctx.fireflies.clear();
  const fireflyCount = Math.max(1, Math.round(ctx.config?.fireflyCount ?? DEFAULT_WORLD_CONFIG.fireflyCount));
  let s = (ctx.seed ^ Math.imul(ctx.dayCount + 17, 2246822519)) >>> 0;
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < fireflyCount; i++) {
    const fx = 5 + rand() * Math.max(4, ctx.worldWidthX - 10);
    const fz = 5 + rand() * Math.max(4, ctx.worldWidthZ - 10);
    const fy = ctx.findSurfaceY(fx, fz) + 1.0 + rand() * 1.6;
    const id = `firefly-${ctx.dayCount}-${i}`;
    ctx.fireflies.set(id, {
      id,
      x: fx,
      y: fy,
      z: fz,
      homeX: fx,
      homeY: fy,
      homeZ: fz,
      caughtBySpiderId: null,
    });
  }
}

export function stepFireflies(ctx: DayNightContext): void {
  if (ctx.fireflies.size === 0) return;
  const t = ctx.simTimeMs * 0.001;
  for (const ff of ctx.fireflies.values()) {
    if (ff.caughtBySpiderId) {
      const sp = ctx.personalSpiders.get(ff.caughtBySpiderId);
      if (!sp) {
        ff.caughtBySpiderId = null;
        continue;
      }
      const phase = ff.homeX * 1.3;
      const targetX = sp.x + Math.cos(t * 7 + phase) * 0.36;
      const targetY = sp.y + 0.65 + Math.sin(t * 9 + phase) * 0.1;
      const targetZ = sp.z + Math.sin(t * 7 + phase) * 0.36;
      const dist = Math.hypot(targetX - ff.x, targetY - ff.y, targetZ - ff.z);
      if (dist > 0.5) {
        // Smoothly reel the firefly straight along the silk thread to the spider!
        const alpha = 0.22;
        ff.x += (targetX - ff.x) * alpha;
        ff.y += (targetY - ff.y) * alpha;
        ff.z += (targetZ - ff.z) * alpha;
      } else {
        ff.x = targetX;
        ff.y = targetY;
        ff.z = targetZ;
      }
      continue;
    }
    const phase = ff.homeX * 0.71 + ff.homeZ * 0.43;
    ff.x = ff.homeX + Math.sin(t * 0.85 + phase) * 2.1;
    ff.z = ff.homeZ + Math.sin(t * 1.7 + phase) * 1.2;
    ff.y = ff.homeY + Math.sin(t * 2.1 + phase * 1.3) * 0.38;
  }
}

export function getMaxWildGlowMushrooms(worldWidthX: number, worldWidthZ: number): number {
  const chunksX = Math.max(3, Math.round(worldWidthX / CHUNK_SIZE));
  const chunksZ = Math.max(3, Math.round(worldWidthZ / CHUNK_SIZE));
  return Math.max(MAX_WILD_GLOW_MUSHROOMS, Math.round((chunksX * chunksZ * 8) / 16));
}

export function spawnWildGlowMushroom(
  ctx: DayNightContext,
  opts?: { nearPlayer?: boolean; seedOffset?: number }
): boolean {
  let count = 0;
  for (let y = 1; y < WORLD_HEIGHT; y++) {
    for (let z = 0; z < ctx.worldWidthZ; z++) {
      for (let x = 0; x < ctx.worldWidthX; x++) {
        if (ctx.getBlock(x, y, z) === 'glow_mushroom') count++;
      }
    }
  }
  if (count >= getMaxWildGlowMushrooms(ctx.worldWidthX, ctx.worldWidthZ)) return false;
  const seedOffset = opts?.seedOffset ?? 0;
  let s = (ctx.seed ^ Math.imul(ctx.tickCount + 1 + seedOffset * 31, 2654435761)) >>> 0;
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };

  if (opts?.nearPlayer) {
    const activePlayers = Array.from(ctx.players.values()).filter(
      (p) => p.connected && !p.frozen
    );
    if (activePlayers.length > 0) {
      const target = activePlayers[(opts.seedOffset ?? ctx.tickCount) % activePlayers.length];
      for (let attempt = 0; attempt < 36; attempt++) {
        const angle = rand() * Math.PI * 2;
        const radius = 6 + rand() * 16;
        const mx = Math.max(
          4,
          Math.min(ctx.worldWidthX - 5, Math.round(target.x + Math.cos(angle) * radius))
        );
        const mz = Math.max(
          4,
          Math.min(ctx.worldWidthZ - 5, Math.round(target.z + Math.sin(angle) * radius))
        );
        const gy = ctx.findSurfaceY(mx, mz);
        if (gy < 2 || gy >= WORLD_HEIGHT - 1) continue;
        if (ctx.getBlock(mx, gy - 1, mz) === 'grass' && ctx.getBlock(mx, gy, mz) === 'air') {
          ctx.setBlock(mx, gy, mz, 'glow_mushroom');
          return true;
        }
      }
    }
  }

  for (let attempt = 0; attempt < 36; attempt++) {
    const mx = 4 + Math.floor(rand() * (ctx.worldWidthX - 8));
    const mz = 4 + Math.floor(rand() * (ctx.worldWidthZ - 8));
    const gy = ctx.findSurfaceY(mx, mz);
    if (gy < 2 || gy >= WORLD_HEIGHT - 1) continue;
    if (ctx.getBlock(mx, gy - 1, mz) === 'grass' && ctx.getBlock(mx, gy, mz) === 'air') {
      ctx.setBlock(mx, gy, mz, 'glow_mushroom');
      return true;
    }
  }
  return false;
}

export function hasDirectSunlightAt(
  ctx: Pick<DayNightContext, 'getBlock'>,
  x: number,
  y: number,
  z: number
): boolean {
  for (let ay = y + 1; ay < WORLD_HEIGHT; ay++) {
    const b = ctx.getBlock(x, ay, z);
    if (
      isSolidBlock(b) &&
      b !== 'leaves' &&
      b !== 'wood_window' &&
      b !== 'cloud' &&
      b !== 'sapling' &&
      b !== 'flower_vase' &&
      b !== 'glow_mushroom' &&
      b !== 'firefly_lamp'
    ) {
      return false;
    }
  }
  return true;
}

/** Removes only sunlit glow mushrooms at dawn; underground cave mushrooms stay lit! */
export function clearWildGlowMushrooms(ctx: DayNightContext): void {
  for (let y = 1; y < WORLD_HEIGHT; y++) {
    for (let z = 0; z < ctx.worldWidthZ; z++) {
      for (let x = 0; x < ctx.worldWidthX; x++) {
        if (ctx.getBlock(x, y, z) === 'glow_mushroom' && hasDirectSunlightAt(ctx, x, y, z)) {
          ctx.setBlock(x, y, z, 'air');
        }
      }
    }
  }
}

export function advanceDayNightCycle(ctx: DayNightContext, dtMs: number): void {
  if (ctx.bedtime?.triggered) {
    return;
  }
  // Check if daytime Glow Cocoon's supporting tree leaf was chopped -> fall gently with gravity!
  if (ctx.glowCocoon && ctx.glowCocoon.active && !ctx.glowCocoon.onGround) {
    if (!ctx.glowCocoon.falling) {
      const cx = Math.floor(ctx.glowCocoon.x);
      const cy = Math.floor(ctx.glowCocoon.y + 0.25);
      const cz = Math.floor(ctx.glowCocoon.z);
      if (
        ctx.getBlock(cx, cy, cz) !== 'leaves' &&
        ctx.getBlock(cx, cy, cz) !== 'tree_trunk' &&
        ctx.getBlock(cx, cy, cz) !== 'wood'
      ) {
        ctx.glowCocoon.falling = true;
        ctx.glowCocoon.vy = 0;
      }
    }
    if (ctx.glowCocoon.falling) {
      const dtSec = Math.min(0.1, dtMs / 1000);
      ctx.glowCocoon.vy = Math.max(-10, (ctx.glowCocoon.vy ?? 0) - GRAVITY * 0.55 * dtSec);
      ctx.glowCocoon.y += ctx.glowCocoon.vy * dtSec;
      const gy = ctx.findFloorBelow(ctx.glowCocoon.x, ctx.glowCocoon.z, ctx.glowCocoon.y + 0.5);
      if (ctx.glowCocoon.y <= gy) {
        ctx.glowCocoon.y = gy;
        ctx.glowCocoon.vy = 0;
        ctx.glowCocoon.falling = false;
        ctx.glowCocoon.onGround = true;
      }
    }
  }

  // Fast-forward night when ALL connected players are sleeping in dusk/night!
  const cfg = ctx.config ?? DEFAULT_WORLD_CONFIG;
  const connected = Array.from(ctx.players.values()).filter((p) => p.connected && !p.frozen);
  const allSleeping = connected.length > 0 && connected.every((p) => Boolean(p.sleeping));
  const speedMult =
    allSleeping && ctx.dayTime >= cfg.duskStart && ctx.dayTime < 0.96
      ? cfg.sleepSpeedMultiplier
      : 1;
  const prev = ctx.dayTime;
  const rawNext = prev + (dtMs * speedMult) / cfg.dayNightCycleMs;
  const next = rawNext % 1;
  ctx.dayTime = next;

  const crossedDusk =
    (prev < cfg.duskStart && rawNext >= cfg.duskStart) ||
    (rawNext >= 1 && next >= cfg.duskStart);
  const crossedDawn =
    (prev < cfg.dawnStart && rawNext >= cfg.dawnStart) ||
    (rawNext >= 1 && next >= cfg.dawnStart);

  if (prev < cfg.duskStart && crossedDusk) {
    ctx.onDuskEntered();
  }
  if (next >= cfg.nightStart && next < cfg.dawnStart) {
    ctx.glowMushroomSpawnTimerMs += dtMs * speedMult;
    if (ctx.glowMushroomSpawnTimerMs >= cfg.glowMushroomSpawnIntervalMs) {
      ctx.glowMushroomSpawnTimerMs = 0;
      spawnWildGlowMushroom(ctx, { nearPlayer: (ctx.tickCount + ctx.dayCount) % 2 === 0 });
    }
  }
  if (crossedDawn) {
    ctx.onDawnEntered();
  }
  // During bright daytime, periodically melt any glow mushroom newly exposed to direct sunlight
  if (next < cfg.duskStart && ctx.tickCount % 30 === 0) {
    clearWildGlowMushrooms(ctx);
  }
  if (prev >= cfg.duskStart && rawNext >= 1 && next >= cfg.duskStart) {
    ctx.onDuskEntered();
  }

  if (ctx.nightBalloon) {
    const nb = ctx.nightBalloon;
    if (nb.phase === 'knitting') {
      nb.progress = Math.min(1, nb.progress + (dtMs * speedMult) / cfg.nightBalloonKnittingMs);
      if (nb.progress >= 1) {
        nb.phase = 'serenade';
        nb.progress = 0;
      }
    } else if (nb.phase === 'serenade') {
      const groundY = ctx.findSurfaceY(nb.x, nb.z);
      const targetY = Math.min(WORLD_HEIGHT - 2.2, groundY + 2.6);
      nb.y += (targetY - nb.y) * Math.min(1, (dtMs * speedMult) / 1800);
      nb.progress = Math.min(1, nb.progress + (dtMs * speedMult) / cfg.nightBalloonSerenadeMs);
      if (nb.progress >= 1) {
        nb.phase = 'floating';
        nb.progress = 0;
      }
    } else if (nb.phase === 'floating') {
      const groundY = ctx.findSurfaceY(nb.x, nb.z);
      const targetY = Math.min(WORLD_HEIGHT + 1.5, groundY + cfg.nightBalloonFloatHeight);
      nb.y += (targetY - nb.y) * Math.min(1, (dtMs * speedMult) / 2800);
    } else if (nb.phase === 'departing') {
      nb.progress = Math.min(1, nb.progress + (dtMs * speedMult) / 15000);
      nb.y += dtMs * speedMult * 0.00085;
      if (nb.progress >= 1 || nb.y > WORLD_HEIGHT + 6) {
        ctx.nightBalloon = null;
      }
    }
  }
}
