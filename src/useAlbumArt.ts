import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type AlbumArtEntry } from './api';
import type { Album } from './types';

export interface ArtFinder {
  art: Record<string, AlbumArtEntry>;
  loaded: boolean;
  looking: string | null;
  look: (album: Album) => Promise<void>;
  /** Looks up every album that has not been looked up yet, one at a time. */
  findAll: (albums: Album[]) => void;
  stop: () => void;
  progress: { done: number; total: number; stopped: string | null } | null;
}

const PAUSE_MS = 1300; // MusicBrainz asks for about one request a second

export function useAlbumArt(active: boolean): ArtFinder {
  const [art, setArt] = useState<Record<string, AlbumArtEntry>>({});
  const [loaded, setLoaded] = useState(false);
  const [looking, setLooking] = useState<string | null>(null);
  const [progress, setProgress] = useState<ArtFinder['progress']>(null);
  const cancel = useRef(false);
  const busy = useRef(false);

  useEffect(() => {
    if (!active || loaded) return;
    let live = true;
    void api.albumArtAll().then(m => { if (live) { setArt(m); setLoaded(true); } }).catch(() => { if (live) setLoaded(true); });
    return () => { live = false; };
  }, [active, loaded]);

  const look = useCallback(async (album: Album) => {
    const id = album.id;
    setLooking(id);
    try { const entry = await api.findAlbumArt(album); setArt(prev => ({ ...prev, [id]: entry })); }
    finally { setLooking(cur => (cur === id ? null : cur)); }
  }, []);

  const findAll = useCallback((albums: Album[]) => {
    if (busy.current) return;
    const todo = albums.filter(a => a.mbid && !art[a.id]?.checked);
    if (!todo.length) return;
    busy.current = true; cancel.current = false;
    setProgress({ done: 0, total: todo.length, stopped: null });
    void (async () => {
      let done = 0, stopped: string | null = null;
      for (const a of todo) {
        if (cancel.current) break;
        try { await look(a); } catch (e) { stopped = e instanceof Error ? e.message : 'Stopped.'; break; }
        done++;
        setProgress({ done, total: todo.length, stopped: null });
        await new Promise(r => setTimeout(r, PAUSE_MS));
      }
      busy.current = false;
      setProgress(stopped ? { done, total: todo.length, stopped } : null);
    })();
  }, [art, look]);

  const stop = useCallback(() => { cancel.current = true; }, []);
  return { art, loaded, looking, look, findAll, stop, progress };
}
