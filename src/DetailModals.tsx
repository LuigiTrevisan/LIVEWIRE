import { PosterImage, type PosterItem } from './Posters';
import { t } from './i18n';
import { useMemo, useRef, useState } from 'react';
import { Check, Ear, ExternalLink, Headphones, ImagePlus, ListMusic, ListOrdered, Paperclip, Pencil, Plus, Share2, Star, Ticket, Trash2, Upload } from 'lucide-react';
import type { Album, Artist, ArtistStatus, Attachment, ConcertEvent, Memory, Role, ShowPalette } from './types';
import { posterTokens } from './posterPalette';
import type { LoudnessSummary } from './loudness';
import { LoudnessCell, LoudnessMeter } from './LoudnessMeter';
import { NightSky } from './NightSky';
import { BandFacts } from './BandFacts';
import type { BandProfile } from './bandProfile';
import { ROLE_LABEL } from './nights';
import { ConfirmDialog, Modal } from './components';
import { FileViewer } from './FileViewer';
import { SetlistView } from './SetlistModal';
import { setlistSongCount } from './setlist';
import { Cover } from './MusicPage';
import { ALBUM_STATUS_LABEL } from './MusicLabels';
import { normName } from './status';
import { fmtDate, statusLabel, ticketLabel, today as localToday } from './format';

/* ---------- Artist detail ---------- */

export function ArtistDetailModal({ artist, events, albums, onSaveProfile, onAddAlbum, onAddDiscography, onOpenMusic, nightMates, onClose, onStatus, onAddEvent, onEdit, onDelete, onOpenEvent }:{
  artist:Artist;
  events:ConcertEvent[];
  albums:Album[];
  onSaveProfile:(mbid:string,profile:BandProfile)=>Promise<void>;
  onAddAlbum:()=>void;
  onAddDiscography:()=>void;
  onOpenMusic:()=>void;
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
  const ordered=[...upcoming,...events.filter(e=>!upcomingIds.has(e.id)).sort((a,b)=>(b.event_date??'').localeCompare(a.event_date??''))];
  return <Modal title={artist.name} kicker={t('BAND FILE / PRIVATE COLLECTION')} onClose={onClose}>
    <h2 className="modal-title">{artist.name}</h2>
    <div className="modal-sub">{t(artist.genre)} {t('· PRIORITY {n}/5', { n: artist.priority })}</div>
    <BandFacts artist={artist} onSave={onSaveProfile}/>
    <div className="detail-actions">
      <button className="ghost-button" onClick={onEdit}><Pencil size={14}/> {t('Edit')}</button>
      <button className="ghost-button danger" onClick={onDelete}><Trash2 size={14}/> {t('Delete')}</button>
    </div>
    <div className="detail-stats">
      <div><strong>{events.length}</strong><span>{t('SHOWS LOGGED')}</span></div>
      <div><strong>{attended}</strong><span>{t('ATTENDED')}</span></div>
      <div><strong>{upcoming.length}</strong><span>{t('TICKETS IN HAND')}</span></div>
    </div>
    <div className="form-label">{t('YOUR STATUS')}</div>
    <div className="status-choices">
      {(['want','ticketed','attended'] as ArtistStatus[]).map(s=>
        <button key={s} className={artist.status===s?'chosen':''} onClick={()=>onStatus(s)}>{statusLabel[s]}</button>)}
    </div>
    {artist.notes&&<>
      <div className="form-label">{t('PERSONAL NOTES')}</div>
      <p className="detail-notes">{artist.notes}</p>
    </>}
    <div className="form-label">{t('SHOWS /')} {events.length}</div>
    {events.length?ordered.map(e=>{
      const mates=nightMates(e);
      const night=[e.role?ROLE_LABEL[e.role]:null,mates.length?t('with {names}', { names: mates.join(', ') }):null].filter(Boolean).join(' · ');
      const isUpcoming=upcomingIds.has(e.id);
      return <button key={e.id} className="mini-event clickable" onClick={()=>onOpenEvent(e)}>
        <span>{fmtDate(e.event_date,t('Date to confirm'))}</span>
        <strong>{e.event_name||e.venue||t('Concert event')}</strong>
        <small>{isUpcoming&&<Ticket size={11}/>}{isUpcoming?t('Upcoming · '):''}{ticketLabel[e.ticket_status]}</small>
        {night&&<em className="mini-night">{night}</em>}
      </button>;
    }):<div className="muted-note">{t('No individual shows logged for this band.')}</div>}
    <div className="form-label">{t('ALBUMS /')} {albums.length}</div>
    {albums.length>0&&<ul className="mini-albums">{[...albums].sort((a,b)=>(a.year??9999)-(b.year??9999)).map(a=><li key={a.id}><Cover album={a} size={36}/><span>{a.title}{a.year?<small> {a.year}</small>:null}</span>{a.rating!=null&&<span className="album-rating">{a.rating}<small>/10</small></span>}<em className={`album-tag ${a.status}`}>{ALBUM_STATUS_LABEL[a.status]}</em></li>)}</ul>}
    <div className="detail-actions">
      <button className="ghost-button" onClick={onAddAlbum}><Plus size={14}/> {t('Add album')}</button>
      <button className="ghost-button" onClick={onAddDiscography}><ListMusic size={14}/> {t('Pick from a discography')}</button>
      {albums.length>0&&<button className="ghost-button" onClick={onOpenMusic}>{t('Open in the music library')}</button>}
    </div>
    <button className="primary-button full" onClick={onAddEvent}><Plus size={16}/> {t('LOG A SHOW FOR THIS BAND')}</button>
  </Modal>;
}

/* ---------- Concert detail ---------- */

export function ConcertDetailModal({ event, artist, sameNight, onSaveLoudness, onPrepare, onSetlist, onShare, onOpenSibling, memories, attachments, posters, onOpenPoster, onAddPoster, palette, onPalette, onClose, onEdit, onDelete, onMarkAttended, onAddMemory, onEditMemory, onDeleteMemory, onUploadAttachment, onDeleteAttachment }:{
  event:ConcertEvent;
  artist?:Artist;
  sameNight:{event:ConcertEvent;name:string;role?:Role|null}[];
  onOpenSibling:(e:ConcertEvent)=>void;
  onSaveLoudness:(l:LoudnessSummary)=>Promise<void>;
  onPrepare:(bands:string[])=>void;
  onSetlist:()=>void;
  onShare:()=>void;
  memories:Memory[];
  attachments:Attachment[];
  posters:PosterItem[];
  palette:ShowPalette|null;
  onPalette:(pick:{hex:string}|'auto')=>Promise<void>|void;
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
  const [viewFile,setViewFile]=useState<string|null>(null);
  const [metering,setMetering]=useState(false);
  // Show day: the date is today, or it was yesterday and the night is still going.
  const showDay=!!event.event_date&&(event.event_date===localToday()||(new Date().getHours()<6&&event.event_date===localToday(new Date(Date.now()-86_400_000))));
  const nightBands=[...new Map([artist?.name??event.artist_name,...sameNight.map(s=>s.name),...(Array.isArray(event.lineup)?event.lineup:[])]
    .filter((n):n is string=>Boolean(n&&n.trim())).map(n=>[normName(n),n.trim()] as const)).values()];

  const addMemory=async()=>{
    if(!newMemory.trim()||memoryBusy) return;
    setMemoryBusy(true);setMemoryError('');
    try{ await onAddMemory(newMemory.trim()); setNewMemory(''); }
    catch(err){setMemoryError(err instanceof Error?err.message:t('Memory could not be saved.'));}
    finally{ setMemoryBusy(false); }
  };
  const saveMemory=async(id:string)=>{
    setMemoryBusy(true);setMemoryError('');
    try{await onEditMemory(id,editingMemoryText);setEditingMemoryId(null);}
    catch(err){setMemoryError(err instanceof Error?err.message:t('Memory could not be saved.'));}
    finally{setMemoryBusy(false);}
  };

  // The page wears its poster's colours: the night's ticket colours, worked out for a whole page.
  const dress=useMemo(()=>palette?posterTokens(palette):null,[palette]);
  return <Modal title={event.event_name??artist?.name??t('Concert')} kicker={t('SHOW FILE / PRIVATE COLLECTION')} onClose={onClose} wide dress={dress}>
    <h2 className="modal-title">{artist?.name??event.artist_name??t('Unknown artist')}</h2>
    <div className="modal-sub">{[sameNight.length>0&&event.role?ROLE_LABEL[event.role]:null,event.event_name,event.tour&&normName(event.tour)!==normName(event.event_name??'')?event.tour:null,fmtDate(event.event_date)].filter(Boolean).join(' · ')||t('Concert record')}</div>
    {Array.isArray(event.lineup)&&event.lineup.length>0&&<div className="lineup-strip">
      <span>{t('WITH')}</span>
      {event.lineup.map(name=><em key={name}>{name}</em>)}
    </div>}
    {sameNight.length>0&&<div className="lineup-strip">
      <span>{t('SAME NIGHT')}</span>
      {sameNight.map(s=><button type="button" key={s.event.id} className="chip link" onClick={()=>onOpenSibling(s.event)}>{s.name}{s.role&&<small> · {ROLE_LABEL[s.role]}</small>}</button>)}
    </div>}
    <div className="detail-actions">
      {event.ticket_status!=='attended'&&<button className="ghost-button" onClick={()=>onPrepare(nightBands)}><Headphones size={14}/> {t('Prepare for the show')}</button>}
      {event.ticket_status!=='attended'&&<button className="ghost-button" onClick={onMarkAttended}><Check size={14}/> {t('Mark attended')}</button>}
      {showDay&&<button className="ghost-button" onClick={()=>setMetering(true)}><Ear size={14}/> {event.loudness?t('Measure again'):t('Measure loudness')}</button>}
      <button className="ghost-button" onClick={onShare}><Share2 size={14}/> {t('Share')}</button>
      <button className="ghost-button" onClick={onEdit}><Pencil size={14}/> {t('Edit')}</button>
      <button className="ghost-button danger" onClick={onDelete}><Trash2 size={14}/> {t('Delete')}</button>
    </div>

    <div className="detail-grid">
      <div className="detail-cell"><span>{t('DATE')}</span><strong>{fmtDate(event.event_date)}</strong></div>
      <div className="detail-cell"><span>{t('VENUE')}</span><strong>{event.venue??t('Not recorded')}</strong></div>
      <div className="detail-cell"><span>{t('LOCATION')}</span><strong>{location||t('Not recorded')}</strong></div>
      <div className="detail-cell"><span>{t('TICKET')}</span><strong>{ticketLabel[event.ticket_status]}{event.ticket_price!=null?` · ${event.ticket_price} ${event.currency??''}`:''}</strong></div>
      {event.ticket_url&&<div className="detail-cell"><span>{t('TICKET URL')}</span><strong><a href={event.ticket_url} target="_blank" rel="noreferrer">{t('Open link')} <ExternalLink size={11}/></a></strong></div>}
      {event.rating!=null&&<div className="detail-cell"><span>{t('RATING')}</span><strong>{event.rating}/10 <Star size={11} className="star"/></strong></div>}
      <NightSky event={event}/>
      {event.loudness&&<LoudnessCell l={event.loudness}/>}
      {event.setlist_url&&<div className="detail-cell"><span>{t('SETLIST')}</span><strong><a href={event.setlist_url} target="_blank" rel="noreferrer">{t('View setlist')} <ExternalLink size={11}/></a></strong></div>}
    </div>

    {metering&&<LoudnessMeter eventId={event.id} title={artist?.name??event.artist_name??t('Concert')} onSave={onSaveLoudness} onClose={()=>setMetering(false)}/>}
    <div className="form-label">{t('SETLIST /')} {setlistSongCount(event.setlist)}</div>
    {event.setlist?.length?<SetlistView sets={event.setlist} source={event.setlist_url}/>:<div className="muted-note">{t('No setlist saved yet.')}</div>}
    <button type="button" className="upload-button" onClick={onSetlist}><ListOrdered size={14}/> {event.setlist?.length?t('Edit setlist'):t('Find or add setlist')}</button>

    {event.review&&<>
      <div className="form-label">{t('PERSONAL REVIEW')}</div>
      <p className="detail-notes">{event.review}</p>
    </>}
    {event.travel_notes&&<>
      <div className="form-label">{t('TRAVEL NOTES')}</div>
      <p className="detail-notes">{event.travel_notes}</p>
    </>}

    <div className="form-label">{t('MEMORIES /')} {memories.length}</div>
    {memoryError&&<p className="form-error" role="alert">{memoryError}</p>}
    <div className="memory-add">
      <textarea rows={2} value={newMemory} onChange={e=>setNewMemory(e.target.value)} placeholder={t('Add a memory from this night…')} aria-label={t('New memory')}/>
      <button className="primary-button" onClick={()=>void addMemory()} disabled={memoryBusy||!newMemory.trim()}><Plus size={14}/> {t('Add')}</button>
    </div>
    {memories.length?memories.map(m=>
      editingMemoryId===m.id
        ?<div className="memory-item editing" key={m.id}>
          <textarea rows={2} value={editingMemoryText} onChange={e=>setEditingMemoryText(e.target.value)} aria-label={t('Edit memory')}/>
          <div className="memory-actions">
            <button className="ghost-button" onClick={()=>{setEditingMemoryId(null);}}>{t('Cancel')}</button>
            <button className="primary-button" disabled={!editingMemoryText.trim()||memoryBusy} onClick={()=>{void saveMemory(m.id);}}>{t('Save')}</button>
          </div>
        </div>
        :<div className="memory-item" key={m.id}>
          <p>{m.note}</p>
          <div className="memory-actions">
            <button className="icon-button small" aria-label={t('Edit memory')} onClick={()=>{setEditingMemoryId(m.id);setEditingMemoryText(m.note);}}><Pencil size={13}/></button>
            <button className="icon-button small" aria-label={t('Delete memory')} onClick={()=>setMemoryToDelete(m.id)}><Trash2 size={13}/></button>
          </div>
        </div>
    ):<div className="muted-note">{t('No memories recorded yet.')}</div>}

    <div className="form-label">{t('POSTERS /')} {posters.length}</div>
    {posters.length>0&&<ul className="poster-row">{posters.map(p=><li key={p.att.id}>
      <button type="button" className="poster-mini" onClick={()=>onOpenPoster(posters,p)} aria-label={t('Open poster {name}', { name: p.att.filename })}><PosterImage att={p.att} alt=""/></button>
    </li>)}</ul>}
    <button type="button" className="upload-button" onClick={onAddPoster}><ImagePlus size={14}/> {t('Add poster')}</button>
    {(posters.length>0||palette)&&<TicketColours palette={palette} onPalette={onPalette}/>}

    <div className="form-label">{t('ATTACHMENTS /')} {files.length}</div>
    <label className="upload-button">
      <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={e=>{
        const f=e.target.files?.[0];
        if(f){ void onUploadAttachment(f).catch(err=>setUploadError(err instanceof Error?err.message:t('Upload failed'))); }
        e.target.value='';
      }}/>
      <Upload size={14}/> {t('Attach ticket or file')}
    </label>
    {uploadError&&<p className="form-error" role="alert">{uploadError}</p>}
    {files.length?files.map(a=><div className="attachment-item" key={a.id}>
      <Paperclip size={13}/>
      {isLocalFile(a)
        ?<span className="attachment-name">{a.filename} <small>{t('(local demo — file not stored)')}</small></span>
        :<button type="button" className="attachment-name" onClick={()=>setViewFile(a.id)} aria-label={t('Open file {name}',{name:a.filename})}>{a.filename}</button>}
      <small>{Math.round(a.size/1024)} {t('KB')}</small>
      <button className="icon-button small" aria-label={t('Remove {name}', { name: a.filename })} onClick={()=>setAttachmentToDelete(a)}><Trash2 size={13}/></button>
    </div>):<div className="muted-note">{t('No files attached yet.')}</div>}

    {viewFile&&<FileViewer files={files.filter(a=>!isLocalFile(a))} startId={viewFile} onClose={()=>setViewFile(null)}/>}
    {attachmentToDelete&&<ConfirmDialog title={t('Remove this file?')} message={t('{name} will be permanently deleted from this show. This cannot be undone.', { name: attachmentToDelete.filename })} confirmLabel={t('Remove file')} danger onCancel={()=>setAttachmentToDelete(null)} onConfirm={()=>{const id=attachmentToDelete.id;setAttachmentToDelete(null);void onDeleteAttachment(id);}}/>}
    {memoryToDelete&&<ConfirmDialog title={t('Delete this memory?')} message={t('This note will be permanently removed from this concert. This cannot be undone.')} confirmLabel={t('Delete memory')} danger onCancel={()=>setMemoryToDelete(null)} onConfirm={()=>{const id=memoryToDelete;setMemoryToDelete(null);void onDeleteMemory(id);}}/>}
  </Modal>;
}


/** Picks the ticket colour: straight from the poster, from the poster's other colours, or any colour at all. */
function TicketColours({ palette, onPalette }:{ palette:ShowPalette|null; onPalette:(pick:{hex:string}|'auto')=>Promise<void>|void }){
  const timer=useRef<number|null>(null);
  const [custom,setCustom]=useState(palette?.accent??'#e8652a');
  const swatches=palette?.swatches??[];
  const commit=(hex:string)=>{
    setCustom(hex);
    if(timer.current!==null) window.clearTimeout(timer.current);
    timer.current=window.setTimeout(()=>{timer.current=null;void onPalette({hex});},450);
  };
  return <div className="tk-picker">
    <div className="form-label">{t('TICKET COLOUR /')}</div>
    <div className="tk-row">
      <button type="button" className={`tk-chip${palette?.auto!==false&&palette?' on':''}`} onClick={()=>void onPalette('auto')}>{t('From poster')}</button>
      {swatches.map(hex=><button key={hex} type="button" className={`tk-swatch${palette?.accent===hex?' on':''}`} style={{background:hex}} aria-label={t('Use {colour}',{colour:hex})} onClick={()=>void onPalette({hex})}/>)}
      <label className="tk-chip tk-custom"><input type="color" value={custom} onChange={e=>commit(e.target.value)} aria-label={t('Custom colour')}/>{t('Custom')}</label>
    </div>
    {palette&&<div className="tk-preview" style={{background:palette.accent,color:palette.on}}><b>{t('Ticket')}</b><span style={{background:palette.deep}}/><span style={{background:palette.second}}/></div>}
  </div>;
}
