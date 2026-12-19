import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { api, type SpotifyStatus } from './api';
import { Modal } from './components';
import { fmtDate } from './format';
import { t, tn } from './i18n';
import type { Album } from './types';

/* The To hear list as a Spotify playlist: a line above the list, and a panel to connect and check it. */

const PLAYLIST = 'LIVEWIRE · To hear';

export function useSpotify() {
  const [status, setStatus] = useState<SpotifyStatus | null>(null);
  const refresh = useCallback(async () => {
    if (!api.hasServer()) return;
    try { setStatus(await api.spotifyStatus()); } catch { /* the line just stays hidden */ }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  return { status, setStatus, refresh };
}

/** Above the To hear list. */
export function SpotifyLine({ status, onOpen }: { status: SpotifyStatus | null; onOpen: () => void }) {
  if (!status?.configured) return null;
  if (status.needsReconnect) return <div className="art-finder spotify-line">
    <span>{t('Spotify asks you to connect again, so the playlist has stopped updating.')}</span>
    <button type="button" className="ghost-button" onClick={onOpen}>{t('Reconnect Spotify')}</button>
  </div>;
  if (!status.connected) return <div className="art-finder spotify-line">
    <span>{t('Keep this list as a Spotify playlist.')}</span>
    <button type="button" className="ghost-button" onClick={onOpen}>{t('Connect Spotify')}</button>
  </div>;
  return <div className="art-finder spotify-line">
    {status.playlist ? <a className="plain-link" href={status.playlist} target="_blank" rel="noopener noreferrer"><ExternalLink size={13}/> {t('Open the playlist in Spotify')}</a> : <span>{t('Making the playlist…')}</span>}
    <button type="button" className="plain-link" onClick={onOpen}>
      {status.error ? t('Spotify: {why}', { why: status.error })
        : status.waiting ? tn(status.waiting, 'Looking up {n} more album on Spotify…', 'Looking up {n} more albums on Spotify…')
        : status.missing.length ? tn(status.missing.length, '{n} album not found on Spotify', '{n} albums not found on Spotify') : t('Spotify')}
    </button>
  </div>;
}

export function SpotifyModal({ status, onStatus, albums, onEdit, notice, onClose }: {
  status: SpotifyStatus | null; onStatus: (s: SpotifyStatus) => void; albums: Album[]; onEdit: (a: Album) => void; notice?: string | null; onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(notice ?? null);
  const run = async (work: () => Promise<SpotifyStatus>, done?: string) => {
    setBusy(true); setMessage(null);
    try { onStatus(await work()); if (done) setMessage(done); }
    catch (e) { setMessage(e instanceof Error ? e.message : t('Something went wrong. Try again.')); }
    finally { setBusy(false); }
  };
  const connect = () => { location.href = '/api/spotify/connect'; };
  const byId = new Map(albums.map(a => [a.id, a]));
  return <Modal title={t('Spotify')} kicker={t('To hear')} onClose={onClose}>
    <div className="modal-form spotify-panel">
      <h2 className="modal-title">{PLAYLIST}</h2>
      {message && <p className="spotify-message" role="status">{message}</p>}
      {!status?.connected ? <>
        <p>{status?.needsReconnect
          ? t('Spotify ends this kind of login every six months. Connect again and the playlist picks up where it stopped.')
          : t('LIVEWIRE keeps a private playlist, {name}, with every album on your To hear list, newest first. Albums you mark heard leave it, and new ones arrive, whichever device you use.', { name: PLAYLIST })}</p>
        <button type="button" className="primary-button" onClick={connect}>{status?.needsReconnect ? t('Reconnect Spotify') : t('Connect Spotify')}</button>
      </> : <>
        <p>{t('Connected as {user}.', { user: status.user ?? t('you') })} {status.lastSync && t('Last updated {when}.', { when: fmtDate(status.lastSync.slice(0, 10)) })}</p>
        {status.error && <p className="spotify-message">{status.error}</p>}
        {status.waiting > 0 && <p>{tn(status.waiting, '{n} album is still being looked up on Spotify. It joins the playlist within the next few minutes.', '{n} albums are still being looked up on Spotify, about a dozen every five minutes. They join the playlist as they are found.')}</p>}
        <div className="spotify-actions">
          {status.playlist && <a className="primary-button" href={status.playlist} target="_blank" rel="noopener noreferrer"><ExternalLink size={15}/> {t('Open the playlist')}</a>}
          <button type="button" className="ghost-button" disabled={busy} onClick={() => void run(async () => (await api.spotifySync()).status, t('Playlist updated.'))}><RefreshCw size={14}/> {busy ? t('Updating…') : t('Update now')}</button>
        </div>
        {status.missing.length > 0 && <>
          <h3 className="spotify-head">{t('Not found on Spotify')}</h3>
          <p>{t('Paste the album’s Spotify link into its Link field and it joins the playlist.')}</p>
          <ul className="spotify-missing">
            {status.missing.map(m => { const a = byId.get(m.id); return <li key={m.id}>
              <span><b>{m.title}</b> · {m.artist}</span>
              {a && <button type="button" className="plain-link" onClick={() => onEdit(a)}>{t('Edit')}</button>}
            </li>; })}
          </ul>
        </>}
        <button type="button" className="plain-link spotify-disconnect" disabled={busy} onClick={() => void run(() => api.spotifyDisconnect(), t('Disconnected. The playlist stays in Spotify.'))}>{t('Disconnect Spotify')}</button>
      </>}
    </div>
  </Modal>;
}
