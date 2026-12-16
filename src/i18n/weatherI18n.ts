import type { Locale } from '../types/solar';
import type { MountPresetId } from '../utils/mounting';

export interface WeatherTexts {
  optBtn: string;
  optRunning: string;
  optLockAz: string;
  optApply: string;
  optResult: (tilt: number, az: number, kwh: number, gainPct: number, weather: boolean) => string;
  expCsv: string;
  expReport: string;
  expTitle: string;
  pvRealVsIdealNote: string;
  pvRealLabel: string;
  pvIdealLabel: string;
  pvYearShort: string;
  pvTodayShort: string;
  weatherSwitchOn: string;
  weatherSwitchOff: string;
  weatherSwitchTitle: string;
  prjTitle: string;
  prjHint: string;
  prjSave: string;
  prjLoad: string;
  prjWorking: string;
  prjSaved: (mb: string, cells: number, dem: boolean) => string;
  prjLoaded: (cells: number, dem: boolean, arrays: number) => string;
  prjError: (msg: string) => string;
  prjIncludeWeather: string;
  prjIncludeDem: string;
  hoverWeatherIrr: string;
  overlayWeather: string;
  wmMissing: (year: string, cell: string) => string;
  wmDownload: string;
  wmLoading: string;
  wmLegendMin: (v: number) => string;
  wmLegendMax: (v: number) => string;
  wmNote: (year: string, open: number) => string;
  wmYearTypical: string;
  yearTypical: (n: number) => string;
  typicalNeed: (n: number) => string;
  typicalInfo: (years: number[]) => string;
  dlgTitleTypical: (cell: string) => string;
  multiTitle: string;
  multiFrom: string;
  multiTo: string;
  multiDownload: (n: number) => string;
  multiCached: (list: string) => string;
  multiNone: string;
  cmpTitle: string;
  cmpGhi: string;
  cmpMonthly: string;
  cmpPv: string;
  cmpYear: string;
  cmpCloud: string;
  cmpTemp: string;
  ptTitle: (year: number) => string;
  ptMissing: string;
  ptMonthlyIrr: string;
  ptMonthlySun: string;
  ptDayIrr: (date: string) => string;
  ptStatDirectReal: string;
  ptStatDirectIdeal: string;
  ptStatLoss: string;
  ptStatDiffuse: string;
  ptStatSun: string;
  ptStatSvf: string;
  ptNote: string;
  ptDirectReal: string;
  ptDirectIdeal: string;
  ptDiffuseReal: string;
  ptCloud: string;
  sectionTitle: string;
  locPoint: string;
  locTerrain: string;
  locView: string;
  locLabel: (src: string, coords: string) => string;
  missingMsg: (year: number, n: number) => string;
  downloadBtn: (n: number) => string;
  pvBadge: (year: number) => string;
  pvBadgeMissing: string;
  mapLegend: string;
  downloadForLocation: (year: number) => string;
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
  optBtn: 'Optymalizuj nachylenie i azymut',
  optRunning: 'Szukam…',
  optLockAz: 'Tylko nachylenie (azymut bez zmian)',
  optApply: 'Zastosuj',
  optResult: (t, a, k, g, w) =>
    `Najlepsze: nachylenie ${t}°, azymut ${a}° (180° = południe) → ${k.toFixed(0)} kWh/rok (${g >= 0 ? '+' : ''}${g.toFixed(1)}% względem obecnych). Dane: ${w ? 'rzeczywista pogoda' : 'idealne niebo'}.`,
  expCsv: 'Eksport CSV',
  expReport: 'Raport (PDF / druk)',
  expTitle: 'Raport PV – HelioTeren 3D',
  pvRealVsIdealNote: 'Słupki = symulacja z prawdziwą pogodą. Przerywana linia = wariant idealny (czyste niebo) na tym samym wykresie.',
  pvRealLabel: 'Rzeczywiste',
  pvIdealLabel: 'Idealne',
  pvYearShort: 'rok',
  pvTodayShort: 'Dziś rz./ideal.',
  weatherSwitchOn: 'Pogoda historyczna: włączona',
  weatherSwitchOff: 'Pogoda historyczna: wyłączona',
  weatherSwitchTitle: 'Globalnie włącza/wyłącza dane historyczne. Po wyłączeniu wszędzie pokazywane są tylko wyniki idealne.',
  prjTitle: 'Projekt',
  prjHint: 'Zapis całego projektu (ustawienia, panele PV, modele paneli) wraz z pobranymi danymi (teren, pogoda) do jednego pliku JSON.',
  prjSave: 'Zapisz projekt (JSON)',
  prjLoad: 'Wczytaj projekt (JSON)',
  prjWorking: 'Przetwarzanie…',
  prjSaved: (mb, cells, dem) => `Zapisano projekt (${mb} MB, kratek pogody: ${cells}${dem ? ', z terenem' : ''}).`,
  prjLoaded: (cells, dem, arrays) => `Wczytano projekt: instalacji PV ${arrays}, kratek pogody ${cells}${dem ? ', teren' : ''}.`,
  prjError: (m) => `Błąd projektu: ${m}`,
  prjIncludeWeather: 'Dołącz pobrane dane pogodowe',
  prjIncludeDem: 'Dołącz pobrany teren (DEM)',
  hoverWeatherIrr: 'Napromienienie roczne (pogoda)',
  overlayWeather: 'Pogoda',
  wmMissing: (y, c) => `Mapa z rzeczywistą pogodą (${y}) wymaga danych dla środka terenu (kratka ${c}). Nie są jeszcze pobrane.`,
  wmDownload: 'Pobierz dane dla środka terenu',
  wmLoading: 'Wczytywanie danych pogodowych…',
  wmLegendMin: (v) => `${v.toFixed(0)} kWh/m²`,
  wmLegendMax: (v) => `${v.toFixed(0)} kWh/m²`,
  wmNote: (y, o) => `Napromienienie roczne wg pogody ${y}: bezpośrednie z cieniem terenu godzina po godzinie + rozproszone × widoczność nieba. Otwarte niebo: ${o.toFixed(0)} kWh/m². Skala: 2–98 percentyl terenu.`,
  wmYearTypical: 'roku typowego',
  yearTypical: (n) => `Rok typowy (z ${n} lat w cache)`,
  typicalNeed: (n) => `Rok typowy wymaga co najmniej 2 pobranych lat tej kratki (jest: ${n}). Pobierz kolejne lata poniżej.`,
  typicalInfo: (y) => `Rok typowy: każdy miesiąc to rzeczywisty miesiąc najbliższy medianie (lata: ${y.join(', ')}). Dni zachowują swój prawdziwy przebieg.`,
  dlgTitleTypical: (c) => `Rok typowy · kratka ${c}`,
  multiTitle: 'Wiele lat tej kratki',
  multiFrom: 'Od roku',
  multiTo: 'Do roku',
  multiDownload: (n) => `Pobierz brakujące lata (${n} × ok. 0,3 MB)`,
  multiCached: (l) => `W cache: ${l}`,
  multiNone: 'Brak pobranych lat dla tej kratki',
  cmpTitle: 'Porównanie lat',
  cmpGhi: 'Napromienienie roczne (kWh/m²)',
  cmpMonthly: 'Napromienienie miesięczne, każdy rok osobno (kWh/m²)',
  cmpPv: 'Produkcja roczna instalacji (kWh)',
  cmpYear: 'Rok',
  cmpCloud: 'Chmury',
  cmpTemp: 'Temp.',
  ptTitle: (y) => `Rzeczywisty rok ${y} a idealne niebo`,
  ptMissing: 'Brak pobranych danych pogodowych dla tego punktu. Pobierz je w sekcji „Dane nasłonecznienia”.',
  ptMonthlyIrr: 'Napromienienie poziome w punkcie (kWh/m²)',
  ptMonthlySun: 'Godziny słońca na dzień: rzeczywiste vs idealne',
  ptDayIrr: (d) => `Dzień ${d}: promieniowanie w punkcie (W/m²)`,
  ptStatDirectReal: 'Bezpośrednie, rzeczywiste',
  ptStatDirectIdeal: 'Bezpośrednie, idealne niebo',
  ptStatLoss: 'Utrata przez chmury i zamglenie',
  ptStatDiffuse: 'Rozproszone (z widocznego nieba)',
  ptStatSun: 'Godziny słońca w roku',
  ptStatSvf: 'Widoczność nieba (horyzont)',
  ptNote: 'Każda godzina ma swoje rzeczywiste promieniowanie, więc słoneczny ranek i pochmurne popołudnie nie są uśredniane. Dane mają siatkę 9–25 km: lokalne mgły i chmury przy grzbietach mogą być niedoszacowane.',
  ptDirectReal: 'Bezpośrednie (rzecz.)',
  ptDirectIdeal: 'Bezpośrednie (idealne)',
  ptDiffuseReal: 'Rozproszone (rzecz.)',
  ptCloud: 'Zachmurzenie [%/10]',
  sectionTitle: 'Dane nasłonecznienia',
  locPoint: 'wybrany punkt',
  locTerrain: 'środek terenu',
  locView: 'środek widoku',
  locLabel: (src, c) => `Pogoda dla: ${src} (${c})`,
  missingMsg: (y, n) => `Brak pobranych danych za ${y} (kratki ok. 11 km: ${n}). Do czasu pobrania liczone jest idealne niebo.`,
  downloadBtn: (n) => `Pobierz dane z Open-Meteo (${n} × ok. 0,3 MB)`,
  pvBadge: (y) => `Produkcja z danych pogodowych ${y}`,
  pvBadgeMissing: 'Brak danych pogodowych dla tej lokalizacji — liczone idealne niebo',
  downloadForLocation: (y) => `Pobierz pogodę ${y} dla tej lokalizacji`,
  mapLegend: 'Na mapie: obrysy kratek 11 × 11 km z pobraną pogodą (jasna = aktywna).',
  title: 'Dane wejściowe symulacji',
  modeIdeal: 'Idealne niebo',
  modeWeather: 'Rzeczywisty rok',
  modeHint: 'Rzeczywisty rok: godzinowe nasłonecznienie, zachmurzenie, temperatura i wiatr z Open-Meteo (ERA5). Dane trafiają do cache przeglądarki, więc kolejne punkty w tej samej kratce 11 × 11 km nie generują zapytań.',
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
  cacheNote: 'Cache: jedna kratka 11 × 11 km = jeden rok danych (ok. 0,3 MB).',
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
  optBtn: 'Optimise tilt & azimuth',
  optRunning: 'Searching…',
  optLockAz: 'Tilt only (keep azimuth)',
  optApply: 'Apply',
  optResult: (t, a, k, g, w) =>
    `Best: tilt ${t}°, azimuth ${a}° (180° = south) → ${k.toFixed(0)} kWh/yr (${g >= 0 ? '+' : ''}${g.toFixed(1)}% vs current). Data: ${w ? 'real weather' : 'ideal sky'}.`,
  expCsv: 'Export CSV',
  expReport: 'Report (PDF / print)',
  expTitle: 'PV report – HelioTeren 3D',
  pvRealVsIdealNote: 'Bars = simulation with real weather. Dashed line = ideal (clear-sky) result on the same chart.',
  pvRealLabel: 'Real',
  pvIdealLabel: 'Ideal',
  pvYearShort: 'yr',
  pvTodayShort: 'Today real/ideal',
  weatherSwitchOn: 'Historical weather: on',
  weatherSwitchOff: 'Historical weather: off',
  weatherSwitchTitle: 'Global switch for historical data. When off, only ideal results are shown everywhere.',
  prjTitle: 'Project',
  prjHint: 'Save the whole project (settings, PV arrays, panel models) together with downloaded data (terrain, weather) into one JSON file.',
  prjSave: 'Save project (JSON)',
  prjLoad: 'Load project (JSON)',
  prjWorking: 'Working…',
  prjSaved: (mb, cells, dem) => `Project saved (${mb} MB, weather cells: ${cells}${dem ? ', with terrain' : ''}).`,
  prjLoaded: (cells, dem, arrays) => `Project loaded: ${arrays} PV arrays, ${cells} weather cells${dem ? ', terrain' : ''}.`,
  prjError: (m) => `Project error: ${m}`,
  prjIncludeWeather: 'Include downloaded weather data',
  prjIncludeDem: 'Include downloaded terrain (DEM)',
  hoverWeatherIrr: 'Annual irradiation (weather)',
  overlayWeather: 'Weather',
  wmMissing: (y, c) => `The real-weather map (${y}) needs data for the terrain centre (cell ${c}). It is not downloaded yet.`,
  wmDownload: 'Download data for the terrain centre',
  wmLoading: 'Loading weather data…',
  wmLegendMin: (v) => `${v.toFixed(0)} kWh/m²`,
  wmLegendMax: (v) => `${v.toFixed(0)} kWh/m²`,
  wmNote: (y, o) => `Annual irradiation from ${y} weather: direct light shaded by terrain hour by hour + diffuse x sky visibility. Open sky: ${o.toFixed(0)} kWh/m². Scale: 2nd-98th percentile of the terrain.`,
  wmYearTypical: 'the typical year',
  yearTypical: (n) => `Typical year (from ${n} cached years)`,
  typicalNeed: (n) => `A typical year needs at least 2 downloaded years of this cell (have: ${n}). Download more years below.`,
  typicalInfo: (y) => `Typical year: every month is the real month closest to the median (years: ${y.join(', ')}). Days keep their true shape.`,
  dlgTitleTypical: (c) => `Typical year · cell ${c}`,
  multiTitle: 'Several years of this cell',
  multiFrom: 'From year',
  multiTo: 'To year',
  multiDownload: (n) => `Download missing years (${n} × about 0.3 MB)`,
  multiCached: (l) => `Cached: ${l}`,
  multiNone: 'No years downloaded for this cell',
  cmpTitle: 'Year comparison',
  cmpGhi: 'Annual irradiation (kWh/m²)',
  cmpMonthly: 'Monthly irradiation, each year separately (kWh/m²)',
  cmpPv: 'Annual array yield (kWh)',
  cmpYear: 'Year',
  cmpCloud: 'Cloud',
  cmpTemp: 'Temp.',
  ptTitle: (y) => `Real year ${y} vs ideal sky`,
  ptMissing: 'No weather data downloaded for this point. Download it in the "Irradiance data" section.',
  ptMonthlyIrr: 'Horizontal irradiation at the point (kWh/m²)',
  ptMonthlySun: 'Sunshine hours per day: real vs ideal',
  ptDayIrr: (d) => `Day ${d}: irradiance at the point (W/m²)`,
  ptStatDirectReal: 'Direct, real',
  ptStatDirectIdeal: 'Direct, ideal sky',
  ptStatLoss: 'Lost to clouds and haze',
  ptStatDiffuse: 'Diffuse (visible sky)',
  ptStatSun: 'Sunshine hours per year',
  ptStatSvf: 'Sky visibility (horizon)',
  ptNote: 'Every hour keeps its own real irradiance, so a sunny morning and a cloudy afternoon are not averaged. The data grid is 9-25 km: local fog and ridge clouds may be underestimated.',
  ptDirectReal: 'Direct (real)',
  ptDirectIdeal: 'Direct (ideal)',
  ptDiffuseReal: 'Diffuse (real)',
  ptCloud: 'Cloud cover [%/10]',
  sectionTitle: 'Irradiance data',
  locPoint: 'selected point',
  locTerrain: 'terrain centre',
  locView: 'view centre',
  locLabel: (src, c) => `Weather for: ${src} (${c})`,
  missingMsg: (y, n) => `No downloaded data for ${y} (cells of about 11 km: ${n}). Ideal sky is used until it is downloaded.`,
  downloadBtn: (n) => `Download from Open-Meteo (${n} × about 0.3 MB)`,
  pvBadge: (y) => `Yield from ${y} weather data`,
  pvBadgeMissing: 'No weather data for this location — ideal sky is used',
  downloadForLocation: (y) => `Download ${y} weather for this location`,
  mapLegend: 'On the map: outlines of 11 × 11 km cells with downloaded weather (bright = active).',
  title: 'Simulation input data',
  modeIdeal: 'Ideal sky',
  modeWeather: 'Real year',
  modeHint: 'Real year: hourly irradiance, cloud cover, temperature and wind from Open-Meteo (ERA5). Data is stored in the browser cache, so other points inside the same 11 × 11 km cell cause no requests.',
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
  cacheNote: 'Cache: one 11 × 11 km cell = one year of data (about 0.3 MB).',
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
