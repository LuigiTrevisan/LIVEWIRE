// ==UserScript==
// @name         LIVEWIRE · RYM charts
// @namespace    https://livewire.trevisan.dev
// @version      1.2.1
// @description  Keeps every Rate Your Music chart page you open in LIVEWIRE, for the album coach.
// @author       Luigi Trevisan
// @match        https://rateyourmusic.com/charts/*
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_openInTab
// @grant        GM.xmlHttpRequest
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.registerMenuCommand
// @grant        GM.openInTab
// @connect      livewire.trevisan.dev
// @run-at       document-idle
// ==/UserScript==

/*
 * Each chart page you open is read from the page already on your screen and sent to LIVEWIRE: the
 * albums, their ranks, ratings and genres, and the chart's own HTML so LIVEWIRE can read it again
 * later. The script makes no requests to RYM.
 *
 * "Open next pages" opens up to 10 of the chart's following pages in background tabs, the same as
 * middle-clicking them. Those tabs save themselves when they load and open nothing further.
 *
 * It reaches LIVEWIRE with the same Cloudflare Access service token as the Spotify extension, set from
 * the Tampermonkey menu (LIVEWIRE key). The token opens /api/ext/ and nothing else.
 */

// --- parse start ---
/** Reads one RYM chart page. Works on the live page and on a page saved from the browser. */
function readChart(doc, href) {
  const txt = el => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
  const nameOf = el => txt(el && (el.querySelector('.ui_name_locale_original') || el));
  const count = s => {
    const m = String(s).replace(/,/g, '').match(/([\d.]+)\s*([km])?/i);
    if (!m) return null;
    const n = parseFloat(m[1]) * (m[2] ? (m[2].toLowerCase() === 'k' ? 1e3 : 1e6) : 1);
    return Number.isFinite(n) ? Math.round(n) : null;
  };
  // The live page writes its links as "/release/…"; a page saved from the browser has them in full.
  const abs = h => { try { return new URL(h, href).href; } catch { return ''; } };
  // The address you're on says which page this is: RYM points every page's canonical link at page 1.
  // When the address doesn't name a chart (rateyourmusic.com/charts/ shows this year's), or the page was
  // saved from the browser, the canonical link says which chart it is.
  const canonical = doc.querySelector('link[rel="canonical"]');
  const segsOf = u => {
    try { const p = new URL(u).pathname; return p.startsWith('/charts/') ? p.replace(/^\/charts\//, '').split('/').filter(Boolean) : null; } catch { return null; }
  };
  const origin = 'https://rateyourmusic.com';
  let segs = segsOf(abs(href));
  if (!segs || segs.length < 3) {
    const fromCanonical = canonical && segsOf(abs(canonical.getAttribute('href') || ''));
    if (fromCanonical && fromCanonical.length >= 3) segs = fromCanonical.slice(0, 3).concat(fromCanonical.slice(3).filter(x => !/^\d+$/.test(x)));
  }
  segs = segs || [];
  // /charts/top/album/2026/ is the 2026 chart; /charts/top/album/2026/3/ is its page 3. The page number
  // comes after the kind, the type and the period, never in their place.
  const hasPage = segs.length >= 4 && /^\d+$/.test(segs[segs.length - 1]);
  const base = '/charts/' + (hasPage ? segs.slice(0, -1) : segs).join('/') + '/';
  const chart = decodeURIComponent(base.replace(/^\/charts\//, '').replace(/\/$/, ''));
  const url = new URL(origin + base);
  // Any link on the page to another page of this same chart counts, whatever the page numbers look like.
  const baseKey = decodeURIComponent(url.origin + base).toLowerCase();
  const pages = Array.from(doc.querySelectorAll('a[href]')).map(a => {
    const to = decodeURIComponent(abs(a.getAttribute('href'))).toLowerCase();
    const m = to.startsWith(baseKey) ? to.slice(baseKey.length).match(/^(\d+)\/?(?:[?#].*)?$/) : null;
    return m ? Number(m[1]) : 0;
  }).filter(n => n > 0 && n < 1000); // the year tabs (/2025/) aren't pages
  const slugArtist = u => {
    const m = u.match(/\/release\/[^/]+\/([^/]+)\//);
    if (!m) return '';
    const slug = decodeURIComponent(m[1]);
    return slug === 'various-artists' ? 'Various Artists' : slug.replace(/-/g, ' ').replace(/\b\p{L}/gu, c => c.toUpperCase());
  };
  const title = txt(doc.querySelector('title')).replace(/\s*-\s*Rate Your Music\s*$/i, '');

  const items = [];
  for (const wrap of doc.querySelectorAll('.page_section_charts_item_wrapper')) {
    const item = wrap.querySelector('.page_charts_section_charts_item');
    const link = item && item.querySelector('a.page_charts_section_charts_item_link.release');
    if (!link) continue;
    const rank = Number(((wrap.getAttribute('id') || '').match(/^pos(\d+)$/) || [])[1]) || null;
    const artists = Array.from(item.querySelectorAll('.page_charts_section_charts_item_credited_text a.artist')).map(nameOf).filter(Boolean);
    const dateSpan = item.querySelector('.page_charts_section_charts_item_date > span');
    const released = txt(dateSpan);
    const year = Number((released.match(/\b(\d{4})\b/) || [])[1]) || null;
    const genres = sel => Array.from(item.querySelectorAll(sel + ' a.genre')).map(txt).filter(Boolean);
    // Each descriptor is its own span ("concept album" is one); older pages run them together with commas.
    const descBox = item.querySelector('.page_charts_section_charts_item_genre_descriptors');
    const descSpans = descBox ? Array.from(descBox.querySelectorAll('span')).map(txt).filter(Boolean) : [];
    const descriptors = descSpans.length ? descSpans : txt(descBox).split(',').map(s => s.trim()).filter(Boolean);
    let spotify = null;
    const links = item.querySelector('[data-links]');
    if (links) {
      try {
        const sp = JSON.parse(links.getAttribute('data-links')).spotify || {};
        const ids = Object.keys(sp);
        spotify = ids.find(id => (sp[id].for || []).includes('BR')) || ids.find(id => sp[id].default) || ids[0] || null;
      } catch { /* no links */ }
    }
    const avg = parseFloat(txt(item.querySelector('.page_charts_section_charts_item_details_average_num')));
    // The page shows "47k"; the exact number, when the page carries one, is in the tooltip.
    const exact = sel => {
      const el = item.querySelector(sel);
      if (!el) return null;
      const tip = count(el.getAttribute('title') || el.getAttribute('data-tiptip') || '');
      const shown = count(txt(el));
      return tip != null && shown != null && tip >= shown * 0.5 ? tip : shown;
    };
    items.push({
      rank,
      url: abs(link.getAttribute('href')),
      title: nameOf(link),
      artists,
      // Compilations show no artist line; their address still says who: /release/album/various-artists/…
      artist: artists.join(' & ') || txt(item.querySelector('.page_charts_section_charts_item_credited_text')) || slugArtist(abs(link.getAttribute('href'))),
      released,
      year,
      type: txt(item.querySelector('.page_charts_section_charts_item_release_type')) || null,
      genres: genres('.page_charts_section_charts_item_genres_primary'),
      genres2: genres('.page_charts_section_charts_item_genres_secondary'),
      descriptors,
      avg: Number.isFinite(avg) ? avg : null,
      ratings: exact('.page_charts_section_charts_item_details_ratings .abbr'),
      reviews: exact('.page_charts_section_charts_item_details_reviews .abbr'),
      spotify,
    });
  }
  // Without a number in the address, the ranks still tell: RYM shows 100 albums a page, so page 3 starts at 201.
  const byRanks = items.length && items[0].rank ? Math.floor((items[0].rank - 1) / Math.max(items.length, 100)) + 1 : null;
  const page = hasPage ? Number(segs[segs.length - 1]) : byRanks || 1;
  // RYM changes pages without reloading: for a moment the address says page 3 while page 2 is still on screen.
  const settled = !hasPage || items.length !== 100 || byRanks === page;
  const lastPage = Math.max(page, ...pages);
  return { chart, base: url.origin + base, page, lastPage, title, items, settled };
}
// --- parse end ---

(function livewireRym() {
  const VERSION = '1.2.1';
  const ADDRESS = 'https://livewire.trevisan.dev';
  const MAX_TABS = 10;

  /* ---------- the little panel, first, so anything that goes wrong shows up in it ---------- */

  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:2147483647;background:#111;color:#eee;'
    + 'font:13px/1.4 system-ui,sans-serif;padding:10px 12px;border-radius:8px;box-shadow:0 2px 10px #0006;max-width:280px';
  const line = document.createElement('div');
  const btn = css => { const b = document.createElement('button'); b.style.cssText = 'margin:8px 8px 0 0;display:none;background:#eee;color:#111;border:0;'
    + 'border-radius:5px;padding:6px 10px;font:inherit;cursor:pointer' + (css || ''); return b; };
  const open = btn();
  const keyBtn = btn(';background:#333;color:#eee');
  keyBtn.textContent = 'LIVEWIRE key';
  box.append(line, open, keyBtn);
  (document.body || document.documentElement).append(box);
  const say = (text, bad) => { line.textContent = text; line.style.color = bad ? '#ff8a80' : '#eee'; };
  say(`LIVEWIRE ${VERSION}: reading the page…`);

  /* ---------- the userscript manager: Tampermonkey and Violentmonkey have GM_*, others only GM.* ---------- */

  const G = typeof GM !== 'undefined' ? GM : {};
  const request = typeof GM_xmlhttpRequest === 'function' ? GM_xmlhttpRequest : typeof G.xmlHttpRequest === 'function' ? G.xmlHttpRequest.bind(G) : null;
  const getValue = async (k, d) => (typeof GM_getValue === 'function' ? GM_getValue(k, d) : typeof G.getValue === 'function' ? G.getValue(k, d) : d);
  const setValue = async (k, v) => (typeof GM_setValue === 'function' ? GM_setValue(k, v) : typeof G.setValue === 'function' ? G.setValue(k, v) : undefined);
  const openTab = url => (typeof GM_openInTab === 'function' ? GM_openInTab(url, { active: false, insert: true })
    : typeof G.openInTab === 'function' ? G.openInTab(url, true) : window.open(url, '_blank'));
  const addMenu = typeof GM_registerMenuCommand === 'function' ? GM_registerMenuCommand : typeof G.registerMenuCommand === 'function' ? G.registerMenuCommand.bind(G) : null;

  const readKey = async () => { try { return JSON.parse(await getValue('key', 'null')); } catch { return null; } };

  async function call(method, path, body) {
    if (!request) throw new Error('this userscript manager doesn\'t let scripts reach other sites. Use Tampermonkey or Violentmonkey.');
    const key = await readKey();
    if (!key || !key.id || !key.secret) { keyBtn.style.display = 'inline-block'; throw new Error('set the key first (button below).'); }
    return new Promise((resolve, reject) => request({
      method,
      url: ADDRESS + path,
      headers: { 'CF-Access-Client-Id': key.id, 'CF-Access-Client-Secret': key.secret, 'Content-Type': 'application/json' },
      data: body ? JSON.stringify(body) : undefined,
      redirect: 'manual',
      onload: res => {
        const textBody = String(res.responseText || '');
        let data = null;
        try { data = JSON.parse(textBody); } catch { /* Access answered with its sign-in page */ }
        if (res.status >= 200 && res.status < 300 && data && typeof data === 'object') resolve(data);
        else if (!data) { keyBtn.style.display = 'inline-block'; reject(new Error('LIVEWIRE turned the key away. Check it (button below).')); }
        else reject(new Error(data.error || `LIVEWIRE answered ${res.status}.`));
      },
      onerror: () => reject(new Error('couldn\'t reach LIVEWIRE.')),
    }));
  }

  let shown = null;
  let saved = new Set();
  let lastSaved = '';

  function offerNext() {
    if (!shown) return;
    const next = [];
    for (let p = shown.page + 1; p <= shown.lastPage && next.length < MAX_TABS; p++) if (!saved.has(p)) next.push(p);
    if (!next.length) { open.style.display = 'none'; return; }
    open.style.display = 'inline-block';
    open.textContent = next.length === 1 ? `Open page ${next[0]}` : `Open pages ${next[0]}–${next[next.length - 1]}`;
    open.onclick = () => {
      for (const p of next) openTab(`${shown.base}${p}/`);
      open.style.display = 'none';
    };
  }

  async function save() {
    let read;
    try { read = readChart(document, location.href); } catch (e) { say(`LIVEWIRE couldn't read this page: ${e.message}`, true); return; }
    if (!read.items.length) { say('LIVEWIRE: no albums on this page.', true); return; }
    if (read.chart.split('/').length < 3) { say('LIVEWIRE: pick a period (All time, a year, a decade) and the chart will save.', true); return; }
    if (!read.settled) { say(`LIVEWIRE: waiting for page ${read.page} to show…`); return; }
    const sig = `${read.chart}#${read.page}#${read.items[0].url}`;
    if (sig === lastSaved) return;
    lastSaved = sig;
    shown = read;
    say(`LIVEWIRE: saving page ${read.page}…`);
    const list = document.querySelector('.page_section_charts_item_wrapper');
    const html = list && list.parentElement ? list.parentElement.outerHTML : '';
    try {
      const r = await call('POST', '/api/ext/rym', { ...read, html: html.length <= 2_500_000 ? html : '' });
      saved = new Set(r.pages || []);
      keyBtn.style.display = 'none';
      say(`LIVEWIRE: page ${read.page} saved · ${saved.size} of ${read.lastPage} pages of this chart`);
      offerNext();
    } catch (e) { lastSaved = ''; say(`LIVEWIRE: ${e.message}`, true); }
  }

  async function askKey() {
    const key = (await readKey()) || {};
    const id = prompt('LIVEWIRE key: Client ID', key.id || '');
    if (id === null) return;
    const secret = prompt('LIVEWIRE key: Client Secret', key.secret || '');
    if (secret === null) return;
    if (!id.trim() || !secret.trim()) { say('LIVEWIRE: paste both the Client ID and the Secret.', true); return; }
    await setValue('key', JSON.stringify({ id: id.trim(), secret: secret.trim() }));
    save();
  }
  keyBtn.onclick = askKey;
  if (addMenu) addMenu('LIVEWIRE key', askKey);

  // RYM swaps pages in place, without loading a new one, so watch the address and the first album
  // and save again once a new page has settled on screen.
  const run = () => save().catch(e => say(`LIVEWIRE: ${e && e.message ? e.message : e}`, true));
  let seen = '';
  let wait = null;
  setInterval(() => {
    const first = document.querySelector('.page_section_charts_item_wrapper');
    const link = first && first.querySelector('a.page_charts_section_charts_item_link.release');
    const now = `${location.href}#${first ? first.id : ''}#${link ? link.getAttribute('href') : ''}`;
    if (now === seen) return;
    seen = now;
    clearTimeout(wait);
    wait = setTimeout(run, 700);
  }, 400);
})();
