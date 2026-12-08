import type { Album, Artist, ConcertEvent } from './types';
import { featuringEvents, normName } from './status';

export type PatchTier = 'hero' | 'large' | 'medium' | 'small';

export interface Patch {
  key: string;
  name: string;
  /** CDs in the collection. */
  cds: number;
  /** Shows attended. */
  shows: number;
  weight: number;
  tier: PatchTier;
  artist?: Artist;
  /** A CD of theirs, for bands that are not in The Bands list. */
  album?: Album;
}

/** The biggest patch goes in the middle of the back, then four large ones, then ten medium, then the rest. */
export const tierOf = (rank: number): PatchTier => (rank === 0 ? 'hero' : rank <= 4 ? 'large' : rank <= 14 ? 'medium' : 'small');

/**
 * One patch per band you have a CD of or saw live. Bigger when there is more of both: a night out counts
 * as much as two CDs. Bands you only want to see, or only heard, are not on the jacket.
 */
export function buildPatches(artists: Artist[], albums: Album[], events: ConcertEvent[]): Patch[] {
  const byKey = new Map<string, Omit<Patch, 'tier'>>();
  const slot = (name: string) => {
    const key = normName(name);
    let p = byKey.get(key);
    if (!p) { p = { key, name, cds: 0, shows: 0, weight: 0 }; byKey.set(key, p); }
    return p;
  };
  for (const a of artists) {
    const seen = featuringEvents(a, events).filter(e => e.ticket_status === 'attended').length;
    if (seen) { const p = slot(a.name); p.artist = a; p.name = a.name; p.shows = seen; }
  }
  for (const al of albums) {
    if (al.status !== 'owned') continue;
    const p = slot(al.artist);
    p.cds++;
    p.album ??= al;
    p.artist ??= artists.find(a => normName(a.name) === p!.key);
  }
  const rows = [...byKey.values()].map(p => ({ ...p, weight: p.cds + 2 * p.shows }));
  rows.sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name));
  return rows.map((p, i) => ({ ...p, tier: tierOf(i) }));
}
