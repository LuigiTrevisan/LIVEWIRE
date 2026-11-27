import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, CalendarDays, Check, ChevronDown, Disc3, Filter, LayoutDashboard, Plus, Search, Ticket, X } from 'lucide-react';
import { api } from './api';
import type { Artist, ArtistStatus, Bootstrap, ConcertEvent, TicketStatus } from './types';

type Tab = 'overview' | 'artists' | 'events';
const statusLabel: Record<ArtistStatus,string> = { want:'On the list', ticketed:'Ticket secured', attended:'Seen live' };
const ticketLabel: Record<TicketStatus,string> = { none:'No ticket', purchased:'Ticket secured', attended:'Attended' };
const fmtDate = (v?:string|null) => v ? new Date(`${v}T12:00:00`).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}) : 'Date unconfirmed';

function App() {
  const [data,setData] = useState<Bootstrap>({artists:[],events:[]});
  const [tab,setTab] = useState<Tab>('overview');
  const [query,setQuery] = useState('');
  const [filter,setFilter] = useState<'all'|ArtistStatus>('all');
  const [modal,setModal] = useState<'artist'|'event'|null>(null);
  const [selected,setSelected] = useState<Artist|null>(null);
  const [busy,setBusy] = useState(true);
  const [error,setError] = useState('');
  const [toast,setToast] = useState('');
  const reload = async () => { setBusy(true); try { setData(await api.bootstrap()); setError(''); } catch(e) { setError(e instanceof Error?e.message:'Could not load archive'); } finally { setBusy(false); } };
  useEffect(()=>{ void reload(); },[]);
  const counts = useMemo(()=>({want:data.artists.filter(a=>a.status==='want').length,ticketed:data.artists.filter(a=>a.status==='ticketed').length,attended:data.artists.filter(a=>a.status==='attended').length}),[data]);
  const events = useMemo(()=>[...data.events].sort((a,b)=>(a.event_date??'9999').localeCompare(b.event_date??'9999')),[data.events]);
  const nextEvent = events.find(e=>e.event_date&&e.event_date>=new Date().toISOString().slice(0,10)) ?? events.find(e=>e.ticket_status==='purchased');
  const artistById = (id:string) => data.artists.find(a=>a.id===id);
  const ticketedArtists = useMemo(()=>data.artists.filter(a=>a.status==='ticketed').sort((a,b)=>a.name.localeCompare(b.name)),[data.artists]);
  const attendedArtists = useMemo(()=>data.artists.filter(a=>a.status==='attended').sort((a,b)=>a.name.localeCompare(b.name)),[data.artists]);
  const filtered = useMemo(()=>data.artists.filter(a=>(filter==='all'||a.status===filter)&&a.name.toLowerCase().includes(query.toLowerCase())).sort((a,b)=>a.name.localeCompare(b.name)),[data.artists,filter,query]);
  const notify = (s:string) => { setToast(s); window.setTimeout(()=>setToast(''),2600); };
  const addArtist = async(name:string,genre:string) => { try { await api.addArtist({name,genre,status:'want'}); await reload(); setModal(null); notify('Artist added.'); } catch(e) { notify(e instanceof Error?e.message:'Could not add artist'); } };
  const addEvent = async(input:Partial<ConcertEvent>&{artist_id:string}) => { try { await api.addEvent(input); await reload(); setModal(null); notify('Concert added.'); } catch(e) { notify(e instanceof Error?e.message:'Could not add concert'); } };
  const changeStatus = async(a:Artist,status:ArtistStatus) => { try { await api.updateArtist(a.id,{status}); await reload(); setSelected(null); notify(`${a.name}: ${statusLabel[status].toLowerCase()}.`); } catch(e) { notify(e instanceof Error?e.message:'Update failed'); } };
  const markAttended = async(e:ConcertEvent) => { try { await api.updateEvent(e.id,{ticket_status:'attended'}); await reload(); notify('Concert marked attended.'); } catch(err) { notify(err instanceof Error?err.message:'Update failed'); } };
  const title = tab==='overview'?'The wall':tab==='artists'?'The bands':'The shows';

  return <div className="app-shell">
    <aside className="sidebar">
      <a className="brand" href="#" onClick={e=>{e.preventDefault();setTab('overview');}}><span className="brand-name">LIVE<span>WIRE</span></span><span className="brand-caption">PERSONAL GIG ARCHIVE</span></a>
      <div className="side-label">THE COLLECTION</div>
      <nav className="side-nav" aria-label="Main navigation">
        <button className={tab==='overview'?'active':''} onClick={()=>setTab('overview')}><LayoutDashboard size={16}/>The wall</button>
        <button className={tab==='artists'?'active':''} onClick={()=>setTab('artists')}><Disc3 size={16}/>The bands<span className="nav-count">{data.artists.length}</span></button>
        <button className={tab==='events'?'active':''} onClick={()=>setTab('events')}><CalendarDays size={16}/>The shows<span className="nav-count">{data.events.length}</span></button>
      </nav>
      <div className="sidebar-stamp"><span>PERSONAL</span><strong>NO<br/>GUEST<br/>LIST</strong><small>PRIVATE ACCESS</small></div>
      <div className="sidebar-bottom"><span className="sidebar-note">BUILT FROM LOUD NIGHTS.</span></div>
    </aside>

    <main className="main">
      <header className="topbar"><div className="breadcrumb">LIVEWIRE <span>//</span> {title.toUpperCase()}</div><div className="record-count"><span className="private-mark"/> PRIVATE ARCHIVE <i/> {data.artists.length} BANDS</div></header>
      {error&&<div className="error-banner">{error}<button onClick={()=>void reload()}>Retry</button></div>}
      {busy&&data.artists.length===0?<div className="loading">Tuning the archive…</div>:<>
        {tab==='overview'&&<section className="page overview-page">
          <div className="hero-slab">
            <div className="hero-main">
              <div className="hero-topline"><span>PERSONAL COLLECTION</span><span>VOL. 01 / LIVE RECORDS</span></div>
              <h1>LIVE<br/><em>WIRE</em></h1>
              <div className="hero-bottom"><span>ARTISTS, TICKETS<br/>AND LOUD MEMORIES.</span><span className="hero-index">EST. IN THE PIT <b>↘</b></span></div>
            </div>
            <div className="hero-rail">
              <div className="rail-head">YOUR CURRENT COUNT <span>///</span></div>
              <div className="rail-stat"><strong>{counts.attended.toString().padStart(2,'0')}</strong><span>SEEN LIVE</span></div>
              <div className="rail-stat"><strong>{counts.ticketed.toString().padStart(2,'0')}</strong><span>TICKETS IN HAND</span></div>
              <div className="rail-stat"><strong>{counts.want.toString().padStart(2,'0')}</strong><span>STILL TO CATCH</span></div>
              <button className="rail-add" onClick={()=>setModal('event')} disabled={data.artists.length===0}><Plus size={15}/> LOG A SHOW</button>
            </div>
          </div>

          <section className="content-section ticket-section">
            <div className="section-title"><h2>Tickets in hand</h2><button className="plain-link" onClick={()=>{setFilter('ticketed');setTab('artists');}}>All ticketed bands <ArrowUpRight size={14}/></button></div>
            {ticketedArtists.length?<div className="poster-grid">{ticketedArtists.map((a,i)=><button className={`poster-tile poster-${i%4}`} key={a.id} onClick={()=>setSelected(a)}><span className="poster-meta"><span>LIVEWIRE / TICKET FILE</span><span>NO. {String(i+1).padStart(2,'0')}</span></span><strong>{a.name}</strong><span className="poster-genre">{a.genre}</span><span className="poster-foot"><Ticket size={13}/> TICKET SECURED <ArrowUpRight size={14}/></span></button>)}</div>:<p className="empty-state">No tickets in the drawer yet. Add a show when one is booked.</p>}
          </section>

          <section className="content-section history-section">
            <div className="section-title"><h2>Already witnessed</h2><button className="plain-link" onClick={()=>{setFilter('attended');setTab('artists');}}>Show history <ArrowUpRight size={14}/></button></div>
            {attendedArtists.length?<div className="witness-list">{attendedArtists.map((a,i)=><button key={a.id} onClick={()=>setSelected(a)}><span className="witness-number">{String(i+1).padStart(2,'0')}</span><strong>{a.name}</strong><span>{a.genre}</span><Check size={15}/></button>)}</div>:<p className="empty-state">Your first show is waiting to be logged.</p>}
          </section>

          <section className="content-section next-section">
            <div className="section-title"><h2>Next on the calendar</h2><button className="plain-link" onClick={()=>setTab('events')}>All shows <ArrowUpRight size={14}/></button></div>
            {nextEvent?<div className="next-event"><div className="next-date">{fmtDate(nextEvent.event_date)}</div><div className="next-details"><h3>{artistById(nextEvent.artist_id)?.name??nextEvent.artist_name??'Unknown artist'}</h3><p>{[nextEvent.event_name,nextEvent.venue,nextEvent.city,nextEvent.state].filter(Boolean).join(' · ')||'Venue not recorded'}</p></div><span className={`status-label ${nextEvent.ticket_status}`}>{ticketLabel[nextEvent.ticket_status]}</span></div>:<p className="empty-state">No upcoming concerts recorded.</p>}
          </section>
        </section>}

        {tab==='artists'&&<section className="page">
          <div className="page-heading"><div><p className="page-kicker">THE COLLECTION / {data.artists.length} NAMES</p><h1>The bands</h1></div><button className="primary-button" onClick={()=>setModal('artist')}><Plus size={16}/> Add band</button></div>
          <div className="toolbar"><label className="search-box"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Find a band…" aria-label="Search artists"/></label><label className="filter-box"><Filter size={15}/><select value={filter} onChange={e=>setFilter(e.target.value as typeof filter)} aria-label="Filter artists"><option value="all">All statuses</option><option value="want">On the list</option><option value="ticketed">Ticket secured</option><option value="attended">Seen live</option></select><ChevronDown size={14}/></label></div>
          <div className="list-heading"><span>BAND / SOUND</span><span>STATUS</span></div>
          <div className="data-list">{filtered.map(a=><button className="data-row artist-row" key={a.id} onClick={()=>setSelected(a)}><span className="row-primary">{a.name}<small>{a.genre||'Genre not set'}</small></span><span className={`row-status ${a.status}`}>{statusLabel[a.status]}</span><ArrowUpRight size={14}/></button>)}</div>
          {filtered.length===0&&<p className="empty-state">Nothing in the archive matches that search.</p>}
          <p className="result-count">SHOWING {filtered.length} OF {data.artists.length} BANDS</p>
        </section>}

        {tab==='events'&&<section className="page">
          <div className="page-heading"><div><p className="page-kicker">GIG LOG / {data.events.length} RECORDS</p><h1>The shows</h1></div><button className="primary-button" onClick={()=>setModal('event')} disabled={data.artists.length===0}><Plus size={16}/> Log a show</button></div>
          <div className="list-heading event-list-heading"><span>DATE</span><span>BAND / EVENT</span><span>STATUS</span><span></span></div>
          <div className="event-list">{events.map((e,i)=><div className="event-row" key={e.id}><div className="event-date"><small>#{String(i+1).padStart(2,'0')}</small>{e.event_date?new Date(`${e.event_date}T12:00:00`).toLocaleDateString('en-US',{day:'2-digit',month:'short',year:'numeric'}):'DATE TBD'}</div><div className="event-info"><strong>{artistById(e.artist_id)?.name??e.artist_name??'Unknown artist'}</strong><span>{[e.event_name,e.venue,e.city,e.state].filter(Boolean).join(' · ')||'Details not recorded'}</span></div><span className={`row-status ${e.ticket_status}`}>{ticketLabel[e.ticket_status]}</span>{e.ticket_status!=='attended'?<button className="small-action" onClick={()=>void markAttended(e)} title="Mark as attended" aria-label="Mark as attended"><Check size={15}/></button>:<span className="attended-mark"><Check size={15}/></span>}</div>)}</div>
          {events.length===0&&<p className="empty-state">No shows in the log yet.</p>}
        </section>}
      </>}
      <footer className="footer"><span>LIVEWIRE / PRIVATE GIG ARCHIVE</span><span>KEEP THE STUB. REMEMBER THE NOISE.</span></footer>
    </main>

    <nav className="mobile-nav" aria-label="Mobile navigation"><button className={tab==='overview'?'active':''} onClick={()=>setTab('overview')}><LayoutDashboard size={18}/><span>Wall</span></button><button className={tab==='artists'?'active':''} onClick={()=>setTab('artists')}><Disc3 size={18}/><span>Bands</span></button><button className={tab==='events'?'active':''} onClick={()=>setTab('events')}><CalendarDays size={18}/><span>Shows</span></button><button onClick={()=>setModal('event')} disabled={data.artists.length===0}><Plus size={18}/><span>Log</span></button></nav>
    {selected&&<ArtistModal artist={selected} events={data.events.filter(e=>e.artist_id===selected.id)} onClose={()=>setSelected(null)} onStatus={s=>void changeStatus(selected,s)} onAddEvent={()=>{setSelected(null);setModal('event');}}/>}
    {modal==='artist'&&<AddArtistModal onClose={()=>setModal(null)} onAdd={addArtist}/>}
    {modal==='event'&&<AddEventModal artists={data.artists} onClose={()=>setModal(null)} onAdd={addEvent}/>}
    {toast&&<div className="toast" role="status">{toast}</div>}
  </div>;
}
function ArtistModal({artist,events,onClose,onStatus,onAddEvent}:{artist:Artist;events:ConcertEvent[];onClose:()=>void;onStatus:(s:ArtistStatus)=>void;onAddEvent:()=>void}){return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><div className="modal"><div className="modal-head"><span>BAND FILE / PRIVATE COLLECTION</span><button className="icon-button" onClick={onClose}><X size={18}/></button></div><h2 className="modal-title">{artist.name}</h2><div className="modal-sub">{artist.genre}</div><div className="form-label">YOUR STATUS</div><div className="status-choices">{(['want','ticketed','attended'] as ArtistStatus[]).map(s=><button key={s} className={artist.status===s?'chosen':''} onClick={()=>onStatus(s)}>{statusLabel[s]}</button>)}</div><div className="form-label">SHOW HISTORY / {events.length}</div>{events.length?events.map(e=><div className="mini-event" key={e.id}><span>{fmtDate(e.event_date)}</span><strong>{e.event_name||'Concert event'}</strong><small>{ticketLabel[e.ticket_status]}</small></div>):<div className="muted-note">No individual shows logged for this band.</div>}<button className="primary-button full" onClick={onAddEvent}><Plus size={16}/> LOG A SHOW FOR THIS BAND</button></div></div>}
function AddArtistModal({onClose,onAdd}:{onClose:()=>void;onAdd:(n:string,g:string)=>void}){const [name,setName]=useState('');const [genre,setGenre]=useState('Unclassified');return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><form className="modal" onSubmit={e=>{e.preventDefault();onAdd(name,genre);}}><div className="modal-head"><span>NEW BAND FILE</span><button type="button" className="icon-button" onClick={onClose}><X size={18}/></button></div><h2 className="modal-title">Add a band</h2><label className="form-label">BAND NAME<input required autoFocus value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Boris"/></label><label className="form-label">GENRE<input value={genre} onChange={e=>setGenre(e.target.value)} placeholder="e.g. Experimental Rock"/></label><button className="primary-button full" type="submit"><Plus size={16}/> ADD TO THE LIST</button></form></div>}
function AddEventModal({artists,onClose,onAdd}:{artists:Artist[];onClose:()=>void;onAdd:(v:Partial<ConcertEvent>&{artist_id:string})=>void}){const [artistId,setArtistId]=useState(artists[0]?.id??'');const [date,setDate]=useState('');const [venue,setVenue]=useState('');const [city,setCity]=useState('');const [state,setState]=useState('');const [ticket,setTicket]=useState<TicketStatus>('purchased');const [name,setName]=useState('');return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><form className="modal" onSubmit={e=>{e.preventDefault();onAdd({artist_id:artistId,event_name:name||undefined,event_date:date||undefined,venue:venue||undefined,city:city||undefined,state:state||undefined,ticket_status:ticket});}}><div className="modal-head"><span>NEW SHOW FILE</span><button type="button" className="icon-button" onClick={onClose}><X size={18}/></button></div><h2 className="modal-title">Log a show</h2><label className="form-label">BAND<select required value={artistId} onChange={e=>setArtistId(e.target.value)}>{artists.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label><label className="form-label">TOUR / EVENT<input value={name} onChange={e=>setName(e.target.value)} placeholder="Tour, festival or event (optional)"/></label><div className="two-fields"><label className="form-label">DATE<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label><label className="form-label">TICKET STATUS<select value={ticket} onChange={e=>setTicket(e.target.value as TicketStatus)}><option value="purchased">TICKET SECURED</option><option value="none">NO TICKET YET</option><option value="attended">ATTENDED</option></select></label></div><label className="form-label">VENUE<input value={venue} onChange={e=>setVenue(e.target.value)} placeholder="Venue name"/></label><div className="two-fields"><label className="form-label">CITY<input value={city} onChange={e=>setCity(e.target.value)} placeholder="City"/></label><label className="form-label">STATE<input value={state} onChange={e=>setState(e.target.value)} placeholder="SP"/></label></div><button className="primary-button full" type="submit"><Ticket size={16}/> SAVE SHOW TO THE LOG</button></form></div>}
export default App;