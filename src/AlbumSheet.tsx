import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Pause, Pencil, Play } from 'lucide-react';
import type { Album } from './types';
import { Modal } from './components';
import { Cover } from './MusicPage';
import { ALBUM_STATUS_LABEL } from './MusicLabels';
import { appleSearchUrl, clock, previewFor, spotifyUrl, type AlbumPreview } from './preview';
import { t } from './i18n';

type Load = { state: 'loading' } | { state: 'ready'; preview: AlbumPreview } | { state: 'none' } | { state: 'failed' };

/** One album: its lists, a 30-second preview of every song, and a way to open it in Spotify. */
export function AlbumSheet({ album, lists, onEdit, onClose }: {
  album: Album;
  /** Every list this album is on (it can be owned and to-hear at once). */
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
  const audio = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let live = true;
    setLoad({ state: 'loading' });
    previewFor({ id: album.id, artist: album.artist, title: album.title, barcode: album.barcode })
      .then(preview => { if (live) setLoad(preview ? { state: 'ready', preview } : { state: 'none' }); })
      .catch(() => { if (live) setLoad({ state: 'failed' }); });
    return () => { live = false; };
  }, [album.id, album.artist, album.title, album.barcode, attempt]);

  // Leaving the sheet stops the music.
  useEffect(() => () => { const a = audio.current; if (a) { a.pause(); a.removeAttribute('src'); a.load(); } }, []);

  const tracks = load.state === 'ready' ? load.preview.tracks : [];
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
          </span>
        </span>
      </div>

      <div className="album-sheet-actions">
        <a className="ghost-button" href={spotifyUrl(album)} target="_blank" rel="noopener noreferrer"><ExternalLink size={14}/> {t('Open in Spotify')}</a>
        <button type="button" className="ghost-button" onClick={onEdit}><Pencil size={14}/> {t('Edit')}</button>
      </div>

      <div className="form-label">{t('TRACKLIST')}</div>
      {load.state === 'loading' && <p className="muted-note small" role="status">{t('Looking for previews…')}</p>}
      {load.state === 'none' && <p className="muted-note small" role="status">{t('No previews found for this album.')} <a href={appleSearchUrl(album)} target="_blank" rel="noopener noreferrer">{t('Search Apple Music')}</a></p>}
      {load.state === 'failed' && <p className="muted-note small" role="alert">{t('Could not load the previews. Check your connection.')} <button type="button" className="link-button" onClick={() => setAttempt(n => n + 1)}>{t('Try again')}</button></p>}
      {note && <p className="form-error" role="alert">{note}</p>}

      {tracks.length > 0 && <>
        <ol className="track-list">
          {tracks.map((track, i) => <li key={track.n} className={playing === i ? 'on' : ''}>
            <button type="button" className="track-play" disabled={!track.url}
              aria-label={playing === i && !paused ? t('Pause {name}', { name: track.name }) : t('Play {name}', { name: track.name })}
              aria-pressed={playing === i && !paused} onClick={() => play(i)}>
              {playing === i && !paused ? <Pause size={14}/> : <Play size={14}/>}
            </button>
            <span className="track-n">{track.n}</span>
            <span className="track-name">{track.name}</span>
            <span className="track-time">{clock(track.ms)}</span>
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
