/**
 * The thread: the shortest chain of real people between two of your CDs. A CD is joined to the band that made it and
 * to the people credited on it; a band is joined to its members, and a member to the other bands they played in.
 */
import { t } from './i18n';
import type { Album } from './types';
import type { ArtistSheet, CreditSheet } from './credits';

export type Edge = { kind: 'by' } | { kind: 'member'; band: string } | { kind: 'credit'; roles: string[] };
export interface Node { id: string; name: string; album?: Album }
export interface Graph { nodes: Map<string, Node>; links: Map<string, Map<string, Edge>> }

const albumKey = (a: Album) => `al:${a.id}`;
const artistKey = (mbid: string) => `ar:${mbid}`;

/** Only CDs you own are part of the thread, unless a caller asks for more (the missing links add one from To buy). */
const onShelf = (a: Album) => a.status === 'owned';

export function buildGraph(albums: Album[], sheets: Record<string, CreditSheet>, bands: Record<string, ArtistSheet>, include: (a: Album) => boolean = onShelf): Graph {
  const nodes = new Map<string, Node>();
  const links = new Map<string, Map<string, Edge>>();
  const node = (id: string, name: string, album?: Album) => { if (!nodes.has(id)) nodes.set(id, { id, name, album }); };
  const link = (a: string, b: string, e: Edge) => {
    if (a === b) return;
    const ea = links.get(a) ?? new Map(), eb = links.get(b) ?? new Map();
    // A credit says more than "member", which says more than "by": keep the most telling reason two things meet.
    const old = ea.get(b);
    if (old && (old.kind === 'credit' || (old.kind === 'member' && e.kind === 'by'))) return;
    ea.set(b, e); eb.set(a, e);
    links.set(a, ea); links.set(b, eb);
  };
  for (const album of albums) {
    const s = include(album) ? sheets[album.id] : undefined;
    if (!s) continue;
    node(albumKey(album), album.title, album);
    for (const a of s.artists) { node(artistKey(a.mbid), a.name); link(albumKey(album), artistKey(a.mbid), { kind: 'by' }); }
    for (const p of s.people) { node(artistKey(p.mbid), p.name); link(albumKey(album), artistKey(p.mbid), { kind: 'credit', roles: p.roles }); }
  }
  for (const b of Object.values(bands)) {
    node(artistKey(b.mbid), b.name);
    for (const m of b.members) { node(artistKey(m.mbid), m.name); link(artistKey(b.mbid), artistKey(m.mbid), { kind: 'member', band: artistKey(b.mbid) }); }
    for (const o of b.memberOf) { node(artistKey(o.mbid), o.name); link(artistKey(o.mbid), artistKey(b.mbid), { kind: 'member', band: artistKey(o.mbid) }); }
  }
  return { nodes, links };
}

/** Breadth-first from one CD: how far every other node is, and how it was reached. */
function walk(g: Graph, from: string) {
  const prev = new Map<string, string | null>([[from, null]]);
  const dist = new Map<string, number>([[from, 0]]);
  const queue = [from];
  for (let i = 0; i < queue.length; i++) {
    const at = queue[i];
    // Sorted, so the same two CDs always give the same thread.
    for (const next of [...(g.links.get(at)?.keys() ?? [])].sort()) {
      if (dist.has(next)) continue;
      dist.set(next, dist.get(at)! + 1);
      prev.set(next, at);
      queue.push(next);
    }
  }
  return { prev, dist };
}

export interface Step { node: Node; /** How this node meets the one before it. */ edge: Edge | null }

/** The shortest chain from one CD to another, or null when nothing joins them yet. */
export function findThread(g: Graph, a: Album, b: Album): Step[] | null {
  const from = albumKey(a), to = albumKey(b);
  if (!g.nodes.has(from) || !g.nodes.has(to) || from === to) return null;
  const { prev } = walk(g, from);
  if (!prev.has(to)) return null;
  const ids: string[] = [];
  for (let at: string | null = to; at; at = prev.get(at) ?? null) ids.unshift(at);
  return ids.map((id, i) => ({ node: g.nodes.get(id)!, edge: i ? g.links.get(ids[i - 1])!.get(id)! : null }));
}

/**
 * One link as a sentence. The template keeps its {placeholders} (translated, not filled in) so the page can set the
 * names in bold; `vars` holds the names.
 */
export interface Sentence {
  template: string;
  vars: Record<string, string>;
  /** What the sentence is about, for its cover: a CD of yours, or a band (by MusicBrainz id). */
  about: { album?: Album; band?: { mbid: string; name: string } };
}
function sentence(a: Node, b: Node, e: Edge): Sentence {
  if (e.kind === 'credit') {
    const [album, person] = a.album ? [a, b] : [b, a];
    return e.roles.length
      ? { template: t('{person} worked on {album} ({roles}).'), vars: { person: person.name, album: album.name, roles: e.roles.join(', ') }, about: { album: album.album } }
      : { template: t('{person} worked on {album}.'), vars: { person: person.name, album: album.name }, about: { album: album.album } };
  }
  if (e.kind === 'by') {
    const [album, band] = a.album ? [a, b] : [b, a];
    return { template: t('{album} is by {band}.'), vars: { album: album.name, band: band.name }, about: { album: album.album } };
  }
  const [band, person] = e.band === a.id ? [a, b] : [b, a];
  return { template: t('{person} played in {band}.'), vars: { person: person.name, band: band.name }, about: { band: { mbid: band.id.slice(3), name: band.name } } };
}

/**
 * The thread as it is told: the first CD, one sentence per link, the last CD. The link between each end CD and its
 * own band is left out, as the CD already names its band.
 */
export interface Told { first: Album; links: Sentence[]; last: Album }
export function tell(steps: Step[]): Told {
  const k = steps.length - 1;
  const links: Sentence[] = [];
  for (let i = 1; i <= k; i++) {
    const e = steps[i].edge!;
    if (e.kind === 'by' && (i === 1 || i === k) && k > 2) continue;
    links.push(sentence(steps[i - 1].node, steps[i].node, e));
  }
  return { first: steps[0].node.album!, links, last: steps[k].node.album! };
}

/**
 * Two CDs worth threading: by different bands, and far enough apart that the chain says something (four steps or
 * more before folding). `random` is passed in so tests can pin it.
 */
export function surprisePair(g: Graph, albums: Album[], random: () => number = Math.random): [Album, Album] | null {
  const owned = albums.filter(a => g.nodes.has(albumKey(a)));
  const order = [...owned].sort(() => random() - 0.5).slice(0, 24);
  const reach = order.map(a => ({ a, dist: walk(g, albumKey(a)).dist }));
  // Longest chains first: five links or more is two people or more between the CDs once their bands are folded in.
  for (const min of [6, 5, 4, 2]) {
    for (const { a, dist } of reach) {
      const pool = owned.filter(b => b.artist !== a.artist && (dist.get(albumKey(b)) ?? 0) >= min);
      if (pool.length) return [a, pool[Math.floor(random() * pool.length)]];
    }
  }
  return null;
}

/* ---------- missing links: CDs on your To buy list that would join two of yours ---------- */

/**
 * A thread between two of your CDs that runs through one you don't own yet, and how far apart the two are without it
 * (null when nothing else joins them).
 */
export interface MissingLink { missing: Album; first: Album; last: Album; steps: Step[]; without: number | null }

/** The graph of your CDs and the bands' members, and how to add one CD from To buy to it. */
export interface Shelf { owned: Album[]; wanted: Album[]; graph: Graph; withOne: (x: Album) => Graph }

export function shelfOf(albums: Album[], sheets: Record<string, CreditSheet>, bands: Record<string, ArtistSheet>): Shelf {
  const owned = albums.filter(a => a.status === 'owned' && sheets[a.id]);
  const wanted = albums.filter(a => a.status === 'buy' && sheets[a.id]);
  const graph = buildGraph(owned, sheets, bands);
  const withOne = (x: Album) => buildGraph([...owned, x], sheets, bands, a => a.status === 'owned' || a.id === x.id);
  return { owned, wanted, graph, withOne };
}

/** Steps between two CDs, counted the way the thread tells them (a CD and its own band fold into one). */
const told = (steps: Step[]) => tell(steps).links.length;

function linkThrough(shelf: Shelf, x: Album, a: Album, b: Album, gx = shelf.withOne(x)): MissingLink | null {
  const steps = findThread(gx, a, b);
  if (!steps || !steps.some(st => st.node.album?.id === x.id)) return null;
  const mine = findThread(shelf.graph, a, b);
  return { missing: x, first: a, last: b, steps, without: mine ? told(mine) : null };
}

/** The CD from To buy that joins these two of yours best: one that links them when nothing else does, else the shortest. */
export function missingFor(shelf: Shelf, a: Album, b: Album): MissingLink | null {
  const mine = findThread(shelf.graph, a, b);
  let best: MissingLink | null = null;
  for (const x of shelf.wanted) {
    const link = linkThrough(shelf, x, a, b);
    if (!link) continue;
    if (mine && told(link.steps) >= told(mine)) continue;
    if (!best || told(link.steps) < told(best.steps)) best = link;
  }
  return best;
}

/**
 * Two of your CDs that a CD on To buy brings together: ones that nothing else joins come first, then ones it brings
 * at least three steps closer.
 */
export function missingPair(shelf: Shelf, random: () => number = Math.random): MissingLink | null {
  const shuffle = <T,>(xs: T[]) => [...xs].sort(() => random() - 0.5);
  let fallback: MissingLink | null = null;
  for (const x of shuffle(shelf.wanted).slice(0, 16)) {
    const gx = shelf.withOne(x);
    const near = walk(gx, albumKey(x)).dist;
    const close = shelf.owned.filter(a => (near.get(albumKey(a)) ?? 99) <= 6);
    for (const a of shuffle(close).slice(0, 8)) {
      const mine = walk(shelf.graph, albumKey(a)).dist;
      const via = (b: Album) => (near.get(albumKey(a)) ?? 99) + (near.get(albumKey(b)) ?? 99);
      const others = shuffle(close.filter(b => b.id !== a.id && b.artist !== a.artist));
      const apart = others.find(b => !mine.has(albumKey(b)));
      if (apart) {
        const link = linkThrough(shelf, x, a, apart, gx);
        if (link) return link;
      }
      if (!fallback) {
        const closer = others.find(b => (mine.get(albumKey(b)) ?? 0) >= via(b) + 3);
        if (closer) fallback = linkThrough(shelf, x, a, closer, gx);
      }
    }
  }
  return fallback;
}

/**
 * For each CD on To buy, how many of your CDs it would bring into the thread: CDs that it connects to the largest
 * group of joined CDs it touches, which nothing joins to them now. Most first; only the ones that bring any.
 */
export function bridges(shelf: Shelf): { album: Album; joins: number }[] {
  const group = new Map<string, number>();
  const size: number[] = [];
  for (const id of shelf.graph.nodes.keys()) {
    if (group.has(id)) continue;
    const n = size.length;
    const { dist } = walk(shelf.graph, id);
    let cds = 0;
    for (const k of dist.keys()) { group.set(k, n); if (shelf.graph.nodes.get(k)?.album) cds++; }
    size.push(cds);
  }
  const out: { album: Album; joins: number }[] = [];
  for (const x of shelf.wanted) {
    const gx = shelf.withOne(x);
    const touched = new Set<number>();
    // Everything the new CD reaches, people only it names included, and which of today's groups that is.
    for (const k of walk(gx, albumKey(x)).dist.keys()) { const g = group.get(k); if (g !== undefined && size[g] > 0) touched.add(g); }
    const sizes = [...touched].map(g => size[g]).sort((p, q) => q - p);
    const joins = sizes.slice(1).reduce((sum, n) => sum + n, 0);
    if (joins > 0) out.push({ album: x, joins });
  }
  return out.sort((p, q) => q.joins - p.joins || p.album.title.localeCompare(q.album.title));
}
