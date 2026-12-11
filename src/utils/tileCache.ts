import { cacheGet, cacheHasMany, cachePut } from './persistentCache';
import { basemapFallbackUrl, basemapTileUrl, demTileUrl } from './remoteTiles';

export function demTileKey(z: number, x: number, y: number): string {
  return `terrarium:${z}:${x}:${y}`;
}

export function basemapTileKey(style: string, z: number, x: number, y: number): string {
  return `${style}:${z}:${x}:${y}`;
}

function isPng(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 64) return false;
  const b = new Uint8Array(buf, 0, 4);
  return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
}

async function fetchBytesWithRetry(
  url: string,
  retries: number,
  validate: (buf: ArrayBuffer, res: Response) => boolean
): Promise<{ buffer: ArrayBuffer; contentType: string } | null> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
      if (res.ok) {
        const buffer = await res.arrayBuffer();
        if (validate(buffer, res)) {
          return { buffer, contentType: res.headers.get('content-type') ?? '' };
        }
        return null;
      }
      if (attempt < retries && (res.status >= 500 || res.status === 429)) {
        await new Promise((r) => setTimeout(r, 260 * (attempt + 1)));
        continue;
      }
      return null;
    } catch {
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 260 * (attempt + 1)));
        continue;
      }
      return null;
    }
  }
  return null;
}

/** Simple counting semaphore so we never flood a tile server. */
class Limiter {
  private active = 0;
  private queue: Array<() => void> = [];
  constructor(private readonly max: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    this.active++;
    try {
      return await task();
    } finally {
      this.active--;
      this.queue.shift()?.();
    }
  }
}

const basemapLimiter = new Limiter(6);

// ---------------------------------------------------------------------------
// DEM tiles
// ---------------------------------------------------------------------------

export interface DemTileBytes {
  buffer: ArrayBuffer;
  fromCache: boolean;
}

const demInFlight = new Map<string, Promise<DemTileBytes | null>>();

/** Returns raw Terrarium PNG bytes, from IndexedDB when available, else from the network. */
export function getDemTileBytes(z: number, x: number, y: number): Promise<DemTileBytes | null> {
  const key = demTileKey(z, x, y);
  const existing = demInFlight.get(key);
  if (existing) return existing;

  const promise = (async (): Promise<DemTileBytes | null> => {
    const hit = await cacheGet('dem', key);
    if (hit && isPng(hit.data)) {
      return { buffer: hit.data, fromCache: true };
    }
    const fetched = await fetchBytesWithRetry(demTileUrl(z, x, y), 3, (buf) => isPng(buf));
    if (!fetched) return null;
    // Do not block the caller on the write.
    void cachePut('dem', key, fetched.buffer.slice(0));
    return { buffer: fetched.buffer, fromCache: false };
  })().finally(() => {
    demInFlight.delete(key);
  });

  demInFlight.set(key, promise);
  return promise;
}

export async function countCachedDemTiles(
  tiles: Array<{ z: number; x: number; y: number }>
): Promise<number> {
  const keys = tiles.map((t) => demTileKey(t.z, t.x, t.y));
  const found = await cacheHasMany('dem', keys);
  return found.size;
}

// ---------------------------------------------------------------------------
// Basemap tiles
// ---------------------------------------------------------------------------

const basemapInFlight = new Map<string, Promise<Blob | null>>();

/**
 * Returns a basemap tile as a Blob (from IndexedDB or the network).
 * `isCancelled` lets callers skip queued requests for tiles that scrolled out of view.
 */
export function getBasemapTileBlob(
  style: string,
  z: number,
  x: number,
  y: number,
  isCancelled?: () => boolean
): Promise<Blob | null> {
  const key = basemapTileKey(style, z, x, y);
  const existing = basemapInFlight.get(key);
  if (existing) return existing;

  const promise = (async (): Promise<Blob | null> => {
    const hit = await cacheGet('basemap', key);
    if (hit) {
      return new Blob([hit.data], { type: hit.meta || 'image/png' });
    }

    return basemapLimiter.run(async () => {
      if (isCancelled?.()) return null;
      const validate = (buf: ArrayBuffer, res: Response) =>
        buf.byteLength > 64 && (res.headers.get('content-type') ?? 'image/').startsWith('image/');

      let fetched = await fetchBytesWithRetry(basemapTileUrl(style, z, x, y), 1, validate);
      if (!fetched) {
        const fallback = basemapFallbackUrl(style, z, x, y);
        if (fallback) fetched = await fetchBytesWithRetry(fallback, 1, validate);
      }
      if (!fetched) return null;

      const type = fetched.contentType.split(';')[0] || 'image/png';
      void cachePut('basemap', key, fetched.buffer.slice(0), type);
      return new Blob([fetched.buffer], { type });
    });
  })().finally(() => {
    basemapInFlight.delete(key);
  });

  basemapInFlight.set(key, promise);
  return promise;
}
