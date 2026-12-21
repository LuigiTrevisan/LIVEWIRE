import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { t, tn } from './i18n';
import { Modal, FilterChips } from './components';
import { fmtDate } from './format';
import { Cover } from './MusicPage';
import type { Album, Artist, ConcertEvent } from './types';
import { shelfNames, stageToShelf, type ShelfName } from './credits';
import { useCredits } from './useCredits';
import { Hub, useSeat } from './Loaders';

type Tab = 'people' | 'places' | 'labels' | 'stage';

/** Who is behind your CDs, and how the bands you saw connect to them. */
export function PeopleSheet({ albums, events, artists, onOpenAlbum, onClose }: {
  albums: Album[]; events: ConcertEvent[]; artists: Artist[]; onOpenAlbum: (a: Album) => void; onClose: () => void;
}) {
  const c = useCredits(albums, events, artists);
  // The disc drops onto the hub when a run finishes.
  const seated = useSeat(!!c.progress && !c.progress.stopped);
  const names = useMemo(() => shelfNames(albums, c.sheets, c.bands), [albums, c.sheets, c.bands]);
  const links = useMemo(() => stageToShelf(albums, c.sheets, c.bands, c.seen), [albums, c.sheets, c.bands, c.seen]);
  const [tab, setTab] = useState<Tab>('people');
  const [open, setOpen] = useState<string | null>(null);
  const read = Object.keys(c.sheets).length;
  const left = c.todo.cds + c.todo.bands;
  const minutes = Math.max(1, Math.round((c.todo.cds * 3 + c.todo.bands * 1.5) * 1.1 / 60));
  const list: ShelfName[] = tab === 'people' ? names.people : tab === 'places' ? names.places : tab === 'labels' ? names.labels : [];

  return <Modal title={t('Behind the records')} kicker={t('CREDITS / MUSICBRAINZ')} onClose={onClose} wide>
    <h2 className="modal-title">{t('Behind the records')}</h2>
    <p className="modal-sub">{t('The producers, studios, labels and players that turn up across your CDs, and the people linking bands you saw to records you own.')}</p>
    <div className="art-finder">
      {c.progress && !c.progress.stopped
        ? <><Hub done={c.progress.done} total={c.progress.total}/><span>{t('Reading credits… {done} of {total}', { done: c.progress.done, total: c.progress.total })}</span><button type="button" className="plain-link" onClick={c.stop}>{t('Stop')}</button></>
        : <>
          {seated && <Hub seated/>}
          {c.loaded && left > 0 && <button type="button" className="ghost-button" onClick={c.readAll}><Search size={14}/> {t('Read the credits ({n} left, about {m} min)', { n: left, m: minutes })}</button>}
          <span>{tn(read, 'Credits read for {n} CD.', 'Credits read for {n} CDs.')}</span>
          {c.progress?.stopped && <span className="art-warn">{t('Stopped: {why}', { why: c.progress.stopped })}</span>}
        </>}
    </div>
    <FilterChips label={t('Show')} value={tab} onChange={v => { setTab(v); setOpen(null); }} options={[
      { value: 'people', label: t('People'), count: names.people.length },
      { value: 'places', label: t('Studios'), count: names.places.length },
      { value: 'labels', label: t('Labels'), count: names.labels.length },
      { value: 'stage', label: t('Stage to shelf'), count: links.length },
    ]}/>
    {tab !== 'stage' && (list.length
      ? <ul className="credit-list">
        {list.map(n => <li key={n.mbid} className={open === n.mbid ? 'open' : ''}>
          <button type="button" className="credit-head" aria-expanded={open === n.mbid} onClick={() => setOpen(o => (o === n.mbid ? null : n.mbid))}>
            <span className="credit-name"><b>{n.name}</b><small>{[roleSummary(n), tn(n.albums.length, '{n} CD', '{n} CDs'), n.artists > 1 ? tn(n.artists, '{n} band', '{n} bands') : null].filter(Boolean).join(' · ')}</small></span>
            <span className="credit-covers">{n.albums.slice(0, 4).map(x => <Cover key={x.album.id} album={x.album} size={30}/>)}</span>
          </button>
          {open === n.mbid && <ul className="credit-albums">
            {n.albums.map(x => <li key={x.album.id}><button type="button" onClick={() => onOpenAlbum(x.album)}>
              <Cover album={x.album} size={36}/><span><b>{x.album.title}</b><small>{[x.album.artist, x.album.year, x.roles.join(', ')].filter(Boolean).join(' · ')}</small></span>
            </button></li>)}
          </ul>}
        </li>)}
      </ul>
      : <p className="empty-state">{read ? t('Nothing shared across two or more of your CDs yet.') : t('Read the credits first.')}</p>)}
    {tab === 'stage' && (links.length
      ? <ul className="credit-list">
        {links.map(l => <li key={`${l.person.mbid}|${l.seen.sheet.mbid}`} className="open">
          <div className="credit-head static">
            <span className="credit-name"><b>{l.person.name}</b><small>{l.person.mbid === l.seen.sheet.mbid ? t('You saw them live {when}', { when: whenSeen(l.seen.dates) }) : t('In {band}, seen live {when}', { band: l.seen.name, when: whenSeen(l.seen.dates) })}</small></span>
          </div>
          <ul className="credit-albums">
            {l.cds.map(x => <li key={x.album.id}><button type="button" onClick={() => onOpenAlbum(x.album)}>
              <Cover album={x.album} size={36}/><span><b>{x.album.title}</b><small>{[x.album.artist, x.how].join(' · ')}</small></span>
            </button></li>)}
          </ul>
        </li>)}
      </ul>
      : <p className="empty-state">{c.seen.length ? t('No links between the bands you saw and your CDs yet.') : t('Read the credits first: this needs the members of the bands you saw.')}</p>)}
    <p className="muted-note">{t('Credits come from MusicBrainz, written by volunteers: some CDs have none yet.')}</p>
  </Modal>;
}

function roleSummary(n: ShelfName): string {
  const count = new Map<string, number>();
  for (const a of n.albums) for (const r of a.roles) count.set(r, (count.get(r) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([r]) => r).join(', ');
}

function whenSeen(dates: string[]): string {
  const d = [...dates].sort();
  if (!d.length) return '';
  return d.length === 1 ? fmtDate(d[0]) : tn(d.length, '{n} time', '{n} times') + ` (${fmtDate(d[d.length - 1])})`;
}
