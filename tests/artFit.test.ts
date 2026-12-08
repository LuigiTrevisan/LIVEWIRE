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

import { detectTrayStrips } from '../src/artFit';

/** A tray card: art in the middle, with optional strips of paper (dark ink on white) at the edges. */
function card(w: number, h: number, strips: { left?: number; right?: number }, art: [number, number, number] = [200, 120, 20], paper: [number, number, number] = [240, 240, 236]) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const inL = strips.left !== undefined && x < strips.left, inR = strips.right !== undefined && x >= w - strips.right;
    const ink = (inL || inR) && x % 5 === 2 && y % 7 < 4;
    const c = inL || inR ? (ink ? [20, 20, 20] : paper) : art;
    d.set([c[0], c[1], c[2], 255], (y * w + x) * 4);
  }
  return d;
}

describe('detectTrayStrips', () => {
  it('finds a strip on each side of a tray card', () => {
    const r = detectTrayStrips(card(500, 390, { left: 20, right: 20 }), 500, 390)!;
    expect(r.inner[0]).toBeGreaterThan(0.035); expect(r.inner[0]).toBeLessThan(0.06);
    expect(r.inner[1]).toBeGreaterThan(0.94); expect(r.inner[1]).toBeLessThan(0.965);
    expect(r.spine![0]).toBeGreaterThan(0.94); expect(r.spine![1]).toBeLessThanOrEqual(1);
  });
  it('finds a single strip, and uses it as the spine', () => {
    const r = detectTrayStrips(card(500, 390, { right: 22 }), 500, 390)!;
    expect(r.inner[0]).toBe(0);
    expect(r.spine![0]).toBeGreaterThan(0.94);
  });
  it('finds nothing in plain artwork, in a square picture, or in a coloured strip', () => {
    expect(detectTrayStrips(card(500, 390, {}), 500, 390)).toBeNull();
    expect(detectTrayStrips(card(400, 400, { left: 20, right: 20 }), 400, 400)).toBeNull();
    expect(detectTrayStrips(card(500, 390, { right: 22 }, [30, 40, 60], [200, 110, 40]), 500, 390)).toBeNull();
  });
});

describe('spineFits with a crop', () => {
  it('judges the strip, not the whole card it was cut from', () => {
    expect(spineFits(1.28)).toBe(false);
    expect(spineFits(1.28, [0.96, 0.997])).toBe(true);
  });
});
