import { describe, expect, it } from 'vitest';
import { buildPatches, tierOf } from '../src/jacket';
import type { Album, Artist, ConcertEvent } from '../src/types';

const artist = (id: string, name: string): Artist => ({ id, name, genre: '', status: 'want', priority: 3 });
const cd = (id: string, who: string, status: Album['status'] = 'owned'): Album => ({ id, artist: who, title: id, status });
const show = (id: string, artist_id: string, ticket_status: ConcertEvent['ticket_status']): ConcertEvent => ({ id, artist_id, ticket_status } as ConcertEvent);

describe('buildPatches', () => {
  const artists = [artist('1', 'Tool'), artist('2', 'Alice in Chains'), artist('3', 'Opeth')];
  const albums = [cd('a', 'Tool'), cd('b', 'Tool'), cd('c', 'alice in chains'), cd('d', 'Emperor'), cd('e', 'Opeth', 'buy'), cd('f', 'Pantera', 'heard')];
  const events = [show('s1', '2', 'attended'), show('s2', '2', 'attended'), show('s3', '3', 'attended'), show('s4', '1', 'purchased')];
  const out = buildPatches(artists, albums, events).shown;

  it('never makes a patch for a compilation', () => {
    expect(buildPatches([], [cd('v', 'Various Artists'), cd('w', 'Tool')], []).shown.map(p => p.name)).toEqual(['Tool']);
  });
  it('leaves hidden bands off and lets the next one move up a size', () => {
    const r = buildPatches(artists, albums, events, new Set(['alice in chains']));
    expect(r.hidden.map(p => p.name)).toEqual(['Alice in Chains']);
    expect(r.shown.map(p => [p.name, p.tier])).toEqual([['Opeth', 'hero'], ['Tool', 'large'], ['Emperor', 'large']]);
  });
  it('has a patch for bands with a CD or a show, and none for bands only wanted or heard', () => {
    expect(out.map(p => p.name).sort()).toEqual(['Alice in Chains', 'Emperor', 'Opeth', 'Tool']);
  });
  it('counts a night out as two CDs and sorts the biggest first, then by name', () => {
    expect(out.map(p => [p.name, p.weight])).toEqual([['Alice in Chains', 5], ['Opeth', 2], ['Tool', 2], ['Emperor', 1]]);
  });
  it('merges a band and its CDs even when spelled differently', () => {
    const alice = out.find(p => p.name === 'Alice in Chains')!;
    expect([alice.cds, alice.shows]).toEqual([1, 2]);
    expect(alice.artist?.id).toBe('2');
  });
  it('keeps the album of a band that is not in the list, so it can still be opened', () => {
    const e = out.find(p => p.name === 'Emperor')!;
    expect(e.artist).toBeUndefined();
    expect(e.album?.id).toBe('d');
  });
  it('does not count a ticket that was only bought', () => {
    expect(out.find(p => p.name === 'Tool')!.shows).toBe(0);
  });
});

describe('tierOf', () => {
  it('gives one hero patch, four large, nine medium and the rest small', () => {
    const tiers = Array.from({ length: 20 }, (_, i) => tierOf(i));
    expect(tiers.filter(t => t === 'hero')).toHaveLength(1);
    expect(tiers.filter(t => t === 'large')).toHaveLength(4);
    expect(tiers.filter(t => t === 'medium')).toHaveLength(9);
    expect(tiers.filter(t => t === 'small')).toHaveLength(6);
  });
});
