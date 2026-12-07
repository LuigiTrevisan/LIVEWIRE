import { useEffect, useState } from 'react';
import { Check, ExternalLink, Search } from 'lucide-react';
import { t, tn } from './i18n';
import { Modal } from './components';
import { api } from './api';
import { fmtDate } from './format';
import { formatSetlistText, parseSetlistText, planSetlist, setlistSongCount } from './setlist';
import type { SetlistCandidate, SetlistSet } from './setlist';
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

/**
 * Find a setlist on setlist.fm and keep it as your own, or type one in. Looking one up only
 * proposes it: it is saved when you press Save, after you've had the chance to fix it.
 */
export function SetlistModal({ event, artistName, onClose, onSave, busy }: {
  event: ConcertEvent;
  artistName: string;
  onClose: () => void;
  onSave: (sets: SetlistSet[] | null, sourceUrl: string | null) => Promise<void>;
  busy: boolean;
}) {
  const had = !!event.setlist?.length;
  const [text, setText] = useState(formatSetlistText(event.setlist));
  const [source, setSource] = useState<string | null>(null);
  const [found, setFound] = useState<SetlistCandidate[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [error, setError] = useState('');
  const canSearch = !!event.event_date && !!artistName;

  const search = async () => {
    if (!event.event_date || searching) return;
    setSearching(true); setLookupError(''); setFound(null);
    try { setFound(await api.findSetlists(artistName, event.event_date)); }
    catch (err) { setLookupError(err instanceof Error ? err.message : t('Setlist lookup is not available right now.')); }
    finally { setSearching(false); }
  };
  useEffect(() => { if (!had && canSearch) void search(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (c: SetlistCandidate) => { setText(formatSetlistText(c.sets)); setSource(c.url); setError(''); };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const plan = planSetlist(parseSetlistText(text));
    if (!plan.ok) { setError(t(plan.error)); return; }
    if (!plan.value && !had) { onClose(); return; }
    try { await onSave(plan.value, plan.value ? source : null); }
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
      {found && found.length === 0 && <p className="muted-note">{t('No setlist found for that night yet. You can type it in below.')}</p>}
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
        <textarea rows={12} value={text} onChange={e => { setText(e.target.value); setSource(null); }} placeholder={t('One song per line. Start a line with # for a new set, like # Encore.')} aria-label={t('Setlist, one song per line')}/>
      </label>
      <p className="muted-note small">{songs > 0 ? tn(songs, '{n} song', '{n} songs') + ' · ' : ''}{t('Edit it freely: this is your own note of the night.')}</p>

      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="primary-button full" type="submit" disabled={busy}>{busy ? t('Saving…') : <><Check size={16}/> {text.trim() || !had ? t('SAVE') : t('REMOVE SETLIST')}</>}</button>
    </form>
  </Modal>;
}
