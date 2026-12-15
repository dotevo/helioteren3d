import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, X } from 'lucide-react';
import { MONTH_SHORT_BY_LOCALE } from '../i18n/translations';
import { weatherTexts } from '../i18n/weatherI18n';
import type { Locale, SolarPanelArray, TerrainDataset } from '../types/solar';
import type { MountSettings } from '../utils/mounting';
import { analyzeSolarPanelArray } from '../utils/solarMath';
import { weatherToJson, type PreparedWeather } from '../utils/weatherData';
import { analyzeSolarPanelArrayWeather } from '../utils/weatherPv';
import { BarChart, LineChart } from './MiniCharts';
import { MountControls } from './MountControls';

interface WeatherDialogProps {
  locale: Locale;
  prepared: PreparedWeather;
  /** Every cached real year of this cell (for the year comparison). */
  compareYears?: PreparedWeather[];
  typicalOf?: number[];
  cellLabel: string;
  terrain: TerrainDataset | null;
  array: SolarPanelArray | null;
  onChangeMount: (patch: Partial<MountSettings>) => void;
  onAdjustStart?: () => void;
  onAdjustEnd?: () => void;
  onClose: () => void;
}

interface WeatherStats {
  monthGhi: number[];
  monthDirect: number[];
  monthDiffuse: number[];
  monthSun: number[];
  monthCloud: number[];
  monthTMean: number[];
  monthTMin: number[];
  monthTMax: number[];
  dayGhi: number[];
  dayMax: number[];
  annualGhi: number;
  sunHours: number;
  cloudMean: number;
  tMean: number;
  tMin: number;
  tMax: number;
  windMean: number;
  bestDay: number;
  worstDay: number;
}

function computeStats(pw: PreparedWeather): WeatherStats {
  const w = pw.data;
  const nd = pw.dates.length;
  const z12 = () => new Array<number>(12).fill(0);
  const monthGhi = z12();
  const monthDirect = z12();
  const monthDiffuse = z12();
  const monthSunH = z12();
  const monthCloudS = z12();
  const monthTS = z12();
  const monthHours = z12();
  const monthDays = z12();
  const monthTMin = z12();
  const monthTMax = z12();
  const dayGhi = new Array<number>(nd).fill(0);
  const dayMax = new Array<number>(nd).fill(0);
  const dMin = new Array<number>(nd).fill(Infinity);
  const dMax = new Array<number>(nd).fill(-Infinity);
  const dMonth = new Array<number>(nd).fill(0);
  let wind = 0;
  let cloud = 0;
  let tSum = 0;
  let tMin = Infinity;
  let tMax = -Infinity;
  let sun = 0;
  for (let i = 0; i < pw.n; i++) {
    const m = pw.month[i];
    const d = pw.dayIndex[i];
    const g = w.ghi[i];
    const dh = Math.min(g, w.dhi[i]);
    monthGhi[m] += g / 1000;
    monthDiffuse[m] += dh / 1000;
    monthDirect[m] += (g - dh) / 1000;
    if (w.dni[i] > 120) {
      monthSunH[m] += 1;
      sun += 1;
    }
    monthCloudS[m] += w.cloud[i];
    monthTS[m] += w.tAmb[i];
    monthHours[m] += 1;
    dayGhi[d] += g / 1000;
    if (g > dayMax[d]) dayMax[d] = g;
    if (w.tAmb[i] < dMin[d]) dMin[d] = w.tAmb[i];
    if (w.tAmb[i] > dMax[d]) dMax[d] = w.tAmb[i];
    dMonth[d] = m;
    wind += w.wind[i];
    cloud += w.cloud[i];
    tSum += w.tAmb[i];
    if (w.tAmb[i] < tMin) tMin = w.tAmb[i];
    if (w.tAmb[i] > tMax) tMax = w.tAmb[i];
  }
  for (let d = 0; d < nd; d++) {
    const m = dMonth[d];
    monthDays[m] += 1;
    monthTMin[m] += dMin[d];
    monthTMax[m] += dMax[d];
  }
  const per = (a: number[], b: number[]) => a.map((v, i) => (b[i] > 0 ? v / b[i] : 0));
  let best = 0;
  let worst = 0;
  for (let d = 1; d < nd; d++) {
    if (dayGhi[d] > dayGhi[best]) best = d;
    if (dayGhi[d] < dayGhi[worst]) worst = d;
  }
  return {
    monthGhi,
    monthDirect,
    monthDiffuse,
    monthSun: per(monthSunH, monthDays),
    monthCloud: per(monthCloudS, monthHours),
    monthTMean: per(monthTS, monthHours),
    monthTMin: per(monthTMin, monthDays),
    monthTMax: per(monthTMax, monthDays),
    dayGhi,
    dayMax,
    annualGhi: monthGhi.reduce((a, b) => a + b, 0),
    sunHours: sun,
    cloudMean: cloud / Math.max(1, pw.n),
    tMean: tSum / Math.max(1, pw.n),
    tMin,
    tMax,
    windMean: wind / Math.max(1, pw.n),
    bestDay: best,
    worstDay: worst,
  };
}

function heatColor(v: number): [number, number, number] {
  // 0..1000 W/m2 : dark blue -> cyan -> yellow -> red
  const x = Math.min(1, Math.max(0, v / 1000));
  const stops: Array<[number, [number, number, number]]> = [
    [0, [15, 23, 42]],
    [0.25, [14, 116, 144]],
    [0.55, [250, 204, 21]],
    [1, [220, 38, 38]],
  ];
  for (let k = 1; k < stops.length; k++) {
    if (x <= stops[k][0]) {
      const [a, ca] = stops[k - 1];
      const [b, cb] = stops[k];
      const f = (x - a) / (b - a);
      return [ca[0] + (cb[0] - ca[0]) * f, ca[1] + (cb[1] - ca[1]) * f, ca[2] + (cb[2] - ca[2]) * f];
    }
  }
  return stops[stops.length - 1][1];
}

function HeatMap({ pw, day, onPick, title, hint }: { pw: PreparedWeather; day: number; onPick: (d: number) => void; title: string; hint: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const nd = pw.dates.length;
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const img = ctx.createImageData(nd, 24);
    for (let d = 0; d < nd; d++) {
      for (let h = 0; h < pw.dayCount[d]; h++) {
        const i = pw.dayStart[d] + h;
        const hr = pw.hourLocal[i];
        const [r, g, b] = heatColor(pw.data.ghi[i]);
        const o = ((23 - hr) * nd + d) * 4;
        img.data[o] = r;
        img.data[o + 1] = g;
        img.data[o + 2] = b;
        img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [pw, nd]);
  return (
    <figure className="rounded-lg border border-slate-200 bg-white p-2">
      <figcaption className="text-[11px] font-semibold text-slate-800 mb-1">{title}</figcaption>
      <div className="relative">
        <canvas
          ref={ref}
          width={nd}
          height={24}
          role="img"
          aria-label={title}
          className="w-full h-32 cursor-crosshair rounded"
          style={{ imageRendering: 'pixelated' }}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            onPick(Math.min(nd - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * nd))));
          }}
        />
        <div
          className="absolute top-0 bottom-0 w-px bg-white/90 pointer-events-none"
          style={{ left: `${((day + 0.5) / nd) * 100}%` }}
        />
      </div>
      <p className="text-[10px] text-slate-500 mt-1">{hint}</p>
    </figure>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10px] text-slate-500 leading-tight">{label}</div>
      <div className="text-sm font-mono font-semibold text-slate-900 tabular-nums">{value}</div>
    </div>
  );
}

export function WeatherDialog({
  locale,
  prepared: pw,
  compareYears = [],
  typicalOf,
  cellLabel,
  terrain,
  array,
  onChangeMount,
  onAdjustStart,
  onAdjustEnd,
  onClose,
}: WeatherDialogProps) {
  const tx = weatherTexts(locale);
  const months = MONTH_SHORT_BY_LOCALE[locale];
  const w = pw.data;
  const stats = useMemo(() => computeStats(pw), [pw]);
  const [day, setDay] = useState(stats.bestDay);
  const nd = pw.dates.length;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const deferredArray = useDeferredValue(array);
  const pv = useMemo(() => {
    if (!terrain || !deferredArray) return null;
    const real = analyzeSolarPanelArrayWeather(terrain, deferredArray, pw, 172, 12);
    const ideal = analyzeSolarPanelArray(terrain, deferredArray, 172, 12);
    return { real, ideal };
  }, [terrain, deferredArray, pw]);

  const hoursOfDay = (d: number): number[] => {
    const out: number[] = [];
    for (let h = 0; h < pw.dayCount[d]; h++) out.push(pw.dayStart[d] + h);
    return out;
  };
  const idxs = hoursOfDay(day);
  const dayPts = (arr: ArrayLike<number>): Array<[number, number]> => idxs.map((i) => [pw.hourLocal[i], arr[i]]);

  const monthCellTemp = useMemo(() => {
    const det = pv?.real.weather;
    if (!det) return null;
    const s = new Array<number>(12).fill(0);
    const c = new Array<number>(12).fill(0);
    const a = new Array<number>(12).fill(0);
    for (let i = 0; i < pw.n; i++) {
      if (det.hourlyPoaWm2[i] > 50) {
        s[pw.month[i]] += det.hourlyCellTempC[i];
        a[pw.month[i]] += w.tAmb[i];
        c[pw.month[i]] += 1;
      }
    }
    return { cell: s.map((v, m) => (c[m] ? v / c[m] : 0)), air: a.map((v, m) => (c[m] ? v / c[m] : 0)) };
  }, [pv, pw, w]);

  const yearCmp = useMemo(() => {
    return compareYears.map((p) => {
      const st = computeStats(p);
      const pvYear = terrain && deferredArray ? analyzeSolarPanelArrayWeather(terrain, deferredArray, p, 172, 12).annualKwh : null;
      return { year: p.data.year, st, pvYear };
    });
  }, [compareYears, terrain, deferredArray]);

  const mIdx = months.map((_, i) => i + 1);
  const det = pv?.real.weather;
  const diffPct = pv && pv.ideal.annualKwh > 0 ? (pv.real.annualKwh / pv.ideal.annualKwh - 1) * 100 : 0;

  const saveJson = () => {
    const blob = new Blob([weatherToJson(w)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `weather-${w.year}-${cellLabel.replace(/[^0-9.-]+/g, '_')}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const node = (
    <div
      className="fixed inset-0 z-[100] flex items-stretch sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={typicalOf ? tx.dlgTitleTypical(cellLabel) : tx.dlgTitle(cellLabel, w.year)}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-5xl max-h-dvh sm:max-h-[92dvh] flex flex-col bg-slate-50 sm:rounded-2xl shadow-2xl overflow-hidden">
        <header className="flex items-start gap-3 px-4 py-3 bg-white border-b border-slate-200">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-slate-900 break-words">{typicalOf ? tx.dlgTitleTypical(cellLabel) : tx.dlgTitle(cellLabel, w.year)}</h2>
            <div className="text-[11px] text-slate-600 break-words">
              {w.source} {w.model ? `· ${w.model}` : ''} · {w.timezone}
            </div>
          </div>
          <button
            type="button"
            onClick={saveJson}
            className="h-8 px-2 text-[11px] font-semibold rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 flex items-center gap-1"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{tx.saveJson}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={tx.close}
            className="h-8 w-8 flex items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3">
          <section className="rounded-lg border border-slate-200 bg-white p-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <Stat label={tx.statGhi} value={`${stats.annualGhi.toFixed(0)} ${tx.kwhM2}`} />
            <Stat label={tx.statSun} value={`${stats.sunHours} ${tx.hoursH}`} />
            <Stat label={tx.statCloud} value={`${stats.cloudMean.toFixed(0)} %`} />
            <Stat label={tx.statTemp} value={`${stats.tMean.toFixed(1)} °C`} />
            <Stat label={tx.statMaxTemp} value={`${stats.tMin.toFixed(0)} … ${stats.tMax.toFixed(0)} °C`} />
            <Stat label={tx.statWind} value={`${stats.windMean.toFixed(1)} m/s`} />
          </section>

          {array && (
            <section className="rounded-lg border border-slate-200 bg-white p-3 space-y-3">
              <h3 className="text-xs font-semibold text-slate-900">
                {tx.secArray}: {array.name}
              </h3>
              <div className="grid gap-3 md:grid-cols-[18rem_1fr] items-start">
                <MountControls
                  tx={tx}
                  mount={array}
                  onChange={onChangeMount}
                  onAdjustStart={onAdjustStart}
                  onAdjustEnd={onAdjustEnd}
                  showChart={false}
                />
                {pv && det && (
                  <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                    <Stat label={tx.statYield} value={`${pv.real.annualKwh.toFixed(0)} ${tx.kwh}`} />
                    <Stat label={tx.statYieldIdeal} value={`${pv.ideal.annualKwh.toFixed(0)} ${tx.kwh}`} />
                    <Stat label={tx.statCloudLoss} value={`${diffPct > 0 ? '+' : ''}${diffPct.toFixed(1)} %`} />
                    <Stat label={tx.statSpecific} value={`${(pv.real.annualKwh / Math.max(0.01, array.powerKwp)).toFixed(0)} kWh/kWp`} />
                    <Stat label={tx.statPoa} value={`${det.annualPoaKwhM2.toFixed(0)} ${tx.kwhM2}`} />
                    <Stat label={tx.statCellAvg} value={`${det.avgCellTempC.toFixed(1)} °C`} />
                    <Stat label={tx.statCellMax} value={`${det.maxCellTempC.toFixed(0)} °C`} />
                  </div>
                )}
              </div>
              {pv && det && monthCellTemp && (
                <div className="grid gap-3 md:grid-cols-2">
                  <BarChart
                    title={tx.chMonthlyReal}
                    yLabel={tx.kwh}
                    categories={months}
                    series={[
                      { label: tx.real, color: '#0369a1', values: pv.real.monthlyKwh },
                      { label: tx.ideal, color: '#94a3b8', values: pv.ideal.monthlyKwh },
                    ]}
                  />
                  <LineChart
                    title={tx.chCellTemp}
                    xLabel={tx.month}
                    yLabel="°C"
                    series={[
                      { label: tx.cell, color: '#dc2626', points: mIdx.map((m, i) => [m, monthCellTemp.cell[i]]) },
                      { label: tx.ambient, color: '#0891b2', dashed: true, points: mIdx.map((m, i) => [m, monthCellTemp.air[i]]) },
                    ]}
                  />
                  <LineChart
                    title={tx.chDaily}
                    xLabel={tx.day}
                    yLabel={tx.kwh}
                    series={[{ label: tx.real, color: '#0369a1', points: Array.from(det.dailyKwh, (v, d) => [d + 1, v] as [number, number]) }]}
                    yMin={0}
                    markerX={day + 1}
                  />
                </div>
              )}
            </section>
          )}

          <section className="grid gap-3 md:grid-cols-2">
            <BarChart
              title={tx.chMonthlyGhi}
              yLabel={tx.kwhM2}
              categories={months}
              series={[
                { label: tx.direct, color: '#f59e0b', values: stats.monthDirect },
                { label: tx.diffuse, color: '#38bdf8', values: stats.monthDiffuse },
              ]}
            />
            <LineChart
              title={tx.chMonthlyCloud}
              xLabel={tx.month}
              yLabel="h / %"
              series={[
                { label: tx.sunHours, color: '#f59e0b', points: mIdx.map((m, i) => [m, stats.monthSun[i]]) },
                { label: tx.cloudPct, color: '#64748b', dashed: true, points: mIdx.map((m, i) => [m, stats.monthCloud[i]]) },
              ]}
              yMin={0}
            />
            <LineChart
              title={tx.chDailyGhi}
              xLabel={tx.day}
              yLabel={tx.kwhM2}
              series={[{ label: tx.chDailyGhi, color: '#d97706', points: stats.dayGhi.map((v, d) => [d + 1, v] as [number, number]) }]}
              yMin={0}
              markerX={day + 1}
            />
            <LineChart
              title={tx.chTemp}
              xLabel={tx.month}
              yLabel="°C"
              series={[
                { label: tx.tMax, color: '#dc2626', points: mIdx.map((m, i) => [m, stats.monthTMax[i]]) },
                { label: tx.tMean, color: '#0f172a', points: mIdx.map((m, i) => [m, stats.monthTMean[i]]) },
                { label: tx.tMin, color: '#2563eb', points: mIdx.map((m, i) => [m, stats.monthTMin[i]]) },
              ]}
            />
          </section>

          {yearCmp.length >= 2 && (
            <section className="rounded-lg border border-slate-200 bg-white p-3 space-y-3">
              <h3 className="text-xs font-semibold text-slate-900">{tx.cmpTitle}</h3>
              <div className="grid gap-3 md:grid-cols-2">
                <BarChart
                  title={tx.cmpGhi}
                  yLabel={tx.kwhM2}
                  categories={yearCmp.map((y) => String(y.year))}
                  series={[{ label: tx.statGhi, color: '#d97706', values: yearCmp.map((y) => y.st.annualGhi) }]}
                />
                <LineChart
                  title={tx.cmpMonthly}
                  xLabel={tx.month}
                  yLabel={tx.kwhM2}
                  yMin={0}
                  series={yearCmp.map((y, k) => ({
                    label: String(y.year),
                    color: ['#0369a1', '#d97706', '#16a34a', '#dc2626', '#7c3aed', '#0891b2', '#ca8a04', '#be185d', '#475569', '#65a30d', '#ea580c', '#0f766e'][k % 12],
                    points: y.st.monthGhi.map((v, m) => [m + 1, v] as [number, number]),
                  }))}
                />
                {yearCmp.every((y) => y.pvYear !== null) && (
                  <BarChart
                    title={tx.cmpPv}
                    yLabel={tx.kwh}
                    categories={yearCmp.map((y) => String(y.year))}
                    series={[{ label: tx.real, color: '#0369a1', values: yearCmp.map((y) => y.pvYear ?? 0) }]}
                  />
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[11px] font-mono tabular-nums">
                  <thead>
                    <tr className="text-left text-slate-500">
                      <th className="pr-3 font-normal">{tx.cmpYear}</th>
                      <th className="pr-3 font-normal">GHI</th>
                      <th className="pr-3 font-normal">{tx.cmpCloud}</th>
                      <th className="pr-3 font-normal">{tx.cmpTemp}</th>
                      <th className="pr-3 font-normal">{tx.statSun}</th>
                      {yearCmp.every((y) => y.pvYear !== null) && <th className="font-normal">PV</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {yearCmp.map((y) => (
                      <tr key={y.year} className="border-t border-slate-100">
                        <td className="pr-3 font-semibold">{y.year}</td>
                        <td className="pr-3">{y.st.annualGhi.toFixed(0)}</td>
                        <td className="pr-3">{y.st.cloudMean.toFixed(0)} %</td>
                        <td className="pr-3">{y.st.tMean.toFixed(1)} °C</td>
                        <td className="pr-3">{y.st.sunHours} h</td>
                        {y.pvYear !== null && <td>{y.pvYear.toFixed(0)} kWh</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <HeatMap pw={pw} day={day} onPick={setDay} title={tx.chHeat} hint={tx.heatHint} />

          <section className="rounded-lg border border-slate-200 bg-white p-3 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-[11px] text-slate-700 flex items-center gap-2 flex-1 min-w-[12rem]">
                <span className="font-semibold whitespace-nowrap">
                  {tx.day}: {pw.dates[day]}
                </span>
                <input
                  type="range"
                  min={0}
                  max={nd - 1}
                  value={day}
                  onChange={(e) => setDay(Number(e.target.value))}
                  className="flex-1 accent-cyan-700"
                />
              </label>
              <button type="button" onClick={() => setDay(stats.bestDay)} className="h-7 px-2 text-[10px] font-semibold rounded border border-slate-300 bg-white hover:bg-slate-50">
                {tx.bestDay}
              </button>
              <button type="button" onClick={() => setDay(stats.worstDay)} className="h-7 px-2 text-[10px] font-semibold rounded border border-slate-300 bg-white hover:bg-slate-50">
                {tx.worstDay}
              </button>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <LineChart
                title={tx.chDayIrr}
                xLabel={tx.hour}
                yLabel="W/m²"
                series={[
                  { label: 'GHI', color: '#d97706', points: dayPts(w.ghi) },
                  { label: 'DNI', color: '#dc2626', dashed: true, points: dayPts(w.dni) },
                  { label: tx.diffuse, color: '#38bdf8', points: dayPts(w.dhi) },
                ]}
                yMin={0}
              />
              <LineChart
                title={tx.chDayTemp}
                xLabel={tx.hour}
                yLabel="°C · m/s"
                series={[
                  { label: tx.ambient + ' °C', color: '#0f172a', points: dayPts(w.tAmb) },
                  { label: tx.wind, color: '#64748b', dashed: true, points: dayPts(w.wind) },
                  { label: tx.cloudPct.replace('[%]', '[%/10]'), color: '#94a3b8', points: idxs.map((i) => [pw.hourLocal[i], w.cloud[i] / 10] as [number, number]) },
                ]}
              />
              {det && (
                <>
                  <LineChart
                    title={tx.chDayPower}
                    xLabel={tx.hour}
                    yLabel="kW"
                    series={[{ label: tx.real, color: '#0369a1', points: dayPts(det.hourlyKw) }]}
                    yMin={0}
                  />
                  <LineChart
                    title={tx.chDayCell}
                    xLabel={tx.hour}
                    yLabel="°C"
                    series={[
                      { label: tx.cell, color: '#dc2626', points: dayPts(det.hourlyCellTempC) },
                      { label: tx.ambient, color: '#0891b2', dashed: true, points: dayPts(w.tAmb) },
                    ]}
                  />
                </>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );

  return createPortal(node, document.body);
}
