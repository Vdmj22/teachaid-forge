import { IDB_CACHE_ROW_LIMIT } from "./bank-scale";
import type { Question } from "./types";

const DB_NAME = "examforge-cache-v1";
const STORE_NAME = "banks";
const DB_VERSION = 1;

export interface CachedBankRecord {
  key: string;
  schoolId: string;
  userId: string | null;
  syncedAt: string;
  serverCount: number;
  questions: Question[];
}

function cacheKey(schoolId: string, userId: string | null): string {
  return `${schoolId}:${userId ?? "anon"}`;
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || typeof window.indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "key" });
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

function stripDiagramBlobs(items: readonly Question[]): Question[] {
  return items.slice(0, IDB_CACHE_ROW_LIMIT).map((q) => {
    if (!q.diagramDataUrl) return q;
    const { diagramDataUrl: _drop, ...rest } = q;
    return { ...rest, hasDiagram: true };
  });
}

export async function readCachedBank(
  schoolId: string,
  userId: string | null,
): Promise<CachedBankRecord | null> {
  const db = await openDb();
  if (!db) return null;
  const key = cacheKey(schoolId, userId);
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        const val = req.result as CachedBankRecord | undefined;
        resolve(val && Array.isArray(val.questions) ? val : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    } finally {
      txCloseLater(db);
    }
  });
}

function txCloseLater(db: IDBDatabase) {
  setTimeout(() => {
    try {
      db.close();
    } catch {
      /* ignore */
    }
  }, 50);
}

export async function writeCachedBank(
  schoolId: string,
  userId: string | null,
  questions: readonly Question[],
  syncedAt: string,
  serverCount = questions.length,
): Promise<void> {
  if (questions.length > IDB_CACHE_ROW_LIMIT) return;
  const db = await openDb();
  if (!db) return;
  const record: CachedBankRecord = {
    key: cacheKey(schoolId, userId),
    schoolId,
    userId,
    syncedAt,
    serverCount,
    questions: stripDiagramBlobs(questions),
  };
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    } finally {
      txCloseLater(db);
    }
  });
}

export async function clearCachedBank(schoolId: string, userId: string | null): Promise<void> {
  const db = await openDb();
  if (!db) return;
  const key = cacheKey(schoolId, userId);
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    } finally {
      txCloseLater(db);
    }
  });
}
