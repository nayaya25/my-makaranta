import { openDB, type IDBPDatabase } from "idb";
import { session } from "@/lib/auth";

export const DB_NAME = "mymakaranta-offline";
export const DB_VERSION = 3;
/** Changes made on this device that have not been sent yet. */
export const OUTBOX = "outbox";
/** The last copy of data read from the server. */
export const READS = "reads";

interface OldMark {
  owner?: string;
  classId: string;
  date: string;
  studentId: string;
  status: string;
  idempotencyKey: string;
  queuedAt: number;
}

export function openOfflineDb(): Promise<IDBPDatabase> {
  return openDB(DB_NAME, DB_VERSION, {
    async upgrade(db, _oldVersion, _newVersion, tx) {
      if (!db.objectStoreNames.contains(OUTBOX)) db.createObjectStore(OUTBOX);
      if (!db.objectStoreNames.contains(READS)) db.createObjectStore(READS);

      // Versions 1 and 2 held attendance only. Carry unsent marks over; saved lists are downloaded again.
      if (db.objectStoreNames.contains("mark_queue")) {
        const marks = (await tx.objectStore("mark_queue").getAll()) as OldMark[];
        for (const m of marks) {
          // Version 1 had no owner. With nobody signed in, hold the mark rather than send it as someone else.
          const owner = m.owner ?? session.owner() ?? "";
          const group = `${m.classId}|${m.date}`;
          await tx.objectStore(OUTBOX).put(
            { owner, kind: "attendance", group, item: m.studentId, value: m.status, id: m.idempotencyKey, queuedAt: m.queuedAt },
            `${owner}|attendance|${group}|${m.studentId}`,
          );
        }
      }
      for (const old of ["mark_queue", "roster_cache", "classes_cache"]) {
        if (db.objectStoreNames.contains(old)) db.deleteObjectStore(old);
      }
    },
  });
}
