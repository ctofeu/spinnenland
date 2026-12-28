import type { SpinnenlandSaveFile } from '@shared/types';

export interface P2pHostRosterEntry {
  playerId: string;
  /** Strictly increasing join seniority: 0 = original host, 1 = oldest client, 2 = next, ... */
  rank: number;
}

export interface P2pClusterMeta {
  epoch: number;
  hostPlayerId: string;
  roster: P2pHostRosterEntry[];
  nextRank: number;
}

export type P2pControlMessage =
  | { type: 'presence'; playerId: string; epoch: number; isHost: boolean; rank: number }
  | { type: 'cluster'; meta: P2pClusterMeta }
  | { type: 'handoverRequest'; fromPlayerId: string; epoch: number }
  | { type: 'handoverState'; meta: P2pClusterMeta; save: SpinnenlandSaveFile };

export function createInitialCluster(hostPlayerId: string): P2pClusterMeta {
  return {
    epoch: 1,
    hostPlayerId,
    roster: [{ playerId: hostPlayerId, rank: 0 }],
    nextRank: 1,
  };
}

/**
 * Registers a player in the seniority roster. Idempotent: returning players keep their original rank!
 */
export function registerPlayerInRoster(meta: P2pClusterMeta, playerId: string): P2pClusterMeta {
  if (meta.roster.some((entry) => entry.playerId === playerId)) {
    return meta;
  }
  return {
    ...meta,
    roster: [...meta.roster, { playerId, rank: meta.nextRank }],
    nextRank: meta.nextRank + 1,
  };
}

export function getPlayerRank(meta: P2pClusterMeta | null, playerId: string): number {
  if (!meta) return Infinity;
  const entry = meta.roster.find((r) => r.playerId === playerId);
  return entry ? entry.rank : Infinity;
}

/**
 * Deterministically elects the highest-priority (lowest rank = oldest) online player.
 * Falls back to lexicographic playerId comparison only among completely unranked peers.
 */
export function electHighestPriorityOnline(
  meta: P2pClusterMeta,
  onlinePlayerIds: Iterable<string>
): string | null {
  const unique = new Set<string>();
  for (const id of onlinePlayerIds) {
    if (typeof id === 'string' && id.length > 0) unique.add(id);
  }
  if (unique.size === 0) return null;

  let bestId: string | null = null;
  let bestRank = Infinity;
  for (const id of unique) {
    const rank = getPlayerRank(meta, id);
    if (bestId === null || rank < bestRank || (rank === bestRank && id < bestId)) {
      bestId = id;
      bestRank = rank;
    }
  }
  return bestId;
}

/** Returns true iff `candidatePlayerId` strictly outranks the current host in `meta`. */
export function shouldHandoverTo(meta: P2pClusterMeta, candidatePlayerId: string): boolean {
  if (candidatePlayerId === meta.hostPlayerId) return false;
  return getPlayerRank(meta, candidatePlayerId) < getPlayerRank(meta, meta.hostPlayerId);
}

/**
 * Split-brain-safe cluster state comparison:
 * prefers strictly higher epoch, or on equal epoch the lower-rank (older) host.
 */
export function shouldAcceptClusterUpdate(
  local: P2pClusterMeta | null,
  incoming: P2pClusterMeta
): boolean {
  if (!local) return true;
  if (incoming.epoch > local.epoch) return true;
  if (incoming.epoch < local.epoch) return false;
  return getPlayerRank(incoming, incoming.hostPlayerId) < getPlayerRank(local, local.hostPlayerId);
}

export function isValidClusterMeta(v: unknown): v is P2pClusterMeta {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  if (typeof o.epoch !== 'number' || !Number.isInteger(o.epoch) || o.epoch < 1) return false;
  if (typeof o.hostPlayerId !== 'string' || o.hostPlayerId.length === 0 || o.hostPlayerId.length > 96) {
    return false;
  }
  if (typeof o.nextRank !== 'number' || !Number.isInteger(o.nextRank) || o.nextRank < 1) return false;
  if (!Array.isArray(o.roster) || o.roster.length === 0 || o.roster.length > 256) return false;
  return o.roster.every((item) => {
    if (!item || typeof item !== 'object') return false;
    const e = item as Record<string, unknown>;
    return (
      typeof e.playerId === 'string' &&
      e.playerId.length > 0 &&
      e.playerId.length <= 96 &&
      typeof e.rank === 'number' &&
      Number.isInteger(e.rank) &&
      e.rank >= 0
    );
  });
}

export function isValidControlMessage(input: unknown): input is P2pControlMessage {
  if (!input || typeof input !== 'object') return false;
  const o = input as Record<string, unknown>;
  switch (o.type) {
    case 'presence':
      return (
        typeof o.playerId === 'string' &&
        o.playerId.length > 0 &&
        typeof o.epoch === 'number' &&
        typeof o.isHost === 'boolean' &&
        typeof o.rank === 'number'
      );
    case 'cluster':
      return isValidClusterMeta(o.meta);
    case 'handoverRequest':
      return typeof o.fromPlayerId === 'string' && typeof o.epoch === 'number';
    case 'handoverState':
      return isValidClusterMeta(o.meta) && Boolean(o.save && typeof o.save === 'object');
    default:
      return false;
  }
}
