import { afterEach, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getLang, setLang, t, tn } from '../src/i18n';
import { pt } from '../src/locales/pt';
import { countdown, dateParts, fmtDate, statusLabel } from '../src/format';
import { ROLE_LABEL, SHOW_TYPES } from '../src/nights';

afterEach(() => setLang('en'));

/** Every English phrase passed to t(), tn() or rich() in the source (string literals only). */
function sourceKeys(): Set<string> {
  const dir = join(__dirname, '..', 'src');
  const keys = new Set<string>();
  const lit = String.raw`(?:'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)")`;
  const single = new RegExp(String.raw`(?<![\w.])(?:t|rich)\(\s*${lit}`, 'g');
  const plural = new RegExp(String.raw`(?<![\w.])tn\([^,]+,\s*${lit}\s*,\s*${lit}`, 'g');
  const unescape = (x: string) => x.replace(/\\(['"\\])/g, '$1');
  for (const f of readdirSync(dir).filter(x => /\.tsx?$/.test(x))) {
    const text = readFileSync(join(dir, f), 'utf8');
    for (const m of text.matchAll(single)) keys.add(unescape(m[1] ?? m[2]));
    for (const m of text.matchAll(plural)) { keys.add(unescape(m[1] ?? m[2])); keys.add(unescape(m[3] ?? m[4])); }
  }
  return keys;
}

const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();

describe('portuguese dictionary', () => {
  it('has a translation for every phrase used in the app', () => {
    expect(sourceKeys().size).toBeGreaterThan(300); // the scan itself works
    const missing = [...sourceKeys()].filter(k => !(k in pt));
    expect(missing).toEqual([]);
  });

  it('keeps placeholders and **bold** markers intact', () => {
    for (const [en, p] of Object.entries(pt)) {
      expect(vars(p), en).toEqual(vars(en));
      expect(p.split('**').length, en).toBe(en.split('**').length);
    }
  });

  it('has no entry that is never used (typos in keys)', () => {
    const used = sourceKeys();
    const server = new Set(['Undated', 'Unclassified', 'Unauthorized. Sign in through the private application gateway.', 'Invalid status.', 'No editable fields supplied.', 'Choose an artist.', 'Date must be in YYYY-MM-DD format.', 'Ticket price must be a valid number.', 'Ticket price cannot be negative.', 'Ticket URL must start with http:// or https://.', 'Setlist URL must start with http:// or https://.', 'Invalid ticket status.', 'URL must start with http:// or https://.', 'File required.', 'Posters can be up to 40 MB.', 'A small preview image is required with every poster.', 'No preview for this file.', 'File missing from storage.', 'Not found.', 'Invalid album list.', 'Year must be a valid year.', 'Price must be a number.', 'Price cannot be negative.', 'Link must start with http:// or https://.', 'Invalid album reference.', 'Music lookup is busy. Try again in a moment.', 'Nothing to add.', 'Too many albums at once.', 'This cover image is not valid.', 'Invalid setlist.', 'Too many songs in this setlist.', 'Both a band and a date are needed to look up a setlist.', 'A band is needed to look up its recent shows.', 'Setlist lookup is not set up yet.', 'Setlist.fm is busy. Try again in a moment.', 'Pick files that belong to this show.', 'Request body must be valid JSON.', 'Something went wrong on the server. Try again.']);
    expect(Object.keys(pt).filter(k => !used.has(k) && !server.has(k))).toEqual([]);
  });
});

describe('translating', () => {
  it('returns English by default and falls back when a phrase is unknown', () => {
    expect(getLang()).toBe('en');
    expect(t('Log a show')).toBe('Log a show');
    setLang('pt');
    expect(t('Log a show')).toBe('Registrar show');
    expect(t('Some phrase nobody translated')).toBe('Some phrase nobody translated');
  });

  it('fills placeholders and picks singular or plural', () => {
    setLang('pt');
    expect(t('{name} deleted.', { name: 'Boris' })).toBe('Boris excluída.');
    expect(tn(1, '{n} band', '{n} bands')).toBe('1 banda');
    expect(tn(3, '{n} band', '{n} bands')).toBe('3 bandas');
    setLang('en');
    expect(tn(1, '{n} band', '{n} bands')).toBe('1 band');
  });

  it('formats dates, countdowns and labels in the chosen language', () => {
    expect(fmtDate('2026-03-12')).toBe('Mar 12, 2026');
    expect(countdown('2026-03-15', '2026-03-12')).toBe('in 3 days');
    setLang('pt');
    expect(fmtDate('2026-03-12')).toMatch(/12 de mar\.? de 2026/);
    expect(dateParts('2026-03-12').month).toBe('MAR');
    expect(countdown('2026-03-15', '2026-03-12')).toBe('em 3 dias');
    expect(countdown('2026-03-12', '2026-03-12')).toBe('Hoje à noite');
    expect(countdown('2026-03-11', '2026-03-12')).toBe('Ontem');
    expect(statusLabel.attended).toBe('Já vistas');
    expect(ROLE_LABEL.opener).toBe('Abertura');
    expect(SHOW_TYPES[0].label).toBe('Headliner + abertura');
  });
});
