import { useSyncExternalStore } from 'react';
import {
  BUILTIN_PANEL_MODELS,
  compilePanel,
  instantiatePanel,
  parsePanelModelText,
  serializePanelModel,
  validatePanelModel,
  type CompiledPanel,
  type PanelInstance,
  type PanelModel,
} from './panelModel';

export const DEFAULT_PANEL_ID = 'monofacial';
const STORAGE_KEY = 'helioteren_panel_models_v2';
const MAX_USER_MODELS = 40;

const builtinIds = new Set(BUILTIN_PANEL_MODELS.map((m) => m.id));
let userModels: PanelModel[] = loadUserModels();
let version = 1;
let snapshot = buildSnapshot();
const listeners = new Set<() => void>();
const compiledCache = new WeakMap<PanelModel, CompiledPanel>();

export interface PanelRegistrySnapshot {
  version: number;
  models: PanelModel[];
}

function buildSnapshot(): PanelRegistrySnapshot {
  return { version, models: [...BUILTIN_PANEL_MODELS, ...userModels] };
}

function loadUserModels(): PanelModel[] {
  try {
    if (typeof window === 'undefined') return [];
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    const out: PanelModel[] = [];
    for (const item of list.slice(0, MAX_USER_MODELS)) {
      try {
        const m = validatePanelModel(item);
        if (!builtinIds.has(m.id)) out.push(m);
      } catch {
        /* skip invalid stored model */
      }
    }
    return out;
  } catch {
    return [];
  }
}

function persistAndNotify(): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(userModels));
  } catch {
    /* storage unavailable: models stay for this session only */
  }
  version += 1;
  snapshot = buildSnapshot();
  listeners.forEach((l) => l());
}

export function subscribePanelRegistry(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getPanelRegistrySnapshot(): PanelRegistrySnapshot {
  return snapshot;
}

export function getPanelRegistryVersion(): number {
  return version;
}

/** React hook: re-renders when models are added / removed. */
export function usePanelRegistry(): PanelRegistrySnapshot {
  return useSyncExternalStore(subscribePanelRegistry, getPanelRegistrySnapshot);
}

export function listPanelModels(): PanelModel[] {
  return snapshot.models;
}

export function getPanelModel(id: string | undefined): PanelModel {
  const found = snapshot.models.find((m) => m.id === id);
  return found ?? BUILTIN_PANEL_MODELS[0];
}

function getCompiled(model: PanelModel): CompiledPanel {
  let c = compiledCache.get(model);
  if (!c) {
    c = compilePanel(model);
    compiledCache.set(model, c);
  }
  return c;
}

/** Fresh instance (own parameter values) of a model, with optional per-array parameter overrides. */
export function getPanelInstance(
  id: string | undefined,
  overrides?: Record<string, number> | null
): PanelInstance {
  return instantiatePanel(getCompiled(getPanelModel(id)), overrides);
}

export function instantiateModel(
  model: PanelModel,
  overrides?: Record<string, number> | null
): PanelInstance {
  return instantiatePanel(getCompiled(model), overrides);
}

export type ImportResult =
  | { ok: true; model: PanelModel; replaced: boolean }
  | { ok: false; error: string };

export function importPanelModelText(text: string): ImportResult {
  const parsed = parsePanelModelText(text);
  if (!parsed.ok) return parsed;
  const model = parsed.model;
  if (builtinIds.has(model.id)) {
    return { ok: false, error: `id "${model.id}" is reserved for a built-in model - change the id` };
  }
  const idx = userModels.findIndex((m) => m.id === model.id);
  if (idx < 0 && userModels.length >= MAX_USER_MODELS) {
    return { ok: false, error: `At most ${MAX_USER_MODELS} custom models` };
  }
  if (idx >= 0) userModels = userModels.map((m, i) => (i === idx ? model : m));
  else userModels = [...userModels, model];
  persistAndNotify();
  return { ok: true, model, replaced: idx >= 0 };
}

export function removeUserPanelModel(id: string): void {
  if (builtinIds.has(id)) return;
  const next = userModels.filter((m) => m.id !== id);
  if (next.length === userModels.length) return;
  userModels = next;
  persistAndNotify();
}

export function exportPanelModelText(model: PanelModel): string {
  return serializePanelModel(model);
}

/** Triggers a browser download of the model as a .json file. */
export function downloadPanelModel(model: PanelModel): void {
  const blob = new Blob([serializePanelModel(model)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${model.id}.panel.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Custom (user-imported) panel models, e.g. for project export. */
export function listUserPanelModels(): PanelModel[] {
  return [...userModels];
}
