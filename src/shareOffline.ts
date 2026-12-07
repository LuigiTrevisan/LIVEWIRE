/**
 * Offline support for share links. The people a show is shared with have no app and no login, so the app's own
 * service worker never reaches them: the share page registers this small one instead (scope /s/).
 * Both scripts are served by the Worker as plain JavaScript (no template literals inside: they are kept as text here).
 */

/** The share page's own script: registers the worker and asks it to keep this page and its files. */
export const SHARE_PAGE_JS = `(function () {
  if (!('serviceWorker' in navigator)) return;
  var urls = [location.pathname];
  Array.prototype.forEach.call(document.querySelectorAll('a[href^="/s/"]'), function (a) {
    var p = new URL(a.href).pathname;
    if (urls.indexOf(p) < 0) urls.push(p);
  });
  navigator.serviceWorker.register('/s/sw.js', { scope: '/s/' })
    .then(function () { return navigator.serviceWorker.ready; })
    .then(function (reg) {
      if (!reg.active) return;
      var channel = new MessageChannel();
      channel.port1.onmessage = function (e) {
        var note = document.getElementById('offline-note');
        if (note && e.data && e.data.ok) note.hidden = false;
      };
      reg.active.postMessage({ type: 'keep', urls: urls }, [channel.port2]);
    })
    .catch(function () {});
})();
`;

/** The share worker: keeps a visited share page and its files, and serves them when there is no signal, until the link expires. */
export const SHARE_SW_JS = `var CACHE = 'livewire-share-v1';
var PAGE = /^\\/s\\/([A-Za-z0-9_-]{43})(\\/file\\/[^/]+)?$/;

self.addEventListener('install', function (e) { e.waitUntil(self.skipWaiting()); });
self.addEventListener('activate', function (e) { e.waitUntil(prune().then(function () { return self.clients.claim(); })); });

// The server stamps every page and file with the moment its link stops working. Past that, nothing is served from here.
function live(res) {
  var at = Date.parse(res.headers.get('x-share-expires') || '');
  return !(at <= Date.now());
}
function prune() {
  return caches.open(CACHE).then(function (cache) {
    return cache.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        return cache.match(k).then(function (r) { return r && !live(r) ? cache.delete(k) : null; });
      }));
    });
  });
}
function forget(token) {
  return caches.open(CACHE).then(function (cache) {
    return cache.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) {
        var m = PAGE.exec(new URL(k.url).pathname);
        return m && m[1] === token;
      }).map(function (k) { return cache.delete(k); }));
    });
  });
}
function slow(promise, ms) {
  return Promise.race([promise, new Promise(function (_, reject) { setTimeout(function () { reject(new Error('slow')); }, ms); })]);
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  var url = new URL(req.url);
  var m = PAGE.exec(url.pathname);
  if (req.method !== 'GET' || url.origin !== self.location.origin || !m) return;
  event.respondWith(serve(req, url.pathname, m[1], !!m[2]));
});

function serve(req, key, token, isFile) {
  return caches.open(CACHE).then(function (cache) {
    var saved = function () {
      return cache.match(key).then(function (hit) {
        if (hit && live(hit)) return hit;
        return hit ? cache.delete(key).then(function () { return null; }) : null;
      });
    };
    // A file never changes for a link, so the saved one wins. The page asks the server first (it may have been turned off).
    var first = isFile ? saved() : Promise.resolve(null);
    return first.then(function (hit) {
      if (hit) return hit;
      return slow(fetch(req), isFile ? 120000 : 4000).then(function (res) {
        if (res.status === 200) return cache.put(key, res.clone()).then(function () { return res; });
        if (res.status === 404 || res.status === 410) return forget(token).then(function () { return res; });
        return res;
      }).catch(function (err) {
        return saved().then(function (hit) { if (hit) return hit; throw err; });
      });
    });
  });
}

// The page names what to keep; reply when done so it can say so.
self.addEventListener('message', function (event) {
  var d = event.data;
  if (!d || d.type !== 'keep' || !Array.isArray(d.urls)) return;
  var port = event.ports && event.ports[0];
  event.waitUntil(caches.open(CACHE).then(function (cache) {
    var ok = true;
    var chain = Promise.resolve();
    d.urls.slice(0, 40).forEach(function (u) {
      chain = chain.then(function () {
        var path; try { path = new URL(u, self.location.origin).pathname; } catch (e) { return; }
        if (!PAGE.test(path)) return;
        return fetch(path, { credentials: 'omit', cache: 'reload' }).then(function (res) {
          if (res.status === 200) return cache.put(path, res);
          ok = false;
        }).catch(function () { ok = false; });
      });
    });
    return chain.then(function () { if (port) port.postMessage({ ok: ok }); });
  }));
});
`;
