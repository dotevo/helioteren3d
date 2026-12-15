/**
 * Mounting / heat-up model.
 *
 * Module temperature uses the Faiman model:  T_module = T_ambient + G / (u0 + u1 * wind)
 *   u0  constant heat-loss coefficient   [W / (m2 K)]
 *   u1  wind-dependent coefficient       [W s / (m3 K)]
 * so the temperature rise at 1000 W/m2 and 1 m/s wind is  dT = 1000 / (u0 + u1).
 *
 * A canopy / carport / ground rack is cooled from both sides; a roof-hugging array or a roof-integrated
 * one gets progressively less ventilation and runs hotter. The preset numbers are engineering
 * estimates (the open-rack pair matches the commonly quoted Faiman values for glass/polymer modules);
 * measure or look up your own and tune them with the sliders.
 */

export type MountPresetId = 'open' | 'flat_roof' | 'roof_vented' | 'roof_close' | 'integrated';

export interface MountPreset {
  id: MountPresetId;
  u0: number;
  u1: number;
}

export const MOUNT_PRESETS: readonly MountPreset[] = [
  { id: 'open', u0: 25, u1: 6.84 },
  { id: 'flat_roof', u0: 23, u1: 6 },
  { id: 'roof_vented', u0: 22, u1: 5 },
  { id: 'roof_close', u0: 18, u1: 3 },
  { id: 'integrated', u0: 14, u1: 1.5 },
];

export const DEFAULT_MOUNT: MountPresetId = 'open';
export const MIN_U0 = 8;
export const HEAT_RISE_MIN_C = 15;
export const HEAT_RISE_MAX_C = 90;
export const U1_MAX = 12;
/** 10 m wind -> wind at module height (rough log-profile reduction). */
export const WIND_AT_MODULE_FACTOR = 0.7;
/** Wind assumed when no weather data is loaded (NOCT-like conditions). */
export const IDEAL_MODE_WIND_MS = 1;

export interface MountSettings {
  mountPreset?: MountPresetId;
  /** Overrides: temperature rise above ambient at 1000 W/m2 and 1 m/s [C]. */
  mountHeatRiseC?: number;
  /** Override: wind-cooling coefficient u1. */
  mountU1?: number;
}

export function getMountPreset(id: MountPresetId | undefined): MountPreset {
  return MOUNT_PRESETS.find((p) => p.id === id) ?? MOUNT_PRESETS[0];
}

export function heatRiseC(u0: number, u1: number, windMs = 1, irradiance = 1000): number {
  return irradiance / (u0 + u1 * windMs);
}

export function resolveMounting(s: MountSettings): { u0: number; u1: number; heatRiseC: number } {
  const preset = getMountPreset(s.mountPreset);
  const u1 = Math.min(U1_MAX, Math.max(0, s.mountU1 ?? preset.u1));
  let u0 = preset.u0;
  if (s.mountHeatRiseC !== undefined && Number.isFinite(s.mountHeatRiseC)) {
    const rise = Math.min(HEAT_RISE_MAX_C, Math.max(HEAT_RISE_MIN_C, s.mountHeatRiseC));
    u0 = Math.max(MIN_U0, 1000 / rise - u1);
  }
  return { u0, u1, heatRiseC: heatRiseC(u0, u1) };
}
