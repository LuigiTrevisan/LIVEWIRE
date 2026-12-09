/** The letter a band files under, as the list sorts them: accents dropped, anything not A–Z under "#". */
export function fileUnder(artist: string): string {
  const s = artist.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const c = s.charAt(0).toUpperCase();
  return c >= 'A' && c <= 'Z' ? c : '#';
}

/**
 * The letter tabs for a crate: where each letter starts. Only when the albums are filed by band, so each letter
 * comes in one run; in any other order (best rated, say) the tabs would jump around, so there are none.
 */
export function crateLetters(artists: string[]): { letter: string; at: number }[] | null {
  const out: { letter: string; at: number }[] = [];
  const seen = new Set<string>();
  artists.forEach((a, i) => {
    const l = fileUnder(a);
    if (out.length && out[out.length - 1].letter === l) return;
    if (seen.has(l)) { if (l !== '#') seen.add('!'); return; } // "#" mixes digits and other scripts, which sort apart
    seen.add(l);
    out.push({ letter: l, at: i });
  });
  return seen.has('!') ? null : out;
}
