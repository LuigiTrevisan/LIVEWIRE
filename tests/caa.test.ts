import { describe, expect, it } from 'vitest';
import { findAlbumArt, mergeArt, parseCaaListing, pickReleases } from '../src/caa';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const img = (types: string[], url: string, thumbs?: Record<string, string>) => ({ types, image: url, thumbnails: thumbs ?? {} });

describe('parseCaaListing', () => {
  it('finds back, spine and disc, using the 500px picture when there is one', () => {
    const out = parseCaaListing({ images: [
      img(['Front'], 'http://coverartarchive.org/release/a/1.jpg'),
      img(['Back'], 'http://coverartarchive.org/release/a/2.jpg', { '500': 'http://coverartarchive.org/release/a/2-500.jpg' }),
      img(['Spine'], 'http://coverartarchive.org/release/a/3.jpg'),
      img(['Medium'], 'http://coverartarchive.org/release/a/4.jpg', { large: 'http://coverartarchive.org/release/a/4-500.jpg' }),
    ] });
    expect(out).toEqual({ back: 'https://coverartarchive.org/release/a/2-500.jpg', spine: 'https://coverartarchive.org/release/a/3.jpg', disc: 'https://coverartarchive.org/release/a/4-500.jpg' });
  });
  it('treats a picture of back and spine together as a back cover only', () => {
    expect(parseCaaListing({ images: [img(['Back', 'Spine'], 'https://x.test/b.jpg')] })).toEqual({ back: 'https://x.test/b.jpg' });
  });
  it('keeps the first of each kind and ignores odd entries', () => {
    const out = parseCaaListing({ images: [img(['Back'], 'https://x.test/1.jpg'), img(['Back'], 'https://x.test/2.jpg'), { types: 'Back' }, null, img(['Medium'], 'javascript:alert(1)')] });
    expect(out).toEqual({ back: 'https://x.test/1.jpg' });
  });
  it('copes with garbage', () => {
    expect(parseCaaListing(null)).toEqual({});
    expect(parseCaaListing({ images: 'no' })).toEqual({});
  });
});

describe('pickReleases', () => {
  const group = { releases: [
    { id: id(1), status: 'Official', date: '1999', 'cover-art-archive': { artwork: true, back: false, count: 1 } },
    { id: id(2), status: 'Official', date: '2005', 'cover-art-archive': { artwork: true, back: true, count: 5 } },
    { id: id(3), status: 'Official', date: '2001', barcode: '0 12345 67890 5', 'cover-art-archive': { artwork: true, back: false, count: 2 } },
    { id: id(4), status: 'Bootleg', date: '2000', 'cover-art-archive': { artwork: false, back: false, count: 0 } },
    { id: 'not-an-id', 'cover-art-archive': { artwork: true, back: true, count: 9 } },
  ] };
  it('prefers releases with a back cover and plenty of artwork, and skips ones with none', () => {
    expect(pickReleases(group)).toEqual([id(2), id(3), id(1)]);
  });
  it('puts the release with your barcode first', () => {
    expect(pickReleases(group, '012345678905')[0]).toBe(id(3));
  });
  it('still returns releases when MusicBrainz sends no artwork summary', () => {
    const bare = { releases: [{ id: id(7), status: 'Official', date: '2003' }, { id: id(8), status: 'Official', date: '1998' }] };
    expect(pickReleases(bare)).toEqual([id(8), id(7)]);
  });
  it('limits the number of candidates', () => {
    expect(pickReleases(group, null, 1)).toHaveLength(1);
  });
});

describe('mergeArt', () => {
  it('fills gaps from later releases without overwriting earlier finds', () => {
    expect(mergeArt([{ back: 'a' }, { back: 'b', disc: 'd' }])).toEqual({ back: 'a', disc: 'd' });
  });
});

describe('findAlbumArt', () => {
  const group = { releases: [
    { id: id(1), date: '2000', 'cover-art-archive': { artwork: true, back: true, count: 3 } },
    { id: id(2), date: '2001', 'cover-art-archive': { artwork: true, back: true, count: 2 } },
  ] };
  it('stops once it has a back cover and a disc', async () => {
    const asked: string[] = [];
    const get = async (u: string) => { asked.push(u); return u.includes('release-group') ? group : { images: [img(['Back'], 'https://x.test/b.jpg'), img(['Medium'], 'https://x.test/m.jpg')] }; };
    const art = await findAlbumArt(id(9), null, get);
    expect(art).toEqual({ back: 'https://x.test/b.jpg', disc: 'https://x.test/m.jpg' });
    expect(asked).toHaveLength(2);
  });
  it('keeps looking on the next release for what is missing', async () => {
    const get = async (u: string) => u.includes('release-group') ? group : u.endsWith(id(1)) ? { images: [img(['Back'], 'https://x.test/b.jpg')] } : { images: [img(['Medium'], 'https://x.test/m.jpg')] };
    expect(await findAlbumArt(id(9), null, get)).toEqual({ back: 'https://x.test/b.jpg', disc: 'https://x.test/m.jpg' });
  });
  it('returns an empty set when there is no artwork anywhere', async () => {
    const get = async (u: string) => (u.includes('release-group') ? group : null);
    expect(await findAlbumArt(id(9), null, get)).toEqual({});
  });
  it('fails, so nothing is remembered, when MusicBrainz does not answer', async () => {
    await expect(findAlbumArt(id(9), null, async () => null)).rejects.toThrow();
  });
});
