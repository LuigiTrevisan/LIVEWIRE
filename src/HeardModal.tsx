import { useState } from 'react';
import { Check } from 'lucide-react';
import { t } from './i18n';
import type { Album, AlbumStatus } from './types';
import { Modal } from './components';
import { Cover } from './MusicPage';

export type HeardNext = Extract<AlbumStatus, 'heard' | 'buy' | 'owned'>;

/** After listening: a rating, then where the album goes next. */
export function HeardModal({ album, onClose, onSubmit, busy }: {
  album: Album;
  onClose: () => void;
  onSubmit: (rating: string, next: HeardNext) => Promise<void>;
  busy: boolean;
}) {
  const [rating, setRating] = useState(album.rating != null ? String(album.rating) : '');
  const [next, setNext] = useState<HeardNext>('heard');
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const r = Number(rating.replace(',', '.'));
    if (rating.trim() && (!Number.isFinite(r) || r < 1 || r > 10)) { setError(t('Rating must be between 1 and 10.')); return; }
    try { await onSubmit(rating.trim(), next); }
    catch (err) { setError(err instanceof Error ? err.message : t('Operation failed')); }
  };

  const choices: { value: HeardNext; label: string; hint: string }[] = [
    { value: 'heard', label: t('Keep it in Heard'), hint: t('Not buying it. It stays in your Heard list with its rating.') },
    { value: 'buy', label: t('Add to my buying list'), hint: t('You liked it enough to want the CD.') },
    { value: 'owned', label: t('I own it'), hint: t('Move it to your collection.') },
  ];

  return <Modal title={t('I heard it')} kicker={t('THE MUSIC')} onClose={onClose}>
    <form className="modal-form" onSubmit={e => { void submit(e); }} noValidate>
      <h2 className="modal-title">{t('I heard it')}</h2>
      <div className="heard-album">
        <Cover album={album} size={64}/>
        <span><strong>{album.title}</strong><small>{[album.artist, album.year].filter(Boolean).join(' · ')}</small></span>
      </div>

      <div className="form-label">{t('YOUR RATING (1–10)')}
        <div className="rating-picks" role="group" aria-label={t('Quick rating')}>
          {Array.from({ length: 10 }, (_, i) => String(i + 1)).map(n => <button type="button" key={n} className={rating === n ? 'chosen' : ''} aria-pressed={rating === n} onClick={() => setRating(rating === n ? '' : n)}>{n}</button>)}
        </div>
        <input value={rating} onChange={e => setRating(e.target.value)} inputMode="decimal" placeholder={t('or type one, like 8.5')} aria-label={t('Rating')} autoFocus/>
      </div>

      <div className="form-label">{t('WHAT NEXT?')}</div>
      <div className="next-choices" role="radiogroup" aria-label={t('What next?')}>
        {choices.map(c => <label key={c.value} className={next === c.value ? 'chosen' : ''}>
          <input type="radio" name="heard-next" checked={next === c.value} onChange={() => setNext(c.value)}/>
          <span><strong>{c.label}</strong><small>{c.hint}</small></span>
        </label>)}
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="primary-button full" type="submit" disabled={busy}>{busy ? t('Saving…') : <><Check size={16}/> {t('SAVE')}</>}</button>
    </form>
  </Modal>;
}
