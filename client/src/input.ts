import {
  FALLBACK_BLOCKED_THRESHOLD,
  FALLBACK_INACTIVITY_MS,
  FALLBACK_WINDOW_MS,
} from '@shared/constants';
import type { ControlMode } from '@shared/types';

/**
 * Tracks blocked/failed inputs and inactivity in Multi-Button mode.
 * When repeated friction is detected, recommends automatic fallback
 * to the kid-friendly 1-Button mode (SPECS.md §3).
 */
export class AutoFallbackDetector {
  private blockedTimestamps: number[] = [];
  private lastFailedAtMs: number | null = null;
  private lastSuccessAtMs: number;

  constructor(nowMs = Date.now()) {
    this.lastSuccessAtMs = nowMs;
  }

  recordSuccess(nowMs = Date.now()): void {
    this.lastSuccessAtMs = nowMs;
    this.lastFailedAtMs = null;
  }

  recordBlocked(mode: ControlMode, nowMs = Date.now()): boolean {
    if (mode !== 'multi-button') return false;
    this.lastFailedAtMs = nowMs;
    this.blockedTimestamps.push(nowMs);
    const cutoff = nowMs - FALLBACK_WINDOW_MS;
    this.blockedTimestamps = this.blockedTimestamps.filter((t) => t >= cutoff);
    if (this.blockedTimestamps.length >= FALLBACK_BLOCKED_THRESHOLD) {
      this.reset(nowMs);
      return true;
    }
    return false;
  }

  checkInactivity(mode: ControlMode, nowMs = Date.now()): boolean {
    if (mode !== 'multi-button') return false;
    if (this.lastFailedAtMs !== null && nowMs - this.lastSuccessAtMs >= FALLBACK_INACTIVITY_MS) {
      this.reset(nowMs);
      return true;
    }
    return false;
  }

  reset(nowMs = Date.now()): void {
    this.blockedTimestamps = [];
    this.lastFailedAtMs = null;
    this.lastSuccessAtMs = nowMs;
  }
}
