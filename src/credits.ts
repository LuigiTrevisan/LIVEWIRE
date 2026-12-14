/**
 * Who made the CDs: producers, engineers, players and studios, read from MusicBrainz credits. And who plays in the
 * bands you have seen, so the two can be joined up.
 */
import { isMbid } from './caa';
import { normName } from './status';
import type { Album } from './types';

export interface Named { mbid: string; name: string }
export interface Credit extends Named { roles: string[] }

/** One CD's credits. */
export interface CreditSheet {
  release: string;
  /** The album's own artists. */
  artists: Named[];
  labels: Named[];
  people: Credit[];
  places: Credit[];
}

/** One artist: a band and its members, or a person and the bands they are in. */
/** A stretch of time someone was in a band, in years as far as MusicBrainz knows them. */
export interface Tenure { from?: string; to?: string; current: boolean }

export interface ArtistSheet {
  mbid: string;
  name: string;
  /** For a band: its members, past and present, with when they were in it. For a person: the bands they are in. */
  members: (Named & { spans?: Tenure[] })[];
  memberOf: Named[];
  /** Read with member years. Sheets kept before that have none. */
  dated?: true;
}

/** Whether a member's stretches in the band cover a year. A stretch ending that same year counts. */
export function inBandIn(spans: Tenure[], year: string): boolean {
  return spans.some(t => (!t.from || t.from <= year) && (t.current || !t.to || t.to >= year));
}

const MB = 'https://musicbrainz.org/ws/2';
export const releasesUrl = (groupMbid: string) => `${MB}/release?release-group=${encodeURIComponent(groupMbid)}&limit=100&fmt=json`;
export const creditsUrl = (releaseId: string) =>
  `${MB}/release/${encodeURIComponent(releaseId)}?inc=artist-credits+labels+recordings+artist-rels+place-rels+recording-level-rels&fmt=json`;
export const artistSearchUrl = (name: string) => `${MB}/artist?query=${encodeURIComponent(`artist:"${name.replace(/"/g, '')}"`)}&limit=8&fmt=json`;
export const artistRelsUrl = (mbid: string) => `${MB}/artist/${encodeURIComponent(mbid)}?inc=artist-rels&fmt=json`;

type Obj = Record<string, unknown>;
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter((x): x is Obj => !!x && typeof x === 'object') : []);
const named = (o: unknown): Named | null => {
  const r = o as Obj | null;
  return r && isMbid(r.id) && typeof r.name === 'string' && r.name.trim() ? { mbid: r.id as string, name: (r.name as string).trim() } : null;
};

/**
 * The releases of an album to read credits from, best first: the one with your barcode, then official ones, oldest
 * first (the original pressing is the one people credit most carefully).
 */
export function creditReleases(json: unknown, barcode?: string | null, limit = 2): string[] {
  const code = (barcode ?? '').replace(/\D/g, '');
  return arr((json as Obj | null)?.releases)
    .filter(r => isMbid(r.id))
    .map(r => ({ id: r.id as string, score: (code && String(r.barcode ?? '').replace(/\D/g, '') === code ? 100 : 0) + (r.status === 'Official' ? 10 : 0), date: String(r.date || '9999') }))
    .sort((a, b) => b.score - a.score || a.date.localeCompare(b.date))
    .slice(0, limit)
    .map(r => r.id);
}

/** A credit's role in plain words: "producer", "guitar", "recorded at". */
function roleOf(rel: Obj): string {
  const type = String(rel.type ?? '').trim();
  const attrs = Array.isArray(rel.attributes) ? rel.attributes.map(String).filter(a => !/^(additional|guest|solo|lead|co|assistant|executive)$/i.test(a)) : [];
  if ((type === 'instrument' || type === 'vocal') && attrs.length) return attrs.join(', ');
  return type;
}

/** Reads one release's credits, from the release and from every track. */
export function readCredits(json: unknown): CreditSheet | null {
  const r = json as Obj | null;
  if (!r || !isMbid(r.id)) return null;
  const people = new Map<string, Credit>();
  const places = new Map<string, Credit>();
  const add = (into: Map<string, Credit>, who: Named, role: string) => {
    const c = into.get(who.mbid) ?? { ...who, roles: [] };
    if (role && !c.roles.includes(role)) c.roles.push(role);
    into.set(who.mbid, c);
  };
  const take = (rels: unknown) => {
    for (const rel of arr(rels)) {
      if (rel['target-type'] === 'artist') { const who = named(rel.artist); if (who) add(people, who, roleOf(rel)); }
      else if (rel['target-type'] === 'place') { const at = named(rel.place); if (at) add(places, at, roleOf(rel)); }
    }
  };
  take(r.relations);
  for (const m of arr(r.media)) for (const tr of arr(m.tracks)) take((tr.recording as Obj | undefined)?.relations);
  const artists = arr(r['artist-credit']).map(c => named(c.artist)).filter((x): x is Named => !!x);
  const labels = [...new Map(arr(r['label-info']).map(l => named(l.label)).filter((x): x is Named => !!x && !/no label|\[no label\]/i.test(x.name)).map(l => [l.mbid, l])).values()];
  return { release: r.id as string, artists, labels, people: [...people.values()], places: [...places.values()] };
}

/** Whether a sheet has anything worth keeping, beyond the album's own artist. */
export const hasCredits = (s: CreditSheet) => s.people.length > 0 || s.places.length > 0;

/** The band in a MusicBrainz artist search that matches a name exactly (accents and case aside), best scored first. */
export function pickArtist(json: unknown, name: string): Named | null {
  const want = normName(name);
  const rows = arr((json as Obj | null)?.artists);
  const hit = rows.find(a => normName(String(a.name ?? '')) === want) ?? rows.find(a => arr(a.aliases).some(x => normName(String(x.name ?? '')) === want));
  return hit ? named(hit) : null;
}

/** Reads an artist's band memberships from MusicBrainz. */
export function readArtist(json: unknown): ArtistSheet | null {
  const self = named(json);
  if (!self) return null;
  const members = new Map<string, Named & { spans: Tenure[] }>(), memberOf = new Map<string, Named>();
  const year = (v: unknown) => (typeof v === 'string' && /^\d{4}/.test(v) ? v.slice(0, 4) : undefined);
  for (const rel of arr((json as Obj).relations)) {
    if (rel.type !== 'member of band' || rel['target-type'] !== 'artist') continue;
    const other = named(rel.artist);
    if (!other) continue;
    if (rel.direction === 'backward') {
      const m = members.get(other.mbid) ?? { ...other, spans: [] };
      const t: Tenure = { current: rel.ended !== true };
      const from = year(rel.begin), to = year(rel.end);
      if (from) t.from = from;
      if (to) t.to = to;
      m.spans.push(t);
      members.set(other.mbid, m);
    } else memberOf.set(other.mbid, other);
  }
  return { ...self, members: [...members.values()], memberOf: [...memberOf.values()], dated: true };
}

/* ------------------------------------------------------------------ the hidden people on your shelf */

export interface Appearance { album: Album; roles: string[] }
export interface ShelfName extends Named {
  albums: Appearance[];
  /** How many different album artists they turn up under. */
  artists: number;
}

/** Roles that make someone part of the band's own sound, rather than a hand from outside. */
const PLAYING = /^(instrument|vocal|performer|performing orchestra)$|guitar|bass|drums|vocals?|keyboard|piano|synth|percussion|organ/i;

/**
 * People, studios and labels found on more than one of your CDs, the most surprising first: someone across several
 * bands counts for more than a member playing on their own band's records, who is left out.
 */
export function shelfNames(albums: Album[], sheets: Record<string, CreditSheet>, bands: Record<string, ArtistSheet> = {}) {
  const owned = albums.filter(a => a.status === 'owned' && sheets[a.id]);
  const gather = (pick: (s: CreditSheet) => Credit[], skipMembers: boolean) => {
    const by = new Map<string, { who: Named; apps: Appearance[]; artists: Set<string> }>();
    for (const album of owned) {
      const s = sheets[album.id];
      const own = new Set(s.artists.map(a => a.mbid));
      const members = new Set(s.artists.flatMap(a => bands[a.mbid]?.members.map(m => m.mbid) ?? []));
      for (const c of pick(s)) {
        if (own.has(c.mbid)) continue;
        if (skipMembers && members.has(c.mbid)) continue;
        const e = by.get(c.mbid) ?? { who: { mbid: c.mbid, name: c.name }, apps: [], artists: new Set<string>() };
        e.apps.push({ album, roles: c.roles });
        for (const a of s.artists) e.artists.add(a.mbid);
        by.set(c.mbid, e);
      }
    }
    return [...by.values()]
      .filter(e => e.apps.length > 1)
      // A player credited only on one band's records is most likely in that band, even when MusicBrainz does not list them.
      .filter(e => !skipMembers || e.artists.size > 1 || e.apps.some(x => x.roles.some(r => !PLAYING.test(r))))
      .map(e => ({ ...e.who, albums: e.apps, artists: e.artists.size }))
      .sort((a, b) => b.artists - a.artists || b.albums.length - a.albums.length || a.name.localeCompare(b.name));
  };
  const labels = gather(s => s.labels.map(l => ({ ...l, roles: [] })), false);
  return { people: gather(s => s.people, true), places: gather(s => s.places, false), labels };
}

/* ------------------------------------------------------------------ six degrees: stage to shelf */

export interface SeenBand {
  name: string;
  sheet: ArtistSheet;
  dates: string[];
  /** Who was in the band when, by MusicBrainz id, when known. Without it everyone who was ever in it counts. */
  lineup?: Record<string, { name: string; spans: Tenure[] }>;
}

/** The lineup of a band you saw: from its band page details if it has them, else from its sheet if that has years. */
export function lineupOf(sheet: ArtistSheet, profileMembers?: { mbid: string; name: string; from?: string; to?: string; current: boolean }[] | null): SeenBand['lineup'] {
  if (profileMembers?.length) {
    return Object.fromEntries(profileMembers.map(m => [m.mbid, { name: m.name, spans: [{ current: m.current, ...(m.from ? { from: m.from } : {}), ...(m.to ? { to: m.to } : {}) }] }]));
  }
  if (sheet.dated) return Object.fromEntries(sheet.members.map(m => [m.mbid, { name: m.name, spans: m.spans ?? [] }]));
  return undefined;
}
export interface StageLink {
  person: Named;
  /** The band you saw them in (or the band itself, when it is credited on the CD). */
  seen: SeenBand;
  /** The CDs they are on, and how. */
  cds: { album: Album; how: string }[];
}

/**
 * Links between shows and CDs through people: someone in a band you saw who also plays on, produces or is a member
 * of a band on a CD you own. A band's own CDs do not count, as that link is obvious.
 */
export function stageToShelf(albums: Album[], sheets: Record<string, CreditSheet>, bands: Record<string, ArtistSheet>, seen: SeenBand[]): StageLink[] {
  const owned = albums.filter(a => a.status === 'owned' && sheets[a.id]);
  const links = new Map<string, StageLink>();
  for (const band of seen) {
    const everyone = new Map<string, Named>(band.sheet.members.map(m => [m.mbid, { mbid: m.mbid, name: m.name }]));
    for (const [mbid, m] of Object.entries(band.lineup ?? {})) if (!everyone.has(mbid)) everyone.set(mbid, { mbid, name: m.name });
    const people: Named[] = [{ mbid: band.sheet.mbid, name: band.sheet.name }, ...everyone.values()];
    for (const person of people) {
      // Only who was on stage: with a known lineup, a member counts for the shows that fall in their years.
      let when = band.dates;
      if (person.mbid !== band.sheet.mbid && band.lineup) {
        const spans = band.lineup[person.mbid]?.spans;
        if (!spans) continue;
        const dated = band.dates.filter(d => /^\d{4}/.test(d));
        if (dated.length) {
          when = dated.filter(d => inBandIn(spans, d.slice(0, 4)));
          if (!when.length) continue;
        }
      }
      for (const album of owned) {
        const s = sheets[album.id];
        if (s.artists.some(a => a.mbid === band.sheet.mbid || normName(a.name) === normName(band.name))) continue;
        const hows: string[] = [];
        const credit = s.people.find(p => p.mbid === person.mbid);
        if (credit) hows.push(credit.roles.join(', ') || 'credited');
        for (const a of s.artists) if (a.mbid === person.mbid) hows.push('their own record');
        for (const a of s.artists) if (bands[a.mbid]?.members.some(m => m.mbid === person.mbid)) hows.push(`member of ${a.name}`);
        if (!hows.length) continue;
        const key = `${person.mbid}|${band.sheet.mbid}`;
        const l = links.get(key) ?? { person, seen: { ...band, dates: when }, cds: [] };
        l.cds.push({ album, how: [...new Set(hows)].join(' · ') });
        links.set(key, l);
      }
    }
  }
  return [...links.values()].sort((a, b) => b.cds.length - a.cds.length || a.person.name.localeCompare(b.person.name));
}
