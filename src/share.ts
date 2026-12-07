/**
 * One-show share links. A link shows a single show (date, place, the other bands that night, the
 * files you picked and, if you choose, the ticket link) and nothing else: no prices, notes,
 * reviews, setlist or other shows. It expires the day after the show and can be revoked.
 * The page is rendered by the Worker, so the only path that must skip the login is /s/*.
 */

export interface ShareInfo {
  token: string;
  /** ISO time after which the link stops working. */
  expires_at: string;
  /** Attachment ids included on the page. */
  file_ids: string[];
  show_link: boolean;
}

export const SHARE_DEFAULT_DAYS = 7;
const DAY = 86_400_000;
/** Brasília time is UTC-3 all year (Brazil dropped daylight saving in 2019), so a Brazilian midnight is 03:00 UTC. */
const BRAZIL_MIDNIGHT_UTC_HOURS = 3;

/**
 * End of the day after the show, in Brazil time (UTC-3). If that is less than a day away or
 * already past (or the show has no date), the link lasts a week instead.
 */
export function shareExpiry(eventDate: string | null | undefined, now: Date = new Date()): string {
  if (eventDate && /^\d{4}-\d{2}-\d{2}$/.test(eventDate)) {
    const day = Date.parse(`${eventDate}T00:00:00Z`);
    if (Number.isFinite(day)) {
      const end = day + 2 * DAY + BRAZIL_MIDNIGHT_UTC_HOURS * 3_600_000;
      if (end - now.getTime() > DAY) return new Date(end).toISOString();
    }
  }
  return new Date(now.getTime() + SHARE_DEFAULT_DAYS * DAY).toISOString();
}

/** The last day the link works, as YYYY-MM-DD in Brazil time. */
export const shareLastDay = (expiresAt: string): string => {
  const ms = Date.parse(expiresAt);
  return Number.isFinite(ms) ? new Date(ms - 60_000).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }) : expiresAt.slice(0, 10);
};

export const isShareExpired = (expiresAt: string, now: Date = new Date()) => !(Date.parse(expiresAt) > now.getTime());

/** 32 random bytes, URL-safe: 43 characters. */
export function makeShareToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export const isShareToken = (v: string) => /^[A-Za-z0-9_-]{43}$/.test(v);

/* ---------- the public page ---------- */

export interface SharePageData {
  token: string;
  artist: string;
  eventName: string | null;
  /** YYYY-MM-DD */
  date: string | null;
  venue: string | null;
  place: string | null;
  /** Other bands on the same night. */
  bill: string[];
  ticketUrl: string | null;
  files: { id: string; filename: string; contentType: string; size: number }[];
  /** The show's posters the owner chose to share, newest first. */
  posters?: { id: string; width: number | null; height: number | null }[];
  expiresAt: string;
}

export type ShareLang = 'en' | 'pt';
export const shareLang = (acceptLanguage: string | null | undefined): ShareLang =>
  /^\s*pt/i.test(acceptLanguage ?? '') ? 'pt' : 'en';

const WORDS: Record<ShareLang, Record<string, string>> = {
  en: {
    kicker: 'SHARED SHOW', dateTbc: 'Date to be confirmed', alsoOn: 'ALSO ON THE BILL', tickets: 'TICKETS AND FILES',
    openLink: 'Open', ticketLink: 'Ticket link', open: 'Open', expires: 'This private page works until {date}.',
    offlineSaved: 'Saved on this device: it opens without a signal until then.',
    poster: 'Poster', close: 'Close', download: 'Download', zoom: 'Zoom', pdfLoading: 'Opening PDF…', pdfFailed: 'Could not show this PDF here. Use Download instead.',
    pdfPage: 'Page {n} of {total}', pdfFirst: 'Showing the first {n} pages. Use Download for the rest.',
    none: 'Nothing has been added yet.', unavailable: 'This link is not available', unavailableText: 'It may have expired or been turned off. Ask the person who sent it for a new one.',
  },
  pt: {
    kicker: 'SHOW COMPARTILHADO', dateTbc: 'Data a confirmar', alsoOn: 'TAMBÉM NO LINE-UP', tickets: 'INGRESSOS E ARQUIVOS',
    openLink: 'Abrir', ticketLink: 'Link do ingresso', open: 'Abrir', expires: 'Esta página privada funciona até {date}.',
    offlineSaved: 'Salvo neste aparelho: abre sem sinal até lá.',
    poster: 'Pôster', close: 'Fechar', download: 'Baixar', zoom: 'Zoom', pdfLoading: 'Abrindo PDF…', pdfFailed: 'Não deu para mostrar este PDF aqui. Use Baixar.',
    pdfPage: 'Página {n} de {total}', pdfFirst: 'Mostrando as primeiras {n} páginas. Use Baixar para o resto.',
    none: 'Nada foi adicionado ainda.', unavailable: 'Este link não está disponível', unavailableText: 'Ele pode ter expirado ou sido desativado. Peça um novo para quem o enviou.',
  },
};

export const escapeHtml = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

const isHttpUrl = (v: string) => { try { const u = new URL(v); return u.protocol === 'http:' || u.protocol === 'https:'; } catch { return false; } };

/** A YYYY-MM-DD day, written out in full. */
const fmtDay = (day: string, lang: ShareLang, weekday: boolean) => {
  const d = new Date(`${day}T00:00:00Z`);
  if (!Number.isFinite(d.getTime())) return day;
  return d.toLocaleDateString(lang === 'pt' ? 'pt-BR' : 'en-GB', { ...(weekday ? { weekday: 'long' as const } : {}), day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
};
const fmtSize = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

const STYLE = `
:root{color-scheme:dark}*{box-sizing:border-box}
body{margin:0;background:#11110f;color:#eee9dc;font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{position:relative;z-index:1;max-width:560px;margin:0 auto;padding:28px 20px 48px}
.kicker{font:600 11px/1 ui-monospace,monospace;letter-spacing:.14em;color:#a39d90;margin:0 0 14px}
h1{font-size:34px;line-height:1.1;margin:0 0 4px;letter-spacing:-.01em}
.sub{color:#cbc5b7;margin:0 0 18px}
.when{font-size:20px;font-weight:600;margin:0}.where{color:#cbc5b7;margin:2px 0 0}
h2{font:600 11px/1 ui-monospace,monospace;letter-spacing:.14em;color:#a39d90;margin:28px 0 10px}
ul{list-style:none;padding:0;margin:0}li{margin:0 0 12px}
.bill li{margin:0 0 4px}
.card{border:1px solid rgba(238,233,220,.14);background:rgba(27,27,24,.8);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);padding:12px 14px}
.ticket{display:flex;align-items:stretch;padding:0;border:0;background:rgba(27,27,24,.8);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);box-shadow:inset 0 0 0 1px rgba(238,233,220,.14);-webkit-mask:radial-gradient(circle 8px at 72px 0,#0000 97%,#000) top/100% 51% no-repeat,radial-gradient(circle 8px at 72px 100%,#0000 97%,#000) bottom/100% 51% no-repeat;mask:radial-gradient(circle 8px at 72px 0,#0000 97%,#000) top/100% 51% no-repeat,radial-gradient(circle 8px at 72px 100%,#0000 97%,#000) bottom/100% 51% no-repeat}
.ticket .stub{flex:0 0 72px;display:grid;place-items:center;border-right:2px dashed rgba(238,233,220,.26);font:700 13px ui-monospace,monospace;letter-spacing:.14em;color:#c7d63b}
.ticket .info{flex:1;min-width:0;padding:15px 12px}
.ticket .info .name{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ticket .btn{align-self:center;margin:0 14px 0 0;padding:10px 14px}
.card img{display:block;max-width:100%;height:auto;margin:10px 0 0;background:#fff}
a.btn{display:inline-block;margin-top:8px;padding:11px 16px;border:1px solid #eee9dc;color:#11110f;background:#eee9dc;text-decoration:none;font-weight:600}
.name{word-break:break-word}.meta{color:#a39d90;font-size:13px}
.foot{margin-top:34px;color:#a39d90;font-size:13px}
.glow{position:fixed;inset:-12%;z-index:0;background-size:cover;background-position:center;filter:blur(46px) saturate(1.35) brightness(.5);transform:scale(1.15);opacity:.85;pointer-events:none;animation:fade 1.2s ease backwards}
@keyframes fade{from{opacity:0}}
.posters{display:flex;gap:16px;overflow-x:auto;scroll-snap-type:x mandatory;margin:0 -20px 22px;padding:8px 20px 26px;scrollbar-width:none;-webkit-overflow-scrolling:touch}
.posters::-webkit-scrollbar{display:none}
.posters.one{justify-content:center;overflow:visible}
.poster{position:relative;display:block;flex:0 0 min(76%,300px);scroll-snap-align:center;overflow:hidden;border-radius:3px;box-shadow:0 0 0 1px rgba(238,233,220,.16),0 28px 50px -18px rgba(0,0,0,.85),0 10px 24px -8px rgba(0,0,0,.6);transform:perspective(900px) rotateX(var(--rx,0deg)) rotateY(var(--ry,0deg));transition:transform .18s ease-out;animation:rise .85s cubic-bezier(.2,.8,.2,1) backwards;animation-delay:calc(var(--i,0) * 90ms + 80ms);will-change:transform}
.posters.one .poster{flex-basis:min(78%,320px)}
.poster img{display:block;width:100%;height:100%;object-fit:cover;background:#1b1b18}
.poster .sheen{position:absolute;inset:0;pointer-events:none;opacity:0;transition:opacity .25s;background:radial-gradient(circle at var(--mx,50%) var(--my,50%),rgba(255,255,255,.4),transparent 55%);mix-blend-mode:soft-light}
.poster.live .sheen{opacity:1}
.poster:focus-visible{outline:2px solid #eee9dc;outline-offset:4px}
@keyframes rise{from{opacity:0;transform:perspective(900px) translateY(30px) scale(.95) rotateZ(-1.4deg)}}
@media (prefers-reduced-motion:reduce){.poster,.glow{animation:none}.poster{transition:none}}
.pv-center{display:flex;align-items:center;justify-content:center}
.pv-poster{max-width:100%;max-height:calc(100vh - 100px);max-height:calc(100dvh - 100px);object-fit:contain;touch-action:pinch-zoom;box-shadow:0 20px 60px rgba(0,0,0,.7)}
.pv{position:fixed;inset:0;z-index:10;display:flex;flex-direction:column;background:#11110f}
.pv-bar{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid #393832;background:#1b1b18}
.pv-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px}
.pv-btn{padding:8px 12px;border:1px solid #4d4a41;background:none;color:#eee9dc;font:600 14px system-ui,sans-serif;text-decoration:none;cursor:pointer}
.pv-btn[aria-pressed=true]{background:#eee9dc;color:#11110f}
.pv-scroll{flex:1;min-height:0;overflow:auto;padding:12px;-webkit-overflow-scrolling:touch}
.pv-page{display:block;margin:0 auto 12px;background:#fff;max-width:none}
.pv-note{color:#cbc5b7;text-align:center;margin:24px 0}
`;

const shell = (lang: ShareLang, title: string, body: string, script = '', lead = '') =>
  `<!doctype html><html lang="${lang === 'pt' ? 'pt-BR' : 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><title>${escapeHtml(title)}</title><style>${STYLE}</style></head><body>${lead}<main>${body}</main>${script}</body></html>`;

export function renderUnavailablePage(lang: ShareLang): string {
  const w = WORDS[lang];
  return shell(lang, w.unavailable, `<p class="kicker">LIVEWIRE</p><h1>${escapeHtml(w.unavailable)}</h1><p class="sub">${escapeHtml(w.unavailableText)}</p>`);
}

export function renderSharePage(d: SharePageData, lang: ShareLang): string {
  const w = WORDS[lang];
  const when = d.date ? fmtDay(d.date, lang, true) : w.dateTbc;
  const where = [d.venue, d.place].filter(Boolean).join(' · ');
  const base = `/s/${encodeURIComponent(d.token)}/file/`;
  const items: string[] = [];
  if (d.ticketUrl && isHttpUrl(d.ticketUrl)) items.push(`<li class="card ticket"><div class="stub" aria-hidden="true">↗</div><div class="info"><div class="name">${escapeHtml(w.ticketLink)}</div></div><a class="btn" href="${escapeHtml(d.ticketUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(w.openLink)}</a></li>`);
  for (const f of d.files) {
    const href = `${base}${encodeURIComponent(f.id)}`;
    // A PDF opens on this page (the script below draws it); with no script it is still a plain link to the file.
    const isPdf = f.contentType.toLowerCase().startsWith('application/pdf');
    const pdf = isPdf ? ` data-pdf data-title="${escapeHtml(f.filename)}"` : '';
    if (f.contentType.startsWith('image/')) {
      items.push(`<li class="card"><div class="name">${escapeHtml(f.filename)} <span class="meta">· ${escapeHtml(fmtSize(f.size))}</span></div><a href="${escapeHtml(href)}"><img src="${escapeHtml(href)}" alt="${escapeHtml(f.filename)}"></a><a class="btn" href="${escapeHtml(href)}">${escapeHtml(w.open)}</a></li>`);
      continue;
    }
    const kind = isPdf ? 'PDF' : (f.filename.match(/\.([A-Za-z0-9]{1,4})$/)?.[1] ?? 'FILE').toUpperCase();
    items.push(`<li class="card ticket"><div class="stub" aria-hidden="true">${escapeHtml(kind)}</div><div class="info"><div class="name" title="${escapeHtml(f.filename)}">${escapeHtml(f.filename)}</div><div class="meta">${escapeHtml(fmtSize(f.size))}</div></div><a class="btn" href="${escapeHtml(href)}"${pdf}>${escapeHtml(w.open)}</a></li>`);
  }
  // The poster is the top of the page: its own small picture glows behind everything, and it opens full screen on tap.
  const posters = (d.posters ?? []).slice(0, 8);
  const posterBase = `/s/${encodeURIComponent(d.token)}/poster/`;
  const dim = (n: number | null) => (n && n > 0 && n < 100_000 ? Math.round(n) : null);
  const posterTitle = `${w.poster} · ${d.artist}`;
  const hero = posters.length ? `<section class="posters${posters.length === 1 ? ' one' : ''}" aria-label="${escapeHtml(w.poster)}">${posters.map((p, i) => {
    const href = `${posterBase}${encodeURIComponent(p.id)}`;
    const ratio = dim(p.width) && dim(p.height) ? `aspect-ratio:${dim(p.width)} / ${dim(p.height)};` : '';
    return `<a class="poster" style="--i:${i};${ratio}" href="${escapeHtml(href)}" data-poster data-title="${escapeHtml(posterTitle)}"><img src="${escapeHtml(href)}/thumb" alt="${escapeHtml(posterTitle)}" decoding="async"${i === 0 ? '' : ' loading="lazy"'}><i class="sheen" aria-hidden="true"></i></a>`;
  }).join('')}</section>` : '';
  const lead = posters.length ? `<div class="glow" aria-hidden="true" style="background-image:url(${escapeHtml(`${posterBase}${encodeURIComponent(posters[0].id)}/thumb`)})"></div>` : '';
  const body = `${hero}<p class="kicker">${escapeHtml(w.kicker)}</p>
<h1>${escapeHtml(d.artist)}</h1>${d.eventName ? `<p class="sub">${escapeHtml(d.eventName)}</p>` : ''}
<p class="when">${escapeHtml(when)}</p>${where ? `<p class="where">${escapeHtml(where)}</p>` : ''}
${d.bill.length ? `<h2>${escapeHtml(w.alsoOn)}</h2><ul class="bill">${d.bill.map(n => `<li>${escapeHtml(n)}</li>`).join('')}</ul>` : ''}
<h2>${escapeHtml(w.tickets)}</h2>${items.length ? `<ul>${items.join('')}</ul>` : `<p class="meta">${escapeHtml(w.none)}</p>`}
<p class="foot">${escapeHtml(w.expires.replace('{date}', fmtDay(shareLastDay(d.expiresAt), lang, false)))}</p>
<p class="foot" id="offline-note" hidden>${escapeHtml(w.offlineSaved)}</p>${posters.length || d.files.some(f => f.contentType.toLowerCase().startsWith('application/pdf')) ? `
<div id="share-words" hidden data-close="${escapeHtml(w.close)}" data-download="${escapeHtml(w.download)}" data-zoom="${escapeHtml(w.zoom)}" data-loading="${escapeHtml(w.pdfLoading)}" data-failed="${escapeHtml(w.pdfFailed)}" data-page="${escapeHtml(w.pdfPage)}" data-first="${escapeHtml(w.pdfFirst)}"></div>` : ''}`;
  // The one script on the page keeps it (and its files) on the visitor's device for offline use.
  return shell(lang, `${d.artist} · LIVEWIRE`, body, '<script src="/s/offline.js" defer></script>', lead);
}
