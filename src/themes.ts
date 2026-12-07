export type Theme = 'midnight' | 'oled' | 'volt' | 'daylight' | 'riso';

export const THEMES: Theme[] = ['midnight', 'oled', 'volt', 'daylight', 'riso'];
export const DEFAULT_THEME: Theme = 'midnight';
export const THEME_KEY = 'livewire-theme';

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
    documentElement: { dataset: Record<string, string | undefined> };
    querySelector(sel: string): { setAttribute(k: string, v: string): void } | null;
  };
};

export const isTheme = (v: unknown): v is Theme => typeof v === 'string' && (THEMES as string[]).includes(v);

function initial(): Theme {
  if (!env.document) return DEFAULT_THEME;
  try {
    const saved = env.localStorage?.getItem(THEME_KEY);
    if (isTheme(saved)) return saved;
  } catch { /* storage can be blocked; use the default */ }
  return DEFAULT_THEME;
}

let current: Theme = initial();
const listeners = new Set<() => void>();

function apply() {
  if (!env.document) return;
  env.document.documentElement.dataset.theme = current;
  env.document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_BAR[current]);
}
apply();

export const getTheme = (): Theme => current;

export function setTheme(next: Theme): void {
  if (next === current) return;
  current = next;
  try { env.localStorage?.setItem(THEME_KEY, next); } catch { /* not saved, still applied */ }
  apply();
  listeners.forEach(l => l());
}

export const subscribeTheme = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
