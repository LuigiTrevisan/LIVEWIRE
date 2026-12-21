import { describe, expect, it } from 'vitest';
import { contrast, extractPalette, groundHue, isPalette, onColour, paletteOf, parsePalette, posterTokens, showDayPalette, withAccent } from '../src/posterPalette';

/** A made-up poster: stripes of flat colour, left to right. */
function image(stripes: [number, number, number][], w = 60, h = 80) {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = stripes[Math.min(stripes.length - 1, Math.floor((x / w) * stripes.length))];
    const i = (y * w + x) * 4;
    out[i] = c[0]; out[i + 1] = c[1]; out[i + 2] = c[2]; out[i + 3] = 255;
  }
  return { data: out, w, h };
}

describe('extractPalette', () => {
  it('takes the loud colour as the accent and keeps text readable on it', () => {
    const { data, w, h } = image([[20, 10, 12], [232, 101, 37], [20, 10, 12], [250, 246, 73], [240, 236, 226]]);
    const p = extractPalette(data, w, h)!;
    expect(p.accent).toMatch(/^#/);
    expect(contrast(p.on, p.accent)).toBeGreaterThanOrEqual(4.5);
    expect(p.auto).toBe(true);
  });

  it('never returns a second colour that disappears into the deep colour', () => {
    // A dusty poster: a gold, a maroon and a near-black maroon only.
    const { data, w, h } = image([[171, 113, 38], [67, 23, 36], [220, 200, 178], [104, 63, 69]]);
    const p = extractPalette(data, w, h)!;
    expect(contrast(p.second, p.deep)).toBeGreaterThanOrEqual(3);
    expect(p.second).not.toBe(p.deep);
  });

  it('falls back to a light colour when every other colour is too dark', () => {
    const { data, w, h } = image([[123, 19, 124], [22, 8, 25], [48, 14, 48], [212, 146, 60]]);
    const p = extractPalette(data, w, h)!;
    expect(contrast(p.second, p.deep)).toBeGreaterThanOrEqual(3);
  });

  it('lifts a muddy accent instead of returning grey', () => {
    const { data, w, h } = image([[120, 110, 100], [125, 112, 108], [30, 25, 24], [118, 108, 104]]);
    const p = extractPalette(data, w, h)!;
    expect(p.deep).toMatch(/^#/);
    expect(contrast(p.on, p.accent)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps the deep colour dark enough to sit behind text', () => {
    const { data, w, h } = image([[200, 200, 60], [90, 90, 120], [210, 210, 210]]);
    const p = extractPalette(data, w, h)!;
    expect(contrast('#ffffff', p.deep)).toBeGreaterThan(8);
  });

  it('gives up on an image that is nearly all transparent', () => {
    const data = new Uint8ClampedArray(60 * 80 * 4);
    expect(extractPalette(data, 60, 80)).toBeNull();
  });

  it('gives the same answer every time', () => {
    const { data, w, h } = image([[20, 10, 12], [232, 101, 37], [250, 246, 73]]);
    expect(extractPalette(data, w, h)).toEqual(extractPalette(data, w, h));
  });
});

describe('withAccent', () => {
  const base = extractPalette(...(() => { const i = image([[20, 10, 12], [232, 101, 37], [250, 246, 73], [240, 236, 226]]); return [i.data, i.w, i.h] as const; })())!;
  it('uses the picked colour, marks the palette as hand-picked and keeps text readable', () => {
    const p = withAccent(base, '#1f3a93');
    expect(p.auto).toBe(false);
    expect(contrast(p.on, p.accent)).toBeGreaterThanOrEqual(4.5);
    expect(p.swatches).toEqual(base.swatches);
    expect(contrast(p.second, p.deep)).toBeGreaterThanOrEqual(3);
  });
  it('nudges a colour that would make unreadable text', () => {
    const p = withAccent(base, '#808080');
    expect(contrast(p.on, p.accent)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('palette parsing', () => {
  const good = { accent: '#E86525', second: '#faf649', deep: '#2a1716', on: '#111111', swatches: ['#2a1716'], auto: true };
  it('accepts a good palette and lowercases it', () => {
    expect(parsePalette(JSON.stringify(good))!.accent).toBe('#e86525');
    expect(isPalette(good)).toBe(true);
  });
  it('rejects anything that is not six-digit hex colours', () => {
    expect(parsePalette({ ...good, accent: 'red' })).toBeNull();
    expect(parsePalette({ ...good, deep: 'url(x)' })).toBeNull();
    expect(parsePalette('not json')).toBeNull();
    expect(parsePalette(null)).toBeNull();
    expect(parsePalette({ ...good, swatches: ['#12345'] })).toBeNull();
  });
  it('onColour picks black or white', () => {
    expect(onColour('#f8c718')).toBe('#111111');
    expect(onColour('#1f3a93')).toBe('#ffffff');
  });
  it('a night shares the first palette found', () => {
    const p = parsePalette(good)!;
    expect(paletteOf([{ palette: null }, { palette: p }])).toBe(p);
    expect(paletteOf([{}, { palette: null }])).toBeNull();
  });
});

describe('posterTokens', () => {
  const posters: [string, [number, number, number][]][] = [
    ['orange on near-black', [[20, 10, 12], [232, 101, 37], [250, 246, 73], [240, 236, 226]]],
    ['purple and gold', [[123, 19, 124], [22, 8, 25], [48, 14, 48], [212, 146, 60]]],
    ['muddy greys', [[120, 110, 100], [125, 112, 108], [30, 25, 24], [118, 108, 104]]],
    ['dusty gold', [[171, 113, 38], [67, 23, 36], [220, 200, 178], [104, 63, 69]]],
  ];
  for (const [name, stripes] of posters) {
    it(`keeps text and accents readable: ${name}`, () => {
      const i = image(stripes);
      const tk = posterTokens(extractPalette(i.data, i.w, i.h)!);
      expect(contrast(tk['--bone'], tk['--black'])).toBeGreaterThan(12);
      expect(contrast(tk['--bone-dim'], tk['--black'])).toBeGreaterThan(7);
      expect(contrast(tk['--muted'], tk['--black'])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(tk['--accent-text'], tk['--black'])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(tk['--second'], tk['--black'])).toBeGreaterThanOrEqual(3);
      expect(contrast(tk['--cool'], tk['--black'])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(tk['--on-accent'], tk['--accent'])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(tk['--hero-a'], tk['--accent'])).toBeGreaterThanOrEqual(4.5);
      for (const v of Object.values(tk)) expect(v).toMatch(/^#[0-9a-f]{6}$/);
    });
  }
  it('keeps the page dark and the surfaces stepping up', () => {
    const tk = posterTokens({ accent: '#e86525', second: '#faf649', deep: '#2a1716', on: '#111111' });
    const l = (h: string) => contrast(h, '#000000');
    expect(l(tk['--black'])).toBeLessThan(l(tk['--well']) + 0.01);
    expect(l(tk['--panel'])).toBeLessThan(l(tk['--panel-raised']));
  });
});

describe('showDayPalette', () => {
  const pal = parsePalette({ accent: '#e86525', second: '#faf649', deep: '#2a1716', on: '#111111' })!;
  const ev = (o: object) => ({ id: 'a', night_id: null, event_date: '2026-12-12', ticket_status: 'purchased' as const, palette: null, ...o });
  it('is the palette of a show dated today', () => {
    expect(showDayPalette([ev({ palette: pal })], '2026-12-12')).toBe(pal);
  });
  it('is nothing on a day without a show', () => {
    expect(showDayPalette([ev({ palette: pal })], '2026-12-13')).toBeNull();
  });
  it('ignores a show that is only wished for', () => {
    expect(showDayPalette([ev({ palette: pal, ticket_status: 'none' })], '2026-12-12')).toBeNull();
  });
  it('finds the palette from any band on the night', () => {
    const rows = [ev({ id: 'a', night_id: 'n' }), ev({ id: 'b', night_id: 'n', palette: pal })];
    expect(showDayPalette(rows, '2026-12-12')).toBe(pal);
  });
  it('is nothing when the show has no poster colours yet', () => {
    expect(showDayPalette([ev({})], '2026-12-12')).toBeNull();
  });
});

describe('groundHue', () => {
  it('follows the colours the poster is made of, not a cast in its darkest pixel', () => {
    // Linkin Park, From Zero: blues and a purple, with a near-black that reads faintly green.
    const lp = { accent: '#6896c3', second: '#a45b9d', deep: '#05150d', on: '#111111',
      swatches: ['#05150d', '#202d37', '#3d445c', '#4b6b86', '#f5f9fc', '#7596b6', '#b2bfde', '#a45b9d'] };
    const h = groundHue(lp);
    expect(h).toBeGreaterThan(190);
    expect(h).toBeLessThan(250);
    // Judas Priest, Invincible Shield: the dark purple is the poster's own colour, and stays.
    const im = { accent: '#e5ac46', second: '#d67cc8', deep: '#180819', on: '#111111',
      swatches: ['#180819', '#340e38', '#71302b', '#5e4b64', '#b36b7a', '#d67cc8', '#710d74', '#e5ac46'] };
    expect(groundHue(im)).toBeGreaterThan(270);
    expect(groundHue(im)).toBeLessThan(320);
  });
});
