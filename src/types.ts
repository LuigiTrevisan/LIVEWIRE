import type { SetlistSet } from './setlist';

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
  /** This band's tour. Unlike event_name it is not shared with the rest of the night. */
  tour?: string | null;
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
  /** What was played, as sets of songs. Your own note; setlist.fm only proposes it. */
  setlist?: SetlistSet[] | null;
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
  /** 'poster' = a poster or banner image shown in the collection; 'file' = any other attachment. */
  kind?: 'poster' | 'file';
  width?: number | null;
  height?: number | null;
  key: string;
  filename: string;
  content_type: string;
  size: number;
  created_at?: string;
}

export type AlbumStatus = 'owned' | 'buy' | 'listen' | 'heard';

/** A CD in the collection, on the to-buy list, or in the to-hear queue. Tied to a band by name. */
export interface Album {
  id: string;
  artist: string;
  title: string;
  year?: number | null;
  status: AlbumStatus;
  /** MusicBrainz release-group id: finds the cover art. */
  mbid?: string | null;
  barcode?: string | null;
  /** A cover you added yourself (small data URL); wins over the MusicBrainz one. */
  cover_data?: string | null;
  /** The server keeps your cover but does not send it with the archive: this says there is one, and cover_v changes when it does. */
  has_cover?: boolean;
  cover_v?: number;
  /** 1 to 10, like the shows. Not used on the to-buy list. */
  rating?: number | null;
  label?: string | null;
  /** e.g. "2019 remaster", "digipak". */
  edition?: string | null;
  /** Paid (owned) or target price (to buy). */
  price?: number | null;
  currency?: string | null;
  bought_on?: string | null;
  link?: string | null;
  notes?: string | null;
  created_at?: string;
}

export interface Bootstrap {
  /** True when the archive came from the device's saved copy because there is no connection. */
  offline?: boolean;
  /** The saved copy is shown because the sign-in has expired (not because the signal is gone). */
  expired?: boolean;
  artists: Artist[];
  events: ConcertEvent[];
  memories?: Memory[];
  attachments?: Attachment[];
  albums?: Album[];
}

export interface ArchiveExport {
  format: 'livewire-archive';
  version: 1;
  exported_at: string;
  artists: Artist[];
  events: ConcertEvent[];
  memories: Memory[];
  /** Details of uploaded files. The files themselves are only in a .zip backup. */
  attachments?: Attachment[];
  albums?: Album[];
}

export interface ImportResult {
  /** Files restored from a .zip backup. */
  files?: number;
  artists: number;
  events: number;
  memories: number;
  albums?: number;
  skipped: number;
}
