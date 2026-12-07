import { describe, expect, it } from 'vitest';
import {
  MAX_SONGS, formatSetlistText, parseSetlistColumn, parseSetlistFm, parseSetlistText,
  planSetlist, setlistSearchUrl, setlistSongCount, toSetlistFmDate,
} from '../src/setlist';

describe('setlist text', () => {
  it('reads one song per line, with # starting a new set', () => {
    expect(parseSetlistText('Intro\n\nSong A\r\n  Song B  \n# Encore\nSong C\n#\nSong D')).toEqual([
      { name: null, songs: ['Intro', 'Song A', 'Song B'] },
      { name: 'Encore', songs: ['Song C'] },
      { name: null, songs: ['Song D'] },
    ]);
  });

  it('drops sets with no songs and survives empty text', () => {
    expect(parseSetlistText('')).toEqual([]);
    expect(parseSetlistText('# Encore\n\n# Encore 2\nOne')).toEqual([{ name: 'Encore 2', songs: ['One'] }]);
  });

  it('writes a list back as text that reads the same', () => {
    const sets = [{ name: null, songs: ['A', 'B'] }, { name: 'Encore', songs: ['C'] }, { name: null, songs: ['D'] }];
    expect(formatSetlistText(sets)).toBe('A\nB\n# Encore\nC\n#\nD');
    expect(parseSetlistText(formatSetlistText(sets))).toEqual(sets);
    expect(formatSetlistText(null)).toBe('');
  });

  it('counts songs', () => {
    expect(setlistSongCount([{ name: null, songs: ['A', 'B'] }, { name: 'E', songs: ['C'] }])).toBe(3);
    expect(setlistSongCount(null)).toBe(0);
  });
});

describe('planSetlist', () => {
  it('treats empty as no setlist and cleans what it keeps', () => {
    expect(planSetlist(null)).toEqual({ ok: true, value: null });
    expect(planSetlist([])).toEqual({ ok: true, value: null });
    expect(planSetlist([{ name: '  ', songs: [' A ', '', 3] }])).toEqual({ ok: true, value: [{ name: null, songs: ['A'] }] });
  });

  it('rejects things that are not setlists', () => {
    expect(planSetlist('x')).toEqual({ ok: false, error: 'Invalid setlist.' });
    expect(planSetlist([{ name: 'a' }])).toEqual({ ok: false, error: 'Invalid setlist.' });
    expect(planSetlist([null])).toEqual({ ok: false, error: 'Invalid setlist.' });
  });

  it('limits size', () => {
    const many = [{ name: null, songs: Array.from({ length: MAX_SONGS + 1 }, (_, i) => `S${i}`) }];
    expect(planSetlist(many)).toEqual({ ok: false, error: 'Too many songs in this setlist.' });
    expect(planSetlist([{ name: null, songs: ['x'.repeat(201)] }]).ok).toBe(false);
    expect(planSetlist(Array.from({ length: 13 }, () => ({ name: null, songs: ['a'] }))).ok).toBe(false);
  });

  it('reads the database column, and shrugs at damage', () => {
    expect(parseSetlistColumn('[{"name":null,"songs":["A"]}]')).toEqual([{ name: null, songs: ['A'] }]);
    expect(parseSetlistColumn('not json')).toBeNull();
    expect(parseSetlistColumn(null)).toBeNull();
    expect(parseSetlistColumn('[{"songs":"no"}]')).toBeNull();
  });
});

describe('setlist.fm', () => {
  it('builds the search address with the date written their way', () => {
    expect(toSetlistFmDate('2026-03-07')).toBe('07-03-2026');
    expect(toSetlistFmDate('07/03/2026')).toBeNull();
    const u = setlistSearchUrl('https://api.setlist.fm/rest', ' Acid Bath ', '2026-03-07')!;
    expect(u).toBe('https://api.setlist.fm/rest/1.0/search/setlists?artistName=Acid+Bath&date=07-03-2026&p=1');
    expect(setlistSearchUrl('https://x', '', '2026-03-07')).toBeNull();
    expect(setlistSearchUrl('https://x', 'A', 'soon')).toBeNull();
  });

  const answer = {
    setlist: [
      {
        id: 'abc', eventDate: '07-03-2026', url: 'https://www.setlist.fm/setlist/x/1.html',
        artist: { name: 'Acid Bath' },
        venue: { name: 'Hangar 110', city: { name: 'São Paulo', country: { name: 'Brazil' } } },
        sets: { set: [
          { song: [{ name: 'Scream of the Butterfly' }, { name: 'Bleed Me an Ocean' }, { name: '' }, { name: 'Black Sabbath Thing', cover: { name: 'Black Sabbath' } }] },
          { encore: 1, song: [{ name: 'Dead Girl' }] },
          { name: 'Acoustic', song: [{ name: 'Quiet One' }] },
          { encore: 2, song: [] },
        ] },
      },
      { id: 'empty', eventDate: '07-03-2026', artist: { name: 'Acid Bath' }, sets: { set: [] } },
    ],
  };

  it('turns an answer into candidates with named encores and covers', () => {
    const [c, ...rest] = parseSetlistFm(answer);
    expect(rest).toEqual([]); // the one with no songs is dropped
    expect(c).toMatchObject({ id: 'abc', date: '2026-03-07', artist: 'Acid Bath', venue: 'Hangar 110', city: 'São Paulo', country: 'Brazil', url: 'https://www.setlist.fm/setlist/x/1.html' });
    expect(c.sets).toEqual([
      { name: null, songs: ['Scream of the Butterfly', 'Bleed Me an Ocean', 'Black Sabbath Thing (Black Sabbath cover)'] },
      { name: 'Encore', songs: ['Dead Girl'] },
      { name: 'Acoustic', songs: ['Quiet One'] },
    ]);
  });

  it('copes with odd answers', () => {
    expect(parseSetlistFm(null)).toEqual([]);
    expect(parseSetlistFm({})).toEqual([]);
    expect(parseSetlistFm({ setlist: 'nope' })).toEqual([]);
    // a single object where a list is expected, as XML-minded APIs sometimes send
    const one = parseSetlistFm({ setlist: { id: '1', artist: { name: 'A' }, sets: { set: { song: { name: 'Only' } } } } });
    expect(one[0].sets).toEqual([{ name: null, songs: ['Only'] }]);
  });
});
