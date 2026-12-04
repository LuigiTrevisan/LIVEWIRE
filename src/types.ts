export type ArtistStatus = 'want' | 'ticketed' | 'attended';
export type TicketStatus = 'none' | 'purchased' | 'attended';

export interface Artist {
  id: string;
  name: string;
  genre: string;
  status: ArtistStatus;
  priority: number;
  notes?: string | null;
  /** 'manual' = set by hand (never silently downgraded); 'derived' = followed from shows. */
  status_source?: 'manual' | 'derived';
}

/** What a band is on a given night. Each band keeps its own show record (status, rating, notes). */
export type Role = 'headliner' | 'cohead' | 'opener' | 'act';

export interface ConcertEvent {
  id: string;
  artist_id: string;
  artist_name?: string;
  /** Shows that happened on the same night share a night_id. */
  night_id?: string | null;
  role?: Role | null;
  /** Legacy: bill names stored as text. Migrated into one show per band; kept null afterwards. */
  lineup?: string[] | null;
  event_name?: string | null;
  event_date?: string | null;
  venue?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  ticket_status: TicketStatus;
  ticket_price?: number | null;
  currency?: string | null;
  ticket_url?: string | null;
  travel_notes?: string | null;
  rating?: number | null;
  review?: string | null;
  setlist_url?: string | null;
}

export interface Memory {
  id: string;
  event_id: string;
  note: string;
  created_at?: string;
}

export interface Attachment {
  id: string;
  event_id: string;
  key: string;
  filename: string;
  content_type: string;
  size: number;
  created_at?: string;
}

export interface Bootstrap {
  artists: Artist[];
  events: ConcertEvent[];
  memories?: Memory[];
  attachments?: Attachment[];
}

export interface ArchiveExport {
  format: 'livewire-archive';
  version: 1;
  exported_at: string;
  artists: Artist[];
  events: ConcertEvent[];
  memories: Memory[];
}

export interface ImportResult {
  artists: number;
  events: number;
  memories: number;
  skipped: number;
}
