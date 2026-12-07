import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import { t, tn } from './i18n';
import type { Album, AlbumStatus, Artist } from './types';
import { Modal } from './components';
import { api } from './api';
import { findDuplicate, type MbAlbum, type MbArtist } from './music';
import { normName } from './status';
import { Cover } from './MusicPage';
import { ALBUM_STATUS_LABEL } from './MusicLabels';
import { useDebounced } from './useDebounced';
import { dupKey, parseAlbumLines, pickMatch, type Confidence, type ParsedLine } from './bulkMusic';

/** Called with the albums to add, the list they go to and the bands to add to "want to see". */
export type BulkSubmit = (items: Partial<Album>[], status: AlbumStatus, bands: { name: string; genre: string }[]) => Promise<void>;

const LISTS: AlbumStatus[] = ['owned', 'buy', 'listen'];
const failure = (e: unknown) => e instanceof Error ? e.message : t('Music lookup is not available right now.');

function ListChoice({ value, onChange }: { value: AlbumStatus; onChange: (s: AlbumStatus) => void }) {
  return <div className="bulk-dest">
    <span className="form-label">{t('ADD TO')}</span>
    <div className="sort-row" role="group" aria-label={t('Add to which list')}>
      {LISTS.map(s => <button type="button" key={s} className={value === s ? 'chosen' : ''} aria-pressed={value === s} onClick={() => onChange(s)}>{ALBUM_STATUS_LABEL[s]}</button>)}
    </div>
  </div>;
}

/* ---------- pick albums from a band's discography ---------- */

interface Band { name: string; mbid: string; genre: string }
type Catalog = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; albums: MbAlbum[] };

export function DiscographyModal({ artists, albums, initialBands = [], initialStatus = 'owned', onClose, onSubmit, busy }: {
  artists: Artist[];
  albums: Album[];
  /** Band names to open straight away (a band file, the bands of a show). */
  initialBands?: string[];
  initialStatus?: AlbumStatus;
  onClose: () => void;
  onSubmit: BulkSubmit;
  busy: boolean;
}) {
  const [bands, setBands] = useState<Band[]>([]);
  const [catalogs, setCatalogs] = useState<Record<string, Catalog>>({});
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState<AlbumStatus>(initialStatus);
  const [addBands, setAddBands] = useState(false);
  const [query, setQuery] = useState('');
  const [focus, setFocus] = useState(false);
  const [found, setFound] = useState<MbArtist[]>([]);
  const [searching, setSearching] = useState(initialBands.length > 0);
  const [note, setNote] = useState('');
  const [pending, setPending] = useState<string[]>([]);
  const [error, setError] = useState('');
  const typed = useRef(false);
  const asked = useRef(new Set<string>());
  const q = useDebounced(query.trim(), 500);

  const ownName = (name: string) => artists.find(a => normName(a.name) === normName(name))?.name ?? name;
  const addBand = (b: Band) => setBands(cur => cur.some(x => x.mbid === b.mbid) ? cur : [...cur, { ...b, name: ownName(b.name) }]);

  // Bands handed in by name are matched to MusicBrainz on the exact name; anything unclear is left for you to choose.
  useEffect(() => {
    if (!initialBands.length) return;
    let live = true;
    void (async () => {
      const unclear: string[] = [];
      for (const name of initialBands) {
        try {
          const r = await api.music({ kind: 'artists', q: name });
          if (!live) return;
          const exact = 'artists' in r ? r.artists.find(a => normName(a.name) === normName(name)) : undefined;
          if (exact) addBand({ name, mbid: exact.mbid, genre: exact.genre ?? '' }); else unclear.push(name);
        } catch (e) { if (!live) return; setNote(failure(e)); unclear.push(name); }
      }
      if (!live) return;
      setSearching(false);
      if (unclear.length) { typed.current = true; setQuery(unclear[0]); setFocus(true); setPending(unclear); }
    })();
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!typed.current || q.length < 2) { setFound([]); return; }
    let live = true;
    api.music({ kind: 'artists', q }).then(r => { if (live && 'artists' in r) { setFound(r.artists); setNote(''); } })
      .catch(e => { if (live) { setFound([]); setNote(failure(e)); } });
    return () => { live = false; };
  }, [q]);

  const loadCatalog = (b: Band) => {
    asked.current.add(b.mbid);
    setCatalogs(c => ({ ...c, [b.mbid]: { state: 'loading' } }));
    api.music({ kind: 'albums', artistMbid: b.mbid })
      .then(r => setCatalogs(c => ({ ...c, [b.mbid]: { state: 'ready', albums: ('albums' in r ? r.albums : []).slice().sort((x, y) => (x.year ?? 9999) - (y.year ?? 9999) || x.title.localeCompare(y.title)) } })))
      .catch(e => setCatalogs(c => ({ ...c, [b.mbid]: { state: 'error', message: failure(e) } })));
  };
  useEffect(() => { for (const b of bands) if (!asked.current.has(b.mbid)) loadCatalog(b); }, [bands]);

  const choose = (a: MbArtist) => { setPending(cur => { const next = cur.filter(n => normName(n) !== normName(query)); if (next.length) { typed.current = true; window.setTimeout(() => { setQuery(next[0]); setFocus(true); }, 0); } return next; }); typed.current = false; addBand({ name: a.name, mbid: a.mbid, genre: a.genre ?? '' }); setQuery(''); setFound([]); setFocus(false); };
  const removeBand = (b: Band) => {
    setBands(cur => cur.filter(x => x.mbid !== b.mbid));
    const c = catalogs[b.mbid];
    if (c?.state === 'ready') setPicked(cur => { const n = new Set(cur); for (const a of c.albums) n.delete(`${b.mbid}:${a.mbid}`); return n; });
  };

  const rows = useMemo(() => bands.map(b => {
    const c = catalogs[b.mbid];
    return { band: b, catalog: c, items: c?.state === 'ready' ? c.albums.map(a => ({ a, have: findDuplicate(albums, b.name, a.title, undefined, status) })) : [] };
  }), [bands, catalogs, albums, status]);
  const newCount = rows.reduce((n, r) => n + r.items.filter(i => !i.have).length, 0);
  const chosen = rows.flatMap(r => r.items.filter(i => picked.has(`${r.band.mbid}:${i.a.mbid}`) && !i.have).map(i => ({ band: r.band, a: i.a })));
  const untracked = bands.filter(b => !artists.some(x => normName(x.name) === normName(b.name)));

  const toggle = (mbid: string) => setPicked(cur => { const n = new Set(cur); if (n.has(mbid)) n.delete(mbid); else n.add(mbid); return n; });
  const selectAll = () => setPicked(new Set(rows.flatMap(r => r.items.filter(i => !i.have).map(i => `${r.band.mbid}:${i.a.mbid}`))));

  const submit = async () => {
    if (!chosen.length || busy) return;
    setError('');
    try {
      await onSubmit(
        chosen.map(({ band, a }) => ({ artist: band.name, title: a.title, year: a.year ?? null, mbid: a.mbid, status })),
        status,
        addBands ? untracked.map(b => ({ name: b.name, genre: b.genre })) : [],
      );
    } catch (e) { setError(failure(e)); }
  };

  const suggestions = focus ? found.filter(a => !bands.some(b => b.mbid === a.mbid)) : [];

  return <Modal title={t('Pick from a discography')} kicker={t('MUSIC / DISCOGRAPHY')} onClose={onClose} wide>
    <h2 className="modal-title">{t('Pick from a discography')}</h2>
    <p className="muted-note">{t('Choose a band, tick the albums you want and put them all in one list.')}</p>

    {bands.length > 0 && <div className="name-chips" aria-label={t('Chosen bands')}>
      {bands.map(b => <span className="chip" key={b.mbid}>{b.name}<button type="button" onClick={() => removeBand(b)} aria-label={t('Remove {name}', { name: b.name })}><X size={12}/></button></span>)}
    </div>}
    <div className="form-label"><div className="suggest-wrap">
      <input value={query} onFocus={() => setFocus(true)} onBlur={() => window.setTimeout(() => setFocus(false), 150)}
        onChange={e => { typed.current = true; setFocus(true); setQuery(e.target.value); }}
        placeholder={bands.length ? t('Add another band…') : t('Search for a band…')} autoComplete="off" aria-label={t('Search for a band')} autoFocus={!initialBands.length}/>
      {suggestions.length > 0 && <ul className="suggest inline" role="listbox">
        {suggestions.map(a => <li key={a.mbid}><button type="button" role="option" aria-selected="false" onMouseDown={e => e.preventDefault()} onClick={() => choose(a)}><strong>{a.name}</strong><small>{[a.hint, a.country, a.genre].filter(Boolean).join(' · ') || ' '}</small></button></li>)}
      </ul>}
    </div></div>
    {pending.length > 0 && <div className="name-chips bands" aria-label={t('Bands still to match')}>
      <span className="muted-note small">{t('Pick the right match for:')}</span>
      {pending.map(n => <span className="chip" key={n}><button type="button" className="chip-name" onClick={() => { typed.current = true; setQuery(n); setFocus(true); }}>{n}</button><button type="button" onClick={() => setPending(cur => cur.filter(x => x !== n))} aria-label={t('Remove {name}', { name: n })}><X size={12}/></button></span>)}
    </div>}
    {searching && <p className="muted-note small" role="status">{t('Looking…')}</p>}
    {note && <p className="muted-note small" role="status">{note}</p>}

    {rows.map(({ band, catalog, items }) => <section key={band.mbid} className="pick-group">
      {bands.length > 1 && <h3 className="group-head">{band.name}</h3>}
      {catalog?.state === 'loading' && <p className="muted-note small" role="status">{t('Looking…')}</p>}
      {catalog?.state === 'error' && <p className="muted-note small" role="alert">{catalog.message} <button type="button" className="link-button" onClick={() => loadCatalog(band)}>{t('Try again')}</button></p>}
      {catalog?.state === 'ready' && items.length === 0 && <p className="muted-note small">{t('No studio albums found for this band.')}</p>}
      <ul className="pick-list">
        {items.map(({ a, have }) => <li key={`${band.mbid}:${a.mbid}`} className={have ? 'have' : ''}>
          <label>
            <input type="checkbox" checked={picked.has(`${band.mbid}:${a.mbid}`) && !have} disabled={Boolean(have)} onChange={() => toggle(`${band.mbid}:${a.mbid}`)} aria-label={a.title}/>
            <Cover album={{ mbid: a.mbid, title: a.title }} size={44}/>
            <span className="pick-text"><strong>{a.title}</strong><small>{[a.year, a.kind === 'EP' ? 'EP' : null].filter(Boolean).join(' · ') || ' '}</small></span>
            {have && <em className={`album-tag ${have.status}`}>{t('Already in: {list}', { list: ALBUM_STATUS_LABEL[have.status] })}</em>}
          </label>
        </li>)}
      </ul>
    </section>)}

    {newCount > 0 && <div className="pick-tools">
      <button type="button" className="ghost-button" onClick={selectAll}>{t('Select all new')}</button>
      <button type="button" className="ghost-button" onClick={() => setPicked(new Set())} disabled={picked.size === 0}>{t('Clear')}</button>
    </div>}

    {bands.length > 0 && <>
      <ListChoice value={status} onChange={setStatus}/>
      {untracked.length > 0 && <label className="check-row"><input type="checkbox" checked={addBands} onChange={e => setAddBands(e.target.checked)}/> <span>{untracked.length === 1 ? t('Also add {band} to the bands I want to see live', { band: untracked[0].name }) : t('Also add the {n} bands I do not follow yet to the bands I want to see live', { n: untracked.length })}</span></label>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <button type="button" className="primary-button full" onClick={() => void submit()} disabled={busy || chosen.length === 0}>
        {busy ? t('Saving…') : <><Plus size={16}/> {chosen.length ? tn(chosen.length, 'ADD {n} ALBUM · {list}', 'ADD {n} ALBUMS · {list}', { list: ALBUM_STATUS_LABEL[status] }) : t('TICK THE ALBUMS TO ADD')}</>}
      </button>
    </>}
  </Modal>;
}

/* ---------- paste a list ---------- */

interface Entry { line: ParsedLine; state: 'waiting' | 'done' | 'failed'; match: MbAlbum | null; confidence: Confidence; skip: boolean }

export function PasteListModal({ artists, albums, initialStatus = 'owned', onClose, onSubmit, onBandsOnly, busy }: {
  artists: Artist[];
  albums: Album[];
  initialStatus?: AlbumStatus;
  onClose: () => void;
  onSubmit: BulkSubmit;
  /** Lines that name only a band are handed over to the discography picker. */
  onBandsOnly: (names: string[], status: AlbumStatus) => void;
  busy: boolean;
}) {
  const [text, setText] = useState('');
  const [step, setStep] = useState<'write' | 'working' | 'review'>('write');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [bandOnly, setBandOnly] = useState<string[]>([]);
  const [extra, setExtra] = useState(0);
  const [status, setStatus] = useState<AlbumStatus>(initialStatus);
  const [addBands, setAddBands] = useState(false);
  const [error, setError] = useState('');
  const cancelled = useRef(false);
  useEffect(() => () => { cancelled.current = true; }, []);

  const preview = useMemo(() => parseAlbumLines(text), [text]);

  const start = async () => {
    const { lines, extra: over } = parseAlbumLines(text);
    const withTitle = lines.filter((l): l is ParsedLine & { title: string } => l.title !== null);
    const names = [...new Map(lines.filter(l => l.title === null).map(l => [normName(l.artist), l.artist])).values()];
    if (!withTitle.length) {
      if (names.length) onBandsOnly(names, status);
      return;
    }
    cancelled.current = false;
    setError(''); setExtra(over); setBandOnly(names);
    const list: Entry[] = withTitle.map(line => ({ line, state: 'waiting', match: null, confidence: 'none', skip: false }));
    setEntries(list); setStep('working');
    for (let i = 0; i < list.length; i++) {
      if (cancelled.current) return;
      const line = withTitle[i];
      let next: Partial<Entry>;
      try {
        const r = await api.music({ kind: 'search', q: line.title, artist: line.artist });
        const { match, confidence } = pickMatch(line, 'albums' in r ? r.albums : []);
        next = { state: 'done', match, confidence };
      } catch { next = { state: 'failed', match: null, confidence: 'none' }; }
      if (cancelled.current) return;
      setEntries(cur => cur.map((e, j) => j === i ? { ...e, ...next } : e));
    }
    if (!cancelled.current) setStep('review');
  };
  const stop = () => { cancelled.current = true; setStep(entries.some(e => e.state !== 'waiting') ? 'review' : 'write'); };

  // What each line becomes: the match when there is one, the text as typed when there is not.
  const resolved = useMemo(() => {
    const seen = new Set<string>();
    return entries.map(e => {
      const artist = e.match?.artist || e.line.artist;
      const title = e.match?.title ?? e.line.title!;
      const key = dupKey(artist, title);
      const inLibrary = findDuplicate(albums, artist, title, undefined, status);
      const repeated = !inLibrary && seen.has(key);
      seen.add(key);
      return { e, artist, title, inLibrary, repeated };
    });
  }, [entries, albums, status]);
  const waiting = entries.filter(e => e.state === 'waiting').length;
  const chosen = resolved.filter(r => !r.e.skip && !r.inLibrary && !r.repeated && r.e.state !== 'waiting');
  const untracked = [...new Map(chosen.filter(r => !artists.some(a => normName(a.name) === normName(r.artist))).map(r => [normName(r.artist), r.artist])).values()];
  const setSkip = (i: number, skip: boolean) => setEntries(cur => cur.map((e, j) => j === i ? { ...e, skip } : e));

  const submit = async () => {
    if (!chosen.length || busy) return;
    setError('');
    try {
      await onSubmit(
        chosen.map(r => ({ artist: r.artist, title: r.title, year: r.e.match?.year ?? null, mbid: r.e.match?.mbid ?? null, status })),
        status,
        addBands ? untracked.map(name => ({ name, genre: 'Unclassified' })) : [],
      );
    } catch (e) { setError(failure(e)); }
  };

  return <Modal title={t('Paste a list')} kicker={t('MUSIC / PASTE A LIST')} onClose={onClose} wide>
    <h2 className="modal-title">{t('Paste a list')}</h2>
    {step === 'write' && <>
      <p className="muted-note">{t('One album per line, like “Sepultura – Roots”. We look each one up and you check the matches before anything is added.')}</p>
      <div className="form-label"><textarea rows={9} value={text} onChange={e => setText(e.target.value)} autoFocus aria-label={t('Albums, one per line')}
        placeholder={'Sepultura – Roots\nMastodon – Leviathan\nAlice in Chains – Dirt'}/></div>
      <p className="muted-note small" role="status">{[
        preview.lines.some(l => l.title) && tn(preview.lines.filter(l => l.title).length, '{n} album found', '{n} albums found'),
        preview.lines.some(l => !l.title) && tn(preview.lines.filter(l => !l.title).length, '{n} line with only a band', '{n} lines with only a band'),
        preview.extra > 0 && t('Only the first {max} lines are used.', { max: preview.lines.length }),
      ].filter(Boolean).join(' · ') || ' '}</p>
      <ListChoice value={status} onChange={setStatus}/>
      <button type="button" className="primary-button full" onClick={() => void start()} disabled={preview.lines.length === 0}>
        <Search size={16}/> {preview.lines.some(l => l.title) ? t('LOOK THEM UP') : t('CHOOSE THEIR ALBUMS')}
      </button>
    </>}

    {step !== 'write' && <>
      {step === 'working' && <div className="bulk-progress" role="status">
        <div className="bar"><i style={{ width: `${Math.round(((entries.length - waiting) / entries.length) * 100)}%` }}/></div>
        <span>{t('Looking up {done} of {total}…', { done: entries.length - waiting, total: entries.length })}</span>
        <button type="button" className="ghost-button" onClick={stop}>{t('Stop')}</button>
      </div>}
      <ul className="pick-list review">
        {resolved.map(({ e, artist, title, inLibrary, repeated }, i) => {
          const blocked = Boolean(inLibrary) || repeated;
          return <li key={i} className={blocked ? 'have' : ''}>
            <label>
              <input type="checkbox" checked={!e.skip && !blocked && e.state !== 'waiting'} disabled={blocked || e.state === 'waiting'} onChange={ev => setSkip(i, !ev.target.checked)} aria-label={`${artist} — ${title}`}/>
              <Cover album={{ mbid: e.match?.mbid }} size={44}/>
              <span className="pick-text">
                <strong>{title}</strong>
                <small>{[artist, e.match?.year].filter(Boolean).join(' · ')}</small>
                {e.state === 'waiting' && <small>{t('Waiting…')}</small>}
                {e.state === 'failed' && <small className="warn">{t('Lookup failed. It will be added as typed.')}</small>}
                {e.state === 'done' && e.confidence === 'close' && <small className="warn">{t('Close match for “{typed}”', { typed: e.line.raw })}</small>}
                {e.state === 'done' && e.confidence === 'none' && <small className="warn">{t('Not found. It will be added as typed, without a cover.')}</small>}
              </span>
              {inLibrary && <em className={`album-tag ${inLibrary.status}`}>{t('Already in: {list}', { list: ALBUM_STATUS_LABEL[inLibrary.status] })}</em>}
              {repeated && <em className="album-tag">{t('Listed twice')}</em>}
            </label>
          </li>;
        })}
      </ul>
      {extra > 0 && <p className="muted-note small">{t('{n} more lines were left out. Paste them again afterwards.', { n: extra })}</p>}
      {step === 'review' && bandOnly.length > 0 && <p className="muted-note small">
        {tn(bandOnly.length, '{n} line had only a band name: ', '{n} lines had only a band name: ')}{bandOnly.join(', ')}.{' '}
        <button type="button" className="link-button" onClick={() => onBandsOnly(bandOnly, status)}>{t('Choose their albums')}</button>
      </p>}
      {step === 'review' && <>
        <ListChoice value={status} onChange={setStatus}/>
        {untracked.length > 0 && <label className="check-row"><input type="checkbox" checked={addBands} onChange={e => setAddBands(e.target.checked)}/> <span>{untracked.length === 1 ? t('Also add {band} to the bands I want to see live', { band: untracked[0] }) : t('Also add the {n} bands I do not follow yet to the bands I want to see live', { n: untracked.length })}</span></label>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="bulk-actions">
          <button type="button" className="ghost-button" onClick={() => setStep('write')}>{t('Back to the list')}</button>
          <button type="button" className="primary-button" onClick={() => void submit()} disabled={busy || chosen.length === 0}>
            {busy ? t('Saving…') : <><Plus size={16}/> {chosen.length ? tn(chosen.length, 'ADD {n} ALBUM · {list}', 'ADD {n} ALBUMS · {list}', { list: ALBUM_STATUS_LABEL[status] }) : t('NOTHING TO ADD')}</>}
          </button>
        </div>
      </>}
    </>}
  </Modal>;
}
