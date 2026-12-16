// Whole-project save / load (schema helioteren.project/1): UI + PV state, custom panel models and,
// optionally, every piece of downloaded data (terrain DEM, cached weather years).
// A project file is untrusted input: every field is validated / clamped before use.

import type {
  BasemapStyle,
  MercatorBounds,
  SolarPanelArray,
  TerrainDataset,
  TerrainResolutionOption,
} from '../types/solar';
import type { ViewportCameraState } from '../components/SolarTerrainViewport';
import type { PvDraftSettings } from '../components/MapControlsPanel';
import type { WeatherSettings } from './weatherSettings';
import type { WeatherModel } from './weatherData';
import { exportCachedWeatherJson } from './weatherData';
import { exportPanelModelText, importPanelModelText, listUserPanelModels } from './panelRegistry';
import { importWeatherText } from './weatherStore';

export const PROJECT_SCHEMA = 'helioteren.project/1';
const MAX_PROJECT_BYTES = 600 * 1024 * 1024;
const MAX_ARRAYS = 200;
const MAX_WEATHER_FILES = 120;
const MAX_DEM_SAMPLES = 16_000_000;

export interface ProjectState {
  locale: string;
  camera: ViewportCameraState;
  resolutionMeters: TerrainResolutionOption;
  calcArea: MercatorBounds | null;
  basemapStyle: BasemapStyle;
  viewMode3D: boolean;
  verticalExaggeration: number;
  dayOfYear: number;
  hour: number;
  overlayOpacity: number;
  selectedPoint: { mercX: number; mercY: number } | null;
  heightOffsetMeters: number;
  pvArrays: SolarPanelArray[];
  pvDraft: PvDraftSettings;
  weatherSettings: WeatherSettings;
  terrain: TerrainDataset | null;
}

export interface ProjectExportOptions {
  includeWeather: boolean;
  includeDem: boolean;
}

export interface ProjectExportResult {
  text: string;
  weatherFiles: number;
  hasDem: boolean;
}

// ---- base64 for Float32Array ----------------------------------------------------------------

function f32ToBase64(a: Float32Array): string {
  const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let out = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) {
    out += String.fromCharCode(...bytes.subarray(i, i + CH));
  }
  return btoa(out);
}

function base64ToF32(b64: string, expected: number): Float32Array {
  const bin = atob(b64);
  if (bin.length !== expected * 4) throw new Error('DEM size mismatch');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  // The file is little-endian float32; every supported browser is little-endian too.
  return new Float32Array(bytes.buffer);
}

// ---- export ----------------------------------------------------------------------------------

export async function exportProject(state: ProjectState, opts: ProjectExportOptions): Promise<ProjectExportResult> {
  const weather = opts.includeWeather ? await exportCachedWeatherJson() : [];
  const t = state.terrain;
  const dem =
    opts.includeDem && t
      ? {
          id: t.id,
          gridWidth: t.gridWidth,
          gridHeight: t.gridHeight,
          minElev: t.minElev,
          maxElev: t.maxElev,
          boundsMerc: t.boundsMerc,
          viewBoundsMerc: t.viewBoundsMerc,
          metersPerSample: t.metersPerSample,
          cellSizeMeters: t.cellSizeMeters,
          demZoom: t.demZoom,
          centerLat: t.centerLat,
          centerLon: t.centerLon,
          cosLat: t.cosLat,
          sampleCount: t.sampleCount,
          downloadedAt: t.downloadedAt,
          heightsF32LE: f32ToBase64(t.heights),
        }
      : null;
  const { terrain: _omit, ...rest } = state;
  void _omit;
  const doc = {
    schema: PROJECT_SCHEMA,
    savedAt: new Date().toISOString(),
    state: rest,
    panelModels: listUserPanelModels().map((m) => exportPanelModelText(m)),
    dem,
    weather,
  };
  return { text: JSON.stringify(doc), weatherFiles: weather.length, hasDem: !!dem };
}

// ---- import ----------------------------------------------------------------------------------

function num(v: unknown, def: number, min: number, max: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
}
function str(v: unknown, def: string, max = 80): string {
  return typeof v === 'string' ? v.slice(0, max) : def;
}
function bounds(v: unknown): MercatorBounds | null {
  if (!v || typeof v !== 'object') return null;
  const b = v as Record<string, unknown>;
  const L = 21_000_000;
  const out = {
    minX: num(b.minX, NaN, -L, L),
    maxX: num(b.maxX, NaN, -L, L),
    minY: num(b.minY, NaN, -L, L),
    maxY: num(b.maxY, NaN, -L, L),
  };
  if (Object.values(out).some((x) => Number.isNaN(x)) || out.maxX <= out.minX || out.maxY <= out.minY) return null;
  return out;
}

const RES: TerrainResolutionOption[] = [25, 50, 100, 200];
const BASEMAPS: BasemapStyle[] = ['osm', 'osm_mono', 'topo', 'satellite'];
const ALBEDO = ['auto', 'grass', 'gravel', 'snow'] as const;
const MODELS: WeatherModel[] = ['', 'era5', 'ecmwf_ifs'];

function record(v: unknown): Record<string, number> | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const out: Record<string, number> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>).slice(0, 40)) {
    if (typeof x === 'number' && Number.isFinite(x)) out[k.slice(0, 40)] = x;
  }
  return out;
}

function parseArray(raw: unknown, i: number): SolarPanelArray | null {
  if (!raw || typeof raw !== 'object') return null;
  const a = raw as Record<string, unknown>;
  const lat = num(a.lat, NaN, -90, 90);
  const lon = num(a.lon, NaN, -180, 180);
  const mercX = num(a.mercX, NaN, -21e6, 21e6);
  const mercY = num(a.mercY, NaN, -21e6, 21e6);
  if ([lat, lon, mercX, mercY].some(Number.isNaN)) return null;
  return {
    id: str(a.id, `pv-import-${i}`, 60),
    name: str(a.name, `PV-${i + 1}`),
    color: /^#[0-9a-fA-F]{3,8}$/.test(String(a.color)) ? String(a.color) : '#f59e0b',
    mercX,
    mercY,
    lat,
    lon,
    heightAboveGroundM: num(a.heightAboveGroundM, 2, 0, 100),
    tiltDeg: num(a.tiltDeg, 35, 0, 90),
    azimuthDeg: num(a.azimuthDeg, 180, 0, 360),
    powerKwp: num(a.powerKwp, 6, 0.1, 100000),
    panelRows: Math.round(num(a.panelRows, 2, 1, 200)),
    panelCols: Math.round(num(a.panelCols, 4, 1, 200)),
    panelType: str(a.panelType, 'monofacial', 60),
    panelParams: record(a.panelParams),
    tempOffsetC: a.tempOffsetC === undefined ? undefined : num(a.tempOffsetC, 0, -30, 30),
    mountPreset: typeof a.mountPreset === 'string' ? (a.mountPreset.slice(0, 30) as SolarPanelArray['mountPreset']) : undefined,
    mountHeatRiseC: a.mountHeatRiseC === undefined ? undefined : num(a.mountHeatRiseC, 25, 15, 90),
    mountU1: a.mountU1 === undefined ? undefined : num(a.mountU1, 6.84, 0, 12),
    groundAlbedoMode: (ALBEDO as readonly string[]).includes(String(a.groundAlbedoMode))
      ? (a.groundAlbedoMode as SolarPanelArray['groundAlbedoMode'])
      : 'auto',
  };
}

function parseTerrain(raw: unknown): TerrainDataset | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  const w = Math.round(num(d.gridWidth, 0, 0, 20000));
  const h = Math.round(num(d.gridHeight, 0, 0, 20000));
  if (w < 2 || h < 2 || w * h > MAX_DEM_SAMPLES) throw new Error('Invalid DEM size');
  if (typeof d.heightsF32LE !== 'string') throw new Error('Missing DEM data');
  const heights = base64ToF32(d.heightsF32LE, w * h);
  let mn = Infinity;
  let mx = -Infinity;
  for (let i = 0; i < heights.length; i++) {
    const v = heights[i];
    if (!Number.isFinite(v) || v < -1000 || v > 10000) throw new Error('DEM values out of range');
    if (v < mn) mn = v;
    if (v > mx) mx = v;
  }
  const bm = bounds(d.boundsMerc);
  const vb = bounds(d.viewBoundsMerc);
  if (!bm || !vb) throw new Error('Invalid DEM bounds');
  const cellSize = RES.includes(Number(d.cellSizeMeters) as TerrainResolutionOption)
    ? (Number(d.cellSizeMeters) as TerrainResolutionOption)
    : 100;
  const centerLat = num(d.centerLat, NaN, -90, 90);
  const centerLon = num(d.centerLon, NaN, -180, 180);
  if (Number.isNaN(centerLat) || Number.isNaN(centerLon)) throw new Error('Invalid DEM location');
  return {
    id: str(d.id, `imported-${Date.now()}`, 80),
    gridWidth: w,
    gridHeight: h,
    heights,
    minElev: mn,
    maxElev: mx,
    boundsMerc: bm,
    viewBoundsMerc: vb,
    metersPerSample: num(d.metersPerSample, cellSize, 0.1, 5000),
    cellSizeMeters: cellSize,
    demZoom: Math.round(num(d.demZoom, 12, 0, 20)),
    centerLat,
    centerLon,
    cosLat: Math.cos((centerLat * Math.PI) / 180),
    sampleCount: w * h,
    downloadedAt: num(d.downloadedAt, Date.now(), 0, 8.64e15),
  };
}

export interface LoadedProject {
  state: Omit<ProjectState, 'terrain'>;
  terrain: TerrainDataset | null;
  weatherFiles: number;
  arrays: number;
}

/** Parses + validates a project file, imports its custom panel models and weather years, returns the UI state. */
export async function importProject(text: string): Promise<LoadedProject> {
  if (text.length > MAX_PROJECT_BYTES) throw new Error('File too large');
  const j = JSON.parse(text) as Record<string, unknown>;
  if (!j || j.schema !== PROJECT_SCHEMA) throw new Error('Not a HelioTeren project file');
  const s = (j.state ?? {}) as Record<string, unknown>;
  const cam = (s.camera ?? {}) as Record<string, unknown>;
  const camBounds = bounds(cam.viewBoundsMerc);
  if (!camBounds) throw new Error('Invalid camera');
  const camera: ViewportCameraState = {
    lat: num(cam.lat, 0, -90, 90),
    lon: num(cam.lon, 0, -180, 180),
    zoom: num(cam.zoom, 12, 1, 22),
    pitchDeg: num(cam.pitchDeg, 0, 0, 85),
    viewBoundsMerc: camBounds,
  };

  // Terrain first: it can throw on invalid data before anything is modified.
  const terrain = j.dem ? parseTerrain(j.dem) : null;

  // Custom panel models (validated by the registry itself).
  if (Array.isArray(j.panelModels)) {
    for (const m of j.panelModels.slice(0, 40)) if (typeof m === 'string') importPanelModelText(m);
  }

  // Weather years -> browser cache.
  let weatherFiles = 0;
  if (Array.isArray(j.weather)) {
    for (const w of j.weather.slice(0, MAX_WEATHER_FILES)) {
      if (typeof w !== 'string') continue;
      try {
        await importWeatherText(w);
        weatherFiles++;
      } catch {
        /* skip a broken weather entry, keep the rest */
      }
    }
  }

  const arrays = (Array.isArray(s.pvArrays) ? s.pvArrays : [])
    .slice(0, MAX_ARRAYS)
    .map((a, i) => parseArray(a, i))
    .filter((a): a is SolarPanelArray => !!a);

  const d = (s.pvDraft ?? {}) as Record<string, unknown>;
  const draftArr = parseArray(
    { ...d, mercX: 0, mercY: 0, lat: 0, lon: 0, id: 'draft', color: '#f59e0b' },
    0
  );
  const pvDraft: PvDraftSettings | null = draftArr
    ? {
        name: draftArr.name,
        heightAboveGroundM: draftArr.heightAboveGroundM,
        tiltDeg: draftArr.tiltDeg,
        azimuthDeg: draftArr.azimuthDeg,
        powerKwp: draftArr.powerKwp,
        panelRows: draftArr.panelRows,
        panelCols: draftArr.panelCols,
        panelType: draftArr.panelType,
        panelParams: draftArr.panelParams,
        tempOffsetC: draftArr.tempOffsetC,
        mountPreset: draftArr.mountPreset,
        mountHeatRiseC: draftArr.mountHeatRiseC,
        mountU1: draftArr.mountU1,
        groundAlbedoMode: draftArr.groundAlbedoMode,
      }
    : null;

  const ws = (s.weatherSettings ?? {}) as Record<string, unknown>;
  const sp = s.selectedPoint as Record<string, unknown> | null | undefined;
  const state: LoadedProject['state'] = {
    locale: str(s.locale, 'pl', 5),
    camera,
    resolutionMeters: RES.includes(Number(s.resolutionMeters) as TerrainResolutionOption)
      ? (Number(s.resolutionMeters) as TerrainResolutionOption)
      : 100,
    calcArea: bounds(s.calcArea),
    basemapStyle: BASEMAPS.includes(s.basemapStyle as BasemapStyle) ? (s.basemapStyle as BasemapStyle) : 'osm',
    viewMode3D: s.viewMode3D === true,
    verticalExaggeration: num(s.verticalExaggeration, 1.5, 0.5, 5),
    dayOfYear: Math.round(num(s.dayOfYear, 180, 1, 366)),
    hour: num(s.hour, 12, 0, 24),
    overlayOpacity: num(s.overlayOpacity, 0.62, 0, 1),
    selectedPoint:
      sp && Number.isFinite(Number(sp.mercX)) && Number.isFinite(Number(sp.mercY))
        ? { mercX: num(sp.mercX, 0, -21e6, 21e6), mercY: num(sp.mercY, 0, -21e6, 21e6) }
        : null,
    heightOffsetMeters: num(s.heightOffsetMeters, 2, 0, 100),
    pvArrays: arrays,
    pvDraft: pvDraft ?? ({} as PvDraftSettings),
    weatherSettings: {
      mode: ws.mode === 'weather' ? 'weather' : 'ideal',
      year: Math.round(num(ws.year, new Date().getFullYear() - 1, 0, 2100)),
      model: MODELS.includes(ws.model as WeatherModel) ? (ws.model as WeatherModel) : '',
    },
  };
  return { state, terrain, weatherFiles, arrays: arrays.length };
}
