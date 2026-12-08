import { useEffect, useMemo, useRef, useState } from 'react';
import { Disc3, X } from 'lucide-react';
import { t } from './i18n';
import type { Album } from './types';
import { albumCover } from './music';
import { ALBUM_STATUS_LABEL } from './MusicLabels';
import { ROLL_SHELVES, drawFortunes, poolOf, spellOut, type RollShelf } from './roll';

/* The paper is a square of half-size S. Each flap is one quadrant; opening moves its inner edges away from the middle. */
const S = 84, GAP = 34, WIDE = 50;
const SIGNS: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
const FLAP_COLOURS = ['#d9573f', '#e9ab2c', '#3d9588', '#7468c4'];
const TRIANGLE_COLOURS = ['#f4dfb0', '#f1c9b6', '#cfe3c8', '#cfd6ee'];
// A hand-cut look: every corner is a little off, always the same little.
const JIT = [[1.3, -.9], [-1.1, 1.4], [.8, 1.2], [-1.4, -.7], [1.5, .6], [-.7, -1.5], [1.1, 1.0], [-1.2, .9]];

type View = { hx: number; vy: number; f: number };
type Stage = 'shelf' | 'counting' | 'pick1' | 'pick2' | 'fortune' | 'empty';

const nap = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Eases the paper towards wherever it should be, one frame at a time, and rests once it gets there. */
function useFold() {
  const target = useRef<View>({ hx: 0, vy: 0, f: 0 });
  const [view, setView] = useState<View>(target.current);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      setView(cur => {
        const to = target.current, k = calm() ? 1 : 0.22;
        const next = { hx: cur.hx + (to.hx - cur.hx) * k, vy: cur.vy + (to.vy - cur.vy) * k, f: cur.f + (to.f - cur.f) * k };
        const same = Math.abs(next.hx - cur.hx) + Math.abs(next.vy - cur.vy) + Math.abs(next.f - cur.f) < 0.002;
        return same ? cur : next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return { view, target };
}

function flapPoints(sx: number, sy: number, v: View, k: number) {
  const ix = v.hx * GAP + v.f * WIDE, iy = v.vy * GAP + v.f * WIDE;
  const j = (n: number) => JIT[(k * 2 + n) % JIT.length];
  const pts: [number, number][] = [[sx * S, sy * S], [sx * ix, sy * S], [sx * ix, sy * iy], [sx * S, sy * iy]];
  return pts.map(([x, y], n) => [x + j(n)[0], y + j(n)[1]] as [number, number]);
}
const str = (p: [number, number][]) => p.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

const MID: [number, number][] = [[0, -S], [S, 0], [0, S], [-S, 0]];
const CORNER: [number, number][] = [[-S, -S], [S, -S], [S, S], [-S, S]];
/** The eight triangles inside, numbered 1 to 8 clockwise from the top left. */
const TRIANGLES = Array.from({ length: 8 }, (_, i) => {
  const a = i % 2 === 0 ? CORNER[i / 2] : MID[(i - 1) / 2];
  const b = i % 2 === 0 ? MID[i / 2] : CORNER[((i - 1) / 2 + 1) % 4];
  const mid: [number, number] = [(a[0] + b[0]) / 3, (a[1] + b[1]) / 3];
  return { n: i + 1, pts: `0,0 ${a[0]},${a[1]} ${b[0]},${b[1]}`, at: mid };
});

function Doodle({ shelf }: { shelf: RollShelf }) {
  const p = { fill: 'none', stroke: '#241a12', strokeWidth: 1.7, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  if (shelf === 'owned') return <g {...p}><circle r="7.5"/><circle r="2"/></g>;
  if (shelf === 'listen') return <g {...p}><path d="M-4 -6 L6 0 L-4 6 Z"/></g>;
  if (shelf === 'heard') return <g {...p}><path d="M-7 0 L-2 5 L7 -6"/></g>;
  return <g {...p}><path d="M0 -8 L2.3 -2.6 L8 -2.2 L3.6 1.6 L5 7.4 L0 4.3 L-5 7.4 L-3.6 1.6 L-8 -2.2 L-2.3 -2.6 Z"/></g>;
}

export function Roll({ albums, onClose, onOpen }: { albums: Album[]; onClose: () => void; onOpen: (a: Album) => void }) {
  const { view, target } = useFold();
  const [stage, setStage] = useState<Stage>('shelf');
  const [draws, setDraws] = useState<Album[]>([]);
  const [chosen, setChosen] = useState<number | null>(null);
  const [counting, setCounting] = useState<{ total: number; at: number; letters?: string[] } | null>(null);
  const token = useRef(0);
  const live = useRef({ onClose });
  live.current = { onClose };

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); live.current.onClose(); } };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); token.current++; };
  }, []);

  const pools = useMemo(() => Object.fromEntries(ROLL_SHELVES.map(s => [s, poolOf(albums, s).length])) as Record<RollShelf, number>, [albums]);
  const label = (s: RollShelf) => (s === 'any' ? t('Anything') : ALBUM_STATUS_LABEL[s]);

  /** Opens and shuts the paper `n` times, one way then the other, like counting with your fingers. */
  const beats = async (n: number, letters?: string[]) => {
    const id = ++token.current, q = calm() ? 0.3 : 1;
    for (let i = 0; i < n; i++) {
      if (id !== token.current) return false;
      setCounting({ total: n, at: i + 1, letters });
      const side = i % 2 === 0;
      target.current = { hx: side ? 1 : 0, vy: side ? 0 : 1, f: 0 };
      await nap(260 * q);
      target.current = { hx: 0, vy: 0, f: 0 };
      await nap(230 * q);
    }
    return id === token.current;
  };
  const spread = () => { target.current = { hx: 0, vy: 0, f: 1 }; };

  const pickShelf = async (s: RollShelf) => {
    const pool = poolOf(albums, s);
    if (!pool.length) { setStage('empty'); return; }
    setDraws(drawFortunes(pool, 8));
    setStage('counting');
    const letters = spellOut(label(s));
    if (await beats(letters.length, letters)) { setCounting(null); spread(); setStage('pick1'); }
  };
  const pickNumber = async (k: number) => {
    if (stage === 'pick2') { setChosen(k); setStage('fortune'); return; }
    setStage('counting');
    if (await beats(k)) { setCounting(null); spread(); setStage('pick2'); }
  };
  const again = () => { token.current++; setChosen(null); setCounting(null); setDraws([]); target.current = { hx: 0, vy: 0, f: 0 }; setStage('shelf'); };

  const fortune = stage === 'fortune' && chosen ? draws[chosen - 1] : null;
  const hint = stage === 'shelf' ? t('Pick a flap')
    : stage === 'pick1' ? t('Pick a number')
    : stage === 'pick2' ? t('Pick another number')
    : stage === 'empty' ? t('Nothing in that pile yet. Pick another flap.')
    : '';
  const cover = fortune ? albumCover(fortune) : null;
  const press = (fn: () => void) => ({ role: 'button' as const, tabIndex: 0, onClick: fn, onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } } });

  return <div className="roll" role="dialog" aria-modal="true" aria-label={t('Roll')}>
    <div className="roll-top">
      <div><b>{t('Roll')}</b><small>{t('Let the paper pick what to put on')}</small></div>
      <button type="button" className="roll-close" onClick={onClose} aria-label={t('Close')}><X size={20}/></button>
    </div>

    <svg className="roll-toy" viewBox="-104 -104 208 208" role="group" aria-label={t('A paper fortune-teller')}>
      <defs>
        <filter id="roll-grain" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="4" result="n"/>
          <feColorMatrix in="n" type="matrix" values="0 0 0 0 .3  0 0 0 0 .22  0 0 0 0 .12  0 0 0 .55 -.14"/>
        </filter>
        <clipPath id="roll-sq"><rect x={-S - 2} y={-S - 2} width={S * 2 + 4} height={S * 2 + 4}/></clipPath>
      </defs>
      <ellipse cx="0" cy={S + 12} rx={S * .82} ry="6" fill="rgb(0 0 0 / .35)" filter="blur(3px)"/>

      <g className="roll-inside">
        <rect x={-S} y={-S} width={S * 2} height={S * 2} fill="#f4ecd8"/>
        {TRIANGLES.map(tri => {
          const pickable = stage === 'pick1' || stage === 'pick2';
          const isChosen = chosen === tri.n;
          return <g key={tri.n} className={`roll-tri${pickable ? ' live' : ''}${isChosen ? ' chosen' : ''}${stage === 'fortune' && !isChosen ? ' faded' : ''}`}
            {...(pickable ? { ...press(() => void pickNumber(tri.n)), 'aria-label': String(tri.n) } : { 'aria-hidden': true })}>
            <polygon points={tri.pts} fill={TRIANGLE_COLOURS[tri.n % 4]} stroke="#8a6f4d" strokeWidth=".8" strokeLinejoin="round"/>
            <text x={tri.at[0]} y={tri.at[1]} textAnchor="middle" dominantBaseline="central" className="roll-num">{tri.n}</text>
          </g>;
        })}
      </g>

      <g className="roll-flaps" pointerEvents={stage === 'shelf' || stage === 'empty' ? 'auto' : 'none'}>
        {SIGNS.map(([sx, sy], k) => {
          const shelf = ROLL_SHELVES[k];
          const pts = flapPoints(sx, sy, view, k);
          const empty = pools[shelf] === 0;
          const corner = pts[0], ink = k === 1 ? '#241a12' : '#fffaf0';
          const word = label(shelf);
          const size = Math.min(14, 66 / Math.max(4, word.length) * 1.9);
          const showText = stage === 'shelf' || stage === 'empty';
          return <g key={shelf} className={`roll-flap${empty ? ' dry' : ''}`} {...(showText ? { ...press(() => void pickShelf(shelf)), 'aria-label': `${word} (${pools[shelf]})` } : { 'aria-hidden': true })}>
            <polygon points={str(pts.map(([x, y]) => [x, y + 2.6] as [number, number]))} fill="rgb(0 0 0 / .3)"/>
            <polygon points={str(pts)} fill={FLAP_COLOURS[k]} stroke="rgb(0 0 0 / .35)" strokeWidth=".9" strokeLinejoin="round"/>
            <polygon points={str([corner, pts[1], pts[3]])} fill="rgb(255 255 255 / .13)"/>
            <line x1={corner[0]} y1={corner[1]} x2={pts[2][0]} y2={pts[2][1]} stroke="rgb(0 0 0 / .2)" strokeWidth=".8"/>
            <g transform={`translate(${sx * S * .5} ${sy * S * .5})`} opacity={showText ? 1 : 0} style={{ transition: 'opacity .2s' }}>
              <g transform="translate(0 -13) rotate(-6)" opacity=".9"><Doodle shelf={shelf}/></g>
              <text y="6" textAnchor="middle" className="roll-label" fill={ink} style={{ fontSize: size }}>{word}</text>
              <text y="19" textAnchor="middle" className="roll-count" fill={ink}>{pools[shelf]}</text>
            </g>
          </g>;
        })}
      </g>
      <rect x={-S} y={-S} width={S * 2} height={S * 2} filter="url(#roll-grain)" clipPath="url(#roll-sq)" pointerEvents="none" style={{ mixBlendMode: 'multiply' }}/>
    </svg>

    <div className="roll-say" aria-live="polite">
      {stage === 'counting' && counting
        ? (counting.letters
          ? <span className="roll-letters" aria-label={counting.letters.join('')}>{counting.letters.map((c, i) => <i key={i} className={i < counting.at ? 'on' : ''}>{c}</i>)}</span>
          : <span className="roll-numbers">{Array.from({ length: counting.total }, (_, i) => <i key={i} className={i < counting.at ? 'on' : ''}>{i + 1}</i>)}</span>)
        : <span className="roll-hint">{hint}</span>}
    </div>

    {fortune && <div className="roll-fortune">
      <span className="roll-slip-head">{t('Tonight, put on…')}</span>
      <button type="button" className="roll-card" onClick={() => onOpen(fortune)} aria-label={t('Open {name}', { name: fortune.title })}>
        <span className="roll-cover">{cover ? <img src={cover} alt=""/> : <Disc3 size={30}/>}</span>
        <span className="roll-name"><b>{fortune.title}</b><small>{[fortune.artist, fortune.year].filter(Boolean).join(' · ')}</small></span>
      </button>
      <div className="roll-actions">
        <button type="button" className="ghost-button" onClick={again}>{t('Roll again')}</button>
        <button type="button" className="primary-button" onClick={() => onOpen(fortune)}>{t('Open')}</button>
      </div>
    </div>}
  </div>;
}
