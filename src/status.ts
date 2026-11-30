import type { Artist, ArtistStatus, ConcertEvent, TicketStatus } from './types';

/**
 * Centralized artist-status reconciliation.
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
