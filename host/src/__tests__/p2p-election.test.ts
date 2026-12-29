import { describe, expect, it } from 'vitest';
import { WorldSimulation } from '@shared/simulation';
import { RemoteWorldStore } from '../../../client/src/net/remoteWorldStore';
import {
  compareHostAuthority,
  createInitialCluster,
  electHighestPriorityOnline,
  getPlayerRank,
  isValidClusterMeta,
  isValidControlMessage,
  pickBestSplitBrainSource,
  registerPlayerInRoster,
  shouldAcceptClusterUpdate,
  shouldHandoverTo,
  type P2pClusterMeta,
} from '../../../client/src/net/p2pElection';
import { saveSplitRecoveryBackup } from '../../../client/src/localSaveStore';

describe('P2P Seniority Election, Split-Brain Resolution & Host-Backup Handover', () => {
  it('assigns strictly ascending seniority ranks and preserves rank on rejoin', () => {
    let meta = createInitialCluster('host-0');
    expect(meta.epoch).toBe(1);
    expect(meta.hostPlayerId).toBe('host-0');
    expect(getPlayerRank(meta, 'host-0')).toBe(0);

    meta = registerPlayerInRoster(meta, 'client-1');
    meta = registerPlayerInRoster(meta, 'client-2');
    meta = registerPlayerInRoster(meta, 'client-3');
    expect(getPlayerRank(meta, 'client-1')).toBe(1);
    expect(getPlayerRank(meta, 'client-2')).toBe(2);
    expect(getPlayerRank(meta, 'client-3')).toBe(3);
    expect(meta.nextRank).toBe(4);

    // Rejoining client-1 must KEEP rank 1 and not bump nextRank
    const rejoined = registerPlayerInRoster(meta, 'client-1');
    expect(rejoined).toEqual(meta);
    expect(getPlayerRank(rejoined, 'client-1')).toBe(1);
  });

  it('elects the oldest connected client when host or backup host drops', () => {
    let meta = createInitialCluster('host-0');
    meta = registerPlayerInRoster(meta, 'client-1');
    meta = registerPlayerInRoster(meta, 'client-2');
    meta = registerPlayerInRoster(meta, 'client-3');

    expect(electHighestPriorityOnline(meta, ['client-3', 'client-2', 'client-1'])).toBe('client-1');
    expect(electHighestPriorityOnline(meta, ['client-3', 'client-2'])).toBe('client-2');

    const backupMeta = { ...meta, epoch: 2, hostPlayerId: 'client-2' };
    expect(shouldHandoverTo(backupMeta, 'host-0')).toBe(true);
    expect(shouldHandoverTo(backupMeta, 'client-1')).toBe(true);
    expect(shouldHandoverTo(backupMeta, 'client-2')).toBe(false);
    expect(shouldHandoverTo(backupMeta, 'client-3')).toBe(false);
    expect(electHighestPriorityOnline(meta, ['newcomer-a', 'client-3'])).toBe('client-3');
  });

  it('enforces quorum-first strict total order so offline solo reconnects never overwrite a live group', () => {
    let base = createInitialCluster('host-0');
    base = registerPlayerInRoster(base, 'client-1');
    base = registerPlayerInRoster(base, 'client-2');

    const liveGroupEpoch1: P2pClusterMeta = {
      ...base,
      epoch: 1,
      hostPlayerId: 'host-0',
      activePlayers: 3,
      worldRevision: 15,
      simTick: 100,
    };
    const offlineSoloEpoch2: P2pClusterMeta = {
      ...base,
      epoch: 2,
      hostPlayerId: 'client-1',
      activePlayers: 1,
      worldRevision: 2,
      simTick: 400,
    };
    const sameQuorumMoreProgress: P2pClusterMeta = {
      ...base,
      epoch: 2,
      hostPlayerId: 'client-2',
      activePlayers: 1,
      worldRevision: 8,
      simTick: 200,
    };

    // Live 3-player group MUST beat isolated solo peer even if solo bumped epoch & tick!
    expect(compareHostAuthority(liveGroupEpoch1, offlineSoloEpoch2)).toBeGreaterThan(0);
    expect(compareHostAuthority(offlineSoloEpoch2, liveGroupEpoch1)).toBeLessThan(0);
    expect(shouldAcceptClusterUpdate(liveGroupEpoch1, offlineSoloEpoch2)).toBe(false);
    expect(shouldAcceptClusterUpdate(offlineSoloEpoch2, liveGroupEpoch1)).toBe(true);

    // Equal quorum -> higher worldRevision wins (progress beats idle branch)
    expect(compareHostAuthority(sameQuorumMoreProgress, offlineSoloEpoch2)).toBeGreaterThan(0);

    // Antisymmetry & transitivity across all three
    expect(compareHostAuthority(liveGroupEpoch1, sameQuorumMoreProgress)).toBeGreaterThan(0);
    expect(compareHostAuthority(liveGroupEpoch1, liveGroupEpoch1)).toBe(0);

    // Rank-0 returning with two split-brain backup hosts picks the single winning branch deterministically
    expect(pickBestSplitBrainSource([offlineSoloEpoch2, sameQuorumMoreProgress])?.hostPlayerId).toBe(
      'client-2'
    );
    expect(pickBestSplitBrainSource([offlineSoloEpoch2, liveGroupEpoch1, sameQuorumMoreProgress])?.hostPlayerId).toBe(
      'host-0'
    );
    expect(pickBestSplitBrainSource([])).toBeNull();
  });

  it('validates cluster metadata and nonce control messages safely', () => {
    let meta = createInitialCluster('host-0');
    meta = registerPlayerInRoster(meta, 'client-1');
    const rich = {
      ...meta,
      epoch: 2,
      hostPlayerId: 'client-1',
      activePlayers: 2,
      worldRevision: 7,
      simTick: 42,
      termId: 't-abc',
    };
    expect(isValidClusterMeta(rich)).toBe(true);
    expect(isValidControlMessage({ type: 'cluster', meta: rich })).toBe(true);
    expect(isValidControlMessage({ type: 'handoverRequest', fromPlayerId: 'host-0', epoch: 2, nonce: 'n-1' })).toBe(true);
    expect(isValidControlMessage({ type: 'cluster', meta: { epoch: -1 } })).toBe(false);
    expect(isValidClusterMeta({ ...rich, activePlayers: -2 })).toBe(false);
  });

  it('preserves full world state across failover, silent split recovery backup, and handover back to original host', async () => {
    const hostSim = new WorldSimulation(555, { sizeChunks: 3, nightMode: false });
    hostSim.connectPlayer('host-0');
    hostSim.connectPlayer('client-1');
    const sx = Math.floor(hostSim.spawnPoint.x);
    const sz = Math.floor(hostSim.spawnPoint.z);
    const sy = hostSim.findSurfaceY(sx, sz);
    hostSim.setBlock(sx + 2, sy, sz, 'stone');

    const clientStore = new RemoteWorldStore();
    clientStore.applyServerMessage({
      type: 'welcome',
      playerId: 'client-1',
      roomCode: 'TESTCODE12',
      snapshot: hostSim.getSnapshot(true, []),
    });
    expect(clientStore.getBlock(sx + 2, sy, sz)).toBe('stone');

    const backupSave = clientStore.exportClientSave();
    await expect(saveSplitRecoveryBackup(backupSave)).resolves.toBeUndefined();

    const backupSim = new WorldSimulation(backupSave.seed, { sizeChunks: backupSave.worldChunksX });
    backupSim.loadSave(backupSave);
    backupSim.disconnectPlayer('host-0');
    backupSim.connectPlayer('client-1');
    backupSim.setBlock(sx + 3, sy, sz, 'wood_wall');

    const handoverSave = backupSim.exportSave();
    const recoveredHostSim = new WorldSimulation(handoverSave.seed, { sizeChunks: handoverSave.worldChunksX });
    recoveredHostSim.loadSave(handoverSave);
    recoveredHostSim.connectPlayer('host-0');
    expect(recoveredHostSim.getBlock(sx + 2, sy, sz)).toBe('stone');
    expect(recoveredHostSim.getBlock(sx + 3, sy, sz)).toBe('wood_wall');
    expect(recoveredHostSim.players.get('host-0')?.connected).toBe(true);
    expect(recoveredHostSim.players.get('host-0')?.frozen).toBe(false);
  });
});
