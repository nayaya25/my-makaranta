import { openDB, type IDBPDatabase } from "idb";
import { session } from "@/lib/auth";

export const DB_NAME = "mymakaranta-offline";
export const DB_VERSION = 2;
export const MARK_QUEUE = "mark_queue";
export const ROSTER_CACHE = "roster_cache";
export const CLASSES_CACHE = "classes_cache";

export function openOfflineDb(): Promise<IDBPDatabase> {
  return openDB(DB_NAME, DB_VERSION, {
    async upgrade(db, oldVersion, _newVersion, tx) {
      if (!db.objectStoreNames.contains(MARK_QUEUE)) db.createObjectStore(MARK_QUEUE);
      if (!db.objectStoreNames.contains(ROSTER_CACHE)) db.createObjectStore(ROSTER_CACHE);
      if (!db.objectStoreNames.contains(CLASSES_CACHE)) db.createObjectStore(CLASSES_CACHE);

      // Version 1 marks had no owner. With nobody signed in they stay held, never sent as someone else.
      const owner = session.owner();
      if (oldVersion !== 1 || !owner) return;
      const store = tx.objectStore(MARK_QUEUE);
      const [keys, marks] = await Promise.all([store.getAllKeys(), store.getAll()]);
      await Promise.all(
        keys.flatMap((key, i) => [store.delete(key), store.put({ ...marks[i], owner }, `${owner}|${key}`)]),
      );
    },
  });
}
