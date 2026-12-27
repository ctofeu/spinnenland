import * as THREE from 'three';
import { CHUNK_SIZE, WORLD_HEIGHT } from '@shared/constants';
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
  tintHex: string | null = null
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

          if (block === 'web_trampoline') {
            const bucket = getBucket('web');
            // Flat horizontal cobweb trampoline pad
            pushQuad(
              bucket,
              x,
              y,
              z,
              [
                [0.02, 0.22, 0.98],
                [0.98, 0.22, 0.98],
                [0.98, 0.22, 0.02],
                [0.02, 0.22, 0.02],
              ],
              [0, 1, 0]
            );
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

          const pushBox = (
            mk: MatKey,
            x0: number,
            y0: number,
            z0: number,
            x1: number,
            y1: number,
            z1: number
          ) => {
            const bkt = getBucket(mk);
            pushQuad(bkt, x, y, z, [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], 1, tint);
            pushQuad(bkt, x, y, z, [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], 1, tint);
            pushQuad(bkt, x, y, z, [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], 1, tint);
            pushQuad(bkt, x, y, z, [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], 1, tint);
            pushQuad(bkt, x, y, z, [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], 1, tint);
            pushQuad(bkt, x, y, z, [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], 1, tint);
          };

          if (block === 'wood_wall') {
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
            pushBox('woodWall', 0.32, 0, 0.32, 0.68, 1, 0.68);
            if (connectsWall(this.getBlock(x + 1, y, z))) {
              pushBox('woodWall', 0.68, 0, 0.34, 1, 1, 0.66);
            }
            if (connectsWall(this.getBlock(x - 1, y, z))) {
              pushBox('woodWall', 0, 0, 0.34, 0.32, 1, 0.66);
            }
            if (connectsWall(this.getBlock(x, y, z + 1))) {
              pushBox('woodWall', 0.34, 0, 0.68, 0.66, 1, 1);
            }
            if (connectsWall(this.getBlock(x, y, z - 1))) {
              pushBox('woodWall', 0.34, 0, 0, 0.66, 1, 0.32);
            }
            continue;
          }

          if (block === 'wood_window') {
            const bkt = getBucket('woodWindow');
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
            const rot = this.getBlockRotation(x, y, z);
            const open = this.isDoorOpen(x, y, z);
            if (rot % 2 === 1) {
              // Door spans along Z when closed; swings along X when open
              if (open) {
                pushBox('woodDoor', 0.02, 0, 0.02, 0.98, 1, 0.18);
              } else {
                pushBox('woodDoor', 0.42, 0, 0.02, 0.58, 1, 0.98);
              }
            } else {
              // Door spans along X when closed; swings along Z when open
              if (open) {
                pushBox('woodDoor', 0.02, 0, 0.02, 0.18, 1, 0.98);
              } else {
                pushBox('woodDoor', 0.02, 0, 0.42, 0.98, 1, 0.58);
              }
            }
            continue;
          }

          if (block === 'wood_stairs') {
            // 2-step 3D wooden staircase: 0 = ascends +Z, 1 = +X, 2 = -Z, 3 = -X
            const rot = this.getBlockRotation(x, y, z);
            pushBox('woodStairs', 0, 0, 0, 1, 0.5, 1);
            if (rot === 0) {
              pushBox('woodStairs', 0, 0.5, 0.5, 1, 1, 1);
            } else if (rot === 1) {
              pushBox('woodStairs', 0.5, 0.5, 0, 1, 1, 1);
            } else if (rot === 2) {
              pushBox('woodStairs', 0, 0.5, 0, 1, 1, 0.5);
            } else {
              pushBox('woodStairs', 0, 0.5, 0, 0.5, 1, 1);
            }
            continue;
          }

          if (block === 'wood' && isSlimTrunk(x, y, z)) {
            // Render natural living tree trunks sleekly (0.62 wide) with end caps so no hollow tube appears
            const p0 = 0.19;
            const p1 = 0.81;
            const trunkFaces: { name: 'px' | 'nx' | 'pz' | 'nz'; corners: [number, number, number][]; dir: [number, number, number] }[] = [
              { name: 'px', dir: [1, 0, 0], corners: [[p1, 0, p1], [p1, 0, p0], [p1, 1, p0], [p1, 1, p1]] },
              { name: 'nx', dir: [-1, 0, 0], corners: [[p0, 0, p0], [p0, 0, p1], [p0, 1, p1], [p0, 1, p0]] },
              { name: 'pz', dir: [0, 0, 1], corners: [[p0, 0, p1], [p1, 0, p1], [p1, 1, p1], [p0, 1, p1]] },
              { name: 'nz', dir: [0, 0, -1], corners: [[p1, 0, p0], [p0, 0, p0], [p0, 1, p0], [p1, 1, p0]] },
            ];
            for (const tf of trunkFaces) {
              pushQuad(getBucket('woodSide'), x, y, z, tf.corners, tf.dir, 1, tint);
            }
            if (!isSlimTrunk(x, y + 1, z)) {
              pushQuad(
                getBucket('woodTop'),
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
              neighbor !== 'wood_stairs';
            if (occluded) continue;

            const mk: MatKey = isCutaway ? 'cutaway' : materialKeyForFace(block, name);
            pushQuad(getBucket(mk), x, y, z, spec.corners, spec.dir, 1, isCutaway ? null : tint);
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
