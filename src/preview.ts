import { normName } from './status';

/* ---------- 30-second previews (Apple's free iTunes Search API, no account) ---------- */

const ITUNES = 'https://itunes.apple.com';
/** Albums are not in every storefront. Try the US one, then Brazil's. */
const STOREFRONTS = ['US', 'BR'] as const;

export interface PreviewTrack { n: number; name: string; ms?: number; url?: string }
export interface AlbumPreview { tracks: PreviewTrack[]; appleUrl?: string }
export interface AlbumRef { id?: string; artist: string; title: string; barcode?: string | null }

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {});
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** Opens Spotify's own search for the album: the app on a phone that has it, the web player otherwise. */
export const spotifyUrl = (a: Pick<AlbumRef, 'artist' | 'title'>): string =>
  `https://open.spotify.com/search/${encodeURIComponent(`${a.artist} ${a.title}`.trim())}`;

/** A CD's EAN-13 usually starts with a 0 that the 12-digit UPC leaves out. */
export const upcOf = (barcode: string | null | undefined): string | null => {
  const digits = (barcode ?? '').replace(/\D/g, '');
  if (digits.length === 13 && digits.startsWith('0')) return digits.slice(1);
  return digits.length >= 8 ? digits : null;
};

export const searchUrl = (a: AlbumRef, country: string): string =>
  `${ITUNES}/search?${new URLSearchParams({ term: `${a.artist} ${a.title}`, media: 'music', entity: 'album', limit: '25', country })}`;
/** Matches the album's own title only, so the band's other releases cannot crowd it out of the results. */
export const titleSearchUrl = (a: AlbumRef, country: string): string =>
  `${ITUNES}/search?${new URLSearchParams({ term: a.title, media: 'music', entity: 'album', attribute: 'albumTerm', limit: '50', country })}`;
/** Every album Apple lists for a band, by the band's id. */
export const catalogueUrl = (artistId: number, country: string): string =>
  `${ITUNES}/lookup?${new URLSearchParams({ id: String(artistId), entity: 'album', limit: '200', country })}`;
export const lookupIdUrl = (collectionId: number, country: string): string =>
  `${ITUNES}/lookup?${new URLSearchParams({ id: String(collectionId), entity: 'song', country })}`;
/** Apple Music's own search page, for when the lookup finds nothing. */
export const appleSearchUrl = (a: Pick<AlbumRef, 'artist' | 'title'>): string =>
  `https://music.apple.com/search?${new URLSearchParams({ term: `${a.artist} ${a.title}` })}`;
export const lookupUpcUrl = (upc: string, country: string): string =>
  `${ITUNES}/lookup?${new URLSearchParams({ upc, entity: 'song', country })}`;

/** Names compared the way a person would: no accents, case, punctuation (curly or straight quotes), "&" is "and", no leading "the". */
export const fold = (s: string): string =>
  normName(s).replace(/&/g, ' and ').replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim().replace(/^the /, '');

/** "Nevermind (Deluxe Edition)" and "Nevermind - Remastered" are both "nevermind". */
const baseTitle = (s: string): string => fold(s.replace(/\s*[([].*?[)\]]/g, '').replace(/\s+[-\u2013\u2014]\s+.*$/, ''));

const sameArtist = (a: string, b: string): boolean => {
  const x = fold(a), y = fold(b);
  return !!x && !!y && (x === y || x.includes(y) || y.includes(x));
};

/** The search result that is this album: same band, same title once edition notes are ignored. The plain edition wins. */
export function pickAlbum(json: unknown, a: AlbumRef): number | null {
  const wanted = baseTitle(a.title);
  if (!wanted) return null;
  const hits = (Array.isArray(obj(json).results) ? (obj(json).results as unknown[]) : [])
    .map(obj)
    .filter(r => num(r.collectionId) != null && str(r.collectionName) && sameArtist(str(r.artistName) ?? '', a.artist) && baseTitle(str(r.collectionName)!) === wanted);
  const plain = hits.find(r => fold(str(r.collectionName)!) === fold(a.title));
  const hit = plain ?? hits[0];
  return hit ? (num(hit.collectionId) ?? null) : null;
}

/** Apple's id for the band, read off any result that is theirs. */
export function artistIdOf(json: unknown, a: AlbumRef): number | null {
  const results = Array.isArray(obj(json).results) ? (obj(json).results as unknown[]) : [];
  const hit = results.map(obj).find(r => num(r.artistId) != null && sameArtist(str(r.artistName) ?? '', a.artist));
  return hit ? (num(hit.artistId) ?? null) : null;
}

/** Reads a `lookup` answer: the album comes first, then its songs. */
export function parseLookup(json: unknown): AlbumPreview | null {
  const results = (Array.isArray(obj(json).results) ? (obj(json).results as unknown[]) : []).map(obj);
  const songs = results.filter(r => r.wrapperType === 'track' && str(r.trackName));
  if (songs.length === 0) return null;
  const album = results.find(r => r.wrapperType === 'collection');
  const tracks = songs
    .sort((x, y) => (num(x.discNumber) ?? 1) - (num(y.discNumber) ?? 1) || (num(x.trackNumber) ?? 0) - (num(y.trackNumber) ?? 0))
    .map((r, i): PreviewTrack => ({ n: i + 1, name: str(r.trackName)!, ms: num(r.trackTimeMillis), url: str(r.previewUrl)?.startsWith('https://') ? str(r.previewUrl) : undefined }));
  return { tracks, appleUrl: str(album?.collectionViewUrl) };
}

const playable = (p: AlbumPreview | null): p is AlbumPreview => !!p && p.tracks.some(t => t.url);

async function getJson(url: string, doFetch: typeof fetch): Promise<unknown> {
  const res = await doFetch(url);
  if (!res.ok) throw new Error(`iTunes answered ${res.status}`);
  return res.json();
}

/** Finds an album's tracks and their 30-second clips: by barcode first, then by band and title. `null` when Apple has no match. */
export async function findPreview(a: AlbumRef, doFetch: typeof fetch = (i, n) => fetch(i, n)): Promise<AlbumPreview | null> {
  const upc = upcOf(a.barcode);
  for (const country of STOREFRONTS) {
    if (upc) {
      // A barcode Apple rejects is not worth giving up over: the name search below still works.
      const byCode = await getJson(lookupUpcUrl(upc, country), doFetch).then(parseLookup, () => null);
      if (playable(byCode)) return byCode;
    }
    // Apple's search ranks a band's other releases above some albums, so there are three ways in:
    // band and title together, the title alone, and the band's own catalogue.
    let artistId: number | null = null;
    const tryAlbum = async (json: unknown): Promise<AlbumPreview | null> => {
      artistId ??= artistIdOf(json, a);
      const id = pickAlbum(json, a);
      if (id == null) return null;
      const found = parseLookup(await getJson(lookupIdUrl(id, country), doFetch));
      return playable(found) ? found : null;
    };
    for (const url of [searchUrl(a, country), titleSearchUrl(a, country)]) {
      const hit = await tryAlbum(await getJson(url, doFetch));
      if (hit) return hit;
    }
    if (artistId != null) {
      const hit = await tryAlbum(await getJson(catalogueUrl(artistId, country), doFetch));
      if (hit) return hit;
    }
  }
  return null;
}

const remembered = new Map<string, Promise<AlbumPreview | null>>();
/** Like `findPreview`, but asks Apple once per album while the app is open. A failed try is not remembered. */
export function previewFor(a: AlbumRef, doFetch?: typeof fetch): Promise<AlbumPreview | null> {
  const key = `${normName(a.artist)}|${normName(a.title)}|${a.barcode ?? ''}`;
  const hit = remembered.get(key);
  if (hit) return hit;
  const p = findPreview(a, doFetch).catch(err => { remembered.delete(key); throw err; });
  remembered.set(key, p);
  return p;
}

export const clock = (ms: number | undefined): string => {
  if (!ms || ms < 0) return '';
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
