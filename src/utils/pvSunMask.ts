// Where (month x clock time, 15 min steps) the sun is up but cannot reach the panels:
// blocked by the terrain skyline, or behind the panel plane. Explains late winter starts, early sunsets etc.

import type { SolarPanelArray } from '../types/solar';
import { DAYS_IN_MONTH, getSolarPosition, lookupHorizonAngleRad } from './solarMath';

export const SLOTS = 96; // 15 min

export interface SunGrid {
  arrayName: string;
  tiltDeg: number;
  azimuthDeg: number;
  /** [month][slot] share of sample days (0..1) */
  up: number[][];
  blocked: number[][]; // sun above flat horizon but below terrain skyline
  behind: number[][]; // sun up, not blocked, but behind the panel plane
  /** per month, clock hours of the day: astronomical sunrise/sunset and first/last direct sun on the panels */
  astro: Array<[number, number] | null>;
  effective: Array<[number, number] | null>;
  /** mean hours per day lost to terrain / panel orientation, per month */
  blockedHours: number[];
  behindHours: number[];
  dstShiftHours: number[];
  usedWallClock: boolean;
}

/** Wall-clock minus standard time, in hours, for the middle of each month of `year` in an IANA time zone. */
export function dstShiftsByMonth(timeZone: string, year: number): number[] {
  const offsetMin = (d: Date): number => {
    try {
      const f = new Intl.DateTimeFormat('en-US', {
        timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
      });
      const p: Record<string, number> = {};
      for (const part of f.formatToParts(d)) if (part.type !== 'literal') p[part.type] = Number(part.value);
      const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
      return Math.round((asUtc - Math.floor(d.getTime() / 1000) * 1000) / 60000);
    } catch {
      return 0;
    }
  };
  const mids = Array.from({ length: 12 }, (_, m) => offsetMin(new Date(Date.UTC(year, m, 15, 12))));
  const base = Math.min(...mids);
  return mids.map((o) => (o - base) / 60);
}

export function computeSunGrid(array: SolarPanelArray, horizonAnglesRad: Float32Array, dstShifts: number[] | null): SunGrid {
  const tilt = (array.tiltDeg * Math.PI) / 180;
  const az = (array.azimuthDeg * Math.PI) / 180;
  const normal: [number, number, number] = [Math.sin(tilt) * Math.sin(az), Math.sin(tilt) * Math.cos(az), Math.cos(tilt)];
  const mk = () => Array.from({ length: 12 }, () => Array<number>(SLOTS).fill(0));
  const up = mk(), blocked = mk(), behind = mk();
  const astro: SunGrid['astro'] = [], effective: SunGrid['effective'] = [];
  const blockedHours: number[] = [], behindHours: number[] = [];
  let doy0 = 0;
  for (let m = 0; m < 12; m++) {
    const shift = dstShifts?.[m] ?? 0;
    const samples = [4, 11, 18, 25].map((d) => doy0 + Math.min(d, DAYS_IN_MONTH[m] - 1));
    for (const doy of samples) {
      for (let s = 0; s < SLOTS; s++) {
        const wall = (s + 0.5) / 4;
        const pos = getSolarPosition(array.lat, array.lon, doy, wall - shift);
        if (pos.altitudeDeg <= 0) continue;
        up[m][s] += 1 / samples.length;
        const hz = (lookupHorizonAngleRad(horizonAnglesRad, pos.azimuthDeg) * 180) / Math.PI;
        if (pos.altitudeDeg < hz) {
          blocked[m][s] += 1 / samples.length;
          continue;
        }
        const e = pos.sunDirENU;
        if (e[0] * normal[0] + e[1] * normal[1] + e[2] * normal[2] <= 0.02) behind[m][s] += 1 / samples.length;
      }
    }
    const first = (arr: number[], pred: (i: number) => boolean) => {
      const idx = arr.map((_, i) => i).filter(pred);
      return idx.length ? ([idx[0] / 4, (idx[idx.length - 1] + 1) / 4] as [number, number]) : null;
    };
    astro.push(first(up[m], (i) => up[m][i] > 0.5));
    effective.push(first(up[m], (i) => up[m][i] > 0.5 && blocked[m][i] < 0.5 && behind[m][i] < 0.5));
    blockedHours.push(blocked[m].reduce((a, b) => a + b, 0) / 4);
    behindHours.push(behind[m].reduce((a, b) => a + b, 0) / 4);
    doy0 += DAYS_IN_MONTH[m];
  }
  return {
    arrayName: array.name,
    tiltDeg: array.tiltDeg,
    azimuthDeg: array.azimuthDeg,
    up, blocked, behind, astro, effective, blockedHours, behindHours,
    dstShiftHours: dstShifts ?? Array(12).fill(0),
    usedWallClock: !!dstShifts,
  };
}
