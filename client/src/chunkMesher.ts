import * as THREE from 'three';
import { CHUNK_SIZE, WORLD_HEIGHT, isSolidBlock } from '@shared/constants';
import type { BlockRotation, BlockType } from '@shared/types';
import type { VoxelMaterialSet } from './textures';

type MatKey = keyof VoxelMaterialSet;

interface FaceSpec {
  dir: [number, number, number];
  corners: [number, number, number][];
}

const FACES: { name: 'px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz'; spec: FaceSpec }[] = [
  {
    name: 'px',
    spec: {
      dir: [1, 0, 0],
      corners: [
        [1, 0, 1],
        [1, 0, 0],
        [1, 1, 0],
        [1, 1, 1],
      ],
    },
  },
  {
    name: 'nx',
    spec: {
      dir: [-1, 0, 0],
      corners: [
        [0, 0, 0],
        [0, 0, 1],
        [0, 1, 1],
        [0, 1, 0],
      ],
    },
  },
  {
    name: 'py',
    spec: {
      dir: [0, 1, 0],
      corners: [
        [0, 1, 1],
        [1, 1, 1],
        [1, 1, 0],
        [0, 1, 0],
      ],
    },
  },
  {
    name: 'ny',
    spec: {
      dir: [0, -1, 0],
      corners: [
        [0, 0, 0],
        [1, 0, 0],
        [1, 0, 1],
        [0, 0, 1],
      ],
    },
  },
  {
    name: 'pz',
    spec: {
      dir: [0, 0, 1],
      corners: [
        [0, 0, 1],
        [1, 0, 1],
        [1, 1, 1],
        [0, 1, 1],
      ],
    },
  },
  {
    name: 'nz',
    spec: {
      dir: [0, 0, -1],
      corners: [
        [1, 0, 0],
        [0, 0, 0],
        [0, 1, 0],
        [1, 1, 0],
      ],
    },
  },
];

function materialKeyForFace(block: BlockType, face: 'px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz'): MatKey {
  switch (block) {
    case 'grass':
      if (face === 'py') return 'grassTop';
      if (face === 'ny') return 'dirt';
      return 'grassSide';
    case 'dirt':
      return 'dirt';
    case 'sand':
      return 'sand';
    case 'stone':
      return 'stone';
    case 'cloud':
      return 'cloud';
    case 'water':
      return face === 'py' || face === 'ny' ? 'fountainTop' : 'fountainSide';
    case 'water_flow':
      return 'waterFlow';
    case 'tree_trunk':
      return face === 'py' || face === 'ny' ? 'woodTop' : 'woodSide';
    case 'wood':
      return 'woodBlock';
    case 'wood_wall':
      return 'woodWall';
    case 'wood_window':
      return 'windowGlass';
    case 'wood_door':
      return 'woodDoorLower';
    case 'wood_stairs':
      return 'woodStairs';
    case 'leaves':
      return 'leaves';
    case 'sapling':
      return 'sapling';
    case 'ladder':
      return 'ladder';
    case 'flower_red':
      return 'flowerRed';
    case 'flower_yellow':
      return 'flowerYellow';
    case 'flower_blue':
      return 'flowerBlue';
    case 'flower_purple':
      return 'flowerPurple';
    case 'rope':
      return 'rope';
    case 'web_trampoline':
      return 'web';
    case 'sleeping_bag':
      return face === 'py' || face === 'ny' ? 'sleepingBagTop' : 'sleepingBagSide';
    default:
      return 'dirt';
  }
}

interface Bucket {
  positions: number[];
  normals: number[];
  uvs: number[];
  colors: number[];
  indices: number[];
}

const tmpPaintColor = new THREE.Color();
const whiteColor = new THREE.Color(0xffffff);

function pushQuad(
  bucket: Bucket,
  x: number,
  y: number,
  z: number,
  corners: [number, number, number][],
  normal: [number, number, number],
  yTopScale = 1,
  tintHex: string | null = null,
  lightFactor = 1,
  warmBoost = 0
): void {
  let cr = 1;
  let cg = 1;
  let cb = 1;
  if (tintHex) {
    tmpPaintColor.set(tintHex).lerp(whiteColor, 0.03);
    cr = tmpPaintColor.r;
    cg = tmpPaintColor.g;
    cb = tmpPaintColor.b;
  }
  const lf = Math.max(0.22, Math.min(1, lightFactor));
  cr = Math.min(1, cr * lf + warmBoost * 0.16);
  cg = Math.min(1, cg * lf + warmBoost * 0.11);
  cb = Math.min(1, cb * lf);
  const base = bucket.positions.length / 3;
  for (let i = 0; i < 4; i++) {
    const [cx, cy, cz] = corners[i];
    bucket.positions.push(x + cx, y + (cy === 1 ? yTopScale : cy), z + cz);
    bucket.normals.push(normal[0], normal[1], normal[2]);
    bucket.colors.push(cr, cg, cb);
  }
  bucket.uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
  bucket.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

export class ChunkMesher {
  private groups = new Map<string, THREE.Group>();
  private scene: THREE.Scene;
  private materials: VoxelMaterialSet;
  private getBlock: (x: number, y: number, z: number) => BlockType;
  private getBlockColor: (x: number, y: number, z: number) => string | null;
  private isDoorOpen: (x: number, y: number, z: number) => boolean;
  private getBlockRotation: (x: number, y: number, z: number) => BlockRotation;
  private occludingVoxels = new Set<string>();
  private nightMode = true;

  setNightMode(enabled: boolean): boolean {
    if (this.nightMode === enabled) return false;
    this.nightMode = enabled;
    return true;
  }

  constructor(
    scene: THREE.Scene,
    materials: VoxelMaterialSet,
    getBlock: (x: number, y: number, z: number) => BlockType,
    getBlockColor: (x: number, y: number, z: number) => string | null = () => null,
    isDoorOpen: (x: number, y: number, z: number) => boolean = () => false,
    getBlockRotation: (x: number, y: number, z: number) => BlockRotation = () => 0
  ) {
    this.scene = scene;
    this.materials = materials;
    this.getBlock = getBlock;
    this.getBlockColor = getBlockColor;
    this.isDoorOpen = isDoorOpen;
    this.getBlockRotation = getBlockRotation;
  }

  setOccludingVoxels(next: Set<string>): void {
    const affectedChunks = new Set<string>();
    const addVoxelChunk = (key: string) => {
      const [xs, , zs] = key.split(',');
      const x = Number(xs);
      const z = Number(zs);
      if (!Number.isInteger(x) || !Number.isInteger(z)) return;
      const cx = Math.floor(x / CHUNK_SIZE);
      const cz = Math.floor(z / CHUNK_SIZE);
      affectedChunks.add(`${cx},${cz}`);
      const lx = x - cx * CHUNK_SIZE;
      const lz = z - cz * CHUNK_SIZE;
      if (lx === 0 && cx > 0) affectedChunks.add(`${cx - 1},${cz}`);
      if (lx === CHUNK_SIZE - 1) affectedChunks.add(`${cx + 1},${cz}`);
      if (lz === 0 && cz > 0) affectedChunks.add(`${cx},${cz - 1}`);
      if (lz === CHUNK_SIZE - 1) affectedChunks.add(`${cx},${cz + 1}`);
    };

    for (const k of this.occludingVoxels) {
      if (!next.has(k)) addVoxelChunk(k);
    }
    for (const k of next) {
      if (!this.occludingVoxels.has(k)) addVoxelChunk(k);
    }
    if (affectedChunks.size === 0) return;
    this.occludingVoxels = next;
    this.rebuildChunks(affectedChunks);
  }

  getVoxelMeshes(): THREE.Object3D[] {
    const list: THREE.Object3D[] = [];
    for (const grp of this.groups.values()) {
      for (const child of grp.children) {
        if (child.userData.isTerrain) {
          list.push(child);
        }
      }
    }
    return list;
  }

  getWaterMeshes(): THREE.Object3D[] {
    const list: THREE.Object3D[] = [];
    for (const grp of this.groups.values()) {
      for (const child of grp.children) {
        if (child.userData.isWater) {
          list.push(child);
        }
      }
    }
    return list;
  }

  rebuildChunk(cx: number, cz: number): void {
    const key = `${cx},${cz}`;
    const old = this.groups.get(key);
    if (old) {
      old.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
        }
      });
      this.scene.remove(old);
      this.groups.delete(key);
    }

    const buckets = new Map<MatKey, Bucket>();
    const getBucket = (mk: MatKey): Bucket => {
      let b = buckets.get(mk);
      if (!b) {
        b = { positions: [], normals: [], uvs: [], colors: [], indices: [] };
        buckets.set(mk, b);
      }
      return b;
    };

    const startX = cx * CHUNK_SIZE;
    const startZ = cz * CHUNK_SIZE;
    // Collect local light emitters (firefly_lamp radius 7, glow_mushroom radius 3) for real indoor/tunnel lighting
    const localLights: { x: number; y: number; z: number; radius: number; warm: boolean }[] = [];
    for (let y = 0; y < WORLD_HEIGHT; y++) {
      for (let z = startZ - 7; z < startZ + CHUNK_SIZE + 7; z++) {
        for (let x = startX - 7; x < startX + CHUNK_SIZE + 7; x++) {
          const lb = this.getBlock(x, y, z);
          if (lb === 'firefly_lamp') {
            localLights.push({ x, y, z, radius: 7, warm: true });
          } else if (lb === 'glow_mushroom') {
            localLights.push({ x, y, z, radius: 3.5, warm: false });
          }
        }
      }
    }
    const isOpaqueCeiling = (rb: BlockType): boolean =>
      isSolidBlock(rb) &&
      rb !== 'wood_wall' &&
      rb !== 'wood_window' &&
      rb !== 'wood_door' &&
      rb !== 'wood_stairs' &&
      rb !== 'leaves' &&
      rb !== 'cloud' &&
      rb !== 'sapling' &&
      rb !== 'web_trampoline' &&
      rb !== 'sleeping_bag' &&
      rb !== 'flower_vase' &&
      rb !== 'glow_mushroom' &&
      rb !== 'firefly_lamp';

    const padW = CHUNK_SIZE + 2;
    const firstRoofY = new Int8Array(padW * padW);
    for (let pz = -1; pz <= CHUNK_SIZE; pz++) {
      for (let px = -1; px <= CHUNK_SIZE; px++) {
        let roofY = -1;
        for (let y = WORLD_HEIGHT - 1; y >= 0; y--) {
          if (isOpaqueCeiling(this.getBlock(startX + px, y, startZ + pz))) {
            roofY = y;
            break;
          }
        }
        firstRoofY[(pz + 1) * padW + (px + 1)] = roofY;
      }
    }

    const computeCellLight = (wx: number, wy: number, wz: number): { lf: number; warm: number } => {
      const px = wx - startX + 1;
      const pz = wz - startZ + 1;
      let roof = -1;
      if (px >= 0 && px < padW && pz >= 0 && pz < padW) {
        roof = firstRoofY[pz * padW + px];
      }
      // Strictly under a solid opaque roof/ceiling (tunnel or enclosed house) = dim shade in nightMode, bright playable shade otherwise!
      let lf = roof > wy ? (this.nightMode ? 0.28 : 0.78) : 1.0;
      let warm = 0;
      for (let i = 0; i < localLights.length; i++) {
        const lt = localLights[i];
        const d = Math.hypot(wx - lt.x, wy - lt.y, wz - lt.z);
        if (d < lt.radius) {
          const strength = 1 - d / lt.radius;
          if (strength > lf) lf = Math.min(1, strength * 1.15);
          if (lt.warm && strength * 0.85 > warm) warm = strength * 0.85;
        }
      }
      return { lf, warm };
    };

    const computeFaceLight = (
      wx: number,
      wy: number,
      wz: number,
      nx: number,
      ny: number,
      nz: number
    ): { lf: number; warm: number } => {
      const ax = wx + nx;
      const ay = wy + ny;
      const az = wz + nz;
      if (ay >= WORLD_HEIGHT) return { lf: 1.0, warm: 0 };
      if (!isOpaqueCeiling(this.getBlock(ax, ay, az))) {
        return computeCellLight(ax, ay, az);
      }
      // Fallback: sample the brightest open neighbor of the block itself (fixes stacked blocks/walls!)
      let best = computeCellLight(wx, wy, wz);
      const dirs: [number, number, number][] = [
        [1, 0, 0],
        [-1, 0, 0],
        [0, 0, 1],
        [0, 0, -1],
        [0, 1, 0],
      ];
      for (const [dx, dy, dz] of dirs) {
        const sx = wx + dx;
        const sy = wy + dy;
        const sz = wz + dz;
        if (!isOpaqueCeiling(this.getBlock(sx, sy, sz))) {
          const c = computeCellLight(sx, sy, sz);
          if (c.lf > best.lf) best = c;
          else if (c.warm > best.warm) best = { lf: best.lf, warm: c.warm };
        }
      }
      return best;
    };

    const getDoubleDoorSide = (
      wx: number,
      wy: number,
      wz: number,
      rot: BlockRotation
    ): 'single' | 'left' | 'right' => {
      const isUpper = this.getBlock(wx, wy - 1, wz) === 'wood_door';
      const dx = rot % 2 === 1 ? 0 : 1;
      const dz = rot % 2 === 1 ? 1 : 0;
      const matchesDoor = (cx: number, cz: number): boolean => {
        if (this.getBlock(cx, wy, cz) !== 'wood_door') return false;
        const r = this.getBlockRotation(cx, wy, cz);
        if (r % 2 !== rot % 2) return false;
        const up = this.getBlock(cx, wy - 1, cz) === 'wood_door';
        return up === isUpper;
      };
      let back = 0;
      while (back < 32 && matchesDoor(wx - dx * (back + 1), wz - dz * (back + 1))) {
        back++;
      }
      if (back % 2 === 1) return 'right';
      if (matchesDoor(wx + dx, wz + dz)) return 'left';
      return 'single';
    };
    const isSlimTrunk = (wx: number, wy: number, wz: number): boolean => {
      const b = this.getBlock(wx, wy, wz);
      if (b === 'tree_trunk') return true;
      if (b !== 'wood') return false;
      for (let dy = 1; dy <= 5; dy++) {
        if (this.getBlock(wx, wy + dy, wz) === 'leaves') return true;
      }
      return false;
    };

    for (let y = 0; y < WORLD_HEIGHT; y++) {
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        const z = startZ + lz;
        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
          const x = startX + lx;
          const block = this.getBlock(x, y, z);
          if (block === 'air') continue;
          const tint = this.getBlockColor(x, y, z);

          if (
            block === 'flower_red' ||
            block === 'flower_yellow' ||
            block === 'flower_blue' ||
            block === 'flower_purple'
          ) {
            const mk = materialKeyForFace(block, 'py');
            const bucket = getBucket(mk);
            // Crossed 3D flower quads (X shape inside the voxel)
            pushQuad(
              bucket,
              x,
              y,
              z,
              [
                [0.16, 0, 0.16],
                [0.84, 0, 0.84],
                [0.84, 0.86, 0.84],
                [0.16, 0.86, 0.16],
              ],
              [0, 1, 0]
            );
            pushQuad(
              bucket,
              x,
              y,
              z,
              [
                [0.16, 0, 0.84],
                [0.84, 0, 0.16],
                [0.84, 0.86, 0.16],
                [0.16, 0.86, 0.84],
              ],
              [0, 1, 0]
            );
            continue;
          }

          if (block === 'sapling') {
            const bucket = getBucket('sapling');
            pushQuad(
              bucket,
              x,
              y,
              z,
              [
                [0.14, 0, 0.14],
                [0.86, 0, 0.86],
                [0.86, 0.92, 0.86],
                [0.14, 0.92, 0.14],
              ],
              [0, 1, 0]
            );
            pushQuad(
              bucket,
              x,
              y,
              z,
              [
                [0.14, 0, 0.86],
                [0.86, 0, 0.14],
                [0.86, 0.92, 0.14],
                [0.14, 0.92, 0.86],
              ],
              [0, 1, 0]
            );
            continue;
          }

          if (block === 'rope') {
            const bucket = getBucket('rope');
            // Crossed centered vertical rope quads (hangs freely without a wall!)
            pushQuad(
              bucket,
              x,
              y,
              z,
              [
                [0.2, 0, 0.5],
                [0.8, 0, 0.5],
                [0.8, 1, 0.5],
                [0.2, 1, 0.5],
              ],
              [0, 0, 1],
              1,
              tint
            );
            pushQuad(
              bucket,
              x,
              y,
              z,
              [
                [0.5, 0, 0.2],
                [0.5, 0, 0.8],
                [0.5, 1, 0.8],
                [0.5, 1, 0.2],
              ],
              [1, 0, 0],
              1,
              tint
            );
            // Curved braided rope knot at the top of a hanging rope (catenary wall arc & ceiling loop)
            const isTopRope = this.getBlock(x, y + 1, z) !== 'rope';
            if (isTopRope) {
              const bN = isSolidBlock(this.getBlock(x, y, z - 1));
              const bE = isSolidBlock(this.getBlock(x + 1, y, z));
              const bS = isSolidBlock(this.getBlock(x, y, z + 1));
              const bW = isSolidBlock(this.getBlock(x - 1, y, z));
              const bUp = isSolidBlock(this.getBlock(x, y + 1, z));
              if (bN || bE || bS || bW || bUp) {
                const ropeBkt = getBucket('cloud');
                const pushMiniBox = (
                  x0: number,
                  y0: number,
                  z0: number,
                  x1: number,
                  y1: number,
                  z1: number,
                  hex: string
                ) => {
                  pushQuad(ropeBkt, x, y, z, [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], 1, hex);
                  pushQuad(ropeBkt, x, y, z, [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], 1, hex);
                  pushQuad(ropeBkt, x, y, z, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], 1, hex);
                  pushQuad(ropeBkt, x, y, z, [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], 1, hex);
                  pushQuad(ropeBkt, x, y, z, [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], 1, hex);
                  pushQuad(ropeBkt, x, y, z, [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], 1, hex);
                };

                // Central braided knot bulge + crossed wrap + tiny curling tail
                pushMiniBox(0.43, 0.80, 0.43, 0.57, 0.89, 0.57, '#c89d54');
                pushMiniBox(0.41, 0.83, 0.44, 0.59, 0.87, 0.56, '#9f7438');
                pushMiniBox(0.44, 0.86, 0.41, 0.56, 0.91, 0.59, '#b48742');
                pushMiniBox(0.55, 0.74, 0.48, 0.61, 0.81, 0.54, '#c89d54');
                pushMiniBox(0.58, 0.69, 0.49, 0.63, 0.75, 0.54, '#9f7438');

                const addWallArc = (dx: number, dz: number) => {
                  // 5-segment curved sagging rope arc from wall knot (0.91) dipping to 0.82 then up to center knot (0.86)
                  const ys = [0.91, 0.87, 0.83, 0.835, 0.86];
                  const segs = 5;
                  for (let i = 0; i < segs; i++) {
                    const t = (i + 0.5) / segs;
                    const pos = 0.5 + (0.5 - t) * 0.46; // 0.96 -> 0.50 toward wall
                    const cx = dx === 0 ? 0.5 : dx < 0 ? 1 - pos : pos;
                    const cz = dz === 0 ? 0.5 : dz < 0 ? 1 - pos : pos;
                    const cy = ys[i];
                    const hw = 0.04;
                    const hh = 0.036;
                    const hl = 0.056;
                    const col = i % 2 === 0 ? '#c89d54' : '#b48742';
                    pushMiniBox(
                      cx - (dx !== 0 ? hl : hw),
                      cy - hh,
                      cz - (dz !== 0 ? hl : hw),
                      cx + (dx !== 0 ? hl : hw),
                      cy + hh,
                      cz + (dz !== 0 ? hl : hw),
                      col
                    );
                  }
                  // Compact wall-knot wrap + tiny upper loop crest flush at wall
                  const ax = dx === 0 ? 0.5 : dx < 0 ? 0.045 : 0.955;
                  const az = dz === 0 ? 0.5 : dz < 0 ? 0.045 : 0.955;
                  pushMiniBox(ax - 0.05, 0.86, az - 0.05, ax + 0.05, 0.95, az + 0.05, '#9f7438');
                  pushMiniBox(ax - 0.035, 0.94, az - 0.035, ax + 0.035, 0.985, az + 0.035, '#c89d54');
                };

                if (bN) addWallArc(0, -1);
                if (bS) addWallArc(0, 1);
                if (bW) addWallArc(-1, 0);
                if (bE) addWallArc(1, 0);

                // Curved ceiling knot loop & collar when rope hangs from a solid block above
                if (bUp) {
                  pushMiniBox(0.43, 0.89, 0.43, 0.57, 0.94, 0.57, '#9f7438');
                  pushMiniBox(0.39, 0.94, 0.46, 0.45, 0.995, 0.54, '#c89d54');
                  pushMiniBox(0.55, 0.94, 0.46, 0.61, 0.995, 0.54, '#c89d54');
                  pushMiniBox(0.44, 0.96, 0.46, 0.56, 1.0, 0.54, '#b48742');
                }
              }
            }
            continue;
          }

          const pushBox = (
            mk: MatKey,
            x0: number,
            y0: number,
            z0: number,
            x1: number,
            y1: number,
            z1: number,
            overrideTint: string | null | undefined = undefined
          ) => {
            const bkt = getBucket(mk);
            const t = overrideTint === undefined ? tint : overrideTint;
            const isEmissive = mk === 'glowMushroom' || mk === 'fireflyLampGlass';
            const lpx = isEmissive ? { lf: 1, warm: 0 } : computeFaceLight(x, y, z, 1, 0, 0);
            const lnx = isEmissive ? { lf: 1, warm: 0 } : computeFaceLight(x, y, z, -1, 0, 0);
            const lpy = isEmissive ? { lf: 1, warm: 0 } : computeFaceLight(x, y, z, 0, 1, 0);
            const lny = isEmissive ? { lf: 1, warm: 0 } : computeFaceLight(x, y, z, 0, -1, 0);
            const lpz = isEmissive ? { lf: 1, warm: 0 } : computeFaceLight(x, y, z, 0, 0, 1);
            const lnz = isEmissive ? { lf: 1, warm: 0 } : computeFaceLight(x, y, z, 0, 0, -1);
            pushQuad(bkt, x, y, z, [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], 1, t, lpx.lf, lpx.warm);
            pushQuad(bkt, x, y, z, [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], 1, t, lnx.lf, lnx.warm);
            pushQuad(bkt, x, y, z, [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], 1, t, lpy.lf, lpy.warm);
            pushQuad(bkt, x, y, z, [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], 1, t, lny.lf, lny.warm);
            pushQuad(bkt, x, y, z, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], 1, t, lpz.lf, lpz.warm);
            pushQuad(bkt, x, y, z, [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], 1, t, lnz.lf, lnz.warm);
          };

          if (block === 'glow_mushroom') {
            pushBox('cloud', 0.42, 0, 0.42, 0.58, 0.3, 0.58, '#e0f2f1');
            pushBox('glowMushroom', 0.24, 0.3, 0.24, 0.76, 0.5, 0.76, '#a7ffeb');
            pushBox('glowMushroom', 0.32, 0.5, 0.32, 0.68, 0.6, 0.68, '#e0f7fa');
            continue;
          }

          if (block === 'firefly_lamp') {
            pushBox('woodWall', 0.34, 0, 0.34, 0.66, 0.14, 0.66, '#5d4037');
            pushBox('fireflyLampGlass', 0.3, 0.14, 0.3, 0.7, 0.62, 0.7, '#ffe082');
            pushBox('woodWall', 0.26, 0.62, 0.26, 0.74, 0.74, 0.74, '#4e342e');
            pushBox('woodWall', 0.44, 0.74, 0.44, 0.56, 0.88, 0.56, '#795548');
            continue;
          }

          if (block === 'flower_vase') {
            // Charming ceramic vase filled with blue water + 4 colorful miniature flowers!
            pushBox('cloud', 0.3, 0, 0.3, 0.7, 0.36, 0.7, '#d7ccc8');
            pushBox('cloud', 0.34, 0.36, 0.34, 0.66, 0.48, 0.66, '#b0bec5');
            pushBox('cloud', 0.36, 0.46, 0.36, 0.64, 0.5, 0.64, '#4fc3f7');
            pushBox('cloud', 0.46, 0.5, 0.46, 0.54, 0.74, 0.54, '#43a047');
            pushBox('cloud', 0.32, 0.72, 0.38, 0.46, 0.86, 0.52, '#ef5350');
            pushBox('cloud', 0.54, 0.74, 0.36, 0.68, 0.88, 0.5, '#ffca28');
            pushBox('cloud', 0.38, 0.78, 0.54, 0.52, 0.92, 0.68, '#42a5f5');
            pushBox('cloud', 0.52, 0.7, 0.52, 0.66, 0.84, 0.66, '#ab47bc');
            continue;
          }

          if (block === 'web_trampoline') {
            const bucket = getBucket('web');
            // 2×2 unified radial cobweb mapped across quadrants using corner code in blockRotations
            const corner = this.getBlockRotation(x, y, z);
            const u0 = corner === 1 || corner === 2 ? 0.5 : 0;
            const u1 = u0 + 0.5;
            const v0 = corner === 2 || corner === 3 ? 0 : 0.5;
            const v1 = v0 + 0.5;
            const base = bucket.positions.length / 3;
            const corners: [number, number, number][] = [
              [0, 0.22, 1],
              [1, 0.22, 1],
              [1, 0.22, 0],
              [0, 0.22, 0],
            ];
            for (let i = 0; i < 4; i++) {
              bucket.positions.push(x + corners[i][0], y + corners[i][1], z + corners[i][2]);
              bucket.normals.push(0, 1, 0);
              bucket.colors.push(1, 1, 1);
            }
            bucket.uvs.push(u0, v0, u1, v0, u1, v1, u0, v1);
            bucket.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
            // Outer wooden frame corner post on each outer corner
            const px = corner === 1 || corner === 2 ? 0.9 : 0.0;
            const pz = corner === 2 || corner === 3 ? 0.9 : 0.0;
            pushBox('woodWall', px, 0, pz, px + 0.1, 0.3, pz + 0.1);
            continue;
          }

          if (block === 'sleeping_bag') {
            // Cozy low quilted sleeping bag slab (0.28 tall)
            const topScale = 0.28;
            for (const { name, spec } of FACES) {
              if (name === 'ny') continue;
              const mk: MatKey = name === 'py' ? 'sleepingBagTop' : 'sleepingBagSide';
              pushQuad(getBucket(mk), x, y, z, spec.corners, spec.dir, topScale, tint);
            }
            continue;
          }

          if (block === 'ladder') {
            // Render ladder flush against the chosen wall face (fixed at placement!)
            const bucket = getBucket('ladder');
            const rot = this.getBlockRotation(x, y, z);
            if (rot === 1) {
              pushQuad(
                bucket,
                x,
                y,
                z,
                [
                  [0.92, 0, 0.05],
                  [0.92, 0, 0.95],
                  [0.92, 1, 0.95],
                  [0.92, 1, 0.05],
                ],
                [-1, 0, 0],
                1,
                tint
              );
            } else if (rot === 2) {
              pushQuad(
                bucket,
                x,
                y,
                z,
                [
                  [0.05, 0, 0.92],
                  [0.95, 0, 0.92],
                  [0.95, 1, 0.92],
                  [0.05, 1, 0.92],
                ],
                [0, 0, -1],
                1,
                tint
              );
            } else if (rot === 3) {
              pushQuad(
                bucket,
                x,
                y,
                z,
                [
                  [0.08, 0, 0.05],
                  [0.08, 0, 0.95],
                  [0.08, 1, 0.95],
                  [0.08, 1, 0.05],
                ],
                [1, 0, 0],
                1,
                tint
              );
            } else {
              pushQuad(
                bucket,
                x,
                y,
                z,
                [
                  [0.05, 0, 0.08],
                  [0.95, 0, 0.08],
                  [0.95, 1, 0.08],
                  [0.05, 1, 0.08],
                ],
                [0, 0, 1],
                1,
                tint
              );
            }
            continue;
          }

          if (block === 'water' || block === 'water_flow') {
            // Pure transparent water volume (no stone rim/plate on sources!) with tiny inset on solid walls
            // so basin edges show rich aqua water cleanly without dirt poking through or z-fighting.
            const above = this.getBlock(x, y + 1, z);
            const below = this.getBlock(x, y - 1, z);
            const isWaterAbove = above === 'water' || above === 'water_flow';
            const topScale = isWaterAbove ? 1.0 : block === 'water' ? 0.82 : 0.78;
            const bucket = getBucket('waterFlow');
            if (!isWaterAbove) {
              pushQuad(bucket, x, y, z, FACES[2].spec.corners, FACES[2].spec.dir, topScale);
            }
            if (below !== 'water' && below !== 'water_flow') {
              const insetB = isSolidBlock(below) ? 0.004 : 0;
              const bc: [number, number, number][] = FACES[3].spec.corners.map(([cx, cy, cz]) => [
                cx,
                cy + insetB,
                cz,
              ]);
              pushQuad(bucket, x, y, z, bc, FACES[3].spec.dir, topScale);
            }
            for (const { name, spec } of FACES) {
              if (name === 'py' || name === 'ny') continue;
              const nbx = x + spec.dir[0];
              const nby = y + spec.dir[1];
              const nbz = z + spec.dir[2];
              const nb = this.getBlock(nbx, nby, nbz);
              if (nb === 'water' || nb === 'water_flow') continue;
              const solidNb =
                isSolidBlock(nb) &&
                nb !== 'wood_window' &&
                nb !== 'wood_wall' &&
                nb !== 'wood_door' &&
                nb !== 'wood_stairs' &&
                nb !== 'leaves';
              const eps = solidNb ? 0.004 : 0;
              const sc: [number, number, number][] = spec.corners.map(([cx, cy, cz]) => [
                cx - spec.dir[0] * eps,
                cy,
                cz - spec.dir[2] * eps,
              ]);
              pushQuad(bucket, x, y, z, sc, spec.dir, topScale);
            }
            continue;
          }

          if (block === 'wood_wall') {
            const wallMat: keyof VoxelMaterialSet = tint ? 'woodWallPainted' : 'woodWall';
            const connectsWall = (nb: BlockType): boolean =>
              nb === 'wood_wall' ||
              nb === 'wood_window' ||
              nb === 'wood_door' ||
              nb === 'wood' ||
              nb === 'stone' ||
              nb === 'dirt' ||
              nb === 'grass' ||
              nb === 'sand' ||
              nb === 'wood_stairs';
            // Standalone wood_wall renders as a sleek column/pillar; wings connect automatically to neighbors!
            pushBox(wallMat, 0.32, 0, 0.32, 0.68, 1, 0.68);
            if (connectsWall(this.getBlock(x + 1, y, z))) {
              pushBox(wallMat, 0.68, 0, 0.34, 1, 1, 0.66);
            }
            if (connectsWall(this.getBlock(x - 1, y, z))) {
              pushBox(wallMat, 0, 0, 0.34, 0.32, 1, 0.66);
            }
            if (connectsWall(this.getBlock(x, y, z + 1))) {
              pushBox(wallMat, 0.34, 0, 0.68, 0.66, 1, 1);
            }
            if (connectsWall(this.getBlock(x, y, z - 1))) {
              pushBox(wallMat, 0.34, 0, 0, 0.66, 1, 0.32);
            }
            continue;
          }

          if (block === 'wood_window') {
            // Merged 3D rectangular window: outer frame bars match wood_wall thickness (0.34..0.66),
            // seamless inner glass connects horizontally & vertically with coplanar adjacent windows!
            const rot = this.getBlockRotation(x, y, z);
            const spanZ = rot % 2 === 1;
            const dx = spanZ ? 0 : 1;
            const dz = spanZ ? 1 : 0;
            const isSameWindow = (wx: number, wy: number, wz: number): boolean =>
              this.getBlock(wx, wy, wz) === 'wood_window' &&
              this.getBlockRotation(wx, wy, wz) % 2 === rot % 2;

            const hasLeft = isSameWindow(x - dx, y, z - dz);
            const hasRight = isSameWindow(x + dx, y, z + dz);
            const hasUp = isSameWindow(x, y + 1, z);
            const hasDown = isSameWindow(x, y - 1, z);

            const frameMat: keyof VoxelMaterialSet = tint ? 'woodWallPainted' : 'woodWall';
            const pushWinBox = (u0: number, y0: number, v0: number, u1: number, y1: number, v1: number) => {
              if (spanZ) pushBox(frameMat, v0, y0, u0, v1, y1, u1);
              else pushBox(frameMat, u0, y0, v0, u1, y1, v1);
            };

            const f = 0.12;
            const v0 = 0.34;
            const v1 = 0.66;
            if (!hasUp) pushWinBox(0, 1 - f, v0, 1, 1, v1); // Solid top lintel for easy placing above!
            if (!hasDown) pushWinBox(0, 0, v0, 1, f, v1);
            if (!hasLeft) pushWinBox(0, 0, v0, f, 1, v1);
            if (!hasRight) pushWinBox(1 - f, 0, v0, 1, 1, v1);

            const u0 = hasLeft ? 0 : f;
            const u1 = hasRight ? 1 : 1 - f;
            const gy0 = hasDown ? 0 : f;
            const gy1 = hasUp ? 1 : 1 - f;
            const gBkt = getBucket('windowGlass');
            const gTint = tint ? tint : null;
            if (spanZ) {
              const fl1 = computeFaceLight(x, y, z, 1, 0, 0);
              const fl2 = computeFaceLight(x, y, z, -1, 0, 0);
              pushQuad(gBkt, x, y, z, [[0.53, gy0, u0], [0.53, gy0, u1], [0.53, gy1, u1], [0.53, gy1, u0]], [1, 0, 0], 1, gTint, fl1.lf, fl1.warm);
              pushQuad(gBkt, x, y, z, [[0.47, gy0, u1], [0.47, gy0, u0], [0.47, gy1, u0], [0.47, gy1, u1]], [-1, 0, 0], 1, gTint, fl2.lf, fl2.warm);
            } else {
              const fl1 = computeFaceLight(x, y, z, 0, 0, 1);
              const fl2 = computeFaceLight(x, y, z, 0, 0, -1);
              pushQuad(gBkt, x, y, z, [[u0, gy0, 0.53], [u1, gy0, 0.53], [u1, gy1, 0.53], [u0, gy1, 0.53]], [0, 0, 1], 1, gTint, fl1.lf, fl1.warm);
              pushQuad(gBkt, x, y, z, [[u1, gy0, 0.47], [u0, gy0, 0.47], [u0, gy1, 0.47], [u1, gy1, 0.47]], [0, 0, -1], 1, gTint, fl2.lf, fl2.warm);
            }
            continue;
          }

          if (block === 'wood_door') {
            // 2-block-tall cohesive archway door — auto-pairs adjacent doors into wide double doors (Flügeltüren)!
            const rot = this.getBlockRotation(x, y, z);
            const open = this.isDoorOpen(x, y, z);
            const isUpper = this.getBlock(x, y - 1, z) === 'wood_door';
            const side = getDoubleDoorSide(x, y, z, rot);
            const frameMat: keyof VoxelMaterialSet = tint ? 'woodFramePainted' : 'woodFrame';
            const leafMat: keyof VoxelMaterialSet = isUpper
              ? tint
                ? 'woodDoorUpperPainted'
                : 'woodDoorUpper'
              : side === 'right'
              ? tint
                ? 'woodDoorLowerRightPainted'
                : 'woodDoorLowerRight'
              : tint
              ? 'woodDoorLowerPainted'
              : 'woodDoorLower';
            const leafTop = isUpper ? 0.6 : 1.0;

            const pushDoorBox = (
              mk: keyof VoxelMaterialSet,
              u0: number,
              y0: number,
              v0: number,
              u1: number,
              y1: number,
              v1: number
            ) => {
              if (rot % 2 === 1) {
                pushBox(mk, v0, y0, u0, v1, y1, u1);
              } else {
                pushBox(mk, u0, y0, v0, u1, y1, v1);
              }
            };

            if (side === 'left') {
              // Outer left jamb only (no divider in the middle!)
              pushDoorBox(frameMat, 0.0, 0.0, 0.36, 0.11, 1.0, 0.64);
              if (isUpper) {
                pushDoorBox(frameMat, 0.11, 0.89, 0.36, 1.0, 1.0, 0.64);
                pushDoorBox(frameMat, 0.11, 0.78, 0.36, 0.34, 0.89, 0.64);
                pushDoorBox(frameMat, 0.11, 0.68, 0.36, 0.22, 0.78, 0.64);
                pushDoorBox(frameMat, 0.11, 0.59, 0.36, 0.16, 0.68, 0.64);
                pushDoorBox(frameMat, 0.34, 0.84, 0.38, 0.56, 0.89, 0.62);
              }
              if (open) {
                pushDoorBox(leafMat, 0.03, 0.0, 0.02, 0.17, leafTop, 0.94);
              } else {
                pushDoorBox(leafMat, 0.11, 0.0, 0.44, 0.99, leafTop, 0.56);
              }
            } else if (side === 'right') {
              // Outer right jamb only (mirrored right half of wide arch!)
              pushDoorBox(frameMat, 0.89, 0.0, 0.36, 1.0, 1.0, 0.64);
              if (isUpper) {
                pushDoorBox(frameMat, 0.0, 0.89, 0.36, 0.89, 1.0, 0.64);
                pushDoorBox(frameMat, 0.66, 0.78, 0.36, 0.89, 0.89, 0.64);
                pushDoorBox(frameMat, 0.78, 0.68, 0.36, 0.89, 0.78, 0.64);
                pushDoorBox(frameMat, 0.84, 0.59, 0.36, 0.89, 0.68, 0.64);
                pushDoorBox(frameMat, 0.44, 0.84, 0.38, 0.66, 0.89, 0.62);
              }
              if (open) {
                pushDoorBox(leafMat, 0.83, 0.0, 0.02, 0.97, leafTop, 0.94);
              } else {
                pushDoorBox(leafMat, 0.01, 0.0, 0.44, 0.89, leafTop, 0.56);
              }
            } else {
              // Single door: both side jambs + compact rounded archway
              pushDoorBox(frameMat, 0.0, 0.0, 0.36, 0.11, 1.0, 0.64);
              pushDoorBox(frameMat, 0.89, 0.0, 0.36, 1.0, 1.0, 0.64);
              if (isUpper) {
                pushDoorBox(frameMat, 0.11, 0.86, 0.36, 0.89, 1.0, 0.64);
                pushDoorBox(frameMat, 0.11, 0.76, 0.36, 0.28, 0.86, 0.64);
                pushDoorBox(frameMat, 0.72, 0.76, 0.36, 0.89, 0.86, 0.64);
                pushDoorBox(frameMat, 0.11, 0.67, 0.36, 0.20, 0.76, 0.64);
                pushDoorBox(frameMat, 0.80, 0.67, 0.36, 0.89, 0.76, 0.64);
                pushDoorBox(frameMat, 0.11, 0.59, 0.36, 0.15, 0.67, 0.64);
                pushDoorBox(frameMat, 0.85, 0.59, 0.36, 0.89, 0.67, 0.64);
                pushDoorBox(frameMat, 0.28, 0.81, 0.38, 0.36, 0.86, 0.62);
                pushDoorBox(frameMat, 0.64, 0.81, 0.38, 0.72, 0.86, 0.62);
              }
              if (open) {
                pushDoorBox(leafMat, 0.03, 0.0, 0.02, 0.17, leafTop, 0.94);
              } else {
                pushDoorBox(leafMat, 0.11, 0.0, 0.44, 0.89, leafTop, 0.56);
              }
            }
            continue;
          }

          if (block === 'wood_stairs') {
            // 2-step 3D wooden staircase: 0 = ascends +Z, 1 = +X, 2 = -Z, 3 = -X
            const stairMat: keyof VoxelMaterialSet = tint ? 'woodStairsPainted' : 'woodStairs';
            const rot = this.getBlockRotation(x, y, z);
            pushBox(stairMat, 0, 0, 0, 1, 0.5, 1);
            if (rot === 0) {
              pushBox(stairMat, 0, 0.5, 0.5, 1, 1, 1);
            } else if (rot === 1) {
              pushBox(stairMat, 0.5, 0.5, 0, 1, 1, 1);
            } else if (rot === 2) {
              pushBox(stairMat, 0, 0.5, 0, 1, 1, 0.5);
            } else {
              pushBox(stairMat, 0, 0.5, 0, 0.5, 1, 1);
            }
            continue;
          }

          if ((block === 'tree_trunk' || block === 'wood') && isSlimTrunk(x, y, z)) {
            // Render natural living tree trunks sleekly (0.62 wide) with end caps so no hollow tube appears
            const isTrunkCutaway = this.occludingVoxels.has(`${x},${y},${z}`);
            const p0 = 0.19;
            const p1 = 0.81;
            const trunkSideMat: keyof VoxelMaterialSet = isTrunkCutaway
              ? 'cutaway'
              : tint
              ? 'woodPainted'
              : 'woodSide';
            const trunkTopMat: keyof VoxelMaterialSet = isTrunkCutaway
              ? 'cutaway'
              : tint
              ? 'woodPainted'
              : 'woodTop';
            const trunkTint = isTrunkCutaway ? null : tint;
            const trunkFaces: { name: 'px' | 'nx' | 'pz' | 'nz'; corners: [number, number, number][]; dir: [number, number, number] }[] = [
              { name: 'px', dir: [1, 0, 0], corners: [[p1, 0, p1], [p1, 0, p0], [p1, 1, p0], [p1, 1, p1]] },
              { name: 'nx', dir: [-1, 0, 0], corners: [[p0, 0, p0], [p0, 0, p1], [p0, 1, p1], [p0, 1, p0]] },
              { name: 'pz', dir: [0, 0, 1], corners: [[p0, 0, p1], [p1, 0, p1], [p1, 1, p1], [p0, 1, p1]] },
              { name: 'nz', dir: [0, 0, -1], corners: [[p1, 0, p0], [p0, 0, p0], [p0, 1, p0], [p1, 1, p0]] },
            ];
            for (const tf of trunkFaces) {
              pushQuad(getBucket(trunkSideMat), x, y, z, tf.corners, tf.dir, 1, trunkTint);
            }
            if (!isSlimTrunk(x, y + 1, z)) {
              pushQuad(
                getBucket(trunkTopMat),
                x,
                y,
                z,
                [
                  [p0, 1, p1],
                  [p1, 1, p1],
                  [p1, 1, p0],
                  [p0, 1, p0],
                ],
                [0, 1, 0],
                1,
                trunkTint
              );
            }
            if (!isSlimTrunk(x, y - 1, z)) {
              pushQuad(
                getBucket(isTrunkCutaway ? 'cutaway' : 'woodTop'),
                x,
                y,
                z,
                [
                  [p0, 0, p0],
                  [p1, 0, p0],
                  [p1, 0, p1],
                  [p0, 0, p1],
                ],
                [0, -1, 0],
                1,
                trunkTint
              );
            }
            continue;
          }

          if (block === 'leaves') {
            const isLeafCutaway = this.occludingVoxels.has(`${x},${y},${z}`);
            const bucket = getBucket(isLeafCutaway ? 'leavesCutaway' : 'leaves');
            for (const { name, spec } of FACES) {
              const nx = x + spec.dir[0];
              const ny = y + spec.dir[1];
              const nz = z + spec.dir[2];
              const neighborIsLeaves = this.getBlock(nx, ny, nz) === 'leaves';
              const neighborCutaway = this.occludingVoxels.has(`${nx},${ny},${nz}`);
              if (neighborIsLeaves && neighborCutaway === isLeafCutaway) continue;
              const mk = isLeafCutaway ? 'leavesCutaway' : materialKeyForFace(block, name);
              pushQuad(bucket ?? getBucket(mk), x, y, z, spec.corners, spec.dir, 1, isLeafCutaway ? null : tint);
            }
            continue;
          }

          const isCutaway = this.occludingVoxels.has(`${x},${y},${z}`);
          for (const { name, spec } of FACES) {
            const nx = x + spec.dir[0];
            const ny = y + spec.dir[1];
            const nz = z + spec.dir[2];
            const neighbor = this.getBlock(nx, ny, nz);
            const neighborCutaway = this.occludingVoxels.has(`${nx},${ny},${nz}`);
            const occluded =
              !neighborCutaway &&
              !isSlimTrunk(nx, ny, nz) &&
              neighbor !== 'air' &&
              neighbor !== 'water' &&
              neighbor !== 'water_flow' &&
              neighbor !== 'ladder' &&
              neighbor !== 'flower_red' &&
              neighbor !== 'flower_yellow' &&
              neighbor !== 'flower_blue' &&
              neighbor !== 'flower_purple' &&
              neighbor !== 'rope' &&
              neighbor !== 'web_trampoline' &&
              neighbor !== 'sleeping_bag' &&
              neighbor !== 'leaves' &&
              neighbor !== 'sapling' &&
              neighbor !== 'wood_wall' &&
              neighbor !== 'wood_window' &&
              neighbor !== 'wood_door' &&
              neighbor !== 'wood_stairs' &&
              neighbor !== 'flower_vase' &&
              neighbor !== 'glow_mushroom' &&
              neighbor !== 'firefly_lamp';
            if (occluded) continue;

            const mk: MatKey = isCutaway
              ? 'cutaway'
              : block === 'wood' && tint
              ? 'woodPainted'
              : materialKeyForFace(block, name);
            const fl = isCutaway ? { lf: 1, warm: 0 } : computeFaceLight(x, y, z, spec.dir[0], spec.dir[1], spec.dir[2]);
            pushQuad(getBucket(mk), x, y, z, spec.corners, spec.dir, 1, isCutaway ? null : tint, fl.lf, fl.warm);
          }
        }
      }
    }

    const group = new THREE.Group();
    group.name = `chunk-${key}`;

    for (const [mk, b] of buckets.entries()) {
      if (b.indices.length === 0) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(b.positions, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.normals, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uvs, 2));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(b.colors, 3));
      geo.setIndex(b.indices);
      geo.computeBoundingSphere();

      const mesh = new THREE.Mesh(geo, this.materials[mk]);
      const isWater = mk === 'water' || mk === 'waterFlow';
      const isTransparentPass =
        isWater || mk === 'cutaway' || mk === 'leavesCutaway' || mk === 'web' || mk === 'windowGlass';
      mesh.receiveShadow = !isTransparentPass;
      const isFlower =
        mk === 'flowerRed' || mk === 'flowerYellow' || mk === 'flowerBlue' || mk === 'flowerPurple';
      mesh.castShadow =
        !isTransparentPass &&
        mk !== 'ladder' &&
        mk !== 'rope' &&
        mk !== 'sapling' &&
        mk !== 'cloud' &&
        !isFlower &&
        mk !== 'fountainTop' &&
        mk !== 'fountainSide';
      mesh.userData.isTerrain = !isTransparentPass || mk === 'web' || mk === 'windowGlass';
      mesh.userData.isWater = isWater;
      group.add(mesh);
    }

    this.scene.add(group);
    this.groups.set(key, group);
  }

  rebuildChunks(keys: Iterable<string>): void {
    for (const key of keys) {
      const [cxs, czs] = key.split(',');
      const cx = Number(cxs);
      const cz = Number(czs);
      if (Number.isInteger(cx) && Number.isInteger(cz)) {
        this.rebuildChunk(cx, cz);
      }
    }
  }

  rebuildAll(chunksX: number, chunksZ: number): void {
    // Remove stale chunks outside the new world size (e.g. switching 7x7 -> 3x3)
    for (const [key, grp] of Array.from(this.groups.entries())) {
      const [cxs, czs] = key.split(',');
      const cx = Number(cxs);
      const cz = Number(czs);
      if (cx < 0 || cx >= chunksX || cz < 0 || cz >= chunksZ) {
        grp.traverse((obj) => {
          if (obj instanceof THREE.Mesh) obj.geometry.dispose();
        });
        this.scene.remove(grp);
        this.groups.delete(key);
      }
    }
    for (let cz = 0; cz < chunksZ; cz++) {
      for (let cx = 0; cx < chunksX; cx++) {
        this.rebuildChunk(cx, cz);
      }
    }
  }

  dispose(): void {
    for (const grp of this.groups.values()) {
      grp.traverse((obj) => {
        if (obj instanceof THREE.Mesh) obj.geometry.dispose();
      });
      this.scene.remove(grp);
    }
    this.groups.clear();
  }
}
