import { useEffect, useRef, useState } from 'react';
import { Minus, Plus, X } from 'lucide-react';
import { t } from './i18n';
import { useDialogLayer } from './components';
import { DEFAULT_OFFSET, leq, levelOf, likeWhat, summarise, doseOf, type LoudnessSummary } from './loudness';

const OFFSET_KEY = 'livewire-mic-offset';
const savedOffset = () => { try { const n = Number(localStorage.getItem(OFFSET_KEY)); return Number.isFinite(n) && n > 60 && n < 160 ? n : DEFAULT_OFFSET; } catch { return DEFAULT_OFFSET; } };
const draftKey = (id: string) => `livewire-meter-${id}`;
interface Draft { a: number[]; z: number[]; at: number }
const readDraft = (id: string): Draft | null => {
  try {
    const d = JSON.parse(localStorage.getItem(draftKey(id)) ?? 'null') as Draft | null;
    return d && Array.isArray(d.a) && Array.isArray(d.z) && Date.now() - d.at < 12 * 3600_000 ? d : null;
  } catch { return null; }
};
const r1 = (n: number) => Math.round(n * 10) / 10;
const likeLabel = (s: string): string => ({
  'A jet taking off nearby': t('A jet taking off nearby'), 'Front row, right by the stacks': t('Front row, right by the stacks'),
  'A loud club show': t('A loud club show'), 'A busy bar with a band': t('A busy bar with a band'), 'Heavy traffic': t('Heavy traffic'),
  'A conversation': t('A conversation'),
} as Record<string, string>)[s] ?? t('Quiet');

type Phase = 'idle' | 'starting' | 'on' | 'denied' | 'unsupported' | 'saving';

/**
 * A sound level meter for the show: the phone's microphone, read about eight times a second, kept as one level per
 * second. The levels are stored without the calibration, so moving the calibration moves the whole show.
 */
export function LoudnessMeter({ eventId, title, onSave, onClose }: { eventId: string; title: string; onSave: (s: LoudnessSummary) => Promise<void>; onClose: () => void }) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [offset, setOffset] = useState(savedOffset);
  const [, tick] = useState(0);
  const [error, setError] = useState('');
  const secA = useRef<number[]>(readDraft(eventId)?.a ?? []);
  const secZ = useRef<number[]>(readDraft(eventId)?.z ?? []);
  const carried = useRef(secA.current.length);
  const stopRef = useRef<() => void>(() => undefined);
  const isTop = useDialogLayer();

  useEffect(() => { try { localStorage.setItem(OFFSET_KEY, String(offset)); } catch { /* fine */ } }, [offset]);
  useEffect(() => () => stopRef.current(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (isTop() && e.key === 'Escape') { e.preventDefault(); onClose(); } };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const keepDraft = () => { try { localStorage.setItem(draftKey(eventId), JSON.stringify({ a: secA.current.map(r1), z: secZ.current.map(r1), at: Date.now() })); } catch { /* storage full: the reading still runs */ } };

  const start = async () => {
    setError('');
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext === 'undefined') { setPhase('unsupported'); return; }
    setPhase('starting');
    let stream: MediaStream;
    try {
      // The phone's own voice processing would flatten a loud room: ask for the raw microphone.
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    } catch { setPhase('denied'); return; }
    const ctx = new AudioContext();
    await ctx.resume().catch(() => undefined);
    const src = ctx.createMediaStreamSource(stream);
    const an = ctx.createAnalyser();
    an.fftSize = 8192;
    an.smoothingTimeConstant = 0;
    src.connect(an);
    const buf = new Float32Array(an.frequencyBinCount);
    let pa = 0, pz = 0, n = 0, last = performance.now(), saved = performance.now();
    const read = window.setInterval(() => {
      an.getFloatFrequencyData(buf);
      const l = levelOf(buf, ctx.sampleRate);
      if (l.z > -110) { pa += 10 ** (l.a / 10); pz += 10 ** (l.z / 10); n++; }
      const now = performance.now();
      if (now - last >= 1000) {
        // A gap (the screen went off and the phone paused the page) is left out rather than filled in.
        if (n) { secA.current.push(10 * Math.log10(pa / n)); secZ.current.push(10 * Math.log10(pz / n)); }
        pa = pz = n = 0; last = now;
        tick(x => x + 1);
        if (now - saved > 15_000) { keepDraft(); saved = now; }
      }
    }, 125);
    let lock: { release: () => Promise<void> } | null = null;
    const wake = async () => { try { lock = await (navigator as Navigator & { wakeLock?: { request: (k: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen') ?? null; } catch { lock = null; } };
    const back = () => { if (document.visibilityState === 'visible') { void ctx.resume(); void wake(); } };
    void wake();
    document.addEventListener('visibilitychange', back);
    stopRef.current = () => {
      window.clearInterval(read);
      document.removeEventListener('visibilitychange', back);
      stream.getTracks().forEach(tr => tr.stop());
      void ctx.close().catch(() => undefined);
      void lock?.release().catch(() => undefined);
      keepDraft();
      stopRef.current = () => undefined;
    };
    setPhase('on');
  };

  const pause = () => { stopRef.current(); setPhase('idle'); };
  const startOver = () => {
    stopRef.current();
    secA.current = []; secZ.current = []; carried.current = 0;
    try { localStorage.removeItem(draftKey(eventId)); } catch { /* fine */ }
    setPhase('idle');
  };
  const save = async () => {
    stopRef.current();
    const s = summarise(secA.current.map(l => l + offset), secZ.current.map(l => l + offset), offset, Date.now());
    if (!s) { setError(t('Measure for at least ten seconds first.')); setPhase('idle'); return; }
    setPhase('saving');
    try {
      await onSave(s);
      try { localStorage.removeItem(draftKey(eventId)); } catch { /* fine */ }
      onClose();
    } catch (err) { setError(err instanceof Error ? err.message : t('Could not save.')); setPhase('idle'); }
  };

  const a = secA.current.map(l => l + offset);
  const z = secZ.current.map(l => l + offset);
  const nowLevel = phase === 'on' && a.length ? a[a.length - 1] : null;
  const avg = leq(a);
  const minutes = a.length / 60;
  const recent = a.slice(-90);
  const heat = (l: number) => (l >= 110 ? 'l4' : l >= 100 ? 'l3' : l >= 85 ? 'l2' : 'l1');
  const dose = Math.round(doseOf(a));

  return <div className="meter" role="dialog" aria-modal="true" aria-label={t('Loudness')}>
    <div className="meter-top">
      <div><small>{t('LOUDNESS')}</small><b>{title}</b></div>
      <button type="button" className="icon-button" aria-label={t('Close')} onClick={onClose}><X size={18}/></button>
    </div>
    <div className="meter-now" aria-live="off">
      <b className={nowLevel != null ? heat(nowLevel) : ''}>{nowLevel != null ? Math.round(nowLevel) : '—'}</b>
      <span>dB(A)</span>
      <small>{nowLevel != null ? likeLabel(likeWhat(nowLevel)) : phase === 'on' ? t('Listening…') : t('Not measuring')}</small>
    </div>
    <div className="meter-graph" aria-hidden="true">
      {recent.map((l, i) => <i key={a.length - recent.length + i} className={heat(l)} style={{ height: `${Math.max(2, Math.min(100, ((l - 60) / 65) * 100))}%` }}/>)}
    </div>
    <dl className="meter-stats">
      <div><dt>{t('Average')}</dt><dd>{avg != null ? `${r1(avg)}` : '—'}<small> dB(A)</small></dd></div>
      <div><dt>{t('Loudest second')}</dt><dd>{a.length ? Math.round(Math.max(...a)) : '—'}<small> dB(A)</small></dd></div>
      <div><dt>{t('With the bass')}</dt><dd>{z.length ? `${r1(leq(z)!)}` : '—'}<small> dB</small></dd></div>
      <div><dt>{t('Over 100 dB')}</dt><dd>{Math.round(a.filter(l => l >= 100).length / 60)}<small> min</small></dd></div>
      <div><dt>{t('Noise dose')}</dt><dd>{dose}<small>%</small></dd></div>
      <div><dt>{t('Measured')}</dt><dd>{Math.floor(minutes)}<small> min</small></dd></div>
    </dl>
    {dose >= 100 && <p className="meter-note">{t('That is more than a full day’s safe dose. Earplugs help.')}</p>}
    <div className="meter-cal">
      <span>{t('Calibration')}</span>
      <button type="button" className="icon-button" aria-label={t('Lower')} onClick={() => setOffset(o => o - 1)}><Minus size={14}/></button>
      <b>{offset}</b>
      <button type="button" className="icon-button" aria-label={t('Higher')} onClick={() => setOffset(o => o + 1)}><Plus size={14}/></button>
      <small>{t('Phones differ by a few dB. If a sound meter nearby shows another number, nudge this until they agree; the whole show moves with it.')}</small>
    </div>
    {carried.current > 0 && phase !== 'on' && <p className="meter-note">{t('Carrying on from the reading kept on this phone ({n} min).', { n: Math.round(carried.current / 60) })}</p>}
    {phase === 'denied' && <p className="meter-note warn">{t('The microphone was not allowed. Allow it for this site in the browser settings, then try again.')}</p>}
    {phase === 'unsupported' && <p className="meter-note warn">{t('This browser cannot read the microphone.')}</p>}
    {error && <p className="meter-note warn">{error}</p>}
    <div className="meter-actions">
      {phase === 'on'
        ? <><button type="button" className="ghost-button" onClick={pause}>{t('Pause')}</button><button type="button" className="primary-button" onClick={() => void save()}>{t('Stop and save')}</button></>
        : <>
          {a.length > 0 && <button type="button" className="plain-link" onClick={startOver}>{t('Start over')}</button>}
          {a.length >= 10 && <button type="button" className="ghost-button" disabled={phase === 'saving'} onClick={() => void save()}>{t('Save')}</button>}
          <button type="button" className="primary-button" disabled={phase === 'starting' || phase === 'saving'} onClick={() => void start()}>{a.length ? t('Carry on measuring') : t('Start measuring')}</button>
        </>}
    </div>
    <small className="meter-foot">{t('Keep LIVEWIRE open with the screen on. Nothing is recorded: only the level, once a second.')}</small>
  </div>;
}

/** A saved reading, as a cell on the show's page. */
export function LoudnessCell({ l }: { l: LoudnessSummary }) {
  const max = Math.max(...l.series, l.leq), min = Math.min(...l.series, l.leq) - 3;
  const pts = l.series.map((v, i) => `${l.series.length > 1 ? (i / (l.series.length - 1)) * 100 : 50},${30 - ((v - min) / Math.max(1, max - min)) * 28}`).join(' ');
  return <div className="detail-cell loud-cell">
    <span>{t('LOUDNESS')}</span>
    <strong>{t('{db} dB(A) on average', { db: l.leq })}</strong>
    <small>{t('Loudest second {peak} · {min} min over 100 dB · noise dose {dose}%', { peak: Math.round(l.peak), min: Math.round(l.over100), dose: l.dose })}</small>
    {l.series.length > 1 && <svg viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true"><polyline points={pts}/></svg>}
  </div>;
}
