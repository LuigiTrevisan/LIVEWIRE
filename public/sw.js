// LIVEWIRE service worker: the app shell and your last-seen archive work offline.
const SHELL = 'livewire-shell-v5';
const DATA = 'livewire-data-v1';
const MEDIA = 'livewire-media-v1';
const COVERS = 'livewire-covers-v1';
const KEEP = [SHELL, DATA, MEDIA, COVERS];
const MAX_COVERS = 600;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(SHELL).then(cache => cache.addAll(['/', '/manifest.webmanifest'])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => !KEEP.includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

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

// Posters, attachments and your own album covers never change at one address (a new cover gets a new ?v=), so keep them after the first view.
async function media(request) {
  const cache = await caches.open(MEDIA);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.status === 200) cache.put(request, response.clone());
  return response;
}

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
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/icon-') || url.pathname === '/manifest.webmanifest') return;
  event.respondWith(fetch(request).then(response => {
    if (response.ok) { const copy = response.clone(); caches.open(SHELL).then(cache => cache.put(request, copy)); }
    return response;
  }).catch(() => caches.match(request).then(hit => hit || caches.match('/'))));
});
