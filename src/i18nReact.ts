import { createElement, Fragment, useSyncExternalStore, type ReactNode } from 'react';
import { getLang, subscribe, t, type Lang, type Vars } from './i18n';

/** Subscribe a component to language changes. Call it once near the top of the tree. */
export function useLang(): Lang {
  return useSyncExternalStore(subscribe, getLang, () => 'en');
}

/** Like t(), but `**bold**` becomes <strong>, so a sentence keeps its emphasis in any word order. */
export function rich(text: string, vars?: Vars, strong: (inner: string) => ReactNode = s => createElement('strong', null, s)): ReactNode {
  const parts = t(text, vars).split('**');
  return createElement(Fragment, null, ...parts.map((p, i) => (i % 2 ? createElement(Fragment, { key: i }, strong(p)) : p)));
}
