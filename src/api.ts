import type { Artist, Bootstrap, ConcertEvent } from './types';
import { seedArtists, seedEvents } from './seed';
const KEY='livewire-demo-v1';
const local=()=>typeof window!=='undefined'&&['localhost','127.0.0.1'].includes(location.hostname);
function readLocal():Bootstrap { try {const v=localStorage.getItem(KEY);if(v)return JSON.parse(v) as Bootstrap;}catch{} return {artists:seedArtists,events:seedEvents}; }
function writeLocal(data:Bootstrap){localStorage.setItem(KEY,JSON.stringify(data));}
async function request<T>(path:string,init?:RequestInit):Promise<T>{const r=await fetch(path,{...init,headers:{'content-type':'application/json',...(init?.headers??{})}});if(!r.ok){const e=await r.json().catch(()=>({error:r.statusText}));throw new Error(e.error??'Request failed');}return r.json() as Promise<T>;}
export const api={
 async bootstrap():Promise<Bootstrap>{if(local())return readLocal();return request('/api/bootstrap');},
 async addArtist(input:Pick<Artist,'name'|'genre'|'status'>):Promise<Artist>{if(local()){const d=readLocal();const a={...input,id:crypto.randomUUID(),priority:3};d.artists.push(a);writeLocal(d);return a;}return request('/api/artists',{method:'POST',body:JSON.stringify(input)});},
 async updateArtist(id:string,patch:Partial<Artist>):Promise<void>{if(local()){const d=readLocal();d.artists=d.artists.map(a=>a.id===id?{...a,...patch}:a);writeLocal(d);return;}await request(`/api/artists/${id}`,{method:'PATCH',body:JSON.stringify(patch)});},
 async addEvent(input:Partial<ConcertEvent>&{artist_id:string}):Promise<ConcertEvent>{if(local()){const d=readLocal();const e={id:crypto.randomUUID(),ticket_status:'none' as const,...input};d.events.push(e);if(e.ticket_status==='purchased'||e.ticket_status==='attended')d.artists=d.artists.map(a=>a.id===e.artist_id?{...a,status:e.ticket_status==='attended'?'attended':(a.status==='want'?'ticketed':a.status)}:a);writeLocal(d);return e;}return request('/api/events',{method:'POST',body:JSON.stringify(input)});},
 async updateEvent(id:string,patch:Partial<ConcertEvent>):Promise<void>{if(local()){const d=readLocal();d.events=d.events.map(e=>e.id===id?{...e,...patch}:e);const ev=d.events.find(e=>e.id===id);if(ev?.ticket_status==='attended')d.artists=d.artists.map(a=>a.id===ev.artist_id?{...a,status:'attended'}:a);writeLocal(d);return;}await request(`/api/events/${id}`,{method:'PATCH',body:JSON.stringify(patch)});}
};
