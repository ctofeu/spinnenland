import { validateSaveFile } from '@shared/saveFormat';
import type { SpinnenlandSaveFile } from '@shared/types';

const DB_NAME = 'spinnenland-local';
const DB_VERSION = 1;
const STORE_NAME = 'worlds';
const AUTOSAVE_KEY = 'autosave';
const SPLIT_RECOVERY_KEY = 'split-recovery-backup';

interface MinimalObjectStore {
  get(key: string): { result: unknown; onsuccess: (() => void) | null; onerror: (() => void) | null };
  put(value: unknown, key: string): unknown;
  delete(key: string): unknown;
}

interface MinimalTransaction {
  objectStore(name: string): MinimalObjectStore;
  oncomplete: (() => void) | null;
  onerror: (() => void) | null;
  onabort: (() => void) | null;
}

interface MinimalDatabase {
  objectStoreNames: { contains(name: string): boolean };
  createObjectStore(name: string): unknown;
  transaction(name: string, mode: 'readonly' | 'readwrite'): MinimalTransaction;
  close(): void;
}

interface MinimalIndexedDb {
  open(
    name: string,
    version: number
  ): {
    result: MinimalDatabase;
    onupgradeneeded: (() => void) | null;
    onsuccess: (() => void) | null;
    onerror: (() => void) | null;
    onblocked: (() => void) | null;
  };
}

function getIndexedDb(): MinimalIndexedDb | null {
  const g = globalThis as typeof globalThis & { indexedDB?: MinimalIndexedDb };
  return g.indexedDB ?? null;
}

function openDb(): Promise<MinimalDatabase | null> {
  const idb = getIndexedDb();
  if (!idb) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = idb.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Loads the last silently autosaved browser singleplayer world from IndexedDB.
 * Returns null if unavailable, empty, or invalid/corrupt.
 */
export async function loadLocalWorldSave(): Promise<SpinnenlandSaveFile | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(AUTOSAVE_KEY);
      req.onsuccess = () => {
        const value: unknown = req.result;
        try {
          if (value) {
            validateSaveFile(value);
            resolve(value);
            return;
          }
        } catch {
          // Ignore corrupt autosave
        }
        resolve(null);
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

/**
 * Persists the current browser singleplayer world silently to IndexedDB.
 * Fails silently in private browsing or restricted environments.
 */
export async function saveLocalWorldSave(save: SpinnenlandSaveFile): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(save, AUTOSAVE_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

/**
 * Persists a superseded split-brain world snapshot silently under a dedicated backup key
 * so losing branches never overwrite the main autosave and are never silently destroyed.
 */
export async function saveSplitRecoveryBackup(save: SpinnenlandSaveFile): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(save, SPLIT_RECOVERY_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function clearLocalWorldSave(): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(AUTOSAVE_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
