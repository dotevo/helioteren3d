// Tilt / azimuth optimisation of one PV array (maximises annual energy), like PVGIS "optimize slope/azimuth".
// Coarse-to-fine grid search; runs in small slices so the UI stays responsive.

import type { SolarPanelArray, TerrainDataset } from '../types/solar';
import { analyzeSolarPanelArray, computeArrayHorizon } from './solarMath';
import { analyzeSolarPanelArrayWeather } from './weatherPv';
import type { PreparedWeather } from './weatherData';

export interface OptimizeResult {
  tiltDeg: number;
  azimuthDeg: number;
  annualKwh: number;
  baseKwh: number;
  evaluations: number;
  usedWeather: boolean;
}

export async function optimizeArrayAngles(
  dataset: TerrainDataset,
  array: SolarPanelArray,
  weather: PreparedWeather | null,
  lockAzimuth: boolean,
  onProgress?: (fraction: number) => void,
  isCancelled?: () => boolean
): Promise<OptimizeResult | null> {
  const horizon = computeArrayHorizon(dataset, array);
  const cache = new Map<string, number>();
  let evals = 0;
  const evalAt = (tilt: number, az: number): number => {
    const t = Math.min(90, Math.max(0, Math.round(tilt * 10) / 10));
    const a = ((Math.round(az * 10) / 10) % 360 + 360) % 360;
    const key = `${t}|${lockAzimuth ? array.azimuthDeg : a}`;
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    const cand = { ...array, tiltDeg: t, azimuthDeg: lockAzimuth ? array.azimuthDeg : a };
    const res = weather
      ? analyzeSolarPanelArrayWeather(dataset, cand, weather, 180, 12, horizon)
      : analyzeSolarPanelArray(dataset, cand, 180, 12, horizon);
    evals++;
    cache.set(key, res.annualKwh);
    return res.annualKwh;
  };

  const tick = () => new Promise<void>((r) => setTimeout(r, 0));
  const baseKwh = evalAt(array.tiltDeg, array.azimuthDeg);
  let best = { tilt: array.tiltDeg, az: array.azimuthDeg, kwh: baseKwh };

  // [tilt step, tilt half-range, az step, az half-range] — last stage is fine-grained.
  const stages: Array<[number, number, number, number]> = [
    [15, 90, 30, 180],
    [5, 10, 10, 30],
    [2, 4, 4, 10],
    [1, 1, 1, 2],
  ];
  const estimated = 100;
  for (let s = 0; s < stages.length; s++) {
    const [ts, tr, as, ar] = stages[s];
    const tilts: number[] = [];
    const azs: number[] = [];
    const t0 = s === 0 ? 45 : best.tilt;
    for (let t = t0 - tr; t <= t0 + tr + 1e-6; t += ts) tilts.push(t);
    if (s === 0) {
      tilts.length = 0;
      for (let t = 0; t <= 90; t += ts) tilts.push(t);
    }
    if (lockAzimuth) azs.push(array.azimuthDeg);
    else if (s === 0) for (let a = 0; a < 360; a += as) azs.push(a);
    else for (let a = best.az - ar; a <= best.az + ar + 1e-6; a += as) azs.push(a);
    for (const t of tilts) {
      if (t < 0 || t > 90) continue;
      for (const a of azs) {
        const v = evalAt(t, a);
        if (v > best.kwh + 1e-9) best = { tilt: t, az: a, kwh: v };
      }
      if (isCancelled?.()) return null;
      onProgress?.(Math.min(0.99, evals / estimated));
      await tick();
    }
  }
  onProgress?.(1);
  return {
    tiltDeg: Math.min(90, Math.max(0, Math.round(best.tilt))),
    azimuthDeg: ((Math.round(best.az) % 360) + 360) % 360,
    annualKwh: best.kwh,
    baseKwh,
    evaluations: evals,
    usedWeather: !!weather,
  };
}
