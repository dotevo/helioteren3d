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
import { downloadTerrainForViewport, estimateTerrainDownload } from './utils/terrainLoader';

const MIN_ANALYSIS_ZOOM = 11;
const INITIAL_LAT = 49.275;
const INITIAL_LON = 19.955;
const INITIAL_ZOOM = 12.4;
const INITIAL_PLACE_LABEL = 'Zakopane · Tatry';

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
  const [controlsCollapsed, setControlsCollapsed] = useState<boolean>(false);

  // Terrain DEM Download State
  const [resolutionMeters, setResolutionMeters] = useState<TerrainResolutionOption>(100);
  const [terrain, setTerrain] = useState<TerrainDataset | null>(null);
  const [isDownloading, setIsDownloading] = useState<boolean>(false);
  const [downloadProgress, setDownloadProgress] = useState<{ loaded: number; total: number }>({
    loaded: 0,
    total: 0,
  });
  const [downloadError, setDownloadError] = useState<string | null>(null);

  // GPU Overlay Layers + Annual Solar Mode
  const [solarOverlayMode, setSolarOverlayMode] = useState<SolarOverlayMode>('none');
  const [showElevationPoints, setShowElevationPoints] = useState<boolean>(false);
  const [showLiveShadow, setShowLiveShadow] = useState<boolean>(true);
  const [showCalcGrid, setShowCalcGrid] = useState<boolean>(true);
  const [overlayOpacity, setOverlayOpacity] = useState<number>(0.62);
  const [annualBakeProgress, setAnnualBakeProgress] = useState<{
    active: boolean;
    step: number;
    total: number;
  }>({ active: false, step: 0, total: 12 });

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
    groundAlbedoMode: 'auto',
  });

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

  const downloadEstimate = useMemo(
    () => estimateTerrainDownload(cameraState.viewBoundsMerc, resolutionMeters),
    [cameraState.viewBoundsMerc, resolutionMeters]
  );

  const handleDownloadTerrain = useCallback(async () => {
    if (cameraState.zoom < MIN_ANALYSIS_ZOOM) return;
    setIsDownloading(true);
    setDownloadError(null);
    setDownloadProgress({ loaded: 0, total: 1 });
    try {
      const bounds: MercatorBounds = cameraState.viewBoundsMerc;
      const dataset = await downloadTerrainForViewport(
        bounds,
        resolutionMeters,
        (loaded, total) => setDownloadProgress({ loaded, total })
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
  }, [cameraState.zoom, cameraState.viewBoundsMerc, resolutionMeters, selectedPoint, t.demFetchError]);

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

  const getCachedPvAnalysis = useCallback(
    (
      dataset: TerrainDataset,
      arr: SolarPanelArray,
      doy: number,
      activeHr: number
    ): SolarPanelArrayAnalysis => {
      const cacheKey = `${dataset.id}:${doy}:${activeHr.toFixed(3)}`;
      const cached = pvAnalysisCacheRef.current.get(arr);
      if (cached && cached.key === cacheKey) {
        return cached.analysis;
      }
      const analysis = analyzeSolarPanelArray(dataset, arr, doy, activeHr);
      pvAnalysisCacheRef.current.set(arr, { key: cacheKey, analysis });
      return analysis;
    },
    []
  );

  // Compute monthly, hourly & instantaneous yield for all placed PV panel arrays
  const pvAnalyses = useMemo(() => {
    if (!terrain || pvArrays.length === 0) return [];
    return pvArrays.map((arr) => getCachedPvAnalysis(terrain, arr, dayOfYear, hour));
  }, [terrain, pvArrays, dayOfYear, hour, getCachedPvAnalysis]);

  // Frozen baseline analyses for live visual comparison while adjusting angles/positions
  const baselinePvAnalyses = useMemo(() => {
    if (!terrain || !baselinePvArrays || baselinePvArrays.length === 0) return [];
    return baselinePvArrays.map((arr) => getCachedPvAnalysis(terrain, arr, dayOfYear, hour));
  }, [terrain, baselinePvArrays, dayOfYear, hour, getCachedPvAnalysis]);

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
    <div className="w-screen h-screen flex flex-col bg-slate-100 overflow-hidden">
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
        />

        <MapControlsPanel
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

        <PointSolarPanel
          analysis={pointAnalysis}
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
