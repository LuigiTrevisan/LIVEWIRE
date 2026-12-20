import { describe, expect, it } from 'vitest';
import { aWeight, cleanLoudness, doseOf, leq, levelOf, summarise } from '../src/loudness';
import { moonOf, pickPlace, readWeather, skyOf, weatherUrl } from '../src/weather';
import { creditReleases, pickArtist, readArtist, readCredits, shelfNames, stageToShelf, type ArtistSheet, type CreditSheet } from '../src/credits';
import type { Album } from '../src/types';

describe('loudness', () => {
  it('weights the ear like the standard', () => {
    expect(aWeight(1000)).toBeCloseTo(0, 1);
    expect(aWeight(100)).toBeCloseTo(-19.1, 0);
    expect(aWeight(50)).toBeCloseTo(-30.2, 0);
  });
  it('reads a full-scale tone at -3 dB, bass turned down when heard', () => {
    const n = 4096, rate = 48000, spec = new Float32Array(n).fill(-Infinity);
    const bin = Math.round((100 * 2 * n) / rate);
    spec[bin] = -11.18; // what Chrome reports for a full-scale tone
    const l = levelOf(spec, rate);
    expect(l.z).toBeCloseTo(-3.01, 1);
    expect(l.a).toBeLessThan(l.z - 15);
  });
  it('averages by energy, not by number', () => {
    expect(leq([100, 100])).toBeCloseTo(100);
    expect(leq([100, 90])).toBeCloseTo(97.4, 1);
  });
  it('counts a day of 85 dB(A) as a full dose, and halves the time every 3 dB', () => {
    expect(doseOf(new Array(8 * 3600).fill(85))).toBeCloseTo(100);
    expect(doseOf(new Array(4 * 3600).fill(88))).toBeCloseTo(100);
  });
  it('sums up a show, and checks stored summaries', () => {
    const a = [...new Array(120).fill(104), ...new Array(60).fill(111)];
    const s = summarise(a, a.map(x => x + 6), 120, 5)!;
    expect(s.minutes).toBe(3);
    expect(s.peak).toBe(111);
    expect(s.over100).toBe(3);
    expect(s.over110).toBe(1);
    expect(s.series).toHaveLength(3);
    expect(cleanLoudness(JSON.stringify(s))).toEqual(s);
    expect(cleanLoudness({ ...s, leq: 'loud' })).toBeNull();
    expect(summarise([100, 100], [], 120, 0)).toBeNull();
  });
});

describe('weather', () => {
  it('knows the moon', () => {
    expect(moonOf('2024-04-08', 18).phase).toBe('New moon'); // the solar eclipse
    expect(moonOf('2024-04-23', 23).phase).toBe('Full moon');
    expect(moonOf('2024-04-23', 23).lit).toBeGreaterThan(0.97);
  });
  it('finds the city in the right country', () => {
    const json = { results: [{ name: 'Curitiba', latitude: 1, longitude: 2, country_code: 'US' }, { name: 'Curitiba', admin1: 'Paraná', country: 'Brazil', latitude: -25.4, longitude: -49.3, country_code: 'BR' }] };
    expect(pickPlace(json, 'BR')).toMatchObject({ lat: -25.4, name: 'Curitiba, Paraná, Brazil' });
    expect(pickPlace(json, 'JP')).toBeNull();
    expect(pickPlace({ results: [] }, 'BR')).toBeNull();
  });
  it('asks the archive for old nights and the forecast for near ones', () => {
    const p = { name: 'x', lat: 1, lon: 2 };
    expect(weatherUrl(p, '2023-05-01', '2026-12-09')).toContain('archive-api');
    expect(weatherUrl(p, '2026-12-12', '2026-12-09')).toContain('api.open-meteo.com/v1/forecast');
    expect(weatherUrl(p, '2027-03-01', '2026-12-09')).toBeNull();
  });
  it('reads the weather at 9 pm', () => {
    const time = Array.from({ length: 24 }, (_, h) => `2024-03-10T${String(h).padStart(2, '0')}:00`);
    const json = { hourly: { time, temperature_2m: time.map((_, h) => h), weather_code: time.map((_, h) => (h === 21 ? 63 : 0)), wind_speed_10m: time.map(() => 9) }, daily: { temperature_2m_max: [30], temperature_2m_min: [18], precipitation_sum: [4.2] } };
    expect(readWeather(json, 'São Paulo', false)).toEqual({ temp: 21, code: 63, wind: 9, max: 30, min: 18, rain: 4.2, hour: 21, place: 'São Paulo' });
    expect(skyOf(63)).toBe('Rain');
    expect(skyOf(0)).toBe('Clear night');
    expect(readWeather({}, 'x', false)).toBeNull();
  });
});

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const album = (n: number, artist: string): Album => ({ id: `a${n}`, artist, title: `T${n}`, status: 'owned' });
const sheet = (artist: [number, string], people: [number, string, string[]][], extra: Partial<CreditSheet> = {}): CreditSheet =>
  ({ release: id(900), artists: [{ mbid: id(artist[0]), name: artist[1] }], labels: [], people: people.map(([n, name, roles]) => ({ mbid: id(n), name, roles })), places: [], ...extra });

describe('credits', () => {
  it('picks the release with your barcode, else the oldest official one', () => {
    const json = { releases: [{ id: id(1), status: 'Official', date: '1999' }, { id: id(2), status: 'Official', date: '1992' }, { id: id(3), status: 'Bootleg', date: '1990' }, { id: id(4), barcode: '0 7464-52475-2 7', date: '2008' }] };
    expect(creditReleases(json, '074645247527')).toEqual([id(4), id(2)]);
    expect(creditReleases(json)).toEqual([id(2), id(1)]);
  });
  it('reads credits from the release and its tracks', () => {
    const json = {
      id: id(10),
      'artist-credit': [{ artist: { id: id(1), name: 'Sleep' } }],
      'label-info': [{ label: { id: id(20), name: 'Earache' } }, { label: { id: id(21), name: '[no label]' } }],
      relations: [{ 'target-type': 'artist', type: 'producer', artist: { id: id(30), name: 'Billy Anderson' } }, { 'target-type': 'place', type: 'recorded at', place: { id: id(40), name: 'Razor’s Edge' } }],
      media: [{ tracks: [{ recording: { relations: [{ 'target-type': 'artist', type: 'instrument', attributes: ['bass guitar'], artist: { id: id(31), name: 'Al Cisneros' } }, { 'target-type': 'artist', type: 'producer', artist: { id: id(30), name: 'Billy Anderson' } }] } }] }],
    };
    const s = readCredits(json)!;
    expect(s.labels).toEqual([{ mbid: id(20), name: 'Earache' }]);
    expect(s.people).toEqual([{ mbid: id(30), name: 'Billy Anderson', roles: ['producer'] }, { mbid: id(31), name: 'Al Cisneros', roles: ['bass guitar'] }]);
    expect(s.places[0]).toMatchObject({ name: 'Razor’s Edge', roles: ['recorded at'] });
  });
  it('finds the band by its exact name and reads its members', () => {
    expect(pickArtist({ artists: [{ id: id(1), name: 'Sleep Token' }, { id: id(2), name: 'Sleep' }] }, 'sleep')).toEqual({ mbid: id(2), name: 'Sleep' });
    const a = readArtist({ id: id(2), name: 'Sleep', relations: [{ type: 'member of band', 'target-type': 'artist', direction: 'backward', artist: { id: id(31), name: 'Al Cisneros' } }] })!;
    expect(a.members).toEqual([{ mbid: id(31), name: 'Al Cisneros', spans: [{ current: true }] }]);
  });
  it('puts producers across bands first and leaves out band members', () => {
    const albums = [album(1, 'Sleep'), album(2, 'Sleep'), album(3, 'Melvins'), album(4, 'Neurosis')];
    const sheets = {
      a1: sheet([1, 'Sleep'], [[30, 'Billy Anderson', ['producer']], [31, 'Al Cisneros', ['bass guitar']]]),
      a2: sheet([1, 'Sleep'], [[31, 'Al Cisneros', ['bass guitar']], [32, 'Steve Albini', ['engineer']]]),
      a3: sheet([3, 'Melvins'], [[30, 'Billy Anderson', ['producer']]]),
      a4: sheet([4, 'Neurosis'], [[30, 'Billy Anderson', ['producer']], [32, 'Steve Albini', ['engineer']]]),
    };
    const { people } = shelfNames(albums, sheets);
    expect(people.map(p => p.name)).toEqual(['Billy Anderson', 'Steve Albini']);
    expect(people[0].artists).toBe(3);
  });
  it('joins a band you saw to a CD you own through a member', () => {
    const albums = [album(1, 'Sleep'), album(2, 'Om')];
    const sheets = { a1: sheet([1, 'Sleep'], []), a2: sheet([2, 'Om'], []) };
    const bands: Record<string, ArtistSheet> = { [id(1)]: { mbid: id(1), name: 'Sleep', members: [{ mbid: id(31), name: 'Al Cisneros' }], memberOf: [] } };
    const om: ArtistSheet = { mbid: id(2), name: 'Om', members: [{ mbid: id(31), name: 'Al Cisneros' }], memberOf: [] };
    const links = stageToShelf(albums, sheets, bands, [{ name: 'Om', sheet: om, dates: ['2024-05-01'] }]);
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ person: { name: 'Al Cisneros' }, seen: { name: 'Om' } });
    expect(links[0].cds.map(c => [c.album.artist, c.how])).toEqual([['Sleep', 'member of Sleep']]);
  });
});

import { buildGraph, findThread, surprisePair, tell } from '../src/thread';

const fill = (x: { template: string; vars: Record<string, string> }) => x.template.replace(/\{(\w+)\}/g, (_, k: string) => x.vars[k]);

describe('the thread', () => {
  const albums = [album(1, 'Alice in Chains'), album(2, 'Pearl Jam'), album(3, 'Mad Season'), album(4, 'Melvins'), album(5, 'Neurosis')];
  const sheets = {
    a1: sheet([1, 'Alice in Chains'], [[30, 'Dave Jerden', ['producer']]]),
    a2: sheet([2, 'Pearl Jam'], []),
    a4: sheet([4, 'Melvins'], [[33, 'Billy Anderson', ['producer']]]),
    a5: sheet([5, 'Neurosis'], [[33, 'Billy Anderson', ['producer']]]),
  };
  const bands: Record<string, ArtistSheet> = {
    [id(1)]: { mbid: id(1), name: 'Alice in Chains', members: [{ mbid: id(41), name: 'Layne Staley' }], memberOf: [] },
    [id(2)]: { mbid: id(2), name: 'Pearl Jam', members: [{ mbid: id(42), name: 'Mike McCready' }], memberOf: [] },
    [id(41)]: { mbid: id(41), name: 'Layne Staley', members: [], memberOf: [{ mbid: id(3), name: 'Mad Season' }] },
    [id(3)]: { mbid: id(3), name: 'Mad Season', members: [{ mbid: id(41), name: 'Layne Staley' }, { mbid: id(42), name: 'Mike McCready' }], memberOf: [] },
  };
  const g = buildGraph(albums, sheets, bands);
  it('finds the chain through members and their other bands, and tells it plainly', () => {
    const steps = findThread(g, albums[0], albums[1])!;
    expect(steps.map(s => s.node.name)).toEqual(['T1', 'Alice in Chains', 'Layne Staley', 'Mad Season', 'Mike McCready', 'Pearl Jam', 'T2']);
    const told = tell(steps);
    expect([told.first.title, told.last.title]).toEqual(['T1', 'T2']);
    expect(told.links.map(fill)).toEqual([
      'Layne Staley played in Alice in Chains.',
      'Layne Staley played in Mad Season.',
      'Mike McCready played in Mad Season.',
      'Mike McCready played in Pearl Jam.',
    ]);
  });
  it('joins two CDs through a shared producer', () => {
    const told = tell(findThread(g, albums[3], albums[4])!);
    expect(told.links.map(fill)).toEqual(['Billy Anderson worked on T4 (producer).', 'Billy Anderson worked on T5 (producer).']);
  });
  it('says so when nothing joins them, and picks far-apart pairs to surprise', () => {
    expect(findThread(g, albums[0], albums[3])).toBeNull();
    const pair = surprisePair(g, albums, () => 0)!;
    expect(pair[0].artist).not.toBe(pair[1].artist);
  });
});

import { missingFor, missingPair, shelfOf, shortcuts } from '../src/thread';

describe('missing links', () => {
  // Melvins and Alice in Chains share nobody on your CDs; the Mad Season CD you want shares Layne Staley with one
  // and the producer Billy Anderson with the other.
  const owned = [album(1, 'Alice in Chains'), album(4, 'Melvins'), album(5, 'Neurosis')];
  const want = { ...album(3, 'Mad Season'), status: 'buy' as const };
  const albums = [...owned, want];
  const sheets = {
    a1: sheet([1, 'Alice in Chains'], []),
    a3: sheet([3, 'Mad Season'], [[33, 'Billy Anderson', ['producer']]]),
    a4: sheet([4, 'Melvins'], [[33, 'Billy Anderson', ['producer']]]),
    a5: sheet([5, 'Neurosis'], [[33, 'Billy Anderson', ['producer']]]),
  };
  const bands: Record<string, ArtistSheet> = {
    [id(1)]: { mbid: id(1), name: 'Alice in Chains', members: [{ mbid: id(41), name: 'Layne Staley' }], memberOf: [] },
    [id(3)]: { mbid: id(3), name: 'Mad Season', members: [{ mbid: id(41), name: 'Layne Staley' }], memberOf: [] },
  };
  const shelf = shelfOf(albums, sheets, bands);

  it('keeps CDs you want out of the ordinary thread', () => {
    expect(findThread(buildGraph(albums, sheets, bands), owned[0], owned[1])).toBeNull();
  });
  it('joins two of yours through a CD on To buy, and says they meet nowhere else', () => {
    const link = missingFor(shelf, owned[0], owned[1])!;
    expect(link.missing.id).toBe(want.id);
    expect(link.without).toBeNull();
    expect(link.steps.some(s => s.node.album?.id === want.id)).toBe(true);
    expect(tell(link.steps).links.map(fill)).toContain('Billy Anderson worked on T3 (producer).');
  });
  it('finds such a pair by itself, and counts what each CD would bring in', () => {
    const pair = missingPair(shelf, () => 0)!;
    expect(pair.missing.id).toBe(want.id);
    expect(pair.without).toBeNull();
    // Melvins and Neurosis already meet through their producer; the Mad Season CD joins Alice in Chains to each.
    const [cut] = shortcuts(shelf);
    expect(cut.album.id).toBe(want.id);
    expect(cut.pairs).toBe(2);
    expect(cut.gain).toBe(Infinity);
  });
  it('does not offer a CD that only makes the thread longer', () => {
    expect(missingFor(shelf, owned[1], owned[2])).toBeNull();
  });
});

import { firstAlbum } from '../src/bandCover';
describe('a cover for a band you have no album by', () => {
  it('takes the first studio album, not a live record or a compilation', () => {
    const json = { 'release-groups': [
      { id: id(1), title: 'Live at the BBC', 'primary-type': 'Album', 'secondary-types': ['Live'], 'first-release-date': '1990' },
      { id: id(2), title: 'Above', 'primary-type': 'Album', 'secondary-types': [], 'first-release-date': '1995-03-14' },
      { id: id(3), title: 'River of Deceit', 'primary-type': 'Single', 'first-release-date': '1995' },
      { id: id(4), title: 'Later', 'primary-type': 'Album', 'first-release-date': '2001' },
    ] };
    expect(firstAlbum(json)).toEqual({ rg: id(2), title: 'Above', year: '1995' });
    expect(firstAlbum({ 'release-groups': [] })).toBeNull();
  });
});

import { bandSheets } from '../src/useCredits';
describe('kept band facts', () => {
  it('keeps band sheets and skips name lookups and missing covers', () => {
    const sheet = { mbid: id(1), name: 'Sleep', members: [], memberOf: [] };
    expect(bandSheets({ [id(1)]: sheet, 'name:sleep': { mbid: id(1) }, [`cover:${id(2)}`]: null, [`cover:${id(3)}`]: { rg: id(4), title: 'x' } })).toEqual({ [id(1)]: sheet });
  });
});

import { inBandIn, lineupOf } from '../src/credits';
describe('who was on stage', () => {
  const apc: ArtistSheet = { mbid: id(7), name: 'A Perfect Circle', members: [{ mbid: id(71), name: 'Josh Freese' }, { mbid: id(72), name: 'Matt McJunkins' }], memberOf: [] };
  const albums = [album(1, 'Evanescence'), album(2, 'Thirty Seconds to Mars')];
  const sheets = { a1: sheet([1, 'Evanescence'], [[71, 'Josh Freese', ['drums']]]), a2: sheet([2, 'Thirty Seconds to Mars'], [[72, 'Matt McJunkins', ['bass']]]) };
  const profile = [
    { mbid: id(71), name: 'Josh Freese', from: '2003', to: '2004', current: false },
    { mbid: id(72), name: 'Matt McJunkins', from: '2010', current: true },
  ];
  it('counts a member only for shows inside their years', () => {
    expect(inBandIn([{ from: '2003', to: '2004', current: false }], '2026')).toBe(false);
    expect(inBandIn([{ from: '2003', to: '2004', current: false }, { from: '2010', current: true }], '2026')).toBe(true);
    expect(inBandIn([{ from: '2003', to: '2026', current: false }], '2026')).toBe(true);
    const links = stageToShelf(albums, sheets, {}, [{ name: 'A Perfect Circle', sheet: apc, dates: ['2026-11-27'], lineup: lineupOf(apc, profile) }]);
    expect(links.map(l => l.person.name)).toEqual(['Matt McJunkins']);
  });
  it('keeps everyone when the band has no member years yet', () => {
    const links = stageToShelf(albums, sheets, {}, [{ name: 'A Perfect Circle', sheet: apc, dates: ['2026-11-27'], lineup: lineupOf(apc, null) }]);
    expect(links.map(l => l.person.name).sort()).toEqual(['Josh Freese', 'Matt McJunkins']);
  });
  it('reads member years from MusicBrainz, a return as a second stretch', () => {
    const s = readArtist({ id: id(7), name: 'A Perfect Circle', relations: [
      { type: 'member of band', 'target-type': 'artist', direction: 'backward', begin: '2003', end: '2004', ended: true, artist: { id: id(71), name: 'Josh Freese' } },
      { type: 'member of band', 'target-type': 'artist', direction: 'backward', begin: '2010', end: '2011', ended: true, artist: { id: id(71), name: 'Josh Freese' } },
    ] })!;
    expect(s.dated).toBe(true);
    expect(s.members[0].spans).toEqual([{ current: false, from: '2003', to: '2004' }, { current: false, from: '2010', to: '2011' }]);
  });
});
