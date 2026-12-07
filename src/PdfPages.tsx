import { useEffect, useRef, useState } from 'react';
import { t } from './i18n';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';

/** Enough for a ticket or a receipt; keeps a huge file from filling a phone's memory. */
const MAX_PAGES = 40;
/** A canvas bigger than this (pixels) is where phones start dropping it. */
const MAX_PIXELS = 12_000_000;

type PdfJs = typeof import('pdfjs-dist');
let pdfjs: Promise<PdfJs> | null = null;
/** pdf.js is large, so it is only fetched the first time a PDF is opened. */
const loadPdfJs = () => (pdfjs ??= (async () => {
  const [lib, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  lib.GlobalWorkerOptions.workerSrc = worker.default;
  return lib;
})().catch(err => { pdfjs = null; throw err; }));

/**
 * A PDF drawn inside the app, page after page. Phones such as Android Chrome have no built-in PDF
 * viewer, so a plain frame there turns into a download button that leaves the app.
 */
export function PdfPages({ url, title, zoom }: { url: string; title: string; zoom: boolean }) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [failed, setFailed] = useState(false);
  const [width, setWidth] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const canvases = useRef<(HTMLCanvasElement | null)[]>([]);

  // Load the file.
  useEffect(() => {
    let cancelled = false;
    let task: PDFDocumentLoadingTask | null = null;
    setDoc(null); setFailed(false);
    (async () => {
      try {
        const [lib, res] = await Promise.all([loadPdfJs(), fetch(url, { credentials: 'same-origin' })]);
        if (!res.ok) throw new Error(String(res.status));
        const data = new Uint8Array(await res.arrayBuffer());
        task = lib.getDocument({ data });
        const loaded = await task.promise;
        if (cancelled) { void task.destroy(); return; }
        setDoc(loaded);
      } catch { if (!cancelled) setFailed(true); }
    })();
    return () => { cancelled = true; if (task) void task.destroy(); };
  }, [url]);

  // Follow the width of the screen (turning a phone, resizing a window).
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setWidth(Math.floor(el.clientWidth));
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pages = doc ? Math.min(doc.numPages, MAX_PAGES) : 0;
  useEffect(() => {
    if (!doc || !width) return;
    let cancelled = false;
    const tasks: RenderTask[] = [];
    (async () => {
      for (let n = 1; n <= pages; n++) {
        if (cancelled) return;
        try {
          const page = await doc.getPage(n);
          const canvas = canvases.current[n - 1];
          if (cancelled || !canvas) return;
          const natural = page.getViewport({ scale: 1 });
          const cssWidth = zoom ? width * 2 : width;
          const cssScale = cssWidth / natural.width;
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const fit = Math.sqrt(MAX_PIXELS / (natural.width * natural.height * cssScale * cssScale));
          const out = Math.min(dpr, fit);
          const viewport = page.getViewport({ scale: cssScale * out });
          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          canvas.style.width = `${Math.floor(cssWidth)}px`;
          canvas.style.height = `${Math.floor(viewport.height / out)}px`;
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('canvas');
          const task = page.render({ canvas, canvasContext: ctx, viewport });
          tasks.push(task);
          await task.promise;
          canvas.dataset.ready = '1';
        } catch (err) {
          if ((err as { name?: string })?.name === 'RenderingCancelledException') return;
          if (!cancelled) setFailed(true);
          return;
        }
      }
    })();
    return () => { cancelled = true; tasks.forEach(task => task.cancel()); };
  }, [doc, width, zoom, pages]);

  return <div className="file-pdf-scroll" ref={box} role="document" aria-label={title}>
    {failed
      ? <p className="file-pdf-note" role="alert">{t('Could not show this PDF here. Open it in a new tab.')}</p>
      : !doc
        ? <p className="file-pdf-note">{t('Opening PDF…')}</p>
        : <>
          {Array.from({ length: pages }, (_, i) => <canvas key={i} className="file-pdf-page" ref={el => { canvases.current[i] = el; }} aria-label={t('Page {n} of {total}', { n: i + 1, total: doc.numPages })}/>)}
          {doc.numPages > MAX_PAGES && <p className="file-pdf-note">{t('Showing the first {n} pages. Open it in a new tab for the rest.', { n: MAX_PAGES })}</p>}
        </>}
  </div>;
}
