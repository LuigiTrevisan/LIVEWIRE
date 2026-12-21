import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Search, X } from 'lucide-react';
import { t, tn } from './i18n';
import { useDialogLayer } from './components';
import { Cover } from './MusicPage';
import { norm } from './format';
import type { Album, Artist, ConcertEvent } from './types';
import { useCredits } from './useCredits';
import { useBandCovers } from './bandCover';
import { buildGraph, findThread, missingFor, missingPair, shelfOf, shortcuts, surprisePair, tell, type MissingLink, type Sentence, type Told } from './thread';
import { Hub, useSeat } from './Loaders';

/** Whose credits the thread reads: your CDs, and To buy for the missing links. */
const LISTS: Album['status'][] = ['owned', 'buy'];

/** The thread: the people who connect two of your CDs, told as plain sentences between them. */
export function ThreadBoard({ albums, events, artists, onOpenAlbum, onClose }: {
  albums: Album[]; events: ConcertEvent[]; artists: Artist[]; onOpenAlbum: (a: Album) => void; onClose: () => void;
}) {
  const c = useCredits(albums, events, artists, LISTS);
  // The disc drops onto the hub when a run finishes.
  const seated = useSeat(!!c.progress && !c.progress.stopped);
  const graph = useMemo(() => buildGraph(albums, c.sheets, c.bands), [albums, c.sheets, c.bands]);
  // Missing links: the same CDs, plus one from To buy at a time.
  const [mode, setMode] = useState<'mine' | 'missing'>('mine');
  const shelf = useMemo(() => shelfOf(albums, c.sheets, c.bands), [albums, c.sheets, c.bands]);
  const cuts = useMemo(() => (mode === 'missing' ? shortcuts(shelf) : []), [mode, shelf]);
  const ranked = cuts.slice(0, 3);
  const [missing, setMissing] = useState<MissingLink | null>(null);
  const threadable = useMemo(() => albums.filter(a => graph.nodes.has(`al:${a.id}`)).sort((x, y) => x.artist.localeCompare(y.artist) || x.title.localeCompare(y.title)), [albums, graph]);
  const [pair, setPair] = useState<[Album | null, Album | null]>([null, null]);
  const [picking, setPicking] = useState<0 | 1 | null>(null);
  const [round, setRound] = useState(0);
  const isTop = useDialogLayer();

  const surprise = () => {
    if (mode === 'missing') {
      const m = missingPair(shelf, Math.random, cuts);
      setMissing(m);
      if (m) setPair([m.first, m.last]);
      setRound(r => r + 1);
      return;
    }
    const p = surprisePair(graph, threadable); if (p) { setPair(p); setRound(r => r + 1); }
  };
  const switchTo = (m: 'mine' | 'missing') => {
    if (m === mode) return;
    setMode(m);
    if (m === 'missing') {
      const found = missingPair(shelf, Math.random, shortcuts(shelf));
      setMissing(found);
      if (found) setPair([found.first, found.last]);
    } else setMissing(null);
    setRound(r => r + 1);
  };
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
  // A pair picked by hand in missing links gets the CD from To buy that joins it best.
  const link = mode === 'missing' && a && b && a.id !== b.id
    ? (missing && missing.first.id === a.id && missing.last.id === b.id ? missing : missingFor(shelf, a, b))
    : null;
  const steps = mode === 'missing' ? link?.steps ?? null : a && b && a.id !== b.id ? findThread(graph, a, b) : null;
  const told = steps ? tell(steps) : null;
  const left = c.todo.cds + c.todo.bands;

  return <div className="thread" role="dialog" aria-modal="true" aria-label={t('The thread')}>
    <div className="thread-top">
      <h1>{t('The thread')}</h1>
      <button type="button" className="icon-button" aria-label={t('Close')} onClick={onClose}><X size={18}/></button>
    </div>
    <div className="sort-row thread-mode" role="group" aria-label={t('Which thread')}>
      <button type="button" className={mode === 'mine' ? 'chosen' : ''} aria-pressed={mode === 'mine'} onClick={() => switchTo('mine')}>{t('Your CDs')}</button>
      <button type="button" className={mode === 'missing' ? 'chosen' : ''} aria-pressed={mode === 'missing'} onClick={() => switchTo('missing')}>{t('Missing links')}</button>
    </div>
    <div className="thread-pick">
      {[0, 1].map(i => {
        const al = pair[i as 0 | 1];
        return <button key={i} type="button" className="thread-slot" onClick={() => setPicking(i as 0 | 1)} aria-label={al ? t('Change {name}', { name: al.title }) : t('Pick a CD')}>
          {al ? <><Cover album={al} size={40}/><span><b>{al.title}</b><small>{al.artist}</small></span></> : <span className="none">{t('Pick a CD')}</span>}
        </button>;
      })}
      <button type="button" className="plain-link thread-random" onClick={surprise} disabled={threadable.length < 2}>{t('Pick two for me')}</button>
    </div>

    <div className="thread-board">
      {told
        ? <>
          <Board key={`${a!.id}|${b!.id}|${round}|${mode}`} told={told} library={albums} missingId={link?.missing.id} onOpenAlbum={onOpenAlbum}/>
          {link && <p className="thread-without">{link.without === null
            ? t('Without {album}, nothing joins these two.', { album: link.missing.title })
            : tn(link.without, 'Without {album}, they are {n} step apart.', 'Without {album}, they are {n} steps apart.', { album: link.missing.title })}</p>}
        </>
        : <div className="thread-empty">
          {mode === 'missing'
            ? <p>{shelf.wanted.length === 0
              ? t('This needs the credits of CDs on your To buy list. Read them below.')
              : a && b && a.id !== b.id ? t('No CD on your To buy list brings these two closer.') : t('No CD on your To buy list joins two of yours yet.')}</p>
            : threadable.length < 2
            ? <p>{t('This needs the credits of your CDs, and not enough have been read yet.')}</p>
            : a && b && a.id !== b.id
              ? <p>{t('Nothing connects these two yet. Reading more credits can change that.')}</p>
              : <p>{t('Pick two CDs.')}</p>}
        </div>}
    </div>

    {mode === 'missing' && ranked.length > 0 && <div className="thread-ranked">
      <p>{t('On your To buy list, these would bring the most pairs of your CDs closer:')}</p>
      <ul>
        {ranked.map(r => <li key={r.album.id}><button type="button" className="plain-link" onClick={() => onOpenAlbum(r.album)}>
          <b>{r.album.title}</b> · {r.album.artist}</button> <span>{tn(r.pairs, '{n} pair', '{n} pairs')}</span></li>)}
      </ul>
    </div>}

    <div className="thread-foot">
      {c.progress && !c.progress.stopped
        ? <><Hub done={c.progress.done} total={c.progress.total}/><span>{t('Reading credits… {done} of {total}', { done: c.progress.done, total: c.progress.total })}</span><button type="button" className="plain-link" onClick={c.stop}>{t('Stop')}</button></>
        : <>
          {seated && <Hub seated/>}
          <span>{mode === 'missing'
            ? t('Based on the credits of {n} CDs and {m} on your To buy list.', { n: shelf.owned.length, m: shelf.wanted.length })
            : tn(threadable.length, 'Based on the credits of {n} CD.', 'Based on the credits of {n} CDs.')}</span>
          {c.loaded && left > 0 && <button type="button" className="plain-link" onClick={c.readAll}>{t('Read more credits ({n} left)', { n: left })}</button>}
          {c.progress?.stopped && <span className="art-warn">{t('Stopped: {why}', { why: c.progress.stopped })}</span>}
        </>}
    </div>

    {picking !== null && <Picker albums={threadable} onPick={al => { setPair(p => (picking === 0 ? [al, p[1]] : [p[0], al])); setPicking(null); setRound(r => r + 1); }} onClose={() => setPicking(null)}/>}
  </div>;
}

/** A sentence with its names set in bold. */
function Said({ s }: { s: Sentence }) {
  const parts = s.template.split(/(\{\w+\})/);
  return <>{parts.map((p, i) => {
    const m = /^\{(\w+)\}$/.exec(p);
    if (!m) return <Fragment key={i}>{p}</Fragment>;
    return m[1] === 'roles' ? <Fragment key={i}>{s.vars.roles}</Fragment> : <b key={i}>{s.vars[m[1]]}</b>;
  })}</>;
}

/**
 * The album to show next to a band's sentence: one of yours by that band (owned first, then best rated), not one of
 * the two CDs being threaded if there is another.
 */
function libraryAlbum(library: Album[], band: string, skip: Set<string>): Album | null {
  const mine = library.filter(a => norm(a.artist) === norm(band));
  const rank = (a: Album) => (a.status === 'owned' ? 0 : 1) * 100 - (a.rating ?? 0);
  return [...mine].sort((x, y) => Number(skip.has(x.id)) - Number(skip.has(y.id)) || rank(x) - rank(y))[0] ?? null;
}

function Board({ told, library, missingId, onOpenAlbum }: { told: Told; library: Album[]; missingId?: string; onOpenAlbum: (a: Album) => void }) {
  const skip = new Set([told.first.id, told.last.id]);
  const picks = told.links.map(l => l.about.album ?? (l.about.band ? libraryAlbum(library, l.about.band.name, skip) : null));
  const fetched = useBandCovers(told.links.flatMap((l, i) => (!picks[i] && l.about.band ? [l.about.band.mbid] : [])));
  const end = (al: Album, i: number) => <button type="button" className="thread-cd" style={{ '--i': i } as CSSProperties} onClick={() => onOpenAlbum(al)}
    aria-label={t('Open {name}', { name: `${al.artist} — ${al.title}` })}>
    <Cover album={al} size={64}/><span><b>{al.title}</b><small>{[al.artist, al.year].filter(Boolean).join(', ')}</small></span>
  </button>;
  return <div className="thread-cards">
    {end(told.first, 0)}
    <ol className="thread-links">
      {told.links.map((l, i) => {
        const mine = picks[i];
        const theirs = !mine && l.about.band ? fetched[l.about.band.mbid] : null;
        // Any CD in the chain you don't own is drawn without its colour; the missing link itself says so.
        const wanted = !!mine && mine.status !== 'owned';
        const caption = mine && mine.id === missingId ? t('Not on your shelf yet')
          : mine ? [mine.title, mine.year].filter(Boolean).join(', ') : theirs ? [theirs.title, theirs.year].filter(Boolean).join(', ') : '';
        const art = mine
          ? <button type="button" className={wanted ? 'thread-art wanted' : 'thread-art'} onClick={() => onOpenAlbum(mine)} aria-label={t('Open {name}', { name: `${mine.artist} — ${mine.title}` })}><Cover album={mine} size={48}/></button>
          : theirs ? <span className="thread-art"><Cover album={{ mbid: theirs.rg, title: theirs.title }} size={48}/></span>
          : <span className="thread-art empty" aria-hidden="true"/>;
        return <li key={i} className={wanted ? 'wanted' : undefined} style={{ '--i': i + 1 } as CSSProperties}>
          {art}
          <span className="thread-said"><Said s={l}/>{caption && <small>{caption}</small>}</span>
        </li>;
      })}
    </ol>
    {end(told.last, told.links.length + 1)}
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
