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
  sets: SetlistSet[];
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
      sets: plan.value,
    });
  }
  return out;
}
