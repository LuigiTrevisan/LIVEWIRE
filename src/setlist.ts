/**
 * Setlists: what was played on a night. The list you keep is your own note. Looking one up on
 * setlist.fm only proposes it; nothing from there is stored until you confirm (and edit) it.
 * Shared by the browser, the demo API and the Worker.
 */

export interface SetlistSet {
  /** null for the main set; e.g. "Encore" for the others. */
  name: string | null;
  songs: string[];
}

/** A setlist found on setlist.fm, trimmed to what the app shows. */
export interface SetlistCandidate {
  id: string;
  /** Page on setlist.fm. Shown as the source wherever the list is used. */
  url: string | null;
  /** YYYY-MM-DD */
  date: string | null;
  artist: string;
  venue: string | null;
  city: string | null;
  country: string | null;
  /** The tour the night belonged to, when setlist.fm knows it. */
  tour?: string | null;
  sets: SetlistSet[];
}

/** What the band has been playing lately, and the list worked out from it. */
export interface LikelySetlist {
  sets: SetlistSet[];
  /** How many recent shows it was worked out from. */
  basedOn: number;
  from: string | null;
  to: string | null;
}

export interface RecentSetlists {
  /** The band's page on setlist.fm, credited as the source of the likely list. */
  artistUrl: string | null;
  tour: string | null;
  /** The tour named on the show, when setlist.fm has no nights under it (so another tour is shown). */
  tourAsked?: string | null;
  recent: SetlistCandidate[];
  likely: LikelySetlist | null;
}

export const MAX_SETS = 12;
export const MAX_SONGS = 150;
export const MAX_SONG_LENGTH = 200;

export const setlistSongCount = (sets: SetlistSet[] | null | undefined) =>
  (sets ?? []).reduce((n, s) => n + s.songs.length, 0);

/**
 * One song per line. A line starting with # begins a new set ("# Encore"); a bare "#" begins an
 * unnamed one. Blank lines are ignored. Songs before the first # belong to the main set.
 */
export function parseSetlistText(text: string): SetlistSet[] {
  const sets: SetlistSet[] = [];
  let current: SetlistSet | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      const name = line.replace(/^#+\s*/, '').trim();
      current = { name: name || null, songs: [] };
      sets.push(current);
      continue;
    }
    if (!current) { current = { name: null, songs: [] }; sets.push(current); }
    current.songs.push(line);
  }
  return sets.filter(s => s.songs.length > 0);
}

/** The text a setlist is edited as. Reading it back with parseSetlistText gives the same list. */
export function formatSetlistText(sets: SetlistSet[] | null | undefined): string {
  const out: string[] = [];
  (sets ?? []).forEach((s, i) => {
    if (s.name || i > 0) out.push(s.name ? `# ${s.name}` : '#');
    out.push(...s.songs);
  });
  return out.join('\n');
}

export type SetlistPlan = { ok: true; value: SetlistSet[] | null } | { ok: false; error: string };

/** Checks anything that claims to be a setlist (API body, imported file). Empty means "no setlist". */
export function planSetlist(v: unknown): SetlistPlan {
  if (v === null || v === undefined || v === '') return { ok: true, value: null };
  if (!Array.isArray(v)) return { ok: false, error: 'Invalid setlist.' };
  if (v.length > MAX_SETS) return { ok: false, error: 'Too many songs in this setlist.' };
  const sets: SetlistSet[] = [];
  let total = 0;
  for (const raw of v) {
    if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { songs?: unknown }).songs)) return { ok: false, error: 'Invalid setlist.' };
    const r = raw as { name?: unknown; songs: unknown[] };
    const name = typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 60) : null;
    const songs = r.songs.map(x => (typeof x === 'string' ? x.trim() : '')).filter(Boolean);
    total += songs.length;
    if (total > MAX_SONGS || songs.some(s => s.length > MAX_SONG_LENGTH)) return { ok: false, error: 'Too many songs in this setlist.' };
    if (songs.length) sets.push({ name, songs });
  }
  return { ok: true, value: sets.length ? sets : null };
}

/** The database column holds JSON text; anything unreadable counts as no setlist. */
export function parseSetlistColumn(v: unknown): SetlistSet[] | null {
  if (Array.isArray(v)) { const p = planSetlist(v); return p.ok ? p.value : null; }
  if (typeof v !== 'string' || !v) return null;
  try { const p = planSetlist(JSON.parse(v)); return p.ok ? p.value : null; } catch { return null; }
}

/* ---------- setlist.fm ---------- */

export const SETLIST_API = 'https://api.setlist.fm/rest';

/** setlist.fm writes dates as dd-MM-yyyy. */
export const toSetlistFmDate = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};
const fromSetlistFmDate = (s: unknown): string | null => {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(String(s ?? ''));
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};

export function setlistSearchUrl(base: string, artist: string, isoDate: string): string | null {
  const date = toSetlistFmDate(isoDate);
  const name = artist.trim();
  if (!date || !name) return null;
  const q = new URLSearchParams({ artistName: name, date, p: '1' });
  return `${base}/1.0/search/setlists?${q}`;
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v ? [v] : []);

/** Turns a setlist.fm search answer into candidates. Entries with no songs are dropped. */
export function parseSetlistFm(json: unknown): SetlistCandidate[] {
  const out: SetlistCandidate[] = [];
  for (const raw of list(obj(json).setlist)) {
    const s = obj(raw);
    const venue = obj(s.venue);
    const city = obj(venue.city);
    const sets: SetlistSet[] = [];
    for (const rawSet of list(obj(s.sets).set)) {
      const set = obj(rawSet);
      const encore = Number(set.encore);
      const name = text(set.name) ?? (Number.isFinite(encore) && encore > 0 ? (encore > 1 ? `Encore ${encore}` : 'Encore') : null);
      const songs: string[] = [];
      for (const rawSong of list(set.song)) {
        const song = obj(rawSong);
        const title = text(song.name);
        if (!title) continue;
        const cover = text(obj(song.cover).name);
        songs.push((cover ? `${title} (${cover} cover)` : title).slice(0, MAX_SONG_LENGTH));
      }
      if (songs.length) sets.push({ name, songs });
    }
    const plan = planSetlist(sets);
    if (!plan.ok || !plan.value) continue;
    out.push({
      id: String(s.id ?? ''),
      url: text(s.url),
      date: fromSetlistFmDate(s.eventDate),
      artist: text(obj(s.artist).name) ?? '',
      venue: text(venue.name),
      city: text(city.name),
      country: text(obj(city.country).name),
      tour: text(obj(s.tour).name),
      sets: plan.value,
    });
  }
  return out;
}

/* ---------- the band's recent shows, and a likely setlist ---------- */

const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const plain = (v: string) => v.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function artistSearchUrl(base: string, artist: string): string | null {
  const name = artist.trim();
  if (!name) return null;
  return `${base}/1.0/search/artists?${new URLSearchParams({ artistName: name, sort: 'relevance', p: '1' })}`;
}

/** Their search is loose ("Acid Bath" also finds "Acid Bathroom"), so only an exact name counts. */
export function pickSetlistArtist(json: unknown, wanted: string): { mbid: string; name: string; url: string | null } | null {
  const want = plain(wanted);
  if (!want) return null;
  for (const raw of list(obj(json).artist)) {
    const a = obj(raw);
    const mbid = text(a.mbid);
    const name = text(a.name);
    if (mbid && MBID.test(mbid) && name && plain(name) === want) return { mbid, name, url: text(a.url) };
  }
  return null;
}

export function artistSetlistsUrl(base: string, mbid: string, page = 1): string | null {
  if (!MBID.test(mbid)) return null;
  return `${base}/1.0/artist/${mbid}/setlists?p=${Math.max(1, Math.floor(page))}`;
}

/** Fewer shows than this say nothing about what a night will be like. */
export const MIN_FOR_LIKELY = 3;

const daysBetween = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;

/** "CARTA DE ADEUS Tour" and "Carta de Adeus" are the same tour; "Sinfonia'26" is not. */
const tourWords = (v: string) => plain(v).replace(/\b(tour|turne|world|live|the)\b/g, ' ').replace(/\s+/g, ' ').trim();
export function sameTour(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = tourWords(a ?? '');
  const y = tourWords(b ?? '');
  if (x.length < 3 || y.length < 3) return false;
  return x === y || x.includes(y) || y.includes(x);
}

/**
 * The band's latest nights that already have a setlist, newest first. If the show names a tour and
 * setlist.fm has nights under it, those are the ones. Otherwise, if most of the newest nights belong
 * to one tour, only that tour counts; with too few from it, the last year of shows stands in.
 */
export function recentShows(found: SetlistCandidate[], today: string, max = 10, tourHint?: string | null): { tour: string | null; shows: SetlistCandidate[]; hintMatched: boolean } {
  // The same night can turn up on two pages when setlists are added while we read them.
  const unique = [...new Map(found.map(c => [c.id || `${c.date}|${c.venue}`, c])).values()];
  const played = unique
    .filter(c => c.date && c.date <= today && c.sets.length > 0)
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  if (!played.length) return { tour: null, shows: [], hintMatched: false };
  if (tourHint) {
    const asked = played.filter(c => sameTour(c.tour, tourHint));
    if (asked.length) return { tour: asked[0].tour ?? null, shows: asked.slice(0, max), hintMatched: true };
  }
  const newest = played[0];
  if (newest.tour) {
    const sameTourShows = played.filter(c => c.tour === newest.tour);
    if (sameTourShows.length >= MIN_FOR_LIKELY) return { tour: newest.tour, shows: sameTourShows.slice(0, max), hintMatched: false };
  }
  const lately = played.filter(c => daysBetween(c.date as string, newest.date as string) <= 365);
  return { tour: null, shows: lately.slice(0, max), hintMatched: false };
}

/**
 * A guess at the night: the songs played at most of the recent shows, in the order they usually come.
 * Needs a few shows to mean anything. Encore songs stay in an encore.
 */
export function predictSetlist(shows: SetlistCandidate[]): LikelySetlist | null {
  const n = shows.length;
  if (n < MIN_FOR_LIKELY) return null;
  interface Tally { name: string; shows: number; main: number; encore: number; pos: Record<'main' | 'encore', number>; }
  const tally = new Map<string, Tally>();
  for (const show of shows) {
    const seen = new Set<string>();
    for (const group of ['main', 'encore'] as const) {
      const songs = show.sets.filter(s => (/^encore/i.test(s.name ?? '') ? 'encore' : 'main') === group).flatMap(s => s.songs);
      songs.forEach((song, i) => {
        const key = plain(song.replace(/\s*\([^)]*cover\)\s*$/i, ''));
        if (!key) return;
        let t = tally.get(key);
        if (!t) { t = { name: song, shows: 0, main: 0, encore: 0, pos: { main: 0, encore: 0 } }; tally.set(key, t); }
        if (!seen.has(key)) { t.shows++; seen.add(key); }
        t[group]++;
        t.pos[group] += songs.length > 1 ? i / (songs.length - 1) : 0;
      });
    }
  }
  const need = Math.ceil(n / 2);
  const picked = [...tally.values()].filter(t => t.shows >= need);
  const order = (group: 'main' | 'encore') => picked
    .filter(t => (t.encore > t.main ? 'encore' : 'main') === group)
    .sort((a, b) => a.pos[group] / a[group] - b.pos[group] / b[group] || b.shows - a.shows || a.name.localeCompare(b.name))
    .map(t => t.name);
  const sets: SetlistSet[] = [];
  const main = order('main');
  const encore = order('encore');
  if (main.length) sets.push({ name: null, songs: main });
  if (encore.length) sets.push({ name: 'Encore', songs: encore });
  const plan = planSetlist(sets);
  if (!plan.ok || !plan.value) return null;
  const dates = shows.map(s => s.date).filter((d): d is string => !!d).sort();
  return { sets: plan.value, basedOn: n, from: dates[0] ?? null, to: dates[dates.length - 1] ?? null };
}

/* ---------- polite setlist.fm client ---------- */

export interface FmClientOptions {
  /** Pause between calls: setlist.fm allows about two a second per key. */
  gapMs?: number;
  /** How many times to try again after a 429 before giving up. */
  retries?: number;
  /** Never wait longer than this for one retry. */
  maxWaitMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

/** Seconds (or an HTTP date) from a Retry-After header, as milliseconds. */
export function retryAfterMs(header: string | null | undefined, now = Date.now()): number | null {
  if (!header) return null;
  const secs = Number(header);
  if (Number.isFinite(secs) && secs >= 0) return secs * 1000;
  const at = Date.parse(header);
  return Number.isFinite(at) ? Math.max(0, at - now) : null;
}

/**
 * Wraps fetch for setlist.fm: calls are spaced out (even when several arrive together)
 * and a 429 "busy" answer is retried after the wait the server asks for, instead of
 * being passed straight to the person.
 */
export function makeFmClient(
  doFetch: (url: string) => Promise<Response>,
  { gapMs = 550, retries = 2, maxWaitMs = 4000, sleep = ms => new Promise<void>(r => setTimeout(r, ms)), now = Date.now }: FmClientOptions = {},
): (url: string) => Promise<Response> {
  let nextSlot = 0;
  const waitTurn = async () => {
    const t = now();
    const slot = Math.max(t, nextSlot);
    nextSlot = slot + gapMs;
    if (slot > t) await sleep(slot - t);
  };
  return async url => {
    for (let attempt = 0; ; attempt++) {
      await waitTurn();
      const res = await doFetch(url);
      if (res.status !== 429 || attempt >= retries) return res;
      const asked = retryAfterMs(res.headers.get('retry-after'), now());
      const wait = Math.min(maxWaitMs, Math.max(asked ?? 1000, 1000));
      nextSlot = Math.max(nextSlot, now() + wait);
    }
  };
}
