import { describe, it, expect, beforeEach } from "vitest";
import { deleteDB } from "idb";
import { openDB } from "idb";
import { DB_NAME, MARK_QUEUE } from "./db";
import { countOthersMarks, enqueueMark, getQueuedMarks, removeMarks } from "./queue";
import { session } from "@/lib/auth";

function signIn(id: string, schoolId = "sch1") {
  session.save("token", { id, phone: null, email: null, schoolId, identityType: "STAFF" });
}

beforeEach(async () => {
  await deleteDB(DB_NAME);
  signIn("u1");
});

const base = { classId: "c1", date: "2026-06-14", studentId: "s1", status: "PRESENT" as const };

describe("queue", () => {
  it("enqueues a mark and reads it back with a generated key + timestamp", async () => {
    const saved = await enqueueMark(base);
    expect(saved.idempotencyKey).toMatch(/[0-9a-f-]{36}/);
    expect(saved.queuedAt).toBeGreaterThan(0);
    const all = await getQueuedMarks();
    expect(all).toHaveLength(1);
    expect(all[0]?.status).toBe("PRESENT");
  });

  it("coalesces re-taps of the same student/date/class into one entry (final status wins)", async () => {
    await enqueueMark(base);
    await enqueueMark({ ...base, status: "ABSENT" });
    await enqueueMark({ ...base, status: "LATE" });
    const all = await getQueuedMarks();
    expect(all).toHaveLength(1);
    expect(all[0]?.status).toBe("LATE");
  });

  it("keeps separate entries per student and per date", async () => {
    await enqueueMark(base);
    await enqueueMark({ ...base, studentId: "s2" });
    await enqueueMark({ ...base, date: "2026-06-13" });
    expect(await getQueuedMarks()).toHaveLength(3);
  });

  it("removes marks by key", async () => {
    await removeMarks([await enqueueMark(base)]);
    expect(await getQueuedMarks()).toHaveLength(0);
  });

  it("keeps a correction made while the earlier mark was being sent", async () => {
    const sent = await enqueueMark(base);
    await enqueueMark({ ...base, status: "ABSENT" });
    await removeMarks([sent]);
    expect((await getQueuedMarks())[0]?.status).toBe("ABSENT");
  });

  it("keeps two teachers' marks for the same pupil apart on a shared phone", async () => {
    await enqueueMark(base);
    signIn("u2");
    expect(await getQueuedMarks()).toHaveLength(0);
    await enqueueMark({ ...base, status: "ABSENT" });
    expect((await getQueuedMarks()).map((m) => m.status)).toEqual(["ABSENT"]);
    expect(await countOthersMarks()).toBe(1);
    signIn("u1");
    expect((await getQueuedMarks()).map((m) => m.status)).toEqual(["PRESENT"]);
  });

  it("keeps one teacher's marks for two schools apart", async () => {
    await enqueueMark(base);
    signIn("u1", "sch2");
    expect(await getQueuedMarks()).toHaveLength(0);
  });
});

describe("marks saved before owners were recorded", () => {
  async function saveOldMark() {
    const old = await openDB(DB_NAME, 1, {
      upgrade(db) {
        for (const s of ["mark_queue", "roster_cache", "classes_cache"]) db.createObjectStore(s);
      },
    });
    await old.put(MARK_QUEUE, { ...base, idempotencyKey: "k", queuedAt: 1 }, "c1|2026-06-14|s1");
    old.close();
  }

  it("go to the teacher signed in when the app updates", async () => {
    await saveOldMark();
    expect(await getQueuedMarks()).toMatchObject([{ owner: "sch1|u1", idempotencyKey: "k" }]);
    signIn("u2");
    expect(await getQueuedMarks()).toHaveLength(0);
  });

  it("are held, not sent as the next teacher, when nobody was signed in", async () => {
    await saveOldMark();
    session.clear();
    expect(await getQueuedMarks()).toHaveLength(0);
    signIn("u2");
    expect(await getQueuedMarks()).toHaveLength(0);
    expect(await countOthersMarks()).toBe(1);
  });
});
