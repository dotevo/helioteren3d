import type { MercatorBounds } from '../types/solar';

export const EARTH_RADIUS = 6378137;
export const MAX_MERC = Math.PI * EARTH_RADIUS; // 20037508.342789244

export function clampLat(lat: number): number {
  return Math.max(-85.05112878, Math.min(85.05112878, lat));
}

export function wrapLon(lon: number): number {
  let l = lon;
  while (l > 180) l -= 360;
  while (l < -180) l += 360;
  return l;
}

export function latLonToMercator(lat: number, lon: number): { x: number; y: number } {
  const clampedLat = clampLat(lat);
  const radLat = (clampedLat * Math.PI) / 180;
  const radLon = (wrapLon(lon) * Math.PI) / 180;
  const x = EARTH_RADIUS * radLon;
  const y = EARTH_RADIUS * Math.log(Math.tan(Math.PI / 4 + radLat / 2));
  return { x, y };
}

export function mercatorToLatLon(x: number, y: number): { lat: number; lon: number } {
  const lon = ((x / EARTH_RADIUS) * 180) / Math.PI;
  const lat = ((2 * Math.atan(Math.exp(y / EARTH_RADIUS)) - Math.PI / 2) * 180) / Math.PI;
  return { lat, lon: wrapLon(lon) };
}

export function latLonToTileFloat(lat: number, lon: number, z: number): { x: number; y: number } {
  const n = Math.pow(2, z);
  const clampedLat = clampLat(lat);
  const radLat = (clampedLat * Math.PI) / 180;
  const x = ((wrapLon(lon) + 180) / 360) * n;
  const y =
    ((1 - Math.log(Math.tan(radLat) + 1 / Math.cos(radLat)) / Math.PI) / 2) * n;
  return { x, y };
}

export function mercatorToTileIndex(
  mercX: number,
  mercY: number,
  z: number
): { tx: number; ty: number } {
  const n = 1 << z;
  const normX = (mercX + MAX_MERC) / (2 * MAX_MERC);
  const normY = (MAX_MERC - mercY) / (2 * MAX_MERC);
  const tx = Math.max(0, Math.min(n - 1, Math.floor(normX * n)));
  const ty = Math.max(0, Math.min(n - 1, Math.floor(normY * n)));
  return { tx, ty };
}

export function tileBoundsMercator(tx: number, ty: number, z: number): MercatorBounds {
  const n = 1 << z;
  const tileSpan = (2 * MAX_MERC) / n;
  const minX = -MAX_MERC + tx * tileSpan;
  const maxX = minX + tileSpan;
  const maxY = MAX_MERC - ty * tileSpan;
  const minY = maxY - tileSpan;
  return { minX, maxX, minY, maxY };
}

export function metersPerPixelAtZoom(lat: number, zoom: number): number {
  const cosLat = Math.cos((clampLat(lat) * Math.PI) / 180);
  return (2 * MAX_MERC * cosLat) / (256 * Math.pow(2, zoom));
}

export function formatCoord(val: number, posLabel: string, negLabel: string): string {
  const dir = val >= 0 ? posLabel : negLabel;
  return `${Math.abs(val).toFixed(4)}° ${dir}`;
}
