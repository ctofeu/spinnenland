import { DEFAULT_WORLD_CONFIG, type WorldConfig } from '../config/worldConfig';
import { WORLD_HEIGHT, isSolidBlock, isWaterBlock } from '../constants';
import type { BlockType, PersonalSpider, PlayerState, SpiderBase } from '../types';

export interface SpiderNavState {
  detourTarget: { x: number; z: number } | null;
  detourRemainingMs: number;
  blockedCount: number;
  preferredTurn: 1 | -1;
  failedTargets: { x: number; z: number }[];
}

export interface SpiderNavContext {
  readonly worldWidthX: number;
  readonly worldWidthZ: number;
  readonly config?: WorldConfig;
  readonly navStates: Map<string, SpiderNavState>;
  getBlock: (x: number, y: number, z: number) => BlockType;
  findFloorBelow: (x: number, z: number, maxBlockY: number, includeLeaves?: boolean) => number;
  getSpiderSupportY: (x: number, y: number, z: number) => number;
}

export function isSpiderClimbableWall(block: BlockType): boolean {
  return isSolidBlock(block) && block !== 'cloud' && block !== 'leaves';
}

export function getSpiderNavState(ctx: SpiderNavContext, id: string): SpiderNavState {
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
  ctx: SpiderNavContext,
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
 * Unified grounded spider movement with vertical wall climbing UP and silk-thread rappelling DOWN.
 * Spiders NEVER jump or teleport vertically across cliffs or drops!
 */
export function stepSpiderTowards(
  ctx: SpiderNavContext,
  spider: SpiderBase,
  targetX: number,
  targetZ: number,
  speed: number,
  dtSec: number
): { arrived: boolean; blocked: boolean } {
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
    for (let y = curY; y < topY; y++) {
      if (isSolidBlock(ctx.getBlock(sx, y, sz))) {
        return { arrived: false, blocked: true };
      }
    }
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

  if (atCur === 'leaves' && inCanopyOrOnTrunk) {
    spider.locomotion = 'walk';
    spider.rappelAnchor = null;
    spider.x = nx;
    spider.z = nz;
    spider.y = curY;
    return { arrived: Math.hypot(targetX - spider.x, targetZ - spider.z) <= 0.25, blocked: false };
  }

  const nextFloor = ctx.findFloorBelow(nx, nz, curY - 1, inCanopyOrOnTrunk);
  if (
    isWaterBlock(ctx.getBlock(ix, nextFloor, iz)) ||
    isWaterBlock(ctx.getBlock(ix, nextFloor - 1, iz))
  ) {
    return { arrived: false, blocked: true };
  }

  if (nextFloor < spider.y - 0.15) {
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

/**
 * Obstacle-aware spider navigation: tries the direct path first, then steers smoothly
 * around water/walls/unclimbable obstacles via angled detours.
 */
export function stepSpiderSmart(
  ctx: SpiderNavContext,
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

  const nav = getSpiderNavState(ctx, spider.id);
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

/**
 * Shoots a silk thread to the owner and smoothly zips the spider over water or distance.
 */
export function stepSpiderZipPullToOwner(
  ctx: SpiderNavContext,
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
