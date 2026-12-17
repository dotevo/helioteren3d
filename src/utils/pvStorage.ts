// Hour-of-day production vs. consumption and what it means for a home battery.
// No prices: only energy. Consumption is a scenario (kWh/day with a chosen daily shape), not a forecast.

import type { SolarPanelArray, SolarPanelArrayAnalysis, TerrainDataset } from '../types/solar';
import { analyzeSolarPanelArray, DAYS_IN_MONTH } from './solarMath';

import type { PreparedWeather } from './weatherData';

export type LoadProfile = 'flat' | 'evening' | 'home' | 'office';

export interface StorageOptions {
  enabled: boolean;
  dailyKwh: number[]; // up to 3 consumption scenarios [kWh/day]
  profile: LoadProfile;
  efficiencyPct: number; // battery round-trip efficiency
  /** The battery the user is considering (highlighted in the report). */
  myBatteryKwh: number;
  /** Battery capacities to compare side by side (the user's own is always added). */
  batteryVariants: number[];
  /** Max charge/discharge power [kW]; 0 = unlimited. */
  batteryPowerKw: number;
  /** Alternative PV system sizes [kWp]; empty = automatic (x1.5, x2 of the configured size). */
  pvSizes: number[];
}

export const DEFAULT_STORAGE: StorageOptions = {
  enabled: true,
  dailyKwh: [5, 10, 15],
  profile: 'evening',
  efficiencyPct: 90,
  myBatteryKwh: 10,
  batteryVariants: [0, 5, 10, 15],
  batteryPowerKw: 5,
  pvSizes: [],
};

export function sanitizeStorage(o: Partial<StorageOptions>): StorageOptions {
  const num = (v: unknown, d: number, lo: number, hi: number) => {
    const x = Number(v);
    return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d;
  };
  const list = Array.isArray(o.dailyKwh) ? o.dailyKwh.slice(0, 3).map((v) => num(v, 10, 0.5, 200)) : DEFAULT_STORAGE.dailyKwh;
  const variants = Array.isArray(o.batteryVariants)
    ? [...new Set(o.batteryVariants.slice(0, 4).map((v) => Math.round(num(v, 0, 0, 100) * 10) / 10))].sort((x, y) => x - y)
    : DEFAULT_STORAGE.batteryVariants;
  const sizes = Array.isArray(o.pvSizes)
    ? o.pvSizes.slice(0, 2).map((v) => num(v, 0, 0, 1000)).filter((v) => v >= 0.5)
    : [];
  return {
    enabled: o.enabled !== false,
    dailyKwh: list.length ? list : DEFAULT_STORAGE.dailyKwh,
    profile: (['flat', 'evening', 'home', 'office'] as const).includes(o.profile as LoadProfile) ? (o.profile as LoadProfile) : 'evening',
    efficiencyPct: num(o.efficiencyPct, 90, 50, 100),
    myBatteryKwh: num(o.myBatteryKwh, 10, 0, 100),
    batteryVariants: variants.length ? variants : DEFAULT_STORAGE.batteryVariants,
    batteryPowerKw: num(o.batteryPowerKw, 5, 0, 100),
    pvSizes: sizes,
  };
}

// Normalised 24 h consumption shapes (hour of day 0..23, sums to 1).
const RAW: Record<LoadProfile, number[]> = {
  flat: Array(24).fill(1),
  // low at night, small morning bump, big evening peak
  evening: [0.5, 0.4, 0.4, 0.4, 0.5, 0.8, 1.4, 1.6, 1.0, 0.8, 0.7, 0.7, 0.9, 0.8, 0.7, 0.8, 1.2, 2.0, 2.8, 3.0, 2.6, 2.0, 1.2, 0.7],
  // somebody at home all day
  home: [0.5, 0.4, 0.4, 0.4, 0.5, 0.7, 1.2, 1.6, 1.5, 1.3, 1.2, 1.3, 1.6, 1.4, 1.2, 1.2, 1.4, 1.9, 2.3, 2.4, 2.0, 1.5, 1.0, 0.7],
  // everybody away 8-16
  office: [0.5, 0.4, 0.4, 0.4, 0.5, 0.8, 1.8, 2.0, 0.8, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.6, 1.0, 2.2, 3.0, 3.2, 2.8, 2.0, 1.2, 0.7],
};
export function loadShape(p: LoadProfile): number[] {
  const r = RAW[p];
  const s = r.reduce((a, b) => a + b, 0);
  return r.map((v) => v / s);
}

export interface ProductionDays {
  source: 'weather' | 'ideal';
  /** one entry per calendar day: month index 0..11 and 24 hourly kWh values (sum over all arrays). */
  days: Array<{ month: number; p: Float64Array }>;
}

/** Hourly production per day, summed over all arrays. Weather: the real simulated year. Ideal: clear mid-month days. */
export function buildProductionDays(
  list: SolarPanelArrayAnalysis[],
  arrays: SolarPanelArray[],
  dataset: TerrainDataset | null,
  prepared: PreparedWeather | null
): ProductionDays | null {
  if (list.length === 0) return null;
  const weatherAll = !!prepared && list.every((a) => a.weather?.hourlyKw);
  if (weatherAll && prepared) {
    const nd = prepared.dates.length;
    const days = Array.from({ length: nd }, (_, d) => ({ month: 0, p: new Float64Array(24) }));
    for (let i = 0; i < prepared.n; i++) {
      const hr = prepared.hourLocal[i];
      let d = prepared.dayIndex[i];
      const bin = (hr + 23) % 24;
      if (hr === 0) d -= 1;
      if (d < 0 || d >= nd) continue;
      let kw = 0;
      for (const a of list) kw += a.weather!.hourlyKw[i] ?? 0;
      days[d].p[bin] += kw;
      days[d].month = Math.min(11, Math.max(0, Number(prepared.dates[d].slice(5, 7)) - 1));
    }
    return { source: 'weather', days };
  }
  if (!dataset) return null;
  const days: ProductionDays['days'] = [];
  let doy = 0;
  for (let m = 0; m < 12; m++) {
    const mid = doy + Math.round(DAYS_IN_MONTH[m] / 2);
    const p = new Float64Array(24);
    for (const arr of arrays) {
      const a = analyzeSolarPanelArray(dataset, arr, Math.min(365, mid), 12);
      for (let h = 0; h < 24; h++) p[h] += a.todayHourlyKwh[h] ?? 0;
    }
    for (let k = 0; k < DAYS_IN_MONTH[m]; k++) days.push({ month: m, p });
    doy += DAYS_IN_MONTH[m];
  }
  return { source: 'ideal', days };
}

export interface SimResult {
  selfSufficiency: number; // share of consumption covered by own production (0..1)
  selfConsumption: number; // share of production used on site (0..1)
  gridImportKwh: number;
  exportKwh: number;
  productionKwh: number;
  /** monthly kWh: consumption [direct, from battery, from grid]; export to grid */
  monthly: { direct: number[]; battery: number[]; grid: number[]; export: number[] };
}

export function simulate(
  prod: ProductionDays,
  dailyKwh: number,
  shape: number[],
  capKwh: number,
  effPct: number,
  scale = 1,
  powerKw = 0
): SimResult {
  const eta = Math.sqrt(effPct / 100);
  const pmax = powerKw > 0 ? powerKw : Infinity;
  let soc = 0;
  let totalLoad = 0, totalProd = 0, direct = 0, fromBat = 0, charged = 0, exportKwh = 0, grid = 0;
  const monthly = { direct: Array(12).fill(0), battery: Array(12).fill(0), grid: Array(12).fill(0), export: Array(12).fill(0) };
  for (const day of prod.days) {
    for (let h = 0; h < 24; h++) {
      const l = dailyKwh * shape[h];
      const p = day.p[h] * scale;
      totalLoad += l;
      totalProd += p;
      const d = Math.min(p, l);
      direct += d;
      monthly.direct[day.month] += d;
      const surplus = p - d;
      const deficit = l - d;
      if (surplus > 0) {
        const put = capKwh > 0 ? Math.min(surplus * eta, capKwh - soc, pmax * eta) : 0;
        soc += put;
        charged += put / eta;
        exportKwh += surplus - put / eta;
        monthly.export[day.month] += surplus - put / eta;
      }
      if (deficit > 0) {
        const give = Math.min(deficit, soc * eta, pmax);
        soc -= give / eta;
        fromBat += give;
        monthly.battery[day.month] += give;
        grid += deficit - give;
        monthly.grid[day.month] += deficit - give;
      }
    }
  }
  return {
    selfSufficiency: totalLoad > 0 ? (direct + fromBat) / totalLoad : 0,
    selfConsumption: totalProd > 0 ? (direct + charged) / totalProd : 0,
    gridImportKwh: grid,
    exportKwh,
    productionKwh: totalProd,
    monthly,
  };
}

export interface OrientationVariant {
  key: 'mine' | 'best';
  arrays: Array<{ name: string; kwp: number; tiltDeg: number; azimuthDeg: number; annualKwh: number }>;
  annualKwh: number;
  monthlyKwh: number[];
  days: ProductionDays;
}

export interface VariantCell {
  sizeKwp: number;
  annualKwh: number;
  /** production minus consumption per month [kWh]: >0 surplus month, <0 shortage month */
  monthlyBalance: number[];
  surplusKwh: number; // sum of positive months
  deficitKwh: number; // sum of negative months (positive number)
  surplusMonths: number[];
  deficitMonths: number[];
  /** simulation per battery in DecisionReport.batteries */
  byBattery: SimResult[];
}

export interface DecisionScenario {
  dailyKwh: number;
  load: number[]; // kWh per hour
  monthlyLoad: number[];
  /** [orientationIdx][sizeIdx] */
  cells: VariantCell[][];
  /** self-sufficiency vs capacity 0..20 for each size (user's angle) */
  curves: Array<Array<{ cap: number; self: number }>>;
  /** typical days at the configured size, user's angle */
  summer: { surplus: number; deficit: number };
  winter: { surplus: number; deficit: number };
}

export interface DecisionReport {
  source: 'weather' | 'ideal';
  opts: StorageOptions;
  baseKwp: number;
  sizes: number[];
  batteries: number[];
  orients: Array<Omit<OrientationVariant, 'days'>>;
  heat: number[][];
  meanDay: number[][];
  scenarios: DecisionScenario[];
}

const CAPS = Array.from({ length: 21 }, (_, i) => i);

const monthsWith = (v: number[], pos: boolean) => v.map((x, m) => (pos ? x > 0 : x < 0) ? m : -1).filter((m) => m >= 0);

export function computeDecision(
  variants: OrientationVariant[],
  baseKwp: number,
  opts: StorageOptions
): DecisionReport {
  const mine = variants[0];
  const shape = loadShape(opts.profile);
  const sizes = [baseKwp];
  const auto = [Math.max(baseKwp + 1, Math.round(baseKwp * 1.5)), Math.max(baseKwp + 2, Math.round(baseKwp * 2))];
  for (const sz of opts.pvSizes.length ? opts.pvSizes : auto) if (!sizes.some((x) => Math.abs(x - sz) < 0.05)) sizes.push(sz);
  const batteries = [...new Set([...opts.batteryVariants, opts.myBatteryKwh])].sort((a, b) => a - b);

  const meanDay: number[][] = Array.from({ length: 12 }, () => Array(24).fill(0));
  const cnt = Array(12).fill(0);
  for (const d of mine.days.days) {
    cnt[d.month]++;
    for (let h = 0; h < 24; h++) meanDay[d.month][h] += d.p[h];
  }
  for (let m = 0; m < 12; m++) if (cnt[m]) for (let h = 0; h < 24; h++) meanDay[m][h] /= cnt[m];

  const dayBalance = (m: number, c: number) => {
    let surplus = 0, deficit = 0;
    for (let h = 0; h < 24; h++) {
      const l = c * shape[h];
      const p = meanDay[m][h];
      if (p > l) surplus += p - l;
      else deficit += l - p;
    }
    return { surplus, deficit };
  };

  const monthDays = DAYS_IN_MONTH;
  const scenarios: DecisionScenario[] = opts.dailyKwh.map((c) => {
    const monthlyLoad = monthDays.map((d) => d * c);
    const cells = variants.map((v) =>
      sizes.map((size) => {
        const f = size / Math.max(baseKwp, 1e-9);
        const monthlyKwh = v.monthlyKwh.map((x) => x * f);
        const bal = monthlyKwh.map((x, m) => x - monthlyLoad[m]);
        return {
          sizeKwp: size,
          annualKwh: v.annualKwh * f,
          monthlyBalance: bal,
          surplusKwh: bal.filter((x) => x > 0).reduce((a, b) => a + b, 0),
          deficitKwh: -bal.filter((x) => x < 0).reduce((a, b) => a + b, 0),
          surplusMonths: monthsWith(bal, true),
          deficitMonths: monthsWith(bal, false),
          byBattery: batteries.map((cap) => simulate(v.days, c, shape, cap, opts.efficiencyPct, f, opts.batteryPowerKw)),
        } as VariantCell;
      })
    );
    const curves = sizes.map((size) =>
      CAPS.map((cap) => ({
        cap,
        self: simulate(mine.days, c, shape, cap, opts.efficiencyPct, size / Math.max(baseKwp, 1e-9), opts.batteryPowerKw).selfSufficiency,
      }))
    );
    return { dailyKwh: c, load: shape.map((x) => x * c), monthlyLoad, cells, curves, summer: dayBalance(5, c), winter: dayBalance(11, c) };
  });
  return {
    source: mine.days.source,
    opts,
    baseKwp,
    sizes,
    batteries,
    orients: variants.map(({ days: _d, ...rest }) => rest),
    heat: meanDay,
    meanDay,
    scenarios,
  };
}

/** Mean production per hour-of-day for each month (kWh in that hour on an average day). */
export function meanDayOf(prod: ProductionDays): number[][] {
  const mean: number[][] = Array.from({ length: 12 }, () => Array(24).fill(0));
  const cnt = Array(12).fill(0);
  for (const d of prod.days) {
    cnt[d.month]++;
    for (let h = 0; h < 24; h++) mean[d.month][h] += d.p[h];
  }
  for (let m = 0; m < 12; m++) if (cnt[m]) for (let h = 0; h < 24; h++) mean[m][h] /= cnt[m];
  return mean;
}
