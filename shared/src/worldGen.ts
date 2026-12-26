import {
  BLOCK_TO_ID,
  CHUNK_SIZE,
  CHUNK_VOLUME,
  WORLD_CHUNKS_X,
  WORLD_CHUNKS_Z,
  WORLD_HEIGHT,
  WORLD_WIDTH_X,
  WORLD_WIDTH_Z,
} from './constants';
import type { BlockType, ChunkData, WorldSpider } from './types';

/** Deterministic seeded PRNG (mulberry32). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function chunkIndex(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

export function voxelIndex(lx: number, y: number, lz: number): number {
  return (y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx;
}

export interface GeneratedWorld {
  seed: number;
  chunks: Map<string, ChunkData>;
  worldSpiders: WorldSpider[];
  spawnPoint: { x: number; y: number; z: number };
}

export function generateStarterWorld(seed: number): GeneratedWorld {
  const rng = mulberry32(seed);
  const chunks = new Map<string, ChunkData>();

  for (let cz = 0; cz < WORLD_CHUNKS_Z; cz++) {
    for (let cx = 0; cx < WORLD_CHUNKS_X; cx++) {
      chunks.set(chunkIndex(cx, cz), {
        cx,
        cz,
        blocks: new Uint8Array(CHUNK_VOLUME),
      });
    }
  }

  const setVoxel = (x: number, y: number, z: number, block: BlockType) => {
    if (x < 0 || x >= WORLD_WIDTH_X || z < 0 || z >= WORLD_WIDTH_Z || y < 0 || y >= WORLD_HEIGHT) {
      return;
    }
    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);
    const lx = x - cx * CHUNK_SIZE;
    const lz = z - cz * CHUNK_SIZE;
    const chunk = chunks.get(chunkIndex(cx, cz));
    if (!chunk) return;
    chunk.blocks[voxelIndex(lx, y, lz)] = BLOCK_TO_ID[block];
  };

  const getVoxel = (x: number, y: number, z: number): BlockType => {
    if (x < 0 || x >= WORLD_WIDTH_X || z < 0 || z >= WORLD_WIDTH_Z || y < 0 || y >= WORLD_HEIGHT) {
      return 'air';
    }
    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);
    const lx = x - cx * CHUNK_SIZE;
    const lz = z - cz * CHUNK_SIZE;
    const chunk = chunks.get(chunkIndex(cx, cz));
    if (!chunk) return 'air';
    const id = chunk.blocks[voxelIndex(lx, y, lz)];
    const names: BlockType[] = [
      'air',
      'grass',
      'dirt',
      'sand',
      'stone',
      'water',
      'rubber_tree',
      'wood',
      'ladder',
      'water_flow',
    ];
    return names[id] ?? 'air';
  };

  const baseHeight = 5;
  const centerX = 24;
  const centerZ = 24;

  // Base terrain with gentle meadows, sandy river, and outer stone ridge
  for (let z = 0; z < WORLD_WIDTH_Z; z++) {
    for (let x = 0; x < WORLD_WIDTH_X; x++) {
      const dx = x - centerX;
      const dz = z - centerZ;
      const dist = Math.hypot(dx, dz);

      let h = baseHeight;

      // Gentle 1-block terraces around the starter meadow (great for auto-step-up)
      const wave =
        Math.sin((x + seed * 0.13) * 0.18) * 0.9 +
        Math.cos((z - seed * 0.09) * 0.18) * 0.9;
      if (dist > 7) {
        h = baseHeight + Math.round(wave * 0.8);
      }

      // Outer stone hillside / lookout cliff on the north side (z < 16)
      if (z < 15 && x >= 16 && x <= 32) {
        const rise = Math.min(4, Math.floor((15 - z) * 0.55));
        h = baseHeight + rise;
      }

      // Keep bedrock layer safe
      h = Math.max(2, Math.min(12, h));

      // Sandy stream meandering east of center
      const streamCenter = 31 + Math.round(Math.sin(z * 0.18) * 2.5);
      const isStream = Math.abs(x - streamCenter) <= 1 && z >= 8 && z <= 42;
      const isBank = !isStream && Math.abs(x - streamCenter) <= 2 && z >= 7 && z <= 43;

      for (let y = 0; y <= h; y++) {
        if (y <= 1) {
          setVoxel(x, y, z, 'stone');
        } else if (z < 14 && x >= 16 && x <= 32 && y >= baseHeight) {
          setVoxel(x, y, z, y === h && z < 11 ? 'grass' : 'stone');
        } else if (isStream && y >= baseHeight - 1) {
          if (y === baseHeight - 1) setVoxel(x, y, z, 'sand');
        } else if (y === h) {
          setVoxel(x, y, z, isBank ? 'sand' : 'grass');
        } else if (y >= h - 2) {
          setVoxel(x, y, z, isBank ? 'sand' : 'dirt');
        } else {
          setVoxel(x, y, z, 'stone');
        }
      }

      if (isStream) {
        // Carve sandy channel; only 3 source blocks at the north head feed flowing water + pond
        setVoxel(x, baseHeight - 1, z, 'sand');
        setVoxel(x, baseHeight, z, 'air');
      }
    }
  }

  // Deep swimming & diving pond east of the meadow (4x4, 3 blocks deep: y=3,4,5 inside sandy rim)
  for (let z = 22; z <= 27; z++) {
    for (let x = 30; x <= 35; x++) {
      const isEdge = z === 22 || z === 27 || x === 30 || x === 35;
      if (isEdge) {
        if (z === 22 && x === 32) {
          // Waterfall entry channel
          setVoxel(x, baseHeight - 1, z, 'sand');
          setVoxel(x, baseHeight, z, 'water_flow');
        } else {
          setVoxel(x, baseHeight, z, 'sand');
          setVoxel(x, baseHeight - 1, z, 'sand');
        }
      } else {
        setVoxel(x, 2, z, 'sand');
        setVoxel(x, 3, z, 'water_flow');
        setVoxel(x, 4, z, 'water_flow');
        setVoxel(x, 5, z, 'water_flow');
      }
    }
  }
  // Elevated waterfall spring (3 total water sources: 1 spring + 2 pond sources)
  setVoxel(32, baseHeight, 21, 'stone');
  setVoxel(31, baseHeight + 1, 21, 'sand');
  setVoxel(33, baseHeight + 1, 21, 'sand');
  setVoxel(32, baseHeight + 1, 20, 'sand');
  setVoxel(32, baseHeight + 1, 21, 'water');
  // Pond sources keeping the entire 4x4 pond permanently full & calm at equilibrium
  setVoxel(32, baseHeight, 24, 'water');
  setVoxel(33, baseHeight, 25, 'water');

  // Flat sunny building meadow near center (20..28, 20..28)
  for (let z = 20; z <= 28; z++) {
    for (let x = 20; x <= 28; x++) {
      for (let y = baseHeight + 1; y < WORLD_HEIGHT; y++) {
        setVoxel(x, y, z, 'air');
      }
      setVoxel(x, baseHeight, z, 'grass');
      setVoxel(x, baseHeight - 1, z, 'dirt');
    }
  }

  // A friendly 1-block stepping terrace right next to spawn
  for (let x = 21; x <= 25; x++) {
    setVoxel(x, baseHeight + 1, 20, 'grass');
  }

  // A 2-block-deep playful mini-chasm (shows edge stop + double-click jump)
  for (let z = 23; z <= 26; z++) {
    for (let x = 16; x <= 17; x++) {
      setVoxel(x, baseHeight, z, 'air');
      setVoxel(x, baseHeight - 1, z, 'air');
      setVoxel(x, baseHeight - 2, z, 'sand');
    }
  }

  // Starter lookout cliff face with ladder on z = 15, x = 24
  const cliffTopY = baseHeight + 4;
  for (let x = 22; x <= 26; x++) {
    for (let y = baseHeight + 1; y <= cliffTopY; y++) {
      for (let z = 12; z <= 14; z++) {
        setVoxel(x, y, z, y === cliffTopY ? 'grass' : 'stone');
      }
    }
    for (let y = cliffTopY + 1; y < WORLD_HEIGHT; y++) {
      for (let z = 12; z <= 14; z++) {
        setVoxel(x, y, z, 'air');
      }
    }
  }
  // Cozy walkable starter cave/tunnel carved into the north cliff (x=18..21, z=11..14)
  for (let x = 18; x <= 21; x++) {
    for (let z = 11; z <= 14; z++) {
      setVoxel(x, baseHeight, z, 'stone');
      setVoxel(x, baseHeight + 1, z, 'air');
      setVoxel(x, baseHeight + 2, z, 'air');
      setVoxel(x, baseHeight + 3, z, 'stone');
      setVoxel(x, baseHeight + 4, z, 'stone');
    }
    // Clear entrance in front of the cave
    setVoxel(x, baseHeight + 1, 15, 'air');
    setVoxel(x, baseHeight + 2, 15, 'air');
  }
  // Clear space in front of ladder
  for (let y = baseHeight + 1; y <= cliffTopY + 2; y++) {
    setVoxel(24, y, 15, 'air');
    setVoxel(24, y, 16, 'air');
  }
  // Ladder climbing up the cliff
  for (let y = baseHeight + 1; y <= cliffTopY; y++) {
    setVoxel(24, y, 15, 'ladder');
  }

  // Helper to find top solid surface y
  const findSurfaceY = (x: number, z: number): number => {
    for (let y = WORLD_HEIGHT - 1; y >= 0; y--) {
      const b = getVoxel(x, y, z);
      if (b !== 'air' && b !== 'water' && b !== 'water_flow' && b !== 'ladder') {
        return y;
      }
    }
    return baseHeight;
  };

  // Plant a tree (wood or rubber_tree)
  const plantTree = (tx: number, tz: number, type: 'wood' | 'rubber_tree', trunkHeight: number) => {
    const groundY = findSurfaceY(tx, tz);
    if (groundY < 2 || groundY + trunkHeight + 3 >= WORLD_HEIGHT) return;
    if (getVoxel(tx, groundY, tz) !== 'grass') return;

    for (let i = 1; i <= trunkHeight; i++) {
      setVoxel(tx, groundY + i, tz, type);
    }
    const top = groundY + trunkHeight;
    for (let dy = 0; dy <= 2; dy++) {
      const r = dy === 2 ? 1 : 2;
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) === 2 && Math.abs(dz) === 2 && dy === 0) continue;
          if (dx === 0 && dz === 0 && dy === 0) continue;
          const bx = tx + dx;
          const by = top + dy;
          const bz = tz + dz;
          if (getVoxel(bx, by, bz) === 'air') {
            setVoxel(bx, by, bz, type);
          }
        }
      }
    }
  };

  // Guaranteed starter trees near meadow (wood + rubber trees)
  plantTree(28, 20, 'rubber_tree', 3);
  plantTree(20, 29, 'rubber_tree', 3);
  plantTree(19, 19, 'wood', 4);
  plantTree(27, 29, 'wood', 3);
  plantTree(13, 25, 'rubber_tree', 3);
  plantTree(36, 24, 'wood', 4);
  plantTree(37, 17, 'rubber_tree', 3);
  plantTree(12, 16, 'wood', 3);

  // Additional scattered trees using seeded RNG
  for (let i = 0; i < 12; i++) {
    const tx = 4 + Math.floor(rng() * (WORLD_WIDTH_X - 8));
    const tz = 4 + Math.floor(rng() * (WORLD_WIDTH_Z - 8));
    if (Math.hypot(tx - centerX, tz - centerZ) < 10) continue;
    const type: 'wood' | 'rubber_tree' = rng() < 0.45 ? 'rubber_tree' : 'wood';
    plantTree(tx, tz, type, 3 + (rng() < 0.4 ? 1 : 0));
  }

  // Place 3 friendly Web/World Spiders near accessible spots so kids find silk balls quickly
  const spiderSpots: [number, number][] = [
    [22, 18],
    [29, 25],
    [18, 28],
  ];
  const worldSpiders: WorldSpider[] = spiderSpots.map(([sx, sz], idx) => {
    const groundY = findSurfaceY(sx, sz);
    const wy = Math.min(WORLD_HEIGHT - 3, groundY + 2.3);
    return {
      id: `world-spider-${idx + 1}`,
      x: sx + 0.5,
      y: wy,
      z: sz + 0.5,
      homeX: sx + 0.5,
      homeY: wy,
      homeZ: sz + 0.5,
      dropTimerMs: 2500 + idx * 1800,
    };
  });

  return {
    seed,
    chunks,
    worldSpiders,
    spawnPoint: {
      x: centerX + 0.5,
      y: baseHeight + 1,
      z: centerZ + 0.5,
    },
  };
}
