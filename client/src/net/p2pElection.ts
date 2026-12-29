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
  /** Unique host-term identifier for correlating split-brain reconciliation. */
  termId?: string;
  /** Active connected players including the host (>= 1) for quorum-first election. */
  activePlayers?: number;
  /** Monotonic counter of real world mutations so progress beats idle partitions. */
  worldRevision?: number;
  /** Simulation tick count as secondary progress tie-breaker. */
  simTick?: number;
}

export type P2pControlMessage =
  | {
      type: 'presence';
      playerId: string;
      epoch: number;
      isHost: boolean;
      rank: number;
      activePlayers?: number;
      worldRevision?: number;
      simTick?: number;
      termId?: string;
    }
  | { type: 'cluster'; meta: P2pClusterMeta }
  | { type: 'handoverRequest'; fromPlayerId: string; epoch: number; nonce?: string }
  | { type: 'handoverState'; meta: P2pClusterMeta; save: SpinnenlandSaveFile; nonce?: string };

export function generateTermId(): string {
  return `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function generateHandoverNonce(): string {
  return `n-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createInitialCluster(hostPlayerId: string): P2pClusterMeta {
  return {
    epoch: 1,
    hostPlayerId,
    roster: [{ playerId: hostPlayerId, rank: 0 }],
    nextRank: 1,
    termId: generateTermId(),
    activePlayers: 1,
    worldRevision: 0,
    simTick: 0,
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
 * Strict total-order authority comparison for split-brain resolution.
 * Returns > 0 when `a` has strictly higher authority than `b`, < 0 when lower, 0 only if identical.
 *
 * Priority:
 * 1. Quorum (`activePlayers` higher wins — a group always beats an isolated solo reconnect)
 * 2. Real world progress (`worldRevision` higher wins — building beats idle branch)
 * 3. Simulation tick (`simTick` higher wins)
 * 4. Epoch (`epoch` higher wins)
 * 5. Seniority (`rank` lower wins)
 * 6. Lexicographic `hostPlayerId` (strict tie-breaker)
 */
export function compareHostAuthority(a: P2pClusterMeta, b: P2pClusterMeta): number {
  const actA = typeof a.activePlayers === 'number' && Number.isFinite(a.activePlayers) ? a.activePlayers : 1;
  const actB = typeof b.activePlayers === 'number' && Number.isFinite(b.activePlayers) ? b.activePlayers : 1;
  if (actA !== actB) return actA - actB;

  const revA = typeof a.worldRevision === 'number' && Number.isFinite(a.worldRevision) ? a.worldRevision : 0;
  const revB = typeof b.worldRevision === 'number' && Number.isFinite(b.worldRevision) ? b.worldRevision : 0;
  if (revA !== revB) return revA - revB;

  const tickA = typeof a.simTick === 'number' && Number.isFinite(a.simTick) ? a.simTick : 0;
  const tickB = typeof b.simTick === 'number' && Number.isFinite(b.simTick) ? b.simTick : 0;
  if (tickA !== tickB) return tickA - tickB;

  if (a.epoch !== b.epoch) return a.epoch - b.epoch;

  const rankA = getPlayerRank(a, a.hostPlayerId);
  const rankB = getPlayerRank(b, b.hostPlayerId);
  if (rankA !== rankB) return rankB - rankA; // smaller rank wins

  if (a.hostPlayerId !== b.hostPlayerId) {
    return a.hostPlayerId < b.hostPlayerId ? 1 : -1;
  }
  return 0;
}

/** Deterministically selects the single best split-brain host source from candidate cluster metas. */
export function pickBestSplitBrainSource(candidates: readonly P2pClusterMeta[]): P2pClusterMeta | null {
  if (candidates.length === 0) return null;
  let best = candidates[0];
  for (let i = 1; i < candidates.length; i++) {
    if (compareHostAuthority(candidates[i], best) > 0) {
      best = candidates[i];
    }
  }
  return best;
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
 * Split-brain-safe cluster state comparison using strict total-order host authority.
 */
export function shouldAcceptClusterUpdate(
  local: P2pClusterMeta | null,
  incoming: P2pClusterMeta
): boolean {
  if (!local) return true;
  return compareHostAuthority(incoming, local) > 0;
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
  if (o.activePlayers !== undefined && (typeof o.activePlayers !== 'number' || !Number.isFinite(o.activePlayers) || o.activePlayers < 0)) {
    return false;
  }
  if (o.worldRevision !== undefined && (typeof o.worldRevision !== 'number' || !Number.isFinite(o.worldRevision) || o.worldRevision < 0)) {
    return false;
  }
  if (o.simTick !== undefined && (typeof o.simTick !== 'number' || !Number.isFinite(o.simTick) || o.simTick < 0)) {
    return false;
  }
  if (o.termId !== undefined && (typeof o.termId !== 'string' || o.termId.length > 64)) {
    return false;
  }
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
      return (
        typeof o.fromPlayerId === 'string' &&
        typeof o.epoch === 'number' &&
        (o.nonce === undefined || typeof o.nonce === 'string')
      );
    case 'handoverState':
      return (
        isValidClusterMeta(o.meta) &&
        Boolean(o.save && typeof o.save === 'object') &&
        (o.nonce === undefined || typeof o.nonce === 'string')
      );
    default:
      return false;
  }
}
