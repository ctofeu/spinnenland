import {
  BLOCK_PALETTE,
  BLOCK_TO_ID,
  CHUNK_SIZE,
  CHUNK_VOLUME,
  DAY_INSECT_TYPES,
  DAY_SPIDER_ROLES,
  SPIDER_COLORS,
  SPIDER_COLOR_HEX,
  SPIDER_ROLE_HATS,
  SPIDER_ROLE_ORDER,
  WORLD_CHUNKS_X,
  WORLD_HEIGHT,
  clampWorldChunks,
} from './constants';
import type { BlockType, ChunkData, WorldGenOptions, WorldSpider } from './types';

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

export interface WorldLandmarks {
  fountain: { x: number; y: number; z: number };
  canalEnd: { x: number; y: number; z: number };
  wadingRim: { x: number; y: number; z: number };
  wadingTarget: { x: number; y: number; z: number };
  cave: { x: number; y: number; z: number; entranceX: number; entranceZ: number };
  redFlower: { x: number; y: number; z: number };
}

export interface GeneratedWorld {
  seed: number;
  worldChunksX: number;
  worldChunksZ: number;
  walkableClouds: boolean;
  chunks: Map<string, ChunkData>;
  worldSpiders: WorldSpider[];
  spawnPoint: { x: number; y: number; z: number };
  landmarks: WorldLandmarks;
}

export function generateStarterWorld(seed: number, options: WorldGenOptions = {}): GeneratedWorld {
  const rng = mulberry32(seed);
  const worldChunksX = clampWorldChunks(options.sizeChunks ?? WORLD_CHUNKS_X);
  const worldChunksZ = worldChunksX;
  const worldWidthX = worldChunksX * CHUNK_SIZE;
  const worldWidthZ = worldChunksZ * CHUNK_SIZE;
  const walkableClouds = options.walkableClouds ?? true;
  const chunks = new Map<string, ChunkData>();

  for (let cz = 0; cz < worldChunksZ; cz++) {
    for (let cx = 0; cx < worldChunksX; cx++) {
      chunks.set(chunkIndex(cx, cz), {
        cx,
        cz,
        blocks: new Uint8Array(CHUNK_VOLUME),
      });
    }
  }

  const setVoxel = (x: number, y: number, z: number, block: BlockType) => {
    if (x < 0 || x >= worldWidthX || z < 0 || z >= worldWidthZ || y < 0 || y >= WORLD_HEIGHT) {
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
    if (x < 0 || x >= worldWidthX || z < 0 || z >= worldWidthZ || y < 0 || y >= WORLD_HEIGHT) {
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
  const centerX = Math.floor(worldWidthX / 2);
  const centerZ = Math.floor(worldWidthZ / 2);

  // Rotate landmark layout by 0/90/180/270 deg based on seed so every world feels fresh!
  const rot = Math.floor(rng() * 4);
  const toWorld = (lx: number, lz: number): [number, number] => {
    if (rot === 1) return [centerX - lz, centerZ + lx];
    if (rot === 2) return [centerX - lx, centerZ - lz];
    if (rot === 3) return [centerX + lz, centerZ - lx];
    return [centerX + lx, centerZ + lz];
  };
  const setLocal = (lx: number, y: number, lz: number, block: BlockType) => {
    const [wx, wz] = toWorld(lx, lz);
    setVoxel(wx, y, wz, block);
  };
  const getLocal = (lx: number, y: number, lz: number): BlockType => {
    const [wx, wz] = toWorld(lx, lz);
    return getVoxel(wx, y, wz);
  };

  const isCompact = worldChunksX <= 3;
  const meadowHalf = isCompact ? 4 : 7;
  const wavePhaseA = (seed % 97) * 0.07;
  const wavePhaseB = (seed % 61) * 0.09;
  const waveFreq = 0.14 + (rng() * 0.06);

  // Base terrain with gentle meadows, seed-varied rolling hills, and natural outer framing
  for (let z = 0; z < worldWidthZ; z++) {
    for (let x = 0; x < worldWidthX; x++) {
      const dx = x - centerX;
      const dz = z - centerZ;
      const dist = Math.hypot(dx, dz);

      let h = baseHeight;
      const wave =
        Math.sin((x * waveFreq) + wavePhaseA) * 1.05 +
        Math.cos((z * waveFreq) - wavePhaseB) * 1.05;
      if (dist > meadowHalf + 4) {
        h = baseHeight + Math.round(wave * 0.85);
      }

      // Soft natural sandy shore / low ridge near outer 3 blocks
      const edgeDist = Math.min(x, z, worldWidthX - 1 - x, worldWidthZ - 1 - z);
      const isOuterBorder = edgeDist <= 2;
      if (isOuterBorder) {
        h = baseHeight + (edgeDist === 0 ? 2 : 1);
      }

      h = Math.max(2, Math.min(12, h));

      for (let y = 0; y <= h; y++) {
        if (y <= 1) {
          setVoxel(x, y, z, 'stone');
        } else if (y === h) {
          setVoxel(x, y, z, edgeDist <= 1 && rng() < 0.25 ? 'sand' : 'grass');
        } else if (y >= h - 2) {
          setVoxel(x, y, z, 'dirt');
        } else {
          setVoxel(x, y, z, 'stone');
        }
      }
    }
  }

  // Spacious flat sunny central building meadow
  for (let lz = -meadowHalf; lz <= meadowHalf; lz++) {
    for (let lx = -meadowHalf; lx <= meadowHalf; lx++) {
      for (let y = baseHeight + 1; y < WORLD_HEIGHT; y++) {
        setLocal(lx, y, lz, 'air');
      }
      setLocal(lx, baseHeight, lz, 'grass');
      setLocal(lx, baseHeight - 1, lz, 'dirt');
    }
  }

  // Friendly 1-block stepping terrace right next to spawn meadow
  for (let lx = -(meadowHalf - 3); lx <= meadowHalf - 3; lx++) {
    setLocal(lx, baseHeight + 1, -meadowHalf, 'grass');
  }

  // Playful 2-block-deep mini-chasm (shows edge stop + double-click jump)
  const chasmX0 = isCompact ? -8 : -13;
  const chasmX1 = chasmX0 + 1;
  const chasmZ0 = isCompact ? -1 : -2;
  const chasmZ1 = isCompact ? 2 : 2;
  for (let lz = chasmZ0; lz <= chasmZ1; lz++) {
    for (let lx = chasmX0; lx <= chasmX1; lx++) {
      setLocal(lx, baseHeight, lz, 'air');
      setLocal(lx, baseHeight - 1, lz, 'air');
      setLocal(lx, baseHeight - 2, lz, 'sand');
    }
  }

  // North-side (rotated by seed) lookout cliff with ladder + walkable starter cave/tunnel
  const cliffZBack = isCompact ? -14 : -19;
  const cliffZFront = isCompact ? -11 : -16;
  const cliffTopY = baseHeight + 4;
  // Soft stone hillside surrounding the cliff & cave
  for (let lz = cliffZBack - 2; lz <= cliffZFront + 1; lz++) {
    for (let lx = -10; lx <= 10; lx++) {
      const distBack = Math.max(0, cliffZFront + 1 - lz);
      const hillH = Math.min(cliffTopY, baseHeight + Math.floor(distBack * 0.75));
      for (let y = baseHeight; y <= hillH; y++) {
        setLocal(lx, y, lz, y === hillH && lz < cliffZBack ? 'grass' : 'stone');
      }
      for (let y = hillH + 1; y < WORLD_HEIGHT; y++) {
        setLocal(lx, y, lz, 'air');
      }
    }
  }
  // Flat lookout cliff platform with ladder at lx = 0
  for (let lx = -2; lx <= 2; lx++) {
    for (let lz = cliffZFront - 2; lz <= cliffZFront; lz++) {
      for (let y = baseHeight + 1; y <= cliffTopY; y++) {
        setLocal(lx, y, lz, y === cliffTopY ? 'grass' : 'stone');
      }
      for (let y = cliffTopY + 1; y < WORLD_HEIGHT; y++) {
        setLocal(lx, y, lz, 'air');
      }
    }
  }
  // Walkable starter cave/tunnel carved into the cliff at lx = -7..-3
  const caveX0 = isCompact ? -6 : -7;
  const caveX1 = isCompact ? -3 : -3;
  const caveZ0 = cliffZFront - 3;
  const caveZ1 = cliffZFront;
  for (let lx = caveX0; lx <= caveX1; lx++) {
    for (let lz = caveZ0; lz <= caveZ1; lz++) {
      setLocal(lx, baseHeight, lz, 'stone');
      setLocal(lx, baseHeight + 1, lz, 'air');
      setLocal(lx, baseHeight + 2, lz, 'air');
      setLocal(lx, baseHeight + 3, lz, 'stone');
      setLocal(lx, baseHeight + 4, lz, 'stone');
    }
    setLocal(lx, baseHeight + 1, caveZ1 + 1, 'air');
    setLocal(lx, baseHeight + 2, caveZ1 + 1, 'air');
  }
  // Clear space in front of cliff & hang a climbable rope from the cliff rim
  for (let y = baseHeight + 1; y <= cliffTopY + 2; y++) {
    setLocal(0, y, cliffZFront + 1, 'air');
    setLocal(0, y, cliffZFront + 2, 'air');
  }
  for (let y = baseHeight + 1; y <= cliffTopY; y++) {
    setLocal(0, y, cliffZFront + 1, 'rope');
  }

  // Sprudelquellen-Becken + Starter-Kanal east (rotated by seed) of the meadow
  const basinX0 = isCompact ? 7 : 10;
  const basinZ0 = isCompact ? -3 : -4;
  const basinW = isCompact ? 7 : 10;
  const basinH = isCompact ? 7 : 9;
  for (let lz = basinZ0; lz <= basinZ0 + basinH; lz++) {
    for (let lx = basinX0; lx <= basinX0 + basinW; lx++) {
      for (let y = baseHeight + 1; y < WORLD_HEIGHT; y++) {
        setLocal(lx, y, lz, 'air');
      }
      setLocal(lx, baseHeight - 1, lz, 'sand');
      const isRim =
        lx === basinX0 || lx === basinX0 + basinW || lz === basinZ0 || lz === basinZ0 + basinH;
      setLocal(lx, baseHeight, lz, isRim ? 'grass' : 'sand');
    }
  }
  // Shallow 3x3 fountain basin
  const ftnX = basinX0 + 2;
  const ftnZ = basinZ0 + 3;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      setLocal(ftnX + dx, baseHeight - 1, ftnZ + dz, 'sand');
      setLocal(ftnX + dx, baseHeight, ftnZ + dz, 'air');
    }
  }
  // Single Sprudelquelle on stone pedestal
  setLocal(ftnX, baseHeight - 1, ftnZ, 'stone');
  setLocal(ftnX, baseHeight, ftnZ, 'water');
  // Sandy starter canal leading to a playful 2x2 paddling puddle
  const canalCells: [number, number][] = [
    [ftnX, ftnZ + 2],
    [ftnX, ftnZ + 3],
    [ftnX, ftnZ + 4],
    [ftnX + 1, ftnZ + 4],
    [ftnX + 2, ftnZ + 4],
    [ftnX + 3, ftnZ + 4],
    // Paddling puddle
    [ftnX + 4, ftnZ + 3],
    [ftnX + 5, ftnZ + 3],
    [ftnX + 4, ftnZ + 4],
    [ftnX + 5, ftnZ + 4],
  ];
  let canalEndLocal: [number, number] = [ftnX + 4, ftnZ + 4];
  for (const [clx, clz] of canalCells) {
    if (clx < basinX0 + basinW && clz < basinZ0 + basinH) {
      setLocal(clx, baseHeight - 1, clz, 'sand');
      setLocal(clx, baseHeight, clz, 'air');
      canalEndLocal = [clx, clz];
    }
  }

  // Helper to find top solid surface y
  const findSurfaceY = (x: number, z: number): number => {
    for (let y = WORLD_HEIGHT - 1; y >= 0; y--) {
      const b = getVoxel(x, y, z);
      if (b !== 'air' && b !== 'water' && b !== 'water_flow' && b !== 'ladder' && b !== 'cloud') {
        return y;
      }
    }
    return baseHeight;
  };

  // Plant a slim, airy tree (slender wood trunk + narrow translucent alpha-cutout leaves canopy)
  const plantTree = (tx: number, tz: number, trunkHeight: number) => {
    const groundY = findSurfaceY(tx, tz);
    if (groundY < 2 || groundY + trunkHeight + 3 >= WORLD_HEIGHT) return;
    if (getVoxel(tx, groundY, tz) !== 'grass') return;

    for (let i = 1; i <= trunkHeight; i++) {
      setVoxel(tx, groundY + i, tz, 'tree_trunk');
    }
    const top = groundY + trunkHeight;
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
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (Math.abs(dx) === 1 && Math.abs(dz) === 1) continue;
        if (getVoxel(tx + dx, top + 1, tz + dz) === 'air') {
          setVoxel(tx + dx, top + 1, tz + dz, 'leaves');
        }
      }
    }
    if (getVoxel(tx, top + 2, tz) === 'air') {
      setVoxel(tx, top + 2, tz, 'leaves');
    }
  };

  // Guaranteed starter trees nicely spaced around the meadow
  const starterTrees: [number, number, number][] = isCompact
    ? [
        [6, -5, 3],
        [-6, 6, 3],
        [-5, -5, 4],
        [5, 6, 3],
      ]
    : [
        [7, -8, 3],
        [-8, 8, 3],
        [-9, -9, 4],
        [6, 9, 3],
        [-18, 2, 3],
        [22, -2, 4],
        [18, -11, 3],
        [-19, -13, 3],
      ];
  for (const [tlx, tlz, th] of starterTrees) {
    const [wx, wz] = toWorld(tlx, tlz);
    plantTree(wx, wz, th);
  }

  // Scattered seeded wood trees proportional to world area
  const treeCount = Math.round(worldChunksX * worldChunksX * 1.3);
  for (let i = 0; i < treeCount; i++) {
    const tx = 4 + Math.floor(rng() * (worldWidthX - 8));
    const tz = 4 + Math.floor(rng() * (worldWidthZ - 8));
    if (Math.hypot(tx - centerX, tz - centerZ) < meadowHalf + 4) continue;
    plantTree(tx, tz, 3 + (rng() < 0.4 ? 1 : 0));
  }

  // Guaranteed vibrant clusters of all 4 flower colors right around the sunny meadow
  const fOff = isCompact ? 3 : 5;
  const flowerSpots: [number, number, BlockType][] = [
    [-fOff, -fOff + 1, 'flower_red'],
    [-fOff + 1, -fOff + 1, 'flower_red'],
    [-fOff, -fOff + 2, 'flower_red'],
    [fOff - 1, -fOff + 1, 'flower_yellow'],
    [fOff, -fOff + 1, 'flower_yellow'],
    [fOff - 1, -fOff + 2, 'flower_yellow'],
    [-fOff, fOff - 1, 'flower_blue'],
    [-fOff + 1, fOff, 'flower_blue'],
    [-fOff - 1, fOff, 'flower_blue'],
    [fOff - 1, fOff - 1, 'flower_purple'],
    [fOff, fOff, 'flower_purple'],
    [fOff - 2, fOff, 'flower_purple'],
  ];
  let redFlowerCoord = { x: centerX - fOff, y: baseHeight + 1, z: centerZ - fOff + 1 };
  let capturedRed = false;
  for (const [flx, flz, flower] of flowerSpots) {
    const [wx, wz] = toWorld(flx, flz);
    const gy = findSurfaceY(wx, wz);
    if (getVoxel(wx, gy, wz) === 'grass' && getVoxel(wx, gy + 1, wz) === 'air') {
      setVoxel(wx, gy + 1, wz, flower);
      if (!capturedRed && flower === 'flower_red') {
        redFlowerCoord = { x: wx, y: gy + 1, z: wz };
        capturedRed = true;
      }
    }
  }
  const allFlowers: BlockType[] = ['flower_red', 'flower_yellow', 'flower_blue', 'flower_purple'];
  const flowerCount = Math.round(worldChunksX * worldChunksX * 2.2);
  for (let i = 0; i < flowerCount; i++) {
    const fx = 4 + Math.floor(rng() * (worldWidthX - 8));
    const fz = 4 + Math.floor(rng() * (worldWidthZ - 8));
    const gy = findSurfaceY(fx, fz);
    if (getVoxel(fx, gy, fz) === 'grass' && getVoxel(fx, gy + 1, fz) === 'air') {
      setVoxel(fx, gy + 1, fz, allFlowers[i % allFlowers.length]);
    }
  }

  // Optional walkable puffy sky cloud islands (fly up by balloon!)
  if (walkableClouds) {
    const stampCloudIsland = (cx: number, cy: number, cz: number, rx: number, rz: number) => {
      for (let dz = -rz; dz <= rz; dz++) {
        for (let dx = -rx; dx <= rx; dx++) {
          const norm = (dx * dx) / (rx * rx + 0.5) + (dz * dz) / (rz * rz + 0.5);
          if (norm <= 1.0) {
            setVoxel(cx + dx, cy, cz + dz, 'cloud');
            // Soft puffy upper bump near center
            if (norm <= 0.35 && cy + 1 < WORLD_HEIGHT - 2) {
              setVoxel(cx + dx, cy + 1, cz + dz, 'cloud');
            }
          }
        }
      }
    };
    // Guaranteed friendly starter cloud island easily visible from spawn meadow
    const [scx, scz] = toWorld(isCompact ? 3 : 6, isCompact ? -3 : -5);
    stampCloudIsland(scx, 15, scz, 2, 2);

    const cloudIslandCount = 4 + worldChunksX;
    for (let i = 0; i < cloudIslandCount; i++) {
      const cx = 8 + Math.floor(rng() * Math.max(4, worldWidthX - 16));
      const cz = 8 + Math.floor(rng() * Math.max(4, worldWidthZ - 16));
      const cy = 15 + Math.floor(rng() * 3); // y = 15..17
      const rx = 2 + Math.floor(rng() * 2);
      const rz = 2 + Math.floor(rng() * 2);
      stampCloudIsland(cx, cy, cz, rx, rz);
    }
  }

  // Place 8 free-roaming spiders spread comfortably around the meadow — 1 for each role & hat, randomized flower color!
  const spiderSpots: [number, number][] = [
    [-5, -8],
    [8, 0],
    [-8, 6],
    [5, -9],
    [8, -5],
    [-2, 8],
    [6, 7],
    [-9, -3],
  ];
  const shuffleDeck = <T,>(items: readonly T[]): T[] => {
    const deck = [...items, ...items];
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = deck[i];
      deck[i] = deck[j];
      deck[j] = tmp;
    }
    return deck;
  };
  // Three independent shuffled 8-element decks: exact 2× of each color, role, and insect type
  const colorDeck = shuffleDeck(SPIDER_COLORS);
  const roleDeck = shuffleDeck(DAY_SPIDER_ROLES);
  const insectDeck = shuffleDeck(DAY_INSECT_TYPES);

  const worldSpiders: WorldSpider[] = SPIDER_ROLE_ORDER.map((_unused, idx) => {
    const [slx, slz] = spiderSpots[idx % spiderSpots.length];
    const [sx, sz] = toWorld(isCompact ? Math.round(slx * 0.6) : slx, isCompact ? Math.round(slz * 0.6) : slz);
    const clampedX = Math.max(2, Math.min(worldWidthX - 3, sx));
    const clampedZ = Math.max(2, Math.min(worldWidthZ - 3, sz));
    const groundY = findSurfaceY(clampedX, clampedZ);
    const wy = groundY + 1;
    const spiderColor = colorDeck[idx % colorDeck.length];
    const role = roleDeck[idx % roleDeck.length];
    const insectType = insectDeck[idx % insectDeck.length];
    return {
      id: `world-spider-${idx + 1}`,
      x: clampedX + 0.5,
      y: wy,
      z: clampedZ + 0.5,
      yaw: (idx * 1.1) % (Math.PI * 2),
      homeX: clampedX + 0.5,
      homeY: wy,
      homeZ: clampedZ + 0.5,
      spiderColor,
      role,
      hat: SPIDER_ROLE_HATS[role],
      insectType,
      color: SPIDER_COLOR_HEX[spiderColor],
      wanderTarget: null,
      wanderPauseMs: 800 + idx * 350,
    };
  });

  const [fountainX, fountainZ] = toWorld(ftnX, ftnZ);
  const [canalEndX, canalEndZ] = toWorld(canalEndLocal[0], canalEndLocal[1]);
  const [rimX, rimZ] = toWorld(basinX0, ftnZ);
  const [wadeX, wadeZ] = toWorld(basinX0 + 1, ftnZ);
  const [caveX, caveZ] = toWorld(caveX0 + 1, caveZ0 + 2);
  const [caveEntX, caveEntZ] = toWorld(caveX0 + 1, caveZ1 + 1);
  // Ensure cave marker points to an air cell inside the cave
  if (getLocal(caveX0 + 1, baseHeight + 1, caveZ0 + 2) !== 'air') {
    setLocal(caveX0 + 1, baseHeight + 1, caveZ0 + 2, 'air');
  }

  return {
    seed,
    worldChunksX,
    worldChunksZ,
    walkableClouds,
    chunks,
    worldSpiders,
    spawnPoint: {
      x: centerX + 0.5,
      y: baseHeight + 1,
      z: centerZ + 0.5,
    },
    landmarks: {
      fountain: { x: fountainX, y: baseHeight, z: fountainZ },
      canalEnd: { x: canalEndX, y: baseHeight, z: canalEndZ },
      wadingRim: { x: rimX, y: baseHeight + 1, z: rimZ },
      wadingTarget: { x: wadeX, y: baseHeight, z: wadeZ },
      cave: { x: caveX, y: baseHeight + 1, z: caveZ, entranceX: caveEntX, entranceZ: caveEntZ },
      redFlower: redFlowerCoord,
    },
  };
}
