import { useEffect, useRef, useState } from 'react';
import { Check, Palette } from 'lucide-react';
import { t } from './i18n';
import { useLang } from './i18nReact';
import { setTheme, THEMES, THEME_NAME, THEME_SWATCH, type Theme } from './themes';
import { useTheme } from './themesReact';

function Dots({ theme }: { theme: Theme }) {
  const [a, b, c] = THEME_SWATCH[theme];
  return <span className="swatch" aria-hidden="true">
    <i style={{ background: a }}/><i style={{ background: b }}/><i style={{ background: c }}/>
  </span>;
}

export function PaletteSwitch() {
  useLang();
  const theme = useTheme();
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
      aria-label={`${t('Palette')}: ${THEME_NAME[theme]}`} onClick={() => setOpen(o => !o)}>
      <Palette size={15} aria-hidden="true"/><Dots theme={theme}/>
    </button>
    {open && <div className="palette-menu" role="menu" aria-label={t('Palette')}>
      {THEMES.map(th => <button key={th} type="button" role="menuitemradio" aria-checked={th === theme} className={th === theme ? 'on' : ''}
        onClick={() => { setTheme(th); setOpen(false); button.current?.focus(); }}>
        <Dots theme={th}/><span>{THEME_NAME[th]}</span><Check size={15} className="ck" aria-hidden="true"/>
      </button>)}
    </div>}
  </div>;
}
