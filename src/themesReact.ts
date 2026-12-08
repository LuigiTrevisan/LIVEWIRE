import { useSyncExternalStore } from 'react';
import { DEFAULT_THEME, getPosterPalette, getTheme, subscribeTheme, type Choice } from './themes';
import type { ShowPalette } from './types';

export function useTheme(): Choice {
  return useSyncExternalStore(subscribeTheme, getTheme, () => DEFAULT_THEME);
}

/** Today's show colours, or null on a day without a show. */
export function usePosterPalette(): ShowPalette | null {
  return useSyncExternalStore(subscribeTheme, getPosterPalette, () => null);
}
