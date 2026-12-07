import { useMemo, useState } from 'react';
import { t, tn } from './i18n';
import { rich } from './i18nReact';
import { ListOrdered, Plus, Save } from 'lucide-react';
import type { Artist, ConcertEvent, TicketStatus } from './types';
import { BRAZILIAN_STATES, COUNTRIES, DEFAULT_COUNTRY, isBrazil } from './locations';
import { ChipInput, Combobox, ConfirmDialog, Modal } from './components';
import { norm, today } from './format';
import { statusForDate } from './shows';
import { ROLE_LABEL, SHOW_TYPES, roleFor } from './nights';
import type { ShowType } from './nights';

export interface ConcertFormValues {
  artist_id: string;
  /** Set instead of artist_id when the band doesn't exist yet; it's created on save. */
  new_band_name: string;
  new_band_genre: string;
  /** The other bands on the night, by name. Each gets a show record of its own. */
  lineup: string[];
  show_type: ShowType;
  /** Optional genres for new bands added through the lineup field, keyed by normalized band name. */
  lineup_genres: Record<string, string>;
  event_name: string;
  /** This band's own tour: not shared with the other bands on the night. */
  tour: string;
  event_date: string;
  venue: string;
  country: string;
  state: string;
  city: string;
  ticket_status: TicketStatus;
  ticket_price: string;
  currency: string;
  ticket_url: string;
  rating: string;
  review: string;
  travel_notes: string;
}

const CURRENCIES = ['BRL','USD','EUR','GBP','ARS','MXN','CLP','COP','PEN','UYU','JPY','CAD','AUD','SEK','NOK','DKK','PLN','CHF','CNY','KRW','INR','ZAR'];

const STATUS_CHOICES: { value: TicketStatus; label: string }[] = [
  { value: 'none', get label() { return t('No ticket yet'); } },
  { value: 'purchased', get label() { return t('Ticket secured'); } },
  { value: 'attended', get label() { return t('Attended'); } },
];

function toValues(event: ConcertEvent | null, prefill: Partial<ConcertEvent> | undefined, preselectedArtistId: string | undefined, billNames: string[], initialType: ShowType): ConcertFormValues {
  const src = event ?? prefill ?? null;
  return {
    artist_id: event?.artist_id ?? preselectedArtistId ?? '',
    new_band_name: '',
    new_band_genre: '',
    lineup: event ? billNames : [],
    show_type: initialType,
    lineup_genres: {},
    event_name: src?.event_name ?? '',
    tour: event?.tour ?? '',
    event_date: src?.event_date ?? '',
    venue: src?.venue ?? '',
    country: src?.country ?? DEFAULT_COUNTRY,
    state: src?.state ?? '',
    city: src?.city ?? '',
    ticket_status: src?.ticket_status ?? 'none',
    ticket_price: event?.ticket_price != null ? String(event.ticket_price) : '',
    currency: event?.currency ?? src?.currency ?? 'BRL',
    ticket_url: event?.ticket_url ?? '',
    rating: event?.rating != null ? String(event.rating) : '',
    review: event?.review ?? '',
    travel_notes: event?.travel_notes ?? '',
  };
}

export function ConcertFormModal({ event, prefill, billNames = [], initialType = 'support', join, artists, events, preselectedArtistId, onClose, onSubmit, onSetlist, setlistSongs, busy }: {
  event: ConcertEvent | null;
  prefill?: Partial<ConcertEvent>;
  /** Editing: the other bands on this show's night. */
  billNames?: string[];
  initialType?: ShowType;
  /** Adding a band to a night that already exists. */
  join?: { id: string; title: string; type: ShowType };
  /** Editing: open the setlist editor for this show. */
  onSetlist?: () => void;
  /** Songs in the saved setlist, for the summary line. */
  setlistSongs?: number;
  artists: Artist[];
  events: ConcertEvent[];
  preselectedArtistId?: string;
  onClose: () => void;
  onSubmit: (values: ConcertFormValues) => Promise<void>;
  busy: boolean;
}) {
  const initial = useMemo(() => toValues(event, prefill, preselectedArtistId, billNames, join?.type ?? initialType), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [v, setV] = useState<ConcertFormValues>(initial);
  const [error, setError] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  // Once the person touches these, stop helping.
  const [statusTouched, setStatusTouched] = useState(Boolean(event || prefill?.ticket_status));
  const [placeTouched, setPlaceTouched] = useState(Boolean(event));
  const set = (patch: Partial<ConcertFormValues>) => setV(prev => ({ ...prev, ...patch }));

  const isEdit = Boolean(event);
  const joining = Boolean(join);
  const typeInfo = SHOW_TYPES.find(t => t.value === v.show_type) ?? SHOW_TYPES[0];
  const billLabel = v.show_type === 'cobill' ? t('Other headliners') : v.show_type === 'festival' ? t('Other acts') : t('Also on the bill');
  const dirty = JSON.stringify(v) !== JSON.stringify(initial);
  const requestClose = () => { if (dirty) setConfirmDiscard(true); else onClose(); };

  const artistNames = useMemo(() => artists.map(a => a.name).sort((a, b) => a.localeCompare(b)), [artists]);
  const artistName = artists.find(a => a.id === v.artist_id)?.name ?? '';
  const isUntracked = (name: string) => !artists.some(a => norm(a.name) === norm(name));

  // Most recent place we've seen for each venue, so picking a venue fills in where it is.
  const venueIndex = useMemo(() => {
    const m = new Map<string, { venue: string; city: string; state: string; country: string; date: string }>();
    for (const e of events) {
      if (!e.venue) continue;
      const k = norm(e.venue);
      const prev = m.get(k);
      const date = e.event_date ?? '';
      if (!prev || date > prev.date) m.set(k, { venue: e.venue, city: e.city ?? '', state: e.state ?? '', country: e.country ?? DEFAULT_COUNTRY, date });
    }
    return m;
  }, [events]);
  const venueOptions = useMemo(() => [...venueIndex.values()].map(x => x.venue).sort((a, b) => a.localeCompare(b)), [venueIndex]);

  const cityOptions = useMemo(() => {
    const out = new Set<string>();
    for (const e of events) if (e.city && e.country === v.country && (!v.state || e.state === v.state)) out.add(e.city);
    return [...out].sort((a, b) => a.localeCompare(b));
  }, [events, v.country, v.state]);

  const onVenue = (venue: string) => {
    const known = venueIndex.get(norm(venue));
    if (known && !placeTouched) set({ venue: known.venue, city: known.city, state: known.state, country: known.country });
    else set({ venue });
  };
  const onDate = (event_date: string) => {
    set(statusTouched ? { event_date } : { event_date, ticket_status: statusForDate(event_date) });
  };

  const brazilian = isBrazil(v.country);
  const isPast = v.ticket_status === 'attended' || Boolean(v.event_date && v.event_date < today());
  const showTicket = v.ticket_status !== 'none' || Boolean(v.ticket_price || v.ticket_url);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!v.artist_id && !v.new_band_name) { setError(t('Choose a band, or type a name to add a new one.')); return; }
    if (v.ticket_price && Number.isNaN(Number(v.ticket_price))) { setError(t('Ticket price must be a number.')); return; }
    const rating = Number(v.rating.replace(',', '.'));
    if (v.rating && (Number.isNaN(rating) || rating < 1 || rating > 10)) { setError(t('Rating must be between 1 and 10.')); return; }
    if (v.ticket_url && !/^https?:\/\//i.test(v.ticket_url)) { setError(t('Ticket link must start with http:// or https://.')); return; }
    await onSubmit(v);
  };

  return <Modal title={isEdit ? t('Edit show') : t('Log a show')} kicker={isEdit ? t('EDIT SHOW') : t('NEW SHOW')} onClose={requestClose} wide>
    <form className="modal-form" onSubmit={e => { void submit(e); }} noValidate>
      <h2 className="modal-title">{isEdit ? t('Edit show') : t('Log a show')}</h2>
      <p className="modal-sub">{isEdit ? t('Update this record.') : t('Only the band is required. Add the rest now or later.')}</p>

      <fieldset className="form-section">
        <legend>{t('The show')}</legend>
        <div className="form-label">
          <label htmlFor="show-band">{t('Band')} <b aria-hidden="true">*</b></label>
          <Combobox id="show-band" value={artistName || v.new_band_name} options={artistNames} placeholder={t('Search or add a band…')}
            createLabel={t('Add new band')}
            onChange={name => set({ artist_id: artists.find(a => a.name === name)?.id ?? '', new_band_name: '', new_band_genre: '' })}
            onCreate={name => set({ artist_id: '', new_band_name: name })}/>
        </div>
        {v.new_band_name && <div className="new-band">
          <p><b>{t('New band.')}</b> {t('“{name}” will be added to The Bands when you save.', { name: v.new_band_name })}</p>
          <label className="form-label" htmlFor="new-band-genre"><span>{t('Genre')} <i>{t('optional')}</i></span>
            <input id="new-band-genre" value={v.new_band_genre} onChange={e => set({ new_band_genre: e.target.value })} placeholder={t('e.g. Progressive Metal')}/>
          </label>
        </div>}
        <div className="form-label">
          <label htmlFor="show-date">{t('Date')}</label>
          <input id="show-date" type="date" value={v.event_date} onChange={e => onDate(e.target.value)}/>
        </div>
        <div className="form-label" role="group" aria-labelledby="status-label">
          <span id="status-label">{t('Ticket')}</span>
          <div className="status-choices tight">
            {STATUS_CHOICES.map(s => <button key={s.value} type="button" aria-pressed={v.ticket_status === s.value}
              className={v.ticket_status === s.value ? 'chosen' : ''}
              onClick={() => { setStatusTouched(true); set({ ticket_status: s.value }); }}>{s.label}</button>)}
          </div>
          {!statusTouched && v.event_date && <small className="hint">{t('Picked from the date. Tap another option to change it.')}</small>}
        </div>
        {!joining && <div className="form-label" role="group" aria-labelledby="type-label">
          <span id="type-label">{t('Show type')}</span>
          <div className="status-choices tight">
            {SHOW_TYPES.map(t => <button key={t.value} type="button" aria-pressed={v.show_type === t.value}
              className={v.show_type === t.value ? 'chosen' : ''} onClick={() => set({ show_type: t.value })}>{t.label}</button>)}
          </div>
          <small className="hint">{typeInfo.hint}</small>
        </div>}
        <div className="form-label">
          <label htmlFor="show-event">{t('Event')}</label>
          <input id="show-event" value={v.event_name} onChange={e => set({ event_name: e.target.value })} placeholder={t('Festival or event name')}/>
        </div>
        <div className="form-label">
          <label htmlFor="show-tour">{t('Tour')}</label>
          <input id="show-tour" value={v.tour} onChange={e => set({ tour: e.target.value })} maxLength={120} placeholder={t("This band's tour, if it has one")}/>
        </div>
        {joining ? <p className="new-band join-note">
          <span>{rich('Adding to **{title}** as {role}. Date and place come from that night.', { title: join!.title, role: ROLE_LABEL[roleFor(join!.type, false)].toLowerCase() })}</span>
        </p> : <div className="form-label">
          <label htmlFor="show-lineup">{billLabel}</label>
          <ChipInput id="show-lineup" label={billLabel} values={v.lineup} onChange={lineup => {
            // A band can't be on its own bill.
            const self = norm(artistName || v.new_band_name);
            const normalized = lineup.filter(n => !self || norm(n) !== self).map(n => artists.find(a => norm(a.name) === norm(n))?.name ?? n);
            const keep = new Set(normalized.filter(isUntracked).map(norm));
            set({ lineup: normalized, lineup_genres: Object.fromEntries(Object.entries(v.lineup_genres).filter(([key]) => keep.has(key))) });
          }} isNew={isUntracked}
            suggestions={artistNames.filter(n => n !== artistName)} placeholder={t('Add a band, press Enter')}/>
          {v.lineup.filter(isUntracked).map((name, index) => <label className="form-label lineup-new-genre" key={norm(name)} htmlFor={"lineup-genre-" + index}>
            <span>{name} <i>{t('new band · genre optional')}</i></span>
            <input id={"lineup-genre-" + index} value={v.lineup_genres[norm(name)] ?? ''} onChange={e => set({ lineup_genres: { ...v.lineup_genres, [norm(name)]: e.target.value } })} placeholder={t('e.g. Progressive Metal')}/>
          </label>)}
          <small className="hint">{t('Each band gets its own show, with its own status and rating. New bands are added to The Bands and start with this show’s ticket status.')}{isEdit ? ' ' + t('A band you take off keeps its show if it has a rating, notes or memories.') : ''}</small>
        </div>}
      </fieldset>

      <fieldset className="form-section">
        <legend>{t('Where')}</legend>
        <div className="form-label">
          <label htmlFor="concert-venue">{t('Venue')}</label>
          <Combobox id="concert-venue" value={v.venue} onChange={onVenue} options={venueOptions} placeholder={t('Venue name')} allowFree/>
        </div>
        <div className="two-fields">
          <div className="form-label">
            <label htmlFor="concert-city">{t('City')}</label>
            <Combobox id="concert-city" value={v.city} onChange={city => { setPlaceTouched(true); set({ city }); }} options={cityOptions} placeholder={t('City')} allowFree/>
          </div>
          <div className="form-label">
            <label htmlFor="concert-state">{brazilian ? t('State') : t('State / region')}</label>
            {brazilian
              ? <Combobox id="concert-state" value={v.state} onChange={state => { setPlaceTouched(true); set({ state }); }} options={BRAZILIAN_STATES} placeholder={t('State')} allowFree/>
              : <input id="concert-state" value={v.state} onChange={e => { setPlaceTouched(true); set({ state: e.target.value }); }} placeholder={t('Region / province')}/>}
          </div>
        </div>
        <div className="form-label">
          <label htmlFor="concert-country">{t('Country')}</label>
          <Combobox id="concert-country" value={v.country} onChange={country => { setPlaceTouched(true); set({ country }); }} options={COUNTRIES.map(c => c.name)} placeholder={t('Country')} allowFree/>
        </div>
        <div className="form-label">
          <label htmlFor="show-travel">{t('Trip notes')}</label>
          <textarea id="show-travel" rows={2} value={v.travel_notes} onChange={e => set({ travel_notes: e.target.value })} placeholder={t('Transport, hotel, who’s going…')}/>
        </div>
      </fieldset>

      {showTicket && <fieldset className="form-section">
        <legend>{t('Ticket')}</legend>
        <div className="two-fields price-fields">
          <div className="form-label">
            <label htmlFor="show-price">{t('Price')}</label>
            <input id="show-price" type="number" inputMode="decimal" min="0" step="0.01" value={v.ticket_price} onChange={e => set({ ticket_price: e.target.value })} placeholder="0.00"/>
          </div>
          <div className="form-label">
            <label htmlFor="show-currency">{t('Currency')}</label>
            <select id="show-currency" value={v.currency} onChange={e => set({ currency: e.target.value })}>
              <option value="">—</option>
              {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        </div>
        <div className="form-label">
          <label htmlFor="show-ticket-url">{t('Purchase link')}</label>
          <input id="show-ticket-url" type="url" inputMode="url" value={v.ticket_url} onChange={e => set({ ticket_url: e.target.value })} placeholder={t('https://…')}/>
        </div>
      </fieldset>}

      {isPast && <fieldset className="form-section">
        <legend>{t('How it went')}</legend>
        <div className="form-label">
          <label htmlFor="show-rating">{t('Rating (1–10)')}</label>
          <input id="show-rating" type="number" inputMode="decimal" min="1" max="10" step="0.1" value={v.rating} onChange={e => set({ rating: e.target.value })} placeholder={t('e.g. 8.5')}/>
        </div>
        <div className="form-label">
          <label htmlFor="show-review">{t('Review')}</label>
          <textarea id="show-review" rows={3} value={v.review} onChange={e => set({ review: e.target.value })} placeholder={t('How was the show?')}/>
        </div>
        <div className="form-label">
          <span>{t('Setlist')}</span>
          {isEdit && onSetlist
            ? <div className="setlist-row">
                <span className="muted-note small">{setlistSongs ? tn(setlistSongs, '{n} song', '{n} songs') : t('No setlist saved yet.')}</span>
                <button type="button" className="ghost-button" onClick={onSetlist}><ListOrdered size={14}/> {setlistSongs ? t('Edit setlist') : t('Find or add setlist')}</button>
              </div>
            : <p className="muted-note small">{t('Save the show first, then add its setlist.')}</p>}
        </div>
      </fieldset>}

      <div className="form-actions">
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary-button full" type="submit" disabled={busy}>
          {busy ? t('Saving…') : isEdit ? <><Save size={16}/> {t('Save changes')}</> : <><Plus size={16}/> {t('Add to the log')}</>}
        </button>
      </div>
    </form>
    {confirmDiscard && <ConfirmDialog title={t('Discard this show?')} message={t('You have unsaved details. If you leave now, they’re lost.')}
      confirmLabel={t('Discard')} danger onConfirm={onClose} onCancel={() => setConfirmDiscard(false)}/>}
  </Modal>;
}
