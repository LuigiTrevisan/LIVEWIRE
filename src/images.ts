import { t } from './i18n';
export interface PreparedImage { width: number; height: number; thumb: Blob }

export const POSTER_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const POSTER_MAX_BYTES = 40 * 1024 * 1024;

/** Read the real size of a poster and make a small preview for the grid. The original is never altered. */
export async function prepareImage(file: File, longSide = 720): Promise<PreparedImage> {
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { throw new Error(t('This image could not be read. Try a JPG, PNG or WebP.')); }
  const { width, height } = bitmap;
  const scale = Math.min(1, longSide / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) { bitmap.close(); throw new Error(t('This browser cannot prepare images.')); }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const thumb = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error(t('Could not make a preview of this image.')))), 'image/webp', 0.82));
  return { width, height, thumb };
}

export function checkPoster(file: File): string | null {
  if (!POSTER_TYPES.includes(file.type)) return t('Posters must be JPG, PNG or WebP images.');
  if (file.size > POSTER_MAX_BYTES) return t('This file is {mb} MB. Posters can be up to 40 MB.', { mb: Math.round(file.size / 1048576) });
  return null;
}

/** A square, centre-cropped cover small enough to keep with the album (about 15 KB). */
export async function coverFromFile(file: File, side = 300): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error(t('This image could not be read. Try a JPG, PNG or WebP.'));
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { throw new Error(t('This image could not be read. Try a JPG, PNG or WebP.')); }
  const crop = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = Math.min(side, crop);
  const ctx = canvas.getContext('2d');
  if (!ctx) { bitmap.close(); throw new Error(t('This browser cannot prepare images.')); }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, (bitmap.width - crop) / 2, (bitmap.height - crop) / 2, crop, crop, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const quality of [0.8, 0.65, 0.5]) {
    const url = canvas.toDataURL('image/jpeg', quality);
    if (url.length <= 60_000) return url;
  }
  throw new Error(t('Could not make a preview of this image.'));
}
