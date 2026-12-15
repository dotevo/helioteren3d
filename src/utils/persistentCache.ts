/**
 * Small IndexedDB-backed cache with LRU eviction.
 *
 * Stores are independent and have their own size/age limits. Every operation
 * degrades gracefully: if IndexedDB is unavailable (private mode, blocked,
 * quota errors) reads return `null` and writes are silently ignored, so the
 * app keeps working without persistence.
 */

const DB_NAME = 'helioteren-cache';
const DB_VERSION = 2;

export type CacheStoreName = 'dem' | 'basemap' | 'computed' | 'weather';

interface StoreLimits {
  /** Evict least-recently-used entries once the total payload exceeds this. */
  maxBytes: number;
  /** Entries older than this are treated as missing. */
  maxAgeMs: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

const STORE_LIMITS: Record<CacheStoreName, StoreLimits> = {
  dem: { maxBytes: 200 * 1024 * 1024, maxAgeMs: 365 * DAY_MS },
  basemap: { maxBytes: 150 * 1024 * 1024, maxAgeMs: 14 * DAY_MS },
  computed: { maxBytes: 40 * 1024 * 1024, maxAgeMs: 365 * DAY_MS },
  // Past-year weather never changes, so keep it for years; LRU still bounds the size.
  weather: { maxBytes: 80 * 1024 * 1024, maxAgeMs: 3650 * DAY_MS },
};

interface CacheRecord {
  key: string;
  data: ArrayBuffer;
  size: number;
  storedAt: number;
  lastAccess: number;
  /** Optional small metadata (e.g. MIME type). */
  meta?: string;
}

export interface CacheHit {
  data: ArrayBuffer;
  meta?: string;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const name of Object.keys(STORE_LIMITS)) {
          if (!db.objectStoreNames.contains(name)) {
            const store = db.createObjectStore(name, { keyPath: 'key' });
            store.createIndex('lastAccess', 'lastAccess');
          }
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => db.close();
        resolve(db);
      };
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// Approximate per-store byte totals, lazily computed once per session.
const totals = new Map<CacheStoreName, number>();
const totalsLoading = new Map<CacheStoreName, Promise<number>>();

async function loadTotal(db: IDBDatabase, store: CacheStoreName): Promise<number> {
  const known = totals.get(store);
  if (known !== undefined) return known;
  let pending = totalsLoading.get(store);
  if (!pending) {
    pending = new Promise<number>((resolve) => {
      let sum = 0;
      try {
        const tx = db.transaction(store, 'readonly');
        const cursorReq = tx.objectStore(store).openCursor();
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (cursor) {
            sum += (cursor.value as CacheRecord).size ?? 0;
            cursor.continue();
          } else {
            totals.set(store, sum);
            resolve(sum);
          }
        };
        cursorReq.onerror = () => resolve(0);
      } catch {
        resolve(0);
      }
    });
    totalsLoading.set(store, pending);
  }
  return pending;
}

async function evictIfNeeded(db: IDBDatabase, store: CacheStoreName): Promise<void> {
  const limit = STORE_LIMITS[store].maxBytes;
  let total = await loadTotal(db, store);
  if (total <= limit) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(store, 'readwrite');
      const os = tx.objectStore(store);
      const cursorReq = os.index('lastAccess').openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        // Evict down to 85% of the limit so we do not evict on every write.
        if (cursor && total > limit * 0.85) {
          const rec = cursor.value as CacheRecord;
          total -= rec.size ?? 0;
          cursor.delete();
          cursor.continue();
        }
      };
      tx.oncomplete = () => {
        totals.set(store, Math.max(0, total));
        resolve();
      };
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function cacheGet(store: CacheStoreName, key: string): Promise<CacheHit | null> {
  try {
    const db = await openDb();
    if (!db) return null;
    const tx = db.transaction(store, 'readwrite');
    const os = tx.objectStore(store);
    const rec = (await reqToPromise(os.get(key))) as CacheRecord | undefined;
    if (!rec || !(rec.data instanceof ArrayBuffer)) return null;

    const now = Date.now();
    if (now - rec.storedAt > STORE_LIMITS[store].maxAgeMs) {
      os.delete(key);
      totals.set(store, Math.max(0, (totals.get(store) ?? rec.size) - rec.size));
      return null;
    }
    // Touch for LRU ordering (best effort).
    os.put({ ...rec, lastAccess: now });
    return { data: rec.data, meta: rec.meta };
  } catch {
    return null;
  }
}

/** Returns the subset of keys that exist (and are not expired) without reading payloads. */
export async function cacheHasMany(store: CacheStoreName, keys: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  try {
    const db = await openDb();
    if (!db || keys.length === 0) return found;
    const tx = db.transaction(store, 'readonly');
    const os = tx.objectStore(store);
    const maxAge = STORE_LIMITS[store].maxAgeMs;
    const now = Date.now();
    await Promise.all(
      keys.map(
        (key) =>
          new Promise<void>((resolve) => {
            const req = os.get(key);
            req.onsuccess = () => {
              const rec = req.result as CacheRecord | undefined;
              if (rec && now - rec.storedAt <= maxAge) found.add(key);
              resolve();
            };
            req.onerror = () => resolve();
          })
      )
    );
  } catch {
    // ignore
  }
  return found;
}

export async function cachePut(
  store: CacheStoreName,
  key: string,
  data: ArrayBuffer,
  meta?: string
): Promise<void> {
  try {
    const db = await openDb();
    if (!db) return;
    const limit = STORE_LIMITS[store].maxBytes;
    if (data.byteLength > limit * 0.25) return; // never cache absurdly large single entries

    const tx = db.transaction(store, 'readwrite');
    const os = tx.objectStore(store);
    const prev = (await reqToPromise(os.get(key))) as CacheRecord | undefined;
    const now = Date.now();
    const rec: CacheRecord = {
      key,
      data,
      size: data.byteLength,
      storedAt: now,
      lastAccess: now,
      meta,
    };
    os.put(rec);
    await txDone(tx);

    const known = await loadTotal(db, store);
    totals.set(store, Math.max(0, known + rec.size - (prev?.size ?? 0)));
    await evictIfNeeded(db, store);
  } catch {
    // Quota exceeded or storage disabled: keep working without persistence.
  }
}

export async function cacheClear(stores: CacheStoreName[] = ['dem', 'basemap', 'computed']): Promise<void> {
  try {
    const db = await openDb();
    if (!db) return;
    for (const store of stores) {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).clear();
      await txDone(tx);
      totals.set(store, 0);
    }
  } catch {
    // ignore
  }
}

export async function cacheUsageBytes(): Promise<Record<CacheStoreName, number>> {
  const out: Record<CacheStoreName, number> = { dem: 0, basemap: 0, computed: 0, weather: 0 };
  try {
    const db = await openDb();
    if (!db) return out;
    for (const store of Object.keys(out) as CacheStoreName[]) {
      out[store] = await loadTotal(db, store);
    }
  } catch {
    // ignore
  }
  return out;
}

/** Lists the keys of non-expired records of a store (no payloads are read). */
export async function cacheListKeys(store: CacheStoreName): Promise<string[]> {
  try {
    const db = await openDb();
    if (!db) return [];
    const tx = db.transaction(store, 'readonly');
    const keys = (await reqToPromise(tx.objectStore(store).getAllKeys())) as IDBValidKey[];
    return keys.filter((k): k is string => typeof k === 'string');
  } catch {
    return [];
  }
}
