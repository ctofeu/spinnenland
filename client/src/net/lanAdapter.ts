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
  getOrCreatePlayerId,
  type DirtyChunkSignal,
  type GameAdapter,
  type SessionInfo,
} from './types';

export class LanGameAdapter implements GameAdapter {
  readonly mode = 'lan' as const;
  playerId: string;
  private session: SessionInfo;
  private ws: WebSocket | null = null;
  private listener: ((snapshot: WorldSnapshot, dirtyChunks: DirtyChunkSignal) => void) | null = null;
  private statusListener: (() => void) | null = null;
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
      this.statusListener?.();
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

  onSessionChange(cb: () => void): void {
    this.statusListener = cb;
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
      this.statusListener?.();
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
      this.statusListener?.();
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

