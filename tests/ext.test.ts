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
