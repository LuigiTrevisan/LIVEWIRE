import { useEffect, useMemo, useState } from 'react';
import { paletteFromCanvas } from './images';
import { paletteFromSeed } from './posterPalette';
import type { ShowPalette } from './types';

const done = new Map<string, ShowPalette | null>();
const waiting = new Map<string, Promise<ShowPalette | null>>();

/** Reads an album cover's colours once. Resolves to null when the picture cannot be read from another site. */
export function loadCoverPalette(src: string): Promise<ShowPalette | null> {
  if (done.has(src)) return Promise.resolve(done.get(src)!);
  const running = waiting.get(src);
  if (running) return running;
  const p = new Promise<ShowPalette | null>(resolve => {
    const img = new Image();
    if (/^https?:/.test(src)) img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => { const pal = paletteFromCanvas(img, img.naturalWidth || 1, img.naturalHeight || 1); done.set(src, pal); resolve(pal); };
    img.onerror = () => { done.set(src, null); resolve(null); };
    img.src = src;
  });
  waiting.set(src, p);
  return p;
}

/** The cover's colours, or a steady made-up set until they are known (or when they cannot be). */
export function useCoverPalette(src: string | null, seed: string): ShowPalette {
  const [pal, setPal] = useState<ShowPalette | null>(() => (src ? done.get(src) ?? null : null));
  useEffect(() => {
    if (!src) { setPal(null); return; }
    let live = true;
    void loadCoverPalette(src).then(p => { if (live) setPal(p); });
    return () => { live = false; };
  }, [src]);
  return useMemo(() => pal ?? paletteFromSeed(seed), [pal, seed]);
}
