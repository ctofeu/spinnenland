import { describe, expect, it } from 'vitest';
import { DEFAULT_HOTBAR_SLOTS, INVENTORY_CATEGORIES } from '@shared/constants';
import { deserializeSave, serializeSave } from '@shared/saveFormat';
import { WorldSimulation } from '@shared/simulation';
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

  it('provides valid sound & music icons and accepts legacy saves with silkBalls', () => {
    expect(ICONS.soundOn).toContain('<svg');
    expect(ICONS.soundOff).toContain('<svg');
    expect(ICONS.musicOn).toContain('<svg');
    expect(ICONS.musicOff).toContain('<svg');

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
});
