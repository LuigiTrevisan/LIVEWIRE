import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseHTML } from 'linkedom';
import { chartFilters, cleanRymPage, mergeCanon } from '../worker/rym';

// The userscript is one plain file for Tampermonkey; its reader sits between two markers.
const src = readFileSync('extensions/rym/livewire-rym.user.js', 'utf8');
const body = src.slice(src.indexOf('// --- parse start ---'), src.indexOf('// --- parse end ---'));
const readChart = new Function(`${body}; return readChart;`)() as (doc: Document, href: string) => {
  chart: string; base: string; page: number; lastPage: number; title: string; items: Record<string, unknown>[];
};
const page = (html: string) => parseHTML(html).document as unknown as Document;

describe('reading a RYM chart page', () => {
  // A page saved from the browser, cut down to its first three albums.
  const read = readChart(page(readFileSync('tests/fixtures/rym-chart.html', 'utf8')), 'https://rateyourmusic.com/charts/top/album/all-time/g:doom-metal/');

  it('knows the chart, the page and how many pages it has', () => {
    expect(read.chart).toBe('top/album/all-time/g:doom-metal');
    expect(read.base).toBe('https://rateyourmusic.com/charts/top/album/all-time/g:doom-metal/');
    expect(read.page).toBe(1);
    expect(read.lastPage).toBe(50);
    expect(read.title).toBe('Best Doom Metal albums of all time');
  });

  it('reads each album', () => {
    expect(read.items).toHaveLength(3);
    expect(read.items[0]).toMatchObject({
      rank: 1, url: 'https://rateyourmusic.com/release/album/black-sabbath/master-of-reality/',
      artist: 'Black Sabbath', title: 'Master of Reality', released: '6 August 1971', year: 1971, type: 'Album',
      genres: ['Heavy Metal', 'Traditional Doom Metal'], genres2: ['Traditional Doom Metal', 'Occult Rock'],
      avg: 4.14, ratings: 47000, reviews: 578,
    });
    expect(read.items.map(i => i.title)).toEqual(['Master of Reality', 'Dopethrone', 'Epicus Doomicus Metallicus']);
  });

  it('keeps the Spotify album meant for Brazil', () => {
    expect(read.items[0].spotify).toBe('3kBG6q0aXKxzn01wKTwZr5');
  });

  it('takes the chart from the canonical link when the address does not name one', () => {
    // rateyourmusic.com/charts/ shows this year's chart; its canonical link names it.
    const p = readChart(page('<title>x</title><link rel="canonical" href="https://rateyourmusic.com/charts/top/album/1990s/g:sludge-metal/7/">'), 'https://rateyourmusic.com/charts/');
    expect(p).toMatchObject({ chart: 'top/album/1990s/g:sludge-metal', page: 1, base: 'https://rateyourmusic.com/charts/top/album/1990s/g:sludge-metal/' });
  });

  it('waits while the address has moved on and the old page is still on screen', () => {
    // RYM swaps pages in place: a full page of 100 with ranks 1–100 is page 1, whatever the address says.
    const one = readFileSync('tests/fixtures/rym-chart-mobile.html', 'utf8');
    const wrap = one.slice(one.indexOf('<div id=pos1 '), one.indexOf('<div id=pos2 '));
    const full = (from: number) => one.replace(/<div class=page_section_charts_items>[\s\S]*?<\/div><div class=ui_pagination>/,
      '<div class=page_section_charts_items>' + Array.from({ length: 100 }, (_, i) => wrap.replace('id=pos1 ', `id=pos${from + i} `)).join('') + '</div><div class=ui_pagination>');
    expect(readChart(page(full(1)), 'https://rateyourmusic.com/charts/top/album/2026/3/')).toMatchObject({ page: 3, settled: false });
    expect(readChart(page(full(201)), 'https://rateyourmusic.com/charts/top/album/2026/3/')).toMatchObject({ page: 3, settled: true });
    expect(readChart(page(full(201)), 'https://rateyourmusic.com/charts/top/album/2026/')).toMatchObject({ page: 3, settled: true });
  });

  it('reads a year chart from the phone, and does not take the year for a page', () => {
    const p = readChart(page(readFileSync('tests/fixtures/rym-chart-mobile.html', 'utf8')), 'https://rateyourmusic.com/charts/top/album/2026/');
    expect(p).toMatchObject({ chart: 'top/album/2026', page: 1, base: 'https://rateyourmusic.com/charts/top/album/2026/', title: 'Best albums of 2026' });
    expect(p.lastPage).toBeGreaterThanOrEqual(7);
    expect(p.items[1]).toMatchObject({ rank: 2, artist: 'Boards of Canada', title: 'Inferno', year: 2026, avg: 3.8, spotify: '0mu3EvWYfNwBfISSg0q03p' });
    const p3 = readChart(page('<link rel="canonical" href="/charts/top/album/2026/3/">'), 'https://rateyourmusic.com/charts/top/album/2026/3/');
    expect(p3).toMatchObject({ chart: 'top/album/2026', page: 3 });
  });

  it('goes by the address it is on: RYM points every page\'s canonical link at page 1', () => {
    // Page 4, as it comes from RYM: canonical at the chart, ranks from 301, links to the pages around it.
    const html = readFileSync('tests/fixtures/rym-chart-mobile.html', 'utf8')
      .replace(/id=pos(\d+)/g, (_m, n) => `id=pos${Number(n) + 300}`)
      .replace('</body>', '<a href="/charts/top/album/2026/5/">5</a><a href="/charts/top/album/2026/26/">26</a></body>');
    const p = readChart(page(html), 'https://rateyourmusic.com/charts/top/album/2026/4/');
    expect(p).toMatchObject({ chart: 'top/album/2026', page: 4, lastPage: 26 });
    expect(p.items[0].rank).toBe(301);
    // Saved without its address, the ranks still give the page away.
    expect(readChart(page(html), 'https://example.com/saved.html').page).toBe(4);
  });

  it('gives compilations, which show no artist line, "Various Artists"', () => {
    const html = readFileSync('tests/fixtures/rym-chart-mobile.html', 'utf8')
      .replace(/(<div class=page_charts_section_charts_item_credited_text>)[\s\S]*?(<\/div>)/, '$1$2')
      .replaceAll('release/album/hakita/all-light-is-golden-in-the-eyes-of-oxen-for-clayton-counts/', 'release/album/various-artists/latinameric-anfutbol/');
    expect(readChart(page(html), 'https://rateyourmusic.com/charts/top/album/2026/').items[0].artist).toBe('Various Artists');
  });

  it('keeps each descriptor apart, "concept album" as one', () => {
    const html = readFileSync('tests/fixtures/rym-chart.html', 'utf8').replace(/(<div class="?page_charts_section_charts_item_genre_descriptors[^>]*>)[\s\S]*?(<\/div>)/,
      '$1<span class="comma_separated">political</span>\n <span class="comma_separated">concept album</span>$2');
    expect(readChart(page(html), 'https://rateyourmusic.com/charts/top/album/all-time/').items[0].descriptors).toEqual(['political', 'concept album']);
  });

  it('reads the live page, whose links are written short', () => {
    const live = readFileSync('tests/fixtures/rym-chart.html', 'utf8').replaceAll('https://rateyourmusic.com/', '/');
    const p = readChart(page(live), 'https://rateyourmusic.com/charts/top/album/all-time/g:doom-metal/');
    expect(p).toMatchObject({ chart: 'top/album/all-time/g:doom-metal', lastPage: 50, base: 'https://rateyourmusic.com/charts/top/album/all-time/g:doom-metal/' });
    expect(p.items[0].url).toBe('https://rateyourmusic.com/release/album/black-sabbath/master-of-reality/');
  });

  it('prefers the exact count in a tooltip over "47k"', () => {
    const html = (readFileSync('tests/fixtures/rym-chart.html', 'utf8')).replace('<span class="abbr has_tip">', '<span class="abbr has_tip" title="47,315 ratings">');
    expect(readChart(page(html), 'https://rateyourmusic.com/').items[0].ratings).toBe(47315);
  });
});

describe('saving a chart page', () => {
  const item = (o: Record<string, unknown> = {}) => ({ rank: 1, url: 'https://rateyourmusic.com/release/album/sleep/dopesmoker/', artist: 'Sleep', title: 'Dopesmoker', year: 2003, avg: 3.85, ratings: 17000, spotify: '3kBG6q0aXKxzn01wKTwZr5', ...o });
  const pageOf = (o: Record<string, unknown> = {}) => ({ chart: 'top/album/all-time/g:stoner-metal', base: 'https://rateyourmusic.com/charts/top/album/all-time/g:stoner-metal/', page: 2, lastPage: 30, title: 'x', items: [item()], ...o });

  it('takes a real chart page', () => {
    const r = cleanRymPage(pageOf());
    expect(r.ok && r.value.items[0]).toMatchObject({ title: 'Dopesmoker', spotify: '3kBG6q0aXKxzn01wKTwZr5' });
  });
  it('refuses anything that is not RYM', () => {
    expect(cleanRymPage(pageOf({ base: 'https://evil.example/charts/' })).ok).toBe(false);
    expect(cleanRymPage(pageOf({ chart: '../../etc' })).ok).toBe(false);
    expect(cleanRymPage(pageOf({ items: [item({ url: 'https://evil.example/release/x/' })] })).ok).toBe(false);
  });
  it('drops values that cannot be right', () => {
    const r = cleanRymPage(pageOf({ items: [item({ avg: 9, spotify: 'nope', rank: 'first' })] }));
    expect(r.ok && r.value.items[0]).toMatchObject({ avg: null, spotify: null, rank: 101 });
  });
  it('splits the address into period and filters', () => {
    expect(chartFilters('top/album/1990s/g:doom-metal/loc:brazil')).toEqual({ kind: 'top', type: 'album', period: '1990s', filters: { g: 'doom-metal', loc: 'brazil' } });
  });
});

describe('the must-listen pool', () => {
  const row = (o: Record<string, unknown>) => ({
    chart: 'top/album/all-time/g:doom-metal', rank: 1, url: 'u1', artist: 'Sleep', title: 'Dopesmoker', released: null, year: 2003, type: 'Album',
    genres: '["Stoner Metal"]', genres2: '[]', descriptors: '[]', avg: 3.85, ratings: 17000, reviews: 100, spotify_id: null, ...o,
  });
  it('keeps one album per release, with every chart it was on', () => {
    const [a] = mergeCanon([row({}), row({ chart: 'top/album/2000s/g:stoner-metal', rank: 4 })], []);
    expect(a.charts).toEqual([{ chart: 'top/album/all-time/g:doom-metal', rank: 1 }, { chart: 'top/album/2000s/g:stoner-metal', rank: 4 }]);
  });
  it('does not let a handful of ratings beat thousands', () => {
    const out = mergeCanon([row({ url: 'few', title: 'Few', avg: 4.3, ratings: 40 }), row({ url: 'many', title: 'Many', avg: 4.0, ratings: 30000 })], []);
    expect(out[0].title).toBe('Many');
  });
  it('knows an album RYM files under its other name in brackets', () => {
    const [a] = mergeCanon([row({ artist: 'Kyuss', title: 'Kyuss [Welcome to Sky Valley]' })], [{ id: 'k', artist: 'Kyuss', title: 'Welcome to Sky Valley', status: 'buy', rating: null }]);
    expect(a.mine?.status).toBe('buy');
  });
  it('says when an album is already on one of your lists', () => {
    const [a] = mergeCanon([row({})], [{ id: 'x', artist: 'Sleep', title: 'Dopesmoker', status: 'owned', rating: 9 }]);
    expect(a.mine).toEqual({ id: 'x', status: 'owned', rating: 9 });
  });
});
