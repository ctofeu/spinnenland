import type { MessageAction, Room } from 'trystero';
import type {
  BlockRotation,
  BlockType,
  ClientCommand,
  ServerMessage,
  SpinnenlandSaveFile,
  WorldSnapshot,
} from '@shared/types';
import { RemoteWorldStore } from './remoteWorldStore';
import {
  P2P_APP_ID,
  buildP2pJoinUrl,
  getOrCreatePlayerId,
  makeQrSvg,
  type DirtyChunkSignal,
  type GameAdapter,
  type SessionInfo,
} from './types';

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

