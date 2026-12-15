import { MONTH_SHORT_BY_LOCALE } from '../i18n/translations';
import { weatherTexts } from '../i18n/weatherI18n';
import type { Locale } from '../types/solar';
import type { PointWeatherAnalysis } from '../utils/weatherPoint';
import { BarChart, LineChart } from './MiniCharts';

interface PointWeatherCompareProps {
  locale: Locale;
  /** Null while there is no data for the point's weather cell. */
  analysis: PointWeatherAnalysis | null;
  /** Show the "download it first" hint (real-year mode selected but no data). */
  showMissingHint: boolean;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10px] text-slate-500 leading-tight">{label}</div>
      <div className="text-xs font-mono font-semibold text-slate-900 tabular-nums">{value}</div>
    </div>
  );
}

export function PointWeatherCompare({ locale, analysis, showMissingHint }: PointWeatherCompareProps) {
  const tx = weatherTexts(locale);
  const months = MONTH_SHORT_BY_LOCALE[locale];
  if (!analysis) {
    return showMissingHint ? (
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-2.5 text-[11px] text-amber-900">{tx.ptMissing}</div>
    ) : null;
  }
  const a = analysis;
  const day = a.day;
  const pts = (hours: number[], v: number[]): Array<[number, number]> => hours.map((h, i) => [h, v[i]]);
  return (
    <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 space-y-2.5">
      <div className="text-[11px] font-semibold text-slate-800">{tx.ptTitle(a.year)}</div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-2">
        <Stat label={tx.ptStatDirectReal} value={`${a.annualDirectReal.toFixed(0)} kWh/m²`} />
        <Stat label={tx.ptStatDirectIdeal} value={`${a.annualDirectIdeal.toFixed(0)} kWh/m²`} />
        <Stat label={tx.ptStatLoss} value={`${a.directLossPct.toFixed(0)} %`} />
        <Stat label={tx.ptStatDiffuse} value={`${a.annualDiffuseReal.toFixed(0)} kWh/m²`} />
        <Stat label={tx.ptStatSun} value={`${a.sunHoursRealYear.toFixed(0)} / ${a.sunHoursIdealYear.toFixed(0)} h`} />
        <Stat label={tx.ptStatSvf} value={`${(a.skyViewFactor * 100).toFixed(0)} %`} />
      </div>
      <BarChart
        title={tx.ptMonthlyIrr}
        yLabel="kWh/m²"
        categories={months}
        series={[
          { label: tx.ptDirectIdeal, color: '#cbd5e1', values: a.monthDirectIdeal },
          { label: tx.ptDirectReal, color: '#f59e0b', values: a.monthDirectReal },
          { label: tx.ptDiffuseReal, color: '#38bdf8', values: a.monthDiffuseReal },
        ]}
      />
      <BarChart
        title={tx.ptMonthlySun}
        yLabel={tx.hoursH}
        categories={months}
        series={[
          { label: tx.ideal, color: '#cbd5e1', values: a.monthSunHoursIdeal },
          { label: tx.real, color: '#f59e0b', values: a.monthSunHoursReal },
        ]}
      />
      {day && (
        <LineChart
          title={tx.ptDayIrr(day.date)}
          xLabel={tx.hour}
          yLabel="W/m²"
          yMin={0}
          series={[
            { label: tx.ptDirectIdeal, color: '#94a3b8', dashed: true, points: pts(day.hours, day.directIdeal) },
            { label: tx.ptDirectReal, color: '#f59e0b', points: pts(day.hours, day.directReal) },
            { label: tx.ptDiffuseReal, color: '#38bdf8', points: pts(day.hours, day.diffuseReal) },
          ]}
        />
      )}
      <p className="text-[10px] text-slate-500 leading-snug">{tx.ptNote}</p>
    </div>
  );
}
