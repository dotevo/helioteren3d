import { useRef, useState } from 'react';
import { FolderOpen, Save } from 'lucide-react';
import type { Locale } from '../types/solar';
import { weatherTexts } from '../i18n/weatherI18n';

interface Props {
  locale: Locale;
  hasTerrain: boolean;
  /** Returns the project JSON and a short summary, or throws. */
  onSave: (opts: { includeWeather: boolean; includeDem: boolean }) => Promise<{ text: string; weatherFiles: number; hasDem: boolean }>;
  /** Applies a project file; returns a status message. */
  onLoad: (text: string) => Promise<string>;
}

export function ProjectSection({ locale, hasTerrain, onSave, onLoad }: Props) {
  const tx = weatherTexts(locale);
  const fileRef = useRef<HTMLInputElement>(null);
  const [includeWeather, setIncludeWeather] = useState(true);
  const [includeDem, setIncludeDem] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await onSave({ includeWeather, includeDem: includeDem && hasTerrain });
      const blob = new Blob([r.text], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `helioteren-project-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      setMsg({ ok: true, text: tx.prjSaved((blob.size / 1048576).toFixed(1), r.weatherFiles, r.hasDem) });
    } catch (e) {
      setMsg({ ok: false, text: tx.prjError(e instanceof Error ? e.message : String(e)) });
    } finally {
      setBusy(false);
    }
  };

  const load = async (file: File) => {
    setBusy(true);
    setMsg(null);
    try {
      const text = await file.text();
      setMsg({ ok: true, text: await onLoad(text) });
    } catch (e) {
      setMsg({ ok: false, text: tx.prjError(e instanceof Error ? e.message : String(e)) });
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="space-y-1.5" data-testid="project-section">
      <div className="text-xs font-semibold text-slate-800">{tx.prjTitle}</div>
      <p className="text-[10px] text-slate-500 leading-snug">{tx.prjHint}</p>
      <label className="flex items-center gap-1.5 text-[11px] text-slate-700">
        <input type="checkbox" checked={includeWeather} onChange={(e) => setIncludeWeather(e.target.checked)} />
        {tx.prjIncludeWeather}
      </label>
      <label className={`flex items-center gap-1.5 text-[11px] ${hasTerrain ? 'text-slate-700' : 'text-slate-400'}`}>
        <input
          type="checkbox"
          checked={includeDem && hasTerrain}
          disabled={!hasTerrain}
          onChange={(e) => setIncludeDem(e.target.checked)}
        />
        {tx.prjIncludeDem}
      </label>
      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={save}
          className="h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-800 flex items-center justify-center gap-1 disabled:opacity-50"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{busy ? tx.prjWorking : tx.prjSave}</span>
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => fileRef.current?.click()}
          className="h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-800 flex items-center justify-center gap-1 disabled:opacity-50"
        >
          <FolderOpen className="w-3.5 h-3.5" />
          <span>{tx.prjLoad}</span>
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          data-testid="project-file-input"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void load(f);
          }}
        />
      </div>
      {msg && <p className={`text-[10px] leading-snug ${msg.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{msg.text}</p>}
    </div>
  );
}
