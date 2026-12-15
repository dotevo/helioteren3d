import type { Locale } from '../types/solar';

const STORAGE_KEY = 'helioteren_locale';

export const MONTH_SHORT_BY_LOCALE: Record<Locale, string[]> = {
  pl: ['Sty', 'Lut', 'Mar', 'Kwi', 'Maj', 'Cze', 'Lip', 'Sie', 'Wrz', 'Paź', 'Lis', 'Gru'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  eo: ['Jan', 'Feb', 'Mar', 'Apr', 'Maj', 'Jun', 'Jul', 'Aŭg', 'Sep', 'Okt', 'Nov', 'Dec'],
};

export const MONTH_GENITIVE_BY_LOCALE: Record<Locale, string[]> = {
  pl: [
    'stycznia',
    'lutego',
    'marca',
    'kwietnia',
    'maja',
    'czerwca',
    'lipca',
    'sierpnia',
    'września',
    'października',
    'listopada',
    'grudnia',
  ],
  en: [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ],
  eo: [
    'de januaro',
    'de februaro',
    'de marto',
    'de aprilo',
    'de majo',
    'de junio',
    'de julio',
    'de aŭgusto',
    'de septembro',
    'de oktobro',
    'de novembro',
    'de decembro',
  ],
};

export function detectBrowserLocale(): Locale {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'pl' || saved === 'en' || saved === 'eo') {
      return saved;
    }
    const langs =
      navigator.languages && navigator.languages.length > 0
        ? navigator.languages
        : [navigator.language || 'en'];
    for (const raw of langs) {
      const code = raw.toLowerCase().split('-')[0];
      if (code === 'pl' || code === 'en' || code === 'eo') {
        return code;
      }
    }
  } catch {
    // Ignore storage or navigator errors
  }
  return 'en';
}

export function persistLocale(locale: Locale): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // Ignore storage errors
  }
}

export interface TranslationDict {
  brandName: string;
  searchPlaceholder: string;
  searchingOsm: string;
  recommendedRegions: string;
  analyzeDateAria: string;
  dayOfYearAria: string;
  hourAria: string;
  playSunTitle: string;
  pauseSunTitle: string;
  sunAltShort: string;
  sunAzShort: string;
  quickDates: { mar: string; jun: string; sep: string; dec: string };

  // Left Controls Panel
  panelTitle: string;
  expandPanel: string;
  collapsePanel: string;
  languageLabel: string;
  modeInspect: string;
  modeBuildPv: string;
  locationLabel: string;
  basemapAndCamera: string;
  topView2D: string;
  view3D: string;
  basemapAria: string;
  basemapOptions: {
    osm: string;
    osm_mono: string;
    topo: string;
    satellite: string;
  };
  heightScale3D: string;
  demSectionTitle: string;
  resHints: {
    r25: string;
    r50: string;
    r100: string;
    r200: string;
  };
  visibleArea: string;
  dataToDownload: string;
  tilesUnit: string;
  gridSquaresLabel: string;
  zoomTooLowPrompt: (currentZoom: number, minZoom: number) => string;
  zoomToTargetBtn: (targetZoom: number) => string;
  downloadingDem: (loaded: number, total: number) => string;
  redownloadTerrain: string;
  downloadTerrain: string;
  elevRange: string;
  calcGrid: string;
  terrainSamples: string;
  samplesUnitK: string;

  // GPU Overlay Layers
  gpuLayersTitle: string;
  requiresDem: string;
  solarHeatmapTitle: string;
  overlayNone: string;
  overlayDaily: string;
  overlayAnnual: string;
  bakingAnnualProgress: (step: number, total: number) => string;
  drawAreaBtn: string;
  drawAreaCancelBtn: string;
  drawAreaBanner: string;
  clearAreaBtn: string;
  calcAreaLabel: string;
  calcAreaCustom: string;
  calcAreaViewport: string;
  downloadTerrainArea: string;
  redownloadTerrainArea: string;
  tilesCachedInfo: (cached: number, total: number) => string;
  cacheUsageLabel: (mb: string) => string;
  clearCacheBtn: string;
  processingMosaic: string;
  processingSmoothing: string;
  downloadedFromCache: (cached: number, total: number) => string;
  annualCacheLookup: string;
  activeDailyBadge: string;
  activeAnnualBadge: string;
  dailyMinLabel: string;
  dailyMidLabel: string;
  dailyMaxLabel: string;
  annualMinLabel: string;
  annualMidLabel: string;
  annualMaxLabel: string;
  calcSquaresToggle: (meters: number) => string;
  opacityLabel: string;
  elevPointsTitle: string;
  elevPointsSub: string;
  liveShadowTitle: string;
  liveShadowSub: string;
  sidebarFooterHint: string;

  // PV Builder Section
  pvBuilderTitle: string;
  pvPlacementHint: string;
  pvRequiresDem: string;
  pvMoveOnMapHint: string;
  pvNewArraySettings: string;
  pvSelectedArraySettings: string;
  pvArrayName: string;
  pvHeightM: string;
  pvTiltDeg: string;
  pvAzimuthDeg: string;
  pvPowerKwp: string;
  pvLayoutRowsCols: string;
  pvAddAtCenterBtn: string;
  pvMoveBtn: string;
  pvCancelMoveBtn: string;
  pvDeleteBtn: string;
  pvArraysListTitle: string;
  pvNoArraysYet: string;
  pvQuickDirs: { S: string; E: string; W: string; SE: string; SW: string };
  pvPlaceGhostBtn: string;
  pvCancelGhostBtn: string;
  pvGhostBanner: string;
  pvGizmoHint: string;
  pvHandleMove: string;
  pvHandleRotate: string;
  pvHandleHeight: string;
  pvHandleTilt: string;
  pvPanelTypeLabel: string;
  pvGroundAlbedoLabel: string;
  pvAlbedoModes: {
    auto: string;
    grass: string;
    gravel: string;
    snow: string;
  };
  pvRearGainLabel: string;
  pvPanelDetailsBtn: string;
  pvPanelImportBtn: string;
  pvPanelExportBtn: string;
  pvPanelDeleteBtn: string;
  pvPanelImportError: string;
  pvPanelImported: string;
  pvPanelCustomTag: string;
  pvDlgTitle: string;
  pvDlgClose: string;
  pvDlgIam: string;
  pvDlgIamX: string;
  pvDlgTemp: string;
  pvDlgTempX: string;
  pvDlgLowLight: string;
  pvDlgLowLightX: string;
  pvDlgRelPower: string;
  pvDlgParams: string;
  pvDlgNoParams: string;
  pvDlgReset: string;
  pvDlgTempOffset: string;
  pvDlgTempNote: string;
  pvDlgEnergy: string;
  pvDlgMonthly: string;
  pvDlgTempSweep: string;
  pvDlgAnnual: string;
  pvDlgVsDefault: string;
  pvDlgAvgTempFactor: string;
  pvDlgNoArray: string;
  pvDlgDraftNote: string;
  pvDlgFormulas: string;
  pvDlgModule: string;
  pvArrayTempShift: string;

  // Viewport HUD & Hover Hint
  compassTitle: string;
  compassSunBelowHorizon: string;
  compassDirectionLabels: [string, string, string, string, string, string, string, string];
  zoomInTitle: string;
  zoomOutTitle: string;
  resetNorthTitle: string;
  webglErrorTitle: string;
  webglErrorUnsupported: string;
  webglErrorLost: string;
  hoverElevation: string;
  hoverTodaySun: string;
  hoverAnnualSun: string;
  hoverLiveStatus: string;
  hoverLit: string;
  hoverShaded: string;
  hoverNight: string;
  aslUnit: string;
  yrUnit: string;

  // Right Analysis Panel
  tabPointAnalysis: string;
  tabPvAnalysis: string;
  emptyPointTitle: string;
  emptyPointWithTerrain: string;
  emptyPointNoTerrain: string;
  selectedPointTitle: string;
  closePanelTitle: string;
  pointHeightLabel: string;
  slopeLabel: string;
  todaySunSuffix: (potHours: number) => string;
  nightSub: string;
  mountainShadowSub: string;
  directSunSub: string;
  sunAltAndHorizon: (horizonDeg: number) => string;
  annualOfMax: (pct: number) => string;
  badgeShadow: string;
  badgeNight: string;
  heatmapDragHint: string;
  dailyAltitudeTitle: string;
  dailyIrradianceTitle: string;
  monthlyTotalTitle: string;
  monthlyAvgTitle: string;
  clickMonthHint: string;
  metricWm2: string;
  metricAlt: string;
  metricMonthlyH: string;

  // PV Yield Analysis Tab
  pvAnalysisTitle: string;
  pvWeatherDisclaimer: string;
  pvTotalAnnualKwh: string;
  pvTodayYieldKwh: string;
  pvInstantPowerKw: string;
  pvTotalInstalledKwp: string;
  pvMonthlyChartTitle: string;
  pvMonthlyChartUnit: string;
  pvTableArray: string;
  pvTableConfig: string;
  pvTableToday: string;
  pvTableAnnual: string;
  pvEmptyAnalysis: string;
  pvSelectedMonthLabel: string;
  pvDailyHourlyTitle: string;
  pvDailyHourlyUnit: string;
  pvAnnualHourlyTitle: string;
  pvAnnualHourlyUnit: string;
  pvSelectedHourLabel: string;
  pvCompareFreezeBtn: string;
  pvCompareActiveTitle: string;
  pvComparePinnedLabel: string;
  pvComparePinTitle: string;
  pvCompareResetBtn: string;
  pvCompareClearBtn: string;
  pvWinterSeasonLabel: string;
  pvSummerSeasonLabel: string;
  pvCompareLegendBase: string;
  pvCompareLegendGain: string;
  pvCompareLegendLoss: string;

  // Error messages
  demFetchError: string;
}

const PL: TranslationDict = {
  brandName: 'HelioTeren 3D',
  searchPlaceholder: 'Szukaj miejsca...',
  searchingOsm: 'Wyszukiwanie w OSM...',
  recommendedRegions: 'Polecane rejony górskie',
  analyzeDateAria: 'Data analizy',
  dayOfYearAria: 'Dzień roku',
  hourAria: 'Godzina',
  playSunTitle: 'Animuj ruch słońca',
  pauseSunTitle: 'Zatrzymaj ruch słońca',
  sunAltShort: 'Wys.',
  sunAzShort: 'Az.',
  quickDates: { mar: '21 Mar', jun: '21 Cze', sep: '23 Wrz', dec: '21 Gru' },

  panelTitle: 'Teren i warstwy GPU',
  expandPanel: 'Panel terenu',
  collapsePanel: 'Zwiń panel',
  languageLabel: 'Język',
  modeInspect: 'Analiza punktu',
  modeBuildPv: 'Buduj panele PV',
  locationLabel: 'Lokalizacja',
  basemapAndCamera: 'Podkład mapy i kamera',
  topView2D: 'Widok z góry (2D)',
  view3D: 'Widok 3D',
  basemapAria: 'Styl podkładu mapy',
  basemapOptions: {
    osm: 'OpenStreetMap (Standard)',
    osm_mono: 'OSM Szary (pod heatmapę)',
    topo: 'OpenTopoMap (Warstwice)',
    satellite: 'Satelita (ESRI)',
  },
  heightScale3D: 'Skala wysokości 3D',
  demSectionTitle: 'Dane wysokościowe (DEM)',
  resHints: {
    r25: 'Wysoka (Z13)',
    r50: 'Dokładna (Z12)',
    r100: 'Siatka 100×100 m',
    r200: 'Szybka (Z11)',
  },
  visibleArea: 'Widoczny obszar',
  dataToDownload: 'Dane do pobrania',
  tilesUnit: 'kafelków',
  gridSquaresLabel: 'Kwadraty',
  zoomTooLowPrompt: (cur, min) =>
    `Obecny zoom: ${cur.toFixed(1)}. Przybliż do minimum Zoom ${min}, aby pobrać dokładny teren bez obciążania GPU.`,
  zoomToTargetBtn: (target) => `Przybliż do Zoom ${target.toFixed(1)}`,
  downloadingDem: (loaded, total) => `Pobieranie DEM (${loaded}/${total})...`,
  redownloadTerrain: 'Pobierz teren dla aktualnego widoku',
  downloadTerrain: 'Pobierz dokładny teren',
  elevRange: 'Zakres wysokości',
  calcGrid: 'Siatka obliczeń',
  terrainSamples: 'Próbki terenu',
  samplesUnitK: 'tys. pkt',

  gpuLayersTitle: 'Warstwy analizy GPU',
  requiresDem: 'Wymaga DEM',
  solarHeatmapTitle: 'Podkład nasłonecznienia (Niebieski → Czerwony)',
  overlayNone: 'Brak',
  overlayDaily: 'Dzień',
  overlayAnnual: 'Cały rok',
  bakingAnnualProgress: (step, total) => `Obliczanie mapy rocznej GPU: ${step}/${total} mies.`,
  drawAreaBtn: 'Zaznacz obszar na mapie',
  drawAreaCancelBtn: 'Anuluj zaznaczanie',
  drawAreaBanner: 'Przeciągnij na mapie, aby zaznaczyć obszar obliczeń. Esc – anuluj.',
  clearAreaBtn: 'Użyj widoku mapy',
  calcAreaLabel: 'Obszar obliczeń',
  calcAreaCustom: 'zaznaczony',
  calcAreaViewport: 'widok mapy',
  downloadTerrainArea: 'Pobierz teren dla zaznaczonego obszaru',
  redownloadTerrainArea: 'Pobierz ponownie dla zaznaczonego obszaru',
  tilesCachedInfo: (cached, total) => `${cached}/${total} kafli już w pamięci`,
  cacheUsageLabel: (mb) => `Pamięć podręczna: ${mb} MB`,
  clearCacheBtn: 'Wyczyść',
  processingMosaic: 'Składanie mozaiki terenu…',
  processingSmoothing: 'Wygładzanie danych wysokościowych…',
  downloadedFromCache: (cached, total) => `Z pamięci: ${cached} z ${total} kafli`,
  annualCacheLookup: 'Sprawdzanie zapisanych obliczeń…',
  activeDailyBadge: 'Aktywna mapa dzienna GPU (na mapie)',
  activeAnnualBadge: 'Aktywna mapa roczna GPU (h/rok)',
  dailyMinLabel: '0 h (cień)',
  dailyMidLabel: '50% dnia',
  dailyMaxLabel: '100% słońca',
  annualMinLabel: '1200 h/rok',
  annualMidLabel: '2800 h/rok',
  annualMaxLabel: '4350+ h/rok',
  calcSquaresToggle: (m) => `Kwadraty obliczeń (${m}×${m} m)`,
  opacityLabel: 'Przezroczystość',
  elevPointsTitle: 'Pobrane punkty wysokości',
  elevPointsSub: 'Siatka punktów DEM m n.p.m.',
  liveShadowTitle: 'Aktualny cień (GPU)',
  liveShadowSub: 'Cień rzucany przez góry w wybranej godzinie',
  sidebarFooterHint:
    'Kliknij punkt na mapie, aby zobaczyć wykres słońca. Prawy przycisk / Ctrl + przeciągnij obraca widok 3D.',

  pvBuilderTitle: 'Budowanie zestawów paneli PV',
  pvPlacementHint:
    'Kliknij na mapie, aby postawić nowy zestaw paneli słonecznych, lub kliknij istniejący zestaw, aby go edytować.',
  pvRequiresDem: 'Najpierw pobierz teren (DEM) powyżej, aby umieszczać panele na dokładnej wysokości terenu.',
  pvMoveOnMapHint: 'Kliknij docelowe miejsce na mapie, aby przenieść wybrany zestaw.',
  pvNewArraySettings: 'Parametry nowego zestawu',
  pvSelectedArraySettings: 'Edycja wybranego zestawu',
  pvArrayName: 'Nazwa zestawu',
  pvHeightM: 'Wysokość montażu',
  pvTiltDeg: 'Kąt nachylenia',
  pvAzimuthDeg: 'Kierunek / obrót',
  pvPowerKwp: 'Moc zestawu',
  pvLayoutRowsCols: 'Układ (rzędy × kol.)',
  pvAddAtCenterBtn: 'Dodaj w centrum widoku',
  pvMoveBtn: 'Przenieś na mapie',
  pvCancelMoveBtn: 'Anuluj przenoszenie',
  pvDeleteBtn: 'Usuń zestaw',
  pvArraysListTitle: 'Zestawy w scenie',
  pvNoArraysYet: 'Brak zestawów. Kliknij „Postaw zestaw (Ghost)”, aby umieścić pierwszy.',
  pvQuickDirs: { S: 'Pd 180°', E: 'Ws 90°', W: 'Za 270°', SE: 'Pd-Ws', SW: 'Pd-Za' },
  pvPlaceGhostBtn: 'Postaw nowy zestaw (Ghost)',
  pvCancelGhostBtn: 'Anuluj stawianie (ESC)',
  pvGhostBanner: 'Tryb Ghost: najedź na mapę i kliknij, aby postawić zestaw PV · ESC lub prawy przycisk anuluje',
  pvGizmoHint: 'Chwytaki 3D: podstawa = przesuń · kulka na pierścieniu = obróć · uchwyt nad masztem = wysokość · łuk z boku = kąt',
  pvHandleMove: 'Przesuwanie',
  pvHandleRotate: 'Obrót / azymut',
  pvHandleHeight: 'Wysokość montażu',
  pvHandleTilt: 'Nachylenie paneli',
  pvPanelTypeLabel: 'Typ paneli',
  pvGroundAlbedoLabel: 'Podłoże (odbicie / albedo)',
  pvAlbedoModes: {
    auto: 'Auto (śnieg zimą)',
    grass: 'Trawa (0.20)',
    gravel: 'Żwir (0.35)',
    snow: 'Śnieg (0.75)',
  },
  pvRearGainLabel: 'tył',
  pvPanelDetailsBtn: 'Wykresy i parametry',
  pvPanelImportBtn: 'Wczytaj JSON',
  pvPanelExportBtn: 'Zapisz JSON',
  pvPanelDeleteBtn: 'Usuń model',
  pvPanelImportError: 'Nie udało się wczytać: ',
  pvPanelImported: 'Dodano model: ',
  pvPanelCustomTag: 'własny',
  pvDlgTitle: 'Model panelu',
  pvDlgClose: 'Zamknij',
  pvDlgIam: 'Wpływ kąta padania światła (IAM)',
  pvDlgIamX: 'Kąt padania [°]',
  pvDlgTemp: 'Moc względna a temperatura otoczenia (1000 W/m²)',
  pvDlgTempX: 'Temperatura otoczenia [°C]',
  pvDlgLowLight: 'Sprawność przy słabym świetle',
  pvDlgLowLightX: 'Natężenie [W/m²]',
  pvDlgRelPower: 'Moc względna',
  pvDlgParams: 'Parametry modelu',
  pvDlgNoParams: 'Ten model nie ma regulowanych parametrów.',
  pvDlgReset: 'Przywróć domyślne',
  pvDlgTempOffset: 'Zmiana temperatury otoczenia',
  pvDlgTempNote: 'Temperatura otoczenia to założona klimatologia dla szerokości i wysokości punktu; suwak przesuwa ją o podaną wartość.',
  pvDlgEnergy: 'Produkcja energii (wybrana instalacja)',
  pvDlgMonthly: 'Miesięczna produkcja [kWh]',
  pvDlgTempSweep: 'Roczna produkcja a zmiana temperatury',
  pvDlgAnnual: 'Rocznie',
  pvDlgVsDefault: 'vs domyślne',
  pvDlgAvgTempFactor: 'Śr. współczynnik temperaturowy',
  pvDlgNoArray: 'Zaznacz instalację na mapie (z pobranym terenem), aby zobaczyć wykresy produkcji energii.',
  pvDlgDraftNote: 'Zmiany dotyczą ustawień nowej instalacji (jeszcze nie postawionej).',
  pvDlgFormulas: 'Formuły modelu',
  pvDlgModule: 'Moduł',
  pvArrayTempShift: 'Δ temp.',

  compassTitle: 'Pozycja słońca',
  compassSunBelowHorizon: 'Poniżej horyzontu',
  compassDirectionLabels: ['Pn', 'Pn-Ws', 'Ws', 'Pd-Ws', 'Pd', 'Pd-Za', 'Za', 'Pn-Za'],
  zoomInTitle: 'Przybliż (+)',
  zoomOutTitle: 'Oddal (-)',
  resetNorthTitle: 'Resetuj na północ (2D)',
  webglErrorTitle: 'Błąd renderera WebGL GPU',
  webglErrorUnsupported: 'Twoja przeglądarka nie obsługuje WebGL wymaganego do obliczeń GPU.',
  webglErrorLost: 'Kontekst WebGL GPU został tymczasowo utracony.',
  hoverElevation: 'Wysokość terenu',
  hoverTodaySun: 'Słońce dziś',
  hoverAnnualSun: 'Słońce w roku',
  hoverLiveStatus: 'Teraz',
  hoverLit: 'Światło bezpośrednie',
  hoverShaded: 'W cieniu gór',
  hoverNight: 'Noc',
  aslUnit: 'm n.p.m.',
  yrUnit: 'h/rok',

  tabPointAnalysis: 'Punkt terenu',
  tabPvAnalysis: 'Zestawy PV',
  emptyPointTitle: 'Analiza nasłonecznienia punktu',
  emptyPointWithTerrain:
    'Kliknij dowolne miejsce na mapie, aby wyznaczyć profil horyzontu górskiego i roczną mapę bezpośredniego słońca.',
  emptyPointNoTerrain:
    'Najpierw pobierz dokładny teren (DEM) w panelu po lewej, a następnie kliknij dowolny punkt na mapie.',
  selectedPointTitle: 'Wybrany punkt pomiarowy',
  closePanelTitle: 'Zamknij panel',
  pointHeightLabel: 'Wysokość punktu nad terenem',
  slopeLabel: 'Nachylenie',
  todaySunSuffix: (pot) => `słońca dziś (z ${pot.toFixed(1)} h)`,
  nightSub: 'noc (poniżej horyzontu)',
  mountainShadowSub: 'w cieniu gór',
  directSunSub: 'światło bezpośrednie',
  sunAltAndHorizon: (hor) => `wys. słońca · próg gór ${hor.toFixed(1)}°`,
  annualOfMax: (pct) => `rocznie (${pct}% max)`,
  badgeShadow: 'Cień gór',
  badgeNight: 'Noc',
  heatmapDragHint: 'Kliknij lub przeciągnij na mapie rocznej, aby ustawić datę i godzinę.',
  dailyAltitudeTitle: 'Wysokość słońca vs próg gór (°)',
  dailyIrradianceTitle: 'Dzień: światło bezpośrednie (W/m²)',
  monthlyTotalTitle: 'Suma godzin w miesiącu',
  monthlyAvgTitle: 'Średnio godzin słońca / dzień',
  clickMonthHint: 'kliknij miesiąc',
  metricWm2: 'W/m²',
  metricAlt: 'Wysokość °',
  metricMonthlyH: 'h / mies.',

  pvAnalysisTitle: 'Wydajność zestawów paneli PV',
  pvWeatherDisclaimer:
    'Założenie czystego nieba: obliczenia zakładają zawsze dobrą, słoneczną pogodę i nie uwzględniają zachmurzenia ani warunków atmosferycznych.',
  pvTotalAnnualKwh: 'Suma roczna',
  pvTodayYieldKwh: 'Uzysk dziś',
  pvInstantPowerKw: 'Moc teraz',
  pvTotalInstalledKwp: 'Łączna moc',
  pvMonthlyChartTitle: 'Miesięczny uzysk energii wg zestawów',
  pvMonthlyChartUnit: 'kWh / mies.',
  pvTableArray: 'Zestaw',
  pvTableConfig: 'Kąt / Kier. / Wys.',
  pvTableToday: 'Dziś',
  pvTableAnnual: 'Rok',
  pvEmptyAnalysis:
    'Dodaj co najmniej jeden zestaw paneli w trybie „Buduj panele PV”, aby zobaczyć godzinowe i miesięczne porównanie uzysków.',
  pvSelectedMonthLabel: 'Wybrany miesiąc',
  pvDailyHourlyTitle: 'Wybrany dzień — produkcja godzina po godzinie',
  pvDailyHourlyUnit: 'kWh / godz.',
  pvAnnualHourlyTitle: 'Suma roczna — godzina po godzinie (off-grid)',
  pvAnnualHourlyUnit: 'kWh / rok',
  pvSelectedHourLabel: 'Godzina',
  pvCompareFreezeBtn: 'Zamroź wykresy do porównania',
  pvCompareActiveTitle: 'Porównanie z zamrożoną bazą',
  pvComparePinnedLabel: 'Przypięta',
  pvComparePinTitle: 'Przypnij bazę (utrzymuj przy kolejnych korektach)',
  pvCompareResetBtn: 'Ustaw jako bazę',
  pvCompareClearBtn: 'Zamknij',
  pvWinterSeasonLabel: 'Zima (Gru–Lut)',
  pvSummerSeasonLabel: 'Lato (Cze–Sie)',
  pvCompareLegendBase: 'Baza',
  pvCompareLegendGain: 'Zysk',
  pvCompareLegendLoss: 'Strata',

  demFetchError: 'Nie udało się pobrać danych wysokościowych DEM dla tego obszaru.',
};

const EN: TranslationDict = {
  brandName: 'HelioTeren 3D',
  searchPlaceholder: 'Search location...',
  searchingOsm: 'Searching OSM...',
  recommendedRegions: 'Featured mountain regions',
  analyzeDateAria: 'Analysis date',
  dayOfYearAria: 'Day of year',
  hourAria: 'Hour of day',
  playSunTitle: 'Animate solar path',
  pauseSunTitle: 'Pause solar path',
  sunAltShort: 'Alt.',
  sunAzShort: 'Az.',
  quickDates: { mar: '21 Mar', jun: '21 Jun', sep: '23 Sep', dec: '21 Dec' },

  panelTitle: 'Terrain & GPU Layers',
  expandPanel: 'Terrain panel',
  collapsePanel: 'Collapse panel',
  languageLabel: 'Language',
  modeInspect: 'Inspect point',
  modeBuildPv: 'Build PV panels',
  locationLabel: 'Location',
  basemapAndCamera: 'Basemap & camera',
  topView2D: 'Top view (2D)',
  view3D: '3D view',
  basemapAria: 'Basemap style',
  basemapOptions: {
    osm: 'OpenStreetMap (Standard)',
    osm_mono: 'OSM Grayscale (for heatmap)',
    topo: 'OpenTopoMap (Contours)',
    satellite: 'Satellite (ESRI)',
  },
  heightScale3D: '3D height scale',
  demSectionTitle: 'Elevation Data (DEM)',
  resHints: {
    r25: 'High (Z13)',
    r50: 'Fine (Z12)',
    r100: '100×100 m grid',
    r200: 'Fast (Z11)',
  },
  visibleArea: 'Visible area',
  dataToDownload: 'Data to download',
  tilesUnit: 'tiles',
  gridSquaresLabel: 'Grid cells',
  zoomTooLowPrompt: (cur, min) =>
    `Current zoom: ${cur.toFixed(1)}. Zoom in to at least Zoom ${min} to fetch high-resolution terrain safely.`,
  zoomToTargetBtn: (target) => `Zoom to ${target.toFixed(1)}`,
  downloadingDem: (loaded, total) => `Downloading DEM (${loaded}/${total})...`,
  redownloadTerrain: 'Download terrain for current view',
  downloadTerrain: 'Download accurate terrain',
  elevRange: 'Elevation range',
  calcGrid: 'Computation grid',
  terrainSamples: 'Terrain samples',
  samplesUnitK: 'k pts',

  gpuLayersTitle: 'GPU Analysis Layers',
  requiresDem: 'Requires DEM',
  solarHeatmapTitle: 'Direct Sunlight Overlay (Blue → Red)',
  overlayNone: 'Off',
  overlayDaily: 'Daily',
  overlayAnnual: 'Annual',
  bakingAnnualProgress: (step, total) => `Baking GPU annual map: ${step}/${total} mo.`,
  drawAreaBtn: 'Select area on map',
  drawAreaCancelBtn: 'Cancel selection',
  drawAreaBanner: 'Drag on the map to select the calculation area. Esc to cancel.',
  clearAreaBtn: 'Use map view',
  calcAreaLabel: 'Calculation area',
  calcAreaCustom: 'selected',
  calcAreaViewport: 'map view',
  downloadTerrainArea: 'Download terrain for selected area',
  redownloadTerrainArea: 'Download again for selected area',
  tilesCachedInfo: (cached, total) => `${cached}/${total} tiles already cached`,
  cacheUsageLabel: (mb) => `Local cache: ${mb} MB`,
  clearCacheBtn: 'Clear',
  processingMosaic: 'Assembling terrain mosaic…',
  processingSmoothing: 'Smoothing elevation data…',
  downloadedFromCache: (cached, total) => `From cache: ${cached} of ${total} tiles`,
  annualCacheLookup: 'Checking stored results…',
  activeDailyBadge: 'Active GPU daily map (on map)',
  activeAnnualBadge: 'Active GPU annual map (h/yr)',
  dailyMinLabel: '0 h (shade)',
  dailyMidLabel: '50% day',
  dailyMaxLabel: '100% sun',
  annualMinLabel: '1200 h/yr',
  annualMidLabel: '2800 h/yr',
  annualMaxLabel: '4350+ h/yr',
  calcSquaresToggle: (m) => `Grid squares (${m}×${m} m)`,
  opacityLabel: 'Opacity',
  elevPointsTitle: 'Downloaded elevation points',
  elevPointsSub: 'DEM elevation sample grid (m a.s.l.)',
  liveShadowTitle: 'Live mountain shadow (GPU)',
  liveShadowSub: 'Real-time terrain shadow for selected hour',
  sidebarFooterHint:
    'Click any point on the map to inspect its solar curve. Right-drag / Ctrl-drag rotates 3D view.',

  pvBuilderTitle: 'Solar PV Array Builder',
  pvPlacementHint:
    'Click anywhere on the map to place a new solar panel array, or click an existing array to edit it.',
  pvRequiresDem: 'Download terrain (DEM) first so arrays snap to real ground elevation and mountain horizon.',
  pvMoveOnMapHint: 'Click a destination on the map to relocate the selected array.',
  pvNewArraySettings: 'New array defaults',
  pvSelectedArraySettings: 'Selected array settings',
  pvArrayName: 'Array name',
  pvHeightM: 'Mount height',
  pvTiltDeg: 'Panel tilt',
  pvAzimuthDeg: 'Orientation / azimuth',
  pvPowerKwp: 'Rated power',
  pvLayoutRowsCols: 'Layout (rows × cols)',
  pvAddAtCenterBtn: 'Place at view center',
  pvMoveBtn: 'Move on map',
  pvCancelMoveBtn: 'Cancel move',
  pvDeleteBtn: 'Delete array',
  pvArraysListTitle: 'Arrays in scene',
  pvNoArraysYet: 'No PV arrays yet. Click "Place new array (Ghost)" to place your first array.',
  pvQuickDirs: { S: 'S 180°', E: 'E 90°', W: 'W 270°', SE: 'SE', SW: 'SW' },
  pvPlaceGhostBtn: 'Place new array (Ghost)',
  pvCancelGhostBtn: 'Cancel placement (ESC)',
  pvGhostBanner: 'Ghost mode: move over the map and click to drop PV array · ESC or right-click cancels',
  pvGizmoHint: '3D Handles: base = move · outer ring knob = rotate · top mast knob = height · side knob = tilt',
  pvHandleMove: 'Moving array',
  pvHandleRotate: 'Azimuth rotation',
  pvHandleHeight: 'Mount height',
  pvHandleTilt: 'Panel tilt',
  pvPanelTypeLabel: 'Panel type',
  pvGroundAlbedoLabel: 'Ground surface (albedo)',
  pvAlbedoModes: {
    auto: 'Auto (winter snow)',
    grass: 'Grass (0.20)',
    gravel: 'Gravel (0.35)',
    snow: 'Snow (0.75)',
  },
  pvRearGainLabel: 'rear',
  pvPanelDetailsBtn: 'Charts & parameters',
  pvPanelImportBtn: 'Load JSON',
  pvPanelExportBtn: 'Save JSON',
  pvPanelDeleteBtn: 'Delete model',
  pvPanelImportError: 'Could not load: ',
  pvPanelImported: 'Model added: ',
  pvPanelCustomTag: 'custom',
  pvDlgTitle: 'Panel model',
  pvDlgClose: 'Close',
  pvDlgIam: 'Incidence-angle effect (IAM)',
  pvDlgIamX: 'Angle of incidence [°]',
  pvDlgTemp: 'Relative power vs ambient temperature (1000 W/m²)',
  pvDlgTempX: 'Ambient temperature [°C]',
  pvDlgLowLight: 'Low-light efficiency',
  pvDlgLowLightX: 'Irradiance [W/m²]',
  pvDlgRelPower: 'Relative power',
  pvDlgParams: 'Model parameters',
  pvDlgNoParams: 'This model has no adjustable parameters.',
  pvDlgReset: 'Reset to defaults',
  pvDlgTempOffset: 'Ambient temperature shift',
  pvDlgTempNote: 'Ambient temperature is an assumed climatology for the point\'s latitude and elevation; the slider shifts it by the given amount.',
  pvDlgEnergy: 'Energy yield (selected array)',
  pvDlgMonthly: 'Monthly yield [kWh]',
  pvDlgTempSweep: 'Annual yield vs temperature shift',
  pvDlgAnnual: 'Annual',
  pvDlgVsDefault: 'vs default',
  pvDlgAvgTempFactor: 'Avg. temperature factor',
  pvDlgNoArray: 'Select an array on the map (with terrain downloaded) to see energy yield charts.',
  pvDlgDraftNote: 'Changes apply to the settings of the new array (not placed yet).',
  pvDlgFormulas: 'Model formulas',
  pvDlgModule: 'Module',
  pvArrayTempShift: 'Δ temp.',

  compassTitle: 'Sun position',
  compassSunBelowHorizon: 'Below horizon',
  compassDirectionLabels: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'],
  zoomInTitle: 'Zoom in (+)',
  zoomOutTitle: 'Zoom out (-)',
  resetNorthTitle: 'Reset north (2D)',
  webglErrorTitle: 'WebGL GPU Renderer Error',
  webglErrorUnsupported: 'Your browser does not support WebGL required for GPU calculations.',
  webglErrorLost: 'WebGL GPU context was temporarily lost.',
  hoverElevation: 'Ground elevation',
  hoverTodaySun: 'Sun today',
  hoverAnnualSun: 'Annual sun',
  hoverLiveStatus: 'Now',
  hoverLit: 'Direct sunlight',
  hoverShaded: 'Mountain shadow',
  hoverNight: 'Night',
  aslUnit: 'm a.s.l.',
  yrUnit: 'h/yr',

  tabPointAnalysis: 'Terrain point',
  tabPvAnalysis: 'PV arrays',
  emptyPointTitle: 'Point Solar Inspection',
  emptyPointWithTerrain:
    'Click any point on the map to compute its 360° mountain horizon and annual direct sunlight map.',
  emptyPointNoTerrain:
    'Download elevation data (DEM) in the left panel first, then click any point on the map.',
  selectedPointTitle: 'Selected measurement point',
  closePanelTitle: 'Close panel',
  pointHeightLabel: 'Point height above ground',
  slopeLabel: 'Slope',
  todaySunSuffix: (pot) => `sun today (of ${pot.toFixed(1)} h)`,
  nightSub: 'night (below horizon)',
  mountainShadowSub: 'in mountain shadow',
  directSunSub: 'direct sunlight',
  sunAltAndHorizon: (hor) => `sun alt · ridge ${hor.toFixed(1)}°`,
  annualOfMax: (pct) => `annual (${pct}% max)`,
  badgeShadow: 'Ridge shade',
  badgeNight: 'Night',
  heatmapDragHint: 'Click or drag on the annual map to set date and time.',
  dailyAltitudeTitle: 'Sun altitude vs terrain horizon (°)',
  dailyIrradianceTitle: 'Day: direct irradiance (W/m²)',
  monthlyTotalTitle: 'Monthly sun hours total',
  monthlyAvgTitle: 'Average sun hours / day',
  clickMonthHint: 'click month',
  metricWm2: 'W/m²',
  metricAlt: 'Altitude °',
  metricMonthlyH: 'h / mo.',

  pvAnalysisTitle: 'PV Array Energy Yield',
  pvWeatherDisclaimer:
    'Clear-sky assumption: calculations always assume sunny weather and do not account for cloud cover or weather conditions.',
  pvTotalAnnualKwh: 'Annual total',
  pvTodayYieldKwh: 'Today yield',
  pvInstantPowerKw: 'Power now',
  pvTotalInstalledKwp: 'Total capacity',
  pvMonthlyChartTitle: 'Monthly energy yield by array',
  pvMonthlyChartUnit: 'kWh / mo.',
  pvTableArray: 'Array',
  pvTableConfig: 'Tilt / Az / Ht',
  pvTableToday: 'Today',
  pvTableAnnual: 'Year',
  pvEmptyAnalysis:
    'Place at least one solar array in "Build PV panels" mode to compare hourly and monthly yields.',
  pvSelectedMonthLabel: 'Active month',
  pvDailyHourlyTitle: 'Selected day — hourly production',
  pvDailyHourlyUnit: 'kWh / hr',
  pvAnnualHourlyTitle: 'Annual sum — hour by hour (off-grid)',
  pvAnnualHourlyUnit: 'kWh / yr',
  pvSelectedHourLabel: 'Hour',
  pvCompareFreezeBtn: 'Freeze charts to compare',
  pvCompareActiveTitle: 'Comparing vs frozen baseline',
  pvComparePinnedLabel: 'Pinned',
  pvComparePinTitle: 'Pin baseline across multiple edits',
  pvCompareResetBtn: 'Set as baseline',
  pvCompareClearBtn: 'Clear',
  pvWinterSeasonLabel: 'Winter (Dec–Feb)',
  pvSummerSeasonLabel: 'Summer (Jun–Aug)',
  pvCompareLegendBase: 'Baseline',
  pvCompareLegendGain: 'Gain',
  pvCompareLegendLoss: 'Loss',

  demFetchError: 'Failed to download DEM elevation data for this area.',
};

const EO: TranslationDict = {
  brandName: 'HelioTeren 3D',
  searchPlaceholder: 'Serĉi lokon...',
  searchingOsm: 'Serĉante en OSM...',
  recommendedRegions: 'Rekomenditaj montaroj',
  analyzeDateAria: 'Dato de analizo',
  dayOfYearAria: 'Tago de jaro',
  hourAria: 'Horo de tago',
  playSunTitle: 'Animi sunan movon',
  pauseSunTitle: 'Paŭzigi sunan movon',
  sunAltShort: 'Alt.',
  sunAzShort: 'Az.',
  quickDates: { mar: '21 Mar', jun: '21 Jun', sep: '23 Sep', dec: '21 Dec' },

  panelTitle: 'Tereno kaj GPU-tavoloj',
  expandPanel: 'Terena panelo',
  collapsePanel: 'Maletendi panelon',
  languageLabel: 'Lingvo',
  modeInspect: 'Analizi punkton',
  modeBuildPv: 'Konstrui PV-panelojn',
  locationLabel: 'Loko',
  basemapAndCamera: 'Bazmapo kaj kamero',
  topView2D: 'Supra vido (2D)',
  view3D: '3D-vido',
  basemapAria: 'Stilo de bazmapo',
  basemapOptions: {
    osm: 'OpenStreetMap (Norma)',
    osm_mono: 'OSM Griza (por varmomapo)',
    topo: 'OpenTopoMap (Konturoj)',
    satellite: 'Satelito (ESRI)',
  },
  heightScale3D: '3D-alteca skalo',
  demSectionTitle: 'Altecaj datumoj (DEM)',
  resHints: {
    r25: 'Alta (Z13)',
    r50: 'Preciza (Z12)',
    r100: 'Krado 100×100 m',
    r200: 'Rapida (Z11)',
  },
  visibleArea: 'Videbla areo',
  dataToDownload: 'Elŝutotaj datumoj',
  tilesUnit: 'kaheloj',
  gridSquaresLabel: 'Kvadratoj',
  zoomTooLowPrompt: (cur, min) =>
    `Nuna zomo: ${cur.toFixed(1)}. Zomu almenaŭ ĝis Zomo ${min} por elŝuti precizan terenon sen troŝarĝi GPU.`,
  zoomToTargetBtn: (target) => `Zomi al ${target.toFixed(1)}`,
  downloadingDem: (loaded, total) => `Elŝutante DEM (${loaded}/${total})...`,
  redownloadTerrain: 'Elŝuti terenon por nuna vido',
  downloadTerrain: 'Elŝuti precizan terenon',
  elevRange: 'Alteca gamo',
  calcGrid: 'Kalkula krado',
  terrainSamples: 'Terenaj specimenoj',
  samplesUnitK: 'mil pkt',

  gpuLayersTitle: 'GPU-analizaj tavoloj',
  requiresDem: 'Postulas DEM',
  solarHeatmapTitle: 'Rekta sunluma tavolo (Blua → Ruĝa)',
  overlayNone: 'Neniu',
  overlayDaily: 'Tago',
  overlayAnnual: 'Tuta jaro',
  bakingAnnualProgress: (step, total) => `Kalkulante jaran GPU-mapon: ${step}/${total} mon.`,
  drawAreaBtn: 'Marki areon sur mapo',
  drawAreaCancelBtn: 'Nuligi markadon',
  drawAreaBanner: 'Treni sur la mapo por marki la kalkulan areon. Esc – nuligi.',
  clearAreaBtn: 'Uzi mapan vidon',
  calcAreaLabel: 'Kalkula areo',
  calcAreaCustom: 'markita',
  calcAreaViewport: 'mapa vido',
  downloadTerrainArea: 'Elŝuti terenon por markita areo',
  redownloadTerrainArea: 'Reelŝuti por markita areo',
  tilesCachedInfo: (cached, total) => `${cached}/${total} kaheloj jam en kaŝmemoro`,
  cacheUsageLabel: (mb) => `Loka kaŝmemoro: ${mb} MB`,
  clearCacheBtn: 'Vakigi',
  processingMosaic: 'Kunmetante terenan mozaikon…',
  processingSmoothing: 'Glatigante altecajn datumojn…',
  downloadedFromCache: (cached, total) => `El kaŝmemoro: ${cached} el ${total} kaheloj`,
  annualCacheLookup: 'Kontrolante konservitajn rezultojn…',
  activeDailyBadge: 'Aktiva taga GPU-mapo (sur mape)',
  activeAnnualBadge: 'Aktiva jara GPU-mapo (h/jaro)',
  dailyMinLabel: '0 h (ombro)',
  dailyMidLabel: '50% tago',
  dailyMaxLabel: '100% suno',
  annualMinLabel: '1200 h/j',
  annualMidLabel: '2800 h/j',
  annualMaxLabel: '4350+ h/j',
  calcSquaresToggle: (m) => `Kalkulaj kvadratoj (${m}×${m} m)`,
  opacityLabel: 'Opakeco',
  elevPointsTitle: 'Elŝutitaj altec-punktoj',
  elevPointsSub: 'Krado de DEM-punktoj m s.m.',
  liveShadowTitle: 'Aktuala ombro (GPU)',
  liveShadowSub: 'Montara ombro por la elektita horo',
  sidebarFooterHint:
    'Alklaku punkton sur la mapo por suna grafiko. Dekstra klako / Ctrl + treno turnas la 3D-vidon.',

  pvBuilderTitle: 'Konstruado de PV-aroj',
  pvPlacementHint:
    'Alklaku sur la mapo por meti novan sunpanelan aron, aŭ alklaku ekzistantan aron por redakti ĝin.',
  pvRequiresDem: 'Unue elŝutu terenon (DEM) supre por meti panelojn sur realan grundan altecon.',
  pvMoveOnMapHint: 'Alklaku novan lokon sur la mapo por movi la elektitan aron.',
  pvNewArraySettings: 'Parametroj de nova aro',
  pvSelectedArraySettings: 'Redaktado de elektita aro',
  pvArrayName: 'Nomo de aro',
  pvHeightM: 'Munta alteco',
  pvTiltDeg: 'Kliniĝa angulo',
  pvAzimuthDeg: 'Direkto / rotacio',
  pvPowerKwp: 'Povo de aro',
  pvLayoutRowsCols: 'Aranĝo (vicoj × kol.)',
  pvAddAtCenterBtn: 'Aldoni ĉe centro',
  pvMoveBtn: 'Movi sur mapo',
  pvCancelMoveBtn: 'Nuligi movon',
  pvDeleteBtn: 'Forigi aron',
  pvArraysListTitle: 'Aroj en sceno',
  pvNoArraysYet: 'Neniu PV-aro ankoraŭ. Alklaku „Meti novan aron (Fantomo)” por komenci.',
  pvQuickDirs: { S: 'Sd 180°', E: 'Or 90°', W: 'Ok 270°', SE: 'Sd-Or', SW: 'Sd-Ok' },
  pvPlaceGhostBtn: 'Meti novan aron (Fantomo)',
  pvCancelGhostBtn: 'Nuligi metadon (ESC)',
  pvGhostBanner: 'Fantoma reĝimo: movu super la mapon kaj alklaku por meti PV-aron · ESC aŭ dekstra klako nuligas',
  pvGizmoHint: '3D-teniloj: bazo = movi · ekstera globo = turni · supra tenilo = alteco · flanka globo = kliniĝo',
  pvHandleMove: 'Movante aron',
  pvHandleRotate: 'Rotacio / azimuto',
  pvHandleHeight: 'Munta alteco',
  pvHandleTilt: 'Kliniĝo de panelo',
  pvPanelTypeLabel: 'Panela tipo',
  pvGroundAlbedoLabel: 'Grundo (albedo)',
  pvAlbedoModes: {
    auto: 'Aŭto (vintra neĝo)',
    grass: 'Herbo (0.20)',
    gravel: 'Gruzo (0.35)',
    snow: 'Neĝo (0.75)',
  },
  pvRearGainLabel: 'dorso',
  pvPanelDetailsBtn: 'Grafikoj kaj parametroj',
  pvPanelImportBtn: 'Ŝargi JSON',
  pvPanelExportBtn: 'Konservi JSON',
  pvPanelDeleteBtn: 'Forigi modelon',
  pvPanelImportError: 'Ne eblis ŝargi: ',
  pvPanelImported: 'Modelo aldonita: ',
  pvPanelCustomTag: 'propra',
  pvDlgTitle: 'Panela modelo',
  pvDlgClose: 'Fermi',
  pvDlgIam: 'Efiko de enfala angulo (IAM)',
  pvDlgIamX: 'Enfala angulo [°]',
  pvDlgTemp: 'Relativa potenco laŭ ĉirkaŭa temperaturo (1000 W/m²)',
  pvDlgTempX: 'Ĉirkaŭa temperaturo [°C]',
  pvDlgLowLight: 'Efikeco ĉe malforta lumo',
  pvDlgLowLightX: 'Radiado [W/m²]',
  pvDlgRelPower: 'Relativa potenco',
  pvDlgParams: 'Parametroj de la modelo',
  pvDlgNoParams: 'Ĉi tiu modelo ne havas ĝustigeblajn parametrojn.',
  pvDlgReset: 'Restarigi defaŭltojn',
  pvDlgTempOffset: 'Ŝovo de ĉirkaŭa temperaturo',
  pvDlgTempNote: 'La ĉirkaŭa temperaturo estas supozita klimato laŭ latitudo kaj alteco; la ŝovilo movas ĝin.',
  pvDlgEnergy: 'Energiproduktado (elektita aro)',
  pvDlgMonthly: 'Monata produktado [kWh]',
  pvDlgTempSweep: 'Jara produktado laŭ temperaturŝovo',
  pvDlgAnnual: 'Jare',
  pvDlgVsDefault: 'kontraŭ defaŭlto',
  pvDlgAvgTempFactor: 'Meza temperatura faktoro',
  pvDlgNoArray: 'Elektu aron sur la mapo (kun elŝutita tereno) por vidi grafikojn.',
  pvDlgDraftNote: 'Ŝanĝoj validas por la agordoj de la nova aro (ankoraŭ ne metita).',
  pvDlgFormulas: 'Formuloj de la modelo',
  pvDlgModule: 'Modulo',
  pvArrayTempShift: 'Δ temp.',

  compassTitle: 'Pozicio de la suno',
  compassSunBelowHorizon: 'Sub horizonto',
  compassDirectionLabels: ['Nd', 'Nd-Or', 'Or', 'Sd-Or', 'Sd', 'Sd-Ok', 'Ok', 'Nd-Ok'],
  zoomInTitle: 'Alproksimigi (+)',
  zoomOutTitle: 'Malproksimigi (-)',
  resetNorthTitle: 'Restarigi nordon (2D)',
  webglErrorTitle: 'Eraro de WebGL GPU-bildigilo',
  webglErrorUnsupported: 'Via retumilo ne subtenas WebGL necesan por GPU-kalkuloj.',
  webglErrorLost: 'La kunteksto WebGL GPU estis portempe perdita.',
  hoverElevation: 'Grunda alteco',
  hoverTodaySun: 'Suno hodiaŭ',
  hoverAnnualSun: 'Jara suno',
  hoverLiveStatus: 'Nun',
  hoverLit: 'Rekta sunlumo',
  hoverShaded: 'Montara ombro',
  hoverNight: 'Nokto',
  aslUnit: 'm s.m.',
  yrUnit: 'h/j',

  tabPointAnalysis: 'Terena punkto',
  tabPvAnalysis: 'PV-aroj',
  emptyPointTitle: 'Suna analizo de punkto',
  emptyPointWithTerrain:
    'Alklaku ajnan lokon sur la mapo por kalkuli la montaran horizonton kaj jaran rektan sunlumon.',
  emptyPointNoTerrain:
    'Unue elŝutu precizan terenon (DEM) en la maldekstra panelo, poste alklaku punkton sur la mapo.',
  selectedPointTitle: 'Elektita mezurpunkto',
  closePanelTitle: 'Fermi panelon',
  pointHeightLabel: 'Alteco super la grundo',
  slopeLabel: 'Deklivo',
  todaySunSuffix: (pot) => `suno hodiaŭ (el ${pot.toFixed(1)} h)`,
  nightSub: 'nokto (sub horizonto)',
  mountainShadowSub: 'en montara ombro',
  directSunSub: 'rekta sunlumo',
  sunAltAndHorizon: (hor) => `sun-alt. · monto ${hor.toFixed(1)}°`,
  annualOfMax: (pct) => `jare (${pct}% maks)`,
  badgeShadow: 'Montara ombro',
  badgeNight: 'Nokto',
  heatmapDragHint: 'Alklaku aŭ trenu sur la jara mapo por elekti daton kaj horon.',
  dailyAltitudeTitle: 'Suna alteco vs montara horizonto (°)',
  dailyIrradianceTitle: 'Tago: rekta radiado (W/m²)',
  monthlyTotalTitle: 'Monata sumo de sunaj horoj',
  monthlyAvgTitle: 'Averaĝe sunhoroj / tago',
  clickMonthHint: 'klaku monaton',
  metricWm2: 'W/m²',
  metricAlt: 'Alteco °',
  metricMonthlyH: 'h / mon.',

  pvAnalysisTitle: 'Produktado de PV-aroj',
  pvWeatherDisclaimer:
    'Klarsuna supozo: kalkuloj ĉiam supozas bonan, sunan veteron kaj ne konsideras nubojn nek veterkondiĉojn.',
  pvTotalAnnualKwh: 'Jara sumo',
  pvTodayYieldKwh: 'Hodiaŭa produkto',
  pvInstantPowerKw: 'Povo nun',
  pvTotalInstalledKwp: 'Tuta povo',
  pvMonthlyChartTitle: 'Monata energiprodukto laŭ aroj',
  pvMonthlyChartUnit: 'kWh / mon.',
  pvTableArray: 'Aro',
  pvTableConfig: 'Klin / Dir / Alt',
  pvTableToday: 'Hodiaŭ',
  pvTableAnnual: 'Jaro',
  pvEmptyAnalysis:
    'Aldonu almenaŭ unu sunpanelan aron en reĝimo „Konstrui PV-panelojn” por vidi horajn kaj monatajn komparojn.',
  pvSelectedMonthLabel: 'Aktiva monato',
  pvDailyHourlyTitle: 'Elektita tago — produkto horon post horo',
  pvDailyHourlyUnit: 'kWh / h',
  pvAnnualHourlyTitle: 'Jara sumo — horon post horo (off-grid)',
  pvAnnualHourlyUnit: 'kWh / jaro',
  pvSelectedHourLabel: 'Horo',
  pvCompareFreezeBtn: 'Frostigi grafikojn por kompari',
  pvCompareActiveTitle: 'Komparo kun frostigita bazo',
  pvComparePinnedLabel: 'Fiksita',
  pvComparePinTitle: 'Fiksi bazon tra pluraj redaktoj',
  pvCompareResetBtn: 'Fiksi novan bazon',
  pvCompareClearBtn: 'Fermi',
  pvWinterSeasonLabel: 'Vintro (Dec–Feb)',
  pvSummerSeasonLabel: 'Somero (Jun–Aŭg)',
  pvCompareLegendBase: 'Bazo',
  pvCompareLegendGain: 'Gajno',
  pvCompareLegendLoss: 'Perdo',

  demFetchError: 'Malsukcesis elŝuti DEM-altecajn datumojn por ĉi tiu areo.',
};

export const TRANSLATIONS: Record<Locale, TranslationDict> = {
  pl: PL,
  en: EN,
  eo: EO,
};
