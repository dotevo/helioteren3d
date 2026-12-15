import type { WeatherModel } from './weatherData';

export type PvDataMode = 'ideal' | 'weather';

export interface WeatherSettings {
  mode: PvDataMode;
  /** Calendar year of the weather data (default: previous year); 0 = typical year from cached years. */
  year: number;
  model: WeatherModel;
}

export function defaultWeatherYear(): number {
  return new Date().getFullYear() - 1;
}

export const DEFAULT_WEATHER_SETTINGS: WeatherSettings = {
  mode: 'ideal',
  year: defaultWeatherYear(),
  model: '',
};

const STORAGE_KEY = 'helioteren_weather_settings';

/** Restores the last mode / year / model (the data itself comes from the browser cache). */
export function loadWeatherSettings(): WeatherSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const j = JSON.parse(raw) as Partial<WeatherSettings>;
      const year = Number(j.year);
      const model = j.model === 'era5' || j.model === 'ecmwf_ifs' ? j.model : '';
      if (Number.isInteger(year) && (year === 0 || year >= 1950) && year <= new Date().getFullYear()) {
        return { mode: j.mode === 'weather' ? 'weather' : 'ideal', year, model };
      }
    }
  } catch {
    // storage unavailable - use defaults
  }
  return { ...DEFAULT_WEATHER_SETTINGS };
}

export function saveWeatherSettings(s: WeatherSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
}
