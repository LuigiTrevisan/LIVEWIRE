import { createRemoteJWKSet, jwtVerify } from 'jose';
import { seedArtists, seedEvents } from '../src/seed';
import {
  clampPriority, clampRating, isArtistStatus, isTicketStatus,
  normName, planStatusSync, renameInLineup,
} from '../src/status';
import type { Snapshot } from '../src/status';
import { ROLE_ORDER, isEmptyPlan, isRole, nightIdsOf, nightRows, planNightMigration, planNightSave, showTypeOf } from '../src/nights';
import type { NightPlan, ShowType } from '../src/nights';
import type { Album, AlbumStatus, Artist, ArtistStatus, ConcertEvent, TicketStatus } from '../src/types';
import { parsePalette } from '../src/posterPalette';
import { cleanLoudness } from '../src/loudness';
import { cleanProfile } from '../src/bandProfile';
import { cleanCoach, COACH_FILES } from '../src/coach';
import { extCors, extRoute } from './ext';
import { canonRoute, rymAlbumRoute, rymExtRoute, rymRawRoute } from './rym';
import { disconnect, finishLogin, loginUrl, spotifyStatus, SpotifyError, syncToHear } from './spotify';
import { cleanArt, isMbid, type AlbumArtLinks } from '../src/caa';
import { MB_USER_AGENT, listsClash, musicLookup, planAlbum, planBulkAlbums, type MusicQuery } from '../src/music';
import { SETLIST_API, parseSetlistColumn, parseSetlistFm, planSetlist, setlistSearchUrl, artistSearchUrl, pickSetlistArtist, artistSetlistsUrl, recentShows, predictSetlist, makeFmClient } from '../src/setlist';
import type { RecentSetlists, SetlistCandidate } from '../src/setlist';
import { SONGSTERR, PAGE, songsUrl, bandSongs } from '../src/tabs';
import type { TabSong } from '../src/tabs';
import { isShareToken, makeShareToken, renderSharePage, renderUnavailablePage, shareExpiry, shareLang, isShareExpired } from '../src/share';
import type { ShareInfo } from '../src/share';
import { SHARE_PAGE_JS, SHARE_SW_JS } from '../src/shareOffline';

interface Env { DB:D1Database; MEDIA:R2Bucket; ASSETS:Fetcher; ACCESS_TEAM_DOMAIN?:string; ACCESS_AUD?:string; APP_ENV?:string; /** Secret: a free setlist.fm API key. Without it the setlist lookup says it is not set up. */ SETLIST_API_KEY?:string; /** Only for local testing: point the lookup at a stand-in server. */ SETLIST_API_BASE?:string; /** Only for local testing: a stand-in for Songsterr. */ SONGSTERR_BASE?:string; /** The Client ID of the Spotify extensions' service token (not a secret). */ EXT_CLIENT_ID?:string; /** The LIVEWIRE app on Spotify for Developers (PKCE: no secret). */ SPOTIFY_CLIENT_ID?:string; SPOTIFY_API_BASE?:string; SPOTIFY_ACCOUNTS_BASE?:string; }
/** Header values must be ASCII: give old clients a safe name and modern ones the real UTF-8 name (RFC 5987). */
function contentDisposition(filename:string):string{
  const clean=filename.replace(/[\r\n"\\]/g,'');
  const ascii=clean.replace(/[^\x20-\x7e]/g,'_');
  return `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(clean).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase())}`;
}
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
const id=()=>crypto.randomUUID();
let fmKey='';
const fmFetch=makeFmClient(u=>fetch(u,{headers:{accept:'application/json','x-api-key':fmKey,'accept-language':'en'}}));
/** An error whose message is meant for the person (everything else is logged and answered generically). */
class HttpError extends Error{ constructor(readonly status:number,message:string){super(message);} }
const readJson=async(request:Request):Promise<any>=>{
  let v:unknown; try{ v=await request.json(); }catch{ throw new HttpError(400,'Request body must be valid JSON.'); }
  if(!v||typeof v!=='object'||Array.isArray(v)) throw new HttpError(400,'Request body must be valid JSON.');
  return v;
};
/** D1 takes up to 100 bound values per statement, so long id lists are read in slices. */
const chunk=<T,>(items:T[],size:number):T[][]=>{const out:T[][]=[];for(let i=0;i<items.length;i+=size)out.push(items.slice(i,i+size));return out;};
/** One db.batch() counts as a single query against the per-request limit, so write in big slices. */
async function runBatches(db:D1Database,st:D1PreparedStatement[],size=100){ for(const part of chunk(st,size)) await db.batch(part); }
let cachedJwks: ReturnType<typeof createRemoteJWKSet> | undefined;
let cachedIssuer='';

/** Who is asking: you (signed in through Access), the album coach (an Access service token), or nobody. */
async function authenticate(request: Request, env: Env): Promise<'user'|'coach'|'ext'|false> {
  const host = new URL(request.url).hostname;

  // Local development only: the deployed Worker sets APP_ENV=production, so this can never open it up.
  if (env.APP_ENV !== 'production' && (host === 'localhost' || host === '127.0.0.1')) return request.headers.get('x-dev-coach') ? 'coach' : request.headers.get('x-dev-ext') ? 'ext' : 'user';

  const token = request.headers.get('Cf-Access-Jwt-Assertion');

  if (!token) {
    console.warn('[AUTH] Missing Cf-Access-Jwt-Assertion header');
    return false;
  }

  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) {
    console.error('[AUTH] Missing environment variables:', {
      ACCESS_TEAM_DOMAIN: Boolean(env.ACCESS_TEAM_DOMAIN),
      ACCESS_AUD: Boolean(env.ACCESS_AUD)
    });
    return false;
  }

  try {
    const issuer = env.ACCESS_TEAM_DOMAIN.replace(/\/$/, '');

    if (!cachedJwks || cachedIssuer !== issuer) {
      cachedIssuer = issuer;
      cachedJwks = createRemoteJWKSet(
        new URL(`${issuer}/cdn-cgi/access/certs`)
      );
    }

    const { payload } = await jwtVerify(token, cachedJwks, {
      issuer,
      audience: env.ACCESS_AUD
    });
    // A service token's pass names the token (common_name) and no person.
    // The Spotify extensions have a token of their own; any other token is the coach's.
    if (!payload.email && typeof payload.common_name === 'string') return env.EXT_CLIENT_ID && payload.common_name === env.EXT_CLIENT_ID ? 'ext' : 'coach';

  } catch (err) {
    console.error('[AUTH] JWT verification failed:', 
      err instanceof Error ? err.message : String(err)
    );
    return false;
  }
  return 'user';
}

/** The coach's routes: everything it reads at the start of a session and writes as it goes. */
async function coachRoute(request:Request,env:Env,url:URL):Promise<Response|null>{
  const db=env.DB;
  // The must-listen pool: every RYM chart page saved by the userscript, one album per release.
  if(url.pathname==='/api/coach/canon'&&request.method==='GET') return canonRoute(db,url,json);
  if(url.pathname==='/api/coach/rym/raw'&&request.method==='GET') return rymRawRoute(db,env.MEDIA,url,json);
  // MusicBrainz credits read outside the browser (when it keeps turning the browser away): only credit sheets of
  // your CDs (cr:) and band or person sheets (ar:), the same facts the app keeps when it reads them itself.
  if(url.pathname==='/api/coach/facts'&&request.method==='POST'){
    let body:{facts?:Record<string,unknown>};
    try{ body=await request.json() as {facts?:Record<string,unknown>}; }catch{ return json({error:'Send JSON.'},400); }
    const entries=Object.entries(body.facts??{});
    if(!entries.length||entries.length>200) return json({error:'Send 1 to 200 facts.'},400);
    const albumIds=new Set(((await db.prepare('SELECT id FROM albums').all<{id:string}>()).results??[]).map(r=>r.id));
    const now=Date.now();
    const writes:D1PreparedStatement[]=[];
    for(const [key,data] of entries){
      const ok=/^ar:[0-9a-f-]{36}$/.test(key)||(/^cr:/.test(key)&&albumIds.has(key.slice(3)));
      const text=JSON.stringify(data);
      if(!ok||text.length>200_000) return json({error:`Not a credits fact: ${key.slice(0,60)}`},400);
      writes.push(db.prepare('INSERT INTO facts(key,data,checked_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET data=excluded.data,checked_at=excluded.checked_at').bind(key,text,now));
    }
    await db.batch(writes);
    return json({saved:writes.length});
  }
  if(url.pathname==='/api/coach/sync'&&request.method==='GET'){
    const [files,albums,artists,events]=await Promise.all([
      db.prepare('SELECT name,body,updated_at FROM coach_files').all<{name:string;body:string;updated_at:number}>(),
      db.prepare('SELECT id,artist,title,year,status,rating,mbid,coach FROM albums ORDER BY artist COLLATE NOCASE,year').all<Record<string,unknown>>(),
      db.prepare('SELECT name,genre,status FROM artists ORDER BY name COLLATE NOCASE').all<Record<string,unknown>>(),
      db.prepare(`SELECT e.event_date AS date,e.ticket_status AS status,e.rating,e.role,COALESCE(a.name,'') AS band FROM events e LEFT JOIN artists a ON a.id=e.artist_id ORDER BY e.event_date`).all<Record<string,unknown>>(),
    ]);
    const all=(albums.results??[]).map(a=>({...a,coach:cleanCoach(a.coach)}));
    return json({
      files:Object.fromEntries((files.results??[]).map(f=>[f.name,{body:f.body,updated:f.updated_at}])),
      pitches:all.filter(a=>a.coach),
      library:{albums:all.map(({coach:_c,...a})=>a),bands:artists.results??[],shows:events.results??[]},
    });
  }
  const fileMatch=url.pathname.match(/^\/api\/coach\/files\/([^/]+)$/);
  if(fileMatch&&request.method==='PUT'){
    const name=decodeURIComponent(fileMatch[1]);
    if(!(COACH_FILES as readonly string[]).includes(name)) return json({error:'Unknown coach file.'},400);
    const body=await request.text();
    if(body.length>600_000) return json({error:'Too large.'},413);
    const now=Date.now();
    await db.prepare('INSERT INTO coach_files(name,body,updated_at) VALUES(?,?,?) ON CONFLICT(name) DO UPDATE SET body=excluded.body,updated_at=excluded.updated_at').bind(name,body,now).run();
    return json({name,updated:now});
  }
  if(url.pathname==='/api/coach/pitches'&&request.method==='POST'){
    const b=await readJson(request) as Record<string,unknown>;
    const artist=String(b.artist??'').trim().slice(0,300), title=String(b.title??'').trim().slice(0,300);
    const note=cleanCoach(b.coach);
    if(!artist||!title) return json({error:'Artist and title are required.'},400);
    if(!note) return json({error:'The coach note needs a date (YYYY-MM-DD).'},400);
    const year=Number.isInteger(b.year)&&(b.year as number)>1800&&(b.year as number)<2200?b.year as number:null;
    const mbid=isMbid(b.mbid)?b.mbid as string:null;
    // From the RYM pool the coach often knows the Spotify album: the To hear playlist then needs no search.
    const spotify=typeof b.spotify==='string'&&/^[A-Za-z0-9]{22}$/.test(b.spotify)?b.spotify:null;
    // An album you already have keeps its list and details; it only gains the note.
    const rows=await db.prepare('SELECT id,artist,title,status,coach FROM albums').all<{id:string;artist:string;title:string;status:string;coach:string|null}>();
    const same=(rows.results??[]).find(r=>normName(r.artist)===normName(artist)&&normName(r.title)===normName(title));
    if(same){
      const merged={...(cleanCoach(same.coach)??{}),...note};
      await db.prepare('UPDATE albums SET coach=?,spotify_id=COALESCE(NULLIF(spotify_id,\'\'),?) WHERE id=?').bind(JSON.stringify(merged),spotify,same.id).run();
      return json({id:same.id,status:same.status,created:false});
    }
    const newId=id();
    await db.prepare('INSERT INTO albums(id,artist,title,year,status,mbid,coach,cover_v,spotify_id) VALUES(?,?,?,?,?,?,?,0,?)').bind(newId,artist,title,year,'listen',mbid,JSON.stringify(note),spotify).run();
    return json({id:newId,status:'listen',created:true},201);
  }
  const pitchMatch=url.pathname.match(/^\/api\/coach\/pitches\/([^/]+)$/);
  if(pitchMatch&&request.method==='PATCH'){
    const row=await db.prepare('SELECT id,status,coach FROM albums WHERE id=?').bind(pitchMatch[1]).first<{id:string;status:string;coach:string|null}>();
    if(!row) return json({error:'Album not found.'},404);
    const b=await readJson(request) as Record<string,unknown>;
    const note=cleanCoach(row.coach);
    if(!note) return json({error:'This album was not pitched by the coach.'},400);
    const fields:string[]=[]; const values:unknown[]=[];
    if('rating' in b){
      const r=b.rating;
      if(r!==null&&!(typeof r==='number'&&r>=0&&r<=10&&Math.round(r*2)===r*2)) return json({error:'Rating must be 0 to 10, in halves.'},400);
      fields.push('rating=?'); values.push(r);
      // A verdict on something still on the to-hear list means it has been heard.
      if(r!==null&&row.status==='listen'){ fields.push('status=?'); values.push('heard'); }
    }
    const next={...note};
    if(typeof b.verdict==='string') next.verdict=b.verdict;
    if(typeof b.returned==='number') next.returned=b.returned;
    const clean=cleanCoach(next);
    fields.push('coach=?'); values.push(JSON.stringify(clean));
    values.push(row.id);
    await db.prepare(`UPDATE albums SET ${fields.join(',')} WHERE id=?`).bind(...values).run();
    return json({id:row.id,coach:clean});
  }
  return null;
}

async function seedIfEmpty(db:D1Database){
  // Seed once, ever. Deleting every band must not bring the demo bands back.
  if(await db.prepare("SELECT value FROM app_meta WHERE key='seeded'").first()) return;
  const row=await db.prepare('SELECT COUNT(*) AS n FROM artists').first<{n:number}>();
  if((row?.n??0)>0){ await db.prepare("INSERT OR IGNORE INTO app_meta(key,value) VALUES('seeded','1')").run(); return; }
  const batch=[] as D1PreparedStatement[];
  for(const a of seedArtists) batch.push(db.prepare('INSERT OR IGNORE INTO artists (id,name,genre,status,priority) VALUES (?,?,?,?,?)').bind(a.id,a.name,a.genre,a.status,a.priority));
  for(const e of seedEvents) batch.push(db.prepare('INSERT OR IGNORE INTO events (id,artist_id,event_name,event_date,city,state,country,ticket_status) VALUES (?,?,?,?,?,?,?,?)').bind(e.id,e.artist_id,e.event_name??null,e.event_date??null,e.city??null,e.state??null,e.country??'Brazil',e.ticket_status));
  batch.push(db.prepare("INSERT OR IGNORE INTO app_meta(key,value) VALUES('seeded','1')"));
  await db.batch(batch);
}

/* ---------- validation helpers ---------- */

const strOrNull=(v:unknown):string|null=>{
  if(v===null||v===undefined) return null;
  const s=String(v).trim();
  return s===''?null:s;
};
const numOrNull=(v:unknown):number|null=>{
  if(v===null||v===undefined||v==='') return null;
  const n=Number(v);
  return Number.isFinite(n)?n:null;
};
const isDate=(v:string)=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;const d=new Date(v+'T00:00:00.000Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;};
const isUrl=(v:string)=>{try{const u=new URL(v);return u.protocol==='http:'||u.protocol==='https:';}catch{return false;}};
const lineupOrNull=(v:unknown):string|null=>{
  if(!Array.isArray(v)) return null;
  const names=v.map(x=>String(x).trim()).filter(Boolean);
  return names.length?JSON.stringify(names):null;
};
const parseLineup=(v:unknown):string[]|null=>{
  if(typeof v!=='string') return null;
  try{ const arr=JSON.parse(v); return Array.isArray(arr)?arr.map(String):null; }catch{ return null; }
};
const withParsedLineup=<T extends Record<string,unknown>>(e:T):T=>({...e,lineup:parseLineup(e.lineup)??null,setlist:parseSetlistColumn(e.setlist),...('palette' in e?{palette:parsePalette(e.palette)}:{}),...('loudness' in e?{loudness:cleanLoudness(e.loudness)}:{}),...('profile' in e?{profile:cleanProfile(e.profile)}:{})});

async function getArtist(db:D1Database,artistId:string){
  const r=await db.prepare('SELECT id,name,genre,status,priority,notes,status_source,mbid,profile FROM artists WHERE id=?').bind(artistId).first<{id:string;name:string;genre:string;status:ArtistStatus;priority:number;notes:string|null;status_source:'manual'|'derived';mbid:string|null;profile:unknown}>();
  return r?{...r,profile:cleanProfile(r.profile)}:r;
}

/**
 * Band statuses follow the shows they play, as main act or on the bill.
 * Take a snapshot before changing shows, then call syncStatuses() afterwards:
 * only bands whose shows changed are updated (rules live in src/status.ts).
 */
async function snapshot(db:D1Database):Promise<Snapshot>{
  const [a,e]=await Promise.all([
    db.prepare('SELECT id,name,status,status_source FROM artists').all<{id:string;name:string;status:ArtistStatus;status_source:'manual'|'derived'}>(),
    db.prepare('SELECT id,artist_id,ticket_status,lineup FROM events').all<{id:string;artist_id:string;ticket_status:TicketStatus;lineup:string|null}>(),
  ]);
  return {artists:a.results??[],events:(e.results??[]).map(r=>({...r,lineup:parseLineup(r.lineup)}))};
}
async function syncStatuses(db:D1Database,before:Snapshot){
  const updates=planStatusSync(before,await snapshot(db));
  await runBatches(db,updates.map(u=>db.prepare('UPDATE artists SET status=?,status_source=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(u.status,u.status_source,u.id)));
}
type Row=Record<string,unknown>;
const rowToEvent=(r:Row):ConcertEvent=>({...r,lineup:parseLineup(r.lineup),setlist:parseSetlistColumn(r.setlist),palette:parsePalette(r.palette),loudness:cleanLoudness(r.loudness)}) as unknown as ConcertEvent;
const isShowType=(v:unknown):v is ShowType=>v==='support'||v==='cobill'||v==='festival';
const genreMap=(v:unknown):Record<string,string>=>{
  const out:Record<string,string>={};
  if(v&&typeof v==='object'&&!Array.isArray(v)) for(const [k,g] of Object.entries(v as Row)) out[k]=String(g??'');
  return out;
};
/** Bump when the way pictures are picked changes: older answers are then looked up again. */
const ART_VERSION=4;
const FACT_KINDS=['wx','cr','ar','tb'];
const isFactKey=(k:string)=>k.length<=300&&FACT_KINDS.includes(k.split(':')[0])&&k.indexOf(':')>1&&!/[\u0000-\u001f]/.test(k);
const artVersionOk=(raw:string)=>{ try{ return (JSON.parse(raw) as {v?:number}).v===ART_VERSION; }catch{ return false; } };
const parseArtColumn=(raw:string):AlbumArtLinks=>{ try{ return cleanArt(JSON.parse(raw)); }catch{ return {}; } };
const EVENT_COLS=['artist_id','event_name','tour','event_date','venue','city','state','country','ticket_status','ticket_price','currency','ticket_url','travel_notes','rating','review','setlist_url','setlist','night_id','role','palette','loudness'];

async function loadArchive(db:D1Database){
  const [a,e,m,f]=await Promise.all([
    db.prepare('SELECT id,name,genre,status,priority,notes,status_source FROM artists').all<Row>(),
    db.prepare('SELECT * FROM events ORDER BY id').all<Row>(),
    db.prepare('SELECT DISTINCT event_id FROM memories').all<Row>(),
    db.prepare('SELECT DISTINCT event_id FROM attachments').all<Row>(),
  ]);
  return {
    artists:(a.results??[]) as unknown as Artist[],
    events:(e.results??[]).map(rowToEvent),
    keep:new Set([...(m.results??[]),...(f.results??[])].map(r=>String(r.event_id))),
  };
}

/** Run a night plan as one D1 batch (atomic for up to 50 statements). */
async function applyPlanD1(db:D1Database,media:R2Bucket,plan:NightPlan,idempotent=false){
  const insert=idempotent?'INSERT OR IGNORE':'INSERT';
  const fileKeys=plan.remove.length?await attachmentKeysForEvents(db,plan.remove):[];
  const st:D1PreparedStatement[]=[];
  for(const a of plan.newArtists) st.push(db.prepare(`${insert} INTO artists(id,name,genre,status,priority,status_source) VALUES(?,?,?,?,3,'derived')`).bind(a.id,a.name,a.genre,a.status??'want'));
  for(const e of plan.insert){
    st.push(db.prepare(`${insert} INTO events(id,artist_id,night_id,role,event_name,tour,event_date,venue,city,state,country,ticket_status,ticket_price,currency,ticket_url,travel_notes,rating,review,setlist_url,lineup) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL)`)
      .bind(e.id,e.artist_id,e.night_id??null,e.role??null,e.event_name??null,e.tour??null,e.event_date??null,e.venue??null,e.city??null,e.state??null,e.country??'Brazil',e.ticket_status,e.ticket_price??null,e.currency??null,e.ticket_url??null,e.travel_notes??null,e.rating??null,e.review??null,e.setlist_url??null));
  }
  for(const u of plan.update){
    const cols=Object.keys(u.patch).filter(k=>EVENT_COLS.includes(k));
    const nullLineup=Object.prototype.hasOwnProperty.call(u.patch,'lineup');
    if(!cols.length&&!nullLineup) continue;
    const sets=[...cols.map(c=>`${c}=?`),...(nullLineup?['lineup=NULL']:[]),'updated_at=CURRENT_TIMESTAMP'];
    st.push(db.prepare(`UPDATE events SET ${sets.join(',')} WHERE id=?`).bind(...cols.map(c=>(u.patch as Row)[c]??null),u.id));
  }
  for(const rid of plan.remove) st.push(db.prepare('DELETE FROM events WHERE id=?').bind(rid));
  for(const part of chunk(st,50)) await db.batch(part);
  if(fileKeys.length) await deleteStoredFiles(media,fileKeys);
}

/**
 * Records saved before nights existed get a night_id, a role and a record per band on the bill.
 * Safe to interrupt and to run twice: ids are derived from the records being migrated and every
 * insert ignores duplicates, and a short lock keeps two requests from migrating at once.
 */
async function ensureNights(db:D1Database,media:R2Bucket){
  const row=await db.prepare('SELECT COUNT(*) AS n FROM events WHERE night_id IS NULL').first<{n:number}>();
  if(!row?.n) return;
  const now=Date.now();
  await db.prepare("DELETE FROM app_meta WHERE key='nights_lock' AND CAST(value AS INTEGER)<?").bind(now-60_000).run();
  const lock=await db.prepare("INSERT OR IGNORE INTO app_meta(key,value) VALUES('nights_lock',?)").bind(String(now)).run();
  if(!lock.meta.changes) return; // another request is migrating
  try{
    const {artists,events}=await loadArchive(db);
    const seed=events.filter(e=>!e.night_id).map(e=>e.id).sort().join(',');
    let h=5381; for(const ch of seed) h=((h*33)^ch.charCodeAt(0))>>>0;
    let n=0; const stableId=()=>`mig-${h.toString(36)}-${n++}`;
    const plan=planNightMigration(events,artists,stableId);
    if(!isEmptyPlan(plan)) await applyPlanD1(db,media,plan,true);
  }finally{
    await db.prepare("DELETE FROM app_meta WHERE key='nights_lock'").run();
  }
}

/** The stored files behind these shows. Read them before the rows go: the rows are what points at the files. */
async function attachmentKeysForEvents(db:D1Database,eventIds:string[]):Promise<string[]>{
  const keys:string[]=[];
  for(const part of chunk(eventIds,90)){
    const rows=await db.prepare(`SELECT key,thumb_key FROM attachments WHERE event_id IN (${part.map(()=>'?').join(',')})`).bind(...part).all<{key:string;thumb_key:string|null}>();
    for(const row of rows.results??[]){ keys.push(row.key); if(row.thumb_key) keys.push(row.thumb_key); }
  }
  return keys;
}
/**
 * Remove stored files once the database no longer refers to them. If this fails the cost is a stray
 * file in storage, never a record that points at a file that is gone.
 */
async function deleteStoredFiles(media:R2Bucket,keys:string[]){
  try{ for(const part of chunk(keys,1000)) await media.delete(part); }
  catch(err){ console.warn('[media] could not remove files:',err instanceof Error?err.message:err); }
}

/** Until migration 0010 is applied the library is simply empty, so the rest of the app keeps working. */
async function listAlbums(db:D1Database,withCovers=false):Promise<Album[]>{
  try{
    // The archive leaves the cover pictures out (they are the heaviest part and rarely change): each one is
    // served from /api/albums/:id/cover and cached by the browser. Exports keep them, so a backup is complete.
    const cols=withCovers?'*':`id,${ALBUM_COLUMNS.filter(c=>c!=='cover_data').join(',')},created_at,cover_v,(cover_data IS NOT NULL AND cover_data<>'') AS has_cover,coach`;
    const r=await db.prepare(`SELECT ${cols} FROM albums ORDER BY artist COLLATE NOCASE,year,title COLLATE NOCASE`).all<Album&{has_cover?:number;coach?:unknown}>();
    return (r.results??[]).map(a=>({...a,...(withCovers?{}:{has_cover:!!a.has_cover}),coach:cleanCoach(a.coach)}));
  }catch(err){
    // Only the missing table is expected; any other failure should be seen, not hidden behind an empty library.
    if(err instanceof Error&&/no such table/i.test(err.message)){console.warn('[albums] not available yet:',err.message);return [];}
    throw err;
  }
}
const ALBUM_COLUMNS=['artist','title','year','status','mbid','barcode','cover_data','rating','label','edition','price','currency','bought_on','link','notes'] as const;
const ALBUM_INSERT=`INSERT INTO albums(id,${ALBUM_COLUMNS.join(',')},cover_v) VALUES(?,${ALBUM_COLUMNS.map(()=>'?').join(',')},?)`;
const albumValues=(f:Record<string,unknown>)=>[...ALBUM_COLUMNS.map(c=>f[c]),f.cover_data?Date.now():0];
const dupAlbum=async(db:D1Database,artist:string,title:string,status:AlbumStatus,ignoreId?:string)=>{
  const rows=await db.prepare('SELECT id,artist,title,status FROM albums').all<{id:string;artist:string;title:string;status:AlbumStatus}>();
  return (rows.results??[]).find(r=>r.id!==ignoreId&&normName(r.artist)===normName(artist)&&normName(r.title)===normName(title)&&listsClash(r.status,status));
};

/* ---------- share links (public: the only part of the app that skips the login) ---------- */

const SHARE_HEADERS={'cache-control':'no-store','x-robots-tag':'noindex, nofollow','referrer-policy':'no-referrer','x-content-type-options':'nosniff'};
// Same-origin only: the page's script fetches its own files and draws a PDF (a module worker, pictures, fonts built from the file).
const SHARE_PAGE_CSP="default-src 'none'; img-src 'self' data: blob:; style-src 'unsafe-inline'; script-src 'self'; connect-src 'self'; worker-src 'self'; font-src data: blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
async function shareViewerFile(env:Env,request:Request,name:string):Promise<Response>{
  const res=await env.ASSETS.fetch(new Request(new URL(`/s-viewer/${name}`,request.url)));
  const type=res.headers.get('content-type')??'';
  // A missing file would come back as the app's home page.
  if(!res.ok||type.includes('html')) return new Response('Not found',{status:404});
  return new Response(request.method==='HEAD'?null:res.body,{headers:{'content-type':'text/javascript; charset=utf-8','cache-control':'public, max-age=86400','x-content-type-options':'nosniff'}});
}
function shareScript(name:string):Response|null{
  const body=name==='sw.js'?SHARE_SW_JS:name==='offline.js'?SHARE_PAGE_JS:null;
  if(body===null) return null;
  return new Response(body,{headers:{'content-type':'text/javascript; charset=utf-8','cache-control':'no-cache','x-content-type-options':'nosniff','service-worker-allowed':'/s/'}});
}
async function nightEventIds(db:D1Database,eventId:string):Promise<string[]>{
  const own=await db.prepare('SELECT night_id FROM events WHERE id=?').bind(eventId).first<{night_id:string|null}>();
  if(!own?.night_id) return [eventId];
  const r=await db.prepare('SELECT id FROM events WHERE night_id=?').bind(own.night_id).all<{id:string}>();
  const ids=(r.results??[]).map(x=>x.id);
  return ids.includes(eventId)?ids:[eventId,...ids];
}
type ShareRow={token:string;event_id:string;expires_at:string;file_ids:string;show_link:number};
const shareFileIds=(raw:string):string[]=>{try{const v=JSON.parse(raw);return Array.isArray(v)?v.map(String).slice(0,20):[];}catch{return [];}};
const toShareInfo=(r:ShareRow):ShareInfo=>({token:r.token,expires_at:r.expires_at,file_ids:shareFileIds(r.file_ids),show_link:!!r.show_link});

async function handleShare(request:Request,env:Env,token:string,fileId?:string,posterId?:string,thumb=false):Promise<Response>{
  const lang=shareLang(request.headers.get('accept-language'));
  const unavailable=()=>new Response(renderUnavailablePage(lang),{status:404,headers:{...SHARE_HEADERS,'content-type':'text/html; charset=utf-8','content-security-policy':SHARE_PAGE_CSP}});
  if(request.method!=='GET'&&request.method!=='HEAD') return new Response('Method not allowed',{status:405,headers:{...SHARE_HEADERS,allow:'GET, HEAD'}});
  if(!isShareToken(token)) return unavailable();
  let share:ShareRow|null=null;
  try{ share=await env.DB.prepare('SELECT token,event_id,expires_at,file_ids,show_link FROM shares WHERE token=?').bind(token).first<ShareRow>(); }
  catch(err){ console.warn('[share] unavailable:',err instanceof Error?err.message:err); return unavailable(); }
  if(!share) return unavailable();
  if(isShareExpired(share.expires_at)){ await env.DB.prepare('DELETE FROM shares WHERE token=?').bind(token).run().catch(()=>undefined); return unavailable(); }
  const allowedIds=shareFileIds(share.file_ids);
  const fileRows=async()=>{
    if(!allowedIds.length) return [] as {id:string;key:string;filename:string;content_type:string;size:number}[];
    const r=await env.DB.prepare(`SELECT id,key,filename,content_type,size FROM attachments WHERE event_id=? AND COALESCE(kind,'file')<>'poster' AND id IN (${allowedIds.map(()=>'?').join(',')}) ORDER BY created_at`).bind(share.event_id,...allowedIds).all<{id:string;key:string;filename:string;content_type:string;size:number}>();
    return r.results??[];
  };
  type PosterRow={id:string;key:string;thumb_key:string|null;filename:string;content_type:string;width:number|null;height:number|null};
  const posterRows=async()=>{
    if(!allowedIds.length) return [] as PosterRow[];
    const night=await nightEventIds(env.DB,share.event_id);
    const r=await env.DB.prepare(`SELECT id,key,thumb_key,filename,content_type,width,height FROM attachments WHERE kind='poster' AND event_id IN (${night.map(()=>'?').join(',')}) AND id IN (${allowedIds.map(()=>'?').join(',')}) ORDER BY created_at DESC`).bind(...night,...allowedIds).all<PosterRow>();
    return r.results??[];
  };
  if(posterId!==undefined){
    if(!allowedIds.includes(posterId)) return unavailable();
    const row=(await posterRows()).find(p=>p.id===posterId);
    const objectKey=row?(thumb?row.thumb_key:row.key):null;
    if(!row||!objectKey) return unavailable();
    const obj=await env.MEDIA.get(objectKey);
    if(!obj) return unavailable();
    return new Response(request.method==='HEAD'?null:obj.body,{headers:{...SHARE_HEADERS,'x-share-expires':share.expires_at,'content-type':thumb?(obj.httpMetadata?.contentType??'image/webp'):row.content_type,'content-disposition':contentDisposition(row.filename),'content-security-policy':"default-src 'none'; sandbox"}});
  }
  if(fileId!==undefined){
    if(!allowedIds.includes(fileId)) return unavailable();
    const row=(await fileRows()).find(f=>f.id===fileId);
    if(!row) return unavailable();
    const obj=await env.MEDIA.get(row.key);
    if(!obj) return unavailable();
    const headers:Record<string,string>={...SHARE_HEADERS,'x-share-expires':share.expires_at,'content-type':row.content_type,'content-disposition':contentDisposition(row.filename)};
    if(row.content_type!=='application/pdf') headers['content-security-policy']="default-src 'none'; sandbox";
    return new Response(request.method==='HEAD'?null:obj.body,{headers});
  }
  const ev=await env.DB.prepare('SELECT e.night_id,e.event_name,e.event_date,e.venue,e.city,e.state,e.country,e.ticket_url,a.name AS artist FROM events e JOIN artists a ON a.id=e.artist_id WHERE e.id=?').bind(share.event_id).first<{night_id:string|null;event_name:string|null;event_date:string|null;venue:string|null;city:string|null;state:string|null;country:string|null;ticket_url:string|null;artist:string}>();
  if(!ev) return unavailable();
  let bill:string[]=[];
  if(ev.night_id){
    const mates=await env.DB.prepare('SELECT a.name AS name,e.role AS role FROM events e JOIN artists a ON a.id=e.artist_id WHERE e.night_id=? AND e.id<>?').bind(ev.night_id,share.event_id).all<{name:string;role:string|null}>();
    bill=(mates.results??[]).sort((x,y)=>(ROLE_ORDER[x.role as keyof typeof ROLE_ORDER]??9)-(ROLE_ORDER[y.role as keyof typeof ROLE_ORDER]??9)||x.name.localeCompare(y.name)).map(m=>m.name);
  }
  const html=renderSharePage({
    token,artist:ev.artist,eventName:ev.event_name,date:ev.event_date,venue:ev.venue,
    place:[ev.city,ev.state,ev.country].filter(Boolean).join(', ')||null,bill,
    ticketUrl:share.show_link?ev.ticket_url:null,
    files:(await fileRows()).map(f=>({id:f.id,filename:f.filename,contentType:f.content_type,size:f.size})),
    posters:(await posterRows()).filter(p=>p.thumb_key).map(p=>({id:p.id,width:p.width,height:p.height})),
    expiresAt:share.expires_at,
  },lang);
  return new Response(request.method==='HEAD'?null:html,{headers:{...SHARE_HEADERS,'x-share-expires':share.expires_at,'content-type':'text/html; charset=utf-8','content-security-policy':SHARE_PAGE_CSP}});
}

/** Writes that can change the To hear list: after one succeeds, the Spotify playlist is brought in line. */
const TOUCHES_TO_HEAR=/^\/api\/(albums|coach\/pitches|ext\/album|import|bulk)/;

export default {
 async fetch(request:Request,env:Env,ctx?:ExecutionContext):Promise<Response>{
  const res=await handle(request,env,ctx);
  const path=new URL(request.url).pathname;
  if(ctx&&request.method!=='GET'&&request.method!=='OPTIONS'&&res.status<400&&TOUCHES_TO_HEAR.test(path)){
   ctx.waitUntil(syncToHear(env).catch(e=>console.warn('[SPOTIFY]',e instanceof Error?e.message:String(e))));
  }
  return res;
 },
 /** Every 5 minutes: finishes matching a long list and catches changes the hook above missed. */
 async scheduled(_event:ScheduledController,env:Env,ctx:ExecutionContext):Promise<void>{
  ctx.waitUntil(syncToHear(env).then(()=>undefined,e=>console.warn('[SPOTIFY]',e instanceof Error?e.message:String(e))));
 },
};

async function handle(request:Request,env:Env,ctx?:ExecutionContext):Promise<Response>{
  {
  const url=new URL(request.url);
  const shareAsset=url.pathname.match(/^\/s\/(sw|offline)\.js$/);
  if(shareAsset&&request.method==='GET') return shareScript(`${shareAsset[1]}.js`) as Response;
  const viewerFile=url.pathname.match(/^\/s\/v\/(pdf\.min\.mjs|pdf\.worker\.min\.mjs)$/);
  if(viewerFile&&(request.method==='GET'||request.method==='HEAD')) return shareViewerFile(env,request,viewerFile[1]);
  const sharePath=url.pathname.match(/^\/s\/([^/]+)(?:\/file\/([^/]+)|\/poster\/([^/]+?)(\/thumb)?)?\/?$/);
  if(sharePath) return handleShare(request,env,sharePath[1],sharePath[2],sharePath[3],!!sharePath[4]);
  if(!url.pathname.startsWith('/api/')) return new Response('Not found',{status:404});
  // Access lets OPTIONS through to here (Bypass options requests), so this answers them and says nothing else.
  if(request.method==='OPTIONS'&&url.pathname.startsWith('/api/ext/')) return new Response(null,{status:204,headers:extCors(request)});
  if(request.method==='OPTIONS') return new Response(null,{status:204,headers:{'access-control-allow-origin':url.origin,'access-control-allow-methods':'GET,POST,PATCH,DELETE,OPTIONS','access-control-allow-headers':'content-type'}});
  const who=await authenticate(request,env);
  if(url.pathname.startsWith('/api/ext/')){
   const cors=extCors(request);
   const send=(r:Response)=>{ const h=new Headers(r.headers); for(const [k,v] of Object.entries(cors)) h.set(k,v); return new Response(r.body,{status:r.status,headers:h}); };
   if(who!=='ext'&&who!=='user') return send(json({error:who==='coach'?'This key only opens /api/coach/.':'Unauthorized. Check the LIVEWIRE key in the extension.'},who?403:401));
   try{ return send(await rymExtRoute(request,env.DB,env.MEDIA,url,json)??await extRoute(request,env.DB,url,json,id)??json({error:'Not found'},404)); }
   catch(e){ console.error('[EXT]',e instanceof Error?e.message:String(e)); return send(json({error:'LIVEWIRE could not do that right now.'},500)); }
  }
  if(who==='ext') return json({error:'This key only opens /api/ext/.'},403);
  if(!who) return json({error:'Unauthorized. Sign in through the private application gateway.'},401);
  // The coach's key opens the coach's routes and nothing else.
  if(who==='coach'&&!url.pathname.startsWith('/api/coach/')) return json({error:'This key only opens /api/coach/.'},403);
  if(url.pathname.startsWith('/api/spotify/')){
   try{
    if(url.pathname==='/api/spotify/status'&&request.method==='GET') return json(await spotifyStatus(env));
    if(url.pathname==='/api/spotify/connect'&&request.method==='GET') return Response.redirect(await loginUrl(env,url.origin),302);
    if(url.pathname==='/api/spotify/callback'&&request.method==='GET'){
     const back=(q:Record<string,string>)=>Response.redirect(`${url.origin}/?${new URLSearchParams(q)}`,302);
     const code=url.searchParams.get('code'),state=url.searchParams.get('state');
     if(url.searchParams.get('error')) return back({spotify:'cancelled'});
     if(!code||!state) return back({spotify:'error'});
     try{ await finishLogin(env,url.origin,code,state); }
     catch(e){ return back({spotify:'error',why:e instanceof Error?e.message.slice(0,200):''}); }
     ctx?.waitUntil(syncToHear(env,true).catch(e=>console.warn('[SPOTIFY]',e instanceof Error?e.message:String(e))));
     return back({spotify:'connected'});
    }
    if(url.pathname==='/api/spotify/sync'&&request.method==='POST'){
     const result=await syncToHear(env,true);
     return json({result,status:await spotifyStatus(env)});
    }
    if(url.pathname==='/api/spotify/disconnect'&&request.method==='POST'){ await disconnect(env); return json(await spotifyStatus(env)); }
    return json({error:'Not found.'},404);
   }catch(e){
    if(e instanceof SpotifyError) return json({error:e.message,status:await spotifyStatus(env).catch(()=>null)},e.status>=500?502:e.status);
    console.error(e);
    return json({error:'Something went wrong on the server. Try again.'},500);
   }
  }
  try {
   await seedIfEmpty(env.DB);
   await ensureNights(env.DB,env.MEDIA);

   /* ---------- bootstrap ---------- */
   if(url.pathname==='/api/bootstrap'&&request.method==='GET'){
    const [artists,events,memories,attachments,albums]=await Promise.all([
     env.DB.prepare('SELECT id,name,genre,status,priority,notes,status_source,mbid,profile FROM artists ORDER BY name COLLATE NOCASE').all(),
     env.DB.prepare('SELECT e.*,a.name AS artist_name FROM events e JOIN artists a ON a.id=e.artist_id ORDER BY CASE WHEN e.event_date IS NULL THEN 1 ELSE 0 END,e.event_date').all(),
     env.DB.prepare('SELECT id,event_id,note,created_at FROM memories ORDER BY created_at DESC').all(),
     env.DB.prepare('SELECT id,event_id,key,filename,content_type,size,kind,width,height,created_at FROM attachments ORDER BY created_at DESC').all(),
     listAlbums(env.DB),
    ]);
    return json({artists:artists.results.map(withParsedLineup),events:events.results.map(withParsedLineup),memories:memories.results,attachments:attachments.results,albums});
   }

   /* ---------- the album coach (a Claude skill): its memory and inbox ---------- */
   if(url.pathname.startsWith('/api/coach/')){
    const r=await coachRoute(request,env,url);
    if(r) return r;
   }

   /* ---------- artists ---------- */
   if(url.pathname==='/api/artists'&&request.method==='POST'){
    const b=await readJson(request) as Record<string,unknown>; const name=String(b.name??'').trim(); if(!name) return json({error:'Artist name is required.'},400);
    const dup=await env.DB.prepare('SELECT id FROM artists WHERE name=? COLLATE NOCASE').bind(name).first();
    if(dup) return json({error:`An artist named “${name}” already exists.`},409);
    const profile=b.profile==null?null:cleanProfile(b.profile);
    const artist={id:id(),name,genre:String(b.genre??'Unclassified').trim()||'Unclassified',status:isArtistStatus(b.status)?b.status:'want',priority:clampPriority(b.priority),notes:strOrNull(b.notes),mbid:isMbid(b.mbid)?b.mbid as string:null,profile};
    await env.DB.prepare('INSERT INTO artists(id,name,genre,status,priority,notes,status_source,mbid,profile) VALUES(?,?,?,?,?,?,?,?,?)').bind(artist.id,artist.name,artist.genre,artist.status,artist.priority,artist.notes,artist.status==='want'?'derived':'manual',artist.mbid,profile?JSON.stringify(profile):null).run();
    return json(artist,201);
   }
   const artistMatch=url.pathname.match(/^\/api\/artists\/([^/]+)$/);
   if(artistMatch&&request.method==='PATCH'){
    const existing=await getArtist(env.DB,artistMatch[1]);
    if(!existing) return json({error:'Artist not found.'},404);
    const b=await readJson(request) as Record<string,unknown>; const fields:string[]=[]; const values:unknown[]=[];
    if('name' in b){
      const name=String(b.name??'').trim();
      if(!name) return json({error:'Artist name cannot be empty.'},400);
      const dup=await env.DB.prepare('SELECT id FROM artists WHERE name=? COLLATE NOCASE AND id<>?').bind(name,existing.id).first();
      if(dup) return json({error:`An artist named “${name}” already exists.`},409);
      fields.push('name=?'); values.push(name);
    }
    if('genre' in b){fields.push('genre=?');values.push(String(b.genre??'').trim()||'Unclassified');}
    if('status' in b){if(!isArtistStatus(b.status))return json({error:'Invalid status.'},400);fields.push('status=?');values.push(b.status);fields.push('status_source=?');values.push('manual');}
    if('priority' in b){fields.push('priority=?');values.push(clampPriority(b.priority));}
    if('notes' in b){fields.push('notes=?');values.push(strOrNull(b.notes));}
    if('mbid' in b){if(b.mbid!==null&&!isMbid(b.mbid))return json({error:'Invalid MusicBrainz id.'},400);fields.push('mbid=?');values.push(b.mbid??null);}
    if('profile' in b){
      const p=b.profile==null?null:cleanProfile(b.profile);
      if(b.profile!=null&&!p) return json({error:'Band details are not valid.'},400);
      const text=p?JSON.stringify(p):null;
      if(text&&text.length>40_000) return json({error:'Band details are too large.'},413);
      fields.push('profile=?');values.push(text);
    }
    if(!fields.length)return json({error:'No editable fields supplied.'},400);
    fields.push('updated_at=CURRENT_TIMESTAMP'); values.push(existing.id); await env.DB.prepare(`UPDATE artists SET ${fields.join(',')} WHERE id=?`).bind(...values).run();
    const renamed=await getArtist(env.DB,existing.id);
    if(renamed&&renamed.name!==existing.name){
      // Lineups name bands as text, so keep them in step with the new name.
      const st:D1PreparedStatement[]=[];
      const rows=await env.DB.prepare('SELECT id,lineup FROM events WHERE lineup IS NOT NULL').all<{id:string;lineup:string}>();
      for(const r of rows.results??[]){
        const next=renameInLineup(parseLineup(r.lineup),existing.name,renamed.name);
        if(next) st.push(env.DB.prepare('UPDATE events SET lineup=? WHERE id=?').bind(JSON.stringify(next),r.id));
      }
      // Albums name their band as text too, so they follow a rename.
      try{
        const albums=await env.DB.prepare('SELECT id,artist FROM albums').all<{id:string;artist:string}>();
        for(const r of albums.results??[]) if(normName(r.artist)===normName(existing.name)) st.push(env.DB.prepare('UPDATE albums SET artist=? WHERE id=?').bind(renamed.name,r.id));
      }catch(err){console.warn('[albums] rename skipped:',err instanceof Error?err.message:err);}
      await runBatches(env.DB,st);
    }
    return json(renamed);
   }
   if(artistMatch&&request.method==='DELETE'){
    const existing=await getArtist(env.DB,artistMatch[1]);
    if(!existing) return json({error:'Artist not found.'},404);
    const eventRows=await env.DB.prepare('SELECT id FROM events WHERE artist_id=?').bind(existing.id).all<{id:string}>();
    const fileKeys=await attachmentKeysForEvents(env.DB,(eventRows.results??[]).map(row=>row.id));
    const count=eventRows.results?.length??0;
    const before=await snapshot(env.DB);
    await env.DB.prepare('DELETE FROM artists WHERE id=?').bind(existing.id).run();
    await deleteStoredFiles(env.MEDIA,fileKeys);
    await syncStatuses(env.DB,before);
    return json({ok:true,deleted_events:count});
   }

   /* ---------- events ---------- */
   if(url.pathname==='/api/events'&&request.method==='POST'){
    const b=await readJson(request) as Record<string,unknown>;
    if(!b.artist_id) return json({error:'Choose an artist.'},400);
    const artist=await getArtist(env.DB,String(b.artist_id));
    if(!artist) return json({error:'Artist not found.'},404);
    const ticket_status:TicketStatus=isTicketStatus(b.ticket_status)?b.ticket_status:'none';
    const event_date=strOrNull(b.event_date);
    if(event_date&&!isDate(event_date)) return json({error:'Date must be in YYYY-MM-DD format.'},400);
    const rating=clampRating(b.rating);
    const ticket_price=numOrNull(b.ticket_price);
    if(b.ticket_price!==undefined&&b.ticket_price!==null&&b.ticket_price!==''&&ticket_price===null) return json({error:'Ticket price must be a valid number.'},400);
    if(ticket_price!==null&&ticket_price<0) return json({error:'Ticket price cannot be negative.'},400);
    const ticket_url=strOrNull(b.ticket_url);
    if(ticket_url&&!isUrl(ticket_url)) return json({error:'Ticket URL must start with http:// or https://.'},400);
    const setlist_url=strOrNull(b.setlist_url);
    if(setlist_url&&!isUrl(setlist_url)) return json({error:'Setlist URL must start with http:// or https://.'},400);
    const arch=await loadArchive(env.DB);
    const before=await snapshot(env.DB);
    const fields:Partial<ConcertEvent>={artist_id:artist.id,event_name:strOrNull(b.event_name),tour:strOrNull(b.tour)?.slice(0,120)??null,event_date,venue:strOrNull(b.venue),city:strOrNull(b.city),state:strOrNull(b.state),country:strOrNull(b.country)??'Brazil',ticket_status,ticket_price,currency:strOrNull(b.currency)??(ticket_price!==null?'BRL':null),ticket_url,travel_notes:strOrNull(b.travel_notes),rating,review:strOrNull(b.review),setlist_url};
    const {plan,eventId}=planNightSave({artists:arch.artists,events:arch.events,keep:arch.keep,targetId:null,joinNightId:strOrNull(b.night_id),fields,bill:Array.isArray(b.lineup)?b.lineup.map(String):[],genres:genreMap(b.lineup_genres),type:isShowType(b.show_type)?b.show_type:'support',newId:id});
    await applyPlanD1(env.DB,env.MEDIA,plan);
    await syncStatuses(env.DB,before);
    const saved=await env.DB.prepare('SELECT * FROM events WHERE id=?').bind(eventId).first<Row>();
    return json(saved?rowToEvent(saved):saved,201);
   }
   const eventMatch=url.pathname.match(/^\/api\/events\/([^/]+)$/);
   if(eventMatch&&request.method==='PATCH'){
    const arch=await loadArchive(env.DB);
    const existing=arch.events.find(e=>e.id===eventMatch[1]);
    if(!existing) return json({error:'Concert not found.'},404);
    const before=await snapshot(env.DB);
    const b=await readJson(request) as Record<string,unknown>;
    const allowed=['event_name','tour','event_date','venue','city','state','country','ticket_status','ticket_price','currency','ticket_url','travel_notes','rating','review','setlist_url','setlist','palette','loudness'];
    const fields:Record<string,unknown>={};
    for(const k of allowed){
      if(!(k in b)) continue;
      let value=b[k];
      if(k==='ticket_status'){if(!isTicketStatus(value))return json({error:'Invalid ticket status.'},400);}
      else if(k==='event_date'){value=strOrNull(value);if(value&&!isDate(value as string))return json({error:'Date must be in YYYY-MM-DD format.'},400);}
      else if(k==='ticket_price'){const n=numOrNull(value);if(value!==null&&value!==''&&n===null)return json({error:'Ticket price must be a valid number.'},400);if(n!==null&&n<0)return json({error:'Ticket price cannot be negative.'},400);value=n;}
      else if(k==='rating'){value=clampRating(value);}
      else if(k==='tour'){value=strOrNull(value);if(typeof value==='string')value=value.slice(0,120);}
      else if(k==='ticket_url'||k==='setlist_url'){value=strOrNull(value);if(value&&!isUrl(value as string))return json({error:'URL must start with http:// or https://.'},400);}
      else if(k==='palette'){if(value===null||value===''){value=null;}else{const p=parsePalette(value);if(!p)return json({error:'Palette must be hex colours.'},400);value=JSON.stringify(p);}}
      else if(k==='loudness'){if(value===null||value===''){value=null;}else{const l=cleanLoudness(value);if(!l)return json({error:'Loudness reading is not valid.'},400);value=JSON.stringify(l);}}
      else if(k==='setlist'){const p=planSetlist(value);if(!p.ok)return json({error:p.error},400);value=p.value?JSON.stringify(p.value):null;}
      else value=strOrNull(value);
      fields[k]=value;
    }
    if('artist_id' in b){
      const newArtist=await getArtist(env.DB,String(b.artist_id));
      if(!newArtist) return json({error:'Artist not found.'},404);
      fields.artist_id=newArtist.id;
    }
    let plan:NightPlan;
    if('lineup' in b||'show_type' in b){
      const night=nightRows(arch.events,existing.night_id);
      const type=isShowType(b.show_type)?b.show_type:showTypeOf(night.length?night:[existing]);
      plan=planNightSave({artists:arch.artists,events:arch.events,keep:arch.keep,targetId:existing.id,fields:fields as Partial<ConcertEvent>,bill:Array.isArray(b.lineup)?b.lineup.map(String):[],genres:genreMap(b.lineup_genres),type,newId:id}).plan;
    }else{
      if(!Object.keys(fields).length) return json({error:'No editable fields supplied.'},400);
      plan={newArtists:[],insert:[],update:[{id:existing.id,patch:fields as Partial<ConcertEvent>}],remove:[]};
    }
    await applyPlanD1(env.DB,env.MEDIA,plan);
    await syncStatuses(env.DB,before);
    const saved=await env.DB.prepare('SELECT * FROM events WHERE id=?').bind(existing.id).first<Row>();
    return json(saved?rowToEvent(saved):saved);
   }
   if(eventMatch&&request.method==='DELETE'){
    const events=(await env.DB.prepare('SELECT * FROM events').all<Row>()).results.map(rowToEvent);
    if(!events.some(e=>e.id===eventMatch[1])) return json({error:'Concert not found.'},404);
    const ids=url.searchParams.get('night')==='1'?nightIdsOf(events,eventMatch[1]):[eventMatch[1]];
    const before=await snapshot(env.DB);
    await applyPlanD1(env.DB,env.MEDIA,{newArtists:[],insert:[],update:[],remove:ids});
    await syncStatuses(env.DB,before);
    return json({ok:true,deleted:ids.length});
   }

   /* ---------- memories ---------- */
   const memoryMatch=url.pathname.match(/^\/api\/events\/([^/]+)\/memories$/);
   if(memoryMatch&&request.method==='POST'){
    const ev=await env.DB.prepare('SELECT id FROM events WHERE id=?').bind(memoryMatch[1]).first();
    if(!ev) return json({error:'Concert not found.'},404);
    const b=await readJson(request) as Record<string,unknown>;
    const note=String(b.note??'').trim();
    if(!note) return json({error:'Memory note is required.'},400);
    const m={id:id(),event_id:memoryMatch[1],note};
    await env.DB.prepare('INSERT INTO memories(id,event_id,note) VALUES(?,?,?)').bind(m.id,m.event_id,m.note).run();
    return json(m,201);
   }
   const memoryItemMatch=url.pathname.match(/^\/api\/memories\/([^/]+)$/);
   if(memoryItemMatch&&request.method==='PATCH'){
    const b=await readJson(request) as Record<string,unknown>;
    const note=String(b.note??'').trim();
    if(!note) return json({error:'Memory note is required.'},400);
    const r=await env.DB.prepare('UPDATE memories SET note=? WHERE id=?').bind(note,memoryItemMatch[1]).run();
    if(!r.meta.changes) return json({error:'Memory not found.'},404);
    return json(await env.DB.prepare('SELECT * FROM memories WHERE id=?').bind(memoryItemMatch[1]).first());
   }
   if(memoryItemMatch&&request.method==='DELETE'){
    const r=await env.DB.prepare('DELETE FROM memories WHERE id=?').bind(memoryItemMatch[1]).run();
    if(!r.meta.changes) return json({error:'Memory not found.'},404);
    return json({ok:true});
   }

   /* ---------- attachments (R2) ---------- */
   const attachmentMatch=url.pathname.match(/^\/api\/events\/([^/]+)\/attachments$/);
   if(attachmentMatch&&request.method==='POST'){
    const ev=await env.DB.prepare('SELECT id FROM events WHERE id=?').bind(attachmentMatch[1]).first();
    if(!ev) return json({error:'Concert not found.'},404);
    const form=await request.formData();const file=form.get('file');if(!(file instanceof File))return json({error:'File required.'},400);
    const kind=form.get('kind')==='poster'?'poster':'file';
    const thumb=form.get('thumb');
    const dim=(v:unknown)=>{const n=Math.round(Number(v));return Number.isFinite(n)&&n>0&&n<100000?n:null;};
    if(kind==='poster'){
      if(file.size>40*1024*1024)return json({error:'Posters can be up to 40 MB.'},413);
      if(!['image/jpeg','image/png','image/webp'].includes(file.type))return json({error:'Posters must be JPG, PNG or WebP images.'},415);
      if(!(thumb instanceof File)||!['image/webp','image/jpeg'].includes(thumb.type)||thumb.size>3*1024*1024)return json({error:'A small preview image is required with every poster.'},400);
    }else{
      if(file.size>12*1024*1024)return json({error:'Maximum file size is 12 MB.'},413);
      if(!['image/jpeg','image/png','image/webp','application/pdf'].includes(file.type))return json({error:'Only JPG, PNG, WebP or PDF files are supported.'},415);
    }
    const base=crypto.randomUUID();
    const key=`${base}-${file.name.replace(/[^a-zA-Z0-9._-]/g,'_')}`;
    const thumbKey=kind==='poster'?`${base}-thumb.webp`:null;
    await env.MEDIA.put(key,file.stream(),{httpMetadata:{contentType:file.type}});
    if(thumbKey&&thumb instanceof File) await env.MEDIA.put(thumbKey,thumb.stream(),{httpMetadata:{contentType:thumb.type}});
    const a={id:id(),event_id:attachmentMatch[1],key,filename:file.name,content_type:file.type,size:file.size,kind,width:kind==='poster'?dim(form.get('width')):null,height:kind==='poster'?dim(form.get('height')):null};
    try{
      await env.DB.prepare('INSERT INTO attachments(id,event_id,key,filename,content_type,size,kind,width,height,thumb_key) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(a.id,a.event_id,a.key,a.filename,a.content_type,a.size,a.kind,a.width,a.height,thumbKey).run();
    }catch(err){
      await env.MEDIA.delete(key);
      if(thumbKey) await env.MEDIA.delete(thumbKey);
      throw err;
    }
    return json(a,201);
   }
   const attachmentItemMatch=url.pathname.match(/^\/api\/attachments\/([^/]+)$/);
   if(attachmentItemMatch&&request.method==='DELETE'){
    const row=await env.DB.prepare('SELECT key,thumb_key FROM attachments WHERE id=?').bind(attachmentItemMatch[1]).first<{key:string;thumb_key:string|null}>();
    if(!row) return json({error:'Attachment not found.'},404);
    await env.DB.prepare('DELETE FROM attachments WHERE id=?').bind(attachmentItemMatch[1]).run();
    await deleteStoredFiles(env.MEDIA,[row.key,...(row.thumb_key?[row.thumb_key]:[])]);
    return json({ok:true});
   }
   const attachmentDownloadMatch=url.pathname.match(/^\/api\/attachments\/([^/]+)\/(download|thumb)$/);
   if(attachmentDownloadMatch&&request.method==='GET'){
    const row=await env.DB.prepare('SELECT key,thumb_key,content_type,filename FROM attachments WHERE id=?').bind(attachmentDownloadMatch[1]).first<{key:string;thumb_key:string|null;content_type:string;filename:string}>();
    if(!row) return json({error:'Attachment not found.'},404);
    const wantThumb=attachmentDownloadMatch[2]==='thumb';
    const objectKey=wantThumb?row.thumb_key:row.key;
    if(!objectKey) return json({error:'No preview for this file.'},404);
    const obj=await env.MEDIA.get(objectKey);
    if(!obj) return json({error:'File missing from storage.'},404);
    return new Response(obj.body,{headers:{
      'content-type':wantThumb?(obj.httpMetadata?.contentType??'image/webp'):row.content_type,
      'content-disposition':contentDisposition(row.filename),
      'x-content-type-options':'nosniff',
      // Uploads never change once stored, so the browser and the service worker can keep them.
      'cache-control':'private, max-age=31536000, immutable',
    }});
   }

   /* ---------- music library ---------- */
   if(url.pathname==='/api/music'&&request.method==='GET'){
    const kind=url.searchParams.get('kind');
    const q:MusicQuery|null=kind==='artists'?{kind,q:url.searchParams.get('q')??''}:kind==='albums'?{kind,artistMbid:url.searchParams.get('artist')??''}:kind==='search'?{kind,q:url.searchParams.get('q')??'',artist:url.searchParams.get('artist')??undefined}:kind==='barcode'?{kind,code:url.searchParams.get('code')??''}:null;
    if(!q) return json({error:'Unknown music lookup.'},400);
    // MusicBrainz asks for a real User-Agent and about one request a second, so answers are cached for a day.
    const cache=(globalThis as unknown as {caches?:{default:Cache}}).caches?.default;
    const keyParams=new URLSearchParams([...url.searchParams.entries()].map(([k,v])=>[k,v.trim().toLowerCase()] as [string,string]).sort());
    const cacheKey=new Request(`https://livewire.cache/music?${keyParams.toString()}`);
    const hit=cache?await cache.match(cacheKey):undefined;
    if(hit) return new Response(hit.body,{headers:{'content-type':'application/json; charset=utf-8','cache-control':'private, max-age=3600'}});
    try{
      const result=await musicLookup(q,(u,init)=>fetch(u,{...init,cf:{cacheTtl:86400,cacheEverything:true}} as RequestInit),{'user-agent':MB_USER_AGENT});
      const res=json(result); const body=await res.clone().text();
      if(cache) await cache.put(cacheKey,new Response(body,{headers:{'content-type':'application/json','cache-control':'public, max-age=86400'}}));
      return new Response(body,{headers:{'content-type':'application/json; charset=utf-8','cache-control':'private, max-age=3600','x-content-type-options':'nosniff'}});
    }catch(err){return json({error:err instanceof Error?err.message:'Music lookup is not available right now.'},502);}
   }
   /* ---------- an album's RYM average, from the chart pages the userscript saved ---------- */
   if(url.pathname==='/api/rym/album'&&request.method==='GET') return rymAlbumRoute(env.DB,url,json);
   /* ---------- a band's tabs and their tunings (Songsterr, which sends no CORS headers) ---------- */
   if(url.pathname==='/api/tabs'&&request.method==='GET'){
    const artistName=(url.searchParams.get('artist')??'').trim().slice(0,120);
    if(!artistName) return json({error:'A band is needed to look up tabs.'},400);
    const base=(env.SONGSTERR_BASE||SONGSTERR).replace(/\/+$/,'');
    const cache=(globalThis as unknown as {caches?:{default:Cache}}).caches?.default;
    const cacheKey=new Request(`https://livewire.cache/tabs?${new URLSearchParams({a:normName(artistName)})}`);
    const hit=cache?await cache.match(cacheKey):undefined;
    if(hit) return new Response(hit.body,{headers:{'content-type':'application/json; charset=utf-8','cache-control':'private, no-store'}});
    const page=async(from:number)=>{
     const res=await fetch(songsUrl(base,artistName,from),{headers:{accept:'application/json','user-agent':'LIVEWIRE (personal concert log)'}});
     if(res.status===429) throw new Response(JSON.stringify({error:'Songsterr is busy. Try again in a moment.'}),{status:429});
     if(!res.ok) throw new Response(JSON.stringify({error:'Tabs are not available right now.'}),{status:502});
     return await res.json() as unknown[];
    };
    let songs:TabSong[];
    try{
     const first=await page(0);
     songs=bandSongs(first,artistName);
     // A band with plenty of tabs fills the first page with its own songs, so its deeper cuts are on the next one.
     if(Array.isArray(first)&&first.length>=PAGE&&songs.length>=100){
      const seen=new Set(songs.map(x=>x.id));
      for(const x of bandSongs(await page(PAGE),artistName)) if(!seen.has(x.id)) songs.push(x);
     }
    }catch(e){
     if(e instanceof Response) return new Response(e.body,{status:e.status,headers:{'content-type':'application/json; charset=utf-8'}});
     return json({error:'Tabs are not available right now.'},502);
    }
    const body=JSON.stringify({songs});
    if(cache) await cache.put(cacheKey,new Response(body,{headers:{'content-type':'application/json','cache-control':'public, max-age=604800'}}));
    return new Response(body,{headers:{'content-type':'application/json; charset=utf-8','cache-control':'private, no-store','x-content-type-options':'nosniff'}});
   }

   /* ---------- setlist lookup (setlist.fm) ---------- */
   if(url.pathname==='/api/setlist'&&request.method==='GET'){
    const artistName=(url.searchParams.get('artist')??'').trim();
    const api=setlistSearchUrl((env.SETLIST_API_BASE||SETLIST_API).replace(/\/+$/,''),artistName,(url.searchParams.get('date')??'').trim());
    if(!api) return json({error:'Both a band and a date are needed to look up a setlist.'},400);
    if(!env.SETLIST_API_KEY) return json({error:'Setlist lookup is not set up yet.'},503);
    // setlist.fm only allows keeping its data for short periods, so answers are cached for ten minutes at most.
    const cache=(globalThis as unknown as {caches?:{default:Cache}}).caches?.default;
    const cacheKey=new Request(`https://livewire.cache/setlist?${new URLSearchParams({a:normName(artistName),d:url.searchParams.get('date')??''})}`);
    const hit=cache?await cache.match(cacheKey):undefined;
    if(hit) return new Response(hit.body,{headers:{'content-type':'application/json; charset=utf-8','cache-control':'private, no-store'}});
    let found:SetlistCandidate[]=[];
    fmKey=env.SETLIST_API_KEY;
    const res=await fmFetch(api);
    if(res.status===429) return json({error:'Setlist.fm is busy. Try again in a moment.'},429);
    if(res.status!==404){
      if(!res.ok) return json({error:'Setlist lookup is not available right now.'},502);
      found=parseSetlistFm(await res.json());
    }
    const want=normName(artistName);
    found.sort((x,y)=>Number(normName(y.artist)===want)-Number(normName(x.artist)===want));
    const body=JSON.stringify({setlists:found.slice(0,10)});
    if(cache) await cache.put(cacheKey,new Response(body,{headers:{'content-type':'application/json','cache-control':'public, max-age=600'}}));
    return new Response(body,{headers:{'content-type':'application/json; charset=utf-8','cache-control':'private, no-store','x-content-type-options':'nosniff'}});
   }

   /* ---------- the band's recent shows + a likely setlist (setlist.fm) ---------- */
   if(url.pathname==='/api/setlist/recent'&&request.method==='GET'){
    const artistName=(url.searchParams.get('artist')??'').trim();
    const tourHint=(url.searchParams.get('tour')??'').trim().slice(0,80)||null;
    const base=(env.SETLIST_API_BASE||SETLIST_API).replace(/\/+$/,'');
    const searchUrl=artistSearchUrl(base,artistName);
    if(!searchUrl) return json({error:'A band is needed to look up its recent shows.'},400);
    if(!env.SETLIST_API_KEY) return json({error:'Setlist lookup is not set up yet.'},503);
    // Same rule as above: setlist.fm data is only kept for a few minutes.
    const cache=(globalThis as unknown as {caches?:{default:Cache}}).caches?.default;
    const askedToday=(url.searchParams.get('today')??'').trim();
    const today=isDate(askedToday)?askedToday:new Date().toISOString().slice(0,10);
    const cacheKey=new Request(`https://livewire.cache/setlist-recent?${new URLSearchParams({a:normName(artistName),t:normName(tourHint??''),d:today})}`);
    const hit=cache?await cache.match(cacheKey):undefined;
    if(hit) return new Response(hit.body,{headers:{'content-type':'application/json; charset=utf-8','cache-control':'private, no-store'}});
    fmKey=env.SETLIST_API_KEY;
    const ask=async(u:string)=>{
     const r=await fmFetch(u);
     if(r.status===429) throw new Response(JSON.stringify({error:'Setlist.fm is busy. Try again in a moment.'}),{status:429,headers:{'content-type':'application/json; charset=utf-8','cache-control':'private, no-store'}});
     if(r.status===404) return null;
     if(!r.ok) throw new Response(JSON.stringify({error:'Setlist lookup is not available right now.'}),{status:502,headers:{'content-type':'application/json; charset=utf-8','cache-control':'private, no-store'}});
     return r.json();
    };
    let result:RecentSetlists={artistUrl:null,tour:null,recent:[],likely:null};
    try{
     const artist=pickSetlistArtist(await ask(searchUrl),artistName);
     if(artist){
      let found:SetlistCandidate[]=[];
      let picked=recentShows([],today,10,tourHint);
      // Upcoming dates are listed too (empty), and a tour named on the show can sit further back, so read a few pages.
      const pagesToRead=tourHint?4:2;
      for(let page=1;page<=pagesToRead;page++){
       const u=artistSetlistsUrl(base,artist.mbid,page) as string;
       const page_=await ask(u);
       if(!page_) break;
       found=found.concat(parseSetlistFm(page_));
       picked=recentShows(found,today,10,tourHint);
       if(picked.shows.length>=5&&(!tourHint||picked.hintMatched)) break;
      }
      result={artistUrl:artist.url,tour:picked.tour,tourAsked:tourHint&&!picked.hintMatched&&picked.shows.length?tourHint:null,recent:picked.shows.slice(0,5),likely:predictSetlist(picked.shows)};
     }
    }catch(err){ if(err instanceof Response) return err; throw err; }
    const body=JSON.stringify(result);
    if(cache) await cache.put(cacheKey,new Response(body,{headers:{'content-type':'application/json','cache-control':'public, max-age=600'}}));
    return new Response(body,{headers:{'content-type':'application/json; charset=utf-8','cache-control':'private, no-store','x-content-type-options':'nosniff'}});
   }

   /* ---------- share link for one show ---------- */
   const shareOwner=url.pathname.match(/^\/api\/events\/([^/]+)\/share$/);
   if(shareOwner){
    const ev=await env.DB.prepare('SELECT id,event_date FROM events WHERE id=?').bind(shareOwner[1]).first<{id:string;event_date:string|null}>();
    if(!ev) return json({error:'Concert not found.'},404);
    if(request.method==='GET'){
     const row=await env.DB.prepare('SELECT token,event_id,expires_at,file_ids,show_link FROM shares WHERE event_id=? AND expires_at>? ORDER BY created_at DESC LIMIT 1').bind(ev.id,new Date().toISOString()).first<ShareRow>();
     return json({share:row?toShareInfo(row):null});
    }
    if(request.method==='POST'){
     const b=await request.json().catch(()=>({})) as {file_ids?:unknown;show_link?:unknown};
     const wanted=Array.isArray(b.file_ids)?[...new Set(b.file_ids.map(String))]:[];
     if(wanted.length>20) return json({error:'Pick files that belong to this show.'},400);
     if(wanted.length){
      const night=await nightEventIds(env.DB,ev.id);
      const ok=await env.DB.prepare(`SELECT id FROM attachments WHERE id IN (${wanted.map(()=>'?').join(',')}) AND ((COALESCE(kind,'file')<>'poster' AND event_id=?) OR (kind='poster' AND event_id IN (${night.map(()=>'?').join(',')})))`).bind(...wanted,ev.id,...night).all<{id:string}>();
      if((ok.results??[]).length!==wanted.length) return json({error:'Pick files that belong to this show.'},400);
     }
     const share:ShareInfo={token:makeShareToken(),expires_at:shareExpiry(ev.event_date),file_ids:wanted,show_link:b.show_link!==false};
     await env.DB.batch([
      env.DB.prepare('DELETE FROM shares WHERE expires_at<=? OR event_id=?').bind(new Date().toISOString(),ev.id),
      env.DB.prepare('INSERT INTO shares(token,event_id,expires_at,file_ids,show_link) VALUES(?,?,?,?,?)').bind(share.token,ev.id,share.expires_at,JSON.stringify(share.file_ids),share.show_link?1:0),
     ]);
     return json({share},201);
    }
    if(request.method==='DELETE'){
     await env.DB.prepare('DELETE FROM shares WHERE event_id=?').bind(ev.id).run();
     return json({ok:true});
    }
   }

   if(url.pathname==='/api/albums'&&request.method==='POST'){
    const plan=planAlbum(await readJson(request) as Record<string,unknown>);
    if(!plan.ok) return json({error:plan.error},400);
    const f=plan.fields;
    if(await dupAlbum(env.DB,f.artist,f.title,f.status)) return json({error:`“${f.title}” by ${f.artist} is already in your library.`},409);
    const album={id:id(),...f};
    await env.DB.prepare(ALBUM_INSERT).bind(album.id,...albumValues(f)).run();
    return json({...album,cover_data:undefined,has_cover:!!f.cover_data},201);
   }
   if(url.pathname==='/api/albums/bulk'&&request.method==='POST'){
    const body=await request.json().catch(()=>({})) as {albums?:unknown};
    const existing=await env.DB.prepare('SELECT artist,title,status FROM albums').all<{artist:string;title:string;status:AlbumStatus}>();
    const plan=planBulkAlbums(body.albums,existing.results??[]);
    if(!plan.ok) return json({error:plan.error},400);
    const insert=env.DB.prepare(ALBUM_INSERT);
    await runBatches(env.DB,plan.fields.map(f=>insert.bind(id(),...albumValues(f))));
    return json({added:plan.fields.length,skipped:plan.skipped},201);
   }
   /* ---------- facts looked up by the browser and kept: weather, CD credits, band members ---------- */
   if(url.pathname==='/api/facts'&&request.method==='GET'){
    const kind=url.searchParams.get('kind')??'';
    if(!FACT_KINDS.includes(kind)) return json({error:'Unknown kind.'},400);
    const rows=(await env.DB.prepare('SELECT key,data,checked_at FROM facts WHERE key LIKE ?').bind(`${kind}:%`).all<{key:string;data:string;checked_at:number}>()).results;
    const facts:Record<string,{data:unknown;checked:number}>={};
    for(const r of rows){ try{ facts[r.key]={data:JSON.parse(r.data),checked:r.checked_at}; }catch{ /* skip a broken row */ } }
    return json({facts});
   }
   const factMatch=url.pathname.match(/^\/api\/facts\/(.+)$/);
   if(factMatch&&request.method==='PUT'){
    let key='';
    try{ key=decodeURIComponent(factMatch[1]); }catch{ return json({error:'Bad key.'},400); }
    if(!isFactKey(key)) return json({error:'Bad key.'},400);
    const body=await readJson(request) as {data?:unknown};
    const text=JSON.stringify(body?.data??null);
    if(text.length>60_000) return json({error:'Too large.'},413);
    const now=Date.now();
    await env.DB.prepare('INSERT INTO facts(key,data,checked_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET data=excluded.data,checked_at=excluded.checked_at').bind(key,text,now).run();
    return json({key,checked:now});
   }
   /* ---------- real pictures of the CD (back, disc, spine) from the Cover Art Archive ---------- */
   if(url.pathname==='/api/albums/art'&&request.method==='GET'){
    const rows=(await env.DB.prepare('SELECT a.album_id,a.art,a.checked_at FROM album_art a JOIN albums b ON b.id=a.album_id').all<{album_id:string;art:string;checked_at:number}>()).results;
    const art:Record<string,AlbumArtLinks&{checked:number}>={};
    for(const r of rows) if(artVersionOk(r.art)) art[r.album_id]={...parseArtColumn(r.art),checked:r.checked_at};
    return json({art});
   }
   // MusicBrainz and the Cover Art Archive are read from the browser; this only remembers what it found.
   const artMatch=url.pathname.match(/^\/api\/albums\/([^/]+)\/art$/);
   if(artMatch&&request.method==='PUT'){
    const album=await env.DB.prepare('SELECT id,mbid FROM albums WHERE id=?').bind(artMatch[1]).first<{id:string;mbid:string|null}>();
    if(!album) return json({error:'Album not found.'},404);
    const body=await readJson(request) as {mbid?:unknown;art?:unknown};
    if(!isMbid(album.mbid)||body.mbid!==album.mbid) return json({error:'This album changed. Try again.'},409);
    const links=cleanArt(body.art);
    const now=Date.now();
    await env.DB.prepare('INSERT INTO album_art(album_id,mbid,art,checked_at) VALUES(?,?,?,?) ON CONFLICT(album_id) DO UPDATE SET mbid=excluded.mbid,art=excluded.art,checked_at=excluded.checked_at').bind(album.id,album.mbid,JSON.stringify({...links,v:ART_VERSION}),now).run();
    return json({art:links,checked:now});
   }
   // A way round for browsers that may not read the Cover Art Archive directly.
   const caaMatch=url.pathname.match(/^\/api\/caa\/([0-9a-f-]{36})$/i);
   if(caaMatch&&request.method==='GET'){
    try{
     const r=await fetch(`https://coverartarchive.org/release/${caaMatch[1]}`,{headers:{'user-agent':MB_USER_AGENT,accept:'application/json'},signal:AbortSignal.timeout(9000),cf:{cacheTtl:86400,cacheEverything:true}} as RequestInit);
     if(r.status===404) return json({images:[]});
     if(!r.ok) return json({error:'The Cover Art Archive is not answering right now.'},502);
     return json(await r.json());
    }catch{ return json({error:'The Cover Art Archive is not answering right now.'},502); }
   }
   const coverMatch=url.pathname.match(/^\/api\/albums\/([^/]+)\/cover$/);
   if(coverMatch&&request.method==='GET'){
    const row=await env.DB.prepare('SELECT cover_data FROM albums WHERE id=?').bind(coverMatch[1]).first<{cover_data:string|null}>();
    const m=row?.cover_data&&/^data:(image\/(?:webp|jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(row.cover_data);
    if(!m) return json({error:'No cover for this album.'},404);
    const bin=atob(m[2]); const bytes=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) bytes[i]=bin.charCodeAt(i);
    // The address carries the cover's version (?v=), so a given address never changes: keep it.
    return new Response(bytes,{headers:{'content-type':m[1],'x-content-type-options':'nosniff','cache-control':'private, max-age=31536000, immutable'}});
   }
   const albumMatch=url.pathname.match(/^\/api\/albums\/([^/]+)$/);
   if(albumMatch&&request.method==='PATCH'){
    const existing=await env.DB.prepare('SELECT * FROM albums WHERE id=?').bind(albumMatch[1]).first<Album>();
    if(!existing) return json({error:'Album not found.'},404);
    const plan=planAlbum(await readJson(request) as Record<string,unknown>,existing);
    if(!plan.ok) return json({error:plan.error},400);
    const f=plan.fields;
    if(await dupAlbum(env.DB,f.artist,f.title,f.status,existing.id)) return json({error:`“${f.title}” by ${f.artist} is already in your library.`},409);
    const coverChanged=(f.cover_data??null)!==(existing.cover_data??null);
    const coverV=coverChanged?(f.cover_data?Date.now():0):(existing.cover_v??0);
    await env.DB.prepare(`UPDATE albums SET ${ALBUM_COLUMNS.map(c=>`${c}=?`).join(',')},cover_v=? WHERE id=?`).bind(...ALBUM_COLUMNS.map(c=>f[c]),coverV,existing.id).run();
    return json({...existing,...f,cover_data:undefined,has_cover:!!f.cover_data,cover_v:coverV});
   }
   if(albumMatch&&request.method==='DELETE'){
    const gone=await env.DB.prepare('DELETE FROM albums WHERE id=?').bind(albumMatch[1]).run();
    if(!gone.meta.changes) return json({error:'Album not found.'},404);
    return json({ok:true});
   }

   /* ---------- export ---------- */
   if(url.pathname==='/api/export'&&request.method==='GET'){
    const [artists,events,memories,attachments,albums]=await Promise.all([
     env.DB.prepare('SELECT id,name,genre,status,priority,notes,status_source,mbid,profile FROM artists ORDER BY name COLLATE NOCASE').all(),
     env.DB.prepare('SELECT * FROM events ORDER BY event_date').all().then(r=>r.results.map(withParsedLineup)),
     env.DB.prepare('SELECT id,event_id,note,created_at FROM memories ORDER BY created_at').all(),
     env.DB.prepare('SELECT id,event_id,key,filename,content_type,size,kind,width,height,created_at FROM attachments ORDER BY created_at').all(),
     listAlbums(env.DB,true),
    ]);
    return json({format:'livewire-archive',version:1,exported_at:new Date().toISOString(),artists:artists.results,events,memories:memories.results,attachments:attachments.results,albums});
   }

   /* ---------- import ---------- */
   if(url.pathname==='/api/import'&&request.method==='POST'){
    const b=await readJson(request) as {format?:string;version?:number;artists?:Record<string,unknown>[];events?:Record<string,unknown>[];memories?:Record<string,unknown>[];albums?:Record<string,unknown>[]};
    if(b.format!=='livewire-archive'||b.version!==1) return json({error:'Not a LIVEWIRE archive file.'},400);
    if(!Array.isArray(b.artists)||!Array.isArray(b.events)) return json({error:'Archive file is missing artists or concerts.'},400);

    const before=await snapshot(env.DB);
    const artistMap=new Map<string,string>();
    const eventMap=new Map<string,string>();
    let importedArtists=0,importedEvents=0,importedMemories=0,importedAlbums=0,skipped=0;

    // Read what is already there once, decide every row in memory, then write in a few big batches
    // (a batch counts as one query, so even a large archive stays far below the per-request limit).
    const [haveArtists,haveEvents,haveMemories,haveAlbums]=await Promise.all([
     env.DB.prepare('SELECT id,name FROM artists').all<{id:string;name:string}>(),
     env.DB.prepare('SELECT id FROM events').all<{id:string}>(),
     env.DB.prepare('SELECT id FROM memories').all<{id:string}>(),
     listAlbums(env.DB),
    ]);
    const artistIds=new Set((haveArtists.results??[]).map(r=>r.id));
    const artistByName=new Map((haveArtists.results??[]).map(r=>[normName(r.name),r.id] as [string,string]));
    const eventIds=new Set((haveEvents.results??[]).map(r=>r.id));
    const memoryIds=new Set((haveMemories.results??[]).map(r=>r.id));
    const albumIds=new Set(haveAlbums.map(r=>r.id));
    const albumLists=new Map<string,AlbumStatus[]>();
    for(const r of haveAlbums){ const k=`${normName(r.artist)}|${normName(r.title)}`; albumLists.set(k,[...(albumLists.get(k)??[]),r.status]); }
    const st:D1PreparedStatement[]=[];

    for(const a of b.artists){
      const sourceId=String(a.id??'').trim();
      const name=String(a.name??'').trim();
      if(!sourceId||!name){skipped++;continue;}
      const existing=artistIds.has(sourceId)?sourceId:artistByName.get(normName(name));
      if(existing){
        artistMap.set(sourceId,existing);
        skipped++;
        continue;
      }
      const status=isArtistStatus(a.status)?a.status:'want';
      const importedProfile=cleanProfile(a.profile);
      st.push(env.DB.prepare('INSERT INTO artists(id,name,genre,status,priority,notes,status_source,mbid,profile) VALUES(?,?,?,?,?,?,?,?,?)')
        .bind(sourceId,name,String(a.genre??'Unclassified').trim()||'Unclassified',status,clampPriority(a.priority),strOrNull(a.notes),a.status_source==='manual'?'manual':a.status_source==='derived'?'derived':(status==='want'?'derived':'manual'),isMbid(a.mbid)?a.mbid as string:null,importedProfile?JSON.stringify(importedProfile):null));
      artistIds.add(sourceId); artistByName.set(normName(name),sourceId);
      artistMap.set(sourceId,sourceId);
      importedArtists++;
    }

    // Preserve source event IDs where possible; never create an event with an
    // unresolved artist reference. Existing event IDs are treated as duplicates.
    for(const e of b.events){
      const sourceEventId=String(e.id??'').trim();
      const mappedArtistId=artistMap.get(String(e.artist_id??''));
      if(!sourceEventId||!mappedArtistId){skipped++;continue;}
      if(eventIds.has(sourceEventId)){
        eventMap.set(sourceEventId,sourceEventId);
        skipped++;
        continue;
      }
      const date=strOrNull(e.event_date);
      if(date&&!isDate(date)){skipped++;continue;}
      const price=numOrNull(e.ticket_price);
      if((e.ticket_price!==null&&e.ticket_price!==undefined&&e.ticket_price!==''&&price===null)||(price!==null&&price<0)){skipped++;continue;}
      const ticketUrl=strOrNull(e.ticket_url),setlistUrl=strOrNull(e.setlist_url);
      if((ticketUrl&&!isUrl(ticketUrl))||(setlistUrl&&!isUrl(setlistUrl))){skipped++;continue;}
      const ticketStatus=isTicketStatus(e.ticket_status)?e.ticket_status:'none';
      const importedSetlist=parseSetlistColumn(e.setlist);
      st.push(env.DB.prepare('INSERT INTO events(id,artist_id,event_name,tour,event_date,venue,city,state,country,ticket_status,ticket_price,currency,ticket_url,travel_notes,rating,review,setlist_url,setlist,lineup,night_id,role,palette,loudness) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(sourceEventId,mappedArtistId,strOrNull(e.event_name),strOrNull(e.tour)?.slice(0,120)??null,date,strOrNull(e.venue),strOrNull(e.city),strOrNull(e.state),strOrNull(e.country)??'Brazil',ticketStatus,price,strOrNull(e.currency),ticketUrl,strOrNull(e.travel_notes),clampRating(e.rating),strOrNull(e.review),setlistUrl,importedSetlist?JSON.stringify(importedSetlist):null,lineupOrNull(e.lineup),strOrNull(e.night_id),isRole(e.role)?e.role:null,(()=>{const pal=parsePalette(e.palette);return pal?JSON.stringify(pal):null;})(),(()=>{const l=cleanLoudness(e.loudness);return l?JSON.stringify(l):null;})()));
      eventIds.add(sourceEventId);
      eventMap.set(sourceEventId,sourceEventId);
      importedEvents++;
    }

    for(const m of b.memories??[]){
      const sourceMemoryId=String(m.id??'').trim();
      const mappedEventId=eventMap.get(String(m.event_id??''));
      const note=String(m.note??'').trim();
      if(!sourceMemoryId||!mappedEventId||!note){skipped++;continue;}
      if(memoryIds.has(sourceMemoryId)){skipped++;continue;}
      st.push(env.DB.prepare('INSERT INTO memories(id,event_id,note) VALUES(?,?,?)').bind(sourceMemoryId,mappedEventId,note));
      memoryIds.add(sourceMemoryId);
      importedMemories++;
    }

    for(const raw of Array.isArray(b.albums)?b.albums:[]){
      const plan=planAlbum(raw);
      const sourceId=String(raw.id??'').trim();
      if(!plan.ok||!sourceId){skipped++;continue;}
      const f=plan.fields;
      const key=`${normName(f.artist)}|${normName(f.title)}`;
      if(albumIds.has(sourceId)||(albumLists.get(key)??[]).some(s=>listsClash(s,f.status))){skipped++;continue;}
      st.push(env.DB.prepare(ALBUM_INSERT).bind(sourceId,...albumValues(f)));
      albumIds.add(sourceId); albumLists.set(key,[...(albumLists.get(key)??[]),f.status]);
      importedAlbums++;
    }

    await runBatches(env.DB,st);
    await ensureNights(env.DB,env.MEDIA);
    await syncStatuses(env.DB,before);
    return json({artists:importedArtists,events:importedEvents,memories:importedMemories,albums:importedAlbums,skipped});
   }

   return json({error:'Not found.'},404);
  }catch(err){
    if(err instanceof HttpError) return json({error:err.message},err.status);
    // Database and runtime messages can name tables and columns: keep them in the logs, not in the reply.
    console.error(err);
    return json({error:'Something went wrong on the server. Try again.'},500);
  }
  }
}
