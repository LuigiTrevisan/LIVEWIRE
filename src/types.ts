export type ArtistStatus = 'want' | 'ticketed' | 'attended';
export type TicketStatus = 'none' | 'purchased' | 'attended';
export interface Artist { id:string; name:string; genre:string; status:ArtistStatus; priority:number; notes?:string|null; }
export interface ConcertEvent { id:string; artist_id:string; artist_name?:string; event_name?:string|null; event_date?:string|null; venue?:string|null; city?:string|null; state?:string|null; country?:string|null; ticket_status:TicketStatus; ticket_price?:number|null; currency?:string|null; ticket_url?:string|null; travel_notes?:string|null; rating?:number|null; review?:string|null; }
export interface Bootstrap { artists:Artist[]; events:ConcertEvent[]; }
