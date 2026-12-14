/** A cover for a band that has no album in your library: its first studio album, from MusicBrainz. */
import { useEffect, useState } from 'react';
import { api } from './api';
import { artFetcher } from './artLookup';
import { isMbid } from './caa';
import { mbFetch } from './music';

export interface BandCover { rg: string; title: string; year?: string }

/** The band's first studio album: type Album, no secondary type (live, compilation…), earliest release date. */
export function firstAlbum(json: unknown): BandCover | null {
  const rows = (json as { 'release-groups'?: unknown })?.['release-groups'];
  if (!Array.isArray(rows)) return null;
  const studio = rows
    .filter((r): r is Record<string, unknown> => !!r && typeof r === 'object')
    .filter(r => isMbid(r.id) && r['primary-type'] === 'Album' && (!Array.isArray(r['secondary-types']) || r['secondary-types'].length === 0))
    .sort((a, b) => String(a['first-release-date'] || '9999').localeCompare(String(b['first-release-date'] || '9999')));
  const r = studio[0];
  if (!r) return null;
  const year = String(r['first-release-date'] ?? '').slice(0, 4);
  return { rg: r.id as string, title: String(r.title ?? ''), ...(year ? { year } : {}) };
}

const key = (mbid: string) => `ar:cover:${mbid}`;
let kept: Promise<Record<string, BandCover | null>> | null = null;
const keptCovers = () => (kept ??= api.facts<BandCover | null>('ar')
  .then(all => Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith('ar:cover:')).map(([k, v]) => [k.slice(9), v.data])))
  .catch((): Record<string, BandCover | null> => ({})));
const asking = new Map<string, Promise<BandCover | null>>();

async function lookUp(mbid: string): Promise<BandCover | null> {
  const have = await keptCovers();
  if (mbid in have) return have[mbid];
  let p = asking.get(mbid);
  if (!p) {
    p = (async () => {
      const get = artFetcher({ mb: mbFetch, caa: (u, i) => globalThis.fetch(u, i) });
      const json = await get(`https://musicbrainz.org/ws/2/release-group?artist=${encodeURIComponent(mbid)}&type=album&limit=100&fmt=json`);
      const cover = firstAlbum(json);
      have[mbid] = cover;
      void api.keepFact(key(mbid), cover).catch(() => undefined);
      return cover;
    })().catch(() => null);
    asking.set(mbid, p);
  }
  return p;
}

/** Covers for these bands, filled in as they arrive (one MusicBrainz request a second, then kept). */
export function useBandCovers(mbids: string[]): Record<string, BandCover | null> {
  const [covers, setCovers] = useState<Record<string, BandCover | null>>({});
  const wanted = mbids.filter(isMbid).join(',');
  useEffect(() => {
    let live = true;
    void (async () => {
      for (const id of wanted ? wanted.split(',') : []) {
        const c = await lookUp(id);
        if (!live) return;
        setCovers(prev => (id in prev ? prev : { ...prev, [id]: c }));
      }
    })();
    return () => { live = false; };
  }, [wanted]);
  return covers;
}
