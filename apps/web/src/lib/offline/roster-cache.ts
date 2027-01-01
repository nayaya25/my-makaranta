import { openOfflineDb, ROSTER_CACHE, CLASSES_CACHE } from "./db";
import type { AttendanceDay, Class } from "@/lib/api";
import { session } from "@/lib/auth";

/** Phones are shared, so saved lists are only readable by the account that saved them. */
function ownerKey(): string | null {
  const user = session.user();
  return user && `${user.schoolId}|${user.id}`;
}
const rosterKey = (owner: string, classId: string, date: string) => `${owner}|${classId}|${date}`;
const classListKey = (owner: string, classId: string) => `${owner}|${classId}|latest`;

/** Remove saved class lists. Unsent marks are kept. Never blocks sign-in or sign-out. */
export async function clearRosterCache(): Promise<void> {
  try {
    const db = await openOfflineDb();
    await Promise.all([db.clear(ROSTER_CACHE), db.clear(CLASSES_CACHE)]);
    db.close();
  } catch {
    // Owner keys still stop another account reading what is left.
  }
}

export async function cacheRoster(classId: string, day: AttendanceDay): Promise<void> {
  const owner = ownerKey();
  if (!owner) return;
  const db = await openOfflineDb();
  const cachedAt = Date.now();
  await db.put(ROSTER_CACHE, { ...day, cachedAt }, rosterKey(owner, classId, day.date));
  const students = day.students.map((s) => ({ ...s, status: null, reason: null }));
  await db.put(ROSTER_CACHE, { students, cachedAt }, classListKey(owner, classId));
  db.close();
}

/** The saved register for a day, or the saved class list, unmarked, when that day was never loaded. */
export async function getCachedRoster(
  classId: string,
  date: string,
): Promise<AttendanceDay | undefined> {
  const owner = ownerKey();
  if (!owner) return undefined;
  const db = await openOfflineDb();
  const day = (await db.get(ROSTER_CACHE, rosterKey(owner, classId, date))) as AttendanceDay | undefined;
  const list = (await db.get(ROSTER_CACHE, classListKey(owner, classId))) as
    | Pick<AttendanceDay, "students">
    | undefined;
  db.close();
  return day ?? (list && { date, students: list.students });
}

export async function cacheClasses(classes: Class[]): Promise<void> {
  const owner = ownerKey();
  if (!owner) return;
  const db = await openOfflineDb();
  await db.put(CLASSES_CACHE, classes, owner);
  db.close();
}

export async function getCachedClasses(): Promise<Class[] | undefined> {
  const owner = ownerKey();
  if (!owner) return undefined;
  const db = await openOfflineDb();
  const got = (await db.get(CLASSES_CACHE, owner)) as Class[] | undefined;
  db.close();
  return got;
}
