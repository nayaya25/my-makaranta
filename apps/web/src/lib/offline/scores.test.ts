import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteDB } from "idb";
import type { Gradebook } from "@/lib/api";
import { session } from "@/lib/auth";
import { DB_NAME } from "./db";
import { listOutbox } from "./outbox";
import { queueScore, saveGradebook, savedGradebook, scoreRows, scoresHandler, sheetKey } from "./scores";

const saveScores = vi.fn();
vi.mock("@/lib/api", () => ({ api: { saveScores: (...a: unknown[]) => saveScores(...a) } }));

const sheet = { classId: "c1", subjectId: "maths", termId: "t1" };
const book = {
  assessmentTypes: [{ id: "ca1", name: "CA1", maxScore: 20 }, { id: "exam", name: "Exam", maxScore: 60 }],
  gradeBoundaries: [],
  students: [{ studentId: "s1", firstName: "Amina", lastName: "Bello", scores: { ca1: 12, exam: 40 } }],
} as unknown as Gradebook;

beforeEach(async () => {
  await deleteDB(DB_NAME);
  session.save("token", { id: "u1", phone: null, email: null, schoolId: "s1", identityType: "STAFF" });
});

describe("scoreRows", () => {
  it("shows unsent scores over the school's, and remembers what the school had", async () => {
    await queueScore(sheet, "s1", "ca1", 15, 12);
    await queueScore(sheet, "s1", "exam", null, 40);
    const { rows } = await scoreRows(sheet, book);
    expect(rows).toEqual([{ studentId: "s1", name: "Amina Bello", seen: { ca1: 12, exam: 40 }, values: { ca1: 15 } }]);
  });

  it("leaves out another subject's unsent scores", async () => {
    await queueScore({ ...sheet, subjectId: "english" }, "s1", "ca1", 15, 12);
    expect((await scoreRows(sheet, book)).rows[0]?.values).toEqual({ ca1: 12, exam: 40 });
  });
});

describe("scoresHandler", () => {
  it("updates the saved copy with sent scores, and with the school's where they conflict", async () => {
    await saveGradebook(sheet, book);
    await queueScore(sheet, "s1", "ca1", 15, 10);
    await queueScore(sheet, "s1", "exam", null, 40);
    saveScores.mockResolvedValue({ saved: 1, conflicts: [{ studentId: "s1", assessmentTypeId: "ca1", current: 9 }] });

    const entries = await listOutbox<number | null>("scores");
    const { conflicts } = await scoresHandler.send(sheetKey(sheet), entries);
    expect(conflicts).toEqual(new Map([["s1|ca1", 9]]));
    await scoresHandler.saved(sheetKey(sheet), entries.filter((e) => !conflicts!.has(e.item)));
    expect((await savedGradebook(sheet))?.students[0]?.scores).toEqual({ ca1: 9 });
  });
});
