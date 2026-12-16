import { useEffect, useRef, useState } from 'react';
import { Wand2 } from 'lucide-react';
import type { Locale, SolarPanelArray, TerrainDataset } from '../types/solar';
import type { WeatherSettings } from '../utils/weatherSettings';
import { peekWeather } from '../utils/weatherStore';
import { optimizeArrayAngles, type OptimizeResult } from '../utils/pvOptimize';
import { weatherTexts } from '../i18n/weatherI18n';

interface Props {
  locale: Locale;
  terrain: TerrainDataset;
  array: SolarPanelArray;
  weatherSettings: WeatherSettings;
  onApply: (patch: { tiltDeg: number; azimuthDeg: number }) => void;
}

export function PvOptimize({ locale, terrain, array, weatherSettings, onApply }: Props) {
  const tx = weatherTexts(locale);
  const [lockAz, setLockAz] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<(OptimizeResult & { forId: string }) | null>(null);
  const cancelRef = useRef(false);
  useEffect(() => () => void (cancelRef.current = true), []);
  useEffect(() => setResult(null), [array.id]);

  const run = async () => {
    const entry =
      weatherSettings.mode === 'weather'
        ? peekWeather(array.lat, array.lon, weatherSettings.year, weatherSettings.model)
        : undefined;
    const prepared = entry?.status === 'ready' && entry.prepared ? entry.prepared : null;
    cancelRef.current = false;
    setBusy(true);
    setProgress(0);
    try {
      const r = await optimizeArrayAngles(terrain, array, prepared, lockAz, setProgress, () => cancelRef.current);
      if (r) setResult({ ...r, forId: array.id });
    } finally {
      setBusy(false);
    }
  };

  const gain = result && result.baseKwh > 0 ? (result.annualKwh / result.baseKwh - 1) * 100 : 0;
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-2 space-y-1.5" data-testid="pv-optimize">
      <button
        type="button"
        disabled={busy}
        onClick={run}
        className="w-full h-8 rounded-lg border border-amber-300 bg-white hover:bg-amber-50 text-[11px] font-semibold text-slate-800 flex items-center justify-center gap-1.5 disabled:opacity-60"
      >
        <Wand2 className="w-3.5 h-3.5" />
        <span>{busy ? `${tx.optRunning} ${(progress * 100).toFixed(0)}%` : tx.optBtn}</span>
      </button>
      <label className="flex items-center gap-1.5 text-[10px] text-slate-700">
        <input type="checkbox" checked={lockAz} onChange={(e) => setLockAz(e.target.checked)} />
        {tx.optLockAz}
      </label>
      {result && result.forId === array.id && (
        <div className="text-[10px] text-slate-800 leading-snug space-y-1">
          <div>
            {tx.optResult(result.tiltDeg, result.azimuthDeg, result.annualKwh, gain, result.usedWeather)}
          </div>
          <button
            type="button"
            onClick={() => onApply({ tiltDeg: result.tiltDeg, azimuthDeg: result.azimuthDeg })}
            className="h-7 px-2 rounded-md bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-semibold"
          >
            {tx.optApply}
          </button>
        </div>
      )}
    </div>
  );
}
