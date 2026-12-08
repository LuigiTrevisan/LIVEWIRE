import { describe, expect, it } from 'vitest';
import { discFits, fitBack, spineFits } from '../src/artFit';

describe('fitBack', () => {
  it('takes a square-ish back as it is', () => {
    expect(fitBack(1.0)).toEqual({});
    expect(fitBack(1.2)).toEqual({});
  });
  it('keeps the crop when the cut-out is square-ish (the left panel of a digipak spread)', () => {
    expect(fitBack(2.28, [0.005, 0.46])).toEqual({ crop: [0.005, 0.46] });
  });
  it('refuses a long strip of booklet pages even with a crop', () => {
    expect(fitBack(4.6, [0.005, 0.46])).toBeNull();
    expect(fitBack(4.6)).toBeNull();
  });
  it('falls back to the whole picture when the crop does not fit but the picture does', () => {
    expect(fitBack(1.0, [0.2, 0.4])).toEqual({});
  });
  it('refuses when the shape is not known', () => {
    expect(fitBack(null)).toBeNull();
    expect(fitBack(undefined)).toBeNull();
  });
});

describe('spineFits and discFits', () => {
  it('wants a tall thin spine and a square disc', () => {
    expect(spineFits(0.08)).toBe(true);
    expect(spineFits(12)).toBe(false);
    expect(spineFits(null)).toBe(false);
    expect(discFits(1)).toBe(true);
    expect(discFits(1.6)).toBe(false);
    expect(discFits(undefined)).toBe(false);
  });
});
