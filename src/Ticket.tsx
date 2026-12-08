import { useMemo, type CSSProperties } from 'react';
import type { ShowPalette } from './types';
import { t, tn } from './i18n';
import { dateParts, daysBetween, weekdayShort } from './format';

function bars(seed: string): { x: number; w: number }[] {
  let h = 7;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) | 0;
  const next = () => { h |= 0; h = (h + 0x6d2b79f5) | 0; let x = Math.imul(h ^ (h >>> 15), 1 | h); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  const out: { x: number; w: number }[] = [];
  let x = 0;
  while (x < 76) { const w = 1 + Math.floor(next() * 3.2); out.push({ x, w }); x += w + 1 + Math.floor(next() * 2.4); }
  return out;
}

export function Ticket({ id, date, now, top, withNames, venue, hot, hint, palette, onOpen }: {
  id: string;
  date?: string | null;
  now: string;
  top: string[];
  withNames?: string[];
  venue: string;
  hot?: boolean;
  hint?: string;
  /** Colours from the show's poster; without one the ticket keeps the app's own colours. */
  palette?: ShowPalette | null;
  onOpen: () => void;
}) {
  const code = useMemo(() => bars(id), [id]);
  const days = date ? daysBetween(date, now) : null;
  const counting = hot && days != null && days >= 0;
  const parts = date ? dateParts(date) : null;

  const stub = counting
    ? days === 0 ? <><b className="d word">{t('Tonight')}</b></>
      : <><span className="m">{t('in')}</span><b className="d">{days}</b><span className="w">{tn(days!, 'day', 'days')}</span></>
    : parts
      ? <><span className="m">{parts.month}</span><b className="d">{parts.day}</b><span className="w">{weekdayShort(date!)}</span></>
      : <><b className="d">?</b><span className="w">{hint ?? t('No date yet')}</span></>;

  return <div className="tixw">
    <button type="button" className={`tix${counting ? ' soon' : ''}${palette ? ' tinted' : ''}`} onClick={onOpen}
      style={palette ? { '--tk-accent': palette.accent, '--tk-on': palette.on, '--tk-deep': palette.deep, '--tk-second': palette.second } as CSSProperties : undefined}>
      <span className="tix-main">
        <small className="tix-date">{parts ? `${weekdayShort(date!)} · ${parts.day} ${parts.month} ${parts.year}` : t('Date to confirm')}</small>
        <span className="bill">
          {top.length > 1
            ? top.map(n => <span key={n} className="co">{n}</span>)
            : <span className="one">{top[0]}</span>}
          {!!withNames?.length && <span className="with"><em>{t('With')}</em>{withNames.join(' · ')}</span>}
        </span>
        <small className="tix-venue">{venue}</small>
      </span>
      <span className="tix-stub">
        <span className="tix-when">{stub}</span>
        {parts && <svg className="bar" viewBox="0 0 76 30" preserveAspectRatio="none" aria-hidden="true">
          {code.map(b => <rect key={b.x} x={b.x} y={0} width={b.w} height={30}/>)}
        </svg>}
      </span>
    </button>
  </div>;
}
