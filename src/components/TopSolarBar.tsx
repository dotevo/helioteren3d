import { useEffect, useRef, useState } from 'react';
import { Calendar, Clock, MapPin, Pause, Play, Search, Sun } from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import type { LocationPreset, SolarPosition } from '../types/solar';
import { formatHourToHHMM, monthDayToDayOfYear } from '../utils/solarMath';
import { geocodeUrl } from '../utils/remoteTiles';

export const LOCATION_PRESETS: LocationPreset[] = [
  { name: 'Zakopane · Tatry', region: 'PL', lat: 49.275, lon: 19.955, zoom: 12.4 },
  { name: 'Karpacz · Śnieżka', region: 'PL', lat: 50.748, lon: 15.735, zoom: 12.5 },
  { name: 'Wetlina · Bieszczady', region: 'PL', lat: 49.158, lon: 22.465, zoom: 12.4 },
  { name: 'Zermatt · Matterhorn', region: 'CH', lat: 46.012, lon: 7.738, zoom: 12.2 },
];

interface GeocodeResult {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
}

interface TopSolarBarProps {
  dayOfYear: number;
  hour: number;
  isPlaying: boolean;
  solarPosition: SolarPosition;
  t: TranslationDict;
  onChangeDay: (doy: number) => void;
  onChangeHour: (hour: number) => void;
  onTogglePlay: () => void;
  onSelectLocation: (lat: number, lon: number, zoom: number, label?: string) => void;
}

export function TopSolarBar({
  dayOfYear,
  hour,
  isPlaying,
  solarPosition,
  t,
  onChangeDay,
  onChangeHour,
  onTogglePlay,
  onSelectLocation,
}: TopSolarBarProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const searchWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (q.length < 2) return;
    setSearching(true);
    setDropdownOpen(true);
    try {
      const res = await fetch(geocodeUrl(q), { headers: { Accept: 'application/json' } });
      if (res.ok) {
        const data = (await res.json()) as GeocodeResult[];
        setResults(data);
      }
    } finally {
      setSearching(false);
    }
  };

  const dateInputVal = (() => {
    const d = new Date(Date.UTC(2025, 0, dayOfYear));
    return d.toISOString().slice(0, 10);
  })();

  const handleDateInput = (val: string) => {
    if (!val) return;
    const parts = val.split('-').map(Number);
    if (parts.length !== 3) return;
    const start = Date.UTC(parts[0], 0, 0);
    const cur = Date.UTC(parts[0], parts[1] - 1, parts[2]);
    const doy = Math.max(1, Math.min(365, Math.round((cur - start) / 86400000)));
    onChangeDay(doy);
  };

  const quickDates = [
    { label: t.quickDates.mar, doy: monthDayToDayOfYear(2, 21) },
    { label: t.quickDates.jun, doy: monthDayToDayOfYear(5, 21) },
    { label: t.quickDates.sep, doy: monthDayToDayOfYear(8, 23) },
    { label: t.quickDates.dec, doy: monthDayToDayOfYear(11, 21) },
  ];

  return (
    <header className="relative z-30 bg-white border-b border-slate-200 px-3 lg:px-4 py-2 lg:py-0 lg:h-14 flex flex-wrap lg:flex-nowrap items-center justify-between gap-x-2 gap-y-1.5 lg:gap-4 shrink-0">
      {/* Zone 1: Brand + Location Search */}
      <div className="flex items-center gap-2.5 lg:gap-3 min-w-0 flex-1 lg:flex-none lg:shrink-0">
        <div className="flex items-center gap-1.5 whitespace-nowrap shrink-0">
          <Sun className="w-5 h-5 text-amber-500 shrink-0" />
          <span className="text-sm lg:text-base font-bold tracking-tight text-slate-900">
            {t.brandName}
          </span>
        </div>

        <div ref={searchWrapRef} className="relative block flex-1 min-w-0 lg:flex-none lg:w-56 xl:w-64 lg:shrink-0">
          <form onSubmit={handleSearch} className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
            <input
              type="text"
              value={query}
              onFocus={() => setDropdownOpen(true)}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="w-full h-8 pl-8 pr-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-sky-500 focus:bg-white transition-colors"
            />
          </form>

          {dropdownOpen && (
            <div className="absolute left-0 w-[min(18rem,calc(100vw-1.5rem))] top-9 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden z-50">
              {searching && (
                <div className="px-3 py-2 text-xs text-slate-500">{t.searchingOsm}</div>
              )}
              {!searching && results.length > 0 && (
                <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
                  {results.map((item) => (
                    <button
                      key={item.place_id}
                      type="button"
                      onClick={() => {
                        onSelectLocation(
                          Number(item.lat),
                          Number(item.lon),
                          12.6,
                          item.display_name.split(',')[0]
                        );
                        setDropdownOpen(false);
                      }}
                      className="w-full text-left px-3 py-2 text-xs hover:bg-slate-50 flex items-start gap-2 transition-colors"
                    >
                      <MapPin className="w-3.5 h-3.5 text-sky-600 shrink-0 mt-0.5" />
                      <span className="text-slate-700 line-clamp-2">{item.display_name}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="border-t border-slate-100 bg-slate-50/70 p-2">
                <div className="text-[11px] font-medium text-slate-500 px-1 mb-1">
                  {t.recommendedRegions}
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {LOCATION_PRESETS.map((p) => (
                    <button
                      key={p.name}
                      type="button"
                      onClick={() => {
                        onSelectLocation(p.lat, p.lon, p.zoom, p.name);
                        setDropdownOpen(false);
                      }}
                      className="text-left px-2 py-1.5 rounded-md text-xs text-slate-700 hover:bg-white hover:text-slate-900 border border-transparent hover:border-slate-200 transition-colors truncate"
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Zone 2: Date & Time Sliders */}
      <div className="flex items-center gap-2 lg:gap-4 min-w-0 w-full lg:w-auto justify-between lg:justify-center">
        <div className="flex items-center gap-2 shrink-0">
          <Calendar className="w-4 h-4 text-slate-500 shrink-0 hidden sm:block" />
          <input
            type="date"
            value={dateInputVal}
            onChange={(e) => handleDateInput(e.target.value)}
            aria-label={t.analyzeDateAria}
            className="h-8 px-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:border-sky-500 shrink-0"
          />
          <input
            type="range"
            min={1}
            max={365}
            step={1}
            value={dayOfYear}
            onChange={(e) => onChangeDay(Number(e.target.value))}
            aria-label={t.dayOfYearAria}
            className="solar-range w-20 xl:w-28 hidden lg:block shrink-0"
          />
          <div className="hidden 2xl:flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg shrink-0">
            {quickDates.map((qd) => (
              <button
                key={qd.label}
                type="button"
                onClick={() => onChangeDay(qd.doy)}
                className={`px-2 py-1 text-[11px] font-medium rounded-md whitespace-nowrap transition-colors ${
                  Math.abs(dayOfYear - qd.doy) <= 1
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {qd.label}
              </button>
            ))}
          </div>
        </div>

        <div className="h-5 w-px bg-slate-200 shrink-0 hidden sm:block" />

        <div className="flex items-center gap-2 min-w-0 flex-1 lg:flex-none lg:shrink-0 justify-end">
          <button
            type="button"
            onClick={onTogglePlay}
            title={isPlaying ? t.pauseSunTitle : t.playSunTitle}
            className="h-8 w-8 flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 transition-colors shrink-0"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
          </button>
          <Clock className="w-4 h-4 text-slate-500 shrink-0 hidden md:block" />
          <input
            type="range"
            min={4}
            max={22}
            step={0.25}
            value={hour}
            onChange={(e) => onChangeHour(Number(e.target.value))}
            aria-label={t.hourAria}
            className="solar-range flex-1 min-w-0 lg:flex-none lg:w-28 xl:w-36"
          />
          <span className="text-xs sm:text-sm font-mono font-semibold text-slate-900 w-11 text-right shrink-0 tabular-nums">
            {formatHourToHHMM(hour)}
          </span>
        </div>
      </div>

      {/* Zone 3: Live Solar Ephemeris Readout */}
      <div className="hidden xl:flex items-center gap-2.5 text-xs font-mono text-slate-600 whitespace-nowrap shrink-0 tabular-nums">
        <span>
          {t.sunAltShort}{' '}
          <strong className={solarPosition.altitudeDeg > 0 ? 'text-amber-600' : 'text-slate-400'}>
            {solarPosition.altitudeDeg.toFixed(1)}°
          </strong>
        </span>
        <span className="text-slate-300">/</span>
        <span>
          {t.sunAzShort} <strong className="text-slate-900">{Math.round(solarPosition.azimuthDeg)}°</strong>
        </span>
      </div>
    </header>
  );
}
