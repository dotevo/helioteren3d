import { MONTH_GENITIVE_BY_LOCALE } from '../i18n/translations';
import type {
  DailyProfileStep,
  GroundAlbedoMode,
  Locale,
  MonthlySummary,
  SelectedPointAnalysis,
  SolarPanelArray,
  SolarPanelArrayAnalysis,
  SolarPanelType,
  SolarPosition,
  TerrainDataset,
  YearMatrixCell,
} from '../types/solar';
import { mercatorToLatLon } from './geo';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export const PANEL_TYPE_SPECS: Record<
  SolarPanelType,
  { bifaciality: number; systemPR: number }
> = {
  monofacial: { bifaciality: 0, systemPR: 0.85 },
  bifacial: { bifaciality: 0.75, systemPR: 0.86 },
  bifacial_hjt: { bifaciality: 0.88, systemPR: 0.88 },
};

export function resolveGroundAlbedo(mode: GroundAlbedoMode, monthIndex: number): number {
  switch (mode) {
    case 'grass':
      return 0.2;
    case 'gravel':
      return 0.35;
    case 'snow':
      return 0.75;
    case 'auto':
    default:
      // Seasonal snow cover in winter months (Dec-Feb), transition in Mar/Nov
      if (monthIndex === 11 || monthIndex === 0 || monthIndex === 1) return 0.65;
      if (monthIndex === 2 || monthIndex === 10) return 0.38;
      return 0.22;
  }
}

export function dayOfYearToMonthDay(dayOfYear: number): { month: number; day: number } {
  let rem = Math.max(1, Math.min(365, Math.round(dayOfYear)));
  for (let m = 0; m < 12; m++) {
    if (rem <= DAYS_IN_MONTH[m]) {
      return { month: m, day: rem };
    }
    rem -= DAYS_IN_MONTH[m];
  }
  return { month: 11, day: 31 };
}

export function monthDayToDayOfYear(monthZeroBased: number, dayOneBased: number): number {
  let doy = dayOneBased;
  for (let m = 0; m < monthZeroBased; m++) {
    doy += DAYS_IN_MONTH[m];
  }
  return Math.max(1, Math.min(365, doy));
}

export function formatDayOfYear(dayOfYear: number, locale: Locale): string {
  const { month, day } = dayOfYearToMonthDay(dayOfYear);
  const monthName = MONTH_GENITIVE_BY_LOCALE[locale][month];
  if (locale === 'en') {
    return `${monthName} ${day}`;
  }
  return `${day} ${monthName}`;
}

export function formatHourToHHMM(hourFloat: number): string {
  const clamped = Math.max(0, Math.min(23.99, hourFloat));
  const h = Math.floor(clamped);
  const m = Math.round((clamped - h) * 60);
  const finalH = m === 60 ? h + 1 : h;
  const finalM = m === 60 ? 0 : m;
  return `${String(finalH).padStart(2, '0')}:${String(finalM).padStart(2, '0')}`;
}

/**
 * NOAA / Spencer astronomical solar position.
 * Uses local standard time meridian = round(lon / 15) * 15 so solar noon stays ~12:00 everywhere.
 */
export function getSolarPosition(
  latDeg: number,
  lonDeg: number,
  dayOfYear: number,
  localHour: number
): SolarPosition {
  const gamma = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (localHour - 12) / 24);

  const eqTimeMin =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));

  const declRad =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);

  const stdMeridianDeg = Math.round(lonDeg / 15) * 15;
  const timeOffsetMin = eqTimeMin + 4 * (lonDeg - stdMeridianDeg);
  const trueSolarTimeMin = localHour * 60 + timeOffsetMin;
  const hourAngleDeg = trueSolarTimeMin / 4 - 180;
  const haRad = hourAngleDeg * DEG2RAD;
  const latRad = latDeg * DEG2RAD;

  const sinAlt = Math.max(
    -1,
    Math.min(
      1,
      Math.sin(latRad) * Math.sin(declRad) +
        Math.cos(latRad) * Math.cos(declRad) * Math.cos(haRad)
    )
  );
  const altRad = Math.asin(sinAlt);
  const cosAlt = Math.cos(altRad);

  // Azimuth clockwise from North (0 = N, 90 = E, 180 = S, 270 = W)
  let azRad = 0;
  if (cosAlt > 1e-5) {
    const sinAz = (-Math.cos(declRad) * Math.sin(haRad)) / cosAlt;
    const cosAz =
      (Math.sin(declRad) - Math.sin(latRad) * sinAlt) / (Math.cos(latRad) * cosAlt);
    azRad = Math.atan2(sinAz, cosAz);
    if (azRad < 0) azRad += 2 * Math.PI;
  }

  const east = Math.sin(azRad) * cosAlt;
  const north = Math.cos(azRad) * cosAlt;
  const up = sinAlt;

  return {
    altitudeDeg: altRad * RAD2DEG,
    azimuthDeg: azRad * RAD2DEG,
    declinationDeg: declRad * RAD2DEG,
    eqTimeMin,
    sunDirENU: [east, north, up],
  };
}

/**
 * Kasten-Young air mass & Meinel clear-sky direct irradiance (W/m^2).
 */
export function getClearSkyDirectWm2(altitudeDeg: number): {
  dni: number;
  directHorizWm2: number;
  luxApprox: number;
} {
  if (altitudeDeg <= 0.2) {
    return { dni: 0, directHorizWm2: 0, luxApprox: 0 };
  }
  const altRad = altitudeDeg * DEG2RAD;
  const airMass =
    1 / (Math.sin(altRad) + 0.50572 * Math.pow(altitudeDeg + 6.07995, -1.6364));
  const dni = 1367 * Math.pow(0.7, Math.pow(airMass, 0.678));
  const directHorizWm2 = Math.max(0, dni * Math.sin(altRad));
  const luxApprox = Math.round(directHorizWm2 * 105);
  return { dni, directHorizWm2, luxApprox };
}

export function getSunriseSunsetApprox(
  latDeg: number,
  lonDeg: number,
  dayOfYear: number
): { sunriseHour: number; sunsetHour: number; dayLengthHours: number } {
  let sunrise = 6;
  let sunset = 18;
  let foundRise = false;
  for (let h = 0; h <= 24; h += 0.1) {
    const pos = getSolarPosition(latDeg, lonDeg, dayOfYear, h);
    if (!foundRise && pos.altitudeDeg > 0) {
      sunrise = h;
      foundRise = true;
    } else if (foundRise && pos.altitudeDeg <= 0) {
      sunset = h;
      break;
    }
  }
  return {
    sunriseHour: sunrise,
    sunsetHour: sunset,
    dayLengthHours: Math.max(0, sunset - sunrise),
  };
}

export function sampleTerrainElevation(
  dataset: TerrainDataset,
  mercX: number,
  mercY: number
): number {
  const { boundsMerc, gridWidth, gridHeight, heights } = dataset;
  const u = (mercX - boundsMerc.minX) / (boundsMerc.maxX - boundsMerc.minX);
  const vFromTop = (boundsMerc.maxY - mercY) / (boundsMerc.maxY - boundsMerc.minY);

  const clampedU = Math.max(0, Math.min(1, u));
  const clampedV = Math.max(0, Math.min(1, vFromTop));

  const fx = clampedU * (gridWidth - 1);
  const fy = clampedV * (gridHeight - 1);

  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(gridWidth - 1, x0 + 1);
  const y1 = Math.min(gridHeight - 1, y0 + 1);

  const tx = fx - x0;
  const ty = fy - y0;

  const h00 = heights[y0 * gridWidth + x0];
  const h10 = heights[y0 * gridWidth + x1];
  const h01 = heights[y1 * gridWidth + x0];
  const h11 = heights[y1 * gridWidth + x1];

  const h0 = h00 * (1 - tx) + h10 * tx;
  const h1 = h01 * (1 - tx) + h11 * tx;
  return h0 * (1 - ty) + h1 * ty;
}

/**
 * Single-ray terrain shadow test for cursor hover readouts (matches GPU shader raymarch).
 */
export function isPointDirectlyLit(
  dataset: TerrainDataset,
  mercX: number,
  mercY: number,
  solarPos: SolarPosition,
  heightOffsetMeters = 1.5
): boolean {
  const [e, n, u] = solarPos.sunDirENU;
  if (u <= 0.005) return false;

  const h0 = sampleTerrainElevation(dataset, mercX, mercY) + heightOffsetMeters;
  const horiz = Math.max(0.001, Math.hypot(e, n));
  const tanAlt = u / horiz;
  const dirE = e / horiz;
  const dirN = n / horiz;

  const stepM = Math.max(40, dataset.metersPerSample * 1.1);
  let dist = stepM;
  for (let i = 0; i < 44; i++) {
    const sx = mercX + (dirE * dist) / dataset.cosLat;
    const sy = mercY + (dirN * dist) / dataset.cosLat;
    if (
      sx < dataset.boundsMerc.minX ||
      sx > dataset.boundsMerc.maxX ||
      sy < dataset.boundsMerc.minY ||
      sy > dataset.boundsMerc.maxY
    ) {
      break;
    }
    const hSample = sampleTerrainElevation(dataset, sx, sy);
    if (hSample > h0 + dist * tanAlt + 1.5) {
      return false;
    }
    dist += stepM * (1 + i * 0.065);
  }
  return true;
}

export function computeSlopeAspect(
  dataset: TerrainDataset,
  mercX: number,
  mercY: number
): { slopeDeg: number; aspectDeg: number } {
  const stepMeters = Math.max(25, dataset.metersPerSample);
  const stepMerc = stepMeters / dataset.cosLat;

  const hE = sampleTerrainElevation(dataset, mercX + stepMerc, mercY);
  const hW = sampleTerrainElevation(dataset, mercX - stepMerc, mercY);
  const hN = sampleTerrainElevation(dataset, mercX, mercY + stepMerc);
  const hS = sampleTerrainElevation(dataset, mercX, mercY - stepMerc);

  const dzdx = (hE - hW) / (2 * stepMeters);
  const dzdy = (hN - hS) / (2 * stepMeters);

  const slopeRad = Math.atan(Math.hypot(dzdx, dzdy));
  let aspectDeg = Math.atan2(-dzdx, -dzdy) * RAD2DEG;
  if (aspectDeg < 0) aspectDeg += 360;
  return { slopeDeg: slopeRad * RAD2DEG, aspectDeg };
}

/**
 * Computes 720-bin (0.5 deg) 360-degree terrain horizon profile around a point.
 */
export function computeHorizonProfile(
  dataset: TerrainDataset,
  mercX: number,
  mercY: number,
  heightOffsetMeters: number
): { groundElevation: number; horizonAnglesRad: Float32Array } {
  const bins = 720;
  const horizonAnglesRad = new Float32Array(bins);
  const groundElevation = sampleTerrainElevation(dataset, mercX, mercY);
  const originElev = groundElevation + heightOffsetMeters;

  const spanMercX = dataset.boundsMerc.maxX - dataset.boundsMerc.minX;
  const spanMercY = dataset.boundsMerc.maxY - dataset.boundsMerc.minY;
  const maxDistMeters = Math.min(18000, Math.max(spanMercX, spanMercY) * dataset.cosLat * 0.6);
  const minStep = Math.max(20, dataset.metersPerSample * 0.85);

  for (let b = 0; b < bins; b++) {
    const azRad = (b / bins) * 2 * Math.PI;
    const dirE = Math.sin(azRad);
    const dirN = Math.cos(azRad);
    let maxAngle = 0;

    let dist = minStep;
    while (dist < maxDistMeters) {
      const sampleMercX = mercX + (dirE * dist) / dataset.cosLat;
      const sampleMercY = mercY + (dirN * dist) / dataset.cosLat;
      if (
        sampleMercX < dataset.boundsMerc.minX ||
        sampleMercX > dataset.boundsMerc.maxX ||
        sampleMercY < dataset.boundsMerc.minY ||
        sampleMercY > dataset.boundsMerc.maxY
      ) {
        break;
      }
      const h = sampleTerrainElevation(dataset, sampleMercX, sampleMercY);
      const angle = Math.atan2(h - originElev, dist);
      if (angle > maxAngle) maxAngle = angle;

      dist += minStep + dist * 0.032;
    }
    horizonAnglesRad[b] = maxAngle;
  }

  return { groundElevation, horizonAnglesRad };
}

function lookupHorizonAngleRad(horizonAnglesRad: Float32Array, azimuthDeg: number): number {
  const normAz = ((azimuthDeg % 360) + 360) % 360;
  const fBin = (normAz / 360) * horizonAnglesRad.length;
  const i0 = Math.floor(fBin) % horizonAnglesRad.length;
  const i1 = (i0 + 1) % horizonAnglesRad.length;
  const t = fBin - Math.floor(fBin);
  return horizonAnglesRad[i0] * (1 - t) + horizonAnglesRad[i1] * t;
}

export function analyzeSelectedPoint(
  dataset: TerrainDataset,
  mercX: number,
  mercY: number,
  heightOffsetMeters: number,
  dayOfYear: number,
  activeHour: number,
  cachedHorizon?: { groundElevation: number; horizonAnglesRad: Float32Array }
): SelectedPointAnalysis {
  const { lat, lon } = mercatorToLatLon(mercX, mercY);
  const { groundElevation, horizonAnglesRad } =
    cachedHorizon ?? computeHorizonProfile(dataset, mercX, mercY, heightOffsetMeters);
  const { slopeDeg, aspectDeg } = computeSlopeAspect(dataset, mercX, mercY);

  const yearMatrixCols = 36;
  const yearMatrixRows = 36;
  const yearMatrixStartHour = 4.0;
  const yearMatrixStepHour = 0.5;
  const yearMatrixCells: YearMatrixCell[] = [];

  for (let col = 0; col < yearMatrixCols; col++) {
    const doy = Math.round(((col + 0.5) / yearMatrixCols) * 364) + 1;
    for (let row = 0; row < yearMatrixRows; row++) {
      const hour = yearMatrixStartHour + row * yearMatrixStepHour;
      const pos = getSolarPosition(lat, lon, doy, hour);
      const aboveHorizon = pos.altitudeDeg > 0;
      const horizonDeg = lookupHorizonAngleRad(horizonAnglesRad, pos.azimuthDeg) * RAD2DEG;
      const isLit = aboveHorizon && pos.altitudeDeg > horizonDeg;
      const blockedByMountain = aboveHorizon && !isLit;
      const { directHorizWm2 } = getClearSkyDirectWm2(pos.altitudeDeg);
      yearMatrixCells.push({
        dayOfYear: doy,
        hour,
        altitudeDeg: pos.altitudeDeg,
        directWm2: isLit ? directHorizWm2 : 0,
        potentialWm2: aboveHorizon ? directHorizWm2 : 0,
        aboveHorizon,
        isLit,
        blockedByMountain,
      });
    }
  }

  const dailyProfile: DailyProfileStep[] = [];
  let todayDirectHours = 0;
  let todayPotentialHours = 0;
  const dailyStep = 0.25;
  for (let h = 4.0; h <= 22.001; h += dailyStep) {
    const pos = getSolarPosition(lat, lon, dayOfYear, h);
    const aboveHorizon = pos.altitudeDeg > 0;
    const horizonAngleDeg = lookupHorizonAngleRad(horizonAnglesRad, pos.azimuthDeg) * RAD2DEG;
    const isLit = aboveHorizon && pos.altitudeDeg > horizonAngleDeg;
    const blockedByMountain = aboveHorizon && !isLit;
    const { directHorizWm2 } = getClearSkyDirectWm2(pos.altitudeDeg);

    if (aboveHorizon) todayPotentialHours += dailyStep;
    if (isLit) todayDirectHours += dailyStep;

    dailyProfile.push({
      hour: h,
      altitudeDeg: pos.altitudeDeg,
      azimuthDeg: pos.azimuthDeg,
      horizonAngleDeg,
      directWm2: isLit ? directHorizWm2 : 0,
      potentialWm2: aboveHorizon ? directHorizWm2 : 0,
      isLit,
      blockedByMountain,
    });
  }

  const monthlySummaries: MonthlySummary[] = [];
  let annualDirectHours = 0;
  let annualPotentialHours = 0;
  const mStep = 1 / 3;

  for (let m = 0; m < 12; m++) {
    const sampleDays = [5, 15, 25];
    let avgLitHours = 0;
    let avgPotHours = 0;

    for (const d of sampleDays) {
      const doy = monthDayToDayOfYear(m, Math.min(d, DAYS_IN_MONTH[m]));
      for (let h = 3.5; h <= 21.5; h += mStep) {
        const pos = getSolarPosition(lat, lon, doy, h);
        if (pos.altitudeDeg <= 0) continue;
        avgPotHours += mStep;
        const horizonDeg = lookupHorizonAngleRad(horizonAnglesRad, pos.azimuthDeg) * RAD2DEG;
        if (pos.altitudeDeg > horizonDeg) {
          avgLitHours += mStep;
        }
      }
    }

    avgLitHours /= sampleDays.length;
    avgPotHours /= sampleDays.length;

    const totalHours = avgLitHours * DAYS_IN_MONTH[m];
    const potentialTotalHours = avgPotHours * DAYS_IN_MONTH[m];
    annualDirectHours += totalHours;
    annualPotentialHours += potentialTotalHours;

    monthlySummaries.push({
      monthIndex: m,
      avgDailyHours: avgLitHours,
      totalHours,
      potentialTotalHours,
    });
  }

  const curPos = getSolarPosition(lat, lon, dayOfYear, activeHour);
  const curHorizonDeg = lookupHorizonAngleRad(horizonAnglesRad, curPos.azimuthDeg) * RAD2DEG;
  const curAbove = curPos.altitudeDeg > 0;
  const curLit = curAbove && curPos.altitudeDeg > curHorizonDeg;
  const curPot = getClearSkyDirectWm2(curPos.altitudeDeg);

  return {
    lat,
    lon,
    mercX,
    mercY,
    groundElevation,
    heightOffsetMeters,
    slopeDeg,
    aspectDeg,
    horizonAnglesRad,
    yearMatrixCols,
    yearMatrixRows,
    yearMatrixStartHour,
    yearMatrixStepHour,
    yearMatrixCells,
    dailyProfile,
    monthlySummaries,
    todayDirectHours,
    todayPotentialHours,
    annualDirectHours,
    annualPotentialHours,
    currentSun: {
      altitudeDeg: curPos.altitudeDeg,
      azimuthDeg: curPos.azimuthDeg,
      horizonAngleDeg: curHorizonDeg,
      directWm2: curLit ? curPot.directHorizWm2 : 0,
      potentialWm2: curAbove ? curPot.directHorizWm2 : 0,
      luxApprox: curLit ? curPot.luxApprox : 0,
      isLit: curLit,
      blockedByMountain: curAbove && !curLit,
    },
  };
}

function computeBifacialPoaWm2(
  dni: number,
  sE: number,
  sN: number,
  sU: number,
  nE: number,
  nN: number,
  nU: number,
  tiltRad: number,
  heightAboveGroundM: number,
  bifaciality: number,
  albedo: number
): { totalPoaWm2: number; rearGainPoaWm2: number } {
  const cosFront = nE * sE + nN * sN + nU * sU;
  const poaFrontDirect = cosFront > 0 ? dni * cosFront : 0;

  if (bifaciality <= 0) {
    return { totalPoaWm2: poaFrontDirect, rearGainPoaWm2: 0 };
  }

  const cosRear = -cosFront;
  const poaRearDirect = cosRear > 0 ? dni * cosRear : 0;
  const ghiDirect = dni * Math.max(0, sU);

  const heightFactor = Math.min(
    1,
    0.42 + 0.58 * (1 - Math.exp(-Math.max(0.3, heightAboveGroundM) / 2.2))
  );
  const rearClearance = Math.min(1, heightFactor + 0.35 * Math.sin(tiltRad));

  const poaRearAlbedo =
    ghiDirect * albedo * ((1 + Math.cos(tiltRad)) / 2) * rearClearance * 0.72;
  const poaFrontAlbedo =
    ghiDirect * albedo * ((1 - Math.cos(tiltRad)) / 2) * 0.6;

  const rearGainPoaWm2 =
    poaFrontAlbedo + (poaRearDirect + poaRearAlbedo) * bifaciality;

  return {
    totalPoaWm2: poaFrontDirect + rearGainPoaWm2,
    rearGainPoaWm2,
  };
}

/**
 * Computes clear-sky direct PV energy yield (kWh) per month for a mounted solar array,
 * accounting for mountain horizon shading, mounting height above ground, tilt angle,
 * azimuth rotation, monofacial/bifacial rear-side harvesting, and ground albedo.
 * Assumes continuous clear-sky sunny weather (weather/clouds excluded).
 */
export function analyzeSolarPanelArray(
  dataset: TerrainDataset,
  array: SolarPanelArray,
  dayOfYear: number,
  activeHour: number
): SolarPanelArrayAnalysis {
  const { groundElevation, horizonAnglesRad } = computeHorizonProfile(
    dataset,
    array.mercX,
    array.mercY,
    array.heightAboveGroundM
  );

  const panelType: SolarPanelType = array.panelType ?? 'monofacial';
  const albedoMode: GroundAlbedoMode = array.groundAlbedoMode ?? 'auto';
  const spec = PANEL_TYPE_SPECS[panelType] ?? PANEL_TYPE_SPECS.monofacial;

  // Panel unit normal vector in ENU coordinates
  const tiltRad = array.tiltDeg * DEG2RAD;
  const azRad = array.azimuthDeg * DEG2RAD;
  const nE = Math.sin(tiltRad) * Math.sin(azRad);
  const nN = Math.sin(tiltRad) * Math.cos(azRad);
  const nU = Math.cos(tiltRad);

  const monthlyKwh: number[] = [];
  const annualHourlyKwh = new Array<number>(24).fill(0);
  let annualKwh = 0;
  let annualRearKwh = 0;
  const mStep = 1 / 3; // 20-minute steps
  const sampleDays = [5, 15, 25];

  for (let m = 0; m < 12; m++) {
    const monthAlbedo = resolveGroundAlbedo(albedoMode, m);
    let avgDailyKwh = 0;
    let avgDailyRearKwh = 0;
    const monthHourlyAccum = new Array<number>(24).fill(0);

    for (const d of sampleDays) {
      const doy = monthDayToDayOfYear(m, Math.min(d, DAYS_IN_MONTH[m]));
      for (let h = 3.5; h <= 21.8; h += mStep) {
        const pos = getSolarPosition(array.lat, array.lon, doy, h);
        if (pos.altitudeDeg <= 0.2) continue;
        const horizonDeg = lookupHorizonAngleRad(horizonAnglesRad, pos.azimuthDeg) * RAD2DEG;
        if (pos.altitudeDeg <= horizonDeg) continue;

        const [sE, sN, sU] = pos.sunDirENU;
        const { dni } = getClearSkyDirectWm2(pos.altitudeDeg);
        const { totalPoaWm2, rearGainPoaWm2 } = computeBifacialPoaWm2(
          dni,
          sE,
          sN,
          sU,
          nE,
          nN,
          nU,
          tiltRad,
          array.heightAboveGroundM,
          spec.bifaciality,
          monthAlbedo
        );
        if (totalPoaWm2 <= 0) continue;

        const kwhStep = array.powerKwp * (totalPoaWm2 / 1000) * spec.systemPR * mStep;
        const rearStep = array.powerKwp * (rearGainPoaWm2 / 1000) * spec.systemPR * mStep;
        avgDailyKwh += kwhStep;
        avgDailyRearKwh += rearStep;

        const hrBin = Math.max(0, Math.min(23, Math.floor(h)));
        monthHourlyAccum[hrBin] += kwhStep;
      }
    }

    avgDailyKwh /= sampleDays.length;
    avgDailyRearKwh /= sampleDays.length;
    const monthTotal = avgDailyKwh * DAYS_IN_MONTH[m];
    monthlyKwh.push(monthTotal);
    annualKwh += monthTotal;
    annualRearKwh += avgDailyRearKwh * DAYS_IN_MONTH[m];

    const scaleToMonth = DAYS_IN_MONTH[m] / sampleDays.length;
    for (let hr = 0; hr < 24; hr++) {
      annualHourlyKwh[hr] += monthHourlyAccum[hr] * scaleToMonth;
    }
  }

  const activeMonth = dayOfYearToMonthDay(dayOfYear).month;
  const activeAlbedo = resolveGroundAlbedo(albedoMode, activeMonth);

  // Today hourly & total yield + direct hours (evaluated at 15-minute steps across full day)
  const todayHourlyKwh = new Array<number>(24).fill(0);
  let todayKwh = 0;
  let todayDirectHours = 0;
  const dStep = 0.25;
  for (let h = 3.0; h < 22.0; h += dStep) {
    const pos = getSolarPosition(array.lat, array.lon, dayOfYear, h);
    if (pos.altitudeDeg <= 0.2) continue;
    const horizonDeg = lookupHorizonAngleRad(horizonAnglesRad, pos.azimuthDeg) * RAD2DEG;
    if (pos.altitudeDeg <= horizonDeg) continue;

    todayDirectHours += dStep;
    const [sE, sN, sU] = pos.sunDirENU;
    const { dni } = getClearSkyDirectWm2(pos.altitudeDeg);
    const { totalPoaWm2 } = computeBifacialPoaWm2(
      dni,
      sE,
      sN,
      sU,
      nE,
      nN,
      nU,
      tiltRad,
      array.heightAboveGroundM,
      spec.bifaciality,
      activeAlbedo
    );
    if (totalPoaWm2 > 0) {
      const kwhStep = array.powerKwp * (totalPoaWm2 / 1000) * spec.systemPR * dStep;
      todayKwh += kwhStep;
      const hrBin = Math.max(0, Math.min(23, Math.floor(h)));
      todayHourlyKwh[hrBin] += kwhStep;
    }
  }

  // Instantaneous power
  const curPos = getSolarPosition(array.lat, array.lon, dayOfYear, activeHour);
  const curHorizonDeg = lookupHorizonAngleRad(horizonAnglesRad, curPos.azimuthDeg) * RAD2DEG;
  const curAbove = curPos.altitudeDeg > 0.2;
  const curLit = curAbove && curPos.altitudeDeg > curHorizonDeg;
  let currentPoaWm2 = 0;
  let currentKw = 0;
  if (curLit) {
    const [sE, sN, sU] = curPos.sunDirENU;
    const { dni } = getClearSkyDirectWm2(curPos.altitudeDeg);
    const { totalPoaWm2 } = computeBifacialPoaWm2(
      dni,
      sE,
      sN,
      sU,
      nE,
      nN,
      nU,
      tiltRad,
      array.heightAboveGroundM,
      spec.bifaciality,
      activeAlbedo
    );
    currentPoaWm2 = totalPoaWm2;
    currentKw = array.powerKwp * (currentPoaWm2 / 1000) * spec.systemPR;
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
    todayKwh,
    todayDirectHours,
    currentKw,
    currentPoaWm2,
    currentBlockedByMountain: curAbove && !curLit,
  };
}
