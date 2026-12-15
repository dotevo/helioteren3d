import { useSyncExternalStore } from 'react';
import {
  buildTypicalYear,
  listCachedWeatherCells,
  TYPICAL_YEAR,
  type WeatherYear,
  loadWeather,
  WeatherNotCachedError,
  type CachedWeatherCell,
  prepareWeather,
  storeImportedWeather,
  weatherCacheKey,
  weatherCell,
  weatherFromJsonText,
  type PreparedWeather,
  type WeatherCell,
  type WeatherModel,
} from './weatherData';

/** `missing`: not in the browser cache and not downloaded yet (nothing was requested from the network). */
export type WeatherStatus = 'loading' | 'ready' | 'error' | 'missing';

export interface WeatherEntry {
  status: WeatherStatus;
  cell: WeatherCell;
  year: number;
  model: WeatherModel;
  prepared?: PreparedWeather;
  error?: string;
  /** true when the data came from the browser cache (no network request was made). */
  fromCache?: boolean;
  /** Typical year only: number of real years found in the cache. */
  yearsAvailable?: number;
}

const entries = new Map<string, WeatherEntry>();
let version = 0;
const listeners = new Set<() => void>();

function bump(): void {
  version += 1;
  listeners.forEach((l) => l());
}

function entryKey(lat: number, lon: number, year: number, model: WeatherModel): string {
  return weatherCacheKey(weatherCell(lat, lon), year, model);
}

export function subscribeWeather(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Re-renders when any weather entry changes state. */
export function useWeatherVersion(): number {
  return useSyncExternalStore(subscribeWeather, () => version);
}

export function peekWeather(lat: number, lon: number, year: number, model: WeatherModel): WeatherEntry | undefined {
  return entries.get(entryKey(lat, lon, year, model));
}

/**
 * Looks the cell up in the browser cache (never touches the network unless `download` is true).
 * Without `download` a cell that is not cached ends up as status `missing`.
 * `download` also re-runs `missing` and `error` entries.
 */
export function requestWeather(
  lat: number,
  lon: number,
  year: number,
  model: WeatherModel,
  download = false
): WeatherEntry {
  if (year === TYPICAL_YEAR) return requestTypicalYear(lat, lon, model);
  const key = entryKey(lat, lon, year, model);
  const existing = entries.get(key);
  if (existing) {
    const rerun = download && (existing.status === 'missing' || existing.status === 'error');
    if (!rerun) return existing;
  }
  const cell = weatherCell(lat, lon);
  const entry: WeatherEntry = { status: 'loading', cell, year, model };
  entries.set(key, entry);
  bump();
  loadWeather(lat, lon, year, model, download).then(
    (res) => {
      entries.set(key, {
        status: 'ready',
        cell,
        year,
        model,
        prepared: prepareWeather(res.data),
        fromCache: res.fromCache,
      });
      dropTypicalEntries();
      bump();
      if (!res.fromCache) void refreshCachedCells();
    },
    (err: unknown) => {
      const missing = err instanceof WeatherNotCachedError;
      entries.set(key, {
        status: missing ? 'missing' : 'error',
        cell,
        year,
        model,
        error: missing ? undefined : err instanceof Error ? err.message : String(err),
      });
      bump();
    }
  );
  return entry;
}

function dropTypicalEntries(): void {
  for (const [k, e] of entries) if (e.year === TYPICAL_YEAR) entries.delete(k);
}

/** Typical year of a cell, built from the real years already in the browser cache (no network). */
function requestTypicalYear(lat: number, lon: number, model: WeatherModel): WeatherEntry {
  const key = entryKey(lat, lon, TYPICAL_YEAR, model);
  const existing = entries.get(key);
  if (existing) return existing;
  const cell = weatherCell(lat, lon);
  const entry: WeatherEntry = { status: 'loading', cell, year: TYPICAL_YEAR, model };
  entries.set(key, entry);
  bump();
  void (async () => {
    try {
      const years = (await listCachedWeatherCells())
        .filter((c) => c.iy === cell.iy && c.ix === cell.ix && c.model === model)
        .map((c) => c.year)
        .sort((a, b) => a - b);
      const loaded: WeatherYear[] = [];
      for (const y of years) loaded.push((await loadWeather(lat, lon, y, model, false)).data);
      if (loaded.length < 2) {
        entries.set(key, { status: 'missing', cell, year: TYPICAL_YEAR, model, yearsAvailable: loaded.length });
      } else {
        const data = buildTypicalYear(loaded);
        entries.set(key, {
          status: 'ready',
          cell,
          year: TYPICAL_YEAR,
          model,
          prepared: prepareWeather(data),
          fromCache: true,
          yearsAvailable: loaded.length,
        });
      }
    } catch (err) {
      entries.set(key, { status: 'error', cell, year: TYPICAL_YEAR, model, error: err instanceof Error ? err.message : String(err) });
    }
    bump();
  })();
  return entry;
}

// ---------------------------------------------------------------------------------------------
// Cells present in the browser cache (drawn on the map)
// ---------------------------------------------------------------------------------------------

let cachedCells: CachedWeatherCell[] = [];
const cellListeners = new Set<() => void>();
let cellsLoaded = false;

export async function refreshCachedCells(): Promise<void> {
  const next = await listCachedWeatherCells();
  const same =
    next.length === cachedCells.length &&
    next.every((c, i) => c.iy === cachedCells[i].iy && c.ix === cachedCells[i].ix && c.year === cachedCells[i].year && c.model === cachedCells[i].model);
  cellsLoaded = true;
  if (same) return;
  cachedCells = next;
  cellListeners.forEach((l) => l());
}

/** All cells with data in the browser cache (any year / model). Stable reference until it changes. */
export function useCachedWeatherCells(): CachedWeatherCell[] {
  return useSyncExternalStore(
    (l) => {
      cellListeners.add(l);
      if (!cellsLoaded) void refreshCachedCells();
      return () => cellListeners.delete(l);
    },
    () => cachedCells
  );
}

/** Imports a weather JSON file: stores it in the browser cache and makes it available immediately. */
export async function importWeatherText(text: string): Promise<WeatherEntry> {
  const data = weatherFromJsonText(text);
  const cell = await storeImportedWeather(data);
  const entry: WeatherEntry = {
    status: 'ready',
    cell,
    year: data.year,
    model: data.model,
    prepared: prepareWeather(data),
    fromCache: true,
  };
  entries.set(weatherCacheKey(cell, data.year, data.model), entry);
  dropTypicalEntries();
  bump();
  void refreshCachedCells();
  return entry;
}

export function forgetWeatherEntries(): void {
  entries.clear();
  bump();
  void refreshCachedCells();
}
