import { useEffect, useState } from 'react';
import { t } from './i18n';
import { rich } from './i18nReact';
import { X } from 'lucide-react';
import type { CSSProperties } from 'react';

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
};

const cardStyle: CSSProperties = {
  position: 'fixed',
  zIndex: 50,
  right: 16,
  bottom: 'calc(env(safe-area-inset-bottom, 0px) + 82px)',
  width: 'min(340px, calc(100vw - 32px))',
  padding: 15,
  border: '1px solid var(--edge)',
  borderRadius: 'var(--r-menu)',
  background: 'var(--panel-raised)',
  color: 'var(--bone)',
  boxShadow: '0 12px 36px var(--shadow-c)',
  fontFamily: "'Space Grotesk', sans-serif",
};
const buttonStyle: React.CSSProperties = {
  minHeight: 40,
  padding: '0 14px',
  border: '1px solid var(--accent)',
  borderRadius: 'var(--r-btn)',
  background: 'var(--accent)',
  color: 'var(--on-accent)',
  font: '700 10px "IBM Plex Mono", monospace',
  letterSpacing: '.06em',
  textTransform: 'uppercase',
  cursor: 'pointer',
};

const DISMISSED_KEY = 'livewire-install-prompt-dismissed';

export default function InstallPrompt() {
  const [dismissed, setDismissed] = useState(() => {
    try { return window.localStorage.getItem(DISMISSED_KEY) === '1'; } catch { return false; }
  });
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);
  const [isFirefox, setIsFirefox] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)').matches
      || (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
    setInstalled(standalone);
    setIsAndroid(/Android/i.test(window.navigator.userAgent));
    setIsFirefox(/Firefox\//i.test(window.navigator.userAgent));

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPromptEvent(null);
      setShowHelp(false);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = async () => {
    if (!promptEvent) {
      setShowHelp(value => !value);
      return;
    }
    setBusy(true);
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice.outcome === 'accepted') setPromptEvent(null);
    } finally {
      setBusy(false);
    }
  };

  if (installed || dismissed || (!isAndroid && !promptEvent)) return null;

  const dismiss = () => {
    try { window.localStorage.setItem(DISMISSED_KEY, '1'); } catch { /* storage may be unavailable */ }
    setDismissed(true);
  };

  return (
    <aside style={cardStyle} aria-label={t('Install LIVEWIRE')}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
        <img src="/icon-512.svg" alt="" width="38" height="38" style={{ flex: '0 0 auto', borderRadius: 9 }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ color: 'var(--accent-text)', font: '700 9px "IBM Plex Mono", monospace', letterSpacing: '.1em' }}>{t('TAKE IT OFF THE BROWSER')}</div>
          <div style={{ marginTop: 3, fontSize: 14, fontWeight: 700 }}>{t('Install LIVEWIRE')}</div>
        </div>
        <div style={{ display: 'flex', gap: 4, flex: '0 0 auto' }}>
          <button type="button" onClick={() => setShowHelp(value => !value)} aria-label={t('Installation help')} style={{ border: 0, background: 'transparent', color: 'var(--muted)', fontSize: 18, cursor: 'pointer' }}>⋯</button>
          <button type="button" onClick={dismiss} aria-label={t('Dismiss installation prompt')} title={t("Don't show this again")} style={{ border: 0, background: 'transparent', color: 'var(--muted)', cursor: 'pointer', padding: 4 }}><X size={16}/></button>
        </div>
      </div>
      <button type="button" onClick={() => void install()} disabled={busy} style={{ ...buttonStyle, width: '100%', marginTop: 12, opacity: busy ? .6 : 1 }}>
        {busy ? t('OPENING INSTALL…') : promptEvent ? t('INSTALL APP') : isFirefox ? t('FIREFOX INSTALL STEPS') : t('HOW TO INSTALL')}
      </button>
      {showHelp && (
        <p style={{ margin: '11px 0 0', color: 'var(--bone-dim)', fontSize: 11, lineHeight: 1.55 }}>
          {isFirefox
            ? rich('Open the ⋮ menu and choose **Install**.', undefined, x => <strong style={{ color: 'var(--bone)' }}>{x}</strong>)
            : rich('Open the ⋮ menu and choose **Install app**.', undefined, x => <strong style={{ color: 'var(--bone)' }}>{x}</strong>)}
        </p>
      )}
    </aside>
  );
}
