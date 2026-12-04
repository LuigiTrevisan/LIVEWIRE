import type { ArtistStatus, TicketStatus } from './types';

export const statusLabel: Record<ArtistStatus, string> = {
  want: 'On the list',
  ticketed: 'Ticket secured',
  attended: 'Seen live',
};

export const ticketLabel: Record<TicketStatus, string> = {
  none: 'No ticket yet',
  purchased: 'Ticket secured',
  attended: 'Attended',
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

/** Whole days from `from` to `iso`. Negative when `iso` is in the past. */
export function daysBetween(iso: string, from: string = today()): number {
  const [y1, m1, d1] = parts(from);
  const [y2, m2, d2] = parts(iso);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

export function countdown(iso: string, from: string = today()): string {
  const n = daysBetween(iso, from);
  if (n === 0) return 'Tonight';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  if (n > 0) {
    if (n <= 45) return `in ${n} days`;
    const months = Math.round(n / 30.4);
    return months >= 12 ? `in ${(months / 12).toFixed(months % 12 === 0 ? 0 : 1)} yr` : `in ${months} months`;
  }
  return `${-n} days ago`;
}

export function fmtDate(v?: string | null, fallback = 'Date to confirm'): string {
  if (!v) return fallback;
  return new Date(`${v}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function dateParts(v: string): { day: string; month: string; year: string } {
  const d = new Date(`${v}T12:00:00`);
  return {
    day: pad(d.getDate()),
    month: d.toLocaleDateString('en-US', { month: 'short' }).toUpperCase(),
    year: String(d.getFullYear()),
  };
}

/** Lowercase + strip accents so "eletrico" finds "Elétrico". */
export const norm = (s: string): string =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** "Venue · City · State", without repeating São Paulo twice. */
export function place(e: { venue?: string | null; city?: string | null; state?: string | null }): string {
  const city = e.city?.trim() ?? '';
  const state = e.state?.trim() ?? '';
  return [e.venue?.trim(), city, state && norm(state) !== norm(city) ? state : ''].filter(Boolean).join(' · ');
}
