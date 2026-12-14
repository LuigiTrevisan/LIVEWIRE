import { useState } from 'react';
import { t, tn } from './i18n';
import type { Artist } from './types';
import type { MbArtist } from './music';
import { imagePage, imageUrl, lifeLine, type BandMember, type BandProfile } from './bandProfile';
import { fetchProfile, searchBands, sureMatch } from './bandLookup';

const years = (m: BandMember) => (m.from || m.to ? `${m.from ?? '?'}–${m.current ? '' : m.to ?? '?'}` : '');

/** The band's photo, where and when it's from, and its members, from MusicBrainz. */
export function BandFacts({ artist, onSave }: { artist: Artist; onSave: (mbid: string, profile: BandProfile) => Promise<void> }) {
  const [state, setState] = useState<'idle' | 'busy' | 'choose'>('idle');
  const [hits, setHits] = useState<MbArtist[]>([]);
  const [note, setNote] = useState('');
  const [brokenImage, setBrokenImage] = useState(false);
  const p = artist.profile;

  const take = async (mbid: string) => {
    setState('busy'); setNote('');
    try { await onSave(mbid, await fetchProfile(mbid)); setState('idle'); setHits([]); }
    catch (e) { setNote(e instanceof Error ? t(e.message) : t('Music lookup is not available right now.')); setState('idle'); }
  };
  const find = async () => {
    setState('busy'); setNote('');
    try {
      const found = await searchBands(artist.name);
      const sure = sureMatch(found, artist.name, artist.genre);
      if (sure) { await take(sure.mbid); return; }
      if (!found.length) { setNote(t('MusicBrainz has no band by that name.')); setState('idle'); return; }
      setHits(found.slice(0, 6)); setState('choose');
    } catch (e) { setNote(e instanceof Error ? t(e.message) : t('Music lookup is not available right now.')); setState('idle'); }
  };

  if (!p || !artist.mbid) {
    return <div className="band-facts empty">
      {state === 'choose'
        ? <>
          <p className="muted-note">{t('Which one is it?')}</p>
          <ul className="band-choices">
            {hits.map(h => <li key={h.mbid}><button type="button" onClick={() => void take(h.mbid)}><b>{h.name}</b><small>{[h.hint, h.country, h.genre].filter(Boolean).join(' · ') || ' '}</small></button></li>)}
          </ul>
          <button type="button" className="plain-link" onClick={() => setState('idle')}>{t('None of these')}</button>
        </>
        : <button type="button" className="ghost-button" disabled={state === 'busy'} onClick={() => void find()}>{state === 'busy' ? t('Looking it up…') : t('Get details from MusicBrainz')}</button>}
      {note && <p className="muted-note small" role="status">{note}</p>}
    </div>;
  }

  const current = p.members.filter(m => m.current), past = p.members.filter(m => !m.current);
  const facts = [lifeLine(p), p.genres.slice(0, 4).join(', ')].filter(Boolean);
  return <div className="band-facts">
    {p.image && !brokenImage && <figure className="band-photo">
      <img src={imageUrl(p.image)} alt={artist.name} loading="lazy" onError={() => setBrokenImage(true)}/>
      <figcaption><a href={imagePage(p.image)} target="_blank" rel="noreferrer">{t('Photo: Wikimedia Commons')}</a></figcaption>
    </figure>}
    {facts.map((f, i) => <p key={i} className={i ? 'band-genres' : 'band-life'}>{f}</p>)}
    {current.length > 0 && <>
      <div className="form-label">{t('MEMBERS /')} {current.length}</div>
      <ul className="band-members">{current.map(m => <li key={m.mbid}><b>{m.name}</b><small>{[m.roles.join(', '), years(m)].filter(Boolean).join(' · ')}</small></li>)}</ul>
    </>}
    {past.length > 0 && <details className="band-past">
      <summary>{tn(past.length, '{n} past member', '{n} past members')}</summary>
      <ul className="band-members">{past.map(m => <li key={m.mbid}><b>{m.name}</b><small>{[m.roles.join(', '), years(m)].filter(Boolean).join(' · ')}</small></li>)}</ul>
    </details>}
    <p className="band-source">
      <a href={`https://musicbrainz.org/artist/${artist.mbid}`} target="_blank" rel="noreferrer">MusicBrainz</a>
      {' · '}<button type="button" className="plain-link" disabled={state === 'busy'} onClick={() => void take(artist.mbid!)}>{state === 'busy' ? t('Updating…') : t('Update')}</button>
    </p>
    {note && <p className="muted-note small" role="status">{note}</p>}
  </div>;
}
