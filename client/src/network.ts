import { clampWorldChunks, randomWorldSeed } from '@shared/constants';
import { loadLocalWorldSave } from './localSaveStore';
import { LanGameAdapter } from './net/lanAdapter';
import { LocalGameAdapter } from './net/localAdapter';
import { P2pClientAdapter } from './net/p2pClientAdapter';
import type { GameAdapter } from './net/types';

export type { DirtyChunkSignal, GameAdapter, SessionInfo, SessionMode } from './net/types';
export { LocalGameAdapter, LanGameAdapter, P2pClientAdapter };

export async function createGameAdapter(): Promise<GameAdapter> {
  // 1. Direct WebRTC P2P join link (?p2p=XXXX) skips LAN probe immediately
  const rawP2p = new URLSearchParams(window.location.search).get('p2p');
  if (rawP2p) {
    const code = rawP2p.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);
    if (code.length > 0) {
      return new P2pClientAdapter(code);
    }
  }

  // 2. Probe local LAN host API (same-origin avoids mixed content; skip slow wait on GitHub Pages)
  const isGitHubPages = window.location.hostname.endsWith('.github.io');
  if (!isGitHubPages) {
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 3000);
      const res = await fetch('/api/session', { signal: controller.signal });
      clearTimeout(timeout);
      if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
        const data = await res.json();
        if (data && data.mode === 'lan') {
          return new LanGameAdapter({
            mode: 'lan',
            roomCode: data.roomCode ?? '',
            joinUrl: data.joinUrl ?? window.location.href,
            qrSvg: data.qrSvg ?? '',
            frozenCount: data.frozenCount ?? 0,
            isHostAdmin: Boolean(data.isHostAdmin),
          });
        }
      }
    } catch {
      // No LAN host detected -> start local singleplayer (hostable via QR button)
    }
  }

  // No LAN host detected (e.g. GitHub Pages) -> parse ?seed=, ?size=, ?clouds=, ?night=
  const params = new URLSearchParams(window.location.search);
  const rawSeed = params.get('seed');
  const rawSize = params.get('size');
  const rawClouds = params.get('clouds');
  const rawNight = params.get('night');
  const hasExplicitWorldParams =
    rawSeed !== null || rawSize !== null || rawClouds !== null || rawNight !== null;

  const parsedSeed = rawSeed !== null ? Number.parseInt(rawSeed, 10) : NaN;
  const seed = Number.isFinite(parsedSeed) ? parsedSeed : randomWorldSeed();
  const parsedSize = rawSize !== null ? Number.parseInt(rawSize, 10) : NaN;
  const sizeChunks = Number.isFinite(parsedSize) ? clampWorldChunks(parsedSize) : undefined;
  const walkableClouds =
    rawClouds !== null ? rawClouds !== '0' && rawClouds.toLowerCase() !== 'false' : true;
  const nightMode =
    rawNight !== null ? rawNight !== '0' && rawNight.toLowerCase() !== 'false' : true;

  const saved = hasExplicitWorldParams ? null : await loadLocalWorldSave();
  return new LocalGameAdapter(seed, { sizeChunks, walkableClouds, nightMode }, saved);
}
