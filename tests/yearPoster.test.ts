import { describe, expect, it } from 'vitest';
import { CARRIED, packTier, posterYears, yearPoster } from '../src/yearPoster';
import type { Album, Artist, ConcertEvent } from '../src/types';

const band = (id: string, name: string) => ({ id, name, status: 'seen' } as unknown as Artist);
const show = (id: string, artist: string, date: string, more: Partial<ConcertEvent> = {}) =>
  ({ id, artist_id: artist, event_date: date, ticket_status: 'attended', ...more } as ConcertEvent);

describe('the year poster', () => {
  const artists = [band('s', 'Sleep'), band('y', 'YOB'), band('e', 'Elder'), band('k', 'Kyuss')];
  const events = [
    show('1', 's', '2026-03-02', { venue: 'Carioca Club', city: 'São Paulo', rating: 9, role: 'headliner', night_id: 'n1', lineup: ['Monolord'] }),
    show('2', 'y', '2026-03-02', { venue: 'Carioca Club', city: 'São Paulo', night_id: 'n1' }),
    show('3', 's', '2026-09-10', { venue: 'Audio', city: 'São Paulo', rating: 8 }),
    show('4', 'e', '2026-11-01', { venue: 'Fabrique', city: 'São Paulo', rating: 7 }),
    show('5', 'k', '2025-05-01', { venue: 'Audio', city: 'São Paulo' }),
    show('6', 'k', '2026-12-30', { ticket_status: 'purchased' }),
  ];
  const albums = [
    { id: 'a', artist: 'Sleep', title: 'Dopesmoker', status: 'owned', created_at: '2026-11-28 10:00:00' },
    { id: 'b', artist: 'Om', title: 'Pilgrimage', status: 'owned', created_at: '2025-01-01 10:00:00' },
    { id: 'c', artist: 'Elder', title: 'Lore', status: 'buy', created_at: '2026-11-28 10:00:00' },
  ] as Album[];
  const p = yearPoster(events, artists, albums, 2026);

  it('counts nights, not shows, and only ones you went to', () => {
    expect(p.nights).toBe(3);
    expect(posterYears(events)).toEqual([2026, 2025]);
  });
  it('puts the band seen most on top, the night\'s other bands included', () => {
    expect(p.tiers[0][0]).toBe('Sleep');
    expect([...p.tiers[0], ...p.tiers[1], ...p.tiers[2]].sort()).toEqual(['Elder', 'Monolord', 'Sleep', 'YOB']);
  });
  it('lists the venues as stages and the year\'s CDs in the small print', () => {
    expect(p.stages).toEqual(['Audio', 'Carioca Club', 'Fabrique']); // one night each: A to Z
    expect(p.city).toBe('São Paulo');
    expect(p.shelf).toEqual(['Sleep: Dopesmoker']);
  });
});

describe('packing a tier', () => {
  it('breaks a name too long for a line between words instead of shrinking the whole tier', () => {
    const measure = (text: string, size: number) => text.length * size * 0.5;
    const r = packTier(['THIAGO CASTANHO & MARCAO BRITTO', 'SLEEP'], 300, 40, 3, 0.5, measure);
    expect(r.size).toBe(40);
    expect(r.lines).toEqual([['THIAGO CASTANHO'], [CARRIED + '& MARCAO BRITTO'], ['SLEEP']]);
  });
  const measure = (text: string, size: number) => text.length * size * 0.5;
  it('keeps names whole and shrinks until it fits', () => {
    const r = packTier(['SLEEP', 'YOB', 'ELECTRIC WIZARD'], 200, 40, 2, 0.5, measure);
    expect(r.lines.flat()).toEqual(['SLEEP', 'YOB', 'ELECTRIC WIZARD']);
    expect(r.lines.length).toBeLessThanOrEqual(2);
    for (const line of r.lines) {
      const w = line.reduce((s, n, i) => s + measure(n, r.size) + (i ? 0.5 * r.size : 0), 0);
      expect(w).toBeLessThanOrEqual(200);
    }
  });
});
