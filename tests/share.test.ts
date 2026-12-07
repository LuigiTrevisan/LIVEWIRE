import { describe, expect, it } from 'vitest';
import {
  isShareExpired, isShareToken, makeShareToken, renderSharePage, renderUnavailablePage,
  shareExpiry, shareLang, shareLastDay,
} from '../src/share';
import type { SharePageData } from '../src/share';

const at = (s: string) => new Date(s);

describe('when a link expires', () => {
  it('lasts to the end of the day after the show, in Brazil time', () => {
    // show on the 12th: works through the 13th, so it ends at the start of the 14th (03:00 UTC)
    expect(shareExpiry('2026-12-12', at('2026-12-06T12:00:00Z'))).toBe('2026-12-14T03:00:00.000Z');
    expect(shareLastDay('2026-12-14T03:00:00.000Z')).toBe('2026-12-13');
  });

  it('gives a week when the show has no date or is already over', () => {
    expect(shareExpiry(null, at('2026-12-06T12:00:00Z'))).toBe('2026-12-13T12:00:00.000Z');
    expect(shareExpiry('2026-11-01', at('2026-12-06T12:00:00Z'))).toBe('2026-12-13T12:00:00.000Z');
    expect(shareExpiry('not a date', at('2026-12-06T12:00:00Z'))).toBe('2026-12-13T12:00:00.000Z');
  });

  it('never gives less than a day', () => {
    // late on the day after the show there is under a day left, so it falls back to a week
    expect(shareExpiry('2026-12-06', at('2026-12-07T23:00:00-03:00'))).toBe(new Date(at('2026-12-07T23:00:00-03:00').getTime() + 7 * 86_400_000).toISOString());
    expect(shareExpiry('2026-12-06', at('2026-12-06T20:00:00-03:00'))).toBe('2026-12-08T03:00:00.000Z');
  });

  it('knows when a link has run out', () => {
    expect(isShareExpired('2026-12-14T03:00:00.000Z', at('2026-12-14T02:59:59Z'))).toBe(false);
    expect(isShareExpired('2026-12-14T03:00:00.000Z', at('2026-12-14T03:00:00Z'))).toBe(true);
    expect(isShareExpired('garbage', at('2026-12-14T03:00:00Z'))).toBe(true);
  });
});

describe('tokens', () => {
  it('are long, URL-safe and different every time', () => {
    const a = makeShareToken(), b = makeShareToken();
    expect(a).toHaveLength(43);
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(isShareToken(a)).toBe(true);
    expect(a).not.toBe(b);
  });
  it('rejects anything that is not one', () => {
    for (const bad of ['', 'abc', 'a'.repeat(42), 'a'.repeat(44), `${'a'.repeat(42)}/`, `${'a'.repeat(42)}.`, '../etc/passwd']) expect(isShareToken(bad)).toBe(false);
  });
});

describe('the public page', () => {
  const base: SharePageData = {
    token: 'T'.repeat(43), artist: 'Acid Bath', eventName: 'Tour <2026>', date: '2026-12-12', venue: 'Hangar 110', place: 'São Paulo, Brazil',
    bill: ['Opener One', 'Opener Two'], ticketUrl: 'https://tickets.example/e/1',
    files: [{ id: 'f1', filename: 'ticket.png', contentType: 'image/png', size: 2048 }, { id: 'f2', filename: 'seat <b>.pdf', contentType: 'application/pdf', size: 3_000_000 }],
    expiresAt: '2026-12-14T03:00:00.000Z',
  };

  it('shows the show, the bill, the files and the last day', () => {
    const html = renderSharePage(base, 'en');
    expect(html).toContain('Acid Bath');
    expect(html).toMatch(/Saturday,? 12 December 2026/);
    expect(html).toContain('Hangar 110 · São Paulo, Brazil');
    expect(html).toContain('Opener One');
    expect(html).toContain(`/s/${'T'.repeat(43)}/file/f1`);
    expect(html).toContain('<img src="/s/');
    expect(html).toContain('2.9 MB');
    expect(html).toContain('works until 13 December 2026');
    expect(html).toContain('href="https://tickets.example/e/1"');
    expect(html).toContain('noindex');
  });

  it('writes everything it was given safely', () => {
    const html = renderSharePage({ ...base, artist: '<script>alert(1)</script>', ticketUrl: 'javascript:alert(1)', bill: ['"><img src=x onerror=alert(1)>'] }, 'en');
    expect(html).not.toContain('<script>alert');
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('Tour &lt;2026&gt;');
    expect(html).toContain('seat &lt;b&gt;.pdf');
  });

  it('leaves out what it was not given', () => {
    const html = renderSharePage({ ...base, bill: [], ticketUrl: null, files: [], date: null, eventName: null, venue: null, place: null }, 'en');
    expect(html).not.toContain('ALSO ON THE BILL');
    expect(html).toContain('Date to be confirmed');
    expect(html).toContain('Nothing has been added yet.');
    expect(html).not.toContain('Open the ticket link');
  });

  it('speaks Portuguese to a Portuguese browser', () => {
    expect(shareLang('pt-BR,pt;q=0.9,en;q=0.8')).toBe('pt');
    expect(shareLang('en-US,en;q=0.9')).toBe('en');
    expect(shareLang(null)).toBe('en');
    const html = renderSharePage(base, 'pt');
    expect(html).toContain('SHOW COMPARTILHADO');
    expect(html).toMatch(/sábado,? 12 de dezembro de 2026/);
    expect(html).toContain('funciona até 13 de dezembro de 2026');
    expect(renderUnavailablePage('pt')).toContain('Este link não está disponível');
  });

  it('never says why a link is not available', () => {
    const html = renderUnavailablePage('en');
    expect(html).toContain('This link is not available');
    expect(html).toContain('noindex');
  });
});

describe('PDFs on a shared page', () => {
  const page = (files: { id: string; filename: string; contentType: string; size: number }[]) => renderSharePage({ token: 'a'.repeat(43), artist: 'Band', eventName: null, date: '2027-01-10', venue: null, place: null, bill: [], ticketUrl: null, files, expiresAt: '2027-01-12T03:00:00.000Z' }, 'en');
  it('marks a PDF so the page can open it in place, and still links the file', () => {
    const html = page([{ id: 'f1', filename: 'Ticket "A".pdf', contentType: 'application/pdf', size: 2048 }, { id: 'f2', filename: 'photo.jpg', contentType: 'image/jpeg', size: 1024 }]);
    expect(html).toContain(`href="/s/${'a'.repeat(43)}/file/f1" data-pdf data-title="Ticket &quot;A&quot;.pdf"`);
    expect(html.match(/data-pdf/g)?.length).toBe(1);
    expect(html).toContain('id="share-words" hidden');
    expect(html).toContain('data-close="Close"');
    expect(html.match(/<script/g)?.length).toBe(1);
  });
  it('has no viewer words when there is no PDF, and speaks Portuguese when asked', () => {
    expect(page([{ id: 'f2', filename: 'photo.jpg', contentType: 'image/jpeg', size: 1024 }])).not.toContain('share-words');
    const pt = renderSharePage({ token: 'a'.repeat(43), artist: 'Band', eventName: null, date: '2027-01-10', venue: null, place: null, bill: [], ticketUrl: null, files: [{ id: 'f1', filename: 'a.pdf', contentType: 'application/pdf', size: 10 }], expiresAt: '2027-01-12T03:00:00.000Z' }, 'pt');
    expect(pt).toContain('data-close="Fechar"');
    expect(pt).toContain('data-download="Baixar"');
  });
  it('the script is valid JavaScript, loads pdf.js only from the share address and keeps it for offline use', async () => {
    const { SHARE_PAGE_JS, SHARE_SW_JS } = await import('../src/shareOffline');
    expect(() => new Function(SHARE_PAGE_JS)).not.toThrow();
    expect(SHARE_PAGE_JS).toContain("import('/s/v/pdf.min.mjs')");
    expect(SHARE_PAGE_JS).toContain("/s/v/pdf.worker.min.mjs");
    expect(SHARE_PAGE_JS).toContain("a[data-pdf]");
    expect(SHARE_SW_JS).toContain('VIEWER');
    expect(SHARE_SW_JS).toContain('function sweep');
  });
});

describe('the poster on a shared page', () => {
  const tok = 'a'.repeat(43);
  const page = (posters: { id: string; width: number | null; height: number | null }[], lang: 'en' | 'pt' = 'en') => renderSharePage({ token: tok, artist: 'Band <3', eventName: null, date: '2027-01-10', venue: null, place: null, bill: [], ticketUrl: null, files: [], posters, expiresAt: '2027-01-12T03:00:00.000Z' }, lang);
  it('puts the poster at the top, glowing behind the page, linking the full picture and showing the small one', () => {
    const html = page([{ id: 'p1', width: 1200, height: 1800 }]);
    expect(html.indexOf('class="posters one"')).toBeGreaterThan(-1);
    expect(html.indexOf('class="posters one"')).toBeLessThan(html.indexOf('class="kicker"'));
    expect(html).toContain(`href="/s/${tok}/poster/p1" data-poster`);
    expect(html).toContain(`src="/s/${tok}/poster/p1/thumb"`);
    expect(html).toContain(`url(/s/${tok}/poster/p1/thumb)`);
    expect(html).toContain('aspect-ratio:1200 / 1800');
    expect(html).toContain('alt="Poster · Band &lt;3"');
    expect(html).toContain('id="share-words" hidden');
    expect(html.match(/<script/g)?.length).toBe(1);
  });
  it('carries several posters as a row, and none as nothing at all', () => {
    const html = page([{ id: 'p1', width: 100, height: 200 }, { id: 'p2', width: null, height: null }]);
    expect(html).toContain('class="posters"');
    expect(html.match(/data-poster/g)?.length).toBe(2);
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('style="--i:1;"');
    const none = page([]);
    expect(none).not.toContain('class="posters');
    expect(none).not.toContain('class="glow"');
    expect(none).not.toContain('share-words');
  });
  it('ignores sizes that are not sane, and speaks Portuguese', () => {
    expect(page([{ id: 'p1', width: -5, height: 1e9 }])).not.toContain('aspect-ratio');
    expect(page([{ id: 'p1', width: 1, height: 2 }], 'pt')).toContain('alt="Pôster · Band &lt;3"');
  });
  it('the script tilts only for a mouse, respects reduced motion, and the service worker keeps posters but not the full size ahead of time', async () => {
    const { SHARE_PAGE_JS, SHARE_SW_JS } = await import('../src/shareOffline');
    expect(() => new Function(SHARE_PAGE_JS)).not.toThrow();
    expect(SHARE_PAGE_JS).toContain("pointerType === 'touch'");
    expect(SHARE_PAGE_JS).toContain('prefers-reduced-motion');
    expect(SHARE_PAGE_JS).toContain(':not([data-poster])');
    expect(SHARE_SW_JS).toContain('(?:file|poster)');
    const PAGE = new RegExp(SHARE_SW_JS.match(/var PAGE = \/(.*)\/;/)![1].replace(/\\\\/g, '\\'));
    expect(PAGE.test(`/s/${tok}/poster/p1/thumb`)).toBe(true);
    expect(PAGE.test(`/s/${tok}/poster/p1`)).toBe(true);
    expect(PAGE.test(`/s/${tok}/file/f1`)).toBe(true);
    expect(PAGE.test(`/s/${tok}/poster/p1/other`)).toBe(false);
  });
});

describe('offline scripts for share links', () => {
  it('are valid JavaScript and only touch share addresses', async () => {
    const { SHARE_PAGE_JS, SHARE_SW_JS } = await import('../src/shareOffline');
    expect(() => new Function(SHARE_PAGE_JS)).not.toThrow();
    expect(() => new Function(SHARE_SW_JS)).not.toThrow();
    expect(SHARE_SW_JS).toContain('x-share-expires');
    expect(SHARE_SW_JS).toContain('{43}');
  });
  it('the page loads exactly one script, from its own address, and has a hidden offline note', () => {
    const html = renderSharePage({ token: 'a'.repeat(43), artist: 'Band', eventName: null, date: '2027-01-10', venue: null, place: null, bill: [], ticketUrl: null, files: [], expiresAt: '2027-01-12T03:00:00.000Z' }, 'en');
    expect(html.match(/<script/g)?.length).toBe(1);
    expect(html).toContain('<script src="/s/offline.js" defer></script>');
    expect(html).toContain('id="offline-note" hidden');
    expect(renderUnavailablePage('en')).not.toContain('<script');
  });
});
