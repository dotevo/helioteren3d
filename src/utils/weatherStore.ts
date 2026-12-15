import { useSyncExternalStore } from 'react';
import {
  loadWeather,
  prepareWeather,
  storeImportedWeather,
  weatherCacheKey,
  weatherCell,
  weatherFromJsonText,
  type PreparedWeather,
  type WeatherCell,
  type WeatherModel,
} from './weatherData';

export type WeatherStatus = 'loading' | 'ready' | 'error';

export interface WeatherEntry {
  status: WeatherStatus;
  cell: WeatherCell;
  year: number;
  model: WeatherModel;
  prepared?: PreparedWeather;
  error?: string;
  /** true when the data came from the browser cache (no network request was made). */
  fromCache?: boolean;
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

/** Starts loading the cell containing the point (idempotent). `retry` re-runs a failed load. */
export function requestWeather(
  lat: number,
  lon: number,
  year: number,
  model: WeatherModel,
  retry = false
): WeatherEntry {
  const key = entryKey(lat, lon, year, model);
  const existing = entries.get(key);
  if (existing && !(retry && existing.status === 'error')) return existing;
  const cell = weatherCell(lat, lon);
  const entry: WeatherEntry = { status: 'loading', cell, year, model };
  entries.set(key, entry);
  bump();
  loadWeather(lat, lon, year, model).then(
    (res) => {
      entries.set(key, {
        status: 'ready',
        cell,
        year,
        model,
        prepared: prepareWeather(res.data),
        fromCache: res.fromCache,
      });
      bump();
    },
    (err: unknown) => {
      entries.set(key, {
        status: 'error',
        cell,
        year,
        model,
        error: err instanceof Error ? err.message : String(err),
      });
      bump();
    }
  );
  return entry;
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
  bump();
  return entry;
}

export function forgetWeatherEntries(): void {
  entries.clear();
  bump();
}
