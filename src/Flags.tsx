import { useId } from 'react';
import type { Lang } from './i18n';

/** Small drawn flags: a Union Jack and the Brazilian flag, in one 3:2 frame with a soft gloss. */
export function Flag({ lang, size = 24 }: { lang: Lang; size?: number }) {
  const id = useId();
  return <svg className="flag" width={size} height={Math.round(size * 2 / 3)} viewBox="0 0 60 40" aria-hidden="true" focusable="false">
    <defs>
      <clipPath id={`${id}r`}><rect width="60" height="40" rx="5"/></clipPath>
      <clipPath id={`${id}x`}><path d="M30,15 h30 v15 z v15 h-30 z h-30 v-15 z v-15 h30 z" transform="scale(1,1.3333)"/></clipPath>
      <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#fff" stopOpacity=".28"/><stop offset=".5" stopColor="#fff" stopOpacity="0"/><stop offset="1" stopColor="#000" stopOpacity=".22"/>
      </linearGradient>
    </defs>
    <g clipPath={`url(#${id}r)`}>
      {lang === 'en' ? <g transform="scale(1,1.3333)">
        <rect width="60" height="30" fill="#012169"/>
        <path d="M0,0 L60,30 M60,0 L0,30" stroke="#fff" strokeWidth="6"/>
        <path d="M0,0 L60,30 M60,0 L0,30" stroke="#C8102E" strokeWidth="4" clipPath={`url(#${id}x)`}/>
        <path d="M30,0 v30 M0,15 h60" stroke="#fff" strokeWidth="10"/>
        <path d="M30,0 v30 M0,15 h60" stroke="#C8102E" strokeWidth="6"/>
      </g> : <>
        <rect width="60" height="40" fill="#009C3B"/>
        <path d="M30,4 L56,20 L30,36 L4,20 Z" fill="#FFDF00"/>
        <circle cx="30" cy="20" r="9.5" fill="#002776"/>
        <path d="M21,18.2 Q30,14.6 39,22.4" stroke="#fff" strokeWidth="2.2" fill="none"/>
      </>}
      <rect width="60" height="40" fill={`url(#${id}g)`}/>
    </g>
    <rect x=".5" y=".5" width="59" height="39" rx="4.5" fill="none" stroke="#000" strokeOpacity=".45"/>
  </svg>;
}
