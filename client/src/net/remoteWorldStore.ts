import { BLOCK_PALETTE, CHUNK_SIZE, WORLD_HEIGHT } from '@shared/constants';
import { decodeChunkRLE } from '@shared/rle';
import { serializeSave } from '@shared/saveFormat';
import type {
  BlockRotation,
  BlockType,
  ChunkData,
  ServerMessage,
  SpinnenlandSaveFile,
  WorldSnapshot,
} from '@shared/types';
import { expandBorderChunks, type DirtyChunkSignal } from './types';

export class RemoteWorldStore {
  private worldBlocks = new Map<string, Uint8Array>();
  private waterLevels: Record<string, number> = {};
  private fountainStrengths: Record<string, 1 | 2 | 3> = {};
  private blockColors: Record<string, string> = {};
  private blockRotations: Record<string, BlockRotation> = {};
  private openDoors = new Set<string>();
  private palette: BlockType[] = [...BLOCK_PALETTE];
  private pendingDirtyChunks = new Set<string>();
  private latestSnapshot: WorldSnapshot | null = null;

  private applySnapshotChunks(snap: WorldSnapshot): void {
    this.palette = snap.palette;
    if (!snap.chunks) return;
    const expectedVol = snap.chunkSize * snap.worldHeight * snap.chunkSize;
    this.worldBlocks.clear();
    for (const sc of snap.chunks) {
      const decoded = decodeChunkRLE(sc.rle, expectedVol, snap.palette.length);
      this.worldBlocks.set(`${sc.cx},${sc.cz}`, decoded);
    }
  }

  private applyBlockUpdate(x: number, y: number, z: number, block: BlockType): void {
    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);
    const lx = x - cx * CHUNK_SIZE;
    const lz = z - cz * CHUNK_SIZE;
    const arr = this.worldBlocks.get(`${cx},${cz}`);
    if (!arr || y < 0 || y >= WORLD_HEIGHT) return;
    const id = this.palette.indexOf(block);
    arr[(y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx] = id >= 0 ? id : 0;
  }

  getBlock(x: number, y: number, z: number): BlockType {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    if (ix < 0 || iz < 0 || iy < 0 || iy >= WORLD_HEIGHT) return 'air';
    const cx = Math.floor(ix / CHUNK_SIZE);
    const cz = Math.floor(iz / CHUNK_SIZE);
    const lx = ix - cx * CHUNK_SIZE;
    const lz = iz - cz * CHUNK_SIZE;
    const arr = this.worldBlocks.get(`${cx},${cz}`);
    if (!arr) return 'air';
    return this.palette[arr[(iy * CHUNK_SIZE + lz) * CHUNK_SIZE + lx]] ?? 'air';
  }

  getBlockColor(x: number, y: number, z: number): string | null {
    return this.blockColors[`${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`] ?? null;
  }

  getBlockRotation(x: number, y: number, z: number): BlockRotation {
    return this.blockRotations[`${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`] ?? 0;
  }

  isDoorOpen(x: number, y: number, z: number): boolean {
    return this.openDoors.has(`${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`);
  }

  getWaterLevel(x: number, y: number, z: number): number {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    const b = this.getBlock(ix, iy, iz);
    if (b === 'water') return 5;
    if (b === 'water_flow') return this.waterLevels[`${ix},${iy},${iz}`] ?? 1;
    return 0;
  }

  getFountainStrength(x: number, y: number, z: number): 1 | 2 | 3 {
    return this.fountainStrengths[`${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`] ?? 2;
  }

  getWaterSourceCount(): number {
    const waterId = this.palette.indexOf('water');
    if (waterId < 0) return 0;
    let count = 0;
    for (const arr of this.worldBlocks.values()) {
      for (let i = 0; i < arr.length; i++) {
        if (arr[i] === waterId) count++;
      }
    }
    return count;
  }

  applyServerMessage(
    msg: ServerMessage
  ): { snapshot: WorldSnapshot; dirtyChunks: DirtyChunkSignal; assignedPlayerId?: string } | null {
    if (msg.type === 'welcome') {
      if (msg.snapshot.waterLevels) this.waterLevels = msg.snapshot.waterLevels;
      if (msg.snapshot.fountainStrengths) this.fountainStrengths = msg.snapshot.fountainStrengths;
      if (msg.snapshot.blockColors) this.blockColors = msg.snapshot.blockColors;
      if (msg.snapshot.blockRotations) this.blockRotations = msg.snapshot.blockRotations;
      if (msg.snapshot.openDoors) this.openDoors = new Set(msg.snapshot.openDoors);
      this.applySnapshotChunks(msg.snapshot);
      this.pendingDirtyChunks.clear();
      this.latestSnapshot = msg.snapshot;
      return {
        snapshot: msg.snapshot,
        dirtyChunks: 'all',
        assignedPlayerId: msg.playerId,
      };
    }

    if (msg.type === 'chunkUpdates') {
      for (const u of msg.updates) {
        this.applyBlockUpdate(u.x, u.y, u.z, u.block);
        expandBorderChunks(u.x, u.z, this.pendingDirtyChunks);
      }
      return null;
    }

    if (msg.type === 'snapshot') {
      if (msg.snapshot.fountainStrengths) {
        this.fountainStrengths = msg.snapshot.fountainStrengths;
      }
      if (msg.snapshot.blockColors) {
        const nextColors = msg.snapshot.blockColors;
        for (const [k, v] of Object.entries(nextColors)) {
          if (this.blockColors[k] !== v) {
            const [xs, , zs] = k.split(',');
            expandBorderChunks(Number(xs), Number(zs), this.pendingDirtyChunks);
          }
        }
        for (const k of Object.keys(this.blockColors)) {
          if (!(k in nextColors)) {
            const [xs, , zs] = k.split(',');
            expandBorderChunks(Number(xs), Number(zs), this.pendingDirtyChunks);
          }
        }
        this.blockColors = nextColors;
      }
      if (msg.snapshot.blockRotations) {
        const nextRots = msg.snapshot.blockRotations;
        for (const [k, v] of Object.entries(nextRots)) {
          if (this.blockRotations[k] !== v) {
            const [xs, , zs] = k.split(',');
            expandBorderChunks(Number(xs), Number(zs), this.pendingDirtyChunks);
          }
        }
        for (const k of Object.keys(this.blockRotations)) {
          if (!(k in nextRots)) {
            const [xs, , zs] = k.split(',');
            expandBorderChunks(Number(xs), Number(zs), this.pendingDirtyChunks);
          }
        }
        this.blockRotations = nextRots;
      }
      if (msg.snapshot.openDoors) {
        const nextDoors = new Set(msg.snapshot.openDoors);
        for (const k of nextDoors) {
          if (!this.openDoors.has(k)) {
            const [xs, , zs] = k.split(',');
            expandBorderChunks(Number(xs), Number(zs), this.pendingDirtyChunks);
          }
        }
        for (const k of this.openDoors) {
          if (!nextDoors.has(k)) {
            const [xs, , zs] = k.split(',');
            expandBorderChunks(Number(xs), Number(zs), this.pendingDirtyChunks);
          }
        }
        this.openDoors = nextDoors;
      }
      if (msg.snapshot.waterLevels) {
        const nextLevels = msg.snapshot.waterLevels;
        for (const [k, v] of Object.entries(nextLevels)) {
          if (this.waterLevels[k] !== v) {
            const [xs, , zs] = k.split(',');
            expandBorderChunks(Number(xs), Number(zs), this.pendingDirtyChunks);
          }
        }
        for (const k of Object.keys(this.waterLevels)) {
          if (!(k in nextLevels)) {
            const [xs, , zs] = k.split(',');
            expandBorderChunks(Number(xs), Number(zs), this.pendingDirtyChunks);
          }
        }
        this.waterLevels = nextLevels;
      }
      const hadChunks = Boolean(msg.snapshot.chunks);
      if (hadChunks) this.applySnapshotChunks(msg.snapshot);
      let signal: DirtyChunkSignal = null;
      if (hadChunks) {
        signal = 'all';
      } else if (this.pendingDirtyChunks.size > 0) {
        signal = Array.from(this.pendingDirtyChunks);
      }
      this.pendingDirtyChunks.clear();
      this.latestSnapshot = msg.snapshot;
      return { snapshot: msg.snapshot, dirtyChunks: signal };
    }

    return null;
  }

  exportClientSave(): SpinnenlandSaveFile {
    const snap = this.latestSnapshot;
    if (!snap) {
      throw new Error('No world snapshot received yet');
    }
    const chunks = new Map<string, ChunkData>();
    for (const [key, blocks] of this.worldBlocks.entries()) {
      const [cxs, czs] = key.split(',');
      chunks.set(key, {
        cx: Number(cxs),
        cz: Number(czs),
        blocks,
      });
    }
    return serializeSave({
      seed: snap.seed,
      worldChunksX: snap.worldChunksX,
      worldChunksZ: snap.worldChunksZ,
      chunks,
      players: snap.players,
      personalSpiders: snap.personalSpiders,
      worldSpiders: snap.worldSpiders,
      balloons: snap.balloons,
      waterLevels: this.waterLevels,
      fountainStrengths: this.fountainStrengths,
      blockColors: this.blockColors,
      blockRotations: this.blockRotations,
      openDoors: Array.from(this.openDoors),
      nightMode: snap.nightMode,
      dayTime: snap.dayTime,
      dayCount: snap.dayCount,
      nightBalloon: snap.nightBalloon ?? null,
      glowCocoon: snap.glowCocoon ?? null,
      worldConfig: snap.worldConfig,
      worldRevision: snap.worldRevision,
    });
  }
}

