import { PosterImage, type PosterItem } from './Posters';
import { useState } from 'react';
import { Check, ExternalLink, ImagePlus, Paperclip, Pencil, Plus, Star, Ticket, Trash2, Upload } from 'lucide-react';
import type { Artist, ArtistStatus, Attachment, ConcertEvent, Memory, Role } from './types';
import { ROLE_LABEL } from './nights';
import { ConfirmDialog, Modal } from './components';
import { fmtDate, statusLabel, ticketLabel, today as localToday } from './format';

/* ---------- Artist detail ---------- */

export function ArtistDetailModal({ artist, events, nightMates, onClose, onStatus, onAddEvent, onEdit, onDelete, onOpenEvent }:{
  artist:Artist;
  events:ConcertEvent[];
  /** The other bands on the same night as one of this band's shows. */
  nightMates:(e:ConcertEvent)=>string[];
  onClose:()=>void;
  onStatus:(s:ArtistStatus)=>void;
  onAddEvent:()=>void;
  onEdit:()=>void;
  onDelete:()=>void;
  onOpenEvent:(e:ConcertEvent)=>void;
}){
  const attended=events.filter(e=>e.ticket_status==='attended').length;
  const today=localToday();
  const upcoming=events.filter(e=>e.ticket_status==='purchased'&&(!e.event_date||e.event_date>=today)).sort((a,b)=>(a.event_date??'9999').localeCompare(b.event_date??'9999'));
  const upcomingIds=new Set(upcoming.map(e=>e.id));
  // One list: what's coming first (nearest first), then everything else, newest first.
  const ordered=[...upcoming,...events.filter(e=>!upcomingIds.has(e.id)).sort((a,b)=>(b.event_date??'').localeCompare(a.event_date??''))];
  return <Modal title={artist.name} kicker="BAND FILE / PRIVATE COLLECTION" onClose={onClose}>
    <h2 className="modal-title">{artist.name}</h2>
    <div className="modal-sub">{artist.genre} · PRIORITY {artist.priority}/5</div>
    <div className="detail-actions">
      <button className="ghost-button" onClick={onEdit}><Pencil size={14}/> Edit</button>
      <button className="ghost-button danger" onClick={onDelete}><Trash2 size={14}/> Delete</button>
    </div>
    <div className="detail-stats">
      <div><strong>{events.length}</strong><span>SHOWS LOGGED</span></div>
      <div><strong>{attended}</strong><span>ATTENDED</span></div>
      <div><strong>{upcoming.length}</strong><span>TICKETS IN HAND</span></div>
    </div>
    <div className="form-label">YOUR STATUS</div>
    <div className="status-choices">
      {(['want','ticketed','attended'] as ArtistStatus[]).map(s=>
        <button key={s} className={artist.status===s?'chosen':''} onClick={()=>onStatus(s)}>{statusLabel[s]}</button>)}
    </div>
    {artist.notes&&<>
      <div className="form-label">PERSONAL NOTES</div>
      <p className="detail-notes">{artist.notes}</p>
    </>}
    <div className="form-label">SHOWS / {events.length}</div>
    {events.length?ordered.map(e=>{
      const mates=nightMates(e);
      const night=[e.role?ROLE_LABEL[e.role]:null,mates.length?`with ${mates.join(', ')}`:null].filter(Boolean).join(' · ');
      const isUpcoming=upcomingIds.has(e.id);
      return <button key={e.id} className="mini-event clickable" onClick={()=>onOpenEvent(e)}>
        <span>{fmtDate(e.event_date,'Date to confirm')}</span>
        <strong>{e.event_name||e.venue||'Concert event'}</strong>
        <small>{isUpcoming&&<Ticket size={11}/>}{isUpcoming?'Upcoming · ':''}{ticketLabel[e.ticket_status]}</small>
        {night&&<em className="mini-night">{night}</em>}
      </button>;
    }):<div className="muted-note">No individual shows logged for this band.</div>}
    <button className="primary-button full" onClick={onAddEvent}><Plus size={16}/> LOG A SHOW FOR THIS BAND</button>
  </Modal>;
}

/* ---------- Concert detail ---------- */

export function ConcertDetailModal({ event, artist, sameNight, onOpenSibling, memories, attachments, posters, onOpenPoster, onAddPoster, onClose, onEdit, onDelete, onMarkAttended, onAddMemory, onEditMemory, onDeleteMemory, onUploadAttachment, onDeleteAttachment }:{
  event:ConcertEvent;
  artist?:Artist;
  sameNight:{event:ConcertEvent;name:string;role?:Role|null}[];
  onOpenSibling:(e:ConcertEvent)=>void;
  memories:Memory[];
  attachments:Attachment[];
  posters:PosterItem[];
  onOpenPoster:(list:PosterItem[],item:PosterItem)=>void;
  onAddPoster:()=>void;
  onClose:()=>void;
  onEdit:()=>void;
  onDelete:()=>void;
  onMarkAttended:()=>void;
  onAddMemory:(note:string)=>Promise<void>;
  onEditMemory:(id:string,note:string)=>Promise<void>;
  onDeleteMemory:(id:string)=>Promise<void>;
  onUploadAttachment:(file:File)=>Promise<void>;
  onDeleteAttachment:(id:string)=>Promise<void>;
}){
  const [newMemory,setNewMemory]=useState('');
  const [editingMemoryId,setEditingMemoryId]=useState<string|null>(null);
  const [editingMemoryText,setEditingMemoryText]=useState('');
  const [memoryBusy,setMemoryBusy]=useState(false);
  const [uploadError,setUploadError]=useState('');
  const [memoryError,setMemoryError]=useState('');
  const [memoryToDelete,setMemoryToDelete]=useState<string|null>(null);
  const [attachmentToDelete,setAttachmentToDelete]=useState<Attachment|null>(null);
  const location=[event.venue,event.city,event.state,event.country].filter(Boolean).join(', ');
  const isLocalFile=(a:Attachment)=>a.key.startsWith('local-');
  const files=attachments.filter(a=>a.kind!=='poster');

  const addMemory=async()=>{
    if(!newMemory.trim()||memoryBusy) return;
    setMemoryBusy(true);setMemoryError('');
    try{ await onAddMemory(newMemory.trim()); setNewMemory(''); }
    catch(err){setMemoryError(err instanceof Error?err.message:'Memory could not be saved.');}
    finally{ setMemoryBusy(false); }
  };
  const saveMemory=async(id:string)=>{
    setMemoryBusy(true);setMemoryError('');
    try{await onEditMemory(id,editingMemoryText);setEditingMemoryId(null);}
    catch(err){setMemoryError(err instanceof Error?err.message:'Memory could not be saved.');}
    finally{setMemoryBusy(false);}
  };

  return <Modal title={event.event_name??artist?.name??'Concert'} kicker="SHOW FILE / PRIVATE COLLECTION" onClose={onClose} wide>
    <h2 className="modal-title">{artist?.name??event.artist_name??'Unknown artist'}</h2>
    <div className="modal-sub">{[sameNight.length>0&&event.role?ROLE_LABEL[event.role]:null,event.event_name,fmtDate(event.event_date)].filter(Boolean).join(' · ')||'Concert record'}</div>
    {Array.isArray(event.lineup)&&event.lineup.length>0&&<div className="lineup-strip">
      <span>WITH</span>
      {event.lineup.map(name=><em key={name}>{name}</em>)}
    </div>}
    {sameNight.length>0&&<div className="lineup-strip">
      <span>SAME NIGHT</span>
      {sameNight.map(s=><button type="button" key={s.event.id} className="chip link" onClick={()=>onOpenSibling(s.event)}>{s.name}{s.role&&<small> · {ROLE_LABEL[s.role]}</small>}</button>)}
    </div>}
    <div className="detail-actions">
      {event.ticket_status!=='attended'&&<button className="ghost-button" onClick={onMarkAttended}><Check size={14}/> Mark attended</button>}
      <button className="ghost-button" onClick={onEdit}><Pencil size={14}/> Edit</button>
      <button className="ghost-button danger" onClick={onDelete}><Trash2 size={14}/> Delete</button>
    </div>

    <div className="detail-grid">
      <div className="detail-cell"><span>DATE</span><strong>{fmtDate(event.event_date)}</strong></div>
      <div className="detail-cell"><span>VENUE</span><strong>{event.venue??'Not recorded'}</strong></div>
      <div className="detail-cell"><span>LOCATION</span><strong>{location||'Not recorded'}</strong></div>
      <div className="detail-cell"><span>TICKET</span><strong>{ticketLabel[event.ticket_status]}{event.ticket_price!=null?` · ${event.ticket_price} ${event.currency??''}`:''}</strong></div>
      {event.ticket_url&&<div className="detail-cell"><span>TICKET URL</span><strong><a href={event.ticket_url} target="_blank" rel="noreferrer">Open link <ExternalLink size={11}/></a></strong></div>}
      {event.rating!=null&&<div className="detail-cell"><span>RATING</span><strong>{event.rating}/10 <Star size={11} className="star"/></strong></div>}
      {event.setlist_url&&<div className="detail-cell"><span>SETLIST</span><strong><a href={event.setlist_url} target="_blank" rel="noreferrer">View setlist <ExternalLink size={11}/></a></strong></div>}
    </div>

    {event.review&&<>
      <div className="form-label">PERSONAL REVIEW</div>
      <p className="detail-notes">{event.review}</p>
    </>}
    {event.travel_notes&&<>
      <div className="form-label">TRAVEL NOTES</div>
      <p className="detail-notes">{event.travel_notes}</p>
    </>}

    <div className="form-label">MEMORIES / {memories.length}</div>
    {memoryError&&<p className="form-error" role="alert">{memoryError}</p>}
    <div className="memory-add">
      <textarea rows={2} value={newMemory} onChange={e=>setNewMemory(e.target.value)} placeholder="Add a memory from this night…" aria-label="New memory"/>
      <button className="primary-button" onClick={()=>void addMemory()} disabled={memoryBusy||!newMemory.trim()}><Plus size={14}/> Add</button>
    </div>
    {memories.length?memories.map(m=>
      editingMemoryId===m.id
        ?<div className="memory-item editing" key={m.id}>
          <textarea rows={2} value={editingMemoryText} onChange={e=>setEditingMemoryText(e.target.value)} aria-label="Edit memory"/>
          <div className="memory-actions">
            <button className="ghost-button" onClick={()=>{setEditingMemoryId(null);}}>Cancel</button>
            <button className="primary-button" disabled={!editingMemoryText.trim()||memoryBusy} onClick={()=>{void saveMemory(m.id);}}>Save</button>
          </div>
        </div>
        :<div className="memory-item" key={m.id}>
          <p>{m.note}</p>
          <div className="memory-actions">
            <button className="icon-button small" aria-label="Edit memory" onClick={()=>{setEditingMemoryId(m.id);setEditingMemoryText(m.note);}}><Pencil size={13}/></button>
            <button className="icon-button small" aria-label="Delete memory" onClick={()=>setMemoryToDelete(m.id)}><Trash2 size={13}/></button>
          </div>
        </div>
    ):<div className="muted-note">No memories recorded yet.</div>}

    <div className="form-label">POSTERS / {posters.length}</div>
    {posters.length>0&&<ul className="poster-row">{posters.map(p=><li key={p.att.id}>
      <button type="button" className="poster-mini" onClick={()=>onOpenPoster(posters,p)} aria-label={`Open poster ${p.att.filename}`}><PosterImage att={p.att} alt=""/></button>
    </li>)}</ul>}
    <button type="button" className="upload-button" onClick={onAddPoster}><ImagePlus size={14}/> Add poster</button>

    <div className="form-label">ATTACHMENTS / {files.length}</div>
    <label className="upload-button">
      <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={e=>{
        const f=e.target.files?.[0];
        if(f){ void onUploadAttachment(f).catch(err=>setUploadError(err instanceof Error?err.message:'Upload failed')); }
        e.target.value='';
      }}/>
      <Upload size={14}/> Attach ticket or file
    </label>
    {uploadError&&<p className="form-error" role="alert">{uploadError}</p>}
    {files.length?files.map(a=><div className="attachment-item" key={a.id}>
      <Paperclip size={13}/>
      {isLocalFile(a)
        ?<span className="attachment-name">{a.filename} <small>(local demo — file not stored)</small></span>
        :<a href={`/api/attachments/${a.id}/download`} target="_blank" rel="noreferrer" className="attachment-name">{a.filename}</a>}
      <small>{Math.round(a.size/1024)} KB</small>
      <button className="icon-button small" aria-label={`Remove ${a.filename}`} onClick={()=>setAttachmentToDelete(a)}><Trash2 size={13}/></button>
    </div>):<div className="muted-note">No files attached yet.</div>}

    {attachmentToDelete&&<ConfirmDialog title="Remove this file?" message={`${attachmentToDelete.filename} will be permanently deleted from this show. This cannot be undone.`} confirmLabel="Remove file" danger onCancel={()=>setAttachmentToDelete(null)} onConfirm={()=>{const id=attachmentToDelete.id;setAttachmentToDelete(null);void onDeleteAttachment(id);}}/>}
    {memoryToDelete&&<ConfirmDialog title="Delete this memory?" message="This note will be permanently removed from this concert. This cannot be undone." confirmLabel="Delete memory" danger onCancel={()=>setMemoryToDelete(null)} onConfirm={()=>{const id=memoryToDelete;setMemoryToDelete(null);void onDeleteMemory(id);}}/>}
  </Modal>;
}
