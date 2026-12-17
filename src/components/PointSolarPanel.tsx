import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Clock,
  Compass,
  Maximize2,
  Minimize2,
  Mountain,
  Pin,
  RotateCcw,
  Snowflake,
  Sun,
  SunMedium,
  X,
} from 'lucide-react';
import { MONTH_SHORT_BY_LOCALE, type TranslationDict } from '../i18n/translations';
import { getPanelModel } from '../utils/panelRegistry';
import type {
  AnalysisPanelTab,
  ChartMetricMode,
  Locale,
  PvComparisonSummary,
  SelectedPointAnalysis,
  SolarPanelArrayAnalysis,
} from '../types/solar';
import { formatCoord } from '../utils/geo';
import type { PointWeatherAnalysis } from '../utils/weatherPoint';
import { PointWeatherCompare } from './PointWeatherCompare';
import { weatherTexts } from '../i18n/weatherI18n';
import type { ReportExtras } from '../utils/pvExport';
import type { StorageOptions } from '../utils/pvStorage';
import { ReportControls } from './ReportControls';
import { buildSunSectionHtml, type SunSectionData } from '../utils/pvExport';
import {
  formatDayOfYear,
  formatHourToHHMM,
  monthDayToDayOfYear,
} from '../utils/solarMath';

interface PointSolarPanelProps {
  analysis: SelectedPointAnalysis | null;
  /** Real-year comparison for the point (null = no weather data for its cell). */
  weatherAnalysis?: PointWeatherAnalysis | null;
  weatherMissingHint?: boolean;
  /** Global historical-weather switch (true = real-weather mode). */
  weatherOn?: boolean;
  getReportExtras?: (o: { orientation: boolean; storage: StorageOptions }) => Promise<ReportExtras>;
  getSunData?: () => SunSectionData | null;
  onToggleWeather?: () => void;
  pvAnalyses: SolarPanelArrayAnalysis[];
  baselinePvAnalyses?: SolarPanelArrayAnalysis[];
  comparisonSummary?: PvComparisonSummary | null;
  isAdjustingPv?: boolean;
  isBaselinePinned?: boolean;
  onFreezeBaseline?: () => void;
  onTogglePinBaseline?: () => void;
  onResetBaselineToCurrent?: () => void;
  onClearBaseline?: () => void;
  activeTab: AnalysisPanelTab;
  onChangeTab: (tab: AnalysisPanelTab) => void;
  selectedArrayId: string | null;
  onSelectArray: (id: string) => void;
  hasTerrain: boolean;
  dayOfYear: number;
  hour: number;
  heightOffsetMeters: number;
  onChangeHeightOffset: (meters: number) => void;
  onSelectDateTime: (dayOfYear: number, hour: number) => void;
  onClosePoint: () => void;
  /** Compact layout: render as a bottom sheet. */
  compact?: boolean;
  /** Temporarily hide (e.g. while the controls sheet is open on a phone). */
  hidden?: boolean;
  locale: Locale;
  t: TranslationDict;
}

function heatmapRgb(t: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, t));
  const stops: Array<[number, [number, number, number]]> = [
    [0.0, [22, 163, 128]],
    [0.35, [101, 188, 92]],
    [0.68, [224, 210, 72]],
    [1.0, [245, 158, 11]],
  ];
  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i];
    const [t1, c1] = stops[i + 1];
    if (x <= t1) {
      const f = (x - t0) / (t1 - t0);
      return [
        Math.round(c0[0] + (c1[0] - c0[0]) * f),
        Math.round(c0[1] + (c1[1] - c0[1]) * f),
        Math.round(c0[2] + (c1[2] - c0[2]) * f),
      ];
    }
  }
  return stops[stops.length - 1][1];
}

function formatNumberLocale(value: number, locale: Locale): string {
  const loc = locale === 'pl' ? 'pl-PL' : 'en-US';
  return Math.round(value).toLocaleString(loc);
}

function formatSignedDelta(delta: number, decimals = 0): string {
  if (decimals > 0) {
    const rounded = Number(delta.toFixed(decimals));
    if (Math.abs(rounded) < Math.pow(10, -decimals) * 0.5) return '0';
    return rounded > 0 ? `+${rounded.toFixed(decimals)}` : rounded.toFixed(decimals);
  }
  if (Math.abs(delta) < 0.05) return '0';
  if (Math.abs(delta) < 0.5) {
    return delta > 0 ? `+${delta.toFixed(1)}` : delta.toFixed(1);
  }
  const rounded = Math.round(delta);
  return rounded > 0 ? `+${rounded}` : `${rounded}`;
}

function formatCompactBarDelta(delta: number, smallHourly: boolean): string {
  if (smallHourly) {
    if (Math.abs(delta) < 0.05) return '';
    return delta > 0 ? `+${delta.toFixed(1)}` : delta.toFixed(1);
  }
  if (Math.abs(delta) < 0.3) return '';
  if (Math.abs(delta) >= 1000) {
    return `${delta > 0 ? '+' : ''}${(delta / 1000).toFixed(1)}k`;
  }
  if (Math.abs(delta) < 1) {
    return `${delta > 0 ? '+' : ''}${delta.toFixed(1)}`;
  }
  const r = Math.round(delta);
  return r > 0 ? `+${r}` : `${r}`;
}

function deltaToneClass(delta: number, threshold = 0.05): string {
  if (delta > threshold) return 'text-emerald-600';
  if (delta < -threshold) return 'text-rose-600';
  return 'text-slate-400';
}

const PANEL_WIDTH_STORAGE_KEY = 'helioteren_analysis_panel_width';
const DEFAULT_PANEL_WIDTH = 448;
const WIDE_PANEL_WIDTH = 660;
const MIN_PANEL_WIDTH = 360;

function readInitialPanelWidth(): number {
  try {
    const raw = window.localStorage.getItem(PANEL_WIDTH_STORAGE_KEY);
    if (raw) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= MIN_PANEL_WIDTH && parsed <= 900) {
        return parsed;
      }
    }
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_PANEL_WIDTH;
}

export function PointSolarPanel({
  analysis,
  weatherAnalysis = null,
  weatherMissingHint = false,
  weatherOn = false,
  getReportExtras,
  getSunData,
  onToggleWeather,
  pvAnalyses,
  baselinePvAnalyses = [],
  comparisonSummary = null,
  isAdjustingPv = false,
  isBaselinePinned = false,
  onFreezeBaseline,
  onTogglePinBaseline,
  onResetBaselineToCurrent,
  onClearBaseline,
  activeTab,
  onChangeTab,
  selectedArrayId,
  onSelectArray,
  hasTerrain,
  dayOfYear,
  hour,
  heightOffsetMeters,
  onChangeHeightOffset,
  onSelectDateTime,
  onClosePoint,
  compact = false,
  hidden = false,
  locale,
  t,
}: PointSolarPanelProps) {
  const [metricMode, setMetricMode] = useState<ChartMetricMode>('irradiance');
  const [panelWidth, setPanelWidth] = useState<number>(() => readInitialPanelWidth());
  const [isResizingPanel, setIsResizingPanel] = useState<boolean>(false);
  const [hoveredHourBin, setHoveredHourBin] = useState<number | null>(null);
  const sunHtml = useMemo(() => {
    if (!getSunData || pvAnalyses.length === 0) return '';
    try {
      const d = getSunData();
      return d ? buildSunSectionHtml(d, locale) : '';
    } catch {
      return '';
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [getSunData, pvAnalyses, locale]);

  // Compact layout only: the sheet can be minimized to a small button to free the map.
  const [sheetOpen, setSheetOpen] = useState<boolean>(true);
  useEffect(() => {
    if (analysis) setSheetOpen(true);
  }, [analysis?.mercX, analysis?.mercY]);
  const layoutWidth = compact ? 360 : panelWidth;
  const heatmapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingHeatmapRef = useRef(false);
  const draggingDailyRef = useRef(false);

  const persistPanelWidth = (w: number) => {
    try {
      window.localStorage.setItem(PANEL_WIDTH_STORAGE_KEY, String(Math.round(w)));
    } catch {
      // Ignore storage errors
    }
  };

  useEffect(() => {
    const clampOnResize = () => {
      const maxAllowed = Math.max(MIN_PANEL_WIDTH, Math.min(820, window.innerWidth - 48));
      setPanelWidth((prev) => Math.min(prev, maxAllowed));
    };
    clampOnResize();
    window.addEventListener('resize', clampOnResize);
    return () => window.removeEventListener('resize', clampOnResize);
  }, []);

  const handleStartResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = panelWidth;
    setIsResizingPanel(true);

    const onMove = (ev: PointerEvent) => {
      const maxAllowed = Math.max(MIN_PANEL_WIDTH, Math.min(820, window.innerWidth - 48));
      const next = Math.max(
        MIN_PANEL_WIDTH,
        Math.min(maxAllowed, Math.round(startW + (startX - ev.clientX)))
      );
      setPanelWidth(next);
    };

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setIsResizingPanel(false);
      const maxAllowed = Math.max(MIN_PANEL_WIDTH, Math.min(820, window.innerWidth - 48));
      const finalW = Math.max(
        MIN_PANEL_WIDTH,
        Math.min(maxAllowed, Math.round(startW + (startX - ev.clientX)))
      );
      persistPanelWidth(finalW);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleToggleWideWidth = () => {
    const maxAllowed = Math.max(MIN_PANEL_WIDTH, Math.min(820, window.innerWidth - 48));
    const target =
      panelWidth >= 560
        ? DEFAULT_PANEL_WIDTH
        : Math.min(maxAllowed, WIDE_PANEL_WIDTH);
    setPanelWidth(target);
    persistPanelWidth(target);
  };

  const monthShorts = MONTH_SHORT_BY_LOCALE[locale];
  const showPvTab = pvAnalyses.length > 0 || activeTab === 'pv';
  const effectiveTab: AnalysisPanelTab = showPvTab && activeTab === 'pv' ? 'pv' : 'point';

  // Draw 36x36 Year x Hour heatmap on canvas
  useEffect(() => {
    if (effectiveTab !== 'point') return;
    const canvas = heatmapCanvasRef.current;
    if (!canvas || !analysis) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cols = analysis.yearMatrixCols;
    const rows = analysis.yearMatrixRows;
    const w = canvas.width;
    const h = canvas.height;
    const cellW = w / cols;
    const cellH = h / rows;

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, h);

    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        const cell = analysis.yearMatrixCells[c * rows + r];
        if (!cell.aboveHorizon) {
          ctx.fillStyle = '#0f172a';
        } else if (cell.blockedByMountain) {
          ctx.fillStyle = '#25314d';
        } else {
          const norm =
            metricMode === 'altitude'
              ? Math.min(1, cell.altitudeDeg / 65)
              : Math.min(1, cell.directWm2 / 920);
          const [rr, gg, bb] = heatmapRgb(norm);
          ctx.fillStyle = `rgb(${rr}, ${gg}, ${bb})`;
        }

        ctx.fillRect(
          c * cellW + 0.4,
          r * cellH + 0.4,
          Math.max(1, cellW - 0.8),
          Math.max(1, cellH - 0.8)
        );
      }
    }
  }, [analysis, metricMode, effectiveTab]);

  const activeMonthIdx = (() => {
    let rem = dayOfYear;
    const dm = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    for (let m = 0; m < 12; m++) {
      if (rem <= dm[m]) return m;
      rem -= dm[m];
    }
    return 11;
  })();

  if (hidden) return null;

  // Compact empty state when neither a point nor PV panels are active
  if (!analysis && pvAnalyses.length === 0 && activeTab !== 'pv') {
    if (compact) return null;
    return (
      <aside className="absolute right-4 top-4 z-20 w-80 bg-white border border-slate-200 rounded-xl shadow-sm p-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Sun className="w-4 h-4 text-amber-500" />
          <span>{t.emptyPointTitle}</span>
        </div>
        <p className="mt-2 text-xs text-slate-600 leading-relaxed">
          {hasTerrain ? t.emptyPointWithTerrain : t.emptyPointNoTerrain}
        </p>
      </aside>
    );
  }

  const activeHourBin = Math.max(4, Math.min(21, Math.floor(hour)));
  const focusHourBin = hoveredHourBin ?? activeHourBin;
  const showAllHourlyLabels = layoutWidth >= 560;
  const DISPLAY_HOURS = Array.from({ length: 18 }, (_, i) => i + 4); // 04:00 .. 21:00

  // PV Yield Tab View
  const renderPvContent = () => {
    const wt = weatherTexts(locale);
    const hasBaseline = baselinePvAnalyses.length > 0 && pvAnalyses.length > 0;
    const baseById = new Map(baselinePvAnalyses.map((b) => [b.array.id, b]));

    const totalAnnualKwh = pvAnalyses.reduce((acc, item) => acc + item.annualKwh, 0);
    const totalTodayKwh = pvAnalyses.reduce((acc, item) => acc + item.todayKwh, 0);
    const totalInstantKw = pvAnalyses.reduce((acc, item) => acc + item.currentKw, 0);
    const totalKwp = pvAnalyses.reduce((acc, item) => acc + item.array.powerKwp, 0);

    const baseAnnualKwh = baselinePvAnalyses.reduce((acc, item) => acc + item.annualKwh, 0);
    const baseTodayKwh = baselinePvAnalyses.reduce((acc, item) => acc + item.todayKwh, 0);
    const baseInstantKw = baselinePvAnalyses.reduce((acc, item) => acc + item.currentKw, 0);

    // Ideal (clear-sky) counterpart of every array — present only when a real-weather year drives the numbers.
    const hasIdeal = pvAnalyses.length > 0 && pvAnalyses.every((item) => !!item.ideal);
    const sumIdeal = (pick: (a: SolarPanelArrayAnalysis) => number) =>
      pvAnalyses.reduce((acc, item) => acc + (item.ideal ? pick(item.ideal) : 0), 0);
    const idealAnnualKwh = sumIdeal((a) => a.annualKwh);
    const idealTodayKwh = sumIdeal((a) => a.todayKwh);
    const idealDaily = DISPLAY_HOURS.map((hr) => sumIdeal((a) => a.todayHourlyKwh[hr] ?? 0));
    const idealAnnualHourly = DISPLAY_HOURS.map((hr) => sumIdeal((a) => a.annualHourlyKwh[hr] ?? 0));
    const idealMonthly = Array.from({ length: 12 }, (_, m) => sumIdeal((a) => a.monthlyKwh[m] ?? 0));
    const idealMarker = (pct: number, label: string) =>
      hasIdeal && pct > 0 ? (
        <div
          className="pointer-events-none absolute -inset-x-[1px] z-20 border-t-2 border-dashed border-amber-500"
          style={{ bottom: `${Math.min(100, pct)}%` }}
          title={label}
        />
      ) : null;

    const deltaAnnual = totalAnnualKwh - baseAnnualKwh;
    const deltaToday = totalTodayKwh - baseTodayKwh;
    const deltaInstant = totalInstantKw - baseInstantKw;

    const dailyHourlyTotals = DISPLAY_HOURS.map((hr) =>
      pvAnalyses.reduce((acc, item) => acc + (item.todayHourlyKwh[hr] ?? 0), 0)
    );
    const baseDailyHourlyTotals = DISPLAY_HOURS.map((hr) =>
      baselinePvAnalyses.reduce((acc, item) => acc + (item.todayHourlyKwh[hr] ?? 0), 0)
    );
    const maxDailyHourKwh = Math.max(
      0.2,
      ...dailyHourlyTotals,
      ...(hasBaseline ? baseDailyHourlyTotals : [0]),
      ...(hasIdeal ? idealDaily : [0])
    );
    const activeDayHourTotal =
      pvAnalyses.reduce((acc, item) => acc + (item.todayHourlyKwh[focusHourBin] ?? 0), 0);
    const activeDayHourBase =
      baselinePvAnalyses.reduce((acc, item) => acc + (item.todayHourlyKwh[focusHourBin] ?? 0), 0);

    const annualHourlyTotals = DISPLAY_HOURS.map((hr) =>
      pvAnalyses.reduce((acc, item) => acc + (item.annualHourlyKwh[hr] ?? 0), 0)
    );
    const baseAnnualHourlyTotals = DISPLAY_HOURS.map((hr) =>
      baselinePvAnalyses.reduce((acc, item) => acc + (item.annualHourlyKwh[hr] ?? 0), 0)
    );
    const maxAnnualHourKwh = Math.max(
      1,
      ...annualHourlyTotals,
      ...(hasBaseline ? baseAnnualHourlyTotals : [0]),
      ...(hasIdeal ? idealAnnualHourly : [0])
    );
    const activeAnnualHourTotal =
      pvAnalyses.reduce((acc, item) => acc + (item.annualHourlyKwh[focusHourBin] ?? 0), 0);
    const activeAnnualHourBase =
      baselinePvAnalyses.reduce((acc, item) => acc + (item.annualHourlyKwh[focusHourBin] ?? 0), 0);

    const monthlyTotals = Array.from({ length: 12 }, (_, mIdx) =>
      pvAnalyses.reduce((acc, item) => acc + (item.monthlyKwh[mIdx] ?? 0), 0)
    );
    const baseMonthlyTotals = Array.from({ length: 12 }, (_, mIdx) =>
      baselinePvAnalyses.reduce((acc, item) => acc + (item.monthlyKwh[mIdx] ?? 0), 0)
    );
    const maxMonthKwh = Math.max(
      1,
      ...monthlyTotals,
      ...(hasBaseline ? baseMonthlyTotals : [0]),
      ...(hasIdeal ? idealMonthly : [0])
    );
    const activeMonthTotal = monthlyTotals[activeMonthIdx] ?? 0;
    const activeMonthBase = baseMonthlyTotals[activeMonthIdx] ?? 0;

    return (
      <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
        {onToggleWeather && (
          <button
            type="button"
            onClick={onToggleWeather}
            title={wt.weatherSwitchTitle}
            className={`w-full h-8 px-3 rounded-xl border text-xs font-semibold transition-colors ${
              weatherOn
                ? 'border-amber-300 bg-amber-100 text-amber-900'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
            }`}
          >
            {weatherOn ? wt.weatherSwitchOn : wt.weatherSwitchOff}
          </button>
        )}
        {hasIdeal ? (          <div className="bg-amber-50/80 border border-amber-200 rounded-xl px-3 py-2 text-[11px] text-amber-900 leading-relaxed space-y-1 tabular-nums">
            <div className="flex items-start gap-2">
              <SunMedium className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>{wt.pvRealVsIdealNote}</span>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-0.5 font-mono text-[11px]">
              <span>{wt.pvRealLabel}: <b>{totalAnnualKwh.toFixed(0)}</b> kWh/{wt.pvYearShort}</span>
              <span>{wt.pvIdealLabel}: <b>{idealAnnualKwh.toFixed(0)}</b> kWh/{wt.pvYearShort}</span>
              <span>{idealAnnualKwh > 0 ? `${((totalAnnualKwh / idealAnnualKwh) * 100).toFixed(0)}%` : '—'}</span>
              <span>{wt.pvTodayShort}: {totalTodayKwh.toFixed(1)} / {idealTodayKwh.toFixed(1)} kWh</span>
            </div>
          </div>
        ) : (
          <div className="bg-amber-50/80 border border-amber-200 rounded-xl px-3 py-2 text-[11px] text-amber-900 leading-relaxed flex items-start gap-2">
            <SunMedium className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>{t.pvWeatherDisclaimer}</span>
          </div>
        )}

        {pvAnalyses.length === 0 ? (
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs text-slate-600 leading-relaxed">
            {t.pvEmptyAnalysis}
          </div>
        ) : (
          <>
        {sunHtml && (
          <details className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5" data-testid="sun-section">
            <summary className="cursor-pointer text-[11px] font-semibold text-slate-700">
              {locale === 'pl' ? 'Słońce, teren i chmury (tabela co 15 min)' : 'Sun, terrain and clouds (15 min table)'}
            </summary>
            <div className="mt-1" dangerouslySetInnerHTML={{ __html: sunHtml }} />
          </details>
        )}
        <ReportControls locale={locale} pvAnalyses={pvAnalyses} getReportExtras={getReportExtras} />
            {/* Frozen Baseline Comparison Control / Live Seasonal Diff Strip */}
            {!hasBaseline ? (
              <button
                type="button"
                onClick={onFreezeBaseline}
                className="w-full h-8 px-3 rounded-xl border border-sky-200 bg-sky-50/75 hover:bg-sky-100/80 text-sky-900 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
              >
                <Snowflake className="w-3.5 h-3.5 text-sky-600" />
                <span>{t.pvCompareFreezeBtn}</span>
              </button>
            ) : (
              <div className="bg-sky-50/90 border border-sky-300 rounded-xl p-2.5 space-y-2 tabular-nums">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Snowflake
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isAdjustingPv ? 'text-amber-500 animate-pulse' : 'text-sky-600'
                      }`}
                    />
                    <span className="text-[11px] font-semibold text-slate-900 leading-tight">
                      {t.pvCompareActiveTitle}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={onTogglePinBaseline}
                      title={t.pvComparePinTitle}
                      className={`px-1.5 py-0.5 rounded-md border text-[10px] font-medium flex items-center gap-1 transition-colors ${
                        isBaselinePinned
                          ? 'bg-sky-600 text-white border-sky-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <Pin className="w-2.5 h-2.5" />
                      <span>{t.pvComparePinnedLabel}</span>
                    </button>
                    <button
                      type="button"
                      onClick={onResetBaselineToCurrent}
                      title={t.pvCompareResetBtn}
                      className="p-1 rounded-md border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors"
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={onClearBaseline}
                      title={t.pvCompareClearBtn}
                      className="p-1 rounded-md border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {comparisonSummary && (
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      {
                        label: t.pvWinterSeasonLabel,
                        delta: comparisonSummary.winterDeltaKwh,
                      },
                      {
                        label: t.pvSummerSeasonLabel,
                        delta: comparisonSummary.summerDeltaKwh,
                      },
                      {
                        label: t.pvTableAnnual,
                        delta: comparisonSummary.annualDeltaKwh,
                      },
                    ].map((s) => (
                      <div
                        key={s.label}
                        className={`rounded-lg px-2 py-1.5 border ${
                          s.delta > 0.2
                            ? 'bg-emerald-50/90 border-emerald-200'
                            : s.delta < -0.2
                            ? 'bg-rose-50/90 border-rose-200'
                            : 'bg-white border-slate-200'
                        }`}
                      >
                        <div className="text-[10px] text-slate-600 leading-tight">{s.label}</div>
                        <div
                          className={`text-xs font-mono font-semibold leading-tight mt-0.5 ${deltaToneClass(
                            s.delta,
                            0.2
                          )}`}
                        >
                          {formatSignedDelta(s.delta)} kWh
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-600 px-0.5">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-3 h-[2px] bg-slate-800 inline-block" />
                    <span>{t.pvCompareLegendBase}</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500/80 border border-emerald-700 inline-block" />
                    <span>{t.pvCompareLegendGain}</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-xs bg-rose-500/28 border border-dashed border-rose-500 inline-block" />
                    <span>{t.pvCompareLegendLoss}</span>
                  </span>
                </div>
              </div>
            )}

            {/* 4 Summary KPI Tiles */}
            <div className="grid grid-cols-2 gap-2 tabular-nums">
              <div className="bg-slate-100/85 rounded-xl px-3 py-2.5">
                <div className="text-lg font-mono font-semibold text-slate-900 leading-tight">
                  {totalAnnualKwh >= 10000
                    ? `${(totalAnnualKwh / 1000).toFixed(1)} MWh`
                    : `${formatNumberLocale(totalAnnualKwh, locale)} kWh`}
                </div>
                {hasBaseline ? (
                  <div className={`text-[10px] font-mono font-semibold mt-0.5 ${deltaToneClass(deltaAnnual, 0.3)}`}>
                    {formatSignedDelta(deltaAnnual)} kWh (
                    {baseAnnualKwh > 0
                      ? `${deltaAnnual >= 0 ? '+' : ''}${((deltaAnnual / baseAnnualKwh) * 100).toFixed(1)}%`
                      : '—'}
                    )
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-500 mt-0.5">{t.pvTotalAnnualKwh}</div>
                )}
              </div>

              <div className="bg-slate-100/85 rounded-xl px-3 py-2.5">
                <div className="text-lg font-mono font-semibold text-slate-900 leading-tight">
                  {totalTodayKwh.toFixed(1)} kWh
                </div>
                {hasBaseline ? (
                  <div className={`text-[10px] font-mono font-semibold mt-0.5 ${deltaToneClass(deltaToday, 0.05)}`}>
                    {formatSignedDelta(deltaToday, 1)} kWh · {t.pvTodayYieldKwh}
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-500 mt-0.5">{t.pvTodayYieldKwh}</div>
                )}
              </div>

              <div className="bg-slate-100/85 rounded-xl px-3 py-2.5">
                <div className="text-lg font-mono font-semibold text-slate-900 leading-tight">
                  {totalInstantKw.toFixed(2)} kW
                </div>
                {hasBaseline ? (
                  <div className={`text-[10px] font-mono font-semibold mt-0.5 ${deltaToneClass(deltaInstant, 0.01)}`}>
                    {formatSignedDelta(deltaInstant, 2)} kW · {t.pvInstantPowerKw}
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-500 mt-0.5">{t.pvInstantPowerKw}</div>
                )}
              </div>

              <div className="bg-slate-100/85 rounded-xl px-3 py-2.5">
                <div className="text-lg font-mono font-semibold text-slate-900 leading-tight">
                  {totalKwp.toFixed(1)} kWp
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">{t.pvTotalInstalledKwp}</div>
              </div>
            </div>

            {/* 1. Selected Day Hour-by-Hour Production (Off-Grid Continuity) */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 tabular-nums">
              <div className="flex flex-wrap items-baseline justify-between text-[10px] font-mono text-slate-500 mb-1.5 px-0.5 gap-x-2 gap-y-0.5">
                <span className="font-semibold text-slate-700">
                  {t.pvDailyHourlyTitle} ({formatDayOfYear(dayOfYear, locale)})
                </span>
                <span className="shrink-0">{t.pvDailyHourlyUnit}</span>
              </div>

              <div
                className="h-32 flex items-end justify-between gap-[3px] px-0.5"
                onMouseLeave={() => setHoveredHourBin(null)}
              >
                {DISPLAY_HOURS.map((hr, idx) => {
                  const hTotal = dailyHourlyTotals[idx];
                  const hBase = baseDailyHourlyTotals[idx] ?? 0;
                  const delta = hTotal - hBase;
                  const isActive = hr === focusHourBin;
                  const currPct = hTotal > 0.01 ? Math.max(3, (hTotal / maxDailyHourKwh) * 100) : 0;
                  const basePct = hBase > 0.01 ? Math.max(3, (hBase / maxDailyHourKwh) * 100) : 0;
                  const deltaStr = hasBaseline ? formatCompactBarDelta(delta, true) : '';
                  const showLabel =
                    showAllHourlyLabels ||
                    hr === focusHourBin ||
                    (hr % 2 === 0 && Math.abs(hr - focusHourBin) !== 1);

                  return (
                    <button
                      key={hr}
                      type="button"
                      onMouseEnter={() => setHoveredHourBin(hr)}
                      onClick={() => onSelectDateTime(dayOfYear, hr + 0.5)}
                      className="flex-1 flex flex-col items-center gap-0.5 group h-full justify-end min-w-0"
                      title={
                        hasBaseline
                          ? `${String(hr).padStart(2, '0')}:00–${String(hr + 1).padStart(2, '0')}:00: ${hTotal.toFixed(2)} kWh (${t.pvCompareLegendBase} ${hBase.toFixed(2)}, ${formatSignedDelta(delta, 2)} kWh)`
                          : `${String(hr).padStart(2, '0')}:00–${String(hr + 1).padStart(2, '0')}:00: ${hTotal.toFixed(2)} kWh`
                      }
                    >
                      <span
                        className={`h-3.5 flex items-center justify-center whitespace-nowrap text-[8px] font-mono leading-none ${
                          hasBaseline
                            ? `font-semibold ${deltaToneClass(delta, 0.05)}`
                            : isActive
                            ? 'text-slate-900 font-semibold'
                            : 'text-slate-400 group-hover:text-slate-800'
                        }`}
                      >
                        {showLabel ? (hasBaseline ? deltaStr : hTotal >= 0.05 ? hTotal.toFixed(1) : '') : ''}
                      </span>

                      <div className="relative w-full flex-1 min-h-0">
                        {hasBaseline && basePct > currPct && (
                          <div
                            className="pointer-events-none absolute inset-x-0 bottom-0 rounded-t bg-rose-500/28 border-x border-t border-dashed border-rose-500/85"
                            style={{ height: `${basePct}%` }}
                          />
                        )}
                        <div
                          className={`absolute inset-x-0 bottom-0 rounded-t overflow-hidden flex flex-col-reverse border ${
                            isActive
                              ? 'border-slate-900 ring-1 ring-slate-900/20'
                              : 'border-transparent'
                          }`}
                          style={{ height: `${currPct > 0 ? currPct : 2}%` }}
                        >
                          {pvAnalyses.map((item) => {
                            const seg = item.todayHourlyKwh[hr] ?? 0;
                            const segPct = hTotal > 0 ? (seg / hTotal) * 100 : 0;
                            return (
                              <div
                                key={item.array.id}
                                style={{ height: `${segPct}%`, backgroundColor: item.array.color }}
                                className="w-full"
                              />
                            );
                          })}
                        </div>
                        {hasBaseline && currPct > basePct && (
                          <div
                            className="pointer-events-none absolute inset-x-0 rounded-t bg-emerald-500/80 border-t border-emerald-700"
                            style={{
                              bottom: `${basePct}%`,
                              height: `${Math.max(2, currPct - basePct)}%`,
                            }}
                          />
                        )}
                        {hasBaseline && basePct > 0 && (
                          <div
                            className="pointer-events-none absolute -inset-x-[1px] h-[1.5px] bg-slate-800/80 z-10"
                            style={{ bottom: `${basePct}%` }}
                          />
                        )}
                        {idealMarker(((idealDaily[idx] ?? 0) / maxDailyHourKwh) * 100, `${wt.pvIdealLabel}: ${(idealDaily[idx] ?? 0).toFixed(2)} kWh`)}
                      </div>

                      <span
                        className={`h-3.5 flex items-center justify-center text-[8.5px] font-mono leading-none ${
                          isActive ? 'text-pink-600 font-semibold' : 'text-slate-400'
                        }`}
                      >
                        {showLabel ? hr : ''}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-2 pt-1.5 border-t border-slate-200 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-slate-700">
                  <span>
                    {t.pvSelectedHourLabel}:{' '}
                    <span className="font-mono font-semibold text-slate-900">
                      {String(focusHourBin).padStart(2, '0')}:00–
                      {String(focusHourBin + 1).padStart(2, '0')}:00
                    </span>
                  </span>
                  <span className="font-mono font-semibold text-slate-900">
                    {activeDayHourTotal.toFixed(2)} kWh
                    {hasBaseline && (
                      <span
                        className={`ml-1.5 ${deltaToneClass(
                          activeDayHourTotal - activeDayHourBase,
                          0.02
                        )}`}
                      >
                        ({formatSignedDelta(activeDayHourTotal - activeDayHourBase, 2)})
                      </span>
                    )}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {pvAnalyses.map((item) => {
                    const val = item.todayHourlyKwh[focusHourBin] ?? 0;
                    const baseVal = baseById.get(item.array.id)?.todayHourlyKwh[focusHourBin] ?? val;
                    const d = val - baseVal;
                    return (
                      <span
                        key={item.array.id}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-mono text-slate-700"
                      >
                        <span
                          className="w-2 h-2 rounded-xs shrink-0"
                          style={{ backgroundColor: item.array.color }}
                        />
                        <span>{item.array.name}:</span>
                        <strong className="text-slate-900">{val.toFixed(2)}</strong>
                        {hasBaseline && Math.abs(d) >= 0.02 && (
                          <span className={`font-semibold ${deltaToneClass(d, 0.02)}`}>
                            ({formatSignedDelta(d, 2)})
                          </span>
                        )}
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* 2. Annual Hour-by-Hour Sum (365-Day Hourly Profile) */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 tabular-nums">
              <div className="flex flex-wrap items-baseline justify-between text-[10px] font-mono text-slate-500 mb-1.5 px-0.5 gap-x-2 gap-y-0.5">
                <span className="font-semibold text-slate-700">
                  {t.pvAnnualHourlyTitle}
                </span>
                <span className="shrink-0">{t.pvAnnualHourlyUnit}</span>
              </div>

              <div
                className="h-32 flex items-end justify-between gap-[3px] px-0.5"
                onMouseLeave={() => setHoveredHourBin(null)}
              >
                {DISPLAY_HOURS.map((hr, idx) => {
                  const hTotal = annualHourlyTotals[idx];
                  const hBase = baseAnnualHourlyTotals[idx] ?? 0;
                  const delta = hTotal - hBase;
                  const isActive = hr === focusHourBin;
                  const currPct = hTotal > 1 ? Math.max(3, (hTotal / maxAnnualHourKwh) * 100) : 0;
                  const basePct = hBase > 1 ? Math.max(3, (hBase / maxAnnualHourKwh) * 100) : 0;
                  const deltaStr = hasBaseline ? formatCompactBarDelta(delta, false) : '';
                  const showLabel =
                    showAllHourlyLabels ||
                    hr === focusHourBin ||
                    (hr % 2 === 0 && Math.abs(hr - focusHourBin) !== 1);

                  return (
                    <button
                      key={hr}
                      type="button"
                      onMouseEnter={() => setHoveredHourBin(hr)}
                      onClick={() => onSelectDateTime(dayOfYear, hr + 0.5)}
                      className="flex-1 flex flex-col items-center gap-0.5 group h-full justify-end min-w-0"
                      title={
                        hasBaseline
                          ? `${String(hr).padStart(2, '0')}:00–${String(hr + 1).padStart(2, '0')}:00: ${Math.round(hTotal)} kWh/yr (${t.pvCompareLegendBase} ${Math.round(hBase)}, ${formatSignedDelta(delta)} kWh)`
                          : `${String(hr).padStart(2, '0')}:00–${String(hr + 1).padStart(2, '0')}:00: ${Math.round(hTotal)} kWh/yr`
                      }
                    >
                      <span
                        className={`h-3.5 flex items-center justify-center whitespace-nowrap text-[8px] font-mono leading-none ${
                          hasBaseline
                            ? `font-semibold ${deltaToneClass(delta, 0.3)}`
                            : isActive
                            ? 'text-slate-900 font-semibold'
                            : 'text-slate-400 group-hover:text-slate-800'
                        }`}
                      >
                        {showLabel
                          ? hasBaseline
                            ? deltaStr
                            : hTotal >= 1000
                            ? `${(hTotal / 1000).toFixed(1)}k`
                            : hTotal >= 10
                            ? Math.round(hTotal)
                            : ''
                          : ''}
                      </span>

                      <div className="relative w-full flex-1 min-h-0">
                        {hasBaseline && basePct > currPct && (
                          <div
                            className="pointer-events-none absolute inset-x-0 bottom-0 rounded-t bg-rose-500/28 border-x border-t border-dashed border-rose-500/85"
                            style={{ height: `${basePct}%` }}
                          />
                        )}
                        <div
                          className={`absolute inset-x-0 bottom-0 rounded-t overflow-hidden flex flex-col-reverse border ${
                            isActive
                              ? 'border-slate-900 ring-1 ring-slate-900/20'
                              : 'border-transparent'
                          }`}
                          style={{ height: `${currPct > 0 ? currPct : 2}%` }}
                        >
                          {pvAnalyses.map((item) => {
                            const seg = item.annualHourlyKwh[hr] ?? 0;
                            const segPct = hTotal > 0 ? (seg / hTotal) * 100 : 0;
                            return (
                              <div
                                key={item.array.id}
                                style={{ height: `${segPct}%`, backgroundColor: item.array.color }}
                                className="w-full"
                              />
                            );
                          })}
                        </div>
                        {hasBaseline && currPct > basePct && (
                          <div
                            className="pointer-events-none absolute inset-x-0 rounded-t bg-emerald-500/80 border-t border-emerald-700"
                            style={{
                              bottom: `${basePct}%`,
                              height: `${Math.max(2, currPct - basePct)}%`,
                            }}
                          />
                        )}
                        {hasBaseline && basePct > 0 && (
                          <div
                            className="pointer-events-none absolute -inset-x-[1px] h-[1.5px] bg-slate-800/80 z-10"
                            style={{ bottom: `${basePct}%` }}
                          />
                        )}
                        {idealMarker(((idealAnnualHourly[idx] ?? 0) / maxAnnualHourKwh) * 100, `${wt.pvIdealLabel}: ${(idealAnnualHourly[idx] ?? 0).toFixed(0)} kWh`)}
                      </div>

                      <span
                        className={`h-3.5 flex items-center justify-center text-[8.5px] font-mono leading-none ${
                          isActive ? 'text-pink-600 font-semibold' : 'text-slate-400'
                        }`}
                      >
                        {showLabel ? hr : ''}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-2 pt-1.5 border-t border-slate-200 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-slate-700">
                  <span>
                    {t.pvSelectedHourLabel}:{' '}
                    <span className="font-mono font-semibold text-slate-900">
                      {String(focusHourBin).padStart(2, '0')}:00–
                      {String(focusHourBin + 1).padStart(2, '0')}:00
                    </span>
                  </span>
                  <span className="font-mono font-semibold text-slate-900">
                    {formatNumberLocale(activeAnnualHourTotal, locale)} kWh
                    {hasBaseline && (
                      <span
                        className={`ml-1.5 ${deltaToneClass(
                          activeAnnualHourTotal - activeAnnualHourBase,
                          0.3
                        )}`}
                      >
                        ({formatSignedDelta(activeAnnualHourTotal - activeAnnualHourBase)})
                      </span>
                    )}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {pvAnalyses.map((item) => {
                    const val = item.annualHourlyKwh[focusHourBin] ?? 0;
                    const baseVal = baseById.get(item.array.id)?.annualHourlyKwh[focusHourBin] ?? val;
                    const d = val - baseVal;
                    return (
                      <span
                        key={item.array.id}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-mono text-slate-700"
                      >
                        <span
                          className="w-2 h-2 rounded-xs shrink-0"
                          style={{ backgroundColor: item.array.color }}
                        />
                        <span>{item.array.name}:</span>
                        <strong className="text-slate-900">
                          {formatNumberLocale(val, locale)}
                        </strong>
                        {hasBaseline && Math.abs(d) >= 0.5 && (
                          <span className={`font-semibold ${deltaToneClass(d, 0.5)}`}>
                            ({formatSignedDelta(d)})
                          </span>
                        )}
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* 3. Stacked Monthly Yield Chart */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
              <div className="flex flex-wrap items-baseline justify-between text-[10px] font-mono text-slate-500 mb-2 px-1 gap-x-2 gap-y-0.5">
                <span className="font-semibold text-slate-700">{t.pvMonthlyChartTitle}</span>
                <span className="shrink-0">{t.pvMonthlyChartUnit}</span>
              </div>

              <div className="h-32 flex items-end justify-between gap-1 px-0.5 tabular-nums">
                {monthlyTotals.map((mTotal, mIdx) => {
                  const mBase = baseMonthlyTotals[mIdx] ?? 0;
                  const delta = mTotal - mBase;
                  const isActive = mIdx === activeMonthIdx;
                  const currPct = mTotal > 0 ? Math.max(3, (mTotal / maxMonthKwh) * 100) : 0;
                  const basePct = mBase > 0 ? Math.max(3, (mBase / maxMonthKwh) * 100) : 0;
                  const deltaStr = hasBaseline ? formatCompactBarDelta(delta, false) : '';

                  return (
                    <button
                      key={monthShorts[mIdx]}
                      type="button"
                      onClick={() => onSelectDateTime(monthDayToDayOfYear(mIdx, 15), hour)}
                      className="flex-1 flex flex-col items-center gap-0.5 group h-full justify-end min-w-0"
                      title={
                        hasBaseline
                          ? `${monthShorts[mIdx]}: ${Math.round(mTotal)} kWh (${t.pvCompareLegendBase} ${Math.round(mBase)} kWh, ${formatSignedDelta(delta)} kWh)`
                          : `${monthShorts[mIdx]}: ${Math.round(mTotal)} kWh`
                      }
                    >
                      <span
                        className={`h-3.5 flex items-center justify-center whitespace-nowrap text-[8.5px] font-mono leading-none ${
                          hasBaseline
                            ? `font-semibold ${deltaToneClass(delta, 0.3)}`
                            : isActive
                            ? 'text-slate-900 font-semibold'
                            : 'text-slate-500 group-hover:text-slate-900'
                        }`}
                      >
                        {hasBaseline
                          ? deltaStr || '0'
                          : mTotal >= 1000
                          ? `${(mTotal / 1000).toFixed(1)}k`
                          : Math.round(mTotal)}
                      </span>

                      <div className="relative w-full flex-1 min-h-0">
                        {hasBaseline && basePct > currPct && (
                          <div
                            className="pointer-events-none absolute inset-x-0 bottom-0 rounded-t bg-rose-500/28 border-x border-t border-dashed border-rose-500/85"
                            style={{ height: `${basePct}%` }}
                          />
                        )}
                        <div
                          className={`absolute inset-x-0 bottom-0 rounded-t overflow-hidden flex flex-col-reverse border ${
                            isActive ? 'border-slate-900 ring-1 ring-slate-900/20' : 'border-transparent'
                          }`}
                          style={{ height: `${Math.max(3, currPct)}%` }}
                        >
                          {pvAnalyses.map((item) => {
                            const segKwh = item.monthlyKwh[mIdx] ?? 0;
                            const segPct = mTotal > 0 ? (segKwh / mTotal) * 100 : 0;
                            return (
                              <div
                                key={item.array.id}
                                style={{
                                  height: `${segPct}%`,
                                  backgroundColor: item.array.color,
                                }}
                                className="w-full transition-opacity group-hover:opacity-90"
                              />
                            );
                          })}
                        </div>
                        {hasBaseline && currPct > basePct && (
                          <div
                            className="pointer-events-none absolute inset-x-0 rounded-t bg-emerald-500/80 border-t border-emerald-700"
                            style={{
                              bottom: `${basePct}%`,
                              height: `${Math.max(2, currPct - basePct)}%`,
                            }}
                          />
                        )}
                        {hasBaseline && basePct > 0 && (
                          <div
                            className="pointer-events-none absolute -inset-x-[1px] h-[2px] bg-slate-800/85 z-10"
                            style={{ bottom: `${basePct}%` }}
                          />
                        )}
                        {idealMarker(((idealMonthly[mIdx] ?? 0) / maxMonthKwh) * 100, `${wt.pvIdealLabel}: ${(idealMonthly[mIdx] ?? 0).toFixed(0)} kWh`)}
                      </div>

                      <span
                        className={`h-3.5 flex items-center justify-center text-[9px] font-mono ${
                          isActive ? 'text-pink-600 font-semibold' : 'text-slate-400'
                        }`}
                      >
                        {monthShorts[mIdx]}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Selected Month Per-Array Breakdown */}
              <div className="mt-2.5 pt-2 border-t border-slate-200 space-y-1 tabular-nums">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-slate-700">
                  <span>
                    {t.pvSelectedMonthLabel}:{' '}
                    <span className="font-semibold text-slate-900">
                      {monthShorts[activeMonthIdx]}
                    </span>
                  </span>
                  <span className="font-mono font-semibold text-slate-900">
                    {formatNumberLocale(activeMonthTotal, locale)} kWh
                    {hasBaseline && (
                      <span
                        className={`ml-1.5 ${deltaToneClass(
                          activeMonthTotal - activeMonthBase,
                          0.2
                        )}`}
                      >
                        ({formatSignedDelta(activeMonthTotal - activeMonthBase)} kWh)
                      </span>
                    )}
                  </span>
                </div>
                <div className="space-y-1">
                  {pvAnalyses.map((item) => {
                    const monthVal = item.monthlyKwh[activeMonthIdx] ?? 0;
                    const monthBase = baseById.get(item.array.id)?.monthlyKwh[activeMonthIdx] ?? monthVal;
                    const monthDelta = monthVal - monthBase;
                    const share = activeMonthTotal > 0 ? (monthVal / activeMonthTotal) * 100 : 0;
                    const isSelected = item.array.id === selectedArrayId;
                    return (
                      <button
                        key={item.array.id}
                        type="button"
                        onClick={() => onSelectArray(item.array.id)}
                        className={`w-full flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 px-2 py-1.5 rounded-md text-[11px] text-left transition-colors ${
                          isSelected
                            ? 'bg-white border border-slate-300 text-slate-900 font-medium'
                            : 'hover:bg-white/70 text-slate-700'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-sm shrink-0"
                            style={{ backgroundColor: item.array.color }}
                          />
                          <span className="break-words">{item.array.name}</span>
                        </span>
                        <span className="font-mono text-slate-800 shrink-0">
                          {formatNumberLocale(monthVal, locale)} kWh ({Math.round(share)}%)
                          {hasBaseline && Math.abs(monthDelta) >= 0.15 && (
                            <span className={`ml-1 font-semibold ${deltaToneClass(monthDelta, 0.15)}`}>
                              [{formatSignedDelta(monthDelta)}]
                            </span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Per-Array Annual & Daily Summary Table (Full-width responsive rows, zero truncation) */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl overflow-hidden tabular-nums">
              <div className="flex items-center justify-between gap-3 px-3 py-1.5 bg-slate-100 border-b border-slate-200 text-[10px] font-medium text-slate-500">
                <span>
                  {t.pvTableArray} · {t.pvTableConfig}
                </span>
                <div className="flex items-center gap-3 shrink-0 text-right">
                  <span className="w-14">{t.pvTableToday}</span>
                  <span className="w-16">{t.pvTableAnnual}</span>
                </div>
              </div>
              <div className="divide-y divide-slate-200">
                {pvAnalyses.map((item) => {
                  const isSelected = item.array.id === selectedArrayId;
                  const baseItem = baseById.get(item.array.id);
                  const dToday = baseItem ? item.todayKwh - baseItem.todayKwh : 0;
                  const dAnnual = baseItem ? item.annualKwh - baseItem.annualKwh : 0;
                  return (
                    <button
                      key={item.array.id}
                      type="button"
                      onClick={() => onSelectArray(item.array.id)}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2 text-left text-[11px] transition-colors ${
                        isSelected ? 'bg-amber-50/80' : 'hover:bg-white'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className="w-2.5 h-2.5 rounded-sm shrink-0"
                            style={{ backgroundColor: item.array.color }}
                          />
                          <span className="font-semibold text-slate-900 break-words">
                            {item.array.name}
                          </span>
                          {(item.array.panelType ?? 'monofacial') !== 'monofacial' && (
                            <span className="px-1.5 py-0.5 rounded bg-cyan-50 border border-cyan-200 text-[9px] font-mono font-semibold text-cyan-800">
                              {getPanelModel(item.array.panelType).name}
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[10px] text-slate-600 pl-4">
                          {Math.round(item.array.tiltDeg)}° · {Math.round(item.array.azimuthDeg)}° · +
                          {item.array.heightAboveGroundM}m · {item.array.powerKwp} kWp
                        </div>
                        {item.annualRearKwh > 0.5 && (
                          <div className="font-mono text-[9.5px] font-medium text-cyan-700 pl-4">
                            +{formatNumberLocale(item.annualRearKwh, locale)} kWh {t.pvRearGainLabel} (
                            +
                            {item.annualKwh > item.annualRearKwh
                              ? Math.round(
                                  (item.annualRearKwh / (item.annualKwh - item.annualRearKwh)) * 100
                                )
                              : 0}
                            %)
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-3 shrink-0 font-mono text-right leading-tight">
                        <div className="w-14 text-slate-800">
                          <div>{item.todayKwh.toFixed(1)}</div>
                          {hasBaseline && Math.abs(dToday) >= 0.05 && (
                            <div className={`text-[9px] font-semibold ${deltaToneClass(dToday, 0.05)}`}>
                              {formatSignedDelta(dToday, 1)}
                            </div>
                          )}
                        </div>
                        <div className="w-16 font-semibold text-slate-900">
                          <div>
                            {item.annualKwh >= 10000
                              ? `${(item.annualKwh / 1000).toFixed(1)}M`
                              : formatNumberLocale(item.annualKwh, locale)}
                          </div>
                          {hasBaseline && Math.abs(dAnnual) >= 0.5 && (
                            <div className={`text-[9px] font-semibold ${deltaToneClass(dAnnual, 0.5)}`}>
                              {formatSignedDelta(dAnnual)}
                            </div>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>
    );
  };

  // Point Analysis Tab View
  const renderPointContent = () => {
    if (!analysis) {
      return (
        <div className="flex-1 overflow-y-auto p-4">
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Sun className="w-4 h-4 text-amber-500" />
              <span>{t.emptyPointTitle}</span>
            </div>
            <p className="mt-2 text-xs text-slate-600 leading-relaxed">
              {hasTerrain ? t.emptyPointWithTerrain : t.emptyPointNoTerrain}
            </p>
          </div>
        </div>
      );
    }

    const pickHeatmapPos = (clientX: number, clientY: number) => {
      const canvas = heatmapCanvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const u = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const v = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
      const newDoy = Math.max(1, Math.min(365, Math.round(u * 364) + 1));
      const totalHoursSpan = analysis.yearMatrixRows * analysis.yearMatrixStepHour;
      const newHour = Math.max(
        4,
        Math.min(
          21.5,
          Math.round((analysis.yearMatrixStartHour + v * totalHoursSpan) * 4) / 4
        )
      );
      onSelectDateTime(newDoy, newHour);
    };

    const crossXPercent = ((dayOfYear - 1) / 364) * 100;
    const totalHeatmapHours = analysis.yearMatrixRows * analysis.yearMatrixStepHour;
    const crossYPercent = Math.max(
      0,
      Math.min(100, ((hour - analysis.yearMatrixStartHour) / totalHeatmapHours) * 100)
    );

    const svgW = 310;
    const svgH = 88;
    const padL = 4;
    const padR = 4;
    const padT = 8;
    const padB = 14;
    const plotW = svgW - padL - padR;
    const plotH = svgH - padT - padB;

    const maxDailyY = metricMode === 'altitude' ? 75 : 1000;
    const dailySteps = analysis.dailyProfile;
    const hourToX = (h: number) => padL + ((h - 4) / 18) * plotW;
    const valToY = (val: number) =>
      padT + plotH - Math.max(0, Math.min(1, val / maxDailyY)) * plotH;

    const potentialPath = dailySteps
      .map((s, idx) => {
        const yVal = metricMode === 'altitude' ? Math.max(0, s.altitudeDeg) : s.potentialWm2;
        return `${idx === 0 ? 'M' : 'L'}${hourToX(s.hour).toFixed(1)},${valToY(yVal).toFixed(1)}`;
      })
      .join(' ');

    const actualPath = dailySteps
      .map((s, idx) => {
        const yVal =
          metricMode === 'altitude'
            ? s.isLit
              ? Math.max(0, s.altitudeDeg)
              : 0
            : s.directWm2;
        return `${idx === 0 ? 'M' : 'L'}${hourToX(s.hour).toFixed(1)},${valToY(yVal).toFixed(1)}`;
      })
      .join(' ');

    const actualAreaPath = `${actualPath} L${hourToX(22).toFixed(1)},${(padT + plotH).toFixed(
      1
    )} L${hourToX(4).toFixed(1)},${(padT + plotH).toFixed(1)} Z`;

    const horizonCurvePath =
      metricMode === 'altitude'
        ? dailySteps
            .map((s, idx) => {
              const yVal = Math.max(0, s.horizonAngleDeg);
              return `${idx === 0 ? 'M' : 'L'}${hourToX(s.hour).toFixed(1)},${valToY(yVal).toFixed(
                1
              )}`;
            })
            .join(' ')
        : '';

    const activeHourX = hourToX(Math.max(4, Math.min(22, hour)));

    const maxMonthlyAvg = Math.max(
      1,
      ...analysis.monthlySummaries.map((m) =>
        metricMode === 'hours' ? m.totalHours : m.avgDailyHours
      )
    );

    const pickDailyHour = (clientX: number, svgEl: SVGSVGElement) => {
      const rect = svgEl.getBoundingClientRect();
      const u = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const h = Math.round((4 + u * 18) * 4) / 4;
      onSelectDateTime(dayOfYear, Math.max(4, Math.min(22, h)));
    };

    return (
      <>
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5 tabular-nums">
          {/* Height Offset & Terrain Elevation Slider */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-600 font-medium">{t.pointHeightLabel}</span>
              <span className="font-mono font-semibold text-slate-900">
                +{heightOffsetMeters} m ({Math.round(analysis.groundElevation + heightOffsetMeters)}{' '}
                {t.aslUnit})
              </span>
            </div>
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={0}
                max={40}
                step={1}
                value={heightOffsetMeters}
                onChange={(e) => onChangeHeightOffset(Number(e.target.value))}
                aria-label={t.pointHeightLabel}
                className="solar-range flex-1"
              />
              <span className="text-[11px] font-mono text-slate-500 whitespace-nowrap">
                {t.slopeLabel} {Math.round(analysis.slopeDeg)}°
              </span>
            </div>
          </div>

          {/* 4 Summary KPI Tiles */}
          <div className="grid grid-cols-2 gap-2">
            <div className="bg-slate-100/85 rounded-xl px-3 py-2.5">
              <div className="text-lg font-mono font-semibold text-slate-900 leading-tight">
                {analysis.todayDirectHours.toFixed(1)} h
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {t.todaySunSuffix(analysis.todayPotentialHours)}
              </div>
            </div>

            <div className="bg-slate-100/85 rounded-xl px-3 py-2.5">
              <div className="text-lg font-mono font-semibold text-slate-900 leading-tight">
                {Math.round(analysis.currentSun.directWm2)}{' '}
                <span className="text-xs font-normal">W/m²</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {analysis.currentSun.altitudeDeg <= 0
                  ? t.nightSub
                  : analysis.currentSun.blockedByMountain
                  ? t.mountainShadowSub
                  : t.directSunSub}
              </div>
            </div>

            <div className="bg-slate-100/85 rounded-xl px-3 py-2.5">
              <div className="text-lg font-mono font-semibold text-slate-900 leading-tight">
                {analysis.currentSun.altitudeDeg.toFixed(1)}°
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {t.sunAltAndHorizon(analysis.currentSun.horizonAngleDeg)}
              </div>
            </div>

            <div className="bg-slate-100/85 rounded-xl px-3 py-2.5">
              <div className="text-lg font-mono font-semibold text-slate-900 leading-tight">
                {formatNumberLocale(analysis.annualDirectHours, locale)} h
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {t.annualOfMax(
                  Math.round(
                    (analysis.annualDirectHours / Math.max(1, analysis.annualPotentialHours)) * 100
                  )
                )}
              </div>
            </div>
          </div>

          {/* Active Date & Time Banner */}
          <div className="bg-slate-100/85 rounded-xl px-3 py-2 flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 font-semibold text-slate-800">
              <Clock className="w-3.5 h-3.5 text-slate-500" />
              <span>
                {formatDayOfYear(dayOfYear, locale)}, {formatHourToHHMM(hour)}
              </span>
            </div>
            <div className="font-mono font-semibold text-slate-700">
              {analysis.currentSun.isLit
                ? `${Math.round(analysis.currentSun.directWm2)} W/m²`
                : analysis.currentSun.blockedByMountain
                ? t.badgeShadow
                : t.badgeNight}
            </div>
          </div>

          {/* Year x Hour Solar Heatmap */}
          <div className="space-y-1.5">
            <div className="flex items-start gap-2">
              <div className="w-5 h-[168px] flex flex-col justify-between py-2 text-[10px] font-mono text-slate-400 text-right select-none">
                <span>4</span>
                <span>8</span>
                <span>12</span>
                <span>16</span>
                <span>20</span>
              </div>

              <div className="flex-1">
                <div
                  className="relative w-full h-[168px] rounded-lg overflow-hidden cursor-crosshair border border-slate-200"
                  onPointerDown={(e) => {
                    draggingHeatmapRef.current = true;
                    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                    pickHeatmapPos(e.clientX, e.clientY);
                  }}
                  onPointerMove={(e) => {
                    if (draggingHeatmapRef.current) {
                      pickHeatmapPos(e.clientX, e.clientY);
                    }
                  }}
                  onPointerUp={() => {
                    draggingHeatmapRef.current = false;
                  }}
                >
                  <canvas
                    ref={heatmapCanvasRef}
                    width={288}
                    height={168}
                    className="w-full h-full block"
                  />

                  <div
                    className="pointer-events-none absolute top-0 bottom-0 border-l border-dashed border-white/85"
                    style={{ left: `${crossXPercent}%` }}
                  />
                  <div
                    className="pointer-events-none absolute left-0 right-0 border-t border-dashed border-white/85"
                    style={{ top: `${crossYPercent}%` }}
                  />
                  <div
                    className="pointer-events-none absolute w-3 h-3 rounded-full bg-pink-500 border-2 border-white shadow-sm -translate-x-1/2 -translate-y-1/2"
                    style={{ left: `${crossXPercent}%`, top: `${crossYPercent}%` }}
                  />
                </div>

                <div className="mt-1 grid grid-cols-12 text-[9px] font-mono text-slate-400 text-center">
                  {monthShorts.map((m) => (
                    <span key={m}>{m}</span>
                  ))}
                </div>
              </div>
            </div>

            <p className="text-[11px] font-medium text-amber-600 pl-7">{t.heatmapDragHint}</p>
          </div>

          {/* Daily Curve Chart */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
            <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 mb-1 px-1">
              <span>
                {metricMode === 'altitude' ? t.dailyAltitudeTitle : t.dailyIrradianceTitle}
              </span>
              <span>
                {metricMode === 'altitude'
                  ? `max ${Math.round(Math.max(0, ...dailySteps.map((d) => d.altitudeDeg)))}°`
                  : `max ${Math.round(Math.max(0, ...dailySteps.map((d) => d.directWm2)))} W/m²`}
              </span>
            </div>

            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              className="w-full h-24 cursor-ew-resize overflow-visible"
              onPointerDown={(e) => {
                draggingDailyRef.current = true;
                (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
                pickDailyHour(e.clientX, e.currentTarget);
              }}
              onPointerMove={(e) => {
                if (draggingDailyRef.current) {
                  pickDailyHour(e.clientX, e.currentTarget);
                }
              }}
              onPointerUp={() => {
                draggingDailyRef.current = false;
              }}
            >
              <line
                x1={padL}
                y1={padT + plotH}
                x2={svgW - padR}
                y2={padT + plotH}
                stroke="#cbd5e1"
                strokeWidth={1}
              />

              <path
                d={potentialPath}
                fill="none"
                stroke="#94a3b8"
                strokeWidth={1.25}
                strokeDasharray="3 3"
              />

              {metricMode === 'altitude' && horizonCurvePath && (
                <path d={horizonCurvePath} fill="none" stroke="#475569" strokeWidth={1.2} />
              )}

              <path d={actualAreaPath} fill="rgba(245, 158, 11, 0.18)" />
              <path
                d={actualPath}
                fill="none"
                stroke="#d97706"
                strokeWidth={2}
                strokeLinejoin="round"
              />

              <line
                x1={activeHourX}
                y1={padT - 2}
                x2={activeHourX}
                y2={padT + plotH}
                stroke="#ec4899"
                strokeWidth={1.75}
              />

              {[6, 9, 12, 15, 18, 21].map((hTick) => (
                <text
                  key={hTick}
                  x={hourToX(hTick)}
                  y={svgH - 2}
                  textAnchor="middle"
                  className="fill-slate-400 text-[9px] font-mono"
                >
                  {hTick}
                </text>
              ))}
            </svg>
          </div>

          <PointWeatherCompare locale={locale} analysis={weatherAnalysis} showMissingHint={weatherMissingHint} />

          {/* Monthly Sun Hours Bar Chart */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5">
            <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 mb-2 px-1">
              <span>{metricMode === 'hours' ? t.monthlyTotalTitle : t.monthlyAvgTitle}</span>
              <span>{t.clickMonthHint}</span>
            </div>
            <div className="h-20 flex items-end justify-between gap-1 px-0.5">
              {analysis.monthlySummaries.map((m) => {
                const val = metricMode === 'hours' ? m.totalHours : m.avgDailyHours;
                const pct = Math.max(4, (val / maxMonthlyAvg) * 100);
                const isActive = m.monthIndex === activeMonthIdx;
                const label = monthShorts[m.monthIndex];
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => onSelectDateTime(monthDayToDayOfYear(m.monthIndex, 15), hour)}
                    className="flex-1 flex flex-col items-center gap-0.5 group h-full justify-end"
                  >
                    <span className="text-[9px] font-mono text-slate-500 group-hover:text-slate-900">
                      {metricMode === 'hours' ? Math.round(val) : val.toFixed(1)}
                    </span>
                    <div className="w-full flex-1 flex items-end">
                      <div
                        className={`w-full rounded-t transition-colors ${
                          isActive ? 'bg-pink-500' : 'bg-amber-400 group-hover:bg-amber-500'
                        }`}
                        style={{ height: `${pct * 0.72}%` }}
                      />
                    </div>
                    <span
                      className={`text-[9px] font-mono ${
                        isActive ? 'text-pink-600 font-semibold' : 'text-slate-400'
                      }`}
                    >
                      {label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Bottom Metric Switcher */}
        <div className="px-3 py-2 border-t border-slate-200 bg-slate-50 grid grid-cols-3 gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setMetricMode('irradiance')}
            className={`py-1.5 px-2 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
              metricMode === 'irradiance'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <Sun className="w-3.5 h-3.5" />
            <span>{t.metricWm2}</span>
          </button>
          <button
            type="button"
            onClick={() => setMetricMode('altitude')}
            className={`py-1.5 px-2 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
              metricMode === 'altitude'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>{t.metricAlt}</span>
          </button>
          <button
            type="button"
            onClick={() => setMetricMode('hours')}
            className={`py-1.5 px-2 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
              metricMode === 'hours'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>{t.metricMonthlyH}</span>
          </button>
        </div>
      </>
    );
  };

  if (compact && !sheetOpen) {
    return (
      <button
        type="button"
        onClick={() => setSheetOpen(true)}
        aria-label={t.emptyPointTitle}
        className="absolute right-2 bottom-2 z-20 h-11 w-11 rounded-full bg-white border border-slate-200 shadow-lg flex items-center justify-center active:bg-slate-50"
      >
        <Sun className="w-5 h-5 text-amber-500" />
      </button>
    );
  }

  return (
    <aside
      style={compact ? undefined : { width: `${panelWidth}px` }}
      className={`absolute z-20 bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden ${
        compact
          ? 'inset-x-2 bottom-2 max-h-[58%] shadow-xl'
          : 'right-4 top-4 bottom-4 max-w-[calc(100vw-2rem)] shadow-sm'
      } ${isResizingPanel ? 'select-none ring-2 ring-sky-400/50' : ''}`}
    >
      {/* Left-Edge Horizontal Resize Handle (desktop only) */}
      {!compact && (
        <div
          role="separator"
          aria-orientation="vertical"
          onPointerDown={handleStartResize}
          className="absolute left-0 top-0 bottom-0 w-2.5 cursor-ew-resize z-30 group flex items-center justify-center hover:bg-sky-500/15 transition-colors"
        >
          <div
            className={`w-1 h-12 rounded-full transition-colors ${
              isResizingPanel
                ? 'bg-sky-600'
                : 'bg-slate-300/80 group-hover:bg-sky-500'
            }`}
          />
        </div>
      )}

      {/* Header + Optional Tabs */}
      <div className="px-4 py-3 border-b border-slate-200 shrink-0 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {effectiveTab === 'pv' ? (
                <SunMedium className="w-4 h-4 text-amber-500 shrink-0" />
              ) : (
                <Mountain className="w-4 h-4 text-pink-600 shrink-0" />
              )}
              <h2 className="text-sm font-semibold text-slate-900 leading-snug">
                {effectiveTab === 'pv' ? t.pvAnalysisTitle : t.selectedPointTitle}
              </h2>
            </div>
            {effectiveTab === 'point' && analysis && (
              <div className="mt-1 text-[11px] font-mono text-slate-500">
                {formatCoord(analysis.lat, 'N', 'S')} · {formatCoord(analysis.lon, 'E', 'W')}
              </div>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {compact ? (
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-50 transition-colors shrink-0"
                aria-label={t.collapsePanel}
                title={t.collapsePanel}
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleToggleWideWidth}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-50 transition-colors shrink-0"
                aria-label="Toggle width"
              >
                {panelWidth >= 560 ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
              </button>
            )}
            {effectiveTab === 'point' && analysis && (
              <button
                type="button"
                onClick={onClosePoint}
                title={t.closePanelTitle}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-50 transition-colors shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {showPvTab && (
          <div className="grid grid-cols-2 gap-1 bg-slate-100 p-1 rounded-lg">
            <button
              type="button"
              onClick={() => onChangeTab('point')}
              className={`py-1.5 px-2 rounded-md text-xs font-medium text-center leading-tight transition-colors ${
                effectiveTab === 'point'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.tabPointAnalysis}
            </button>
            <button
              type="button"
              onClick={() => onChangeTab('pv')}
              className={`py-1.5 px-2 rounded-md text-xs font-medium text-center leading-tight transition-colors ${
                effectiveTab === 'pv'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.tabPvAnalysis} ({pvAnalyses.length})
            </button>
          </div>
        )}
      </div>

      {effectiveTab === 'pv' ? renderPvContent() : renderPointContent()}
    </aside>
  );
}
