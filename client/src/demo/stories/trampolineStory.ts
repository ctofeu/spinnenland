import type { IntVec3, PlayerState, WorldSnapshot } from '@shared/types';
import type { DemoIdeaKind } from '../../thoughtBubbles';
import { SpiderBefriendTask } from '../tasks';
import type { DemoContextLike, DemoFrameResult, DemoStory } from '../types';

/**
 * Trampoline bounce story with full self-cleanup:
 * 1. Ensures web_trampoline via Trampoline Spider if missing.
 * 2. Places it, hops on, performs air trick combos, exits cleanly.
 * 3. Mines web_trampoline back into inventory!
 */
export class TrampolineStory implements DemoStory {
  readonly id = 'trampoline' as const;
  readonly idea: DemoIdeaKind = 'trampoline';

  private phase: 'ensure' | 'pick_site' | 'walk_site' | 'place' | 'hop_on' | 'bounce' | 'exit' | 'collect' =
    'ensure';
  private phaseTime = 0;
  private befriend: SpiderBefriendTask | null = null;
  private site: IntVec3 | null = null;
  private tricksDone = 0;
  private hopRetries = 0;
  private walkRetries = 0;

  isSpiderInvolved(): boolean {
    return this.phase === 'ensure';
  }

  allowsSkyInterrupt(): boolean {
    return true;
  }

  onResume(ctx: DemoContextLike): void {
    ctx.setIdea('trampoline');
  }

  step(ctx: DemoContextLike, snap: WorldSnapshot, me: PlayerState, dtSec: number): DemoFrameResult | 'done' {
    this.phaseTime += dtSec;
    ctx.setIdea('trampoline');

    if (this.phase === 'ensure') {
      if ((me.inventory.web_trampoline ?? 0) >= 1) {
        this.phase = 'pick_site';
        this.phaseTime = 0;
        return ctx.calmCam();
      }
      if (!this.befriend) {
        this.befriend = new SpiderBefriendTask({ role: 'play', task: 'web_trampoline', orderWork: true });
      }
      const res = this.befriend.step(ctx, snap, me, dtSec);
      if (res === 'done') {
        this.befriend = null;
        if ((me.inventory.web_trampoline ?? 0) < 1) return 'done';
        this.phase = 'pick_site';
        this.phaseTime = 0;
      }
      return res === 'done' ? ctx.calmCam() : res;
    }

    if (this.phase === 'pick_site') {
      const site = ctx.findFlatMeadow(snap, me, 3);
      if (!site) return 'done';
      this.site = site;
      ctx.startWalk({ x: site.x - 1.2, y: site.y, z: site.z + 0.5 });
      this.phase = 'walk_site';
      this.phaseTime = 0;
      return ctx.calmCam();
    }

    const s = this.site;
    if (!s) return 'done';

    if (this.phase === 'walk_site') {
      const w = ctx.tickWalk(snap, me, dtSec, 1.5);
      if (w !== 'walking' || this.phaseTime > 12) {
        ctx.sendStop(me);
        this.phase = 'place';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.34, 8.0);
    }

    if (this.phase === 'place') {
      if (this.phaseTime > 9) return 'done';
      if (ctx.deps.getBlock(s.x, s.y, s.z) !== 'web_trampoline') {
        if ((me.inventory.web_trampoline ?? 0) < 1) return 'done';
        if (ctx.cooldown > 0) return ctx.calmCam(0, 0.3, 8.0);
        const res = ctx.tryPlaceBlock(snap, me, s.x, s.y, s.z, 'web_trampoline');
        if (res === 'out_of_range') {
          if (this.walkRetries < 2) {
            this.walkRetries++;
            ctx.startWalk({ x: s.x - 1.0, y: s.y, z: s.z + 0.5 });
            this.phase = 'walk_site';
            this.phaseTime = 0;
            return ctx.calmCam();
          }
          return 'done';
        }
        if (res === 'failed') return 'done';
        if (res === 'sent') {
          ctx.setCooldown(0.4);
          return ctx.calmCam(0, 0.3, 8.0);
        }
        if (res === 'cleared') {
          return ctx.calmCam(0, 0.3, 8.0);
        }
      }
      ctx.startWalk({ x: s.x + 1.0, y: s.y, z: s.z + 1.0 });
      this.phase = 'hop_on';
      this.phaseTime = 0;
      return ctx.calmCam(0, 0.24, 9.5);
    }

    if (this.phase === 'hop_on') {
      if (me.onTrampolineJump) {
        ctx.sendStop(me);
        this.tricksDone = 0;
        this.phase = 'bounce';
        this.phaseTime = 0;
        return ctx.calmCam(0, 0.2, 10.5);
      }
      const w = ctx.tickWalk(snap, me, dtSec, 0.65, { allowTerrainSkills: false });
      if (w === 'stuck' || this.phaseTime > 8) {
        ctx.sendStop(me);
        this.phase = 'collect';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.24, 9.5);
    }

    if (this.phase === 'bounce') {
      if (me.onGround && !me.onTrampolineJump && this.tricksDone < 3) {
        if (this.hopRetries < 2) {
          this.hopRetries++;
          ctx.startWalk({ x: s.x + 1.0, y: s.y, z: s.z + 1.0 });
          this.phase = 'hop_on';
          this.phaseTime = 0;
          return ctx.calmCam(0, 0.24, 9.5);
        }
      }
      // 3 calm bounces including 2-trick air combos!
      if (this.tricksDone < 3 && me.onTrampolineJump && me.vy > 1.0 && ctx.cooldown <= 0) {
        if (this.tricksDone === 0) {
          ctx.deps.sendCommand({ type: 'performAirTrick', trick: 'frontflip' });
        } else if (this.tricksDone === 1) {
          ctx.deps.sendCommand({ type: 'performAirTrick', trick: 'spin' });
          ctx.deps.sendCommand({ type: 'performAirTrick', trick: 'star' });
        } else {
          ctx.deps.sendCommand({ type: 'performAirTrick', trick: 'frontflip' });
          ctx.deps.sendCommand({ type: 'performAirTrick', trick: 'spin' });
        }
        this.tricksDone++;
        ctx.setCooldown(1.25);
      }
      if ((this.tricksDone >= 3 && me.vy > 0.4) || this.phaseTime > 12) {
        ctx.deps.sendCommand({ type: 'performAirTrick', trick: 'exit', dirX: -1, dirZ: 0 });
        this.phase = 'exit';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.16, 11.2);
    }

    if (this.phase === 'exit') {
      if ((me.onGround && !me.onTrampolineJump) || this.phaseTime >= 4.0) {
        ctx.startWalk({ x: s.x - 1.2, y: s.y, z: s.z + 0.5 });
        this.phase = 'collect';
        this.phaseTime = 0;
      }
      return ctx.calmCam(0, 0.26, 9.2);
    }

    // collect trampoline back into inventory!
    const w = ctx.tickWalk(snap, me, dtSec, 1.6);
    if (w !== 'walking' || this.phaseTime > 8) {
      if (ctx.deps.getBlock(s.x, s.y, s.z) === 'web_trampoline') {
        ctx.deps.sendCommand({ type: 'mineBlock', x: s.x, y: s.y, z: s.z });
        return ctx.calmCam(0, 0.3, 7.6);
      }
      return 'done';
    }
    return ctx.calmCam(0, 0.3, 7.8);
  }
}

