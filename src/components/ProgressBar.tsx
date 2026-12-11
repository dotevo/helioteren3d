interface ProgressBarProps {
  /** 0..1 */
  value: number;
  label?: string;
  /** Right-aligned detail (e.g. "12/36"). */
  detail?: string;
  tone?: 'sky' | 'amber';
}

export function ProgressBar({ value, label, detail, tone = 'sky' }: ProgressBarProps) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  const fill = tone === 'amber' ? 'bg-amber-500' : 'bg-sky-600';
  return (
    <div
      className="space-y-1"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      aria-label={label}
    >
      {(label || detail) && (
        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600">
          <span className="truncate">{label}</span>
          {detail && <span className="font-mono tabular-nums shrink-0">{detail}</span>}
        </div>
      )}
      <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
        <div
          className={`h-full rounded-full ${fill} transition-[width] duration-150 ease-out`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
