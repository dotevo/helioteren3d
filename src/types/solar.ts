import type { MountPresetId } from '../utils/mounting';
export type Locale = 'pl' | 'en' | 'eo';

export type BasemapStyle = 'osm' | 'osm_mono' | 'topo' | 'satellite';

export type SolarOverlayMode = 'none' | 'daily' | 'annual' | 'weather';

export type TerrainResolutionOption = 25 | 50 | 100 | 200;

export type ChartMetricMode = 'irradiance' | 'altitude' | 'hours';

export type WorkspaceMode = 'inspect' | 'build_pv';

export type AnalysisPanelTab = 'point' | 'pv';

/** Id of a panel model (built-in preset or user-loaded JSON, see utils/panelRegistry). */
export type SolarPanelType = string;

export type GroundAlbedoMode = 'auto' | 'grass' | 'gravel' | 'snow';

export interface MercatorBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface TerrainDataset {
  id: string;
  gridWidth: number;
  gridHeight: number;
  /** Row-major elevations in meters a.s.l. Row 0 = North (maxY), Row H-1 = South (minY) */
  heights: Float32Array;
  minElev: number;
  maxElev: number;
  /** Full DEM bounds including horizon margin (EPSG:3857 meters) */
  boundsMerc: MercatorBounds;
  /** Core viewport bounds at download time (EPSG:3857 meters) */
  viewBoundsMerc: MercatorBounds;
  metersPerSample: number;
  cellSizeMeters: TerrainResolutionOption;
  demZoom: number;
  centerLat: number;
  centerLon: number;
  cosLat: number;
  sampleCount: number;
  downloadedAt: number;
}

export interface SolarPosition {
  altitudeDeg: number;
  azimuthDeg: number;
  declinationDeg: number;
  eqTimeMin: number;
  /** Unit vector in [East, North, Up] coordinates */
  sunDirENU: [number, number, number];
}

export interface DailyProfileStep {
  hour: number;
  altitudeDeg: number;
  azimuthDeg: number;
  horizonAngleDeg: number;
  directWm2: number;
  potentialWm2: number;
  isLit: boolean;
  blockedByMountain: boolean;
}

export interface YearMatrixCell {
  dayOfYear: number;
  hour: number;
  altitudeDeg: number;
  directWm2: number;
  potentialWm2: number;
  aboveHorizon: boolean;
  isLit: boolean;
  blockedByMountain: boolean;
}

export interface MonthlySummary {
  monthIndex: number;
  avgDailyHours: number;
  totalHours: number;
  potentialTotalHours: number;
}

export interface SelectedPointAnalysis {
  lat: number;
  lon: number;
  mercX: number;
  mercY: number;
  groundElevation: number;
  heightOffsetMeters: number;
  slopeDeg: number;
  aspectDeg: number;
  /** 720 azimuth bins (0.5 deg step clockwise from North), angle in radians */
  horizonAnglesRad: Float32Array;
  /** 36 cols (year) x 36 rows (04:00..21:30) */
  yearMatrixCols: number;
  yearMatrixRows: number;
  yearMatrixStartHour: number;
  yearMatrixStepHour: number;
  yearMatrixCells: YearMatrixCell[];
  dailyProfile: DailyProfileStep[];
  monthlySummaries: MonthlySummary[];
  todayDirectHours: number;
  todayPotentialHours: number;
  annualDirectHours: number;
  annualPotentialHours: number;
  currentSun: {
    altitudeDeg: number;
    azimuthDeg: number;
    horizonAngleDeg: number;
    directWm2: number;
    potentialWm2: number;
    luxApprox: number;
    isLit: boolean;
    blockedByMountain: boolean;
  };
}

export interface SolarPanelArray {
  id: string;
  name: string;
  color: string;
  mercX: number;
  mercY: number;
  lat: number;
  lon: number;
  heightAboveGroundM: number;
  tiltDeg: number;
  azimuthDeg: number;
  powerKwp: number;
  panelRows: number;
  panelCols: number;
  panelType: SolarPanelType;
  /** Per-array overrides of the panel model's parameters (name -> value). */
  panelParams?: Record<string, number>;
  /** Shifts the assumed ambient temperature [C] to explore warmer / colder scenarios. */
  tempOffsetC?: number;
  /** Mounting / heat-up (see utils/mounting.ts): preset id and optional overrides. */
  mountPreset?: MountPresetId;
  mountHeatRiseC?: number;
  mountU1?: number;
  groundAlbedoMode: GroundAlbedoMode;
}

/** Extra results of a simulation driven by a real weather year. */
export interface PvWeatherDetails {
  year: number;
  annualGhiKwhM2: number;
  annualPoaKwhM2: number;
  /** Plane-of-array weighted mean cell temperature [C] and the maximum reached. */
  avgCellTempC: number;
  maxCellTempC: number;
  avgAmbientC: number;
  avgCloudPct: number;
  /** Hourly series, same indexing as the weather year (energy of that hour in kWh == mean kW). */
  hourlyKw: Float32Array;
  hourlyPoaWm2: Float32Array;
  hourlyCellTempC: Float32Array;
  /** kWh per local calendar day. */
  dailyKwh: Float32Array;
  mounting: { u0: number; u1: number; heatRiseC: number };
}

export interface SolarPanelArrayAnalysis {
  array: SolarPanelArray;
  groundElevation: number;
  monthlyKwh: number[];
  todayHourlyKwh: number[];
  annualHourlyKwh: number[];
  annualKwh: number;
  annualRearKwh: number;
  specificYieldKwhPerKwp: number;
  /** Energy-weighted mean temperature power factor (1 = no temperature loss/gain). */
  avgTempFactor: number;
  /** 'ideal' = clear-sky model, 'weather' = simulated from a real weather year. */
  dataSource?: 'ideal' | 'weather';
  weather?: PvWeatherDetails;
  /** Clear-sky (ideal) result for the same array — attached when `dataSource === 'weather'`. */
  ideal?: SolarPanelArrayAnalysis;
  todayKwh: number;
  todayDirectHours: number;
  currentKw: number;
  currentPoaWm2: number;
  currentBlockedByMountain: boolean;
}

export interface HoverSolarReadout {
  screenX: number;
  screenY: number;
  lat: number;
  lon: number;
  elev: number | null;
  inDem: boolean;
  inCoreView: boolean;
  dailyLitHours: number | null;
  dailyPotHours: number | null;
  annualLitHours: number | null;
  /** Annual irradiation [kWh/m2] from the real-weather map (null when that map is not shown). */
  weatherKwh: number | null;
  liveLit: boolean | null;
}

export interface PvComparisonSummary {
  annualDeltaKwh: number;
  todayDeltaKwh: number;
  winterDeltaKwh: number;
  summerDeltaKwh: number;
  decDeltaKwh: number;
  junDeltaKwh: number;
}

export interface LocationPreset {
  name: string;
  region: string;
  lat: number;
  lon: number;
  zoom: number;
}

export interface BakeProgress {
  active: boolean;
  /** Completed steps. */
  step: number;
  total: number;
  /** 'cache' while looking up a stored result, 'gpu' while computing. */
  stage: 'cache' | 'gpu';
}
