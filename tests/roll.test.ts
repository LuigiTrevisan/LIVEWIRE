import { describe, expect, it } from 'vitest';
import { drawFortunes, poolOf, spellOut } from '../src/roll';
import type { Album } from '../src/types';

const album = (id: string, status: Album['status']): Album => ({ id, artist: 'A', title: id, status });
const mine = [album('a', 'owned'), album('b', 'owned'), album('c', 'listen'), album('d', 'heard'), album('e', 'buy')];

describe('poolOf', () => {
  it('takes one pile at a time', () => {
    expect(poolOf(mine, 'owned').map(a => a.id)).toEqual(['a', 'b']);
    expect(poolOf(mine, 'listen').map(a => a.id)).toEqual(['c']);
    expect(poolOf(mine, 'heard').map(a => a.id)).toEqual(['d']);
  });
  it('lets "anything" cover all but the shopping list', () => {
    expect(poolOf(mine, 'any').map(a => a.id)).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('drawFortunes', () => {
  const rnd = (() => { let s = 7; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();
  it('draws eight different ones when there are enough', () => {
    const out = drawFortunes(Array.from({ length: 20 }, (_, i) => i), 8, rnd);
    expect(out).toHaveLength(8);
    expect(new Set(out).size).toBe(8);
  });
  it('uses every one before repeating when the pile is small', () => {
    const out = drawFortunes(['x', 'y', 'z'], 8, rnd);
    expect(out).toHaveLength(8);
    for (const k of ['x', 'y', 'z']) expect(out.filter(v => v === k).length).toBeGreaterThanOrEqual(2);
    expect(new Set(out.slice(0, 3)).size).toBe(3);
  });
  it('draws nothing from an empty pile', () => {
    expect(drawFortunes([], 8)).toEqual([]);
  });
});

describe('spellOut', () => {
  it('spells the letters only, in any language', () => {
    expect(spellOut('Collection')).toHaveLength(10);
    expect(spellOut('Para ouvir')).toHaveLength(9);
    expect(spellOut('Coleção')).toEqual(['C', 'o', 'l', 'e', 'ç', 'ã', 'o']);
  });
});
