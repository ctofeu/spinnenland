import readline from 'node:readline';
import { createSpinnenlandHost } from './server';
import { SaveManager } from './saveManager';

interface CliArgs {
  port: number;
  hostIp?: string;
  savePath: string;
  clientDir?: string;
  roomCode?: string;
  seed?: number;
  sizeChunks?: number;
  walkableClouds?: boolean;
  nightMode?: boolean;
  autoRecover: boolean;
  discardAutosave: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    port: 8080,
    savePath: 'world.spinnenland.json',
    autoRecover: false,
    discardAutosave: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--port' && argv[i + 1]) {
      args.port = Number.parseInt(argv[++i], 10) || 8080;
    } else if (flag === '--host-ip' && argv[i + 1]) {
      args.hostIp = argv[++i];
    } else if (flag === '--save' && argv[i + 1]) {
      args.savePath = argv[++i];
    } else if (flag === '--client-dir' && argv[i + 1]) {
      args.clientDir = argv[++i];
    } else if (flag === '--room' && argv[i + 1]) {
      args.roomCode = argv[++i];
    } else if (flag === '--seed' && argv[i + 1]) {
      const s = Number.parseInt(argv[++i], 10);
      if (Number.isFinite(s)) args.seed = s;
    } else if (flag === '--size' && argv[i + 1]) {
      const sz = Number.parseInt(argv[++i], 10);
      if (Number.isFinite(sz)) args.sizeChunks = sz;
    } else if (flag === '--clouds') {
      args.walkableClouds = true;
    } else if (flag === '--no-clouds') {
      args.walkableClouds = false;
    } else if (flag === '--night') {
      args.nightMode = true;
    } else if (flag === '--no-night') {
      args.nightMode = false;
    } else if (flag === '--recover') {
      args.autoRecover = true;
    } else if (flag === '--discard-autosave') {
      args.discardAutosave = true;
    }
  }
  return args;
}

async function promptRecovery(): Promise<boolean> {
  if (!process.stdin.isTTY) return false;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question('Neueres Autosave gefunden. Wiederherstellen? (j/N): ', (answer) => {
      rl.close();
      const norm = answer.trim().toLowerCase();
      resolve(norm === 'j' || norm === 'ja' || norm === 'y' || norm === 'yes');
    });
  });
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  if (!args.autoRecover && !args.discardAutosave) {
    const check = new SaveManager(args.savePath).detectAutosaveRecovery();
    if (check.available) {
      const wantRecover = await promptRecovery();
      if (wantRecover) {
        args.autoRecover = true;
      } else {
        console.log('Hinweis: Autosave bleibt verfuegbar und kann auch im Browser ueber die API geladen werden.');
      }
    }
  }

  const host = await createSpinnenlandHost({
    port: args.port,
    hostIp: args.hostIp,
    savePath: args.savePath,
    clientDir: args.clientDir,
    roomCode: args.roomCode,
    seed: args.seed,
    sizeChunks: args.sizeChunks,
    walkableClouds: args.walkableClouds,
    nightMode: args.nightMode,
    autoRecover: args.autoRecover,
    discardAutosave: args.discardAutosave,
  });

  console.log('\n=== Spinnenland LAN-Host bereit ===');
  console.log(`Raum-Code: ${host.roomCode}`);
  console.log(`Seed:      ${host.sim.seed}`);
  console.log(`Groesse:   ${host.sim.worldChunksX}x${host.sim.worldChunksZ} Chunks (${host.sim.worldWidthX}x${host.sim.worldWidthZ})`);
  console.log(`Wolken:    ${host.sim.walkableClouds ? 'begehbar' : 'aus'}`);
  console.log(`Nachtmodus:${host.sim.nightMode ? ' an' : ' aus'}`);
  console.log(`Link:      ${host.joinUrl}`);
  if (host.allJoinUrls.length > 1) {
    console.log(`Weitere:   ${host.allJoinUrls.filter((u) => u !== host.joinUrl).join(', ')}`);
  }
  console.log(`Lokal:     http://localhost:${host.port}/?room=${host.roomCode}`);
  console.log(`Save:      ${host.saveManager.mainSavePath}`);
  console.log('Hinweis Handy/WLAN: Port ' + host.port + ' in der Firewall fuer privates Netzwerk freigeben');
  console.log('und beide Geraete im selben WLAN (ohne Gast-Isolation). Alternativ: --host-ip <IP>');
  console.log('\nQR-Code fuer Handy/Tablet:');
  console.log(host.qrTerminal);
  console.log('Beenden mit Strg+C (schreibt finalen Snapshot und raeumt Temp-Datei auf).\n');

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log('\nSpeichere Welt und beende LAN-Host...');
    await host.close();
    console.log('Fertig.');
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((err) => {
  console.error('Fehler beim Starten des LAN-Hosts:', err);
  process.exit(1);
});
