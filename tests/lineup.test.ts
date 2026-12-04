import { describe, expect, it } from 'vitest';
import {
  featuringEvents, normName, planStatusSync, renameInLineup, resolveLineup, statusForTicket,
} from '../src/status';
import type { Snapshot, SyncArtist, SyncEvent } from '../src/status';

const artist = (id: string, status: SyncArtist['status'] = 'want', source: SyncArtist['status_source'] = 'derived'): SyncArtist =>
  ({ id, name: id.replace(/-/g, ' '), status, status_source: source });
const show = (id: string, artist_id: string, ticket_status: SyncEvent['ticket_status'], lineup: string[] | null = null): SyncEvent =>
  ({ id, artist_id, ticket_status, lineup });

/** Apply a change the way the Worker does: snapshot, mutate, plan, apply. */
function change(state: Snapshot, mutate: (s: Snapshot) => Snapshot): Snapshot {
  const before: Snapshot = { artists: state.artists.map(a => ({ ...a })), events: state.events.map(e => ({ ...e })) };
  const after = mutate({ artists: state.artists.map(a => ({ ...a })), events: state.events.map(e => ({ ...e })) });
  const updates = planStatusSync(before, after);
  return { ...after, artists: after.artists.map(a => { const u = updates.find(x => x.id === a.id); return u ? { ...a, status: u.status, status_source: u.status_source } : a; }) };
}
const statusOf = (s: Snapshot, id: string) => s.artists.find(a => a.id === id)!.status;

describe('lineup bands follow the show', () => {
  const fnm = artist('faith-no-more', 'want');

  it('an existing "on the list" band on the bill becomes ticketed, and goes back when the show is deleted', () => {
    let s: Snapshot = { artists: [fnm, artist('mastodon', 'want')], events: [] };
    s = change(s, x => ({ ...x, events: [show('e1', 'faith-no-more', 'purchased', ['mastodon'])] }));
    expect(statusOf(s, 'mastodon')).toBe('ticketed');
    expect(statusOf(s, 'faith-no-more')).toBe('ticketed');
    s = change(s, x => ({ ...x, events: [] }));
    expect(statusOf(s, 'mastodon')).toBe('want');
    expect(statusOf(s, 'faith-no-more')).toBe('want');
  });

  it('a band created by the show starts ticketed, and reverts to "on the list" if the show is deleted', () => {
    let s: Snapshot = { artists: [fnm], events: [] };
    s = change(s, x => ({
      artists: [...x.artists, artist('gojira', 'want')],
      events: [show('e1', 'faith-no-more', 'purchased', ['gojira'])],
    }));
    expect(statusOf(s, 'gojira')).toBe('ticketed');
    s = change(s, x => ({ ...x, events: [] }));
    expect(s.artists.map(a => a.id)).toContain('gojira');
    expect(statusOf(s, 'gojira')).toBe('want');
  });

  it('marking the show attended makes everyone on the bill "seen live"', () => {
    let s: Snapshot = { artists: [fnm, artist('mastodon')], events: [show('e1', 'faith-no-more', 'purchased', ['mastodon'])] };
    s = change(s, x => ({ ...x, events: x.events.map(e => ({ ...e, ticket_status: 'attended' as const })) }));
    expect(statusOf(s, 'mastodon')).toBe('attended');
  });

  it('editing the ticket back to "no ticket" releases the lineup bands', () => {
    let s: Snapshot = { artists: [fnm, artist('mastodon')], events: [] };
    s = change(s, x => ({ ...x, events: [show('e1', 'faith-no-more', 'purchased', ['mastodon'])] }));
    s = change(s, x => ({ ...x, events: x.events.map(e => ({ ...e, ticket_status: 'none' as const })) }));
    expect(statusOf(s, 'mastodon')).toBe('want');
  });

  it('removing a band from the lineup releases only that band', () => {
    let s: Snapshot = { artists: [fnm, artist('mastodon'), artist('gojira')], events: [] };
    s = change(s, x => ({ ...x, events: [show('e1', 'faith-no-more', 'purchased', ['mastodon', 'gojira'])] }));
    s = change(s, x => ({ ...x, events: x.events.map(e => ({ ...e, lineup: ['gojira'] })) }));
    expect(statusOf(s, 'mastodon')).toBe('want');
    expect(statusOf(s, 'gojira')).toBe('ticketed');
  });

  it('a band still on another show keeps its status when one show is deleted', () => {
    let s: Snapshot = { artists: [fnm, artist('mastodon')], events: [] };
    s = change(s, x => ({ ...x, events: [show('e1', 'faith-no-more', 'purchased', ['mastodon']), show('e2', 'mastodon', 'purchased')] }));
    s = change(s, x => ({ ...x, events: x.events.filter(e => e.id !== 'e1') }));
    expect(statusOf(s, 'mastodon')).toBe('ticketed');
  });
});

describe('original status is never lost', () => {
  it('"seen live" with no show records is not downgraded when it joins a bill and the show is deleted', () => {
    let s: Snapshot = { artists: [artist('faith-no-more'), artist('puscifer', 'attended', 'derived')], events: [] };
    s = change(s, x => ({ ...x, events: [show('e1', 'faith-no-more', 'purchased', ['puscifer'])] }));
    expect(statusOf(s, 'puscifer')).toBe('attended');
    s = change(s, x => ({ ...x, events: [] }));
    expect(statusOf(s, 'puscifer')).toBe('attended');
  });

  it('a hand-set "ticket secured" with no show behind it survives the same round trip', () => {
    let s: Snapshot = { artists: [artist('faith-no-more'), artist('maneva', 'ticketed', 'derived')], events: [] };
    s = change(s, x => ({ ...x, events: [show('e1', 'faith-no-more', 'purchased', ['maneva'])] }));
    s = change(s, x => ({ ...x, events: [] }));
    expect(statusOf(s, 'maneva')).toBe('ticketed');
  });

  it('a manual "on the list" band is promoted by a show and released after it', () => {
    let s: Snapshot = { artists: [artist('faith-no-more'), artist('mastodon', 'want', 'manual')], events: [] };
    s = change(s, x => ({ ...x, events: [show('e1', 'faith-no-more', 'purchased', ['mastodon'])] }));
    expect(statusOf(s, 'mastodon')).toBe('ticketed');
    s = change(s, x => ({ ...x, events: [] }));
    expect(statusOf(s, 'mastodon')).toBe('want');
  });

  it('does not touch bands whose shows did not change', () => {
    const before: Snapshot = { artists: [artist('a', 'attended', 'derived')], events: [] };
    expect(planStatusSync(before, before)).toEqual([]);
  });
});

describe('resolveLineup', () => {
  const known = [{ id: 'faith-no-more', name: 'Faith No More' }, { id: 'mastodon', name: 'Mastodon' }, { id: 'ana', name: 'Ana Frango Elétrico' }];
  it('uses the spelling you already track, drops duplicates and the main band, and lists new bands', () => {
    const r = resolveLineup([' mastodon ', 'MASTODON', 'faith no more', 'ana frango eletrico', 'Gojira', 'gojira'], known, 'faith-no-more');
    expect(r.lineup).toEqual(['Mastodon', 'Ana Frango Elétrico', 'Gojira']);
    expect(r.create).toEqual(['Gojira']);
  });
  it('tolerates junk', () => {
    expect(resolveLineup(null, known, 'x')).toEqual({ lineup: [], create: [] });
    expect(resolveLineup(['', '  '], known, 'x')).toEqual({ lineup: [], create: [] });
  });
});

describe('helpers', () => {
  it('featuringEvents matches main band and lineup, ignoring accents', () => {
    const evs = [show('1', 'a', 'none'), show('2', 'b', 'none', ['Ana Frango Elétrico'])];
    expect(featuringEvents({ id: 'a', name: 'A' }, evs).map(e => e.id)).toEqual(['1']);
    expect(featuringEvents({ id: 'ana', name: 'ana frango eletrico' }, evs).map(e => e.id)).toEqual(['2']);
  });
  it('renameInLineup follows a renamed band', () => {
    expect(renameInLineup(['Mastodon', 'Gojira'], 'mastodon', 'Mastodon (US)')).toEqual(['Mastodon (US)', 'Gojira']);
    expect(renameInLineup(['Gojira'], 'Mastodon', 'X')).toBeNull();
  });
  it('maps ticket status to band status', () => {
    expect(statusForTicket('none')).toBe('want');
    expect(statusForTicket('purchased')).toBe('ticketed');
    expect(statusForTicket('attended')).toBe('attended');
    expect(normName('  Élan  Vital ')).toBe('elan vital');
  });
});
