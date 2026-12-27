import type { MessageAction, Room } from 'trystero';
import {
  AUTOSAVE_INTERVAL_MS,
  TICK_INTERVAL_MS,
  clampWorldChunks,
  randomWorldSeed,
} from '@shared/constants';
import { WorldSimulation } from '@shared/simulation';
import { isValidClientCommand } from '@shared/validation';
import type {
  BlockRotation,
  BlockType,
  ClientCommand,
  ServerMessage,
  SpinnenlandSaveFile,
  WorldGenOptions,
  WorldSnapshot,
} from '@shared/types';
import { saveLocalWorldSave } from '../localSaveStore';
import {
  P2P_APP_ID,
  buildP2pJoinUrl,
  expandBorderChunks,
  generateRoomCode,
  getOrCreatePlayerId,
  makeQrSvg,
  type DirtyChunkSignal,
  type GameAdapter,
  type SessionInfo,
  type SessionMode,
} from './types';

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

