import { describe, expect, it } from 'vitest';
import { aspectOf, justifyRows } from '../src/posterLayout';

const ids = (rows: { items: { id: number; r: number }[] }[]) => rows.map(r => r.items.map(i => i.id));
const make = (ratios: number[]) => ratios.map((r, id) => ({ id, r }));

describe('poster rows', () => {
  it('keeps the given order, left to right then top to bottom', () => {
    const rows = justifyRows(make([0.7, 0.8, 1, 0.7, 0.7, 1.4, 0.75]), i => i.r, 358, 12, 300);
    expect(ids(rows).flat()).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
  it('closes a row as soon as it fills the width at the target height', () => {
    // 0.68 + 0.81 at 300px tall is 447px wide, more than 358, so two to a row.
    expect(ids(justifyRows(make([0.68, 0.81, 1, 1.23]), i => i.r, 358, 12, 300))).toEqual([[0, 1], [2, 3]]);
  });
  it('puts very narrow posters three to a row and a wide one almost alone', () => {
    expect(ids(justifyRows(make([0.4, 0.4, 0.4, 3, 0.7]), i => i.r, 358, 12, 300))).toEqual([[0, 1, 2], [3], [4]]);
  });
  it('does not stretch an unfinished last row', () => {
    const rows = justifyRows(make([0.7, 0.7, 0.7]), i => i.r, 358, 12, 300);
    expect(rows.map(r => r.full)).toEqual([true, false]);
  });
  it('handles nothing, and sizes of zero', () => {
    expect(justifyRows([], () => 1, 358, 12, 300)).toEqual([]);
    expect(ids(justifyRows(make([0, 0]), i => i.r, 358, 12, 300))).toEqual([[0, 1]]);
  });
  it('reads a poster ratio, with a portrait fallback', () => {
    expect(aspectOf({ width: 800, height: 1000 })).toBe(0.8);
    expect(aspectOf({})).toBe(0.75);
  });
});
