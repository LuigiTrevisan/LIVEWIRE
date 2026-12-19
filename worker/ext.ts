import { normName } from '../src/status';
import { cleanCoach } from '../src/coach';
import { cleanProfile, genreLine, lifeLine } from '../src/bandProfile';

/*
 * What the Spotify extensions (Spicetify on the PC, the Android patch on the phone) may ask LIVEWIRE.
 * They hold their own service token, which opens these routes and nothing else.
 */

/** The page the desktop extension runs in. The Android one sends no Origin. */
export const EXT_ORIGINS = ['https://xpui.app.spotify.com'];

export function extCors(request: Request): Record<string, string> {
  const origin = request.headers.get('origin') ?? '';
  if (!EXT_ORIGINS.includes(origin)) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET,POST,OPTIONS',
    'access-control-allow-headers': 'content-type,cf-access-client-id,cf-access-client-secret',
    'access-control-max-age': '86400',
    vary: 'Origin',
  };
}

/** Spotify adds "(2016 Remaster)", "(Deluxe Edition)" or " - Remastered" to titles; LIVEWIRE usually has the plain one. */
export const bareTitle = (s: string): string => normName(s.replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/\s+[-\u2013\u2014]\s+.*$/, ''));
export const sameAlbum = (a: { artist: string; title: string }, artist: string, title: string): boolean =>
  normName(a.artist) === normName(artist) && (normName(a.title) === normName(title) || (!!bareTitle(title) && bareTitle(a.title) === bareTitle(title)));

interface AlbumRow { id: string; artist: string; title: string; year: number | null; status: string; rating: number | null; coach: string | null; link: string | null }
const ALBUM_FIELDS = 'id,artist,title,year,status,rating,coach,link';
const shape = (r: AlbumRow) => ({ id: r.id, artist: r.artist, title: r.title, year: r.year, status: r.status, rating: r.rating, coach: cleanCoach(r.coach) });
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const isRating = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 10 && Math.round(v * 2) === v * 2;

type Json = (data: unknown, status?: number) => Response;

export async function extRoute(request: Request, db: D1Database, url: URL, json: Json, newId: () => string): Promise<Response | null> {
  const find = async (artist: string, title: string) => {
    const rows = await db.prepare(`SELECT ${ALBUM_FIELDS} FROM albums`).all<AlbumRow>();
    const all = (rows.results ?? []).filter(r => sameAlbum(r, artist, title));
    // The same album can sit on two lists (a CD you own and once heard): the collection wins.
    const rank = (s: string) => ['owned', 'heard', 'listen', 'buy'].indexOf(s);
    return all.sort((a, b) => rank(a.status) - rank(b.status))[0] ?? null;
  };

  if (url.pathname === '/api/ext/album' && request.method === 'GET') {
    const artist = text(url.searchParams.get('artist'), 300), title = text(url.searchParams.get('title'), 300);
    if (!artist || !title) return json({ error: 'Artist and title are required.' }, 400);
    const hit = await find(artist, title);
    return json({ album: hit ? shape(hit) : null });
  }

  if (url.pathname === '/api/ext/album' && request.method === 'POST') {
    let b: Record<string, unknown>;
    try { b = (await request.json()) as Record<string, unknown>; } catch { return json({ error: 'Send JSON.' }, 400); }
    const artist = text(b.artist, 300), title = text(b.title, 300);
    if (!artist || !title) return json({ error: 'Artist and title are required.' }, 400);
    const hit = await find(artist, title);
    if (hit) return json({ album: shape(hit), created: false });
    // Spotify's edition words stay out of LIVEWIRE: "Dopethrone (Deluxe Edition)" is filed as Dopethrone.
    const clean = title.replace(/\s*[([][^)\]]*(remaster|deluxe|edition|expanded|anniversary|version|reissue|bonus)[^)\]]*[)\]]/gi, '')
      .replace(/\s+[-\u2013\u2014]\s+[^-\u2013\u2014]*(remaster|deluxe|edition|expanded|anniversary|version|reissue)[^-\u2013\u2014]*$/i, '').trim() || title;
    const year = Number.isInteger(b.year) && (b.year as number) > 1800 && (b.year as number) < 2200 ? (b.year as number) : null;
    const link = typeof b.link === 'string' && /^https:\/\/open\.spotify\.com\/album\/[A-Za-z0-9]{10,40}$/.test(b.link) ? b.link : null;
    const id = newId();
    await db.prepare('INSERT INTO albums(id,artist,title,year,status,link,cover_v) VALUES(?,?,?,?,?,?,0)').bind(id, artist, clean, year, 'listen', link).run();
    return json({ album: shape({ id, artist, title: clean, year, status: 'listen', rating: null, coach: null, link }), created: true }, 201);
  }

  const heard = url.pathname.match(/^\/api\/ext\/album\/([^/]+)\/heard$/);
  if (heard && request.method === 'POST') {
    let b: Record<string, unknown> = {};
    try { b = (await request.json()) as Record<string, unknown>; } catch { /* a bare POST is fine */ }
    const row = await db.prepare(`SELECT ${ALBUM_FIELDS} FROM albums WHERE id=?`).bind(decodeURIComponent(heard[1])).first<AlbumRow>();
    if (!row) return json({ error: 'That album is not in LIVEWIRE.' }, 404);
    if (b.rating !== undefined && b.rating !== null && !isRating(b.rating)) return json({ error: 'A rating is 0 to 10, in halves.' }, 400);
    // To hear or to buy becomes heard; a CD you own stays in the collection and only gains the rating.
    const status = row.status === 'owned' ? 'owned' : 'heard';
    const rating = isRating(b.rating) ? b.rating : row.rating;
    await db.prepare('UPDATE albums SET status=?,rating=? WHERE id=?').bind(status, rating, row.id).run();
    return json({ album: shape({ ...row, status, rating }) });
  }

  if (url.pathname === '/api/ext/band' && request.method === 'GET') {
    const name = text(url.searchParams.get('name'), 300);
    if (!name) return json({ error: 'A band name is required.' }, 400);
    const bands = await db.prepare('SELECT id,name,genre,status,profile FROM artists').all<{ id: string; name: string; genre: string | null; status: string; profile: string | null }>();
    const band = (bands.results ?? []).find(a => normName(a.name) === normName(name)) ?? null;
    const shows = band
      ? ((await db.prepare(`SELECT event_date AS date,venue,city,ticket_status AS ticket,rating FROM events WHERE artist_id=? ORDER BY CASE WHEN event_date IS NULL THEN 1 ELSE 0 END,event_date`).bind(band.id)
        .all<{ date: string | null; venue: string | null; city: string | null; ticket: string; rating: number | null }>()).results ?? [])
      : [];
    const albums = ((await db.prepare(`SELECT ${ALBUM_FIELDS} FROM albums`).all<AlbumRow>()).results ?? [])
      .filter(a => normName(a.artist) === normName(name))
      .sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999))
      .map(a => ({ title: a.title, year: a.year, status: a.status, rating: a.rating }));
    // The genre you typed for the band, else MusicBrainz's; and where and when they played.
    const profile = band ? cleanProfile(band.profile) : null;
    const genre = band ? (band.genre?.trim() || (profile ? genreLine(profile) : null)) : null;
    const about = profile ? lifeLine(profile) || null : null;
    return json({ band: band ? { name: band.name, genre, about, status: band.status } : null, shows, albums });
  }

  return null;
}
