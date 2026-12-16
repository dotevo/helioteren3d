/**
 * Hourly weather for a whole calendar year (Open-Meteo Historical Weather API), cached in IndexedDB.
 *
 * Users can click any point, so exact-coordinate caching would almost never hit. Instead the globe is
 * cut into cells of roughly WEATHER_CELL_KM x WEATHER_CELL_KM; every point in a cell shares one request
 * (made at the cell centre) and one cached record. Past years never change, so a cached year is kept
 * until the LRU evicts it. Concurrent requests for the same cell are merged, and network calls are
 * serialised with a small gap to stay far below the API's rate limits.
 */

import { cacheGet, cachePut, cacheClear, cacheListKeys, cacheUsageBytes } from './persistentCache';
import { getSolarPositionUtc } from './solarMath';

export const WEATHER_SCHEMA = 'helioteren.weather/1';
/** Cell edge length. Note: the underlying reanalysis grid is coarser (ERA5 ~25 km, IFS ~9 km). */
/** Cache cell size: about 0.1 deg (the source grids are 9-25 km, so smaller cells only duplicate data). */
export const WEATHER_CELL_KM = 11;
const KM_PER_DEG = 111.32;
const HOURLY_VARS =
  'shortwave_radiation,direct_normal_irradiance,diffuse_radiation,temperature_2m,wind_speed_10m,cloud_cover';
const MIN_REQUEST_GAP_MS = 400;
const FETCH_TIMEOUT_MS = 45_000;
const MAX_HOURS = 8800;

export type WeatherModel = '' | 'era5' | 'ecmwf_ifs';

export interface WeatherCell {
  iy: number;
  ix: number;
  /** Cell centre, rounded to 4 decimals (the coordinates actually requested). */
  lat: number;
  lon: number;
  key: string;
}

export interface WeatherYear {
  schema: typeof WEATHER_SCHEMA;
  source: string;
  model: WeatherModel;
  year: number;
  /** Cell centre that was requested. */
  lat: number;
  lon: number;
  gridLat: number;
  gridLon: number;
  elevation: number | null;
  timezone: string;
  utcOffsetSeconds: number;
  /** Local wall-clock timestamps "YYYY-MM-DDTHH:00" (the hour ENDING at that time for radiation). */
  time: string[];
  ghi: Float32Array;
  dni: Float32Array;
  dhi: Float32Array;
  tAmb: Float32Array;
  wind: Float32Array;
  cloud: Float32Array;
  /** Set for a synthetic typical year: the real years its months were taken from. */
  typicalOf?: number[];
}

// ---------------------------------------------------------------------------------------------
// Cells
// ---------------------------------------------------------------------------------------------

export function weatherCell(lat: number, lon: number): WeatherCell {
  const dLat = WEATHER_CELL_KM / KM_PER_DEG;
  const iy = Math.floor((lat + 90) / dLat);
  const latC = -90 + (iy + 0.5) * dLat;
  const dLon = WEATHER_CELL_KM / (KM_PER_DEG * Math.max(0.05, Math.cos((latC * Math.PI) / 180)));
  const ix = Math.floor((lon + 180) / dLon);
  const lonC = -180 + (ix + 0.5) * dLon;
  return {
    iy,
    ix,
    lat: Math.round(Math.max(-90, Math.min(90, latC)) * 1e4) / 1e4,
    lon: Math.round(Math.max(-180, Math.min(180, lonC)) * 1e4) / 1e4,
    key: `${iy}:${ix}`,
  };
}

export function weatherCacheKey(cell: WeatherCell, year: number, model: WeatherModel): string {
  return `v2|${year}|${model || 'auto'}|${WEATHER_CELL_KM}km|${cell.key}`;
}

// ---------------------------------------------------------------------------------------------
// Parsing / validation
// ---------------------------------------------------------------------------------------------

function toF32(arr: unknown, n: number): Float32Array {
  const out = new Float32Array(n).fill(NaN);
  if (Array.isArray(arr)) {
    const m = Math.min(n, arr.length);
    for (let i = 0; i < m; i++) {
      const v = arr[i];
      out[i] = typeof v === 'number' && Number.isFinite(v) ? v : NaN;
    }
  }
  return out;
}

function finishYear(w: Omit<WeatherYear, 'schema'>): WeatherYear {
  const n = w.time.length;
  if (n < 24 || n > MAX_HOURS) throw new Error('Unexpected number of hourly records');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(w.time[0]) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(w.time[n - 1])) {
    throw new Error('Unexpected time format');
  }
  let any = false;
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(w.ghi[i])) {
      any = true;
      break;
    }
  }
  if (!any) throw new Error('No radiation values in the response (this model may not provide radiation for the period)');
  return { schema: WEATHER_SCHEMA, ...w };
}

/** Converts an Open-Meteo archive response. */
export function parseOpenMeteo(
  j: unknown,
  cell: { lat: number; lon: number },
  model: WeatherModel
): WeatherYear {
  const o = j as Record<string, unknown> | null;
  const h = o && (o.hourly as Record<string, unknown> | undefined);
  if (!h || !Array.isArray(h.time) || h.time.length === 0) {
    throw new Error('The response has no hourly data');
  }
  const time = (h.time as unknown[]).map((t) => String(t));
  const n = time.length;
  return finishYear({
    source: 'open-meteo-archive',
    model,
    year: parseInt(time[0].slice(0, 4), 10),
    lat: cell.lat,
    lon: cell.lon,
    gridLat: typeof o!.latitude === 'number' ? (o!.latitude as number) : cell.lat,
    gridLon: typeof o!.longitude === 'number' ? (o!.longitude as number) : cell.lon,
    elevation: typeof o!.elevation === 'number' ? (o!.elevation as number) : null,
    timezone: typeof o!.timezone === 'string' ? (o!.timezone as string) : '',
    utcOffsetSeconds: typeof o!.utc_offset_seconds === 'number' ? (o!.utc_offset_seconds as number) : 0,
    time,
    ghi: toF32(h.shortwave_radiation, n),
    dni: toF32(h.direct_normal_irradiance, n),
    dhi: toF32(h.diffuse_radiation, n),
    tAmb: toF32(h.temperature_2m, n),
    wind: toF32(h.wind_speed_10m, n),
    cloud: toF32(h.cloud_cover, n),
  });
}

// ---------------------------------------------------------------------------------------------
// JSON import / export (helioteren.weather/1)
// ---------------------------------------------------------------------------------------------

export function weatherToJson(w: WeatherYear): string {
  const arr = (a: Float32Array) => Array.from(a, (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : null));
  return JSON.stringify({
    schema: WEATHER_SCHEMA,
    source: w.source,
    model: w.model,
    year: w.year,
    lat: w.lat,
    lon: w.lon,
    gridLat: w.gridLat,
    gridLon: w.gridLon,
    elevation: w.elevation,
    timezone: w.timezone,
    utcOffsetSeconds: w.utcOffsetSeconds,
    units: {
      ghi: 'W/m2 (mean of the preceding hour)',
      dni: 'W/m2',
      dhi: 'W/m2',
      tAmb: 'C',
      wind: 'm/s at 10 m',
      cloud: '%',
    },
    time: w.time,
    ghi: arr(w.ghi),
    dni: arr(w.dni),
    dhi: arr(w.dhi),
    tAmb: arr(w.tAmb),
    wind: arr(w.wind),
    cloud: arr(w.cloud),
  });
}

export function weatherFromJsonText(text: string): WeatherYear {
  if (text.length > 12 * 1024 * 1024) throw new Error('File too large');
  const j = JSON.parse(text) as Record<string, unknown>;
  if (!j || typeof j !== 'object') throw new Error('Not a weather file');
  if (j.schema === WEATHER_SCHEMA) {
    if (!Array.isArray(j.time)) throw new Error('Missing time array');
    const time = (j.time as unknown[]).map((t) => String(t));
    const n = time.length;
    const lat = Number(j.lat);
    const lon = Number(j.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      throw new Error('Missing or invalid lat / lon');
    }
    const model = j.model === 'era5' || j.model === 'ecmwf_ifs' ? (j.model as WeatherModel) : '';
    return finishYear({
      source: typeof j.source === 'string' ? j.source.slice(0, 60) : 'file',
      model,
      year: parseInt(time[0].slice(0, 4), 10),
      lat,
      lon,
      gridLat: Number.isFinite(Number(j.gridLat)) ? Number(j.gridLat) : lat,
      gridLon: Number.isFinite(Number(j.gridLon)) ? Number(j.gridLon) : lon,
      elevation: Number.isFinite(Number(j.elevation)) && j.elevation !== null ? Number(j.elevation) : null,
      timezone: typeof j.timezone === 'string' ? j.timezone.slice(0, 64) : '',
      utcOffsetSeconds: Number.isFinite(Number(j.utcOffsetSeconds)) ? Number(j.utcOffsetSeconds) : 0,
      time,
      ghi: toF32(j.ghi, n),
      dni: toF32(j.dni, n),
      dhi: toF32(j.dhi, n),
      tAmb: toF32(j.tAmb, n),
      wind: toF32(j.wind, n),
      cloud: toF32(j.cloud, n),
    });
  }
  // raw Open-Meteo response pasted from the API
  const lat = Number(j.latitude);
  const lon = Number(j.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error('Not a weather file');
  return parseOpenMeteo(j, { lat, lon }, '');
}

// ---------------------------------------------------------------------------------------------
// Binary packing for IndexedDB
// ---------------------------------------------------------------------------------------------

function encodeWeather(w: WeatherYear): ArrayBuffer {
  const n = w.time.length;
  const header = JSON.stringify({
    schema: w.schema,
    source: w.source,
    model: w.model,
    year: w.year,
    lat: w.lat,
    lon: w.lon,
    gridLat: w.gridLat,
    gridLon: w.gridLon,
    elevation: w.elevation,
    timezone: w.timezone,
    utcOffsetSeconds: w.utcOffsetSeconds,
    n,
    time: w.time.join(','),
  });
  const hb = new TextEncoder().encode(header);
  const pad = (4 - ((4 + hb.length) % 4)) % 4;
  const bodyStart = 4 + hb.length + pad;
  const buf = new ArrayBuffer(bodyStart + 6 * n * 4);
  new DataView(buf).setUint32(0, hb.length, true);
  new Uint8Array(buf, 4, hb.length).set(hb);
  const cols = [w.ghi, w.dni, w.dhi, w.tAmb, w.wind, w.cloud];
  cols.forEach((c, k) => new Float32Array(buf, bodyStart + k * n * 4, n).set(c));
  return buf;
}

function decodeWeather(buf: ArrayBuffer): WeatherYear | null {
  try {
    const hl = new DataView(buf).getUint32(0, true);
    if (hl <= 0 || hl > 2_000_000) return null;
    const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))) as Record<string, unknown>;
    if (head.schema !== WEATHER_SCHEMA) return null;
    const n = Number(head.n);
    if (!Number.isInteger(n) || n < 24 || n > MAX_HOURS) return null;
    const pad = (4 - ((4 + hl) % 4)) % 4;
    const bodyStart = 4 + hl + pad;
    if (buf.byteLength < bodyStart + 6 * n * 4) return null;
    const col = (k: number) => new Float32Array(buf.slice(bodyStart + k * n * 4, bodyStart + (k + 1) * n * 4));
    const time = String(head.time).split(',');
    if (time.length !== n) return null;
    return {
      schema: WEATHER_SCHEMA,
      source: String(head.source ?? ''),
      model: (head.model as WeatherModel) ?? '',
      year: Number(head.year),
      lat: Number(head.lat),
      lon: Number(head.lon),
      gridLat: Number(head.gridLat),
      gridLon: Number(head.gridLon),
      elevation: head.elevation === null ? null : Number(head.elevation),
      timezone: String(head.timezone ?? ''),
      utcOffsetSeconds: Number(head.utcOffsetSeconds ?? 0),
      time,
      ghi: col(0),
      dni: col(1),
      dhi: col(2),
      tAmb: col(3),
      wind: col(4),
      cloud: col(5),
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------
// Network (serialised, with one retry) + cache lookup
// ---------------------------------------------------------------------------------------------

let netChain: Promise<unknown> = Promise.resolve();
let lastNetAt = 0;

function enqueueNetwork<T>(task: () => Promise<T>): Promise<T> {
  const run = netChain.then(async () => {
    const wait = lastNetAt + MIN_REQUEST_GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    try {
      return await task();
    } finally {
      lastNetAt = Date.now();
    }
  });
  netChain = run.catch(() => undefined);
  return run;
}

export function buildArchiveUrl(cell: { lat: number; lon: number }, year: number, model: WeatherModel): string {
  let u =
    'https://archive-api.open-meteo.com/v1/archive?latitude=' +
    cell.lat.toFixed(4) +
    '&longitude=' +
    cell.lon.toFixed(4) +
    '&start_date=' +
    year +
    '-01-01&end_date=' +
    year +
    '-12-31&hourly=' +
    HOURLY_VARS +
    '&timezone=auto';
  if (model) u += '&models=' + encodeURIComponent(model);
  return u;
}

async function fetchOnce(url: string): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    const txt = await r.text();
    let j: unknown = null;
    try {
      j = JSON.parse(txt);
    } catch {
      /* not JSON */
    }
    const rec = j as { error?: boolean; reason?: string } | null;
    if (!r.ok || (rec && rec.error)) {
      const err = new Error(rec?.reason ? rec.reason : `HTTP ${r.status}`) as Error & { status?: number };
      err.status = r.status;
      throw err;
    }
    if (!j) throw new Error('The response is not valid JSON');
    return j;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFromNetwork(cell: WeatherCell, year: number, model: WeatherModel): Promise<WeatherYear> {
  const url = buildArchiveUrl(cell, year, model);
  return enqueueNetwork(async () => {
    let j: unknown;
    try {
      j = await fetchOnce(url);
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status === 429 || (status !== undefined && status >= 500)) {
        await new Promise((r) => setTimeout(r, 2500));
        j = await fetchOnce(url);
      } else {
        throw e;
      }
    }
    return parseOpenMeteo(j, cell, model);
  });
}

export interface LoadedWeather {
  data: WeatherYear;
  cell: WeatherCell;
  fromCache: boolean;
}

const inflight = new Map<string, Promise<LoadedWeather>>();
const inflightNetwork = new Map<string, boolean>();

/** Thrown by cache-only loads when the cell has no data in the browser cache. */
export class WeatherNotCachedError extends Error {
  constructor() {
    super('not cached');
    this.name = 'WeatherNotCachedError';
  }
}

export interface CachedWeatherCell {
  iy: number;
  ix: number;
  year: number;
  model: WeatherModel;
  /** Cell outline in degrees. */
  lat0: number;
  lat1: number;
  lon0: number;
  lon1: number;
}

/** Outline of a cache cell in degrees (the cell is WEATHER_CELL_KM wide and high). */
export function weatherCellBounds(iy: number, ix: number): { lat0: number; lat1: number; lon0: number; lon1: number } {
  const dLat = WEATHER_CELL_KM / KM_PER_DEG;
  const lat0 = -90 + iy * dLat;
  const latC = lat0 + dLat / 2;
  const dLon = WEATHER_CELL_KM / (KM_PER_DEG * Math.max(0.05, Math.cos((latC * Math.PI) / 180)));
  const lon0 = -180 + ix * dLon;
  return { lat0, lat1: lat0 + dLat, lon0, lon1: lon0 + dLon };
}

/** Every cell that has data in the browser cache (all years and models). */
export async function listCachedWeatherCells(): Promise<CachedWeatherCell[]> {
  const keys = await cacheListKeys('weather');
  const out: CachedWeatherCell[] = [];
  for (const k of keys) {
    const m = /^v2\|(\d{4})\|([a-z0-9_]+)\|[0-9.]+km\|(-?\d+):(-?\d+)$/.exec(k);
    if (!m) continue;
    const iy = Number(m[3]);
    const ix = Number(m[4]);
    out.push({ iy, ix, year: Number(m[1]), model: (m[2] === 'auto' ? '' : m[2]) as WeatherModel, ...weatherCellBounds(iy, ix) });
  }
  return out;
}

/** Returns cached data for the cell if present, otherwise downloads (once) and caches it. */
export function loadWeather(
  lat: number,
  lon: number,
  year: number,
  model: WeatherModel,
  allowNetwork = true
): Promise<LoadedWeather> {
  const cell = weatherCell(lat, lon);
  const key = weatherCacheKey(cell, year, model);
  const pending = inflight.get(key);
  if (pending && allowNetwork === inflightNetwork.get(key)) return pending;
  inflightNetwork.set(key, allowNetwork);
  const p = (async (): Promise<LoadedWeather> => {
    const hit = await cacheGet('weather', key);
    if (hit) {
      const decoded = decodeWeather(hit.data);
      if (decoded) return { data: decoded, cell, fromCache: true };
    }
    if (!allowNetwork) throw new WeatherNotCachedError();
    const data = await fetchFromNetwork(cell, year, model);
    await cachePut('weather', key, encodeWeather(data));
    return { data, cell, fromCache: false };
  })();
  inflight.set(key, p);
  const clear = () => {
    if (inflight.get(key) === p) inflight.delete(key);
  };
  p.then(clear, clear);
  return p;
}

/** Stores an imported file under the cache key of the cell that contains its coordinates. */
export async function storeImportedWeather(w: WeatherYear): Promise<WeatherCell> {
  const cell = weatherCell(w.lat, w.lon);
  await cachePut('weather', weatherCacheKey(cell, w.year, w.model), encodeWeather(w));
  return cell;
}

export function clearWeatherCache(): Promise<void> {
  return cacheClear(['weather']);
}

export async function weatherCacheBytes(): Promise<number> {
  return (await cacheUsageBytes()).weather;
}

// ---------------------------------------------------------------------------------------------
// Prepared (derived) data: UTC times and sun geometry, computed once per loaded year
// ---------------------------------------------------------------------------------------------

export interface PreparedWeather {
  data: WeatherYear;
  n: number;
  /** Index of the local calendar day for every hour. */
  dayIndex: Int16Array;
  hourLocal: Uint8Array;
  month: Uint8Array;
  /** Local dates "YYYY-MM-DD", one per day present. */
  dates: string[];
  /** hour indices per day (start offset into the hourly arrays, plus count). */
  dayStart: Int32Array;
  dayCount: Int16Array;
  dateToDay: Map<string, number>;
  /** Sun position at the middle of the hour the radiation value refers to. */
  sunAlt: Float32Array;
  sunAz: Float32Array;
  sunE: Float32Array;
  sunN: Float32Array;
  sunU: Float32Array;
  /** Extraterrestrial normal irradiance [W/m2]. */
  i0n: Float32Array;
}

const formatterCache = new Map<string, Intl.DateTimeFormat | null>();

function tzOffsetMinutes(tz: string, utcMs: number): number | null {
  let f = formatterCache.get(tz);
  if (f === undefined) {
    try {
      f = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        hourCycle: 'h23',
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric',
      });
    } catch {
      f = null;
    }
    formatterCache.set(tz, f);
  }
  if (!f) return null;
  const parts = f.formatToParts(utcMs);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'));
  return (asUtc - Math.floor(utcMs / 1000) * 1000) / 60000;
}

const preparedCache = new WeakMap<WeatherYear, PreparedWeather>();

export function prepareWeather(w: WeatherYear): PreparedWeather {
  const hit = preparedCache.get(w);
  if (hit) return hit;
  const n = w.time.length;
  const dayIndex = new Int16Array(n);
  const hourLocal = new Uint8Array(n);
  const month = new Uint8Array(n);
  const dates: string[] = [];
  const dateToDay = new Map<string, number>();
  const starts: number[] = [];
  const counts: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = w.time[i];
    const date = t.slice(0, 10);
    let d = dateToDay.get(date);
    if (d === undefined) {
      d = dates.length;
      dateToDay.set(date, d);
      dates.push(date);
      starts.push(i);
      counts.push(0);
    }
    counts[d]++;
    dayIndex[i] = d;
    hourLocal[i] = parseInt(t.slice(11, 13), 10);
    month[i] = parseInt(t.slice(5, 7), 10) - 1;
  }

  // offset (minutes) of local time from UTC for every local day (handles daylight saving time)
  const dayOffsetMin = dates.map((date) => {
    const y = +date.slice(0, 4);
    const mo = +date.slice(5, 7) - 1;
    const dd = +date.slice(8, 10);
    const guess = Date.UTC(y, mo, dd, 12, 0) - w.utcOffsetSeconds * 1000;
    const off = w.timezone ? tzOffsetMinutes(w.timezone, guess) : null;
    return off === null ? w.utcOffsetSeconds / 60 : off;
  });

  const sunAlt = new Float32Array(n);
  const sunAz = new Float32Array(n);
  const sunE = new Float32Array(n);
  const sunN = new Float32Array(n);
  const sunU = new Float32Array(n);
  const i0n = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = w.time[i];
    const localMs = Date.UTC(+t.slice(0, 4), +t.slice(5, 7) - 1, +t.slice(8, 10), +t.slice(11, 13), +t.slice(14, 16));
    // radiation values are means of the PRECEDING hour -> evaluate the sun half an hour earlier
    const utcMid = localMs - dayOffsetMin[dayIndex[i]] * 60000 - 30 * 60000;
    const dt = new Date(utcMid);
    const y = dt.getUTCFullYear();
    const doy = Math.floor((utcMid - Date.UTC(y, 0, 1)) / 86400000) + 1;
    const hourUtc = dt.getUTCHours() + dt.getUTCMinutes() / 60;
    const pos = getSolarPositionUtc(w.lat, w.lon, doy, hourUtc);
    sunAlt[i] = pos.altitudeDeg;
    sunAz[i] = pos.azimuthDeg;
    sunE[i] = pos.sunDirENU[0];
    sunN[i] = pos.sunDirENU[1];
    sunU[i] = pos.sunDirENU[2];
    i0n[i] = 1361 * (1 + 0.033 * Math.cos((2 * Math.PI * doy) / 365));
  }

  const prepared: PreparedWeather = {
    data: w,
    n,
    dayIndex,
    hourLocal,
    month,
    dates,
    dayStart: Int32Array.from(starts),
    dayCount: Int16Array.from(counts),
    dateToDay,
    sunAlt,
    sunAz,
    sunE,
    sunN,
    sunU,
    i0n,
  };
  preparedCache.set(w, prepared);
  return prepared;
}

/** Date key of the app's calendar day-of-year (2025 calendar, no leap day) in the weather year. */
export function dateKeyForDayOfYear(year: number, dayOfYear: number): string {
  const d = new Date(Date.UTC(2025, 0, dayOfYear));
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

// ---------------------------------------------------------------------------------------------
// Typical year (real months from different years)
// ---------------------------------------------------------------------------------------------

/** Pseudo year number selecting the typical year in the settings. */
export const TYPICAL_YEAR = 0;
/** Calendar used to label a typical year (not a leap year). */
const TYPICAL_LABEL_YEAR = 2025;

/**
 * Typical year in the spirit of a TMY: for every calendar month the real month whose total GHI is
 * closest to the multi-year median of that month is used. Months are copied as they happened (hour by
 * hour), so the shape of real days - sunny mornings, cloudy afternoons - is preserved; nothing is
 * averaged into a smooth "mean day". Needs at least two years of the same cell and model.
 */
export function buildTypicalYear(years: WeatherYear[]): WeatherYear {
  if (years.length < 2) throw new Error('typical year needs at least two years');
  const monthSum = years.map((y) => {
    const a = new Array<number>(12).fill(0);
    for (let i = 0; i < y.time.length; i++) {
      const v = y.ghi[i];
      if (Number.isFinite(v)) a[parseInt(y.time[i].slice(5, 7), 10) - 1] += v;
    }
    return a;
  });
  const pick: number[] = [];
  for (let m = 0; m < 12; m++) {
    const vals = monthSum.map((a) => a[m]).sort((a, b) => a - b);
    const med = vals.length % 2 ? vals[(vals.length - 1) / 2] : (vals[vals.length / 2 - 1] + vals[vals.length / 2]) / 2;
    let best = 0;
    for (let k = 1; k < years.length; k++) {
      if (Math.abs(monthSum[k][m] - med) < Math.abs(monthSum[best][m] - med)) best = k;
    }
    pick.push(best);
  }
  const time: string[] = [];
  const cols: number[][] = [[], [], [], [], [], []];
  for (let m = 0; m < 12; m++) {
    const y = years[pick[m]];
    for (let i = 0; i < y.time.length; i++) {
      const t = y.time[i];
      if (parseInt(t.slice(5, 7), 10) - 1 !== m) continue;
      if (t.slice(5, 10) === '02-29') continue;
      time.push(`${TYPICAL_LABEL_YEAR}${t.slice(4)}`);
      cols[0].push(y.ghi[i]);
      cols[1].push(y.dni[i]);
      cols[2].push(y.dhi[i]);
      cols[3].push(y.tAmb[i]);
      cols[4].push(y.wind[i]);
      cols[5].push(y.cloud[i]);
    }
  }
  const base = years[0];
  return {
    ...base,
    year: TYPICAL_LABEL_YEAR,
    time,
    ghi: Float32Array.from(cols[0]),
    dni: Float32Array.from(cols[1]),
    dhi: Float32Array.from(cols[2]),
    tAmb: Float32Array.from(cols[3]),
    wind: Float32Array.from(cols[4]),
    cloud: Float32Array.from(cols[5]),
    typicalOf: [...new Set(pick.map((k) => years[k].year))].sort((a, b) => a - b),
  };
}

/** Every cached real year (all cells / models) as `helioteren.weather/1` JSON texts — used by project export. */
export async function exportCachedWeatherJson(): Promise<string[]> {
  const keys = await cacheListKeys('weather');
  const out: string[] = [];
  for (const k of keys) {
    if (!/^v2\|\d{4}\|/.test(k)) continue;
    const hit = await cacheGet('weather', k);
    if (!hit) continue;
    const decoded = decodeWeather(hit.data);
    if (decoded) out.push(weatherToJson(decoded));
  }
  return out;
}
