import { fold } from './preview';

/* ---------- Tunings from Songsterr's tabs. Shared by the browser and the Worker. ---------- */

export const SONGSTERR = 'https://www.songsterr.com';
/** Songsterr answers at most 250 songs a page. */
export const PAGE = 250;

/** One song by the band, with the tuning of its most-played guitar part (MIDI notes, high string first). */
export interface TabSong { id: number; title: string; tuning: number[] | null }
export interface TabTrack { n: number; id: number; tuning: string | null }
/** What was found for one album: kept as a fact, so the shelf can be sorted without asking again. */
export interface TabFact {
  v: 1;
  /** The tuning most of the tabbed songs use, or null when none has a guitar part. */
  main: string | null;
  /** The notes of `main`, high string first, for sorting the shelf. */
  notes: number[] | null;
  tabbed: number;
  total: number;
  tracks: TabTrack[];
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {});

export const songsUrl = (base: string, artist: string, from = 0): string =>
  `${base}/api/songs?${new URLSearchParams({ pattern: artist, size: String(PAGE), ...(from ? { from: String(from) } : {}) })}`;

export const tabUrl = (artist: string, title: string, id: number): string => {
  const slug = (s: string) => fold(s).replace(/\s+/g, '-');
  return `${SONGSTERR}/a/wsa/${[slug(artist), slug(title)].filter(Boolean).join('-')}-tab-s${id}`;
};

/** The band's own songs only: the search also returns covers and anyone whose name or title has the words in it. */
const byBand = (credit: string, artist: string): boolean => {
  const want = fold(artist);
  return !!want && (fold(credit) === want || fold(credit.split(',')[0] ?? '') === want);
};

/** General MIDI 24 to 31 are the guitars (nylon to harmonics); bass and drums are left out. */
const isGuitar = (t: Json): boolean => typeof t.instrumentId === 'number' && t.instrumentId >= 24 && t.instrumentId <= 31;
const notesOf = (t: Json): number[] | null =>
  Array.isArray(t.tuning) && t.tuning.length >= 6 && t.tuning.length <= 8 && t.tuning.every(n => typeof n === 'number' && n > 10 && n < 100) ? (t.tuning as number[]) : null;

/** The guitar part people open most decides a song's tuning. */
export function guitarTuning(song: unknown): number[] | null {
  const s = obj(song);
  const tracks = (Array.isArray(s.tracks) ? s.tracks : []).map(obj);
  const popular = typeof s.popularTrackGuitar === 'number' ? tracks[s.popularTrackGuitar] : undefined;
  if (popular && isGuitar(popular) && notesOf(popular)) return notesOf(popular);
  const guitars = tracks.filter(t => isGuitar(t) && notesOf(t)).sort((a, b) => (Number(b.views) || 0) - (Number(a.views) || 0));
  return guitars.length ? notesOf(guitars[0]) : null;
}

/** Reads a search answer down to the band's own songs. */
export function bandSongs(json: unknown, artist: string): TabSong[] {
  const out: TabSong[] = [];
  for (const raw of Array.isArray(json) ? json : []) {
    const s = obj(raw);
    if (typeof s.songId !== 'number' || typeof s.title !== 'string' || typeof s.artist !== 'string' || s.isJunk === true) continue;
    if (!byBand(s.artist, artist)) continue;
    out.push({ id: s.songId, title: s.title.slice(0, 200), tuning: guitarTuning(s) });
  }
  return out;
}

const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
const note = (midi: number): string => NAMES[((midi % 12) + 12) % 12];
/** Standard tuning, high string first: E A D G B E, and the seven- and eight-string ones below it. */
const STANDARD = [64, 59, 55, 50, 45, 40, 35, 30];

/**
 * A guitarist's name for a tuning: "E standard", "Drop C", "7-string B standard". Anything else is spelled out low to high
 * ("D A D G A D").
 */
export function tuningName(midi: number[]): string {
  const n = midi.length;
  const shift = midi[0] - STANDARD[0];
  const std = STANDARD.slice(0, n).map(x => x + shift);
  const prefix = n === 6 ? '' : `${n}-string `;
  // Both are named after the bottom string: E standard is E A D G B E, 7-string B standard is B E A D G B E.
  if (midi.every((m, i) => m === std[i])) return `${prefix}${note(midi[n - 1])} standard`;
  if (midi.slice(0, n - 1).every((m, i) => m === std[i]) && midi[n - 1] === std[n - 1] - 2) return `${prefix}Drop ${note(midi[n - 1])}`;
  return [...midi].reverse().map(note).join(' ');
}

/** Same title, or the same once the bits in brackets are gone, unless those bits say it is another arrangement of the song. */
const OTHER_TAKE = /\b(standard|drop|tuning|bass|drums?|cover|solo|intro|outro|riff|acoustic|live|version|keys|lesson|practice|fixed|test|backing|vocals?|guitar)\b/i;
const bare = (s: string): string => fold(s.replace(/\s*[([].*?[)\]]/g, '').replace(/\s+[-–—]\s+.*$/, ''));
const extras = (s: string): string => [...(s.match(/[([].*?[)\]]/g) ?? []), s.match(/\s[-–—]\s+(.*)$/)?.[1] ?? ''].join(' ');

export function matchSong(track: string, songs: TabSong[]): TabSong | null {
  const exact = songs.find(s => fold(s.title) === fold(track));
  if (exact) return exact;
  const b = bare(track);
  if (!b) return null;
  return songs.find(s => bare(s.title) === b && !OTHER_TAKE.test(extras(s.title))) ?? null;
}

/** Matches an album's songs to the band's tabs and settles on the tuning most of them use. */
export function albumTabs(tracks: { n: number; name: string }[], songs: TabSong[]): TabFact {
  const out: TabTrack[] = [];
  const count = new Map<string, { n: number; notes: number[] }>();
  for (const tr of tracks) {
    const hit = matchSong(tr.name, songs);
    if (!hit) continue;
    const name = hit.tuning ? tuningName(hit.tuning) : null;
    out.push({ n: tr.n, id: hit.id, tuning: name });
    if (name && hit.tuning) count.set(name, { n: (count.get(name)?.n ?? 0) + 1, notes: hit.tuning });
  }
  const top = [...count.entries()].sort((a, b) => b[1].n - a[1].n)[0];
  return { v: 1, main: top?.[0] ?? null, notes: top?.[1].notes ?? null, tabbed: out.length, total: tracks.length, tracks: out };
}

/** Shelf order: from E standard down to the lowest tunings. Lower bottom string goes later; at the same bottom note, the higher top. */
export function byTuning(a: number[] | null, b: number[] | null): number {
  if (!a || !b) return a ? -1 : b ? 1 : 0;
  const lowA = a[a.length - 1], lowB = b[b.length - 1];
  if (lowA !== lowB) return lowB - lowA;
  return b[0] - a[0];
}

export const tabKey = (artist: string, title: string): string => `tb:${fold(artist)}|${fold(title)}`.slice(0, 300);

/** A kept fact, checked before use: it came back from the server. */
export function cleanTabFact(v: unknown): TabFact | null {
  const f = obj(v);
  if (f.v !== 1 || !Array.isArray(f.tracks)) return null;
  const notes = Array.isArray(f.notes) && f.notes.every(n => typeof n === 'number') ? (f.notes as number[]) : null;
  const tracks = (f.tracks as unknown[]).map(obj).filter(t => typeof t.n === 'number' && typeof t.id === 'number')
    .map(t => ({ n: t.n as number, id: t.id as number, tuning: typeof t.tuning === 'string' ? t.tuning : null }));
  return { v: 1, main: typeof f.main === 'string' ? f.main : null, notes, tabbed: Number(f.tabbed) || 0, total: Number(f.total) || 0, tracks };
}
