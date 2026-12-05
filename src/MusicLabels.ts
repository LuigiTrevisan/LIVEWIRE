import { t } from './i18n';
import type { AlbumStatus } from './types';

/** Names of the three lists. */
export const ALBUM_STATUS_LABEL: Record<AlbumStatus, string> = {
  get owned() { return t('Collection'); },
  get buy() { return t('To buy'); },
  get listen() { return t('To hear'); },
  get heard() { return t('Heard'); },
};
