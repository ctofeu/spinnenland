import { describe, expect, it } from 'vitest';
import {
  CLOUD_DRIFT_INTERVAL_MS,
  BOUQUET_IDLE_DELAY_MS,
  BALLOON_SPECS,
  BLOCK_PALETTE,
  CHUNK_VOLUME,
  DAY_NIGHT_CYCLE_MS,
  DAY_PHASE_DAWN_START,
  DAY_PHASE_DUSK_START,
  FALLBACK_BLOCKED_THRESHOLD,
  FALLBACK_INACTIVITY_MS,
  FOUNTAIN_STRENGTH_BUDGETS,
  GLOW_MUSHROOM_DURATION_MS,
  GRASS_GROW_DELAY_MS,
  MAX_PERSONAL_SPIDERS_PER_PLAYER,
  MAX_WATER_SOURCES,
  SAPLING_GROW_DELAY_MS,
  SAVE_FORMAT_ID,
  SAVE_VERSION,
  SPIDER_COLOR_FLOWER,
  SPIDER_LOOP_COOLDOWN_MS,
  SPIDER_ROLE_ORDER,
  SPIDER_WORK_SPECS,
  TICK_INTERVAL_MS,
  WATER_TICK_INTERVAL,
  WORLD_CHUNKS_X,
  WORLD_CHUNKS_Z,
} from '@shared/constants';
import { decodeChunkRLE, encodeChunkRLE } from '@shared/rle';
import { deserializeSave, validateSaveFile } from '@shared/saveFormat';
import { WorldSimulation, getAutoTool } from '@shared/simulation';
import { AutoFallbackDetector } from '../../../client/src/input';

function tickLureComplete(sim: WorldSimulation) {
  const events = [];
  for (let i = 0; i < 25; i++) {
    events.push(...sim.tick(100));
  }
  return events;
}

describe('RLE & Save Format (.spinnenland.json)', () => {
  it('round-trips chunk voxel arrays via RLE losslessly', () => {
    const arr = new Uint8Array(CHUNK_VOLUME);
    arr.fill(1, 0, 100);
    arr.fill(4, 100, 140);
    arr.fill(8, 500, 512);
    const encoded = encodeChunkRLE(arr);
    expect(encoded.length).toBeLessThan(20);
    const decoded = decodeChunkRLE(encoded, CHUNK_VOLUME, BLOCK_PALETTE.length);
    expect(decoded).toEqual(arr);
  });

  it('rejects invalid RLE length or out-of-range palette index', () => {
    expect(() => decodeChunkRLE([[1, 10]], 20, BLOCK_PALETTE.length)).toThrow();
    expect(() => decodeChunkRLE([[99, 20]], 20, BLOCK_PALETTE.length)).toThrow();
  });

  it('serializes and restores full world state with version and palette', () => {
    const sim = new WorldSimulation(12345);
    const p1 = sim.connectPlayer('alice', { colorIndex: 2 });
    sim.setBlock(24, 6, 25, 'stone');
    const firstWild = Array.from(sim.worldSpiders.values())[0];
    p1.x = firstWild.x;
    p1.y = firstWild.y;
    p1.z = firstWild.z;
    const neededFlower = SPIDER_COLOR_FLOWER[firstWild.spiderColor!];
    p1.inventory[neededFlower] = 1;
    p1.inventory.silk_balloon = 1;
    sim.enqueueCommand(p1.id, { type: 'feedSpider', spiderId: firstWild.id, flower: neededFlower });
    sim.enqueueCommand(p1.id, {
      type: 'placeBalloon',
      x: p1.x + 1,
      y: p1.y,
      z: p1.z,
      kind: 'silk',
    });
    tickLureComplete(sim);

    const save = sim.exportSave();
    expect(save.format).toBe(SAVE_FORMAT_ID);
    expect(save.version).toBe(SAVE_VERSION);
    expect(save.palette).toEqual(BLOCK_PALETTE);
    expect(save.players.length).toBe(1);
    expect(save.personalSpiders.length).toBe(1);
    expect(save.balloons.length).toBe(1);
    expect(save.worldSpiders.length).toBeGreaterThanOrEqual(1);

    const sim2 = new WorldSimulation(999);
    sim2.loadSave(JSON.stringify(save));
    expect(sim2.seed).toBe(12345);
    expect(sim2.getBlock(24, 6, 25)).toBe('stone');
    expect(sim2.players.get('alice')?.frozen).toBe(true);
    expect(sim2.personalSpiders.size).toBe(1);
    expect(sim2.balloons.size).toBe(1);

    expect(() => validateSaveFile({ format: 'wrong', version: 1 })).toThrow();
  });
});

describe('WorldSimulation Gameplay Rules (SPECS.md)', () => {
  it('supports click-to-move and automatic 1-block step-up', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(p.x);
    const sy = Math.floor(p.y);
    const sz = Math.floor(p.z);

    // Place a 1-block grass step directly in front along +X
    sim.setBlock(sx + 1, sy, sz, 'grass');
    sim.setBlock(sx + 1, sy + 1, sz, 'air');
    sim.setBlock(sx + 1, sy + 2, sz, 'air');
    sim.setBlock(sx + 2, sy, sz, 'grass');
    sim.setBlock(sx + 2, sy + 1, sz, 'air');
    sim.setBlock(sx + 2, sy + 2, sz, 'air');

    sim.enqueueCommand(p.id, { type: 'moveTo', x: sx + 2.5, y: sy + 1, z: sz + 0.5 });
    for (let i = 0; i < 30; i++) sim.tick(TICK_INTERVAL_MS);

    expect(p.x).toBeGreaterThan(sx + 1.2);
    expect(p.y).toBe(sy + 1);
    expect(p.onGround).toBe(true);
  });

  it('stops safely at chasm edges and jumps across on double-click while ignoring mid-air clicks', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(p.x);
    const sy = Math.floor(p.y);
    const sz = Math.floor(p.z);

    // Carve a 2-block-deep chasm at x = sx + 2
    sim.setBlock(sx + 2, sy - 1, sz, 'air');
    sim.setBlock(sx + 2, sy - 2, sz, 'air');
    sim.setBlock(sx + 2, sy - 3, sz, 'stone');

    sim.enqueueCommand(p.id, { type: 'moveTo', x: sx + 4.5, y: sy, z: sz + 0.5 });
    let chasmStopped = false;
    for (let i = 0; i < 30; i++) {
      const ev = sim.tick(TICK_INTERVAL_MS);
      if (ev.some((e) => e.type === 'chasmStop')) chasmStopped = true;
    }

    expect(chasmStopped).toBe(true);
    expect(p.atChasmEdge).toBe(true);
    expect(p.x).toBeLessThan(sx + 2.1);

    // Double-click triggers jump
    sim.enqueueCommand(p.id, { type: 'doubleClickJump', dirX: 1, dirZ: 0 });
    sim.tick(TICK_INTERVAL_MS);
    expect(p.onGround).toBe(false);

    // While airborne, click-to-move MUST have no effect
    const midAirX = p.x;
    sim.enqueueCommand(p.id, { type: 'moveTo', x: sx - 5, y: sy, z: sz });
    sim.tick(TICK_INTERVAL_MS);
    expect(p.moveTarget).toBeNull();
    expect(p.x).toBeGreaterThanOrEqual(midAirX);

    // Lands safely on the far side of the gap without damage
    for (let i = 0; i < 30; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.y).toBeGreaterThanOrEqual(1);
    expect(p.onGround).toBe(true);
  });

  it('climbs ladders smoothly', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(p.x);
    const sy = Math.floor(p.y);
    const sz = Math.floor(p.z);

    // Put a ladder in front of player
    sim.setBlock(sx + 1, sy, sz, 'ladder');
    sim.setBlock(sx + 1, sy + 1, sz, 'ladder');
    sim.setBlock(sx + 1, sy + 2, sz, 'ladder');

    sim.enqueueCommand(p.id, { type: 'moveTo', x: sx + 1.5, y: sy + 2, z: sz + 0.5 });
    for (let i = 0; i < 25; i++) sim.tick(TICK_INTERVAL_MS);

    expect(p.y).toBeGreaterThan(sy + 0.8);
  });

  it('allows other players to build on each other’s spot (figures never block build space)', () => {
    const sim = new WorldSimulation(42);
    const p1 = sim.connectPlayer('p1');
    const p2 = sim.connectPlayer('p2');
    // Place p2 within build reach of p1
    p2.x = p1.x + 1.5;
    p2.z = p1.z;
    p2.y = p1.y;

    const targetX = Math.floor(p2.x);
    const targetY = Math.floor(p2.y);
    const targetZ = Math.floor(p2.z);
    p1.inventory.dirt = 2;
    expect(sim.getBlock(targetX, targetY, targetZ)).toBe('air');

    const check = sim.canPlaceBlock(p1.id, targetX, targetY, targetZ, 'dirt');
    expect(check.ok).toBe(true);

    sim.enqueueCommand(p1.id, { type: 'placeBlock', x: targetX, y: targetY, z: targetZ, item: 'dirt' });
    sim.tick(TICK_INTERVAL_MS);
    expect(sim.getBlock(targetX, targetY, targetZ)).toBe('dirt');
  });

  it('handles pillar-collision: lifts player when headroom is free, rejects when blocked', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    const fx = Math.floor(p.x);
    const fy = Math.floor(p.y);
    const fz = Math.floor(p.z);
    p.inventory.dirt = 4;

    // 1. Free headroom -> pillar lift succeeds
    sim.setBlock(fx, fy, fz, 'air');
    sim.setBlock(fx, fy + 1, fz, 'air');
    sim.setBlock(fx, fy + 2, fz, 'air');

    const checkOk = sim.canPlaceBlock(p.id, fx, fy, fz, 'dirt');
    expect(checkOk).toEqual({ ok: true, pillarLift: true });

    sim.enqueueCommand(p.id, { type: 'placeBlock', x: fx, y: fy, z: fz, item: 'dirt' });
    sim.tick(TICK_INTERVAL_MS);
    expect(sim.getBlock(fx, fy, fz)).toBe('dirt');
    expect(p.y).toBe(fy + 1);

    // 2. Blocked headroom -> pillar placement rejected
    const newFy = Math.floor(p.y);
    sim.setBlock(fx, newFy + 2, fz, 'stone');
    const checkBlocked = sim.canPlaceBlock(p.id, fx, newFy, fz, 'dirt');
    expect(checkBlocked.ok).toBe(false);
    expect(checkBlocked.reason).toBe('pillar_blocked');
  });

  it('never redirects adjacent near-player placement underneath the player', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    const fx = Math.floor(p.x);
    const fy = Math.floor(p.y);
    const fz = Math.floor(p.z);
    p.inventory.dirt = 2;
    // Stand very close to the +X voxel boundary
    p.x = fx + 0.92;
    sim.setBlock(fx + 1, fy, fz, 'air');
    sim.setBlock(fx, fy, fz, 'air');

    const check = sim.canPlaceBlock(p.id, fx + 1, fy, fz, 'dirt');
    expect(check).toEqual({ ok: true, pillarLift: false });

    sim.enqueueCommand(p.id, { type: 'placeBlock', x: fx + 1, y: fy, z: fz, item: 'dirt' });
    sim.tick(TICK_INTERVAL_MS);
    expect(sim.getBlock(fx + 1, fy, fz)).toBe('dirt');
    expect(sim.getBlock(fx, fy, fz)).toBe('air');
    expect(p.y).toBe(fy);
    expect(p.x).toBeLessThan(fx + 1);
  });

  it('supports placing downward stair/ladder steps and climbing down a ladder', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(p.x);
    const sy = Math.floor(p.y) + 2;
    const sz = Math.floor(p.z);
    p.inventory.ladder = 4;
    // Build a small platform at sy with a ladder descending downward
    sim.setBlock(sx, sy - 1, sz, 'stone');
    p.y = sy;
    p.onGround = true;

    sim.setBlock(sx + 1, sy - 1, sz, 'air');
    sim.setBlock(sx + 1, sy - 2, sz, 'air');
    const stepCheck = sim.canPlaceBlock(p.id, sx + 1, sy - 1, sz, 'ladder');
    expect(stepCheck.ok).toBe(true);
    sim.enqueueCommand(p.id, { type: 'placeBlock', x: sx + 1, y: sy - 1, z: sz, item: 'ladder' });
    sim.enqueueCommand(p.id, { type: 'placeBlock', x: sx + 1, y: sy - 2, z: sz, item: 'ladder' });
    sim.tick(TICK_INTERVAL_MS);
    expect(sim.getBlock(sx + 1, sy - 1, sz)).toBe('ladder');
    expect(sim.getBlock(sx + 1, sy - 2, sz)).toBe('ladder');

    // Climb down the ladder toward a lower target
    p.x = sx + 1.5;
    p.z = sz + 0.5;
    p.y = sy - 0.1;
    p.onGround = false;
    p.onLadder = true;
    sim.enqueueCommand(p.id, { type: 'moveTo', x: sx + 1.5, y: sy - 2, z: sz + 0.5 });
    for (let i = 0; i < 20; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.y).toBeLessThan(sy - 0.6);
  });

  it('spawns 7 free-roaming spiders with unique hats/roles, enforces flower feeding, max 1 pet, and releasing', () => {
    const sim = new WorldSimulation(42);
    const roles = Array.from(sim.worldSpiders.values()).map((s) => s.role);
    expect(sim.worldSpiders.size).toBe(SPIDER_ROLE_ORDER.length);
    expect(new Set(roles).size).toBe(SPIDER_ROLE_ORDER.length);

    const p = sim.connectPlayer('p1');
    const sp1 = Array.from(sim.worldSpiders.values())[0];
    const sp2 = Array.from(sim.worldSpiders.values())[1];
    const rightFlower = SPIDER_COLOR_FLOWER[sp1.spiderColor!];
    const wrongFlower = rightFlower === 'flower_red' ? 'flower_blue' : 'flower_red';

    // Pick a starter flower right off the meadow
    const rf = sim.landmarks.redFlower;
    expect(sim.getBlock(rf.x, rf.y, rf.z)).toBe('flower_red');
    p.x = rf.x + 0.5;
    p.y = rf.y;
    p.z = rf.z + 0.5;
    sim.enqueueCommand(p.id, { type: 'interact', x: rf.x + 0.5, y: rf.y, z: rf.z + 0.5, targetType: 'block' });
    sim.tick(TICK_INTERVAL_MS);
    expect(sim.getBlock(rf.x, rf.y, rf.z)).toBe('air');
    expect(p.inventory.flower_red).toBeGreaterThanOrEqual(1);

    // Move next to first free-roaming spider
    p.x = sp1.x;
    p.y = sp1.y;
    p.z = sp1.z;
    p.inventory[wrongFlower] = 1;
    p.inventory[rightFlower] = 1;

    // Wrong flower shows wanted flower bubble instead of adopting
    sim.enqueueCommand(p.id, { type: 'feedSpider', spiderId: sp1.id, flower: wrongFlower });
    const wrongEv = sim.tick(TICK_INTERVAL_MS);
    expect(wrongEv.some((e) => e.type === 'spiderWantedFlower' && e.color === sp1.spiderColor)).toBe(true);
    expect(sim.getPersonalSpiderCount(p.id)).toBe(0);

    // Right flower starts kneeling luring sequence and adopts it into personalSpiders
    sim.enqueueCommand(p.id, { type: 'feedSpider', spiderId: sp1.id, flower: rightFlower });
    tickLureComplete(sim);
    expect(sim.getPersonalSpiderCount(p.id)).toBe(MAX_PERSONAL_SPIDERS_PER_PLAYER);
    expect(sim.worldSpiders.has(sp1.id)).toBe(false);

    // Cannot adopt a second spider while already owning one
    const sp2Flower = SPIDER_COLOR_FLOWER[sp2.spiderColor!];
    p.x = sp2.x;
    p.z = sp2.z;
    p.inventory[sp2Flower] = 1;
    sim.enqueueCommand(p.id, { type: 'feedSpider', spiderId: sp2.id, flower: sp2Flower });
    const maxEv = sim.tick(TICK_INTERVAL_MS);
    expect(maxEv.some((e) => e.type === 'rejected' && e.reason === 'already_has_spider')).toBe(true);
    expect(sim.getPersonalSpiderCount(p.id)).toBe(1);

    // Release returns the spider back to the wild with role & color preserved
    sim.enqueueCommand(p.id, { type: 'releaseSpider' });
    const relEv = sim.tick(TICK_INTERVAL_MS);
    expect(relEv.some((e) => e.type === 'spiderReleased')).toBe(true);
    expect(sim.getPersonalSpiderCount(p.id)).toBe(0);
    expect(sim.worldSpiders.get(sp1.id)?.role).toBe(sp1.role);
    expect(sim.worldSpiders.get(sp1.id)?.spiderColor).toBe(sp1.spiderColor);
  });

  it('free-roaming spiders wander smoothly over time without throwing silk spam', () => {
    const sim = new WorldSimulation(42);
    const sp = Array.from(sim.worldSpiders.values())[0];
    const startX = sp.x;
    const startZ = sp.z;
    for (let i = 0; i < 60; i++) sim.tick(100);
    expect(Math.hypot(sp.x - startX, sp.z - startZ)).toBeGreaterThan(0.2);
    expect(sim.silkBalls.size).toBe(0);
  });

  it('runs visible spider work lifecycle at material locations with role-specific durations', () => {
    expect(SPIDER_WORK_SPECS.trampoline.durationMs).toBeLessThan(SPIDER_WORK_SPECS.sleeping_bag.durationMs);
    expect(SPIDER_WORK_SPECS.sleeping_bag.durationMs).toBeLessThan(SPIDER_WORK_SPECS.fountain.durationMs);

    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    const trampolineSp = Array.from(sim.worldSpiders.values()).find((s) => s.role === 'trampoline')!;
    const flower = SPIDER_COLOR_FLOWER[trampolineSp.spiderColor!];
    p.x = trampolineSp.x;
    p.y = trampolineSp.y;
    p.z = trampolineSp.z;
    p.inventory[flower] = 1;
    sim.enqueueCommand(p.id, { type: 'feedSpider', spiderId: trampolineSp.id, flower });
    tickLureComplete(sim);

    const pet = sim.personalSpiders.get(p.personalSpiderId!)!;
    sim.enqueueCommand(p.id, { type: 'commandSpiderWork' });
    const orderEv = sim.tick(TICK_INTERVAL_MS);
    expect(orderEv.some((e) => e.type === 'spiderOrdered')).toBe(true);
    expect(pet.workState).toBe('briefing');
    expect(pet.workTarget).not.toBeNull();

    // Advance past briefing pause -> transitions cleanly into going_to_work
    for (let i = 0; i < 12; i++) sim.tick(100);
    expect(['going_to_work', 'working', 'delivering']).toContain(pet.workState);

    let sawWorking = false;
    let sawDelivering = false;
    let done = false;
    for (let i = 0; i < 160; i++) {
      const ev = sim.tick(100);
      if (pet.workState === 'working') sawWorking = true;
      if (pet.workState === 'delivering') sawDelivering = true;
      if (ev.some((e) => e.type === 'spiderWorkDone' && e.item === 'web_trampoline')) {
        done = true;
        break;
      }
    }
    expect(sawWorking).toBe(true);
    expect(sawDelivering).toBe(true);
    expect(done).toBe(true);
    expect(p.inventory.web_trampoline).toBe(1);
    expect(pet.workState).toBe('idle');
  });

  it('selects auto-tool correctly and crafts only when ingredients are available', () => {
    expect(getAutoTool('stone', 'mine')).toBe('pickaxe');
    expect(getAutoTool('dirt', 'mine')).toBe('shovel');
    expect(getAutoTool('wood', 'mine')).toBe('axe');
    expect(getAutoTool('stone', 'interact')).toBe('hand');

    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    p.inventory = { wood: 1 };
    expect(sim.getAvailableRecipes(p.id)).toEqual(['wood_wall', 'wood_window']);

    sim.enqueueCommand(p.id, { type: 'craft', recipeId: 'ladder' });
    const ev1 = sim.tick(TICK_INTERVAL_MS);
    expect(ev1.some((e) => e.type === 'rejected' && e.action === 'craft')).toBe(true);

    p.inventory = { wood: 2 };
    expect(sim.getAvailableRecipes(p.id)).toEqual([
      'ladder',
      'wood_wall',
      'wood_window',
      'wood_door',
      'wood_stairs',
      'boomerang',
    ]);
    sim.enqueueCommand(p.id, { type: 'craft', recipeId: 'ladder' });
    const ev2 = sim.tick(TICK_INTERVAL_MS);
    expect(ev2.some((e) => e.type === 'crafted' && e.item === 'ladder')).toBe(true);
    expect(p.inventory.wood).toBe(0);
    expect(p.inventory.ladder).toBe(2);
  });

  it('launches and floats silk balloon smoothly on interaction', () => {
    expect(BALLOON_SPECS.silk.maxPayload).toBeGreaterThanOrEqual(1);
    expect(BALLOON_SPECS.silk.lift).toBeGreaterThan(0);

    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    p.inventory.silk_balloon = 1;
    sim.enqueueCommand(p.id, { type: 'placeBalloon', x: p.x + 1, y: p.y, z: p.z, kind: 'silk' });
    const ev = sim.tick(TICK_INTERVAL_MS);
    const placed = ev.find((e) => e.type === 'balloonPlaced');
    expect(placed).toBeDefined();
    if (placed && placed.type === 'balloonPlaced') {
      sim.enqueueCommand(p.id, {
        type: 'interact',
        x: p.x + 1,
        y: p.y + 1,
        z: p.z,
        targetType: 'balloon',
        targetId: placed.balloonId,
      });
      const baseBalloonY = sim.balloons.get(placed.balloonId)!.y;
      for (let i = 0; i < 40; i++) sim.tick(TICK_INTERVAL_MS);
      expect(sim.balloons.get(placed.balloonId)!.y).toBeGreaterThan(baseBalloonY + 1.5);
    }
  });

  it('freezes disconnected players, unfreezes on reconnect, and removes only on explicit cleanup', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('kid1');
    p.x = 26;
    p.inventory.stone = 9;

    sim.disconnectPlayer('kid1');
    expect(sim.players.get('kid1')?.frozen).toBe(true);
    expect(sim.players.get('kid1')?.connected).toBe(false);

    // Reconnect restores same figure
    const reconnected = sim.connectPlayer('kid1');
    expect(reconnected.frozen).toBe(false);
    expect(reconnected.x).toBe(26);
    expect(reconnected.inventory.stone).toBe(9);

    // Disconnect again, then explicit cleanup removes it
    sim.disconnectPlayer('kid1');
    const removed = sim.cleanupDisconnectedPlayers();
    expect(removed).toEqual(['kid1']);
    expect(sim.players.has('kid1')).toBe(false);
  });

  it('auto-falls back from multi-button to one-button after repeated friction or inactivity', () => {
    const det = new AutoFallbackDetector(1000);
    // Repeated blocked actions in multi-button mode
    let triggered = false;
    for (let i = 0; i < FALLBACK_BLOCKED_THRESHOLD; i++) {
      triggered = det.recordBlocked('multi-button', 1000 + i * 200);
    }
    expect(triggered).toBe(true);

    // Inactivity after a failed action
    const det2 = new AutoFallbackDetector(0);
    expect(det2.recordBlocked('multi-button', 500)).toBe(false);
    expect(det2.checkInactivity('multi-button', FALLBACK_INACTIVITY_MS - 10)).toBe(false);
    expect(det2.checkInactivity('multi-button', FALLBACK_INACTIVITY_MS + 10)).toBe(true);

    // Does not trigger while already in one-button mode
    const det3 = new AutoFallbackDetector(0);
    expect(det3.recordBlocked('one-button', 100)).toBe(false);
  });

  it('uses fountain-spring budget model for canals, dams, pit caps, mining, and source limits', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    p.inventory.water = 20;

    // 1. Starter world has 1 Sprudelquelle (< MAX_WATER_SOURCES), filled immediately at equilibrium
    expect(sim.countWaterSources()).toBe(1);
    expect(sim.countWaterSources()).toBeLessThan(MAX_WATER_SOURCES);
    expect(sim.isWaterDirty()).toBe(false);
    const ftn = sim.landmarks.fountain;
    const ce = sim.landmarks.canalEnd;
    expect(sim.getBlock(ftn.x, ftn.y, ftn.z)).toBe('water');
    expect(sim.getBlock(ce.x, ce.y, ce.z)).toBe('water_flow');

    // Mining water_flow is rejected; mining the Sprudelquelle returns 1x water to inventory
    p.x = ce.x + 0.5;
    p.y = ce.y + 1;
    p.z = ce.z + 0.5;
    const beforeWater = p.inventory.water ?? 0;
    sim.enqueueCommand(p.id, { type: 'mineBlock', x: ce.x, y: ce.y, z: ce.z });
    const evFlow = sim.tick(TICK_INTERVAL_MS);
    expect(evFlow.some((e) => e.type === 'rejected' && e.action === 'mineBlock')).toBe(true);
    expect(sim.getBlock(ce.x, ce.y, ce.z)).toBe('water_flow');

    p.x = ftn.x + 0.5;
    p.y = ftn.y + 1;
    p.z = ftn.z + 0.5;
    sim.enqueueCommand(p.id, { type: 'mineBlock', x: ftn.x, y: ftn.y, z: ftn.z });
    sim.tick(TICK_INTERVAL_MS);
    expect(sim.getBlock(ftn.x, ftn.y, ftn.z)).toBe('air');
    expect(p.inventory.water).toBe(beforeWater + 1);
    for (let i = 0; i < WATER_TICK_INTERVAL * 2; i++) sim.tick(TICK_INTERVAL_MS);
    expect(sim.getBlock(ce.x, ce.y, ce.z)).toBe('air');
    expect(sim.isWaterDirty()).toBe(false);

    // 2. Long 1-block-wide dug canal (16 blocks) fills completely beyond old 6-block decay
    for (let x = 2; x <= 22; x++) {
      for (let z = 3; z <= 5; z++) {
        sim.setBlock(x, 8, z, 'stone');
        sim.setBlock(x, 9, z, z === 4 && x >= 3 ? 'air' : 'stone');
        sim.setBlock(x, 10, z, 'air');
      }
    }
    sim.setBlock(3, 9, 4, 'water');
    for (let i = 0; i < WATER_TICK_INTERVAL * 2; i++) sim.tick(TICK_INTERVAL_MS);
    expect(sim.getBlock(19, 9, 4)).toBe('water_flow');
    expect(sim.isWaterDirty()).toBe(false);

    // Placing a stone dam mid-canal drains downstream cleanly
    sim.setBlock(10, 9, 4, 'stone');
    for (let i = 0; i < WATER_TICK_INTERVAL * 2; i++) sim.tick(TICK_INTERVAL_MS);
    expect(sim.getBlock(9, 9, 4)).toBe('water_flow');
    expect(sim.getBlock(11, 9, 4)).toBe('air');
    expect(sim.getBlock(19, 9, 4)).toBe('air');

    // Removing the spring drains the entire canal back to air
    sim.setBlock(3, 9, 4, 'air');
    for (let i = 0; i < WATER_TICK_INTERVAL * 2; i++) sim.tick(TICK_INTERVAL_MS);
    expect(sim.getBlock(4, 9, 4)).toBe('air');
    expect(sim.getBlock(9, 9, 4)).toBe('air');

    // 3. Deep/wide pit NEVER floods endlessly: strictly capped at <= WATER_BUDGET_PER_SOURCE
    for (let x = 3; x <= 11; x++) {
      for (let z = 33; z <= 41; z++) {
        for (let y = 1; y <= 6; y++) {
          sim.setBlock(x, y, z, y === 1 || x === 3 || x === 11 || z === 33 || z === 41 ? 'stone' : 'air');
        }
      }
    }
    sim.setBlock(7, 6, 37, 'water');
    for (let i = 0; i < WATER_TICK_INTERVAL * 2; i++) sim.tick(TICK_INTERVAL_MS);
    let pitFlowCount = 0;
    for (let x = 3; x <= 11; x++) {
      for (let z = 33; z <= 41; z++) {
        for (let y = 1; y <= 6; y++) {
          if (sim.getBlock(x, y, z) === 'water_flow') pitFlowCount++;
        }
      }
    }
    expect(pitFlowCount).toBeGreaterThan(0);
    expect(pitFlowCount).toBeLessThanOrEqual(FOUNTAIN_STRENGTH_BUDGETS[2]);

    // Cycle fountain strength 2 -> 3 -> 1 -> 2 and verify exact budget changes
    p.x = 7.5;
    p.y = 7;
    p.z = 37.5;
    sim.enqueueCommand(p.id, { type: 'interact', x: 7.5, y: 6, z: 37.5, targetType: 'block' });
    for (let i = 0; i < WATER_TICK_INTERVAL * 2; i++) sim.tick(TICK_INTERVAL_MS);
    expect(sim.fountainStrengths.get('7,6,37')).toBe(3);

    let count3 = 0;
    for (let x = 3; x <= 11; x++) {
      for (let z = 33; z <= 41; z++) {
        for (let y = 1; y <= 6; y++) {
          if (sim.getBlock(x, y, z) === 'water_flow') count3++;
        }
      }
    }
    expect(count3).toBeLessThanOrEqual(FOUNTAIN_STRENGTH_BUDGETS[3]);
    expect(count3).toBeGreaterThan(pitFlowCount);

    sim.enqueueCommand(p.id, { type: 'interact', x: 7.5, y: 6, z: 37.5, targetType: 'block' });
    for (let i = 0; i < WATER_TICK_INTERVAL * 2; i++) sim.tick(TICK_INTERVAL_MS);
    expect(sim.fountainStrengths.get('7,6,37')).toBe(1);

    let count1 = 0;
    for (let x = 3; x <= 11; x++) {
      for (let z = 33; z <= 41; z++) {
        for (let y = 1; y <= 6; y++) {
          if (sim.getBlock(x, y, z) === 'water_flow') count1++;
        }
      }
    }
    expect(count1).toBeLessThanOrEqual(FOUNTAIN_STRENGTH_BUDGETS[1]);

    // 4. Enforces MAX_WATER_SOURCES limit when placing
    let wx = 2;
    while (sim.countWaterSources() < MAX_WATER_SOURCES) {
      sim.setBlock(wx++, 12, 2, 'water');
    }
    p.x = 5.5;
    p.y = 12;
    p.z = 5.5;
    sim.setBlock(6, 12, 5, 'air');
    const limited = sim.canPlaceBlock(p.id, 6, 12, 5, 'water');
    expect(limited.ok).toBe(false);
    expect(limited.reason).toBe('water_source_limit');
  });

  it('supports simple 1-click wading and calm surface floating without diving mode', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');

    // Start on dry rim next to the starter canal
    const rim = sim.landmarks.wadingRim;
    const wt = sim.landmarks.wadingTarget;
    p.x = rim.x + 0.5;
    p.y = rim.y;
    p.z = rim.z + 0.5;
    p.onGround = true;

    // 1-Click moveTo wades smoothly into the shallow basin (never submerged)
    sim.enqueueCommand(p.id, { type: 'moveTo', x: wt.x + 0.5, y: wt.y, z: wt.z + 0.5 });
    for (let i = 0; i < 18; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.inWater).toBe(true);
    expect(p.submerged).toBe(false);
    expect(p.onGround).toBe(true);

    // 1-Click moveTo onto 1-block-higher dry shore steps effortlessly out onto land
    sim.enqueueCommand(p.id, { type: 'moveTo', x: rim.x + 0.5, y: rim.y, z: rim.z + 0.5 });
    for (let i = 0; i < 20; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.inWater).toBe(false);
    expect(p.submerged).toBe(false);
    expect(p.onGround).toBe(true);
    expect(p.y).toBe(6);

    // Deep 3-block pool fed by 1 Sprudelquelle: player floats calmly at top surface (never submerged)
    for (let x = 34; x <= 38; x++) {
      for (let z = 33; z <= 37; z++) {
        const isWall = x === 34 || x === 38 || z === 33 || z === 37;
        for (let y = 2; y <= 5; y++) {
          sim.setBlock(x, y, z, y === 2 || isWall ? 'stone' : 'air');
        }
        sim.setBlock(x, 6, z, 'air');
      }
    }
    sim.setBlock(36, 5, 35, 'water');
    for (let i = 0; i < WATER_TICK_INTERVAL; i++) sim.tick(TICK_INTERVAL_MS);
    p.x = 36.5;
    p.y = 3.5;
    p.z = 35.5;
    p.onGround = true;
    for (let i = 0; i < 20; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.inWater).toBe(true);
    expect(p.submerged).toBe(false);
    expect(p.y).toBeGreaterThanOrEqual(4.95);
  });

  it('allows full 3D balloon flight with spider-woven silk fan, fixed yaw, tethered spider, and safe landing', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    p.inventory.silk_balloon = 1;
    sim.enqueueCommand(p.id, { type: 'placeBalloon', x: p.x + 1, y: p.y, z: p.z, kind: 'silk' });
    const ev = sim.tick(TICK_INTERVAL_MS);
    const placed = ev.find((e) => e.type === 'balloonPlaced');
    expect(placed).toBeDefined();
    if (!placed || placed.type !== 'balloonPlaced') return;

    sim.enqueueCommand(p.id, {
      type: 'interact',
      x: p.x + 1,
      y: p.y + 1,
      z: p.z,
      targetType: 'balloon',
      targetId: placed.balloonId,
    });
    sim.tick(TICK_INTERVAL_MS);
    expect(p.ridingBalloonId).toBe(placed.balloonId);

    const startX = p.x;
    const startY = p.y;

    // Without silk_fan: vertical ascent WORKS, horizontal flight is BLOCKED
    sim.enqueueCommand(p.id, { type: 'move3d', dx: -1, dy: 1, dz: 0 });
    let blockedNoFan = false;
    for (let i = 0; i < 15; i++) {
      const evFly = sim.tick(TICK_INTERVAL_MS);
      if (evFly.some((e) => e.type === 'rejected' && e.reason === 'no_fan')) {
        blockedNoFan = true;
      }
    }
    expect(blockedNoFan).toBe(true);
    expect(p.y).toBeGreaterThan(startY + 1.0);
    expect(p.x).toBeCloseTo(startX, 3);

    // Dismount, feed the fan-weaving spider, wait for it to weave & deliver the Silk Fan, then remount!
    sim.enqueueCommand(p.id, { type: 'dismountBalloon' });
    const fanSp = Array.from(sim.worldSpiders.values()).find((s) => s.role === 'fan')!;
    const fanFlower = SPIDER_COLOR_FLOWER[fanSp.spiderColor!];
    p.inventory[fanFlower] = 1;
    p.x = fanSp.x;
    p.y = fanSp.y;
    p.z = fanSp.z;
    sim.enqueueCommand(p.id, { type: 'feedSpider', spiderId: fanSp.id, flower: fanFlower });
    tickLureComplete(sim);
    sim.enqueueCommand(p.id, { type: 'commandSpiderWork' });
    for (let i = 0; i < 160; i++) {
      sim.tick(100);
      if ((p.inventory.silk_fan ?? 0) >= 1) break;
    }
    expect(p.inventory.silk_fan).toBe(1);
    // Remount balloon for horizontal flight test
    const balloonObj = sim.balloons.get(placed.balloonId)!;
    p.x = balloonObj.x;
    p.y = startY + 1.5;
    p.z = balloonObj.z;
    p.ridingBalloonId = placed.balloonId;
    balloonObj.riderId = p.id;
    balloonObj.active = false;

    // Spider flies along tethered beneath the rider
    for (let i = 0; i < 20; i++) sim.tick(TICK_INTERVAL_MS);
    const spider = sim.personalSpiders.get(p.personalSpiderId!)!;
    expect(spider.tethered).toBe(true);
    expect(spider.y).toBeLessThan(p.y);

    // With silk_fan: horizontal flight works while keeping body orientation (yaw) fixed
    const flightYaw = p.yaw;
    sim.enqueueCommand(p.id, { type: 'move3d', dx: -1, dy: 0, dz: 0 });
    for (let i = 0; i < 15; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.x).toBeLessThan(startX - 1.5);
    expect(p.yaw).toBe(flightYaw);

    // Descend cleanly to land, auto-dismount, and untether spider
    sim.enqueueCommand(p.id, { type: 'move3d', dx: 0, dy: -1, dz: 0 });
    for (let i = 0; i < 60; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.ridingBalloonId).toBeNull();
    expect(p.onGround).toBe(true);
    expect(spider.tethered).toBe(false);
  });

  it('walks left/right curves and backpedals strictly relative to current figure orientation', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    p.yaw = 0; // facing +Z (+X is left when looking from behind)
    const startX = p.x;
    const startZ = p.z;

    // Left curve (A / turn = +1)
    sim.enqueueCommand(p.id, { type: 'moveDir', dx: 0, dz: 0, forward: 0.85, turn: 1 });
    for (let i = 0; i < 10; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.yaw).toBeGreaterThan(0.2);
    expect(p.x).toBeGreaterThan(startX);
    expect(p.z).toBeGreaterThan(startZ);

    // Right curve (D / turn = -1)
    const yawAfterLeft = p.yaw;
    sim.enqueueCommand(p.id, { type: 'moveDir', dx: 0, dz: 0, forward: 0.85, turn: -1 });
    for (let i = 0; i < 10; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.yaw).toBeLessThan(yawAfterLeft - 0.2);

    // Backpedal (S / forward = -1, turn = 0) along -facing while preserving yaw
    const yawBeforeBack = p.yaw;
    const xBeforeBack = p.x;
    const zBeforeBack = p.z;
    sim.enqueueCommand(p.id, { type: 'moveDir', dx: 0, dz: 0, forward: -1, turn: 0 });
    for (let i = 0; i < 10; i++) sim.tick(TICK_INTERVAL_MS);
    const dx = p.x - xBeforeBack;
    const dz = p.z - zBeforeBack;
    const dotForward = dx * Math.sin(yawBeforeBack) + dz * Math.cos(yawBeforeBack);
    expect(dotForward).toBeLessThan(-0.5);
    expect(p.yaw).toBe(yawBeforeBack);
  });

  it('supports pet spider stay/follow mode and petting without changing flower color', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    const sp0 = Array.from(sim.worldSpiders.values())[0];
    const f0 = SPIDER_COLOR_FLOWER[sp0.spiderColor!];
    p.x = sp0.x;
    p.y = sp0.y;
    p.z = sp0.z;
    p.inventory[f0] = 1;
    sim.enqueueCommand(p.id, { type: 'feedSpider', spiderId: sp0.id, flower: f0 });
    tickLureComplete(sim);
    const spider = sim.personalSpiders.get(p.personalSpiderId!)!;
    const startColor = spider.color;

    sim.enqueueCommand(p.id, { type: 'petSpider' });
    const petEv = sim.tick(TICK_INTERVAL_MS);
    expect(petEv.some((e) => e.type === 'spiderPetted')).toBe(true);
    expect(spider.color).toBe(startColor);

    const stayX = spider.x;
    sim.enqueueCommand(p.id, { type: 'setSpiderMode', mode: 'stay' });
    p.x += 4;
    for (let i = 0; i < 10; i++) sim.tick(TICK_INTERVAL_MS);
    expect(spider.x).toBe(stayX);
  });

  it('backpedals smoothly when preserveYaw is true without flipping player yaw', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    p.yaw = 0; // facing +Z
    const startZ = p.z;
    sim.enqueueCommand(p.id, { type: 'moveDir', dx: 0, dz: -1, preserveYaw: true });
    for (let i = 0; i < 10; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.z).toBeLessThan(startZ - 0.5);
    expect(p.yaw).toBe(0);
  });

  it('supports rich avatar customization and balloon collection', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    sim.enqueueCommand(p.id, {
      type: 'setLook',
      bodyColor: '#26a69a',
      accentColor: '#f8bbd0',
      skinColor: '#c68642',
      hatStyle: 'crown',
      faceStyle: 'glasses',
    });
    p.inventory.silk_balloon = 1;
    sim.enqueueCommand(p.id, { type: 'placeBalloon', x: p.x + 1, y: p.y, z: p.z, kind: 'silk' });
    const ev = sim.tick(TICK_INTERVAL_MS);
    expect(p.look.hatStyle).toBe('crown');
    expect(p.look.faceStyle).toBe('glasses');
    expect(p.look.skinColor).toBe('#c68642');

    const placed = ev.find((e) => e.type === 'balloonPlaced');
    expect(placed).toBeDefined();
    if (placed && placed.type === 'balloonPlaced') {
      sim.enqueueCommand(p.id, { type: 'collectBalloon', balloonId: placed.balloonId });
      sim.tick(TICK_INTERVAL_MS);
      expect(sim.balloons.size).toBe(0);
      expect(p.inventory.silk_balloon).toBe(1);
    }
  });

  it('slides smoothly along walls during diagonal movement', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(p.x);
    const sy = Math.floor(p.y);
    const sz = Math.floor(p.z);
    // Build a 2-block-tall wall along X at z = sz + 1
    for (let x = sx - 2; x <= sx + 3; x++) {
      sim.setBlock(x, sy, sz + 1, 'stone');
      sim.setBlock(x, sy + 1, sz + 1, 'stone');
    }
    const startX = p.x;
    sim.enqueueCommand(p.id, { type: 'moveDir', dx: 1, dz: 1 });
    for (let i = 0; i < 12; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.x).toBeGreaterThan(startX + 0.5);
  });

  it('generates walkable starter cave with solid stone roof above', () => {
    const sim = new WorldSimulation(42);
    const cv = sim.landmarks.cave;
    expect(sim.getBlock(cv.x, cv.y, cv.z)).toBe('air');
    expect(sim.getBlock(cv.x, cv.y + 1, cv.z)).toBe('air');
    expect(sim.getBlock(cv.x, cv.y + 2, cv.z)).toBe('stone');
    expect(sim.getBlock(cv.x, cv.y - 1, cv.z)).toBe('stone');
    expect(sim.getBlock(cv.entranceX, cv.y, cv.entranceZ)).toBe('air');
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
    expect(p.vy).toBeGreaterThan(9.5);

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

  it('mixes paint base + flower into 3 paint pots, paints blocks & balloons, persists colors, and clears on mine', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    p.inventory.paint_base = 1;
    p.inventory.flower_blue = 1;

    // Mix paint_base + flower_blue -> 3x paint_blue
    expect(sim.getAvailableRecipes(p.id)).toContain('paint_blue');
    sim.enqueueCommand(p.id, { type: 'craft', recipeId: 'paint_blue' });
    const evCraft = sim.tick(TICK_INTERVAL_MS);
    expect(evCraft.some((e) => e.type === 'crafted' && e.item === 'paint_blue' && e.count === 3)).toBe(true);
    expect(p.inventory.paint_blue).toBe(3);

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

  it('regrows picked flowers elsewhere, auto-feeds spiders via click, and climbs/rappels vertically without jumping', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');

    // 1. Flower regrowth: count red flowers before & after picking
    const countFlower = (f: string) => {
      let c = 0;
      for (let y = 0; y < 24; y++) {
        for (let z = 0; z < sim.worldWidthZ; z++) {
          for (let x = 0; x < sim.worldWidthX; x++) {
            if (sim.getBlock(x, y, z) === f) c++;
          }
        }
      }
      return c;
    };
    const redBefore = countFlower('flower_red');
    const rf = sim.landmarks.redFlower;
    expect(sim.getBlock(rf.x, rf.y, rf.z)).toBe('flower_red');
    p.x = rf.x + 0.5;
    p.y = rf.y;
    p.z = rf.z + 0.5;
    sim.enqueueCommand(p.id, { type: 'interact', x: rf.x + 0.5, y: rf.y, z: rf.z + 0.5, targetType: 'block' });
    sim.tick(TICK_INTERVAL_MS);
    expect(sim.getBlock(rf.x, rf.y, rf.z)).toBe('air');
    expect(countFlower('flower_red')).toBe(redBefore);

    // 2. Auto-feed wild spider by clicking it when matching flower is in inventory (not selected!)
    const wild = Array.from(sim.worldSpiders.values())[0];
    const needed = SPIDER_COLOR_FLOWER[wild.spiderColor!];
    p.inventory[needed] = 1;
    p.x = wild.x + 0.5;
    p.y = wild.y;
    p.z = wild.z;
    sim.enqueueCommand(p.id, {
      type: 'interact',
      x: wild.x,
      y: wild.y,
      z: wild.z,
      targetType: 'world_spider',
      targetId: wild.id,
    });
    const adoptEv = tickLureComplete(sim);
    expect(adoptEv.some((e) => e.type === 'spiderAdopted' && e.flowerColor === wild.spiderColor)).toBe(true);
    expect(sim.getPersonalSpiderCount(p.id)).toBe(1);

    // 3. Spider climbs straight UP a 3-block vertical wall (never jumps/teleports), oriented flat against the wall
    const pet = sim.personalSpiders.get(p.personalSpiderId!)!;
    const cx0 = Math.floor(sim.spawnPoint.x) - 2;
    const cz0 = Math.floor(sim.spawnPoint.z);
    pet.x = cx0 + 0.5;
    pet.y = 6;
    pet.z = cz0 + 0.5;
    pet.locomotion = 'walk';
    for (let y = 6; y <= 8; y++) {
      sim.setBlock(cx0 + 1, y, cz0, 'stone');
      sim.setBlock(cx0 + 2, y, cz0, 'stone');
    }
    p.x = cx0 + 2.5;
    p.y = 9;
    p.z = cz0 + 0.5;
    pet.mode = 'follow';
    let sawClimb = false;
    let climbYaw = 0;
    for (let i = 0; i < 40; i++) {
      sim.tick(100);
      if ((pet.locomotion as string) === 'climb_up') {
        sawClimb = true;
        climbYaw = pet.yaw ?? 0;
      }
      if (pet.y >= 8.99) break;
    }
    expect(sawClimb).toBe(true);
    expect(climbYaw).toBeCloseTo(Math.PI / 2, 2);
    expect(pet.y).toBeCloseTo(9, 1);

    // 4. Spider rappels straight DOWN on a silk thread over a drop
    p.x = cx0 - 1.5;
    p.y = 6;
    p.z = cz0 + 0.5;
    p.yaw = 0;
    let sawRappel = false;
    let sawAnchor = false;
    for (let i = 0; i < 50; i++) {
      sim.tick(100);
      if ((pet.locomotion as string) === 'rappel_down') {
        sawRappel = true;
        if (pet.rappelAnchor) sawAnchor = true;
      }
      if (pet.y <= 6.05 && sawRappel) break;
    }
    expect(sawRappel).toBe(true);
    expect(sawAnchor).toBe(true);
    expect(pet.y).toBeCloseTo(6, 1);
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

    sim.enqueueCommand(p.id, { type: 'moveTo', x: dx + 1.5, y: dy, z: dz + 0.5 });
    for (let i = 0; i < 12; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.x).toBeLessThan(dx);

    // One click on either half opens BOTH halves together!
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

    // Player walks freely through the open door
    sim.enqueueCommand(p.id, { type: 'moveTo', x: dx + 1.5, y: dy, z: dz + 0.5 });
    for (let i = 0; i < 20; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.x).toBeGreaterThan(dx + 0.5);

    // Mining one half removes BOTH halves and drops 1x wood_door
    sim.enqueueCommand(p.id, { type: 'mineBlock', x: dx, y: dy + 1, z: dz });
    sim.tick(TICK_INTERVAL_MS);
    expect(sim.getBlock(dx, dy, dz)).toBe('air');
    expect(sim.getBlock(dx, dy + 1, dz)).toBe('air');
    expect(p.inventory.wood_door).toBe(1);
  });

  it('aligns doors, windows, ladders, and smart stairs at placement time and keeps rotation frozen', () => {
    const sim = new WorldSimulation(42, { walkableClouds: false });
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(sim.spawnPoint.x);
    const sy = Math.floor(sim.spawnPoint.y);
    const sz = Math.floor(sim.spawnPoint.z);
    p.x = sx + 0.5;
    p.y = sy;
    p.z = sz + 0.5;
    p.inventory.wood_window = 2;
    p.inventory.ladder = 2;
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

    // 2. Ladder attaches to solid wall at +X (rot 1) and stays frozen if wall is mined later
    sim.setBlock(sx, sy, sz - 1, 'air');
    sim.setBlock(sx - 1, sy, sz - 1, 'air');
    sim.setBlock(sx + 1, sy, sz - 1, 'stone');
    sim.enqueueCommand(p.id, { type: 'placeBlock', x: sx, y: sy, z: sz - 1, item: 'ladder' });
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

  it('crafts a boomerang that flies in a returning arc, pops balloons safely, and is never consumed', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    p.inventory.wood = 2;

    sim.enqueueCommand(p.id, { type: 'craft', recipeId: 'boomerang' });
    sim.tick(TICK_INTERVAL_MS);
    expect(p.inventory.boomerang).toBe(1);

    // Place a balloon directly ahead and have a second player ride it
    const p2 = sim.connectPlayer('p2');
    p2.inventory.silk_balloon = 1;
    const bx = p.x;
    const by = p.y;
    const bz = p.z + 5;
    sim.enqueueCommand(p2.id, { type: 'placeBalloon', x: bx, y: by, z: bz, kind: 'silk' });
    const placedEv = sim.tick(TICK_INTERVAL_MS);
    const placed = placedEv.find((e) => e.type === 'balloonPlaced');
    expect(placed).toBeDefined();
    if (!placed || placed.type !== 'balloonPlaced') return;
    const balloon = sim.balloons.get(placed.balloonId)!;
    balloon.x = bx;
    balloon.y = p.y + 0.85;
    balloon.z = bz;
    balloon.riderId = p2.id;
    p2.ridingBalloonId = placed.balloonId;

    // Throw boomerang toward the balloon
    sim.enqueueCommand(p.id, { type: 'throwBoomerang', dirX: 0, dirY: 0, dirZ: 1 });
    let threw = false;
    let popped = false;
    let maxZ = p.z;
    for (let i = 0; i < 40; i++) {
      const evs = sim.tick(TICK_INTERVAL_MS);
      if (evs.some((e) => e.type === 'boomerangThrown')) threw = true;
      if (evs.some((e) => e.type === 'balloonPopped' && e.balloonId === placed.balloonId)) popped = true;
      for (const bm of sim.boomerangs.values()) {
        if (bm.z > maxZ) maxZ = bm.z;
      }
    }
    expect(threw).toBe(true);
    expect(maxZ).toBeGreaterThan(p.z + 4);
    expect(popped).toBe(true);
    expect(sim.balloons.has(placed.balloonId)).toBe(false);
    expect(p2.ridingBalloonId).toBeNull();
    expect(sim.boomerangs.size).toBe(0);
    expect(p.inventory.boomerang).toBe(1);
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

  it('supports default 7x7 worlds, custom sizes, seed variation, and optional walkable clouds', () => {
    const def = new WorldSimulation(101);
    expect(def.worldChunksX).toBe(7);
    expect(def.worldChunksZ).toBe(7);
    expect(def.chunks.size).toBe(49);
    expect(def.worldWidthX).toBe(112);

    const countClouds = (s: WorldSimulation) => {
      let c = 0;
      for (let y = 14; y < 24; y++) {
        for (let z = 0; z < s.worldWidthZ; z++) {
          for (let x = 0; x < s.worldWidthX; x++) {
            if (s.getBlock(x, y, z) === 'cloud') c++;
          }
        }
      }
      return c;
    };
    expect(countClouds(def)).toBeGreaterThan(20);

    const smallNoClouds = new WorldSimulation(202, { sizeChunks: 3, walkableClouds: false });
    expect(smallNoClouds.worldChunksX).toBe(3);
    expect(smallNoClouds.chunks.size).toBe(9);
    expect(countClouds(smallNoClouds)).toBe(0);

    // Save/load preserves custom world size cleanly
    const reloaded = new WorldSimulation(1, { sizeChunks: 5 });
    reloaded.loadSave(smallNoClouds.exportSave());
    expect(reloaded.worldChunksX).toBe(3);
    expect(reloaded.chunks.size).toBe(9);

    // Different seeds produce varied landmark layouts
    const sA = new WorldSimulation(111111, { sizeChunks: 5 });
    const sB = new WorldSimulation(999999, { sizeChunks: 5 });
    const diff =
      sA.landmarks.fountain.x !== sB.landmarks.fountain.x ||
      sA.landmarks.fountain.z !== sB.landmarks.fountain.z ||
      sA.landmarks.cave.x !== sB.landmarks.cave.x;
    expect(diff).toBe(true);
  });

  it('prevents spiders from climbing clouds or floating leaves, allows climbing trunks into canopies and moving freely on clouds', () => {
    const sim = new WorldSimulation(42, { sizeChunks: 5, walkableClouds: false });
    const p = sim.connectPlayer('p1');
    const wild = Array.from(sim.worldSpiders.values())[0];
    const needed = SPIDER_COLOR_FLOWER[wild.spiderColor!];
    p.inventory[needed] = 1;
    p.x = wild.x;
    p.y = wild.y;
    p.z = wild.z;
    sim.enqueueCommand(p.id, { type: 'feedSpider', spiderId: wild.id, flower: needed });
    tickLureComplete(sim);
    const pet = sim.personalSpiders.get(p.personalSpiderId!)!;
    pet.mode = 'follow';
    pet.locomotion = 'walk';
    pet.rappelAnchor = null;

    const sx = Math.floor(sim.spawnPoint.x);
    const sz = Math.floor(sim.spawnPoint.z);

    // 1. Spider on ground walking directly beneath a floating cloud stays on the ground (y=6)
    sim.setBlock(sx + 1, 15, sz, 'cloud');
    sim.setBlock(sx + 2, 15, sz, 'cloud');
    pet.x = sx + 0.5;
    pet.y = 6;
    pet.z = sz + 0.5;
    p.x = sx + 2.5;
    p.y = 6;
    p.z = sz + 0.5;
    for (let i = 0; i < 20; i++) sim.tick(100);
    expect(pet.y).toBe(6);

    // 2. Spider on ground cannot climb onto an adjacent ground-level cloud block
    sim.setBlock(sx + 1, 6, sz + 4, 'cloud');
    pet.x = sx + 0.5;
    pet.y = 6;
    pet.z = sz + 4.5;
    pet.locomotion = 'walk';
    p.x = sx + 2.5;
    p.y = 6;
    p.z = sz + 4.5;
    for (let i = 0; i < 15; i++) sim.tick(100);
    expect(pet.y).toBe(6);
    expect(pet.x).toBeLessThan(sx + 1.0);

    // 3. Once ON a cloud, spider walks freely across flat and +1 puffy cloud blocks, and rappels off the edge
    const cx = sx - 6;
    const cz = sz + 6;
    for (let dz = -1; dz <= 1; dz++) {
      sim.setBlock(cx, 15, cz + dz, 'cloud');
      sim.setBlock(cx + 1, 15, cz + dz, 'cloud');
      sim.setBlock(cx + 2, 15, cz + dz, 'cloud');
      sim.setBlock(cx + 3, 15, cz + dz, 'cloud');
    }
    sim.setBlock(cx + 2, 16, cz, 'cloud');
    sim.setBlock(cx + 3, 16, cz, 'cloud');
    pet.x = cx + 0.5;
    pet.y = 16;
    pet.z = cz + 0.5;
    pet.locomotion = 'walk';
    p.x = cx + 3.5;
    p.y = 17;
    p.z = cz + 0.5;
    p.yaw = Math.PI / 2;
    for (let i = 0; i < 20; i++) sim.tick(100);
    expect(pet.x).toBeGreaterThan(cx + 2.0);
    expect(pet.y).toBe(17);

    // Stepping off cloud edge rappels straight down on a silk thread
    p.x = cx + 6.5;
    p.y = 6;
    p.z = cz + 0.5;
    let sawCloudRappel = false;
    for (let i = 0; i < 40; i++) {
      sim.tick(100);
      if ((pet.locomotion as string) === 'rappel_down') sawCloudRappel = true;
    }
    expect(sawCloudRappel).toBe(true);

    // 4. Spider on ground CANNOT climb directly into floating leaves, CAN climb a wood trunk into leaves, and moves freely in canopy
    const lx = sx - 10;
    const lz = sz - 6;
    for (let dx = 0; dx <= 3; dx++) {
      for (let y = 6; y <= 10; y++) sim.setBlock(lx + dx, y, lz, 'air');
    }
    sim.setBlock(lx + 1, 8, lz, 'leaves');
    pet.x = lx + 0.5;
    pet.y = 6;
    pet.z = lz + 0.5;
    pet.locomotion = 'walk';
    p.x = lx + 1.5;
    p.y = 9;
    p.z = lz + 0.5;
    for (let i = 0; i < 15; i++) sim.tick(100);
    expect(pet.y).toBe(6);

    // Add real wood trunk at lx+1 (y=6..8) leading into leaves crown at lx+2 (y=9) and lx+3 (y=9)
    sim.setBlock(lx + 1, 6, lz, 'wood');
    sim.setBlock(lx + 1, 7, lz, 'wood');
    sim.setBlock(lx + 1, 8, lz, 'wood');
    sim.setBlock(lx + 2, 9, lz, 'leaves');
    sim.setBlock(lx + 3, 9, lz, 'leaves');
    pet.x = lx + 0.5;
    pet.y = 6;
    pet.z = lz + 0.5;
    pet.locomotion = 'walk';
    p.x = lx + 3.5;
    p.y = 9;
    p.z = lz + 0.5;
    for (let i = 0; i < 50; i++) sim.tick(100);
    expect(pet.y).toBe(9);
    expect(pet.x).toBeGreaterThan(lx + 1.8);
  });

  it('moves player toward out-of-range targets instead of rejecting mineBlock, collectBalloon, or interact', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(p.x);
    const sy = Math.floor(p.y);
    const sz = Math.floor(p.z);

    // Build a flat runway so player can advance smoothly toward distant targets
    for (let dx = 0; dx <= 12; dx++) {
      sim.setBlock(sx + dx, sy - 1, sz, 'grass');
      for (let dy = 0; dy <= 3; dy++) {
        sim.setBlock(sx + dx, sy + dy, sz, 'air');
      }
    }

    // 1. Out-of-range mineBlock moves player toward block without rejecting or breaking it
    const bx = sx + 9;
    const by = sy;
    const bz = sz;
    sim.setBlock(bx, by, bz, 'stone');
    sim.enqueueCommand(p.id, { type: 'mineBlock', x: bx, y: by, z: bz });
    const mineEv = sim.tick(TICK_INTERVAL_MS);
    expect(mineEv.some((e) => e.type === 'rejected')).toBe(false);
    expect(sim.getBlock(bx, by, bz)).toBe('stone');
    expect(p.moveTarget).not.toBeNull();
    expect(p.moveTarget!.x).toBeCloseTo(bx + 0.5, 2);
    const xAfterMineStart = p.x;
    for (let i = 0; i < 8; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.x).toBeGreaterThan(xAfterMineStart + 0.5);

    // 2. Out-of-range collectBalloon moves player toward balloon without rejecting
    p.x = sx + 0.5;
    p.y = sy;
    p.z = sz + 0.5;
    p.moveTarget = null;
    p.inventory.silk_balloon = 1;
    sim.enqueueCommand(p.id, { type: 'placeBalloon', x: sx + 1.5, y: sy, z: sz + 0.5, kind: 'silk' });
    const placeEv = sim.tick(TICK_INTERVAL_MS);
    const placed = placeEv.find((e) => e.type === 'balloonPlaced') as { balloonId: string };
    const balloon = sim.balloons.get(placed.balloonId)!;
    balloon.x = sx + 10.5;
    balloon.anchorX = sx + 10.5;
    balloon.anchorY = sy;
    balloon.z = sz + 0.5;
    balloon.anchorZ = sz + 0.5;
    sim.enqueueCommand(p.id, { type: 'collectBalloon', balloonId: balloon.id });
    const colEv = sim.tick(TICK_INTERVAL_MS);
    expect(colEv.some((e) => e.type === 'rejected')).toBe(false);
    expect(sim.balloons.has(balloon.id)).toBe(true);
    expect(p.moveTarget).not.toBeNull();
    expect(p.moveTarget!.x).toBeCloseTo(balloon.x, 2);

    // 3. Out-of-range interact moves player toward target without rejecting
    p.moveTarget = null;
    sim.enqueueCommand(p.id, {
      type: 'interact',
      x: sx + 11.5,
      y: sy,
      z: sz + 0.5,
      targetType: 'block',
    });
    const intEv = sim.tick(TICK_INTERVAL_MS);
    expect(intEv.some((e) => e.type === 'rejected')).toBe(false);
    expect(p.moveTarget).not.toBeNull();
    expect(p.moveTarget!.x).toBeCloseTo(sx + 11.5, 2);
  });

  it('shows wanted-flower thought bubble reaction on in-range and out-of-range wild spider interaction without matching flower', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    const ws = Array.from(sim.worldSpiders.values())[0];
    const wantedColor = ws.spiderColor!;
    const neededFlower = SPIDER_COLOR_FLOWER[wantedColor];
    p.inventory[neededFlower] = 0;

    // 1. In-range interact without matching flower turns spider toward player, pauses wandering, and emits spiderWantedFlower
    ws.wanderTarget = { x: ws.x + 2, z: ws.z + 2 };
    ws.wanderPauseMs = 0;
    ws.yaw = 0;
    p.x = ws.x + 2.0;
    p.y = ws.y;
    p.z = ws.z;
    sim.enqueueCommand(p.id, {
      type: 'interact',
      x: ws.x,
      y: ws.y,
      z: ws.z,
      targetType: 'world_spider',
      targetId: ws.id,
    });
    const nearEv = sim.tick(TICK_INTERVAL_MS);
    expect(
      nearEv.some(
        (e) => e.type === 'spiderWantedFlower' && e.spiderId === ws.id && e.color === wantedColor
      )
    ).toBe(true);
    expect(ws.wanderTarget).toBeNull();
    expect(ws.wanderPauseMs).toBeGreaterThanOrEqual(2000);
    expect(ws.yaw).toBeCloseTo(Math.PI / 2, 2);

    // 2. Out-of-range interact without matching flower BOTH moves player toward spider AND emits spiderWantedFlower
    p.x = ws.x + 12.0;
    p.y = ws.y;
    p.z = ws.z;
    p.moveTarget = null;
    sim.enqueueCommand(p.id, {
      type: 'interact',
      x: ws.x,
      y: ws.y,
      z: ws.z,
      targetType: 'world_spider',
      targetId: ws.id,
    });
    const farEv = sim.tick(TICK_INTERVAL_MS);
    expect(p.moveTarget).not.toBeNull();
    expect(p.moveTarget!.x).toBeCloseTo(ws.x, 2);
    expect(
      farEv.some(
        (e) => e.type === 'spiderWantedFlower' && e.spiderId === ws.id && e.color === wantedColor
      )
    ).toBe(true);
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

    // Explicit jump trick selection fires cleanly at apex & exit steering works
    sim.enqueueCommand(p1.id, { type: 'performAirTrick', trick: 'star' });
    let trickEv = [];
    for (let i = 0; i < 18; i++) {
      trickEv.push(...sim.tick(TICK_INTERVAL_MS));
      if (trickEv.some((e) => e.type === 'trickPerformed')) break;
    }
    expect(trickEv.some((e) => e.type === 'trickPerformed' && e.trick === 'star')).toBe(true);
    expect(p1.airTrick).toBe('star');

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

  it('supports kneeling lure stages, autonomous flower-vase bouquet gift, hardhat woodcutter replanting, and looped tasks', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    const woodSp = Array.from(sim.worldSpiders.values()).find((s) => s.role === 'woodcutter')!;
    expect(woodSp).toBeDefined();
    expect(woodSp.hat).toBe('hardhat');

    // 1. Kneeling lure sequence progresses approach -> sniff -> eat -> joy -> adopted
    const flower = SPIDER_COLOR_FLOWER[woodSp.spiderColor!];
    p.x = woodSp.x + 1.4;
    p.y = woodSp.y;
    p.z = woodSp.z;
    p.inventory[flower] = 1;
    sim.enqueueCommand(p.id, { type: 'feedSpider', spiderId: woodSp.id, flower });
    sim.tick(100);
    expect(p.lure?.stage).toBe('approach');
    for (let i = 0; i < 10; i++) sim.tick(100);
    expect(p.lure?.stage).toBe('sniff');
    for (let i = 0; i < 6; i++) sim.tick(100);
    expect(p.lure?.stage).toBe('eat');
    for (let i = 0; i < 4; i++) sim.tick(100);
    expect(p.lure?.stage).toBe('joy');
    for (let i = 0; i < 5; i++) sim.tick(100);
    expect(p.lure).toBeNull();
    expect(sim.getPersonalSpiderCount(p.id)).toBe(1);

    // 2. Hardhat woodcutter spider chops a tree trunk piece by piece and replants a sapling!
    const pet = sim.personalSpiders.get(p.personalSpiderId!)!;
    const tx = Math.floor(p.x) + 3;
    const tz = Math.floor(p.z);
    const gy = sim.findSurfaceY(tx, tz);
    sim.setBlock(tx, gy - 1, tz, 'grass');
    sim.setBlock(tx, gy, tz, 'tree_trunk');
    sim.setBlock(tx, gy + 1, tz, 'tree_trunk');
    sim.setBlock(tx, gy + 2, tz, 'tree_trunk');
    sim.setBlock(tx, gy + 3, tz, 'leaves');
    // Nearby player-placed wood block must NOT be targeted by woodcutter
    sim.setBlock(tx - 1, gy, tz, 'wood');
    pet.x = tx - 1.5;
    pet.y = gy;
    pet.z = tz + 0.5;
    sim.enqueueCommand(p.id, { type: 'commandSpiderWork', loop: true });
    let sawPause = false;
    let sawPlant = false;
    let sawSaplingEvent = false;
    let sawWoodDelivery = false;
    for (let i = 0; i < 140; i++) {
      const ev = sim.tick(100);
      if (pet.plantingPhase === 'pause') sawPause = true;
      if (pet.plantingPhase === 'plant') sawPlant = true;
      if (ev.some((e) => e.type === 'spiderPlantedSapling')) sawSaplingEvent = true;
      if (ev.some((e) => e.type === 'spiderWorkDone' && e.item === 'wood')) {
        sawWoodDelivery = true;
        break;
      }
    }
    expect(sawPause).toBe(true);
    expect(sawPlant).toBe(true);
    expect(sawSaplingEvent).toBe(true);
    expect(sawWoodDelivery).toBe(true);
    expect(sim.getBlock(tx, gy, tz)).toBe('sapling');
    expect(sim.getBlock(tx - 1, gy, tz)).toBe('wood');
    expect(p.inventory.wood).toBeGreaterThanOrEqual(3);

    // 3. Looped task automatically restarts after SPIDER_LOOP_COOLDOWN_MS
    expect(pet.loopWork).toBe(true);
    for (let i = 0; i < Math.ceil((SPIDER_LOOP_COOLDOWN_MS + 500) / 100); i++) sim.tick(100);
    expect(['briefing', 'going_to_work', 'working']).toContain(pet.workState);

    // Disable loop and verify autonomous 4-flower bouquet vase gift after petting + idle delay
    sim.enqueueCommand(p.id, { type: 'setSpiderLoop', loop: false });
    pet.workState = 'idle';
    pet.workTarget = null;
    pet.idleSinceMs = -BOUQUET_IDLE_DELAY_MS;
    sim.enqueueCommand(p.id, { type: 'petSpider' });
    sim.tick(100);
    expect(pet.workState).toBe('bouquet_gathering');

    // Place & mine flower_vase -> splits cleanly into 1 of each of the 4 flowers!
    const vx = Math.floor(p.x) + 1;
    const vy = Math.floor(p.y);
    const vz = Math.floor(p.z);
    sim.setBlock(vx, vy, vz, 'flower_vase');
    p.inventory.flower_red = 0;
    p.inventory.flower_yellow = 0;
    p.inventory.flower_blue = 0;
    p.inventory.flower_purple = 0;
    sim.enqueueCommand(p.id, { type: 'mineBlock', x: vx, y: vy, z: vz });
    sim.tick(TICK_INTERVAL_MS);
    expect(p.inventory.flower_red).toBe(1);
    expect(p.inventory.flower_yellow).toBe(1);
    expect(p.inventory.flower_blue).toBe(1);
    expect(p.inventory.flower_purple).toBe(1);
  });

  it('drifts untouched clouds across the sky, freezes when built on or stood on, resumes on leave, and fades at world edge', () => {
    const sim = new WorldSimulation(42, { sizeChunks: 3, walkableClouds: true });
    // Clear existing clouds so we can test deterministically
    for (let y = 12; y < 24; y++) {
      for (let z = 0; z < sim.worldWidthZ; z++) {
        for (let x = 0; x < sim.worldWidthX; x++) {
          if (sim.getBlock(x, y, z) === 'cloud') sim.setBlock(x, y, z, 'air');
        }
      }
    }
    const p = sim.connectPlayer('p1');
    p.x = 5.5;
    p.y = 6;
    p.z = 5.5;

    // 1. Free cloud drifts +1 X after CLOUD_DRIFT_INTERVAL_MS
    sim.setBlock(10, 16, 10, 'cloud');
    sim.setBlock(11, 16, 10, 'cloud');
    sim.tick(CLOUD_DRIFT_INTERVAL_MS + 50);
    expect(sim.getBlock(10, 16, 10)).toBe('air');
    expect(sim.getBlock(11, 16, 10)).toBe('cloud');
    expect(sim.getBlock(12, 16, 10)).toBe('cloud');

    // 2. Standing on a cloud freezes it; stepping off resumes drifting
    p.x = 11.5;
    p.y = 17;
    p.z = 10.5;
    sim.tick(CLOUD_DRIFT_INTERVAL_MS + 50);
    expect(sim.getBlock(11, 16, 10)).toBe('cloud');
    expect(sim.getBlock(13, 16, 10)).toBe('air');

    p.x = 5.5;
    p.y = 6;
    sim.tick(CLOUD_DRIFT_INTERVAL_MS + 50);
    expect(sim.getBlock(12, 16, 10)).toBe('cloud');
    expect(sim.getBlock(13, 16, 10)).toBe('cloud');

    // 3. Building a block on a cloud anchors it permanently
    sim.setBlock(12, 17, 10, 'wood_wall');
    sim.tick(CLOUD_DRIFT_INTERVAL_MS + 50);
    expect(sim.getBlock(12, 16, 10)).toBe('cloud');
    expect(sim.getBlock(14, 16, 10)).toBe('air');

    // 4. Cloud pushed to world edge dissolves cleanly into air
    const edgeX = sim.worldWidthX - 2;
    sim.setBlock(edgeX, 16, 20, 'cloud');
    sim.tick(CLOUD_DRIFT_INTERVAL_MS + 50);
    expect(sim.getBlock(edgeX, 16, 20)).toBe('air');
  });

  it('enables nightMode by default and keeps daytime pets forever when explicitly disabled', () => {
    const defaultSim = new WorldSimulation(42, { sizeChunks: 3 });
    expect(defaultSim.nightMode).toBe(true);
    expect(defaultSim.glowCocoon).not.toBeNull();

    const sim = new WorldSimulation(42, { sizeChunks: 3, nightMode: false });
    expect(sim.nightMode).toBe(false);
    expect(sim.glowCocoon).toBeNull();
    expect(sim.nightBalloon).toBeNull();
    expect(Array.from(sim.worldSpiders.values()).some((s) => s.spiderColor === 'glow')).toBe(false);

    const p = sim.connectPlayer('p1');
    const wild = Array.from(sim.worldSpiders.values())[0];
    const needed = SPIDER_COLOR_FLOWER[wild.spiderColor!];
    p.inventory[needed] = 1;
    p.x = wild.x + 0.5;
    p.y = wild.y;
    p.z = wild.z;
    sim.enqueueCommand(p.id, { type: 'feedSpider', spiderId: wild.id, flower: needed });
    tickLureComplete(sim);
    expect(sim.getPersonalSpiderCount(p.id)).toBe(1);

    // Even after a full cycle duration, nightMode=false keeps the world in daytime with the pet intact
    sim.tick(DAY_NIGHT_CYCLE_MS);
    expect(sim.nightBalloon).toBeNull();
    expect(sim.getPersonalSpiderCount(p.id)).toBe(1);
    expect(sim.glowCocoon).toBeNull();
  });

  it('runs optional night mode cycle, cocoon drop, 18x sleep fast-forward, glow light expiry, and grumpy popped balloon', () => {
    const sim = new WorldSimulation(42, { sizeChunks: 3, nightMode: true });
    expect(sim.nightMode).toBe(true);
    expect(sim.glowCocoon).not.toBeNull();
    expect(sim.glowCocoon!.active).toBe(true);

    // 1. Chopping the tree leaf supporting the daytime glow cocoon makes it fall smoothly (no instant teleport!)
    const cocoon = sim.glowCocoon!;
    if (!cocoon.onGround) {
      const startY = cocoon.y;
      sim.setBlock(Math.floor(cocoon.x), Math.floor(cocoon.y + 0.25), Math.floor(cocoon.z), 'air');
      sim.tick(TICK_INTERVAL_MS);
      expect(cocoon.falling).toBe(true);
      expect(cocoon.onGround).toBe(false);
      for (let i = 0; i < 30; i++) {
        sim.tick(TICK_INTERVAL_MS);
        if (cocoon.onGround) break;
      }
      expect(cocoon.falling).toBe(false);
      expect(cocoon.onGround).toBe(true);
      expect(cocoon.y).toBeLessThan(startY);
    }

    // 2. Adopt a daytime pet spider before dusk
    const p = sim.connectPlayer('p1');
    const daySpider = Array.from(sim.worldSpiders.values()).find((s) => !s.nocturnal)!;
    const needed = SPIDER_COLOR_FLOWER[daySpider.spiderColor!];
    p.inventory[needed] = 1;
    p.x = daySpider.x + 0.5;
    p.y = daySpider.y;
    p.z = daySpider.z;
    sim.enqueueCommand(p.id, { type: 'feedSpider', spiderId: daySpider.id, flower: needed });
    tickLureComplete(sim);
    expect(sim.getPersonalSpiderCount(p.id)).toBe(1);

    // 3. Cross Dusk threshold -> releases daytime pet, wakes glow spider, starts knitting nightBalloon
    sim.dayTime = DAY_PHASE_DUSK_START - 0.002;
    sim.tick(Math.ceil(DAY_NIGHT_CYCLE_MS * 0.005));
    expect(sim.getPersonalSpiderCount(p.id)).toBe(0);
    expect(sim.glowCocoon!.active).toBe(false);
    expect(Array.from(sim.worldSpiders.values()).some((s) => s.spiderColor === 'glow')).toBe(true);
    expect(sim.nightBalloon).not.toBeNull();
    expect(sim.nightBalloon!.phase).toBe('knitting');

    // 4. All connected players sleeping accelerates dusk/night by 18x!
    const beforeSleepTime = sim.dayTime;
    p.sleeping = true;
    const sleepStepMs = 1000;
    sim.tick(sleepStepMs);
    const deltaSleep = sim.dayTime - beforeSleepTime;
    const expectedNormal = sleepStepMs / DAY_NIGHT_CYCLE_MS;
    expect(deltaSleep).toBeGreaterThan(expectedNormal * 15);

    // 5. Glow mushroom temporary flashlight expires after 25s; firefly_lamp glows at night/in tunnels and tucks away in daylight
    p.sleeping = false;
    const mx = Math.floor(p.x) + 1;
    const my = Math.floor(p.y);
    const mz = Math.floor(p.z);
    sim.setBlock(mx, my, mz, 'glow_mushroom');
    sim.enqueueCommand(p.id, { type: 'mineBlock', x: mx, y: my, z: mz });
    sim.tick(TICK_INTERVAL_MS);
    expect(p.hasGlowLight).toBe(true);
    sim.tick(GLOW_MUSHROOM_DURATION_MS + 500);
    expect(p.inventory.glow_mushroom ?? 0).toBe(0);
    expect(p.hasGlowLight).toBe(false);
    p.inventory.firefly_lamp = 1;
    const savedDayTime = sim.dayTime;
    sim.dayTime = 0.2; // bright daylight outdoors
    sim.tick(TICK_INTERVAL_MS);
    expect(p.hasGlowLight).toBe(false);
    sim.setBlock(Math.floor(p.x), Math.floor(p.y) + 2, Math.floor(p.z), 'stone'); // inside tunnel/roof
    sim.tick(TICK_INTERVAL_MS);
    expect(p.hasGlowLight).toBe(true);
    sim.setBlock(Math.floor(p.x), Math.floor(p.y) + 2, Math.floor(p.z), 'air');
    sim.dayTime = savedDayTime; // back at night outdoors
    sim.tick(TICK_INTERVAL_MS);
    expect(p.hasGlowLight).toBe(true);

    // 6. Boomerang popping nightBalloon sets grumpyUntilDay > dayCount and emits spiderGrumpy on click
    const nb = sim.nightBalloon!;
    const victimId = nb.spiderIds[0];
    p.inventory.boomerang = 1;
    p.x = nb.x;
    p.y = nb.y - 0.85;
    p.z = nb.z - 2.0;
    sim.enqueueCommand(p.id, { type: 'throwBoomerang', dirX: 0, dirY: 0, dirZ: 1 });
    let popped = false;
    for (let i = 0; i < 20; i++) {
      const evs = sim.tick(100);
      if (evs.some((e) => e.type === 'balloonPopped')) popped = true;
    }
    expect(popped).toBe(true);
    expect(sim.nightBalloon).toBeNull();
    const victim = sim.worldSpiders.get(victimId)!;
    expect((victim.grumpyUntilDay ?? 0) > sim.dayCount).toBe(true);
    p.x = victim.x + 0.5;
    p.y = victim.y;
    p.z = victim.z;
    sim.enqueueCommand(p.id, {
      type: 'interact',
      x: victim.x,
      y: victim.y,
      z: victim.z,
      targetType: 'world_spider',
      targetId: victim.id,
    });
    const grumpyEvs = sim.tick(TICK_INTERVAL_MS);
    expect(grumpyEvs.some((e) => e.type === 'spiderGrumpy' && e.spiderId === victim.id)).toBe(true);

    // 7. Advance into Dawn -> increments dayCount, sends glow spider back to cocoon, wakes player
    const prevDay = sim.dayCount;
    sim.dayTime = DAY_PHASE_DAWN_START - 0.002;
    sim.tick(Math.ceil(DAY_NIGHT_CYCLE_MS * 0.005));
    expect(sim.dayCount).toBe(prevDay + 1);
    expect(sim.glowCocoon!.active).toBe(true);
    expect(p.sleeping).toBe(false);
  });

  it('supports host-controlled bedtime mode across 2 dusks with safe-exit freeze and reset', () => {
    const sim = new WorldSimulation(42, { sizeChunks: 3, nightMode: false });
    const p1 = sim.connectPlayer('p1');
    const p2 = sim.connectPlayer('p2');

    // Arming bedtime mode (2 dusks) auto-enables Night Mode
    sim.enqueueCommand(p1.id, { type: 'setBedtimeMode', dusks: 2 });
    sim.tick(TICK_INTERVAL_MS);
    expect(sim.nightMode).toBe(true);
    expect(sim.bedtime).toEqual({ dusksRemaining: 2, triggered: false });

    // First dusk decrements remaining dusks to 1 (not yet triggered)
    sim.dayTime = DAY_PHASE_DUSK_START - 0.002;
    const ev1 = sim.tick(Math.ceil(DAY_NIGHT_CYCLE_MS * 0.005));
    expect(ev1.some((e) => e.type === 'bedtimeReached')).toBe(false);
    expect(sim.bedtime).toEqual({ dusksRemaining: 1, triggered: false });

    // Second dusk triggers bedtime safe-exit for ALL players
    sim.dayTime = DAY_PHASE_DUSK_START - 0.002;
    const ev2 = sim.tick(Math.ceil(DAY_NIGHT_CYCLE_MS * 0.005));
    expect(ev2.some((e) => e.type === 'bedtimeReached')).toBe(true);
    expect(sim.bedtime).toEqual({ dusksRemaining: 0, triggered: true });
    expect(p1.sleeping).toBe(true);
    expect(p2.sleeping).toBe(true);

    // Subsequent gameplay commands are ignored while bedtime safe-exit is active
    const prevX = p1.x;
    sim.enqueueCommand(p1.id, { type: 'moveTo', x: prevX + 4, y: p1.y, z: p1.z });
    sim.tick(TICK_INTERVAL_MS);
    expect(p1.moveTarget).toBeNull();
    expect(p1.sleeping).toBe(true);

    // Clock stays paused peacefully at dusk
    const pausedTime = sim.dayTime;
    sim.tick(5000);
    expect(sim.dayTime).toBeCloseTo(pausedTime, 6);

    // Resetting with dusks: 0 clears bedtime and wakes players peacefully
    sim.enqueueCommand(p1.id, { type: 'setBedtimeMode', dusks: 0 });
    sim.tick(TICK_INTERVAL_MS);
    expect(sim.bedtime).toBeNull();
    expect(p1.sleeping).toBe(false);
    expect(p2.sleeping).toBe(false);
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

  it('climbs down hanging ropes smoothly via click, S, or Q/Shift, holds calmly when idle, and dismounts cleanly at bottom', () => {
    const sim = new WorldSimulation(42, { sizeChunks: 3 });
    const p = sim.connectPlayer('p1');
    const rx = Math.floor(p.x) + 1;
    const rz = Math.floor(p.z);
    const groundY = sim.findSurfaceY(rx, rz);
    const topY = groundY + 4;

    // Clear shaft & build a high stone ledge beside a rope reaching down to groundY
    for (let y = groundY; y <= topY + 2; y++) {
      sim.setBlock(rx, y, rz, 'air');
      sim.setBlock(rx - 1, y, rz, 'air');
    }
    sim.setBlock(rx, groundY - 1, rz, 'stone');
    sim.setBlock(rx - 1, topY - 1, rz, 'stone');
    for (let y = groundY; y <= topY; y++) {
      sim.setBlock(rx, y, rz, 'rope');
    }

    // 1. Standing on high ledge next to rope, 1-click the rope below -> walks onto rope, climbs all the way down & lands!
    p.x = rx - 0.5;
    p.y = topY;
    p.z = rz + 0.5;
    p.onGround = true;
    p.onLadder = false;
    sim.enqueueCommand(p.id, {
      type: 'interact',
      x: rx + 0.5,
      y: topY - 1,
      z: rz + 0.5,
      targetType: 'block',
    });
    for (let i = 0; i < 45; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.y).toBeCloseTo(groundY, 1);
    expect(p.onGround).toBe(true);
    expect(p.onLadder).toBe(false);

    // Idle ticks at bottom must NOT bounce the player back up the rope!
    for (let i = 0; i < 15; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.y).toBeCloseTo(groundY, 1);
    expect(p.onLadder).toBe(false);

    // 2. Pressing S (forward: -1) at bottom walks cleanly off the rope without getting trapped
    p.x = rx + 0.5;
    p.z = rz + 0.5;
    p.yaw = Math.PI / 2; // facing +X, so back is -X
    sim.enqueueCommand(p.id, { type: 'moveDir', dx: 0, dz: 0, forward: -1, turn: 0 });
    for (let i = 0; i < 8; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.x).toBeLessThan(rx);
    expect(p.onLadder).toBe(false);

    // 3. Mid-rope idle holds calmly in place without shooting up
    p.x = rx + 0.5;
    p.y = groundY + 2.2;
    p.z = rz + 0.5;
    p.onGround = false;
    p.onLadder = true;
    p.moveTarget = null;
    sim.enqueueCommand(p.id, { type: 'moveDir', dx: 0, dz: 0, forward: 0, turn: 0 });
    sim.enqueueCommand(p.id, { type: 'move3d', dx: 0, dy: 0, dz: 0 });
    const midY = p.y;
    for (let i = 0; i < 15; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.y).toBeCloseTo(midY, 2);

    // 4. Descending with move3d (Q/Shift -> dy: -1) climbs smoothly down to ground
    sim.enqueueCommand(p.id, { type: 'move3d', dx: 0, dy: -1, dz: 0 });
    for (let i = 0; i < 25; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.y).toBeCloseTo(groundY, 1);
    expect(p.onGround).toBe(true);
    expect(p.onLadder).toBe(false);

    // 5. Mid-air rope end lets player drop cleanly onto the solid floor below
    sim.setBlock(rx, groundY, rz, 'air');
    sim.setBlock(rx, groundY + 1, rz, 'air');
    p.x = rx + 0.5;
    p.y = groundY + 2.3;
    p.z = rz + 0.5;
    p.onGround = false;
    p.onLadder = true;
    sim.enqueueCommand(p.id, { type: 'move3d', dx: 0, dy: -1, dz: 0 });
    for (let i = 0; i < 30; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.y).toBeCloseTo(groundY, 1);
    expect(p.onGround).toBe(true);
    expect(p.onLadder).toBe(false);
  });

  it('spawns real world fireflies, lets the glow spider catch one, and detaches/fuses clouds past 5-block anchor radius', () => {
    const sim = new WorldSimulation(42, { sizeChunks: 3, nightMode: true, walkableClouds: true });
    const p = sim.connectPlayer('p1');

    // 1. Trigger dusk -> real world fireflies spawn and do NOT move with the player!
    sim.dayTime = DAY_PHASE_DUSK_START - 0.002;
    sim.tick(Math.ceil(DAY_NIGHT_CYCLE_MS * 0.005));
    expect(sim.fireflies.size).toBeGreaterThanOrEqual(12);
    const ffSample = Array.from(sim.fireflies.values())[0];
    const startHomeX = ffSample.homeX;
    const startHomeZ = ffSample.homeZ;
    p.x = 2;
    p.z = 2;
    sim.tick(TICK_INTERVAL_MS);
    p.x = 40;
    p.z = 40;
    sim.tick(TICK_INTERVAL_MS);
    expect(ffSample.homeX).toBe(startHomeX);
    expect(ffSample.homeZ).toBe(startHomeZ);

    // 2. Floating night-balloon spiders hang cleanly BELOW the balloon orb inside cocoons
    const nb = sim.nightBalloon!;
    nb.phase = 'floating';
    nb.y = 14;
    for (let i = 0; i < 40; i++) sim.tick(100);
    const hangingSp = sim.worldSpiders.get(nb.spiderIds[0])!;
    expect(hangingSp.y).toBeLessThanOrEqual(nb.y - 2.3);

    // 3. Glow spider genuinely chases & catches a real firefly and consumes it into firefly_lamp!
    const glow = Array.from(sim.worldSpiders.values()).find((s) => s.spiderColor === 'glow')!;
    p.x = glow.x + 0.5;
    p.y = glow.y;
    p.z = glow.z;
    sim.setBlock(Math.floor(p.x) + 1, Math.floor(p.y), Math.floor(p.z), 'glow_mushroom');
    sim.enqueueCommand(p.id, { type: 'mineBlock', x: Math.floor(p.x) + 1, y: Math.floor(p.y), z: Math.floor(p.z) });
    sim.tick(TICK_INTERVAL_MS);
    sim.enqueueCommand(p.id, { type: 'feedSpider', spiderId: glow.id, flower: 'glow_mushroom' });
    tickLureComplete(sim);
    expect(sim.personalSpiders.has(glow.id)).toBe(true);
    const petGlow = sim.personalSpiders.get(glow.id)!;
    const targetFf = Array.from(sim.fireflies.values())[0];
    targetFf.homeX = petGlow.x + 2.0;
    targetFf.homeZ = petGlow.z;
    targetFf.x = petGlow.x + 2.0;
    targetFf.z = petGlow.z;
    sim.enqueueCommand(p.id, { type: 'commandSpiderWork' });
    let sawCaught = false;
    let sawLampDone = false;
    for (let i = 0; i < 200; i++) {
      const evs = sim.tick(100);
      if (petGlow.targetFireflyId) {
        const ff = sim.fireflies.get(petGlow.targetFireflyId);
        if (ff?.caughtBySpiderId === petGlow.id) sawCaught = true;
      }
      if (evs.some((e) => e.type === 'spiderWorkDone' && e.item === 'firefly_lamp')) {
        sawLampDone = true;
        break;
      }
    }
    expect(sawCaught).toBe(true);
    expect(sawLampDone).toBe(true);
    expect(p.inventory.firefly_lamp).toBeGreaterThanOrEqual(1);

    // 4. 5-block cloud anchor radius: cells 0..5 stay anchored while cells 6..8 detach & drift +1 X; fusion absorbs overlap!
    for (let y = 12; y < 24; y++) {
      for (let z = 0; z < sim.worldWidthZ; z++) {
        for (let x = 0; x < sim.worldWidthX; x++) {
          if (sim.getBlock(x, y, z) === 'cloud') sim.setBlock(x, y, z, 'air');
        }
      }
    }
    p.x = 5.5;
    p.y = 6;
    p.z = 5.5;
    // Anchor stone at (10, 16, 10) touching cloud x=11..19 (distance 0..8)
    sim.setBlock(10, 16, 10, 'stone');
    for (let x = 11; x <= 19; x++) sim.setBlock(x, 16, 10, 'cloud');
    sim.tick(CLOUD_DRIFT_INTERVAL_MS + 50);
    // Cells at dist 0..5 (x=11..16) remain anchored
    for (let x = 11; x <= 16; x++) expect(sim.getBlock(x, 16, 10)).toBe('cloud');
    // Detached tail (x=17..19) shifted +1 X -> x=17 is air, x=18..20 are cloud!
    expect(sim.getBlock(17, 16, 10)).toBe('air');
    expect(sim.getBlock(18, 16, 10)).toBe('cloud');
    expect(sim.getBlock(20, 16, 10)).toBe('cloud');

    // Fusion: free cloud at x=9 drifting +1 X into anchored cloud at x=10 fuses cleanly
    sim.setBlock(10, 18, 25, 'stone');
    sim.setBlock(11, 18, 25, 'cloud'); // anchored at x=11
    sim.setBlock(10, 18, 25, 'air');
    sim.setBlock(12, 18, 25, 'stone'); // anchor at x=12 keeping x=11 anchored
    sim.setBlock(10, 18, 25, 'cloud'); // free cloud immediately left of anchored x=11
    sim.tick(CLOUD_DRIFT_INTERVAL_MS + 50);
    expect(sim.getBlock(11, 18, 25)).toBe('cloud');
    expect(sim.getBlock(12, 18, 25)).toBe('stone');
  });

  it('deserializeSave handles JSON string cleanly', () => {
    const sim = new WorldSimulation(7);
    const json = JSON.stringify(sim.exportSave());
    const parsed = deserializeSave(json);
    expect(parsed.seed).toBe(7);
    expect(parsed.chunks.size).toBe(WORLD_CHUNKS_X * WORLD_CHUNKS_Z);
  });
});
