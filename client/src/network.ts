import type { MessageAction, Room } from 'trystero';
import {
  AUTOSAVE_INTERVAL_MS,
  BLOCK_PALETTE,
  CHUNK_SIZE,
  TICK_INTERVAL_MS,
  WORLD_HEIGHT,
  clampWorldChunks,
  randomWorldSeed,
} from '@shared/constants';
import { decodeChunkRLE } from '@shared/rle';
import { serializeSave } from '@shared/saveFormat';
import { WorldSimulation } from '@shared/simulation';
import { isValidClientCommand } from '@shared/validation';
import type {
  BlockRotation,
  BlockType,
  ChunkData,
  ClientCommand,
  ServerMessage,
  SpinnenlandSaveFile,
  WorldGenOptions,
  WorldSnapshot,
} from '@shared/types';
import { loadLocalWorldSave, saveLocalWorldSave } from './localSaveStore';

export type SessionMode = 'local' | 'lan' | 'p2p-host' | 'p2p-client';

export interface SessionInfo {
  mode: SessionMode;
  roomCode: string;
  joinUrl: string;
  qrSvg: string;
  frozenCount: number;
  connected?: boolean;
  peerCount?: number;
  isHostAdmin?: boolean;
  seed?: number;
  sizeChunks?: number;
  walkableClouds?: boolean;
  nightMode?: boolean;
}

export type DirtyChunkSignal = string[] | 'all' | null;

const P2P_APP_ID = 'spinnenland-p2p-v1';
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(length = 10): string {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let code = '';
  for (let i = 0; i < length; i++) code += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
  return code;
}

function buildP2pJoinUrl(code: string): string {
  return `${window.location.origin}${window.location.pathname}?p2p=${encodeURIComponent(code)}`;
}

async function makeQrSvg(url: string): Promise<string> {
  try {
    const { default: QRCode } = await import('qrcode');
    return await QRCode.toString(url, { type: 'svg', margin: 1 });
  } catch {
    return '';
  }
}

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
  readonly mode: SessionMode;
  readonly playerId: string;
  getSession(): SessionInfo;
  getBlock(x: number, y: number, z: number): BlockType;
  getBlockColor(x: number, y: number, z: number): string | null;
  getBlockRotation(x: number, y: number, z: number): BlockRotation;
  isDoorOpen(x: number, y: number, z: number): boolean;
  getWaterLevel(x: number, y: number, z: number): number;
  getFountainStrength(x: number, y: number, z: number): 1 | 2 | 3;
  getWaterSourceCount(): number;
  sendCommand(cmd: ClientCommand): void;
  exportSave(): Promise<SpinnenlandSaveFile>;
  importSave(save: SpinnenlandSaveFile): Promise<void>;
  refreshSession(): Promise<SessionInfo>;
  cleanupDisconnected(): Promise<void>;
  createNewWorld?(opts: {
    seed: number;
    sizeChunks: number;
    walkableClouds: boolean;
    nightMode?: boolean;
  }): Promise<void>;
  onSnapshot(cb: (snapshot: WorldSnapshot, dirtyChunks: DirtyChunkSignal) => void): void;
  onSessionChange?(cb: () => void): void;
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

/**
 * Shared client-side replicated world store used by both LanGameAdapter and P2pClientAdapter.
 */
class RemoteWorldStore {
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
      silkBalls: snap.silkBalls,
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
    });
  }
}

export class LocalGameAdapter implements GameAdapter {
  private _mode: SessionMode = 'local';
  readonly playerId: string;
  sim: WorldSimulation;
  private listener: ((snapshot: WorldSnapshot, dirtyChunks: DirtyChunkSignal) => void) | null = null;
  private statusListener: (() => void) | null = null;
  private timer: number | null = null;
  private autosaveTimer: number | null = null;
  private handlePageHide = () => {
    this.persistAutosave();
  };
  private handleVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      this.persistAutosave();
    }
  };

  // Optional on-demand WebRTC P2P Browser-Host state
  private p2pRoom: Room | null = null;
  private p2pStarting: Promise<SessionInfo> | null = null;
  private p2pSrvAction: MessageAction<string> | null = null;
  private peerToPlayer = new Map<string, string>();
  private playerToPeer = new Map<string, string>();
  private p2pCode = '';
  private p2pJoinUrl = '';
  private p2pQrSvg = '';

  constructor(
    seed = randomWorldSeed(),
    options: WorldGenOptions = {},
    initialSave: SpinnenlandSaveFile | null = null
  ) {
    this.playerId = getOrCreatePlayerId();
    this.sim = new WorldSimulation(seed, options);
    if (initialSave) {
      try {
        this.sim.loadSave(initialSave);
      } catch {
        // Fallback cleanly to freshly generated world if autosave fails to load
      }
    }
    this.sim.connectPlayer(this.playerId);
  }

  private persistAutosave(): void {
    try {
      void saveLocalWorldSave(this.sim.exportSave());
    } catch {
      // Ignore silent browser storage errors
    }
  }

  get mode(): SessionMode {
    return this._mode;
  }

  private getFrozenCount(): number {
    let count = 0;
    for (const p of this.sim.players.values()) {
      if (!p.connected && p.frozen) count++;
    }
    return count;
  }

  getSession(): SessionInfo {
    if (this._mode === 'p2p-host') {
      return {
        mode: 'p2p-host',
        roomCode: this.p2pCode,
        joinUrl: this.p2pJoinUrl,
        qrSvg: this.p2pQrSvg,
        frozenCount: this.getFrozenCount(),
        connected: true,
        peerCount: this.peerToPlayer.size,
        isHostAdmin: true,
        seed: this.sim.seed,
        sizeChunks: this.sim.worldChunksX,
        walkableClouds: this.sim.walkableClouds,
        nightMode: this.sim.nightMode,
      };
    }
    return {
      mode: 'local',
      roomCode: '',
      joinUrl: window.location.href,
      qrSvg: '',
      frozenCount: this.getFrozenCount(),
      connected: true,
      peerCount: 0,
      isHostAdmin: true,
      seed: this.sim.seed,
      sizeChunks: this.sim.worldChunksX,
      walkableClouds: this.sim.walkableClouds,
      nightMode: this.sim.nightMode,
    };
  }

  private async startP2pHost(): Promise<SessionInfo> {
    if (this.p2pRoom) return this.getSession();
    if (this.p2pStarting) return this.p2pStarting;

    this.p2pStarting = (async () => {
      const code = generateRoomCode();
      const joinUrl = buildP2pJoinUrl(code);
      const qrSvg = await makeQrSvg(joinUrl);

      const { joinRoom } = await import('trystero');
      const room = joinRoom({ appId: P2P_APP_ID }, code);
      const helloAction = room.makeAction<string>('hello');
      const cmdAction = room.makeAction<string>('cmd');
      const srvAction = room.makeAction<string>('srv');

      this.p2pRoom = room;
      this.p2pSrvAction = srvAction;
      this.p2pCode = code;
      this.p2pJoinUrl = joinUrl;
      this.p2pQrSvg = qrSvg;
      this._mode = 'p2p-host';

      helloAction.onMessage((clientPlayerId, { peerId }) => {
        const cleanId =
          typeof clientPlayerId === 'string' && clientPlayerId.trim().length > 0
            ? clientPlayerId.trim().slice(0, 64)
            : `guest-${peerId.slice(0, 8)}`;
        const prevPeer = this.playerToPeer.get(cleanId);
        if (prevPeer && prevPeer !== peerId) {
          this.peerToPlayer.delete(prevPeer);
        }
        this.peerToPlayer.set(peerId, cleanId);
        this.playerToPeer.set(cleanId, peerId);
        this.sim.connectPlayer(cleanId);

        const welcomeMsg: ServerMessage = {
          type: 'welcome',
          playerId: cleanId,
          roomCode: this.p2pCode,
          snapshot: this.sim.getSnapshot(true, []),
        };
        void srvAction.send(JSON.stringify(welcomeMsg), { target: peerId }).catch(() => {
          // Ignore transient send error if peer already left
        });
        this.statusListener?.();
      });

      cmdAction.onMessage((raw, { peerId }) => {
        const clientPlayerId = this.peerToPlayer.get(peerId);
        if (!clientPlayerId) return;
        try {
          const parsed: unknown = JSON.parse(raw);
          if (isValidClientCommand(parsed)) {
            if (parsed.type === 'setBedtimeMode') return; // Host-only control
            this.sim.enqueueCommand(clientPlayerId, parsed);
          }
        } catch {
          // Ignore malformed peer command
        }
      });

      room.onPeerLeave(({ peerId }) => {
        const clientPlayerId = this.peerToPlayer.get(peerId);
        this.peerToPlayer.delete(peerId);
        if (clientPlayerId && this.playerToPeer.get(clientPlayerId) === peerId) {
          this.playerToPeer.delete(clientPlayerId);
          this.sim.disconnectPlayer(clientPlayerId);
        }
        this.statusListener?.();
      });

      this.statusListener?.();
      return this.getSession();
    })();

    try {
      return await this.p2pStarting;
    } finally {
      this.p2pStarting = null;
    }
  }

  private broadcastToPeers(msg: ServerMessage): void {
    if (!this.p2pSrvAction || this.peerToPlayer.size === 0) return;
    const targets = Array.from(this.peerToPlayer.keys());
    void this.p2pSrvAction.send(JSON.stringify(msg), { target: targets }).catch(() => {
      // Ignore transient broadcast errors
    });
  }

  getBlock(x: number, y: number, z: number): BlockType {
    return this.sim.getBlock(x, y, z);
  }

  getBlockColor(x: number, y: number, z: number): string | null {
    return this.sim.blockColors.get(`${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`) ?? null;
  }

  getBlockRotation(x: number, y: number, z: number): BlockRotation {
    return this.sim.blockRotations.get(`${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`) ?? 0;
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
    this.persistAutosave();
    const fullSnap = this.sim.getSnapshot(true, []);
    this.listener?.(fullSnap, 'all');
    if (this.peerToPlayer.size > 0) {
      this.broadcastToPeers({ type: 'snapshot', snapshot: fullSnap });
    }
  }

  async refreshSession(): Promise<SessionInfo> {
    if (!this.p2pRoom) {
      return this.startP2pHost();
    }
    return this.getSession();
  }

  async cleanupDisconnected(): Promise<void> {
    this.sim.cleanupDisconnectedPlayers();
    this.statusListener?.();
  }

  async createNewWorld(opts: {
    seed: number;
    sizeChunks: number;
    walkableClouds: boolean;
    nightMode?: boolean;
  }): Promise<void> {
    const cleanSeed = Number.isFinite(opts.seed) ? Math.floor(opts.seed) : randomWorldSeed();
    const cleanSize = clampWorldChunks(opts.sizeChunks);
    this.sim = new WorldSimulation(cleanSeed, {
      sizeChunks: cleanSize,
      walkableClouds: opts.walkableClouds,
      nightMode: opts.nightMode ?? true,
    });
    this.sim.connectPlayer(this.playerId);
    for (const remotePlayerId of this.peerToPlayer.values()) {
      this.sim.connectPlayer(remotePlayerId);
    }
    const fullSnap = this.sim.getSnapshot(true, []);
    this.persistAutosave();
    this.listener?.(fullSnap, 'all');
    if (this.peerToPlayer.size > 0) {
      this.broadcastToPeers({ type: 'snapshot', snapshot: fullSnap });
    }
    this.statusListener?.();
  }

  onSnapshot(cb: (snapshot: WorldSnapshot, dirtyChunks: DirtyChunkSignal) => void): void {
    this.listener = cb;
  }

  onSessionChange(cb: () => void): void {
    this.statusListener = cb;
  }

  async start(): Promise<void> {
    this.listener?.(this.sim.getSnapshot(true, []), 'all');
    this.autosaveTimer = window.setInterval(() => this.persistAutosave(), AUTOSAVE_INTERVAL_MS);
    window.addEventListener('pagehide', this.handlePageHide);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.timer = window.setInterval(() => {
      const events = this.sim.tick(TICK_INTERVAL_MS);
      if (events.some((e) => e.type === 'bedtimeReached')) {
        this.persistAutosave();
      }
      const dirty = this.sim.consumeDirtyChunks();
      const updates = this.sim.consumeChunkUpdates();
      const waterChanged = this.sim.consumeWaterChanged();
      const out = new Set<string>(dirty);
      for (const u of updates) {
        expandBorderChunks(u.x, u.z, out);
      }
      const snapshot = this.sim.getSnapshot(false, events);
      if (this.p2pRoom && this.peerToPlayer.size > 0) {
        if (updates.length > 0) {
          this.broadcastToPeers({ type: 'chunkUpdates', updates });
        }
        this.broadcastToPeers({ type: 'snapshot', snapshot });
      }
      const signal: DirtyChunkSignal =
        out.size > 0 ? Array.from(out) : waterChanged ? 'all' : null;
      this.listener?.(snapshot, signal);
    }, TICK_INTERVAL_MS);
  }

  dispose(): void {
    this.persistAutosave();
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.autosaveTimer !== null) {
      clearInterval(this.autosaveTimer);
      this.autosaveTimer = null;
    }
    window.removeEventListener('pagehide', this.handlePageHide);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    if (this.p2pRoom) {
      const r = this.p2pRoom;
      this.p2pRoom = null;
      this.p2pSrvAction = null;
      this.peerToPlayer.clear();
      this.playerToPeer.clear();
      void r.leave();
    }
  }
}

export class LanGameAdapter implements GameAdapter {
  readonly mode = 'lan' as const;
  playerId: string;
  private session: SessionInfo;
  private ws: WebSocket | null = null;
  private listener: ((snapshot: WorldSnapshot, dirtyChunks: DirtyChunkSignal) => void) | null = null;
  private store = new RemoteWorldStore();
  private disposed = false;
  private reconnectTimer: number | null = null;

  constructor(initialSession: SessionInfo) {
    this.playerId = getOrCreatePlayerId();
    this.session = { ...initialSession, connected: false };
  }

  getSession(): SessionInfo {
    return this.session;
  }

  getBlock(x: number, y: number, z: number): BlockType {
    return this.store.getBlock(x, y, z);
  }

  getBlockColor(x: number, y: number, z: number): string | null {
    return this.store.getBlockColor(x, y, z);
  }

  getBlockRotation(x: number, y: number, z: number): BlockRotation {
    return this.store.getBlockRotation(x, y, z);
  }

  isDoorOpen(x: number, y: number, z: number): boolean {
    return this.store.isDoorOpen(x, y, z);
  }

  getWaterLevel(x: number, y: number, z: number): number {
    return this.store.getWaterLevel(x, y, z);
  }

  getFountainStrength(x: number, y: number, z: number): 1 | 2 | 3 {
    return this.store.getFountainStrength(x, y, z);
  }

  getWaterSourceCount(): number {
    return this.store.getWaterSourceCount();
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
        connected: this.ws?.readyState === WebSocket.OPEN,
        isHostAdmin: Boolean(data.isHostAdmin),
        seed: data.seed,
        sizeChunks: data.sizeChunks,
        walkableClouds: data.walkableClouds,
        nightMode: data.nightMode,
      };
    }
    return this.session;
  }

  async cleanupDisconnected(): Promise<void> {
    await fetch('/api/host/cleanup-disconnected', { method: 'POST' });
    await this.refreshSession();
  }

  async createNewWorld(opts: {
    seed: number;
    sizeChunks: number;
    walkableClouds: boolean;
    nightMode?: boolean;
  }): Promise<void> {
    await fetch('/api/host/new-world', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(opts),
    });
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

    ws.addEventListener('open', () => {
      this.session = { ...this.session, connected: true };
    });

    ws.addEventListener('message', (evt) => {
      try {
        const msg = JSON.parse(String(evt.data)) as ServerMessage;
        const applied = this.store.applyServerMessage(msg);
        if (applied) {
          if (applied.assignedPlayerId) this.playerId = applied.assignedPlayerId;
          this.listener?.(applied.snapshot, applied.dirtyChunks);
        }
      } catch {
        // Ignore malformed server frame
      }
    });

    ws.addEventListener('close', () => {
      this.session = { ...this.session, connected: false };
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

export class P2pClientAdapter implements GameAdapter {
  readonly mode = 'p2p-client' as const;
  playerId: string;
  private roomCode: string;
  private joinUrl: string;
  private qrSvg = '';
  private room: Room | null = null;
  private helloAction: MessageAction<string> | null = null;
  private cmdAction: MessageAction<string> | null = null;
  private hostPeerId: string | null = null;
  private connected = false;
  private retryTimer: number | null = null;
  private store = new RemoteWorldStore();
  private listener: ((snapshot: WorldSnapshot, dirtyChunks: DirtyChunkSignal) => void) | null = null;
  private statusListener: (() => void) | null = null;
  private disposed = false;

  constructor(roomCode: string) {
    this.playerId = getOrCreatePlayerId();
    this.roomCode = roomCode;
    this.joinUrl = buildP2pJoinUrl(roomCode);
  }

  getSession(): SessionInfo {
    return {
      mode: 'p2p-client',
      roomCode: this.roomCode,
      joinUrl: this.joinUrl,
      qrSvg: this.qrSvg,
      frozenCount: 0,
      connected: this.connected,
      peerCount: this.connected ? 1 : 0,
      isHostAdmin: false,
    };
  }

  getBlock(x: number, y: number, z: number): BlockType {
    return this.store.getBlock(x, y, z);
  }

  getBlockColor(x: number, y: number, z: number): string | null {
    return this.store.getBlockColor(x, y, z);
  }

  getBlockRotation(x: number, y: number, z: number): BlockRotation {
    return this.store.getBlockRotation(x, y, z);
  }

  isDoorOpen(x: number, y: number, z: number): boolean {
    return this.store.isDoorOpen(x, y, z);
  }

  getWaterLevel(x: number, y: number, z: number): number {
    return this.store.getWaterLevel(x, y, z);
  }

  getFountainStrength(x: number, y: number, z: number): 1 | 2 | 3 {
    return this.store.getFountainStrength(x, y, z);
  }

  getWaterSourceCount(): number {
    return this.store.getWaterSourceCount();
  }

  sendCommand(cmd: ClientCommand): void {
    if (!this.cmdAction || !this.hostPeerId || !this.connected) return;
    void this.cmdAction.send(JSON.stringify(cmd), { target: this.hostPeerId }).catch(() => {
      // Ignore transient send error
    });
  }

  async exportSave(): Promise<SpinnenlandSaveFile> {
    return this.store.exportClientSave();
  }

  async importSave(_save: SpinnenlandSaveFile): Promise<void> {
    // Save import is handled on the Browser-Host device.
  }

  async refreshSession(): Promise<SessionInfo> {
    if (!this.qrSvg) {
      this.qrSvg = await makeQrSvg(this.joinUrl);
    }
    return this.getSession();
  }

  async cleanupDisconnected(): Promise<void> {
    // Host-only action.
  }

  onSnapshot(cb: (snapshot: WorldSnapshot, dirtyChunks: DirtyChunkSignal) => void): void {
    this.listener = cb;
  }

  onSessionChange(cb: () => void): void {
    this.statusListener = cb;
  }

  private sendHello(target?: string): void {
    if (!this.helloAction || this.disposed) return;
    void this.helloAction
      .send(this.playerId, target ? { target } : undefined)
      .catch(() => {
        // Ignore transient send error before peer data channel opens
      });
  }

  async start(): Promise<void> {
    this.qrSvg = await makeQrSvg(this.joinUrl);
    const { joinRoom } = await import('trystero');
    const room = joinRoom({ appId: P2P_APP_ID }, this.roomCode);
    const helloAction = room.makeAction<string>('hello');
    const cmdAction = room.makeAction<string>('cmd');
    const srvAction = room.makeAction<string>('srv');

    this.room = room;
    this.helloAction = helloAction;
    this.cmdAction = cmdAction;

    srvAction.onMessage((raw, { peerId }) => {
      try {
        const msg = JSON.parse(raw) as ServerMessage;
        if (msg.type === 'welcome') {
          this.hostPeerId = peerId;
          this.connected = true;
          const applied = this.store.applyServerMessage(msg);
          if (applied) {
            if (applied.assignedPlayerId) this.playerId = applied.assignedPlayerId;
            this.statusListener?.();
            this.listener?.(applied.snapshot, applied.dirtyChunks);
          }
          return;
        }
        // Ignore non-welcome messages until locked onto a host peer
        if (this.hostPeerId !== peerId) return;
        const applied = this.store.applyServerMessage(msg);
        if (applied) {
          this.listener?.(applied.snapshot, applied.dirtyChunks);
        }
      } catch {
        // Ignore malformed host frame
      }
    });

    room.onPeerJoin(({ peerId }) => {
      if (!this.connected) {
        this.sendHello(peerId);
      }
    });

    room.onPeerLeave(({ peerId }) => {
      if (peerId === this.hostPeerId) {
        this.hostPeerId = null;
        this.connected = false;
        this.statusListener?.();
      }
    });

    this.sendHello();
    this.retryTimer = window.setInterval(() => {
      if (!this.connected && !this.disposed) {
        this.sendHello();
      }
    }, 1500);
    this.statusListener?.();
  }

  dispose(): void {
    this.disposed = true;
    if (this.retryTimer !== null) {
      clearInterval(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.room) {
      const r = this.room;
      this.room = null;
      this.helloAction = null;
      this.cmdAction = null;
      this.hostPeerId = null;
      this.connected = false;
      void r.leave();
    }
  }
}

export async function createGameAdapter(): Promise<GameAdapter> {
  // 1. Direct WebRTC P2P join link (?p2p=XXXX) skips LAN probe immediately
  const rawP2p = new URLSearchParams(window.location.search).get('p2p');
  if (rawP2p) {
    const code = rawP2p.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);
    if (code.length > 0) {
      return new P2pClientAdapter(code);
    }
  }

  // 2. Probe local LAN host API (same-origin avoids mixed content)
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
          isHostAdmin: Boolean(data.isHostAdmin),
        });
      }
    }
  } catch {
    // No LAN host detected (e.g. GitHub Pages) -> start local singleplayer (hostable via QR button)
  }
  // No LAN host detected (e.g. GitHub Pages) -> parse ?seed=, ?size=, ?clouds=, ?night=
  const params = new URLSearchParams(window.location.search);
  const rawSeed = params.get('seed');
  const rawSize = params.get('size');
  const rawClouds = params.get('clouds');
  const rawNight = params.get('night');
  const hasExplicitWorldParams =
    rawSeed !== null || rawSize !== null || rawClouds !== null || rawNight !== null;

  const parsedSeed = rawSeed !== null ? Number.parseInt(rawSeed, 10) : NaN;
  const seed = Number.isFinite(parsedSeed) ? parsedSeed : randomWorldSeed();
  const parsedSize = rawSize !== null ? Number.parseInt(rawSize, 10) : NaN;
  const sizeChunks = Number.isFinite(parsedSize) ? clampWorldChunks(parsedSize) : undefined;
  const walkableClouds =
    rawClouds !== null ? rawClouds !== '0' && rawClouds.toLowerCase() !== 'false' : true;
  const nightMode =
    rawNight !== null ? rawNight !== '0' && rawNight.toLowerCase() !== 'false' : true;

  // Restore last silently autosaved browser world when no explicit URL world params are given
  const saved = hasExplicitWorldParams ? null : await loadLocalWorldSave();
  return new LocalGameAdapter(seed, { sizeChunks, walkableClouds, nightMode }, saved);
}
