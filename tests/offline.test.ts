import { describe, expect, it } from 'vitest';
import { ticketFilePaths } from '../src/offline';
import type { Attachment, ConcertEvent } from '../src/types';

const ev = (id: string, ticket_status: ConcertEvent['ticket_status'], event_date: string | null): ConcertEvent => ({ id, ticket_status, event_date } as ConcertEvent);
const att = (id: string, event_id: string, kind: 'file' | 'poster' = 'file'): Attachment => ({ id, event_id, kind } as Attachment);

describe('tickets kept for offline', () => {
  const events = [ev('up', 'purchased', '2027-01-10'), ev('tbd', 'purchased', null), ev('past', 'purchased', '2026-01-01'), ev('want', 'none', '2027-02-02'), ev('went', 'attended', '2027-03-03')];
  const files = [att('a1', 'up'), att('a2', 'up', 'poster'), att('a3', 'tbd'), att('a4', 'past'), att('a5', 'want'), att('a6', 'went')];

  it('picks the files of ticketed shows still to come, dated or not', () => {
    expect(ticketFilePaths(events, files, '2026-12-07')).toEqual(['/api/attachments/a1/download', '/api/attachments/a3/download']);
  });
  it('includes today and skips posters', () => {
    expect(ticketFilePaths([ev('t', 'purchased', '2026-12-07')], [att('x', 't'), att('p', 't', 'poster')], '2026-12-07')).toEqual(['/api/attachments/x/download']);
  });
});
