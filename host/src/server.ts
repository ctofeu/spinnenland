import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import QRCode from 'qrcode';
import { WebSocket, WebSocketServer } from 'ws';
import { AUTOSAVE_INTERVAL_MS, TICK_INTERVAL_MS, clampWorldChunks, randomWorldSeed } from '@shared/constants';
import { WorldSimulation } from '@shared/simulation';
import { isValidClientCommand } from '@shared/validation';
import type { PlayerLook, ServerMessage } from '@shared/types';
import { SaveManager, type RecoveryStatus } from './saveManager';

export interface HostOptions {
  port?: number;
  host?: string;
  hostIp?: string;
  savePath?: string;
  clientDir?: string;
  roomCode?: string;
  seed?: number;
  sizeChunks?: number;
  walkableClouds?: boolean;
  nightMode?: boolean;
  tickIntervalMs?: number;
  autosaveIntervalMs?: number;
  autoRecover?: boolean;
  discardAutosave?: boolean;
}

export interface SpinnenlandHost {
  readonly port: number;
  readonly lanIp: string;
  readonly allJoinUrls: string[];
  readonly roomCode: string;
  readonly joinUrl: string;
  readonly qrSvg: string;
  readonly qrTerminal: string;
  readonly recovery: RecoveryStatus;
  readonly sim: WorldSimulation;
  readonly saveManager: SaveManager;
  close(): Promise<void>;
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

export interface LanIpCandidate {
  name: string;
  address: string;
  virtual: boolean;
}

const VIRTUAL_IFACE_PATTERN =
  /(vethernet|wsl|hyper-v|docker|virtualbox|vbox|vmware|tailscale|zerotier|hamachi|tun\d*|tap\d*|utun|br-|virbr|loopback)/i;

export function detectAllLanIps(): LanIpCandidate[] {
  const nets = os.networkInterfaces();
  const candidates: LanIpCandidate[] = [];
  for (const [name, entries] of Object.entries(nets)) {
    if (!entries) continue;
    const isVirtual = VIRTUAL_IFACE_PATTERN.test(name);
    for (const net of entries) {
      if (net.family === 'IPv4' && !net.internal) {
        candidates.push({ name, address: net.address, virtual: isVirtual });
      }
    }
  }
  const privateScore = (addr: string): number => {
    if (addr.startsWith('192.168.')) return 0;
    if (addr.startsWith('10.')) return 1;
    if (addr.startsWith('172.')) return 2;
    return 3;
  };
  candidates.sort((a, b) => {
    if (a.virtual !== b.virtual) return a.virtual ? 1 : -1;
    return privateScore(a.address) - privateScore(b.address);
  });
  return candidates;
}

export function detectLanIp(): string {
  const list = detectAllLanIps();
  return list[0]?.address ?? '127.0.0.1';
}

/**
 * Renders a crisp, reliably scannable terminal QR code using Unicode half-blocks
 * with a full white quiet zone on all 4 sides and even row padding (avoids the
 * trailing `▀` stripe bug in qrcode's built-in `small: true` renderer on odd matrices).
 */
export function renderTerminalQr(text: string): string {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const size = qr.modules.size;
  const margin = 2;
  const totalCols = size + margin * 2;
  const rawRows = size + margin * 2;
  const totalRows = rawRows % 2 === 0 ? rawRows : rawRows + 1;

  const isDark = (r: number, c: number): boolean => {
    const qrR = r - margin;
    const qrC = c - margin;
    if (qrR < 0 || qrR >= size || qrC < 0 || qrC >= size) return false;
    return Boolean(qr.modules.get(qrR, qrC));
  };

  const lines: string[] = [];
  for (let r = 0; r < totalRows; r += 2) {
    let row = '';
    for (let c = 0; c < totalCols; c++) {
      const top = isDark(r, c);
      const bot = isDark(r + 1, c);
      if (top && bot) row += '█';
      else if (top) row += '▀';
      else if (bot) row += '▄';
      else row += ' ';
    }
    lines.push(`\x1b[107m\x1b[30m${row}\x1b[0m`);
  }
  return lines.join('\n');
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(4);
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[bytes[i] % chars.length];
  }
  return code;
}

export function isLoopbackAddress(addr?: string): boolean {
  if (!addr) return false;
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

export async function createSpinnenlandHost(options: HostOptions = {}): Promise<SpinnenlandHost> {
  const portOption = options.port ?? 8080;
  const bindHost = options.host ?? '0.0.0.0';
  const savePath = path.resolve(options.savePath ?? path.join(process.cwd(), 'world.spinnenland.json'));
  const clientDir = path.resolve(
    options.clientDir ?? path.join(process.cwd(), 'client', 'dist')
  );
  const roomCode = (options.roomCode ?? generateRoomCode()).toUpperCase();
  const tickIntervalMs = options.tickIntervalMs ?? TICK_INTERVAL_MS;
  const autosaveIntervalMs = options.autosaveIntervalMs ?? AUTOSAVE_INTERVAL_MS;

  const saveManager = new SaveManager(savePath);
  let sim = new WorldSimulation(options.seed ?? randomWorldSeed(), {
    sizeChunks: options.sizeChunks,
    walkableClouds: options.walkableClouds,
    nightMode: options.nightMode,
  });
  let recovery = saveManager.detectAutosaveRecovery();

  if (recovery.available && options.autoRecover) {
    const recovered = saveManager.readAutosave();
    if (recovered) {
      sim.loadSave(recovered);
      saveManager.writeFinalAndCleanup(sim.exportSave());
      recovery = { ...recovery, available: false };
    }
  } else if (recovery.available && options.discardAutosave) {
    saveManager.discardAutosave();
    recovery = { ...recovery, available: false };
  } else {
    const existing = saveManager.readMainSave();
    if (existing) {
      sim.loadSave(existing);
    }
  }

  const detectedIps = detectAllLanIps();
  const lanIp = options.hostIp || detectedIps[0]?.address || '127.0.0.1';
  let actualPort = portOption;
  let joinUrl = '';
  let allJoinUrls: string[] = [];
  let qrSvg = '';
  let qrTerminal = '';

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    const pathname = decodeURIComponent(reqUrl.pathname);

    if (req.method === 'GET' && pathname === '/api/session') {
      let frozenCount = 0;
      for (const p of sim.players.values()) {
        if (!p.connected && p.frozen) frozenCount++;
      }
      sendJson(res, 200, {
        mode: 'lan',
        roomCode,
        joinUrl,
        qrSvg,
        pendingRecovery: recovery.available ? recovery : null,
        playerCount: sim.players.size,
        frozenCount,
        isHostAdmin: isLoopbackAddress(req.socket.remoteAddress),
        seed: sim.seed,
        sizeChunks: sim.worldChunksX,
        walkableClouds: sim.walkableClouds,
        nightMode: sim.nightMode,
      });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/save') {
      const save = sim.exportSave();
      const body = JSON.stringify(save, null, 2);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="world.spinnenland.json"',
        'Cache-Control': 'no-store',
      });
      res.end(body);
      return;
    }

    if (req.method === 'POST' && pathname === '/api/host/cleanup-disconnected') {
      if (!isLoopbackAddress(req.socket.remoteAddress)) {
        sendJson(res, 403, { ok: false, message: 'Host-only endpoint' });
        return;
      }
      const removed = sim.cleanupDisconnectedPlayers();
      sendJson(res, 200, { ok: true, removed });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/host/recover') {
      if (!isLoopbackAddress(req.socket.remoteAddress)) {
        sendJson(res, 403, { ok: false, message: 'Host-only endpoint' });
        return;
      }
      const autosave = saveManager.readAutosave();
      if (!autosave) {
        sendJson(res, 404, { ok: false, message: 'No valid autosave found' });
        return;
      }
      sim.loadSave(autosave);
      saveManager.writeFinalAndCleanup(sim.exportSave());
      recovery = { ...recovery, available: false };
      broadcastSnapshot(true, []);
      sendJson(res, 200, { ok: true, recovered: true });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/host/discard-autosave') {
      if (!isLoopbackAddress(req.socket.remoteAddress)) {
        sendJson(res, 403, { ok: false, message: 'Host-only endpoint' });
        return;
      }
      saveManager.discardAutosave();
      recovery = { ...recovery, available: false };
      sendJson(res, 200, { ok: true, discarded: true });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/host/new-world') {
      if (!isLoopbackAddress(req.socket.remoteAddress)) {
        sendJson(res, 403, { ok: false, message: 'Host-only endpoint' });
        return;
      }
      let body = '';
      req.on('data', (chunk) => {
        body += String(chunk);
        if (body.length > 16384) req.destroy();
      });
      req.on('end', () => {
        try {
          const parsed = JSON.parse(body || '{}') as {
            seed?: number;
            sizeChunks?: number;
            walkableClouds?: boolean;
            nightMode?: boolean;
          };
          const nextSeed =
            typeof parsed.seed === 'number' && Number.isFinite(parsed.seed)
              ? Math.floor(parsed.seed)
              : randomWorldSeed();
          const nextSize =
            typeof parsed.sizeChunks === 'number' && Number.isFinite(parsed.sizeChunks)
              ? clampWorldChunks(parsed.sizeChunks)
              : sim.worldChunksX;
          const nextClouds =
            typeof parsed.walkableClouds === 'boolean' ? parsed.walkableClouds : true;
          const nextNight =
            typeof parsed.nightMode === 'boolean' ? parsed.nightMode : true;

          const savedLooks = new Map<string, PlayerLook>();
          for (const [id, p] of sim.players.entries()) {
            savedLooks.set(id, { ...p.look });
          }

          sim = new WorldSimulation(nextSeed, {
            sizeChunks: nextSize,
            walkableClouds: nextClouds,
            nightMode: nextNight,
          });
          saveManager.writeFinalAndCleanup(sim.exportSave());
          recovery = { ...recovery, available: false };

          for (const [playerId, ws] of socketsByPlayer.entries()) {
            const np = sim.connectPlayer(playerId);
            const saved = savedLooks.get(playerId);
            if (saved) np.look = { ...saved };
            if (ws.readyState === WebSocket.OPEN) {
              const welcome: ServerMessage = {
                type: 'welcome',
                playerId,
                roomCode,
                snapshot: sim.getSnapshot(true, []),
              };
              ws.send(JSON.stringify(welcome));
            }
          }

          sendJson(res, 200, {
            ok: true,
            seed: sim.seed,
            sizeChunks: sim.worldChunksX,
            walkableClouds: sim.walkableClouds,
            nightMode: sim.nightMode,
          });
        } catch {
          sendJson(res, 400, { ok: false, message: 'Invalid new-world payload' });
        }
      });
      return;
    }

    // Serve static built browser client
    if (req.method === 'GET' || req.method === 'HEAD') {
      const safeRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const normalized = path.normalize(safeRel);
      if (normalized.startsWith('..') || path.isAbsolute(normalized)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      let target = path.join(clientDir, normalized);
      if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        // SPA fallback for client routes
        const fallback = path.join(clientDir, 'index.html');
        if (fs.existsSync(fallback) && !path.extname(safeRel)) {
          target = fallback;
        } else {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
      }
      const ext = path.extname(target).toLowerCase();
      const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(target).pipe(res);
      return;
    }

    res.writeHead(405);
    res.end('Method not allowed');
  });

  const wss = new WebSocketServer({ server, path: '/ws' });
  const socketsByPlayer = new Map<string, WebSocket>();

  const sendMsg = (ws: WebSocket, msg: ServerMessage): void => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  };

  const broadcastSnapshot = (
    includeChunks: boolean,
    events: ReturnType<WorldSimulation['tick']>
  ): void => {
    const chunkUpdates = includeChunks ? [] : sim.consumeChunkUpdates();
    const snapshot = sim.getSnapshot(includeChunks, events);
    const snapMsg: ServerMessage = { type: 'snapshot', snapshot };
    const snapJson = JSON.stringify(snapMsg);
    const updateJson =
      chunkUpdates.length > 0
        ? JSON.stringify({ type: 'chunkUpdates', updates: chunkUpdates } satisfies ServerMessage)
        : null;

    for (const ws of socketsByPlayer.values()) {
      if (ws.readyState === WebSocket.OPEN) {
        if (updateJson) ws.send(updateJson);
        ws.send(snapJson);
      }
    }
  };

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url ?? '/ws', `http://${req.headers.host ?? 'localhost'}`);
    const reqRoom = (url.searchParams.get('room') ?? '').toUpperCase();
    if (reqRoom && reqRoom !== roomCode) {
      sendMsg(ws, { type: 'error', message: 'Invalid room code' });
      ws.close(1008, 'Invalid room code');
      return;
    }

    const rawPlayerId = url.searchParams.get('playerId')?.trim();
    const playerId =
      rawPlayerId && rawPlayerId.length > 0
        ? rawPlayerId.slice(0, 64)
        : `p-${crypto.randomBytes(4).toString('hex')}`;

    const colorIdxParam = url.searchParams.get('color');
    const colorIndex = colorIdxParam !== null ? Number.parseInt(colorIdxParam, 10) : undefined;

    sim.connectPlayer(
      playerId,
      Number.isFinite(colorIndex) ? { colorIndex } : undefined
    );
    socketsByPlayer.set(playerId, ws);

    sendMsg(ws, {
      type: 'welcome',
      playerId,
      roomCode,
      snapshot: sim.getSnapshot(true, []),
    });

    const isHostAdmin = isLoopbackAddress(req.socket.remoteAddress);

    ws.on('message', (data) => {
      try {
        const parsed: unknown = JSON.parse(String(data));
        if (isValidClientCommand(parsed)) {
          if ((parsed.type === 'setBedtimeMode' || parsed.type === 'updateWorldConfig') && !isHostAdmin) return;
          sim.enqueueCommand(playerId, parsed);
        }
      } catch {
        // Ignore malformed client message safely
      }
    });

    ws.on('close', () => {
      if (socketsByPlayer.get(playerId) === ws) {
        socketsByPlayer.delete(playerId);
        sim.disconnectPlayer(playerId);
      }
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(portOption, bindHost, () => {
      server.removeListener('error', reject);
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        actualPort = addr.port;
      }
      resolve();
    });
  });

  joinUrl = `http://${lanIp}:${actualPort}/?room=${roomCode}`;
  allJoinUrls = (detectedIps.length > 0 ? detectedIps.map((c) => c.address) : [lanIp]).map(
    (ip) => `http://${ip}:${actualPort}/?room=${roomCode}`
  );
  if (!allJoinUrls.includes(joinUrl)) allJoinUrls.unshift(joinUrl);
  qrSvg = await QRCode.toString(joinUrl, { type: 'svg', margin: 2, width: 220 });
  qrTerminal = renderTerminalQr(joinUrl);

  const tickTimer = setInterval(() => {
    const events = sim.tick(tickIntervalMs);
    if (events.some((e) => e.type === 'bedtimeReached')) {
      saveManager.writeFinalAndCleanup(sim.exportSave());
    }
    if (socketsByPlayer.size > 0) {
      broadcastSnapshot(false, events);
    }
  }, tickIntervalMs);

  saveManager.startPeriodicAutosave(() => sim.exportSave(), autosaveIntervalMs);

  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    clearInterval(tickTimer);
    saveManager.stopPeriodicAutosave();

    for (const ws of wss.clients) {
      ws.close(1001, 'Server shutting down');
    }
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    await new Promise<void>((resolve) => server.close(() => resolve()));

    saveManager.writeFinalAndCleanup(sim.exportSave());
  };

  return {
    port: actualPort,
    lanIp,
    allJoinUrls,
    roomCode,
    joinUrl,
    qrSvg,
    qrTerminal,
    recovery,
    get sim() {
      return sim;
    },
    saveManager,
    close,
  };
}
