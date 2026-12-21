import { normName } from './status';
import type { Album, Artist, ConcertEvent, ShowPalette } from './types';

/*
 * A year as a festival poster: the bands you saw, in tiers of type size, the venues as its stages and the year's CDs
 * in the small print. This part only decides what goes where; YearPoster.tsx draws it.
 */

export interface PosterBand { name: string; nights: number; best: number | null; headlined: boolean }
export interface YearPosterData {
  year: number;
  city: string | null;
  nights: number;
  tiers: [string[], string[], string[]];
  stages: string[];
  shelf: string[];
  palette: ShowPalette | null;
}

const inYear = (date: string | null | undefined, year: number) => !!date && date.startsWith(`${year}-`);

/** The years that have at least one night you went to, newest first. */
export function posterYears(events: ConcertEvent[]): number[] {
  const ys = new Set<number>();
  for (const e of events) if (e.ticket_status === 'attended' && e.event_date && /^\d{4}-/.test(e.event_date)) ys.add(Number(e.event_date.slice(0, 4)));
  return [...ys].sort((a, b) => b - a);
}

export function yearPoster(events: ConcertEvent[], artists: Artist[], albums: Album[], year: number): YearPosterData {
  const byId = new Map(artists.map(a => [a.id, a]));
  const went = events.filter(e => e.ticket_status === 'attended' && inYear(e.event_date, year));
  // A night is the shows that share one (a festival day, or a headliner and its openers).
  const nights = new Map<string, ConcertEvent[]>();
  for (const e of went) {
    const k = e.night_id || e.id;
    nights.set(k, [...(nights.get(k) ?? []), e]);
  }
  const bands = new Map<string, PosterBand>();
  const venues = new Map<string, number>();
  const cities = new Map<string, number>();
  let bestShow: { rating: number; palette: ShowPalette } | null = null;
  for (const night of nights.values()) {
    const names = new Map<string, { name: string; rating: number | null; head: boolean }>();
    for (const e of night) {
      const name = (byId.get(e.artist_id)?.name ?? e.artist_name ?? '').trim();
      if (name) names.set(normName(name), { name, rating: e.rating ?? null, head: e.role === 'headliner' || e.role === 'cohead' });
      for (const other of Array.isArray(e.lineup) ? e.lineup : []) {
        const n = other.trim();
        if (n && !names.has(normName(n))) names.set(normName(n), { name: n, rating: null, head: false });
      }
      if (e.palette && e.rating != null && (!bestShow || e.rating > bestShow.rating)) bestShow = { rating: e.rating, palette: e.palette };
    }
    for (const [k, b] of names) {
      const was = bands.get(k);
      bands.set(k, {
        name: was?.name ?? b.name,
        nights: (was?.nights ?? 0) + 1,
        best: b.rating == null ? was?.best ?? null : Math.max(b.rating, was?.best ?? -1),
        headlined: !!was?.headlined || b.head,
      });
    }
    const first = night[0];
    if (first.venue?.trim()) venues.set(first.venue.trim(), (venues.get(first.venue.trim()) ?? 0) + 1);
    if (first.city?.trim()) cities.set(first.city.trim(), (cities.get(first.city.trim()) ?? 0) + 1);
  }
  // Seen most comes first, then the ones you saw headline, then the best rated, as a festival bills them.
  const score = (b: PosterBand) => b.nights * 100 + (b.headlined ? 40 : 0) + (b.best ?? 0) * 3;
  const ranked = [...bands.values()].sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name));
  const top = ranked.length <= 4 ? Math.min(ranked.length, 2) : ranked.length <= 12 ? 3 : 4;
  const tiers: [string[], string[], string[]] = [
    ranked.slice(0, top).map(b => b.name),
    ranked.slice(top, top + 9).map(b => b.name),
    ranked.slice(top + 9).map(b => b.name),
  ];
  const most = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k);
  const shelf = albums
    .filter(a => a.status === 'owned' && inYear(a.created_at?.slice(0, 10), year))
    .sort((a, b) => a.artist.localeCompare(b.artist) || (a.year ?? 0) - (b.year ?? 0))
    .map(a => `${a.artist}: ${a.title}`);
  return { year, city: most(cities)[0] ?? null, nights: nights.size, tiers, stages: most(venues), shelf, palette: bestShow?.palette ?? null };
}

/* ---------- laying out a tier ---------- */

/** Marks a line that carries on the name from the line above, so no dot is drawn before it. */
export const CARRIED = '\u0001';

/**
 * Packs names into centred lines no wider than `width`, at the largest size from `size` down that fits in
 * `maxLines`. A name too long for one line breaks between words, as festival posters break them; the lines after
 * the first start with CARRIED. `measure(text, size)` gives a text's width at a size.
 */
export function packTier(names: string[], width: number, size: number, maxLines: number, gap: number,
  measure: (text: string, size: number) => number, min = 14): { size: number; lines: string[][] } {
  if (!names.length) return { size, lines: [] };
  for (let s = size; ; s = Math.max(min, Math.floor(s * 0.94))) {
    const lines: string[][] = [];
    let line: string[] = [], used = 0, tooWide = false;
    const sep = gap * s;
    for (const n of names) {
      const w = measure(n, s);
      if (w > width) {
        // Its own lines, broken between words.
        if (line.length) { lines.push(line); line = []; used = 0; }
        let piece = '';
        const pieces: string[] = [];
        for (const word of n.split(' ')) {
          const next = piece ? `${piece} ${word}` : word;
          if (piece && measure(next, s) > width) { pieces.push(piece); piece = word; } else piece = next;
        }
        if (piece) pieces.push(piece);
        // Two lines are balanced, so no word is left on its own.
        if (pieces.length === 2) {
          const words = n.split(' ');
          let best = pieces, worst = Infinity;
          for (let i = 1; i < words.length; i++) {
            const pair = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
            const wide = Math.max(...pair.map(p => measure(p, s)));
            if (wide <= width && wide < worst) { worst = wide; best = pair; }
          }
          pieces.splice(0, 2, ...best);
        }
        if (pieces.some(p => measure(p, s) > width)) tooWide = true;
        pieces.forEach((p, i) => lines.push([i ? CARRIED + p : p]));
        continue;
      }
      if (line.length && used + sep + w > width) { lines.push(line); line = []; used = 0; }
      used += (line.length ? sep : 0) + w;
      line.push(n);
    }
    if (line.length) lines.push(line);
    if ((lines.length <= maxLines && !tooWide) || s <= min) return { size: s, lines };
  }
}
