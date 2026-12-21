import { useMemo, useState } from 'react';
import { Archive, ChevronDown, Guitar, ClipboardList, Dices, Disc3, LayoutGrid, List, ListMusic, PenLine, Plus, ScanLine, Search, UserPlus, Users, Waypoints } from 'lucide-react';
import { Hub, useSeat } from './Loaders';
import { t, tn } from './i18n';
import { localeTag } from './i18n';
import type { Album, AlbumStatus, Artist, ConcertEvent } from './types';
import { PeopleSheet } from './People';
import { ThreadBoard } from './Thread';
import { ActionMenu, FilterChips } from './components';
import { norm, statusLabel } from './format';
import { albumCover, bandOfAlbum, findDuplicate, musicTotals, sortAlbums, sortByRating } from './music';
import type { CoverSource } from './music';
import { ALBUM_STATUS_LABEL } from './MusicLabels';
import { normName } from './status';
import { CdViewer } from './Spines';
import { Crate } from './Crate';
import { Roll } from './Roll';
import { useAlbumArt } from './useAlbumArt';
import { api } from './api';
import { byTuning } from './tabs';
import { SpotifyLine } from './SpotifyPanel';
import type { SpotifyStatus } from './api';
import { factFor, useTabFacts, useTabFill, type TabFill } from './useTabs';

export const money = (n: number, currency = 'BRL') => {
  try { return new Intl.NumberFormat(localeTag(), { style: 'currency', currency, maximumFractionDigits: 2 }).format(n); } catch { return `${currency} ${Math.round(n)}`; }
};

const VIEW_KEY = 'livewire-music-view';
type MusicView = 'list' | 'covers' | 'crate';
const savedView = (): MusicView => { try { const v = localStorage.getItem(VIEW_KEY); return v === 'covers' ? v : v === 'crate' || v === 'spines' ? 'crate' : 'list'; } catch { return 'list'; } };

export function Cover({ album, size = 56 }: { album: CoverSource; size?: number | 'fill' }) {
  const src = albumCover(album);
  const [broken, setBroken] = useState<string | null>(null);
  return <span className="cover" style={size === 'fill' ? { width: '100%', aspectRatio: '1' } : { width: size, height: size }} aria-hidden="true">
    {src && broken !== src ? <img src={src} alt="" loading="lazy" decoding="async" onError={() => setBroken(src)}/> : <Disc3 size={size === 'fill' ? 28 : Math.round(size * 0.42)}/>}
  </span>;
}

export function MusicPage({ albums, artists, events, list, onList, query, onQuery, onAdd, onDiscography, onPaste, onScan, onHeard, onOpen, onEdit, onDelete, onMove, onQueue, onAddBand, onOpenBand, spotify, onSpotify }: {
  /** The To hear playlist on Spotify, shown above that list. */
  spotify: SpotifyStatus | null; onSpotify: () => void;
  albums: Album[];
  artists: Artist[];
  events: ConcertEvent[];
  list: AlbumStatus;
  onList: (s: AlbumStatus) => void;
  query: string; onQuery: (v: string) => void;
  onAdd: () => void;
  onDiscography: () => void;
  onPaste: () => void;
  onScan: () => void;
  onHeard: (a: Album) => void;
  onOpen: (a: Album) => void;
  onEdit: (a: Album) => void;
  onDelete: (a: Album) => void;
  onMove: (a: Album, to: AlbumStatus) => void;
  onQueue: (a: Album) => void;
  onAddBand: (name: string) => void;
  onOpenBand: (a: Artist) => void;
}) {
  const [order, setOrder] = useState<'band' | 'rating' | 'tuning'>('band');
  const byRating = order === 'rating';
  const byTune = order === 'tuning';
  const tabFacts = useTabFacts();
  const [view, setView] = useState<MusicView>(savedView);
  const chooseView = (v: MusicView) => { setView(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* not saved, still applied */ } };
  const totals = useMemo(() => musicTotals(albums), [albums]);
  const shown = useMemo(() => {
    const q = norm(query);
    const rows = albums.filter(a => a.status === list && (!q || norm(a.artist).includes(q) || norm(a.title).includes(q)));
    return byRating ? sortByRating(rows) : sortAlbums(rows);
  }, [albums, list, query, byRating]);
  const flat = byRating;
  const fill = useTabFill(byTune ? shown : [], tabFacts);
  /** By tuning: from E standard down to the lowest, then the albums with no guitar tabs, then the ones not looked up yet. */
  const tunings = useMemo(() => {
    if (!byTune) return [];
    const m = new Map<string, { name: string; notes: number[] | null; items: Album[] }>();
    for (const a of shown) {
      const f = factFor(tabFacts, a);
      const k = f ? (f.main ?? '~none') : '~unchecked';
      const g = m.get(k) ?? { name: f ? (f.main ?? t('No guitar tabs found')) : t('Not looked up yet'), notes: f?.notes ?? null, items: [] };
      g.items.push(a); m.set(k, g);
    }
    const rest = (k: string) => (k === '~unchecked' ? 2 : k === '~none' ? 1 : 0);
    return [...m.entries()].sort(([ka, a], [kb, b]) => rest(ka) - rest(kb) || byTuning(a.notes, b.notes)).map(([k, g]) => ({ key: k, ...g }));
  }, [byTune, shown, tabFacts]);
  const covers = view === 'covers';
  const crate = view === 'crate';
  const [pulled, setPulled] = useState<string | null>(null);
  const [rolling, setRolling] = useState(false);
  const [credits, setCredits] = useState(false);
  const [threading, setThreading] = useState(false);
  const finder = useAlbumArt(crate);
  const pictured = useSeat(!!finder.progress && !finder.progress.stopped);
  const { art } = finder;
  const withMbid = shown.filter(a => a.mbid);
  const checked = withMbid.filter(a => art[a.id]?.checked);
  const found = (k: 'back' | 'disc') => checked.filter(a => art[a.id]?.[k]).length;
  const groups = useMemo(() => {
    if (flat) return shown.length ? [shown] : [];
    const m = new Map<string, Album[]>();
    for (const a of shown) { const k = normName(a.artist); m.set(k, [...(m.get(k) ?? []), a]); }
    return [...m.values()];
  }, [shown, flat]);

  const spent = Object.entries(totals.spent).map(([c, n]) => money(n, c)).join(' + ');
  const target = (() => {
    const by: Record<string, number> = {};
    for (const a of albums) if (a.status === 'buy' && a.price) by[a.currency || 'BRL'] = (by[a.currency || 'BRL'] ?? 0) + a.price;
    return Object.entries(by).map(([c, n]) => money(n, c)).join(' + ');
  })();

  return <section className="page">
    <div className="page-heading">
      <div><p className="page-kicker">{tn(totals.owned, '{n} CD', '{n} CDs')}{totals.bands > 0 && ` · ${tn(totals.bands, '{n} band', '{n} bands')}`}</p><h1>{t('The music')}</h1></div>
      <ActionMenu label={t('Add album')} buttonClass="primary-button" trigger={<><Plus size={16}/> {t('Add album')} <ChevronDown size={14}/></>} items={[
        { label: t('Type it in'), icon: <PenLine size={15}/>, onSelect: onAdd },
        { label: t('Pick from a discography'), icon: <ListMusic size={15}/>, onSelect: onDiscography },
        { label: t('Paste a list'), icon: <ClipboardList size={15}/>, onSelect: onPaste },
        { label: t('Scan to check'), icon: <ScanLine size={15}/>, onSelect: onScan },
      ]}/>
    </div>
    <div className="music-tools">
      {albums.some(a => a.status !== 'buy') && <button type="button" className="ghost-button" onClick={() => setRolling(true)}><Dices size={14}/> {t('Roll')}</button>}
      {api.hasServer() && albums.some(a => a.status === 'owned' && a.mbid) && <>
        <button type="button" className="ghost-button" onClick={() => setThreading(true)}><Waypoints size={14}/> {t('The thread')}</button>
        <button type="button" className="ghost-button" onClick={() => setCredits(true)}><Users size={14}/> {t('Behind the records')}</button>
      </>}
    </div>
    <label className="search-box"><Search size={16}/><input value={query} onChange={e => onQuery(e.target.value)} placeholder={t('Find a band or album…')} aria-label={t('Search albums')} type="search"/></label>
    <FilterChips label={t('Filter albums')} value={list} onChange={onList} options={[
      { value: 'owned', label: ALBUM_STATUS_LABEL.owned, count: totals.owned },
      { value: 'buy', label: ALBUM_STATUS_LABEL.buy, count: totals.buy },
      { value: 'listen', label: ALBUM_STATUS_LABEL.listen, count: totals.listen },
      { value: 'heard', label: ALBUM_STATUS_LABEL.heard, count: totals.heard },
    ]}/>
    {list === 'listen' && <SpotifyLine status={spotify} onOpen={onSpotify}/>}
    {albums.some(a => a.status === list) && <div className="sort-row" role="group" aria-label={t('Sort albums')}>
      <button type="button" className={order === 'band' ? 'chosen' : ''} aria-pressed={order === 'band'} onClick={() => setOrder('band')}>{t('By band')}</button>
      <button type="button" className={byRating ? 'chosen' : ''} aria-pressed={byRating} onClick={() => setOrder('rating')}>{t('Best rated')}</button>
      {api.hasServer() && <button type="button" className={byTune ? 'chosen' : ''} aria-pressed={byTune} onClick={() => { setOrder('tuning'); chooseView('list'); }}>{t('By tuning')}</button>}
      <span className="view-toggle" role="group" aria-label={t('View')}>
        <button type="button" className={view === 'list' ? 'chosen' : ''} aria-pressed={view === 'list'} aria-label={t('List')} onClick={() => chooseView('list')}><List size={15}/></button>
        <button type="button" className={covers ? 'chosen' : ''} aria-pressed={covers} aria-label={t('Covers')} onClick={() => chooseView('covers')}><LayoutGrid size={15}/></button>
        <button type="button" className={crate ? 'chosen' : ''} aria-pressed={crate} aria-label={t('Crate')} onClick={() => chooseView('crate')}><Archive size={15}/></button>
      </span>
    </div>}
    {list === 'owned' && (spent || totals.average !== null) && <p className="music-note">{[spent && t('Spent on CDs: {amount}', { amount: spent }), totals.average !== null && t('Average rating: {avg} · {n} rated', { avg: totals.average, n: totals.rated })].filter(Boolean).join(' · ')}</p>}
    {list === 'buy' && target && <p className="music-note">{t('Shopping list: {amount}', { amount: target })}</p>}

    {covers && shown.length > 0 && <ul className="cover-grid">
      {shown.map(a => <li key={a.id}><button type="button" onClick={() => onOpen(a)} aria-label={t('Open {name}', { name: a.title })}>
        <span className="cover-art"><Cover album={a} size="fill"/>{a.rating != null && <span className="cover-rating" aria-label={t('Rated {n} out of 10', { n: a.rating })}>{a.rating}</span>}</span>
        <b>{a.title}</b>
        <small>{[a.artist, a.year].filter(Boolean).join(' · ')}</small>
      </button></li>)}
    </ul>}
    {crate && shown.length > 0 && api.hasServer() && withMbid.length > 0 && <div className="art-finder">
      {finder.progress && !finder.progress.stopped
        ? <><Hub done={finder.progress.done} total={finder.progress.total}/><span>{t('Looking for CD pictures… {done} of {total}', { done: finder.progress.done, total: finder.progress.total })}</span><button type="button" className="plain-link" onClick={finder.stop}>{t('Stop')}</button></>
        : <>
          {pictured && <Hub seated/>}
          {checked.length < withMbid.length && <button type="button" className="ghost-button" onClick={() => finder.findAll(shown)}><Search size={14}/> {t('Find back covers and discs')}</button>}
          {checked.length > 0 && <span>{t('Real pictures found: {back} back covers · {disc} discs (of {n} albums checked)', { back: found('back'), disc: found('disc'), n: checked.length })}</span>}
          {finder.progress?.stopped && <span className="art-warn">{t('Stopped: {why}', { why: finder.progress.stopped })}</span>}
        </>}
    </div>}
    {crate && shown.length > 0 && <Crate albums={shown} onPull={a => setPulled(a.id)}/>}
    {threading && <ThreadBoard albums={albums} events={events} artists={artists} onOpenAlbum={a => { setThreading(false); onOpen(a); }} onClose={() => setThreading(false)}/>}
    {credits && <PeopleSheet albums={albums} events={events} artists={artists} onOpenAlbum={a => { setCredits(false); onOpen(a); }} onClose={() => setCredits(false)}/>}
    {rolling && <Roll albums={albums} onClose={() => setRolling(false)} onOpen={a => { setRolling(false); onOpen(a); }}/>}
    {pulled && <CdViewer albums={shown} startId={pulled} art={art} loaded={finder.loaded} looking={finder.looking} onLookup={a => finder.look(a)} onClose={() => setPulled(null)} onDetails={a => { setPulled(null); onOpen(a); }}/>}
    {byTune && view === 'list' && <TabBar fill={fill}/>}
    {byTune && view === 'list' && tunings.map(g => <section key={g.key} className="album-group">
      <h2 className="group-head">{g.name}<span>{g.items.length}</span></h2>
      <ul className="album-list">
        {g.items.map(a => { const f = factFor(tabFacts, a); return <li className="album" key={a.id}>
          <Cover album={a}/>
          <button type="button" className="album-main" onClick={() => onOpen(a)} aria-label={t('Open {name}', { name: a.title })}>
            <span className="album-title">{a.title}</span>
            <small>{[a.artist, a.year, f && f.tabbed > 0 && t('{n} of {total} tabbed', { n: f.tabbed, total: f.total })].filter(Boolean).join(' · ')}</small>
          </button>
        </li>; })}
      </ul>
    </section>)}
    {!byTune && view === 'list' && groups.map(items => {
      const band = flat ? undefined : bandOfAlbum(items[0], artists);
      return <section key={flat ? 'flat' : normName(items[0].artist)} className="album-group">
        {!flat && <div className="album-group-head">
          <h2 className="group-head">{items[0].artist}</h2>
          {band
            ? <button type="button" className={`band-chip ${band.status}`} onClick={() => onOpenBand(band)}>{statusLabel[band.status]}</button>
            : <button type="button" className="band-chip add" onClick={() => onAddBand(items[0].artist)}><UserPlus size={12}/> {t('Add to bands I want to see')}</button>}
        </div>}
        <ul className="album-list">
          {items.map(a => <li className="album" key={a.id}>
            <Cover album={a}/>
            <button type="button" className="album-main" onClick={() => onOpen(a)} aria-label={t('Open {name}', { name: a.title })}>
              <span className="album-title">{a.title}</span>
              <small>{[flat ? a.artist : null, a.year, a.edition, a.label].filter(Boolean).join(' · ') || ' '}</small>
              {(a.price ?? 0) > 0 && <small className="album-price">{money(a.price!, a.currency || 'BRL')}</small>}
            </button>
            {a.rating != null && <span className="album-rating" aria-label={t('Rated {n} out of 10', { n: a.rating })}>{a.rating}<small>/10</small></span>}
            <ActionMenu label={t('Actions for {name}', { name: a.title })} items={[
              ...(a.status === 'listen' || a.status === 'buy' ? [{ label: t('I heard it…'), onSelect: () => onHeard(a) }] : []),
              ...(a.status !== 'owned' ? [{ label: t('Move to collection'), onSelect: () => onMove(a, 'owned') }] : []),
              ...(a.status === 'listen' || a.status === 'heard' ? [{ label: t('Move to to-buy'), onSelect: () => onMove(a, 'buy') }] : []),
              ...(a.status === 'buy' || a.status === 'heard' ? [{ label: t('Move to to-hear'), onSelect: () => onMove(a, 'listen') }] : []),
              ...((a.status === 'owned' || a.status === 'buy') && !findDuplicate(albums, a.artist, a.title, a.id, 'listen') ? [{ label: t('Also add to to-hear'), onSelect: () => onQueue(a) }] : []),
              { label: t('Edit'), onSelect: () => onEdit(a) },
              { label: t('Delete'), danger: true, onSelect: () => onDelete(a) },
            ]}/>
          </li>)}
        </ul>
      </section>;
    })}
    {shown.length === 0 && (albums.length === 0
      ? <div className="empty-state-card"><h2>{t('No albums yet.')}</h2><button className="primary-button" onClick={onAdd}><Plus size={16}/> {t('Add your first album')}</button></div>
      : <p className="empty-state">{query ? t('No albums match.') : list === 'owned' ? t('No CDs in the collection yet.') : list === 'buy' ? t('Nothing on the to-buy list.') : list === 'heard' ? t('Nothing heard yet. Use “I heard it…” on an album in the to-hear queue.') : t('Nothing in the to-hear queue.')}</p>)}
  </section>;
}

/** Above the shelf sorted by tuning: how many albums are not looked up yet, and the run's progress. */
function TabBar({ fill }: { fill: TabFill }) {
  const r = fill.run;
  if (r && !r.over) return <div className="art-finder"><span>{t('Looking up tunings… {done} of {total}', { done: r.done, total: r.total })}</span><button type="button" className="plain-link" onClick={fill.stop}>{t('Stop')}</button></div>;
  if (!fill.missing.length && !r?.stopped) return null;
  return <div className="art-finder">
    {r?.stopped && <span>{r.stopped === t('Stopped.') ? r.stopped : t('Stopped: {why}', { why: r.stopped })}</span>}
    {fill.missing.length > 0 && <button type="button" className="ghost-button" onClick={fill.start}><Guitar size={14}/> {tn(fill.missing.length, 'Look up the tuning of {n} album', 'Look up the tunings of {n} albums')}</button>}
  </div>;
}
