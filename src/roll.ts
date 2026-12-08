import type { Album } from './types';

/** The four flaps of the paper fortune-teller: which pile to pick an album from. */
export type RollShelf = 'owned' | 'listen' | 'heard' | 'any';
export const ROLL_SHELVES: RollShelf[] = ['owned', 'listen', 'heard', 'any'];

/** "Anything" is everything you have or have heard of, never the shopping list. */
export const poolOf = (albums: Album[], shelf: RollShelf): Album[] =>
  albums.filter(a => (shelf === 'any' ? a.status !== 'buy' : a.status === shelf));

const shuffled = <T,>(items: T[], rnd: () => number): T[] => {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

/** The fortunes hidden under the flaps: `n` different ones, repeating only when the pile has fewer than `n`. */
export function drawFortunes<T>(pool: T[], n = 8, rnd: () => number = Math.random): T[] {
  if (!pool.length) return [];
  const out: T[] = [];
  while (out.length < n) out.push(...shuffled(pool, rnd).slice(0, n - out.length));
  return out;
}

/** The letters of a word, as spelled out loud while the paper opens and shuts. */
export const spellOut = (word: string): string[] => Array.from(word).filter(c => /\p{L}/u.test(c));
