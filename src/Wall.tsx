import { PosterStrip, type PosterItem } from './Posters';
import { t, tn } from './i18n';
import { useMemo, useState } from 'react';
import { usePosterPalette, useTheme } from './themesReact';
import { ChevronRight } from 'lucide-react';
import { Ticket } from './Ticket';
import { paletteOf } from './posterPalette';
import type { Artist, ConcertEvent } from './types';
import { countdown, daysBetween, fmtDate, today } from './format';
import { billParts, groupNights, needsAttendanceCheck, sectionShows } from './shows';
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
  const dayPalette = usePosterPalette();
  const chosen = useTheme();
  const NUDGE_KEY = 'livewire-poster-nudge';
  const [nudgeGone, setNudgeGone] = useState(() => { try { return localStorage.getItem(NUDGE_KEY) === now; } catch { return false; } });
  const dismissNudge = () => { setNudgeGone(true); try { localStorage.setItem(NUDGE_KEY, now); } catch { /* shown again next visit */ } };
  const nameOf = (e: ConcertEvent) => artists.find(a => a.id === e.artist_id)?.name ?? e.artist_name ?? t('Unknown band');

  const counts = useMemo(() => ({
    want: artists.filter(a => a.status === 'want').length,
    ticketed: artists.filter(a => a.status === 'ticketed').length,
    attended: artists.filter(a => a.status === 'attended').length,
  }), [artists]);

  const ticketCount = useMemo(() => groupNights(events.filter(e => e.ticket_status === 'purchased'), nameOf).length, [events, artists]); // eslint-disable-line react-hooks/exhaustive-deps

  const { upcoming, tbd } = useMemo(() => sectionShows(events, nameOf, now), [events, artists, now]); // eslint-disable-line react-hooks/exhaustive-deps
  const next = upcoming.find(e => e.ticket_status === 'purchased') ?? upcoming[0];
  const nextNight = next ? groupNights(upcoming, nameOf).find(n => n.events.includes(next)) : undefined;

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

    {dayPalette && chosen !== 'poster' && !nudgeGone && <div className="nudge" role="status">
      <span>{t("Tonight's show has its own colours. Pick \"Poster\" in the palette menu to use them everywhere.")}</span>
      <button className="plain-link" onClick={dismissNudge}>{t('Got it')}</button>
    </div>}

    {passed.length > 0 && <div className="nudge" role="status">
      <span>{passed.length === 1 ? t('{name} has passed.', { name: nameOf(passed[0]) }) : t('{n} shows have passed.', { n: passed.length })} {t('Did you go?')}</span>
      <button className="plain-link" onClick={() => onGoShows('past')}>{t('Review')}</button>
    </div>}

    <section className="content-section">
      <div className="section-title"><h2>{t('Next up')}</h2><button className="plain-link" onClick={() => onGoShows('upcoming')}>{t('All shows')} <ChevronRight size={14}/></button></div>
      {next && nextNight ? (() => {
        const lead = nextNight.events[0];
        const bill = billParts(nextNight.events, nameOf);
        return <div className="ticket-grid single"><Ticket id={nextNight.key} date={lead.event_date} now={now} hot top={bill.top} withNames={bill.with} palette={paletteOf(nextNight.events)}
          venue={[lead.event_name, where(lead)].filter(Boolean).join(' · ') || t('Venue not recorded')} onOpen={() => onOpenEvent(lead)}/></div>;
      })() : <p className="empty-state">{t('Nothing on the calendar.')} <button className="plain-link inline" onClick={onLog}>{t('Log a show')}</button> {t('when a ticket is booked.')}</p>}
    </section>

    {(ticketNights.length > 0 || undocumented.length > 0) && <section className="content-section">
      <div className="section-title"><h2>{t('Your tickets')}</h2></div>
      <div className="ticket-grid">
        {ticketNights.map(n => {
          const e = n.events[0];
          const bill = billParts(n.events, nameOf);
          return <Ticket key={n.key} id={n.key} date={e.event_date} now={now} hot={!!e.event_date && daysBetween(e.event_date, now) <= 14}
            top={bill.top} withNames={bill.with} palette={paletteOf(n.events)} venue={where(e) || e.event_name || t('Venue not recorded')} onOpen={() => onOpenEvent(e)}/>;
        })}
        {undocumented.map(a => <Ticket key={a.id} id={a.id} now={now} top={[a.name]} venue={t(a.genre)} hint={t('Add the details')} onOpen={() => onOpenArtist(a)}/>)}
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
      </> : <p className="empty-state">{t('No shows yet.')}</p>}
    </section>

    <PosterStrip items={posters} onOpen={i => onOpenPoster(posters, i)} onAll={onGoPosters}/>
  </section>;
}
