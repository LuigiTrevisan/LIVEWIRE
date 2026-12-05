import type { Album, Artist } from './types';
import { normName } from './status';
import type { Bar } from './stats';

export interface MusicStats {
  scope: string;
  /** CDs owned (all of them, or only those bought in the chosen year). */
  cds: number;
  bands: number;
  buy: number;
  listen: number;
  /** CDs per year bought (all-time) or per month (a year); only CDs with a purchase date count. */
  timeline: { kind: 'year' | 'month'; bars: Bar[]; undated: number };
  topBands: Bar[];
  decades: Bar[];
  ratings: { count: number; average: number | null; histogram: number[]; best: Album[] };
  spend: { currency: string; total: number; cds: number }[];
  shopping: { currency: string; total: number }[];
  /** Bands you own a CD of but have not seen live (all-time only). */
  unseen: { names: string[]; total: number };
  /** Bands you have seen live but own no CD of (all-time only). */
  uncollected: { names: string[]; total: number };
}

const yearOf = (a: Album) => a.bought_on?.slice(0, 4) ?? null;
const clean = (s?: string | null) => (s ?? '').trim();

/** Years in which a CD was bought, newest first. */
export function albumYears(albums: Album[]): string[] {
  const ys = new Set<string>();
  for (const a of albums) if (a.status === 'owned') { const y = yearOf(a); if (y) ys.add(y); }
  return [...ys].sort().reverse();
}

const totals = (rows: { currency: string; price: number }[]) => {
  const by = new Map<string, { total: number; cds: number }>();
  for (const r of rows) { const x = by.get(r.currency) ?? { total: 0, cds: 0 }; x.total += r.price; x.cds++; by.set(r.currency, x); }
  return [...by.entries()].map(([currency, x]) => ({ currency, ...x })).sort((a, b) => b.total - a.total);
};
const priced = (a: Album) => typeof a.price === 'number' && a.price > 0;
const cur = (a: Album) => clean(a.currency).toUpperCase() || 'BRL';

export function computeMusicStats(albums: Album[], artists: Artist[], scope: string = 'all'): MusicStats {
  const owned = albums.filter(a => a.status === 'owned');
  const mine = owned.filter(a => scope === 'all' || yearOf(a) === scope);

  // CDs per period.
  const per = new Map<string, number>();
  const bump = (k: string) => per.set(k, (per.get(k) ?? 0) + 1);
  let timeline: MusicStats['timeline'];
  const dated = mine.filter(a => a.bought_on);
  if (scope === 'all') {
    for (const a of dated) bump(yearOf(a)!);
    const ys = [...per.keys()].map(Number).sort((a, b) => a - b);
    const bars: Bar[] = [];
    if (ys.length) for (let y = ys[0]; y <= ys[ys.length - 1]; y++) bars.push({ key: String(y), label: String(y), value: per.get(String(y)) ?? 0 });
    timeline = { kind: 'year', bars, undated: mine.length - dated.length };
  } else {
    for (const a of dated) bump(a.bought_on!.slice(5, 7));
    timeline = { kind: 'month', bars: Array.from({ length: 12 }, (_, i) => { const k = String(i + 1).padStart(2, '0'); return { key: k, label: k, value: per.get(k) ?? 0 }; }), undated: 0 };
  }

  // Bands with the most CDs.
  const groups = new Map<string, { label: string; value: number }>();
  for (const a of mine) { const k = normName(a.artist); const g = groups.get(k) ?? { label: a.artist, value: 0 }; g.value++; groups.set(k, g); }
  const topBands = [...groups.entries()].map(([key, g]) => ({ key, ...g })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label)).slice(0, 6);

  // Release decades.
  const dec = new Map<number, number>();
  for (const a of mine) if (a.year) { const d = Math.floor(a.year / 10) * 10; dec.set(d, (dec.get(d) ?? 0) + 1); }
  const ds = [...dec.keys()].sort((a, b) => a - b);
  const decades: Bar[] = [];
  if (ds.length) for (let d = ds[0]; d <= ds[ds.length - 1]; d += 10) decades.push({ key: String(d), label: `${d}s`, value: dec.get(d) ?? 0 });

  // Ratings.
  const rated = mine.filter(a => typeof a.rating === 'number' && a.rating > 0);
  const histogram = Array(10).fill(0) as number[];
  for (const a of rated) histogram[Math.min(10, Math.max(1, Math.round(a.rating as number))) - 1]++;
  const average = rated.length ? Math.round((rated.reduce((s, a) => s + (a.rating as number), 0) / rated.length) * 10) / 10 : null;
  const best = [...rated].sort((a, b) => (b.rating as number) - (a.rating as number) || a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title)).slice(0, 3);

  // What owned and seen live have in common.
  const attended = new Map(artists.filter(a => a.status === 'attended').map(a => [normName(a.name), a.name]));
  const ownedBands = new Map<string, string>();
  for (const a of owned) if (!ownedBands.has(normName(a.artist))) ownedBands.set(normName(a.artist), a.artist);
  const unseenAll = [...ownedBands].filter(([k]) => !attended.has(k)).map(([, n]) => n).sort((a, b) => a.localeCompare(b));
  const uncollectedAll = [...attended].filter(([k]) => !ownedBands.has(k)).map(([, n]) => n).sort((a, b) => a.localeCompare(b));

  return {
    scope,
    cds: mine.length,
    bands: groups.size,
    buy: albums.filter(a => a.status === 'buy').length,
    listen: albums.filter(a => a.status === 'listen').length,
    timeline, topBands, decades,
    ratings: { count: rated.length, average, histogram, best },
    spend: totals(mine.filter(priced).map(a => ({ currency: cur(a), price: a.price as number }))),
    shopping: totals(albums.filter(a => a.status === 'buy' && priced(a)).map(a => ({ currency: cur(a), price: a.price as number }))).map(({ currency, total }) => ({ currency, total })),
    unseen: scope === 'all' ? { names: unseenAll.slice(0, 8), total: unseenAll.length } : { names: [], total: 0 },
    uncollected: scope === 'all' ? { names: uncollectedAll.slice(0, 8), total: uncollectedAll.length } : { names: [], total: 0 },
  };
}
