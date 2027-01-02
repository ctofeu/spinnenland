import { CLOUD_DRIFT_INTERVAL_MS, MINE_RADIUS, WORLD_HEIGHT } from '@shared/constants';
import type { IntVec3, PlayerState, WorldSnapshot } from '@shared/types';
import type { DemoIdeaKind } from '../../thoughtBubbles';
import { SpiderBefriendTask } from '../tasks';
import type { DemoContextLike, DemoFrameResult, DemoStory } from '../types';

export interface CloudSculptureBlueprint {
  id: 'arch' | 'heart' | 'tower' | 'spider' | 'crown';
  /**
   * Offsets relative to the single remaining cloud anchor voxel (0, 0, 0) underneath
   * the standing player at (0, 1, 0). Every blueprint attaches at (0, 0, 1), stays
   * strictly in front of the figure (dz >= 1), is 6-connected in build order, and keeps
   * BFS distance <= 5 from (0, 0, 0) so no voxel detaches while building.
   */
  offsets: IntVec3[];
}

export const CLOUD_SCULPTURES: readonly CloudSculptureBlueprint[] = [
  {
    id: 'arch',
    offsets: [
      { x: 0, y: 0, z: 1 },
      { x: -1, y: 0, z: 1 },
      { x: 1, y: 0, z: 1 },
      { x: -1, y: 1, z: 1 },
      { x: 1, y: 1, z: 1 },
      { x: -1, y: 2, z: 1 },
      { x: 1, y: 2, z: 1 },
      { x: 0, y: 2, z: 1 },
    ],
  },
  {
    id: 'heart',
    offsets: [
      { x: 0, y: 0, z: 1 },
      { x: 0, y: 1, z: 1 },
      { x: -1, y: 1, z: 1 },
      { x: 1, y: 1, z: 1 },
      { x: 0, y: 2, z: 1 },
      { x: -1, y: 2, z: 1 },
      { x: 1, y: 2, z: 1 },
      { x: -2, y: 2, z: 1 },
      { x: 2, y: 2, z: 1 },
      { x: -1, y: 3, z: 1 },
      { x: 1, y: 3, z: 1 },
    ],
  },
  {
    id: 'tower',
    offsets: [
      { x: 0, y: 0, z: 1 },
      { x: -1, y: 0, z: 1 },
      { x: 1, y: 0, z: 1 },
      { x: 0, y: 1, z: 1 },
      { x: 0, y: 2, z: 1 },
      { x: -1, y: 2, z: 1 },
      { x: 1, y: 2, z: 1 },
      { x: 0, y: 3, z: 1 },
    ],
  },
  {
    id: 'spider',
    offsets: [
      { x: 0, y: 0, z: 1 },
      { x: 0, y: 1, z: 1 },
      { x: -1, y: 1, z: 1 },
      { x: 1, y: 1, z: 1 },
      { x: -1, y: 0, z: 1 },
      { x: 1, y: 0, z: 1 },
      { x: 0, y: 1, z: 2 },
      { x: -1, y: 1, z: 2 },
      { x: 1, y: 1, z: 2 },
      { x: 0, y: 1, z: 3 },
    ],
  },
  {
    id: 'crown',
    offsets: [
      { x: 0, y: 0, z: 1 },
      { x: -1, y: 0, z: 1 },
      { x: 1, y: 0, z: 1 },
      { x: -2, y: 0, z: 1 },
      { x: 2, y: 0, z: 1 },
      { x: -2, y: 1, z: 1 },
      { x: 0, y: 1, z: 1 },
      { x: 2, y: 1, z: 1 },
    ],
  },
];

const DIRS_6: readonly [number, number, number][] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

const CLOUD_Y_MIN = 12;
const CLOUD_Y_MAX = WORLD_HEIGHT - 3;
const MAX_CLOUD_HARVESTS = 5;
const MAX_LAND_RETRIES = 3;
const WATCH_AIR_DURATION_SEC = 20.0;
const WATCH_GROUND_DURATION_SEC = 5.0;

/**
 * Revamped balloon flight & drifting pure-cloud sculpture story:
 * 1. Ensures silk_balloon & silk_fan and deploys the balloon.
 * 2. Flies directly above the CENTER of a walkable cloud cluster (tracking drift live).
 * 3. Descends steadily onto the center top block and lands cleanly on it.
 * 4. Mines all surrounding cloud blocks in reach farthest-first, leaving only the anchor block under the figure.
 * 5. If inventory still lacks enough cloud blocks for the sculpture, re-deploys balloon, mines the anchor block too,
 *    and continues to the next cloud cluster.
 * 6. Builds the sculpture from the 5-piece CLOUD_SCULPTURES catalog anchored at the last block.
 * 7. Flies a short distance away while staying airborne, faces the drifting cloud, and observes for 20s with a
 *    slowly rotating camera framing both figure and cloud.
 * 8. Lands calmly back on the ground and takes one final 5s glance up at the cloud before finishing.
 */
export class BalloonCloudStory implements DemoStory {
  readonly id = 'balloon_clouds' as const;
  readonly idea: DemoIdeaKind = 'balloon';

  private phase:
    | 'ensure_balloon'
    | 'ensure_fan'
    | 'place_balloon'
    | 'mount'
    | 'scenic_flight'
    | 'seek_cloud'
    | 'land_on_cloud'
    | 'mine_clouds'
    | 'mine_anchor_next'
    | 'build_sculpture'
    | 'depart_hover'
    | 'watch_air'
    | 'descend'
    | 'collect'
    | 'watch_ground' = 'ensure_balloon';

  private phaseTime = 0;
  private befriend: SpiderBefriendTask | null = null;
  private balloonId: string | null = null;
  private move3dCooldown = 0;
  private retrackCooldown = 0;
  private settledTime = 0;
  private scenicWaypoints: { x: number; y: number; z: number }[] = [];
  private cloudTarget: IntVec3 | null = null;
  private anchorBlock: IntVec3 | null = null;
  private cloudHarvestCount = 0;
  private landRetries = 0;
  private sculptureBase: IntVec3 | null = null;
  private sculptureOffsets: IntVec3[] = [];
  private sculptureIdx = 0;
  private placedCount = 0;
  private departTarget: { x: number; y: number; z: number } | null = null;
  private trackedCloudPos: { x: number; y: number; z: number } | null = null;
  private watchOrbitBaseYaw = 0;

  isSpiderInvolved(): boolean {
    return this.phase === 'ensure_balloon' || this.phase === 'ensure_fan';
  }

  allowsSkyInterrupt(): boolean {
    return this.phase === 'watch_ground' || this.phase === 'place_balloon';
  }

  private pickBlueprintIfNeeded(ctx: DemoContextLike): void {
    if (this.sculptureOffsets.length > 0) return;
    const bp = CLOUD_SCULPTURES[ctx.memory.cloudSculptureIdx % CLOUD_SCULPTURES.length];
    ctx.memory.cloudSculptureIdx++;
    this.sculptureOffsets = [...bp.offsets];
    this.sculptureIdx = 0;
    this.placedCount = 0;
  }

  private pickClusterCenterLandable(
    ctx: DemoContextLike,
    cluster: IntVec3[]
  ): IntVec3 | null {
    const landable: IntVec3[] = [];
    let sumX = 0;
    let sumZ = 0;
    for (let i = 0; i < cluster.length; i++) {
      const v = cluster[i];
      sumX += v.x;
      sumZ += v.z;
      if (
        ctx.deps.getBlock(v.x, v.y + 1, v.z) === 'air' &&
        ctx.deps.getBlock(v.x, v.y + 2, v.z) === 'air'
      ) {
        landable.push(v);
      }
    }
    if (landable.length === 0) return null;
    const avgX = sumX / cluster.length;
    const avgZ = sumZ / cluster.length;
    let best = landable[0];
    let bestDist2 = (best.x - avgX) * (best.x - avgX) + (best.z - avgZ) * (best.z - avgZ);
    for (let i = 1; i < landable.length; i++) {
      const v = landable[i];
      const d2 = (v.x - avgX) * (v.x - avgX) + (v.z - avgZ) * (v.z - avgZ);
      if (d2 < bestDist2 - 0.01 || (Math.abs(d2 - bestDist2) <= 0.01 && v.y > best.y)) {
        best = v;
        bestDist2 = d2;
      }
    }
    return best;
  }

  private findCloudIsland(
    ctx: DemoContextLike,
    snap: WorldSnapshot,
    me: PlayerState,
    maxR = 48
  ): IntVec3 | null {
    const { w, d } = ctx.worldBounds(snap);
    const cx = Math.floor(me.x);
    const cz = Math.floor(me.z);
    const minX = Math.max(2, cx - maxR);
    const maxX = Math.min(w - 3, cx + maxR);
    const minZ = Math.max(2, cz - maxR);
    const maxZ = Math.min(d - 3, cz + maxR);

    const cloudSet = new Set<string>();
    const cloudList: IntVec3[] = [];
    for (let x = minX; x <= maxX; x++) {
      for (let z = minZ; z <= maxZ; z++) {
        for (let y = CLOUD_Y_MIN; y <= CLOUD_Y_MAX; y++) {
          if (ctx.deps.getBlock(x, y, z) === 'cloud') {
            const k = `${x},${y},${z}`;
            cloudSet.add(k);
            cloudList.push({ x, y, z });
          }
        }
      }
    }
    if (cloudList.length === 0) return null;

    const visited = new Set<string>();
    let bestCenter: IntVec3 | null = null;
    let bestScore = Infinity;

    for (let i = 0; i < cloudList.length; i++) {
      const seed = cloudList[i];
      const sk = `${seed.x},${seed.y},${seed.z}`;
      if (visited.has(sk)) continue;
      visited.add(sk);
      const cluster: IntVec3[] = [seed];
      let head = 0;
      while (head < cluster.length) {
        const cur = cluster[head++];
        for (let dIdx = 0; dIdx < 6; dIdx++) {
          const nx = cur.x + DIRS_6[dIdx][0];
          const ny = cur.y + DIRS_6[dIdx][1];
          const nz = cur.z + DIRS_6[dIdx][2];
          const nk = `${nx},${ny},${nz}`;
          if (cloudSet.has(nk) && !visited.has(nk)) {
            visited.add(nk);
            cluster.push({ x: nx, y: ny, z: nz });
          }
        }
      }

      const center = this.pickClusterCenterLandable(ctx, cluster);
      if (!center) continue;

      const dist = Math.hypot(center.x + 0.5 - me.x, center.z + 0.5 - me.z);
      const edgePenalty = center.x >= w - 5 ? 1000 : 0;
      const tinyPenalty = cluster.length < 4 ? 200 : 0;
      const score = edgePenalty + tinyPenalty + dist;
      if (score < bestScore) {
        bestScore = score;
        bestCenter = center;
      }
    }

    return bestCenter;
  }

  private retrackCloudCenter(
    ctx: DemoContextLike,
    snap: WorldSnapshot,
    ref: IntVec3
  ): IntVec3 | null {
    const { w, d } = ctx.worldBounds(snap);
    const minX = Math.max(1, ref.x - 6);
    const maxX = Math.min(w - 2, ref.x + 6);
    const minZ = Math.max(1, ref.z - 6);
    const maxZ = Math.min(d - 2, ref.z + 6);
    const minY = Math.max(CLOUD_Y_MIN, ref.y - 3);
    const maxY = Math.min(CLOUD_Y_MAX, ref.y + 3);

    const cloudSet = new Set<string>();
    const cloudList: IntVec3[] = [];
    for (let x = minX; x <= maxX; x++) {
      for (let z = minZ; z <= maxZ; z++) {
        for (let y = minY; y <= maxY; y++) {
          if (ctx.deps.getBlock(x, y, z) === 'cloud') {
            cloudSet.add(`${x},${y},${z}`);
            cloudList.push({ x, y, z });
          }
        }
      }
    }
    if (cloudList.length === 0) return null;

    // Pick the connected component closest to `ref`
    const visited = new Set<string>();
    let bestCenter: IntVec3 | null = null;
    let bestDist = Infinity;

    for (let i = 0; i < cloudList.length; i++) {
      const seed = cloudList[i];
      const sk = `${seed.x},${seed.y},${seed.z}`;
      if (visited.has(sk)) continue;
      visited.add(sk);
      const cluster: IntVec3[] = [seed];
      let head = 0;
      while (head < cluster.length) {
        const cur = cluster[head++];
        for (let dIdx = 0; dIdx < 6; dIdx++) {
          const nx = cur.x + DIRS_6[dIdx][0];
          const ny = cur.y + DIRS_6[dIdx][1];
          const nz = cur.z + DIRS_6[dIdx][2];
          const nk = `${nx},${ny},${nz}`;
          if (cloudSet.has(nk) && !visited.has(nk)) {
            visited.add(nk);
            cluster.push({ x: nx, y: ny, z: nz });
          }
        }
      }
      const center = this.pickClusterCenterLandable(ctx, cluster);
      if (!center) continue;
      const dist = Math.hypot(center.x - ref.x, center.y - ref.y, center.z - ref.z);
      if (dist < bestDist) {
        bestDist = dist;
        bestCenter = center;
      }
    }
    return bestCenter;
  }

  private updateTrackedCloudPos(ctx: DemoContextLike, snap: WorldSnapshot, dtSec: number): void {
    if (!this.trackedCloudPos) return;
    const { w, d } = ctx.worldBounds(snap);
    const driftMs = snap.worldConfig?.cloudDriftIntervalMs ?? CLOUD_DRIFT_INTERVAL_MS;
    const expectedDriftSpeed = 1 / Math.max(0.5, driftMs / 1000);
    const px = Math.round(this.trackedCloudPos.x);
    const py = Math.round(this.trackedCloudPos.y);
    const pz = Math.round(this.trackedCloudPos.z);

    let sumX = 0;
    let sumY = 0;
    let sumZ = 0;
    let count = 0;
    const minX = Math.max(1, px - 5);
    const maxX = Math.min(w - 2, px + 6);
    const minY = Math.max(CLOUD_Y_MIN, py - 4);
    const maxY = Math.min(WORLD_HEIGHT - 2, py + 4);
    const minZ = Math.max(1, pz - 5);
    const maxZ = Math.min(d - 2, pz + 5);

    for (let x = minX; x <= maxX; x++) {
      for (let z = minZ; z <= maxZ; z++) {
        for (let y = minY; y <= maxY; y++) {
          if (ctx.deps.getBlock(x, y, z) === 'cloud') {
            sumX += x + 0.5;
            sumY += y + 0.5;
            sumZ += z + 0.5;
            count++;
          }
        }
      }
    }

    if (count > 0) {
      const cx = sumX / count;
      const cy = sumY / count;
      const cz = sumZ / count;
      const blend = Math.min(1, dtSec * 3.0);
      this.trackedCloudPos.x += (cx - this.trackedCloudPos.x) * blend;
      this.trackedCloudPos.y += (cy - this.trackedCloudPos.y) * blend;
      this.trackedCloudPos.z += (cz - this.trackedCloudPos.z) * blend;
    } else {
      this.trackedCloudPos.x = Math.min(w - 1, this.trackedCloudPos.x + expectedDriftSpeed * dtSec);
    }
  }

  private flyToward3d(
    ctx: DemoContextLike,
    me: PlayerState,
    tx: number,
    ty: number,
    tz: number,
    step = false
  ): number {
    const dx = tx - me.x;
    const dy = ty - me.y;
    const dz = tz - me.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > 0.08 && this.move3dCooldown <= 0) {
      ctx.deps.sendCommand({
        type: 'move3d',
        dx: dx / dist,
        dy: dy / dist,
        dz: dz / dist,
        step,
      });
      this.move3dCooldown = step ? 0.16 : 0.14;
    }
    return dist;
  }

  private move3dStop(ctx: DemoContextLike): void {
    ctx.deps.sendCommand({ type: 'move3d', dx: 0, dy: 0, dz: 0 });
  }

  step(ctx: DemoContextLike, snap: WorldSnapshot, me: PlayerState, dtSec: number): DemoFrameResult | 'done' {
    this.phaseTime += dtSec;
    this.move3dCooldown = Math.max(0, this.move3dCooldown - dtSec);
    this.retrackCooldown = Math.max(0, this.retrackCooldown - dtSec);
    ctx.setIdea('balloon');

    if (this.phase === 'ensure_balloon') {
      if ((me.inventory.silk_balloon ?? 0) >= 1) {
        this.phase = 'ensure_fan';
        this.phaseTime = 0;
        return ctx.calmCam();
      }
      if (!this.befriend) {
        this.befriend = new SpiderBefriendTask({
          role: 'flier',
          task: 'silk_balloon',
          orderWork: true,
        });
      }
      const res = this.befriend.step(ctx, snap, me, dtSec);
      if (res === 'done') {
        this.befriend = null;
        if ((me.inventory.silk_balloon ?? 0) < 1) return 'done';
        this.phase = 'ensure_fan';
        this.phaseTime = 0;
      }
      return res === 'done' ? ctx.calmCam() : res;
    }

    if (this.phase === 'ensure_fan') {
      if ((me.inventory.silk_fan ?? 0) >= 1) {
        this.phase = 'place_balloon';
        this.phaseTime = 0;
        return ctx.calmCam();
      }
      if (!this.befriend) {
        this.befriend = new SpiderBefriendTask({
          role: 'flier',
          task: 'silk_fan',
          orderWork: true,
        });
      }
      const res = this.befriend.step(ctx, snap, me, dtSec);
      if (res === 'done') {
        this.befriend = null;
        this.phase = 'place_balloon';
        this.phaseTime = 0;
      }
      return res === 'done' ? ctx.calmCam() : res;
    }

    if (this.phase === 'place_balloon') {
      this.pickBlueprintIfNeeded(ctx);
      if (me.ridingBalloonId) {
        this.balloonId = me.ridingBalloonId;
        this.phase = 'mount';
        this.phaseTime = 0;
        return ctx.calmCam();
      }
      if ((me.inventory.silk_balloon ?? 0) < 1) return 'done';
      if (ctx.cooldown <= 0) {
        ctx.deps.sendCommand({ type: 'deployBalloon' });
        ctx.setCooldown(0.45);
      }
      return ctx.calmCam(0, 0.25, 7.6);
    }

    if (this.phase === 'mount') {
      const b = snap.balloons.find((bl) => bl.id === this.balloonId);
      if (!b) return 'done';
      if (me.ridingBalloonId === b.id) {
        this.pickBlueprintIfNeeded(ctx);
        const target = this.findCloudIsland(ctx, snap, me, 64);
        if (target) {
          this.cloudTarget = target;
          this.settledTime = 0;
          this.phase = 'seek_cloud';
          this.phaseTime = 0;
          return ctx.calmCam(0, 0.24, 11.4);
        }
        const { w, d } = ctx.worldBounds(snap);
        const hasFan = (me.inventory.silk_fan ?? 0) >= 1;
        this.scenicWaypoints = [];
        if (hasFan) {
          const r = Math.min(18, Math.max(10, Math.min(w, d) * 0.22));
          for (let i = 0; i < 3; i++) {
            const a = (i * Math.PI * 2) / 3 + 0.4;
            this.scenicWaypoints.push({
              x: Math.max(5, Math.min(w - 6, me.x + Math.cos(a) * r)),
              y: 16,
              z: Math.max(5, Math.min(d - 6, me.z + Math.sin(a) * r)),
            });
          }
        }
        this.phase = 'scenic_flight';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.24, 12.0);
      }
      if (ctx.cooldown <= 0) {
        ctx.deps.sendCommand({
          type: 'interact',
          x: b.x,
          y: b.y,
          z: b.z,
          targetType: 'balloon',
          targetId: b.id,
        });
        ctx.setCooldown(0.45);
      }
      if (this.phaseTime > 6) return 'done';
      return ctx.calmCam(0, 0.24, 7.8);
    }

    if (this.phase === 'scenic_flight') {
      const targetAlt = (me.inventory.silk_fan ?? 0) >= 1 ? 15.5 : 13.5;
      if (this.scenicWaypoints.length === 0) {
        if (me.y >= targetAlt || this.phaseTime > 9) {
          this.move3dStop(ctx);
          this.cloudTarget = this.findCloudIsland(ctx, snap, me, 64);
          this.settledTime = 0;
          this.phase = this.cloudTarget ? 'seek_cloud' : 'descend';
          this.phaseTime = 0;
          return ctx.calmCam(0, 0.24, 12.0);
        }
        if (this.move3dCooldown <= 0) {
          ctx.deps.sendCommand({ type: 'move3d', dx: 0, dy: 1, dz: 0 });
          this.move3dCooldown = 0.14;
        }
        return ctx.calmCam(0.05, 0.24, 12.0);
      }

      if (me.y < targetAlt - 1.5 && this.phaseTime < 8) {
        if (this.move3dCooldown <= 0) {
          ctx.deps.sendCommand({ type: 'move3d', dx: 0, dy: 1, dz: 0 });
          this.move3dCooldown = 0.14;
        }
        return ctx.calmCam(0.04, 0.24, 12.0);
      }

      const wp = this.scenicWaypoints[0];
      const dist = this.flyToward3d(ctx, me, wp.x, wp.y, wp.z);
      if (dist <= 2.4 || this.phaseTime > 12) {
        this.scenicWaypoints.shift();
        this.phaseTime = 0;
        if (this.scenicWaypoints.length === 0) {
          this.move3dStop(ctx);
          this.cloudTarget = this.findCloudIsland(ctx, snap, me, 64);
          this.settledTime = 0;
          this.phase = this.cloudTarget ? 'seek_cloud' : 'descend';
          this.phaseTime = 0;
        }
      }
      return ctx.calmCam(0.05, 0.24, 12.0);
    }

    if (this.phase === 'seek_cloud') {
      if (!me.ridingBalloonId) {
        if ((me.inventory.silk_balloon ?? 0) >= 1 && ctx.cooldown <= 0) {
          ctx.deps.sendCommand({ type: 'deployBalloon' });
          ctx.setCooldown(0.45);
        }
        return ctx.calmCam(0, 0.24, 10.5);
      }
      if (this.cloudTarget && (this.retrackCooldown <= 0 || ctx.deps.getBlock(this.cloudTarget.x, this.cloudTarget.y, this.cloudTarget.z) !== 'cloud')) {
        const updated = this.retrackCloudCenter(ctx, snap, this.cloudTarget);
        this.cloudTarget = updated ?? this.findCloudIsland(ctx, snap, me, 64);
        this.retrackCooldown = 0.3;
      } else if (!this.cloudTarget) {
        this.cloudTarget = this.findCloudIsland(ctx, snap, me, 64);
      }
      if (!this.cloudTarget) {
        this.move3dStop(ctx);
        this.phase = 'descend';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.24, 10.5);
      }

      const ct = this.cloudTarget;
      const hasFan = (me.inventory.silk_fan ?? 0) >= 1;
      const targetX = ct.x + 0.5;
      const targetY = Math.min(WORLD_HEIGHT - 2.2, ct.y + 3.0);
      const targetZ = ct.z + 0.5;
      const distH = Math.hypot(targetX - me.x, targetZ - me.z);
      if (!hasFan && distH > 5) {
        this.move3dStop(ctx);
        this.phase = 'descend';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.24, 10.5);
      }

      if (distH <= 0.45 && me.y >= ct.y + 1.8) {
        this.settledTime += dtSec;
        if (this.move3dCooldown <= 0) {
          this.move3dStop(ctx);
          this.move3dCooldown = 0.14;
        }
        if (this.settledTime >= 0.25) {
          this.move3dStop(ctx);
          this.phase = 'land_on_cloud';
          this.phaseTime = 0;
        }
        return ctx.calmCam(0, 0.22, 10.0);
      }
      this.settledTime = 0;

      if (me.y < ct.y + 2.0) {
        const dx = targetX - me.x;
        const dz = targetZ - me.z;
        const horiz = Math.hypot(dx, dz) || 1;
        if (this.move3dCooldown <= 0) {
          ctx.deps.sendCommand({
            type: 'move3d',
            dx: distH > 1.2 ? (dx / horiz) * 0.6 : 0,
            dy: 1,
            dz: distH > 1.2 ? (dz / horiz) * 0.6 : 0,
            step: distH <= 1.2,
          });
          this.move3dCooldown = 0.14;
        }
      } else if (distH <= 1.2) {
        if (distH > 0.38) {
          this.flyToward3d(ctx, me, targetX, targetY, targetZ, true);
        } else if (this.move3dCooldown <= 0) {
          this.move3dStop(ctx);
          this.move3dCooldown = 0.14;
        }
      } else {
        this.flyToward3d(ctx, me, targetX, targetY, targetZ, false);
      }

      if (this.phaseTime > 16 && distH <= 1.0) {
        this.move3dStop(ctx);
        this.phase = 'land_on_cloud';
        this.phaseTime = 0;
      } else if (this.phaseTime > 20) {
        this.move3dStop(ctx);
        this.phase = 'descend';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.22, 10.6);
    }

    if (this.phase === 'land_on_cloud') {
      if (this.cloudTarget && (this.retrackCooldown <= 0 || ctx.deps.getBlock(this.cloudTarget.x, this.cloudTarget.y, this.cloudTarget.z) !== 'cloud')) {
        const updated = this.retrackCloudCenter(ctx, snap, this.cloudTarget);
        if (updated) this.cloudTarget = updated;
        this.retrackCooldown = 0.3;
      }
      const ct = this.cloudTarget;
      if (!ct) {
        this.phase = 'descend';
        this.phaseTime = 0;
        return ctx.calmCam();
      }

      const targetX = ct.x + 0.5;
      const targetZ = ct.z + 0.5;
      const distH = Math.hypot(targetX - me.x, targetZ - me.z);
      const underMe: IntVec3 = { x: Math.floor(me.x), y: Math.floor(me.y) - 1, z: Math.floor(me.z) };
      const standingOnCloud = ctx.deps.getBlock(underMe.x, underMe.y, underMe.z) === 'cloud';

      if (!me.ridingBalloonId || (me.y <= ct.y + 1.2 && standingOnCloud) || this.phaseTime > 8) {
        this.move3dStop(ctx);
        if (me.ridingBalloonId) {
          ctx.deps.sendCommand({ type: 'dismountBalloon' });
        }
        const finalUnder: IntVec3 = { x: Math.floor(me.x), y: Math.floor(me.y) - 1, z: Math.floor(me.z) };
        if (ctx.deps.getBlock(finalUnder.x, finalUnder.y, finalUnder.z) === 'cloud') {
          this.anchorBlock = finalUnder;
          this.sculptureBase = finalUnder;
          this.landRetries = 0;
          this.phase = 'mine_clouds';
          this.phaseTime = 0;
          return ctx.calmCam(0, 0.2, 8.8);
        }
        if (this.landRetries < MAX_LAND_RETRIES) {
          this.landRetries++;
          this.cloudTarget = this.findCloudIsland(ctx, snap, me, 64);
          this.settledTime = 0;
          this.phase = this.cloudTarget ? 'seek_cloud' : 'descend';
          this.phaseTime = 0;
          return ctx.calmCam(0, 0.22, 9.8);
        }
        this.phase = 'descend';
        this.phaseTime = 0;
        return ctx.calmCam();
      }

      if (this.move3dCooldown <= 0) {
        if (distH > 0.55) {
          ctx.deps.sendCommand({
            type: 'move3d',
            dx: (targetX - me.x) / distH,
            dy: 0,
            dz: (targetZ - me.z) / distH,
            step: true,
          });
          this.move3dCooldown = 0.16;
        } else {
          ctx.deps.sendCommand({ type: 'move3d', dx: 0, dy: -1, dz: 0 });
          this.move3dCooldown = 0.14;
        }
      }
      return ctx.calmCam(0, 0.22, 9.6);
    }

    if (this.phase === 'mine_clouds') {
      const anchor = this.anchorBlock ?? {
        x: Math.floor(me.x),
        y: Math.floor(me.y) - 1,
        z: Math.floor(me.z),
      };
      this.anchorBlock = anchor;

      const rMax = MINE_RADIUS - 0.1;
      const rCeil = Math.ceil(MINE_RADIUS);
      const px = Math.floor(me.x);
      const pz = Math.floor(me.z);
      const bodyY = me.y + 0.6;

      let farthest: IntVec3 | null = null;
      let farthestD2 = -1;
      for (let dx = -rCeil; dx <= rCeil; dx++) {
        for (let dz = -rCeil; dz <= rCeil; dz++) {
          const x = px + dx;
          const z = pz + dz;
          for (let y = CLOUD_Y_MIN; y <= WORLD_HEIGHT - 2; y++) {
            if (x === anchor.x && y === anchor.y && z === anchor.z) continue;
            if (ctx.deps.getBlock(x, y, z) !== 'cloud') continue;
            const reach = Math.hypot(x + 0.5 - me.x, y + 0.5 - bodyY, z + 0.5 - me.z);
            if (reach > rMax) continue;
            const distFromAnchor2 =
              (x - anchor.x) * (x - anchor.x) +
              (y - anchor.y) * (y - anchor.y) +
              (z - anchor.z) * (z - anchor.z);
            if (distFromAnchor2 > farthestD2) {
              farthestD2 = distFromAnchor2;
              farthest = { x, y, z };
            }
          }
        }
      }

      if (!farthest || this.phaseTime > 24) {
        this.pickBlueprintIfNeeded(ctx);
        if ((me.inventory.cloud ?? 0) >= this.sculptureOffsets.length) {
          this.sculptureBase = anchor;
          this.sculptureIdx = 0;
          this.placedCount = 0;
          this.phase = 'build_sculpture';
          this.phaseTime = 0;
          return ctx.calmCam(0, 0.18, 9.6);
        }
        this.phase = 'mine_anchor_next';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.2, 9.2);
      }

      if (ctx.cooldown <= 0) {
        ctx.deps.sendCommand({ type: 'mineBlock', x: farthest.x, y: farthest.y, z: farthest.z });
        ctx.setCooldown(0.38);
      }
      return ctx.calmCam(0, 0.2, 8.8);
    }

    if (this.phase === 'mine_anchor_next') {
      if (!me.ridingBalloonId) {
        if ((me.inventory.silk_balloon ?? 0) >= 1 && ctx.cooldown <= 0) {
          ctx.deps.sendCommand({ type: 'deployBalloon' });
          ctx.setCooldown(0.45);
        }
        return ctx.calmCam(0, 0.2, 9.2);
      }

      const anchor = this.anchorBlock;
      if (anchor && ctx.deps.getBlock(anchor.x, anchor.y, anchor.z) === 'cloud') {
        if (ctx.cooldown <= 0) {
          ctx.deps.sendCommand({ type: 'mineBlock', x: anchor.x, y: anchor.y, z: anchor.z });
          ctx.setCooldown(0.38);
        }
        return ctx.calmCam(0, 0.2, 9.2);
      }

      const nextCloud = this.findCloudIsland(ctx, snap, me, 64);
      if (nextCloud && this.cloudHarvestCount < MAX_CLOUD_HARVESTS) {
        this.cloudHarvestCount++;
        this.cloudTarget = nextCloud;
        this.anchorBlock = null;
        this.settledTime = 0;
        this.phase = 'seek_cloud';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.24, 10.6);
      }
      if (!nextCloud && this.phaseTime < 5.0) {
        return ctx.calmCam(0, 0.22, 9.8);
      }
      this.phase = 'descend';
      this.phaseTime = 0;
      return ctx.calmCam(0, 0.24, 10.0);
    }

    if (this.phase === 'build_sculpture') {
      const anchor = this.anchorBlock ?? this.sculptureBase;
      if (
        !anchor ||
        this.sculptureIdx >= this.sculptureOffsets.length ||
        (me.inventory.cloud ?? 0) < 1 ||
        this.phaseTime > 20
      ) {
        if (!anchor) {
          this.phase = 'descend';
          this.phaseTime = 0;
          return ctx.calmCam();
        }
        // Compute initial centroid of anchor + placed sculpture blocks
        let sumX = anchor.x + 0.5;
        let sumY = anchor.y + 0.5;
        let sumZ = anchor.z + 0.5;
        let total = 1;
        for (let i = 0; i < this.sculptureIdx && i < this.sculptureOffsets.length; i++) {
          const off = this.sculptureOffsets[i];
          const bx = anchor.x + off.x;
          const by = anchor.y + off.y;
          const bz = anchor.z + off.z;
          if (ctx.deps.getBlock(bx, by, bz) === 'cloud') {
            sumX += bx + 0.5;
            sumY += by + 0.5;
            sumZ += bz + 0.5;
            total++;
          }
        }
        this.trackedCloudPos = { x: sumX / total, y: sumY / total, z: sumZ / total };

        const { w, d } = ctx.worldBounds(snap);
        const tx = Math.max(6, Math.min(w - 6, this.trackedCloudPos.x + 5.0));
        const sideZ = this.trackedCloudPos.z > d * 0.5 ? -6.5 : 6.5;
        const tz = Math.max(6, Math.min(d - 6, this.trackedCloudPos.z + sideZ));
        const groundAtTarget = ctx.findSurfaceY(Math.floor(tx), Math.floor(tz));
        const ty = Math.min(WORLD_HEIGHT - 3.0, Math.max(groundAtTarget + 4.5, this.trackedCloudPos.y + 0.8));
        this.departTarget = { x: tx, y: ty, z: tz };
        this.phase = 'depart_hover';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.2, 10.6);
      }

      ctx.faceToward(me, anchor.x + 0.5, anchor.z + 1.5, dtSec);
      const focusSculpture = {
        demoCameraActive: true,
        desiredPitch: 0.18,
        desiredDist: 9.6,
        focusPos: {
          x: anchor.x + 0.5,
          y: anchor.y + 1.5,
          z: anchor.z + 1.1,
        },
      };

      if (ctx.cooldown > 0) return focusSculpture;
      const off = this.sculptureOffsets[this.sculptureIdx];
      const tx = anchor.x + off.x;
      const ty = anchor.y + off.y;
      const tz = anchor.z + off.z;
      const res = ctx.tryPlaceBlock(snap, me, tx, ty, tz, 'cloud', { clearSoft: false });
      if (res === 'sent' || res === 'placed') {
        this.placedCount++;
        this.sculptureIdx++;
        ctx.setCooldown(0.48);
      } else if (res === 'failed' || res === 'out_of_range') {
        this.sculptureIdx++;
      }
      return focusSculpture;
    }

    if (this.phase === 'depart_hover') {
      if (this.trackedCloudPos && this.anchorBlock) {
        const distFromAnchor = Math.hypot(me.x - (this.anchorBlock.x + 0.5), me.z - (this.anchorBlock.z + 0.5));
        if (distFromAnchor > 1.5) {
          this.updateTrackedCloudPos(ctx, snap, dtSec);
        }
      }

      if (!me.ridingBalloonId) {
        const b =
          (this.balloonId ? snap.balloons.find((bl) => bl.id === this.balloonId) : undefined) ??
          snap.balloons.find((bl) => Math.hypot(bl.x - me.x, bl.z - me.z) < 8);
        if (b && this.phaseTime < 3) {
          this.balloonId = b.id;
          if (ctx.cooldown <= 0) {
            ctx.deps.sendCommand({
              type: 'interact',
              x: b.x,
              y: b.y,
              z: b.z,
              targetType: 'balloon',
              targetId: b.id,
            });
            ctx.setCooldown(0.45);
          }
          return ctx.calmCam(0, 0.22, 9.6);
        }
        if ((me.inventory.silk_balloon ?? 0) >= 1) {
          if (ctx.cooldown <= 0) {
            ctx.deps.sendCommand({ type: 'deployBalloon' });
            ctx.setCooldown(0.45);
          }
          return ctx.calmCam(0, 0.22, 9.6);
        }
        this.phase = 'descend';
        this.phaseTime = 0;
        return ctx.calmCam();
      }

      const dtgt = this.departTarget ?? { x: me.x + 5, y: me.y + 0.8, z: me.z + 6 };
      const dist = this.flyToward3d(ctx, me, dtgt.x, dtgt.y, dtgt.z);
      if (dist <= 1.3 || this.phaseTime > 9) {
        const cp = this.trackedCloudPos ?? { x: me.x - 5, y: me.y, z: me.z };
        const lookYaw = Math.atan2(cp.x - me.x, cp.z - me.z);
        ctx.deps.sendCommand({ type: 'move3d', dx: 0, dy: 0, dz: 0, facingYaw: lookYaw });
        this.watchOrbitBaseYaw = lookYaw + Math.PI + 0.35;
        this.phase = 'watch_air';
        this.phaseTime = 0;
        this.move3dCooldown = 0.16;
      }
      return ctx.calmCam(0, 0.2, 11.4);
    }

    if (this.phase === 'watch_air') {
      if (!this.trackedCloudPos) {
        this.phase = 'descend';
        this.phaseTime = 0;
        return ctx.calmCam();
      }
      this.updateTrackedCloudPos(ctx, snap, dtSec);
      const cp = this.trackedCloudPos;
      const lookYaw = Math.atan2(cp.x - me.x, cp.z - me.z);

      if (this.phaseTime >= WATCH_AIR_DURATION_SEC) {
        this.move3dStop(ctx);
        this.phase = 'descend';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.22, 10.6);
      }

      if (this.move3dCooldown <= 0) {
        ctx.deps.sendCommand({ type: 'move3d', dx: 0, dy: 0, dz: 0, facingYaw: lookYaw });
        this.move3dCooldown = 0.16;
      }

      const sep = Math.hypot(cp.x - me.x, cp.z - me.z);
      return {
        demoCameraActive: true,
        targetYaw: this.watchOrbitBaseYaw + this.phaseTime * 0.14,
        desiredPitch: 0.18,
        desiredDist: Math.max(11.5, Math.min(20.0, sep * 1.35 + 4.8)),
        focusPos: {
          x: me.x + (cp.x - me.x) * 0.52,
          y: me.y + 0.8 + (cp.y - (me.y + 0.8)) * 0.52,
          z: me.z + (cp.z - me.z) * 0.52,
        },
      };
    }

    if (this.phase === 'descend') {
      this.updateTrackedCloudPos(ctx, snap, dtSec);
      const groundY = ctx.findSurfaceY(Math.floor(me.x), Math.floor(me.z));
      if (!me.ridingBalloonId || me.y <= groundY + 1.5 || this.phaseTime > 18) {
        this.move3dStop(ctx);
        if (me.ridingBalloonId) {
          ctx.deps.sendCommand({ type: 'dismountBalloon' });
        }
        this.phase = 'collect';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.25, 7.6);
      }
      if (this.move3dCooldown <= 0) {
        ctx.deps.sendCommand({ type: 'move3d', dx: 0, dy: -1, dz: 0 });
        this.move3dCooldown = 0.14;
      }
      return ctx.calmCam(0, 0.24, 8.8);
    }

    if (this.phase === 'collect') {
      const b = this.balloonId ? snap.balloons.find((bl) => bl.id === this.balloonId) : undefined;
      if (b && this.phaseTime < 4) {
        if (ctx.cooldown <= 0) {
          ctx.deps.sendCommand({ type: 'collectBalloon', balloonId: b.id });
          ctx.setCooldown(0.45);
        }
        return ctx.calmCam(0, 0.24, 7.4);
      }
      if (this.placedCount > 0 && this.trackedCloudPos) {
        this.phase = 'watch_ground';
        this.phaseTime = 0;
        return ctx.calmCam(0, -0.2, 8.8);
      }
      return 'done';
    }

    // watch_ground: final 5s look from ground up toward the drifting cloud sculpture
    this.updateTrackedCloudPos(ctx, snap, dtSec);
    const cp = this.trackedCloudPos;
    if (!cp || this.phaseTime >= WATCH_GROUND_DURATION_SEC) {
      return 'done';
    }
    ctx.faceToward(me, cp.x, cp.z, dtSec);
    const lookYaw = Math.atan2(cp.x - me.x, cp.z - me.z);
    const horizDist = Math.max(4, Math.hypot(cp.x - me.x, cp.z - me.z));
    const elevAngle = Math.atan2(cp.y - (me.y + 1.2), horizDist);
    return {
      demoCameraActive: true,
      targetYaw: lookYaw + Math.PI + 0.22,
      desiredPitch: -Math.min(0.42, Math.max(0.16, elevAngle * 0.55)),
      desiredDist: 9.2,
      focusPos: {
        x: me.x + (cp.x - me.x) * 0.45,
        y: Math.max(me.y + 1.4, cp.y - 1.2),
        z: me.z + (cp.z - me.z) * 0.45,
      },
    };
  }
}
