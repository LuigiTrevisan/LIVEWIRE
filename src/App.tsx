import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, CalendarDays, Check, ChevronDown, Disc3, Download, Filter, LayoutDashboard, Plus, Search, Ticket, Upload, X } from 'lucide-react';
import { api } from './api';
import type { ArchiveExport, Artist, ArtistStatus, Bootstrap, ConcertEvent, TicketStatus } from './types';
import { ArtistFormModal, type ArtistFormValues } from './ArtistForm';
import { ConcertFormModal, type ConcertFormValues } from './ConcertForm';
import { ArtistDetailModal, ConcertDetailModal } from './DetailModals';
import { ActionMenu, ConfirmDialog } from './components';

type Tab = 'overview' | 'artists' | 'events';
type EventFilter = 'all' | 'upcoming' | 'past' | TicketStatus;
const statusLabel: Record<ArtistStatus,string> = { want:'On the list', ticketed:'Ticket secured', attended:'Seen live' };
const ticketLabel: Record<TicketStatus,string> = { none:'No ticket', purchased:'Ticket secured', attended:'Attended' };
const fmtDate = (v?:string|null) => v ? new Date(`${v}T12:00:00`).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}) : 'Date unconfirmed';
const today = () => new Date().toISOString().slice(0,10);

function App() {
  const [data,setData] = useState<Bootstrap>({artists:[],events:[]});
  const [tab,setTab] = useState<Tab>('overview');
  const [query,setQuery] = useState('');
  const [filter,setFilter] = useState<'all'|ArtistStatus>('all');
  const [eventQuery,setEventQuery] = useState('');
  const [eventFilter,setEventFilter] = useState<EventFilter>('all');
  const [eventArtistFilter,setEventArtistFilter] = useState('all');
  const [selectedArtist,setSelectedArtist] = useState<Artist|null>(null);
  const [selectedEvent,setSelectedEvent] = useState<ConcertEvent|null>(null);
  const [artistForm,setArtistForm] = useState<{open:boolean; artist:Artist|null}>({open:false,artist:null});
  const [concertForm,setConcertForm] = useState<{open:boolean; event:ConcertEvent|null; preselect?:string}>({open:false,event:null});
  const [confirm,setConfirm] = useState<{title:string;message:string;confirmLabel:string;action:()=>Promise<void>}|null>(null);
  const [busy,setBusy] = useState(true);
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState('');
  const [toast,setToast] = useState('');

  const reload = async () => { setBusy(true); try { const next=await api.bootstrap(); setData(next); setSelectedArtist(current=>current?next.artists.find(a=>a.id===current.id)??null:null); setSelectedEvent(current=>current?next.events.find(e=>e.id===current.id)??null:null); setError(''); } catch(e) { setError(e instanceof Error?e.message:'Could not load archive'); } finally { setBusy(false); } };
  useEffect(()=>{ void reload(); },[]);

  const notify = (s:string) => { setToast(s); window.setTimeout(()=>setToast(''),2600); };
  const run = async(action:()=>Promise<unknown>,successMessage:string) => {
    setSaving(true);
    try { await action(); await reload(); notify(successMessage); return true; }
    catch(e) { notify(e instanceof Error?e.message:'Operation failed'); return false; }
    finally { setSaving(false); }
  };

  const counts = useMemo(()=>({want:data.artists.filter(a=>a.status==='want').length,ticketed:data.artists.filter(a=>a.status==='ticketed').length,attended:data.artists.filter(a=>a.status==='attended').length}),[data]);
  const artistById = (id:string) => data.artists.find(a=>a.id===id);
  const memoriesFor = (eventId:string) => (data.memories??[]).filter(m=>m.event_id===eventId);
  const attachmentsFor = (eventId:string) => (data.attachments??[]).filter(a=>a.event_id===eventId);

  const sortedEvents = useMemo(()=>[...data.events].sort((a,b)=>{
    if(!a.event_date&&!b.event_date) return 0;
    if(!a.event_date) return 1;
    if(!b.event_date) return -1;
    return b.event_date.localeCompare(a.event_date); // newest first
  }),[data.events]);

  const nextEvent = useMemo(()=>{
    const t=today();
    const upcoming=data.events
      .filter(e=>e.event_date&&e.event_date>=t&&e.ticket_status!=='attended')
      .sort((a,b)=>a.event_date!.localeCompare(b.event_date!));
    if(upcoming.length) return upcoming[0];
    return data.events
      .filter(e=>e.ticket_status==='purchased')
      .sort((a,b)=>(a.event_date??'9999').localeCompare(b.event_date??'9999'))[0];
  },[data.events]);
  const ticketedArtists = useMemo(()=>data.artists.filter(a=>a.status==='ticketed').sort((a,b)=>a.name.localeCompare(b.name)),[data.artists]);
  const attendedArtists = useMemo(()=>data.artists.filter(a=>a.status==='attended').sort((a,b)=>a.name.localeCompare(b.name)),[data.artists]);
  const filtered = useMemo(()=>data.artists.filter(a=>(filter==='all'||a.status===filter)&&a.name.toLowerCase().includes(query.toLowerCase())).sort((a,b)=>a.name.localeCompare(b.name)),[data.artists,filter,query]);

  const filteredEvents = useMemo(()=>sortedEvents.filter(e=>{
    const artist=artistById(e.artist_id);
    const text=[artist?.name,e.artist_name,e.event_name,e.venue,e.city,e.state,e.country,...(Array.isArray(e.lineup)?e.lineup:[])].filter(Boolean).join(' ').toLowerCase();
    if(eventQuery&&!text.includes(eventQuery.toLowerCase())) return false;
    if(eventArtistFilter!=='all'&&e.artist_id!==eventArtistFilter) return false;
    if(eventFilter==='all') return true;
    if(eventFilter==='upcoming') return Boolean(e.event_date&&e.event_date>=today());
    if(eventFilter==='past') return Boolean(e.event_date&&e.event_date<today());
    return e.ticket_status===eventFilter;
  }),[sortedEvents,eventQuery,eventFilter,eventArtistFilter,data.artists]);

  /* ---------- artist actions ---------- */
  const submitArtistForm = async(values:ArtistFormValues) => {
    const editing=artistForm.artist;
    const ok=await run(
      ()=>editing?api.updateArtist(editing.id,values):api.addArtist({name:values.name,genre:values.genre,status:values.status}),
      editing?'Band updated.':'Band added.',
    );
    if(ok) setArtistForm({open:false,artist:null});
  };
  const deleteArtist = (a:Artist) => {
    const n=data.events.filter(e=>e.artist_id===a.id).length;
    setConfirm({
      title:`Delete ${a.name}?`,
      message:n>0
        ?`This band has ${n} concert record${n===1?'':'s'} in your archive. Deleting the band also deletes those concerts permanently — this cannot be undone.`
        :'This band will be removed from your collection permanently. This cannot be undone.',
      confirmLabel:'Delete band',
      action:async()=>{ setConfirm(null); const ok=await run(()=>api.deleteArtist(a.id),`${a.name} deleted.`); if(ok)setSelectedArtist(null); },
    });
  };

  /* ---------- concert actions ---------- */
  const submitConcertForm = async(values:ConcertFormValues) => {
    const editing=concertForm.event;
    const payload:Partial<ConcertEvent>&{artist_id:string}={
      artist_id:values.artist_id,
      lineup:values.lineup.trim()?values.lineup.split(',').map(s=>s.trim()).filter(Boolean):undefined,
      event_name:values.event_name||undefined,
      event_date:values.event_date||undefined,
      venue:values.venue||undefined,
      city:values.city||undefined,
      state:values.state||undefined,
      country:values.country||undefined,
      ticket_status:values.ticket_status,
      ticket_price:values.ticket_price===''?undefined:Number(values.ticket_price),
      currency:values.currency||undefined,
      ticket_url:values.ticket_url||undefined,
      rating:values.rating===''?undefined:Number(values.rating),
      review:values.review||undefined,
      travel_notes:values.travel_notes||undefined,
      setlist_url:values.setlist_url||undefined,
    };
    const ok=await run(
      ()=>editing?api.updateEvent(editing.id,payload):api.addEvent(payload),
      editing?'Concert updated.':'Concert added.',
    );
    if(ok) setConcertForm({open:false,event:null});
  };
  const deleteEvent = (e:ConcertEvent) => {
    setConfirm({
      title:'Delete this concert?',
      message:`${artistById(e.artist_id)?.name??e.artist_name??'This concert'} — ${fmtDate(e.event_date)} will be removed permanently, along with its memories and attachments. This cannot be undone.`,
      confirmLabel:'Delete concert',
      action:async()=>{ setConfirm(null); const ok=await run(()=>api.deleteEvent(e.id),'Concert deleted.'); if(ok)setSelectedEvent(null); },
    });
  };
  const markAttended = async(e:ConcertEvent) => { await run(()=>api.updateEvent(e.id,{ticket_status:'attended'}),'Concert marked attended.'); };

  /* ---------- memory + attachment actions ---------- */
  const addMemory = async(note:string) => { if(!selectedEvent) throw new Error('No concert selected.'); const ok=await run(()=>api.addMemory(selectedEvent.id,note),'Memory added.'); if(!ok) throw new Error('Memory was not saved.'); };
  const editMemory = async(id:string,note:string) => { const ok=await run(()=>api.updateMemory(id,note),'Memory updated.'); if(!ok) throw new Error('Memory was not saved.'); };
  const deleteMemory = async(id:string) => { await run(()=>api.deleteMemory(id),'Memory deleted.'); };
  const uploadAttachment = async(file:File) => { if(!selectedEvent) throw new Error('No concert selected.'); const ok=await run(()=>api.addAttachment(selectedEvent.id,file),'File attached.'); if(!ok) throw new Error('File was not attached.'); };
  const deleteAttachment = async(id:string) => { await run(()=>api.deleteAttachment(id),'Attachment removed.'); };

  /* ---------- export ---------- */
  const exportArchive = async() => {
    try {
      const archive=await api.exportArchive();
      const blob=new Blob([JSON.stringify(archive,null,2)],{type:'application/json'});
      const url=URL.createObjectURL(blob);
      const a=document.createElement('a');
      a.href=url; a.download=`livewire-archive-${today()}.json`;
      a.click(); URL.revokeObjectURL(url);
      notify('Archive exported.');
    } catch(e) { notify(e instanceof Error?e.message:'Export failed'); }
  };

  const importArchiveFile = async(file:File) => {
    try {
      const parsed=JSON.parse(await file.text()) as ArchiveExport;
      if(parsed.format!=='livewire-archive'||parsed.version!==1||!Array.isArray(parsed.artists)||!Array.isArray(parsed.events)){
        throw new Error('This is not a valid LIVEWIRE archive file.');
      }
      setConfirm({
        title:'Import archive?',
        message:'Existing records will be kept. Matching bands will be reused and imported shows will be linked to them. JSON backups do not contain attachment files stored in R2.',
        confirmLabel:'Import archive',
        action:async()=>{
          setConfirm(null);
          setSaving(true);
          try{
            const result=await api.importArchive(parsed);
            await reload();
            notify(`Imported ${result.artists} bands, ${result.events} shows and ${result.memories} memories. ${result.skipped} records skipped.`);
            setConfirm(null);
          }catch(e){notify(e instanceof Error?e.message:'Import failed');}
          finally{setSaving(false);}
        },
      });
    }catch(e){notify(e instanceof Error?e.message:'Could not read archive file');}
  };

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
      <div className="sidebar-stamp"><span>PERSONAL</span><strong>PRIVATE<br/>USE<br/>ONLY</strong><small>PERSONAL ARCHIVE</small></div>
      <div className="sidebar-bottom">
        <button className="export-button" onClick={()=>void exportArchive()}><Download size={13}/> EXPORT ARCHIVE</button>
        <label className="export-button" style={{cursor:'pointer'}}>
          <Upload size={13}/> IMPORT ARCHIVE
          <input type="file" accept="application/json,.json" style={{display:'none'}} onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void importArchiveFile(file);}}/>
        </label>
        <span className="sidebar-note">PERSONAL COLLECTION</span>
      </div>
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
              <div className="hero-bottom"><span>BANDS / TICKETS<br/>/ SHOW HISTORY</span><span className="hero-index">COLLECTION INDEX <b>↘</b></span></div>
            </div>
            <div className="hero-rail">
              <div className="rail-head">YOUR CURRENT COUNT <span>///</span></div>
              <div className="rail-stat"><strong>{counts.attended.toString().padStart(2,'0')}</strong><span>SEEN LIVE</span></div>
              <div className="rail-stat"><strong>{counts.ticketed.toString().padStart(2,'0')}</strong><span>TICKETS IN HAND</span></div>
              <div className="rail-stat"><strong>{counts.want.toString().padStart(2,'0')}</strong><span>STILL TO CATCH</span></div>
              <button className="rail-add" onClick={()=>setConcertForm({open:true,event:null})} disabled={data.artists.length===0}><Plus size={15}/> LOG A SHOW</button>
            </div>
          </div>

          <section className="content-section ticket-section">
            <div className="section-title"><h2>Tickets in hand</h2><button className="plain-link" onClick={()=>{setFilter('ticketed');setTab('artists');}}>All ticketed bands <ArrowUpRight size={14}/></button></div>
            {ticketedArtists.length?<div className="poster-grid">{ticketedArtists.map((a,i)=><button className={`poster-tile poster-${i%4}`} key={a.id} onClick={()=>setSelectedArtist(a)}><span className="poster-meta"><span>LIVEWIRE / TICKET FILE</span><span>NO. {String(i+1).padStart(2,'0')}</span></span><strong>{a.name}</strong><span className="poster-genre">{a.genre}</span><span className="poster-foot"><Ticket size={13}/> TICKET SECURED <ArrowUpRight size={14}/></span></button>)}</div>:<p className="empty-state">No tickets in the drawer yet. Add a show when one is booked.</p>}
          </section>

          <section className="content-section history-section">
            <div className="section-title"><h2>Already witnessed</h2><button className="plain-link" onClick={()=>{setFilter('attended');setTab('artists');}}>Show history <ArrowUpRight size={14}/></button></div>
            {attendedArtists.length?<div className="witness-list">{attendedArtists.map((a,i)=><button key={a.id} onClick={()=>setSelectedArtist(a)}><span className="witness-number">{String(i+1).padStart(2,'0')}</span><strong>{a.name}</strong><span>{a.genre}</span><Check size={15}/></button>)}</div>:<p className="empty-state">Your first show is waiting to be logged.</p>}
          </section>

          <section className="content-section next-section">
            <div className="section-title"><h2>Next on the calendar</h2><button className="plain-link" onClick={()=>setTab('events')}>All shows <ArrowUpRight size={14}/></button></div>
            {nextEvent?<div className="next-event"><div className="next-date">{fmtDate(nextEvent.event_date)}</div><div className="next-details"><h3>{artistById(nextEvent.artist_id)?.name??nextEvent.artist_name??'Unknown artist'}</h3><p>{[nextEvent.event_name,nextEvent.venue,nextEvent.city,nextEvent.state].filter(Boolean).join(' · ')||'Venue not recorded'}</p></div><span className={`status-label ${nextEvent.ticket_status}`}>{ticketLabel[nextEvent.ticket_status]}</span></div>:<p className="empty-state">No upcoming concerts recorded.</p>}
          </section>
        </section>}

        {tab==='artists'&&<section className="page">
          <div className="page-heading"><div><p className="page-kicker">THE COLLECTION / {data.artists.length} NAMES</p><h1>The bands</h1></div><button className="primary-button" onClick={()=>setArtistForm({open:true,artist:null})}><Plus size={16}/> Add band</button></div>
          <div className="toolbar"><label className="search-box"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Find a band…" aria-label="Search artists"/></label><label className="filter-box"><Filter size={15}/><select value={filter} onChange={e=>setFilter(e.target.value as typeof filter)} aria-label="Filter artists"><option value="all">All statuses</option><option value="want">On the list</option><option value="ticketed">Ticket secured</option><option value="attended">Seen live</option></select><ChevronDown size={14}/></label></div>
          <div className="list-heading"><span>BAND / SOUND</span><span>STATUS</span><span></span></div>
          <div className="data-list">{filtered.map(a=><div className="data-row artist-row" key={a.id}>
            <button className="row-main" onClick={()=>setSelectedArtist(a)}><span className="row-primary">{a.name}<small>{a.genre||'Genre not set'}</small></span><span className={`row-status ${a.status}`}>{statusLabel[a.status]}</span><ArrowUpRight size={14}/></button>
            <ActionMenu label={`Actions for ${a.name}`} items={[
              {label:'Edit',onSelect:()=>setArtistForm({open:true,artist:a})},
              {label:'Delete',danger:true,onSelect:()=>deleteArtist(a)},
            ]}/>
          </div>)}</div>
          {filtered.length===0&&<p className="empty-state">Nothing in the archive matches that search.</p>}
          <p className="result-count">SHOWING {filtered.length} OF {data.artists.length} BANDS</p>
        </section>}

        {tab==='events'&&<section className="page">
          <div className="page-heading"><div><p className="page-kicker">GIG LOG / {data.events.length} RECORDS</p><h1>The shows</h1></div><button className="primary-button" onClick={()=>setConcertForm({open:true,event:null})} disabled={data.artists.length===0}><Plus size={16}/> Log a show</button></div>
          <div className="toolbar">
            <label className="search-box"><Search size={16}/><input value={eventQuery} onChange={e=>setEventQuery(e.target.value)} placeholder="Search band, event, venue, city…" aria-label="Search concerts"/></label>
            <label className="filter-box"><Filter size={15}/><select value={eventFilter} onChange={e=>setEventFilter(e.target.value as EventFilter)} aria-label="Filter concerts">
              <option value="all">All shows</option><option value="upcoming">Upcoming</option><option value="past">Past</option>
              <option value="purchased">Ticket secured</option><option value="none">No ticket</option><option value="attended">Attended</option>
            </select><ChevronDown size={14}/></label>
            <label className="filter-box"><select value={eventArtistFilter} onChange={e=>setEventArtistFilter(e.target.value)} aria-label="Filter by artist">
              <option value="all">All bands</option>
              {data.artists.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
            </select><ChevronDown size={14}/></label>
          </div>
          <div className="list-heading event-list-heading"><span>DATE</span><span>BAND / EVENT</span><span>STATUS</span><span></span></div>
          <div className="event-list">{filteredEvents.map(e=><div className="event-row" key={e.id}>
            <button className="event-main" onClick={()=>setSelectedEvent(e)}>
              <div className="event-date"><small>{e.event_date&&e.event_date>=today()?'UPCOMING':'RECORD'}</small>{e.event_date?new Date(`${e.event_date}T12:00:00`).toLocaleDateString('en-US',{day:'2-digit',month:'short',year:'numeric'}):'DATE TBD'}</div>
              <div className="event-info"><strong>{artistById(e.artist_id)?.name??e.artist_name??'Unknown artist'}{Array.isArray(e.lineup)&&e.lineup.length?` + ${e.lineup.length}`:''}</strong><span>{[e.event_name,e.venue,e.city,e.state].filter(Boolean).join(' · ')||'Details not recorded'}</span></div>
              <span className={`row-status ${e.ticket_status}`}>{ticketLabel[e.ticket_status]}</span>
            </button>
            {e.ticket_status!=='attended'&&<button className="small-action" onClick={()=>void markAttended(e)} title="Mark as attended" aria-label="Mark as attended"><Check size={15}/></button>}
            {e.ticket_status==='attended'&&<span className="attended-mark"><Check size={15}/></span>}
            <ActionMenu label="Actions for this concert" items={[
              {label:'Edit',onSelect:()=>setConcertForm({open:true,event:e})},
              {label:'Delete',danger:true,onSelect:()=>deleteEvent(e)},
            ]}/>
          </div>)}</div>
          {filteredEvents.length===0&&<p className="empty-state">{data.events.length===0?'No shows in the log yet.':'No shows match those filters.'}</p>}
          <p className="result-count">SHOWING {filteredEvents.length} OF {data.events.length} SHOWS</p>
        </section>}
      </>}
      <footer className="footer"><span>LIVEWIRE / PRIVATE GIG ARCHIVE</span><span>{data.events.length} SHOW RECORDS</span></footer>
    </main>

    <nav className="mobile-nav" aria-label="Mobile navigation"><button className={tab==='overview'?'active':''} onClick={()=>setTab('overview')}><LayoutDashboard size={18}/><span>Wall</span></button><button className={tab==='artists'?'active':''} onClick={()=>setTab('artists')}><Disc3 size={18}/><span>Bands</span></button><button className={tab==='events'?'active':''} onClick={()=>setTab('events')}><CalendarDays size={18}/><span>Shows</span></button><button onClick={()=>setConcertForm({open:true,event:null})} disabled={data.artists.length===0}><Plus size={18}/><span>Log</span></button></nav>

    {selectedArtist&&<ArtistDetailModal
      artist={selectedArtist}
      events={data.events.filter(e=>e.artist_id===selectedArtist.id)}
      onClose={()=>setSelectedArtist(null)}
      onStatus={s=>void run(()=>api.updateArtist(selectedArtist.id,{status:s}),`${selectedArtist.name}: ${statusLabel[s].toLowerCase()}.`)}
      onAddEvent={()=>{setSelectedArtist(null);setConcertForm({open:true,event:null,preselect:selectedArtist.id});}}
      onEdit={()=>{setArtistForm({open:true,artist:selectedArtist});setSelectedArtist(null);}}
      onDelete={()=>deleteArtist(selectedArtist)}
      onOpenEvent={e=>{setSelectedArtist(null);setSelectedEvent(e);}}
    />}
    {selectedEvent&&<ConcertDetailModal
      event={selectedEvent}
      artist={artistById(selectedEvent.artist_id)}
      memories={memoriesFor(selectedEvent.id)}
      attachments={attachmentsFor(selectedEvent.id)}
      onClose={()=>setSelectedEvent(null)}
      onEdit={()=>{setConcertForm({open:true,event:selectedEvent});setSelectedEvent(null);}}
      onDelete={()=>deleteEvent(selectedEvent)}
      onMarkAttended={()=>void markAttended(selectedEvent)}
      onAddMemory={addMemory}
      onEditMemory={editMemory}
      onDeleteMemory={deleteMemory}
      onUploadAttachment={uploadAttachment}
      onDeleteAttachment={deleteAttachment}
    />}
    {artistForm.open&&<ArtistFormModal artist={artistForm.artist} onClose={()=>setArtistForm({open:false,artist:null})} onSubmit={submitArtistForm} busy={saving}/>}
    {concertForm.open&&<ConcertFormModal event={concertForm.event} artists={data.artists} events={data.events} preselectedArtistId={concertForm.preselect} onClose={()=>setConcertForm({open:false,event:null})} onSubmit={submitConcertForm} busy={saving}/>}
    {confirm&&<ConfirmDialog title={confirm.title} message={confirm.message} confirmLabel={confirm.confirmLabel} danger onConfirm={()=>void confirm.action()} onCancel={()=>setConfirm(null)}/>}
    {toast&&<div className="toast" role="status">{toast}</div>}
  </div>;
}

export default App;