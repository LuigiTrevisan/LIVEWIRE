/**
 * Local demo mode only: poster images live in IndexedDB on this device
 * (localStorage is far too small for full-size posters). In production they are in R2.
 */
const DB_NAME = 'livewire-blobs';
const STORE = 'blobs';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => { db.close(); resolve(req.result); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export const putBlob = (key: string, blob: Blob) => run('readwrite', s => s.put(blob, key)).then(() => undefined);
export const getBlob = (key: string) => run<Blob | undefined>('readonly', s => s.get(key) as IDBRequest<Blob | undefined>).then(b => b ?? null);
export const deleteBlob = (key: string) => run('readwrite', s => s.delete(key)).then(() => undefined);
