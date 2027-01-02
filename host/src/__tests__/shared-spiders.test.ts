import { describe, expect, it } from 'vitest';
import {
  BOUQUET_IDLE_DELAY_MS,
  BALLOON_ROPE_DROP,
  BALLOON_SPECS,
  DAY_INSECT_TYPES,
  DAY_NIGHT_CYCLE_MS,
  DAY_PHASE_DUSK_START,
  DAY_SPIDER_ROLES,
  MAX_PERSONAL_SPIDERS_PER_PLAYER,
  MAX_PLAYER_INSECTS,
  PLAYER_INSECT_HOLD_MS,
  SPIDER_COLOR_FLOWER,
  SPIDER_INSECT_HOLD_MS,
  SPIDER_LOOP_COOLDOWN_MS,
  SPIDER_ROLE_ORDER,
  SPIDER_TASK_SPECS,
  TICK_INTERVAL_MS,
  isSpiderTaskAvailable,
} from '@shared/constants';
import { WorldSimulation } from '@shared/simulation';

function tickLureComplete(sim: WorldSimulation) {
  const events = [];
  for (let i = 0; i < 25; i++) {
    events.push(...sim.tick(100));
  }
  return events;
}

describe('WorldSimulation Spiders, Balloons & Boomerang', () => {
  it('spawns 8 free-roaming daytime spiders with 2x each color, role & insectType, enforces flower feeding, max 1 pet, and releasing', () => {
    const sim = new WorldSimulation(42, { nightMode: false });
    const daySpiders = Array.from(sim.worldSpiders.values()).filter((s) => !s.nocturnal);
    expect(daySpiders.length).toBe(SPIDER_ROLE_ORDER.length);
    expect(daySpiders.length).toBe(8);

    const roleCounts = new Map<string, number>();
    const colorCounts = new Map<string, number>();
    const insectCounts = new Map<string, number>();
    for (const s of daySpiders) {
      roleCounts.set(s.role!, (roleCounts.get(s.role!) ?? 0) + 1);
      colorCounts.set(s.spiderColor!, (colorCounts.get(s.spiderColor!) ?? 0) + 1);
      insectCounts.set(s.insectType!, (insectCounts.get(s.insectType!) ?? 0) + 1);
    }
    for (const r of DAY_SPIDER_ROLES) expect(roleCounts.get(r)).toBe(2);
    for (const c of ['red', 'yellow', 'blue', 'purple']) expect(colorCounts.get(c)).toBe(2);
    for (const ins of DAY_INSECT_TYPES) expect(insectCounts.get(ins)).toBe(2);

    const p = sim.connectPlayer('p1');
    const sp1 = daySpiders[0];
    const sp2 = daySpiders[1];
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
  });

  it('runs visible spider work lifecycle at material locations with role-specific durations', () => {
    expect(SPIDER_TASK_SPECS.web_trampoline.durationMs).toBeLessThan(SPIDER_TASK_SPECS.sleeping_bag.durationMs);
    expect(SPIDER_TASK_SPECS.sleeping_bag.durationMs).toBeLessThan(SPIDER_TASK_SPECS.water.durationMs);

    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    const playSp = Array.from(sim.worldSpiders.values()).find((s) => s.role === 'play')!;
    const flower = SPIDER_COLOR_FLOWER[playSp.spiderColor!];
    p.x = playSp.x;
    p.y = playSp.y;
    p.z = playSp.z;
    p.inventory[flower] = 1;
    sim.enqueueCommand(p.id, { type: 'feedSpider', spiderId: playSp.id, flower });
    tickLureComplete(sim);

    const pet = sim.personalSpiders.get(p.personalSpiderId!)!;
    sim.enqueueCommand(p.id, { type: 'commandSpiderWork', task: 'web_trampoline' });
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

    // Without silk_fan: A/D turning & vertical ascent WORK, horizontal flight is BLOCKED
    const yawBeforeTurn = p.yaw;
    sim.enqueueCommand(p.id, { type: 'moveDir', dx: 0, dz: 0, forward: 0, turn: 1 });
    for (let i = 0; i < 6; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.yaw).toBeGreaterThan(yawBeforeTurn + 0.25);
    sim.enqueueCommand(p.id, { type: 'moveDir', dx: 0, dz: 0, forward: 0, turn: 0 });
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

    // Dismount auto-packs the balloon back into inventory! Feed the fan-weaving spider, wait for Silk Fan, then re-deploy!
    sim.enqueueCommand(p.id, { type: 'dismountBalloon' });
    sim.tick(TICK_INTERVAL_MS);
    expect(p.inventory.silk_balloon).toBe(1);
    expect(sim.balloons.size).toBe(0);
    const fanSp = Array.from(sim.worldSpiders.values()).find((s) => s.role === 'flier')!;
    const fanFlower = SPIDER_COLOR_FLOWER[fanSp.spiderColor!];
    p.inventory[fanFlower] = 1;
    p.x = fanSp.x;
    p.y = fanSp.y;
    p.z = fanSp.z;
    sim.enqueueCommand(p.id, { type: 'feedSpider', spiderId: fanSp.id, flower: fanFlower });
    tickLureComplete(sim);
    sim.enqueueCommand(p.id, { type: 'commandSpiderWork', task: 'silk_fan' });
    for (let i = 0; i < 160; i++) {
      sim.tick(100);
      if ((p.inventory.silk_fan ?? 0) >= 1) break;
    }
    expect(p.inventory.silk_fan).toBe(1);
    // Direct-deploy balloon using player's body & accent colors
    sim.enqueueCommand(p.id, { type: 'deployBalloon' });
    sim.tick(TICK_INTERVAL_MS);
    expect(p.ridingBalloonId).not.toBeNull();
    const balloonObj = sim.balloons.get(p.ridingBalloonId!)!;
    expect(balloonObj.color).toBe(p.look.bodyColor);
    expect(balloonObj.accentColor).toBe(p.look.accentColor);
    expect(balloonObj.y - p.y).toBeCloseTo(BALLOON_ROPE_DROP, 2);
    balloonObj.y = startY + 3.8;
    p.y = startY + 1.45;
    balloonObj.active = false;

    // Spider flies along tethered beneath the rider
    for (let i = 0; i < 20; i++) sim.tick(TICK_INTERVAL_MS);
    const spider = sim.personalSpiders.get(p.personalSpiderId!)!;
    expect(spider.tethered).toBe(true);
    expect(spider.y).toBeLessThan(p.y);

    // With silk_fan: horizontal flight works along player facing (forward:1) without altering yaw!
    const flightYaw = 0;
    p.yaw = flightYaw;
    const startZ = p.z;
    sim.enqueueCommand(p.id, { type: 'moveDir', dx: 0, dz: 0, forward: 1, turn: 0 });
    for (let i = 0; i < 15; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.z).toBeGreaterThan(startZ + 1.5);
    expect(p.yaw).toBe(flightYaw);
    sim.enqueueCommand(p.id, { type: 'moveDir', dx: 0, dz: 0, forward: 0, turn: 0 });

    // Direct move3d (touch joystick) flies in desired direction without forcing player yaw
    sim.enqueueCommand(p.id, { type: 'move3d', dx: -1, dy: 0, dz: 0 });
    for (let i = 0; i < 15; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.x).toBeLessThan(startX - 1.0);
    expect(p.yaw).toBe(flightYaw);

    // Descend cleanly to land, auto-dismount, and untether spider
    sim.enqueueCommand(p.id, { type: 'move3d', dx: 0, dy: -1, dz: 0 });
    for (let i = 0; i < 60; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.ridingBalloonId).toBeNull();
    expect(p.onGround).toBe(true);
    expect(spider.tethered).toBe(false);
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
    balloon.y = p.y + BALLOON_ROPE_DROP;
    balloon.z = bz;
    balloon.riderId = p2.id;
    p2.ridingBalloonId = placed.balloonId;

    // Throw boomerang aimed upward toward the raised balloon orb
    sim.enqueueCommand(p.id, { type: 'throwBoomerang', dirX: 0, dirY: 0.3, dirZ: 1 });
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
    for (let i = 0; i < 15; i++) {
      sim.tick(100);
      expect(pet.y).toBe(6);
      expect(
        !(Math.floor(pet.x) === sx + 1 && Math.floor(pet.z) === sz + 4)
      ).toBe(true);
    }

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

  it('supports kneeling lure stages, autonomous flower-vase bouquet gift, hardhat woodcutter replanting, and looped tasks', () => {
    const sim = new WorldSimulation(42);
    const p = sim.connectPlayer('p1');
    const woodSp = Array.from(sim.worldSpiders.values()).find((s) => s.role === 'woodcutter')!;
    expect(woodSp).toBeDefined();
    expect(woodSp.hat).toBe('lumberjack');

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
    for (let i = 0; i < 180; i++) {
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

  it('guarantees balanced daytime spider colors across seeds and restores missing purple on save load', () => {
    for (const seed of [1, 7, 42, 123, 999]) {
      const sim = new WorldSimulation(seed, { sizeChunks: 3, nightMode: false });
      const counts: Record<string, number> = { red: 0, yellow: 0, blue: 0, purple: 0 };
      for (const sp of sim.worldSpiders.values()) {
        counts[sp.spiderColor ?? ''] = (counts[sp.spiderColor ?? ''] ?? 0) + 1;
      }
      expect(counts).toEqual({ red: 2, yellow: 2, blue: 2, purple: 2 });
    }

    // Legacy save with zero purple spiders gets repaired cleanly on loadSave()
    const legacySim = new WorldSimulation(42, { sizeChunks: 3, nightMode: false });
    const save = legacySim.exportSave();
    for (const sp of save.worldSpiders) {
      if (sp.spiderColor === 'purple') {
        sp.spiderColor = 'blue';
        sp.color = '#42a5f5';
      }
    }
    const beforeCount = save.worldSpiders.length;
    const restored = new WorldSimulation(42, { sizeChunks: 3, nightMode: false });
    restored.loadSave(save);
    expect(restored.worldSpiders.size).toBe(beforeCount);
    const colors = Array.from(restored.worldSpiders.values()).map((s) => s.spiderColor);
    expect(colors).toContain('purple');
    expect(colors).toContain('red');
    expect(colors).toContain('yellow');
    expect(colors).toContain('blue');
  });

  it('lets the glow spider throw a silk thread across water to catch a firefly and reel it in', () => {
    const sim = new WorldSimulation(77, { sizeChunks: 3, nightMode: true });
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(sim.spawnPoint.x);
    const sz = Math.floor(sim.spawnPoint.z);
    const sy = sim.findSurfaceY(sx, sz);

    // Place a clean water moat separating the spider from the firefly
    for (let dz = -2; dz <= 2; dz++) {
      sim.setBlock(sx + 2, sy - 1, sz + dz, 'water');
      sim.setBlock(sx + 2, sy, sz + dz, 'air');
    }

    const petId = 'glow-test-pet';
    sim.personalSpiders.set(petId, {
      id: petId,
      ownerId: p.id,
      x: sx + 0.5,
      y: sy,
      z: sz + 0.5,
      yaw: 0,
      color: '#64ffda',
      spiderColor: 'glow',
      role: 'firefly_lamp',
      hat: 'glow_halo',
      locomotion: 'walk',
      rappelAnchor: null,
      happyTimerMs: 0,
      mode: 'follow',
      workState: 'idle',
    });
    p.personalSpiderId = petId;
    sim.fireflies.clear();
    sim.fireflies.set('ff-water', {
      id: 'ff-water',
      x: sx + 4.2,
      y: sy + 1.2,
      z: sz + 0.5,
      homeX: sx + 4.2,
      homeY: sy + 1.2,
      homeZ: sz + 0.5,
      caughtBySpiderId: null,
    });

    sim.enqueueCommand(p.id, { type: 'commandSpiderWork' });
    let sawThread = false;
    let done = false;
    for (let i = 0; i < 200; i++) {
      const ev = sim.tick(100);
      const pet = sim.personalSpiders.get(petId)!;
      if (pet.catchThreadTarget) sawThread = true;
      if (ev.some((e) => e.type === 'spiderWorkDone' && e.item === 'firefly_lamp')) {
        done = true;
        break;
      }
    }
    expect(sawThread).toBe(true);
    expect(done).toBe(true);
    expect(p.inventory.firefly_lamp).toBe(1);
    expect(sim.personalSpiders.get(petId)!.catchThreadTarget).toBeNull();
  });

  it('detours around water barriers or picks an alternate target instead of getting stuck', () => {
    const sim = new WorldSimulation(42, { sizeChunks: 3, nightMode: false });
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(sim.spawnPoint.x);
    const sz = Math.floor(sim.spawnPoint.z);
    const sy = sim.findSurfaceY(sx, sz);

    // Put a short water wall directly between spider and target
    for (let dz = -1; dz <= 1; dz++) {
      sim.setBlock(sx + 2, sy - 1, sz + dz, 'water');
      sim.setBlock(sx + 2, sy, sz + dz, 'air');
    }

    const sp = Array.from(sim.worldSpiders.values())[0];
    sp.x = sx + 0.5;
    sp.y = sy;
    sp.z = sz + 0.5;
    sp.homeX = sx + 0.5;
    sp.homeY = sy;
    sp.homeZ = sz + 0.5;
    sp.wanderPauseMs = 0;
    sp.wanderTarget = { x: sx + 4.5, z: sz + 0.5 };

    for (let i = 0; i < 60; i++) sim.tick(100);
    // Spider should have actively moved around the barrier (not frozen at x=sx+0.5)
    expect(Math.hypot(sp.x - (sx + 0.5), sp.z - (sz + 0.5))).toBeGreaterThan(1.0);
    expect(p).toBeDefined();
  });

  it('fast-tracks bouquet gathering after 3 pets when owner has no flower vase', () => {
    const sim = new WorldSimulation(42, { sizeChunks: 3, nightMode: false });
    const p = sim.connectPlayer('p1');
    const ws = Array.from(sim.worldSpiders.values())[0];
    const needed = SPIDER_COLOR_FLOWER[ws.spiderColor!];
    p.inventory[needed] = 1;
    p.x = ws.x + 1;
    p.y = ws.y;
    p.z = ws.z;
    sim.enqueueCommand(p.id, { type: 'feedSpider', spiderId: ws.id, flower: needed });
    for (let i = 0; i < 30; i++) sim.tick(100);
    expect(p.personalSpiderId).toBe(ws.id);

    sim.enqueueCommand(p.id, { type: 'petSpider' });
    sim.enqueueCommand(p.id, { type: 'petSpider' });
    sim.enqueueCommand(p.id, { type: 'petSpider' });
    for (let i = 0; i < 35; i++) sim.tick(100);
    expect(sim.personalSpiders.get(ws.id)?.workState).toBe('bouquet_gathering');
  });

  it('summons nearby wild spiders to a placed flower_vase and dispatches cleanup only on man-made blocks', () => {
    const sim = new WorldSimulation(42, { sizeChunks: 3, nightMode: false });
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(sim.spawnPoint.x);
    const sz = Math.floor(sim.spawnPoint.z);
    const sy = sim.findSurfaceY(sx, sz);

    sim.setBlock(sx + 1, sy, sz, 'flower_vase');
    sim.setBlock(sx + 2, sy, sz, 'wood_wall');
    sim.setBlock(sx + 3, sy, sz, 'wood_wall');
    const origGround = sim.getBlock(sx + 2, sy - 1, sz);

    const spiders = Array.from(sim.worldSpiders.values());
    spiders[0].x = sx + 5;
    spiders[0].y = sim.findSurfaceY(sx + 5, sz);
    spiders[0].z = sz + 0.5;
    spiders[0].grumpyUntilDay = 0;

    p.x = sx + 0.5;
    p.y = sy;
    p.z = sz + 0.5;
    sim.enqueueCommand(p.id, {
      type: 'interact',
      x: sx + 1.5,
      y: sy,
      z: sz + 0.5,
      targetType: 'block',
    });
    sim.tick(100);
    expect(spiders[0].wanderTarget).not.toBeNull();

    sim.enqueueCommand(p.id, {
      type: 'spiderCleanup',
      targets: [
        { x: sx + 2, y: sy, z: sz },
        { x: sx + 3, y: sy, z: sz },
        { x: sx + 2, y: sy - 1, z: sz }, // natural ground: MUST be ignored!
      ],
    });
    for (let i = 0; i < 65; i++) sim.tick(100);
    expect(sim.getBlock(sx + 2, sy, sz)).toBe('air');
    expect(sim.getBlock(sx + 3, sy, sz)).toBe('air');
    expect(sim.getBlock(sx + 2, sy - 1, sz)).toBe(origGround);
    expect((p.inventory.wood_wall ?? 0)).toBeGreaterThanOrEqual(2);
  });

  it('cancels daytime lures at dusk, refunds flowers, and blocks daytime adoption during night', () => {
    const sim = new WorldSimulation(42, { sizeChunks: 3, nightMode: true });
    const p = sim.connectPlayer('p1');
    const daySp = Array.from(sim.worldSpiders.values()).find((s) => !s.nocturnal)!;
    const flower = SPIDER_COLOR_FLOWER[daySp.spiderColor ?? 'purple'];
    p.inventory[flower] = 1;
    p.x = daySp.x + 1.0;
    p.y = daySp.y;
    p.z = daySp.z;

    // Start lure just before dusk
    sim.dayTime = DAY_PHASE_DUSK_START - 0.0005;
    sim.enqueueCommand(p.id, { type: 'feedSpider', spiderId: daySp.id, flower });
    sim.tick(100);
    expect(p.lure?.spiderId).toBe(daySp.id);
    expect(p.inventory[flower]).toBe(0);

    // Cross into dusk naturally so onDuskEntered() fires -> lure cancelled, flower refunded, spider joins night balloon
    sim.tick(Math.ceil(DAY_NIGHT_CYCLE_MS * 0.002));
    expect(p.lure).toBeNull();
    expect(p.inventory[flower]).toBe(1);
    expect(p.personalSpiderId).toBeNull();
    expect(sim.worldSpiders.has(daySp.id)).toBe(true);
    expect(sim.nightBalloon?.spiderIds.includes(daySp.id)).toBe(true);

    // Trying to feed a daytime spider during dusk/night must be rejected silently (no adoption)
    sim.enqueueCommand(p.id, { type: 'feedSpider', spiderId: daySp.id, flower });
    tickLureComplete(sim);
    expect(p.personalSpiderId).toBeNull();
    expect(sim.personalSpiders.size).toBe(0);
  });

  it('picks real flower voxels during bouquet gathering and delivers cleanly to owner in shallow water', () => {
    const sim = new WorldSimulation(42, { sizeChunks: 3, nightMode: false });
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(sim.spawnPoint.x);
    const sz = Math.floor(sim.spawnPoint.z);
    const sy = sim.findSurfaceY(sx, sz);

    // Build a clean flat meadow with a contained shallow water basin where the owner waits
    for (let dx = -4; dx <= 5; dx++) {
      for (let dz = -4; dz <= 4; dz++) {
        sim.setBlock(sx + dx, sy - 1, sz + dz, 'grass');
        for (let dy = 0; dy <= 3; dy++) sim.setBlock(sx + dx, sy + dy, sz + dz, 'air');
      }
    }
    for (let dz = -1; dz <= 1; dz++) {
      sim.setBlock(sx - 2, sy - 2, sz + dz, 'sand');
      sim.setBlock(sx - 2, sy - 1, sz + dz, 'water');
      sim.setBlock(sx - 3, sy - 2, sz + dz, 'sand');
      sim.setBlock(sx - 3, sy - 1, sz + dz, 'water');
    }

    // Place exact 4 bouquet flowers close by
    const flowerSpots: { x: number; y: number; z: number; block: 'flower_red' | 'flower_yellow' | 'flower_blue' | 'flower_purple' }[] = [
      { x: sx + 1, y: sy, z: sz, block: 'flower_red' },
      { x: sx + 2, y: sy, z: sz, block: 'flower_yellow' },
      { x: sx + 2, y: sy, z: sz + 1, block: 'flower_blue' },
      { x: sx + 1, y: sy, z: sz + 1, block: 'flower_purple' },
    ];
    for (const fs of flowerSpots) {
      sim.setBlock(fs.x, fs.y, fs.z, fs.block);
    }

    const ws = Array.from(sim.worldSpiders.values())[0];
    const needed = SPIDER_COLOR_FLOWER[ws.spiderColor ?? 'purple'];
    ws.x = sx + 0.5;
    ws.y = sy;
    ws.z = sz + 0.5;
    p.x = sx + 0.5;
    p.y = sy;
    p.z = sz + 0.5;
    p.inventory[needed] = 1;
    sim.enqueueCommand(p.id, { type: 'feedSpider', spiderId: ws.id, flower: needed });
    tickLureComplete(sim);
    const pet = sim.personalSpiders.get(ws.id)!;
    expect(pet).toBeDefined();

    // Put owner waiting in shallow water basin beside the bank and start bouquet gathering
    p.x = sx - 2.5;
    p.y = sy - 1;
    p.z = sz + 0.5;
    p.onGround = true;
    p.inWater = true;
    pet.x = sx + 0.5;
    pet.y = sy;
    pet.z = sz + 0.5;
    pet.workState = 'bouquet_gathering';
    pet.bouquetStage = 'flower_red';
    pet.workTarget = null;
    pet.petCount = 3;

    for (let i = 0; i < 160; i++) {
      sim.tick(100);
      if ((p.inventory.flower_vase ?? 0) >= 1) break;
    }

    // All 4 real flower voxels were actually picked (removed from their original spot)!
    for (const fs of flowerSpots) {
      expect(sim.getBlock(fs.x, fs.y, fs.z)).toBe('air');
    }
    expect(p.inWater).toBe(true);
    expect(p.inventory.flower_vase).toBe(1);
    expect(pet.workState).toBe('idle');
    expect(pet.bouquetStage).toBeNull();
    expect(pet.carryingItem).toBeNull();
  });

  it('pulls personal spiders over water or distance to owner on a silk thread', () => {
    const sim = new WorldSimulation(42, { sizeChunks: 3, nightMode: false });
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(sim.spawnPoint.x);
    const sz = Math.floor(sim.spawnPoint.z);
    const sy = sim.findSurfaceY(sx, sz);

    const petId = 'zip-pet';
    sim.personalSpiders.set(petId, {
      id: petId,
      ownerId: p.id,
      x: sx + 0.5,
      y: sy,
      z: sz + 0.5,
      yaw: 0,
      color: '#ef5350',
      spiderColor: 'red',
      role: 'play',
      hat: 'pointed',
      locomotion: 'walk',
      rappelAnchor: null,
      happyTimerMs: 0,
      mode: 'follow',
      workState: 'idle',
    });
    p.personalSpiderId = petId;
    p.x = sx + 12.5;
    p.y = sy;
    p.z = sz + 0.5;
    p.onGround = true;

    let sawTethered = false;
    for (let i = 0; i < 60; i++) {
      sim.tick(100);
      const sp = sim.personalSpiders.get(petId)!;
      if (sp.tethered && sp.locomotion === 'tethered') sawTethered = true;
      if (Math.hypot(sp.x - p.x, sp.z - p.z) < 2.2 && !sp.tethered) break;
    }
    const finalSp = sim.personalSpiders.get(petId)!;
    expect(sawTethered).toBe(true);
    expect(Math.hypot(finalSp.x - p.x, finalSp.z - p.z)).toBeLessThan(2.5);
    expect(finalSp.tethered).toBe(false);
    expect(finalSp.locomotion).toBe('walk');
  });

  it('supports combined multi-task orders, one-time silk_fan hiding, and 2x consecutive auto-loop', () => {
    const sim = new WorldSimulation(77, { nightMode: false });
    const p = sim.connectPlayer('p1');
    const flierSp = Array.from(sim.worldSpiders.values()).find((s) => s.role === 'flier')!;
    const flower = SPIDER_COLOR_FLOWER[flierSp.spiderColor!];
    p.x = flierSp.x;
    p.y = flierSp.y;
    p.z = flierSp.z;
    p.inventory[flower] = 1;
    sim.enqueueCommand(p.id, { type: 'feedSpider', spiderId: flierSp.id, flower });
    tickLureComplete(sim);
    const pet = sim.personalSpiders.get(p.personalSpiderId!)!;

    // 1st click on 'rope' -> single run (no loop yet)
    sim.enqueueCommand(p.id, { type: 'commandSpiderWork', task: 'rope' });
    sim.tick(TICK_INTERVAL_MS);
    expect(pet.activeTask).toBe('rope');
    expect(pet.lastOrderedTask).toBe('rope');
    expect(pet.loopWork).toBe(false);

    // 2nd consecutive click on 'rope' -> activates auto-loop immediately while keeping progress!
    sim.enqueueCommand(p.id, { type: 'commandSpiderWork', task: 'rope' });
    sim.tick(TICK_INTERVAL_MS);
    expect(pet.loopWork).toBe(true);

    // Ordering a different task ('silk_balloon') resets loopWork to false
    sim.enqueueCommand(p.id, { type: 'commandSpiderWork', task: 'silk_balloon' });
    sim.tick(TICK_INTERVAL_MS);
    expect(pet.activeTask).toBe('silk_balloon');
    expect(pet.lastOrderedTask).toBe('silk_balloon');
    expect(pet.loopWork).toBe(false);

    // One-time silk_fan: unavailable once owned & rejected by simulation
    expect(isSpiderTaskAvailable('silk_fan', p.inventory)).toBe(true);
    p.inventory.silk_fan = 1;
    expect(isSpiderTaskAvailable('silk_fan', p.inventory)).toBe(false);
    sim.enqueueCommand(p.id, { type: 'commandSpiderWork', task: 'silk_fan' });
    const rej = sim.tick(TICK_INTERVAL_MS);
    expect(rej.some((e) => e.type === 'rejected' && e.action === 'commandSpiderWork')).toBe(true);

    // Release and test artist spider direct color + random paint
    sim.enqueueCommand(p.id, { type: 'releaseSpider' });
    sim.tick(TICK_INTERVAL_MS);
    const artistSp = Array.from(sim.worldSpiders.values()).find((s) => s.role === 'artist')!;
    const aFlower = SPIDER_COLOR_FLOWER[artistSp.spiderColor!];
    p.x = artistSp.x;
    p.y = artistSp.y;
    p.z = artistSp.z;
    p.inventory[aFlower] = 1;
    sim.enqueueCommand(p.id, { type: 'feedSpider', spiderId: artistSp.id, flower: aFlower });
    tickLureComplete(sim);
    const artistPet = sim.personalSpiders.get(p.personalSpiderId!)!;

    sim.enqueueCommand(p.id, { type: 'commandSpiderWork', task: 'paint_blue' });
    sim.tick(TICK_INTERVAL_MS);
    expect(artistPet.resolvedOutputItem).toBe('paint_blue');

    sim.enqueueCommand(p.id, { type: 'commandSpiderWork', task: 'paint_random' });
    sim.tick(TICK_INTERVAL_MS);
    expect(['paint_red', 'paint_yellow', 'paint_blue', 'paint_purple']).toContain(
      artistPet.resolvedOutputItem
    );
  });

  it('organically catches/releases daytime insects and softens falling into gentle gliding with 1..3 helpers', () => {
    const sim = new WorldSimulation(99, { nightMode: false });
    const p = sim.connectPlayer('p1');
    const sx = Math.floor(sim.spawnPoint.x);
    const sz = Math.floor(sim.spawnPoint.z);
    const sy = sim.findSurfaceY(sx, sz);

    // Guarantee daytime insects spawned cleanly
    expect(sim.dayInsects.size).toBeGreaterThanOrEqual(8);

    // Place a matching insect right beside a wild spider -> catches at most 1 and later releases it
    const ws = Array.from(sim.worldSpiders.values()).find((s) => !s.nocturnal)!;
    for (const ins of sim.dayInsects.values()) {
      if (ins.holderKind === 'spider' && ins.holderId === ws.id) {
        ins.holderKind = 'wild';
        ins.holderId = null;
        ins.releaseAtMs = undefined;
      }
    }
    const matchIns = Array.from(sim.dayInsects.values()).find(
      (i) => i.holderKind === 'wild' && i.kind === ws.insectType
    )!;
    matchIns.x = ws.x + 0.5;
    matchIns.z = ws.z + 0.5;
    matchIns.y = ws.y + 0.5;
    matchIns.homeX = ws.x + 0.5;
    matchIns.homeZ = ws.z + 0.5;
    matchIns.homeY = ws.y + 0.5;
    sim.tick(100);
    expect(matchIns.holderKind).toBe('spider');
    expect(matchIns.holderId).toBe(ws.id);

    // After hold duration elapses, spider releases insect gently back to wild
    matchIns.releaseAtMs = 1;
    sim.tick(100);
    expect(matchIns.holderKind).toBe('wild');
    expect(matchIns.holderId).toBeNull();

    // Gentle gliding: compare free-fall speed with 0 vs 1 vs 3 player-held insects
    const allInsects = Array.from(sim.dayInsects.values());
    const measureFallVy = (helperCount: number): number => {
      for (const ins of allInsects) {
        ins.holderKind = 'wild';
        ins.holderId = null;
        ins.releaseAtMs = undefined;
      }
      for (let i = 0; i < Math.min(MAX_PLAYER_INSECTS, helperCount); i++) {
        allInsects[i].holderKind = 'player';
        allInsects[i].holderId = p.id;
        allInsects[i].releaseAtMs = Number.MAX_SAFE_INTEGER;
      }
      p.x = sx + 0.5;
      p.z = sz + 0.5;
      p.y = sy + 10;
      p.vy = -0.5;
      p.onGround = false;
      p.onTrampolineJump = false;
      p.ridingBalloonId = null;
      for (let i = 0; i < 15; i++) sim.tick(50);
      return p.vy;
    };

    const vy0 = measureFallVy(0);
    expect(p.gliding).toBe(false);
    const vy1 = measureFallVy(1);
    expect(p.gliding).toBe(true);
    const vy3 = measureFallVy(3);
    expect(p.gliding).toBe(true);
    // More helpers -> slower, gentler downward descent!
    expect(vy1).toBeGreaterThan(vy0);
    expect(vy3).toBeGreaterThan(vy1);

    // Trampoline bounce stays unaffected (gliding === false)
    p.y = sy + 6;
    p.vy = -2;
    p.onTrampolineJump = true;
    sim.tick(50);
    expect(p.gliding).toBe(false);

    // Player-held insects release back to wild after PLAYER_INSECT_HOLD_MS expires
    allInsects[0].holderKind = 'player';
    allInsects[0].holderId = p.id;
    allInsects[0].releaseAtMs = 1;
    expect(SPIDER_INSECT_HOLD_MS).toBeGreaterThan(0);
    expect(PLAYER_INSECT_HOLD_MS).toBeGreaterThan(SPIDER_INSECT_HOLD_MS);
    sim.tick(100);
    expect(allInsects[0].holderKind).toBe('wild');
  });

  it('escapes a trapped wild spider via silk-cocoon swirl to open surface grass', () => {
    const sim = new WorldSimulation(42, { nightMode: false });
    const ws = Array.from(sim.worldSpiders.values())[0];
    const tx = Math.floor(sim.spawnPoint.x) + 4;
    const tz = Math.floor(sim.spawnPoint.z) + 4;
    const ty = 2;

    // Seal a tiny cave box with solid stone roof around the wild spider
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        for (let y = ty - 1; y <= ty + 2; y++) {
          sim.setBlock(tx + dx, y, tz + dz, 'stone');
        }
      }
    }
    sim.setBlock(tx, ty, tz, 'air');
    sim.setBlock(tx, ty + 1, tz, 'air');

    ws.x = tx + 0.5;
    ws.y = ty;
    ws.z = tz + 0.5;
    ws.trappedMs = 0;
    ws.escapeSwirlMs = 0;

    let sawSwirl = false;
    for (let i = 0; i < 240; i++) {
      sim.tick(100);
      if ((ws.escapeSwirlMs ?? 0) > 0) {
        sawSwirl = true;
        break;
      }
    }
    expect(sawSwirl).toBe(true);
    // Let the 1.8s silk-cocoon swirl finish and relocate the spider to open surface grass
    for (let i = 0; i < 22; i++) {
      sim.tick(100);
    }
    expect(ws.escapeSwirlMs).toBe(0);
    expect(ws.trappedMs).toBe(0);
    expect(ws.y).toBeGreaterThan(ty);
  });
});
