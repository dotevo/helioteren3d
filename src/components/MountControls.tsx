import { RotateCcw } from 'lucide-react';
import type { WeatherTexts } from '../i18n/weatherI18n';
import {
  HEAT_RISE_MAX_C,
  HEAT_RISE_MIN_C,
  MOUNT_PRESETS,
  U1_MAX,
  getMountPreset,
  resolveMounting,
  type MountPresetId,
  type MountSettings,
} from '../utils/mounting';
import { LineChart, type LineSeries } from './MiniCharts';

interface MountControlsProps {
  tx: WeatherTexts;
  mount: MountSettings;
  onChange: (patch: Partial<MountSettings>) => void;
  onAdjustStart?: () => void;
  onAdjustEnd?: () => void;
  showChart?: boolean;
}

const PRESET_COLORS: Record<MountPresetId, string> = {
  open: '#0891b2',
  flat_roof: '#65a30d',
  roof_vented: '#ca8a04',
  roof_close: '#ea580c',
  integrated: '#dc2626',
};

/** Cell temperature vs irradiance for a given mounting (Faiman model, 25 C air, 1 m/s). */
function cellCurve(u0: number, u1: number): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let g = 0; g <= 1100; g += 100) pts.push([g, 25 + g / (u0 + u1 * 1)]);
  return pts;
}

export function MountControls({ tx, mount, onChange, onAdjustStart, onAdjustEnd, showChart = true }: MountControlsProps) {
  const preset = getMountPreset(mount.mountPreset);
  const res = resolveMounting(mount);
  const custom = mount.mountHeatRiseC !== undefined || mount.mountU1 !== undefined;
  const sliderEvents = {
    onPointerDown: onAdjustStart,
    onPointerUp: onAdjustEnd,
    onBlur: onAdjustEnd,
  };

  const series: LineSeries[] = MOUNT_PRESETS.map((p) => ({
    label: tx.mountPresets[p.id].name,
    color: PRESET_COLORS[p.id],
    points: cellCurve(p.u0, p.u1),
  }));
  series.push({ label: tx.cell, color: '#0f172a', dashed: true, points: cellCurve(res.u0, res.u1) });

  return (
    <div className="space-y-2">
      <label className="block space-y-0.5">
        <span className="text-[11px] text-slate-600">{tx.mountTitle}</span>
        <select
          value={preset.id}
          onChange={(e) =>
            onChange({
              mountPreset: e.target.value as MountPresetId,
              mountHeatRiseC: undefined,
              mountU1: undefined,
            })
          }
          className="w-full h-8 text-[11px] rounded-md border border-slate-300 bg-white px-1.5"
        >
          {MOUNT_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {tx.mountPresets[p.id].name}
            </option>
          ))}
        </select>
        <span className="block text-[10px] text-slate-500 leading-snug">{tx.mountPresets[preset.id].hint}</span>
      </label>

      <label className="block space-y-0.5">
        <div className="flex justify-between text-[11px]">
          <span className="text-slate-600">{tx.mountHeatRise}</span>
          <span className="font-mono font-semibold text-slate-900 tabular-nums">{res.heatRiseC.toFixed(0)} °C</span>
        </div>
        <input
          type="range"
          min={HEAT_RISE_MIN_C}
          max={HEAT_RISE_MAX_C}
          step={1}
          value={Math.min(HEAT_RISE_MAX_C, Math.max(HEAT_RISE_MIN_C, Math.round(res.heatRiseC)))}
          onChange={(e) => onChange({ mountHeatRiseC: Number(e.target.value) })}
          className="w-full accent-cyan-700"
          {...sliderEvents}
        />
      </label>

      <label className="block space-y-0.5">
        <div className="flex justify-between text-[11px]">
          <span className="text-slate-600">{tx.mountWind}</span>
          <span className="font-mono font-semibold text-slate-900 tabular-nums">{res.u1.toFixed(1)}</span>
        </div>
        <input
          type="range"
          min={0}
          max={U1_MAX}
          step={0.1}
          value={res.u1}
          onChange={(e) => onChange({ mountU1: Number(e.target.value) })}
          className="w-full accent-cyan-700"
          {...sliderEvents}
        />
      </label>

      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] text-slate-600 font-mono leading-snug">{tx.mountReadout(res.heatRiseC.toFixed(0))}</p>
        <button
          type="button"
          disabled={!custom}
          onClick={() => onChange({ mountHeatRiseC: undefined, mountU1: undefined })}
          title={tx.mountReset}
          className="h-6 px-1.5 shrink-0 text-[10px] font-semibold rounded border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40 flex items-center gap-1"
        >
          <RotateCcw className="w-3 h-3" />
        </button>
      </div>

      {showChart && (
        <LineChart
          title={tx.chMountCompare}
          xLabel="W/m²"
          yLabel="°C"
          series={series}
          yMin={20}
        />
      )}
    </div>
  );
}
