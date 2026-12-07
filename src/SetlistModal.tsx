import { useEffect, useState } from 'react';
import { Check, ExternalLink, Search } from 'lucide-react';
import { t, tn } from './i18n';
import { Modal } from './components';
import { api } from './api';
import { fmtDate, today } from './format';
import { formatSetlistText, parseSetlistText, planSetlist, setlistSongCount } from './setlist';
import type { RecentSetlists, SetlistCandidate, SetlistSet } from './setlist';
import type { ConcertEvent } from './types';

/** setlist.fm asks to be credited wherever its data is used. */
const fromSetlistFm = (url: string | null | undefined) => {
  try { return !!url && new URL(url).hostname.replace(/^www\./, '').endsWith('setlist.fm'); } catch { return false; }
};

/** The saved setlist, numbered per set, with the source credited when it came from setlist.fm. */
export function SetlistView({ sets, source }: { sets: SetlistSet[]; source?: string | null }) {
  let n = 0;
  return <div className="setlist">
    {sets.map((s, i) => <div key={i} className="setlist-set">
      {s.name && <div className="setlist-name">{s.name}</div>}
      <ol start={n + 1}>{s.songs.map((song, j) => { n++; return <li key={j}>{song}</li>; })}</ol>
    </div>)}
    {fromSetlistFm(source) && <a className="setlist-credit" href={source ?? undefined} target="_blank" rel="noreferrer">{t('via setlist.fm')} <ExternalLink size={11}/></a>}
  </div>;
}

const where = (c: SetlistCandidate) => [c.venue, c.city, c.country].filter(Boolean).join(', ') || c.artist;
const songsIn = (sets: SetlistSet[]) => sets.reduce((a, x) => a + x.songs.length, 0);

/** What to offer when the night itself has no setlist yet: the likely list, then the shows it comes from. */
function RecentBlock({ recent, upcoming, mentionMiss, onPick, onPickLikely }: {
  recent: RecentSetlists; upcoming: boolean; mentionMiss: boolean;
  onPick: (c: SetlistCandidate) => void; onPickLikely: () => void;
}) {
  if (!recent.recent.length) return <p className="muted-note">{t('No recent setlists found for this band. You can type it in below.')}</p>;
  const likely = recent.likely;
  return <>
    <p className="muted-note">{upcoming ? t('Setlists are added after a show, so here is what the band has been playing lately.') : t('That night has no setlist on setlist.fm yet. Here is what the band has been playing lately.')}</p>
    {recent.tourAsked && mentionMiss && <p className="muted-note">{t('No shows of "{tour}" on setlist.fm yet, so these are the band\'s latest shows.', { tour: recent.tourAsked })}</p>}
    {likely && <>
      <div className="form-label">{t('LIKELY SETLIST')}</div>
      <ul className="setlist-found"><li>
        <button type="button" onClick={onPickLikely} aria-label={t('Use the likely setlist')}>
          <strong>{t('Use the likely setlist')} · {tn(songsIn(likely.sets), '{n} song', '{n} songs')}</strong>
          <small>{[recent.tour, tn(likely.basedOn, 'worked out from {n} recent show', 'worked out from {n} recent shows')].filter(Boolean).join(' · ')}</small>
        </button>
      </li></ul>
    </>}
    <div className="form-label">{recent.tour ? t('RECENT SHOWS ON {tour}', { tour: recent.tour.toUpperCase() }) : t('RECENT SHOWS')}</div>
    <ul className="setlist-found">{recent.recent.map(c => <li key={c.id}>
      <button type="button" onClick={() => onPick(c)} aria-label={t('Use this setlist: {name}', { name: where(c) })}>
        <strong>{where(c)}</strong>
        <small>{[c.date ? fmtDate(c.date) : null, tn(songsIn(c.sets), '{n} song', '{n} songs')].filter(Boolean).join(' · ')}</small>
      </button>
    </li>)}</ul>
  </>;
}

/**
 * Find a setlist on setlist.fm and keep it as your own, or type one in. Looking one up only
 * proposes it: it is saved when you press Save, after you've had the chance to fix it.
 */
export function SetlistModal({ event, artistName, sharedNight, onClose, onSave, busy }: {
  event: ConcertEvent;
  artistName: string;
  /** Other bands play the same night, so the name on the show may be another band's tour. */
  sharedNight: boolean;
  onClose: () => void;
  /** sourceUrl is the page the list comes from (setlist.fm or anywhere else), or null for none. */
  onSave: (sets: SetlistSet[] | null, sourceUrl: string | null) => Promise<void>;
  busy: boolean;
}) {
  const had = !!event.setlist?.length;
  const [text, setText] = useState(formatSetlistText(event.setlist));
  // Where the list comes from. It starts as the link already saved on the show, and picking a setlist.fm result fills it in.
  const [link, setLink] = useState(event.setlist_url ?? '');
  const [found, setFound] = useState<SetlistCandidate[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [error, setError] = useState('');
  const canSearch = !!event.event_date && !!artistName;

  const [recent, setRecent] = useState<RecentSetlists | null>(null);
  // The band's own tour first. Failing that, the name of the show: on a night of its own that is usually the tour, but on a shared
  // night it may be another band's, so then a miss is not worth mentioning.
  const ownTour = event.tour?.trim() || null;
  const tourHint = ownTour ?? (event.event_name?.trim() || null);
  const mentionMiss = !!ownTour || !sharedNight;
  // Setlists are only written up after a show, so for one that hasn't happened the band's latest nights are the best guide.
  const upcoming = !!event.event_date && event.event_date > today();

  const search = async () => {
    if (!event.event_date || searching) return;
    setSearching(true); setLookupError(''); setFound(null); setRecent(null);
    try {
      const exact = upcoming ? [] : await api.findSetlists(artistName, event.event_date);
      setFound(exact);
      if (exact.length === 0) setRecent(await api.findRecentSetlists(artistName, tourHint));
    }
    catch (err) { setLookupError(err instanceof Error ? err.message : t('Setlist lookup is not available right now.')); }
    finally { setSearching(false); }
  };
  useEffect(() => { if (!had && canSearch) void search(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (c: SetlistCandidate) => { setText(formatSetlistText(c.sets)); if (c.url) setLink(c.url); setError(''); };
  const pickLikely = () => { if (!recent?.likely) return; setText(formatSetlistText(recent.likely.sets)); if (recent.artistUrl) setLink(recent.artistUrl); setError(''); };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const plan = planSetlist(parseSetlistText(text));
    if (!plan.ok) { setError(t(plan.error)); return; }
    if (!plan.value && !had) { onClose(); return; }
    const sourceUrl = link.trim();
    if (sourceUrl && !/^https?:\/\//i.test(sourceUrl)) { setError(t('Setlist link must start with http:// or https://.')); return; }
    try { await onSave(plan.value, sourceUrl || null); }
    catch (err) { setError(err instanceof Error ? err.message : t('Operation failed')); }
  };

  const songs = setlistSongCount(parseSetlistText(text));

  return <Modal title={t('Setlist')} kicker={t('SHOW FILE / PRIVATE COLLECTION')} onClose={onClose}>
    <form className="modal-form" onSubmit={e => { void save(e); }} noValidate>
      <h2 className="modal-title">{t('Setlist')}</h2>
      <div className="modal-sub">{[artistName, event.event_date ? fmtDate(event.event_date) : null].filter(Boolean).join(' · ')}</div>

      {canSearch
        ? <button type="button" className="ghost-button" onClick={() => void search()} disabled={searching}><Search size={14}/> {searching ? t('Looking…') : had || found ? t('Look up again') : t('Find on setlist.fm')}</button>
        : <p className="muted-note">{t('Add the date of the show to look its setlist up.')}</p>}
      {lookupError && <p className="form-error" role="alert">{lookupError}</p>}
      {found && found.length === 0 && recent === null && !searching && <p className="muted-note">{t('No setlist found for that night yet. You can type it in below.')}</p>}
      {recent && <RecentBlock recent={recent} upcoming={upcoming} mentionMiss={mentionMiss} onPick={pick} onPickLikely={pickLikely}/>}
      {found && found.length > 0 && <>
        <div className="form-label">{t('FOUND ON SETLIST.FM')}</div>
        <ul className="setlist-found">{found.map(c => <li key={c.id}>
          <button type="button" onClick={() => pick(c)} aria-label={t('Use this setlist: {name}', { name: [c.venue, c.city].filter(Boolean).join(', ') || c.artist })}>
            <strong>{[c.venue, c.city, c.country].filter(Boolean).join(', ') || c.artist}</strong>
            <small>{[c.date ? fmtDate(c.date) : null, tn(c.sets.reduce((a, s) => a + s.songs.length, 0), '{n} song', '{n} songs')].filter(Boolean).join(' · ')}</small>
          </button>
        </li>)}</ul>
      </>}

      <label className="form-label">{t('SETLIST')}
        <textarea rows={12} value={text} onChange={e => setText(e.target.value)} placeholder={t('One song per line. Start a line with # for a new set, like # Encore.')} aria-label={t('Setlist, one song per line')}/>
      </label>
      <p className="muted-note small">{songs > 0 ? tn(songs, '{n} song', '{n} songs') + ' · ' : ''}{t('Edit it freely: this is your own note of the night.')}</p>
      <label className="form-label">{t('Source link (optional)')}
        <input type="url" inputMode="url" value={link} onChange={e => setLink(e.target.value)} placeholder={t('https://…')}/>
      </label>

      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="primary-button full" type="submit" disabled={busy}>{busy ? t('Saving…') : <><Check size={16}/> {text.trim() || !had ? t('SAVE') : t('REMOVE SETLIST')}</>}</button>
    </form>
  </Modal>;
}
