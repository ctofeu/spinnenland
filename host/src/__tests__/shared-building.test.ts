import { describe, expect, it } from 'vitest';
import {
  BLOCK_PALETTE,
  CHUNK_VOLUME,
  GRASS_GROW_DELAY_MS,
  SAPLING_GROW_DELAY_MS,
  TICK_INTERVAL_MS,
} from '@shared/constants';
import { deserializeSave } from '@shared/saveFormat';
import { WorldSimulation } from '@shared/simulation';
import {
  HOUSE_CATALOG,
  computeBlueprintWoodNeed,
  hasAllBlueprintMaterials,
  orderBlueprintBottomUp,
} from '../../../client/src/demoHouseCatalog';

describe('WorldSimulation Building, Trees & Crafting', () => {
  it('supports placing downward rope steps and climbing down a rope', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(p.x);
    const sy = Math.floor(p.y) + 2;
    const sz = Math.floor(p.z);
    p.inventory.rope = 4;
    // Build a small platform at sy with a rope descending downward
    sim.setBlock(sx, sy - 1, sz, 'stone');
    p.y = sy;
    p.onGround = true;

    sim.setBlock(sx + 1, sy - 1, sz, 'air');
    sim.setBlock(sx + 1, sy - 2, sz, 'air');
    const stepCheck = sim.canPlaceBlock(p.id, sx + 1, sy - 1, sz, 'rope');
    expect(stepCheck.ok).toBe(true);
    sim.enqueueCommand(p.id, { type: 'placeBlock', x: sx + 1, y: sy - 1, z: sz, item: 'rope' });
    sim.tick(TICK_INTERVAL_MS);
    expect(sim.getBlock(sx + 1, sy - 1, sz)).toBe('rope');

    // Climb down the rope toward a lower target
    p.x = sx + 1.5;
    p.z = sz + 0.5;
    p.y = sy - 0.1;
    p.onGround = false;
    p.onLadder = true;
    sim.enqueueCommand(p.id, { type: 'moveTo', x: sx + 1.5, y: sy - 2, z: sz + 0.5 });
    for (let i = 0; i < 20; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.y).toBeLessThan(sy - 0.6);
  });

  it('crafts only when ingredients are available (no ladder recipe)', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    p.inventory = { wood: 1 };
    expect(sim.getAvailableRecipes(p.id)).toEqual(['wood_wall', 'wood_window']);

    sim.enqueueCommand(p.id, { type: 'craft', recipeId: 'wood_door' });
    const ev1 = sim.tick(TICK_INTERVAL_MS);
    expect(ev1.some((e) => e.type === 'rejected' && e.action === 'craft')).toBe(true);

    p.inventory = { wood: 2 };
    expect(sim.getAvailableRecipes(p.id)).toEqual([
      'wood_wall',
      'wood_window',
      'wood_door',
      'wood_stairs',
      'boomerang',
    ]);
    sim.enqueueCommand(p.id, { type: 'craft', recipeId: 'wood_door' });
    const ev2 = sim.tick(TICK_INTERVAL_MS);
    expect(ev2.some((e) => e.type === 'crafted' && e.item === 'wood_door')).toBe(true);
    expect(p.inventory.wood).toBe(0);
    expect(p.inventory.wood_door).toBe(1);
  });

  it('migrates legacy ladder voxels and inventory counts cleanly to rope on save load', () => {
    const sim = new WorldSimulation(7);
    const p = sim.connectPlayer('p1');
    p.inventory.rope = 2;
    const sx = Math.floor(p.x);
    const sy = Math.floor(p.y);
    const sz = Math.floor(p.z);
    sim.setBlock(sx + 1, sy, sz, 'wood');
    const save = sim.exportSave() as unknown as {
      palette: string[];
      players: { id: string; inventory: Record<string, number> }[];
      chunks: { cx: number; cz: number; rle: [number, number][] }[];
    };
    const legacyIdx = save.palette.length;
    save.palette.push('ladder');
    const savedPlayer = save.players.find((pl) => pl.id === p.id)!;
    savedPlayer.inventory.ladder = 5;
    // Place legacy ladder voxel at (sx+2, sy, sz)
    const tx = sx + 2;
    const cx = Math.floor(tx / 16);
    const cz = Math.floor(sz / 16);
    const lx = tx - cx * 16;
    const lz = sz - cz * 16;
    const targetIdx = sy * 256 + lz * 16 + lx;
    const chunk = save.chunks.find((c) => c.cx === cx && c.cz === cz)!;
    const flat: number[] = [];
    for (const [id, count] of chunk.rle) {
      for (let i = 0; i < count; i++) flat.push(id);
    }
    flat[targetIdx] = legacyIdx;
    const newRle: [number, number][] = [];
    for (let i = 0; i < flat.length; i++) {
      const id = flat[i];
      if (newRle.length > 0 && newRle[newRle.length - 1][0] === id) {
        newRle[newRle.length - 1][1]++;
      } else {
        newRle.push([id, 1]);
      }
    }
    chunk.rle = newRle;

    const sim2 = new WorldSimulation(7);
    sim2.loadSave(save as unknown as Parameters<typeof sim2.loadSave>[0]);
    expect(sim2.getBlock(tx, sy, sz)).toBe('rope');
    const p2 = sim2.players.get(p.id)!;
    expect(p2.inventory.rope).toBe(7);
    expect((p2.inventory as Record<string, number>).ladder).toBeUndefined();
  });

  it('migrates legacy rubber_tree blocks cleanly to wood on save load', () => {
    const sim = new WorldSimulation(7);
    const save = sim.exportSave() as unknown as {
      palette: string[];
      chunks: { cx: number; cz: number; rle: [number, number][] }[];
    };
    const legacyIdx = save.palette.length;
    save.palette.push('rubber_tree');
    // Put a single legacy rubber_tree voxel at local (0, 10, 0) in chunk (0,0)
    const targetChunk = save.chunks[0];
    targetChunk.rle = [[legacyIdx, 1], [0, CHUNK_VOLUME - 1]];
    const parsed = deserializeSave(save);
    const loadedChunk = parsed.chunks.get('0,0')!;
    expect(loadedChunk.blocks[0]).toBe(BLOCK_PALETTE.indexOf('wood'));
  });

  it('supports hanging climbable ropes, bouncy web trampolines, and cozy sleeping bags', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(p.x);
    const sy = Math.floor(p.y) + 3;
    const sz = Math.floor(p.z);

    // 1. Hanging rope auto-extends straight downward when placing on an existing rope
    sim.setBlock(sx + 1, sy, sz, 'rope');
    sim.setBlock(sx + 1, sy - 1, sz, 'air');
    sim.setBlock(sx + 1, sy - 2, sz, 'air');
    p.x = sx + 0.5;
    p.y = sy;
    p.z = sz + 0.5;
    p.inventory.rope = 2;
    sim.enqueueCommand(p.id, { type: 'placeBlock', x: sx + 1, y: sy, z: sz, item: 'rope' });
    sim.tick(TICK_INTERVAL_MS);
    expect(sim.getBlock(sx + 1, sy - 1, sz)).toBe('rope');

    // Player climbs up/down a free-hanging rope without a solid wall behind it
    p.x = sx + 1.5;
    p.z = sz + 0.5;
    p.y = sy - 1;
    p.onGround = false;
    p.onLadder = true;
    sim.enqueueCommand(p.id, { type: 'moveTo', x: sx + 1.5, y: sy, z: sz + 0.5 });
    for (let i = 0; i < 15; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.y).toBeGreaterThan(sy - 0.5);

    // 2. Web trampoline bounces player joyfully upward, allows air tricks, and steers cleanly off!
    const bx = Math.floor(sim.spawnPoint.x) + 4;
    const bz = Math.floor(sim.spawnPoint.z);
    const by = sim.findSurfaceY(bx, bz);
    sim.setBlock(bx, by, bz, 'web_trampoline');
    p.x = bx + 0.5;
    p.y = by;
    p.z = bz + 0.5;
    p.vy = 0;
    p.onGround = true;
    const bounceEv = sim.tick(TICK_INTERVAL_MS);
    expect(bounceEv.some((e) => e.type === 'bounced')).toBe(true);
    expect(p.onGround).toBe(false);
    expect(p.onTrampolineJump).toBe(true);
    expect(p.vy).toBeGreaterThan(7.4);
    expect(p.vy).toBeLessThan(9.5);

    // Mid-air Space / doubleClickJump queues cycling tricks for the highest point (apex: frontflip -> spin -> star)
    sim.enqueueCommand(p.id, { type: 'doubleClickJump' });
    let t1Events = [];
    for (let i = 0; i < 18; i++) {
      t1Events.push(...sim.tick(TICK_INTERVAL_MS));
      if (t1Events.some((e) => e.type === 'trickPerformed')) break;
    }
    expect(t1Events.some((e) => e.type === 'trickPerformed' && e.trick === 'frontflip')).toBe(true);
    sim.enqueueCommand(p.id, { type: 'doubleClickJump' });
    let t2Events = [];
    for (let i = 0; i < 18; i++) {
      t2Events.push(...sim.tick(TICK_INTERVAL_MS));
      if (t2Events.some((e) => e.type === 'trickPerformed')) break;
    }
    expect(t2Events.some((e) => e.type === 'trickPerformed' && e.trick === 'spin')).toBe(true);

    // Mid-bounce moveTo steers cleanly off the trampoline onto dry ground
    sim.enqueueCommand(p.id, { type: 'moveTo', x: bx + 2.5, y: by, z: bz + 0.5 });
    for (let i = 0; i < 30; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.x).toBeGreaterThan(bx + 1.2);
    expect(p.onGround).toBe(true);
    expect(p.onTrampolineJump).toBe(false);

    // 3. Sleeping bag toggles sleep and auto-wakes on movement
    const sbx = Math.floor(sim.spawnPoint.x) - 1;
    const sbz = Math.floor(sim.spawnPoint.z) - 1;
    const sby = sim.findSurfaceY(sbx, sbz);
    sim.setBlock(sbx, sby, sbz, 'sleeping_bag');
    p.x = sbx + 0.5;
    p.y = sby;
    p.z = sbz + 0.5;
    p.onGround = true;
    sim.enqueueCommand(p.id, { type: 'interact', x: sbx + 0.5, y: sby, z: sbz + 0.5, targetType: 'block' });
    sim.tick(TICK_INTERVAL_MS);
    expect(p.sleeping).toBe(true);

    sim.enqueueCommand(p.id, { type: 'moveTo', x: sbx + 2.5, y: sby, z: sbz + 0.5 });
    sim.tick(TICK_INTERVAL_MS);
    expect(p.sleeping).toBe(false);
  });

  it('paints blocks & balloons directly, persists colors, clears on mine, and migrates legacy paint_base & spider roles', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    p.inventory.paint_blue = 3;

    // Paint crafting recipes were removed (artist spider brews paint colors directly)
    expect(sim.getAvailableRecipes(p.id)).not.toContain('paint_blue');

    // Paint a stone block blue
    const bx = Math.floor(p.x) + 1;
    const by = Math.floor(p.y);
    const bz = Math.floor(p.z);
    sim.setBlock(bx, by, bz, 'stone');
    sim.enqueueCommand(p.id, {
      type: 'paint',
      targetType: 'block',
      x: bx,
      y: by,
      z: bz,
      color: 'blue',
    });
    const evPaint = sim.tick(TICK_INTERVAL_MS);
    expect(evPaint.some((e) => e.type === 'painted' && e.color === 'blue')).toBe(true);
    expect(sim.blockColors.get(`${bx},${by},${bz}`)).toBe('#42a5f5');
    expect(p.inventory.paint_blue).toBe(2);

    // Save migration: legacy paint_base -> 3× random paint_* per unit, legacy 8 spider roles -> 2× each of 4 combined roles
    const legacySave = sim.exportSave();
    (legacySave.players[0].inventory as Record<string, number>).paint_base = 2;
    delete legacySave.players[0].inventory.paint_red;
    delete legacySave.players[0].inventory.paint_yellow;
    delete legacySave.players[0].inventory.paint_blue;
    delete legacySave.players[0].inventory.paint_purple;
    const legacyRoles = [
      'trampoline',
      'paint_base',
      'rope',
      'fan',
      'sleeping_bag',
      'balloon',
      'fountain',
      'woodcutter',
    ];
    const dayWs = legacySave.worldSpiders.filter((s) => !s.nocturnal);
    dayWs.forEach((s, i) => {
      (s as unknown as { role: string }).role = legacyRoles[i];
      delete s.insectType;
    });

    const simMig = new WorldSimulation(1);
    simMig.loadSave(legacySave);
    const loadedPlayer = simMig.players.get('p1')!;
    expect((loadedPlayer.inventory as Record<string, number | undefined>).paint_base).toBeUndefined();
    const totalMigratedPaint =
      (loadedPlayer.inventory.paint_red ?? 0) +
      (loadedPlayer.inventory.paint_yellow ?? 0) +
      (loadedPlayer.inventory.paint_blue ?? 0) +
      (loadedPlayer.inventory.paint_purple ?? 0);
    expect(totalMigratedPaint).toBe(6);

    const loadedDay = Array.from(simMig.worldSpiders.values()).filter((s) => !s.nocturnal);
    const roleCounts = new Map<string, number>();
    for (const s of loadedDay) {
      roleCounts.set(s.role!, (roleCounts.get(s.role!) ?? 0) + 1);
      expect(s.insectType).toBeDefined();
    }
    expect(roleCounts.get('woodcutter')).toBe(2);
    expect(roleCounts.get('flier')).toBe(2);
    expect(roleCounts.get('play')).toBe(2);
    expect(roleCounts.get('artist')).toBe(2);

    // Place and paint a balloon blue
    p.inventory.silk_balloon = 1;
    sim.enqueueCommand(p.id, { type: 'placeBalloon', x: p.x + 1, y: p.y, z: p.z, kind: 'silk' });
    const bEv = sim.tick(TICK_INTERVAL_MS);
    const placed = bEv.find((e) => e.type === 'balloonPlaced');
    expect(placed).toBeDefined();
    if (placed && placed.type === 'balloonPlaced') {
      sim.enqueueCommand(p.id, {
        type: 'paint',
        targetType: 'balloon',
        x: p.x + 1,
        y: p.y,
        z: p.z,
        targetId: placed.balloonId,
        color: 'blue',
      });
      sim.tick(TICK_INTERVAL_MS);
      expect(sim.balloons.get(placed.balloonId)!.color).toBe('#42a5f5');
      expect(p.inventory.paint_blue).toBe(1);
    }

    // Persists blockColors in save format
    const save = sim.exportSave();
    const sim2 = new WorldSimulation(1);
    sim2.loadSave(save);
    expect(sim2.blockColors.get(`${bx},${by},${bz}`)).toBe('#42a5f5');

    // Mining clears painted block color cleanly
    sim.enqueueCommand(p.id, { type: 'mineBlock', x: bx, y: by, z: bz });
    sim.tick(TICK_INTERVAL_MS);
    expect(sim.blockColors.has(`${bx},${by},${bz}`)).toBe(false);
  });

  it('mines grass as dirt, auto-grows exposed dirt into grass, and generates slim leaf-canopy trees', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(p.x);
    const sy = Math.floor(p.y);
    const sz = Math.floor(p.z);

    // Mining grass drops dirt (no grass item in inventory!)
    const startDirt = p.inventory.dirt ?? 0;
    expect(sim.getBlock(sx, sy - 1, sz)).toBe('grass');
    sim.enqueueCommand(p.id, { type: 'mineBlock', x: sx, y: sy - 1, z: sz });
    const ev = sim.tick(TICK_INTERVAL_MS);
    expect(ev.some((e) => e.type === 'mined' && e.dropped === 'dirt')).toBe(true);
    expect(p.inventory.dirt).toBe(startDirt + 1);

    // Placing dirt exposed to open air automatically grows grass after GRASS_GROW_DELAY_MS
    const gx = Math.floor(sim.spawnPoint.x);
    const gz = Math.floor(sim.spawnPoint.z) + 1;
    sim.setBlock(gx, 6, gz, 'dirt');
    sim.setBlock(gx, 7, gz, 'air');
    for (let i = 0; i < Math.ceil(GRASS_GROW_DELAY_MS / 100) + 20; i++) {
      sim.tick(100);
    }
    expect(sim.getBlock(gx, 6, gz)).toBe('grass');

    // Starter trees have slender leaves blocks (not solid wood cubes!)
    let leafCount = 0;
    for (let y = 0; y < 24; y++) {
      for (let z = 0; z < sim.worldWidthZ; z++) {
        for (let x = 0; x < sim.worldWidthX; x++) {
          if (sim.getBlock(x, y, z) === 'leaves') leafCount++;
        }
      }
    }
    expect(leafCount).toBeGreaterThan(20);
  });

  it('crafts wood walls, windows, openable doors, and 3D stairs with persistent door state', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    p.inventory.wood = 8;

    sim.enqueueCommand(p.id, { type: 'craft', recipeId: 'wood_wall' });
    sim.enqueueCommand(p.id, { type: 'craft', recipeId: 'wood_window' });
    sim.enqueueCommand(p.id, { type: 'craft', recipeId: 'wood_door' });
    sim.enqueueCommand(p.id, { type: 'craft', recipeId: 'wood_stairs' });
    sim.tick(TICK_INTERVAL_MS);

    expect(p.inventory.wood_wall).toBe(2);
    expect(p.inventory.wood_window).toBe(2);
    expect(p.inventory.wood_door).toBe(1);
    expect(p.inventory.wood_stairs).toBe(2);

    // Closed door (with frame/lintel above) blocks movement; clicking opens it and lets player walk through
    const dx = Math.floor(p.x) + 1;
    const dy = Math.floor(p.y);
    const dz = Math.floor(p.z);
    sim.setBlock(dx, dy, dz, 'air');
    sim.setBlock(dx, dy + 1, dz, 'air');
    sim.setBlock(dx, dy + 2, dz, 'wood');
    sim.setBlock(dx + 1, dy, dz, 'air');
    sim.setBlock(dx + 1, dy + 1, dz, 'air');
    // Placing 1x wood_door creates a 2-block-tall doorway!
    sim.enqueueCommand(p.id, { type: 'placeBlock', x: dx, y: dy, z: dz, item: 'wood_door' });
    sim.tick(TICK_INTERVAL_MS);
    expect(p.inventory.wood_door).toBe(0);
    expect(sim.getBlock(dx, dy, dz)).toBe('wood_door');
    expect(sim.getBlock(dx, dy + 1, dz)).toBe('wood_door');

    // moveTo across a closed door auto-opens BOTH halves and walks cleanly through!
    sim.enqueueCommand(p.id, { type: 'moveTo', x: dx + 1.5, y: dy, z: dz + 0.5 });
    for (let i = 0; i < 12; i++) sim.tick(TICK_INTERVAL_MS);
    expect(sim.openDoors.has(`${dx},${dy},${dz}`)).toBe(true);
    expect(sim.openDoors.has(`${dx},${dy + 1},${dz}`)).toBe(true);
    expect(p.x).toBeGreaterThan(dx + 0.5);

    // Manual interact closes BOTH halves together; clicking again re-opens BOTH halves together!
    sim.enqueueCommand(p.id, { type: 'interact', x: dx + 0.5, y: dy, z: dz + 0.5, targetType: 'block' });
    const closeEv = sim.tick(TICK_INTERVAL_MS);
    expect(closeEv.some((e) => e.type === 'doorToggled' && !e.open)).toBe(true);
    expect(sim.openDoors.has(`${dx},${dy},${dz}`)).toBe(false);
    expect(sim.openDoors.has(`${dx},${dy + 1},${dz}`)).toBe(false);

    sim.enqueueCommand(p.id, { type: 'interact', x: dx + 0.5, y: dy, z: dz + 0.5, targetType: 'block' });
    const openEv = sim.tick(TICK_INTERVAL_MS);
    expect(openEv.some((e) => e.type === 'doorToggled' && e.open)).toBe(true);
    expect(sim.openDoors.has(`${dx},${dy},${dz}`)).toBe(true);
    expect(sim.openDoors.has(`${dx},${dy + 1},${dz}`)).toBe(true);

    // Open state & rotation persist across save/load
    const sim2 = new WorldSimulation(1);
    sim2.loadSave(sim.exportSave());
    expect(sim2.openDoors.has(`${dx},${dy},${dz}`)).toBe(true);
    expect(sim2.openDoors.has(`${dx},${dy + 1},${dz}`)).toBe(true);

    // Mining one half removes BOTH halves and drops 1x wood_door
    sim.enqueueCommand(p.id, { type: 'mineBlock', x: dx, y: dy + 1, z: dz });
    sim.tick(TICK_INTERVAL_MS);
    expect(sim.getBlock(dx, dy, dz)).toBe('air');
    expect(sim.getBlock(dx, dy + 1, dz)).toBe('air');
    expect(p.inventory.wood_door).toBe(1);
  });

  it('aligns doors, windows, ropes, and smart stairs at placement time and keeps rotation frozen', () => {
    const sim = new WorldSimulation(42, { walkableClouds: false });
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(sim.spawnPoint.x);
    const sy = Math.floor(sim.spawnPoint.y);
    const sz = Math.floor(sim.spawnPoint.z);
    p.x = sx + 0.5;
    p.y = sy;
    p.z = sz + 0.5;
    p.inventory.wood_window = 2;
    p.inventory.rope = 2;
    p.inventory.wood_stairs = 3;

    // 1. Window placed between two walls along Z gets rotation 1 (spans Z) and stays frozen when walls are removed!
    sim.setBlock(sx + 2, sy, sz - 1, 'wood_wall');
    sim.setBlock(sx + 2, sy, sz + 1, 'wood_wall');
    sim.enqueueCommand(p.id, { type: 'placeBlock', x: sx + 2, y: sy, z: sz, item: 'wood_window' });
    sim.tick(TICK_INTERVAL_MS);
    expect(sim.blockRotations.get(`${sx + 2},${sy},${sz}`)).toBe(1);
    sim.setBlock(sx + 2, sy, sz - 1, 'air');
    sim.setBlock(sx + 2, sy, sz + 1, 'air');
    expect(sim.blockRotations.get(`${sx + 2},${sy},${sz}`)).toBe(1);

    // 2. Rope attaches to solid wall at +X (rot 1) and stays frozen if wall is mined later
    sim.setBlock(sx, sy, sz - 1, 'air');
    sim.setBlock(sx - 1, sy, sz - 1, 'air');
    sim.setBlock(sx + 1, sy, sz - 1, 'stone');
    sim.enqueueCommand(p.id, { type: 'placeBlock', x: sx, y: sy, z: sz - 1, item: 'rope' });
    sim.tick(TICK_INTERVAL_MS);
    expect(sim.blockRotations.get(`${sx},${sy},${sz - 1}`)).toBe(1);
    sim.setBlock(sx + 1, sy, sz - 1, 'air');
    expect(sim.blockRotations.get(`${sx},${sy},${sz - 1}`)).toBe(1);

    // 3. Stairs lean high step against a unique solid ledge, and adjacent stairs copy that rotation!
    sim.setBlock(sx + 1, sy, sz + 2, 'stone');
    sim.setBlock(sx + 2, sy, sz + 2, 'air');
    sim.setBlock(sx + 2, sy, sz + 1, 'air');
    sim.setBlock(sx + 2, sy, sz + 3, 'air');
    sim.setBlock(sx + 3, sy, sz + 2, 'air');
    sim.enqueueCommand(p.id, { type: 'placeBlock', x: sx + 2, y: sy, z: sz + 2, item: 'wood_stairs' });
    sim.tick(TICK_INTERVAL_MS);
    expect(sim.blockRotations.get(`${sx + 2},${sy},${sz + 2}`)).toBe(3); // high side toward -X stone

    // Next stair beside it (at sz + 3) inherits rotation 3
    p.z = sz + 2.5;
    sim.enqueueCommand(p.id, { type: 'placeBlock', x: sx + 2, y: sy, z: sz + 3, item: 'wood_stairs' });
    sim.tick(TICK_INTERVAL_MS);
    expect(sim.blockRotations.get(`${sx + 2},${sy},${sz + 3}`)).toBe(3);
  });

  it('decays unsupported leaves when tree trunk is mined, drops saplings, and regrows trees from planted saplings', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    const tx = Math.floor(p.x) + 1;
    const gy = Math.floor(p.y) - 1;
    const tz = Math.floor(p.z);

    // Build a small isolated slim tree right next to player
    sim.setBlock(tx, gy, tz, 'grass');
    sim.setBlock(tx, gy + 1, tz, 'tree_trunk');
    sim.setBlock(tx, gy + 2, tz, 'tree_trunk');
    sim.setBlock(tx, gy + 3, tz, 'tree_trunk');
    sim.setBlock(tx + 1, gy + 3, tz, 'leaves');
    sim.setBlock(tx - 1, gy + 3, tz, 'leaves');
    sim.setBlock(tx, gy + 4, tz, 'leaves');

    // Mine all trunk blocks -> drops wood blocks, unsupported canopy decays & sapling drops!
    sim.enqueueCommand(p.id, { type: 'mineBlock', x: tx, y: gy + 1, z: tz });
    sim.enqueueCommand(p.id, { type: 'mineBlock', x: tx, y: gy + 2, z: tz });
    sim.enqueueCommand(p.id, { type: 'mineBlock', x: tx, y: gy + 3, z: tz });
    let droppedSapling = false;
    for (let i = 0; i < 40; i++) {
      const evs = sim.tick(100);
      if (evs.some((e) => e.type === 'saplingDropped')) droppedSapling = true;
    }
    expect(droppedSapling).toBe(true);
    expect(p.inventory.wood).toBe(3);
    expect(p.inventory.sapling).toBeGreaterThanOrEqual(1);
    expect(sim.getBlock(tx + 1, gy + 3, tz)).toBe('air');
    expect(sim.getBlock(tx - 1, gy + 3, tz)).toBe('air');
    expect(sim.getBlock(tx, gy + 4, tz)).toBe('air');

    // Placing dropped wood places a distinct 'wood' block (not 'tree_trunk')
    sim.setBlock(tx, gy + 1, tz, 'air');
    sim.enqueueCommand(p.id, { type: 'placeBlock', x: tx, y: gy + 1, z: tz, item: 'wood' });
    sim.tick(TICK_INTERVAL_MS);
    expect(sim.getBlock(tx, gy + 1, tz)).toBe('wood');

    // Planting a sapling on stone is rejected; planting on grass succeeds and grows a slim tree!
    const sx = tx + 2;
    sim.setBlock(sx, gy, tz, 'stone');
    sim.setBlock(sx, gy + 1, tz, 'air');
    p.x = sx + 0.5;
    p.z = tz + 1.5;
    p.inventory.sapling = 1;
    sim.enqueueCommand(p.id, { type: 'placeBlock', x: sx, y: gy + 1, z: tz, item: 'sapling' });
    const badPlant = sim.tick(TICK_INTERVAL_MS);
    expect(badPlant.some((e) => e.type === 'rejected' && e.action === 'placeBlock')).toBe(true);
    expect(sim.getBlock(sx, gy + 1, tz)).toBe('air');

    sim.setBlock(sx, gy, tz, 'grass');
    sim.enqueueCommand(p.id, { type: 'placeBlock', x: sx, y: gy + 1, z: tz, item: 'sapling' });
    sim.tick(TICK_INTERVAL_MS);
    expect(sim.getBlock(sx, gy + 1, tz)).toBe('sapling');

    for (let i = 0; i < Math.ceil(SAPLING_GROW_DELAY_MS / 100) + 20; i++) {
      sim.tick(100);
    }
    const expectedTrunk = 3 + ((sx + tz) & 1);
    expect(sim.getBlock(sx, gy + 1, tz)).toBe('tree_trunk');
    expect(sim.getBlock(sx, gy + expectedTrunk, tz)).toBe('tree_trunk');
    expect(sim.getBlock(sx, gy + expectedTrunk + 1, tz)).toBe('leaves');
  });

  it('preserves and regrows grass under structural blocks and auto-drops full available rope downward', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(p.x);
    const sy = Math.floor(p.y);
    const sz = Math.floor(p.z);

    // 1. Placing a wood_wall on grass keeps grass green underneath
    const wx = sx + 2;
    const wz = sz;
    sim.setBlock(wx, sy - 1, wz, 'grass');
    sim.setBlock(wx, sy, wz, 'air');
    sim.setBlock(wx, sy + 1, wz, 'air');
    p.inventory.wood_wall = 2;
    sim.enqueueCommand(p.id, { type: 'placeBlock', x: wx, y: sy, z: wz, item: 'wood_wall' });
    sim.tick(TICK_INTERVAL_MS);
    expect(sim.getBlock(wx, sy, wz)).toBe('wood_wall');
    expect(sim.getBlock(wx, sy - 1, wz)).toBe('grass');

    // 2. Dirt beneath a wood_wall automatically regrows into grass after GRASS_GROW_DELAY_MS
    const dx = sx + 3;
    sim.setBlock(dx, sy - 1, wz, 'dirt');
    sim.setBlock(dx, sy, wz, 'wood_wall');
    for (let i = 0; i < Math.ceil((GRASS_GROW_DELAY_MS + 1500) / 200); i++) sim.tick(200);
    expect(sim.getBlock(dx, sy - 1, wz)).toBe('grass');

    // 3. Auto-drop full available rope downward, stopping before solid/cloud blocks
    const rx = sx + 1;
    const topY = sy + 5;
    for (let y = sy; y <= topY + 1; y++) sim.setBlock(rx, y, sz, 'air');
    sim.setBlock(rx, sy, sz, 'cloud'); // Stops right BEFORE the cloud!
    sim.setBlock(rx + 1, topY, sz, 'stone'); // Anchor support
    p.y = topY;
    p.inventory.rope = 8; // More than the 4 air blocks between topY and cloud (y=sy)
    sim.enqueueCommand(p.id, { type: 'placeBlock', x: rx, y: topY, z: sz, item: 'rope' });
    sim.tick(TICK_INTERVAL_MS);
    for (let y = sy + 1; y <= topY; y++) {
      expect(sim.getBlock(rx, y, sz)).toBe('rope');
    }
    expect(sim.getBlock(rx, sy, sz)).toBe('cloud');
    expect(p.inventory.rope).toBe(8 - (topY - sy));
  });

  it('places 2x2 trampolines, mines all 4 cells cleanly, supports multi-player bounce, and triggers selected air tricks', () => {
    const sim = new WorldSimulation(42);
    const p1 = sim.connectPlayer('p1');
    const p2 = sim.connectPlayer('p2');
    const sx = Math.floor(p1.x) + 2;
    const sy = Math.floor(p1.y);
    const sz = Math.floor(p1.z);

    for (let dx = -1; dx <= 3; dx++) {
      for (let dz = -1; dz <= 3; dz++) {
        sim.setBlock(sx + dx, sy - 1, sz + dz, 'grass');
        sim.setBlock(sx + dx, sy, sz + dz, 'air');
        sim.setBlock(sx + dx, sy + 1, sz + dz, 'air');
      }
    }
    p1.inventory.web_trampoline = 1;
    sim.enqueueCommand(p1.id, { type: 'placeBlock', x: sx, y: sy, z: sz, item: 'web_trampoline' });
    sim.tick(TICK_INTERVAL_MS);
    expect(sim.getBlock(sx, sy, sz)).toBe('web_trampoline');
    expect(sim.getBlock(sx + 1, sy, sz)).toBe('web_trampoline');
    expect(sim.getBlock(sx, sy, sz + 1)).toBe('web_trampoline');
    expect(sim.getBlock(sx + 1, sy, sz + 1)).toBe('web_trampoline');
    expect(p1.inventory.web_trampoline).toBe(0);

    // Two players bounce simultaneously on the 2×2 trampoline
    p1.x = sx + 0.5;
    p1.y = sy;
    p1.z = sz + 0.5;
    p1.vy = 0;
    p2.x = sx + 1.5;
    p2.y = sy;
    p2.z = sz + 1.5;
    p2.vy = 0;
    sim.tick(TICK_INTERVAL_MS);
    expect(p1.onTrampolineJump).toBe(true);
    expect(p2.onTrampolineJump).toBe(true);

    // Combining two different jump tricks fires BOTH cleanly at apex (no duplicates!)
    sim.enqueueCommand(p1.id, { type: 'performAirTrick', trick: 'frontflip' });
    sim.enqueueCommand(p1.id, { type: 'performAirTrick', trick: 'frontflip' });
    sim.enqueueCommand(p1.id, { type: 'performAirTrick', trick: 'star' });
    let trickEv = [];
    for (let i = 0; i < 20; i++) {
      trickEv.push(...sim.tick(TICK_INTERVAL_MS));
      if (p1.airTrick && p1.airTrick2) break;
    }
    expect(trickEv.some((e) => e.type === 'trickPerformed' && e.trick === 'frontflip')).toBe(true);
    expect(trickEv.some((e) => e.type === 'trickPerformed' && e.trick === 'star')).toBe(true);
    expect(p1.airTrick).toBe('frontflip');
    expect(p1.airTrick2).toBe('star');

    // Tricks queued while descending survive the trampoline bounce and fire together at the next apex!
    p1.y = sy + 2.0;
    p1.vy = -3.5;
    p1.airTrick = null;
    p1.airTrick2 = null;
    sim.enqueueCommand(p1.id, { type: 'performAirTrick', trick: 'spin' });
    sim.enqueueCommand(p1.id, { type: 'performAirTrick', trick: 'star' });
    sim.tick(TICK_INTERVAL_MS);
    expect(p1.pendingAirTrick).toBe('spin');
    expect(p1.pendingAirTrick2).toBe('star');
    p1.y = sy;
    p1.vy = -0.5;
    sim.tick(TICK_INTERVAL_MS); // bounce preserves pending queue
    expect(p1.pendingAirTrick).toBe('spin');
    expect(p1.pendingAirTrick2).toBe('star');
    for (let i = 0; i < 20; i++) {
      sim.tick(TICK_INTERVAL_MS);
      if (p1.airTrick && p1.airTrick2) break;
    }
    expect(p1.airTrick).toBe('spin');
    expect(p1.airTrick2).toBe('star');
    expect(p1.pendingAirTrick).toBeNull();
    expect(p1.pendingAirTrick2).toBeNull();

    // Walking onto edge of 2x2 trampoline gently centers player ON the trampoline instead of flying over it
    p2.x = sx + 0.1;
    p2.y = sy;
    p2.z = sz + 0.1;
    p2.vy = 0;
    p2.onGround = true;
    p2.onTrampolineJump = false;
    p2.moveTarget = { x: sx + 3.5, y: sy, z: sz + 3.5 };
    for (let i = 0; i < 8; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p2.onTrampolineJump).toBe(true);
    expect(p2.x).toBeGreaterThanOrEqual(sx);
    expect(p2.x).toBeLessThan(sx + 2.0);

    // Mining ANY corner removes all 4 cells and returns 1 trampoline
    p1.x = sx + 1.5;
    p1.y = sy;
    p1.z = sz + 1.5;
    p1.onTrampolineJump = false;
    sim.enqueueCommand(p1.id, { type: 'mineBlock', x: sx + 1, y: sy, z: sz + 1 });
    sim.tick(TICK_INTERVAL_MS);
    expect(sim.getBlock(sx, sy, sz)).toBe('air');
    expect(sim.getBlock(sx + 1, sy, sz)).toBe('air');
    expect(sim.getBlock(sx, sy, sz + 1)).toBe('air');
    expect(sim.getBlock(sx + 1, sy, sz + 1)).toBe('air');
    expect(p1.inventory.web_trampoline).toBe(1);
  });

  it('pairs two adjacent wood_door blocks into a synchronized double door while a 3rd toggles independently', () => {
    const sim = new WorldSimulation(42, { sizeChunks: 3 });
    const p = sim.connectPlayer('p1');
    const baseX = Math.floor(p.x);
    const baseY = Math.floor(p.y);
    const baseZ = Math.floor(p.z) + 1;

    // Clear 3 adjacent spots along X
    for (let dx = 0; dx < 3; dx++) {
      sim.setBlock(baseX + dx, baseY, baseZ, 'air');
      sim.setBlock(baseX + dx, baseY + 1, baseZ, 'air');
      sim.setBlock(baseX + dx, baseY, baseZ, 'wood_door');
      sim.setBlock(baseX + dx, baseY + 1, baseZ, 'wood_door');
      sim.blockRotations.set(`${baseX + dx},${baseY},${baseZ}`, 0);
      sim.blockRotations.set(`${baseX + dx},${baseY + 1},${baseZ}`, 0);
    }

    // Click door 0 -> opens BOTH door 0 and door 1 (both lower & upper halves), leaves door 2 closed!
    sim.enqueueCommand(p.id, { type: 'interact', x: baseX + 0.5, y: baseY, z: baseZ + 0.5, targetType: 'block' });
    sim.tick(TICK_INTERVAL_MS);
    expect(sim.openDoors.has(`${baseX},${baseY},${baseZ}`)).toBe(true);
    expect(sim.openDoors.has(`${baseX},${baseY + 1},${baseZ}`)).toBe(true);
    expect(sim.openDoors.has(`${baseX + 1},${baseY},${baseZ}`)).toBe(true);
    expect(sim.openDoors.has(`${baseX + 1},${baseY + 1},${baseZ}`)).toBe(true);
    expect(sim.openDoors.has(`${baseX + 2},${baseY},${baseZ}`)).toBe(false);

    // Click door 1 -> closes BOTH door 0 and door 1 together
    sim.enqueueCommand(p.id, { type: 'interact', x: baseX + 1.5, y: baseY, z: baseZ + 0.5, targetType: 'block' });
    sim.tick(TICK_INTERVAL_MS);
    expect(sim.openDoors.has(`${baseX},${baseY},${baseZ}`)).toBe(false);
    expect(sim.openDoors.has(`${baseX + 1},${baseY},${baseZ}`)).toBe(false);

    // Click door 2 -> opens ONLY door 2 independently
    sim.enqueueCommand(p.id, { type: 'interact', x: baseX + 2.5, y: baseY, z: baseZ + 0.5, targetType: 'block' });
    sim.tick(TICK_INTERVAL_MS);
    expect(sim.openDoors.has(`${baseX + 2},${baseY},${baseZ}`)).toBe(true);
    expect(sim.openDoors.has(`${baseX},${baseY},${baseZ}`)).toBe(false);
    expect(sim.openDoors.has(`${baseX + 1},${baseY},${baseZ}`)).toBe(false);
  });

  it('verifies every demo house blueprint gathers exact wood, crafts all parts first, and builds cleanly bottom-to-top', () => {
    for (const bp of HOUSE_CATALOG) {
      const sim = new WorldSimulation(42, { sizeChunks: 3, nightMode: false });
      const p = sim.connectPlayer('builder');
      const cx = Math.floor(sim.spawnPoint.x);
      const cz = Math.floor(sim.spawnPoint.z);
      const sy = sim.findSurfaceY(cx, cz);

      // Clear a flat grass meadow around center
      for (let dx = -6; dx <= 6; dx++) {
        for (let dz = -6; dz <= 6; dz++) {
          sim.setBlock(cx + dx, sy - 1, cz + dz, 'grass');
          for (let dy = 0; dy <= 5; dy++) {
            sim.setBlock(cx + dx, sy + dy, cz + dz, 'air');
          }
        }
      }

      const ordered = orderBlueprintBottomUp(bp.blocks);
      expect(Math.max(...ordered.map((b) => b.dy))).toBeGreaterThanOrEqual(2);
      for (let i = 1; i < ordered.length; i++) {
        expect(ordered[i].dy).toBeGreaterThanOrEqual(ordered[i - 1].dy);
      }

      // No block collides with an upper half of any 2-block wood_door
      const doorUpperSet = new Set(
        ordered.filter((b) => b.item === 'wood_door').map((b) => `${b.dx},${b.dy + 1},${b.dz}`)
      );
      for (const spec of ordered) {
        expect(doorUpperSet.has(`${spec.dx},${spec.dy},${spec.dz}`), `${bp.id} door upper collision`).toBe(false);
      }

      // Give exact targetWoodInventory wood (with 0 starting items) and craft all parts first!
      const need = computeBlueprintWoodNeed(bp, {});
      expect(hasAllBlueprintMaterials(bp, p.inventory)).toBe(false);
      p.inventory.wood = need.targetWoodInventory;
      for (const [rid, times] of Object.entries(need.craftCounts)) {
        for (let i = 0; i < (times ?? 0); i++) {
          sim.enqueueCommand(p.id, { type: 'craft', recipeId: rid as keyof typeof need.craftCounts & string as any });
          sim.tick(TICK_INTERVAL_MS);
        }
      }
      expect(hasAllBlueprintMaterials(bp, p.inventory), `${bp.id} materials ready before build`).toBe(true);

      // Every single block in bottom-to-top order places cleanly within reach from the perimeter
      for (const spec of ordered) {
        const tx = cx + spec.dx;
        const ty = sy + spec.dy;
        const tz = cz + spec.dz;
        const r = bp.radius;
        const clampedDx = Math.max(-r, Math.min(r, spec.dx));
        const clampedDz = Math.max(-r, Math.min(r, spec.dz));
        p.x = cx + clampedDx + (Math.abs(spec.dx) >= Math.abs(spec.dz) ? (spec.dx >= 0 ? 1.4 : -1.4) : 0);
        p.z = cz + clampedDz + (Math.abs(spec.dz) > Math.abs(spec.dx) ? (spec.dz >= 0 ? 1.4 : -1.4) : 0);
        p.y = sy;
        const res = sim.canPlaceBlock(p.id, tx, ty, tz, spec.item);
        expect(res.ok, `${bp.id} place ${spec.item} at (${spec.dx},${spec.dy},${spec.dz})`).toBe(true);
        sim.enqueueCommand(p.id, {
          type: 'placeBlock',
          x: tx,
          y: ty,
          z: tz,
          item: spec.item,
          rotation: spec.rotation,
        });
        sim.tick(TICK_INTERVAL_MS);
      }
    }
  });
});
