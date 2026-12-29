import type { MessageAction, Room } from 'trystero';
import {
  AUTOSAVE_INTERVAL_MS,
  TICK_INTERVAL_MS,
  clampWorldChunks,
  randomWorldSeed,
} from '@shared/constants';
import { WorldSimulation } from '@shared/simulation';
import type {
  BlockRotation,
  BlockType,
  ClientCommand,
  PlayerLook,
  ServerMessage,
  SpinnenlandSaveFile,
  WorldSnapshot,
} from '@shared/types';
import { saveLocalWorldSave, saveSplitRecoveryBackup } from '../localSaveStore';
import {
  compareHostAuthority,
  electHighestPriorityOnline,
  generateHandoverNonce,
  generateTermId,
  getPlayerRank,
  isValidControlMessage,
  pickBestSplitBrainSource,
  registerPlayerInRoster,
  shouldHandoverTo,
  type P2pClusterMeta,
  type P2pControlMessage,
} from './p2pElection';
import { P2pHostBridge } from './p2pHostBridge';
import { RemoteWorldStore } from './remoteWorldStore';
import {
  P2P_APP_ID,
  buildP2pJoinUrl,
  expandBorderChunks,
  getOrCreatePlayerId,
  makeQrSvg,
  type DirtyChunkSignal,
  type GameAdapter,
  type SessionInfo,
  type SessionMode,
} from './types';

const ELECTION_GRACE_MS = 3500;
const ELECTION_FALLBACK_MS = 4500;
const HOST_SILENCE_MS = 6500;
const RECONCILE_SETTLE_MS = 1200;

export class P2pClientAdapter implements GameAdapter {
  playerId: string;
  private roomCode: string;
  private joinUrl: string;
  private qrSvg = '';
  private room: Room | null = null;
  private helloAction: MessageAction<string> | null = null;
  private cmdAction: MessageAction<string> | null = null;
  private srvAction: MessageAction<string> | null = null;
  private ctlAction: MessageAction<string> | null = null;
  private hostPeerId: string | null = null;
  private connected = false;
  private peerSeen = false;
  private relayCount = 0;
  private p2pError = '';
  private retryTimer: number | null = null;
  private relayPollTimer: number | null = null;
  private electionTimer: number | null = null;
  private handoverFallbackTimer: number | null = null;
  private reconcileTimer: number | null = null;
  private reconcileCandidates = new Map<string, P2pClusterMeta>();
  private pendingHandoverNonce: string | null = null;
  private hostWatchdogTimer: number | null = null;
  private lastHostSignalMs = 0;
  private getRelaySocketsFn: (() => Record<string, WebSocket>) | null = null;
  private store = new RemoteWorldStore();
  private cluster: P2pClusterMeta | null = null;
  private onlinePeers = new Map<string, string>();
  private listener: ((snapshot: WorldSnapshot, dirtyChunks: DirtyChunkSignal) => void) | null = null;
  private statusListener: (() => void) | null = null;
  private disposed = false;

  // Temporary Backup Host state (active strictly when promoted by seniority election or handover)
  private backupSim: WorldSimulation | null = null;
  private hostBridge = new P2pHostBridge();
  private backupTickTimer: number | null = null;
  private backupAutosaveTimer: number | null = null;
  private backupClusterTimer: number | null = null;
  private handingOver = false;

  constructor(roomCode: string) {
    this.playerId = getOrCreatePlayerId();
    this.roomCode = roomCode;
    this.joinUrl = buildP2pJoinUrl(roomCode);
  }

  get mode(): SessionMode {
    return this.backupSim ? 'p2p-host' : 'p2p-client';
  }

  private getBackupFrozenCount(): number {
    if (!this.backupSim) return 0;
    let count = 0;
    for (const p of this.backupSim.players.values()) {
      if (!p.connected && p.frozen) count++;
    }
    return count;
  }

  private getLiveBackupCluster(): P2pClusterMeta | null {
    if (!this.cluster || !this.backupSim) return this.cluster;
    this.cluster = {
      ...this.cluster,
      activePlayers: 1 + this.hostBridge.getConnectedPeerCount(),
      worldRevision: this.backupSim.worldRevision,
      simTick: this.backupSim.tickCount,
    };
    return this.cluster;
  }

  getSession(): SessionInfo {
    const rank = getPlayerRank(this.cluster, this.playerId);
    if (this.backupSim) {
      return {
        mode: 'p2p-host',
        roomCode: this.roomCode,
        joinUrl: this.joinUrl,
        qrSvg: this.qrSvg,
        frozenCount: this.getBackupFrozenCount(),
        connected: true,
        peerCount: this.hostBridge.getConnectedPeerCount(),
        isHostAdmin: true,
        isBackupHost: rank > 0,
        hostEpoch: this.cluster?.epoch ?? 1,
        hostRank: Number.isFinite(rank) ? rank : undefined,
        relayCount: this.relayCount,
        p2pPhase: this.p2pError
          ? 'error'
          : this.relayCount > 0
          ? 'connected'
          : 'relays',
        p2pError: this.p2pError || undefined,
        seed: this.backupSim.seed,
        sizeChunks: this.backupSim.worldChunksX,
        walkableClouds: this.backupSim.walkableClouds,
        nightMode: this.backupSim.nightMode,
      };
    }

    const p2pPhase: SessionInfo['p2pPhase'] = this.connected
      ? 'connected'
      : this.peerSeen
      ? 'loading_world'
      : this.relayCount > 0
      ? 'waiting_host'
      : this.p2pError
      ? 'error'
      : 'relays';
    return {
      mode: 'p2p-client',
      roomCode: this.roomCode,
      joinUrl: this.joinUrl,
      qrSvg: this.qrSvg,
      frozenCount: 0,
      connected: this.connected,
      peerCount: this.connected ? 1 : 0,
      isHostAdmin: false,
      hostEpoch: this.cluster?.epoch,
      hostRank: Number.isFinite(rank) ? rank : undefined,
      relayCount: this.relayCount,
      p2pPhase,
      p2pError: this.p2pError || undefined,
    };
  }

  getBlock(x: number, y: number, z: number): BlockType {
    return this.backupSim ? this.backupSim.getBlock(x, y, z) : this.store.getBlock(x, y, z);
  }

  getBlockColor(x: number, y: number, z: number): string | null {
    return this.backupSim
      ? this.backupSim.blockColors.get(`${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`) ?? null
      : this.store.getBlockColor(x, y, z);
  }

  getBlockRotation(x: number, y: number, z: number): BlockRotation {
    return this.backupSim
      ? this.backupSim.blockRotations.get(`${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`) ?? 0
      : this.store.getBlockRotation(x, y, z);
  }

  isDoorOpen(x: number, y: number, z: number): boolean {
    return this.backupSim
      ? this.backupSim.openDoors.has(`${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`)
      : this.store.isDoorOpen(x, y, z);
  }

  getWaterLevel(x: number, y: number, z: number): number {
    return this.backupSim
      ? this.backupSim.getWaterLevel(x, y, z)
      : this.store.getWaterLevel(x, y, z);
  }

  getFountainStrength(x: number, y: number, z: number): 1 | 2 | 3 {
    return this.backupSim
      ? this.backupSim.fountainStrengths.get(`${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`) ?? 2
      : this.store.getFountainStrength(x, y, z);
  }

  getWaterSourceCount(): number {
    return this.backupSim ? this.backupSim.countWaterSources() : this.store.getWaterSourceCount();
  }

  sendCommand(cmd: ClientCommand): void {
    if (this.backupSim) {
      this.backupSim.enqueueCommand(this.playerId, cmd);
      return;
    }
    if (!this.cmdAction || !this.hostPeerId || !this.connected) return;
    void this.cmdAction.send(JSON.stringify(cmd), { target: this.hostPeerId }).catch(() => {
      // Ignore transient send error
    });
  }

  async exportSave(): Promise<SpinnenlandSaveFile> {
    if (this.backupSim) return this.backupSim.exportSave();
    return this.store.exportClientSave();
  }

  async importSave(save: SpinnenlandSaveFile): Promise<void> {
    if (!this.backupSim) return;
    this.backupSim.loadSave(save);
    this.backupSim.connectPlayer(this.playerId);
    this.persistBackupAutosave();
    const fullSnap = this.backupSim.getSnapshot(true, []);
    this.listener?.(fullSnap, 'all');
    this.hostBridge.sendFullSnapshotToAll(fullSnap);
  }

  async refreshSession(): Promise<SessionInfo> {
    if (!this.qrSvg) {
      this.qrSvg = await makeQrSvg(this.joinUrl);
    }
    return this.getSession();
  }

  async cleanupDisconnected(): Promise<void> {
    if (!this.backupSim) return;
    this.backupSim.cleanupDisconnectedPlayers();
    this.statusListener?.();
  }

  async createNewWorld(opts: {
    seed: number;
    sizeChunks: number;
    walkableClouds: boolean;
    nightMode?: boolean;
  }): Promise<void> {
    if (!this.backupSim) return;
    const cleanSeed = Number.isFinite(opts.seed) ? Math.floor(opts.seed) : randomWorldSeed();
    const cleanSize = clampWorldChunks(opts.sizeChunks);
    const savedLooks = new Map<string, PlayerLook>();
    for (const [id, p] of this.backupSim.players.entries()) {
      savedLooks.set(id, { ...p.look });
    }
    this.backupSim = new WorldSimulation(cleanSeed, {
      sizeChunks: cleanSize,
      walkableClouds: opts.walkableClouds,
      nightMode: opts.nightMode ?? true,
    });
    const hostPlayer = this.backupSim.connectPlayer(this.playerId);
    const hostLook = savedLooks.get(this.playerId);
    if (hostLook) hostPlayer.look = { ...hostLook };
    for (const remoteId of this.hostBridge.getRemotePlayerIds()) {
      const rp = this.backupSim.connectPlayer(remoteId);
      const rLook = savedLooks.get(remoteId);
      if (rLook) rp.look = { ...rLook };
    }
    const fullSnap = this.backupSim.getSnapshot(true, []);
    this.persistBackupAutosave();
    this.listener?.(fullSnap, 'all');
    this.hostBridge.sendFullSnapshotToAll(fullSnap);
    this.statusListener?.();
  }

  onSnapshot(cb: (snapshot: WorldSnapshot, dirtyChunks: DirtyChunkSignal) => void): void {
    this.listener = cb;
  }

  onSessionChange(cb: () => void): void {
    this.statusListener = cb;
  }

  private persistBackupAutosave(): void {
    if (!this.backupSim) return;
    try {
      void saveLocalWorldSave(this.backupSim.exportSave());
    } catch {
      // Ignore silent browser storage errors
    }
  }

  private sendHello(target?: string): void {
    if (!this.helloAction || this.backupSim || this.disposed) return;
    void this.helloAction
      .send(this.playerId, target ? { target } : undefined)
      .catch(() => {
        // Ignore transient send error before peer data channel opens
      });
  }

  private sendCtl(msg: P2pControlMessage, target?: string): void {
    if (!this.ctlAction || this.disposed) return;
    void this.ctlAction
      .send(JSON.stringify(msg), target ? { target } : undefined)
      .catch(() => {
        // Ignore transient control send error
      });
  }

  private sendPresence(target?: string): void {
    const rank = getPlayerRank(this.cluster, this.playerId);
    const liveMeta = this.getLiveBackupCluster();
    this.sendCtl(
      {
        type: 'presence',
        playerId: this.playerId,
        epoch: liveMeta?.epoch ?? 0,
        isHost: Boolean(this.backupSim) && !this.handingOver,
        rank: Number.isFinite(rank) ? rank : 9999,
        activePlayers: liveMeta?.activePlayers,
        worldRevision: liveMeta?.worldRevision,
        simTick: liveMeta?.simTick,
        termId: liveMeta?.termId,
      },
      target
    );
  }

  private clearElectionTimers(): void {
    if (this.electionTimer !== null) {
      clearTimeout(this.electionTimer);
      this.electionTimer = null;
    }
    if (this.handoverFallbackTimer !== null) {
      clearTimeout(this.handoverFallbackTimer);
      this.handoverFallbackTimer = null;
    }
    if (this.reconcileTimer !== null) {
      clearTimeout(this.reconcileTimer);
      this.reconcileTimer = null;
    }
    this.reconcileCandidates.clear();
    this.pendingHandoverNonce = null;
  }

  private scheduleElection(delayMs = ELECTION_GRACE_MS): void {
    if (this.backupSim || this.disposed || !this.cluster) return;
    // Offline promotion guard: never self-promote or bump epoch while we have zero open relays!
    if (this.relayCount === 0) return;
    if (this.electionTimer !== null) return;
    this.sendPresence();
    this.electionTimer = window.setTimeout(() => {
      this.electionTimer = null;
      if (this.backupSim || this.connected || this.disposed || !this.cluster) return;
      if (this.relayCount === 0) return;
      let save: SpinnenlandSaveFile | null = null;
      try {
        save = this.store.exportClientSave();
      } catch {
        // No world snapshot yet -> cannot safely host
        return;
      }
      const onlineIds = [this.playerId, ...this.onlinePeers.values()];
      const winner = electHighestPriorityOnline(this.cluster, onlineIds);
      if (winner === this.playerId) {
        const nextMeta: P2pClusterMeta = {
          ...this.cluster,
          epoch: this.cluster.epoch + 1,
          hostPlayerId: this.playerId,
          termId: generateTermId(),
          activePlayers: 1,
        };
        this.promoteToBackupHost(nextMeta, save);
      } else {
        // Re-arm fallback in case higher-ranked peer also disappeared
        this.scheduleElection(ELECTION_FALLBACK_MS);
      }
    }, delayMs);
  }

  private scheduleSplitReconcile(peerId: string, candidate: P2pClusterMeta): void {
    this.reconcileCandidates.set(peerId, candidate);
    if (this.handingOver || this.reconcileTimer !== null) return;
    this.reconcileTimer = window.setTimeout(() => {
      this.reconcileTimer = null;
      const localMeta = this.getLiveBackupCluster();
      if (!this.backupSim || !localMeta || this.reconcileCandidates.size === 0) return;
      const best = pickBestSplitBrainSource(Array.from(this.reconcileCandidates.values()));
      if (!best || compareHostAuthority(best, localMeta) <= 0) {
        this.reconcileCandidates.clear();
        this.sendCtl({ type: 'cluster', meta: localMeta });
        return;
      }
      let targetPeerId: string | null = null;
      for (const [pid, meta] of this.reconcileCandidates.entries()) {
        if (meta === best) {
          targetPeerId = pid;
          break;
        }
      }
      this.reconcileCandidates.clear();
      if (!targetPeerId) return;

      const nonce = generateHandoverNonce();
      this.pendingHandoverNonce = nonce;
      this.handingOver = true;
      if (this.handoverFallbackTimer !== null) clearTimeout(this.handoverFallbackTimer);
      this.handoverFallbackTimer = window.setTimeout(() => {
        this.handoverFallbackTimer = null;
        this.handingOver = false;
        this.pendingHandoverNonce = null;
        const m = this.getLiveBackupCluster();
        if (m) this.sendCtl({ type: 'cluster', meta: m });
      }, ELECTION_FALLBACK_MS);
      this.sendCtl(
        { type: 'handoverRequest', fromPlayerId: this.playerId, epoch: best.epoch, nonce },
        targetPeerId
      );
    }, RECONCILE_SETTLE_MS);
  }

  private welcomeBackupPeer(peerId: string, clientPlayerId: string): void {
    if (!this.backupSim || this.hostBridge.isWelcoming(peerId)) return;
    const cleanId =
      typeof clientPlayerId === 'string' && clientPlayerId.trim().length > 0
        ? clientPlayerId.trim().slice(0, 64)
        : `guest-${peerId.slice(0, 8)}`;

    // Hand over back if a senior (lower rank) peer joins while we are backup host!
    if (this.cluster && shouldHandoverTo(this.cluster, cleanId)) {
      this.handoverToSeniorPeer(peerId, cleanId, this.cluster.epoch);
      return;
    }

    this.onlinePeers.set(peerId, cleanId);
    this.hostBridge.welcomePeer({
      sim: this.backupSim,
      peerId,
      clientPlayerId: cleanId,
      roomCode: this.roomCode,
      onAccepted: (acceptedId) => {
        if (this.cluster) {
          this.cluster = registerPlayerInRoster(this.cluster, acceptedId);
          const liveMeta = this.getLiveBackupCluster();
          if (liveMeta) this.sendCtl({ type: 'cluster', meta: liveMeta });
        }
      },
      onStatusChange: () => this.statusListener?.(),
    });
  }

  private promoteToBackupHost(meta: P2pClusterMeta, save: SpinnenlandSaveFile): void {
    if (this.disposed) return;
    this.clearElectionTimers();
    this.handingOver = false;
    this.connected = true;
    this.peerSeen = true;
    this.hostPeerId = null;

    const sim = new WorldSimulation(save.seed, {
      sizeChunks: save.worldChunksX,
      nightMode: save.nightMode ?? true,
    });
    sim.loadSave(save);
    for (const p of sim.players.values()) {
      if (p.id !== this.playerId) {
        sim.disconnectPlayer(p.id);
      }
    }
    sim.connectPlayer(this.playerId);
    this.backupSim = sim;
    if (this.srvAction) {
      this.hostBridge.attach(this.srvAction);
    }
    this.cluster = {
      ...meta,
      termId: meta.termId ?? generateTermId(),
      activePlayers: 1,
      worldRevision: sim.worldRevision,
      simTick: sim.tickCount,
    };

    const fullSnap = sim.getSnapshot(true, []);
    this.listener?.(fullSnap, 'all');
    this.sendCtl({ type: 'cluster', meta: this.cluster });

    // Re-welcome currently connected peers seamlessly
    for (const [peerId, remotePlayerId] of this.onlinePeers.entries()) {
      if (remotePlayerId !== this.playerId) {
        this.welcomeBackupPeer(peerId, remotePlayerId);
      }
    }

    this.backupAutosaveTimer = window.setInterval(
      () => this.persistBackupAutosave(),
      AUTOSAVE_INTERVAL_MS
    );
    this.backupClusterTimer = window.setInterval(() => {
      const liveMeta = this.getLiveBackupCluster();
      if (this.backupSim && liveMeta && !this.handingOver) {
        this.sendCtl({ type: 'cluster', meta: liveMeta });
      }
    }, 4000);
    this.backupTickTimer = window.setInterval(() => {
      if (!this.backupSim || this.handingOver) return;
      const events = this.backupSim.tick(TICK_INTERVAL_MS);
      if (events.some((e) => e.type === 'bedtimeReached')) {
        this.persistBackupAutosave();
      }
      const dirty = this.backupSim.consumeDirtyChunks();
      const updates = this.backupSim.consumeChunkUpdates();
      const waterChanged = this.backupSim.consumeWaterChanged();
      const out = new Set<string>(dirty);
      for (const u of updates) expandBorderChunks(u.x, u.z, out);
      const snapshot = this.backupSim.getSnapshot(false, events);
      this.hostBridge.broadcastTick(updates, snapshot);
      const signal: DirtyChunkSignal =
        out.size > 0 ? Array.from(out) : waterChanged ? 'all' : null;
      this.listener?.(snapshot, signal);
    }, TICK_INTERVAL_MS);

    this.statusListener?.();
  }

  private handoverToSeniorPeer(
    peerId: string,
    seniorPlayerId: string,
    reqEpoch: number,
    nonce?: string
  ): void {
    if (!this.backupSim || !this.cluster || this.handingOver) return;
    this.handingOver = true;
    this.backupSim.connectPlayer(seniorPlayerId);
    const save = this.backupSim.exportSave();
    const nextMeta: P2pClusterMeta = {
      ...this.cluster,
      epoch: Math.max(this.cluster.epoch, reqEpoch) + 1,
      hostPlayerId: seniorPlayerId,
      termId: generateTermId(),
      activePlayers: 1 + this.hostBridge.getConnectedPeerCount(),
      worldRevision: this.backupSim.worldRevision,
      simTick: this.backupSim.tickCount,
    };
    this.sendCtl({ type: 'handoverState', meta: nextMeta, save, nonce }, peerId);
    this.demoteFromBackupHost(nextMeta, peerId);
    // Safety fallback: if senior peer fails to confirm within 4.5s, re-run election
    if (this.handoverFallbackTimer !== null) clearTimeout(this.handoverFallbackTimer);
    this.handoverFallbackTimer = window.setTimeout(() => {
      this.handoverFallbackTimer = null;
      if (!this.backupSim && !this.connected && !this.disposed) {
        this.scheduleElection(500);
      }
    }, ELECTION_FALLBACK_MS);
  }

  private demoteFromBackupHost(nextMeta: P2pClusterMeta, newHostPeerId: string | null): void {
    if (this.backupSim) {
      try {
        void saveSplitRecoveryBackup(this.backupSim.exportSave());
      } catch {
        // Ignore silent backup errors
      }
      // Keep our local RemoteWorldStore synchronized with the exact moment of handover
      const snap = this.backupSim.getSnapshot(true, []);
      this.store.applyServerMessage({
        type: 'welcome',
        playerId: this.playerId,
        roomCode: this.roomCode,
        snapshot: snap,
      });
    }
    if (this.backupTickTimer !== null) {
      clearInterval(this.backupTickTimer);
      this.backupTickTimer = null;
    }
    if (this.backupAutosaveTimer !== null) {
      clearInterval(this.backupAutosaveTimer);
      this.backupAutosaveTimer = null;
    }
    if (this.backupClusterTimer !== null) {
      clearInterval(this.backupClusterTimer);
      this.backupClusterTimer = null;
    }
    this.backupSim = null;
    this.handingOver = false;
    this.pendingHandoverNonce = null;
    this.hostBridge.detach();
    this.cluster = nextMeta;
    this.hostPeerId = newHostPeerId;
    this.connected = false;
    this.peerSeen = Boolean(newHostPeerId);
    if (newHostPeerId) {
      this.sendHello(newHostPeerId);
    }
    this.statusListener?.();
  }

  private clearTimers(): void {
    this.clearElectionTimers();
    if (this.retryTimer !== null) {
      clearInterval(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.relayPollTimer !== null) {
      clearInterval(this.relayPollTimer);
      this.relayPollTimer = null;
    }
    if (this.hostWatchdogTimer !== null) {
      clearInterval(this.hostWatchdogTimer);
      this.hostWatchdogTimer = null;
    }
    if (this.backupTickTimer !== null) {
      clearInterval(this.backupTickTimer);
      this.backupTickTimer = null;
    }
    if (this.backupAutosaveTimer !== null) {
      clearInterval(this.backupAutosaveTimer);
      this.backupAutosaveTimer = null;
    }
    if (this.backupClusterTimer !== null) {
      clearInterval(this.backupClusterTimer);
      this.backupClusterTimer = null;
    }
  }

  private async connectRoom(): Promise<void> {
    if (this.disposed) return;
    const { joinRoom, getRelaySockets } = await import('trystero');
    if (this.disposed) return;
    this.getRelaySocketsFn = getRelaySockets;
    this.p2pError = '';
    this.relayCount = 0;
    this.peerSeen = false;
    const room = joinRoom({ appId: P2P_APP_ID, relayConfig: { redundancy: 10 } }, this.roomCode);
    const helloAction = room.makeAction<string>('hello');
    const cmdAction = room.makeAction<string>('cmd');
    const srvAction = room.makeAction<string>('srv');
    const ctlAction = room.makeAction<string>('ctl');

    this.room = room;
    this.helloAction = helloAction;
    this.cmdAction = cmdAction;
    this.srvAction = srvAction;
    this.ctlAction = ctlAction;

    room.onError((err) => {
      this.p2pError = err.code;
      this.statusListener?.();
    });

    const updateRelayCount = () => {
      const fn = this.getRelaySocketsFn;
      if (!fn || (this.connected && !this.backupSim)) return;
      const openCount = Object.values(fn()).filter(
        (ws) => ws && ws.readyState === WebSocket.OPEN
      ).length;
      if (openCount !== this.relayCount) {
        const wasOffline = this.relayCount === 0;
        this.relayCount = openCount;
        if (wasOffline && openCount > 0 && !this.connected && !this.backupSim && this.cluster) {
          // Relays just came back -> exchange presence first before electing
          this.sendPresence();
          this.sendHello();
        }
        this.statusListener?.();
      }
    };
    updateRelayCount();
    this.relayPollTimer = window.setInterval(updateRelayCount, 1000);

    // Silence watchdog triggers election ONLY when relays are actually open
    this.hostWatchdogTimer = window.setInterval(() => {
      if (this.backupSim || this.disposed || !this.cluster) return;
      if (this.connected && this.relayCount > 0 && Date.now() - this.lastHostSignalMs > HOST_SILENCE_MS) {
        this.hostPeerId = null;
        this.connected = false;
        this.statusListener?.();
        this.scheduleElection(ELECTION_GRACE_MS);
      }
    }, 1500);

    // Server messages (client mode)
    srvAction.onMessage((raw, { peerId }) => {
      if (this.backupSim) return;
      try {
        const msg = JSON.parse(raw) as ServerMessage;
        if (msg.type === 'welcome') {
          this.hostPeerId = peerId;
          this.connected = true;
          this.peerSeen = true;
          this.p2pError = '';
          this.lastHostSignalMs = Date.now();
          this.clearElectionTimers();
          const applied = this.store.applyServerMessage(msg);
          if (applied) {
            if (applied.assignedPlayerId) this.playerId = applied.assignedPlayerId;
            this.statusListener?.();
            this.listener?.(applied.snapshot, applied.dirtyChunks);
          }
          return;
        }
        if (this.hostPeerId !== peerId) return;
        this.lastHostSignalMs = Date.now();
        const applied = this.store.applyServerMessage(msg);
        if (applied) {
          this.listener?.(applied.snapshot, applied.dirtyChunks);
        }
      } catch {
        // Ignore malformed host frame
      }
    });

    // Hello & Command messages (backup host mode)
    helloAction.onMessage((clientPlayerId, { peerId }) => {
      if (!this.backupSim) return;
      this.welcomeBackupPeer(peerId, clientPlayerId);
    });

    cmdAction.onMessage((raw, { peerId }) => {
      if (!this.backupSim) return;
      this.hostBridge.handleCommand(this.backupSim, peerId, raw);
    });

    // Control messages: seniority roster, presence, quorum-first split-brain resolution & nonce handover
    ctlAction.onMessage((raw, { peerId }) => {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (!isValidControlMessage(parsed)) return;

        if (parsed.type === 'presence') {
          this.onlinePeers.set(peerId, parsed.playerId);
          if (this.backupSim && this.cluster && parsed.playerId !== this.playerId) {
            if (shouldHandoverTo(this.cluster, parsed.playerId)) {
              this.handoverToSeniorPeer(peerId, parsed.playerId, this.cluster.epoch);
              return;
            }
            if (parsed.isHost) {
              const localMeta = this.getLiveBackupCluster()!;
              const synthMeta: P2pClusterMeta = {
                ...localMeta,
                epoch: parsed.epoch,
                hostPlayerId: parsed.playerId,
                activePlayers: parsed.activePlayers ?? 1,
                worldRevision: parsed.worldRevision ?? 0,
                simTick: parsed.simTick ?? 0,
                termId: parsed.termId,
              };
              if (compareHostAuthority(synthMeta, localMeta) > 0) {
                this.demoteFromBackupHost(synthMeta, peerId);
              } else {
                this.sendCtl({ type: 'cluster', meta: localMeta }, peerId);
              }
            }
            return;
          }
          if (!this.backupSim && parsed.isHost) {
            this.lastHostSignalMs = Date.now();
            if (!this.connected) {
              this.sendHello(peerId);
            }
          }
          return;
        }

        if (parsed.type === 'cluster') {
          if (this.backupSim) {
            const localMeta = this.getLiveBackupCluster();
            if (localMeta && parsed.meta.hostPlayerId !== this.playerId) {
              if (compareHostAuthority(parsed.meta, localMeta) > 0) {
                if (shouldHandoverTo(parsed.meta, this.playerId)) {
                  this.scheduleSplitReconcile(peerId, parsed.meta);
                } else {
                  this.demoteFromBackupHost(parsed.meta, peerId);
                }
              } else {
                this.sendCtl({ type: 'cluster', meta: localMeta }, peerId);
              }
            }
            return;
          }
          if (!this.cluster || compareHostAuthority(parsed.meta, this.cluster) > 0) {
            this.cluster = parsed.meta;
            this.lastHostSignalMs = Date.now();
            if (parsed.meta.hostPlayerId === this.playerId) return;
            const hostChanged = peerId !== this.hostPeerId;
            if (hostChanged || !this.connected) {
              this.hostPeerId = peerId;
              this.clearElectionTimers();
              this.sendHello(peerId);
            }
          }
          return;
        }

        if (parsed.type === 'handoverRequest') {
          if (this.backupSim && this.cluster && shouldHandoverTo(this.cluster, parsed.fromPlayerId)) {
            this.handoverToSeniorPeer(peerId, parsed.fromPlayerId, parsed.epoch, parsed.nonce);
          }
          return;
        }

        if (parsed.type === 'handoverState') {
          if (parsed.meta.hostPlayerId !== this.playerId) return;
          if (this.cluster && parsed.meta.epoch <= this.cluster.epoch) return;
          if (this.pendingHandoverNonce && parsed.nonce !== this.pendingHandoverNonce) return;
          if (this.backupSim) {
            try {
              void saveSplitRecoveryBackup(this.backupSim.exportSave());
            } catch {
              // Ignore silent backup errors
            }
          }
          this.promoteToBackupHost(parsed.meta, parsed.save);
        }
      } catch {
        // Ignore malformed control frame
      }
    });

    room.onPeerJoin(({ peerId }) => {
      this.peerSeen = true;
      this.p2pError = '';
      this.sendPresence(peerId);
      const liveMeta = this.getLiveBackupCluster();
      if (this.backupSim && liveMeta) {
        this.sendCtl({ type: 'cluster', meta: liveMeta }, peerId);
      } else if (!this.connected) {
        this.sendHello(peerId);
      }
      this.statusListener?.();
    });

    room.onPeerLeave(({ peerId }) => {
      this.onlinePeers.delete(peerId);
      this.reconcileCandidates.delete(peerId);
      if (this.backupSim) {
        this.hostBridge.handlePeerLeave(this.backupSim, peerId, () => this.statusListener?.());
        return;
      }
      if (peerId === this.hostPeerId) {
        this.hostPeerId = null;
        this.connected = false;
        this.peerSeen = false;
        this.statusListener?.();
        this.scheduleElection(ELECTION_GRACE_MS);
      }
    });

    this.sendPresence();
    this.sendHello();
    this.retryTimer = window.setInterval(() => {
      if (!this.connected && !this.backupSim && !this.disposed) {
        this.sendPresence();
        this.sendHello();
      }
    }, 3000);
    this.statusListener?.();
  }

  async start(): Promise<void> {
    this.qrSvg = await makeQrSvg(this.joinUrl);
    await this.connectRoom();
  }

  async reconnect(): Promise<void> {
    this.clearTimers();
    if (this.room) {
      const r = this.room;
      this.room = null;
      this.helloAction = null;
      this.cmdAction = null;
      this.srvAction = null;
      this.ctlAction = null;
      this.hostPeerId = null;
      this.connected = false;
      this.peerSeen = false;
      this.onlinePeers.clear();
      this.backupSim = null;
      this.hostBridge.detach();
      void r.leave();
    }
    this.statusListener?.();
    await this.connectRoom();
  }

  dispose(): void {
    this.disposed = true;
    this.persistBackupAutosave();
    this.clearTimers();
    this.hostBridge.detach();
    if (this.room) {
      const r = this.room;
      this.room = null;
      this.helloAction = null;
      this.cmdAction = null;
      this.srvAction = null;
      this.ctlAction = null;
      this.backupSim = null;
      this.onlinePeers.clear();
      void r.leave();
    }
  }
}
