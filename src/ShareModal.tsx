import { useEffect, useState } from 'react';
import { Copy, Link2, Share2, Trash2 } from 'lucide-react';
import { t } from './i18n';
import { Modal } from './components';
import { api } from './api';
import { fmtDate } from './format';
import { shareLastDay } from './share';
import type { ShareInfo } from './share';
import type { Attachment, ConcertEvent } from './types';

/**
 * A link that shows this one show to someone going with you: the date, the place, the other bands,
 * and only the files you pick. It never shows prices, notes, reviews, your setlist or other shows.
 */
export function ShareModal({ event, artistName, files, posters, onClose }: {
  event: ConcertEvent;
  artistName: string;
  /** The show's files (posters excluded) that can go on the page. */
  files: Attachment[];
  /** The show's posters, and those of the other bands that night: they can go at the top of the page. */
  posters: Attachment[];
  onClose: () => void;
}) {
  const [share, setShare] = useState<ShareInfo | null | undefined>(undefined);
  const [picked, setPicked] = useState<Set<string>>(new Set([...posters, ...files].map(f => f.id)));
  const [showLink, setShowLink] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let live = true;
    api.getShare(event.id).then(s => { if (live) setShare(s); }).catch(err => { if (live) { setShare(null); setError(err instanceof Error ? err.message : t('Operation failed')); } });
    return () => { live = false; };
  }, [event.id]);

  const url = share ? `${location.origin}/s/${share.token}` : '';
  const expires = share ? fmtDate(shareLastDay(share.expires_at)) : '';

  const create = async () => {
    setBusy(true); setError(''); setCopied(false);
    try { setShare(await api.createShare(event.id, { file_ids: [...posters, ...files].filter(f => picked.has(f.id)).map(f => f.id), show_link: showLink })); }
    catch (err) { setError(err instanceof Error ? err.message : t('Operation failed')); }
    finally { setBusy(false); }
  };
  const stop = async () => {
    setBusy(true); setError('');
    try { await api.revokeShare(event.id); setShare(null); }
    catch (err) { setError(err instanceof Error ? err.message : t('Operation failed')); }
    finally { setBusy(false); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); }
    catch { setError(t('Could not copy. Press and hold the link to copy it.')); }
  };
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const send = () => { void navigator.share({ title: artistName, url }).catch(() => undefined); };

  const toggle = (id: string) => setPicked(cur => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return <Modal title={t('Share this show')} kicker={t('SHOW FILE / PRIVATE COLLECTION')} onClose={onClose}>
    <div className="modal-form">
      <h2 className="modal-title">{t('Share this show')}</h2>
      <div className="modal-sub">{[artistName, event.event_date ? fmtDate(event.event_date) : null].filter(Boolean).join(' · ')}</div>
      <p className="muted-note">{t('Anyone with the link can see this one show: the date, the place, the other bands, and the posters and files you pick. Never prices, notes, reviews, your setlist or your other shows. It stops working the day after the show.')}</p>
      {error && <p className="form-error" role="alert">{error}</p>}

      {share === undefined && <p className="muted-note">{t('Loading…')}</p>}

      {share && <>
        <div className="form-label">{t('YOUR LINK')}
          <input readOnly value={url} onFocus={e => e.currentTarget.select()} aria-label={t('Share link')}/>
        </div>
        <p className="muted-note small">{t('Works until {date}.', { date: expires })} · {share.file_ids.length === 1 ? t('1 file') : t('{n} files', { n: share.file_ids.length })}{share.show_link ? ' · ' + t('ticket link included') : ''}</p>
        <div className="detail-actions">
          <button type="button" className="primary-button" onClick={() => void copy()}><Copy size={14}/> {copied ? t('Copied') : t('Copy link')}</button>
          {canShare && <button type="button" className="ghost-button" onClick={send}><Share2 size={14}/> {t('Send…')}</button>}
          <button type="button" className="ghost-button danger" onClick={() => void stop()} disabled={busy}><Trash2 size={14}/> {t('Stop sharing')}</button>
        </div>
      </>}

      {share !== undefined && <>
        <div className="form-label">{share ? t('MAKE A NEW LINK (the old one stops working)') : t('WHAT TO INCLUDE')}</div>
        {files.length + posters.length > 0
          ? <ul className="share-files">
            {posters.map(f => <li key={f.id}><label><input type="checkbox" checked={picked.has(f.id)} onChange={() => toggle(f.id)}/> <span><b className="share-tag">{t('POSTER')}</b> {f.filename}</span></label></li>)}
            {files.map(f => <li key={f.id}><label><input type="checkbox" checked={picked.has(f.id)} onChange={() => toggle(f.id)}/> <span>{f.filename}</span></label></li>)}
          </ul>
          : <p className="muted-note">{t('No files attached to this show yet. The link will show the date, the place and the bill.')}</p>}
        {event.ticket_url && <label className="share-check"><input type="checkbox" checked={showLink} onChange={e => setShowLink(e.target.checked)}/> <span>{t('Include the ticket link')}</span></label>}
        <button type="button" className={share ? 'ghost-button' : 'primary-button full'} onClick={() => void create()} disabled={busy}><Link2 size={14}/> {busy ? t('Working…') : share ? t('Make a new link') : t('CREATE LINK')}</button>
      </>}
    </div>
  </Modal>;
}
