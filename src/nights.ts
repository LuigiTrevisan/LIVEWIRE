import type { Artist, ArtistStatus, ConcertEvent, Role } from './types';
import { clampRating, normName, resolveLineup, statusForTicket } from './status';
import { groupLegacyNights } from './shows';
import { t } from './i18n';

/**
 * A "night" is a set of show records that share a night_id. Every band keeps its own
 * record (ticket status, rating, notes); the night carries what they share.
 * Everything here is pure: the localStorage API and the Worker both run these plans.
 */

export type ShowType = 'support' | 'cobill' | 'festival';

export const SHOW_TYPES: { value: ShowType; label: string; hint: string }[] = [
  { value: 'support', get label() { return t('Headliner + support'); }, get hint() { return t('One headliner, with openers.'); } },
  { value: 'cobill', get label() { return t('Co-bill'); }, get hint() { return t('Several equal headliners on one ticket.'); } },
  { value: 'festival', get label() { return t('Festival'); }, get hint() { return t('Many acts. Log the ones you saw, like separate shows.'); } },
];

export const ROLE_LABEL: Record<Role, string> = {
  get headliner() { return t('Headliner'); }, get cohead() { return t('Co-headliner'); }, get opener() { return t('Opener'); }, get act() { return t('Festival act'); },
};
export const ROLE_ORDER: Record<Role, number> = { headliner: 0, cohead: 1, opener: 2, act: 3 };

export const isRole = (v: unknown): v is Role => v === 'headliner' || v === 'cohead' || v === 'opener' || v === 'act';

/** Fields every record of a night shares. */
export const SHARED_FIELDS = ['event_name', 'event_date', 'venue', 'city', 'state', 'country'] as const;

export function roleFor(type: ShowType, isMain: boolean): Role {
  if (type === 'cobill') return 'cohead';
  if (type === 'festival') return 'act';
  return isMain ? 'headliner' : 'opener';
}

export function showTypeOf(rows: Pick<ConcertEvent, 'role'>[]): ShowType {
  if (rows.length && rows.every(r => r.role === 'act')) return 'festival';
  if (rows.length && rows.every(r => r.role === 'cohead')) return 'cobill';
  return 'support';
}

export interface NightPlan {
  newArtists: { id: string; name: string; genre: string; status?: ArtistStatus }[];
  insert: ConcertEvent[];
  update: { id: string; patch: Partial<ConcertEvent> }[];
  remove: string[];
}
export const emptyPlan = (): NightPlan => ({ newArtists: [], insert: [], update: [], remove: [] });
export const isEmptyPlan = (p: NightPlan) => !p.newArtists.length && !p.insert.length && !p.update.length && !p.remove.length;

const rowDefaults = (): ConcertEvent => ({
  id: '', artist_id: '', night_id: null, role: null, lineup: null,
  event_name: null, tour: null, event_date: null, venue: null, city: null, state: null, country: 'Brazil',
  ticket_status: 'none', ticket_price: null, currency: null, ticket_url: null,
  travel_notes: null, rating: null, review: null, setlist_url: null, setlist: null,
});

/** A complete record from partial fields. */
export function makeRow(id: string, fields: Partial<ConcertEvent>): ConcertEvent {
  const row = { ...rowDefaults(), ...fields, id } as ConcertEvent;
  row.rating = clampRating(row.rating);
  row.country = row.country ?? 'Brazil';
  row.lineup = null;
  return row;
}

const sharedOf = (fields: Partial<ConcertEvent>): Partial<ConcertEvent> => {
  const out: Record<string, unknown> = {};
  for (const k of SHARED_FIELDS) if (k in fields) out[k] = fields[k] ?? null;
  return out as Partial<ConcertEvent>;
};

/** A record that only exists because it was on a bill: safe to delete when taken off. */
export function isBareRow(e: ConcertEvent): boolean {
  return e.ticket_status !== 'attended' && e.rating == null && !e.review && !e.travel_notes
    && !e.setlist_url && !e.setlist?.length && !e.tour && e.ticket_price == null && !e.ticket_url;
}

export const nightRows = (events: ConcertEvent[], nightId: string | null | undefined) =>
  nightId ? events.filter(e => e.night_id === nightId) : [];

export interface NightSaveInput {
  artists: Artist[];
  events: ConcertEvent[];
  /** Records with memories or attachments: never deleted just because they left a bill. */
  keep: Set<string>;
  /** The record being edited, or null to create one. */
  targetId: string | null;
  /** When creating: add this record to an existing night instead of starting one. */
  joinNightId?: string | null;
  /** Form fields for the target record. Must include artist_id when creating. */
  fields: Partial<ConcertEvent>;
  /** Names of the other bands on the night. Ignored when joining. */
  bill: string[];
  genres?: Record<string, string>;
  type: ShowType;
  newId: () => string;
}

/** Save one show and keep its night in step: shared fields, bill, roles. */
export function planNightSave(i: NightSaveInput): { plan: NightPlan; eventId: string } {
  const plan = emptyPlan();
  const known: Pick<Artist, 'id' | 'name'>[] = [...i.artists];
  const genres = i.genres ?? {};
  const nameOfId = (id: string) => known.find(a => a.id === id)?.name ?? '';
  const artistFor = (name: string) => {
    const hit = known.find(a => normName(a.name) === normName(name));
    if (hit) return hit.id;
    const id = i.newId();
    const created = { id, name, genre: (genres[normName(name)] ?? '').trim() || 'Unclassified' };
    plan.newArtists.push(created);
    known.push(created);
    return id;
  };

  const existing = i.targetId ? i.events.find(e => e.id === i.targetId) : undefined;
  if (i.targetId && !existing) throw new Error(t('Concert not found.'));
  const nightId = existing ? (existing.night_id ?? i.newId()) : (i.joinNightId ?? i.newId());
  const others = existing ? nightRows(i.events, existing.night_id).filter(e => e.id !== existing.id) : nightRows(i.events, i.joinNightId);
  const mainArtist = i.fields.artist_id ?? existing?.artist_id ?? '';

  // ---- create
  if (!existing) {
    const joining = Boolean(i.joinNightId) && others.length > 0;
    const shared = joining ? sharedOf(others[0]) : sharedOf(i.fields);
    const role = joining ? roleFor(showTypeOf(others), false) : roleFor(i.type, true);
    const main = makeRow(i.newId(), { ...i.fields, ...shared, night_id: nightId, role });
    plan.insert.push(main);
    if (!joining) {
      const seen = new Set([normName(nameOfId(mainArtist))]);
      for (const raw of i.bill) {
        const name = raw.trim().replace(/\s+/g, ' ');
        if (!name || seen.has(normName(name))) continue;
        seen.add(normName(name));
        plan.insert.push(makeRow(i.newId(), {
          ...sharedOf(i.fields), artist_id: artistFor(name), night_id: nightId,
          role: roleFor(i.type, false), ticket_status: i.fields.ticket_status ?? 'none',
        }));
      }
    }
    return { plan, eventId: main.id };
  }

  // ---- edit
  const rows = [existing, ...others];
  const typeBefore = showTypeOf(rows);
  const retype = typeBefore !== i.type;
  const wanted = new Map<string, string>(); // normalized name -> typed name
  for (const raw of i.bill) {
    const name = raw.trim().replace(/\s+/g, ' ');
    if (name && normName(name) !== normName(nameOfId(mainArtist))) wanted.set(normName(name), name);
  }
  const keptOthers: ConcertEvent[] = [];
  for (const o of others) {
    const k = normName(nameOfId(o.artist_id));
    if (wanted.has(k)) { keptOthers.push(o); wanted.delete(k); continue; }
    if (i.keep.has(o.id) || !isBareRow(o)) plan.update.push({ id: o.id, patch: { night_id: i.newId(), role: 'headliner', lineup: null } });
    else plan.remove.push(o.id);
  }

  // roles
  const roleOf = new Map<string, Role>();
  if (retype) {
    const lead = isHead(existing) ? existing : (keptOthers.find(isHead) ?? existing);
    for (const r of [existing, ...keptOthers]) roleOf.set(r.id, i.type === 'support' ? (r.id === lead.id ? 'headliner' : 'opener') : roleFor(i.type, false));
  }
  const patch: Partial<ConcertEvent> = { ...i.fields, night_id: nightId, lineup: null };
  delete (patch as Record<string, unknown>).id;
  if (roleOf.has(existing.id)) patch.role = roleOf.get(existing.id); else if (!existing.role) patch.role = roleFor(i.type, true);
  plan.update.push({ id: existing.id, patch });

  const shared = sharedOf(i.fields);
  for (const o of keptOthers) {
    const p: Partial<ConcertEvent> = {};
    for (const k of SHARED_FIELDS) if (k in shared && (o[k] ?? null) !== ((shared as Record<string, unknown>)[k] ?? null)) (p as Record<string, unknown>)[k] = (shared as Record<string, unknown>)[k] ?? null;
    if (!o.night_id) p.night_id = nightId;
    if (roleOf.has(o.id)) p.role = roleOf.get(o.id);
    if (Object.keys(p).length) plan.update.push({ id: o.id, patch: p });
  }
  for (const name of wanted.values()) {
    plan.insert.push(makeRow(i.newId(), {
      ...sharedOf(i.fields), artist_id: artistFor(name), night_id: nightId,
      role: roleFor(i.type, false), ticket_status: i.fields.ticket_status ?? existing.ticket_status,
    }));
  }
  return { plan, eventId: existing.id };
}

const isHead = (e: ConcertEvent) => e.role === 'headliner' || e.role === 'cohead';

/** Everything on a record's night (just the record when it has no night_id). */
export function nightIdsOf(events: ConcertEvent[], id: string): string[] {
  const e = events.find(x => x.id === id);
  if (!e) return [];
  return e.night_id ? events.filter(x => x.night_id === e.night_id).map(x => x.id) : [e.id];
}

/**
 * Old data stored a bill as text on the headliner's record and used a date/venue guess
 * to tie records together. Give every record a night_id and a role, and turn every
 * named band into a record of its own.
 */
export function planNightMigration(events: ConcertEvent[], artists: Artist[], newId: () => string): NightPlan {
  const plan = emptyPlan();
  const todo = events.filter(e => !e.night_id);
  if (!todo.length) return plan;
  const known: Pick<Artist, 'id' | 'name'>[] = [...artists];
  const nameOf = (e: ConcertEvent) => known.find(a => a.id === e.artist_id)?.name ?? e.artist_name ?? '';
  for (const night of groupLegacyNights(todo, nameOf)) {
    const nightId = newId();
    const multi = night.events.length > 1;
    const bandsInNight = new Set(night.events.map(e => e.artist_id));
    for (const e of night.events) {
      plan.update.push({ id: e.id, patch: { night_id: nightId, role: multi ? 'cohead' : 'headliner', lineup: null } });
    }
    for (const e of night.events) {
      const { lineup } = resolveLineup(e.lineup, known, e.artist_id);
      for (const name of lineup) {
        let artist = known.find(a => normName(a.name) === normName(name));
        if (!artist) {
          artist = { id: newId(), name };
          known.push(artist);
          plan.newArtists.push({ id: artist.id, name, genre: 'Unclassified', status: statusForTicket(e.ticket_status) });
        }
        if (bandsInNight.has(artist.id)) continue;
        bandsInNight.add(artist.id);
        plan.insert.push(makeRow(newId(), {
          ...sharedOf(e), artist_id: artist.id, night_id: nightId, role: 'opener', ticket_status: e.ticket_status,
        }));
      }
    }
  }
  return plan;
}

interface PlanTarget { artists: Artist[]; events: ConcertEvent[]; memories?: { event_id: string }[]; attachments?: { event_id: string }[] }

/** Apply a plan to an in-memory archive (the localStorage API and the tests). */
export function applyPlan<T extends PlanTarget>(d: T, plan: NightPlan): T {
  const nameById = new Map<string, string>(d.artists.map(a => [a.id, a.name]));
  for (const a of plan.newArtists) {
    d.artists = [...d.artists, { id: a.id, name: a.name, genre: a.genre, status: a.status ?? 'want', priority: 3, notes: null, status_source: 'derived' }];
    nameById.set(a.id, a.name);
  }
  const gone = new Set(plan.remove);
  const patches = new Map(plan.update.map(u => [u.id, u.patch]));
  d.events = d.events.filter(e => !gone.has(e.id)).map(e => (patches.has(e.id) ? { ...e, ...patches.get(e.id) } as ConcertEvent : e));
  for (const e of plan.insert) d.events.push({ ...e, artist_name: nameById.get(e.artist_id) });
  d.events = d.events.map(e => ({ ...e, artist_name: nameById.get(e.artist_id) ?? e.artist_name }));
  if (gone.size) {
    if (d.memories) d.memories = d.memories.filter(m => !gone.has(m.event_id)) as T['memories'];
    if (d.attachments) d.attachments = d.attachments.filter(a => !gone.has(a.event_id)) as T['attachments'];
  }
  return d;
}
