import { posterTokens } from './posterPalette';
import type { ShowPalette } from './types';

export type Theme = 'midnight' | 'oled' | 'volt' | 'daylight' | 'riso';

export const THEMES: Theme[] = ['midnight', 'oled', 'volt', 'daylight', 'riso'];
export const DEFAULT_THEME: Theme = 'midnight';
export const THEME_KEY = 'livewire-theme';
/** The last ordinary palette picked, used when the show-day Poster palette is chosen but today has no show. */
export const BASE_KEY = 'livewire-theme-base';
export const POSTER = 'poster' as const;
export type Choice = Theme | typeof POSTER;

export const THEME_NAME: Record<Theme, string> = {
  midnight: 'Midnight', oled: 'OLED', volt: 'Volt', daylight: 'Daylight', riso: 'Riso',
};

/** Three dots shown in the switcher: page, brand colour, second colour. */
export const THEME_SWATCH: Record<Theme, [string, string, string]> = {
  midnight: ['#0d0f14', '#ff3d5e', '#7fe0d6'],
  oled: ['#000000', '#ff3d5e', '#7fe0d6'],
  volt: ['#050505', '#d4ff3a', '#ff4fa3'],
  daylight: ['#f0eeea', '#d63a1d', '#46640f'],
  riso: ['#f4f2ee', '#2f46e6', '#c80b66'],
};

/** Browser-bar colour per theme; matches each theme's page background. */
export const THEME_BAR: Record<Theme, string> = {
  midnight: '#0d0f14', oled: '#000000', volt: '#050505', daylight: '#f0eeea', riso: '#f4f2ee',
};

// Same loose view of the browser as i18n.ts, so this file stays safe to import anywhere.
const env = globalThis as unknown as {
  localStorage?: { getItem(k: string): string | null; setItem(k: string, v: string): void };
  document?: {
    documentElement: { dataset: Record<string, string | undefined>; style: { setProperty(k: string, v: string): void; removeProperty(k: string): void } };
    querySelector(sel: string): { setAttribute(k: string, v: string): void } | null;
  };
};

export const isTheme = (v: unknown): v is Theme => typeof v === 'string' && (THEMES as string[]).includes(v);

const read = (key: string): string | null => { try { return env.localStorage?.getItem(key) ?? null; } catch { return null; } };
const write = (key: string, v: string) => { try { env.localStorage?.setItem(key, v); } catch { /* not saved, still applied */ } };

let choice: Choice = (() => {
  if (!env.document) return DEFAULT_THEME;
  const saved = read(THEME_KEY);
  return isTheme(saved) || saved === POSTER ? saved : DEFAULT_THEME;
})();
let base: Theme = (() => {
  const saved = read(BASE_KEY);
  if (isTheme(saved)) return saved;
  return isTheme(choice) ? choice : DEFAULT_THEME;
})();
/** Colours of a show happening today, when there is one. The Poster palette only exists while this is set. */
let poster: ShowPalette | null = null;
/** True while the wall is on screen: on a show day it wears the poster colours by default. */
let onWall = false;
let tokens: Record<string, string> = {};
let appliedKeys: string[] = [];
const listeners = new Set<() => void>();

/** What the person has chosen, as shown in the switcher. */
export const getTheme = (): Choice => (choice === POSTER && !poster ? base : choice);
export const getPosterPalette = (): ShowPalette | null => poster;

function effective(): Theme | typeof POSTER {
  if (poster && (choice === POSTER || onWall)) return POSTER;
  return choice === POSTER ? base : choice;
}

function apply() {
  if (!env.document) return;
  const eff = effective();
  const root = env.document.documentElement;
  for (const k of appliedKeys) root.style.removeProperty(k);
  appliedKeys = [];
  if (eff === POSTER && poster) {
    tokens = posterTokens(poster);
    for (const [k, v] of Object.entries(tokens)) { root.style.setProperty(k, v); appliedKeys.push(k); }
  }
  root.dataset.theme = eff;
  env.document.querySelector('meta[name="theme-color"]')?.setAttribute('content', eff === POSTER ? tokens['--black'] : THEME_BAR[eff]);
}
apply();

const emit = () => { apply(); listeners.forEach(l => l()); };

export function setTheme(next: Choice): void {
  if (next === POSTER && !poster) return;
  if (next === choice) return;
  choice = next;
  if (isTheme(next)) { base = next; write(BASE_KEY, next); }
  write(THEME_KEY, next);
  emit();
}

/** Tells the theme about today's show colours (or that there are none). */
export function setPosterPalette(next: ShowPalette | null): void {
  if (next === poster) return;
  poster = next;
  emit();
}

export function setWallActive(active: boolean): void {
  if (active === onWall) return;
  onWall = active;
  emit();
}

export const subscribeTheme = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
