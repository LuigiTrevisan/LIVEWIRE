import { useMemo, useState } from 'react';
import { Check, ScanLine, Search } from 'lucide-react';
import { t } from './i18n';
import type { Album, AlbumStatus } from './types';
import { Modal } from './components';
import { api } from './api';
import { findDuplicate, listsClash, type MbAlbum } from './music';
import { normName } from './status';
import { BarcodeScanner, looksLikeBarcode } from './BarcodeScanner';
import { Cover } from './MusicPage';
import { ALBUM_STATUS_LABEL } from './MusicLabels';

const digits = (s?: string | null) => (s ?? '').replace(/\D/g, '');

/** Where an album stands in the library, in words. */
/** Every entry for the album, one per list it is on. */
const findLists = (albums: Album[], artist: string, title: string): Album[] => albums.filter(a => findDuplicate([a], artist, title));
export const standing = (a: Album) => `${ALBUM_STATUS_LABEL[a.status]}${a.rating != null ? ` · ${a.rating}/10` : ''}`;

type Outcome =
  | { kind: 'have'; album: Album }
  | { kind: 'found'; hits: { hit: MbAlbum; have?: Album; /** Every list the album is already on. */ lists: Album[] }[] }
  | { kind: 'none' };

/** Scan a barcode (or type it) and see whether the album is already yours, on a list, or new. */
export function ScanCheckModal({ albums, onClose, onOpenAlbum, onAdd, onManual }: {
  albums: Album[];
  onClose: () => void;
  onOpenAlbum: (a: Album) => void;
  onAdd: (fields: Partial<Album>, status: AlbumStatus) => Promise<void>;
  onManual: (code: string) => void;
}) {
  const [scanning, setScanning] = useState(false);
  const [typed, setTyped] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [note, setNote] = useState('');
  const [added, setAdded] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const check = async (raw: string) => {
    const c = digits(raw);
    setNote(''); setOutcome(null); setAdded(null);
    if (!looksLikeBarcode(c)) { setNote(t('That does not look like a barcode. It has 8, 12 or 13 numbers.')); return; }
    setCode(c); setTyped(c);
    // A CD you recorded with this barcode needs no lookup, and works offline.
    const mine = albums.find(a => digits(a.barcode) === c);
    if (mine) { setOutcome({ kind: 'have', album: mine }); return; }
    setBusy(true);
    try {
      const r = await api.music({ kind: 'barcode', code: c });
      const seen = new Set<string>();
      const hits = ('albums' in r ? r.albums : []).filter(h => { const k = `${normName(h.artist ?? '')}\u0000${normName(h.title)}`; if (seen.has(k)) return false; seen.add(k); return true; })
        .map(hit => ({ hit, have: (hit.artist ? findDuplicate(albums, hit.artist, hit.title) : undefined) ?? albums.find(a => a.mbid && a.mbid === hit.mbid), lists: hit.artist ? findLists(albums, hit.artist, hit.title) : [] }));
      setOutcome(hits.length ? { kind: 'found', hits } : { kind: 'none' });
    } catch (e) { setNote(e instanceof Error ? e.message : t('Music lookup is not available right now.')); }
    finally { setBusy(false); }
  };

  const add = async (hit: MbAlbum, status: AlbumStatus) => {
    setSaving(true);
    try {
      await onAdd({ artist: hit.artist ?? '', title: hit.title, year: hit.year ?? null, mbid: hit.mbid, label: hit.label ?? null, barcode: code, status }, status);
      setAdded(`${hit.title} · ${ALBUM_STATUS_LABEL[status]}`);
      setOutcome(null);
    } catch (e) { setNote(e instanceof Error ? e.message : t('Operation failed')); }
    finally { setSaving(false); }
  };

  const nameless = useMemo(() => outcome?.kind === 'found' && outcome.hits.some(h => !h.hit.artist), [outcome]);

  return <Modal title={t('Scan to check')} kicker={t('MUSIC / SCAN TO CHECK')} onClose={onClose}>
    <h2 className="modal-title">{t('Scan to check')}</h2>
    <p className="muted-note">{t('In a store, scan the barcode to see if you already have the album, or if it is on one of your lists.')}</p>
    <div className="barcode-row">
      <input value={typed} onChange={e => setTyped(e.target.value)} inputMode="numeric" placeholder={t('Numbers under the barcode')} aria-label={t('Barcode')} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void check(typed); } }}/>
      <button type="button" className="ghost-button" onClick={() => setScanning(true)}><ScanLine size={14}/> {t('Scan')}</button>
      <button type="button" className="ghost-button" onClick={() => void check(typed)} disabled={busy || digits(typed).length < 8}><Search size={14}/> {busy ? t('Looking…') : t('Check')}</button>
    </div>
    {note && <p className="muted-note small" role="status">{note}</p>}

    {added && <p className="scan-added" role="status"><Check size={14}/> {t('Added: {what}', { what: added })}</p>}

    {outcome?.kind === 'have' && <div className="scan-result have">
      <Cover album={outcome.album} size={56}/>
      <span className="pick-text"><strong>{outcome.album.title}</strong><small>{outcome.album.artist}</small>
        <em className={`album-tag ${outcome.album.status}`}>{t('You have this: {where}', { where: standing(outcome.album) })}</em></span>
      <button type="button" className="ghost-button" onClick={() => { onClose(); onOpenAlbum(outcome.album); }}>{t('Open')}</button>
    </div>}

    {outcome?.kind === 'found' && outcome.hits.map(({ hit, have, lists }) => <div className={`scan-result ${have ? 'have' : ''}`} key={hit.mbid}>
      <Cover album={{ mbid: hit.mbid, cover_data: have?.cover_data, id: have?.id, has_cover: have?.has_cover, cover_v: have?.cover_v }} size={56}/>
      <span className="pick-text"><strong>{hit.title}</strong><small>{[hit.artist, hit.year].filter(Boolean).join(' · ')}</small>
        {lists.length ? lists.map(l => <em key={l.id} className={`album-tag ${l.status}`}>{t('You have this: {where}', { where: standing(l) })}</em>) : have ? <em className={`album-tag ${have.status}`}>{t('You have this: {where}', { where: standing(have) })}</em> : <em className="album-tag">{t('Not in your library')}</em>}</span>
      {have && <button type="button" className="ghost-button" onClick={() => { onClose(); onOpenAlbum(have); }}>{t('Open')}</button>}
      {/* An album you own or plan to buy can still go on the to-hear list, and the other way round. */}
      {(() => {
        const open = (['owned', 'buy', 'listen'] as AlbumStatus[]).filter(s => !lists.some(l => listsClash(l.status, s)));
        return open.length > 0 && <div className="scan-add" role="group" aria-label={t('Add to which list')}>
          {open.map(s => <button type="button" key={s} className="ghost-button" disabled={saving || !hit.artist} onClick={() => void add(hit, s)}>{ALBUM_STATUS_LABEL[s]}</button>)}
        </div>;
      })()}
    </div>)}
    {nameless && <p className="muted-note small">{t('This release has no band name. Add it by hand instead.')}</p>}

    {outcome?.kind === 'none' && <div className="scan-result">
      <span className="pick-text"><strong>{t('Nothing found for {code}', { code })}</strong><small>{t('MusicBrainz does not know this barcode yet.')}</small></span>
      <button type="button" className="ghost-button" onClick={() => onManual(code)}>{t('Add by hand')}</button>
    </div>}
    {outcome?.kind === 'found' && <button type="button" className="link-button scan-manual" onClick={() => onManual(code)}>{t('Not the right one? Add by hand')}</button>}

    {scanning && <BarcodeScanner onClose={() => setScanning(false)} onDetect={c => { setScanning(false); void check(c); }}/>}
  </Modal>;
}
