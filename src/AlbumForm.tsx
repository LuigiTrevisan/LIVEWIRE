import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, ImagePlus, Plus, Save, Search, Trash2 } from 'lucide-react';
import { t } from './i18n';
import type { Album, AlbumStatus, Artist } from './types';
import { Modal } from './components';
import { api } from './api';
import { norm } from './format';
import { coverUrl, type MbAlbum, type MbArtist } from './music';
import { coverFromFile } from './images';
import { BarcodeScanner } from './BarcodeScanner';
import { Cover } from './MusicPage';
import { ALBUM_STATUS_LABEL } from './MusicLabels';
import { useDebounced } from './useDebounced';

/** What the form hands back. The price is still as typed ("12,50"); the API validates it. */
export type AlbumFormValues = Omit<Partial<Album>, 'price' | 'rating'> & { price?: string | null; rating?: string | null; addBand?: boolean; bandGenre?: string };

const CURRENCIES = ['BRL', 'USD', 'EUR', 'GBP'];

export function AlbumFormModal({ album, defaults, artists, onClose, onSubmit, busy }: {
  album: Album | null;
  defaults?: { status?: AlbumStatus; artist?: string; barcode?: string };
  artists: Artist[];
  onClose: () => void;
  onSubmit: (values: AlbumFormValues) => Promise<void>;
  busy: boolean;
}) {
  const isEdit = Boolean(album);
  const [status, setStatus] = useState<AlbumStatus>(album?.status ?? defaults?.status ?? 'owned');
  const [artist, setArtist] = useState(album?.artist ?? defaults?.artist ?? '');
  const [artistMbid, setArtistMbid] = useState('');
  const [bandGenre, setBandGenre] = useState('');
  const [title, setTitle] = useState(album?.title ?? '');
  const [mbid, setMbid] = useState(album?.mbid ?? '');
  const [year, setYear] = useState(album?.year ? String(album.year) : '');
  const [edition, setEdition] = useState(album?.edition ?? '');
  const [label, setLabel] = useState(album?.label ?? '');
  const [barcode, setBarcode] = useState(album?.barcode ?? defaults?.barcode ?? '');
  const [price, setPrice] = useState(album?.price != null ? String(album.price) : '');
  const [currency, setCurrency] = useState(album?.currency ?? 'BRL');
  const [boughtOn, setBoughtOn] = useState(album?.bought_on ?? '');
  const [link, setLink] = useState(album?.link ?? '');
  const [notes, setNotes] = useState(album?.notes ?? '');
  const [rating, setRating] = useState(album?.rating != null ? String(album.rating) : '');
  const [addBand, setAddBand] = useState(false);
  const [error, setError] = useState('');
  const [focus, setFocus] = useState<'artist' | 'title' | null>(null);
  const [lookupNote, setLookupNote] = useState('');
  const [coverData, setCoverData] = useState(album?.cover_data ?? '');
  // The server keeps the saved cover without sending it here, so it is only sent back when it is changed or removed.
  const [coverTouched, setCoverTouched] = useState(false);
  const savedCover = !coverTouched && !!album?.has_cover;
  const [coverHits, setCoverHits] = useState<MbAlbum[] | null>(null);
  const [coverNote, setCoverNote] = useState('');
  const [coverBusy, setCoverBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  // What was typed by hand (as opposed to picked from a list) triggers a lookup.
  const typedArtist = useRef(isEdit || Boolean(defaults?.artist));
  const typedTitle = useRef(false);
  const [mbArtists, setMbArtists] = useState<MbArtist[]>([]);
  const [catalog, setCatalog] = useState<MbAlbum[]>([]);
  const [found, setFound] = useState<MbAlbum[]>([]);
  const [barcodeHits, setBarcodeHits] = useState<MbAlbum[]>([]);
  const [looking, setLooking] = useState(false);

  const qArtist = useDebounced(artist.trim(), 600);
  const qTitle = useDebounced(title.trim(), 600);

  useEffect(() => {
    if (!typedArtist.current || qArtist.length < 2) { setMbArtists([]); return; }
    let live = true;
    api.music({ kind: 'artists', q: qArtist }).then(r => {
      if (!live || !('artists' in r)) return;
      setMbArtists(r.artists); setLookupNote('');
      // A band you already picked (or typed in full) is matched to MusicBrainz quietly, so its albums are offered too.
      const exact = r.artists.find(a => norm(a.name) === norm(qArtist));
      if (exact) { setArtistMbid(cur => cur || exact.mbid); setBandGenre(cur => cur || exact.genre || ''); }
    })
      .catch(e => { if (live) { setMbArtists([]); setLookupNote(e instanceof Error ? e.message : t('Music lookup is not available right now.')); } });
    return () => { live = false; };
  }, [qArtist]);

  useEffect(() => {
    if (!artistMbid) { setCatalog([]); return; }
    let live = true;
    api.music({ kind: 'albums', artistMbid }).then(r => { if (live && 'albums' in r) setCatalog(r.albums); }).catch(() => undefined);
    return () => { live = false; };
  }, [artistMbid]);

  useEffect(() => {
    if (artistMbid || !typedTitle.current || qTitle.length < 2) { setFound([]); return; }
    let live = true;
    api.music({ kind: 'search', q: qTitle, artist: qArtist || undefined }).then(r => { if (live && 'albums' in r) setFound(r.albums); }).catch(() => undefined);
    return () => { live = false; };
  }, [qTitle, artistMbid]); // eslint-disable-line react-hooks/exhaustive-deps

  const ownBands = useMemo(() => {
    const q = norm(artist);
    return q ? artists.filter(a => norm(a.name).includes(q) && norm(a.name) !== q).slice(0, 4) : [];
  }, [artist, artists]);
  const tracked = useMemo(() => artists.find(a => norm(a.name) === norm(artist)), [artist, artists]);
  const albumChoices = useMemo(() => {
    const q = norm(title);
    const list = artistMbid ? catalog.filter(a => !q || norm(a.title).includes(q)) : found;
    return list.slice(0, 8);
  }, [catalog, found, title, artistMbid]);

  const pickArtist = (a: MbArtist) => { typedArtist.current = false; setArtist(a.name); setArtistMbid(a.mbid); setBandGenre(a.genre ?? ''); setMbArtists([]); setFocus(null); setAddBand(false); };
  const pickOwn = (a: Artist) => { typedArtist.current = true; setArtist(a.name); setArtistMbid(''); setBandGenre(''); setMbArtists([]); setFocus(null); };
  const pickAlbum = (a: MbAlbum) => { typedTitle.current = false; setTitle(a.title); setMbid(a.mbid); if (a.year) setYear(String(a.year)); if (a.label && !label) setLabel(a.label); if (a.barcode && !barcode) setBarcode(a.barcode); setFound([]); setFocus(null); };
  const pickBarcode = (a: MbAlbum) => {
    typedArtist.current = false; typedTitle.current = false;
    if (a.artist) { setArtist(a.artist); setArtistMbid(''); }
    pickAlbum(a); setBarcodeHits([]);
  };

  const lookupBarcode = async (code = barcode) => {
    setError(''); setLookupNote(''); setBarcodeHits([]);
    setLooking(true);
    try {
      const r = await api.music({ kind: 'barcode', code });
      const hits = 'albums' in r ? r.albums : [];
      if (!hits.length) setLookupNote(t('No album found for that barcode. Fill it in by hand.'));
      else if (hits.length === 1) pickBarcode(hits[0]);
      else setBarcodeHits(hits);
    } catch (e) { setLookupNote(e instanceof Error ? e.message : t('Music lookup is not available right now.')); }
    finally { setLooking(false); }
  };

  const findCovers = async () => {
    setCoverNote(''); setCoverHits(null); setCoverBusy(true);
    try {
      const r = await api.music({ kind: 'search', q: title.trim(), artist: artist.trim() || undefined });
      const hits = 'albums' in r ? r.albums : [];
      setCoverHits(hits);
      if (!hits.length) setCoverNote(t('No album found. Upload a photo of the cover instead.'));
    } catch (e) { setCoverNote(e instanceof Error ? e.message : t('Music lookup is not available right now.')); }
    finally { setCoverBusy(false); }
  };
  const pickCover = (a: MbAlbum) => { setMbid(a.mbid); setCoverData(''); setCoverTouched(true); if (a.year && !year) setYear(String(a.year)); setCoverHits(null); setCoverNote(''); };
  const uploadCover = async (file: File | undefined) => {
    if (!file) return;
    setCoverNote('');
    try { setCoverData(await coverFromFile(file)); setCoverTouched(true); setCoverHits(null); }
    catch (e) { setCoverNote(e instanceof Error ? e.message : t('Operation failed')); }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!artist.trim()) { setError(t('Band name is required.')); return; }
    if (!title.trim()) { setError(t('Album title is required.')); return; }
    const r = Number(rating.replace(',', '.'));
    if (rating.trim() && (!Number.isFinite(r) || r < 1 || r > 10)) { setError(t('Rating must be between 1 and 10.')); return; }
    try {
      await onSubmit({
        status, artist: artist.trim(), title: title.trim(), mbid: mbid || null, year: year.trim() ? Number(year) : null,
        edition, label, barcode, ...(coverTouched || !isEdit ? { cover_data: coverData || null } : {}), rating: rating.trim() || null, price: price.trim() ? price : null, currency, bought_on: boughtOn || null, link, notes,
        addBand: !tracked && addBand, bandGenre,
      });
    } catch (err) { setError(err instanceof Error ? err.message : t('Operation failed')); }
  };

  const priceLabel = status === 'owned' ? t('PAID') : t('TARGET PRICE');
  return <Modal title={isEdit ? t('Edit album') : t('Add an album')} kicker={t('THE MUSIC')} onClose={onClose}>
    <form className="modal-form" onSubmit={e => { void submit(e); }} noValidate>
      <h2 className="modal-title">{isEdit ? t('Edit album') : t('Add an album')}</h2>
      <p className="modal-sub">{t('Type a band and an album and we look them up. Or fill it in by hand.')}</p>

      <div className="form-label">{t('LIST')}
        <div className="status-choices">
          {(['owned', 'buy', 'listen', 'heard'] as AlbumStatus[]).map(s => <button key={s} type="button" className={status === s ? 'chosen' : ''} onClick={() => setStatus(s)}>{ALBUM_STATUS_LABEL[s]}</button>)}
        </div>
      </div>

      <div className="form-label">{t('BAND *')}
        <div className="suggest-wrap">
          <input value={artist} autoFocus={!isEdit && !defaults?.artist} onFocus={() => setFocus('artist')} onBlur={() => window.setTimeout(() => setFocus(f => f === 'artist' ? null : f), 150)}
            onChange={e => { typedArtist.current = true; setFocus('artist'); setArtist(e.target.value); setArtistMbid(''); setBandGenre(''); }} placeholder={t('e.g. Sepultura')} autoComplete="off" aria-label={t('Band name')}/>
          {focus === 'artist' && (ownBands.length > 0 || mbArtists.length > 0) && <ul className="suggest" role="listbox">
            {ownBands.map(a => <li key={a.id}><button type="button" role="option" aria-selected="false" onMouseDown={e => e.preventDefault()} onClick={() => pickOwn(a)}><strong>{a.name}</strong><small>{t('In your bands')}</small></button></li>)}
            {mbArtists.map(a => <li key={a.mbid}><button type="button" role="option" aria-selected="false" onMouseDown={e => e.preventDefault()} onClick={() => pickArtist(a)}><strong>{a.name}</strong><small>{[a.hint, a.country, a.genre].filter(Boolean).join(' · ') || ' '}</small></button></li>)}
          </ul>}
        </div>
      </div>

      <div className="form-label">{t('ALBUM *')}
        <div className="suggest-wrap">
          <input value={title} onFocus={() => setFocus('title')} onBlur={() => window.setTimeout(() => setFocus(f => f === 'title' ? null : f), 150)}
            onChange={e => { typedTitle.current = true; setFocus('title'); setTitle(e.target.value); setMbid(''); }} placeholder={t('e.g. Roots')} autoComplete="off" aria-label={t('Album title')}/>
          {focus === 'title' && albumChoices.length > 0 && <ul className="suggest" role="listbox">
            {albumChoices.map(a => <li key={a.mbid}><button type="button" role="option" aria-selected="false" onMouseDown={e => e.preventDefault()} onClick={() => pickAlbum(a)}><strong>{a.title}</strong><small>{[a.year, a.kind, a.artist].filter(Boolean).join(' · ') || ' '}</small></button></li>)}
          </ul>}
        </div>
      </div>

      {!tracked && artist.trim() && !isEdit && <label className="check-row"><input type="checkbox" checked={addBand} onChange={e => setAddBand(e.target.checked)}/> <span>{t('Also add {band} to the bands I want to see live', { band: artist.trim() })}</span></label>}
      {tracked && artist.trim() && <p className="muted-note small">{t('{band} is already in your bands.', { band: tracked.name })}</p>}

      <fieldset className="form-section">
        <legend>{t('Cover')}</legend>
        <div className="cover-row">
          <Cover album={{ mbid, cover_data: coverData, title, id: album?.id, has_cover: savedCover, cover_v: album?.cover_v }} size={72}/>
          <div className="cover-actions">
            <button type="button" className="ghost-button" onClick={() => void findCovers()} disabled={coverBusy || title.trim().length < 2}><Search size={14}/> {coverBusy ? t('Looking…') : t('Find cover')}</button>
            <button type="button" className="ghost-button" onClick={() => fileInput.current?.click()}><ImagePlus size={14}/> {t('Upload photo')}</button>
            {(coverData || mbid || savedCover) && <button type="button" className="ghost-button" onClick={() => { setCoverData(''); setMbid(''); setCoverTouched(true); }}><Trash2 size={14}/> {t('Remove cover')}</button>}
          </div>
          <input ref={fileInput} type="file" accept="image/*" hidden onChange={e => { void uploadCover(e.target.files?.[0]); e.target.value = ''; }}/>
        </div>
        {coverHits && coverHits.length > 0 && <ul className="cover-hits">{coverHits.map(a => <li key={a.mbid}><button type="button" onClick={() => pickCover(a)} aria-label={[a.artist, a.title, a.year].filter(Boolean).join(' — ')}>
          <Cover album={{ mbid: a.mbid, title: a.title }} size="fill"/><strong>{a.title}</strong><small>{[a.artist, a.year].filter(Boolean).join(' · ') || ' '}</small></button></li>)}</ul>}
        {coverNote && <p className="muted-note small" role="status">{coverNote}</p>}
        {mbid && !coverData && !savedCover && <p className="muted-note small">{t('Matched on MusicBrainz')}</p>}
      </fieldset>

      <fieldset className="form-section">
        <legend>{t('Find by barcode')}</legend>
        <div className="barcode-row">
          <input value={barcode} onChange={e => setBarcode(e.target.value)} inputMode="numeric" placeholder={t('Numbers under the barcode')} aria-label={t('Barcode')}/>
          <button type="button" className="ghost-button" onClick={() => setScanning(true)}><Camera size={14}/> {t('Scan')}</button>
          <button type="button" className="ghost-button" onClick={() => void lookupBarcode()} disabled={looking || barcode.replace(/\D/g, '').length < 8}><Search size={14}/> {looking ? t('Looking…') : t('Look up')}</button>
        </div>
        {barcodeHits.length > 0 && <ul className="suggest inline" role="listbox">{barcodeHits.map(a => <li key={a.mbid}><button type="button" role="option" aria-selected="false" onClick={() => pickBarcode(a)}><strong>{[a.artist, a.title].filter(Boolean).join(' — ')}</strong><small>{[a.year, a.label].filter(Boolean).join(' · ') || ' '}</small></button></li>)}</ul>}
        {lookupNote && <p className="muted-note small" role="status">{lookupNote}</p>}
      </fieldset>

      <fieldset className="form-section">
        <legend>{t('Details')}</legend>
        <div className="form-row">
          <label className="form-label">{t('YEAR')}<input value={year} onChange={e => setYear(e.target.value)} inputMode="numeric" placeholder="1996" maxLength={4}/></label>
          <label className="form-label">{t('EDITION')}<input value={edition} onChange={e => setEdition(e.target.value)} placeholder={t('e.g. 2019 remaster')}/></label>
        </div>
        <label className="form-label">{t('LABEL')}<input value={label} onChange={e => setLabel(e.target.value)} placeholder={t('e.g. Roadrunner')}/></label>
        <div className="form-row">
          <label className="form-label">{priceLabel}<input value={price} onChange={e => setPrice(e.target.value)} inputMode="decimal" placeholder="0,00"/></label>
          <label className="form-label">{t('CURRENCY')}<select value={currency} onChange={e => setCurrency(e.target.value)}>{CURRENCIES.map(c => <option key={c}>{c}</option>)}</select></label>
        </div>
        {status === 'owned' && <label className="form-label">{t('BOUGHT ON')}<input type="date" value={boughtOn} onChange={e => setBoughtOn(e.target.value)}/></label>}
        {status !== 'owned' && <label className="form-label">{t('LINK')}<input value={link} onChange={e => setLink(e.target.value)} placeholder="https://…" inputMode="url"/></label>}
        <label className="form-label">{t('RATING (1–10)')}<input value={rating} onChange={e => setRating(e.target.value)} inputMode="decimal" placeholder={t('e.g. 8.5')}/></label>
        <label className="form-label">{t('NOTES')}<textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder={t('Where you saw it, who recommended it…')}/></label>
      </fieldset>

      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="primary-button full" type="submit" disabled={busy}>
        {busy ? t('Saving…') : isEdit ? <><Save size={16}/> {t('SAVE CHANGES')}</> : <><Plus size={16}/> {t('ADD ALBUM')}</>}
      </button>
    </form>
    {scanning && <BarcodeScanner onClose={() => setScanning(false)} onDetect={code => { setScanning(false); setBarcode(code); void lookupBarcode(code); }}/>}
  </Modal>;
}

