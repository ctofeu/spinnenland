import { CHUNK_SIZE } from '@shared/constants';
import type {
  BlockRotation,
  BlockType,
  ClientCommand,
  SpinnenlandSaveFile,
  WorldSnapshot,
} from '@shared/types';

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
  isBackupHost?: boolean;
  hostEpoch?: number;
  hostRank?: number;
  p2pPhase?: 'idle' | 'relays' | 'waiting_host' | 'loading_world' | 'connected' | 'error';
  relayCount?: number;
  p2pError?: string;
  seed?: number;
  sizeChunks?: number;
  walkableClouds?: boolean;
  nightMode?: boolean;
}

export type DirtyChunkSignal = string[] | 'all' | null;

export const P2P_APP_ID = 'spinnenland-p2p-v1';
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(length = 10): string {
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

export function buildP2pJoinUrl(code: string): string {
  return `${window.location.origin}${window.location.pathname}?p2p=${encodeURIComponent(code)}`;
}

export async function makeQrSvg(url: string): Promise<string> {
  try {
    const { default: QRCode } = await import('qrcode');
    return await QRCode.toString(url, { type: 'svg', margin: 1 });
  } catch {
    return '';
  }
}

export function expandBorderChunks(x: number, z: number, out: Set<string>): void {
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
  reconnect?(): Promise<void>;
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

export function getOrCreatePlayerId(): string {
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
