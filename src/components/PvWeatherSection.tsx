import { useEffect, useRef, useState } from 'react';
import { CloudSun, RefreshCw, Trash2, Upload } from 'lucide-react';
import type { Locale, SolarPanelArray, TerrainDataset } from '../types/solar';
import { weatherTexts } from '../i18n/weatherI18n';
import type { MountSettings } from '../utils/mounting';
import { clearWeatherCache, weatherCacheBytes, type WeatherModel } from '../utils/weatherData';
import type { WeatherSettings } from '../utils/weatherSettings';
import { forgetWeatherEntries, importWeatherText, peekWeather, requestWeather, useWeatherVersion } from '../utils/weatherStore';
import { MountControls } from './MountControls';
import { WeatherDialog } from './WeatherDialog';

interface PvWeatherSectionProps {
  locale: Locale;
  settings: WeatherSettings;
  onChangeSettings: (patch: Partial<WeatherSettings>) => void;
  mount: MountSettings;
  onChangeMount: (patch: Partial<MountSettings>) => void;
  onAdjustStart?: () => void;
  onAdjustEnd?: () => void;
  terrain: TerrainDataset | null;
  /** Selected array (null while the draft is edited). */
  array: SolarPanelArray | null;
  panelModelId: string;
  panelParams: Record<string, number> | undefined;
  tempOffsetC: number;
  pvArrays: SolarPanelArray[];
}

const MAX_WEATHER_FILE_BYTES = 12 * 1024 * 1024;

export function PvWeatherSection({
  locale,
  settings,
  onChangeSettings,
  mount,
  onChangeMount,
  onAdjustStart,
  onAdjustEnd,
  terrain,
  array,
  pvArrays,
}: PvWeatherSectionProps) {
  const tx = weatherTexts(locale);
  useWeatherVersion();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [cacheBytes, setCacheBytes] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const locArr = array ?? pvArrays[0] ?? null;
  const entry = settings.mode === 'weather' && locArr ? peekWeather(locArr.lat, locArr.lon, settings.year, settings.model) : undefined;

  useEffect(() => {
    let alive = true;
    if (settings.mode === 'weather') {
      weatherCacheBytes().then(
        (b) => alive && setCacheBytes(b),
        () => undefined
      );
    }
    return () => {
      alive = false;
    };
  }, [settings.mode, entry?.status]);

  const thisYear = new Date().getFullYear();
  const years: number[] = [];
  for (let y = thisYear - 1; y >= thisYear - 8; y--) years.push(y);
  if (!years.includes(settings.year)) years.unshift(settings.year);

  const cellLabel = entry ? `${entry.cell.lat.toFixed(3)}, ${entry.cell.lon.toFixed(3)}` : '';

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
    <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/60 p-2">
      <span className="text-[11px] font-semibold text-slate-800 block">{tx.title}</span>
      <div className="flex gap-1">
        <button type="button" className={btn(settings.mode === 'ideal')} onClick={() => onChangeSettings({ mode: 'ideal' })}>
          {tx.modeIdeal}
        </button>
        <button type="button" className={btn(settings.mode === 'weather')} onClick={() => onChangeSettings({ mode: 'weather' })}>
          {tx.modeWeather}
        </button>
      </div>

      {settings.mode === 'weather' && (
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

          {!locArr && <p className="text-[10px] text-amber-700">{tx.noArray}</p>}
          {locArr && !entry && <p className="text-[10px] text-slate-500">{tx.statusLoading}</p>}
          {entry?.status === 'loading' && (
            <p className="text-[10px] text-slate-600 flex items-center gap-1">
              <RefreshCw className="w-3 h-3 animate-spin" />
              {tx.statusLoading}
            </p>
          )}
          {entry?.status === 'ready' && (
            <p className="text-[10px] text-emerald-700 leading-snug">
              {entry.fromCache ? tx.statusCache(cellLabel) : tx.statusNetwork(cellLabel)}
            </p>
          )}
          {entry?.status === 'error' && locArr && (
            <div className="space-y-1">
              <p className="text-[10px] text-rose-700 break-words">{tx.statusError(entry.error ?? '')}</p>
              <button
                type="button"
                onClick={() => requestWeather(locArr.lat, locArr.lon, settings.year, settings.model, true)}
                className="h-6 px-2 text-[10px] font-semibold rounded border border-slate-300 bg-white hover:bg-slate-50"
              >
                {tx.retry}
              </button>
            </div>
          )}

          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              disabled={entry?.status !== 'ready'}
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
        </div>
      )}

      <MountControls
        tx={tx}
        mount={mount}
        onChange={onChangeMount}
        onAdjustStart={onAdjustStart}
        onAdjustEnd={onAdjustEnd}
      />

      {dialogOpen && entry?.status === 'ready' && entry.prepared && (
        <WeatherDialog
          locale={locale}
          prepared={entry.prepared}
          cellLabel={cellLabel}
          terrain={terrain}
          array={array}
          onChangeMount={onChangeMount}
          onAdjustStart={onAdjustStart}
          onAdjustEnd={onAdjustEnd}
          onClose={() => setDialogOpen(false)}
        />
      )}
    </div>
  );
}
