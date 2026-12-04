import { useEffect, useRef, useState } from 'react';
import { Check, Globe } from 'lucide-react';
import { Flag } from './Flags';
import { LANGS, setLang, t, type Lang } from './i18n';
import { useLang } from './i18nReact';

const NAME: Record<Lang, string> = { en: 'English', pt: 'Português' };
const SHORT: Record<Lang, string> = { en: 'EN', pt: 'PT' };

export function LanguageSwitch() {
  const lang = useLang();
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

  return <div className="lang-switch" ref={root}>
    <button ref={button} type="button" className="lang-button" aria-haspopup="menu" aria-expanded={open}
      aria-label={`${t('Language')}: ${NAME[lang]}`} onClick={() => setOpen(o => !o)}>
      <Globe size={15} aria-hidden="true"/><Flag lang={lang} size={20}/><span className="lang-code">{SHORT[lang]}</span>
    </button>
    {open && <div className="lang-menu" role="menu" aria-label={t('Language')}>
      {LANGS.map(l => <button key={l} type="button" role="menuitemradio" aria-checked={l === lang} className={l === lang ? 'on' : ''}
        onClick={() => { setLang(l); setOpen(false); button.current?.focus(); }}>
        <Flag lang={l} size={30}/><span>{NAME[l]}</span>{l === lang && <Check size={15} aria-hidden="true"/>}
      </button>)}
    </div>}
  </div>;
}
