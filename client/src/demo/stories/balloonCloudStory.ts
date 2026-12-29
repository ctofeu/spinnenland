import { MINE_RADIUS, WORLD_HEIGHT } from '@shared/constants';
import type { IntVec3, PlayerState, WorldSnapshot } from '@shared/types';
import type { DemoIdeaKind } from '../../thoughtBubbles';
import { SpiderBefriendTask } from '../tasks';
import type { DemoContextLike, DemoFrameResult, DemoStory } from '../types';

export interface CloudSculptureBlueprint {
  id: 'arch' | 'heart' | 'tower' | 'spider' | 'crown';
  offsets: IntVec3[];
}

export const CLOUD_SCULPTURES: readonly CloudSculptureBlueprint[] = [
  {
    id: 'arch',
    offsets: [
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 1, z: 0 },
      { x: 0, y: 2, z: 0 },
      { x: 1, y: 2, z: 0 },
      { x: 2, y: 2, z: 0 },
      { x: 2, y: 1, z: 0 },
      { x: 2, y: 0, z: 0 },
    ],
  },
  {
    id: 'heart',
    offsets: [
      { x: 2, y: 0, z: 0 },
      { x: 1, y: 1, z: 0 },
      { x: 2, y: 1, z: 0 },
      { x: 3, y: 1, z: 0 },
      { x: 0, y: 2, z: 0 },
      { x: 1, y: 2, z: 0 },
      { x: 2, y: 2, z: 0 },
      { x: 3, y: 2, z: 0 },
      { x: 4, y: 2, z: 0 },
      { x: 1, y: 3, z: 0 },
      { x: 3, y: 3, z: 0 },
    ],
  },
  {
    id: 'tower',
    offsets: [
      { x: 0, y: 0, z: 0 },
      { x: 2, y: 0, z: 0 },
      { x: 0, y: 1, z: 0 },
      { x: 1, y: 1, z: 0 },
      { x: 2, y: 1, z: 0 },
      { x: 0, y: 2, z: 0 },
      { x: 2, y: 2, z: 0 },
      { x: 1, y: 2, z: 0 },
      { x: 1, y: 3, z: 0 },
    ],
  },
  {
    id: 'spider',
    offsets: [
      { x: 0, y: 0, z: 0 },
      { x: 2, y: 0, z: 0 },
      { x: 0, y: 0, z: 2 },
      { x: 2, y: 0, z: 2 },
      { x: 1, y: 1, z: 1 },
      { x: 0, y: 1, z: 1 },
      { x: 2, y: 1, z: 1 },
      { x: 1, y: 1, z: 0 },
      { x: 1, y: 1, z: 2 },
    ],
  },
  {
    id: 'crown',
    offsets: [
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 0, z: 0 },
      { x: 2, y: 0, z: 0 },
      { x: 3, y: 0, z: 0 },
      { x: 4, y: 0, z: 0 },
      { x: 0, y: 1, z: 0 },
      { x: 2, y: 1, z: 0 },
      { x: 4, y: 1, z: 0 },
    ],
  },
];

/**
 * Expanded balloon flight & drifting pure-cloud sculpture story with full self-cleanup:
 * 1. Ensures silk_balloon & silk_fan.
 * 2. Ascends & flies a wide scenic panoramic loop over the world / buildings.
 * 3. If walkable clouds exist, seeks a cloud island within 48 blocks, flies in 3D, lands ON it.
 * 4. Mines outer cloud voxels & builds a sculpture from the 5-piece CLOUD_SCULPTURES catalog while standing on the cloud.
 * 5. Remounts balloon, flies away so the pure-cloud sculpture drifts free, lands, collects balloon, and watches it drift!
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
    | 'build_sculpture'
    | 'remount_depart'
    | 'descend'
    | 'collect'
    | 'watch_drift' = 'ensure_balloon';
  private phaseTime = 0;
  private befriend: SpiderBefriendTask | null = null;
  private balloonId: string | null = null;
  private move3dCooldown = 0;
  private scenicWaypoints: { x: number; y: number; z: number }[] = [];
  private cloudTarget: IntVec3 | null = null;
  private sculptureBase: IntVec3 | null = null;
  private sculptureOffsets: IntVec3[] = [];
  private sculptureIdx = 0;
  private placedCount = 0;
  private departTarget: { x: number; y: number; z: number } | null = null;

  isSpiderInvolved(): boolean {
    return this.phase === 'ensure_balloon' || this.phase === 'ensure_fan';
  }

  allowsSkyInterrupt(): boolean {
    return this.phase === 'watch_drift' || this.phase === 'place_balloon';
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
    let best: IntVec3 | null = null;
    let bestD2 = maxR * maxR + 1;
    for (let x = minX; x <= maxX; x++) {
      for (let z = minZ; z <= maxZ; z++) {
        const d2 = (x - cx) * (x - cx) + (z - cz) * (z - cz);
        if (d2 >= bestD2) continue;
        for (let y = WORLD_HEIGHT - 3; y >= 13; y--) {
          if (
            ctx.deps.getBlock(x, y, z) === 'cloud' &&
            ctx.deps.getBlock(x, y + 1, z) === 'air' &&
            ctx.deps.getBlock(x, y + 2, z) === 'air'
          ) {
            bestD2 = d2;
            best = { x, y, z };
            break;
          }
        }
      }
    }
    return best;
  }

  private flyToward3d(
    ctx: DemoContextLike,
    me: PlayerState,
    tx: number,
    ty: number,
    tz: number
  ): number {
    const dx = tx - me.x;
    const dy = ty - me.y;
    const dz = tz - me.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > 0.1 && this.move3dCooldown <= 0) {
      ctx.deps.sendCommand({
        type: 'move3d',
        dx: dx / dist,
        dy: dy / dist,
        dz: dz / dist,
      });
      this.move3dCooldown = 0.14;
    }
    return dist;
  }

  step(ctx: DemoContextLike, snap: WorldSnapshot, me: PlayerState, dtSec: number): DemoFrameResult | 'done' {
    this.phaseTime += dtSec;
    this.move3dCooldown = Math.max(0, this.move3dCooldown - dtSec);
    ctx.setIdea('balloon');

    if (this.phase === 'ensure_balloon') {
      if ((me.inventory.silk_balloon ?? 0) >= 1) {
        this.phase = 'ensure_fan';
        this.phaseTime = 0;
        return ctx.calmCam();
      }
      if (!this.befriend) {
        this.befriend = new SpiderBefriendTask({ role: 'balloon', orderWork: true });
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
        this.befriend = new SpiderBefriendTask({ role: 'fan', orderWork: true });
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
      const existing = snap.balloons.find((b) => Math.hypot(b.x - me.x, b.z - me.z) < 4.5);
      if (existing) {
        this.balloonId = existing.id;
        this.phase = 'mount';
        this.phaseTime = 0;
        return ctx.calmCam();
      }
      if ((me.inventory.silk_balloon ?? 0) < 1) return 'done';
      if (ctx.cooldown <= 0) {
        ctx.deps.sendCommand({
          type: 'placeBalloon',
          x: me.x + 1.2,
          y: Math.max(1, Math.floor(me.y)),
          z: me.z,
          kind: 'silk',
        });
        ctx.setCooldown(0.45);
      }
      return ctx.calmCam(0, 0.25, 7.6);
    }

    if (this.phase === 'mount') {
      const b = snap.balloons.find((bl) => bl.id === this.balloonId);
      if (!b) return 'done';
      if (me.ridingBalloonId === b.id) {
        const { w, d } = ctx.worldBounds(snap);
        const hasFan = (me.inventory.silk_fan ?? 0) >= 1;
        this.scenicWaypoints = [];
        if (hasFan) {
          const r = Math.min(18, Math.max(10, Math.min(w, d) * 0.22));
          if (ctx.memory.currentHouse) {
            this.scenicWaypoints.push({
              x: ctx.memory.currentHouse.site.x + 0.5,
              y: 16,
              z: ctx.memory.currentHouse.site.z + 0.5,
            });
          }
          if (ctx.memory.currentFountain) {
            this.scenicWaypoints.push({
              x: ctx.memory.currentFountain.center.x + 0.5,
              y: 16,
              z: ctx.memory.currentFountain.center.z + 0.5,
            });
          }
          for (let i = 0; i < (this.scenicWaypoints.length < 2 ? 3 : 2); i++) {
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
          this.cloudTarget = this.findCloudIsland(ctx, snap, me, 48);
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
          this.cloudTarget = this.findCloudIsland(ctx, snap, me, 48);
          this.phase = this.cloudTarget ? 'seek_cloud' : 'descend';
          this.phaseTime = 0;
        }
      }
      return ctx.calmCam(0.05, 0.24, 12.0);
    }

    if (this.phase === 'seek_cloud') {
      if (!this.cloudTarget) {
        this.cloudTarget = this.findCloudIsland(ctx, snap, me, 48);
      }
      if (!this.cloudTarget) {
        this.phase = 'descend';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.24, 10.5);
      }
      const hasFan = (me.inventory.silk_fan ?? 0) >= 1;
      const distH = Math.hypot(this.cloudTarget.x + 0.5 - me.x, this.cloudTarget.z + 0.5 - me.z);
      if (!hasFan && distH > 5) {
        this.phase = 'descend';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.24, 10.5);
      }
      const dist = this.flyToward3d(
        ctx,
        me,
        this.cloudTarget.x + 0.5,
        this.cloudTarget.y + 2.2,
        this.cloudTarget.z + 0.5
      );
      if (dist <= 1.8 || this.phaseTime > 16) {
        this.move3dStop(ctx);
        this.phase = 'land_on_cloud';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.22, 10.4);
    }

    if (this.phase === 'land_on_cloud') {
      const ct = this.cloudTarget;
      if (!ct) {
        this.phase = 'descend';
        this.phaseTime = 0;
        return ctx.calmCam();
      }
      if (me.y <= ct.y + 1.35 || this.phaseTime > 6) {
        this.move3dStop(ctx);
        if (me.ridingBalloonId) {
          ctx.deps.sendCommand({ type: 'dismountBalloon' });
        }
        const bp = CLOUD_SCULPTURES[ctx.memory.cloudSculptureIdx % CLOUD_SCULPTURES.length];
        ctx.memory.cloudSculptureIdx++;
        this.sculptureOffsets = [...bp.offsets];
        this.sculptureIdx = 0;
        this.placedCount = 0;
        this.sculptureBase = { x: ct.x + 1, y: ct.y + 1, z: ct.z };
        this.phase = (me.inventory.cloud ?? 0) >= this.sculptureOffsets.length ? 'build_sculpture' : 'mine_clouds';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.2, 8.8);
      }
      if (this.move3dCooldown <= 0) {
        ctx.deps.sendCommand({ type: 'move3d', dx: 0, dy: -1, dz: 0 });
        this.move3dCooldown = 0.14;
      }
      return ctx.calmCam(0, 0.22, 9.6);
    }

    if (this.phase === 'mine_clouds') {
      if ((me.inventory.cloud ?? 0) >= this.sculptureOffsets.length || this.phaseTime > 10) {
        this.phase = 'build_sculpture';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.2, 9.2);
      }
      const px = Math.floor(me.x);
      const py = Math.floor(me.y);
      const pz = Math.floor(me.z);
      const rMine = Math.floor(MINE_RADIUS);
      let cloudPos: IntVec3 | null = null;
      let bestMineD2 = rMine * rMine + 1;
      for (let dx = -rMine; dx <= rMine; dx++) {
        for (let dz = -rMine; dz <= rMine; dz++) {
          const d2 = dx * dx + dz * dz;
          if (d2 >= bestMineD2) continue;
          const x = px + dx;
          const z = pz + dz;
          for (let y = 13; y <= WORLD_HEIGHT - 2; y++) {
            if (x === px && z === pz && y === py - 1) continue;
            if (ctx.deps.getBlock(x, y, z) === 'cloud') {
              bestMineD2 = d2;
              cloudPos = { x, y, z };
              break;
            }
          }
        }
      }
      if (!cloudPos) {
        this.phase = 'build_sculpture';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.2, 9.2);
      }
      if (ctx.cooldown <= 0) {
        ctx.deps.sendCommand({ type: 'mineBlock', x: cloudPos.x, y: cloudPos.y, z: cloudPos.z });
        ctx.setCooldown(0.4);
      }
      return ctx.calmCam(0, 0.2, 8.8);
    }

    if (this.phase === 'build_sculpture') {
      if (
        !this.sculptureBase ||
        this.sculptureIdx >= this.sculptureOffsets.length ||
        (me.inventory.cloud ?? 0) < 1 ||
        this.phaseTime > 18
      ) {
        this.departTarget = { x: me.x + 6, y: me.y + 2.5, z: me.z + 2 };
        this.phase = 'remount_depart';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.22, 10.0);
      }
      if (ctx.cooldown > 0) return ctx.calmCam(0, 0.16, 9.6);
      const off = this.sculptureOffsets[this.sculptureIdx];
      const tx = this.sculptureBase.x + off.x;
      const ty = this.sculptureBase.y + off.y;
      const tz = this.sculptureBase.z + off.z;
      const res = ctx.tryPlaceBlock(snap, me, tx, ty, tz, 'cloud', { clearSoft: false });
      if (res === 'sent' || res === 'placed') {
        this.placedCount++;
        this.sculptureIdx++;
        ctx.setCooldown(0.45);
      } else if (res === 'failed' || res === 'out_of_range') {
        this.sculptureIdx++;
      }
      return ctx.calmCam(0, 0.16, 9.8);
    }

    if (this.phase === 'remount_depart') {
      const b =
        (this.balloonId ? snap.balloons.find((bl) => bl.id === this.balloonId) : undefined) ??
        snap.balloons.find((bl) => Math.hypot(bl.x - me.x, bl.z - me.z) < 8);
      if (!me.ridingBalloonId) {
        if (b) {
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
          if (this.phaseTime > 5) {
            this.phase = 'descend';
            this.phaseTime = 0;
          }
          return ctx.calmCam(0, 0.24, 9.2);
        }
        if ((me.inventory.silk_balloon ?? 0) >= 1 && this.phaseTime < 3) {
          if (ctx.cooldown <= 0) {
            ctx.deps.sendCommand({
              type: 'placeBalloon',
              x: me.x + 1.0,
              y: Math.max(1, Math.floor(me.y)),
              z: me.z,
              kind: 'silk',
            });
            ctx.setCooldown(0.45);
          }
          return ctx.calmCam(0, 0.24, 9.2);
        }
        this.phase = 'descend';
        this.phaseTime = 0;
        return ctx.calmCam();
      }
      const dtgt = this.departTarget ?? { x: me.x + 6, y: me.y + 2.5, z: me.z };
      const dist = this.flyToward3d(ctx, me, dtgt.x, dtgt.y, dtgt.z);
      if (dist <= 2.0 || this.phaseTime > 10) {
        this.move3dStop(ctx);
        this.phase = 'descend';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.24, 10.8);
    }

    if (this.phase === 'descend') {
      const groundY = ctx.findSurfaceY(Math.floor(me.x), Math.floor(me.z));
      if (!me.ridingBalloonId || me.y <= groundY + 1.8 || this.phaseTime > 16) {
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
      if (b && this.phaseTime < 6) {
        if (ctx.cooldown <= 0) {
          ctx.deps.sendCommand({ type: 'collectBalloon', balloonId: b.id });
          ctx.setCooldown(0.45);
        }
        return ctx.calmCam(0, 0.24, 7.4);
      }
      if (this.placedCount > 0 && this.sculptureBase) {
        this.phase = 'watch_drift';
        this.phaseTime = 0;
        return ctx.calmCam(0, -0.22, 8.0);
      }
      return 'done';
    }

    // watch_drift: offset skyward camera to watch the pure-cloud sculpture drift free!
    const sb = this.sculptureBase!;
    const driftX = sb.x + this.phaseTime * 0.45;
    const lookYaw = Math.atan2(driftX - me.x, sb.z - me.z);
    if (this.phaseTime >= 6.5) {
      return 'done';
    }
    ctx.faceToward(me, driftX, sb.z, dtSec);
    return {
      demoCameraActive: true,
      targetYaw: lookYaw + Math.PI + 0.16,
      desiredPitch: -0.2,
      desiredDist: 8.6,
      focusPos: {
        x: me.x + (driftX - me.x) * 0.45,
        y: Math.max(me.y + 1.5, sb.y - 1.0),
        z: me.z + (sb.z - me.z) * 0.45,
      },
    };
  }

  private move3dStop(ctx: DemoContextLike): void {
    ctx.deps.sendCommand({ type: 'move3d', dx: 0, dy: 0, dz: 0 });
  }
}
