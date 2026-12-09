import { useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type WheelEvent } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { t } from './i18n';
import type { Album } from './types';
import { albumCover, albumCoverLarge } from './music';
import { paletteFromSeed, onColour } from './posterPalette';
import { crateLetters } from './crate';

const BEHIND = 6;      // cases visible behind the front one
const PEEK = 15;       // px of each case showing above the one in front of it
const DEPTH = 26;      // px each case sits further back

/**
 * The collection as a record-shop bin: one case faces you, the rest stand behind it with their tops showing.
 * Pull the front case down towards you to tip it forward and see the next; push up to stand the last one back up.
 * Tap the front case to take it out.
 */
export function Crate({ albums, onPull }: { albums: Album[]; onPull: (a: Album) => void }) {
  const [frontId, setFrontId] = useState<string | null>(null);
  const found = albums.findIndex(a => a.id === frontId);
  const at = found < 0 ? 0 : found;
  const n = albums.length;
  const [pull, setPull] = useState<number | null>(null);
  const drag = useRef<{ y: number; t: number; moved: boolean; id: number } | null>(null);
  const dragged = useRef(false);
  const stackRef = useRef<HTMLDivElement>(null);
  const wheelAt = useRef(0);
  const letters = useMemo(() => crateLetters(albums.map(a => a.artist)), [albums]);

  const goTo = (i: number) => { const j = Math.max(0, Math.min(n - 1, i)); if (albums[j]) setFrontId(albums[j].id); };
  const go = (d: number) => goTo(at + d);

  const height = () => stackRef.current?.querySelector<HTMLElement>('.crate-case')?.offsetHeight ?? 280;
  const onDown = (e: PointerEvent) => { if (e.button) return; drag.current = { y: e.clientY, t: e.timeStamp, moved: false, id: e.pointerId }; dragged.current = false; };
  const onMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.abs(dy) > 6) { d.moved = true; dragged.current = true; stackRef.current?.setPointerCapture(d.id); }
    if (!d.moved) return;
    let p = Math.max(-1, Math.min(1, dy / (height() * 0.8)));
    if ((p > 0 && at >= n - 1) || (p < 0 && at <= 0)) p *= 0.15;
    setPull(p);
  };
  const onUp = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.moved) return;
    const dy = e.clientY - d.y;
    const speed = dy / Math.max(1, e.timeStamp - d.t);
    const p = pull ?? 0;
    if (p > 0.3 || (speed > 0.45 && dy > 24)) go(1);
    else if (p < -0.3 || (speed < -0.45 && dy < -24)) go(-1);
    setPull(null);
  };
  const onCancel = () => { drag.current = null; setPull(null); };
  const onWheel = (e: WheelEvent) => {
    if (Math.abs(e.deltaY) < 8 || e.timeStamp - wheelAt.current < 160) return;
    wheelAt.current = e.timeStamp;
    go(e.deltaY > 0 ? 1 : -1);
  };
  const onKey = (e: KeyboardEvent) => {
    const k = { ArrowDown: 1, PageDown: 5, ArrowUp: -1, PageUp: -5 }[e.key];
    if (k) { e.preventDefault(); go(k); }
    else if (e.key === 'Home') { e.preventDefault(); goTo(0); }
    else if (e.key === 'End') { e.preventDefault(); goTo(n - 1); }
  };

  /** Slide a finger along the letters to flip straight to a band. */
  const railScrub = (e: PointerEvent) => {
    if (e.type === 'pointerdown') (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    else if (!(e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) return;
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-at]');
    if (el) goTo(Number(el.dataset.at));
  };

  const album = albums[at];
  if (!album) return null;
  const p = pull ?? 0;
  const current = letters?.find((l, i) => at >= l.at && at < (letters[i + 1]?.at ?? n))?.letter;

  const cards: { a: Album; k: number }[] = [];
  for (let i = Math.max(0, at - 1); i <= Math.min(n - 1, at + BEHIND); i++) cards.push({ a: albums[i], k: i - at });

  return <div className="crate">
    <div className={`crate-stack${pull === null ? ' settle' : ''}`} ref={stackRef} tabIndex={-1} onKeyDown={onKey}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancel} onWheel={onWheel}
      role="group" aria-label={t('Crate')}>
      {cards.map(({ a, k }) => {
        let style: CSSProperties;
        if (k < 0) {
          // The case tipped forward last: lying out of sight, rising back when pushed up.
          const r = p < 0 ? -96 * (1 + p) : -96;
          style = { transform: `rotateX(${r}deg)`, opacity: p < 0 ? 1 : 0, zIndex: 200 };
        } else if (k === 0 && p > 0) {
          style = { transform: `rotateX(${-p * 96}deg)`, zIndex: 200 };
        } else {
          const kk = Math.max(0, k - p);
          style = { transform: `translate3d(0, ${-kk * PEEK}px, ${-kk * DEPTH}px)`, filter: `brightness(${1 - Math.min(kk, BEHIND) * 0.1})`, zIndex: 100 - k };
        }
        if (k > BEHIND - 1 && !(p > 0)) style.opacity = 0;
        if (k !== 0) style.pointerEvents = 'none';
        return <CrateCase key={a.id} album={a} style={style} front={k === 0}
          onOpen={() => { if (dragged.current) { dragged.current = false; return; } onPull(a); }}/>;
      })}
    </div>
    <div className="crate-caption">
      <button type="button" className="icon-button" aria-label={t('Previous album')} disabled={at === 0} onClick={() => go(-1)}><ChevronUp size={18}/></button>
      <div className="crate-what" aria-live="polite">
        <b>{album.title}</b>
        <small>{[album.artist, album.year].filter(Boolean).join(' · ')}</small>
        <small className="crate-count">{t('{n} of {total}', { n: at + 1, total: n })}{album.rating != null && ` · ${album.rating}/10`}</small>
      </div>
      <button type="button" className="icon-button" aria-label={t('Next album')} disabled={at >= n - 1} onClick={() => go(1)}><ChevronDown size={18}/></button>
    </div>
    {letters && letters.length > 1 && <div className="crate-rail" role="group" aria-label={t('Jump to a band')}
      onPointerDown={railScrub} onPointerMove={railScrub}>
      {letters.map(l => <button key={l.letter} type="button" data-at={l.at} className={l.letter === current ? 'on' : ''} aria-pressed={l.letter === current} onClick={() => goTo(l.at)}>{l.letter}</button>)}
    </div>}
  </div>;
}

function CrateCase({ album, style, front, onOpen }: { album: Album; style: CSSProperties; front: boolean; onOpen: () => void }) {
  const src = albumCoverLarge(album) ?? albumCover(album);
  const [broken, setBroken] = useState(false);
  const blank = !src || broken;
  const bg = blank ? paletteFromSeed(album.artist + album.title).deep : undefined;
  return <button type="button" className="crate-case" style={style} tabIndex={front ? 0 : -1} aria-hidden={!front}
    aria-label={front ? t('Open {name}', { name: `${album.artist} — ${album.title}` }) : undefined} onClick={front ? onOpen : undefined}>
    {blank
      ? <span className="crate-blank" style={{ background: bg, color: onColour(bg!) }}><b>{album.artist}</b><em>{album.title}</em></span>
      : <img src={src} alt="" draggable={false} decoding="async" onError={() => setBroken(true)}/>}
    <i className="crate-hinge"/><i className="gloss"/>
  </button>;
}
