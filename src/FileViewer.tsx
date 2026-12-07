import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, X, ZoomIn } from 'lucide-react';
import { t } from './i18n';
import type { Attachment } from './types';
import { useDialogLayer } from './components';

// Only fetched when a PDF is opened: pdf.js is a big library.
const PdfPages = lazy(() => import('./PdfPages').then(m => ({ default: m.PdfPages })));

export const isPdf = (a: Attachment) => a.content_type === 'application/pdf';
export const fileUrl = (a: Attachment) => `/api/attachments/${a.id}/download`;

/** Opens an attached ticket or file inside the app: images fit the screen (tap to zoom), PDFs show in a frame. */
export function FileViewer({ files, startId, onClose }: { files: Attachment[]; startId: string; onClose: () => void }) {
  const [index, setIndex] = useState(() => Math.max(0, files.findIndex(f => f.id === startId)));
  const [zoom, setZoom] = useState(false);
  const isTop = useDialogLayer();
  const closeRef = useRef<HTMLButtonElement>(null);
  const count = files.length;
  const safe = Math.min(index, Math.max(0, count - 1));
  const file = files[safe];
  const go = (d: number) => { if (count > 1) { setZoom(false); setIndex((safe + d + count) % count); } };
  const live = useRef({ go, onClose, zoom });
  live.current = { go, onClose, zoom };

  useEffect(() => { if (!count) onClose(); }, [count]); // eslint-disable-line react-hooks/exhaustive-deps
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

  if (!file) return null;
  const pdf = isPdf(file);
  const kind = pdf ? 'PDF' : file.content_type.replace('image/', '').toUpperCase().replace('JPEG', 'JPG');
  return <div className={`lightbox file-viewer${zoom ? ' zoomed' : ''}`} role="dialog" aria-modal="true" aria-label={file.filename}>
    <div className="lightbox-top">
      <span className="lightbox-count">{safe + 1} / {count}</span>
      <button ref={closeRef} type="button" className="icon-button" onClick={onClose} aria-label={t('Close file')}><X size={18}/></button>
    </div>
    <div className="lightbox-stage">
      {count > 1 && <button type="button" className="lightbox-nav prev" onClick={() => go(-1)} aria-label={t('Previous file')}><ChevronLeft size={26}/></button>}
      {pdf
        ? <Suspense fallback={<p className="file-pdf-note">{t('Opening PDF…')}</p>}><PdfPages key={file.id} url={fileUrl(file)} title={file.filename} zoom={zoom}/></Suspense>
        : <div className="lightbox-art" key={file.id}>
            <img className="lightbox-full ready" src={fileUrl(file)} alt={file.filename} draggable={false} onClick={() => setZoom(z => !z)}/>
          </div>}
      {count > 1 && <button type="button" className="lightbox-nav next" onClick={() => go(1)} aria-label={t('Next file')}><ChevronRight size={26}/></button>}
    </div>
    <div className="lightbox-cap">
      <div>
        <strong className="file-title">{file.filename}</strong>
        <small>{kind} · {file.size >= 1048576 ? `${(file.size / 1048576).toFixed(1)} ${t('MB')}` : `${Math.round(file.size / 1024)} ${t('KB')}`}</small>
      </div>
      <div className="lightbox-actions">
        <button type="button" className="ghost-button" onClick={() => setZoom(z => !z)}><ZoomIn size={14}/> {zoom ? t('Fit') : t('Zoom')}</button>
        <a className="ghost-button" href={fileUrl(file)} target="_blank" rel="noreferrer"><ExternalLink size={14}/> {t('Open in new tab')}</a>
      </div>
    </div>
  </div>;
}
