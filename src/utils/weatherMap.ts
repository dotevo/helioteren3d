import { WEATHER_SLOTS } from './gpuSolarCompute';
import type { PreparedWeather } from './weatherData';

/**
 * Inputs of the real-weather irradiation map. Per month and clock hour: the mean sun direction and the
 * direct light on the horizontal plane that really arrived (summed over the days). Terrain shading depends
 * only on the sun direction, so shade x arrived light can be summed per (month, clock hour) without losing the
 * time-of-day pattern of the weather: sunny mornings and cloudy afternoons keep their own weights.
 */
export interface WeatherMapInput {
  /** Identifies the data the map was built from (bake cache key). */
  key: string;
  sunDirs: Float32Array[];
  weights: Float32Array[];
  /** Annual diffuse irradiation on open ground [kWh/m2]. */
  diffuseTotalKwh: number;
  /** Annual global irradiation on open ground [kWh/m2]. */
  openSkyGhiKwh: number;
}

export function buildWeatherMapInput(pw: PreparedWeather, key: string): WeatherMapInput {
  const w = pw.data;
  const sums = Array.from({ length: 12 }, () => new Float64Array(WEATHER_SLOTS * 4)); // E, N, U, count
  const weights = Array.from({ length: 12 }, () => new Float32Array(WEATHER_SLOTS));
  let diffuse = 0;
  let ghiTotal = 0;
  for (let i = 0; i < pw.n; i++) {
    const ghi = Number.isFinite(w.ghi[i]) ? w.ghi[i] : 0;
    const dhi = Math.min(ghi, Number.isFinite(w.dhi[i]) ? w.dhi[i] : 0);
    ghiTotal += ghi / 1000;
    if (!(pw.sunAlt[i] > 0)) continue;
    diffuse += dhi / 1000;
    const m = pw.month[i];
    const h = pw.hourLocal[i];
    const s = sums[m];
    s[h * 4] += pw.sunE[i];
    s[h * 4 + 1] += pw.sunN[i];
    s[h * 4 + 2] += pw.sunU[i];
    s[h * 4 + 3] += 1;
    weights[m][h] += (ghi - dhi) / 1000;
  }
  const sunDirs = sums.map((s, m) => {
    const out = new Float32Array(WEATHER_SLOTS * 3);
    for (let h = 0; h < WEATHER_SLOTS; h++) {
      const n = s[h * 4 + 3];
      if (n === 0) {
        weights[m][h] = 0;
        continue;
      }
      let e = s[h * 4] / n;
      let nn = s[h * 4 + 1] / n;
      let u = s[h * 4 + 2] / n;
      const len = Math.hypot(e, nn, u) || 1;
      e /= len;
      nn /= len;
      u /= len;
      out[h * 3] = e;
      out[h * 3 + 1] = nn;
      out[h * 3 + 2] = u;
    }
    return out;
  });
  return { key, sunDirs, weights, diffuseTotalKwh: diffuse, openSkyGhiKwh: ghiTotal };
}
