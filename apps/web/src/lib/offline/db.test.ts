import { beforeEach, describe, expect, it } from "vitest";
import { deleteDB, openDB } from "idb";
import { session } from "@/lib/auth";
import { DB_NAME, openOfflineDb } from "./db";
import { countOthers, listOutbox } from "./outbox";

const signIn = (id: string) =>
  session.save("token", { id, phone: null, email: null, schoolId: "sch1", identityType: "STAFF" });

beforeEach(async () => {
  await deleteDB(DB_NAME);
  signIn("u1");
});

async function saveOldMark(version: 1 | 2, owner?: string) {
  const old = await openDB(DB_NAME, version, {
    upgrade(db) {
      for (const s of ["mark_queue", "roster_cache", "classes_cache"]) db.createObjectStore(s);
    },
  });
  const mark = { owner, classId: "c1", date: "2026-06-14", studentId: "s1", status: "LATE", idempotencyKey: "k", queuedAt: 1 };
  await old.put("mark_queue", mark, "old-key");
  old.close();
}

describe("updating from an older version of the app", () => {
  it("replaces the old stores", async () => {
    await saveOldMark(2, "sch1|u1");
    const db = await openOfflineDb();
    expect([...db.objectStoreNames]).toEqual(["outbox", "reads"]);
    db.close();
  });

  it("keeps unsent marks with the teacher who made them", async () => {
    await saveOldMark(2, "sch1|u2");
    expect(await listOutbox()).toEqual([]);
    signIn("u2");
    expect(await listOutbox()).toEqual([
      { owner: "sch1|u2", kind: "attendance", group: "c1|2026-06-14", item: "s1", value: "LATE", id: "k", queuedAt: 1 },
    ]);
  });

  it("gives marks with no recorded owner to the teacher signed in", async () => {
    await saveOldMark(1);
    expect(await listOutbox()).toMatchObject([{ owner: "sch1|u1", id: "k" }]);
  });

  it("holds marks with no recorded owner when nobody is signed in", async () => {
    await saveOldMark(1);
    session.clear();
    expect(await countOthers()).toBe(1);
    signIn("u2");
    expect(await listOutbox()).toEqual([]);
  });
});
