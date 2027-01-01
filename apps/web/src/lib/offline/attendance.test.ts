import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteDB } from "idb";
import { session } from "@/lib/auth";
import { attendanceHandler, loadRegister, queueMark } from "./attendance";
import { DB_NAME } from "./db";
import { listOutbox } from "./outbox";

const getClassAttendance = vi.fn();
vi.mock("@/lib/api", () => ({ api: { getClassAttendance: (...a: unknown[]) => getClassAttendance(...a) } }));

const pupil = (studentId: string, status: string | null) => ({ studentId, firstName: "Amina", lastName: "Bello", status, photoUrl: null });
const statuses = async (date: string) => (await loadRegister("c1", date)).data.students.map((s) => s.status);

beforeEach(async () => {
  await deleteDB(DB_NAME);
  session.save("token", { id: "u1", phone: null, email: null, schoolId: "s1", identityType: "STAFF" });
  getClassAttendance.mockReset().mockResolvedValueOnce({ date: "2026-06-14", students: [pupil("s1", "PRESENT"), pupil("s2", null)] });
  getClassAttendance.mockRejectedValue(new TypeError("Failed to fetch"));
});

describe("loadRegister", () => {
  it("shows unsent marks over the school's", async () => {
    await queueMark({ classId: "c1", date: "2026-06-14", studentId: "s1", status: "ABSENT" });
    expect(await statuses("2026-06-14")).toEqual(["ABSENT", null]);
  });

  it("opens a day never loaded from the last class list, unmarked", async () => {
    await statuses("2026-06-14");
    const { data, saved } = await loadRegister("c1", "2026-06-15");
    expect(saved).toBe(true);
    expect(data.date).toBe("2026-06-15");
    expect(data.students.map((s) => s.status)).toEqual([null, null]);
    expect(await statuses("2026-06-14")).toEqual(["PRESENT", null]);
  });

  it("still shows marks after they are sent and the signal drops", async () => {
    await statuses("2026-06-14");
    await queueMark({ classId: "c1", date: "2026-06-15", studentId: "s2", status: "LATE" });
    const sent = await listOutbox<"LATE">("attendance");
    await attendanceHandler.saved("c1|2026-06-15", sent);
    expect(await statuses("2026-06-15")).toEqual([null, "LATE"]);
  });
});
