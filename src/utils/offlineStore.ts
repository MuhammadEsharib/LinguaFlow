import {
  LessonItem,
  OfflineLessonBundle,
  QueuedOfflineAction,
  ReviewDeckItem,
} from '../types';

const DB_NAME = 'linguaflow-offline-v1';
const DB_VERSION = 1;
const STORE_PACKS = 'packs';
const STORE_CACHE = 'workspace_cache';
const STORE_OUTBOX = 'outbox';

const memoryPacks = new Map<string, OfflineLessonBundle>();
const memoryCache = new Map<string, unknown>();
const memoryOutbox = new Map<string, QueuedOfflineAction>();

function isIndexedDbAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase | null> {
  if (!isIndexedDbAvailable()) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_PACKS)) {
          db.createObjectStore(STORE_PACKS, { keyPath: 'pack.id' });
        }
        if (!db.objectStoreNames.contains(STORE_CACHE)) {
          db.createObjectStore(STORE_CACHE, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_OUTBOX)) {
          db.createObjectStore(STORE_OUTBOX, { keyPath: 'id' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function txRun<T>(
  storeName: string,
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T | null> {
  return new Promise(async (resolve) => {
    const db = await openDb();
    if (!db) {
      resolve(null);
      return;
    }
    try {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const req = executor(store);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function saveOfflinePack(bundle: OfflineLessonBundle): Promise<void> {
  memoryPacks.set(bundle.pack.id, bundle);
  await txRun(STORE_PACKS, 'readwrite', (store) => store.put(bundle));
}

export async function getOfflinePack(packId: string): Promise<OfflineLessonBundle | null> {
  const fromDb = await txRun<OfflineLessonBundle>(STORE_PACKS, 'readonly', (store) =>
    store.get(packId)
  );
  return fromDb || memoryPacks.get(packId) || null;
}

export async function getAllOfflinePacks(): Promise<OfflineLessonBundle[]> {
  const fromDb = await txRun<OfflineLessonBundle[]>(STORE_PACKS, 'readonly', (store) =>
    store.getAll()
  );
  if (Array.isArray(fromDb)) {
    return fromDb.sort((a, b) => a.savedAt - b.savedAt);
  }
  return Array.from(memoryPacks.values()).sort((a, b) => a.savedAt - b.savedAt);
}

export async function deleteOfflinePack(packId: string): Promise<void> {
  memoryPacks.delete(packId);
  await txRun(STORE_PACKS, 'readwrite', (store) => store.delete(packId));
}

export interface OfflineWorkspaceSnapshot {
  key: 'latest';
  lessons: LessonItem[];
  reviewDeck: ReviewDeckItem[];
  savedAt: number;
}

export async function cacheWorkspaceSnapshot(snapshot: {
  lessons: LessonItem[];
  reviewDeck: ReviewDeckItem[];
  savedAt: number;
}): Promise<void> {
  const payload: OfflineWorkspaceSnapshot = {
    key: 'latest',
    lessons: snapshot.lessons,
    reviewDeck: snapshot.reviewDeck,
    savedAt: snapshot.savedAt,
  };
  memoryCache.set('latest', payload);
  await txRun(STORE_CACHE, 'readwrite', (store) => store.put(payload));
}

export async function getCachedWorkspaceSnapshot(): Promise<OfflineWorkspaceSnapshot | null> {
  const fromDb = await txRun<OfflineWorkspaceSnapshot>(STORE_CACHE, 'readonly', (store) =>
    store.get('latest')
  );
  return fromDb || (memoryCache.get('latest') as OfflineWorkspaceSnapshot | undefined) || null;
}

export async function enqueueOfflineAction(action: QueuedOfflineAction): Promise<void> {
  memoryOutbox.set(action.id, action);
  await txRun(STORE_OUTBOX, 'readwrite', (store) => store.put(action));
}

export async function getPendingOutboxActions(): Promise<QueuedOfflineAction[]> {
  const fromDb = await txRun<QueuedOfflineAction[]>(STORE_OUTBOX, 'readonly', (store) =>
    store.getAll()
  );
  const list = Array.isArray(fromDb) ? fromDb : Array.from(memoryOutbox.values());
  return [...list].sort((a, b) => a.createdAt - b.createdAt);
}

export async function removeOutboxAction(id: string): Promise<void> {
  memoryOutbox.delete(id);
  await txRun(STORE_OUTBOX, 'readwrite', (store) => store.delete(id));
}

export async function getOfflineStorageMetrics(): Promise<{
  packCount: number;
  queuedCount: number;
  estimatedKb: number;
}> {
  const [packs, outbox] = await Promise.all([
    getAllOfflinePacks(),
    getPendingOutboxActions(),
  ]);
  const bytes = new Blob([JSON.stringify(packs), JSON.stringify(outbox)]).size;
  return {
    packCount: packs.length,
    queuedCount: outbox.length,
    estimatedKb: Math.max(packs.length > 0 ? 1 : 0, Math.round(bytes / 1024)),
  };
}
