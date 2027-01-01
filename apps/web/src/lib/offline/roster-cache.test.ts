import { describe, it, expect, beforeEach } from "vitest";
import { deleteDB } from "idb";
import { DB_NAME, MARK_QUEUE, openOfflineDb } from "./db";
import { session } from "@/lib/auth";
import {
  cacheRoster,
  getCachedRoster,
  cacheClasses,
  getCachedClasses,
  clearRosterCache,
} from "./roster-cache";
import type { AttendanceDay, Class } from "@/lib/api";

beforeEach(async () => {
  await deleteDB(DB_NAME);
  signIn("u1");
});

function signIn(id: string, schoolId = "sch1") {
  session.save("token", { id, phone: null, email: null, schoolId, identityType: "STAFF" });
}

const day: AttendanceDay = {
  date: "2026-06-14",
  students: [
    { studentId: "s1", firstName: "Amina", lastName: "Bello", status: "PRESENT", photoUrl: null },
  ],
};
const classes: Class[] = [{ id: "c1", name: "JSS1A", classLevelId: "l1" }];

describe("roster-cache", () => {
  it("caches and returns a roster by classId + date", async () => {
    await cacheRoster("c1", day);
    const got = await getCachedRoster("c1", "2026-06-14");
    expect(got?.students[0]?.firstName).toBe("Amina");
  });

  it("returns undefined for a class that was never loaded", async () => {
    await cacheRoster("c1", day);
    expect(await getCachedRoster("c2", "2026-06-14")).toBeUndefined();
  });

  it("opens a new day's register from the class list saved on an earlier day, unmarked", async () => {
    await cacheRoster("c1", day);
    const got = await getCachedRoster("c1", "2026-06-15");
    expect(got?.date).toBe("2026-06-15");
    expect(got?.students.map((s) => [s.firstName, s.status])).toEqual([["Amina", null]]);
  });

  it("keeps the saved marks for a day that was loaded", async () => {
    await cacheRoster("c1", day);
    await cacheRoster("c1", { date: "2026-06-15", students: [{ ...day.students[0]!, status: "ABSENT" }] });
    expect((await getCachedRoster("c1", "2026-06-14"))?.students[0]?.status).toBe("PRESENT");
  });

  it("hides saved lists from another teacher, another school and signed-out users", async () => {
    await cacheRoster("c1", day);
    await cacheClasses(classes);
    for (const become of [() => signIn("u2"), () => signIn("u1", "sch2"), () => session.clear()]) {
      become();
      expect(await getCachedRoster("c1", day.date)).toBeUndefined();
      expect(await getCachedClasses()).toBeUndefined();
    }
  });

  it("wipes saved lists but keeps unsent marks", async () => {
    await cacheRoster("c1", day);
    await cacheClasses(classes);
    const db = await openOfflineDb();
    await db.put(MARK_QUEUE, { studentId: "s1" }, "m1");
    await clearRosterCache();
    expect(await db.count(MARK_QUEUE)).toBe(1);
    db.close();
    expect(await getCachedRoster("c1", day.date)).toBeUndefined();
    expect(await getCachedClasses()).toBeUndefined();
  });

  it("caches and returns the class list", async () => {
    await cacheClasses(classes);
    expect((await getCachedClasses())?.[0]?.name).toBe("JSS1A");
  });
});
