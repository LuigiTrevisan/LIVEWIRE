import { useMemo, useState } from 'react';
import { Plus, Save } from 'lucide-react';
import type { Artist, ConcertEvent, TicketStatus } from './types';
import { BRAZILIAN_STATES, COUNTRIES, DEFAULT_COUNTRY, isBrazil } from './locations';
import { Combobox, Modal } from './components';

export interface ConcertFormValues {
  artist_id: string;
  lineup: string;
  event_name: string;
  event_date: string;
  venue: string;
  country: string;
  state: string;
  city: string;
  ticket_status: TicketStatus;
  ticket_price: string;
  currency: string;
  ticket_url: string;
  rating: string;
  review: string;
  travel_notes: string;
  setlist_url: string;
}

const CURRENCIES = ['BRL','USD','EUR','GBP','ARS','MXN','CLP','COP','PEN','UYU','JPY','CAD','AUD','SEK','NOK','DKK','PLN','CHF','CNY','KRW','INR','ZAR'];

function toValues(event:ConcertEvent|null, artists:Artist[], preselectedArtistId?:string):ConcertFormValues {
  if(event) return {
    artist_id:event.artist_id,
    lineup:Array.isArray(event.lineup)?event.lineup.join(', '):typeof event.lineup==='string'?event.lineup:'',
    event_name:event.event_name??'',
    event_date:event.event_date??'',
    venue:event.venue??'',
    country:event.country??DEFAULT_COUNTRY,
    state:event.state??'',
    city:event.city??'',
    ticket_status:event.ticket_status,
    ticket_price:event.ticket_price!=null?String(event.ticket_price):'',
    currency:event.currency??'',
    ticket_url:event.ticket_url??'',
    rating:event.rating!=null?String(event.rating):'',
    review:event.review??'',
    travel_notes:event.travel_notes??'',
    setlist_url:event.setlist_url??'',
  };
  return {
    artist_id:preselectedArtistId??artists[0]?.id??'',
    lineup:'',
    event_name:'',event_date:'',venue:'',
    country:DEFAULT_COUNTRY,state:'',city:'',
    ticket_status:'purchased',ticket_price:'',currency:'BRL',
    ticket_url:'',rating:'',review:'',travel_notes:'',setlist_url:'',
  };
}

export function ConcertFormModal({ event, artists, events, preselectedArtistId, onClose, onSubmit, busy }:{
  event:ConcertEvent|null;
  artists:Artist[];
  events:ConcertEvent[];
  preselectedArtistId?:string;
  onClose:()=>void;
  onSubmit:(values:ConcertFormValues)=>Promise<void>;
  busy:boolean;
}){
  const [v,setV]=useState<ConcertFormValues>(()=>toValues(event,artists,preselectedArtistId));
  const [error,setError]=useState('');
  const set=(patch:Partial<ConcertFormValues>)=>setV(prev=>({...prev,...patch}));

  const cityOptions=useMemo(()=>{
    const set=new Set<string>();
    for(const e of events){ if(e.city&&e.country===v.country&&(!v.state||e.state===v.state)) set.add(e.city); }
    return [...set].sort((a,b)=>a.localeCompare(b));
  },[events,v.country,v.state]);

  const venueOptions=useMemo(()=>{
    const set=new Set<string>();
    for(const e of events){ if(e.venue) set.add(e.venue); }
    return [...set].sort((a,b)=>a.localeCompare(b));
  },[events]);

  const brazilian=isBrazil(v.country);
  const isEdit=Boolean(event);

  const submit=async(e:React.FormEvent)=>{
    e.preventDefault();
    setError('');
    if(!v.artist_id){setError('Choose an artist.');return;}
    if(v.ticket_price&&Number.isNaN(Number(v.ticket_price))){setError('Ticket price must be a number.');return;}
    if(v.rating&&(Number(v.rating.replace(',','.'))<1||Number(v.rating.replace(',','.'))>10)){setError('Rating must be between 1 and 10.');return;}
    if(v.ticket_url&&!/^https?:\/\//i.test(v.ticket_url)){setError('Ticket URL must start with http:// or https://.');return;}
    if(v.setlist_url&&!/^https?:\/\//i.test(v.setlist_url)){setError('Setlist URL must start with http:// or https://.');return;}
    await onSubmit(v);
  };

  return <Modal title={isEdit?'Edit concert':'Log a show'} kicker={isEdit?'EDIT SHOW FILE':'NEW SHOW FILE'} onClose={onClose} wide>
    <form onSubmit={e=>{void submit(e);}}>
      <h2 className="modal-title">{isEdit?'Edit concert':'Log a show'}</h2>
      <div className="modal-sub">{isEdit?'Update every detail of this record.':'Only the band is required — everything else is optional.'}</div>

      <fieldset className="form-section">
        <legend>BASIC INFORMATION</legend>
        <label className="form-label">BAND *
          <select required value={v.artist_id} onChange={e=>set({artist_id:e.target.value})}>
            {artists.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label className="form-label">TOUR / EVENT
          <input value={v.event_name} onChange={e=>set({event_name:e.target.value})} placeholder="Tour, festival or event name"/>
        </label>
        <label className="form-label">LINEUP — OTHER ARTISTS ON THE BILL
          <input value={v.lineup} onChange={e=>set({lineup:e.target.value})} placeholder="e.g. Faith No More, Mastodon (comma-separated)"/>
        </label>
        <div className="two-fields">
          <label className="form-label">DATE
            <input type="date" value={v.event_date} onChange={e=>set({event_date:e.target.value})}/>
          </label>
          <label className="form-label">TICKET STATUS
            <select value={v.ticket_status} onChange={e=>set({ticket_status:e.target.value as TicketStatus})}>
              <option value="purchased">TICKET SECURED</option>
              <option value="none">NO TICKET YET</option>
              <option value="attended">ATTENDED</option>
            </select>
          </label>
        </div>
      </fieldset>

      <fieldset className="form-section">
        <legend>LOCATION</legend>
        <label className="form-label">VENUE
          <Combobox value={v.venue} onChange={venue=>set({venue})} options={venueOptions} placeholder="Venue name" allowFree id="concert-venue"/>
        </label>
        <label className="form-label">COUNTRY
          <Combobox value={v.country} onChange={country=>set({country})} options={COUNTRIES.map(c=>c.name)} placeholder="Country" allowFree id="concert-country"/>
        </label>
        <div className="two-fields">
          <label className="form-label">{brazilian?'STATE':'STATE / PROVINCE'}
            {brazilian
              ?<Combobox value={v.state} onChange={state=>set({state})} options={BRAZILIAN_STATES} placeholder="State" allowFree id="concert-state"/>
              :<input value={v.state} onChange={e=>set({state:e.target.value})} placeholder="Region / province"/>}
          </label>
          <label className="form-label">CITY
            <Combobox value={v.city} onChange={city=>set({city})} options={cityOptions} placeholder="City" allowFree id="concert-city"/>
          </label>
        </div>
      </fieldset>

      <fieldset className="form-section">
        <legend>TICKET INFORMATION</legend>
        <div className="two-fields">
          <label className="form-label">TICKET PRICE
            <input type="number" min="0" step="0.01" value={v.ticket_price} onChange={e=>set({ticket_price:e.target.value})} placeholder="0.00"/>
          </label>
          <label className="form-label">CURRENCY
            <select value={v.currency} onChange={e=>set({currency:e.target.value})}>
              <option value="">—</option>
              {CURRENCIES.map(c=><option key={c} value={c}>{c}</option>)}
            </select>
          </label>
        </div>
        <label className="form-label">TICKET PURCHASE URL
          <input type="url" value={v.ticket_url} onChange={e=>set({ticket_url:e.target.value})} placeholder="https://…"/>
        </label>
      </fieldset>

      <fieldset className="form-section">
        <legend>PERSONAL</legend>
        <label className="form-label">PERSONAL RATING (1–10)
          <input type="number" min="1" max="10" step="0.1" value={v.rating} onChange={e=>set({rating:e.target.value})} placeholder="e.g. 8.5"/>
        </label>
        <label className="form-label">PERSONAL REVIEW
          <textarea rows={3} value={v.review} onChange={e=>set({review:e.target.value})} placeholder="How was the show?"/>
        </label>
        <label className="form-label">TRAVEL NOTES
          <textarea rows={2} value={v.travel_notes} onChange={e=>set({travel_notes:e.target.value})} placeholder="Trip, transport, road trip notes…"/>
        </label>
        <label className="form-label">SETLIST URL
          <input type="url" value={v.setlist_url} onChange={e=>set({setlist_url:e.target.value})} placeholder="https://…"/>
        </label>
      </fieldset>

      {error&&<p className="form-error" role="alert">{error}</p>}
      <button className="primary-button full" type="submit" disabled={busy}>
        {busy?'Saving…':isEdit?<><Save size={16}/> SAVE CHANGES</>:<><Plus size={16}/> ADD TO THE LOG</>}
      </button>
    </form>
  </Modal>;
}
