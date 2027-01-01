import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteDB } from "idb";
import { DB_NAME } from "./db";
import { getCachedClasses, getCachedRoster } from "./roster-cache";
import { warmRegisters } from "./warm";
import { session } from "@/lib/auth";

const listClasses = vi.fn();
const getClassAttendance = vi.fn();
vi.mock("@/lib/api", () => ({
  api: {
    listClasses: () => listClasses(),
    getClassAttendance: (...args: unknown[]) => getClassAttendance(...args),
  },
}));

const roster = (classId: string, date: string) => ({
  date,
  students: [{ studentId: `${classId}-s1`, firstName: "Amina", lastName: "Bello", status: null, photoUrl: null }],
});

beforeEach(async () => {
  await deleteDB(DB_NAME);
  localStorage.clear();
  session.save("t1", { id: "u1", phone: null, email: null, schoolId: "s1", identityType: "STAFF" });
  listClasses.mockReset().mockResolvedValue([
    { id: "c1", name: "JSS1A", classLevelId: "l1" },
    { id: "c2", name: "JSS2A", classLevelId: "l2" },
  ]);
  getClassAttendance.mockReset().mockImplementation(async (c: string, d: string) => roster(c, d));
});

describe("warmRegisters", () => {
  it("saves every class so none has to be opened first", async () => {
    await warmRegisters("2026-06-14");
    expect(await getCachedClasses()).toHaveLength(2);
    expect((await getCachedRoster("c2", "2026-06-15"))?.students[0]?.studentId).toBe("c2-s1");
  });

  it("downloads once a day to save data", async () => {
    await warmRegisters("2026-06-14");
    await warmRegisters("2026-06-14");
    expect(listClasses).toHaveBeenCalledTimes(1);
    await warmRegisters("2026-06-15");
    expect(listClasses).toHaveBeenCalledTimes(2);
  });

  it("downloads again when another teacher signs in on the same phone", async () => {
    await warmRegisters("2026-06-14");
    session.save("t2", { id: "u2", phone: null, email: null, schoolId: "s2", identityType: "STAFF" });
    await warmRegisters("2026-06-14");
    expect(listClasses).toHaveBeenCalledTimes(2);
  });

  it("stops saving when the teacher signs out mid-download", async () => {
    getClassAttendance.mockImplementationOnce(async (c: string, d: string) => {
      session.save("t2", { id: "u2", phone: null, email: null, schoolId: "s1", identityType: "STAFF" });
      return roster(c, d);
    });
    await warmRegisters("2026-06-14");
    expect(getClassAttendance).toHaveBeenCalledTimes(1);
    expect(await getCachedRoster("c1", "2026-06-14")).toBeUndefined();
    await warmRegisters("2026-06-14");
    expect(await getCachedClasses()).toHaveLength(2);
  });

  it("keeps what it got and tries again after a dropped connection", async () => {
    getClassAttendance.mockImplementationOnce(async (c: string, d: string) => roster(c, d));
    getClassAttendance.mockRejectedValueOnce(new Error("network"));
    await warmRegisters("2026-06-14");
    expect(await getCachedRoster("c1", "2026-06-14")).toBeDefined();
    await warmRegisters("2026-06-14");
    expect(await getCachedRoster("c2", "2026-06-14")).toBeDefined();
  });
});
