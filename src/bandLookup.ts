/** Looks a band up on MusicBrainz from this browser (MusicBrainz refuses LIVEWIRE's server). */
import { artFetcher } from './artLookup';
import { mbFetch, parseArtists, type MbArtist } from './music';
import { normName } from './status';
import { profileUrl, readProfile, wikidataImage, wikidataImageUrl, type BandProfile } from './bandProfile';

const get = () => artFetcher({ mb: mbFetch, caa: (u, i) => globalThis.fetch(u, i) });

/** The band's full details, with a photo from Wikidata when MusicBrainz links none directly. */
export async function fetchProfile(mbid: string): Promise<BandProfile> {
  const json = await get()(profileUrl(mbid));
  const p = readProfile(json);
  if (!p) throw new Error('MusicBrainz is not answering right now.');
  if (!p.image && p.wikidata) {
    try {
      const r = await globalThis.fetch(wikidataImageUrl(p.wikidata));
      if (r.ok) p.image = wikidataImage(await r.json());
    } catch { /* no photo, then */ }
  }
  return p;
}

export async function searchBands(name: string): Promise<MbArtist[]> {
  const json = await get()(`https://musicbrainz.org/ws/2/artist?query=${encodeURIComponent(`artist:"${name.replace(/"/g, '')}"`)}&limit=10&fmt=json`);
  return parseArtists(json);
}

const words = (s: string) => new Set(normName(s).split(/[^a-z0-9]+/).filter(w => w.length > 2 && w !== 'metal' && w !== 'rock'));

/**
 * The search hit that is surely this band, or null when it is not clear. Sure means: the only hit with exactly this
 * name, or, among several, the only one whose genre shares a word with the genre already written for the band.
 */
export function sureMatch(hits: MbArtist[], name: string, genre?: string | null): MbArtist | null {
  const exact = hits.filter(h => normName(h.name) === normName(name));
  if (exact.length === 1) return exact[0];
  if (exact.length > 1 && genre) {
    const mine = words(genre);
    const fits = exact.filter(h => h.genre && [...words(h.genre)].some(w => mine.has(w)));
    if (fits.length === 1) return fits[0];
  }
  return null;
}
