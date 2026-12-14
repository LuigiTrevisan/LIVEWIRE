/**
 * A band's details from MusicBrainz: what it is, where it's from, when it was active, its genres, its members past
 * and present, and a photo (MusicBrainz links one on Wikimedia Commons, or through Wikidata).
 */
import { isMbid } from './caa';

export interface BandMember {
  name: string;
  mbid: string;
  /** Instruments and voice, as MusicBrainz names them ("bass guitar", "lead vocals"). */
  roles: string[];
  /** Years, as far as MusicBrainz knows them. */
  from?: string;
  to?: string;
  current: boolean;
}

export interface BandProfile {
  type?: string;          // Group, Person, Orchestra…
  country?: string;       // ISO code, e.g. "US"
  area?: string;          // e.g. "Seattle"
  begin?: string;         // year
  end?: string;           // year, when it ended
  ended?: boolean;
  disambiguation?: string;
  genres: string[];       // most voted first, lower case as MusicBrainz has them
  members: BandMember[];
  /** The photo, as a Wikimedia Commons file name ("Sleep (band) 2012.jpg"), and where it came from. */
  image?: string;
  wikidata?: string;      // Q-id
  checked: number;        // when it was read (ms)
}

type Obj = Record<string, unknown>;
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x): x is Obj => !!x && typeof x === 'object') : []);
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const year = (v: unknown) => { const s = str(v); return s && /^\d{4}/.test(s) ? s.slice(0, 4) : undefined; };

export const profileUrl = (mbid: string) =>
  `https://musicbrainz.org/ws/2/artist/${encodeURIComponent(mbid)}?inc=artist-rels+genres+tags+url-rels&fmt=json`;

/** A Commons file name from a Commons page URL ("…/wiki/File:Sleep_2012.jpg" → "Sleep 2012.jpg"). */
export function commonsFile(url: string): string | undefined {
  const m = /commons\.wikimedia\.org\/wiki\/File:([^?#]+)/i.exec(url);
  if (!m) return undefined;
  try { return decodeURIComponent(m[1]).replace(/_/g, ' '); } catch { return undefined; }
}

/** The picture itself, scaled by Wikimedia to about `width` pixels wide. */
export const imageUrl = (file: string, width = 640) =>
  `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file.replace(/ /g, '_'))}?width=${width}`;
/** The picture's page on Commons, which credits the photographer. */
export const imagePage = (file: string) => `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file.replace(/ /g, '_'))}`;

/** Reads a MusicBrainz artist (looked up with artist-rels, genres, tags and url-rels). */
export function readProfile(json: unknown, now = Date.now()): BandProfile | null {
  const a = json as Obj | null;
  if (!a || !isMbid(a.id)) return null;
  const life = (a['life-span'] ?? {}) as Obj;
  const genres = [...arr(a.genres)].sort((x, y) => Number(y.count ?? 0) - Number(x.count ?? 0)).map(g => str(g.name)).filter((g): g is string => !!g);
  // Without voted genres, fall back to the most voted tags.
  const tags = genres.length ? [] : [...arr(a.tags)].filter(t => Number(t.count ?? 0) > 0).sort((x, y) => Number(y.count ?? 0) - Number(x.count ?? 0)).map(t => str(t.name)).filter((t): t is string => !!t);

  const byMember = new Map<string, BandMember>();
  for (const rel of arr(a.relations)) {
    if (rel.type !== 'member of band' || rel['target-type'] !== 'artist' || rel.direction !== 'backward') continue;
    const who = rel.artist as Obj | undefined;
    if (!who || !isMbid(who.id) || !str(who.name)) continue;
    const roles = (Array.isArray(rel.attributes) ? rel.attributes.map(String) : []).filter(r => !/^(original|founder|additional|guest|minor)$/i.test(r));
    const m: BandMember = { name: str(who.name)!, mbid: who.id as string, roles, from: year(rel.begin), to: year(rel.end), current: !rel.ended };
    // Someone who left and came back has two relations: keep one, current if either is, with the widest years.
    const old = byMember.get(m.mbid);
    if (old) {
      old.current = old.current || m.current;
      old.roles = [...new Set([...old.roles, ...m.roles])];
      if (m.from && (!old.from || m.from < old.from)) old.from = m.from;
      if (old.current) delete old.to; else if (m.to && (!old.to || m.to > old.to)) old.to = m.to;
    } else byMember.set(m.mbid, m);
  }
  const members = [...byMember.values()].sort((x, y) => Number(y.current) - Number(x.current) || (x.from ?? '9999').localeCompare(y.from ?? '9999') || x.name.localeCompare(y.name));

  let image: string | undefined, wikidata: string | undefined;
  for (const rel of arr(a.relations)) {
    const url = str((rel.url as Obj | undefined)?.resource);
    if (!url) continue;
    if (rel.type === 'image' && !image) image = commonsFile(url);
    if (rel.type === 'wikidata' && !wikidata) wikidata = /\/(Q\d+)$/.exec(url)?.[1];
  }
  const area = a.area as Obj | undefined, begin = a['begin-area'] as Obj | undefined;
  return {
    type: str(a.type), country: str(a.country), area: str(begin?.name) ?? str(area?.name), begin: year(life.begin), end: year(life.end),
    ended: life.ended === true || undefined, disambiguation: str(a.disambiguation),
    genres: (genres.length ? genres : tags).slice(0, 6), members, image, wikidata, checked: now,
  };
}

/** The photo file from a Wikidata answer (wbgetclaims for P18, "image"). */
export function wikidataImage(json: unknown): string | undefined {
  const claims = ((json as Obj | null)?.claims as Obj | undefined)?.P18;
  const v = arr(claims)[0]?.mainsnak as Obj | undefined;
  return str((v?.datavalue as Obj | undefined)?.value);
}
export const wikidataImageUrl = (q: string) =>
  `https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=${encodeURIComponent(q)}&property=P18&format=json&origin=*`;

/** The genre line as LIVEWIRE writes it: the top two, in title case ("Doom Metal / Stoner Metal"). */
export function genreLine(p: BandProfile): string | null {
  const top = p.genres.slice(0, 2).map(g => g.replace(/\b\p{L}/gu, c => c.toUpperCase()));
  return top.length ? top.join(' / ') : null;
}

/** "Seattle, US · 1987–2002" style facts, for under the band's name. */
export function lifeLine(p: BandProfile): string {
  const where = [p.area, p.country && p.country !== p.area ? p.country : undefined].filter(Boolean).join(', ');
  const when = p.begin ? (p.end ? `${p.begin}–${p.end}` : p.ended ? `${p.begin}–?` : `${p.begin}–`) : '';
  return [where, when].filter(Boolean).join(' · ');
}

/** A profile from storage or the network, checked and trimmed, or null. */
export function cleanProfile(v: unknown): BandProfile | null {
  let o = v;
  if (typeof o === 'string') { try { o = JSON.parse(o); } catch { return null; } }
  if (!o || typeof o !== 'object') return null;
  const r = o as Obj;
  const s = (x: unknown, max = 200) => (typeof x === 'string' && x.trim() ? x.trim().slice(0, max) : undefined);
  const y = (x: unknown) => (typeof x === 'string' && /^\d{4}$/.test(x) ? x : undefined);
  const members = arr(r.members).slice(0, 80).flatMap(m => {
    const name = s(m.name), mbid = s(m.mbid, 36);
    if (!name || !mbid || !isMbid(mbid)) return [];
    const roles = Array.isArray(m.roles) ? m.roles.slice(0, 12).map(x => s(x, 60)).filter((x): x is string => !!x) : [];
    return [{ name, mbid, roles, ...(y(m.from) ? { from: y(m.from) } : {}), ...(y(m.to) ? { to: y(m.to) } : {}), current: m.current === true }];
  });
  const genres = Array.isArray(r.genres) ? r.genres.slice(0, 6).map(x => s(x, 60)).filter((x): x is string => !!x) : [];
  const checked = typeof r.checked === 'number' && Number.isFinite(r.checked) ? r.checked : 0;
  const out: BandProfile = { genres, members, checked };
  const put = <K extends keyof BandProfile>(k: K, v: BandProfile[K] | undefined) => { if (v !== undefined) out[k] = v; };
  put('type', s(r.type, 40)); put('country', s(r.country, 3)); put('area', s(r.area, 120)); put('begin', y(r.begin)); put('end', y(r.end));
  put('ended', r.ended === true ? true : undefined); put('disambiguation', s(r.disambiguation, 200));
  put('image', s(r.image, 300)); put('wikidata', typeof r.wikidata === 'string' && /^Q\d+$/.test(r.wikidata) ? r.wikidata : undefined);
  return out;
}
