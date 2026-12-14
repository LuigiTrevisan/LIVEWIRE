import { describe, expect, it } from 'vitest';
import { cleanCoach } from '../src/coach';

describe('the coach note on an album', () => {
  it('keeps what the coach wrote and needs a date', () => {
    expect(cleanCoach(JSON.stringify({ date: '2026-12-14', lane: 'occult rock', kind: 'safe', pitch: 'Flute and riffs.', returned: 3.4, extra: 1 })))
      .toEqual({ date: '2026-12-14', lane: 'occult rock', kind: 'safe', pitch: 'Flute and riffs.', returned: 3 });
    expect(cleanCoach({ lane: 'x' })).toBeNull();
    expect(cleanCoach('not json')).toBeNull();
    expect(cleanCoach({ date: '2026-12-14', returned: -1 })).toEqual({ date: '2026-12-14' });
  });
});
