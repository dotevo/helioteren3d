// CSV and printable (PDF via browser print) reports of the PV analyses.

import type { Locale, SolarPanelArrayAnalysis } from '../types/solar';

const MONTHS: Record<string, string[]> = {
  pl: ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
};
const monthNames = (l: Locale) => MONTHS[l === 'pl' ? 'pl' : 'en'];

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
const csvCell = (v: string | number) => {
  const s = typeof v === 'number' ? (Number.isFinite(v) ? String(Math.round(v * 1000) / 1000) : '') : v;
  // guard against spreadsheet formula injection from array names
  const safe = /^[=+\-@\t\r]/.test(s) && typeof v === 'string' ? `'${s}` : s;
  return /[",\n;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function buildPvCsv(list: SolarPanelArrayAnalysis[], locale: Locale): string {
  const pl = locale === 'pl';
  const rows: Array<Array<string | number>> = [];
  const mn = monthNames(locale);
  rows.push([pl ? 'HelioTeren 3D – raport PV' : 'HelioTeren 3D – PV report']);
  rows.push([]);
  rows.push([
    pl ? 'Instalacja' : 'Array', 'kWp', pl ? 'Nachylenie [deg]' : 'Tilt [deg]', pl ? 'Azymut [deg]' : 'Azimuth [deg]',
    pl ? 'Dane' : 'Data', pl ? 'Rok pogody' : 'Weather year',
    pl ? 'Rzeczywiste [kWh/rok]' : 'Real [kWh/yr]', pl ? 'Idealne [kWh/rok]' : 'Ideal [kWh/yr]',
    pl ? 'Uzysk jednostkowy [kWh/kWp]' : 'Specific yield [kWh/kWp]',
  ]);
  for (const a of list) {
    rows.push([
      a.array.name, a.array.powerKwp, a.array.tiltDeg, a.array.azimuthDeg,
      a.dataSource === 'weather' ? 'weather' : 'ideal', a.weather?.year ?? '',
      a.annualKwh, a.ideal ? a.ideal.annualKwh : a.dataSource === 'weather' ? '' : a.annualKwh,
      a.specificYieldKwhPerKwp,
    ]);
  }
  rows.push([]);
  rows.push([pl ? 'Miesięcznie [kWh]' : 'Monthly [kWh]']);
  const head: Array<string | number> = [pl ? 'Miesiąc' : 'Month'];
  for (const a of list) {
    head.push(`${a.array.name} ${pl ? 'rzecz.' : 'real'}`, `${a.array.name} ${pl ? 'ideal.' : 'ideal'}`);
  }
  head.push(pl ? 'Suma rzecz.' : 'Total real', pl ? 'Suma ideal.' : 'Total ideal');
  rows.push(head);
  for (let m = 0; m < 12; m++) {
    const r: Array<string | number> = [mn[m]];
    let tr = 0;
    let ti = 0;
    for (const a of list) {
      const real = a.monthlyKwh[m] ?? 0;
      const ideal = (a.ideal ?? a).monthlyKwh[m] ?? 0;
      tr += real;
      ti += ideal;
      r.push(real, ideal);
    }
    r.push(tr, ti);
    rows.push(r);
  }
  rows.push([]);
  rows.push([pl ? 'Rok: suma godzinowa wg godziny doby [kWh]' : 'Year: energy by hour of day [kWh]']);
  rows.push([pl ? 'Godzina' : 'Hour', pl ? 'Rzeczywiste' : 'Real', pl ? 'Idealne' : 'Ideal']);
  for (let h = 0; h < 24; h++) {
    let r = 0;
    let i = 0;
    for (const a of list) {
      r += a.annualHourlyKwh[h] ?? 0;
      i += (a.ideal ?? a).annualHourlyKwh[h] ?? 0;
    }
    rows.push([h, r, i]);
  }
  return '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
}

export function downloadText(name: string, text: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function buildPvReportHtml(list: SolarPanelArrayAnalysis[], locale: Locale, title: string): string {
  const pl = locale === 'pl';
  const mn = monthNames(locale);
  const num = (v: number, d = 0) => v.toLocaleString(pl ? 'pl-PL' : 'en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
  const real = Array.from({ length: 12 }, (_, m) => list.reduce((s, a) => s + (a.monthlyKwh[m] ?? 0), 0));
  const ideal = Array.from({ length: 12 }, (_, m) => list.reduce((s, a) => s + ((a.ideal ?? a).monthlyKwh[m] ?? 0), 0));
  const max = Math.max(1, ...real, ...ideal);
  const totR = real.reduce((a, b) => a + b, 0);
  const totI = ideal.reduce((a, b) => a + b, 0);
  const hasWeather = list.some((a) => a.dataSource === 'weather');
  const bars = real
    .map((r, m) => {
      const hr = (r / max) * 100;
      const hi = (ideal[m] / max) * 100;
      return `<div class="c"><div class="b"><i style="height:${hr}%"></i>${hasWeather ? `<u style="bottom:${hi}%"></u>` : ''}</div><span>${mn[m]}</span></div>`;
    })
    .join('');
  const arrRows = list
    .map(
      (a) => `<tr><td>${esc(a.array.name)}</td><td>${num(a.array.powerKwp, 1)}</td><td>${num(a.array.tiltDeg)}°</td><td>${num(a.array.azimuthDeg)}°</td>
<td>${num(a.annualKwh)}</td><td>${a.ideal ? num(a.ideal.annualKwh) : a.dataSource === 'weather' ? '—' : num(a.annualKwh)}</td><td>${num(a.specificYieldKwhPerKwp)}</td></tr>`
    )
    .join('');
  const monRows = mn
    .map((n, m) => `<tr><td>${n}</td><td>${num(real[m], 1)}</td><td>${num(ideal[m], 1)}</td></tr>`)
    .join('');
  const year = list.find((a) => a.weather)?.weather?.year;
  return `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
body{font:13px/1.45 system-ui,sans-serif;color:#0f172a;margin:24px auto;max-width:820px;padding:0 16px}
h1{font-size:20px;margin:0 0 4px}h2{font-size:14px;margin:22px 0 6px}.m{color:#64748b;font-size:12px}
table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #e2e8f0;padding:4px 8px;text-align:right}th:first-child,td:first-child{text-align:left}
.ch{display:flex;gap:6px;height:150px;align-items:flex-end;border-bottom:1px solid #94a3b8;padding-top:8px}
.c{flex:1;display:flex;flex-direction:column;align-items:center;height:100%;justify-content:flex-end}
.b{position:relative;width:100%;flex:1;display:flex;align-items:flex-end}.b i{display:block;width:100%;background:#f59e0b}
.b u{position:absolute;left:-1px;right:-1px;border-top:2px dashed #b45309}.c span{font-size:10px;color:#475569}
@media print{body{margin:0}}</style></head><body>
<h1>${esc(title)}</h1><div class="m">${new Date().toLocaleString(pl ? 'pl-PL' : 'en-US')}${year ? ` · ${pl ? 'rok pogody' : 'weather year'} ${year}` : ''}</div>
<h2>${pl ? 'Podsumowanie' : 'Summary'}</h2>
<table><tr><th>${pl ? 'Instalacja' : 'Array'}</th><th>kWp</th><th>${pl ? 'Nachyl.' : 'Tilt'}</th><th>${pl ? 'Azymut' : 'Azimuth'}</th><th>${pl ? 'Rzecz. kWh/rok' : 'Real kWh/yr'}</th><th>${pl ? 'Ideal. kWh/rok' : 'Ideal kWh/yr'}</th><th>kWh/kWp</th></tr>${arrRows}</table>
<p><b>${pl ? 'Razem' : 'Total'}:</b> ${num(totR)} kWh/${pl ? 'rok' : 'yr'}${hasWeather ? ` (${pl ? 'idealnie' : 'ideal'} ${num(totI)} kWh, ${totI > 0 ? num((totR / totI) * 100) : '—'}%)` : ''}</p>
<h2>${pl ? 'Miesięcznie' : 'Monthly'}${hasWeather ? ` — ${pl ? 'słupki: rzeczywiste, linia: idealne' : 'bars: real, dashed: ideal'}` : ''}</h2>
<div class="ch">${bars}</div>
<table style="margin-top:10px"><tr><th>${pl ? 'Miesiąc' : 'Month'}</th><th>${pl ? 'Rzecz. kWh' : 'Real kWh'}</th><th>${pl ? 'Ideal. kWh' : 'Ideal kWh'}</th></tr>${monRows}</table>
<p class="m">${pl ? 'Symulacja HelioTeren 3D (teren 3D, horyzont, model panelu). Wyniki orientacyjne.' : 'HelioTeren 3D simulation (3D terrain, horizon, panel model). Indicative results.'}</p>
</body></html>`;
}

export function openPvReport(html: string): boolean {
  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  setTimeout(() => w.print(), 400);
  return true;
}
