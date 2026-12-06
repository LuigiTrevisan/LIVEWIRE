import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { t, tn } from './i18n';
import { ChevronLeft, ChevronRight, ImagePlus, Images, Trash2, X, ZoomIn } from 'lucide-react';
import type { Attachment, ConcertEvent } from './types';
import { api } from './api';
import { Combobox, FilterChips, Modal, useDialogLayer } from './components';
import { fmtDate, norm } from './format';
import { checkPoster } from './images';
import { aspectOf, justifyRows } from './posterLayout';

/* ---------- data ---------- */

export interface PosterItem {
  att: Attachment;
  event?: ConcertEvent;
  /** Tour or event name, or the band when there is none. */
  title: string;
  band: string;
  /** Date and place, for the caption. */
  sub: string;
  year: string;
}

const placeOf = (e?: ConcertEvent) => [e?.venue, e?.city].filter(Boolean).join(' · ');

export function buildPosterItems(attachments: Attachment[], events: ConcertEvent[], nameOf: (e: ConcertEvent) => string): PosterItem[] {
  const byId = new Map(events.map(e => [e.id, e]));
  return attachments.filter(a => a.kind === 'poster').map(att => {
    const event = byId.get(att.event_id);
    const band = event ? nameOf(event) : t('Unknown band');
    return {
      att, event, band,
      title: event?.event_name || band,
      sub: [fmtDate(event?.event_date, t('Date not logged')), placeOf(event)].filter(Boolean).join(' · '),
      year: event?.event_date?.slice(0, 4) ?? 'Undated',
    };
  }).sort((a, b) => (b.event?.event_date ?? '').localeCompare(a.event?.event_date ?? '') || a.band.localeCompare(b.band));
}

/** The URL to show an uploaded image from: straight from the API, or from this device in demo mode. */
export function useImageUrl(att: Attachment | undefined, variant: 'thumb' | 'full'): string | undefined {
  const isLocal = Boolean(att?.key.startsWith('local-'));
  const [local, setLocal] = useState<string>();
  useEffect(() => {
    if (!att || !isLocal) { setLocal(undefined); return; }
    let url: string | undefined;
    let live = true;
    void api.attachmentBlob(att, variant).then(blob => { if (live && blob) { url = URL.createObjectURL(blob); setLocal(url); } });
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [att?.id, variant, isLocal]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!att) return undefined;
  return isLocal ? local : `/api/attachments/${att.id}/${variant === 'thumb' ? 'thumb' : 'download'}`;
}

const ratioOf = (a: Attachment) => (a.width && a.height ? `${a.width} / ${a.height}` : '3 / 4');

export function PosterImage({ att, alt, variant = 'thumb', className }: { att: Attachment; alt: string; variant?: 'thumb' | 'full'; className?: string }) {
  const src = useImageUrl(att, variant);
  return <span className={`poster-frame${className ? ` ${className}` : ''}`} style={{ aspectRatio: ratioOf(att) }}>
    {src && <img src={src} alt={alt} loading="lazy" decoding="async"/>}
  </span>;
}

/* ---------- the collection page ---------- */

/** The wall's width and whether the screen is a phone, kept up to date as the window changes. */
function useWall(ref: React.RefObject<HTMLElement | null>): { width: number; narrow: boolean } {
  const read = () => ({ width: ref.current?.clientWidth || (typeof window !== 'undefined' ? Math.max(280, window.innerWidth - 32) : 358), narrow: typeof window !== 'undefined' && window.innerWidth <= 760 });
  const [wall, setWall] = useState(read);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const measure = () => setWall(w => { const n = read(); return n.width === w.width && n.narrow === w.narrow ? w : n; });
    measure();
    const ro = new ResizeObserver(measure); ro.observe(el);
    return () => ro.disconnect();
  }, [ref]); // eslint-disable-line react-hooks/exhaustive-deps
  return wall;
}

export function PostersPage({ items, hasShows, onOpen, onAdd }: {
  items: PosterItem[];
  hasShows: boolean;
  onOpen: (visible: PosterItem[], item: PosterItem) => void;
  onAdd: () => void;
}) {
  const [year, setYear] = useState('all');
  const [query, setQuery] = useState('');
  const years = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of items) m.set(i.year, (m.get(i.year) ?? 0) + 1);
    return [...m.entries()];
  }, [items]);
  const visible = useMemo(() => {
    const q = norm(query);
    return items.filter(i => (year === 'all' || i.year === year) && (!q || norm(`${i.title} ${i.band} ${i.sub}`).includes(q)));
  }, [items, year, query]);
  const shows = new Set(items.map(i => i.att.event_id)).size;
  const wallRef = useRef<HTMLDivElement>(null);
  const { width, narrow } = useWall(wallRef);
  const gap = narrow ? 12 : 18, target = narrow ? 300 : 380;
  const rows = useMemo(() => justifyRows(visible, i => aspectOf(i.att), width, gap, target), [visible, width, gap, target]);

  return <section className="page">
    <div className="page-heading">
      <div><p className="page-kicker">{tn(items.length, '{n} poster', '{n} posters')} · {tn(shows, '{n} show', '{n} shows')}</p><h1>{t('The posters')}</h1></div>
      <button className="primary-button" onClick={onAdd} disabled={!hasShows}><ImagePlus size={16}/> {t('Add poster')}</button>
    </div>
    {items.length === 0 ? <div className="poster-empty">
      <Images size={28}/>
      <h2>{t('No posters yet')}</h2>
      <p>{hasShows
        ? t('Add the poster or banner of a show and it hangs here at full quality. Originals are kept untouched.')
        : t('Log a show first, then add its poster here.')}</p>
      {hasShows && <button className="primary-button" onClick={onAdd}><ImagePlus size={16}/> {t('Add your first poster')}</button>}
    </div> : <>
      {years.length > 1 && <FilterChips label={t('Filter by year')} value={year} onChange={setYear} options={[
        { value: 'all', label: t('All'), count: items.length },
        ...years.map(([y, n]) => ({ value: y, label: y, count: n })),
      ]}/>}
      {items.length > 8 && <label className="search-box"><input value={query} onChange={e => setQuery(e.target.value)} placeholder={t('Find a poster by band, tour or venue…')} aria-label={t('Search posters')} type="search"/></label>}
      <div className="poster-wall" ref={wallRef} style={{ gap }}>
        {rows.map((row, r) => <ul className="poster-line" key={r} style={{ gap }}>
          {row.items.map(i => {
            const ratio = Math.max(0.2, aspectOf(i.att));
            // Posters in a full row grow in proportion to their shape, which gives them all the same height.
            return <li key={i.att.id} style={row.full ? { flex: `${ratio} ${ratio} 0` } : { flex: `0 1 ${Math.round(ratio * target)}px` }}>
              <button className="poster-card" onClick={() => onOpen(visible, i)} aria-label={t('{title}, {sub}. Open poster', { title: i.title, sub: i.sub })}>
                <PosterImage att={i.att} alt=""/>
                <span className="poster-stamp">{i.event?.event_date ? i.event.event_date.slice(0, 4) : '----'}</span>
                <span className="poster-cap"><strong>{i.title}</strong><small>{i.title !== i.band ? `${i.band} · ` : ''}{i.sub}</small></span>
              </button>
            </li>;
          })}
        </ul>)}
      </div>
      {visible.length === 0 && <p className="empty-state">{t('No posters match.')}</p>}
    </>}
  </section>;
}

/* ---------- the strip on The Wall ---------- */

export function PosterStrip({ items, onOpen, onAll }: { items: PosterItem[]; onOpen: (item: PosterItem) => void; onAll: () => void }) {
  if (!items.length) return null;
  return <section className="content-section">
    <div className="section-title"><h2>{t('The collection')}</h2><button className="plain-link" onClick={onAll}>{t('All posters')} <ChevronRight size={14}/></button></div>
    <ul className="poster-strip">
      {items.slice(0, 10).map(i => <li key={i.att.id}>
        <button className="poster-mini" onClick={() => onOpen(i)} aria-label={t('{title}, {sub}. Open poster', { title: i.title, sub: i.sub })}>
          <PosterImage att={i.att} alt=""/>
          <span className="poster-stamp">{i.event?.event_date ? fmtDate(i.event.event_date) : t('No date')}</span>
        </button>
      </li>)}
    </ul>
  </section>;
}

/* ---------- full-screen viewer ---------- */

export function Lightbox({ items, startId, onClose, onOpenShow, onDelete }: {
  items: PosterItem[];
  startId: string;
  onClose: () => void;
  onOpenShow: (e: ConcertEvent) => void;
  onDelete: (att: Attachment) => void;
}) {
  const [index, setIndex] = useState(() => Math.max(0, items.findIndex(i => i.att.id === startId)));
  const [zoom, setZoom] = useState(false);
  const [loaded, setLoaded] = useState<string | null>(null);
  const isTop = useDialogLayer();
  const closeRef = useRef<HTMLButtonElement>(null);
  const swipe = useRef<number | null>(null);
  const safe = Math.min(index, Math.max(0, items.length - 1));
  const item = items[safe];
  const count = items.length;
  const go = (d: number) => { if (count > 1) { setZoom(false); setIndex((safe + d + count) % count); } };
  const live = useRef({ go, onClose, zoom });
  live.current = { go, onClose, zoom };

  useEffect(() => { if (!items.length) onClose(); }, [items.length]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (!isTop()) return;
      const l = live.current;
      if (e.key === 'Escape') { e.preventDefault(); if (l.zoom) setZoom(false); else l.onClose(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); l.go(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); l.go(-1); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('keydown', onKey, true); document.body.style.overflow = overflow; previous?.focus?.({ preventScroll: true }); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const thumb = useImageUrl(item?.att, 'thumb');
  const full = useImageUrl(item?.att, 'full');
  const ready = loaded === item?.att.id;
  // Warm up the neighbours so paging feels instant.
  useEffect(() => {
    if (count < 2 || item?.att.key.startsWith('local-')) return;
    for (const d of [1, -1]) { const n = items[(safe + d + count) % count]; if (n) new Image().src = `/api/attachments/${n.att.id}/download`; }
  }, [safe, count]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!item) return null;
  const a = item.att;
  const fmt = a.content_type.replace('image/', '').toUpperCase().replace('JPEG', 'JPG');
  return <div className={`lightbox${zoom ? ' zoomed' : ''}`} role="dialog" aria-modal="true" aria-label={t('{title} poster', { title: item.title })}>
    <div className="lightbox-top">
      <span className="lightbox-count">{safe + 1} / {count}</span>
      <button ref={closeRef} type="button" className="icon-button" onClick={onClose} aria-label={t('Close poster')}><X size={18}/></button>
    </div>
    <div className="lightbox-stage"
      onPointerDown={e => { swipe.current = e.clientX; }}
      onPointerUp={e => { const s = swipe.current; swipe.current = null; if (s !== null && !zoom && Math.abs(e.clientX - s) > 60) go(e.clientX < s ? 1 : -1); }}>
      {count > 1 && <button type="button" className="lightbox-nav prev" onClick={() => go(-1)} aria-label={t('Previous poster')}><ChevronLeft size={26}/></button>}
      <div className="lightbox-art" key={a.id}>
        {thumb && <img className="lightbox-thumb" src={thumb} alt="" aria-hidden="true"/>}
        {full && <img className={`lightbox-full${ready ? ' ready' : ''}`} src={full} alt={t('{title} poster', { title: item.title })} draggable={false}
          onLoad={() => setLoaded(a.id)} onClick={() => setZoom(z => !z)}/>}
      </div>
      {count > 1 && <button type="button" className="lightbox-nav next" onClick={() => go(1)} aria-label={t('Next poster')}><ChevronRight size={26}/></button>}
    </div>
    <div className="lightbox-cap">
      <div>
        <strong>{item.title}</strong>
        <span>{item.title !== item.band ? `${item.band} · ` : ''}{item.sub}</span>
        <small>{t('Original ·')} {a.width && a.height ? `${a.width} × ${a.height} · ` : ''}{(a.size / 1048576).toFixed(1)} {t('MB ·')} {fmt}</small>
      </div>
      <div className="lightbox-actions">
        <button type="button" className="ghost-button" onClick={() => setZoom(z => !z)}><ZoomIn size={14}/> {zoom ? t('Fit') : t('Zoom')}</button>
        {item.event && <button type="button" className="ghost-button" onClick={() => onOpenShow(item.event!)}>{t('Open show')}</button>}
        <button type="button" className="ghost-button danger" onClick={() => onDelete(a)}><Trash2 size={14}/> {t('Remove')}</button>
      </div>
    </div>
  </div>;
}

/* ---------- add a poster ---------- */

export function AddPosterModal({ events, nameOf, eventId, busy, onClose, onSubmit }: {
  events: ConcertEvent[];
  nameOf: (e: ConcertEvent) => string;
  eventId?: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (eventId: string, file: File) => Promise<void>;
}) {
  const labelFor = (e: ConcertEvent) => [nameOf(e), fmtDate(e.event_date, t('No date')), e.event_name || e.venue].filter(Boolean).join(' · ');
  const options = useMemo(() => {
    const sorted = [...events].sort((a, b) => (b.event_date ?? '').localeCompare(a.event_date ?? '') || nameOf(a).localeCompare(nameOf(b)));
    const seen = new Map<string, number>();
    return sorted.map(e => { const base = labelFor(e); const n = (seen.get(base) ?? 0) + 1; seen.set(base, n); return { id: e.id, label: n > 1 ? `${base} (${n})` : base }; });
  }, [events]); // eslint-disable-line react-hooks/exhaustive-deps
  const [chosen, setChosen] = useState(eventId ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string>();
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);

  useEffect(() => {
    if (!file) { setPreview(undefined); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const pick = (f: File | undefined) => {
    if (!f) return;
    const problem = checkPoster(f);
    setError(problem ?? '');
    setFile(problem ? null : f);
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chosen) { setError(t('Choose which show this poster is from.')); return; }
    if (!file) { setError(t('Choose an image to upload.')); return; }
    setError('');
    try { await onSubmit(chosen, file); } catch (err) { setError(err instanceof Error ? err.message : t('Upload failed.')); }
  };

  return <Modal title={t('Add poster')} kicker={t('THE POSTERS')} onClose={onClose}>
    <form className="modal-form" onSubmit={e => { void submit(e); }} noValidate>
      <h2 className="modal-title">{t('Add poster')}</h2>
      <p className="modal-sub">{t('JPG, PNG or WebP, up to 40 MB. The original is stored untouched.')}</p>
      <fieldset className="form-section">
        <legend>{t('The poster')}</legend>
        <div className="form-label">
          <label htmlFor="poster-show">{t('Show')}</label>
          <Combobox id="poster-show" value={options.find(o => o.id === chosen)?.label ?? ''} options={options.map(o => o.label)} placeholder={t('Search by band, date or tour…')}
            onChange={label => setChosen(options.find(o => o.label === label)?.id ?? '')}/>
        </div>
        <label className={`drop-zone${over ? ' over' : ''}${preview ? ' has-image' : ''}`}
          onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={e => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files?.[0]); }}>
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => { pick(e.target.files?.[0]); e.target.value = ''; }}/>
          {preview ? <img src={preview} alt={t('Selected poster preview')}/> : <span className="drop-hint"><ImagePlus size={26}/><b>{t('Choose an image')}</b><small>{t('or drop it here')}</small></span>}
        </label>
        {file && <small className="hint">{file.name} · {(file.size / 1048576).toFixed(1)} {t('MB')}</small>}
      </fieldset>
      <div className="form-actions">
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary-button full" type="submit" disabled={busy}>{busy ? t('Uploading…') : <><ImagePlus size={16}/> {t('Add to the collection')}</>}</button>
      </div>
    </form>
  </Modal>;
}
