import { useEffect, useLayoutEffect, useMemo, useRef, type CSSProperties } from 'react';
import { X } from 'lucide-react';
import { t } from './i18n';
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

/** The back of a denim jacket with a patch for every band you have a CD of or saw live. */
export function Jacket({ artists, albums, events, onClose, onOpenBand, onOpenAlbum }: {
  artists: Artist[]; albums: Album[]; events: ConcertEvent[];
  onClose: () => void; onOpenBand: (a: Artist) => void; onOpenAlbum: (a: Album) => void;
}) {
  const patches = useMemo(() => buildPatches(artists, albums, events), [artists, albums, events]);
  const live = useRef({ onClose });
  live.current = { onClose };
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); live.current.onClose(); } };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
  const open = (p: Patch) => { if (p.artist) onOpenBand(p.artist); else if (p.album) onOpenAlbum(p.album); };

  return <div className="jacket" role="dialog" aria-modal="true" aria-label={t('Jacket')}>
    <div className="jacket-top">
      <div><b>{t('Jacket')}</b><small>{t('Stitched and pinned: seen live. Printed: in your collection.')}</small></div>
      <button type="button" className="roll-close" onClick={onClose} aria-label={t('Close')}><X size={20}/></button>
    </div>
    <div className="jacket-scroll">
      <div className="jacket-collar" aria-hidden="true"/>
      <div className="jacket-back">
        {patches.length === 0
          ? <p className="jacket-empty">{t('No patches yet. They come from your CDs and the shows you went to.')}</p>
          : <ul className="jacket-patches">{patches.map(p => <PatchButton key={p.key} patch={p} onPress={() => open(p)}/>)}</ul>}
      </div>
    </div>
  </div>;
}
