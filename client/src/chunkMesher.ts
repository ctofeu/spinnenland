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
    case 'wood':
      return face === 'py' || face === 'ny' ? 'woodTop' : 'woodSide';
    case 'wood_wall':
      return 'woodWall';
    case 'wood_window':
      return 'woodWindow';
    case 'wood_door':
      return 'woodDoor';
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
    tmpPaintColor.set(tintHex).lerp(whiteColor, 0.18);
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
    const firstRoofY = new Int8Array(CHUNK_SIZE * CHUNK_SIZE);
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        let roofY = -1;
        for (let y = WORLD_HEIGHT - 1; y >= 0; y--) {
          const rb = this.getBlock(startX + lx, y, startZ + lz);
          if (
            isSolidBlock(rb) &&
            rb !== 'wood_window' &&
            rb !== 'wood_door' &&
            rb !== 'wood_stairs' &&
            rb !== 'cloud'
          ) {
            roofY = y;
            break;
          }
        }
        firstRoofY[lz * CHUNK_SIZE + lx] = roofY;
      }
    }
    const computeLight = (wx: number, wy: number, wz: number, lx: number, lz: number): { lf: number; warm: number } => {
      const roof = firstRoofY[lz * CHUNK_SIZE + lx];
      // Strictly under a solid opaque roof/ceiling (tunnel or enclosed house) = dim shade!
      let lf = roof > wy ? 0.28 : 1.0;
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
    const isSlimTrunk = (wx: number, wy: number, wz: number): boolean => {
      if (this.getBlock(wx, wy, wz) !== 'wood') return false;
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
          const { lf, warm } = computeLight(x, y, z, lx, lz);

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
            const useLf = mk === 'glowMushroom' || mk === 'fireflyLampGlass' ? 1 : lf;
            const useWarm = mk === 'glowMushroom' || mk === 'fireflyLampGlass' ? 0 : warm;
            pushQuad(bkt, x, y, z, [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], 1, t, useLf, useWarm);
            pushQuad(bkt, x, y, z, [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], 1, t, useLf, useWarm);
            pushQuad(bkt, x, y, z, [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], 1, t, useLf, useWarm);
            pushQuad(bkt, x, y, z, [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], 1, t, useLf, useWarm);
            pushQuad(bkt, x, y, z, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], 1, t, useLf, useWarm);
            pushQuad(bkt, x, y, z, [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], 1, t, useLf, useWarm);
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

          if (block === 'water') {
            // Crisp opaque stone-rimmed Sprudelquelle pedestal (0.86 tall), clickable & hold-mineable
            const topScale = 0.86;
            for (const { name, spec } of FACES) {
              const nbx = x + spec.dir[0];
              const nby = y + spec.dir[1];
              const nbz = z + spec.dir[2];
              const nb = this.getBlock(nbx, nby, nbz);
              const neighborCutaway = this.occludingVoxels.has(`${nbx},${nby},${nbz}`);
              const occluded =
                name !== 'py' &&
                !neighborCutaway &&
                !isSlimTrunk(nbx, nby, nbz) &&
                nb !== 'air' &&
                nb !== 'water' &&
                nb !== 'water_flow' &&
                nb !== 'ladder';
              if (occluded) continue;
              const mk: MatKey = name === 'py' || name === 'ny' ? 'fountainTop' : 'fountainSide';
              pushQuad(getBucket(mk), x, y, z, spec.corners, spec.dir, topScale, tint);
            }
            continue;
          }

          if (block === 'water_flow') {
            const above = this.getBlock(x, y + 1, z);
            const isWaterAbove = above === 'water' || above === 'water_flow';
            const topScale = isWaterAbove ? 1.0 : 0.78;
            const bucket = getBucket('waterFlow');
            if (!isWaterAbove) {
              pushQuad(bucket, x, y, z, FACES[2].spec.corners, FACES[2].spec.dir, topScale);
            }
            // Side faces only against air/ladder (clean waterfalls, zero internal seams)
            for (const { name, spec } of FACES) {
              if (name === 'py' || name === 'ny') continue;
              const nbx = x + spec.dir[0];
              const nby = y + spec.dir[1];
              const nbz = z + spec.dir[2];
              const nb = this.getBlock(nbx, nby, nbz);
              if (nb === 'air' || nb === 'ladder') {
                pushQuad(bucket, x, y, z, spec.corners, spec.dir, topScale);
              }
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
            const bkt = getBucket(tint ? 'woodWindowPainted' : 'woodWindow');
            const rot = this.getBlockRotation(x, y, z);
            if (rot % 2 === 1) {
              // Spans along Z (faces X)
              pushQuad(bkt, x, y, z, [[0.54, 0, 0], [0.54, 0, 1], [0.54, 1, 1], [0.54, 1, 0]], [1, 0, 0], 1, tint);
              pushQuad(bkt, x, y, z, [[0.46, 0, 1], [0.46, 0, 0], [0.46, 1, 0], [0.46, 1, 1]], [-1, 0, 0], 1, tint);
            } else {
              // Spans along X (faces Z)
              pushQuad(bkt, x, y, z, [[0, 0, 0.54], [1, 0, 0.54], [1, 1, 0.54], [0, 1, 0.54]], [0, 0, 1], 1, tint);
              pushQuad(bkt, x, y, z, [[1, 0, 0.46], [0, 0, 0.46], [0, 1, 0.46], [1, 1, 0.46]], [0, 0, -1], 1, tint);
            }
            continue;
          }

          if (block === 'wood_door') {
            // 2-block-tall cohesive archway door: single 1.6-block leaf + 0.4-block rounded arch frame!
            const rot = this.getBlockRotation(x, y, z);
            const open = this.isDoorOpen(x, y, z);
            const isUpper = this.getBlock(x, y - 1, z) === 'wood_door';
            const frameMat: keyof VoxelMaterialSet = tint ? 'woodFramePainted' : 'woodFrame';
            const leafMat: keyof VoxelMaterialSet = isUpper
              ? tint
                ? 'woodDoorUpperPainted'
                : 'woodDoorUpper'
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
                // Local u maps to Z, thickness v maps to X
                pushBox(mk, v0, y0, u0, v1, y1, u1);
              } else {
                // Local u maps to X, thickness v maps to Z
                pushBox(mk, u0, y0, v0, u1, y1, v1);
              }
            };

            // Side wooden jambs (stay fixed whether open or closed)
            pushDoorBox(frameMat, 0.0, 0.0, 0.36, 0.11, 1.0, 0.64);
            pushDoorBox(frameMat, 0.89, 0.0, 0.36, 1.0, 1.0, 0.64);

            // Upper half: 0.4-block rounded archway lintel (Torbogen) above y = 0.60
            if (isUpper) {
              // Stepped rounded arch segments forming a gentle semicircular opening
              pushDoorBox(frameMat, 0.11, 0.86, 0.36, 0.89, 1.0, 0.64);
              pushDoorBox(frameMat, 0.11, 0.76, 0.36, 0.28, 0.86, 0.64);
              pushDoorBox(frameMat, 0.72, 0.76, 0.36, 0.89, 0.86, 0.64);
              pushDoorBox(frameMat, 0.11, 0.67, 0.36, 0.20, 0.76, 0.64);
              pushDoorBox(frameMat, 0.80, 0.67, 0.36, 0.89, 0.76, 0.64);
              pushDoorBox(frameMat, 0.11, 0.59, 0.36, 0.15, 0.67, 0.64);
              pushDoorBox(frameMat, 0.85, 0.59, 0.36, 0.89, 0.67, 0.64);
              // Subtle inner keystone arch band above the 1.6 leaf
              pushDoorBox(frameMat, 0.28, 0.81, 0.38, 0.36, 0.86, 0.62);
              pushDoorBox(frameMat, 0.64, 0.81, 0.38, 0.72, 0.86, 0.62);
            }

            // Unified 1.6-tall single door leaf (lower 1.0 + upper 0.6)
            if (open) {
              pushDoorBox(leafMat, 0.03, 0.0, 0.02, 0.17, leafTop, 0.94);
            } else {
              pushDoorBox(leafMat, 0.11, 0.0, 0.44, 0.89, leafTop, 0.56);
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

          if (block === 'wood' && isSlimTrunk(x, y, z)) {
            // Render natural living tree trunks sleekly (0.62 wide) with end caps so no hollow tube appears
            const p0 = 0.19;
            const p1 = 0.81;
            const trunkSideMat: keyof VoxelMaterialSet = tint ? 'woodPainted' : 'woodSide';
            const trunkTopMat: keyof VoxelMaterialSet = tint ? 'woodPainted' : 'woodTop';
            const trunkFaces: { name: 'px' | 'nx' | 'pz' | 'nz'; corners: [number, number, number][]; dir: [number, number, number] }[] = [
              { name: 'px', dir: [1, 0, 0], corners: [[p1, 0, p1], [p1, 0, p0], [p1, 1, p0], [p1, 1, p1]] },
              { name: 'nx', dir: [-1, 0, 0], corners: [[p0, 0, p0], [p0, 0, p1], [p0, 1, p1], [p0, 1, p0]] },
              { name: 'pz', dir: [0, 0, 1], corners: [[p0, 0, p1], [p1, 0, p1], [p1, 1, p1], [p0, 1, p1]] },
              { name: 'nz', dir: [0, 0, -1], corners: [[p1, 0, p0], [p0, 0, p0], [p0, 1, p0], [p1, 1, p0]] },
            ];
            for (const tf of trunkFaces) {
              pushQuad(getBucket(trunkSideMat), x, y, z, tf.corners, tf.dir, 1, tint);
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
                tint
              );
            }
            if (!isSlimTrunk(x, y - 1, z)) {
              pushQuad(
                getBucket('woodTop'),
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
                tint
              );
            }
            continue;
          }

          if (block === 'leaves') {
            const bucket = getBucket('leaves');
            for (const { name, spec } of FACES) {
              const nx = x + spec.dir[0];
              const ny = y + spec.dir[1];
              const nz = z + spec.dir[2];
              if (this.getBlock(nx, ny, nz) === 'leaves') continue;
              const mk = materialKeyForFace(block, name);
              pushQuad(bucket ?? getBucket(mk), x, y, z, spec.corners, spec.dir, 1, tint);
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
            pushQuad(getBucket(mk), x, y, z, spec.corners, spec.dir, 1, isCutaway ? null : tint, isCutaway ? 1 : lf, isCutaway ? 0 : warm);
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
        isWater || mk === 'cutaway' || mk === 'web' || mk === 'woodWindow';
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
      mesh.userData.isTerrain = !isTransparentPass || mk === 'web' || mk === 'woodWindow';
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
