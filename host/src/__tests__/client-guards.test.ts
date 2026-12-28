import { describe, expect, it } from 'vitest';
import { DEFAULT_HOTBAR_SLOTS, INVENTORY_CATEGORIES } from '@shared/constants';
import { deserializeSave, serializeSave } from '@shared/saveFormat';
import { WorldSimulation } from '@shared/simulation';
import { DemoController } from '../../../client/src/demoController';
import { SPIDER_SCALES_MINOR, computeSpiderMusicalStep } from '../../../client/src/audio';
import { ICONS, itemSvg } from '../../../client/src/hudIcons';
import {
  clearLocalWorldSave,
  loadLocalWorldSave,
  saveLocalWorldSave,
} from '../../../client/src/localSaveStore';

describe('Client resilience & HUD asset guards', () => {
  it('degrades gracefully when IndexedDB is unavailable (Node/private browsing)', async () => {
    const sim = new WorldSimulation(303, { sizeChunks: 3 });
    expect(await loadLocalWorldSave()).toBeNull();
    await expect(saveLocalWorldSave(sim.exportSave())).resolves.toBeUndefined();
    await expect(clearLocalWorldSave()).resolves.toBeUndefined();
  });

  it('provides a valid SVG icon for every inventory and default hotbar item', () => {
    const items = new Set([
      ...DEFAULT_HOTBAR_SLOTS,
      ...INVENTORY_CATEGORIES.flatMap((c) => c.items),
    ]);
    for (const item of items) {
      const svg = itemSvg(item);
      expect(svg, `icon for ${item}`).toContain('<svg');
      expect(svg, `closing tag for ${item}`).toContain('</svg>');
    }
  });

  it('provides valid sound icons and accepts legacy saves with silkBalls', () => {
    expect(ICONS.soundOn).toContain('<svg');
    expect(ICONS.soundOff).toContain('<svg');

    const sim = new WorldSimulation(404, { sizeChunks: 3 });
    const legacyJson = JSON.stringify({ ...sim.exportSave(), silkBalls: [] });
    const restored = deserializeSave(legacyJson);
    expect(restored.seed).toBe(404);
  });

  it('round-trips nightMode, dayTime, dayCount, glowCocoon, and nightBalloon losslessly', () => {
    const sim = new WorldSimulation(909, { sizeChunks: 3, nightMode: true });
    sim.dayTime = 0.77;
    sim.dayCount = 4;
    sim.glowCocoon = {
      spiderId: 'glow-spider',
      x: 12.5,
      y: 8.5,
      z: 14.5,
      onGround: false,
      active: true,
    };
    sim.nightBalloon = {
      id: 'nb-1',
      x: 18.5,
      y: 12.0,
      z: 18.5,
      phase: 'floating',
      progress: 0.4,
      spiderIds: ['s1', 's2'],
      color: '#9b8cff',
    };

    const exported = serializeSave({
      seed: sim.seed,
      worldChunksX: sim.worldChunksX,
      worldChunksZ: sim.worldChunksZ,
      chunks: sim.chunks,
      players: Array.from(sim.players.values()),
      personalSpiders: Array.from(sim.personalSpiders.values()),
      worldSpiders: Array.from(sim.worldSpiders.values()),
      balloons: Array.from(sim.balloons.values()),
      nightMode: sim.nightMode,
      dayTime: sim.dayTime,
      dayCount: sim.dayCount,
      nightBalloon: sim.nightBalloon,
      glowCocoon: sim.glowCocoon,
    });
    const restored = deserializeSave(JSON.stringify(exported));
    expect(restored.nightMode).toBe(true);
    expect(restored.dayTime).toBeCloseTo(0.77, 5);
    expect(restored.dayCount).toBe(4);
    expect(restored.glowCocoon?.spiderId).toBe('glow-spider');
    expect(restored.nightBalloon?.phase).toBe('floating');
  });

  it('interrupts demo mode for full sunset, spider dance, and sunrise, resuming only non-spider work', () => {
    const sim = new WorldSimulation(707, { sizeChunks: 3, nightMode: true });
    const p = sim.connectPlayer('p1');
    let snap = sim.getSnapshot(false, []);

    const demo = new DemoController({
      sendCommand: () => {},
      getBlock: (x, y, z) => sim.getBlock(x, y, z),
      getSnapshot: () => snap,
      getPlayerId: () => p.id,
      setPlayerIdea: () => {},
      getSunDirection: () => ({ x: 1, y: 0.15, z: 0 }),
      getMoonDirection: () => ({ x: -1, y: 0.35, z: 0 }),
    });
    demo.start();

    // 1. Force a non-spider build activity in progress
    const d = demo as unknown as {
      story: string;
      phase: string;
      skySubMode: string;
      pendingBuildSpecs: { dx: number; dy: number; dz: number; item: string }[];
      savedActivity: { story: string; phase: string } | null;
    };
    d.story = 'build_cabin';
    d.phase = 'build_walls';
    d.pendingBuildSpecs = [
      { dx: 0, dy: 0, dz: 0, item: 'wood_wall' },
      { dx: 1, dy: 0, dz: 0, item: 'wood_wall' },
    ];

    // Sunset arrives -> interrupts & captures build_cabin
    snap = { ...sim.getSnapshot(false, []), dayTime: 0.615, dayCount: 1, nightBalloon: null };
    demo.update(0.1, 1);
    expect(d.story).toBe('gaze_sky');
    expect(d.skySubMode).toBe('sunset');
    expect(d.savedActivity?.story).toBe('build_cabin');

    // Spider dance (serenade) starts mid-sunset -> transitions to dance and KEEPS savedActivity!
    snap = {
      ...snap,
      dayTime: 0.655,
      nightBalloon: {
        id: 'nb-day1',
        x: p.x + 2,
        y: p.y + 2,
        z: p.z,
        anchorY: p.y,
        phase: 'serenade',
        progress: 0.2,
        spiderIds: [],
        color: '#9b8cff',
      },
    };
    demo.update(0.1, 2);
    expect(d.skySubMode).toBe('dance');
    expect(d.savedActivity?.story).toBe('build_cabin');

    // Still dancing -> stays watching!
    demo.update(2.0, 4);
    expect(d.story).toBe('gaze_sky');
    expect(d.phase).toBe('watch_dance');

    // Dance finishes -> watches 3.5s wrap-up, then resumes build_cabin with specs intact!
    snap = {
      ...snap,
      dayTime: 0.695,
      nightBalloon: { ...snap.nightBalloon!, phase: 'floating' },
    };
    demo.update(2.0, 6);
    expect(d.story).toBe('gaze_sky');
    demo.update(2.0, 8);
    expect(d.story).toBe('build_cabin');
    expect(d.phase).toBe('build_walls');
    expect(d.pendingBuildSpecs.length).toBe(2);

    // 2. Interrupt a spider-involved activity (friendship) for sunrise -> does NOT resume friendship!
    d.story = 'friendship';
    d.phase = 'pet_spider';
    snap = { ...snap, dayTime: 0.94, dayCount: 1, nightBalloon: null };
    demo.update(0.1, 10);
    expect(d.story).toBe('gaze_sky');
    expect(d.skySubMode).toBe('sunrise');
    expect(d.savedActivity).toBeNull();

    // Still sunrise -> stays watching!
    snap = { ...snap, dayTime: 0.97, dayCount: 1 };
    demo.update(1.0, 11);
    expect(d.story).toBe('gaze_sky');
    expect(d.phase).toBe('watch_sunrise');

    // Sunrise ends -> starts a fresh story ('ponder'), does NOT resume 'pet_spider'!
    snap = { ...snap, dayTime: 0.03, dayCount: 2 };
    demo.update(0.1, 12);
    expect(d.story).not.toBe('gaze_sky');
    expect(d.phase).toBe('ponder');
    expect(d.savedActivity).toBeNull();
  });

  it('computes identical deterministic spider songs across clients and uses minor key when grumpy', () => {
    const cases = [
      { spiderId: 'sp-y', color: 'yellow' as const, role: 'fountain' as const },
      { spiderId: 'sp-r', color: 'red' as const, role: 'balloon' as const },
      { spiderId: 'sp-b', color: 'blue' as const, role: 'trampoline' as const },
      { spiderId: 'sp-p', color: 'purple' as const, role: 'woodcutter' as const },
      { spiderId: 'sp-g', color: 'glow' as const, role: 'firefly_lamp' as const },
    ];
    for (const c of cases) {
      for (let stepIdx = 0; stepIdx < 48; stepIdx++) {
        const a = computeSpiderMusicalStep({
          worldSeed: 1234,
          spiderId: c.spiderId,
          stepIdx,
          color: c.color,
          role: c.role,
          ensemble: true,
          grumpy: false,
        });
        const b = computeSpiderMusicalStep({
          worldSeed: 1234,
          spiderId: c.spiderId,
          stepIdx,
          color: c.color,
          role: c.role,
          ensemble: true,
          grumpy: false,
        });
        expect(a).toEqual(b);
      }
    }

    // Grumpy yellow/red/blue spiders strictly stay inside SPIDER_SCALES_MINOR
    for (const color of ['yellow', 'red', 'blue'] as const) {
      const minor = new Set(SPIDER_SCALES_MINOR[color]);
      let sawNote = false;
      for (let stepIdx = 0; stepIdx < 64; stepIdx++) {
        const step = computeSpiderMusicalStep({
          worldSeed: 42,
          spiderId: `grumpy-${color}`,
          stepIdx,
          color,
          role: 'fountain',
          ensemble: true,
          grumpy: true,
        });
        if (step?.kind === 'hum') {
          sawNote = true;
          expect(minor.has(step.freq)).toBe(true);
        }
      }
      expect(sawNote).toBe(true);
    }

    // Different seeds produce different songs
    const seq1 = Array.from({ length: 32 }, (_, stepIdx) =>
      computeSpiderMusicalStep({
        worldSeed: 1,
        spiderId: 'sp-1',
        stepIdx,
        color: 'yellow',
        role: 'fountain',
        ensemble: true,
        grumpy: false,
      })
    );
    const seq2 = Array.from({ length: 32 }, (_, stepIdx) =>
      computeSpiderMusicalStep({
        worldSeed: 99999,
        spiderId: 'sp-1',
        stepIdx,
        color: 'yellow',
        role: 'fountain',
        ensemble: true,
        grumpy: false,
      })
    );
    expect(seq1).not.toEqual(seq2);
  });

  it('gates dig_tunnel on owning a firefly_lamp and digs a branched lit tunnel returning to surface', () => {
    const sim = new WorldSimulation(808, { sizeChunks: 3, nightMode: false });
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(sim.spawnPoint.x);
    const sz = Math.floor(sim.spawnPoint.z);
    const sy = sim.findSurfaceY(sx, sz);

    // Flatten a generous dry stone-underlain meadow
    for (let dx = -12; dx <= 12; dx++) {
      for (let dz = -12; dz <= 12; dz++) {
        sim.setBlock(sx + dx, 0, sz + dz, 'stone');
        for (let y = 1; y < sy - 1; y++) sim.setBlock(sx + dx, y, sz + dz, 'stone');
        sim.setBlock(sx + dx, sy - 1, sz + dz, 'grass');
        for (let y = sy; y <= sy + 3; y++) sim.setBlock(sx + dx, y, sz + dz, 'air');
      }
    }
    p.x = sx + 0.5;
    p.y = sy;
    p.z = sz + 0.5;
    p.onGround = true;

    let snap = sim.getSnapshot(false, []);
    const demo = new DemoController({
      sendCommand: (cmd) => sim.enqueueCommand(p.id, cmd),
      getBlock: (x, y, z) => sim.getBlock(x, y, z),
      getSnapshot: () => snap,
      getPlayerId: () => p.id,
      setPlayerIdea: () => {},
      getSunDirection: () => ({ x: 1, y: 0.4, z: 0 }),
      getMoonDirection: () => ({ x: -1, y: 0.35, z: 0 }),
    });
    demo.start();
    const d = demo as unknown as {
      story: string;
      phase: string;
      tunnelShaft: { x: number; z: number; surfaceY: number } | null;
      tunnelBranches: { x: number; z: number; dx: number; dz: number; length: number }[];
    };

    // 1. Without a firefly_lamp, dig_tunnel immediately exits!
    p.inventory.firefly_lamp = 0;
    d.story = 'dig_tunnel';
    d.phase = 'start';
    demo.update(0.1, 0);
    expect(d.story).not.toBe('dig_tunnel');

    // 2. With firefly_lamp + ladders, dig_tunnel digs to y=1, builds branches, places lamp & climbs out!
    p.inventory.firefly_lamp = 1;
    p.inventory.ladder = 8;
    d.story = 'dig_tunnel';
    d.phase = 'start';
    d.tunnelShaft = null;
    d.tunnelBranches = [];

    let completed = false;
    let sawLampPlaced = false;
    let minY = p.y;
    for (let i = 0; i < 900; i++) {
      snap = sim.getSnapshot(false, []);
      demo.update(0.1, i * 0.1);
      sim.tick(100);
      if (p.y < minY) minY = p.y;
      if (d.tunnelShaft && d.story !== 'dig_tunnel') {
        completed = true;
        break;
      }
    }

    expect(d.tunnelShaft).not.toBeNull();
    expect(minY).toBeLessThanOrEqual(1.5);
    expect(d.tunnelBranches.length).toBeGreaterThanOrEqual(2);
    expect(completed).toBe(true);
    expect(p.y).toBeGreaterThanOrEqual(sy - 0.3);

    let carvedCells = 0;
    let ladderCells = 0;
    const sh = d.tunnelShaft!;
    for (let y = 1; y < sy; y++) {
      if (sim.getBlock(sh.x, y, sh.z) === 'ladder') ladderCells++;
    }
    for (let dx = -12; dx <= 12; dx++) {
      for (let dz = -12; dz <= 12; dz++) {
        const b1 = sim.getBlock(sx + dx, 1, sz + dz);
        const b2 = sim.getBlock(sx + dx, 2, sz + dz);
        if (b1 === 'firefly_lamp') sawLampPlaced = true;
        if (b1 !== 'stone' && b2 !== 'stone') carvedCells++;
      }
    }
    expect(ladderCells).toBeGreaterThanOrEqual(2);
    expect(carvedCells).toBeGreaterThanOrEqual(6);
    expect(sawLampPlaced).toBe(true);
  });

  it('uses pillar-up and dig-down obstacle skills in demo mode', () => {
    const sim = new WorldSimulation(809, { sizeChunks: 3, nightMode: false });
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(sim.spawnPoint.x);
    const sz = Math.floor(sim.spawnPoint.z);
    const sy = sim.findSurfaceY(sx, sz);

    // 1. Pillar-up out of a 2-block-deep 1x1 stone pit
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        sim.setBlock(sx + dx, sy - 1, sz + dz, 'stone');
        sim.setBlock(sx + dx, sy, sz + dz, 'stone');
        sim.setBlock(sx + dx, sy + 1, sz + dz, 'air');
        sim.setBlock(sx + dx, sy + 2, sz + dz, 'air');
        sim.setBlock(sx + dx, sy + 3, sz + dz, 'air');
      }
    }
    sim.setBlock(sx, sy - 1, sz, 'air');
    sim.setBlock(sx, sy, sz, 'air');
    sim.setBlock(sx, sy - 2, sz, 'stone');

    p.x = sx + 0.5;
    p.y = sy - 1;
    p.z = sz + 0.5;
    p.onGround = true;
    p.inventory.dirt = 4;

    let snap = sim.getSnapshot(false, []);
    const demo = new DemoController({
      sendCommand: (cmd) => sim.enqueueCommand(p.id, cmd),
      getBlock: (x, y, z) => sim.getBlock(x, y, z),
      getSnapshot: () => snap,
      getPlayerId: () => p.id,
      setPlayerIdea: () => {},
      getSunDirection: () => ({ x: 1, y: 0.4, z: 0 }),
      getMoonDirection: () => ({ x: -1, y: 0.35, z: 0 }),
    });
    demo.start();
    const d = demo as unknown as {
      story: string;
      phase: string;
      walkTarget: { x: number; y: number; z: number } | null;
      tickWalk: (dt: number, arrive: number) => string;
      terrainActionCooldown: number;
      walkStuckSec: number;
    };
    d.story = 'explore_walk';
    d.phase = 'walk_leg';
    d.walkTarget = { x: sx + 2.5, y: sy + 1, z: sz + 0.5 };
    d.terrainActionCooldown = 0;

    for (let i = 0; i < 80; i++) {
      snap = sim.getSnapshot(false, []);
      d.terrainActionCooldown = Math.max(0, d.terrainActionCooldown - 0.1);
      d.tickWalk(0.1, 0.8);
      sim.tick(100);
      if (p.y >= sy + 1) break;
    }
    expect(p.y).toBeGreaterThanOrEqual(sy + 1);

    // 2. Dig-down from a narrow 2-block-tall stone pillar when walled off on the sides
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        sim.setBlock(sx + dx, sy - 1, sz + dz, 'grass');
        for (let y = sy; y <= sy + 4; y++) sim.setBlock(sx + dx, y, sz + dz, 'air');
      }
    }
    sim.setBlock(sx, sy, sz, 'stone');
    sim.setBlock(sx, sy + 1, sz, 'stone');
    p.x = sx + 0.5;
    p.y = sy + 2;
    p.z = sz + 0.5;
    p.onGround = true;
    d.walkTarget = { x: sx + 2.5, y: sy, z: sz + 0.5 };
    d.walkStuckSec = 0;
    d.terrainActionCooldown = 0;

    for (let i = 0; i < 80; i++) {
      snap = sim.getSnapshot(false, []);
      d.terrainActionCooldown = Math.max(0, d.terrainActionCooldown - 0.1);
      d.tickWalk(0.1, 0.8);
      sim.tick(100);
      if (p.y <= sy) break;
    }
    expect(p.y).toBeLessThanOrEqual(sy);
  });

  it('commissions a firefly_lamp from the nocturnal Glow Spider in demo get_lamp story', () => {
    const sim = new WorldSimulation(810, { sizeChunks: 3, nightMode: true });
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(sim.spawnPoint.x);
    const sz = Math.floor(sim.spawnPoint.z);
    const sy = sim.findSurfaceY(sx, sz);

    // Make a flat night clearing with glow mushroom, firefly, and awake Glow Spider
    for (let dx = -5; dx <= 5; dx++) {
      for (let dz = -5; dz <= 5; dz++) {
        sim.setBlock(sx + dx, sy - 1, sz + dz, 'grass');
        for (let y = sy; y <= sy + 3; y++) sim.setBlock(sx + dx, y, sz + dz, 'air');
      }
    }
    sim.dayTime = 0.78;
    sim.setBlock(sx + 2, sy, sz, 'glow_mushroom');
    sim.worldSpiders.set('glow-spider', {
      id: 'glow-spider',
      x: sx + 3.5,
      y: sy,
      z: sz + 0.5,
      yaw: 0,
      homeX: sx + 3.5,
      homeY: sy,
      homeZ: sz + 0.5,
      spiderColor: 'glow',
      role: 'firefly_lamp',
      hat: 'glow_halo',
      color: '#ffe082',
      nocturnal: true,
      wanderTarget: null,
      wanderPauseMs: 5000,
    });
    sim.fireflies.set('ff-1', {
      id: 'ff-1',
      x: sx + 4.5,
      y: sy + 1.0,
      z: sz + 0.5,
      homeX: sx + 4.5,
      homeY: sy + 1.0,
      homeZ: sz + 0.5,
      caughtBySpiderId: null,
    });
    p.x = sx + 0.5;
    p.y = sy;
    p.z = sz + 0.5;
    p.onGround = true;
    p.inventory.firefly_lamp = 0;

    let snap = sim.getSnapshot(false, []);
    const demo = new DemoController({
      sendCommand: (cmd) => sim.enqueueCommand(p.id, cmd),
      getBlock: (x, y, z) => sim.getBlock(x, y, z),
      getSnapshot: () => snap,
      getPlayerId: () => p.id,
      setPlayerIdea: () => {},
      getSunDirection: () => ({ x: 1, y: -0.3, z: 0 }),
      getMoonDirection: () => ({ x: -1, y: 0.4, z: 0 }),
    });
    demo.start();
    const d = demo as unknown as { story: string; phase: string };
    d.story = 'get_lamp';
    d.phase = 'start';

    for (let i = 0; i < 350; i++) {
      snap = sim.getSnapshot(false, []);
      demo.update(0.1, i * 0.1);
      sim.tick(100);
      if ((p.inventory.firefly_lamp ?? 0) >= 1) break;
    }

    expect(p.inventory.firefly_lamp).toBeGreaterThanOrEqual(1);
  });
});
