/**
 * Panel model: data-driven description of a PV panel type.
 *
 * A model is a small JSON document (schema "helioteren.panel/2") made of
 *   - `params`:   named numeric parameters with min / max / default (they become sliders in the UI)
 *   - `formulas`: optional formulas for individual stages of the power calculation. Geometry,
 *                 sun position and terrain shading stay in the application; a model only describes
 *                 what is specific to the panel.
 *
 * Pipeline per time step (see solarMath.analyzeSolarPanelArray):
 *   iam        -> multiplier for direct light on the front face, from the angle of incidence `aoi`
 *   cellTemp   -> cell temperature [C] from `tAmb`, `poa`, `wind` and the mounting coefficients `u0`, `u1`
 *                 (default: Faiman model  tAmb + poa / (u0 + u1 * wind))
 *   tempFactor -> power multiplier from cell temperature `tCell`
 *   lowLight   -> power multiplier from irradiance `poa` (low-light efficiency)
 *   losses     -> constant multiplier (soiling, mismatch, wiring, inverter ...)
 *
 * The parameter named `bifaciality` is special: the application uses it for rear-side gain
 * (0 or missing = single-sided panel).
 */

import { compileExpression, ExprError, RESERVED_NAMES, type CompiledExpr } from './panelExpr';

export const PANEL_SCHEMA = 'helioteren.panel/2';
export const MAX_PANEL_FILE_CHARS = 64 * 1024;

export type LocalizedText = string | Record<string, string>;

export interface PanelParamDef {
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  label?: LocalizedText;
}

export type PanelStageName = 'iam' | 'cellTemp' | 'tempFactor' | 'lowLight' | 'losses';
export const PANEL_STAGES: readonly PanelStageName[] = [
  'iam',
  'cellTemp',
  'tempFactor',
  'lowLight',
  'losses',
];

export interface PanelModel {
  schema: typeof PANEL_SCHEMA;
  id: string;
  name: string;
  author?: string;
  description?: LocalizedText;
  module?: { wp?: number; widthM?: number; heightM?: number };
  params: Record<string, PanelParamDef>;
  formulas: Partial<Record<PanelStageName, string>>;
  visual?: { color?: string };
  /** Set by the registry for built-in presets. Never read from files. */
  builtin?: boolean;
}

// ---------------------------------------------------------------------------------------------
// Variable slots
// ---------------------------------------------------------------------------------------------

export const VAR_NAMES = [
  'aoi', // angle of incidence of the direct beam on the front face [deg]
  'tilt', // panel tilt [deg]
  'azimuth', // panel azimuth [deg, 0 = N, 180 = S]
  'sunAlt', // sun altitude [deg]
  'sunAz', // sun azimuth [deg]
  'month', // 0..11
  'elevation', // ground elevation [m a.s.l.]
  'albedo', // ground albedo 0..1
  'dni', // direct normal irradiance [W/m2]
  'poa', // effective plane-of-array irradiance incl. rear gain [W/m2]
  'tAmb', // ambient air temperature [C]
  'tCell', // cell temperature [C]
  'wind', // wind speed at module height [m/s] (1 m/s when no weather data is loaded)
  'u0', // mounting: constant heat-loss coefficient [W/m2K] (see utils/mounting.ts)
  'u1', // mounting: wind-dependent heat-loss coefficient [W s/m3K]
] as const;

export type VarName = (typeof VAR_NAMES)[number];
export const SLOT = Object.fromEntries(VAR_NAMES.map((n, i) => [n, i])) as Record<VarName, number>;
export const VAR_COUNT = VAR_NAMES.length;

const BASE_VARS: VarName[] = [
  'aoi',
  'tilt',
  'azimuth',
  'sunAlt',
  'sunAz',
  'month',
  'elevation',
  'albedo',
  'dni',
];
const STAGE_VARS: Record<PanelStageName, VarName[]> = {
  iam: BASE_VARS,
  cellTemp: [...BASE_VARS, 'poa', 'tAmb', 'wind', 'u0', 'u1'],
  tempFactor: [...BASE_VARS, 'poa', 'tAmb', 'tCell'],
  lowLight: [...BASE_VARS, 'poa', 'tAmb', 'tCell'],
  losses: BASE_VARS,
};
const STAGE_DEFAULTS: Record<PanelStageName, string> = {
  iam: '1',
  cellTemp: 'tAmb + poa / (u0 + u1 * wind)',
  tempFactor: '1',
  lowLight: '1',
  losses: '1',
};
const STAGE_RANGE: Record<PanelStageName, [number, number]> = {
  iam: [0, 1.2],
  cellTemp: [-100, 200],
  tempFactor: [0, 1.5],
  lowLight: [0, 1.5],
  losses: [0, 1],
};
const STAGE_FALLBACK: Record<PanelStageName, number> = {
  iam: 0,
  cellTemp: 25,
  tempFactor: 1,
  lowLight: 1,
  losses: 1,
};

// ---------------------------------------------------------------------------------------------
// Compilation + instances
// ---------------------------------------------------------------------------------------------

export interface CompiledPanel {
  model: PanelModel;
  paramNames: string[];
  stages: Record<PanelStageName, CompiledExpr>;
}

export function compilePanel(model: PanelModel): CompiledPanel {
  const paramNames = Object.keys(model.params);
  const stages = {} as Record<PanelStageName, CompiledExpr>;
  for (const stage of PANEL_STAGES) {
    const slots = new Map<string, number>();
    for (const v of STAGE_VARS[stage]) slots.set(v, SLOT[v]);
    paramNames.forEach((p, i) => slots.set(p, VAR_COUNT + i));
    const src = model.formulas[stage] ?? STAGE_DEFAULTS[stage];
    try {
      stages[stage] = compileExpression(src, slots);
    } catch (err) {
      const msg = err instanceof ExprError ? err.message : 'invalid expression';
      throw new ExprError(`formulas.${stage}: ${msg}`);
    }
  }
  return { model, paramNames, stages };
}

export interface PanelInstance {
  model: PanelModel;
  /** Writable input slots (see SLOT) followed by parameter values. */
  env: Float64Array;
  bifaciality: number;
  iam(): number;
  cellTemp(): number;
  tempFactor(): number;
  lowLight(): number;
  losses(): number;
}

export function resolveParamValue(def: PanelParamDef, override: unknown): number {
  const v = typeof override === 'number' && Number.isFinite(override) ? override : def.value;
  return Math.min(def.max, Math.max(def.min, v));
}

export function instantiatePanel(
  compiled: CompiledPanel,
  overrides?: Record<string, number> | null
): PanelInstance {
  const env = new Float64Array(VAR_COUNT + compiled.paramNames.length);
  let bifaciality = 0;
  compiled.paramNames.forEach((p, i) => {
    const def = compiled.model.params[p];
    const ov =
      overrides && Object.prototype.hasOwnProperty.call(overrides, p) ? overrides[p] : undefined;
    const value = resolveParamValue(def, ov);
    env[VAR_COUNT + i] = value;
    if (p === 'bifaciality') bifaciality = Math.min(1, Math.max(0, value));
  });

  const run = (stage: PanelStageName) => (): number => {
    const v = compiled.stages[stage](env);
    if (!Number.isFinite(v)) return STAGE_FALLBACK[stage];
    const [lo, hi] = STAGE_RANGE[stage];
    return v < lo ? lo : v > hi ? hi : v;
  };

  return {
    model: compiled.model,
    env,
    bifaciality,
    iam: run('iam'),
    cellTemp: run('cellTemp'),
    tempFactor: run('tempFactor'),
    lowLight: run('lowLight'),
    losses: run('losses'),
  };
}

// ---------------------------------------------------------------------------------------------
// Validation of untrusted input
// ---------------------------------------------------------------------------------------------

export type PanelParseResult = { ok: true; model: PanelModel } | { ok: false; error: string };

const ID_RE = /^[a-z0-9][a-z0-9._-]{0,47}$/;
const PARAM_RE = /^[A-Za-z_][A-Za-z0-9_]{0,23}$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function fin(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}
function str(v: unknown, max: number): string | null {
  return typeof v === 'string' && v.length <= max ? v : null;
}

function readLocalized(v: unknown, field: string, max = 80): LocalizedText | undefined {
  if (v === undefined) return undefined;
  const s = str(v, max);
  if (s !== null) return s;
  if (isPlainObject(v)) {
    const out: Record<string, string> = {};
    const keys = Object.keys(v);
    if (keys.length > 8) throw new ExprError(`${field}: too many languages`);
    for (const k of keys) {
      if (!/^[a-z]{2,3}$/.test(k)) throw new ExprError(`${field}: bad language key`);
      const val = str(v[k], max);
      if (val === null) throw new ExprError(`${field}.${k}: must be a short string`);
      out[k] = val;
    }
    return out;
  }
  throw new ExprError(`${field}: must be a string or an object of strings`);
}

export function validatePanelModel(raw: unknown): PanelModel {
  if (!isPlainObject(raw)) throw new ExprError('File must contain a JSON object');
  if (raw.schema !== PANEL_SCHEMA) throw new ExprError(`schema must be "${PANEL_SCHEMA}"`);

  const id = typeof raw.id === 'string' && ID_RE.test(raw.id) ? raw.id : null;
  if (!id) throw new ExprError('id: use 1-48 chars a-z 0-9 . _ - (starting with a letter or digit)');
  const name = str(raw.name, 80)?.trim();
  if (!name) throw new ExprError('name: required, up to 80 characters');

  const model: PanelModel = { schema: PANEL_SCHEMA, id, name, params: {}, formulas: {} };

  if (raw.author !== undefined) {
    const a = str(raw.author, 80);
    if (a === null) throw new ExprError('author: up to 80 characters');
    model.author = a;
  }
  if (raw.description !== undefined) {
    model.description = readLocalized(raw.description, 'description', 400);
  }

  if (raw.module !== undefined) {
    if (!isPlainObject(raw.module)) throw new ExprError('module: must be an object');
    const m: NonNullable<PanelModel['module']> = {};
    const { wp, widthM, heightM } = raw.module;
    if (wp !== undefined) {
      if (!fin(wp) || wp < 1 || wp > 2000) throw new ExprError('module.wp: 1..2000');
      m.wp = wp;
    }
    if (widthM !== undefined) {
      if (!fin(widthM) || widthM < 0.1 || widthM > 5) throw new ExprError('module.widthM: 0.1..5');
      m.widthM = widthM;
    }
    if (heightM !== undefined) {
      if (!fin(heightM) || heightM < 0.1 || heightM > 5) {
        throw new ExprError('module.heightM: 0.1..5');
      }
      m.heightM = heightM;
    }
    model.module = m;
  }

  if (raw.params !== undefined) {
    if (!isPlainObject(raw.params)) throw new ExprError('params: must be an object');
    const names = Object.keys(raw.params);
    if (names.length > 24) throw new ExprError('params: at most 24 parameters');
    for (const p of names) {
      if (!PARAM_RE.test(p) || RESERVED_NAMES.has(p) || (VAR_NAMES as readonly string[]).includes(p)) {
        throw new ExprError(`params.${p}: invalid or reserved name`);
      }
      const d = raw.params[p];
      if (!isPlainObject(d)) throw new ExprError(`params.${p}: must be an object`);
      if (!fin(d.value) || !fin(d.min) || !fin(d.max)) {
        throw new ExprError(`params.${p}: value, min and max must be numbers`);
      }
      if (d.min > d.max || d.value < d.min || d.value > d.max) {
        throw new ExprError(`params.${p}: need min <= value <= max`);
      }
      if (Math.abs(d.min) > 1e6 || Math.abs(d.max) > 1e6) {
        throw new ExprError(`params.${p}: range too large`);
      }
      const def: PanelParamDef = { value: d.value, min: d.min, max: d.max };
      if (d.step !== undefined) {
        if (!fin(d.step) || d.step <= 0) throw new ExprError(`params.${p}.step: must be > 0`);
        def.step = d.step;
      }
      if (d.unit !== undefined) {
        const u = str(d.unit, 12);
        if (u === null) throw new ExprError(`params.${p}.unit: up to 12 characters`);
        def.unit = u;
      }
      const label = readLocalized(d.label, `params.${p}.label`);
      if (label !== undefined) def.label = label;
      model.params[p] = def;
    }
  }

  if (raw.formulas !== undefined) {
    if (!isPlainObject(raw.formulas)) throw new ExprError('formulas: must be an object');
    for (const stage of PANEL_STAGES) {
      const f = raw.formulas[stage];
      if (f === undefined) continue;
      if (typeof f !== 'string') throw new ExprError(`formulas.${stage}: must be a string`);
      model.formulas[stage] = f;
    }
  }

  if (raw.visual !== undefined) {
    if (!isPlainObject(raw.visual)) throw new ExprError('visual: must be an object');
    if (raw.visual.color !== undefined) {
      if (typeof raw.visual.color !== 'string' || !COLOR_RE.test(raw.visual.color)) {
        throw new ExprError('visual.color: use #rrggbb');
      }
      model.visual = { color: raw.visual.color };
    }
  }

  // Compile (throws on bad formulas) and sanity-check outputs over a grid of inputs.
  const compiled = compilePanel(model);
  sanityCheck(compiled);
  return model;
}

function sanityCheck(compiled: CompiledPanel): void {
  const names = compiled.paramNames;
  const variants: Array<Record<string, number>> = [{}];
  variants.push(Object.fromEntries(names.map((p) => [p, compiled.model.params[p].min])));
  variants.push(Object.fromEntries(names.map((p) => [p, compiled.model.params[p].max])));

  const aoiGrid = [0, 30, 60, 85, 90];
  const poaGrid = [0, 1, 100, 600, 1000, 1200];
  const tAmbGrid = [-30, 0, 25, 45];
  const tCellGrid = [-40, 25, 90];

  const mountCombos: Array<[number, number, number]> = [
    [25, 6.84, 1], // open rack
    [8, 0, 0], // worst case: hot, no wind cooling
    [40, 12, 15], // best case: strongly cooled
  ];
  for (const ov of variants) for (const [u0, u1, wind] of mountCombos) {
    const inst = instantiatePanel(compiled, ov);
    const env = inst.env;
    env[SLOT.u0] = u0;
    env[SLOT.u1] = u1;
    env[SLOT.wind] = wind;
    env[SLOT.tilt] = 35;
    env[SLOT.azimuth] = 180;
    env[SLOT.sunAlt] = 30;
    env[SLOT.sunAz] = 180;
    env[SLOT.month] = 5;
    env[SLOT.elevation] = 800;
    env[SLOT.albedo] = 0.25;
    env[SLOT.dni] = 800;
    for (const aoi of aoiGrid) {
      env[SLOT.aoi] = aoi;
      checkRange('iam', compiled.stages.iam(env));
      for (const poa of poaGrid) {
        env[SLOT.poa] = poa;
        for (const ta of tAmbGrid) {
          env[SLOT.tAmb] = ta;
          checkRange('cellTemp', compiled.stages.cellTemp(env));
          for (const tc of tCellGrid) {
            env[SLOT.tCell] = tc;
            checkRange('tempFactor', compiled.stages.tempFactor(env));
            checkRange('lowLight', compiled.stages.lowLight(env));
          }
        }
      }
    }
    checkRange('losses', compiled.stages.losses(env));
  }
}

function checkRange(stage: PanelStageName, v: number): void {
  const [lo, hi] = STAGE_RANGE[stage];
  if (!Number.isFinite(v) || v < lo || v > hi) {
    throw new ExprError(
      `formulas.${stage}: result ${Number.isFinite(v) ? v.toFixed(3) : String(v)} outside ${lo}..${hi} for some inputs`
    );
  }
}

export function parsePanelModelText(text: string): PanelParseResult {
  if (text.length > MAX_PANEL_FILE_CHARS) {
    return { ok: false, error: `File larger than ${MAX_PANEL_FILE_CHARS / 1024} kB` };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: 'Not valid JSON' };
  }
  try {
    return { ok: true, model: validatePanelModel(raw) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Invalid panel file' };
  }
}

export function serializePanelModel(model: PanelModel): string {
  const { builtin: _builtin, ...rest } = model;
  void _builtin;
  return JSON.stringify(rest, null, 2);
}

export function localizeText(text: LocalizedText | undefined, locale: string, fallback = ''): string {
  if (text === undefined) return fallback;
  if (typeof text === 'string') return text;
  return text[locale] ?? text.en ?? Object.values(text)[0] ?? fallback;
}

// ---------------------------------------------------------------------------------------------
// Built-in presets (expressed as data, exactly like a user file)
// ---------------------------------------------------------------------------------------------

const IAM_GLASS =
  'interp(aoi, [0, 30, 50, 60, 70, 80, 85, 90], [1, 0.996, 0.972, 0.95, 0.904, 0.762, 0.475, 0])';
const IAM_AR =
  'interp(aoi, [0, 30, 50, 60, 70, 80, 85, 90], [1, 0.997, 0.977, 0.957, 0.915, 0.78, 0.5, 0])';
const LOW_LIGHT =
  'interp(poa, [0, 50, 200, 600, 1000, 2000], [0.8, 0.94, 0.98, 1, 1, 1])';
const LOSSES = '(1 - soiling / 100) * (1 - mismatch / 100) * (1 - wiring / 100) * inverter / 100';
const TEMP_FACTOR = '1 + gamma / 100 * (tCell - 25)';
const CELL_TEMP = 'tAmb + poa / (u0 + u1 * wind)';

const L = (pl: string, en: string, eo: string): LocalizedText => ({ pl, en, eo });

function commonParams(
  gamma: number,
  mismatch: number,
  inverter: number
): Record<string, PanelParamDef> {
  return {
    gamma: {
      value: gamma,
      min: -0.6,
      max: 0,
      step: 0.01,
      unit: '%/°C',
      label: L('Współczynnik temp. mocy (γ)', 'Power temp. coefficient (γ)', 'Temperatura koeficiento (γ)'),
    },
    soiling: {
      value: 3,
      min: 0,
      max: 15,
      step: 0.5,
      unit: '%',
      label: L('Zabrudzenie', 'Soiling', 'Malpuraĵo'),
    },
    mismatch: {
      value: mismatch,
      min: 0,
      max: 8,
      step: 0.5,
      unit: '%',
      label: L('Niedopasowanie modułów', 'Module mismatch', 'Modula malakordo'),
    },
    wiring: {
      value: 2,
      min: 0,
      max: 8,
      step: 0.5,
      unit: '%',
      label: L('Straty na okablowaniu', 'Wiring losses', 'Kablaj perdoj'),
    },
    inverter: {
      value: inverter,
      min: 90,
      max: 99.5,
      step: 0.1,
      unit: '%',
      label: L('Sprawność falownika', 'Inverter efficiency', 'Efikeco de invetilo'),
    },
  };
}

export const BUILTIN_PANEL_MODELS: PanelModel[] = [
  {
    schema: PANEL_SCHEMA,
    id: 'monofacial',
    name: 'Monofacial',
    description: L(
      'Standardowy panel jednostronny mono-Si (PERC).',
      'Standard single-sided mono-Si module (PERC).',
      'Norma unuflanka mono-Si modulo (PERC).'
    ),
    module: { wp: 430, widthM: 1.134, heightM: 1.722 },
    params: commonParams(-0.35, 2, 96.5),
    formulas: {
      iam: IAM_GLASS,
      cellTemp: CELL_TEMP,
      tempFactor: TEMP_FACTOR,
      lowLight: LOW_LIGHT,
      losses: LOSSES,
    },
    visual: { color: '#94a3b8' },
    builtin: true,
  },
  {
    schema: PANEL_SCHEMA,
    id: 'bifacial',
    name: 'Bifacial TOPCon',
    description: L(
      'Panel dwustronny TOPCon, bifacjalność 75%.',
      'Double-sided TOPCon module, bifaciality 75%.',
      'Duflanka TOPCon modulo, dufaceco 75%.'
    ),
    module: { wp: 440, widthM: 1.134, heightM: 1.762 },
    params: {
      bifaciality: {
        value: 0.75,
        min: 0,
        max: 1,
        step: 0.01,
        label: L('Bifacjalność (tył/przód)', 'Bifaciality (rear/front)', 'Dufaceco (malantaŭo/antaŭo)'),
      },
      ...commonParams(-0.3, 2.5, 96.5),
    },
    formulas: {
      iam: IAM_GLASS,
      cellTemp: CELL_TEMP,
      tempFactor: TEMP_FACTOR,
      lowLight: LOW_LIGHT,
      losses: LOSSES,
    },
    visual: { color: '#475569' },
    builtin: true,
  },
  {
    schema: PANEL_SCHEMA,
    id: 'bifacial_hjt',
    name: 'Bifacial HJT',
    description: L(
      'Panel dwustronny HJT, bifacjalność 88%, niski współczynnik temperaturowy.',
      'Double-sided heterojunction module, bifaciality 88%, low temperature coefficient.',
      'Duflanka HJT modulo, dufaceco 88%, malalta temperatura koeficiento.'
    ),
    module: { wp: 450, widthM: 1.134, heightM: 1.762 },
    params: {
      bifaciality: {
        value: 0.88,
        min: 0,
        max: 1,
        step: 0.01,
        label: L('Bifacjalność (tył/przód)', 'Bifaciality (rear/front)', 'Dufaceco (malantaŭo/antaŭo)'),
      },
      ...commonParams(-0.26, 2, 97),
    },
    formulas: {
      iam: IAM_AR,
      cellTemp: CELL_TEMP,
      tempFactor: TEMP_FACTOR,
      lowLight:
        'interp(poa, [0, 50, 200, 600, 1000, 2000], [0.86, 0.96, 0.99, 1, 1, 1])',
      losses: LOSSES,
    },
    visual: { color: '#0e7490' },
    builtin: true,
  },
];
