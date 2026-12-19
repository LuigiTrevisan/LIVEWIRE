import { normName } from '../src/status';

/*
 * The To hear list as a Spotify playlist. The Worker holds the Spotify login (PKCE, so no client
 * secret) and rewrites the playlist whenever the list changes, from the app, the extensions or the
 * coach, and once an hour in case a change was missed.
 */

export interface SpotifyEnv {
  DB: D1Database;
  SPOTIFY_CLIENT_ID?: string;
  /** Only for local testing: stand-ins for Spotify. */
  SPOTIFY_API_BASE?: string;
  SPOTIFY_ACCOUNTS_BASE?: string;
}

export const PLAYLIST_NAME = 'LIVEWIRE · To hear';
const PLAYLIST_DESCRIPTION = 'Your To hear list from LIVEWIRE. LIVEWIRE keeps it up to date: heard albums leave, new ones arrive.';
const SCOPES = 'playlist-modify-private playlist-read-private';
/** A login started more than this long ago is stale. */
const LOGIN_WINDOW_MS = 10 * 60_000;
/** A sync that started this long ago and never finished no longer holds the lock. */
const LOCK_MS = 2 * 60_000;
/** An album no search found is looked for again after a week. */
const RETRY_MISSING_MS = 7 * 86_400_000;
/** Per run, so a long list is matched over a few runs instead of one that hits the Worker's limits. */
const SEARCHES_PER_RUN = 12;
const ALBUM_CALLS_PER_RUN = 10;

const api = (env: SpotifyEnv) => (env.SPOTIFY_API_BASE || 'https://api.spotify.com/v1').replace(/\/+$/, '');
const accounts = (env: SpotifyEnv) => (env.SPOTIFY_ACCOUNTS_BASE || 'https://accounts.spotify.com').replace(/\/+$/, '');
export const redirectUri = (origin: string) => `${origin}/api/spotify/callback`;

interface AuthRow {
  access_token: string | null; refresh_token: string | null; expires_at: number | null;
  user_id: string | null; user_name: string | null; playlist_id: string | null; pushed_hash: string | null;
  last_sync: string | null; last_error: string | null; needs_reconnect: number; connected_at: string | null;
  sync_started_at: number | null; pending: number;
  oauth_state: string | null; oauth_verifier: string | null; oauth_started_at: number | null;
}

const row = async (db: D1Database) => db.prepare('SELECT * FROM spotify WHERE id=1').first<AuthRow>();
const save = async (db: D1Database, fields: Partial<AuthRow>) => {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  await db.prepare(`INSERT INTO spotify(id,${keys.join(',')}) VALUES(1,${keys.map(() => '?').join(',')})
    ON CONFLICT(id) DO UPDATE SET ${keys.map(k => `${k}=excluded.${k}`).join(',')}`).bind(...keys.map(k => (fields as Record<string, unknown>)[k] ?? null)).run();
};

/* ---------- PKCE ---------- */

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomText = (n: number) => b64url(crypto.getRandomValues(new Uint8Array(n)));
export const challengeOf = async (verifier: string) => b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));

/** Where the Connect button sends the browser: Spotify's sign-in, with a fresh state and verifier kept here. */
export async function loginUrl(env: SpotifyEnv, origin: string): Promise<string> {
  if (!env.SPOTIFY_CLIENT_ID) throw new SpotifyError('Spotify is not set up on the server.', 500);
  const state = randomText(24), verifier = randomText(48);
  await save(env.DB, { oauth_state: state, oauth_verifier: verifier, oauth_started_at: Date.now() });
  const q = new URLSearchParams({
    client_id: env.SPOTIFY_CLIENT_ID, response_type: 'code', redirect_uri: redirectUri(origin), scope: SCOPES,
    state, code_challenge_method: 'S256', code_challenge: await challengeOf(verifier),
  });
  return `${accounts(env)}/authorize?${q}`;
}

export class SpotifyError extends Error {
  constructor(message: string, readonly status = 502, readonly reconnect = false) { super(message); }
}

interface Tokens { access_token: string; refresh_token?: string; expires_in: number }

async function tokenCall(env: SpotifyEnv, form: Record<string, string>): Promise<Tokens> {
  const res = await fetch(`${accounts(env)}/api/token`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<Tokens> & { error?: string; error_description?: string };
  if (!res.ok || !data.access_token) {
    // invalid_grant is a login Spotify no longer accepts: after six months, or when access was removed.
    throw new SpotifyError(data.error === 'invalid_grant' ? 'Spotify asks you to connect again.' : `Spotify refused the login (${data.error ?? res.status}).`,
      502, data.error === 'invalid_grant');
  }
  return data as Tokens;
}

/** Back from Spotify's sign-in: checks the state, trades the code for tokens and notes whose account it is. */
export async function finishLogin(env: SpotifyEnv, origin: string, code: string, state: string): Promise<void> {
  const r = await row(env.DB);
  if (!r?.oauth_state || !r.oauth_verifier || r.oauth_state !== state || Date.now() - (r.oauth_started_at ?? 0) > LOGIN_WINDOW_MS) {
    throw new SpotifyError('That Spotify sign-in is out of date. Start it again from LIVEWIRE.', 400);
  }
  const t = await tokenCall(env, {
    grant_type: 'authorization_code', code, redirect_uri: redirectUri(origin), client_id: env.SPOTIFY_CLIENT_ID ?? '', code_verifier: r.oauth_verifier,
  });
  const me = await caller(env, t.access_token)('GET', '/me');
  // Spotify signs in accounts its API then refuses (no Premium on the app's owner, or an account not in User Management).
  if (me.status !== 200) throw failed('your account', me);
  const user = me.data as { id?: string; display_name?: string };
  await save(env.DB, {
    access_token: t.access_token, refresh_token: t.refresh_token ?? r.refresh_token, expires_at: Date.now() + t.expires_in * 1000,
    user_id: user.id ?? null, user_name: user.display_name ?? user.id ?? null,
    needs_reconnect: 0, last_error: null, connected_at: new Date().toISOString(), pushed_hash: null,
    oauth_state: null, oauth_verifier: null, oauth_started_at: null,
  });
}

async function accessToken(env: SpotifyEnv, r: AuthRow): Promise<string> {
  if (r.access_token && (r.expires_at ?? 0) > Date.now() + 60_000) return r.access_token;
  if (!r.refresh_token) throw new SpotifyError('Spotify asks you to connect again.', 401, true);
  const t = await tokenCall(env, { grant_type: 'refresh_token', refresh_token: r.refresh_token, client_id: env.SPOTIFY_CLIENT_ID ?? '' });
  await save(env.DB, { access_token: t.access_token, refresh_token: t.refresh_token ?? r.refresh_token, expires_at: Date.now() + t.expires_in * 1000 });
  return t.access_token;
}

/* ---------- calls ---------- */

type Call = (method: string, path: string, body?: unknown) => Promise<{ status: number; data: Record<string, unknown> }>;

function caller(env: SpotifyEnv, token: string): Call {
  return async (method, path, body) => {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(path.startsWith('http') ? path : `${api(env)}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      if (res.status === 429 && attempt < 1) {
        const wait = Math.min(Number(res.headers.get('retry-after') ?? '2'), 5);
        await new Promise(r => setTimeout(r, wait * 1000));
        continue;
      }
      const text = await res.text();
      let data: Record<string, unknown> = {};
      try { data = JSON.parse(text) as Record<string, unknown>; } catch { data = text.trim() ? { error: { message: text.trim().slice(0, 200) } } : {}; }
      if (res.status === 401) throw new SpotifyError('Spotify asks you to connect again.', 401, true);
      return { status: res.status, data };
    }
  };
}

const failed = (what: string, r: { status: number; data: Record<string, unknown> }) =>
  new SpotifyError(`Spotify refused ${what} (${r.status}${(r.data.error as { message?: string })?.message ? `: ${(r.data.error as { message?: string }).message}` : ''}).`);

/* ---------- matching ---------- */

export const albumIdFromLink = (link: string | null | undefined): string | null =>
  link?.match(/^https?:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?album\/([A-Za-z0-9]{22})/)?.[1] ?? null;

interface Candidate { id: string; name: string; album_type?: string; artists?: { name: string }[]; total_tracks?: number }

/** Looser than normName, for matching against Spotify: curly quotes, punctuation and "&" against "and" stop mattering. */
export const looseKey = (s: string): string =>
  normName(s).replace(/[\u2018\u2019`]/g, "'").replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim();
const looseTitle = (s: string): string => looseKey(s.replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/\s+[-\u2013\u2014]\s+.*$/, ''));

/** "Cult of Luna & Julie Christmas" is two artists on Spotify: either the whole credit or its first name has to be there. */
export const artistNames = (artist: string): string[] => {
  const parts = artist.split(/\s*(?:&|,|\+|\bx\b|\band\b|\bwith\b|\bfeat\.?|\bft\.?)\s*/i).map(p => p.trim()).filter(Boolean);
  return [...new Set([looseKey(artist), ...(parts.length > 1 ? [looseKey(parts[0])] : [])])];
};

/** The best search result for an album: same band, same title once Spotify's edition words are gone, a real album first. */
export function pickAlbum(items: Candidate[], artist: string, title: string): string | null {
  const names = artistNames(artist);
  const ok = items.filter(c => {
    if (!c?.id) return false;
    const theirs = (c.artists ?? []).map(a => looseKey(a.name));
    const together = looseKey((c.artists ?? []).map(a => a.name).join(' & '));
    return (theirs.some(n => names.includes(n)) || names.includes(together)) && looseTitle(c.name) === looseTitle(title);
  });
  const score = (c: Candidate) => (looseKey(c.name) === looseKey(title) ? 0 : 1) + (c.album_type === 'album' ? 0 : 2);
  return ok.sort((a, b) => score(a) - score(b))[0]?.id ?? null;
}

async function search(call: Call, artist: string, title: string): Promise<string | null> {
  const bare = title.replace(/\s*[([][^)\]]*[)\]]/g, '').trim() || title;
  const first = artist.split(/\s*(?:&|,)\s*/)[0] || artist;
  // The plain search usually finds it in one call; the filtered one catches the rest.
  for (const q of [`${artist} ${bare}`, `album:${bare} artist:${first}`]) {
    const r = await call('GET', `/search?${new URLSearchParams({ q, type: 'album', limit: '10' })}`);
    if (r.status !== 200) throw failed('a search', r);
    const found = pickAlbum(((r.data.albums as { items?: Candidate[] })?.items ?? []), artist, title);
    if (found) return found;
  }
  return null;
}

const tracksKey = (id: string) => `sp:tracks:${id}`;
const uris = (items: unknown): string[] =>
  (Array.isArray(items) ? items : []).map(t => (t as { uri?: string })?.uri).filter((u): u is string => typeof u === 'string' && u.startsWith('spotify:track:'));

/** Track lists for albums not seen before: the batch call when Spotify allows it, one album at a time when not. */
async function fetchTracks(call: Call, ids: string[], budget: { calls: number }): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const rest = async (id: string, first: string[], total: number) => {
    const all = [...first];
    while (all.length < total && budget.calls > 0) {
      budget.calls--;
      const r = await call('GET', `/albums/${id}/tracks?limit=50&offset=${all.length}`);
      if (r.status !== 200) throw failed("an album's tracks", r);
      const more = uris(r.data.items);
      if (!more.length) break;
      all.push(...more);
    }
    return all;
  };
  let batch = true;
  for (let i = 0; i < ids.length && budget.calls > 0; i += 20) {
    const chunk = ids.slice(i, i + 20);
    if (batch) {
      budget.calls--;
      const r = await call('GET', `/albums?ids=${chunk.join(',')}`);
      if (r.status === 200 && Array.isArray(r.data.albums)) {
        for (const a of r.data.albums as { id?: string; tracks?: { items?: unknown; total?: number } }[]) {
          if (!a?.id) continue;
          out.set(a.id, await rest(a.id, uris(a.tracks?.items), a.tracks?.total ?? 0));
        }
        continue;
      }
      if (r.status !== 403 && r.status !== 404) throw failed('the albums', r);
      batch = false; // this app's tier has no batch call: one at a time from here
    }
    for (const id of chunk) {
      if (budget.calls <= 0) break;
      out.set(id, await rest(id, [], Number.MAX_SAFE_INTEGER));
    }
  }
  return out;
}

const hashOf = async (list: string[]) =>
  b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(list.join('\n')))));

/* ---------- the sync ---------- */

export interface SyncResult { ran: boolean; reason?: string; albums?: number; matched?: number; missing?: number; pending?: number; tracks?: number }

/**
 * Brings the playlist in line with the To hear list, newest album first. Without `force` it changes
 * nothing when the list is the same as the last one it wrote.
 */
export async function syncToHear(env: SpotifyEnv, force = false): Promise<SyncResult> {
  const r = await row(env.DB);
  if (!r?.refresh_token || r.needs_reconnect) return { ran: false, reason: 'not connected' };
  if (r.sync_started_at && Date.now() - r.sync_started_at < LOCK_MS) {
    await save(env.DB, { pending: 1 });
    return { ran: false, reason: 'busy' };
  }
  await save(env.DB, { sync_started_at: Date.now(), pending: 0 });
  try {
    const call = caller(env, await accessToken(env, r));
    const albums = ((await env.DB.prepare(`SELECT id,artist,title,link,spotify_id,spotify_checked_at FROM albums WHERE status='listen' ORDER BY created_at DESC, rowid DESC`)
      .all<{ id: string; artist: string; title: string; link: string | null; spotify_id: string | null; spotify_checked_at: string | null }>()).results ?? []);

    // 1. Each album's id on Spotify: its link, a match kept from before, or a search.
    let searches = SEARCHES_PER_RUN, unresolved = 0;
    const ids = new Map<string, string>();
    const updates: D1PreparedStatement[] = [];
    for (const a of albums) {
      const linked = albumIdFromLink(a.link);
      if (linked) { ids.set(a.id, linked); continue; }
      if (a.spotify_id) { ids.set(a.id, a.spotify_id); continue; }
      const checked = a.spotify_checked_at ? Date.parse(a.spotify_checked_at) : 0;
      if (a.spotify_id === '' && Date.now() - checked < RETRY_MISSING_MS) continue;
      if (searches <= 0) { unresolved++; continue; }
      searches--;
      const found = await search(call, a.artist, a.title);
      updates.push(env.DB.prepare('UPDATE albums SET spotify_id=?,spotify_checked_at=? WHERE id=?').bind(found ?? '', new Date().toISOString(), a.id));
      if (found) ids.set(a.id, found);
    }
    if (updates.length) await env.DB.batch(updates);

    // 2. Their tracks, kept so a sync after the first one costs Spotify almost nothing.
    const wanted = [...new Set(ids.values())];
    const keptRows = wanted.length
      ? ((await env.DB.prepare(`SELECT key,data FROM facts WHERE key IN (${wanted.map(() => '?').join(',')})`).bind(...wanted.map(tracksKey)).all<{ key: string; data: string }>()).results ?? [])
      : [];
    const tracks = new Map<string, string[]>();
    for (const k of keptRows) { try { tracks.set(k.key.slice(tracksKey('').length), JSON.parse(k.data)); } catch { /* fetched again below */ } }
    const budget = { calls: ALBUM_CALLS_PER_RUN };
    const fetched = await fetchTracks(call, wanted.filter(id => !tracks.has(id)), budget);
    if (fetched.size) {
      await env.DB.batch([...fetched].map(([id, list]) =>
        env.DB.prepare('INSERT INTO facts(key,data,checked_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET data=excluded.data,checked_at=excluded.checked_at')
          .bind(tracksKey(id), JSON.stringify(list), Date.now())));
      for (const [id, list] of fetched) tracks.set(id, list);
    }
    unresolved += wanted.filter(id => !tracks.has(id)).length;

    // 3. The playlist, in list order. Albums still being matched are left out until a later run.
    const list: string[] = [];
    const seen = new Set<string>();
    for (const a of albums) {
      const id = ids.get(a.id);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      list.push(...(tracks.get(id) ?? []));
    }
    const hash = await hashOf(list);
    let playlist = r.playlist_id;
    if (!force && playlist && hash === r.pushed_hash) {
      await save(env.DB, { sync_started_at: null, last_sync: new Date().toISOString(), last_error: null, pending: unresolved ? 1 : 0 });
      return { ran: true, reason: 'unchanged', albums: albums.length, matched: seen.size, pending: unresolved, tracks: list.length };
    }
    const write = async (id: string) => {
      const first = await call('PUT', `/playlists/${id}/items`, { uris: list.slice(0, 100) });
      if (first.status === 404) return false;
      if (first.status >= 300) throw failed('the playlist', first);
      for (let i = 100; i < list.length; i += 100) {
        const more = await call('POST', `/playlists/${id}/items`, { uris: list.slice(i, i + 100) });
        if (more.status >= 300) throw failed('the playlist', more);
      }
      return true;
    };
    if (!playlist || !(await write(playlist))) {
      // No playlist yet, or it was deleted in Spotify: make a new one.
      const made = await call('POST', '/me/playlists', { name: PLAYLIST_NAME, description: PLAYLIST_DESCRIPTION, public: false });
      if (made.status >= 300 || typeof made.data.id !== 'string') throw failed('a new playlist', made);
      playlist = made.data.id;
      await save(env.DB, { playlist_id: playlist });
      await write(playlist);
    }
    await save(env.DB, { pushed_hash: hash, last_sync: new Date().toISOString(), last_error: null, sync_started_at: null, pending: unresolved ? 1 : 0 });
    const missing = albums.filter(a => !ids.has(a.id) && a.spotify_id === '').length;
    return { ran: true, albums: albums.length, matched: seen.size, missing, pending: unresolved, tracks: list.length };
  } catch (e) {
    const err = e instanceof SpotifyError ? e : new SpotifyError('The playlist could not be updated.');
    if (!(e instanceof SpotifyError)) console.error('[SPOTIFY]', e instanceof Error ? e.message : String(e));
    await save(env.DB, { sync_started_at: null, last_error: err.message, ...(err.reconnect ? { needs_reconnect: 1 } : {}), pending: 1 });
    throw err;
  }
}

/** What the Spotify panel shows. */
export async function spotifyStatus(env: SpotifyEnv) {
  const r = await row(env.DB);
  const missing = ((await env.DB.prepare(`SELECT id,artist,title FROM albums WHERE status='listen' AND spotify_id='' AND (link IS NULL OR link NOT LIKE '%open.spotify.com/%album/%') ORDER BY created_at DESC`)
    .all<{ id: string; artist: string; title: string }>()).results ?? []);
  const waiting = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM albums WHERE status='listen' AND spotify_id IS NULL AND (link IS NULL OR link NOT LIKE '%open.spotify.com/%album/%')`).first<{ n: number }>())?.n ?? 0;
  return {
    configured: !!env.SPOTIFY_CLIENT_ID,
    waiting,
    connected: !!r?.refresh_token && !r.needs_reconnect,
    needsReconnect: !!r?.needs_reconnect,
    user: r?.user_name ?? null,
    playlist: r?.playlist_id ? `https://open.spotify.com/playlist/${r.playlist_id}` : null,
    lastSync: r?.last_sync ?? null,
    error: r?.last_error ?? null,
    pending: !!r?.pending,
    missing,
  };
}

/** Forgets the login but keeps the playlist, so connecting again keeps using the same one. */
export async function disconnect(env: SpotifyEnv) {
  await save(env.DB, { access_token: null, refresh_token: null, expires_at: null, needs_reconnect: 0, last_error: null, pushed_hash: null });
}
