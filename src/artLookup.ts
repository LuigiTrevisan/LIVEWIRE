import type { JsonFetch } from './caa';

/**
 * Reads MusicBrainz and the Cover Art Archive from the browser. MusicBrainz turns away the shared addresses a Worker
 * calls from, while a person's own connection is welcome as long as it keeps to about one request a second.
 */
export interface ArtFetchDeps {
  /** A fetch that already keeps to MusicBrainz's pace. */
  mb: typeof fetch;
  caa: typeof fetch;
  /** Asks the server to read a Cover Art Archive page when the browser is not allowed to. */
  viaServer?: (releaseId: string) => Promise<unknown | null>;
  sleep?: (ms: number) => Promise<void>;
}

const nap = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

export function artFetcher(deps: ArtFetchDeps): JsonFetch {
  const sleep = deps.sleep ?? nap;
  return async url => {
    if (url.includes('/ws/2/')) {
      // 503 and 429 mean "too many requests just now": waiting a moment fixes it.
      for (let attempt = 0; attempt < 4; attempt++) {
        let r: Response;
        try { r = await deps.mb(url, { headers: { accept: 'application/json' } }); } catch { return null; }
        if (r.status === 404) return { releases: [] };
        if (r.status === 503 || r.status === 429) { await sleep(1500 + attempt * 1000); continue; }
        if (!r.ok) return null;
        try { return await r.json(); } catch { return null; }
      }
      return null;
    }
    try {
      const r = await deps.caa(url);
      if (r.status === 404) return { images: [] };
      if (!r.ok) return null;
      return await r.json();
    } catch { /* the browser may not be allowed to read it (or is offline): the server can try */ }
    const id = url.split('/').pop() ?? '';
    return deps.viaServer ? deps.viaServer(id).catch(() => null) : null;
  };
}
