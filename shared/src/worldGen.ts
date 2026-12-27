import {
  BLOCK_PALETTE,
  BLOCK_TO_ID,
  CHUNK_SIZE,
  CHUNK_VOLUME,
  SPIDER_COLORS,
  SPIDER_COLOR_HEX,
  SPIDER_ROLE_HATS,
  SPIDER_ROLE_ORDER,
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
    return BLOCK_PALETTE[id] ?? 'air';
  };

  const baseHeight = 5;
  const centerX = Math.floor(WORLD_WIDTH_X / 2); // 40
  const centerZ = Math.floor(WORLD_WIDTH_Z / 2); // 40

  // Base terrain with gentle meadows, sandy river, and outer stone ridge
  for (let z = 0; z < WORLD_WIDTH_Z; z++) {
    for (let x = 0; x < WORLD_WIDTH_X; x++) {
      const dx = x - centerX;
      const dz = z - centerZ;
      const dist = Math.hypot(dx, dz);

      let h = baseHeight;

      // Gentle 1-block terraces around the starter meadow (great for auto-step-up)
      const wave =
        Math.sin((x + seed * 0.13) * 0.16) * 0.9 +
        Math.cos((z - seed * 0.09) * 0.16) * 0.9;
      if (dist > 12) {
        h = baseHeight + Math.round(wave * 0.8);
      }

      // Outer stone hillside / lookout cliff on the north side (z < 25)
      if (z < 25 && x >= 30 && x <= 50) {
        const rise = Math.min(4, Math.floor((25 - z) * 0.55));
        h = baseHeight + rise;
      }

      // Keep bedrock layer safe
      h = Math.max(2, Math.min(12, h));

      for (let y = 0; y <= h; y++) {
        if (y <= 1) {
          setVoxel(x, y, z, 'stone');
        } else if (z < 24 && x >= 30 && x <= 50 && y >= baseHeight) {
          setVoxel(x, y, z, y === h && z < 21 ? 'grass' : 'stone');
        } else if (y === h) {
          setVoxel(x, y, z, 'grass');
        } else if (y >= h - 2) {
          setVoxel(x, y, z, 'dirt');
        } else {
          setVoxel(x, y, z, 'stone');
        }
      }
    }
  }

  // Charming Sprudelquellen-Becken + Starter-Kanal east of the meadow (x=50..60, z=36..45)
  // Keeps x<=49 completely dry so the central meadow and chasm landing stay dry.
  for (let z = 36; z <= 45; z++) {
    for (let x = 50; x <= 60; x++) {
      for (let y = baseHeight + 1; y < WORLD_HEIGHT; y++) {
        setVoxel(x, y, z, 'air');
      }
      setVoxel(x, baseHeight - 1, z, 'sand');
      setVoxel(x, baseHeight, z, x === 50 || x === 60 || z === 36 || z === 45 ? 'grass' : 'sand');
    }
  }
  // Shallow 3x3 fountain basin (x=51..53, z=38..40)
  for (let z = 38; z <= 40; z++) {
    for (let x = 51; x <= 53; x++) {
      setVoxel(x, baseHeight - 1, z, 'sand');
      setVoxel(x, baseHeight, z, 'air');
    }
  }
  // Single Sprudelquelle flush on stone pedestal at (52, baseHeight, 39)
  setVoxel(52, baseHeight - 1, 39, 'stone');
  setVoxel(52, baseHeight, 39, 'water');
  // 1-block-wide starter sandy canal leading south then east into a tiny 2x2 paddling puddle
  const canalCells: [number, number][] = [
    [52, 41],
    [52, 42],
    [52, 43],
    [53, 43],
    [54, 43],
    [55, 43],
    // Tiny 2x2 paddling puddle at the end
    [56, 42],
    [57, 42],
    [56, 43],
    [57, 43],
  ];
  for (const [cx, cz] of canalCells) {
    setVoxel(cx, baseHeight - 1, cz, 'sand');
    setVoxel(cx, baseHeight, cz, 'air');
  }

  // Spacious flat sunny building meadow near center (33..47, 33..47)
  for (let z = 33; z <= 47; z++) {
    for (let x = 33; x <= 47; x++) {
      for (let y = baseHeight + 1; y < WORLD_HEIGHT; y++) {
        setVoxel(x, y, z, 'air');
      }
      setVoxel(x, baseHeight, z, 'grass');
      setVoxel(x, baseHeight - 1, z, 'dirt');
    }
  }

  // A friendly 1-block stepping terrace right next to spawn
  for (let x = 36; x <= 44; x++) {
    setVoxel(x, baseHeight + 1, 33, 'grass');
  }

  // A 2-block-deep playful mini-chasm west of the meadow (shows edge stop + double-click jump)
  for (let z = 38; z <= 42; z++) {
    for (let x = 27; x <= 28; x++) {
      setVoxel(x, baseHeight, z, 'air');
      setVoxel(x, baseHeight - 1, z, 'air');
      setVoxel(x, baseHeight - 2, z, 'sand');
    }
  }

  // Starter lookout cliff face with ladder on z = 25, x = 40
  const cliffTopY = baseHeight + 4;
  for (let x = 38; x <= 42; x++) {
    for (let y = baseHeight + 1; y <= cliffTopY; y++) {
      for (let z = 22; z <= 24; z++) {
        setVoxel(x, y, z, y === cliffTopY ? 'grass' : 'stone');
      }
    }
    for (let y = cliffTopY + 1; y < WORLD_HEIGHT; y++) {
      for (let z = 22; z <= 24; z++) {
        setVoxel(x, y, z, 'air');
      }
    }
  }
  // Cozy walkable starter cave/tunnel carved into the north cliff (x=33..37, z=21..24)
  for (let x = 33; x <= 37; x++) {
    for (let z = 21; z <= 24; z++) {
      setVoxel(x, baseHeight, z, 'stone');
      setVoxel(x, baseHeight + 1, z, 'air');
      setVoxel(x, baseHeight + 2, z, 'air');
      setVoxel(x, baseHeight + 3, z, 'stone');
      setVoxel(x, baseHeight + 4, z, 'stone');
    }
    // Clear entrance in front of the cave
    setVoxel(x, baseHeight + 1, 25, 'air');
    setVoxel(x, baseHeight + 2, 25, 'air');
  }
  // Clear space in front of ladder
  for (let y = baseHeight + 1; y <= cliffTopY + 2; y++) {
    setVoxel(40, y, 25, 'air');
    setVoxel(40, y, 26, 'air');
  }
  // Ladder climbing up the cliff
  for (let y = baseHeight + 1; y <= cliffTopY; y++) {
    setVoxel(40, y, 25, 'ladder');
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

  // Plant a slim, airy tree (slender wood trunk + narrow translucent leaves canopy)
  const plantTree = (tx: number, tz: number, trunkHeight: number) => {
    const groundY = findSurfaceY(tx, tz);
    if (groundY < 2 || groundY + trunkHeight + 3 >= WORLD_HEIGHT) return;
    if (getVoxel(tx, groundY, tz) !== 'grass') return;

    for (let i = 1; i <= trunkHeight; i++) {
      setVoxel(tx, groundY + i, tz, 'wood');
    }
    const top = groundY + trunkHeight;
    // Lower airy ring: only the 4 orthogonal leaves around the upper trunk
    const sideOffsets: [number, number][] = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const [dx, dz] of sideOffsets) {
      if (getVoxel(tx + dx, top, tz + dz) === 'air') {
        setVoxel(tx + dx, top, tz + dz, 'leaves');
      }
    }
    // Mid crown: slim rounded 3x3 without corners
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (Math.abs(dx) === 1 && Math.abs(dz) === 1) continue;
        if (getVoxel(tx + dx, top + 1, tz + dz) === 'air') {
          setVoxel(tx + dx, top + 1, tz + dz, 'leaves');
        }
      }
    }
    // Slender top tip
    if (getVoxel(tx, top + 2, tz) === 'air') {
      setVoxel(tx, top + 2, tz, 'leaves');
    }
  };

  // Guaranteed starter wood trees nicely spaced around the meadow & hills
  plantTree(47, 32, 3);
  plantTree(32, 48, 3);
  plantTree(31, 31, 4);
  plantTree(46, 49, 3);
  plantTree(21, 41, 3);
  plantTree(62, 38, 4);
  plantTree(58, 29, 3);
  plantTree(20, 27, 3);

  // Additional scattered wood trees using seeded RNG across 80x80 world
  for (let i = 0; i < 28; i++) {
    const tx = 5 + Math.floor(rng() * (WORLD_WIDTH_X - 10));
    const tz = 5 + Math.floor(rng() * (WORLD_WIDTH_Z - 10));
    if (Math.hypot(tx - centerX, tz - centerZ) < 13) continue;
    plantTree(tx, tz, 3 + (rng() < 0.4 ? 1 : 0));
  }

  // Guaranteed vibrant clusters of all 4 flower colors right around the sunny meadow
  const flowerSpots: [number, number, BlockType][] = [
    [35, 36, 'flower_red'],
    [36, 36, 'flower_red'],
    [35, 37, 'flower_red'],
    [44, 36, 'flower_yellow'],
    [45, 36, 'flower_yellow'],
    [44, 37, 'flower_yellow'],
    [35, 44, 'flower_blue'],
    [36, 45, 'flower_blue'],
    [34, 45, 'flower_blue'],
    [44, 44, 'flower_purple'],
    [45, 45, 'flower_purple'],
    [43, 45, 'flower_purple'],
  ];
  for (const [fx, fz, flower] of flowerSpots) {
    const gy = findSurfaceY(fx, fz);
    if (getVoxel(fx, gy, fz) === 'grass' && getVoxel(fx, gy + 1, fz) === 'air') {
      setVoxel(fx, gy + 1, fz, flower);
    }
  }
  const allFlowers: BlockType[] = ['flower_red', 'flower_yellow', 'flower_blue', 'flower_purple'];
  for (let i = 0; i < 55; i++) {
    const fx = 4 + Math.floor(rng() * (WORLD_WIDTH_X - 8));
    const fz = 4 + Math.floor(rng() * (WORLD_WIDTH_Z - 8));
    const gy = findSurfaceY(fx, fz);
    if (getVoxel(fx, gy, fz) === 'grass' && getVoxel(fx, gy + 1, fz) === 'air') {
      setVoxel(fx, gy + 1, fz, allFlowers[i % allFlowers.length]);
    }
  }

  // Place 7 free-roaming spiders spread comfortably around the meadow — 1 for each character role & hat!
  const spiderSpots: [number, number][] = [
    [35, 32],
    [48, 40],
    [32, 46],
    [45, 31],
    [48, 35],
    [38, 48],
    [46, 47],
  ];
  const worldSpiders: WorldSpider[] = SPIDER_ROLE_ORDER.map((role, idx) => {
    const [sx, sz] = spiderSpots[idx % spiderSpots.length];
    const groundY = findSurfaceY(sx, sz);
    const wy = groundY + 1;
    const spiderColor = SPIDER_COLORS[idx % SPIDER_COLORS.length];
    return {
      id: `world-spider-${idx + 1}`,
      x: sx + 0.5,
      y: wy,
      z: sz + 0.5,
      yaw: (idx * 1.1) % (Math.PI * 2),
      homeX: sx + 0.5,
      homeY: wy,
      homeZ: sz + 0.5,
      dropTimerMs: 0,
      spiderColor,
      role,
      hat: SPIDER_ROLE_HATS[role],
      color: SPIDER_COLOR_HEX[spiderColor],
      wanderTarget: null,
      wanderPauseMs: 800 + idx * 350,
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
