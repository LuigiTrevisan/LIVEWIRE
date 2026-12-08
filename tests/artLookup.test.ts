import { describe, expect, it } from 'vitest';
import { artFetcher } from '../src/artLookup';

const res = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });
const MB = 'https://musicbrainz.org/ws/2/release?release-group=x';
const CAA = 'https://coverartarchive.org/release/00000000-0000-4000-8000-000000000001';
const never = (async () => { throw new Error('no'); }) as unknown as typeof fetch;

describe('artFetcher', () => {
  it('waits and tries again when MusicBrainz says it is busy', async () => {
    const answers = [503, 429, 200]; const waits: number[] = [];
    const get = artFetcher({ mb: (async () => { const s = answers.shift()!; return res(s, { releases: [1] }); }) as unknown as typeof fetch, caa: never, sleep: async ms => { waits.push(ms); } });
    expect(await get(MB)).toEqual({ releases: [1] });
    expect(waits).toHaveLength(2);
  });
  it('gives up (null) when MusicBrainz stays busy, so nothing is remembered', async () => {
    const get = artFetcher({ mb: (async () => res(503)) as unknown as typeof fetch, caa: never, sleep: async () => undefined });
    expect(await get(MB)).toBeNull();
  });
  it('treats an unknown release group as having no releases', async () => {
    expect(await artFetcher({ mb: (async () => res(404)) as unknown as typeof fetch, caa: never })(MB)).toEqual({ releases: [] });
  });
  it('treats a release without artwork as having no images', async () => {
    expect(await artFetcher({ mb: never, caa: (async () => res(404)) as unknown as typeof fetch })(CAA)).toEqual({ images: [] });
  });
  it('asks the server when the browser may not read the Cover Art Archive', async () => {
    const asked: string[] = [];
    const get = artFetcher({ mb: never, caa: never, viaServer: async id => { asked.push(id); return { images: [2] }; } });
    expect(await get(CAA)).toEqual({ images: [2] });
    expect(asked).toEqual(['00000000-0000-4000-8000-000000000001']);
  });
  it('is null when nobody can read it', async () => {
    expect(await artFetcher({ mb: never, caa: never })(CAA)).toBeNull();
  });
});
