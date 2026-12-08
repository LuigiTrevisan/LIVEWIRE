/**
 * Finding photos of the physical CD (back cover, disc, spine) in the Cover Art Archive.
 * A release group only points at one release's front, so the other pictures are looked for on
 * the group's releases themselves, best candidates first. Pure: the caller supplies the fetching.
 */

/** A horizontal slice of a picture, as fractions of its width (full height). */
export type Crop = [number, number];
/**
 * 1 = a picture of just the back cover; 2 = a back-and-spine tray card (used whole); 3 = cut out of a
 * digipak spread (back, spine and front side by side). Lower is cleaner.
 */
export type ArtRank = 1 | 2 | 3;
export interface AlbumArtLinks {
  back?: string; backCrop?: Crop; backRank?: ArtRank;
  /** A picture of the spine: a standalone one, or the printed strip of a tray card (then `spineCrop` says which part). */
  spine?: string; spineCrop?: Crop;
  disc?: string;
}

// The back panel is the left part of a digipak spread: back | spine | front.
const SPREAD_BACK: Crop = [0.005, 0.46];

const MB = 'https://musicbrainz.org/ws/2';
const CAA = 'https://coverartarchive.org';
const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isMbid = (v: unknown): v is string => typeof v === 'string' && MBID.test(v);

const asArray = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? (v as unknown[]).filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : []);
const https = (u: unknown): string | undefined => {
  if (typeof u !== 'string') return undefined;
  try { const url = new URL(u); if (url.protocol === 'http:') url.protocol = 'https:'; return url.protocol === 'https:' ? url.toString() : undefined; } catch { return undefined; }
};

/** The picture URL of one image entry: the 500px version when there is one. */
function linkOf(img: Record<string, unknown>, big = false): string | undefined {
  const th = (img.thumbnails ?? {}) as Record<string, unknown>;
  return big
    ? https(th['1200']) ?? https(th['500']) ?? https(th.large) ?? https(img.image)
    : https(th['500']) ?? https(th.large) ?? https(th['1200']) ?? https(img.image);
}

/** Reads a Cover Art Archive listing for one release. */
export function parseCaaListing(json: unknown): AlbumArtLinks {
  const out: AlbumArtLinks = {};
  const offerBack = (url: string, rank: ArtRank, crop?: Crop) => { if (!out.back || rank < (out.backRank ?? 9)) { out.back = url; out.backRank = rank; if (crop) out.backCrop = crop; else delete out.backCrop; } };
  for (const img of asArray((json as { images?: unknown })?.images)) {
    const types = (Array.isArray(img.types) ? img.types : []).map(x => String(x).toLowerCase());
    // A scanned booklet is sometimes also tagged as the back, but it is a row of pages, not a back cover.
    if (types.includes('booklet')) continue;
    const front = types.includes('front'), back = types.includes('back'), spine = types.includes('spine'), medium = types.includes('medium');
    if (front && back) { const link = linkOf(img, true); if (link) offerBack(link, 3, SPREAD_BACK); }
    else if (back && spine) { const link = linkOf(img, true); if (link) offerBack(link, 2); }
    else if (back) { const link = linkOf(img); if (link) offerBack(link, 1); }
    else if (spine && !front) { const link = linkOf(img, true); if (link && !out.spine) out.spine = link; }
    else if (medium && !out.disc) { const link = linkOf(img); if (link) out.disc = link; }
  }
  return out;
}

/** Combines what several releases offered, keeping the cleanest picture of each part. */
export const mergeArt = (list: AlbumArtLinks[]): AlbumArtLinks => {
  const out: AlbumArtLinks = {};
  for (const a of list) {
    if (a.back && (!out.back || (a.backRank ?? 1) < (out.backRank ?? 1))) { out.back = a.back; out.backRank = a.backRank ?? 1; if (a.backCrop) out.backCrop = a.backCrop; else delete out.backCrop; }
    if (!out.spine && a.spine) { out.spine = a.spine; if (a.spineCrop) out.spineCrop = a.spineCrop; }
    out.disc ??= a.disc;
  }
  for (const k of ['spine', 'disc'] as const) if (!out[k]) delete out[k];
  return out;
};

/** Reads stored links back safely: https pictures, crops that make sense, ranks 1 to 3. */
export function cleanArt(v: unknown): AlbumArtLinks {
  const r = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const url = (x: unknown) => (typeof x === 'string' && /^https:\/\/[^\s"')]+$/.test(x) ? x : undefined);
  const crop = (x: unknown): Crop | undefined => (Array.isArray(x) && x.length === 2 && x.every(n => typeof n === 'number' && n >= 0 && n <= 1) && x[0] < x[1] ? [x[0], x[1]] : undefined);
  const rank = (x: unknown): ArtRank | undefined => (x === 1 || x === 2 || x === 3 ? x : undefined);
  const out: AlbumArtLinks = {};
  const back = url(r.back), spine = url(r.spine), disc = url(r.disc);
  if (back) { out.back = back; const c = crop(r.backCrop); if (c) out.backCrop = c; const k = rank(r.backRank); if (k) out.backRank = k; }
  if (spine) { out.spine = spine; const c = crop(r.spineCrop); if (c) out.spineCrop = c; }
  if (disc) out.disc = disc;
  return out;
}

/** The releases of a group most likely to have pictures of the case, best first. */
export function pickReleases(json: unknown, barcode?: string | null, limit = 3): string[] {
  const rows = asArray((json as { releases?: unknown })?.releases).flatMap(r => {
    const id = r.id;
    if (!isMbid(id)) return [];
    const caa = (r['cover-art-archive'] ?? null) as Record<string, unknown> | null;
    const known = caa !== null;
    const count = Number(caa?.count ?? 0) || 0;
    if (known && caa!.artwork === false) return [];
    const same = !!barcode && String(r.barcode ?? '').replace(/\D/g, '') === barcode.replace(/\D/g, '');
    const score = (same ? 100 : 0) + (caa?.back === true ? 10 : 0) + Math.min(count, 8) + (r.status === 'Official' ? 2 : 0);
    return [{ id, score, date: String(r.date ?? '9999') }];
  });
  return rows.sort((a, b) => b.score - a.score || a.date.localeCompare(b.date)).slice(0, limit).map(r => r.id);
}

export type JsonFetch = (url: string) => Promise<unknown | null>;

/**
 * Looks for the back, disc and spine pictures of an album. Throws when MusicBrainz cannot be
 * reached (so nothing is remembered); returns an empty set when it is reachable but has nothing.
 */
export async function findAlbumArt(mbid: string, barcode: string | null | undefined, getJson: JsonFetch): Promise<AlbumArtLinks> {
  const group = await getJson(`${MB}/release?release-group=${encodeURIComponent(mbid)}&limit=100&fmt=json`);
  if (group === null) throw new Error('MusicBrainz is not answering right now.');
  const found: AlbumArtLinks[] = [];
  const ids = pickReleases(group, barcode);
  let answered = 0;
  for (const id of ids) {
    const listing = await getJson(`${CAA}/release/${id}`);
    if (listing) { answered++; found.push(parseCaaListing(listing)); }
    const merged = mergeArt(found);
    // A clean back cover and a disc are all there is to wish for; anything cut from a spread keeps the search going.
    if (merged.back && (merged.backRank ?? 1) === 1 && merged.disc) break;
  }
  // Releases were worth looking at but none of them could be read: that is a failure, not "no artwork".
  if (ids.length && !answered) throw new Error('The Cover Art Archive is not answering right now.');
  return mergeArt(found);
}

/**
 * A tray card carries the spine printed at its edges. When those strips were found, the back is cut
 * to what lies between them and the spine is the strip itself.
 */
export function applyTrayStrips(links: AlbumArtLinks, strips: { inner: Crop; spine?: Crop } | null): AlbumArtLinks {
  if (!strips || links.backRank !== 2 || !links.back) return links;
  const out: AlbumArtLinks = { ...links, backCrop: strips.inner };
  if (strips.spine && !links.spine) { out.spine = links.back; out.spineCrop = strips.spine; }
  return out;
}
