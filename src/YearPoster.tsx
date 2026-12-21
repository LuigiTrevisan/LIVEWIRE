import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Share2 } from 'lucide-react';
import { Modal } from './components';
import { posterTokens } from './posterPalette';
import { t, tn } from './i18n';
import { CARRIED, packTier, posterYears, yearPoster, type YearPosterData } from './yearPoster';
import type { Album, Artist, ConcertEvent } from './types';

const W = 1080, H = 1350, PAD = 76;
const DISPLAY = '"Barlow Condensed", Impact, sans-serif';
const MONO = '"IBM Plex Mono", ui-monospace, monospace';

interface Ink { ground: string; accent: string; text: string; dim: string; muted: string; rule: string }

/** The year's best-rated poster gives the colours; without one, the theme you are using. */
function inkFor(data: YearPosterData): Ink {
  if (data.palette) {
    const tk = posterTokens(data.palette);
    return { ground: tk['--black'], accent: tk['--accent-text'], text: tk['--bone'], dim: tk['--bone-dim'], muted: tk['--muted'], rule: tk['--rule'] };
  }
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return { ground: v('--black', '#0d0f14'), accent: v('--accent-text', '#ff7a92'), text: v('--bone', '#e9edf3'), dim: v('--bone-dim', '#c3cad6'), muted: v('--muted', '#939cad'), rule: v('--rule', '#2b313d') };
}

const upper = (s: string) => s.toLocaleUpperCase('pt-BR');

/** Draws the poster. Everything is laid out at a scale, which shrinks until the lineup clears the small print. */
function draw(ctx: CanvasRenderingContext2D, data: YearPosterData) {
  const ink = inkFor(data);
  const width = W - PAD * 2;
  const font = (weight: number, size: number, family: string) => `${weight} ${size}px ${family}`;
  const measureWith = (weight: number, family: string, spacing = 0) => (text: string, size: number) => {
    ctx.font = font(weight, size, family);
    ctx.letterSpacing = `${spacing * size}px`;
    return ctx.measureText(text).width;
  };
  const display = measureWith(900, DISPLAY);
  const venueFace = measureWith(700, DISPLAY, 0.02);

  // The small print at the bottom first, so the lineup knows where it has to stop.
  const fine = 17, fineLine = 24;
  const shelfText = data.shelf.length ? `${upper(t('On the shelf'))} · ${data.shelf.join(' · ')}` : '';
  const fineLines: string[] = [];
  if (shelfText) {
    ctx.font = font(500, fine, MONO); ctx.letterSpacing = '0px';
    let line = '';
    for (const word of shelfText.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width > width && line) { fineLines.push(line); line = word; } else line = next;
    }
    if (line) fineLines.push(line);
    if (fineLines.length > 6) {
      const shown = fineLines.slice(0, 6).join(' ');
      const left = data.shelf.filter(s => !shown.includes(s)).length;
      fineLines.length = 6;
      fineLines[5] = `${fineLines[5].replace(/\s*·?\s*\S*$/, '')} · ${t('and {n} more', { n: left })}`;
    }
  }
  const bottom = H - PAD - fineLines.length * fineLine - (fineLines.length ? 28 : 0);

  const layout = (scale: number) => {
    // Each tier stays clearly smaller than the one above, however much the one above had to shrink to fit.
    const t1 = packTier(data.tiers[0].map(upper), width, Math.round(150 * scale), 4, 0.55, display, 30);
    const t2 = packTier(data.tiers[1].map(upper), width, Math.round(Math.min(78 * scale, (data.tiers[0].length ? t1.size : 130) * 0.62)), 4, 0.55, display, 22);
    const t3 = packTier(data.tiers[2].map(upper), width, Math.round(Math.min(48 * scale, (data.tiers[1].length ? t2.size : 80) * 0.66)), 6, 0.55, display, 16);
    const tiers = [t1, t2, t3];
    // The stages stay small print's bigger sibling: the bands are the poster.
    const stages = packTier(data.stages.map(upper), width, Math.round(Math.min(34 * scale, 36)), 3, 0.9, venueFace, 16);
    const yearSize = Math.min(300, Math.round(300 * scale), Math.floor(300 * width / display(String(data.year), 300)));
    let h = 40 + yearSize * 0.8 + 44;
    for (const tier of tiers) if (tier.lines.length) h += tier.lines.length * tier.size * 0.95 + 26;
    if (stages.lines.length) h += 30 + stages.lines.length * stages.size * 1.05 + 10;
    return { tiers, stages, yearSize, h };
  };
  // The largest scale that clears the small print: a short year gets big type rather than empty space.
  let scale = 1.7, plan = layout(scale);
  while (PAD + plan.h > bottom && scale > 0.45) { scale *= 0.95; plan = layout(scale); }
  const spare = Math.max(0, bottom - (PAD + plan.h));

  ctx.fillStyle = ink.ground;
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'alphabetic';

  // Top: where and how many nights, then the year.
  let y = PAD + 22;
  ctx.font = font(500, 22, MONO); ctx.letterSpacing = '4px'; ctx.fillStyle = ink.muted;
  ctx.textAlign = 'left';
  if (data.city) ctx.fillText(upper(data.city), PAD, y);
  ctx.textAlign = 'right';
  ctx.fillText(upper(tn(data.nights, '{n} night', '{n} nights')), W - PAD, y);
  y += 18 + plan.yearSize * 0.8;
  ctx.textAlign = 'center';
  ctx.font = font(900, plan.yearSize, DISPLAY); ctx.letterSpacing = '0px'; ctx.fillStyle = ink.accent;
  ctx.fillText(String(data.year), W / 2, y);
  y += 26;
  ctx.fillStyle = ink.rule; ctx.fillRect(PAD, y, width, 2);
  // Whatever room is left goes above and below the lineup, so it sits in the middle of the poster.
  y += 18 + spare / 2;

  // The lineup: each line centred, names apart by a dot in the accent.
  const colours = [ink.text, ink.text, ink.dim];
  plan.tiers.forEach((tier, i) => {
    if (!tier.lines.length) return;
    for (const line of tier.lines) {
      y += tier.size * 0.95;
      ctx.font = font(900, tier.size, DISPLAY); ctx.letterSpacing = '0px';
      const sep = 0.55 * tier.size;
      const names = line.map(n => n.replace(CARRIED, ''));
      const total = names.reduce((sum, n, k) => sum + ctx.measureText(n).width + (k ? sep : 0), 0);
      let x = (W - Math.min(total, width)) / 2;
      ctx.textAlign = 'left';
      names.forEach((n, k) => {
        if (k) {
          ctx.fillStyle = ink.accent;
          ctx.beginPath(); ctx.arc(x + sep / 2, y - tier.size * 0.33, Math.max(2.5, tier.size * 0.06), 0, Math.PI * 2); ctx.fill();
          x += sep;
        }
        ctx.fillStyle = colours[i];
        const w = ctx.measureText(n).width;
        // A single name wider than the poster is squeezed rather than cut.
        if (w > width) { ctx.save(); ctx.translate(x, y); ctx.scale(width / w, 1); ctx.fillText(n, 0, 0); ctx.restore(); x += width; }
        else { ctx.fillText(n, x, y); x += w; }
      });
    }
    y += 26;
  });

  // The venues, as a festival lists its stages.
  if (plan.stages.lines.length) {
    y += 14;
    ctx.textAlign = 'center';
    ctx.font = font(500, 20, MONO); ctx.letterSpacing = '6px'; ctx.fillStyle = ink.accent;
    ctx.fillText(upper(t('Stages')), W / 2, y);
    for (const line of plan.stages.lines) {
      y += plan.stages.size * 1.05;
      ctx.font = font(700, plan.stages.size, DISPLAY); ctx.letterSpacing = `${0.02 * plan.stages.size}px`; ctx.fillStyle = ink.text;
      ctx.fillText(line.map(n => n.replace(CARRIED, '')).join('   /   '), W / 2, y);
    }
  }

  // The small print.
  if (fineLines.length) {
    let fy = H - PAD - (fineLines.length - 1) * fineLine;
    ctx.fillStyle = ink.rule; ctx.fillRect(PAD, fy - fineLine - 14, width, 1);
    ctx.font = font(500, fine, MONO); ctx.letterSpacing = '0px'; ctx.fillStyle = ink.muted; ctx.textAlign = 'center';
    for (const l of fineLines) { ctx.fillText(l, W / 2, fy); fy += fineLine; }
  }
}

export function YearPosterModal({ events, artists, albums, onClose }: { events: ConcertEvent[]; artists: Artist[]; albums: Album[]; onClose: () => void }) {
  const years = useMemo(() => posterYears(events), [events]);
  const [year, setYear] = useState(() => years[0] ?? new Date().getFullYear());
  const data = useMemo(() => yearPoster(events, artists, albums, year), [events, artists, albums, year]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setReady(false);
    // The poster is drawn with the app's own type, so wait until those fonts are in.
    void Promise.all([document.fonts.load(`900 100px ${DISPLAY}`), document.fonts.load(`700 40px ${DISPLAY}`), document.fonts.load(`500 20px ${MONO}`)]).catch(() => undefined).then(() => {
      const c = canvas.current;
      const ctx = c?.getContext('2d');
      if (!live || !c || !ctx) return;
      draw(ctx, data);
      setReady(true);
    });
    return () => { live = false; };
  }, [data]);

  const file = () => new Promise<File | null>(resolve => canvas.current?.toBlob(b => resolve(b ? new File([b], `livewire-${year}.png`, { type: 'image/png' }) : null), 'image/png'));
  const save = async () => {
    const f = await file();
    if (!f) return;
    const url = URL.createObjectURL(f);
    const a = Object.assign(document.createElement('a'), { href: url, download: f.name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  const share = async () => {
    const f = await file();
    if (!f) return;
    try { await navigator.share({ files: [f], title: `${year}` }); }
    catch (e) { if ((e as Error)?.name !== 'AbortError') setNote(t('This browser could not share the image. Save it instead.')); }
  };
  const canShare = typeof navigator !== 'undefined' && 'canShare' in navigator && navigator.canShare?.({ files: [new File([''], 'x.png', { type: 'image/png' })] });

  return <Modal title={t('Your year as a poster')} kicker={String(year)} onClose={onClose} wide>
    <h2 className="modal-title">{t('{year}, as a festival poster', { year })}</h2>
    {years.length > 1 && <div className="sort-row" role="group" aria-label={t('Year')}>
      {years.map(y => <button key={y} type="button" className={y === year ? 'chosen' : ''} aria-pressed={y === year} onClick={() => setYear(y)}>{y}</button>)}
    </div>}
    {data.nights === 0
      ? <p className="modal-sub">{t('No shows you went to in {year} yet.', { year })}</p>
      : <>
        <canvas ref={canvas} width={W} height={H} className={ready ? 'year-poster' : 'year-poster drawing'} role="img"
          aria-label={t('{year}: {bands}', { year, bands: [...data.tiers[0], ...data.tiers[1], ...data.tiers[2]].join(', ') })}/>
        <p className="modal-sub year-poster-note">{t('Seen most and rated best on top. The stages are your venues, and the small print is the CDs you added that year.')}</p>
        {note && <p className="art-warn">{note}</p>}
        <div className="year-poster-actions">
          {canShare && <button type="button" className="primary-button" disabled={!ready} onClick={() => void share()}><Share2 size={15}/> {t('Share')}</button>}
          <button type="button" className={canShare ? 'ghost-button' : 'primary-button'} disabled={!ready} onClick={() => void save()}><Download size={15}/> {t('Save image')}</button>
        </div>
      </>}
  </Modal>;
}
