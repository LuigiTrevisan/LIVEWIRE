import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_THEME, isTheme, THEMES, THEME_BAR, THEME_NAME, THEME_SWATCH } from '../src/themes';

const css = readFileSync(join(__dirname, '..', 'src', 'styles.css'), 'utf8');
const html = readFileSync(join(__dirname, '..', 'index.html'), 'utf8');

describe('palettes', () => {
  it('defaults to a known palette and rejects unknown names', () => {
    expect(isTheme(DEFAULT_THEME)).toBe(true);
    expect(isTheme('neon')).toBe(false);
    expect(isTheme(null)).toBe(false);
  });
  it('describes every palette in the switcher and the browser bar', () => {
    for (const t of THEMES) {
      expect(THEME_NAME[t]).toBeTruthy();
      expect(THEME_SWATCH[t]).toHaveLength(3);
      expect(THEME_BAR[t]).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
  it('has a stylesheet block for every non-default palette', () => {
    for (const t of THEMES.filter(x => x !== DEFAULT_THEME)) expect(css).toContain(`:root[data-theme='${t}']`);
  });
  it('keeps the no-flash script in index.html in step with the palette list', () => {
    for (const t of THEMES) expect(html).toContain(`'${t}'`);
  });
});
