import { describe, expect, it } from 'vitest';
import { applyTrayStrips, cleanArt, findAlbumArt, mergeArt, parseCaaListing, pickReleases } from '../src/caa';
import dirt from './fixtures/mb-dirt-releases.json';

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
    expect(out).toEqual({ back: 'https://coverartarchive.org/release/a/2-500.jpg', backRank: 1, spine: 'https://coverartarchive.org/release/a/3.jpg', disc: 'https://coverartarchive.org/release/a/4-500.jpg' });
  });
  it('uses a back-and-spine tray card whole, as a back, without guessing at a spine strip', () => {
    const out = parseCaaListing({ images: [img(['Back', 'Spine'], 'https://x.test/tray.jpg')] });
    expect(out).toEqual({ back: 'https://x.test/tray.jpg', backRank: 2 });
  });
  it('cuts the back from a whole digipak spread, never shows the front as the back, and does not guess the spine', () => {
    const out = parseCaaListing({ images: [img(['Front', 'Back', 'Spine'], 'https://x.test/spread.jpg', { '500': 'https://x.test/s500.jpg', '1200': 'https://x.test/s1200.jpg' })] });
    expect(out.backRank).toBe(3);
    expect(out.back).toBe('https://x.test/s1200.jpg');
    expect(out.backCrop![0]).toBeLessThan(0.05);
    expect(out.backCrop![1]).toBeLessThan(0.5);
    expect(out.spine).toBeUndefined();
  });
  it('never takes a scanned booklet for a back cover, even when it is also tagged as one', () => {
    expect(parseCaaListing({ images: [img(['Booklet', 'Back', 'Spine'], 'https://x.test/booklet.jpg'), img(['Back', 'Spine'], 'https://x.test/tray.jpg')] }))
      .toEqual({ back: 'https://x.test/tray.jpg', backRank: 2 });
    expect(parseCaaListing({ images: [img(['Booklet', 'Medium'], 'https://x.test/b.jpg')] })).toEqual({});
  });
  it('prefers a clean back and a lone spine over anything cut from a shared picture, wherever they appear', () => {
    const out = parseCaaListing({ images: [
      img(['Front', 'Back', 'Spine'], 'https://x.test/spread.jpg'),
      img(['Back', 'Spine'], 'https://x.test/tray.jpg'),
      img(['Back'], 'https://x.test/back.jpg'),
      img(['Spine'], 'https://x.test/spine.jpg'),
    ] });
    expect(out).toEqual({ back: 'https://x.test/back.jpg', backRank: 1, spine: 'https://x.test/spine.jpg' });
  });
  it('ignores a plain front, inner views and trays on their own', () => {
    expect(parseCaaListing({ images: [img(['Front'], 'https://x.test/f.jpg'), img(['Other', 'Tray'], 'https://x.test/t.jpg'), img(['Booklet'], 'https://x.test/bk.jpg')] })).toEqual({});
  });
  it('keeps the first of each kind and ignores odd entries', () => {
    const out = parseCaaListing({ images: [img(['Back'], 'https://x.test/1.jpg'), img(['Back'], 'https://x.test/2.jpg'), { types: 'Back' }, null, img(['Medium'], 'javascript:alert(1)')] });
    expect(out).toEqual({ back: 'https://x.test/1.jpg', backRank: 1 });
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
    expect(mergeArt([{ back: 'a' }, { back: 'b', disc: 'd' }])).toEqual({ back: 'a', backRank: 1, disc: 'd' });
  });
  it('lets a cleaner back from a later release replace one cut from a spread', () => {
    const out = mergeArt([{ back: 'spread', backCrop: [0, 0.484], backRank: 3 }, { back: 'clean', backRank: 1 }]);
    expect(out).toEqual({ back: 'clean', backRank: 1 });
  });
});

describe('cleanArt', () => {
  it('keeps good links, crops and ranks and drops the rest', () => {
    expect(cleanArt({ back: 'https://x.test/b.jpg', backCrop: [0, 0.5], backRank: 3, spine: 'http://x.test/s.jpg', disc: 'https://x.test/d.jpg' }))
      .toEqual({ back: 'https://x.test/b.jpg', backCrop: [0, 0.5], backRank: 3, disc: 'https://x.test/d.jpg' });
  });
  it('rejects crops that are backwards or out of range, and links that could break out of a style', () => {
    expect(cleanArt({ back: 'https://x.test/b.jpg', backCrop: [0.6, 0.2] })).toEqual({ back: 'https://x.test/b.jpg' });
    expect(cleanArt({ back: 'https://x.test/b.jpg', backCrop: [0, 2] })).toEqual({ back: 'https://x.test/b.jpg' });
    expect(cleanArt({ back: 'https://x.test/a")b.jpg' })).toEqual({});
    expect(cleanArt(null)).toEqual({});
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
    expect(art).toEqual({ back: 'https://x.test/b.jpg', backRank: 1, disc: 'https://x.test/m.jpg' });
    expect(asked).toHaveLength(2);
  });
  it('keeps looking on the next release for what is missing', async () => {
    const get = async (u: string) => u.includes('release-group') ? group : u.endsWith(id(1)) ? { images: [img(['Back'], 'https://x.test/b.jpg')] } : { images: [img(['Medium'], 'https://x.test/m.jpg')] };
    expect(await findAlbumArt(id(9), null, get)).toEqual({ back: 'https://x.test/b.jpg', backRank: 1, disc: 'https://x.test/m.jpg' });
  });
  it('keeps looking for a clean back when the first release only has a spread', async () => {
    const get = async (u: string) => u.includes('release-group') ? group : u.endsWith(id(1))
      ? { images: [img(['Front', 'Back', 'Spine'], 'https://x.test/spread.jpg'), img(['Medium'], 'https://x.test/m.jpg')] }
      : { images: [img(['Back'], 'https://x.test/clean.jpg')] };
    const art = await findAlbumArt(id(9), null, get);
    expect(art.back).toBe('https://x.test/clean.jpg');
    expect(art.disc).toBe('https://x.test/m.jpg');
  });
  it('returns an empty set when the releases have no artwork', async () => {
    const get = async (u: string) => (u.includes('release-group') ? group : { images: [] });
    expect(await findAlbumArt(id(9), null, get)).toEqual({});
  });
  it('fails, so nothing is remembered, when none of the releases can be read', async () => {
    const get = async (u: string) => (u.includes('release-group') ? group : null);
    await expect(findAlbumArt(id(9), null, get)).rejects.toThrow(/Cover Art Archive/);
  });
  it('fails, so nothing is remembered, when MusicBrainz does not answer', async () => {
    await expect(findAlbumArt(id(9), null, async () => null)).rejects.toThrow();
  });
});

describe('real MusicBrainz data for Dirt (19 releases)', () => {
  it('prefers the releases that have a back cover and the most pictures', () => {
    const picked = pickReleases(dirt, null);
    expect(picked).toHaveLength(3);
    const byId = new Map((dirt.releases as { id: string; 'cover-art-archive': { back: boolean } }[]).map(r => [r.id, r]));
    for (const p of picked) expect(byId.get(p)!['cover-art-archive'].back).toBe(true);
  });
  it('puts the release with a matching barcode first', () => {
    expect(pickReleases(dirt, '074645247526')[0]).toBe('a3b8b872-0b2c-3824-bffa-a2dddb6f6760');
  });
});

describe('applyTrayStrips', () => {
  const tray = { back: 'https://x.test/tray.jpg', backRank: 2 as const };
  it('cuts the back between the strips and takes the spine from the strip', () => {
    expect(applyTrayStrips(tray, { inner: [0.05, 0.95], spine: [0.96, 0.997] }))
      .toEqual({ ...tray, backCrop: [0.05, 0.95], spine: tray.back, spineCrop: [0.96, 0.997] });
  });
  it('leaves a card alone when no strips were found, and never touches a clean back', () => {
    expect(applyTrayStrips(tray, null)).toEqual(tray);
    expect(applyTrayStrips({ back: 'https://x.test/b.jpg', backRank: 1 }, { inner: [0.05, 0.95] })).toEqual({ back: 'https://x.test/b.jpg', backRank: 1 });
  });
  it('keeps a standalone spine when there is one', () => {
    const out = applyTrayStrips({ ...tray, spine: 'https://x.test/s.jpg' }, { inner: [0.05, 0.95], spine: [0.96, 0.99] });
    expect(out.spine).toBe('https://x.test/s.jpg');
    expect(out.spineCrop).toBeUndefined();
  });
  it('keeps the strip crop when stored art is read back', () => {
    expect(cleanArt({ back: 'https://x.test/t.jpg', backRank: 2, spine: 'https://x.test/t.jpg', spineCrop: [0.96, 0.99] }).spineCrop).toEqual([0.96, 0.99]);
  });
});
