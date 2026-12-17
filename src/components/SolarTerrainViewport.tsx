import { Compass, Minus, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import type { TranslationDict } from '../i18n/translations';
import type {
  BasemapStyle,
  HoverSolarReadout,
  MercatorBounds,
  PvComparisonSummary,
  SolarOverlayMode,
  SolarPanelArray,
  SolarPosition,
  TerrainDataset,
  WorkspaceMode,
  BakeProgress,
} from '../types/solar';
import {
  MAX_MERC,
  latLonToMercator,
  mercatorToLatLon,
  mercatorToTileIndex,
  metersPerPixelAtZoom,
  tileBoundsMercator,
} from '../utils/geo';
import {
  GLSL_HEIGHT_SAMPLER,
  GpuSolarBaker,
  createHeightDataTexture,
} from '../utils/gpuSolarCompute';
import type { WeatherMapInput } from '../utils/weatherMap';
import { getDailyBake, loadAnnualBake, putDailyBake, saveAnnualBake } from '../utils/bakeCache';
import { getBasemapTileBlob } from '../utils/tileCache';
import { getPanelModel } from '../utils/panelRegistry';
import { isPointDirectlyLit, sampleTerrainElevation } from '../utils/solarMath';
import type { PvDraftSettings } from './MapControlsPanel';
import { SunCompassHud } from './SunCompassHud';

export interface WeatherCellOutline {
  lat0: number;
  lat1: number;
  lon0: number;
  lon1: number;
  /** Matches the year / model currently selected for the simulation. */
  active: boolean;
}

export interface ViewportCameraState {
  lat: number;
  lon: number;
  zoom: number;
  pitchDeg: number;
  viewBoundsMerc: MercatorBounds;
}

type GizmoHandleKind = 'move' | 'azimuth' | 'height' | 'tilt';

interface SolarTerrainViewportProps {
  centerLat: number;
  centerLon: number;
  zoom: number;
  activePlaceLabel: string;
  targetRequest: { lat: number; lon: number; zoom: number; seq: number } | null;
  viewMode3D: boolean;
  verticalExaggeration: number;
  basemapStyle: BasemapStyle;
  terrain: TerrainDataset | null;
  solarPosition: SolarPosition;
  dayOfYear: number;
  solarOverlayMode: SolarOverlayMode;
  showElevationPoints: boolean;
  showLiveShadow: boolean;
  showCalcGrid: boolean;
  overlayOpacity: number;
  selectedPoint: { mercX: number; mercY: number } | null;
  workspaceMode: WorkspaceMode;
  pvArrays: SolarPanelArray[];
  selectedArrayId: string | null;
  movingArrayId: string | null;
  isPlacingPv: boolean;
  pvGhostTemplate: PvDraftSettings;
  minAnalysisZoom: number;
  controlsCollapsed: boolean;
  hasRightPanelOpen: boolean;
  t: TranslationDict;
  onCameraChange: (state: ViewportCameraState) => void;
  onSelectPoint: (mercX: number, mercY: number) => void;
  onPlaceOrMoveArray: (mercX: number, mercY: number) => void;
  onCancelPlaceGhost: () => void;
  onSelectArray: (arrayId: string | null) => void;
  onUpdateArrayById: (arrayId: string, patch: Partial<SolarPanelArray>) => void;
  onPvAdjustStart?: () => void;
  onPvAdjustEnd?: () => void;
  pvComparisonSummary?: PvComparisonSummary | null;
  isAdjustingPv?: boolean;
  onAnnualBakeProgress?: (progress: BakeProgress) => void;
  /** Calculation area chosen by the user (null = use the visible map). */
  areaBounds: MercatorBounds | null;
  /** Outlines of 1 km weather cells present in the browser cache (drawn lightly on the map). */
  weatherCells?: WeatherCellOutline[];
  /** Real-weather irradiation map input (overlay mode `weather`). */
  weatherMapInput?: WeatherMapInput | null;
  /** Tooltip label of the weather map value. */
  hoverWeatherLabel?: string;
  /** Registers a function that renders one frame and returns it as a JPEG data URL (for reports). */
  registerCapture?: (fn: (() => string | null) | null) => void;
  onWeatherMapInfo?: (info: { minKwh: number; maxKwh: number; openSkyKwh: number } | null) => void;
  isDrawingArea: boolean;
  onAreaDrawn: (bounds: MercatorBounds) => void;
  onCancelDrawArea: () => void;
  /** Compact (phone/tablet) layout. */
  compact: boolean;
}

interface TileEntry {
  key: string;
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  texture: THREE.Texture | null;
  boundsMerc: MercatorBounds;
  tileZoom: number;
  tx: number;
  ty: number;
  disposed: boolean;
}

const TILE_VERTEX_SHADER = /* glsl */ `
uniform vec4 uTileBoundsMerc; // minX, maxX, minY, maxY
uniform float uHasTerrain;
uniform float uBaseElev;
uniform float uVertExag;
uniform vec2 uOriginMerc;
uniform float uOriginCosLat;

${GLSL_HEIGHT_SAMPLER}

varying vec2 vUv;
varying vec2 vMercPos;
varying float vInsideDem;
varying float vElevation;

void main() {
  vUv = uv;
  float mercX = mix(uTileBoundsMerc.x, uTileBoundsMerc.y, uv.x);
  float mercY = mix(uTileBoundsMerc.z, uTileBoundsMerc.w, uv.y);
  vMercPos = vec2(mercX, mercY);

  float dispY = 0.0;
  float inside = 0.0;
  float elev = 0.0;

  if (uHasTerrain > 0.5) {
    vec2 demUv = mercToDemUv(vMercPos);
    if (demUv.x >= 0.0 && demUv.x <= 1.0 && demUv.y >= 0.0 && demUv.y <= 1.0) {
      elev = sampleHeightBilinear(demUv);
      float edgeX = min(demUv.x, 1.0 - demUv.x);
      float edgeY = min(demUv.y, 1.0 - demUv.y);
      float edge = smoothstep(0.0, 0.04, min(edgeX, edgeY));
      dispY = (elev - uBaseElev) * uVertExag * edge;
      inside = edge;
    }
  }

  vInsideDem = inside;
  vElevation = elev;

  vec3 localPos = position;
  localPos.y = dispY;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(localPos, 1.0);
}
`;

const TILE_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform sampler2D uBasemapTex;
uniform vec4 uBasemapUvTransform; // offsetX, offsetY, scaleX, scaleY
uniform float uHasBasemap;
uniform float uHasTerrain;
uniform float uHasDailyTex;
uniform float uHasAnnualTex;
uniform sampler2D uDailySunTex;
uniform sampler2D uAnnualSunTex;
uniform float uHasWeatherTex;
uniform sampler2D uWeatherSunTex;
uniform vec2 uWeatherRange;

uniform vec4 uViewBoundsMerc;
uniform vec3 uSunDirENU;
uniform float uShowLiveShadow;
uniform float uSolarMode; // 0 = none, 1 = daily, 2 = annual
uniform float uOverlayOpacity;
uniform float uShowCalcGrid;
uniform float uCellSizeMeters;
uniform float uStepDistMeters;
uniform float uZoomActive;
uniform float uDesaturateBasemap;
uniform vec4 uAreaBoundsMerc; // user-drawn calculation area: minX, maxX, minY, maxY
uniform float uAreaActive; // 0 = none, 1 = selected, 2 = being drawn

${GLSL_HEIGHT_SAMPLER}

varying vec2 vUv;
varying vec2 vMercPos;
varying float vInsideDem;
varying float vElevation;

vec3 solarHeatmapRamp(float t) {
  float x = clamp(t, 0.0, 1.0);
  vec3 c0 = vec3(0.11, 0.30, 0.85);
  vec3 c1 = vec3(0.02, 0.71, 0.83);
  vec3 c2 = vec3(0.13, 0.77, 0.37);
  vec3 c3 = vec3(0.98, 0.80, 0.08);
  vec3 c4 = vec3(0.94, 0.27, 0.27);
  if (x < 0.25) return mix(c0, c1, x / 0.25);
  if (x < 0.50) return mix(c1, c2, (x - 0.25) / 0.25);
  if (x < 0.75) return mix(c2, c3, (x - 0.50) / 0.25);
  return mix(c3, c4, (x - 0.75) / 0.25);
}

void main() {
  vec3 placeholder = vec3(0.93, 0.95, 0.97);
  float tileEdge = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
  if (tileEdge < 0.008) placeholder = vec3(0.84, 0.88, 0.92);

  vec2 basemapUv = vUv * uBasemapUvTransform.zw + uBasemapUvTransform.xy;
  vec3 baseColor = uHasBasemap > 0.5
    ? texture2D(uBasemapTex, basemapUv).rgb
    : placeholder;

  if (uDesaturateBasemap > 0.5 && uHasBasemap > 0.5) {
    float lum = dot(baseColor, vec3(0.299, 0.587, 0.114));
    baseColor = mix(baseColor, vec3(lum * 0.88 + 0.10), 0.88);
  }

  bool inCoreView =
    vMercPos.x >= uViewBoundsMerc.x && vMercPos.x <= uViewBoundsMerc.y &&
    vMercPos.y >= uViewBoundsMerc.z && vMercPos.y <= uViewBoundsMerc.w;

  if (uHasTerrain > 0.5 && vInsideDem > 0.01 && uZoomActive > 0.5) {
    vec2 demUv = mercToDemUv(vMercPos);

    vec2 eps = vec2(1.0 / uHeightTexSize.x, 1.0 / uHeightTexSize.y);
    float hL = sampleHeightBilinear(demUv - vec2(eps.x, 0.0));
    float hR = sampleHeightBilinear(demUv + vec2(eps.x, 0.0));
    float hD = sampleHeightBilinear(demUv + vec2(0.0, eps.y));
    float hU = sampleHeightBilinear(demUv - vec2(0.0, eps.y));
    vec2 demSpanM = vec2(
      (uDemBoundsMerc.y - uDemBoundsMerc.x) * uCosLat,
      (uDemBoundsMerc.w - uDemBoundsMerc.z) * uCosLat
    );
    vec3 normalENU = normalize(vec3(
      (hL - hR) / (2.0 * eps.x * demSpanM.x),
      (hD - hU) / (2.0 * eps.y * demSpanM.y),
      1.0
    ));

    if (inCoreView && uSolarMode > 0.5) {
      vec2 sampleDemUv = demUv;
      float gridBorder = 0.0;

      vec2 localMeters = vec2(
        (vMercPos.x - uViewBoundsMerc.x) * uCosLat,
        (vMercPos.y - uViewBoundsMerc.z) * uCosLat
      );

      if (uShowCalcGrid > 0.5 && uCellSizeMeters > 1.0) {
        vec2 cellIdx = floor(localMeters / uCellSizeMeters);
        vec2 cellCenterM = (cellIdx + vec2(0.5)) * uCellSizeMeters;
        vec2 cellCenterMerc = vec2(
          uViewBoundsMerc.x + cellCenterM.x / uCosLat,
          uViewBoundsMerc.z + cellCenterM.y / uCosLat
        );
        sampleDemUv = mercToDemUv(cellCenterMerc);

        vec2 cellFrac = fract(localMeters / uCellSizeMeters);
        float edgeDist = min(min(cellFrac.x, 1.0 - cellFrac.x), min(cellFrac.y, 1.0 - cellFrac.y));
        gridBorder = 1.0 - smoothstep(0.0, 0.045, edgeDist);
      }

      vec2 bakeUv = clamp(vec2(sampleDemUv.x, 1.0 - sampleDemUv.y), vec2(0.002), vec2(0.998));

      float tVal = 0.0;
      bool ready = false;
      if (uSolarMode < 1.5 && uHasDailyTex > 0.5) {
        vec4 d = texture2D(uDailySunTex, bakeUv);
        float litScaled = d.r * 255.0 * 256.0 + d.g * 255.0;
        float litH = (litScaled / 65535.0) * 24.0;
        float potH = max(1.0, d.b * 24.0);
        tVal = clamp(litH / potH, 0.0, 1.0);
        ready = true;
      } else if (uSolarMode >= 2.5 && uHasWeatherTex > 0.5) {
        vec4 wv = texture2D(uWeatherSunTex, bakeUv);
        float kwh = ((wv.r * 255.0 * 256.0 + wv.g * 255.0) / 65535.0) * 2500.0;
        tVal = clamp((kwh - uWeatherRange.x) / max(1.0, uWeatherRange.y - uWeatherRange.x), 0.0, 1.0);
        ready = true;
      } else if (uSolarMode >= 1.5 && uSolarMode < 2.5 && uHasAnnualTex > 0.5) {
        vec4 a = texture2D(uAnnualSunTex, bakeUv);
        float annScaled = a.r * 255.0 * 256.0 + a.g * 255.0;
        float annH = (annScaled / 65535.0) * 4500.0;
        tVal = clamp((annH - 1200.0) / 3150.0, 0.0, 1.0);
        ready = true;
      }

      if (ready) {
        vec3 rampCol = solarHeatmapRamp(tVal);
        rampCol = mix(rampCol, vec3(0.10, 0.14, 0.22), gridBorder * 0.28);
        baseColor = mix(baseColor, rampCol, uOverlayOpacity * vInsideDem);
      }
    }

    if (uShowLiveShadow > 0.5) {
      if (uSunDirENU.z <= 0.005) {
        baseColor = mix(baseColor, vec3(0.06, 0.09, 0.20), 0.52 * vInsideDem);
      } else {
        float lit = computeTerrainShadow(demUv, uSunDirENU, uStepDistMeters);
        float slopeInc = max(0.0, dot(normalENU, normalize(uSunDirENU)));
        if (lit < 0.5) {
          baseColor = mix(baseColor, vec3(0.07, 0.12, 0.28), 0.46 * vInsideDem);
        } else {
          float warmBoost = clamp(slopeInc * 0.12, 0.0, 0.12);
          baseColor = mix(baseColor, baseColor * vec3(1.05, 1.03, 0.96) + vec3(warmBoost * 0.35), 0.55 * vInsideDem);
        }
      }
    }

    if (inCoreView) {
      float dxMin = (vMercPos.x - uViewBoundsMerc.x) * uCosLat;
      float dxMax = (uViewBoundsMerc.y - vMercPos.x) * uCosLat;
      float dyMin = (vMercPos.y - uViewBoundsMerc.z) * uCosLat;
      float dyMax = (uViewBoundsMerc.w - vMercPos.y) * uCosLat;
      float borderDist = min(min(dxMin, dxMax), min(dyMin, dyMax));
      if (borderDist < 32.0) {
        baseColor = mix(baseColor, vec3(0.02, 0.55, 0.85), 0.65);
      }
    }
  }

  if (uAreaActive > 0.5) {
    // Signed distance (meters) to the drawn rectangle: negative inside, positive outside.
    vec2 areaCenter = vec2(
      (uAreaBoundsMerc.x + uAreaBoundsMerc.y) * 0.5,
      (uAreaBoundsMerc.z + uAreaBoundsMerc.w) * 0.5
    );
    vec2 areaHalf = vec2(
      (uAreaBoundsMerc.y - uAreaBoundsMerc.x) * 0.5,
      (uAreaBoundsMerc.w - uAreaBoundsMerc.z) * 0.5
    );
    vec2 q = abs(vMercPos - areaCenter) - areaHalf;
    float sdMerc = length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0);
    float mercPerPx = max(length(dFdx(vMercPos)), length(dFdy(vMercPos)));
    float halfWidth = mercPerPx * 1.7;
    float edge = 1.0 - smoothstep(halfWidth, halfWidth + mercPerPx * 1.2, abs(sdMerc));
    vec3 areaColor = vec3(0.96, 0.58, 0.04);

    if (sdMerc > 0.0) {
      baseColor = mix(baseColor, vec3(0.05, 0.08, 0.14), 0.32);
    } else if (uAreaActive > 1.5) {
      baseColor = mix(baseColor, areaColor, 0.10);
    }
    baseColor = mix(baseColor, areaColor, edge * 0.95);
  }

  gl_FragColor = vec4(baseColor, 1.0);
}
`;

const POINTS_VERTEX_SHADER = /* glsl */ `
attribute float aElevNorm;
varying float vElevNorm;
uniform float uPointSize;

void main() {
  vElevNorm = aElevNorm;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(uPointSize, 9.0, 16.0);
  gl_Position = projectionMatrix * mvPosition;
}
`;

const POINTS_FRAGMENT_SHADER = /* glsl */ `
precision highp float;
varying float vElevNorm;

vec3 hypsoColor(float t) {
  float x = clamp(t, 0.0, 1.0);
  vec3 c0 = vec3(0.01, 0.52, 0.78);
  vec3 c1 = vec3(0.09, 0.64, 0.29);
  vec3 c2 = vec3(0.92, 0.70, 0.03);
  vec3 c3 = vec3(0.92, 0.35, 0.05);
  vec3 c4 = vec3(0.86, 0.15, 0.15);
  if (x < 0.25) return mix(c0, c1, x / 0.25);
  if (x < 0.50) return mix(c1, c2, (x - 0.25) / 0.25);
  if (x < 0.75) return mix(c2, c3, (x - 0.50) / 0.25);
  return mix(c3, c4, (x - 0.75) / 0.25);
}

void main() {
  vec2 c = gl_PointCoord - vec2(0.5);
  float r = length(c);
  if (r > 0.5) discard;
  vec3 col = hypsoColor(vElevNorm);
  if (r > 0.43) col = vec3(0.06, 0.09, 0.16);
  gl_FragColor = vec4(col, 0.96);
}
`;

function createSolarCellTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0f2757';
  ctx.fillRect(0, 0, 256, 256);

  // Outer aluminum frame
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 246, 246);

  // PV cell grid (6 x 4 cells)
  const cols = 6;
  const rows = 4;
  const pad = 12;
  const cellW = (256 - pad * 2) / cols;
  const cellH = (256 - pad * 2) / rows;
  ctx.strokeStyle = '#93c5fd';
  ctx.lineWidth = 2;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = pad + c * cellW;
      const y = pad + r * cellH;
      ctx.fillStyle = (r + c) % 2 === 0 ? '#17356e' : '#132d5e';
      ctx.fillRect(x + 2, y + 2, cellW - 4, cellH - 4);
      ctx.strokeRect(x + 2, y + 2, cellW - 4, cellH - 4);
      // Busbars
      ctx.fillStyle = 'rgba(203, 213, 225, 0.45)';
      ctx.fillRect(x + cellW * 0.33, y + 2, 1.5, cellH - 4);
      ctx.fillRect(x + cellW * 0.66, y + 2, 1.5, cellH - 4);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function SolarTerrainViewport(props: SolarTerrainViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [hudCamera, setHudCamera] = useState<{
    lat: number;
    lon: number;
    zoom: number;
    mPerPx: number;
    widthKm: number;
    heightKm: number;
  }>(() => ({
    lat: props.centerLat,
    lon: props.centerLon,
    zoom: props.zoom,
    mPerPx: metersPerPixelAtZoom(props.centerLat, props.zoom),
    widthKm: 18,
    heightKm: 10,
  }));
  const [hoverInfo, setHoverInfo] = useState<HoverSolarReadout | null>(null);
  const [areaHud, setAreaHud] = useState<{ screenX: number; screenY: number; text: string } | null>(
    null
  );
  const [hoveredGizmo, setHoveredGizmo] = useState<GizmoHandleKind | null>(null);
  const [dragHud, setDragHud] = useState<{
    screenX: number;
    screenY: number;
    label: string;
    value: string;
  } | null>(null);

  const propsRef = useRef(props);
  propsRef.current = props;

  const engineRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: MapControls;
    baker: GpuSolarBaker;
    tilesGroup: THREE.Group;
    pointsGroup: THREE.Group;
    markerGroup: THREE.Group;
    pvGroup: THREE.Group;
    pvGhostGroup: THREE.Group;
    sunBeaconGroup: THREE.Group;
    pvHitProxies: THREE.Mesh[];
    pvGizmoHitProxies: THREE.Mesh[];
    pvCellTex: THREE.CanvasTexture;
    originMercX: number;
    originMercY: number;
    originCosLat: number;
    tiles: Map<string, TileEntry>;
    textureCache: Map<string, THREE.Texture>;
    heightTex: THREE.DataTexture | null;
    dailySunTex: THREE.Texture | null;
    annualSunTex: THREE.Texture | null;
    dailyHoursGrid: { size: number; litHours: Float32Array; potHours: Float32Array } | null;
    annualHoursGrid: { size: number; annualHours: Float32Array } | null;
    lastDayBaked: number;
    lastTerrainId: string | null;
    annualBakeCancel: number;
    /** Terrain id the annual bake is currently running for (prevents restarts). */
    annualBakeTerrainId: string | null;
    /** Textures re-created from cached pixels (disposed when replaced). */
    dailyCachedTex: THREE.Texture | null;
    annualCachedTex: THREE.Texture | null;
    weatherSunTex: THREE.Texture | null;
    weatherGrid: { size: number; kwh: Float32Array } | null;
    weatherKey: string | null;
    weatherRange: [number, number];
    weatherBakeCancel: number;
    requestRender: () => void;
    clearDraftArea: () => void;
    rebuildElevationPoints: () => void;
    rebuildWeatherCells: () => void;
    rebuildPvArrays: () => void;
    rebuildPvGhost: () => void;
    updateSunBeacon: () => void;
    syncCameraFromState: (lat: number, lon: number, zoom: number, instant?: boolean) => void;
    setPitchTarget: (is3D: boolean) => void;
    zoomBy: (deltaZ: number) => void;
    resetNorth: () => void;
  } | null>(null);

  // Initialize Three.js once on mount
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Calculation-area drawing state (declared early: used by the render loop).
    let draftArea: MercatorBounds | null = null;
    let areaDragStart: { x: number; y: number } | null = null;

    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError(propsRef.current.t.webglErrorUnsupported);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setClearColor(0xe2e8f0, 1);
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError(propsRef.current.t.webglErrorLost);
    };
    const handleContextRestored = () => {
      setWebglError(null);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      38,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      20,
      2500000
    );

    // Three-point lighting for 3D PV array geometry
    const hemiLight = new THREE.HemisphereLight(0xf8fafc, 0x94a3b8, 1.35);
    scene.add(hemiLight);
    const sunKeyLight = new THREE.DirectionalLight(0xfffbeb, 1.9);
    sunKeyLight.position.set(1000, 2000, 1000);
    scene.add(sunKeyLight);

    const controls = new MapControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.screenSpacePanning = false;
    controls.minPolarAngle = 0.002;
    controls.maxPolarAngle = 1.22;
    controls.minDistance = 350;
    controls.maxDistance = 480000;
    controls.zoomSpeed = 1.15;
    controls.panSpeed = 1.05;
    controls.rotateSpeed = 0.75;
    // Two-finger touch is handled below (pinch = zoom, twist = rotate, parallel drag = tilt);
    // the built-in DOLLY_ROTATE mixed all three and felt inverted depending on the view angle.
    controls.touches.TWO = -1 as unknown as THREE.TOUCH;

    const baker = new GpuSolarBaker(256);
    const tilesGroup = new THREE.Group();
    const pointsGroup = new THREE.Group();
    const markerGroup = new THREE.Group();
    const pvGroup = new THREE.Group();
    const weatherCellsGroup = new THREE.Group();
    const pvGhostGroup = new THREE.Group();
    pvGhostGroup.visible = false;
    const sunBeaconGroup = new THREE.Group();

    scene.add(tilesGroup);
    scene.add(pointsGroup);
    scene.add(weatherCellsGroup);
    scene.add(pvGroup);
    scene.add(pvGhostGroup);
    scene.add(markerGroup);
    scene.add(sunBeaconGroup);

    const weatherLineMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.5 });
    const weatherLineActiveMat = new THREE.LineBasicMaterial({ color: 0x0891b2, transparent: true, opacity: 0.95 });

    const pvCellTex = createSolarCellTexture();

    // Selected point marker
    const markerRingGeo = new THREE.RingGeometry(24, 42, 32);
    markerRingGeo.rotateX(-Math.PI / 2);
    const markerRingMat = new THREE.MeshBasicMaterial({
      color: 0xec4899,
      side: THREE.DoubleSide,
      depthTest: false,
    });
    const markerRing = new THREE.Mesh(markerRingGeo, markerRingMat);
    markerRing.renderOrder = 20;

    const markerDotGeo = new THREE.CircleGeometry(18, 24);
    markerDotGeo.rotateX(-Math.PI / 2);
    const markerDotMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      depthTest: false,
    });
    const markerDot = new THREE.Mesh(markerDotGeo, markerDotMat);
    markerDot.renderOrder = 21;

    markerGroup.add(markerRing, markerDot);
    markerGroup.visible = false;

    // 3D Solar Sun Azimuth & Elevation Beacon (compass ring + sun orb + directional incoming arrow)
    const compassRingGeo = new THREE.RingGeometry(285, 300, 64);
    compassRingGeo.rotateX(-Math.PI / 2);
    const compassRingMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthTest: false,
    });
    const compassRing = new THREE.Mesh(compassRingGeo, compassRingMat);
    compassRing.renderOrder = 18;

    const northTickGeo = new THREE.PlaneGeometry(24, 52);
    northTickGeo.rotateX(-Math.PI / 2);
    const northTickMat = new THREE.MeshBasicMaterial({
      color: 0xe11d48,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthTest: false,
    });
    const northTick = new THREE.Mesh(northTickGeo, northTickMat);
    northTick.position.set(0, 2, -318);
    northTick.renderOrder = 19;

    const sunOrbGeo = new THREE.SphereGeometry(42, 20, 16);
    const sunOrbMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      depthTest: false,
    });
    const sunOrb = new THREE.Mesh(sunOrbGeo, sunOrbMat);
    sunOrb.renderOrder = 24;

    const sunHaloGeo = new THREE.RingGeometry(48, 66, 32);
    sunHaloGeo.rotateX(-Math.PI / 2);
    const sunHaloMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthTest: false,
    });
    const sunHalo = new THREE.Mesh(sunHaloGeo, sunHaloMat);
    sunHalo.renderOrder = 23;

    const sunBeamGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 200, -500),
    ]);
    const sunBeamMat = new THREE.LineBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.92,
      depthTest: false,
    });
    const sunBeamLine = new THREE.Line(sunBeamGeo, sunBeamMat);
    sunBeamLine.renderOrder = 22;

    const groundRayGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, -300),
    ]);
    const groundRayMat = new THREE.LineBasicMaterial({
      color: 0xd97706,
      transparent: true,
      opacity: 0.45,
      depthTest: false,
    });
    const groundRayLine = new THREE.Line(groundRayGeo, groundRayMat);
    groundRayLine.renderOrder = 19;

    const arrowConeGeo = new THREE.ConeGeometry(26, 70, 14);
    const arrowConeMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      depthTest: false,
    });
    const arrowCone = new THREE.Mesh(arrowConeGeo, arrowConeMat);
    arrowCone.renderOrder = 24;

    sunBeaconGroup.add(
      compassRing,
      northTick,
      sunOrb,
      sunHalo,
      sunBeamLine,
      groundRayLine,
      arrowCone
    );
    sunBeaconGroup.visible = false;

    const initMerc = latLonToMercator(propsRef.current.centerLat, propsRef.current.centerLon);
    const initCos = Math.cos((propsRef.current.centerLat * Math.PI) / 180);

    const tiles = new Map<string, TileEntry>();
    const textureCache = new Map<string, THREE.Texture>();

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let pitchTarget: number | null = null;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.ALREADY_SIGNALED;
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 12);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function zoomFromDistance(dist: number, cosLat: number, heightPx: number): number {
      const fovRad = (camera.fov * Math.PI) / 180;
      const spanMetersY = 2 * dist * Math.tan(fovRad / 2);
      const mPerPx = spanMetersY / Math.max(1, heightPx);
      const z = Math.log2((2 * MAX_MERC * cosLat) / (256 * mPerPx));
      return Math.max(4, Math.min(17, z));
    }

    function distanceFromZoom(z: number, lat: number, heightPx: number): number {
      const mPerPx = metersPerPixelAtZoom(lat, z);
      const spanMetersY = Math.max(200, heightPx) * mPerPx;
      const fovRad = (camera.fov * Math.PI) / 180;
      return spanMetersY / (2 * Math.tan(fovRad / 2));
    }

    function computeViewportMercBounds(): {
      lat: number;
      lon: number;
      zoom: number;
      pitchDeg: number;
      viewBoundsMerc: MercatorBounds;
    } {
      const eng = engineRef.current!;
      const targetMercX = eng.originMercX + controls.target.x / eng.originCosLat;
      const targetMercY = eng.originMercY - controls.target.z / eng.originCosLat;
      const { lat, lon } = mercatorToLatLon(targetMercX, targetMercY);

      const dist = camera.position.distanceTo(controls.target);
      const hPx = container ? container.clientHeight : 800;
      const wPx = container ? container.clientWidth : 1200;
      const zoom = zoomFromDistance(dist, eng.originCosLat, hPx);

      const mPerPx = metersPerPixelAtZoom(lat, zoom);
      const halfMercW = (wPx * 0.5 * mPerPx) / eng.originCosLat;
      const halfMercH = (hPx * 0.5 * mPerPx) / eng.originCosLat;

      const polar = controls.getPolarAngle();
      return {
        lat,
        lon,
        zoom,
        pitchDeg: (polar * 180) / Math.PI,
        viewBoundsMerc: {
          minX: targetMercX - halfMercW,
          maxX: targetMercX + halfMercW,
          minY: targetMercY - halfMercH,
          maxY: targetMercY + halfMercH,
        },
      };
    }

    function updateSunBeacon() {
      const eng = engineRef.current;
      if (!eng) return;

      const {
        terrain,
        selectedPoint,
        pvArrays,
        selectedArrayId,
        solarPosition,
        verticalExaggeration,
      } = propsRef.current;

      // Sync directional scene key light with actual sun vector
      const [se, sn, su] = solarPosition.sunDirENU;
      sunKeyLight.position.set(se * 3000, Math.max(400, su * 3000), -sn * 3000);

      // Anchor beacon to selected PV array, else selected terrain point, else terrain center if terrain loaded
      const activeArr = selectedArrayId
        ? pvArrays.find((a) => a.id === selectedArrayId)
        : undefined;

      let anchorMercX: number | null = null;
      let anchorMercY: number | null = null;
      if (activeArr) {
        anchorMercX = activeArr.mercX;
        anchorMercY = activeArr.mercY;
      } else if (selectedPoint) {
        anchorMercX = selectedPoint.mercX;
        anchorMercY = selectedPoint.mercY;
      } else if (terrain) {
        anchorMercX = (terrain.viewBoundsMerc.minX + terrain.viewBoundsMerc.maxX) * 0.5;
        anchorMercY = (terrain.viewBoundsMerc.minY + terrain.viewBoundsMerc.maxY) * 0.5;
      }

      if (anchorMercX === null || anchorMercY === null) {
        sunBeaconGroup.visible = false;
        return;
      }

      sunBeaconGroup.visible = true;
      const x = (anchorMercX - eng.originMercX) * eng.originCosLat;
      const z = -(anchorMercY - eng.originMercY) * eng.originCosLat;
      let y = 18;
      if (terrain) {
        const h = sampleTerrainElevation(terrain, anchorMercX, anchorMercY);
        y = (h - terrain.minElev) * verticalExaggeration + 18;
      }

      sunBeaconGroup.position.set(x, y, z);
      const dist = camera.position.distanceTo(controls.target);
      const scaleFactor = Math.max(0.55, dist / 7500);
      sunBeaconGroup.scale.setScalar(scaleFactor);

      if (su > 0.005) {
        sunOrb.visible = true;
        sunHalo.visible = true;
        sunBeamLine.visible = true;
        groundRayLine.visible = true;
        arrowCone.visible = true;

        const rayDist = 520;
        const sx = se * rayDist;
        const sy = su * rayDist;
        const sz = -sn * rayDist;

        sunOrb.position.set(sx, sy, sz);
        sunHalo.position.set(sx, sy, sz);

        const beamPos = sunBeamLine.geometry.getAttribute('position') as THREE.BufferAttribute;
        beamPos.setXYZ(0, sx, sy, sz);
        beamPos.setXYZ(1, se * 95, su * 95, -sn * 95);
        beamPos.needsUpdate = true;

        const gPos = groundRayLine.geometry.getAttribute('position') as THREE.BufferAttribute;
        gPos.setXYZ(0, se * 300, 1, -sn * 300);
        gPos.setXYZ(1, 0, 1, 0);
        gPos.needsUpdate = true;

        // Place cone arrowhead along incoming beam pointing toward anchor (0,0,0)
        arrowCone.position.set(se * 115, su * 115, -sn * 115);
        const dirToAnchor = new THREE.Vector3(-se, -su, sn).normalize();
        arrowCone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dirToAnchor);
      } else {
        sunOrb.visible = false;
        sunHalo.visible = false;
        sunBeamLine.visible = false;
        groundRayLine.visible = false;
        arrowCone.visible = false;
      }
    }

    function syncSlippyTiles() {
      const eng = engineRef.current;
      if (!eng) return;

      const {
        basemapStyle,
        terrain,
        solarPosition,
        solarOverlayMode,
        showLiveShadow,
        showCalcGrid,
        overlayOpacity,
        minAnalysisZoom,
      } = propsRef.current;

      const info = computeViewportMercBounds();
      const spanX = info.viewBoundsMerc.maxX - info.viewBoundsMerc.minX;
      const spanY = info.viewBoundsMerc.maxY - info.viewBoundsMerc.minY;
      const polar = controls.getPolarAngle();
      const isTilted3D = polar > 0.14;
      const basePadFrac = isTilted3D ? 0.28 : 0.14;

      const renderBoundsMerc: MercatorBounds = {
        minX: info.viewBoundsMerc.minX - spanX * basePadFrac,
        maxX: info.viewBoundsMerc.maxX + spanX * basePadFrac,
        minY: info.viewBoundsMerc.minY - spanY * basePadFrac,
        maxY: info.viewBoundsMerc.maxY + spanY * basePadFrac,
      };

      const dist = camera.position.distanceTo(controls.target);

      // In tilted 3D view, expand tile coverage across the actual perspective frustum
      // and mountains up to the horizon so distant peaks never vanish along 2D box edges.
      if (isTilted3D) {
        const maxHorizonM = Math.min(35000, Math.max(12000, dist * 14));
        const maxTerrainY = terrain
          ? Math.max(200, (terrain.maxElev - terrain.minElev) * propsRef.current.verticalExaggeration)
          : 0;

        const includeWorldPoint = (wx: number, wz: number) => {
          const dx = wx - controls.target.x;
          const dz = wz - controls.target.z;
          const len = Math.hypot(dx, dz);
          const clampedX = len > maxHorizonM ? controls.target.x + (dx / len) * maxHorizonM : wx;
          const clampedZ = len > maxHorizonM ? controls.target.z + (dz / len) * maxHorizonM : wz;
          const mx = eng.originMercX + clampedX / eng.originCosLat;
          const my = eng.originMercY - clampedZ / eng.originCosLat;
          if (mx < renderBoundsMerc.minX) renderBoundsMerc.minX = mx;
          if (mx > renderBoundsMerc.maxX) renderBoundsMerc.maxX = mx;
          if (my < renderBoundsMerc.minY) renderBoundsMerc.minY = my;
          if (my > renderBoundsMerc.maxY) renderBoundsMerc.maxY = my;
        };

        const rayOrigin = camera.position;
        const rayTarget = new THREE.Vector3();
        const nxSamples = [-1.18, -0.55, 0, 0.55, 1.18];
        const nySamples = [-1.08, -0.35, 0.15, 0.65, 1.05];

        for (const ny of nySamples) {
          for (const nx of nxSamples) {
            rayTarget.set(nx, ny, 0.5).unproject(camera);
            const dir = rayTarget.sub(rayOrigin).normalize();

            // Intersect ground (y=0) and peak canopy (y=maxTerrainY)
            for (const planeY of maxTerrainY > 10 ? [0, maxTerrainY] : [0]) {
              if (dir.y < -0.015) {
                const tPlane = (planeY - rayOrigin.y) / dir.y;
                if (tPlane > 0) {
                  includeWorldPoint(rayOrigin.x + dir.x * tPlane, rayOrigin.z + dir.z * tPlane);
                }
              }
            }

            // Shallow/horizon rays can hit tall distant mountain ridges above ground level
            if (dir.y > -0.25 && dir.y < 0.55) {
              const hLen = Math.hypot(dir.x, dir.z);
              if (hLen > 1e-4) {
                const hx = dir.x / hLen;
                const hz = dir.z / hLen;
                includeWorldPoint(rayOrigin.x + hx * maxHorizonM, rayOrigin.z + hz * maxHorizonM);
                includeWorldPoint(
                  rayOrigin.x + hx * Math.min(maxHorizonM, Math.max(dist * 4, 5000)),
                  rayOrigin.z + hz * Math.min(maxHorizonM, Math.max(dist * 4, 5000))
                );
              }
            }
          }
        }

        // Also ensure downloaded terrain bounds within 35 km remain visible in 3D view
        if (terrain) {
          const targetMercX = eng.originMercX + controls.target.x / eng.originCosLat;
          const targetMercY = eng.originMercY - controls.target.z / eng.originCosLat;
          const demCapMerc = 35000 / eng.originCosLat;
          renderBoundsMerc.minX = Math.min(
            renderBoundsMerc.minX,
            Math.max(terrain.boundsMerc.minX, targetMercX - demCapMerc)
          );
          renderBoundsMerc.maxX = Math.max(
            renderBoundsMerc.maxX,
            Math.min(terrain.boundsMerc.maxX, targetMercX + demCapMerc)
          );
          renderBoundsMerc.minY = Math.min(
            renderBoundsMerc.minY,
            Math.max(terrain.boundsMerc.minY, targetMercY - demCapMerc)
          );
          renderBoundsMerc.maxY = Math.max(
            renderBoundsMerc.maxY,
            Math.min(terrain.boundsMerc.maxY, targetMercY + demCapMerc)
          );
        }
      }

      const mercCap = MAX_MERC * 0.995;
      renderBoundsMerc.minX = Math.max(-mercCap, Math.min(mercCap, renderBoundsMerc.minX));
      renderBoundsMerc.maxX = Math.max(-mercCap, Math.min(mercCap, renderBoundsMerc.maxX));
      renderBoundsMerc.minY = Math.max(-mercCap, Math.min(mercCap, renderBoundsMerc.minY));
      renderBoundsMerc.maxY = Math.max(-mercCap, Math.min(mercCap, renderBoundsMerc.maxY));

      const idealZ = Math.max(4, Math.min(16, Math.round(info.zoom)));
      let baseZ = idealZ;
      let minT = mercatorToTileIndex(renderBoundsMerc.minX, renderBoundsMerc.maxY, baseZ);
      let maxT = mercatorToTileIndex(renderBoundsMerc.maxX, renderBoundsMerc.minY, baseZ);
      const minBaseZ = Math.max(4, idealZ - 5);
      while ((maxT.tx - minT.tx + 1) * (maxT.ty - minT.ty + 1) > 24 && baseZ > minBaseZ) {
        baseZ--;
        minT = mercatorToTileIndex(renderBoundsMerc.minX, renderBoundsMerc.maxY, baseZ);
        maxT = mercatorToTileIndex(renderBoundsMerc.maxX, renderBoundsMerc.minY, baseZ);
      }

      interface TileNode {
        z: number;
        tx: number;
        ty: number;
        boundsMerc: MercatorBounds;
        spanMeters: number;
        distMeters: number;
      }

      const boundsOverlap = (a: MercatorBounds, b: MercatorBounds) =>
        a.maxX >= b.minX && a.minX <= b.maxX && a.maxY >= b.minY && a.minY <= b.maxY;

      const makeNode = (z: number, tx: number, ty: number): TileNode => {
        const b = tileBoundsMercator(tx, ty, z);
        const minWx = (b.minX - eng.originMercX) * eng.originCosLat;
        const maxWx = (b.maxX - eng.originMercX) * eng.originCosLat;
        const minWz = -(b.maxY - eng.originMercY) * eng.originCosLat;
        const maxWz = -(b.minY - eng.originMercY) * eng.originCosLat;

        const cTargetX = Math.max(minWx, Math.min(maxWx, controls.target.x));
        const cTargetZ = Math.max(minWz, Math.min(maxWz, controls.target.z));
        const dTarget = Math.hypot(cTargetX - controls.target.x, cTargetZ - controls.target.z);

        const cCamX = Math.max(minWx, Math.min(maxWx, camera.position.x));
        const cCamZ = Math.max(minWz, Math.min(maxWz, camera.position.z));
        const dCam = Math.hypot(cCamX - camera.position.x, cCamZ - camera.position.z);

        return {
          z,
          tx,
          ty,
          boundsMerc: b,
          spanMeters: (b.maxX - b.minX) * eng.originCosLat,
          distMeters: Math.min(dTarget, dCam),
        };
      };

      const leafTiles: TileNode[] = [];
      for (let ty = minT.ty; ty <= maxT.ty; ty++) {
        for (let tx = minT.tx; tx <= maxT.tx; tx++) {
          const node = makeNode(baseZ, tx, ty);
          if (boundsOverlap(node.boundsMerc, renderBoundsMerc)) {
            leafTiles.push(node);
          }
        }
      }

      // Priority quadtree subdivision: crisp high-zoom tiles near camera/target,
      // smooth lower-LOD tiles out to distant mountain ridges without overlap or Z-fighting.
      const MAX_LEAF_TILES = 84;
      while (leafTiles.length + 3 <= MAX_LEAF_TILES) {
        let bestIdx = -1;
        let bestScore = Infinity;
        for (let i = 0; i < leafTiles.length; i++) {
          const n = leafTiles[i];
          if (n.z >= idealZ) continue;
          if (n.distMeters >= n.spanMeters * 1.45) continue;
          const score = n.distMeters / Math.max(1, n.spanMeters);
          if (score < bestScore) {
            bestScore = score;
            bestIdx = i;
          }
        }
        if (bestIdx === -1) break;

        const parent = leafTiles[bestIdx];
        leafTiles.splice(bestIdx, 1);
        const cz = parent.z + 1;
        for (let dy = 0; dy <= 1; dy++) {
          for (let dx = 0; dx <= 1; dx++) {
            const child = makeNode(cz, parent.tx * 2 + dx, parent.ty * 2 + dy);
            if (boundsOverlap(child.boundsMerc, renderBoundsMerc)) {
              leafTiles.push(child);
            }
          }
        }
      }

      const tileStyleKey = basemapStyle === 'osm_mono' ? 'osm' : basemapStyle;
      const neededKeys = new Set<string>();
      for (const node of leafTiles) {
        const tileZ = node.z;
        const tx = node.tx;
        const ty = node.ty;
        const key = `${tileStyleKey}:${tileZ}:${tx}:${ty}`;
        neededKeys.add(key);

        let entry = tiles.get(key);
        if (!entry) {
          const boundsMerc = node.boundsMerc;
          const wMeters = (boundsMerc.maxX - boundsMerc.minX) * eng.originCosLat;
          const hMeters = (boundsMerc.maxY - boundsMerc.minY) * eng.originCosLat;
          const centerX = ((boundsMerc.minX + boundsMerc.maxX) * 0.5 - eng.originMercX) * eng.originCosLat;
          const centerZ = -((boundsMerc.minY + boundsMerc.maxY) * 0.5 - eng.originMercY) * eng.originCosLat;

          const segs = terrain ? 48 : 1;
          const geo = new THREE.PlaneGeometry(wMeters, hMeters, segs, segs);
          geo.rotateX(-Math.PI / 2);

          const dummyTex = new THREE.DataTexture(new Uint8Array([226, 232, 240, 255]), 1, 1);
          dummyTex.needsUpdate = true;

          const dummyFloat = new THREE.DataTexture(new Float32Array([0]), 1, 1, THREE.RedFormat, THREE.FloatType);
          dummyFloat.needsUpdate = true;

          const mat = new THREE.ShaderMaterial({
            vertexShader: TILE_VERTEX_SHADER,
            fragmentShader: TILE_FRAGMENT_SHADER,
            uniforms: {
              uBasemapTex: { value: dummyTex },
              uBasemapUvTransform: { value: new THREE.Vector4(0, 0, 1, 1) },
              uHasBasemap: { value: 0 },
              uTileBoundsMerc: {
                value: new THREE.Vector4(
                  boundsMerc.minX,
                  boundsMerc.maxX,
                  boundsMerc.minY,
                  boundsMerc.maxY
                ),
              },
              uOriginMerc: { value: new THREE.Vector2(eng.originMercX, eng.originMercY) },
              uOriginCosLat: { value: eng.originCosLat },
              uHasTerrain: { value: 0 },
              uBaseElev: { value: 0 },
              uVertExag: { value: propsRef.current.verticalExaggeration },
              uHeightTex: { value: dummyFloat },
              uHeightTexSize: { value: new THREE.Vector2(1, 1) },
              uDemBoundsMerc: { value: new THREE.Vector4() },
              uCosLat: { value: eng.originCosLat },
              uViewBoundsMerc: { value: new THREE.Vector4() },
              uHasDailyTex: { value: 0 },
              uHasAnnualTex: { value: 0 },
              uDailySunTex: { value: dummyTex },
              uAnnualSunTex: { value: dummyTex },
              uHasWeatherTex: { value: 0 },
              uWeatherSunTex: { value: dummyTex },
              uWeatherRange: { value: new THREE.Vector2(0, 1) },
              uSunDirENU: { value: new THREE.Vector3(0, -1, 0.5) },
              uShowLiveShadow: { value: 0 },
              uSolarMode: { value: 0 },
              uOverlayOpacity: { value: 0.62 },
              uShowCalcGrid: { value: 0 },
              uCellSizeMeters: { value: 100 },
              uStepDistMeters: { value: 80 },
              uZoomActive: { value: 1 },
              uDesaturateBasemap: { value: basemapStyle === 'osm_mono' ? 1.0 : 0.0 },
              uAreaBoundsMerc: { value: new THREE.Vector4() },
              uAreaActive: { value: 0 },
            },
          });

          const mesh = new THREE.Mesh(geo, mat);
          mesh.position.set(centerX, 0, centerZ);
          mesh.frustumCulled = false;
          tilesGroup.add(mesh);

          entry = {
            key,
            mesh,
            material: mat,
            texture: null,
            boundsMerc,
            tileZoom: tileZ,
            tx,
            ty,
            disposed: false,
          };
          tiles.set(key, entry);

          const cachedTex = textureCache.get(key);
          if (cachedTex) {
            entry.texture = cachedTex;
            mat.uniforms.uBasemapTex.value = cachedTex;
            mat.uniforms.uBasemapUvTransform.value.set(0, 0, 1, 1);
            mat.uniforms.uHasBasemap.value = 1;
          } else {
            // Instant ancestor texture fallback while child PNG streams in
            for (let dz = 1; dz <= 4 && tileZ - dz >= 3; dz++) {
              const pz = tileZ - dz;
              const ptx = tx >> dz;
              const pty = ty >> dz;
              const pKey = `${tileStyleKey}:${pz}:${ptx}:${pty}`;
              const parentTex = textureCache.get(pKey);
              if (parentTex) {
                const count = 1 << dz;
                const scale = 1 / count;
                const subX = tx - (ptx << dz);
                const subY = ty - (pty << dz);
                const offX = subX * scale;
                const offY = (count - 1 - subY) * scale;
                mat.uniforms.uBasemapTex.value = parentTex;
                mat.uniforms.uBasemapUvTransform.value.set(offX, offY, scale, scale);
                mat.uniforms.uHasBasemap.value = 1;
                break;
              }
            }

            const loader = new THREE.TextureLoader();
            const onTileLoaded = (tex: THREE.Texture) => {
                if (entry!.disposed) {
                  tex.dispose();
                  return;
                }
                tex.colorSpace = THREE.SRGBColorSpace;
                tex.minFilter = THREE.LinearMipmapLinearFilter;
                tex.magFilter = THREE.LinearFilter;
                tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
                tex.wrapS = THREE.ClampToEdgeWrapping;
                tex.wrapT = THREE.ClampToEdgeWrapping;
                textureCache.set(key, tex);
                entry!.texture = tex;
                mat.uniforms.uBasemapTex.value = tex;
                mat.uniforms.uBasemapUvTransform.value.set(0, 0, 1, 1);
                mat.uniforms.uHasBasemap.value = 1;
                requestRender();
            };
            // Served from IndexedDB when cached; otherwise fetched once and stored.
            void getBasemapTileBlob(
              tileStyleKey,
              tileZ,
              tx,
              ty,
              () => entry!.disposed
            ).then((blob) => {
              if (!blob || entry!.disposed) return;
              const objectUrl = URL.createObjectURL(blob);
              loader.load(
                objectUrl,
                (tex) => {
                  URL.revokeObjectURL(objectUrl);
                  onTileLoaded(tex);
                },
                undefined,
                () => {
                  URL.revokeObjectURL(objectUrl);
                }
              );
            });
          }
        }
      }

      for (const [key, entry] of tiles.entries()) {
        if (!neededKeys.has(key)) {
          entry.disposed = true;
          tilesGroup.remove(entry.mesh);
          entry.mesh.geometry.dispose();
          entry.material.dispose();
          tiles.delete(key);
        }
      }

      const zoomOk = info.zoom >= minAnalysisZoom ? 1.0 : 0.0;
      const modeInt = solarOverlayMode === 'daily' ? 1 : solarOverlayMode === 'annual' ? 2 : solarOverlayMode === 'weather' ? 3 : 0;

      for (const entry of tiles.values()) {
        const u = entry.material.uniforms;
        u.uVertExag.value = propsRef.current.verticalExaggeration;
        u.uSunDirENU.value.set(
          solarPosition.sunDirENU[0],
          solarPosition.sunDirENU[1],
          solarPosition.sunDirENU[2]
        );
        u.uShowLiveShadow.value = showLiveShadow && terrain ? 1.0 : 0.0;
        u.uSolarMode.value = terrain ? modeInt : 0;
        u.uOverlayOpacity.value = overlayOpacity;
        u.uShowCalcGrid.value = showCalcGrid ? 1.0 : 0.0;
        u.uCellSizeMeters.value = terrain ? terrain.cellSizeMeters : 100;
        u.uZoomActive.value = zoomOk;
        u.uDesaturateBasemap.value = basemapStyle === 'osm_mono' ? 1.0 : 0.0;

        const areaBounds = draftArea ?? propsRef.current.areaBounds;
        if (areaBounds) {
          u.uAreaBoundsMerc.value.set(
            areaBounds.minX,
            areaBounds.maxX,
            areaBounds.minY,
            areaBounds.maxY
          );
          u.uAreaActive.value = areaDragStart ? 2.0 : 1.0;
        } else {
          u.uAreaActive.value = 0.0;
        }

        if (terrain && eng.heightTex) {
          u.uHasTerrain.value = 1.0;
          u.uBaseElev.value = terrain.minElev;
          u.uHeightTex.value = eng.heightTex;
          u.uHeightTexSize.value.set(terrain.gridWidth, terrain.gridHeight);
          u.uDemBoundsMerc.value.set(
            terrain.boundsMerc.minX,
            terrain.boundsMerc.maxX,
            terrain.boundsMerc.minY,
            terrain.boundsMerc.maxY
          );
          u.uCosLat.value = terrain.cosLat;
          u.uViewBoundsMerc.value.set(
            terrain.viewBoundsMerc.minX,
            terrain.viewBoundsMerc.maxX,
            terrain.viewBoundsMerc.minY,
            terrain.viewBoundsMerc.maxY
          );
          u.uStepDistMeters.value = Math.max(40, terrain.metersPerSample * 1.1);
          u.uHasDailyTex.value = eng.dailySunTex ? 1.0 : 0.0;
          if (eng.dailySunTex) u.uDailySunTex.value = eng.dailySunTex;
          u.uHasAnnualTex.value = eng.annualSunTex ? 1.0 : 0.0;
          if (eng.annualSunTex) u.uAnnualSunTex.value = eng.annualSunTex;
          u.uHasWeatherTex.value = eng.weatherSunTex ? 1.0 : 0.0;
          if (eng.weatherSunTex) u.uWeatherSunTex.value = eng.weatherSunTex;
          u.uWeatherRange.value.set(eng.weatherRange[0], eng.weatherRange[1]);
        } else {
          u.uHasTerrain.value = 0.0;
        }
      }

      const ptSize = Math.max(9.5, Math.min(15.5, 8.0 + (info.zoom - 10.0) * 1.45));
      for (const child of eng.pointsGroup.children) {
        const pts = child as THREE.Points;
        const mat = pts.material as THREE.ShaderMaterial;
        if (mat.uniforms?.uPointSize) {
          mat.uniforms.uPointSize.value = ptSize;
        }
      }

      // Adapt scale of 3D PV array assemblies, ghost, & beacon subtly with camera zoom
      const pvScale = Math.max(1.0, dist / 1450);
      for (const arrGroup of eng.pvGroup.children) {
        arrGroup.scale.setScalar(pvScale);
      }
      eng.pvGhostGroup.scale.setScalar(pvScale);

      updateSunBeacon();
    }

    propsRef.current.registerCapture?.(() => {
      try {
        camera.updateMatrixWorld();
        renderer.render(scene, camera);
        return renderer.domElement.toDataURL('image/jpeg', 0.88);
      } catch {
        return null;
      }
    });

    function requestRender() {
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        renderDirty = false;
        if (pitchTarget !== null) {
          const curPolar = controls.getPolarAngle();
          const diff = pitchTarget - curPolar;
          if (Math.abs(diff) < 0.004) {
            pitchTarget = null;
          } else {
            const nextPolar = curPolar + diff * 0.2;
            const offset = camera.position.clone().sub(controls.target);
            const sph = new THREE.Spherical().setFromVector3(offset);
            sph.phi = Math.max(0.002, Math.min(1.22, nextPolar));
            offset.setFromSpherical(sph);
            camera.position.copy(controls.target).add(offset);
            renderDirty = true;
          }
        }

        // Keep orbit target on terrain surface & prevent camera from dipping below slopes in 3D
        const curEng = engineRef.current;
        const curTerrain = propsRef.current.terrain;
        if (curEng && curTerrain) {
          const vExag = propsRef.current.verticalExaggeration;
          const tMercX = curEng.originMercX + controls.target.x / curEng.originCosLat;
          const tMercY = curEng.originMercY - controls.target.z / curEng.originCosLat;
          let targetGroundY = 0;
          if (
            tMercX >= curTerrain.boundsMerc.minX &&
            tMercX <= curTerrain.boundsMerc.maxX &&
            tMercY >= curTerrain.boundsMerc.minY &&
            tMercY <= curTerrain.boundsMerc.maxY
          ) {
            targetGroundY =
              (sampleTerrainElevation(curTerrain, tMercX, tMercY) - curTerrain.minElev) * vExag;
          }
          const dy = targetGroundY - controls.target.y;
          if (Math.abs(dy) > 0.5) {
            const stepY = Math.abs(dy) < 2 ? dy : dy * 0.38;
            controls.target.y += stepY;
            camera.position.y += stepY;
            if (Math.abs(dy - stepY) > 1.0) {
              renderDirty = true;
            }
          }

          const cMercX = curEng.originMercX + camera.position.x / curEng.originCosLat;
          const cMercY = curEng.originMercY - camera.position.z / curEng.originCosLat;
          if (
            cMercX >= curTerrain.boundsMerc.minX &&
            cMercX <= curTerrain.boundsMerc.maxX &&
            cMercY >= curTerrain.boundsMerc.minY &&
            cMercY <= curTerrain.boundsMerc.maxY
          ) {
            const camGroundY =
              (sampleTerrainElevation(curTerrain, cMercX, cMercY) - curTerrain.minElev) * vExag;
            const minCamY = camGroundY + 35;
            if (camera.position.y < minCamY) {
              camera.position.y = minCamY;
            }
          }
        } else if (!curTerrain && Math.abs(controls.target.y) > 0.5) {
          const resetY = controls.target.y;
          controls.target.y = 0;
          camera.position.y -= resetY;
        }

        controls.update();
        camera.updateMatrixWorld();
        syncSlippyTiles();
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (renderDirty) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    /** Light outlines of the cached 1 km weather cells, draped over the terrain. */
    function rebuildWeatherCells() {
      const eng = engineRef.current;
      if (!eng) return;
      while (weatherCellsGroup.children.length > 0) {
        const child = weatherCellsGroup.children[0] as THREE.Line;
        weatherCellsGroup.remove(child);
        child.geometry.dispose();
      }
      const { terrain, verticalExaggeration, weatherCells } = propsRef.current;
      if (!weatherCells || weatherCells.length === 0) {
        requestRender();
        return;
      }
      const SEG = 24;
      const heightAt = (mx: number, my: number): number => {
        if (!terrain) return 6;
        const b = terrain.boundsMerc;
        if (mx < b.minX || mx > b.maxX || my < b.minY || my > b.maxY) return 6;
        return (sampleTerrainElevation(terrain, mx, my) - terrain.minElev) * verticalExaggeration + 14;
      };
      for (const cell of weatherCells) {
        const pts: number[] = [];
        const push = (lat: number, lon: number) => {
          const m = latLonToMercator(lat, lon);
          pts.push((m.x - eng.originMercX) * eng.originCosLat, heightAt(m.x, m.y), -(m.y - eng.originMercY) * eng.originCosLat);
        };
        for (let k = 0; k < SEG; k++) push(cell.lat0, cell.lon0 + ((cell.lon1 - cell.lon0) * k) / SEG);
        for (let k = 0; k < SEG; k++) push(cell.lat0 + ((cell.lat1 - cell.lat0) * k) / SEG, cell.lon1);
        for (let k = 0; k < SEG; k++) push(cell.lat1, cell.lon1 - ((cell.lon1 - cell.lon0) * k) / SEG);
        for (let k = 0; k < SEG; k++) push(cell.lat1 - ((cell.lat1 - cell.lat0) * k) / SEG, cell.lon0);
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3));
        const mat = cell.active ? weatherLineActiveMat : weatherLineMat;
        weatherCellsGroup.add(new THREE.LineLoop(geo, mat));
      }
      requestRender();
    }

    function rebuildElevationPoints() {
      const eng = engineRef.current;
      if (!eng) return;

      while (eng.pointsGroup.children.length > 0) {
        const child = eng.pointsGroup.children[0] as THREE.Points;
        eng.pointsGroup.remove(child);
        child.geometry.dispose();
        (child.material as THREE.Material).dispose();
      }

      const { terrain, showElevationPoints, verticalExaggeration } = propsRef.current;
      if (!terrain || !showElevationPoints) {
        return;
      }

      const vb = terrain.viewBoundsMerc;
      const spanMetersX = (vb.maxX - vb.minX) * terrain.cosLat;
      const spanMetersY = (vb.maxY - vb.minY) * terrain.cosLat;
      const stepM = Math.max(terrain.cellSizeMeters, Math.sqrt((spanMetersX * spanMetersY) / 3600));
      const cols = Math.max(8, Math.min(84, Math.floor(spanMetersX / stepM)));
      const rows = Math.max(8, Math.min(60, Math.floor(spanMetersY / stepM)));
      const count = cols * rows;

      const positions = new Float32Array(count * 3);
      const elevNorms = new Float32Array(count);
      const elevRange = Math.max(1, terrain.maxElev - terrain.minElev);

      let idx = 0;
      for (let r = 0; r < rows; r++) {
        const fy = (r + 0.5) / rows;
        const my = vb.minY + fy * (vb.maxY - vb.minY);
        for (let c = 0; c < cols; c++) {
          const fx = (c + 0.5) / cols;
          const mx = vb.minX + fx * (vb.maxX - vb.minX);
          const h = sampleTerrainElevation(terrain, mx, my);

          const x = (mx - eng.originMercX) * eng.originCosLat;
          const z = -(my - eng.originMercY) * eng.originCosLat;
          const y = (h - terrain.minElev) * verticalExaggeration + 32;

          positions[idx * 3] = x;
          positions[idx * 3 + 1] = y;
          positions[idx * 3 + 2] = z;
          elevNorms[idx] = (h - terrain.minElev) / elevRange;
          idx++;
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.setAttribute('aElevNorm', new THREE.BufferAttribute(elevNorms, 1));

      const camInfo = computeViewportMercBounds();
      const ptSize = Math.max(9.5, Math.min(15.5, 8.0 + (camInfo.zoom - 10.0) * 1.45));

      const mat = new THREE.ShaderMaterial({
        vertexShader: POINTS_VERTEX_SHADER,
        fragmentShader: POINTS_FRAGMENT_SHADER,
        uniforms: {
          uPointSize: { value: ptSize },
        },
        transparent: true,
        depthTest: false,
      });

      const points = new THREE.Points(geo, mat);
      points.renderOrder = 15;
      points.frustumCulled = false;
      eng.pointsGroup.add(points);
    }

    function disposeGroupChildren(group: THREE.Group) {
      while (group.children.length > 0) {
        const child = group.children[0];
        group.remove(child);
        child.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (mesh.geometry) mesh.geometry.dispose();
          if (mesh.material) {
            if (Array.isArray(mesh.material)) {
              mesh.material.forEach((m) => m.dispose());
            } else {
              (mesh.material as THREE.Material).dispose();
            }
          }
        });
      }
    }

    function rebuildPvGhost() {
      const eng = engineRef.current;
      if (!eng) return;

      disposeGroupChildren(eng.pvGhostGroup);
      const { isPlacingPv, pvGhostTemplate } = propsRef.current;
      if (!isPlacingPv) {
        eng.pvGhostGroup.visible = false;
        return;
      }

      const spanW = Math.max(12, pvGhostTemplate.panelCols * 3.4);
      const spanD = Math.max(8, pvGhostTemplate.panelRows * 3.8);
      const ringRadius = Math.max(spanW, spanD) * 0.72;
      const mastH = Math.max(2.5, pvGhostTemplate.heightAboveGroundM * 1.4);

      const haloGeo = new THREE.RingGeometry(ringRadius, ringRadius + 3.5, 32);
      haloGeo.rotateX(-Math.PI / 2);
      const haloMat = new THREE.MeshBasicMaterial({
        color: 0x0ea5e9,
        transparent: true,
        opacity: 0.75,
        side: THREE.DoubleSide,
        depthTest: false,
      });
      const haloMesh = new THREE.Mesh(haloGeo, haloMat);
      haloMesh.position.y = 1.2;
      haloMesh.renderOrder = 25;
      eng.pvGhostGroup.add(haloMesh);

      const mastGeo = new THREE.CylinderGeometry(1.1, 1.4, mastH, 10);
      const mastMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.55,
      });
      const mast = new THREE.Mesh(mastGeo, mastMat);
      mast.position.y = 1.5 + mastH * 0.5;
      eng.pvGhostGroup.add(mast);

      const yawPivot = new THREE.Group();
      yawPivot.position.y = 1.5 + mastH;
      yawPivot.rotation.y = -(pvGhostTemplate.azimuthDeg * Math.PI) / 180;

      const dirConeGeo = new THREE.ConeGeometry(3.4, 8.0, 4);
      dirConeGeo.rotateX(-Math.PI / 2);
      const dirConeMat = new THREE.MeshBasicMaterial({
        color: 0x0ea5e9,
        transparent: true,
        opacity: 0.85,
        depthTest: false,
      });
      const dirCone = new THREE.Mesh(dirConeGeo, dirConeMat);
      dirCone.position.set(0, -(1.5 + mastH) + 2.5, -(ringRadius + 6));
      dirCone.renderOrder = 25;
      yawPivot.add(dirCone);

      const tiltPivot = new THREE.Group();
      tiltPivot.rotation.x = -(pvGhostTemplate.tiltDeg * Math.PI) / 180;

      const isGhostBifacial = (getPanelModel(pvGhostTemplate.panelType).params.bifaciality?.value ?? 0) > 0;
      const ghostFaceGeo = new THREE.BoxGeometry(spanW, isGhostBifacial ? 0.75 : 1.2, spanD);
      const ghostFaceMat = new THREE.MeshBasicMaterial({
        color: isGhostBifacial ? 0x06b6d4 : 0x38bdf8,
        transparent: true,
        opacity: isGhostBifacial ? 0.45 : 0.52,
        depthWrite: false,
      });
      const ghostFace = new THREE.Mesh(ghostFaceGeo, ghostFaceMat);
      tiltPivot.add(ghostFace);

      yawPivot.add(tiltPivot);
      eng.pvGhostGroup.add(yawPivot);

      const dist = camera.position.distanceTo(controls.target);
      eng.pvGhostGroup.scale.setScalar(Math.max(1.0, dist / 1450));
    }

    function rebuildPvArrays() {
      const eng = engineRef.current;
      if (!eng) return;

      disposeGroupChildren(eng.pvGroup);
      eng.pvHitProxies = [];
      eng.pvGizmoHitProxies = [];

      const { pvArrays, selectedArrayId, terrain, verticalExaggeration, isPlacingPv } =
        propsRef.current;
      if (pvArrays.length === 0) return;

      const dist = camera.position.distanceTo(controls.target);
      const pvScale = Math.max(1.0, dist / 1450);

      for (const arr of pvArrays) {
        const isSelected = arr.id === selectedArrayId && !isPlacingPv;
        const arrGroup = new THREE.Group();
        const x = (arr.mercX - eng.originMercX) * eng.originCosLat;
        const z = -(arr.mercY - eng.originMercY) * eng.originCosLat;
        let groundY = 0;
        if (terrain) {
          const h = sampleTerrainElevation(terrain, arr.mercX, arr.mercY);
          groundY = (h - terrain.minElev) * verticalExaggeration;
        }
        arrGroup.position.set(x, groundY + 4, z);
        arrGroup.scale.setScalar(pvScale);

        const accentHex = new THREE.Color(arr.color).getHex();

        // 1. Ground selection halo & plinth base
        const spanW = Math.max(12, arr.panelCols * 3.4);
        const spanD = Math.max(8, arr.panelRows * 3.8);
        const ringRadius = Math.max(spanW, spanD) * 0.72;

        const haloGeo = new THREE.RingGeometry(
          ringRadius,
          ringRadius + (isSelected ? 4.2 : 2.5),
          32
        );
        haloGeo.rotateX(-Math.PI / 2);
        const haloMat = new THREE.MeshBasicMaterial({
          color: accentHex,
          transparent: true,
          opacity: isSelected ? 0.95 : 0.65,
          side: THREE.DoubleSide,
          depthTest: false,
        });
        const haloMesh = new THREE.Mesh(haloGeo, haloMat);
        haloMesh.position.y = 1.2;
        haloMesh.renderOrder = 16;
        arrGroup.add(haloMesh);

        // Concrete plinth anchored at ground center
        const plinthGeo = new THREE.CylinderGeometry(spanW * 0.25, spanW * 0.3, 2.2, 12);
        const plinthMat = new THREE.MeshStandardMaterial({
          color: 0x64748b,
          roughness: 0.85,
          metalness: 0.1,
        });
        const plinth = new THREE.Mesh(plinthGeo, plinthMat);
        plinth.position.y = 1.1;
        arrGroup.add(plinth);

        // 2. Vertical anodized mast reflecting mounting heightAboveGroundM
        const mastH = Math.max(2.5, arr.heightAboveGroundM * 1.4);
        const mastGeo = new THREE.CylinderGeometry(1.1, 1.4, mastH, 10);
        const mastMat = new THREE.MeshStandardMaterial({
          color: 0xcbd5e1,
          roughness: 0.35,
          metalness: 0.72,
        });
        const mast = new THREE.Mesh(mastGeo, mastMat);
        mast.position.y = 2.0 + mastH * 0.5;
        arrGroup.add(mast);

        // 3. Pivot group rotated by array azimuthDeg (0 = North/-Z, 90 = East/+X, 180 = South/+Z)
        const yawPivot = new THREE.Group();
        yawPivot.position.y = 2.0 + mastH;
        const azRad = (arr.azimuthDeg * Math.PI) / 180;
        yawPivot.rotation.y = -azRad;

        // Ground direction pointer triangle pointing toward facing azimuth
        const dirConeGeo = new THREE.ConeGeometry(3.2, 7.5, 4);
        dirConeGeo.rotateX(-Math.PI / 2);
        const dirConeMat = new THREE.MeshBasicMaterial({
          color: accentHex,
          depthTest: false,
        });
        const dirCone = new THREE.Mesh(dirConeGeo, dirConeMat);
        dirCone.position.set(0, -(2.0 + mastH) + 2.5, -(ringRadius + 5.5));
        dirCone.renderOrder = 17;
        yawPivot.add(dirCone);

        // 4. Tilted panel rack group (tilted forward toward facing azimuth -Z)
        const tiltPivot = new THREE.Group();
        const tiltRad = (arr.tiltDeg * Math.PI) / 180;
        tiltPivot.rotation.x = -tiltRad;

        const panelModel = getPanelModel(arr.panelType);
        const isBifacial =
          (arr.panelParams?.bifaciality ?? panelModel.params.bifaciality?.value ?? 0) > 0;
        // Optional accent colour from the model file (visual.color), e.g. teal for HJT.
        const modelColor = panelModel.visual?.color
          ? parseInt(panelModel.visual.color.slice(1), 16)
          : null;
        // Tinted look for the HJT preset and for any user model that defines an accent colour.
        const isHjt =
          modelColor !== null && (!panelModel.builtin || panelModel.id === 'bifacial_hjt');

        const frameGeo = new THREE.BoxGeometry(spanW + 1.2, isBifacial ? 0.85 : 1.2, spanD + 1.2);
        const frameMat = new THREE.MeshStandardMaterial({
          color: isSelected
            ? 0xf8fafc
            : isHjt
            ? (modelColor as number)
            : isBifacial
            ? 0x475569
            : 0x94a3b8,
          roughness: isBifacial ? 0.18 : 0.32,
          metalness: isBifacial ? 0.65 : 0.75,
          transparent: isBifacial,
          opacity: isBifacial ? 0.82 : 1,
        });
        const frameMesh = new THREE.Mesh(frameGeo, frameMat);
        tiltPivot.add(frameMesh);

        const panelFaceGeo = new THREE.PlaneGeometry(spanW, spanD);
        panelFaceGeo.rotateX(-Math.PI / 2);
        const panelFaceMat = new THREE.MeshStandardMaterial({
          map: eng.pvCellTex,
          roughness: 0.2,
          metalness: 0.3,
          emissive: isSelected ? accentHex : isHjt ? (modelColor as number) : 0x0b1e42,
          emissiveIntensity: isSelected ? 0.22 : isBifacial ? 0.14 : 0.08,
        });
        const panelFace = new THREE.Mesh(panelFaceGeo, panelFaceMat);
        panelFace.position.y = isBifacial ? 0.56 : 0.72;
        tiltPivot.add(panelFace);

        if (isBifacial) {
          const rearFaceGeo = new THREE.PlaneGeometry(spanW, spanD);
          rearFaceGeo.rotateX(Math.PI / 2);
          const rearFaceMat = new THREE.MeshStandardMaterial({
            map: eng.pvCellTex,
            roughness: 0.22,
            metalness: 0.35,
            emissive: isSelected ? accentHex : (modelColor ?? 0x0e7490),
            emissiveIntensity: isSelected ? 0.18 : 0.12,
          });
          const rearFace = new THREE.Mesh(rearFaceGeo, rearFaceMat);
          rearFace.position.y = -0.56;
          tiltPivot.add(rearFace);
        }

        const railGeo = new THREE.BoxGeometry(spanW * 0.88, 1.5, 1.4);
        const railMat = new THREE.MeshStandardMaterial({
          color: 0x475569,
          roughness: 0.5,
          metalness: 0.6,
        });
        const rail = new THREE.Mesh(railGeo, railMat);
        rail.position.y = -0.85;
        tiltPivot.add(rail);

        // Sims-style Interactive Gizmo Handles when this array is selected
        if (isSelected) {
          // A) AZIMUTH ROTATION RING + DRAGGABLE KNOB
          const orbitRadius = ringRadius + 14;
          const orbitGeo = new THREE.RingGeometry(orbitRadius - 1.0, orbitRadius + 1.0, 48);
          orbitGeo.rotateX(-Math.PI / 2);
          const orbitMat = new THREE.MeshBasicMaterial({
            color: 0x06b6d4,
            transparent: true,
            opacity: 0.88,
            side: THREE.DoubleSide,
            depthTest: false,
          });
          const orbitRing = new THREE.Mesh(orbitGeo, orbitMat);
          orbitRing.position.y = -(2.0 + mastH) + 2.2;
          orbitRing.renderOrder = 22;
          yawPivot.add(orbitRing);

          const rotKnobGeo = new THREE.SphereGeometry(4.0, 16, 12);
          const rotKnobMat = new THREE.MeshBasicMaterial({
            color: 0x06b6d4,
            depthTest: false,
          });
          const rotKnob = new THREE.Mesh(rotKnobGeo, rotKnobMat);
          rotKnob.position.set(0, -(2.0 + mastH) + 3.2, -orbitRadius);
          rotKnob.renderOrder = 26;
          yawPivot.add(rotKnob);

          const rotHitGeo = new THREE.SphereGeometry(8.5, 12, 10);
          const rotHitMat = new THREE.MeshBasicMaterial({ visible: false });
          const rotHit = new THREE.Mesh(rotHitGeo, rotHitMat);
          rotHit.position.copy(rotKnob.position);
          rotHit.userData = { pvArrayId: arr.id, gizmoKind: 'azimuth' as GizmoHandleKind };
          yawPivot.add(rotHit);
          eng.pvGizmoHitProxies.push(rotHit);

          // B) HEIGHT VERTICAL STEM + UP/DOWN HANDLE ABOVE MAST
          const stemLen = 16;
          const stemGeo = new THREE.CylinderGeometry(0.7, 0.7, stemLen, 8);
          const stemMat = new THREE.MeshBasicMaterial({
            color: 0x3b82f6,
            depthTest: false,
          });
          const stem = new THREE.Mesh(stemGeo, stemMat);
          stem.position.set(0, 2.0 + mastH + stemLen * 0.5, 0);
          stem.renderOrder = 23;
          arrGroup.add(stem);

          const heightKnobGeo = new THREE.ConeGeometry(3.4, 7.0, 12);
          const heightKnobMat = new THREE.MeshBasicMaterial({
            color: 0x2563eb,
            depthTest: false,
          });
          const heightKnob = new THREE.Mesh(heightKnobGeo, heightKnobMat);
          heightKnob.position.set(0, 2.0 + mastH + stemLen + 2.0, 0);
          heightKnob.renderOrder = 26;
          arrGroup.add(heightKnob);

          const heightHitGeo = new THREE.SphereGeometry(8.0, 12, 10);
          const heightHitMat = new THREE.MeshBasicMaterial({ visible: false });
          const heightHit = new THREE.Mesh(heightHitGeo, heightHitMat);
          heightHit.position.copy(heightKnob.position);
          heightHit.userData = { pvArrayId: arr.id, gizmoKind: 'height' as GizmoHandleKind };
          arrGroup.add(heightHit);
          eng.pvGizmoHitProxies.push(heightHit);

          // C) TILT KNOB ATTACHED TO RAISED BACK EDGE OF TILTED PANEL RACK
          const tiltArmGeo = new THREE.CylinderGeometry(0.55, 0.55, 5.5, 8);
          tiltArmGeo.rotateZ(Math.PI / 2);
          const tiltArmMat = new THREE.MeshBasicMaterial({
            color: 0xec4899,
            depthTest: false,
          });
          const tiltArm = new THREE.Mesh(tiltArmGeo, tiltArmMat);
          tiltArm.position.set(spanW * 0.5 + 3.0, 1.0, spanD * 0.35);
          tiltArm.renderOrder = 23;
          tiltPivot.add(tiltArm);

          const tiltKnobGeo = new THREE.SphereGeometry(3.6, 14, 12);
          const tiltKnobMat = new THREE.MeshBasicMaterial({
            color: 0xec4899,
            depthTest: false,
          });
          const tiltKnob = new THREE.Mesh(tiltKnobGeo, tiltKnobMat);
          tiltKnob.position.set(spanW * 0.5 + 6.0, 1.0, spanD * 0.35);
          tiltKnob.renderOrder = 26;
          tiltPivot.add(tiltKnob);

          const tiltHitGeo = new THREE.SphereGeometry(8.0, 12, 10);
          const tiltHitMat = new THREE.MeshBasicMaterial({ visible: false });
          const tiltHit = new THREE.Mesh(tiltHitGeo, tiltHitMat);
          tiltHit.position.copy(tiltKnob.position);
          tiltHit.userData = { pvArrayId: arr.id, gizmoKind: 'tilt' as GizmoHandleKind };
          tiltPivot.add(tiltHit);
          eng.pvGizmoHitProxies.push(tiltHit);

          // D) MOVE GROUND BASE RING HIT PROXY (drag body/base to slide across map)
          const moveHitGeo = new THREE.CylinderGeometry(ringRadius + 5, ringRadius + 5, 7, 16);
          const moveHitMat = new THREE.MeshBasicMaterial({ visible: false });
          const moveHit = new THREE.Mesh(moveHitGeo, moveHitMat);
          moveHit.position.y = 3.5;
          moveHit.userData = { pvArrayId: arr.id, gizmoKind: 'move' as GizmoHandleKind };
          arrGroup.add(moveHit);
          eng.pvGizmoHitProxies.push(moveHit);
        }

        yawPivot.add(tiltPivot);
        arrGroup.add(yawPivot);

        // Selection hit proxy for clicking any unselected array
        const hitGeo = new THREE.CylinderGeometry(
          ringRadius + 6,
          ringRadius + 6,
          Math.max(14, mastH + 16),
          12
        );
        const hitMat = new THREE.MeshBasicMaterial({ visible: false });
        const hitMesh = new THREE.Mesh(hitGeo, hitMat);
        hitMesh.position.y = Math.max(6, mastH * 0.5);
        hitMesh.userData.pvArrayId = arr.id;
        arrGroup.add(hitMesh);
        eng.pvHitProxies.push(hitMesh);

        eng.pvGroup.add(arrGroup);
      }
    }

    function syncCameraFromState(lat: number, lon: number, z: number, instant = false) {
      const eng = engineRef.current;
      if (!eng) return;
      const merc = latLonToMercator(lat, lon);
      eng.originMercX = merc.x;
      eng.originMercY = merc.y;
      eng.originCosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));

      for (const entry of tiles.values()) {
        entry.disposed = true;
        tilesGroup.remove(entry.mesh);
        entry.mesh.geometry.dispose();
        entry.material.dispose();
      }
      tiles.clear();

      const hPx = container ? container.clientHeight : 800;
      const dist = distanceFromZoom(z, lat, hPx);
      const polar = propsRef.current.viewMode3D ? 0.85 : 0.002;
      controls.target.set(0, 0, 0);
      camera.position.set(0, Math.cos(polar) * dist, Math.sin(polar) * dist);
      controls.update();

      if (instant) {
        syncSlippyTiles();
        renderer.render(scene, camera);
      }
      eng.rebuildElevationPoints();
      eng.rebuildPvArrays();
      requestRender();
      const camInfo = computeViewportMercBounds();
      setHudCamera({
        lat: camInfo.lat,
        lon: camInfo.lon,
        zoom: camInfo.zoom,
        mPerPx: metersPerPixelAtZoom(camInfo.lat, camInfo.zoom),
        widthKm: ((camInfo.viewBoundsMerc.maxX - camInfo.viewBoundsMerc.minX) * eng.originCosLat) / 1000,
        heightKm: ((camInfo.viewBoundsMerc.maxY - camInfo.viewBoundsMerc.minY) * eng.originCosLat) / 1000,
      });
      propsRef.current.onCameraChange(camInfo);
    }

    function notifyCamera() {
      const camInfo = computeViewportMercBounds();
      const eng = engineRef.current;
      if (eng) {
        setHudCamera({
          lat: camInfo.lat,
          lon: camInfo.lon,
          zoom: camInfo.zoom,
          mPerPx: metersPerPixelAtZoom(camInfo.lat, camInfo.zoom),
          widthKm: ((camInfo.viewBoundsMerc.maxX - camInfo.viewBoundsMerc.minX) * eng.originCosLat) / 1000,
          heightKm: ((camInfo.viewBoundsMerc.maxY - camInfo.viewBoundsMerc.minY) * eng.originCosLat) / 1000,
        });
      }
      propsRef.current.onCameraChange(camInfo);
    }

    engineRef.current = {
      renderer,
      scene,
      camera,
      controls,
      baker,
      tilesGroup,
      pointsGroup,
      markerGroup,
      pvGroup,
      pvGhostGroup,
      sunBeaconGroup,
      pvHitProxies: [],
      pvGizmoHitProxies: [],
      pvCellTex,
      originMercX: initMerc.x,
      originMercY: initMerc.y,
      originCosLat: initCos,
      tiles,
      textureCache,
      heightTex: null,
      dailySunTex: null,
      annualSunTex: null,
      dailyHoursGrid: null,
      annualHoursGrid: null,
      lastDayBaked: -1,
      lastTerrainId: null,
      annualBakeCancel: 0,
      annualBakeTerrainId: null,
      dailyCachedTex: null,
      annualCachedTex: null,
      weatherSunTex: null,
      weatherGrid: null,
      weatherKey: null,
      weatherRange: [0, 1],
      weatherBakeCancel: 0,
      requestRender,
      rebuildElevationPoints,
      rebuildWeatherCells,
      rebuildPvArrays,
      rebuildPvGhost,
      updateSunBeacon,
      syncCameraFromState,
      setPitchTarget: (is3D: boolean) => {
        pitchTarget = is3D ? 0.88 : 0.002;
        requestRender();
      },
      clearDraftArea: () => {
        if (areaDragStart) return;
        draftArea = null;
        requestRender();
      },
      zoomBy: (deltaZ: number) => {
        const camInfo = computeViewportMercBounds();
        const nextZ = Math.max(4, Math.min(16.5, camInfo.zoom + deltaZ));
        const hPx = container ? container.clientHeight : 800;
        const targetDist = distanceFromZoom(nextZ, camInfo.lat, hPx);
        const offset = camera.position.clone().sub(controls.target);
        offset.setLength(Math.max(controls.minDistance, Math.min(controls.maxDistance, targetDist)));
        camera.position.copy(controls.target).add(offset);
        controls.update();
        requestRender();
        notifyCamera();
      },
      resetNorth: () => {
        const offset = camera.position.clone().sub(controls.target);
        const sph = new THREE.Spherical().setFromVector3(offset);
        sph.theta = 0;
        sph.phi = 0.002;
        offset.setFromSpherical(sph);
        camera.position.copy(controls.target).add(offset);
        controls.update();
        requestRender();
        notifyCamera();
      },
    };

    syncCameraFromState(propsRef.current.centerLat, propsRef.current.centerLon, propsRef.current.zoom, true);

    let camNotifyTimer: number | null = null;
    controls.addEventListener('start', () => {
      pitchTarget = null;
    });
    controls.addEventListener('change', () => {
      requestRender();
      if (camNotifyTimer !== null) window.clearTimeout(camNotifyTimer);
      camNotifyTimer = window.setTimeout(notifyCamera, 50);
    });

    // --- Two-finger gestures (touch) -------------------------------------------------------
    const touchPts = new Map<number, { x: number; y: number }>();
    let gesture: {
      d0: number;
      a0: number;
      y0: number;
      lastD: number;
      lastA: number;
      lastY: number;
      mode: 'undecided' | 'pinch' | 'tilt';
    } | null = null;

    const twoTouchMetrics = () => {
      const [p, q] = [...touchPts.values()];
      return {
        d: Math.hypot(q.x - p.x, q.y - p.y),
        a: Math.atan2(q.y - p.y, q.x - p.x),
        y: (p.y + q.y) / 2,
      };
    };
    const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

    const applyOrbit = (dTheta: number, dPhi: number, radiusScale: number) => {
      const offset = camera.position.clone().sub(controls.target);
      const sph = new THREE.Spherical().setFromVector3(offset);
      sph.theta += dTheta;
      sph.phi = Math.max(controls.minPolarAngle, Math.min(controls.maxPolarAngle, sph.phi + dPhi));
      sph.radius = Math.max(controls.minDistance, Math.min(controls.maxDistance, sph.radius * radiusScale));
      offset.setFromSpherical(sph);
      camera.position.copy(controls.target).add(offset);
      camera.lookAt(controls.target);
      controls.update();
      requestRender();
      notifyCamera();
    };

    const onTouchPointerDown = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      touchPts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touchPts.size === 2 && !activeGizmoDrag && !areaDragStart && !propsRef.current.isDrawingArea) {
        const m = twoTouchMetrics();
        gesture = { d0: m.d, a0: m.a, y0: m.y, lastD: m.d, lastA: m.a, lastY: m.y, mode: 'undecided' };
        pitchTarget = null;
      }
    };
    const onTouchPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'touch' || !touchPts.has(e.pointerId)) return;
      touchPts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!gesture || touchPts.size !== 2) return;
      const m = twoTouchMetrics();
      if (gesture.mode === 'undecided') {
        const dAng = Math.abs(wrapAngle(m.a - gesture.a0));
        const dScale = Math.abs(Math.log(Math.max(1, m.d) / Math.max(1, gesture.d0)));
        const dY = Math.abs(m.y - gesture.y0);
        if (dY > 14 && dAng < 0.12 && dScale < 0.08) gesture.mode = 'tilt';
        else if (dAng > 0.12 || dScale > 0.08 || dY > 40) gesture.mode = 'pinch';
        if (gesture.mode === 'undecided') return;
        // Start from the decision point so the map does not jump.
        gesture.lastD = gesture.d0;
        gesture.lastA = gesture.a0;
        gesture.lastY = gesture.y0;
      }
      if (gesture.mode === 'pinch') {
        const ratio = Math.max(1, m.d) / Math.max(1, gesture.lastD);
        // Twisting clockwise on screen turns the map clockwise = camera azimuth increases.
        applyOrbit(wrapAngle(m.a - gesture.lastA), 0, 1 / ratio);
      } else {
        applyOrbit(0, -(m.y - gesture.lastY) * 0.006, 1);
      }
      gesture.lastD = m.d;
      gesture.lastA = m.a;
      gesture.lastY = m.y;
    };
    const onTouchPointerEnd = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      touchPts.delete(e.pointerId);
      if (touchPts.size < 2) gesture = null;
    };
    renderer.domElement.addEventListener('pointerdown', onTouchPointerDown);
    renderer.domElement.addEventListener('pointermove', onTouchPointerMove);
    renderer.domElement.addEventListener('pointerup', onTouchPointerEnd);
    renderer.domElement.addEventListener('pointercancel', onTouchPointerEnd);

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    let downX = 0;
    let downY = 0;
    let activeGizmoDrag: {
      arrayId: string;
      kind: GizmoHandleKind;
      startClientX: number;
      startClientY: number;
      startHeight: number;
      startTilt: number;
    } | null = null;

    const raycastTerrainOrGround = (clientX: number, clientY: number) => {
      const eng = engineRef.current;
      if (!eng) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);

      const { terrain, verticalExaggeration } = propsRef.current;
      if (terrain) {
        const origin = raycaster.ray.origin;
        const dir = raycaster.ray.direction;
        const maxT = Math.max(camera.position.distanceTo(controls.target) * 3.5, 24000);
        let prevDiff = Infinity;
        let prevT = 0;
        let bestT = -1;
        let t = 15;

        for (let i = 0; i < 190 && t <= maxT; i++) {
          const px = origin.x + dir.x * t;
          const py = origin.y + dir.y * t;
          const pz = origin.z + dir.z * t;

          const mx = eng.originMercX + px / eng.originCosLat;
          const my = eng.originMercY - pz / eng.originCosLat;
          let groundY = 0;
          if (
            mx >= terrain.boundsMerc.minX &&
            mx <= terrain.boundsMerc.maxX &&
            my >= terrain.boundsMerc.minY &&
            my <= terrain.boundsMerc.maxY
          ) {
            groundY =
              (sampleTerrainElevation(terrain, mx, my) - terrain.minElev) * verticalExaggeration;
          }

          const diff = py - groundY;
          if (diff <= 0 && prevDiff > 0) {
            const frac = prevDiff / (prevDiff - diff);
            bestT = prevT + frac * (t - prevT);
            break;
          }
          prevDiff = diff;
          prevT = t;
          t += Math.max(15, t * 0.028);
        }

        if (bestT > 0) {
          const hitX = origin.x + dir.x * bestT;
          const hitZ = origin.z + dir.z * bestT;
          return {
            mercX: eng.originMercX + hitX / eng.originCosLat,
            mercY: eng.originMercY - hitZ / eng.originCosLat,
          };
        }
      }

      const hit = new THREE.Vector3();
      if (raycaster.ray.intersectPlane(groundPlane, hit)) {
        return {
          mercX: eng.originMercX + hit.x / eng.originCosLat,
          mercY: eng.originMercY - hit.z / eng.originCosLat,
        };
      }
      return null;
    };

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
      if (e.button !== 0) return;

      const eng = engineRef.current;
      if (!eng || propsRef.current.isPlacingPv || propsRef.current.movingArrayId) return;

      if (eng.pvGizmoHitProxies.length > 0) {
        const rect = renderer.domElement.getBoundingClientRect();
        pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointerNdc, camera);
        const hits = raycaster.intersectObjects(eng.pvGizmoHitProxies, false);
        if (hits.length > 0) {
          const data = hits[0].object.userData as {
            pvArrayId?: string;
            gizmoKind?: GizmoHandleKind;
          };
          const arr = propsRef.current.pvArrays.find((a) => a.id === data.pvArrayId);
          if (arr && data.gizmoKind) {
            activeGizmoDrag = {
              arrayId: arr.id,
              kind: data.gizmoKind,
              startClientX: e.clientX,
              startClientY: e.clientY,
              startHeight: arr.heightAboveGroundM,
              startTilt: arr.tiltDeg,
            };
            controls.enabled = false;
            setHoverInfo(null);
            propsRef.current.onPvAdjustStart?.();
            try {
              renderer.domElement.setPointerCapture(e.pointerId);
            } catch {
              // Ignore capture error
            }
            e.stopPropagation();
          }
        }
      }
    };

    const onPointerCancel = (e: PointerEvent) => {
      if (activeGizmoDrag) {
        activeGizmoDrag = null;
        controls.enabled = true;
        setDragHud(null);
        propsRef.current.onPvAdjustEnd?.();
        try {
          if (renderer.domElement.hasPointerCapture(e.pointerId)) {
            renderer.domElement.releasePointerCapture(e.pointerId);
          }
        } catch {
          // Ignore release error
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (areaDragStart || propsRef.current.isDrawingArea) return;
      if (activeGizmoDrag) {
        activeGizmoDrag = null;
        controls.enabled = true;
        setDragHud(null);
        propsRef.current.onPvAdjustEnd?.();
        try {
          if (renderer.domElement.hasPointerCapture(e.pointerId)) {
            renderer.domElement.releasePointerCapture(e.pointerId);
          }
        } catch {
          // Ignore release error
        }
        return;
      }

      if (e.button === 2 && propsRef.current.isPlacingPv) {
        const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
        if (dist <= 6) {
          propsRef.current.onCancelPlaceGhost();
        }
        return;
      }

      if (e.button !== 0) return;
      const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (dist > 5) return;

      const eng = engineRef.current;
      const hit = raycastTerrainOrGround(e.clientX, e.clientY);

      // 1. Explicit Sims Ghost Placement click -> places array once & exits ghost mode
      if (propsRef.current.isPlacingPv || propsRef.current.movingArrayId) {
        if (hit) {
          propsRef.current.onPlaceOrMoveArray(hit.mercX, hit.mercY);
        }
        return;
      }

      // 2. Click on an existing PV array -> select it and show its 4 3D gizmo handles
      if (eng && eng.pvHitProxies.length > 0) {
        const rect = renderer.domElement.getBoundingClientRect();
        pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointerNdc, camera);
        const hits = raycaster.intersectObjects(eng.pvHitProxies, false);
        if (hits.length > 0) {
          const arrId = hits[0].object.userData.pvArrayId as string | undefined;
          if (arrId) {
            propsRef.current.onSelectArray(arrId);
            return;
          }
        }
      }

      if (!hit) return;

      // 3. In build_pv mode (when not placing Ghost), clicking empty ground deselects rather than creating duplicates!
      if (propsRef.current.workspaceMode === 'build_pv') {
        propsRef.current.onSelectArray(null);
      } else {
        propsRef.current.onSelectPoint(hit.mercX, hit.mercY);
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      if (propsRef.current.isPlacingPv) {
        e.preventDefault();
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (areaDragStart) {
        cancelAreaDrag();
      } else if (propsRef.current.isDrawingArea) {
        propsRef.current.onCancelDrawArea();
      } else if (propsRef.current.isPlacingPv) {
        propsRef.current.onCancelPlaceGhost();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    const sampleBakedGrid = (
      grid: Float32Array,
      size: number,
      demU: number,
      demVFromNorth: number
    ): number => {
      const bakeU = Math.max(0, Math.min(1, demU));
      const bakeV = Math.max(0, Math.min(1, 1 - demVFromNorth));
      const col = Math.min(size - 1, Math.max(0, Math.round(bakeU * (size - 1))));
      const row = Math.min(size - 1, Math.max(0, Math.round(bakeV * (size - 1))));
      return grid[row * size + col];
    };

    let hoverTick = 0;
    const onPointerMove = (e: PointerEvent) => {
      const eng = engineRef.current;
      if (!eng) return;
      if (propsRef.current.isDrawingArea) {
        setHoverInfo(null);
        return;
      }
      const rect = renderer.domElement.getBoundingClientRect();
      const screenX = e.clientX - rect.left;
      const screenY = e.clientY - rect.top;

      // Active Sims 3D Gizmo Handle Dragging
      if (activeGizmoDrag) {
        const arr = propsRef.current.pvArrays.find((a) => a.id === activeGizmoDrag!.arrayId);
        if (!arr) return;
        const tr = propsRef.current.t;

        if (activeGizmoDrag.kind === 'move') {
          const hit = raycastTerrainOrGround(e.clientX, e.clientY);
          if (hit) {
            const { lat, lon } = mercatorToLatLon(hit.mercX, hit.mercY);
            propsRef.current.onUpdateArrayById(arr.id, {
              mercX: hit.mercX,
              mercY: hit.mercY,
              lat,
              lon,
            });
            setDragHud({
              screenX,
              screenY,
              label: tr.pvHandleMove,
              value: `${lat.toFixed(4)}°N, ${lon.toFixed(4)}°E`,
            });
          }
        } else if (activeGizmoDrag.kind === 'azimuth') {
          pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(pointerNdc, camera);

          const arrX = (arr.mercX - eng.originMercX) * eng.originCosLat;
          const arrZ = -(arr.mercY - eng.originMercY) * eng.originCosLat;
          let arrGroundY = 0;
          if (propsRef.current.terrain) {
            const h = sampleTerrainElevation(propsRef.current.terrain, arr.mercX, arr.mercY);
            arrGroundY =
              (h - propsRef.current.terrain.minElev) * propsRef.current.verticalExaggeration;
          }
          const horizPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(arrGroundY + 4));
          const hit3d = new THREE.Vector3();
          if (raycaster.ray.intersectPlane(horizPlane, hit3d)) {
            const dx = hit3d.x - arrX;
            const dz = hit3d.z - arrZ;
            const deg = Math.round(((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360);
            propsRef.current.onUpdateArrayById(arr.id, { azimuthDeg: deg });
            setDragHud({
              screenX,
              screenY,
              label: tr.pvHandleRotate,
              value: `${deg}°`,
            });
          }
        } else if (activeGizmoDrag.kind === 'height') {
          const dy = activeGizmoDrag.startClientY - e.clientY;
          const nextH = Math.max(
            0.5,
            Math.min(30, Math.round((activeGizmoDrag.startHeight + dy * 0.14) * 2) / 2)
          );
          propsRef.current.onUpdateArrayById(arr.id, { heightAboveGroundM: nextH });
          setDragHud({
            screenX,
            screenY,
            label: tr.pvHandleHeight,
            value: `+${nextH.toFixed(1)} m`,
          });
        } else if (activeGizmoDrag.kind === 'tilt') {
          const dy = activeGizmoDrag.startClientY - e.clientY;
          const nextTilt = Math.max(0, Math.min(90, Math.round(activeGizmoDrag.startTilt + dy * 0.45)));
          propsRef.current.onUpdateArrayById(arr.id, { tiltDeg: nextTilt });
          setDragHud({
            screenX,
            screenY,
            label: tr.pvHandleTilt,
            value: `${nextTilt}°`,
          });
        }
        return;
      }

      // Update Sims Ghost 3D preview position smoothly every move
      if (propsRef.current.isPlacingPv) {
        const hit = raycastTerrainOrGround(e.clientX, e.clientY);
        if (hit) {
          const x = (hit.mercX - eng.originMercX) * eng.originCosLat;
          const z = -(hit.mercY - eng.originMercY) * eng.originCosLat;
          let y = 4;
          if (propsRef.current.terrain) {
            const h = sampleTerrainElevation(propsRef.current.terrain, hit.mercX, hit.mercY);
            y =
              (h - propsRef.current.terrain.minElev) * propsRef.current.verticalExaggeration + 4;
          }
          eng.pvGhostGroup.position.set(x, y, z);
          eng.pvGhostGroup.visible = true;
          eng.requestRender();
        }
      } else if (eng.pvGhostGroup.visible) {
        eng.pvGhostGroup.visible = false;
        eng.requestRender();
      }

      const now = performance.now();
      if (now - hoverTick < 35) return;
      hoverTick = now;

      // Check if cursor is hovering a 3D gizmo handle for grab feedback
      if (!propsRef.current.isPlacingPv && eng.pvGizmoHitProxies.length > 0) {
        pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointerNdc, camera);
        const hits = raycaster.intersectObjects(eng.pvGizmoHitProxies, false);
        if (hits.length > 0) {
          const kind = hits[0].object.userData.gizmoKind as GizmoHandleKind | undefined;
          setHoveredGizmo(kind ?? null);
        } else {
          setHoveredGizmo(null);
        }
      } else {
        setHoveredGizmo(null);
      }

      const hit = raycastTerrainOrGround(e.clientX, e.clientY);
      if (!hit) {
        setHoverInfo(null);
        return;
      }

      const { lat, lon } = mercatorToLatLon(hit.mercX, hit.mercY);
      const t = propsRef.current.terrain;

      if (!t) {
        setHoverInfo({
          screenX,
          screenY,
          lat,
          lon,
          elev: null,
          inDem: false,
          inCoreView: false,
          dailyLitHours: null,
          dailyPotHours: null,
          annualLitHours: null,
          weatherKwh: null,
          liveLit: null,
        });
        return;
      }

      const inDem =
        hit.mercX >= t.boundsMerc.minX &&
        hit.mercX <= t.boundsMerc.maxX &&
        hit.mercY >= t.boundsMerc.minY &&
        hit.mercY <= t.boundsMerc.maxY;

      const inCoreView =
        hit.mercX >= t.viewBoundsMerc.minX &&
        hit.mercX <= t.viewBoundsMerc.maxX &&
        hit.mercY >= t.viewBoundsMerc.minY &&
        hit.mercY <= t.viewBoundsMerc.maxY;

      const elev = inDem ? sampleTerrainElevation(t, hit.mercX, hit.mercY) : null;
      const liveLit =
        inDem && propsRef.current.solarPosition.altitudeDeg > 0.2
          ? isPointDirectlyLit(t, hit.mercX, hit.mercY, propsRef.current.solarPosition)
          : inDem
          ? false
          : null;

      let dailyLitHours: number | null = null;
      let dailyPotHours: number | null = null;
      let annualLitHours: number | null = null;
      let weatherKwh: number | null = null;

      if (inCoreView) {
        let sampleMercX = hit.mercX;
        let sampleMercY = hit.mercY;

        if (propsRef.current.showCalcGrid && t.cellSizeMeters > 1) {
          const localMx = (hit.mercX - t.viewBoundsMerc.minX) * t.cosLat;
          const localMy = (hit.mercY - t.viewBoundsMerc.minY) * t.cosLat;
          const cellX = (Math.floor(localMx / t.cellSizeMeters) + 0.5) * t.cellSizeMeters;
          const cellY = (Math.floor(localMy / t.cellSizeMeters) + 0.5) * t.cellSizeMeters;
          sampleMercX = t.viewBoundsMerc.minX + cellX / t.cosLat;
          sampleMercY = t.viewBoundsMerc.minY + cellY / t.cosLat;
        }

        const demU = (sampleMercX - t.boundsMerc.minX) / (t.boundsMerc.maxX - t.boundsMerc.minX);
        const demV = (t.boundsMerc.maxY - sampleMercY) / (t.boundsMerc.maxY - t.boundsMerc.minY);

        if (eng.dailyHoursGrid) {
          dailyLitHours = sampleBakedGrid(
            eng.dailyHoursGrid.litHours,
            eng.dailyHoursGrid.size,
            demU,
            demV
          );
          dailyPotHours = sampleBakedGrid(
            eng.dailyHoursGrid.potHours,
            eng.dailyHoursGrid.size,
            demU,
            demV
          );
        }
        if (eng.weatherGrid && propsRef.current.solarOverlayMode === 'weather') {
          weatherKwh = sampleBakedGrid(eng.weatherGrid.kwh, eng.weatherGrid.size, demU, demV);
        }
        if (eng.annualHoursGrid) {
          annualLitHours = sampleBakedGrid(
            eng.annualHoursGrid.annualHours,
            eng.annualHoursGrid.size,
            demU,
            demV
          );
        }
      }

      setHoverInfo({
        screenX,
        screenY,
        lat,
        lon,
        elev,
        inDem,
        inCoreView,
        dailyLitHours,
        dailyPotHours,
        annualLitHours,
        weatherKwh,
        liveLit,
      });
    };

    const onPointerLeave = () => {
      setHoverInfo(null);
      setHoveredGizmo(null);
      if (engineRef.current?.pvGhostGroup.visible) {
        engineRef.current.pvGhostGroup.visible = false;
        engineRef.current.requestRender();
      }
    };

    // --- Calculation-area drawing: drag a rectangle on the map -----------------
    const MIN_AREA_METERS = 300;

    const boundsFromPoints = (ax: number, ay: number, bx: number, by: number): MercatorBounds => ({
      minX: Math.min(ax, bx),
      maxX: Math.max(ax, bx),
      minY: Math.min(ay, by),
      maxY: Math.max(ay, by),
    });

    const areaSizeMeters = (b: MercatorBounds) => {
      const { lat } = mercatorToLatLon((b.minX + b.maxX) * 0.5, (b.minY + b.maxY) * 0.5);
      const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
      return {
        widthM: (b.maxX - b.minX) * cosLat,
        heightM: (b.maxY - b.minY) * cosLat,
      };
    };

    const endAreaDrag = (pointerId: number) => {
      window.removeEventListener('pointermove', onAreaPointerMove);
      window.removeEventListener('pointerup', onAreaPointerUp);
      window.removeEventListener('pointercancel', onAreaPointerCancel);
      try {
        if (renderer.domElement.hasPointerCapture(pointerId)) {
          renderer.domElement.releasePointerCapture(pointerId);
        }
      } catch {
        // Ignore release error
      }
      areaDragStart = null;
      setAreaHud(null);
    };

    let areaPointerId = -1;

    const onAreaPointerDown = (e: PointerEvent) => {
      if (!propsRef.current.isDrawingArea || e.button !== 0) return;
      if (e.target !== renderer.domElement) return;
      const hit = raycastTerrainOrGround(e.clientX, e.clientY);
      if (!hit) return;

      // Capture phase on the container: stops MapControls from starting a pan.
      e.stopPropagation();
      e.preventDefault();

      areaPointerId = e.pointerId;
      areaDragStart = { x: hit.mercX, y: hit.mercY };
      draftArea = boundsFromPoints(hit.mercX, hit.mercY, hit.mercX, hit.mercY);
      try {
        renderer.domElement.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture error
      }
      setHoverInfo(null);
      window.addEventListener('pointermove', onAreaPointerMove);
      window.addEventListener('pointerup', onAreaPointerUp);
      window.addEventListener('pointercancel', onAreaPointerCancel);
      requestRender();
    };

    function onAreaPointerMove(e: PointerEvent) {
      if (!areaDragStart) return;
      const hit = raycastTerrainOrGround(e.clientX, e.clientY);
      if (!hit) return;
      draftArea = boundsFromPoints(areaDragStart.x, areaDragStart.y, hit.mercX, hit.mercY);
      const { widthM, heightM } = areaSizeMeters(draftArea);
      const rect = renderer.domElement.getBoundingClientRect();
      setAreaHud({
        screenX: e.clientX - rect.left,
        screenY: e.clientY - rect.top,
        text: `${(widthM / 1000).toFixed(1)} × ${(heightM / 1000).toFixed(1)} km`,
      });
      requestRender();
    }

    function onAreaPointerUp(e: PointerEvent) {
      if (!areaDragStart) return;
      const finished = draftArea;
      endAreaDrag(e.pointerId);

      if (finished) {
        const { widthM, heightM } = areaSizeMeters(finished);
        if (widthM >= MIN_AREA_METERS && heightM >= MIN_AREA_METERS) {
          const cap = MAX_MERC * 0.99;
          // Keep the drawn rectangle displayed until the new prop arrives (cleared in an effect).
          draftArea = {
            minX: Math.max(-cap, finished.minX),
            maxX: Math.min(cap, finished.maxX),
            minY: Math.max(-cap, finished.minY),
            maxY: Math.min(cap, finished.maxY),
          };
          propsRef.current.onAreaDrawn(draftArea);
        } else {
          draftArea = null;
        }
      }
      requestRender();
    }

    function onAreaPointerCancel() {
      cancelAreaDrag();
    }

    function cancelAreaDrag() {
      if (!areaDragStart) return;
      endAreaDrag(areaPointerId);
      draftArea = null;
      requestRender();
    }

    container.addEventListener('pointerdown', onAreaPointerDown, true);

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointercancel', onPointerCancel);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);
    renderer.domElement.addEventListener('contextmenu', onContextMenu);

    const onResize = () => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
      notifyCamera();
    };
    window.addEventListener('resize', onResize);
    const resizeObs = new ResizeObserver(onResize);
    resizeObs.observe(container);

    return () => {
      propsRef.current.registerCapture?.(null);
      resizeObs.disconnect();
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      if (camNotifyTimer !== null) window.clearTimeout(camNotifyTimer);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);
      container.removeEventListener('pointerdown', onAreaPointerDown, true);
      window.removeEventListener('pointermove', onAreaPointerMove);
      window.removeEventListener('pointerup', onAreaPointerUp);
      window.removeEventListener('pointercancel', onAreaPointerCancel);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointercancel', onPointerCancel);
      renderer.domElement.removeEventListener('pointerdown', onTouchPointerDown);
      renderer.domElement.removeEventListener('pointermove', onTouchPointerMove);
      renderer.domElement.removeEventListener('pointerup', onTouchPointerEnd);
      renderer.domElement.removeEventListener('pointercancel', onTouchPointerEnd);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      renderer.domElement.removeEventListener('contextmenu', onContextMenu);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);

      if (engineRef.current?.annualBakeCancel) {
        cancelAnimationFrame(engineRef.current.annualBakeCancel);
      }
      for (const entry of tiles.values()) {
        entry.disposed = true;
        entry.mesh.geometry.dispose();
        entry.material.dispose();
      }
      for (const tex of textureCache.values()) {
        tex.dispose();
      }
      disposeGroupChildren(pvGroup);
      disposeGroupChildren(pvGhostGroup);
      pvCellTex.dispose();
      engineRef.current?.heightTex?.dispose();
      markerRingGeo.dispose();
      markerRingMat.dispose();
      markerDotGeo.dispose();
      markerDotMat.dispose();
      compassRingGeo.dispose();
      compassRingMat.dispose();
      northTickGeo.dispose();
      northTickMat.dispose();
      sunOrbGeo.dispose();
      sunOrbMat.dispose();
      sunHaloGeo.dispose();
      sunHaloMat.dispose();
      sunBeamGeo.dispose();
      sunBeamMat.dispose();
      groundRayGeo.dispose();
      groundRayMat.dispose();
      arrowConeGeo.dispose();
      arrowConeMat.dispose();
      controls.dispose();
      baker.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      engineRef.current = null;
    };
  }, []);

  // Navigation requests
  useEffect(() => {
    if (!props.targetRequest || !engineRef.current) return;
    engineRef.current.syncCameraFromState(
      props.targetRequest.lat,
      props.targetRequest.lon,
      props.targetRequest.zoom
    );
  }, [props.targetRequest]);

  // 3D pitch toggle
  useEffect(() => {
    engineRef.current?.setPitchTarget(props.viewMode3D);
  }, [props.viewMode3D]);

  // Terrain DEM upload & GPU Daily/Annual solar baking
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;

    const { terrain, dayOfYear, solarOverlayMode } = props;

    const stopAnnualBake = () => {
      if (eng.annualBakeCancel) {
        cancelAnimationFrame(eng.annualBakeCancel);
        eng.annualBakeCancel = 0;
      }
      if (eng.annualBakeTerrainId !== null) {
        eng.annualBakeTerrainId = null;
        props.onAnnualBakeProgress?.({ active: false, step: 0, total: 12, stage: 'gpu' });
      }
    };

    if (!terrain) {
      stopAnnualBake();
      if (eng.heightTex) {
        eng.heightTex.dispose();
        eng.heightTex = null;
      }
      eng.dailyCachedTex?.dispose();
      eng.annualCachedTex?.dispose();
      eng.dailyCachedTex = null;
      eng.annualCachedTex = null;
      eng.dailySunTex = null;
      eng.annualSunTex = null;
      eng.dailyHoursGrid = null;
      eng.annualHoursGrid = null;
      eng.lastTerrainId = null;
      eng.weatherSunTex?.dispose();
      eng.weatherSunTex = null;
      eng.weatherKey = null;
      eng.requestRender();
      return;
    }

    const terrainChanged = eng.lastTerrainId !== terrain.id;
    if (terrainChanged) {
      stopAnnualBake();
      eng.lastTerrainId = terrain.id;
      eng.heightTex?.dispose();
      eng.heightTex = createHeightDataTexture(terrain);
      eng.dailyCachedTex?.dispose();
      eng.annualCachedTex?.dispose();
      eng.dailyCachedTex = null;
      eng.annualCachedTex = null;
      eng.dailySunTex = null;
      eng.annualSunTex = null;
      eng.dailyHoursGrid = null;
      eng.annualHoursGrid = null;
      eng.weatherSunTex?.dispose();
      eng.weatherSunTex = null;
      eng.weatherKey = null;
      eng.lastDayBaked = -1;

      for (const entry of eng.tiles.values()) {
        const wMeters = (entry.boundsMerc.maxX - entry.boundsMerc.minX) * eng.originCosLat;
        const hMeters = (entry.boundsMerc.maxY - entry.boundsMerc.minY) * eng.originCosLat;
        const newGeo = new THREE.PlaneGeometry(wMeters, hMeters, 48, 48);
        newGeo.rotateX(-Math.PI / 2);
        entry.mesh.geometry.dispose();
        entry.mesh.geometry = newGeo;
      }
    }

    // Daily map: a single GPU pass. Recently computed days are kept in memory.
    if (eng.heightTex && (solarOverlayMode === 'daily' || eng.lastDayBaked !== dayOfYear)) {
      const memo = getDailyBake(terrain.id, dayOfYear);
      if (memo) {
        const tex = GpuSolarBaker.textureFromPixels(memo.pixels.slice(), memo.size);
        eng.dailyCachedTex?.dispose();
        eng.dailyCachedTex = tex;
        eng.dailySunTex = tex;
        eng.dailyHoursGrid = GpuSolarBaker.decodeDailyGrid(memo.pixels, memo.size);
      } else {
        eng.baker.bakeDaily(eng.renderer, terrain, eng.heightTex, dayOfYear);
        const baked = eng.baker.readDailyPixels(eng.renderer);
        putDailyBake(terrain.id, dayOfYear, baked);
        eng.dailySunTex = eng.baker.dailyTexture;
        eng.dailyHoursGrid = GpuSolarBaker.decodeDailyGrid(baked.pixels, baked.size);
      }
      eng.lastDayBaked = dayOfYear;
    }

    // Annual map: 12 GPU passes. Reuse a stored result when this exact terrain was baked before.
    if (
      solarOverlayMode === 'annual' &&
      eng.heightTex &&
      !eng.annualSunTex &&
      eng.annualBakeTerrainId !== terrain.id
    ) {
      const terrainId = terrain.id;
      eng.annualBakeTerrainId = terrainId;
      const stillCurrent = () =>
        engineRef.current !== null &&
        engineRef.current.lastTerrainId === terrainId &&
        engineRef.current.annualBakeTerrainId === terrainId &&
        engineRef.current.heightTex !== null;

      props.onAnnualBakeProgress?.({ active: true, step: 0, total: 12, stage: 'cache' });

      void loadAnnualBake(terrainId).then((stored) => {
        if (!stillCurrent()) return;
        const cur = engineRef.current!;

        if (stored) {
          const tex = GpuSolarBaker.textureFromPixels(stored.pixels.slice(), stored.size);
          cur.annualCachedTex?.dispose();
          cur.annualCachedTex = tex;
          cur.annualSunTex = tex;
          cur.annualHoursGrid = GpuSolarBaker.decodeAnnualGrid(stored.pixels, stored.size);
          cur.annualBakeTerrainId = null;
          props.onAnnualBakeProgress?.({ active: false, step: 12, total: 12, stage: 'cache' });
          cur.requestRender();
          return;
        }

        let monthIdx = 0;
        const stepBake = () => {
          if (!stillCurrent()) {
            props.onAnnualBakeProgress?.({ active: false, step: 0, total: 12, stage: 'gpu' });
            return;
          }
          const e = engineRef.current!;
          const tex = e.baker.bakeAnnualMonthStep(e.renderer, terrain, e.heightTex!, monthIdx);
          // Wait for the GPU so the reported progress reflects finished work.
          GpuSolarBaker.finish(e.renderer);
          monthIdx++;
          props.onAnnualBakeProgress?.({ active: true, step: monthIdx, total: 12, stage: 'gpu' });

          if (monthIdx < 12) {
            e.annualBakeCancel = requestAnimationFrame(stepBake);
          } else {
            const baked = e.baker.readAnnualPixels(e.renderer, 11);
            e.annualSunTex = tex;
            e.annualHoursGrid = GpuSolarBaker.decodeAnnualGrid(baked.pixels, baked.size);
            e.annualBakeTerrainId = null;
            e.annualBakeCancel = 0;
            props.onAnnualBakeProgress?.({ active: false, step: 12, total: 12, stage: 'gpu' });
            e.requestRender();
            void saveAnnualBake(terrainId, baked);
          }
        };
        props.onAnnualBakeProgress?.({ active: true, step: 0, total: 12, stage: 'gpu' });
        cur.annualBakeCancel = requestAnimationFrame(stepBake);
      });
    }

    eng.requestRender();
  }, [props.terrain, props.dayOfYear, props.solarOverlayMode]);

  // Real-weather irradiation map: 12 monthly GPU passes + one pass for diffuse light and sky view.
  useEffect(() => {
    const eng = engineRef.current;
    const { terrain, solarOverlayMode, weatherMapInput } = props;
    if (!eng) return;
    if (eng.weatherBakeCancel) {
      cancelAnimationFrame(eng.weatherBakeCancel);
      eng.weatherBakeCancel = 0;
    }
    if (solarOverlayMode !== 'weather' || !terrain || !eng.heightTex || !weatherMapInput) {
      if (solarOverlayMode !== 'weather') props.onWeatherMapInfo?.(null);
      return;
    }
    const key = `${terrain.id}|${weatherMapInput.key}`;
    if (eng.weatherKey === key && eng.weatherSunTex) {
      eng.requestRender();
      return;
    }
    let step = 0;
    const input = weatherMapInput;
    const terrainId = terrain.id;
    props.onAnnualBakeProgress?.({ active: true, step: 0, total: 13, stage: 'gpu' });
    const run = () => {
      const e = engineRef.current;
      if (!e || e.lastTerrainId !== terrainId || !e.heightTex) {
        props.onAnnualBakeProgress?.({ active: false, step: 0, total: 13, stage: 'gpu' });
        return;
      }
      if (step < 12) {
        e.baker.bakeWeatherMonthStep(e.renderer, terrain, e.heightTex, step, input.sunDirs[step], input.weights[step]);
        GpuSolarBaker.finish(e.renderer);
        step++;
        props.onAnnualBakeProgress?.({ active: true, step, total: 13, stage: 'gpu' });
        e.weatherBakeCancel = requestAnimationFrame(run);
        return;
      }
      const baked = e.baker.bakeWeatherFinal(e.renderer, terrain, e.heightTex, 11, input.diffuseTotalKwh);
      const grid = GpuSolarBaker.decodeWeatherGrid(baked.pixels, baked.size);
      const vals = Array.from(grid).filter((v) => v > 1).sort((a, b) => a - b);
      const lo = vals.length ? vals[Math.floor(vals.length * 0.02)] : 0;
      const hi = vals.length ? vals[Math.min(vals.length - 1, Math.floor(vals.length * 0.98))] : 1;
      e.weatherSunTex?.dispose();
      e.weatherSunTex = GpuSolarBaker.textureFromPixels(baked.pixels.slice(), baked.size);
      e.weatherGrid = { size: baked.size, kwh: grid };
      e.weatherRange = [lo, Math.max(lo + 1, hi)];
      e.weatherKey = key;
      e.weatherBakeCancel = 0;
      props.onAnnualBakeProgress?.({ active: false, step: 13, total: 13, stage: 'gpu' });
      props.onWeatherMapInfo?.({ minKwh: lo, maxKwh: Math.max(lo + 1, hi), openSkyKwh: input.openSkyGhiKwh });
      e.requestRender();
    };
    eng.weatherBakeCancel = requestAnimationFrame(run);
    return () => {
      const e = engineRef.current;
      if (e?.weatherBakeCancel) {
        cancelAnimationFrame(e.weatherBakeCancel);
        e.weatherBakeCancel = 0;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.terrain, props.solarOverlayMode, props.weatherMapInput]);

  // Calculation area changed from outside (drawn, cleared, loaded): refresh the outline.
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.clearDraftArea();
    eng.requestRender();
  }, [props.areaBounds, props.isDrawingArea]);

  // Weather cells present in the browser cache: redraw when the list, the terrain or the exaggeration changes.
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.rebuildWeatherCells();
  }, [props.weatherCells, props.terrain, props.verticalExaggeration]);

  // Rebuild elevation sample points
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.rebuildElevationPoints();
    eng.requestRender();
  }, [props.terrain, props.showElevationPoints, props.verticalExaggeration]);

  // Rebuild 3D PV panel arrays & gizmos
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.rebuildPvArrays();
    eng.requestRender();
  }, [
    props.pvArrays,
    props.selectedArrayId,
    props.isPlacingPv,
    props.terrain,
    props.verticalExaggeration,
  ]);

  // Rebuild Sims Ghost PV preview mesh
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.rebuildPvGhost();
    eng.requestRender();
  }, [props.isPlacingPv, props.pvGhostTemplate]);

  // Update selected terrain point marker
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;

    const { selectedPoint, terrain, verticalExaggeration } = props;
    if (!selectedPoint) {
      eng.markerGroup.visible = false;
      eng.updateSunBeacon();
      eng.requestRender();
      return;
    }

    eng.markerGroup.visible = true;
    const x = (selectedPoint.mercX - eng.originMercX) * eng.originCosLat;
    const z = -(selectedPoint.mercY - eng.originMercY) * eng.originCosLat;
    let y = 6;
    if (terrain) {
      const h = sampleTerrainElevation(terrain, selectedPoint.mercX, selectedPoint.mercY);
      y = (h - terrain.minElev) * verticalExaggeration + 6;
    }

    eng.markerGroup.position.set(x, y, z);

    const dist = eng.camera.position.distanceTo(eng.controls.target);
    const scaleFactor = Math.max(0.5, dist / 9000);
    eng.markerGroup.children[0].scale.setScalar(scaleFactor);
    eng.markerGroup.children[1].scale.setScalar(scaleFactor);

    eng.updateSunBeacon();
    eng.requestRender();
  }, [props.selectedPoint, props.terrain, props.verticalExaggeration, props.solarPosition, props.selectedArrayId]);

  // Trigger render when visual layers change
  useEffect(() => {
    engineRef.current?.requestRender();
  }, [
    props.basemapStyle,
    props.solarPosition,
    props.solarOverlayMode,
    props.showLiveShadow,
    props.showCalcGrid,
    props.overlayOpacity,
    props.verticalExaggeration,
  ]);

  if (webglError) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-slate-100 p-8 text-center">
        <div className="max-w-md bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-base font-semibold text-slate-900">{props.t.webglErrorTitle}</h2>
          <p className="mt-2 text-sm text-slate-600">{webglError}</p>
        </div>
      </div>
    );
  }

  const displayLat = hoverInfo ? hoverInfo.lat : hudCamera.lat;
  const displayLon = hoverInfo ? hoverInfo.lon : hudCamera.lon;
  const isBuildCursor = props.isPlacingPv || Boolean(props.movingArrayId);

  const tooltipLeft = hoverInfo
    ? Math.min(Math.max(12, hoverInfo.screenX + 16), Math.max(240, (mountRef.current?.clientWidth ?? 1000) - 210))
    : 0;
  const tooltipTop = hoverInfo
    ? Math.min(Math.max(12, hoverInfo.screenY + 16), Math.max(140, (mountRef.current?.clientHeight ?? 700) - 125))
    : 0;

  return (
    <div className="relative w-full h-full select-none">
      <div
        ref={mountRef}
        className={`w-full h-full ${
          props.isDrawingArea
            ? 'cursor-crosshair'
            : dragHud
            ? 'cursor-grabbing'
            : hoveredGizmo
            ? 'cursor-grab'
            : isBuildCursor
            ? 'cursor-cell'
            : props.workspaceMode === 'build_pv'
            ? 'cursor-default'
            : 'cursor-crosshair'
        }`}
      />

      {/* Solar Sky-Dome & Azimuth Compass HUD */}
      <SunCompassHud
        lat={hudCamera.lat}
        lon={hudCamera.lon}
        dayOfYear={props.dayOfYear}
        solarPosition={props.solarPosition}
        t={props.t}
        leftOffsetClass={
          props.compact ? 'left-[160px]' : props.controlsCollapsed ? 'left-[154px]' : 'left-[384px]'
        }
      />

      {/* Calculation-area drawing hint + live size label */}
      {props.isDrawingArea && (
        <div
          className={`absolute z-30 left-1/2 -translate-x-1/2 w-[min(32rem,calc(100%-1rem))] flex items-center gap-2 bg-amber-50 border border-amber-300 text-amber-950 rounded-lg pl-3 pr-1.5 py-1.5 text-xs font-medium shadow-md ${
            props.compact ? 'top-14' : 'top-4'
          }`}
        >
          <span className="flex-1">{props.t.drawAreaBanner}</span>
          <button
            type="button"
            onClick={props.onCancelDrawArea}
            className="shrink-0 h-7 px-2.5 rounded-md bg-amber-500 text-white font-semibold active:bg-amber-600"
          >
            {props.t.drawAreaCancelBtn}
          </button>
        </div>
      )}
      {areaHud && (
        <div
          className="pointer-events-none absolute z-30 bg-slate-900/92 text-amber-300 rounded-md px-2 py-1 text-[11px] font-mono font-semibold shadow-lg border border-slate-700/80"
          style={{
            left: `${Math.max(12, areaHud.screenX + 16)}px`,
            top: `${Math.max(58, areaHud.screenY + 28)}px`,
          }}
        >
          {areaHud.text}
        </div>
      )}

      {/* Active Ghost / Move Mode Top Hint Banner */}
      {(props.isPlacingPv || props.movingArrayId) && (
        <div className="hidden lg:block absolute top-4 left-1/2 -translate-x-1/2 z-10 max-w-lg bg-amber-50 border border-amber-300 text-amber-950 rounded-lg px-3 py-1.5 text-xs font-medium shadow-xs pointer-events-none">
          {props.movingArrayId ? props.t.pvMoveOnMapHint : props.t.pvGhostBanner}
        </div>
      )}

      {/* Live 3D Gizmo Handle Drag Readout Pill */}
      {dragHud && (
        <div
          className="pointer-events-none fixed z-40 bg-slate-900/95 text-white rounded-lg px-2.5 py-1.5 shadow-lg border border-slate-700 text-xs space-y-1 tabular-nums"
          style={{
            left: `${Math.max(12, dragHud.screenX + 18)}px`,
            top: `${Math.max(58, dragHud.screenY + 36)}px`,
          }}
        >
          <div className="flex items-center gap-2">
            <span className="text-slate-300">{dragHud.label}:</span>
            <span className="font-mono font-semibold text-amber-300">{dragHud.value}</span>
          </div>
          {props.pvComparisonSummary && (
            <div className="flex items-center gap-2.5 pt-1 border-t border-slate-700/80 text-[10px] font-mono">
              {[
                {
                  label: props.t.pvTableAnnual,
                  val: props.pvComparisonSummary.annualDeltaKwh,
                },
                {
                  label: props.t.pvWinterSeasonLabel.split(' ')[0],
                  val: props.pvComparisonSummary.winterDeltaKwh,
                },
                {
                  label: props.t.pvSummerSeasonLabel.split(' ')[0],
                  val: props.pvComparisonSummary.summerDeltaKwh,
                },
              ].map((d) => {
                const rounded = Math.round(d.val);
                const sign = rounded > 0 ? '+' : '';
                const colorClass =
                  rounded > 0
                    ? 'text-emerald-400'
                    : rounded < 0
                    ? 'text-rose-400'
                    : 'text-slate-400';
                return (
                  <span key={d.label} className="flex items-center gap-1">
                    <span className="text-slate-400">{d.label}:</span>
                    <strong className={colorClass}>
                      {sign}
                      {rounded} kWh
                    </strong>
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Cursor Hover Sunlight & Elevation Hint Tooltip */}
      {hoverInfo && hoverInfo.inDem && !dragHud && (
        <div
          className="pointer-events-none absolute z-30 bg-slate-900/92 text-white rounded-lg px-2.5 py-2 shadow-lg border border-slate-700/80 text-[11px] space-y-0.5 min-w-[175px]"
          style={{ left: `${tooltipLeft}px`, top: `${tooltipTop}px` }}
        >
          {hoverInfo.elev !== null && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-300">{props.t.hoverElevation}</span>
              <span className="font-mono font-semibold text-emerald-300 tabular-nums">
                {Math.round(hoverInfo.elev)} {props.t.aslUnit}
              </span>
            </div>
          )}

          {hoverInfo.inCoreView && hoverInfo.dailyLitHours !== null && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-300">{props.t.hoverTodaySun}</span>
              <span className="font-mono font-semibold text-amber-300 tabular-nums">
                {hoverInfo.dailyLitHours.toFixed(1)} h
                {hoverInfo.dailyPotHours ? ` / ${hoverInfo.dailyPotHours.toFixed(1)} h` : ''}
              </span>
            </div>
          )}

          {hoverInfo.inCoreView && hoverInfo.weatherKwh !== null && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-300">{props.hoverWeatherLabel ?? 'kWh/m²'}</span>
              <span className="font-mono font-semibold text-sky-300 tabular-nums">
                {Math.round(hoverInfo.weatherKwh)} kWh/m²
              </span>
            </div>
          )}

          {hoverInfo.inCoreView && hoverInfo.annualLitHours !== null && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-slate-300">{props.t.hoverAnnualSun}</span>
              <span className="font-mono font-semibold text-sky-300 tabular-nums">
                {Math.round(hoverInfo.annualLitHours)} {props.t.yrUnit}
              </span>
            </div>
          )}

          {hoverInfo.liveLit !== null && (
            <div className="flex items-center justify-between gap-3 pt-0.5 border-t border-slate-700/70">
              <span className="text-slate-400">{props.t.hoverLiveStatus}</span>
              <span
                className={`font-medium ${
                  props.solarPosition.altitudeDeg <= 0.2
                    ? 'text-slate-400'
                    : hoverInfo.liveLit
                    ? 'text-amber-300'
                    : 'text-sky-300'
                }`}
              >
                {props.solarPosition.altitudeDeg <= 0.2
                  ? props.t.hoverNight
                  : hoverInfo.liveLit
                  ? props.t.hoverLit
                  : props.t.hoverShaded}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Bottom Map Telemetry & Zoom Controls */}
      <div
        className={`absolute z-20 flex items-center gap-2 bg-white border border-slate-200 rounded-xl px-3 py-1.5 shadow-sm text-xs text-slate-700 whitespace-nowrap ${
          props.compact
            ? 'top-2 right-2'
            : props.hasRightPanelOpen
            ? 'bottom-3 left-4'
            : 'bottom-3 left-1/2 -translate-x-1/2'
        }`}
      >
        <div className={props.compact ? 'hidden' : 'contents'}>
        <span className="font-semibold text-slate-900 max-w-[130px] truncate">
          {props.activePlaceLabel}
        </span>
        <span className="text-slate-300">|</span>
        <span className="font-mono tabular-nums">
          {displayLat.toFixed(4)}°N, {displayLon.toFixed(4)}°E
        </span>
        {hoverInfo?.elev !== null && hoverInfo?.elev !== undefined && (
          <>
            <span className="text-slate-300">|</span>
            <span className="font-mono font-semibold text-emerald-700 tabular-nums">
              {Math.round(hoverInfo.elev)} {props.t.aslUnit}
            </span>
          </>
        )}
        {hoverInfo?.inCoreView &&
          props.solarOverlayMode === 'daily' &&
          hoverInfo.dailyLitHours !== null && (
            <>
              <span className="text-slate-300 hidden md:inline">|</span>
              <span className="font-mono font-semibold text-amber-700 hidden md:inline tabular-nums">
                {hoverInfo.dailyLitHours.toFixed(1)} h
              </span>
            </>
          )}
        {hoverInfo?.inCoreView &&
          props.solarOverlayMode === 'annual' &&
          hoverInfo.annualLitHours !== null && (
            <>
              <span className="text-slate-300 hidden md:inline">|</span>
              <span className="font-mono font-semibold text-sky-700 hidden md:inline tabular-nums">
                {Math.round(hoverInfo.annualLitHours)} {props.t.yrUnit}
              </span>
            </>
          )}
        <span className="text-slate-300">|</span>
        </div>
        <span className="font-mono tabular-nums">
          Zoom <strong className="text-slate-900">{hudCamera.zoom.toFixed(1)}</strong>
        </span>
        <span
          className={`text-slate-300 ${
            props.compact
              ? 'hidden'
              : props.hasRightPanelOpen
              ? 'hidden xl:inline'
              : 'hidden sm:inline'
          }`}
        >
          |
        </span>
        <span
          className={`font-mono text-slate-500 tabular-nums ${
            props.compact
              ? 'hidden'
              : props.hasRightPanelOpen
              ? 'hidden xl:inline'
              : 'hidden sm:inline'
          }`}
        >
          {hudCamera.widthKm.toFixed(1)}×{hudCamera.heightKm.toFixed(1)} km (~
          {Math.round(hudCamera.mPerPx)} m/px)
        </span>
        <div className="flex items-center gap-1 pl-1 border-l border-slate-200">
          <button
            type="button"
            onClick={() => engineRef.current?.zoomBy(1)}
            title={props.t.zoomInTitle}
            className="w-6 h-6 rounded-md bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-800 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => engineRef.current?.zoomBy(-1)}
            title={props.t.zoomOutTitle}
            className="w-6 h-6 rounded-md bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-800 transition-colors"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => engineRef.current?.resetNorth()}
            title={props.t.resetNorthTitle}
            className="w-6 h-6 rounded-md bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-800 transition-colors"
          >
            <Compass className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
