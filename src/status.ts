import type { Artist, ArtistStatus, ConcertEvent, TicketStatus } from './types';

/**
 * Centralized artist-status reconciliation.
 *
 * NOTE: the Worker and the localStorage API now use `planStatusSync` (bottom of this file), which
 * is lineup-aware. `reconcileAfterEventChange` / `statusAfterUpsert` below are the original
 * single-artist rules, kept because they are covered by tests/status.test.ts.
 *
 * Rules (single source of truth, used by both the Worker and the localStorage API):
 *  - A ticket purchase promotes an artist from 'want' to 'ticketed'.
 *  - Attending a show promotes an artist to 'attended' (from any status).
 *  - A manual status change is authoritative and is never silently downgraded.
 *  - Deleting or editing a concert only *recomputes* the artist status from the
 *    remaining concerts, and only ever moves the artist DOWN the ladder
 *    (attended -> ticketed -> want). It never erases a manual promotion.
 */

const LADDER: Record<ArtistStatus, number> = { want: 0, ticketed: 1, attended: 2 };

export const rankOf = (s: ArtistStatus): number => LADDER[s];

export function statusFromEvents(events: Pick<ConcertEvent, 'ticket_status'>[]): ArtistStatus {
  let status: ArtistStatus = 'want';
  for (const e of events) {
    if (e.ticket_status === 'attended') return 'attended';
    if (e.ticket_status === 'purchased') status = 'ticketed';
  }
  return status;
}

/**
 * Compute the artist status after a change to one of its concerts.
 * `remaining` = the artist's concerts AFTER the change (create/update/delete).
 * `current`   = the artist's status BEFORE the change.
 * `source`    = whether the current status was set manually or derived from concerts.
 *
 * - Derived statuses are recomputed freely (they follow the concerts).
 * - Manual statuses are preserved unless the derived evidence is *stronger*
 *   (higher on the ladder). A manual 'attended' is never silently downgraded
 *   just because a concert was deleted or edited.
 */
export function reconcileAfterEventChange(
  current: ArtistStatus,
  remaining: Pick<ConcertEvent, 'ticket_status'>[],
  source: 'manual' | 'derived' = 'derived',
): ArtistStatus {
  const derived = statusFromEvents(remaining);
  if (source === 'manual') {
    return rankOf(derived) > rankOf(current) ? derived : current;
  }
  return derived;
}

/** Status the artist should have right after creating/updating a concert. */
export function statusAfterUpsert(
  current: ArtistStatus,
  ticketStatus: TicketStatus,
): ArtistStatus {
  if (ticketStatus === 'attended') return 'attended';
  if (ticketStatus === 'purchased' && current === 'want') return 'ticketed';
  return current;
}

export function isArtistStatus(v: unknown): v is ArtistStatus {
  return v === 'want' || v === 'ticketed' || v === 'attended';
}

export function isTicketStatus(v: unknown): v is TicketStatus {
  return v === 'none' || v === 'purchased' || v === 'attended';
}

export function clampPriority(v: unknown, fallback = 3): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(5, Math.max(1, Math.round(n)));
}

export function clampRating(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  // Accept "8.5", "8,5", "8.50" etc. — normalize comma decimal separator.
  const n = Number(String(v).trim().replace(',', '.'));
  if (!Number.isFinite(n)) return null;
  return Math.min(10, Math.max(1, n));
}

export function artistWithReconciledStatus(
  artist: Artist,
  events: ConcertEvent[],
): Artist {
  return { ...artist, status: statusFromEvents(events.filter(e => e.artist_id === artist.id)) };
}

/* ------------------------------------------------------------------ lineup-aware sync
 * A band is "featured" by a show when it is the main band OR named in the lineup.
 * Everything below is pure so the Worker (D1) and the localStorage API run the
 * exact same rules.
 */

/** Case- and accent-insensitive key for matching band names. */
export const normName = (s: string): string =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export interface SyncArtist { id: string; name: string; status: ArtistStatus; status_source?: 'manual' | 'derived' }
export interface SyncEvent { id: string; artist_id: string; ticket_status: TicketStatus; lineup?: string[] | null }
export interface Snapshot { artists: SyncArtist[]; events: SyncEvent[] }
export interface StatusUpdate { id: string; status: ArtistStatus; status_source: 'manual' | 'derived' }

/** Shows where this band plays, as the main act or on the bill. */
export function featuringEvents<E extends Pick<SyncEvent, 'artist_id' | 'lineup'>>(
  artist: Pick<Artist, 'id' | 'name'>,
  events: E[],
): E[] {
  const key = normName(artist.name);
  return events.filter(e => e.artist_id === artist.id || (e.lineup ?? []).some(n => normName(n) === key));
}

/** The status a show's ticket implies for a band that is on its bill. */
export function statusForTicket(t: TicketStatus): ArtistStatus {
  return t === 'attended' ? 'attended' : t === 'purchased' ? 'ticketed' : 'want';
}

/**
 * Clean up a lineup: trim, drop duplicates and the main band itself, and use the
 * spelling of bands you already track. `create` lists names with no band yet.
 */
export function resolveLineup(
  names: unknown,
  artists: Pick<Artist, 'id' | 'name'>[],
  mainArtistId: string,
): { lineup: string[]; create: string[] } {
  if (!Array.isArray(names)) return { lineup: [], create: [] };
  const main = artists.find(a => a.id === mainArtistId);
  const seen = new Set<string>(main ? [normName(main.name)] : []);
  const lineup: string[] = [];
  const create: string[] = [];
  for (const raw of names) {
    const typed = String(raw).trim().replace(/\s+/g, ' ');
    const k = normName(typed);
    if (!typed || seen.has(k)) continue;
    seen.add(k);
    const known = artists.find(a => normName(a.name) === k);
    lineup.push(known ? known.name : typed);
    if (!known) create.push(typed);
  }
  return { lineup, create };
}

/** After a band is renamed, keep the lineups that name it in step. Returns null if unchanged. */
export function renameInLineup(lineup: string[] | null | undefined, oldName: string, newName: string): string[] | null {
  if (!lineup?.length) return null;
  const key = normName(oldName);
  if (!lineup.some(n => normName(n) === key)) return null;
  return lineup.map(n => (normName(n) === key ? newName : n));
}

function statusAfterShowChange(
  current: ArtistStatus,
  source: 'manual' | 'derived',
  before: Pick<ConcertEvent, 'ticket_status'>[],
  after: Pick<ConcertEvent, 'ticket_status'>[],
): { status: ArtistStatus; status_source: 'manual' | 'derived' } {
  const explainedBefore = statusFromEvents(before);
  const explainedAfter = statusFromEvents(after);
  // Higher than any show explained, or set by hand: that is the band's "original" status. Keep it.
  const elevated = rankOf(current) > rankOf(explainedBefore);
  const locked = elevated || (source === 'manual' && rankOf(current) > 0);
  if (locked) {
    const promoted = rankOf(explainedAfter) > rankOf(current);
    return promoted ? { status: explainedAfter, status_source: 'derived' } : { status: current, status_source: 'manual' };
  }
  // The shows were what set this status, so it follows them: promote on add, fall back on delete.
  const status = rankOf(current) < rankOf(explainedBefore)
    ? (rankOf(explainedAfter) > rankOf(current) ? explainedAfter : current)
    : explainedAfter;
  return { status, status_source: 'derived' };
}

/**
 * Compare the archive before and after a change to shows and say which bands
 * need a new status. Only bands whose set of shows actually changed are touched.
 */
export function planStatusSync(before: Snapshot, after: Snapshot): StatusUpdate[] {
  const sig = (evs: SyncEvent[]) => evs.map(e => `${e.id}:${e.ticket_status}`).sort().join('|');
  const out: StatusUpdate[] = [];
  for (const a of after.artists) {
    const was = featuringEvents(a, before.events);
    const now = featuringEvents(a, after.events);
    if (sig(was) === sig(now)) continue;
    const source = a.status_source ?? 'derived';
    const next = statusAfterShowChange(a.status, source, was, now);
    if (next.status !== a.status || next.status_source !== source) out.push({ id: a.id, ...next });
  }
  return out;
}
