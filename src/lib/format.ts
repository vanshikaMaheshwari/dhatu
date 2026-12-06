const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const kg = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });

export const formatInr = (v: number | string | null | undefined) =>
  v === null || v === undefined ? '–' : `₹${inr.format(Number(v))}`;

export const formatKg = (v: number | string | null | undefined) => (v === null || v === undefined ? '–' : kg.format(Number(v)));

export const shortHash = (h: string | null | undefined) => (h ? h.slice(0, 8) : '–');

export function timeAgo(iso: string, lang: string): string {
  const rtf = new Intl.RelativeTimeFormat(lang === 'hi' ? 'hi-IN' : 'en-IN', { numeric: 'auto' });
  const secs = (new Date(iso).getTime() - Date.now()) / 1000;
  const abs = Math.abs(secs);
  if (abs < 3600) return rtf.format(Math.round(secs / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(secs / 3600), 'hour');
  return rtf.format(Math.round(secs / 86400), 'day');
}
