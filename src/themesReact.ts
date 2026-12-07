import { useSyncExternalStore } from 'react';
import { DEFAULT_THEME, getTheme, subscribeTheme, type Theme } from './themes';

export function useTheme(): Theme {
  return useSyncExternalStore(subscribeTheme, getTheme, () => DEFAULT_THEME);
}
