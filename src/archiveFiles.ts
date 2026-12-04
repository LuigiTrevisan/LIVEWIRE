import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { t } from './i18n';
import type { Zippable } from 'fflate';
import type { ArchiveExport, Attachment } from './types';

/**
 * A full backup is a zip: archive.json (shows, bands, memories and the list of files)
 * plus every uploaded file. Images are already compressed, so they are stored as-is.
 */

const safe = (s: string) => s.replace(/[^\w.\- ]+/g, '_');
export const filePath = (a: Pick<Attachment, 'id' | 'filename'>) => `files/${a.id}/${safe(a.filename)}`;
export const thumbPath = (a: Pick<Attachment, 'id'>) => `files/${a.id}/thumb.webp`;

export async function buildArchiveZip(
  archive: ArchiveExport,
  attachments: Attachment[],
  getBlob: (a: Attachment, variant: 'full' | 'thumb') => Promise<Blob | null>,
): Promise<{ blob: Blob; missing: number }> {
  const entries: Zippable = { 'archive.json': strToU8(JSON.stringify({ ...archive, attachments }, null, 2)) };
  let missing = 0;
  for (const a of attachments) {
    const full = await getBlob(a, 'full');
    if (!full) { missing++; continue; }
    entries[filePath(a)] = [new Uint8Array(await full.arrayBuffer()), { level: 0 }];
    if (a.kind === 'poster') {
      const thumb = await getBlob(a, 'thumb');
      if (thumb) entries[thumbPath(a)] = [new Uint8Array(await thumb.arrayBuffer()), { level: 0 }];
    }
  }
  return { blob: new Blob([zipSync(entries) as BlobPart], { type: 'application/zip' }), missing };
}

export interface ZipContents {
  archive: ArchiveExport;
  full: (a: Attachment) => Uint8Array | undefined;
  thumb: (a: Attachment) => Uint8Array | undefined;
}

export async function readArchiveZip(file: File): Promise<ZipContents> {
  let files: Record<string, Uint8Array>;
  try { files = unzipSync(new Uint8Array(await file.arrayBuffer())); }
  catch { throw new Error(t('Could not open this zip file.')); }
  const raw = files['archive.json'];
  if (!raw) throw new Error(t('This zip has no archive.json. It is not a LIVEWIRE backup.'));
  return {
    archive: JSON.parse(strFromU8(raw)) as ArchiveExport,
    full: a => files[filePath(a)],
    thumb: a => files[thumbPath(a)],
  };
}
