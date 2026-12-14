import type { LoudnessSummary } from './loudness';
import type { BandProfile } from './bandProfile';
import type { CoachNote } from './coach';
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
  /** The band on MusicBrainz, and its details from there. */
  mbid?: string | null;
  profile?: BandProfile | null;
}

export type Role = 'headliner' | 'cohead' | 'opener' | 'act';

export interface ConcertEvent {
  id: string;
  artist_id: string;
  artist_name?: string;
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
  setlist?: SetlistSet[] | null;
  /** Ticket colours taken from the poster, or picked by hand. A night shares one. */
  palette?: ShowPalette | null;
  /** How loud it was, measured with the phone. */
  loudness?: LoudnessSummary | null;
}

export interface ShowPalette {
  accent: string;
  second: string;
  deep: string;
  /** Text colour that is readable on the accent. */
  on: string;
  /** The poster's own colours, kept so the accent can be re-picked by hand. */
  swatches?: string[];
  /** true while the colours come straight from the poster. */
  auto?: boolean;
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

export interface Album {
  id: string;
  artist: string;
  title: string;
  year?: number | null;
  status: AlbumStatus;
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
  edition?: string | null;
  /** Paid (owned) or target price (to buy). */
  price?: number | null;
  currency?: string | null;
  bought_on?: string | null;
  link?: string | null;
  notes?: string | null;
  created_at?: string;
  /** The album coach's note, when it pitched this album. */
  coach?: CoachNote | null;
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
  files?: number;
  artists: number;
  events: number;
  memories: number;
  albums?: number;
  skipped: number;
}
