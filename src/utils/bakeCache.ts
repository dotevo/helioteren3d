import { cacheGet, cachePut } from './persistentCache';

/**
 * Bump when the bake shaders or their packing change, so stale results are ignored.
 */
const BAKE_VERSION = 1;

export interface BakedPixels {
  size: number;
  pixels: Uint8Array;
}

// ---------------------------------------------------------------------------
// Daily bakes: single GPU pass, so a small in-memory LRU is enough.
// ---------------------------------------------------------------------------

const DAILY_MEMO_MAX = 24;
const dailyMemo = new Map<string, BakedPixels>();

export function getDailyBake(terrainId: string, dayOfYear: number): BakedPixels | null {
  const key = `${terrainId}|${dayOfYear}`;
  const hit = dailyMemo.get(key);
  if (!hit) return null;
  dailyMemo.delete(key);
  dailyMemo.set(key, hit);
  return hit;
}

export function putDailyBake(terrainId: string, dayOfYear: number, baked: BakedPixels): void {
  const key = `${terrainId}|${dayOfYear}`;
  dailyMemo.delete(key);
  dailyMemo.set(key, baked);
  while (dailyMemo.size > DAILY_MEMO_MAX) {
    const oldest = dailyMemo.keys().next().value;
    if (oldest === undefined) break;
    dailyMemo.delete(oldest);
  }
}

// ---------------------------------------------------------------------------
// Annual bake: 12 GPU passes (slow on old hardware), persisted in IndexedDB.
// One entry is ~256 KB per terrain.
// ---------------------------------------------------------------------------

const annualKey = (terrainId: string) => `annual:v${BAKE_VERSION}:${terrainId}`;

export async function loadAnnualBake(terrainId: string): Promise<BakedPixels | null> {
  const hit = await cacheGet('computed', annualKey(terrainId));
  if (!hit) return null;
  const size = Math.round(Math.sqrt(hit.data.byteLength / 4));
  if (size * size * 4 !== hit.data.byteLength) return null;
  return { size, pixels: new Uint8Array(hit.data) };
}

export async function saveAnnualBake(terrainId: string, baked: BakedPixels): Promise<void> {
  const copy = baked.pixels.slice().buffer;
  await cachePut('computed', annualKey(terrainId), copy);
}
