import { useState } from 'react';

const W = 340;
const H = 180;
const PAD = { l: 40, r: 10, t: 10, b: 34 };

export interface LineSeries {
  label: string;
  color: string;
  dashed?: boolean;
  points: Array<[number, number]>;
}

function niceTicks(min: number, max: number, count: number): number[] {
  if (!(max > min)) return [min];
  const raw = (max - min) / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = (norm < 1.5 ? 1 : norm < 3.5 ? 2 : norm < 7.5 ? 5 : 10) * mag;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-6; v += step) {
    out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  }
  return out;
}

function fmt(v: number): string {
  const a = Math.abs(v);
  if (a >= 100) return v.toFixed(0);
  if (a >= 10) return v.toFixed(1).replace(/\.0$/, '');
  return v.toFixed(2).replace(/\.?0+$/, '');
}

interface ChartFrameProps {
  title: string;
  xLabel?: string;
  yLabel?: string;
  legend?: Array<{ label: string; color: string; dashed?: boolean }>;
  children: React.ReactNode;
}

function ChartFrame({ title, legend, children }: ChartFrameProps) {
  return (
    <figure className="rounded-lg border border-slate-200 bg-white p-2">
      <figcaption className="text-[11px] font-semibold text-slate-800 leading-tight mb-1">
        {title}
      </figcaption>
      {children}
      {legend && legend.length > 1 && (
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1">
          {legend.map((l) => (
            <span key={l.label} className="flex items-center gap-1 text-[10px] text-slate-600">
              <svg width="16" height="6" aria-hidden="true">
                <line
                  x1="0"
                  y1="3"
                  x2="16"
                  y2="3"
                  stroke={l.color}
                  strokeWidth="2"
                  strokeDasharray={l.dashed ? '3 2' : undefined}
                />
              </svg>
              {l.label}
            </span>
          ))}
        </div>
      )}
    </figure>
  );
}

interface LineChartProps {
  title: string;
  xLabel: string;
  yLabel: string;
  series: LineSeries[];
  yMin?: number;
  yMax?: number;
  /** Vertical reference marker (e.g. the current value of a slider). */
  markerX?: number;
}

export function LineChart({ title, xLabel, yLabel, series, yMin, yMax, markerX }: LineChartProps) {
  const [hoverX, setHoverX] = useState<number | null>(null);
  const all = series.flatMap((s) => s.points);
  if (all.length === 0) return null;
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  let y0 = yMin ?? Math.min(...ys);
  let y1 = yMax ?? Math.max(...ys);
  if (yMin === undefined || yMax === undefined) {
    const span = Math.max(1e-9, y1 - y0);
    if (yMin === undefined) y0 -= span * 0.08;
    if (yMax === undefined) y1 += span * 0.08;
  }
  if (!(y1 > y0)) {
    y0 -= 0.5;
    y1 += 0.5;
  }
  const sx = (x: number) => PAD.l + ((x - x0) / Math.max(1e-9, x1 - x0)) * (W - PAD.l - PAD.r);
  const sy = (y: number) => H - PAD.b - ((y - y0) / (y1 - y0)) * (H - PAD.t - PAD.b);
  const xt = niceTicks(x0, x1, 5);
  const yt = niceTicks(y0, y1, 4);

  const nearest = (s: LineSeries, x: number): [number, number] =>
    s.points.reduce((best, p) => (Math.abs(p[0] - x) < Math.abs(best[0] - x) ? p : best), s.points[0]);

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const x = x0 + ((px - PAD.l) / (W - PAD.l - PAD.r)) * (x1 - x0);
    setHoverX(Math.min(x1, Math.max(x0, x)));
  };

  const hoverPts = hoverX === null ? [] : series.map((s) => ({ s, p: nearest(s, hoverX) }));

  return (
    <ChartFrame title={title} legend={series}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-auto touch-none"
        role="img"
        aria-label={title}
        onPointerMove={onMove}
        onPointerLeave={() => setHoverX(null)}
      >
        {yt.map((v) => (
          <g key={`y${v}`}>
            <line x1={PAD.l} x2={W - PAD.r} y1={sy(v)} y2={sy(v)} stroke="#e2e8f0" strokeWidth="1" />
            <text x={PAD.l - 4} y={sy(v) + 3} textAnchor="end" fontSize="9" fill="#64748b">
              {fmt(v)}
            </text>
          </g>
        ))}
        {xt.map((v) => (
          <g key={`x${v}`}>
            <line x1={sx(v)} x2={sx(v)} y1={H - PAD.b} y2={H - PAD.b + 3} stroke="#94a3b8" />
            <text x={sx(v)} y={H - PAD.b + 13} textAnchor="middle" fontSize="9" fill="#64748b">
              {fmt(v)}
            </text>
          </g>
        ))}
        <line x1={PAD.l} x2={W - PAD.r} y1={H - PAD.b} y2={H - PAD.b} stroke="#94a3b8" />
        <line x1={PAD.l} x2={PAD.l} y1={PAD.t} y2={H - PAD.b} stroke="#94a3b8" />
        <text x={(PAD.l + W - PAD.r) / 2} y={H - 4} textAnchor="middle" fontSize="9.5" fill="#475569">
          {xLabel}
        </text>
        <text
          x={10}
          y={(PAD.t + H - PAD.b) / 2}
          textAnchor="middle"
          fontSize="9.5"
          fill="#475569"
          transform={`rotate(-90 10 ${(PAD.t + H - PAD.b) / 2})`}
        >
          {yLabel}
        </text>
        {markerX !== undefined && markerX >= x0 && markerX <= x1 && (
          <line
            x1={sx(markerX)}
            x2={sx(markerX)}
            y1={PAD.t}
            y2={H - PAD.b}
            stroke="#f59e0b"
            strokeWidth="1.5"
            strokeDasharray="4 3"
          />
        )}
        {series.map((s) => (
          <polyline
            key={s.label}
            fill="none"
            stroke={s.color}
            strokeWidth="2"
            strokeDasharray={s.dashed ? '5 3' : undefined}
            strokeLinejoin="round"
            points={s.points.map(([x, y]) => `${sx(x).toFixed(1)},${sy(y).toFixed(1)}`).join(' ')}
          />
        ))}
        {hoverPts.length > 0 && (
          <g>
            <line
              x1={sx(hoverPts[0].p[0])}
              x2={sx(hoverPts[0].p[0])}
              y1={PAD.t}
              y2={H - PAD.b}
              stroke="#94a3b8"
              strokeDasharray="2 2"
            />
            {hoverPts.map(({ s, p }) => (
              <circle key={s.label} cx={sx(p[0])} cy={sy(p[1])} r="3.5" fill={s.color} stroke="#fff" />
            ))}
            <text
              x={Math.min(W - PAD.r, Math.max(PAD.l + 60, sx(hoverPts[0].p[0]) + 4))}
              y={PAD.t + 9}
              textAnchor="end"
              fontSize="9.5"
              fontWeight="600"
              fill="#0f172a"
            >
              {fmt(hoverPts[0].p[0])} → {hoverPts.map(({ p }) => fmt(p[1])).join(' / ')}
            </text>
          </g>
        )}
      </svg>
    </ChartFrame>
  );
}

export interface BarSeries {
  label: string;
  color: string;
  values: number[];
}

interface BarChartProps {
  title: string;
  yLabel: string;
  categories: string[];
  series: BarSeries[];
}

export function BarChart({ title, yLabel, categories, series }: BarChartProps) {
  const max = Math.max(1e-9, ...series.flatMap((s) => s.values));
  const yt = niceTicks(0, max * 1.05, 4);
  const top = yt[yt.length - 1] || max;
  const sy = (y: number) => H - PAD.b - (y / top) * (H - PAD.t - PAD.b);
  const plotW = W - PAD.l - PAD.r;
  const group = plotW / categories.length;
  const bw = (group * 0.78) / series.length;

  return (
    <ChartFrame title={title} legend={series}>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={title}>
        {yt.map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={W - PAD.r} y1={sy(v)} y2={sy(v)} stroke="#e2e8f0" />
            <text x={PAD.l - 4} y={sy(v) + 3} textAnchor="end" fontSize="9" fill="#64748b">
              {fmt(v)}
            </text>
          </g>
        ))}
        <line x1={PAD.l} x2={W - PAD.r} y1={H - PAD.b} y2={H - PAD.b} stroke="#94a3b8" />
        <text
          x={10}
          y={(PAD.t + H - PAD.b) / 2}
          textAnchor="middle"
          fontSize="9.5"
          fill="#475569"
          transform={`rotate(-90 10 ${(PAD.t + H - PAD.b) / 2})`}
        >
          {yLabel}
        </text>
        {categories.map((c, i) => {
          const gx = PAD.l + i * group + group * 0.11;
          return (
            <g key={c + i}>
              {series.map((s, si) => {
                const v = Math.max(0, s.values[i] ?? 0);
                return (
                  <rect
                    key={s.label}
                    x={gx + si * bw}
                    y={sy(v)}
                    width={Math.max(1, bw - 0.8)}
                    height={H - PAD.b - sy(v)}
                    fill={s.color}
                    rx="1"
                  >
                    <title>{`${c}: ${fmt(v)} (${s.label})`}</title>
                  </rect>
                );
              })}
              <text
                x={PAD.l + i * group + group / 2}
                y={H - PAD.b + 12}
                textAnchor="middle"
                fontSize="8.5"
                fill="#64748b"
              >
                {c}
              </text>
            </g>
          );
        })}
      </svg>
    </ChartFrame>
  );
}
