import { pt } from './locales/pt';

export type Lang = 'en' | 'pt';
export const LANGS: Lang[] = ['en', 'pt'];
const STORAGE_KEY = 'livewire-lang';

// The Worker shares this file and has no DOM, so touch browser globals only through this loose view.
const env = globalThis as unknown as {
  localStorage?: { getItem(k: string): string | null; setItem(k: string, v: string): void };
  document?: { documentElement: { lang: string } };
  navigator?: { languages?: readonly string[]; language?: string };
};

function initial(): Lang {
  if (!env.document) return 'en';
  try {
    const saved = env.localStorage?.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'pt') return saved;
  } catch { /* storage can be blocked; fall through to the browser language */ }
  const first = env.navigator?.languages?.[0] ?? env.navigator?.language ?? 'en';
  return first.toLowerCase().startsWith('pt') ? 'pt' : 'en';
}

let current: Lang = initial();
const listeners = new Set<() => void>();
const apply = () => { if (env.document) env.document.documentElement.lang = current === 'pt' ? 'pt-BR' : 'en'; };
apply();

export const getLang = (): Lang => current;

export function setLang(next: Lang): void {
  if (next === current) return;
  current = next;
  try { env.localStorage?.setItem(STORAGE_KEY, next); } catch { /* not saved, still applied */ }
  apply();
  listeners.forEach(l => l());
}

export const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };

export type Vars = Record<string, string | number>;
const fill = (s: string, vars?: Vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s);

/** English text is the key. Anything without a Portuguese entry shows as written. */
export function t(text: string, vars?: Vars): string {
  return fill(current === 'pt' ? pt[text] ?? text : text, vars);
}

/** Picks the singular or plural English phrase by count, then translates it. `{n}` is filled in. */
export function tn(n: number, one: string, other: string, vars?: Vars): string {
  return t(n === 1 ? one : other, { n, ...vars });
}

export const localeTag = () => (current === 'pt' ? 'pt-BR' : 'en-US');

