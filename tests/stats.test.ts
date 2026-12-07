import { describe, expect, it } from 'vitest';
import type { Artist, ConcertEvent } from '../src/types';
import { computeStats, genreTokens, statYears } from '../src/stats';

const artist = (id: string, name: string, genre = 'Unclassified'): Artist => ({ id, name, genre, status: 'attended', priority: 3 });
const artists = [artist('a', 'Alpha', 'Stoner / Doom Metal'), artist('b', 'Beta', 'Grunge, Alternative'), artist('c', 'Gamma'), artist('d', 'Delta', 'Doom Metal')];
let n = 0;
const ev = (o: Partial<ConcertEvent> & { artist_id: string }): ConcertEvent =>
  ({ id: `e${++n}`, ticket_status: 'attended', ...o }) as ConcertEvent;

const events: ConcertEvent[] = [
  // Night 1 (2024-03-01, a Friday): Alpha headlines, Beta opens
  ev({ artist_id: 'a', night_id: 'n1', role: 'headliner', event_date: '2024-03-01', venue: 'Hall One', city: 'Rio', country: 'Brazil', rating: 9, ticket_price: 100, currency: 'BRL' }),
  ev({ artist_id: 'b', night_id: 'n1', role: 'opener', event_date: '2024-03-01', venue: 'Hall One', city: 'Rio', country: 'Brazil', rating: 7.5 }),
  // Night 2 (2025-07-12): Alpha again at another place
  ev({ artist_id: 'a', night_id: 'n2', role: 'headliner', event_date: '2025-07-12', venue: 'hall one ', city: 'Rio', country: 'Brazil', rating: 10, ticket_price: 50, currency: 'USD' }),
  // Night 3 (2025-09-20): two co-headliners
  ev({ artist_id: 'c', night_id: 'n3', role: 'cohead', event_date: '2025-09-20', venue: 'Arena', city: 'São Paulo', country: 'Brazil' }),
  ev({ artist_id: 'd', night_id: 'n3', role: 'cohead', event_date: '2025-09-20', venue: 'Arena', city: 'São Paulo', country: 'Brazil', rating: 6 }),
  // Not attended: ticketed in the future, and a wishlist row
  ev({ artist_id: 'c', night_id: 'n4', role: 'headliner', ticket_status: 'purchased', event_date: '2027-01-10', venue: 'Future', city: 'Rio', ticket_price: 200, currency: 'BRL' }),
  ev({ artist_id: 'd', ticket_status: 'none' }),
];

describe('statistics', () => {
  it('counts a band marked as seen by hand over all time, like the home page does', () => {
    const withManual = [...artists, artist('m', 'Manual')];       // status attended, no logged show
    expect(computeStats(events, withManual, 'all', '2026-12-05').bands).toBe(5);
    expect(computeStats(events, withManual, '2025', '2026-12-05').bands).toBe(3);   // a single year only knows logged shows
    expect(computeStats(events, [...artists, { ...artist('w', 'Wish'), status: 'want' as const }], 'all', '2026-12-05').bands).toBe(4);
  });

  it('counts nights, bands, venues and cities without double counting', () => {
    const s = computeStats(events, artists, 'all', '2026-12-05');
    expect(s.nights).toBe(3);                 // the two-band bill and the co-bill count once each
    expect(s.bands).toBe(4);
    expect(s.venues).toBe(2);                 // "Hall One" and "hall one " are the same place
    expect(s.cities).toBe(2);
    expect(s.countries).toBe(1);
    expect(s.upcoming).toBe(1);
    expect([s.first, s.last]).toEqual(['2024-03-01', '2025-09-20']);
    expect(s.daysSinceLast).toBe(441);
  });

  it('lists the years that have shows, newest first', () => {
    expect(statYears(events)).toEqual(['2025', '2024']);
  });

  it('builds a yearly timeline with empty years filled in, and a monthly one for a year', () => {
    const all = computeStats(events, artists);
    expect(all.timeline.kind).toBe('year');
    expect(all.timeline.bars.map(b => [b.key, b.value])).toEqual([['2024', 1], ['2025', 2]]);
    const y = computeStats(events, artists, '2025');
    expect(y.timeline.kind).toBe('month');
    expect(y.timeline.bars).toHaveLength(12);
    expect(y.timeline.bars.filter(b => b.value).map(b => b.key)).toEqual(['07', '09']);
    expect(y.nights).toBe(2);
    expect(y.daysSinceLast).toBeNull();
  });

  it('ranks bands and venues by nights', () => {
    const s = computeStats(events, artists);
    expect(s.topBands[0]).toMatchObject({ key: 'a', label: 'Alpha', value: 2 });
    expect(s.topVenues[0]).toMatchObject({ label: 'Hall One', value: 2 });
    expect(s.topCities.map(c => [c.label, c.value])).toEqual([['Rio', 2], ['São Paulo', 1]]);
  });

  it('splits compound genres and skips unclassified', () => {
    expect(genreTokens('Stoner / Doom Metal')).toEqual(['Stoner', 'Doom Metal']);
    expect(genreTokens('Unclassified')).toEqual([]);
    const g = computeStats(events, artists).genres;
    expect(g.find(x => x.label === 'Doom Metal')?.value).toBe(2); // Alpha and Delta
    expect(g.some(x => x.label.toLowerCase() === 'unclassified')).toBe(false);
  });

  it('summarises ratings and picks the best nights', () => {
    const r = computeStats(events, artists).ratings;
    expect(r.count).toBe(4);
    expect(r.average).toBe(8.1);              // (9 + 7.5 + 10 + 6) / 4 = 8.125
    expect(r.histogram.reduce((a, b) => a + b, 0)).toBe(4);
    expect(r.histogram[9]).toBe(1);           // the 10
    expect(r.best[0].rating).toBe(10);
  });

  it('counts the weekday of each night once and the role of each show', () => {
    const s = computeStats(events, artists);
    expect(s.weekdays.reduce((a, b) => a + b, 0)).toBe(3);
    expect(s.weekdays[5]).toBe(1);            // 2024-03-01 was a Friday
    expect(s.roles).toEqual({ headliner: 2, cohead: 2, opener: 1, act: 0 });
  });

  it('adds up ticket spend per currency, including tickets still to use', () => {
    const s = computeStats(events, artists);
    expect(s.spend).toEqual([{ currency: 'BRL', total: 300, tickets: 2 }, { currency: 'USD', total: 50, tickets: 1 }]);
    expect(computeStats(events, artists, '2024').spend).toEqual([{ currency: 'BRL', total: 100, tickets: 1 }]);
  });

  it('is empty and safe with no shows', () => {
    const s = computeStats([], []);
    expect(s).toMatchObject({ nights: 0, bands: 0, first: null, last: null, daysSinceLast: null });
    expect(s.ratings.average).toBeNull();
    expect(s.timeline.bars).toEqual([]);
  });
});
