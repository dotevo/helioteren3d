import type { Locale } from '../types/solar';
import type { MountPresetId } from '../utils/mounting';

export interface WeatherTexts {
  title: string;
  modeIdeal: string;
  modeWeather: string;
  modeHint: string;
  year: string;
  source: string;
  sourceDefault: string;
  sourceEra5: string;
  sourceIfs: string;
  noArray: string;
  statusLoading: string;
  statusCache: (cell: string) => string;
  statusNetwork: (cell: string) => string;
  statusError: (msg: string) => string;
  retry: string;
  openCharts: string;
  cacheNote: string;
  cacheSize: (mb: string) => string;
  cacheClear: string;
  importFile: string;
  importOk: (year: number) => string;
  importBad: (msg: string) => string;
  mountTitle: string;
  mountHeatRise: string;
  mountWind: string;
  mountReset: string;
  mountReadout: (rise: string) => string;
  mountPresets: Record<MountPresetId, { name: string; hint: string }>;
  // dialog
  dlgTitle: (cell: string, year: number) => string;
  close: string;
  saveJson: string;
  statGhi: string;
  statSun: string;
  statCloud: string;
  statTemp: string;
  statMaxTemp: string;
  statWind: string;
  secArray: string;
  statYield: string;
  statYieldIdeal: string;
  statCloudLoss: string;
  statCellAvg: string;
  statCellMax: string;
  statSpecific: string;
  statPoa: string;
  chMonthlyGhi: string;
  chMonthlyCloud: string;
  chDailyGhi: string;
  chTemp: string;
  chHeat: string;
  chMonthlyReal: string;
  chCellTemp: string;
  chDaily: string;
  chDayIrr: string;
  chDayTemp: string;
  chDayPower: string;
  chDayCell: string;
  chMountCompare: string;
  chMountCompareLong: string;
  real: string;
  ideal: string;
  direct: string;
  diffuse: string;
  sunHours: string;
  cloudPct: string;
  tMean: string;
  tMin: string;
  tMax: string;
  ambient: string;
  cell: string;
  day: string;
  bestDay: string;
  worstDay: string;
  month: string;
  hour: string;
  wind: string;
  kwhM2: string;
  kwh: string;
  hoursH: string;
  heatHint: string;
}

const MOUNT_PL: WeatherTexts['mountPresets'] = {
  open: { name: 'Wiata / konstrukcja otwarta', hint: 'swobodny przepływ powietrza z obu stron' },
  flat_roof: { name: 'Dach płaski, stelaż', hint: 'stelaż nad dachem, dobra wentylacja' },
  roof_vented: { name: 'Dach skośny, nad pokryciem', hint: 'szczelina ok. 10 cm pod panelem' },
  roof_close: { name: 'Dach, przy samym pokryciu', hint: 'mała szczelina, słaba wentylacja' },
  integrated: { name: 'Zintegrowany z dachem (BIPV)', hint: 'brak wentylacji od spodu' },
};
const MOUNT_EN: WeatherTexts['mountPresets'] = {
  open: { name: 'Canopy / open rack', hint: 'free airflow on both sides' },
  flat_roof: { name: 'Flat roof, racking', hint: 'racked above the roof, good ventilation' },
  roof_vented: { name: 'Pitched roof, above tiles', hint: 'about 10 cm gap below the module' },
  roof_close: { name: 'Roof, close to the surface', hint: 'small gap, poor ventilation' },
  integrated: { name: 'Roof-integrated (BIPV)', hint: 'no ventilation behind the module' },
};

const PL: WeatherTexts = {
  title: 'Dane wejściowe symulacji',
  modeIdeal: 'Idealne niebo',
  modeWeather: 'Rzeczywisty rok',
  modeHint: 'Rzeczywisty rok: godzinowe nasłonecznienie, zachmurzenie, temperatura i wiatr z Open-Meteo (ERA5). Dane trafiają do cache przeglądarki, więc kolejne punkty w tej samej kratce 1 × 1 km nie generują zapytań.',
  year: 'Rok danych',
  source: 'Model źródłowy',
  sourceDefault: 'Domyślny (najlepszy dostępny)',
  sourceEra5: 'ERA5 (siatka ok. 25 km)',
  sourceIfs: 'ECMWF IFS (siatka ok. 9 km)',
  noArray: 'Dodaj instalację PV, aby pobrać pogodę dla jej lokalizacji.',
  statusLoading: 'Pobieranie danych pogodowych…',
  statusCache: (c) => `Z cache przeglądarki (kratka ${c}) — bez zapytania do sieci`,
  statusNetwork: (c) => `Pobrano z Open-Meteo i zapisano w cache (kratka ${c})`,
  statusError: (m) => `Błąd pobierania: ${m}`,
  retry: 'Ponów',
  openCharts: 'Pogoda i wykresy',
  cacheNote: 'Cache: jedna kratka 1 × 1 km = jeden rok danych (ok. 0,3 MB).',
  cacheSize: (mb) => `Cache pogody: ${mb} MB`,
  cacheClear: 'Wyczyść cache pogody',
  importFile: 'Wczytaj plik pogody (JSON)',
  importOk: (y) => `Wczytano dane pogodowe za rok ${y}`,
  importBad: (m) => `Nie udało się wczytać: ${m}`,
  mountTitle: 'Montaż i nagrzewanie modułów',
  mountHeatRise: 'Nagrzanie ponad otoczenie przy 1000 W/m², 1 m/s',
  mountWind: 'Chłodzenie wiatrem (u1)',
  mountReset: 'Domyślne dla typu montażu',
  mountReadout: (r) => `Temperatura ogniw ≈ otoczenie + ${r} °C przy pełnym słońcu`,
  mountPresets: MOUNT_PL,
  dlgTitle: (c, y) => `Pogoda ${y} · kratka ${c}`,
  close: 'Zamknij',
  saveJson: 'Zapisz JSON',
  statGhi: 'Napromienienie roczne (GHI)',
  statSun: 'Godziny ze słońcem bezpośrednim',
  statCloud: 'Średnie zachmurzenie',
  statTemp: 'Średnia temperatura',
  statMaxTemp: 'Zakres temperatury',
  statWind: 'Średni wiatr (10 m)',
  secArray: 'Instalacja PV w tej kratce',
  statYield: 'Produkcja w roku danych',
  statYieldIdeal: 'Model idealnego nieba',
  statCloudLoss: 'Różnica względem idealnego nieba',
  statCellAvg: 'Śr. temp. ogniw (ważona mocą)',
  statCellMax: 'Maks. temp. ogniw',
  statSpecific: 'Uzysk jednostkowy',
  statPoa: 'Napromienienie płaszczyzny paneli',
  chMonthlyGhi: 'Napromienienie miesięczne (kWh/m²)',
  chMonthlyCloud: 'Godziny słoneczne i zachmurzenie',
  chDailyGhi: 'Napromienienie dzienne (kWh/m²)',
  chTemp: 'Temperatura powietrza — miesięczna',
  chHeat: 'Mapa napromienienia: dzień roku × godzina',
  chMonthlyReal: 'Produkcja miesięczna: rzeczywisty rok vs idealne niebo (kWh)',
  chCellTemp: 'Temperatura ogniw — średnia miesięczna w godzinach produkcji',
  chDaily: 'Produkcja dzienna (kWh)',
  chDayIrr: 'Wybrany dzień: napromienienie (W/m²)',
  chDayTemp: 'Wybrany dzień: temperatura i wiatr',
  chDayPower: 'Wybrany dzień: moc instalacji (kW)',
  chDayCell: 'Wybrany dzień: temperatura ogniw i powietrza (°C)',
  chMountCompare: 'Temperatura ogniw a natężenie (1 m/s, 25 °C): typy montażu',
  chMountCompareLong: 'Temperatura ogniw (°C)',
  real: 'Rzeczywisty rok',
  ideal: 'Idealne niebo',
  direct: 'Bezpośrednie (DNI)',
  diffuse: 'Rozproszone',
  sunHours: 'Godziny słońca [h/dzień]',
  cloudPct: 'Zachmurzenie [%]',
  tMean: 'Średnia',
  tMin: 'Min (dobowe)',
  tMax: 'Maks (dobowe)',
  ambient: 'Powietrze',
  cell: 'Ogniwa',
  day: 'Dzień',
  bestDay: 'Najlepszy dzień',
  worstDay: 'Najgorszy dzień',
  month: 'Miesiąc',
  hour: 'Godzina',
  wind: 'Wiatr [m/s]',
  kwhM2: 'kWh/m²',
  kwh: 'kWh',
  hoursH: 'h',
  heatHint: 'Kliknij punkt na mapie, aby wybrać dzień.',
};

const EN: WeatherTexts = {
  title: 'Simulation input data',
  modeIdeal: 'Ideal sky',
  modeWeather: 'Real year',
  modeHint: 'Real year: hourly irradiance, cloud cover, temperature and wind from Open-Meteo (ERA5). Data is stored in the browser cache, so other points inside the same 1 × 1 km cell cause no requests.',
  year: 'Data year',
  source: 'Source model',
  sourceDefault: 'Default (best available)',
  sourceEra5: 'ERA5 (about 25 km grid)',
  sourceIfs: 'ECMWF IFS (about 9 km grid)',
  noArray: 'Add a PV array to download weather for its location.',
  statusLoading: 'Downloading weather data…',
  statusCache: (c) => `From browser cache (cell ${c}) — no network request`,
  statusNetwork: (c) => `Downloaded from Open-Meteo and cached (cell ${c})`,
  statusError: (m) => `Download failed: ${m}`,
  retry: 'Retry',
  openCharts: 'Weather & charts',
  cacheNote: 'Cache: one 1 × 1 km cell = one year of data (about 0.3 MB).',
  cacheSize: (mb) => `Weather cache: ${mb} MB`,
  cacheClear: 'Clear weather cache',
  importFile: 'Load weather file (JSON)',
  importOk: (y) => `Loaded weather data for ${y}`,
  importBad: (m) => `Could not load: ${m}`,
  mountTitle: 'Mounting & module heating',
  mountHeatRise: 'Heating above ambient at 1000 W/m², 1 m/s',
  mountWind: 'Wind cooling (u1)',
  mountReset: 'Reset to mounting default',
  mountReadout: (r) => `Cell temperature ≈ ambient + ${r} °C in full sun`,
  mountPresets: MOUNT_EN,
  dlgTitle: (c, y) => `Weather ${y} · cell ${c}`,
  close: 'Close',
  saveJson: 'Save JSON',
  statGhi: 'Annual irradiation (GHI)',
  statSun: 'Hours with direct sun',
  statCloud: 'Mean cloud cover',
  statTemp: 'Mean temperature',
  statMaxTemp: 'Temperature range',
  statWind: 'Mean wind (10 m)',
  secArray: 'PV array in this cell',
  statYield: 'Yield in the data year',
  statYieldIdeal: 'Ideal-sky model',
  statCloudLoss: 'Difference vs ideal sky',
  statCellAvg: 'Mean cell temp. (power-weighted)',
  statCellMax: 'Max cell temperature',
  statSpecific: 'Specific yield',
  statPoa: 'Plane-of-array irradiation',
  chMonthlyGhi: 'Monthly irradiation (kWh/m²)',
  chMonthlyCloud: 'Sunshine hours and cloud cover',
  chDailyGhi: 'Daily irradiation (kWh/m²)',
  chTemp: 'Air temperature — monthly',
  chHeat: 'Irradiance map: day of year × hour',
  chMonthlyReal: 'Monthly yield: real year vs ideal sky (kWh)',
  chCellTemp: 'Cell temperature — monthly mean over producing hours',
  chDaily: 'Daily yield (kWh)',
  chDayIrr: 'Selected day: irradiance (W/m²)',
  chDayTemp: 'Selected day: temperature and wind',
  chDayPower: 'Selected day: array power (kW)',
  chDayCell: 'Selected day: cell and air temperature (°C)',
  chMountCompare: 'Cell temperature vs irradiance (1 m/s, 25 °C): mounting types',
  chMountCompareLong: 'Cell temperature (°C)',
  real: 'Real year',
  ideal: 'Ideal sky',
  direct: 'Direct (DNI)',
  diffuse: 'Diffuse',
  sunHours: 'Sun hours [h/day]',
  cloudPct: 'Cloud cover [%]',
  tMean: 'Mean',
  tMin: 'Min (daily)',
  tMax: 'Max (daily)',
  ambient: 'Air',
  cell: 'Cells',
  day: 'Day',
  bestDay: 'Best day',
  worstDay: 'Worst day',
  month: 'Month',
  hour: 'Hour',
  wind: 'Wind [m/s]',
  kwhM2: 'kWh/m²',
  kwh: 'kWh',
  hoursH: 'h',
  heatHint: 'Click the map to pick a day.',
};

const EO: WeatherTexts = {
  ...EN,
  title: 'Enirdatumoj de la simulado',
  modeIdeal: 'Ideala ĉielo',
  modeWeather: 'Reala jaro',
  year: 'Jaro',
  openCharts: 'Vetero kaj diagramoj',
  statusLoading: 'Elŝutado de veterdatumoj…',
  retry: 'Reprovi',
  close: 'Fermi',
  mountTitle: 'Muntado kaj hejtiĝo de moduloj',
  real: 'Reala jaro',
  ideal: 'Ideala ĉielo',
  ambient: 'Aero',
  cell: 'Ĉeloj',
  day: 'Tago',
  mountPresets: MOUNT_EN,
};

export function weatherTexts(locale: Locale): WeatherTexts {
  return locale === 'pl' ? PL : locale === 'eo' ? EO : EN;
}
