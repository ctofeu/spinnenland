interface WakeLockSentinelLike {
  released?: boolean;
  release(): Promise<void>;
  addEventListener?(type: 'release', listener: () => void): void;
}

/**
 * Keeps mobile/tablet screens awake via the Screen Wake Lock API during Demo Mode
 * and while hosting a WebRTC P2P room. Fails silently when unsupported or refused.
 */
export class ScreenWakeLockManager {
  private desired = false;
  private sentinel: WakeLockSentinelLike | null = null;
  private requesting = false;

  private handleVisibilityChange = (): void => {
    if (document.visibilityState === 'visible' && this.desired && !this.sentinel) {
      void this.acquire();
    }
  };

  private handlePointerDown = (): void => {
    if (this.desired && !this.sentinel) {
      void this.acquire();
    }
  };

  constructor() {
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this.handlePointerDown, { passive: true });
    }
  }

  setDesired(active: boolean): void {
    this.desired = active;
    if (active) {
      void this.acquire();
    } else {
      void this.release();
    }
  }

  private async acquire(): Promise<void> {
    if (!this.desired || this.sentinel || this.requesting) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    const wl = (
      navigator as unknown as {
        wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinelLike> };
      }
    )?.wakeLock;
    if (!wl || typeof wl.request !== 'function') return;

    this.requesting = true;
    try {
      const sentinel = await wl.request('screen');
      if (!this.desired) {
        try {
          await sentinel.release();
        } catch {
          // Ignore silent release error
        }
        return;
      }
      this.sentinel = sentinel;
      sentinel.addEventListener?.('release', () => {
        if (this.sentinel === sentinel) {
          this.sentinel = null;
        }
      });
    } catch {
      // Unsupported browser, insecure context, or battery-saver refusal -> fail silently
    } finally {
      this.requesting = false;
    }
  }

  private async release(): Promise<void> {
    const s = this.sentinel;
    this.sentinel = null;
    if (!s) return;
    try {
      await s.release();
    } catch {
      // Ignore silent release error
    }
  }

  dispose(): void {
    this.desired = false;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this.handlePointerDown);
    }
    void this.release();
  }
}
