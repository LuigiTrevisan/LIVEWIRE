/** Width over height of a poster. Posters without a known size count as a 3:4 portrait. */
export const aspectOf = (a: { width?: number | null; height?: number | null }): number =>
  a.width && a.height ? a.width / a.height : 3 / 4;

export interface PosterRow<T> { items: T[]; /** Whether the row fills the whole width. The last one may not. */ full: boolean }

/**
 * Lays items out in rows, in order, left to right and top to bottom. A row takes items until it would be at least as wide
 * as the wall at the target height, then every poster in it shares one height (see the flex-grow in the page), so nothing is
 * cropped and the newest always read first. The last row keeps the target height instead of stretching.
 */
export function justifyRows<T>(items: T[], ratioOf: (item: T) => number, width: number, gap: number, target: number): PosterRow<T>[] {
  const rows: PosterRow<T>[] = [];
  let cur: T[] = [];
  let sum = 0;
  for (const item of items) {
    cur.push(item);
    sum += Math.max(0.2, ratioOf(item));
    if (sum * target + gap * (cur.length - 1) >= width) { rows.push({ items: cur, full: true }); cur = []; sum = 0; }
  }
  if (cur.length) rows.push({ items: cur, full: false });
  return rows;
}
