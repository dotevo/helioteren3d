import { useDeferredValue, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Download, RotateCcw, Trash2, X } from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import { MONTH_SHORT_BY_LOCALE } from '../i18n/translations';
import type { Locale, SolarPanelArray, TerrainDataset } from '../types/solar';
import { localizeText, SLOT, type PanelModel } from '../utils/panelModel';
import { downloadPanelModel, instantiateModel } from '../utils/panelRegistry';
import { analyzeSolarPanelArray, computeArrayHorizon } from '../utils/solarMath';
import { BarChart, LineChart, type LineSeries } from './MiniCharts';

interface PanelModelDialogProps {
  model: PanelModel;
  locale: Locale;
  t: TranslationDict;
  onClose: () => void;
  /** Current per-array (or per-draft) parameter overrides. */
  params: Record<string, number> | undefined;
  tempOffsetC: number;
  onChangeParam: (name: string, value: number) => void;
  onChangeTempOffset: (value: number) => void;
  onResetParams: () => void;
  onDeleteModel?: () => void;
  onAdjustStart?: () => void;
  onAdjustEnd?: () => void;
  terrain: TerrainDataset | null;
  /** Placed array whose location drives the energy charts (null while editing a draft). */
  array: SolarPanelArray | null;
}

const C_CUR = '#0369a1';
const C_DEF = '#94a3b8';
const C_ACC = '#0e7490';

const range = (a: number, b: number, step: number): number[] => {
  const out: number[] = [];
  for (let v = a; v <= b + 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
};

function setNeutralEnv(env: Float64Array): void {
  env[SLOT.tilt] = 35;
  env[SLOT.azimuth] = 180;
  env[SLOT.sunAlt] = 30;
  env[SLOT.sunAz] = 180;
  env[SLOT.month] = 5;
  env[SLOT.elevation] = 800;
  env[SLOT.albedo] = 0.25;
  env[SLOT.dni] = 800;
  // Reference mounting for the model-only curves: open rack (Faiman 25 / 6.84), 1 m/s at the module.
  env[SLOT.wind] = 1;
  env[SLOT.u0] = 25;
  env[SLOT.u1] = 6.84;
}

function stepFor(min: number, max: number, step?: number): number {
  if (step && step > 0) return step;
  const raw = (max - min) / 100;
  const mag = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1e-9))));
  return Math.max(mag, 1e-6);
}

function fmtValue(v: number, step: number): string {
  const decimals = Math.min(4, Math.max(0, Math.ceil(-Math.log10(step) - 1e-9)));
  return v.toFixed(decimals);
}

export function PanelModelDialog({
  model,
  locale,
  t,
  onClose,
  params,
  tempOffsetC,
  onChangeParam,
  onChangeTempOffset,
  onResetParams,
  onDeleteModel,
  onAdjustStart,
  onAdjustEnd,
  terrain,
  array,
}: PanelModelDialogProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const paramEntries = Object.entries(model.params);
  const changed =
    Object.entries(params ?? {}).some(
      ([k, v]) => model.params[k] && Math.abs(v - model.params[k].value) > 1e-9
    ) || Math.abs(tempOffsetC) > 1e-9;

  // ---- Model-only curves (cheap: a few hundred formula evaluations) -------------------------
  const curves = useMemo(() => {
    const build = (ov: Record<string, number> | undefined) => {
      const inst = instantiateModel(model, ov);
      const env = inst.env;
      setNeutralEnv(env);
      const iam: Array<[number, number]> = range(0, 90, 2).map((a) => {
        env[SLOT.aoi] = a;
        return [a, inst.iam()];
      });
      const power: Array<[number, number]> = range(-30, 50, 2).map((ta) => {
        env[SLOT.poa] = 1000;
        env[SLOT.tAmb] = ta;
        env[SLOT.tCell] = inst.cellTemp();
        return [ta, inst.tempFactor() * inst.lowLight()];
      });
      const low: Array<[number, number]> = range(0, 1200, 20).map((g) => {
        env[SLOT.poa] = g;
        env[SLOT.tAmb] = 25;
        env[SLOT.tCell] = 25;
        return [g, inst.lowLight()];
      });
      return { iam, power, low };
    };
    return { cur: build(params), def: build(undefined) };
  }, [model, params]);

  const withDefault = (label: string, cur: Array<[number, number]>, def: Array<[number, number]>) => {
    const s: LineSeries[] = [];
    if (changed) s.push({ label: t.pvDlgVsDefault, color: C_DEF, dashed: true, points: def });
    s.push({ label, color: C_CUR, points: cur });
    return s;
  };

  // ---- Energy section (needs a placed array and terrain) ------------------------------------
  const deferredArray = useDeferredValue(array);
  const horizon = useMemo(
    () => (terrain && deferredArray ? computeArrayHorizon(terrain, deferredArray) : null),
    [terrain, deferredArray?.mercX, deferredArray?.mercY, deferredArray?.heightAboveGroundM]
  );
  const energy = useMemo(() => {
    if (!terrain || !deferredArray || !horizon) return null;
    const run = (a: SolarPanelArray) => analyzeSolarPanelArray(terrain, a, 172, 12, horizon);
    const cur = run(deferredArray);
    const base = run({ ...deferredArray, panelParams: undefined, tempOffsetC: 0 });
    const sweep: Array<[number, number]> = range(-20, 30, 10).map((o) => [
      o,
      run({ ...deferredArray, tempOffsetC: o }).annualKwh,
    ]);
    return { cur, base, sweep };
  }, [terrain, deferredArray, horizon]);

  const months = MONTH_SHORT_BY_LOCALE[locale];
  const moduleInfo = model.module
    ? [
        model.module.wp ? `${model.module.wp} Wp` : null,
        model.module.widthM && model.module.heightM
          ? `${model.module.widthM}×${model.module.heightM} m`
          : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : '';

  const node = (
    <div
      className="fixed inset-0 z-[100] flex items-stretch sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t.pvDlgTitle}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-5xl max-h-dvh sm:max-h-[92dvh] flex flex-col bg-slate-50 sm:rounded-2xl shadow-2xl overflow-hidden">
        <header className="flex items-start gap-3 px-4 py-3 bg-white border-b border-slate-200">
          <div className="min-w-0 flex-1">
            <div className="text-[10px] uppercase tracking-wide text-slate-500">{t.pvDlgTitle}</div>
            <h2 className="text-base font-semibold text-slate-900 break-words">{model.name}</h2>
            <div className="text-[11px] text-slate-600 break-words">
              {[moduleInfo, model.author, localizeText(model.description, locale)].filter(Boolean).join(' — ')}
            </div>
          </div>
          <button
            type="button"
            onClick={() => downloadPanelModel(model)}
            className="h-8 px-2 text-[11px] font-semibold rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 flex items-center gap-1"
            title={t.pvPanelExportBtn}
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t.pvPanelExportBtn}</span>
          </button>
          {onDeleteModel && (
            <button
              type="button"
              onClick={onDeleteModel}
              className="h-8 px-2 text-[11px] font-semibold rounded-md border border-rose-200 bg-white text-rose-700 hover:bg-rose-50 flex items-center gap-1"
              title={t.pvPanelDeleteBtn}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.pvPanelDeleteBtn}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={t.pvDlgClose}
            className="h-8 w-8 flex items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-3 sm:p-4 grid gap-3 lg:grid-cols-[18rem_1fr] items-start">
          {/* Parameters */}
          <section className="rounded-lg border border-slate-200 bg-white p-3 space-y-3 lg:sticky lg:top-0">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-900">{t.pvDlgParams}</h3>
              <button
                type="button"
                disabled={!changed}
                onClick={onResetParams}
                className="h-6 px-1.5 text-[10px] font-semibold rounded border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40 flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                {t.pvDlgReset}
              </button>
            </div>

            {paramEntries.length === 0 && (
              <p className="text-[11px] text-slate-500">{t.pvDlgNoParams}</p>
            )}
            {paramEntries.map(([name, def]) => {
              const step = stepFor(def.min, def.max, def.step);
              const raw = params && typeof params[name] === 'number' ? params[name] : def.value;
              const value = Math.min(def.max, Math.max(def.min, raw));
              const label = localizeText(def.label, locale, name);
              return (
                <label key={name} className="block space-y-0.5">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-600">{label}</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {fmtValue(value, step)} {def.unit ?? ''}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={def.min}
                    max={def.max}
                    step={step}
                    value={value}
                    disabled={def.min === def.max}
                    onPointerDown={onAdjustStart}
                    onPointerUp={onAdjustEnd}
                    onPointerCancel={onAdjustEnd}
                    onChange={(e) => onChangeParam(name, Number(e.target.value))}
                    className="solar-range w-full"
                  />
                </label>
              );
            })}

            <div className="pt-2 border-t border-slate-200 space-y-0.5">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-600">{t.pvDlgTempOffset}</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {tempOffsetC > 0 ? '+' : ''}
                  {tempOffsetC.toFixed(0)} °C
                </span>
              </div>
              <input
                type="range"
                min={-30}
                max={30}
                step={1}
                value={tempOffsetC}
                onPointerDown={onAdjustStart}
                onPointerUp={onAdjustEnd}
                onPointerCancel={onAdjustEnd}
                onChange={(e) => onChangeTempOffset(Number(e.target.value))}
                className="solar-range w-full"
              />
              <p className="text-[10px] leading-snug text-slate-500">{t.pvDlgTempNote}</p>
            </div>

            {Object.keys(model.formulas).length > 0 && (
              <details className="pt-2 border-t border-slate-200">
                <summary className="text-[11px] font-semibold text-slate-700 cursor-pointer">
                  {t.pvDlgFormulas}
                </summary>
                <dl className="mt-1 space-y-1">
                  {Object.entries(model.formulas).map(([stage, f]) => (
                    <div key={stage}>
                      <dt className="text-[10px] font-semibold text-slate-600">{stage}</dt>
                      <dd className="text-[10px] font-mono text-slate-800 break-all bg-slate-50 rounded p-1">
                        {f}
                      </dd>
                    </div>
                  ))}
                </dl>
              </details>
            )}
          </section>

          {/* Charts */}
          <div className="grid gap-3 md:grid-cols-2">
            <LineChart
              title={t.pvDlgIam}
              xLabel={t.pvDlgIamX}
              yLabel={t.pvDlgRelPower}
              yMin={0}
              yMax={1.05}
              series={withDefault(model.name, curves.cur.iam, curves.def.iam)}
            />
            <LineChart
              title={t.pvDlgTemp}
              xLabel={t.pvDlgTempX}
              yLabel={t.pvDlgRelPower}
              series={withDefault(model.name, curves.cur.power, curves.def.power)}
            />
            <LineChart
              title={t.pvDlgLowLight}
              xLabel={t.pvDlgLowLightX}
              yLabel={t.pvDlgRelPower}
              yMin={0.6}
              yMax={1.05}
              series={withDefault(model.name, curves.cur.low, curves.def.low)}
            />

            {energy && deferredArray ? (
              <>
                <BarChart
                  title={`${t.pvDlgMonthly} · ${deferredArray.name}`}
                  yLabel="kWh"
                  categories={months}
                  series={[
                    ...(changed
                      ? [{ label: t.pvDlgVsDefault, color: '#cbd5e1', values: energy.base.monthlyKwh }]
                      : []),
                    { label: model.name, color: C_ACC, values: energy.cur.monthlyKwh },
                  ]}
                />
                <LineChart
                  title={t.pvDlgTempSweep}
                  xLabel={t.pvDlgTempOffset + ' [°C]'}
                  yLabel="kWh"
                  markerX={Math.max(-20, Math.min(30, tempOffsetC))}
                  series={[{ label: model.name, color: C_ACC, points: energy.sweep }]}
                />
                <div className="md:col-span-2 rounded-lg border border-slate-200 bg-white p-3 grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                  <Stat
                    label={t.pvDlgAnnual}
                    value={`${Math.round(energy.cur.annualKwh)} kWh`}
                  />
                  <Stat
                    label={t.pvDlgVsDefault}
                    value={`${energy.cur.annualKwh >= energy.base.annualKwh ? '+' : ''}${(
                      ((energy.cur.annualKwh - energy.base.annualKwh) /
                        Math.max(1e-9, energy.base.annualKwh)) *
                      100
                    ).toFixed(1)}%`}
                  />
                  <Stat
                    label="kWh/kWp"
                    value={`${Math.round(energy.cur.specificYieldKwhPerKwp)}`}
                  />
                  <Stat
                    label={t.pvDlgAvgTempFactor}
                    value={energy.cur.avgTempFactor.toFixed(3)}
                  />
                </div>
              </>
            ) : (
              <p className="md:col-span-2 rounded-lg border border-dashed border-slate-300 bg-white p-3 text-[11px] text-slate-600">
                {array ? t.pvDlgNoArray : `${t.pvDlgNoArray} ${t.pvDlgDraftNote}`}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(node, document.body);
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10px] text-slate-500 leading-tight">{label}</div>
      <div className="text-sm font-mono font-semibold text-slate-900 tabular-nums">{value}</div>
    </div>
  );
}
