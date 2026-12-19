// NAME: LIVEWIRE
// AUTHOR: Luigi Trevisan
// DESCRIPTION: Album in LIVEWIRE and Band in LIVEWIRE, in the right-click menus of albums, songs and artists.

/*
 * The desktop side of LIVEWIRE's Spotify extension. The Android one, in the morphe-patches fork, does
 * the same from the ... menus.
 *
 * It reaches LIVEWIRE with its own Cloudflare Access service token, set from the profile menu
 * (LIVEWIRE key) and kept in Spotify's local storage. The token opens /api/ext/ and nothing else.
 * Requests are plain fetch() calls from Spotify's page, never through Spicetify's CORS proxy.
 */
(function livewire() {
  const S = window.Spicetify;
  if (!S?.ContextMenu || !S?.CosmosAsync || !S?.PopupModal || !S?.LocalStorage || !S?.URI || !S?.Menu) {
    setTimeout(livewire, 300);
    return;
  }

  const KEY = 'livewire:key';
  const ADDRESS = 'livewire:address';
  const DEFAULT_ADDRESS = 'https://livewire.trevisan.dev';

  const readKey = () => {
    try { return JSON.parse(S.LocalStorage.get(KEY) || 'null'); } catch { return null; }
  };
  const address = () => (S.LocalStorage.get(ADDRESS) || DEFAULT_ADDRESS).replace(/\/+$/, '');
  const tell = (text, isError = false) => S.showNotification(text, isError);

  async function call(method, path, body) {
    const key = readKey();
    if (!key?.id || !key?.secret) throw new Error('Set your LIVEWIRE key first: profile menu → LIVEWIRE key.');
    let res;
    try {
      res = await fetch(address() + path, {
        method,
        redirect: 'manual', // a redirect is Access's sign-in page: the key was turned away
        headers: {
          'CF-Access-Client-Id': key.id,
          'CF-Access-Client-Secret': key.secret,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      // Access answers a refused key without CORS headers, so the browser shows only a network error.
      throw new Error('Couldn\'t reach LIVEWIRE, or it turned the key away. Check the key in the profile menu.');
    }
    if (res.type === 'opaqueredirect' || res.status === 0) throw new Error('LIVEWIRE turned the key away. Check it in the profile menu.');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `LIVEWIRE answered ${res.status}.`);
    return data;
  }

  /* ---------- Spotify's side: what the clicked thing is ---------- */

  const web = path => S.CosmosAsync.get(`https://api.spotify.com/v1/${path}`);

  /** The album of an album or a song, filed under the album's own artist. */
  async function albumOf(uri) {
    const parsed = S.URI.fromString(uri);
    const album = parsed.type === S.URI.Type.ALBUM ? await web(`albums/${parsed.id}`) : (await web(`tracks/${parsed.id}`)).album;
    const year = Number.parseInt(String(album.release_date || '').slice(0, 4), 10);
    return {
      artist: album.artists?.[0]?.name || '',
      title: album.name,
      year: Number.isFinite(year) ? year : null,
      link: album.id ? `https://open.spotify.com/album/${album.id}` : null,
    };
  }

  /* ---------- the popups ---------- */

  const el = (tag, props = {}, ...kids) => {
    const node = Object.assign(document.createElement(tag), props);
    for (const kid of kids) if (kid != null && kid !== false) node.append(kid);
    return node;
  };
  const line = (title, detail) => el('div', { className: 'lw-row' }, el('div', { className: 'lw-title', textContent: title }),
    detail ? el('div', { className: 'lw-detail', textContent: detail }) : null);
  const button = (label, onClick, primary = false) => el('button', { className: primary ? 'lw-button lw-primary' : 'lw-button', textContent: label, onclick: onClick });
  const score = r => (r === Math.round(r) ? String(r) : r.toFixed(1));
  const STATUS = { owned: 'In your collection', buy: 'On your To buy list', listen: 'On your To hear list', heard: 'Heard' };
  const style = el('style', { textContent: `
    .lw { display: grid; gap: 14px; font-size: 14px; line-height: 1.45; }
    .lw-row { display: grid; gap: 2px; }
    .lw-title { font-weight: 700; color: var(--spice-text); }
    .lw-detail { color: var(--spice-subtext); white-space: pre-wrap; }
    .lw-actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
    .lw-button { border: 1px solid var(--spice-subtext); border-radius: 999px; padding: 8px 16px; background: transparent; color: var(--spice-text); font-weight: 700; cursor: pointer; }
    .lw-primary { background: var(--spice-button); border-color: var(--spice-button); color: var(--spice-main); }
    .lw-input { width: 100%; box-sizing: border-box; padding: 8px 10px; border-radius: 4px; border: 1px solid var(--spice-subtext); background: var(--spice-card); color: var(--spice-text); }
    .lw-score { width: 160px; }
  ` });
  document.head.append(style);

  const show = (title, body) => S.PopupModal.display({ title, content: el('div', { className: 'lw' }, ...body), isLarge: false });

  async function albumPopup(uri) {
    const ref = await albumOf(uri);
    const { album } = await call('GET', `/api/ext/album?${new URLSearchParams({ artist: ref.artist, title: ref.title })}`);
    const by = [ref.artist, ref.year].filter(Boolean).join(' · ');
    if (!album) {
      show(ref.title, [
        line('Not in LIVEWIRE yet', `${by}\nAdd it and it waits on your To hear list.`),
        el('div', { className: 'lw-actions' }, button('Add to To hear', async () => {
          try {
            const r = await call('POST', '/api/ext/album', ref);
            S.PopupModal.hide();
            tell(r.created ? `Added ${ref.title} to To hear` : `${ref.title} was already in LIVEWIRE`);
          } catch (e) { tell(e.message, true); }
        }, true)),
      ]);
      return;
    }
    const rows = [line(STATUS[album.status] || 'In LIVEWIRE', [by, album.rating == null ? 'Not rated yet' : `Your rating: ${score(album.rating)}`].filter(Boolean).join('\n'))];
    if (album.coach) {
      rows.push(line('Why the coach picked it', [album.coach.lane, album.coach.pitch].filter(Boolean).join('. ')));
      if (album.coach.verdict) rows.push(line('What you said', album.coach.verdict));
    }
    if (album.status !== 'heard' || album.rating == null) {
      const input = el('input', { className: 'lw-input lw-score', type: 'text', inputMode: 'decimal', placeholder: 'Score 0–10, optional' });
      rows.push(el('div', { className: 'lw-actions' }, input, button(album.status === 'owned' ? 'Rate it' : 'Mark as heard', async () => {
        const text = input.value.trim().replace(',', '.');
        const rating = text === '' ? null : Number(text);
        if (rating !== null && !(rating >= 0 && rating <= 10 && rating * 2 === Math.round(rating * 2))) {
          tell('A score is 0 to 10, in halves, like 7.5.', true);
          return;
        }
        try {
          await call('POST', `/api/ext/album/${encodeURIComponent(album.id)}/heard`, rating === null ? {} : { rating });
          S.PopupModal.hide();
          tell(rating === null ? `Marked ${album.title} as heard` : `Saved ${score(rating)} for ${album.title}`);
        } catch (e) { tell(e.message, true); }
      }, true)));
    }
    show(album.title, rows);
  }

  async function bandPopup(uri) {
    const artist = await web(`artists/${S.URI.fromString(uri).id}`);
    const answer = await call('GET', `/api/ext/band?${new URLSearchParams({ name: artist.name })}`);
    const today = new Date().toISOString().slice(0, 10);
    const day = d => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
    const place = s => [s.venue, s.city].filter(Boolean).join(', ');
    const rows = [];
    for (const s of answer.shows.filter(s => s.date && s.date >= today)) {
      rows.push(line(`Next: ${day(s.date)}`, [place(s), s.ticket === 'purchased' ? 'you have a ticket' : ''].filter(Boolean).join(' · ')));
    }
    for (const s of answer.shows.filter(s => s.ticket === 'attended' && (!s.date || s.date < today)).reverse()) {
      rows.push(line(s.date ? `Seen ${day(s.date)}` : 'Seen live', [place(s), s.rating == null ? '' : `you gave it ${score(s.rating)}`].filter(Boolean).join(' · ')));
    }
    for (const a of answer.albums) {
      rows.push(line(a.title, [a.year, STATUS[a.status], a.rating == null ? '' : score(a.rating)].filter(Boolean).join(' · ')));
    }
    if (!rows.length) rows.push(line(answer.band ? 'Nothing here yet' : 'Not in LIVEWIRE', 'No shows or albums of theirs in LIVEWIRE.'));
    show(artist.name, rows);
  }

  const run = work => async uris => {
    try { await work(uris[0]); } catch (e) { tell(e.message || String(e), true); }
  };
  const one = test => uris => uris.length === 1 && test(S.URI.fromString(uris[0]).type);
  new S.ContextMenu.Item('Album in LIVEWIRE', run(albumPopup), one(t => t === S.URI.Type.ALBUM || t === S.URI.Type.TRACK), 'album').register();
  new S.ContextMenu.Item('Band in LIVEWIRE', run(bandPopup), one(t => t === S.URI.Type.ARTIST), 'artist').register();

  /* ---------- the key ---------- */

  new S.Menu.Item('LIVEWIRE key', false, () => {
    const key = readKey() || {};
    const id = el('input', { className: 'lw-input', placeholder: 'Client ID', value: key.id || '' });
    const secret = el('input', { className: 'lw-input', placeholder: 'Client Secret', type: 'password', value: key.secret || '' });
    const where = el('input', { className: 'lw-input', placeholder: DEFAULT_ADDRESS, value: address() });
    show('LIVEWIRE key', [
      line('The service token from Cloudflare Access', 'It stays in this Spotify, on this PC.'),
      id, secret, where,
      el('div', { className: 'lw-actions' }, button('Save', async () => {
        const at = (where.value.trim() || DEFAULT_ADDRESS).replace(/\/+$/, '');
        if (!/^https:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(at)) { tell('The address has to start with https://', true); return; }
        if (!id.value.trim() || !secret.value.trim()) { tell('Paste both the Client ID and the Secret.', true); return; }
        S.LocalStorage.set(KEY, JSON.stringify({ id: id.value.trim(), secret: secret.value.trim() }));
        S.LocalStorage.set(ADDRESS, at);
        try {
          await call('GET', '/api/ext/band?name=LIVEWIRE%20key%20check');
          S.PopupModal.hide();
          tell('LIVEWIRE key saved and working');
        } catch (e) { tell(e.message, true); }
      }, true)),
    ]);
  }).register();
})();
