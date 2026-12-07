import type { ConcertEvent, TicketStatus } from './types';
import { norm, today as localToday } from './format';

export type Phase = 'upcoming' | 'tbd' | 'past';

/**
 * Where a show belongs in the timeline.
 *  - attended shows are always history
 *  - undated shows wait in "tbd" until a date is confirmed
 *  - otherwise the date decides
 */
export function phaseOf(e: Pick<ConcertEvent, 'event_date' | 'ticket_status'>, today = localToday()): Phase {
  if (e.ticket_status === 'attended') return 'past';
  if (!e.event_date) return 'tbd';
  return e.event_date >= today ? 'upcoming' : 'past';
}

export function needsAttendanceCheck(e: ConcertEvent, today = localToday()): boolean {
  return e.ticket_status === 'purchased' && Boolean(e.event_date) && e.event_date! < today;
}


export interface Sections {
  upcoming: ConcertEvent[];
  tbd: ConcertEvent[];
  past: ConcertEvent[];
}

export function sectionShows(
  events: ConcertEvent[],
  nameOf: (e: ConcertEvent) => string = e => e.artist_name ?? '',
  today = localToday(),
): Sections {
  const out: Sections = { upcoming: [], tbd: [], past: [] };
  for (const e of events) out[phaseOf(e, today)].push(e);
  const byName = (a: ConcertEvent, b: ConcertEvent) => nameOf(a).localeCompare(nameOf(b));
  out.upcoming.sort((a, b) => a.event_date!.localeCompare(b.event_date!) || byName(a, b));
  out.tbd.sort(byName);
  out.past.sort((a, b) => {
    if (a.event_date && b.event_date) return b.event_date.localeCompare(a.event_date) || byName(a, b);
    if (a.event_date) return -1;
    if (b.event_date) return 1;
    return byName(a, b);
  });
  return out;
}

export interface Night {
  key: string;
  events: ConcertEvent[];
}

/**
 * LEGACY grouping, only used to migrate records that predate night_id.
 * Several bands on the same bill are logged as separate records (each keeps its
 * own ticket status, rating and notes). Show them as ONE night when they share
 * a date plus a tour/event name or venue.
 *
 * The result must not depend on input order: records with the most detail are
 * placed first so sparser ones attach to them, and keys come from record ids.
 */
export function groupLegacyNights(sorted: ConcertEvent[], nameOf: (e: ConcertEvent) => string = e => e.artist_name ?? ''): Night[] {
  const detail = (e: ConcertEvent) => (norm(e.venue ?? '') ? 1 : 0) + (norm(e.event_name ?? '') ? 1 : 0);
  const placed = sorted.map((e, i) => ({ e, i })).sort((a, b) => detail(b.e) - detail(a.e) || a.i - b.i);
  const groups: { members: { e: ConcertEvent; i: number }[] }[] = [];
  for (const item of placed) {
    const e = item.e;
    const eventName = norm(e.event_name ?? '');
    const venue = norm(e.venue ?? '');
    const hit = e.event_date ? groups.find(g => {
      if (g.members[0].e.event_date !== e.event_date) return false;
      // Missing details may be filled by another record, but conflicting known
      // venues or event names must never collapse two different concerts.
      const compatible = g.members.every(({ e: other }) => {
        const otherName = norm(other.event_name ?? '');
        const otherVenue = norm(other.venue ?? '');
        return (!eventName || !otherName || eventName === otherName)
          && (!venue || !otherVenue || venue === otherVenue);
      });
      const sharesAnchor = g.members.some(({ e: other }) =>
        (eventName && eventName === norm(other.event_name ?? ''))
        || (venue && venue === norm(other.venue ?? '')),
      );
      return compatible && sharesAnchor;
    }) : undefined;
    if (hit) hit.members.push(item); else groups.push({ members: [item] });
  }
  const nights: Night[] = groups
    .map(g => ({ first: Math.min(...g.members.map(m => m.i)), members: [...g.members].sort((a, b) => a.i - b.i) }))
    .sort((a, b) => a.first - b.first)
    .map(g => ({ key: `night|${g.members.map(m => m.e.id).sort()[0]}`, events: g.members.map(m => m.e) }));
  for (const n of nights) {
    if (n.events.length < 2) continue;
    const headlines = (e: ConcertEvent) => {
      const name = norm(nameOf(e));
      return name !== '' && norm(e.event_name ?? '').includes(name);
    };
    n.events = [...n.events.filter(headlines), ...n.events.filter(e => !headlines(e))];
  }
  return nights;
}

export function nightTemplate(e: ConcertEvent): Partial<ConcertEvent> {
  return {
    event_name: e.event_name, event_date: e.event_date, venue: e.venue,
    city: e.city, state: e.state, country: e.country,
    ticket_status: e.ticket_status, currency: e.currency,
  };
}


/**
 * What the ticket status should be, going only by the date. The form uses this
 * until the person picks a status themselves, so a future date never silently
 * logs a show as "attended" and a past date never logs a ticket you didn't use.
 */
export function statusForDate(date: string, now = localToday()): TicketStatus {
  if (!date) return 'none';
  return date >= now ? 'purchased' : 'attended';
}

export function billWith(night: ConcertEvent[], nameOf: (e: ConcertEvent) => string): string[] {
  const [lead, ...rest] = night;
  if (!lead) return [];
  const seen = new Set([norm(nameOf(lead))]);
  const out: string[] = [];
  const add = (n: string) => { const k = norm(n); if (n.trim() && !seen.has(k)) { seen.add(k); out.push(n.trim()); } };
  rest.forEach(e => add(nameOf(e)));
  night.forEach(e => (e.lineup ?? []).forEach(add));
  return out;
}

/** Who is printed large on a ticket (headliners and co-headliners) and who goes on the "with" line. */
export function billParts(night: ConcertEvent[], nameOf: (e: ConcertEvent) => string): { top: string[]; with: string[] } {
  if (!night.length) return { top: [], with: [] };
  const named = night.filter(e => e.role === 'headliner' || e.role === 'cohead');
  const topEvents = named.length ? named : [night[0]];
  const seen = new Set<string>();
  const top: string[] = [];
  for (const e of topEvents) { const n = nameOf(e).trim(); if (n && !seen.has(norm(n))) { seen.add(norm(n)); top.push(n); } }
  const rest: string[] = [];
  const add = (n: string) => { const k = norm(n); if (n.trim() && !seen.has(k)) { seen.add(k); rest.push(n.trim()); } };
  night.filter(e => !topEvents.includes(e)).forEach(e => add(nameOf(e)));
  night.forEach(e => (e.lineup ?? []).forEach(add));
  return { top, with: rest };
}

const ROLE_RANK: Record<string, number> = { headliner: 0, cohead: 1, opener: 2, act: 3 };

export function groupNights(sorted: ConcertEvent[], nameOf: (e: ConcertEvent) => string = e => e.artist_name ?? ''): Night[] {
  const byKey = new Map<string, Night>();
  const out: Night[] = [];
  for (const e of sorted) {
    const key = e.night_id ? `night|${e.night_id}` : `solo|${e.id}`;
    const hit = byKey.get(key);
    if (hit) { hit.events.push(e); continue; }
    const n: Night = { key, events: [e] };
    byKey.set(key, n);
    out.push(n);
  }
  for (const n of out) {
    if (n.events.length < 2) continue;
    const rank = (e: ConcertEvent) => (e.role ? ROLE_RANK[e.role] ?? 2 : 2);
    n.events = n.events.map((e, i) => ({ e, i })).sort((a, b) => rank(a.e) - rank(b.e) || nameOf(a.e).localeCompare(nameOf(b.e)) || a.i - b.i).map(x => x.e);
  }
  return out;
}
