import { useMemo } from 'react';
import { Check, ChevronRight, Plus, Search } from 'lucide-react';
import type { Artist, ConcertEvent } from './types';
import { ActionMenu, FilterChips } from './components';
import type { ActionMenuItem } from './components';
import { countdown, dateParts, norm, place, ticketLabel, today } from './format';
import { billWith, groupNights, needsAttendanceCheck, phaseOf, sectionShows } from './shows';
import type { Night } from './shows';

export type EventFilter = 'all' | 'upcoming' | 'past' | 'attended' | 'none';

const where = place;

function DateBlock({ date }: { date?: string | null }) {
  if (!date) return <span className="date-block tbd"><b>TBD</b><small>date</small></span>;
  const p = dateParts(date);
  return <span className="date-block"><b>{p.day}</b><small>{p.month}</small><small>{p.year}</small></span>;
}

export function ShowsPage({ artists, events, query, onQuery, filter, onFilter, onOpen, onLog, onEdit, onDelete, onMarkAttended, onAddToNight }: {
  artists: Artist[];
  events: ConcertEvent[];
  query: string; onQuery: (v: string) => void;
  filter: EventFilter; onFilter: (f: EventFilter) => void;
  onOpen: (e: ConcertEvent) => void;
  onLog: () => void;
  onEdit: (e: ConcertEvent) => void;
  onDelete: (e: ConcertEvent) => void;
  onMarkAttended: (e: ConcertEvent) => void;
  onAddToNight: (e: ConcertEvent) => void;
}) {
  const now = today();
  const nameOf = (e: ConcertEvent) => artists.find(a => a.id === e.artist_id)?.name ?? e.artist_name ?? 'Unknown band';

  const visible = useMemo(() => {
    const q = norm(query);
    return events.filter(e => {
      if (q) {
        const hay = norm([nameOf(e), e.event_name, e.venue, e.city, e.state, e.country, ...(e.lineup ?? [])].filter(Boolean).join(' '));
        if (!hay.includes(q)) return false;
      }
      const phase = phaseOf(e, now);
      switch (filter) {
        case 'upcoming': return phase !== 'past';
        case 'past': return phase === 'past';
        case 'attended': return e.ticket_status === 'attended';
        case 'none': return e.ticket_status === 'none';
        default: return true;
      }
    });
  }, [events, artists, query, filter, now]); // eslint-disable-line react-hooks/exhaustive-deps

  const sections = useMemo(() => sectionShows(visible, nameOf, now), [visible, artists, now]); // eslint-disable-line react-hooks/exhaustive-deps

  const counts = useMemo(() => {
    const all = events.map(e => phaseOf(e, now));
    return {
      all: events.length,
      upcoming: all.filter(p => p !== 'past').length,
      past: all.filter(p => p === 'past').length,
      attended: events.filter(e => e.ticket_status === 'attended').length,
      none: events.filter(e => e.ticket_status === 'none').length,
    };
  }, [events, now]);

  const menu = (e: ConcertEvent): ActionMenuItem[] => [
    ...(e.ticket_status !== 'attended' ? [{ label: 'Mark attended', onSelect: () => onMarkAttended(e) }] : []),
    { label: 'Edit', onSelect: () => onEdit(e) },
    ...(e.event_date || e.event_name ? [{ label: 'Add another band to this night', onSelect: () => onAddToNight(e) }] : []),
    { label: 'Delete', danger: true, onSelect: () => onDelete(e) },
  ];

  const statusLine = (e: ConcertEvent) => {
    if (e.ticket_status === 'attended') return <span className="status attended">Attended{e.rating != null ? <i> · {e.rating}/10</i> : null}</span>;
    if (needsAttendanceCheck(e, now)) return <span className="status">Ticket · date passed</span>;
    if (e.ticket_status === 'purchased') return <span className="status ticketed">Ticket secured{e.event_date && e.event_date >= now ? <i> · {countdown(e.event_date, now)}</i> : null}</span>;
    return <span className="status">{ticketLabel.none}</span>;
  };

  const withLine = (names: string[]) => names.length > 0 && <span className="show-with">With {names.join(', ')}</span>;

  const prompt = (e: ConcertEvent) => needsAttendanceCheck(e, now) && <div className="show-prompt">
    <span>This date has passed. Did you go?</span>
    <button className="ghost-button" onClick={() => onMarkAttended(e)}><Check size={14}/> Mark attended</button>
  </div>;

  const renderNight = (n: Night) => {
    if (n.events.length === 1) {
      const e = n.events[0];
      return <li className="show" key={n.key}>
        <button className="show-main" onClick={() => onOpen(e)}>
          <DateBlock date={e.event_date}/>
          <span className="show-info">
            <strong>{nameOf(e)}</strong>
            {withLine(billWith([e], nameOf))}
            <span className="show-where">{[e.event_name, where(e)].filter(Boolean).join(' · ') || 'Details not recorded'}</span>
            {statusLine(e)}
          </span>
          <ChevronRight size={16} className="chev"/>
        </button>
        <ActionMenu label={`Actions for ${nameOf(e)}`} items={menu(e)}/>
        {prompt(e)}
      </li>;
    }
    const head = n.events[0];
    const actKeys = new Set(n.events.map(x => norm(nameOf(x))));
    return <li className="show night" key={n.key}>
      <div className="night-head">
        <DateBlock date={head.event_date}/>
        <span className="show-info">
          <strong className="night-title">{head.event_name || head.venue}</strong>
          <span className="show-where">{place({ venue: head.event_name ? head.venue : null, city: head.city, state: head.state })}</span>
        </span>
      </div>
      <ul className="night-acts">
        {n.events.map(e => <li key={e.id}>
          <button className="show-main" onClick={() => onOpen(e)}>
            <span className="show-info"><strong>{nameOf(e)}</strong>{withLine(billWith([e], nameOf).filter(name => !actKeys.has(norm(name))))}{statusLine(e)}</span>
            <ChevronRight size={16} className="chev"/>
          </button>
          <ActionMenu label={`Actions for ${nameOf(e)}`} items={menu(e)}/>
          {prompt(e)}
        </li>)}
      </ul>
    </li>;
  };

  const block = (title: string, list: ConcertEvent[]) => list.length > 0 && <section className="show-section" key={title}>
    <h2 className="group-head">{title}<span>{list.length}</span></h2>
    <ul className="show-list">{groupNights(list, nameOf).map(renderNight)}</ul>
  </section>;

  return <section className="page">
    <div className="page-heading">
      <div><p className="page-kicker">{events.length} {events.length === 1 ? 'show' : 'shows'} logged</p><h1>The shows</h1></div>
      <button className="primary-button" onClick={onLog} disabled={artists.length === 0}><Plus size={16}/> Log a show</button>
    </div>
    <label className="search-box"><Search size={16}/><input value={query} onChange={e => onQuery(e.target.value)} placeholder="Search band, tour, venue, city…" aria-label="Search shows" type="search"/></label>
    <FilterChips label="Filter shows" value={filter} onChange={onFilter} options={[
      { value: 'all', label: 'All', count: counts.all },
      { value: 'upcoming', label: 'Upcoming', count: counts.upcoming },
      { value: 'past', label: 'Past', count: counts.past },
      { value: 'attended', label: 'Attended', count: counts.attended },
      { value: 'none', label: 'No ticket', count: counts.none },
    ]}/>
    {block('Upcoming', sections.upcoming)}
    {block('Date to confirm', sections.tbd)}
    {block('History', sections.past)}
    {visible.length === 0 && <p className="empty-state">{events.length === 0 ? 'No shows in the log yet.' : 'No shows match.'}</p>}
  </section>;
}
