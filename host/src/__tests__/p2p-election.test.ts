import { describe, expect, it } from 'vitest';
import { WorldSimulation } from '@shared/simulation';
import { RemoteWorldStore } from '../../../client/src/net/remoteWorldStore';
import {
  createInitialCluster,
  electHighestPriorityOnline,
  getPlayerRank,
  isValidClusterMeta,
  isValidControlMessage,
  registerPlayerInRoster,
  shouldAcceptClusterUpdate,
  shouldHandoverTo,
} from '../../../client/src/net/p2pElection';

describe('P2P Seniority Election & Host-Backup Handover', () => {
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

    // Original host leaves -> client-1 (rank 1) takes over
    expect(electHighestPriorityOnline(meta, ['client-3', 'client-2', 'client-1'])).toBe('client-1');

    // Both host-0 and client-1 leave -> client-2 (rank 2) takes over
    expect(electHighestPriorityOnline(meta, ['client-3', 'client-2'])).toBe('client-2');

    // Original host-0 returns -> shouldHandoverTo from rank 2 is true for both host-0 and client-1
    const backupMeta = { ...meta, epoch: 2, hostPlayerId: 'client-2' };
    expect(shouldHandoverTo(backupMeta, 'host-0')).toBe(true);
    expect(shouldHandoverTo(backupMeta, 'client-1')).toBe(true);
    expect(shouldHandoverTo(backupMeta, 'client-2')).toBe(false);
    expect(shouldHandoverTo(backupMeta, 'client-3')).toBe(false);

    // Unranked newcomers still lose to any ranked peer
    expect(electHighestPriorityOnline(meta, ['newcomer-a', 'client-3'])).toBe('client-3');
  });

  it('resolves split-brain deterministically via epoch and seniority rank', () => {
    let meta = createInitialCluster('host-0');
    meta = registerPlayerInRoster(meta, 'client-1');
    meta = registerPlayerInRoster(meta, 'client-2');

    const localEpoch2Client2 = { ...meta, epoch: 2, hostPlayerId: 'client-2' };
    const staleEpoch1Host0 = { ...meta, epoch: 1, hostPlayerId: 'host-0' };
    const sameEpoch2Client1 = { ...meta, epoch: 2, hostPlayerId: 'client-1' };
    const newerEpoch3Client2 = { ...meta, epoch: 3, hostPlayerId: 'client-2' };

    expect(shouldAcceptClusterUpdate(localEpoch2Client2, staleEpoch1Host0)).toBe(false);
    expect(shouldAcceptClusterUpdate(localEpoch2Client2, sameEpoch2Client1)).toBe(true);
    expect(shouldAcceptClusterUpdate(sameEpoch2Client1, localEpoch2Client2)).toBe(false);
    expect(shouldAcceptClusterUpdate(sameEpoch2Client1, newerEpoch3Client2)).toBe(true);
    expect(isValidClusterMeta(localEpoch2Client2)).toBe(true);
    expect(isValidControlMessage({ type: 'cluster', meta: localEpoch2Client2 })).toBe(true);
    expect(isValidControlMessage({ type: 'cluster', meta: { epoch: -1 } })).toBe(false);
  });

  it('preserves full world state across failover to backup host and handover back to original host', () => {
    // 1. Original host (rank 0) creates world and builds a stone landmark
    const hostSim = new WorldSimulation(555, { sizeChunks: 3, nightMode: false });
    hostSim.connectPlayer('host-0');
    hostSim.connectPlayer('client-1');
    const sx = Math.floor(hostSim.spawnPoint.x);
    const sz = Math.floor(hostSim.spawnPoint.z);
    const sy = hostSim.findSurfaceY(sx, sz);
    hostSim.setBlock(sx + 2, sy, sz, 'stone');

    // Client-1 receives welcome snapshot into RemoteWorldStore
    const clientStore = new RemoteWorldStore();
    clientStore.applyServerMessage({
      type: 'welcome',
      playerId: 'client-1',
      roomCode: 'TESTCODE12',
      snapshot: hostSim.getSnapshot(true, []),
    });
    expect(clientStore.getBlock(sx + 2, sy, sz)).toBe('stone');

    // 2. Host disconnects -> client-1 promotes to backup host from RemoteWorldStore
    const backupSave = clientStore.exportClientSave();
    const backupSim = new WorldSimulation(backupSave.seed, { sizeChunks: backupSave.worldChunksX });
    backupSim.loadSave(backupSave);
    backupSim.disconnectPlayer('host-0');
    backupSim.connectPlayer('client-1');
    expect(backupSim.getBlock(sx + 2, sy, sz)).toBe('stone');

    // Client-1 builds a wooden block while acting as backup host
    backupSim.setBlock(sx + 3, sy, sz, 'wood_wall');

    // 3. Original host returns -> backup host hands over full save with epoch+1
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
