import { applyTrayStrips, findAlbumArt as lookupAlbumArt, isMbid } from './caa';
import type { AlbumArtLinks } from './caa';
import { artFetcher } from './artLookup';
import { findTrayStrips } from './artFit';
import type { Album, ArchiveExport, Artist, Attachment, Bootstrap, ConcertEvent, ImportResult, Memory } from './types';
import { t } from './i18n';
import { seedArtists, seedEvents } from './seed';
import { clampRating, clampPriority, normName, planStatusSync, renameInLineup, resolveLineup } from './status';
import type { Snapshot } from './status';
import { applyPlan, isEmptyPlan, nightIdsOf, nightRows, planNightMigration, planNightSave, showTypeOf } from './nights';
import type { ShowType } from './nights';
import { deleteBlob, getBlob, putBlob } from './blobstore';
import type { PreparedImage } from './images';
import { findDuplicate, mbFetch, musicLookup, planAlbum, planBulkAlbums } from './music';
import type { MbAlbum, MbArtist, MusicQuery } from './music';
import { planSetlist } from './setlist';
import { today as localToday } from './format';
import type { RecentSetlists, SetlistCandidate } from './setlist';
import type { ShareInfo } from './share';
import type { TabSong } from './tabs';

/** The To hear playlist on Spotify, as /api/spotify/status describes it. */
export interface SpotifyStatus {
 configured:boolean; connected:boolean; needsReconnect:boolean; user:string|null; playlist:string|null;
 lastSync:string|null; error:string|null; pending:boolean; waiting:number; missing:{id:string;artist:string;title:string}[];
}

const KEY='livewire-demo-v1';
const local=()=>typeof window!=='undefined'&&['localhost','127.0.0.1'].includes(location.hostname);

interface LocalData extends Bootstrap { memories:Memory[]; attachments:Attachment[]; albums:Album[]; }

export type EventInput=Partial<ConcertEvent>&{lineup_genres?:Record<string,string>;show_type?:ShowType};

function migrateNights(d:LocalData):LocalData{
  const plan=planNightMigration(d.events,d.artists,()=>crypto.randomUUID());
  if(isEmptyPlan(plan)) return d;
  applyPlan(d,plan);
  try{writeLocal(d);}catch{}
  return d;
}
const dropLocalBlobs=(list:Attachment[])=>{for(const a of list) if(a.kind==='poster'){void deleteBlob(`${a.id}:full`).catch(()=>undefined);void deleteBlob(`${a.id}:thumb`).catch(()=>undefined);}};
const keepSet=(d:LocalData)=>new Set([...d.memories.map(m=>m.event_id),...d.attachments.map(a=>a.event_id)]);

function readLocal():LocalData {
  try {
    const v=localStorage.getItem(KEY);
    if(v){
      const parsed=JSON.parse(v) as Partial<LocalData>;
      return migrateNights({artists:parsed.artists??seedArtists,events:parsed.events??seedEvents,memories:parsed.memories??[],attachments:parsed.attachments??[],albums:parsed.albums??[]});
    }
  }catch{}
  return migrateNights({artists:structuredClone(seedArtists),events:structuredClone(seedEvents),memories:[],attachments:[],albums:[]});
}
function writeLocal(data:LocalData){localStorage.setItem(KEY,JSON.stringify(data));}

const offlineMessage=()=>t('You are offline. Changes need a connection.');
const expiredMessage=()=>t('Your sign-in has expired. Reload the page to sign in again.');
/**
 * When the Cloudflare Access sign-in runs out, the gateway answers an API call with a redirect to its login
 * page on another site, which a script cannot follow. Ask for the redirect to be left alone, so it can be
 * told apart from a lost connection.
 */
const sessionExpired=(r:Response)=>r.type==='opaqueredirect';

async function request<T>(path:string,init?:RequestInit):Promise<T>{
  let r:Response;
  try{ r=await fetch(path,{...init,redirect:'manual',headers:{'content-type':'application/json',...(init?.headers??{})}}); }
  catch{ throw new Error(offlineMessage()); }
  if(sessionExpired(r)) throw new Error(expiredMessage());
  if(!r.ok){
    const e=await r.json().catch(()=>({error:r.statusText}));
    const raw=(e as {error?:string}).error;
    const named=raw&&/^An artist named “(.+)” already exists\.$/.exec(raw);
    const dupAlbumMsg=raw&&/^“(.+)” by (.+) is already in your library\.$/.exec(raw);
    throw new Error(named?t('An artist named “{name}” already exists.',{name:named[1]}):dupAlbumMsg?t('“{title}” by {artist} is already in your library.',{title:dupAlbumMsg[1],artist:dupAlbumMsg[2]}):raw?t(raw):t('Request failed'));
  }
  return r.json() as Promise<T>;
}

const snapshotOf=(d:LocalData):Snapshot=>({artists:d.artists.map(a=>({...a})),events:d.events.map(e=>({...e}))});
function syncStatuses(d:LocalData,before:Snapshot){
  for(const u of planStatusSync(before,snapshotOf(d))){
    d.artists=d.artists.map(a=>a.id===u.id?{...a,status:u.status,status_source:u.status_source}:a);
  }
}
function prepareLineup(d:LocalData,names:unknown,mainArtistId:string,genres?:Record<string,string>):string[]|null{
  const {lineup,create}=resolveLineup(names,d.artists,mainArtistId);
  for(const name of create) d.artists.push({id:crypto.randomUUID(),name,genre:genres?.[normName(name)]?.trim()||'Unclassified',status:'want',priority:3,notes:null,status_source:'derived'});
  return lineup.length?lineup:null;
}

const albumDup=(a:{artist:string;title:string})=>t('“{title}” by {artist} is already in your library.',{title:a.title,artist:a.artist});

export type AlbumArtEntry=AlbumArtLinks&{checked:number};
export const api={
 async bootstrap():Promise<Bootstrap>{
  if(local()){
    const d=readLocal();
    return {artists:d.artists,events:d.events,memories:d.memories,attachments:d.attachments,albums:d.albums};
  }
  let r:Response;
  try{ r=await fetch('/api/bootstrap',{redirect:'manual'}); }catch{ throw new Error(t('Could not reach the server, and there is no saved copy on this device yet.')); }
  if(sessionExpired(r)) throw new Error(expiredMessage());
  if(!r.ok){
    const e=await r.json().catch(()=>({error:r.statusText}));
    const raw=(e as {error?:string}).error;
    const named=raw&&/^An artist named “(.+)” already exists\.$/.exec(raw);
    throw new Error(named?t('An artist named “{name}” already exists.',{name:named[1]}):raw?t(raw):t('Request failed'));
  }
  const data=await r.json() as Bootstrap;
  const saved=r.headers.get('x-livewire-offline');
  return saved==='expired'?{...data,offline:true,expired:true}:saved==='1'?{...data,offline:true}:data;
 },

 /* ---------- music library ---------- */
 async addAlbum(input:Partial<Album>):Promise<Album>{
  if(local()){
    const plan=planAlbum(input as Record<string,unknown>);
    if(!plan.ok) throw new Error(t(plan.error));
    const d=readLocal();
    if(findDuplicate(d.albums,plan.fields.artist,plan.fields.title,undefined,plan.fields.status)) throw new Error(albumDup(plan.fields));
    const a:Album={id:crypto.randomUUID(),...plan.fields,created_at:new Date().toISOString()};
    d.albums.push(a);writeLocal(d);return a;
  }
  return request('/api/albums',{method:'POST',body:JSON.stringify(input)});
 },
 async addAlbums(items:Partial<Album>[]):Promise<{added:number;skipped:number}>{
  if(local()){
    const d=readLocal();
    const plan=planBulkAlbums(items,d.albums);
    if(!plan.ok) throw new Error(t(plan.error));
    const now=new Date().toISOString();
    for(const f of plan.fields) d.albums.push({id:crypto.randomUUID(),...f,created_at:now});
    writeLocal(d);return {added:plan.fields.length,skipped:plan.skipped};
  }
  return request('/api/albums/bulk',{method:'POST',body:JSON.stringify({albums:items})});
 },
 async updateAlbum(id:string,patch:Partial<Album>):Promise<Album>{
  if(local()){
    const d=readLocal();
    const existing=d.albums.find(a=>a.id===id);
    if(!existing) throw new Error(t('Album not found.'));
    const plan=planAlbum(patch as Record<string,unknown>,existing);
    if(!plan.ok) throw new Error(t(plan.error));
    if(findDuplicate(d.albums,plan.fields.artist,plan.fields.title,id,plan.fields.status)) throw new Error(albumDup(plan.fields));
    const updated:Album={...existing,...plan.fields};
    d.albums=d.albums.map(a=>a.id===id?updated:a);writeLocal(d);return updated;
  }
  return request(`/api/albums/${id}`,{method:'PATCH',body:JSON.stringify(patch)});
 },
 async deleteAlbum(id:string):Promise<void>{
  if(local()){
    const d=readLocal();
    if(!d.albums.some(a=>a.id===id)) throw new Error(t('Album not found.'));
    d.albums=d.albums.filter(a=>a.id!==id);writeLocal(d);return;
  }
  await request(`/api/albums/${id}`,{method:'DELETE'});
 },
 async music(q:MusicQuery):Promise<{artists:MbArtist[]}|{albums:MbAlbum[]}>{
  // The browser asks MusicBrainz itself: it has your own address, which is rarely throttled. The Worker's shared address often is.
  try{ return await musicLookup(q,mbFetch,{},{retries:2}); }
  catch(direct){
    if(local()) throw new Error(direct instanceof Error?t(direct.message):t('Music lookup is not available right now.'));
  }
  const p=new URLSearchParams({kind:q.kind});
  if(q.kind==='artists'||q.kind==='search') p.set('q',q.q);
  if(q.kind==='search'&&q.artist) p.set('artist',q.artist);
  if(q.kind==='albums') p.set('artist',q.artistMbid);
  if(q.kind==='barcode') p.set('code',q.code);
  // Fallback through the Worker, which retries by itself; if MusicBrainz is still busy, one more patient try from here.
  try { return await request(`/api/music?${p}`); }
  catch(e){
    if(!(e instanceof Error)||e.message!==t('Music lookup is busy. Try again in a moment.')) throw e;
    await new Promise(r=>setTimeout(r,2000));
    return request(`/api/music?${p}`);
  }
 },

 /* ---------- artists ---------- */
 async addArtist(input:Pick<Artist,'name'|'genre'|'status'>&Partial<Pick<Artist,'priority'|'notes'|'mbid'|'profile'>>):Promise<Artist>{
  if(local()){
    const d=readLocal();
    const name=input.name.trim();
    if(!name) throw new Error(t('Artist name is required.'));
    if(d.artists.some(a=>a.name.toLowerCase()===name.toLowerCase())) throw new Error(t('An artist named “{name}” already exists.', { name }));
    const a:Artist={...input,name,id:crypto.randomUUID(),priority:clampPriority(input.priority??3),notes:input.notes??null,status_source:input.status==='want'?'derived':'manual'};
    d.artists.push(a);writeLocal(d);return a;
  }
  return request('/api/artists',{method:'POST',body:JSON.stringify(input)});
 },
 async updateArtist(id:string,patch:Partial<Artist>):Promise<Artist>{
  if(local()){
    const d=readLocal();
    const existing=d.artists.find(a=>a.id===id);
    if(!existing) throw new Error(t('Artist not found.'));
    if(patch.name!==undefined){
      const name=patch.name.trim();
      if(!name) throw new Error(t('Artist name cannot be empty.'));
      if(d.artists.some(a=>a.id!==id&&a.name.toLowerCase()===name.toLowerCase())) throw new Error(t('An artist named “{name}” already exists.', { name }));
      patch={...patch,name};
    }
    const updated:Artist={...existing,...patch};
    if(patch.status!==undefined&&patch.status!==existing.status) updated.status_source='manual';
    d.artists=d.artists.map(a=>a.id===id?updated:a);
    if(updated.name!==existing.name){
      d.albums=d.albums.map(al=>normName(al.artist)===normName(existing.name)?{...al,artist:updated.name}:al);
      d.events=d.events.map(e=>{const next=renameInLineup(e.lineup,existing.name,updated.name);return next?{...e,lineup:next}:e;});
    }
    writeLocal(d);return updated;
  }
  return request(`/api/artists/${id}`,{method:'PATCH',body:JSON.stringify(patch)});
 },
 async deleteArtist(id:string):Promise<{deleted_events:number}>{
  if(local()){
    const d=readLocal();
    if(!d.artists.some(a=>a.id===id)) throw new Error(t('Artist not found.'));
    const deleted=d.events.filter(e=>e.artist_id===id).length;
    const removedEventIds=new Set(d.events.filter(e=>e.artist_id===id).map(e=>e.id));
    const before=snapshotOf(d);
    d.artists=d.artists.filter(a=>a.id!==id);
    d.events=d.events.filter(e=>e.artist_id!==id);
    syncStatuses(d,before);
    d.memories=d.memories.filter(m=>!removedEventIds.has(m.event_id));
    d.attachments=d.attachments.filter(a=>!removedEventIds.has(a.event_id));
    writeLocal(d);return {deleted_events:deleted};
  }
  return request(`/api/artists/${id}`,{method:'DELETE'});
 },

 /* ---------- events ---------- */
 async addEvent(input:EventInput&{artist_id:string}):Promise<ConcertEvent>{
  if(local()){
    const d=readLocal();
    if(!d.artists.some(a=>a.id===input.artist_id)) throw new Error(t('Artist not found.'));
    const before=snapshotOf(d);
    const {lineup,lineup_genres,show_type,night_id,...fields}=input;
    const {plan,eventId}=planNightSave({artists:d.artists,events:d.events,keep:keepSet(d),targetId:null,joinNightId:night_id??null,fields,bill:lineup??[],genres:lineup_genres,type:show_type??'support',newId:()=>crypto.randomUUID()});
    applyPlan(d,plan);
    syncStatuses(d,before);
    writeLocal(d);
    return d.events.find(e=>e.id===eventId)!;
  }
  return request('/api/events',{method:'POST',body:JSON.stringify(input)});
 },
 /** A patch with `lineup` or `show_type` is a full save from the form and keeps the whole night in step; anything else only touches this show. */
 async updateEvent(id:string,patch:EventInput):Promise<ConcertEvent>{
  if(local()){
    const d=readLocal();
    const existing=d.events.find(e=>e.id===id);
    if(!existing) throw new Error(t('Concert not found.'));
    if(patch.artist_id!==undefined&&!d.artists.some(a=>a.id===patch.artist_id)) throw new Error(t('Artist not found.'));
    const before=snapshotOf(d);
    const {lineup,lineup_genres,show_type,night_id:_night,...fields}=patch;
    void _night;
    if('lineup' in patch||'show_type' in patch){
      const type=show_type??showTypeOf(nightRows(d.events,existing.night_id).length?nightRows(d.events,existing.night_id):[existing]);
      const {plan}=planNightSave({artists:d.artists,events:d.events,keep:keepSet(d),targetId:id,fields,bill:lineup??[],genres:lineup_genres,type,newId:()=>crypto.randomUUID()});
      applyPlan(d,plan);
    }else{
      if('setlist' in fields){const p=planSetlist(fields.setlist);if(!p.ok) throw new Error(t(p.error));fields.setlist=p.value;}
      d.events=d.events.map(e=>e.id===id?{...e,...fields}:e);
    }
    syncStatuses(d,before);
    writeLocal(d);
    return d.events.find(e=>e.id===id)!;
  }
  return request(`/api/events/${id}`,{method:'PATCH',body:JSON.stringify(patch)});
 },
 /** Real pictures of the CD found so far, keyed by album. Empty in demo mode, which has no server. */
 async albumArtAll():Promise<Record<string,AlbumArtEntry>>{
  if(local()) return {};
  return (await request<{art:Record<string,AlbumArtEntry>}>('/api/albums/art')).art;
 },
 /**
  * Looks for the back cover and disc of one album, from this browser (MusicBrainz refuses the server's shared
  * address), then has the server remember the answer.
  */
 async findAlbumArt(album:Pick<Album,'id'|'mbid'|'barcode'>):Promise<AlbumArtEntry>{
  if(local()) throw new Error(t('Looking for CD pictures only works in the deployed app.'));
  if(!isMbid(album.mbid)) return {checked:Date.now()};
  const get=artFetcher({
   mb:mbFetch,
   caa:(u,i)=>globalThis.fetch(u,i),
   viaServer:id=>request<unknown>(`/api/caa/${encodeURIComponent(id)}`),
  });
  let links=await lookupAlbumArt(album.mbid,album.barcode,get);
  if(links.backRank===2&&links.back) links=applyTrayStrips(links,await findTrayStrips(links.back));
  const r=await request<{art:AlbumArtLinks;checked:number}>(`/api/albums/${encodeURIComponent(album.id)}/art`,{method:'PUT',body:JSON.stringify({mbid:album.mbid,art:links})});
  return {...r.art,checked:r.checked};
 },
 hasServer():boolean{ return !local(); },
 /** Facts looked up before (weather, CD credits, band members), by key. Nothing when there is no server. */
 async facts<T>(kind:'wx'|'cr'|'ar'|'tb'):Promise<Record<string,{data:T;checked:number}>>{
  if(local()) return {};
  return (await request<{facts:Record<string,{data:T;checked:number}>}>(`/api/facts?kind=${kind}`)).facts;
 },
 async keepFact(key:string,data:unknown):Promise<number>{
  if(local()) return Date.now();
  return (await request<{checked:number}>(`/api/facts/${encodeURIComponent(key)}`,{method:'PUT',body:JSON.stringify({data})})).checked;
 },
 async spotifyStatus():Promise<SpotifyStatus>{ return request<SpotifyStatus>('/api/spotify/status'); },
 async spotifySync():Promise<{status:SpotifyStatus}>{ return request<{status:SpotifyStatus}>('/api/spotify/sync',{method:'POST'}); },
 async spotifyDisconnect():Promise<SpotifyStatus>{ return request<SpotifyStatus>('/api/spotify/disconnect',{method:'POST'}); },
 /** The album's average on Rate Your Music, when a saved RYM chart has it. */
 async rymRating(artist:string,title:string):Promise<{avg:number;ratings:number|null;url:string}|null>{
  if(local()) return null;
  const r=await request<{avg?:number;ratings?:number|null;url?:string}>(`/api/rym/album?${new URLSearchParams({artist,title})}`);
  return typeof r.avg==='number'&&r.url?{avg:r.avg,ratings:r.ratings??null,url:r.url}:null;
 },
 /** A band's own tabs on Songsterr, each with its guitar tuning. Only through the server: Songsterr sends no CORS headers. */
 async tabs(artist:string):Promise<TabSong[]>{
  if(local()) throw new Error(t('Tunings only work in the deployed app.'));
  return (await request<{songs:TabSong[]}>(`/api/tabs?${new URLSearchParams({artist})}`)).songs;
 },
 async findSetlists(artist:string,date:string):Promise<SetlistCandidate[]>{
  try{ return (await request<{setlists:SetlistCandidate[]}>(`/api/setlist?${new URLSearchParams({artist,date})}`)).setlists; }
  catch(err){
    // Demo mode has no server behind it, so the lookup cannot work there.
    if(local()) throw new Error(t('Setlist lookup only works in the deployed app.'));
    throw err;
  }
 },
 async findRecentSetlists(artist:string,tour?:string|null):Promise<RecentSetlists>{
  try{ return await request<RecentSetlists>(`/api/setlist/recent?${new URLSearchParams({artist,today:localToday(),...(tour?{tour}:{})})}`); }
  catch(err){
    if(local()) throw new Error(t('Setlist lookup only works in the deployed app.'));
    throw err;
  }
 },
 /* ---------- share link (one show) ---------- */
 async getShare(eventId:string):Promise<ShareInfo|null>{
  if(local()) throw new Error(t('Share links only work in the deployed app.'));
  return (await request<{share:ShareInfo|null}>(`/api/events/${eventId}/share`)).share;
 },
 async createShare(eventId:string,opts:{file_ids:string[];show_link:boolean}):Promise<ShareInfo>{
  if(local()) throw new Error(t('Share links only work in the deployed app.'));
  return (await request<{share:ShareInfo}>(`/api/events/${eventId}/share`,{method:'POST',body:JSON.stringify(opts)})).share;
 },
 async revokeShare(eventId:string):Promise<void>{
  if(local()) throw new Error(t('Share links only work in the deployed app.'));
  await request(`/api/events/${eventId}/share`,{method:'DELETE'});
 },
 async deleteEvent(id:string,wholeNight=false):Promise<void>{
  if(local()){
    const d=readLocal();
    if(!d.events.some(e=>e.id===id)) throw new Error(t('Concert not found.'));
    const before=snapshotOf(d);
    const gone=new Set(wholeNight?nightIdsOf(d.events,id):[id]);
    d.events=d.events.filter(e=>!gone.has(e.id));
    d.memories=d.memories.filter(m=>!gone.has(m.event_id));
    dropLocalBlobs(d.attachments.filter(a=>gone.has(a.event_id)));
    d.attachments=d.attachments.filter(a=>!gone.has(a.event_id));
    syncStatuses(d,before);
    writeLocal(d);return;
  }
  await request(`/api/events/${id}${wholeNight?'?night=1':''}`,{method:'DELETE'});
 },

 /* ---------- memories ---------- */
 async addMemory(eventId:string,note:string):Promise<Memory>{
  if(local()){
    const d=readLocal();
    if(!d.events.some(e=>e.id===eventId)) throw new Error(t('Concert not found.'));
    const trimmed=note.trim();
    if(!trimmed) throw new Error(t('Memory note is required.'));
    const m:Memory={id:crypto.randomUUID(),event_id:eventId,note:trimmed,created_at:new Date().toISOString()};
    d.memories.unshift(m);writeLocal(d);return m;
  }
  return request(`/api/events/${eventId}/memories`,{method:'POST',body:JSON.stringify({note})});
 },
 async updateMemory(id:string,note:string):Promise<void>{
  if(local()){
    const d=readLocal();
    if(!d.memories.some(m=>m.id===id)) throw new Error(t('Memory not found.'));
    const trimmed=note.trim();
    if(!trimmed) throw new Error(t('Memory note is required.'));
    d.memories=d.memories.map(m=>m.id===id?{...m,note:trimmed}:m);
    writeLocal(d);return;
  }
  await request(`/api/memories/${id}`,{method:'PATCH',body:JSON.stringify({note})});
 },
 async deleteMemory(id:string):Promise<void>{
  if(local()){
    const d=readLocal();
    if(!d.memories.some(m=>m.id===id)) throw new Error(t('Memory not found.'));
    d.memories=d.memories.filter(m=>m.id!==id);
    writeLocal(d);return;
  }
  await request(`/api/memories/${id}`,{method:'DELETE'});
 },

 /* ---------- attachments ---------- */
 async addAttachment(eventId:string,file:File):Promise<Attachment>{
  if(local()){
    const d=readLocal();
    if(!d.events.some(e=>e.id===eventId)) throw new Error(t('Concert not found.'));
    if(file.size>12*1024*1024) throw new Error(t('Maximum file size is 12 MB.'));
    if(!['image/jpeg','image/png','image/webp','application/pdf'].includes(file.type)) throw new Error(t('Only JPG, PNG, WebP or PDF files are supported.'));
    const a:Attachment={id:crypto.randomUUID(),event_id:eventId,key:`local-${crypto.randomUUID()}`,filename:file.name,content_type:file.type,size:file.size,created_at:new Date().toISOString()};
    d.attachments.unshift(a);writeLocal(d);return a;
  }
  const form=new FormData();form.append('file',file);
  const r=await fetch(`/api/events/${eventId}/attachments`,{method:'POST',body:form});
  if(!r.ok){const e=await r.json().catch(()=>({error:r.statusText}));throw new Error((e as {error?:string}).error??t('Upload failed'));}
  return r.json() as Promise<Attachment>;
 },
 async addPoster(eventId:string,file:File,prepared:PreparedImage):Promise<Attachment>{
  if(local()){
    const d=readLocal();
    if(!d.events.some(e=>e.id===eventId)) throw new Error(t('Concert not found.'));
    const a:Attachment={id:crypto.randomUUID(),event_id:eventId,kind:'poster',width:prepared.width,height:prepared.height,key:`local-${crypto.randomUUID()}`,filename:file.name,content_type:file.type,size:file.size,created_at:new Date().toISOString()};
    await putBlob(`${a.id}:full`,file);
    await putBlob(`${a.id}:thumb`,prepared.thumb);
    d.attachments.unshift(a);writeLocal(d);return a;
  }
  const form=new FormData();
  form.append('file',file);form.append('kind','poster');
  form.append('width',String(prepared.width));form.append('height',String(prepared.height));
  form.append('thumb',new File([prepared.thumb],'thumb.webp',{type:prepared.thumb.type||'image/webp'}));
  let r:Response;
  try{ r=await fetch(`/api/events/${eventId}/attachments`,{method:'POST',body:form}); }catch{ throw new Error(offlineMessage()); }
  if(!r.ok){const e=await r.json().catch(()=>({error:r.statusText}));throw new Error((e as {error?:string}).error??t('Upload failed'));}
  return r.json() as Promise<Attachment>;
 },
 async deleteAttachment(id:string):Promise<void>{
  if(local()){
    const d=readLocal();
    if(!d.attachments.some(a=>a.id===id)) throw new Error(t('Attachment not found.'));
    dropLocalBlobs(d.attachments.filter(a=>a.id===id));
    d.attachments=d.attachments.filter(a=>a.id!==id);
    writeLocal(d);return;
  }
  await request(`/api/attachments/${id}`,{method:'DELETE'});
 },
 attachmentUrl(a:Attachment):string{
  return local()?URL.createObjectURL(new Blob([],{type:a.content_type})):`/api/attachments/${a.id}/download`;
 },

 /* ---------- export / import ---------- */
 async attachmentBlob(a:Attachment,variant:'full'|'thumb'='full'):Promise<Blob|null>{
  if(a.key.startsWith('local-')) return a.kind==='poster'?getBlob(`${a.id}:${variant}`).catch(()=>null):null;
  const r=await fetch(`/api/attachments/${a.id}/${variant==='thumb'?'thumb':'download'}`);
  return r.ok?r.blob():null;
 },
 async restoreAttachment(meta:Attachment,file:Uint8Array,thumb?:Uint8Array):Promise<boolean>{
  if(local()){
    if(meta.kind!=='poster'||!thumb) return false;
    const d=readLocal();
    if(!d.events.some(e=>e.id===meta.event_id)||d.attachments.some(a=>a.id===meta.id)) return false;
    await putBlob(`${meta.id}:full`,new Blob([file as BlobPart],{type:meta.content_type}));
    await putBlob(`${meta.id}:thumb`,new Blob([thumb as BlobPart],{type:'image/webp'}));
    d.attachments.unshift({...meta,key:`local-${meta.id}`});writeLocal(d);
    return true;
  }
  const form=new FormData();
  form.append('file',new File([file as BlobPart],meta.filename,{type:meta.content_type}));
  form.append('kind',meta.kind??'file');
  if(meta.width) form.append('width',String(meta.width));
  if(meta.height) form.append('height',String(meta.height));
  if(thumb) form.append('thumb',new File([thumb as BlobPart],'thumb.webp',{type:'image/webp'}));
  const r=await fetch(`/api/events/${meta.event_id}/attachments`,{method:'POST',body:form});
  return r.ok;
 },
 async exportArchive():Promise<ArchiveExport>{
  if(local()){
    const d=readLocal();
    return {format:'livewire-archive',version:1,exported_at:new Date().toISOString(),artists:d.artists,events:d.events,memories:d.memories,attachments:d.attachments,albums:d.albums};
  }
  return request('/api/export');
 },
 async importArchive(data:ArchiveExport):Promise<ImportResult>{
  if(data.format!=='livewire-archive'||data.version!==1) throw new Error(t('Not a LIVEWIRE archive file.'));
  if(!Array.isArray(data.artists)||!Array.isArray(data.events)) throw new Error(t('Archive file is missing artists or concerts.'));
  if(local()){
    const d=readLocal();
    const artistMap=new Map<string,string>();
    const before=snapshotOf(d);
    const eventMap=new Map<string,string>();
    let importedArtists=0,importedEvents=0,importedMemories=0,skipped=0;
    for(const a of data.artists){
      const existing=d.artists.find(x=>x.id===a.id)
        ??d.artists.find(x=>x.name.trim().toLowerCase()===a.name.trim().toLowerCase());
      if(existing){artistMap.set(a.id,existing.id);skipped++;continue;}
      d.artists.push({...a,priority:clampPriority(a.priority)});
      artistMap.set(a.id,a.id);
      importedArtists++;
    }
    for(const e of data.events){
      const artistId=artistMap.get(e.artist_id);
      if(!artistId){skipped++;continue;}
      const existing=d.events.find(x=>x.id===e.id);
      if(existing){eventMap.set(e.id,existing.id);skipped++;continue;}
      d.events.push({...e,artist_id:artistId});
      eventMap.set(e.id,e.id);
      importedEvents++;
    }
    for(const m of data.memories??[]){
      const eventId=eventMap.get(m.event_id);
      if(!eventId||d.memories.some(x=>x.id===m.id)){skipped++;continue;}
      d.memories.push({...m,event_id:eventId});
      importedMemories++;
    }
    let importedAlbums=0;
    for(const raw of data.albums??[]){
      const plan=planAlbum(raw as unknown as Record<string,unknown>);
      if(!plan.ok||!raw.id||d.albums.some(x=>x.id===raw.id)||findDuplicate(d.albums,plan.fields.artist,plan.fields.title,undefined,plan.fields.status)){skipped++;continue;}
      d.albums.push({id:raw.id,...plan.fields,created_at:raw.created_at});
      importedAlbums++;
    }
    syncStatuses(d,before);
    writeLocal(d);
    return {artists:importedArtists,events:importedEvents,memories:importedMemories,albums:importedAlbums,skipped};
  }
  return request('/api/import',{method:'POST',body:JSON.stringify(data)});
 },
};
