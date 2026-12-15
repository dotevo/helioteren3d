/**
 * Point analysis from real hourly weather: how much of the clear-sky direct sunshine the terrain allows
 * (ideal model) really arrived in a given year. Every hour keeps its own irradiance, so a sunny morning
 * and a cloudy afternoon stay what they were; nothing is averaged into a cloud factor.
 */
import { DAYS_IN_MONTH } from './solarMath';
import { getClearSkyDirectWm2, lookupHorizonAngleRad } from './solarMath';
import { dateKeyForDayOfYear, type PreparedWeather } from './weatherData';
import { skyVisibilityFactor } from './weatherPv';

const RAD2DEG = 180 / Math.PI;
/** WMO definition of a sunshine hour: direct normal irradiance above 120 W/m2. */
const SUNSHINE_DNI_WM2 = 120;

export interface PointWeatherAnalysis {
  year: number;
  /** kWh/m2 on the horizontal plane at the point, per month. */
  monthDirectReal: number[];
  monthDiffuseReal: number[];
  /** Ideal clear-sky direct light with the same terrain shading. */
  monthDirectIdeal: number[];
  /** Average sunshine hours per day, per month. */
  monthSunHoursReal: number[];
  monthSunHoursIdeal: number[];
  annualDirectReal: number;
  annualDiffuseReal: number;
  annualDirectIdeal: number;
  sunHoursRealYear: number;
  sunHoursIdealYear: number;
  /** Share of the ideal direct irradiation that did not arrive (clouds, haze), percent. */
  directLossPct: number;
  /** Terrain horizon factor for diffuse light (1 = open sky). */
  skyViewFactor: number;
  /** Selected day (local hours as stamped in the data). */
  day: {
    date: string;
    hours: number[];
    directReal: number[];
    diffuseReal: number[];
    directIdeal: number[];
    cloudPct: number[];
  } | null;
}

export function analyzePointWeather(
  horizonAnglesRad: Float32Array,
  pw: PreparedWeather,
  dayOfYear: number
): PointWeatherAnalysis {
  const w = pw.data;
  const svf = skyVisibilityFactor(horizonAnglesRad, 0, 0);
  const z = () => new Array<number>(12).fill(0);
  const dReal = z();
  const dDiff = z();
  const dIdeal = z();
  const sunReal = z();
  const sunIdeal = z();

  const hourlyReal = new Float32Array(pw.n);
  const hourlyDiff = new Float32Array(pw.n);
  const hourlyIdeal = new Float32Array(pw.n);

  for (let i = 0; i < pw.n; i++) {
    const alt = pw.sunAlt[i];
    if (!(alt > 0)) continue;
    const m = pw.month[i];
    const lit = alt > lookupHorizonAngleRad(horizonAnglesRad, pw.sunAz[i]) * RAD2DEG;
    const ghi = Number.isFinite(w.ghi[i]) ? w.ghi[i] : 0;
    const dhi = Math.min(ghi, Number.isFinite(w.dhi[i]) ? w.dhi[i] : 0);
    const dni = Number.isFinite(w.dni[i]) ? w.dni[i] : 0;
    const diffuse = dhi * svf;
    hourlyDiff[i] = diffuse;
    dDiff[m] += diffuse / 1000;
    if (lit) {
      const ideal = getClearSkyDirectWm2(alt).directHorizWm2;
      hourlyIdeal[i] = ideal;
      dIdeal[m] += ideal / 1000;
      sunIdeal[m] += 1;
      const real = Math.max(0, ghi - dhi);
      hourlyReal[i] = real;
      dReal[m] += real / 1000;
      if (dni > SUNSHINE_DNI_WM2) sunReal[m] += 1;
    }
  }

  const perDay = (a: number[]) => a.map((v, m) => v / DAYS_IN_MONTH[m]);
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const annualReal = sum(dReal);
  const annualIdeal = sum(dIdeal);

  let day: PointWeatherAnalysis['day'] = null;
  const d = pw.dateToDay.get(dateKeyForDayOfYear(w.year, dayOfYear));
  if (d !== undefined) {
    const hours: number[] = [];
    const directReal: number[] = [];
    const diffuseReal: number[] = [];
    const directIdeal: number[] = [];
    const cloudPct: number[] = [];
    for (let h = 0; h < pw.dayCount[d]; h++) {
      const i = pw.dayStart[d] + h;
      hours.push(pw.hourLocal[i]);
      directReal.push(hourlyReal[i]);
      diffuseReal.push(hourlyDiff[i]);
      directIdeal.push(hourlyIdeal[i]);
      cloudPct.push(Number.isFinite(w.cloud[i]) ? w.cloud[i] : 0);
    }
    day = { date: pw.dates[d], hours, directReal, diffuseReal, directIdeal, cloudPct };
  }

  return {
    year: w.year,
    monthDirectReal: dReal,
    monthDiffuseReal: dDiff,
    monthDirectIdeal: dIdeal,
    monthSunHoursReal: perDay(sunReal),
    monthSunHoursIdeal: perDay(sunIdeal),
    annualDirectReal: annualReal,
    annualDiffuseReal: sum(dDiff),
    annualDirectIdeal: annualIdeal,
    sunHoursRealYear: sum(sunReal),
    sunHoursIdealYear: sum(sunIdeal),
    directLossPct: annualIdeal > 0 ? (1 - annualReal / annualIdeal) * 100 : 0,
    skyViewFactor: svf,
    day,
  };
}
