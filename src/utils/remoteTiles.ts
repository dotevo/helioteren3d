/**
 * Direct (browser -> upstream) tile and geocoding endpoints.
 *
 * The app is hosted as a static site (GitHub Pages), so there is no backend
 * proxy. All of these providers send permissive CORS headers.
 *
 * Please respect the usage policies of the providers (OSM tile policy,
 * Nominatim usage policy) – this app is meant for light, interactive use.
 */

export const DEM_TILE_MAX_ZOOM = 15;
export const BASEMAP_TILE_MAX_ZOOM = 18;

/** Terrarium DEM tiles (AWS Open Data, no API key). */
export function demTileUrl(z: number, x: number, y: number): string {
  return `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
}

/** Basemap tile URL for a given style key ('topo' | 'satellite' | 'osm' | 'osm_mono'). */
export function basemapTileUrl(style: string, z: number, x: number, y: number): string {
  if (style === 'topo') {
    const sub = ['a', 'b', 'c'][(x + y) % 3];
    return `https://${sub}.tile.opentopomap.org/${z}/${x}/${y}.png`;
  }
  if (style === 'satellite') {
    return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
  }
  return `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
}

/** Same as basemapTileUrl, but with a more reliable fallback for styles that need one. */
export function basemapFallbackUrl(style: string, z: number, x: number, y: number): string | null {
  if (style === 'topo') return `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
  return null;
}

export function geocodeUrl(query: string, lang = 'pl,en'): string {
  const params = new URLSearchParams({
    format: 'json',
    limit: '6',
    addressdetails: '1',
    'accept-language': lang,
    q: query,
  });
  return `https://nominatim.openstreetmap.org/search?${params.toString()}`;
}
