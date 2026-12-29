import type { MessageAction } from 'trystero';
import type { WorldSimulation } from '@shared/simulation';
import { isValidClientCommand } from '@shared/validation';
import type { ServerMessage, WorldSnapshot } from '@shared/types';

/**
 * Shared P2P host peer-management bridge used by both `LocalGameAdapter` (rank 0 host)
 * and `P2pClientAdapter` (promoted temporary backup host).
 */
export class P2pHostBridge {
  readonly peerToPlayer = new Map<string, string>();
  readonly playerToPeer = new Map<string, string>();
  private welcomingPeers = new Set<string>();
  private readyPeers = new Set<string>();
  private srvAction: MessageAction<string> | null = null;

  attach(srvAction: MessageAction<string>): void {
    this.srvAction = srvAction;
  }

  detach(): void {
    this.srvAction = null;
    this.peerToPlayer.clear();
    this.playerToPeer.clear();
    this.welcomingPeers.clear();
    this.readyPeers.clear();
  }

  getConnectedPeerCount(): number {
    return this.peerToPlayer.size;
  }

  isWelcoming(peerId: string): boolean {
    return this.welcomingPeers.has(peerId);
  }

  getRemotePlayerIds(): string[] {
    return Array.from(this.playerToPeer.keys());
  }

  welcomePeer(opts: {
    sim: WorldSimulation;
    peerId: string;
    clientPlayerId: string;
    roomCode: string;
    onAccepted?: (cleanPlayerId: string) => void;
    onStatusChange?: () => void;
  }): boolean {
    const { sim, peerId, clientPlayerId, roomCode, onAccepted, onStatusChange } = opts;
    if (!this.srvAction || this.welcomingPeers.has(peerId)) return false;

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
    sim.connectPlayer(cleanId);
    onAccepted?.(cleanId);

    const welcomeMsg: ServerMessage = {
      type: 'welcome',
      playerId: cleanId,
      roomCode,
      snapshot: sim.getSnapshot(true, []),
    };
    void this.srvAction
      .send(JSON.stringify(welcomeMsg), { target: peerId })
      .then(() => {
        this.welcomingPeers.delete(peerId);
        if (this.peerToPlayer.has(peerId)) {
          this.readyPeers.add(peerId);
        }
        onStatusChange?.();
      })
      .catch(() => {
        this.welcomingPeers.delete(peerId);
      });
    onStatusChange?.();
    return true;
  }

  handleCommand(sim: WorldSimulation, peerId: string, raw: string): void {
    const clientPlayerId = this.peerToPlayer.get(peerId);
    if (!clientPlayerId) return;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (isValidClientCommand(parsed)) {
        if (parsed.type === 'setBedtimeMode' || parsed.type === 'updateWorldConfig') return; // Host-only controls
        sim.enqueueCommand(clientPlayerId, parsed);
      }
    } catch {
      // Ignore malformed peer command
    }
  }

  handlePeerLeave(sim: WorldSimulation, peerId: string, onStatusChange?: () => void): void {
    const clientPlayerId = this.peerToPlayer.get(peerId);
    this.peerToPlayer.delete(peerId);
    this.welcomingPeers.delete(peerId);
    this.readyPeers.delete(peerId);
    if (clientPlayerId && this.playerToPeer.get(clientPlayerId) === peerId) {
      this.playerToPeer.delete(clientPlayerId);
      sim.disconnectPlayer(clientPlayerId);
    }
    onStatusChange?.();
  }

  broadcast(msg: ServerMessage): void {
    if (!this.srvAction || this.readyPeers.size === 0) return;
    const targets = Array.from(this.readyPeers);
    void this.srvAction.send(JSON.stringify(msg), { target: targets }).catch(() => {
      // Ignore transient broadcast errors
    });
  }

  broadcastTick(
    updates: { x: number; y: number; z: number; block: import('@shared/types').BlockType }[],
    snapshot: WorldSnapshot
  ): void {
    if (this.peerToPlayer.size === 0) return;
    if (updates.length > 0) {
      this.broadcast({ type: 'chunkUpdates', updates });
    }
    this.broadcast({ type: 'snapshot', snapshot });
  }

  sendFullSnapshotToAll(fullSnap: WorldSnapshot): void {
    if (!this.srvAction || this.peerToPlayer.size === 0) return;
    const payload = JSON.stringify({ type: 'snapshot', snapshot: fullSnap } satisfies ServerMessage);
    for (const peerId of Array.from(this.peerToPlayer.keys())) {
      this.readyPeers.delete(peerId);
      this.welcomingPeers.add(peerId);
      void this.srvAction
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
}
