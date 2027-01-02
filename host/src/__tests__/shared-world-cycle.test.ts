import { describe, expect, it } from 'vitest';
import {
  CLOUD_DRIFT_INTERVAL_MS,
  DAY_NIGHT_CYCLE_MS,
  DAY_PHASE_DAWN_START,
  DAY_PHASE_DUSK_START,
  FOUNTAIN_STRENGTH_BUDGETS,
  GLOW_MUSHROOM_DURATION_MS,
  MAX_WATER_SOURCES,
  SPIDER_COLOR_FLOWER,
  TICK_INTERVAL_MS,
  WATER_TICK_INTERVAL,
} from '@shared/constants';
import { WorldSimulation } from '@shared/simulation';
import { getMaxWildGlowMushrooms } from '@shared/systems/dayNightSystem';

function tickLureComplete(sim: WorldSimulation) {
  const events = [];
  for (let i = 0; i < 25; i++) {
    events.push(...sim.tick(100));
  }
  return events;
}

describe('WorldSimulation Water, Clouds, Day/Night & Bedtime', () => {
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

    // 3. Ground pit on floor y=2 enforces per-level cap (8 / 18 / 32) by fountain strength
    for (let x = 3; x <= 11; x++) {
      for (let z = 33; z <= 41; z++) {
        for (let y = 1; y <= 6; y++) {
          sim.setBlock(x, y, z, y === 1 || x === 3 || x === 11 || z === 33 || z === 41 ? 'stone' : 'air');
        }
      }
    }
    sim.setBlock(7, 2, 37, 'water');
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

    // Cycle fountain strength 2 -> 3 -> 1 -> 2 and verify exact per-level caps
    p.x = 7.5;
    p.y = 3;
    p.z = 37.5;
    sim.enqueueCommand(p.id, { type: 'interact', x: 7.5, y: 2, z: 37.5, targetType: 'block' });
    for (let i = 0; i < WATER_TICK_INTERVAL * 2; i++) sim.tick(TICK_INTERVAL_MS);
    expect(sim.fountainStrengths.get('7,2,37')).toBe(3);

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

    sim.enqueueCommand(p.id, { type: 'interact', x: 7.5, y: 2, z: 37.5, targetType: 'block' });
    for (let i = 0; i < WATER_TICK_INTERVAL * 2; i++) sim.tick(TICK_INTERVAL_MS);
    expect(sim.fountainStrengths.get('7,2,37')).toBe(1);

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
    expect(typeof sim.nightBalloon!.anchorY).toBe('number');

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

  it('keeps respawned clouds separated without runaway tail-merged mega-clouds', () => {
    const sim = new WorldSimulation(777, { sizeChunks: 3, walkableClouds: true });
    for (let y = 12; y < 24; y++) {
      for (let z = 0; z < sim.worldWidthZ; z++) {
        for (let x = 0; x < sim.worldWidthX; x++) {
          if (sim.getBlock(x, y, z) === 'cloud') sim.setBlock(x, y, z, 'air');
        }
      }
    }

    for (let step = 0; step < 30; step++) {
      sim.tick(CLOUD_DRIFT_INTERVAL_MS);
    }

    const visited = new Set<string>();
    const dirs6: [number, number, number][] = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ];
    let maxSpanX = 0;
    let clusters = 0;
    for (let y = 12; y < 24; y++) {
      for (let z = 0; z < sim.worldWidthZ; z++) {
        for (let x = 0; x < sim.worldWidthX; x++) {
          if (sim.getBlock(x, y, z) !== 'cloud') continue;
          const k = `${x},${y},${z}`;
          if (visited.has(k)) continue;
          clusters++;
          let minX = x;
          let hiX = x;
          const q: [number, number, number][] = [[x, y, z]];
          visited.add(k);
          while (q.length > 0) {
            const [cx, cy, cz] = q.pop()!;
            if (cx < minX) minX = cx;
            if (cx > hiX) hiX = cx;
            for (const [dx, dy, dz] of dirs6) {
              const nx = cx + dx;
              const ny = cy + dy;
              const nz = cz + dz;
              const nk = `${nx},${ny},${nz}`;
              if (!visited.has(nk) && sim.getBlock(nx, ny, nz) === 'cloud') {
                visited.add(nk);
                q.push([nx, ny, nz]);
              }
            }
          }
          const span = hiX - minX + 1;
          if (span > maxSpanX) maxSpanX = span;
        }
      }
    }

    expect(clusters).toBeGreaterThanOrEqual(1);
    expect(maxSpanX).toBeLessThanOrEqual(12);
  });

  it('transitions night balloon through knitting -> serenade lap -> floating cocoons', () => {
    const sim = new WorldSimulation(321, { sizeChunks: 3, nightMode: true });
    sim.dayTime = DAY_PHASE_DUSK_START - 0.002;
    sim.tick(Math.ceil(DAY_NIGHT_CYCLE_MS * 0.005));
    expect(sim.nightBalloon!.phase).toBe('knitting');

    let sawSerenade = false;
    let sawFloating = false;
    for (let i = 0; i < 380; i++) {
      sim.tick(100);
      if (sim.nightBalloon?.phase === 'serenade') {
        sawSerenade = true;
        const sid = sim.nightBalloon.spiderIds[0];
        const sp = sim.worldSpiders.get(sid)!;
        // Participating spiders circle close to the balloon during the serenade lap
        expect(Math.hypot(sp.x - sim.nightBalloon.x, sp.z - sim.nightBalloon.z)).toBeLessThan(8);
      }
      if (sim.nightBalloon?.phase === 'floating') {
        sawFloating = true;
        break;
      }
    }
    expect(sawSerenade).toBe(true);
    expect(sawFloating).toBe(true);

    // Floating night balloon rises high & cocoons hang at widely varied heights (clearly not level!)
    const nb = sim.nightBalloon!;
    const groundY = sim.findSurfaceY(nb.x, nb.z);
    for (let i = 0; i < 140; i++) sim.tick(100);
    expect(nb.y).toBeGreaterThanOrEqual(groundY + 12.5);
    const cocoonHeights = nb.spiderIds.map((id) => sim.worldSpiders.get(id)!.y);
    const distinctRounded = new Set(cocoonHeights.map((y) => Math.round(y * 2)));
    expect(distinctRounded.size).toBeGreaterThanOrEqual(4);
    expect(Math.max(...cocoonHeights) - Math.min(...cocoonHeights)).toBeGreaterThanOrEqual(5.0);
  });

  it('spawns multiple glow mushrooms near players at dusk and scales max cap by world size', () => {
    expect(getMaxWildGlowMushrooms(48, 48)).toBe(8);
    expect(getMaxWildGlowMushrooms(112, 112)).toBe(25);

    const sim = new WorldSimulation(555, { sizeChunks: 7, nightMode: true });
    const p = sim.connectPlayer('p1');
    // Guarantee clean meadow around spawn so near-player spawns always succeed
    const px = Math.floor(p.x);
    const pz = Math.floor(p.z);
    const py = sim.findSurfaceY(px, pz);
    for (let dx = -24; dx <= 24; dx++) {
      for (let dz = -24; dz <= 24; dz++) {
        if (Math.hypot(dx, dz) >= 6 && Math.hypot(dx, dz) <= 22) {
          const x = px + dx;
          const z = pz + dz;
          const gy = sim.findSurfaceY(x, z);
          if (sim.getBlock(x, gy - 1, z) === 'grass' && sim.getBlock(x, gy, z) === 'air') continue;
        }
      }
    }
    void py;

    sim.dayTime = DAY_PHASE_DUSK_START - 0.002;
    sim.tick(Math.ceil(DAY_NIGHT_CYCLE_MS * 0.005));

    const mushrooms: { x: number; y: number; z: number }[] = [];
    for (let y = 1; y < 24; y++) {
      for (let z = 0; z < sim.worldWidthZ; z++) {
        for (let x = 0; x < sim.worldWidthX; x++) {
          if (sim.getBlock(x, y, z) === 'glow_mushroom') {
            mushrooms.push({ x, y, z });
          }
        }
      }
    }
    expect(mushrooms.length).toBeGreaterThanOrEqual(4);
    const nearCount = mushrooms.filter((m) => Math.hypot(m.x + 0.5 - p.x, m.z + 0.5 - p.z) <= 24).length;
    expect(nearCount).toBeGreaterThanOrEqual(2);

    // Dawn clears all wild glow mushrooms cleanly
    sim.dayTime = DAY_PHASE_DAWN_START - 0.002;
    sim.tick(Math.ceil(DAY_NIGHT_CYCLE_MS * 0.005));
    let left = 0;
    for (let y = 1; y < 24; y++) {
      for (let z = 0; z < sim.worldWidthZ; z++) {
        for (let x = 0; x < sim.worldWidthX; x++) {
          if (sim.getBlock(x, y, z) === 'glow_mushroom') left++;
        }
      }
    }
    expect(left).toBe(0);
  });

  it('drops sky fountains as a crisp 1-3-1 cross waterfall and caps ground terraces per level', () => {
    const sim = new WorldSimulation(42, { sizeChunks: 3, walkableClouds: false });
    // Build flat stone floor at y=3 with open air above
    for (let x = 10; x <= 32; x++) {
      for (let z = 10; z <= 32; z++) {
        sim.setBlock(x, 3, z, 'stone');
        for (let y = 4; y <= 16; y++) sim.setBlock(x, y, z, 'air');
      }
    }
    // 1. Sky fountain at (16, 12, 16) with strength 3 still falls as 1-3-1 (+) cross & compact splash!
    sim.setBlock(16, 12, 16, 'water');
    sim.fountainStrengths.set('16,12,16', 3);
    for (let i = 0; i < WATER_TICK_INTERVAL * 2; i++) sim.tick(TICK_INTERVAL_MS);

    // Mid-air cross exists at y=8
    expect(sim.getBlock(16, 8, 16)).toBe('water_flow');
    expect(sim.getBlock(17, 8, 16)).toBe('water_flow');
    expect(sim.getBlock(15, 8, 16)).toBe('water_flow');
    expect(sim.getBlock(16, 8, 17)).toBe('water_flow');
    expect(sim.getBlock(16, 8, 15)).toBe('water_flow');
    // No diagonal/outer mid-air spread
    expect(sim.getBlock(17, 8, 17)).toBe('air');
    expect(sim.getBlock(18, 8, 16)).toBe('air');
    // Compact splash pool on y=4: no spread beyond Manhattan distance 1 from (16, 16)
    expect(sim.getBlock(18, 4, 16)).toBe('air');
    expect(sim.getBlock(16, 4, 18)).toBe('air');

    // 2. Ground fountain at (26, 4, 26) with strength 1 caps level 4 strictly at <= 8 cells
    sim.setBlock(26, 4, 26, 'water');
    sim.fountainStrengths.set('26,4,26', 1);
    for (let i = 0; i < WATER_TICK_INTERVAL * 2; i++) sim.tick(TICK_INTERVAL_MS);
    let level4Count = 0;
    for (let x = 20; x <= 32; x++) {
      for (let z = 20; z <= 32; z++) {
        if (sim.getBlock(x, 4, z) === 'water_flow') level4Count++;
      }
    }
    expect(level4Count).toBeGreaterThan(0);
    expect(level4Count).toBeLessThanOrEqual(FOUNTAIN_STRENGTH_BUDGETS[1]);
  });

  it('supports active diving only on explicit downward input in >=2 deep water and exits cleanly at surface', () => {
    const sim = new WorldSimulation(42, { sizeChunks: 3, walkableClouds: false });
    const p = sim.connectPlayer('p1');
    for (let x = 14; x <= 18; x++) {
      for (let z = 14; z <= 18; z++) {
        const wall = x === 14 || x === 18 || z === 14 || z === 18;
        for (let y = 2; y <= 6; y++) {
          sim.setBlock(x, y, z, y === 2 || wall ? 'stone' : 'air');
        }
      }
    }
    sim.setBlock(16, 5, 16, 'water');
    for (let i = 0; i < WATER_TICK_INTERVAL * 2; i++) sim.tick(TICK_INTERVAL_MS);

    // Floating at surface never auto-dives
    p.x = 16.5;
    p.y = 5.0;
    p.z = 16.5;
    p.diving = false;
    p.onGround = true;
    for (let i = 0; i < 10; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.inWater).toBe(true);
    expect(Boolean(p.diving)).toBe(false);
    expect(p.submerged).toBe(false);

    // Explicit downward input enters diving mode and descends smoothly
    sim.enqueueCommand(p.id, { type: 'move3d', dx: 0, dy: -1, dz: 0 });
    for (let i = 0; i < 12; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.diving).toBe(true);
    expect(p.y).toBeLessThan(4.6);

    // Ascending back to the top surface exits diving cleanly
    sim.enqueueCommand(p.id, { type: 'move3d', dx: 0, dy: 1, dz: 0 });
    for (let i = 0; i < 25; i++) sim.tick(TICK_INTERVAL_MS);
    expect(p.diving).toBe(false);
    expect(p.submerged).toBe(false);
    expect(p.y).toBeGreaterThanOrEqual(4.9);
  });

  it('allows replacing water_flow with blocks while protecting water fountain sources until mined', () => {
    const sim = new WorldSimulation(42, { sizeChunks: 3, walkableClouds: false });
    const p = sim.connectPlayer('p1');
    p.inventory.stone = 5;
    const sx = Math.floor(sim.spawnPoint.x) + 3;
    const sy = sim.findSurfaceY(sx, Math.floor(sim.spawnPoint.z));
    const sz = Math.floor(sim.spawnPoint.z);
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        sim.setBlock(sx + dx, sy - 1, sz + dz, 'stone');
        sim.setBlock(sx + dx, sy, sz + dz, 'air');
      }
    }
    sim.setBlock(sx, sy, sz, 'water');
    for (let i = 0; i < WATER_TICK_INTERVAL * 2; i++) sim.tick(TICK_INTERVAL_MS);
    expect(sim.getBlock(sx + 1, sy, sz)).toBe('water_flow');

    p.x = sx + 0.5;
    p.y = sy + 1;
    p.z = sz + 1.5;

    // Cannot overwrite water source without mining it first
    const srcCheck = sim.canPlaceBlock(p.id, sx, sy, sz, 'stone');
    expect(srcCheck.ok).toBe(false);
    // Flowing water CAN be replaced with stone
    const flowCheck = sim.canPlaceBlock(p.id, sx + 1, sy, sz, 'stone');
    expect(flowCheck.ok).toBe(true);
  });

  it('fills tightly enclosed multi-layer basins completely including deeper layers and spout-fed pools', () => {
    const sim = new WorldSimulation(42, { sizeChunks: 3, walkableClouds: false });
    // Clear test arena
    for (let x = 2; x <= 40; x++) {
      for (let z = 2; z <= 40; z++) {
        for (let y = 1; y <= 10; y++) {
          sim.setBlock(x, y, z, y === 1 ? 'stone' : 'air');
        }
      }
    }

    // 1. Deep enclosed 3x3 diving pool (4 blocks deep: y=2..5) even at strength 1
    for (let x = 4; x <= 8; x++) {
      for (let z = 4; z <= 8; z++) {
        const isWall = x === 4 || x === 8 || z === 4 || z === 8;
        for (let y = 2; y <= 5; y++) {
          sim.setBlock(x, y, z, isWall ? 'stone' : 'air');
        }
      }
    }
    sim.setBlock(6, 5, 6, 'water');
    sim.fountainStrengths.set('6,5,6', 1);
    for (let i = 0; i < WATER_TICK_INTERVAL * 2; i++) sim.tick(TICK_INTERVAL_MS);

    let pool3x3Flow = 0;
    for (let x = 5; x <= 7; x++) {
      for (let z = 5; z <= 7; z++) {
        for (let y = 2; y <= 5; y++) {
          if (x === 6 && y === 5 && z === 6) continue;
          expect(sim.getBlock(x, y, z)).toBe('water_flow');
          pool3x3Flow++;
        }
      }
    }
    expect(pool3x3Flow).toBe(3 * 3 * 4 - 1);

    // 2. Deep enclosed 5x5 pool (3 blocks deep: y=2..4) at default strength 2
    for (let x = 12; x <= 18; x++) {
      for (let z = 4; z <= 10; z++) {
        const isWall = x === 12 || x === 18 || z === 4 || z === 10;
        for (let y = 2; y <= 4; y++) {
          sim.setBlock(x, y, z, isWall ? 'stone' : 'air');
        }
      }
    }
    sim.setBlock(15, 4, 7, 'water');
    for (let i = 0; i < WATER_TICK_INTERVAL * 2; i++) sim.tick(TICK_INTERVAL_MS);

    let pool5x5Flow = 0;
    for (let x = 13; x <= 17; x++) {
      for (let z = 5; z <= 9; z++) {
        for (let y = 2; y <= 4; y++) {
          if (x === 15 && y === 4 && z === 7) continue;
          expect(sim.getBlock(x, y, z)).toBe('water_flow');
          pool5x5Flow++;
        }
      }
    }
    expect(pool5x5Flow).toBe(5 * 5 * 3 - 1);

    // 3. Spout above a sunken enclosed 3x3 basin (y=2..4 walled, source at y=6)
    for (let x = 22; x <= 26; x++) {
      for (let z = 4; z <= 8; z++) {
        const isWall = x === 22 || x === 26 || z === 4 || z === 8;
        for (let y = 2; y <= 4; y++) {
          sim.setBlock(x, y, z, isWall ? 'stone' : 'air');
        }
      }
    }
    sim.setBlock(24, 6, 6, 'water');
    for (let i = 0; i < WATER_TICK_INTERVAL * 2; i++) sim.tick(TICK_INTERVAL_MS);

    let sunkenFlow = 0;
    for (let x = 23; x <= 25; x++) {
      for (let z = 5; z <= 7; z++) {
        for (let y = 2; y <= 4; y++) {
          expect(sim.getBlock(x, y, z)).toBe('water_flow');
          sunkenFlow++;
        }
      }
    }
    expect(sunkenFlow).toBe(3 * 3 * 3);

    // 4. Breaching top wall of 3x3 pool breaks top enclosure while keeping deeper walled layers full
    sim.setBlock(6, 5, 4, 'air');
    for (let i = 0; i < WATER_TICK_INTERVAL * 2; i++) sim.tick(TICK_INTERVAL_MS);
    expect(sim.getBlock(5, 5, 5)).toBe('air');
    for (let x = 5; x <= 7; x++) {
      for (let z = 5; z <= 7; z++) {
        for (let y = 2; y <= 4; y++) {
          expect(sim.getBlock(x, y, z)).toBe('water_flow');
        }
      }
    }
  });
});
