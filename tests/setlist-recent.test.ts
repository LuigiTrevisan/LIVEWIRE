import { describe, expect, it } from 'vitest';
import { artistSearchUrl, artistSetlistsUrl, parseSetlistFm, pickSetlistArtist, predictSetlist, recentShows, sameTour } from '../src/setlist';
import type { SetlistCandidate } from '../src/setlist';

const MBID = '5b11f4ce-a62d-471e-81fc-a69a8278c7da';
const show = (date: string, main: string[], encore: string[] = [], tour: string | null = 'World Tour'): SetlistCandidate => ({
  id: date, url: `https://www.setlist.fm/${date}`, date, artist: 'Band', venue: 'V', city: 'C', country: 'X', tour,
  sets: [{ name: null, songs: main }, ...(encore.length ? [{ name: 'Encore', songs: encore }] : [])],
});

describe('setlist.fm artist lookup', () => {
  it('builds the search address and refuses an empty name', () => {
    expect(artistSearchUrl('https://x/rest', ' Acid Bath ')).toBe('https://x/rest/1.0/search/artists?artistName=Acid+Bath&sort=relevance&p=1');
    expect(artistSearchUrl('https://x/rest', '  ')).toBeNull();
  });
  it('only accepts a real musicbrainz id in the setlists address', () => {
    expect(artistSetlistsUrl('https://x/rest', MBID, 2)).toBe(`https://x/rest/1.0/artist/${MBID}/setlists?p=2`);
    expect(artistSetlistsUrl('https://x/rest', '../../etc')).toBeNull();
    expect(artistSetlistsUrl('https://x/rest', MBID, -3)).toBe(`https://x/rest/1.0/artist/${MBID}/setlists?p=1`);
  });
  it('takes only an exact band name, ignoring case, accents and punctuation', () => {
    const json = { artist: [
      { mbid: '11111111-1111-1111-1111-111111111111', name: 'Acid Bathroom', url: 'https://www.setlist.fm/a' },
      { mbid: MBID, name: 'Acid Bath', url: 'https://www.setlist.fm/b' },
    ] };
    expect(pickSetlistArtist(json, 'acid  BATH')?.mbid).toBe(MBID);
    expect(pickSetlistArtist(json, 'Acid')).toBeNull();
    expect(pickSetlistArtist({ artist: [{ mbid: 'nope', name: 'Acid Bath' }] }, 'Acid Bath')).toBeNull();
    expect(pickSetlistArtist({ artist: [{ mbid: MBID, name: 'Sigur Rós' }] }, 'sigur ros')?.name).toBe('Sigur Rós');
    expect(pickSetlistArtist({}, 'x')).toBeNull();
  });
  it('keeps the tour name from a setlist', () => {
    const c = parseSetlistFm({ setlist: [{ id: '1', eventDate: '01-02-2026', tour: { name: 'Big Tour' }, artist: { name: 'B' }, sets: { set: [{ song: [{ name: 'A' }] }] } }] });
    expect(c[0].tour).toBe('Big Tour');
  });
});

describe('recentShows', () => {
  it('leaves out future dates and empty setlists, newest first', () => {
    const empty: SetlistCandidate = { ...show('2026-11-01', ['x']), sets: [] };
    const r = recentShows([show('2026-10-01', ['a']), show('2027-01-01', ['a']), empty, show('2026-10-05', ['a']), show('2026-10-03', ['a'])], '2026-12-06');
    expect(r.shows.map(s => s.date)).toEqual(['2026-10-05', '2026-10-03', '2026-10-01']);
  });
  it('sticks to the newest tour when it has enough shows', () => {
    const r = recentShows([
      show('2026-10-05', ['a'], [], 'New'), show('2026-10-03', ['a'], [], 'New'), show('2026-10-01', ['a'], [], 'New'),
      show('2026-09-01', ['a'], [], 'Old'),
    ], '2026-12-06');
    expect(r.tour).toBe('New');
    expect(r.shows).toHaveLength(3);
  });
  it('falls back to the last year when the tour is too short or unnamed', () => {
    const r = recentShows([
      show('2026-10-05', ['a'], [], 'New'), show('2026-09-01', ['a'], [], 'Old'), show('2026-06-01', ['a'], [], null),
      show('2025-01-01', ['a'], [], 'Ancient'),
    ], '2026-12-06');
    expect(r.tour).toBeNull();
    expect(r.shows.map(s => s.date)).toEqual(['2026-10-05', '2026-09-01', '2026-06-01']);
  });
  it('counts a night once when two pages both list it', () => {
    const a = show('2026-10-05', ['a']);
    expect(recentShows([a, { ...a }, show('2026-10-03', ['a'])], '2026-12-06').shows).toHaveLength(2);
  });
  it('says nothing when nothing has been played', () => {
    expect(recentShows([], '2026-12-06')).toEqual({ tour: null, shows: [], hintMatched: false });
  });
  it('caps the number of shows', () => {
    const many = Array.from({ length: 15 }, (_, i) => show(`2026-10-${String(i + 1).padStart(2, '0')}`, ['a']));
    expect(recentShows(many, '2026-12-06').shows).toHaveLength(10);
  });
});

describe('the tour named on the show', () => {
  it('tells the same tour apart from another, ignoring case, accents and the word tour', () => {
    expect(sameTour('CARTA DE ADEUS Tour', 'Carta de Adeus')).toBe(true);
    expect(sameTour('Turnê Sinfonia', "Sinfonia'26")).toBe(true);
    expect(sameTour('CARTA DE ADEUS Tour', "Sinfonia'26")).toBe(false);
    expect(sameTour('Tour', 'World Tour')).toBe(false);
    expect(sameTour(null, 'X Tour')).toBe(false);
    expect(sameTour('', '')).toBe(false);
  });
  const mix = [
    show('2026-12-04', ['a'], [], "Sinfonia'26"), show('2026-12-02', ['a'], [], "Sinfonia'26"), show('2026-11-28', ['a'], [], "Sinfonia'26"),
    show('2026-06-10', ['b'], [], 'Carta de Adeus Tour'), show('2026-06-08', ['b'], [], 'Carta de Adeus Tour'),
  ];
  it('prefers the tour the show names, even when another one is newer', () => {
    const r = recentShows(mix, '2026-12-06', 10, 'CARTA DE ADEUS Tour');
    expect(r.hintMatched).toBe(true);
    expect(r.tour).toBe('Carta de Adeus Tour');
    expect(r.shows.map(s => s.date)).toEqual(['2026-06-10', '2026-06-08']);
  });
  it('lists that tour even when it has fewer than three nights', () => {
    expect(recentShows(mix, '2026-12-06', 10, 'carta de adeus').shows).toHaveLength(2);
  });
  it('falls back to the newest tour when setlist.fm has nothing under the named one', () => {
    const r = recentShows(mix, '2026-12-06', 10, 'Some Other Tour');
    expect(r.hintMatched).toBe(false);
    expect(r.tour).toBe("Sinfonia'26");
  });
  it('behaves as before without a hint', () => {
    expect(recentShows(mix, '2026-12-06').tour).toBe("Sinfonia'26");
  });
});

describe('predictSetlist', () => {
  const shows = [
    show('2026-10-04', ['Intro', 'Hit One', 'Deep Cut', 'Hit Two'], ['Closer']),
    show('2026-10-03', ['Intro', 'Hit One', 'Hit Two', 'Rare One'], ['Closer']),
    show('2026-10-02', ['intro', 'HIT ONE', 'Hit Two (Other Band cover)'], ['Closer', 'Extra']),
    show('2026-10-01', ['Intro', 'Deep Cut', 'Hit One', 'Hit Two'], ['Closer']),
  ];
  it('keeps what most shows played, in the usual order, with the encore apart', () => {
    const p = predictSetlist(shows)!;
    expect(p.sets[0].songs).toEqual(['Intro', 'Hit One', 'Deep Cut', 'Hit Two']);
    expect(p.sets[1]).toEqual({ name: 'Encore', songs: ['Closer'] });
    expect(p.basedOn).toBe(4);
    expect([p.from, p.to]).toEqual(['2026-10-01', '2026-10-04']);
  });
  it('drops songs played at fewer than half the shows', () => {
    const songs = predictSetlist(shows)!.sets.flatMap(s => s.songs);
    expect(songs).not.toContain('Rare One');
    expect(songs).not.toContain('Extra');
  });
  it('counts a cover and the plain title as one song', () => {
    const p = predictSetlist(shows.map(s => ({ ...s, sets: s.sets.map(x => ({ ...x, songs: x.songs.map(y => (y === 'Hit Two' ? 'Hit Two (Other Band cover)' : y)) })) })))!;
    expect(p.sets[0].songs.filter(s => /Hit Two/i.test(s))).toHaveLength(1);
  });
  it('needs at least three shows', () => {
    expect(predictSetlist(shows.slice(0, 2))).toBeNull();
    expect(predictSetlist([])).toBeNull();
  });
  it('is null when nothing is common to the shows', () => {
    expect(predictSetlist([show('2026-01-01', ['a']), show('2026-01-02', ['b']), show('2026-01-03', ['c']), show('2026-01-04', ['d'])])).toBeNull();
  });
  it('does not count a song twice when it is played twice in one night', () => {
    const p = predictSetlist([show('2026-01-01', ['a', 'a']), show('2026-01-02', ['b']), show('2026-01-03', ['c'])]);
    expect(p).toBeNull();
  });
});
