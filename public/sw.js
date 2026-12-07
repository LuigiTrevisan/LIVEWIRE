// LIVEWIRE service worker: the app shell, your last-seen archive, and your tickets work offline.
//
// Caches:
//   livewire-shell-<build>  the app itself for ONE build (index + every hashed file it needs). A new build gets a
//                           new cache and the old one is deleted, so old bundles never pile up.
//   livewire-data-v1        the last good archive (/api/bootstrap)
//   livewire-media-v1       posters, attachments and your own album covers (they never change at one address)
//   livewire-covers-v1      Cover Art Archive pictures
//   livewire-meta-v1        which build is current, and which files are pinned (tickets for upcoming shows)
// Share pages (/s/...) are not handled here: they have their own worker, /s/sw.js, for the people they are sent to.
const SHELL_PREFIX = 'livewire-shell-';
const DATA = 'livewire-data-v1';
const MEDIA = 'livewire-media-v1';
const COVERS = 'livewire-covers-v1';
const META = 'livewire-meta-v1';
const MAX_COVERS = 600;
const MAX_MEDIA = 250;

/* ---------- the app shell, one cache per build ---------- */

let shellName = null;
async function currentShell() {
  if (shellName) return shellName;
  const hit = await (await caches.open(META)).match('/current');
  shellName = hit ? await hit.text() : null;
  return shellName;
}
const hashOf = text => { let h = 5381; for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0; return h.toString(36); };
// Hashed file names look like name-AbC12xYz.js. Pages, scripts and styles mention each other by them.
const ASSET_NAME = /["'(/]((?:[\w.]+-)+[A-Za-z0-9_-]{6,12}\.(?:js|mjs|css|woff2?))/g;
const isAssetResponse = r => r.ok && r.status === 200 && !(r.headers.get('content-type') || '').includes('text/html');

// Make sure the cache for the build that index.html belongs to is complete, and drop the older ones.
async function syncShell(indexResponse) {
  const html = await indexResponse.clone().text();
  const core = [...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(m => m[1]))].sort();
  if (!core.length) return;
  const name = SHELL_PREFIX + hashOf(core.join('|'));
  if ((await currentShell()) === name) return;
  const next = await caches.open(name);
  const old = shellName ? await caches.open(shellName) : null;
  const queue = [...core]; const seen = new Set();
  while (queue.length) {
    const u = queue.shift();
    if (seen.has(u)) continue;
    seen.add(u);
    let res = old ? await old.match(u) : undefined;   // same name = same content: reuse what we already hold
    if (!res) { try { res = await fetch(u); } catch { continue; } }
    if (!isAssetResponse(res)) continue;
    await next.put(u, res.clone());
    if (/\.(js|mjs|css)$/.test(u)) {
      const text = await res.text();
      for (const m of text.matchAll(ASSET_NAME)) queue.push('/assets/' + m[1]);
    }
  }
  await next.put('/', new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }));
  await (await caches.open(META)).put('/current', new Response(name));
  shellName = name;
  const keys = await caches.keys();
  await Promise.all(keys.filter(k => k.startsWith(SHELL_PREFIX) && k !== name).map(k => caches.delete(k)));
}

self.addEventListener('install', event => {
  event.waitUntil(fetch('/', { cache: 'reload' }).then(syncShell).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keep = [DATA, MEDIA, COVERS, META, await currentShell()];
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => !keep.includes(k)).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

// The page: network first (so a new build shows up as soon as there is a signal), the saved copy otherwise.
async function page(event) {
  try {
    const response = await fetch(event.request);
    if (response.ok && (response.headers.get('content-type') || '').includes('text/html')) event.waitUntil(syncShell(response.clone()).catch(() => undefined));
    return response;
  } catch (err) {
    const name = await currentShell();
    const hit = name ? await (await caches.open(name)).match('/') : null;
    if (hit) return hit;
    throw err;
  }
}
// Hashed files never change at one address: the saved one wins, and a new one is kept for next time.
async function asset(request) {
  const name = await currentShell();
  const cache = name ? await caches.open(name) : null;
  const hit = cache ? await cache.match(request.url) : undefined;
  if (hit) return hit;
  const response = await fetch(request);
  if (cache && isAssetResponse(response)) cache.put(request.url, response.clone());
  return response;
}

/* ---------- the archive ---------- */

const isJson = response => (response.headers.get('content-type') || '').includes('application/json');

// The archive: network first, and the last good copy when there is no signal.
async function bootstrap(request) {
  const saved = async reason => {
    const hit = await (await caches.open(DATA)).match('/api/bootstrap');
    if (!hit) return null;
    const headers = new Headers(hit.headers);
    headers.set('x-livewire-offline', reason);
    return new Response(hit.body, { status: 200, headers });
  };
  try {
    const response = await fetch(request);
    // The sign-in has run out: the gateway answers with a redirect to its login page. Show the saved copy, flagged as such.
    if (response.type === 'opaqueredirect') return (await saved('expired')) || response;
    // Only keep a real archive (an expired sign-in can answer 200 with a login page).
    if (response.ok && isJson(response)) await (await caches.open(DATA)).put('/api/bootstrap', response.clone());
    return response;
  } catch (err) {
    const copy = await saved('1');
    if (!copy) throw err;
    return copy;
  }
}

/* ---------- posters, files and covers; tickets are pinned ---------- */

async function pinned() {
  const hit = await (await caches.open(META)).match('/pinned');
  try { return new Set(hit ? await hit.json() : []); } catch { return new Set(); }
}
// Past the limit, the oldest files go, but never the pinned ones (tickets for shows still to come).
async function trimMedia(cache) {
  const keys = await cache.keys();
  if (keys.length <= MAX_MEDIA) return;
  const keep = await pinned();
  const loose = keys.filter(k => !keep.has(new URL(k.url).pathname));
  await Promise.all(loose.slice(0, keys.length - MAX_MEDIA).map(k => cache.delete(k)));
}

// Posters, attachments and your own album covers never change at one address (a new cover gets a new ?v=), so keep them after the first view.
async function media(request) {
  const cache = await caches.open(MEDIA);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.status === 200) { await cache.put(request, response.clone()); await trimMedia(cache); }
  return response;
}

// The page names the files that matter most (tickets for shows you still have to go to). Hold on to them and
// fetch any that are missing now, while there is a signal, so they open at the venue with none.
async function pin(urls) {
  const paths = urls.filter(u => typeof u === 'string' && /^\/api\/attachments\/[^/]+\/download$/.test(u)).slice(0, 60);
  await (await caches.open(META)).put('/pinned', new Response(JSON.stringify(paths)));
  const cache = await caches.open(MEDIA);
  for (const path of paths) {
    if (await cache.match(path)) continue;
    try {
      const res = await fetch(path, { redirect: 'manual' });
      if (res.type === 'opaqueredirect') return;   // signed out: nothing more to fetch
      if (res.status === 200) await cache.put(path, res);
    } catch { return; }   // no signal: try again next time the page sends the list
  }
  await trimMedia(cache);
}
self.addEventListener('message', event => {
  const d = event.data;
  if (d && d.type === 'pin' && Array.isArray(d.urls)) event.waitUntil(pin(d.urls));
});

// Album covers come from the Cover Art Archive. Keep each one after the first view: instant next time, and visible offline.
// Only a real picture is kept (a 404 or an outage is not), and the oldest go once there are too many.
async function covers(request) {
  const cache = await caches.open(COVERS);
  const hit = await cache.match(request.url);
  if (hit) return hit;
  try {
    const response = await fetch(request.url, { mode: 'cors', credentials: 'omit' });
    if (response.status === 200 && (response.headers.get('content-type') || '').startsWith('image/')) {
      await cache.put(request.url, response.clone());
      const keys = await cache.keys();
      if (keys.length > MAX_COVERS) await Promise.all(keys.slice(0, keys.length - MAX_COVERS).map(k => cache.delete(k)));
    }
    return response;
  } catch (err) {
    // The archive did not allow a cross-origin read: still show the picture, just do not keep it.
    return fetch(request);
  }
}

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method === 'GET' && url.hostname === 'coverartarchive.org') { event.respondWith(covers(request)); return; }
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname === '/api/bootstrap') { event.respondWith(bootstrap(request)); return; }
  if (/^\/api\/attachments\/[^/]+\/(download|thumb)$/.test(url.pathname) || /^\/api\/albums\/[^/]+\/cover$/.test(url.pathname)) { event.respondWith(media(request)); return; }
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/s/')) return;
  if (url.pathname.startsWith('/assets/')) { event.respondWith(asset(request)); return; }
  if (request.mode === 'navigate' || url.pathname === '/') { event.respondWith(page(event)); return; }
  // Everything else (icons, manifest, favicon) goes straight to the network.
});
