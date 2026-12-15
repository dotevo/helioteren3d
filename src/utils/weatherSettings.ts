import type { WeatherModel } from './weatherData';

export type PvDataMode = 'ideal' | 'weather';

export interface WeatherSettings {
  mode: PvDataMode;
  /** Calendar year of the weather data (default: previous year). */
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
