import { describe, it, expect, beforeEach, vi } from "vitest";
import { deleteDB } from "idb";
import { DB_NAME } from "./db";
import { queueMark } from "./attendance";
import { listOutbox, resolveConflict } from "./outbox";
import { queueScore } from "./scores";
import { session } from "@/lib/auth";

function signIn(id: string, schoolId = "sch1") {
  session.save("token", { id, phone: null, email: null, schoolId, identityType: "STAFF" });
}

const markAttendance = vi.fn();
const saveScores = vi.fn();
vi.mock("@/lib/api", () => ({
  api: {
    markAttendance: (...args: unknown[]) => markAttendance(...args),
    saveScores: (...args: unknown[]) => saveScores(...args),
  },
}));

function setOnline(value: boolean) {
  Object.defineProperty(navigator, "onLine", { value, configurable: true });
}

async function freshSyncer() {
  vi.resetModules();
  return await import("./syncer");
}

beforeEach(async () => {
  await deleteDB(DB_NAME);
  signIn("u1");
  markAttendance.mockReset();
  saveScores.mockReset().mockResolvedValue({ saved: 1, conflicts: [] });
  setOnline(true);
});

describe("syncer.flush", () => {
  it("sends one batch per (classId,date) and clears the queue on success", async () => {
    markAttendance.mockResolvedValue({ saved: 2 });
    await queueMark({ classId: "c1", date: "2026-06-14", studentId: "s1", status: "PRESENT" });
    await queueMark({ classId: "c1", date: "2026-06-14", studentId: "s2", status: "ABSENT" });
    await queueMark({ classId: "c1", date: "2026-06-13", studentId: "s1", status: "LATE" });

    const { syncer } = await freshSyncer();
    await syncer.flush();

    expect(markAttendance).toHaveBeenCalledTimes(2); // two distinct dates
    expect(await listOutbox()).toHaveLength(0);
  });

  it("keeps marks queued and reports error state when the API call fails", async () => {
    markAttendance.mockRejectedValue(new Error("network"));
    await queueMark({ classId: "c1", date: "2026-06-14", studentId: "s1", status: "PRESENT" });

    const { syncer } = await freshSyncer();
    await syncer.flush();

    expect(await listOutbox()).toHaveLength(1);
    expect(syncer.getSnapshot().state).toBe("error");
  });

  it("does not call the API when offline", async () => {
    setOnline(false);
    await queueMark({ classId: "c1", date: "2026-06-14", studentId: "s1", status: "PRESENT" });

    const { syncer } = await freshSyncer();
    await syncer.flush();

    expect(markAttendance).not.toHaveBeenCalled();
    expect(await listOutbox()).toHaveLength(1);
  });

  it("passes idempotencyKey through in the batch payload", async () => {
    markAttendance.mockResolvedValue({ saved: 1 });
    await queueMark({ classId: "c1", date: "2026-06-14", studentId: "s1", status: "PRESENT" });

    const { syncer } = await freshSyncer();
    await syncer.flush();

    const payload = markAttendance.mock.calls[0]![0];
    expect(payload.classId).toBe("c1");
    expect(payload.records[0]?.idempotencyKey).toMatch(/[0-9a-f-]{36}/);
  });

  it("removes succeeded groups but keeps failed ones, and reports error", async () => {
    // The 06-14 group succeeds; the 06-13 group fails.
    markAttendance.mockImplementation((payload: { date: string }) =>
      payload.date === "2026-06-14"
        ? Promise.resolve({ saved: 1 })
        : Promise.reject(new Error("network")),
    );
    await queueMark({ classId: "c1", date: "2026-06-14", studentId: "s1", status: "PRESENT" });
    await queueMark({ classId: "c1", date: "2026-06-13", studentId: "s2", status: "ABSENT" });

    const { syncer } = await freshSyncer();
    await syncer.flush();

    const remaining = await listOutbox();
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.group).toBe("c1|2026-06-13");
    expect(syncer.getSnapshot().state).toBe("error");
  });
});

describe("shared phone", () => {
  const mark = { classId: "c1", date: "2026-06-14", studentId: "s1", status: "PRESENT" as const };

  it("holds one teacher's marks until that teacher signs in again", async () => {
    markAttendance.mockResolvedValue({ saved: 1 });
    await queueMark(mark);
    const { syncer } = await freshSyncer();

    signIn("u2");
    await syncer.flush();
    await syncer.refresh();
    expect(markAttendance).not.toHaveBeenCalled();
    expect(syncer.getSnapshot()).toMatchObject({ pendingCount: 0, othersPending: 1 });

    signIn("u1");
    await syncer.flush();
    expect(markAttendance).toHaveBeenCalledTimes(1);
  });

  it("stops sending when another teacher signs in part-way", async () => {
    markAttendance.mockImplementation(async () => {
      signIn("u2");
      return { saved: 1 };
    });
    await queueMark(mark);
    await queueMark({ ...mark, date: "2026-06-15" });
    const { syncer } = await freshSyncer();
    await syncer.flush();
    expect(markAttendance).toHaveBeenCalledTimes(1);
    signIn("u1");
    expect(await listOutbox()).toHaveLength(1);
  });

  it("says how long ago each mark was made, never a negative time", async () => {
    markAttendance.mockResolvedValue({ saved: 2 });
    const now = vi.spyOn(Date, "now");
    now.mockReturnValue(1_000_000);
    await queueMark(mark);
    now.mockReturnValue(1_090_000);
    await queueMark({ ...mark, studentId: "s2" });
    now.mockReturnValue(1_060_000); // the phone's clock was put back
    const { syncer } = await freshSyncer();
    await syncer.flush();
    now.mockRestore();
    expect(markAttendance.mock.calls[0]![0].records.map((r: { markedAgoMs: number }) => r.markedAgoMs)).toEqual([60_000, 0]);
  });

  it("reports marks the school already had a newer version of, to that teacher only", async () => {
    markAttendance.mockResolvedValue({ saved: 0, superseded: 1 });
    await queueMark(mark);
    const { syncer } = await freshSyncer();
    await syncer.flush();
    expect(syncer.getSnapshot()).toMatchObject({ superseded: 1, pendingCount: 0 });
    signIn("u2");
    await syncer.flush();
    expect(syncer.getSnapshot().superseded).toBe(0);
  });

  it("also sends marks made while an earlier batch was being sent", async () => {
    markAttendance.mockImplementationOnce(async () => {
      await queueMark({ ...mark, studentId: "s2" });
      return { saved: 1 };
    });
    markAttendance.mockResolvedValue({ saved: 1 });
    await queueMark(mark);
    const { syncer } = await freshSyncer();
    await syncer.flush();
    expect(markAttendance).toHaveBeenCalledTimes(2);
    expect(syncer.getSnapshot()).toMatchObject({ state: "idle", pendingCount: 0 });
  });
});

describe("syncer.getSnapshot", () => {
  it("reports the pending count after refresh", async () => {
    await queueMark({ classId: "c1", date: "2026-06-14", studentId: "s1", status: "PRESENT" });
    const { syncer } = await freshSyncer();
    await syncer.refresh();
    expect(syncer.getSnapshot().pendingCount).toBe(1);
  });
});

describe("scores", () => {
  const sheet = { classId: "c1", subjectId: "maths", termId: "t1" };
  const refusal = (status: number) => Object.assign(new Error("Results are already released."), { status });

  it("sends the score the teacher last saw, so a newer one is not overwritten", async () => {
    await queueScore(sheet, "s1", "ca1", 15, 12);
    await queueScore(sheet, "s2", "ca1", null, null);
    const { syncer } = await freshSyncer();
    await syncer.flush();
    expect(saveScores).toHaveBeenCalledWith({
      ...sheet,
      scores: [
        { studentId: "s1", assessmentTypeId: "ca1", value: 15, base: 12 },
        { studentId: "s2", assessmentTypeId: "ca1", value: null, base: null },
      ],
    });
    expect(syncer.getSnapshot()).toMatchObject({ pendingCount: 0, state: "idle" });
  });

  it("holds a conflict until the teacher chooses, then sends it against the school's value", async () => {
    saveScores.mockResolvedValueOnce({ saved: 0, conflicts: [{ studentId: "s1", assessmentTypeId: "ca1", current: 9 }] });
    await queueScore(sheet, "s1", "ca1", 15, 12);
    const { syncer } = await freshSyncer();
    await syncer.flush();
    await syncer.flush();
    expect(saveScores).toHaveBeenCalledTimes(1);
    expect(syncer.getSnapshot()).toMatchObject({ pendingCount: 1, conflictGroups: ["c1|maths|t1"], state: "idle" });

    await resolveConflict((await listOutbox())[0]!, "mine");
    await syncer.flush();
    expect(saveScores.mock.calls[1]![0].scores).toEqual([{ studentId: "s1", assessmentTypeId: "ca1", value: 15, base: 9 }]);
    expect(syncer.getSnapshot()).toMatchObject({ pendingCount: 0, conflictGroups: [] });
  });

  it("does not call the teacher's own earlier score a conflict when its reply was lost", async () => {
    saveScores.mockRejectedValueOnce(new TypeError("Failed to fetch")); // saved as 15, but the reply never came
    await queueScore(sheet, "s1", "ca1", 15, 12);
    const { syncer } = await freshSyncer();
    await syncer.flush();
    await queueScore(sheet, "s1", "ca1", 18, 12);
    saveScores.mockResolvedValueOnce({ saved: 0, conflicts: [{ studentId: "s1", assessmentTypeId: "ca1", current: 15 }] });
    await syncer.flush();
    expect(saveScores.mock.calls.map((c) => [c[0].scores[0].value, c[0].scores[0].base])).toEqual([[15, 12], [18, 12], [18, 15]]);
    expect(syncer.getSnapshot()).toMatchObject({ pendingCount: 0, conflictGroups: [] });
  });

  it("holds scores the school refuses, says why, still sends the rest, and tries again when asked", async () => {
    saveScores.mockRejectedValueOnce(refusal(409));
    markAttendance.mockResolvedValue({ saved: 1 });
    await queueScore(sheet, "s1", "ca1", 15, null);
    await queueMark({ classId: "c1", date: "2026-06-14", studentId: "s1", status: "PRESENT" });
    const { syncer } = await freshSyncer();
    await syncer.flush();
    await syncer.flush();
    expect(saveScores).toHaveBeenCalledTimes(1);
    expect(markAttendance).toHaveBeenCalledTimes(1);
    expect(syncer.getSnapshot()).toMatchObject({
      pendingCount: 1,
      state: "idle",
      rejections: [{ kind: "scores", group: "c1|maths|t1", message: "Results are already released." }],
    });

    await syncer.changed("scores", "c1|maths|t1");
    await vi.waitFor(() => expect(syncer.getSnapshot()).toMatchObject({ pendingCount: 0, rejections: [] }));
  });

  it.each([401, 408, 429, 500])("keeps trying after a %i", async (status) => {
    saveScores.mockRejectedValueOnce(refusal(status));
    await queueScore(sheet, "s1", "ca1", 15, null);
    const { syncer } = await freshSyncer();
    await syncer.flush();
    expect(syncer.getSnapshot()).toMatchObject({ state: "error", rejections: [], pendingCount: 1 });
    await syncer.flush();
    expect(syncer.getSnapshot()).toMatchObject({ state: "idle", pendingCount: 0 });
  });
});
