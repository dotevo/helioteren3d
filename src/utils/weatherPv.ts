/**
 * PV yield simulation driven by a real weather year (hourly GHI / DNI / DHI, temperature, wind).
 *
 * Per hour:
 *   - transposition to the panel plane with the Hay-Davies model (beam + circumsolar + isotropic sky),
 *   - mountain shading: the beam and circumsolar part are removed while the sun is below the terrain
 *     horizon; the isotropic sky part is scaled by the sky-view factor of the tilted plane, integrated
 *     from the same horizon profile,
 *   - ground-reflected light on the front (and rear sky / ground / beam for bifacial panels),
 *   - the panel model (incidence-angle modifier, cell temperature from the mounting coefficients and
 *     wind, temperature factor, low-light efficiency, losses).
 *
 * Returns the same SolarPanelArrayAnalysis shape as the clear-sky analysis, so the rest of the UI works
 * unchanged; `weather` carries the extra hourly series.
 */

import type { SolarPanelArray, SolarPanelArrayAnalysis, TerrainDataset } from '../types/solar';
import { IDEAL_MODE_WIND_MS, resolveMounting, WIND_AT_MODULE_FACTOR } from './mounting';
import { SLOT } from './panelModel';
import { getPanelInstance } from './panelRegistry';
import {
  ambientTempClimatologyC,
  computeArrayHorizon,
  lookupHorizonAngleRad,
  resolveGroundAlbedo,
} from './solarMath';
import { dateKeyForDayOfYear, type PreparedWeather } from './weatherData';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const SUN_DNI_THRESHOLD = 120; // W/m2, WMO sunshine criterion

/**
 * Fraction (0..1) of the isotropic sky radiance a tilted plane still receives after the terrain horizon
 * blocks the elevations below it. Numerical integration over 72 azimuth sectors.
 */
export function skyVisibilityFactor(
  horizonAnglesRad: Float32Array,
  tiltRad: number,
  azimuthRad: number
): number {
  const sinB = Math.sin(tiltRad);
  const cosB = Math.cos(tiltRad);
  const total = (Math.PI * (1 + cosB)) / 2;
  if (total <= 1e-9) return 1;
  const sectors = 72;
  const dAz = (2 * Math.PI) / sectors;
  let blocked = 0;
  for (let k = 0; k < sectors; k++) {
    const az = (k + 0.5) * dAz;
    const h = lookupHorizonAngleRad(horizonAnglesRad, az * RAD2DEG);
    if (h <= 0) continue;
    const steps = Math.max(2, Math.ceil(h / (3 * DEG2RAD)));
    const de = h / steps;
    const cosAz = Math.cos(az - azimuthRad);
    for (let s = 0; s < steps; s++) {
      const e = (s + 0.5) * de;
      const cosTheta = sinB * Math.cos(e) * cosAz + cosB * Math.sin(e);
      if (cosTheta > 0) blocked += cosTheta * Math.cos(e) * de * dAz;
    }
  }
  return Math.max(0, Math.min(1, 1 - blocked / total));
}

export function analyzeSolarPanelArrayWeather(
  dataset: TerrainDataset,
  array: SolarPanelArray,
  pw: PreparedWeather,
  dayOfYear: number,
  activeHour: number,
  horizon?: { groundElevation: number; horizonAnglesRad: Float32Array }
): SolarPanelArrayAnalysis {
  const { groundElevation, horizonAnglesRad } = horizon ?? computeArrayHorizon(dataset, array);
  const w = pw.data;
  const n = pw.n;

  const albedoMode = array.groundAlbedoMode ?? 'auto';
  const panel = getPanelInstance(array.panelType, array.panelParams);
  const env = panel.env;
  const bif = panel.bifaciality;
  const mount = resolveMounting(array);
  const tempOffset = Number.isFinite(array.tempOffsetC) ? (array.tempOffsetC as number) : 0;

  const tiltRad = array.tiltDeg * DEG2RAD;
  const azRad = array.azimuthDeg * DEG2RAD;
  const nE = Math.sin(tiltRad) * Math.sin(azRad);
  const nN = Math.sin(tiltRad) * Math.cos(azRad);
  const nU = Math.cos(tiltRad);
  const cosTilt = nU;
  const heightFactor = Math.min(
    1,
    0.42 + 0.58 * (1 - Math.exp(-Math.max(0.3, array.heightAboveGroundM) / 2.2))
  );
  const rearClearance = Math.min(1, heightFactor + 0.35 * Math.sin(tiltRad));
  const skyFactor = skyVisibilityFactor(horizonAnglesRad, tiltRad, azRad);

  env[SLOT.tilt] = array.tiltDeg;
  env[SLOT.azimuth] = array.azimuthDeg;
  env[SLOT.elevation] = groundElevation;
  env[SLOT.u0] = mount.u0;
  env[SLOT.u1] = mount.u1;
  // diffuse and ground-reflected light arrive from all directions: use the IAM at ~60 degrees
  env[SLOT.aoi] = 60;
  env[SLOT.sunAlt] = 30;
  env[SLOT.sunAz] = 180;
  env[SLOT.month] = 5;
  env[SLOT.albedo] = 0.25;
  env[SLOT.dni] = 800;
  const iamDiffuse = panel.iam();

  const hourlyKw = new Float32Array(n);
  const hourlyPoa = new Float32Array(n);
  const hourlyTcell = new Float32Array(n);
  const hourlyLit = new Uint8Array(n);
  const dailyKwh = new Float32Array(pw.dates.length);
  const monthlyKwh = new Array<number>(12).fill(0);
  const annualHourlyKwh = new Array<number>(24).fill(0);
  let annualKwh = 0;
  let annualRearKwh = 0;
  let tfW = 0;
  let tfWeight = 0;
  let tcellW = 0;
  let poaSumWh = 0;
  let ghiSumWh = 0;
  let maxTcell = -Infinity;
  // Temperature of the source grid cell refers to its own mean elevation: correct to the site (6.5 K/km).
  const lapseCorrectionC =
    w.elevation !== null && Number.isFinite(w.elevation) && Number.isFinite(groundElevation)
      ? Math.max(-12, Math.min(12, ((w.elevation - groundElevation) * 6.5) / 1000))
      : 0;
  let tAmbSum = 0;
  let tAmbN = 0;
  let cloudSum = 0;
  let cloudN = 0;

  for (let i = 0; i < n; i++) {
    const ghi = Number.isFinite(w.ghi[i]) ? w.ghi[i] : 0;
    const dni = Number.isFinite(w.dni[i]) ? Math.max(0, w.dni[i]) : 0;
    const dhi = Number.isFinite(w.dhi[i]) ? Math.max(0, w.dhi[i]) : 0;
    const hr = pw.hourLocal[i];
    // an entry stamped h:00 is the mean of the hour that ENDED at h:00
    const monthIdx = hr === 0 && i > 0 ? pw.month[i - 1] : pw.month[i];
    const dayIdx = hr === 0 && pw.dayIndex[i] > 0 ? pw.dayIndex[i] - 1 : pw.dayIndex[i];
    const bin = (hr + 23) % 24;

    const tRaw = w.tAmb[i];
    const tAmbBase = Number.isFinite(tRaw)
      ? tRaw
      : ambientTempClimatologyC(array.lat, groundElevation, 1 + Math.floor(i / 24), bin + 0.5);
    const tAmb = tAmbBase + tempOffset + lapseCorrectionC;
    tAmbSum += tAmb;
    tAmbN++;
    if (Number.isFinite(w.cloud[i])) {
      cloudSum += w.cloud[i];
      cloudN++;
    }
    ghiSumWh += ghi;

    const alt = pw.sunAlt[i];
    if (alt <= 0.2 || ghi + dni + dhi <= 0) {
      hourlyTcell[i] = tAmb;
      continue;
    }

    const horizonDeg = lookupHorizonAngleRad(horizonAnglesRad, pw.sunAz[i]) * RAD2DEG;
    const blocked = alt <= horizonDeg;
    if (!blocked && dni >= SUN_DNI_THRESHOLD) hourlyLit[i] = 1;

    const sE = pw.sunE[i];
    const sN = pw.sunN[i];
    const sU = pw.sunU[i];
    const cosFront = nE * sE + nN * sN + nU * sU;
    const albedo = resolveGroundAlbedo(albedoMode, monthIdx);

    // --- Hay-Davies transposition --------------------------------------------------------------
    const ai = dni > 0 ? Math.min(1, dni / pw.i0n[i]) : 0;
    const beam = !blocked && cosFront > 0 ? dni * cosFront : 0;
    const rb = cosFront > 0 && sU > 0.05 ? Math.min(cosFront / sU, 8) : 0;
    const circumsolar = !blocked ? dhi * ai * rb : 0;
    const iso = dhi * (1 - ai) * ((1 + cosTilt) / 2) * skyFactor;
    const ground = ghi * albedo * ((1 - cosTilt) / 2);

    env[SLOT.aoi] = cosFront > 0 ? Math.acos(Math.min(1, cosFront)) * RAD2DEG : 90;
    env[SLOT.sunAlt] = alt;
    env[SLOT.sunAz] = pw.sunAz[i];
    env[SLOT.month] = monthIdx;
    env[SLOT.albedo] = albedo;
    env[SLOT.dni] = dni;
    const iamBeam = cosFront > 0 ? panel.iam() : 0;
    const front = (beam + circumsolar) * iamBeam + (iso + ground) * iamDiffuse;

    let rearEff = 0;
    if (bif > 0) {
      const cosRear = -cosFront;
      const rearBeam = !blocked && cosRear > 0 ? dni * cosRear : 0;
      const rearSky = dhi * ((1 - cosTilt) / 2) * 0.5; // the structure shades part of the rear sky view
      const rearGround = ghi * albedo * ((1 + cosTilt) / 2) * rearClearance * 0.72;
      rearEff = (rearBeam + rearSky + rearGround) * bif;
    }

    const poa = front + rearEff;
    if (poa <= 0) {
      hourlyTcell[i] = tAmb;
      continue;
    }

    const windRaw = w.wind[i];
    env[SLOT.wind] = Number.isFinite(windRaw) ? windRaw * WIND_AT_MODULE_FACTOR : IDEAL_MODE_WIND_MS;
    env[SLOT.poa] = poa;
    env[SLOT.tAmb] = tAmb;
    const tCell = panel.cellTemp();
    env[SLOT.tCell] = tCell;
    const tf = panel.tempFactor();
    const base = (array.powerKwp * tf * panel.lowLight() * panel.losses()) / 1000;
    const kw = base * poa;

    hourlyKw[i] = kw;
    hourlyPoa[i] = poa;
    hourlyTcell[i] = tCell;
    monthlyKwh[monthIdx] += kw;
    annualHourlyKwh[bin] += kw;
    annualKwh += kw;
    annualRearKwh += base * rearEff;
    dailyKwh[dayIdx] += kw;
    tfW += tf * kw;
    tfWeight += kw;
    tcellW += tCell * poa;
    poaSumWh += poa;
    if (tCell > maxTcell) maxTcell = tCell;
  }

  // --- "today" = the selected calendar day of the weather year -----------------------------------
  const todayHourlyKwh = new Array<number>(24).fill(0);
  let todayKwh = 0;
  let todayDirectHours = 0;
  const dayKey = dateKeyForDayOfYear(w.year, dayOfYear);
  const day = pw.dateToDay.get(dayKey);
  let currentKw = 0;
  let currentPoaWm2 = 0;
  let currentBlocked = false;
  if (day !== undefined) {
    const start = pw.dayStart[day];
    const count = pw.dayCount[day];
    for (let k = 0; k < count; k++) {
      const i = start + k;
      const hr = pw.hourLocal[i];
      if (hr === 0 && k === 0) continue; // belongs to the previous day's last hour
      const bin = (hr + 23) % 24;
      todayHourlyKwh[bin] += hourlyKw[i];
      todayKwh += hourlyKw[i];
      if (hourlyLit[i]) todayDirectHours += 1;
    }
    // the first entry of the NEXT day (stamped 00:00) is this day's last hour
    const nextI = start + count;
    if (nextI < n && pw.hourLocal[nextI] === 0) {
      todayHourlyKwh[23] += hourlyKw[nextI];
      todayKwh += hourlyKw[nextI];
      if (hourlyLit[nextI]) todayDirectHours += 1;
    }
    // instantaneous values: entries are hour means centred half an hour before their stamp
    const kf = activeHour + 0.5;
    const k0 = Math.floor(kf);
    const f = kf - k0;
    const i0 = Math.min(n - 1, Math.max(0, start + k0));
    const i1 = Math.min(n - 1, Math.max(0, start + k0 + 1));
    currentKw = hourlyKw[i0] * (1 - f) + hourlyKw[i1] * f;
    currentPoaWm2 = hourlyPoa[i0] * (1 - f) + hourlyPoa[i1] * f;
    const near = f < 0.5 ? i0 : i1;
    const a = pw.sunAlt[near];
    currentBlocked = a > 0.2 && a <= lookupHorizonAngleRad(horizonAnglesRad, pw.sunAz[near]) * RAD2DEG;
  }

  return {
    array,
    groundElevation,
    monthlyKwh,
    todayHourlyKwh,
    annualHourlyKwh,
    annualKwh,
    annualRearKwh,
    specificYieldKwhPerKwp: array.powerKwp > 0 ? annualKwh / array.powerKwp : 0,
    avgTempFactor: tfWeight > 0 ? tfW / tfWeight : 1,
    dataSource: 'weather',
    todayKwh,
    todayDirectHours,
    currentKw,
    currentPoaWm2,
    currentBlockedByMountain: currentBlocked,
    weather: {
      year: w.year,
      annualGhiKwhM2: ghiSumWh / 1000,
      annualPoaKwhM2: poaSumWh / 1000,
      avgCellTempC: poaSumWh > 0 ? tcellW / poaSumWh : NaN,
      maxCellTempC: Number.isFinite(maxTcell) ? maxTcell : NaN,
      avgAmbientC: tAmbN ? tAmbSum / tAmbN : NaN,
      avgCloudPct: cloudN ? cloudSum / cloudN : NaN,
      hourlyKw,
      hourlyPoaWm2: hourlyPoa,
      hourlyCellTempC: hourlyTcell,
      dailyKwh,
      mounting: mount,
    },
  };
}
