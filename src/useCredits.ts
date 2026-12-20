import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';
import { t } from './i18n';
import { artFetcher } from './artLookup';
import { isMbid } from './caa';
import { mbFetch } from './music';
import { normName } from './status';
import type { Album, Artist, ConcertEvent } from './types';
import {
  artistRelsUrl, artistSearchUrl, creditReleases, creditsUrl, hasCredits, lineupOf, readArtist, readCredits, releasesUrl, pickArtist,
  type ArtistSheet, type CreditSheet, type SeenBand,
} from './credits';

interface CreditFact { mbid: string; sheet: CreditSheet | null }
interface NameFact { mbid: string | null }

/** Bands you have been to see, with the dates, and their band page details if they have them. */
export function seenBandNames(events: ConcertEvent[], artists: Artist[]): { name: string; dates: string[]; artist?: Artist }[] {
  const by = new Map<string, { name: string; dates: string[]; artist?: Artist }>();
  for (const e of events) {
    if (e.ticket_status !== 'attended') continue;
    const artist = artists.find(a => a.id === e.artist_id);
    const name = artist?.name ?? e.artist_name;
    if (!name) continue;
    const k = normName(name);
    const row = by.get(k) ?? { name, dates: [], artist };
    if (e.event_date) row.dates.push(e.event_date);
    by.set(k, row);
  }
  return [...by.values()];
}

/**
 * The band and person sheets among the kept "ar:" facts. The same store also keeps name lookups ({ mbid }) and band
 * covers, which may be null when a band has none, so anything without a member list is left out.
 */
export function bandSheets(ar: Record<string, unknown>): Record<string, ArtistSheet> {
  const out: Record<string, ArtistSheet> = {};
  for (const [k, v] of Object.entries(ar)) {
    if (v && typeof v === 'object' && Array.isArray((v as ArtistSheet).members) && Array.isArray((v as ArtistSheet).memberOf)) out[k] = v as ArtistSheet;
  }
  return out;
}

export interface CreditsState {
  loaded: boolean;
  sheets: Record<string, CreditSheet>;
  bands: Record<string, ArtistSheet>;
  seen: SeenBand[];
  /** How much is still to read: CDs without credits, bands without members. */
  todo: { cds: number; bands: number };
  progress: { done: number; total: number; stopped: string | null } | null;
  readAll: () => void;
  stop: () => void;
}

/**
 * Credits for the CDs you own and the members of the bands you have seen, read from MusicBrainz in this browser
 * (one request a second, as it asks) and kept on the server so each is read once.
 */
/** `lists` says whose credits to read: your CDs, and for the thread's missing links the To buy list too. */
export function useCredits(albums: Album[], events: ConcertEvent[], artists: Artist[], lists: Album['status'][] = ['owned']): CreditsState {
  const [cr, setCr] = useState<Record<string, CreditFact>>({});
  const [ar, setAr] = useState<Record<string, ArtistSheet | NameFact | null>>({});
  const [loaded, setLoaded] = useState(false);
  const [progress, setProgress] = useState<CreditsState['progress']>(null);
  const cancel = useRef(false);
  const busy = useRef(false);

  useEffect(() => {
    let live = true;
    void Promise.all([api.facts<CreditFact>('cr'), api.facts<ArtistSheet | NameFact | null>('ar')])
      .then(([c, a]) => {
        if (!live) return;
        setCr(Object.fromEntries(Object.entries(c).map(([k, v]) => [k.slice(3), v.data])));
        setAr(Object.fromEntries(Object.entries(a).map(([k, v]) => [k.slice(3), v.data])));
      })
      .catch(() => undefined)
      .finally(() => { if (live) setLoaded(true); });
    return () => { live = false; };
  }, []);

  const owned = useMemo(() => albums.filter(a => lists.includes(a.status) && isMbid(a.mbid)), [albums, lists.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const sheets = useMemo(() => {
    const out: Record<string, CreditSheet> = {};
    for (const a of owned) { const f = cr[a.id]; if (f?.sheet && f.mbid === a.mbid) out[a.id] = f.sheet; }
    return out;
  }, [owned, cr]);
  const bands = useMemo(() => bandSheets(ar), [ar]);
  const seenNames = useMemo(() => seenBandNames(events, artists), [events, artists]);
  const seen = useMemo(() => seenNames.flatMap(b => {
    // The band page's own MusicBrainz id wins over a name search.
    const id = b.artist?.mbid ?? (ar[`name:${normName(b.name)}`] as NameFact | undefined)?.mbid;
    const sheet = id ? bands[id] : undefined;
    return sheet ? [{ name: b.name, dates: b.dates, sheet, lineup: lineupOf(sheet, b.artist?.mbid === id ? b.artist?.profile?.members : null) }] : [];
  }), [seenNames, ar, bands]);

  const cdsToRead = owned.filter(a => cr[a.id]?.mbid !== a.mbid);
  const albumArtists = [...new Set(Object.values(sheets).flatMap(s => s.artists.map(x => x.mbid)))].filter(id => !ar[id]);
  const namesToFind = seenNames.filter(b => !b.artist?.mbid && !(`name:${normName(b.name)}` in ar));
  // A seen band's sheet is read again when it was kept without member years and the band page has none either.
  const seenToRead = seenNames.flatMap(b => {
    const id = b.artist?.mbid ?? (ar[`name:${normName(b.name)}`] as NameFact | undefined)?.mbid;
    if (!id) return [];
    const sheet = bands[id];
    return !sheet || (!sheet.dated && !(b.artist?.mbid === id && b.artist.profile?.members.length)) ? [id] : [];
  });
  // Members of those bands: their other bands are what threads run through.
  const membersToRead = [...new Set(Object.values(bands).flatMap(b => b.members.map(m => m.mbid)))].filter(id => !ar[id]);
  const todo = { cds: cdsToRead.length, bands: albumArtists.length + namesToFind.length + seenToRead.length + membersToRead.length };

  const readAll = useCallback(() => {
    if (busy.current) return;
    busy.current = true;
    cancel.current = false;
    const get = artFetcher({ mb: mbFetch, caa: (u, i) => globalThis.fetch(u, i) });
    const keepCr = async (a: Album, sheet: CreditSheet | null) => {
      const fact: CreditFact = { mbid: a.mbid!, sheet };
      await api.keepFact(`cr:${a.id}`, fact);
      setCr(prev => ({ ...prev, [a.id]: fact }));
    };
    const keepAr = async (key: string, v: ArtistSheet | NameFact) => { await api.keepFact(`ar:${key}`, v); setAr(prev => ({ ...prev, [key]: v })); };
    const readArtistSheet = async (id: string) => {
      const sheet = readArtist(await get(artistRelsUrl(id)));
      if (sheet) await keepAr(id, sheet);
      return sheet;
    };

    void (async () => {
      const total = cdsToRead.length + namesToFind.length + seenToRead.length + albumArtists.length + membersToRead.length;
      let done = 0;
      const step = () => setProgress({ done: ++done, total: Math.max(total, done), stopped: null });
      setProgress({ done: 0, total, stopped: null });
      const knownArtists = new Set(Object.keys(ar));
      const read: ArtistSheet[] = [];
      try {
        let skipped = 0;
        for (const a of cdsToRead) {
          if (cancel.current) break;
          // MusicBrainz turns away a browser that asks a lot for a while. Waiting longer each time gets it back;
          // a CD it still won't answer for is left for the next run instead of stopping this one.
          let list = await get(releasesUrl(a.mbid!));
          for (const wait of [10_000, 30_000, 60_000]) {
            if (list !== null || cancel.current) break;
            await new Promise(r => setTimeout(r, wait));
            list = await get(releasesUrl(a.mbid!));
          }
          if (list === null) {
            if (++skipped >= 5) throw new Error(t('MusicBrainz is not answering right now.'));
            step();
            continue;
          }
          skipped = 0;
          let found: CreditSheet | null = null;
          for (const id of creditReleases(list, a.barcode)) {
            const sheet = readCredits(await get(creditsUrl(id)));
            if (sheet && (!found || hasCredits(sheet))) found = sheet;
            if (sheet && hasCredits(sheet)) break;
          }
          await keepCr(a, found);
          step();
          // The album's own band: its members tell a player in the band from a hand from outside.
          for (const x of found?.artists ?? []) {
            if (cancel.current || knownArtists.has(x.mbid)) continue;
            knownArtists.add(x.mbid);
            const sheet = await readArtistSheet(x.mbid);
            if (sheet) read.push(sheet);
          }
        }
        for (const b of namesToFind) {
          if (cancel.current) break;
          const hit = pickArtist(await get(artistSearchUrl(b.name)), b.name);
          await keepAr(`name:${normName(b.name)}`, { mbid: hit?.mbid ?? null });
          if (hit && !knownArtists.has(hit.mbid)) { knownArtists.add(hit.mbid); const sheet = await readArtistSheet(hit.mbid); if (sheet) read.push(sheet); }
          step();
        }
        const reread = new Set(seenToRead);
        for (const id of [...seenToRead, ...albumArtists]) {
          if (cancel.current || (knownArtists.has(id) && !reread.has(id))) continue;
          reread.delete(id);
          knownArtists.add(id);
          const sheet = await readArtistSheet(id);
          if (sheet) read.push(sheet);
          step();
        }
        // Then every member of the bands known so far, including those just read.
        const members = new Set([...membersToRead, ...read.flatMap(b => b.members.map(m => m.mbid))]);
        for (const id of members) {
          if (cancel.current || knownArtists.has(id)) continue;
          knownArtists.add(id);
          await readArtistSheet(id);
          step();
        }
        setProgress(p => (p ? { ...p, stopped: cancel.current ? t('Stopped.') : null } : null));
        if (!cancel.current) setProgress(null);
      } catch (err) {
        setProgress(p => ({ done: p?.done ?? 0, total: p?.total ?? 0, stopped: err instanceof Error ? err.message : t('Stopped.') }));
      } finally { busy.current = false; }
    })();
  }, [cdsToRead, namesToFind, seenToRead, albumArtists, membersToRead, ar]);

  const stop = useCallback(() => { cancel.current = true; }, []);
  return { loaded, sheets, bands, seen, todo, progress, readAll, stop };
}
