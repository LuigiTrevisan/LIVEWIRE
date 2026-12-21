import { useEffect, useRef, useState } from 'react';
import { t } from './i18n';

/* ---------- The amp on standby: while LIVEWIRE starts ---------- */

/**
 * A strip of an amp's front panel: the pilot lamp warms up while the app loads, as valves do on standby, and the
 * switch flips to ON when the data is in. Nothing loops: the lamp only gets warmer.
 */
export function Standby({ on = false }: { on?: boolean }) {
  return <div className={on ? 'standby on' : 'standby'} role="status" aria-label={on ? t('Ready') : t('Loading…')}>
    <div className="amp-panel">
      <span className="amp-lamp" aria-hidden="true"><i/></span>
      <span className="amp-switch" aria-hidden="true">
        <span className="amp-word">{t('STANDBY')}</span>
        <span className="amp-toggle"><i/></span>
        <span className="amp-word">{t('ON')}</span>
      </span>
    </div>
  </div>;
}

/**
 * When to show the amp: not for a load that finishes in a blink (a saved copy), and for a moment after a slow one
 * finishes, so the switch is seen going to ON. Returns null, 'warming' or 'on'.
 */
export function useStandby(loading: boolean): 'warming' | 'on' | null {
  const [state, setState] = useState<'warming' | 'on' | null>(null);
  const shown = useRef(false);
  useEffect(() => {
    if (loading) {
      const late = setTimeout(() => { shown.current = true; setState('warming'); }, 250);
      return () => clearTimeout(late);
    }
    if (!shown.current) return;
    setState('on');
    const off = setTimeout(() => { shown.current = false; setState(null); }, 520);
    return () => clearTimeout(off);
  }, [loading]);
  return state;
}

/* ---------- The jewel case hub: while MusicBrainz is read ---------- */

const TEETH = 12;

/** One tooth of the rosette: a wedge between two circles, with a gap either side. */
const wedge = (i: number) => {
  const step = (Math.PI * 2) / TEETH, gap = 0.12, r1 = 4.2, r2 = 8.6;
  const a0 = i * step - Math.PI / 2 + gap, a1 = (i + 1) * step - Math.PI / 2 - gap;
  const p = (r: number, a: number) => `${(16 + r * Math.cos(a)).toFixed(2)} ${(16 + r * Math.sin(a)).toFixed(2)}`;
  return `M${p(r1, a0)} L${p(r2, a0)} A${r2} ${r2} 0 0 1 ${p(r2, a1)} L${p(r1, a1)} A${r1} ${r1} 0 0 0 ${p(r1, a0)}Z`;
};

/**
 * The tray of a CD case, seen from above: the square tray, the well, and the clear rosette that grips the disc. Its
 * teeth fill as a run goes (with a dozen CDs or fewer, one CD is one tooth); when the run ends, a disc drops onto it.
 */
export function Hub({ done = 0, total = 0, seated = false }: { done?: number; total?: number; seated?: boolean }) {
  const filled = seated ? TEETH : total > 0 ? Math.min(TEETH, Math.floor((done / total) * TEETH)) : 0;
  return <svg className={seated ? 'hub seated' : 'hub'} viewBox="0 0 32 32" width="30" height="30" role="img"
    aria-label={seated ? t('Done') : t('{done} of {total}', { done, total })}>
    <rect className="hub-tray" x=".75" y=".75" width="30.5" height="30.5" rx="2.5"/>
    <circle className="hub-well" cx="16" cy="16" r="13.6"/>
    {Array.from({ length: TEETH }, (_, i) => <path key={i} className={i < filled ? 'hub-tooth on' : 'hub-tooth'} d={wedge(i)}/>)}
    <circle className="hub-hole" cx="16" cy="16" r="2.6"/>
    {seated && <g className="hub-disc">
      <circle cx="16" cy="16" r="13.6"/>
      <circle className="hub-disc-ring" cx="16" cy="16" r="5.4"/>
      <circle className="hub-hole" cx="16" cy="16" r="2.6"/>
    </g>}
  </svg>;
}

/** Keeps a finished run's hub up for a moment, so the disc is seen dropping in. */
export function useSeat(running: boolean): boolean {
  const [seating, setSeating] = useState(false);
  const was = useRef(running);
  useEffect(() => {
    if (was.current && !running) {
      setSeating(true);
      const off = setTimeout(() => setSeating(false), 1400);
      was.current = running;
      return () => clearTimeout(off);
    }
    was.current = running;
  }, [running]);
  return seating && !running;
}
