import { describe, expect, it } from 'vitest';
import {
  clampPriority, clampRating, reconcileAfterEventChange,
  statusAfterUpsert, statusFromEvents,
} from '../src/status';
import type { ConcertEvent } from '../src/types';

const ev = (ticket_status: ConcertEvent['ticket_status']): Pick<ConcertEvent,'ticket_status'> => ({ ticket_status });

describe('statusFromEvents', () => {
  it('returns want when there are no concerts', () => {
    expect(statusFromEvents([])).toBe('want');
  });
  it('returns attended when any concert was attended', () => {
    expect(statusFromEvents([ev('purchased'), ev('attended')])).toBe('attended');
  });
  it('returns ticketed when only purchased tickets exist', () => {
    expect(statusFromEvents([ev('none'), ev('purchased')])).toBe('ticketed');
  });
  it('returns want when no tickets were bought', () => {
    expect(statusFromEvents([ev('none'), ev('none')])).toBe('want');
  });
});

describe('statusAfterUpsert (create / update a concert)', () => {
  it('promotes want -> ticketed on purchase', () => {
    expect(statusAfterUpsert('want','purchased')).toBe('ticketed');
  });
  it('promotes any status -> attended when attended', () => {
    expect(statusAfterUpsert('want','attended')).toBe('attended');
    expect(statusAfterUpsert('ticketed','attended')).toBe('attended');
  });
  it('never downgrades on upsert', () => {
    expect(statusAfterUpsert('attended','purchased')).toBe('attended');
    expect(statusAfterUpsert('ticketed','none')).toBe('ticketed');
  });
});

describe('reconcileAfterEventChange (delete / edit concerts)', () => {
  it('downgrades attended -> ticketed when the only attended show is deleted', () => {
    expect(reconcileAfterEventChange('attended',[ev('purchased')])).toBe('ticketed');
  });
  it('downgrades to want when all concerts are gone', () => {
    expect(reconcileAfterEventChange('attended',[])).toBe('want');
    expect(reconcileAfterEventChange('ticketed',[])).toBe('want');
  });
  it('keeps attended when other attended shows remain', () => {
    expect(reconcileAfterEventChange('attended',[ev('purchased'),ev('attended')])).toBe('attended');
  });
  it('keeps ticketed when a purchased ticket remains', () => {
    expect(reconcileAfterEventChange('ticketed',[ev('purchased')])).toBe('ticketed');
  });
  it('downgrades ticketed -> want when the purchased ticket is deleted', () => {
    expect(reconcileAfterEventChange('ticketed',[ev('none')])).toBe('want');
  });
});

describe('manual statuses are never silently downgraded', () => {
  it('keeps a manual attended status even when all concerts are deleted', () => {
    expect(reconcileAfterEventChange('attended',[],'manual')).toBe('attended');
  });
  it('keeps a manual ticketed status when the purchased ticket is deleted', () => {
    expect(reconcileAfterEventChange('ticketed',[ev('none')],'manual')).toBe('ticketed');
  });
  it('still promotes a manual status when evidence gets stronger', () => {
    expect(reconcileAfterEventChange('ticketed',[ev('attended')],'manual')).toBe('attended');
    expect(reconcileAfterEventChange('want',[ev('purchased')],'manual')).toBe('ticketed');
  });
  it('derived statuses follow the concerts freely', () => {
    expect(reconcileAfterEventChange('attended',[],'derived')).toBe('want');
    expect(reconcileAfterEventChange('ticketed',[ev('none')],'derived')).toBe('want');
  });
});

describe('validation helpers', () => {
  it('clamps priority to 1..5', () => {
    expect(clampPriority(0)).toBe(1);
    expect(clampPriority(9)).toBe(5);
    expect(clampPriority('4')).toBe(4);
    expect(clampPriority(undefined)).toBe(3);
    expect(clampPriority('abc')).toBe(3);
  });
  it('clamps rating to 1..10 or null', () => {
    expect(clampRating(0)).toBe(1);
    expect(clampRating(11)).toBe(10);
    expect(clampRating('')).toBeNull();
    expect(clampRating(null)).toBeNull();
    expect(clampRating('7')).toBe(7);
  });
});
