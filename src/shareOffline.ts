/**
 * Offline support for share links. The people a show is shared with have no app and no login, so the app's own
 * service worker never reaches them: the share page registers this small one instead (scope /s/).
 * Both scripts are served by the Worker as plain JavaScript (no template literals inside: they are kept as text here).
 */

/** Registers the worker and asks it to keep this page and its files (and the PDF viewer, when there is a PDF). */
const KEEP_JS = `(function () {
  if (!('serviceWorker' in navigator)) return;
  var urls = [location.pathname, '/s/offline.js'];
  // Files and posters' small pictures are kept; a poster's full-size picture only once it has been opened.
  Array.prototype.forEach.call(document.querySelectorAll('a[href^="/s/"]:not([data-poster]), img[src^="/s/"]'), function (n) {
    var p = new URL(n.href || n.src).pathname;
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

/** What the page does with what it shows: a poster tilts and opens full screen, a PDF is drawn page by page (Android Chrome has no PDF viewer of its own). */
const UI_JS = `(function () {
  var words = document.getElementById('share-words');
  if (!words) return;
  var W = words.dataset;
  var pdfLinks = document.querySelectorAll('a[data-pdf]');
  var posterLinks = document.querySelectorAll('a[data-poster]');
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }
  function fill(s, vars) {
    return s.replace(/\\{(\\w+)\\}/g, function (_, k) { return vars[k]; });
  }
  function plain(e) { return e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey; }

  // A full-screen layer over the page, with the file's name, Download and Close. The page behind is out of reach until it closes.
  function frame(title, href, withZoom, onClose) {
    var opener = document.activeElement;
    var main = document.querySelector('main');
    var overlay = el('div', 'pv');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', title);
    var bar = el('div', 'pv-bar');
    bar.appendChild(el('span', 'pv-name', title));
    var zoomBtn = null;
    if (withZoom) {
      zoomBtn = el('button', 'pv-btn', W.zoom);
      zoomBtn.type = 'button';
      zoomBtn.setAttribute('aria-pressed', 'false');
      bar.appendChild(zoomBtn);
    }
    var dl = el('a', 'pv-btn', W.download);
    dl.href = href;
    dl.setAttribute('download', '');
    var closeBtn = el('button', 'pv-btn', W.close);
    closeBtn.type = 'button';
    bar.appendChild(dl); bar.appendChild(closeBtn);
    var scroll = el('div', 'pv-scroll');
    overlay.appendChild(bar); overlay.appendChild(scroll);
    document.body.appendChild(overlay);
    var prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    if (main) main.inert = true;
    closeBtn.focus();
    var closed = false;
    function close() {
      if (closed) return;
      closed = true;
      if (onClose) onClose();
      document.removeEventListener('keydown', onKey);
      overlay.remove();
      document.body.style.overflow = prevOverflow;
      if (main) main.inert = false;
      if (opener && opener.focus) opener.focus();
    }
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    closeBtn.addEventListener('click', close);
    return { scroll: scroll, zoomBtn: zoomBtn, close: close };
  }

  /* ---------- posters: tilt and shine for a mouse, full screen on tap ---------- */
  function openPoster(a) {
    var img = a.querySelector('img');
    var f = frame(a.getAttribute('data-title') || '', a.getAttribute('href'), false);
    f.scroll.className = 'pv-scroll pv-center';
    var big = el('img', 'pv-poster');
    big.alt = img ? img.alt : '';
    // The small picture is already here; the full one replaces it when it has arrived.
    if (img) big.src = img.currentSrc || img.src;
    f.scroll.appendChild(big);
    var full = new Image();
    full.onload = function () { big.src = full.src; };
    full.src = a.getAttribute('href');
  }
  Array.prototype.forEach.call(posterLinks, function (a) {
    if (!reduce) {
      a.addEventListener('pointermove', function (e) {
        if (e.pointerType === 'touch') return;
        var r = a.getBoundingClientRect();
        var x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
        a.style.setProperty('--ry', ((x - 0.5) * 14).toFixed(2) + 'deg');
        a.style.setProperty('--rx', ((0.5 - y) * 14).toFixed(2) + 'deg');
        a.style.setProperty('--mx', (x * 100).toFixed(1) + '%');
        a.style.setProperty('--my', (y * 100).toFixed(1) + '%');
        a.classList.add('live');
      });
      a.addEventListener('pointerleave', function () {
        a.classList.remove('live');
        a.style.setProperty('--rx', '0deg');
        a.style.setProperty('--ry', '0deg');
      });
    }
    a.addEventListener('click', function (e) {
      if (plain(e)) return;
      e.preventDefault();
      openPoster(a);
    });
  });

  /* ---------- PDFs: drawn page by page (Android Chrome has no viewer of its own) ---------- */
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

  function openPdf(a) {
    var href = a.getAttribute('href');
    var cancelled = false, doc = null, tasks = [], canvases = [], zoom = false, gen = 0, timer = 0;
    var f = frame(a.getAttribute('data-title') || '', href, true, function () {
      cancelled = true; gen++;
      clearTimeout(timer);
      window.removeEventListener('resize', onResize);
      tasks.forEach(function (t) { try { t.cancel(); } catch (e) {} });
      if (doc) { try { doc.destroy(); } catch (e) {} }
    });
    var scroll = f.scroll;
    var note = el('p', 'pv-note', W.loading);
    note.setAttribute('role', 'status');
    scroll.appendChild(note);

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
    function onResize() { clearTimeout(timer); timer = setTimeout(renderAll, 150); }
    window.addEventListener('resize', onResize);
    f.zoomBtn.addEventListener('click', function () {
      zoom = !zoom;
      f.zoomBtn.setAttribute('aria-pressed', zoom ? 'true' : 'false');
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
  Array.prototype.forEach.call(pdfLinks, function (a) {
    a.addEventListener('click', function (e) {
      if (plain(e)) return;
      e.preventDefault();
      openPdf(a);
    });
  });
})();
`;

/** The share page's one script. */
export const SHARE_PAGE_JS = KEEP_JS + UI_JS;

/** The share worker: keeps a visited share page and its files, and serves them when there is no signal, until the link expires. */
export const SHARE_SW_JS = `var CACHE = 'livewire-share-v1';
var PAGE = /^\\/s\\/([A-Za-z0-9_-]{43})(\\/(?:file|poster)\\/[^/]+(?:\\/thumb)?)?$/;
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
