import type {
  MercatorBounds,
  TerrainDataset,
  TerrainResolutionOption,
} from '../types/solar';
import {
  MAX_MERC,
  mercatorToLatLon,
  mercatorToTileIndex,
  tileBoundsMercator,
} from './geo';
import { countCachedDemTiles, getDemTileBytes } from './tileCache';

interface DecodedDemTile {
  tx: number;
  ty: number;
  bounds: MercatorBounds;
  elevations: Float32Array; // 256 x 256, NaN marks invalid/nodata pixels
}

/**
 * Bit-exact lossless PNG decoder using native DecompressionStream('deflate').
 * Avoids browser <canvas> color-space conversion / premultiplication shifts on R*256 Terrarium values.
 */
async function decodePngLossless(
  buffer: ArrayBuffer
): Promise<{ width: number; height: number; bpp: number; pixels: Uint8Array } | null> {
  const bytes = new Uint8Array(buffer);
  // Check PNG 8-byte signature
  if (
    bytes.length < 33 ||
    bytes[0] !== 0x89 ||
    bytes[1] !== 0x50 ||
    bytes[2] !== 0x4e ||
    bytes[3] !== 0x47
  ) {
    return null;
  }

  const view = new DataView(buffer);
  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idatChunks: Uint8Array[] = [];

  while (pos + 12 <= bytes.length) {
    const chunkLen = view.getUint32(pos, false);
    const typeCode =
      String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
    const dataStart = pos + 8;
    const dataEnd = dataStart + chunkLen;
    if (dataEnd + 4 > bytes.length) break;

    if (typeCode === 'IHDR') {
      width = view.getUint32(dataStart, false);
      height = view.getUint32(dataStart + 4, false);
      bitDepth = bytes[dataStart + 8];
      colorType = bytes[dataStart + 9];
      interlace = bytes[dataStart + 12];
    } else if (typeCode === 'IDAT') {
      idatChunks.push(bytes.subarray(dataStart, dataEnd));
    } else if (typeCode === 'IEND') {
      break;
    }
    pos = dataEnd + 4;
  }

  // Only handle standard non-interlaced 8-bit RGB (colorType=2) or RGBA (colorType=6)
  if (
    width <= 0 ||
    height <= 0 ||
    bitDepth !== 8 ||
    interlace !== 0 ||
    (colorType !== 2 && colorType !== 6) ||
    idatChunks.length === 0 ||
    typeof DecompressionStream === 'undefined'
  ) {
    return null;
  }

  const totalIdat = idatChunks.reduce((sum, c) => sum + c.length, 0);
  const compressed = new Uint8Array(totalIdat);
  let offset = 0;
  for (const chunk of idatChunks) {
    compressed.set(chunk, offset);
    offset += chunk.length;
  }

  const ds = new DecompressionStream('deflate');
  const writer = ds.writable.getWriter();
  writer.write(compressed);
  writer.close();
  const rawBuf = await new Response(ds.readable).arrayBuffer();
  const raw = new Uint8Array(rawBuf);

  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  if (raw.length < height * (stride + 1)) {
    return null;
  }

  const pixels = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const rowIn = y * (stride + 1) + 1;
    const rowOut = y * stride;

    for (let x = 0; x < stride; x++) {
      const xVal = raw[rowIn + x];
      const a = x >= bpp ? pixels[rowOut + x - bpp] : 0;
      const b = y > 0 ? pixels[rowOut - stride + x] : 0;
      const c = x >= bpp && y > 0 ? pixels[rowOut - stride + x - bpp] : 0;

      let recon = xVal;
      if (filter === 1) {
        recon = (xVal + a) & 0xff;
      } else if (filter === 2) {
        recon = (xVal + b) & 0xff;
      } else if (filter === 3) {
        recon = (xVal + ((a + b) >> 1)) & 0xff;
      } else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        recon = (xVal + pr) & 0xff;
      }
      pixels[rowOut + x] = recon;
    }
  }

  return { width, height, bpp, pixels };
}

async function decodeViaCanvasFallback(buffer: ArrayBuffer): Promise<{
  width: number;
  height: number;
  bpp: number;
  pixels: Uint8Array;
} | null> {
  const blob = new Blob([buffer], { type: 'image/png' });
  const bitmap = await createImageBitmap(blob, {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    bitmap.close();
    return null;
  }
  ctx.drawImage(bitmap, 0, 0, 256, 256);
  bitmap.close();
  const data = ctx.getImageData(0, 0, 256, 256).data;
  return { width: 256, height: 256, bpp: 4, pixels: new Uint8Array(data.buffer) };
}

interface FetchedDemTile {
  tile: DecodedDemTile | null;
  fromCache: boolean;
}

async function fetchAndDecodeDemTile(
  z: number,
  tx: number,
  ty: number
): Promise<FetchedDemTile> {
  const n = 1 << z;
  if (tx < 0 || tx >= n || ty < 0 || ty >= n) return { tile: null, fromCache: false };

  const bytes = await getDemTileBytes(z, tx, ty);
  if (!bytes) return { tile: null, fromCache: false };

  const arrayBuffer = bytes.buffer;
  const decoded =
    (await decodePngLossless(arrayBuffer)) ?? (await decodeViaCanvasFallback(arrayBuffer));
  if (!decoded || decoded.width !== 256 || decoded.height !== 256) {
    return { tile: null, fromCache: bytes.fromCache };
  }

  const { bpp, pixels } = decoded;
  const elevations = new Float32Array(256 * 256);

  // Terrarium decoding: (R * 256 + G + B / 256) - 32768
  for (let i = 0; i < 256 * 256; i++) {
    const idx = i * bpp;
    const r = pixels[idx];
    const g = pixels[idx + 1];
    const b = pixels[idx + 2];
    const a = bpp === 4 ? pixels[idx + 3] : 255;

    if (a < 250 || (r === 0 && g === 0 && b === 0)) {
      elevations[i] = Number.NaN;
      continue;
    }

    const elev = r * 256 + g + b / 256 - 32768;
    if (!Number.isFinite(elev) || elev < -450 || elev > 9000) {
      elevations[i] = Number.NaN;
    } else {
      elevations[i] = elev;
    }
  }

  return {
    tile: {
      tx,
      ty,
      bounds: tileBoundsMercator(tx, ty, z),
      elevations,
    },
    fromCache: bytes.fromCache,
  };
}

/**
 * Multi-pass spatial hole filler and 3x3 median outlier despiker
 * to eliminate both deep funnels and upward needle spikes.
 */
function sanitizeElevationGrid(heights: Float32Array, width: number, height: number): void {
  const total = width * height;
  const scratch = new Float32Array(total);
  const maxPasses = Math.max(width, height);

  // 1. Iterative neighbor diffusion for all NaN holes (guarantees full fill)
  for (let pass = 0; pass < maxPasses; pass++) {
    let remainingNaN = 0;
    scratch.set(heights);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (Number.isFinite(heights[i])) continue;
        let sum = 0;
        let count = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if ((dx === 0 && dy === 0) || nx < 0 || nx >= width) continue;
            const nv = heights[ny * width + nx];
            if (Number.isFinite(nv)) {
              sum += nv;
              count++;
            }
          }
        }
        if (count > 0) {
          scratch[i] = sum / count;
        } else {
          remainingNaN++;
        }
      }
    }
    heights.set(scratch);
    if (remainingNaN === 0) break;
  }

  // Fallback only if literally entire grid was NaN
  let validSum = 0;
  let validCount = 0;
  for (let i = 0; i < total; i++) {
    if (Number.isFinite(heights[i])) {
      validSum += heights[i];
      validCount++;
    }
  }
  const fallbackVal = validCount > 0 ? validSum / validCount : 0;
  for (let i = 0; i < total; i++) {
    if (!Number.isFinite(heights[i])) {
      heights[i] = fallbackVal;
    }
  }

  // 2. Three passes of 3x3 outlier despiking (catches both +/-256m color glitches and 1-2px needles/pits)
  const neighbors = new Float64Array(8);
  for (let pass = 0; pass < 3; pass++) {
    scratch.set(heights);
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x;
        const center = heights[i];
        neighbors[0] = heights[i - width - 1];
        neighbors[1] = heights[i - width];
        neighbors[2] = heights[i - width + 1];
        neighbors[3] = heights[i - 1];
        neighbors[4] = heights[i + 1];
        neighbors[5] = heights[i + width - 1];
        neighbors[6] = heights[i + width];
        neighbors[7] = heights[i + width + 1];

        let min8 = neighbors[0];
        let max8 = neighbors[0];
        for (let k = 1; k < 8; k++) {
          if (neighbors[k] < min8) min8 = neighbors[k];
          if (neighbors[k] > max8) max8 = neighbors[k];
        }

        // Compute median of 8 neighbors
        neighbors.sort();
        const median8 = (neighbors[3] + neighbors[4]) * 0.5;

        // Replace isolated needle spikes or funnels while preserving natural mountain ridges
        if (
          center < min8 - 45 ||
          center > max8 + 45 ||
          Math.abs(center - median8) > 95
        ) {
          scratch[i] = median8;
        }
      }
    }
    heights.set(scratch);
  }
}

function chooseDemZoom(
  resolutionMeters: TerrainResolutionOption,
  viewBoundsMerc: MercatorBounds,
  cosLat: number
): number {
  let targetZ = 12;
  if (resolutionMeters <= 25) targetZ = 13;
  else if (resolutionMeters <= 50) targetZ = 12;
  else if (resolutionMeters <= 100) targetZ = 12;
  else targetZ = 11;

  const viewWidth = viewBoundsMerc.maxX - viewBoundsMerc.minX;
  const viewHeight = viewBoundsMerc.maxY - viewBoundsMerc.minY;
  const marginMerc = Math.max(4500 / cosLat, Math.max(viewWidth, viewHeight) * 0.35);

  while (targetZ > 9) {
    const minTile = mercatorToTileIndex(
      viewBoundsMerc.minX - marginMerc,
      viewBoundsMerc.maxY + marginMerc,
      targetZ
    );
    const maxTile = mercatorToTileIndex(
      viewBoundsMerc.maxX + marginMerc,
      viewBoundsMerc.minY - marginMerc,
      targetZ
    );
    const count = (maxTile.tx - minTile.tx + 1) * (maxTile.ty - minTile.ty + 1);
    if (count <= 49) break;
    targetZ--;
  }

  return targetZ;
}

export interface TerrainDownloadEstimate {
  widthKm: number;
  heightKm: number;
  areaKm2: number;
  demZoom: number;
  tileCount: number;
  estimatedMb: number;
  calcGridCols: number;
  calcGridRows: number;
}

interface DemTilePlan {
  demZoom: number;
  cosLat: number;
  centerLat: number;
  centerLon: number;
  paddedBounds: MercatorBounds;
  topLeft: { tx: number; ty: number };
  bottomRight: { tx: number; ty: number };
  tiles: Array<{ tx: number; ty: number }>;
}

/** Single source of truth for which DEM tiles an area needs (used by estimate, cache lookup and download). */
function planDemTiles(
  viewBoundsMerc: MercatorBounds,
  resolutionMeters: TerrainResolutionOption
): DemTilePlan {
  const centerMercX = (viewBoundsMerc.minX + viewBoundsMerc.maxX) * 0.5;
  const centerMercY = (viewBoundsMerc.minY + viewBoundsMerc.maxY) * 0.5;
  const { lat: centerLat, lon: centerLon } = mercatorToLatLon(centerMercX, centerMercY);
  const cosLat = Math.max(0.2, Math.cos((centerLat * Math.PI) / 180));

  const demZoom = chooseDemZoom(resolutionMeters, viewBoundsMerc, cosLat);

  const viewWidth = Math.max(100, viewBoundsMerc.maxX - viewBoundsMerc.minX);
  const viewHeight = Math.max(100, viewBoundsMerc.maxY - viewBoundsMerc.minY);
  const marginMerc = Math.max(4500 / cosLat, Math.max(viewWidth, viewHeight) * 0.35);

  const paddedBounds: MercatorBounds = {
    minX: Math.max(-MAX_MERC, viewBoundsMerc.minX - marginMerc),
    maxX: Math.min(MAX_MERC, viewBoundsMerc.maxX + marginMerc),
    minY: Math.max(-MAX_MERC, viewBoundsMerc.minY - marginMerc),
    maxY: Math.min(MAX_MERC, viewBoundsMerc.maxY + marginMerc),
  };

  const topLeft = mercatorToTileIndex(paddedBounds.minX, paddedBounds.maxY, demZoom);
  const bottomRight = mercatorToTileIndex(paddedBounds.maxX, paddedBounds.minY, demZoom);

  const tiles: Array<{ tx: number; ty: number }> = [];
  for (let ty = topLeft.ty; ty <= bottomRight.ty; ty++) {
    for (let tx = topLeft.tx; tx <= bottomRight.tx; tx++) {
      tiles.push({ tx, ty });
    }
  }

  return { demZoom, cosLat, centerLat, centerLon, paddedBounds, topLeft, bottomRight, tiles };
}

export function estimateTerrainDownload(
  viewBoundsMerc: MercatorBounds,
  resolutionMeters: TerrainResolutionOption
): TerrainDownloadEstimate {
  const plan = planDemTiles(viewBoundsMerc, resolutionMeters);
  const viewWidth = Math.max(100, viewBoundsMerc.maxX - viewBoundsMerc.minX);
  const viewHeight = Math.max(100, viewBoundsMerc.maxY - viewBoundsMerc.minY);
  const tileCount = Math.max(1, plan.tiles.length);

  const widthKm = (viewWidth * plan.cosLat) / 1000;
  const heightKm = (viewHeight * plan.cosLat) / 1000;
  const calcGridCols = Math.max(1, Math.round((viewWidth * plan.cosLat) / resolutionMeters));
  const calcGridRows = Math.max(1, Math.round((viewHeight * plan.cosLat) / resolutionMeters));
  const estimatedMb = Math.max(0.1, (tileCount * 115) / 1024);

  return {
    widthKm,
    heightKm,
    areaKm2: widthKm * heightKm,
    demZoom: plan.demZoom,
    tileCount,
    estimatedMb,
    calcGridCols,
    calcGridRows,
  };
}

/** How many of the DEM tiles needed for this area are already stored in the local cache. */
export async function countCachedTilesForArea(
  viewBoundsMerc: MercatorBounds,
  resolutionMeters: TerrainResolutionOption
): Promise<number> {
  const plan = planDemTiles(viewBoundsMerc, resolutionMeters);
  return countCachedDemTiles(plan.tiles.map((t) => ({ z: plan.demZoom, x: t.tx, y: t.ty })));
}

export type TerrainBuildPhase = 'tiles' | 'mosaic' | 'smoothing';

export interface TerrainBuildProgress {
  phase: TerrainBuildPhase;
  /** Tiles fetched/decoded so far (phase 'tiles'). */
  loaded: number;
  total: number;
  /** How many of the finished tiles came from the local cache. */
  fromCache: number;
  /** Overall progress 0..1 across all phases. */
  fraction: number;
}

const nextFrame = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

export async function downloadTerrainForViewport(
  viewBoundsMerc: MercatorBounds,
  resolutionMeters: TerrainResolutionOption,
  onProgress?: (progress: TerrainBuildProgress) => void
): Promise<TerrainDataset> {
  const plan = planDemTiles(viewBoundsMerc, resolutionMeters);
  const { demZoom, cosLat, centerLat, centerLon, topLeft, bottomRight } = plan;
  const tileCoords = plan.tiles;

  const total = tileCoords.length;
  let loaded = 0;
  let fromCache = 0;
  const report = (phase: TerrainBuildPhase, fraction: number) =>
    onProgress?.({ phase, loaded, total, fromCache, fraction });
  // Fetching tiles is ~80% of the work; mosaic and smoothing share the rest.
  report('tiles', 0);

  const tileMap = new Map<string, DecodedDemTile>();
  const concurrency = 6;
  let cursor = 0;

  async function worker() {
    while (cursor < tileCoords.length) {
      const idx = cursor++;
      const { tx, ty } = tileCoords[idx];
      const result = await fetchAndDecodeDemTile(demZoom, tx, ty);
      if (result.tile) {
        tileMap.set(`${tx}:${ty}`, result.tile);
        if (result.fromCache) fromCache++;
      }
      loaded++;
      report('tiles', (loaded / total) * 0.8);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, tileCoords.length) }, () => worker())
  );

  // Second recovery pass for any tiles that failed transiently
  const missing = tileCoords.filter(({ tx, ty }) => !tileMap.has(`${tx}:${ty}`));
  if (missing.length > 0 && missing.length < tileCoords.length) {
    await Promise.all(
      missing.map(async ({ tx, ty }) => {
        const result = await fetchAndDecodeDemTile(demZoom, tx, ty);
        if (result.tile) {
          tileMap.set(`${tx}:${ty}`, result.tile);
        }
      })
    );
  }

  if (tileMap.size === 0) {
    throw new Error('DEM_FETCH_FAILED');
  }

  report('mosaic', 0.82);
  await nextFrame();

  const nwBounds = tileBoundsMercator(topLeft.tx, topLeft.ty, demZoom);
  const seBounds = tileBoundsMercator(bottomRight.tx, bottomRight.ty, demZoom);
  const boundsMerc: MercatorBounds = {
    minX: nwBounds.minX,
    maxX: seBounds.maxX,
    minY: seBounds.minY,
    maxY: nwBounds.maxY,
  };

  const gridWidth = 384;
  const gridHeight = 384;
  const heights = new Float32Array(gridWidth * gridHeight);

  const mosaicTilesX = bottomRight.tx - topLeft.tx + 1;
  const mosaicTilesY = bottomRight.ty - topLeft.ty + 1;

  for (let row = 0; row < gridHeight; row++) {
    const vNorm = row / (gridHeight - 1);
    const tileYFloat = vNorm * mosaicTilesY;
    const tyOffset = Math.min(mosaicTilesY - 1, Math.floor(tileYFloat));
    const pyFloat = (tileYFloat - tyOffset) * 255;
    const py0 = Math.floor(pyFloat);
    const py1 = Math.min(255, py0 + 1);
    const fy = pyFloat - py0;

    for (let col = 0; col < gridWidth; col++) {
      const uNorm = col / (gridWidth - 1);
      const tileXFloat = uNorm * mosaicTilesX;
      const txOffset = Math.min(mosaicTilesX - 1, Math.floor(tileXFloat));
      const pxFloat = (tileXFloat - txOffset) * 255;
      const px0 = Math.floor(pxFloat);
      const px1 = Math.min(255, px0 + 1);
      const fx = pxFloat - px0;

      const tile = tileMap.get(`${topLeft.tx + txOffset}:${topLeft.ty + tyOffset}`);
      let h = Number.NaN;
      if (tile) {
        const e00 = tile.elevations[py0 * 256 + px0];
        const e10 = tile.elevations[py0 * 256 + px1];
        const e01 = tile.elevations[py1 * 256 + px0];
        const e11 = tile.elevations[py1 * 256 + px1];
        if (
          Number.isFinite(e00) &&
          Number.isFinite(e10) &&
          Number.isFinite(e01) &&
          Number.isFinite(e11)
        ) {
          const e0 = e00 * (1 - fx) + e10 * fx;
          const e1 = e01 * (1 - fx) + e11 * fx;
          h = e0 * (1 - fy) + e1 * fy;
        }
      }
      heights[row * gridWidth + col] = h;
    }
  }

  report('smoothing', 0.9);
  await nextFrame();

  sanitizeElevationGrid(heights, gridWidth, gridHeight);

  let minElev = Infinity;
  let maxElev = -Infinity;
  for (let i = 0; i < heights.length; i++) {
    const v = heights[i];
    if (v < minElev) minElev = v;
    if (v > maxElev) maxElev = v;
  }

  if (!Number.isFinite(minElev)) {
    minElev = 0;
    maxElev = 0;
  }

  const trueSpanMetersX = (boundsMerc.maxX - boundsMerc.minX) * cosLat;
  const metersPerSample = trueSpanMetersX / (gridWidth - 1);

  report('smoothing', 1);

  // Deterministic id: identical area + resolution => identical terrain => computed
  // results (baked shadow maps) can be reused across sessions.
  const r = (n: number) => Math.round(n);
  const id = [
    'dem',
    demZoom,
    `${topLeft.tx}-${topLeft.ty}-${bottomRight.tx}-${bottomRight.ty}`,
    `r${resolutionMeters}`,
    `v${r(viewBoundsMerc.minX)}_${r(viewBoundsMerc.maxX)}_${r(viewBoundsMerc.minY)}_${r(viewBoundsMerc.maxY)}`,
  ].join(':');

  return {
    id,
    gridWidth,
    gridHeight,
    heights,
    minElev,
    maxElev,
    boundsMerc,
    viewBoundsMerc,
    metersPerSample,
    cellSizeMeters: resolutionMeters,
    demZoom,
    centerLat,
    centerLon,
    cosLat,
    sampleCount: gridWidth * gridHeight,
    downloadedAt: Date.now(),
  };
}
