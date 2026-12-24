import type { FullMatchScorecard } from './types';

const DB_NAME = 'krikbuzz_offline_db';
const DB_VERSION = 1;
const STORE_NAME = 'scorecards';

export interface CachedScorecardEntry {
  matchId: string;
  scorecard: FullMatchScorecard;
  lastSyncedAt: string;
}

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'matchId' });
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

export async function saveCachedScorecard(
  matchId: string,
  scorecard: FullMatchScorecard,
): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;

  const entry: CachedScorecardEntry = {
    matchId,
    scorecard,
    lastSyncedAt: new Date().toISOString(),
  };

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(entry);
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

export async function loadCachedScorecard(matchId: string): Promise<CachedScorecardEntry | null> {
  const db = await openOfflineDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(matchId);
      req.onsuccess = () => {
        const value = req.result as CachedScorecardEntry | undefined;
        db.close();
        resolve(value ?? null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function listCachedScorecards(): Promise<CachedScorecardEntry[]> {
  const db = await openOfflineDb();
  if (!db) return [];

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const values = (req.result as CachedScorecardEntry[] | undefined) ?? [];
        db.close();
        resolve(values);
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    } catch {
      db.close();
      resolve([]);
    }
  });
}
