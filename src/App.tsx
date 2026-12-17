import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MapControlsPanel, type PvDraftSettings } from './components/MapControlsPanel';
import { PointSolarPanel } from './components/PointSolarPanel';
import { SolarTerrainViewport, type ViewportCameraState } from './components/SolarTerrainViewport';
import { TopSolarBar } from './components/TopSolarBar';
import {
  TRANSLATIONS,
  detectBrowserLocale,
  persistLocale,
} from './i18n/translations';
import type {
  AnalysisPanelTab,
  BakeProgress,
  BasemapStyle,
  Locale,
  MercatorBounds,
  PvComparisonSummary,
  SolarOverlayMode,
  SolarPanelArray,
  SolarPanelArrayAnalysis,
  TerrainDataset,
  TerrainResolutionOption,
  WorkspaceMode,
} from './types/solar';
import { latLonToMercator, mercatorToLatLon } from './utils/geo';
import {
  analyzeSelectedPoint,
  analyzeSolarPanelArray,
  computeHorizonProfile,
  getSolarPosition,
  monthDayToDayOfYear,
} from './utils/solarMath';
import { getPanelRegistryVersion, usePanelRegistry } from './utils/panelRegistry';
import type { WeatherLocation } from './components/WeatherSection';
import { analyzeSolarPanelArrayWeather } from './utils/weatherPv';
import { weatherCell } from './utils/weatherData';
import { weatherTexts } from './i18n/weatherI18n';
import { buildWeatherMapInput } from './utils/weatherMap';
import { analyzePointWeather } from './utils/weatherPoint';
import { peekWeather, requestWeather, useCachedWeatherCells, useWeatherVersion } from './utils/weatherStore';
import { loadWeatherSettings, saveWeatherSettings, type WeatherSettings } from './utils/weatherSettings';
import { Download, X } from 'lucide-react';
import type { ReportExtras, SunSectionData } from './utils/pvExport';
import { computeArrayHorizon } from './utils/solarMath';
import { computeSunGrid, dstShiftsByMonth } from './utils/pvSunMask';
import { buildProductionDays, computeDecision, meanDayOf, type OrientationVariant, type StorageOptions } from './utils/pvStorage';
import { optimizeArrayAngles } from './utils/pvOptimize';
import { computeOrientationStudy, computeShading } from './utils/pvOrientation';
import { ProjectSection } from './components/ProjectSection';
import { exportProject, importProject } from './utils/projectFile';
import { ProgressBar } from './components/ProgressBar';
import { cacheClear, cacheUsageBytes } from './utils/persistentCache';
import { COMPACT_QUERY, useIsCompact } from './utils/useMediaQuery';
import {
  countCachedTilesForArea,
  downloadTerrainForViewport,
  estimateTerrainDownload,
  type TerrainBuildProgress,
} from './utils/terrainLoader';

const MIN_ANALYSIS_ZOOM = 11;
const INITIAL_LAT = 49.275;
const INITIAL_LON = 19.955;
const INITIAL_ZOOM = 12.4;
const INITIAL_PLACE_LABEL = 'Zakopane · Tatry';

const sameBounds = (a: MercatorBounds, b: MercatorBounds): boolean =>
  Math.abs(a.minX - b.minX) < 1 &&
  Math.abs(a.maxX - b.maxX) < 1 &&
  Math.abs(a.minY - b.minY) < 1 &&
  Math.abs(a.maxY - b.maxY) < 1;

const PV_ARRAY_COLORS = ['#f59e0b', '#0284c7', '#10b981', '#ec4899', '#8b5cf6', '#ea580c'];

export default function App() {
  // UI Language state (auto-detected from browser / saved preference)
  const [locale, setLocale] = useState<Locale>(() => detectBrowserLocale());
  const t = TRANSLATIONS[locale];

  const handleChangeLocale = useCallback((nextLocale: Locale) => {
    setLocale(nextLocale);
    persistLocale(nextLocale);
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  // Date & Time state (starts 27 September, 08:45 for dramatic morning valley shadows)
  const [dayOfYear, setDayOfYear] = useState<number>(() => monthDayToDayOfYear(8, 27));
  const [hour, setHour] = useState<number>(8.75);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  // Workspace Mode & Right Analysis Tab
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>('inspect');
  const [activeAnalysisTab, setActiveAnalysisTab] = useState<AnalysisPanelTab>('point');

  // Camera & Map State
  const [cameraState, setCameraState] = useState<ViewportCameraState>(() => {
    const m = latLonToMercator(INITIAL_LAT, INITIAL_LON);
    return {
      lat: INITIAL_LAT,
      lon: INITIAL_LON,
      zoom: INITIAL_ZOOM,
      pitchDeg: 0,
      viewBoundsMerc: {
        minX: m.x - 9000,
        maxX: m.x + 9000,
        minY: m.y - 6000,
        maxY: m.y + 6000,
      },
    };
  });

  const [targetRequest, setTargetRequest] = useState<{
    lat: number;
    lon: number;
    zoom: number;
    seq: number;
  } | null>(null);
  const seqRef = useRef(0);

  const [activePlaceLabel, setActivePlaceLabel] = useState<string>(INITIAL_PLACE_LABEL);
  const [basemapStyle, setBasemapStyle] = useState<BasemapStyle>('osm');
  const [viewMode3D, setViewMode3D] = useState<boolean>(false);
  const [verticalExaggeration, setVerticalExaggeration] = useState<number>(1.5);
  const isCompact = useIsCompact();
  // On phones the map must be visible first: start with the controls collapsed.
  const [controlsCollapsed, setControlsCollapsed] = useState<boolean>(
    () => typeof window !== 'undefined' && window.matchMedia(COMPACT_QUERY).matches
  );

  // Terrain DEM Download State
  const [resolutionMeters, setResolutionMeters] = useState<TerrainResolutionOption>(100);
  const [terrain, setTerrain] = useState<TerrainDataset | null>(null);
  const [isDownloading, setIsDownloading] = useState<boolean>(false);
  const [downloadProgress, setDownloadProgress] = useState<TerrainBuildProgress>({
    phase: 'tiles',
    loaded: 0,
    total: 0,
    fromCache: 0,
    fraction: 0,
  });
  const [downloadError, setDownloadError] = useState<string | null>(null);

  // Calculation area: a rectangle drawn by the user (null = use the visible map)
  const [calcArea, setCalcArea] = useState<MercatorBounds | null>(null);
  const [isDrawingArea, setIsDrawingArea] = useState<boolean>(false);

  // Local cache info
  const [cachedTileCount, setCachedTileCount] = useState<number | null>(null);
  const [cacheUsageMb, setCacheUsageMb] = useState<number | null>(null);

  // GPU Overlay Layers + Annual Solar Mode
  const [solarOverlayMode, setSolarOverlayMode] = useState<SolarOverlayMode>('none');
  const [showElevationPoints, setShowElevationPoints] = useState<boolean>(false);
  const [showLiveShadow, setShowLiveShadow] = useState<boolean>(true);
  const [showCalcGrid, setShowCalcGrid] = useState<boolean>(true);
  const [overlayOpacity, setOverlayOpacity] = useState<number>(0.62);
  const [annualBakeProgress, setAnnualBakeProgress] = useState<BakeProgress>({
    active: false,
    step: 0,
    total: 12,
    stage: 'gpu',
  });

  // Selected Point Inspection State
  const [selectedPoint, setSelectedPoint] = useState<{ mercX: number; mercY: number } | null>(null);
  const [heightOffsetMeters, setHeightOffsetMeters] = useState<number>(2);

  // PV Solar Panel Arrays Builder State
  const [pvArrays, setPvArrays] = useState<SolarPanelArray[]>([]);
  const [selectedArrayId, setSelectedArrayId] = useState<string | null>(null);
  const [movingArrayId, setMovingArrayId] = useState<string | null>(null);
  const [isPlacingPv, setIsPlacingPv] = useState<boolean>(false);
  const pvCounterRef = useRef(1);
  const [pvDraft, setPvDraft] = useState<PvDraftSettings>({
    name: 'PV-1',
    heightAboveGroundM: 2,
    tiltDeg: 35,
    azimuthDeg: 180,
    powerKwp: 6,
    panelRows: 2,
    panelCols: 4,
    panelType: 'monofacial',
    panelParams: {},
    tempOffsetC: 0,
    mountPreset: 'open',
    groundAlbedoMode: 'auto',
  });
  const [weatherSettings, setWeatherSettings] = useState<WeatherSettings>(loadWeatherSettings);
  useEffect(() => saveWeatherSettings(weatherSettings), [weatherSettings]);
  const weatherVersion = useWeatherVersion();
  const cachedWeatherCells = useCachedWeatherCells();
  const weatherCellOutlines = useMemo(
    () =>
      cachedWeatherCells.map((c) => ({
        lat0: c.lat0,
        lat1: c.lat1,
        lon0: c.lon0,
        lon1: c.lon1,
        active: c.year === weatherSettings.year && c.model === weatherSettings.model,
      })),
    [cachedWeatherCells, weatherSettings.year, weatherSettings.model]
  );

  // Frozen Baseline Comparison State (auto-captured on gizmo/slider grab or pinned manually)
  const [baselinePvArrays, setBaselinePvArrays] = useState<SolarPanelArray[] | null>(null);
  const [isBaselinePinned, setIsBaselinePinned] = useState<boolean>(false);
  const [isAdjustingPv, setIsAdjustingPv] = useState<boolean>(false);
  const pvArraysRef = useRef<SolarPanelArray[]>(pvArrays);
  pvArraysRef.current = pvArrays;
  const baselinePvArraysRef = useRef<SolarPanelArray[] | null>(baselinePvArrays);
  baselinePvArraysRef.current = baselinePvArrays;
  const isBaselinePinnedRef = useRef<boolean>(isBaselinePinned);
  isBaselinePinnedRef.current = isBaselinePinned;
  const pvAnalysisCacheRef = useRef(
    new WeakMap<SolarPanelArray, { key: string; analysis: SolarPanelArrayAnalysis }>()
  );

  // Playback timer for Sun Animation
  useEffect(() => {
    if (!isPlaying) return;
    const id = window.setInterval(() => {
      setHour((prev) => {
        const next = prev + 0.25;
        return next > 21.5 ? 4.5 : next;
      });
    }, 140);
    return () => window.clearInterval(id);
  }, [isPlaying]);

  const solarPosition = useMemo(
    () => getSolarPosition(cameraState.lat, cameraState.lon, dayOfYear, hour),
    [cameraState.lat, cameraState.lon, dayOfYear, hour]
  );

  const handleCameraChange = useCallback((next: ViewportCameraState) => {
    setCameraState(next);
  }, []);

  const handleNavigate = useCallback((lat: number, lon: number, zoom: number, label?: string) => {
    seqRef.current += 1;
    setTargetRequest({ lat, lon, zoom, seq: seqRef.current });
    if (label) {
      setActivePlaceLabel(label);
    } else {
      setActivePlaceLabel(`${lat.toFixed(3)}°N, ${lon.toFixed(3)}°E`);
    }
  }, []);

  const handleZoomToMinAnalysis = useCallback(() => {
    handleNavigate(cameraState.lat, cameraState.lon, MIN_ANALYSIS_ZOOM + 0.5, activePlaceLabel);
  }, [cameraState.lat, cameraState.lon, activePlaceLabel, handleNavigate]);

  const effectiveArea: MercatorBounds = calcArea ?? cameraState.viewBoundsMerc;

  const downloadEstimate = useMemo(
    () => estimateTerrainDownload(effectiveArea, resolutionMeters),
    [effectiveArea, resolutionMeters]
  );

  // How many tiles of the chosen area are already in the local cache (debounced while panning)
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      countCachedTilesForArea(effectiveArea, resolutionMeters)
        .then((n) => {
          if (!cancelled) setCachedTileCount(n);
        })
        .catch(() => {
          if (!cancelled) setCachedTileCount(null);
        });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [effectiveArea, resolutionMeters, isDownloading, terrain?.id]);

  const refreshCacheUsage = useCallback(() => {
    cacheUsageBytes()
      .then((u) => setCacheUsageMb((u.dem + u.basemap + u.computed) / (1024 * 1024)))
      .catch(() => setCacheUsageMb(null));
  }, []);

  useEffect(() => {
    refreshCacheUsage();
    const id = window.setInterval(refreshCacheUsage, 20000);
    return () => window.clearInterval(id);
  }, [refreshCacheUsage, isDownloading]);

  const handleClearCache = useCallback(async () => {
    await cacheClear();
    setCachedTileCount(0);
    refreshCacheUsage();
  }, [refreshCacheUsage]);

  const handleToggleDrawArea = useCallback(() => {
    setIsDrawingArea((prev) => {
      const next = !prev;
      if (next) {
        setIsPlacingPv(false);
        setMovingArrayId(null);
      }
      return next;
    });
    // On small screens the sheet would hide the map, so get it out of the way while drawing.
    if (isCompact) setControlsCollapsed(true);
  }, [isCompact]);

  const handleAreaDrawn = useCallback((bounds: MercatorBounds) => {
    setCalcArea(bounds);
    setIsDrawingArea(false);
  }, []);

  const handleClearArea = useCallback(() => {
    setCalcArea(null);
    setIsDrawingArea(false);
  }, []);

  const handleCancelDrawArea = useCallback(() => setIsDrawingArea(false), []);

  const handleDownloadTerrain = useCallback(async () => {
    if (!calcArea && cameraState.zoom < MIN_ANALYSIS_ZOOM) return;
    setIsDownloading(true);
    setDownloadError(null);
    setDownloadProgress({ phase: 'tiles', loaded: 0, total: 1, fromCache: 0, fraction: 0 });
    try {
      const bounds: MercatorBounds = calcArea ?? cameraState.viewBoundsMerc;
      const dataset = await downloadTerrainForViewport(
        bounds,
        resolutionMeters,
        (progress) => setDownloadProgress(progress)
      );
      setTerrain(dataset);
      setShowLiveShadow(true);
      setSolarOverlayMode((prev) => (prev === 'none' ? 'daily' : prev));

      if (selectedPoint) {
        const clampedX = Math.max(
          dataset.boundsMerc.minX,
          Math.min(dataset.boundsMerc.maxX, selectedPoint.mercX)
        );
        const clampedY = Math.max(
          dataset.boundsMerc.minY,
          Math.min(dataset.boundsMerc.maxY, selectedPoint.mercY)
        );
        setSelectedPoint({ mercX: clampedX, mercY: clampedY });
      }
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      setDownloadError(code === 'DEM_FETCH_FAILED' || !code ? t.demFetchError : code);
    } finally {
      setIsDownloading(false);
    }
  }, [calcArea, cameraState.zoom, cameraState.viewBoundsMerc, resolutionMeters, selectedPoint, t.demFetchError]);

  const handleSelectPoint = useCallback(
    (mercX: number, mercY: number) => {
      if (!terrain) {
        const { lat, lon } = mercatorToLatLon(mercX, mercY);
        setCameraState((prev) => ({ ...prev, lat, lon }));
        return;
      }
      if (
        mercX < terrain.boundsMerc.minX ||
        mercX > terrain.boundsMerc.maxX ||
        mercY < terrain.boundsMerc.minY ||
        mercY > terrain.boundsMerc.maxY
      ) {
        return;
      }
      setSelectedPoint({ mercX, mercY });
      setActiveAnalysisTab('point');
    },
    [terrain]
  );

  const createOrPlaceArrayAt = useCallback(
    (mercX: number, mercY: number) => {
      const clampedX = terrain
        ? Math.max(terrain.boundsMerc.minX, Math.min(terrain.boundsMerc.maxX, mercX))
        : mercX;
      const clampedY = terrain
        ? Math.max(terrain.boundsMerc.minY, Math.min(terrain.boundsMerc.maxY, mercY))
        : mercY;
      const { lat, lon } = mercatorToLatLon(clampedX, clampedY);

      if (movingArrayId) {
        setPvArrays((prev) =>
          prev.map((arr) =>
            arr.id === movingArrayId
              ? { ...arr, mercX: clampedX, mercY: clampedY, lat, lon }
              : arr
          )
        );
        setMovingArrayId(null);
        setActiveAnalysisTab('pv');
        return;
      }

      const idx = pvCounterRef.current;
      pvCounterRef.current += 1;
      const id = `pv_${Date.now()}_${idx}`;
      const color = PV_ARRAY_COLORS[(idx - 1) % PV_ARRAY_COLORS.length];
      const arrayName = pvDraft.name.trim() || `PV-${idx}`;

      const newArr: SolarPanelArray = {
        id,
        name: arrayName,
        color,
        mercX: clampedX,
        mercY: clampedY,
        lat,
        lon,
        heightAboveGroundM: pvDraft.heightAboveGroundM,
        tiltDeg: pvDraft.tiltDeg,
        azimuthDeg: pvDraft.azimuthDeg,
        powerKwp: pvDraft.powerKwp,
        panelRows: pvDraft.panelRows,
        panelCols: pvDraft.panelCols,
        panelType: pvDraft.panelType,
        panelParams: { ...(pvDraft.panelParams ?? {}) },
        tempOffsetC: pvDraft.tempOffsetC ?? 0,
        mountPreset: pvDraft.mountPreset,
        mountHeatRiseC: pvDraft.mountHeatRiseC,
        mountU1: pvDraft.mountU1,
        groundAlbedoMode: pvDraft.groundAlbedoMode,
      };

      setPvArrays((prev) => [...prev, newArr]);
      setSelectedArrayId(id);
      setIsPlacingPv(false);
      setActiveAnalysisTab('pv');
      setPvDraft((prev) => ({ ...prev, name: `PV-${idx + 1}` }));
    },
    [movingArrayId, pvDraft, terrain]
  );

  const handleAddArrayAtCenter = useCallback(() => {
    const b = terrain?.viewBoundsMerc ?? cameraState.viewBoundsMerc;
    const cx = (b.minX + b.maxX) * 0.5;
    const cy = (b.minY + b.maxY) * 0.5;
    setMovingArrayId(null);
    createOrPlaceArrayAt(cx, cy);
  }, [terrain, cameraState.viewBoundsMerc, createOrPlaceArrayAt]);

  const handleSelectArray = useCallback((id: string | null) => {
    setSelectedArrayId(id);
    if (id) {
      setIsPlacingPv(false);
      setActiveAnalysisTab('pv');
    }
  }, []);

  const handleUpdateArrayById = useCallback(
    (id: string, patch: Partial<SolarPanelArray>) => {
      setPvArrays((prev) => prev.map((arr) => (arr.id === id ? { ...arr, ...patch } : arr)));
    },
    []
  );

  const handleUpdateSelectedArray = useCallback(
    (patch: Partial<SolarPanelArray>) => {
      if (!selectedArrayId) return;
      handleUpdateArrayById(selectedArrayId, patch);
    },
    [selectedArrayId, handleUpdateArrayById]
  );

  const handleTogglePlaceGhost = useCallback(() => {
    setIsDrawingArea(false);
    setMovingArrayId(null);
    setWorkspaceMode('build_pv');
    setIsPlacingPv((prev) => {
      const next = !prev;
      if (next) setSelectedArrayId(null);
      return next;
    });
  }, []);

  const handleToggleMoveArray = useCallback((id: string) => {
    setIsPlacingPv(false);
    setMovingArrayId((prev) => (prev === id ? null : id));
    setWorkspaceMode('build_pv');
  }, []);

  const handleDeleteArray = useCallback(
    (id: string) => {
      setPvArrays((prev) => {
        const next = prev.filter((a) => a.id !== id);
        if (next.length === 0) {
          setBaselinePvArrays(null);
          setIsBaselinePinned(false);
        }
        return next;
      });
      if (selectedArrayId === id) setSelectedArrayId(null);
      if (movingArrayId === id) setMovingArrayId(null);
    },
    [selectedArrayId, movingArrayId]
  );

  const handlePvAdjustStart = useCallback(() => {
    setIsAdjustingPv(true);
    setActiveAnalysisTab('pv');
    if (!isBaselinePinnedRef.current) {
      setBaselinePvArrays(pvArraysRef.current);
    }
  }, []);

  const handlePvAdjustEnd = useCallback(() => {
    setIsAdjustingPv(false);
  }, []);

  const handlePvSnapshotForStep = useCallback((onlyIfEmpty = false) => {
    setActiveAnalysisTab('pv');
    if (isBaselinePinnedRef.current) return;
    if (onlyIfEmpty && baselinePvArraysRef.current) return;
    setBaselinePvArrays(pvArraysRef.current);
  }, []);

  const handleFreezeBaseline = useCallback(() => {
    if (pvArraysRef.current.length === 0) return;
    setBaselinePvArrays(pvArraysRef.current);
    setIsBaselinePinned(true);
    setActiveAnalysisTab('pv');
  }, []);

  const handleTogglePinBaseline = useCallback(() => {
    setIsBaselinePinned((prev) => {
      const next = !prev;
      if (next && !baselinePvArraysRef.current && pvArraysRef.current.length > 0) {
        setBaselinePvArrays(pvArraysRef.current);
      }
      return next;
    });
  }, []);

  const handleResetBaselineToCurrent = useCallback(() => {
    if (pvArraysRef.current.length === 0) {
      setBaselinePvArrays(null);
      setIsBaselinePinned(false);
      return;
    }
    setBaselinePvArrays(pvArraysRef.current);
  }, []);

  const handleClearBaseline = useCallback(() => {
    setBaselinePvArrays(null);
    setIsBaselinePinned(false);
    setIsAdjustingPv(false);
  }, []);

  const handleChangeWorkspaceMode = useCallback(
    (mode: WorkspaceMode) => {
      setWorkspaceMode(mode);
      setMovingArrayId(null);
      if (mode === 'build_pv') {
        setActiveAnalysisTab('pv');
        if (pvArrays.length === 0) {
          setIsPlacingPv(true);
        }
      } else {
        setIsPlacingPv(false);
      }
    },
    [pvArrays.length]
  );

  // Cache 360-degree terrain horizon profile per (terrain, point, heightOffset)
  const cachedHorizon = useMemo(() => {
    if (!terrain || !selectedPoint) return null;
    return computeHorizonProfile(
      terrain,
      selectedPoint.mercX,
      selectedPoint.mercY,
      heightOffsetMeters
    );
  }, [terrain, selectedPoint, heightOffsetMeters]);

  // Fast recalculation when scrubbing date or hour
  const pointAnalysis = useMemo(() => {
    if (!terrain || !selectedPoint || !cachedHorizon) return null;
    return analyzeSelectedPoint(
      terrain,
      selectedPoint.mercX,
      selectedPoint.mercY,
      heightOffsetMeters,
      dayOfYear,
      hour,
      cachedHorizon
    );
  }, [terrain, selectedPoint, heightOffsetMeters, dayOfYear, hour, cachedHorizon]);

  // Where the historical weather is taken from: selected point > terrain centre > view centre.
  const weatherLocation = useMemo<WeatherLocation>(() => {
    if (selectedPoint) {
      const ll = mercatorToLatLon(selectedPoint.mercX, selectedPoint.mercY);
      return { lat: ll.lat, lon: ll.lon, source: 'point' };
    }
    if (terrain) return { lat: terrain.centerLat, lon: terrain.centerLon, source: 'terrain' };
    return { lat: cameraState.lat, lon: cameraState.lon, source: 'view' };
  }, [selectedPoint, terrain, cameraState.lat, cameraState.lon]);

  // Real-weather irradiation map: data of the cell at the terrain centre (cache lookup only).
  const [weatherMapInfo, setWeatherMapInfo] = useState<{ minKwh: number; maxKwh: number; openSkyKwh: number } | null>(null);
  const terrainWeatherEntry = terrain
    ? peekWeather(terrain.centerLat, terrain.centerLon, weatherSettings.year, weatherSettings.model)
    : undefined;
  useEffect(() => {
    if (terrain && solarOverlayMode === 'weather') {
      requestWeather(terrain.centerLat, terrain.centerLon, weatherSettings.year, weatherSettings.model, false);
    }
  }, [terrain, solarOverlayMode, weatherSettings.year, weatherSettings.model, weatherVersion]);
  const terrainWeatherPrepared = terrainWeatherEntry?.status === 'ready' ? terrainWeatherEntry.prepared : undefined;
  const weatherMapInput = useMemo(
    () =>
      terrainWeatherPrepared && terrainWeatherEntry
        ? buildWeatherMapInput(
            terrainWeatherPrepared,
            `${terrainWeatherEntry.cell.key}|${terrainWeatherEntry.year}|${terrainWeatherEntry.model}|${terrainWeatherPrepared.data.typicalOf?.join('-') ?? ''}`
          )
        : null,
    [terrainWeatherPrepared] // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Real-year comparison for the selected point (cache lookup only; download starts in the weather section).
  const pointWeatherEntry =
    selectedPoint && (weatherVersion >= 0)
      ? peekWeather(
          mercatorToLatLon(selectedPoint.mercX, selectedPoint.mercY).lat,
          mercatorToLatLon(selectedPoint.mercX, selectedPoint.mercY).lon,
          weatherSettings.year,
          weatherSettings.model
        )
      : undefined;
  const pointWeatherPrepared = pointWeatherEntry?.status === 'ready' ? pointWeatherEntry.prepared : undefined;
  const pointWeather = useMemo(
    () =>
      pointAnalysis && pointWeatherPrepared
        ? analyzePointWeather(pointAnalysis.horizonAnglesRad, pointWeatherPrepared, dayOfYear)
        : null,
    [pointAnalysis?.horizonAnglesRad, pointWeatherPrepared, dayOfYear] // eslint-disable-line react-hooks/exhaustive-deps
  );

  // ---- Project save / load (settings + PV + downloaded data) ----
  const handleSaveProject = useCallback(
    (opts: { includeWeather: boolean; includeDem: boolean }) =>
      exportProject(
        {
          locale,
          camera: cameraState,
          resolutionMeters,
          calcArea,
          basemapStyle,
          viewMode3D,
          verticalExaggeration,
          dayOfYear,
          hour,
          overlayOpacity,
          selectedPoint,
          heightOffsetMeters,
          pvArrays,
          pvDraft,
          weatherSettings,
          terrain,
        },
        opts
      ),
    [locale, cameraState, resolutionMeters, calcArea, basemapStyle, viewMode3D, verticalExaggeration, dayOfYear, hour, overlayOpacity, selectedPoint, heightOffsetMeters, pvArrays, pvDraft, weatherSettings, terrain]
  );

  const handleLoadProject = useCallback(async (text: string): Promise<string> => {
    const p = await importProject(text);
    const s = p.state;
    if (s.locale === 'pl' || s.locale === 'en' || s.locale === 'eo') handleChangeLocale(s.locale);
    setResolutionMeters(s.resolutionMeters);
    setCalcArea(s.calcArea);
    setBasemapStyle(s.basemapStyle);
    setViewMode3D(s.viewMode3D);
    setVerticalExaggeration(s.verticalExaggeration);
    setDayOfYear(s.dayOfYear);
    setHour(s.hour);
    setIsPlaying(false);
    setOverlayOpacity(s.overlayOpacity);
    setHeightOffsetMeters(s.heightOffsetMeters);
    setPvArrays(s.pvArrays);
    setBaselinePvArrays(null);
    setIsBaselinePinned(false);
    setSelectedArrayId(null);
    setMovingArrayId(null);
    setIsPlacingPv(false);
    pvCounterRef.current = s.pvArrays.length + 1;
    if (Object.keys(s.pvDraft).length > 0) setPvDraft(s.pvDraft);
    setWeatherSettings(s.weatherSettings);
    setSelectedPoint(s.selectedPoint);
    setCameraState(s.camera);
    seqRef.current += 1;
    setTargetRequest({ lat: s.camera.lat, lon: s.camera.lon, zoom: s.camera.zoom, seq: seqRef.current });
    if (p.terrain) {
      setTerrain(p.terrain);
      setShowLiveShadow(true);
      setSolarOverlayMode((prev) => (prev === 'none' || prev === 'weather' ? 'daily' : prev));
    }
    return weatherTexts(s.locale === 'en' || s.locale === 'eo' ? s.locale : 'pl').prjLoaded(
      p.weatherFiles,
      !!p.terrain,
      p.arrays
    );
  }, [handleChangeLocale]);


  // Historical weather switched off globally → the weather overlay makes no sense.
  useEffect(() => {
    if (weatherSettings.mode !== 'weather' && solarOverlayMode === 'weather') setSolarOverlayMode('none');
  }, [weatherSettings.mode, solarOverlayMode]);

  const getCachedPvAnalysis = useCallback(
    (
      dataset: TerrainDataset,
      arr: SolarPanelArray,
      doy: number,
      activeHr: number
    ): SolarPanelArrayAnalysis => {
      let weatherEntry: ReturnType<typeof peekWeather>;
      if (weatherSettings.mode === 'weather') {
        weatherEntry = peekWeather(arr.lat, arr.lon, weatherSettings.year, weatherSettings.model);
      }
      const wKey =
        weatherEntry?.status === 'ready'
          ? `w:${weatherEntry.cell.key}:${weatherEntry.year}:${weatherEntry.model}:${weatherEntry.prepared?.data.typicalOf?.join('-') ?? ''}`
          : 'ideal';
      const cacheKey = `${dataset.id}:${doy}:${activeHr.toFixed(3)}:${getPanelRegistryVersion()}:${wKey}`;
      const cached = pvAnalysisCacheRef.current.get(arr);
      if (cached && cached.key === cacheKey) {
        return cached.analysis;
      }
      const analysis =
        weatherEntry?.status === 'ready' && weatherEntry.prepared
          ? {
              ...analyzeSolarPanelArrayWeather(dataset, arr, weatherEntry.prepared, doy, activeHr),
              ideal: analyzeSolarPanelArray(dataset, arr, doy, activeHr),
            }
          : analyzeSolarPanelArray(dataset, arr, doy, activeHr);
      pvAnalysisCacheRef.current.set(arr, { key: cacheKey, analysis });
      return analysis;
    },
    [weatherSettings]
  );

  // Real-year weather: look the 1 km cell of every placed array up in the browser cache (no network here;
  // downloads are started explicitly from the "Irradiance data" section).
  useEffect(() => {
    if (weatherSettings.mode !== 'weather') return;
    for (const arr of [...pvArrays, ...(baselinePvArrays ?? [])]) {
      requestWeather(arr.lat, arr.lon, weatherSettings.year, weatherSettings.model);
    }
  }, [weatherSettings, pvArrays, baselinePvArrays]);

  // Compute monthly, hourly & instantaneous yield for all placed PV panel arrays
  // Re-run analyses when a panel model file is added / replaced (cache key includes the version).
  const { version: panelRegistryVersion } = usePanelRegistry();
  const pvAnalyses = useMemo(() => {
    if (!terrain || pvArrays.length === 0) return [];
    return pvArrays.map((arr) => getCachedPvAnalysis(terrain, arr, dayOfYear, hour));
  }, [terrain, pvArrays, dayOfYear, hour, getCachedPvAnalysis, panelRegistryVersion, weatherVersion]);

  // Frozen baseline analyses for live visual comparison while adjusting angles/positions
  const baselinePvAnalyses = useMemo(() => {
    if (!terrain || !baselinePvArrays || baselinePvArrays.length === 0) return [];
    return baselinePvArrays.map((arr) => getCachedPvAnalysis(terrain, arr, dayOfYear, hour));
  }, [terrain, baselinePvArrays, dayOfYear, hour, getCachedPvAnalysis, panelRegistryVersion, weatherVersion]);

  // ---- Report extras: map snapshot + terrain horizon per array ----
  const mapCaptureRef = useRef<(() => string | null) | null>(null);
  const registerMapCapture = useCallback((fn: (() => string | null) | null) => {
    mapCaptureRef.current = fn;
  }, []);
  const getReportExtras = useCallback(
    async (o: { orientation: boolean; storage: StorageOptions }): Promise<ReportExtras> => {
      const horizons: ReportExtras['horizons'] = [];
      let orientation: ReportExtras['orientation'] = null;
      const shading: NonNullable<ReportExtras['shading']> = [];
      const mapImage = mapCaptureRef.current?.() ?? null;
      if (terrain) {
        const useWeather = weatherSettings.mode === 'weather';
        for (const arr of pvArrays.slice(0, 6)) {
          const h = computeArrayHorizon(terrain, arr);
          horizons.push({ name: arr.name, lat: arr.lat, angles: h.horizonAnglesRad });
          const a = getCachedPvAnalysis(terrain, arr, dayOfYear, hour);
          shading.push(computeShading(terrain, arr, a?.annualKwh ?? 0, !!a?.ideal && useWeather));
        }
        if (o.orientation && pvArrays.length > 0) {
          const arr = pvArrays.find((x) => x.id === selectedArrayId) ?? pvArrays[0];
          const entry = useWeather ? peekWeather(arr.lat, arr.lon, weatherSettings.year, weatherSettings.model) : undefined;
          orientation = await computeOrientationStudy(
            terrain,
            arr,
            entry?.status === 'ready' && entry.prepared ? entry.prepared : null
          );
        }
      }
      let storage: ReportExtras['storage'] = null;
      if (o.storage.enabled && terrain && pvArrays.length > 0) {
        const first = pvArrays[0];
        const entry =
          weatherSettings.mode === 'weather'
            ? peekWeather(first.lat, first.lon, weatherSettings.year, weatherSettings.model)
            : undefined;
        const prepared = entry?.status === 'ready' && entry.prepared ? entry.prepared : null;
        const variantOf = (key: 'mine' | 'best', arrays: SolarPanelArray[]): OrientationVariant | null => {
          const analyses = arrays.map((arr) => getCachedPvAnalysis(terrain, arr, dayOfYear, hour));
          const days = buildProductionDays(analyses, arrays, terrain, prepared);
          if (!days) return null;
          const monthlyKwh = Array.from({ length: 12 }, (_, m) => analyses.reduce((acc, a) => acc + (a.monthlyKwh[m] ?? 0), 0));
          return {
            key,
            arrays: analyses.map((a) => ({
              name: a.array.name,
              kwp: a.array.powerKwp,
              tiltDeg: a.array.tiltDeg,
              azimuthDeg: a.array.azimuthDeg,
              annualKwh: a.annualKwh,
            })),
            annualKwh: analyses.reduce((acc, a) => acc + a.annualKwh, 0),
            monthlyKwh,
            days,
          };
        };
        const mine = variantOf('mine', pvArrays);
        if (mine) {
          const variants = [mine];
          const bestArrays: SolarPanelArray[] = [];
          for (const arr of pvArrays) {
            const r = await optimizeArrayAngles(terrain, arr, prepared, false);
            bestArrays.push(r ? { ...arr, tiltDeg: r.tiltDeg, azimuthDeg: r.azimuthDeg } : arr);
          }
          const best = variantOf('best', bestArrays);
          if (best) variants.push(best);
          const baseKwp = pvArrays.reduce((acc, a) => acc + a.powerKwp, 0);
          storage = computeDecision(variants, baseKwp, o.storage);
        }
      }
      let sunGrid: ReportExtras['sunGrid'] = null;
      let idealMeanDay: ReportExtras['idealMeanDay'] = null;
      if (terrain && pvArrays.length > 0) {
        const arr0 = pvArrays.find((x) => x.id === selectedArrayId) ?? pvArrays[0];
        const entry0 =
          weatherSettings.mode === 'weather'
            ? peekWeather(arr0.lat, arr0.lon, weatherSettings.year, weatherSettings.model)
            : undefined;
        const prep0 = entry0?.status === 'ready' && entry0.prepared ? entry0.prepared : null;
        const hz = computeArrayHorizon(terrain, arr0);
        const shifts = prep0?.data.timezone ? dstShiftsByMonth(prep0.data.timezone, prep0.data.year > 0 ? prep0.data.year : 2025) : null;
        sunGrid = computeSunGrid(arr0, hz.horizonAnglesRad, shifts);
        if (prep0) {
          const analyses = pvArrays.map((arr) => getCachedPvAnalysis(terrain, arr, dayOfYear, hour));
          const idealDays = buildProductionDays(analyses.map((a) => a.ideal ?? a), pvArrays, terrain, null);
          if (idealDays) idealMeanDay = meanDayOf(idealDays);
        }
      }
      return { mapImage, horizons, orientation, shading, storage, sunGrid, idealMeanDay };
    },
    [terrain, pvArrays, weatherSettings, selectedArrayId, getCachedPvAnalysis, dayOfYear, hour]
  );

  const getSunData = useCallback((): SunSectionData | null => {
    if (!terrain || pvArrays.length === 0) return null;
    const arr0 = pvArrays.find((x) => x.id === selectedArrayId) ?? pvArrays[0];
    const entry =
      weatherSettings.mode === 'weather'
        ? peekWeather(arr0.lat, arr0.lon, weatherSettings.year, weatherSettings.model)
        : undefined;
    const prep = entry?.status === 'ready' && entry.prepared ? entry.prepared : null;
    const analyses = pvArrays.map((arr) => getCachedPvAnalysis(terrain, arr, dayOfYear, hour));
    const days = buildProductionDays(analyses, pvArrays, terrain, prep);
    if (!days) return null;
    const hz = computeArrayHorizon(terrain, arr0);
    const shifts = prep?.data.timezone ? dstShiftsByMonth(prep.data.timezone, prep.data.year > 0 ? prep.data.year : 2025) : null;
    let idealMeanDay: number[][] | null = null;
    if (prep) {
      const idealDays = buildProductionDays(analyses.map((a) => a.ideal ?? a), pvArrays, terrain, null);
      if (idealDays) idealMeanDay = meanDayOf(idealDays);
    }
    return {
      meanDay: meanDayOf(days),
      sunGrid: computeSunGrid(arr0, hz.horizonAnglesRad, shifts),
      idealMeanDay,
      horizon: { name: arr0.name, lat: arr0.lat, angles: hz.horizonAnglesRad },
    };
  }, [terrain, pvArrays, selectedArrayId, weatherSettings, getCachedPvAnalysis, dayOfYear, hour]);

  const pvComparisonSummary = useMemo<PvComparisonSummary | null>(() => {
    if (baselinePvAnalyses.length === 0 || pvAnalyses.length === 0) return null;
    const sumAnnual = (list: SolarPanelArrayAnalysis[]) =>
      list.reduce((acc, item) => acc + item.annualKwh, 0);
    const sumToday = (list: SolarPanelArrayAnalysis[]) =>
      list.reduce((acc, item) => acc + item.todayKwh, 0);
    const sumMonths = (list: SolarPanelArrayAnalysis[], indices: number[]) =>
      list.reduce(
        (acc, item) =>
          acc + indices.reduce((mAcc, mIdx) => mAcc + (item.monthlyKwh[mIdx] ?? 0), 0),
        0
      );

    return {
      annualDeltaKwh: sumAnnual(pvAnalyses) - sumAnnual(baselinePvAnalyses),
      todayDeltaKwh: sumToday(pvAnalyses) - sumToday(baselinePvAnalyses),
      winterDeltaKwh: sumMonths(pvAnalyses, [11, 0, 1]) - sumMonths(baselinePvAnalyses, [11, 0, 1]),
      summerDeltaKwh: sumMonths(pvAnalyses, [5, 6, 7]) - sumMonths(baselinePvAnalyses, [5, 6, 7]),
      decDeltaKwh: sumMonths(pvAnalyses, [11]) - sumMonths(baselinePvAnalyses, [11]),
      junDeltaKwh: sumMonths(pvAnalyses, [5]) - sumMonths(baselinePvAnalyses, [5]),
    };
  }, [pvAnalyses, baselinePvAnalyses]);

  const handleSelectDateTime = useCallback((doy: number, h: number) => {
    setIsPlaying(false);
    setDayOfYear(doy);
    setHour(h);
  }, []);

  const hasRightPanelOpen = Boolean(
    pointAnalysis || pvAnalyses.length > 0 || activeAnalysisTab === 'pv'
  );

  return (
    <div className="w-full h-dvh flex flex-col bg-slate-100 overflow-hidden">
      <TopSolarBar
        dayOfYear={dayOfYear}
        hour={hour}
        isPlaying={isPlaying}
        solarPosition={solarPosition}
        t={t}
        onChangeDay={(doy) => {
          setIsPlaying(false);
          setDayOfYear(doy);
        }}
        onChangeHour={(h) => {
          setIsPlaying(false);
          setHour(h);
        }}
        onTogglePlay={() => setIsPlaying((p) => !p)}
        onSelectLocation={handleNavigate}
      />

      <main className="relative flex-1 w-full h-full overflow-hidden">
        <SolarTerrainViewport
          centerLat={INITIAL_LAT}
          centerLon={INITIAL_LON}
          zoom={INITIAL_ZOOM}
          activePlaceLabel={activePlaceLabel}
          targetRequest={targetRequest}
          viewMode3D={viewMode3D}
          verticalExaggeration={verticalExaggeration}
          basemapStyle={basemapStyle}
          terrain={terrain}
          solarPosition={solarPosition}
          dayOfYear={dayOfYear}
          solarOverlayMode={solarOverlayMode}
          showElevationPoints={showElevationPoints}
          showLiveShadow={showLiveShadow}
          showCalcGrid={showCalcGrid}
          overlayOpacity={overlayOpacity}
          selectedPoint={selectedPoint}
          workspaceMode={workspaceMode}
          pvArrays={pvArrays}
          selectedArrayId={selectedArrayId}
          movingArrayId={movingArrayId}
          isPlacingPv={isPlacingPv}
          pvGhostTemplate={pvDraft}
          minAnalysisZoom={MIN_ANALYSIS_ZOOM}
          controlsCollapsed={controlsCollapsed}
          hasRightPanelOpen={hasRightPanelOpen}
          t={t}
          onCameraChange={handleCameraChange}
          onSelectPoint={handleSelectPoint}
          onPlaceOrMoveArray={createOrPlaceArrayAt}
          onCancelPlaceGhost={() => setIsPlacingPv(false)}
          onSelectArray={handleSelectArray}
          onUpdateArrayById={handleUpdateArrayById}
          onPvAdjustStart={handlePvAdjustStart}
          onPvAdjustEnd={handlePvAdjustEnd}
          pvComparisonSummary={pvComparisonSummary}
          isAdjustingPv={isAdjustingPv}
          onAnnualBakeProgress={setAnnualBakeProgress}
          areaBounds={calcArea}
          weatherCells={weatherCellOutlines}
          weatherMapInput={solarOverlayMode === 'weather' && weatherSettings.mode === 'weather' ? weatherMapInput : null}
          onWeatherMapInfo={setWeatherMapInfo}
          hoverWeatherLabel={weatherTexts(locale).hoverWeatherIrr}
          registerCapture={registerMapCapture}
          isDrawingArea={isDrawingArea}
          onAreaDrawn={handleAreaDrawn}
          onCancelDrawArea={handleCancelDrawArea}
          compact={isCompact}
        />

        <MapControlsPanel
          compact={isCompact}
          collapsed={controlsCollapsed}
          onToggleCollapsed={() => setControlsCollapsed((c) => !c)}
          locale={locale}
          onChangeLocale={handleChangeLocale}
          t={t}
          workspaceMode={workspaceMode}
          onChangeWorkspaceMode={handleChangeWorkspaceMode}
          currentZoom={cameraState.zoom}
          minAnalysisZoom={MIN_ANALYSIS_ZOOM}
          activePlaceLabel={activePlaceLabel}
          onSelectPreset={(preset) =>
            handleNavigate(preset.lat, preset.lon, preset.zoom, preset.name)
          }
          downloadEstimate={downloadEstimate}
          basemapStyle={basemapStyle}
          onChangeBasemap={setBasemapStyle}
          viewMode3D={viewMode3D}
          onToggleViewMode3D={setViewMode3D}
          verticalExaggeration={verticalExaggeration}
          onChangeVertExag={setVerticalExaggeration}
          resolutionMeters={resolutionMeters}
          onChangeResolution={setResolutionMeters}
          terrain={terrain}
          isDownloading={isDownloading}
          downloadProgress={downloadProgress}
          calcArea={calcArea}
          isDrawingArea={isDrawingArea}
          onToggleDrawArea={handleToggleDrawArea}
          onClearArea={handleClearArea}
          cachedTileCount={cachedTileCount}
          cacheUsageMb={cacheUsageMb}
          onClearCache={handleClearCache}
          downloadError={downloadError}
          onDownloadTerrain={handleDownloadTerrain}
          onZoomToMinAnalysis={handleZoomToMinAnalysis}
          solarOverlayMode={solarOverlayMode}
          onChangeSolarOverlay={setSolarOverlayMode}
          showElevationPoints={showElevationPoints}
          onToggleElevationPoints={() => setShowElevationPoints((v) => !v)}
          showLiveShadow={showLiveShadow}
          onToggleLiveShadow={() => setShowLiveShadow((v) => !v)}
          showCalcGrid={showCalcGrid}
          onToggleCalcGrid={() => setShowCalcGrid((v) => !v)}
          overlayOpacity={overlayOpacity}
          onChangeOverlayOpacity={setOverlayOpacity}
          annualBakeProgress={annualBakeProgress}
          pvArrays={pvArrays}
          selectedArrayId={selectedArrayId}
          movingArrayId={movingArrayId}
          isPlacingPv={isPlacingPv}
          pvDraft={pvDraft}
          projectSlot={
            <ProjectSection
              locale={locale}
              hasTerrain={!!terrain}
              onSave={handleSaveProject}
              onLoad={handleLoadProject}
            />
          }
          weatherSettings={weatherSettings}
          weatherLocation={weatherLocation}
          weatherMapStatus={terrainWeatherEntry?.status ?? 'loading'}
          weatherMapInfo={weatherMapInfo}
          terrainWeatherCell={terrain ? weatherCell(terrain.centerLat, terrain.centerLon) : null}
          onDownloadTerrainWeather={() => {
            if (terrain) requestWeather(terrain.centerLat, terrain.centerLon, weatherSettings.year, weatherSettings.model, true);
          }}
          onChangeWeatherSettings={(patch) => setWeatherSettings((prev) => ({ ...prev, ...patch }))}
          onTogglePlaceGhost={handleTogglePlaceGhost}
          onUpdatePvDraft={(patch) => setPvDraft((prev) => ({ ...prev, ...patch }))}
          onUpdateSelectedArray={handleUpdateSelectedArray}
          onSelectArray={handleSelectArray}
          onAddArrayAtCenter={handleAddArrayAtCenter}
          onToggleMoveArray={handleToggleMoveArray}
          onDeleteArray={handleDeleteArray}
          onPvAdjustStart={handlePvAdjustStart}
          onPvAdjustEnd={handlePvAdjustEnd}
          onPvSnapshotForStep={handlePvSnapshotForStep}
        />

        {/* Compact layout: after drawing an area, offer the download without reopening the sheet */}
        {isCompact &&
          controlsCollapsed &&
          calcArea &&
          !isDrawingArea &&
          !isDownloading &&
          !(terrain && sameBounds(terrain.viewBoundsMerc, calcArea)) && (
            <div className="absolute top-14 left-1/2 -translate-x-1/2 z-40 w-[min(26rem,calc(100%-1rem))] flex items-center gap-1.5 bg-white border border-slate-200 rounded-xl shadow-md p-1.5">
              <button
                type="button"
                onClick={handleDownloadTerrain}
                className="flex-1 h-10 px-3 bg-sky-600 active:bg-sky-700 text-white text-xs font-semibold rounded-lg flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4" />
                <span>{terrain ? t.redownloadTerrainArea : t.downloadTerrainArea}</span>
              </button>
              <button
                type="button"
                onClick={handleClearArea}
                aria-label={t.clearAreaBtn}
                title={t.clearAreaBtn}
                className="h-10 w-10 shrink-0 flex items-center justify-center rounded-lg border border-slate-200 text-slate-600 active:bg-slate-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

        {/* Compact layout: progress stays visible even while the controls are folded away */}
        {isCompact && controlsCollapsed && (isDownloading || annualBakeProgress.active) && (
          <div className="absolute top-14 left-1/2 -translate-x-1/2 z-40 w-[min(22rem,calc(100%-1rem))] bg-white border border-slate-200 rounded-xl shadow-md px-3 py-2">
            {isDownloading ? (
              <ProgressBar
                value={downloadProgress.fraction}
                label={
                  downloadProgress.phase === 'mosaic'
                    ? t.processingMosaic
                    : downloadProgress.phase === 'smoothing'
                    ? t.processingSmoothing
                    : t.downloadingDem(downloadProgress.loaded, downloadProgress.total)
                }
                detail={`${Math.round(downloadProgress.fraction * 100)}%`}
              />
            ) : (
              <ProgressBar
                value={
                  annualBakeProgress.stage === 'cache'
                    ? 0
                    : annualBakeProgress.step / annualBakeProgress.total
                }
                label={
                  annualBakeProgress.stage === 'cache'
                    ? t.annualCacheLookup
                    : t.bakingAnnualProgress(annualBakeProgress.step, annualBakeProgress.total)
                }
              />
            )}
          </div>
        )}

        <PointSolarPanel
          compact={isCompact}
          hidden={isCompact && !controlsCollapsed}
          analysis={pointAnalysis}
          getReportExtras={getReportExtras}
          getSunData={getSunData}
          weatherOn={weatherSettings.mode === 'weather'}
          onToggleWeather={() =>
            setWeatherSettings((prev) => ({ ...prev, mode: prev.mode === 'weather' ? 'ideal' : 'weather' }))
          }
          weatherAnalysis={weatherSettings.mode === 'weather' ? pointWeather : null}
          weatherMissingHint={weatherSettings.mode === 'weather' && !pointWeather && pointWeatherEntry?.status !== 'loading'}
          pvAnalyses={pvAnalyses}
          baselinePvAnalyses={baselinePvAnalyses}
          comparisonSummary={pvComparisonSummary}
          isAdjustingPv={isAdjustingPv}
          isBaselinePinned={isBaselinePinned}
          onFreezeBaseline={handleFreezeBaseline}
          onTogglePinBaseline={handleTogglePinBaseline}
          onResetBaselineToCurrent={handleResetBaselineToCurrent}
          onClearBaseline={handleClearBaseline}
          activeTab={activeAnalysisTab}
          onChangeTab={setActiveAnalysisTab}
          selectedArrayId={selectedArrayId}
          onSelectArray={handleSelectArray}
          hasTerrain={Boolean(terrain)}
          dayOfYear={dayOfYear}
          hour={hour}
          heightOffsetMeters={heightOffsetMeters}
          onChangeHeightOffset={setHeightOffsetMeters}
          onSelectDateTime={handleSelectDateTime}
          onClosePoint={() => setSelectedPoint(null)}
          locale={locale}
          t={t}
        />
      </main>
    </div>
  );
}
