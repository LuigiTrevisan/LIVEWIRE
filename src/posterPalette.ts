import type { ConcertEvent, ShowPalette } from './types';

/**
 * Picks ticket colours from a poster. Pure: it works on raw RGBA pixels so it can run in the
 * browser (from a canvas) and in tests (from a made-up image).
 */

type RGB = [number, number, number];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const toHex = (c: RGB) => '#' + c.map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
export const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const fromHex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

function toHsl([r, g, b]: RGB): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}
function fromHsl(h: number, s: number, l: number): RGB {
  h = ((h % 360) + 360) % 360; s = clamp01(s); l = clamp01(l);
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}
const hueGap = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };

function luminance([r, g, b]: RGB): number {
  const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
export function contrast(a: string, b: string): number {
  const la = luminance(fromHex(a)), lb = luminance(fromHex(b));
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const INK = '#111111', WHITE = '#ffffff';
export const onColour = (accent: string) => (contrast(WHITE, accent) >= contrast(INK, accent) ? WHITE : INK);

/** Moves the accent's lightness until text on it is readable (4.5:1), keeping its hue. */
function readable(accent: RGB): string {
  let [h, s, l] = toHsl(accent);
  let hex = toHex(accent);
  for (let i = 0; i < 40 && contrast(onColour(hex), hex) < 4.5; i++) {
    l += onColour(hex) === WHITE ? -0.02 : 0.02;
    hex = toHex(fromHsl(h, s, l));
  }
  return hex;
}

function mulberry32(seed: number) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function kmeans(px: RGB[], k: number): { c: RGB; share: number }[] {
  const rnd = mulberry32(3);
  const cs: RGB[] = [px[Math.floor(rnd() * px.length)]];
  while (cs.length < k) {
    const d = px.map(p => Math.min(...cs.map(c => (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2)));
    const total = d.reduce((a, b) => a + b, 0);
    if (!total) break;
    let r = rnd() * total, i = 0;
    while (i < d.length - 1 && (r -= d[i]) > 0) i++;
    cs.push(px[i]);
  }
  const assign = new Array<number>(px.length).fill(0);
  for (let it = 0; it < 18; it++) {
    for (let i = 0; i < px.length; i++) {
      let best = 0, bd = Infinity;
      for (let j = 0; j < cs.length; j++) { const d = (px[i][0] - cs[j][0]) ** 2 + (px[i][1] - cs[j][1]) ** 2 + (px[i][2] - cs[j][2]) ** 2; if (d < bd) { bd = d; best = j; } }
      assign[i] = best;
    }
    const sum = cs.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < px.length; i++) { const s = sum[assign[i]]; s[0] += px[i][0]; s[1] += px[i][1]; s[2] += px[i][2]; s[3]++; }
    cs.forEach((c, j) => { if (sum[j][3]) { c[0] = sum[j][0] / sum[j][3]; c[1] = sum[j][1] / sum[j][3]; c[2] = sum[j][2] / sum[j][3]; } });
  }
  const count = cs.map(() => 0);
  assign.forEach(j => count[j]++);
  return cs.map((c, j) => ({ c, share: count[j] / px.length }));
}

/** Everything about a palette that follows from the accent and the poster's colours. */
function build(accentHex: string, clusters: { hex: string; share: number }[], auto: boolean, swatches: string[]): ShowPalette {
  const acc = fromHex(accentHex);
  const [ah, as] = toHsl(acc);
  // Deep: the darkest colour on the poster, forced dark enough to sit behind text.
  const dark = clusters.filter(c => toHsl(fromHex(c.hex))[2] < 0.3).sort((a, b) => toHsl(fromHex(a.hex))[2] - toHsl(fromHex(b.hex))[2])[0];
  let deep = dark ? fromHex(dark.hex) : fromHsl(ah, 0.35, 0.1);
  const [dh, ds, dl] = toHsl(deep);
  if (dl > 0.16) deep = fromHsl(dh, Math.min(ds, 0.5), 0.1);
  const deepHex = toHex(deep);
  // Second: another colour from the poster with a different hue that stays readable on the deep colour.
  const pool = clusters.filter(c => c.hex !== accentHex && contrast(c.hex, deepHex) >= 3);
  const score = (c: { hex: string; share: number }) => { const [h, s, l] = toHsl(fromHex(c.hex)); return Math.min(hueGap(h, ah), 90) / 90 * (0.25 + s) * (1 - Math.abs(l - 0.6)) * (0.5 + Math.sqrt(c.share)); };
  const best = [...pool].sort((a, b) => score(b) - score(a))[0];
  let second = best && hueGap(toHsl(fromHex(best.hex))[0], ah) >= 25 ? best.hex : '';
  if (!second) {
    // Nothing distinct enough: use the poster's lightest colour if it is paper-like or a different hue, else plain paper.
    const light = [...clusters].sort((a, b) => toHsl(fromHex(b.hex))[2] - toHsl(fromHex(a.hex))[2])[0];
    const [lh, ls] = light ? toHsl(fromHex(light.hex)) : [0, 0];
    second = light && contrast(light.hex, deepHex) >= 3 && (ls < 0.3 || hueGap(lh, ah) >= 25) ? light.hex : '#f0ece2';
  }
  const on = onColour(accentHex);
  return { accent: accentHex, second, deep: deepHex, on, swatches, auto };
}

export function extractPalette(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number): ShowPalette | null {
  // Skip a 4% frame: scans and posters often carry a white or black border.
  const x0 = Math.floor(width * 0.04), x1 = Math.ceil(width * 0.96), y0 = Math.floor(height * 0.04), y1 = Math.ceil(height * 0.96);
  const px: RGB[] = [];
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * width + x) * 4;
    if (rgba[i + 3] < 200) continue;
    px.push([rgba[i], rgba[i + 1], rgba[i + 2]]);
  }
  if (px.length < 50) return null;
  const clusters = kmeans(px, 8).filter(c => c.share >= 0.02).map(c => ({ hex: toHex(c.c), share: c.share }));
  if (!clusters.length) return null;
  const swatches = [...clusters].sort((a, b) => b.share - a.share).map(c => c.hex).slice(0, 8);
  const accScore = (c: { hex: string; share: number }) => { const [, s, l] = toHsl(fromHex(c.hex)); return s ** 1.1 * Math.max(0, 1 - Math.abs(l - 0.52) * 1.6) * (0.45 + Math.sqrt(c.share)); };
  const pick = [...clusters].sort((a, b) => accScore(b) - accScore(a))[0];
  let [h, s, l] = toHsl(fromHex(pick.hex));
  // A muddy poster gives a muddy accent; lift it a little so the stub still reads as a colour.
  if (s < 0.45) s = Math.min(0.5, s + 0.12);
  const accent = readable(fromHsl(h, s, l));
  return build(accent, clusters, true, swatches);
}

/** The user picked an accent by hand: keep the poster's other colours and rebuild the rest around it. */
export function withAccent(base: ShowPalette, pickedHex: string): ShowPalette {
  const accent = readable(fromHex(pickedHex));
  const clusters = (base.swatches ?? []).map(hex => ({ hex, share: 0.1 }));
  const rebuilt = build(accent, clusters, false, base.swatches ?? []);
  return rebuilt;
}

export function isPalette(v: unknown): v is ShowPalette {
  if (!v || typeof v !== 'object') return false;
  const p = v as Record<string, unknown>;
  return isHex(p.accent) && isHex(p.second) && isHex(p.deep) && isHex(p.on)
    && (p.swatches === undefined || (Array.isArray(p.swatches) && p.swatches.length <= 12 && p.swatches.every(isHex)))
    && (p.auto === undefined || typeof p.auto === 'boolean');
}

/** Cleans a palette from the database or an import; anything odd becomes null. */
export function parsePalette(raw: unknown): ShowPalette | null {
  let v = raw;
  if (typeof raw === 'string') { try { v = JSON.parse(raw); } catch { return null; } }
  if (!isPalette(v)) return null;
  return { accent: v.accent.toLowerCase(), second: v.second.toLowerCase(), deep: v.deep.toLowerCase(), on: v.on.toLowerCase(), swatches: v.swatches?.map(s => s.toLowerCase()), auto: v.auto ?? true };
}

/** A night shares one palette: the first show on it that has one. */
export const paletteOf = (rows: Pick<ConcertEvent, 'palette'>[]): ShowPalette | null => rows.find(r => r.palette)?.palette ?? null;

/**
 * The whole-app colours for a show day: a dark page tinted by the poster's deep colour, with
 * the poster's accent and second colour on top. Only the tokens that change are returned;
 * everything else in the stylesheet derives from these.
 */
/**
 * The hue the page's dark ground takes: the one most of the poster's colours share, weighed by how coloured each
 * is. The darkest pixel alone misleads: a black poster with a faint green cast from compression would turn a blue
 * poster's page green.
 */
export function groundHue(p: ShowPalette): number {
  const colours = [p.deep, ...(p.swatches ?? [])].filter(isHex).map(h => {
    const rgb = fromHex(h);
    const chroma = (Math.max(...rgb) - Math.min(...rgb)) / 255;
    return { hue: toHsl(rgb)[0], weight: chroma };
  }).filter(c => c.weight >= 0.04);
  if (!colours.length) return toHsl(fromHex(p.deep))[0];
  let best = colours[0].hue, most = -1;
  for (const c of colours) {
    const near = colours.filter(o => hueGap(o.hue, c.hue) <= 30).reduce((sum, o) => sum + o.weight, 0);
    if (near > most) { most = near; best = c.hue; }
  }
  return best;
}

export function posterTokens(p: ShowPalette): Record<string, string> {
  const ds = toHsl(fromHex(p.deep))[1];
  const dh = groundHue(p);
  const sat = Math.min(0.4, Math.max(0.15, ds));
  const tone = (s: number, l: number) => toHex(fromHsl(dh, s, l));
  const black = tone(sat, 0.07);
  const lift = (hex: string, min: number) => {
    let [h, s, l] = toHsl(fromHex(hex)), out = hex;
    for (let i = 0; i < 40 && contrast(out, black) < min; i++) { l = Math.min(0.9, l + 0.02); out = toHex(fromHsl(h, s, l)); }
    return out;
  };
  const [ah, as, al] = toHsl(fromHex(p.accent));
  const accentDark = toHex(fromHsl(ah, as, Math.min(al, 0.5) * 0.6));
  const second = lift(p.second, 3);
  return {
    '--black': black, '--well': tone(sat, 0.09), '--panel': tone(sat, 0.11), '--panel-raised': tone(sat, 0.15),
    '--rule': tone(sat * 0.8, 0.2), '--edge': tone(sat * 0.7, 0.31),
    '--bone': '#f4f0ea', '--bone-dim': tone(0.1, 0.82), '--muted': tone(0.08, 0.64),
    '--accent': p.accent, '--on-accent': p.on, '--accent-dark': accentDark, '--accent-text': lift(p.accent, 4.5),
    '--second': second, '--cool': lift(p.second, 4.5), '--halftone': accentDark,
    '--paper': tone(0.16, 0.9), '--ink': black, '--dashed': tone(0.1, 0.52),
    '--hero-a': p.on, '--hero-b': p.on,
  };
}

/** The colours of a show happening today (ticket bought or already attended), or null on any other day. */
export function showDayPalette(events: Pick<ConcertEvent, 'id' | 'night_id' | 'event_date' | 'ticket_status' | 'palette'>[], today: string): ShowPalette | null {
  const tonight = events.filter(e => e.event_date === today && (e.ticket_status === 'purchased' || e.ticket_status === 'attended'));
  for (const e of tonight) {
    const night = e.night_id ? events.filter(x => x.night_id === e.night_id) : [e];
    const p = paletteOf(night);
    if (p) return p;
  }
  return null;
}

/** A steady made-up palette for things with no picture to read, so the same album always gets the same colours. */
export function paletteFromSeed(seed: string): ShowPalette {
  let h = 5381;
  for (const c of seed) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  const hue = h % 360;
  const accent = toHex(fromHsl(hue, 0.62, 0.52));
  const swatches = [toHex(fromHsl(hue, 0.4, 0.1)), accent, toHex(fromHsl(hue + 35, 0.55, 0.62)), toHex(fromHsl(hue + 180, 0.35, 0.42)), toHex(fromHsl(hue, 0.18, 0.88))];
  return withAccent({ accent, second: '#f0ece2', deep: swatches[0], on: '#111111', swatches, auto: true }, accent);
}
