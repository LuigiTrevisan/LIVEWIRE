import { describe, expect, it } from 'vitest';
import { appleSearchUrl, clock, findPreview, fold, lookupIdUrl, parseLookup, pickAlbum, spotifyUrl, upcOf } from '../src/preview';

const album = (id: number, name: string, artist = 'Soundgarden') => ({ wrapperType: 'collection', collectionType: 'Album', collectionId: id, collectionName: name, artistName: artist, collectionViewUrl: `https://music.apple.com/us/album/${id}` });
const song = (n: number, name: string, url: string | undefined = `https://audio-ssl.itunes.apple.com/${n}.m4a`, disc = 1) => ({ wrapperType: 'track', kind: 'song', trackName: name, trackNumber: n, discNumber: disc, trackTimeMillis: 240000 + n * 1000, previewUrl: url });

const fakeFetch = (routes: Record<string, unknown>, seen: string[] = []): typeof fetch => (async (input: RequestInfo | URL) => {
  const url = String(input); seen.push(url);
  const key = Object.keys(routes).find(k => url.includes(k));
  if (!key) return new Response(JSON.stringify({ resultCount: 0, results: [] }));
  const v = routes[key];
  return v instanceof Response ? v : new Response(JSON.stringify(v));
}) as typeof fetch;

describe('previews', () => {
  it('opens Spotify search for the album', () => {
    expect(spotifyUrl({ artist: 'Soundgarden', title: 'Badmotorfinger' })).toBe('https://open.spotify.com/search/Soundgarden%20Badmotorfinger');
    expect(spotifyUrl({ artist: 'Sigur Rós', title: 'Ágætis byrjun' })).toContain('Sigur%20R%C3%B3s');
  });

  it('turns a CD barcode into the UPC Apple knows', () => {
    expect(upcOf('0075021637422')).toBe('075021637422');
    expect(upcOf('075021637422')).toBe('075021637422');
    expect(upcOf('12')).toBeNull();
    expect(upcOf(null)).toBeNull();
  });

  it('picks the album by band and title, ignoring edition notes, preferring the plain edition', () => {
    const json = { results: [album(2, 'Badmotorfinger (Deluxe Edition)'), album(3, 'Badmotorfinger'), album(4, 'Superunknown'), album(5, 'Badmotorfinger', 'Soundgarden Tribute Band')] };
    expect(pickAlbum(json, { artist: 'Soundgarden', title: 'Badmotorfinger' })).toBe(3);
    expect(pickAlbum({ results: [album(2, 'Badmotorfinger - Remastered')] }, { artist: 'soundgarden', title: 'BADMOTORFINGER' })).toBe(2);
    expect(pickAlbum({ results: [album(4, 'Superunknown')] }, { artist: 'Soundgarden', title: 'Badmotorfinger' })).toBeNull();
    expect(pickAlbum({ results: [album(9, 'Badmotorfinger', 'Someone Else')] }, { artist: 'Soundgarden', title: 'Badmotorfinger' })).toBeNull();
    expect(pickAlbum({}, { artist: 'x', title: 'y' })).toBeNull();
  });

  it('reads tracks in disc and track order and keeps the Apple link', () => {
    const p = parseLookup({ results: [album(3, 'X'), song(2, 'Two'), song(1, 'Disc two', '', 2), song(1, 'One'), { wrapperType: 'track', kind: 'song' }] });
    expect(p?.tracks.map(t => t.name)).toEqual(['One', 'Two', 'Disc two']);
    expect(p?.tracks.map(t => t.n)).toEqual([1, 2, 3]);
    expect(p?.tracks[2].url).toBeUndefined();
    expect(p?.appleUrl).toBe('https://music.apple.com/us/album/3');
    expect(parseLookup({ results: [album(3, 'X')] })).toBeNull();
  });

  it('ignores a preview address that is not https', () => {
    expect(parseLookup({ results: [song(1, 'One', 'http://insecure/1.m4a')] })?.tracks[0].url).toBeUndefined();
  });

  it('finds an album by barcode first', async () => {
    const seen: string[] = [];
    const p = await findPreview({ artist: 'Soundgarden', title: 'Badmotorfinger', barcode: '0075021637422' }, fakeFetch({ 'lookup?upc=075021637422': { results: [album(3, 'Badmotorfinger'), song(1, 'Rusty Cage')] } }, seen));
    expect(p?.tracks[0].name).toBe('Rusty Cage');
    expect(seen).toHaveLength(1);
  });

  it('falls back to a search by band and title when the barcode is unknown', async () => {
    const seen: string[] = [];
    const p = await findPreview({ artist: 'Soundgarden', title: 'Badmotorfinger', barcode: '0075021637422' }, fakeFetch({
      'search?': { results: [album(3, 'Badmotorfinger')] },
      [lookupIdUrl(3, 'US').split('?')[1]]: { results: [album(3, 'Badmotorfinger'), song(1, 'Rusty Cage'), song(2, 'Outshined')] },
    }, seen));
    expect(p?.tracks.map(t => t.name)).toEqual(['Rusty Cage', 'Outshined']);
    expect(seen[0]).toContain('lookup?upc=');
    expect(seen.some(u => u.includes('search?') && u.includes('term=Soundgarden+Badmotorfinger'))).toBe(true);
  });

  it('tries the Brazilian store when the US one has no match', async () => {
    const seen: string[] = [];
    const p = await findPreview({ artist: 'Fresno', title: 'Eu Nunca Fui Embora' }, fakeFetch({
      'country=BR&': { results: [] },
    }, seen));
    expect(p).toBeNull();
    expect(seen.filter(u => u.includes('country=US')).length).toBe(3);
    expect(seen.filter(u => u.includes('country=BR')).length).toBe(3);
    const q = await findPreview({ artist: 'Fresno', title: 'Eu Nunca Fui Embora' }, fakeFetch({
      'search?term=Fresno+Eu+Nunca+Fui+Embora&media=music&entity=album&limit=25&country=BR': { results: [album(7, 'Eu Nunca Fui Embora', 'Fresno')] },
      'id=7': { results: [album(7, 'Eu Nunca Fui Embora', 'Fresno'), song(1, 'Intro')] },
    }));
    expect(q?.tracks[0].name).toBe('Intro');
  });

  it('says null when the match has no playable clips, and throws when Apple is down', async () => {
    const noClips = fakeFetch({ 'search?': { results: [album(3, 'Badmotorfinger')] }, 'id=3': { results: [album(3, 'Badmotorfinger'), song(1, 'One', '')] } });
    expect(await findPreview({ artist: 'Soundgarden', title: 'Badmotorfinger' }, noClips)).toBeNull();
    await expect(findPreview({ artist: 'a', title: 'b' }, fakeFetch({ 'search?': new Response('busy', { status: 503 }) }))).rejects.toThrow('503');
  });

  it('compares names without punctuation, curly quotes, ampersands or a leading The', () => {
    expect(fold('Larks’ Tongues in Aspic')).toBe(fold("Larks' Tongues In Aspic"));
    expect(fold('Slaves & Bulldozers')).toBe(fold('Slaves and Bulldozers'));
    expect(fold('The Money Store')).toBe('money store');
    expect(pickAlbum({ results: [album(11, "Larks' Tongues In Aspic (40th Anniversary Series)", 'King Crimson')] }, { artist: 'King Crimson', title: 'Larks’ Tongues in Aspic' })).toBe(11);
    expect(pickAlbum({ results: [album(12, 'Money Store', 'Death Grips')] }, { artist: 'Death Grips', title: 'The Money Store' })).toBe(12);
  });

  const withArtist = (r: ReturnType<typeof album>) => ({ ...r, artistId: 462221 });
  const burying = { results: [withArtist(album(1, 'Jar of Flies - EP', 'Alice In Chains')), withArtist(album(5, 'Rainier Fog', 'Alice In Chains'))] };

  it('finds an album by its title alone when the band search buries it', async () => {
    const seen: string[] = [];
    const p = await findPreview({ artist: 'Alice in Chains', title: 'Facelift' }, fakeFetch({
      'attribute=albumTerm': { results: [album(8, 'Facelift', 'Some Other Band'), withArtist(album(274953009, 'Facelift', 'Alice In Chains'))] },
      'term=Alice+in+Chains+Facelift': burying,
      'id=274953009': { results: [album(274953009, 'Facelift', 'Alice In Chains'), song(1, 'We Die Young')] },
    }, seen));
    expect(p?.tracks[0].name).toBe('We Die Young');
  });

  it('falls back to the band catalogue, found through the id on the other results', async () => {
    const seen: string[] = [];
    const p = await findPreview({ artist: 'Alice in Chains', title: 'Dirt' }, fakeFetch({
      'attribute=albumTerm': { results: [] },
      'term=Alice+in+Chains+Dirt': burying,
      'lookup?id=462221&entity=album': { results: [{ wrapperType: 'artist', artistId: 462221 }, album(1, 'Facelift', 'Alice In Chains'), album(2, 'Dirt (Remastered)', 'Alice In Chains')] },
      'id=2&': { results: [album(2, 'Dirt (Remastered)', 'Alice In Chains'), song(1, 'Them Bones')] },
    }, seen));
    expect(p?.tracks[0].name).toBe('Them Bones');
    expect(seen.some(u => u.includes('lookup?id=462221&entity=album&limit=200'))).toBe(true);
  });

  it('still searches by name when Apple rejects the barcode', async () => {
    const p = await findPreview({ artist: 'Soundgarden', title: 'Badmotorfinger', barcode: '0075021637422' }, fakeFetch({
      'lookup?upc=': new Response('bad', { status: 400 }),
      'search?': { results: [album(3, 'Badmotorfinger')] },
      'id=3': { results: [album(3, 'Badmotorfinger'), song(1, 'Rusty Cage')] },
    }));
    expect(p?.tracks[0].name).toBe('Rusty Cage');
  });

  it('links to Apple Music search', () => {
    expect(appleSearchUrl({ artist: 'Failure', title: 'Fantastic Planet' })).toBe('https://music.apple.com/search?term=Failure+Fantastic+Planet');
  });

  const inColl = (cid: number, t: ReturnType<typeof song>) => ({ ...t, collectionId: cid });

  it('does not take another band for this one because their names share letters', () => {
    const json = { results: [album(1, 'Fantastic Planet - Single', 'FA'), album(2, 'Fantastic Planet', 'Failure')] };
    expect(pickAlbum(json, { artist: 'Failure', title: 'Fantastic Planet' })).toBe(2);
    expect(pickAlbum({ results: [album(1, 'Fantastic Planet - Single', 'FA')] }, { artist: 'Failure', title: 'Fantastic Planet' })).toBeNull();
    expect(pickAlbum({ results: [album(1, 'Soundgarden Live', 'Soundgarden & Friends')] }, { artist: 'Soundgarden', title: 'Soundgarden Live' })).toBe(1);
  });

  it('skips singles, remix and live releases that share the title, but takes remasters and anniversary editions', () => {
    const a = { artist: 'King Crimson', title: 'Larks’ Tongues in Aspic' };
    expect(pickAlbum({ results: [album(1, "Larks' Tongues In Aspic (2023 Elemental Mixes)", 'King Crimson')] }, a)).toBeNull();
    expect(pickAlbum({ results: [album(1, "Larks' Tongues In Aspic (2023 Elemental Mixes)", 'King Crimson'), album(2, "Larks' Tongues In Aspic (40th Anniversary Series)", 'King Crimson')] }, a)).toBe(2);
    expect(pickAlbum({ results: [album(3, 'Dirt (Live)', 'Alice In Chains'), album(4, 'Dirt (Remastered)', 'Alice In Chains'), album(5, 'Dirt', 'Alice In Chains')] }, { artist: 'Alice in Chains', title: 'Dirt' })).toBe(5);
    // When the album itself is a live record, "live" is its name.
    expect(pickAlbum({ results: [album(6, 'Live', 'Alice In Chains')] }, { artist: 'Alice in Chains', title: 'Live' })).toBe(6);
    expect(pickAlbum({ results: [album(7, 'MTV Unplugged (Live)', 'Alice In Chains')] }, { artist: 'Alice in Chains', title: 'MTV Unplugged (Live)' })).toBe(7);
  });

  it('reads only one edition when a barcode matches several, so songs are not listed twice', () => {
    const json = { results: [
      album(10, 'Badmotorfinger (25th Anniversary / Remastered 2016)', 'Soundgarden'), inColl(10, song(1, 'Rusty Cage (Remastered 2016)')), inColl(10, song(2, 'Outshined (Remastered 2016)')),
      album(11, 'Badmotorfinger', 'Soundgarden'), inColl(11, song(1, 'Rusty Cage')), inColl(11, song(2, 'Outshined')),
    ] };
    const p = parseLookup(json, { artist: 'Soundgarden', title: 'Badmotorfinger' });
    expect(p?.tracks.map(t => t.name)).toEqual(['Rusty Cage', 'Outshined']);
    expect(p?.appleUrl).toBe('https://music.apple.com/us/album/11');
  });

  it('ignores a barcode match that is a different album', () => {
    const json = { results: [album(10, 'Something Else', 'Other Band'), inColl(10, song(1, 'Nope'))] };
    expect(parseLookup(json, { artist: 'Acid Bath', title: 'When the Kite String Pops' })).toBeNull();
  });

  it('searches with a straight apostrophe, and finds the band by name when the albums did not give away its id', async () => {
    const seen: string[] = [];
    const p = await findPreview({ artist: 'Chat Pile', title: 'God’s Country' }, fakeFetch({
      'entity=musicArtist': { results: [{ wrapperType: 'artist', artistId: 99, artistName: 'Chat Pile' }] },
      'lookup?id=99&entity=album': { results: [{ wrapperType: 'artist', artistId: 99, artistName: 'Chat Pile' }, album(55, "God's Country", 'Chat Pile')] },
      'id=55&': { results: [album(55, "God's Country", 'Chat Pile'), song(1, 'Slaughterhouse')] },
    }, seen));
    expect(p?.tracks[0].name).toBe('Slaughterhouse');
    expect(seen.some(u => u.includes('%E2%80%99'))).toBe(false);
    expect(seen[0]).toContain("term=Chat+Pile+God%27s+Country");
  });

  it('formats durations', () => {
    expect(clock(245000)).toBe('4:05');
    expect(clock(undefined)).toBe('');
    expect(clock(59600)).toBe('1:00');
  });
});
