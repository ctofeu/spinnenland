import { describe, expect, it } from 'vitest';
import { DEFAULT_HOTBAR_SLOTS, INVENTORY_CATEGORIES } from '@shared/constants';
import { deserializeSave, serializeSave } from '@shared/saveFormat';
import { WorldSimulation } from '@shared/simulation';
import { DemoController } from '../../../client/src/demoController';
import {
  computeBalloonFacingMoveVec,
  computeOccludingVoxelsCore,
  computeSpringArmDistance,
  findClearDemoYaw,
  isCameraBlockingBlock,
} from '../../../client/src/cameraMath';
import { DaySpiderStory } from '../../../client/src/demo/stories/daySpiderStory';
import { HouseStory } from '../../../client/src/demo/stories/houseStory';
import {
  BalloonCloudStory,
  CLOUD_SCULPTURES,
  FountainStory,
  TrampolineStory,
} from '../../../client/src/demo/stories/leisureStories';
import { NightGlowSpiderStory, NightSleepStory } from '../../../client/src/demo/stories/nightStories';
import { NightStrollStory, SkyInterludeStory } from '../../../client/src/demo/stories/skyStory';
import { TunnelStory } from '../../../client/src/demo/stories/tunnelStory';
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
      getSunDirection: () => ({ x: -1, y: 0.15, z: 0 }),
      getMoonDirection: () => ({ x: 1, y: 0.35, z: 0 }),
    });
    demo.start();

    // 1. Force a non-spider house story in progress
    demo.startStory(new HouseStory());
    expect(demo.getActiveStoryId()).toBe('house');

    // Sunset arrives -> interrupts & parks house (aligned with 0.618..0.688 real sky tint!)
    snap = { ...sim.getSnapshot(false, []), dayTime: 0.620, dayCount: 1, nightBalloon: null };
    demo.update(0.1, 1);
    expect(demo.getActiveStoryId()).toBe('sky_interlude');
    expect(demo.getPausedStoryId()).toBe('house');

    // Spider dance (serenade) starts mid-sunset -> watches full dance & KEEPS pausedStory!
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
    expect(demo.getActiveStoryId()).toBe('sky_interlude');
    expect(demo.getPausedStoryId()).toBe('house');

    // Still dancing -> stays watching!
    demo.update(2.0, 4);
    expect(demo.getActiveStoryId()).toBe('sky_interlude');

    // Dance finishes -> watches 3.5s wrap-up, then resumes house story!
    snap = {
      ...snap,
      dayTime: 0.695,
      nightBalloon: { ...snap.nightBalloon!, phase: 'floating' },
    };
    for (let i = 0; i < 6; i++) demo.update(1.0, 6 + i);
    expect(demo.getActiveStoryId()).toBe('house');
    expect(demo.getPausedStoryId()).toBeNull();

    // 2. Interrupt a spider-involved story (day_spider) for sunrise -> does NOT resume!
    demo.startStory(new DaySpiderStory());
    snap = { ...snap, dayTime: 0.94, dayCount: 1, nightBalloon: null };
    demo.update(0.1, 20);
    expect(demo.getActiveStoryId()).toBe('sky_interlude');
    expect(demo.getPausedStoryId()).toBeNull();

    // Still sunrise -> stays watching!
    snap = { ...snap, dayTime: 0.97, dayCount: 1 };
    demo.update(1.0, 21);
    expect(demo.getActiveStoryId()).toBe('sky_interlude');

    // Sunrise ends after wrapTimer >= 1.5s in daylight -> enters ponder, does NOT resume day_spider!
    snap = { ...snap, dayTime: 0.03, dayCount: 2 };
    demo.update(1.0, 22);
    demo.update(1.0, 23);
    expect(demo.getActiveStoryId()).toBeNull();
    expect(demo.getPhase()).toBe('ponder');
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

  it('gates tunnel story on firefly_lamp, digs branched lit tunnel, and refills when dense with perimeter ring', () => {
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
    const mem = demo.getMemory();

    // 1. Without a firefly_lamp, tunnel story immediately exits!
    p.inventory.firefly_lamp = 0;
    demo.startStory(new TunnelStory());
    demo.update(0.1, 0);
    expect(demo.getActiveStoryId()).not.toBe('night_tunnel');

    // 2. With firefly_lamp + ropes, digs to y=1, builds branches, places lamp & climbs out!
    p.inventory.firefly_lamp = 1;
    p.inventory.rope = 8;
    mem.tunnelShaft = null;
    mem.tunnelBranches = [];
    demo.startStory(new TunnelStory());

    let completed = false;
    let sawLampPlaced = false;
    let minY = p.y;
    for (let i = 0; i < 900; i++) {
      snap = sim.getSnapshot(false, []);
      demo.update(0.1, i * 0.1);
      sim.tick(100);
      if (p.y < minY) minY = p.y;
      if (mem.tunnelShaft && demo.getActiveStoryId() !== 'night_tunnel') {
        completed = true;
        break;
      }
    }

    expect(mem.tunnelShaft).not.toBeNull();
    expect(minY).toBeLessThanOrEqual(1.5);
    expect(mem.tunnelBranches.length).toBeGreaterThanOrEqual(2);
    expect(completed).toBe(true);
    expect(p.y).toBeGreaterThanOrEqual(sy - 0.3);

    let carvedCells = 0;
    let ropeCells = 0;
    const sh = mem.tunnelShaft!;
    for (let y = 1; y < sy; y++) {
      if (sim.getBlock(sh.x, y, sh.z) === 'rope') ropeCells++;
    }
    for (let dx = -12; dx <= 12; dx++) {
      for (let dz = -12; dz <= 12; dz++) {
        const b1 = sim.getBlock(sx + dx, 1, sz + dz);
        const b2 = sim.getBlock(sx + dx, 2, sz + dz);
        if (b1 === 'firefly_lamp') sawLampPlaced = true;
        if (b1 !== 'stone' && b2 !== 'stone') carvedCells++;
      }
    }
    expect(ropeCells).toBeGreaterThanOrEqual(2);
    expect(carvedCells).toBeGreaterThanOrEqual(6);
    expect(sawLampPlaced).toBe(true);

    // 3. When dense (>= 3 branches, >= 32 cells) + perimeter ring exists -> refills a whole branch with stone!
    const w = sim.worldChunksX * 16;
    const d = sim.worldChunksZ * 16;
    sim.setBlock(8, 1, 6, 'air');
    sim.setBlock(8, 1, d - 7, 'air');
    sim.setBlock(6, 1, 8, 'air');
    sim.setBlock(w - 7, 1, 8, 'air');
    const branchCells = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => ({ x: sh.x + i, z: sh.z }));
    for (const c of branchCells) {
      sim.setBlock(c.x, 1, c.z, 'air');
      sim.setBlock(c.x, 2, c.z, 'air');
    }
    mem.tunnelBranches = [
      { cells: branchCells, lampSpot: null },
      { cells: branchCells.map((c) => ({ x: c.x, z: c.z + 1 })), lampSpot: null },
      { cells: branchCells.map((c) => ({ x: c.x, z: c.z - 1 })), lampSpot: null },
    ];
    p.inventory.stone = 40;
    demo.startStory(new TunnelStory());
    for (let i = 0; i < 600; i++) {
      snap = sim.getSnapshot(false, []);
      demo.update(0.1, i * 0.1);
      sim.tick(100);
      if (demo.getActiveStoryId() !== 'night_tunnel') break;
    }
    expect(mem.tunnelBranches.length).toBe(2);
    const refilledCount = branchCells.filter(
      (c) => sim.getBlock(c.x, 1, c.z) === 'stone' && sim.getBlock(c.x, 2, c.z) === 'stone'
    ).length;
    expect(refilledCount).toBeGreaterThanOrEqual(8);
  });

  it('uses self-restoring pillar-up and dig-down obstacle skills in demo mode', () => {
    const sim = new WorldSimulation(809, { sizeChunks: 3, nightMode: false });
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(sim.spawnPoint.x);
    const sz = Math.floor(sim.spawnPoint.z);
    const sy = sim.findSurfaceY(sx, sz);

    // 1. Pillar-up out of a 2-block-deep 1x1 stone pit (should clean up pillar after stepping off!)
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
    const ctx = demo.getContext();
    ctx.startWalk({ x: sx + 2.5, y: sy + 1, z: sz + 0.5 });

    for (let i = 0; i < 120; i++) {
      snap = sim.getSnapshot(false, []);
      ctx.tickCooldown(0.1);
      ctx.tickWalk(snap, p, 0.1, 0.8);
      sim.tick(100);
      if (p.y >= sy + 1 && ctx.getPendingRestoreCount() === 0) break;
    }
    expect(p.y).toBeGreaterThanOrEqual(sy + 1);
    expect(ctx.getPendingRestoreCount()).toBe(0);
    // Both temporary pillar blocks in pit were cleanly removed after stepping off!
    expect(sim.getBlock(sx, sy - 1, sz)).toBe('air');
    expect(sim.getBlock(sx, sy, sz)).toBe('air');

    // 2. Dig-down from a narrow 2-block-tall stone pillar and immediately restore blocks overhead!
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
    p.inventory.stone = 4;
    ctx.resetNavigation();
    ctx.startWalk({ x: sx + 2.5, y: sy, z: sz + 0.5 });

    for (let i = 0; i < 120; i++) {
      snap = sim.getSnapshot(false, []);
      ctx.tickCooldown(0.1);
      ctx.tickWalk(snap, p, 0.1, 0.8);
      sim.tick(100);
      if (p.y <= sy && ctx.getPendingRestoreCount() === 0) break;
    }
    expect(p.y).toBeLessThanOrEqual(sy);
    expect(ctx.getPendingRestoreCount()).toBe(0);
  });

  it('commissions a firefly_lamp from the nocturnal Glow Spider in demo night story', () => {
    const sim = new WorldSimulation(810, { sizeChunks: 3, nightMode: true });
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(sim.spawnPoint.x);
    const sz = Math.floor(sim.spawnPoint.z);
    const sy = sim.findSurfaceY(sx, sz);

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
    demo.startStory(new NightGlowSpiderStory());

    for (let i = 0; i < 350; i++) {
      snap = sim.getSnapshot(false, []);
      demo.update(0.1, i * 0.1);
      sim.tick(100);
      if ((p.inventory.firefly_lamp ?? 0) >= 1) break;
    }

    expect(p.inventory.firefly_lamp).toBeGreaterThanOrEqual(1);
  });

  it('self-cleans trampoline & fountain stories and dismantles previous house before rebuilding', () => {
    const sim = new WorldSimulation(812, { sizeChunks: 3, nightMode: false });
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(sim.spawnPoint.x);
    const sz = Math.floor(sim.spawnPoint.z);
    const sy = sim.findSurfaceY(sx, sz);

    for (let dx = -10; dx <= 10; dx++) {
      for (let dz = -10; dz <= 10; dz++) {
        sim.setBlock(sx + dx, sy - 1, sz + dz, 'grass');
        for (let y = sy; y <= sy + 4; y++) sim.setBlock(sx + dx, y, sz + dz, 'air');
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

    // 1. TrampolineStory collects trampoline back into inventory
    p.inventory.web_trampoline = 1;
    demo.startStory(new TrampolineStory());
    for (let i = 0; i < 400; i++) {
      snap = sim.getSnapshot(false, []);
      demo.update(0.1, i * 0.1);
      sim.tick(100);
      if (demo.getActiveStoryId() !== 'trampoline') break;
    }
    expect(p.inventory.web_trampoline).toBe(1);

    // 2. FountainStory places source INSIDE basin (sy - 1), leaves it flowing, and replaces it on next run
    p.inventory.water = 1;
    p.inventory.dirt = 30;
    demo.startStory(new FountainStory());
    for (let i = 0; i < 650; i++) {
      snap = sim.getSnapshot(false, []);
      demo.update(0.1, i * 0.1);
      sim.tick(100);
      if (demo.getActiveStoryId() !== 'fountain') break;
    }
    const fRec = demo.getMemory().currentFountain;
    expect(fRec).not.toBeNull();
    expect(sim.getBlock(fRec!.center.x, fRec!.center.y - 1, fRec!.center.z)).toBe('water');
    // Running a second FountainStory dismantles the first fountain first & refills its basin
    demo.startStory(new FountainStory());
    for (let i = 0; i < 500; i++) {
      snap = sim.getSnapshot(false, []);
      demo.update(0.1, i * 0.1);
      sim.tick(100);
      if (sim.getBlock(fRec!.center.x, fRec!.center.y - 1, fRec!.center.z) !== 'water') break;
    }
    expect(sim.getBlock(fRec!.center.x, fRec!.center.y - 1, fRec!.center.z)).not.toBe('water');

    // 3. NightSleepStory sleeps indoors in currentHouse bed and wakes at dawn
    sim.nightMode = true;
    sim.dayTime = 0.78;
    sim.dayCount = 1;
    p.inventory.sleeping_bag = 1;
    demo.getMemory().currentHouse = {
      blueprint: { id: 'test', radius: 2, blocks: [], admireOffset: { dx: 0, dz: 4 } },
      site: { x: sx + 1, y: sy, z: sz + 1 },
      placedBlocks: [],
      bedSpot: null,
      interiorSpot: { x: sx + 1, y: sy, z: sz + 1 },
    };
    demo.startStory(new NightSleepStory());
    for (let i = 0; i < 120; i++) {
      snap = sim.getSnapshot(false, []);
      demo.update(0.1, i * 0.1);
      sim.tick(100);
      if (p.sleeping) break;
    }
    expect(p.sleeping).toBe(true);
    expect(sim.getBlock(sx + 1, sy, sz + 1)).toBe('sleeping_bag');
    sim.dayTime = 0.94;
    snap = sim.getSnapshot(false, []);
    demo.update(0.1, 20);
    sim.tick(100);
    expect(demo.getActiveStoryId()).toBe('sky_interlude');
    expect(p.sleeping).toBe(false);

    // 4. HouseStory dismantles old house blocks before starting next build
    sim.nightMode = false;
    sim.setBlock(sx + 3, sy, sz + 1, 'wood_wall');
    sim.setBlock(sx + 3, sy + 1, sz + 1, 'wood_wall');
    demo.getMemory().currentHouse = {
      blueprint: { id: 'old', radius: 2, blocks: [], admireOffset: { dx: 0, dz: 4 } },
      site: { x: sx + 3, y: sy, z: sz + 1 },
      placedBlocks: [
        { x: sx + 3, y: sy, z: sz + 1, item: 'wood_wall' },
        { x: sx + 3, y: sy + 1, z: sz + 1, item: 'wood_wall' },
      ],
      bedSpot: null,
      interiorSpot: { x: sx + 3, y: sy, z: sz + 1 },
    };
    demo.startStory(new HouseStory());
    for (let i = 0; i < 60; i++) {
      snap = sim.getSnapshot(false, []);
      demo.update(0.1, i * 0.1);
      sim.tick(100);
      if (sim.getBlock(sx + 3, sy, sz + 1) === 'air' && sim.getBlock(sx + 3, sy + 1, sz + 1) === 'air') break;
    }
    expect(sim.getBlock(sx + 3, sy, sz + 1)).toBe('air');
    expect(sim.getBlock(sx + 3, sy + 1, sz + 1)).toBe('air');
  });

  it('picks strictly one night option per night in demo scheduler', () => {
    const sim = new WorldSimulation(815, { sizeChunks: 3, nightMode: true });
    const p = sim.connectPlayer('p1');
    sim.dayTime = 0.78;
    sim.dayCount = 3;
    let snap = sim.getSnapshot(false, []);

    const demo = new DemoController({
      sendCommand: () => {},
      getBlock: (x, y, z) => sim.getBlock(x, y, z),
      getSnapshot: () => snap,
      getPlayerId: () => p.id,
      setPlayerIdea: () => {},
      getSunDirection: () => ({ x: 1, y: -0.3, z: 0 }),
      getMoonDirection: () => ({ x: -1, y: 0.4, z: 0 }),
    });
    demo.start();
    demo.getMemory().seenSunsetTag = 'sunset:3';
    for (const nb of snap.nightBalloon ? [snap.nightBalloon] : []) {
      demo.getMemory().seenDanceBalloonId = nb.id;
    }

    // First ponder chooses tonight's single story (skips idle 'idea' beat for silent night/moon bubbles!)
    demo.update(2.5, 1);
    expect(['idea', 'run']).toContain(demo.getPhase());
    expect(demo.getMemory().nightDecisionDay).toBe(3);

    // Finish it and ponder again during the SAME night -> stays null (rest quietly until dawn!)
    demo.startStory(new HouseStory());
    demo.getMemory().seenSunsetTag = 'sunset:3';
    const pickedAgain = (demo as unknown as { pickNightStory: (s: typeof snap, m: typeof p) => unknown }).pickNightStory(
      snap,
      p
    );
    expect(pickedAgain).toBeNull();
  });

  it('fades only true sightline occluders (including leaves), pulls spring-arm in, and clears demo camera yaw', () => {
    expect(isCameraBlockingBlock('leaves')).toBe(true);
    expect(isCameraBlockingBlock('stone')).toBe(true);
    expect(isCameraBlockingBlock('air')).toBe(false);
    expect(isCameraBlockingBlock('water')).toBe(false);
    expect(isCameraBlockingBlock('flower_red')).toBe(false);

    // 1. Standing beside a stone wall behind/side of player must NOT fade that unrelated wall!
    const getWallWorld = (x: number, y: number, z: number) => {
      if (y === 4 && z === 11 && x >= 8 && x <= 12) return 'stone' as const; // behind player (cam is at z=4)
      if (y === 4 && x === 12 && z === 10) return 'stone' as const; // beside player
      return 'air' as const;
    };
    const occSide = computeOccludingVoxelsCore(
      { x: 10.5, y: 4, z: 10.5 },
      { x: 10.5, y: 6.5, z: 3.5 },
      Math.PI,
      getWallWorld
    );
    expect(occSide.size).toBe(0);

    // 2. Tree leaves strictly on the sightline DO fade cleanly!
    const getLeafWorld = (x: number, y: number, z: number) => {
      if (x === 10 && y === 5 && z === 7) return 'leaves' as const;
      return 'air' as const;
    };
    const occLeaf = computeOccludingVoxelsCore(
      { x: 10.5, y: 4, z: 10.5 },
      { x: 10.5, y: 6.0, z: 3.5 },
      Math.PI,
      getLeafWorld
    );
    expect(occLeaf.has('10,5,7')).toBe(true);

    // 3. Spring-arm pulls camera forward when a solid wall sits between target and ideal camera
    const pulled = computeSpringArmDistance(
      { x: 10.5, y: 5.0, z: 10.5 },
      { x: 10.5, y: 5.0, z: 0.5 },
      10.0,
      (x, y, z) => (x === 10 && y === 5 && z === 5 ? 'stone' : 'air')
    );
    expect(pulled).toBeLessThan(6.0);
    expect(pulled).toBeGreaterThanOrEqual(2.3);

    // 4. Demo camera yaw avoidance picks an unobstructed angle when a tree stands straight behind player
    const treeBehind = (x: number, y: number, z: number) => {
      if (x >= 9 && x <= 11 && y >= 5 && y <= 8 && z >= 15 && z <= 18) return 'leaves' as const;
      return 'air' as const;
    };
    const clear = findClearDemoYaw(
      { x: 10.5, y: 5.0, z: 10.5 },
      0, // +Z direction hits the tree at z=15..18
      0,
      0.2,
      8.0,
      treeBehind
    );
    expect(clear.cleared).toBe(false);
    expect(Math.abs(clear.yaw)).toBeGreaterThan(0.2);
  });

  it('waits 30s grumpy when trapped without a door, digs out, exits, and restores wall blocks', () => {
    const sim = new WorldSimulation(818, { sizeChunks: 3, nightMode: false });
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(sim.spawnPoint.x);
    const sz = Math.floor(sim.spawnPoint.z);
    const sy = sim.findSurfaceY(sx, sz);

    // Clear area & seal player in a 1x1 doorless stone box
    for (let dx = -3; dx <= 3; dx++) {
      for (let dz = -3; dz <= 3; dz++) {
        sim.setBlock(sx + dx, sy - 1, sz + dz, 'grass');
        for (let y = sy; y <= sy + 3; y++) sim.setBlock(sx + dx, y, sz + dz, 'air');
      }
    }
    const walls: [number, number][] = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const [dx, dz] of walls) {
      sim.setBlock(sx + dx, sy, sz + dz, 'stone');
      sim.setBlock(sx + dx, sy + 1, sz + dz, 'stone');
    }
    p.x = sx + 0.5;
    p.y = sy;
    p.z = sz + 0.5;
    p.onGround = true;

    let snap = sim.getSnapshot(false, []);
    let lastIdea: string | null = null;
    const demo = new DemoController({
      sendCommand: (cmd) => sim.enqueueCommand(p.id, cmd),
      getBlock: (x, y, z) => sim.getBlock(x, y, z),
      getSnapshot: () => snap,
      getPlayerId: () => p.id,
      setPlayerIdea: (_pid, idea) => {
        lastIdea = idea;
      },
      getSunDirection: () => ({ x: 1, y: 0.4, z: 0 }),
      getMoonDirection: () => ({ x: -1, y: 0.35, z: 0 }),
    });
    demo.start();
    const ctx = demo.getContext();
    expect(ctx.isEnclosedWithoutDoor(p)).toBe(true);
    ctx.triggerTrappedEscape(p);
    expect(ctx.trappedState).toBe('grumpy');
    expect(lastIdea).toBe('grumpy');

    // Still grumpy at 15s (wall untouched!)
    for (let i = 0; i < 150; i++) {
      snap = sim.getSnapshot(false, []);
      demo.update(0.1, i * 0.1);
      sim.tick(100);
    }
    expect(ctx.trappedState).toBe('grumpy');
    expect(sim.getBlock(sx + 1, sy, sz)).toBe('stone');

    // After 30s -> digs out, steps outside, and restores the exact wall blocks!
    for (let i = 0; i < 240; i++) {
      snap = sim.getSnapshot(false, []);
      demo.update(0.1, 15 + i * 0.1);
      sim.tick(100);
      if (ctx.trappedState === 'none') break;
    }
    expect(ctx.trappedState).toBe('none');
    expect(Math.hypot(p.x - (sx + 0.5), p.z - (sz + 0.5))).toBeGreaterThan(1.5);
    expect(sim.getBlock(sx + 1, sy, sz)).toBe('stone');
    expect(sim.getBlock(sx + 1, sy + 1, sz)).toBe('stone');
  });

  it('hides clutter thought bubbles, escapes underground immediately, and cleans up 2-block lookout perch', () => {
    const sim = new WorldSimulation(820, { sizeChunks: 3, nightMode: false });
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(sim.spawnPoint.x);
    const sz = Math.floor(sim.spawnPoint.z);
    const sy = sim.findSurfaceY(sx, sz);

    // Flatten surface & build a sealed underground pocket at y=2
    for (let dx = -3; dx <= 3; dx++) {
      for (let dz = -3; dz <= 3; dz++) {
        sim.setBlock(sx + dx, 0, sz + dz, 'stone');
        for (let y = 1; y < sy - 1; y++) sim.setBlock(sx + dx, y, sz + dz, 'stone');
        sim.setBlock(sx + dx, sy - 1, sz + dz, 'grass');
        for (let y = sy; y <= sy + 5; y++) sim.setBlock(sx + dx, y, sz + dz, 'air');
      }
    }
    sim.setBlock(sx, 2, sz, 'air');
    sim.setBlock(sx, 3, sz, 'air');

    let snap = sim.getSnapshot(false, []);
    const seenIdeas: (string | null)[] = [];
    const demo = new DemoController({
      sendCommand: (cmd) => sim.enqueueCommand(p.id, cmd),
      getBlock: (x, y, z) => sim.getBlock(x, y, z),
      getSnapshot: () => snap,
      getPlayerId: () => p.id,
      setPlayerIdea: (_pid, idea) => seenIdeas.push(idea),
      getSunDirection: () => ({ x: 1, y: 0.4, z: 0 }),
      getMoonDirection: () => ({ x: -1, y: 0.35, z: 0 }),
    });
    demo.start();
    const ctx = demo.getContext();

    // 1. Silent clutter bubbles emit null
    for (const silent of ['walk', 'sunrise', 'moon', 'night'] as const) {
      ctx.setIdea(silent);
    }
    expect(seenIdeas.some((i) => i === 'walk' || i === 'sunrise' || i === 'moon' || i === 'night')).toBe(false);
    ctx.setIdea('house');
    expect(seenIdeas[seenIdeas.length - 1]).toBe('house');

    // 2. Trapped underground escapes immediately (NO grumpy phase!) and restores surface cap
    p.x = sx + 0.5;
    p.y = 2;
    p.z = sz + 0.5;
    p.onGround = true;
    p.inventory.dirt = 6;
    expect(ctx.isTrappedUnderground(p)).toBe(true);
    ctx.triggerTrappedEscape(p);
    expect(ctx.trappedState).toBe('ug_dig_up');
    for (let i = 0; i < 260; i++) {
      snap = sim.getSnapshot(false, []);
      demo.update(0.1, i * 0.1);
      sim.tick(100);
      if (ctx.trappedState === 'none') break;
    }
    expect(ctx.trappedState).toBe('none');
    expect(p.y).toBeGreaterThanOrEqual(sy - 0.1);
    expect(sim.getBlock(sx, sy - 1, sz)).not.toBe('air');

    // 3. Elevated 2-block lookout perch raises player +2 blocks and cleanly dismantles afterward
    p.x = sx + 1.5;
    p.y = sy;
    p.z = sz + 1.5;
    p.onGround = true;
    p.inventory.dirt = 6;
    for (let i = 0; i < 40; i++) {
      snap = sim.getSnapshot(false, []);
      ctx.tickCooldown(0.1);
      if (!ctx.stepBuildPerch(p, 2)) break;
      sim.tick(100);
    }
    expect(p.y).toBeGreaterThanOrEqual(sy + 2);
    expect(ctx.hasPerch()).toBe(true);
    for (let i = 0; i < 60; i++) {
      snap = sim.getSnapshot(false, []);
      ctx.tickCooldown(0.1);
      if (!ctx.stepDismantlePerch(snap, p, 0.1)) break;
      sim.tick(100);
    }
    expect(ctx.hasPerch()).toBe(false);
    expect(sim.getBlock(sx + 1, sy, sz + 1)).toBe('air');
    expect(sim.getBlock(sx + 1, sy + 1, sz + 1)).toBe('air');
  });

  it('prevents Demo placement loops via evaluatePlacement, soft-clearing, and retry/range guards', () => {
    const sim = new WorldSimulation(831, { sizeChunks: 3, nightMode: false });
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(sim.spawnPoint.x);
    const sz = Math.floor(sim.spawnPoint.z);
    const sy = sim.findSurfaceY(sx, sz);

    // Build flat clean meadow around spawn
    for (let dx = -6; dx <= 6; dx++) {
      for (let dz = -6; dz <= 6; dz++) {
        sim.setBlock(sx + dx, sy - 1, sz + dz, 'grass');
        for (let y = sy; y <= sy + 4; y++) sim.setBlock(sx + dx, y, sz + dz, 'air');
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
    const ctx = demo.getContext();

    // 1. Trampoline soft-clears a flower on (x+1, z+1) and then places cleanly!
    p.inventory.web_trampoline = 1;
    sim.setBlock(sx + 2, sy, sz + 1, 'flower_red');
    expect(ctx.tryPlaceBlock(snap, p, sx + 1, sy, sz, 'web_trampoline')).toBe('cleared');
    sim.tick(100);
    expect(sim.getBlock(sx + 2, sy, sz + 1)).toBe('air');
    snap = sim.getSnapshot(false, []);
    expect(ctx.tryPlaceBlock(snap, p, sx + 1, sy, sz, 'web_trampoline')).toBe('sent');
    sim.tick(100);
    expect(sim.getBlock(sx + 1, sy, sz)).toBe('web_trampoline');

    // 2. Trampoline exits cleanly if hard-blocked instead of looping forever
    ctx.setCooldown(0);
    const tramp = new TrampolineStory();
    const tAny = tramp as any;
    tAny.phase = 'place';
    tAny.site = { x: sx - 2, y: sy, z: sz };
    sim.setBlock(sx - 1, sy, sz + 1, 'stone');
    p.inventory.web_trampoline = 1;
    snap = sim.getSnapshot(false, []);
    expect(tramp.step(ctx, snap, p, 0.1)).toBe('done');

    // 3. Fountain exits cleanly when MAX_WATER_SOURCES is reached
    const fountain = new FountainStory();
    const fAny = fountain as any;
    fAny.phase = 'place';
    fAny.center = { x: sx, y: sy, z: sz + 2 };
    p.inventory.water = 1;
    const fakeSources: Record<string, 1 | 2 | 3> = {};
    for (let i = 0; i < 8; i++) fakeSources[`${i},5,0`] = 1;
    const maxWaterSnap = { ...snap, fountainStrengths: fakeSources };
    expect(fountain.step(ctx, maxWaterSnap, p, 0.1)).toBe('done');

    // 4. Deep TunnelStory shaft (surfaceY >= 8) does not loop forever on out-of-range upper rope rungs
    const tunnel = new TunnelStory();
    const tuAny = tunnel as any;
    ctx.memory.tunnelShaft = { x: sx + 3, z: sz + 3, surfaceY: 9 };
    tuAny.phase = 'dig_shaft';
    p.x = sx + 3.5;
    p.y = 1;
    p.z = sz + 3.5;
    p.inventory.rope = 10;
    for (let y = 1; y < 9; y++) sim.setBlock(sx + 3, y, sz + 3, 'air');
    let tunnelAdvanced = false;
    for (let i = 0; i < 15; i++) {
      snap = sim.getSnapshot(false, []);
      ctx.tickCooldown(0.3);
      tunnel.step(ctx, snap, p, 0.1);
      sim.tick(100);
      if (tuAny.phase !== 'dig_shaft') {
        tunnelAdvanced = true;
        break;
      }
    }
    expect(tunnelAdvanced).toBe(true);
  });

  it('turns calmly to gaze target, sends turn:0 upon alignment, and stops fidgeting', () => {
    const sim = new WorldSimulation(832, { sizeChunks: 3, nightMode: false });
    const p = sim.connectPlayer('p1');
    p.yaw = 0;
    let snap = sim.getSnapshot(false, []);
    const sentCmds: any[] = [];
    const demo = new DemoController({
      sendCommand: (cmd) => {
        sentCmds.push(cmd);
        sim.enqueueCommand(p.id, cmd);
      },
      getBlock: (x, y, z) => sim.getBlock(x, y, z),
      getSnapshot: () => snap,
      getPlayerId: () => p.id,
      setPlayerIdea: () => {},
      getSunDirection: () => ({ x: 1, y: 0.4, z: 0 }),
      getMoonDirection: () => ({ x: -1, y: 0.35, z: 0 }),
    });
    demo.start();
    const ctx = demo.getContext();

    const targetYaw = Math.PI * 0.5;
    for (let i = 0; i < 40; i++) {
      ctx.tickCooldown(0.05);
      ctx.gazeCamera(p, targetYaw, 0.15, 7.0, 0.05);
      sim.tick(50);
    }

    const turnCmds = sentCmds.filter((c) => c.type === 'moveDir');
    expect(turnCmds.length).toBeGreaterThanOrEqual(2);
    expect(turnCmds[turnCmds.length - 1].turn).toBe(0);

    // Once aligned, 60 calm frames must emit ZERO extra moveDir commands!
    const countAfterAlign = turnCmds.length;
    for (let i = 0; i < 60; i++) {
      ctx.tickCooldown(0.05);
      ctx.gazeCamera(p, targetYaw, 0.15, 7.0, 0.05);
      sim.tick(50);
    }
    const afterCmds = sentCmds.filter((c) => c.type === 'moveDir');
    expect(afterCmds.length).toBe(countAfterAlign);
  });

  it('gives HouseStory a generous brisk 8-waypoint circular tour without turn fidgeting', () => {
    const sim = new WorldSimulation(833, { sizeChunks: 5, nightMode: false });
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(sim.spawnPoint.x);
    const sz = Math.floor(sim.spawnPoint.z);
    const sy = sim.findSurfaceY(sx, sz);

    for (let dx = -12; dx <= 12; dx++) {
      for (let dz = -12; dz <= 12; dz++) {
        sim.setBlock(sx + dx, sy - 1, sz + dz, 'grass');
        for (let y = sy; y <= sy + 5; y++) sim.setBlock(sx + dx, y, sz + dz, 'air');
      }
    }
    p.x = sx + 0.5;
    p.y = sy;
    p.z = sz + 0.5;
    p.onGround = true;

    let snap = sim.getSnapshot(false, []);
    const sentCmds: any[] = [];
    const demo = new DemoController({
      sendCommand: (cmd) => {
        sentCmds.push(cmd);
        sim.enqueueCommand(p.id, cmd);
      },
      getBlock: (x, y, z) => sim.getBlock(x, y, z),
      getSnapshot: () => snap,
      getPlayerId: () => p.id,
      setPlayerIdea: () => {},
      getSunDirection: () => ({ x: 1, y: 0.4, z: 0 }),
      getMoonDirection: () => ({ x: -1, y: 0.35, z: 0 }),
    });
    demo.start();
    const ctx = demo.getContext();

    const house = new HouseStory();
    const hAny = house as any;
    hAny.blueprint = {
      id: 'test_cottage',
      radius: 2,
      blocks: [],
      admireOffset: { dx: 6, dz: 6 },
    };
    hAny.site = { x: sx, y: sy, z: sz };
    hAny.phase = 'tour_inside';
    hAny.phaseTime = 3.5;

    house.step(ctx, snap, p, 0.1);
    expect(hAny.phase).toBe('tour_around');
    // 1 shifted out + 7 remaining = 8 waypoints total at generous radius!
    expect(hAny.tourWaypoints.length).toBe(7);
    for (const wp of hAny.tourWaypoints) {
      expect(Math.hypot(wp.x - sx, wp.z - sz)).toBeGreaterThanOrEqual(5.5);
    }

    sentCmds.length = 0;
    const camFrame = house.step(ctx, snap, p, 0.1);
    expect(camFrame).not.toBe('done');
    const moveToCmd = sentCmds.find((c) => c.type === 'moveTo');
    expect(moveToCmd?.speedScale).toBe(1.0);
    // Pure camera orbit must NOT emit moveDir turn commands during walk!
    expect(sentCmds.some((c) => c.type === 'moveDir')).toBe(false);
  });

  it('centers trampoline entry bounce so players stay on the 2x2 web for 3+ continuous bounces', () => {
    const sim = new WorldSimulation(841, { sizeChunks: 3, nightMode: false });
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(sim.spawnPoint.x);
    const sz = Math.floor(sim.spawnPoint.z);
    const sy = sim.findSurfaceY(sx, sz);

    for (let dx = -4; dx <= 4; dx++) {
      for (let dz = -4; dz <= 4; dz++) {
        sim.setBlock(sx + dx, sy - 1, sz + dz, 'grass');
        for (let y = sy; y <= sy + 8; y++) sim.setBlock(sx + dx, y, sz + dz, 'air');
      }
    }
    p.x = sx + 0.15;
    p.y = sy;
    p.z = sz + 0.15;
    p.onGround = true;
    p.inventory.web_trampoline = 1;
    sim.enqueueCommand(p.id, { type: 'placeBlock', x: sx, y: sy, z: sz, item: 'web_trampoline' });
    sim.tick(100);
    expect(sim.getBlock(sx, sy, sz)).toBe('web_trampoline');

    let bounces = 0;
    for (let i = 0; i < 120; i++) {
      const evs = sim.tick(50);
      bounces += evs.filter((e) => e.type === 'bounced').length;
      if (bounces >= 3) break;
    }
    expect(bounces).toBeGreaterThanOrEqual(3);
    expect(p.x).toBeGreaterThanOrEqual(sx - 0.1);
    expect(p.x).toBeLessThanOrEqual(sx + 2.1);
    expect(p.z).toBeGreaterThanOrEqual(sz - 0.1);
    expect(p.z).toBeLessThanOrEqual(sz + 2.1);
  });

  it('implements Variant B bubbles, full-night fallback, 5-sculpture balloon catalog, and clear/offset sky cameras', () => {
    const sim = new WorldSimulation(842, { sizeChunks: 5, nightMode: true, walkableClouds: true });
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(sim.spawnPoint.x);
    const sz = Math.floor(sim.spawnPoint.z);
    const sy = sim.findSurfaceY(sx, sz);

    for (let dx = -12; dx <= 12; dx++) {
      for (let dz = -12; dz <= 12; dz++) {
        sim.setBlock(sx + dx, sy - 1, sz + dz, 'grass');
        for (let y = sy; y <= sy + 6; y++) sim.setBlock(sx + dx, y, sz + dz, 'air');
      }
    }
    p.x = sx + 0.5;
    p.y = sy;
    p.z = sz + 0.5;
    p.onGround = true;

    let snap = sim.getSnapshot(false, []);
    const emittedIdeas: (string | null)[] = [];
    const demo = new DemoController({
      sendCommand: (cmd) => sim.enqueueCommand(p.id, cmd),
      getBlock: (x, y, z) => sim.getBlock(x, y, z),
      getSnapshot: () => snap,
      getPlayerId: () => p.id,
      setPlayerIdea: (_pid, idea) => emittedIdeas.push(idea),
      getSunDirection: () => ({ x: 1, y: 0.25, z: 0 }),
      getMoonDirection: () => ({ x: -1, y: 0.35, z: 0 }),
    });
    demo.start();
    const ctx = demo.getContext();

    // 1. Variant B bubbles: 'thinking' suppressed, major pops ONCE for 2s, 'grumpy' persists
    ctx.setIdea('thinking');
    expect(emittedIdeas.includes('thinking')).toBe(false);
    ctx.setIdea('house');
    expect(emittedIdeas[emittedIdeas.length - 1]).toBe('house');
    ctx.tickCooldown(2.1);
    expect(emittedIdeas[emittedIdeas.length - 1]).toBeNull();
    // Re-calling 'house' within same story must NOT re-pop
    const lenBefore = emittedIdeas.length;
    ctx.setIdea('house');
    expect(emittedIdeas.length).toBe(lenBefore);
    ctx.setIdea('grumpy');
    ctx.tickCooldown(10);
    expect(emittedIdeas[emittedIdeas.length - 1]).toBe('grumpy');
    ctx.setIdea(null);

    // 2. Early-aborted night story (< 5s) falls back immediately to NightStrollStory
    sim.dayTime = 0.78;
    sim.dayCount = 2;
    demo.getMemory().seenSunsetTag = 'sunset:2';
    demo.getMemory().nightDecisionDay = 2;
    p.inventory.sleeping_bag = 0;
    snap = sim.getSnapshot(false, []);
    demo.startStory(new NightSleepStory());
    demo.update(0.1, 1);
    expect(demo.getActiveStoryId()).toBe('night_stroll');

    // NightStrollStory stays active while still night
    const stroll = new NightStrollStory();
    expect(stroll.step(ctx, { ...snap, dayTime: 0.8 }, p, 0.1)).not.toBe('done');

    // 3. BalloonCloudStory has 5-sculpture catalog and discovers clouds > 8 blocks away
    expect(CLOUD_SCULPTURES.length).toBe(5);
    const balloonStory = new BalloonCloudStory();
    for (let dx = -10; dx <= 10; dx++) {
      for (let dz = -10; dz <= 10; dz++) {
        for (let y = 12; y < 22; y++) sim.setBlock(sx + dx, y, sz + dz, 'air');
      }
    }
    sim.setBlock(sx + 16, 15, sz, 'cloud');
    sim.setBlock(sx + 16, 16, sz, 'air');
    sim.setBlock(sx + 16, 17, sz, 'air');
    const foundCloud = (balloonStory as any).findCloudIsland(ctx, snap, p, 48);
    expect(foundCloud).not.toBeNull();
    expect(Math.hypot(foundCloud.x - sx, foundCloud.z - sz)).toBeGreaterThanOrEqual(8);

    // 4. SkyInterludeStory skips perch when sightline is clear & frames dance/sunrise cleanly with focusPos
    const sky = new SkyInterludeStory('sunset_dance');
    const sAny = sky as any;
    sAny.phase = 'elevate';
    const nbSnap = {
      ...snap,
      dayTime: 0.65,
      nightBalloon: {
        id: 'nb-dance',
        x: sx + 8,
        y: sy + 2,
        z: sz + 1,
        anchorY: sy,
        phase: 'serenade' as const,
        progress: 0.3,
        spiderIds: [],
        color: '#9b8cff',
      },
    };
    const danceFrame = sky.step(ctx, nbSnap, p, 0.1);
    expect(danceFrame).not.toBe('done');
    expect(sAny.phase).toBe('watch_dance');
    expect(ctx.hasPerch()).toBe(false);
    expect((danceFrame as any).desiredPitch).toBeGreaterThan(0.15);
    expect((danceFrame as any).focusPos).toBeDefined();

    // Blocked sightline with silk_balloon triggers balloon elevation instead of ground perch
    sim.setBlock(sx + 3, sy + 1, sz, 'stone');
    sim.setBlock(sx + 3, sy + 2, sz, 'stone');
    p.inventory.silk_balloon = 1;
    const skyBlocked = new SkyInterludeStory('sunset_dance');
    (skyBlocked as any).phase = 'elevate';
    skyBlocked.step(ctx, { ...nbSnap, nightBalloon: null }, p, 0.1);
    expect((skyBlocked as any).phase).toBe('balloon_place');
  });

  it('triggers relocate walk & distant site selection after dismantling a House or Fountain', () => {
    const sim = new WorldSimulation(843, { sizeChunks: 5, nightMode: false });
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(sim.spawnPoint.x);
    const sz = Math.floor(sim.spawnPoint.z);
    const sy = sim.findSurfaceY(sx, sz);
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
    const ctx = demo.getContext();

    // HouseStory dismantle -> relocate_walk
    const house = new HouseStory();
    const hAny = house as any;
    demo.getMemory().currentHouse = {
      blueprint: { id: 'old', radius: 2, blocks: [], admireOffset: { dx: 0, dz: 4 } },
      site: { x: sx, y: sy, z: sz },
      placedBlocks: [{ x: sx + 1, y: sy, z: sz, item: 'wood_wall' }],
      bedSpot: null,
      interiorSpot: { x: sx, y: sy, z: sz },
    };
    sim.setBlock(sx + 1, sy, sz, 'air');
    house.step(ctx, snap, p, 0.1);
    house.step(ctx, snap, p, 0.1);
    expect(hAny.phase).toBe('relocate_walk');
    expect(hAny.oldSite).toEqual({ x: sx, y: sy, z: sz });

    // FountainStory dismantle -> refill -> relocate_walk
    const fountain = new FountainStory();
    const fAny = fountain as any;
    demo.getMemory().currentFountain = {
      center: { x: sx, y: sy, z: sz },
      dugBlocks: [],
    };
    sim.setBlock(sx, sy - 1, sz, 'grass');
    fountain.step(ctx, snap, p, 0.1); // dismantle_old -> drain_old
    fountain.step(ctx, snap, p, 2.0); // drain_old -> refill_old
    fountain.step(ctx, snap, p, 0.1); // refill_old -> relocate_walk
    expect(fAny.phase).toBe('relocate_walk');
    expect(fAny.oldCenter).toEqual({ x: sx, y: sy, z: sz });
  });

  it('steers balloon joystick strictly along figure facing direction independent of camera angle', () => {
    // yaw = 0 faces +Z, right is -X
    const fwd0 = computeBalloonFacingMoveVec(0, 0, 1);
    expect(fwd0.dx).toBeCloseTo(0, 5);
    expect(fwd0.dz).toBeCloseTo(1, 5);
    const back0 = computeBalloonFacingMoveVec(0, 0, -1);
    expect(back0.dx).toBeCloseTo(0, 5);
    expect(back0.dz).toBeCloseTo(-1, 5);
    const right0 = computeBalloonFacingMoveVec(0, 1, 0);
    expect(right0.dx).toBeCloseTo(-1, 5);
    expect(right0.dz).toBeCloseTo(0, 5);
    const left0 = computeBalloonFacingMoveVec(0, -1, 0);
    expect(left0.dx).toBeCloseTo(1, 5);
    expect(left0.dz).toBeCloseTo(0, 5);

    // yaw = +PI/2 faces +X, right is +Z
    const fwd90 = computeBalloonFacingMoveVec(Math.PI / 2, 0, 1);
    expect(fwd90.dx).toBeCloseTo(1, 5);
    expect(fwd90.dz).toBeCloseTo(0, 5);
    const right90 = computeBalloonFacingMoveVec(Math.PI / 2, 1, 0);
    expect(right90.dx).toBeCloseTo(0, 5);
    expect(right90.dz).toBeCloseTo(1, 5);

    // yaw = PI faces -Z, right is +X
    const fwd180 = computeBalloonFacingMoveVec(Math.PI, 0, 1);
    expect(fwd180.dx).toBeCloseTo(0, 5);
    expect(fwd180.dz).toBeCloseTo(-1, 5);
    const right180 = computeBalloonFacingMoveVec(Math.PI, 1, 0);
    expect(right180.dx).toBeCloseTo(1, 5);
    expect(right180.dz).toBeCloseTo(0, 5);
  });

  it('validates anchor-connected cloud blueprints, cluster-center discovery, multi-cloud harvesting, and 20s/5s watches', () => {
    // 1. Validate all 5 CLOUD_SCULPTURES blueprints
    const dirs6: [number, number, number][] = [
      [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
    ];
    for (const bp of CLOUD_SCULPTURES) {
      expect(bp.offsets[0]).toEqual({ x: 0, y: 0, z: 1 });
      const placedSet = new Set<string>(['0,0,0']);
      for (const off of bp.offsets) {
        // Never overlap standing player feet (0,1,0) or head (0,2,0)
        expect(off.z).toBeGreaterThanOrEqual(1);
        // Always within PLACE_RADIUS (4.5) from player body at (0.5, 1.6, 0.5)
        const dist = Math.hypot(off.x, off.y + 0.5 - 1.6, off.z);
        expect(dist).toBeLessThanOrEqual(4.5);
        // Connected to already-placed structure (or anchor) in build order
        const hasNeighbor = dirs6.some(([dx, dy, dz]) =>
          placedSet.has(`${off.x + dx},${off.y + dy},${off.z + dz}`)
        );
        expect(hasNeighbor).toBe(true);
        placedSet.add(`${off.x},${off.y},${off.z}`);
      }
      // Every voxel within BFS distance <= 5 of anchor (0,0,0)
      const distMap = new Map<string, number>([['0,0,0', 0]]);
      const q: [number, number, number][] = [[0, 0, 0]];
      let h = 0;
      while (h < q.length) {
        const [x, y, z] = q[h++];
        const d0 = distMap.get(`${x},${y},${z}`)!;
        for (const [dx, dy, dz] of dirs6) {
          const nk = `${x + dx},${y + dy},${z + dz}`;
          if (placedSet.has(nk) && !distMap.has(nk)) {
            distMap.set(nk, d0 + 1);
            q.push([x + dx, y + dy, z + dz]);
          }
        }
      }
      for (const off of bp.offsets) {
        expect(distMap.get(`${off.x},${off.y},${off.z}`)).toBeLessThanOrEqual(5);
      }
    }

    // 2. findCloudIsland picks center top voxel of a 5x5 cloud cluster
    const sim = new WorldSimulation(844, { sizeChunks: 5, nightMode: false, walkableClouds: false });
    const p = sim.connectPlayer('p1');
    for (let x = 2; x < sim.worldWidthX - 2; x++) {
      for (let z = 2; z < sim.worldWidthZ - 2; z++) {
        for (let y = 12; y <= 22; y++) sim.setBlock(x, y, z, 'air');
      }
    }
    const cx = 30;
    const cz = 30;
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        sim.setBlock(cx + dx, 15, cz + dz, 'cloud');
      }
    }
    p.x = cx - 10 + 0.5;
    p.y = 6;
    p.z = cz + 0.5;
    p.inventory.silk_balloon = 1;
    p.inventory.silk_fan = 1;
    let snap = sim.getSnapshot(false, []);
    const sentCmds: any[] = [];
    const demo = new DemoController({
      sendCommand: (cmd) => {
        sentCmds.push(cmd);
        sim.enqueueCommand(p.id, cmd);
      },
      getBlock: (x, y, z) => sim.getBlock(x, y, z),
      getSnapshot: () => snap,
      getPlayerId: () => p.id,
      setPlayerIdea: () => {},
      getSunDirection: () => ({ x: 1, y: 0.4, z: 0 }),
      getMoonDirection: () => ({ x: -1, y: 0.35, z: 0 }),
    });
    demo.start();
    const ctx = demo.getContext();
    const story = new BalloonCloudStory();
    const sAny = story as any;
    const picked = sAny.findCloudIsland(ctx, snap, p, 48);
    expect(picked).toEqual({ x: cx, y: 15, z: cz });

    // 3. Small 4-block cloud: harvests 3 outer blocks leaving anchor, then deploys balloon, mines anchor, and seeks next cloud!
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        sim.setBlock(cx + dx, 15, cz + dz, 'air');
      }
    }
    sim.setBlock(cx, 15, cz, 'cloud');
    sim.setBlock(cx + 1, 15, cz, 'cloud');
    sim.setBlock(cx - 1, 15, cz, 'cloud');
    sim.setBlock(cx, 15, cz + 1, 'cloud');
    // Second cloud elsewhere to continue to
    sim.setBlock(cx + 14, 15, cz, 'cloud');
    sim.setBlock(cx + 15, 15, cz, 'cloud');
    sim.setBlock(cx + 14, 15, cz + 1, 'cloud');
    sim.setBlock(cx + 15, 15, cz + 1, 'cloud');

    p.x = cx + 0.5;
    p.y = 16;
    p.z = cz + 0.5;
    p.onGround = true;
    p.inventory.cloud = 0;
    sAny.sculptureOffsets = [...CLOUD_SCULPTURES[0].offsets]; // 8 blocks needed
    sAny.anchorBlock = { x: cx, y: 15, z: cz };
    sAny.phase = 'mine_clouds';
    sAny.phaseTime = 0;

    for (let i = 0; i < 60; i++) {
      snap = sim.getSnapshot(false, []);
      story.step(ctx, snap, p, 0.1);
      ctx.tickCooldown(0.1);
      sim.tick(100);
      if (sAny.phase === 'mine_anchor_next') break;
    }
    expect(sAny.phase).toBe('mine_anchor_next');
    expect(sim.getBlock(cx, 15, cz)).toBe('cloud');
    expect(p.inventory.cloud).toBe(3);

    // Continue: deploys balloon, mines anchor block, and switches to seek_cloud for the next cloud
    for (let i = 0; i < 40; i++) {
      snap = sim.getSnapshot(false, []);
      story.step(ctx, snap, p, 0.1);
      ctx.tickCooldown(0.1);
      sim.tick(100);
      if (sAny.phase === 'seek_cloud') break;
    }
    expect(sAny.phase).toBe('seek_cloud');
    expect(sim.getBlock(cx, 15, cz)).toBe('air');
    expect(p.inventory.cloud).toBe(4);
    expect(p.ridingBalloonId).not.toBeNull();

    // 4. Aerial 20s watch faces cloud with rotating camera & focus between figure/cloud, then descends & 5s ground watch
    sentCmds.length = 0;
    sAny.phase = 'watch_air';
    sAny.phaseTime = 0;
    sAny.placedCount = 8;
    sAny.trackedCloudPos = { x: p.x - 5, y: p.y + 0.5, z: p.z - 6 };
    sAny.watchOrbitBaseYaw = 0.5;
    const f1 = story.step(ctx, snap, p, 1.0) as any;
    expect(f1).not.toBe('done');
    expect(f1.focusPos).toBeDefined();
    const f2 = story.step(ctx, snap, p, 5.0) as any;
    expect(f2.targetYaw).toBeGreaterThan(f1.targetYaw);
    const yawCmds = sentCmds.filter((c) => c.type === 'move3d' && c.facingYaw !== undefined);
    expect(yawCmds.length).toBeGreaterThanOrEqual(2);
    const latestYawCmd = yawCmds[yawCmds.length - 1];
    const expectedYaw = Math.atan2(sAny.trackedCloudPos.x - p.x, sAny.trackedCloudPos.z - p.z);
    expect(latestYawCmd.facingYaw).toBeCloseTo(expectedYaw, 1);

    // Still airborne before 20s
    story.step(ctx, snap, p, 13.0);
    expect(sAny.phase).toBe('watch_air');
    // Transitions to descend at >= 20s
    story.step(ctx, snap, p, 1.5);
    expect(sAny.phase).toBe('descend');

    // Ground watch lasts 5s then returns 'done'
    sAny.phase = 'watch_ground';
    sAny.phaseTime = 0;
    expect(story.step(ctx, snap, p, 4.5)).not.toBe('done');
    expect(story.step(ctx, snap, p, 0.6)).toBe('done');
  });
});
