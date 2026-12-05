import { describe, expect, it } from 'vitest';
import { albumYears, computeMusicStats } from '../src/musicStats';
import type { Album, Artist } from '../src/types';

const al = (o: Partial<Album> & { id: string }): Album => ({ artist: 'Sepultura', title: o.id, status: 'owned', ...o });
const band = (name: string, status: Artist['status']): Artist => ({ id: name, name, genre: 'Metal', status, priority: 3 } as Artist);

const albums: Album[] = [
  al({ id: 'a', artist: 'Sepultura', year: 1996, bought_on: '2023-03-10', price: 40, rating: 9.5 }),
  al({ id: 'b', artist: 'sepúltura', year: 1993, bought_on: '2024-05-01', price: 30, rating: 8 }),
  al({ id: 'c', artist: 'Mastodon', year: 2004, bought_on: '2024-05-20', price: 10, currency: 'USD' }),
  al({ id: 'd', artist: 'Fresno', year: 2008 }),
  al({ id: 'e', artist: 'Boris', status: 'buy', price: 99 }),
  al({ id: 'f', artist: 'Tool', status: 'listen', rating: 10 }),
];
const artists = [band('Sepultura', 'attended'), band('Mastodon', 'want'), band('Alice in Chains', 'attended')];

describe('music stats', () => {
  it('counts owned CDs, the bands behind them, and the two other lists', () => {
    const s = computeMusicStats(albums, artists);
    expect(s).toMatchObject({ cds: 4, bands: 3, buy: 1, listen: 1 });
    expect(s.topBands[0]).toMatchObject({ label: 'Sepultura', value: 2 });
  });
  it('spreads purchases over years with gaps filled, and counts undated CDs', () => {
    const s = computeMusicStats(albums, artists);
    expect(s.timeline.bars.map(b => [b.label, b.value])).toEqual([['2023', 1], ['2024', 2]]);
    expect(s.timeline.undated).toBe(1);
  });
  it('narrows to the CDs bought in a year, by month', () => {
    const s = computeMusicStats(albums, artists, '2024');
    expect(s.cds).toBe(2);
    expect(s.timeline.kind).toBe('month');
    expect(s.timeline.bars.filter(b => b.value).map(b => [b.key, b.value])).toEqual([['05', 2]]);
    expect(s.unseen.total).toBe(0);
  });
  it('groups releases by decade, filling empty ones', () => {
    expect(computeMusicStats(albums, artists).decades.map(b => [b.label, b.value])).toEqual([['1990s', 2], ['2000s', 2]]);
  });
  it('rates only owned CDs and lists the best first', () => {
    const r = computeMusicStats(albums, artists).ratings;
    expect(r.count).toBe(2);
    expect(r.average).toBe(8.8);
    expect(r.best.map(a => a.id)).toEqual(['a', 'b']);
    expect(r.histogram[9]).toBe(1);
    expect(r.histogram[7]).toBe(1);
  });
  it('totals what was spent per currency, and the shopping list', () => {
    const s = computeMusicStats(albums, artists);
    expect(s.spend).toEqual([{ currency: 'BRL', total: 70, cds: 2 }, { currency: 'USD', total: 10, cds: 1 }]);
    expect(s.shopping).toEqual([{ currency: 'BRL', total: 99 }]);
  });
  it('finds CDs of bands never seen live, and bands seen live with no CD', () => {
    const s = computeMusicStats(albums, artists);
    expect(s.unseen).toEqual({ names: ['Fresno', 'Mastodon'], total: 2 });
    expect(s.uncollected).toEqual({ names: ['Alice in Chains'], total: 1 });
  });
  it('lists the years CDs were bought, newest first', () => {
    expect(albumYears(albums)).toEqual(['2024', '2023']);
    expect(computeMusicStats([], [])).toMatchObject({ cds: 0, bands: 0 });
  });
});
