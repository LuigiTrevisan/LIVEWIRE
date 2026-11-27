import { createRemoteJWKSet, jwtVerify } from 'jose';
import { seedArtists, seedEvents } from '../src/seed';

interface Env { DB:D1Database; MEDIA:R2Bucket; ACCESS_TEAM_DOMAIN?:string; ACCESS_AUD?:string; APP_ENV?:string; }
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
const id=()=>crypto.randomUUID();
let cachedJwks: ReturnType<typeof createRemoteJWKSet> | undefined;
let cachedIssuer='';

async function authenticate(request: Request, env: Env) {
  const host = new URL(request.url).hostname;

  if (host === 'localhost' || host === '127.0.0.1') return true;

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

    await jwtVerify(token, cachedJwks, {
      issuer,
      audience: env.ACCESS_AUD
    });

    console.log('[AUTH] Authentication successful');
    return true;

  } catch (err) {
    console.error('[AUTH] JWT verification failed:', 
      err instanceof Error ? err.message : String(err)
    );
    return false;
  }
}

async function seedIfEmpty(db:D1Database){
  const row=await db.prepare('SELECT COUNT(*) AS n FROM artists').first<{n:number}>();
  if((row?.n??0)>0) return;
  const batch=[] as D1PreparedStatement[];
  for(const a of seedArtists) batch.push(db.prepare('INSERT OR IGNORE INTO artists (id,name,genre,status,priority) VALUES (?,?,?,?,?)').bind(a.id,a.name,a.genre,a.status,a.priority));
  for(const e of seedEvents) batch.push(db.prepare('INSERT OR IGNORE INTO events (id,artist_id,event_name,event_date,city,state,country,ticket_status) VALUES (?,?,?,?,?,?,?,?)').bind(e.id,e.artist_id,e.event_name??null,e.event_date??null,e.city??null,e.state??null,e.country??'Brazil',e.ticket_status));
  await db.batch(batch);
}
export default {
 async fetch(request:Request,env:Env):Promise<Response>{
  const url=new URL(request.url);
  if(!url.pathname.startsWith('/api/')) return new Response('Not found',{status:404});
  if(request.method==='OPTIONS') return new Response(null,{status:204,headers:{'access-control-allow-origin':url.origin,'access-control-allow-methods':'GET,POST,PATCH,DELETE,OPTIONS','access-control-allow-headers':'content-type'}});
  if(!await authenticate(request,env)) return json({error:'Unauthorized. Sign in through the private application gateway.'},401);
  try {
   await seedIfEmpty(env.DB);
   if(url.pathname==='/api/bootstrap'&&request.method==='GET'){
    const [artists,events]=await Promise.all([
     env.DB.prepare('SELECT id,name,genre,status,priority,notes FROM artists ORDER BY name COLLATE NOCASE').all(),
     env.DB.prepare('SELECT e.*,a.name AS artist_name FROM events e JOIN artists a ON a.id=e.artist_id ORDER BY CASE WHEN e.event_date IS NULL THEN 1 ELSE 0 END,e.event_date').all()
    ]);
    return json({artists:artists.results,events:events.results});
   }
   if(url.pathname==='/api/artists'&&request.method==='POST'){
    const b=await request.json() as Record<string,unknown>; const name=String(b.name??'').trim(); if(!name) return json({error:'Artist name is required.'},400);
    const artist={id:id(),name,genre:String(b.genre??'Unclassified'),status:['want','ticketed','attended'].includes(String(b.status))?String(b.status):'want',priority:Math.min(5,Math.max(1,Number(b.priority??3)))};
    await env.DB.prepare('INSERT INTO artists(id,name,genre,status,priority) VALUES(?,?,?,?,?)').bind(artist.id,artist.name,artist.genre,artist.status,artist.priority).run(); return json(artist,201);
   }
   const artistMatch=url.pathname.match(/^\/api\/artists\/([^/]+)$/);
   if(artistMatch&&request.method==='PATCH'){
    const b=await request.json() as Record<string,unknown>; const fields:string[]=[]; const values:unknown[]=[];
    for(const key of ['status','genre','priority','notes'] as const){if(key in b){fields.push(`${key}=?`);values.push(b[key]);}}
    if(!fields.length)return json({error:'No editable fields supplied.'},400);
    fields.push('updated_at=CURRENT_TIMESTAMP'); values.push(artistMatch[1]); await env.DB.prepare(`UPDATE artists SET ${fields.join(',')} WHERE id=?`).bind(...values).run();
    return json(await env.DB.prepare('SELECT * FROM artists WHERE id=?').bind(artistMatch[1]).first());
   }
   if(url.pathname==='/api/events'&&request.method==='POST'){
    const b=await request.json() as Record<string,unknown>; if(!b.artist_id)return json({error:'Choose an artist.'},400);
    const event={id:id(),artist_id:String(b.artist_id),event_name:b.event_name?String(b.event_name):null,event_date:b.event_date?String(b.event_date):null,venue:b.venue?String(b.venue):null,city:b.city?String(b.city):null,state:b.state?String(b.state):null,ticket_status:['none','purchased','attended'].includes(String(b.ticket_status))?String(b.ticket_status):'none',ticket_price:b.ticket_price?Number(b.ticket_price):null,ticket_url:b.ticket_url?String(b.ticket_url):null};
    await env.DB.prepare('INSERT INTO events(id,artist_id,event_name,event_date,venue,city,state,ticket_status,ticket_price,ticket_url) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(event.id,event.artist_id,event.event_name,event.event_date,event.venue,event.city,event.state,event.ticket_status,event.ticket_price,event.ticket_url).run();
    if(event.ticket_status==='purchased') await env.DB.prepare("UPDATE artists SET status='ticketed',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='want'").bind(event.artist_id).run();
    if(event.ticket_status==='attended') await env.DB.prepare("UPDATE artists SET status='attended',updated_at=CURRENT_TIMESTAMP WHERE id=?").bind(event.artist_id).run();
    return json(event,201);
   }
   const eventMatch=url.pathname.match(/^\/api\/events\/([^/]+)$/);
   if(eventMatch&&request.method==='PATCH'){
    const b=await request.json() as Record<string,unknown>; const allowed=['event_name','event_date','venue','city','state','ticket_status','ticket_price','ticket_url','travel_notes','rating','review','setlist_url']; const fields:string[]=[];const vals:unknown[]=[];
    for(const k of allowed)if(k in b){fields.push(`${k}=?`);vals.push(b[k]);}
    if(!fields.length)return json({error:'No editable fields supplied.'},400);
    fields.push('updated_at=CURRENT_TIMESTAMP');vals.push(eventMatch[1]);await env.DB.prepare(`UPDATE events SET ${fields.join(',')} WHERE id=?`).bind(...vals).run();
    const ev=await env.DB.prepare('SELECT * FROM events WHERE id=?').bind(eventMatch[1]).first<{artist_id:string,ticket_status:string}>();
    if(ev?.ticket_status==='attended')await env.DB.prepare("UPDATE artists SET status='attended' WHERE id=?").bind(ev.artist_id).run();
    return json(await env.DB.prepare('SELECT * FROM events WHERE id=?').bind(eventMatch[1]).first());
   }
   if(eventMatch&&request.method==='DELETE'){await env.DB.prepare('DELETE FROM events WHERE id=?').bind(eventMatch[1]).run();return json({ok:true});}
   if(url.pathname.startsWith('/api/media')&&request.method==='POST'){
    const form=await request.formData();const file=form.get('file');if(!(file instanceof File))return json({error:'File required.'},400);
    if(file.size>12*1024*1024)return json({error:'Maximum file size is 12 MB.'},413);
    if(!['image/jpeg','image/png','image/webp','application/pdf'].includes(file.type))return json({error:'Only JPG, PNG, WebP or PDF files are supported.'},415);
    const key=`${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g,'_')}`;await env.MEDIA.put(key,file.stream(),{httpMetadata:{contentType:file.type}});return json({key},201);
   }
   return json({error:'Not found.'},404);
  }catch(err){console.error(err);const message=err instanceof Error?err.message:'Unexpected server error';return json({error:message},500);}
 }
};
