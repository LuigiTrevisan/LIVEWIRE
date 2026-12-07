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
  expiresAt: string;
}

export type ShareLang = 'en' | 'pt';
export const shareLang = (acceptLanguage: string | null | undefined): ShareLang =>
  /^\s*pt/i.test(acceptLanguage ?? '') ? 'pt' : 'en';

const WORDS: Record<ShareLang, Record<string, string>> = {
  en: {
    kicker: 'SHARED SHOW', dateTbc: 'Date to be confirmed', alsoOn: 'ALSO ON THE BILL', tickets: 'TICKETS AND FILES',
    openLink: 'Open the ticket link', open: 'Open', expires: 'This private page works until {date}.',
    offlineSaved: 'Saved on this device: it opens without a signal until then.',
    close: 'Close', download: 'Download', zoom: 'Zoom', pdfLoading: 'Opening PDF…', pdfFailed: 'Could not show this PDF here. Use Download instead.',
    pdfPage: 'Page {n} of {total}', pdfFirst: 'Showing the first {n} pages. Use Download for the rest.',
    none: 'Nothing has been added yet.', unavailable: 'This link is not available', unavailableText: 'It may have expired or been turned off. Ask the person who sent it for a new one.',
  },
  pt: {
    kicker: 'SHOW COMPARTILHADO', dateTbc: 'Data a confirmar', alsoOn: 'TAMBÉM NO LINE-UP', tickets: 'INGRESSOS E ARQUIVOS',
    openLink: 'Abrir o link do ingresso', open: 'Abrir', expires: 'Esta página privada funciona até {date}.',
    offlineSaved: 'Salvo neste aparelho: abre sem sinal até lá.',
    close: 'Fechar', download: 'Baixar', zoom: 'Zoom', pdfLoading: 'Abrindo PDF…', pdfFailed: 'Não deu para mostrar este PDF aqui. Use Baixar.',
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
main{max-width:560px;margin:0 auto;padding:28px 20px 48px}
.kicker{font:600 11px/1 ui-monospace,monospace;letter-spacing:.14em;color:#a39d90;margin:0 0 14px}
h1{font-size:34px;line-height:1.1;margin:0 0 4px;letter-spacing:-.01em}
.sub{color:#cbc5b7;margin:0 0 18px}
.when{font-size:20px;font-weight:600;margin:0}.where{color:#cbc5b7;margin:2px 0 0}
h2{font:600 11px/1 ui-monospace,monospace;letter-spacing:.14em;color:#a39d90;margin:28px 0 10px}
ul{list-style:none;padding:0;margin:0}li{margin:0 0 12px}
.bill li{margin:0 0 4px}
.card{border:1px solid #393832;background:#1b1b18;padding:12px 14px}
.card img{display:block;max-width:100%;height:auto;margin:10px 0 0;background:#fff}
a.btn{display:inline-block;margin-top:8px;padding:11px 16px;border:1px solid #eee9dc;color:#11110f;background:#eee9dc;text-decoration:none;font-weight:600}
.name{word-break:break-word}.meta{color:#a39d90;font-size:13px}
.foot{margin-top:34px;color:#a39d90;font-size:13px}
.pv{position:fixed;inset:0;z-index:10;display:flex;flex-direction:column;background:#11110f}
.pv-bar{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid #393832;background:#1b1b18}
.pv-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px}
.pv-btn{padding:8px 12px;border:1px solid #4d4a41;background:none;color:#eee9dc;font:600 14px system-ui,sans-serif;text-decoration:none;cursor:pointer}
.pv-btn[aria-pressed=true]{background:#eee9dc;color:#11110f}
.pv-scroll{flex:1;overflow:auto;padding:12px;-webkit-overflow-scrolling:touch}
.pv-page{display:block;margin:0 auto 12px;background:#fff;max-width:none}
.pv-note{color:#cbc5b7;text-align:center;margin:24px 0}
`;

const shell = (lang: ShareLang, title: string, body: string, script = '') =>
  `<!doctype html><html lang="${lang === 'pt' ? 'pt-BR' : 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><title>${escapeHtml(title)}</title><style>${STYLE}</style></head><body><main>${body}</main>${script}</body></html>`;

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
  if (d.ticketUrl && isHttpUrl(d.ticketUrl)) items.push(`<li class="card"><a class="btn" href="${escapeHtml(d.ticketUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(w.openLink)}</a></li>`);
  for (const f of d.files) {
    const href = `${base}${encodeURIComponent(f.id)}`;
    const img = f.contentType.startsWith('image/') ? `<a href="${escapeHtml(href)}"><img src="${escapeHtml(href)}" alt="${escapeHtml(f.filename)}"></a>` : '';
    // A PDF opens on this page (the script below draws it); with no script it is still a plain link to the file.
    const pdf = f.contentType.toLowerCase().startsWith('application/pdf') ? ` data-pdf data-title="${escapeHtml(f.filename)}"` : '';
    items.push(`<li class="card"><div class="name">${escapeHtml(f.filename)} <span class="meta">· ${escapeHtml(fmtSize(f.size))}</span></div>${img}<a class="btn" href="${escapeHtml(href)}"${pdf}>${escapeHtml(w.open)}</a></li>`);
  }
  const body = `<p class="kicker">${escapeHtml(w.kicker)}</p>
<h1>${escapeHtml(d.artist)}</h1>${d.eventName ? `<p class="sub">${escapeHtml(d.eventName)}</p>` : ''}
<p class="when">${escapeHtml(when)}</p>${where ? `<p class="where">${escapeHtml(where)}</p>` : ''}
${d.bill.length ? `<h2>${escapeHtml(w.alsoOn)}</h2><ul class="bill">${d.bill.map(n => `<li>${escapeHtml(n)}</li>`).join('')}</ul>` : ''}
<h2>${escapeHtml(w.tickets)}</h2>${items.length ? `<ul>${items.join('')}</ul>` : `<p class="meta">${escapeHtml(w.none)}</p>`}
<p class="foot">${escapeHtml(w.expires.replace('{date}', fmtDay(shareLastDay(d.expiresAt), lang, false)))}</p>
<p class="foot" id="offline-note" hidden>${escapeHtml(w.offlineSaved)}</p>${d.files.some(f => f.contentType.toLowerCase().startsWith('application/pdf')) ? `
<div id="pdf-words" hidden data-close="${escapeHtml(w.close)}" data-download="${escapeHtml(w.download)}" data-zoom="${escapeHtml(w.zoom)}" data-loading="${escapeHtml(w.pdfLoading)}" data-failed="${escapeHtml(w.pdfFailed)}" data-page="${escapeHtml(w.pdfPage)}" data-first="${escapeHtml(w.pdfFirst)}"></div>` : ''}`;
  // The one script on the page keeps it (and its files) on the visitor's device for offline use.
  return shell(lang, `${d.artist} · LIVEWIRE`, body, '<script src="/s/offline.js" defer></script>');
}
