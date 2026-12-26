import fs from 'node:fs';
import path from 'node:path';
import { validateSaveFile } from '@shared/saveFormat';
import type { SpinnenlandSaveFile } from '@shared/types';

export interface RecoveryStatus {
  available: boolean;
  autosavePath: string;
  mainSavePath: string;
  autosaveTime?: string;
  mainSaveTime?: string;
}

export class SaveManager {
  readonly mainSavePath: string;
  readonly autosavePath: string;
  private timer: NodeJS.Timeout | null = null;

  constructor(mainSavePath: string) {
    this.mainSavePath = path.resolve(mainSavePath);
    this.autosavePath = `${this.mainSavePath}.tmp`;
  }

  private ensureDir(): void {
    fs.mkdirSync(path.dirname(this.mainSavePath), { recursive: true });
  }

  detectAutosaveRecovery(): RecoveryStatus {
    const status: RecoveryStatus = {
      available: false,
      autosavePath: this.autosavePath,
      mainSavePath: this.mainSavePath,
    };

    if (!fs.existsSync(this.autosavePath)) {
      return status;
    }

    let autosaveMtime = 0;
    try {
      const raw = fs.readFileSync(this.autosavePath, 'utf-8');
      const parsed: unknown = JSON.parse(raw);
      validateSaveFile(parsed);
      const stat = fs.statSync(this.autosavePath);
      autosaveMtime = stat.mtimeMs;
      status.autosaveTime = stat.mtime.toISOString();
    } catch {
      // Corrupt temp file cannot be recovered
      return status;
    }

    if (!fs.existsSync(this.mainSavePath)) {
      status.available = true;
      return status;
    }

    try {
      const mainStat = fs.statSync(this.mainSavePath);
      status.mainSaveTime = mainStat.mtime.toISOString();
      if (autosaveMtime >= mainStat.mtimeMs) {
        status.available = true;
      }
    } catch {
      status.available = true;
    }

    return status;
  }

  readMainSave(): SpinnenlandSaveFile | null {
    if (!fs.existsSync(this.mainSavePath)) return null;
    const raw = fs.readFileSync(this.mainSavePath, 'utf-8');
    const parsed: unknown = JSON.parse(raw);
    validateSaveFile(parsed);
    return parsed;
  }

  readAutosave(): SpinnenlandSaveFile | null {
    if (!fs.existsSync(this.autosavePath)) return null;
    const raw = fs.readFileSync(this.autosavePath, 'utf-8');
    const parsed: unknown = JSON.parse(raw);
    validateSaveFile(parsed);
    return parsed;
  }

  writeAutosave(save: SpinnenlandSaveFile): void {
    this.ensureDir();
    fs.writeFileSync(this.autosavePath, JSON.stringify(save), 'utf-8');
  }

  writeFinalAndCleanup(save: SpinnenlandSaveFile): void {
    this.ensureDir();
    const json = JSON.stringify(save);
    fs.writeFileSync(this.mainSavePath, json, 'utf-8');
    this.discardAutosave();
  }

  discardAutosave(): void {
    try {
      if (fs.existsSync(this.autosavePath)) {
        fs.unlinkSync(this.autosavePath);
      }
    } catch {
      // Ignore cleanup error on non-existent file
    }
  }

  startPeriodicAutosave(getSave: () => SpinnenlandSaveFile, intervalMs: number): void {
    this.stopPeriodicAutosave();
    this.timer = setInterval(() => {
      try {
        this.writeAutosave(getSave());
      } catch (err) {
        console.error('[SaveManager] Autosave failed:', err);
      }
    }, intervalMs);
    this.timer.unref?.();
  }

  stopPeriodicAutosave(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
