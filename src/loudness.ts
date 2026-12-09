/**
 * Sound level from a phone's microphone. The phone cannot know the true sound pressure, so every level here is the
 * microphone's level plus a calibration offset; the same offset is used for a whole show, so shows compare fairly.
 */

/** A-weighting gain in dB at frequency f (IEC 61672): how loud the ear finds it, bass and treble turned down. */
export function aWeight(f: number): number {
  if (f <= 0) return -Infinity;
  const f2 = f * f;
  const ra = (12194 ** 2 * f2 * f2) / ((f2 + 20.6 ** 2) * Math.sqrt((f2 + 107.7 ** 2) * (f2 + 737.9 ** 2)) * (f2 + 12194 ** 2));
  return 20 * Math.log10(ra) + 2.0;
}

/**
 * The analyser's bands, added up, read a full-scale tone as -11.18 dB whatever its pitch (measured in Chrome with
 * fftSize 8192); the tone's true level is -3.01 dB below full scale. This puts the sum on that scale.
 */
const TO_DBFS = 8.17;

let weights: { n: number; rate: number; a: Float32Array } | null = null;
function aTable(n: number, rate: number): Float32Array {
  if (weights && weights.n === n && weights.rate === rate) return weights.a;
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = 10 ** (aWeight(((i + 0.5) * rate) / (2 * n)) / 10);
  weights = { n, rate, a };
  return a;
}

/**
 * The level of one moment of sound, from an analyser's spectrum (dB per frequency band): the power of all bands
 * added up, once as heard (A-weighted) and once flat (every frequency counted alike, so the bass shows).
 * Bands below 20 Hz are left out: phones pick up handling noise there, not music.
 */
export function levelOf(spectrum: Float32Array, sampleRate: number): { a: number; z: number } {
  const n = spectrum.length;
  const w = aTable(n, sampleRate);
  const from = Math.ceil((20 * 2 * n) / sampleRate);
  let pa = 0, pz = 0;
  for (let i = from; i < n; i++) {
    const db = spectrum[i];
    if (!Number.isFinite(db)) continue;
    const p = 10 ** (db / 10);
    pz += p;
    pa += p * w[i];
  }
  return { a: pz > 0 ? 10 * Math.log10(pa || 1e-12) + TO_DBFS : -120, z: pz > 0 ? 10 * Math.log10(pz) + TO_DBFS : -120 };
}

/** The steady level with the same energy as a run of levels (what sound meters call Leq). */
export function leq(levels: number[]): number | null {
  if (!levels.length) return null;
  let sum = 0;
  for (const l of levels) sum += 10 ** (l / 10);
  return 10 * Math.log10(sum / levels.length);
}

/**
 * How much of a day's safe sound a stretch of seconds used up, as a percentage. This is the NIOSH rule: 85 dB(A)
 * for 8 hours is 100%, and every 3 dB more halves the time.
 */
export function doseOf(levelsA: number[]): number {
  let dose = 0;
  for (const l of levelsA) dose += 1 / ((8 * 3600) / 2 ** ((l - 85) / 3));
  return dose * 100;
}

export interface LoudnessSummary {
  /** Average over the show, dB(A). */
  leq: number;
  /** The loudest second, dB(A). */
  peak: number;
  /** The average with the bass counted in full, dB (unweighted). */
  leqZ: number;
  /** Minutes measured. */
  minutes: number;
  /** Minutes at or above 100 dB(A) and 110 dB(A). */
  over100: number;
  over110: number;
  /** Share of a day's safe sound, NIOSH rule, %. */
  dose: number;
  /** One dB(A) average per minute, for the chart. */
  series: number[];
  /** The calibration offset used. */
  offset: number;
  /** When the measuring stopped (ms since 1970). */
  at: number;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Sums up a show from one dB(A) and one flat level per second (calibrated already). */
export function summarise(secondsA: number[], secondsZ: number[], offset: number, at: number): LoudnessSummary | null {
  if (secondsA.length < 10) return null;
  const series: number[] = [];
  for (let i = 0; i < secondsA.length; i += 60) series.push(r1(leq(secondsA.slice(i, i + 60))!));
  return {
    leq: r1(leq(secondsA)!),
    peak: r1(Math.max(...secondsA)),
    leqZ: r1(leq(secondsZ.length ? secondsZ : secondsA)!),
    minutes: r1(secondsA.length / 60),
    over100: r1(secondsA.filter(l => l >= 100).length / 60),
    over110: r1(secondsA.filter(l => l >= 110).length / 60),
    dose: Math.round(doseOf(secondsA)),
    series,
    offset,
    at,
  };
}

/** A summary from storage or the network, checked, or null. */
export function cleanLoudness(v: unknown): LoudnessSummary | null {
  let o = v;
  if (typeof o === 'string') { try { o = JSON.parse(o); } catch { return null; } }
  if (!o || typeof o !== 'object') return null;
  const r = o as Record<string, unknown>;
  const num = (x: unknown, lo: number, hi: number) => (typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi ? x : null);
  const leqV = num(r.leq, 0, 160), peak = num(r.peak, 0, 170), leqZ = num(r.leqZ, 0, 170), minutes = num(r.minutes, 0, 24 * 60);
  const over100 = num(r.over100, 0, 24 * 60), over110 = num(r.over110, 0, 24 * 60), dose = num(r.dose, 0, 1e7);
  const offset = num(r.offset, 0, 200), at = num(r.at, 0, 1e14);
  if ([leqV, peak, leqZ, minutes, over100, over110, dose, offset, at].some(x => x === null)) return null;
  const series = Array.isArray(r.series) ? r.series.slice(0, 1440).map(x => num(x, 0, 170)) : [];
  if (series.some(x => x === null)) return null;
  return { leq: leqV!, peak: peak!, leqZ: leqZ!, minutes: minutes!, over100: over100!, over110: over110!, dose: dose!, series: series as number[], offset: offset!, at: at! };
}

/** Plain words for a level, so a number means something. */
export function likeWhat(db: number): string {
  if (db >= 120) return 'A jet taking off nearby';
  if (db >= 110) return 'Front row, right by the stacks';
  if (db >= 100) return 'A loud club show';
  if (db >= 90) return 'A busy bar with a band';
  if (db >= 80) return 'Heavy traffic';
  if (db >= 60) return 'A conversation';
  return 'Quiet';
}

/** Default calibration: phones reach full scale at roughly 115–125 dB, so this puts most of them within a few dB. */
export const DEFAULT_OFFSET = 120;
