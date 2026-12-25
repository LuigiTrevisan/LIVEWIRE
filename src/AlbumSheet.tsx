import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Guitar, Pause, Pencil, Play } from 'lucide-react';
import type { Album } from './types';
import { Modal } from './components';
import { Cover } from './MusicPage';
import { ALBUM_STATUS_LABEL } from './MusicLabels';
import { appleSearchUrl, clock, previewFor, spotifyUrl, type AlbumPreview } from './preview';
import { t } from './i18n';
import { fmtDate } from './format';
import { api } from './api';
import { tabUrl, type TabFact } from './tabs';
import { factFor, findTabs, useTabFacts } from './useTabs';

type Load = { state: 'loading' } | { state: 'ready'; preview: AlbumPreview } | { state: 'none' } | { state: 'failed' };

export function AlbumSheet({ album, lists, onEdit, onClose }: {
  album: Album;
  lists: Album[];
  onEdit: () => void;
  onClose: () => void;
}) {
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [playing, setPlaying] = useState<number | null>(null);
  const [progress, setProgress] = useState(0);
  const [note, setNote] = useState('');
  const [paused, setPaused] = useState(true);
  const [rym, setRym] = useState<{ avg: number; url: string } | null>(null);
  useEffect(() => {
    let live = true;
    setRym(null);
    api.rymRating(album.artist, album.title).then(r => { if (live) setRym(r); }, () => { /* no rating is fine */ });
    return () => { live = false; };
  }, [album.artist, album.title]);
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let live = true;
    setLoad({ state: 'loading' });
    previewFor({ id: album.id, artist: album.artist, title: album.title, barcode: album.barcode })
      .then(preview => { if (live) setLoad(preview ? { state: 'ready', preview } : { state: 'none' }); })
      .catch(() => { if (live) setLoad({ state: 'failed' }); });
    return () => { live = false; };
  }, [album.id, album.artist, album.title, album.barcode, attempt]);

  useEffect(() => () => { const a = audio.current; if (a) { a.pause(); a.removeAttribute('src'); a.load(); } }, []);

  const tracks = load.state === 'ready' ? load.preview.tracks : [];

  // Tunings, once the tracklist is known. A kept answer is used when it was made from the same number of songs.
  const allTabs = useTabFacts();
  const kept = factFor(allTabs, album);
  const [tabs, setTabs] = useState<TabFact | 'failed' | null>(null);
  useEffect(() => {
    if (!api.hasServer() || load.state !== 'ready') return;
    if (kept && kept.total === load.preview.tracks.length) { setTabs(kept); return; }
    let live = true;
    findTabs({ artist: album.artist, title: album.title }, load.preview.tracks).then(f => { if (live) setTabs(f); }, () => { if (live) setTabs('failed'); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, album.artist, album.title, kept]);
  const tabOf = (n: number) => (tabs && tabs !== 'failed' ? tabs.tracks.find(x => x.n === n) : undefined);
  const play = (i: number) => {
    const a = audio.current, track = tracks[i];
    if (!a || !track?.url) return;
    setNote('');
    if (playing === i && !a.paused) { a.pause(); return; }
    if (playing !== i) { a.src = track.url; setProgress(0); setPlaying(i); }
    void a.play().catch(() => setNote(t('That preview would not play.')));
  };
  const next = (from: number) => {
    const j = tracks.findIndex((x, k) => k > from && x.url);
    if (j >= 0) play(j); else { setPlaying(null); setProgress(0); }
  };

  const tags = [...lists].sort((a, b) => ['owned', 'buy', 'listen', 'heard'].indexOf(a.status) - ['owned', 'buy', 'listen', 'heard'].indexOf(b.status));
  const rated = lists.find(l => l.rating != null);

  // The same album may be on several lists: any copy the coach pitched carries its note.
  const coach = [album, ...lists].find(a => a.coach)?.coach ?? null;
  return <Modal title={album.title} kicker={t('THE MUSIC')} onClose={onClose}>
    <div className="album-sheet">
      <div className="heard-album">
        <Cover album={album} size={88}/>
        <span>
          <strong>{album.title}</strong>
          <small>{[album.artist, album.year].filter(Boolean).join(' · ')}</small>
          <span className="album-sheet-tags">
            {tags.map(l => <em key={l.id}>{ALBUM_STATUS_LABEL[l.status]}</em>)}
            {rated && <em className="rated">{rated.rating}/10</em>}
            {rym && <a className="rym-rating" href={rym.url} target="_blank" rel="noopener noreferrer">{t('RYM {avg}', { avg: rym.avg.toFixed(2) })}</a>}
          </span>
        </span>
      </div>

      <div className="album-sheet-actions">
        <a className="ghost-button" href={spotifyUrl(album)} target="_blank" rel="noopener noreferrer"><ExternalLink size={14}/> {t('Open in Spotify')}</a>
        <button type="button" className="ghost-button" onClick={onEdit}><Pencil size={14}/> {t('Edit')}</button>
      </div>

      {coach?.pitch && <div className="coach-note">
        <div className="form-label">{t('WHY THE COACH PICKED IT')}</div>
        <p>{coach.pitch}</p>
        <small>{[coach.date && fmtDate(coach.date), coach.lane, coach.kind].filter(Boolean).join(' · ')}</small>
        {coach.verdict && <p className="coach-verdict">{t('You said: “{words}”', { words: coach.verdict })}</p>}
      </div>}

      <div className="form-label">{t('TRACKLIST')}</div>
      {load.state === 'loading' && <p className="muted-note small" role="status">{t('Looking for previews…')}</p>}
      {load.state === 'none' && <p className="muted-note small" role="status">{t('No previews found for this album.')} <a href={appleSearchUrl(album)} target="_blank" rel="noopener noreferrer">{t('Search Apple Music')}</a></p>}
      {load.state === 'failed' && <p className="muted-note small" role="alert">{t('Could not load the previews. Check your connection.')} <button type="button" className="link-button" onClick={() => setAttempt(n => n + 1)}>{t('Try again')}</button></p>}
      {note && <p className="form-error" role="alert">{note}</p>}

      {tracks.length > 0 && <>
        {tabs && tabs !== 'failed' && <p className="tab-line">{tabLine(tabs)}</p>}
        <ol className="track-list">
          {tracks.map((track, i) => <li key={track.n} className={playing === i ? 'on' : ''}>
            <button type="button" className="track-play" disabled={!track.url}
              aria-label={playing === i && !paused ? t('Pause {name}', { name: track.name }) : t('Play {name}', { name: track.name })}
              aria-pressed={playing === i && !paused} onClick={() => play(i)}>
              {playing === i && !paused ? <Pause size={14}/> : <Play size={14}/>}
            </button>
            <span className="track-n">{track.n}</span>
            {(() => {
              // A song in another tuning than the album says so under its name; every tabbed song links to its tab.
              const tab = tabOf(track.n);
              const odd = tab?.tuning && tabs && tabs !== 'failed' && tab.tuning !== tabs.main ? tab.tuning : null;
              return <>
                <span className="track-name">{track.name}{odd && <small className="track-tuning">{odd}</small>}</span>
                <span className="track-time">{clock(track.ms)}</span>
                {tab ? <a className="track-tab" href={tabUrl(album.artist, track.name, tab.id)} target="_blank" rel="noopener noreferrer"
                  aria-label={t('Tab for {name} on Songsterr', { name: track.name }) + (tab.tuning ? `, ${tab.tuning}` : '')}><Guitar size={15}/></a> : <span/>}
              </>;
            })()}
            {playing === i && <i className="track-bar" style={{ width: `${Math.round(progress * 100)}%` }} aria-hidden="true"/>}
          </li>)}
        </ol>
        <p className="muted-note small">
          {t('30-second previews from Apple Music.')}{load.state === 'ready' && load.preview.appleUrl && <> <a href={load.preview.appleUrl} target="_blank" rel="noopener noreferrer">{t('Open in Apple Music')}</a></>}
        </p>
      </>}
      <audio ref={audio} preload="none"
        onPlay={() => setPaused(false)} onPause={() => setPaused(true)}
        onTimeUpdate={e => setProgress(e.currentTarget.duration ? e.currentTarget.currentTime / e.currentTarget.duration : 0)}
        onEnded={() => { if (playing != null) next(playing); }}
        onError={() => { if (playing != null) { setNote(t('That preview would not play.')); setPlaying(null); } }}/>
    </div>
  </Modal>;
}

/** One plain sentence above the tracklist. */
function tabLine(f: TabFact): string {
  if (!f.tabbed) return t('Songsterr has no tabs for these songs.');
  const odd = f.tracks.some(x => x.tuning && x.tuning !== f.main);
  const tuning = f.main ? (odd ? t('Mostly in {tuning}.', { tuning: f.main }) : t('In {tuning}.', { tuning: f.main })) : '';
  return [tuning, t('Songsterr has tabs for {n} of {total} songs.', { n: f.tabbed, total: f.total })].filter(Boolean).join(' ');
}
