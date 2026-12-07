import type { Attachment, ConcertEvent } from './types';

export function ticketFilePaths(events: ConcertEvent[], attachments: Attachment[], today: string): string[] {
  const upcoming = new Set(events
    .filter(e => e.ticket_status === 'purchased' && (!e.event_date || e.event_date >= today))
    .map(e => e.id));
  return attachments
    .filter(a => upcoming.has(a.event_id) && a.kind !== 'poster')
    .map(a => `/api/attachments/${encodeURIComponent(a.id)}/download`);
}

export function pinFiles(paths: string[]): void {
  try { navigator.serviceWorker?.controller?.postMessage({ type: 'pin', urls: paths }); } catch { /* no service worker: nothing to keep them in */ }
}
