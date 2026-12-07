import type { Album, AlbumStatus, Artist } from './types';
import { normName } from './status';

const nap = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

/* ---------- the library ---------- */

export const ALBUM_STATUSES: AlbumStatus[] = ['owned', 'buy', 'listen', 'heard'];
export const isAlbumStatus = (v: unknown): v is AlbumStatus => ALBUM_STATUSES.includes(v as AlbumStatus);

/** Albums that belong to a band, matched by name so they follow the band however it was added. */
export const albumsOfBand = (albums: Album[], band: Pick<Artist, 'name'>): Album[] => {
  const key = normName(band.name);
  return albums.filter(a => normName(a.artist) === key);
};

/** The tracked band an album is by, if any. */
export const bandOfAlbum = (album: Pick<Album, 'artist'>, artists: Artist[]): Artist | undefined => {
  const key = normName(album.artist);
  return artists.find(a => normName(a.name) === key);
};

export const sortAlbums = (list: Album[]): Album[] =>
  [...list].sort((a, b) => normName(a.artist).localeCompare(normName(b.artist)) || (a.year ?? 9999) - (b.year ?? 9999) || normName(a.title).localeCompare(normName(b.title)));

/**
 * Whether two entries for the same album cannot both exist. Each list holds an album once, and an album cannot be
 * owned, on the buying list and heard-and-passed-on at the same time. The to-hear queue is the exception: you can
 * queue a CD you own, or one you are about to buy, without having heard it.
 */
export const listsClash = (a: AlbumStatus, b: AlbumStatus): boolean => a === b || (a !== 'listen' && b !== 'listen');

/**
 * The same record (a band's album) already in the library. With `status`, only an entry that would clash with adding
 * the album to that list counts (see listsClash); without it, an entry on any list does.
 */
export const findDuplicate = (albums: Album[], artist: string, title: string, ignoreId?: string, status?: AlbumStatus): Album | undefined =>
  albums.find(a => a.id !== ignoreId && normName(a.artist) === normName(artist) && normName(a.title) === normName(title) && (!status || listsClash(a.status, status)));

/** When an album moves to another list: the entry that is already there, if the move would clash with it. */
export const findTwin = (albums: Album[], album: Album, to: AlbumStatus): Album | undefined =>
  findDuplicate(albums, album.artist, album.title, album.id, to);

export interface MusicTotals { owned: number; buy: number; listen: number; heard: number; bands: number; spent: Record<string, number>; rated: number; average: number | null }
export const musicTotals = (albums: Album[]): MusicTotals => {
  const t: MusicTotals = { owned: 0, buy: 0, listen: 0, heard: 0, bands: new Set(albums.filter(a => a.status === 'owned').map(a => normName(a.artist))).size, spent: {}, rated: 0, average: null };
  let sum = 0;
  for (const a of albums) {
    t[a.status]++;
    if (a.status === 'owned' && typeof a.rating === 'number') { t.rated++; sum += a.rating; }
    if (a.status === 'owned' && a.price && a.price > 0) { const c = a.currency || 'BRL'; t.spent[c] = (t.spent[c] ?? 0) + a.price; }
  }
  if (t.rated) t.average = Math.round((sum / t.rated) * 10) / 10;
  return t;
};

/** Best rated first; unrated ones last, in the usual order. */
export const sortByRating = (list: Album[]): Album[] =>
  sortAlbums(list).sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1));

/* ---------- MusicBrainz and Cover Art Archive (both free, no account) ---------- */

export interface MbArtist { mbid: string; name: string; country?: string; hint?: string; genre?: string }
export interface MbAlbum { mbid: string; title: string; year?: number; kind?: string; artist?: string; label?: string; barcode?: string }

const MB = 'https://musicbrainz.org/ws/2';
/** MusicBrainz throttles anonymous clients harder, so the contact address matters. */
export const MB_USER_AGENT = 'LIVEWIRE/1.0 ( https://livewire.trevisan.dev )';

/** What to show as an album's cover: your own picture first, then the Cover Art Archive. */
export type CoverSource = Partial<Pick<Album, 'id' | 'title' | 'mbid' | 'cover_data' | 'has_cover' | 'cover_v'>>;
export const albumCover = (a: CoverSource): string | null =>
  a.cover_data || (a.has_cover && a.id ? `/api/albums/${encodeURIComponent(a.id)}/cover?v=${a.cover_v ?? 0}` : null) || (a.mbid ? coverUrl(a.mbid) : null);

/** Cover art, straight from the Cover Art Archive. Missing covers just fail to load and the UI shows a placeholder. */
export const coverUrl = (mbid: string, size: 250 | 500 = 250) => `https://coverartarchive.org/release-group/${encodeURIComponent(mbid)}/front-${size}`;

const asArray = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const yearOf = (v: unknown): number | undefined => { const m = /^(\d{4})/.exec(String(v ?? '')); return m ? Number(m[1]) : undefined; };
const titleCase = (s: string) => s.replace(/\b\p{L}/gu, c => c.toUpperCase());
const creditName = (v: unknown): string | undefined => {
  const parts = asArray(v).map(c => `${str(c.name) ?? str((c.artist as Record<string, unknown> | undefined)?.name) ?? ''}${str(c.joinphrase) ?? ''}`);
  return parts.join('').trim() || undefined;
};

export function parseArtists(json: unknown): MbArtist[] {
  return asArray((json as { artists?: unknown })?.artists).flatMap(a => {
    const mbid = str(a.id), name = str(a.name);
    if (!mbid || !name) return [];
    const tags = asArray(a.tags).filter(t => str(t.name)).sort((x, y) => Number(y.count ?? 0) - Number(x.count ?? 0));
    return [{ mbid, name, country: str((a.area as Record<string, unknown> | undefined)?.name) ?? str(a.country), hint: str(a.disambiguation), genre: tags[0] ? titleCase(String(tags[0].name)) : undefined }];
  });
}

const SKIP_SECONDARY = /live|compilation|soundtrack|remix|dj-mix|mixtape|demo|spokenword|interview|audiobook/i;
export function parseReleaseGroups(json: unknown, opts: { studioOnly?: boolean } = {}): MbAlbum[] {
  const out = asArray((json as { 'release-groups'?: unknown })?.['release-groups']).flatMap(g => {
    const mbid = str(g.id), title = str(g.title);
    if (!mbid || !title) return [];
    const secondary = (Array.isArray(g['secondary-types']) ? (g['secondary-types'] as unknown[]) : []).map(String);
    if (opts.studioOnly && secondary.some(s => SKIP_SECONDARY.test(s))) return [];
    return [{ mbid, title, year: yearOf(g['first-release-date']), kind: str(g['primary-type']), artist: creditName(g['artist-credit']) }];
  });
  return out.sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999) || a.title.localeCompare(b.title));
}

export function parseReleases(json: unknown): MbAlbum[] {
  const seen = new Set<string>();
  return asArray((json as { releases?: unknown })?.releases).flatMap(r => {
    const rg = (r['release-group'] ?? {}) as Record<string, unknown>;
    const mbid = str(rg.id), title = str(r.title);
    if (!mbid || !title || seen.has(mbid)) return [];
    seen.add(mbid);
    const label = asArray(r['label-info']).map(l => str((l.label as Record<string, unknown> | undefined)?.name)).find(Boolean);
    return [{ mbid, title, year: yearOf(r.date) ?? yearOf(rg['first-release-date']), kind: str(rg['primary-type']), artist: creditName(r['artist-credit']), label, barcode: str(r.barcode) }];
  });
}

/** Strip characters that mean something in a Lucene query. */
const lucene = (s: string) => s.replace(/[+\-&|!(){}[\]^"~*?:\\/]/g, ' ').replace(/\s+/g, ' ').trim();

export type MusicQuery =
  | { kind: 'artists'; q: string }
  | { kind: 'albums'; artistMbid: string }
  | { kind: 'search'; q: string; artist?: string }
  | { kind: 'barcode'; code: string };

export function musicUrl(q: MusicQuery): string | null {
  switch (q.kind) {
    case 'artists': { const s = lucene(q.q); return s.length < 2 ? null : `${MB}/artist?query=${encodeURIComponent(s)}&limit=8&fmt=json`; }
    case 'albums': return /^[0-9a-f-]{36}$/i.test(q.artistMbid) ? `${MB}/release-group?artist=${q.artistMbid}&type=album|ep&limit=100&fmt=json` : null;
    case 'search': {
      const s = lucene(q.q); if (s.length < 2) return null;
      const a = q.artist ? lucene(q.artist) : '';
      return `${MB}/release-group?query=${encodeURIComponent(`releasegroup:(${s})${a ? ` AND artist:(${a})` : ''}`)}&limit=10&fmt=json`;
    }
    case 'barcode': { const c = q.code.replace(/\D/g, ''); return c.length < 8 || c.length > 14 ? null : `${MB}/release?query=${encodeURIComponent(`barcode:${c}`)}&limit=10&fmt=json`; }
  }
}

/**
 * A fetch that spaces requests at least `gap` ms apart, answers repeats from memory and shares identical in-flight requests.
 * MusicBrainz allows about one request per second per address, and one search can trigger several.
 */
export function createThrottledFetch(base: typeof fetch, opts: { gap?: number; keep?: number; now?: () => number; sleep?: (ms: number) => Promise<void> } = {}): typeof fetch {
  const gap = opts.gap ?? 1100, keep = opts.keep ?? 10 * 60_000;
  const now = opts.now ?? Date.now, sleep = opts.sleep ?? nap;
  const memory = new Map<string, { at: number; body: string }>();
  const inflight = new Map<string, Promise<{ status: number; body: string; retryAfter: string | null }>>();
  let chain: Promise<unknown> = Promise.resolve();
  let lastStart = -Infinity;
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const key = String(input);
    const hit = memory.get(key);
    if (hit && now() - hit.at < keep) return new Response(hit.body, { status: 200, headers: { 'content-type': 'application/json' } });
    let pending = inflight.get(key);
    if (!pending) {
      const run = chain.then(async () => {
        const wait = lastStart + gap - now();
        if (wait > 0) await sleep(wait);
        lastStart = now();
        const r = await base(input, init);
        return { status: r.status, body: await r.text(), retryAfter: r.headers.get('retry-after') };
      });
      chain = run.catch(() => undefined);
      pending = run.finally(() => inflight.delete(key));
      inflight.set(key, pending);
    }
    const res = await pending;
    if (res.status === 200) memory.set(key, { at: now(), body: res.body });
    return new Response(res.body, { status: res.status, headers: res.retryAfter ? { 'retry-after': res.retryAfter } : undefined });
  }) as typeof fetch;
}

/** The browser's own connection to MusicBrainz: your address, not a shared one, and never faster than it allows. */
export const mbFetch: typeof fetch = createThrottledFetch((i, n) => globalThis.fetch(i, n));

export type MusicResult = { artists: MbArtist[] } | { albums: MbAlbum[] };

/** Runs one lookup. `doFetch` is the browser's fetch (demo mode) or the Worker's (with a User-Agent, as MusicBrainz asks). */
export interface LookupOptions { retries?: number; sleep?: (ms: number) => Promise<void> }

export async function musicLookup(q: MusicQuery, doFetch: typeof fetch = fetch, headers: Record<string, string> = {}, opts: LookupOptions = {}): Promise<MusicResult> {
  const url = musicUrl(q);
  const empty: MusicResult = q.kind === 'artists' ? { artists: [] } : { albums: [] };
  if (!url) return empty;
  const sleep = opts.sleep ?? nap;
  let r: Response | undefined;
  // MusicBrainz answers 503 when too many requests arrive at once (shared addresses hit this a lot). Waiting a moment usually fixes it.
  for (let attempt = 0; attempt <= (opts.retries ?? 2); attempt++) {
    try { r = await doFetch(url, { headers: { accept: 'application/json', ...headers } }); }
    catch { throw new Error('Music lookup is not available right now.'); }
    if (r.status !== 503 && r.status !== 429) break;
    const wait = Number(r.headers.get('retry-after'));
    await sleep(Number.isFinite(wait) && wait > 0 ? Math.min(wait * 1000, 2500) : 1200 + attempt * 600);
  }
  if (!r) throw new Error('Music lookup is not available right now.');
  if (r.status === 503 || r.status === 429) throw new Error('Music lookup is busy. Try again in a moment.');
  if (!r.ok) throw new Error('Music lookup is not available right now.');
  const json = await r.json();
  if (q.kind === 'artists') return { artists: parseArtists(json) };
  if (q.kind === 'barcode') return { albums: parseReleases(json) };
  return { albums: parseReleaseGroups(json, { studioOnly: q.kind === 'albums' }) };
}

/* ---------- validating an album (shared by the demo API and the Worker) ---------- */

const text = (v: unknown, max = 300): string | null => { const s = typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim(); return s ? s.slice(0, max) : null; };
const isHttp = (s: string) => /^https?:\/\/\S+$/i.test(s);
const isIsoDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** A cover you add yourself is stored with the album as a small picture (about 15 KB). */
export const COVER_MAX_CHARS = 90_000;

export type AlbumFields = Omit<Album, 'id' | 'created_at'>;
export type AlbumPlan = { ok: true; fields: AlbumFields } | { ok: false; error: string };

/** Checks a form payload and returns clean fields. `base` is the album being edited, if any. */
export function planAlbum(input: Record<string, unknown>, base?: Album): AlbumPlan {
  const pick = <K extends keyof Album>(k: K): unknown => (k in input ? input[k] : base?.[k]);
  const artist = text(pick('artist'));
  const title = text(pick('title'));
  if (!artist) return { ok: false, error: 'Band name is required.' };
  if (!title) return { ok: false, error: 'Album title is required.' };
  const status = pick('status') ?? 'owned';
  if (!isAlbumStatus(status)) return { ok: false, error: 'Invalid album list.' };
  const yearRaw = pick('year');
  let year: number | null = null;
  if (yearRaw !== null && yearRaw !== undefined && yearRaw !== '') {
    year = Number(yearRaw);
    if (!Number.isInteger(year) || year < 1877 || year > new Date().getFullYear() + 2) return { ok: false, error: 'Year must be a valid year.' };
  }
  const priceRaw = pick('price');
  let price: number | null = null;
  if (priceRaw !== null && priceRaw !== undefined && priceRaw !== '') {
    price = Number(String(priceRaw).replace(',', '.'));
    if (!Number.isFinite(price)) return { ok: false, error: 'Price must be a number.' };
    if (price < 0) return { ok: false, error: 'Price cannot be negative.' };
  }
  const ratingRaw = pick('rating');
  let rating: number | null = null;
  if (ratingRaw !== null && ratingRaw !== undefined && ratingRaw !== '') {
    rating = Number(String(ratingRaw).replace(',', '.'));
    if (!Number.isFinite(rating) || rating < 1 || rating > 10) return { ok: false, error: 'Rating must be between 1 and 10.' };
    rating = Math.round(rating * 10) / 10;
  }
  const link = text(pick('link'), 500);
  if (link && !isHttp(link)) return { ok: false, error: 'Link must start with http:// or https://.' };
  const bought = text(pick('bought_on'));
  if (bought && !isIsoDate(bought)) return { ok: false, error: 'Date must be in YYYY-MM-DD format.' };
  const mbid = text(pick('mbid'), 64);
  if (mbid && !/^[0-9a-f-]{36}$/i.test(mbid)) return { ok: false, error: 'Invalid album reference.' };
  const barcode = text(pick('barcode'), 20)?.replace(/\D/g, '') || null;
  const cover = pick('cover_data');
  const cover_data = typeof cover === 'string' && cover ? cover : null;
  if (cover_data && (!/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(cover_data) || cover_data.length > COVER_MAX_CHARS)) return { ok: false, error: 'This cover image is not valid.' };
  return { ok: true, fields: {
    artist, title, year, status, mbid, barcode, cover_data, rating,
    label: text(pick('label')), edition: text(pick('edition')),
    price, currency: price === null ? null : text(pick('currency'), 8) ?? 'BRL',
    bought_on: status === 'owned' ? bought : null,
    link, notes: text(pick('notes'), 2000),
  } };
}

export const MAX_BULK_ALBUMS = 200;
export type BulkPlan = { ok: true; fields: AlbumFields[]; skipped: number } | { ok: false; error: string };

/** Checks a batch of albums. Already-owned and repeated ones are skipped (counted), invalid ones too; the rest come back clean. */
export function planBulkAlbums(inputs: unknown, existing: { artist: string; title: string; status?: AlbumStatus }[]): BulkPlan {
  if (!Array.isArray(inputs) || inputs.length === 0) return { ok: false, error: 'Nothing to add.' };
  if (inputs.length > MAX_BULK_ALBUMS) return { ok: false, error: 'Too many albums at once.' };
  // What is already there (and what this batch has added so far), by album: the lists it is on.
  const keyOf = (artist: string, title: string) => `${normName(artist)}\u0000${normName(title)}`;
  const seen = new Map<string, AlbumStatus[]>();
  for (const a of existing) seen.set(keyOf(a.artist, a.title), [...(seen.get(keyOf(a.artist, a.title)) ?? []), (a as { status?: AlbumStatus }).status ?? 'owned']);
  const fields: AlbumFields[] = [];
  let skipped = 0;
  for (const raw of inputs) {
    const plan = planAlbum((raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>);
    if (!plan.ok) { skipped++; continue; }
    const key = keyOf(plan.fields.artist, plan.fields.title);
    const lists = seen.get(key) ?? [];
    if (lists.some(s => listsClash(s, plan.fields.status))) { skipped++; continue; }
    seen.set(key, [...lists, plan.fields.status]);
    fields.push(plan.fields);
  }
  return { ok: true, fields, skipped };
}
