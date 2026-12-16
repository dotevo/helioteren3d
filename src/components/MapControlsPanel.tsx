import { PvOptimize } from './PvOptimize';
import { useRef, useState, type ReactNode } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Globe,
  Grid,
  Layers,
  LineChart as LineChartIcon,
  MapPin,
  Mountain,
  Move,
  Plus,
  SquareDashedMousePointer,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import type {
  BakeProgress,
  BasemapStyle,
  GroundAlbedoMode,
  Locale,
  LocationPreset,
  MercatorBounds,
  SolarOverlayMode,
  SolarPanelArray,
  SolarPanelType,
  TerrainDataset,
  TerrainResolutionOption,
  WorkspaceMode,
} from '../types/solar';
import type { TerrainBuildProgress, TerrainDownloadEstimate } from '../utils/terrainLoader';
import { MAX_PANEL_FILE_CHARS } from '../utils/panelModel';
import {
  DEFAULT_PANEL_ID,
  getPanelModel,
  importPanelModelText,
  removeUserPanelModel,
  usePanelRegistry,
} from '../utils/panelRegistry';
import { PanelModelDialog } from './PanelModelDialog';
import type { MountPresetId } from '../utils/mounting';
import { MountControls } from './MountControls';
import { WeatherSection, type WeatherLocation } from './WeatherSection';
import { weatherTexts } from '../i18n/weatherI18n';
import type { WeatherSettings } from '../utils/weatherSettings';
import { ProgressBar } from './ProgressBar';
import { LOCATION_PRESETS } from './TopSolarBar';

export interface PvDraftSettings {
  name: string;
  heightAboveGroundM: number;
  tiltDeg: number;
  azimuthDeg: number;
  powerKwp: number;
  panelRows: number;
  panelCols: number;
  panelType: SolarPanelType;
  panelParams?: Record<string, number>;
  tempOffsetC?: number;
  mountPreset?: MountPresetId;
  mountHeatRiseC?: number;
  mountU1?: number;
  groundAlbedoMode: GroundAlbedoMode;
}

interface MapControlsPanelProps {
  /** Project save/load block (rendered above the data sections). */
  projectSlot?: ReactNode;
  /** Compact (phone/tablet) layout: bottom sheet instead of a left sidebar. */
  compact: boolean;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  locale: Locale;
  onChangeLocale: (locale: Locale) => void;
  t: TranslationDict;
  workspaceMode: WorkspaceMode;
  onChangeWorkspaceMode: (mode: WorkspaceMode) => void;
  currentZoom: number;
  minAnalysisZoom: number;
  activePlaceLabel: string;
  onSelectPreset: (preset: LocationPreset) => void;
  downloadEstimate: TerrainDownloadEstimate;
  basemapStyle: BasemapStyle;
  onChangeBasemap: (style: BasemapStyle) => void;
  viewMode3D: boolean;
  onToggleViewMode3D: (is3D: boolean) => void;
  verticalExaggeration: number;
  onChangeVertExag: (val: number) => void;
  resolutionMeters: TerrainResolutionOption;
  onChangeResolution: (res: TerrainResolutionOption) => void;
  terrain: TerrainDataset | null;
  isDownloading: boolean;
  downloadProgress: TerrainBuildProgress;
  calcArea: MercatorBounds | null;
  isDrawingArea: boolean;
  onToggleDrawArea: () => void;
  onClearArea: () => void;
  cachedTileCount: number | null;
  cacheUsageMb: number | null;
  onClearCache: () => void;
  downloadError: string | null;
  onDownloadTerrain: () => void;
  onZoomToMinAnalysis: () => void;
  solarOverlayMode: SolarOverlayMode;
  onChangeSolarOverlay: (mode: SolarOverlayMode) => void;
  showElevationPoints: boolean;
  onToggleElevationPoints: () => void;
  showLiveShadow: boolean;
  onToggleLiveShadow: () => void;
  showCalcGrid: boolean;
  onToggleCalcGrid: () => void;
  overlayOpacity: number;
  onChangeOverlayOpacity: (val: number) => void;
  annualBakeProgress: BakeProgress;

  // PV Builder Props
  pvArrays: SolarPanelArray[];
  selectedArrayId: string | null;
  movingArrayId: string | null;
  isPlacingPv: boolean;
  pvDraft: PvDraftSettings;
  weatherSettings: WeatherSettings;
  weatherLocation: WeatherLocation;
  weatherMapStatus: 'loading' | 'ready' | 'error' | 'missing';
  weatherMapInfo: { minKwh: number; maxKwh: number; openSkyKwh: number } | null;
  terrainWeatherCell: { lat: number; lon: number } | null;
  onDownloadTerrainWeather: () => void;
  onChangeWeatherSettings: (patch: Partial<WeatherSettings>) => void;
  onTogglePlaceGhost: () => void;
  onUpdatePvDraft: (patch: Partial<PvDraftSettings>) => void;
  onUpdateSelectedArray: (patch: Partial<SolarPanelArray>) => void;
  onSelectArray: (id: string | null) => void;
  onAddArrayAtCenter: () => void;
  onToggleMoveArray: (id: string) => void;
  onDeleteArray: (id: string) => void;
  onPvAdjustStart?: () => void;
  onPvAdjustEnd?: () => void;
  onPvSnapshotForStep?: (onlyIfEmpty?: boolean) => void;
}

const LOCALES: Array<{ id: Locale; label: string; title: string }> = [
  { id: 'pl', label: 'PL', title: 'Polski' },
  { id: 'en', label: 'EN', title: 'English' },
  { id: 'eo', label: 'EO', title: 'Esperanto' },
];

export function MapControlsPanel({
  compact,
  collapsed,
  onToggleCollapsed,
  locale,
  onChangeLocale,
  t,
  workspaceMode,
  onChangeWorkspaceMode,
  currentZoom,
  minAnalysisZoom,
  activePlaceLabel,
  onSelectPreset,
  downloadEstimate,
  basemapStyle,
  onChangeBasemap,
  viewMode3D,
  onToggleViewMode3D,
  verticalExaggeration,
  onChangeVertExag,
  resolutionMeters,
  onChangeResolution,
  terrain,
  isDownloading,
  downloadProgress,
  calcArea,
  isDrawingArea,
  onToggleDrawArea,
  onClearArea,
  cachedTileCount,
  cacheUsageMb,
  projectSlot,
  onClearCache,
  downloadError,
  onDownloadTerrain,
  onZoomToMinAnalysis,
  solarOverlayMode,
  onChangeSolarOverlay,
  showElevationPoints,
  onToggleElevationPoints,
  showLiveShadow,
  onToggleLiveShadow,
  showCalcGrid,
  onToggleCalcGrid,
  overlayOpacity,
  onChangeOverlayOpacity,
  annualBakeProgress,
  pvArrays,
  selectedArrayId,
  movingArrayId,
  isPlacingPv,
  pvDraft,
  weatherSettings,
  weatherLocation,
  weatherMapStatus,
  weatherMapInfo,
  terrainWeatherCell,
  onDownloadTerrainWeather,
  onChangeWeatherSettings,
  onTogglePlaceGhost,
  onUpdatePvDraft,
  onUpdateSelectedArray,
  onSelectArray,
  onAddArrayAtCenter,
  onToggleMoveArray,
  onDeleteArray,
  onPvAdjustStart,
  onPvAdjustEnd,
  onPvSnapshotForStep,
}: MapControlsPanelProps) {
  // A drawn area can be downloaded from any zoom; the visible-map mode needs a close-up view.
  const zoomReady = currentZoom >= minAnalysisZoom || Boolean(calcArea);

  const downloadFraction = downloadProgress.fraction;
  const downloadPhaseLabel =
    downloadProgress.phase === 'mosaic'
      ? t.processingMosaic
      : downloadProgress.phase === 'smoothing'
      ? t.processingSmoothing
      : t.downloadingDem(downloadProgress.loaded, downloadProgress.total);
  const selectedArray = selectedArrayId
    ? pvArrays.find((a) => a.id === selectedArrayId) ?? null
    : null;

  const activePvParams = selectedArray ?? pvDraft;
  const handlePvParamChange = (patch: Partial<PvDraftSettings>) => {
    if (selectedArray) {
      onUpdateSelectedArray(patch);
    } else {
      onUpdatePvDraft(patch);
    }
  };

  const { models: panelModels } = usePanelRegistry();
  const activePanelModel = getPanelModel(activePvParams.panelType);
  const [panelDialogOpen, setPanelDialogOpen] = useState(false);
  const [panelImportMsg, setPanelImportMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const panelFileInputRef = useRef<HTMLInputElement>(null);

  const handleSelectPanelModel = (id: string) => {
    if (selectedArray) onPvSnapshotForStep?.(false);
    handlePvParamChange({ panelType: id, panelParams: {} });
  };

  const handleImportPanelFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_PANEL_FILE_CHARS * 4) {
      setPanelImportMsg({
        ok: false,
        text: `${t.pvPanelImportError}> ${MAX_PANEL_FILE_CHARS / 1024} kB`,
      });
      return;
    }
    try {
      const result = importPanelModelText(await file.text());
      if (result.ok) {
        setPanelImportMsg({ ok: true, text: `${t.pvPanelImported}${result.model.name}` });
        handleSelectPanelModel(result.model.id);
      } else {
        setPanelImportMsg({ ok: false, text: `${t.pvPanelImportError}${result.error}` });
      }
    } catch {
      setPanelImportMsg({ ok: false, text: `${t.pvPanelImportError}?` });
    }
  };

  if (collapsed && compact) {
    return (
      <button
        type="button"
        onClick={onToggleCollapsed}
        aria-label={t.expandPanel}
        className="absolute left-2 top-2 z-20 h-10 px-3 bg-white border border-slate-200 rounded-xl shadow-md flex items-center gap-2 text-xs font-semibold text-slate-800 active:bg-slate-50"
      >
        <Layers className="w-4 h-4 text-sky-600" />
        <span>{t.expandPanel}</span>
      </button>
    );
  }

  if (collapsed) {
    return (
      <div className="absolute left-4 top-4 z-20 flex flex-col gap-2">
        <button
          type="button"
          onClick={onToggleCollapsed}
          className="h-10 px-3 bg-white border border-slate-200 rounded-xl shadow-sm flex items-center gap-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors"
        >
          <Layers className="w-4 h-4 text-sky-600" />
          <span>{t.expandPanel}</span>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>

        {/* Side Language Selector always accessible when sidebar is collapsed */}
        <div
          className="bg-white border border-slate-200 rounded-xl p-1 shadow-sm flex items-center gap-0.5 self-start"
          title={t.languageLabel}
        >
          <Globe className="w-3.5 h-3.5 text-slate-400 mx-1.5" />
          {LOCALES.map((loc) => (
            <button
              key={loc.id}
              type="button"
              title={loc.title}
              onClick={() => onChangeLocale(loc.id)}
              className={`px-2 py-1 text-[11px] font-mono font-semibold rounded-lg transition-colors ${
                locale === loc.id
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {loc.label}
            </button>
          ))}
        </div>
      </div>
    );
  }

  const basemapOptions: Array<{ id: BasemapStyle; label: string }> = [
    { id: 'osm', label: t.basemapOptions.osm },
    { id: 'osm_mono', label: t.basemapOptions.osm_mono },
    { id: 'topo', label: t.basemapOptions.topo },
    { id: 'satellite', label: t.basemapOptions.satellite },
  ];

  const resolutionOptions: Array<{ value: TerrainResolutionOption; label: string; hint: string }> = [
    { value: 25, label: '25 m', hint: t.resHints.r25 },
    { value: 50, label: '50 m', hint: t.resHints.r50 },
    { value: 100, label: '100 m', hint: t.resHints.r100 },
    { value: 200, label: '200 m', hint: t.resHints.r200 },
  ];

  const quickAzimuths = [
    { label: t.pvQuickDirs.E, deg: 90 },
    { label: t.pvQuickDirs.SE, deg: 135 },
    { label: t.pvQuickDirs.S, deg: 180 },
    { label: t.pvQuickDirs.SW, deg: 225 },
    { label: t.pvQuickDirs.W, deg: 270 },
  ];

  return (
    <aside
      className={`absolute z-30 bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden ${
        compact
          ? 'inset-x-2 bottom-2 max-h-[72%] shadow-xl'
          : 'left-4 top-4 bottom-16 z-20 w-[356px] max-w-[calc(100vw-2rem)] shadow-sm'
      }`}
    >
      {/* Header with Mode Tabs & Dedicated Language Switcher */}
      <div className="px-3.5 py-2.5 border-b border-slate-200 space-y-2 shrink-0">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 pt-0.5">
            <Mountain className="w-4 h-4 text-sky-600 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-900 leading-snug">{t.panelTitle}</h2>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              Z {currentZoom.toFixed(1)}
            </span>
            <button
              type="button"
              onClick={onToggleCollapsed}
              title={t.collapsePanel}
              className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
            >
              {compact ? <ChevronDown className="w-5 h-5" /> : <ChevronLeft className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Full-Width Workspace Mode Switcher */}
        <div className="grid grid-cols-2 gap-1 p-0.5 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => onChangeWorkspaceMode('inspect')}
            className={`px-2 py-1.5 text-[11px] font-semibold rounded-md transition-colors text-center leading-tight ${
              workspaceMode === 'inspect'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.modeInspect}
          </button>
          <button
            type="button"
            onClick={() => onChangeWorkspaceMode('build_pv')}
            className={`px-2 py-1.5 text-[11px] font-semibold rounded-md transition-colors text-center leading-tight ${
              workspaceMode === 'build_pv'
                ? 'bg-amber-500 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.modeBuildPv}
          </button>
        </div>

        {/* Language Selector Row */}
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
            <Globe className="w-3.5 h-3.5 text-slate-400" />
            <span>{t.languageLabel}</span>
          </div>
          <div
            className="flex items-center bg-slate-100 p-0.5 rounded-lg shrink-0"
            title={t.languageLabel}
          >
            {LOCALES.map((loc) => (
              <button
                key={loc.id}
                type="button"
                title={loc.title}
                onClick={() => onChangeLocale(loc.id)}
                className={`px-2 py-0.5 text-[10px] font-mono font-semibold rounded-md transition-colors ${
                  locale === loc.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {loc.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 space-y-3.5">
        {/* PV Builder Section (Shown prominently when in build_pv mode, or when arrays exist) */}
        {workspaceMode === 'build_pv' && (
          <>
            <section className="space-y-2.5 bg-amber-50/55 border border-amber-200 rounded-xl p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-amber-950">{t.pvBuilderTitle}</span>
              </div>

              {/* Sims-style Ghost Placement Trigger */}
              <div className="grid grid-cols-1 gap-1.5">
                <button
                  type="button"
                  onClick={onTogglePlaceGhost}
                  className={`w-full min-h-8 py-1.5 px-2.5 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 text-center leading-tight transition-colors ${
                    isPlacingPv
                      ? 'bg-slate-900 text-white hover:bg-slate-800'
                      : 'bg-amber-600 hover:bg-amber-700 text-white'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>{isPlacingPv ? t.pvCancelGhostBtn : t.pvPlaceGhostBtn}</span>
                </button>
              </div>

              <div className="text-[11px] text-amber-900/90 leading-snug">
                {selectedArray ? t.pvGizmoHint : t.pvPlacementHint}
              </div>

              {/* Array Name & Power */}
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-600 block">{t.pvArrayName}</span>
                  <input
                    type="text"
                    value={activePvParams.name}
                    onChange={(e) => handlePvParamChange({ name: e.target.value })}
                    className="w-full h-7 px-2 text-xs bg-white border border-slate-200 rounded-md text-slate-900"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-600 block">{t.pvPowerKwp}</span>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={0.5}
                      max={100}
                      step={0.5}
                      value={activePvParams.powerKwp}
                      onFocus={() => selectedArray && onPvSnapshotForStep?.(true)}
                      onChange={(e) =>
                        handlePvParamChange({
                          powerKwp: Math.max(0.5, Math.min(100, Number(e.target.value) || 1)),
                        })
                      }
                      className="w-full h-7 px-2 text-xs font-mono bg-white border border-slate-200 rounded-md text-slate-900 tabular-nums"
                    />
                    <span className="text-[10px] font-mono text-slate-500">kWp</span>
                  </div>
                </label>
              </div>

              {/* Panel model list (built-in presets + models loaded from JSON files) */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-600 block">{t.pvPanelTypeLabel}</span>
                  <button
                    type="button"
                    onClick={() => panelFileInputRef.current?.click()}
                    className="h-6 px-1.5 text-[10px] font-semibold rounded border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 flex items-center gap-1"
                  >
                    <Upload className="w-3 h-3" />
                    {t.pvPanelImportBtn}
                  </button>
                  <input
                    ref={panelFileInputRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(e) => {
                      void handleImportPanelFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </div>
                <div
                  role="radiogroup"
                  aria-label={t.pvPanelTypeLabel}
                  className="max-h-48 overflow-y-auto rounded-md border border-slate-200 bg-white divide-y divide-slate-100"
                >
                  {panelModels.map((m) => {
                    const isActive = activePanelModel.id === m.id;
                    const bif = m.params.bifaciality?.value ?? 0;
                    const gamma = m.params.gamma?.value;
                    const meta = [
                      m.module?.wp ? `${m.module.wp} Wp` : null,
                      bif > 0 ? `bifac. ${Math.round(bif * 100)}%` : null,
                      gamma !== undefined ? `γ ${gamma}%/°C` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ');
                    return (
                      <div
                        key={m.id}
                        className={`flex items-center gap-2 px-2 py-1.5 ${
                          isActive ? 'bg-slate-900 text-white' : 'bg-white text-slate-800'
                        }`}
                      >
                        <button
                          type="button"
                          role="radio"
                          aria-checked={isActive}
                          onClick={() => handleSelectPanelModel(m.id)}
                          className="flex-1 min-w-0 flex items-center gap-2 text-left"
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/40"
                            style={{ backgroundColor: m.visual?.color ?? '#94a3b8' }}
                          />
                          <span className="min-w-0">
                            <span className="block text-[11px] font-semibold leading-tight break-words">
                              {m.name}
                              {!m.builtin && (
                                <span
                                  className={`ml-1 px-1 rounded text-[9px] font-mono ${
                                    isActive ? 'bg-white/20' : 'bg-cyan-50 text-cyan-800'
                                  }`}
                                >
                                  {t.pvPanelCustomTag}
                                </span>
                              )}
                            </span>
                            {meta && (
                              <span
                                className={`block text-[9.5px] font-mono leading-tight ${
                                  isActive ? 'text-slate-300' : 'text-slate-500'
                                }`}
                              >
                                {meta}
                              </span>
                            )}
                          </span>
                        </button>
                        {isActive && (
                          <button
                            type="button"
                            onClick={() => setPanelDialogOpen(true)}
                            title={t.pvPanelDetailsBtn}
                            className="h-7 px-2 shrink-0 text-[10px] font-semibold rounded-md bg-white text-slate-900 hover:bg-slate-100 flex items-center gap-1"
                          >
                            <LineChartIcon className="w-3.5 h-3.5" />
                            {t.pvPanelDetailsBtn}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
                {panelImportMsg && (
                  <p
                    className={`text-[10px] leading-snug break-words ${
                      panelImportMsg.ok ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {panelImportMsg.text}
                  </p>
                )}
                {(activePvParams.tempOffsetC ?? 0) !== 0 && (
                  <p className="text-[10px] text-amber-700 font-mono">
                    {t.pvArrayTempShift} {(activePvParams.tempOffsetC ?? 0) > 0 ? '+' : ''}
                    {activePvParams.tempOffsetC} °C
                  </p>
                )}
              </div>

              {panelDialogOpen && (
                <PanelModelDialog
                  model={activePanelModel}
                  locale={locale}
                  t={t}
                  onClose={() => setPanelDialogOpen(false)}
                  params={activePvParams.panelParams}
                  tempOffsetC={activePvParams.tempOffsetC ?? 0}
                  onChangeParam={(name, value) =>
                    handlePvParamChange({
                      panelParams: { ...(activePvParams.panelParams ?? {}), [name]: value },
                    })
                  }
                  onChangeTempOffset={(value) => handlePvParamChange({ tempOffsetC: value })}
                  onResetParams={() => {
                    if (selectedArray) onPvSnapshotForStep?.(false);
                    handlePvParamChange({ panelParams: {}, tempOffsetC: 0 });
                  }}
                  onDeleteModel={
                    activePanelModel.builtin
                      ? undefined
                      : () => {
                          removeUserPanelModel(activePanelModel.id);
                          handlePvParamChange({ panelType: DEFAULT_PANEL_ID, panelParams: {} });
                          setPanelDialogOpen(false);
                        }
                  }
                  onAdjustStart={selectedArray ? onPvAdjustStart : undefined}
                  onAdjustEnd={selectedArray ? onPvAdjustEnd : undefined}
                  terrain={terrain}
                  array={selectedArray ?? null}
                />
              )}

              <div className="space-y-1.5 rounded-lg border border-slate-200 bg-white/70 p-2">
                <MountControls
                  tx={weatherTexts(locale)}
                  mount={activePvParams}
                  onChange={(patch) => {
                    if (selectedArray) onPvSnapshotForStep?.(false);
                    handlePvParamChange(patch);
                  }}
                  onAdjustStart={selectedArray ? onPvAdjustStart : undefined}
                  onAdjustEnd={selectedArray ? onPvAdjustEnd : undefined}
                />
                {weatherSettings.mode === 'weather' && (
                  <p className="text-[10px] text-slate-600">
                    {weatherTexts(locale).pvBadge(weatherSettings.year)}
                  </p>
                )}
              </div>

              {/* Ground Surface Albedo (shown when bifacial panel type is selected) */}
              {(
                <div className="space-y-1">
                  <span className="text-[11px] text-slate-600 block">{t.pvGroundAlbedoLabel}</span>
                  <div className="grid grid-cols-2 gap-1">
                    {(['auto', 'grass', 'gravel', 'snow'] as const).map((alb) => {
                      const isActive = (activePvParams.groundAlbedoMode ?? 'auto') === alb;
                      return (
                        <button
                          key={alb}
                          type="button"
                          onClick={() => {
                            if (selectedArray) onPvSnapshotForStep?.(false);
                            handlePvParamChange({ groundAlbedoMode: alb });
                          }}
                          className={`px-2 py-1 text-[10px] font-medium rounded-md border text-center leading-tight transition-colors ${
                            isActive
                              ? 'bg-sky-700 text-white border-sky-700'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {t.pvAlbedoModes[alb]}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Mounting Height */}
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-600">{t.pvHeightM}</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    +{activePvParams.heightAboveGroundM.toFixed(1)} m
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={30}
                  step={0.5}
                  value={activePvParams.heightAboveGroundM}
                  onPointerDown={() => selectedArray && onPvAdjustStart?.()}
                  onPointerUp={() => selectedArray && onPvAdjustEnd?.()}
                  onPointerCancel={() => selectedArray && onPvAdjustEnd?.()}
                  onChange={(e) =>
                    handlePvParamChange({ heightAboveGroundM: Number(e.target.value) })
                  }
                  className="solar-range w-full"
                />
              </div>

              {/* Tilt Angle (0 to 90 deg for vertical bifacial fences) */}
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-600">{t.pvTiltDeg}</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {Math.round(activePvParams.tiltDeg)}°
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={90}
                  step={1}
                  value={activePvParams.tiltDeg}
                  onPointerDown={() => selectedArray && onPvAdjustStart?.()}
                  onPointerUp={() => selectedArray && onPvAdjustEnd?.()}
                  onPointerCancel={() => selectedArray && onPvAdjustEnd?.()}
                  onChange={(e) => handlePvParamChange({ tiltDeg: Number(e.target.value) })}
                  className="solar-range w-full"
                />
              </div>

              {/* Azimuth / Compass Rotation */}
              <div className="space-y-1.5">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-600">{t.pvAzimuthDeg}</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {Math.round(activePvParams.azimuthDeg)}°
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={355}
                  step={5}
                  value={activePvParams.azimuthDeg}
                  onPointerDown={() => selectedArray && onPvAdjustStart?.()}
                  onPointerUp={() => selectedArray && onPvAdjustEnd?.()}
                  onPointerCancel={() => selectedArray && onPvAdjustEnd?.()}
                  onChange={(e) => handlePvParamChange({ azimuthDeg: Number(e.target.value) })}
                  className="solar-range w-full"
                />
                <div className="grid grid-cols-5 gap-1">
                  {quickAzimuths.map((q) => (
                    <button
                      key={q.deg}
                      type="button"
                      onClick={() => {
                        if (selectedArray) onPvSnapshotForStep?.(false);
                        handlePvParamChange({ azimuthDeg: q.deg });
                      }}
                      className={`py-1 text-[10px] font-mono rounded border transition-colors ${
                        Math.abs(activePvParams.azimuthDeg - q.deg) <= 3
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Physical Rows x Cols footprint */}
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-600">{t.pvLayoutRowsCols}</span>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min={1}
                    max={8}
                    value={activePvParams.panelRows}
                    onFocus={() => selectedArray && onPvSnapshotForStep?.(true)}
                    onChange={(e) =>
                      handlePvParamChange({
                        panelRows: Math.max(1, Math.min(8, Number(e.target.value) || 1)),
                      })
                    }
                    className="w-11 h-6 px-1.5 text-xs font-mono text-center bg-white border border-slate-200 rounded"
                  />
                  <span className="text-slate-400">×</span>
                  <input
                    type="number"
                    min={1}
                    max={14}
                    value={activePvParams.panelCols}
                    onFocus={() => selectedArray && onPvSnapshotForStep?.(true)}
                    onChange={(e) =>
                      handlePvParamChange({
                        panelCols: Math.max(1, Math.min(14, Number(e.target.value) || 1)),
                      })
                    }
                    className="w-11 h-6 px-1.5 text-xs font-mono text-center bg-white border border-slate-200 rounded"
                  />
                </div>
              </div>

              {/* Actions */}
              {!selectedArray ? (
                <button
                  type="button"
                  disabled={!terrain}
                  onClick={onAddArrayAtCenter}
                  className="w-full min-h-8 py-1.5 px-3 bg-white hover:bg-slate-50 border border-slate-200 disabled:opacity-45 text-slate-800 text-[11px] font-semibold rounded-lg flex items-center justify-center gap-1.5 text-center leading-tight transition-colors"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>{t.pvAddAtCenterBtn}</span>
                </button>
              ) : (
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onToggleMoveArray(selectedArray.id)}
                    className={`min-h-8 py-1.5 px-2 text-[11px] font-semibold rounded-lg border flex items-center justify-center gap-1 text-center leading-tight transition-colors ${
                      movingArrayId === selectedArray.id
                        ? 'bg-sky-600 text-white border-sky-600'
                        : 'bg-white text-slate-800 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <Move className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {movingArrayId === selectedArray.id ? t.pvCancelMoveBtn : t.pvMoveBtn}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteArray(selectedArray.id)}
                    className="min-h-8 py-1.5 px-2 text-[11px] font-semibold rounded-lg border border-rose-200 bg-white text-rose-700 hover:bg-rose-50 flex items-center justify-center gap-1 text-center leading-tight transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{t.pvDeleteBtn}</span>
                  </button>
                </div>
              )}

              {selectedArray && terrain && (
                <PvOptimize
                  locale={locale}
                  terrain={terrain}
                  array={selectedArray}
                  weatherSettings={weatherSettings}
                  onApply={(patch) => onUpdateSelectedArray(patch)}
                />
              )}

              {/* Array List */}
              <div className="pt-1 border-t border-amber-200/80 space-y-1">
                <div className="text-[11px] font-semibold text-slate-700">
                  {t.pvArraysListTitle} ({pvArrays.length})
                </div>
                {pvArrays.length === 0 ? (
                  <p className="text-[11px] text-slate-500">{t.pvNoArraysYet}</p>
                ) : (
                  <div className="space-y-1 max-h-36 overflow-y-auto">
                    {pvArrays.map((arr) => {
                      const active = arr.id === selectedArrayId;
                      return (
                        <button
                          key={arr.id}
                          type="button"
                          onClick={() => onSelectArray(arr.id)}
                          className={`w-full text-left px-2 py-1.5 rounded-lg border text-[11px] flex items-center justify-between gap-2 transition-colors ${
                            active
                              ? 'bg-white border-slate-900 shadow-xs'
                              : 'bg-white/75 border-slate-200 hover:bg-white'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0"
                              style={{ backgroundColor: arr.color }}
                            />
                            <span className="font-semibold text-slate-800 break-words">
                              {arr.name}
                            </span>
                          </div>
                          <span className="font-mono text-[10px] text-slate-500 shrink-0 tabular-nums">
                            {arr.powerKwp}kWp · {Math.round(arr.tiltDeg)}°/{Math.round(arr.azimuthDeg)}°
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
            <div className="h-px bg-slate-100" />
          </>
        )}

        {/* 0. Active Location & Quick Mountain Presets */}
        <section className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700">{t.locationLabel}</span>
            <span className="font-mono text-slate-600 truncate max-w-[165px]" title={activePlaceLabel}>
              {activePlaceLabel}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1">
            {LOCATION_PRESETS.map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() => onSelectPreset(preset)}
                className={`px-2 py-1 text-[11px] font-medium rounded-lg border text-left truncate transition-colors flex items-center gap-1 ${
                  activePlaceLabel === preset.name
                    ? 'bg-sky-50 border-sky-300 text-sky-900'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-white'
                }`}
              >
                <MapPin className="w-3 h-3 shrink-0 opacity-60" />
                <span className="truncate">{preset.name}</span>
              </button>
            ))}
          </div>
        </section>

        <div className="h-px bg-slate-100" />

        {/* 1. Basemap & 3D Camera */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">{t.basemapAndCamera}</span>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => onToggleViewMode3D(false)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                !viewMode3D
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.topView2D}
            </button>
            <button
              type="button"
              onClick={() => onToggleViewMode3D(true)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                viewMode3D
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.view3D}
            </button>
          </div>

          <select
            value={basemapStyle}
            onChange={(e) => onChangeBasemap(e.target.value as BasemapStyle)}
            aria-label={t.basemapAria}
            className="w-full h-9 px-2.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-sky-500"
          >
            {basemapOptions.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>

          {viewMode3D && (
            <div className="flex items-center justify-between pt-1">
              <span className="text-xs text-slate-600">{t.heightScale3D}</span>
              <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-md">
                {[1, 1.5, 2].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => onChangeVertExag(v)}
                    className={`px-2 py-0.5 text-[11px] font-mono rounded ${
                      verticalExaggeration === v
                        ? 'bg-white text-slate-900 font-semibold shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {v}×
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        <div className="h-px bg-slate-100" />

        {/* 2. Terrain DEM Download */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">{t.demSectionTitle}</span>
            <span className="text-[11px] font-mono text-slate-500 tabular-nums">
              {resolutionMeters}×{resolutionMeters} m
            </span>
          </div>

          <div className="grid grid-cols-4 gap-1">
            {resolutionOptions.map((opt) => (
              <button
                key={opt.value}
                type="button"
                title={opt.hint}
                onClick={() => onChangeResolution(opt.value)}
                className={`py-1.5 text-xs font-mono rounded-lg border transition-colors ${
                  resolutionMeters === opt.value
                    ? 'bg-slate-900 text-white border-slate-900 font-semibold'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isDownloading}
              onClick={onToggleDrawArea}
              className={`flex-1 h-8 px-2.5 text-xs font-semibold rounded-lg border flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 ${
                isDrawingArea
                  ? 'bg-amber-500 text-white border-amber-500 hover:bg-amber-600'
                  : 'bg-white text-slate-800 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <SquareDashedMousePointer className="w-3.5 h-3.5" />
              <span>{isDrawingArea ? t.drawAreaCancelBtn : t.drawAreaBtn}</span>
            </button>
            {calcArea && !isDrawingArea && (
              <button
                type="button"
                disabled={isDownloading}
                onClick={onClearArea}
                title={t.clearAreaBtn}
                aria-label={t.clearAreaBtn}
                className="h-8 w-8 shrink-0 flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 grid grid-cols-2 gap-y-1 gap-x-2 text-[11px]">
            <div className="text-slate-500">{t.calcAreaLabel}</div>
            <div className="text-right font-medium text-slate-800">
              {calcArea ? t.calcAreaCustom : t.calcAreaViewport}
            </div>
            <div className="text-slate-500">{t.visibleArea}</div>
            <div className="font-mono text-slate-800 text-right tabular-nums">
              {downloadEstimate.widthKm.toFixed(1)}×{downloadEstimate.heightKm.toFixed(1)} km
            </div>
            <div className="text-slate-500">{t.dataToDownload}</div>
            <div className="font-mono font-semibold text-slate-800 text-right tabular-nums">
              {downloadEstimate.tileCount} {t.tilesUnit} (~{downloadEstimate.estimatedMb.toFixed(1)} MB)
            </div>
            {cachedTileCount !== null && cachedTileCount > 0 && (
              <>
                <div className="text-slate-500" />
                <div className="font-mono text-emerald-700 text-right tabular-nums">
                  {t.tilesCachedInfo(cachedTileCount, downloadEstimate.tileCount)}
                </div>
              </>
            )}
            <div className="text-slate-500">
              {t.gridSquaresLabel} ({resolutionMeters} m)
            </div>
            <div className="font-mono text-slate-800 text-right tabular-nums">
              {downloadEstimate.calcGridCols}×{downloadEstimate.calcGridRows} · DEM Z{downloadEstimate.demZoom}
            </div>
          </div>

          {!zoomReady ? (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-2">
              <p className="text-xs text-amber-900 leading-relaxed">
                {t.zoomTooLowPrompt(currentZoom, minAnalysisZoom)}
              </p>
              <button
                type="button"
                onClick={onZoomToMinAnalysis}
                className="w-full h-8 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-md transition-colors"
              >
                {t.zoomToTargetBtn(minAnalysisZoom + 0.5)}
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={isDownloading}
              onClick={onDownloadTerrain}
              className="w-full h-9 px-3 bg-sky-600 hover:bg-sky-700 disabled:bg-sky-400 text-white text-xs font-semibold rounded-lg flex items-center justify-center gap-2 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>
                {isDownloading
                  ? downloadPhaseLabel
                  : terrain
                  ? calcArea
                    ? t.redownloadTerrainArea
                    : t.redownloadTerrain
                  : calcArea
                  ? t.downloadTerrainArea
                  : t.downloadTerrain}
              </span>
            </button>
          )}

          {isDownloading && (
            <ProgressBar
              value={downloadFraction}
              label={downloadPhaseLabel}
              detail={`${Math.round(downloadFraction * 100)}%`}
            />
          )}

          {!isDownloading && terrain && downloadProgress.fromCache > 0 && (
            <div className="text-[11px] text-emerald-700">
              {t.downloadedFromCache(downloadProgress.fromCache, downloadProgress.total)}
            </div>
          )}

          {downloadError && (
            <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2.5">
              {downloadError}
            </div>
          )}

          {terrain && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 grid grid-cols-2 gap-y-1.5 gap-x-2 text-[11px]">
              <div className="text-slate-500">{t.elevRange}</div>
              <div className="font-mono font-semibold text-slate-800 text-right tabular-nums">
                {Math.round(terrain.minElev)}–{Math.round(terrain.maxElev)} m
              </div>
              <div className="text-slate-500">{t.calcGrid}</div>
              <div className="font-mono text-slate-800 text-right tabular-nums">
                {terrain.cellSizeMeters} m · DEM Z{terrain.demZoom}
              </div>
              <div className="text-slate-500">{t.terrainSamples}</div>
              <div className="font-mono text-slate-800 text-right tabular-nums">
                {(terrain.sampleCount / 1000).toFixed(0)} {t.samplesUnitK}
              </div>
            </div>
          )}

          {cacheUsageMb !== null && (
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>{t.cacheUsageLabel(cacheUsageMb.toFixed(1))}</span>
              <button
                type="button"
                onClick={onClearCache}
                disabled={isDownloading || cacheUsageMb <= 0}
                className="font-medium text-slate-600 hover:text-slate-900 underline-offset-2 hover:underline disabled:opacity-40 disabled:no-underline"
              >
                {t.clearCacheBtn}
              </button>
            </div>
          )}
        </section>

        <div className="h-px bg-slate-100" />

        {projectSlot && (
          <>
            {projectSlot}
            <div className="h-px bg-slate-100" />
          </>
        )}

        {/* 2b. Irradiance data: ideal sky or a real (historical) year */}
        <WeatherSection
          locale={locale}
          settings={weatherSettings}
          onChangeSettings={onChangeWeatherSettings}
          location={weatherLocation}
          pvArrays={pvArrays}
          terrain={terrain}
          selectedArray={selectedArray}
          onChangeMount={(patch) => {
            if (selectedArray) onPvSnapshotForStep?.(false);
            if (selectedArray) onUpdateSelectedArray(patch);
          }}
          onAdjustStart={selectedArray ? onPvAdjustStart : undefined}
          onAdjustEnd={selectedArray ? onPvAdjustEnd : undefined}
        />

        {/* 3. GPU Overlay Layers */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">{t.gpuLayersTitle}</span>
            {!terrain && <span className="text-[11px] text-slate-400">{t.requiresDem}</span>}
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
              <Sun className="w-3.5 h-3.5 text-amber-500" />
              <span>{t.solarHeatmapTitle}</span>
            </div>
            <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-lg">
              {[
                { id: 'none' as const, label: t.overlayNone },
                { id: 'daily' as const, label: t.overlayDaily },
                { id: 'annual' as const, label: t.overlayAnnual },
                ...(weatherSettings.mode === 'weather'
                  ? [{ id: 'weather' as const, label: weatherTexts(locale).overlayWeather }]
                  : []),
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={!terrain}
                  onClick={() => onChangeSolarOverlay(m.id)}
                  className={`py-1.5 text-[11px] font-medium rounded-md transition-colors disabled:opacity-45 ${
                    solarOverlayMode === m.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {annualBakeProgress.active ? (
              <div className="bg-sky-50 border border-sky-200 rounded-md px-2.5 py-2">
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
              </div>
            ) : terrain && solarOverlayMode === 'weather' && weatherMapStatus === 'missing' ? (
              <div className="space-y-1.5 rounded-md border border-amber-300 bg-amber-50 p-2">
                <p className="text-[10px] text-amber-900 leading-snug">
                  {weatherTexts(locale).wmMissing(
                    weatherSettings.year === 0 ? weatherTexts(locale).wmYearTypical : String(weatherSettings.year),
                    terrainWeatherCell ? `${terrainWeatherCell.lat.toFixed(2)}, ${terrainWeatherCell.lon.toFixed(2)}` : ''
                  )}
                </p>
                <button
                  type="button"
                  onClick={onDownloadTerrainWeather}
                  className="w-full min-h-7 px-2 py-1 text-[10px] font-semibold rounded-md bg-amber-600 text-white hover:bg-amber-700"
                >
                  {weatherTexts(locale).wmDownload}
                </button>
              </div>
            ) : terrain && solarOverlayMode === 'weather' && weatherMapStatus === 'loading' ? (
              <div className="text-[11px] text-slate-600">{weatherTexts(locale).wmLoading}</div>
            ) : terrain && solarOverlayMode !== 'none' && solarOverlayMode !== 'weather' ? (
              <div className="text-[11px] font-mono text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md px-2.5 py-1">
                {solarOverlayMode === 'daily' ? t.activeDailyBadge : t.activeAnnualBadge}
              </div>
            ) : null}

            {terrain && solarOverlayMode !== 'none' && (
              <div className="space-y-2 pt-1">
                <div className="space-y-1">
                  <div
                    className="h-2.5 w-full rounded-full border border-slate-200"
                    style={{
                      background:
                        'linear-gradient(90deg, #1d4ed8 0%, #06b6d4 25%, #22c55e 50%, #facc15 75%, #ef4444 100%)',
                    }}
                  />
                  {solarOverlayMode === 'weather' ? (
                    <>
                      <div className="flex justify-between text-[10px] font-mono text-slate-500">
                        <span>{weatherMapInfo ? weatherTexts(locale).wmLegendMin(weatherMapInfo.minKwh) : '…'}</span>
                        <span>{weatherMapInfo ? weatherTexts(locale).wmLegendMax(weatherMapInfo.maxKwh) : '…'}</span>
                      </div>
                      {weatherMapInfo && (
                        <p className="text-[10px] text-slate-500 leading-snug">
                          {weatherTexts(locale).wmNote(
                            weatherSettings.year === 0 ? weatherTexts(locale).wmYearTypical : String(weatherSettings.year),
                            weatherMapInfo.openSkyKwh
                          )}
                        </p>
                      )}
                    </>
                  ) : (
                    <div className="flex justify-between text-[10px] font-mono text-slate-500">
                      <span>{solarOverlayMode === 'daily' ? t.dailyMinLabel : t.annualMinLabel}</span>
                      <span>{solarOverlayMode === 'daily' ? t.dailyMidLabel : t.annualMidLabel}</span>
                      <span>{solarOverlayMode === 'daily' ? t.dailyMaxLabel : t.annualMaxLabel}</span>
                    </div>
                  )}
                </div>

                <label className="flex items-center justify-between gap-2 text-xs text-slate-700 cursor-pointer py-1">
                  <span className="flex items-center gap-1.5">
                    <Grid className="w-3.5 h-3.5 text-slate-500" />
                    <span>{t.calcSquaresToggle(terrain.cellSizeMeters)}</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={showCalcGrid}
                    onChange={onToggleCalcGrid}
                    className="accent-sky-600 w-4 h-4 rounded"
                  />
                </label>

                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-600">{t.opacityLabel}</span>
                  <input
                    type="range"
                    min={0.2}
                    max={0.9}
                    step={0.05}
                    value={overlayOpacity}
                    onChange={(e) => onChangeOverlayOpacity(Number(e.target.value))}
                    className="solar-range w-28"
                  />
                </div>
              </div>
            )}
          </div>

          <label
            className={`block p-2.5 rounded-lg border transition-colors ${
              !terrain
                ? 'border-slate-100 bg-slate-50/50 opacity-50 cursor-not-allowed'
                : showElevationPoints
                ? 'border-emerald-200 bg-emerald-50/40 cursor-pointer'
                : 'border-slate-200 hover:bg-slate-50 cursor-pointer'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-800">{t.elevPointsTitle}</div>
                <div className="text-[11px] text-slate-500">{t.elevPointsSub}</div>
              </div>
              <input
                type="checkbox"
                disabled={!terrain}
                checked={showElevationPoints}
                onChange={onToggleElevationPoints}
                className="accent-emerald-600 w-4 h-4 rounded shrink-0"
              />
            </div>
            {terrain && showElevationPoints && (
              <div className="mt-2 pt-2 border-t border-emerald-200/60 space-y-1">
                <div
                  className="h-2 w-full rounded-full border border-slate-200"
                  style={{
                    background:
                      'linear-gradient(90deg, #0284c7 0%, #16a34a 25%, #eab308 50%, #ea580c 75%, #dc2626 100%)',
                  }}
                />
                <div className="flex justify-between text-[10px] font-mono text-slate-600 tabular-nums">
                  <span>{Math.round(terrain.minElev)} m</span>
                  <span>{Math.round((terrain.minElev + terrain.maxElev) / 2)} m</span>
                  <span>
                    {Math.round(terrain.maxElev)} {t.aslUnit}
                  </span>
                </div>
              </div>
            )}
          </label>

          <label
            className={`flex items-center justify-between gap-2 p-2.5 rounded-lg border transition-colors ${
              !terrain
                ? 'border-slate-100 bg-slate-50/50 opacity-50 cursor-not-allowed'
                : showLiveShadow
                ? 'border-sky-200 bg-sky-50/40 cursor-pointer'
                : 'border-slate-200 hover:bg-slate-50 cursor-pointer'
            }`}
          >
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-800 flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-slate-500" />
                <span>{t.liveShadowTitle}</span>
              </div>
              <div className="text-[11px] text-slate-500">{t.liveShadowSub}</div>
            </div>
            <input
              type="checkbox"
              disabled={!terrain}
              checked={showLiveShadow}
              onChange={onToggleLiveShadow}
              className="accent-sky-600 w-4 h-4 rounded shrink-0"
            />
          </label>
        </section>
      </div>

      {/* Footer helper */}
      <div className="px-3.5 py-2 border-t border-slate-100 bg-slate-50 text-[11px] text-slate-500">
        {t.sidebarFooterHint}
      </div>
    </aside>
  );
}
