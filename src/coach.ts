/** What the album coach (a Claude skill) attaches to an album it pitched. The album's own rating is the verdict. */
export interface CoachNote {
  /** The day it was pitched (YYYY-MM-DD). */
  date: string;
  /** The scene it was pitched from, e.g. "female-fronted psych doom". */
  lane?: string;
  /** safe, stretch, roots or owed. */
  kind?: string;
  /** The pitch as the coach wrote it. */
  pitch?: string;
  /** What you said about it, in your words. */
  verdict?: string;
  /** Different days you went back to it after the pitch, from your listening history. */
  returned?: number;
}

export const COACH_FILES = ['mood-lists.tsv', 'blocked-artists.tsv', 'taste-profile.md', 'state.json'] as const;

export function cleanCoach(v: unknown): CoachNote | null {
  let o = v;
  if (typeof o === 'string') { try { o = JSON.parse(o); } catch { return null; } }
  if (!o || typeof o !== 'object') return null;
  const r = o as Record<string, unknown>;
  if (typeof r.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return null;
  const s = (x: unknown, max: number) => (typeof x === 'string' && x.trim() ? x.trim().slice(0, max) : undefined);
  const out: CoachNote = { date: r.date };
  const lane = s(r.lane, 120), kind = s(r.kind, 30), pitch = s(r.pitch, 4000), verdict = s(r.verdict, 2000);
  if (lane) out.lane = lane;
  if (kind) out.kind = kind;
  if (pitch) out.pitch = pitch;
  if (verdict) out.verdict = verdict;
  if (typeof r.returned === 'number' && Number.isFinite(r.returned) && r.returned >= 0) out.returned = Math.min(10_000, Math.round(r.returned));
  return out;
}
