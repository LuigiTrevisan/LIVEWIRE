import { describe, expect, it } from 'vitest';
import { bareTitle, extCors, sameAlbum } from '../worker/ext';

describe('matching Spotify albums to LIVEWIRE', () => {
  it('ignores the edition words Spotify adds', () => {
    expect(bareTitle('Badmotorfinger (2016 Remaster)')).toBe(bareTitle('Badmotorfinger'));
    expect(sameAlbum({ artist: 'Electric Wizard', title: 'Dopethrone' }, 'Electric Wizard', 'Dopethrone (Deluxe Edition)')).toBe(true);
    expect(sameAlbum({ artist: 'Black Sabbath', title: 'Paranoid' }, 'Black Sabbath', 'Paranoid - 2009 Remastered Version')).toBe(true);
  });
  it('still tells albums and bands apart', () => {
    expect(sameAlbum({ artist: 'Sleep', title: 'Holy Mountain' }, 'Sleep', 'Dopesmoker')).toBe(false);
    expect(sameAlbum({ artist: 'Sleep', title: 'Holy Mountain' }, 'Sleep Token', 'Holy Mountain')).toBe(false);
  });
  it('opens CORS only to the Spotify desktop page', () => {
    const req = (origin?: string) => new Request('https://livewire.test/api/ext/album', { headers: origin ? { origin } : {} });
    expect(extCors(req('https://xpui.app.spotify.com'))['access-control-allow-origin']).toBe('https://xpui.app.spotify.com');
    expect(extCors(req('https://evil.example'))).toEqual({});
    expect(extCors(req())).toEqual({});
  });
});

import { artistNames, looseKey, pickAlbum } from '../worker/spotify';

describe('matching albums on Spotify', () => {
  const c = (id: string, name: string, artists: string[], album_type = 'album') => ({ id, name, album_type, artists: artists.map(n => ({ name: n })) });
  it('lets curly quotes, commas and "&" go', () => {
    expect(looseKey('God’s Country')).toBe(looseKey("God's Country"));
    expect(pickAlbum([c('a', 'God Has Nothing To Do With This, Leave Him Out Of It', ['Backxwash'])], 'Backxwash', 'God Has Nothing to Do With This Leave Him Out of It')).toBe('a');
  });
  it('finds albums credited to two artists', () => {
    expect(artistNames('Cult of Luna & Julie Christmas')).toContain(looseKey('Cult of Luna'));
    expect(pickAlbum([c('m', 'Mariner', ['Cult of Luna', 'Julie Christmas'])], 'Cult of Luna & Julie Christmas', 'Mariner')).toBe('m');
    expect(pickAlbum([c('d', 'Da Lama Ao Caos', ['Chico Science & Nação Zumbi'])], 'Chico Science & Nação Zumbi', 'Da lama ao caos')).toBe('d');
    expect(pickAlbum([c('d', 'Da Lama Ao Caos', ['Chico Science', 'Nação Zumbi'])], 'Chico Science & Nação Zumbi', 'Da lama ao caos')).toBe('d');
  });
  it('prefers the album over a single and skips other bands', () => {
    expect(pickAlbum([c('s', 'Red', ['King Crimson'], 'single'), c('r', 'Red (Expanded Edition)', ['King Crimson']), c('x', 'Red', ['Taylor Swift'])], 'King Crimson', 'Red')).toBe('r');
  });
});
