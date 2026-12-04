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

/** A ticket for a show whose date has passed, still not marked attended. */
export function needsAttendanceCheck(e: ConcertEvent, today = localToday()): boolean {
  return e.ticket_status === 'purchased' && Boolean(e.event_date) && e.event_date! < today;
}


export interface Sections {
  upcoming: ConcertEvent[];
  tbd: ConcertEvent[];
  past: ConcertEvent[];
}

/**
 * Upcoming: nearest first. History: newest first. Undated: A–Z.
 * (Everything used to be sorted newest-first, which put Oct 2027 above Dec 2026.)
 */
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
 * Several bands on the same bill are logged as separate records (each keeps its
 * own ticket status, rating and notes). Show them as ONE night when they share
 * a date plus a tour/event name or venue.
 */
export function groupNights(sorted: ConcertEvent[], nameOf: (e: ConcertEvent) => string = e => e.artist_name ?? ''): Night[] {
  const nights: Night[] = [];
  const index = new Map<string, Night>();
  for (const e of sorted) {
    const date = e.event_date;
    const eventKey = date && e.event_name?.trim() ? `${date}|event|${norm(e.event_name)}` : '';
    const venueKey = date && e.venue?.trim() ? `${date}|venue|${norm(e.venue)}` : '';
    const hit = (eventKey && index.get(eventKey)) || (venueKey && index.get(venueKey));
    if (hit) {
      hit.events.push(e);
      if (eventKey) index.set(eventKey, hit);
      if (venueKey) index.set(venueKey, hit);
      continue;
    }
    const key = eventKey || venueKey || `solo|${e.id}`;
    const night: Night = { key, events: [e] };
    if (eventKey) index.set(eventKey, night);
    if (venueKey) index.set(venueKey, night);
    nights.push(night);
  }
  // Lead with the band the tour is named after ("Faith No More South America Tour"),
  // not whoever sorts first alphabetically. Otherwise keep the existing order.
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

/** Prefill for "add another band to this night". */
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

/**
 * Everyone on the bill besides the lead act, by name: other logged acts of the
 * same night first, then lineup names. Never summarised as "+ N".
 */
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
