import { describe, expect, it } from 'vitest';
import { albumTabs, bandSongs, byTuning, cleanTabFact, guitarTuning, matchSong, tabKey, tabUrl, tuningName } from '../src/tabs';

const E = [64, 59, 55, 50, 45, 40];
const down = (n: number, t = E) => t.map(x => x - n);

describe('tuningName', () => {
  it('names standard tunings after the bottom string', () => {
    expect(tuningName(E)).toBe('E standard');
    expect(tuningName(down(1))).toBe('Eb standard');
    expect(tuningName(down(3))).toBe('C# standard');
    expect(tuningName(down(4))).toBe('C standard');
    expect(tuningName(down(6))).toBe('Bb standard');
  });
  it('names drop tunings', () => {
    expect(tuningName([64, 59, 55, 50, 45, 38])).toBe('Drop D');
    expect(tuningName([62, 57, 53, 48, 43, 36])).toBe('Drop C');
    expect(tuningName([61, 56, 52, 47, 42, 35])).toBe('Drop B');
  });
  it('handles seven strings', () => {
    expect(tuningName([64, 59, 55, 50, 45, 40, 35])).toBe('7-string B standard');
    expect(tuningName([64, 59, 55, 50, 45, 40, 33])).toBe('7-string Drop A');
  });
  it('spells out anything else, low to high', () => {
    expect(tuningName([62, 57, 55, 50, 45, 38])).toBe('D A D G A D');
  });
});

const song = (id: number, title: string, artist: string, tuning: number[] | null, extra: Record<string, unknown> = {}) => ({
  songId: id, title, artist, isJunk: false,
  tracks: [
    ...(tuning ? [{ instrumentId: 30, views: 100, tuning }] : []),
    { instrumentId: 33, views: 500, tuning: [43, 38, 33, 28] },
    { instrumentId: 1024, views: 50 },
  ],
  ...extra,
});

describe('reading Songsterr', () => {
  it('takes the guitar part people open most, never the bass', () => {
    expect(guitarTuning(song(1, 'x', 'y', down(4)))).toEqual(down(4));
    expect(guitarTuning(song(1, 'x', 'y', null))).toBeNull();
    const two = { tracks: [{ instrumentId: 29, views: 10, tuning: E }, { instrumentId: 30, views: 90, tuning: down(2) }] };
    expect(guitarTuning(two)).toEqual(down(2));
    expect(guitarTuning({ ...two, popularTrackGuitar: 0 })).toEqual(E);
  });
  it('keeps only the band’s own songs', () => {
    const json = [
      song(1, 'Funeralopolis', 'Electric Wizard', down(6)),
      song(2, 'Dopethrone', 'Electric Wizard, Jus Oborn', down(6)),
      song(3, 'Wizard', 'Acoustic Wizard', E),
      song(4, 'Junk', 'Electric Wizard', E, { isJunk: true }),
      'nonsense',
    ];
    expect(bandSongs(json, 'Electric Wizard').map(s => s.id)).toEqual([1, 2]);
    expect(bandSongs({ error: 1 }, 'x')).toEqual([]);
  });
});

describe('matching songs to tabs', () => {
  const songs = [
    { id: 1, title: 'Funeralopolis E standard', tuning: E },
    { id: 2, title: 'Funeralopolis', tuning: down(6) },
    { id: 3, title: 'Vinum Sabbathi (Bass)', tuning: null },
    { id: 4, title: 'Weird Tales / Electric Frost', tuning: down(6) },
    { id: 5, title: 'The Hollow', tuning: E },
  ];
  it('prefers the exact title over other arrangements', () => {
    expect(matchSong('Funeralopolis', songs)?.id).toBe(2);
  });
  it('lets the album’s own brackets go, not the tab’s', () => {
    expect(matchSong('The Hollow (Remastered 2011)', songs)?.id).toBe(5);
    expect(matchSong('Vinum Sabbathi', songs)).toBeNull();
  });
  it('settles on the tuning most songs use', () => {
    const f = albumTabs([{ n: 1, name: 'Funeralopolis' }, { n: 2, name: 'Weird Tales / Electric Frost' }, { n: 3, name: 'The Hollow' }, { n: 4, name: 'Nothing' }], songs);
    expect(f.main).toBe('Bb standard');
    expect(f.tabbed).toBe(3);
    expect(f.total).toBe(4);
    expect(f.tracks.map(x => x.tuning)).toEqual(['Bb standard', 'Bb standard', 'E standard']);
  });
});

describe('the shelf', () => {
  it('goes from E standard down to the lowest', () => {
    const list = [down(6), E, [64, 59, 55, 50, 45, 38], down(2), null];
    expect(list.sort(byTuning).map(x => (x ? tuningName(x) : null))).toEqual(['E standard', 'Drop D', 'D standard', 'Bb standard', null]);
  });
  it('keeps keys and links tidy', () => {
    expect(tabKey('The Sword', 'Age of Winters')).toBe('tb:sword|age of winters');
    expect(tabUrl('Electric Wizard', 'Funeralopolis', 67952)).toBe('https://www.songsterr.com/a/wsa/electric-wizard-funeralopolis-tab-s67952');
  });
  it('reads a kept fact back safely', () => {
    expect(cleanTabFact(null)).toBeNull();
    expect(cleanTabFact({ v: 1, main: 'C standard', notes: down(4), tabbed: 1, total: 2, tracks: [{ n: 1, id: 9, tuning: 'C standard' }, { bad: true }] }))
      .toEqual({ v: 1, main: 'C standard', notes: down(4), tabbed: 1, total: 2, tracks: [{ n: 1, id: 9, tuning: 'C standard' }] });
  });
});
