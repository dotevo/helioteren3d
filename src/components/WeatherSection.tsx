import { useEffect, useMemo, useRef, useState } from 'react';
import { CloudSun, Download, RefreshCw, Trash2, Upload } from 'lucide-react';
import type { Locale, SolarPanelArray, TerrainDataset } from '../types/solar';
import { weatherTexts } from '../i18n/weatherI18n';
import type { MountSettings } from '../utils/mounting';
import { clearWeatherCache, TYPICAL_YEAR, weatherCacheBytes, weatherCell, type PreparedWeather, type WeatherModel } from '../utils/weatherData';
import type { WeatherSettings } from '../utils/weatherSettings';
import { forgetWeatherEntries, importWeatherText, peekWeather, requestWeather, useCachedWeatherCells, useWeatherVersion } from '../utils/weatherStore';
import { WeatherDialog } from './WeatherDialog';

export interface WeatherLocation {
  lat: number;
  lon: number;
  source: 'point' | 'terrain' | 'view';
}

interface WeatherSectionProps {
  locale: Locale;
  settings: WeatherSettings;
  onChangeSettings: (patch: Partial<WeatherSettings>) => void;
  location: WeatherLocation;
  pvArrays: SolarPanelArray[];
  terrain: TerrainDataset | null;
  /** Selected array: used by the chart window for the PV part and its mounting sliders. */
  selectedArray: SolarPanelArray | null;
  onChangeMount: (patch: Partial<MountSettings>) => void;
  onAdjustStart?: () => void;
  onAdjustEnd?: () => void;
}

const MAX_WEATHER_FILE_BYTES = 12 * 1024 * 1024;

export function WeatherSection({
  locale,
  settings,
  onChangeSettings,
  location,
  pvArrays,
  terrain,
  selectedArray,
  onChangeMount,
  onAdjustStart,
  onAdjustEnd,
}: WeatherSectionProps) {
  const tx = weatherTexts(locale);
  const weatherVer = useWeatherVersion();
  const cachedCells = useCachedWeatherCells();
  const [multiFrom, setMultiFrom] = useState(new Date().getFullYear() - 5);
  const [multiTo, setMultiTo] = useState(new Date().getFullYear() - 1);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [cacheBytes, setCacheBytes] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const isWeather = settings.mode === 'weather';

  // Cells that matter: the weather location plus every placed array (deduplicated by 1 km cell).
  const targets = useMemo(() => {
    const seen = new Map<string, { lat: number; lon: number }>();
    for (const p of [{ lat: location.lat, lon: location.lon }, ...pvArrays]) {
      const c = weatherCell(p.lat, p.lon);
      if (!seen.has(c.key)) seen.set(c.key, { lat: c.lat, lon: c.lon });
    }
    return [...seen.values()];
  }, [location.lat, location.lon, pvArrays]);

  // Cache lookups only (never the network): ready data appears, the rest is marked "missing".
  useEffect(() => {
    const list = isWeather ? targets : targets.slice(0, 1);
    for (const t of list) requestWeather(t.lat, t.lon, settings.year, settings.model, false);
  }, [isWeather, targets, settings.year, settings.model, weatherVer]);

  const entries = targets.map((t) => peekWeather(t.lat, t.lon, settings.year, settings.model));
  const missing = targets.filter((_, i) => entries[i]?.status === 'missing');
  const loading = entries.some((e) => !e || e.status === 'loading');
  const errored = entries.find((e) => e?.status === 'error');
  const locEntry = peekWeather(location.lat, location.lon, settings.year, settings.model);

  useEffect(() => {
    let alive = true;
    {
      weatherCacheBytes().then(
        (b) => alive && setCacheBytes(b),
        () => undefined
      );
    }
    return () => {
      alive = false;
    };
  }, [locEntry?.status, missing.length]);

  const locCellInfo = weatherCell(location.lat, location.lon);
  const cachedYears = cachedCells
    .filter((c) => c.iy === locCellInfo.iy && c.ix === locCellInfo.ix && c.model === settings.model)
    .map((c) => c.year)
    .sort((a, b) => a - b);
  const cachedYearsKey = cachedYears.join(',');
  // Cache-only lookups so every cached year of this cell is available for the comparison charts.
  useEffect(() => {
    for (const y of cachedYearsKey ? cachedYearsKey.split(',').map(Number) : []) {
      requestWeather(location.lat, location.lon, y, settings.model, false);
    }
  }, [cachedYearsKey, location.lat, location.lon, settings.model]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const compareYears = useMemo<PreparedWeather[]>(() => {
    const out: PreparedWeather[] = [];
    for (const y of cachedYears) {
      const e = peekWeather(location.lat, location.lon, y, settings.model);
      if (e?.status === 'ready' && e.prepared) out.push(e.prepared);
    }
    return out;
  }, [cachedYearsKey, weatherVer, location.lat, location.lon, settings.model]);
  const multiMissing: number[] = [];
  for (let y = Math.min(multiFrom, multiTo); y <= Math.max(multiFrom, multiTo); y++) {
    if (!cachedYears.includes(y)) multiMissing.push(y);
  }
  const downloadYears = () => {
    for (const y of multiMissing) requestWeather(location.lat, location.lon, y, settings.model, true);
  };

  const thisYear = new Date().getFullYear();
  const years: number[] = [];
  for (let y = thisYear - 1; y >= thisYear - 8; y--) years.push(y);
  if (settings.year !== TYPICAL_YEAR && !years.includes(settings.year)) years.unshift(settings.year);

  const cellLabel = locEntry ? `${locEntry.cell.lat.toFixed(3)}, ${locEntry.cell.lon.toFixed(3)}` : '';
  const srcLabel = location.source === 'point' ? tx.locPoint : location.source === 'terrain' ? tx.locTerrain : tx.locView;

  const download = () => {
    for (const t of missing) requestWeather(t.lat, t.lon, settings.year, settings.model, true);
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_WEATHER_FILE_BYTES) {
      setMsg({ ok: false, text: tx.importBad('file too large') });
      return;
    }
    try {
      const e = await importWeatherText(await file.text());
      onChangeSettings({ mode: 'weather', year: e.year, model: e.model });
      setMsg({ ok: true, text: tx.importOk(e.year) });
    } catch (err) {
      setMsg({ ok: false, text: tx.importBad(err instanceof Error ? err.message : String(err)) });
    }
    if (fileRef.current) fileRef.current.value = '';
  };

  const btn = (active: boolean) =>
    `flex-1 px-2 py-1.5 text-[11px] font-semibold rounded-md border transition-colors ${
      active ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
    }`;

  return (
    <section className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/60 p-2.5">
      <span className="text-xs font-semibold text-slate-800 block">{tx.sectionTitle}</span>
      <div className="flex gap-1">
        <button type="button" className={btn(!isWeather)} onClick={() => onChangeSettings({ mode: 'ideal' })}>
          {tx.modeIdeal}
        </button>
        <button type="button" className={btn(isWeather)} onClick={() => onChangeSettings({ mode: 'weather' })}>
          {tx.modeWeather}
        </button>
      </div>

      {isWeather && (
        <div className="space-y-1.5">
          <p className="text-[10px] text-slate-500 leading-snug">{tx.modeHint}</p>
          <div className="grid grid-cols-2 gap-1.5">
            <label className="block space-y-0.5">
              <span className="text-[10px] text-slate-600">{tx.year}</span>
              <select
                value={settings.year}
                onChange={(e) => onChangeSettings({ year: Number(e.target.value) })}
                className="w-full h-7 text-[11px] rounded-md border border-slate-300 bg-white px-1"
              >
                <option value={TYPICAL_YEAR}>{tx.yearTypical(cachedYears.length)}</option>
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-0.5">
              <span className="text-[10px] text-slate-600">{tx.source}</span>
              <select
                value={settings.model}
                onChange={(e) => onChangeSettings({ model: e.target.value as WeatherModel })}
                className="w-full h-7 text-[11px] rounded-md border border-slate-300 bg-white px-1"
              >
                <option value="">{tx.sourceDefault}</option>
                <option value="era5">{tx.sourceEra5}</option>
                <option value="ecmwf_ifs">{tx.sourceIfs}</option>
              </select>
            </label>
          </div>

          <p className="text-[10px] text-slate-600 font-mono leading-snug">
            {tx.locLabel(srcLabel, `${location.lat.toFixed(3)}, ${location.lon.toFixed(3)}`)}
          </p>

          {loading && (
            <p className="text-[10px] text-slate-600 flex items-center gap-1">
              <RefreshCw className="w-3 h-3 animate-spin" />
              {tx.statusLoading}
            </p>
          )}
          {!loading && settings.year === TYPICAL_YEAR && missing.length > 0 && (
            <p className="text-[10px] text-amber-900 bg-amber-50 border border-amber-300 rounded-md p-2 leading-snug">
              {tx.typicalNeed(cachedYears.length)}
            </p>
          )}
          {settings.year === TYPICAL_YEAR && locEntry?.status === 'ready' && locEntry.prepared?.data.typicalOf && (
            <p className="text-[10px] text-slate-600 leading-snug">{tx.typicalInfo(locEntry.prepared.data.typicalOf)}</p>
          )}
          {!loading && settings.year !== TYPICAL_YEAR && missing.length > 0 && (
            <div className="space-y-1.5 rounded-md border border-amber-300 bg-amber-50 p-2">
              <p className="text-[10px] text-amber-900 leading-snug">{tx.missingMsg(settings.year, missing.length)}</p>
              <button
                type="button"
                onClick={download}
                className="w-full min-h-7 px-2 py-1 text-[10px] font-semibold rounded-md bg-amber-600 text-white hover:bg-amber-700 flex items-center justify-center gap-1"
              >
                <Download className="w-3.5 h-3.5" />
                {tx.downloadBtn(missing.length)}
              </button>
            </div>
          )}
          {errored && (
            <div className="space-y-1">
              <p className="text-[10px] text-rose-700 break-words">{tx.statusError(errored.error ?? '')}</p>
              <button
                type="button"
                onClick={() => {
                  for (const t of targets) requestWeather(t.lat, t.lon, settings.year, settings.model, true);
                }}
                className="h-6 px-2 text-[10px] font-semibold rounded border border-slate-300 bg-white hover:bg-slate-50"
              >
                {tx.retry}
              </button>
            </div>
          )}
          {locEntry?.status === 'ready' && (
            <p className="text-[10px] text-emerald-700 leading-snug">
              {locEntry.fromCache ? tx.statusCache(cellLabel) : tx.statusNetwork(cellLabel)}
            </p>
          )}

          <div className="space-y-1.5 rounded-md border border-slate-200 bg-white/70 p-2">
            <span className="text-[10px] font-semibold text-slate-700 block">{tx.multiTitle}</span>
            <div className="grid grid-cols-2 gap-1.5">
              {([['multiFrom', multiFrom, setMultiFrom], ['multiTo', multiTo, setMultiTo]] as const).map(([k, v, set]) => (
                <label key={k} className="block space-y-0.5">
                  <span className="text-[10px] text-slate-600">{tx[k]}</span>
                  <select
                    value={v}
                    onChange={(e) => set(Number(e.target.value))}
                    className="w-full h-7 text-[11px] rounded-md border border-slate-300 bg-white px-1"
                  >
                    {Array.from({ length: 12 }, (_, i) => thisYear - 1 - i).map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <p className="text-[10px] text-slate-500">{cachedYears.length ? tx.multiCached(cachedYears.join(', ')) : tx.multiNone}</p>
            {multiMissing.length > 0 && (
              <button
                type="button"
                onClick={downloadYears}
                className="w-full min-h-7 px-2 py-1 text-[10px] font-semibold rounded-md border border-slate-300 bg-white hover:bg-slate-50 flex items-center justify-center gap-1"
              >
                <Download className="w-3.5 h-3.5" />
                {tx.multiDownload(multiMissing.length)}
              </button>
            )}
          </div>
          <p className="text-[10px] text-slate-500 leading-snug">{tx.mapLegend}</p>
        </div>
      )}

        {!isWeather && locEntry?.status === 'missing' && (
          <button
            type="button"
            onClick={() => requestWeather(location.lat, location.lon, settings.year, settings.model, true)}
            className="w-full min-h-7 px-2 py-1 text-[10px] font-semibold rounded-md border border-slate-300 bg-white hover:bg-slate-50 flex items-center justify-center gap-1"
          >
            <Download className="w-3.5 h-3.5" />
            {tx.downloadForLocation(settings.year)}
          </button>
        )}
        {locEntry?.status === 'loading' && !isWeather && (
          <p className="text-[10px] text-slate-600 flex items-center gap-1">
            <RefreshCw className="w-3 h-3 animate-spin" />
            {tx.statusLoading}
          </p>
        )}
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            disabled={locEntry?.status !== 'ready'}
            onClick={() => setDialogOpen(true)}
            className="h-7 px-2 text-[10px] font-semibold rounded-md bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 flex items-center gap-1"
          >
            <CloudSun className="w-3.5 h-3.5" />
            {tx.openCharts}
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="h-7 px-2 text-[10px] font-semibold rounded-md border border-slate-300 bg-white hover:bg-slate-50 flex items-center gap-1"
          >
            <Upload className="w-3.5 h-3.5" />
            {tx.importFile}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => void handleFile(e.target.files?.[0])}
          />
        </div>
        {msg && <p className={`text-[10px] break-words ${msg.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{msg.text}</p>}

        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] text-slate-500 leading-snug">
            {cacheBytes !== null ? tx.cacheSize((cacheBytes / 1048576).toFixed(1)) : tx.cacheNote}
          </span>
          <button
            type="button"
            title={tx.cacheClear}
            aria-label={tx.cacheClear}
            onClick={() => {
              void clearWeatherCache().then(() => {
                forgetWeatherEntries();
                setCacheBytes(0);
              });
            }}
            className="h-6 w-6 shrink-0 flex items-center justify-center rounded border border-slate-200 text-slate-600 hover:bg-white"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      {dialogOpen && locEntry?.status === 'ready' && locEntry.prepared && (
        <WeatherDialog
          locale={locale}
          prepared={locEntry.prepared}
          cellLabel={cellLabel}
          terrain={terrain}
          compareYears={compareYears}
          typicalOf={locEntry.prepared.data.typicalOf}
          array={selectedArray && weatherCell(selectedArray.lat, selectedArray.lon).key === weatherCell(location.lat, location.lon).key ? selectedArray : null}
          onChangeMount={onChangeMount}
          onAdjustStart={onAdjustStart}
          onAdjustEnd={onAdjustEnd}
          onClose={() => setDialogOpen(false)}
        />
      )}
    </section>
  );
}
