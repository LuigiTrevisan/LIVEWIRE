import { useEffect, useState } from 'react';
import type { Crop } from './caa';

/** Whether a found picture is shaped like the part it is meant to be. `aspect` is width / height. */

/** A back cover panel is close to square (a jewel case's is about 1.0, a tray card up to about 1.3). */
export function fitBack(aspect: number | null | undefined, crop?: Crop): { crop?: Crop } | null {
  if (!aspect) return null;
  const ok = (a: number) => a >= 0.82 && a <= 1.32;
  if (crop && ok(aspect * (crop[1] - crop[0]))) return { crop };
  return ok(aspect) ? {} : null;
}

/** A spine on its own is a tall thin strip. A sideways scan would need turning, so it is not used. */
export const spineFits = (aspect: number | null | undefined) => !!aspect && aspect <= 0.5;

/** A disc scan is square. */
export const discFits = (aspect: number | null | undefined) => !!aspect && aspect >= 0.9 && aspect <= 1.12;

const known = new Map<string, number | null>();
const waiting = new Map<string, Promise<number | null>>();

export function loadAspect(url: string): Promise<number | null> {
  if (known.has(url)) return Promise.resolve(known.get(url)!);
  let p = waiting.get(url);
  if (!p) {
    p = new Promise<number | null>(resolve => {
      const img = new Image();
      img.onload = () => { const a = img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : null; known.set(url, a); resolve(a); };
      img.onerror = () => { known.set(url, null); resolve(null); };
      img.src = url;
    });
    waiting.set(url, p);
  }
  return p;
}

/** undefined while the picture is still loading, null when it could not be read. */
export function useAspect(url?: string | null): number | null | undefined {
  const [a, setA] = useState<number | null | undefined>(() => (url ? (known.has(url) ? known.get(url) : undefined) : null));
  useEffect(() => {
    if (!url) { setA(null); return; }
    let live = true;
    setA(known.has(url) ? known.get(url) : undefined);
    void loadAspect(url).then(v => { if (live) setA(v); });
    return () => { live = false; };
  }, [url]);
  return a;
}
