import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { api } from './api';
import { previewFor, type AlbumRef } from './preview';
import { albumTabs, cleanTabFact, tabKey, type TabFact, type TabSong } from './tabs';
import { normName } from './status';
import type { Album } from './types';
import { t } from './i18n';

/* One store for the whole app, so the album sheet and the shelf see the same tunings. */
let facts: Record<string, TabFact> = {};
let loaded: Promise<void> | null = null;
const listeners = new Set<() => void>();
const emit = () => { facts = { ...facts }; listeners.forEach(f => f()); };
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

function load(): Promise<void> {
  loaded ??= api.facts<unknown>('tb').then(rows => {
    for (const [key, row] of Object.entries(rows)) { const f = cleanTabFact(row.data); if (f) facts[key] = f; }
    emit();
  }, () => { loaded = null; });
  return loaded;
}

/** The tunings found so far, by tabKey. Empty in demo mode. */
export function useTabFacts(): Record<string, TabFact> {
  useEffect(() => { if (api.hasServer()) void load(); }, []);
  return useSyncExternalStore(subscribe, () => facts);
}

export const factFor = (all: Record<string, TabFact>, a: Pick<Album, 'artist' | 'title'>): TabFact | undefined => all[tabKey(a.artist, a.title)];

const bands = new Map<string, Promise<TabSong[]>>();
const bandTabs = (artist: string): Promise<TabSong[]> => {
  const k = normName(artist);
  let p = bands.get(k);
  if (!p) { p = api.tabs(artist).catch(e => { bands.delete(k); throw e; }); bands.set(k, p); }
  return p;
};

/** Looks up an album's tunings and keeps them. Without a tracklist it finds one first (from Apple, as the album sheet does). */
export async function findTabs(a: AlbumRef, tracks?: { n: number; name: string }[]): Promise<TabFact> {
  const list = tracks ?? (await previewFor(a))?.tracks ?? [];
  const fact = list.length ? albumTabs(list, await bandTabs(a.artist)) : { v: 1 as const, main: null, notes: null, tabbed: 0, total: 0, tracks: [] };
  const key = tabKey(a.artist, a.title);
  await api.keepFact(key, fact);
  facts[key] = fact;
  emit();
  return fact;
}

const pause = (ms: number) => new Promise(r => setTimeout(r, ms));

export interface TabFill {
  missing: Album[];
  run: { done: number; total: number; stopped: string | null; over: boolean } | null;
  start: () => void;
  stop: () => void;
}

/** Finds tunings for every album on the list that has none yet, one at a time so Apple and Songsterr are not hurried. */
export function useTabFill(albums: Album[], all: Record<string, TabFact>): TabFill {
  const seen = new Set<string>();
  const missing = albums.filter(a => { const k = tabKey(a.artist, a.title); if (all[k] || seen.has(k)) return false; seen.add(k); return true; });
  const [run, setRun] = useState<TabFill['run']>(null);
  const cancel = useRef(false);
  const busy = useRef(false);
  const start = () => {
    if (busy.current || !missing.length) return;
    busy.current = true; cancel.current = false;
    const todo = [...missing];
    void (async () => {
      let done = 0;
      setRun({ done, total: todo.length, stopped: null, over: false });
      try {
        for (const a of todo) {
          if (cancel.current) break;
          // Apple turns away quick runs of lookups for a while. One wait and a second try usually gets through.
          await findTabs(a).catch(async () => { await pause(20_000); if (!cancel.current) await findTabs(a); });
          done++;
          setRun({ done, total: todo.length, stopped: null, over: false });
          await pause(1500);
        }
        setRun({ done, total: todo.length, stopped: cancel.current ? t('Stopped.') : null, over: true });
      } catch (e) {
        setRun({ done, total: todo.length, stopped: e instanceof Error ? t(e.message) : t('Stopped.'), over: true });
      } finally { busy.current = false; }
    })();
  };
  return { missing, run, start, stop: () => { cancel.current = true; } };
}
