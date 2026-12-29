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
  PlayerLook,
  ServerMessage,
  SpinnenlandSaveFile,
  WorldGenOptions,
  WorldSnapshot,
} from '@shared/types';
import { saveLocalWorldSave } from '../localSaveStore';
import {
  createInitialCluster,
  isValidControlMessage,
  registerPlayerInRoster,
  type P2pClusterMeta,
  type P2pControlMessage,
} from './p2pElection';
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
  private cluster: P2pClusterMeta | null = null;
  private awaitingHandover = false;
  private awaitingHandoverTimer: number | null = null;
  private clusterHeartbeatTimer: number | null = null;
  private peerToPlayer = new Map<string, string>();
  private playerToPeer = new Map<string, string>();
  private welcomingPeers = new Set<string>();
  private readyPeers = new Set<string>();
  private p2pRelayCount = 0;
  private p2pError = '';
  private relayPollTimer: number | null = null;
  private getRelaySocketsFn: (() => Record<string, WebSocket>) | null = null;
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
        isBackupHost: false,
        hostEpoch: this.cluster?.epoch ?? 1,
        hostRank: 0,
        relayCount: this.p2pRelayCount,
        p2pPhase: this.p2pError
          ? 'error'
          : this.p2pRelayCount > 0
          ? 'connected'
          : 'relays',
        p2pError: this.p2pError || undefined,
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

      const { joinRoom, getRelaySockets } = await import('trystero');
      this.getRelaySocketsFn = getRelaySockets;
      this.p2pError = '';
      this.p2pRelayCount = 0;
      const room = joinRoom({ appId: P2P_APP_ID, relayConfig: { redundancy: 10 } }, code);
      const helloAction = room.makeAction<string>('hello');
      const cmdAction = room.makeAction<string>('cmd');
      const srvAction = room.makeAction<string>('srv');
      const ctlAction = room.makeAction<string>('ctl');

      this.p2pRoom = room;
      this.p2pSrvAction = srvAction;
      this.cluster = createInitialCluster(this.playerId);
      this.awaitingHandover = false;
      this.p2pCode = code;
      this.p2pJoinUrl = joinUrl;
      this.p2pQrSvg = qrSvg;
      this._mode = 'p2p-host';

      const sendCtl = (msg: P2pControlMessage, target?: string) => {
        void ctlAction.send(JSON.stringify(msg), target ? { target } : undefined).catch(() => {
          // Ignore transient control send error
        });
      };

      const broadcastCluster = () => {
        if (!this.cluster || this.awaitingHandover) return;
        sendCtl({ type: 'cluster', meta: this.cluster });
      };

      room.onError((err) => {
        this.p2pError = err.code;
        this.statusListener?.();
      });

      if (this.relayPollTimer !== null) clearInterval(this.relayPollTimer);
      const updateRelayCount = () => {
        const fn = this.getRelaySocketsFn;
        if (!fn) return;
        const openCount = Object.values(fn()).filter(
          (ws) => ws && ws.readyState === WebSocket.OPEN
        ).length;
        if (openCount !== this.p2pRelayCount) {
          this.p2pRelayCount = openCount;
          this.statusListener?.();
        }
      };
      updateRelayCount();
      this.relayPollTimer = window.setInterval(updateRelayCount, 1000);

      if (this.clusterHeartbeatTimer !== null) clearInterval(this.clusterHeartbeatTimer);
      this.clusterHeartbeatTimer = window.setInterval(() => {
        if (this.p2pRoom && !this.awaitingHandover) {
          broadcastCluster();
        }
      }, 4000);

      room.onPeerJoin(({ peerId }) => {
        sendCtl(
          {
            type: 'presence',
            playerId: this.playerId,
            epoch: this.cluster?.epoch ?? 1,
            isHost: !this.awaitingHandover,
            rank: 0,
          },
          peerId
        );
        if (this.cluster && !this.awaitingHandover) {
          sendCtl({ type: 'cluster', meta: this.cluster }, peerId);
        }
      });

      ctlAction.onMessage((raw, { peerId }) => {
        try {
          const parsed: unknown = JSON.parse(raw);
          if (!isValidControlMessage(parsed) || !this.cluster) return;

          if (
            (parsed.type === 'cluster' && parsed.meta.epoch > this.cluster.epoch) ||
            (parsed.type === 'presence' && parsed.isHost && parsed.epoch > this.cluster.epoch)
          ) {
            // A temporary backup host advanced the world while we were away -> request handover back!
            if (!this.awaitingHandover) {
              this.awaitingHandover = true;
              if (this.awaitingHandoverTimer !== null) clearTimeout(this.awaitingHandoverTimer);
              this.awaitingHandoverTimer = window.setTimeout(() => {
                this.awaitingHandover = false;
                this.awaitingHandoverTimer = null;
                broadcastCluster();
              }, 5000);
            }
            const targetEpoch = parsed.type === 'cluster' ? parsed.meta.epoch : parsed.epoch;
            sendCtl(
              { type: 'handoverRequest', fromPlayerId: this.playerId, epoch: targetEpoch },
              peerId
            );
            return;
          }

          if (parsed.type === 'handoverState') {
            if (parsed.meta.hostPlayerId !== this.playerId) return;
            if (parsed.meta.epoch < this.cluster.epoch) return;
            if (this.awaitingHandoverTimer !== null) {
              clearTimeout(this.awaitingHandoverTimer);
              this.awaitingHandoverTimer = null;
            }
            this.sim.loadSave(parsed.save);
            this.sim.connectPlayer(this.playerId);
            this.cluster = parsed.meta;
            this.awaitingHandover = false;
            this.persistAutosave();
            const fullSnap = this.sim.getSnapshot(true, []);
            this.listener?.(fullSnap, 'all');
            broadcastCluster();
            this.sendFullSnapshotToPeers(fullSnap);
            this.statusListener?.();
          }
        } catch {
          // Ignore malformed control frame
        }
      });

      helloAction.onMessage((clientPlayerId, { peerId }) => {
        if (this.awaitingHandover || this.welcomingPeers.has(peerId)) return;
        const cleanId =
          typeof clientPlayerId === 'string' && clientPlayerId.trim().length > 0
            ? clientPlayerId.trim().slice(0, 64)
            : `guest-${peerId.slice(0, 8)}`;
        const prevPeer = this.playerToPeer.get(cleanId);
        if (prevPeer && prevPeer !== peerId) {
          this.peerToPlayer.delete(prevPeer);
          this.welcomingPeers.delete(prevPeer);
          this.readyPeers.delete(prevPeer);
        }
        this.welcomingPeers.add(peerId);
        this.readyPeers.delete(peerId);
        this.peerToPlayer.set(peerId, cleanId);
        this.playerToPeer.set(cleanId, peerId);
        this.sim.connectPlayer(cleanId);
        if (this.cluster) {
          this.cluster = registerPlayerInRoster(this.cluster, cleanId);
          broadcastCluster();
        }

        const welcomeMsg: ServerMessage = {
          type: 'welcome',
          playerId: cleanId,
          roomCode: this.p2pCode,
          snapshot: this.sim.getSnapshot(true, []),
        };
        void srvAction
          .send(JSON.stringify(welcomeMsg), { target: peerId })
          .then(() => {
            this.welcomingPeers.delete(peerId);
            if (this.peerToPlayer.has(peerId)) {
              this.readyPeers.add(peerId);
            }
            this.statusListener?.();
          })
          .catch(() => {
            this.welcomingPeers.delete(peerId);
          });
        this.statusListener?.();
      });

      cmdAction.onMessage((raw, { peerId }) => {
        const clientPlayerId = this.peerToPlayer.get(peerId);
        if (!clientPlayerId) return;
        try {
          const parsed: unknown = JSON.parse(raw);
          if (isValidClientCommand(parsed)) {
            if (parsed.type === 'setBedtimeMode' || parsed.type === 'updateWorldConfig') return; // Host-only control
            this.sim.enqueueCommand(clientPlayerId, parsed);
          }
        } catch {
          // Ignore malformed peer command
        }
      });

      room.onPeerLeave(({ peerId }) => {
        const clientPlayerId = this.peerToPlayer.get(peerId);
        this.peerToPlayer.delete(peerId);
        this.welcomingPeers.delete(peerId);
        this.readyPeers.delete(peerId);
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
    if (!this.p2pSrvAction || this.readyPeers.size === 0) return;
    const targets = Array.from(this.readyPeers);
    void this.p2pSrvAction.send(JSON.stringify(msg), { target: targets }).catch(() => {
      // Ignore transient broadcast errors
    });
  }

  private sendFullSnapshotToPeers(fullSnap: WorldSnapshot): void {
    if (!this.p2pSrvAction || this.peerToPlayer.size === 0) return;
    const payload = JSON.stringify({ type: 'snapshot', snapshot: fullSnap } satisfies ServerMessage);
    for (const peerId of Array.from(this.peerToPlayer.keys())) {
      this.readyPeers.delete(peerId);
      this.welcomingPeers.add(peerId);
      void this.p2pSrvAction
        .send(payload, { target: peerId })
        .then(() => {
          this.welcomingPeers.delete(peerId);
          if (this.peerToPlayer.has(peerId)) {
            this.readyPeers.add(peerId);
          }
        })
        .catch(() => {
          this.welcomingPeers.delete(peerId);
          if (this.peerToPlayer.has(peerId)) {
            this.readyPeers.add(peerId);
          }
        });
    }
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
      this.sendFullSnapshotToPeers(fullSnap);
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
    const savedLooks = new Map<string, PlayerLook>();
    for (const [id, p] of this.sim.players.entries()) {
      savedLooks.set(id, { ...p.look });
    }
    this.sim = new WorldSimulation(cleanSeed, {
      sizeChunks: cleanSize,
      walkableClouds: opts.walkableClouds,
      nightMode: opts.nightMode ?? true,
    });
    const hostPlayer = this.sim.connectPlayer(this.playerId);
    const hostLook = savedLooks.get(this.playerId);
    if (hostLook) hostPlayer.look = { ...hostLook };
    for (const remotePlayerId of this.peerToPlayer.values()) {
      const rp = this.sim.connectPlayer(remotePlayerId);
      const rLook = savedLooks.get(remotePlayerId);
      if (rLook) rp.look = { ...rLook };
    }
    const fullSnap = this.sim.getSnapshot(true, []);
    this.persistAutosave();
    this.listener?.(fullSnap, 'all');
    if (this.peerToPlayer.size > 0) {
      this.sendFullSnapshotToPeers(fullSnap);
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
      if (this.awaitingHandover) return;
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
    if (this.relayPollTimer !== null) {
      clearInterval(this.relayPollTimer);
      this.relayPollTimer = null;
    }
    if (this.clusterHeartbeatTimer !== null) {
      clearInterval(this.clusterHeartbeatTimer);
      this.clusterHeartbeatTimer = null;
    }
    if (this.awaitingHandoverTimer !== null) {
      clearTimeout(this.awaitingHandoverTimer);
      this.awaitingHandoverTimer = null;
    }
    this.getRelaySocketsFn = null;
    this.welcomingPeers.clear();
    this.readyPeers.clear();
    if (this.p2pRoom) {
      const r = this.p2pRoom;
      this.p2pRoom = null;
      this.p2pSrvAction = null;
      this.cluster = null;
      this.awaitingHandover = false;
      this.peerToPlayer.clear();
      this.playerToPeer.clear();
      void r.leave();
    }
  }
}

