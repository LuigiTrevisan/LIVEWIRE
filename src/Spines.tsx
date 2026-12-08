import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ChevronLeft, ChevronRight, Info, RotateCw, X } from 'lucide-react';
import { t } from './i18n';
import type { Album, ShowPalette } from './types';
import { albumCover, albumCoverLarge } from './music';
import { useCoverPalette } from './coverColors';
import { contrast, onColour } from './posterPalette';
import { useDialogLayer } from './components';
import type { AlbumArtLinks, Crop } from './caa';
import { discFits, fitBack, useAspect } from './artFit';

export type AlbumArt = AlbumArtLinks;

/** Shows only a horizontal slice of a picture, stretched to fill its box. */
export function artStyle(url: string, crop?: Crop): CSSProperties {
  if (!crop) return { backgroundImage: `url("${url}")` };
  const w = crop[1] - crop[0];
  return { backgroundImage: `url("${url}")`, backgroundSize: `${100 / w}% 100%`, backgroundPosition: `${(crop[0] / (1 - w)) * 100}% 0` };
}

const hash = (s: string) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };

/** Spine colours: the cover's own colours, with a different pick for each album so the shelf is not one tone. */
export function spineColours(p: ShowPalette, seed: string): { bg: string; fg: string; band: string } {
  const pool = [p.deep, p.accent, ...(p.swatches ?? []).slice(0, 5)];
  const bg = pool[hash(seed) % pool.length];
  const fg = onColour(bg);
  const band = pool.filter(c => contrast(c, bg) >= 1.8)[hash(seed + 'b') % Math.max(1, pool.filter(c => contrast(c, bg) >= 1.8).length)] ?? fg;
  return { bg, fg, band };
}

/**
 * Artist and title on a spine. Both are as large as the spine allows: they shrink together until they fit, and are
 * cut with "…" only when even the smallest size is not enough.
 */
const SIZES = { artist: [9, 6.5], title: [14, 9.5] } as const;
function SpineText({ album, big = false }: { album: Album; big?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const [artist, title] = Array.from(root.children) as HTMLElement[];
    const scale = big ? 1.25 : 1;
    const apply = (f: number) => {
      artist.style.fontSize = `${Math.max(SIZES.artist[1] * scale, SIZES.artist[0] * scale * f)}px`;
      title.style.fontSize = `${Math.max(SIZES.title[1] * scale, SIZES.title[0] * scale * f)}px`;
    };
    const overflows = () => [artist, title].some(el => el.scrollHeight > el.clientHeight + 0.5) || root.scrollHeight > root.clientHeight + 0.5;
    const fit = () => {
      let f = 1;
      apply(f);
      while (overflows() && f > 0.5) { f -= 0.04; apply(f); }
    };
    fit();
    void document.fonts?.ready.then(fit);
  }, [album.artist, album.title, big]);
  return <span className="sp-text" ref={ref}><b>{album.artist}</b><em>{album.title}</em></span>;
}

function SpineFace({ album, palette }: { album: Album; palette: ShowPalette }) {
  const c = spineColours(palette, album.id);
  return <span className="sp-face" style={{ '--sp-bg': c.bg, '--sp-fg': c.fg, '--sp-band': c.band } as CSSProperties} aria-hidden="true">
    <i className="sp-top"/>
    <SpineText album={album}/>
    {album.year != null && <small className="sp-year">{String(album.year).slice(-2)}</small>}
  </span>;
}

function Spine({ album, onOpen }: { album: Album; onOpen: () => void }) {
  const palette = useCoverPalette(albumCover(album), album.artist + album.title);
  const w = 28 + (hash(album.id) % 3) * 2;
  return <li><button type="button" className="spine" style={{ width: w }} onClick={onOpen} aria-label={t('Open {name}', { name: `${album.artist} — ${album.title}` })}>
    <SpineFace album={album} palette={palette}/>
  </button></li>;
}

export function Shelf({ albums, onPull }: { albums: Album[]; onPull: (a: Album) => void }) {
  return <ul className="shelf">{albums.map(a => <Spine key={a.id} album={a} onOpen={() => onPull(a)}/>)}</ul>;
}

/* ------------------------------------------------------------------ viewer */

type Mode = 'case' | 'disc';

export function CdViewer({ albums, startId, art, loaded, looking, onLookup, onDetails, onClose }: {
  albums: Album[];
  startId: string;
  art: Record<string, AlbumArt & { checked?: number }>;
  loaded: boolean;
  looking: string | null;
  onLookup: (album: Album) => Promise<void>;
  onDetails: (a: Album) => void;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(() => Math.max(0, albums.findIndex(a => a.id === startId)));
  const [mode, setMode] = useState<Mode>('case');
  const isTop = useDialogLayer();
  const closeRef = useRef<HTMLButtonElement>(null);
  const safe = Math.min(index, Math.max(0, albums.length - 1));
  const album = albums[safe];
  const go = (d: number) => { if (albums.length > 1) setIndex((safe + d + albums.length) % albums.length); };
  const live = useRef({ go, onClose });
  live.current = { go, onClose };

  useEffect(() => { if (!albums.length) onClose(); }, [albums.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (!isTop()) return;
      if (e.key === 'Escape') { e.preventDefault(); live.current.onClose(); }
      else if (e.key === 'ArrowLeft') live.current.go(-1);
      else if (e.key === 'ArrowRight') live.current.go(1);
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; previous?.focus?.({ preventScroll: true }); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const known = album ? art[album.id] : undefined;
  useEffect(() => {
    if (!album || !loaded || !album.mbid || known?.checked) return;
    void onLookup(album).catch(() => undefined);
  }, [album?.id, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!album) return null;
  const mine = known;
  return <div className="cdv" role="dialog" aria-modal="true" aria-label={`${album.artist} — ${album.title}`}>
    <div className="cdv-top">
      <div className="cdv-title"><b>{album.title}</b><small>{[album.artist, album.year].filter(Boolean).join(' · ')}</small></div>
      <button ref={closeRef} type="button" className="icon-button" aria-label={t('Close')} onClick={onClose}><X size={18}/></button>
    </div>
    <div className="cdv-stage">
      {albums.length > 1 && <button type="button" className="cdv-nav prev" aria-label={t('Previous album')} onClick={() => go(-1)}><ChevronLeft size={22}/></button>}
      <Scene key={album.id} album={album} art={mine} mode={mode} looking={looking === album.id}/>
      {albums.length > 1 && <button type="button" className="cdv-nav next" aria-label={t('Next album')} onClick={() => go(1)}><ChevronRight size={22}/></button>}
    </div>
    <div className="cdv-bar">
      <span className="cdv-tabs" role="group" aria-label={t('View')}>
        <button type="button" className={mode === 'case' ? 'chosen' : ''} aria-pressed={mode === 'case'} onClick={() => setMode('case')}>{t('Case')}</button>
        <button type="button" className={mode === 'disc' ? 'chosen' : ''} aria-pressed={mode === 'disc'} onClick={() => setMode('disc')}>{t('Disc')}</button>
      </span>
      <button type="button" className="ghost-button" onClick={() => onDetails(album)}><Info size={14}/> {t('Details')}</button>
    </div>
  </div>;
}

function useDrag(initial: { x: number; y: number }, limits: { y: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const rot = useRef({ ...initial });
  const last = useRef<{ x: number; y: number } | null>(null);
  const paint = () => { const el = ref.current; if (el) { el.style.setProperty('--ry', `${rot.current.x}deg`); el.style.setProperty('--rx', `${rot.current.y}deg`); } };
  useEffect(paint); // eslint-disable-line react-hooks/exhaustive-deps
  const bind = {
    onPointerDown: (e: React.PointerEvent) => { last.current = { x: e.clientX, y: e.clientY }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); ref.current?.classList.remove('easing'); },
    onPointerMove: (e: React.PointerEvent) => {
      if (!last.current) return;
      rot.current.x += (e.clientX - last.current.x) * 0.6;
      rot.current.y = Math.max(-limits.y, Math.min(limits.y, rot.current.y - (e.clientY - last.current.y) * 0.35));
      last.current = { x: e.clientX, y: e.clientY };
      paint();
    },
    onPointerUp: () => { last.current = null; },
    onPointerCancel: () => { last.current = null; },
  };
  const turnTo = (x: number, y = rot.current.y) => { ref.current?.classList.add('easing'); rot.current = { x, y }; paint(); };
  return { ref, bind, rot, turnTo };
}

function Scene({ album, art, mode, looking }: { album: Album; art?: AlbumArt; mode: Mode; looking: boolean }) {
  const small = albumCover(album);
  const big = albumCoverLarge(album);
  const palette = useCoverPalette(small, album.artist + album.title);
  const colours = spineColours(palette, album.id);
  const caseDrag = useDrag({ x: -24, y: 8 }, { y: 30 });
  const discDrag = useDrag({ x: 0, y: 50 }, { y: 80 });
  const backAspect = useAspect(art?.back);
  const backFit = art?.back ? fitBack(backAspect, art.backCrop) : null;
  const discAspect = useAspect(art?.disc);
  const realDisc = !!art?.disc && discFits(discAspect);
  const backLoading = !!art?.back && backAspect === undefined;
  const flip = () => caseDrag.turnTo(Math.round(caseDrag.rot.current.x / 180) * 180 + 180, 8);
  const [spinning, setSpinning] = useState(true);
  const style = { '--cv-a': palette.accent, '--cv-d': palette.deep } as CSSProperties;

  return <div className="cdv-scene" style={style}>
    {mode === 'case'
      ? <>
        <div className="case-wrap" {...caseDrag.bind}>
          <div className="case3d" ref={caseDrag.ref}>
            <div className="cf front">{big ? <img src={big} alt="" draggable={false}/> : <span className="cf-blank" style={{ background: palette.deep, color: onColour(palette.deep) }}>{album.title}</span>}<i className="gloss"/></div>
            <div className="cf back">
              {art?.back && backFit
                ? <span className="cf-art" style={artStyle(art.back, backFit.crop)}/>
                : <BackFallback album={album} palette={palette} src={big}/>}
              <i className="gloss"/>
            </div>
            <div className="cf side left"><SideSpine album={album} colours={colours}/></div>
            <div className="cf side right"/>
            <div className="cf cap top"/><div className="cf cap bottom"/>
          </div>
          <span className="case-shadow"/>
        </div>
        <div className="cdv-hint">
          <button type="button" className="ghost-button" onClick={flip}><RotateCw size={14}/> {t('Flip')}</button>
          <small>{art?.back && backFit ? t('Back cover from the Cover Art Archive') : backLoading || looking ? t('Looking for the real back cover…') : art?.back ? t('The back cover on file did not look right, so this one is drawn') : t('Back cover not on file')}</small>
        </div>
      </>
      : <>
        <div className="disc-wrap" {...discDrag.bind}>
          <div className="disc3d" ref={discDrag.ref}>
            <div className={`disc${spinning ? ' spin' : ''}`}>
              <div className="dface top">
                <span className={`disc-face${realDisc ? ' real' : ''}`} style={realDisc ? { backgroundImage: `url("${art!.disc}")` } : big ? { backgroundImage: `url("${big}")` } : { background: palette.deep }}/>
                {!realDisc && <span className="disc-ring"/>}
                <span className="disc-shine"/>
              </div>
              <div className={`dface under${realDisc ? ' real' : ''}`} aria-hidden="true">
                <span className="disc-mirror"/><span className="disc-grooves"/><span className="disc-hub"/><span className="disc-shine"/>
              </div>
            </div>
          </div>
        </div>
        <div className="cdv-hint">
          <button type="button" className="ghost-button" onClick={() => setSpinning(s => !s)}>{spinning ? t('Stop') : t('Spin')}</button>
          <small>{realDisc ? t('Disc from the Cover Art Archive') : looking ? t('Looking for the real disc…') : t('Disc is drawn from the cover')}</small>
        </div>
      </>}
  </div>;
}

function SideSpine({ album, colours }: { album: Album; colours: { bg: string; fg: string; band: string } }) {
  return <span className="sp-face side" style={{ '--sp-bg': colours.bg, '--sp-fg': colours.fg, '--sp-band': colours.band } as CSSProperties}>
    <i className="sp-top"/>
    <SpineText album={album} big/>
    {album.year != null && <small className="sp-year">{String(album.year).slice(-2)}</small>}
  </span>;
}

function BackFallback({ album, palette, src }: { album: Album; palette: ShowPalette; src: string | null }) {
  const bg = useMemo(() => palette.deep, [palette]);
  return <span className="back-gen" style={{ background: bg, color: onColour(bg) }}>
    {src && <span className="back-bleed" style={{ backgroundImage: `url("${src}")` }}/>}
    <span className="back-copy">
      <b>{album.artist}</b>
      <em>{album.title}</em>
    </span>
    <small>{[album.label, album.year, album.barcode].filter(Boolean).join(' · ')}</small>
  </span>;
}
