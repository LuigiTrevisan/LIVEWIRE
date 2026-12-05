import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Save, Search } from 'lucide-react';
import { t } from './i18n';
import type { Album, AlbumStatus, Artist } from './types';
import { Modal } from './components';
import { api } from './api';
import { norm } from './format';
import { coverUrl, type MbAlbum, type MbArtist } from './music';
import { ALBUM_STATUS_LABEL } from './MusicLabels';

/** What the form hands back. The price is still as typed ("12,50"); the API validates it. */
export type AlbumFormValues = Omit<Partial<Album>, 'price'> & { price?: string | null; addBand?: boolean; bandGenre?: string };

const CURRENCIES = ['BRL', 'USD', 'EUR', 'GBP'];
const useDebounced = <T,>(value: T, ms: number) => {
  const [v, setV] = useState(value);
  useEffect(() => { const id = window.setTimeout(() => setV(value), ms); return () => window.clearTimeout(id); }, [value, ms]);
  return v;
};

export function AlbumFormModal({ album, defaults, artists, onClose, onSubmit, busy }: {
  album: Album | null;
  defaults?: { status?: AlbumStatus; artist?: string };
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
  const [barcode, setBarcode] = useState(album?.barcode ?? '');
  const [price, setPrice] = useState(album?.price != null ? String(album.price) : '');
  const [currency, setCurrency] = useState(album?.currency ?? 'BRL');
  const [boughtOn, setBoughtOn] = useState(album?.bought_on ?? '');
  const [link, setLink] = useState(album?.link ?? '');
  const [notes, setNotes] = useState(album?.notes ?? '');
  const [addBand, setAddBand] = useState(false);
  const [error, setError] = useState('');
  const [focus, setFocus] = useState<'artist' | 'title' | null>(null);
  const [lookupNote, setLookupNote] = useState('');

  // What was typed by hand (as opposed to picked from a list) triggers a lookup.
  const typedArtist = useRef(false);
  const typedTitle = useRef(false);
  const [mbArtists, setMbArtists] = useState<MbArtist[]>([]);
  const [catalog, setCatalog] = useState<MbAlbum[]>([]);
  const [found, setFound] = useState<MbAlbum[]>([]);
  const [barcodeHits, setBarcodeHits] = useState<MbAlbum[]>([]);
  const [looking, setLooking] = useState(false);

  const qArtist = useDebounced(artist.trim(), 450);
  const qTitle = useDebounced(title.trim(), 450);

  useEffect(() => {
    if (!typedArtist.current || qArtist.length < 2) { setMbArtists([]); return; }
    let live = true;
    api.music({ kind: 'artists', q: qArtist }).then(r => { if (live && 'artists' in r) { setMbArtists(r.artists); setLookupNote(''); } })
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
  const pickOwn = (a: Artist) => { typedArtist.current = false; setArtist(a.name); setArtistMbid(''); setBandGenre(''); setMbArtists([]); setFocus(null); };
  const pickAlbum = (a: MbAlbum) => { typedTitle.current = false; setTitle(a.title); setMbid(a.mbid); if (a.year) setYear(String(a.year)); if (a.label && !label) setLabel(a.label); if (a.barcode && !barcode) setBarcode(a.barcode); setFound([]); setFocus(null); };
  const pickBarcode = (a: MbAlbum) => {
    typedArtist.current = false; typedTitle.current = false;
    if (a.artist) { setArtist(a.artist); setArtistMbid(''); }
    pickAlbum(a); setBarcodeHits([]);
  };

  const lookupBarcode = async () => {
    setError(''); setLookupNote(''); setBarcodeHits([]);
    setLooking(true);
    try {
      const r = await api.music({ kind: 'barcode', code: barcode });
      const hits = 'albums' in r ? r.albums : [];
      if (!hits.length) setLookupNote(t('No album found for that barcode. Fill it in by hand.'));
      else if (hits.length === 1) pickBarcode(hits[0]);
      else setBarcodeHits(hits);
    } catch (e) { setLookupNote(e instanceof Error ? e.message : t('Music lookup is not available right now.')); }
    finally { setLooking(false); }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!artist.trim()) { setError(t('Band name is required.')); return; }
    if (!title.trim()) { setError(t('Album title is required.')); return; }
    try {
      await onSubmit({
        status, artist: artist.trim(), title: title.trim(), mbid: mbid || null, year: year.trim() ? Number(year) : null,
        edition, label, barcode, price: price.trim() ? price : null, currency, bought_on: boughtOn || null, link, notes,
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
          {(['owned', 'buy', 'listen'] as AlbumStatus[]).map(s => <button key={s} type="button" className={status === s ? 'chosen' : ''} onClick={() => setStatus(s)}>{ALBUM_STATUS_LABEL[s]}</button>)}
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

      {mbid && <div className="album-pick"><img src={coverUrl(mbid)} alt="" onError={e => { e.currentTarget.style.visibility = 'hidden'; }}/><span>{t('Matched on MusicBrainz')}</span></div>}
      {!tracked && artist.trim() && !isEdit && <label className="check-row"><input type="checkbox" checked={addBand} onChange={e => setAddBand(e.target.checked)}/> <span>{t('Also add {band} to the bands I want to see live', { band: artist.trim() })}</span></label>}
      {tracked && artist.trim() && <p className="muted-note small">{t('{band} is already in your bands.', { band: tracked.name })}</p>}

      <fieldset className="form-section">
        <legend>{t('Find by barcode')}</legend>
        <div className="barcode-row">
          <input value={barcode} onChange={e => setBarcode(e.target.value)} inputMode="numeric" placeholder={t('Numbers under the barcode')} aria-label={t('Barcode')}/>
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
        <label className="form-label">{t('NOTES')}<textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder={t('Where you saw it, who recommended it…')}/></label>
      </fieldset>

      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="primary-button full" type="submit" disabled={busy}>
        {busy ? t('Saving…') : isEdit ? <><Save size={16}/> {t('SAVE CHANGES')}</> : <><Plus size={16}/> {t('ADD ALBUM')}</>}
      </button>
    </form>
  </Modal>;
}

