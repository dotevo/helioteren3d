import * as THREE from 'three';
import type { TerrainDataset } from '../types/solar';
import { getSolarPosition, getSunriseSunsetApprox, monthDayToDayOfYear } from './solarMath';

export const GLSL_HEIGHT_SAMPLER = /* glsl */ `
uniform sampler2D uHeightTex;
uniform vec2 uHeightTexSize;
uniform vec4 uDemBoundsMerc; // minX, maxX, minY, maxY
uniform float uCosLat;

vec2 mercToDemUv(vec2 merc) {
  float u = (merc.x - uDemBoundsMerc.x) / (uDemBoundsMerc.y - uDemBoundsMerc.x);
  // Row 0 = maxY (North), flipY = false => uv.y = 0 at North
  float v = (uDemBoundsMerc.w - merc.y) / (uDemBoundsMerc.w - uDemBoundsMerc.z);
  return vec2(u, v);
}

float sampleHeightBilinear(vec2 uv) {
  vec2 clamped = clamp(uv, vec2(0.0), vec2(1.0));
  vec2 fCoord = clamped * (uHeightTexSize - vec2(1.0));
  vec2 i0 = floor(fCoord);
  vec2 i1 = min(uHeightTexSize - vec2(1.0), i0 + vec2(1.0));
  vec2 frac = fCoord - i0;

  vec2 invSize = 1.0 / uHeightTexSize;
  float h00 = texture2D(uHeightTex, (i0 + vec2(0.5)) * invSize).r;
  float h10 = texture2D(uHeightTex, (vec2(i1.x, i0.y) + vec2(0.5)) * invSize).r;
  float h01 = texture2D(uHeightTex, (vec2(i0.x, i1.y) + vec2(0.5)) * invSize).r;
  float h11 = texture2D(uHeightTex, (i1 + vec2(0.5)) * invSize).r;

  float h0 = mix(h00, h10, frac.x);
  float h1 = mix(h01, h11, frac.x);
  return mix(h0, h1, frac.y);
}

// Raymarches terrain heightmap toward sunDirENU (East, North, Up)
// Returns 1.0 if sunlit, 0.0 if shaded by mountains
float computeTerrainShadow(vec2 startUv, vec3 sunDirENU, float stepDistMeters) {
  if (sunDirENU.z <= 0.005) return 0.0;

  float h0 = sampleHeightBilinear(startUv);
  vec2 spanMerc = vec2(
    uDemBoundsMerc.y - uDemBoundsMerc.x,
    uDemBoundsMerc.w - uDemBoundsMerc.z
  );
  vec2 spanMeters = spanMerc * uCosLat;

  // Horizontal direction in UV space per meter traveled
  vec2 uvPerMeter = vec2(
    sunDirENU.x / spanMeters.x,
    -sunDirENU.y / spanMeters.y
  );

  float tanAlt = sunDirENU.z / max(0.001, length(sunDirENU.xy));
  float dist = stepDistMeters;

  for (int i = 0; i < 44; i++) {
    vec2 sampleUv = startUv + uvPerMeter * dist;
    if (sampleUv.x < 0.0 || sampleUv.x > 1.0 || sampleUv.y < 0.0 || sampleUv.y > 1.0) {
      break;
    }
    float hSample = sampleHeightBilinear(sampleUv);
    float rayH = h0 + dist * tanAlt;
    if (hSample > rayH + 1.5) {
      return 0.0;
    }
    dist += stepDistMeters * (1.0 + float(i) * 0.065);
  }
  return 1.0;
}
`;

export function createHeightDataTexture(dataset: TerrainDataset): THREE.DataTexture {
  const tex = new THREE.DataTexture(
    dataset.heights,
    dataset.gridWidth,
    dataset.gridHeight,
    THREE.RedFormat,
    THREE.FloatType
  );
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.flipY = false;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

const BAKE_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const DAILY_BAKE_FRAGMENT_SHADER = /* glsl */ `
precision highp float;
varying vec2 vUv;

${GLSL_HEIGHT_SAMPLER}

uniform vec3 uSunDirs[36];
uniform float uDtHours;
uniform float uStepDistMeters;

void main() {
  // vUv.y = 0 at bottom of quad; match DEM row-0-at-top by flipping v
  vec2 demUv = vec2(vUv.x, 1.0 - vUv.y);
  float litHours = 0.0;
  float potHours = 0.0;

  for (int i = 0; i < 36; i++) {
    vec3 sd = uSunDirs[i];
    if (sd.z > 0.005) {
      potHours += uDtHours;
      litHours += computeTerrainShadow(demUv, sd, uStepDistMeters) * uDtHours;
    }
  }

  // Pack litHours (0..24h) into 16-bit RG (0..65535) and potHours/24 into B
  float normLit = clamp(litHours / 24.0, 0.0, 1.0);
  float scaled = floor(normLit * 65535.0 + 0.5);
  float r = floor(scaled / 256.0) / 255.0;
  float g = mod(scaled, 256.0) / 255.0;
  float b = clamp(potHours / 24.0, 0.0, 1.0);

  gl_FragColor = vec4(r, g, b, 1.0);
}
`;

const ANNUAL_MONTH_BAKE_FRAGMENT_SHADER = /* glsl */ `
precision highp float;
varying vec2 vUv;

${GLSL_HEIGHT_SAMPLER}

uniform sampler2D uPrevAccumTex;
uniform vec3 uSunDirs[28];
uniform float uMonthWeightHours; // daysInMonth * dtHours
uniform float uStepDistMeters;
uniform float uIsFirstPass;

void main() {
  vec2 demUv = vec2(vUv.x, 1.0 - vUv.y);
  float prevTotal = 0.0;
  if (uIsFirstPass < 0.5) {
    vec4 prev = texture2D(uPrevAccumTex, vUv);
    float prevScaled = prev.r * 255.0 * 256.0 + prev.g * 255.0;
    prevTotal = (prevScaled / 65535.0) * 4500.0;
  }

  float monthLit = 0.0;
  for (int i = 0; i < 28; i++) {
    vec3 sd = uSunDirs[i];
    if (sd.z > 0.005) {
      monthLit += computeTerrainShadow(demUv, sd, uStepDistMeters) * uMonthWeightHours;
    }
  }

  float newTotal = prevTotal + monthLit;
  float normTotal = clamp(newTotal / 4500.0, 0.0, 1.0);
  float scaled = floor(normTotal * 65535.0 + 0.5);
  float r = floor(scaled / 256.0) / 255.0;
  float g = mod(scaled, 256.0) / 255.0;

  gl_FragColor = vec4(r, g, 0.0, 1.0);
}
`;

/** Scale of the 16-bit packing of the weather irradiation maps [kWh/m2]. */
export const WEATHER_MAP_SCALE_KWH = 2500;
export const WEATHER_SLOTS = 24;

const WEATHER_MONTH_FRAGMENT_SHADER = /* glsl */ `
precision highp float;
varying vec2 vUv;

${GLSL_HEIGHT_SAMPLER}

uniform sampler2D uPrevAccumTex;
uniform vec3 uSunDirs[24];
uniform float uWeights[24]; // kWh/m2 of direct light on the horizontal plane that arrived in this month at this clock hour
uniform float uStepDistMeters;
uniform float uIsFirstPass;

void main() {
  vec2 demUv = vec2(vUv.x, 1.0 - vUv.y);
  float prevTotal = 0.0;
  if (uIsFirstPass < 0.5) {
    vec4 prev = texture2D(uPrevAccumTex, vUv);
    float prevScaled = prev.r * 255.0 * 256.0 + prev.g * 255.0;
    prevTotal = (prevScaled / 65535.0) * ${WEATHER_MAP_SCALE_KWH.toFixed(1)};
  }
  float add = 0.0;
  for (int i = 0; i < 24; i++) {
    vec3 sd = uSunDirs[i];
    if (uWeights[i] > 0.0 && sd.z > 0.005) {
      add += computeTerrainShadow(demUv, sd, uStepDistMeters) * uWeights[i];
    }
  }
  float scaled = floor(clamp((prevTotal + add) / ${WEATHER_MAP_SCALE_KWH.toFixed(1)}, 0.0, 1.0) * 65535.0 + 0.5);
  gl_FragColor = vec4(floor(scaled / 256.0) / 255.0, mod(scaled, 256.0) / 255.0, 0.0, 1.0);
}
`;

// Adds the diffuse light: annual diffuse irradiation on open ground times the sky view factor of the pixel.
const WEATHER_FINAL_FRAGMENT_SHADER = /* glsl */ `
precision highp float;
varying vec2 vUv;

${GLSL_HEIGHT_SAMPLER}

uniform sampler2D uPrevAccumTex;
uniform float uDiffuseTotal;
uniform float uStepDistMeters;

float skyViewFactor(vec2 startUv) {
  float h0 = sampleHeightBilinear(startUv);
  vec2 spanMeters = vec2(
    uDemBoundsMerc.y - uDemBoundsMerc.x,
    uDemBoundsMerc.w - uDemBoundsMerc.z
  ) * uCosLat;
  float sum = 0.0;
  for (int a = 0; a < 12; a++) {
    float az = (float(a) + 0.5) / 12.0 * 6.2831853;
    vec2 dir = vec2(sin(az), cos(az)); // east, north
    vec2 uvPerMeter = vec2(dir.x / spanMeters.x, -dir.y / spanMeters.y);
    float maxTan = 0.0;
    float dist = uStepDistMeters;
    for (int i = 0; i < 26; i++) {
      vec2 su = startUv + uvPerMeter * dist;
      if (su.x < 0.0 || su.x > 1.0 || su.y < 0.0 || su.y > 1.0) break;
      maxTan = max(maxTan, (sampleHeightBilinear(su) - h0) / dist);
      dist += uStepDistMeters * (1.0 + float(i) * 0.12);
    }
    sum += 1.0 / (1.0 + maxTan * maxTan); // cos^2 of the horizon angle
  }
  return sum / 12.0;
}

void main() {
  vec2 demUv = vec2(vUv.x, 1.0 - vUv.y);
  vec4 prev = texture2D(uPrevAccumTex, vUv);
  float beam = ((prev.r * 255.0 * 256.0 + prev.g * 255.0) / 65535.0) * ${WEATHER_MAP_SCALE_KWH.toFixed(1)};
  float total = beam + uDiffuseTotal * skyViewFactor(demUv);
  float scaled = floor(clamp(total / ${WEATHER_MAP_SCALE_KWH.toFixed(1)}, 0.0, 1.0) * 65535.0 + 0.5);
  gl_FragColor = vec4(floor(scaled / 256.0) / 255.0, mod(scaled, 256.0) / 255.0, 0.0, 1.0);
}
`;

export class GpuSolarBaker {
  private scene: THREE.Scene;
  private camera: THREE.OrthographicCamera;
  private quadGeo: THREE.PlaneGeometry;
  private dailyTarget: THREE.WebGLRenderTarget;
  private annualTargetA: THREE.WebGLRenderTarget;
  private annualTargetB: THREE.WebGLRenderTarget;
  private dailyMat: THREE.ShaderMaterial;
  private annualMat: THREE.ShaderMaterial;
  private quadMesh: THREE.Mesh;
  private weatherTargetA: THREE.WebGLRenderTarget;
  private weatherTargetB: THREE.WebGLRenderTarget;
  private weatherFinalTarget: THREE.WebGLRenderTarget;
  private weatherMat: THREE.ShaderMaterial;
  private weatherFinalMat: THREE.ShaderMaterial;

  constructor(size = 256) {
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadGeo = new THREE.PlaneGeometry(2, 2);

    const rtOpts: THREE.RenderTargetOptions = {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: false,
      stencilBuffer: false,
    };

    this.dailyTarget = new THREE.WebGLRenderTarget(size, size, rtOpts);
    this.annualTargetA = new THREE.WebGLRenderTarget(size, size, rtOpts);
    this.annualTargetB = new THREE.WebGLRenderTarget(size, size, rtOpts);

    this.weatherTargetA = new THREE.WebGLRenderTarget(size, size, rtOpts);
    this.weatherTargetB = new THREE.WebGLRenderTarget(size, size, rtOpts);
    this.weatherFinalTarget = new THREE.WebGLRenderTarget(size, size, rtOpts);

    const dummyTex = new THREE.DataTexture(new Float32Array([0]), 1, 1, THREE.RedFormat, THREE.FloatType);
    dummyTex.needsUpdate = true;

    this.dailyMat = new THREE.ShaderMaterial({
      vertexShader: BAKE_VERTEX_SHADER,
      fragmentShader: DAILY_BAKE_FRAGMENT_SHADER,
      uniforms: {
        uHeightTex: { value: dummyTex },
        uHeightTexSize: { value: new THREE.Vector2(1, 1) },
        uDemBoundsMerc: { value: new THREE.Vector4() },
        uCosLat: { value: 1 },
        uSunDirs: { value: Array.from({ length: 36 }, () => new THREE.Vector3()) },
        uDtHours: { value: 0.5 },
        uStepDistMeters: { value: 100 },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.annualMat = new THREE.ShaderMaterial({
      vertexShader: BAKE_VERTEX_SHADER,
      fragmentShader: ANNUAL_MONTH_BAKE_FRAGMENT_SHADER,
      uniforms: {
        uHeightTex: { value: dummyTex },
        uHeightTexSize: { value: new THREE.Vector2(1, 1) },
        uDemBoundsMerc: { value: new THREE.Vector4() },
        uCosLat: { value: 1 },
        uPrevAccumTex: { value: this.annualTargetA.texture },
        uSunDirs: { value: Array.from({ length: 28 }, () => new THREE.Vector3()) },
        uMonthWeightHours: { value: 15 },
        uStepDistMeters: { value: 110 },
        uIsFirstPass: { value: 1.0 },
      },
      depthTest: false,
      depthWrite: false,
    });

    const demUniforms = () => ({
      uHeightTex: { value: dummyTex },
      uHeightTexSize: { value: new THREE.Vector2(1, 1) },
      uDemBoundsMerc: { value: new THREE.Vector4() },
      uCosLat: { value: 1 },
      uPrevAccumTex: { value: this.weatherTargetA.texture },
      uStepDistMeters: { value: 110 },
    });
    this.weatherMat = new THREE.ShaderMaterial({
      vertexShader: BAKE_VERTEX_SHADER,
      fragmentShader: WEATHER_MONTH_FRAGMENT_SHADER,
      uniforms: {
        ...demUniforms(),
        uSunDirs: { value: Array.from({ length: WEATHER_SLOTS }, () => new THREE.Vector3()) },
        uWeights: { value: new Array<number>(WEATHER_SLOTS).fill(0) },
        uIsFirstPass: { value: 1.0 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.weatherFinalMat = new THREE.ShaderMaterial({
      vertexShader: BAKE_VERTEX_SHADER,
      fragmentShader: WEATHER_FINAL_FRAGMENT_SHADER,
      uniforms: { ...demUniforms(), uDiffuseTotal: { value: 0 } },
      depthTest: false,
      depthWrite: false,
    });

    this.quadMesh = new THREE.Mesh(this.quadGeo, this.dailyMat);
    this.scene.add(this.quadMesh);
  }

  bakeDaily(
    renderer: THREE.WebGLRenderer,
    dataset: TerrainDataset,
    heightTex: THREE.DataTexture,
    dayOfYear: number
  ): THREE.Texture {
    const { sunriseHour, sunsetHour } = getSunriseSunsetApprox(
      dataset.centerLat,
      dataset.centerLon,
      dayOfYear
    );
    const startH = Math.max(2, sunriseHour - 0.2);
    const endH = Math.min(22.5, sunsetHour + 0.2);
    const span = Math.max(1, endH - startH);
    const dtHours = span / 36;

    const dirs = this.dailyMat.uniforms.uSunDirs.value as THREE.Vector3[];
    for (let i = 0; i < 36; i++) {
      const h = startH + (i + 0.5) * dtHours;
      const pos = getSolarPosition(dataset.centerLat, dataset.centerLon, dayOfYear, h);
      dirs[i].set(pos.sunDirENU[0], pos.sunDirENU[1], pos.sunDirENU[2]);
    }

    this.dailyMat.uniforms.uHeightTex.value = heightTex;
    this.dailyMat.uniforms.uHeightTexSize.value.set(dataset.gridWidth, dataset.gridHeight);
    this.dailyMat.uniforms.uDemBoundsMerc.value.set(
      dataset.boundsMerc.minX,
      dataset.boundsMerc.maxX,
      dataset.boundsMerc.minY,
      dataset.boundsMerc.maxY
    );
    this.dailyMat.uniforms.uCosLat.value = dataset.cosLat;
    this.dailyMat.uniforms.uDtHours.value = dtHours;
    this.dailyMat.uniforms.uStepDistMeters.value = Math.max(45, dataset.metersPerSample * 1.15);

    this.quadMesh.material = this.dailyMat;
    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(this.dailyTarget);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(prevTarget);

    return this.dailyTarget.texture;
  }

  bakeAnnualMonthStep(
    renderer: THREE.WebGLRenderer,
    dataset: TerrainDataset,
    heightTex: THREE.DataTexture,
    monthIndex: number
  ): THREE.Texture {
    const daysInMonth = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][monthIndex];
    const doy = monthDayToDayOfYear(monthIndex, 15);
    const { sunriseHour, sunsetHour } = getSunriseSunsetApprox(
      dataset.centerLat,
      dataset.centerLon,
      doy
    );
    const startH = Math.max(2, sunriseHour - 0.2);
    const endH = Math.min(22.5, sunsetHour + 0.2);
    const span = Math.max(1, endH - startH);
    const dtHours = span / 28;

    const dirs = this.annualMat.uniforms.uSunDirs.value as THREE.Vector3[];
    for (let i = 0; i < 28; i++) {
      const h = startH + (i + 0.5) * dtHours;
      const pos = getSolarPosition(dataset.centerLat, dataset.centerLon, doy, h);
      dirs[i].set(pos.sunDirENU[0], pos.sunDirENU[1], pos.sunDirENU[2]);
    }

    const writeToA = monthIndex % 2 === 0;
    const readTarget = writeToA ? this.annualTargetB : this.annualTargetA;
    const writeTarget = writeToA ? this.annualTargetA : this.annualTargetB;

    this.annualMat.uniforms.uHeightTex.value = heightTex;
    this.annualMat.uniforms.uHeightTexSize.value.set(dataset.gridWidth, dataset.gridHeight);
    this.annualMat.uniforms.uDemBoundsMerc.value.set(
      dataset.boundsMerc.minX,
      dataset.boundsMerc.maxX,
      dataset.boundsMerc.minY,
      dataset.boundsMerc.maxY
    );
    this.annualMat.uniforms.uCosLat.value = dataset.cosLat;
    this.annualMat.uniforms.uPrevAccumTex.value = readTarget.texture;
    this.annualMat.uniforms.uMonthWeightHours.value = daysInMonth * dtHours;
    this.annualMat.uniforms.uStepDistMeters.value = Math.max(55, dataset.metersPerSample * 1.25);
    this.annualMat.uniforms.uIsFirstPass.value = monthIndex === 0 ? 1.0 : 0.0;

    this.quadMesh.material = this.annualMat;
    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(writeTarget);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(prevTarget);

    return writeTarget.texture;
  }

  private setDem(mat: THREE.ShaderMaterial, dataset: TerrainDataset, heightTex: THREE.DataTexture) {
    mat.uniforms.uHeightTex.value = heightTex;
    mat.uniforms.uHeightTexSize.value.set(dataset.gridWidth, dataset.gridHeight);
    mat.uniforms.uDemBoundsMerc.value.set(
      dataset.boundsMerc.minX,
      dataset.boundsMerc.maxX,
      dataset.boundsMerc.minY,
      dataset.boundsMerc.maxY
    );
    mat.uniforms.uCosLat.value = dataset.cosLat;
  }

  /**
   * One month of the real-weather map. For every clock hour the sun direction (average over the month)
   * and the direct irradiation that really arrived at that hour in the month; shading is evaluated per
   * pixel, so the time-of-day pattern of the weather (sunny mornings, cloudy afternoons) is kept.
   */
  bakeWeatherMonthStep(
    renderer: THREE.WebGLRenderer,
    dataset: TerrainDataset,
    heightTex: THREE.DataTexture,
    monthIndex: number,
    sunDirs: Float32Array,
    weights: Float32Array
  ): void {
    const dirs = this.weatherMat.uniforms.uSunDirs.value as THREE.Vector3[];
    const w = this.weatherMat.uniforms.uWeights.value as number[];
    for (let i = 0; i < WEATHER_SLOTS; i++) {
      dirs[i].set(sunDirs[i * 3], sunDirs[i * 3 + 1], sunDirs[i * 3 + 2]);
      w[i] = weights[i];
    }
    const writeToA = monthIndex % 2 === 0;
    const readTarget = writeToA ? this.weatherTargetB : this.weatherTargetA;
    const writeTarget = writeToA ? this.weatherTargetA : this.weatherTargetB;
    this.setDem(this.weatherMat, dataset, heightTex);
    this.weatherMat.uniforms.uPrevAccumTex.value = readTarget.texture;
    this.weatherMat.uniforms.uStepDistMeters.value = Math.max(55, dataset.metersPerSample * 1.25);
    this.weatherMat.uniforms.uIsFirstPass.value = monthIndex === 0 ? 1.0 : 0.0;
    this.quadMesh.material = this.weatherMat;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(writeTarget);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(prev);
  }

  /** Adds the diffuse light (annual open-sky diffuse x sky view factor); returns the final map pixels. */
  bakeWeatherFinal(
    renderer: THREE.WebGLRenderer,
    dataset: TerrainDataset,
    heightTex: THREE.DataTexture,
    lastMonthIndex: number,
    diffuseTotalKwh: number
  ): { size: number; pixels: Uint8Array } {
    const source = lastMonthIndex % 2 === 0 ? this.weatherTargetA : this.weatherTargetB;
    this.setDem(this.weatherFinalMat, dataset, heightTex);
    this.weatherFinalMat.uniforms.uPrevAccumTex.value = source.texture;
    this.weatherFinalMat.uniforms.uDiffuseTotal.value = diffuseTotalKwh;
    this.weatherFinalMat.uniforms.uStepDistMeters.value = Math.max(45, dataset.metersPerSample * 1.2);
    this.quadMesh.material = this.weatherFinalMat;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.weatherFinalTarget);
    renderer.render(this.scene, this.camera);
    const size = this.weatherFinalTarget.width;
    const pixels = new Uint8Array(size * size * 4);
    renderer.readRenderTargetPixels(this.weatherFinalTarget, 0, 0, size, size, pixels);
    renderer.setRenderTarget(prev);
    return { size, pixels };
  }

  static decodeWeatherGrid(pixels: Uint8Array, size: number): Float32Array {
    const out = new Float32Array(size * size);
    for (let i = 0; i < size * size; i++) {
      out[i] = ((pixels[i * 4] * 256 + pixels[i * 4 + 1]) / 65535) * WEATHER_MAP_SCALE_KWH;
    }
    return out;
  }

  /** Raw RGBA8 pixels of the last daily bake (what the overlay shader samples). */
  readDailyPixels(renderer: THREE.WebGLRenderer): { size: number; pixels: Uint8Array } {
    const size = this.dailyTarget.width;
    const pixels = new Uint8Array(size * size * 4);
    renderer.readRenderTargetPixels(this.dailyTarget, 0, 0, size, size, pixels);
    return { size, pixels };
  }

  /** Raw RGBA8 pixels of the annual accumulation after the given (last) month index. */
  readAnnualPixels(
    renderer: THREE.WebGLRenderer,
    lastMonthIndex: number
  ): { size: number; pixels: Uint8Array } {
    const target = lastMonthIndex % 2 === 0 ? this.annualTargetA : this.annualTargetB;
    const size = target.width;
    const pixels = new Uint8Array(size * size * 4);
    renderer.readRenderTargetPixels(target, 0, 0, size, size, pixels);
    return { size, pixels };
  }

  get dailyTexture(): THREE.Texture {
    return this.dailyTarget.texture;
  }

  /** Blocks until the GPU has finished all queued work (keeps progress bars honest). */
  static finish(renderer: THREE.WebGLRenderer): void {
    try {
      renderer.getContext().finish();
    } catch {
      // ignore
    }
  }

  static decodeDailyGrid(
    pixels: Uint8Array,
    size: number
  ): { size: number; litHours: Float32Array; potHours: Float32Array } {
    const litHours = new Float32Array(size * size);
    const potHours = new Float32Array(size * size);
    for (let i = 0; i < size * size; i++) {
      const idx = i * 4;
      const scaled = pixels[idx] * 256 + pixels[idx + 1];
      litHours[i] = (scaled / 65535) * 24;
      potHours[i] = (pixels[idx + 2] / 255) * 24;
    }
    return { size, litHours, potHours };
  }

  static decodeAnnualGrid(
    pixels: Uint8Array,
    size: number
  ): { size: number; annualHours: Float32Array } {
    const annualHours = new Float32Array(size * size);
    for (let i = 0; i < size * size; i++) {
      const idx = i * 4;
      const scaled = pixels[idx] * 256 + pixels[idx + 1];
      annualHours[i] = (scaled / 65535) * 4500;
    }
    return { size, annualHours };
  }

  /**
   * Re-creates a bake texture from stored pixels. Orientation matches a render-target
   * texture (rows are in GL order, flipY=false), so the overlay shader samples it unchanged.
   */
  static textureFromPixels(pixels: Uint8Array, size: number): THREE.DataTexture {
    const tex = new THREE.DataTexture(
      pixels,
      size,
      size,
      THREE.RGBAFormat,
      THREE.UnsignedByteType
    );
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.flipY = false;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    return tex;
  }

  dispose(): void {
    this.quadGeo.dispose();
    this.dailyTarget.dispose();
    this.annualTargetA.dispose();
    this.annualTargetB.dispose();
    this.weatherTargetA.dispose();
    this.weatherTargetB.dispose();
    this.weatherFinalTarget.dispose();
    this.weatherMat.dispose();
    this.weatherFinalMat.dispose();
    this.dailyMat.dispose();
    this.annualMat.dispose();
  }
}
