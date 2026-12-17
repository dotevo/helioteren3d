import { useRef, useState } from 'react';
import type { Locale, SolarPanelArrayAnalysis } from '../types/solar';
import { weatherTexts } from '../i18n/weatherI18n';
import { buildPvCsv, buildPvReportHtml, downloadText, openReportWindow, writeReport, type ReportExtras } from '../utils/pvExport';
import { DEFAULT_STORAGE, sanitizeStorage, type LoadProfile, type StorageOptions } from '../utils/pvStorage';

const KEY = 'helioteren_report_options';

interface Opts {
  orientation: boolean;
  storage: StorageOptions;
}

function load(): Opts {
  try {
    const j = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (j && typeof j === 'object') return { orientation: j.orientation !== false, storage: sanitizeStorage(j.storage ?? {}) };
  } catch {
    /* ignore */
  }
  return { orientation: true, storage: DEFAULT_STORAGE };
}

interface Props {
  locale: Locale;
  pvAnalyses: SolarPanelArrayAnalysis[];
  getReportExtras?: (o: { orientation: boolean; storage: StorageOptions }) => Promise<ReportExtras>;
}

export function ReportControls({ locale, pvAnalyses, getReportExtras }: Props) {
  const pl = locale === 'pl';
  const L = (a: string, b: string) => (pl ? a : b);
  const wt = weatherTexts(locale);
  const [opts, setOpts] = useState<Opts>(load);
  const [busy, setBusy] = useState(false);
  const [modalHtml, setModalHtml] = useState<string | null>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);

  const update = (next: Opts) => {
    setOpts(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };
  const setStorage = (patch: Partial<StorageOptions>) => update({ ...opts, storage: sanitizeStorage({ ...opts.storage, ...patch }) });

  const generate = async () => {
    const w = openReportWindow(L('Generuję raport…', 'Building the report…'));
    if (!w) {
      window.alert(L('Przeglądarka zablokowała nowe okno. Zezwól na wyskakujące okna dla tej strony.', 'The browser blocked the new window. Allow pop-ups for this page.'));
      return;
    }
    setBusy(true);
    try {
      const extras = (await getReportExtras?.({ orientation: opts.orientation, storage: opts.storage })) ?? { mapImage: null, horizons: [] };
      writeReport(w, buildPvReportHtml(pvAnalyses, locale, wt.expTitle, extras));
    } catch (e) {
      w.close();
      window.alert(String(e instanceof Error ? e.message : e));
    } finally {
      setBusy(false);
    }
  };

  const showInPage = async () => {
    setBusy(true);
    try {
      const extras = (await getReportExtras?.({ orientation: opts.orientation, storage: opts.storage })) ?? { mapImage: null, horizons: [] };
      setModalHtml(buildPvReportHtml(pvAnalyses, locale, wt.expTitle, extras));
    } catch (e) {
      window.alert(String(e instanceof Error ? e.message : e));
    } finally {
      setBusy(false);
    }
  };

  const setScenario = (i: number, v: number) => {
    const list = [...opts.storage.dailyKwh];
    list[i] = v;
    setStorage({ dailyKwh: list });
  };
  const setVariant = (i: number, v: number) => {
    const list = [...opts.storage.batteryVariants];
    list[i] = v;
    setStorage({ batteryVariants: list });
  };
  const setPvSize = (i: number, v: number) => {
    const list = [...opts.storage.pvSizes];
    while (list.length < 2) list.push(0);
    list[i] = v;
    setStorage({ pvSizes: list });
  };
  const addScenario = () => setStorage({ dailyKwh: [...opts.storage.dailyKwh, 10].slice(0, 3) });
  const removeScenario = (i: number) => setStorage({ dailyKwh: opts.storage.dailyKwh.filter((_, k) => k !== i) });

  return (
    <div className="space-y-1.5" data-testid="report-controls">
      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() =>
            downloadText(`helioteren-pv-${new Date().toISOString().slice(0, 10)}.csv`, buildPvCsv(pvAnalyses, locale), 'text/csv;charset=utf-8')
          }
          className="h-8 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-800"
        >
          {wt.expCsv}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={generate}
          className="h-8 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-[11px] font-semibold text-slate-900 disabled:opacity-60"
        >
          {busy ? L('Liczę…', 'Working…') : wt.expReport}
        </button>
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={showInPage}
        data-testid="decision-btn"
        className="w-full h-8 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-800 disabled:opacity-60"
      >
        {busy ? L('Liczę…', 'Working…') : L('Analiza decyzyjna (okno na stronie)', 'Decision analysis (in-page window)')}
      </button>
      {modalHtml && (
        <div className="fixed inset-0 z-[100] bg-slate-900/50 flex items-center justify-center p-2 sm:p-6" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl h-full max-h-[94vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-slate-200">
              <div className="text-sm font-semibold text-slate-800">{wt.expTitle}</div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => frameRef.current?.contentWindow?.print()}
                  className="h-8 px-3 rounded-lg border border-slate-200 text-[12px] font-semibold hover:bg-slate-50"
                >
                  {L('Drukuj / PDF', 'Print / PDF')}
                </button>
                <button
                  type="button"
                  onClick={() => setModalHtml(null)}
                  className="h-8 px-3 rounded-lg bg-slate-800 text-white text-[12px] font-semibold hover:bg-slate-700"
                >
                  {L('Zamknij', 'Close')}
                </button>
              </div>
            </div>
            <iframe
              ref={frameRef}
              title="report"
              srcDoc={modalHtml}
              sandbox="allow-same-origin allow-modals"
              className="flex-1 w-full border-0"
            />
          </div>
        </div>
      )}
      <details className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5">
        <summary className="cursor-pointer text-[11px] font-semibold text-slate-700">{L('Ustawienia raportu', 'Report options')}</summary>
        <div className="mt-2 space-y-1.5">
          <label className="flex items-center gap-1.5 text-[11px] text-slate-700">
            <input type="checkbox" checked={opts.orientation} onChange={(e) => update({ ...opts, orientation: e.target.checked })} />
            {L('Analiza kierunków i nachyleń (kilka sekund)', 'Direction & tilt study (a few seconds)')}
          </label>
          <label className="flex items-center gap-1.5 text-[11px] text-slate-700">
            <input type="checkbox" checked={opts.storage.enabled} onChange={(e) => setStorage({ enabled: e.target.checked })} />
            {L('Godziny produkcji i magazyn energii', 'Hourly production & battery sizing')}
          </label>
          {opts.storage.enabled && (
            <div className="space-y-1.5 pl-1 border-l-2 border-amber-200">
              <div className="text-[11px] text-slate-700">{L('Scenariusze zużycia dobowego [kWh/dobę]', 'Daily consumption scenarios [kWh/day]')}</div>
              <div className="flex flex-wrap items-center gap-1.5">
                {opts.storage.dailyKwh.map((v, i) => (
                  <span key={i} className="flex items-center gap-0.5">
                    <input
                      type="number"
                      step={1}
                      min={0.5}
                      value={v}
                      onChange={(e) => setScenario(i, e.target.value === '' ? 0.5 : Number(e.target.value))}
                      className="w-14 h-6 rounded border border-slate-200 px-1 text-right tabular-nums text-[11px]"
                    />
                    {opts.storage.dailyKwh.length > 1 && (
                      <button type="button" onClick={() => removeScenario(i)} className="text-slate-400 hover:text-rose-600 text-xs" aria-label="remove">×</button>
                    )}
                  </span>
                ))}
                {opts.storage.dailyKwh.length < 3 && (
                  <button type="button" onClick={addScenario} className="h-6 px-1.5 rounded border border-slate-200 text-[11px] text-slate-600">+</button>
                )}
              </div>
              <div className="text-[11px] text-slate-700 pt-1">{L('Magazyn energii', 'Battery')}</div>
              <label className="flex items-center justify-between gap-2 text-[11px] text-slate-700">
                <span>{L('Twój magazyn [kWh]', 'Your battery [kWh]')}</span>
                <input
                  type="number"
                  step={1}
                  min={0}
                  value={opts.storage.myBatteryKwh}
                  onChange={(e) => setStorage({ myBatteryKwh: Number(e.target.value) })}
                  className="w-16 h-6 rounded border border-slate-200 px-1 text-right tabular-nums"
                />
              </label>
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-700">
                <span>{L('Warianty do porównania [kWh]', 'Variants to compare [kWh]')}</span>
                <span className="flex gap-1">
                  {[0, 1, 2, 3].map((i) => (
                    <input
                      key={i}
                      type="number"
                      step={1}
                      min={0}
                      value={opts.storage.batteryVariants[i] ?? ''}
                      placeholder="–"
                      onChange={(e) => {
                        const list = [...opts.storage.batteryVariants];
                        if (e.target.value === '') list.splice(i, 1);
                        else list[i] = Number(e.target.value);
                        setStorage({ batteryVariants: list });
                      }}
                      className="w-11 h-6 rounded border border-slate-200 px-1 text-right tabular-nums"
                    />
                  ))}
                </span>
              </div>
              <label className="flex items-center justify-between gap-2 text-[11px] text-slate-700">
                <span>{L('Moc magazynu [kW] (0 = bez limitu)', 'Battery power [kW] (0 = unlimited)')}</span>
                <input
                  type="number"
                  step={0.5}
                  min={0}
                  value={opts.storage.batteryPowerKw}
                  onChange={(e) => setStorage({ batteryPowerKw: Number(e.target.value) })}
                  className="w-16 h-6 rounded border border-slate-200 px-1 text-right tabular-nums"
                />
              </label>
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-700">
                <span>{L('Inne moce PV do porównania [kWp]', 'Other PV sizes to compare [kWp]')}</span>
                <span className="flex gap-1">
                  {[0, 1].map((i) => (
                    <input
                      key={i}
                      type="number"
                      step={1}
                      min={0}
                      value={opts.storage.pvSizes[i] || ''}
                      placeholder={L('auto', 'auto')}
                      onChange={(e) => setPvSize(i, e.target.value === '' ? 0 : Number(e.target.value))}
                      className="w-14 h-6 rounded border border-slate-200 px-1 text-right tabular-nums"
                    />
                  ))}
                </span>
              </div>
              <label className="flex items-center justify-between gap-2 text-[11px] text-slate-700">
                <span>{L('Kształt doby', 'Daily shape')}</span>
                <select
                  value={opts.storage.profile}
                  onChange={(e) => setStorage({ profile: e.target.value as LoadProfile })}
                  className="h-6 rounded border border-slate-200 px-1 text-[11px] max-w-[11rem]"
                >
                  <option value="evening">{L('wieczorny szczyt', 'evening peak')}</option>
                  <option value="home">{L('ktoś w domu cały dzień', 'someone home all day')}</option>
                  <option value="office">{L('dom pusty w dzień', 'empty during the day')}</option>
                  <option value="flat">{L('równomiernie', 'flat')}</option>
                </select>
              </label>
              <label className="flex items-center justify-between gap-2 text-[11px] text-slate-700">
                <span>{L('Sprawność magazynu [%]', 'Battery efficiency [%]')}</span>
                <input
                  type="number"
                  step={1}
                  value={opts.storage.efficiencyPct}
                  onChange={(e) => setStorage({ efficiencyPct: Number(e.target.value) })}
                  className="w-16 h-6 rounded border border-slate-200 px-1 text-right tabular-nums"
                />
              </label>
              <p className="text-[10px] text-slate-500 leading-snug">
                {L(
                  'Bez cen: raport pokazuje tylko energię. Przy włączonej pogodzie używa prawdziwego roku, inaczej idealnych dni.',
                  'No prices: only energy. Uses a real weather year when weather is on, otherwise ideal days.'
                )}
              </p>
            </div>
          )}
        </div>
      </details>
    </div>
  );
}
