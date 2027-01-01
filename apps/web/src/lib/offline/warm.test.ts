import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteDB } from "idb";
import { session } from "@/lib/auth";
import { DB_NAME } from "./db";
import { getRead } from "./reads";
import { MY_SHEETS, savedGradebook } from "./scores";
import { warmGradebooks, warmRegisters } from "./warm";

const api = vi.hoisted(() => ({
  listClasses: vi.fn(),
  getClassAttendance: vi.fn(),
  listClassLevels: vi.fn(),
  listAcademicYears: vi.fn(),
  listSubjectAssignments: vi.fn(),
  getMyGradebooks: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api }));

const signIn = (id: string, schoolId = "s1") =>
  session.save(`t-${id}`, { id, phone: null, email: null, schoolId, identityType: "STAFF" });
const roster = (classId: string, date: string) => ({
  date,
  students: [{ studentId: `${classId}-s1`, firstName: "Amina", lastName: "Bello", status: null, photoUrl: null }],
});
const classList = (classId: string) => getRead<{ studentId: string }[]>(`register|${classId}|latest`);

beforeEach(async () => {
  await deleteDB(DB_NAME);
  localStorage.clear();
  signIn("u1");
  Object.values(api).forEach((f) => f.mockReset().mockResolvedValue([]));
  api.listClasses.mockResolvedValue([{ id: "c1", name: "JSS1A", classLevelId: "l1" }, { id: "c2", name: "JSS2A", classLevelId: "l2" }]);
  api.getClassAttendance.mockImplementation(async (c: string, d: string) => roster(c, d));
});

describe("warmRegisters", () => {
  it("saves every class so none has to be opened first", async () => {
    await warmRegisters("2026-06-14");
    expect(await getRead("classes")).toHaveLength(2);
    expect((await classList("c2"))?.[0]?.studentId).toBe("c2-s1");
  });

  it("downloads once a day, and again when another teacher signs in", async () => {
    await warmRegisters("2026-06-14");
    await warmRegisters("2026-06-14");
    expect(api.listClasses).toHaveBeenCalledTimes(1);
    await warmRegisters("2026-06-15");
    expect(api.listClasses).toHaveBeenCalledTimes(2);
    signIn("u2", "s2");
    await warmRegisters("2026-06-15");
    expect(api.listClasses).toHaveBeenCalledTimes(3);
  });

  it("stops saving when the teacher signs out mid-download", async () => {
    api.getClassAttendance.mockImplementationOnce(async (c: string, d: string) => {
      signIn("u2");
      return roster(c, d);
    });
    await warmRegisters("2026-06-14");
    expect(api.getClassAttendance).toHaveBeenCalledTimes(1);
    expect(await classList("c1")).toBeUndefined();
    await warmRegisters("2026-06-14");
    expect(await classList("c1")).toHaveLength(1);
  });

  it("keeps what it got and tries again after a dropped connection", async () => {
    api.getClassAttendance.mockImplementationOnce(async (c: string, d: string) => roster(c, d));
    api.getClassAttendance.mockRejectedValueOnce(new Error("network"));
    await warmRegisters("2026-06-14");
    expect(await classList("c1")).toBeDefined();
    expect(await classList("c2")).toBeUndefined();
    await warmRegisters("2026-06-14");
    expect(await classList("c2")).toBeDefined();
  });
});

describe("warmGradebooks", () => {
  const sheet = { classId: "c2", subjectId: "maths", termId: "t1" };
  const gradebook = { assessmentTypes: [], gradeBoundaries: [], students: [] };
  beforeEach(() => {
    api.listAcademicYears.mockResolvedValue([{ id: "old", terms: [{ id: "t0" }] }, { id: "y1", terms: [{ id: "t1", isCurrent: true }] }]);
    api.getMyGradebooks.mockResolvedValue([{ ...sheet, gradebook }]);
  });

  it("saves the teacher's gradebooks and the lists needed to choose one", async () => {
    await warmGradebooks("2026-06-14");
    expect(await savedGradebook(sheet)).toEqual(gradebook);
    expect(await getRead(MY_SHEETS)).toEqual([sheet]);
    for (const key of ["classes", "class-levels", "years", "assignments|y1"]) expect(await getRead(key)).toBeDefined();
    expect(api.listSubjectAssignments.mock.calls).toEqual([["", "y1"]]);
  });

  it("is tracked apart from registers", async () => {
    await warmRegisters("2026-06-14");
    await warmGradebooks("2026-06-14");
    await warmGradebooks("2026-06-14");
    expect(api.getMyGradebooks).toHaveBeenCalledTimes(1);
  });
});
