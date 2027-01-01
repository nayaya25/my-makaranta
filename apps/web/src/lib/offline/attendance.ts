import { api, type AttendanceDay, type AttendanceStatus } from "@/lib/api";
import { session } from "@/lib/auth";
import { addToOutbox, listOutbox, type OutboxEntry } from "./outbox";
import { getRead, readThrough, saveRead, type Read } from "./reads";
import type { Handler } from "./syncer";

const groupOf = (classId: string, date: string) => `${classId}|${date}`;
const dayKey = (classId: string, date: string) => `register|${classId}|${date}`;
const classListKey = (classId: string) => `register|${classId}|latest`;

export const queueMark = (m: { classId: string; date: string; studentId: string; status: AttendanceStatus }) =>
  addToOutbox({ kind: "attendance", group: groupOf(m.classId, m.date), item: m.studentId, value: m.status });

async function fetchRegister(classId: string, date: string): Promise<AttendanceDay> {
  const owner = session.owner();
  const day = await api.getClassAttendance(classId, date);
  const unmarked = day.students.map((s) => ({ ...s, status: null, reason: null }));
  await saveRead(classListKey(classId), unmarked, owner);
  return day;
}

/** The saved register for a day, or the latest class list, unmarked, when that day was never loaded. */
async function savedRegister(classId: string, date: string): Promise<AttendanceDay | undefined> {
  const day = await getRead<AttendanceDay>(dayKey(classId, date));
  if (day) return day;
  const students = await getRead<AttendanceDay["students"]>(classListKey(classId));
  return students && { date, students };
}

/** A class register with the teacher's unsent marks on top. */
export async function loadRegister(classId: string, date: string): Promise<Read<AttendanceDay>> {
  const read = await readThrough(
    dayKey(classId, date),
    () => fetchRegister(classId, date),
    () => savedRegister(classId, date),
  );
  const unsent = new Map(
    (await listOutbox<AttendanceStatus>("attendance", groupOf(classId, date))).map((e) => [e.item, e.value]),
  );
  const students = read.data.students.map((s) => ({ ...s, status: unsent.get(s.studentId) ?? s.status }));
  return { ...read, data: { ...read.data, students } };
}

export async function saveRegister(classId: string, date: string): Promise<void> {
  const owner = session.owner();
  await saveRead(dayKey(classId, date), await fetchRegister(classId, date), owner);
}

export const attendanceHandler: Handler<AttendanceStatus> = {
  async send(group, entries) {
    const [classId = "", date = ""] = group.split("|");
    const { superseded = 0 } = await api.markAttendance({
      classId,
      date,
      records: entries.map((e) => ({
        studentId: e.item,
        status: e.value,
        idempotencyKey: e.id,
        markedAgoMs: Math.max(0, Date.now() - e.queuedAt),
      })),
    });
    return { superseded };
  },
  async saved(group, entries: OutboxEntry<AttendanceStatus>[]) {
    const [classId = "", date = ""] = group.split("|");
    const day = await savedRegister(classId, date);
    if (!day) return;
    const sent = new Map(entries.map((e) => [e.item, e.value]));
    const students = day.students.map((s) => ({ ...s, status: sent.get(s.studentId) ?? s.status }));
    await saveRead(dayKey(classId, date), { ...day, students });
  },
};
