import { describe, expect, it } from 'vitest';
import { applyPlan, nightIdsOf, planNightMigration, planNightSave, showTypeOf } from '../src/nights';
import type { NightPlan } from '../src/nights';
import { planStatusSync } from '../src/status';
import type { Snapshot } from '../src/status';
import { groupNights } from '../src/shows';
import type { Artist, ConcertEvent } from '../src/types';

let n = 0;
const newId = () => `id${++n}`;
const art = (id: string, name: string, status: Artist['status'] = 'want', src: 'manual' | 'derived' = 'derived'): Artist =>
  ({ id, name, genre: 'Metal', status, priority: 3, notes: null, status_source: src });
const base = () => ({ artists: [art('pent', 'Pentagram'), art('fuz', 'Fuzzly')] as Artist[], events: [] as ConcertEvent[], memories: [] as { event_id: string }[], attachments: [] as { event_id: string }[] });
const snap = (d: ReturnType<typeof base>): Snapshot => ({ artists: d.artists.map(a => ({ ...a })), events: d.events.map(e => ({ ...e })) });
const save = (d: ReturnType<typeof base>, o: Partial<Parameters<typeof planNightSave>[0]> & { fields: Partial<ConcertEvent> }) => {
  const before = snap(d);
  const { plan, eventId } = planNightSave({ artists: d.artists, events: d.events, keep: new Set(d.memories.map(m => m.event_id)), targetId: null, bill: [], type: 'support', newId, ...o });
  applyPlan(d, plan);
  for (const u of planStatusSync(before, snap(d))) d.artists = d.artists.map(a => (a.id === u.id ? { ...a, status: u.status, status_source: u.status_source } : a));
  return { plan, eventId };
};
const nameOf = (d: ReturnType<typeof base>) => (e: ConcertEvent) => d.artists.find(a => a.id === e.artist_id)?.name ?? '';
const statusOf = (d: ReturnType<typeof base>, name: string) => d.artists.find(a => a.name === name)?.status;

describe('creating a night', () => {
  it('gives the opener a record of its own with the night\'s status', () => {
    const d = base();
    save(d, { fields: { artist_id: 'pent', event_date: '2026-08-13', venue: 'Fabrique', ticket_status: 'attended' }, bill: ['Fuzzly'] });
    expect(d.events).toHaveLength(2);
    const [p, f] = [d.events.find(e => e.artist_id === 'pent')!, d.events.find(e => e.artist_id === 'fuz')!];
    expect(p.night_id).toBe(f.night_id);
    expect([p.role, f.role]).toEqual(['headliner', 'opener']);
    expect(f.venue).toBe('Fabrique');
    expect(f.ticket_status).toBe('attended');
    expect(statusOf(d, 'Fuzzly')).toBe('attended'); // the Fuzzly bug: an opener you saw counts as seen
  });

  it('creates unknown bands with their genre and promotes them', () => {
    const d = base();
    save(d, { fields: { artist_id: 'pent', ticket_status: 'purchased' }, bill: ['Zed Band'], genres: { 'zed band': 'Doom' } });
    const zed = d.artists.find(a => a.name === 'Zed Band')!;
    expect([zed.genre, zed.status]).toEqual(['Doom', 'ticketed']);
  });

  it('assigns roles by show type', () => {
    for (const [type, roles] of [['cobill', ['cohead', 'cohead']], ['festival', ['act', 'act']], ['support', ['headliner', 'opener']]] as const) {
      const d = base();
      save(d, { type, fields: { artist_id: 'pent' }, bill: ['Fuzzly'] });
      expect(d.events.map(e => e.role)).toEqual(roles);
      expect(showTypeOf(d.events)).toBe(type);
    }
  });

  it('never puts a band on its own bill or twice', () => {
    const d = base();
    save(d, { fields: { artist_id: 'pent' }, bill: ['pentagram', 'Fuzzly', ' fuzzly '] });
    expect(d.events).toHaveLength(2);
  });

  it('joins an existing night using that night\'s details and type', () => {
    const d = base();
    save(d, { type: 'cobill', fields: { artist_id: 'pent', event_name: 'Tour', event_date: '2026-01-01' } });
    const night = d.events[0].night_id!;
    d.artists.push(art('x', 'Xband'));
    save(d, { joinNightId: night, fields: { artist_id: 'x', event_name: 'ignored', ticket_status: 'purchased' } });
    const x = d.events.find(e => e.artist_id === 'x')!;
    expect([x.night_id, x.role, x.event_name, x.event_date]).toEqual([night, 'cohead', 'Tour', '2026-01-01']);
  });
});

describe('editing a night', () => {
  const night = () => {
    const d = base();
    const { eventId } = save(d, { fields: { artist_id: 'pent', event_name: 'A', venue: 'V', ticket_status: 'purchased' }, bill: ['Fuzzly'] });
    return { d, eventId };
  };

  it('carries shared fields to everyone but keeps ticket status per band', () => {
    const { d, eventId } = night();
    save(d, { targetId: eventId, fields: { venue: 'New venue', ticket_status: 'attended' }, bill: ['Fuzzly'], type: 'support' });
    expect(d.events.map(e => e.venue)).toEqual(['New venue', 'New venue']);
    expect(d.events.find(e => e.artist_id === 'fuz')!.ticket_status).toBe('purchased');
  });

  it('adds and removes bands on the bill', () => {
    const { d, eventId } = night();
    save(d, { targetId: eventId, fields: {}, bill: ['Newcomer'], type: 'support' });
    expect(d.events.map(e => e.artist_id)).not.toContain('fuz');
    expect(d.events).toHaveLength(2);
    expect(statusOf(d, 'Fuzzly')).toBe('want'); // released when taken off the night
    expect(statusOf(d, 'Newcomer')).toBe('ticketed');
  });

  it('keeps a removed band that has a rating, as its own night', () => {
    const { d, eventId } = night();
    const f = d.events.find(e => e.artist_id === 'fuz')!;
    f.rating = 9;
    save(d, { targetId: eventId, fields: {}, bill: [], type: 'support' });
    const kept = d.events.find(e => e.artist_id === 'fuz')!;
    expect(kept.night_id).not.toBe(d.events.find(e => e.artist_id === 'pent')!.night_id);
    expect(kept.rating).toBe(9);
  });

  it('keeps a removed band that has memories', () => {
    const { d, eventId } = night();
    d.memories.push({ event_id: d.events.find(e => e.artist_id === 'fuz')!.id });
    save(d, { targetId: eventId, fields: {}, bill: [], type: 'support' });
    expect(d.events).toHaveLength(2);
  });

  it('changes the show type for everyone', () => {
    const { d, eventId } = night();
    save(d, { targetId: eventId, fields: {}, bill: ['Fuzzly'], type: 'cobill' });
    expect(d.events.map(e => e.role)).toEqual(['cohead', 'cohead']);
  });

  it('editing an opener keeps its role and the headliner', () => {
    const { d } = night();
    const f = d.events.find(e => e.artist_id === 'fuz')!;
    save(d, { targetId: f.id, fields: { artist_id: 'fuz', rating: 8 }, bill: ['Pentagram'], type: 'support' });
    expect(d.events.map(e => [e.artist_id, e.role])).toEqual([['pent', 'headliner'], ['fuz', 'opener']]);
  });
});

describe('deleting', () => {
  it('releases bands when the whole night goes', () => {
    const d = base();
    const { eventId } = save(d, { fields: { artist_id: 'pent', ticket_status: 'purchased' }, bill: ['Fuzzly'] });
    expect(statusOf(d, 'Fuzzly')).toBe('ticketed');
    const before = snap(d);
    const ids = new Set(nightIdsOf(d.events, eventId));
    expect(ids.size).toBe(2);
    d.events = d.events.filter(e => !ids.has(e.id));
    for (const u of planStatusSync(before, snap(d))) d.artists = d.artists.map(a => (a.id === u.id ? { ...a, status: u.status } : a));
    expect([statusOf(d, 'Pentagram'), statusOf(d, 'Fuzzly')]).toEqual(['want', 'want']);
  });
});

describe('migrating old data', () => {
  const old = (id: string, artist_id: string, o: Partial<ConcertEvent> = {}): ConcertEvent => ({ id, artist_id, ticket_status: 'purchased', ...o });
  const run = (artists: Artist[], events: ConcertEvent[]) => {
    const d = { artists, events, memories: [], attachments: [] };
    const plan: NightPlan = planNightMigration(d.events, d.artists, newId);
    applyPlan(d, plan);
    return { d, plan };
  };

  it('turns a text bill into a record per band', () => {
    const { d } = run([art('fnm', 'Faith No More'), art('mud', 'Mr. Bungle')],
      [old('e1', 'fnm', { event_name: 'FNM Tour', event_date: '2026-12-05', venue: 'Fresno', lineup: ['Mr. Bungle', 'Brand New'] })]);
    expect(d.events).toHaveLength(3);
    expect(d.events.every(e => e.night_id === d.events[0].night_id && e.lineup === null)).toBe(true);
    expect(d.events.map(e => e.role)).toEqual(['headliner', 'opener', 'opener']);
    expect(d.artists.find(a => a.name === 'Brand New')?.status).toBe('ticketed');
    expect(groupNights(d.events)).toHaveLength(1);
  });

  it('groups old same-night records as a co-bill and does not duplicate bands', () => {
    const tour = { event_name: 'Tour', event_date: '2026-12-05' };
    const { d } = run([art('a', 'Alice'), art('f', 'Faith'), art('m', 'Mastodon')],
      [old('1', 'f', { ...tour, lineup: ['Mastodon'] }), old('2', 'a', tour), old('3', 'm', tour)]);
    expect(d.events).toHaveLength(3);
    expect(showTypeOf(d.events)).toBe('cobill');
  });

  it('is idempotent', () => {
    const { d } = run([art('a', 'A')], [old('1', 'a', { event_date: '2026-01-01' })]);
    expect(planNightMigration(d.events, d.artists, newId)).toEqual({ newArtists: [], insert: [], update: [], remove: [] });
  });
});

describe('zip backups', () => {
  it('round-trips data and files', async () => {
    const { buildArchiveZip, readArchiveZip } = await import('../src/archiveFiles');
    const att = { id: 'a1', event_id: 'e1', key: 'k', filename: 'poster (1).jpg', content_type: 'image/jpeg', size: 4, kind: 'poster' as const };
    const archive = { format: 'livewire-archive' as const, version: 1 as const, exported_at: 'x', artists: [], events: [], memories: [] };
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const { blob, missing } = await buildArchiveZip(archive, [att], async (_a, v) => new Blob([v === 'full' ? bytes : new Uint8Array([9])]));
    expect(missing).toBe(0);
    const zip = await readArchiveZip(new File([blob], 'b.zip'));
    expect(zip.archive.attachments?.[0].id).toBe('a1');
    expect(Array.from(zip.full(att)!)).toEqual([1, 2, 3, 4]);
    expect(Array.from(zip.thumb(att)!)).toEqual([9]);
  });

  it('reports files it could not read and rejects non-backups', async () => {
    const { buildArchiveZip, readArchiveZip } = await import('../src/archiveFiles');
    const att = { id: 'a2', event_id: 'e1', key: 'k', filename: 'x.pdf', content_type: 'application/pdf', size: 1 };
    const archive = { format: 'livewire-archive' as const, version: 1 as const, exported_at: 'x', artists: [], events: [], memories: [] };
    expect((await buildArchiveZip(archive, [att], async () => null)).missing).toBe(1);
    await expect(readArchiveZip(new File([new Uint8Array([1, 2, 3])], 'junk.zip'))).rejects.toThrow();
  });
});
