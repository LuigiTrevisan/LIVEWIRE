import type { Artist, ConcertEvent, Role } from './types';
import { daysBetween, today as localToday } from './format';
import { normName } from './status';

export interface Bar { key: string; label: string; value: number }

export interface Stats {
  /** 'all' or a four-digit year. */
  scope: string;
  /** Distinct nights attended (a festival day or a three-band bill counts once). */
  nights: number;
  /** Distinct bands seen live. Over all time this includes bands marked as seen by hand, like the home page; a single year only counts logged shows. */
  bands: number;
  venues: number;
  cities: number;
  countries: number;
  /** Nights ahead with a ticket (not scoped to the year). */
  upcoming: number;
  first: string | null;
  last: string | null;
  /** Days since the most recent show; only for all-time. */
  daysSinceLast: number | null;
  /** Nights per year (all-time) or per month (a year); key is "2026" or "01"–"12". */
  timeline: { kind: 'year' | 'month'; bars: Bar[] };
  topBands: Bar[];
  topVenues: Bar[];
  topCities: Bar[];
  genres: Bar[];
  /** Nights by weekday, Sunday first. */
  weekdays: number[];
  /** Shows seen in each role. */
  roles: Record<Role, number>;
  ratings: { count: number; average: number | null; histogram: number[]; best: { event: ConcertEvent; rating: number }[] };
  spend: { currency: string; total: number; tickets: number }[];
}

const yearOf = (e: ConcertEvent) => e.event_date?.slice(0, 4) ?? null;
const nightOf = (e: ConcertEvent) => e.night_id ?? e.id;
const clean = (s?: string | null) => (s ?? '').trim();

/** Years that have at least one attended show, newest first. */
export function statYears(events: ConcertEvent[]): string[] {
  const years = new Set<string>();
  for (const e of events) if (e.ticket_status === 'attended') { const y = yearOf(e); if (y) years.add(y); }
  return [...years].sort().reverse();
}

/** Counts distinct keys, remembering the first label seen, and returns the biggest. */
function tally(items: { key: string; label: string; id: string }[], limit: number): Bar[] {
  const groups = new Map<string, { label: string; ids: Set<string> }>();
  for (const i of items) {
    if (!i.key) continue;
    const g = groups.get(i.key) ?? { label: i.label, ids: new Set<string>() };
    g.ids.add(i.id);
    groups.set(i.key, g);
  }
  return [...groups.entries()]
    .map(([key, g]) => ({ key, label: g.label, value: g.ids.size }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))
    .slice(0, limit);
}

export function genreTokens(genre?: string | null): string[] {
  return clean(genre).split(/\s*[/,&]\s*/).map(g => g.trim()).filter(g => g && g.toLowerCase() !== 'unclassified');
}

export function computeStats(events: ConcertEvent[], artists: Artist[], scope: string = 'all', now: string = localToday()): Stats {
  const artistById = new Map(artists.map(a => [a.id, a]));
  const inScope = (e: ConcertEvent) => scope === 'all' || yearOf(e) === scope;
  const seen = events.filter(e => e.ticket_status === 'attended' && inScope(e));
  const nameOf = (e: ConcertEvent) => artistById.get(e.artist_id)?.name ?? e.artist_name ?? '';

  const nightIds = new Set(seen.map(nightOf));
  const dated = seen.filter(e => e.event_date);
  const dates = dated.map(e => e.event_date as string).sort();
  const last = dates.length ? dates[dates.length - 1] : null;

  // Timeline: one bar per year (with empty years filled in) or per month.
  let timeline: Stats['timeline'];
  const perPeriod = new Map<string, Set<string>>();
  const add = (k: string, id: string) => { const s = perPeriod.get(k) ?? new Set<string>(); s.add(id); perPeriod.set(k, s); };
  if (scope === 'all') {
    for (const e of dated) add(e.event_date!.slice(0, 4), nightOf(e));
    const ys = [...perPeriod.keys()].map(Number).sort((a, b) => a - b);
    const bars: Bar[] = [];
    if (ys.length) for (let y = ys[0]; y <= ys[ys.length - 1]; y++) bars.push({ key: String(y), label: String(y), value: perPeriod.get(String(y))?.size ?? 0 });
    timeline = { kind: 'year', bars };
  } else {
    for (const e of dated) add(e.event_date!.slice(5, 7), nightOf(e));
    timeline = { kind: 'month', bars: Array.from({ length: 12 }, (_, i) => { const k = String(i + 1).padStart(2, '0'); return { key: k, label: k, value: perPeriod.get(k)?.size ?? 0 }; }) };
  }

  // Bands: how many nights each one was seen.
  const topBands = tally(seen.map(e => ({ key: e.artist_id, label: nameOf(e), id: nightOf(e) })), 6);
  const topVenues = tally(seen.map(e => ({ key: normName(clean(e.venue)), label: clean(e.venue), id: nightOf(e) })), 6);
  const topCities = tally(seen.map(e => ({ key: normName(clean(e.city)), label: clean(e.city), id: nightOf(e) })), 6);
  const seenArtists = new Set(seen.map(e => e.artist_id));
  const genres = tally([...seenArtists].flatMap(id => genreTokens(artistById.get(id)?.genre).map(g => ({ key: normName(g), label: g, id }))), 6);

  const weekdays = Array(7).fill(0) as number[];
  const weekdayNights = new Set<string>();
  for (const e of dated) {
    const id = nightOf(e);
    if (weekdayNights.has(id)) continue;
    weekdayNights.add(id);
    const [y, m, d] = e.event_date!.split('-').map(Number);
    weekdays[new Date(y, m - 1, d).getDay()]++;
  }

  const roles: Record<Role, number> = { headliner: 0, cohead: 0, opener: 0, act: 0 };
  for (const e of seen) if (e.role && e.role in roles) roles[e.role]++;

  const rated = seen.filter(e => typeof e.rating === 'number' && e.rating > 0);
  const histogram = Array(10).fill(0) as number[];
  for (const e of rated) histogram[Math.min(10, Math.max(1, Math.round(e.rating as number))) - 1]++;
  const average = rated.length ? Math.round((rated.reduce((s, e) => s + (e.rating as number), 0) / rated.length) * 10) / 10 : null;
  const best = [...rated]
    .sort((a, b) => (b.rating as number) - (a.rating as number) || (b.event_date ?? '').localeCompare(a.event_date ?? ''))
    .slice(0, 5)
    .map(e => ({ event: e, rating: e.rating as number }));

  // Money: tickets bought or used in scope, grouped by currency.
  const spendBy = new Map<string, { total: number; tickets: number }>();
  for (const e of events) {
    if (!inScope(e) || (e.ticket_status !== 'attended' && e.ticket_status !== 'purchased') || typeof e.ticket_price !== 'number' || e.ticket_price <= 0) continue;
    const c = clean(e.currency).toUpperCase() || 'BRL';
    const s = spendBy.get(c) ?? { total: 0, tickets: 0 };
    s.total += e.ticket_price; s.tickets++;
    spendBy.set(c, s);
  }
  const spend = [...spendBy.entries()].map(([currency, s]) => ({ currency, ...s })).sort((a, b) => b.total - a.total);

  const upcomingNights = new Set(events.filter(e => e.ticket_status === 'purchased' && e.event_date && e.event_date >= now).map(nightOf));

  return {
    scope,
    nights: nightIds.size,
    bands: scope === 'all' ? new Set([...seenArtists, ...artists.filter(a => a.status === 'attended').map(a => a.id)]).size : seenArtists.size,
    venues: new Set(seen.map(e => normName(clean(e.venue))).filter(Boolean)).size,
    cities: new Set(seen.map(e => normName(clean(e.city))).filter(Boolean)).size,
    countries: new Set(seen.map(e => normName(clean(e.country))).filter(Boolean)).size,
    upcoming: upcomingNights.size,
    first: dates[0] ?? null,
    last,
    daysSinceLast: scope === 'all' && last ? -daysBetween(last, now) : null,
    timeline, topBands, topVenues, topCities, genres, weekdays, roles,
    ratings: { count: rated.length, average, histogram, best },
    spend,
  };
}
