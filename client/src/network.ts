import {
  BLOCK_PALETTE,
  CHUNK_SIZE,
  TICK_INTERVAL_MS,
  WORLD_HEIGHT,
} from '@shared/constants';
import { decodeChunkRLE } from '@shared/rle';
import { WorldSimulation } from '@shared/simulation';
import type {
  BlockType,
  ClientCommand,
  ServerMessage,
  SpinnenlandSaveFile,
  WorldSnapshot,
} from '@shared/types';

export interface SessionInfo {
  mode: 'local' | 'lan';
  roomCode: string;
  joinUrl: string;
  qrSvg: string;
  frozenCount: number;
}

export type DirtyChunkSignal = string[] | 'all' | null;

function expandBorderChunks(x: number, z: number, out: Set<string>): void {
  const cx = Math.floor(x / CHUNK_SIZE);
  const cz = Math.floor(z / CHUNK_SIZE);
  out.add(`${cx},${cz}`);
  const lx = x - cx * CHUNK_SIZE;
  const lz = z - cz * CHUNK_SIZE;
  if (lx === 0 && cx > 0) out.add(`${cx - 1},${cz}`);
  if (lx === CHUNK_SIZE - 1) out.add(`${cx + 1},${cz}`);
  if (lz === 0 && cz > 0) out.add(`${cx},${cz - 1}`);
  if (lz === CHUNK_SIZE - 1) out.add(`${cx},${cz + 1}`);
}

export interface GameAdapter {
  readonly mode: 'local' | 'lan';
  readonly playerId: string;
  getSession(): SessionInfo;
  getBlock(x: number, y: number, z: number): BlockType;
  getBlockColor(x: number, y: number, z: number): string | null;
  isDoorOpen(x: number, y: number, z: number): boolean;
  getWaterLevel(x: number, y: number, z: number): number;
  getFountainStrength(x: number, y: number, z: number): 1 | 2 | 3;
  getWaterSourceCount(): number;
  sendCommand(cmd: ClientCommand): void;
  exportSave(): Promise<SpinnenlandSaveFile>;
  importSave(save: SpinnenlandSaveFile): Promise<void>;
  refreshSession(): Promise<SessionInfo>;
  cleanupDisconnected(): Promise<void>;
  onSnapshot(cb: (snapshot: WorldSnapshot, dirtyChunks: DirtyChunkSignal) => void): void;
  start(): Promise<void>;
  dispose(): void;
}

function getOrCreatePlayerId(): string {
  const key = 'spinnenland_player_id';
  try {
    const existing = localStorage.getItem(key);
    if (existing) return existing;
    const created = `kid-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(key, created);
    return created;
  } catch {
    return `kid-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export class LocalGameAdapter implements GameAdapter {
  readonly mode = 'local' as const;
  readonly playerId: string;
  readonly sim: WorldSimulation;
  private listener: ((snapshot: WorldSnapshot, dirtyChunks: DirtyChunkSignal) => void) | null = null;
  private timer: number | null = null;

  constructor(seed = 421337) {
    this.playerId = getOrCreatePlayerId();
    this.sim = new WorldSimulation(seed);
    this.sim.connectPlayer(this.playerId);
  }

  getSession(): SessionInfo {
    return {
      mode: 'local',
      roomCode: '',
      joinUrl: window.location.href,
      qrSvg: '',
      frozenCount: 0,
    };
  }

  getBlock(x: number, y: number, z: number): BlockType {
    return this.sim.getBlock(x, y, z);
  }

  getBlockColor(x: number, y: number, z: number): string | null {
    return this.sim.blockColors.get(`${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`) ?? null;
  }

  isDoorOpen(x: number, y: number, z: number): boolean {
    return this.sim.openDoors.has(`${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`);
  }

  getWaterLevel(x: number, y: number, z: number): number {
    return this.sim.getWaterLevel(x, y, z);
  }

  getFountainStrength(x: number, y: number, z: number): 1 | 2 | 3 {
    return this.sim.fountainStrengths.get(`${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`) ?? 2;
  }

  getWaterSourceCount(): number {
    return this.sim.countWaterSources();
  }

  sendCommand(cmd: ClientCommand): void {
    this.sim.enqueueCommand(this.playerId, cmd);
  }

  async exportSave(): Promise<SpinnenlandSaveFile> {
    return this.sim.exportSave();
  }

  async importSave(save: SpinnenlandSaveFile): Promise<void> {
    this.sim.loadSave(save);
    this.sim.connectPlayer(this.playerId);
    this.listener?.(this.sim.getSnapshot(true, []), 'all');
  }

  async refreshSession(): Promise<SessionInfo> {
    return this.getSession();
  }

  async cleanupDisconnected(): Promise<void> {
    this.sim.cleanupDisconnectedPlayers();
  }

  onSnapshot(cb: (snapshot: WorldSnapshot, dirtyChunks: DirtyChunkSignal) => void): void {
    this.listener = cb;
  }

  async start(): Promise<void> {
    this.listener?.(this.sim.getSnapshot(true, []), 'all');
    this.timer = window.setInterval(() => {
      const events = this.sim.tick(TICK_INTERVAL_MS);
      const dirty = this.sim.consumeDirtyChunks();
      const updates = this.sim.consumeChunkUpdates();
      const waterChanged = this.sim.consumeWaterChanged();
      const out = new Set<string>(dirty);
      for (const u of updates) {
        expandBorderChunks(u.x, u.z, out);
      }
      const signal: DirtyChunkSignal =
        out.size > 0 ? Array.from(out) : waterChanged ? 'all' : null;
      this.listener?.(this.sim.getSnapshot(false, events), signal);
    }, TICK_INTERVAL_MS);
  }

  dispose(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

export class LanGameAdapter implements GameAdapter {
  readonly mode = 'lan' as const;
  playerId: string;
  private session: SessionInfo;
  private ws: WebSocket | null = null;
  private listener: ((snapshot: WorldSnapshot, dirtyChunks: DirtyChunkSignal) => void) | null = null;
  private worldBlocks = new Map<string, Uint8Array>();
  private waterLevels: Record<string, number> = {};
  private fountainStrengths: Record<string, 1 | 2 | 3> = {};
  private blockColors: Record<string, string> = {};
  private openDoors = new Set<string>();
  private palette: BlockType[] = [...BLOCK_PALETTE];
  private disposed = false;
  private reconnectTimer: number | null = null;
  private pendingDirtyChunks = new Set<string>();

  constructor(initialSession: SessionInfo) {
    this.playerId = getOrCreatePlayerId();
    this.session = initialSession;
  }

  getSession(): SessionInfo {
    return this.session;
  }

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

  sendCommand(cmd: ClientCommand): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(cmd));
    }
  }

  async exportSave(): Promise<SpinnenlandSaveFile> {
    const res = await fetch('/api/save');
    if (!res.ok) throw new Error('Failed to download save');
    return (await res.json()) as SpinnenlandSaveFile;
  }

  async importSave(_save: SpinnenlandSaveFile): Promise<void> {
    // Save import in LAN mode is handled on host startup; no-op safely here.
  }

  async refreshSession(): Promise<SessionInfo> {
    const res = await fetch('/api/session');
    if (res.ok) {
      const data = await res.json();
      this.session = {
        mode: 'lan',
        roomCode: data.roomCode ?? '',
        joinUrl: data.joinUrl ?? window.location.href,
        qrSvg: data.qrSvg ?? '',
        frozenCount: data.frozenCount ?? 0,
      };
    }
    return this.session;
  }

  async cleanupDisconnected(): Promise<void> {
    await fetch('/api/host/cleanup-disconnected', { method: 'POST' });
    await this.refreshSession();
  }

  onSnapshot(cb: (snapshot: WorldSnapshot, dirtyChunks: DirtyChunkSignal) => void): void {
    this.listener = cb;
  }

  private connectWs(): void {
    if (this.disposed) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const roomParam = new URLSearchParams(window.location.search).get('room') || this.session.roomCode;
    const wsUrl = `${proto}//${window.location.host}/ws?playerId=${encodeURIComponent(
      this.playerId
    )}&room=${encodeURIComponent(roomParam)}`;
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    ws.addEventListener('message', (evt) => {
      try {
        const msg = JSON.parse(String(evt.data)) as ServerMessage;
        if (msg.type === 'welcome') {
          this.playerId = msg.playerId;
          if (msg.snapshot.waterLevels) this.waterLevels = msg.snapshot.waterLevels;
          if (msg.snapshot.fountainStrengths) this.fountainStrengths = msg.snapshot.fountainStrengths;
          if (msg.snapshot.blockColors) this.blockColors = msg.snapshot.blockColors;
          if (msg.snapshot.openDoors) this.openDoors = new Set(msg.snapshot.openDoors);
          this.applySnapshotChunks(msg.snapshot);
          this.pendingDirtyChunks.clear();
          this.listener?.(msg.snapshot, 'all');
        } else if (msg.type === 'chunkUpdates') {
          for (const u of msg.updates) {
            this.applyBlockUpdate(u.x, u.y, u.z, u.block);
            expandBorderChunks(u.x, u.z, this.pendingDirtyChunks);
          }
        } else if (msg.type === 'snapshot') {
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
          this.listener?.(msg.snapshot, signal);
        }
      } catch {
        // Ignore malformed server frame
      }
    });

    ws.addEventListener('close', () => {
      if (!this.disposed) {
        this.reconnectTimer = window.setTimeout(() => this.connectWs(), 1500);
      }
    });
  }

  async start(): Promise<void> {
    this.connectWs();
  }

  dispose(): void {
    this.disposed = true;
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    this.ws?.close();
  }
}

export async function createGameAdapter(): Promise<GameAdapter> {
  // Probe local LAN host API first (same-origin avoids mixed content)
  try {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 800);
    const res = await fetch('/api/session', { signal: controller.signal });
    clearTimeout(timeout);
    if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
      const data = await res.json();
      if (data && data.mode === 'lan') {
        return new LanGameAdapter({
          mode: 'lan',
          roomCode: data.roomCode ?? '',
          joinUrl: data.joinUrl ?? window.location.href,
          qrSvg: data.qrSvg ?? '',
          frozenCount: data.frozenCount ?? 0,
        });
      }
    }
  } catch {
    // No LAN host detected (e.g. GitHub Pages) -> start local singleplayer
  }
  return new LocalGameAdapter();
}
