import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Check, ListChecks, X } from 'lucide-react';
import { t, tn } from './i18n';
import { api } from './api';
import type { Album, Artist, ConcertEvent } from './types';
import { buildPatches, type Patch } from './jacket';
import { contrast } from './posterPalette';

const hash = (s: string) => { let h = 11; for (const c of s) h = (h * 33 + c.charCodeAt(0)) | 0; return Math.abs(h); };
const INK = '#14110d', PAPER = '#efe7d3';
/** Cloth colours of old patches: black, bottle green, maroon, mustard, cream, navy, rust, plum, teal, grey. */
const CLOTH = ['#16130f', '#1e3d30', '#7b1f20', '#d6a11d', '#e9e1cd', '#233a68', '#c25528', '#5a2a6d', '#2a6767', '#85857f'];
const readable = (bg: string) => (contrast(PAPER, bg) >= contrast(INK, bg) ? PAPER : INK);
const FONT: Record<Patch['tier'], [number, number]> = { hero: [64, 16], large: [34, 11], medium: [22, 9], small: [15, 8] };

function PatchFace({ patch }: { patch: Patch }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const [max, min] = FONT[patch.tier];
    const fit = () => {
      let size = max;
      el.style.fontSize = `${size}px`;
      while ((el.scrollHeight > el.clientHeight + 0.5 || el.scrollWidth > el.clientWidth + 0.5) && size > min) { size -= 0.5; el.style.fontSize = `${size}px`; }
    };
    fit();
    void document.fonts?.ready.then(fit);
  }, [patch.name, patch.tier]);
  return <span className="patch-name" ref={ref}>{patch.name}</span>;
}

function PatchButton({ patch, onPress }: { patch: Patch; onPress: () => void }) {
  const h = hash(patch.key);
  const bg = CLOTH[h % CLOTH.length];
  const fg = readable(bg);
  const live = patch.shows > 0;
  const style = {
    '--pb': bg, '--pf': fg,
    '--tilt': `${(((h >> 3) % 7) - 3) * 0.7}deg`,
    '--round': `${[2, 2, 8, 14][(h >> 5) % 4]}px`,
  } as CSSProperties;
  return <li className={`patch ${patch.tier}${live ? ' live' : ''}${(h >> 7) % 3 === 0 ? ' ring' : ''}`} style={style}>
    <button type="button" onClick={onPress} aria-label={t('Open {name}', { name: patch.name })}>
      <PatchFace patch={patch}/>
      {live && <i className="patch-pin" aria-hidden="true">{patch.shows > 1 ? patch.shows : ''}</i>}
    </button>
  </li>;
}

const detail = (p: Patch) => [p.cds ? tn(p.cds, '{n} CD', '{n} CDs') : '', p.shows ? tn(p.shows, '{n} show', '{n} shows') : ''].filter(Boolean).join(' · ');

/** The back of a denim jacket with a patch for the bands you pick, from the CDs you own and the shows you went to. */
export function Jacket({ artists, albums, events, onClose, onOpenBand, onOpenAlbum }: {
  artists: Artist[]; albums: Album[]; events: ConcertEvent[];
  onClose: () => void; onOpenBand: (a: Artist) => void; onOpenAlbum: (a: Album) => void;
}) {
  const [hidden, setHidden] = useState<Set<string> | null>(null);
  const [picking, setPicking] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => { void api.jacketHidden().then(k => setHidden(new Set(k)), () => setHidden(new Set())); }, []);
  const { shown, hidden: off } = useMemo(() => buildPatches(artists, albums, events, hidden ?? new Set()), [artists, albums, events, hidden]);
  const everyone = useMemo(() => [...shown, ...off].sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name)), [shown, off]);

  const live = useRef({ onClose, picking });
  live.current = { onClose, picking };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      if (live.current.picking) setPicking(false); else live.current.onClose();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);

  /** Shows the change at once, saves it, and puts things back if the save did not go through. */
  const choose = async (next: Set<string>) => {
    const before = hidden;
    setHidden(next); setFailed(false);
    try { await api.saveJacketHidden([...next]); } catch { setHidden(before); setFailed(true); }
  };
  const toggle = (p: Patch) => { const next = new Set(hidden); if (next.has(p.key)) next.delete(p.key); else next.add(p.key); void choose(next); };
  const open = (p: Patch) => { if (p.artist) onOpenBand(p.artist); else if (p.album) onOpenAlbum(p.album); };

  return <div className="jacket" role="dialog" aria-modal="true" aria-label={t('Jacket')}>
    <div className="jacket-top">
      <div><b>{t('Jacket')}</b><small>{picking ? tn(shown.length, '{n} band on the jacket', '{n} bands on the jacket') : t('Stitched and pinned: seen live. Printed: in your collection.')}</small></div>
      {!picking && <button type="button" className="ghost-button jacket-pick" onClick={() => setPicking(true)}><ListChecks size={15}/> {t('Pick bands')}</button>}
      <button type="button" className="roll-close" onClick={picking ? () => setPicking(false) : onClose} aria-label={picking ? t('Done') : t('Close')}>{picking ? <Check size={20}/> : <X size={20}/>}</button>
    </div>
    {failed && <p className="jacket-fail" role="alert">{t('Could not save your choice.')}</p>}
    {picking
      ? <div className="jacket-scroll">
        <div className="jacket-bulk">
          <button type="button" className="ghost-button" onClick={() => void choose(new Set())}>{t('All')}</button>
          <button type="button" className="ghost-button" onClick={() => void choose(new Set(everyone.map(p => p.key)))}>{t('None')}</button>
        </div>
        <ul className="jacket-list">
          {everyone.map(p => {
            const on = !hidden?.has(p.key);
            return <li key={p.key}><label className={on ? 'on' : ''}>
              <input type="checkbox" checked={on} onChange={() => toggle(p)}/>
              <span className="jacket-tick" aria-hidden="true">{on && <Check size={14}/>}</span>
              <span className="jacket-who"><b>{p.name}</b><small>{detail(p)}</small></span>
              {p.shows > 0 && <i className="jacket-live">{t('Seen live')}</i>}
            </label></li>;
          })}
        </ul>
      </div>
      : <div className="jacket-scroll">
        <div className="jacket-collar" aria-hidden="true"/>
        <div className="jacket-back">
          {hidden === null ? null : shown.length === 0
            ? <div className="jacket-empty"><p>{everyone.length ? t('Nothing on the jacket yet.') : t('No patches yet. They come from your CDs and the shows you went to.')}</p>{everyone.length > 0 && <button type="button" className="primary-button" onClick={() => setPicking(true)}>{t('Pick bands')}</button>}</div>
            : <ul className="jacket-patches">{shown.map(p => <PatchButton key={p.key} patch={p} onPress={() => open(p)}/>)}</ul>}
        </div>
      </div>}
  </div>;
}
