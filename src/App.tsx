import { useEffect, useMemo, useRef, useState } from 'react';
import { t, tn } from './i18n';
import { useLang } from './i18nReact';
import { LanguageSwitch } from './LanguageSwitch';
import { PaletteSwitch } from './PaletteSwitch';
import { Archive, BarChart3, CalendarDays, Disc3, Download, Guitar, Images, LayoutDashboard, MoreHorizontal, Plus, Upload } from 'lucide-react';
import { api } from './api';
import type { EventInput } from './api';
import type { ArchiveExport, Artist, Bootstrap, ConcertEvent, ShowPalette } from './types';
import { ArtistFormModal, type ArtistFormValues } from './ArtistForm';
import { genreLine } from './bandProfile';
import { ConcertFormModal, type ConcertFormValues } from './ConcertForm';
import { ArtistDetailModal, ConcertDetailModal } from './DetailModals';
import { SetlistModal } from './SetlistModal';
import { ShareModal } from './ShareModal';
import { setlistSongCount } from './setlist';
import { pinFiles, ticketFilePaths } from './offline';
import type { SetlistSet } from './setlist';
import { ConfirmDialog } from './components';
import { AlbumFormModal, type AlbumFormValues } from './AlbumForm';
import { MusicPage } from './MusicPage';
import { SpotifyModal, useSpotify } from './SpotifyPanel';
import { Standby, useStandby } from './Loaders';
import { YearPosterModal } from './YearPoster';
import { HeardModal, type HeardNext } from './HeardModal';
import { ScanCheckModal } from './ScanCheck';
import { DiscographyModal, PasteListModal, type BulkSubmit } from './BulkAlbums';
import { albumsOfBand, findDuplicate, findTwin } from './music';
import { AlbumSheet } from './AlbumSheet';
import type { Album, AlbumStatus } from './types';
import { AddPosterModal, Lightbox, PostersPage, buildPosterItems, type PosterItem } from './Posters';
import { paletteFromBlob, prepareImage } from './images';
import { paletteOf, showDayPalette, withAccent } from './posterPalette';
import { setPosterPalette, setWallActive } from './themes';
import { StatsPage } from './StatsPage';
import { buildArchiveZip, readArchiveZip } from './archiveFiles';
import { fmtDate, norm, statusLabel, today } from './format';
import { groupNights, nightTemplate, sectionShows } from './shows';
import { featuringEvents } from './status';
import { ROLE_ORDER, nightRows, showTypeOf } from './nights';
import type { ShowType } from './nights';
import { Wall } from './Wall';
import { ShowsPage, type EventFilter } from './ShowsPage';
import { BandsPage, type BandFilter } from './BandsPage';

type Tab = 'overview' | 'artists' | 'events' | 'posters' | 'stats' | 'music';
type ConcertFormState = {
  open: boolean; event: ConcertEvent | null; preselect?: string; prefill?: Partial<ConcertEvent>;
  billNames?: string[]; initialType?: ShowType; join?: { id: string; title: string; type: ShowType };
};

function App() {
  useLang(); // re-render the whole tree when the language changes
  const [data, setData] = useState<Bootstrap>({ artists: [], events: [] });
  const [tab, setTab] = useState<Tab>('overview');
  const [bandQuery, setBandQuery] = useState('');
  const [bandFilter, setBandFilter] = useState<BandFilter>('all');
  const [showQuery, setShowQuery] = useState('');
  const [showFilter, setShowFilter] = useState<EventFilter>('all');
  const [selectedArtist, setSelectedArtist] = useState<Artist | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<ConcertEvent | null>(null);
  const [artistForm, setArtistForm] = useState<{ open: boolean; artist: Artist | null }>({ open: false, artist: null });
  const [concertForm, setConcertForm] = useState<ConcertFormState>({ open: false, event: null });
  const [confirm, setConfirm] = useState<{ title: string; message: string; confirmLabel: string; action: () => Promise<void> } | null>(null);
  const [busy, setBusy] = useState(true);
  // The amp on standby while the first load runs; it stays a moment after, to be seen switching on.
  const amp = useStandby(busy && data.artists.length === 0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const toastTimer = useRef<number | null>(null);
  const [mobileArchiveOpen, setMobileArchiveOpen] = useState(false);
  const [lightbox, setLightbox] = useState<{ items: PosterItem[]; startId: string } | null>(null);
  const [albumList, setAlbumList] = useState<AlbumStatus>('owned');
  const spotify = useSpotify();
  const [yearPosterOpen, setYearPoster] = useState(false);
  // Back from Spotify's sign-in: open the To hear list with the panel, and tidy the address.
  const [spotifyOpen, setSpotifyOpen] = useState<{ notice: string | null } | null>(() => {
    const back = new URLSearchParams(location.search).get('spotify');
    if (!back) return null;
    const why = new URLSearchParams(location.search).get('why');
    history.replaceState(null, '', location.pathname);
    return { notice: back === 'connected' ? t('Spotify is connected. The playlist is being made now.') : back === 'cancelled' ? t('Spotify sign-in was cancelled.') : why || t('Spotify sign-in did not work. Try again.') };
  });
  const [albumQuery, setAlbumQuery] = useState('');
  const [heardAlbum, setHeardAlbum] = useState<Album | null>(null);
  const [scanCheck, setScanCheck] = useState(false);
  const [bulk, setBulk] = useState<{ kind: 'discography' | 'paste'; bands?: string[]; status: AlbumStatus } | null>(null);
  const [albumSheetId, setAlbumSheetId] = useState<string | null>(null);
  const [albumForm, setAlbumForm] = useState<{ open: boolean; album: Album | null; artist?: string; status?: AlbumStatus; barcode?: string }>({ open: false, album: null });
  const [posterForm, setPosterForm] = useState<{ open: boolean; eventId?: string }>({ open: false });
  const [setlistFor, setSetlistFor] = useState<ConcertEvent | null>(null);
  const [shareFor, setShareFor] = useState<ConcertEvent | null>(null);

  const reload = async () => {
    setBusy(true);
    try {
      const next = await api.bootstrap();
      setData(next);
      setSelectedArtist(cur => cur ? next.artists.find(a => a.id === cur.id) ?? null : null);
      setSelectedEvent(cur => cur ? next.events.find(e => e.id === cur.id) ?? null : null);
      setError('');
    } catch (e) { setError(e instanceof Error ? e.message : t('Could not load archive')); }
    finally { setBusy(false); }
  };
  useEffect(() => { void reload(); }, []);
  useEffect(() => { if (spotifyOpen?.notice) { setTab('music'); setAlbumList('listen'); } }, []);
  useEffect(() => {
    if (data.offline || !data.attachments) return;
    pinFiles(ticketFilePaths(data.events, data.attachments, today()));
  }, [data.events, data.attachments, data.offline]);

  useEffect(() => { window.scrollTo({ top: 0 }); setMobileArchiveOpen(false); }, [tab]);

  /* Show day: today's poster colours become the wall's colours and a "Poster" palette appears in the menu. */
  const [day, setDay] = useState(today());
  useEffect(() => { const id = window.setInterval(() => setDay(today()), 60_000); return () => window.clearInterval(id); }, []);
  const dayPalette = useMemo(() => showDayPalette(data.events, day), [data.events, day]);
  useEffect(() => { setPosterPalette(dayPalette); return () => setPosterPalette(null); }, [dayPalette]);
  useEffect(() => { setWallActive(tab === 'overview'); return () => setWallActive(false); }, [tab]);

  useEffect(() => {
    if (!mobileArchiveOpen) return;
    const onPointer = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (!t?.closest('.mobile-archive-menu, button[data-more]')) setMobileArchiveOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMobileArchiveOpen(false); };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onPointer); document.removeEventListener('keydown', onKey); };
  }, [mobileArchiveOpen]);

  const notify = (s: string) => { setToast(s); if(toastTimer.current!==null) window.clearTimeout(toastTimer.current); toastTimer.current=window.setTimeout(() => {setToast('');toastTimer.current=null;},2600); };
  useEffect(()=>()=>{if(toastTimer.current!==null)window.clearTimeout(toastTimer.current);},[]);
  const run = async (action: () => Promise<unknown>, successMessage: string) => {
    setSaving(true);
    try { await action(); await reload(); notify(successMessage); return true; }
    catch (e) { notify(e instanceof Error ? e.message : t('Operation failed')); return false; }
    finally { setSaving(false); }
  };

  const artistById = (id: string) => data.artists.find(a => a.id === id);
  const nameOf = (e: ConcertEvent) => artistById(e.artist_id)?.name ?? e.artist_name ?? t('Unknown band');
  const memoriesFor = (eventId: string) => (data.memories ?? []).filter(m => m.event_id === eventId);
  const attachmentsFor = (eventId: string) => (data.attachments ?? []).filter(a => a.event_id === eventId);
  const posters = useMemo(() => buildPosterItems(data.attachments ?? [], data.events, nameOf), [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const viewerItems = lightbox ? lightbox.items.map(i => posters.find(p => p.att.id === i.att.id)).filter((p): p is PosterItem => Boolean(p)) : [];

  const sameNight = (e: ConcertEvent) => {
    const night = groupNights(nightRows(data.events, e.night_id), nameOf)[0];
    return (night?.events ?? []).filter(x => x.id !== e.id).map(x => ({ event: x, name: nameOf(x), role: x.role ?? null }));
  };

  const nightTitle = (e: ConcertEvent) => e.event_name || [e.venue, fmtDate(e.event_date)].filter(Boolean).join(' · ') || nameOf(e);
  const editShow = (e: ConcertEvent) => {
    const night = nightRows(data.events, e.night_id);
    const bill = groupNights(night, nameOf)[0]?.events.filter(x => x.id !== e.id).map(nameOf) ?? [];
    setConcertForm({ open: true, event: e, billNames: bill, initialType: showTypeOf(night.length ? night : [e]) });
  };
  const addToNight = (e: ConcertEvent) => {
    const night = nightRows(data.events, e.night_id);
    openLog({ prefill: nightTemplate(e), join: e.night_id ? { id: e.night_id, title: nightTitle(e), type: showTypeOf(night) } : undefined });
  };

  /* ---------- band actions ---------- */
  const submitArtistForm = async (values: ArtistFormValues) => {
    const editing = artistForm.artist;
    const ok = await run(
      () => editing ? api.updateArtist(editing.id, values) : api.addArtist(values),
      editing ? t('Band updated.') : t('Band added.'),
    );
    if (ok) setArtistForm({ open: false, artist: null });
  };
  const deleteArtist = (a: Artist) => {
    const n = data.events.filter(e => e.artist_id === a.id).length;
    setConfirm({
      title: t('Delete {name}?', { name: a.name }),
      message: n > 0
        ? tn(n, 'This band has {n} show in your archive. Deleting the band also deletes it permanently. This cannot be undone.', 'This band has {n} shows in your archive. Deleting the band also deletes them permanently. This cannot be undone.')
        : t('This band will be removed from your collection permanently. This cannot be undone.'),
      confirmLabel: t('Delete band'),
      action: async () => { setConfirm(null); const ok = await run(() => api.deleteArtist(a.id), t('{name} deleted.', { name: a.name })); if (ok) setSelectedArtist(null); },
    });
  };

  /* ---------- music ---------- */
  const albums = data.albums ?? [];
  const sheetAlbum = albumSheetId ? albums.find(a => a.id === albumSheetId) ?? null : null;
  const submitAlbumForm = async (values: AlbumFormValues) => {
    const { addBand, bandGenre, ...typed } = values;
    const fields = typed as Partial<Album>;
    const editing = albumForm.album;
    setSaving(true);
    try {
      if (editing) await api.updateAlbum(editing.id, fields); else await api.addAlbum(fields);
      if (addBand && fields.artist) await api.addArtist({ name: fields.artist, genre: bandGenre?.trim() || 'Unclassified', status: 'want' }).catch(() => undefined);
      await reload();
      setAlbumList(fields.status ?? 'owned');
      setAlbumForm({ open: false, album: null });
      notify(editing ? t('Album updated.') : addBand ? t('Album added, and the band too.') : t('Album added.'));
    } finally { setSaving(false); }
  };
  const submitBulk: BulkSubmit = async (items, status, bands) => {
    setSaving(true);
    try {
      const r = await api.addAlbums(items);
      for (const b of bands) await api.addArtist({ name: b.name, genre: b.genre.trim() || 'Unclassified', status: 'want' }).catch(() => undefined);
      await reload();
      setAlbumList(status);
      setBulk(null);
      notify(r.skipped > 0
        ? t('{added} added, {skipped} were already there.', { added: tn(r.added, '{n} album', '{n} albums'), skipped: r.skipped })
        : tn(r.added, '{n} album added.', '{n} albums added.'));
    } finally { setSaving(false); }
  };
  // Moving an album off the to-hear queue onto a list it is already on (you queued a CD you own, then heard it): the queue
  // entry just goes away, and what you said about it (the rating) is kept on the entry that was already there.
  const settleAlbum = async (a: Album, patch: Partial<Album>) => {
    const twin = a.status === 'listen' && patch.status ? findTwin(albums, a, patch.status) : undefined;
    if (!twin) return api.updateAlbum(a.id, patch);
    if (patch.rating != null && String(patch.rating) !== '') await api.updateAlbum(twin.id, { rating: patch.rating } as Partial<Album>);
    await api.deleteAlbum(a.id);
    return twin;
  };
  const submitHeard = async (rating: string, next: HeardNext) => {
    const a = heardAlbum;
    if (!a) return;
    setSaving(true);
    try {
      await settleAlbum(a, { rating: rating || null, status: next, bought_on: next === 'owned' ? today() : null } as Partial<Album>);
      await reload();
      setAlbumList(next);
      setHeardAlbum(null);
      notify(next === 'buy' ? t('{name} is on your buying list.', { name: a.title }) : next === 'owned' ? t('{name} is in your collection.', { name: a.title }) : t('{name} saved as heard.', { name: a.title }));
    } finally { setSaving(false); }
  };
  const addFromScan = async (fields: Partial<Album>, status: AlbumStatus) => {
    await api.addAlbum(fields);
    await reload();
    setAlbumList(status);
  };
  const queueAlbum = (a: Album) => void run(() => api.addAlbum({ artist: a.artist, title: a.title, year: a.year ?? null, mbid: a.mbid ?? null, barcode: a.barcode ?? null, status: 'listen' }), t('{name} is on your to-hear list too.', { name: a.title }));
  const moveAlbum = (a: Album, to: AlbumStatus) => void run(() => settleAlbum(a, { status: to, bought_on: to === 'owned' ? today() : null }), to === 'owned' ? t('{name} is in your collection.', { name: a.title }) : t('Moved.'));
  const askDeleteAlbum = (a: Album) => setConfirm({
    title: t('Delete {name}?', { name: a.title }), message: t('This album will be removed from your library. This cannot be undone.'), confirmLabel: t('Delete album'),
    action: async () => { setConfirm(null); setAlbumForm({ open: false, album: null }); await run(() => api.deleteAlbum(a.id), t('Album deleted.')); },
  });
  const addBandFromAlbum = (name: string) => void run(() => api.addArtist({ name, genre: 'Unclassified', status: 'want' }), t('{name} added to your bands.', { name }));

  /* ---------- show actions ---------- */
  const submitConcertForm = async (values: ConcertFormValues) => {
    const editing = concertForm.event;
    const payload: EventInput = {
      lineup: values.lineup,
      lineup_genres: values.lineup_genres,
      show_type: values.show_type,
      event_name: values.event_name || null,
      tour: values.tour.trim() || null,
      event_date: values.event_date || null,
      venue: values.venue || null,
      city: values.city || null,
      state: values.state || null,
      country: values.country || null,
      ticket_status: values.ticket_status,
      ticket_price: values.ticket_price === '' ? null : Number(values.ticket_price),
      currency: values.currency || null,
      ticket_url: values.ticket_url || null,
      rating: values.rating === '' ? null : Number(values.rating.replace(',', '.')),
      review: values.review || null,
      travel_notes: values.travel_notes || null,
    };
    const ok = await run(
      async () => {
        let artist_id = values.artist_id;
        let createdNow = false;
        if (!artist_id) {
          const existingBand = data.artists.find(a => norm(a.name) === norm(values.new_band_name));
          if (existingBand) artist_id = existingBand.id;
          else {
            const created = await api.addArtist({ name: values.new_band_name, genre: values.new_band_genre.trim() || 'Unclassified', status: 'want' });
            artist_id = created.id; createdNow = true;
          }
        }
        const body = { ...payload, artist_id, ...(!editing && concertForm.join ? { night_id: concertForm.join.id } : {}) };
        try { return await (editing ? api.updateEvent(editing.id, body) : api.addEvent(body)); }
        catch (err) { if (createdNow) await reload(); throw err; } // keep the new band so a retry reuses it
      },
      editing ? t('Show updated.') : t('Show added.'),
    );
    if (ok) setConcertForm({ open: false, event: null });
  };
  const deleteEvent = (e: ConcertEvent) => {
    const rest = nightRows(data.events, e.night_id).filter(x => x.id !== e.id);
    setConfirm({
      title: t('Delete this show?'),
      message: t('{show} will be removed permanently, along with its memories and attachments.', { show: `${nameOf(e)} (${fmtDate(e.event_date)})` }) + ' ' + (rest.length ? tn(rest.length, 'The other band on this night stays logged.', 'The other {n} bands on this night stay logged.') + ' ' : '') + t('This cannot be undone.'),
      confirmLabel: t('Delete show'),
      action: async () => { setConfirm(null); const ok = await run(() => api.deleteEvent(e.id), t('Show deleted.')); if (ok) setSelectedEvent(null); },
    });
  };
  const deleteNight = (night: ConcertEvent[]) => {
    setConfirm({
      title: t('Delete this whole night?'),
      message: t('{show} will be removed permanently, with their memories and attachments. Bands that only came in through this night go back to where they were. This cannot be undone.', { show: `${night.map(nameOf).join(', ')} (${fmtDate(night[0]?.event_date)})` }),
      confirmLabel: t('Delete {n} shows', { n: night.length }),
      action: async () => { setConfirm(null); const ok = await run(() => api.deleteEvent(night[0].id, true), t('Night deleted.')); if (ok) setSelectedEvent(null); },
    });
  };
  const markNightAttended = async (night: ConcertEvent[]) => {
    await run(async () => { for (const e of night) if (e.ticket_status !== 'attended') await api.updateEvent(e.id, { ticket_status: 'attended' }); }, t('Night marked as attended.'));
  };
  const markAttended = async (e: ConcertEvent) => { await run(() => api.updateEvent(e.id, { ticket_status: 'attended' }), t('{name} marked as attended.', { name: nameOf(e) })); };
  const openLog = (patch: Partial<ConcertFormState> = {}) => { setMobileArchiveOpen(false); setConcertForm({ open: true, event: null, ...patch }); };

  /* ---------- memories + attachments ---------- */
  const addMemory = async (note: string) => { if (!selectedEvent) throw new Error(t('No show selected.')); const ok = await run(() => api.addMemory(selectedEvent.id, note), t('Memory added.')); if (!ok) throw new Error(t('Memory was not saved.')); };
  const editMemory = async (id: string, note: string) => { const ok = await run(() => api.updateMemory(id, note), t('Memory updated.')); if (!ok) throw new Error(t('Memory was not saved.')); };
  const deleteMemory = async (id: string) => { await run(() => api.deleteMemory(id), t('Memory deleted.')); };
  const saveSetlist = async (e: ConcertEvent, sets: SetlistSet[] | null, sourceUrl: string | null) => {
    const patch = { setlist: sets, setlist_url: sourceUrl };
    const ok = await run(() => api.updateEvent(e.id, patch), sets ? t('Setlist saved.') : t('Setlist removed.'));
    if (!ok) throw new Error(t('Setlist was not saved.'));
    setSetlistFor(null);
  };
  const uploadAttachment = async (file: File) => { if (!selectedEvent) throw new Error(t('No show selected.')); const ok = await run(() => api.addAttachment(selectedEvent.id, file), t('File attached.')); if (!ok) throw new Error(t('File was not attached.')); };
  const deleteAttachment = async (id: string, message = t('Attachment removed.')) => { await run(() => api.deleteAttachment(id), message); };
  /** A night shares one set of ticket colours, so a change goes to every show on it. */
  const nightOf = (e: ConcertEvent) => { const rows = nightRows(data.events, e.night_id); return rows.length ? rows : [e]; };
  const savePalette = async (e: ConcertEvent, palette: ShowPalette | null) => { for (const r of nightOf(e)) await api.updateEvent(r.id, { palette }); };
  const posterOfNight = (rows: ConcertEvent[]) => {
    const order = [...rows].sort((a, b) => (ROLE_ORDER[a.role ?? 'act'] ?? 9) - (ROLE_ORDER[b.role ?? 'act'] ?? 9));
    for (const r of order) { const a = (data.attachments ?? []).find(x => x.event_id === r.id && x.kind === 'poster'); if (a) return a; }
    return null;
  };
  const changePalette = async (e: ConcertEvent, pick: { hex: string } | 'auto') => {
    const current = paletteOf(nightOf(e));
    let next: ShowPalette | null = null;
    if (pick === 'auto') {
      const poster = posterOfNight(nightOf(e));
      const blob = poster ? await api.attachmentBlob(poster, 'thumb') ?? await api.attachmentBlob(poster) : null;
      next = blob ? await paletteFromBlob(blob) : null;
      if (!next) { notify(t('Could not read colours from the poster.')); return; }
    } else {
      next = withAccent(current ?? { accent: pick.hex, second: '#f0ece2', deep: '#111111', on: '#111111', swatches: [], auto: false }, pick.hex);
    }
    await run(() => savePalette(e, next), t('Ticket colour saved.'));
  };

  /* Shows whose posters were added before ticket colours existed get theirs once, on this device. */
  const paletteTried = useRef(new Set<string>());
  const paletteBusy = useRef(false);
  useEffect(() => {
    if (data.offline || !data.attachments?.length || paletteBusy.current) return;
    const nights = new Map<string, ConcertEvent[]>();
    for (const e of data.events) nights.set(e.night_id ?? e.id, [...(nights.get(e.night_id ?? e.id) ?? []), e]);
    const todo = [...nights].filter(([key, rows]) => !paletteTried.current.has(key) && !paletteOf(rows) && posterOfNight(rows));
    if (!todo.length) return;
    paletteBusy.current = true;
    void (async () => {
      const done = new Map<string, ShowPalette>();
      for (const [key, rows] of todo) {
        paletteTried.current.add(key);
        try {
          const poster = posterOfNight(rows)!;
          const blob = await api.attachmentBlob(poster, 'thumb') ?? await api.attachmentBlob(poster);
          const palette = blob ? await paletteFromBlob(blob) : null;
          if (!palette) continue;
          for (const r of rows) { await api.updateEvent(r.id, { palette }); done.set(r.id, palette); }
        } catch { /* try again next visit */ }
      }
      paletteBusy.current = false;
      if (done.size) setData(d => ({ ...d, events: d.events.map(e => done.has(e.id) ? { ...e, palette: done.get(e.id) } : e) }));
    })();
  }, [data.events, data.attachments, data.offline]); // eslint-disable-line react-hooks/exhaustive-deps

  const uploadPoster = async (eventId: string, file: File) => {
    setSaving(true);
    try {
      const prepared = await prepareImage(file);
      await api.addPoster(eventId, file, prepared);
      const shown = data.events.find(x => x.id === eventId);
      const have = shown ? paletteOf(nightOf(shown)) : null;
      if (shown && prepared.palette && (!have || have.auto !== false)) { try { await savePalette(shown, prepared.palette); } catch { /* the poster is saved; colours can be picked later */ } }
      await reload();
      setPosterForm({ open: false });
      notify(t('Poster added to the collection.'));
    } finally { setSaving(false); }
  };
  const askRemovePoster = (att: { id: string; filename: string }) => setConfirm({
    title: t('Remove this poster?'), message: t('{name} will be permanently deleted, including the full-quality original. This cannot be undone.', { name: att.filename }), confirmLabel: t('Remove poster'),
    action: async () => { setConfirm(null); await deleteAttachment(att.id, t('Poster removed.')); },
  });

  /* ---------- export / import ---------- */
  const download = (blob: Blob, name: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    a.click(); URL.revokeObjectURL(url);
  };

  const exportArchive = async (withFiles = false) => {
    try {
      const archive = await api.exportArchive();
      if (!withFiles) {
        download(new Blob([JSON.stringify(archive, null, 2)], { type: 'application/json' }), `livewire-archive-${today()}.json`);
        notify(t('Archive exported. Uploaded files are not in this file; use "Export with files" for those.'));
        return;
      }
      const files = data.attachments ?? [];
      const bytes = files.reduce((n, f) => n + f.size, 0);
      if (bytes > 600 * 1024 * 1024) throw new Error(t('Your files add up to {mb} MB, too much to zip in the browser. Export the data on its own instead.', { mb: Math.round(bytes / 1048576) }));
      setSaving(true);
      const { blob, missing } = await buildArchiveZip(archive, files, (f, v) => api.attachmentBlob(f, v));
      download(blob, `livewire-backup-${today()}.zip`);
      notify(missing ? tn(missing, 'Backup saved, but {n} file could not be read.', 'Backup saved, but {n} files could not be read.') : tn(files.length, 'Backup saved with {n} file.', 'Backup saved with {n} files.'));
    } catch (e) { notify(e instanceof Error ? e.message : t('Export failed')); }
    finally { setSaving(false); }
  };

  const importArchiveFile = async (file: File) => {
    try {
      const isZip = /\.zip$/i.test(file.name) || file.type === 'application/zip';
      const zip = isZip ? await readArchiveZip(file) : null;
      const parsed = zip ? zip.archive : JSON.parse(await file.text()) as ArchiveExport;
      if (parsed.format !== 'livewire-archive' || parsed.version !== 1 || !Array.isArray(parsed.artists) || !Array.isArray(parsed.events)) {
        throw new Error(t('This is not a valid LIVEWIRE archive file.'));
      }
      setConfirm({
        title: t('Import archive?'),
        message: zip
          ? t('Existing records will be kept. Matching bands will be reused, and files from the backup are added to their shows unless the show already has them.')
          : t('Existing records will be kept. Matching bands will be reused and imported shows will be linked to them. A .json backup does not contain uploaded files; use a .zip backup for those.'),
        confirmLabel: t('Import archive'),
        action: async () => {
          setConfirm(null);
          setSaving(true);
          try {
            const result = await api.importArchive(parsed);
            let restored = 0;
            if (zip) {
              for (const meta of parsed.attachments ?? []) {
                const bytes = zip.full(meta);
                if (!bytes) continue;
                const has = (data.attachments ?? []).some(a => a.event_id === meta.event_id && a.filename === meta.filename && a.size === meta.size);
                if (has) continue;
                if (await api.restoreAttachment(meta, bytes, zip.thumb(meta))) restored++;
              }
            }
            await reload();
            notify(zip ? t('Imported {bands} bands, {shows} shows, {memories} memories and {files} files. {skipped} records skipped.', { bands: result.artists, shows: result.events, memories: result.memories, files: restored, skipped: result.skipped }) : t('Imported {bands} bands, {shows} shows and {memories} memories. {skipped} records skipped.', { bands: result.artists, shows: result.events, memories: result.memories, skipped: result.skipped }));
          } catch (e) { notify(e instanceof Error ? e.message : t('Import failed')); }
          finally { setSaving(false); }
        },
      });
    } catch (e) { notify(e instanceof Error ? e.message : t('Could not read archive file')); }
  };

  const archiveButtons = (afterClick: () => void = () => undefined) => <>
    <button className="export-button" onClick={() => { afterClick(); void exportArchive(false); }}><Download size={14}/> {t('Export data')}</button>
    <button className="export-button" onClick={() => { afterClick(); void exportArchive(true); }}><Download size={14}/> {t('Export with files')}</button>
    <label className="export-button">
      <Upload size={14}/> {t('Import backup')}
      <input type="file" accept="application/json,.json,application/zip,.zip" hidden onChange={e => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; afterClick(); if (file) void importArchiveFile(file); }}/>
    </label>
  </>;

  const title = tab === 'overview' ? t('The wall') : tab === 'artists' ? t('The bands') : tab === 'posters' ? t('The posters') : tab === 'stats' ? t('The stats') : tab === 'music' ? t('The music') : t('The shows');

  return <div className="app-shell">
    <aside className="sidebar">
      <a className="brand" href="#" onClick={e => { e.preventDefault(); setTab('overview'); }}><span className="brand-name">{t('LIVE')}<span>{t('WIRE')}</span></span></a>
      <button className="primary-button full side-log" onClick={() => openLog()} ><Plus size={16}/> {t('Log a show')}</button>
      <nav className="side-nav" aria-label={t('Main navigation')}>
        <button className={tab === 'overview' ? 'active' : ''} aria-current={tab === 'overview' ? 'page' : undefined} onClick={() => setTab('overview')}><LayoutDashboard size={16}/>{t('The wall')}</button>
        <button className={tab === 'artists' ? 'active' : ''} aria-current={tab === 'artists' ? 'page' : undefined} onClick={() => setTab('artists')}><Guitar size={16}/>{t('The bands')}<span className="nav-count">{data.artists.length}</span></button>
        <button className={tab === 'events' ? 'active' : ''} aria-current={tab === 'events' ? 'page' : undefined} onClick={() => setTab('events')}><CalendarDays size={16}/>{t('The shows')}<span className="nav-count">{data.events.length}</span></button>
        <button className={tab === 'music' ? 'active' : ''} aria-current={tab === 'music' ? 'page' : undefined} onClick={() => setTab('music')}><Disc3 size={16}/>{t('The music')}<span className="nav-count">{albums.filter(a => a.status === 'owned').length}</span></button>
        <button className={tab === 'posters' ? 'active' : ''} aria-current={tab === 'posters' ? 'page' : undefined} onClick={() => setTab('posters')}><Images size={16}/>{t('The posters')}<span className="nav-count">{posters.length}</span></button>
        <button className={tab === 'stats' ? 'active' : ''} aria-current={tab === 'stats' ? 'page' : undefined} onClick={() => setTab('stats')}><BarChart3 size={16}/>{t('The stats')}</button>
      </nav>
      <div className="sidebar-bottom">{archiveButtons()}</div>
    </aside>

    <main className="main">
      <header className="topbar">
        <div className="breadcrumb">{t('LIVEWIRE')}<span className="sep">//</span><span className="crumb">{title.toUpperCase()}</span></div>
        <div className="topbar-right">
        <PaletteSwitch/>
        <LanguageSwitch/>
        </div>
      </header>
      {data.offline && (data.expired
        ? <div className="offline-banner" role="status">{t('Your sign-in has expired. This is your last saved copy. Reload the page to sign in again.')}<button onClick={() => location.reload()}>{t('Reload')}</button></div>
        : <div className="offline-banner" role="status">{t('Offline. This is your last saved copy, so changes are paused until you have a signal.')}<button onClick={() => void reload()}>{t('Try again')}</button></div>)}
      {error && <div className="error-banner" role="alert">{error}{error === t('Your sign-in has expired. Reload the page to sign in again.')
        ? <button onClick={() => location.reload()}>{t('Reload')}</button>
        : <button onClick={() => void reload()}>{t('Retry')}</button>}</div>}
      {amp ? <Standby on={amp === 'on'}/> : busy && data.artists.length === 0 ? null : <>
        {tab === 'overview' && <Wall
          artists={data.artists} events={data.events}
          onOpenEvent={setSelectedEvent} onOpenArtist={setSelectedArtist}
          onLog={() => openLog()}
          onGoBands={s => { setBandQuery(''); setBandFilter(s); setTab('artists'); }}
          onGoShows={f => { setShowQuery(''); setShowFilter(f); setTab('events'); }}
          posters={posters} onOpenPoster={(list, i) => setLightbox({ items: list, startId: i.att.id })} onGoPosters={() => setTab('posters')}
        />}
        {tab === 'music' && <MusicPage albums={albums} artists={data.artists} events={data.events} list={albumList} onList={setAlbumList} query={albumQuery} onQuery={setAlbumQuery}
          onAdd={() => setAlbumForm({ open: true, album: null, status: albumList })} onDiscography={() => setBulk({ kind: 'discography', status: albumList })} onPaste={() => setBulk({ kind: 'paste', status: albumList })} onScan={() => setScanCheck(true)} onHeard={setHeardAlbum} onOpen={a => setAlbumSheetId(a.id)} onEdit={a => setAlbumForm({ open: true, album: a })} onDelete={askDeleteAlbum}
          onMove={moveAlbum} onQueue={queueAlbum} onAddBand={addBandFromAlbum} onOpenBand={setSelectedArtist}
          spotify={spotify.status} onSpotify={() => { void spotify.refresh(); setSpotifyOpen({ notice: null }); }}/>}
        {tab === 'stats' && <StatsPage events={data.events} artists={data.artists} albums={albums} nameOf={nameOf} onOpenEvent={setSelectedEvent} onOpenAlbum={a => setAlbumSheetId(a.id)}/>}
        {tab === 'posters' && <PostersPage items={posters} hasShows={data.events.length > 0} onOpen={(list, i) => setLightbox({ items: list, startId: i.att.id })} onAdd={() => setPosterForm({ open: true })}/>}
        {tab === 'artists' && <BandsPage
          artists={data.artists} events={data.events}
          query={bandQuery} onQuery={setBandQuery} filter={bandFilter} onFilter={setBandFilter}
          onOpen={setSelectedArtist} onAdd={() => setArtistForm({ open: true, artist: null })} onFilled={() => void reload()}
          onEdit={a => setArtistForm({ open: true, artist: a })} onDelete={deleteArtist}
        />}
        {tab === 'events' && <ShowsPage
          artists={data.artists} events={data.events}
          query={showQuery} onQuery={setShowQuery} filter={showFilter} onFilter={setShowFilter}
          onOpen={setSelectedEvent} onLog={() => openLog()}
          onEdit={editShow} onDelete={deleteEvent}
          onMarkAttended={e => void markAttended(e)}
          onAddToNight={addToNight}
          onDeleteNight={deleteNight} onMarkNightAttended={n => void markNightAttended(n)}
          onPoster={() => setYearPoster(true)}
        />}
      </>}
    </main>

    {mobileArchiveOpen && <div className="mobile-archive-menu" role="group" aria-label={t('More')}>
      <div className="more-prefs"><PaletteSwitch/><LanguageSwitch/></div>
      <button className={`export-button${tab === 'events' ? ' on' : ''}`} aria-current={tab === 'events' ? 'page' : undefined} onClick={() => { setMobileArchiveOpen(false); setTab('events'); }}><CalendarDays size={14}/> {t('Shows')}</button>
      <button className={`export-button${tab === 'posters' ? ' on' : ''}`} aria-current={tab === 'posters' ? 'page' : undefined} onClick={() => { setMobileArchiveOpen(false); setTab('posters'); }}><Images size={14}/> {t('Posters')}</button>
      <button className={`export-button${tab === 'stats' ? ' on' : ''}`} aria-current={tab === 'stats' ? 'page' : undefined} onClick={() => { setMobileArchiveOpen(false); setTab('stats'); }}><BarChart3 size={14}/> {t('The stats')}</button>
      <div className="more-rule" role="separator"/>
      {archiveButtons(() => setMobileArchiveOpen(false))}
    </div>}
    <nav className="mobile-nav" aria-label={t('Mobile navigation')}>
      <button className={tab === 'overview' ? 'active' : ''} aria-current={tab === 'overview' ? 'page' : undefined} onClick={() => setTab('overview')}><LayoutDashboard size={20}/><span>{t('Wall')}</span></button>
      <button className={tab === 'artists' ? 'active' : ''} aria-current={tab === 'artists' ? 'page' : undefined} onClick={() => setTab('artists')}><Guitar size={20}/><span>{t('Bands')}</span></button>
      <button className="log" onClick={() => openLog()} aria-label={t('Log a show')}><span className="log-mark"><Plus size={22}/></span></button>
      <button className={tab === 'music' ? 'active' : ''} aria-current={tab === 'music' ? 'page' : undefined} onClick={() => setTab('music')}><Disc3 size={20}/><span>{t('Music')}</span></button>
      <button className={['events', 'posters', 'stats'].includes(tab) ? 'active' : ''} onClick={()=>setMobileArchiveOpen(v=>!v)} aria-expanded={mobileArchiveOpen} aria-haspopup="true" aria-label={t('More')} data-more><MoreHorizontal size={20}/><span>{t('More')}</span></button>
    </nav>

    {selectedArtist && <ArtistDetailModal
      artist={selectedArtist}
      onSaveProfile={async (mbid, profile) => {
        const genre = !selectedArtist.genre || selectedArtist.genre === 'Unclassified' ? genreLine(profile) : null;
        const ok = await run(() => api.updateArtist(selectedArtist.id, { mbid, profile, ...(genre ? { genre } : {}) }), t('Band details saved.'));
        if (!ok) throw new Error(t('Could not save.'));
      }}
      events={featuringEvents(selectedArtist, data.events)}
      albums={albumsOfBand(albums, selectedArtist)}
      onAddAlbum={() => { const name = selectedArtist.name; setSelectedArtist(null); setAlbumForm({ open: true, album: null, artist: name, status: 'owned' }); }}
      onAddDiscography={() => { const name = selectedArtist.name; setSelectedArtist(null); setBulk({ kind: 'discography', bands: [name], status: 'owned' }); }}
      onOpenMusic={() => { setSelectedArtist(null); setAlbumQuery(selectedArtist.name); setTab('music'); }}
      nightMates={e => nightRows(data.events, e.night_id).filter(x => x.id !== e.id).map(nameOf)}
      onClose={() => setSelectedArtist(null)}
      onStatus={s => void run(() => api.updateArtist(selectedArtist.id, { status: s }), `${selectedArtist.name}: ${statusLabel[s].toLowerCase()}.`)}
      onAddEvent={() => { setSelectedArtist(null); openLog({ preselect: selectedArtist.id }); }}
      onEdit={() => { setArtistForm({ open: true, artist: selectedArtist }); setSelectedArtist(null); }}
      onDelete={() => deleteArtist(selectedArtist)}
      onOpenEvent={e => { setSelectedArtist(null); setSelectedEvent(e); }}
    />}
    {selectedEvent && <ConcertDetailModal key={selectedEvent.id}
      event={selectedEvent}
      artist={artistById(selectedEvent.artist_id)}
      sameNight={sameNight(selectedEvent)}
      onOpenSibling={setSelectedEvent}
      onSaveLoudness={async loudness => { const ok = await run(() => api.updateEvent(selectedEvent.id, { loudness }), t('Loudness saved.')); if (!ok) throw new Error(t('Could not save.')); }}
      onPrepare={bands => { setSelectedEvent(null); setBulk({ kind: 'discography', bands, status: 'listen' }); }}
      onSetlist={() => setSetlistFor(selectedEvent)}
      onShare={() => setShareFor(selectedEvent)}
      memories={memoriesFor(selectedEvent.id)}
      attachments={attachmentsFor(selectedEvent.id)}
      posters={(() => { const ids = new Set([selectedEvent.id, ...nightRows(data.events, selectedEvent.night_id).map(x => x.id)]); return posters.filter(p => ids.has(p.att.event_id)); })()}
      onOpenPoster={(list, i) => setLightbox({ items: list, startId: i.att.id })}
      onAddPoster={() => setPosterForm({ open: true, eventId: selectedEvent.id })}
      palette={paletteOf(nightOf(selectedEvent))}
      onPalette={pick => changePalette(selectedEvent, pick)}
      onClose={() => setSelectedEvent(null)}
      onEdit={() => { editShow(selectedEvent); setSelectedEvent(null); }}
      onDelete={() => deleteEvent(selectedEvent)}
      onMarkAttended={() => void markAttended(selectedEvent)}
      onAddMemory={addMemory}
      onEditMemory={editMemory}
      onDeleteMemory={deleteMemory}
      onUploadAttachment={uploadAttachment}
      onDeleteAttachment={deleteAttachment}
    />}
    {shareFor && <ShareModal key={`share-${shareFor.id}`} event={data.events.find(x => x.id === shareFor.id) ?? shareFor} artistName={nameOf(shareFor)} files={attachmentsFor(shareFor.id).filter(a => a.kind !== 'poster' && !a.key.startsWith('local-'))}
      posters={[shareFor.id, ...sameNight(shareFor).map(x => x.event.id)].flatMap(id => attachmentsFor(id)).filter(a => a.kind === 'poster' && !a.key.startsWith('local-'))} onClose={() => setShareFor(null)}/>}
    {bulk?.kind === 'discography' && <DiscographyModal artists={data.artists} albums={albums} initialBands={bulk.bands} initialStatus={bulk.status} busy={saving} onClose={() => setBulk(null)} onSubmit={submitBulk}/>}
    {bulk?.kind === 'paste' && <PasteListModal artists={data.artists} albums={albums} initialStatus={bulk.status} busy={saving} onClose={() => setBulk(null)} onSubmit={submitBulk} onBandsOnly={(names, status) => setBulk({ kind: 'discography', bands: names, status })}/>}
    {yearPosterOpen && <YearPosterModal events={data.events} artists={data.artists} albums={albums} onClose={() => setYearPoster(false)}/>}
    {spotifyOpen && <SpotifyModal status={spotify.status} onStatus={spotify.setStatus} albums={albums} notice={spotifyOpen.notice}
      onEdit={a => { setSpotifyOpen(null); setAlbumForm({ open: true, album: a }); }}
      onClose={() => { setSpotifyOpen(null); void spotify.refresh(); }}/>}
    {heardAlbum && <HeardModal album={heardAlbum} busy={saving} onClose={() => setHeardAlbum(null)} onSubmit={submitHeard}/>}
    {scanCheck && <ScanCheckModal albums={albums} onClose={() => setScanCheck(false)} onOpenAlbum={a => setAlbumForm({ open: true, album: a })} onAdd={addFromScan} onManual={code => { setScanCheck(false); setAlbumForm({ open: true, album: null, status: albumList, barcode: code }); }}/>}
    {sheetAlbum && <AlbumSheet album={sheetAlbum} lists={albums.filter(x => x.id === sheetAlbum.id || findDuplicate([x], sheetAlbum.artist, sheetAlbum.title))}
      onEdit={() => { setAlbumSheetId(null); setAlbumForm({ open: true, album: sheetAlbum }); }} onClose={() => setAlbumSheetId(null)}/>}
    {albumForm.open && <AlbumFormModal album={albumForm.album} defaults={{ status: albumForm.status, artist: albumForm.artist, barcode: albumForm.barcode }} artists={data.artists} busy={saving} onClose={() => setAlbumForm({ open: false, album: null })} onSubmit={submitAlbumForm}/>}
    {artistForm.open && <ArtistFormModal artist={artistForm.artist} onClose={() => setArtistForm({ open: false, artist: null })} onSubmit={submitArtistForm} busy={saving}/>}
    {concertForm.open && <ConcertFormModal event={concertForm.event} prefill={concertForm.prefill} billNames={concertForm.billNames} initialType={concertForm.initialType} join={concertForm.join} artists={data.artists} events={data.events} preselectedArtistId={concertForm.preselect} onClose={() => setConcertForm({ open: false, event: null })} onSubmit={submitConcertForm} onSetlist={concertForm.event ? () => setSetlistFor(concertForm.event) : undefined} setlistSongs={concertForm.event ? setlistSongCount(data.events.find(x => x.id === concertForm.event!.id)?.setlist) : undefined} busy={saving}/>}
    {/* After the show form, so it opens on top when started from there. */}
    {setlistFor && <SetlistModal key={`setlist-${setlistFor.id}`} event={data.events.find(x => x.id === setlistFor.id) ?? setlistFor} artistName={nameOf(setlistFor)} sharedNight={sameNight(setlistFor).length > 0 || !!setlistFor.lineup?.length} busy={saving} onClose={() => setSetlistFor(null)} onSave={(sets, url) => saveSetlist(data.events.find(x => x.id === setlistFor.id) ?? setlistFor, sets, url)}/>}
    {posterForm.open && <AddPosterModal events={data.events} nameOf={nameOf} eventId={posterForm.eventId} busy={saving} onClose={() => setPosterForm({ open: false })} onSubmit={uploadPoster}/>}
    {lightbox && <Lightbox items={viewerItems} startId={lightbox.startId} onClose={() => setLightbox(null)}
      onOpenShow={e => { setLightbox(null); setSelectedEvent(e); }} onDelete={askRemovePoster}/>}
    {confirm && <ConfirmDialog title={confirm.title} message={confirm.message} confirmLabel={confirm.confirmLabel} danger onConfirm={() => void confirm.action()} onCancel={() => setConfirm(null)}/>}
    {toast && <div className="toast" role="status">{toast}</div>}
  </div>;
}

export default App;
