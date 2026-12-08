/**
 * Finding photos of the physical CD (back cover, disc, spine) in the Cover Art Archive.
 * A release group only points at one release's front, so the other pictures are looked for on
 * the group's releases themselves, best candidates first. Pure: the caller supplies the fetching.
 */

export interface AlbumArtLinks { back?: string; spine?: string; disc?: string }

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
function linkOf(img: Record<string, unknown>): string | undefined {
  const th = (img.thumbnails ?? {}) as Record<string, unknown>;
  return https(th['500']) ?? https(th.large) ?? https(th['1200']) ?? https(img.image);
}

/** Reads a Cover Art Archive listing for one release. */
export function parseCaaListing(json: unknown): AlbumArtLinks {
  const out: AlbumArtLinks = {};
  for (const img of asArray((json as { images?: unknown })?.images)) {
    const types = (Array.isArray(img.types) ? img.types : []).map(x => String(x).toLowerCase());
    const link = linkOf(img);
    if (!link) continue;
    if (types.includes('back') && !out.back) out.back = link;
    // A picture of the back that also shows the spine is a back cover, not a spine.
    else if (types.includes('spine') && !types.includes('back') && !out.spine) out.spine = link;
    else if (types.includes('medium') && !out.disc) out.disc = link;
  }
  return out;
}

export const mergeArt = (list: AlbumArtLinks[]): AlbumArtLinks => {
  const out: AlbumArtLinks = {};
  for (const a of list) { out.back ??= a.back; out.spine ??= a.spine; out.disc ??= a.disc; }
  for (const k of ['back', 'spine', 'disc'] as const) if (!out[k]) delete out[k];
  return out;
};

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
  for (const id of pickReleases(group, barcode)) {
    const listing = await getJson(`${CAA}/release/${id}`);
    if (listing) found.push(parseCaaListing(listing));
    const merged = mergeArt(found);
    if (merged.back && merged.disc) break;
  }
  return mergeArt(found);
}
