import type { MbAlbum } from './music';
import { normName } from './status';

export interface ParsedLine { raw: string; artist: string; /** null when the line only names a band. */ title: string | null }

export const MAX_PASTED_LINES = 60;

/** One line per album: "Band – Album", "Band - Album", "Band: Album", "Band | Album" or tab separated. A line with just a band name is kept as band-only. */
export function parseAlbumLines(text: string): { lines: ParsedLine[]; extra: number } {
  const all: ParsedLine[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^\s*(?:\d+\s*[.)]|[-*•·])\s+/, '').trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^(.+?)(?:\t+|\s*\|\s*|\s+[–—-]\s+|\s*:\s+)(.+)$/.exec(line);
    const artist = (m ? m[1] : line).trim().slice(0, 200);
    const title = m ? m[2].trim().slice(0, 300) : null;
    if (artist) all.push({ raw: line, artist, title: title || null });
  }
  return { lines: all.slice(0, MAX_PASTED_LINES), extra: Math.max(0, all.length - MAX_PASTED_LINES) };
}

export type Confidence = 'exact' | 'close' | 'none';

const loose = (s: string) => normName(s).replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();

/** The best of MusicBrainz's answers for a typed band and title. Only the same band can match, so a typo never lands on another artist's album. */
export function pickMatch(line: { artist: string; title: string }, results: MbAlbum[]): { match: MbAlbum | null; confidence: Confidence } {
  const band = loose(line.artist), title = loose(line.title);
  const sameBand = results.filter(r => !r.artist || loose(r.artist) === band || loose(r.artist).includes(band) || band.includes(loose(r.artist)));
  const exact = sameBand.find(r => loose(r.title) === title);
  if (exact) return { match: exact, confidence: 'exact' };
  const close = sameBand.find(r => { const t = loose(r.title); return t && title && (t.includes(title) || title.includes(t)); });
  if (close) return { match: close, confidence: 'close' };
  return { match: null, confidence: 'none' };
}

export const dupKey = (artist: string, title: string) => `${normName(artist)}\u0000${normName(title)}`;
