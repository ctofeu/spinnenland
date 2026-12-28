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
});
