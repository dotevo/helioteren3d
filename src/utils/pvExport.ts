// CSV and printable (PDF via browser print) reports of the PV analyses.

import type { Locale, SolarPanelArrayAnalysis } from '../types/solar';
import type { OrientationStudy, ShadingBreakdown } from './pvOrientation';
import type { DecisionReport } from './pvStorage';
import type { SunGrid } from './pvSunMask';
import { SLOTS } from './pvSunMask';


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
  return '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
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

function niceMax(v: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(v, 1e-9))));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

/** Grouped bar chart (real bars + ideal dashed marker) as inline SVG. */
function barSvg(real: number[], ideal: number[] | null, labels: string[], unit: string, fmt: (v: number) => string): string {
  const W = 760, H = 230, L = 46, R = 8, T = 10, B = 24;
  const top = niceMax(Math.max(...real, ...(ideal ?? [0]), 1e-9));
  const iw = W - L - R, ih = H - T - B;
  const bw = iw / real.length;
  let g = '';
  for (let i = 0; i <= 4; i++) {
    const y = T + ih - (ih * i) / 4;
    g += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="#e2e8f0"/><text x="${L - 6}" y="${y + 3}" text-anchor="end" font-size="9" fill="#64748b">${fmt((top * i) / 4)}</text>`;
  }
  real.forEach((v, i) => {
    const x = L + i * bw + bw * 0.14;
    const w = bw * 0.72;
    const h = (v / top) * ih;
    g += `<rect x="${x.toFixed(1)}" y="${(T + ih - h).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="#f59e0b"/>`;
    if (ideal) {
      const yi = T + ih - (ideal[i] / top) * ih;
      g += `<line x1="${(x - 2).toFixed(1)}" x2="${(x + w + 2).toFixed(1)}" y1="${yi.toFixed(1)}" y2="${yi.toFixed(1)}" stroke="#b45309" stroke-width="2" stroke-dasharray="4 2"/>`;
    }
    g += `<text x="${(L + i * bw + bw / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="9" fill="#475569">${esc(labels[i])}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(unit)}"><text x="${L}" y="8" font-size="9" fill="#64748b">${esc(unit)}</text>${g}</svg>`;
}

export interface ReportExtras {
  /** JPEG data URL of the current 3D view (null if unavailable). */
  mapImage: string | null;
  /** Terrain horizon per array: 720 bins, 0.5 deg from North clockwise, elevation angle in radians. */
  horizons: Array<{ name: string; lat: number; angles: Float32Array }>;
  orientation?: OrientationStudy | null;
  shading?: ShadingBreakdown[];
  storage?: DecisionReport | null;
  sunGrid?: SunGrid | null;
  /** mean clear-sky day per month [month][hour] — only when real weather drives the numbers */
  idealMeanDay?: number[][] | null;
}

/** Sun altitude/azimuth (azimuth from North, clockwise) over one day for a given declination [deg]. */
function sunPath(latDeg: number, declDeg: number): Array<[number, number]> {
  const lat = (latDeg * Math.PI) / 180;
  const d = (declDeg * Math.PI) / 180;
  const pts: Array<[number, number]> = [];
  for (let h = -12; h <= 12; h += 0.1) {
    const ha = (h * 15 * Math.PI) / 180;
    const sinAlt = Math.sin(lat) * Math.sin(d) + Math.cos(lat) * Math.cos(d) * Math.cos(ha);
    const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
    if (alt < 0) continue;
    const az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(lat) - Math.tan(d) * Math.cos(lat)) + Math.PI;
    pts.push([((az * 180) / Math.PI + 360) % 360, (alt * 180) / Math.PI]);
  }
  return pts;
}

function horizonSvg(h: ReportExtras['horizons'][number], locale: Locale): string {
  const W = 760, H = 220, L = 34, R = 8, T = 10, B = 24;
  const iw = W - L - R, ih = H - T - B;
  const n = h.angles.length;
  const maxDeg = Math.max(30, Math.min(80, Math.ceil((Math.max(...h.angles) * 180) / Math.PI / 10) * 10 + 10), 70);
  const X = (az: number) => L + (az / 360) * iw;
  const Y = (el: number) => T + ih - (Math.min(el, maxDeg) / maxDeg) * ih;
  let g = '';
  for (let el = 0; el <= maxDeg; el += 10) {
    g += `<line x1="${L}" x2="${W - R}" y1="${Y(el)}" y2="${Y(el)}" stroke="#e2e8f0"/><text x="${L - 5}" y="${Y(el) + 3}" text-anchor="end" font-size="9" fill="#64748b">${el}°</text>`;
  }
  const dirs: Array<[number, string]> = locale === 'pl'
    ? [[0, 'N'], [90, 'E'], [180, 'S'], [270, 'W'], [360, 'N']]
    : [[0, 'N'], [90, 'E'], [180, 'S'], [270, 'W'], [360, 'N']];
  for (const [az, lb] of dirs) g += `<text x="${X(az)}" y="${H - 8}" text-anchor="${az === 360 ? 'end' : az === 0 ? 'start' : 'middle'}" font-size="10" fill="#475569">${lb} ${az % 360}°</text>`;
  let area = `M ${X(0)} ${Y(0)}`;
  for (let i = 0; i < n; i++) area += ` L ${X((i / n) * 360).toFixed(1)} ${Y((h.angles[i] * 180) / Math.PI).toFixed(1)}`;
  area += ` L ${X(360)} ${Y(0)} Z`;
  g += `<path d="${area}" fill="#64748b" fill-opacity="0.55" stroke="#334155" stroke-width="1"/>`;
  const paths: Array<[number, string, string]> = [
    [23.44, '#dc2626', locale === 'pl' ? '21 VI' : '21 Jun'],
    [0, '#16a34a', locale === 'pl' ? '21 III / IX' : '21 Mar / Sep'],
    [-23.44, '#2563eb', locale === 'pl' ? '21 XII' : '21 Dec'],
  ];
  paths.forEach(([decl, color, label], i) => {
    const pts = sunPath(h.lat, decl);
    if (pts.length < 2) return;
    // split where azimuth wraps around 0/360
    let d = '';
    pts.forEach(([az, el], k) => {
      const wrap = k > 0 && Math.abs(az - pts[k - 1][0]) > 180;
      d += `${k === 0 || wrap ? 'M' : 'L'} ${X(az).toFixed(1)} ${Y(el).toFixed(1)} `;
    });
    g += `<path d="${d}" fill="none" stroke="${color}" stroke-width="1.8"/><text x="${W - R - 4}" y="${T + 12 + i * 12}" text-anchor="end" font-size="9" fill="${color}">${label}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img">${g}</svg>`;
}


function heatColor(frac: number): string {
  // 0 -> pale, 1 -> deep amber/orange
  const f = Math.max(0, Math.min(1, frac));
  const r = Math.round(254 - f * 20);
  const g = Math.round(243 - f * 140);
  const b = Math.round(199 - f * 170);
  return `rgb(${r},${g},${b})`;
}

function orientationHeatSvg(o: OrientationStudy, locale: Locale, current: { tilt: number; az: number }): string {
  const pl = locale === 'pl';
  const dirs = pl ? ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] : ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const cols = o.azimuths.length + 1; // + E/W split column
  const split = o.tilts.map((_, ti) => (o.kwhPerKwp[ti][o.azimuths.indexOf(90)] + o.kwhPerKwp[ti][o.azimuths.indexOf(270)]) / 2);
  let best = 0, bt = 0, ba = 0;
  o.kwhPerKwp.forEach((row, ti) => row.forEach((v, ai) => { if (v > best) { best = v; bt = ti; ba = ai; } }));
  const W = 760, L = 44, T = 22, cw = (W - L - 8) / cols, ch = 26;
  const H = T + ch * o.tilts.length + 8;
  let g = '';
  const label = (x: number, text: string) => `<text x="${x}" y="14" text-anchor="middle" font-size="10" font-weight="600" fill="#334155">${text}</text>`;
  for (let ai = 0; ai < cols; ai++) {
    const cx = L + ai * cw + cw / 2;
    g += label(cx, ai < o.azimuths.length ? `${dirs[ai]}` : (pl ? 'E+W' : 'E+W'));
  }
  o.tilts.forEach((tilt, ti) => {
    const y = T + ti * ch;
    g += `<text x="${L - 6}" y="${y + ch / 2 + 3}" text-anchor="end" font-size="10" fill="#475569">${tilt}°</text>`;
    for (let ai = 0; ai < cols; ai++) {
      const v = ai < o.azimuths.length ? o.kwhPerKwp[ti][ai] : split[ti];
      const x = L + ai * cw;
      const isBest = ai === ba && ti === bt;
      const isCur = ai < o.azimuths.length && o.azimuths[ai] === Math.round(current.az / 45) * 45 % 360 && o.tilts[ti] === Math.round(current.tilt / 10) * 10;
      g += `<rect x="${x + 1}" y="${y + 1}" width="${cw - 2}" height="${ch - 2}" rx="3" fill="${heatColor(best > 0 ? (v - best * 0.3) / (best * 0.7) : 0)}"${isBest ? ' stroke="#b45309" stroke-width="2"' : isCur ? ' stroke="#2563eb" stroke-width="2" stroke-dasharray="3 2"' : ''}/>`;
      g += `<text x="${x + cw / 2}" y="${y + ch / 2 + 3.5}" text-anchor="middle" font-size="10" fill="#1e293b">${Math.round(v)}</text>`;
    }
  });
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img">${g}</svg>`;
}

function compassBarsSvg(o: OrientationStudy, locale: Locale, tiltDeg: number): string {
  const pl = locale === 'pl';
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const ti = o.tilts.reduce((best, t, i) => (Math.abs(t - tiltDeg) < Math.abs(o.tilts[best] - tiltDeg) ? i : best), 0);
  const rows = o.azimuths.map((_, ai) => {
    let bv = 0, bt = 0;
    o.tilts.forEach((t, k) => { if (o.kwhPerKwp[k][ai] > bv) { bv = o.kwhPerKwp[k][ai]; bt = t; } });
    return { label: dirs[ai], v: o.kwhPerKwp[ti][ai], bestV: bv, bestTilt: bt };
  });
  const iE = o.azimuths.indexOf(90), iW = o.azimuths.indexOf(270);
  const ew = o.tilts.map((_, k) => (o.kwhPerKwp[k][iE] + o.kwhPerKwp[k][iW]) / 2);
  const ewBest = Math.max(...ew);
  rows.push({ label: 'E+W 50/50', v: ew[ti], bestV: ewBest, bestTilt: o.tilts[ew.indexOf(ewBest)] });
  const max = Math.max(...rows.map((r) => r.v), 1);
  const W = 760, L = 80, rh = 22, H = rows.length * rh + 6;
  let g = '';
  rows.forEach((r, i) => {
    const y = 3 + i * rh;
    const w = ((W - L - 290) * r.v) / max;
    g += `<text x="${L - 8}" y="${y + 14}" text-anchor="end" font-size="11" fill="#334155">${r.label}</text><rect x="${L}" y="${y + 2}" width="${w.toFixed(1)}" height="${rh - 6}" rx="3" fill="${r.v === max ? '#d97706' : '#f59e0b'}"/><text x="${L + w + 6}" y="${y + 14}" font-size="10.5" fill="#334155">${Math.round(r.v)} (${Math.round((r.v / max) * 100)}%) · ${pl ? 'optimum' : 'best'}: ${r.bestTilt}° → ${Math.round(r.bestV)}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img">${g}</svg>`;
}

function lossBarsSvg(sh: ShadingBreakdown, locale: Locale): string {
  const pl = locale === 'pl';
  const items: Array<[string, number, string]> = [[pl ? 'Czyste niebo, bez zasłonięcia terenem' : 'Clear sky, no terrain shading', sh.unshadedKwh, '#fbbf24']];
  items.push([pl ? 'Czyste niebo, z terenem (horyzont)' : 'Clear sky, with terrain horizon', sh.terrainKwh, '#f59e0b']);
  if (sh.hasWeather) items.push([pl ? 'Z prawdziwą pogodą (wynik)' : 'With real weather (result)', sh.realKwh, '#d97706']);
  const max = Math.max(...items.map((i) => i[1]), 1);
  const W = 760, L = 230, rh = 26, H = items.length * rh + 6;
  let g = '';
  items.forEach(([label, v, color], i) => {
    const y = 3 + i * rh;
    const w = ((W - L - 150) * v) / max;
    const d = i > 0 ? ` (${v - items[i - 1][1] >= 0 ? '+' : ''}${Math.round(v - items[i - 1][1])})` : '';
    g += `<text x="${L - 8}" y="${y + 15}" text-anchor="end" font-size="11" fill="#334155">${esc(label)}</text><rect x="${L}" y="${y + 3}" width="${w.toFixed(1)}" height="${rh - 7}" rx="3" fill="${color}"/><text x="${L + w + 6}" y="${y + 15}" font-size="10.5" fill="#334155">${Math.round(v)} kWh${d}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img">${g}</svg>`;
}

function dailySvg(daily: number[], locale: Locale): string {
  const W = 760, H = 190, L = 40, R = 8, T = 10, B = 22;
  const iw = W - L - R, ih = H - T - B;
  const top = niceMax(Math.max(...daily, 1e-9));
  const bw = iw / daily.length;
  let g = '';
  for (let i = 0; i <= 4; i++) {
    const y = T + ih - (ih * i) / 4;
    g += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="#e2e8f0"/><text x="${L - 5}" y="${y + 3}" text-anchor="end" font-size="9" fill="#64748b">${Math.round((top * i) / 4)}</text>`;
  }
  daily.forEach((v, i) => {
    const h = (v / top) * ih;
    g += `<rect x="${(L + i * bw).toFixed(2)}" y="${(T + ih - h).toFixed(1)}" width="${Math.max(bw - 0.3, 0.5).toFixed(2)}" height="${h.toFixed(1)}" fill="#f59e0b"/>`;
  });
  const starts = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  const mn = monthNames(locale);
  starts.forEach((d, m) => (g += `<text x="${(L + (d + 15) * bw).toFixed(1)}" y="${H - 7}" text-anchor="middle" font-size="9" fill="#475569">${mn[m]}</text>`));
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img"><text x="${L}" y="8" font-size="9" fill="#64748b">kWh / ${locale === 'pl' ? 'dzień' : 'day'}</text>${g}</svg>`;
}



const PROFILE_LABEL: Record<string, [string, string]> = {
  flat: ['równomierne przez całą dobę', 'flat all day'],
  evening: ['wieczorny szczyt (praca poza domem)', 'evening peak'],
  home: ['ktoś w domu cały dzień', 'someone home all day'],
  office: ['dom pusty w ciągu dnia', 'empty during the day'],
};

/** Month x hour heat map of mean production. */
function hourMonthHeatSvg(heat: number[][], locale: Locale): string {
  const W = 760, L = 40, T = 20, cw = (W - L - 8) / 24, ch = 17, H = T + ch * 12 + 22;
  const max = Math.max(...heat.flat(), 1e-9);
  const mn = monthNames(locale);
  let g = '';
  for (let h = 0; h < 24; h++) g += `<text x="${L + h * cw + cw / 2}" y="13" text-anchor="middle" font-size="9" fill="#475569">${h}</text>`;
  heat.forEach((row, m) => {
    const y = T + m * ch;
    g += `<text x="${L - 6}" y="${y + 12}" text-anchor="end" font-size="10" fill="#475569">${mn[m]}</text>`;
    row.forEach((v, h) => {
      g += `<rect x="${L + h * cw + 0.5}" y="${y + 0.5}" width="${cw - 1}" height="${ch - 1}" rx="2" fill="${v < max * 0.005 ? '#f8fafc' : heatColor(0.12 + 0.88 * (v / max))}"><title>${mn[m]} ${h}:00 — ${v.toFixed(2)} kWh</title></rect>`;
    });
  });
  g += `<text x="${L}" y="${H - 6}" font-size="9" fill="#64748b">${locale === 'pl' ? 'średnia produkcja w danej godzinie [kWh], najciemniejsze = ' : 'mean production in that hour [kWh], darkest = '}${max.toFixed(2)}</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img">${g}</svg>`;
}


/** linear interpolation of an hourly series (hour-start bins) to a 15 min slot centre */
function slotValue(row: number[], slot: number): number {
  const t = (slot + 0.5) / 4 - 0.5; // hour-bin centres sit at h + 0.5
  const i0 = Math.floor(t);
  const f = t - i0;
  const a = row[Math.max(0, Math.min(23, i0))] ?? 0;
  const b = row[Math.max(0, Math.min(23, i0 + 1))] ?? 0;
  return a * (1 - f) + b * f;
}

/** Month x clock-time (15 min) map: production colour + terrain / panel-plane masks + sunrise/sunset curves. */
function sunMaskHeatSvg(meanDay: number[][], g2: SunGrid | null | undefined, locale: Locale): string {
  const pl = locale === 'pl';
  const W = 760, L = 38, R = 78, T = 22, ch = 20, cw = (W - L - R) / SLOTS, H = T + ch * 12 + 46;
  const mn = monthNames(locale);
  const vals = meanDay.map((row) => Array.from({ length: SLOTS }, (_, s) => slotValue(row, s)));
  const max = Math.max(...vals.flat(), 1e-9);
  let g = `<defs>
<pattern id="hzTerrain" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="#475569"/><line x1="0" y1="0" x2="0" y2="5" stroke="#cbd5e1" stroke-width="1.4"/></pattern>
<pattern id="hzBehind" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="#dbeafe"/><circle cx="2" cy="2" r="0.9" fill="#3b82f6"/></pattern></defs>`;
  for (let h = 0; h <= 24; h += 2) {
    g += `<text x="${L + h * 4 * cw}" y="13" text-anchor="middle" font-size="9" fill="#475569">${h}:00</text><line x1="${L + h * 4 * cw}" x2="${L + h * 4 * cw}" y1="${T - 4}" y2="${T}" stroke="#94a3b8"/>`;
  }
  for (let m = 0; m < 12; m++) {
    const y = T + m * ch;
    g += `<text x="${L - 6}" y="${y + 14}" text-anchor="end" font-size="10" fill="#475569">${mn[m]}</text>`;
    for (let s = 0; s < SLOTS; s++) {
      const x = L + s * cw;
      const up = g2 ? g2.up[m][s] : 1;
      const blk = g2 ? g2.blocked[m][s] : 0;
      const bh = g2 ? g2.behind[m][s] : 0;
      const v = vals[m][s];
      let fill = '#f8fafc';
      if (blk >= 0.5) fill = 'url(#hzTerrain)';
      else if (bh >= 0.5) fill = 'url(#hzBehind)';
      else if (v > max * 0.004) fill = heatColor(0.1 + 0.9 * (v / max));
      else if (up >= 0.5) fill = '#fef3c7';
      g += `<rect x="${x.toFixed(2)}" y="${y + 0.5}" width="${(cw + 0.3).toFixed(2)}" height="${ch - 1}" fill="${fill}"/>`;
    }
    if (g2) {
      const yc = y + ch / 2;
      const pt = (a: [number, number] | null, k: 0 | 1) => (a ? L + (a[k] / 24) * (W - L - R) : null);
      const as = g2.astro[m], ef = g2.effective[m];
      for (const k of [0, 1] as const) {
        const xa = pt(as, k), xe = pt(ef, k);
        if (xa !== null) g += `<line x1="${xa}" x2="${xa}" y1="${y + 1}" y2="${y + ch - 1}" stroke="#0f172a" stroke-width="1.4" stroke-dasharray="2 2"/>`;
        if (xe !== null && xa !== null && Math.abs(xe - xa) > cw * 0.9) g += `<line x1="${xe}" x2="${xe}" y1="${y + 1}" y2="${y + ch - 1}" stroke="#dc2626" stroke-width="2"/>`;
      }
      const lost = g2.blockedHours[m];
      const lostB = g2.behindHours[m];
      const txt = lost >= 0.1 ? `−${lost.toFixed(1).replace('.', pl ? ',' : '.')} h ${pl ? 'teren' : 'terrain'}` : lostB >= 0.1 ? `−${lostB.toFixed(1).replace('.', pl ? ',' : '.')} h ${pl ? 'tył' : 'back'}` : '';
      if (txt) g += `<text x="${W - R + 6}" y="${y + 14}" font-size="9.5" fill="${lost >= 0.1 ? '#334155' : '#2563eb'}">${txt}</text>`;
    }
  }
  const ly = T + 12 * ch + 14;
  g += `<rect x="${L}" y="${ly - 8}" width="12" height="10" fill="${heatColor(0.9)}"/><text x="${L + 16}" y="${ly}" font-size="9" fill="#475569">${pl ? 'produkcja (ciemniej = więcej, max ' + max.toFixed(2) + ' kWh/h)' : 'production (darker = more, max ' + max.toFixed(2) + ' kWh/h)'}</text>`;
  if (g2) {
    g += `<rect x="${L + 255}" y="${ly - 8}" width="12" height="10" fill="url(#hzTerrain)"/><text x="${L + 271}" y="${ly}" font-size="9" fill="#475569">${pl ? 'słońce jest, ale zasłania je teren' : 'sun is up but terrain blocks it'}</text>`;
    g += `<rect x="${L + 455}" y="${ly - 8}" width="12" height="10" fill="url(#hzBehind)"/><text x="${L + 471}" y="${ly}" font-size="9" fill="#475569">${pl ? 'słońce za płaszczyzną paneli' : 'sun behind the panel plane'}</text>`;
    g += `<line x1="${L}" x2="${L + 12}" y1="${ly + 14}" y2="${ly + 14}" stroke="#0f172a" stroke-width="1.4" stroke-dasharray="2 2"/><text x="${L + 16}" y="${ly + 17}" font-size="9" fill="#475569">${pl ? 'wschód / zachód słońca (płaski horyzont)' : 'sunrise / sunset (flat horizon)'}</text>`;
    g += `<line x1="${L + 255}" x2="${L + 267}" y1="${ly + 14}" y2="${ly + 14}" stroke="#dc2626" stroke-width="2"/><text x="${L + 271}" y="${ly + 17}" font-size="9" fill="#475569">${pl ? 'pierwsze / ostatnie słońce docierające do paneli' : 'first / last sun reaching the panels'}</text>`;
  }
  return `<svg viewBox="0 0 ${W} ${H + 6}" width="100%" role="img">${g}</svg>`;
}

/** Share of the clear-sky production that is lost to weather, per month and clock time (15 min). */
function cloudLossHeatSvg(real: number[][], ideal: number[][], locale: Locale): string {
  const pl = locale === 'pl';
  const W = 760, L = 38, R = 140, T = 22, ch = 18, cw = (W - L - R) / SLOTS, H = T + ch * 12 + 30;
  const mn = monthNames(locale);
  const maxIdeal = Math.max(...ideal.flat(), 1e-9);
  let g = '';
  for (let h = 0; h <= 24; h += 2) g += `<text x="${L + h * 4 * cw}" y="13" text-anchor="middle" font-size="9" fill="#475569">${h}:00</text>`;
  for (let m = 0; m < 12; m++) {
    const y = T + m * ch;
    g += `<text x="${L - 6}" y="${y + 13}" text-anchor="end" font-size="10" fill="#475569">${mn[m]}</text>`;
    const sumH = (row: number[], from: number, to: number) => row.slice(from, to).reduce((acc, v) => acc + v, 0);
    const lossAm = sumH(ideal[m], 0, 12) > 0 ? 1 - sumH(real[m], 0, 12) / sumH(ideal[m], 0, 12) : 0;
    const lossPm = sumH(ideal[m], 12, 24) > 0 ? 1 - sumH(real[m], 12, 24) / sumH(ideal[m], 12, 24) : 0;
    g += `<text x="${W - R + 6}" y="${y + 13}" font-size="9.5" fill="#334155">${pl ? 'rano' : 'am'} −${Math.round(lossAm * 100)}% · ${pl ? 'po poł.' : 'pm'} −${Math.round(lossPm * 100)}%</text>`;
    for (let s = 0; s < SLOTS; s++) {
      const i = slotValue(ideal[m], s), r = slotValue(real[m], s);
      if (i < maxIdeal * 0.03) { g += `<rect x="${(L + s * cw).toFixed(2)}" y="${y + 0.5}" width="${(cw + 0.3).toFixed(2)}" height="${ch - 1}" fill="#f8fafc"/>`; continue; }
      const loss = Math.max(0, Math.min(1, 1 - r / i));
      const c = Math.round(235 - loss * 150);
      g += `<rect x="${(L + s * cw).toFixed(2)}" y="${y + 0.5}" width="${(cw + 0.3).toFixed(2)}" height="${ch - 1}" fill="rgb(${c},${Math.round(c + (255 - c) * 0.2)},255)"><title>${mn[m]} ${(s / 4).toFixed(2)}h: ${Math.round(loss * 100)}%</title></rect>`;
    }
  }
  const ly = T + 12 * ch + 14;
  g += `<text x="${L}" y="${ly}" font-size="9" fill="#475569">${pl ? 'jasne = pogoda prawie nie odbiera energii, ciemnoniebieskie = chmury zabierają większość idealnej produkcji' : 'light = weather takes little, dark blue = clouds take most of the clear-sky production'}</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img">${g}</svg>`;
}

/** Small multiples: production (bars) and optional load (line) for one 24 h day. */
function dayMiniSvg(prod: number[], load: number[] | null, title: string, top: number, w = 360, h = 150): string {
  const L = 28, R = 4, T = 16, B = 16;
  const iw = w - L - R, ih = h - T - B, bw = iw / 24;
  let g = `<text x="${L}" y="10" font-size="10" font-weight="600" fill="#334155">${esc(title)}</text>`;
  for (let i = 0; i <= 2; i++) {
    const y = T + ih - (ih * i) / 2;
    g += `<line x1="${L}" x2="${w - R}" y1="${y}" y2="${y}" stroke="#e2e8f0"/><text x="${L - 3}" y="${y + 3}" text-anchor="end" font-size="8" fill="#64748b">${((top * i) / 2).toFixed(top < 2 ? 1 : 0)}</text>`;
  }
  prod.forEach((v, hr) => {
    const bh = (v / top) * ih;
    g += `<rect x="${(L + hr * bw + 0.6).toFixed(1)}" y="${(T + ih - bh).toFixed(1)}" width="${(bw - 1.2).toFixed(1)}" height="${bh.toFixed(1)}" fill="#f59e0b"/>`;
  });
  if (load) {
    const pts = load.map((v, hr) => `${(L + hr * bw + bw / 2).toFixed(1)},${(T + ih - Math.min(1, v / top) * ih).toFixed(1)}`).join(' ');
    g += `<polyline points="${pts}" fill="none" stroke="#2563eb" stroke-width="1.8"/>`;
  }
  for (const hr of [0, 6, 12, 18, 23]) g += `<text x="${L + hr * bw + bw / 2}" y="${h - 4}" text-anchor="middle" font-size="8" fill="#475569">${hr}</text>`;
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img">${g}</svg>`;
}

const SIZE_SHADES = ['#fbbf24', '#d97706', '#78350f'];
const SCEN_COLORS = ['#2563eb', '#16a34a', '#7c3aed'];

function monthsText(list: number[], locale: Locale): string {
  if (list.length === 0) return '—';
  const mn = monthNames(locale);
  const set = new Set(list);
  const runs: string[] = [];
  const seen = new Set<number>();
  for (let m = 0; m < 12; m++) {
    if (!set.has(m) || seen.has(m) || set.has((m + 11) % 12) && set.size < 12) continue;
    let k = m, len = 0;
    while (set.has(k % 12) && len < 12) { seen.add(k % 12); k++; len++; }
    runs.push(len === 1 ? mn[m] : `${mn[m]}–${mn[(m + len - 1) % 12]}`);
  }
  if (set.size === 12) return `${mn[0]}–${mn[11]}`;
  return runs.join(', ');
}

/** Monthly production per PV size (grouped bars) with the monthly consumption of every scenario as lines. */
function balanceSvg(prod: number[][], sizes: number[], loads: Array<{ label: string; monthly: number[] }>, locale: Locale): string {
  const W = 760, H = 250, L = 46, R = 8, T = 16, B = 24;
  const iw = W - L - R, ih = H - T - B;
  const top = niceMax(Math.max(...prod.flat(), ...loads.flatMap((l) => l.monthly), 1));
  const bw = iw / 12, n = prod.length, gw = (bw * 0.8) / n;
  const mn = monthNames(locale);
  const Y = (v: number) => T + ih - (v / top) * ih;
  let g = '';
  for (let i = 0; i <= 4; i++) g += `<line x1="${L}" x2="${W - R}" y1="${Y((top * i) / 4)}" y2="${Y((top * i) / 4)}" stroke="#e2e8f0"/><text x="${L - 5}" y="${Y((top * i) / 4) + 3}" text-anchor="end" font-size="9" fill="#64748b">${Math.round((top * i) / 4)}</text>`;
  prod.forEach((row, si) =>
    row.forEach((v, m) => {
      g += `<rect x="${(L + m * bw + bw * 0.1 + si * gw).toFixed(1)}" y="${Y(v).toFixed(1)}" width="${(gw - 0.8).toFixed(1)}" height="${(T + ih - Y(v)).toFixed(1)}" fill="${SIZE_SHADES[si % 3]}"><title>${sizes[si]} kWp ${mn[m]}: ${Math.round(v)} kWh</title></rect>`;
    })
  );
  loads.forEach((ld, i) => {
    const col = SCEN_COLORS[i % 3];
    g += `<polyline points="${ld.monthly.map((v, m) => `${(L + m * bw + bw / 2).toFixed(1)},${Y(v).toFixed(1)}`).join(' ')}" fill="none" stroke="${col}" stroke-width="2.2" stroke-dasharray="${i === 0 ? '0' : i === 1 ? '6 3' : '2 3'}"/>`;
  });
  mn.forEach((name, m) => (g += `<text x="${L + m * bw + bw / 2}" y="${H - 8}" text-anchor="middle" font-size="9" fill="#475569">${name}</text>`));
  g += `<text x="${L}" y="9" font-size="9" fill="#64748b">kWh / ${locale === 'pl' ? 'miesiąc' : 'month'}</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img">${g}</svg>`;
}

/** Self-sufficiency vs battery capacity: one line per PV size; ticks mark the compared batteries. */
function curvesSvg(curves: Array<Array<{ cap: number; self: number }>>, sizes: number[], batteries: number[], mine: number, locale: Locale): string {
  const W = 760, H = 240, L = 44, R = 12, T = 14, B = 34;
  const iw = W - L - R, ih = H - T - B;
  const maxCap = curves[0][curves[0].length - 1].cap;
  const X = (c: number) => L + (c / maxCap) * iw;
  const Y = (v: number) => T + ih - v * ih;
  let g = '';
  for (let i = 0; i <= 5; i++) g += `<line x1="${L}" x2="${W - R}" y1="${Y(i / 5)}" y2="${Y(i / 5)}" stroke="#e2e8f0"/><text x="${L - 5}" y="${Y(i / 5) + 3}" text-anchor="end" font-size="9" fill="#64748b">${i * 20}%</text>`;
  for (let c = 0; c <= maxCap; c += 2) g += `<text x="${X(c)}" y="${H - 16}" text-anchor="middle" font-size="9" fill="#475569">${c}</text>`;
  for (const b of batteries) if (b <= maxCap) g += `<line x1="${X(b)}" x2="${X(b)}" y1="${T}" y2="${T + ih}" stroke="${b === mine ? '#2563eb' : '#cbd5e1'}" stroke-width="${b === mine ? 1.6 : 1}" stroke-dasharray="3 3"/>`;
  curves.forEach((cv, i) => {
    const col = SIZE_SHADES[i % 3];
    g += `<polyline points="${cv.map((p) => `${X(p.cap).toFixed(1)},${Y(p.self).toFixed(1)}`).join(' ')}" fill="none" stroke="${col}" stroke-width="2.4"/>`;
    g += `<text x="${X(maxCap) - 4}" y="${Y(cv[cv.length - 1].self) - 6 + i * 11}" text-anchor="end" font-size="10" font-weight="600" fill="${col}">${sizes[i].toLocaleString(locale === 'pl' ? 'pl-PL' : 'en-US', { maximumFractionDigits: 1 })} kWp</text>`;
  });
  g += `<text x="${W - R}" y="${H - 3}" text-anchor="end" font-size="9" fill="#64748b">${locale === 'pl' ? 'pojemność magazynu [kWh] (przerywane: porównywane warianty)' : 'battery capacity [kWh] (dashed: compared variants)'}</text><text x="${L}" y="9" font-size="9" fill="#64748b">${locale === 'pl' ? 'udział zużycia pokryty z własnej produkcji' : 'share of consumption covered by own production'}</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img">${g}</svg>`;
}

function buildDecisionBlock(st: DecisionReport, locale: Locale, sunGrid?: SunGrid | null, idealMean?: number[][] | null): { top: string; rest: string } {
  const pl = locale === 'pl';
  const L = (a: string, b: string) => (pl ? a : b);
  const num = (v: number, d = 0) => v.toLocaleString(pl ? 'pl-PL' : 'en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
  const pct = (v: number) => `${num(v * 100)}%`;
  const mn = monthNames(locale);
  const mine = st.orients[0];
  const best = st.orients[1] ?? null;
  const myIdx = st.batteries.indexOf(st.opts.myBatteryKwh);
  const profile = PROFILE_LABEL[st.opts.profile]?.[pl ? 0 : 1] ?? st.opts.profile;
  const src = st.source === 'weather' ? L('prawdziwy rok pogodowy', 'a real weather year') : L('idealne, bezchmurne dni (wyniki są optymistyczne)', 'ideal clear days (results are optimistic)');
  const kwpTxt = (v: number) => `${num(v, Number.isInteger(v) ? 0 : 1)} kWp`;
  const sizeLabels = st.sizes.map((x, i) => (i === 0 ? `${kwpTxt(x)} (${L('Twoja', 'yours')})` : kwpTxt(x)));
  const balTxt = (kind: 'surplus' | 'deficit', kwh: number, months: number[]) =>
    kwh < 5
      ? kind === 'surplus' ? L('brak miesięcy z nadmiarem', 'no surplus months') : L('brak miesięcy z niedoborem', 'no shortage months')
      : `${kind === 'surplus' ? L('nadmiar', 'surplus') : L('niedobór', 'shortage')} <b>${num(kwh)}</b> kWh (${monthsText(months, locale)})`;
  const battTxt = (b: number) => (b === 0 ? L('bez magazynu', 'no battery') : `${num(b, 1)} kWh`);

  // ---- your configuration
  const cfg = `<h2>${L('Twoja konfiguracja', 'Your configuration')}</h2>
<table class="kv2 wide"><tr><td>${L('Moc instalacji', 'System size')}</td><td>${kwpTxt(st.baseKwp)}</td><td>${L('Dane', 'Data')}</td><td>${src}</td></tr>
<tr><td>${L('Magazyn (Twój wybór)', 'Battery (your choice)')}</td><td>${battTxt(st.opts.myBatteryKwh)}${st.opts.batteryPowerKw > 0 ? `, ${num(st.opts.batteryPowerKw, 1)} kW` : ''}</td><td>${L('Sprawność magazynu', 'Battery efficiency')}</td><td>${num(st.opts.efficiencyPct)}%</td></tr>
<tr><td>${L('Porównywane magazyny', 'Compared batteries')}</td><td>${st.batteries.map(battTxt).join(' · ')}</td><td>${L('Porównywane moce PV', 'Compared PV sizes')}</td><td>${st.sizes.map(kwpTxt).join(' · ')}</td></tr>
<tr><td>${L('Scenariusze zużycia', 'Consumption scenarios')}</td><td>${st.scenarios.map((s) => `${num(s.dailyKwh, 1)} kWh/${L('dobę', 'day')}`).join(' · ')}</td><td>${L('Kształt doby', 'Daily shape')}</td><td>${profile}</td></tr></table>`;

  // ---- conclusions
  const bullets: string[] = [];
  for (const sc of st.scenarios) {
    const items: string[] = [];
    const c0 = sc.cells[0][0];
    items.push(`${kwpTxt(c0.sizeKwp)} (${L('Twoja', 'yours')}): ${balTxt('surplus', c0.surplusKwh, c0.surplusMonths)}; ${balTxt('deficit', c0.deficitKwh, c0.deficitMonths)}.`);
    st.sizes.slice(1).forEach((sz, j) => {
      const c = sc.cells[0][j + 1];
      items.push(`${kwpTxt(sz)}: ${balTxt('surplus', c.surplusKwh, c.surplusMonths)}; ${balTxt('deficit', c.deficitKwh, c.deficitMonths)}.`);
    });
    if (myIdx >= 0) {
      const none = c0.byBattery[0];
      const withMy = c0.byBattery[myIdx];
      items.push(`${L('Magazyn', 'Battery')} ${battTxt(st.opts.myBatteryKwh)} ${L('przy', 'with')} ${kwpTxt(c0.sizeKwp)}: ${L('pokrycie zużycia', 'self-sufficiency')} ${pct(none.selfSufficiency)} → <b>${pct(withMy.selfSufficiency)}</b>, ${L('pobór z sieci', 'grid import')} ${num(none.gridImportKwh)} → ${num(withMy.gridImportKwh)} kWh/${L('rok', 'yr')}.`);
      const bigger = st.batteries.find((b) => b > st.opts.myBatteryKwh);
      if (bigger !== undefined) {
        const r = c0.byBattery[st.batteries.indexOf(bigger)];
        const d = (r.selfSufficiency - withMy.selfSufficiency) * 100;
        items.push(`${L('Większy magazyn', 'Bigger battery')} ${battTxt(bigger)}: ${d >= 0 ? '+' : ''}${num(d, 1)} ${L('pkt proc. pokrycia', 'pp self-sufficiency')}${d < 2 ? ` (${L('niewiele, krzywa już się spłaszczyła', 'little, the curve has flattened')})` : ''}.`);
      }
      if (st.sizes.length > 1) {
        const big = sc.cells[0][1].byBattery[myIdx];
        const d = (big.selfSufficiency - withMy.selfSufficiency) * 100;
        items.push(`${L('Więcej paneli zamiast większego magazynu', 'More panels instead of a bigger battery')} (${kwpTxt(st.sizes[1])}, ${L('ten sam magazyn', 'same battery')}): ${pct(big.selfSufficiency)} (${d >= 0 ? '+' : ''}${num(d, 1)} ${L('pkt proc.', 'pp')}), ${L('oddane do sieci', 'exported')} ${num(big.exportKwh)} kWh/${L('rok', 'yr')}.`);
      }
    }
    bullets.push(`<b>${num(sc.dailyKwh, 1)} kWh/${L('dobę', 'day')}</b> (${num(sc.dailyKwh * 365)} kWh/${L('rok', 'yr')})<ul class="bl">${items.map((x) => `<li>${x}</li>`).join('')}</ul>`);
  }
  if (best) {
    const gain = mine.annualKwh > 0 ? (best.annualKwh / mine.annualKwh - 1) * 100 : 0;
    bullets.push(
      gain < 0.5
        ? `<b>${L('Kąt', 'Angle')}</b>: ${L('Twoje ustawienie jest praktycznie optymalne', 'your setup is practically optimal')} (${gain >= 0 ? '+' : ''}${num(gain, 1)}%).`
        : `<b>${L('Kąt', 'Angle')}</b>: ${L('najlepsze nachylenie i azymut dają', 'the best tilt and azimuth give')} +${num(gain, 1)}% (${num(best.annualKwh - mine.annualKwh)} kWh/${L('rok', 'yr')}).`
    );
  }
  const concl = `<h2>${L('Co z tego wynika', 'What this means')}</h2><ul class="bl">${bullets.map((b) => `<li>${b}</li>`).join('')}</ul>`;

  // ---- monthly balance (per orientation)
  const loads = st.scenarios.map((s) => ({ label: `${num(s.dailyKwh, 1)} kWh/${L('dobę', 'day')}`, monthly: s.monthlyLoad }));
  const legend = `<p class="m">${st.sizes.map((x, i) => `<i class="sw" style="background:${SIZE_SHADES[i % 3]}"></i>${kwpTxt(x)} `).join(' ')} ${L('(słupki: produkcja)', '(bars: production)')} · ${loads.map((l, i) => `<span style="color:${SCEN_COLORS[i % 3]}"><b>${i === 0 ? '━' : i === 1 ? '╌' : '┈'}</b> ${esc(l.label)}</span>`).join(' ')} ${L('(linie: zużycie miesięczne)', '(lines: monthly consumption)')}</p>`;
  const balCharts = st.orients
    .map((o, oi) => {
      const prod = st.sizes.map((sz) => o.monthlyKwh.map((x) => (x * sz) / Math.max(st.baseKwp, 1e-9)));
      const arrTxt = o.arrays.map((a) => `${esc(a.name)}: ${num(a.tiltDeg)}° / ${num(a.azimuthDeg)}°`).join(' · ');
      return `<h3 class="h3">${oi === 0 ? L('Twoje ustawienie kątów', 'Your angles') : L('Najlepsze nachylenie i azymut', 'Best tilt and azimuth')} <span class="m">(${arrTxt})</span></h3><div class="chart">${balanceSvg(prod, st.sizes, loads, locale)}</div>`;
    })
    .join('');
  const balRows = st.scenarios
    .flatMap((sc) =>
      st.sizes.map((sz, j) => {
        const cell = (oi: number) => {
          const c = sc.cells[oi]?.[j];
          return c
            ? `${balTxt('surplus', c.surplusKwh, c.surplusMonths)}<br>${balTxt('deficit', c.deficitKwh, c.deficitMonths)}`
            : '—';
        };
        return `<tr><td>${j === 0 ? `<b>${num(sc.dailyKwh, 1)} kWh/${L('dobę', 'day')}</b>` : ''}</td><td>${kwpTxt(sz)}${j === 0 ? ` (${L('Twoja', 'yours')})` : ''}</td><td>${num(sc.cells[0][j].annualKwh)}</td><td class="l">${cell(0)}</td>${best ? `<td class="l">${cell(1)}</td>` : ''}</tr>`;
      })
    )
    .join('');
  const balance = `<h2>${L('Nadmiar i niedobór w poszczególnych miesiącach', 'Surplus and shortage by month')}</h2>
<p class="m">${L('Słupek powyżej linii zużycia to miesiąc z nadmiarem energii, poniżej linii to miesiąc z niedoborem. Bilans miesięczny (bez uwzględnienia godzin), więc nadmiar nie oznacza, że da się go zużyć na miejscu: patrz część o magazynie.', 'A bar above the consumption line is a surplus month, below the line a shortage month. This is a monthly energy balance (not hourly), so a surplus is not necessarily usable on site: see the battery part.')}</p>
${legend}${balCharts}
<table class="mt sm"><tr><th>${L('Zużycie', 'Consumption')}</th><th>${L('Moc', 'Size')}</th><th>${L('Produkcja kWh/rok (Twój kąt)', 'Production kWh/yr (your angle)')}</th><th>${L('Twój kąt', 'Your angle')}</th>${best ? `<th>${L('Najlepszy kąt', 'Best angle')}</th>` : ''}</tr>${balRows}</table>`;

  // ---- angle comparison
  const angle = best
    ? `<h2>${L('Kąt nachylenia i azymut: Twój wybór a najlepszy', 'Tilt and azimuth: yours vs best')}</h2>
<table class="mt sm"><tr><th>${L('Instalacja', 'Array')}</th><th>${L('Twoje', 'Yours')}</th><th>${L('Najlepsze', 'Best')}</th><th>kWh/${L('rok', 'yr')} (${L('Twoje', 'yours')})</th><th>kWh/${L('rok', 'yr')} (${L('najlepsze', 'best')})</th><th>${L('Różnica', 'Difference')}</th></tr>
${mine.arrays.map((a, i) => { const b = best.arrays[i]; const d = a.annualKwh > 0 ? (b.annualKwh / a.annualKwh - 1) * 100 : 0; return `<tr><td>${esc(a.name)}</td><td>${num(a.tiltDeg)}° / ${num(a.azimuthDeg)}°</td><td>${num(b.tiltDeg)}° / ${num(b.azimuthDeg)}°</td><td>${num(a.annualKwh)}</td><td>${num(b.annualKwh)}</td><td>${d >= 0 ? '+' : ''}${num(d, 1)}%</td></tr>`; }).join('')}</table>
<div class="chart"><p class="m"><i class="sw" style="background:#f59e0b"></i>${L('Twoje ustawienie', 'Your setup')} · <b style="color:#b45309">╌</b> ${L('najlepsze', 'best')}</p>${barSvg(mine.monthlyKwh, best.monthlyKwh, mn, 'kWh', (v) => num(v))}</div>`
    : '';

  // ---- hourly shapes
  const top = niceMax(Math.max(...st.meanDay.flat(), ...st.scenarios.flatMap((s) => s.load), 0.5));
  const seasons: Array<[number, string]> = [[2, mn[2]], [5, mn[5]], [8, mn[8]], [11, mn[11]]];
  const mid = st.scenarios[Math.min(1, st.scenarios.length - 1)];
  const dayCards = st.scenarios
    .map(
      (s) => `<div class="sc"><div class="sch">${num(s.dailyKwh, 1)} kWh/${L('dobę', 'day')}</div>
<div class="pair">${dayMiniSvg(st.meanDay[11], s.load, `${mn[11]}: ${L('typowy dzień', 'typical day')}`, top, 360, 150)}${dayMiniSvg(st.meanDay[5], s.load, `${mn[5]}: ${L('typowy dzień', 'typical day')}`, top, 360, 150)}</div>
<table class="kv2"><tr><td>${L('Lato: nadwyżka w ciągu doby / niedobór (wieczór, noc)', 'Summer: daytime surplus / evening-night shortage')}</td><td>${num(s.summer.surplus, 1)} / ${num(s.summer.deficit, 1)} kWh</td></tr>
<tr><td>${L('Zima: nadwyżka / niedobór', 'Winter: surplus / shortage')}</td><td>${num(s.winter.surplus, 1)} / ${num(s.winter.deficit, 1)} kWh</td></tr></table></div>`
    )
    .join('');
  const hourly = `<h2>${L('Kiedy w ciągu doby panele produkują', 'When during the day the panels produce')}</h2>
<p class="m">${L('Dla Twojej instalacji', 'For your system')} (${kwpTxt(st.baseKwp)}, ${L('Twój kąt', 'your angle')}).</p>
<div class="chart">${sunMaskHeatSvg(st.heat, sunGrid, locale)}</div>
${sunGrid ? `<p class="m">${L('Maska liczona dla instalacji', 'Mask computed for')} <b>${esc(sunGrid.arrayName)}</b> (${num(sunGrid.tiltDeg)}° / ${num(sunGrid.azimuthDeg)}°). ${L('Hachura „teren” pokazuje, dlaczego produkcja zaczyna się później lub kończy wcześniej niż wschód i zachód słońca (np. zimą, gdy słońce jest nisko, a na jego drodze stoi grzbiet). Kolumna po prawej to średnio tyle godzin dziennie słońce jest nad horyzontem, ale zasłonięte.', 'The “terrain” hatching shows why production starts later or ends earlier than sunrise and sunset (e.g. in winter, when the sun is low and a ridge is in its way). The right column is the average number of hours per day the sun is up but blocked.')}${sunGrid.usedWallClock ? '' : ' ' + L('Godziny w czasie słonecznym strefy (bez czasu letniego).', 'Clock times are zone standard time (no daylight saving).')}</p>` : ''}
${idealMean ? `<h3 class="h3">${L('Co zabierają chmury (w ciągu doby)', 'What clouds take away (through the day)')}</h3><div class="chart">${cloudLossHeatSvg(st.meanDay, idealMean, locale)}</div><p class="m">${L('Pokazuje stałe wzorce, np. słonecznie rano, a po południu pochmurnie: wtedy komórki po południu są ciemniejsze.', 'Shows steady patterns, e.g. sunny mornings and cloudy afternoons: then the afternoon cells are darker.')}</p>` : ''}
<div class="four">${seasons.map(([m, name]) => `<div>${dayMiniSvg(st.meanDay[m], null, name, top, 360, 140)}</div>`).join('')}</div>
<h3 class="h3">${L('Produkcja a zużycie w typowej dobie zimowej i letniej', 'Production vs consumption on a typical winter and summer day')}</h3>
<p class="m"><i class="sw" style="background:#f59e0b"></i>${L('produkcja [kWh/godz.]', 'production [kWh/h]')} · <i class="sw" style="background:#2563eb"></i>${L('zużycie', 'consumption')}</p>
<div class="scs">${dayCards}</div>`;

  // ---- storage tables + curves
  const storage = st.scenarios
    .map((sc) => {
      const head = st.batteries.map((b, k) => `<th${k === myIdx ? ' class="me"' : ''}>${battTxt(b)}${k === myIdx ? `<br><small>${L('Twój', 'yours')}</small>` : ''}</th>`).join('');
      const rows = st.orients
        .flatMap((o, oi) =>
          st.sizes.map((sz, j) => {
            const c = sc.cells[oi][j];
            return `<tr><td class="nw">${kwpTxt(sz)}${j === 0 ? ` (${L('Twoja', 'yours')})` : ''} · ${oi === 0 ? L('Twój kąt', 'your angle') : L('najlepszy kąt', 'best angle')}</td>${c.byBattery.map((r, k) => `<td${k === myIdx ? ' class="me"' : ''}>${pct(r.selfSufficiency)}<br><small>${L('sieć', 'grid')} ${num(r.gridImportKwh)} · ${L('oddane', 'exp.')} ${num(r.exportKwh)}</small></td>`).join('')}</tr>`;
          })
        )
        .join('');
      return `<h3 class="h3">${L('Zużycie', 'Consumption')} ${num(sc.dailyKwh, 1)} kWh/${L('dobę', 'day')}</h3>
<table class="mt sm"><tr><th>${L('Instalacja', 'System')}</th>${head}</tr>${rows}</table>
<div class="chart">${curvesSvg(sc.curves, st.sizes, st.batteries, st.opts.myBatteryKwh, locale)}</div>`;
    })
    .join('');
  const storageBlock = `<h2>${L('Magazyn energii: warianty', 'Energy storage: variants')}</h2>
<p class="m">${L('W komórkach: jaki procent zużycia pokrywa własna energia (duża liczba) oraz pobór z sieci i energia oddana do sieci w kWh/rok. Symulacja godzinowa, dane: ' + src + ', sprawność ' + num(st.opts.efficiencyPct) + '%' + (st.opts.batteryPowerKw > 0 ? ', moc magazynu ' + num(st.opts.batteryPowerKw, 1) + ' kW' : '') + '. Linie na wykresie: im bardziej się spłaszczają, tym mniej daje kolejna kWh magazynu; przerywane pionowe: porównywane magazyny.', 'Cells: share of consumption covered by own energy (large number), then grid import and exported energy in kWh/yr. Hourly simulation, data: ' + src + ', efficiency ' + num(st.opts.efficiencyPct) + '%' + (st.opts.batteryPowerKw > 0 ? ', battery power ' + num(st.opts.batteryPowerKw, 1) + ' kW' : '') + '. Curves: the flatter they get, the less each extra kWh of battery adds; dashed verticals: compared batteries.')}</p>${storage}`;

  void mid;
  return { top: `${cfg}${concl}`, rest: `${balance}${angle}${hourly}${storageBlock}` };
}

export function buildPvReportHtml(list: SolarPanelArrayAnalysis[], locale: Locale, title: string, extras?: ReportExtras): string {
  const pl = locale === 'pl';
  const L = (a: string, b: string) => (pl ? a : b);
  const mn = monthNames(locale);
  const num = (v: number, d = 0) =>
    v.toLocaleString(pl ? 'pl-PL' : 'en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
  const sumArr = (pick: (a: SolarPanelArrayAnalysis) => number[], idx: number, ideal: boolean) =>
    list.reduce((s, a) => s + (pick(ideal ? a.ideal ?? a : a)[idx] ?? 0), 0);
  const real = Array.from({ length: 12 }, (_, m) => sumArr((a) => a.monthlyKwh, m, false));
  const idl = Array.from({ length: 12 }, (_, m) => sumArr((a) => a.monthlyKwh, m, true));
  const hourR = Array.from({ length: 24 }, (_, h) => sumArr((a) => a.annualHourlyKwh, h, false));
  const hourI = Array.from({ length: 24 }, (_, h) => sumArr((a) => a.annualHourlyKwh, h, true));
  const totR = real.reduce((a, b) => a + b, 0);
  const totI = idl.reduce((a, b) => a + b, 0);
  const kwp = list.reduce((s, a) => s + a.array.powerKwp, 0);
  const hasW = list.some((a) => a.dataSource === 'weather');
  const wd = list.find((a) => a.weather)?.weather;
  const first = list[0];
  const hours = Array.from({ length: 24 }, (_, h) => `${h}`);
  const dailyArr = (() => {
    const ws = list.filter((a) => a.weather?.dailyKwh && a.weather.dailyKwh.length >= 365);
    if (!ws.length) return null;
    return Array.from({ length: 365 }, (_, d) => ws.reduce((s, a) => s + (a.weather!.dailyKwh[d] ?? 0), 0));
  })();
  const dSorted = dailyArr ? [...dailyArr].sort((a, b) => a - b) : [0];
  const dMax = dSorted[dSorted.length - 1];
  const dMin = dSorted[0];
  const dMed = dSorted[Math.floor(dSorted.length / 2)];
  const dLow = dailyArr ? dailyArr.filter((v) => v < dMax * 0.2).length : 0;
  const kpi = (label: string, value: string, sub = '') =>
    `<div class="k"><div class="kl">${esc(label)}</div><div class="kv">${value}</div><div class="ks">${sub}</div></div>`;
  const kpis = [
    kpi(L('Roczna produkcja', 'Annual energy'), `${num(totR)} <small>kWh</small>`, hasW ? L('symulacja z prawdziwą pogodą', 'real-weather simulation') : L('idealne niebo', 'ideal sky')),
    hasW ? kpi(L('Wariant idealny', 'Ideal case'), `${num(totI)} <small>kWh</small>`, `${totI > 0 ? num((totR / totI) * 100) : '—'}% ${L('z idealnego', 'of ideal')}`) : '',
    kpi(L('Moc instalacji', 'Installed power'), `${num(kwp, 1)} <small>kWp</small>`, `${list.length} ${L('instalacji', 'array(s)')}`),
    kpi(L('Uzysk jednostkowy', 'Specific yield'), `${kwp > 0 ? num(totR / kwp) : '—'} <small>kWh/kWp</small>`, ''),
  ].join('');
  const cards = list
    .map((a) => {
      const r = a.array;
      const row = (k: string, v: string) => `<tr><td>${esc(k)}</td><td>${v}</td></tr>`;
      const w = a.weather;
      return `<section class="card"><h3><i style="background:${/^#[0-9a-fA-F]{3,8}$/.test(r.color) ? r.color : '#f59e0b'}"></i>${esc(r.name)}</h3>
<div class="two"><table class="kv2">${row(L('Moc', 'Power'), `${num(r.powerKwp, 2)} kWp`)}${row(L('Nachylenie', 'Tilt'), `${num(r.tiltDeg)}°`)}${row(L('Azymut', 'Azimuth'), `${num(r.azimuthDeg)}° <span class="m">(180° = ${L('południe', 'south')})</span>`)}${row(L('Wysokość nad gruntem', 'Height above ground'), `${num(r.heightAboveGroundM, 1)} m`)}${row(L('Model panelu', 'Panel model'), esc(String(r.panelType)))}${row(L('Wysokość terenu', 'Ground elevation'), `${num(a.groundElevation)} m n.p.m.`)}</table>
<table class="kv2">${row(L('Produkcja roczna', 'Annual energy'), `<b>${num(a.annualKwh)} kWh</b>`)}${a.ideal ? row(L('Wariant idealny', 'Ideal case'), `${num(a.ideal.annualKwh)} kWh`) : ''}${row(L('Uzysk jednostkowy', 'Specific yield'), `${num(a.specificYieldKwhPerKwp)} kWh/kWp`)}${a.annualRearKwh > 0 ? row(L('Z tylnej strony (bifacial)', 'Rear side (bifacial)'), `${num(a.annualRearKwh)} kWh`) : ''}${row(L('Wpływ temperatury', 'Temperature effect'), `${a.avgTempFactor >= 1 ? '+' : ''}${num((a.avgTempFactor - 1) * 100, 1)}%`)}${w ? row(L('Śr. temp. ogniwa', 'Mean cell temp.'), `${num(w.avgCellTempC, 1)} °C (max ${num(w.maxCellTempC, 0)} °C)`) : ''}</table></div></section>`;
    })
    .join('');
  const weatherBlock = wd
    ? `<h2>${L('Dane pogodowe', 'Weather data')}</h2><table class="kv2 wide"><tr><td>${L('Rok', 'Year')}</td><td>${wd.year === 0 ? L('rok typowy', 'typical year') : wd.year}</td><td>${L('Napromienienie poziome (GHI)', 'Horizontal irradiation (GHI)')}</td><td>${num(wd.annualGhiKwhM2)} kWh/m²</td></tr><tr><td>${L('Śr. temp. otoczenia', 'Mean ambient temp.')}</td><td>${num(wd.avgAmbientC, 1)} °C</td><td>${L('Napromienienie w płaszczyźnie paneli', 'Plane-of-array irradiation')}</td><td>${num(wd.annualPoaKwhM2)} kWh/m²</td></tr><tr><td>${L('Średnie zachmurzenie', 'Mean cloud cover')}</td><td>${num(wd.avgCloudPct)}%</td><td></td><td></td></tr></table>`
    : '';
  const monRows = mn
    .map((n, m) => `<tr><td>${n}</td><td>${num(real[m], 1)}</td>${hasW ? `<td>${num(idl[m], 1)}</td><td>${idl[m] > 0 ? num((real[m] / idl[m]) * 100) : '—'}%</td>` : ''}</tr>`)
    .join('');
  const legend = hasW
    ? `<span class="lg"><i style="background:#f59e0b"></i>${L('rzeczywiste', 'real')}</span><span class="lg"><i class="d"></i>${L('idealne', 'ideal')}</span>`
    : `<span class="lg"><i style="background:#f59e0b"></i>${L('idealne niebo', 'ideal sky')}</span>`;
  const decision = extras?.storage && extras.storage.opts.enabled ? buildDecisionBlock(extras.storage, locale, extras.sunGrid, extras.idealMeanDay) : { top: '', rest: '' };
  const loc = first ? `${first.array.lat.toFixed(4)}°, ${first.array.lon.toFixed(4)}°` : '';
  return `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
@page{size:A4;margin:14mm}
*{box-sizing:border-box}body{font:12.5px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;color:#0f172a;margin:0;background:#fff}
.page{max-width:800px;margin:0 auto;padding:24px 18px}
.hd{background:linear-gradient(120deg,#f59e0b,#ea580c);color:#fff;border-radius:14px;padding:18px 20px}
.hd h1{margin:0;font-size:22px;letter-spacing:-.01em}.hd .m{color:#ffedd5;font-size:12px;margin-top:2px}
.kp{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:14px 0}
.k{border:1px solid #e2e8f0;border-radius:12px;padding:10px 12px;background:#fffbeb}.kl{font-size:11px;color:#64748b}
.kv{font-size:22px;font-weight:700;font-variant-numeric:tabular-nums}.kv small{font-size:12px;font-weight:500;color:#64748b}.ks{font-size:10.5px;color:#92400e}
h2{font-size:14px;margin:22px 0 8px;padding-bottom:4px;border-bottom:2px solid #fde68a}
.card{border:1px solid #e2e8f0;border-radius:12px;padding:10px 14px;margin:10px 0;break-inside:avoid}
.card h3{margin:0 0 6px;font-size:13px;display:flex;align-items:center;gap:8px}.card h3 i{width:12px;height:12px;border-radius:3px;display:inline-block}
.two{display:grid;grid-template-columns:1fr 1fr;gap:18px}
table{border-collapse:collapse;width:100%}.kv2 td{padding:2.5px 0;border-bottom:1px dotted #e2e8f0}.kv2 td:last-child{text-align:right;font-variant-numeric:tabular-nums}
.wide td:nth-child(odd){color:#475569}.wide td:nth-child(even){text-align:right;font-weight:600;padding-right:14px}
.m{color:#64748b}.lg{font-size:11px;margin-right:14px}.lg i{display:inline-block;width:12px;height:8px;border-radius:2px;margin-right:4px}.lg i.d{background:none;border-top:2px dashed #b45309;height:0;vertical-align:middle}
.mt th,.mt td{padding:3px 8px;text-align:right;border-bottom:1px solid #f1f5f9}.mt th{background:#fffbeb;font-weight:600}.mt th:first-child,.mt td:first-child{text-align:left}
.ft{margin-top:20px;font-size:10.5px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:8px}
.chart{break-inside:avoid}.h3{font-size:12.5px;margin:14px 0 4px;color:#334155}
.four{display:grid;grid-template-columns:1fr 1fr;gap:6px 14px}.scs{display:grid;grid-template-columns:1fr;gap:10px}.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px}.mt.sm th,.mt.sm td{font-size:11px;padding:3px 5px}.mt.sm td:first-child{white-space:nowrap}
.sc{border:1px solid #e2e8f0;border-radius:12px;padding:8px 10px;break-inside:avoid}.bl{margin:4px 0;padding-left:18px}.bl li{margin:2px 0}.mt td.l{text-align:left;font-size:11px}.mt td small{color:#64748b;font-size:9.5px}.mt .me{background:#eff6ff}.nw{white-space:nowrap}.sch{font-weight:700;color:#1d4ed8;margin-bottom:2px}.sw{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:4px;vertical-align:middle}.map{width:100%;border-radius:12px;border:1px solid #e2e8f0;break-inside:avoid}
@media print{.page{padding:0}.hd{-webkit-print-color-adjust:exact;print-color-adjust:exact}.k,.mt th{-webkit-print-color-adjust:exact;print-color-adjust:exact}svg rect{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style></head><body><div class="page">
<div class="hd"><h1>${esc(title)}</h1><div class="m">${new Date().toLocaleString(pl ? 'pl-PL' : 'en-US')}${loc ? ` · ${loc}` : ''}${wd ? ` · ${L('pogoda', 'weather')}: ${wd.year === 0 ? L('rok typowy', 'typical year') : wd.year}` : ''}</div></div>
<div class="kp">${kpis}</div>
${decision.top}
<h2>${L('Produkcja miesięczna', 'Monthly energy')}</h2><div class="chart">${legend}${barSvg(real, hasW ? idl : null, mn, 'kWh', (v) => num(v))}</div>
<h2>${L('Profil dobowy (suma roczna wg godziny)', 'Daily profile (annual energy by hour of day)')}</h2><div class="chart">${legend}${barSvg(hourR, hasW ? hourI : null, hours, 'kWh', (v) => num(v))}</div>
${hasW && dailyArr ? `<h2>${L('Produkcja dzień po dniu w ciągu roku', 'Day-by-day production through the year')}</h2><div class="chart">${dailySvg(dailyArr, locale)}</div><p class="m">${L('Najlepszy dzień', 'Best day')}: ${num(dMax, 1)} kWh · ${L('mediana', 'median')}: ${num(dMed, 1)} kWh · ${L('najsłabszy', 'worst day')}: ${num(dMin, 1)} kWh · ${L('dni poniżej 20% najlepszego', 'days below 20% of the best')}: ${dLow}</p>` : ''}
${extras?.shading && extras.shading.length ? `<h2>${L('Skąd się biorą straty', 'Where the losses come from')}</h2>${extras.shading.map((sh) => `<div class="chart"><b>${esc(sh.name)}</b>${lossBarsSvg(sh, locale)}</div>`).join('')}` : ''}
${extras?.orientation ? `<h2>${L('Którą stronę świata wybrać?', 'Which direction pays off?')}</h2><p class="m">${L('Uzysk roczny [kWh/kWp] dla tego samego miejsca w każdym kierunku i nachyleniu (' + esc(extras.orientation.arrayName) + (extras.orientation.usedWeather ? ', z prawdziwą pogodą' : ', idealne niebo') + '). Ramka pomarańczowa = najlepsze ustawienie, niebieska przerywana = Twoje (w przybliżeniu). Kolumna E+W to połowa mocy na wschód i połowa na zachód.', 'Annual yield [kWh/kWp] for the same spot in every direction and tilt (' + esc(extras.orientation.arrayName) + (extras.orientation.usedWeather ? ', real weather' : ', ideal sky') + '). Orange frame = best, dashed blue = yours (approx.). The E+W column is half the power facing east and half west.')}</p><div class="chart">${orientationHeatSvg(extras.orientation, locale, { tilt: first?.array.tiltDeg ?? 35, az: first?.array.azimuthDeg ?? 180 })}</div><h2 style="font-size:12px;border:0">${L('Uzysk [kWh/kWp] przy Twoim nachyleniu', 'Yield [kWh/kWp] at your tilt')} (${Math.round(first?.array.tiltDeg ?? 35)}°)</h2><div class="chart">${compassBarsSvg(extras.orientation, locale, first?.array.tiltDeg ?? 35)}</div>` : ''}
${decision.rest}
${extras?.mapImage ? `<h2>${L('Widok 3D terenu', '3D terrain view')}</h2><img class="map" alt="" src="${extras.mapImage}"/>` : ''}
${extras && extras.horizons.length ? `<h2>${L('Horyzont i tor słońca', 'Horizon and sun path')}</h2><p class="m">${L('Szara sylwetka to zasłonięcie nieba przez teren. Linie to tor słońca w przesilenia i równonoce: fragment poniżej sylwetki oznacza brak bezpośredniego słońca.', 'The grey silhouette is the terrain skyline. Lines are the sun path at solstices and equinoxes: any part below the silhouette gets no direct sun.')}</p>${extras.horizons.map((hz) => `<div class="chart"><b>${esc(hz.name)}</b>${horizonSvg(hz, locale)}</div>`).join('')}` : ''}
<h2>${L('Instalacje', 'Arrays')}</h2>${cards}
${weatherBlock}
<h2>${L('Tabela miesięczna', 'Monthly table')}</h2>
<table class="mt"><tr><th>${L('Miesiąc', 'Month')}</th><th>${hasW ? L('Rzecz. kWh', 'Real kWh') : 'kWh'}</th>${hasW ? `<th>${L('Ideal. kWh', 'Ideal kWh')}</th><th>%</th>` : ''}</tr>${monRows}<tr><th>${L('Razem', 'Total')}</th><th>${num(totR, 1)}</th>${hasW ? `<th>${num(totI, 1)}</th><th>${totI > 0 ? num((totR / totI) * 100) : '—'}%</th>` : ''}</tr></table>
<div class="ft">${L('Symulacja HelioTeren 3D: teren 3D i horyzont, model panelu, temperatura ogniw' + (hasW ? ', dane godzinowe z Open-Meteo (ERA5/ECMWF)' : '') + '. Wyniki orientacyjne, nie zastępują projektu technicznego.', 'HelioTeren 3D simulation: 3D terrain and horizon, panel model, cell temperature' + (hasW ? ', hourly Open-Meteo data (ERA5/ECMWF)' : '') + '. Indicative results, not a substitute for an engineering design.')}</div>
</div></body></html>`;
}

/** Opens the report window synchronously (inside the click handler) so popup blockers allow it. */
export function openReportWindow(loadingText: string): Window | null {
  const w = window.open('', '_blank');
  if (!w) return null;
  w.document.open();
  w.document.write(`<!doctype html><meta charset="utf-8"><title>…</title><body style="font:14px system-ui;padding:24px;color:#475569">${esc(loadingText)}</body>`);
  w.document.close();
  return w;
}

export function writeReport(w: Window, html: string): void {
  w.document.open();
  w.document.write(html);
  w.document.close();
  setTimeout(() => w.print(), 600);
}

export interface SunSectionData {
  meanDay: number[][];
  sunGrid: SunGrid | null;
  idealMeanDay: number[][] | null;
  horizon: ReportExtras['horizons'][number] | null;
}

/** On-page version of the sun / terrain / cloud charts (same SVGs as in the report). */
export function buildSunSectionHtml(d: SunSectionData, locale: Locale): string {
  const pl = locale === 'pl';
  const L = (a: string, b: string) => (pl ? a : b);
  const cap = (txt: string) => `<p style="font-size:10.5px;line-height:1.4;color:#64748b;margin:4px 0 10px">${txt}</p>`;
  const head = (txt: string) => `<div style="font-size:12px;font-weight:700;color:#334155;margin:10px 0 2px">${esc(txt)}</div>`;
  let out = head(L('Kiedy panele produkują (co 15 min) i co zasłania słońce', 'When panels produce (15 min) and what blocks the sun'));
  out += sunMaskHeatSvg(d.meanDay, d.sunGrid, locale);
  if (d.sunGrid) {
    out += cap(
      `${L('Maska dla', 'Mask for')} <b>${esc(d.sunGrid.arrayName)}</b> (${Math.round(d.sunGrid.tiltDeg)}° / ${Math.round(d.sunGrid.azimuthDeg)}°). ` +
        L('Hachura „teren” = słońce jest nad horyzontem, ale zasłania je teren. Prawa kolumna: godziny dziennie zasłonięte.', 'Hatching “terrain” = sun is up but terrain blocks it. Right column: hours per day blocked.')
    );
  }
  if (d.idealMeanDay) {
    out += head(L('Co zabierają chmury w ciągu doby', 'What clouds take away through the day'));
    out += cloudLossHeatSvg(d.meanDay, d.idealMeanDay, locale);
    out += cap(L('Ciemniejsze komórki = chmury zabierają więcej. Po prawej: strata rano i po południu.', 'Darker cells = clouds take more. Right: morning vs afternoon loss.'));
  }
  if (d.horizon) {
    out += head(`${L('Horyzont i tor słońca', 'Horizon and sun path')}: ${d.horizon.name}`);
    out += horizonSvg(d.horizon, locale);
    out += cap(L('Szara sylwetka to skyline terenu. Linie: tor słońca w przesilenia i równonoce.', 'The grey silhouette is the terrain skyline. Lines: sun path at solstices and equinoxes.'));
  }
  return out;
}
