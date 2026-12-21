import { useRef, useState } from 'react';
import { t, tn } from './i18n';
import { Hub, useSeat } from './Loaders';
import { api } from './api';
import type { Artist } from './types';
import { genreLine } from './bandProfile';
import { fetchProfile, searchBands, sureMatch } from './bandLookup';

export interface BandFill {
  missing: Artist[];
  run: { done: number; total: number; filled: number; unsure: Artist[]; stopped: string | null; over: boolean } | null;
  start: () => void;
  stop: () => void;
}

/**
 * Fills in details for every band that has none: searches MusicBrainz for its name and takes the result only when it is
 * surely the band (see sureMatch). The rest are listed, to be picked by hand on each band's page.
 */
export function useBandFill(artists: Artist[], onDone: () => void): BandFill {
  const missing = artists.filter(a => !a.mbid);
  const [run, setRun] = useState<BandFill['run']>(null);
  const cancel = useRef(false);
  const busy = useRef(false);
  const start = () => {
    if (busy.current || !missing.length) return;
    busy.current = true; cancel.current = false;
    const todo = [...missing];
    void (async () => {
      let done = 0, filled = 0;
      const unsure: Artist[] = [];
      setRun({ done, total: todo.length, filled, unsure: [], stopped: null, over: false });
      try {
        for (const a of todo) {
          if (cancel.current) break;
          const hit = sureMatch(await searchBands(a.name), a.name, a.genre);
          if (hit) {
            const profile = await fetchProfile(hit.mbid);
            const genre = !a.genre || a.genre === 'Unclassified' ? genreLine(profile) : null;
            await api.updateArtist(a.id, { mbid: hit.mbid, profile, ...(genre ? { genre } : {}) });
            filled++;
          } else unsure.push(a);
          done++;
          setRun({ done, total: todo.length, filled, unsure: [...unsure], stopped: null, over: false });
        }
        setRun({ done, total: todo.length, filled, unsure, stopped: cancel.current ? t('Stopped.') : null, over: true });
      } catch (e) {
        setRun({ done, total: todo.length, filled, unsure, stopped: e instanceof Error ? t(e.message) : t('Stopped.'), over: true });
      } finally {
        busy.current = false;
        if (filled) onDone();
      }
    })();
  };
  return { missing, run, start, stop: () => { cancel.current = true; } };
}

/** The line above the band list: how many bands have no details, the run's progress, and who still needs picking. */
export function FillBar({ fill, onOpen }: { fill: BandFill; onOpen: (a: Artist) => void }) {
  const r = fill.run;
  const seated = useSeat(!!r && !r.over);
  if (r && !r.over) {
    return <div className="art-finder"><Hub done={r.done} total={r.total}/><span>{t('Filling in band details… {done} of {total}', { done: r.done, total: r.total })}</span><button type="button" className="plain-link" onClick={fill.stop}>{t('Stop')}</button></div>;
  }
  if (r?.over) {
    // Bands picked by hand since the run drop out of the list.
    const left = r.unsure.filter(a => fill.missing.some(m => m.id === a.id));
    return <div className="art-finder fill-result">
      {seated && <Hub seated/>}
      <span>{tn(r.filled, 'Filled in {n} band.', 'Filled in {n} bands.')}{r.stopped ? ` ${r.stopped === t('Stopped.') ? r.stopped : t('Stopped: {why}', { why: r.stopped })}` : ''}</span>
      {left.length > 0 && <span>{tn(left.length, 'This one has more than one match, so pick it on its page:', 'These {n} have more than one match, so pick them on their pages:')}{' '}
        {left.map((a, i) => <span key={a.id}>{i ? ', ' : ''}<button type="button" className="plain-link" onClick={() => onOpen(a)}>{a.name}</button></span>)}
      </span>}
      {fill.missing.length > left.length && <button type="button" className="plain-link" onClick={fill.start}>{t('Fill in the rest ({n})', { n: fill.missing.length })}</button>}
    </div>;
  }
  if (!fill.missing.length) return null;
  return <div className="art-finder">
    <button type="button" className="ghost-button" onClick={fill.start}>{tn(fill.missing.length, 'Get details for {n} band from MusicBrainz', 'Get details for {n} bands from MusicBrainz')}</button>
  </div>;
}
