import { describe, expect, it } from 'vitest';
import { isBareRow, makeRow, planNightSave } from '../src/nights';
import type { Artist, ConcertEvent } from '../src/types';

const artists: Artist[] = [
  { id: 'fresno', name: 'Fresno', genre: 'Rock', status: 'want', priority: 3, notes: null },
  { id: 'maneva', name: 'Maneva', genre: 'Reggae', status: 'want', priority: 3, notes: null },
] as Artist[];
let n = 0;
const newId = () => `id${++n}`;

describe('a tour belongs to the band, not the night', () => {
  it('is kept on the band it was entered for when a night is created', () => {
    const { plan } = planNightSave({ artists, events: [], keep: new Set(), targetId: null, type: 'cobill', newId,
      fields: { artist_id: 'fresno', event_name: 'Rock Fest', tour: 'CARTA DE ADEUS Tour', event_date: '2026-12-05' }, bill: ['Maneva'] });
    const fresno = plan.insert.find(e => e.artist_id === 'fresno')!;
    const maneva = plan.insert.find(e => e.artist_id !== 'fresno')!;
    expect(fresno.tour).toBe('CARTA DE ADEUS Tour');
    expect(maneva.tour ?? null).toBeNull();
    expect(maneva.event_name).toBe('Rock Fest');
  });
  it('is not copied to the others when one band is edited', () => {
    const fresno = makeRow('a', { artist_id: 'fresno', night_id: 'night', role: 'cohead', event_name: 'Old', event_date: '2026-12-05' });
    const maneva = makeRow('b', { artist_id: 'maneva', night_id: 'night', role: 'cohead', event_name: 'Old', event_date: '2026-12-05', tour: 'Maneva Tour' });
    const { plan } = planNightSave({ artists, events: [fresno, maneva] as ConcertEvent[], keep: new Set(), targetId: 'a', type: 'cobill', newId,
      fields: { event_name: 'New name', tour: 'CARTA DE ADEUS Tour' }, bill: ['Maneva'] });
    const mine = plan.update.find(u => u.id === 'a')!.patch;
    expect(mine.tour).toBe('CARTA DE ADEUS Tour');
    const theirs = plan.update.find(u => u.id === 'b')?.patch ?? {};
    expect(theirs.event_name).toBe('New name');
    expect('tour' in theirs).toBe(false);
  });
  it('counts as something worth keeping when a band is taken off a bill', () => {
    expect(isBareRow(makeRow('x', { artist_id: 'maneva', night_id: 'n', role: 'opener' }))).toBe(true);
    expect(isBareRow(makeRow('x', { artist_id: 'maneva', night_id: 'n', role: 'opener', tour: 'T' }))).toBe(false);
  });
});
