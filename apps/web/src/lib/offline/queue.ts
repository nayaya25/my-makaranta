import { openOfflineDb, MARK_QUEUE } from "./db";
import type { QueuedMark } from "./types";
import type { AttendanceStatus } from "@/lib/api";
import { session } from "@/lib/auth";

export interface MarkInput {
  classId: string;
  date: string;
  studentId: string;
  status: AttendanceStatus;
}

function markKey(m: QueuedMark): string {
  return `${m.owner}|${m.classId}|${m.date}|${m.studentId}`;
}

export async function enqueueMark(input: MarkInput): Promise<QueuedMark> {
  const owner = session.owner();
  if (!owner) throw new Error("Cannot save a mark while signed out");
  const mark: QueuedMark = {
    ...input,
    owner,
    idempotencyKey: crypto.randomUUID(),
    queuedAt: Date.now(),
  };
  const db = await openOfflineDb();
  // put with the composite key overwrites any prior queued status for this student/date — coalescing.
  await db.put(MARK_QUEUE, mark, markKey(mark));
  db.close();
  return mark;
}

async function allMarks(): Promise<QueuedMark[]> {
  const db = await openOfflineDb();
  const all = (await db.getAll(MARK_QUEUE)) as QueuedMark[];
  db.close();
  return all;
}

/** Unsent marks made by the signed-in teacher. */
export async function getQueuedMarks(): Promise<QueuedMark[]> {
  const owner = session.owner();
  return (await allMarks()).filter((m) => m.owner === owner);
}

/** Unsent marks waiting on this device for another teacher or school. */
export async function countOthersMarks(): Promise<number> {
  const owner = session.owner();
  return (await allMarks()).filter((m) => m.owner !== owner).length;
}

/** Remove sent marks, keeping any the teacher changed while they were being sent. */
export async function removeMarks(sent: QueuedMark[]): Promise<void> {
  if (sent.length === 0) return;
  const db = await openOfflineDb();
  const tx = db.transaction(MARK_QUEUE, "readwrite");
  await Promise.all(
    sent.map(async (m) => {
      const saved = (await tx.store.get(markKey(m))) as QueuedMark | undefined;
      if (saved?.idempotencyKey === m.idempotencyKey) await tx.store.delete(markKey(m));
    }),
  );
  await tx.done;
  db.close();
}
