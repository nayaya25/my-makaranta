import { describe, it, expect, beforeEach, vi } from "vitest";
import { deleteDB } from "idb";
import { DB_NAME } from "./db";
import { enqueueMark, getQueuedMarks } from "./queue";
import { session } from "@/lib/auth";

function signIn(id: string, schoolId = "sch1") {
  session.save("token", { id, phone: null, email: null, schoolId, identityType: "STAFF" });
}

const markAttendance = vi.fn();
vi.mock("@/lib/api", () => ({
  api: { markAttendance: (...args: unknown[]) => markAttendance(...args) },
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
  setOnline(true);
});

describe("syncer.flush", () => {
  it("sends one batch per (classId,date) and clears the queue on success", async () => {
    markAttendance.mockResolvedValue({ saved: 2 });
    await enqueueMark({ classId: "c1", date: "2026-06-14", studentId: "s1", status: "PRESENT" });
    await enqueueMark({ classId: "c1", date: "2026-06-14", studentId: "s2", status: "ABSENT" });
    await enqueueMark({ classId: "c1", date: "2026-06-13", studentId: "s1", status: "LATE" });

    const { syncer } = await freshSyncer();
    await syncer.flush();

    expect(markAttendance).toHaveBeenCalledTimes(2); // two distinct dates
    expect(await getQueuedMarks()).toHaveLength(0);
  });

  it("keeps marks queued and reports error state when the API call fails", async () => {
    markAttendance.mockRejectedValue(new Error("network"));
    await enqueueMark({ classId: "c1", date: "2026-06-14", studentId: "s1", status: "PRESENT" });

    const { syncer } = await freshSyncer();
    await syncer.flush();

    expect(await getQueuedMarks()).toHaveLength(1);
    expect(syncer.getSnapshot().state).toBe("error");
  });

  it("does not call the API when offline", async () => {
    setOnline(false);
    await enqueueMark({ classId: "c1", date: "2026-06-14", studentId: "s1", status: "PRESENT" });

    const { syncer } = await freshSyncer();
    await syncer.flush();

    expect(markAttendance).not.toHaveBeenCalled();
    expect(await getQueuedMarks()).toHaveLength(1);
  });

  it("passes idempotencyKey through in the batch payload", async () => {
    markAttendance.mockResolvedValue({ saved: 1 });
    await enqueueMark({ classId: "c1", date: "2026-06-14", studentId: "s1", status: "PRESENT" });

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
    await enqueueMark({ classId: "c1", date: "2026-06-14", studentId: "s1", status: "PRESENT" });
    await enqueueMark({ classId: "c1", date: "2026-06-13", studentId: "s2", status: "ABSENT" });

    const { syncer } = await freshSyncer();
    await syncer.flush();

    const remaining = await getQueuedMarks();
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.date).toBe("2026-06-13");
    expect(syncer.getSnapshot().state).toBe("error");
  });
});

describe("shared phone", () => {
  const mark = { classId: "c1", date: "2026-06-14", studentId: "s1", status: "PRESENT" as const };

  it("holds one teacher's marks until that teacher signs in again", async () => {
    markAttendance.mockResolvedValue({ saved: 1 });
    await enqueueMark(mark);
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
    await enqueueMark(mark);
    await enqueueMark({ ...mark, date: "2026-06-15" });
    const { syncer } = await freshSyncer();
    await syncer.flush();
    expect(markAttendance).toHaveBeenCalledTimes(1);
    signIn("u1");
    expect(await getQueuedMarks()).toHaveLength(1);
  });

  it("says how long ago each mark was made, never a negative time", async () => {
    markAttendance.mockResolvedValue({ saved: 2 });
    const now = vi.spyOn(Date, "now");
    now.mockReturnValue(1_000_000);
    await enqueueMark(mark);
    now.mockReturnValue(1_090_000);
    await enqueueMark({ ...mark, studentId: "s2" });
    now.mockReturnValue(1_060_000); // the phone's clock was put back
    const { syncer } = await freshSyncer();
    await syncer.flush();
    now.mockRestore();
    expect(markAttendance.mock.calls[0]![0].records.map((r: { markedAgoMs: number }) => r.markedAgoMs)).toEqual([60_000, 0]);
  });

  it("reports marks the school already had a newer version of, to that teacher only", async () => {
    markAttendance.mockResolvedValue({ saved: 0, superseded: 1 });
    await enqueueMark(mark);
    const { syncer } = await freshSyncer();
    await syncer.flush();
    expect(syncer.getSnapshot()).toMatchObject({ superseded: 1, pendingCount: 0 });
    signIn("u2");
    await syncer.flush();
    expect(syncer.getSnapshot().superseded).toBe(0);
  });

  it("also sends marks made while an earlier batch was being sent", async () => {
    markAttendance.mockImplementationOnce(async () => {
      await enqueueMark({ ...mark, studentId: "s2" });
      return { saved: 1 };
    });
    markAttendance.mockResolvedValue({ saved: 1 });
    await enqueueMark(mark);
    const { syncer } = await freshSyncer();
    await syncer.flush();
    expect(markAttendance).toHaveBeenCalledTimes(2);
    expect(syncer.getSnapshot()).toMatchObject({ state: "idle", pendingCount: 0 });
  });
});

describe("syncer.getSnapshot", () => {
  it("reports the pending count after refresh", async () => {
    await enqueueMark({ classId: "c1", date: "2026-06-14", studentId: "s1", status: "PRESENT" });
    const { syncer } = await freshSyncer();
    await syncer.refresh();
    expect(syncer.getSnapshot().pendingCount).toBe(1);
  });
});
