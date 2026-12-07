import { describe, expect, it } from 'vitest';
import { createThrottledFetch, sortByRating, albumCover, albumsOfBand, bandOfAlbum, COVER_MAX_CHARS, coverUrl, planAlbum, findDuplicate, musicLookup, musicTotals, musicUrl, parseArtists, parseReleaseGroups, parseReleases, sortAlbums } from '../src/music';
import type { Album, Artist } from '../src/types';

const album = (o: Partial<Album>): Album => ({ id: o.id ?? 'x', artist: 'Sepultura', title: 'Roots', status: 'owned', ...o });

describe('library helpers', () => {
  it('matches bands by name, ignoring case and accents', () => {
    const list = [album({ id: '1', artist: 'Sepultura' }), album({ id: '2', artist: 'Mastodon' })];
    expect(albumsOfBand(list, { name: 'sepúltura' }).map(a => a.id)).toEqual(['1']);
    expect(bandOfAlbum(list[1], [{ id: 'a', name: 'MASTODON' } as Artist])?.id).toBe('a');
    expect(bandOfAlbum(list[0], [])).toBeUndefined();
  });
  it('sorts by band, then year, then title; undated last', () => {
    const s = sortAlbums([album({ id: 'c', artist: 'B', year: null }), album({ id: 'b', artist: 'A', year: 2000, title: 'Z' }), album({ id: 'a', artist: 'A', year: 1999, title: 'Y' })]);
    expect(s.map(a => a.id)).toEqual(['a', 'b', 'c']);
  });
  it('finds a duplicate in any list, but not itself', () => {
    const list = [album({ id: '1', status: 'buy' })];
    expect(findDuplicate(list, 'SEPULTURA', 'roots')?.id).toBe('1');
    expect(findDuplicate(list, 'Sepultura', 'Roots', '1')).toBeUndefined();
  });
  it('totals the lists and what the owned CDs cost', () => {
    const t = musicTotals([album({ price: 40, currency: 'BRL' }), album({ id: '2', artist: 'X', price: 10, currency: 'USD' }), album({ id: '3', status: 'buy', price: 99 }), album({ id: '4', status: 'listen' })]);
    expect(t).toMatchObject({ owned: 2, buy: 1, listen: 1, bands: 2, spent: { BRL: 40, USD: 10 } });
  });
});

describe('MusicBrainz parsing', () => {
  it('reads artists with the strongest tag as genre', () => {
    const r = parseArtists({ artists: [{ id: 'a1', name: 'Fresno', area: { name: 'Brazil' }, disambiguation: 'emo band', tags: [{ name: 'rock', count: 1 }, { name: 'alternative rock', count: 5 }] }, { name: 'no id' }] });
    expect(r).toEqual([{ mbid: 'a1', name: 'Fresno', country: 'Brazil', hint: 'emo band', genre: 'Alternative Rock' }]);
    expect(parseArtists(null)).toEqual([]);
  });
  it('reads albums oldest first and can drop live and compilation releases', () => {
    const json = { 'release-groups': [
      { id: 'g2', title: 'Chaos A.D.', 'first-release-date': '1993-10-19', 'primary-type': 'Album', 'secondary-types': [] },
      { id: 'g3', title: 'Under a Pale Grey Sky', 'first-release-date': '2017', 'primary-type': 'Album', 'secondary-types': ['Live'] },
      { id: 'g1', title: 'Arise', 'first-release-date': '1991-03-25', 'primary-type': 'Album' },
      { id: 'g4', title: 'Untitled', 'first-release-date': '' },
    ] };
    expect(parseReleaseGroups(json, { studioOnly: true }).map(a => a.title)).toEqual(['Arise', 'Chaos A.D.', 'Untitled']);
    expect(parseReleaseGroups(json).map(a => a.year)).toEqual([1991, 1993, 2017, undefined]);
  });
  it('reads a barcode hit with label and the release-group id used for covers', () => {
    const json = { releases: [
      { id: 'r1', title: 'Roots', date: '1996-02-20', barcode: '0075596183725', 'artist-credit': [{ name: 'Sepultura', joinphrase: '' }], 'label-info': [{ label: { name: 'Roadrunner' } }], 'release-group': { id: 'g9', 'primary-type': 'Album' } },
      { id: 'r2', title: 'Roots', 'release-group': { id: 'g9' } },
    ] };
    expect(parseReleases(json)).toEqual([{ mbid: 'g9', title: 'Roots', year: 1996, kind: 'Album', artist: 'Sepultura', label: 'Roadrunner', barcode: '0075596183725' }]);
  });
  it('builds safe queries and refuses useless ones', () => {
    expect(musicUrl({ kind: 'artists', q: 'a' })).toBeNull();
    expect(musicUrl({ kind: 'artists', q: 'AC/DC "live"' })).toContain('query=AC%20DC%20live');
    expect(musicUrl({ kind: 'albums', artistMbid: 'nope' })).toBeNull();
    expect(musicUrl({ kind: 'barcode', code: '12' })).toBeNull();
    expect(musicUrl({ kind: 'barcode', code: '0075-5961 83725' })).toContain('barcode%3A0075596183725');
    expect(musicUrl({ kind: 'search', q: 'roots', artist: 'Sepultura' })).toContain('releasegroup');
    expect(coverUrl('abc')).toBe('https://coverartarchive.org/release-group/abc/front-250');
  });
  it('runs a lookup through the given fetch and maps server trouble to plain errors', async () => {
    const ok = (async () => new Response(JSON.stringify({ artists: [{ id: 'a1', name: 'Fresno' }] }))) as typeof fetch;
    expect(await musicLookup({ kind: 'artists', q: 'fresno' }, ok)).toEqual({ artists: [{ mbid: 'a1', name: 'Fresno' }] });
    const busy = (async () => new Response('', { status: 503 })) as typeof fetch;
    await expect(musicLookup({ kind: 'artists', q: 'fresno' }, busy, {}, { sleep: async () => undefined })).rejects.toThrow(/busy/);
    const never = (async () => { throw new Error('should not be called'); }) as typeof fetch;
    expect(await musicLookup({ kind: 'artists', q: 'f' }, never)).toEqual({ artists: [] });
  });
});

describe('lookup failures', () => {
  it('turns a network error into the plain message', async () => {
    const down = (async () => { throw new TypeError('Failed to fetch'); }) as typeof fetch;
    await expect(musicLookup({ kind: 'artists', q: 'fresno' }, down)).rejects.toThrow('Music lookup is not available right now.');
  });
});

describe('busy MusicBrainz', () => {
  const body = JSON.stringify({ artists: [{ id: 'a1', name: 'Fresno' }] });
  it('waits and tries again when MusicBrainz answers 503, then succeeds', async () => {
    let calls = 0; const waits: number[] = [];
    const flaky = (async () => (++calls < 3 ? new Response('', { status: 503, headers: { 'retry-after': '1' } }) : new Response(body))) as typeof fetch;
    const r = await musicLookup({ kind: 'artists', q: 'fresno' }, flaky, {}, { sleep: async ms => { waits.push(ms); } });
    expect(r).toEqual({ artists: [{ mbid: 'a1', name: 'Fresno' }] });
    expect(calls).toBe(3);
    expect(waits).toEqual([1000, 1000]);
  });
  it('gives up with the plain busy message after the last retry', async () => {
    let calls = 0;
    const busy = (async () => { calls++; return new Response('', { status: 503 }); }) as typeof fetch;
    await expect(musicLookup({ kind: 'artists', q: 'fresno' }, busy, {}, { sleep: async () => undefined })).rejects.toThrow(/busy/);
    expect(calls).toBe(3);
  });
});

describe('album covers', () => {
  it('prefers your own cover, then the Cover Art Archive', () => {
    expect(albumCover({ mbid: 'abc', cover_data: 'data:image/jpeg;base64,AAAA' })).toBe('data:image/jpeg;base64,AAAA');
    expect(albumCover({ mbid: 'abc' })).toBe(coverUrl('abc'));
    expect(albumCover({})).toBeNull();
  });
  it('accepts a small image data URL and refuses anything else', () => {
    const ok = planAlbum({ artist: 'A', title: 'B', cover_data: 'data:image/jpeg;base64,/9j/4AAQ' });
    expect(ok.ok && ok.fields.cover_data).toBe('data:image/jpeg;base64,/9j/4AAQ');
    expect(planAlbum({ artist: 'A', title: 'B', cover_data: 'javascript:alert(1)' }).ok).toBe(false);
    expect(planAlbum({ artist: 'A', title: 'B', cover_data: 'data:text/html;base64,AAAA' }).ok).toBe(false);
    expect(planAlbum({ artist: 'A', title: 'B', cover_data: `data:image/jpeg;base64,${'A'.repeat(COVER_MAX_CHARS)}` }).ok).toBe(false);
    const keep = planAlbum({ title: 'New' }, { id: '1', artist: 'A', title: 'Old', status: 'owned', cover_data: 'data:image/png;base64,AAAA' });
    expect(keep.ok && keep.fields.cover_data).toBe('data:image/png;base64,AAAA');
  });
});

describe('throttled MusicBrainz fetch', () => {
  const make = () => {
    let clock = 0; const starts: number[] = []; let calls = 0;
    const base = (async (u: RequestInfo | URL) => { calls++; starts.push(clock); return new Response(JSON.stringify({ u: String(u) })); }) as typeof fetch;
    const f = createThrottledFetch(base, { gap: 1000, now: () => clock, sleep: async ms => { clock += ms; } });
    return { f, starts, calls: () => calls, tick: (ms: number) => { clock += ms; } };
  };
  it('spaces requests one second apart even when sent together', async () => {
    const m = make();
    await Promise.all([m.f('https://x/a'), m.f('https://x/b'), m.f('https://x/c')]);
    expect(m.starts).toEqual([0, 1000, 2000]);
  });
  it('answers repeats from memory and shares identical requests in flight', async () => {
    const m = make();
    const [a, b] = await Promise.all([m.f('https://x/a'), m.f('https://x/a')]);
    expect(await a.json()).toEqual(await b.json());
    await m.f('https://x/a');
    expect(m.calls()).toBe(1);
    m.tick(11 * 60_000);
    await m.f('https://x/a');
    expect(m.calls()).toBe(2);
  });
  it('does not remember a busy answer', async () => {
    let n = 0;
    const base = (async () => (++n === 1 ? new Response('', { status: 503 }) : new Response('{}'))) as typeof fetch;
    const f = createThrottledFetch(base, { gap: 0, sleep: async () => undefined });
    expect((await f('https://x/a')).status).toBe(503);
    expect((await f('https://x/a')).status).toBe(200);
  });
});

describe('album ratings', () => {
  it('accepts 1 to 10 with a decimal comma, rounds to one decimal, and ignores it on the to-buy list', () => {
    const ok = planAlbum({ artist: 'A', title: 'B', rating: '8,46' });
    expect(ok.ok && ok.fields.rating).toBe(8.5);
    for (const bad of ['0', '11', 'abc']) expect(planAlbum({ artist: 'A', title: 'B', rating: bad }).ok).toBe(false);
    // A rating survives on every list, so an album you heard and then want to buy keeps its score.
    for (const status of ['buy', 'listen', 'heard', 'owned']) {
      const r = planAlbum({ artist: 'A', title: 'B', status, rating: '9' });
      expect(r.ok && r.fields.rating).toBe(9);
    }
    const heard = planAlbum({ status: 'buy' }, { id: '1', artist: 'A', title: 'B', status: 'heard', rating: 8, bought_on: null });
    expect(heard.ok && heard.fields.rating).toBe(8);
    const cleared = planAlbum({ rating: '' }, { id: '1', artist: 'A', title: 'B', status: 'owned', rating: 7 });
    expect(cleared.ok && cleared.fields.rating).toBeNull();
  });
  it('averages the rated owned albums and lists the best first, unrated last', () => {
    const list = [album({ id: 'a', title: 'A', rating: 6 }), album({ id: 'b', artist: 'Z', title: 'B', rating: 9 }), album({ id: 'c', title: 'C' }), album({ id: 'd', status: 'listen', title: 'D', rating: 10 })];
    expect(musicTotals(list)).toMatchObject({ rated: 2, average: 7.5 });
    expect(sortByRating(list).map(a => a.id)).toEqual(['d', 'b', 'a', 'c']);
    expect(musicTotals([album({})]).average).toBeNull();
  });
});

describe('the heard list', () => {
  it('is a valid list, counted on its own, and never carries a purchase date', () => {
    const r = planAlbum({ artist: 'A', title: 'B', status: 'heard', bought_on: '2024-01-01' });
    expect(r.ok && r.fields.status).toBe('heard');
    expect(r.ok && r.fields.bought_on).toBeNull();
    const t = musicTotals([album({ id: '1', status: 'heard', rating: 7 }), album({ id: '2', status: 'owned' }), album({ id: '3', status: 'heard' })]);
    expect(t).toMatchObject({ heard: 2, owned: 1, rated: 0 });
    expect(planAlbum({ artist: 'A', title: 'B', status: 'nope' }).ok).toBe(false);
  });
});

describe('album cover source', () => {
  it('prefers your picture, then the one kept on the server, then the Cover Art Archive', async () => {
    const { albumCover } = await import('../src/music');
    const mbid = '11111111-2222-3333-4444-555555555555';
    expect(albumCover({ cover_data: 'data:image/webp;base64,AAAA', has_cover: true, id: 'x', mbid })).toBe('data:image/webp;base64,AAAA');
    expect(albumCover({ id: 'a b', has_cover: true, cover_v: 7, mbid })).toBe('/api/albums/a%20b/cover?v=7');
    expect(albumCover({ id: 'x', has_cover: false, mbid })).toContain('coverartarchive.org');
    expect(albumCover({ id: 'x' })).toBeNull();
  });
});

describe('one album on several lists', () => {
  const a = (o: Partial<Album>): Album => ({ id: o.id ?? 'x', artist: 'Sepultura', title: 'Roots', status: 'owned', ...o });
  it('lets the to-hear queue sit beside any other list, but not beside itself', async () => {
    const { listsClash } = await import('../src/music');
    expect(listsClash('listen', 'owned')).toBe(false);
    expect(listsClash('buy', 'listen')).toBe(false);
    expect(listsClash('heard', 'listen')).toBe(false);
    expect(listsClash('listen', 'listen')).toBe(true);
    expect(listsClash('owned', 'owned')).toBe(true);
    expect(listsClash('owned', 'buy')).toBe(true);        // you cannot own it and plan to buy it
    expect(listsClash('heard', 'owned')).toBe(true);
  });
  it('findDuplicate looks at the target list when given one', () => {
    const lib = [a({ id: '1', status: 'owned' }), a({ id: '2', artist: 'Other', status: 'buy' })];
    expect(findDuplicate(lib, 'sepultura', 'roots')?.id).toBe('1');
    expect(findDuplicate(lib, 'sepultura', 'roots', undefined, 'listen')).toBeUndefined();
    expect(findDuplicate(lib, 'sepultura', 'roots', undefined, 'buy')?.id).toBe('1');
  });
  it('bulk adding skips only the clashing lists, and repeats in the same batch', async () => {
    const { planBulkAlbums } = await import('../src/music');
    const existing = [{ artist: 'Sepultura', title: 'Roots', status: 'owned' as const }];
    const r = planBulkAlbums([
      { artist: 'Sepultura', title: 'Roots', status: 'listen' },
      { artist: 'Sepultura', title: 'Roots', status: 'listen' },
      { artist: 'Sepultura', title: 'Roots', status: 'buy' },
      { artist: 'Mastodon', title: 'Leviathan', status: 'buy' },
    ], existing);
    expect(r.ok && r.fields.map(f => `${f.title}:${f.status}`)).toEqual(['Roots:listen', 'Leviathan:buy']);
    expect(r.ok && r.skipped).toBe(2);
  });
  it('findTwin finds the entry a move would run into', async () => {
    const { findTwin } = await import('../src/music');
    const queue = a({ id: 'q', status: 'listen' });
    expect(findTwin([a({ id: 'o', status: 'owned' }), queue], queue, 'heard')?.id).toBe('o');
    expect(findTwin([queue], queue, 'owned')).toBeUndefined();
  });
});
