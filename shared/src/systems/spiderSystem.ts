import { DEFAULT_WORLD_CONFIG, type WorldConfig } from '../config/worldConfig';
import {
  DAY_PHASE_DAWN_START,
  DAY_PHASE_DUSK_START,
  MAX_PERSONAL_SPIDERS_PER_PLAYER,
  SPIDER_BRIEF_DURATION_MS,
  SPIDER_COLOR_FLOWER,
  SPIDER_COLOR_HEX,
  SPIDER_ROLE_HATS,
  SPIDER_WORK_SPECS,
  WORLD_HEIGHT,
  isSolidBlock,
  isWaterBlock,
} from '../constants';
import type {
  BlockType,
  Firefly,
  ItemType,
  NightBalloonState,
  PersonalSpider,
  PlayerState,
  SimEvent,
  SpiderBase,
  WorldSpider,
} from '../types';

export interface SpiderNavState {
  detourTarget: { x: number; z: number } | null;
  detourRemainingMs: number;
  blockedCount: number;
  preferredTurn: 1 | -1;
  failedTargets: { x: number; z: number }[];
}

export interface SpiderSystemContext {
  worldWidthX: number;
  worldWidthZ: number;
  simTimeMs: number;
  tickCount: number;
  dayCount: number;
  nightMode: boolean;
  dayTime: number;
  nightBalloon: NightBalloonState | null;
  config?: WorldConfig;
  players: Map<string, PlayerState>;
  personalSpiders: Map<string, PersonalSpider>;
  worldSpiders: Map<string, WorldSpider>;
  fireflies: Map<string, Firefly>;
  navStates: Map<string, SpiderNavState>;
  pendingEvents: SimEvent[];
  nextId: (prefix: string) => string;
  getBlock: (x: number, y: number, z: number) => BlockType;
  setBlock: (x: number, y: number, z: number, block: BlockType) => boolean;
  findSurfaceY: (x: number, z: number) => number;
  findFloorBelow: (x: number, z: number, maxBlockY: number, includeLeaves?: boolean) => number;
  getSpiderSupportY: (x: number, y: number, z: number) => number;
  getPersonalSpiderCount: (playerId: string) => number;
  addInventory: (player: PlayerState, item: ItemType, delta: number) => void;
  showWorldSpiderWantedFlower: (player: PlayerState, ws: WorldSpider) => void;
  scheduleUnsupportedLeaves: (cx: number, cy: number, cz: number) => number;
  clearCleanupBlock: (owner: PlayerState | null, x: number, y: number, z: number) => void;
  regrowFlowerElsewhere: (flowerBlock: BlockType, avoidX: number, avoidZ: number) => void;
}

export function isDaytimeSpiderSleepTime(ctx: SpiderSystemContext): boolean {
  return ctx.nightMode && ctx.dayTime >= DAY_PHASE_DUSK_START && ctx.dayTime < DAY_PHASE_DAWN_START;
}

export const CLEANUP_ALLOWED_BLOCKS: ReadonlySet<BlockType> = new Set([
  'wood_wall',
  'wood_window',
  'wood_door',
  'wood_stairs',
  'wood',
  'ladder',
  'web_trampoline',
  'water',
  'sleeping_bag',
  'firefly_lamp',
  'rope',
]);

export function isSpiderClimbableWall(block: BlockType): boolean {
  return isSolidBlock(block) && block !== 'cloud' && block !== 'leaves';
}

function getNavState(ctx: SpiderSystemContext, id: string): SpiderNavState {
  let nav = ctx.navStates.get(id);
  if (!nav) {
    nav = {
      detourTarget: null,
      detourRemainingMs: 0,
      blockedCount: 0,
      preferredTurn: 1,
      failedTargets: [],
    };
    ctx.navStates.set(id, nav);
  }
  return nav;
}

function isStepCandidateClear(
  ctx: SpiderSystemContext,
  spider: SpiderBase,
  nx: number,
  nz: number
): boolean {
  if (nx < 1.3 || nx >= ctx.worldWidthX - 1.3 || nz < 1.3 || nz >= ctx.worldWidthZ - 1.3) {
    return false;
  }
  const ix = Math.floor(nx);
  const iz = Math.floor(nz);
  const curY = Math.max(1, Math.floor(spider.y + 0.01));
  const atCur = ctx.getBlock(ix, curY, iz);
  if (isWaterBlock(atCur) || atCur === 'cloud') return false;
  if (isSpiderClimbableWall(atCur)) {
    let topY = curY;
    while (topY < WORLD_HEIGHT && isSpiderClimbableWall(ctx.getBlock(ix, topY, iz))) {
      topY++;
    }
    if (topY >= WORLD_HEIGHT || isSolidBlock(ctx.getBlock(ix, topY, iz))) return false;
    if (isWaterBlock(ctx.getBlock(ix, topY, iz)) || isWaterBlock(ctx.getBlock(ix, topY - 1, iz))) {
      return false;
    }
    return true;
  }
  const nextFloor = ctx.findFloorBelow(nx, nz, curY - 1, false);
  return (
    !isWaterBlock(ctx.getBlock(ix, nextFloor, iz)) &&
    !isWaterBlock(ctx.getBlock(ix, nextFloor - 1, iz))
  );
}

/**
 * Obstacle-aware spider navigation: tries the direct path first, then steers smoothly
 * around water/walls/unclimbable obstacles via angled detours, reporting `stuck: true`
 * only if genuinely blocked so callers can choose an alternate target.
 */
export function stepSpiderSmart(
  ctx: SpiderSystemContext,
  spider: SpiderBase,
  targetX: number,
  targetZ: number,
  speed: number,
  dtMs: number,
  dtSec: number
): { arrived: boolean; blocked: boolean; stuck: boolean } {
  if (spider.locomotion === 'climb_up' || spider.locomotion === 'rappel_down') {
    const r = stepSpiderTowards(ctx, spider, targetX, targetZ, speed, dtSec);
    return { arrived: r.arrived, blocked: r.blocked, stuck: false };
  }

  const nav = getNavState(ctx, spider.id);
  if (nav.detourTarget && nav.detourRemainingMs > 0) {
    nav.detourRemainingMs -= dtMs;
    const dr = stepSpiderTowards(ctx, spider, nav.detourTarget.x, nav.detourTarget.z, speed, dtSec);
    if (dr.arrived || dr.blocked || nav.detourRemainingMs <= 0) {
      if (dr.blocked) {
        nav.blockedCount++;
        nav.preferredTurn = nav.preferredTurn === 1 ? -1 : 1;
      }
      nav.detourTarget = null;
      nav.detourRemainingMs = 0;
    } else {
      nav.blockedCount = Math.max(0, nav.blockedCount - 1);
    }
    return {
      arrived: Math.hypot(targetX - spider.x, targetZ - spider.z) <= 0.35,
      blocked: dr.blocked,
      stuck: nav.blockedCount >= 14,
    };
  }

  const direct = stepSpiderTowards(ctx, spider, targetX, targetZ, speed, dtSec);
  if (!direct.blocked) {
    nav.blockedCount = Math.max(0, nav.blockedCount - 1);
    return { arrived: direct.arrived, blocked: false, stuck: false };
  }

  nav.blockedCount++;
  const baseAngle = Math.atan2(targetX - spider.x, targetZ - spider.z);
  const s = nav.preferredTurn;
  const offsets = [
    s * (Math.PI / 4),
    -s * (Math.PI / 4),
    s * (Math.PI / 2),
    -s * (Math.PI / 2),
    s * ((3 * Math.PI) / 4),
    -s * ((3 * Math.PI) / 4),
    Math.PI,
  ];
  for (const off of offsets) {
    const a = baseAngle + off;
    const px = spider.x + Math.sin(a) * 0.6;
    const pz = spider.z + Math.cos(a) * 0.6;
    if (isStepCandidateClear(ctx, spider, px, pz)) {
      const dx = Math.max(1.5, Math.min(ctx.worldWidthX - 1.5, spider.x + Math.sin(a) * 2.4));
      const dz = Math.max(1.5, Math.min(ctx.worldWidthZ - 1.5, spider.z + Math.cos(a) * 2.4));
      nav.detourTarget = { x: dx, z: dz };
      nav.detourRemainingMs = 1100;
      const dr = stepSpiderTowards(ctx, spider, dx, dz, speed, dtSec);
      return {
        arrived: Math.hypot(targetX - spider.x, targetZ - spider.z) <= 0.35,
        blocked: dr.blocked,
        stuck: nav.blockedCount >= 14,
      };
    }
  }

  nav.preferredTurn = nav.preferredTurn === 1 ? -1 : 1;
  return { arrived: false, blocked: true, stuck: true };
}

export function findNearbyMaterialSpot(
  ctx: SpiderSystemContext,
  originX: number,
  originZ: number,
  preferredBlocks: BlockType[],
  avoidSpots: { x: number; z: number }[] = []
): { x: number; y: number; z: number } {
  const ox = Math.floor(originX);
  const oz = Math.floor(originZ);
  const preferred = new Set<BlockType>(preferredBlocks);
  let bestX = -1;
  let bestY = 0;
  let bestZ = -1;
  let bestDist = Infinity;
  for (let r = 2; r <= 14; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const x = ox + dx;
        const z = oz + dz;
        if (x < 2 || x >= ctx.worldWidthX - 2 || z < 2 || z >= ctx.worldWidthZ - 2) continue;
        if (avoidSpots.some((a) => Math.hypot(x + 0.5 - a.x, z + 0.5 - a.z) < 2.5)) continue;
        const surfY = ctx.findSurfaceY(x, z);
        const onTop = ctx.getBlock(x, surfY, z);
        const below = ctx.getBlock(x, surfY - 1, z);
        if (preferred.has(onTop) || preferred.has(below)) {
          const dist = Math.hypot(dx, dz);
          if (dist < bestDist) {
            bestX = x + 0.5;
            bestY = surfY;
            bestZ = z + 0.5;
            bestDist = dist;
          }
        }
      }
    }
    if (bestX >= 0) return { x: bestX, y: bestY, z: bestZ };
  }
  const fx = Math.max(2, Math.min(ctx.worldWidthX - 2, originX + 3.2));
  const fz = Math.max(2, Math.min(ctx.worldWidthZ - 2, originZ + 2.2));
  return { x: fx, y: ctx.findSurfaceY(fx, fz), z: fz };
}

export function findNearbyFlowerSpot(
  ctx: SpiderSystemContext,
  originX: number,
  originZ: number,
  flowerBlock: BlockType,
  avoidSpots: { x: number; z: number }[] = []
): { x: number; y: number; z: number } | null {
  const ox = Math.floor(originX);
  const oz = Math.floor(originZ);
  const maxR = Math.max(ctx.worldWidthX, ctx.worldWidthZ);
  let bestX = -1;
  let bestY = 0;
  let bestZ = -1;
  let bestDist = Infinity;
  for (let r = 0; r <= maxR; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const x = ox + dx;
        const z = oz + dz;
        if (x < 2 || x >= ctx.worldWidthX - 2 || z < 2 || z >= ctx.worldWidthZ - 2) continue;
        if (avoidSpots.some((a) => Math.hypot(x + 0.5 - a.x, z + 0.5 - a.z) < 2.0)) continue;
        const surfY = ctx.findSurfaceY(x, z);
        if (
          ctx.getBlock(x, surfY, z) === flowerBlock &&
          !isWaterBlock(ctx.getBlock(x, surfY - 1, z))
        ) {
          const dist = Math.hypot(dx, dz);
          if (dist < bestDist) {
            bestX = x + 0.5;
            bestY = surfY;
            bestZ = z + 0.5;
            bestDist = dist;
          }
        }
      }
    }
    if (bestX >= 0) return { x: bestX, y: bestY, z: bestZ };
  }
  return null;
}

function findFlowerVoxelNear(
  ctx: SpiderSystemContext,
  wx: number,
  wy: number,
  wz: number,
  flowerBlock: BlockType
): { x: number; y: number; z: number } | null {
  const fx = Math.floor(wx);
  const fy = Math.floor(wy);
  const fz = Math.floor(wz);
  const offsets: [number, number][] = [
    [0, 0],
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (const [dx, dz] of offsets) {
    for (const dy of [0, -1, 1]) {
      const y = fy + dy;
      if (y < 1 || y >= WORLD_HEIGHT - 1) continue;
      if (ctx.getBlock(fx + dx, y, fz + dz) === flowerBlock) {
        return { x: fx + dx, y, z: fz + dz };
      }
    }
  }
  return null;
}

function assignWoodcutterChopBase(ctx: SpiderSystemContext, sp: PersonalSpider, spot: { x: number; y: number; z: number }): void {
  sp.chopBase = null;
  const ix = Math.floor(spot.x);
  const iz = Math.floor(spot.z);
  let baseY = -1;
  for (let y = 1; y < WORLD_HEIGHT; y++) {
    if (ctx.getBlock(ix, y, iz) === 'tree_trunk') {
      baseY = y;
      break;
    }
  }
  if (baseY > 0) {
    let count = 0;
    while (baseY + count < WORLD_HEIGHT && ctx.getBlock(ix, baseY + count, iz) === 'tree_trunk') {
      count++;
    }
    sp.chopBase = { x: ix, y: baseY, z: iz, remaining: count, initialCount: count, planted: false };
  }
}

export function startSpiderWork(
  ctx: SpiderSystemContext,
  player: PlayerState,
  sp: PersonalSpider
): boolean {
  const role = sp.role ?? 'trampoline';
  const spec = SPIDER_WORK_SPECS[role];
  if (role === 'fan' && (player.inventory.silk_fan ?? 0) >= 1) {
    sp.loopWork = false;
    ctx.pendingEvents.push({
      type: 'rejected',
      playerId: player.id,
      action: 'commandSpiderWork',
      reason: 'invalid_item',
    });
    return false;
  }
  ctx.navStates.delete(sp.id);
  let spot = findNearbyMaterialSpot(ctx, sp.x, sp.z, spec.preferredBlocks);
  sp.chopBase = null;
  sp.targetFireflyId = null;
  sp.catchThreadTarget = null;
  if (role === 'firefly_lamp') {
    let bestFf: Firefly | null = null;
    let bestDist = Infinity;
    for (const ff of ctx.fireflies.values()) {
      if (ff.caughtBySpiderId) continue;
      const d = Math.hypot(ff.x - sp.x, ff.z - sp.z);
      if (d < bestDist) {
        bestDist = d;
        bestFf = ff;
      }
    }
    if (!bestFf) {
      const fx = Math.max(3, Math.min(ctx.worldWidthX - 3, sp.x + 3.5));
      const fz = Math.max(3, Math.min(ctx.worldWidthZ - 3, sp.z + 2.5));
      const fy = ctx.findSurfaceY(fx, fz) + 1.4;
      const id = ctx.nextId('firefly');
      bestFf = { id, x: fx, y: fy, z: fz, homeX: fx, homeY: fy, homeZ: fz, caughtBySpiderId: null };
      ctx.fireflies.set(id, bestFf);
    }
    sp.targetFireflyId = bestFf.id;
    spot = { x: bestFf.x, y: bestFf.y, z: bestFf.z };
  }
  if (role === 'woodcutter') {
    assignWoodcutterChopBase(ctx, sp, spot);
  }
  player.yaw = Math.atan2(sp.x - player.x, sp.z - player.z);
  sp.yaw = Math.atan2(player.x - sp.x, player.z - sp.z);
  sp.mode = 'follow';
  sp.workState = 'briefing';
  sp.briefTimerMs = SPIDER_BRIEF_DURATION_MS;
  sp.workTarget = spot;
  sp.workProgress = 0;
  sp.carryingItem = null;
  sp.bouquetStage = null;
  sp.loopCooldownMs = 0;
  sp.idleSinceMs = ctx.simTimeMs;
  sp.happyTimerMs = SPIDER_BRIEF_DURATION_MS + 300;
  ctx.pendingEvents.push({
    type: 'spiderOrdered',
    playerId: player.id,
    spiderId: sp.id,
    item: spec.outputItem,
  });
  return true;
}

export function releasePersonalSpiderToWild(ctx: SpiderSystemContext, player: PlayerState): void {
  if (!player.personalSpiderId) return;
  const ps = ctx.personalSpiders.get(player.personalSpiderId);
  player.personalSpiderId = null;
  if (!ps) return;
  ctx.navStates.delete(ps.id);
  ctx.personalSpiders.delete(ps.id);
  const spiderColor = ps.spiderColor ?? 'purple';
  const role = ps.role ?? 'trampoline';
  const groundY = ctx.getSpiderSupportY(ps.x, ps.y, ps.z);
  const ws: WorldSpider = {
    id: ps.id,
    x: ps.x,
    y: groundY,
    z: ps.z,
    yaw: Math.atan2(player.x - ps.x, player.z - ps.z),
    homeX: ps.x,
    homeY: groundY,
    homeZ: ps.z,
    spiderColor,
    role,
    hat: ps.hat ?? SPIDER_ROLE_HATS[role],
    color: SPIDER_COLOR_HEX[spiderColor],
    nocturnal: ps.spiderColor === 'glow',
    locomotion: 'walk',
    rappelAnchor: null,
    wanderTarget: null,
    wanderPauseMs: 1200,
  };
  ctx.worldSpiders.set(ws.id, ws);
  ctx.pendingEvents.push({ type: 'spiderReleased', playerId: player.id, spiderId: ws.id });
}

export function adoptWorldSpider(
  ctx: SpiderSystemContext,
  player: PlayerState,
  ws: WorldSpider,
  flower: ItemType
): void {
  if (ctx.getPersonalSpiderCount(player.id) >= MAX_PERSONAL_SPIDERS_PER_PLAYER) {
    ctx.pendingEvents.push({
      type: 'rejected',
      playerId: player.id,
      action: 'feedSpider',
      reason: 'already_has_spider',
    });
    return;
  }
  if (player.lure) return;
  if (!ws.nocturnal && isDaytimeSpiderSleepTime(ctx)) return;
  if ((ws.grumpyUntilDay ?? 0) > ctx.dayCount) {
    ctx.showWorldSpiderWantedFlower(player, ws);
    return;
  }
  const wantedColor = ws.spiderColor ?? 'purple';
  const neededFlower = SPIDER_COLOR_FLOWER[wantedColor];
  if (flower !== neededFlower || (player.inventory[neededFlower] ?? 0) <= 0) {
    ctx.showWorldSpiderWantedFlower(player, ws);
    return;
  }
  ctx.addInventory(player, neededFlower, -1);
  player.moveTarget = null;
  player.moving = false;
  player.sleeping = false;
  player.yaw = Math.atan2(ws.x - player.x, ws.z - player.z);
  ws.wanderTarget = null;
  ws.wanderPauseMs = (ctx.config?.spiderLureDurationMs ?? DEFAULT_WORLD_CONFIG.spiderLureDurationMs) + 500;
  ws.yaw = Math.atan2(player.x - ws.x, player.z - ws.z);
  player.lure = {
    spiderId: ws.id,
    flower: neededFlower,
    flowerColor: wantedColor,
    stage: 'approach',
    stageMs: 0,
    totalMs: 0,
  };
}

export function updatePlayerLure(
  ctx: SpiderSystemContext,
  player: PlayerState,
  dtMs: number,
  dtSec: number
): void {
  const lure = player.lure;
  if (!lure) return;
  if (lure.flowerColor !== 'glow' && isDaytimeSpiderSleepTime(ctx)) {
    ctx.addInventory(player, lure.flower, 1);
    player.lure = null;
    return;
  }
  const ws = ctx.worldSpiders.get(lure.spiderId);
  if (!ws || ctx.getPersonalSpiderCount(player.id) >= MAX_PERSONAL_SPIDERS_PER_PLAYER) {
    player.lure = null;
    return;
  }
  lure.totalMs += dtMs;
  lure.stageMs += dtMs;
  player.yaw = Math.atan2(ws.x - player.x, ws.z - player.z);
  ws.yaw = Math.atan2(player.x - ws.x, player.z - ws.z);
  ws.wanderTarget = null;
  ws.wanderPauseMs = 1500;

  if (lure.totalMs < 900) {
    lure.stage = 'approach';
    const dist = Math.hypot(player.x - ws.x, player.z - ws.z);
    if (dist > 0.95) {
      stepSpiderSmart(ctx, ws, player.x, player.z, 1.4, dtMs, dtSec);
    }
  } else if (lure.totalMs < 1500) {
    lure.stage = 'sniff';
  } else if (lure.totalMs < 1900) {
    lure.stage = 'eat';
  } else if (lure.totalMs < (ctx.config?.spiderLureDurationMs ?? DEFAULT_WORLD_CONFIG.spiderLureDurationMs)) {
    lure.stage = 'joy';
  } else {
    // Complete adoption warmly!
    player.lure = null;
    ctx.worldSpiders.delete(ws.id);
    const role = ws.role ?? 'trampoline';
    const ps: PersonalSpider = {
      id: ws.id,
      ownerId: player.id,
      x: ws.x,
      y: ws.y,
      z: ws.z,
      yaw: Math.atan2(player.x - ws.x, player.z - ws.z),
      color: ws.color ?? SPIDER_COLOR_HEX[lure.flowerColor],
      spiderColor: lure.flowerColor,
      role,
      hat: ws.hat ?? SPIDER_ROLE_HATS[role],
      locomotion: 'walk',
      rappelAnchor: null,
      happyTimerMs: 2400,
      level: 0,
      xp: 0,
      mode: 'follow',
      workState: 'idle',
      petCount: 0,
      idleSinceMs: ctx.simTimeMs,
      bouquetStage: null,
      loopWork: false,
    };
    ctx.personalSpiders.set(ps.id, ps);
    player.personalSpiderId = ps.id;
    ctx.pendingEvents.push({
      type: 'spiderAdopted',
      playerId: player.id,
      spiderId: ps.id,
      flowerColor: lure.flowerColor,
    });
  }
}

/**
 * Unified grounded spider movement with vertical wall climbing UP and silk-thread rappelling DOWN.
 * Spiders NEVER jump or teleport vertically across cliffs or drops!
 */
export function stepSpiderTowards(
  ctx: SpiderSystemContext,
  spider: SpiderBase,
  targetX: number,
  targetZ: number,
  speed: number,
  dtSec: number
): { arrived: boolean; blocked: boolean } {
  // Active vertical wall climb UP
  const climbSpeed = ctx.config?.spiderClimbSpeed ?? DEFAULT_WORLD_CONFIG.spiderClimbSpeed;
  if (spider.locomotion === 'climb_up' && spider.climbTargetY !== undefined && spider.climbTargetXZ) {
    spider.y = Math.min(spider.climbTargetY, spider.y + climbSpeed * dtSec);
    if (spider.y >= spider.climbTargetY - 0.01) {
      spider.x = spider.climbTargetXZ.x;
      spider.z = spider.climbTargetXZ.z;
      spider.y = spider.climbTargetY;
      spider.locomotion = 'walk';
      spider.climbTargetY = undefined;
      spider.climbTargetXZ = null;
    }
    return { arrived: false, blocked: false };
  }

  // Active vertical silk-thread rappel DOWN
  const rappelSpeed = ctx.config?.spiderRappelSpeed ?? DEFAULT_WORLD_CONFIG.spiderRappelSpeed;
  if (spider.locomotion === 'rappel_down' && spider.rappelAnchor) {
    const targetY = ctx.findFloorBelow(spider.x, spider.z, spider.y - 0.05, true);
    spider.y = Math.max(targetY, spider.y - rappelSpeed * dtSec);
    if (spider.y <= targetY + 0.01) {
      spider.y = targetY;
      spider.locomotion = 'walk';
      spider.rappelAnchor = null;
    }
    return { arrived: false, blocked: false };
  }

  const dx = targetX - spider.x;
  const dz = targetZ - spider.z;
  const dist = Math.hypot(dx, dz);
  if (dist <= 0.25) {
    spider.locomotion = 'walk';
    return { arrived: true, blocked: false };
  }

  const step = Math.min(dist, speed * dtSec);
  const nx = Math.max(1.2, Math.min(ctx.worldWidthX - 1.2, spider.x + (dx / dist) * step));
  const nz = Math.max(1.2, Math.min(ctx.worldWidthZ - 1.2, spider.z + (dz / dist) * step));
  const ix = Math.floor(nx);
  const iz = Math.floor(nz);
  const sx = Math.floor(spider.x);
  const sz = Math.floor(spider.z);
  const curY = Math.max(1, Math.floor(spider.y + 0.01));

  const atCur = ctx.getBlock(ix, curY, iz);
  const atSpider = ctx.getBlock(sx, curY, sz);
  const belowSpider = curY > 0 ? ctx.getBlock(sx, curY - 1, sz) : 'stone';
  const onCloud = belowSpider === 'cloud' || atSpider === 'cloud';
  const inCanopyOrOnTrunk =
    belowSpider === 'leaves' ||
    atSpider === 'leaves' ||
    belowSpider === 'tree_trunk' ||
    belowSpider === 'wood';

  spider.yaw = Math.atan2(dx, dz);

  // Case A: Cloud ahead — spiders may walk freely ON clouds once up there, NEVER climb up onto clouds!
  if (atCur === 'cloud') {
    if (!onCloud) {
      return { arrived: false, blocked: true };
    }
    if (curY + 1 < WORLD_HEIGHT && !isSolidBlock(ctx.getBlock(ix, curY + 1, iz))) {
      spider.locomotion = 'walk';
      spider.rappelAnchor = null;
      spider.x = nx;
      spider.z = nz;
      spider.y = curY + 1;
      return { arrived: Math.hypot(targetX - spider.x, targetZ - spider.z) <= 0.25, blocked: false };
    }
    return { arrived: false, blocked: true };
  }

  // Case B: Solid climbable non-cloud wall ahead (stone, dirt, grass, wood trunk, etc.)
  if (isSpiderClimbableWall(atCur)) {
    let topY = curY;
    while (topY < WORLD_HEIGHT && isSpiderClimbableWall(ctx.getBlock(ix, topY, iz))) {
      topY++;
    }
    if (topY >= WORLD_HEIGHT || isSolidBlock(ctx.getBlock(ix, topY, iz))) {
      return { arrived: false, blocked: true };
    }
    if (
      isWaterBlock(ctx.getBlock(ix, topY, iz)) ||
      isWaterBlock(ctx.getBlock(ix, topY - 1, iz))
    ) {
      return { arrived: false, blocked: true };
    }
    // Require an unobstructed vertical climb shaft along the spider's side of the wall
    for (let y = curY; y < topY; y++) {
      if (isSolidBlock(ctx.getBlock(sx, y, sz))) {
        return { arrived: false, blocked: true };
      }
    }
    // Snap yaw perpendicularly INTO the wall face so head points straight UP and belly lies flat against the wall
    const cxDelta = ix - sx;
    const czDelta = iz - sz;
    if (cxDelta !== 0 && czDelta === 0) {
      spider.yaw = cxDelta > 0 ? Math.PI / 2 : -Math.PI / 2;
    } else if (czDelta !== 0 && cxDelta === 0) {
      spider.yaw = czDelta > 0 ? 0 : Math.PI;
    } else if (Math.abs(dx) >= Math.abs(dz)) {
      spider.yaw = dx >= 0 ? Math.PI / 2 : -Math.PI / 2;
    } else {
      spider.yaw = dz >= 0 ? 0 : Math.PI;
    }
    spider.locomotion = 'climb_up';
    spider.climbTargetY = topY;
    spider.climbTargetXZ = { x: nx, z: nz };
    return { arrived: false, blocked: false };
  }

  // Case C: Non-solid ahead (air, leaves, flowers, etc.) — free movement inside non-wood tree canopy!
  if (atCur === 'leaves' && inCanopyOrOnTrunk) {
    spider.locomotion = 'walk';
    spider.rappelAnchor = null;
    spider.x = nx;
    spider.z = nz;
    spider.y = curY;
    return { arrived: Math.hypot(targetX - spider.x, targetZ - spider.z) <= 0.25, blocked: false };
  }

  // Strictly scan downward from current level (never teleport upward onto clouds/overhangs/canopies!)
  const nextFloor = ctx.findFloorBelow(nx, nz, curY - 1, inCanopyOrOnTrunk);

  if (
    isWaterBlock(ctx.getBlock(ix, nextFloor, iz)) ||
    isWaterBlock(ctx.getBlock(ix, nextFloor - 1, iz))
  ) {
    return { arrived: false, blocked: true };
  }

  if (nextFloor < spider.y - 0.15) {
    // Attach silk thread at the upper ledge and rappel straight down!
    spider.locomotion = 'rappel_down';
    spider.rappelAnchor = { x: nx, y: spider.y + 0.15, z: nz };
    spider.x = nx;
    spider.z = nz;
    return { arrived: false, blocked: false };
  }

  spider.locomotion = 'walk';
  spider.rappelAnchor = null;
  spider.x = nx;
  spider.z = nz;
  spider.y = nextFloor;
  return { arrived: Math.hypot(targetX - spider.x, targetZ - spider.z) <= 0.25, blocked: false };
}

const COCOON_DROPS = [2.6, 8.8, 4.4, 11.2, 3.4, 9.8, 6.2, 12.2];

/**
 * Shoots a silk thread to the owner and smoothly zips the spider over water or distance.
 * Returns true once the spider lands gently beside the owner.
 */
function stepSpiderZipPullToOwner(
  ctx: SpiderSystemContext,
  spider: PersonalSpider,
  owner: PlayerState,
  dtSec: number
): boolean {
  spider.tethered = true;
  spider.locomotion = 'tethered';
  spider.rappelAnchor = null;
  const dx = owner.x - spider.x;
  const dz = owner.z - spider.z;
  const distXZ = Math.hypot(dx, dz);
  if (distXZ <= 1.45) {
    spider.tethered = false;
    spider.locomotion = 'walk';
    spider.y = ctx.getSpiderSupportY(spider.x, owner.y + 0.5, spider.z);
    spider.yaw = Math.atan2(dx, dz);
    ctx.navStates.delete(spider.id);
    return true;
  }
  const speed = 6.8;
  const step = Math.min(distXZ, speed * dtSec);
  spider.x += (dx / distXZ) * step;
  spider.z += (dz / distXZ) * step;
  const targetY = owner.y + (distXZ > 2.4 ? 0.85 : 0.25);
  spider.y += (targetY - spider.y) * Math.min(1, dtSec * 5.2);
  spider.yaw = Math.atan2(dx, dz);
  return false;
}

export function updatePersonalSpider(
  ctx: SpiderSystemContext,
  spider: PersonalSpider,
  dtMs: number,
  dtSec: number
): void {
  if (spider.happyTimerMs > 0) {
    spider.happyTimerMs = Math.max(0, spider.happyTimerMs - dtMs);
  }
  const owner = ctx.players.get(spider.ownerId);
  if (!owner) return;

  // Safety net: daytime pet spiders must return to the night balloon during dusk/night
  if (spider.spiderColor !== 'glow' && isDaytimeSpiderSleepTime(ctx)) {
    releasePersonalSpiderToWild(ctx, owner);
    if (
      ctx.nightBalloon &&
      ctx.nightBalloon.phase !== 'departing' &&
      ctx.nightBalloon.phase !== 'popped' &&
      !ctx.nightBalloon.spiderIds.includes(spider.id)
    ) {
      ctx.nightBalloon.spiderIds.push(spider.id);
    }
    return;
  }

  const workState = spider.workState ?? 'idle';
  const role = spider.role ?? 'trampoline';
  const spec = SPIDER_WORK_SPECS[role];

  // Loving briefing pause before walking off to craft
  if (workState === 'briefing') {
    spider.tethered = false;
    spider.locomotion = 'walk';
    spider.yaw = Math.atan2(owner.x - spider.x, owner.z - spider.z);
    spider.briefTimerMs = Math.max(0, (spider.briefTimerMs ?? SPIDER_BRIEF_DURATION_MS) - dtMs);
    if (spider.briefTimerMs <= 0) {
      spider.workState = 'going_to_work';
    }
    return;
  }

  // Visible crafting state machine: walk/detour/climb/rappel to material (or throw silk thread at firefly!) -> work -> deliver!
  if (workState === 'going_to_work' && spider.workTarget && !owner.ridingBalloonId) {
    spider.tethered = false;
    if (role === 'firefly_lamp' && spider.targetFireflyId) {
      const ff = ctx.fireflies.get(spider.targetFireflyId);
      if (ff) {
        spider.workTarget = { x: ff.x, y: ff.y, z: ff.z };
        const fDist = Math.hypot(ff.x - spider.x, ff.z - spider.z);
        // Catch firefly with a thrown silk thread across water or distance!
        if (fDist <= 5.5 && spider.locomotion !== 'climb_up' && spider.locomotion !== 'rappel_down') {
          spider.yaw = Math.atan2(ff.x - spider.x, ff.z - spider.z);
          ff.caughtBySpiderId = spider.id;
          spider.catchThreadTarget = { x: ff.x, y: ff.y, z: ff.z };
          spider.workState = 'working';
          spider.workProgress = 0;
          spider.happyTimerMs = 400;
          spider.locomotion = 'walk';
          return;
        }
      }
    }
    const dist = Math.hypot(spider.workTarget.x - spider.x, spider.workTarget.z - spider.z);
    const catchRadius = role === 'firefly_lamp' ? 5.5 : 0.65;
    if (dist <= catchRadius && spider.locomotion !== 'climb_up' && spider.locomotion !== 'rappel_down') {
      if (role === 'firefly_lamp' && spider.targetFireflyId) {
        const ff = ctx.fireflies.get(spider.targetFireflyId);
        if (ff) {
          ff.caughtBySpiderId = spider.id;
          spider.catchThreadTarget = { x: ff.x, y: ff.y, z: ff.z };
        }
      }
      spider.workState = 'working';
      spider.workProgress = 0;
      spider.happyTimerMs = 400;
      spider.locomotion = 'walk';
    } else {
      const navRes = stepSpiderSmart(ctx, spider, spider.workTarget.x, spider.workTarget.z, 3.2, dtMs, dtSec);
      if (navRes.stuck) {
        if (role === 'firefly_lamp' && spider.targetFireflyId) {
          const ff = ctx.fireflies.get(spider.targetFireflyId);
          if (ff && Math.hypot(ff.x - spider.x, ff.z - spider.z) <= 8.0) {
            spider.yaw = Math.atan2(ff.x - spider.x, ff.z - spider.z);
            ff.caughtBySpiderId = spider.id;
            spider.catchThreadTarget = { x: ff.x, y: ff.y, z: ff.z };
            spider.workState = 'working';
            spider.workProgress = 0;
            spider.locomotion = 'walk';
            return;
          }
          let altFf: Firefly | null = null;
          for (const cand of ctx.fireflies.values()) {
            if (!cand.caughtBySpiderId && cand.id !== spider.targetFireflyId) {
              altFf = cand;
              break;
            }
          }
          if (altFf) {
            spider.targetFireflyId = altFf.id;
            spider.workTarget = { x: altFf.x, y: altFf.y, z: altFf.z };
            const nav = getNavState(ctx, spider.id);
            nav.blockedCount = 0;
            return;
          }
        }
        const nav = getNavState(ctx, spider.id);
        nav.failedTargets.push({ x: spider.workTarget.x, z: spider.workTarget.z });
        nav.blockedCount = 0;
        nav.detourTarget = null;
        if (nav.failedTargets.length >= 3) {
          spider.workState = 'working';
          spider.workProgress = 0;
          spider.locomotion = 'walk';
        } else {
          const altSpot = findNearbyMaterialSpot(ctx, spider.x, spider.z, spec.preferredBlocks, nav.failedTargets);
          spider.workTarget = altSpot;
          if (role === 'woodcutter') assignWoodcutterChopBase(ctx, spider, altSpot);
        }
      }
    }
    return;
  }

  if (workState === 'working' && spider.workTarget) {
    spider.tethered = false;
    spider.locomotion = 'walk';
    const scaledDuration = Math.max(
      400,
      spec.durationMs * (ctx.config?.spiderWorkDurationScale ?? DEFAULT_WORLD_CONFIG.spiderWorkDurationScale)
    );
    const nextProgress = Math.min(1, (spider.workProgress ?? 0) + dtMs / scaledDuration);
    spider.workProgress = nextProgress;
    spider.y = ctx.getSpiderSupportY(spider.x, spider.y, spider.z);

    // Woodcutter spider: chop trunk (0..0.64), pause respectfully (0.64..0.82), then gently plant a sapling (0.82..1.0)!
    if (role === 'woodcutter' && spider.chopBase) {
      const cb = spider.chopBase;
      spider.yaw = Math.atan2(cb.x + 0.5 - spider.x, cb.z + 0.5 - spider.z);
      if (nextProgress < 0.64) {
        spider.plantingPhase = null;
        const init = cb.initialCount ?? Math.max(1, cb.remaining);
        const targetRemaining = Math.max(0, Math.ceil((1 - nextProgress / 0.64) * init));
        if (cb.remaining > targetRemaining) {
          const topY = cb.y + cb.remaining - 1;
          if (ctx.getBlock(cb.x, topY, cb.z) === 'tree_trunk') {
            ctx.setBlock(cb.x, topY, cb.z, 'air');
            ctx.scheduleUnsupportedLeaves(cb.x, topY, cb.z);
          }
          cb.remaining--;
        }
      } else if (nextProgress < 0.82) {
        // Ensure trunk is fully felled before pausing
        while (cb.remaining > 0) {
          const topY = cb.y + cb.remaining - 1;
          if (ctx.getBlock(cb.x, topY, cb.z) === 'tree_trunk') {
            ctx.setBlock(cb.x, topY, cb.z, 'air');
            ctx.scheduleUnsupportedLeaves(cb.x, topY, cb.z);
          }
          cb.remaining--;
        }
        spider.plantingPhase = 'pause';
      } else {
        while (cb.remaining > 0) {
          const topY = cb.y + cb.remaining - 1;
          if (ctx.getBlock(cb.x, topY, cb.z) === 'tree_trunk') {
            ctx.setBlock(cb.x, topY, cb.z, 'air');
            ctx.scheduleUnsupportedLeaves(cb.x, topY, cb.z);
          }
          cb.remaining--;
        }
        spider.plantingPhase = 'plant';
        if (!cb.planted) {
          cb.planted = true;
          const ground = cb.y > 0 ? ctx.getBlock(cb.x, cb.y - 1, cb.z) : 'air';
          if ((ground === 'grass' || ground === 'dirt') && ctx.getBlock(cb.x, cb.y, cb.z) === 'air') {
            ctx.setBlock(cb.x, cb.y, cb.z, 'sapling');
            ctx.pendingEvents.push({
              type: 'spiderPlantedSapling',
              spiderId: spider.id,
              x: cb.x,
              y: cb.y,
              z: cb.z,
            });
          }
        }
      }
    } else {
      spider.plantingPhase = null;
      const wtx = spider.workTarget.x - spider.x;
      const wtz = spider.workTarget.z - spider.z;
      if (Math.hypot(wtx, wtz) > 0.08) {
        spider.yaw = Math.atan2(wtx, wtz);
      }
    }

    if (role === 'firefly_lamp' && spider.targetFireflyId) {
      const ff = ctx.fireflies.get(spider.targetFireflyId);
      if (ff && nextProgress < 0.55) {
        spider.catchThreadTarget = { x: ff.x, y: ff.y, z: ff.z };
      } else {
        spider.catchThreadTarget = null;
      }
    } else {
      spider.catchThreadTarget = null;
    }

    if (nextProgress >= 1) {
      if (role === 'firefly_lamp' && spider.targetFireflyId) {
        ctx.fireflies.delete(spider.targetFireflyId);
        spider.targetFireflyId = null;
      }
      spider.catchThreadTarget = null;
      spider.plantingPhase = null;
      spider.workState = 'delivering';
      spider.carryingItem = spec.outputItem;
      spider.happyTimerMs = 1000;
    }
    return;
  }

  // Autonomous 4-flower bouquet & water-vase surprise gift for loved idle pet spiders!
  if (workState === 'bouquet_gathering') {
    spider.tethered = false;
    const stage = spider.bouquetStage ?? 'flower_red';
    const order: NonNullable<PersonalSpider['bouquetStage']>[] = [
      'flower_red',
      'flower_yellow',
      'flower_blue',
      'flower_purple',
      'vase',
      'deliver',
    ];
    const advanceBouquetStage = (): NonNullable<PersonalSpider['bouquetStage']> =>
      order[order.indexOf(stage) + 1] ?? 'deliver';

    const completeBouquetDelivery = (): void => {
      ctx.addInventory(owner, 'flower_vase', 1);
      owner.yaw = Math.atan2(spider.x - owner.x, spider.z - owner.z);
      spider.yaw = Math.atan2(owner.x - spider.x, owner.z - spider.z);
      spider.workState = 'idle';
      spider.bouquetStage = null;
      spider.workTarget = null;
      spider.carryingItem = null;
      spider.idleSinceMs = ctx.simTimeMs;
      spider.happyTimerMs = 2400;
      ctx.navStates.delete(spider.id);
      ctx.pendingEvents.push({
        type: 'spiderWorkDone',
        playerId: owner.id,
        spiderId: spider.id,
        item: 'flower_vase',
        count: 1,
      });
    };

    if (stage === 'deliver') {
      const dist = Math.hypot(owner.x - spider.x, owner.z - spider.z);
      if (
        (dist <= 1.25 && spider.locomotion !== 'climb_up' && spider.locomotion !== 'rappel_down') ||
        owner.ridingBalloonId
      ) {
        completeBouquetDelivery();
      } else if (spider.locomotion === 'tethered') {
        if (stepSpiderZipPullToOwner(ctx, spider, owner, dtSec)) {
          completeBouquetDelivery();
        }
      } else {
        const navRes = stepSpiderSmart(ctx, spider, owner.x, owner.z, 4.2, dtMs, dtSec);
        if (dist > 8.5 || ((navRes.blocked || navRes.stuck) && dist > 2.2)) {
          stepSpiderZipPullToOwner(ctx, spider, owner, dtSec);
        } else if (
          (navRes.stuck && dist <= 6.0) ||
          (owner.inWater && (navRes.blocked || navRes.stuck) && dist <= 6.0)
        ) {
          completeBouquetDelivery();
        }
      }
      return;
    }

    const isFlowerStage = stage !== 'vase';
    const nav = getNavState(ctx, spider.id);
    if (!spider.workTarget) {
      if (isFlowerStage) {
        const found = findNearbyFlowerSpot(ctx, spider.x, spider.z, stage, nav.failedTargets);
        if (!found) {
          nav.failedTargets = [];
          spider.bouquetStage = advanceBouquetStage();
          return;
        }
        spider.workTarget = found;
      } else {
        spider.workTarget = findNearbyMaterialSpot(ctx, spider.x, spider.z, ['water', 'stone'], nav.failedTargets);
      }
    }

    if (isFlowerStage) {
      const stillThere = findFlowerVoxelNear(
        ctx,
        spider.workTarget.x,
        spider.workTarget.y,
        spider.workTarget.z,
        stage
      );
      if (!stillThere) {
        spider.workTarget = null;
        return;
      }
    }

    const dist = Math.hypot(spider.workTarget.x - spider.x, spider.workTarget.z - spider.z);
    const arriveRadius = isFlowerStage ? 0.85 : 1.35;
    if (dist <= arriveRadius && spider.locomotion !== 'climb_up' && spider.locomotion !== 'rappel_down') {
      if (isFlowerStage) {
        const fv = findFlowerVoxelNear(
          ctx,
          spider.workTarget.x,
          spider.workTarget.y,
          spider.workTarget.z,
          stage
        );
        if (fv) {
          ctx.setBlock(fv.x, fv.y, fv.z, 'air');
          ctx.regrowFlowerElsewhere(stage, fv.x, fv.z);
          ctx.pendingEvents.push({
            type: 'mined',
            playerId: spider.id,
            x: fv.x,
            y: fv.y,
            z: fv.z,
            block: stage,
            dropped: stage as ItemType,
          });
        }
      }
      spider.workTarget = null;
      spider.happyTimerMs = 600;
      nav.failedTargets = [];
      const nextStage = advanceBouquetStage();
      spider.bouquetStage = nextStage;
      spider.carryingItem = nextStage === 'deliver' ? 'flower_vase' : stage === 'vase' ? 'flower_vase' : stage;
    } else {
      const navRes = stepSpiderSmart(ctx, spider, spider.workTarget.x, spider.workTarget.z, 2.9, dtMs, dtSec);
      if (navRes.stuck) {
        nav.failedTargets.push({ x: spider.workTarget.x, z: spider.workTarget.z });
        nav.blockedCount = 0;
        nav.detourTarget = null;
        if (nav.failedTargets.length >= 3) {
          spider.workTarget = null;
          nav.failedTargets = [];
          spider.bouquetStage = advanceBouquetStage();
        } else if (isFlowerStage) {
          const alt = findNearbyFlowerSpot(ctx, spider.x, spider.z, stage, nav.failedTargets);
          if (!alt) {
            spider.workTarget = null;
            nav.failedTargets = [];
            spider.bouquetStage = advanceBouquetStage();
          } else {
            spider.workTarget = alt;
          }
        } else {
          spider.workTarget = findNearbyMaterialSpot(ctx, spider.x, spider.z, ['water', 'stone'], nav.failedTargets);
        }
      }
    }
    return;
  }

  if (workState === 'delivering') {
    const dist = Math.hypot(owner.x - spider.x, owner.z - spider.z);
    if (
      (dist <= 1.25 && spider.locomotion !== 'climb_up' && spider.locomotion !== 'rappel_down') ||
      owner.ridingBalloonId
    ) {
      ctx.addInventory(owner, spec.outputItem, spec.outputCount);
      owner.yaw = Math.atan2(spider.x - owner.x, spider.z - owner.z);
      spider.yaw = Math.atan2(owner.x - spider.x, owner.z - spider.z);
      spider.workState = 'idle';
      spider.workTarget = null;
      spider.workProgress = 0;
      spider.carryingItem = null;
      spider.chopBase = null;
      spider.locomotion = 'walk';
      spider.rappelAnchor = null;
      spider.idleSinceMs = ctx.simTimeMs;
      spider.loopCooldownMs = spider.loopWork
        ? (ctx.config?.spiderLoopCooldownMs ?? DEFAULT_WORLD_CONFIG.spiderLoopCooldownMs)
        : 0;
      spider.happyTimerMs = 1800;
      ctx.pendingEvents.push({
        type: 'spiderWorkDone',
        playerId: owner.id,
        spiderId: spider.id,
        item: spec.outputItem,
        count: spec.outputCount,
      });
    } else if (spider.locomotion === 'tethered') {
      stepSpiderZipPullToOwner(ctx, spider, owner, dtSec);
    } else {
      const navRes = stepSpiderSmart(ctx, spider, owner.x, owner.z, 4.6, dtMs, dtSec);
      if (dist > 8.5 || ((navRes.blocked || navRes.stuck) && dist > 2.2)) {
        stepSpiderZipPullToOwner(ctx, spider, owner, dtSec);
      } else if (
        (navRes.stuck && dist <= 6.0) ||
        (owner.inWater && (navRes.blocked || navRes.stuck) && dist <= 6.0)
      ) {
        ctx.addInventory(owner, spec.outputItem, spec.outputCount);
        owner.yaw = Math.atan2(spider.x - owner.x, spider.z - owner.z);
        spider.yaw = Math.atan2(owner.x - spider.x, spider.z - spider.z);
        spider.workState = 'idle';
        spider.workTarget = null;
        spider.workProgress = 0;
        spider.carryingItem = null;
        spider.catchThreadTarget = null;
        spider.chopBase = null;
        spider.locomotion = 'walk';
        spider.rappelAnchor = null;
        spider.idleSinceMs = ctx.simTimeMs;
        spider.loopCooldownMs = spider.loopWork
          ? (ctx.config?.spiderLoopCooldownMs ?? DEFAULT_WORLD_CONFIG.spiderLoopCooldownMs)
          : 0;
        spider.happyTimerMs = 1800;
        ctx.navStates.delete(spider.id);
        ctx.pendingEvents.push({
          type: 'spiderWorkDone',
          playerId: owner.id,
          spiderId: spider.id,
          item: spec.outputItem,
          count: spec.outputCount,
        });
      }
    }
    return;
  }

  // Looped task auto-restart after short happy pause
  if (spider.loopWork && (spider.loopCooldownMs ?? 0) > 0 && !owner.ridingBalloonId) {
    spider.loopCooldownMs = Math.max(0, (spider.loopCooldownMs ?? 0) - dtMs);
    if (spider.loopCooldownMs <= 0) {
      startSpiderWork(ctx, owner, spider);
      return;
    }
  }

  const mode = spider.mode ?? 'follow';
  if (mode === 'stay') {
    spider.tethered = false;
    spider.locomotion = 'walk';
    spider.y = ctx.getSpiderSupportY(spider.x, spider.y, spider.z);
    return;
  }

  // Start autonomous 4-flower bouquet surprise if petted & idle for a while
  // (fast-tracked to 2.5 s after 3+ affectionate pets when owner has no vase yet!)
  const petCount = spider.petCount ?? 0;
  const bouquetDelay =
    petCount >= 3 && (owner.inventory.flower_vase ?? 0) === 0
      ? 2500
      : (ctx.config?.bouquetIdleDelayMs ?? DEFAULT_WORLD_CONFIG.bouquetIdleDelayMs);
  if (
    !spider.loopWork &&
    !owner.ridingBalloonId &&
    petCount >= 1 &&
    ctx.simTimeMs - (spider.idleSinceMs ?? 0) >= bouquetDelay
  ) {
    spider.workState = 'bouquet_gathering';
    spider.bouquetStage = 'flower_red';
    spider.workTarget = findNearbyFlowerSpot(ctx, spider.x, spider.z, 'flower_red');
    spider.happyTimerMs = 800;
    return;
  }

  const groundY = ctx.findFloorBelow(spider.x, spider.z, owner.y - 0.05, true);
  if (owner.ridingBalloonId) {
    // Throw a silk thread up to the flying rider and dangle gently underneath!
    spider.tethered = true;
    spider.locomotion = 'tethered';
    spider.rappelAnchor = null;
    const blendXZ = Math.min(1, dtSec * 4.5);
    const blendY = Math.min(1, dtSec * 5.5);
    spider.x += (owner.x - spider.x) * blendXZ;
    spider.z += (owner.z - spider.z) * blendXZ;
    const targetY = Math.max(groundY + 0.12, owner.y - 1.35);
    spider.y += (targetY - spider.y) * blendY;
    spider.yaw = owner.yaw;
    return;
  }

  if (spider.locomotion === 'tethered') {
    stepSpiderZipPullToOwner(ctx, spider, owner, dtSec);
    return;
  }
  spider.tethered = false;
  const targetX = owner.x - Math.sin(owner.yaw) * 1.1 + 0.5;
  const targetZ = owner.z - Math.cos(owner.yaw) * 1.1;
  const dist = Math.hypot(targetX - spider.x, targetZ - spider.z);
  if (dist > 0.6 || spider.locomotion === 'climb_up' || spider.locomotion === 'rappel_down') {
    if (dist > 8.5) {
      stepSpiderZipPullToOwner(ctx, spider, owner, dtSec);
      return;
    }
    const navRes = stepSpiderSmart(
      ctx,
      spider,
      targetX,
      targetZ,
      Math.min(3.8, Math.max(ctx.config?.spiderWalkSpeed ?? DEFAULT_WORLD_CONFIG.spiderWalkSpeed, dist * 2.2)),
      dtMs,
      dtSec
    );
    if ((navRes.blocked || navRes.stuck) && dist > 2.2) {
      stepSpiderZipPullToOwner(ctx, spider, owner, dtSec);
    }
  }
}

export function updateWorldSpider(
  ctx: SpiderSystemContext,
  spider: WorldSpider,
  dtMs: number,
  dtSec: number
): void {
  // During Night Mode, participating daytime spiders gather to knit, walk a serenade lap, and hang in cocoons!
  if (
    ctx.nightBalloon &&
    (ctx.nightBalloon.phase === 'knitting' ||
      ctx.nightBalloon.phase === 'serenade' ||
      ctx.nightBalloon.phase === 'floating')
  ) {
    const nb = ctx.nightBalloon;
    const idx = nb.spiderIds.indexOf(spider.id);
    if (idx !== -1) {
      const count = Math.max(1, nb.spiderIds.length);
      const angle = (idx / count) * Math.PI * 2;
      if (nb.phase === 'knitting') {
        const rx = nb.x + Math.cos(angle) * 1.45;
        const rz = nb.z + Math.sin(angle) * 1.45;
        const dist = Math.hypot(rx - spider.x, rz - spider.z);
        if (dist > 0.35) {
          stepSpiderSmart(ctx, spider, rx, rz, 2.2, dtMs, dtSec);
        } else {
          spider.x += (rx - spider.x) * Math.min(1, dtSec * 8);
          spider.z += (rz - spider.z) * Math.min(1, dtSec * 8);
          spider.y = ctx.getSpiderSupportY(spider.x, spider.y, spider.z);
          spider.yaw = Math.atan2(nb.x - spider.x, nb.z - spider.z);
          spider.locomotion = 'walk';
          spider.rappelAnchor = null;
        }
      } else if (nb.phase === 'serenade') {
        // Two joyful full dance laps around the balloon playing together before sleep!
        const lapAngle = angle + nb.progress * Math.PI * 4;
        const rx = nb.x + Math.cos(lapAngle) * 1.85;
        const rz = nb.z + Math.sin(lapAngle) * 1.85;
        spider.x += (rx - spider.x) * Math.min(1, dtSec * 7);
        spider.z += (rz - spider.z) * Math.min(1, dtSec * 7);
        spider.y = ctx.getSpiderSupportY(spider.x, spider.y, spider.z);
        spider.yaw = Math.atan2(-Math.sin(lapAngle), Math.cos(lapAngle));
        spider.locomotion = 'walk';
        spider.rappelAnchor = null;
      } else {
        // Floating in cozy real silk cocoons hanging at varied, mostly longer heights BELOW the big night balloon!
        const cx = nb.x + Math.cos(angle) * 1.15;
        const cz = nb.z + Math.sin(angle) * 1.15;
        const drop = COCOON_DROPS[idx % COCOON_DROPS.length];
        const groundY = ctx.findSurfaceY(nb.x, nb.z);
        const cy = Math.max(groundY + 1.15, nb.y - drop);
        spider.x += (cx - spider.x) * Math.min(1, dtSec * 6);
        spider.y += (cy - spider.y) * Math.min(1, dtSec * 6);
        spider.z += (cz - spider.z) * Math.min(1, dtSec * 6);
        spider.yaw = angle + Math.PI;
        spider.locomotion = 'walk';
        spider.rappelAnchor = null;
      }
      return;
    }
  }

  // Cooperative cleanup task: wild spiders summoned by a bouquet help dismantle man-made blocks!
  if (spider.cleanupQueue && spider.cleanupQueue.length > 0 && !spider.nocturnal) {
    while (spider.cleanupQueue.length > 0) {
      const next = spider.cleanupQueue[0];
      const blk = ctx.getBlock(next.x, next.y, next.z);
      if (blk === 'air' || !CLEANUP_ALLOWED_BLOCKS.has(blk)) {
        spider.cleanupQueue.shift();
        spider.cleanupWorkMs = 0;
        continue;
      }
      break;
    }
    if (spider.cleanupQueue.length === 0) {
      spider.cleanupOwnerId = null;
      spider.cleanupWorkMs = 0;
      spider.wanderPauseMs = 900;
      return;
    }
    const target = spider.cleanupQueue[0];
    const tx = target.x + 0.5;
    const tz = target.z + 0.5;
    const dist = Math.hypot(tx - spider.x, tz - spider.z);
    if (dist <= 1.65 && spider.locomotion !== 'climb_up' && spider.locomotion !== 'rappel_down') {
      spider.yaw = Math.atan2(tx - spider.x, tz - spider.z);
      spider.y = ctx.getSpiderSupportY(spider.x, spider.y, spider.z);
      spider.cleanupWorkMs = (spider.cleanupWorkMs ?? 0) + dtMs;
      if (spider.cleanupWorkMs >= 650) {
        spider.cleanupWorkMs = 0;
        spider.cleanupQueue.shift();
        const owner = spider.cleanupOwnerId ? ctx.players.get(spider.cleanupOwnerId) ?? null : null;
        ctx.clearCleanupBlock(owner, target.x, target.y, target.z);
      }
      return;
    }
    const res = stepSpiderSmart(ctx, spider, tx, tz, 2.5, dtMs, dtSec);
    if (res.stuck) {
      // Allow spiders to clear an unreachable man-made block gracefully if totally blocked
      spider.cleanupWorkMs = (spider.cleanupWorkMs ?? 0) + dtMs;
      if (spider.cleanupWorkMs >= 900) {
        spider.cleanupWorkMs = 0;
        spider.cleanupQueue.shift();
        const owner = spider.cleanupOwnerId ? ctx.players.get(spider.cleanupOwnerId) ?? null : null;
        ctx.clearCleanupBlock(owner, target.x, target.y, target.z);
      }
    }
    return;
  }

  // Finish active vertical climb or silk rappel even during pauses
  if (spider.locomotion === 'climb_up' || spider.locomotion === 'rappel_down') {
    stepSpiderTowards(ctx, spider, spider.wanderTarget?.x ?? spider.x, spider.wanderTarget?.z ?? spider.z, 1.6, dtSec);
    return;
  }

  // Free-roaming gentle wandering around home area
  if ((spider.wanderPauseMs ?? 0) > 0) {
    spider.wanderPauseMs = Math.max(0, (spider.wanderPauseMs ?? 0) - dtMs);
    spider.y = ctx.getSpiderSupportY(spider.x, spider.y, spider.z);
    return;
  }

  if (!spider.wanderTarget) {
    const seedAngle = (ctx.tickCount * 0.6180339 + spider.homeX * 1.7 + spider.homeZ * 2.3) % (Math.PI * 2);
    const dist = 2.2 + ((Math.floor(ctx.simTimeMs / 137) + Math.floor(spider.homeX * 3)) % 5);
    const tx = Math.max(2, Math.min(ctx.worldWidthX - 2, spider.homeX + Math.cos(seedAngle) * dist));
    const tz = Math.max(2, Math.min(ctx.worldWidthZ - 2, spider.homeZ + Math.sin(seedAngle) * dist));
    const ty = ctx.findSurfaceY(tx, tz);
    if (!isWaterBlock(ctx.getBlock(Math.floor(tx), ty, Math.floor(tz)))) {
      spider.wanderTarget = { x: tx, z: tz };
    } else {
      spider.wanderPauseMs = 1200;
    }
    return;
  }

  const res = stepSpiderSmart(ctx, spider, spider.wanderTarget.x, spider.wanderTarget.z, 1.6, dtMs, dtSec);
  if (res.arrived || res.stuck) {
    spider.wanderTarget = null;
    ctx.navStates.delete(spider.id);
    spider.wanderPauseMs = res.stuck ? 700 : 1500 + ((ctx.tickCount * 173) % 2000);
  }
}

/**
 * Repairs legacy saves where independent RNG left one or more daytime spider colors missing
 * (e.g. zero purple spiders) by reassigning wild duplicates while keeping every spider & role intact.
 */
export function ensureAllDaySpiderColorsPresent(
  worldSpiders: Map<string, WorldSpider>,
  personalSpiders: Map<string, PersonalSpider>
): void {
  const dayColors: ('red' | 'yellow' | 'blue' | 'purple')[] = ['red', 'yellow', 'blue', 'purple'];
  const counts: Record<'red' | 'yellow' | 'blue' | 'purple', number> = {
    red: 0,
    yellow: 0,
    blue: 0,
    purple: 0,
  };
  const countColor = (c?: string) => {
    if (c === 'red' || c === 'yellow' || c === 'blue' || c === 'purple') counts[c]++;
  };
  for (const sp of worldSpiders.values()) {
    if (!sp.nocturnal) countColor(sp.spiderColor);
  }
  for (const sp of personalSpiders.values()) {
    if (sp.spiderColor !== 'glow') countColor(sp.spiderColor);
  }
  const wildList = Array.from(worldSpiders.values()).filter((sp) => !sp.nocturnal);
  for (const missing of dayColors) {
    if (counts[missing] > 0) continue;
    let donorColor: 'red' | 'yellow' | 'blue' | 'purple' | null = null;
    let maxCount = 1;
    for (const c of dayColors) {
      if (counts[c] > maxCount) {
        maxCount = counts[c];
        donorColor = c;
      }
    }
    if (!donorColor) break;
    const donor = wildList.find((sp) => sp.spiderColor === donorColor);
    if (!donor) continue;
    donor.spiderColor = missing;
    donor.color = SPIDER_COLOR_HEX[missing];
    counts[donorColor]--;
    counts[missing]++;
  }
}
