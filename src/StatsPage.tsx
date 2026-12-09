import { useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { Album, Artist, ConcertEvent, Role } from './types';
import { FilterChips } from './components';
import { countdown, fmtDate } from './format';
import { localeTag, t, tn } from './i18n';
import { ROLE_LABEL } from './nights';
import { computeStats, statYears, type Bar } from './stats';
import { albumYears, computeMusicStats } from './musicStats';

const monthName = (i: number) => new Intl.DateTimeFormat(localeTag(), { month: 'short' }).format(new Date(2001, i, 1)).replace('.', '');
const weekdayName = (i: number) => new Intl.DateTimeFormat(localeTag(), { weekday: 'short' }).format(new Date(2001, 0, 7 + i)).replace('.', ''); // 2001-01-07 was a Sunday
const weekdayLong = (i: number) => new Intl.DateTimeFormat(localeTag(), { weekday: 'long' }).format(new Date(2001, 0, 7 + i));

function money(total: number, currency: string): string {
  try { return new Intl.NumberFormat(localeTag(), { style: 'currency', currency, maximumFractionDigits: total % 1 ? 2 : 0 }).format(total); }
  catch { return `${currency} ${total.toFixed(2)}`; }
}

const leaders = (bars: { value: number }[], peak: number) => peak > 0 && bars.filter(b => b.value === peak).length < bars.filter(b => b.value > 0).length;

function Columns({ bars, label, unit }: { bars: { key: string; label: string; value: number }[]; label: string; unit?: (b: Bar) => string }) {
  const max = Math.max(1, ...bars.map(b => b.value));
  const peak = Math.max(...bars.map(b => b.value));
  const lead = leaders(bars, peak);
  return <div className="columns" role="img" aria-label={`${label}: ${bars.map(b => `${b.label} ${b.value}`).join(', ')}`}>
    {bars.map((b, i) => <div className={`column${lead && b.value === peak ? ' peak' : ''}${b.value === 0 ? ' empty' : ''}`} key={b.key} title={unit?.(b) ?? String(b.value)}>
      <span className="column-val">{b.value || ''}</span>
      <span className="column-bar"><i style={{ height: `${Math.max(b.value ? 4 : 0, (b.value / max) * 100)}%`, animationDelay: `${i * 25}ms` }}/></span>
      <span className="column-label">{b.label}</span>
    </div>)}
  </div>;
}

function Rows({ bars, suffix = '×' }: { bars: Bar[]; suffix?: string }) {
  const max = Math.max(1, ...bars.map(b => b.value));
  const lead = leaders(bars, max);
  return <ol className="rowbars">
    {bars.map((b, i) => <li key={b.key} className={lead && b.value === max ? 'lead' : ''}>
      <span className="rb-label" title={b.label}>{b.label}</span>
      <span className="rb-track"><i style={{ width: `${(b.value / max) * 100}%`, animationDelay: `${i * 60}ms` }}/></span>
      <span className="rb-val">{b.value}{suffix}</span>
    </li>)}
  </ol>;
}

function Panel({ title, wide, children }: { title: string; wide?: boolean; children: React.ReactNode }) {
  return <section className={`stat-panel${wide ? ' wide' : ''}`}><h2>{title}</h2>{children}</section>;
}

export function StatsPage({ events, artists, albums, nameOf, onOpenEvent, onOpenAlbum }: {
  events: ConcertEvent[];
  artists: Artist[];
  albums: Album[];
  onOpenAlbum: (a: Album) => void;
  nameOf: (e: ConcertEvent) => string;
  onOpenEvent: (e: ConcertEvent) => void;
}) {
  const years = useMemo(() => [...new Set([...statYears(events), ...albumYears(albums)])].sort().reverse(), [events, albums]);
  const [pick, setPick] = useState('all');
  const scope = pick === 'all' || years.includes(pick) ? pick : 'all';
  const s = useMemo(() => computeStats(events, artists, scope), [events, artists, scope]);
  const m = useMemo(() => computeMusicStats(albums, artists, scope), [albums, artists, scope]);
  const ears = useMemo(() => {
    const measured = events.filter(e => e.loudness && (scope === 'all' || (e.event_date ?? '').startsWith(scope)));
    const name = (e: ConcertEvent) => artists.find(a => a.id === e.artist_id)?.name ?? e.artist_name ?? '';
    return {
      nights: measured.length,
      over100: measured.reduce((n, e) => n + e.loudness!.over100, 0),
      dose: Math.round(measured.reduce((n, e) => n + e.loudness!.dose, 0)),
      loudest: [...measured].sort((a, b) => b.loudness!.leq - a.loudness!.leq).slice(0, 5).map(e => ({ e, name: name(e) })),
    };
  }, [events, artists, scope]);
  const hasMusic = albums.length > 0;
  const pad = (n: number) => String(n).padStart(2, '0');
  const busiest = s.weekdays.some(n => n > 0) ? s.weekdays.indexOf(Math.max(...s.weekdays)) : -1;
  const roleTotal = Object.values(s.roles).reduce((a, b) => a + b, 0);
  const roleOrder: Role[] = ['headliner', 'cohead', 'opener', 'act'];

  const tiles: [string, number][] = [[t('Nights out'), s.nights], [t('Bands seen'), s.bands], [t('Venues'), s.venues], [t('Cities'), s.cities]];

  return <section className="page stats-page">
    <div className="page-heading">
      <div>
        <p className="page-kicker">{s.first ? t('Since {date}', { date: fmtDate(s.first) }) : t('Nothing logged yet')}{s.upcoming > 0 && ` · ${tn(s.upcoming, '{n} night ahead', '{n} nights ahead')}`}</p>
        <h1>{t('The stats')}</h1>
      </div>
    </div>

    {years.length > 0 && <FilterChips label={t('Filter by year')} value={scope} onChange={setPick} options={[
      { value: 'all', label: t('All time') },
      ...years.map(y => ({ value: y, label: y })),
    ]}/>}

    {s.nights === 0 ? <div className={`poster-empty${hasMusic ? ' compact' : ''}`}>
      <h2>{t('No nights to count yet')}</h2>
      <p>{scope === 'all' ? t('No attended shows yet.') : t('No shows marked as attended in {year}.', { year: scope })}</p>
    </div> : <>
      <dl className="stat-tiles">
        {tiles.map(([label, value], i) => <div key={label} style={{ animationDelay: `${i * 70}ms` }}><dd>{pad(value)}</dd><dt>{label}</dt></div>)}
      </dl>
      {s.last && <p className="stat-note">
        {t('Last show: {date}', { date: fmtDate(s.last) })}
        {s.daysSinceLast !== null && s.daysSinceLast > 0 && ` · ${countdown(s.last)}`}
        {s.countries > 1 && ` · ${tn(s.countries, '{n} country', '{n} countries')}`}
      </p>}

      <div className="stats-grid">
        {s.timeline.bars.length > 0 && <Panel wide title={s.timeline.kind === 'year' ? t('Nights per year') : t('Nights per month')}>
          <Columns label={s.timeline.kind === 'year' ? t('Nights per year') : t('Nights per month')}
            bars={s.timeline.kind === 'year' ? s.timeline.bars : s.timeline.bars.map(b => ({ ...b, label: monthName(Number(b.key) - 1) }))}
            unit={b => tn(b.value, '{n} night', '{n} nights')}/>
        </Panel>}

        {s.topBands.length > 0 && <Panel title={t('Most seen bands')}><Rows bars={s.topBands}/></Panel>}
        {s.topVenues.length > 0 && <Panel title={t('Favourite venues')}><Rows bars={s.topVenues}/></Panel>}
        {s.topCities.length > 1 && <Panel title={t('Cities')}><Rows bars={s.topCities}/></Panel>}
        {s.genres.length > 0 && <Panel title={t('Sounds you chase')}><Rows bars={s.genres} suffix=""/></Panel>}
        {ears.nights > 0 && <Panel title={t('Your ears')}>
          <div className="rating-head">
            <strong>{Math.round(ears.over100)}</strong>
            <span>{t('min over 100 dB(A) · {n} nights measured', { n: ears.nights })}</span>
          </div>
          <ol className="rowbars">
            {ears.loudest.map(x => <li key={x.e.id}>
              <span className="rb-label" title={x.name}>{x.name}</span>
              <span className="rb-track"><i style={{ width: `${Math.max(4, ((x.e.loudness!.leq - 80) / Math.max(1, ears.loudest[0].e.loudness!.leq - 80)) * 100)}%` }}/></span>
              <span className="rb-val">{x.e.loudness!.leq}</span>
            </li>)}
          </ol>
          <p className="stat-note">{t('Loudest night: {name}, {db} dB(A) on average. Noise dose over all measured nights: {dose}% of a day’s safe sound.', { name: ears.loudest[0].name, db: ears.loudest[0].e.loudness!.leq, dose: ears.dose })}</p>
        </Panel>}

        {s.ratings.count > 0 && <Panel title={t('How you rate')}>
          <div className="rating-head">
            <strong>{s.ratings.average?.toLocaleString(localeTag(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</strong>
            <span>/10 · {tn(s.ratings.count, '{n} show rated', '{n} shows rated')}</span>
          </div>
          <Columns label={t('Ratings')} bars={s.ratings.histogram.map((v, i) => ({ key: String(i + 1), label: String(i + 1), value: v }))}
            unit={b => tn(b.value, '{n} show', '{n} shows')}/>
          <ol className="best-list">
            {s.ratings.best.slice(0, 3).map(({ event, rating }) => <li key={event.id}>
              <button type="button" onClick={() => onOpenEvent(event)}>
                <b>{rating.toLocaleString(localeTag(), { maximumFractionDigits: 1 })}</b>
                <span>{nameOf(event)}<small>{[fmtDate(event.event_date, ''), event.venue].filter(Boolean).join(' · ')}</small></span>
                <ChevronRight size={14} aria-hidden="true"/>
              </button>
            </li>)}
          </ol>
        </Panel>}

        {roleTotal > 0 && <Panel title={t('On the bill')}>
          <div className="role-bar" role="img" aria-label={roleOrder.filter(r => s.roles[r]).map(r => `${ROLE_LABEL[r]} ${s.roles[r]}`).join(', ')}>
            {roleOrder.filter(r => s.roles[r] > 0).map(r => <i key={r} className={`role-${r}`} style={{ flexGrow: s.roles[r] }}/>)}
          </div>
          <ul className="role-legend">
            {roleOrder.filter(r => s.roles[r] > 0).map(r => <li key={r}><i className={`role-${r}`}/>{ROLE_LABEL[r]}<b>{s.roles[r]}</b></li>)}
          </ul>
          {s.roles.opener > 0 && <p className="stat-note">{tn(s.roles.opener, 'You caught {n} band as an opener.', 'You caught {n} bands as openers.')}</p>}
        </Panel>}

        {busiest >= 0 && <Panel title={t('Which night')}>
          <Columns label={t('Nights by weekday')} bars={s.weekdays.map((v, i) => ({ key: String(i), label: weekdayName(i), value: v }))}
            unit={b => tn(b.value, '{n} night', '{n} nights')}/>
          <p className="stat-note">{t('Most of your nights fall on {day}.', { day: weekdayLong(busiest) })}</p>
        </Panel>}

        {s.spend.length > 0 && <Panel title={t('Tickets')}>
          <ul className="spend-list">
            {s.spend.map(x => <li key={x.currency}><strong>{money(x.total, x.currency)}</strong><span>{tn(x.tickets, '{n} ticket', '{n} tickets')}</span></li>)}
          </ul>
        </Panel>}
      </div>
    </>}

    {hasMusic && <>
      <h2 className="stats-section">{t('The music')}</h2>
      <dl className="stat-tiles music-tiles">
        {([[t('CDs owned'), m.cds], [t('Bands with CDs'), m.bands], [t('To buy'), m.buy], [t('To hear'), m.listen]] as [string, number][]).map(([label, value], i) =>
          <div key={label} style={{ animationDelay: `${i * 70}ms` }}><dd>{pad(value)}</dd><dt>{label}</dt></div>)}
      </dl>
      {scope !== 'all' && <p className="stat-note">{t('CDs and spending count what you bought in {year}. To buy and To hear are as they are today.', { year: scope })}</p>}

      <div className="stats-grid">
        {m.timeline.bars.some(b => b.value > 0) && <Panel wide title={m.timeline.kind === 'year' ? t('CDs bought per year') : t('CDs bought per month')}>
          <Columns label={m.timeline.kind === 'year' ? t('CDs bought per year') : t('CDs bought per month')}
            bars={m.timeline.kind === 'year' ? m.timeline.bars : m.timeline.bars.map(b => ({ ...b, label: monthName(Number(b.key) - 1) }))}
            unit={b => tn(b.value, '{n} CD', '{n} CDs')}/>
          {m.timeline.undated > 0 && <p className="stat-note">{tn(m.timeline.undated, '{n} CD has no purchase date.', '{n} CDs have no purchase date.')}</p>}
        </Panel>}

        {m.topBands.length > 0 && <Panel title={t('Bands with the most CDs')}><Rows bars={m.topBands}/></Panel>}
        {m.decades.length > 1 && <Panel title={t('Releases by decade')}><Columns label={t('Releases by decade')} bars={m.decades} unit={b => tn(b.value, '{n} CD', '{n} CDs')}/></Panel>}

        {m.ratings.count > 0 && <Panel title={t('Best albums')}>
          <div className="rating-head">
            <strong>{m.ratings.average?.toLocaleString(localeTag(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</strong>
            <span>/10 · {tn(m.ratings.count, '{n} album rated', '{n} albums rated')}</span>
          </div>
          <Columns label={t('Ratings')} bars={m.ratings.histogram.map((v, i) => ({ key: String(i + 1), label: String(i + 1), value: v }))} unit={b => tn(b.value, '{n} album', '{n} albums')}/>
          <ol className="best-list">
            {m.ratings.best.map(a => <li key={a.id}>
              <button type="button" onClick={() => onOpenAlbum(a)}>
                <b>{(a.rating as number).toLocaleString(localeTag(), { maximumFractionDigits: 1 })}</b>
                <span>{a.title}<small>{[a.artist, a.year].filter(Boolean).join(' · ')}</small></span>
                <ChevronRight size={14} aria-hidden="true"/>
              </button>
            </li>)}
          </ol>
        </Panel>}

        {(m.spend.length > 0 || m.shopping.length > 0) && <Panel title={t('Spent on CDs')}>
          <ul className="spend-list">
            {m.spend.map(x => <li key={x.currency}><strong>{money(x.total, x.currency)}</strong><span>{tn(x.cds, '{n} CD', '{n} CDs')}</span></li>)}
          </ul>
          {m.shopping.length > 0 && <p className="stat-note">{t('Shopping list: {amount}', { amount: m.shopping.map(x => money(x.total, x.currency)).join(' + ') })}</p>}
        </Panel>}

        {m.unseen.total > 0 && <Panel title={t('You own the CD, never saw them live')}>
          <ul className="name-chips">{m.unseen.names.map(n => <li key={n}>{n}</li>)}{m.unseen.total > m.unseen.names.length && <li className="more">{t('+{n} more', { n: m.unseen.total - m.unseen.names.length })}</li>}</ul>
        </Panel>}
        {m.uncollected.total > 0 && <Panel title={t('Seen live, no CD yet')}>
          <ul className="name-chips">{m.uncollected.names.map(n => <li key={n}>{n}</li>)}{m.uncollected.total > m.uncollected.names.length && <li className="more">{t('+{n} more', { n: m.uncollected.total - m.uncollected.names.length })}</li>}</ul>
        </Panel>}
      </div>
    </>}
  </section>;
}
