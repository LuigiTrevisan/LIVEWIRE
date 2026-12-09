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

/**
 * Finds the printed spine strips at the edges of a back-and-spine tray card, so the back can be cut between them (`rgba` is the picture's pixels).
 * Only a strip on white paper with a sharp, straight edge counts: a coloured strip cannot be told from the
 * artwork reliably, and a wrong guess would cut real artwork, so those cards are left whole.
 */
export function detectTrayStrips(rgba: Uint8ClampedArray, w: number, h: number): { inner: Crop } | null {
  const ratio = w / h;
  if (w < 120 || ratio < 1.15 || ratio > 1.45) return null;
  const lum = new Float32Array(w * h), sat = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
    lum[i] = (r + g + b) / 3; sat[i] = Math.max(r, g, b) - Math.min(r, g, b);
  }
  const lo = Math.max(5, Math.round(w * 0.025)), hi = Math.round(w * 0.08);
  const strip = (side: 'L' | 'R'): number | null => {
    let best: { mag: number; cons: number; s: number } | null = null;
    for (let s = lo; s <= hi; s++) {
      let sum = 0, abs = 0;
      for (let y = 0; y < h; y++) {
        const row = y * w;
        let ins = 0, out = 0;
        for (let k = 0; k < 3; k++) {
          ins += side === 'L' ? lum[row + s - 4 + k] : lum[row + w - s + 1 + k];
          out += side === 'L' ? lum[row + s + 1 + k] : lum[row + w - s - 4 + k];
        }
        const j = (ins - out) / 3;
        sum += j; abs += Math.abs(j);
      }
      const mag = abs / h, cons = Math.abs(sum / h) / (mag + 1e-6);
      if (!best || mag > best.mag) best = { mag, cons, s };
    }
    if (!best || best.mag < 50 || best.cons < 0.9) return null;
    let l = 0, sa = 0, n = 0;
    for (let y = 0; y < h; y++) for (let x = side === 'L' ? 0 : w - best.s + 1; x < (side === 'L' ? best.s - 1 : w); x++) { l += lum[y * w + x]; sa += sat[y * w + x]; n++; }
    return n && l / n > 190 && sa / n < 45 ? best.s : null;
  };
  const left = strip('L'), right = strip('R');
  if (left === null && right === null) return null;
  const inset = 0.003;
  const from = left === null ? 0 : left / w + inset, to = right === null ? 1 : 1 - right / w - inset;
  if (to - from < 0.7) return null;
  return { inner: [from, to] };
}

/** Reads the pixels of a picture and looks for tray-card strips. null when it cannot be read (e.g. blocked cross-origin). */
export function findTrayStrips(url: string): Promise<{ inner: Crop } | null> {
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const W = 500, H = Math.round(img.naturalHeight * W / img.naturalWidth);
        const c = document.createElement('canvas'); c.width = W; c.height = H;
        const ctx = c.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(img, 0, 0, W, H);
        resolve(detectTrayStrips(ctx.getImageData(0, 0, W, H).data, W, H));
      } catch { resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/**
 * The colour printed along one edge of a picture: the median of a thin band of columns, top and bottom margins
 * left out. On a tray card the spine is printed on the same paper as the back, so this is the spine's colour.
 * `from` and `to` are fractions of the width.
 */
export function edgeColour(rgba: Uint8ClampedArray, w: number, h: number, from: number, to: number): string | null {
  const x0 = Math.max(0, Math.min(w - 1, Math.floor(from * w)));
  const x1 = Math.max(x0 + 1, Math.min(w, Math.ceil(to * w)));
  const y0 = Math.floor(h * 0.04), y1 = Math.ceil(h * 0.96);
  const ch: number[][] = [[], [], []];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * w + x) * 4;
    if (rgba[i + 3] < 128) continue;
    ch[0].push(rgba[i]); ch[1].push(rgba[i + 1]); ch[2].push(rgba[i + 2]);
  }
  if (!ch[0].length) return null;
  const med = (v: number[]) => { v.sort((a, b) => a - b); return v[v.length >> 1]; };
  return '#' + ch.map(v => med(v).toString(16).padStart(2, '0')).join('');
}

/** Where the right edge of a back cover falls in its picture, once cut to `crop` or cropped square by `cover`. */
export function rightEdgeOf(aspect: number, crop?: Crop): [number, number] {
  const end = crop ? crop[1] : aspect > 1 ? 0.5 + 0.5 / aspect : 1;
  const band = 0.025 * (crop ? crop[1] - crop[0] : aspect > 1 ? 1 / aspect : 1);
  return [end - band, end];
}

const edges = new Map<string, Promise<string | null>>();
export function findEdgeColour(url: string, part: [number, number]): Promise<string | null> {
  const key = `${url}|${part.join(',')}`;
  let p = edges.get(key);
  if (!p) {
    p = new Promise(resolve => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const W = 300, H = Math.max(1, Math.round(img.naturalHeight * W / img.naturalWidth));
          const c = document.createElement('canvas'); c.width = W; c.height = H;
          const ctx = c.getContext('2d', { willReadFrequently: true })!;
          ctx.drawImage(img, 0, 0, W, H);
          resolve(edgeColour(ctx.getImageData(0, 0, W, H).data, W, H, part[0], part[1]));
        } catch { resolve(null); }
      };
      img.onerror = () => resolve(null);
      img.src = url;
    });
    edges.set(key, p);
  }
  return p;
}

/** The colour along a back cover's right edge, the one that meets the spine; null until known or when unreadable. */
export function useEdgeColour(url: string | null | undefined, aspect: number | null | undefined, crop?: Crop): string | null {
  const [c, setC] = useState<string | null>(null);
  const part = url && aspect ? rightEdgeOf(aspect, crop) : null;
  const key = part ? `${url}|${part.join(',')}` : '';
  useEffect(() => {
    setC(null);
    if (!url || !part) return;
    let live = true;
    void findEdgeColour(url, part).then(v => { if (live) setC(v); });
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return c;
}
