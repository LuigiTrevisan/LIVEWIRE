import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { t } from './i18n';
import { useDialogLayer } from './components';

const FORMATS = ['ean_13', 'upc_a', 'ean_8', 'upc_e'];
interface NativeDetector { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> }

/** Accepts only what looks like a product barcode (EAN-13, UPC-A, EAN-8, UPC-E). */
export const looksLikeBarcode = (v: string) => /^\d{8}$|^\d{12,13}$/.test(v);

/** Full-screen camera scanner. Uses the browser's own barcode reader when it has one, and a bundled reader otherwise. */
export function BarcodeScanner({ onDetect, onClose }: { onDetect: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const isTop = useDialogLayer();
  const [error, setError] = useState('');
  const live = useRef({ onDetect, onClose });
  live.current = { onDetect, onClose };

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | undefined;
    let stopReader: (() => void) | undefined;
    const done = (code: string) => { if (stopped) return; stopped = true; live.current.onDetect(code); };

    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && isTop()) { e.preventDefault(); live.current.onClose(); } };
    document.addEventListener('keydown', onKey, true);

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setError(t('This browser cannot open the camera here. Type the barcode instead.')); return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
      } catch (e) {
        const denied = e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
        setError(denied ? t('Camera access is blocked. Allow it in the browser settings, or type the barcode.') : t('Could not open the camera. Type the barcode instead.'));
        return;
      }
      if (stopped) { stream.getTracks().forEach(tr => tr.stop()); return; }
      const el = video.current;
      if (!el) return;
      el.srcObject = stream;
      el.setAttribute('playsinline', 'true');
      await el.play().catch(() => undefined);

      const Native = (globalThis as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => NativeDetector }).BarcodeDetector;
      if (Native) {
        const detector = new Native({ formats: FORMATS });
        const timer = window.setInterval(async () => {
          if (stopped || el.readyState < 2) return;
          try { const hit = (await detector.detect(el)).map(h => h.rawValue).find(looksLikeBarcode); if (hit) done(hit); } catch { /* try the next frame */ }
        }, 250);
        stopReader = () => window.clearInterval(timer);
      } else {
        // Safari and Firefox have no built-in reader. The fallback is only downloaded when it is needed.
        const { BrowserMultiFormatReader } = await import('@zxing/browser');
        const { BarcodeFormat, DecodeHintType } = await import('@zxing/library');
        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.UPC_A, BarcodeFormat.EAN_8, BarcodeFormat.UPC_E]);
        hints.set(DecodeHintType.TRY_HARDER, true);
        const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 200 });
        const controls = await reader.decodeFromVideoElement(el, result => { const v = result?.getText(); if (v && looksLikeBarcode(v)) done(v); });
        stopReader = () => controls.stop();
      }
    })().catch(() => { if (!stopped) setError(t('Could not open the camera. Type the barcode instead.')); });

    return () => {
      stopped = true;
      document.removeEventListener('keydown', onKey, true);
      stopReader?.();
      stream?.getTracks().forEach(tr => tr.stop());
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return <div className="scanner" role="dialog" aria-modal="true" aria-label={t('Scan a barcode')}>
    <div className="scanner-top">
      <strong>{t('Scan a barcode')}</strong>
      <button type="button" className="icon-button" onClick={onClose} aria-label={t('Close scanner')}><X size={18}/></button>
    </div>
    <div className="scanner-view">
      <video ref={video} muted playsInline/>
      {!error && <div className="scanner-frame" aria-hidden="true"><span/></div>}
      {error && <p className="scanner-error" role="alert">{error}</p>}
    </div>
    <p className="scanner-hint">{t('Point the camera at the barcode on the back of the CD case.')}</p>
  </div>;
}
