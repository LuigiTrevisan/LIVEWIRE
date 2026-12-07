import { PosterStrip, type PosterItem } from './Posters';
import { t, tn } from './i18n';
import { useMemo } from 'react';
import { ChevronRight, Ticket } from 'lucide-react';
import type { Artist, ConcertEvent } from './types';
import { countdown, daysBetween, fmtDate, today } from './format';
import { billWith, groupNights, needsAttendanceCheck, sectionShows } from './shows';
import { featuringEvents } from './status';

const where = (e: ConcertEvent) => [e.venue, e.city].filter(Boolean).join(' · ');

export function Wall({ artists, events, onOpenEvent, onOpenArtist, onLog, onGoBands, onGoShows, posters, onOpenPoster, onGoPosters }: {
  artists: Artist[];
  events: ConcertEvent[];
  onOpenEvent: (e: ConcertEvent) => void;
  onOpenArtist: (a: Artist) => void;
  onLog: () => void;
  onGoBands: (status: 'want' | 'ticketed' | 'attended') => void;
  onGoShows: (filter: 'upcoming' | 'attended' | 'past') => void;
  posters: PosterItem[];
  onOpenPoster: (list: PosterItem[], item: PosterItem) => void;
  onGoPosters: () => void;
}) {
  const now = today();
  const nameOf = (e: ConcertEvent) => artists.find(a => a.id === e.artist_id)?.name ?? e.artist_name ?? t('Unknown band');

  const counts = useMemo(() => ({
    want: artists.filter(a => a.status === 'want').length,
    ticketed: artists.filter(a => a.status === 'ticketed').length,
    attended: artists.filter(a => a.status === 'attended').length,
  }), [artists]);

  // One ticket per night (a shared bill is a single ticket), however many of its bands you are counting.
  const ticketCount = useMemo(() => groupNights(events.filter(e => e.ticket_status === 'purchased'), nameOf).length, [events, artists]); // eslint-disable-line react-hooks/exhaustive-deps

  const { upcoming, tbd } = useMemo(() => sectionShows(events, nameOf, now), [events, artists, now]); // eslint-disable-line react-hooks/exhaustive-deps
  const next = upcoming.find(e => e.ticket_status === 'purchased') ?? upcoming[0];
  const nextNight = next ? groupNights(upcoming, nameOf).find(n => n.events.includes(next)) : undefined;

  // Ticketed shows other than the featured one, grouped so a shared bill is one ticket.
  const ticketNights = useMemo(() => {
    const held = [...upcoming, ...tbd].filter(e => e.ticket_status === 'purchased' && !nextNight?.events.includes(e));
    return groupNights(held, nameOf).sort((a, b) => {
      const aDate = a.events[0]?.event_date ?? '';
      const bDate = b.events[0]?.event_date ?? '';
      if (aDate && bDate) return aDate.localeCompare(bDate) || nameOf(a.events[0]).localeCompare(nameOf(b.events[0]));
      if (aDate) return -1;
      if (bDate) return 1;
      return nameOf(a.events[0]).localeCompare(nameOf(b.events[0]));
    });
  }, [upcoming, tbd, nextNight, artists]);

  // Bands flagged "ticket secured" by hand with no ticket on any logged show. A ticket whose
  // date has passed is not "missing details": the "Did you go?" nudge above covers it.
  const undocumented = useMemo(() => artists.filter(a => a.status === 'ticketed'
    && !featuringEvents(a, events).some(e => e.ticket_status === 'purchased')), [artists, events]);

  const passed = events.filter(e => needsAttendanceCheck(e, now));

  const seen = useMemo(() => {
    const dated = events.filter(e => e.ticket_status === 'attended')
      .sort((a, b) => (b.event_date ?? '').localeCompare(a.event_date ?? ''));
    // A band that only played the bill still counts as seen: point at the attended show it played.
    const own = new Set(dated.map(e => e.artist_id));
    const bare = artists.filter(a => a.status === 'attended' && !own.has(a.id)).sort((a, b) => a.name.localeCompare(b.name))
      .map(a => ({ artist: a, show: featuringEvents(a, dated)[0] }));
    return { dated, bare };
  }, [events, artists]);
  const SEEN_LIMIT = 6;
  const seenRows = [
    ...seen.dated.map(e => ({ key: e.id, name: nameOf(e), sub: [fmtDate(e.event_date, t('Date not logged')), where(e)].filter(Boolean).join(' · '), rating: e.rating, open: () => onOpenEvent(e) })),
    ...seen.bare.map(({ artist: a, show }) => show
      ? { key: a.id, name: a.name, sub: [t('On the bill with {name}', { name: nameOf(show) }), fmtDate(show.event_date, t('Date not logged'))].join(' · '), rating: null as number | null, open: () => onOpenEvent(show) }
      : { key: a.id, name: a.name, sub: t('No show logged yet'), rating: null as number | null, open: () => onOpenArtist(a) }),
  ];

  return <section className="page wall">
    <div className="hero-slab">
      <h1 aria-label={t('Livewire')}>{t('LIVE')}<br/><em>{t('WIRE')}</em></h1>
      <div className="hero-stats" role="group" aria-label={t('Your collection')}>
        <button onClick={() => onGoBands('attended')}><strong>{String(counts.attended).padStart(2, '0')}</strong><span>{t('Bands seen')}</span></button>
        <button onClick={() => onGoBands('ticketed')}><strong>{String(ticketCount).padStart(2, '0')}</strong><span>{tn(ticketCount, 'ticket', 'tickets')} {tn(counts.ticketed, 'for {n} band', 'for {n} bands')}</span></button>
        <button onClick={() => onGoBands('want')}><strong>{String(counts.want).padStart(2, '0')}</strong><span>{t('Bands to catch')}</span></button>
      </div>
    </div>

    {passed.length > 0 && <div className="nudge" role="status">
      <span>{passed.length === 1 ? t('{name} has passed.', { name: nameOf(passed[0]) }) : t('{n} shows have passed.', { n: passed.length })} {t('Did you go?')}</span>
      <button className="plain-link" onClick={() => onGoShows('past')}>{t('Review')}</button>
    </div>}

    <section className="content-section">
      <div className="section-title"><h2>{t('Next up')}</h2><button className="plain-link" onClick={() => onGoShows('upcoming')}>{t('All shows')} <ChevronRight size={14}/></button></div>
      {next && nextNight ? (() => {
        const lead = nextNight.events[0];
        return <button className={`next-card${daysBetween(lead.event_date!, now) <= 14 ? ' soon' : ''}`} onClick={() => onOpenEvent(lead)}>
          <span className="next-when"><strong>{countdown(lead.event_date!, now)}</strong><small>{fmtDate(lead.event_date)}</small></span>
          <span className="next-what">
            <strong>{nameOf(lead)}</strong>
            {billWith(nextNight.events, nameOf).length > 0 && <em>{t('With')} {billWith(nextNight.events, nameOf).join(', ')}</em>}
            <span>{[lead.event_name, where(lead)].filter(Boolean).join(' · ') || t('Venue not recorded')}</span>
          </span>
          <ChevronRight size={20}/>
        </button>;
      })() : <p className="empty-state">{t('Nothing on the calendar.')} <button className="plain-link inline" onClick={onLog}>{t('Log a show')}</button> {t('when a ticket is booked.')}</p>}
    </section>

    {(ticketNights.length > 0 || undocumented.length > 0) && <section className="content-section">
      <div className="section-title"><h2>{t('Your tickets')}</h2></div>
      <div className="ticket-grid">
        {ticketNights.map(n => {
          const e = n.events[0];
          const soon = e.event_date && daysBetween(e.event_date, now) <= 14;
          return <button key={n.key} className={`ticket${soon ? ' soon' : ''}`} onClick={() => onOpenEvent(e)}>
            <span className="ticket-body">
              <small>{e.event_date ? `${fmtDate(e.event_date)}` : t('Date to confirm')}</small>
              <strong>{nameOf(e)}</strong>
              {billWith(n.events, nameOf).length > 0 && <em>{t('With')} {billWith(n.events, nameOf).join(', ')}</em>}
              <span>{where(e) || e.event_name || t('Venue not recorded')}</span>
            </span>
            <span className="ticket-stub"><Ticket size={14}/>{e.event_date ? countdown(e.event_date, now) : t('No date yet')}<ChevronRight size={14}/></span>
          </button>;
        })}
        {undocumented.map(a => <button key={a.id} className="ticket" onClick={() => onOpenArtist(a)}>
          <span className="ticket-body"><small>{t('Date to confirm')}</small><strong>{a.name}</strong><span>{t(a.genre)}</span></span>
          <span className="ticket-stub"><Ticket size={14}/>{t('Add the details')}<ChevronRight size={14}/></span>
        </button>)}
      </div>
    </section>}

    <section className="content-section">
      <div className="section-title"><h2>{t('Already witnessed')}</h2><button className="plain-link" onClick={() => onGoShows('attended')}>{t('History')} <ChevronRight size={14}/></button></div>
      {seenRows.length ? <>
        <ol className="witness-list">
          {seenRows.slice(0, SEEN_LIMIT).map(r => <li key={r.key}><button onClick={r.open}>
            <strong>{r.name}</strong>
            <span className="witness-sub">{r.sub}</span>
            {r.rating != null && <span className="witness-rating">{r.rating}<small>/10</small></span>}
          </button></li>)}
        </ol>
        {seenRows.length > SEEN_LIMIT && <button className="plain-link more" onClick={() => onGoShows('attended')}>{t('+ {n} more', { n: seenRows.length - SEEN_LIMIT })}</button>}
      </> : <p className="empty-state">{t('Your first show is waiting to be logged.')}</p>}
    </section>

    <PosterStrip items={posters} onOpen={i => onOpenPoster(posters, i)} onAll={onGoPosters}/>
  </section>;
}
