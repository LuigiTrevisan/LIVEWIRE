import type { Attachment, ConcertEvent } from './types';

/**
 * Tickets and other files for shows that are still to come (you hold a ticket and the date has not passed, or is not set yet).
 * These are kept on the device, fetched ahead of time, so they open at the venue without a signal.
 */
export function ticketFilePaths(events: ConcertEvent[], attachments: Attachment[], today: string): string[] {
  const upcoming = new Set(events
    .filter(e => e.ticket_status === 'purchased' && (!e.event_date || e.event_date >= today))
    .map(e => e.id));
  return attachments
    .filter(a => upcoming.has(a.event_id) && a.kind !== 'poster')
    .map(a => `/api/attachments/${encodeURIComponent(a.id)}/download`);
}

/** Hands the list to the service worker (if there is one yet), which keeps them and fetches what is missing. */
export function pinFiles(paths: string[]): void {
  try { navigator.serviceWorker?.controller?.postMessage({ type: 'pin', urls: paths }); } catch { /* no service worker: nothing to keep them in */ }
}
