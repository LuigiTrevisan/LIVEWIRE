import type { ArtistStatus, TicketStatus } from './types';
import { normName } from './status';
import { localeTag, t, tn } from './i18n';

// Getters, so the text follows the language even though these objects are built once.
export const statusLabel: Record<ArtistStatus, string> = {
  get want() { return t('On the list'); },
  get ticketed() { return t('Ticket secured'); },
  get attended() { return t('Seen live'); },
};

export const ticketLabel: Record<TicketStatus, string> = {
  get none() { return t('No ticket yet'); },
  get purchased() { return t('Ticket secured'); },
  get attended() { return t('Attended'); },
};

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Today as YYYY-MM-DD in the *local* timezone.
 * (`new Date().toISOString()` is UTC, which flips to "tomorrow" at 21:00 in
 * Brazil and would mark tonight's show as already past.)
 */
export function today(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const parts = (iso: string): [number, number, number] => {
  const [y, m, d] = iso.split('-').map(Number);
  return [y, m, d];
};

export function daysBetween(iso: string, from: string = today()): number {
  const [y1, m1, d1] = parts(from);
  const [y2, m2, d2] = parts(iso);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

export function countdown(iso: string, from: string = today()): string {
  const n = daysBetween(iso, from);
  if (n === 0) return t('Tonight');
  if (n === 1) return t('Tomorrow');
  if (n === -1) return t('Yesterday');
  if (n > 0) {
    if (n <= 45) return tn(n, 'in {n} day', 'in {n} days');
    const months = Math.round(n / 30.4);
    return months >= 12 ? t('in {n} yr', { n: (months / 12).toFixed(months % 12 === 0 ? 0 : 1) }) : tn(months, 'in {n} month', 'in {n} months');
  }
  return tn(-n, '{n} day ago', '{n} days ago');
}

export function fmtDate(v?: string | null, fallback?: string): string {
  if (!v) return fallback ?? t('Date to confirm');
  return new Date(`${v}T12:00:00`).toLocaleDateString(localeTag(), { month: 'short', day: 'numeric', year: 'numeric' });
}

export function weekdayShort(v: string): string {
  return new Date(`${v}T12:00:00`).toLocaleDateString(localeTag(), { weekday: 'short' }).replace('.', '').toUpperCase();
}

export function dateParts(v: string): { day: string; month: string; year: string } {
  const d = new Date(`${v}T12:00:00`);
  return {
    day: pad(d.getDate()),
    month: d.toLocaleDateString(localeTag(), { month: 'short' }).replace('.', '').toUpperCase(),
    year: String(d.getFullYear()),
  };
}

export { normName as norm } from './status';

export function place(e: { venue?: string | null; city?: string | null; state?: string | null }): string {
  const city = e.city?.trim() ?? '';
  const state = e.state?.trim() ?? '';
  return [e.venue?.trim(), city, state && normName(state) !== normName(city) ? state : ''].filter(Boolean).join(' · ');
}
