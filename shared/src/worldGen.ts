import {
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
    const names: BlockType[] = [
      'air',
      'grass',
      'dirt',
      'sand',
      'stone',
      'water',
      'wood',
      'ladder',
      'water_flow',
      'flower_red',
      'flower_yellow',
      'flower_blue',
      'flower_purple',
      'rope',
      'web_trampoline',
      'sleeping_bag',
      'leaves',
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

      for (let y = 0; y <= h; y++) {
        if (y <= 1) {
          setVoxel(x, y, z, 'stone');
        } else if (z < 14 && x >= 16 && x <= 32 && y >= baseHeight) {
          setVoxel(x, y, z, y === h && z < 11 ? 'grass' : 'stone');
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

  // Charming Sprudelquellen-Becken + Starter-Kanal east of the meadow (x=31..38, z=22..29)
  // Keeps x<=30 completely dry so the central meadow and chasm landing stay dry.
  for (let z = 22; z <= 29; z++) {
    for (let x = 31; x <= 38; x++) {
      for (let y = baseHeight + 1; y < WORLD_HEIGHT; y++) {
        setVoxel(x, y, z, 'air');
      }
      setVoxel(x, baseHeight - 1, z, 'sand');
      setVoxel(x, baseHeight, z, x === 31 || x === 38 || z === 22 || z === 29 ? 'grass' : 'sand');
    }
  }
  // Shallow 3x3 fountain basin (x=32..34, z=23..25)
  for (let z = 23; z <= 25; z++) {
    for (let x = 32; x <= 34; x++) {
      setVoxel(x, baseHeight - 1, z, 'sand');
      setVoxel(x, baseHeight, z, 'air');
    }
  }
  // Single Sprudelquelle flush on stone pedestal at (33, baseHeight, 24)
  setVoxel(33, baseHeight - 1, 24, 'stone');
  setVoxel(33, baseHeight, 24, 'water');
  // 1-block-wide starter sandy canal leading south then east into a tiny 2x2 paddling puddle
  const canalCells: [number, number][] = [
    [33, 26],
    [33, 27],
    [33, 28],
    [34, 28],
    [35, 28],
    // Tiny 2x2 paddling puddle at the end
    [36, 27],
    [37, 27],
    [36, 28],
    [37, 28],
  ];
  for (const [cx, cz] of canalCells) {
    setVoxel(cx, baseHeight - 1, cz, 'sand');
    setVoxel(cx, baseHeight, cz, 'air');
  }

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

  // Guaranteed starter wood trees near meadow
  plantTree(28, 20, 3);
  plantTree(20, 29, 3);
  plantTree(19, 19, 4);
  plantTree(27, 29, 3);
  plantTree(13, 25, 3);
  plantTree(36, 24, 4);
  plantTree(37, 17, 3);
  plantTree(12, 16, 3);

  // Additional scattered wood trees using seeded RNG
  for (let i = 0; i < 12; i++) {
    const tx = 4 + Math.floor(rng() * (WORLD_WIDTH_X - 8));
    const tz = 4 + Math.floor(rng() * (WORLD_WIDTH_Z - 8));
    if (Math.hypot(tx - centerX, tz - centerZ) < 10) continue;
    plantTree(tx, tz, 3 + (rng() < 0.4 ? 1 : 0));
  }

  // Guaranteed vibrant clusters of all 4 flower colors right around the sunny meadow
  const flowerSpots: [number, number, BlockType][] = [
    [21, 22, 'flower_red'],
    [22, 22, 'flower_red'],
    [21, 23, 'flower_red'],
    [26, 22, 'flower_yellow'],
    [27, 22, 'flower_yellow'],
    [26, 23, 'flower_yellow'],
    [22, 26, 'flower_blue'],
    [23, 27, 'flower_blue'],
    [21, 27, 'flower_blue'],
    [26, 26, 'flower_purple'],
    [27, 27, 'flower_purple'],
    [25, 27, 'flower_purple'],
  ];
  for (const [fx, fz, flower] of flowerSpots) {
    const gy = findSurfaceY(fx, fz);
    if (getVoxel(fx, gy, fz) === 'grass' && getVoxel(fx, gy + 1, fz) === 'air') {
      setVoxel(fx, gy + 1, fz, flower);
    }
  }
  const allFlowers: BlockType[] = ['flower_red', 'flower_yellow', 'flower_blue', 'flower_purple'];
  for (let i = 0; i < 28; i++) {
    const fx = 4 + Math.floor(rng() * (WORLD_WIDTH_X - 8));
    const fz = 4 + Math.floor(rng() * (WORLD_WIDTH_Z - 8));
    const gy = findSurfaceY(fx, fz);
    if (getVoxel(fx, gy, fz) === 'grass' && getVoxel(fx, gy + 1, fz) === 'air') {
      setVoxel(fx, gy + 1, fz, allFlowers[i % allFlowers.length]);
    }
  }

  // Place 7 free-roaming spiders near the meadow — 1 for each character role & hat!
  const spiderSpots: [number, number][] = [
    [22, 18],
    [29, 25],
    [18, 28],
    [26, 17],
    [29, 21],
    [23, 29],
    [28, 30],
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
