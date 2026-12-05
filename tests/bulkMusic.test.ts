import { describe, expect, it } from 'vitest';
import { MAX_BULK_ALBUMS, planBulkAlbums } from '../src/music';
import { MAX_PASTED_LINES, dupKey, parseAlbumLines, pickMatch } from '../src/bulkMusic';

describe('parsing a pasted list', () => {
  it('reads Band – Album with the usual separators, and ignores bullets, numbers, blanks and comments', () => {
    const { lines } = parseAlbumLines(`
      # my wishlist
      1. Sepultura – Roots
      - Mastodon - Leviathan
      * Alice in Chains: Dirt
      Tool | Ænima
      Fresno\tRedenção

      AC-DC - Back in Black
    `);
    expect(lines.map(l => [l.artist, l.title])).toEqual([
      ['Sepultura', 'Roots'], ['Mastodon', 'Leviathan'], ['Alice in Chains', 'Dirt'], ['Tool', 'Ænima'], ['Fresno', 'Redenção'], ['AC-DC', 'Back in Black'],
    ]);
  });
  it('keeps a band name with a hyphen or colon inside it whole when there is no album', () => {
    const { lines } = parseAlbumLines('AC-DC\nSlipknot\nMy Chemical Romance: The Black Parade');
    expect(lines.map(l => [l.artist, l.title])).toEqual([['AC-DC', null], ['Slipknot', null], ['My Chemical Romance', 'The Black Parade']]);
  });
  it('splits on the first separator only, so album titles may contain dashes', () => {
    expect(parseAlbumLines('Boris - Heavy Rocks - 2002').lines[0]).toMatchObject({ artist: 'Boris', title: 'Heavy Rocks - 2002' });
  });
  it('stops at the limit and says how many were left out', () => {
    const text = Array.from({ length: MAX_PASTED_LINES + 5 }, (_, i) => `Band ${i} - Album`).join('\n');
    const r = parseAlbumLines(text);
    expect(r.lines).toHaveLength(MAX_PASTED_LINES);
    expect(r.extra).toBe(5);
  });
});

describe('choosing the best match', () => {
  const results = [
    { mbid: '1', title: 'Roots Bloody Roots', artist: 'Sepultura' },
    { mbid: '2', title: 'Roots', artist: 'Sepultura' },
    { mbid: '3', title: 'Roots', artist: 'Some Tribute Band' },
  ];
  it('prefers the exact title by the same band', () => {
    expect(pickMatch({ artist: 'sepúltura', title: 'ROOTS' }, results)).toMatchObject({ confidence: 'exact', match: { mbid: '2' } });
  });
  it('falls back to a close title, flagged as such', () => {
    expect(pickMatch({ artist: 'Sepultura', title: 'Bloody Roots' }, results)).toMatchObject({ confidence: 'close', match: { mbid: '1' } });
  });
  it('never takes another band\'s album', () => {
    expect(pickMatch({ artist: 'Mastodon', title: 'Roots' }, results)).toEqual({ match: null, confidence: 'none' });
    expect(pickMatch({ artist: 'Sepultura', title: 'Chaos A.D.' }, results).confidence).toBe('none');
  });
  it('matches punctuation loosely and builds comparable duplicate keys', () => {
    expect(pickMatch({ artist: 'Alice in Chains', title: 'Jar of Flies' }, [{ mbid: '9', title: 'Jar of Flies', artist: 'Alice in Chains' }]).confidence).toBe('exact');
    expect(dupKey('Sepúltura', 'ROOTS')).toBe(dupKey('sepultura', 'roots'));
  });
});

describe('planning a batch of albums', () => {
  const have = [{ artist: 'Sepultura', title: 'Roots' }];
  it('keeps new albums, skips ones already in the library or repeated in the batch, and ignores invalid rows', () => {
    const r = planBulkAlbums([
      { artist: 'Sepultura', title: 'ROOTS', status: 'buy' },
      { artist: 'Sepultura', title: 'Chaos A.D.', status: 'buy', year: 1993 },
      { artist: 'sepúltura', title: 'chaos a.d.', status: 'buy' },
      { artist: '', title: 'No band', status: 'buy' },
      { artist: 'Tool', title: 'Ænima', status: 'nope' },
      'garbage',
    ], have);
    expect(r).toMatchObject({ ok: true, skipped: 5 });
    if (r.ok) expect(r.fields.map(f => [f.artist, f.title, f.status, f.year])).toEqual([['Sepultura', 'Chaos A.D.', 'buy', 1993]]);
  });
  it('refuses an empty or oversized batch', () => {
    expect(planBulkAlbums([], have)).toMatchObject({ ok: false });
    expect(planBulkAlbums('x', have)).toMatchObject({ ok: false });
    expect(planBulkAlbums(Array.from({ length: MAX_BULK_ALBUMS + 1 }, (_, i) => ({ artist: 'A', title: String(i) })), [])).toMatchObject({ ok: false });
  });
});
