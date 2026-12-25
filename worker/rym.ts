import { sameAlbum } from './ext';

/*
 * The RYM chart archive. The userscript (extensions/rym) reads each chart page you open on Rate Your
 * Music and sends it here; the album coach reads the archive back through /api/coach/canon.
 */

export interface RymItem {
  rank: number; url: string; title: string; artist: string; released: string | null; year: number | null;
  type: string | null; genres: string[]; genres2: string[]; descriptors: string[];
  avg: number | null; ratings: number | null; reviews: number | null; spotify: string | null;
}
export interface RymPage { chart: string; base: string; page: number; lastPage: number; title: string; items: RymItem[]; html: string }

const RYM = 'https://rateyourmusic.com/';
const MAX_ITEMS = 250;
const MAX_HTML = 2_500_000;
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const int = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null);
const list = (v: unknown) => (Array.isArray(v) ? v.map(s => str(s, 80)).filter(Boolean).slice(0, 20) : []);

/** Checks what the userscript sent. Anything that isn't a RYM chart page is refused. */
export function cleanRymPage(b: unknown): { ok: true; value: RymPage } | { ok: false; error: string } {
  if (!b || typeof b !== 'object') return { ok: false, error: 'Send JSON.' };
  const o = b as Record<string, unknown>;
  const chart = str(o.chart, 300);
  if (!chart || !/^[\p{L}\p{N}\-_:./,+ %&'()]+$/u.test(chart) || chart.includes('..')) return { ok: false, error: 'That is not a RYM chart.' };
  const base = str(o.base, 600);
  if (!base.startsWith(RYM + 'charts/')) return { ok: false, error: 'That is not a RYM chart.' };
  const page = int(o.page, 1, 2000);
  if (!page) return { ok: false, error: 'The page number is missing.' };
  const lastPage = Math.max(page, int(o.lastPage, 1, 2000) ?? page);
  if (!Array.isArray(o.items) || !o.items.length) return { ok: false, error: 'The page has no albums.' };
  if (o.items.length > MAX_ITEMS) return { ok: false, error: 'Too many albums for one page.' };
  const items: RymItem[] = [];
  const ranks = new Set<number>();
  o.items.forEach((raw, i) => {
    if (!raw || typeof raw !== 'object') return;
    const r = raw as Record<string, unknown>;
    const url = str(r.url, 600), title = str(r.title, 300), artist = str(r.artist, 300);
    if (!url.startsWith(RYM + 'release/') || !title || !artist) return;
    let rank = int(r.rank, 1, 1_000_000) ?? (page - 1) * 100 + i + 1;
    while (ranks.has(rank)) rank++;
    ranks.add(rank);
    const avg = typeof r.avg === 'number' && r.avg >= 0 && r.avg <= 5 ? Math.round(r.avg * 100) / 100 : null;
    const spotify = typeof r.spotify === 'string' && /^[A-Za-z0-9]{22}$/.test(r.spotify) ? r.spotify : null;
    items.push({
      rank, url, title, artist,
      released: str(r.released, 60) || null,
      year: int(r.year, 1000, 3000),
      type: str(r.type, 40) || null,
      genres: list(r.genres), genres2: list(r.genres2), descriptors: list(r.descriptors),
      avg, ratings: int(r.ratings, 0, 100_000_000), reviews: int(r.reviews, 0, 100_000_000), spotify,
    });
  });
  if (!items.length) return { ok: false, error: 'None of the albums on that page could be read.' };
  const html = typeof o.html === 'string' && o.html.length <= MAX_HTML ? o.html : '';
  return { ok: true, value: { chart, base, page, lastPage, title: str(o.title, 300), items, html } };
}

/** "top/album/1990s/g:doom-metal/loc:brazil" → its period and filters. */
export function chartFilters(chart: string): { kind: string; type: string; period: string; filters: Record<string, string> } {
  const [kind = '', type = '', period = '', ...rest] = chart.split('/');
  const filters: Record<string, string> = {};
  for (const seg of rest) {
    const at = seg.indexOf(':');
    if (at > 0) filters[seg.slice(0, at)] = seg.slice(at + 1);
  }
  return { kind, type, period, filters };
}

type Json = (data: unknown, status?: number) => Response;

/** /api/ext/rym: the userscript saves a page (POST) or asks which pages of a chart are saved (GET). */
export async function rymExtRoute(request: Request, db: D1Database, media: R2Bucket, url: URL, json: Json): Promise<Response | null> {
  if (url.pathname !== '/api/ext/rym') return null;
  const savedPages = async (chart: string) => {
    const r = await db.prepare('SELECT page FROM rym_pages WHERE chart=? ORDER BY page').bind(chart).all<{ page: number }>();
    return (r.results ?? []).map(p => p.page);
  };
  if (request.method === 'GET') {
    const chart = str(url.searchParams.get('chart'), 300);
    if (!chart) return json({ error: 'Which chart?' }, 400);
    return json({ pages: await savedPages(chart) });
  }
  if (request.method !== 'POST') return null;
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Send JSON.' }, 400); }
  const clean = cleanRymPage(body);
  if (!clean.ok) return json({ error: clean.error }, 400);
  const p = clean.value;
  // Opening a page saved in the last week again changes nothing, so it costs no writes: the free plan allows
  // 100,000 rows written a day, and one page is about a thousand.
  const before = await db.prepare(`SELECT p.items, p.captured_at, (SELECT url FROM rym_items i WHERE i.chart=p.chart AND i.page=p.page ORDER BY rank LIMIT 1) AS first
    FROM rym_pages p WHERE p.chart=? AND p.page=?`).bind(p.chart, p.page).first<{ items: number; captured_at: string; first: string | null }>();
  const fresh = before && Date.now() - Date.parse(before.captured_at) < 7 * 86_400_000;
  const sorted = [...p.items].sort((x, y) => x.rank - y.rank);
  if (fresh && before.items === p.items.length && before.first === sorted[0].url && !url.searchParams.has('force')) {
    return json({ saved: 0, unchanged: true, page: p.page, pages: await savedPages(p.chart) });
  }
  let rawKey: string | null = null;
  if (p.html) {
    rawKey = `rym/${encodeURIComponent(p.chart)}/${p.page}.html`;
    await media.put(rawKey, p.html, { httpMetadata: { contentType: 'text/html; charset=utf-8' } });
  }
  const now = new Date().toISOString();
  const pageUrl = p.page === 1 ? p.base : `${p.base}${p.page}/`;
  const stmts = [
    db.prepare('DELETE FROM rym_items WHERE chart=? AND page=?').bind(p.chart, p.page),
    db.prepare(`INSERT INTO rym_pages(chart,page,title,url,last_page,items,raw_key,captured_at) VALUES(?,?,?,?,?,?,?,?)
      ON CONFLICT(chart,page) DO UPDATE SET title=excluded.title,url=excluded.url,last_page=MAX(COALESCE(rym_pages.last_page,0),excluded.last_page),items=excluded.items,raw_key=COALESCE(excluded.raw_key,rym_pages.raw_key),captured_at=excluded.captured_at`)
      .bind(p.chart, p.page, p.title, pageUrl, p.lastPage, p.items.length, rawKey, now),
    db.prepare('UPDATE rym_pages SET last_page=MAX(COALESCE(last_page,0),?) WHERE chart=?').bind(p.lastPage, p.chart),
    ...p.items.map(i => db.prepare(`INSERT OR REPLACE INTO rym_items(chart,page,rank,url,artist,title,released,year,type,genres,genres2,descriptors,avg,ratings,reviews,spotify_id)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(p.chart, p.page, i.rank, i.url, i.artist, i.title, i.released, i.year, i.type,
      JSON.stringify(i.genres), JSON.stringify(i.genres2), JSON.stringify(i.descriptors), i.avg, i.ratings, i.reviews, i.spotify)),
  ];
  await db.batch(stmts);
  return json({ saved: p.items.length, page: p.page, pages: await savedPages(p.chart) });
}

/* ---------- what the coach reads ---------- */

interface ItemRow {
  chart: string; rank: number; url: string; artist: string; title: string; released: string | null; year: number | null; type: string | null;
  genres: string; genres2: string; descriptors: string; avg: number | null; ratings: number | null; reviews: number | null; spotify_id: string | null;
}
export interface CanonAlbum {
  url: string; artist: string; title: string; year: number | null; released: string | null; type: string | null;
  genres: string[]; genres2: string[]; descriptors: string[]; avg: number | null; ratings: number | null; reviews: number | null;
  spotify: string | null; charts: { chart: string; rank: number }[]; score: number | null;
  mine: { id: string; status: string; rating: number | null } | null;
}
const parse = (s: string) => { try { const v = JSON.parse(s); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };
const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * One album per RYM release, across every chart it was seen on. The score is a weighted average
 * that pulls albums with few ratings toward an ordinary RYM rating (3.2), so 300 ratings of 4.2 don't
 * outrank 30,000 ratings of 4.0.
 */
export function mergeCanon(rows: ItemRow[], mine: { id: string; artist: string; title: string; status: string; rating: number | null }[], prior = 500, mean = 3.2): CanonAlbum[] {
  const byUrl = new Map<string, CanonAlbum>();
  for (const r of rows) {
    const got = byUrl.get(r.url);
    if (got) {
      if (!got.charts.some(c => c.chart === r.chart)) got.charts.push({ chart: r.chart, rank: r.rank });
      if ((r.ratings ?? 0) > (got.ratings ?? 0)) Object.assign(got, { avg: r.avg, ratings: r.ratings, reviews: r.reviews });
      continue;
    }
    byUrl.set(r.url, {
      url: r.url, artist: r.artist, title: r.title, year: r.year, released: r.released, type: r.type,
      genres: parse(r.genres), genres2: parse(r.genres2), descriptors: parse(r.descriptors),
      avg: r.avg, ratings: r.ratings, reviews: r.reviews, spotify: r.spotify_id, charts: [{ chart: r.chart, rank: r.rank }], score: null, mine: null,
    });
  }
  const all = [...byUrl.values()];
  for (const a of all) {
    if (a.avg != null && a.ratings != null) a.score = Math.round(((a.ratings * a.avg + prior * mean) / (a.ratings + prior)) * 1000) / 1000;
    // RYM puts the name people know in brackets: "Kyuss [Welcome to Sky Valley]".
    const known = (a.title.match(/\[([^\]]+)\]\s*$/) || [])[1];
    const hit = mine.filter(m => sameAlbum(m, a.artist, a.title) || (!!known && sameAlbum(m, a.artist, known)));
    const rank = (s: string) => ['owned', 'heard', 'listen', 'buy'].indexOf(s);
    const best = hit.sort((x, y) => rank(x.status) - rank(y.status))[0];
    if (best) a.mine = { id: best.id, status: best.status, rating: best.rating };
    a.charts.sort((x, y) => x.rank - y.rank);
  }
  return all.sort((x, y) => (y.score ?? -1) - (x.score ?? -1) || x.charts[0].rank - y.charts[0].rank);
}

/**
 * GET /api/coach/canon — the coach's must-listen pool.
 *   genre=doom      matches any primary or secondary genre containing the words
 *   from=1970&to=1979
 *   descriptor=atmospheric   matches any of RYM's descriptors (mood, theme, sound) containing the words
 *   chart=loc:brazil   only albums seen on charts whose address contains this
 *   mine=hide       leave out everything already on one of your lists (owned, heard, to hear, to buy)
 *   min_ratings=1000, limit=50 (500 at most)
 */
export async function canonRoute(db: D1Database, url: URL, json: Json): Promise<Response> {
  const q = url.searchParams;
  const where: string[] = [], args: unknown[] = [];
  const from = Number(q.get('from')), to = Number(q.get('to'));
  if (from) { where.push('year>=?'); args.push(from); }
  if (to) { where.push('year<=?'); args.push(to); }
  const chart = str(q.get('chart'), 120);
  if (chart) { where.push('instr(lower(chart),lower(?))>0'); args.push(chart); }
  const [rowsRes, albumsRes, chartsRes] = await Promise.all([
    db.prepare(`SELECT chart,rank,url,artist,title,released,year,type,genres,genres2,descriptors,avg,ratings,reviews,spotify_id FROM rym_items${where.length ? ' WHERE ' + where.join(' AND ') : ''} ORDER BY chart,rank`).bind(...args).all<ItemRow>(),
    db.prepare('SELECT id,artist,title,status,rating FROM albums').all<{ id: string; artist: string; title: string; status: string; rating: number | null }>(),
    db.prepare('SELECT chart,MAX(title) AS title,COUNT(*) AS pages,MAX(last_page) AS last_page,SUM(items) AS albums,MAX(captured_at) AS captured_at FROM rym_pages GROUP BY chart ORDER BY chart').all(),
  ]);
  let list = mergeCanon(rowsRes.results ?? [], albumsRes.results ?? []);
  const genre = norm(str(q.get('genre'), 80));
  if (genre) list = list.filter(a => [...a.genres, ...a.genres2].some(g => norm(g).includes(genre)));
  const descriptor = norm(str(q.get('descriptor'), 80));
  if (descriptor) list = list.filter(a => a.descriptors.some(d => norm(d).includes(descriptor)));
  const minRatings = Number(q.get('min_ratings')) || 0;
  if (minRatings) list = list.filter(a => (a.ratings ?? 0) >= minRatings);
  if (q.get('mine') === 'hide') list = list.filter(a => !a.mine);
  const limit = Math.min(500, Math.max(1, Number(q.get('limit')) || 50));
  return json({ total: list.length, albums: list.slice(0, limit), charts: chartsRes.results ?? [] });
}

/** GET /api/coach/rym/raw?chart=…&page=… — a saved chart page as RYM sent it, to read it again. */
export async function rymRawRoute(db: D1Database, media: R2Bucket, url: URL, json: Json): Promise<Response> {
  const chart = str(url.searchParams.get('chart'), 300), page = Number(url.searchParams.get('page'));
  const row = await db.prepare('SELECT raw_key FROM rym_pages WHERE chart=? AND page=?').bind(chart, page).first<{ raw_key: string | null }>();
  if (!row || !row.raw_key) return json({ error: 'That page has no saved HTML.' }, 404);
  const obj = await media.get(row.raw_key);
  if (!obj) return json({ error: 'That page has no saved HTML.' }, 404);
  return new Response(obj.body, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

/**
 * GET /api/rym/album?artist=…&title=… — the RYM average for one album, for its sheet in LIVEWIRE.
 * Answers {} when no saved chart has it.
 */
export async function rymAlbumRoute(db: D1Database, url: URL, json: Json): Promise<Response> {
  const artist = str(url.searchParams.get('artist'), 300), title = str(url.searchParams.get('title'), 300);
  if (!artist || !title) return json({ error: 'Artist and title are required.' }, 400);
  const rows = await db.prepare('SELECT chart,rank,url,artist,title,released,year,type,genres,genres2,descriptors,avg,ratings,reviews,spotify_id FROM rym_items WHERE lower(artist)=lower(?)')
    .bind(artist).all<ItemRow>();
  const hit = mergeCanon(rows.results ?? [], [{ id: 'this', artist, title, status: 'owned', rating: null }]).find(a => a.mine);
  return json(hit && hit.avg != null ? { avg: hit.avg, ratings: hit.ratings, url: hit.url } : {});
}
