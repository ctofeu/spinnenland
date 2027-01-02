import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WORLD_CONFIG,
  WORLD_CONFIG_SPECS,
  mergeWorldConfig,
  sanitizeWorldConfigPatch,
} from '@shared/config/worldConfig';
import { WorldSimulation, isDualActionTarget } from '@shared/simulation';
import {
  clearWildGlowMushrooms,
  hasDirectSunlightAt,
} from '@shared/systems/dayNightSystem';
import type { BlockType } from '@shared/types';
import {
  CLIENT_CONFIG_SPECS,
  DEFAULT_CLIENT_CONFIG,
} from '../../../client/src/config/clientConfig';
import {
  computeOccludingVoxelsCore,
  computeSpringArmDistance,
} from '../../../client/src/cameraMath';
import { DemoController } from '../../../client/src/demo/demoController';

describe('Central Config Architecture & 6-Direction Camera Occlusion', () => {
  it('validates bounds, bilingual labels, and curated editableInInfo subset for all specs', () => {
    for (const specs of [WORLD_CONFIG_SPECS, CLIENT_CONFIG_SPECS]) {
      const editableCount = specs.filter((s) => s.editableInInfo).length;
      expect(editableCount).toBeGreaterThan(0);
      expect(editableCount).toBeLessThan(specs.length);

      for (const s of specs) {
        expect(s.min, s.key).toBeLessThan(s.max);
        expect(s.step, s.key).toBeGreaterThan(0);
        expect(s.defaultValue, s.key).toBeGreaterThanOrEqual(s.min);
        expect(s.defaultValue, s.key).toBeLessThanOrEqual(s.max);
        expect(s.label.de.trim().length, `${s.key}.de`).toBeGreaterThan(0);
        expect(s.label.en.trim().length, `${s.key}.en`).toBeGreaterThan(0);
      }
    }
    expect(DEFAULT_WORLD_CONFIG.dayNightCycleMs).toBe(480000);
    expect(DEFAULT_CLIENT_CONFIG.camDefaultDist).toBe(10.5);
  });

  it('clamps out-of-range patches and enforces duskStart < nightStart < dawnStart ordering', () => {
    const clean = sanitizeWorldConfigPatch({
      dayNightCycleMs: 99999999,
      spiderWorkDurationScale: 0.01,
      cloudAnchorRadius: 99,
      unknownKey: 123,
    } as Record<string, unknown>);
    expect(clean.dayNightCycleMs).toBe(1800000);
    expect(clean.spiderWorkDurationScale).toBe(0.25);
    expect(clean.cloudAnchorRadius).toBe(12);
    expect((clean as Record<string, unknown>).unknownKey).toBeUndefined();

    const ordered = mergeWorldConfig(DEFAULT_WORLD_CONFIG, {
      duskStart: 0.8,
      nightStart: 0.5,
      dawnStart: 0.8,
    });
    expect(ordered.duskStart).toBeLessThan(ordered.nightStart);
    expect(ordered.nightStart).toBeLessThan(ordered.dawnStart);
  });

  it('applies updateWorldConfig live, bumps worldRevision, and round-trips through save/load', () => {
    const sim = new WorldSimulation(321, { sizeChunks: 3, nightMode: true });
    const revBefore = sim.worldRevision;
    sim.enqueueCommand('host-1', {
      type: 'updateWorldConfig',
      patch: {
        dayNightCycleMs: 240000,
        spiderWorkDurationScale: 0.5,
        cloudAnchorRadius: 8,
      },
    });
    sim.connectPlayer('host-1');
    sim.tick(66);

    expect(sim.config.dayNightCycleMs).toBe(240000);
    expect(sim.config.spiderWorkDurationScale).toBe(0.5);
    expect(sim.config.cloudAnchorRadius).toBe(8);
    expect(sim.worldRevision).toBeGreaterThan(revBefore);

    const snap = sim.getSnapshot(false, []);
    expect(snap.worldConfig?.dayNightCycleMs).toBe(240000);
    expect(snap.worldRevision).toBe(sim.worldRevision);

    const saved = sim.exportSave();
    const restored = new WorldSimulation(999, { sizeChunks: 3 });
    restored.loadSave(saved);
    expect(restored.config.dayNightCycleMs).toBe(240000);
    expect(restored.config.spiderWorkDurationScale).toBe(0.5);
    expect(restored.config.cloudAnchorRadius).toBe(8);
    expect(restored.worldRevision).toBe(sim.worldRevision);
  });

  it('respects all 6 directional occlusion options and spring-arm min/backoff settings', () => {
    const blocks = new Map<string, BlockType>();
    const set = (x: number, y: number, z: number, b: BlockType) => blocks.set(`${x},${y},${z}`, b);
    const get = (x: number, y: number, z: number): BlockType => blocks.get(`${x},${y},${z}`) ?? 'air';

    // Enclosed small cave around player (5, 5, 5) with thick ceiling + 2 walls + side pillars
    set(5, 7, 5, 'stone');
    set(5, 8, 5, 'stone');
    set(5, 9, 5, 'stone');
    set(5, 7, 6, 'stone');
    set(5, 7, 7, 'stone');
    set(4, 6, 5, 'stone');
    set(6, 6, 5, 'stone');
    // Wall right in front of player along +Z sightline (camera at z=10 looking toward z=5)
    set(5, 5, 7, 'stone');
    set(5, 6, 7, 'stone');
    // Block just right/left of sightline
    set(4, 5, 7, 'stone');
    set(6, 5, 7, 'stone');
    // Block at player feet (bottom protection)
    set(5, 4, 7, 'stone');

    const base = computeOccludingVoxelsCore(
      { x: 5.5, y: 5, z: 5.5 },
      { x: 5.5, y: 6.2, z: 10.5 },
      0,
      get,
      { topMaxDy: 2, backClearance: 0, bottomMargin: 0 }
    );
    expect(base.has('5,7,5')).toBe(true);
    expect(base.has('5,9,5')).toBe(false);
    expect(base.has('5,7,7')).toBe(false);
    expect(base.has('5,4,7')).toBe(false);

    const tallerAndBack = computeOccludingVoxelsCore(
      { x: 5.5, y: 5, z: 5.5 },
      { x: 5.5, y: 6.2, z: 10.5 },
      0,
      get,
      { topMaxDy: 4, backClearance: 2, bottomMargin: -1, leftOffset: 0.9, rightOffset: 0.9 }
    );
    expect(tallerAndBack.has('5,9,5')).toBe(true);
    expect(tallerAndBack.has('5,7,7')).toBe(true);
    expect(tallerAndBack.has('5,4,7')).toBe(false); // camera ray stays above y=5

    // Spring-arm honors custom minDist & wallBackoff
    const d1 = computeSpringArmDistance(
      { x: 5.5, y: 6, z: 5.5 },
      { x: 5.5, y: 6, z: 12.5 },
      7,
      get,
      1.2,
      0.5
    );
    const d2 = computeSpringArmDistance(
      { x: 5.5, y: 6, z: 5.5 },
      { x: 5.5, y: 6, z: 12.5 },
      7,
      get,
      3.0,
      0.5
    );
    expect(d1).toBeLessThan(d2);
    expect(d2).toBe(3.0);
  });

  it('supports glow_mushroom pickup, melts sunlit mushrooms, and preserves underground ones', () => {
    expect(isDualActionTarget('glow_mushroom')).toBe(true);
    const sim = new WorldSimulation(777, { sizeChunks: 3, nightMode: true });
    const sx = Math.floor(sim.spawnPoint.x);
    const sz = Math.floor(sim.spawnPoint.z);
    const gy = sim.findSurfaceY(sx, sz);

    // Sunlit surface glow mushroom
    sim.setBlock(sx + 1, gy, sz, 'glow_mushroom');
    // Underground roofed glow mushroom (solid stone ceiling directly above)
    sim.setBlock(sx + 2, gy, sz, 'glow_mushroom');
    sim.setBlock(sx + 2, gy + 2, sz, 'stone');

    const ctx = {
      getBlock: (x: number, y: number, z: number) => sim.getBlock(x, y, z),
      setBlock: (x: number, y: number, z: number, b: BlockType) => sim.setBlock(x, y, z, b),
      worldWidthX: sim.worldWidthX,
      worldWidthZ: sim.worldWidthZ,
    };
    expect(hasDirectSunlightAt(ctx, sx + 1, gy, sz)).toBe(true);
    expect(hasDirectSunlightAt(ctx, sx + 2, gy, sz)).toBe(false);

    clearWildGlowMushrooms(ctx as unknown as Parameters<typeof clearWildGlowMushrooms>[0]);
    expect(sim.getBlock(sx + 1, gy, sz)).toBe('air');
    expect(sim.getBlock(sx + 2, gy, sz)).toBe('glow_mushroom');
  });

  it('avoids spider silk zip-pull on open meadow at medium distance (10 blocks)', () => {
    const sim = new WorldSimulation(888, { sizeChunks: 5, nightMode: false });
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(sim.spawnPoint.x);
    const sz = Math.floor(sim.spawnPoint.z);
    const sy = sim.findSurfaceY(sx, sz);
    p.x = sx + 0.5;
    p.y = sy;
    p.z = sz + 0.5;
    p.personalSpiderId = 'sp-test';
    sim.personalSpiders.set('sp-test', {
      id: 'sp-test',
      ownerId: p.id,
      x: sx + 10.5,
      y: sim.findSurfaceY(sx + 10, sz),
      z: sz + 0.5,
      yaw: 0,
      color: '#ef5350',
      spiderColor: 'red',
      role: 'flier',
      hat: 'goggles',
      level: 0,
      xp: 0,
      happyTimerMs: 0,
      mode: 'follow',
      locomotion: 'walk',
    });
    sim.tick(66);
    const sp = sim.personalSpiders.get('sp-test')!;
    expect(sp.locomotion).not.toBe('tethered');
    expect(Boolean(sp.tethered)).toBe(false);
  });

  it('respects DemoController story probability weights (0 disables, 100 picks exclusively)', () => {
    const sim = new WorldSimulation(77, { sizeChunks: 3, nightMode: true });
    const p = sim.connectPlayer('p1');
    const cfg = {
      ...DEFAULT_CLIENT_CONFIG,
      demoWeightSpider: 0,
      demoWeightHouse: 0,
      demoWeightFountain: 100,
      demoWeightTrampoline: 0,
      demoWeightBalloon: 0,
      demoWeightVase: 0,
      demoWeightNightSleep: 0,
      demoWeightNightGlow: 0,
      demoWeightNightStroll: 0,
      demoWeightNightTunnel: 100,
    };
    const demo = new DemoController({
      sendCommand: (cmd) => sim.enqueueCommand(p.id, cmd),
      getBlock: (x, y, z) => sim.getBlock(x, y, z),
      getSnapshot: () => sim.getSnapshot(false, []),
      getPlayerId: () => p.id,
      setPlayerIdea: () => {},
      getSunDirection: () => ({ x: 1, y: 0.5, z: 0 }),
      getMoonDirection: () => ({ x: -1, y: 0.5, z: 0 }),
      getConfig: () => cfg,
    });
    demo.start();

    // Daytime: only fountain weight is 100 -> must pick 'fountain'
    sim.dayTime = 0.25;
    demo.getMemory().lastDaySpiderDay = sim.dayCount;
    demo.update(1.5, 1.5);
    demo.update(2.0, 3.5);
    expect(demo.getActiveStoryId()).toBe('fountain');

    // Nighttime with lamp: only tunnel weight is 100 -> must pick 'night_tunnel'
    p.inventory.firefly_lamp = 1;
    const snap = sim.getSnapshot(false, []);
    snap.dayTime = 0.78;
    const demoNight = new DemoController({
      sendCommand: (cmd) => sim.enqueueCommand(p.id, cmd),
      getBlock: (x, y, z) => sim.getBlock(x, y, z),
      getSnapshot: () => snap,
      getPlayerId: () => p.id,
      setPlayerIdea: () => {},
      getSunDirection: () => ({ x: 1, y: 0.5, z: 0 }),
      getMoonDirection: () => ({ x: -1, y: 0.5, z: 0 }),
      getConfig: () => cfg,
    });
    demoNight.start();
    demoNight.update(0.2, 0.2);
    demoNight.update(2.0, 2.2);
    expect(demoNight.getActiveStoryId()).toBe('night_tunnel');
  });
});
