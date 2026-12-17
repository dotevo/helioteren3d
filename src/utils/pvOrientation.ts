// Orientation study for a PV array position: yield [kWh/kWp/yr] for every tilt x compass direction,
// plus the terrain-shading breakdown. Used by the report ("which side of the roof is worth it?").

import type { SolarPanelArray, TerrainDataset } from '../types/solar';
import { analyzeSolarPanelArray, computeArrayHorizon } from './solarMath';
import { analyzeSolarPanelArrayWeather } from './weatherPv';
import type { PreparedWeather } from './weatherData';

export const ORIENT_TILTS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90];
export const ORIENT_AZIMUTHS = [0, 45, 90, 135, 180, 225, 270, 315]; // N NE E SE S SW W NW

export interface OrientationStudy {
  arrayName: string;
  tilts: number[];
  azimuths: number[];
  /** [tiltIdx][azIdx] kWh per kWp per year */
  kwhPerKwp: number[][];
  usedWeather: boolean;
}

export interface ShadingBreakdown {
  name: string;
  unshadedKwh: number; // clear sky, flat horizon
  terrainKwh: number; // clear sky, real terrain horizon
  realKwh: number; // with weather (== terrainKwh when no weather)
  hasWeather: boolean;
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

export async function computeOrientationStudy(
  dataset: TerrainDataset,
  array: SolarPanelArray,
  weather: PreparedWeather | null
): Promise<OrientationStudy> {
  const horizon = computeArrayHorizon(dataset, array);
  const kwp = Math.max(array.powerKwp, 1e-6);
  const grid: number[][] = [];
  for (const tilt of ORIENT_TILTS) {
    const row: number[] = [];
    for (const az of ORIENT_AZIMUTHS) {
      const cand = { ...array, tiltDeg: tilt, azimuthDeg: az };
      const res = weather
        ? analyzeSolarPanelArrayWeather(dataset, cand, weather, 180, 12, horizon)
        : analyzeSolarPanelArray(dataset, cand, 180, 12, horizon);
      row.push(res.annualKwh / kwp);
    }
    grid.push(row);
    await tick();
  }
  return { arrayName: array.name, tilts: ORIENT_TILTS, azimuths: ORIENT_AZIMUTHS, kwhPerKwp: grid, usedWeather: !!weather };
}

export function computeShading(
  dataset: TerrainDataset,
  array: SolarPanelArray,
  realKwh: number,
  hasWeather: boolean
): ShadingBreakdown {
  const horizon = computeArrayHorizon(dataset, array);
  const flat = { groundElevation: horizon.groundElevation, horizonAnglesRad: new Float32Array(horizon.horizonAnglesRad.length) };
  const unshaded = analyzeSolarPanelArray(dataset, array, 180, 12, flat).annualKwh;
  const terrain = analyzeSolarPanelArray(dataset, array, 180, 12, horizon).annualKwh;
  return { name: array.name, unshadedKwh: unshaded, terrainKwh: terrain, realKwh: hasWeather ? realKwh : terrain, hasWeather };
}
