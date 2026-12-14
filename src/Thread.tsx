import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Search, Shuffle, X } from 'lucide-react';
import { t, tn } from './i18n';
import { useDialogLayer } from './components';
import { Cover } from './MusicPage';
import { norm } from './format';
import type { Album, Artist, ConcertEvent } from './types';
import { useCredits } from './useCredits';
import { buildGraph, findThread, surprisePair, tell, type Told } from './thread';

/**
 * The thread: two of your CDs pinned to a corkboard, and the people between them on a red string.
 */
export function ThreadBoard({ albums, events, artists, onOpenAlbum, onClose }: {
  albums: Album[]; events: ConcertEvent[]; artists: Artist[]; onOpenAlbum: (a: Album) => void; onClose: () => void;
}) {
  const c = useCredits(albums, events, artists);
  const graph = useMemo(() => buildGraph(albums, c.sheets, c.bands), [albums, c.sheets, c.bands]);
  const threadable = useMemo(() => albums.filter(a => graph.nodes.has(`al:${a.id}`)).sort((x, y) => x.artist.localeCompare(y.artist) || x.title.localeCompare(y.title)), [albums, graph]);
  const [pair, setPair] = useState<[Album | null, Album | null]>([null, null]);
  const [picking, setPicking] = useState<0 | 1 | null>(null);
  const [round, setRound] = useState(0);
  const isTop = useDialogLayer();

  const surprise = () => { const p = surprisePair(graph, threadable); if (p) { setPair(p); setRound(r => r + 1); } };
  // A first pair as soon as there is something to thread.
  const started = useRef(false);
  useEffect(() => { if (!started.current && threadable.length > 1) { started.current = true; surprise(); } }, [threadable.length]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (isTop() && e.key === 'Escape') { e.preventDefault(); if (picking !== null) setPicking(null); else onClose(); } };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; };
  }, [picking]); // eslint-disable-line react-hooks/exhaustive-deps

  const [a, b] = pair;
  const steps = a && b && a.id !== b.id ? findThread(graph, a, b) : null;
  const told = steps ? tell(steps) : null;
  const left = c.todo.cds + c.todo.bands;

  return <div className="thread" role="dialog" aria-modal="true" aria-label={t('The thread')}>
    <div className="thread-top">
      <div><small>{t('THE THREAD')}</small><b>{t('Who connects two of your CDs')}</b></div>
      <button type="button" className="icon-button" aria-label={t('Close')} onClick={onClose}><X size={18}/></button>
    </div>
    <div className="thread-pick">
      {[0, 1].map(i => {
        const al = pair[i as 0 | 1];
        return <button key={i} type="button" className="thread-slot" onClick={() => setPicking(i as 0 | 1)} aria-label={al ? t('Change {name}', { name: al.title }) : t('Pick a CD')}>
          {al ? <><Cover album={al} size={40}/><span><b>{al.title}</b><small>{al.artist}</small></span></> : <span><b>{t('Pick a CD')}</b></span>}
        </button>;
      })}
      <button type="button" className="ghost-button" onClick={surprise} disabled={threadable.length < 2}><Shuffle size={14}/> {t('Surprise me')}</button>
    </div>

    <div className="thread-board">
      {told
        ? <Board key={`${a!.id}|${b!.id}|${round}`} told={told} onOpenAlbum={onOpenAlbum}/>
        : <div className="thread-empty">
          {threadable.length < 2
            ? <p>{t('The thread runs through the credits of your CDs, and LIVEWIRE has not read enough of them yet.')}</p>
            : a && b && a.id !== b.id
              ? <p>{t('Nothing joins these two yet. The more credits LIVEWIRE reads, the more threads turn up.')}</p>
              : <p>{t('Pick two CDs, or let LIVEWIRE pick.')}</p>}
        </div>}
    </div>

    <div className="thread-foot">
      {c.progress && !c.progress.stopped
        ? <><span>{t('Reading credits… {done} of {total}', { done: c.progress.done, total: c.progress.total })}</span><button type="button" className="plain-link" onClick={c.stop}>{t('Stop')}</button></>
        : <>
          <span>{tn(threadable.length, 'Threads run through {n} CD so far.', 'Threads run through {n} CDs so far.')}</span>
          {c.loaded && left > 0 && <button type="button" className="plain-link" onClick={c.readAll}>{t('Read more ({n} left)', { n: left })}</button>}
          {c.progress?.stopped && <span className="art-warn">{t('Stopped: {why}', { why: c.progress.stopped })}</span>}
        </>}
    </div>

    {picking !== null && <Picker albums={threadable} onPick={al => { setPair(p => (picking === 0 ? [al, p[1]] : [p[0], al])); setPicking(null); setRound(r => r + 1); }} onClose={() => setPicking(null)}/>}
  </div>;
}

/** The pinned cards and the red string between their pins. */
function Board({ told, onOpenAlbum }: { told: Told[]; onOpenAlbum: (a: Album) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [path, setPath] = useState('');
  const [size, setSize] = useState({ w: 0, h: 0 });

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const draw = () => {
      const r = el.getBoundingClientRect();
      const pins = [...el.querySelectorAll<HTMLElement>('.pin')].map(p => { const q = p.getBoundingClientRect(); return { x: q.left + q.width / 2 - r.left, y: q.top + q.height / 2 - r.top }; });
      let d = '';
      pins.forEach((p, i) => {
        if (!i) { d = `M${p.x},${p.y}`; return; }
        const o = pins[i - 1];
        // String hangs a little between pins.
        d += ` Q${(o.x + p.x) / 2},${(o.y + p.y) / 2 + 22} ${p.x},${p.y}`;
      });
      setPath(d);
      setSize({ w: r.width, h: r.height });
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(el);
    void document.fonts?.ready.then(draw);
    el.querySelectorAll('img').forEach(img => img.addEventListener('load', draw, { once: true }));
    return () => ro.disconnect();
  }, [told]);

  return <div className="thread-cards" ref={box}>
    <svg className="thread-string" width={size.w} height={size.h} aria-hidden="true">
      {path && <path d={path} pathLength={1}/>}
    </svg>
    {told.map((x, i) => {
      const side = i % 2 ? 'r' : 'l';
      const tilt = ((i * 37) % 7) - 3;
      return <div key={x.node.id} className={`thread-card ${x.node.album ? 'cd' : 'tag'} ${side}`} style={{ '--tilt': `${tilt}deg`, '--i': i } as CSSProperties}>
        <i className="pin" aria-hidden="true"/>
        {x.how && <small className="how">{x.how}</small>}
        {x.node.album
          ? <button type="button" className="cd-face" onClick={() => onOpenAlbum(x.node.album!)} aria-label={t('Open {name}', { name: `${x.node.album.artist} — ${x.node.album.title}` })}>
            <Cover album={x.node.album} size={72}/><span><b>{x.node.album.title}</b><small>{x.node.album.artist}{x.node.album.year ? ` · ${x.node.album.year}` : ''}</small></span>
          </button>
          : <b className="who">{x.node.name}</b>}
      </div>;
    })}
    <p className="thread-count">{tn(told.length - 2, '{n} step between them', '{n} steps between them')}</p>
  </div>;
}

function Picker({ albums, onPick, onClose }: { albums: Album[]; onPick: (a: Album) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const shown = albums.filter(a => !q || norm(`${a.artist} ${a.title}`).includes(norm(q)));
  return <div className="thread-picker" role="dialog" aria-label={t('Pick a CD')}>
    <div className="thread-top"><div><b>{t('Pick a CD')}</b></div><button type="button" className="icon-button" aria-label={t('Close')} onClick={onClose}><X size={18}/></button></div>
    <label className="search-box"><Search size={16}/><input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder={t('Find a band or album…')} type="search" aria-label={t('Search albums')}/></label>
    <ul>
      {shown.map(a => <li key={a.id}><button type="button" onClick={() => onPick(a)}><Cover album={a} size={36}/><span><b>{a.title}</b><small>{a.artist}</small></span></button></li>)}
    </ul>
  </div>;
}
