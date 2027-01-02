import { describe, expect, it } from 'vitest';
import {
  BLOCK_PALETTE,
  CHUNK_VOLUME,
  FALLBACK_BLOCKED_THRESHOLD,
  FALLBACK_INACTIVITY_MS,
  SAVE_FORMAT_ID,
  SAVE_VERSION,
  SPIDER_COLOR_FLOWER,
  TICK_INTERVAL_MS,
  WORLD_CHUNKS_X,
  WORLD_CHUNKS_Z,
} from '@shared/constants';
import { decodeChunkRLE, encodeChunkRLE } from '@shared/rle';
import { deserializeSave, validateSaveFile } from '@shared/saveFormat';
import { WorldSimulation } from '@shared/simulation';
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

describe('WorldSimulation Core & Movement', () => {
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

  it('detours around solid obstacles during click-to-move while still stopping safely at chasm edges', () => {
    const sim = new WorldSimulation(42, { sizeChunks: 3, nightMode: false });
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(sim.spawnPoint.x);
    const sz = Math.floor(sim.spawnPoint.z);
    const sy = sim.findSurfaceY(sx, sz);

    // Build a flat clear arena around spawn with a 3-wide, 2-tall wood wall right in front
    for (let dx = -2; dx <= 6; dx++) {
      for (let dz = -4; dz <= 4; dz++) {
        sim.setBlock(sx + dx, sy - 1, sz + dz, 'grass');
        sim.setBlock(sx + dx, sy, sz + dz, 'air');
        sim.setBlock(sx + dx, sy + 1, sz + dz, 'air');
        sim.setBlock(sx + dx, sy + 2, sz + dz, 'air');
      }
    }
    for (let dz = -1; dz <= 1; dz++) {
      sim.setBlock(sx + 2, sy, sz + dz, 'wood');
      sim.setBlock(sx + 2, sy + 1, sz + dz, 'wood');
    }

    p.x = sx + 0.5;
    p.y = sy;
    p.z = sz + 0.5;
    p.onGround = true;

    sim.enqueueCommand(p.id, { type: 'moveTo', x: sx + 4.5, y: sy, z: sz + 0.5 });
    for (let i = 0; i < 120; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.x).toBeGreaterThan(sx + 3.6);
    expect(Math.hypot(p.x - (sx + 4.5), p.z - (sz + 0.5))).toBeLessThan(1.0);
  });

  it('detours around deep chasms when avoidChasms is enabled and respects speedScale', () => {
    const sim = new WorldSimulation(42, { sizeChunks: 3, nightMode: false });
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(sim.spawnPoint.x);
    const sz = Math.floor(sim.spawnPoint.z);
    const sy = sim.findSurfaceY(sx, sz);

    // Flat arena with a 3-wide deep chasm right in front (bridge exists around z ± 2)
    for (let dx = -2; dx <= 6; dx++) {
      for (let dz = -4; dz <= 4; dz++) {
        sim.setBlock(sx + dx, sy - 1, sz + dz, 'grass');
        sim.setBlock(sx + dx, sy, sz + dz, 'air');
        sim.setBlock(sx + dx, sy + 1, sz + dz, 'air');
        sim.setBlock(sx + dx, sy + 2, sz + dz, 'air');
      }
    }
    for (let dz = -1; dz <= 1; dz++) {
      sim.setBlock(sx + 2, sy - 1, sz + dz, 'air');
      sim.setBlock(sx + 2, sy - 2, sz + dz, 'air');
      sim.setBlock(sx + 2, sy - 3, sz + dz, 'stone');
    }

    p.x = sx + 0.5;
    p.y = sy;
    p.z = sz + 0.5;
    p.onGround = true;

    sim.enqueueCommand(p.id, {
      type: 'moveTo',
      x: sx + 4.5,
      y: sy,
      z: sz + 0.5,
      avoidChasms: true,
      speedScale: 0.55,
    });
    for (let i = 0; i < 200; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.x).toBeGreaterThan(sx + 3.6);
    expect(Math.hypot(p.x - (sx + 4.5), p.z - (sz + 0.5))).toBeLessThan(1.0);

    // Verify speedScale: 0.5 walks noticeably slower than 1.0
    p.x = sx - 1.5;
    p.y = sy;
    p.z = sz + 3.5;
    sim.enqueueCommand(p.id, { type: 'moveTo', x: sx + 5.5, y: sy, z: sz + 3.5, speedScale: 0.5 });
    for (let i = 0; i < 10; i++) sim.tick(TICK_INTERVAL_MS);
    const slowDist = p.x - (sx - 1.5);

    p.x = sx - 1.5;
    p.y = sy;
    p.z = sz + 3.5;
    sim.enqueueCommand(p.id, { type: 'moveTo', x: sx + 5.5, y: sy, z: sz + 3.5, speedScale: 1.0 });
    for (let i = 0; i < 10; i++) sim.tick(TICK_INTERVAL_MS);
    const fastDist = p.x - (sx - 1.5);
    expect(slowDist).toBeLessThan(fastDist * 0.7);
  });

  it('requires a second click on the same lower spot within 4s to step off a chasm edge', () => {
    const sim = new WorldSimulation(42, { sizeChunks: 3, nightMode: false });
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(sim.spawnPoint.x);
    const sz = Math.floor(sim.spawnPoint.z);
    const sy = sim.findSurfaceY(sx, sz);

    // Clear a flat valley at sy, then build a 2-block-high platform at sx
    for (let dx = -2; dx <= 5; dx++) {
      for (let dz = -2; dz <= 4; dz++) {
        sim.setBlock(sx + dx, sy - 1, sz + dz, 'grass');
        for (let dy = 0; dy <= 5; dy++) {
          sim.setBlock(sx + dx, sy + dy, sz + dz, 'air');
        }
      }
    }
    for (let dx = -1; dx <= 0; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        sim.setBlock(sx + dx, sy, sz + dz, 'stone');
        sim.setBlock(sx + dx, sy + 1, sz + dz, 'stone');
      }
    }

    p.x = sx + 0.4;
    p.y = sy + 2;
    p.z = sz + 0.5;
    p.onGround = true;

    // 1. First click on lower valley stops safely at the edge
    sim.enqueueCommand(p.id, { type: 'moveTo', x: sx + 3.5, y: sy, z: sz + 0.5 });
    let sawChasmStop = false;
    for (let i = 0; i < 30; i++) {
      const evs = sim.tick(TICK_INTERVAL_MS);
      if (evs.some((e) => e.type === 'chasmStop' && e.playerId === p.id)) sawChasmStop = true;
    }
    expect(sawChasmStop).toBe(true);
    expect(p.atChasmEdge).toBe(true);
    expect(p.y).toBe(sy + 2);

    // 2. Clicking a DIFFERENT spot does NOT confirm drop
    sim.enqueueCommand(p.id, { type: 'moveTo', x: sx + 3.5, y: sy, z: sz + 3.5 });
    for (let i = 0; i < 20; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.y).toBe(sy + 2);

    // 3. Waiting > 4s resets confirmation so the next click still stops safely
    for (let i = 0; i < 90; i++) sim.tick(TICK_INTERVAL_MS);
    sim.enqueueCommand(p.id, { type: 'moveTo', x: sx + 3.5, y: sy, z: sz + 3.5 });
    for (let i = 0; i < 20; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.y).toBe(sy + 2);
    expect(p.atChasmEdge).toBe(true);

    // 4. Second click on the SAME lower spot within 4s drops smoothly off the ledge and lands at sy
    sim.enqueueCommand(p.id, { type: 'moveTo', x: sx + 3.5, y: sy, z: sz + 3.5 });
    for (let i = 0; i < 80; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.y).toBeCloseTo(sy, 1);
    expect(p.onGround).toBe(true);
    expect(p.x).toBeGreaterThan(sx + 1.5);
  });

  it('routes A* through closed doors, auto-opens on approach, auto-closes behind player, and stops walking in place when only turning', () => {
    const sim = new WorldSimulation(42, { sizeChunks: 3, nightMode: false });
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(sim.spawnPoint.x);
    const sz = Math.floor(sim.spawnPoint.z);
    const sy = sim.findSurfaceY(sx, sz);

    // Build a flat sealed stone wall with a single CLOSED 2-block wood_door
    for (let dx = -3; dx <= 3; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        sim.setBlock(sx + dx, sy - 1, sz + dz, 'grass');
        for (let y = sy; y <= sy + 3; y++) sim.setBlock(sx + dx, y, sz + dz, 'air');
      }
    }
    for (let dz = -2; dz <= 2; dz++) {
      sim.setBlock(sx + 2, sy, sz + dz, 'stone');
      sim.setBlock(sx + 2, sy + 1, sz + dz, 'stone');
    }
    sim.setBlock(sx + 2, sy, sz, 'wood_door');
    sim.setBlock(sx + 2, sy + 1, sz, 'wood_door');
    expect(sim.openDoors.has(`${sx + 2},${sy},${sz}`)).toBe(false);

    // 1. Pure rotation sets moving = false (no walking in place!)
    p.x = sx + 0.5;
    p.y = sy;
    p.z = sz + 0.5;
    p.onGround = true;
    sim.enqueueCommand(p.id, { type: 'moveDir', dx: 0, dz: 0, forward: 0, turn: 1 });
    sim.tick(TICK_INTERVAL_MS);
    expect(p.moving).toBe(false);

    // 2. moveTo beyond the closed door routes right through it, opens it, and closes it after clearing!
    sim.enqueueCommand(p.id, { type: 'moveTo', x: sx + 5.5, y: sy, z: sz + 0.5 });
    let sawDoorOpened = false;
    for (let i = 0; i < 60; i++) {
      sim.tick(100);
      if (sim.openDoors.has(`${sx + 2},${sy},${sz}`)) sawDoorOpened = true;
    }
    expect(sawDoorOpened).toBe(true);
    expect(p.x).toBeGreaterThan(sx + 4.5);
    expect(sim.openDoors.has(`${sx + 2},${sy},${sz}`)).toBe(false);
  });

  it('proactively routes around walls and walks down corridor centers without scraping diagonally', () => {
    const sim = new WorldSimulation(42, { sizeChunks: 3, nightMode: false });
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(sim.spawnPoint.x);
    const sz = Math.floor(sim.spawnPoint.z);
    const sy = sim.findSurfaceY(sx, sz);

    for (let dx = -4; dx <= 6; dx++) {
      for (let dz = -4; dz <= 4; dz++) {
        sim.setBlock(sx + dx, sy - 1, sz + dz, 'grass');
        for (let y = sy; y <= sy + 3; y++) sim.setBlock(sx + dx, y, sz + dz, 'air');
      }
    }
    // Build a solid stone wall blocking direct line from (sx, sz) to (sx+4, sz), with gap at z = sz + 3
    for (let dz = -2; dz <= 2; dz++) {
      sim.setBlock(sx + 2, sy, sz + dz, 'stone');
      sim.setBlock(sx + 2, sy + 1, sz + dz, 'stone');
    }
    p.x = sx + 0.5;
    p.y = sy;
    p.z = sz + 0.5;
    p.onGround = true;

    sim.enqueueCommand(p.id, { type: 'moveTo', x: sx + 4.5, y: sy, z: sz + 0.5 });
    for (let i = 0; i < 80; i++) sim.tick(100);
    expect(p.x).toBeGreaterThan(sx + 3.8);
    expect(Math.hypot(p.x - (sx + 4.5), p.z - (sz + 0.5))).toBeLessThan(1.0);
  });

  it('handles smellFlower emote lifecycle and rejects missing or non-flower items', () => {
    const sim = new WorldSimulation(42, { sizeChunks: 3, nightMode: false });
    const p = sim.connectPlayer('p1');
    p.inventory.flower_red = 0;
    p.inventory.dirt = 2;

    // Rejected when player lacks the flower or picks a non-flower item
    sim.enqueueCommand(p.id, { type: 'smellFlower', flower: 'flower_red' });
    sim.enqueueCommand(p.id, { type: 'smellFlower', flower: 'dirt' });
    sim.tick(TICK_INTERVAL_MS);
    expect(p.flowerEmote).toBeUndefined();

    // Valid flower triggers emote and advances elapsedMs until 1800ms auto-clear
    p.inventory.flower_red = 1;
    sim.enqueueCommand(p.id, { type: 'smellFlower', flower: 'flower_red' });
    sim.tick(TICK_INTERVAL_MS);
    expect(p.flowerEmote?.flower).toBe('flower_red');
    expect(p.flowerEmote?.flowerColor).toBe('red');
    expect(p.flowerEmote?.elapsedMs).toBeGreaterThan(0);

    // Advance past 1800ms -> clears automatically
    for (let i = 0; i < 40; i++) sim.tick(50);
    expect(p.flowerEmote).toBeNull();
  });

  it('turns strictly in place on A/D (forward:0, turn:±1) and aligns yaw on facingYaw', () => {
    const sim = new WorldSimulation(11, { sizeChunks: 3, nightMode: false });
    const p = sim.connectPlayer('p1');
    const startX = p.x;
    const startZ = p.z;
    const startYaw = p.yaw;

    sim.enqueueCommand(p.id, { type: 'moveDir', dx: 0, dz: 0, forward: 0, turn: 1 });
    for (let i = 0; i < 6; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.x).toBeCloseTo(startX, 5);
    expect(p.z).toBeCloseTo(startZ, 5);
    expect(p.yaw).toBeGreaterThan(startYaw + 0.3);

    sim.enqueueCommand(p.id, { type: 'moveDir', dx: 0, dz: 0, forward: 0, turn: 0, facingYaw: 1.25 });
    sim.tick(TICK_INTERVAL_MS);
    expect(p.yaw).toBeCloseTo(1.25, 4);
  });

  it('deserializeSave handles JSON string cleanly', () => {
    const sim = new WorldSimulation(7);
    const json = JSON.stringify(sim.exportSave());
    const parsed = deserializeSave(json);
    expect(parsed.seed).toBe(7);
    expect(parsed.chunks.size).toBe(WORLD_CHUNKS_X * WORLD_CHUNKS_Z);
  });
});
