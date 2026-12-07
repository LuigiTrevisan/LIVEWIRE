/**
 * Offline support for share links. The people a show is shared with have no app and no login, so the app's own
 * service worker never reaches them: the share page registers this small one instead (scope /s/).
 * Both scripts are served by the Worker as plain JavaScript (no template literals inside: they are kept as text here).
 */

/** Registers the worker and asks it to keep this page and its files (and the PDF viewer, when there is a PDF). */
const KEEP_JS = `(function () {
  if (!('serviceWorker' in navigator)) return;
  var urls = [location.pathname, '/s/offline.js'];
  Array.prototype.forEach.call(document.querySelectorAll('a[href^="/s/"]'), function (a) {
    var p = new URL(a.href).pathname;
    if (urls.indexOf(p) < 0) urls.push(p);
  });
  if (document.querySelector('a[data-pdf]')) urls.push('/s/v/pdf.min.mjs', '/s/v/pdf.worker.min.mjs');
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

/** Shows a shared PDF on the page, as pictures of its pages (Android Chrome has no PDF viewer of its own). */
const VIEWER_JS = `(function () {
  var words = document.getElementById('pdf-words');
  var links = document.querySelectorAll('a[data-pdf]');
  if (!words || !links.length) return;
  var W = words.dataset;
  var MAX_PAGES = 40, MAX_PIXELS = 12000000;
  var lib = null;
  // pdf.js is large, so it is only fetched the first time a PDF is opened.
  function load() {
    if (!lib) lib = import('/s/v/pdf.min.mjs').then(function (m) {
      m.GlobalWorkerOptions.workerSrc = '/s/v/pdf.worker.min.mjs';
      return m;
    }).catch(function (e) { lib = null; throw e; });
    return lib;
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }
  function fill(s, vars) {
    return s.replace(/\\{(\\w+)\\}/g, function (_, k) { return vars[k]; });
  }

  function open(a) {
    var href = a.getAttribute('href');
    var title = a.getAttribute('data-title') || '';
    var opener = document.activeElement;
    var main = document.querySelector('main');
    var overlay = el('div', 'pv');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', title);
    var bar = el('div', 'pv-bar');
    var name = el('span', 'pv-name', title);
    var zoomBtn = el('button', 'pv-btn', W.zoom);
    zoomBtn.type = 'button';
    zoomBtn.setAttribute('aria-pressed', 'false');
    var dl = el('a', 'pv-btn', W.download);
    dl.href = href;
    dl.setAttribute('download', '');
    var closeBtn = el('button', 'pv-btn', W.close);
    closeBtn.type = 'button';
    bar.appendChild(name); bar.appendChild(zoomBtn); bar.appendChild(dl); bar.appendChild(closeBtn);
    var scroll = el('div', 'pv-scroll');
    var note = el('p', 'pv-note', W.loading);
    note.setAttribute('role', 'status');
    scroll.appendChild(note);
    overlay.appendChild(bar); overlay.appendChild(scroll);
    document.body.appendChild(overlay);
    var prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (main) main.inert = true;
    closeBtn.focus();

    var cancelled = false, doc = null, tasks = [], canvases = [], zoom = false, gen = 0, timer = 0;

    function fail() {
      cancelled = true; gen++;
      scroll.textContent = '';
      var p = el('p', 'pv-note', W.failed);
      p.setAttribute('role', 'alert');
      scroll.appendChild(p);
    }
    function renderAll() {
      if (!doc) return;
      var mine = ++gen;
      tasks.forEach(function (t) { try { t.cancel(); } catch (e) {} });
      tasks = [];
      var width = Math.floor(scroll.clientWidth) - 24;
      if (width < 50) return;
      var chain = Promise.resolve();
      canvases.forEach(function (canvas, i) {
        canvas.removeAttribute('data-ready');
        chain = chain.then(function () {
          if (mine !== gen || cancelled) return;
          return doc.getPage(i + 1).then(function (page) {
            if (mine !== gen || cancelled) return;
            var natural = page.getViewport({ scale: 1 });
            var cssWidth = zoom ? width * 2 : width;
            var cssScale = cssWidth / natural.width;
            var dpr = Math.min(window.devicePixelRatio || 1, 2);
            var fit = Math.sqrt(MAX_PIXELS / (natural.width * natural.height * cssScale * cssScale));
            var out = Math.min(dpr, fit);
            var vp = page.getViewport({ scale: cssScale * out });
            canvas.width = Math.floor(vp.width);
            canvas.height = Math.floor(vp.height);
            canvas.style.width = Math.floor(cssWidth) + 'px';
            canvas.style.height = Math.floor(vp.height / out) + 'px';
            var ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('canvas');
            var task = page.render({ canvas: canvas, canvasContext: ctx, viewport: vp });
            tasks.push(task);
            return task.promise.then(function () { canvas.setAttribute('data-ready', '1'); });
          });
        });
      });
      chain.catch(function (err) {
        if (err && err.name === 'RenderingCancelledException') return;
        if (mine === gen && !cancelled) fail();
      });
    }

    function close() {
      cancelled = true; gen++;
      clearTimeout(timer);
      tasks.forEach(function (t) { try { t.cancel(); } catch (e) {} });
      if (doc) { try { doc.destroy(); } catch (e) {} }
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      overlay.remove();
      document.body.style.overflow = prevOverflow;
      if (main) main.inert = false;
      if (opener && opener.focus) opener.focus();
    }
    function onKey(e) { if (e.key === 'Escape') close(); }
    function onResize() { clearTimeout(timer); timer = setTimeout(renderAll, 150); }
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    closeBtn.addEventListener('click', close);
    zoomBtn.addEventListener('click', function () {
      zoom = !zoom;
      zoomBtn.setAttribute('aria-pressed', zoom ? 'true' : 'false');
      renderAll();
    });

    Promise.all([load(), fetch(href, { credentials: 'omit' })]).then(function (r) {
      if (!r[1].ok) throw new Error('status');
      return r[1].arrayBuffer().then(function (buf) {
        return r[0].getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise;
      });
    }).then(function (loaded) {
      if (cancelled) { loaded.destroy(); return; }
      doc = loaded;
      scroll.textContent = '';
      var pages = Math.min(doc.numPages, MAX_PAGES);
      for (var i = 0; i < pages; i++) {
        var canvas = el('canvas', 'pv-page');
        canvas.setAttribute('aria-label', fill(W.page, { n: i + 1, total: doc.numPages }));
        canvases.push(canvas);
        scroll.appendChild(canvas);
      }
      if (doc.numPages > MAX_PAGES) scroll.appendChild(el('p', 'pv-note', fill(W.first, { n: MAX_PAGES })));
      renderAll();
    }).catch(function () { if (!cancelled) fail(); });
  }

  Array.prototype.forEach.call(links, function (a) {
    a.addEventListener('click', function (e) {
      if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      open(a);
    });
  });
})();
`;

/** The share page's one script. */
export const SHARE_PAGE_JS = KEEP_JS + VIEWER_JS;

/** The share worker: keeps a visited share page and its files, and serves them when there is no signal, until the link expires. */
export const SHARE_SW_JS = `var CACHE = 'livewire-share-v1';
var PAGE = /^\\/s\\/([A-Za-z0-9_-]{43})(\\/file\\/[^/]+)?$/;
// The PDF viewer (pdf.js) is public and the same for every link, so it is kept once and dropped with the last page.
var VIEWER = /^\\/s\\/v\\/pdf(\\.worker)?\\.min\\.mjs$/;
// The page's own script (it draws the PDFs) has to be there offline too. It can change, so the network is asked first.
var SCRIPT = /^\\/s\\/offline\\.js$/;

self.addEventListener('install', function (e) { e.waitUntil(self.skipWaiting()); });
self.addEventListener('activate', function (e) { e.waitUntil(prune().then(function () { return self.clients.claim(); })); });

// The server stamps every page and file with the moment its link stops working. Past that, nothing is served from here.
function live(res) {
  var at = Date.parse(res.headers.get('x-share-expires') || '');
  return !(at <= Date.now());
}
function sweep(cache) {
  return cache.keys().then(function (keys) {
    var pages = keys.some(function (k) { return PAGE.test(new URL(k.url).pathname); });
    return pages ? null : Promise.all(keys.map(function (k) { return cache.delete(k); }));
  });
}
function prune() {
  return caches.open(CACHE).then(function (cache) {
    return cache.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        return cache.match(k).then(function (r) { return r && !live(r) ? cache.delete(k) : null; });
      }));
    }).then(function () { return sweep(cache); });
  });
}
function forget(token) {
  return caches.open(CACHE).then(function (cache) {
    return cache.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) {
        var m = PAGE.exec(new URL(k.url).pathname);
        return m && m[1] === token;
      }).map(function (k) { return cache.delete(k); }));
    }).then(function () { return sweep(cache); });
  });
}
function slow(promise, ms) {
  return Promise.race([promise, new Promise(function (_, reject) { setTimeout(function () { reject(new Error('slow')); }, ms); })]);
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  var url = new URL(req.url);
  var m = PAGE.exec(url.pathname);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (VIEWER.test(url.pathname)) { event.respondWith(serveViewer(req, url.pathname)); return; }
  if (SCRIPT.test(url.pathname)) { event.respondWith(serveScript(req, url.pathname)); return; }
  if (!m) return;
  event.respondWith(serve(req, url.pathname, m[1], !!m[2]));
});

function serveScript(req, key) {
  return caches.open(CACHE).then(function (cache) {
    return slow(fetch(req), 4000).then(function (res) {
      return res.status === 200 ? cache.put(key, res.clone()).then(function () { return res; }) : res;
    }).catch(function (err) {
      return cache.match(key).then(function (hit) { if (hit) return hit; throw err; });
    });
  });
}

function serveViewer(req, key) {
  return caches.open(CACHE).then(function (cache) {
    return cache.match(key).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        return res.status === 200 ? cache.put(key, res.clone()).then(function () { return res; }) : res;
      });
    });
  });
}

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
        if (!PAGE.test(path) && !VIEWER.test(path) && !SCRIPT.test(path)) return;
        return fetch(path, { credentials: 'omit', cache: 'reload' }).then(function (res) {
          if (res.status === 200) return cache.put(path, res);
          ok = false;
        }).catch(function () { ok = false; });
      });
    });
    // If the link was turned off while this ran, the viewer files it fetched have no page left to serve.
    return chain.then(function () { return sweep(cache); }).then(function () { if (port) port.postMessage({ ok: ok }); });
  }));
});
`;
