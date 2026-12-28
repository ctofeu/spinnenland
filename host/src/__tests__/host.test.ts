import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { validateSaveFile } from '@shared/saveFormat';
import { WorldSimulation } from '@shared/simulation';
import { isValidClientCommand } from '@shared/validation';
import type { ServerMessage } from '@shared/types';
import { SaveManager } from '../saveManager';
import {
  createSpinnenlandHost,
  detectAllLanIps,
  detectLanIp,
  isLoopbackAddress,
  renderTerminalQr,
  type SpinnenlandHost,
} from '../server';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spinnenland-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('SaveManager autosave & crash recovery', () => {
  it('writes autosave temp file, detects crash recovery, and cleans up on finalize', () => {
    const dir = makeTempDir();
    const savePath = path.join(dir, 'world.spinnenland.json');
    const mgr = new SaveManager(savePath);

    const sim = new WorldSimulation(111);
    sim.setBlock(20, 6, 20, 'stone');
    mgr.writeFinalAndCleanup(sim.exportSave());
    expect(fs.existsSync(savePath)).toBe(true);
    expect(fs.existsSync(`${savePath}.tmp`)).toBe(false);
    expect(mgr.detectAutosaveRecovery().available).toBe(false);

    // Simulate newer autosave temp file left behind after crash
    sim.setBlock(21, 6, 20, 'sand');
    mgr.writeAutosave(sim.exportSave());
    expect(fs.existsSync(`${savePath}.tmp`)).toBe(true);
    const rec = mgr.detectAutosaveRecovery();
    expect(rec.available).toBe(true);

    // Clean shutdown writes final snapshot and deletes temp file
    mgr.writeFinalAndCleanup(sim.exportSave());
    expect(fs.existsSync(`${savePath}.tmp`)).toBe(false);
    expect(mgr.detectAutosaveRecovery().available).toBe(false);
  });
});

describe('Spinnenland LAN Host HTTP + WebSocket server', () => {
  let host: SpinnenlandHost | null = null;

  afterEach(async () => {
    if (host) {
      await host.close();
      host = null;
    }
  });

  it('serves built client, exposes session QR metadata, exports valid save, and handles WS multiplayer', async () => {
    const dir = makeTempDir();
    const clientDir = path.join(dir, 'client-dist');
    const savePath = path.join(dir, 'world.spinnenland.json');
    fs.mkdirSync(clientDir, { recursive: true });
    fs.writeFileSync(path.join(clientDir, 'index.html'), '<!doctype html><html><body>Spinnenland OK</body></html>');

    host = await createSpinnenlandHost({
      port: 0,
      host: '127.0.0.1',
      clientDir,
      savePath,
      roomCode: 'AB12',
      autosaveIntervalMs: 60000,
    });

    const baseUrl = `http://127.0.0.1:${host.port}`;

    // 1. Serves static client HTML
    const htmlRes = await fetch(`${baseUrl}/`);
    expect(htmlRes.status).toBe(200);
    expect(await htmlRes.text()).toContain('Spinnenland OK');

    // 2. Exposes /api/session with room code, join URL, and QR SVG
    const sessRes = await fetch(`${baseUrl}/api/session`);
    expect(sessRes.status).toBe(200);
    const sess = (await sessRes.json()) as {
      mode: string;
      roomCode: string;
      joinUrl: string;
      qrSvg: string;
    };
    expect(sess.mode).toBe('lan');
    expect(sess.roomCode).toBe('AB12');
    expect(sess.joinUrl).toContain('?room=AB12');
    expect(sess.qrSvg).toContain('<svg');

    // 3. Connects two WS clients and verifies first-arrival conflict resolution
    const openClient = (playerId: string): Promise<{ ws: WebSocket; welcome: ServerMessage }> =>
      new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${host!.port}/ws?playerId=${playerId}&room=AB12`);
        ws.once('message', (data) => {
          const msg = JSON.parse(String(data)) as ServerMessage;
          resolve({ ws, welcome: msg });
        });
        ws.once('error', reject);
      });

    const c1 = await openClient('alice');
    const c2 = await openClient('bob');
    expect(c1.welcome.type).toBe('welcome');
    expect(c2.welcome.type).toBe('welcome');

    // Place both close to target voxel
    const p1 = host.sim.players.get('alice')!;
    const p2 = host.sim.players.get('bob')!;
    p1.inventory.stone = 2;
    p2.inventory.dirt = 2;
    const tx = Math.floor(p1.x) + 1;
    const ty = Math.floor(p1.y);
    const tz = Math.floor(p1.z);
    p2.x = tx + 1.5;
    p2.y = ty;
    p2.z = tz + 0.5;
    host.sim.setBlock(tx, ty, tz, 'air');

    // First command (alice: stone) must win over second command (bob: dirt)
    c1.ws.send(JSON.stringify({ type: 'placeBlock', x: tx, y: ty, z: tz, item: 'stone' }));
    c2.ws.send(JSON.stringify({ type: 'placeBlock', x: tx, y: ty, z: tz, item: 'dirt' }));

    await new Promise((r) => setTimeout(r, 200));
    expect(host.sim.getBlock(tx, ty, tz)).toBe('stone');

    // 4. Disconnect freezes player without removing
    c2.ws.close();
    await new Promise((r) => setTimeout(r, 120));
    expect(host.sim.players.get('bob')?.frozen).toBe(true);
    expect(host.sim.players.has('bob')).toBe(true);

    // 5. Explicit cleanup removes frozen player
    const cleanupRes = await fetch(`${baseUrl}/api/host/cleanup-disconnected`, { method: 'POST' });
    const cleanupData = (await cleanupRes.json()) as { removed: string[] };
    expect(cleanupData.removed).toContain('bob');
    expect(host.sim.players.has('bob')).toBe(false);

    // 6. Export save via HTTP returns valid .spinnenland.json
    const saveRes = await fetch(`${baseUrl}/api/save`);
    expect(saveRes.status).toBe(200);
    const saveJson = await saveRes.json();
    expect(() => validateSaveFile(saveJson)).not.toThrow();

    c1.ws.close();
    await host.close();
    host = null;

    // 7. Clean close writes final save and deletes temp file
    expect(fs.existsSync(savePath)).toBe(true);
    expect(fs.existsSync(`${savePath}.tmp`)).toBe(false);
  });

  it('supports POST /api/host/new-world to switch seed, size, and clouds live', async () => {
    const dir = makeTempDir();
    const clientDir = path.join(dir, 'client-dist');
    const savePath = path.join(dir, 'world.spinnenland.json');
    fs.mkdirSync(clientDir, { recursive: true });
    fs.writeFileSync(path.join(clientDir, 'index.html'), '<!doctype html><html></html>');

    host = await createSpinnenlandHost({
      port: 0,
      host: '127.0.0.1',
      clientDir,
      savePath,
      roomCode: 'NW01',
      seed: 12345,
      sizeChunks: 5,
      autosaveIntervalMs: 60000,
    });
    expect(host.sim.seed).toBe(12345);
    expect(host.sim.worldChunksX).toBe(5);

    const res = await fetch(`http://127.0.0.1:${host.port}/api/host/new-world`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seed: 777888, sizeChunks: 3, walkableClouds: false }),
    });
    expect(res.ok).toBe(true);
    const data = (await res.json()) as {
      ok: boolean;
      seed: number;
      sizeChunks: number;
      walkableClouds: boolean;
      nightMode: boolean;
    };
    expect(data).toEqual({
      ok: true,
      seed: 777888,
      sizeChunks: 3,
      walkableClouds: false,
      nightMode: true,
    });
    expect(host.sim.seed).toBe(777888);
    expect(host.sim.worldChunksX).toBe(3);
    expect(host.sim.walkableClouds).toBe(false);
  });

  it('renders a clean even-padded console QR code without a trailing stripe', () => {
    const out = renderTerminalQr('http://192.168.10.132:8080/?room=S3DB');
    const lines = out.split('\n');
    expect(lines.length).toBeGreaterThan(10);

    const stripAnsi = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '');
    const expectedWidth = stripAnsi(lines[0]).length;

    for (const line of lines) {
      expect(line.startsWith('\x1b[107m\x1b[30m')).toBe(true);
      expect(line.endsWith('\x1b[0m')).toBe(true);
      const inner = line.slice('\x1b[107m\x1b[30m'.length, -'\x1b[0m'.length);
      expect(inner.includes('\x1b')).toBe(false);
      expect(inner.length).toBe(expectedWidth);
    }

    // Top and bottom quiet-zone rows are pure spaces (no trailing half-block stripe)
    expect(stripAnsi(lines[0]).trim()).toBe('');
    expect(stripAnsi(lines[lines.length - 1]).trim()).toBe('');
  });

  it('validates client commands at runtime and detects loopback host admins strictly', () => {
    expect(isValidClientCommand({ type: 'moveTo', x: 1, y: 2, z: 3 })).toBe(true);
    expect(isValidClientCommand({ type: 'setBedtimeMode', dusks: 1 })).toBe(true);
    expect(isValidClientCommand({ type: 'placeBlock', x: 1, y: 2, z: 3, item: 'wood', rotation: 2 })).toBe(true);
    expect(isValidClientCommand({ type: 'stopMove' })).toBe(true);

    // Reject malformed payloads
    expect(isValidClientCommand(null)).toBe(false);
    expect(isValidClientCommand({ type: 'unknownCmd' })).toBe(false);
    expect(isValidClientCommand({ type: 'moveTo', x: Number.NaN, y: 2, z: 3 })).toBe(false);
    expect(isValidClientCommand({ type: 'setBedtimeMode', dusks: 9 })).toBe(false);
    expect(isValidClientCommand({ type: 'placeBlock', x: 1, y: 2, z: 3, item: '' })).toBe(false);
    expect(isValidClientCommand({ type: 'paint', targetType: 'block', x: 1, y: 2, z: 3, color: 'neon' })).toBe(false);

    // Loopback detection
    expect(isLoopbackAddress('127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('::1')).toBe(true);
    expect(isLoopbackAddress('::ffff:127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('192.168.10.42')).toBe(false);
    expect(isLoopbackAddress(undefined)).toBe(false);

    // LAN IP detection returns clean IPv4 candidates sorted physical-first
    const candidates = detectAllLanIps();
    const chosen = detectLanIp();
    expect(chosen).toMatch(/^\d+\.\d+\.\d+\.\d+$/);
    if (candidates.length > 0) {
      expect(chosen).toBe(candidates[0].address);
    }
  });
});
