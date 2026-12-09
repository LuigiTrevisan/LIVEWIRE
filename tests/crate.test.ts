import { describe, expect, it } from 'vitest';
import { crateLetters, fileUnder } from '../src/crate';
import { edgeColour, rightEdgeOf } from '../src/artFit';

describe('crate letters', () => {
  it('files bands as the list sorts them', () => {
    expect(fileUnder('Ólafur Arnalds')).toBe('O');
    expect(fileUnder('The Cure')).toBe('T');
    expect(fileUnder('3 Doors Down')).toBe('#');
    expect(fileUnder('坂本龍一')).toBe('#');
  });
  it('marks where each letter starts', () => {
    expect(crateLetters(['Alice in Chains', 'Alice in Chains', 'Black Sabbath', 'Candlemass', 'Electric Wizard']))
      .toEqual([{ letter: 'A', at: 0 }, { letter: 'B', at: 2 }, { letter: 'C', at: 3 }, { letter: 'E', at: 4 }]);
  });
  it('has no tabs when the albums are not filed by band', () => {
    expect(crateLetters(['Sleep', 'Alice in Chains', 'Saint Vitus'])).toBeNull();
  });
  it('lets "#" come back without dropping the tabs', () => {
    expect(crateLetters(['3 Doors Down', 'Anathema', '坂本龍一'])).toEqual([{ letter: '#', at: 0 }, { letter: 'A', at: 1 }]);
  });
});

describe('spine colour from the back edge', () => {
  const picture = (w: number, h: number, at: (x: number, y: number) => [number, number, number]) => {
    const d = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b] = at(x, y); d.set([r, g, b, 255], (y * w + x) * 4); }
    return d;
  };
  it('reads the colour along the right edge, not the artwork', () => {
    const px = picture(100, 100, x => (x >= 96 ? [200, 30, 40] : [10, 200, 10]));
    expect(edgeColour(px, 100, 100, 0.97, 1)).toBe('#c81e28');
  });
  it('ignores specks on the edge', () => {
    const px = picture(100, 100, (x, y) => (y % 10 === 0 ? [255, 255, 255] : [0, 0, 128]));
    expect(edgeColour(px, 100, 100, 0.97, 1)).toBe('#000080');
  });
  it('finds the edge inside a cut or a square crop', () => {
    expect(rightEdgeOf(1, [0.1, 0.9])[1]).toBeCloseTo(0.9);
    expect(rightEdgeOf(1.25)[1]).toBeCloseTo(0.9);
    expect(rightEdgeOf(1)[1]).toBe(1);
  });
});
