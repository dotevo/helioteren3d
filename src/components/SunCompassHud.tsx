import { useMemo } from 'react';
import type { TranslationDict } from '../i18n/translations';
import type { SolarPosition } from '../types/solar';
import { getSolarPosition } from '../utils/solarMath';

interface SunCompassHudProps {
  lat: number;
  lon: number;
  dayOfYear: number;
  solarPosition: SolarPosition;
  t: TranslationDict;
  leftOffsetClass: string;
}

export function SunCompassHud({
  lat,
  lon,
  dayOfYear,
  solarPosition,
  t,
  leftOffsetClass,
}: SunCompassHudProps) {
  const cx = 44;
  const cy = 44;
  const maxR = 34;

  const projectPolar = (altDeg: number, azDeg: number) => {
    const r = Math.max(0, 1 - Math.max(0, altDeg) / 90) * maxR;
    const azRad = (azDeg * Math.PI) / 180;
    return {
      x: cx + Math.sin(azRad) * r,
      y: cy - Math.cos(azRad) * r,
    };
  };

  // Daily sun trajectory arc on polar sky dome
  const sunArcPath = useMemo(() => {
    const pts: string[] = [];
    for (let h = 3.5; h <= 21.5; h += 0.25) {
      const p = getSolarPosition(lat, lon, dayOfYear, h);
      if (p.altitudeDeg > 0) {
        const pt = projectPolar(p.altitudeDeg, p.azimuthDeg);
        pts.push(`${pts.length === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`);
      }
    }
    return pts.join(' ');
  }, [lat, lon, dayOfYear]);

  const isAbove = solarPosition.altitudeDeg > 0.2;
  const sunPt = projectPolar(Math.max(0, solarPosition.altitudeDeg), solarPosition.azimuthDeg);
  const sectorIdx = Math.round(((solarPosition.azimuthDeg % 360) + 360) % 360 / 45) % 8;
  const sectorLabel = t.compassDirectionLabels[sectorIdx];

  return (
    <div
      className={`hidden md:flex flex-col items-center absolute top-4 ${leftOffsetClass} z-10 bg-white border border-slate-200 rounded-xl px-2.5 py-2 shadow-sm pointer-events-none select-none transition-all duration-150`}
    >
      <div className="text-[10px] font-semibold text-slate-600 mb-1">
        {t.compassTitle}
      </div>

      <svg width={88} height={88} viewBox="0 0 88 88" className="overflow-visible">
        {/* Sky dome horizon & altitude rings */}
        <circle cx={cx} cy={cy} r={maxR} fill="#f8fafc" stroke="#cbd5e1" strokeWidth={1} />
        <circle
          cx={cx}
          cy={cy}
          r={maxR * (2 / 3)}
          fill="none"
          stroke="#e2e8f0"
          strokeWidth={0.8}
          strokeDasharray="2 2"
        />
        <circle
          cx={cx}
          cy={cy}
          r={maxR * (1 / 3)}
          fill="none"
          stroke="#e2e8f0"
          strokeWidth={0.8}
          strokeDasharray="2 2"
        />
        <line x1={cx - maxR} y1={cy} x2={cx + maxR} y2={cy} stroke="#e2e8f0" strokeWidth={0.8} />
        <line x1={cx} y1={cy - maxR} x2={cx} y2={cy + maxR} stroke="#e2e8f0" strokeWidth={0.8} />

        {/* Cardinal labels */}
        <text x={cx} y={7} textAnchor="middle" className="fill-rose-600 text-[8px] font-mono font-bold">
          {t.compassDirectionLabels[0]}
        </text>
        <text x={cx} y={85} textAnchor="middle" className="fill-slate-500 text-[8px] font-mono">
          {t.compassDirectionLabels[4]}
        </text>
        <text x={84} y={cy + 3} textAnchor="middle" className="fill-slate-500 text-[8px] font-mono">
          {t.compassDirectionLabels[2]}
        </text>
        <text x={4} y={cy + 3} textAnchor="middle" className="fill-slate-500 text-[8px] font-mono">
          {t.compassDirectionLabels[6]}
        </text>

        {/* Sun path arc */}
        {sunArcPath && (
          <path
            d={sunArcPath}
            fill="none"
            stroke="#f59e0b"
            strokeWidth={1.5}
            strokeDasharray="2.5 2"
            opacity={0.75}
          />
        )}

        {/* Incoming solar beam line to target center */}
        {isAbove && (
          <line
            x1={sunPt.x}
            y1={sunPt.y}
            x2={cx}
            y2={cy}
            stroke="#f59e0b"
            strokeWidth={1.6}
          />
        )}

        {/* Center target dot */}
        <circle cx={cx} cy={cy} r={2.2} fill="#0f172a" />

        {/* Active sun orb */}
        {isAbove ? (
          <g>
            <circle cx={sunPt.x} cy={sunPt.y} r={6} fill="rgba(245, 158, 11, 0.25)" />
            <circle cx={sunPt.x} cy={sunPt.y} r={3.8} fill="#f59e0b" stroke="#ffffff" strokeWidth={1.2} />
          </g>
        ) : (
          <circle cx={sunPt.x} cy={sunPt.y} r={3} fill="#64748b" opacity={0.65} />
        )}
      </svg>

      <div className="mt-1 text-[10px] font-mono tabular-nums text-slate-700 text-center leading-tight">
        {isAbove ? (
          <>
            <span className="font-semibold text-amber-600">{solarPosition.altitudeDeg.toFixed(1)}°</span>
            <span className="text-slate-300 mx-1">·</span>
            <span className="font-semibold text-slate-900">{Math.round(solarPosition.azimuthDeg)}°</span>{' '}
            <span className="text-slate-500">{sectorLabel}</span>
          </>
        ) : (
          <span className="text-slate-400">{t.compassSunBelowHorizon}</span>
        )}
      </div>
    </div>
  );
}
