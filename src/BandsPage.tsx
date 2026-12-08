import { useMemo, useState } from 'react';
import { t, tn } from './i18n';
import { ChevronRight, Plus, Search, Shirt } from 'lucide-react';
import type { Album, Artist, ArtistStatus, ConcertEvent } from './types';
import { Jacket } from './Jacket';
import { ActionMenu, FilterChips } from './components';
import { fmtDate, norm, statusLabel, today } from './format';
import { phaseOf } from './shows';
import { featuringEvents } from './status';

export type BandFilter = 'all' | ArtistStatus;

const letterOf = (name: string) => {
  const c = norm(name).charAt(0).toUpperCase();
  return /[A-Z]/.test(c) ? c : '#';
};

export function BandsPage({ artists, events, albums, onOpenAlbum, query, onQuery, filter, onFilter, onOpen, onAdd, onEdit, onDelete }: {
  artists: Artist[];
  events: ConcertEvent[];
  albums: Album[];
  onOpenAlbum: (a: Album) => void;
  query: string; onQuery: (v: string) => void;
  filter: BandFilter; onFilter: (f: BandFilter) => void;
  onOpen: (a: Artist) => void;
  onAdd: () => void;
  onEdit: (a: Artist) => void;
  onDelete: (a: Artist) => void;
}) {
  const now = today();
  const [jacket, setJacket] = useState(false);

  const list = useMemo(() => {
    const q = norm(query);
    return artists
      .filter(a => (filter === 'all' || a.status === filter) && (!q || norm(a.name).includes(q) || norm(a.genre).includes(q)))
      .sort((a, b) => norm(a.name).localeCompare(norm(b.name)));
  }, [artists, filter, query]);

  const groups = useMemo(() => {
    const m = new Map<string, Artist[]>();
    for (const a of list) { const l = letterOf(a.name); m.set(l, [...(m.get(l) ?? []), a]); }
    return [...m.entries()];
  }, [list]);

  const whenFor = (a: Artist): string | null => {
    const mine = featuringEvents(a, events);
    if (a.status === 'ticketed') {
      const next = mine.filter(e => e.ticket_status === 'purchased' && phaseOf(e, now) === 'upcoming').sort((x, y) => x.event_date!.localeCompare(y.event_date!))[0];
      return next ? fmtDate(next.event_date) : null;
    }
    if (a.status === 'attended') {
      const seen = mine.filter(e => e.ticket_status === 'attended' && e.event_date).sort((x, y) => y.event_date!.localeCompare(x.event_date!));
      if (!seen.length) return null;
      const n = mine.filter(e => e.ticket_status === 'attended').length;
      return `${n > 1 ? `${n}× · ` : ''}${fmtDate(seen[0].event_date)}`;
    }
    return null;
  };

  const counts = (s: ArtistStatus) => artists.filter(a => a.status === s).length;
  const showJump = !query && groups.length > 5;

  return <section className="page">
    <div className="page-heading">
      <div><p className="page-kicker">{tn(artists.length, '{n} band', '{n} bands')}</p><h1>{t('The bands')}</h1></div>
      <button className="primary-button" onClick={onAdd}><Plus size={16}/> {t('Add band')}</button>
    </div>
    <div className="music-tools"><button type="button" className="ghost-button" onClick={() => setJacket(true)}><Shirt size={14}/> {t('Jacket')}</button></div>
    {jacket && <Jacket artists={artists} albums={albums} events={events} onClose={() => setJacket(false)} onOpenBand={a => { setJacket(false); onOpen(a); }} onOpenAlbum={a => { setJacket(false); onOpenAlbum(a); }}/>}
    <label className="search-box"><Search size={16}/><input value={query} onChange={e => onQuery(e.target.value)} placeholder={t('Find a band…')} aria-label={t('Search bands')} type="search"/></label>
    <FilterChips label={t('Filter bands')} value={filter} onChange={onFilter} options={[
      { value: 'all', label: t('All'), count: artists.length },
      { value: 'want', label: t('On the list'), count: counts('want') },
      { value: 'ticketed', label: t('Ticket secured'), count: counts('ticketed') },
      { value: 'attended', label: t('Seen live'), count: counts('attended') },
    ]}/>
    {showJump && <nav className="jump" aria-label={t('Jump to letter')}>
      {groups.map(([l]) => <button key={l} onClick={() => document.getElementById(`band-${l}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>{l}</button>)}
    </nav>}
    {groups.map(([letter, items]) => <section key={letter} id={`band-${letter}`} className="letter-group">
      <h2 className="group-head">{letter}</h2>
      <ul className="band-list">
        {items.map(a => {
          const when = whenFor(a);
          return <li className="band" key={a.id}>
            <button className="band-main" onClick={() => onOpen(a)}>
              <span className="band-name">{a.name}<small>{a.genre ? t(a.genre) : t('Genre not set')}</small></span>
              <span className={`band-status ${a.status}`}>{statusLabel[a.status]}{when && <small>{when}</small>}</span>
              <ChevronRight size={16} className="chev"/>
            </button>
            <ActionMenu label={t('Actions for {name}', { name: a.name })} items={[
              { label: t('Edit'), onSelect: () => onEdit(a) },
              { label: t('Delete'), danger: true, onSelect: () => onDelete(a) },
            ]}/>
          </li>;
        })}
      </ul>
    </section>)}
    {list.length === 0 && <p className="empty-state">{t('No band matches.')}</p>}
  </section>;
}
