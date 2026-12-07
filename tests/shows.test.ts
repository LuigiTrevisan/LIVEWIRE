import { describe, expect, it } from 'vitest';
import { countdown, daysBetween, norm, place, today } from '../src/format';
import { billParts, groupLegacyNights, groupNights, needsAttendanceCheck, phaseOf, sectionShows, statusForDate } from '../src/shows';
import type { ConcertEvent } from '../src/types';

const T = '2026-11-30';
const ev = (id: string, o: Partial<ConcertEvent> = {}): ConcertEvent => ({
  id, artist_id: id, artist_name: id, ticket_status: 'purchased', ...o,
});

describe('today()', () => {
  it('uses the local calendar date, not UTC', () => {
    // 23:30 local on Nov 30 — toISOString() would already say Dec 1 in UTC-3.
    expect(today(new Date(2026, 10, 30, 23, 30))).toBe('2026-11-30');
  });
});

describe('countdown', () => {
  it('speaks in days, then months', () => {
    expect(daysBetween('2026-12-05', T)).toBe(5);
    expect(countdown('2026-12-05', T)).toBe('in 5 days');
    expect(countdown('2026-11-30', T)).toBe('Tonight');
    expect(countdown('2026-12-01', T)).toBe('Tomorrow');
    expect(countdown('2027-03-27', T)).toBe('in 4 months');
    expect(countdown('2026-11-20', T)).toBe('10 days ago');
  });
});

describe('norm', () => {
  it('ignores accents and case', () => {
    expect(norm('Ana Frango Elétrico')).toBe('ana frango eletrico');
  });
});

describe('phaseOf / sectionShows', () => {
  it('classifies by date and status', () => {
    expect(phaseOf(ev('a', { event_date: '2026-12-05' }), T)).toBe('upcoming');
    expect(phaseOf(ev('a', { event_date: '2026-11-30' }), T)).toBe('upcoming');
    expect(phaseOf(ev('a', { event_date: '2026-11-01' }), T)).toBe('past');
    expect(phaseOf(ev('a'), T)).toBe('tbd');
    expect(phaseOf(ev('a', { ticket_status: 'attended' }), T)).toBe('past');
  });

  it('sorts upcoming nearest-first (Dec 2026 before Oct 2027) and history newest-first', () => {
    const s = sectionShows([
      ev('far', { event_date: '2027-10-29' }),
      ev('near', { event_date: '2026-12-05' }),
      ev('mid', { event_date: '2027-03-27' }),
      ev('old', { event_date: '2024-01-10', ticket_status: 'attended' }),
      ev('newer', { event_date: '2025-06-01', ticket_status: 'attended' }),
      ev('undated-seen', { ticket_status: 'attended' }),
    ], e => e.id, T);
    expect(s.upcoming.map(e => e.id)).toEqual(['near', 'mid', 'far']);
    expect(s.past.map(e => e.id)).toEqual(['newer', 'old', 'undated-seen']);
  });

  it('flags past tickets that were never marked attended', () => {
    expect(needsAttendanceCheck(ev('a', { event_date: '2026-11-01' }), T)).toBe(true);
    expect(needsAttendanceCheck(ev('a', { event_date: '2026-12-01' }), T)).toBe(false);
    expect(needsAttendanceCheck(ev('a', { event_date: '2026-11-01', ticket_status: 'attended' }), T)).toBe(false);
  });
});

describe('groupLegacyNights', () => {
  const tour = { event_name: 'Faith No More South America Tour', venue: 'Nubank Parque', event_date: '2027-10-29' };
  it('merges bands sharing date + tour + venue into one night', () => {
    const nights = groupLegacyNights([
      ev('aic', tour), ev('fnm', tour), ev('mastodon', tour),
      ev('acid-king', { event_date: '2027-03-27', venue: 'Burning House' }),
    ]);
    expect(nights).toHaveLength(2);
    expect(nights[0].events.map(e => e.id)).toEqual(['aic', 'fnm', 'mastodon']);
  });
  it('leads with the band the tour is named after', () => {
    const nights = groupLegacyNights([ev('alice-in-chains', tour), ev('faith-no-more', tour), ev('mastodon', tour)], e => e.id.replace(/-/g, ' '));
    expect(nights[0].events.map(e => e.id)).toEqual(['faith-no-more', 'alice-in-chains', 'mastodon']);
  });
  it('never merges undated shows', () => {
    expect(groupLegacyNights([ev('a', { event_name: 'X' }), ev('b', { event_name: 'X' })])).toHaveLength(2);
  });
  it('keeps different venues on the same date apart', () => {
    expect(groupLegacyNights([ev('a', { ...tour }), ev('b', { ...tour, venue: 'Other' })])).toHaveLength(2);
  });
  it('groups records when one has incomplete event or venue details', () => {
    expect(groupLegacyNights([
      ev('a', { event_date: '2027-10-29', venue: 'Nubank Parque', event_name: 'Faith No More South America Tour' }),
      ev('b', { event_date: '2027-10-29', venue: 'Nubank Parque', event_name: null }),
    ])).toHaveLength(1);
    expect(groupLegacyNights([
      ev('a', { event_date: '2027-10-29', venue: 'Nubank Parque', event_name: 'Faith No More South America Tour' }),
      ev('b', { event_date: '2027-10-29', venue: null, event_name: 'Faith No More South America Tour' }),
    ])).toHaveLength(1);
  });
});

describe('statusForDate', () => {
  it('defaults the ticket status from the date, never to a blind "secured"', () => {
    expect(statusForDate('', T)).toBe('none');
    expect(statusForDate('2026-12-05', T)).toBe('purchased');
    expect(statusForDate('2026-11-30', T)).toBe('purchased');
    expect(statusForDate('2025-05-01', T)).toBe('attended');
  });
});

describe('place', () => {
  it('does not repeat the city as the state', () => {
    expect(place({ venue: 'Arena+', city: 'São Paulo', state: 'São Paulo' })).toBe('Arena+ · São Paulo');
    expect(place({ venue: 'Pedreira', city: 'Curitiba', state: 'Paraná' })).toBe('Pedreira · Curitiba · Paraná');
    expect(place({})).toBe('');
  });
});

describe("groupLegacyNights is deterministic", () => {
  const mk = (id: string, o: Partial<ConcertEvent>) => ({
    id, artist_id: id, artist_name: id, event_name: null, event_date: '2026-12-05', venue: null,
    city: null, state: null, country: 'Brazil', ticket_status: 'purchased', lineup: null, ...o,
  }) as ConcertEvent;

  it('gives two bare same-date shows distinct keys', () => {
    const nights = groupLegacyNights([mk('A', {}), mk('B', {})]);
    expect(nights).toHaveLength(2);
    expect(new Set(nights.map(n => n.key)).size).toBe(2);
  });

  it('groups the same shows the same way whatever the input order', () => {
    const a = mk('A', { venue: 'Fresno' });
    const b = mk('B', { event_name: 'Tour' });
    const c = mk('C', { venue: 'Fresno', event_name: 'Tour' });
    const shape = (list: ConcertEvent[]) => groupLegacyNights(list).map(n => n.events.map(e => e.id).sort().join('+')).sort();
    expect(shape([a, b, c])).toEqual(shape([c, a, b]));
    expect(shape([a, b, c])).toEqual(shape([b, c, a]));
  });

  it('keeps keys stable when the order changes', () => {
    const a = mk('A', { venue: 'Fresno', event_name: 'Tour' });
    const b = mk('B', { venue: 'Fresno' });
    expect(groupLegacyNights([a, b])[0].key).toBe(groupLegacyNights([b, a])[0].key);
  });
});

describe('groupNights (night_id)', () => {
  const mk = (id: string, o: Partial<ConcertEvent>) => ({ id, artist_id: id, artist_name: id, ticket_status: 'purchased', ...o }) as ConcertEvent;

  it('groups by night_id, headliners first then A-Z', () => {
    const nights = groupNights([
      mk('zeta', { night_id: 'n1', role: 'opener' }), mk('alpha', { night_id: 'n1', role: 'opener' }),
      mk('head', { night_id: 'n1', role: 'headliner' }), mk('other', { night_id: 'n2', role: 'headliner' }),
    ]);
    expect(nights.map(n => n.events.map(e => e.id))).toEqual([['head', 'alpha', 'zeta'], ['other']]);
    expect(new Set(nights.map(n => n.key)).size).toBe(2);
  });

  it('never merges records that have no night_id', () => {
    expect(groupNights([mk('a', {}), mk('b', {})])).toHaveLength(2);
  });
});

describe('billParts()', () => {
  const nameOf = (e: ConcertEvent) => e.artist_name ?? '';
  const night = (...es: ConcertEvent[]) => es;
  it('prints a lone headliner large and everyone else on the with line', () => {
    const n = night(ev('Simple Plan', { role: 'headliner', lineup: ['Fresno', 'All Time Low'] }), ev('Set It Off', { role: 'opener' }), ev('Fresno', { role: 'opener' }));
    expect(billParts(n, nameOf)).toEqual({ top: ['Simple Plan'], with: ['Set It Off', 'Fresno', 'All Time Low'] });
  });
  it('stacks co-headliners and keeps openers on the with line', () => {
    const n = night(ev('Faith No More', { role: 'cohead' }), ev('Mastodon', { role: 'cohead' }), ev('Alice In Chains', { role: 'cohead' }), ev('Local Band', { role: 'opener' }));
    expect(billParts(n, nameOf)).toEqual({ top: ['Faith No More', 'Mastodon', 'Alice In Chains'], with: ['Local Band'] });
  });
  it('falls back to the first act when no roles are set', () => {
    expect(billParts(night(ev('Acid King'), ev('Hirax')), nameOf)).toEqual({ top: ['Acid King'], with: ['Hirax'] });
  });
  it('handles an empty night', () => {
    expect(billParts([], nameOf)).toEqual({ top: [], with: [] });
  });
});
