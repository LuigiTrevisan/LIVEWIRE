import { describe, expect, it } from 'vitest';
import { makeFmClient, retryAfterMs } from '../src/setlist';

const res = (status: number, headers: Record<string, string> = {}) => new Response('{}', { status, headers });

function harness(statuses: Array<[number, Record<string, string>?]>) {
  let clock = 0;
  const waits: number[] = [];
  const calls: number[] = [];
  let i = 0;
  const client = makeFmClient(async () => { calls.push(clock); const [s, h] = statuses[Math.min(i++, statuses.length - 1)]; return res(s, h); }, {
    now: () => clock,
    sleep: async ms => { const start = clock; waits.push(ms); await Promise.resolve(); clock = Math.max(clock, start + ms); },
  });
  return { client, waits, calls, clock: () => clock };
}

describe('retryAfterMs', () => {
  it('reads seconds and dates, ignores junk', () => {
    expect(retryAfterMs('2')).toBe(2000);
    expect(retryAfterMs('0')).toBe(0);
    expect(retryAfterMs(new Date(5000).toUTCString(), 1000)).toBe(4000);
    expect(retryAfterMs('soon')).toBeNull();
    expect(retryAfterMs(null)).toBeNull();
  });
});

describe('makeFmClient', () => {
  it('spaces calls that arrive together', async () => {
    const h = harness([[200]]);
    await Promise.all([h.client('a'), h.client('b'), h.client('c')]);
    expect(h.waits).toEqual([550, 1100]);
    expect(h.calls.length).toBe(3);
  });

  it('retries a 429 after the wait the server asked for', async () => {
    const h = harness([[429, { 'retry-after': '2' }], [200]]);
    const r = await h.client('a');
    expect(r.status).toBe(200);
    expect(h.calls).toEqual([0, 2000]);
  });

  it('waits at least a second and at most the cap', async () => {
    const h = harness([[429], [429, { 'retry-after': '60' }], [200]]);
    expect((await h.client('a')).status).toBe(200);
    expect(h.calls).toEqual([0, 1000, 5000]);
  });

  it('gives up after the retries and hands back the 429', async () => {
    const h = harness([[429, { 'retry-after': '1' }]]);
    expect((await h.client('a')).status).toBe(429);
    expect(h.calls.length).toBe(3);
  });

  it('does not retry other errors', async () => {
    const h = harness([[502]]);
    expect((await h.client('a')).status).toBe(502);
    expect(h.calls.length).toBe(1);
  });
});
