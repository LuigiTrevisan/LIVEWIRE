import { describe, expect, it } from 'vitest';
import { cleanProfile, commonsFile, genreLine, imageUrl, lifeLine, readProfile, wikidataImage } from '../src/bandProfile';
import { sureMatch } from '../src/bandLookup';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const member = (n: number, name: string, attrs: string[], begin?: string, end?: string, ended = false) =>
  ({ type: 'member of band', 'target-type': 'artist', direction: 'backward', attributes: attrs, begin, end, ended, artist: { id: id(n), name } });

const aic = {
  id: id(1), name: 'Alice in Chains', type: 'Group', country: 'US', area: { name: 'United States' }, 'begin-area': { name: 'Seattle' },
  'life-span': { begin: '1987', ended: false },
  genres: [{ name: 'grunge', count: 12 }, { name: 'alternative metal', count: 9 }, { name: 'sludge metal', count: 2 }],
  relations: [
    member(10, 'Jerry Cantrell', ['guitar', 'lead vocals', 'original'], '1987'),
    member(11, 'Layne Staley', ['lead vocals'], '1987', '2002', true),
    member(12, 'Mike Starr', ['bass guitar', 'original'], '1987', '1993', true),
    member(13, 'William DuVall', ['lead vocals', 'guitar'], '2006'),
    member(14, 'Sean Kinney', ['drums'], '1987'),
    { type: 'image', 'target-type': 'url', url: { resource: 'https://commons.wikimedia.org/wiki/File:Alice_in_Chains_(2013).jpg' } },
    { type: 'wikidata', 'target-type': 'url', url: { resource: 'https://www.wikidata.org/wiki/Q182223' } },
  ],
};

describe('band details from MusicBrainz', () => {
  const p = readProfile(aic, 5)!;
  it('reads where, when and what', () => {
    expect([p.type, p.country, p.area, p.begin, p.ended]).toEqual(['Group', 'US', 'Seattle', '1987', undefined]);
    expect(lifeLine(p)).toBe('Seattle, US · 1987–');
    expect(genreLine(p)).toBe('Grunge / Alternative Metal');
  });
  it('splits members into current and past, with instruments and years', () => {
    expect(p.members.filter(m => m.current).map(m => m.name)).toEqual(['Jerry Cantrell', 'Sean Kinney', 'William DuVall']);
    expect(p.members.find(m => m.name === 'Layne Staley')).toMatchObject({ current: false, from: '1987', to: '2002', roles: ['lead vocals'] });
    expect(p.members.find(m => m.name === 'Jerry Cantrell')!.roles).toEqual(['guitar', 'lead vocals']);
  });
  it('joins a member who left and came back into one current entry', () => {
    const q = readProfile({ ...aic, relations: [member(20, 'Bill Ward', ['drums'], '1968', '1980', true), member(20, 'Bill Ward', ['drums'], '1983')] })!;
    expect(q.members).toEqual([{ name: 'Bill Ward', mbid: id(20), roles: ['drums'], from: '1968', current: true }]);
  });
  it('finds the photo on Commons, or through Wikidata', () => {
    expect(p.image).toBe('Alice in Chains (2013).jpg');
    expect(p.wikidata).toBe('Q182223');
    expect(commonsFile('https://commons.wikimedia.org/wiki/File:Sleep%20band.jpg')).toBe('Sleep band.jpg');
    expect(imageUrl('Alice in Chains (2013).jpg', 300)).toBe('https://commons.wikimedia.org/wiki/Special:FilePath/Alice_in_Chains_(2013).jpg?width=300');
    expect(wikidataImage({ claims: { P18: [{ mainsnak: { datavalue: { value: 'Sleep 2012.jpg' } } }] } })).toBe('Sleep 2012.jpg');
    expect(wikidataImage({ claims: {} })).toBeUndefined();
  });
  it('falls back to tags when nobody voted on genres, and says when a band ended', () => {
    const q = readProfile({ ...aic, genres: [], tags: [{ name: 'stoner metal', count: 3 }, { name: 'seen live', count: 0 }], 'life-span': { begin: '1990', end: '1998', ended: true }, 'begin-area': undefined, area: { name: 'San Jose' }, country: 'US' })!;
    expect(q.genres).toEqual(['stoner metal']);
    expect(lifeLine(q)).toBe('San Jose, US · 1990–1998');
  });
  it('checks stored details', () => {
    expect(cleanProfile(JSON.stringify(p))).toEqual(JSON.parse(JSON.stringify(p)));
    expect(cleanProfile({ genres: ['x'], members: [{ name: 'No id' }], checked: 1 })).toEqual({ genres: ['x'], members: [], checked: 1 });
    expect(cleanProfile('nope')).toBeNull();
  });
});

describe('matching a band you already have', () => {
  const hits = [{ mbid: id(1), name: 'Sleep', genre: 'Stoner Metal' }, { mbid: id(2), name: 'Sleep', genre: 'Electronic' }, { mbid: id(3), name: 'Sleep Token' }];
  it('takes the only exact name', () => expect(sureMatch(hits.slice(1), 'sleep')?.mbid).toBe(id(2)));
  it('among several exact names, takes the one whose genre fits', () => expect(sureMatch(hits, 'Sleep', 'Stoner / Doom Metal')?.mbid).toBe(id(1)));
  it('leaves it to you when it cannot tell', () => {
    expect(sureMatch(hits, 'Sleep', 'Unclassified')).toBeNull();
    expect(sureMatch(hits, 'Sleepytime Gorilla Museum')).toBeNull();
  });
});
