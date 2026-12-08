import { useEffect, useRef, useState } from 'react';
import { Check, Palette } from 'lucide-react';
import { t } from './i18n';
import { useLang } from './i18nReact';
import { POSTER, setTheme, THEMES, THEME_NAME, THEME_SWATCH, type Choice } from './themes';
import { posterTokens } from './posterPalette';
import type { ShowPalette } from './types';
import { usePosterPalette, useTheme } from './themesReact';

function Dots({ theme, poster }: { theme: Choice; poster: ShowPalette | null }) {
  const [a, b, c] = theme === POSTER && poster ? (() => { const tk = posterTokens(poster); return [tk['--black'], tk['--accent'], tk['--second']]; })() : THEME_SWATCH[theme === POSTER ? 'midnight' : theme];
  return <span className="swatch" aria-hidden="true">
    <i style={{ background: a }}/><i style={{ background: b }}/><i style={{ background: c }}/>
  </span>;
}

export function PaletteSwitch() {
  useLang();
  const theme = useTheme();
  const poster = usePosterPalette();
  const nameOf = (c: Choice) => (c === POSTER ? t('Poster') : THEME_NAME[c]);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key); };
  }, [open]);

  return <div className="palette-switch" ref={root}>
    <button ref={button} type="button" className="palette-button" aria-haspopup="menu" aria-expanded={open}
      aria-label={`${t('Palette')}: ${nameOf(theme)}`} onClick={() => setOpen(o => !o)}>
      <Palette size={15} aria-hidden="true"/><Dots theme={theme} poster={poster}/>
    </button>
    {open && <div className="palette-menu" role="menu" aria-label={t('Palette')}>
      {([...(poster ? [POSTER] : []), ...THEMES] as Choice[]).map(th => <button key={th} type="button" role="menuitemradio" aria-checked={th === theme} className={th === theme ? 'on' : ''}
        onClick={() => { setTheme(th); setOpen(false); button.current?.focus(); }}>
        <Dots theme={th} poster={poster}/><span>{nameOf(th)}</span><Check size={15} className="ck" aria-hidden="true"/>
      </button>)}
    </div>}
  </div>;
}
